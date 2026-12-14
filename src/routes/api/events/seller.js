import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { jsonError, readJson, safeEqual, secret, verifySignature, SELLER_ACTOR } from "@/lib/worker-api.server";
import { saveRecord, upsertSellerContact, newQuoteId, canAdvance, first } from "@/lib/crm-core.server";

// UTM values must never carry personal data.
const utmStr = z.string().max(100).refine((v) => !/[@\s]{1}.*@|@/.test(v), "must not contain personal data").optional();
const Body = z.object({
  idempotency_key: z.string().min(8).max(200),
  type: z.enum(["quote_requested", "estimate_shown", "offer_sent", "offer_accepted", "inspection_completed", "watch_acquired"]),
  quote_id: z.string().max(40).optional(),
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
  estimate_low: z.number().min(0).optional(),
  estimate_high: z.number().min(0).optional(),
  utm_source: utmStr,
  utm_medium: utmStr,
  utm_campaign: utmStr,
  utm_content: utmStr,
  first_touch_source: utmStr,
  last_non_direct_source: utmStr,
});

export const Route = createFileRoute("/api/events/seller")({
  server: {
    handlers: {
      POST: async ({ request, context }) => {
        const key = secret("SELLER_EVENTS_SECRET");
        if (!key) return jsonError(503, "not_configured", "Seller events secret is not configured.");
        const { raw, body, error } = await readJson(request);
        const sig = request.headers.get("x-signature");
        const shared = request.headers.get("x-shared-secret");
        const ok = sig ? await verifySignature(raw, sig, key) : shared ? safeEqual(shared, key) : false;
        if (!ok) return jsonError(401, "unauthorized", "Missing or invalid signature or shared secret.");
        if (error) return error;
        const parsed = Body.safeParse(body);
        if (!parsed.success) return jsonError(422, "validation_failed", parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
        const e = parsed.data;
        const s = context.getBase44().asServiceRole;

        const dup = first(await s.entities.CrmEvent.filter({ idempotency_key: e.idempotency_key }, { limit: 1 }));
        if (dup) return Response.json({ ok: true, duplicate: true, quote_id: dup.quote_id ?? null });

        // Seller events always belong to The Watch Offer, never to Corsa.
        const brand = first(await s.entities.Brand.filter({ slug: "watch-offer" }, { limit: 1 }));
        if (!brand) return jsonError(409, "brand_missing", "The Watch Offer brand is not set up.");

        let quote = e.quote_id ? first(await s.entities.SellerQuote.filter({ quote_id: e.quote_id }, { limit: 1 })) : null;
        if (e.quote_id && !quote) return jsonError(404, "quote_not_found", "Unknown quote_id.");
        if (!quote && e.type !== "quote_requested") return jsonError(422, "quote_id_required", "quote_id is required for this event type.");

        const contact = await upsertSellerContact(context, SELLER_ACTOR, brand.id, e.contact);
        const fields = {
          watch_reference: e.watch?.reference,
          year: e.watch?.year,
          accessories: e.watch?.accessories,
          condition_notes: e.watch?.condition_notes,
          photo_references: e.watch?.photo_references,
          cash_or_trade_intent: e.cash_or_trade_intent,
          estimate_low: e.estimate_low,
          estimate_high: e.estimate_high,
          estimate_timestamp: e.type === "estimate_shown" ? new Date().toISOString() : undefined,
          utm_source: e.utm_source,
          utm_medium: e.utm_medium,
          utm_campaign: e.utm_campaign,
          utm_content: e.utm_content,
          last_non_direct_source: e.last_non_direct_source,
        };
        Object.keys(fields).forEach((k) => fields[k] === undefined && delete fields[k]);

        if (!quote) {
          quote = await saveRecord(context, SELLER_ACTOR, "SellerQuote", null, {
            ...fields,
            quote_id: newQuoteId(),
            brand_id: brand.id,
            contact_id: contact.id,
            status: "quote_requested",
            first_touch_source: e.first_touch_source ?? e.utm_source ?? "direct",
            next_action: "Review watch details",
          });
        } else {
          const patch = { ...fields };
          if (canAdvance(quote.status, e.type)) patch.status = e.type;
          if (!quote.first_touch_source && e.first_touch_source) patch.first_touch_source = e.first_touch_source;
          quote = await saveRecord(context, SELLER_ACTOR, "SellerQuote", quote.id, patch, patch.status ? "status_change" : "update");
        }

        await saveRecord(context, SELLER_ACTOR, "CrmEvent", null, {
          type: e.type,
          brand_id: brand.id,
          contact_id: contact.id,
          quote_id: quote.quote_id,
          source: "seller_form",
          idempotency_key: e.idempotency_key,
          payload: { utm_source: e.utm_source, utm_medium: e.utm_medium, utm_campaign: e.utm_campaign, utm_content: e.utm_content },
          received_at: new Date().toISOString(),
        }, "event");
        return Response.json({ ok: true, duplicate: false, quote_id: quote.quote_id, status: quote.status });
      },
    },
  },
});