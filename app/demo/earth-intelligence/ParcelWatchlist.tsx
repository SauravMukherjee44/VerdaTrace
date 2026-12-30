"use client";

import { useEffect, useState } from "react";
import { watchlistDelay } from "@/lib/field-polling";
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

  useEffect(() => {
    const controller = new AbortController();
    let timer: number | undefined;
    let due = 0;
    function refreshWhenVisible() {
      if (!document.hidden && Date.now() >= due) void load();
    }
    async function load() {
      if (document.hidden || controller.signal.aborted) return;
      window.clearTimeout(timer);
      due = Infinity;
      let delay = watchlistDelay();
      try {
        const response = await fetch("/api/earth-intelligence/watchlist", { signal: controller.signal, cache: "no-store" });
        if (!response.ok) throw new Error("Watchlist unavailable");
        const data = earthWatchlistSchema.parse(await response.json());
        if (!controller.signal.aborted) {
          delay = watchlistDelay(data.lastCheck?.nextCheckAt);
          setWatchlist(data);
          setError(false);
        }
      } catch {
        if (!controller.signal.aborted) setError(true);
      } finally {
        if (!controller.signal.aborted) {
          due = Date.now() + delay;
          timer = window.setTimeout(refreshWhenVisible, delay);
        }
      }
    }
    document.addEventListener("visibilitychange", refreshWhenVisible);
    refreshWhenVisible();
    return () => {
      controller.abort();
      document.removeEventListener("visibilitychange", refreshWhenVisible);
      window.clearTimeout(timer);
    };
  }, []);

  const check = watchlist?.lastCheck;
  const status = error ? "Scheduled status unavailable" : check ? statusCopy[check.status] : watchlist ? "Awaiting first check" : "Loading watchlist";
  return (
    <section className="earth-watchlist" id="parcel-watchlist" aria-labelledby="earth-watchlist-title">
      <header className="earth-watch-heading">
        <div>
          <span className="earth-watch-location"><Radar size={16} aria-hidden="true" /> Scheduled monitoring</span>
          <h2 id="earth-watchlist-title">Karnapur parcel watchlist</h2>
          <p>Checks every six hours for usable satellite images. Each new scene appears once with its same-season comparison.</p>
        </div>
        <span className="earth-watch-status" data-status={error ? "error" : check?.status} role="status">{status}</span>
      </header>

      {check && <dl className="earth-watch-schedule">
        <div><Clock3 size={16} aria-hidden="true" /><dt>Last scheduled check</dt><dd>{localTime.format(new Date(check.checkedAt))} IST</dd></div>
        <div><Clock3 size={16} aria-hidden="true" /><dt>Next scheduled check</dt><dd>{localTime.format(new Date(check.nextCheckAt))} IST</dd></div>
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
