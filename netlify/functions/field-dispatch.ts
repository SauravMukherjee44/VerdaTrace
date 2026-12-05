import type { Config } from "@netlify/functions";
import { dispatchFieldRun, pendingFieldDispatches } from "../../lib/field-inspection-store";

export default async function handler() {
  if (process.env.VERDATRACE_FIELD_INSPECTION !== "true") return new Response(null, { status: 204 });
  const pending = await pendingFieldDispatches();
  const results = await Promise.allSettled(pending.map(({ run_id, owner_id }) => dispatchFieldRun(run_id, owner_id)));
  return Response.json({ attempted: results.length, failed: results.filter((result) => result.status === "rejected").length });
}

export const config: Config = { schedule: "* * * * *" };
