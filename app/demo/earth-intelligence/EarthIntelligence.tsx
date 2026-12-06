"use client";

import { useEffect, useRef, useState } from "react";
import * as maplibre from "maplibre-gl";
import { ClipboardPenLine, ExternalLink, Layers3, MapPin, Maximize, RefreshCw, Satellite } from "lucide-react";
import { DYNAMIC_WORLD_ATTRIBUTION } from "@/lib/spatial";
import { buildEarthInspectionDraft, EARTH_DRAFT_STORAGE, EARTH_METHOD, earthParcel, earthResultSchema, type EarthResult } from "@/lib/earth-intelligence";
import type { fieldSatelliteSchema } from "@/lib/field-inspection";
import type { z } from "zod";
import { VoiceReview, type WorkspaceVoiceAction } from "../VoiceReview";
import { WorkspaceMasthead } from "../../WorkspaceMasthead";
import { ParcelWatchlist } from "./ParcelWatchlist";
import { ALPHA_API, alphaComparison, alphaSnapshotSchema, alphaYearSchema, type AlphaSelection, type AlphaSnapshot } from "@/lib/alphaearth";
import { AlphaComparisonPanel } from "./AlphaComparison";

type View = "latest" | "baseline" | "change";
const viewLabels: Record<View, string> = { latest: "Latest image", baseline: "Baseline image", change: "Measured change" };
const positions = earthParcel.geometry.type === "MultiPolygon" ? earthParcel.geometry.coordinates.flat(2) : earthParcel.geometry.coordinates.flat();
const bounds: maplibre.LngLatBoundsLike = [
  [Math.min(...positions.map(([lon]) => lon)), Math.min(...positions.map(([, lat]) => lat))],
  [Math.max(...positions.map(([lon]) => lon)), Math.max(...positions.map(([, lat]) => lat))],
];
const parcelFrame = { padding: { top: 56, bottom: 42, left: 29, right: 48 }, maxZoom: 16, duration: 0 };
const scenePaint = { "raster-brightness-min": 0.04, "raster-contrast": 0.16, "raster-saturation": 0.13, "raster-fade-duration": 0 };
const changePaint = { "raster-resampling": "nearest", "raster-fade-duration": 0 } as const;

