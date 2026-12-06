"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import * as maplibre from "maplibre-gl";
import type { Feature, FeatureCollection } from "geojson";
import { ChartNoAxesCombined, ClipboardPlus, MapPinned, Satellite } from "lucide-react";
import { ALPHA_API, ALPHA_ATTRIBUTION, ALPHA_YEARS, BASELINE_YEAR, alphaComparison, type AlphaSelection, type AlphaSnapshot } from "@/lib/alphaearth";
import { DYNAMIC_WORLD_ATTRIBUTION, spatialClassDefinitions } from "@/lib/spatial";
import "./alpha-comparison.css";

const colors = ["#80eddb", "#d9c6fc", "#ffca83", "#8db8ff"];
const score = (value: number | null | undefined) => value == null ? "Unavailable" : value.toFixed(3);
const name = (id: string) => id === "karnapur" ? "Karnapur · Patch 2" : `Reference ${id.slice(-2)}`;

function ComparisonMap({ snapshot, year, area, chooseArea, site, chooseSite }: {
  snapshot: AlphaSnapshot; year: number; area?: string; chooseArea: (id?: string) => void;
  site: string; chooseSite: (id: string) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<maplibre.Map | null>(null);
  const callbacks = useRef({ chooseArea, chooseSite });
  const [ready, setReady] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [visible, setVisible] = useState(false);
  const maxDistance = Math.max(.01, Math.ceil(100 * Math.max(0, ...snapshot.cells.flatMap((cell) =>
    cell.values.map(({ distance }) => distance ?? 0)))) / 100);

  useEffect(() => { callbacks.current = { chooseArea, chooseSite }; }, [chooseArea, chooseSite]);

  useEffect(() => {
    const element = container.current;
    if (!element) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) { setVisible(true); observer.disconnect(); }
    }, { rootMargin: "200px" });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const element = container.current;
    if (!element || !visible) return;
    let instance: maplibre.Map;
    try {
      maplibre.setWorkerUrl("/maplibre-gl-worker.mjs");
      instance = new maplibre.Map({
        container: element, center: [85.15, 20.96], zoom: 10, scrollZoom: false, attributionControl: false,
        style: { version: 8, sources: { base: { type: "raster", tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"], tileSize: 256 } }, layers: [
          { id: "ground", type: "background", paint: { "background-color": "#1b3140" } },
          { id: "base", type: "raster", source: "base", paint: { "raster-saturation": -.8, "raster-brightness-max": .74 } },
        ] },
      });
    } catch {
      const frame = requestAnimationFrame(() => setUnavailable(true));
      return () => cancelAnimationFrame(frame);
    }
    map.current = instance;
    const resize = new ResizeObserver(() => instance.resize());
    resize.observe(element);
    instance.addControl(new maplibre.NavigationControl({ showCompass: false }));
    instance.on("load", () => {
      const empty: FeatureCollection = { type: "FeatureCollection", features: [] };
      instance.addSource("sites", { type: "geojson", data: empty });
      instance.addSource("cells", { type: "geojson", data: empty });
      instance.addLayer({ id: "site-fills", type: "fill", source: "sites", paint: { "fill-color": ["get", "color"], "fill-opacity": .26 } });
      instance.addLayer({ id: "grid-cells", type: "fill", source: "cells", paint: {
        "fill-color": ["interpolate", ["linear"], ["get", "distance"], 0, "#31597b", maxDistance * .3, "#4b9c9d", maxDistance * .65, "#e0b366", maxDistance, "#de739c"],
        "fill-opacity": .85,
      } });
      instance.addLayer({ id: "cell-lines", type: "line", source: "cells", paint: {
        "line-color": ["case", ["get", "selected"], "#fff", "#17283b"],
        "line-width": ["case", ["get", "selected"], 3, .65],
      } });
      instance.addLayer({ id: "site-lines", type: "line", source: "sites", paint: { "line-color": ["get", "color"], "line-width": ["case", ["get", "selected"], 4, 2] } });
      instance.on("click", (event) => {
        const cell = instance.queryRenderedFeatures(event.point, { layers: ["grid-cells"] })[0]?.properties?.id;
        if (cell) { callbacks.current.chooseSite("karnapur"); callbacks.current.chooseArea(String(cell)); return; }
        const selected = instance.queryRenderedFeatures(event.point, { layers: ["site-fills"] })[0]?.properties?.id;
        if (selected) callbacks.current.chooseSite(String(selected));
      });
      setReady(true);
    });
    return () => { resize.disconnect(); instance.remove(); map.current = null; };
  }, [visible, maxDistance]);

  useEffect(() => {
    if (!ready || !map.current) return;
    const bounds = new maplibre.LngLatBounds();
    for (const entry of snapshot.sites.filter(({ id }) => id === "karnapur" || snapshot.peers.includes(id))) {
      const positions = entry.geometry.type === "Polygon" ? entry.geometry.coordinates.flat() : entry.geometry.coordinates.flat(2);
      for (const [lng, lat] of positions) bounds.extend([lng, lat]);
    }
    if (!bounds.isEmpty()) map.current.fitBounds(bounds, { padding: 35, maxZoom: 15, duration: 0 });
  }, [ready, snapshot]);

  useEffect(() => {
    if (!ready || !map.current) return;
    const sites: Feature[] = ["karnapur", ...snapshot.peers].flatMap((id, index) => {
      const match = snapshot.sites.find((entry) => entry.id === id);
      return match ? [{ type: "Feature", geometry: match.geometry, properties: { id, color: colors[index], selected: id === site } }] : [];
    });
    const cells: Feature[] = snapshot.cells.flatMap((cell) => {
      const value = cell.values.find((entry) => entry.year === year);
      return value?.distance == null ? [] : [{ type: "Feature", geometry: cell.geometry, properties: { id: cell.id, distance: value.distance, selected: area === cell.id } }];
    });
    map.current.getSource<maplibre.GeoJSONSource>("sites")?.setData({ type: "FeatureCollection", features: sites });
    map.current.getSource<maplibre.GeoJSONSource>("cells")?.setData({ type: "FeatureCollection", features: cells });
  }, [ready, snapshot, year, area, site]);

  function fit(parcelOnly: boolean) {
    const focus = new maplibre.LngLatBounds();
    for (const match of snapshot.sites.filter(({ id }) => parcelOnly ? id === "karnapur" : id === "karnapur" || snapshot.peers.includes(id))) {
      const positions = match.geometry.type === "Polygon" ? match.geometry.coordinates.flat() : match.geometry.coordinates.flat(2);
      for (const [lng, lat] of positions) focus.extend([lng, lat]);
    }
    if (!focus.isEmpty()) map.current?.fitBounds(focus, { padding: 35, maxZoom: 16, duration: 0 });
  }

  return <div>
    <div className="alpha-map">
      <div ref={container} className="alpha-map-canvas" aria-label="Karnapur and AlphaEarth reference areas map" />
      {unavailable && <p role="status">Interactive map unavailable. Use the site and area selectors below.</p>}
      {ready && <div className="alpha-map-controls">
        <button type="button" onClick={() => fit(false)}>All sites</button>
        <button type="button" onClick={() => fit(true)}>Zoom to Karnapur</button>
      </div>}
    </div>
      <div className="alpha-map-key"><span className="alpha-ramp" aria-hidden="true" /> Embedding distance per 60 m cell · 0 to {maxDistance.toFixed(2)} <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a></div>
  </div>;
}

