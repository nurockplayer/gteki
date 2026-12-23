// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

// Called by the GIS factory only when --viewer is requested. Keep the survey and Three.js
// local to a single offline file, outside the web app and its public station registry.
// A second directory, from `gis station-shells`, adds the surrounding buildings. The page then goes there.
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { build } from "vite";

const [, , dir, shellsDir] = process.argv;
const report = JSON.parse(await readFile(join(dir, "report.json"), "utf8"));
const { id, title, credit, source, license, inventory, stats, walk } = report;
const notice = await readFile(join(import.meta.dirname, "../node_modules/three/LICENSE"), "utf8");
const model = await readFile(join(dir, "station.glb"));
const shells = shellsDir === undefined ? undefined : await surroundings();
const station = { walk: walk?.entry, analysis: walk?.analysis, id, title, credit, source, license, rooms: inventory.rooms, triangles: stats.triangles, data: model.toString("base64"), shells };
const built = await build({
  configFile: false, publicDir: false, logLevel: "error", root: import.meta.dirname,
  build: { write: false, lib: { entry: join(import.meta.dirname, "station-view.js"), formats: ["iife"], name: "StationView" } },
});
const [bundle] = Array.isArray(built) ? built : [built];
const [script] = bundle.output;
if (bundle.output.length !== 1 || script.type !== "chunk") throw new Error("Expected one inline scene");
const payload = JSON.stringify(station).replaceAll("<", "\\u003c");
const html = `<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>GTEki · 地下空間</title></head>
<body><!-- ${notice} --><script>window.STATION=${payload};document.title=window.STATION.title+" · GTEki";</script>
<script>${script.code.replace(/<\/script/gi, "<\\/script")}</script></body></html>`;
await writeFile(join(shellsDir ?? dir, "index.html"), html);

/** Read the two fixed files and refuse shells that were not made for exactly this station model. */
async function surroundings() {
  const manifest = JSON.parse(await readFile(join(shellsDir, "shells.json"), "utf8"));
  const data = await readFile(join(shellsDir, "shells.glb"));
  const { sources, buildings } = manifest;
  const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
  const check = (ok, problem) => { if (!ok) throw new Error("Station shells rejected: " + problem); };

  check(manifest.schema === "gteki.station-shells/1", "unknown schema");
  check(manifest.stationId === id, "made for another station");
  check(sha256(model) === report.model.sha256 && manifest.stationSha256 === report.model.sha256, "station model SHA-256 mismatch");
  check(isDeepStrictEqual(manifest.frame, report.frame), "frame mismatch");
  check(manifest.navigation_use === "NOT_FOR_ROUTING" && report.navigation_use === "NOT_FOR_ROUTING" &&
    manifest.geometry_status === "UNVERIFIED", "must be NOT_FOR_ROUTING and UNVERIFIED");
  check(manifest.model.file === "shells.glb" && manifest.model.sha256 === sha256(data), "shells model SHA-256 mismatch");
  check(sources.length && sources.every((s) => s.credit.trim() && [s.source, s.license].every((url) => new URL(url).protocol === "https:")),
    "every source needs a credit and HTTPS links");
  check(buildings.length && buildings.every(({ sourceIndex }) => sources[sourceIndex]), "building without a source");

  // The JSON chunk starts at byte 20 of a GLB, after its length at byte 12.
  const gltf = JSON.parse(data.toString("utf8", 20, 20 + data.readUInt32LE(12)));
  check(isDeepStrictEqual(gltf.meshes.map(({ name }) => name).sort(), buildings.map((b) => b.id).sort()), "model and building list differ");
  check([...gltf.buffers, ...(gltf.images ?? [])].every(({ uri }) => uri === undefined), "model loads another file");

  // Tiles of one dataset share a credit: show it once.
  const credits = new Map(sources.map(({ credit, source, license }) => [JSON.stringify([credit, source, license]), { credit, source, license }]));
  return { data: data.toString("base64"), sources: [...credits.values()] };
}
