import { z } from "zod";
import { createServerFn } from "@tanstack/react-start";
import { chat, maxIterations } from "@tanstack/ai";
import { requireUser } from "@/lib/auth-middleware";
import { gatewayModel } from "@/lib/ai.server";
import { assertCan, assertBrand, svc, saveRecord, actorOf, httpError, crmRole, first } from "@/lib/crm-core.server";

const TEXT = (max) => z.string().max(max);
const LIST = (max, itemMax) => z.array(z.string().trim().max(itemMax)).max(max);
const PLAYBOOK_FIELDS = {
  audience: TEXT(1000),
  positioning: TEXT(1000),
  voice: TEXT(1000),
  cta_options: LIST(10, 120),
  rules_do: LIST(30, 300),
  rules_dont: LIST(30, 300),
  claims_allowed: LIST(30, 300),
  claims_forbidden: LIST(30, 300),
  unknown_facts: LIST(40, 300),
};

// Seeds from what the team has stated. Anything not stated is listed as an unknown fact, not invented.
const SEEDS = {
  "The Watch Offer": {
    audience: "Owners of eligible watches priced at $2,000 or more who are considering selling.",
    positioning: "The Watch Offer buys eligible watches priced at $2,000 and up. Sellers request an estimate to start.",
    voice: "Clear, respectful and straightforward. No hype.",
    cta_options: ["Request an estimate"],
    rules_do: ["Direct sellers to request an estimate as the next step.", "State the $2,000 minimum when it matters to the reader."],
    rules_dont: ["Do not promise a specific price or payout before an estimate or inspection.", "Do not state payment timing, fees or payout methods until confirmed."],
    claims_allowed: ["Buys eligible watches priced at $2,000 and up.", "Sellers can request an estimate."],
    claims_forbidden: ["Guaranteed prices.", "Instant or same-day payment (not confirmed).", "Best price in the market (no evidence)."],
    unknown_facts: [
      "What makes a watch eligible (brands, condition, papers, box).",
      "Estimate turnaround time.",
      "When and how payment is made.",
      "Fees or commission.",
      "Shipping, pickup or drop-off options.",
      "Whether the $2,000 minimum is strict.",
    ],
    promotions: [],
  },
  "The Corsa Collection": {
    audience: "Prospective buyers asking about watches for sale.",
    positioning: "The Corsa Collection markets watch inventory and answers buyer inquiries.",
    voice: "Knowledgeable, warm and direct. Specific about what is available.",
    cta_options: ["Ask about this watch"],
    rules_do: ["Answer buyer inquiries directly and specifically.", "Describe only inventory that is confirmed in stock."],
    rules_dont: ["Do not describe a watch's condition, authenticity or price unless confirmed.", "Do not promise availability, holds or discounts."],
    claims_allowed: ["Markets watch inventory.", "Answers buyer inquiries."],
    claims_forbidden: ["Guaranteed availability.", "Unverified authenticity or condition claims."],
    unknown_facts: [
      "Pricing and negotiation policy.",
      "Return and warranty policy.",
      "Authentication process.",
      "Payment and financing options.",
      "Shipping and insurance.",
      "How inventory is kept current.",
    ],
    promotions: [
      {
        title: "$200 Marketplace promotion",
        body: "[Details not yet provided]",
        status: "draft",
        notes: "Brand not confirmed. Terms, dates and eligibility unknown. Keep as a draft until confirmed.",
      },
    ],
  },
};

async function loadBrand(context, id) {
  const brand = await svc(context).entities.Brand.get(id);
  assertBrand(context.user, brand.id ?? id);
  return brand;
}

