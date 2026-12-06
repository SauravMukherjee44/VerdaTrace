/* eslint-disable @typescript-eslint/no-explicit-any -- the official Earth Engine package does not publish a TypeScript API surface */
import earthEngine from "@google/earthengine";
import {
  DYNAMIC_WORLD_ATTRIBUTION,
  spatialClassDefinitions,
  type SpatialAnalysisRequest,
  type SpatialAnalysisResult,
  type SpatialClassId,
} from "@/lib/spatial";
import { createSpatialTileToken } from "@/lib/spatial-tiles";
import { EARTH_METHOD, earthParcel, type EarthResult, type EarthScene } from "@/lib/earth-intelligence";

type EarthEngineRuntimeEnv = {
  EARTH_ENGINE_PROJECT_ID?: string;
  EARTH_ENGINE_SERVICE_ACCOUNT_EMAIL?: string;
  EARTH_ENGINE_PRIVATE_KEY?: string;
  SPATIAL_TILE_SECRET?: string;
};

type EarthEngineMapId = {
  mapid: string;
  token?: string;
  urlFormat: string;
};

type AnnualComputation = {
  year: number;
  startDate: string;
  endDate: string;
  sceneCount: number;
  areas: Record<string, number>;
  observedAreaSquareMetres: number;
  lowConfidenceAreaSquareMetres: number;
  satelliteImage: any;
  landCoverImage: any;
};

let initialization: Promise<any> | null = null;

const earthEngineScopes = [
  "https://www.googleapis.com/auth/earthengine",
  "https://www.googleapis.com/auth/cloud-platform",
];

function base64Url(value: string | Uint8Array) {
  const bytes =
    typeof value === "string" ? new TextEncoder().encode(value) : value;
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

async function serviceAccountAccessToken(
  clientEmail: string,
  privateKey: string,
) {
  const normalizedKey = privateKey.replaceAll("\\n", "\n");
  const der = Uint8Array.from(
    atob(
      normalizedKey
        .replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----/g, "")
        .replace(/\s+/g, ""),
    ),
    (character) => character.charCodeAt(0),
  );
  const signingKey = await crypto.subtle.importKey(
    "pkcs8",
    der,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const issuedAt = Math.floor(Date.now() / 1_000);
  const encodedHeader = base64Url(
    JSON.stringify({ alg: "RS256", typ: "JWT" }),
  );
  const encodedClaims = base64Url(
    JSON.stringify({
      iss: clientEmail,
      scope: earthEngineScopes.join(" "),
      aud: "https://oauth2.googleapis.com/token",
      iat: issuedAt,
      exp: issuedAt + 3_600,
    }),
  );
  const unsignedToken = `${encodedHeader}.${encodedClaims}`;
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    signingKey,
    new TextEncoder().encode(unsignedToken),
  );
  const assertion = `${unsignedToken}.${base64Url(
    new Uint8Array(signature),
  )}`;
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
  });
  const payload = (await response.json().catch(() => null)) as {
    access_token?: string;
    expires_in?: number;
    error_description?: string;
  } | null;
  if (!response.ok || !payload?.access_token) {
    throw new Error(
      payload?.error_description ??
        `Google OAuth token exchange failed with status ${response.status}.`,
    );
  }
  return {
    accessToken: payload.access_token,
    expiresIn: payload.expires_in ?? 3_600,
  };
}

async function authenticateEarthEngine(
  clientEmail: string,
  privateKey: string,
) {
  const refresh = () => serviceAccountAccessToken(clientEmail, privateKey);
  const initialToken = await refresh();
  earthEngine.data.setAuthToken(
    clientEmail,
    "Bearer",
    initialToken.accessToken,
    initialToken.expiresIn,
    earthEngineScopes,
    undefined,
    false,
    true,
  );
  earthEngine.data.setAuthTokenRefresher(
    (
      _authArgs: unknown,
      callback: (result: {
        access_token?: string;
        token_type?: string;
        expires_in?: number;
        error?: string;
      }) => void,
    ) => {
      refresh()
        .then(({ accessToken, expiresIn }) =>
          callback({
            access_token: accessToken,
            token_type: "Bearer",
            expires_in: expiresIn,
          }),
        )
        .catch((error: unknown) =>
          callback({
            error:
              error instanceof Error
                ? error.message
                : "Earth Engine token refresh failed.",
          }),
        );
    },
  );
}

