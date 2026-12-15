import { ConfigError } from "./errors.js";
import { isSenderHeader } from "./email.js";

const DEFAULT_MAX_PER_RUN = 100;
const DEFAULT_MAX_CONSECUTIVE_FAILURES = 5;

function parseBoundedInt(value, fallback, min, max, name) {
  if (value === undefined || value === "") return fallback;
  const parsed = Number.parseInt(value, 10);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw new ConfigError(`${name} must be an integer from ${min} to ${max}`);
  }
  return parsed;
}

// Comma-separated send ids. Returns null when unset, meaning no allowlist.
function parseIdList(value) {
  if (value === undefined || value.trim() === "") return null;
  const ids = value.split(",").map((s) => s.trim()).filter(Boolean);
  if (ids.length === 0 || ids.some((id) => id.length > 64)) {
    throw new ConfigError("ALLOWED_SEND_IDS must be a comma-separated list of ids up to 64 characters");
  }
  return new Set(ids);
}

// Reads non-secret settings from the Worker environment and validates them.
export function loadConfig(env) {
  const baseUrl = (env.BASE44_API_URL ?? "").trim();
  if (!baseUrl) {
    throw new ConfigError("BASE44_API_URL is not set");
  }
  if (!/^https:\/\//.test(baseUrl)) {
    throw new ConfigError("BASE44_API_URL must use https");
  }

  return {
    baseUrl: baseUrl.replace(/\/+$/, ""),
    // Live sending is off unless SENDING_ENABLED is exactly "true".
    sendingEnabled: (env.SENDING_ENABLED ?? "false").trim() === "true",
    // Optional allowlist of send ids. When set, the worker sends only those ids and leaves others queued.
    allowedSendIds: parseIdList(env.ALLOWED_SEND_IDS),
    providerName: (env.PROVIDER ?? "mock").trim(),
    maxPerRun: parseBoundedInt(env.MAX_PER_RUN, DEFAULT_MAX_PER_RUN, 1, 1000, "MAX_PER_RUN"),
    maxConsecutiveFailures: parseBoundedInt(
      env.MAX_CONSECUTIVE_FAILURES,
      DEFAULT_MAX_CONSECUTIVE_FAILURES,
      1,
      50,
      "MAX_CONSECUTIVE_FAILURES",
    ),
  };
}

// The CRM's pending route does not return a From address, so the worker maps each brand slug
// to its sender. SENDERS is a JSON object such as {"watch-offer": "The Watch Offer <offers@example.com>"}.
export function loadSenders(env) {
  const raw = (env.SENDERS ?? "").trim();
  if (!raw) return {};

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new ConfigError("SENDERS must be valid JSON");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new ConfigError("SENDERS must be a JSON object mapping brand slugs to sender addresses");
  }
  for (const [slug, from] of Object.entries(parsed)) {
    if (!isSenderHeader(from)) {
      throw new ConfigError(`SENDERS entry for "${slug}" is not a valid sender address`);
    }
  }
  return parsed;
}

// Reads a secret from the Worker environment. Secrets are never logged or echoed.
export function requireSecret(env, name) {
  const value = env[name];
  if (typeof value !== "string" || value.length === 0) {
    throw new ConfigError(`${name} secret is not set`);
  }
  return value;
}
