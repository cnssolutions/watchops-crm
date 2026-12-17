// Read-only connection check. Never return keys, provider response content or contact data.
const endpoints = [
  ["reference", "https://open-api.saleshandy.com/v1/sequences?pageSize=1&page=1"],
  ["authentication guide", "https://api.saleshandy.com/api/open-api/v1/sequences?pageSize=1&page=1"],
];
async function probe(apiKey, endpoint, fetchImpl) {
  try {
    const res = await fetchImpl(endpoint, {
      headers: { "x-api-key": apiKey, accept: "application/json", "content-type": "application/json" },
      redirect: "manual", signal: AbortSignal.timeout(10000),
    });
    const status = res.status;
    if (status === 401 || status === 403) return { state: "authorization_failed", detail: "HTTP " + status };
    if (status === 429) return { state: "rate_limited", detail: "HTTP 429" };
    if (!res.ok) return { state: "unavailable", detail: "HTTP " + status };
    const data = await res.json().catch(() => null);
    const valid = !data?.error && (Array.isArray(data?.payload) || Array.isArray(data?.payload?.sequences));
    return { state: valid ? "connected" : "unexpected_response", detail: "HTTP " + status };
  } catch (err) {
    // Do not surface exception messages, URLs, response bodies or headers.
    return { state: "unavailable", detail: err?.name === "TimeoutError" || err?.name === "AbortError" ? "Request timed out" : "Network/runtime error" };
  }
}
export async function checkSaleshandyConnection(apiKey, fetchImpl = fetch) {
  const key = typeof apiKey === "string" ? apiKey.trim() : "";
  if (!key) return { state: "not_configured" };
  const attempts = [];
  for (const [name, endpoint] of endpoints) {
    const result = await probe(key, endpoint, fetchImpl);
    attempts.push({ endpoint: name, detail: result.detail });
    if (["connected", "authorization_failed", "rate_limited"].includes(result.state)) {
      return { state: result.state, attempts };
    }
  }
  return { state: "unavailable", attempts };
}

// Reject every non-test or ineligible record. The owner explicitly opts in.
export function eligibleTest({ mapping, send, campaign, brand, contact, sequence }) {
  return !!(send?.id === mapping.sendId && send.campaign_id === mapping.campaignId &&
    send.status === "queued" && !send.provider_message_id && !send.provider &&
    (send.sequence_step ?? 0) === 0 &&
    campaign?.id === mapping.campaignId && campaign.status === "approved" &&
    campaign.channel === "email" && campaign.list_source_verified === true &&
    send.brand_id === campaign.brand_id && brand?.id === campaign.brand_id && brand.status === "active" &&
    contact?.id === send.contact_id && contact.email?.toLowerCase() === mapping.recipient.toLowerCase() &&
    contact.consent_status === "opted_in" && !contact.suppression_reason && contact.reply_status !== "replied" &&
    contact.brand_relationships?.some(r => r.brand_id === brand.id && r.marketing_enrolled === true) &&
    sequence?.campaign_id === campaign.id && sequence.brand_id === brand.id && sequence.status === "approved" &&
    sequence.steps?.length === 1 && sequence.steps[0].subject && sequence.steps[0].body);
}