export function earthEngineRuntimeEnv(): EarthEngineRuntimeEnv {
  const injected = (
    globalThis as typeof globalThis & {
      __CANOPY_RUNTIME_ENV__?: EarthEngineRuntimeEnv;
    }
  ).__CANOPY_RUNTIME_ENV__;
  return {
    EARTH_ENGINE_PROJECT_ID:
      injected?.EARTH_ENGINE_PROJECT_ID ??
      process.env.EARTH_ENGINE_PROJECT_ID,
    EARTH_ENGINE_SERVICE_ACCOUNT_EMAIL:
      injected?.EARTH_ENGINE_SERVICE_ACCOUNT_EMAIL ??
      process.env.EARTH_ENGINE_SERVICE_ACCOUNT_EMAIL,
    EARTH_ENGINE_PRIVATE_KEY:
      injected?.EARTH_ENGINE_PRIVATE_KEY ??
      process.env.EARTH_ENGINE_PRIVATE_KEY,
    SPATIAL_TILE_SECRET:
      injected?.SPATIAL_TILE_SECRET ?? process.env.SPATIAL_TILE_SECRET,
  };
}

export function isEarthEngineConfigured() {
  const env = earthEngineRuntimeEnv();
  return Boolean(
    env.EARTH_ENGINE_PROJECT_ID &&
      env.EARTH_ENGINE_SERVICE_ACCOUNT_EMAIL &&
      env.EARTH_ENGINE_PRIVATE_KEY &&
      env.SPATIAL_TILE_SECRET &&
      env.SPATIAL_TILE_SECRET.length >= 32,
  );
}

export async function ensureEarthEngine(accessToken?: string) {
  if (initialization) return initialization;
  const env = earthEngineRuntimeEnv();
  const projectId = env.EARTH_ENGINE_PROJECT_ID;
  const clientEmail = env.EARTH_ENGINE_SERVICE_ACCOUNT_EMAIL;
  const privateKey = env.EARTH_ENGINE_PRIVATE_KEY;
  if (!projectId || (!accessToken && (!clientEmail || !privateKey))) {
    throw new Error(
      "Live spatial computation is not configured in this environment.",
    );
  }
  initialization = (async () => {
    if (accessToken) {
      earthEngine.data.setAuthToken("", "Bearer", accessToken, 3_500, earthEngineScopes, undefined, false, true);
    } else {
      await authenticateEarthEngine(clientEmail!, privateKey!);
    }
    return new Promise((resolve, reject) => {
      earthEngine.initialize(
        null,
        null,
        () => resolve(earthEngine),
        (error: unknown) => {
          initialization = null;
          reject(
            new Error(
              typeof error === "string"
                ? error
                : "Earth Engine initialization failed.",
            ),
          );
        },
        null,
        projectId,
      );
    });
  })().catch((error) => {
    initialization = null;
    throw error;
  });
  return initialization;
}

export async function earthEngineAuthorizationHeader() {
  const ee = await ensureEarthEngine();
  let token = ee.data.getAuthToken?.();
  if (typeof token !== "string" || !token.startsWith("Bearer ")) {
    await new Promise<void>((resolve, reject) => {
      ee.data.refreshAuthToken(
        resolve,
        (error: unknown) =>
          reject(
            new Error(
              typeof error === "string"
                ? error
                : "Earth Engine access-token refresh failed.",
            ),
          ),
      );
    });
    token = ee.data.getAuthToken?.();
  }
  if (typeof token !== "string" || !token.startsWith("Bearer ")) {
    throw new Error("Earth Engine did not provide a valid access token.");
  }
  return token;
}

