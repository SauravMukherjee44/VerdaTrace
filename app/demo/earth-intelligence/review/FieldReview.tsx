"use client";

import { fieldPollDelay } from "@/lib/field-polling";
import { alphaOpenUrl, type AlphaAttachment } from "@/lib/alphaearth";

import { useEffect, useState } from "react";

type Report = {
  draft: {
    location: string; observation: string; example: boolean;
    clearance: { parcel: string; location: string; clause: string; duty: string; approvalUrl: string; projectUrl: string; mapUrl: string };
    satellite: { id: string; status: string; latest: { date: string; id: string } | null; pairedCoverage: number; woodyCoverLossHa: number | null; newBareGroundHa: number | null } | null;
    alphaComparison?: AlphaAttachment;
  };
  version: number; status: string; canDecide: boolean; csrf: string;
  approval: { decision: string; rationale: string } | null;
};

const labels: Record<string, string> = { queued: "Queued", running: "Preparing report", needs_review: "Needs review", completed: "Approved", failed: "Processing failed", cancelled: "Cancelled" };

export function FieldReview({ runId }: { runId: string }) {
  const [report, setReport] = useState<Report>();
  const [error, setError] = useState("");
  const [signIn, setSignIn] = useState(false);
  const [rationale, setRationale] = useState("");
  const [busy, setBusy] = useState(false);
  const endpoint = "/api/field-inspection?run=" + encodeURIComponent(runId);

  useEffect(() => {
    if (!runId) return;
    const controller = new AbortController();
    let timer: number | undefined;
    let attempt = 0;
    async function poll() {
      try {
        const response = await fetch(endpoint, { signal: controller.signal, cache: "no-store" });
        const data = await response.json();
        if (controller.signal.aborted) return;
        if (!response.ok) {
          setSignIn(response.status === 401);
          setError(data.error);
          return;
        }
        setReport(data);
        const delay = fieldPollDelay(data.status, attempt++);
        if (delay !== null) timer = window.setTimeout(poll, delay);
      } catch {
        if (!controller.signal.aborted) setError("The report could not be loaded.");
      }
    }
    void poll();
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [endpoint, runId]);

  async function decide(decision: "approve" | "reject") {
    if (!report || busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(endpoint, {
        method: "POST", headers: { "content-type": "application/json", "x-csrf-token": report.csrf },
        body: JSON.stringify({ decision, rationale }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setReport({ ...report, approval: { decision, rationale }, canDecide: false, status: decision === "approve" ? "completed" : "failed" });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The decision could not be recorded.");
    } finally {
      setBusy(false);
    }
  }

  if (!runId) return <p>Open a submitted report from the field inspection workspace.</p>;
  const draft = report?.draft;
  const satellite = draft?.satellite;
  return <>
    {error && <p role="alert">{error}</p>}
    {signIn && <a href={"/api/workflow-auth/google?returnTo=" + encodeURIComponent("/demo/earth-intelligence/review?run=" + runId)}>Sign in with Google</a>}
    {!report && !error && <p role="status">Loading report…</p>}
    {draft && report && <>
      <p role="status"><strong>{report.approval?.decision === "reject" ? "Rejected" : labels[report.status] ?? report.status}</strong> · Version {report.version}</p>
      <p>Run <code>{runId}</code></p>
      {["queued", "running"].includes(report.status) && <p>Progress checks pause after two minutes. <a href={"?run=" + encodeURIComponent(runId)}>Refresh report</a></p>}
      <section><h2>{draft.example ? "Example field observation" : "Officer observation"}</h2><p>{draft.location}</p><p>{draft.observation}</p></section>
      <section><h2>Clearance</h2><p>{draft.clearance.parcel}, {draft.clearance.location}</p><p>{draft.clearance.clause}. {draft.clearance.duty}</p><a href={draft.clearance.approvalUrl}>Official clearance</a> · <a href={draft.clearance.projectUrl}>Project record</a></section>
      <section><h2>Satellite evidence</h2>
        {satellite?.latest ? <>
          <p>Acquisition {satellite.latest.date.slice(0, 10)} · {satellite.pairedCoverage.toFixed(1)}% joint usable coverage</p>
          <p>{satellite.status === "measured" ? `Possible woody-cover decline: ${satellite.woodyCoverLossHa?.toFixed(2) ?? "unavailable"} ha. Possible new bare ground: ${satellite.newBareGroundHa?.toFixed(2) ?? "unavailable"} ha.` : "Coverage was insufficient for a change estimate."}</p>
          <p>Evidence reference <code>{satellite.id}</code></p>
        </> : <p>No usable satellite comparison was available when this report was saved.</p>}
        <a href={draft.clearance.mapUrl}>Open parcel map</a>
      </section>
      {draft.alphaComparison && <section>
        <h2>AlphaEarth research comparison</h2>
        <p>2021 → {draft.alphaComparison.year} · {draft.alphaComparison.area ? `Area ${draft.alphaComparison.area.id}` : "Whole parcel"} · {draft.alphaComparison.parcelCoverage.toFixed(1)}% paired coverage</p>
        <p>Parcel distance {draft.alphaComparison.parcelDistance?.toFixed(3)}.{draft.alphaComparison.range
          ? ` Comparable-site range ${draft.alphaComparison.range.min.toFixed(3)}–${draft.alphaComparison.range.max.toFixed(3)}.`
          : " Insufficient comparable sites."}</p>
        <p>Snapshot <code>{draft.alphaComparison.snapshotId}</code></p>
        <a href={alphaOpenUrl(draft.alphaComparison.snapshotId, draft.alphaComparison.year, draft.alphaComparison.area?.id)}>Open the exact comparison and source imagery</a>
      </section>}
      {report.approval && <section><h2>Reviewer decision</h2><p>{report.approval.rationale}</p></section>}
      {report.canDecide && <section>
        <h2>Review decision</h2><label>Reason for the decision<textarea value={rationale} maxLength={1000} onChange={(event) => setRationale(event.target.value)} /></label>
        <button type="button" disabled={busy || rationale.trim().length < 3} onClick={() => void decide("approve")}>Approve report</button>
        <button type="button" disabled={busy || rationale.trim().length < 3} onClick={() => void decide("reject")}>Reject report</button>
      </section>}
    </>}
  </>;
}
