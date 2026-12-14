import { z } from "zod";
import { createServerFn } from "@tanstack/react-start";
import { requireUser } from "@/lib/auth-middleware";
import { QUOTE_KEYS } from "@/lib/crm-constants";
import { assertCan, assertBrand, svc, saveRecord, actorOf, httpError, first, newQuoteId, upsertSellerContact } from "@/lib/crm-core.server";

export const createQuote = createServerFn({ method: "POST" }).middleware([requireUser])
  .validator(
    z.object({
      brand_id: z.string().max(64),
      contact_name: z.string().trim().min(1).max(120),
      contact_email: z.string().trim().email().max(200),
      watch_reference: z.string().trim().min(1).max(160),
      year: z.string().max(10).optional(),
      cash_or_trade_intent: z.enum(["cash", "trade", "undecided"]).default("undecided"),
    }),
  )
  .handler(async ({ data, context }) => {
    const { user } = context;
    assertCan(user, "quotes");
    assertBrand(user, data.brand_id);
    const brand = await svc(context).entities.Brand.get(data.brand_id);
    if (brand.slug !== "watch-offer") throw httpError(422, "WRONG_BRAND", "Seller quotes belong to The Watch Offer.");
    const actor = actorOf(user);
    const contact = await upsertSellerContact(context, actor, brand.id, { name: data.contact_name, email: data.contact_email, source: "manual" });
    return saveRecord(context, actor, "SellerQuote", null, {
      quote_id: newQuoteId(),
      brand_id: brand.id,
      contact_id: contact.id,
      watch_reference: data.watch_reference,
      year: data.year,
      cash_or_trade_intent: data.cash_or_trade_intent,
      status: "quote_requested",
      owner_id: user.id,
      next_action: "Review watch details",
      first_touch_source: "direct",
    });
  });

export const updateQuote = createServerFn({ method: "POST" }).middleware([requireUser])
  .validator(
    z.object({
      id: z.string().max(64),
      status: z.enum(QUOTE_KEYS).optional(),
      lost_reason: z.string().trim().max(500).optional(),
      owner_id: z.string().max(64).optional(),
      next_action: z.string().max(300).optional(),
      condition_notes: z.string().max(2000).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const { user } = context;
    assertCan(user, "quotes");
    const { id, ...patch } = data;
    const quote = await svc(context).entities.SellerQuote.get(id);
    assertBrand(user, quote.brand_id);
    if (patch.status === "lost" && !(patch.lost_reason || quote.lost_reason)) throw httpError(422, "REASON_REQUIRED", "A lost outcome needs a reason.");
    return saveRecord(context, actorOf(user), "SellerQuote", id, patch, patch.status && patch.status !== quote.status ? "status_change" : "update");
  });

export const saveOffer = createServerFn({ method: "POST" }).middleware([requireUser])
  .validator(
    z.object({
      quote_record_id: z.string().max(64),
      amount: z.number().positive().max(100_000_000),
      currency: z.string().length(3).default("USD"),
      expires_at: z.string().max(40).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const { user } = context;
    assertCan(user, "offers");
    const s = svc(context);
    const quote = await s.entities.SellerQuote.get(data.quote_record_id);
    assertBrand(user, quote.brand_id);
    const actor = actorOf(user);
    const prior = (await s.entities.Offer.filter({ quote_id: quote.quote_id }, { limit: 100 })).items;
    for (const o of prior.filter((p) => p.status === "sent" || p.status === "draft")) await saveRecord(context, actor, "Offer", o.id, { status: "superseded" });
    const offer = await saveRecord(context, actor, "Offer", null, {
      quote_id: quote.quote_id,
      brand_id: quote.brand_id,
      amount: data.amount,
      currency: data.currency.toUpperCase(),
      expires_at: data.expires_at,
      revision_number: prior.length + 1,
      status: "sent",
      created_by: user.id,
    });
    if (["quote_requested", "estimate_shown"].includes(quote.status)) await saveRecord(context, actor, "SellerQuote", quote.id, { status: "offer_sent" }, "status_change");
    return offer;
  });

export const setOfferStatus = createServerFn({ method: "POST" }).middleware([requireUser])
  .validator(z.object({ id: z.string().max(64), status: z.enum(["accepted", "declined", "expired"]) }))
  .handler(async ({ data, context }) => {
    assertCan(context.user, "offers");
    const offer = await svc(context).entities.Offer.get(data.id);
    assertBrand(context.user, offer.brand_id);
    return saveRecord(context, actorOf(context.user), "Offer", data.id, { status: data.status });
  });

// Serial numbers, private photos and payout details: Admin and Sourcing only.
export const getWatch = createServerFn({ method: "POST" }).middleware([requireUser])
  .validator(z.object({ quote_id: z.string().max(40) }))
  .handler(async ({ data, context }) => {
    assertCan(context.user, "watches");
    const w = first(await svc(context).entities.Watch.filter({ quote_id: data.quote_id }, { limit: 1 }));
    if (w) assertBrand(context.user, w.brand_id);
    return w ?? null;
  });

export const saveWatch = createServerFn({ method: "POST" }).middleware([requireUser])
  .validator(
    z.object({
      quote_id: z.string().max(40),
      acquisition_status: z.enum(["pending_intake", "in_transit", "inspecting", "acquired", "returned"]),
      serial_number: z.string().max(80).optional(),
      paid_amount: z.number().min(0).max(100_000_000).optional(),
      paid_at: z.string().max(40).optional(),
      inventory_id: z.string().max(80).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const { user } = context;
    assertCan(user, "watches");
    const s = svc(context);
    const quote = first(await s.entities.SellerQuote.filter({ quote_id: data.quote_id }, { limit: 1 }));
    if (!quote) throw httpError(404, "NOT_FOUND", "Quote not found.");
    assertBrand(user, quote.brand_id);
    const existing = first(await s.entities.Watch.filter({ quote_id: data.quote_id }, { limit: 1 }));
    return saveRecord(context, actorOf(user), "Watch", existing?.id, { ...data, brand_id: quote.brand_id });
  });