import { test } from "node:test";
import assert from "node:assert/strict";
import { createSaleshandyProvider, loadSaleshandyTestConfig, saleshandyRef } from "../src/providers/saleshandy.js";
import { getProvider } from "../src/providers/index.js";
import { runSendCycle } from "../src/sendCycle.js";
import { handleSaleshandyWebhook } from "../src/webhook.js";

const mapping = { campaignId: "c1", sendId: "s1", sequenceId: "139223", stepId: "step1",
  emailFieldId: "fEmail", subjectFieldId: "fSubject", bodyFieldId: "fBody",
  recipient: "owned-test@example.com", sender: "sender@example.com" };
const token = "a".repeat(40);
const env = { BASE44_API_URL: "https://crm.example.com", PROVIDER: "saleshandy",
  SALESHANDY_API_KEY: "fake-key", SALESHANDY_TEST_MAP: JSON.stringify(mapping),
  SALESHANDY_WEBHOOK_SECRET: token, ALLOWED_SEND_IDS: "s1", MAX_PER_RUN: "1",
  MAX_CONSECUTIVE_FAILURES: "1", SALESHANDY_TEST_ENABLED: "true", SENDING_ENABLED: "true" };
const message = { sendId:"s1", campaignId:"c1", from:"Test <sender@example.com>",
  to:mapping.recipient, subject:"Test", body:"Approved test copy" };
const fakeResponse = (status) => Response.json({payload:[{email: mapping.recipient, status}]}, {status:201});
const event = (name) => ({event:name, prospect:{email:mapping.recipient}, sequence:{
  id:mapping.sequenceId, stepID:mapping.stepId, senderEmail:mapping.sender}, receivedReplyMessage:"private"});
const request = (body, secret=token) => new Request("https://worker.example.com/webhooks/saleshandy", {
  method:"POST", body:JSON.stringify(body), headers:{"x-watchops-webhook-token":secret}});
test("mapping and factory fail closed without credentials", () => {
  assert.throws(()=>loadSaleshandyTestConfig({}));
  assert.throws(()=>getProvider("saleshandy", {...env,SALESHANDY_API_KEY:""}));
  assert.equal(getProvider("saleshandy",env).name,"saleshandy");
});
test("test scope and sending switches stop all external activity", async () => {
  assert.equal((await runSendCycle({...env,SENDING_ENABLED:"false"})).disabled,true);
  for (const patch of [{SALESHANDY_TEST_ENABLED:"false"},{ALLOWED_SEND_IDS:"s1,s2"},{ALLOWED_SEND_IDS:"s2"},{MAX_PER_RUN:"2"}]) {
    await assert.rejects(runSendCycle({...env,...patch}), /scoped single-test/);
  }
});
test("approved synthetic message enrolls, never claims sent", async () => {
  const provider = createSaleshandyProvider({apiKey:"fake",mapping,fetchImpl:async(url,opts)=>{
    assert.equal(url,"https://open-api.saleshandy.com/v1/prospects/import");
    assert.equal(opts.headers["x-api-key"],"fake");
    assert.equal(opts.redirect,"error");
    const body=JSON.parse(opts.body);
    assert.equal(body.stepId,mapping.stepId);
    assert.equal(body.conflictAction,"noUpdate");
    assert.deepEqual(body.prospectList[0].fields.map(f=>f.value),[message.to,message.subject,message.body]);
    return fakeResponse(10000);
  }});
  assert.deepEqual(await provider.send(message),{state:"enrolled",providerMessageId:await saleshandyRef(mapping.sequenceId,mapping.stepId,message.to)});
  await assert.rejects(provider.send({...message,to:"other@example.com"}), /scope/);
});
test("duplicate or unknown outcome stays unconfirmed, opted-out is rejected",async()=>{
  for (const [status,expected] of [[10600,"TransientSendError"],[10200,"TransientSendError"],[10800,"PermanentSendError"]]) {
    const provider=createSaleshandyProvider({mapping,apiKey:"fake",fetchImpl:async()=>fakeResponse(status)});
    await assert.rejects(provider.send(message),{name:expected});
  }
});
test("webhook authenticates and maps exact scoped events, strips message content",async()=>{
  const events=[];
  const client={postEvent:async(e)=>events.push(e)};
  assert.equal((await handleSaleshandyWebhook(request(event("email-sent"),"wrong"),env,{client})).status,401);
  assert.equal((await handleSaleshandyWebhook(request(event("email-opened")),env,{client})).status,202);
  assert.equal((await handleSaleshandyWebhook(request({...event("email-sent"),prospect:{email:"wrong@example.com"}}),env,{client})).status,202);
  assert.equal(events.length,0);
  for (const name of ["email-sent","reply-received","email-bounced","prospect-unsubscribed","email-sent"]) {
    assert.equal((await handleSaleshandyWebhook(request(event(name)),env,{client})).status,202);
  }
  assert.deepEqual(events.map(e=>e.type),["sent","replied","bounced","opted_out","sent"]);
  assert.equal(events[0].idempotency_key,events[4].idempotency_key);
  assert.equal(events[0].provider_message_id,await saleshandyRef(mapping.sequenceId,mapping.stepId,mapping.recipient));
  assert.ok(!JSON.stringify(events).includes("private"));
});
test("early or failed CRM delivery is retryable",async()=>{
  const client={postEvent:async()=>{throw Object.assign(new Error(),{status:422})}};
  assert.equal((await handleSaleshandyWebhook(request(event("email-sent")),env,{client})).status,502);
});
