import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { jsonError, readJson, secret, verifySignature, SELLER_ACTOR } from "@/lib/worker-api.server";
import { first, newQuoteId, saveRecord, svc, upsertSellerContact } from "@/lib/crm-core.server";

// UTM values must never carry personal data.
const utmStr = z.string().max(100).refine((v) => !/[@\s]{1}.*@|@/.test(v), "must not contain personal data").optional();

// First release: the website sends quote requests only. Offers, inspections, and payouts are
// updated inside the CRM by staff, so this route rejects every other event type.
const Body = z.object({
  idempotency_key: z.string().min(8).max(200),
  type: z.literal("quote_requested"),
  contact: z.object({ name: z.string().max(120).optional(), email: z.string().email().max(200), phone: z.string().max(40).optional() }),
  watch: z
    .object({
      reference: z.string().max(160).optional(),
      year: z.string().max(10).optional(),
      accessories: z.enum(["box_and_papers", "box_only", "papers_only", "none"]).optional(),
      condition_notes: z.string().max(2000).optional(),
      photo_references: z.array(z.string().max(300)).max(20).optional(),
    })
    .optional(),
  cash_or_trade_intent: z.enum(["cash", "trade", "undecided"]).optional(),
  utm_source: utmStr,
  utm_medium: utmStr,
  utm_campaign: utmStr,
  utm_content: utmStr,
  first_touch_source: utmStr,
  last_non_direct_source: utmStr,
});

// Server-to-server only. The website's backend signs the body with SELLER_EVENTS_SECRET, so the
// secret never reaches a browser. The old shared-secret header is removed.
//
// Resumable: the CrmEvent is written first with the quote id already chosen. A retry reuses that id,
// so a failure partway through never produces a second quote.
export const Route = createFileRoute("/api/public-routes/events/seller")({
  server: {
    handlers: {
      POST: async ({ request, context }) => {
        const key = secret("SELLER_EVENTS_SECRET");
        if (!key) return jsonError(503, "not_configured", "Seller events secret is not configured.");
        const { raw, body, error } = await readJson(request);
        if (!(await verifySignature(raw, request.headers.get("x-signature"), key))) {
          return jsonError(401, "unauthorized", "Missing or invalid signature.");
        }
        if (error) return error;
        const parsed = Body.safeParse(body);
        if (!parsed.success) return jsonError(422, "validation_failed", parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
        const e = parsed.data;
        const s = svc(context);

        const existing = first(await s.entities.CrmEvent.filter({ idempotency_key: e.idempotency_key }, { limit: 1 }));
        if (existing?.state === "completed") {
          return Response.json({ ok: true, duplicate: true, quote_id: existing.quote_id ?? null });
        }

        // Seller events always belong to The Watch Offer, never to Corsa.
        const brand = first(await s.entities.Brand.filter({ slug: "watch-offer" }, { limit: 1 }));
        if (!brand) return jsonError(409, "brand_missing", "The Watch Offer brand is not set up.");

        // Find-or-create: safe to repeat on a retry.
        const contact = await upsertSellerContact(context, SELLER_ACTOR, brand.id, e.contact);
        const quoteId = existing?.quote_id ?? newQuoteId();

        const eventRecord =
          existing ??
          (await saveRecord(context, SELLER_ACTOR, "CrmEvent", null, {
            type: e.type,
            brand_id: brand.id,
            contact_id: contact.id,
            quote_id: quoteId,
            source: "seller_form",
            idempotency_key: e.idempotency_key,
            payload: { utm_source: e.utm_source, utm_medium: e.utm_medium, utm_campaign: e.utm_campaign, utm_content: e.utm_content },
            received_at: new Date().toISOString(),
            state: "processing",
          }, "event"));

        const quote = first(await s.entities.SellerQuote.filter({ quote_id: quoteId }, { limit: 1 }));
        if (!quote) {
          const fields = {
            watch_reference: e.watch?.reference,
            year: e.watch?.year,
            accessories: e.watch?.accessories,
            condition_notes: e.watch?.condition_notes,
            photo_references: e.watch?.photo_references,
            cash_or_trade_intent: e.cash_or_trade_intent,
            utm_source: e.utm_source,
            utm_medium: e.utm_medium,
            utm_campaign: e.utm_campaign,
            utm_content: e.utm_content,
            last_non_direct_source: e.last_non_direct_source,
          };
          Object.keys(fields).forEach((k) => fields[k] === undefined && delete fields[k]);
          await saveRecord(context, SELLER_ACTOR, "SellerQuote", null, {
            ...fields,
            quote_id: quoteId,
            brand_id: brand.id,
            contact_id: contact.id,
            status: "quote_requested",
            first_touch_source: e.first_touch_source ?? e.utm_source ?? "direct",
            next_action: "Review watch details",
          });
        }

        await s.entities.CrmEvent.update(eventRecord.id, { state: "completed" });
        return Response.json({ ok: true, duplicate: false, quote_id: quoteId, status: "quote_requested" });
      },
    },
  },
});
