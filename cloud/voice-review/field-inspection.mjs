import { createHmac, randomInt, randomUUID } from "node:crypto";

const englishDigits = "zero one two three four five six seven eight nine".split(" ");
const hindiDigits = "शून्य एक दो तीन चार पाँच छह सात आठ नौ".split(" ");
const hindiLatinDigits = new Map([
  ["shunya", 0], ["shoonya", 0], ["ek", 1], ["do", 2], ["teen", 3], ["tin", 3],
  ["char", 4], ["chaar", 4], ["panch", 5], ["paanch", 5], ["chhe", 6], ["chhah", 6],
  ["saat", 7], ["aath", 8], ["nau", 9],
]);
const confirmationWindowMs = 60_000;
const vagueLocation = /^(?:karnapur(?: protected forest)?|kanapur|कर्णपुर|कर्णपुर संरक्षित वन|site|the site|the parcel|near there|over there|around there|there|वहाँ|वहां|उस तरफ)$/u;
const explicitReadback = /\b(?:read|repeat|hear|play|padh|dobara|suna|sunai|sunaye|sunaiye)\b|पढ़|पढ|सुन|दोबारा/iu;

function normalized(text) {
  const numbers = "०१२३४५६७८९";
  return text.normalize("NFKC").toLowerCase().replace(/[०-९]/gu, (digit) => String(numbers.indexOf(digit)))
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, " ").replace(/\s+/gu, " ").trim();
}

export function acceptsFieldConfirmation(text, challenge) {
  const phrase = normalized(text)
    .replace(/^send this report for review code /u, "send this report for review ")
    .replace(/^यह रिपोर्ट समीक्षा के लिए कोड (.+) के साथ भेजें$/u, "यह रिपोर्ट समीक्षा के लिए भेजें $1")
    .replace(/^(ye|yeh|yah) report (samiksha|sameeksha) ke liye (code|kod) (.+) ke (sath|saath) (bheje|bhejen|bhejein)$/u,
      "यह रिपोर्ट समीक्षा के लिए भेजें $4");
  const words = phrase.split(" ");
  const value = words.map((word, index) => {
    if (index < words.length - 2) return word;
    const digit = englishDigits.indexOf(word);
    const hindi = hindiDigits.indexOf(word === "पांच" ? "पाँच" : word);
    const latin = hindiLatinDigits.get(word);
    return digit >= 0 ? String(digit) : hindi >= 0 ? String(hindi) : latin !== undefined ? String(latin) : word;
  }).join(" ")
    .replace(/^(ye|yeh|yah) report (samiksha|sameeksha) ke liye (bheje|bhejen|bhejein)(?= )/u,
      "यह रिपोर्ट समीक्षा के लिए भेजें");
  return ["send this report for review", "यह रिपोर्ट समीक्षा के लिए भेजें",
    "रिपोर्ट समीक्षा के लिए भेजें", "इस रिपोर्ट को समीक्षा के लिए भेजें"].some((phrase) =>
    value === `${phrase} ${challenge}` || value === `${phrase} ${challenge.split("").join(" ")}`);
}

function confirmationSpeech(language, code) {
  return language === "hi-IN" ? `यह रिपोर्ट समीक्षा के लिए कोड ${code} के साथ भेजें` : `Send this report for review, code ${code}`;
}

