import { PermanentSendError, TransientSendError } from "../errors.js";
import { sha256Hex } from "../crypto.js";

// Smartlead REST API v1. Auth is the api_key query parameter, so the URL must never be logged or put in an error.
const BASE_URL = "https://server.smartlead.ai/api/v1";
const DUPLICATE_REASON = /duplicate|already/i;

// Stable reference the worker reports as provider_message_id, and the webhook recomputes from the event.
// Smartlead does not return a message id when a lead is enrolled, so the reference is built from the
// Smartlead campaign and the lead's email. The address is hashed so it never appears in identifiers.
export async function smartleadRef(smartleadCampaignId, email) {
  return `sl:${smartleadCampaignId}:${await sha256Hex(String(email).trim().toLowerCase())}`;
}

// Enrolls one lead in a Smartlead campaign. The approved subject and body travel as custom fields,
// which the Smartlead campaign template must reference as {{wo_subject}} and {{wo_body}}.
export function createSmartleadProvider({ apiKey, campaignMap, fetchImpl = fetch }) {
  return {
    name: "smartlead",
    async send(message) {
      const smartleadCampaignId = campaignMap[message.campaignId];
      if (!smartleadCampaignId) throw new PermanentSendError("No Smartlead campaign is mapped to this campaign");

      const url = `${BASE_URL}/campaigns/${encodeURIComponent(smartleadCampaignId)}/leads?api_key=${encodeURIComponent(apiKey)}`;
      const payload = {
        lead_list: [
          {
            email: message.to,
            custom_fields: { wo_send_id: message.sendId, wo_subject: message.subject, wo_body: message.body },
          },
        ],
      };

      let res;
      try {
        res = await fetchImpl(url, {
          method: "POST",
          headers: { "content-type": "application/json", accept: "application/json" },
          body: JSON.stringify(payload),
        });
      } catch {
        // Never include the error text: it can contain the request URL.
        throw new TransientSendError("Smartlead request failed");
      }

      if (res.status === 429 || res.status >= 500) throw new TransientSendError(`Smartlead returned ${res.status}`);
      if (res.status === 401 || res.status === 404) throw new Error(`Smartlead returned ${res.status}`);
      if (res.status === 400 || res.status === 422) throw new PermanentSendError(`Smartlead rejected the lead (${res.status})`);
      if (!res.ok) throw new TransientSendError(`Smartlead returned ${res.status}`);

      const body = await res.json().catch(() => null);
      if ((body?.added_count ?? 0) >= 1) {
        return { providerMessageId: await smartleadRef(smartleadCampaignId, message.to), state: "enrolled" };
      }
      // Already enrolled in this campaign (for example, after a lost response): the lead is in, so the send counts.
      const reasons = (body?.skipped_leads ?? []).map((s) => String(s?.reason ?? s?.message ?? ""));
      if (reasons.some((r) => DUPLICATE_REASON.test(r))) {
        return { providerMessageId: await smartleadRef(smartleadCampaignId, message.to), state: "enrolled" };
      }
      throw new PermanentSendError("Smartlead did not add the lead");
    },
  };
}
