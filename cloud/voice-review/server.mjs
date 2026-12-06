import { createServer } from "node:http";
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { Firestore, FieldValue } from "@google-cloud/firestore";
import { GoogleGenAI, Modality, Type } from "@google/genai";
import { GoogleAuth } from "google-auth-library";
import { WebSocket, WebSocketServer } from "ws";
import caseFile from "./zeenath.json" with { type: "json" };
import { createFieldSession } from "./field-inspection.mjs";
import { fieldWorkspace, isVoiceProduct, workspaceProducts } from "./product-tools.mjs";

const { GOOGLE_CLOUD_PROJECT, DISCOVERY_SERVING_CONFIG } = process.env;
const location = process.env.GOOGLE_CLOUD_LOCATION || "asia-south1";
const model = process.env.GEMINI_LIVE_MODEL || "gemini-3.8-live";
const traceAudio = process.env.VERDATRACE_TRACE_AUDIO === "true";
const allowedOrigins = new Set((process.env.ALLOWED_ORIGINS || "").split(",").map((value) => value.trim()).filter(Boolean));
const db = new Firestore({ projectId: GOOGLE_CLOUD_PROJECT });
const auth = new GoogleAuth({ scopes: ["https://www.googleapis.com/auth/cloud-platform"] });
const ai = new GoogleGenAI({ vertexai: true, project: GOOGLE_CLOUD_PROJECT, location, apiVersion: "v1" });

const instruction = [
  "You are VerdaTrace Voice Review in the Zeenath public demo case. Reply in the reviewer's language. Use clear Indian English or Hindi as appropriate.",
  "The exact parcel matters. If ambiguous, ask whether they mean 9.54 or 9.40 hectares. For every new parcel or correction call lookup_parcel. Report current duty and the boundary status only from that result. Explain that this supports expert review.",
  "When the reviewer requests a boundary task, call propose_boundary_request and read back the proposal. Ask for an explicit confirmation in a separate turn. If the user changes the parcel, re-check it before any action.",
  "After the user explicitly confirms the latest proposed task, call confirm_boundary_request. Tell them it was saved only when this tool returns success. Do not claim to send anything externally.",
].join(" ");

const parcelArgument = {
  type: Type.OBJECT,
  properties: { parcel: { type: Type.STRING, enum: ["9.54", "9.40"] } },
  required: ["parcel"],
};
const tools = [{ functionDeclarations: [
  { name: "lookup_parcel", description: "Get the active citation, duty, and boundary evidence for a parcel. Call for each new question or correction.", parameters: parcelArgument },
  { name: "propose_boundary_request", description: "Prepare a GIS task for retrieving a verified boundary. Requires a current parcel lookup.", parameters: parcelArgument },
  {
    name: "confirm_boundary_request",
    description: "Save a task only after the reviewer explicitly confirms the current read-back in a later turn.",
    parameters: { type: Type.OBJECT, properties: { requestId: { type: Type.STRING } }, required: ["requestId"] },
  },
] }];

async function searchSource(parcel) {
  if (!DISCOVERY_SERVING_CONFIG) return "Public case source";
  const client = await auth.getClient();
  try {
    const result = await client.request({
      url: "https://discoveryengine.googleapis.com/v1/" + DISCOVERY_SERVING_CONFIG + ":search",
      method: "POST",
      timeout: 4000,
      data: {
        query: "Zeenath 03 September 2025 condition " + (parcel === "9.54" ? "2 conservation 9.54" : "3 compensatory afforestation 9.40"),
        pageSize: 4,
      },
    });
    const found = result.data.results?.some((entry) => entry.document?.id === "zeenath-september-2025");
    return found ? "Gemini Enterprise retrieval · public case verified" : "Public case source · search result unverified";
  } catch (error) {
    console.error("Enterprise search request failed", error.code ?? error.name);
    return "Public case source · Enterprise search unavailable";
  }
}

const ticketSecret = process.env.VERDATRACE_VOICE_TICKET_SECRET;
const reviewIdPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

