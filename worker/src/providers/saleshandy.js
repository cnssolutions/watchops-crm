import { ConfigError, PermanentSendError, TransientSendError } from "../errors.js";
import { isEmailAddress } from "../email.js";
import { sha256Hex } from "../crypto.js";

const API = "https://open-api.saleshandy.com/v1";
const identifier = (v) => typeof v === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(v);

// This first adapter is intentionally restricted to ONE owner-controlled test send.
// Never infer provider consent or activate a sequence automatically.
export function loadSaleshandyTestConfig(env) {
  let mapping;
  try { mapping = JSON.parse(env.SALESHANDY_TEST_MAP || ""); }
  catch { throw new ConfigError("SALESHANDY_TEST_MAP must be JSON"); }
  const keys = ["campaignId", "sendId", "sequenceId", "stepId", "emailFieldId", "subjectFieldId", "bodyFieldId"];
  if (!mapping || !keys.every((key) => identifier(mapping[key])) ||
      !isEmailAddress(mapping.recipient) || !isEmailAddress(mapping.sender) ||
      new Set([mapping.emailFieldId, mapping.subjectFieldId, mapping.bodyFieldId]).size !== 3) {
    throw new ConfigError("Invalid Saleshandy test mapping");
  }
  return mapping;
}

export async function saleshandyRef(sequenceId, stepId, email) {
  return "sh:" + await sha256Hex(JSON.stringify([String(sequenceId), String(stepId), email.trim().toLowerCase()]));
}

export function createSaleshandyProvider({ apiKey, mapping, fetchImpl = fetch }) {
  return {
    name: "saleshandy",
    async send(message) {
      const from = (message.from.match(/<([^<>]+)>$/)?.[1] ?? message.from).trim().toLowerCase();
      if (message.sendId !== mapping.sendId || message.campaignId !== mapping.campaignId ||
          message.to.toLowerCase() !== mapping.recipient.toLowerCase() || from !== mapping.sender.toLowerCase()) {
        throw new PermanentSendError("Outside the Saleshandy single-test scope");
      }
      // Synchronous single-prospect endpoint; do not overwrite any existing prospect.
      const payload = {
        stepId: mapping.stepId,
        conflictAction: "noUpdate",
        prospectList: [{ fields: [
          { id: mapping.emailFieldId, value: message.to },
          { id: mapping.subjectFieldId, value: message.subject },
          { id: mapping.bodyFieldId, value: message.body },
        ] }],
      };
      let res;
      try {
        res = await fetchImpl(API + "/prospects/import", {
          method: "POST", redirect: "error",
          headers: { "x-api-key": apiKey, "content-type": "application/json", accept: "application/json" },
          body: JSON.stringify(payload),
        });
      } catch { throw new TransientSendError("Saleshandy import outcome unknown"); }
      if (!res.ok) throw new TransientSendError("Saleshandy import returned " + res.status);
      const result = await res.json().catch(() => null);
      const rows = result?.payload;
      if (!Array.isArray(rows) || rows.length !== 1 ||
          String(rows[0].email).toLowerCase() !== message.to.toLowerCase()) {
        throw new TransientSendError("Unrecognized Saleshandy import response");
      }
      const status = rows[0].status;
      // A duplicate is NOT evidence that this particular approved message was enrolled.
      // Leave it for manual reconciliation; never overwrite or claim that it was sent.
      if ([10100, 10300, 10700, 10800, 10900].includes(status)) {
        throw new PermanentSendError("Saleshandy rejected test prospect");
      }
      if (status !== 10000) throw new TransientSendError("Saleshandy import needs reconciliation");
      return { state: "enrolled", providerMessageId: await saleshandyRef(mapping.sequenceId, mapping.stepId, message.to) };
    },
  };
}
