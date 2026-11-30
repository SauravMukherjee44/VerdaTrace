"use client";

import { useEffect, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";

const sandurLocation: [number, number] = [76.55, 15.08];
const streetMap = "https://www.openstreetmap.org/?mlat=15.08&mlon=76.55#map=10/15.08/76.55";

export function CaseMap() {
  const mapContainer = useRef<HTMLDivElement | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "unavailable">("loading");

  useEffect(() => {
    if (!mapContainer.current) return;

    // Vinext's default emitted worker asset path is not stable on Sites.
    // Serve MapLibre's version-matched module worker from the public bundle.
    maplibregl.setWorkerUrl("/maplibre-gl-worker.mjs");

    let map: maplibregl.Map;
    try {
      map = new maplibregl.Map({
        container: mapContainer.current,
        center: sandurLocation,
        zoom: 8.7,
        scrollZoom: false,
        attributionControl: false,
        style: "https://tiles.openfreemap.org/styles/positron",
      });
    } catch {
      const fallback = window.setTimeout(() => setStatus("unavailable"), 0);
      return () => window.clearTimeout(fallback);
    }

    const timeout = window.setTimeout(() => setStatus("unavailable"), 12000);
    map.on("sourcedata", (event) => {
      if (event.sourceId === "openmaptiles" && event.tile?.state === "loaded") {
        window.clearTimeout(timeout);
        setStatus("ready");
      }
    });

    map.addControl(
      new maplibregl.NavigationControl({ showCompass: false }),
      "top-right",
    );
    map.addControl(
      new maplibregl.AttributionControl({ compact: true }),
      "bottom-right",
    );

    const marker = document.createElement("div");
    marker.className = "case-map-marker";
    marker.setAttribute("aria-label", "Approximate Sandur project location");
    new maplibregl.Marker({ element: marker })
      .setLngLat(sandurLocation)
      .setPopup(
        new maplibregl.Popup({ offset: 18 }).setHTML(
          "<strong>Sandur, Ballari district</strong><br/><span>Approximate documented location — not a parcel boundary.</span>",
        ),
      )
      .addTo(map);

    return () => {
      window.clearTimeout(timeout);
      map.remove();
    };
  }, []);

  return (
    <div className="case-map-section">
      <div className="map-shell">
        <div ref={mapContainer} className="case-map" aria-label="Project location map" inert={status !== "ready"} />
        {status === "ready" ? (
          <div className="map-disclaimer">
            <span className="map-dot" />
            Approximate location only
          </div>
        ) : (
          <div className="case-map-status" role="status">
            <strong>Sandur, Ballari district</strong>
            <span>{status === "loading" ? "Loading basemap…" : "Interactive basemap unavailable."}</span>
          </div>
        )}
      </div>
      <div className="geometry-gap">
        <strong>Parcel geometry missing</strong>
        <span>The amended 9.54 ha boundary is missing from the review set.</span>
      </div>
      <a className="case-map-external" href={streetMap} target="_blank" rel="noopener">
        View approximate location on OpenStreetMap <span className="sr-only">(opens in a new tab)</span>
      </a>
    </div>
  );
}
