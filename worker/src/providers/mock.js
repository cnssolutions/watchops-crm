import { PermanentSendError, TransientSendError } from "../errors.js";

// In-memory provider for development and tests. It never contacts a real mail service.
// Pass `failWith` to simulate a provider error for every send.
export function createMockProvider({ failWith = null } = {}) {
  const sent = [];
  const seenKeys = new Map();

  return {
    name: "mock",
    sent,
    async send(message) {
      if (failWith === "transient") {
        throw new TransientSendError("mock transient failure");
      }
      if (failWith === "permanent") {
        throw new PermanentSendError("mock permanent failure");
      }
      // Same idempotency key returns the earlier result instead of sending twice.
      if (message.idempotencyKey && seenKeys.has(message.idempotencyKey)) {
        return seenKeys.get(message.idempotencyKey);
      }
      const result = { providerMessageId: `mock_${sent.length + 1}` };
      sent.push({ ...message });
      if (message.idempotencyKey) {
        seenKeys.set(message.idempotencyKey, result);
      }
      return result;
    },
  };
}
