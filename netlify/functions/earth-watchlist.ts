import type { Config } from "@netlify/functions";
import { checkEarthWatchlist } from "../../lib/earth-watchlist-store";

export default async function handler(request: Request) {
  const body: unknown = await request.json().catch(() => null);
  const nextRun = body && typeof body === "object" && "next_run" in body && typeof body.next_run === "string"
    ? body.next_run
    : undefined;
  try {
    const result = await checkEarthWatchlist(nextRun);
    console.info("Karnapur watchlist", result);
    return Response.json(result);
  } catch (error) {
    console.error("Karnapur watchlist check failed", error);
    return Response.json({ error: "Karnapur watchlist could not check Earth Engine." }, { status: 502 });
  }
}

export const config: Config = { schedule: "0 */6 * * *" };
