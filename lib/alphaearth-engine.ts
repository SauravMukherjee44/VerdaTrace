/* eslint-disable @typescript-eslint/no-explicit-any -- the Earth Engine SDK has no TypeScript surface */
import { createHash } from "node:crypto";
import earthEngine from "@google/earthengine";
import { ensureEarthEngine, evaluateEarthEngine, earthEngineAuthorizationHeader, earthEngineRuntimeEnv } from "./earth-engine";
import { earthParcel } from "./earth-intelligence";
import { spatialClassDefinitions, spatialGeometrySchema } from "./spatial";
import { ALPHA_COLLECTION, ALPHA_COVERAGE, ALPHA_METHOD, ALPHA_YEARS, BASELINE_YEAR, alphaPeriod, alphaSnapshotSchema, type AlphaBaseline, type AlphaSite, type AlphaSnapshot } from "./alphaearth";

const EPSG = "EPSG:32645";
const bands = Array.from({ length: 64 }, (_, index) => `A${String(index).padStart(2, "0")}`);
const coverBands = spatialClassDefinitions.map(({ id }) => id);
const sceneBands = ["B4", "B3", "B2"];
const distanceBand = "distance";
const ee = earthEngine;
type Geometry = AlphaSite["geometry"];
type Offset = { x: number; y: number; distance: number };
type Feature = { id: string; geometry: Geometry; properties: Record<string, unknown> };

export const hashAlpha = (bytes: string | Buffer) => createHash("sha256").update(bytes).digest("hex");
const compute = <T>(object: any) => evaluateEarthEngine<T>(object, "verdatrace-alphaearth");

export function alphaOffsets() {
  const sectors: Offset[][] = Array.from({ length: 8 }, () => []);
  for (let x = -32_000; x <= 32_000; x += 4_000) {
    for (let y = -32_000; y <= 32_000; y += 4_000) {
      const distance = Math.hypot(x, y);
      if (distance === 0 || distance > 35_000) continue;
      const sector = Math.floor(((Math.atan2(x, y) + 2 * Math.PI + Math.PI / 8) % (2 * Math.PI)) / (Math.PI / 4));
      sectors[sector].push({ x, y, distance });
    }
  }
  return sectors.flatMap((sector) => sector.sort((a, b) => a.distance - b.distance || a.x - b.x || a.y - b.y).slice(0, 6));
}

function mapCoords(geometry: Geometry, fn: (lon: number, lat: number) => [number, number]): Geometry {
  const ring = (points: [number, number][]) => points.map(([x, y]) => fn(x, y));
  return geometry.type === "Polygon"
    ? { type: "Polygon", coordinates: geometry.coordinates.map(ring) }
    : { type: "MultiPolygon", coordinates: geometry.coordinates.map((polygon) => polygon.map(ring)) };
}

function extent(geometry: Geometry) {
  const xs: number[] = [], ys: number[] = [];
  mapCoords(geometry, (x, y) => { xs.push(x); ys.push(y); return [x, y]; });
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] as const;
}

function period(collection: string, region: any, year: number) {
  const { start, endExclusive } = alphaPeriod(year);
  return ee.ImageCollection(collection).filterBounds(region).filterDate(start, endExclusive);
}

function blank(names: string[]) {
  return ee.Image.constant(names.map(() => 0)).rename(names).toFloat().updateMask(ee.Image(0));
}

function annualEmbedding(region: any, year: number) {
  const source = period(ALPHA_COLLECTION, region, year);
  const image = ee.ImageCollection.fromImages([blank(bands)]).merge(source.select(bands)).mosaic();
  const norm = image.pow(2).reduce(ee.Reducer.sum()).sqrt();
  return { source, image: image.divide(norm).updateMask(norm.gt(0)) };
}

function annualCover(region: any, year: number) {
  const collection = period("GOOGLE/DYNAMICWORLD/V1", region, year).select(coverBands);
  const median = collection.merge(ee.ImageCollection.fromImages([blank(coverBands)])).median();
  const scale = median.reduce(ee.Reducer.sum());
  return median.divide(scale).updateMask(scale.gt(0));
}

const round = (value: number, places = 5) => Number(value.toFixed(places));
const number = (value: unknown) => typeof value === "number" && Number.isFinite(value) ? value : null;
const coverage = (value: unknown) => round(Math.min(100, Math.max(0, (number(value) ?? 0) * 100)), 2);

function valid(image: any, name: string) {
  return image.mask().reduce(ee.Reducer.min()).unmask(0, false).rename(name);
}

function normalizedVector(values: number[]) {
  const norm = Math.hypot(...values);
  return norm > 1e-9 ? values.map((value) => value / norm) : null;
}

