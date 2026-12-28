import { test } from "node:test";
import assert from "node:assert/strict";
import { draftEmail, buildEmailPrompt, guidanceFor, activePromotions } from "../src/lib/muse-draft.js";

// Tests Muse's drafting path without the live model. `run` stands in for the model call and returns
// the draft a model would produce. The prompt is what the model would see, so it is checked directly.

const WATCH = { id: "brand-watch", name: "The Watch Offer" };
const CORSA = { id: "brand-corsa", name: "The Corsa Collection" };
const TASK = { id: "task-1", title: "Reply to sellers asking about the estimate", description: "" };
const PLAYBOOK = {
  audience: "Owners of eligible watches priced at $2,000 or more.",
  positioning: "Buys eligible watches priced at $2,000 and up. Sellers request an estimate to start.",
  voice: "Clear and respectful.",
  cta_options: ["Request an estimate"],
  rules_do: ["Direct sellers to request an estimate."],
  rules_dont: ["Do not promise a price before an estimate."],
  confirmed_facts: ["Buys eligible watches priced at $2,000 and up.", "Sellers request an estimate to start."],
  unknown_facts: ["Estimate turnaround time.", "Terms of the $200 Marketplace promotion."],
  claims_forbidden: ["Instant or same-day payment (not confirmed)."],
  promotions: [{ title: "$200 Marketplace promotion", body: "[Terms not yet confirmed]", status: "draft" }],
};

// A model reply that follows the rules: confirmed facts only, unconfirmed claims omitted and listed.
const GOOD_REPLY = {
  subject: "Your estimate request",
  body: "Thanks for reaching out. Buys eligible watches priced at $2,000 and up. Request an estimate to start. Turnaround: [turnaround time to confirm].",
  facts_used: ["Buys eligible watches priced at $2,000 and up.", "Sellers request an estimate to start."],
  facts_needed: ["Estimate turnaround time."],
  omitted_claims: ["Instant or same-day payment."],
};

test("the Watch Offer draft states only confirmed facts and flags the omitted claim", async () => {
  let seen;
  const out = await draftEmail({
    run: async (prompt) => {
      seen = prompt;
      return GOOD_REPLY;
    },
    brand: WATCH,
    task: TASK,
    playbook: PLAYBOOK,
    playbookStatus: "approved",
    examples: [],
    corrections: [],
  });
  assert.equal(out.subject, "Your estimate request");
  assert.match(out.notes, /Omitted unconfirmed claims: Instant or same-day payment\./);
  assert.match(out.notes, /Facts needed: Estimate turnaround time\./);
  assert.match(seen, /CONFIRMED FACTS \(the only facts you may state as true\):\n- Buys eligible watches priced at \$2,000 and up\./);
  assert.match(seen, /UNCONFIRMED \(never state these/);
});

test("the $200 Marketplace promotion (draft) is never offered to Muse", async () => {
  const prompt = buildEmailPrompt({ brand: WATCH, task: TASK, playbook: PLAYBOOK, examples: [], guidance: [] });
  assert.equal(activePromotions(PLAYBOOK).length, 0);
  assert.match(prompt, /ACTIVE PROMOTIONS \(only these may be mentioned\):\n- \(none active\)/);
  // The promotion is listed as unconfirmed (so Muse knows not to state it), but never as an active promotion.
  const activeSection = prompt.split("ACTIVE PROMOTIONS")[1].split("APPROVED EXAMPLES")[0];
  assert.doesNotMatch(activeSection, /200 Marketplace/);
});

test("a draft from an unapproved playbook is warned in the notes", async () => {
  const out = await draftEmail({ run: async () => GOOD_REPLY, brand: WATCH, task: TASK, playbook: PLAYBOOK, playbookStatus: "draft", examples: [], corrections: [] });
  assert.match(out.notes, /^Warning: drafted from an unapproved playbook\./);
});

test("an out-of-shape model reply is rejected rather than saved", async () => {
  await assert.rejects(draftEmail({ run: async () => ({ subject: "x" }), brand: WATCH, task: TASK, playbook: PLAYBOOK, playbookStatus: "approved", examples: [], corrections: [] }));
});

test("a saved correction affects the next Watch Offer draft, and not Corsa's", async () => {
  const before = { corrections: [] };
  const correction = {
    id: "corr-1",
    brand_id: WATCH.id,
    status: "active",
    reason: "Never state a payout timeline before it is confirmed",
    corrected: "Once we have looked at your watch, we will send an estimate.",
  };

  // Before the correction: no learned guidance for either brand.
  let beforeWatch;
  await draftEmail({ run: async (p) => ((beforeWatch = p), GOOD_REPLY), brand: WATCH, task: TASK, playbook: PLAYBOOK, playbookStatus: "approved", examples: [], corrections: before.corrections });
  assert.match(beforeWatch, /LEARNED CORRECTIONS FOR THIS BRAND \(apply these\)\n\(none yet\)/);

  // After the correction: the next Watch Offer draft carries it.
  let afterWatch;
  await draftEmail({ run: async (p) => ((afterWatch = p), GOOD_REPLY), brand: WATCH, task: TASK, playbook: PLAYBOOK, playbookStatus: "approved", examples: [], corrections: [correction] });
  assert.match(afterWatch, /prefer "Once we have looked at your watch, we will send an estimate\."/);

  // Corsa's next draft does not carry the Watch Offer correction.
  let corsa;
  await draftEmail({ run: async (p) => ((corsa = p), GOOD_REPLY), brand: CORSA, task: TASK, playbook: PLAYBOOK, playbookStatus: "approved", examples: [], corrections: [correction] });
  assert.match(corsa, /LEARNED CORRECTIONS FOR THIS BRAND \(apply these\)\n\(none yet\)/);
  assert.doesNotMatch(corsa, /Once we have looked at your watch/);
});

test("guidanceFor never returns another brand's or retired corrections", () => {
  const corrections = [
    { brand_id: WATCH.id, status: "active", corrected: "a" },
    { brand_id: CORSA.id, status: "active", corrected: "b" },
    { brand_id: WATCH.id, status: "retired", corrected: "c" },
  ];
  assert.deepEqual(guidanceFor(corrections, WATCH.id).map((c) => c.corrected), ["a"]);
  assert.deepEqual(guidanceFor(corrections, CORSA.id).map((c) => c.corrected), ["b"]);
});