function reportSpeech(draft, challenge) {
  const date = draft.satellite?.latest?.date?.slice(0, 10);
  const coverage = draft.satellite?.pairedCoverage;
  const citation = draft.clearance?.clause;
  const comparison = draft.alphaComparison;
  const area = comparison?.area?.id;
  const comparisonHindi = comparison ? `${comparison.year} की अल्फ़ाअर्थ शोध तुलना${area ? " और क्षेत्र " + area : ""} मैदानी सत्यापन के लिए संलग्न है। ` : "";
  const comparisonEnglish = comparison ? `The ${comparison.year} AlphaEarth research comparison${area ? " for area " + area : ""} is attached for field verification. ` : "";
  const code = challenge?.split("").map((digit) => (draft.language === "hi-IN" ? hindiDigits : englishDigits)[Number(digit)]).join(" ");
  if (draft.language === "hi-IN") {
    return `कर्णपुर संरक्षित वन की निरीक्षण रिपोर्ट। स्थान: ${draft.location}। ${draft.example ? "उदाहरण अवलोकन" : "अवलोकन"}: ${draft.observation}। ${date ? "उपग्रह चित्र की तारीख " + date + " है। तुलना की उपयोगी कवरेज " + Number(coverage).toFixed(1) + " प्रतिशत है।" : "रिपोर्ट में कोई उपयोगी उपग्रह तुलना उपलब्ध नहीं है।"} ${comparisonHindi}${citation ? "वन स्वीकृति का संदर्भ " + citation + " रिपोर्ट में संलग्न है। " : ""}${code ? "भेजने के लिए कहें: " + confirmationSpeech(draft.language, code) + "।" : "रिपोर्ट भेजने के लिए Google से साइन इन करें।"}`;
  }
  return `Karnapur Protected Forest inspection report. Location: ${draft.location}. ${draft.example ? "Example observation" : "Field observation"}: ${draft.observation}. ${date ? "The satellite image is dated " + date + " with " + Number(coverage).toFixed(1) + " percent joint usable coverage." : "There is no usable satellite comparison attached to this draft."} ${comparisonEnglish}${citation ? "The forest clearance reference is " + citation + ". " : ""}${code ? "To send, say: " + confirmationSpeech(draft.language, code) + "." : "Sign in with Google to submit a report for review."}`;
}