async function admitSession(ticket, context) {
  if (!ticketSecret) {
    const hostname = new URL(context.origin).hostname;
    return hostname === "localhost" || hostname === "127.0.0.1" ? {} : false;
  }
  if (ticketSecret.length < 32 || typeof ticket !== "string" || ticket.length > 2048) return false;
  const parts = ticket.split(".");
  if (parts.length !== 3) return false;
  const [header, payload, signature] = parts;
  try {
    const actual = Buffer.from(signature, "base64url");
    const expected = createHmac("sha256", ticketSecret).update(header + "." + payload).digest();
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return false;
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    const now = Math.floor(Date.now() / 1000);
    if (claims.aud !== "verdatrace-voice" || claims.origin !== context.origin ||
        claims.product !== context.product || !reviewIdPattern.test(claims.jti) ||
        !Number.isInteger(claims.exp) || claims.exp <= now || claims.exp > now + 90) return false;
    await db.collection("voiceSessionTickets").doc(claims.jti).create({
      expiresAt: new Date(claims.exp * 1000),
    });
    return claims;
  } catch {
    return false;
  }
}

async function saveRequest(reviewId, proposal) {
  const ref = db.collection("voiceReviewRequests").doc(reviewId + "-zeenath-" + proposal.parcel);
  await db.runTransaction(async (transaction) => {
    const existing = await transaction.get(ref);
    if (!existing.exists) {
      transaction.create(ref, {
        caseReference: caseFile.reference,
        parcel: proposal.parcel,
        title: proposal.title,
        owner: proposal.owner,
        clause: proposal.clause,
        source: caseFile.sources.amendment,
        createdAt: FieldValue.serverTimestamp(),
        status: "open",
      });
    }
  });
  return { id: ref.id, title: proposal.title, owner: proposal.owner, status: "open" };
}

const server = createServer((req, res) => {
  if (req.method === "GET" && req.url === "/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ status: "ok", model, enterpriseSearch: Boolean(DISCOVERY_SERVING_CONFIG) }));
    return;
  }
  res.writeHead(404).end();
});
const sockets = new WebSocketServer({ noServer: true, maxPayload: 40_000 });
server.on("upgrade", (req, socket, head) => {
  const url = new URL(req.url, "http://localhost");
  const product = url.searchParams.get("product") ?? "case";
  const origin = req.headers.origin;
  if (url.pathname !== "/voice" || !isVoiceProduct(product) ||
      !allowedOrigins.has(origin) || sockets.clients.size >= 4) {
    socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
    return;
  }
  sockets.handleUpgrade(req, socket, head, (ws) => sockets.emit("connection", ws, { product, origin }));
});

