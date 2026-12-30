import { deliverForReview } from "./field-delivery";
import type { z } from "zod";
import { getNetlifyDatabase } from "./database";
import { fieldClearance, fieldInspectionTemplate, type fieldReportInput, type fieldSatelliteSchema } from "./field-inspection";
import { dispatchWorkflow } from "./workflow-dispatch";
import { createQueuedWorkflowRun, workflowRunSchema } from "./workflow";
import type { AlphaAttachment } from "./alphaearth";

export type FieldDraft = z.infer<typeof fieldReportInput> & {
  clearance: typeof fieldClearance;
  satellite: z.infer<typeof fieldSatelliteSchema> | null;
  alphaComparison?: AlphaAttachment;
};

type Row = { id: string; owner_id: string; version: number; draft: FieldDraft; run_id: string | null };

async function database() {
  const db = await getNetlifyDatabase();
  if (!db) throw new Error("FIELD_STORAGE_UNAVAILABLE");
  return db;
}

export async function findFieldDraft(id: string, owner: string) {
  const db = await database();
  const [row] = await db.sql<Row>`SELECT * FROM field_inspections WHERE id = ${id} AND owner_id = ${owner}`;
  return row ?? null;
}

export async function saveFieldDraft(id: string, owner: string, previous: number, draft: FieldDraft) {
  const db = await database();
  const data = JSON.stringify(draft);
  const [row] = previous === 0
    ? await db.sql<Row>`INSERT INTO field_inspections (id, owner_id, version, draft)
        VALUES (${id}, ${owner}, 1, ${data}::jsonb) ON CONFLICT DO NOTHING RETURNING *`
    : await db.sql<Row>`UPDATE field_inspections SET draft = ${data}::jsonb, version = version + 1
        WHERE id = ${id} AND owner_id = ${owner} AND version = ${previous} AND run_id IS NULL RETURNING *`;
  return row ?? null;
}

export async function submitFieldDraft(row: Row) {
  const db = await database();
  if (row.run_id) return row.run_id;
  const run = createQueuedWorkflowRun({
    ownerId: row.owner_id, projectId: fieldClearance.projectId, projectName: fieldClearance.parcel,
    template: fieldInspectionTemplate, instruction: row.draft.observation,
  });
  const stamp = Date.now();
  const [created] = await db.sql<{ id: string }>`
    WITH claimed AS (
      UPDATE field_inspections SET run_id = ${run.id}
      WHERE id = ${row.id} AND owner_id = ${row.owner_id} AND version = ${row.version} AND run_id IS NULL RETURNING id
    )
    INSERT INTO workflow_runs (id, owner_id, project_id, template_id, status, run_json, created_at, updated_at)
    SELECT ${run.id}, ${run.ownerId}, ${run.projectId}, ${run.templateId}, ${run.status}, ${JSON.stringify(run)}, ${stamp}, ${stamp}
    FROM claimed RETURNING id
  `;
  const current = created ? null : await findFieldDraft(row.id, row.owner_id);
  return created?.id ?? (current?.version === row.version ? current.run_id : null);
}

export async function dispatchFieldRun(runId: string, owner: string) {
  const db = await database();
  const now = Date.now();
  const [claim] = await db.sql<{ run_id: string }>`
    UPDATE field_inspections SET dispatch_after = ${now + 60_000}
    WHERE run_id = ${runId} AND owner_id = ${owner} AND dispatched_at IS NULL AND dispatch_after <= ${now}
    RETURNING run_id
  `;
  if (!claim) return;
  try {
    await deliverForReview(
      () => dispatchWorkflow("verdatrace:workflow-start", { runId, ownerId: owner, fieldInspection: true }),
      () => prepareFieldReview(runId, owner),
    );
    await markFieldDispatched(runId);
  } catch (error) {
    await db.sql`UPDATE field_inspections SET dispatch_after = ${Date.now() + 5_000} WHERE run_id = ${runId} AND dispatched_at IS NULL`;
    throw error;
  }
}

export async function markFieldDispatched(runId: string) {
  const db = await database();
  await db.sql`UPDATE field_inspections SET dispatched_at = ${Date.now()} WHERE run_id = ${runId}`;
}

export async function pendingFieldDispatches() {
  const db = await database();
  const now = Date.now();
  return db.sql<{ run_id: string; owner_id: string }>`
    SELECT run_id, owner_id FROM field_inspections
    WHERE run_id IS NOT NULL AND dispatched_at IS NULL AND dispatch_after <= ${now} LIMIT 10
  `;
}

