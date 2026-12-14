import { z } from "zod";
import { createServerFn } from "@tanstack/react-start";
import { requireUser } from "@/lib/auth-middleware";
import { assertCan, assertBrand, svc, saveRecord, actorOf, httpError } from "@/lib/crm-core.server";

export const saveCampaign = createServerFn({ method: "POST" }).middleware([requireUser])
  .validator(
    z.object({
      id: z.string().max(64).optional(),
      brand_id: z.string().max(64),
      name: z.string().trim().min(1).max(160),
      channel: z.enum(["email", "social", "paid", "other"]),
      list_source: z.string().max(300).optional(),
      list_source_verified: z.boolean().optional(),
      owner_id: z.string().max(64).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const { user } = context;
    assertCan(user, "campaigns");
    assertBrand(user, data.brand_id);
    const { id, ...fields } = data;
    const prev = id ? await svc(context).entities.Campaign.get(id) : null;
    if (fields.list_source_verified !== undefined && fields.list_source_verified !== !!prev?.list_source_verified) assertCan(user, "campaign_approve");
    if (fields.list_source_verified === undefined) delete fields.list_source_verified;
    if (!prev) Object.assign(fields, { status: "draft", author_id: user.id, owner_id: fields.owner_id ?? user.id, list_source_verified: fields.list_source_verified ?? false });
    else if (["approved", "pending_approval"].includes(prev.status) && (fields.list_source !== prev.list_source || fields.name !== prev.name))
      Object.assign(fields, { status: "draft", approval_by: "", approval_at: "", list_source_verified: false });
    return saveRecord(context, actorOf(user), "Campaign", id, fields);
  });

export const transitionCampaign = createServerFn({ method: "POST" }).middleware([requireUser])
  .validator(z.object({ id: z.string().max(64), to: z.enum(["pending_approval", "approved", "paused", "archived", "draft"]) }))
  .handler(async ({ data, context }) => {
    const { user } = context;
    assertCan(user, "campaigns");
    const s = svc(context);
    const c = await s.entities.Campaign.get(data.id);
    assertBrand(user, c.brand_id);
    const patch = { status: data.to };
    let action = "status_change";
    if (data.to === "pending_approval") {
      if (c.status !== "draft") throw httpError(409, "BAD_STATE", "Only drafts can be submitted for approval.");
      if (!c.list_source) throw httpError(422, "NO_LIST_SOURCE", "Add a list source first.");
    }
    if (data.to === "approved") {
      assertCan(user, "campaign_approve");
      const brand = await s.entities.Brand.get(c.brand_id);
      if (brand.status !== "active") throw httpError(409, "BRAND_INACTIVE", `${brand.name} is not active.`);
      if (!c.list_source_verified) throw httpError(422, "LIST_NOT_VERIFIED", "The list source must be verified before approval.");
      if (user.id === c.author_id) throw httpError(403, "SELF_APPROVAL", "A different person than the creator must approve this campaign.");
      if (!["pending_approval", "paused"].includes(c.status)) throw httpError(409, "BAD_STATE", "Submit the campaign for approval first.");
      Object.assign(patch, { approval_by: user.id, approval_at: new Date().toISOString() });
      action = "approve";
    }
    return saveRecord(context, actorOf(user), "Campaign", data.id, patch, action);
  });