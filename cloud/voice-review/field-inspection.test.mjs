import assert from "node:assert/strict";
import test from "node:test";
import { acceptsFieldConfirmation, createFieldSession } from "./field-inspection.mjs";

function harness(t, officer = "test-officer") {
  const events = [];
  const calls = [];
  let saved;
  let version = 0;
  const auth = { getClient: async () => ({ request: async () => ({ data: { audioContent: Buffer.alloc(44).toString("base64") } }) }) };
  t.mock.method(globalThis, "fetch", async (_url, options) => {
    const body = JSON.parse(options.body);
    calls.push(body.action);
    if (body.action === "draft") return Response.json({ draft: saved, version });
    if (body.action === "save") {
      saved = body.report;
      return Response.json({ draft: saved, version: ++version });
    }
    return Response.json({ runId: "example-run", status: "queued" });
  });
  const field = createFieldSession({
    origin: "https://example.test", secret: "test-secret", id: "test-draft", auth, officer,
    officerExpires: Math.floor(Date.now() / 1000) + 600,
    send: (type, data) => events.push({ type, ...data }),
  });
  return { field, events, calls };
}

const report = { observation: "A patch of exposed soil was observed.", location: "North boundary", language: "en-IN" };

test("confirmation requires the full localized request and matching digits", () => {
  assert.equal(acceptsFieldConfirmation("Send this report for review, four two.", "42"), true);
  assert.equal(acceptsFieldConfirmation("यह रिपोर्ट समीक्षा के लिए भेजें ४२।", "42"), true);
  assert.equal(acceptsFieldConfirmation("यह रिपोर्ट समीक्षा के लिए भेजें चार दो।", "42"), true);
  for (const phrase of ["send this report", "yes", "wait, send this report for review 42", "send this report for review 43", "send this report for review 42, actually wait"]) {
    assert.equal(acceptsFieldConfirmation(phrase, "42"), false);
  }
});

test("a corrected version invalidates the old playback before exactly one submission", async (t) => {
  const { field, events, calls } = harness(t);
  await field.load();
  await field.save(report);
  await field.read();
  const old = events.findLast((event) => event.type === "fieldReadback");
  await field.save({ ...report, location: "East boundary" });
  field.played(old.id, old.version);
  assert.equal(await field.submit("button", old.version), false);
  await field.read();
  const latest = events.findLast((event) => event.type === "fieldReadback");
  assert.match(latest.text, /East boundary/);
  assert.equal(await field.submit("button", latest.version), false);
  field.played(latest.id, latest.version);
  assert.deepEqual(await Promise.all([field.submit("button", latest.version), field.submit("button", latest.version)]), [true, false]);
  assert.equal(calls.filter((action) => action === "submit").length, 1);
});

test("spoken confirmation requires a later completed turn", async (t) => {
  const { field, events, calls } = harness(t);
  await field.save(report);
  await field.read();
  const playback = events.findLast((event) => event.type === "fieldReadback");
  field.played(playback.id, playback.version);
  const digits = playback.text.match(/(\d) (\d)\.$/).slice(1).join("");
  const command = "send this report for review " + digits;
  assert.equal(await field.finishVoice(command), false);
  field.inputStarted();
  assert.equal(await field.finishVoice(command), true);
  assert.equal(calls.filter((action) => action === "submit").length, 1);
});

test("interrupted read-back and anonymous previews cannot enqueue a report", async (t) => {
  const { field, events, calls } = harness(t, null);
  await field.load();
  await field.save(report);
  await field.read();
  const latest = events.findLast((event) => event.type === "fieldReadback");
  field.interrupt();
  field.played(latest.id, latest.version);
  assert.equal(await field.submit("button", latest.version), false);
  assert.deepEqual(calls, []);
});
