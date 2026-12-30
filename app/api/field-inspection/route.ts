import { createRemoteJWKSet, jwtVerify } from "jose";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readFieldEvidence } from "@/lib/field-evidence";
import { fieldReportInput } from "@/lib/field-inspection";
import { decideFieldRun, dispatchFieldRun, findFieldDraft, lookupFieldRun, recoverViewedReport, saveFieldDraft, submitFieldDraft } from "@/lib/field-inspection-store";
import { readWorkflowIdentity } from "@/lib/workflow-auth";
import { checkWorkflowRateLimit } from "@/lib/rate-limit";
import { alphaComparison, alphaSelectionSchema } from "@/lib/alphaearth";
import { alphaEnabled, readAlphaSnapshot } from "@/lib/alphaearth-store";
import { earthParcel } from "@/lib/earth-intelligence";

export const runtime = "nodejs";
const googleKeys = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"));
const headers = { "cache-control": "no-store" };
const reply = (data: unknown, status = 200) => NextResponse.json(data, { headers, status });
const fail = (error: string, status: number) => reply({ error }, status);
const requestSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("draft"), id: z.uuid() }),
  z.object({ action: z.literal("save"), id: z.uuid(), version: z.number().int().nonnegative(), report: fieldReportInput }),
  z.object({ action: z.literal("attach"), id: z.uuid(), version: z.number().int().positive(), selection: alphaSelectionSchema.nullable() }),
  z.object({ action: z.literal("submit"), id: z.uuid(), version: z.number().int().positive() }),
]);
const decisionSchema = z.object({ decision: z.enum(["approve", "reject"]), rationale: z.string().trim().min(3).max(1000) });

function enabled() { return process.env.VERDATRACE_FIELD_INSPECTION === "true"; }
function canReview(email: string) {
  return (process.env.VERDATRACE_FIELD_REVIEWERS ?? "").split(",").some((entry) => entry.trim().toLowerCase() === email.toLowerCase());
}

export async function GET(request: Request) {
  if (!enabled()) return fail("Field inspection is unavailable.", 404);
  const runId = new URL(request.url).searchParams.get("run");
  try {
    if (!runId) return reply(await readFieldEvidence());
    if (!z.uuid().safeParse(runId).success) return fail("Report not found.", 404);
    const runtime = process.env.VERDATRACE_FIELD_AGENT_IDENTITY;
    const agentToken = request.headers.get("authorization")?.match(/^Bearer (.+)$/)?.[1];
    const namedReviewer = request.headers.get("x-verdatrace-reviewer");
    if (runtime && agentToken && namedReviewer && canReview(namedReviewer)) {
      const agent = await jwtVerify(agentToken, googleKeys, {
        issuer: ["https://accounts.google.com", "accounts.google.com"],
        audience: new URL("/api/field-inspection", process.env.VERDATRACE_FIELD_PUBLIC_ORIGIN ?? "https://verdatrace.com").href,
        algorithms: ["RS256"],
      }).catch(() => null);
      if (agent?.payload.email === runtime && agent.payload.email_verified === true) {
        const saved = await lookupFieldRun(runId);
        if (!saved) return fail("Report not found.", 404);
        const record = await recoverViewedReport(saved);
        return reply({ status: record.run.status, reviewDecision: record.approval?.decision ?? null, version: record.row.version });
      }
    }
    const identity = await readWorkflowIdentity(request, false);
    if (!identity) return fail("Sign in to open this report.", 401);
    const saved = await lookupFieldRun(runId);
    if (!saved || (identity.sub !== saved.run.ownerId && !canReview(identity.email))) return fail("Report not found.", 404);
    const result = await recoverViewedReport(saved);
    return reply({
      draft: result.row.draft, version: result.row.version, status: result.run.status,
      approval: result.approval, canDecide: canReview(identity.email) && identity.sub !== result.run.ownerId && result.run.status === "needs_review",
      csrf: identity.csrf,
    });
  } catch {
    return fail("Field evidence or report storage is unavailable.", 503);
  }
}

