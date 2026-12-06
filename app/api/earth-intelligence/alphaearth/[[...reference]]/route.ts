import { NextResponse } from "next/server";
import { alphaIdSchema } from "@/lib/alphaearth";
import { alphaEnabled, readAlphaImage, readAlphaSnapshot } from "@/lib/alphaearth-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ reference?: string[] }> }) {
  const query = new URL(request.url).searchParams;
  const parts = (await params).reference ?? [];
  const id = parts.length ? parts[0] : query.get("snapshot");
  const image = parts.length ? parts[1] : query.get("image");
  if (parts.length > 2 || (id && !alphaIdSchema.safeParse(id).success) || (image && (!id || !alphaIdSchema.safeParse(image).success))) {
    return NextResponse.json({ error: "Invalid comparison reference." }, { status: 400 });
  }
  if (!id && !alphaEnabled()) {
    return NextResponse.json({ error: "The AlphaEarth research pilot is unavailable." }, { status: 404 });
  }
  try {
    const snapshot = await readAlphaSnapshot(id ?? undefined);
    if (!snapshot) return NextResponse.json({ error: "No comparison snapshot is available." }, { status: 404 });
    const immutablePath = parts.length > 0;
    const headers: Record<string, string> = immutablePath
      ? { "cache-control": "public, max-age=31536000, immutable" }
      : { "cache-control": "no-store", "netlify-cdn-cache-control": "no-store" };
    if (!image) return NextResponse.json(snapshot, { headers: { ...headers, etag: `"${snapshot.id}"` } });
    if (!snapshot.sites.some((site) => site.years.some((period) => period.imagery === image))) {
      return NextResponse.json({ error: "Comparison image not found." }, { status: 404 });
    }
    const bytes = await readAlphaImage(snapshot.id, image);
    if (!bytes) return NextResponse.json({ error: "Comparison image unavailable." }, { status: 404 });
    return new Response(bytes, { headers: { ...headers, "content-type": "image/png" } });
  } catch (error) {
    console.error("AlphaEarth snapshot read failed", error);
    return NextResponse.json({ error: "The published comparison could not load." }, { status: 503 });
  }
}