export function evaluateEarthEngine<T>(object: any, workloadTag = "verdatrace-spatial-analysis"): Promise<T> {
  const env = earthEngineRuntimeEnv();
  if (!env.EARTH_ENGINE_PROJECT_ID) {
    return Promise.reject(new Error("Earth Engine project is not configured."));
  }
  return earthEngineAuthorizationHeader().then(async (authorization) => {
    const response = await fetch(
      `https://earthengine.googleapis.com/v1/projects/${encodeURIComponent(
        env.EARTH_ENGINE_PROJECT_ID!,
      )}/value:compute`,
      {
        method: "POST",
        headers: {
          authorization,
          "content-type": "application/json",
          "x-goog-user-project": env.EARTH_ENGINE_PROJECT_ID!,
        },
        body: JSON.stringify({
          expression: earthEngine.Serializer.encodeCloudApi(object),
          workloadTag,
        }),
      },
    );
    const payload = (await response.json().catch(() => null)) as {
      result?: T;
      error?: { message?: string };
    } | null;
    if (!response.ok || payload?.result === undefined) {
      throw new Error(
        payload?.error?.message ??
          `Earth Engine value computation failed with status ${response.status}.`,
      );
    }
    return payload.result;
  });
}

const evaluate = evaluateEarthEngine;

async function getMap(image: any): Promise<EarthEngineMapId> {
  const env = earthEngineRuntimeEnv();
  if (!env.EARTH_ENGINE_PROJECT_ID) {
    throw new Error("Earth Engine project is not configured.");
  }
  const authorization = await earthEngineAuthorizationHeader();
  const response = await fetch(
    `https://earthengine.googleapis.com/v1/projects/${encodeURIComponent(
      env.EARTH_ENGINE_PROJECT_ID,
    )}/maps`,
    {
      method: "POST",
      headers: {
        authorization,
        "content-type": "application/json",
        "x-goog-user-project": env.EARTH_ENGINE_PROJECT_ID,
      },
      body: JSON.stringify({
        expression: earthEngine.Serializer.encodeCloudApi(image),
        fileFormat: "PNG",
      }),
    },
  );
  const payload = (await response.json().catch(() => null)) as {
    name?: string;
    error?: { message?: string };
  } | null;
  if (!response.ok || !payload?.name) {
    throw new Error(
      payload?.error?.message ??
        `Earth Engine map creation failed with status ${response.status}.`,
    );
  }
  const mapid = payload.name.split("/").at(-1);
  if (!mapid) throw new Error("Earth Engine returned an invalid map name.");
  return {
    mapid,
    urlFormat: `https://earthengine.googleapis.com/v1/${payload.name}/tiles/{z}/{x}/{y}`,
  };
}

function percentage(value: number, total: number) {
  if (!Number.isFinite(value) || total <= 0) return 0;
  return Number(((value / total) * 100).toFixed(2));
}

function finiteArea(value: unknown) {
  const numberValue = Number(value ?? 0);
  return Number.isFinite(numberValue) && numberValue > 0 ? numberValue : 0;
}

function magnitude(delta: number): "low" | "moderate" | "high" {
  const absolute = Math.abs(delta);
  if (absolute >= 5) return "high";
  if (absolute >= 2) return "moderate";
  return "low";
}

