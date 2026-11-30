import type { Metadata } from "next";
import { workflowAuthConfigured } from "@/lib/workflow-auth";
import { SiteFooter, SiteHeader } from "../../SiteHeader";
import { WorkflowOrchestrator } from "../../WorkflowOrchestrator";

import "../demo-products.css";
import "./workflow-workspace.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Workflow Orchestrator | VerdaTrace" };

export default function Page() {
  return (
    <>
      <SiteHeader demoContext />
      <main className="demo-page">
        <WorkflowOrchestrator
          customRunsConfigured={workflowAuthConfigured()}
          voiceGateway={process.env.VERDATRACE_VOICE_URL}
          voiceRequiresTicket={Boolean(process.env.VERDATRACE_VOICE_TICKET_SECRET)}
        />
      </main>
      <SiteFooter />
    </>
  );
}
