import { NextResponse } from "next/server";
import { checkEarthWatchlist, readEarthWatchlist } from "@/lib/earth-watchlist-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const headers = { "cache-control": "no-store" };
  try {
    return NextResponse.json(await readEarthWatchlist(), { headers });
  } catch (error) {
    console.error("Could not read the Earth Intelligence watchlist", error);
    return NextResponse.json({ error: "Saved watch data is unavailable." }, { status: 503, headers });
  }
}

// Only the explicit watchlist action can request an Earth Engine scan.
// The shared database lease limits scans across tabs and function instances.
export async function POST(request: Request) {
  const headers = { "cache-control": "no-store" };
  if (request.headers.get("x-parcel-action") !== "check" || request.headers.get("sec-fetch-site") === "cross-site") {
    return NextResponse.json({ error: "Use Check for new images on the parcel watchlist." }, { status: 403, headers });
  }
  try {
    const result = await checkEarthWatchlist();
    const feed = await readEarthWatchlist();
    return NextResponse.json({ ...feed, reused: result.status === "cached" }, { headers });
  } catch (error) {
    console.error("Parcel watchlist refresh failed", error);
    return NextResponse.json({ error: "Image check unavailable. You can still open saved observations." }, { status: 503, headers });
  }
}
