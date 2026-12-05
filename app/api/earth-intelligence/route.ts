import { NextResponse } from "next/server";
import { isEarthEngineConfigured, refreshEarthIntelligence } from "@/lib/earth-engine";
import { earthResultSchema, type EarthResult } from "@/lib/earth-intelligence";
import { saveFieldComparison } from "@/lib/field-evidence";
import { checkSpatialRateLimit, rateLimitHeaders } from "@/lib/rate-limit";

export const runtime = "nodejs";

let pending: Promise<EarthResult> | undefined;

export async function POST(request: Request) {
  const limit = await checkSpatialRateLimit(request);
  const headers = { ...rateLimitHeaders(limit), "cache-control": "no-store" };
  if (!limit.allowed) {
    return NextResponse.json({ error: "The public Earth Engine refresh limit has been reached." }, {
      status: 429, headers: { ...headers, "retry-after": String(limit.retryAfterSeconds) },
    });
  }
  if (!isEarthEngineConfigured()) {
    return NextResponse.json({ error: "Live Earth Engine is unavailable on this deployment." }, { status: 503, headers });
  }
  try {
    pending ??= refreshEarthIntelligence().finally(() => { pending = undefined; });
    const result = earthResultSchema.parse(await pending);
    if (process.env.VERDATRACE_FIELD_INSPECTION === "true") {
      await saveFieldComparison(result).catch(() => console.error("Field satellite snapshot unavailable"));
    }
    return NextResponse.json(result, { headers });
  } catch (error) {
    console.error("Earth Intelligence refresh failed", error);
    return NextResponse.json({ error: "Earth Engine could not complete this refresh. Try again shortly." }, { status: 502, headers });
  }
}
