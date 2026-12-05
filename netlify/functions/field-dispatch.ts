import type { Config } from "@netlify/functions";
import { claimFieldWorker, dispatchFieldRun, markFieldDispatched, pendingFieldDispatches } from "../../lib/field-inspection-store";

import { executeWorkflowRun } from "../../lib/workflow-engine";

export default async function handler() {
  if (process.env.VERDATRACE_FIELD_INSPECTION !== "true") return new Response(null, { status: 204 });
  const pending = await pendingFieldDispatches();
  const results = await Promise.allSettled(pending.slice(0, 3).map(async ({ run_id, owner_id }) => {
    try {
      await dispatchFieldRun(run_id, owner_id);
    } catch {
      const eventId = "field-scheduled-" + run_id;
      if (await claimFieldWorker(run_id, owner_id, eventId)) {
        await executeWorkflowRun(run_id, owner_id, (_stepId, run) => run());
        await markFieldDispatched(run_id);
      }
    }
  }));
  return Response.json({ attempted: results.length, failed: results.filter((result) => result.status === "rejected").length });
}

export const config: Config = { schedule: "* * * * *" };