type RankedSite = { id: string; baseline: AlphaBaseline; vector: number[] };
export function rankAlphaCandidates(target: RankedSite, candidates: RankedSite[]) {
  const eligible = candidates.filter(({ baseline }) =>
    baseline.alphaCoverage >= ALPHA_COVERAGE && baseline.landCoverCoverage >= ALPHA_COVERAGE &&
    Math.abs(baseline.elevation - target.baseline.elevation) <= 100 &&
    Math.abs(baseline.slope - target.baseline.slope) <= 5 &&
    Math.abs(baseline.woody - target.baseline.woody) <= 20
  );
  const similarity = (site: RankedSite) => Math.max(-1, Math.min(1, target.vector.reduce((sum, value, i) => sum + value * site.vector[i], 0)));
  const coverDistance = (site: RankedSite) => target.baseline.cover.reduce((sum, value, i) => sum + (value - site.baseline.cover[i]) ** 2, 0);
  const ranking = eligible.map((site) => ({ id: site.id, similarity: similarity(site), coverDistance: coverDistance(site) }));
  const alpha = [...ranking].sort((a, b) => b.similarity - a.similarity || a.id.localeCompare(b.id));
  const baseline = [...ranking].sort((a, b) => a.coverDistance - b.coverDistance || a.id.localeCompare(b.id));
  return { alpha, baseline };
}

const byId = (items: Feature[]) => new Map(items.map((feature) => [String(feature.properties.id), feature]));

async function features(object: any) {
  const response = await compute<{ features: Feature[] }>(object);
  return response.features;
}

function reduce(image: any, regions: any, reducer: any, geometry = false) {
  const result = image.reduceRegions({ collection: regions, reducer, crs: EPSG, scale: 10, tileScale: 4 });
  return geometry ? result : result.map((feature: any) => feature.setGeometry(null));
}

function coverValues(properties: Record<string, unknown>) {
  const values = coverBands.map((name) => number(properties[name]));
  return values.every((value) => value !== null) ? values.map((value) => coverage(value)) : null;
}

function baselineRows(rows: Feature[]) {
  return rows.flatMap(({ properties: row }) => {
    const cover = coverValues(row);
    const elevation = number(row.elevation), slope = number(row.slope);
    const alpha = bands.map((name) => number(row[name]));
    const vector = alpha.every((value) => value !== null) ? normalizedVector(alpha) : null;
    if (!cover || elevation === null || slope === null || !vector) return [];
    return [{
      id: String(row.id), vector, baseline: {
        elevation: round(elevation, 2), slope: round(slope, 2), cover,
        woody: round(Math.min(100, cover[1] + cover[6]), 2), alphaCoverage: coverage(row.alphaValid), landCoverCoverage: coverage(row.coverValid),
      },
    }];
  });
}

type Thumbnail = { id: string; bytes: Buffer; scenes: string[] };
async function thumbnail(region: any, site: Geometry, year: number): Promise<Thumbnail | null> {
  const collection = period("COPERNICUS/S2_SR_HARMONIZED", region, year)
    .filter(ee.Filter.lte("CLOUDY_PIXEL_PERCENTAGE", 35));
  const maskClouds = (image: any) => image.select(sceneBands)
    .updateMask(image.select("SCL").gte(4).and(image.select("SCL").lte(7)));
  const scenes = (await compute<string[]>(collection.aggregate_array("system:index"))).sort();
  if (!scenes.length) return null;
  const image = collection.map(maskClouds).median().visualize({ bands: sceneBands, min: 150, max: 3200, gamma: 1.2 });
  const usable = await compute<Record<string, number | null>>(image.select(0).reduceRegion({
    reducer: ee.Reducer.count(), geometry: region, crs: EPSG, scale: 20, maxPixels: 100_000,
  }));
  if (!(Object.values(usable)[0] ?? 0)) return null;
  const [west, south, east, north] = extent(site);
  const side = Math.max(east - west, north - south) + 320;
  const authorization = await earthEngineAuthorizationHeader();
  const project = encodeURIComponent(earthEngineRuntimeEnv().EARTH_ENGINE_PROJECT_ID!);
  const root = "https://earthengine.googleapis.com/v1/";
  const headers = { authorization, "x-goog-user-project": earthEngineRuntimeEnv().EARTH_ENGINE_PROJECT_ID! };
  const response = await fetch(`${root}projects/${project}/thumbnails`, {
    method: "POST", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify({
      expression: ee.Serializer.encodeCloudApi(image), fileFormat: "PNG",
      grid: {
        dimensions: { width: 480, height: 480 }, crsCode: EPSG,
        affineTransform: {
          scaleX: side / 480, scaleY: -side / 480,
          translateX: (west + east - side) / 2, translateY: (north + south + side) / 2,
        },
      },
    }),
  });
  const body = await response.json();
  if (!response.ok || typeof body.name !== "string") throw new Error(body.error?.message ?? "Earth Engine thumbnail creation failed.");
  const pixels = await fetch(`${root}${body.name}:getPixels`, { headers });
  if (!pixels.ok) throw new Error(`Earth Engine thumbnail download failed (${pixels.status}).`);
  const bytes = Buffer.from(await pixels.arrayBuffer());
  if (!bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) throw new Error("Earth Engine did not return a PNG.");
  return { id: hashAlpha(bytes), bytes, scenes };
}

