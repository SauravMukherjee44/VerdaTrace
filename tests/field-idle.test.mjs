import test from "node:test";
import assert from "node:assert/strict";
import { register } from "tsx/esm/api";

register();
const { deliverForReview, fieldRecoveryDue } = await import("../lib/field-delivery.ts");
const { fieldPollDelay } = await import("../lib/field-polling.ts");
const { recoverViewedReport } = await import("../lib/field-inspection-store.ts");
const { readFile, readdir } = await import("node:fs/promises");

test("no periodic recovery or parcel scans, and opening the demo does not poll the watchlist", async () => {
  const functions = await readdir(new URL("../netlify/functions/", import.meta.url));
  assert.ok(!functions.includes("field-recovery.ts"));
  assert.ok(!functions.includes("earth-watchlist.ts"));
  assert.ok(functions.includes("workflow-retention.ts"));
  const component = await readFile(new URL("../app/demo/earth-intelligence/ParcelWatchlist.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(component, /useEffect|setInterval|setTimeout|visibilitychange/);
  assert.match(component, /onClick=.*load\("check"\)/);
});

test("only stalled preparation is recoverable, and review and terminal records are untouched", async () => {
  const now = Date.now();
  const old = now - 60_000;
  for (const status of ["queued", "running"]) {
    assert.equal(fieldRecoveryDue(status, old, now), true);
    assert.equal(fieldRecoveryDue(status, old, now - 1), false);
    assert.equal(fieldRecoveryDue(status, NaN, now), false);
  }
  for (const status of ["needs_review", "completed", "failed", "cancelled", "unknown"]) {
    const saved = { run: { status }, row: { run_updated_at: String(old) } };
    assert.equal(await recoverViewedReport(saved), saved);
  }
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
