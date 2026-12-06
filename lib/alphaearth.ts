import { z } from "zod";
import { spatialGeometrySchema } from "./spatial";

export const BASELINE_YEAR = 2021;
export const ALPHA_YEARS = [2021, 2022, 2023, 2024] as const;
export const ALPHA_COVERAGE = 80;
export const ALPHA_METHOD = "karnapur-annual-v1";
export const ALPHA_STORE = "alphaearth";
export const ALPHA_COLLECTION = "GOOGLE/SATELLITE_EMBEDDING/V1/ANNUAL";
export const ALPHA_ATTRIBUTION = "The AlphaEarth Foundations Satellite Embedding dataset is produced by Google and Google DeepMind.";
export const ALPHA_API = "/api/earth-intelligence/alphaearth";
export function alphaSnapshotUrl(snapshotId?: string, imageId?: string) {
  return snapshotId ? `${ALPHA_API}/${snapshotId}${imageId ? `/${imageId}` : ""}` : ALPHA_API;
}

export const alphaYearSchema = z.number().int().min(2021).max(2024);
export const alphaIdSchema = z.string().regex(/^[a-f0-9]{64}$/);
const key = z.string().regex(/^(karnapur|reference-\d{2})$/);
const cellId = z.string().regex(/^K-\d{3}$/);
const percent = z.number().min(0).max(100);
const distance = z.number().min(0).max(2);
const baselineSchema = z.object({
  alphaCoverage: percent, landCoverCoverage: percent, elevation: z.number(), slope: z.number(),
  woody: percent, cover: z.array(percent).length(9),
});

const siteSchema = z.object({
  id: key, geometry: spatialGeometrySchema, baseline: baselineSchema,
  similarity: z.number().min(-1).max(1).nullable(),
  years: z.array(z.object({
    year: alphaYearSchema, coverage: percent, distance: distance.nullable(),
    cover: z.array(percent).length(9).nullable(),
    landCoverCoverage: percent, imagery: alphaIdSchema.nullable(),
    imageryScenes: z.array(z.string()),
  })).length(4),
});

export const alphaSnapshotSchema = z.object({
  id: alphaIdSchema, method: z.literal(ALPHA_METHOD), computedAt: z.string().datetime(),
  projectId: z.string(), boundaryFingerprint: alphaIdSchema,
  candidateCount: z.number().int().min(1).max(48), eligibleCount: z.number().int().min(0).max(48),
  datasetVersions: z.array(z.string()), embeddingAssets: z.array(z.string()),
  sites: z.array(siteSchema).min(1).max(7),
  peers: z.array(key).max(3), baselinePeers: z.array(key).max(3),
  cells: z.array(z.object({
    id: cellId, geometry: spatialGeometrySchema, areaM2: z.number().positive(),
    values: z.array(z.object({ year: alphaYearSchema, coverage: percent, distance: distance.nullable() })).length(3),
  })),
});

export const alphaSelectionSchema = z.object({
  snapshotId: alphaIdSchema, year: alphaYearSchema, areaId: cellId.optional(),
});

export type AlphaBaseline = z.infer<typeof baselineSchema>;
export type AlphaSnapshot = z.infer<typeof alphaSnapshotSchema>;
export type AlphaSite = z.infer<typeof siteSchema>;
export type AlphaSelection = z.infer<typeof alphaSelectionSchema>;

export function alphaPeriod(year: number) {
  return { start: `${year}-01-01`, endExclusive: `${year + 1}-01-01` };
}

export function alphaComparison(snapshot: AlphaSnapshot, year: number, areaId?: string) {
  const parcel = snapshot.sites.find((site) => site.id === "karnapur")?.years.find((entry) => entry.year === year);
  if (!parcel) return null;
  const peerValues = snapshot.peers.flatMap((id) => {
    const value = snapshot.sites.find((site) => site.id === id)?.years.find((entry) => entry.year === year);
    return value && value.distance !== null ? [{ id, distance: value.distance, coverage: value.coverage }] : [];
  });
  const range = peerValues.length === 3
    ? { min: Math.min(...peerValues.map((peer) => peer.distance)), max: Math.max(...peerValues.map((peer) => peer.distance)) }
    : null;
  const area = areaId ? snapshot.cells.find((cell) => cell.id === areaId) : undefined;
  const value = area?.values.find((entry) => entry.year === year);
  if (areaId && (!area || !value || value.distance === null)) return null;
  return {
    snapshotId: snapshot.id, method: snapshot.method, year, period: alphaPeriod(year),
    boundaryFingerprint: snapshot.boundaryFingerprint, parcelDistance: parcel.distance, parcelCoverage: parcel.coverage,
    peerValues, range, imageryScenes: parcel.imageryScenes,
    area: area && value ? { id: area.id, coverage: value.coverage, distance: value.distance!, geometry: area.geometry } : null,
  };
}

export type AlphaAttachment = NonNullable<ReturnType<typeof alphaComparison>>;

export function alphaOpenUrl(snapshotId: string, year: number, areaId?: string) {
  const query = new URLSearchParams({ alphaSnapshot: snapshotId, alphaYear: String(year) });
  if (areaId) query.set("alphaArea", areaId);
  return `/demo/earth-intelligence?${query}#alphaearth-comparison`;
}
