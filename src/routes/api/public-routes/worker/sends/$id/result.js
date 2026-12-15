import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { jsonError, requireBearer, readJson, WORKER_ACTOR } from "@/lib/worker-api.server";
import { saveRecord, suppressContact } from "@/lib/crm-core.server";
import { applySendResult } from "@/lib/worker-events";

const Body = z.object({
  status: z.enum(["enrolled", "sent", "failed", "bounced"]),
  provider: z.string().max(60).optional(),
  provider_message_id: z.string().max(200).optional(),
  sent_at: z.string().max(40).optional(),
});

export const Route = createFileRoute("/api/public-routes/worker/sends/$id/result")({
  server: {
    handlers: {
      POST: async ({ request, params, context }) => {
        const denied = requireBearer(request);
        if (denied) return denied;
        const { body, error } = await readJson(request);
        if (error) return error;
        const parsed = Body.safeParse(body);
        if (!parsed.success) return jsonError(422, "validation_failed", parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
        const s = context.getBase44().asServiceRole;
        const send = await s.entities.Send.get(params.id).catch(() => null);
        if (!send) return jsonError(404, "not_found", "Send not found.");
        const r = parsed.data;
        // Enrolled and sent are different states: an enrolled lead is not yet a sent message.
        // applySendResult keeps late or repeated reports from moving a send backwards.
        const next = applySendResult(send.status, r.status);
        if (!next) return Response.json({ ok: true, duplicate: true, id: send.id, status: send.status });
        const patch = { status: next, provider: r.provider, provider_message_id: r.provider_message_id };
        if (next === "sent") patch.sent_at = r.sent_at ?? new Date().toISOString();
        await saveRecord(context, WORKER_ACTOR, "Send", send.id, patch, "result");
        if (next === "bounced") await suppressContact(context, WORKER_ACTOR, send.contact_id, "bounced");
        return Response.json({ ok: true, duplicate: false, id: send.id, status: next });
      },
    },
  },
});