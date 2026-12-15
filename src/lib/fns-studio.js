import { z } from "zod";
import { createServerFn } from "@tanstack/react-start";
import { chat, maxIterations } from "@tanstack/ai";
import { requireUser } from "@/lib/auth-middleware";
import { gatewayModel } from "@/lib/ai.server";
import { assertCan, assertBrand, svc, saveRecord, actorOf, httpError } from "@/lib/crm-core.server";
import { buildUtm } from "@/lib/fns-content";

const PLATFORM_VERSIONS = ["Instagram", "TikTok", "YouTube Shorts", "Facebook"];
const httpsUrl = z.string().url().max(500).refine((u) => u.startsWith("https://"), "Must be an https URL");
// Files come from the Base44 upload integration and are private. Only that prefix is accepted.
const fileRef = z.object({
  file_uri: z.string().min(1).max(500).refine((u) => u.startsWith("private/"), "Not an uploaded file"),
  name: z.string().trim().min(1).max(200),
  note: z.string().max(500).optional(),
});

// Loads an asset and checks the caller may see its brand. Every asset function goes through this.
async function loadAsset(context, id) {
  const asset = await svc(context).entities.ContentAsset.get(id);
  assertBrand(context.user, asset.brand_id);
  return asset;
}

const allFiles = (a) => [...(a.raw_files ?? []), ...(a.revisions ?? []), ...(a.finals ?? [])];