async function buildAnnualComputation(
  ee: any,
  geometry: any,
  year: number,
  confidenceThreshold: number,
): Promise<AnnualComputation> {
  const startDate = `${year}-01-01`;
  const endDate = `${year + 1}-01-01`;
  const bandIds = spatialClassDefinitions.map((item) => item.id);
  const collection = ee
    .ImageCollection("GOOGLE/DYNAMICWORLD/V1")
    .filterBounds(geometry)
    .filterDate(startDate, endDate);
  const probabilityComposite = collection
    .select(bandIds)
    .median()
    .clip(geometry);
  const validMask = probabilityComposite
    .mask()
    .reduce(ee.Reducer.min())
    .rename("valid");
  const confidence = probabilityComposite
    .reduce(ee.Reducer.max())
    .rename("confidence");
  const label = probabilityComposite
    .toArray()
    .arrayArgmax()
    .arrayGet([0])
    .rename("label");
  const confidentMask = validMask.and(
    confidence.gte(confidenceThreshold),
  );
  const pixelArea = ee.Image.pixelArea();

  const areaBands = spatialClassDefinitions.map((item, index) =>
    pixelArea
      .updateMask(confidentMask.and(label.eq(index)))
      .rename(item.id),
  );
  const areasImage = ee.Image.cat([
    ...areaBands,
    pixelArea.updateMask(validMask).rename("observed_area"),
    pixelArea
      .updateMask(validMask.and(confidence.lt(confidenceThreshold)))
      .rename("low_confidence_area"),
  ]);
  const areas = await evaluate<Record<string, number>>(
    areasImage.reduceRegion({
      reducer: ee.Reducer.sum(),
      geometry,
      scale: 10,
      maxPixels: 100_000_000,
      bestEffort: true,
      tileScale: 4,
    }),
  );
  const sceneCount = await evaluate<number>(collection.size());

  const satelliteCollection = ee
    .ImageCollection("COPERNICUS/S2_SR_HARMONIZED")
    .filterBounds(geometry)
    .filterDate(startDate, endDate)
    .filter(ee.Filter.lte("CLOUDY_PIXEL_PERCENTAGE", 35));
  const satelliteImage = satelliteCollection
    .median()
    .clip(geometry.buffer(2_500))
    .visualize({
      bands: ["B4", "B3", "B2"],
      min: 150,
      max: 3_200,
      gamma: 1.2,
    });
  const landCoverImage = label
    .updateMask(confidentMask)
    .visualize({
      min: 0,
      max: spatialClassDefinitions.length - 1,
      palette: spatialClassDefinitions.map((item) => item.color),
    });

  return {
    year,
    startDate,
    endDate: `${year}-12-31`,
    sceneCount,
    areas,
    observedAreaSquareMetres: finiteArea(areas.observed_area),
    lowConfidenceAreaSquareMetres: finiteArea(areas.low_confidence_area),
    satelliteImage,
    landCoverImage,
  };
}

async function mapLayer(
  image: any,
  options: {
    id: string;
    label: string;
    kind: "satellite" | "land_cover";
    year: number;
    opacity: number;
    expiresAt: number;
    secret: string;
  },
) {
  return {
    id: options.id,
    label: options.label,
    tileUrl: await signedEarthTileUrl(image, options.expiresAt, options.secret),
    opacity: options.opacity,
    kind: options.kind,
    year: options.year,
  };
}

async function signedEarthTileUrl(image: any, expiresAt: number, secret: string) {
  const descriptor = await getMap(image);
  const token = await createSpatialTileToken({ urlTemplate: descriptor.urlFormat, expiresAt }, secret);
  return `/api/spatial/tiles/${token}/{z}/{x}/{y}`;
}

