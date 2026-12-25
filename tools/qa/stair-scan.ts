/**
 * Walk every stair and escalator of a station with the visitor's body, headless, and list what blocks it, where floor
 * is missing and where the view leaves the built scene:
 *   pnpm scan:stairs <shinjuku|ikebukuro> [--out <dir>]
 * Writes <dir>/<station>-stairs.json and .md (default <tmpdir>/gteki-stair-scan). Run it on the host
 * (`tachi-run --host --cpu -- pnpm scan:stairs …`): a tachi-run container writes nothing back.
 * It changes no scene and gates nothing. A row is a suspect; a real frame decides.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { STREET } from "../../apps/web/src/explorer/streetBackdrop.ts";
import { THREE, type Vec3 } from "../../packages/godot/src/geometry-defects.ts";
import { scanStairs, type StairLine, type StairRow, type StairScan } from "../../packages/godot/src/stair-defects.ts";
import { enuToRenderer, rendererToEnu } from "../../packages/geo/src/index.ts";
import { routePolyline, type RouteResult } from "../../packages/navigation/src/index.ts";
import type { Edge, StationBundle } from "../../packages/schema/src/index.ts";
import type { NavmeshPaths } from "../../packages/scene-api/src/index.ts";
import { buildScannedScene } from "./geometry-scan.ts";

/** What this scan cannot see, whatever the station. */
const LIMITS = [
  "The `?next=1` layer is not included: its modules load their data with Vite's import.meta.glob, which the headless path (Node) does not have.",
  "Only the high quality tier is scanned. The low tier draws the generated rails with fewer parts, so its distances can be a few centimetres larger.",
  "The stairwell cut is made live, not replayed from the shipped recipe: a recipe that needs a rebake is not noticed.",
  "The portal cut is not applied, so a wall that the explorer cuts open still counts as drawn.",
  "Content that loads as the visitor approaches counts only if it is already drawn when the scene has settled. People, the lift cab and the avatar are left out.",
  "The walk follows the baked guide line in both directions and nowhere else: a rail beside it, or a free walk across the flight, shows only in the clearance table (up to 1.5 m to each side).",
  "Moving parts stand still, and textures are blank: a cut-out (alpha) shape counts as its whole face.",
  "A void is looked for from standing eye height every metre, one view per 4 degrees. Smaller openings can be missed, and those under 300 cm² are only counted.",
  "An invisible collider in the way is not listed: this checks what is drawn.",
];

const VERTICAL = new Set(["stairs", "escalator"]);

/** Street height for the void check, by the explorer's own rule (streetBackdrop.ts): near it, open sky is drawn, not a void. */
function streetHeight(bundle: StationBundle, edge: Edge, points: readonly THREE.Vector3[]): number | null {
  const streets = bundle.floors.filter((f) => f.ordinal === 0 && !f.intermediate), top = Math.max(points[0]!.y, points.at(-1)!.y);
  const onStreet = (id: string) => streets.some((f) => f.id === bundle.nodes.find((n) => n.id === id)!.floorId);
  if (onStreet(edge.from) || onStreet(edge.to)) return top;
  const street = Math.max(...streets.map((f) => f.renderElevationM));
  return top >= street - STREET.maxBelowStreet ? street : null;
}

/** The lines the explorer guides a visitor along on each stair and escalator, in each direction it can be walked. */
function stairLines(bundle: StationBundle, nav: NavmeshPaths, connectorPaths: ReadonlyMap<string, readonly { x: number; y: number; z: number }[]>): StairLine[] {
  // As Explorer.connectorRoutePaths: an edge without a baked line follows its generated connector.
  const generated = new Map([...connectorPaths].map(([id, path]) => [id, path.map((p) => rendererToEnu([p.x, p.y, p.z]))]));
  return bundle.edges.filter((edge) => VERTICAL.has(edge.mode)).flatMap((edge) => {
    const walk = (reversed: boolean) => {
      const [from, to] = reversed ? [edge.to, edge.from] : [edge.from, edge.to];
      const route = { ok: true, nodeIds: [from, to], steps: [{ edgeId: edge.id, fromNodeId: from, toNodeId: to, reversed, mode: edge.mode }] } as unknown as RouteResult;
      return routePolyline(bundle, route, generated, nav.edges, nav.joins).map((p) => new THREE.Vector3(...enuToRenderer(p)));
    };
    const there = walk(false), back = edge.direction === "both" ? walk(true).reverse() : there;
    const same = there.length === back.length && there.every((p, i) => p.distanceTo(back[i]!) < 0.05);
    return (same ? [there] : [there, back]).map((points) => ({ id: edge.id, mode: edge.mode, points, streetY: streetHeight(bundle, edge, points) }));
  });
}

/** The station's drawn scene and the lines to walk in it, in renderer coordinates. */
export async function loadStairs(station: "shinjuku" | "ikebukuro") {
  const { roots, bundle, connectorPaths } = await buildScannedScene(station, "high");
  const { navmeshPaths } = (await import(`../../stations/${station}/gteki/scene.ts`)) as { navmeshPaths: () => Promise<NavmeshPaths> };
  return { bundle, roots, lines: stairLines(bundle, await navmeshPaths(), connectorPaths) };
}

