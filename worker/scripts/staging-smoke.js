// Smoke test against a STAGING CRM. Forces the mock provider, so nothing is sent to a real inbox.
// It touches only the one synthetic send for SMOKE_CONTACT_EMAIL. Every other queued send is left alone.
//
// Required environment (set in your shell, never in the repo):
//   STAGING_BASE44_URL   https URL of the staging CRM; the host must contain "staging"
//   WORKER_API_TOKEN     the staging worker token (must match the staging CRM)
//   PROVIDER_WEBHOOK_SECRET  the staging provider webhook secret
//   SMOKE_CONTACT_EMAIL  email of the synthetic contact seeded on staging
//   SENDERS              JSON brand-slug to sender map, e.g. {"watch-offer":"The Watch Offer <offers@example.com>"}
//   STAGING_CONFIRM=yes  required, so the script is never run by accident

import { runSendCycle } from "../src/sendCycle.js";
import { createBase44Client } from "../src/base44Client.js";
import { createMockProvider } from "../src/providers/mock.js";
import { hmacSha256Hex } from "../src/crypto.js";
import { handleProviderWebhook } from "../src/webhook.js";
import { loadSenders } from "../src/config.js";

function fail(message, code = 1) {
  console.error(`smoke: ${message}`);
  process.exit(code);
}

function requireEnv(name) {
  const value = (process.env[name] ?? "").trim();
  if (!value) fail(`${name} is not set`, 2);
  return value;
}

if (process.env.STAGING_CONFIRM !== "yes") fail("set STAGING_CONFIRM=yes to run the staging smoke test", 2);

const baseUrl = requireEnv("STAGING_BASE44_URL").replace(/\/+$/, "");
let host;
try {
  host = new URL(baseUrl).host;
} catch {
  fail("STAGING_BASE44_URL is not a valid URL", 2);
}
if (!baseUrl.startsWith("https://") || !host.includes("staging")) {
  fail("STAGING_BASE44_URL must be an https URL whose host contains 'staging'", 2);
}

const token = requireEnv("WORKER_API_TOKEN");
const webhookSecret = requireEnv("PROVIDER_WEBHOOK_SECRET");
const contactEmail = requireEnv("SMOKE_CONTACT_EMAIL").toLowerCase();
const senders = loadSenders(process.env);
if (Object.keys(senders).length === 0) fail("SENDERS is not set", 2);

const env = {
  BASE44_API_URL: baseUrl,
  WORKER_API_TOKEN: token,
  PROVIDER_WEBHOOK_SECRET: webhookSecret,
  PROVIDER: "mock",
  MAX_PER_RUN: "1",
  SENDERS: process.env.SENDERS,
};

const realClient = createBase44Client({ baseUrl, token });
const results = [];
let targetItem = null;

// Step 1 (queue): look for the synthetic contact's queued send, page by page.
let cursor;
for (let page = 0; page < 20 && !targetItem; page += 1) {
  const response = await realClient.fetchPendingPage({ limit: 200, cursor });
  targetItem = (response.data ?? []).find((item) => item.contact?.email?.toLowerCase() === contactEmail) ?? null;
  if (!response.next_cursor) break;
  cursor = response.next_cursor;
}
if (!targetItem) {
  fail(
    `no queued send found for ${contactEmail}. Seed it on staging first: an active Brand (slug watch-offer), an approved email Campaign with list_source_verified true, an approved Sequence with one step, a Contact enrolled in that brand with consent not opted out, and a queued Send for that contact.`,
    3,
  );
}
console.log(`queue: found queued send ${targetItem.id} (brand ${targetItem.brand})`);

// Only the synthetic send is offered to the cycle. Other queued sends stay queued.
const scopedClient = {
  async fetchPendingPage() {
    return { data: [targetItem], next_cursor: null, has_more: false };
  },
  async reportSendResult(id, result) {
    const response = await realClient.reportSendResult(id, result);
    results.push({ id, result, response });
    return response;
  },
};

// Step 2 (send + result): mock provider, then report the result to staging.
const summary = await runSendCycle(env, { client: scopedClient, provider: createMockProvider(), senders });
if (summary.sent !== 1 || summary.reportErrors !== 0) {
  fail(`send cycle did not finish cleanly: ${JSON.stringify(summary)}`, 4);
}
const sentResult = results[0];
console.log(`result: staging accepted status "${sentResult.result.status}" (provider_message_id ${sentResult.result.provider_message_id})`);

// Step 3 (event callback): a signed "delivered" event. Delivered is harmless, so no contact is suppressed.
const eventBody = JSON.stringify({
  type: "delivered",
  eventId: `smoke-${Date.now()}`,
  sendId: targetItem.id,
  providerMessageId: sentResult.result.provider_message_id,
});
const request = new Request("https://worker.smoke.local/webhooks/provider", {
  method: "POST",
  headers: { "content-type": "application/json", "x-signature": await hmacSha256Hex(webhookSecret, eventBody) },
  body: eventBody,
});
const eventResponse = await handleProviderWebhook(request, env, { client: realClient });
if (eventResponse.status !== 202) {
  fail(`event callback returned ${eventResponse.status}, expected 202`, 5);
}
console.log("event: staging accepted the signed delivered event (202)");

console.log("");
console.log("smoke passed for the API steps. Check these in the staging CRM screens (the worker API has no read route):");
console.log(`  - the Send ${targetItem.id} shows status "delivered" with provider mock`);
console.log("  - a CrmEvent of type delivered exists for this contact, one time only");
console.log(`  - ${contactEmail} is not suppressed and not opted out`);