export function createFieldSession({ origin, secret, officer, officerExpires, id, auth, send, getEvidence }) {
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

  async function synthesize(text, language) {
    const client = await auth.getClient();
    const { data } = await client.request({
      url: "https://texttospeech.googleapis.com/v1/text:synthesize", method: "POST", timeout: 10_000,
      data: { input: { text }, voice: { languageCode: language, name: `${language}-Standard-A` },
        audioConfig: { audioEncoding: "LINEAR16", sampleRateHertz: 24000 } },
    });
    if (typeof data.audioContent !== "string") throw new Error("Cloud Text-to-Speech did not return audio.");
    return data.audioContent;
  }

  function announce() {
    const expiresAt = readback?.heardAt ? readback.heardAt + confirmationWindowMs : undefined;
    const confirmationReady = Boolean(expiresAt && expiresAt > Date.now() && !runId);
    send("fieldDraft", {
      version, draft, runId, authenticated: Boolean(officer),
      reading: Boolean(readback && !readback.heardAt),
      canConfirm: Boolean(confirmationReady && turn === readback?.turn && officer),
      expiresAt,
      confirmation: confirmationReady && officer && readback ? {
        digits: readback.challenge.split("").join(" "),
        phrase: draft.language === "hi-IN" ? "यह रिपोर्ट समीक्षा के लिए भेजें" : "Send this report for review",
        command: confirmationSpeech(draft.language, readback.challenge.split("").join(" ")),
      } : undefined,
    });
  }

  async function load() {
    if (officer) ({ version, draft, runId } = await request("draft"));
    announce();
  }

  function inputStarted() {
    turn += 1;
    if (!readback) return;
    if (!readback.heardAt) {
      readback = undefined;
      send("fieldReadbackInterrupted");
    }
    announce();
  }

  async function save(report) {
    if (runId) return { error: "This report was already sent. Start a new inspection to create another report." };
    if (inFlight) return { error: "A field report action is already in progress." };
    const location = typeof report.location === "string" ? report.location.trim() : "";
    const observation = typeof report.observation === "string" ? report.observation.trim() : "";
    if (location.length < 2 || location.length > 120 || observation.length < 4 || observation.length > 600) {
      return { error: "Ask for a clear parcel location and observation." };
    }
    if (vagueLocation.test(normalized(location))) return { error: "Ask for a specific position within the parcel, such as the east boundary." };
    readback = undefined;
    inFlight = true;
    const next = { location, observation, language: report.language === "hi-IN" ? "hi-IN" : "en-IN", example: report.example !== false };
    try {
      if (officer) ({ draft, version } = await request("save", { version, report: next }));
      else {
        const evidence = draft ?? await getEvidence?.().catch(() => undefined);
        draft = { clearance: evidence?.clearance, satellite: evidence?.satellite, ...next };
        version += 1;
      }
      announce();
      return { message: "Inspection draft updated.", version, authenticated: Boolean(officer) };
    } finally {
      inFlight = false;
    }
  }

  async function attach(selection) {
    if (!officer) return { error: "Sign in with Google to attach comparison evidence." };
    if (!draft || !version || runId) return { error: "Save a field observation in an editable draft first." };
    if (inFlight) return { error: "A field report action is already in progress." };
    if (selection !== null && (!selection || typeof selection !== "object" || !/^[a-f0-9]{64}$/.test(selection.snapshotId ?? "") ||
        !Number.isInteger(selection.year) || selection.year < 2021 || selection.year > 2024 ||
        (selection.areaId !== undefined && !/^K-\d{3}$/.test(selection.areaId)))) {
      return { error: "Choose a published comparison year and area." };
    }
    inFlight = true;
    dirty();
    try {
      ({ draft, version } = await request("attach", { version, selection }));
      announce();
      return { message: selection ? "AlphaEarth comparison attached. Read back the updated report before sending." : "Comparison removed. Read back the updated report before sending.", version };
    } finally {
      inFlight = false;
    }
  }

  async function read(spokenRequest) {
    if (!draft || runId) return { error: "Prepare an editable inspection draft first." };
    if (inFlight) return { error: "A field report action is already in progress." };
    if (spokenRequest !== undefined && readback?.heardAt &&
        Date.now() - readback.heardAt < confirmationWindowMs && !explicitReadback.test(spokenRequest)) {
      return { message: "The current read-back is complete. Let the gateway check the officer’s confirmation." };
    }
    if (++readbacks > 10) return { error: "Read-back limit reached for this conversation. Reconnect to continue." };
    const challenge = String(randomInt(10, 100));
    const pending = { id: randomUUID(), version, challenge, turn, heardAt: null, sentAt: null, durationMs: 0 };
    readback = pending;
    announce();
    const text = reportSpeech(draft, officer ? challenge : undefined);
    inFlight = true;
    try {
      const audio = await synthesize(text, draft.language);
      if (readback !== pending || pending.turn !== turn) return { error: "Read-back was interrupted. Ask to hear the latest draft again." };
      pending.durationMs = Math.max(0, (Buffer.from(audio, "base64").length - 44) / 48);
      pending.sentAt = Date.now();
      send("fieldReadback", { id: pending.id, version, text, audio });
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
    if (Date.now() - pending.heardAt >= confirmationWindowMs) return false;
    if (source === "voice" && (turn <= pending.turn || !acceptsFieldConfirmation(value, pending.challenge))) return false;
    if (source === "button" && (value !== version || turn !== pending.turn)) return false;
    inFlight = true;
    try {
      const result = await request("submit", { version });
      runId = result.runId;
      readback = undefined;
      announce();
      send("fieldSubmitted", result);
      const submittedTurn = turn;
      const retrying = result.status === "retry_pending";
      const text = draft.language === "hi-IN"
        ? retrying ? "रिपोर्ट सुरक्षित है। समीक्षा के लिए दोबारा भेजने की कोशिश होगी।" : "रिपोर्ट समीक्षा के लिए कतार में है।"
        : retrying ? "Your report is saved. The review queue will retry." : "Your report is queued for review.";
      void synthesize(text, draft.language).then((audio) => {
        if (turn === submittedTurn) send("fieldAnnouncement", { audio, text });
      }).catch(() => {});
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

  function confirmationMatches(text) {
    return Boolean(officer && readback?.heardAt && turn > readback.turn &&
      Date.now() - readback.heardAt < confirmationWindowMs && acceptsFieldConfirmation(text, readback.challenge));
  }

  return { load, inputStarted, save, attach, read, played, submit, interrupt, dirty, finishVoice, confirmationMatches };
}
