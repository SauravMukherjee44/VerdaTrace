import { getNetlifyDatabase } from "./database";
import { earthResultSchema, type EarthResult } from "./earth-intelligence";
import { readEarthWatchlist } from "./earth-watchlist-store";
import { fieldClearance, fieldSatelliteSchema } from "./field-inspection";

export async function saveFieldComparison(result: EarthResult) {
  if (!result.latest) return;
  const db = await getNetlifyDatabase();
  if (!db) return;
  const timestamp = Date.parse(result.checkedAt);
  await db.sql`
    INSERT INTO field_satellite_evidence (parcel_key, checked_at, comparison)
    VALUES (${fieldClearance.projectId}, ${timestamp}, ${JSON.stringify(result)}::jsonb)
    ON CONFLICT (parcel_key) DO UPDATE SET checked_at = EXCLUDED.checked_at, comparison = EXCLUDED.comparison
    WHERE field_satellite_evidence.checked_at <= EXCLUDED.checked_at
  `;
}

export async function readFieldEvidence() {
  const db = await getNetlifyDatabase();
  const rows = db ? await db.sql<{ comparison: unknown }>`
    SELECT comparison FROM field_satellite_evidence WHERE parcel_key = ${fieldClearance.projectId}
  ` : [];
  const cached = earthResultSchema.safeParse(rows[0]?.comparison);
  const watch = await readEarthWatchlist();
  const observation = watch.observations[0]?.evidence;
  const age = (entry: { latest: { date: string } | null } | undefined) => Date.parse(entry?.latest?.date ?? "") || 0;
  const useCached = cached.success && age(cached.data) >= age(observation);
  const candidate = useCached ? cached.data : observation && { ...observation, checkedAt: watch.lastCheck?.checkedAt ?? null };
  const satellite = fieldSatelliteSchema.safeParse(candidate);
  return {
    clearance: fieldClearance,
    satellite: satellite.success ? satellite.data : null,
    comparison: useCached ? cached.data : null,
    watchStatus: watch.lastCheck?.status ?? null,
  };
}