export async function analyzeWithEarthEngine(
  input: SpatialAnalysisRequest,
): Promise<SpatialAnalysisResult> {
  const startedAt = Date.now();
  const ee = await ensureEarthEngine();
  const env = earthEngineRuntimeEnv();
  if (!env.SPATIAL_TILE_SECRET) {
    throw new Error("Spatial tile signing is not configured.");
  }
  const geometry = ee.Geometry(input.geometry.geometry);
  const [baseline, current] = await Promise.all([
    buildAnnualComputation(
      ee,
      geometry,
      input.baselineYear,
      input.confidenceThreshold,
    ),
    buildAnnualComputation(
      ee,
      geometry,
      input.currentYear,
      input.confidenceThreshold,
    ),
  ]);
  if (baseline.sceneCount === 0 || current.sceneCount === 0) {
    throw new Error(
      "Dynamic World has insufficient imagery for one of the selected years.",
    );
  }

  const geometryAreaSquareMetres =
    input.geometry.metadata.areaHectares * 10_000;
  const classes = spatialClassDefinitions.map((definition) => {
    const baselineArea = finiteArea(baseline.areas[definition.id]);
    const currentArea = finiteArea(current.areas[definition.id]);
    const baselinePercent = percentage(
      baselineArea,
      baseline.observedAreaSquareMetres,
    );
    const currentPercent = percentage(
      currentArea,
      current.observedAreaSquareMetres,
    );
    return {
      ...definition,
      baseline: baselinePercent,
      current: currentPercent,
      delta: Number((currentPercent - baselinePercent).toFixed(2)),
      baselineAreaHectares: Number((baselineArea / 10_000).toFixed(2)),
      currentAreaHectares: Number((currentArea / 10_000).toFixed(2)),
    };
  });
  const expiresAt = Date.now() + 30 * 60 * 1_000;
  const layers = await Promise.all([
    mapLayer(baseline.satelliteImage, {
      id: "baseline-satellite",
      label: `${input.baselineYear} Sentinel-2`,
      kind: "satellite",
      year: input.baselineYear,
      opacity: 1,
      expiresAt,
      secret: env.SPATIAL_TILE_SECRET,
    }),
    mapLayer(current.satelliteImage, {
      id: "current-satellite",
      label: `${input.currentYear} Sentinel-2`,
      kind: "satellite",
      year: input.currentYear,
      opacity: 1,
      expiresAt,
      secret: env.SPATIAL_TILE_SECRET,
    }),
    mapLayer(baseline.landCoverImage, {
      id: "baseline-land-cover",
      label: `${input.baselineYear} Dynamic World`,
      kind: "land_cover",
      year: input.baselineYear,
      opacity: 0.68,
      expiresAt,
      secret: env.SPATIAL_TILE_SECRET,
    }),
    mapLayer(current.landCoverImage, {
      id: "current-land-cover",
      label: `${input.currentYear} Dynamic World`,
      kind: "land_cover",
      year: input.currentYear,
      opacity: 0.68,
      expiresAt,
      secret: env.SPATIAL_TILE_SECRET,
    }),
  ]);
  const changeSignals = classes
    .map((item) => ({
      classId: item.id as SpatialClassId,
      direction:
        Math.abs(item.delta) < 0.25
          ? ("stable" as const)
          : item.delta > 0
            ? ("increase" as const)
            : ("decrease" as const),
      delta: item.delta,
      magnitude: magnitude(item.delta),
    }))
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));

  return {
    id: crypto.randomUUID(),
    computedAt: new Date().toISOString(),
    geometry: input.geometry.metadata,
    baselinePeriod: {
      year: baseline.year,
      startDate: baseline.startDate,
      endDate: baseline.endDate,
      sceneCount: baseline.sceneCount,
    },
    currentPeriod: {
      year: current.year,
      startDate: current.startDate,
      endDate: current.endDate,
      sceneCount: current.sceneCount,
    },
    confidenceThreshold: input.confidenceThreshold,
    coveragePercent: {
      baseline: Math.min(
        100,
        percentage(
          baseline.observedAreaSquareMetres,
          geometryAreaSquareMetres,
        ),
      ),
      current: Math.min(
        100,
        percentage(
          current.observedAreaSquareMetres,
          geometryAreaSquareMetres,
        ),
      ),
    },
    lowConfidencePercent: {
      baseline: percentage(
        baseline.lowConfidenceAreaSquareMetres,
        baseline.observedAreaSquareMetres,
      ),
      current: percentage(
        current.lowConfidenceAreaSquareMetres,
        current.observedAreaSquareMetres,
      ),
    },
    classes,
    changeSignals,
    layers,
    tileSessionExpiresAt: new Date(expiresAt).toISOString(),
    attribution: DYNAMIC_WORLD_ATTRIBUTION,
    methodology:
      "Annual median Dynamic World probability composites at 10 m. The highest-probability class is counted only when it meets the selected confidence threshold; lower-confidence pixels are reported separately.",
    evidenceBoundary:
      "Land-cover classifications are review signals, not findings of causation, ecological harm, or legal non-compliance. Confirm geometry provenance and compare the result with field evidence and the governing obligation.",
    processingMs: Date.now() - startedAt,
  };
}

