const EMAIL_PATTERN = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const SENDER_PATTERN = /^(.*)<([^<>]+)>\s*$/;

// A plain address: local@domain, at most 254 characters, no whitespace or angle brackets.
export function isEmailAddress(value) {
  return typeof value === "string" && value.length <= 254 && EMAIL_PATTERN.test(value);
}

// A sender as used in the From header: "Display Name <address@domain>" or a bare address.
// Line breaks are rejected so a value can't inject extra headers.
export function isSenderHeader(value) {
  if (typeof value !== "string" || value.length === 0 || value.length > 320) return false;
  if (/[\r\n]/.test(value)) return false;
  const match = value.match(SENDER_PATTERN);
  if (!match) return isEmailAddress(value.trim());
  return match[1].trim().length <= 120 && isEmailAddress(match[2].trim());
}
