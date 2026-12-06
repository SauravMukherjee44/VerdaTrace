import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { ALPHA_STORE, alphaSnapshotSchema, type AlphaSnapshot } from "../lib/alphaearth";
import { buildAlphaEarthSnapshot, hashAlpha } from "../lib/alphaearth-engine";

const run = promisify(execFile);
const cli = resolve("node_modules/netlify-cli/bin/run.js");

async function upload(key: string, input: string) {
  try {
    await run(process.execPath, [cli, "blobs:set", ALPHA_STORE, key, "--input", input, "--force"]);
  } catch {
    throw new Error(`Netlify upload failed for ${key}.`);
  }
}

async function verifyArchive(snapshot: AlphaSnapshot) {
  let raw;
  try {
    ({ stdout: raw } = await run(process.execPath, [cli, "blobs:get", ALPHA_STORE, `snapshots/${snapshot.id}`]));
  } catch (error) {
    const details = error as { stdout?: string; stderr?: string };
    if ([details.stdout, details.stderr].some((output) => output?.includes("does not exist in store"))) return false;
    throw new Error("Could not check the existing snapshot archive.");
  }
  const archived = alphaSnapshotSchema.parse(JSON.parse(raw));
  if (JSON.stringify({ ...archived, computedAt: null }) !== JSON.stringify({ ...snapshot, computedAt: null })) {
    throw new Error("A different manifest already uses this immutable snapshot ID.");
  }
  return true;
}

async function publish(output: string) {
  const manifest = resolve(output, "snapshot.json");
  const snapshot = alphaSnapshotSchema.parse(JSON.parse(await readFile(manifest, "utf8")));
  const ids = [...new Set(snapshot.sites.flatMap((site) => site.years.flatMap(({ imagery }) => imagery ?? [])))];
  for (const id of ids) {
    if (hashAlpha(await readFile(resolve(output, `${id}.png`))) !== id) throw new Error("A comparison image failed its integrity check.");
  }
  const archived = await verifyArchive(snapshot);
  if (!archived) {
    for (let i = 0; i < ids.length; i += 6) {
      const uploadResults = await Promise.allSettled(ids.slice(i, i + 6).map((id) =>
        upload(`images/${snapshot.id}/${id}`, resolve(output, `${id}.png`))));
      const failed = uploadResults.find((result) => result.status === "rejected");
      if (failed) throw failed.reason;
      console.log(`Uploaded ${Math.min(i + 6, ids.length)}/${ids.length} source images.`);
    }
    await upload(`snapshots/${snapshot.id}`, manifest);
  }
  const pointer = resolve(output, "published");
  await writeFile(pointer, snapshot.id);
  await upload("published", pointer);
  console.log(`Published AlphaEarth snapshot ${snapshot.id}.`);
}

async function saveReviewPack(output: string, snapshot: AlphaSnapshot) {
  const refs = [...new Set([...snapshot.peers, ...snapshot.baselinePeers])];
  refs.sort((a, b) => hashAlpha(`${snapshot.id}/${a}`).localeCompare(hashAlpha(`${snapshot.id}/${b}`)));
  const file = (id: string) => {
    const site = snapshot.sites.find((entry) => entry.id === id)!;
    const imagery = site.years[0].imagery;
    return `<figure>${imagery ? `<img src="${imagery}.png" alt="2021 Sentinel-2 composite" />` : "<p>2021 image unavailable</p>"}<figcaption>${site.baseline.elevation.toFixed(0)} m mean elevation · ${site.baseline.slope.toFixed(1)}° mean slope · ${site.baseline.woody.toFixed(1)}% woody-cover probability</figcaption></figure>`;
  };
  const cases = refs.map((id, index) => ({ id, blindId: `Site ${String.fromCharCode(65 + index)}` }));
  const review = `<!doctype html><html lang="en"><meta charset="utf-8"><title>Karnapur reference review</title><style>body{font:16px system-ui;max-width:900px;margin:35px auto;padding:0 18px}article{border-top:1px solid #bac4c6;padding:14px 0}figure{margin:0}img{width:min(100%,280px);height:auto}label{display:block;margin:.5em 0}textarea{display:block;width:min(100%,37rem)}</style><h1>Karnapur reference review</h1><p>Independently rate each reference as useful, borderline, or unsuitable for comparing with Karnapur in 2021. Record how long you took to choose an inspection area and why you would dismiss a signal. Enter results in the companion CSV. The coordinator holds the method key.</p><h2>Karnapur · 2021 baseline</h2>${file("karnapur")}${cases.map(({ id, blindId }) => `<article><h2>${blindId}</h2>${file(id)}</article>`).join("")}</html>`;
  await writeFile(resolve(output, "review.html"), review);
  await writeFile(resolve(output, "review.csv"), `site,rating,reason,time_to_choose_seconds,dismissed_signal_reason\n${cases.map(({ blindId }) => `${blindId},,,,\n`).join("")}`);
  await writeFile(resolve(output, "coordinator-key.json"), JSON.stringify({
    snapshot: snapshot.id, cases, alphaearth: snapshot.peers, dynamicWorld: snapshot.baselinePeers,
  }, null, 2));
}

const [first = "/tmp/verdatrace-alphaearth", directory] = process.argv.slice(2);
if (first === "--publish") {
  if (!directory) throw new Error("Pass the reviewed snapshot output directory to --publish.");
  await publish(resolve(directory));
} else if (first === "--review") {
  if (!directory) throw new Error("Pass the snapshot output directory to --review.");
  const output = resolve(directory);
  const saved = alphaSnapshotSchema.parse(JSON.parse(await readFile(resolve(output, "snapshot.json"), "utf8")));
  await saveReviewPack(output, saved);
} else {
  const output = resolve(first);
  const { snapshot, images } = await buildAlphaEarthSnapshot(console.log);
  await mkdir(output, { recursive: true });
  for (const [id, bytes] of images) await writeFile(resolve(output, `${id}.png`), bytes);
  await writeFile(resolve(output, "snapshot.json"), JSON.stringify(snapshot));
  await saveReviewPack(output, snapshot);
  console.log(`Built ${snapshot.id}. Inspect the evidence in ${output} before running --publish.`);
}
