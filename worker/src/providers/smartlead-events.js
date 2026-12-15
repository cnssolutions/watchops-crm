import { smartleadRef } from "./smartlead.js";

// Maps one Smartlead webhook payload to the worker's provider-neutral event.
// Replies, bounces, unsubscribes and sent confirmations reach the CRM. Everything else is acknowledged and ignored,
// so Smartlead does not retry it. Field names follow Smartlead's webhook docs; bounce payloads are
// undocumented, so the bounce mapping must be checked against a real bounce before go-live.
export async function mapSmartleadEvent(payload, { rawBodyHash }) {
  if (!payload || typeof payload !== "object") return { ignored: true, reason: "not_an_object" };
  const type = payload.event_type;
  const campaignId = payload.campaign_id;
  const eventId = `smartlead:${rawBodyHash}`;

  if (type === "EMAIL_REPLY") {
    const email = payload.from_email; // the lead's address on a reply
    if (!campaignId || !email) return { ignored: true, reason: "missing_fields" };
    return { type: "replied", eventId, providerMessageId: await smartleadRef(campaignId, email) };
  }
  if (type === "EMAIL_BOUNCE") {
    const email = payload.to_email ?? payload.lead_email;
    if (!campaignId || !email) return { ignored: true, reason: "missing_fields" };
    return { type: "bounced", eventId, providerMessageId: await smartleadRef(campaignId, email) };
  }
  if (type === "LEAD_UNSUBSCRIBED") {
    const email = payload.lead_email;
    if (!campaignId || !email) return { ignored: true, reason: "missing_fields" };
    return { type: "opted_out", eventId, providerMessageId: await smartleadRef(campaignId, email) };
  }
  // Smartlead sent the message: this is the only signal that it left, so it moves the send to "sent".
  if (type === "EMAIL_SENT" || type === "FIRST_EMAIL_SENT") {
    const email = payload.to_email;
    if (!campaignId || !email) return { ignored: true, reason: "missing_fields" };
    return { type: "sent", eventId, providerMessageId: await smartleadRef(campaignId, email) };
  }
  return { ignored: true, reason: "event_not_used" };
}
