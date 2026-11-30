import { getNetlifyDatabase } from "./database";
import { earthParcel } from "./earth-intelligence";
import { earthWatchEvidenceSchema, earthWatchlistSchema, type EarthWatchStatus, type EarthWatchlist } from "./earth-watchlist";

const parcelKey = "karnapur-498-2:" + earthParcel.sourceFileSha256;
const sixHours = 6 * 60 * 60 * 1000;

function isoTimestamp(value: string | number) {
  return new Date(Number(value)).toISOString();
}

export async function readEarthWatchlist(): Promise<EarthWatchlist> {
  const db = await getNetlifyDatabase();
  if (!db) return { lastCheck: null, observations: [] };
  const [[last], entries] = await Promise.all([
    db.sql<{ checked_at: string | number; next_check_at: string | number; status: string }>`
      SELECT checked_at, next_check_at, status
      FROM earth_watchlist_checks WHERE parcel_key = ${parcelKey}
    `,
    db.sql<{ detected_at: string | number; is_initial: boolean; evidence: unknown }>`
      SELECT detected_at, is_initial, evidence FROM earth_watchlist_observations
      WHERE parcel_key = ${parcelKey}
      ORDER BY acquired_at DESC, scene_id LIMIT 12
    `,
  ]);
  return earthWatchlistSchema.parse({
    lastCheck: last ? { checkedAt: isoTimestamp(last.checked_at), nextCheckAt: isoTimestamp(last.next_check_at), status: last.status } : null,
    observations: entries.map((entry) => ({
      detectedAt: isoTimestamp(entry.detected_at), isInitial: entry.is_initial,
      evidence: typeof entry.evidence === "string" ? JSON.parse(entry.evidence) : entry.evidence,
    })),
  });
}

export async function checkEarthWatchlist(nextRun?: string) {
  const db = await getNetlifyDatabase();
  if (!db) throw new Error("The scheduled parcel watchlist requires durable storage.");
  const started = Date.now();
  const scheduled = nextRun ? Date.parse(nextRun) : NaN;
  const nextCheck = scheduled > started ? scheduled : (Math.floor(started / sixHours) + 1) * sixHours;

  async function recordCheck(status: EarthWatchStatus) {
    await db!.sql`
      INSERT INTO earth_watchlist_checks (parcel_key, checked_at, next_check_at, status)
      VALUES (${parcelKey}, ${started}, ${nextCheck}, ${status})
      ON CONFLICT (parcel_key) DO UPDATE
      SET checked_at = EXCLUDED.checked_at, next_check_at = EXCLUDED.next_check_at, status = EXCLUDED.status
      WHERE earth_watchlist_checks.checked_at <= EXCLUDED.checked_at
    `;
  }

  try {
    const { scanEarthObservations } = await import("./earth-engine");
    const scan = await scanEarthObservations(new Date(started));
    if (scan.eligible.length === 0) {
      await recordCheck("no_usable");
      return { status: "no_usable", recorded: 0 };
    }
    const earliest = Date.parse(scan.eligible.at(-1)!.date);
    const known = await db.sql<{ scene_id: string; acquired_at: number | string; is_initial: boolean }>`
      SELECT scene_id, acquired_at, is_initial FROM earth_watchlist_observations
      WHERE parcel_key = ${parcelKey} AND (is_initial OR acquired_at >= ${earliest})
    `;
    const initial = known.find((row) => row.is_initial);
    const knownIds = new Set(known.map((observation) => observation.scene_id));
    const candidates = initial
      ? scan.eligible.filter((scene) => Date.parse(scene.date) >= Number(initial.acquired_at) && !knownIds.has(scene.id)).reverse().slice(0, 2)
      : scan.eligible.slice(0, 1);
    let recorded = 0;
    for (const scene of candidates) {
      // Leave time for durable writes before Netlify's scheduled invocation limit.
      if (recorded && Date.now() - started > 16_000) break;
      const evidence = earthWatchEvidenceSchema.parse(await scan.compare(scene, false));
      const rows = await db.sql<{ scene_id: string }>`
        INSERT INTO earth_watchlist_observations (parcel_key, scene_id, acquired_at, detected_at, is_initial, evidence)
        VALUES (${parcelKey}, ${scene.id}, ${Date.parse(scene.date)}, ${Date.now()}, ${!initial}, ${JSON.stringify(evidence)}::jsonb)
        ON CONFLICT DO NOTHING RETURNING scene_id
      `;
      recorded += rows.length;
    }
    const status = recorded ? "recorded" : "no_new";
    await recordCheck(status);
    return { status, recorded };
  } catch (error) {
    try {
      await recordCheck("error");
    } catch (storageError) {
      console.error("Could not save the Earth watchlist check status", storageError);
    }
    throw error;
  }
}