// Admin only: creates draft playbooks for active brands that have none. Never overwrites an existing playbook.
export const seedDraftPlaybooks = createServerFn({ method: "POST" }).middleware([requireUser])
  .handler(async ({ context }) => {
    if (crmRole(context.user) !== "Admin") throw httpError(403, "FORBIDDEN", "Admins only.");
    const s = svc(context);
    // Every brand, including inactive ones: a playbook still guides their marketing copy.
    const brands = (await s.entities.Brand.filter({}, { limit: 50 })).items;
    const created = [];
    const skipped = [];
    for (const brand of brands) {
      const seed = SEEDS[brand.name];
      if (!seed) {
        skipped.push(brand.name);
        continue;
      }
      const existing = first(await s.entities.BrandPlaybook.filter({ brand_id: brand.id }, { limit: 1 }));
      if (existing) {
        skipped.push(brand.name);
        continue;
      }
      created.push(await saveRecord(context, actorOf(context.user), "BrandPlaybook", null, { brand_id: brand.id, status: "draft", ...seed }, "seed_playbook"));
    }
    return { created: created.map((p) => p.brand_id), skipped };
  });

export const savePlaybook = createServerFn({ method: "POST" }).middleware([requireUser])
  .validator(z.object({ brand_id: z.string().max(64), fields: z.object(PLAYBOOK_FIELDS) }))
  .handler(async ({ data, context }) => {
    assertCan(context.user, "content");
    await loadBrand(context, data.brand_id);
    const s = svc(context);
    const existing = first(await s.entities.BrandPlaybook.filter({ brand_id: data.brand_id, status: "draft" }, { limit: 1 }));
    const patch = { ...data.fields, status: "draft", author_id: context.user.id };
    const actor = actorOf(context.user);
    return existing
      ? saveRecord(context, actor, "BrandPlaybook", existing.id, patch, "edit_playbook")
      : saveRecord(context, actor, "BrandPlaybook", null, { brand_id: data.brand_id, ...patch }, "create_playbook");
  });

// Approval moves the draft to approved and archives the previous approved playbook for that brand.
export const approvePlaybook = createServerFn({ method: "POST" }).middleware([requireUser])
  .validator(z.object({ id: z.string().max(64) }))
  .handler(async ({ data, context }) => {
    const { user } = context;
    assertCan(user, "content_approve");
    const s = svc(context);
    const draft = await s.entities.BrandPlaybook.get(data.id);
    assertBrand(user, draft.brand_id);
    if (draft.status !== "draft") throw httpError(409, "BAD_STATE", "Only drafts can be approved.");
    if (draft.unknown_facts?.length) throw httpError(422, "UNKNOWN_FACTS", "Resolve the unknown facts before approving this playbook.");
    if (user.id === draft.author_id) throw httpError(403, "SELF_APPROVAL", "Someone other than the author must approve this playbook.");
    const actor = actorOf(user);
    const previous = (await s.entities.BrandPlaybook.filter({ brand_id: draft.brand_id, status: "approved" }, { limit: 20 })).items;
    for (const p of previous) await saveRecord(context, actor, "BrandPlaybook", p.id, { status: "archived" }, "archive_playbook");
    return saveRecord(context, actor, "BrandPlaybook", draft.id, { status: "approved", approved_by: user.id, approved_at: new Date().toISOString() }, "approve_playbook");
  });

export const saveExample = createServerFn({ method: "POST" }).middleware([requireUser])
  .validator(
    z.object({
      brand_id: z.string().max(64),
      kind: z.enum(["email", "caption", "script"]),
      title: z.string().trim().min(1).max(160),
      body: z.string().trim().min(1).max(4000),
    }),
  )
  .handler(async ({ data, context }) => {
    const { user } = context;
    assertCan(user, "content_approve");
    assertBrand(user, data.brand_id);
    return saveRecord(context, actorOf(user), "ApprovedExample", null, { ...data, status: "active", author_id: user.id, approved_by: user.id, approved_at: new Date().toISOString() }, "approve_example");
  });