sockets.on("connection", async (ws, context) => {
  let workspace = workspaceProducts[context.product];
  let field;
  let inputTranscript = "";
  let inputActive = false;
  let suppressAudio = false;
  let fieldEvidence;
  const requests = new Map();
  const cancelledCalls = new Set();
  let session;
  let reviewId;
  let selectedParcel;
  let pending;
  let committing;
  let latestUserText = "";
  let latestInputAt;
  let measured = false;
  const expiry = setTimeout(() => ws.close(1000, "Review session ended"), 5 * 60 * 1000);
  const send = (type, data = {}) => {
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type, ...data }));
  };
  const close = () => {
    clearTimeout(expiry);
    for (const call of requests.values()) call.finish({ error: "The workspace disconnected." });
    session?.close();
  };
  ws.on("close", close);
  ws.on("error", close);

  function commit() {
    const proposal = pending;
    if (!proposal || !reviewId || !proposal.ready || selectedParcel !== proposal.parcel) {
      return Promise.resolve({ error: "Read back the latest proposed task and confirm it first." });
    }
    if (committing?.id === proposal.id) return committing.result;
    const result = saveRequest(reviewId, proposal).then((task) => {
      if (pending?.id === proposal.id) pending = undefined;
      send("saved", { task });
      return { saved: true, ...task };
    }).catch((error) => {
      committing = undefined;
      console.error("Voice Review task write failed", error.code ?? error.name);
      return { error: "The task could not be saved. Please retry." };
    });
    committing = { id: proposal.id, result };
    return result;
  }

  const fieldAction = (work) => Promise.resolve().then(work).then((result) => {
    if (result?.error) send("error", { message: result.error });
  }).catch((error) => send("error", { message: error instanceof Error ? error.message : "The field action failed." }));

  function finishFieldUtterance() {
    if (!field || !inputActive) return;
    const spoken = inputTranscript;
    inputActive = false;
    inputTranscript = "";
    if (field.confirmationMatches(spoken)) suppressAudio = true;
    void fieldAction(() => field.finishVoice(spoken));
  }

  async function loadFieldEvidence() {
    const response = await fetch(new URL("/api/field-inspection", context.origin), {
      redirect: "error", signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw new Error("The published evidence could not be loaded.");
    const { comparison, ...evidence } = await response.json();
    if (comparison?.latest) evidence.mapAvailable = Boolean(comparison.tiles) && Date.parse(comparison.tileExpiresAt) > Date.now();
    return evidence;
  }

  function getFieldEvidence() {
    if (!fieldEvidence || Date.now() >= fieldEvidence.expiresAt) {
      fieldEvidence = { expiresAt: Date.now() + 30_000, result: loadFieldEvidence() };
      const cached = fieldEvidence;
      void cached.result.catch(() => { if (fieldEvidence === cached) fieldEvidence = undefined; });
    }
    return fieldEvidence.result;
  }

  async function runTool(call) {
    const args = call.args ?? {};
    if (field && call.name === "get_earth_evidence") return getFieldEvidence();
    if (field && call.name === "save_field_observation") return field.save(args);
    if (field && call.name === "attach_alphaearth_comparison") return field.attach(args);
    if (field && call.name === "read_field_report") {
      suppressAudio = true;
      try {
        const result = await field.read(inputTranscript || latestUserText);
        if (result.error) suppressAudio = false;
        return result;
      } catch (error) {
        suppressAudio = false;
        throw error;
      }
    }
    if (workspace) {
      if (!workspace.declarations.some(({ name }) => name === call.name)) {
        return { error: "This tool is unavailable in the selected workspace." };
      }
      if (ws.readyState !== WebSocket.OPEN || requests.size >= 4) {
        return { error: "The workspace is busy. Try again." };
      }
      return new Promise((resolve) => {
        const id = randomUUID();
        const finish = (result) => {
          clearTimeout(timeout);
          requests.delete(id);
          if (field && call.name === "refresh_earth_evidence") fieldEvidence = undefined;
          resolve(result);
        };
        const timeout = setTimeout(() => finish({ error: "The workspace action timed out." }), 90_000);
        requests.set(id, { id, callId: call.id, finish });
        send("workspaceTool", { id, name: call.name, args });
      });
    }
    const parcel = args.parcel;
    if (call.name === "confirm_boundary_request") {
      const text = latestUserText.trim().toLowerCase();
      const affirmative = /^(yes\b|confirm\b|haan\b|han\b|ha\b|haanji\b|proceed\b|go ahead\b|हाँ|हां|जी हाँ|जी हां|कर दो|कर दीजिए)/u.test(text);
      const correction = /\b(no|not|don.t|wait|cancel|instead|actually|stop)\b|नहीं|रुको|मत|बदल|[0-9]/u.test(text);
      if (args.requestId !== pending?.id || !affirmative || correction) {
        return { error: "Wait for a clear affirmative confirmation in a later turn or offer the Confirm request button." };
      }
      return commit();
    }
    const record = typeof parcel === "string" && Object.hasOwn(caseFile.parcels, parcel) ? caseFile.parcels[parcel] : undefined;
    if (!record) return { error: "Ask whether they mean 9.54 or 9.40 hectares." };
    if (call.name === "lookup_parcel") {
      if (selectedParcel !== parcel) {
        pending = undefined;
        send("proposal", { proposal: null });
      }
      selectedParcel = parcel;
      const retrieval = await searchSource(parcel);
      const evidence = { ...record, source: caseFile.sources.amendment, retrieval };
      if (selectedParcel === parcel) send("evidence", { evidence });
      return evidence;
    }
    if (call.name === "propose_boundary_request" && record.requestable && selectedParcel === parcel) {
      pending = { id: randomUUID(), parcel, title: "Obtain verified boundary for the " + record.area + " conservation parcel", owner: "GIS team", clause: record.clause, ready: false };
      latestUserText = "";
      send("proposal", { proposal: pending });
      return pending;
    }
    return { error: "This action requires a current lookup and a confirmed boundary gap." };
  }

  const handshake = new Promise((resolve) => {
    const timeout = setTimeout(() => resolve(null), 7000);
    ws.once("close", () => {
      clearTimeout(timeout);
      resolve(null);
    });
    ws.once("message", (raw) => {
      clearTimeout(timeout);
      try {
        const input = JSON.parse(raw.toString());
        resolve(input.type === "identify" && typeof input.reviewId === "string" &&
          reviewIdPattern.test(input.reviewId) ? input : null);
      } catch { resolve(null); }
    });
  });

  ws.on("message", (raw) => {
    try {
      const input = JSON.parse(raw.toString());
      if (field && input.type === "fieldEdit" && input.report && typeof input.report === "object") {
        void fieldAction(() => field.save(input.report));
      } else if (field && input.type === "fieldAttach") {
        void fieldAction(() => field.attach(input.selection));
      } else if (field && input.type === "fieldRead") {
        void fieldAction(() => field.read());
      } else if (field && input.type === "fieldPlayed") {
        field.played(input.id, input.version);
      } else if (field && input.type === "fieldSend") {
        void fieldAction(async () => {
          if (!await field.submit("button", input.version)) return { error: "Listen to the latest full read-back before sending." };
        });
      } else if (field && input.type === "fieldDirty") {
        field.dirty();
      } else if (field && input.type === "fieldInterrupt") {
        field.interrupt();
      } else if (input.type === "workspaceResult" && workspace && input.result &&
          typeof input.result === "object" && !Array.isArray(input.result) && raw.length <= 12_000) {
        requests.get(input.id)?.finish(input.result);
      } else if (input.type === "audio" && session && reviewId && typeof input.data === "string" && input.data.length <= 32000) {
        session.sendRealtimeInput({ audio: { data: input.data, mimeType: "audio/pcm;rate=16000" } });
      } else if (input.type === "text" && session && reviewId && typeof input.text === "string" && input.text.length <= 600) {
        inputActive = false;
        inputTranscript = "";
        field?.inputStarted();
        field?.dirty();
        latestUserText = input.text;
        latestInputAt = performance.now();
        measured = false;
        session.sendRealtimeInput({ text: input.text });
      } else if (input.type === "confirm" && pending?.id === input.id) {
        void commit().then((result) => { if (result.error) send("error", { message: result.error }); });
      }
    } catch {
      send("error", { message: "The latest input could not be processed." });
    }
  });

  try {
    const identity = await handshake;
    const claims = identity && await admitSession(identity.ticket, context);
    if (!claims) {
      send("error", { message: "The voice session could not be authorized. Refresh and try again." });
      ws.close(1008);
      return;
    }
    if (ws.readyState !== WebSocket.OPEN) return;
    reviewId = identity.reviewId;
    if (context.product === "earth" && claims.field === true && ticketSecret) {
      workspace = fieldWorkspace;
      field = createFieldSession({ origin: context.origin, secret: ticketSecret, officer: claims.officer,
        officerExpires: claims.officerExpires, id: reviewId, auth, send, getEvidence: getFieldEvidence });
      void getFieldEvidence();
      await field.load().catch(() => send("error", { message: "The saved inspection could not be loaded." }));
    }
    session = await ai.live.connect({
      model,
      config: {
        responseModalities: [Modality.AUDIO],
        inputAudioTranscription: field ? { languageCodes: ["en-IN", "hi-IN"] } : {},
        outputAudioTranscription: {},
        ...(field && { realtimeInputConfig: {
          automaticActivityDetection: { prefixPaddingMs: 100, silenceDurationMs: 300 },
        } }),
        systemInstruction: workspace?.instruction ?? instruction,
        tools: workspace ? [{ functionDeclarations: workspace.declarations }] : tools,
      },
      callbacks: {
        onmessage(message) {
          const content = message.serverContent;
          if (traceAudio && content?.modelTurn) {
            console.info("Live response part kinds", (content.modelTurn.parts ?? []).map((part) => ({
              mimeType: part.inlineData?.mimeType,
              hasBytes: Boolean(part.inlineData?.data),
              text: typeof part.text === "string",
              thought: part.thought === true,
            })));
          }
          if (field && content?.inputTranscription) {
            if (!inputActive && content.inputTranscription.text?.trim()) {
              inputActive = true;
              inputTranscript = "";
              field.inputStarted();
              suppressAudio = false;
            }
            inputTranscript = (inputTranscript + (content.inputTranscription.text ?? "")).slice(-900);
          }
          // Gemini can omit the transcription's finished flag. A completed
          // generation is the next boundary after the full user utterance.
          if (!content?.interrupted && (content?.inputTranscription?.finished || content?.generationComplete)) finishFieldUtterance();
          if (content?.inputTranscription?.text) {
            latestUserText = (latestUserText + content.inputTranscription.text).slice(-600);
            latestInputAt = performance.now();
            measured = false;
            send("transcript", { role: "reviewer", text: content.inputTranscription.text });
          }
          if (content?.interrupted) {
            inputActive = false;
            inputTranscript = "";
            field?.interrupt();
            if (pending && !pending.ready) {
              pending = undefined;
              send("proposal", { proposal: null });
            }
            send("interrupted");
          }
          if (!suppressAudio && content?.outputTranscription?.text) {
            send("transcript", { role: "agent", text: content.outputTranscription.text });
          }
          for (const part of content?.modelTurn?.parts ?? []) {
            if (!suppressAudio && part.inlineData?.data && (!part.inlineData.mimeType || part.inlineData.mimeType.startsWith("audio/"))) {
              if (latestInputAt && !measured) {
                send("latency", { milliseconds: Math.round(performance.now() - latestInputAt) });
                measured = true;
              }
              send("audio", { data: part.inlineData.data, mimeType: part.inlineData.mimeType });
            }
          }
          if (content?.turnComplete) {
            latestUserText = "";
            suppressAudio = false;
            if (pending && !pending.ready && !content.interrupted) {
              pending.ready = true;
              send("proposal", { proposal: pending });
            }
            send("turnComplete");
          }
          for (const id of message.toolCallCancellation?.ids ?? []) {
            if (field) cancelledCalls.add(id);
            for (const call of requests.values()) {
              if (call.callId === id) {
                send("workspaceCancelled", { id: call.id });
                call.finish({ error: "The conversation interrupted this action." });
              }
            }
          }
          const calls = message.toolCall?.functionCalls;
          if (calls?.length) {
            void (async () => {
              const functionResponses = [];
              for (const call of calls) {
                if (cancelledCalls.delete(call.id)) continue;
                let response;
                try { response = await runTool(call); }
                catch { response = { error: "The evidence action could not be completed." }; }
                if (!cancelledCalls.delete(call.id)) functionResponses.push({ id: call.id, name: call.name, response });
              }
              if (ws.readyState === WebSocket.OPEN && functionResponses.length) session?.sendToolResponse({ functionResponses });
            })().catch(() => send("error", { message: "The tool response could not be delivered." }));
          }
        },
        onerror(error) {
          console.error("Gemini Live error", error.message ?? error.type);
          send("error", { message: "Gemini Live ended this review. Start a new session to continue." });
          ws.close(1011);
        },
        onclose(event) {
          console.info("Gemini Live session closed", event.code, event.reason);
          send("error", { message: "The voice session closed. Start a new session to continue." });
          ws.close(1000);
        },
      },
    });
    if (ws.readyState !== WebSocket.OPEN) session.close();
    else send("ready");
  } catch (error) {
    console.error("Gemini Live connection failed", error.status ?? error.name);
    send("error", { message: "Could not open a Gemini Live session." });
    ws.close(1011);
  }
});
server.listen(Number(process.env.PORT ?? 8080));
