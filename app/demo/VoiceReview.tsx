"use client";

import { Check, ChevronDown, ExternalLink, Mic, MicOff, Send, Square } from "lucide-react";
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
};

function stopPlayback(connection: Connection) {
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

function playAudio(connection: Connection, encoded: string) {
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
  source.onended = () => connection.playing.delete(source);
}

export type ReviewProduct = "case" | "spatial" | "workflow";
export type WorkspaceVoiceAction = (
  name: string,
  args: Record<string, unknown>,
) => Promise<Record<string, unknown>> | Record<string, unknown>;

const products = {
  case: {
    description: "Ask about a clause, evidence gap, or GIS request.",
    guidance: "Ask in Hindi, Hinglish, or English. You can interrupt to correct the parcel.",
    prompts: ["9.54 hectare वाले parcel पर कौन-सी condition लागू है?", "Compare the 9.54 ha and 9.40 ha parcels."],
  },
  spatial: {
    description: "Talk through the map, land-cover changes, and Earth Engine.",
    guidance: "Ask in Hindi, Hinglish, or English. Voice controls use the boundary and results open in this map.",
    prompts: ["Show land cover in swipe view.", "What changed in this comparison?", "Recompute this comparison with Earth Engine."],
  },
  workflow: {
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
}: {
  gateway?: string;
  product?: ReviewProduct;
  onWorkspaceAction?: WorkspaceVoiceAction;
  requiresTicket?: boolean;
}) {
  const settings = products[product];
  const panelId = useId();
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
  const activeTurn = useRef(false);
  const transcript = useRef<HTMLDivElement>(null);

  useEffect(() => () => {
    if (connection.current) stopConnection(connection.current);
  }, []);
  useEffect(() => {
    if (transcript.current) transcript.current.scrollTop = transcript.current.scrollHeight;
  }, [entries]);

  function end() {
    const current = connection.current;
    connection.current = undefined;
    if (current) stopConnection(current);
    setState("idle");
    setProposal(null);
  }

  async function start(useMicrophone: boolean, initialMessage?: string) {
    if (!gateway || connection.current) return;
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
              if (socket.readyState !== WebSocket.OPEN || socket.bufferedAmount > 16000) return;
              if (!current.stream?.getAudioTracks().some((track) => track.enabled)) return;
              const bytes = String.fromCharCode(...new Uint8Array(data));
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
        } else if (event.type === "audio") {
          setState("speaking");
          playAudio(current, event.data);
        } else if (event.type === "interrupted" || event.type === "turnComplete") {
          if (event.type === "interrupted") stopPlayback(current);
          activeTurn.current = false;
          setState("ready");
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
            if (socket.readyState === WebSocket.OPEN) {
              socket.send(JSON.stringify({ type: "workspaceResult", id: event.id, result: { error: "The workspace action could not finish." } }));
            }
          });
        } else if (event.type === "evidence") setEvidence(event.evidence);
        else if (event.type === "proposal") setProposal(event.proposal);
        else if (event.type === "saved") { setTask(event.task); setProposal(null); }
        else if (event.type === "latency") setLatency(event.milliseconds);
        else if (event.type === "error") setError(event.message);
      };
    } catch (failure) {
      stream?.getTracks().forEach((track) => track.stop());
      if (audio && audio.state !== "closed") await audio.close();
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
    setMuted(!muted);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    sendText(message);
    setMessage("");
  }

  const status = state === "connecting" ? "Connecting…" : state === "speaking" ? "VerdaTrace is speaking" : state === "ready" ? (hasMicrophone && !muted ? "Listening" : "Session ready") : "Ready to start";

  return (
    <section className="voice-review" aria-label="Voice Review">
      <div className="voice-review-bar">
        <div>
          <h2><Mic size={17} aria-hidden="true" /> Voice Review</h2>
          <p>{settings.description}</p>
        </div>
        <div className="voice-review-controls">
          {state === "idle" || state === "connecting" ? (
            <button type="button" aria-controls={panelId} disabled={!gateway || state === "connecting"} onClick={() => void start(true)}><Mic size={17} /> {state === "connecting" ? "Connecting…" : "Start voice review"}</button>
          ) : (
            <>
              {hasMicrophone && <button type="button" onClick={toggleMute}>{muted ? <Mic size={17} /> : <MicOff size={17} />}{muted ? "Unmute" : "Mute"}</button>}
              <button type="button" onClick={end}><Square size={15} /> End review</button>
            </>
          )}
          <button className="voice-review-secondary" type="button" aria-expanded={expanded} aria-controls={panelId} onClick={() => setExpanded(!expanded)}>
            {expanded ? "Hide conversation" : "Open conversation"} <ChevronDown size={15} aria-hidden="true" />
          </button>
        </div>
      </div>
      {!expanded && !gateway && <p className="voice-review-warning">Live voice is unavailable on this deployment.</p>}
      {workspaceResult && <p className="voice-review-status" role="status">{workspaceResult}</p>}
      <div id={panelId} className={'voice-review-grid' + (product === "case" ? " voice-review-case" : "")} hidden={!expanded}>
        <section className="voice-review-panel" aria-label="Review conversation">
          <p>{settings.guidance}</p>
          <p className="voice-review-status" role="status">{gateway ? status : "Live voice is unavailable on this deployment."}{latency !== undefined ? " · " + latency + " ms from last transcript update to first audio" : ""}</p>
          {error && <p className="voice-review-warning" role="alert">{error}</p>}
          <div className="voice-review-questions">
            {settings.prompts.map((prompt) => <button type="button" key={prompt} disabled={!gateway || state === "connecting"} onClick={() => sendText(prompt)}>{prompt}</button>)}
          </div>
          <form onSubmit={submit}>
            <input aria-label="Type a question" placeholder="Type a question" value={message} onChange={(event) => setMessage(event.target.value)} maxLength={600} />
            <button type="submit" disabled={!gateway || state === "connecting" || !message.trim()} aria-label="Send question"><Send size={17} /></button>
          </form>
          <div className="voice-review-log" ref={transcript} aria-label="Review transcript">
            {entries.map((entry, index) => <p key={index}><strong>{entry.role === "agent" ? "VerdaTrace" : "You"}</strong> {entry.text}</p>)}
          </div>
        </section>
        {product === "case" && <section className="voice-review-panel" aria-label="Source and evidence">
          <h2>Source and evidence</h2>
          {evidence ? (
            <>
              <h3>{evidence.area} · {evidence.clause}</h3>
              <p>{evidence.duty}</p>
              {evidence.previousDuty && <p><strong>Previous duty</strong> {evidence.previousDuty}</p>}
              <p>{evidence.boundary}</p>
              <p><a href={evidence.source} target="_blank" rel="noopener">Open official amendment <ExternalLink size={13} aria-hidden="true" /></a></p>
              <p>{evidence.retrieval}</p>
            </>
          ) : <p>The source clause and boundary status will appear here when you ask about a parcel.</p>}
          {proposal && (
            <div className="voice-review-task">
              <h3>Proposed evidence request</h3>
              <p>{proposal.title} · {proposal.owner}</p>
              <button type="button" disabled={!proposal.ready} onClick={() => connection.current?.socket.send(JSON.stringify({ type: "confirm", id: proposal.id }))}>Confirm request</button>
            </div>
          )}
          {task && (
            <div className="voice-review-task" role="status">
              <h3><Check size={16} /> Evidence request saved</h3>
              <p>{task.title} · {task.owner}</p>
              <small>Reference {task.id.slice(0, 8).toUpperCase()}</small>
            </div>
          )}
        </section>}
      </div>
    </section>
  );
}
