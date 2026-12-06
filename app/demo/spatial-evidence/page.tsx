import type { Metadata } from "next";
import { CanopyApp } from "../../CanopyApp";

import "../demo-products.css";
import "../product-workspaces.css";

export const metadata: Metadata = { title: "Spatial Evidence | VerdaTrace" };
export const dynamic = "force-dynamic";

export default function Page() {
  return <CanopyApp product="spatial" voiceGateway={process.env.VERDATRACE_VOICE_URL} voiceRequiresTicket={Boolean(process.env.VERDATRACE_VOICE_TICKET_SECRET)} />;
}
