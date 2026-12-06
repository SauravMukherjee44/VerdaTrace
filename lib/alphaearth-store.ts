import { getStore } from "@netlify/blobs";
import { ALPHA_STORE, alphaIdSchema, alphaSnapshotSchema } from "./alphaearth";

export function alphaEnabled() {
  return process.env.VERDATRACE_ALPHAEARTH === "true";
}

const store = () => getStore({ name: ALPHA_STORE, consistency: "strong" });

export async function readAlphaSnapshot(id?: string) {
  const source = store();
  const selected = alphaIdSchema.safeParse(id ?? await source.get("published"));
  if (!selected.success) return null;
  const raw = await source.get(`snapshots/${selected.data}`, { type: "json" });
  if (!raw) return null;
  const snapshot = alphaSnapshotSchema.parse(raw);
  if (snapshot.id !== selected.data) throw new Error("AlphaEarth snapshot identifier mismatch.");
  return snapshot;
}

export function readAlphaImage(id: string, image: string) {
  return store().get(`images/${id}/${image}`, { type: "arrayBuffer" });
}
