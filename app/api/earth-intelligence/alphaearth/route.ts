import { NextResponse } from "next/server";
import { alphaIdSchema } from "@/lib/alphaearth";
import { alphaEnabled, readAlphaImage, readAlphaSnapshot } from "@/lib/alphaearth-store";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const query = new URL(request.url).searchParams;
  const id = query.get("snapshot");
  const image = query.get("image");
  if ((id && !alphaIdSchema.safeParse(id).success) || (image && (!id || !alphaIdSchema.safeParse(image).success))) {
    return NextResponse.json({ error: "Invalid comparison reference." }, { status: 400 });
  }
  if (!id && !alphaEnabled()) {
    return NextResponse.json({ error: "The AlphaEarth research pilot is unavailable." }, { status: 404 });
  }
  try {
    const snapshot = await readAlphaSnapshot(id ?? undefined);
    if (!snapshot) return NextResponse.json({ error: "No comparison snapshot is available." }, { status: 404 });
    const cache = id ? "public, max-age=31536000, immutable" : "public, max-age=60, s-maxage=60";
    if (!image) return NextResponse.json(snapshot, { headers: { "cache-control": cache, etag: `"${snapshot.id}"` } });
    if (!snapshot.sites.some((site) => site.years.some((period) => period.imagery === image))) {
      return NextResponse.json({ error: "Comparison image not found." }, { status: 404 });
    }
    const bytes = await readAlphaImage(snapshot.id, image);
    if (!bytes) return NextResponse.json({ error: "Comparison image unavailable." }, { status: 404 });
    return new Response(bytes, { headers: { "content-type": "image/png", "cache-control": cache } });
  } catch (error) {
    console.error("AlphaEarth snapshot read failed", error);
    return NextResponse.json({ error: "The published comparison could not load." }, { status: 503 });
  }
}
