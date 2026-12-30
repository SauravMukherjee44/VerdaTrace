"use client";

import { useState } from "react";
import { Clock3, Radar } from "lucide-react";
import { earthWatchlistSchema, type EarthWatchStatus, type EarthWatchlist } from "@/lib/earth-watchlist";

const day = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "UTC" });
const localTime = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });
const statusCopy: Record<EarthWatchStatus, string> = {
  recorded: "Observation saved",
  no_new: "No new usable image",
  no_usable: "No recent image met the coverage threshold",
  error: "Last check failed",
};

export function ParcelWatchlist() {
  const [watchlist, setWatchlist] = useState<EarthWatchlist>();
  const [error, setError] = useState(false);

  const [busy, setBusy] = useState<"read" | "check" | null>(null);
  const [reused, setReused] = useState(false);

  async function load(action: "read" | "check") {
    if (busy) return;
    setBusy(action);
    setError(false);
    setReused(false);
    try {
      const response = await fetch("/api/earth-intelligence/watchlist", {
        method: action === "check" ? "POST" : "GET",
        headers: action === "check" ? { "x-parcel-action": "check" } : {},
        cache: "no-store",
      });
      if (!response.ok) throw new Error("Watchlist unavailable");
      const data = await response.json();
      setWatchlist(earthWatchlistSchema.parse(data));
      setReused(data.reused === true);
    } catch {
      setError(true);
    } finally {
      setBusy(null);
    }
  }

  const check = watchlist?.lastCheck;
  const status = busy ? (busy === "check" ? "Checking imagery…" : "Loading history…")
    : error ? "Watchlist unavailable. Please retry later."
    : check ? statusCopy[check.status]
    : watchlist ? "Awaiting first check" : "On demand";
  return (
    <section className="earth-watchlist" id="parcel-watchlist" aria-labelledby="earth-watchlist-title">
      <header className="earth-watch-heading">
        <div>
          <span className="earth-watch-location"><Radar size={16} aria-hidden="true" /> Parcel monitoring</span>
          <h2 id="earth-watchlist-title">Karnapur parcel watchlist</h2>
          <p>Check for new satellite images when you need them. Everyone shares the latest result for six hours.</p>
        </div>
        <span className="earth-watch-status" data-status={error ? "error" : check?.status} role="status">{status}</span>
      </header>

      <div className="earth-watch-actions">
        <button type="button" disabled={!!busy} onClick={() => void load("check")}>Check for new images</button>
        <button type="button" disabled={!!busy} onClick={() => void load("read")}>View saved observations</button>
      </div>
      {reused && <p className="earth-watch-empty">Showing saved observations. A check is already running or the next check is not due yet.</p>}
      {check && <dl className="earth-watch-schedule">
        <div><Clock3 size={16} aria-hidden="true" /><dt>Last check</dt><dd>{localTime.format(new Date(check.checkedAt))} IST</dd></div>
        <div><Clock3 size={16} aria-hidden="true" /><dt>Next check available from</dt><dd>{localTime.format(new Date(check.nextCheckAt))} IST</dd></div>
      </dl>}

      {!!watchlist?.observations.length && <ol className="earth-watch-observations" aria-label="Recent usable observations">
        {watchlist.observations.map(({ isInitial, evidence, detectedAt }) => (
          <li key={evidence.latest.id}>
            <div>
              <span className="earth-watch-kind">{isInitial ? "Initial observation" : "New usable image"}</span>
              <h3>{day.format(new Date(evidence.latest.date))} acquisition</h3>
              <p>{evidence.latest.observedPercent.toFixed(1)}% parcel coverage · recorded {localTime.format(new Date(detectedAt))} IST</p>
            </div>
            <dl className="earth-watch-signals">
              <div><dt>Possible woody-cover decline</dt><dd>{evidence.woodyCoverLossHa === null ? "Inconclusive" : evidence.woodyCoverLossHa.toFixed(2) + " ha"}</dd></div>
              <div><dt>Possible new bare ground</dt><dd>{evidence.newBareGroundHa === null ? "Inconclusive" : evidence.newBareGroundHa.toFixed(2) + " ha"}</dd></div>
            </dl>
            <details>
              <summary>Scene and comparison details</summary>
              <p>Scene <code>{evidence.latest.id}</code>. Method {evidence.methodVersion}.</p>
              {evidence.baseline && <p>Same-season reference {evidence.baseline.start} to {evidence.baseline.endExclusive} (end exclusive). Joint coverage {evidence.pairedCoverage.toFixed(1)}%.</p>}
              <p>Signals are candidates for review and can overlap.</p>
            </details>
          </li>
        ))}
      </ol>}
      {watchlist && watchlist.observations.length === 0 && !error && <p className="earth-watch-empty">The first usable image will establish the starting observation for this watchlist.</p>}
    </section>
  );
}
