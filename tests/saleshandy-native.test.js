import { test } from "node:test";
import assert from "node:assert/strict";
import { checkSaleshandyConnection, eligibleTest } from "../src/lib/saleshandy/connection.js";
import { createSaleshandyProvider, loadSaleshandyTestConfig, saleshandyRef } from "../src/lib/saleshandy/provider.js";
import { mapSaleshandyEvent } from "../src/lib/saleshandy/events.js";
import { applySendResult } from "../src/lib/worker-events.js";
const mapping = { campaignId:"c",sendId:"s",sequenceId:"123",stepId:"step",recipient:"owned@example.com",sender:"sender@example.com",emailFieldId:"email",subjectFieldId:"subject",bodyFieldId:"body" };
const records = { mapping, send:{id:"s",campaign_id:"c",brand_id:"b",contact_id:"p",status:"queued"}, campaign:{id:"c",brand_id:"b",status:"approved",channel:"email",list_source_verified:true}, brand:{id:"b",status:"active"}, contact:{id:"p",email:mapping.recipient,consent_status:"opted_in",brand_relationships:[{brand_id:"b",marketing_enrolled:true}]}, sequence:{campaign_id:"c",brand_id:"b",status:"approved",steps:[{subject:"test",body:"test"}]} };
test("connection check is read-only and sanitizes result",async()=>{
  const result=await checkSaleshandyConnection("secret",async(url,opts)=>{
    assert.match(url,/\/v1\/sequences\?/);
    assert.equal(opts.method,undefined);
    assert.equal(opts.headers["x-api-key"],"secret");
    assert.equal(opts.redirect,"manual");
    return Response.json({payload:[{secret:"private data"}]});
  });
  assert.deepEqual(result,{state:"connected",attempts:[{endpoint:"reference",detail:"HTTP 200"}]});
});
test("missing, rejected and unavailable API keys are safe",async()=>{
  assert.deepEqual(await checkSaleshandyConnection("",()=>{throw Error("must not call")}),{state:"not_configured"});
  assert.equal((await checkSaleshandyConnection("x",async()=>new Response("secret",{status:403}))).state,"authorization_failed");
  const failed = await checkSaleshandyConnection("x",async()=>{throw Error("secret")});
  assert.equal(failed.state,"unavailable");
  assert.ok(!JSON.stringify(failed).includes("secret"));
});
test("only approved opted-in owned-inbox single-step send is eligible",()=>{
  assert.equal(eligibleTest(records),true);
  for(const [k,p] of [["contact",{consent_status:"unknown"}],["contact",{consent_status:"opted_out"}],["contact",{email:"other@example.com"}],["contact",{suppression_reason:"bounced"}],["campaign",{status:"draft"}],["campaign",{list_source_verified:false}],["brand",{status:"paused"}],["send",{provider_message_id:"reserved"}],["send",{status:"enrolled"}],["sequence",{steps:[{},{}]}]]) {
    assert.equal(eligibleTest({...records,[k]:{...records[k],...p}}),false,k+JSON.stringify(p));
  }
});
test("invalid mapping is rejected",()=>{assert.throws(()=>loadSaleshandyTestConfig({SALESHANDY_TEST_MAP:"{}"}));});
test("provider import success is enrollment, not a send",async()=>{
  const p=createSaleshandyProvider({apiKey:"test",mapping,fetchImpl:async(url,opts)=>{
    assert.match(url,/prospects\/import$/);assert.equal(JSON.parse(opts.body).conflictAction,"noUpdate");
    return Response.json({payload:[{email:mapping.recipient,status:10000}]},{status:201});
  }});
  const result=await p.send({sendId:"s",campaignId:"c",from:mapping.sender,to:mapping.recipient,subject:"test",body:"test"});
  assert.equal(result.state,"enrolled");
  assert.equal(applySendResult("queued",result.state),"enrolled");
  await assert.rejects(p.send({sendId:"s",campaignId:"c",from:mapping.sender,to:"other@example.com",subject:"test",body:"test"}));
});
test("duplicate import isn't a successful enrollment",async()=>{
  const p=createSaleshandyProvider({apiKey:"test",mapping,fetchImpl:async()=>Response.json({payload:[{email:mapping.recipient,status:10600}]},{status:201})});
  await assert.rejects(p.send({sendId:"s",campaignId:"c",from:mapping.sender,to:mapping.recipient,subject:"test",body:"test"}),{name:"TransientSendError"});
});
test("provider events match exactly the configured send and expose only status",async()=>{
  const payload={prospect:{email:mapping.recipient},sequence:{id:"123",stepID:"step",senderEmail:mapping.sender},receivedReplyMessage:"private"};
  for(const [name,type] of [["email-sent","sent"],["reply-received","replied"],["email-bounced","bounced"],["prospect-unsubscribed","opted_out"]]){
    const event=await mapSaleshandyEvent({...payload,event:name},mapping,"hash");
    assert.equal(event.type,type);
    assert.equal(event.providerMessageId,await saleshandyRef("123","step",mapping.recipient));
    assert.ok(!JSON.stringify(event).includes("private"));
  }
  assert.equal(await mapSaleshandyEvent({...payload,event:"email-sent",sequence:{...payload.sequence,id:"different"}},mapping,"hash"),null);
  assert.equal(await mapSaleshandyEvent({...payload,event:"email-opened"},mapping,"hash"),null);
});

test("alternate official endpoint only used for failed read-only probe",async()=>{
  const calls=[];
  const result=await checkSaleshandyConnection(" key ",async(url,opts)=>{
    calls.push(url); assert.equal(opts.headers["x-api-key"],"key"); assert.equal(opts.redirect,"manual");
    return calls.length===1 ? new Response(null,{status:301}) : Response.json({payload:{sequences:[]}});
  });
  assert.equal(result.state,"connected"); assert.equal(calls.length,2);
  assert.match(calls[1],/^https:\/\/api\.saleshandy\.com\/api\/open-api\/v1\/sequences/);
  assert.equal(result.attempts[0].detail,"HTTP 301");
});