export const saveAsset = createServerFn({ method: "POST" }).middleware([requireUser])
  .validator(
    z.object({
      id: z.string().max(64).optional(),
      brand_id: z.string().max(64),
      name: z.string().trim().min(1).max(160),
      type: z.enum(["video", "image", "carousel", "doc"]),
      brief: z.string().max(4000).optional(),
      editor_id: z.string().max(64).optional(),
      due_at: z.string().max(40).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const { user } = context;
    assertCan(user, "content");
    assertBrand(user, data.brand_id);
    const { id, ...fields } = data;
    const actor = actorOf(user);
    if (!id) return saveRecord(context, actor, "ContentAsset", null, { ...fields, status: "draft", author_id: user.id, version: 1, raw_files: [], revisions: [], finals: [] });
    const prev = await loadAsset(context, id);
    if (prev.brand_id !== fields.brand_id) throw httpError(422, "BRAND_CHANGE", "An asset cannot move to another brand.");
    if (prev.status === "archived") throw httpError(409, "LOCKED", "Archived assets cannot be edited. Restore them first.");
    return saveRecord(context, actor, "ContentAsset", id, fields);
  });

// Attaches an uploaded file as raw footage, an editing revision or a finished export.
export const addAssetFile = createServerFn({ method: "POST" }).middleware([requireUser])
  .validator(z.object({ asset_id: z.string().max(64), role: z.enum(["raw", "revision", "final"]), file: fileRef }))
  .handler(async ({ data, context }) => {
    const { user } = context;
    assertCan(user, "content");
    const asset = await loadAsset(context, data.asset_id);
    if (asset.status === "archived") throw httpError(409, "LOCKED", "Archived assets cannot change.");
    const now = new Date().toISOString();
    const entry = { ...data.file, uploaded_by: user.id, uploaded_at: now };
    const patch = {};
    if (data.role === "raw") {
      patch.raw_files = [...(asset.raw_files ?? []), entry];
    } else if (data.role === "revision") {
      patch.revisions = [...(asset.revisions ?? []), { ...entry, version: (asset.revisions ?? []).length + 1 }];
    } else {
      patch.finals = [...(asset.finals ?? []), { ...entry, version: (asset.finals ?? []).length + 1 }];
    }
    // New edits invalidate an earlier approval: a final needs a fresh review, a revision goes back to editing.
    if (["approved", "in_review"].includes(asset.status) && data.role !== "raw") {
      Object.assign(patch, {
        status: data.role === "revision" ? "editing" : "in_review",
        approved_by: "",
        approved_at: "",
        approved_final_uri: "",
      });
    }
    return saveRecord(context, actorOf(user), "ContentAsset", data.asset_id, patch, `add_${data.role}`);
  });

// Short-lived link to a file that belongs to this asset. Any other path is refused.
export const getAssetFileUrl = createServerFn({ method: "POST" }).middleware([requireUser])
  .validator(z.object({ asset_id: z.string().max(64), file_uri: z.string().max(500) }))
  .handler(async ({ data, context }) => {
    assertCan(context.user, "content");
    const asset = await loadAsset(context, data.asset_id);
    if (!allFiles(asset).some((f) => f.file_uri === data.file_uri)) throw httpError(404, "NOT_FOUND", "That file is not attached to this asset.");
    const { signed_url } = await svc(context).integrations.Core.CreateFileSignedUrl({ file_uri: data.file_uri, expires_in: 300 });
    return { signed_url };
  });

const TRANSITIONS = ["editing", "in_review", "approved", "draft", "archived"];

// Brief → Editing → In review → Approved. Approval needs a finished export and a reviewer who did not edit or author it.
export const transitionAsset = createServerFn({ method: "POST" }).middleware([requireUser])
  .validator(z.object({ id: z.string().max(64), to: z.enum(TRANSITIONS) }))
  .handler(async ({ data, context }) => {
    const { user } = context;
    assertCan(user, "content");
    const asset = await loadAsset(context, data.id);
    const from = asset.status;
    const patch = { status: data.to };
    let action = "status_change";
    if (data.to === "editing") {
      if (!["draft", "in_review", "approved"].includes(from)) throw httpError(409, "BAD_STATE", "Only briefs and reviews can go back to editing.");
      if (!asset.editor_id) throw httpError(422, "NO_EDITOR", "Assign an editor first.");
    } else if (data.to === "in_review") {
      if (from !== "editing") throw httpError(409, "BAD_STATE", "Only assets in editing can be sent for review.");
      if (!(asset.finals ?? []).length) throw httpError(422, "NO_EXPORT", "Attach a finished export before sending for review.");
    } else if (data.to === "approved") {
      assertCan(user, "content_approve");
      if (from !== "in_review") throw httpError(409, "BAD_STATE", "Only assets in review can be approved.");
      if (user.id === asset.author_id || user.id === asset.editor_id) throw httpError(403, "SELF_APPROVAL", "Someone other than the author or editor must approve.");
      const latest = asset.finals[asset.finals.length - 1];
      Object.assign(patch, { approved_by: user.id, approved_at: new Date().toISOString(), approved_final_uri: latest.file_uri });
      action = "approve";
    } else if (data.to === "draft") {
      if (from === "archived") action = "restore";
      Object.assign(patch, { approved_by: "", approved_at: "", approved_final_uri: "" });
    } else if (data.to === "archived") {
      if (from === "archived") throw httpError(409, "BAD_STATE", "Already archived.");
      action = "archive";
    }
    return saveRecord(context, actorOf(user), "ContentAsset", data.id, patch, action);
  });

// Saves the AI draft or the team's edits to hooks, script, captions and editing notes. Nothing is saved until a person does it.
export const saveAssetCopy = createServerFn({ method: "POST" }).middleware([requireUser])
  .validator(
    z.object({
      asset_id: z.string().max(64),
      hooks: z.array(z.string().trim().max(200)).max(10),
      script: z.string().max(4000),
      editing_notes: z.string().max(2000),
      shot_list: z.array(ShotSchema).max(30).default([]),
      on_screen_captions: z.array(z.string().max(120)).max(30).default([]),
      canva_cover_brief: z.string().max(1000).default(""),
      captions: captionsSchema,
    }),
  )
  .handler(async ({ data, context }) => {
    assertCan(context.user, "content");
    const asset = await loadAsset(context, data.asset_id);
    if (asset.status === "archived") throw httpError(409, "LOCKED", "Archived assets cannot change.");
    const { asset_id, ...fields } = data;
    return saveRecord(context, actorOf(context.user), "ContentAsset", asset_id, fields, "save_copy");
  });

const ShotSchema = z.object({
  shot: z.number().int().min(1).max(30),
  visual: z.string().max(400),
  duration_s: z.number().min(0).max(60),
  on_screen_text: z.string().max(120),
});

const captionsSchema = z.object({ instagram: z.string().max(2200), tiktok: z.string().max(2200), youtube_shorts: z.string().max(2200), facebook: z.string().max(2200) });

const DraftSchema = z.object({
  hooks: z.array(z.string().max(200)).max(5),
  script: z.string().max(4000),
  shot_list: z.array(ShotSchema).max(30),
  on_screen_captions: z.array(z.string().max(120)).max(30),
  canva_cover_brief: z.string().max(1000),
  editing_notes: z.string().max(2000),
  captions: captionsSchema,
});

// Muse drafts hooks, a script, captions and editing notes from the brief. Output is a draft for a person to accept.
export const draftContentPackage = createServerFn({ method: "POST" }).middleware([requireUser])
  .validator(z.object({ asset_id: z.string().max(64), goal: z.string().trim().max(400).optional() }))
  .handler(async ({ data, context }) => {
    assertCan(context.user, "content");
    const asset = await loadAsset(context, data.asset_id);
    const brand = await svc(context).entities.Brand.get(asset.brand_id);
    // Works from the brief alone: no uploaded footage is needed to plan the shoot or edit.
    const prompt = [
      `Brand: ${brand.name}`,
      `Asset: ${asset.name} (${asset.type})`,
      `Brief: ${asset.brief || "(none given)"}`,
      data.goal ? `Goal for this piece: ${data.goal}` : "",
      "Format: a 9:16 vertical Reel of 20 to 40 seconds, for Instagram and Facebook, with the same story adapted for TikTok and YouTube Shorts.",
      "Use only facts from the brief. Do not invent prices, stock, sales results, testimonials, timelines or guarantees. If the brief lacks a fact, write a bracketed placeholder such as [fact to confirm] instead.",
      "Hooks: 3 to 5 opening lines of under 15 words each. The first hook is the one shown in the first 2 seconds.",
      "Script: the spoken or voiceover script, in beats.",
      "Shot list: 4 to 10 shots in order. For each: what the viewer sees, how many seconds, and any on-screen text. Note where the shot could be filmed by a person or sourced from existing footage.",
      "On-screen captions: the text overlays in order, short enough to read in one glance.",
      "Canva cover brief: the cover graphic in one paragraph. Give the headline, the supporting line, the visual subject, the layout, and the brand colors to use if known.",
      "Editing notes: pacing, cuts, music, and what to avoid.",
      "Captions: one per platform, each suited to its audience and under 2200 characters.",
    ].filter(Boolean).join("\n");
    const draft = await chat({
      adapter: gatewayModel(context.getBase44()),
      threadId: `asset-${asset.id}`,
      messages: [{ role: "user", content: prompt }],
      systemPrompts: ["You are Muse, the content drafting agent for a watch brand's marketing team. You write production plans and drafts for a human to review before anything is shot, edited or published."],
      outputSchema: DraftSchema,
      agentLoopStrategy: maxIterations(1),
    });
    return draft;
  });

// Creates one post per platform from an approved asset, each with its own caption, date and approval.
export const createPlatformVersions = createServerFn({ method: "POST" }).middleware([requireUser])
  .validator(
    z.object({
      asset_id: z.string().max(64),
      versions: z
        .array(
          z.object({
            platform: z.enum(PLATFORM_VERSIONS),
            caption: z.string().trim().min(1).max(2200),
            scheduled_at: z.string().max(40).optional(),
            cta_url: httpsUrl.optional().or(z.literal("")),
            owner_id: z.string().max(64).optional(),
          }),
        )
        .min(1)
        .max(4),
    }),
  )
  .handler(async ({ data, context }) => {
    const { user } = context;
    assertCan(user, "content");
    const asset = await loadAsset(context, data.asset_id);
    if (asset.status !== "approved") throw httpError(409, "NOT_APPROVED", "Only approved assets can be scheduled.");
    const s = svc(context);
    const existing = (await s.entities.ContentPost.filter({ asset_id: asset.id }, { limit: 50 })).items ?? [];
    const taken = new Set(existing.map((p) => p.platform));
    const dupes = data.versions.filter((v) => taken.has(v.platform)).map((v) => v.platform);
    if (new Set(data.versions.map((v) => v.platform)).size !== data.versions.length) throw httpError(422, "DUPLICATE", "Each platform can appear once.");
    if (dupes.length) throw httpError(409, "DUPLICATE", `${dupes.join(", ")} already has a version for this asset.`);
    const brand = await s.entities.Brand.get(asset.brand_id);
    const actor = actorOf(user);
    const created = [];
    for (const v of data.versions) {
      const key = crypto.randomUUID().slice(0, 8);
      const fields = {
        brand_id: asset.brand_id,
        asset_id: asset.id,
        title: asset.name,
        platform: v.platform,
        format: v.platform === "YouTube Shorts" ? "Short" : undefined,
        caption: v.caption,
        cta_url: v.cta_url || undefined,
        utm_key: key,
        utm_url: buildUtm(v.cta_url || undefined, v.platform, brand.slug, key),
        scheduled_at: v.scheduled_at ? new Date(v.scheduled_at).toISOString() : undefined,
        owner_id: v.owner_id || user.id,
        author_id: user.id,
        status: "draft",
      };
      created.push(await saveRecord(context, actor, "ContentPost", null, fields, "create_version"));
    }
    return { created };
  });

