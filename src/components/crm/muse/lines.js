// Multi-line text fields in the UI, one item per line, stored as arrays.
export const toLines = (xs) => (xs ?? []).join("\n");
export const fromLines = (text) => text.split("\n").map((l) => l.trim()).filter(Boolean);
