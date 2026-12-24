// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
// Offline visual context only. Check five names in the source, keep the output geometry-only.
// pnpm exec tsx stations/shinjuku/tools/import-survey-city.ts [--check]
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { SectionData } from "../../shared/undergroundSection.ts";
import type { SurfaceBuilding, SurfaceData } from "../scene/surface-data.ts";
import { surveyCityNames } from "../scene/surveyCityNames.ts";
import manifest from "../sources/surface-manifest.json" with { type: "json" };
import { ORIGIN, parseBuildings } from "./import-surface.ts";

const UBLD_SHA = "013e81b5798027387a2fdd4d4cac4d7cd25f9d0816afde2a40710c4bb7b6f977";
const TILES = [53394525, 53394526, 53394535, 53394536].map(n => `${n}_bldg_6697_op.gml`);
const RADIUS = 130;
type P = [number, number];
type Floor = Pick<SectionData, "schema" | "sourceSha256" | "origin" | "floor" | "xyz">;
const side = (a: P, b: P, p: P) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);

function bounds(points: P[]) {
  const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
  return { left: Math.min(...xs), right: Math.max(...xs), bottom: Math.min(...ys), top: Math.max(...ys) };
}

// Distance to a closed, possibly perforated polygon. Even/odd containment also covers
// a whole station triangle under a roof whose perimeter is more than 130 m away.
function nearPoint([x, y]: P, rings: P[][]) {
  let inside = false;
  for (const ring of rings) for (let i = 1; i < ring.length; i++) {
    const [ax, ay] = ring[i - 1]!, [bx, by] = ring[i]!;
    const dx = bx - ax, dy = by - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    if ((x - ax - t * dx) ** 2 + (y - ay - t * dy) ** 2 <= RADIUS ** 2) return true;
    if ((ay > y) !== (by > y) && x < ax + dx * (y - ay) / dy) inside = !inside;
  }
  return inside;
}

function nearFloor(triangle: P[], rings: P[][]) {
  if (triangle.some(p => nearPoint(p, rings)) || rings.some(r => r.some(p => nearPoint(p, [triangle])))) return true;
  // Crossing long edges can have no nearby endpoint on either polygon.
  for (const ring of rings) for (let i = 1; i < ring.length; i++) for (let j = 1; j < triangle.length; j++) {
    const a = ring[i - 1]!, b = ring[i]!, c = triangle[j - 1]!, d = triangle[j]!;
    if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) return true;
  }
  return false;
}

function projectFloor({ schema, sourceSha256, origin, floor, xyz }: Floor) {
  if (schema !== "gteki.plateau.section/1" || sourceSha256 !== UBLD_SHA ||
      !Array.isArray(origin) || origin.length !== 3 ||
      origin[0] !== ORIGIN.lat || origin[1] !== ORIGIN.lon || origin[2] !== ORIGIN.h) {
    throw new Error("Unexpected Shinjuku section source or origin");
  }
  if (!Array.isArray(xyz) || xyz.length % 3 || !xyz.every(Number.isSafeInteger) ||
      !Array.isArray(floor) || floor.length % 3 ||
      floor.some(i => !Number.isSafeInteger(i) || i < 0 || i >= xyz.length / 3)) throw new Error("Invalid section floor");
  // Only referenced, non-degenerate FloorSurface triangles contribute. E, N, TP are integer mm.
  const at = (i: number): P => [xyz[3 * floor[i]!]!, xyz[3 * floor[i]! + 1]!];
  const triangles: (ReturnType<typeof bounds> & { ring: P[] })[] = [];
  for (let i = 0; i < floor.length; i += 3) {
    const a = at(i), b = at(i + 1), c = at(i + 2);
    if (side(a, b, c) === 0) continue;
    for (const p of [a, b, c]) { p[0] /= 1000; p[1] /= 1000; }
    const ring = [a, b, c, a];
    triangles.push({ ring, ...bounds(ring) });
  }
  if (!triangles.length) throw new Error("Empty Shinjuku floor projection");
  const { left, right, top, bottom } = bounds(triangles.flatMap(t => t.ring));
  const center: P = [(left + right) / 2, (bottom + top) / 2];
  // Broad phase only. Allow for parseBuildings' 0.191 m simplification and quantisation.
  const radius = Math.hypot(right - left, top - bottom) / 2 + RADIUS + 0.2;
  function nearby({ rings }: SurfaceBuilding) {
    const b = bounds(rings[0]!);
    return triangles.some(t => t.left <= b.right + RADIUS && t.right >= b.left - RADIUS &&
      t.bottom <= b.top + RADIUS && t.top >= b.bottom - RADIUS && nearFloor(t.ring, rings));
  }
  return { center, radius, nearby };
}

