import { test } from "node:test";
import assert from "node:assert/strict";
import { mapSmartleadEvent } from "../src/providers/smartlead-events.js";
import { smartleadRef } from "../src/providers/smartlead.js";
import { normalizeEvent } from "../src/webhook.js";

const HASH = "abc123";
const lead = "lead@example.com";

test("EMAIL_REPLY maps to replied with the lead's reference", async () => {
  const m = await mapSmartleadEvent({ event_type: "EMAIL_REPLY", campaign_id: 900001, from_email: lead, reply_body: "private text" }, { rawBodyHash: HASH });
  assert.equal(m.type, "replied");
  assert.equal(m.providerMessageId, await smartleadRef(900001, lead));
  assert.equal(m.eventId, `smartlead:${HASH}`);
});

test("reply body never reaches the normalized event", async () => {
  const m = await mapSmartleadEvent({ event_type: "EMAIL_REPLY", campaign_id: 900001, from_email: lead, reply_body: "private text" }, { rawBodyHash: HASH });
  const n = normalizeEvent(m);
  assert.ok(!JSON.stringify(n).includes("private text"));
  assert.deepEqual(Object.keys(n).sort(), ["idempotency_key", "provider_message_id", "type"]);
});

test("EMAIL_BOUNCE maps to bounced", async () => {
  const m = await mapSmartleadEvent({ event_type: "EMAIL_BOUNCE", campaign_id: 900001, to_email: lead }, { rawBodyHash: HASH });
  assert.equal(m.type, "bounced");
});

test("LEAD_UNSUBSCRIBED maps to opted_out", async () => {
  const m = await mapSmartleadEvent({ event_type: "LEAD_UNSUBSCRIBED", campaign_id: 900001, lead_email: lead }, { rawBodyHash: HASH });
  assert.equal(m.type, "opted_out");
});

test("EMAIL_SENT and FIRST_EMAIL_SENT map to sent, keyed by the same reference as enrollment", async () => {
  for (const t of ["EMAIL_SENT", "FIRST_EMAIL_SENT"]) {
    const m = await mapSmartleadEvent({ event_type: t, campaign_id: 900001, to_email: lead }, { rawBodyHash: HASH });
    assert.equal(m.type, "sent", t);
    assert.equal(m.providerMessageId, await smartleadRef(900001, lead));
  }
});

test("opens, clicks and category changes are ignored, not forwarded", async () => {
  for (const t of ["EMAIL_OPEN", "EMAIL_LINK_CLICK", "LEAD_CATEGORY_UPDATED"]) {
    const m = await mapSmartleadEvent({ event_type: t, campaign_id: 900001, to_email: lead }, { rawBodyHash: HASH });
    assert.equal(m.ignored, true, t);
  }
});

test("a payload missing its lead or campaign is ignored", async () => {
  const m = await mapSmartleadEvent({ event_type: "EMAIL_REPLY" }, { rawBodyHash: HASH });
  assert.equal(m.ignored, true);
});

test("a non-object payload is ignored", async () => {
  assert.equal((await mapSmartleadEvent("x", { rawBodyHash: HASH })).ignored, true);
});