function shiftUtcDays(date: Date, days: number) {
  const copy = new Date(date);
  copy.setUTCDate(copy.getUTCDate() + days);
  return copy;
}

function dateOnly(date: Date) {
  return date.toISOString().slice(0, 10);
}

export async function scanEarthObservations(checkedAt = new Date()) {
  const ee = await ensureEarthEngine();
  const geometry = ee.Geometry(earthParcel.geometry).dissolve(1);
  const collection = ee.ImageCollection(EARTH_METHOD.collection).filterBounds(geometry);
  const pixelArea = ee.Image.pixelArea().rename("area");
  const region = { reducer: ee.Reducer.sum(), geometry, scale: EARTH_METHOD.scale, maxPixels: 1_000_000 };
  const startUtc = new Date(dateOnly(checkedAt));
  const recentEnd = shiftUtcDays(startUtc, 1);
  const recentLookback = shiftUtcDays(recentEnd, -EARTH_METHOD.windowDays);

  async function readScenes(start: Date, end: Date) {
    const input = collection.filterDate(dateOnly(start), dateOnly(end)).sort("system:time_start", false);
    return evaluate<{ parcelArea: number; scenes: { id: string; time: number; area: number | null }[] }>(
      ee.Dictionary({
        parcelArea: geometry.area(1),
        scenes: input.toList(80).map((item: any) => {
          const image = ee.Image(item);
          return ee.Dictionary({
            id: image.get("system:index"),
            time: image.get("system:time_start"),
            area: pixelArea.updateMask(image.select("label").mask()).reduceRegion(region).get("area"),
          });
        }),
      }),
    );
  }

  const recentMetadata = await readScenes(recentLookback, recentEnd);
  const area = recentMetadata.parcelArea;
  const cover = (squareMetres: number) => Math.min(100, (squareMetres / area) * 100);
  const formatScenes = (items: typeof recentMetadata.scenes) => items
    .filter((scene) => finiteArea(scene.area) > 0)
    .map((scene) => ({
      id: scene.id,
      date: new Date(scene.time).toISOString(),
      observedPercent: cover(finiteArea(scene.area)),
    }))
    .sort((first, second) => second.date.localeCompare(first.date) || first.id.localeCompare(second.id));
  const usable = formatScenes(recentMetadata.scenes);
  const eligible = usable.filter((scene) => scene.observedPercent >= EARTH_METHOD.latestSceneMinCoverage);
  return {
    checkedAt,
    eligible,
    compare: (scene: EarthScene | null, createTiles: boolean) => compareEarthObservation(scene, createTiles, {
      ee, checkedAt, geometry, collection, pixelArea, region, cover, formatScenes, usable, recentMetadata, recentLookback, recentEnd, readScenes,
    }),
  };
}

type EarthSceneMetadata = { parcelArea: number; scenes: { id: string; time: number; area: number | null }[] };

