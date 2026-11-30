import { z } from "zod";
import { earthResultSchema, earthSceneSchema } from "./earth-intelligence";

export const earthWatchEvidenceSchema = earthResultSchema.pick({
  id: true, status: true, recent: true, baseline: true, pairedCoverage: true,
  woodyAssessablePercent: true, bareAssessablePercent: true, woodyCoverLossHa: true, newBareGroundHa: true,
}).extend({ latest: earthSceneSchema, methodVersion: z.string().min(1) });

export const earthWatchStatusSchema = z.enum(["recorded", "no_new", "no_usable", "error"]);
export type EarthWatchStatus = z.infer<typeof earthWatchStatusSchema>;

export const earthWatchlistSchema = z.object({
  lastCheck: z.object({
    checkedAt: z.string().datetime(),
    nextCheckAt: z.string().datetime(),
    status: earthWatchStatusSchema,
  }).nullable(),
  observations: z.array(z.object({
    detectedAt: z.string().datetime(),
    isInitial: z.boolean(),
    evidence: earthWatchEvidenceSchema,
  })),
});

export type EarthWatchlist = z.infer<typeof earthWatchlistSchema>;
