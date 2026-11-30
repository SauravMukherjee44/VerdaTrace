import { NextResponse } from "next/server";
import { adminAuthConfigured, readAdminSession } from "@/lib/admin-auth";

import { publicAnalysisHourlyLimit } from "@/lib/usage-limits";

export const runtime = "edge";

export async function GET(request: Request) {
  const session = await readAdminSession(request);
  return NextResponse.json(
    {
      configured: adminAuthConfigured(),
      authenticated: Boolean(session),
      role: session ? "admin" : "demo",
      displayName: session ? "Admin reviewer" : "Demo reviewer",
      rateLimit: session ? "unlimited" : `${publicAnalysisHourlyLimit} per hour`,
    },
    { headers: { "cache-control": "no-store" } },
  );
}