async function compareEarthObservation(latest: EarthScene | null, createTiles: boolean, {
  ee, checkedAt, geometry, collection, pixelArea, region, cover, formatScenes, usable, recentMetadata, recentLookback, recentEnd, readScenes,
}: {
  ee: any; geometry: any; collection: any; pixelArea: any; region: any;
  checkedAt: Date; recentLookback: Date; recentEnd: Date;
  recentMetadata: EarthSceneMetadata; usable: EarthScene[];
  cover: (area: number) => number;
  formatScenes: (scenes: EarthSceneMetadata["scenes"]) => EarthScene[];
  readScenes: (start: Date, end: Date) => Promise<EarthSceneMetadata>;
}): Promise<EarthResult> {
  const secret = createTiles ? earthEngineRuntimeEnv().SPATIAL_TILE_SECRET : undefined;
  if (createTiles && !secret) throw new Error("Spatial tile signing is not configured.");
  const empty: EarthResult = {
    id: crypto.randomUUID(),
    methodVersion: EARTH_METHOD.version,
    checkedAt: checkedAt.toISOString(),
    status: "no_recent_observation",
    latest,
    recent: { start: dateOnly(recentLookback), endExclusive: dateOnly(recentEnd), scenes: usable },
    baseline: null,
    pairedCoverage: 0,
    woodyAssessablePercent: 0,
    bareAssessablePercent: 0,
    woodyCoverLossHa: null,
    newBareGroundHa: null,
    tiles: null,
    tileExpiresAt: null,
  };
  if (!latest) return empty;

  const anchor = new Date(latest.date.slice(0, 10));
  const currentEnd = shiftUtcDays(anchor, 1);
  const currentStart = shiftUtcDays(currentEnd, -EARTH_METHOD.windowDays);
  // Search beyond the initial catalog window if the latest usable acquisition was delayed.
  const currentMetadata = currentStart < recentLookback ? await readScenes(currentStart, currentEnd) : recentMetadata;
  const recent = {
    start: dateOnly(currentStart), endExclusive: dateOnly(currentEnd),
    scenes: formatScenes(currentMetadata.scenes).filter((scene) => scene.date <= latest.date),
  };

  const previous = new Date(anchor);
  previous.setUTCFullYear(previous.getUTCFullYear() - 1);
  if (previous.getUTCMonth() !== anchor.getUTCMonth()) previous.setUTCDate(0);
  const baselineEnd = shiftUtcDays(previous, 1);
  const baselineStart = shiftUtcDays(baselineEnd, -EARTH_METHOD.windowDays);
  const baselineMetadata = await readScenes(baselineStart, baselineEnd);
  const baseline = {
    start: dateOnly(baselineStart), endExclusive: dateOnly(baselineEnd), scenes: formatScenes(baselineMetadata.scenes),
  };

  const expiresAt = Date.now() + 60 * 60 * 1000;
  const makeSourceTile = async (id: string) => {
    if (!secret) return null;
    const image = ee.Image(`COPERNICUS/S2_HARMONIZED/${id}`)
      .clip(geometry.buffer(600)).visualize({ bands: ["B4", "B3", "B2"], min: 0, max: 3600, gamma: 1.2 });
    return signedEarthTileUrl(image, expiresAt, secret);
  };
  const bestBaseline = baseline.scenes.find((scene) => scene.observedPercent >= EARTH_METHOD.latestSceneMinCoverage);
  const insufficient = { ...empty, latest, recent, baseline, status: "insufficient_coverage" as const, tileExpiresAt: createTiles ? new Date(expiresAt).toISOString() : null };
  const enoughScenes = (scenes: typeof usable) => new Set(scenes.map((scene) => scene.date.slice(0, 10))).size >= EARTH_METHOD.minObservations;
  const sourceTiles = () => Promise.all([makeSourceTile(latest.id), bestBaseline ? makeSourceTile(bestBaseline.id) : Promise.resolve(null)]);
  if (!enoughScenes(recent.scenes) || !enoughScenes(baseline.scenes)) {
    const [latestTile, baselineTile] = await sourceTiles();
    return { ...insufficient, tiles: latestTile ? { latest: latestTile, baseline: baselineTile, change: null } : null };
  }

  function probabilitiesFor(period: typeof recent) {
    const source = collection.filter(ee.Filter.inList("system:index", period.scenes.map(({ id }) => id)));
    const probabilities = source.map((image: any) => ee.Image.cat([
      image.select(["trees", "shrub_and_scrub"]).reduce(ee.Reducer.sum()).rename("woody"),
      image.select("bare"),
    ])).median();
    return {
      probabilities,
      observed: source.select("bare").count().gte(EARTH_METHOD.minObservations),
    };
  }

  const before = probabilitiesFor(baseline);
  const now = probabilitiesFor(recent);
  const paired = before.observed.and(now.observed);
  const high = EARTH_METHOD.confidence;
  const low = 1 - high;
  const woodyBefore = before.probabilities.select("woody");
  const woodyNow = now.probabilities.select("woody");
  const bareBefore = before.probabilities.select("bare");
  const bareNow = now.probabilities.select("bare");
  const decisive = (probability: any) => probability.gte(high).or(probability.lte(low));
  const woodyAssessable = paired.and(decisive(woodyBefore)).and(decisive(woodyNow));
  const bareAssessable = paired.and(decisive(bareBefore)).and(decisive(bareNow));
  const woodyLoss = woodyBefore.gte(high).and(woodyNow.lte(low)).updateMask(paired);
  const newBare = bareBefore.lte(low).and(bareNow.gte(high)).updateMask(paired);
  const [metrics, [latestTile, baselineTile]] = await Promise.all([
    evaluate<Record<string, number | null>>(ee.Image.cat([
      pixelArea.updateMask(paired).rename("paired"),
      pixelArea.updateMask(woodyAssessable).rename("woody_assessable"),
      pixelArea.updateMask(bareAssessable).rename("bare_assessable"),
      pixelArea.updateMask(woodyLoss).rename("woody"),
      pixelArea.updateMask(newBare).rename("bare"),
    ]).reduceRegion(region)),
    sourceTiles(),
  ]);
  const pairedCoverage = cover(finiteArea(metrics.paired));
  const woodyAssessablePercent = cover(finiteArea(metrics.woody_assessable));
  const bareAssessablePercent = cover(finiteArea(metrics.bare_assessable));
  const meetsWoodyCoverage = woodyAssessablePercent >= EARTH_METHOD.minCommonCoverage;
  const meetsBareCoverage = bareAssessablePercent >= EARTH_METHOD.minCommonCoverage;
  const coverage = { pairedCoverage, woodyAssessablePercent, bareAssessablePercent };
  if (!meetsWoodyCoverage && !meetsBareCoverage) {
    return { ...insufficient, ...coverage, tiles: latestTile ? { latest: latestTile, baseline: baselineTile, change: null } : null };
  }
  const flags = woodyLoss.unmask(0).multiply(Number(meetsWoodyCoverage))
    .add(newBare.unmask(0).multiply(2 * Number(meetsBareCoverage)));
  const map = flags.updateMask(flags.gt(0)).clip(geometry).visualize({
    min: 1, max: 3, palette: ["#d83b85", "#f7bc49", "#846cff"], forceRgbOutput: true,
  });
  const change = secret ? await signedEarthTileUrl(map, expiresAt, secret) : null;
  return {
    ...insufficient, status: "measured", ...coverage,
    woodyCoverLossHa: meetsWoodyCoverage ? finiteArea(metrics.woody) / 10_000 : null,
    newBareGroundHa: meetsBareCoverage ? finiteArea(metrics.bare) / 10_000 : null,
    tiles: latestTile ? { latest: latestTile, baseline: baselineTile, change } : null,
  };
}

export async function refreshEarthIntelligence(): Promise<EarthResult> {
  const scan = await scanEarthObservations();
  return scan.compare(scan.eligible[0] ?? null, true);
}
