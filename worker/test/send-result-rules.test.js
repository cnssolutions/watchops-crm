import { test } from "node:test";
import assert from "node:assert/strict";
import { applySendResult } from "../../src/lib/worker-events.js";

// The result route and the event logic share these rules, so each transition is tested here.
test("queued -> enrolled -> sent is the normal path", () => {
  assert.equal(applySendResult("queued", "enrolled"), "enrolled");
  assert.equal(applySendResult("enrolled", "sent"), "sent");
});

test("a late enrolled report never moves a sent, replied or failed send back", () => {
  for (const s of ["sent", "replied", "failed", "delivered", "opted_out"]) {
    assert.equal(applySendResult(s, "enrolled"), null, s);
  }
});

test("sent is only reached from queued or enrolled", () => {
  assert.equal(applySendResult("replied", "sent"), null);
  assert.equal(applySendResult("sent", "sent"), null);
  assert.equal(applySendResult("queued", "sent"), "sent");
});

test("failed is only reached from queued", () => {
  assert.equal(applySendResult("queued", "failed"), "failed");
  assert.equal(applySendResult("enrolled", "failed"), null);
});

test("bounced applies once", () => {
  assert.equal(applySendResult("sent", "bounced"), "bounced");
  assert.equal(applySendResult("bounced", "bounced"), null);
});

test("unknown reports change nothing", () => {
  assert.equal(applySendResult("queued", "mystery"), null);
});
