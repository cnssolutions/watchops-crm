import { saveRecord, suppressContact, stopQueuedSends, first, svc } from "@/lib/crm-core.server";
import { WORKER_ACTOR } from "@/lib/worker-api.server";

// Base44-backed store for applyProviderEvent (src/lib/worker-events.js).
// Business writes go through saveRecord, so each one gets an audit entry. Progress bookkeeping
// on the CrmEvent uses a plain update, so retries don't add audit noise.
export function workerEventStore(context) {
  const s = svc(context);
  return {
    findEvent: async (key) => first(await s.entities.CrmEvent.filter({ idempotency_key: key }, { limit: 1 })),
    createEvent: (data) => saveRecord(context, WORKER_ACTOR, "CrmEvent", null, data, "event"),
    updateEvent: (id, patch) => s.entities.CrmEvent.update(id, patch),

    getSend: (id) => s.entities.Send.get(id).catch(() => null),
    findSendByProviderId: async (id) => first(await s.entities.Send.filter({ provider_message_id: id }, { limit: 1 })),
    updateSend: (id, patch) => saveRecord(context, WORKER_ACTOR, "Send", id, patch, "event"),

    getContact: (id) => s.entities.Contact.get(id).catch(() => null),
    updateContact: (id, patch) => saveRecord(context, WORKER_ACTOR, "Contact", id, patch, "event"),
    suppressContact: (id, reason, consent) => suppressContact(context, WORKER_ACTOR, id, reason, consent),
    stopQueuedSends: (contactId) => stopQueuedSends(context, contactId),

    findAgentTask: async ({ kind, linked_record }) => first(await s.entities.AgentTask.filter({ kind, linked_record }, { limit: 1 })),
    createAgentTask: (data) => saveRecord(context, WORKER_ACTOR, "AgentTask", null, data, "event"),
  };
}