function HistoryChart({ snapshot, year }: { snapshot: AlphaSnapshot; year: number }) {
  const lines = ["karnapur", ...snapshot.peers].map((id) => snapshot.sites.find((site) => site.id === id)!);
  const max = Math.max(.05, ...lines.flatMap((line) => line.years.map((item) => item.distance ?? 0)));
  const x = (index: number) => 45 + index * 100;
  const y = (value: number) => 114 - value / max * 89;
  const ranges = ALPHA_YEARS.map((point) => alphaComparison(snapshot, point)?.range);
  return <>
    <svg className="alpha-chart" viewBox="0 0 375 145" role="img" aria-label="Annual embedding distance chart, with values listed in the table below">
      <line x1={x(year - BASELINE_YEAR)} x2={x(year - BASELINE_YEAR)} y1="12" y2="116" stroke="#adc1d4" strokeDasharray="3 4" />
      {[0, max / 2, max].map((value) => <g key={value}>
        <line x1="43" x2="349" y1={y(value)} y2={y(value)} stroke="#8199ab55" />
        <text x="39" y={y(value) + 4} textAnchor="end">{value.toFixed(2)}</text>
      </g>)}
      {ALPHA_YEARS.map((item, i) => <text key={item} x={x(i)} y="134" textAnchor="middle">{item}</text>)}
      {ranges.map((range, index) => {
        const prev = ranges[index - 1];
        if (!range || !prev) return null;
        const polygon = [[x(index - 1), y(prev.min)], [x(index - 1), y(prev.max)], [x(index), y(range.max)], [x(index), y(range.min)]];
        return <polygon key={ALPHA_YEARS[index]} points={polygon.map((point) => point.join(",")).join(" ")} fill="#afc5ee36" />;
      })}
      {lines.map((line, lineIndex) => <g key={line.id} stroke={colors[lineIndex]} fill={colors[lineIndex]}>
        {line.years.map((point, i) => {
          const previous = line.years[i - 1]?.distance;
          if (point.distance === null) return null;
          return <g key={point.year}>
            {previous != null && <line x1={x(i - 1)} y1={y(previous)} x2={x(i)} y2={y(point.distance)} strokeWidth={lineIndex === 0 ? 3.5 : 1.5} strokeDasharray={lineIndex ? "4 2" : undefined} />}
            <circle cx={x(i)} cy={y(point.distance)} r={lineIndex ? 2.5 : 4} />
          </g>;
        })}
      </g>)}
    </svg>
    <table className="alpha-table">
      <caption>Annual distance from each site’s 2021 baseline</caption>
      <thead><tr><th scope="col">Site</th>{ALPHA_YEARS.map((item) => <th scope="col" key={item}>{item}</th>)}</tr></thead>
      <tbody>{lines.map((line, index) => <tr key={line.id}><th scope="row"><i style={{ background: colors[index] }} />{name(line.id)}</th>
        {line.years.map((entry) => <td key={entry.year}>{entry.distance === null ? "—" : score(entry.distance)}</td>)}</tr>)}</tbody>
    </table>
  </>;
}

