import { createFileRoute } from "@tanstack/react-router";
import { verifyCaller } from "@/lib/auth-middleware";
import { jsonError, safeEqual, secret } from "@/lib/worker-api.server";
import { loadSaleshandyTestConfig } from "@/lib/saleshandy/provider";
import { mapSaleshandyEvent } from "@/lib/saleshandy/events";
import { sha256Hex } from "@/lib/saleshandy/crypto";
import { applyProviderEvent } from "@/lib/worker-events";
import { workerEventStore } from "@/lib/worker-event-store.server";

export const Route = createFileRoute("/api/public-routes/saleshandy/webhook")({
  server: {
    middleware: [verifyCaller(({ request }) => {
      const key = secret("SALESHANDY_WEBHOOK_SECRET");
      return key?.length >= 32 && safeEqual(key, request.headers.get("x-watchops-webhook-token")) ? { provider: "saleshandy" } : null;
    })],
    handlers: {
      POST: async ({ request, context }) => {
        // Authenticated transport check only; never process or store events in probe mode.
        // The URL used for live tracking must not contain this query parameter.
        if (new URL(request.url).searchParams.get("connection_test") === "1") {
          return Response.json({ connected: true, test_only: true, events_recorded: false });
        }
        let mapping;
        try { mapping = loadSaleshandyTestConfig({ SALESHANDY_TEST_MAP: secret("SALESHANDY_TEST_MAP") }); }
        catch { return jsonError(503, "not_configured", "Saleshandy test mapping not configured."); }
        const limit = 65536;
        if (Number(request.headers.get("content-length") ?? "0") > limit) return jsonError(413, "too_large", "Body too large.");
        const raw = await request.text();
        if (new TextEncoder().encode(raw).length > limit) return jsonError(413, "too_large", "Body too large.");
        let payload;
        try { payload = JSON.parse(raw); }
        catch { return jsonError(400, "invalid_json", "Invalid JSON."); }
        const event = await mapSaleshandyEvent(payload, mapping, await sha256Hex(raw));
        if (!event) return Response.json({ accepted: true, ignored: true }, { status: 202 });
        try {
          const store = workerEventStore(context);
          const send = await store.getSend(mapping.sendId);
          if (send?.provider !== "saleshandy" || send.provider_message_id !== event.providerMessageId ||
              send.campaign_id !== mapping.campaignId) return jsonError(409, "not_linked", "Test send not linked; retry.");
          const contact = await store.getContact(send.contact_id);
          if (contact?.email?.toLowerCase() !== mapping.recipient.toLowerCase()) return jsonError(409, "not_linked", "Test contact not linked.");
          await applyProviderEvent({ type: event.type, idempotency_key: event.eventId,
            provider_message_id: event.providerMessageId }, store);
          return Response.json({ accepted: true }, { status: 202 });
        } catch {
          return jsonError(502, "processing_failed", "Event could not be applied; retry.");
        }
      },
    },
  },
});
