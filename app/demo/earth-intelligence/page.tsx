import type { Metadata } from "next";
import { SiteFooter, SiteHeader } from "../../SiteHeader";
import { EarthIntelligence } from "./EarthIntelligence";
import "../demo-products.css";
import "./earth-intelligence.css";
import { alphaEnabled } from "@/lib/alphaearth-store";
import { alphaSelectionSchema } from "@/lib/alphaearth";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Earth Intelligence | VerdaTrace",
  description: "Refresh satellite observations, compare same-season land-cover evidence and draft a field inspection for Karnapur, Odisha.",
};

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const query = await searchParams;
  const selection = alphaSelectionSchema.safeParse({ snapshotId: query.alphaSnapshot, year: Number(query.alphaYear), areaId: query.alphaArea });
  return <>
    <SiteHeader demoContext />
    <main className="earth-page">
      <EarthIntelligence fieldInspection={process.env.VERDATRACE_FIELD_INSPECTION === "true"} voiceGateway={process.env.VERDATRACE_VOICE_URL} voiceRequiresTicket={Boolean(process.env.VERDATRACE_VOICE_TICKET_SECRET)}
        alphaPilot={alphaEnabled()} alphaSelection={selection.success ? selection.data : undefined} />
    </main>
    <SiteFooter />
  </>;
}