export async function buildAlphaEarthSnapshot(log: (message: string) => void) {
  await ensureEarthEngine(process.env.VERDATRACE_ALPHAEARTH_ACCESS_TOKEN);
  const target = ee.Geometry(earthParcel.geometry);
  const metric = target.transform(EPSG, 1);
  const metricGeometry = await compute<Geometry>(ee.Dictionary({ type: metric.type(), coordinates: metric.coordinates() }));
  const metricSites = new Map<string, Geometry>([["karnapur", metricGeometry]]);
  const offsets = alphaOffsets();
  const candidates = offsets.map(({ x, y }, index) => {
    const id = `reference-${String(index + 1).padStart(2, "0")}`;
    const translated = mapCoords(metricGeometry, (px, py) => [px + x, py + y]);
    metricSites.set(id, translated);
    return ee.Feature(ee.Geometry(translated, EPSG, false), { id });
  });
  const exclusion = target.buffer(1_000, 5);
  const safe = ee.FeatureCollection(candidates).map((feature: any) =>
    feature.set("intersects", feature.geometry().intersects(exclusion, 5))
  ).filter(ee.Filter.eq("intersects", false));
  const safeIds = await compute<string[]>(safe.aggregate_array("id"));
  if (!safeIds.length) throw new Error("No geographically eligible reference areas.");
  const region = target.buffer(36_500, 5).bounds(5);
  const base = annualEmbedding(region, BASELINE_YEAR);
  const initialCover = annualCover(region, BASELINE_YEAR);
  const elevation = ee.Image("USGS/SRTMGL1_003").select("elevation");
  const baselineImage = ee.Image.cat([
    base.image, initialCover, elevation, ee.Terrain.slope(elevation),
    valid(base.image, "alphaValid"), valid(initialCover, "coverValid"),
  ]);
  function geometryFor(id: string) { return ee.Geometry(metricSites.get(id), EPSG, false); }
  function regionsFor(ids: string[]) {
    return ee.FeatureCollection(ids.map((id) => ee.Feature(geometryFor(id), { id })));
  }
  log(`Computing 2021 baseline for Karnapur and ${safeIds.length} references.`);
  const first = baselineRows(await features(reduce(baselineImage, regionsFor(["karnapur"]), ee.Reducer.mean())));
  const targetStats = first[0];
  if (!targetStats || targetStats.baseline.alphaCoverage < ALPHA_COVERAGE || targetStats.baseline.landCoverCoverage < ALPHA_COVERAGE) {
    throw new Error("Karnapur baseline coverage is below the pilot requirement.");
  }
  const baselineCandidates: RankedSite[] = [];
  for (let i = 0; i < safeIds.length; i += 8) {
    baselineCandidates.push(...baselineRows(await features(reduce(baselineImage, regionsFor(safeIds.slice(i, i + 8)), ee.Reducer.mean()))));
    log(`Screened ${Math.min(i + 8, safeIds.length)}/${safeIds.length} references.`);
  }

  const ranking = rankAlphaCandidates(targetStats, baselineCandidates);
  const peers = ranking.alpha.slice(0, 3).map(({ id }) => id);
  const baselinePeers = ranking.baseline.slice(0, 3).map(({ id }) => id);
  const siteIds = ["karnapur", ...new Set([...peers, ...baselinePeers])];
  log(`${ranking.alpha.length} eligible references. AlphaEarth: ${peers.join(", ") || "none"}; baseline: ${baselinePeers.join(", ") || "none"}.`);
  const selected = regionsFor(siteIds);
  const siteGeometries = byId(await features(selected.map((feature: any) => feature.setGeometry(feature.geometry().transform("EPSG:4326", 1)))));
  const baselines = new Map([targetStats, ...baselineCandidates].map((row) => [row.id, row.baseline]));
  const sites: AlphaSite[] = siteIds.map((id) => ({
    id, geometry: spatialGeometrySchema.parse(siteGeometries.get(id)?.geometry), baseline: baselines.get(id)!,
    similarity: ranking.alpha.find((row) => row.id === id)?.similarity ?? null, years: [],
  }));

  const [west, south, east, north] = extent(metricGeometry);
  const grid = [];
  for (let x = Math.floor(west / 60) * 60; x < east; x += 60) {
    for (let y = Math.floor(south / 60) * 60; y < north; y += 60) {
      const clipped = ee.Geometry.Rectangle([x, y, x + 60, y + 60], EPSG, false).intersection(metric, 1, EPSG);
      grid.push(ee.Feature(clipped, { id: `K-${String(grid.length + 1).padStart(3, "0")}`, areaM2: clipped.area(1, EPSG) }));
    }
  }
  const gridCollection = ee.FeatureCollection(grid).filter(ee.Filter.gte("areaM2", 900));
  const cellFeatures = await features(gridCollection.map((feature: any) => feature.setGeometry(feature.geometry().transform("EPSG:4326", 1))));
  const cells: AlphaSnapshot["cells"] = cellFeatures.flatMap(({ properties, geometry }) => {
    const parsed = spatialGeometrySchema.safeParse(geometry);
    return parsed.success ? [{ id: String(properties.id), geometry: parsed.data, areaM2: round(Number(properties.areaM2), 2), values: [] }] : [];
  });
  const cellRegions = gridCollection.filter(ee.Filter.inList("id", cells.map(({ id }) => id)));
  const images = new Map<string, Buffer>();
  const assetIds = new Set<string>();
  const datasetVersions = new Set<string>();
  const summaryReducer = ee.Reducer.median().combine(ee.Reducer.mean(), "", true);

  for (const year of ALPHA_YEARS) {
    const annual = year === BASELINE_YEAR ? base : annualEmbedding(region, year);
    const cover = year === BASELINE_YEAR ? initialCover : annualCover(region, year);
    const ids = await compute<{ assets: string[]; versions: string[] }>(ee.Dictionary({
      assets: annual.source.aggregate_array("system:index"), versions: annual.source.aggregate_array("DATASET_VERSION").distinct(),
    }));
    for (const id of ids.assets) assetIds.add(`${year}/${id}`);
    for (const version of ids.versions) datasetVersions.add(String(version));
    const distanceImage = ee.Image(1).subtract(annual.image.multiply(base.image).reduce(ee.Reducer.sum()))
      .clamp(0, 2).rename(distanceBand);
    const joined = ee.Image.cat([distanceImage, valid(distanceImage, "paired"), cover, valid(cover, "coverValid")]);
    const siteResult = byId(await features(reduce(joined, selected, summaryReducer)));
    if (year !== BASELINE_YEAR) {
      const cellResult = byId(await features(reduce(joined.select(["distance", "paired"]), cellRegions, summaryReducer)));
      for (const cell of cells) {
        const data = cellResult.get(cell.id)?.properties;
        const paired = coverage(data?.paired_mean);
        const value = number(data?.distance_median);
        cell.values.push({ year, coverage: paired, distance: paired >= ALPHA_COVERAGE && value !== null ? round(value) : null });
      }
    }
    for (const site of sites) {
      const data = siteResult.get(site.id)?.properties;
      const paired = coverage(data?.paired_mean);
      const value = number(data?.distance_median);
      const coverStats = Object.fromEntries(coverBands.map((name) => [name, data?.[`${name}_mean`]]));
      const coverCoverage = coverage(data?.coverValid_mean);
      const geometry = metricSites.get(site.id)!;
      const media = await thumbnail(geometryFor(site.id), geometry, year);
      if (media) images.set(media.id, media.bytes);
      site.years.push({
        year, coverage: paired, distance: paired >= ALPHA_COVERAGE && value !== null ? round(value) : null,
        cover: coverCoverage >= ALPHA_COVERAGE ? coverValues(coverStats) : null, landCoverCoverage: coverCoverage,
        imagery: media?.id ?? null, imageryScenes: media?.scenes ?? [],
      });
    }
    log(`Computed ${year} evidence for ${sites.length} sites.`);
  }

  const data = {
    method: ALPHA_METHOD, projectId: earthParcel.projectId, boundaryFingerprint: earthParcel.sourceFileSha256,
    candidateCount: safeIds.length, eligibleCount: ranking.alpha.length, datasetVersions: [...datasetVersions].sort(),
    embeddingAssets: [...assetIds].sort(), sites, peers, baselinePeers, cells,
  };
  const snapshot = alphaSnapshotSchema.parse({ ...data, computedAt: new Date().toISOString(), id: hashAlpha(JSON.stringify(data)) });
  if (snapshot.sites[0].years.filter((entry) => entry.distance !== null && entry.imagery).length < 3) {
    throw new Error("The pilot needs a usable baseline and at least two later years with source imagery.");
  }
  return { snapshot, images };
}