export function AlphaComparisonPanel({ snapshot, error, year, area, onYear, onArea, onAttach, attachmentMessage }: {
  snapshot?: AlphaSnapshot; error: string; year: number; area?: string; onYear: (year: number) => void;
  onArea: (area?: string) => void; onAttach?: (selection: AlphaSelection) => void; attachmentMessage: string;
}) {
  const [site, setSite] = useState("karnapur");
  const currentSite = snapshot?.sites.find((entry) => entry.id === site) ?? snapshot?.sites[0];
  const imagery = currentSite?.years.find((entry) => entry.year === year);
  const baseline = currentSite?.years.find((entry) => entry.year === BASELINE_YEAR);
  const current = snapshot && alphaComparison(snapshot, year, area);
  const cells = snapshot?.cells.flatMap((cell) => {
    const value = cell.values.find((entry) => entry.year === year);
    return value?.distance == null ? [] : [{ id: cell.id, distance: value.distance }];
  }).sort((first, second) => second.distance - first.distance);
  return <section className="alpha-panel" id="alphaearth-comparison" aria-labelledby="alpha-title">
    <header className="alpha-heading">
      <div><span><Satellite size={16} /> AlphaEarth research pilot</span>
        <h2 id="alpha-title">Compare with similar sites</h2>
        <p>Karnapur Protected Forest · Patch 2 · Talcher, Odisha</p>
      </div>
      <a href="#earth-map-panel">Recent satellite evidence</a>
    </header>
    {!snapshot ? <p className="alpha-load" role="status">{error || "Loading the published annual comparison…"}</p> : <>
      <div className="alpha-selector">
        <div className="alpha-years" aria-label="Comparison year">
          {ALPHA_YEARS.map((item) => <button key={item} type="button" aria-pressed={year === item}
            onClick={() => onYear(item)}>{item}{item === BASELINE_YEAR ? " baseline" : ""}</button>)}
        </div>
        <p>{year === BASELINE_YEAR ? "2021 · Reference year" : `2021 → ${year} · Calendar-year comparison`}</p>
      </div>
      <div className="alpha-main">
        <div className="alpha-spatial">
          <ComparisonMap snapshot={snapshot} year={year} area={area} chooseArea={onArea} site={site} chooseSite={setSite} />
          <div className="alpha-pickers">
            <label>Inspect site<select value={currentSite?.id} onChange={(event) => { setSite(event.target.value); onArea(undefined); }}>
              {["karnapur", ...snapshot.peers].map((id) => <option key={id} value={id}>{name(id)}</option>)}
            </select></label>
            <label>Area in Karnapur<select value={area ?? ""} onChange={(event) => { setSite("karnapur"); onArea(event.target.value || undefined); }}>
              <option value="">Whole parcel</option>
              {cells?.map((cell) => <option value={cell.id} key={cell.id}>{cell.id} · {score(cell.distance)}</option>)}
            </select></label>
          </div>
          {current?.area && <p className="alpha-area-note"><MapPinned size={16} /> <strong>{current.area.id}</strong> · {score(current.area.distance)} embedding distance · {current.area.coverage.toFixed(1)}% valid area</p>}
        </div>
        <div className="alpha-history">
          <h3><ChartNoAxesCombined size={19} /> Annual change</h3>
          <p>Karnapur · {score(current?.parcelDistance)} · {current?.parcelCoverage.toFixed(1)}% paired coverage</p>
          {current?.range
            ? <p>Reference range in {year} · {score(current.range.min)}–{score(current.range.max)}</p>
            : <p className="alpha-callout">Insufficient comparable sites for {year}.</p>}
          <HistoryChart snapshot={snapshot} year={year} />
          <p className="alpha-muted">Greater distance means a larger difference in the annual satellite representation. Areas shown are candidates for field verification.</p>
          {onAttach && <button className="alpha-attach" type="button" disabled={!current || current.parcelDistance === null}
            onClick={() => onAttach({ snapshotId: snapshot.id, year, areaId: area })}><ClipboardPlus size={17} /> Attach to inspection</button>}
          {attachmentMessage && <p role="status">{attachmentMessage} <a href="#voice-review">Open field inspection</a></p>}
        </div>
      </div>
      <div className="alpha-evidence">
        <div>
          <h3>Sentinel-2 imagery · {name(currentSite?.id ?? "karnapur")}</h3>
          <div className="alpha-images">
            {(year === BASELINE_YEAR ? [baseline] : [baseline, imagery]).map((entry, index) => <figure key={entry?.year ?? index}>
              <figcaption>{entry?.year ?? year} · Calendar-year true-colour composite</figcaption>
              {entry?.imagery ? <Image unoptimized width={480} height={480} loading="lazy"
                src={`${ALPHA_API}?snapshot=${snapshot.id}&image=${entry.imagery}`} alt={`Sentinel-2 true-colour composite of ${name(currentSite?.id ?? "karnapur")} in ${entry.year}`} />
                : <p>No usable image is available for this year.</p>}
              {!!entry?.imageryScenes.length && <details><summary>{entry.imageryScenes.length} source scenes</summary>
                <ul>{entry.imageryScenes.map((scene) => <li key={scene}>{scene}</li>)}</ul></details>}
            </figure>)}
          </div>
        </div>
        <div>
          <h3>Land cover and reference sites</h3>
          {imagery?.cover ? <dl className="alpha-cover">
            {imagery.cover.map((value, i) => ({ value, ...spatialClassDefinitions[i] })).sort((a, b) => b.value - a.value).slice(0, 4).map(({ id, label, value, color }) =>
              <div key={id}><dt><i style={{ background: color }} />{label}</dt><dd>{value.toFixed(1)}%</dd></div>)}
          </dl> : <p>Insufficient Dynamic World coverage for {year}.</p>}
          <p className="alpha-muted">Mean Dynamic World class probability across observed land · {imagery?.landCoverCoverage.toFixed(1) ?? "—"}% valid coverage</p>
          <ul className="alpha-peer-list">
            {snapshot.peers.map((id) => {
              const peer = snapshot.sites.find((entry) => entry.id === id)!;
              return <li key={id}><button type="button" aria-pressed={site === id} onClick={() => { setSite(id); onArea(undefined); }}>{name(id)}</button>
                <span>{peer.baseline.elevation.toFixed(0)} m · {peer.baseline.slope.toFixed(1)}° · {peer.baseline.woody.toFixed(1)}% woody cover</span>
                <span>2021 coverage · {peer.baseline.alphaCoverage.toFixed(0)}% AlphaEarth · {peer.baseline.landCoverCoverage.toFixed(0)}% land cover</span></li>;
            })}
          </ul>
        </div>
      </div>
      <footer className="alpha-foot">
        <p>{ALPHA_ATTRIBUTION} {DYNAMIC_WORLD_ATTRIBUTION}</p>
        <p>{snapshot.method} · {snapshot.eligibleCount} of {snapshot.candidateCount} eligible references · Snapshot <code>{snapshot.id.slice(0, 12)}</code></p>
      </footer>
    </>}
  </section>;
}
