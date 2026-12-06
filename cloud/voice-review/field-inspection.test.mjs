import assert from "node:assert/strict";
import test from "node:test";
import { acceptsFieldConfirmation, createFieldSession } from "./field-inspection.mjs";

function harness(t, officer = "test-officer", getEvidence) {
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
      saved = { ...saved, ...body.report };
      return Response.json({ draft: saved, version: ++version });
    }
    if (body.action === "attach") {
      saved = { ...saved, alphaComparison: body.selection ? { ...body.selection, area: { id: body.selection.areaId } } : undefined };
      return Response.json({ draft: saved, version: ++version });
    }
    return Response.json({ runId: "example-run", status: "queued" });
  });
  const field = createFieldSession({
    origin: "https://example.test", secret: "test-secret", id: "test-draft", auth, officer,
    officerExpires: Math.floor(Date.now() / 1000) + 600,
    send: (type, data) => events.push({ type, ...data }), getEvidence,
  });
  return { field, events, calls };
}

const report = { observation: "A patch of exposed soil was observed.", location: "North boundary", language: "en-IN" };

test("confirmation requires the full localized request and matching digits", () => {
  assert.equal(acceptsFieldConfirmation("Send this report for review, four two.", "42"), true);
  assert.equal(acceptsFieldConfirmation("यह रिपोर्ट समीक्षा के लिए भेजें ४२।", "42"), true);
  assert.equal(acceptsFieldConfirmation("यह रिपोर्ट समीक्षा के लिए भेजें चार दो।", "42"), true);
  assert.equal(acceptsFieldConfirmation("Yeh report samiksha ke liye bhejein chaar do.", "42"), true);
  assert.equal(acceptsFieldConfirmation("Send this report for review code 42.", "42"), true);
  assert.equal(acceptsFieldConfirmation("यह रिपोर्ट समीक्षा के लिए कोड 42 के साथ भेजें।", "42"), true);
  assert.equal(acceptsFieldConfirmation("Yeh report sameeksha ke liye code chaar do ke saath bhejein.", "42"), true);
  for (const phrase of ["send this report", "yes", "wait, send this report for review 42", "send this report for review 43", "send this report for review 42, actually wait", "Yeh report samiksha ke liye bhejein chaar do, rukiye."]) {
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
  const command = events.findLast((event) => event.type === "fieldDraft").confirmation.command;
  assert.equal(await field.finishVoice(command), false);
  field.inputStarted();
  assert.equal(field.confirmationMatches(command), true);
  assert.equal(field.confirmationMatches(command.slice(0, -2)), false);
  assert.match((await field.read(command)).message, /read-back is complete/);
  assert.equal(events.filter((event) => event.type === "fieldReadback").length, 1);
  assert.equal(await field.finishVoice(command), true);
  assert.equal(await field.finishVoice(command), undefined);
  assert.equal(calls.filter((action) => action === "submit").length, 1);
});

test("AlphaEarth attachments are versioned, read back and discarded on explicit removal", async (t) => {
  const { field, events, calls } = harness(t);
  const selection = { snapshotId: "a".repeat(64), year: 2024, areaId: "K-009" };
  await field.save({ ...report, language: "hi-IN" });
  await field.read();
  const previous = events.findLast((event) => event.type === "fieldReadback");
  field.played(previous.id, previous.version);
  await field.attach(selection);
  assert.equal(await field.submit("button", previous.version), false);
  await field.read();
  const attached = events.findLast((event) => event.type === "fieldReadback");
  assert.match(attached.text, /2024 की अल्फ़ाअर्थ शोध तुलना और क्षेत्र K-009/);
  assert.match(attached.text, /A patch of exposed soil was observed/);
  field.played(attached.id, attached.version);
  await field.attach(null);
  assert.equal(await field.submit("button", attached.version), false);
  await field.read();
  const cleared = events.findLast((event) => event.type === "fieldReadback");
  assert.doesNotMatch(cleared.text, /अल्फ़ाअर्थ/);
  field.played(cleared.id, cleared.version);
  assert.deepEqual(await Promise.all([field.submit("button", cleared.version), field.submit("button", cleared.version)]), [true, false]);
  assert.equal(calls.filter((action) => action === "submit").length, 1);
});

test("English read-back names the annual AlphaEarth comparison and the pinned area", async (t) => {
  const { field, events } = harness(t);
  await field.save(report);
  await field.attach({ snapshotId: "b".repeat(64), year: 2023, areaId: "K-151" });
  await field.read();
  const playback = events.findLast((event) => event.type === "fieldReadback");
  assert.match(playback.text, /The 2023 AlphaEarth research comparison for area K-151 is attached for field verification/);
});

test("read-back expires and typed edits require a new read-back", async (t) => {
  const { field, events, calls } = harness(t);
  await field.save(report);
  await field.read();
  const first = events.findLast((event) => event.type === "fieldReadback");
  field.played(first.id, first.version);
  const expiresAt = events.findLast((event) => event.type === "fieldDraft").expiresAt;
  t.mock.method(Date, "now", () => expiresAt);
  assert.equal(await field.submit("button", first.version), false);
  t.mock.restoreAll();
  await field.read();
  const second = events.findLast((event) => event.type === "fieldReadback");
  field.played(second.id, second.version);
  field.dirty();
  assert.equal(await field.submit("button", second.version), false);
  assert.equal(calls.includes("submit"), false);
});

test("an anonymous read-back uses published evidence and explains sign-in", async (t) => {
  const getEvidence = async () => ({ clearance: { clause: "Condition 2" }, satellite: { latest: { date: "2026-12-02" }, pairedCoverage: 99.7 } });
  const { field, events, calls } = harness(t, null, getEvidence);
  await field.save(report);
  await field.read();
  const playback = events.findLast((event) => event.type === "fieldReadback");
  assert.match(playback.text, /2026-12-02.*99\.7 percent.*condition 2.*Sign in with Google/i);
  field.played(playback.id, playback.version);
  assert.equal(events.findLast((event) => event.type === "fieldDraft").confirmation, undefined);
  assert.deepEqual(calls, []);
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
