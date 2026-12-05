import type { Metadata } from "next";
import { SiteFooter, SiteHeader } from "../../SiteHeader";
import { EarthIntelligence } from "./EarthIntelligence";
import "../demo-products.css";
import "./earth-intelligence.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Earth Intelligence | VerdaTrace",
  description: "Refresh satellite observations, compare same-season land-cover evidence and draft a field inspection for Karnapur, Odisha.",
};

export default function Page() {
  return <>
    <SiteHeader demoContext />
    <main className="earth-page">
      <EarthIntelligence fieldInspection={process.env.VERDATRACE_FIELD_INSPECTION === "true"} voiceGateway={process.env.VERDATRACE_VOICE_URL} voiceRequiresTicket={Boolean(process.env.VERDATRACE_VOICE_TICKET_SECRET)} />
    </main>
    <SiteFooter />
  </>;
}
