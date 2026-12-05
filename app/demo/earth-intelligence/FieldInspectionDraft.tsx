"use client";

import { useEffect, useState } from "react";

const signIn = "/api/workflow-auth/google?returnTo=%2Fdemo%2Fearth-intelligence%23voice-review";
export const fieldReviewPath = "/demo/earth-intelligence/review";
type Draft = { location: string; observation: string; language: "en-IN" | "hi-IN"; example: boolean };
export type FieldDraftState = { draft?: Draft; version: number; runId?: string; authenticated: boolean; canConfirm: boolean };

const empty: Draft = { location: "", observation: "", language: "en-IN", example: true };

export function FieldInspectionDraft({ field, connected, send, reset }: {
  field?: FieldDraftState; connected: boolean; send: (type: string, data?: object) => void; reset: () => void;
}) {
  const [edited, setEdited] = useState<{ version: number; draft: Draft }>();
  const [status, setStatus] = useState("");
  const version = field?.version ?? 0;
  const draft = edited?.version === version ? edited.draft : field?.draft ?? empty;
  const changed = JSON.stringify(draft) !== JSON.stringify(field?.draft ?? empty);
  const runId = field?.runId;

  useEffect(() => {
    if (!runId || !field?.authenticated) return;
    const controller = new AbortController();
    let timer: number | undefined;
    async function poll() {
      try {
        const response = await fetch("/api/field-inspection?run=" + encodeURIComponent(runId!), { signal: controller.signal });
        if (!response.ok) return;
        const latest = await response.json();
        if (controller.signal.aborted) return;
        setStatus(latest.approval?.decision === "reject" ? "Rejected" : ({
          queued: "Queued", running: "Preparing report", needs_review: "Needs review", completed: "Approved", failed: "Processing failed",
        } as Record<string, string>)[latest.status] ?? latest.status);
        if (!["completed", "failed", "cancelled"].includes(latest.status)) timer = window.setTimeout(poll, 1800);
      } catch {
        if (!controller.signal.aborted) timer = window.setTimeout(poll, 3000);
      }
    }
    void poll();
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [runId, field?.authenticated]);

  function edit(next: Partial<Draft>) {
    if (!changed && version) send("fieldDirty");
    setEdited({ version, draft: { ...draft, ...next } });
  }

  return <div className="field-draft">
    <h4>Inspection report {version > 0 && <small>Version {version}</small>}</h4>
    {!field?.authenticated && <p><a href={signIn}>Sign in with Google</a> to send a report for review.</p>}
    {runId ? <>
      <p role="status"><strong>{status || "Submitted"}</strong></p>
      <p><a href={fieldReviewPath + "?run=" + runId}>Open report {runId.slice(0, 8).toUpperCase()}</a></p>
      <button type="button" onClick={() => { setEdited(undefined); setStatus(""); reset(); }}>Start another inspection</button>
    </> : <>
      <label>Location in parcel<input value={draft.location} maxLength={120} onChange={(event) => edit({ location: event.target.value })} placeholder="Example: east boundary" /></label>
      <label>Officer observation<textarea rows={3} value={draft.observation} maxLength={600} onChange={(event) => edit({ observation: event.target.value })} placeholder="Dictate or enter what you saw on site" /></label>
      <div className="field-draft-options">
        <label><input type="checkbox" checked={draft.example} onChange={(event) => edit({ example: event.target.checked })} /> Example observation</label>
        <label>Read-back language<select value={draft.language} onChange={(event) => edit({ language: event.target.value === "hi-IN" ? "hi-IN" : "en-IN" })}><option value="en-IN">English</option><option value="hi-IN">हिन्दी</option></select></label>
      </div>
      <div className="field-draft-actions">
        <button type="button" disabled={!connected || !changed || draft.location.trim().length < 2 || draft.observation.trim().length < 4} onClick={() => send("fieldEdit", { report: draft })}>Save draft</button>
        <button type="button" disabled={!connected || !version || changed} onClick={() => send("fieldRead")}>Read back report</button>
        <button type="button" disabled={!connected || !field?.canConfirm || changed} onClick={() => send("fieldSend", { version })}>Send for review</button>
      </div>
    </>}
  </div>;
}
