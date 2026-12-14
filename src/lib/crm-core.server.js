import { QUOTE_RANK } from "@/lib/crm-constants";

// Which CRM roles may perform each kind of action. Admin (app role) always may.
const AREAS = {
  contacts: ["Admin", "Sourcing", "Marketing", "Email Ops"],
  quotes: ["Admin", "Sourcing"],
  offers: ["Admin", "Sourcing"],
  watches: ["Admin", "Sourcing"],
  content: ["Admin", "Marketing", "Agent"],
  content_approve: ["Admin", "Marketing"],
  campaigns: ["Admin", "Marketing", "Email Ops"],
  campaign_approve: ["Admin", "Email Ops"],
  tasks: ["Admin", "Sourcing", "Marketing", "Email Ops", "Agent"],
  spend: ["Admin", "Marketing"],
};

export const httpError = (status, code, message) => Object.assign(new Error(message), { status, code });
export const field = (u, k) => u[k] ?? u.data?.[k];
export const crmRole = (u) => (u.role === "admin" ? "Admin" : field(u, "crm_role") || null);
export const svc = (ctx) => ctx.getBase44().asServiceRole;
export const first = (res) => (Array.isArray(res) ? res[0] : res?.items?.[0]);
export const actorOf = (u) => ({ id: u.id, type: crmRole(u) === "Agent" ? "agent" : "user", label: u.email });

export function assertCan(user, area) {
  const r = crmRole(user);
  if (!r || !AREAS[area]?.includes(r)) throw httpError(403, "FORBIDDEN", `Your role is not allowed to do this (${area}).`);
  return r;
}

export function assertBrand(user, brandId) {
  if (crmRole(user) === "Admin") return;
  if (!(field(user, "brand_ids") ?? []).includes(brandId)) throw httpError(403, "BRAND_FORBIDDEN", "You do not have access to this brand.");
}

const redact = (entity, rec) =>
  entity === "Watch" && rec ? { ...rec, serial_number: rec.serial_number ? "[restricted]" : undefined, private_photos: rec.private_photos?.length ? ["[restricted]"] : [] } : rec;

export async function audit(ctx, actor, e) {
  await svc(ctx).entities.AuditLog.create({
    actor_id: actor.id,
    actor_type: actor.type,
    actor_label: actor.label,
    action: e.action,
    record_type: e.record_type,
    record_id: e.record_id,
    brand_id: e.brand_id,
    before: redact(e.record_type, e.before) ?? undefined,
    after: redact(e.record_type, e.after) ?? undefined,
    timestamp: new Date().toISOString(),
  });
}

export async function saveRecord(ctx, actor, entity, id, data, action) {
  const E = svc(ctx).entities[entity];
  const before = id ? await E.get(id) : null;
  const rec = id ? await E.update(id, data) : await E.create(data);
  await audit(ctx, actor, {
    action: action ?? (id ? "update" : "create"),
    record_type: entity,
    record_id: rec.id ?? id,
    brand_id: rec.brand_id ?? before?.brand_id,
    before,
    after: rec,
  });
  return rec;
}

export async function removeRecord(ctx, actor, entity, id) {
  const E = svc(ctx).entities[entity];
  const before = await E.get(id);
  await E.delete(id);
  await audit(ctx, actor, { action: "delete", record_type: entity, record_id: id, brand_id: before?.brand_id, before });
  return before;
}

export function newQuoteId() {
  const bytes = crypto.getRandomValues(new Uint8Array(4));
  const code = [...bytes].map((b) => b.toString(36).padStart(2, "0")).join("").slice(0, 6).toUpperCase();
  return `TWO-${new Date().getUTCFullYear()}-${code}`;
}

// Finds or creates a contact and links it to ONE brand only. Never enrolls in marketing for a seller inquiry.
export async function upsertSellerContact(ctx, actor, brandId, c) {
  const s = svc(ctx);
  const email = c.email.trim().toLowerCase();
  const existing = first(await s.entities.Contact.filter({ email }, { limit: 1 }));
  const rel = { brand_id: brandId, relationship_type: "seller", marketing_enrolled: false };
  if (existing) {
    const rels = existing.brand_relationships ?? [];
    if (rels.some((r) => r.brand_id === brandId)) return existing;
    return saveRecord(ctx, actor, "Contact", existing.id, { brand_relationships: [...rels, rel] });
  }
  return saveRecord(ctx, actor, "Contact", null, {
    name: c.name?.trim() || email,
    email,
    phone: c.phone,
    source: c.source ?? "seller_form",
    consent_status: "unknown",
    brand_relationships: [rel],
  });
}

// Hard suppression: block future sends and stop queued ones.
export async function suppressContact(ctx, actor, contactId, reason, consent) {
  const s = svc(ctx);
  const patch = { suppression_reason: reason };
  if (consent) patch.consent_status = consent;
  const rec = await saveRecord(ctx, actor, "Contact", contactId, patch, "suppress");
  await stopQueuedSends(ctx, contactId);
  return rec;
}

export async function stopQueuedSends(ctx, contactId) {
  return svc(ctx).entities.Send.updateMany({ contact_id: contactId, status: "queued" }, { $set: { status: "stopped" } });
}

export const canAdvance = (from, to) => (QUOTE_RANK[to] ?? -1) > (QUOTE_RANK[from] ?? 99);