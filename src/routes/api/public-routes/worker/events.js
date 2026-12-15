import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { jsonError, readJson, requireBearer } from "@/lib/worker-api.server";
import { applyProviderEvent, ContactNotFoundError, EVENT_TYPES, UnknownContactError } from "@/lib/worker-events";
import { workerEventStore } from "@/lib/worker-event-store.server";

const Body = z.object({
  idempotency_key: z.string().min(8).max(200),
  type: z.enum(EVENT_TYPES),
  send_id: z.string().max(64).optional(),
  provider_message_id: z.string().max(200).optional(),
  contact_id: z.string().max(64).optional(),
  positive: z.boolean().optional(),
});

// Called by the sending worker, which verifies the provider's signature first. This route checks
// the worker's bearer token. It lives under /api/public-routes/ because the caller has no user login.
export const Route = createFileRoute("/api/public-routes/worker/events")({
  server: {
    handlers: {
      POST: async ({ request, context }) => {
        const denied = requireBearer(request);
        if (denied) return denied;
        const { body, error } = await readJson(request);
        if (error) return error;
        const parsed = Body.safeParse(body);
        if (!parsed.success) return jsonError(422, "validation_failed", parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));

        try {
          const result = await applyProviderEvent(parsed.data, workerEventStore(context));
          return Response.json({ ok: true, duplicate: result.duplicate });
        } catch (err) {
          if (err instanceof UnknownContactError) return jsonError(422, "unknown_contact", err.message);
          if (err instanceof ContactNotFoundError) return jsonError(404, "not_found", err.message);
          // Anything else is a partial failure. Return 500 so the worker reports it and the provider retries.
          // The next attempt resumes from the steps that did not finish.
          return jsonError(500, "processing_failed", "Event could not be fully applied; retry.");
        }
      },
    },
  },
});
