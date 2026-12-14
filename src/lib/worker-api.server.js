import { secrets } from "base44:runtime";

export const jsonError = (status, code, message) => Response.json({ error: { code, message } }, { status });
const enc = new TextEncoder();

export function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

// Returns an error Response when the bearer token is missing, wrong, or not configured; otherwise null.
export function requireBearer(request) {
  const token = secrets.get("WORKER_API_TOKEN");
  if (!token) return jsonError(503, "not_configured", "Worker token is not configured.");
  const m = (request.headers.get("authorization") ?? "").match(/^Bearer (.+)$/i);
  if (!m || !safeEqual(m[1], token)) return jsonError(401, "unauthorized", "Missing or invalid bearer token.");
  return null;
}

export async function hmacHex(secret, body) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(body));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function verifySignature(rawBody, header, secret) {
  if (!secret || !header) return false;
  return safeEqual(header.replace(/^sha256=/i, "").toLowerCase(), await hmacHex(secret, rawBody));
}

export const secret = (name) => secrets.get(name);

export async function readJson(request) {
  const raw = await request.text();
  if (raw.length > 100_000) return { raw, error: jsonError(413, "payload_too_large", "Body too large.") };
  try {
    return { raw, body: JSON.parse(raw) };
  } catch {
    return { raw, error: jsonError(400, "invalid_json", "Body must be valid JSON.") };
  }
}

export const WORKER_ACTOR = { id: "worker", type: "worker", label: "Email worker" };
export const SELLER_ACTOR = { id: "seller-form", type: "seller_form", label: "The Watch Offer form" };