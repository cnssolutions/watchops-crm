import { test } from "node:test";
import assert from "node:assert/strict";
import { hmacSha256Hex, timingSafeEqual, verifySignature } from "../src/crypto.js";

test("hmacSha256Hex matches a known HMAC-SHA256 vector", async () => {
  // RFC 4231 test case 2
  const digest = await hmacSha256Hex("Jefe", "what do ya want for nothing?");
  assert.equal(digest, "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843");
});

test("verifySignature accepts a correct signature over the raw body", async () => {
  const body = '{"type":"replied"}';
  const signature = await hmacSha256Hex("secret-value", body);
  assert.equal(await verifySignature("secret-value", body, signature), true);
});

test("verifySignature rejects a signature made with another secret", async () => {
  const body = '{"type":"replied"}';
  const signature = await hmacSha256Hex("other-secret", body);
  assert.equal(await verifySignature("secret-value", body, signature), false);
});

test("verifySignature rejects a body that was changed after signing", async () => {
  const signature = await hmacSha256Hex("secret-value", '{"type":"replied"}');
  assert.equal(await verifySignature("secret-value", '{"type":"bounced"}', signature), false);
});

test("verifySignature fails closed when the secret or signature is missing", async () => {
  assert.equal(await verifySignature("", "body", "abc"), false);
  assert.equal(await verifySignature("secret-value", "body", null), false);
  assert.equal(await verifySignature("secret-value", "body", ""), false);
});

test("timingSafeEqual rejects different lengths and non-strings", () => {
  assert.equal(timingSafeEqual("abc", "abcd"), false);
  assert.equal(timingSafeEqual("abc", null), false);
  assert.equal(timingSafeEqual("abc", "abc"), true);
});