export const createEmailTask = createServerFn({ method: "POST" }).middleware([requireUser])
  .validator(
    z.object({
      brand_id: z.string().max(64),
      title: z.string().trim().min(1).max(200),
      description: z.string().max(2000).optional(),
      campaign_id: z.string().max(64).optional(),
      sequence_step: z.number().int().min(0).max(9).optional(),
      owner_id: z.string().max(64).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const { user } = context;
    assertCan(user, "tasks");
    assertBrand(user, data.brand_id);
    return saveRecord(context, actorOf(user), "AgentTask", null, {
      ...data,
      kind: "email_draft",
      agent_role: "Email Ops",
      status: "open",
      review_status: "none",
      playbook_status: "none",
    }, "assign_email_task");
  });

async function loadTask(context, id) {
  const task = await svc(context).entities.AgentTask.get(id);
  if (task.kind !== "email_draft") throw httpError(422, "WRONG_KIND", "This task is not an email draft.");
  assertBrand(context.user, task.brand_id);
  return task;
}

const DraftSchema = z.object({
  subject: z.string().max(200),
  body: z.string().max(4000),
  facts_used: z.array(z.string().max(300)).max(20),
  facts_needed: z.array(z.string().max(300)).max(20),
});

// Reads the brand's playbook, approved examples and saved corrections, then drafts one email for review.
export const runEmailDraftTask = createServerFn({ method: "POST" }).middleware([requireUser])
  .validator(z.object({ task_id: z.string().max(64), goal: z.string().trim().max(400).optional() }))
  .handler(async ({ data, context }) => {
    const { user } = context;
    assertCan(user, "content");
    const s = svc(context);
    const task = await loadTask(context, data.task_id);
    const brand = await s.entities.Brand.get(task.brand_id);

    const playbooks = (await s.entities.BrandPlaybook.filter({ brand_id: brand.id, status: { $in: ["approved", "draft"] } }, { sort: "-created_date", limit: 10 })).items;
    const playbook = playbooks.find((p) => p.status === "approved") ?? playbooks.find((p) => p.status === "draft");
    if (!playbook) throw httpError(422, "NO_PLAYBOOK", `${brand.name} has no playbook yet.`);
    const playbookStatus = playbook.status;
    const examples = (await s.entities.ApprovedExample.filter({ brand_id: brand.id, kind: "email", status: "active" }, { sort: "-created_date", limit: 5 })).items;
    const corrections = (await s.entities.MuseCorrection.filter({ brand_id: brand.id, status: "active" }, { sort: "-created_date", limit: 20 })).items;

    const list = (xs) => (xs?.length ? xs.map((x) => `- ${x}`).join("\n") : "- (none)");
    const prompt = [
      `Brand: ${brand.name}`,
      `Task: ${task.title}`,
      task.description ? `Task details: ${task.description}` : "",
      data.goal ? `Goal: ${data.goal}` : "",
      "",
      "PLAYBOOK",
      `Audience: ${playbook.audience || "(not set)"}`,
      `Positioning: ${playbook.positioning || "(not set)"}`,
      `Voice: ${playbook.voice || "(not set)"}`,
      `CTA options: ${(playbook.cta_options ?? []).join(" | ") || "(none)"}`,
      "Do:", list(playbook.rules_do),
      "Don't:", list(playbook.rules_dont),
      "Allowed claims:", list(playbook.claims_allowed),
      "Forbidden claims:", list(playbook.claims_forbidden),
      "Facts not yet confirmed (do not state these as facts):", list(playbook.unknown_facts),
      "",
      "APPROVED EXAMPLES (match this style, do not copy)",
      examples.length ? examples.map((e) => `Title: ${e.title}\n${e.body}`).join("\n---\n") : "(none yet)",
      "",
      "LEARNED CORRECTIONS (apply these)",
      corrections.length ? corrections.map((c) => `- ${c.reason || "Corrected wording"}: prefer "${c.corrected}"`).join("\n") : "(none yet)",
      "",
      "Write one email. Use only facts from the playbook and task. Where a needed fact is missing, use a bracketed placeholder such as [turnaround time] and list it in facts_needed. Never invent prices, timelines, guarantees or availability.",
      "Return subject, body, facts_used (facts from the playbook you relied on) and facts_needed.",
    ].filter((line) => line !== undefined).join("\n");

    const draft = await chat({
      adapter: gatewayModel(context.getBase44()),
      threadId: `task-${task.id}`,
      messages: [{ role: "user", content: prompt }],
      systemPrompts: ["You are Muse, the email drafting agent for a marketing team. Drafts go to a person for review and are never sent automatically."],
      outputSchema: DraftSchema,
      agentLoopStrategy: maxIterations(1),
    });

    const notes = [
      playbookStatus === "draft" ? "Warning: drafted from an unapproved playbook." : "",
      draft.facts_used.length ? `Facts used: ${draft.facts_used.join("; ")}` : "",
      draft.facts_needed.length ? `Facts needed: ${draft.facts_needed.join("; ")}` : "",
    ].filter(Boolean).join("\n");

    return saveRecord(context, actorOf(user), "AgentTask", task.id, {
      status: "in_progress",
      review_status: "drafted",
      playbook_status: playbookStatus,
      output_subject: draft.subject,
      output_body: draft.body,
      output_notes: notes,
      drafted_at: new Date().toISOString(),
    }, "muse_draft");
  });

// A person's edit to the draft. Changing a drafted output marks it edited.
export const saveTaskOutput = createServerFn({ method: "POST" }).middleware([requireUser])
  .validator(z.object({ task_id: z.string().max(64), subject: z.string().trim().min(1).max(200), body: z.string().trim().min(1).max(4000) }))
  .handler(async ({ data, context }) => {
    assertCan(context.user, "content");
    const task = await loadTask(context, data.task_id);
    const changed = data.subject !== task.output_subject || data.body !== task.output_body;
    const review = task.review_status === "approved" ? "approved" : changed && task.review_status !== "none" ? "edited" : task.review_status;
    return saveRecord(context, actorOf(context.user), "AgentTask", task.id, { output_subject: data.subject, output_body: data.body, review_status: review }, "edit_draft");
  });

// Approval is by someone with content approval rights. It closes the task.
export const decideTask = createServerFn({ method: "POST" }).middleware([requireUser])
  .validator(z.object({ task_id: z.string().max(64), decision: z.enum(["approve", "reject"]) }))
  .handler(async ({ data, context }) => {
    const { user } = context;
    assertCan(user, "content_approve");
    const task = await loadTask(context, data.task_id);
    if (!task.output_body) throw httpError(409, "NO_DRAFT", "Draft an email before deciding.");
    if (data.decision === "approve") {
      return saveRecord(context, actorOf(user), "AgentTask", task.id, { status: "done", review_status: "approved" }, "approve_draft");
    }
    return saveRecord(context, actorOf(user), "AgentTask", task.id, { status: "open", review_status: "none" }, "reject_draft");
  });

// Saves a person's correction as guidance for future drafts of this brand.
export const saveCorrection = createServerFn({ method: "POST" }).middleware([requireUser])
  .validator(
    z.object({
      task_id: z.string().max(64),
      field: z.enum(["subject", "body"]),
      original: z.string().max(4000),
      corrected: z.string().trim().min(1).max(4000),
      reason: z.string().trim().max(300).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const { user } = context;
    assertCan(user, "content");
    const task = await loadTask(context, data.task_id);
    if (data.original === data.corrected) throw httpError(422, "NO_CHANGE", "The correction matches the original.");
    return saveRecord(context, actorOf(user), "MuseCorrection", null, {
      brand_id: task.brand_id,
      task_id: task.id,
      field: data.field,
      original: data.original,
      corrected: data.corrected,
      reason: data.reason || undefined,
      status: "active",
      author_id: user.id,
    }, "save_correction");
  });
