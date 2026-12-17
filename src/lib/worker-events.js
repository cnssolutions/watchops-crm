// Applies one provider event to the CRM. This module has no platform imports: all reads and writes
// go through `store`, so the same logic runs in the Base44 route and in the worker's tests.
//
// Retries: the CrmEvent is created first with state "processing" and an empty list of finished steps.
// Each step runs once and is then recorded in completed_steps. A retry skips finished steps and
// resumes at the first unfinished one. Each step also checks current state before it writes, so a
// step that ran but was not recorded does nothing on the second run and creates no new records.
//
// store must provide:
//   findEvent(key), createEvent(data), updateEvent(id, patch)        (CrmEvent)
//   getSend(id), findSendByProviderId(id), updateSend(id, patch)     (Send)
//   getContact(id), updateContact(id, patch)                         (Contact)
//   suppressContact(id, reason, consent?)                            (writes suppression and stops queued sends)
//   stopQueuedSends(contactId)
//   findAgentTask({ kind, linked_record }), createAgentTask(data)

export const EVENT_TYPES = ["sent", "delivered", "bounced", "complained", "opted_out", "replied"];

// Send status changes reported by the worker's result route, or by a provider "sent" event.
// Returns the new status, or null when the report changes nothing.
//   queued    -> enrolled   provider accepted the lead; the message is not sent yet
//   queued or enrolled -> sent   the message left the provider (its own event, or a direct send)
//   queued -> failed        permanent failure
// A late report never moves a send backwards or overwrites a final outcome.
export function applySendResult(current, reported) {
  if (reported === "enrolled") return current === "queued" ? "enrolled" : null;
  if (reported === "sent") return current === "queued" || current === "enrolled" ? "sent" : null;
  if (reported === "failed") return current === "queued" ? "failed" : null;
  if (reported === "bounced") return current === "bounced" ? null : "bounced";
  return null;
}

const SEND_STATUS_FOR = { delivered: "delivered", bounced: "bounced", complained: "complained", opted_out: "opted_out", replied: "replied" };
const FINAL_SEND_STATUSES = ["bounced", "complained", "opted_out", "replied", "failed", "stopped"];
const SUPPRESSION_FOR = {
  bounced: { reason: "bounced", consent: null },
  complained: { reason: "complained", consent: "opted_out" },
  opted_out: { reason: "opted_out", consent: "opted_out" },
};

export class UnknownContactError extends Error {
  constructor() {
    super("Event does not match a send or contact.");
    this.name = "UnknownContactError";
    this.status = 422;
  }
}

export class ContactNotFoundError extends Error {
  constructor() {
    super("Contact not found.");
    this.name = "ContactNotFoundError";
    this.status = 404;
  }
}

// event: { idempotency_key, type, send_id?, provider_message_id?, contact_id?, positive? }
// Returns { duplicate, eventId }. Throws on failure, so the caller can ask the provider to retry.
export async function applyProviderEvent(event, store) {
  const key = event.idempotency_key;
  const existing = await store.findEvent(key);
  if (existing?.state === "completed") {
    return { duplicate: true, eventId: existing.id };
  }

  // Resolve the send and contact before writing anything, so an unknown contact leaves no record behind.
  const send = event.send_id
    ? await store.getSend(event.send_id)
    : event.provider_message_id
      ? await store.findSendByProviderId(event.provider_message_id)
      : null;
  const contactId = send?.contact_id ?? event.contact_id;
  if (!contactId) throw new UnknownContactError();
  const contact = await store.getContact(contactId);
  if (!contact) throw new ContactNotFoundError();
  const brandId = send?.brand_id;

  const record =
    existing ??
    (await store.createEvent({
      type: event.type,
      brand_id: brandId,
      contact_id: contactId,
      source: "worker",
      idempotency_key: key,
      payload: { send_id: send?.id, provider_message_id: event.provider_message_id, positive: event.positive },
      received_at: new Date().toISOString(),
      state: "processing",
      completed_steps: [],
    }));

  const done = new Set(record.completed_steps ?? []);
  for (const [name, run] of planSteps(event, send, contactId, contact, brandId, store)) {
    if (done.has(name)) continue;
    await run();
    done.add(name);
    await store.updateEvent(record.id, { completed_steps: [...done] });
  }

  await store.updateEvent(record.id, { state: "completed" });
  return { duplicate: false, eventId: record.id };
}

// Returns the ordered [name, run] steps for this event. Names must stay stable across deploys,
// because they are stored in completed_steps.
function planSteps(event, send, contactId, contact, brandId, store) {
  const type = event.type;
  const steps = [];

  if (type === "sent") {
    if (send && applySendResult(send.status, "sent")) {
      steps.push([
        "send_status",
        async () => {
          const next = applySendResult(send.status, "sent");
          if (next) await store.updateSend(send.id, { status: next, sent_at: send.sent_at ?? new Date().toISOString() });
        },
      ]);
    }
    return steps;
  }

  const newStatus = SEND_STATUS_FOR[type];
  const skipDelivered = type === "delivered" && FINAL_SEND_STATUSES.includes(send?.status);
  if (send && newStatus && !skipDelivered) {
    steps.push([
      "send_status",
      async () => {
        if (send.status !== newStatus) await store.updateSend(send.id, { status: newStatus });
      },
    ]);
  }

  const suppression = SUPPRESSION_FOR[type];
  if (suppression) {
    steps.push([
      "suppress",
      async () => {
        const current = await store.getContact(contactId);
        const alreadySuppressed =
          current?.suppression_reason === suppression.reason &&
          (!suppression.consent || current?.consent_status === suppression.consent);
        if (alreadySuppressed) {
          // The suppression was written on an earlier attempt. Only the queued-send stop may be left to do.
          await store.stopQueuedSends(contactId);
        } else {
          await store.suppressContact(contactId, suppression.reason, suppression.consent ?? undefined);
        }
      },
    ]);
  }

  if (type === "replied") {
    steps.push([
      "reply_status",
      async () => {
        const current = await store.getContact(contactId);
        if (current?.reply_status !== "replied") await store.updateContact(contactId, { reply_status: "replied" });
      },
    ]);
    steps.push(["stop_sends", () => store.stopQueuedSends(contactId)]);
    if (event.positive && brandId) {
      steps.push([
        "positive_task",
        async () => {
          const linked_record = `Contact:${contactId}`;
          const existingTask = await store.findAgentTask({ kind: "positive_reply", linked_record });
          if (!existingTask) {
            await store.createAgentTask({
              agent_role: "Email Ops",
              brand_id: brandId,
              kind: "positive_reply",
              title: `Positive reply from ${contact.name}`,
              status: "open",
              linked_record,
            });
          }
        },
      ]);
    }
  }

  return steps;
}
