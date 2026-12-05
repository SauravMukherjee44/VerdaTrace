import { createHmac, randomInt, randomUUID } from "node:crypto";

const englishDigits = "zero one two three four five six seven eight nine".split(" ");
const hindiDigits = "शून्य एक दो तीन चार पाँच छह सात आठ नौ".split(" ");

function normalized(text) {
  const numbers = "०१२३४५६७८९";
  return text.normalize("NFKC").toLowerCase().replace(/[०-९]/gu, (digit) => String(numbers.indexOf(digit)))
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, " ").replace(/\s+/gu, " ").trim();
}

export function acceptsFieldConfirmation(text, challenge) {
  const words = normalized(text).split(" ");
  const value = words.map((word, index) => {
    if (index < words.length - 2) return word;
    const digit = englishDigits.indexOf(word);
    const hindi = hindiDigits.indexOf(word === "पांच" ? "पाँच" : word);
    return digit >= 0 ? String(digit) : hindi >= 0 ? String(hindi) : word;
  }).join(" ");
  return ["send this report for review", "यह रिपोर्ट समीक्षा के लिए भेजें",
    "रिपोर्ट समीक्षा के लिए भेजें", "इस रिपोर्ट को समीक्षा के लिए भेजें"].some((phrase) =>
    value === `${phrase} ${challenge}` || value === `${phrase} ${challenge.split("").join(" ")}`);
}

function reportSpeech(draft, challenge) {
  const date = draft.satellite?.latest?.date?.slice(0, 10);
  const coverage = draft.satellite?.pairedCoverage;
  if (draft.language === "hi-IN") {
    return `कर्णपुर संरक्षित वन की निरीक्षण रिपोर्ट। स्थान: ${draft.location}। ${draft.example ? "उदाहरण अवलोकन" : "अवलोकन"}: ${draft.observation}। ${date ? "उपग्रह चित्र की तारीख " + date + " है। तुलना की उपयोगी कवरेज " + Number(coverage).toFixed(1) + " प्रतिशत है।" : "रिपोर्ट में कोई उपयोगी उपग्रह तुलना उपलब्ध नहीं है।"} भेजने के लिए कहें: यह रिपोर्ट समीक्षा के लिए भेजें ${challenge.split("").join(" ")}।`;
  }
  return `Karnapur Protected Forest inspection report. Location: ${draft.location}. ${draft.example ? "Example observation" : "Field observation"}: ${draft.observation}. ${date ? "The satellite image is dated " + date + " with " + Number(coverage).toFixed(1) + " percent joint usable coverage." : "There is no usable satellite comparison attached to this draft."} To send, say: send this report for review ${challenge.split("").join(" ")}.`;
}

