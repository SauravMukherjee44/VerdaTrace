"use client";

import { AudioLines, Check, ChevronDown, ExternalLink, FileSearch, GitBranch, MapPinned, Mic, MicOff, Send, Square } from "lucide-react";
import { FieldInspectionDraft, type FieldDraftState } from "./earth-intelligence/FieldInspectionDraft";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";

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
  playAt: number;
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

export function VoiceReview({
  gateway,
  product = "case",
  onWorkspaceAction,
  requiresTicket = false,
  fieldInspection = false,
}: {
  gateway?: string;
  product?: ReviewProduct;
  onWorkspaceAction?: WorkspaceVoiceAction;
  requiresTicket?: boolean;
  fieldInspection?: boolean;
}) {
  const settings = products[product];
  const ContextIcon = settings.contextIcon;
  const panelId = useId();
  const [field, setField] = useState<FieldDraftState>();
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
  const [expanded, setExpanded] = useState(false);
  const [workspaceResult, setWorkspaceResult] = useState("");
  const action = useRef(onWorkspaceAction);
  useEffect(() => { action.current = onWorkspaceAction; }, [onWorkspaceAction]);
  const [state, setState] = useState<"idle" | "connecting" | "ready" | "speaking">("idle");
  const [error, setError] = useState("");
  const [muted, setMuted] = useState(false);
  const [hasMicrophone, setHasMicrophone] = useState(false);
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

  useEffect(() => () => {
    attempt.current += 1;
    const current = connection.current;
    connection.current = undefined;
    if (current) stopConnection(current);
  }, []);
  useEffect(() => {
    if (transcript.current) transcript.current.scrollTop = transcript.current.scrollHeight;
  }, [entries]);

  function end() {
    attempt.current += 1;
    const current = connection.current;
    connection.current = undefined;
    if (current) stopConnection(current);
    activeTurn.current = false;
    meter.current?.style.removeProperty("--voice-level");
    setState("idle");
    setProposal(null);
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
      const current: Connection = { audio, socket, stream, playing: new Set(), playAt: 0 };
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
          if (initialMessage) {
            setEntries((prior) => [...prior.slice(-39), { role: "reviewer", text: initialMessage }]);
            socket.send(JSON.stringify({ type: "text", text: initialMessage }));
          }
          if (current.stream) {
            const input = current.audio.createMediaStreamSource(current.stream);
            const worklet = new AudioWorkletNode(current.audio, "review-microphone");
            current.worklet = worklet;
            input.connect(worklet);
            worklet.connect(current.audio.destination);
            worklet.port.onmessage = ({ data }: MessageEvent<ArrayBuffer>) => {
              if (connection.current !== current || socket.readyState !== WebSocket.OPEN) return;
              if (!current.stream?.getAudioTracks().some((track) => track.enabled)) return;
              const samples = new Int16Array(data);
              const energy = samples.reduce((total, sample) => total + (sample / 32768) ** 2, 0);
              const amplitude = Math.sqrt(energy / samples.length);
              const gate = microphoneGate.current;
              const enabled = !fieldInspection || !gate.holdMode || gate.holding;
              const level = enabled ? Math.min(1, amplitude * 5) : 0;
              if (fieldInspection && enabled && amplitude > 0.025) {
                if (performance.now() - lastSpeech.current > 220) measuredTurn.current = false;
                lastSpeech.current = performance.now();
                if (current.readback && gate.holdMode && gate.holding) {
                  readbackAttempt.current++;
                  stopPlayback(current);
                  sendField("fieldInterrupt");
                }
              }
              meter.current?.style.setProperty("--voice-level", level.toFixed(2));
              if (socket.bufferedAmount > 16000) return;
              const bytes = String.fromCharCode(...(enabled ? new Uint8Array(data) : new Uint8Array(data.byteLength)));
              socket.send(JSON.stringify({ type: "audio", data: btoa(bytes) }));
            };
          }
        } else if (event.type === "transcript") {
          const append = activeTurn.current;
          activeTurn.current = true;
          setEntries((previous) => {
            const last = previous.at(-1);
            return append && last && last.role === event.role
              ? [...previous.slice(0, -1), { ...last, text: last.text + event.text }]
              : [...previous.slice(-39), { role: event.role, text: event.text }];
          });
        } else if (event.type === "fieldDraft") {
          setField(event);
        } else if (event.type === "fieldSubmitted") {
          setWorkspaceResult(event.status === "retry_pending" ? "Report saved. Queue dispatch will retry." : "Report queued for a separate reviewer.");
        } else if (event.type === "fieldReadbackInterrupted") {
          readbackAttempt.current++;
          stopPlayback(current);
          setWorkspaceResult("Read-back interrupted. Read the updated report again before sending.");
        } else if (event.type === "fieldReadback") {
          const readAttempt = ++readbackAttempt.current;
          stopPlayback(current);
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
              sendField("fieldPlayed", { id: event.id, version: event.version });
            };
            source.start();
          })().catch(() => {
            sendField("fieldInterrupt");
            setError("Read-back audio could not play. Try again.");
            setState("ready");
          });
        } else if (event.type === "audio") {
          if (current.readback) return;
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
        } else if (event.type === "workspaceTool") {
          const handler = action.current;
          if (event.name === "run_earth_engine") setWorkspaceResult("Running Earth Engine…");
          void (async () => {
            const result = handler
              ? await handler(event.name, event.args)
              : { error: "This action is unavailable in the current workspace." };
            if (connection.current !== current) return;
            const status = result.error ?? result.message;
            if (typeof status === "string") setWorkspaceResult(status);
            if (socket.readyState === WebSocket.OPEN) {
              socket.send(JSON.stringify({ type: "workspaceResult", id: event.id, result }));
            }
          })().catch(() => {
            if (connection.current !== current) return;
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

  let signal = "idle";
  let status = gateway ? "Mic off" : "Voice unavailable";
  if (state === "connecting") {
    signal = "connecting";
    status = "Connecting…";
  } else if (state === "speaking") {
    signal = "speaking";
    status = "VerdaTrace is speaking";
  } else if (state === "ready") {
    if (hasMicrophone && !muted) signal = "listening";
    status = hasMicrophone ? (muted ? "Mic muted" : "Listening") : "Text session";
  }

  return (
    <section className="voice-review" id="voice-review" data-product={product} aria-label="Voice Review">
      <div className="voice-review-bar">
        <div className="voice-review-identity">
          <span className="voice-review-icon"><AudioLines size={22} aria-hidden="true" /></span>
          <div><h2>{fieldInspection ? "Live field inspection" : "Voice Review"}</h2><p>{fieldInspection ? "Ask what changed, dictate a field note, and hear it back before sending." : settings.description}</p></div>
        </div>
        <div className="voice-review-signal" data-signal={signal}>
          <span className="voice-review-wave" ref={meter} aria-hidden="true">
            <i /><i /><i /><i /><i /><i /><i /><i /><i />
          </span>
          <span role="status">{status}</span>
        </div>
        <div className="voice-review-controls">
          {state === "idle" || state === "connecting" ? (
            <button type="button" aria-controls={panelId} disabled={!gateway || state === "connecting"} onClick={() => void start(true)}><Mic size={17} /> {state === "connecting" ? "Connecting…" : fieldInspection ? "Start field inspection" : "Start voice review"}</button>
          ) : (
            <>
              {fieldInspection && hasMicrophone && <button type="button" className="voice-review-secondary" aria-pressed={holdMode} onClick={toggleHoldMode}>{holdMode ? "Use open mic" : "Use hold-to-talk"}</button>}
              {fieldInspection && hasMicrophone && holdMode && <button type="button" onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); hold(true); }} onPointerUp={() => hold(false)} onPointerCancel={() => hold(false)} onLostPointerCapture={() => hold(false)} onKeyDown={(event) => { if ([" ", "Enter"].includes(event.key)) hold(true); }} onKeyUp={() => hold(false)} onBlur={() => hold(false)}><Mic size={17} /> {holding ? "Listening…" : "Hold to talk"}</button>}
              {hasMicrophone && !holdMode && <button type="button" onClick={toggleMute}>{muted ? <Mic size={17} /> : <MicOff size={17} />}{muted ? "Unmute" : "Mute"}</button>}
              <button className="voice-review-stop" type="button" onClick={end}><Square size={15} /> End review</button>
            </>
          )}
          <button className="voice-review-secondary" type="button" aria-expanded={expanded} aria-controls={panelId} onClick={() => setExpanded(!expanded)}>
            {expanded ? "Hide conversation" : "Open conversation"} <ChevronDown size={15} aria-hidden="true" />
          </button>
        </div>
      </div>
      {!expanded && workspaceResult && <p className="voice-review-notice" role="status">{workspaceResult}</p>}
      <div id={panelId} className="voice-review-grid" hidden={!expanded}>
        <section className="voice-review-panel" aria-label="Review conversation">
          <div className="voice-review-panel-heading">
            <h3>Conversation</h3>
            {latency !== undefined && <small title={fieldInspection ? "Estimated time from end of speech to first audio in this browser" : "From last transcript update to first audio"}>{latency} ms to audio</small>}
          </div>
          <p>{settings.guidance}</p>
          {!gateway && <p className="voice-review-warning">Live voice is unavailable on this deployment.</p>}
          {error && <p className="voice-review-warning" role="alert">{error}</p>}
          <div className="voice-review-log" ref={transcript} aria-label="Review transcript">
            {entries.length ? entries.map((entry, index) => (
              <div key={index} className="voice-review-turn" data-role={entry.role}>
                <strong>{entry.role === "agent" ? "VerdaTrace" : "You"}</strong><p>{entry.text}</p>
              </div>
            )) : <p className="voice-review-empty">Start speaking or type a question to see the transcript here.</p>}
          </div>
          <div className="voice-review-questions">
            {settings.prompts.map((prompt) => <button type="button" key={prompt} disabled={!gateway || state === "connecting"} onClick={() => sendText(prompt)}>{prompt}</button>)}
          </div>
          <form onSubmit={submit}>
            <input aria-label="Type a question" placeholder="Type a question" value={message} onChange={(event) => setMessage(event.target.value)} maxLength={600} disabled={!gateway} />
            <button type="submit" disabled={!gateway || state === "connecting" || !message.trim()} aria-label="Send question"><Send size={17} /></button>
          </form>
        </section>
        <section className="voice-review-panel voice-review-context" aria-label={settings.contextTitle}>
          <div className="voice-review-panel-heading"><h3>{settings.contextTitle}</h3><ContextIcon size={18} aria-hidden="true" /></div>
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
          ) : <p>{settings.empty}</p>}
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
