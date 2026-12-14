import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { jsonError, readJson, secret, verifySignature, WORKER_ACTOR } from "@/lib/worker-api.server";
import { saveRecord, suppressContact, stopQueuedSends, first } from "@/lib/crm-core.server";

const Body = z.object({
  idempotency_key: z.string().min(8).max(200),
  type: z.enum(["delivered", "bounced", "complained", "opted_out", "replied"]),
  send_id: z.string().max(64).optional(),
  provider_message_id: z.string().max(200).optional(),
  contact_id: z.string().max(64).optional(),
  positive: z.boolean().optional(),
  payload: z.record(z.string(), z.any()).optional(),
});

export const Route = createFileRoute("/api/worker/events")({
  server: {
    handlers: {
      POST: async ({ request, context }) => {
        const key = secret("PROVIDER_WEBHOOK_SECRET");
        if (!key) return jsonError(503, "not_configured", "Provider webhook secret is not configured.");
        const { raw, body, error } = await readJson(request);
        if (!(await verifySignature(raw, request.headers.get("x-signature"), key))) return jsonError(401, "invalid_signature", "Signature check failed.");
        if (error) return error;
        const parsed = Body.safeParse(body);
        if (!parsed.success) return jsonError(422, "validation_failed", parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
        const e = parsed.data;
        const s = context.getBase44().asServiceRole;

        if (first(await s.entities.CrmEvent.filter({ idempotency_key: e.idempotency_key }, { limit: 1 }))) return Response.json({ ok: true, duplicate: true });

        let send = null;
        if (e.send_id) send = await s.entities.Send.get(e.send_id).catch(() => null);
        else if (e.provider_message_id) send = first(await s.entities.Send.filter({ provider_message_id: e.provider_message_id }, { limit: 1 }));
        const contactId = send?.contact_id ?? e.contact_id;
        if (!contactId) return jsonError(422, "unknown_contact", "Event does not match a send or contact.");
        const contact = await s.entities.Contact.get(contactId).catch(() => null);
        if (!contact) return jsonError(404, "not_found", "Contact not found.");
        const brandId = send?.brand_id;

        await saveRecord(context, WORKER_ACTOR, "CrmEvent", null, {
          type: e.type,
          brand_id: brandId,
          contact_id: contactId,
          source: "worker",
          idempotency_key: e.idempotency_key,
          payload: { send_id: send?.id, provider_message_id: e.provider_message_id, positive: e.positive },
          received_at: new Date().toISOString(),
        }, "event");

        const sendStatus = { delivered: "delivered", bounced: "bounced", complained: "complained", opted_out: "opted_out", replied: "replied" }[e.type];
        if (send && !(e.type === "delivered" && ["bounced", "complained", "opted_out", "replied"].includes(send.status)))
          await saveRecord(context, WORKER_ACTOR, "Send", send.id, { status: sendStatus }, "event");

        if (e.type === "bounced") await suppressContact(context, WORKER_ACTOR, contactId, "bounced");
        if (e.type === "complained") await suppressContact(context, WORKER_ACTOR, contactId, "complained", "opted_out");
        if (e.type === "opted_out") await suppressContact(context, WORKER_ACTOR, contactId, "opted_out", "opted_out");
        if (e.type === "replied") {
          await saveRecord(context, WORKER_ACTOR, "Contact", contactId, { reply_status: "replied" }, "event");
          await stopQueuedSends(context, contactId);
          if (e.positive && brandId)
            await saveRecord(context, WORKER_ACTOR, "AgentTask", null, {
              agent_role: "Email Ops",
              brand_id: brandId,
              kind: "positive_reply",
              title: `Positive reply from ${contact.name}`,
              status: "open",
              linked_record: `Contact:${contactId}`,
            });
        }
        return Response.json({ ok: true, duplicate: false });
      },
    },
  },
});