export async function POST(request: Request) {
  if (!enabled()) return fail("Field inspection is unavailable.", 404);
  const body = await request.json().catch(() => null);
  const runId = new URL(request.url).searchParams.get("run");
  try {
    if (runId) {
      const reviewer = await readWorkflowIdentity(request, false);
      if (!reviewer || !canReview(reviewer.email) || request.headers.get("x-csrf-token") !== reviewer.csrf) return fail("A designated reviewer must sign in.", 403);
      const input = decisionSchema.safeParse(body);
      if (!input.success || !z.uuid().safeParse(runId).success) return fail("Provide a valid review decision and reason.", 400);
      const result = await lookupFieldRun(runId);
      if (!result || result.run.ownerId === reviewer.sub) return fail("A separate reviewer must decide this report.", 403);
      if (!await decideFieldRun(result, reviewer.sub, input.data.decision, input.data.rationale)) return fail("This report is no longer awaiting review.", 409);
      return reply({ decision: input.data.decision });
    }
    const input = requestSchema.safeParse(body);
    if (!input.success) return fail("Provide a valid inspection action.", 400);
    const secret = process.env.VERDATRACE_VOICE_TICKET_SECRET;
    const token = request.headers.get("authorization")?.match(/^Bearer (.+)$/)?.[1];
    if (!secret || !token) return fail("Start a signed-in field session.", 401);
    const { payload } = await jwtVerify(token, new TextEncoder().encode(secret), {
      audience: "verdatrace-field-gateway", algorithms: ["HS256"], maxTokenAge: "30 seconds",
    }).catch(() => ({ payload: null }));
    if (!payload?.sub || payload.action !== input.data.action || payload.draft !== input.data.id) return fail("Start a signed-in field session.", 401);
    const owner = payload.sub;
    const data = input.data;
    if (data.action === "draft") {
      const row = await findFieldDraft(data.id, owner);
      return reply({ draft: row?.draft, version: row?.version ?? 0, runId: row?.run_id });
    }
    if (data.action === "save") {
      const previous = data.version > 0 ? await findFieldDraft(data.id, owner) : null;
      if (data.version > 0 && (!previous || previous.version !== data.version || previous.run_id)) {
        return fail("The draft changed. Reconnect to load its latest version.", 409);
      }
      const evidence = previous?.draft ?? await readFieldEvidence();
      const row = await saveFieldDraft(data.id, owner, data.version, {
        ...data.report, clearance: evidence.clearance, satellite: evidence.satellite,
        alphaComparison: previous?.draft.alphaComparison,
      });
      return row ? reply({ draft: row.draft, version: row.version }) : fail("The draft changed. Reconnect to load its latest version.", 409);
    }
    if (data.action === "attach") {
      const previous = await findFieldDraft(data.id, owner);
      if (!previous || previous.version !== data.version || previous.run_id) {
        return fail("Open the current editable inspection draft.", 409);
      }
      let attachment;
      if (data.selection) {
        if (!alphaEnabled()) return fail("The AlphaEarth research pilot is unavailable.", 404);
        const { snapshotId, year, areaId } = data.selection;
        const snapshot = await readAlphaSnapshot(snapshotId);
        if (!snapshot || snapshot.projectId !== earthParcel.projectId || snapshot.boundaryFingerprint !== earthParcel.sourceFileSha256) {
          return fail("This comparison does not match the inspection parcel.", 404);
        }
        attachment = alphaComparison(snapshot, year, areaId);
        if (!attachment || attachment.parcelDistance === null) return fail("Choose a year and area with usable comparison data.", 422);
      }
      const row = await saveFieldDraft(data.id, owner, data.version, {
        ...previous.draft, alphaComparison: attachment ?? undefined,
      });
      return row ? reply({ draft: row.draft, version: row.version }) : fail("The draft changed. Reconnect to load its latest version.", 409);
    }
    const row = await findFieldDraft(data.id, owner);
    if (!row || row.version !== data.version) return fail("Read back the current draft before sending it.", 409);
    if (!row.run_id) {
      const rate = await checkWorkflowRateLimit(request, owner);
      if (!rate.allowed) return fail("The hourly inspection limit has been reached.", 429);
    }
    const id = await submitFieldDraft(row);
    if (!id) return fail("The draft changed before submission.", 409);
    const queued = await dispatchFieldRun(id, owner).then(() => true, () => false);
    return reply({ runId: id, status: queued ? "queued" : "retry_pending" }, 202);
  } catch {
    return fail("Field inspection storage or dispatch is unavailable.", 503);
  }
}
