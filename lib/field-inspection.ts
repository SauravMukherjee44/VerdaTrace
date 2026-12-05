import { z } from "zod";
import { earthParcel, earthResultSchema } from "./earth-intelligence";
import { workflowTemplateSchema } from "./workflow";

export const fieldReportInput = z.object({
  location: z.string().trim().min(2).max(120),
  observation: z.string().trim().min(4).max(600),
  language: z.enum(["en-IN", "hi-IN"]),
  example: z.boolean().default(true),
});

export const fieldSatelliteSchema = earthResultSchema.pick({
  id: true, methodVersion: true, status: true, latest: true, baseline: true,
  pairedCoverage: true, woodyCoverLossHa: true, newBareGroundHa: true,
}).extend({ checkedAt: z.string().datetime().nullable() });

export const fieldInspectionTemplate = workflowTemplateSchema.parse({
  id: "karnapur-field-inspection",
  name: "Karnapur field inspection",
  description: "Attach the confirmed field report and hold it for a separate reviewer.",
  estimatedMinutes: 2,
  inputSummary: "Voice-confirmed inspection report with its clearance and satellite evidence.",
  steps: [
    { id: "field-report", kind: "report_generation", label: "Attach confirmed report", description: "Preserve the exact observation and its evidence.", outputTarget: "report" },
    { id: "field-review", kind: "workspace_approval", label: "Review inspection report", description: "Approve or reject the report and record a reason.", approvalRequired: true, dependsOn: ["field-report"] },
  ],
});

export const fieldClearance = {
  parcel: earthParcel.name,
  location: earthParcel.location,
  projectId: earthParcel.projectId,
  clause: earthParcel.clause,
  duty: earthParcel.duty,
  approvalUrl: earthParcel.approvalUrl,
  projectUrl: earthParcel.sourceUrl,
  mapUrl: "/demo/earth-intelligence#earth-map-panel",
};
