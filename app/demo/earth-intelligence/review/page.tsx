import { notFound } from "next/navigation";
import { SiteHeader, SiteFooter } from "../../../SiteHeader";
import { FieldReview } from "./FieldReview";
import "../earth-intelligence.css";

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: Promise<{ run?: string }> }) {
  if (process.env.VERDATRACE_FIELD_INSPECTION !== "true") notFound();
  const { run } = await searchParams;
  return <><SiteHeader demoContext /><main className="field-review">
    <a href="/demo/earth-intelligence">Earth Intelligence</a>
    <h1>Karnapur inspection report</h1>
    <FieldReview runId={run ?? ""} />
  </main><SiteFooter /></>;
}
