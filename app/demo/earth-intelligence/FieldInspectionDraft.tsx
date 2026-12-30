"use client";

import { fieldPollDelay } from "@/lib/field-polling";
import { ClipboardCheck, Headphones, Send } from "lucide-react";
import { useEffect, useState } from "react";
import { alphaOpenUrl, type AlphaAttachment } from "@/lib/alphaearth";

const signIn = "/api/workflow-auth/google?returnTo=%2Fdemo%2Fearth-intelligence%23voice-review";
export const fieldReviewPath = "/demo/earth-intelligence/review";
type Draft = {
  location: string;
  observation: string;
  language: "en-IN" | "hi-IN";
  example: boolean;
  satellite?: { latest: { date: string } | null; pairedCoverage: number } | null;
  alphaComparison?: AlphaAttachment;
};
const dateFormat = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "UTC" });
export type FieldDraftState = {
  draft?: Draft;
  version: number;
  runId?: string;
  authenticated: boolean;
  canConfirm: boolean;
  reading?: boolean;
  expiresAt?: number;
  confirmation?: { phrase: string; digits: string; command?: string };
};

const empty: Draft = { location: "", observation: "", language: "en-IN", example: true };

export function FieldInspectionDraft({ field, connected, send, reset }: {
  field?: FieldDraftState; connected: boolean; send: (type: string, data?: object) => void; reset: () => void;
}) {
  const [edited, setEdited] = useState<{ version: number; draft: Draft }>();
  const [refreshCount, refreshStatus] = useState(0);
  const [status, setStatus] = useState("");
  const [expiredReadback, setExpiredReadback] = useState<number>();
  const version = field?.version ?? 0;
  const draft = edited?.version === version ? edited.draft : field?.draft ?? empty;
  const changed = JSON.stringify(draft) !== JSON.stringify(field?.draft ?? empty);
  const runId = field?.runId;
  const expiresAt = field?.expiresAt;
  const expired = expiresAt !== undefined && expiresAt === expiredReadback;
  const confirmation = expired || changed || !connected ? undefined : field?.confirmation;

  useEffect(() => {
    if (!expiresAt) return;
    const timer = window.setTimeout(() => setExpiredReadback(expiresAt), Math.max(0, expiresAt - Date.now()));
    return () => window.clearTimeout(timer);
  }, [expiresAt]);

  useEffect(() => {
    if (!runId || !field?.authenticated) return;
    const controller = new AbortController();
    let timer: number | undefined;
    let attempt = 0;
    function schedule(status: string) {
      if (controller.signal.aborted) return;
      const delay = fieldPollDelay(status, attempt++);
      if (delay !== null) timer = window.setTimeout(poll, delay);
      else if (["queued", "running"].includes(status)) setStatus("Saved. Open the report to check progress.");
    }
    async function poll() {
      try {
        const response = await fetch("/api/field-inspection?run=" + encodeURIComponent(runId!), { signal: controller.signal });
        if (response.status === 401 || response.status === 404) {
          setStatus("Sign in to check review status");
          return;
        }
        if (!response.ok) throw new Error("Review status temporarily unavailable");
        const latest = await response.json();
        if (controller.signal.aborted) return;
        setStatus(latest.approval?.decision === "reject" ? "Rejected" : ({
          queued: "Queued", running: "Preparing report", needs_review: "Needs review", completed: "Approved", failed: "Processing failed",
        } as Record<string, string>)[latest.status] ?? latest.status);
        schedule(latest.status);
      } catch {
        schedule("queued");
      }
    }
    void poll();
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [runId, field?.authenticated, refreshCount]);

  function edit(next: Partial<Draft>) {
    if (!changed && version) send("fieldDirty");
    setEdited({ version, draft: { ...draft, ...next } });
  }

  return <div className="field-draft">
    <div className="field-draft-heading">
      <h3><ClipboardCheck size={17} /> Inspection report</h3>
      {version > 0 && <span>Version {version}</span>}
    </div>
    {runId ? <>
      <p role="status"><strong>{status || "Submitted"}</strong></p>
      <button type="button" onClick={() => refreshStatus((n) => n + 1)}>Refresh status</button>
      <p><a href={fieldReviewPath + "?run=" + runId}>Open report {runId.slice(0, 8).toUpperCase()}</a></p>
      <button type="button" onClick={() => { setEdited(undefined); setStatus(""); reset(); }}>Start another inspection</button>
    </> : <>
      {version === 0 && !changed && <p>Try saying “At the north edge I saw exposed soil. Sorry, I mean the east edge.”</p>}
      {draft.observation && <p className="field-draft-preview"><strong>{draft.location}</strong>{draft.example && <small>Example observation</small>}<span>{draft.observation}</span></p>}
      {version > 0 && <p>{draft.satellite?.latest ? `Attached satellite evidence · ${dateFormat.format(new Date(draft.satellite.latest.date))} · ${draft.satellite.pairedCoverage.toFixed(1)}% joint coverage` : "No usable satellite evidence attached."}</p>}
      {draft.alphaComparison && <div className="field-draft-preview">
        <strong>AlphaEarth research comparison · {draft.alphaComparison.year}</strong>
        <span>{draft.alphaComparison.area ? `Area ${draft.alphaComparison.area.id}` : "Whole parcel"} · {draft.alphaComparison.parcelCoverage.toFixed(1)}% paired coverage</span>
        <a href={alphaOpenUrl(draft.alphaComparison.snapshotId, draft.alphaComparison.year, draft.alphaComparison.area?.id)}>Open the attached comparison</a>
        <div className="field-draft-actions"><button type="button" disabled={!connected || changed} onClick={() => send("fieldAttach", { selection: null })}>Remove comparison</button></div>
      </div>}
      <details className="field-draft-editor">
        <summary>Edit report</summary>
        <label>Location in parcel<input value={draft.location} maxLength={120} onChange={(event) => edit({ location: event.target.value })} placeholder="Example: east boundary" /></label>
        <label>Officer observation<textarea rows={3} value={draft.observation} maxLength={600} onChange={(event) => edit({ observation: event.target.value })} placeholder="Enter what you saw on site" /></label>
        <div className="field-draft-options">
          <label><input type="checkbox" checked={draft.example} onChange={(event) => edit({ example: event.target.checked })} /> Example observation</label>
          <label>Read-back language<select value={draft.language} onChange={(event) => edit({ language: event.target.value === "hi-IN" ? "hi-IN" : "en-IN" })}><option value="en-IN">English</option><option value="hi-IN">हिन्दी</option></select></label>
        </div>
      </details>
      <div className="field-draft-actions">
        {changed && <button type="button" disabled={!connected || draft.location.trim().length < 2 || draft.observation.trim().length < 4} onClick={() => send("fieldEdit", { report: draft })}>Save draft</button>}
        <button type="button" disabled={!connected || !version || changed || field?.reading} onClick={() => send("fieldRead")}><Headphones size={15} /> {field?.reading ? "Reading back…" : "Read back report"}</button>
        {field?.authenticated && <button type="button" disabled={!confirmation || !field.canConfirm} onClick={() => send("fieldSend", { version })}><Send size={15} /> Send for review</button>}
      </div>
      {!field?.authenticated && <p><a href={signIn}>Sign in with Google</a> before dictating a report you want to submit.</p>}
      {expired && <p role="status">Confirmation expired. Ask to hear the report again.</p>}
      {confirmation && <p className="field-confirmation" role="status">Say “{confirmation.command ?? `${confirmation.phrase} ${confirmation.digits}`}” or use Send for review.</p>}
    </>}
  </div>;
}