export function buildSurveyCity(
  section: Floor, existing: Pick<SurfaceData, "version" | "origin" | "source" | "buildings">,
  sources: typeof manifest, readTile: (name: string) => Buffer,
) {
  const files = sources.files.filter(f => f.kind === "bldg");
  if (sources.version !== "13104_shinjuku-ku_pref_2025_citygml_1_op" || !sources.crs.startsWith("EPSG:6697 ") ||
      existing.source !== sources.datasetUrl || existing.version !== 1 ||
      [sources.origin, existing.origin].some(o => o?.lat !== ORIGIN.lat || o.lon !== ORIGIN.lon || o.h !== ORIGIN.h) ||
      files.length !== TILES.length || !TILES.every(name => files.some(f => f.path === name))) {
    throw new Error("Unexpected Shinjuku surface source, tiles or origin");
  }
  const { center, radius, nearby } = projectFloor(section);
  const previous = new Set(existing.buildings.map(b => b.id));
  if (!previous.size || previous.size !== existing.buildings.length) throw new Error("Empty or duplicate surface context");
  const buildings: SurfaceBuilding[] = [];
  const verified = new Set<string>();
  for (const file of files) {
    const bytes = readTile(file.path);
    if (bytes.length !== file.bytes || createHash("sha256").update(bytes).digest("hex") !== file.sha256) {
      throw new Error(`Hash/bytes mismatch: ${file.path}`);
    }
    for (const building of parseBuildings(bytes.toString("utf8"), [center], radius)) {
      // Only inspect a short header for the five known IDs. In these pinned files
      // gml:name is the first direct child. Never borrow a nested or adjacent name.
      const ref = surveyCityNames.get(building.id);
      if (ref) {
        const tag = `<bldg:Building gml:id="${building.id.split(":")[0]}">`;
        const pos = bytes.indexOf(tag);
        const from = pos + tag.length;
        if (file.path !== `${ref.mesh}_bldg_6697_op.gml` || pos < 0 || verified.has(building.id) ||
            !bytes.toString("utf8", from, from + 128).trimStart().startsWith(`<gml:name>${ref.name}</gml:name>`)) {
          throw new Error(`Survey building identity mismatch: ${building.id}`);
        }
        verified.add(building.id);
      }
      if (!previous.has(building.id) && nearby(building)) buildings.push(building);
    }
  }
  // The separate E27 selection also supplies an existing labelled building.
  for (const id of surveyCityNames.keys()) {
    if (previous.has(id) && !verified.has(id)) throw new Error(`Missing survey building identity: ${id}`);
  }
  buildings.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  if (!buildings.length || new Set(buildings.map(b => b.id)).size !== buildings.length) throw new Error("Empty or duplicate survey context");
  return { version: 1, origin: ORIGIN, buildings };
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const raw = process.env.GTEKI_RAW_SHINJUKU ?? join(homedir(), "Developer/gteki-raw/shinjuku");
  const read = (file: string) => JSON.parse(readFileSync(new URL(`../data/${file}.json`, import.meta.url), "utf8"));
  const city = buildSurveyCity(read("plateau-section"), read("surface"), manifest,
    name => readFileSync(join(raw, "plateau-bldg", name)));
  const text = JSON.stringify(city) + "\n";
  const target = new URL("../data/survey-city.json", import.meta.url);
  const check = process.argv.includes("--check");
  if (check) {
    if (readFileSync(target, "utf8") !== text) throw new Error("survey-city.json differs from the pinned survey import");
  } else writeFileSync(target, text);
  console.log(`${check ? "Checked" : "Wrote"} ${city.buildings.length} additional building parts, ${Buffer.byteLength(text)} bytes`);
}
