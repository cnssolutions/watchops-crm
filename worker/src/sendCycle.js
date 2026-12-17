import { createBase44Client, MAX_PAGE_SIZE } from "./base44Client.js";
import { loadConfig, loadSenders, requireSecret } from "./config.js";
import { isEmailAddress } from "./email.js";
import { ConfigError, PermanentSendError } from "./errors.js";
import { loadSaleshandyTestConfig } from "./providers/saleshandy.js";
import { getProvider } from "./providers/index.js";

const MAX_SUBJECT_LENGTH = 300;
const MAX_BODY_LENGTH = 200_000;

// Maps one item from the CRM pending response to what the provider needs.
// The CRM sends contact and message as nested objects and does not send a From address,
// so the sender comes from the brand slug. Returns null when the item can't be sent.
export function toOutboundMessage(item, senders) {
  if (!item || typeof item.id !== "string" || item.id.length === 0 || item.id.length > 64) return null;
  const to = item.contact?.email;
  const from = senders[item.brand];
  const subject = item.message?.subject;
  const body = item.message?.body;
  if (!isEmailAddress(to) || typeof from !== "string") return null;
  if (typeof subject !== "string" || subject.length === 0 || subject.length > MAX_SUBJECT_LENGTH || /[\r\n]/.test(subject)) return null;
  if (typeof body !== "string" || body.length === 0 || body.length > MAX_BODY_LENGTH) return null;
  return { id: item.id, campaignId: typeof item.campaign_id === "string" ? item.campaign_id : null, to, from, subject, body };
}

// One pass of the sender. Follows next_cursor across pages, up to maxPerRun sends.
// Permanent failures are reported as "failed". Transient failures are not reported,
// so the send stays queued and the next run retries it. A run of transient failures stops the cycle.
export async function runSendCycle(env, deps = {}) {
  const config = loadConfig(env);
  // Live sending is off unless SENDING_ENABLED=true. When off, nothing is fetched or sent.
  if (!config.sendingEnabled) {
    return { disabled: true, pages: 0, fetched: 0, enrolled: 0, sent: 0, failed: 0, deferred: 0, skipped: 0, reportErrors: 0, stoppedEarly: false };
  }
  if (config.providerName === "saleshandy") {
    // Require an explicit single test allowlist AND a separate safety switch.
    if (env.SALESHANDY_TEST_ENABLED !== "true" || config.allowedSendIds?.size !== 1 ||
        config.maxPerRun !== 1 || config.maxConsecutiveFailures !== 1 ||
        !config.allowedSendIds.has(loadSaleshandyTestConfig(env).sendId)) {
      throw new ConfigError("Saleshandy requires an explicitly scoped single-test run");
    }
  }
  const senders = deps.senders ?? loadSenders(env);
  const client =
    deps.client ??
    createBase44Client({
      baseUrl: config.baseUrl,
      token: requireSecret(env, "WORKER_API_TOKEN"),
    });
  const provider = deps.provider ?? getProvider(config.providerName, env);

  const summary = {
    pages: 0,
    fetched: 0,
    enrolled: 0,
    sent: 0,
    failed: 0,
    deferred: 0,
    skipped: 0,
    reportErrors: 0,
    stoppedEarly: false,
  };
  const seen = new Set();
  let remaining = config.maxPerRun;
  let cursor;
  let consecutiveTransient = 0;

  pages: while (remaining > 0) {
    const page = await client.fetchPendingPage({ limit: Math.min(MAX_PAGE_SIZE, remaining), cursor });
    summary.pages += 1;
    const items = Array.isArray(page?.data) ? page.data : [];
    summary.fetched += items.length;

    for (const item of items) {
      if (remaining <= 0) break pages;
      remaining -= 1;

      if (!item || typeof item.id !== "string" || seen.has(item.id)) {
        summary.skipped += 1;
        continue;
      }
      seen.add(item.id);

      // Outside the allowlist: not sent and not reported, so the send stays queued.
      if (config.allowedSendIds && !config.allowedSendIds.has(item.id)) {
        summary.skipped += 1;
        continue;
      }

      const message = toOutboundMessage(item, senders);
      if (!message) {
        summary.failed += 1;
        await reportSafely(client, item.id, { status: "failed", provider: provider.name }, summary);
        continue;
      }

      try {
        const result = await provider.send({
          idempotencyKey: `send:${message.id}`,
          sendId: message.id,
          campaignId: message.campaignId,
          to: message.to,
          from: message.from,
          subject: message.subject,
          body: message.body,
        });
        consecutiveTransient = 0;
        // "enrolled": the provider accepted the lead but has not sent yet. Its own event later confirms the send.
        if (result.state === "enrolled") {
          await reportSafely(client, message.id, { status: "enrolled", provider: provider.name, provider_message_id: result.providerMessageId }, summary);
          summary.enrolled += 1;
        } else {
          await reportSafely(
            client,
            message.id,
            {
              status: "sent",
              provider: provider.name,
              provider_message_id: result.providerMessageId,
              sent_at: new Date().toISOString(),
            },
            summary,
          );
          summary.sent += 1;
        }
      } catch (err) {
        if (err instanceof PermanentSendError) {
          consecutiveTransient = 0;
          summary.failed += 1;
          await reportSafely(client, message.id, { status: "failed", provider: provider.name }, summary);
          continue;
        }
        // Transient or unexpected: leave the send queued. The idempotency key stops a duplicate later.
        summary.deferred += 1;
        consecutiveTransient += 1;
        if (consecutiveTransient >= config.maxConsecutiveFailures) {
          summary.stoppedEarly = true;
          break pages;
        }
      }
    }

    if (!page?.next_cursor || page.next_cursor === cursor) break;
    cursor = page.next_cursor;
  }

  return summary;
}

async function reportSafely(client, sendId, result, summary) {
  try {
    await client.reportSendResult(sendId, result);
  } catch {
    // The send may already have gone out. It stays queued, so the idempotency key is the guard against a repeat.
    summary.reportErrors += 1;
  }
}
