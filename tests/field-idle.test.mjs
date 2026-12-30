import test from "node:test";
import assert from "node:assert/strict";
import { register } from "tsx/esm/api";

register();
const { config: recovery } = await import("../netlify/functions/field-recovery.ts");
const { config: watch } = await import("../netlify/functions/earth-watchlist.ts");
const { deliverForReview } = await import("../lib/field-delivery.ts");
const { fieldPollDelay, watchlistDelay } = await import("../lib/field-polling.ts");

test("recovery shares the watchlist wake window instead of polling every minute", () => {
  assert.equal(recovery.schedule, "0 */6 * * *");
  assert.equal(recovery.schedule, watch.schedule);
});

test("normal delivery queues once and queue failure prepares exactly once", async () => {
  const calls = [];
  const prepare = async () => { calls.push("prepare"); };
  await deliverForReview(async () => { calls.push("queue"); }, prepare);
  assert.deepEqual(calls, ["queue"]);
  await deliverForReview(async () => { throw new Error("unavailable"); }, prepare);
  assert.deepEqual(calls, ["queue", "prepare"]);
  await assert.rejects(deliverForReview(async () => { throw new Error("offline"); },
    async () => { throw new Error("storage"); }), /storage/);
});

test("review waits and terminal states stop polling, even a stuck request has a finite limit", () => {
  for (const status of ["needs_review", "completed", "failed", "cancelled", "unknown"]) {
    assert.equal(fieldPollDelay(status, 0), null);
  }
  for (const status of ["running", "queued"]) {
    assert.equal(fieldPollDelay(status, 0), 2000);
    assert.equal(fieldPollDelay(status, 7), 30000);
    assert.equal(fieldPollDelay(status, 8), null);
  }
});

test("a visible watchlist waits for publication and backs off on errors or stale timestamps", () => {
  const now = Date.UTC(2026, 11, 30, 12);
  assert.equal(watchlistDelay(new Date(now + 21_600_000).toISOString(), now), 21_660_000);
  for (const value of [undefined, "invalid", new Date(now - 10).toISOString()]) {
    assert.equal(watchlistDelay(value, now), 1_800_000);
  }
});
