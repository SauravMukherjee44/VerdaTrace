import { z } from "zod";
import boundary from "./earth-intelligence-boundary.json";
import { spatialGeometrySchema } from "./spatial";

export const earthParcel = {
  name: "Karnapur Protected Forest · Patch 2",
  location: "Talcher, Angul district, Odisha",
  projectId: "FP/OR/MIN/155017/2022",
  projectName: "Bhubaneswari OCP · Karnapur afforestation",
  recordAreaHa: 47.7529,
  geometry: spatialGeometrySchema.parse(boundary.geometry),
  sourceFileSha256: boundary.sourceFileSha256,
  sourceUrl: "https://forestsclearance.nic.in/PartIIReport_A.aspx?pid=FP%2FOR%2FMIN%2F155017%2F2022",
  boundaryUrl: "https://forestsclearance.nic.in/DownloadPdfFile.aspx?FileName=2025_4_06_Apr_2025_184950473_mapgps_Karnapur4982PatchCALAND.kml&FilePath=..%2Fwritereaddata%2FFormA%2FCAScheme%2FGPSFile%2F",
  approvalUrl: "https://forestsclearance.nic.in/writereaddata/RO_Approved/053020251document-4.pdf#page=1",
  clause: "Condition 2 · final forest clearance, 30 May 2025",
  duty: "Raise compensatory afforestation across the notified forest, start work within two years of final approval and maintain it for at least ten years. Patch 2 is one part of that commitment.",
} as const;

export const EARTH_METHOD = {
  collection: "GOOGLE/DYNAMICWORLD/V1",
  version: "paired-season-v2",
  windowDays: 45,
  scale: 10,
  confidence: 0.55,
  latestSceneMinCoverage: 40,
  minCommonCoverage: 40,
  minObservations: 2,
} as const;

export const earthSceneSchema = z.object({ id: z.string().min(1), date: z.string().datetime(), observedPercent: z.number().min(0).max(100) });
const period = z.object({ start: z.string().date(), endExclusive: z.string().date(), scenes: z.array(earthSceneSchema) });
const tile = z.string().startsWith("/api/spatial/tiles/");

export const earthResultSchema = z.object({
  id: z.string().uuid(),
  methodVersion: z.literal(EARTH_METHOD.version),
  checkedAt: z.string().datetime(),
  status: z.enum(["measured", "insufficient_coverage", "no_recent_observation"]),
  latest: earthSceneSchema.nullable(),
  recent: period.nullable(),
  baseline: period.nullable(),
  pairedCoverage: z.number().min(0).max(100),
  woodyAssessablePercent: z.number().min(0).max(100),
  bareAssessablePercent: z.number().min(0).max(100),
  woodyCoverLossHa: z.number().nonnegative().nullable(),
  newBareGroundHa: z.number().nonnegative().nullable(),
  tiles: z.object({ latest: tile, baseline: tile.nullable(), change: tile.nullable() }).nullable(),
  tileExpiresAt: z.string().datetime().nullable(),
});
export type EarthResult = z.infer<typeof earthResultSchema>;
export type EarthScene = z.infer<typeof earthSceneSchema>;

export const EARTH_DRAFT_STORAGE = "verdatrace.earth-inspection.v1";
export const earthInspectionDraftSchema = z.object({
  evidenceId: z.string().uuid(),
  instruction: z.string().min(1).max(2000),
});

export function buildEarthInspectionDraft(result: EarthResult, focus: "both" | "woody" | "bare") {
  const recentDate = result.latest?.date.slice(0, 10);
  const signal = focus === "woody" ? "possible woody-cover decline" : focus === "bare" ? "possible expansion of bare ground" : "possible woody-cover decline and expansion of bare ground";
  const describeArea = (ha: number | null) => ha === null ? "insufficient confidence" : `${ha.toFixed(2)} ha`;
  const observations = result.status === "measured" && result.baseline
    ? `Review ${signal} against the same-season baseline ${result.baseline.start} to ${result.baseline.endExclusive} (end exclusive). Joint usable coverage: ${result.pairedCoverage.toFixed(1)}%. Possible woody-cover decline: ${describeArea(result.woodyCoverLossHa)}. Possible new bare ground: ${describeArea(result.newBareGroundHa)}.`
    : "The satellite evidence is inconclusive. Check parcel coverage and request additional imagery or field observations.";
  return earthInspectionDraftSchema.parse({
    evidenceId: result.id,
    instruction: [
      `Prepare a field inspection for ${earthParcel.name}, ${earthParcel.location} (${earthParcel.projectId}).`,
      recentDate ? `Latest usable observation: ${recentDate} (Dynamic World scene ${result.latest?.id}). ${observations}` : observations,
      `Review ${earthParcel.clause}. Confirm plantation progress and ground cover in the field, and attach dated, georeferenced notes or photos. Treat satellite classifications as review signals.`,
      `Source: ${earthParcel.sourceUrl}\nApproval: ${earthParcel.approvalUrl}\nEvidence refresh: ${result.id} (${result.methodVersion})`,
    ].join("\n\n"),
  });
}