function EarthMap({ result, view, onRefresh, refreshing }: { result: EarthResult | null; view: View; onRefresh: () => void; refreshing: boolean }) {
  const container = useRef<HTMLDivElement>(null);
  const instance = useRef<maplibre.Map | null>(null);
  const [ready, setReady] = useState(false);
  const [mapWarning, setMapWarning] = useState("");
  const [expiredAt, setExpiredAt] = useState<string | null>(null);
  const expired = Boolean(result?.tileExpiresAt && expiredAt === result.tileExpiresAt);

  useEffect(() => {
    const mapElement = container.current;
    if (!mapElement) return;
    maplibre.setWorkerUrl("/maplibre-gl-worker.mjs");
    let map: maplibre.Map;
    try {
      map = new maplibre.Map({
        container: mapElement,
        bounds,
        attributionControl: false,
        fitBoundsOptions: parcelFrame,
        style: {
          version: 8,
          sources: {
            basemap: { type: "raster", tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"], tileSize: 256, maxzoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' },
          },
          layers: [
            { id: "background", type: "background", paint: { "background-color": "#192b32" } },
            { id: "basemap", type: "raster", source: "basemap", paint: {
              "raster-saturation": -0.82, "raster-brightness-max": 0.58, "raster-brightness-min": 0.18,
            } },
          ],
        },
        scrollZoom: false,
      });
    } catch {
      const frame = requestAnimationFrame(() => setMapWarning("The interactive map is unavailable on this device."));
      return () => cancelAnimationFrame(frame);
    }
    instance.current = map;
    const resize = new ResizeObserver(() => map.resize());
    resize.observe(mapElement);
    map.addControl(new maplibre.NavigationControl({ showCompass: false }), "top-right");
    map.addControl(new maplibre.ScaleControl({ unit: "metric" }), "bottom-left");
    map.on("load", () => {
      map.addSource("official-parcel", { type: "geojson", data: { type: "Feature", properties: {}, geometry: earthParcel.geometry } });
      map.addLayer({ id: "parcel-halo", type: "line", source: "official-parcel", paint: { "line-color": "#0b1a24", "line-width": 5 } });
      map.addLayer({ id: "parcel-outline", type: "line", source: "official-parcel", paint: { "line-color": "#a0fff0", "line-width": 2.5 } });
      setReady(true);
    });
    map.on("error", (event) => {
      if ("sourceId" in event && (event.sourceId === "scene" || event.sourceId === "change")) setMapWarning("An Earth Engine map layer could not load. Refresh to renew the imagery.");
    });
    const timeout = window.setTimeout(() => {
      if (!map.isStyleLoaded()) setMapWarning("The basemap is taking longer than expected.");
    }, 12000);
    return () => { window.clearTimeout(timeout); resize.disconnect(); map.remove(); instance.current = null; };
  }, []);

  useEffect(() => {
    const expiresAt = result?.tileExpiresAt;
    if (!expiresAt) return;
    const timer = window.setTimeout(() => setExpiredAt(expiresAt), Math.max(0, Date.parse(expiresAt) - Date.now()));
    return () => window.clearTimeout(timer);
  }, [result?.tileExpiresAt]);

  useEffect(() => {
    const map = instance.current;
    if (!map || !ready) return;
    const expiresAt = result?.tileExpiresAt ? Date.parse(result.tileExpiresAt) : 0;
    const tiles = expiresAt > Date.now() ? result?.tiles : null;
    const scene = view === "baseline" ? tiles?.baseline : tiles?.latest;
    for (const [name, url] of [["scene", scene], ["change", view === "change" ? tiles?.change : null]] as const) {
      const source = map.getSource<maplibre.RasterTileSource>(name);
      if (source && url) {
        if (source.tiles?.[0] !== url) source.setTiles([url]);
      } else if (source) {
        map.removeLayer(name);
        map.removeSource(name);
      } else if (url) {
        map.addSource(name, { type: "raster", tiles: [url], tileSize: 256, maxzoom: 18, attribution: DYNAMIC_WORLD_ATTRIBUTION });
        map.addLayer(
          { id: name, type: "raster", source: name, paint: name === "change" ? changePaint : scenePaint },
          name === "scene" && map.getLayer("change") ? "change" : "parcel-halo",
        );
      }
    }
  }, [ready, result, view, expired]);

  return <>
    <div className="earth-map">
      <div ref={container} className="earth-map-canvas" aria-label="Karnapur parcel and satellite evidence map" />
      <span className="earth-map-tag"><MapPin size={15} /> Official parcel outline</span>
      {ready && <button className="earth-map-fit" type="button" onClick={() => instance.current?.fitBounds(bounds, parcelFrame)}>
        <Maximize size={15} aria-hidden="true" /> Fit parcel
      </button>}
    </div>
    {(mapWarning || expired) && <div className="earth-map-warning">
      <span role="status">{expired ? "Map layers expired." : mapWarning}</span>
      {expired && <button type="button" onClick={onRefresh} disabled={refreshing}>{refreshing ? "Refreshing…" : "Refresh map layers"}</button>}
    </div>}
    {view === "change" && result?.tiles?.change && !expired && (
      <div className="earth-map-legend" aria-label="Change map legend">
        <span><i className="earth-woody" /> Woody-cover decline</span>
        <span><i className="earth-bare" /> New bare ground</span>
        <span><i className="earth-overlap" /> Both signals</span>
      </div>
    )}
    <p className="earth-map-credits">
      <a href="https://maplibre.org/">MapLibre</a> · © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>
      {result?.tiles && ` · ${DYNAMIC_WORLD_ATTRIBUTION}`}
    </p>
  </>;
}

const day = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "UTC" });
const checkTime = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });

