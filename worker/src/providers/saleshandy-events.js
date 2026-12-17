import { saleshandyRef } from "./saleshandy.js";

// Official webhook examples have nested prospect and sequence objects.
// Only the explicitly mapped test sequence, step, recipient and sender are accepted.
const TYPES = new Map([
  ["email-sent", "sent"], ["reply-received", "replied"],
  ["email-bounced", "bounced"], ["prospect-unsubscribed", "opted_out"],
]);
export async function mapSaleshandyEvent(payload, mapping, rawBodyHash) {
  const type = TYPES.get(payload?.event);
  if (!type) return null;
  const email = payload?.prospect?.email;
  const sender = payload?.sequence?.senderEmail;
  if (typeof email !== "string" || email.toLowerCase() !== mapping.recipient.toLowerCase() ||
      typeof sender !== "string" || sender.toLowerCase() !== mapping.sender.toLowerCase() ||
      String(payload?.sequence?.id) !== mapping.sequenceId || payload?.sequence?.stepID !== mapping.stepId) return null;
  return {
    type, eventId: "saleshandy:" + rawBodyHash,
    providerMessageId: await saleshandyRef(mapping.sequenceId, mapping.stepId, email),
  };
}
