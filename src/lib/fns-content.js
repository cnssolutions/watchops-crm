import { z } from "zod";
import { createServerFn } from "@tanstack/react-start";
import { requireUser } from "@/lib/auth-middleware";
import { resolveCommandPerson } from "@/lib/command-people.server";
import { assertCan, assertBrand, svc, saveRecord, actorOf, httpError } from "@/lib/crm-core.server";

const httpsUrl = z.string().url().max(500).refine((u) => u.startsWith("https://"), "Must be an https URL");

export function buildUtm(ctaUrl, platform, brandSlug, key) {
  if (!ctaUrl) return undefined;
  const u = new URL(ctaUrl);
  u.searchParams.set("utm_source", (platform ?? "other").toLowerCase().replace(/\s+/g, "_"));
  u.searchParams.set("utm_medium", "social");
  u.searchParams.set("utm_campaign", brandSlug);
  u.searchParams.set("utm_content", key);
  return u.toString();
}

export const savePost = createServerFn({ method: "POST" }).middleware([requireUser])
  .validator(
    z.object({
      id: z.string().max(64).optional(),
      brand_id: z.string().max(64),
      asset_id: z.string().max(64).optional(),
      title: z.string().trim().min(1).max(160),
      platform: z.enum(["Instagram", "TikTok", "YouTube", "YouTube Shorts", "Facebook", "LinkedIn", "Other"]),
      format: z.string().max(60).optional(),
      owner_id: z.string().max(64).optional(),
      caption: z.string().max(2200).optional(),
      cta: z.string().max(120).optional(),
      cta_url: httpsUrl.optional().or(z.literal("")),
      scheduled_at: z.string().max(40).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const { user } = context;
    assertCan(user, "content");
    assertBrand(user, data.brand_id);
    const s = svc(context);
    const brand = await s.entities.Brand.get(data.brand_id);
    const prev = data.id ? await s.entities.ContentPost.get(data.id) : null;
    if (prev?.status === "published") throw httpError(409, "LOCKED", "Published posts cannot be edited.");
    const { id, ...fields } = data;
    if (fields.owner_id) await resolveCommandPerson(context, fields.owner_id);
    if (prev && fields.brand_id !== prev.brand_id) throw httpError(422, "BRAND_CHANGE", "A post cannot move to another brand.");
    if (fields.asset_id) {
      const asset = await svc(context).entities.ContentAsset.get(fields.asset_id);
      if (asset.brand_id !== fields.brand_id) throw httpError(422, "ASSET_BRAND", "This asset belongs to another brand.");
    }
    const key = prev?.utm_key ?? crypto.randomUUID().slice(0, 8);
    const patch = { ...fields, utm_key: key, utm_url: buildUtm(fields.cta_url, fields.platform, brand.slug, key) };
    if (!prev) Object.assign(patch, { status: "draft", author_id: user.id, owner_id: fields.owner_id ?? user.id });
    // Editing approved content sends it back to draft: the approval no longer applies.
    else if (["approved", "scheduled"].includes(prev.status)) Object.assign(patch, { status: "draft", approved_by: "" });
    return saveRecord(context, actorOf(user), "ContentPost", id, patch);
  });

export const transitionPost = createServerFn({ method: "POST" }).middleware([requireUser])
  .validator(
    z.object({
      id: z.string().max(64),
      to: z.enum(["draft", "in_review", "approved", "scheduled", "published"]),
      post_url: httpsUrl.optional(),
      post_id: z.string().trim().max(120).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const { user } = context;
    assertCan(user, "content");
    const post = await svc(context).entities.ContentPost.get(data.id);
    assertBrand(user, post.brand_id);
    const actor = actorOf(user);
    const from = post.status;
    if (from === "published") throw httpError(409, "LOCKED", "Published posts cannot change status.");
    const patch = { status: data.to };
    let action = "status_change";
    if (data.to === "draft" || data.to === "in_review") {
      patch.approved_by = "";
    } else if (data.to === "approved") {
      assertCan(user, "content_approve");
      if (from !== "in_review") throw httpError(409, "BAD_STATE", "Only posts in review can be approved.");
      if (user.id === post.author_id) throw httpError(403, "SELF_APPROVAL", "A different person than the author must approve this post.");
      patch.approved_by = user.id;
      action = "approve";
    } else if (data.to === "scheduled") {
      if (from !== "approved") throw httpError(409, "BAD_STATE", "Only approved posts can be scheduled.");
      if (!post.scheduled_at) throw httpError(422, "NO_DATE", "Set a publish date first.");
    } else if (data.to === "published") {
      if (!["approved", "scheduled"].includes(from) || !post.approved_by || post.approved_by === post.author_id)
        throw httpError(403, "NOT_APPROVED", "Publishing requires approval by someone other than the author.");
      if (!data.post_url || !data.post_id) throw httpError(422, "LIVE_REF_REQUIRED", "Record the live URL and post ID to publish manually.");
      Object.assign(patch, { post_url: data.post_url, post_id: data.post_id, published_at: new Date().toISOString() });
      action = "publish";
    }
    return saveRecord(context, actor, "ContentPost", data.id, patch, action);
  });