export function EarthIntelligence({ voiceGateway, voiceRequiresTicket, fieldInspection, alphaPilot, alphaSelection }: {
  voiceGateway?: string; voiceRequiresTicket: boolean; fieldInspection: boolean;
  alphaPilot: boolean; alphaSelection?: AlphaSelection;
}) {
  const [result, setResult] = useState<EarthResult | null>(null);
  const [published, setPublished] = useState<z.infer<typeof fieldSatelliteSchema> | null>(null);
  const hasRefreshed = useRef(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [loadingEvidence, setLoadingEvidence] = useState(fieldInspection);
  const [view, setView] = useState<View>("latest");
  const [draft, setDraft] = useState<ReturnType<typeof buildEarthInspectionDraft> | null>(null);
  const working = useRef(false);
  const mapPanel = useRef<HTMLElement>(null);
  const [attachmentRequest, setAttachmentRequest] = useState<AlphaSelection>();
  const [attachmentMessage, setAttachmentMessage] = useState("");
  const [alphaSnapshot, setAlphaSnapshot] = useState<AlphaSnapshot>();
  const [alphaError, setAlphaError] = useState("");
  const [alphaYear, setAlphaYear] = useState(alphaSelection?.year ?? 2024);
  const [alphaArea, setAlphaArea] = useState(alphaSelection?.areaId);
  const alphaVisible = alphaPilot || Boolean(alphaSelection);
  const snapshotId = alphaSelection?.snapshotId;

  useEffect(() => {
    if (!alphaVisible) return;
    const controller = new AbortController();
    const url = snapshotId ? `${ALPHA_API}?snapshot=${snapshotId}` : ALPHA_API;
    void (async () => {
      try {
        const response = await fetch(url, { signal: controller.signal });
        if (!response.ok) throw new Error("The published comparison is unavailable.");
        const next = alphaSnapshotSchema.parse(await response.json());
        if (!controller.signal.aborted) setAlphaSnapshot(next);
      } catch {
        if (!controller.signal.aborted) setAlphaError("The published comparison is unavailable.");
      }
    })();
    return () => controller.abort();
  }, [alphaVisible, snapshotId]);

  useEffect(() => {
    if (!fieldInspection) return;
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch("/api/field-inspection", { signal: controller.signal });
        if (!response.ok) return;
        const evidence = await response.json();
        if (controller.signal.aborted || hasRefreshed.current) return;
        setPublished(evidence.satellite);
        const cached = earthResultSchema.safeParse(evidence.comparison);
        if (cached.success) {
          setResult(cached.data);
          if (cached.data.status === "measured" && Date.parse(cached.data.tileExpiresAt ?? "") > Date.now()) setView("change");
        }
      } catch {
        // The officer can still request a live refresh.
      } finally {
        if (!controller.signal.aborted) setLoadingEvidence(false);
      }
    })();
    return () => controller.abort();
  }, [fieldInspection]);

  async function refresh() {
    if (working.current) return { error: "An Earth Engine refresh is already running." };
    working.current = true;
    setBusy(true);
    setNotice("");
    try {
      const response = await fetch("/api/earth-intelligence", { method: "POST" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "The refresh could not complete.");
      const next = earthResultSchema.parse(body);
      hasRefreshed.current = true;
      if (next.latest) setPublished(next);
      const previousDate = result?.latest?.date ?? published?.latest?.date;
      if (fieldInspection && !next.latest && previousDate) {
        const message = "Earth Engine found no new usable scene. The last usable image is dated " + previousDate.slice(0, 10) + ".";
        setNotice(message);
        return { message, checkedAt: next.checkedAt, lastUsableDate: previousDate };
      }
      setResult(next);
      setDraft(null);
      setView(next.status === "measured" ? "change" : "latest");
      if (fieldInspection && next.latest && previousDate && next.latest.date <= previousDate) {
        const message = "No newer usable image. The latest usable acquisition is " + next.latest.date.slice(0, 10) + ".";
        setNotice(message);
        return { ...summarize(next), message };
      }
      return { message: next.status === "measured" ? "Earth Engine refresh completed. The change map is open." : "Earth Engine checked the parcel. Coverage is insufficient for a measured change.", ...summarize(next) };
    } catch (error) {
      const message = error instanceof Error ? error.message : "The refresh could not complete.";
      setNotice(message);
      return { error: message };
    } finally {
      working.current = false;
      setBusy(false);
    }
  }

  function prepareDraft(focus: "both" | "woody" | "bare" = "both") {
    if (!result || working.current) return { error: "Wait for the Earth Engine refresh before drafting an inspection." };
    try {
      const next = buildEarthInspectionDraft(result, focus);
      sessionStorage.setItem(EARTH_DRAFT_STORAGE, JSON.stringify(next));
      setDraft(next);
      return { message: "Inspection draft prepared. Open the workflow draft to review and edit it.", evidenceId: next.evidenceId };
    } catch {
      return { error: "This browser could not save the workflow draft." };
    }
  }

  const act: WorkspaceVoiceAction = (name, args) => {
    switch (name) {
      case "get_earth_evidence":
        return result ? summarize(result) : { error: "Refresh this parcel to get live evidence." };
      case "refresh_earth_evidence": return refresh();
      case "show_earth_layer": {
        const layer = args.layer;
        if (layer !== "latest" && layer !== "baseline" && layer !== "change") return { error: "Choose the latest image, baseline, or change layer." };
        if (!result?.tiles?.[layer] || !result.tileExpiresAt || Date.parse(result.tileExpiresAt) <= Date.now()) return { error: "This layer is unavailable. Refresh and check the imagery coverage." };
        setView(layer);
        if (!fieldInspection) mapPanel.current?.scrollIntoView({ block: "nearest" });
        return { message: `${viewLabels[layer]} is open on the map.` };
      }
      case "draft_earth_inspection": return prepareDraft(args.focus === "woody" || args.focus === "bare" ? args.focus : "both");
      case "show_alphaearth_comparison": {
        if (!alphaSnapshot) return { error: "The published AlphaEarth comparison is unavailable." };
        const parsed = alphaYearSchema.safeParse(args.year ?? alphaYear);
        if (!parsed.success) return { error: "Choose a comparison year from 2021 through 2024." };
        const namedArea = typeof args.areaId === "string" ? args.areaId.trim() : "";
        const wholeParcel = /^(?:whole parcel|parcel|karnapur(?: protected forest)?(?:[ ·,]+patch 2)?|patch 2|कर्णपुर|पूरा क्षेत्र)$/iu.test(namedArea);
        const area = wholeParcel ? undefined : namedArea ? namedArea.toUpperCase().replace(/^AREA\s+/, "") : args.year === undefined ? alphaArea : undefined;
        const comparison = alphaComparison(alphaSnapshot, parsed.data, area);
        if (!comparison) return { error: "That area is unavailable for the selected year. Ask which year or area to open." };
        setAlphaYear(parsed.data);
        setAlphaArea(area);
        document.getElementById("alphaearth-comparison")?.scrollIntoView({ block: "start" });
        return {
          snapshotId: comparison.snapshotId, year: comparison.year, baseline: 2021,
          parcelDistance: comparison.parcelDistance, coverage: comparison.parcelCoverage,
          peers: comparison.peerValues, range: comparison.range, areaId: comparison.area?.id,
          areaDistance: comparison.area?.distance, researchPilot: true,
        };
      }
      default: return { error: "This action is unavailable here." };
    }
  };

  const bestBaseline = result?.baseline?.scenes.find((scene) => scene.observedPercent >= EARTH_METHOD.latestSceneMinCoverage);
  const latest = result?.latest ?? published?.latest;
  const evidenceDate = latest ? day.format(new Date(latest.date)) : undefined;
  const activeLayer = view === "baseline" && bestBaseline ? day.format(new Date(bestBaseline.date)) : evidenceDate;
  return (
    <div className="earth-workspace" data-method={EARTH_METHOD.version} data-field-inspection={fieldInspection}>
      <WorkspaceMasthead product="earth" title="Earth Intelligence" context={earthParcel.location}
        description={fieldInspection ? "Check satellite change at Karnapur and talk through an inspection with the evidence in view." : "Check the latest satellite observation, compare the same season, and draft a field inspection."}>
          <button type="button" onClick={() => void refresh()} disabled={busy}><RefreshCw size={17} className={busy ? "earth-spin" : undefined} />{busy ? "Checking Earth Engine…" : "Refresh live evidence"}</button>
          <a href="#earth-map-panel"><Layers3 size={16} /> Satellite map</a>
          {alphaVisible && <a href="#alphaearth-comparison">Compare with similar sites</a>}
          <a href="#parcel-watchlist">Parcel watchlist</a>
      </WorkspaceMasthead>

      {!fieldInspection && <VoiceReview gateway={voiceGateway} product="earth" onWorkspaceAction={act} requiresTicket={voiceRequiresTicket} />}
      <div className={fieldInspection ? "earth-field-workspace" : "earth-grid"}>
        {fieldInspection && <VoiceReview gateway={voiceGateway} product="earth" onWorkspaceAction={act} requiresTicket={voiceRequiresTicket} fieldInspection alphaAvailable={alphaVisible}
          attachmentRequest={attachmentRequest} onAttachmentFeedback={setAttachmentMessage} />}
        <div className="earth-evidence-column">
          <section className="earth-scene" id="earth-map-panel" ref={mapPanel} aria-labelledby="earth-map-title" aria-busy={busy}>
            <div className="earth-panel-heading">
              <div><span><Satellite size={15} /> Satellite evidence</span><h2 id="earth-map-title">{earthParcel.name}</h2><p>{earthParcel.location}</p></div>
              {fieldInspection && <a className="earth-return-voice" href="#voice-review">Back to field inspection</a>}
              <div className="earth-segment" aria-label="Map layers">
                {(Object.keys(viewLabels) as View[]).map((key) => <button type="button" key={key} aria-pressed={view === key} disabled={!result?.tiles?.[key]} onClick={() => setView(key)}>{viewLabels[key]}</button>)}
              </div>
            </div>
            <EarthMap key={result?.id ?? "boundary"} result={result} view={view} onRefresh={() => void refresh()} refreshing={busy} />
            <div className="earth-scenes-caption">
              <span>{activeLayer ? `${view === "baseline" ? "Baseline" : "Latest usable"} acquisition · ${activeLayer}` : loadingEvidence ? "Loading the latest published evidence…" : "Official boundary shown. Refresh to load satellite imagery."}</span>
              <a href={earthParcel.boundaryUrl} target="_blank" rel="noopener">Download source KML <ExternalLink size={13} /></a>
            </div>
            {fieldInspection && (
              <div className="earth-field-evidence">
                <div><Satellite size={17} /><span>Sentinel-2 · Dynamic World{published?.baseline ? ` · ${published.pairedCoverage.toFixed(1)}% joint coverage` : ""}</span></div>
                <a href="#earth-clearance">Clearance &amp; sources</a>
                {notice && <p role="status">{notice}</p>}
              </div>
            )}
          </section>

          <aside className="earth-inspector" aria-label="Evidence and inspection">
            <section className="earth-card" aria-labelledby="earth-observations">
              <h2 id="earth-observations">Observation and change</h2>
              {!fieldInspection && notice && <p className="earth-warning" role="alert">{notice}</p>}
              <p className={result?.status !== "measured" && result ? "earth-warning" : "earth-observation-status"} role="status">
                {busy ? "Checking recent scenes and the previous year’s matching window." : result ? (
                  result.status === "measured" ? "Same-season comparison ready." :
                  result.status === "no_recent_observation" ? "No recent scene met the minimum usable coverage." :
                  "Neither change signal met the minimum assessable coverage."
                ) : "Refresh to check the latest eligible scene."}
              </p>
              {result && <>
                <dl className="earth-observations">
                  <div><dt>Last checked</dt><dd>{checkTime.format(new Date(result.checkedAt))} IST</dd></div>
                  <div><dt>Latest usable acquisition</dt><dd>{result.latest ? day.format(new Date(result.latest.date)) : "Unavailable"}</dd></div>
                  <div><dt>Latest scene coverage</dt><dd>{result.latest ? `${result.latest.observedPercent.toFixed(1)}%` : "Unavailable"}</dd></div>
                  <div><dt>Joint usable coverage</dt><dd>{result.baseline ? `${result.pairedCoverage.toFixed(1)}%` : "Unavailable"}</dd></div>
                </dl>
                {result.baseline && <div className="earth-signals">
                  <div><i className="earth-woody" /><div><span>Possible woody-cover decline</span><strong>{result.woodyCoverLossHa === null ? "Uncertain" : `${result.woodyCoverLossHa.toFixed(2)} ha`}</strong><span>{result.woodyAssessablePercent.toFixed(0)}% assessable</span></div></div>
                  <div><i className="earth-bare" /><div><span>Possible new bare ground</span><strong>{result.newBareGroundHa === null ? "Uncertain" : `${result.newBareGroundHa.toFixed(2)} ha`}</strong><span>{result.bareAssessablePercent.toFixed(0)}% assessable</span></div></div>
                </div>}
                <details className="earth-provenance">
                  <summary>Source scenes and method</summary>
                  <p>Method {result.methodVersion}. Source KML fingerprint <code>{earthParcel.sourceFileSha256}</code>.</p>
                  <p>{EARTH_METHOD.windowDays}-day matching windows with at least {EARTH_METHOD.minObservations} valid observations per pixel in each period. Median signal probability at or above {EARTH_METHOD.confidence} means present, and at or below {(1 - EARTH_METHOD.confidence).toFixed(2)} means absent. Trees and scrub are grouped as woody cover. Each signal needs {EARTH_METHOD.minCommonCoverage}% assessable coverage. Signal areas can overlap.</p>
                  {([["Recent", result.recent], ["Baseline", result.baseline]] as const).map(([label, period]) => period && (
                    <div key={String(label)}>
                      <strong>{String(label)} · {period.start} to {period.endExclusive} (exclusive)</strong>
                      <ul>{period.scenes.map((scene) => <li key={scene.id}>{scene.id} · {scene.observedPercent.toFixed(0)}% observed</li>)}</ul>
                    </div>
                  ))}
                  <a href="https://developers.google.com/earth-engine/datasets/catalog/GOOGLE_DYNAMICWORLD_V1" target="_blank" rel="noopener">Dynamic World source <ExternalLink size={13} /></a>
                </details>
              </>}
            </section>
            <section className="earth-card earth-clearance-card" id="earth-clearance">
              <h2>Clearance and boundary</h2>
              <p className="earth-clause">{earthParcel.clause}</p>
              <p>{earthParcel.duty}</p>
              <p>PARIVESH records {earthParcel.recordAreaHa.toFixed(2)} ha for Patch 2, Khata 498/2. The map uses its filed GPS geometry.</p>
              <div className="earth-source-links">
                <a href={earthParcel.approvalUrl} target="_blank" rel="noopener">Open final clearance <ExternalLink size={13} /></a>
                <a href={earthParcel.sourceUrl} target="_blank" rel="noopener">Open PARIVESH parcel record <ExternalLink size={13} /></a>
              </div>
            </section>
            {!fieldInspection && <section className="earth-card">
              <h2>Field inspection</h2>
              <p>Use the highlighted areas to guide a field check. Satellite signals alone cannot establish whether a clearance condition has been met.</p>
              {draft ? <a className="earth-primary" href="/demo/workflows?draft=earth#workflow-editor"><ClipboardPenLine size={17} /> Open workflow draft</a> :
                <button className="earth-draft-button" type="button" disabled={!result || busy} onClick={() => {
                  const outcome = prepareDraft();
                  if ("error" in outcome && outcome.error) setNotice(outcome.error);
                }}><ClipboardPenLine size={17} /> Prepare inspection draft</button>}
            </section>}
          </aside>
        </div>
      </div>
      {alphaVisible && <AlphaComparisonPanel snapshot={alphaSnapshot} error={alphaError} year={alphaYear} area={alphaArea}
        onYear={(year) => { setAlphaYear(year); setAlphaArea(undefined); setAttachmentMessage(""); }} onArea={setAlphaArea}
        attachmentMessage={attachmentMessage} onAttach={fieldInspection && alphaPilot ? setAttachmentRequest : undefined} />}
      <ParcelWatchlist />
    </div>
  );
}

function summarize(result: EarthResult) {
  return {
    evidenceId: result.id, methodVersion: result.methodVersion, status: result.status, checkedAt: result.checkedAt, latest: result.latest,
    baseline: result.baseline && { start: result.baseline.start, endExclusive: result.baseline.endExclusive, sceneCount: result.baseline.scenes.length },
    pairedCoverage: result.pairedCoverage, woodyCoverLossHa: result.woodyCoverLossHa, newBareGroundHa: result.newBareGroundHa,
    woodyAssessablePercent: result.woodyAssessablePercent, bareAssessablePercent: result.bareAssessablePercent,
    condition: earthParcel.clause, duty: earthParcel.duty, parcel: earthParcel.name, approvalUrl: earthParcel.approvalUrl,
  };
}
