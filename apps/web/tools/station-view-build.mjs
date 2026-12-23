// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

// Called by the GIS factory only when --viewer is requested. Keep the survey and Three.js
// local to a single offline file, outside the web app and its public station registry.
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { build } from "vite";

const dir = process.argv[2];
const { id, title, credit, source, license, inventory, stats, walk } = JSON.parse(await readFile(join(dir, "report.json"), "utf8"));
const notice = await readFile(join(import.meta.dirname, "../node_modules/three/LICENSE"), "utf8");
const model = await readFile(join(dir, "station.glb"));
const station = { walk: walk?.entry, analysis: walk?.analysis, id, title, credit, source, license, rooms: inventory.rooms, triangles: stats.triangles, data: model.toString("base64") };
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
await writeFile(join(dir, "index.html"), html);
