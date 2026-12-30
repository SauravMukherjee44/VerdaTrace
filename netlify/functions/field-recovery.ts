import type { Config } from "@netlify/functions";
import { dispatchFieldRun, pendingFieldDispatches, prepareFieldReview, stalledFieldRuns } from "../../lib/field-inspection-store";

export default async function handler() {
  if (process.env.VERDATRACE_FIELD_INSPECTION !== "true") return new Response(null, { status: 204 });
  const pending = await pendingFieldDispatches();
  const dispatched = await Promise.allSettled(pending.map(({ run_id, owner_id }) => dispatchFieldRun(run_id, owner_id)));
  const stalled = await stalledFieldRuns();
  const advanced = await Promise.allSettled(stalled.map(({ run_id, owner_id }) => prepareFieldReview(run_id, owner_id)));
  const failures = [...dispatched, ...advanced].filter((result) => result.status === "rejected").length;
  if (failures) console.error("Field recovery actions failed and will be retried", failures);
  return Response.json({ dispatches: pending.length, stalled: stalled.length, failures });
}

// Only a backstop for interrupted submissions and exhausted queue retries.
// Share the Earth watchlist wake window so inactive Postgres can sleep.
export const config: Config = { schedule: "0 */6 * * *" };