export async function lookupFieldRun(runId: string) {
  const db = await database();
  const [row] = await db.sql<Row & { run_json: string }>`
    SELECT f.*, w.run_json FROM field_inspections f JOIN workflow_runs w ON w.id = f.run_id
    WHERE f.run_id = ${runId}
  `;
  if (!row) return null;
  const run = workflowRunSchema.parse(JSON.parse(row.run_json));
  const [approval] = await db.sql<{ decision: string; rationale: string }>`
    SELECT decision, rationale FROM workflow_approvals WHERE run_id = ${runId} AND step_id = 'field-review'
    ORDER BY created_at DESC LIMIT 1
  `;
  return { row, run, approval: approval ?? null };
}

export async function decideFieldRun(record: NonNullable<Awaited<ReturnType<typeof lookupFieldRun>>>, reviewer: string, decision: "approve" | "reject", rationale: string) {
  const { row, run } = record;
  const step = run.steps.find((item) => item.id === "field-review");
  if (!step || run.status !== "needs_review" || reviewer === run.ownerId) return false;
  const now = Date.now();
  run.finishedAt = new Date(now).toISOString();
  run.currentStepId = null;
  run.status = decision === "approve" ? "completed" : "failed";
  run.workspaceVersion = decision === "approve" ? 1 : 0;
  step.status = decision === "approve" ? "completed" : "failed";
  step.finishedAt = run.finishedAt;
  step.outputSummary = rationale;
  const db = await database();
  const [changed] = await db.sql<{ id: string }>`
    WITH decided AS (
      UPDATE workflow_runs SET status = ${run.status}, run_json = ${JSON.stringify(run)}, updated_at = ${now}
      WHERE id = ${run.id} AND status = 'needs_review' RETURNING id
    )
    INSERT INTO workflow_approvals (id, run_id, step_id, actor_id, decision, rationale, proposed_changes, resulting_workspace_version, created_at)
    SELECT ${crypto.randomUUID()}, id, 'field-review', ${reviewer}, ${decision}, ${rationale}, ${JSON.stringify([row.draft.observation])}, ${run.workspaceVersion}, ${now}
    FROM decided RETURNING id
  `;
  return Boolean(changed);
}

export async function prepareFieldReview(runId: string, owner: string) {
  const record = await lookupFieldRun(runId);
  if (!record || record.run.ownerId !== owner) return;
  const { run } = record;
  if (run.status !== "queued" && run.status !== "running") return;

  const now = Date.now();
  const timestamp = new Date(now).toISOString();
  const report = run.steps.find((step) => step.id === "field-report");
  const review = run.steps.find((step) => step.id === "field-review");
  if (!report || !review) throw new Error("FIELD_STEPS_UNAVAILABLE");
  report.status = "completed";
  report.startedAt ??= timestamp;
  report.finishedAt = timestamp;
  report.itemCount = 1;
  report.outputSummary = "Confirmed field observation and source evidence attached.";
  report.outputRef = "/demo/earth-intelligence/review?run=" + run.id;
  review.status = "needs_review";
  review.startedAt = timestamp;
  review.outputSummary = "A separate reviewer must approve or reject this inspection.";
  run.startedAt ??= timestamp;
  run.currentStepId = review.id;
  run.status = "needs_review";
  const db = await database();
  await db.sql`
    WITH advanced AS (
      UPDATE workflow_runs SET status = 'needs_review', run_json = ${JSON.stringify(run)}, updated_at = ${now}
      WHERE id = ${run.id} AND owner_id = ${owner} AND status IN ('queued', 'running') RETURNING id
    )
    UPDATE field_inspections SET dispatched_at = COALESCE(dispatched_at, ${now})
    WHERE run_id IN (SELECT id FROM advanced)
  `;
}

export async function stalledFieldRuns() {
  const db = await database();
  return db.sql<{ run_id: string; owner_id: string }>`
    SELECT f.run_id, f.owner_id FROM field_inspections f JOIN workflow_runs w ON f.run_id = w.id
    WHERE f.dispatched_at IS NOT NULL AND w.status IN ('queued', 'running') AND w.updated_at < ${Date.now() - 45_000}
    ORDER BY w.updated_at LIMIT 3
  `;
}
