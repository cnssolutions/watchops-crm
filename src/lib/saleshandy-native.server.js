import { secrets } from "base44:runtime";
import { checkSaleshandyConnection, eligibleTest } from "./saleshandy/connection";
import { loadSaleshandyTestConfig, createSaleshandyProvider, saleshandyRef } from "./saleshandy/provider";
import { crmRole, first, svc, saveRecord, actorOf, httpError } from "@/lib/crm-core.server";
import { applySendResult } from "@/lib/worker-events";

function admin(ctx) {
  if (crmRole(ctx.user) !== "Admin") throw httpError(403, "FORBIDDEN", "Admins only.");
}
export async function checkNativeSaleshandy(ctx) {
  admin(ctx);
  return checkSaleshandyConnection(secrets.get("SALESHANDY_API_KEY"));
}

// No recurring job or bulk send. Explicit admin action, owned recipient only, opt-in required.
export async function runNativeSaleshandyTest(ctx) {
  admin(ctx);
  if (secrets.get("SALESHANDY_TEST_ENABLED") !== "true") throw httpError(409, "TEST_DISABLED", "Test sending is disabled.");
  let mapping;
  try { mapping = loadSaleshandyTestConfig({ SALESHANDY_TEST_MAP: secrets.get("SALESHANDY_TEST_MAP") }); }
  catch { throw httpError(409, "TEST_NOT_CONFIGURED", "Test mapping is missing or invalid."); }
  const key = secrets.get("SALESHANDY_API_KEY");
  if (!key) throw httpError(409, "NOT_CONFIGURED", "Saleshandy key is missing.");
  const s = svc(ctx);
  const send = await s.entities.Send.get(mapping.sendId);
  const campaign = await s.entities.Campaign.get(mapping.campaignId);
  const brand = await s.entities.Brand.get(campaign.brand_id);
  const contact = await s.entities.Contact.get(send.contact_id);
  const sequence = first(await s.entities.Sequence.filter({ campaign_id: campaign.id, status: "approved" }, { limit: 1 }));
  if (!eligibleTest({ mapping, send, campaign, brand, contact, sequence })) {
    throw httpError(409, "TEST_NOT_ELIGIBLE", "Only a new approved, opted-in, single-step owned-inbox test is permitted.");
  }
  const ref = await saleshandyRef(mapping.sequenceId, mapping.stepId, mapping.recipient);
  // Record the provider reference before the call so early webhooks can match it. If any
  // request is ambiguous, leave it reserved and require manual reconciliation, not retry.
  await saveRecord(ctx, actorOf(ctx.user), "Send", send.id, { provider: "saleshandy", provider_message_id: ref }, "saleshandy_test_reserved");
  const provider = createSaleshandyProvider({ apiKey: key, mapping });
  try {
    await provider.send({ sendId: send.id, campaignId: campaign.id, from: mapping.sender,
      to: contact.email, subject: sequence.steps[0].subject, body: sequence.steps[0].body });
  } catch {
    return { state: "reconcile" };
  }
  const current = await s.entities.Send.get(send.id);
  const next = applySendResult(current.status, "enrolled");
  if (next) await saveRecord(ctx, actorOf(ctx.user), "Send", send.id, { status: next }, "saleshandy_test_enrolled");
  return { state: next ?? current.status };
}
