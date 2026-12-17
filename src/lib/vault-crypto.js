// Pure vault crypto (WebCrypto: workerd + Node). No secrets are read here;
// callers pass the VAULT_MASTER_KEY value from Base44 secrets. Plaintext
// passwords are never stored; entries are AES-256-GCM ciphertext.
const enc = new TextEncoder();
const dec = new TextDecoder();
export const b64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
export const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
export const randomB64 = (n = 32) => b64(crypto.getRandomValues(new Uint8Array(n)));

function masterBytes(masterKeyB64) {
  if (!masterKeyB64) throw Object.assign(new Error('Vault is not configured yet: an admin must set the VAULT_MASTER_KEY secret in Base44 (32 random bytes, base64). No passwords can be stored or viewed until then.'), { status: 503, code: 'VAULT_NOT_CONFIGURED' });
  let bytes;
  try { bytes = unb64(masterKeyB64.trim()); } catch { bytes = new Uint8Array(0); }
  if (bytes.length !== 32) throw Object.assign(new Error('VAULT_MASTER_KEY must be 32 random bytes encoded as base64.'), { status: 503, code: 'VAULT_NOT_CONFIGURED' });
  return bytes;
}
export const masterKeyConfigured = (masterKeyB64) => { try { masterBytes(masterKeyB64); return true; } catch { return false; } };

async function aesKey(masterKeyB64, usages) {
  return crypto.subtle.importKey('raw', masterBytes(masterKeyB64), 'AES-GCM', false, usages);
}
export async function encryptSecret(plaintext, masterKeyB64) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(masterKeyB64, ['encrypt']), enc.encode(plaintext));
  return { ciphertext: b64(ct), iv: b64(iv), key_version: 1 };
}
export async function decryptSecret(entry, masterKeyB64) {
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(entry.iv) }, await aesKey(masterKeyB64, ['decrypt']), unb64(entry.ciphertext));
  return dec.decode(pt);
}
export async function sha256B64(text) {
  return b64(await crypto.subtle.digest('SHA-256', enc.encode(text)));
}
export function timingEqual(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
// Muse-account passwords: PBKDF2 (no vault pepper, so login works before
// VAULT_MASTER_KEY is set).
async function passwordDigest(password, saltB64) {
  const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: unb64(saltB64), iterations: 100000 /* workerd PBKDF2 cap */, hash: 'SHA-256' }, base, 256);
  return b64(bits);
}
export async function hashPassword(password) {
  const password_salt = randomB64(16);
  return { password_salt, password_hash: await passwordDigest(password, password_salt) };
}
export async function verifyPassword(password, account) {
  if (!account?.password_salt || !account?.password_hash) return false;
  return timingEqual(await passwordDigest(password, account.password_salt), account.password_hash);
}
// 5 failed Muse login attempts locks login for 15 minutes.
export const MAX_LOGIN_FAILURES = 5;
export const LOGIN_LOCKOUT_MS = 15 * 60 * 1000;
export function nextLockout(failedAttempts, now = Date.now()) {
  return failedAttempts >= MAX_LOGIN_FAILURES ? new Date(now + LOGIN_LOCKOUT_MS).toISOString() : null;
}
