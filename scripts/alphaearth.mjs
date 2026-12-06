import { build } from "esbuild";
import { mkdtemp, rm } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

const work = await mkdtemp(join(process.cwd(), "node_modules", ".verdatrace-alphaearth-"));
try {
  const entry = join(work, "build.mjs");
  await build({
    entryPoints: ["scripts/build-alphaearth.ts"], bundle: true, platform: "node",
    format: "esm", packages: "external", outfile: entry,
  });
  const child = spawnSync(process.execPath, ["--env-file-if-exists=.env.local", entry, ...process.argv.slice(2)], { stdio: "inherit" });
  process.exitCode = child.status ?? 1;
} finally {
  await rm(work, { recursive: true, force: true });
}