const enu = (v: Vec3): Vec3 => { const p = rendererToEnu(v); return [p.x, p.y, p.z]; };
const at = (v: Vec3 | null) => (v ? `(${v.map((x) => x.toFixed(2)).join(", ")})` : "");
const cm = (m: number | null) => (m === null ? "over 1.5" : m.toFixed(2));

function describe(row: StairRow): string {
  if (row.kind === "obstruction") return `${row.distanceM.toFixed(2)} m from the walking line, over ${row.lengthM.toFixed(2)} m of it`;
  if (row.kind === "floor-gap") return `${row.areaM2.toFixed(2)} m² (${row.lengthM.toFixed(1)} m along × ${row.widthM.toFixed(1)} m across), ${row.dropM === null ? "nothing drawn below" : `${row.dropM.toFixed(2)} m down to the next surface`}`;
  return `${row.areaM2.toFixed(2)} m² ${row.side} the flight, seen from ${row.seenFromM.toFixed(1)} m`;
}

function summary(station: string, bundle: StationBundle, scan: StairScan, seconds: number): string {
  const nodes = new Map(bundle.nodes.map((n) => [n.id, n.floorId])), edges = new Map(bundle.edges.map((e) => [e.id, e]));
  const floors = (id: string) => { const e = edges.get(id)!; return `${nodes.get(e.from)} → ${nodes.get(e.to)}`; };
  const count = (kind: StairRow["kind"]) => scan.rows.filter((r) => r.kind === kind).length;
  return [
    `# Stair scan: ${station}`, "",
    `${scan.clearance.length} stairs and escalators, ${scan.meshes} drawn meshes, ${scan.triangles} triangles, ${seconds.toFixed(0)} s. Positions are station ENU metres (x east, y north, z up). Rows are suspects; a real frame decides.`, "",
    `- obstruction: ${count("obstruction")} rows, a drawn part inside the visitor's body (0.3 m radius, 0.2 to 1.7 m above the step)`,
    `- floor gap: ${count("floor-gap")} rows, no drawn floor on a flight or its landings`,
    `- void: ${count("void")} rows, an opening through which the view leaves the built scene`, "",
    "## Rows", "",
    ...scan.rows.map((r, i) => `${i + 1}. **${r.kind}** \`${r.connector}\` ${at(r.position)} · ${describe(r)}${r.mesh ? `\n   - ${r.mesh.path} (${r.mesh.material})` : ""}`), "",
    "## Clearance", "",
    "Smallest plan distance from the walking line to any drawn part at body height, and to a generated rail (the explorer's own handrails and stairwell guards).", "",
    "| Connector | Mode | Floors | Nearest part (m) | Mesh | Generated rail (m) |", "|---|---|---|---|---|---|",
    ...scan.clearance.map((c) => `| \`${c.connector}\` | ${c.mode} | ${floors(c.connector)} | ${cm(c.clearanceM)} ${at(c.position)} | ${c.mesh?.path ?? ""} | ${cm(c.generatedRailM)} ${at(c.generatedRailAt)} |`), "",
    "## Left out", "", ...scan.excluded.map((e) => `- ${e.kind}: ${e.count} × ${e.reason}${e.areaM2 ? ` (${e.areaM2.toFixed(1)} m²)` : ""}, e.g. ${e.examples.slice(0, 3).join("; ")}`), "",
    "## Not covered", "", ...LIMITS.map((l) => `- ${l}`), "",
  ].join("\n");
}

async function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { out: { type: "string" } } });
  const [station] = positionals;
  if (station !== "shinjuku" && station !== "ikebukuro") throw new Error("Usage: stair-scan.ts <shinjuku|ikebukuro> [--out <dir>]");
  const started = performance.now(), { bundle, roots, lines } = await loadStairs(station);
  const found = scanStairs(roots, lines), seconds = (performance.now() - started) / 1000;
  const scan: StairScan = {
    ...found, rows: found.rows.map((r) => ({ ...r, position: enu(r.position) })),
    clearance: found.clearance.map((c) => ({ ...c, position: c.position && enu(c.position), generatedRailAt: c.generatedRailAt && enu(c.generatedRailAt) })),
  };
  const dir = resolve(values.out ?? join(tmpdir(), "gteki-stair-scan")), file = join(dir, `${station}-stairs`);
  await mkdir(dir, { recursive: true });
  const text = summary(station, bundle, scan, seconds);
  await writeFile(`${file}.json`, `${JSON.stringify({ station, frame: "station ENU metres", seconds, limits: LIMITS, ...scan }, null, 1)}\n`);
  await writeFile(`${file}.md`, text);
  console.log(`${text}\nWrote ${file}.{json,md}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then(() => process.exit(0), (error) => { console.error(error); process.exit(1); });
}
