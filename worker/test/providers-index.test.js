import { test } from "node:test";
import assert from "node:assert/strict";
import { getProvider, loadSmartleadCampaignMap } from "../src/providers/index.js";
import { ConfigError } from "../src/errors.js";

test("smartlead needs an API key and a campaign map", () => {
  assert.throws(() => getProvider("smartlead", { SMARTLEAD_CAMPAIGN_MAP: "{}" }));
  assert.throws(() => getProvider("smartlead", { SMARTLEAD_API_KEY: "k" }), ConfigError);
  assert.equal(getProvider("smartlead", { SMARTLEAD_API_KEY: "k", SMARTLEAD_CAMPAIGN_MAP: '{"c1":"42"}' }).name, "smartlead");
});

test("the campaign map must be a JSON object of numeric Smartlead ids", () => {
  assert.throws(() => loadSmartleadCampaignMap({}), ConfigError);
  assert.throws(() => loadSmartleadCampaignMap({ SMARTLEAD_CAMPAIGN_MAP: "[1]" }), ConfigError);
  assert.throws(() => loadSmartleadCampaignMap({ SMARTLEAD_CAMPAIGN_MAP: '{"c1":"abc"}' }), ConfigError);
  assert.deepEqual(loadSmartleadCampaignMap({ SMARTLEAD_CAMPAIGN_MAP: '{"c1":42}' }), { c1: "42" });
});

test("unknown providers are still refused", () => {
  assert.throws(() => getProvider("nope", {}), ConfigError);
});
