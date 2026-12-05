import { SignJWT } from "jose";
import { NextResponse } from "next/server";
import { readWorkflowIdentity } from "@/lib/workflow-auth";
import { checkVoiceRateLimit, rateLimitHeaders } from "@/lib/rate-limit";

export async function POST(request: Request) {
  const secret = process.env.VERDATRACE_VOICE_TICKET_SECRET;
  if (!process.env.VERDATRACE_VOICE_URL || !secret || secret.length < 32) {
    return NextResponse.json({ error: "Voice Review is unavailable." }, { status: 503 });
  }
  // The browser sends Origin on its JSON POST. Match the public host behind the proxy.
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  const protocol = request.headers.get("x-forwarded-proto") ?? new URL(request.url).protocol.slice(0, -1);
  const origin = request.headers.get("origin");
  if (!host || !origin || origin !== protocol + "://" + host) {
    return NextResponse.json({ error: "This page cannot open a voice session." }, { status: 403 });
  }
  const body = await request.json().catch(() => null);
  const product = body?.product;
  if (product !== "case" && product !== "spatial" && product !== "workflow" && product !== "earth") {
    return NextResponse.json({ error: "Choose a supported workspace." }, { status: 400 });
  }
  const limit = await checkVoiceRateLimit(request);
  const headers = rateLimitHeaders(limit);
  if (!limit.allowed) {
    const minutes = Math.ceil(limit.retryAfterSeconds / 60);
    return NextResponse.json(
      { error: `Voice Review has reached its hourly session limit. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.` },
      { status: 429, headers: { ...headers, "retry-after": String(limit.retryAfterSeconds) } },
    );
  }
  const field = product === "earth" && process.env.VERDATRACE_FIELD_INSPECTION === "true";
  const officer = field ? await readWorkflowIdentity(request, false) : null;
  const ticket = await new SignJWT({ origin, product, field, officer: officer?.sub ?? null, officerExpires: officer?.exp ?? null })
    .setProtectedHeader({ alg: "HS256" })
    .setAudience("verdatrace-voice")
    .setJti(crypto.randomUUID())
    .setExpirationTime("1m")
    .sign(new TextEncoder().encode(secret));
  return NextResponse.json({ ticket }, { headers });
}
