"use client";

import { Check, ChevronDown, ExternalLink, FileSearch, GitBranch, MapPinned, Mic, MicOff, Send, Square } from "lucide-react";
import { VoiceWaveform, type VoiceSignal } from "../VoiceWaveform";
import { FieldInspectionDraft, type FieldDraftState } from "./earth-intelligence/FieldInspectionDraft";
import { useEffect, useEffectEvent, useId, useRef, useState, type FormEvent } from "react";
import type { AlphaSelection } from "@/lib/alphaearth";

type Evidence = {
  area: string;
  clause: string;
  duty: string;
  previousDuty?: string;
  boundary: string;
  retrieval: string;
  source: string;
};
type Proposal = { id: string; title: string; owner: string; ready: boolean };
type SavedTask = { id: string; title: string; owner: string; status: string };
type Transcript = { role: "reviewer" | "agent"; text: string };
type Connection = {
  socket: WebSocket;
  audio: AudioContext;
  stream?: MediaStream;
  worklet?: AudioWorkletNode;
  playing: Set<AudioBufferSourceNode>;
  workspaceActions: Set<string>;
  playAt: number;
  fieldReading?: boolean;
  readback?: AudioBufferSourceNode;
};

function stopPlayback(connection: Connection) {
  if (connection.readback) {
    connection.readback.onended = null;
    connection.readback.stop();
    connection.readback = undefined;
  }
  for (const source of connection.playing) source.stop();
  connection.playing.clear();
  connection.playAt = 0;
}

function stopConnection(connection: Connection) {
  stopPlayback(connection);
  connection.worklet?.disconnect();
  connection.stream?.getTracks().forEach((track) => track.stop());
  connection.socket.close();
  if (connection.audio.state !== "closed") void connection.audio.close();
}

function playAudio(connection: Connection, encoded: string, onPlaybackEnd: () => void) {
  const bytes = Uint8Array.from(atob(encoded), (byte) => byte.charCodeAt(0));
  const waveform = new DataView(bytes.buffer);
  const buffer = connection.audio.createBuffer(1, Math.floor(bytes.length / 2), 24000);
  const samples = buffer.getChannelData(0);
  for (let index = 0; index < samples.length; index++) {
    samples[index] = waveform.getInt16(index * 2, true) / 32768;
  }
  const source = connection.audio.createBufferSource();
  source.buffer = buffer;
  source.connect(connection.audio.destination);
  const start = Math.max(connection.audio.currentTime, connection.playAt);
  source.start(start);
  connection.playAt = start + buffer.duration;
  connection.playing.add(source);
  source.onended = () => {
    connection.playing.delete(source);
    if (connection.playing.size === 0) onPlaybackEnd();
  };
}

export type ReviewProduct = "case" | "spatial" | "workflow" | "earth";
export type WorkspaceVoiceAction = (
  name: string,
  args: Record<string, unknown>,
) => Promise<Record<string, unknown>> | Record<string, unknown>;

const products = {
  case: {
    contextTitle: "Source and evidence",
    contextIcon: FileSearch,
    empty: "The source clause and boundary status will appear here when you ask about a parcel.",
    description: "Ask about a clause, evidence gap, or GIS request.",
    guidance: "Ask in Hindi, Hinglish, or English. You can interrupt to correct the parcel.",
    prompts: ["9.54 hectare वाले parcel पर कौन-सी condition लागू है?", "Compare the 9.54 ha and 9.40 ha parcels."],
  },
  spatial: {
    contextTitle: "Map actions",
    contextIcon: MapPinned,
    empty: "Change the comparison view, inspect the current result, or request a new Earth Engine run for the selected boundary.",
    description: "Talk through the map, land-cover changes, and Earth Engine.",
    guidance: "Ask in Hindi, Hinglish, or English. Voice controls use the boundary and results open in this map.",
    prompts: ["Show land cover in swipe view.", "What changed in this comparison?", "Recompute this comparison with Earth Engine."],
  },
  earth: {
    contextTitle: "Earth Intelligence actions",
    contextIcon: MapPinned,
    empty: "Open a source image, show measured changes, or prepare an inspection draft for this parcel.",
    description: "Ask what changed, inspect a source image, or draft a field inspection.",
    guidance: "Ask in English, Hindi, or Hinglish. Each answer uses the evidence open in this workspace.",
    prompts: ["What changed in this parcel?", "Show me the change map.", "Draft a field inspection using this evidence."],
  },
  workflow: {
    contextTitle: "Workflow actions",
    contextIcon: GitBranch,
    empty: "Open a step or dictate a draft. Review drafts and approve actions in the workflow workspace.",
    description: "Ask about this run, open a step, or dictate a draft.",
    guidance: "Ask in Hindi, Hinglish, or English. Review the draft and approvals in this workspace.",
    prompts: ["Open the spatial analysis step.", "Which steps require human approval?", "Draft an instruction to review the amended boundary."],
  },
};

