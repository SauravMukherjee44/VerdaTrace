import { NextResponse } from "next/server";
import { readEarthWatchlist } from "@/lib/earth-watchlist-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const headers = { "cache-control": "no-store" };
  try {
    return NextResponse.json(await readEarthWatchlist(), { headers });
  } catch (error) {
    console.error("Could not read the Earth Intelligence watchlist", error);
    return NextResponse.json({ error: "Scheduled watch data is unavailable." }, { status: 503, headers });
  }
}