export function createFieldSession({ origin, secret, officer, officerExpires, id, auth, send }) {
  let version = 0;
  let draft;
  let runId;
  let inFlight = false;
  let readback;
  let turn = 0;
  let readbacks = 0;

  async function request(action, fields = {}) {
    if (!officer || !Number.isInteger(officerExpires) || officerExpires * 1000 <= Date.now()) throw new Error("Sign in with Google and reconnect to send a report.");
    const now = Math.floor(Date.now() / 1000);
    const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
    const payload = Buffer.from(JSON.stringify({
      aud: "verdatrace-field-gateway", sub: officer, draft: id, action, iat: now, exp: now + 25,
    })).toString("base64url");
    const signature = createHmac("sha256", secret).update(`${header}.${payload}`).digest("base64url");
    const response = await fetch(new URL("/api/field-inspection", origin), {
      method: "POST",
      headers: { authorization: `Bearer ${header}.${payload}.${signature}`, "content-type": "application/json" },
      body: JSON.stringify({ action, id, ...fields }),
      redirect: "error", signal: AbortSignal.timeout(10_000),
    });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error ?? "Field inspection is unavailable.");
    return body;
  }

  function announce() {
    send("fieldDraft", { version, draft, runId, authenticated: Boolean(officer), canConfirm: Boolean(readback?.heardAt && !runId && officer) });
  }

  async function load() {
    if (officer) ({ version, draft, runId } = await request("draft"));
    announce();
  }

  function inputStarted() {
    turn += 1;
    if (readback && !readback.heardAt) {
      readback = undefined;
      send("fieldReadbackInterrupted");
      announce();
    }
  }

  async function save(report) {
    if (runId) return { error: "This report was already sent. Start a new inspection to create another report." };
    if (inFlight) return { error: "A field report action is already in progress." };
    const location = typeof report.location === "string" ? report.location.trim() : "";
    const observation = typeof report.observation === "string" ? report.observation.trim() : "";
    if (location.length < 2 || location.length > 120 || observation.length < 4 || observation.length > 600) {
      return { error: "Ask for a clear parcel location and observation." };
    }
    readback = undefined;
    inFlight = true;
    const next = { location, observation, language: report.language === "hi-IN" ? "hi-IN" : "en-IN", example: report.example !== false };
    try {
      if (officer) ({ draft, version } = await request("save", { version, report: next }));
      else {
        draft = next;
        version += 1;
      }
      announce();
      return { message: "Inspection draft updated.", version, authenticated: Boolean(officer) };
    } finally {
      inFlight = false;
    }
  }

  async function read() {
    if (!draft || runId) return { error: "Prepare an editable inspection draft first." };
    if (inFlight) return { error: "A field report action is already in progress." };
    if (++readbacks > 10) return { error: "Read-back limit reached for this conversation. Reconnect to continue." };
    const challenge = String(randomInt(10, 100));
    const pending = { id: randomUUID(), version, challenge, turn, heardAt: null, sentAt: null, durationMs: 0 };
    readback = pending;
    announce();
    const text = reportSpeech(draft, challenge);
    inFlight = true;
    try {
      const client = await auth.getClient();
      const { data } = await client.request({
        url: "https://texttospeech.googleapis.com/v1/text:synthesize", method: "POST", timeout: 10_000,
        data: { input: { text }, voice: { languageCode: draft.language, name: `${draft.language}-Standard-A` },
          audioConfig: { audioEncoding: "LINEAR16", sampleRateHertz: 24000 } },
      });
      if (readback !== pending || pending.turn !== turn) return { error: "Read-back was interrupted. Ask to hear the latest draft again." };
      if (typeof data.audioContent !== "string") throw new Error("Cloud read-back did not return audio.");
      pending.durationMs = Math.max(0, (Buffer.from(data.audioContent, "base64").length - 44) / 48);
      pending.sentAt = Date.now();
      send("fieldReadback", { id: pending.id, version, text, audio: data.audioContent });
      return { message: "Read-back audio is playing. Wait for the officer’s separate confirmation and do not paraphrase it." };
    } catch (error) {
      if (readback === pending) readback = undefined;
      announce();
      throw error;
    } finally {
      inFlight = false;
    }
  }

  function played(readId, playedVersion) {
    if (!readback || readback.id !== readId || readback.version !== playedVersion ||
        readback.turn !== turn || !readback.sentAt || readback.heardAt ||
        Date.now() - readback.sentAt < readback.durationMs - 75) return;
    readback.heardAt = Date.now();
    announce();
  }

  async function submit(source, value) {
    const pending = readback;
    if (!officer || !pending?.heardAt || pending.version !== version || inFlight || runId) return false;
    if (Date.now() - pending.heardAt > 60_000) return false;
    if (source === "voice" && (turn <= pending.turn || !acceptsFieldConfirmation(value, pending.challenge))) return false;
    if (source === "button" && (value !== version || turn !== pending.turn)) return false;
    inFlight = true;
    try {
      const result = await request("submit", { version });
      runId = result.runId;
      readback = undefined;
      announce();
      send("fieldSubmitted", result);
      return true;
    } finally {
      inFlight = false;
    }
  }

  function dirty() {
    if (readback && !readback.heardAt) send("fieldReadbackInterrupted");
    readback = undefined;
    announce();
  }

  function interrupt() {
    if (readback && !readback.heardAt) inputStarted();
  }

  function finishVoice(text) {
    if (!text.trim() || !readback?.heardAt) return;
    if (!acceptsFieldConfirmation(text, readback.challenge)) {
      readback = undefined;
      announce();
      return;
    }
    return submit("voice", text);
  }

  return { load, inputStarted, save, read, played, submit, interrupt, dirty, finishVoice };
}