const fieldPrompts = [
  { label: "What changed?", question: "What changed in the latest usable satellite comparison at Karnapur?" },
  { label: "बदलाव दिखाएँ", question: "कर्णपुर के बदलाव का नक्शा दिखाइए।" },
];
const alphaPrompts = [
  { label: "Compare with similar sites", question: "Open the 2024 AlphaEarth comparison for the whole parcel and explain how Karnapur compared with its references." },
  { label: "समान क्षेत्रों से तुलना", question: "कर्णपुर के पूरे क्षेत्र की 2023 की अल्फ़ाअर्थ तुलना दिखाएँ।" },
];

export function VoiceReview({
  gateway,
  product = "case",
  onWorkspaceAction,
  requiresTicket = false,
  fieldInspection = false,
  alphaAvailable = false,
  attachmentRequest,
  onAttachmentFeedback,
}: {
  gateway?: string;
  product?: ReviewProduct;
  onWorkspaceAction?: WorkspaceVoiceAction;
  requiresTicket?: boolean;
  fieldInspection?: boolean;
  alphaAvailable?: boolean;
  attachmentRequest?: AlphaSelection;
  onAttachmentFeedback?: (message: string) => void;
}) {
  const settings = products[product];
  const ContextIcon = settings.contextIcon;
  const panelId = useId();
  const [field, setField] = useState<FieldDraftState>();
  const [attachmentSocket, setAttachmentSocket] = useState<WebSocket>();
  const [holdMode, setHoldMode] = useState(false);
  const [holding, setHolding] = useState(false);
  const lastSpeech = useRef(0);
  const measuredTurn = useRef(false);
  const microphoneGate = useRef({ holdMode: false, holding: false });
  const readbackAttempt = useRef(0);
  function sendField(type: string, data: object = {}) {
    const socket = connection.current?.socket;
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type, ...data }));
  }
  function hold(value: boolean) {
    microphoneGate.current.holding = value;
    setHolding(value);
  }
  function toggleHoldMode() {
    const next = !microphoneGate.current.holdMode;
    microphoneGate.current.holdMode = next;
    if (next) {
      connection.current?.stream?.getAudioTracks().forEach((track) => { track.enabled = true; });
      setMuted(false);
    }
    hold(false);
    setHoldMode(next);
  }
  const [expanded, setExpanded] = useState(fieldInspection);
  const [workspaceResult, setWorkspaceResult] = useState("");
  const action = useRef(onWorkspaceAction);
  useEffect(() => { action.current = onWorkspaceAction; }, [onWorkspaceAction]);
  const [state, setState] = useState<"idle" | "connecting" | "ready" | "speaking">("idle");
  const [error, setError] = useState("");
  const [muted, setMuted] = useState(false);
  const [hasMicrophone, setHasMicrophone] = useState(false);
  const [addingMic, setAddingMic] = useState(false);
  const [entries, setEntries] = useState<Transcript[]>([]);
  const [evidence, setEvidence] = useState<Evidence>();
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [task, setTask] = useState<SavedTask>();
  const [latency, setLatency] = useState<number>();
  const [message, setMessage] = useState("");
  const connection = useRef<Connection | undefined>(undefined);
  const attempt = useRef(0);
  const activeTurn = useRef(false);
  const transcript = useRef<HTMLDivElement>(null);
  const meter = useRef<HTMLSpanElement>(null);

  const attachComparison = useEffectEvent((selection: AlphaSelection) => {
    if (attachmentSocket?.readyState !== WebSocket.OPEN) return onAttachmentFeedback?.("Connect to the field inspection session first.");
    if (!field?.authenticated) return onAttachmentFeedback?.("Sign in with Google before adding evidence.");
    if (!field.version || field.runId) return onAttachmentFeedback?.("Save an editable field observation before adding evidence.");
    attachmentSocket.send(JSON.stringify({ type: "fieldAttach", selection }));
    onAttachmentFeedback?.("Attachment requested. Check the inspection draft before read-back.");
  });
  useEffect(() => { if (attachmentRequest) attachComparison(attachmentRequest); }, [attachmentRequest]);

  useEffect(() => {
    if (transcript.current) transcript.current.scrollTop = transcript.current.scrollHeight;
  }, [entries]);

  function end() {
    attempt.current += 1;
    const current = connection.current;
    connection.current = undefined;
    if (current) stopConnection(current);
    activeTurn.current = false;
    hold(false);
    meter.current?.style.removeProperty("--voice-level");
    setState("idle");
    setAttachmentSocket(undefined);
    setProposal(null);
  }

  function attachMicrophone(current: Connection, stream: MediaStream) {
    const { audio, socket } = current;
    const input = audio.createMediaStreamSource(stream);
    const worklet = new AudioWorkletNode(audio, "review-microphone");
    current.worklet = worklet;
    current.stream = stream;
    input.connect(worklet);
    worklet.connect(audio.destination);
    worklet.port.onmessage = ({ data }: MessageEvent<ArrayBuffer>) => {
      if (connection.current !== current || socket.readyState !== WebSocket.OPEN) return;
      const gate = microphoneGate.current;
      const enabled = stream.getAudioTracks().some((track) => track.enabled) &&
        (!fieldInspection || !gate.holdMode || gate.holding);
      const samples = new Int16Array(data);
      const energy = enabled ? samples.reduce((total, sample) => total + (sample / 32768) ** 2, 0) : 0;
      const amplitude = Math.sqrt(energy / samples.length);
      if (fieldInspection && amplitude > 0.025) {
        const now = performance.now();
        if (now - lastSpeech.current > 220) measuredTurn.current = false;
        lastSpeech.current = now;
      }
      if (fieldInspection || enabled) {
        if (socket.bufferedAmount <= 16000) {
          const bytes = String.fromCharCode(...(enabled ? new Uint8Array(data) : new Uint8Array(data.byteLength)));
          socket.send(JSON.stringify({ type: "audio", data: btoa(bytes) }));
        }
      }
      meter.current?.style.setProperty("--voice-level", Math.min(1, amplitude * 5).toFixed(2));
    };
    setHasMicrophone(true);
  }

  async function enableMicrophone() {
    const current = connection.current;
    if (!current || current.stream || addingMic) return;
    setAddingMic(true);
    setError("");
    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      await current.audio.resume();
      await current.audio.audioWorklet.addModule("/voice-review-audio.js");
      if (connection.current === current) attachMicrophone(current, stream);
      else stream.getTracks().forEach((track) => track.stop());
    } catch {
      stream?.getTracks().forEach((track) => track.stop());
      setError("Microphone access is unavailable. You can keep using the text input.");
    } finally {
      setAddingMic(false);
    }
  }

  function pressMicrophone(event: React.PointerEvent<HTMLButtonElement> | React.KeyboardEvent<HTMLButtonElement>) {
    if ("key" in event) {
      if (![" ", "Enter"].includes(event.key) || event.repeat) return;
      event.preventDefault();
    } else {
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    const current = connection.current;
    if (current) {
      readbackAttempt.current++;
      stopPlayback(current);
      setState("ready");
      sendField("fieldInterrupt");
    }
    hold(true);
  }

  async function start(useMicrophone: boolean, initialMessage?: string) {
    if (!gateway || connection.current || state === "connecting") return;
    const attemptId = ++attempt.current;
    lastSpeech.current = 0;
    measuredTurn.current = false;
    setExpanded(true);
    setError("");
    setWorkspaceResult("");
    setState("connecting");
    setMuted(false);
    setHasMicrophone(false);
    setProposal(null);
    setLatency(undefined);
    let audio: AudioContext | undefined;
    let stream: MediaStream | undefined;
    try {
      audio = new AudioContext();
      await audio.resume();
      if (useMicrophone) {
        stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
        await audio.audioWorklet.addModule("/voice-review-audio.js");
      }
      const url = new URL(gateway);
      url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
      url.pathname = "/voice";
      url.search = "";
      url.searchParams.set("product", product);
      let ticket: string | undefined;
      if (requiresTicket) {
        const response = await fetch("/api/voice-session", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ product }),
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error ?? "Voice Review could not open a session.");
        ticket = result.ticket;
      }
      if (attempt.current !== attemptId) {
        stream?.getTracks().forEach((track) => track.stop());
        await audio.close();
        return;
      }
      const socket = new WebSocket(url);
      const current: Connection = { audio, socket, stream, playing: new Set(), workspaceActions: new Set(), playAt: 0 };
      connection.current = current;
      setHasMicrophone(Boolean(stream));

      socket.onopen = () => {
        const storageKey = "verdatrace-voice-review-id-" + product;
        const reviewId = sessionStorage.getItem(storageKey) || crypto.randomUUID();
        sessionStorage.setItem(storageKey, reviewId);
        socket.send(JSON.stringify({ type: "identify", reviewId, ticket }));
      };
      socket.onclose = () => {
        if (connection.current !== current) return;
        end();
        setError((prior) => prior || "The review session ended. Start again to continue.");
      };
      socket.onerror = () => setError("The voice service could not connect.");
      socket.onmessage = ({ data }) => {
        if (connection.current !== current) return;
        const event = JSON.parse(data);
        if (event.type === "ready") {
          setState("ready");
          if (fieldInspection) setAttachmentSocket(socket);
          if (initialMessage) {
            setEntries((prior) => [...prior.slice(-39), { role: "reviewer", text: initialMessage }]);
            socket.send(JSON.stringify({ type: "text", text: initialMessage }));
          }
          if (current.stream && !current.worklet) attachMicrophone(current, current.stream);
        } else if (event.type === "transcript") {
          if (event.role === "agent" && (current.fieldReading || current.readback)) return;
          const append = activeTurn.current;
          activeTurn.current = true;
          setEntries((previous) => {
            const last = previous.at(-1);
            return append && last && last.role === event.role
              ? [...previous.slice(0, -1), { ...last, text: last.text + event.text }]
              : [...previous.slice(-39), { role: event.role, text: event.text }];
          });
        } else if (event.type === "fieldDraft") {
          current.fieldReading = event.reading;
          setField(event);
        } else if (event.type === "fieldSubmitted") {
          setWorkspaceResult(event.status === "retry_pending" ? "Report saved. Open the report to retry preparation." : "Report queued for a separate reviewer.");
        } else if (event.type === "fieldReadbackInterrupted") {
          readbackAttempt.current++;
          stopPlayback(current);
          setState("ready");
          setWorkspaceResult("Read-back interrupted. Ask to hear the updated report. Use hold-to-talk if nearby speech keeps interrupting.");
        } else if (event.type === "fieldReadback" || event.type === "fieldAnnouncement") {
          const readAttempt = ++readbackAttempt.current;
          stopPlayback(current);
          activeTurn.current = false;
          setEntries((prior) => [...prior.slice(-39), { role: "agent", text: event.text }]);
          setState("speaking");
          void (async () => {
            const bytes = Uint8Array.from(atob(event.audio), (byte) => byte.charCodeAt(0));
            const buffer = await current.audio.decodeAudioData(bytes.buffer);
            if (connection.current !== current || readbackAttempt.current !== readAttempt) return;
            const source = current.audio.createBufferSource();
            current.readback = source;
            source.buffer = buffer;
            source.connect(current.audio.destination);
            source.onended = () => {
              if (current.readback !== source) return;
              current.readback = undefined;
              setState("ready");
              if (event.type === "fieldReadback") sendField("fieldPlayed", { id: event.id, version: event.version });
            };
            source.start();
          })().catch(() => {
            if (connection.current !== current || readbackAttempt.current !== readAttempt) return;
            if (event.type === "fieldReadback") {
              sendField("fieldInterrupt");
              setError("Read-back audio could not play. Try again.");
            }
            setState("ready");
          });
        } else if (event.type === "audio") {
          if (current.fieldReading || current.readback) return;
          if (fieldInspection && lastSpeech.current && !measuredTurn.current) {
            const estimatedPlayback = Math.max(0, current.playAt - current.audio.currentTime) * 1000;
            setLatency(Math.round(performance.now() - lastSpeech.current + estimatedPlayback));
            measuredTurn.current = true;
          }
          setState("speaking");
          playAudio(current, event.data, () => {
            if (connection.current === current) setState("ready");
          });
        } else if (event.type === "interrupted" || event.type === "turnComplete") {
          if (event.type === "interrupted" && !current.readback) stopPlayback(current);
          activeTurn.current = false;
          if (current.playing.size === 0 && !current.readback) setState("ready");
        } else if (event.type === "workspaceCancelled") {
          if (current.workspaceActions.delete(event.id)) setWorkspaceResult("");
        } else if (event.type === "workspaceTool") {
          current.workspaceActions.add(event.id);
          const handler = action.current;
          if (event.name === "run_earth_engine" || event.name === "refresh_earth_evidence") setWorkspaceResult("Checking Earth Engine…");
          void (async () => {
            const result = handler
              ? await handler(event.name, event.args)
              : { error: "This action is unavailable in the current workspace." };
            if (connection.current !== current || !current.workspaceActions.delete(event.id)) return;
            const status = result.error ?? result.message;
            if (typeof status === "string") setWorkspaceResult(status);
            if (socket.readyState === WebSocket.OPEN) {
              socket.send(JSON.stringify({ type: "workspaceResult", id: event.id, result }));
            }
          })().catch(() => {
            if (connection.current !== current || !current.workspaceActions.delete(event.id)) return;
            const error = "The workspace action could not finish.";
            setWorkspaceResult(error);
            if (socket.readyState === WebSocket.OPEN) {
              socket.send(JSON.stringify({ type: "workspaceResult", id: event.id, result: { error } }));
            }
          });
        } else if (event.type === "evidence") setEvidence(event.evidence);
        else if (event.type === "proposal") setProposal(event.proposal);
        else if (event.type === "saved") { setTask(event.task); setProposal(null); }
        else if (event.type === "latency" && !fieldInspection) setLatency(event.milliseconds);
        else if (event.type === "error") setError(event.message);
      };
    } catch (failure) {
      stream?.getTracks().forEach((track) => track.stop());
      if (audio && audio.state !== "closed") await audio.close();
      if (attempt.current !== attemptId) return;
      setState("idle");
      setError(failure instanceof DOMException && failure.name === "NotAllowedError"
        ? "Microphone access was denied. You can type a question below."
        : failure instanceof Error ? failure.message : "Could not start Voice Review. Try again or type a question.");
    }
  }

  function sendText(text: string) {
    if (!text.trim() || state === "connecting") return;
    if (!connection.current) {
      void start(false, text.trim());
    } else if (connection.current.socket.readyState === WebSocket.OPEN) {
      connection.current.socket.send(JSON.stringify({ type: "text", text: text.trim() }));
      setEntries((prior) => [...prior.slice(-39), { role: "reviewer", text: text.trim() }]);
    }
  }

  function toggleMute() {
    connection.current?.stream?.getAudioTracks().forEach((track) => { track.enabled = muted; });
    meter.current?.style.removeProperty("--voice-level");
    setMuted(!muted);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    sendText(message);
    setMessage("");
  }

  useEffect(() => () => {
    attempt.current += 1;
    const current = connection.current;
    connection.current = undefined;
    if (current) stopConnection(current);
  }, []);

  let signal: VoiceSignal = "idle";
  let status = gateway ? "Mic off" : "Voice unavailable";
  if (state === "connecting") {
    signal = "connecting";
    status = "Connecting…";
  } else if (state === "speaking") {
    signal = "speaking";
    status = "VerdaTrace is speaking";
  } else if (state === "ready") {
    if (hasMicrophone && !muted && (!holdMode || holding)) signal = "listening";
    status = hasMicrophone ? (muted ? "Mic muted" : holdMode && !holding ? "Hold-to-talk ready" : "Listening") : "Text session";
  }

  return (
    <section className="voice-review" id="voice-review" data-product={product} data-field={fieldInspection} aria-label={fieldInspection ? "Live field inspection" : "Voice Review"}>
      <div className="voice-review-bar">
        <div className="voice-review-identity">
          <span className="voice-review-orb" data-signal={signal}><VoiceWaveform signal={signal} meterRef={meter} /></span>
          <div><h2>{fieldInspection ? "Live field inspection" : "Voice Review"}</h2><p>{fieldInspection ? <>Speak in English or <span lang="hi">हिन्दी</span>. Switch languages as you go.</> : settings.description}</p></div>
        </div>
        <div className="voice-review-signal" data-signal={signal}>
          <span role="status">{status}</span>
        </div>
        <div className="voice-review-controls">
          {state === "idle" || state === "connecting" ? (
            <button className={fieldInspection ? "field-mic" : undefined} type="button" aria-controls={panelId} disabled={!gateway || state === "connecting"} onClick={() => void start(true)}><Mic size={18} /> {state === "connecting" ? "Connecting…" : fieldInspection ? "Start field inspection" : "Start voice review"}</button>
          ) : (
            <>
              {fieldInspection && !hasMicrophone && <button type="button" className="field-mic" disabled={addingMic} onClick={() => void enableMicrophone()}><Mic size={18} /> {addingMic ? "Opening mic…" : "Turn on microphone"}</button>}
              {fieldInspection && hasMicrophone && holdMode && <button className="field-mic" type="button" onPointerDown={pressMicrophone} onPointerUp={() => hold(false)} onPointerCancel={() => hold(false)} onLostPointerCapture={() => hold(false)} onKeyDown={pressMicrophone} onKeyUp={() => hold(false)} onBlur={() => hold(false)}><Mic size={18} /> {holding ? "Listening…" : "Hold to talk"}</button>}
              {hasMicrophone && !holdMode && <button className={fieldInspection ? "field-mic" : undefined} type="button" onClick={toggleMute}>{muted ? <Mic size={18} /> : <MicOff size={18} />}{muted ? "Unmute" : "Mute"}</button>}
              {fieldInspection && hasMicrophone && <button type="button" className="voice-review-secondary" aria-pressed={holdMode} onClick={toggleHoldMode}>{holdMode ? "Use open mic" : "Use hold-to-talk"}</button>}
              <button className="voice-review-stop" type="button" onClick={end}><Square size={15} /> End {fieldInspection ? "session" : "review"}</button>
            </>
          )}
          {fieldInspection ? <a className="field-map-link" href="#earth-map-panel"><MapPinned size={16} /> View map</a> : <button className="voice-review-secondary" type="button" aria-expanded={expanded} aria-controls={panelId} onClick={() => setExpanded(!expanded)}>
            {expanded ? "Hide conversation" : "Open conversation"} <ChevronDown size={15} aria-hidden="true" />
          </button>}
        </div>
      </div>
      {!expanded && workspaceResult && <p className="voice-review-notice" role="status">{workspaceResult}</p>}
      <div id={panelId} className="voice-review-grid" hidden={!expanded}>
        <section className="voice-review-panel" aria-label="Review conversation">
          <div className="voice-review-panel-heading">
            <h3>Conversation</h3>
            {latency !== undefined && <small title={fieldInspection ? "Estimated time from end of speech to first audio in this browser" : "From last transcript update to first audio"}>{latency} ms to audio</small>}
          </div>
          {!fieldInspection && <p>{settings.guidance}</p>}
          {!gateway && <p className="voice-review-warning">Live voice is unavailable on this deployment.</p>}
          {error && <p className="voice-review-warning" role="alert">{error}</p>}
          <div className="voice-review-log" ref={transcript} aria-label="Review transcript">
            {entries.length ? entries.map((entry, index) => (
              <div key={index} className="voice-review-turn" data-role={entry.role}>
                <strong>{entry.role === "agent" ? "VerdaTrace" : "You"}</strong><p>{entry.text}</p>
              </div>
            )) : <p className="voice-review-empty">{fieldInspection ? "Ask what changed at Karnapur, then dictate what you saw and where." : "Start speaking or type a question to see the transcript here."}</p>}
          </div>
          <div className="voice-review-questions">
            {(fieldInspection ? [...fieldPrompts, ...(alphaAvailable ? alphaPrompts : [])] : settings.prompts.map((question) => ({ label: question, question }))).map(({ label, question }) => <button type="button" key={question} disabled={!gateway || state === "connecting"} onClick={() => sendText(question)}>{label}</button>)}
          </div>
          <form className="voice-review-composer" onSubmit={submit}>
            <input aria-label={fieldInspection ? "Type a question or observation" : "Type a question"} placeholder={fieldInspection ? "Type a question or note" : "Type a question"} value={message} onChange={(event) => setMessage(event.target.value)} maxLength={600} disabled={!gateway} />
            <button type="submit" disabled={!gateway || state === "connecting" || !message.trim()} aria-label="Send question"><Send size={17} /></button>
          </form>
        </section>
        <section className="voice-review-panel voice-review-context" aria-label={settings.contextTitle}>
          {!fieldInspection && <div className="voice-review-panel-heading"><h3>{settings.contextTitle}</h3><ContextIcon size={18} aria-hidden="true" /></div>}
          {workspaceResult && <p className="voice-review-notice" role="status">{workspaceResult}</p>}
          {evidence ? (
            <>
              <h4>{evidence.area} · {evidence.clause}</h4>
              <p>{evidence.duty}</p>
              {evidence.previousDuty && <p><strong>Previous duty</strong> {evidence.previousDuty}</p>}
              <p>{evidence.boundary}</p>
              <p><a href={evidence.source} target="_blank" rel="noopener">Open official amendment <ExternalLink size={13} aria-hidden="true" /></a></p>
              <p>{evidence.retrieval}</p>
            </>
          ) : !fieldInspection && <p>{settings.empty}</p>}
          {fieldInspection && <FieldInspectionDraft field={field} connected={state === "ready" || state === "speaking"} send={sendField} reset={() => {
            end();
            sessionStorage.removeItem("verdatrace-voice-review-id-earth");
            setField(undefined);
            setWorkspaceResult("");
          }} />}
          {product === "workflow" && <p><a href="#workflow-editor">Open the workflow editor</a></p>}
          {proposal && (
            <div className="voice-review-task">
              <h4>Proposed evidence request</h4>
              <p>{proposal.title} · {proposal.owner}</p>
              <button type="button" disabled={!proposal.ready || state === "idle"} onClick={() => connection.current?.socket.send(JSON.stringify({ type: "confirm", id: proposal.id }))}>Confirm request</button>
            </div>
          )}
          {task && (
            <div className="voice-review-task" role="status">
              <h4><Check size={16} /> Evidence request saved</h4>
              <p>{task.title} · {task.owner}</p>
              <small>Reference {task.id.slice(0, 8).toUpperCase()}</small>
            </div>
          )}
        </section>
      </div>
    </section>
  );
}
