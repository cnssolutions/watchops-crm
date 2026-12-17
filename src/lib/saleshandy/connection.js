// Read-only connection check. Never return keys, provider response content or contact data.
export async function checkSaleshandyConnection(apiKey, fetchImpl = fetch) {
  if (!apiKey) return { state: "not_configured" };
  try {
    const res = await fetchImpl("https://open-api.saleshandy.com/v1/sequences?pageSize=1&page=1", {
      headers: { "x-api-key": apiKey, accept: "application/json" },
      redirect: "error", signal: AbortSignal.timeout(10000),
    });
    if (res.status === 401 || res.status === 403) return { state: "authorization_failed" };
    if (!res.ok) return { state: "unavailable" };
    const data = await res.json();
    return { state: Array.isArray(data?.payload) ? "connected" : "unexpected_response" };
  } catch { return { state: "unavailable" }; }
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
