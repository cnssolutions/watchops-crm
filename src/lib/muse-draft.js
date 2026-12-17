// Muse's drafting logic, free of platform imports so it can be tested without the model.
// The caller supplies `run`, which sends the prompt to the model and returns the parsed draft.
import { z } from "zod";

export const DraftSchema = z.object({
  subject: z.string().max(200),
  body: z.string().max(4000),
  facts_used: z.array(z.string().max(300)).max(20),
  facts_needed: z.array(z.string().max(300)).max(20),
  omitted_claims: z.array(z.string().max(300)).max(20),
});

// Corrections only apply to the brand they were saved for.
export function guidanceFor(corrections, brandId) {
  return (corrections ?? []).filter((c) => c.brand_id === brandId && c.status !== "retired");
}

// Only active promotions are offered to Muse. Drafts (like the $200 promotion until approved) are never stated.
export function activePromotions(playbook) {
  return (playbook?.promotions ?? []).filter((p) => p.status === "active");
}

const list = (xs) => (xs?.length ? xs.map((x) => `- ${x}`).join("\n") : "- (none)");

export function buildEmailPrompt({ brand, task, playbook, examples, guidance, goal }) {
  const promos = activePromotions(playbook);
  return [
    `Brand: ${brand.name}`,
    `Task: ${task.title}`,
    task.description ? `Task details: ${task.description}` : "",
    goal ? `Goal: ${goal}` : "",
    "",
    "PLAYBOOK",
    `Audience: ${playbook.audience || "(not set)"}`,
    `Positioning: ${playbook.positioning || "(not set)"}`,
    `Voice: ${playbook.voice || "(not set)"}`,
    `CTA options: ${(playbook.cta_options ?? []).join(" | ") || "(none)"}`,
    "Do:", list(playbook.rules_do),
    "Don't:", list(playbook.rules_dont),
    "",
    "CONFIRMED FACTS (the only facts you may state as true):",
    list(playbook.confirmed_facts),
    "",
    "UNCONFIRMED (never state these. If the email needs one, use a bracketed placeholder and list it in facts_needed):",
    list([...(playbook.unknown_facts ?? []), ...(playbook.claims_forbidden ?? [])]),
    "",
    "ACTIVE PROMOTIONS (only these may be mentioned):",
    promos.length ? promos.map((p) => `${p.title}: ${p.body}`).join("\n") : "- (none active)",
    "",
    "APPROVED EXAMPLES (match this style, do not copy)",
    examples?.length ? examples.map((e) => `Title: ${e.title}\n${e.body}`).join("\n---\n") : "(none yet)",
    "",
    "LEARNED CORRECTIONS FOR THIS BRAND (apply these)",
    guidance?.length ? guidance.map((c) => `- ${c.reason || "Corrected wording"}: prefer "${c.corrected}"`).join("\n") : "(none yet)",
    "",
    "Write one email. Use only confirmed facts. If you leave out a claim that the brief or task suggests but is unconfirmed, list it in omitted_claims.",
    "Return subject, body, facts_used, facts_needed and omitted_claims.",
  ].filter((line) => line !== undefined).join("\n");
}

// Runs one draft and returns the review fields the task stores.
export async function draftEmail({ run, brand, task, playbook, playbookStatus, examples, corrections, goal }) {
  const guidance = guidanceFor(corrections, brand.id);
  const prompt = buildEmailPrompt({ brand, task, playbook, examples, guidance, goal });
  const draft = DraftSchema.parse(await run(prompt));
  const notes = [
    playbookStatus === "draft" ? "Warning: drafted from an unapproved playbook." : "",
    draft.facts_used.length ? `Facts used: ${draft.facts_used.join("; ")}` : "",
    draft.omitted_claims.length ? `Omitted unconfirmed claims: ${draft.omitted_claims.join("; ")}` : "",
    draft.facts_needed.length ? `Facts needed: ${draft.facts_needed.join("; ")}` : "",
  ].filter(Boolean).join("\n");
  return { subject: draft.subject, body: draft.body, notes, guidanceCount: guidance.length };
}
