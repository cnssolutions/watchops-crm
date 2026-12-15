const encoder = new TextEncoder();

export async function hmacSha256Hex(secret, message) {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(message));
  return [...new Uint8Array(signature)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Compares two strings without returning early on the first mismatch.
export function timingSafeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

// Verifies an HMAC-SHA256 hex signature over the raw request body.
export async function verifySignature(secret, body, signature) {
  if (typeof secret !== "string" || secret.length === 0) return false;
  if (typeof signature !== "string" || signature.length === 0) return false;
  const expected = await hmacSha256Hex(secret, body);
  return timingSafeEqual(expected, signature.trim().toLowerCase());
}

// SHA-256 as hex. Used to build provider references without putting addresses in identifiers.
export async function sha256Hex(message) {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(message));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
