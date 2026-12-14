import { z } from "zod";
import { createServerFn } from "@tanstack/react-start";
import { requireUser } from "@/lib/auth-middleware";
import { assertCan, assertBrand, svc, saveRecord, suppressContact, actorOf, httpError, first, crmRole } from "@/lib/crm-core.server";

const rel = z.object({
  brand_id: z.string().max(64),
  relationship_type: z.enum(["seller", "buyer", "partner"]),
  marketing_enrolled: z.boolean(),
});

export const saveContact = createServerFn({ method: "POST" }).middleware([requireUser])
  .validator(
    z.object({
      id: z.string().max(64).optional(),
      name: z.string().trim().min(1).max(120),
      email: z.string().trim().toLowerCase().email().max(200),
      phone: z.string().max(40).optional(),
      company_id: z.string().max(64).optional(),
      source: z.string().max(120).optional(),
      region: z.string().max(120).optional(),
      notes: z.string().max(2000).optional(),
      consent_status: z.enum(["opted_in", "opted_out", "unknown"]),
      buyer_segment: z.enum(["private_collector", "first_time_buyer", "gift_buyer"]).optional(),
      brand_relationships: z.array(rel).min(1).max(2),
    }),
  )
  .handler(async ({ data, context }) => {
    const { user } = context;
    assertCan(user, "contacts");
    data.brand_relationships.forEach((r) => assertBrand(user, r.brand_id));
    const { id, ...fields } = data;
    const s = svc(context);
    const dupe = first(await s.entities.Contact.filter({ email: fields.email }, { limit: 1 }));
    if (dupe && dupe.id !== id) throw httpError(409, "DUPLICATE", "A contact with this email already exists.");
    const prev = id ? await s.entities.Contact.get(id) : null;
    // Suppressed or opted-out contacts can never be marketing-enrolled.
    const blocked = (prev?.suppression_reason || fields.consent_status === "opted_out");
    fields.brand_relationships = fields.brand_relationships.map((r) => ({
      ...r,
      marketing_enrolled: r.relationship_type === "seller" || blocked ? false : r.marketing_enrolled,
    }));
    return saveRecord(context, actorOf(user), "Contact", id, fields);
  });

export const setSuppression = createServerFn({ method: "POST" }).middleware([requireUser])
  .validator(z.object({ id: z.string().max(64), suppressed: z.boolean(), reason: z.enum(["manual", "bounced", "complained", "opted_out"]).optional() }))
  .handler(async ({ data, context }) => {
    const { user } = context;
    assertCan(user, "contacts");
    const contact = await svc(context).entities.Contact.get(data.id);
    if (data.suppressed) return suppressContact(context, actorOf(user), data.id, data.reason ?? "manual", data.reason === "opted_out" ? "opted_out" : undefined);
    if (crmRole(user) !== "Admin") throw httpError(403, "FORBIDDEN", "Only admins can lift a suppression.");
    if (["bounced", "complained"].includes(contact.suppression_reason)) throw httpError(409, "HARD_SUPPRESSION", "Bounces and complaints are permanently suppressed.");
    return saveRecord(context, actorOf(user), "Contact", data.id, { suppression_reason: "" }, "unsuppress");
  });

export const saveCompany = createServerFn({ method: "POST" }).middleware([requireUser])
  .validator(
    z.object({
      id: z.string().max(64).optional(),
      name: z.string().trim().min(1).max(160),
      type: z.enum(["jeweler", "dealer", "estate professional", "seller", "buyer", "other"]),
      location: z.string().max(160).optional(),
      source_list_id: z.string().max(80).optional(),
      brand_ids: z.array(z.string().max(64)).max(2),
    }),
  )
  .handler(async ({ data, context }) => {
    assertCan(context.user, "contacts");
    data.brand_ids.forEach((b) => assertBrand(context.user, b));
    const { id, ...fields } = data;
    return saveRecord(context, actorOf(context.user), "Company", id, fields);
  });