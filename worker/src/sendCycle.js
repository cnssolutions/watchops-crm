import { createBase44Client } from "./base44Client.js";
import { loadConfig, requireSecret } from "./config.js";
import { TransientSendError } from "./errors.js";
import { getProvider } from "./providers/index.js";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isSendableEmail(value) {
  return typeof value === "string" && value.length <= 254 && EMAIL_PATTERN.test(value);
}

// One pass of the sender: fetch approved, unsuppressed sends from Base44, deliver them,
// and report each result. Stops early after a run of transient failures to back off.
export async function runSendCycle(env, deps = {}) {
  const config = loadConfig(env);
  const client =
    deps.client ??
    createBase44Client({
      baseUrl: config.baseUrl,
      token: requireSecret(env, "WORKER_API_TOKEN"),
    });
  const provider = deps.provider ?? getProvider(config.providerName);

  const { sends = [] } = await client.fetchPendingSends(config.maxPerRun);
  const summary = { fetched: sends.length, sent: 0, failed: 0, skipped: 0, reportErrors: 0, stoppedEarly: false };
  const seen = new Set();
  let consecutiveTransient = 0;

  for (const send of sends.slice(0, config.maxPerRun)) {
    if (!send || typeof send.id !== "string" || seen.has(send.id)) {
      summary.skipped += 1;
      continue;
    }
    seen.add(send.id);

    // Defense in depth: Base44 already excludes these, but the worker checks again before sending.
    if (send.suppressed || !isSendableEmail(send.to)) {
      summary.skipped += 1;
      await reportSafely(client, send.id, { status: "failed", reason: "not_sendable", retryable: false }, summary);
      summary.failed += 1;
      continue;
    }

    try {
      const result = await provider.send({
        idempotencyKey: `send:${send.id}`,
        to: send.to,
        from: send.from,
        subject: send.subject,
        body: send.body,
      });
      consecutiveTransient = 0;
      await reportSafely(client, send.id, { status: "sent", providerMessageId: result.providerMessageId }, summary);
      summary.sent += 1;
    } catch (err) {
      const transient = err instanceof TransientSendError;
      summary.failed += 1;
      await reportSafely(
        client,
        send.id,
        { status: "failed", reason: transient ? "provider_transient" : "provider_rejected", retryable: transient },
        summary,
      );
      if (transient) {
        consecutiveTransient += 1;
        if (consecutiveTransient >= config.maxConsecutiveFailures) {
          summary.stoppedEarly = true;
          break;
        }
      } else {
        consecutiveTransient = 0;
      }
    }
  }

  return summary;
}

async function reportSafely(client, sendId, result, summary) {
  try {
    await client.reportSendResult(sendId, result);
  } catch {
    // The send may already have gone out. The idempotency key stops a duplicate from the provider side.
    summary.reportErrors += 1;
  }
}
