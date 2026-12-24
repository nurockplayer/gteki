/**
 * List suspected geometry defects (coplanar overlaps, detached parts) in a station's real scene, headless:
 *   pnpm scan:geometry <shinjuku|ikebukuro> [--out <dir>]
 * Writes <dir>/<station>.json and .md (default <tmpdir>/gteki-geometry-scan). Run it on the host
 * (`tachi-run --host --cpu -- pnpm scan:geometry …`): a tachi-run container writes nothing back.
 * It changes no scene and gates nothing. A row is a suspect; a real frame decides.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { loadAstraDressers, runAstraDressers } from "../../apps/web/src/explorer/astraDressers.ts";
import { AstraSkin, astraStationFrame } from "../../apps/web/src/explorer/astraSkin.ts";
import { scanGeometry, THREE, type CoplanarRow, type DetachedRow, type ScanResult, type Vec3 } from "../../packages/godot/src/geometry-defects.ts";
import { loadBundle } from "../../packages/godot/src/load-bundle.ts";
import { makeGreybox } from "../../packages/godot/src/navmesh-greybox.ts";
import { edgePolyline, loadScene, resampleAudit } from "../../packages/godot/src/route-clip-audit.ts";
import { enuToRenderer, rendererToEnu } from "../../packages/geo/src/index.ts";

/** Standing eye height above the drawn route, and one viewpoint per 2 m of it (edgePolyline samples come every 0.5 m). */
const EYE_M = 1.6, SAMPLES_PER_VIEWPOINT = 4;

/** What this scan leaves out of the player's scene, whatever the station. */
const LIMITS = [
  "The `?next=1` layer is not included: its rail modules load their data with Vite's import.meta.glob, which the headless path (Node) does not have.",
  "Content that loads as the player approaches is scanned only if it is already drawn when the scene has settled.",
  "The portal cut is not applied, so a face may overlap inside an opening the explorer cuts away.",
  "The glass panels of the stairwell rails are missing: only the high tier builds them, and the headless greybox and stairwell cut are the low tier.",
  "The street backdrop (sky and far ground), the lift ride cab, the avatar and the route and label overlays are not included.",
  "The global Astra skin is taken off again before the scan (it only swaps materials); its dressers, which add and hide meshes, stay.",
  "Textures are blank, so a cut-out (alpha) shape counts as its whole quad.",
];

/** The scene the explorer draws by default: station, Astra dressers, stairwell cut and rails, greybox and connectors (`generated` tier). */
export async function buildScannedScene(station: "shinjuku" | "ikebukuro", generated: "high" | "low" = "low") {
  const bundle = await loadBundle(`stations/${station}`);
  const scene = await loadScene(station, bundle, "high", true, station === "shinjuku" ? "day" : undefined);
  await loadAstraDressers(station, false);
  runAstraDressers({ root: scene.root, camera: new THREE.PerspectiveCamera(), station, search: "", highQuality: true });
  scene.root.updateMatrixWorld(true);
  const live = makeGreybox(bundle, scene, false, [], generated);
  live.grey.root.name ||= "greybox";
  // As Explorer.loadStation: the stairwell rails and bands join the greybox, then the station mounts what waits for the cuts.
  if (live.stairwellCut.finish) live.grey.root.add(live.stairwellCut.finish);
  // The explorer calls this under the global skin: Shinjuku then leaves the rods the sign dresser hid alone, because it
  // finds them by their own material. The skin comes off again so the scan compares the station's materials.
  const skin = new AstraSkin({ day: station === "ikebukuro", ...astraStationFrame(bundle) });
  skin.apply(scene.root);
  scene.styleGeneratedShell?.(live.grey.root);
  skin.restore();
  live.connectors.root.name ||= "connectors";
  const viewpoints = bundle.edges.flatMap((edge) => resampleAudit(edgePolyline(bundle, edge)).filter((_, i) => i % SAMPLES_PER_VIEWPOINT === 0)
    .map((p) => new THREE.Vector3(...enuToRenderer({ x: p.x, y: p.y, z: p.z + EYE_M }))));
  return { roots: [scene.root, live.grey.root, live.connectors.root], viewpoints, bundle, connectorPaths: live.connectors.pathByEdge };
}

/** One entry per pair of meshes, its most visible row first: a merged mesh repeats one mistake along every flight. */
function topPairs(rows: ScanResult["rows"], n: number) {
  const pairs = new Map<string, { row: ScanResult["rows"][number]; more: number }>();
  for (const row of rows) {
    const key = row.kind === "coplanar" ? [row.a, row.b].map((r) => `${r.path} ${r.material}`).sort().join(" | ") : `detached ${row.part.path} ${row.part.material}`;
    const pair = pairs.get(key);
    if (pair) pair.more++; else pairs.set(key, { row, more: 0 });
  }
  return [...pairs.values()].slice(0, n);
}

const enu = (v: Vec3): Vec3 => { const p = rendererToEnu(v); return [p.x, p.y, p.z]; };
/** Renderer z runs south, so the bounds' y ends swap. */
const bounds = (min: Vec3, max: Vec3) => { const a = enu(min), b = enu(max); return { min: [a[0], b[1], a[2]] as Vec3, max: [b[0], a[1], b[2]] as Vec3 }; };
const toEnu = <R extends CoplanarRow | DetachedRow>(row: R): R => ({
  ...row, position: enu(row.position), ...bounds(row.min, row.max),
  ...(row.kind === "coplanar" ? { planeA: { ...row.planeA, normal: enu(row.planeA.normal) }, planeB: { ...row.planeB, normal: enu(row.planeB.normal) } } : {}),
});

const at = (v: Vec3) => `(${v.map((x) => x.toFixed(2)).join(", ")})`;
function summary(station: string, scan: ScanResult, seconds: number): string {
  const count = (kind: string) => scan.rows.filter((r) => r.kind === kind);
  const line = ({ row: r, more }: { row: CoplanarRow | DetachedRow; more: number }, i: number) => {
    const seen = `${r.seenFromM === null ? "no clear view from a route" : `seen from ${r.seenFromM.toFixed(1)} m`}${more ? ` · ${more} more of these meshes` : ""}`;
    return r.kind === "coplanar"
      ? `${i + 1}. **coplanar** ${at(r.position)} · ${(r.areaM2 * 1e4).toFixed(0)} cm² · ${(r.separationM * 1000).toFixed(2)} mm apart · ${seen}\n   - ${r.a.path} (${r.a.material})\n   - ${r.b.path} (${r.b.material})`
      : `${i + 1}. **detached** ${at(r.position)} · gap ${r.gapM === null ? "over 20 m" : `${r.gapM.toFixed(3)} m`} to ${r.nearest?.path ?? "anything"} · size ${r.max.map((x, k) => (x - r.min[k]!).toFixed(2)).join(" × ")} m · ${seen}\n   - ${r.part.path} (${r.part.material})`;
  };
  return [
    `# Geometry scan: ${station}`, "",
    `${scan.meshes} drawn meshes, ${scan.triangles} triangles, ${seconds.toFixed(0)} s. Positions are station ENU metres (x east, y north, z up). Rows are suspects; a real frame decides.`, "",
    ...["coplanar", "detached"].map((kind) => `- ${kind}: ${count(kind).length} rows, ${count(kind).filter((r) => r.score > 0).length} with a clear view from a route`), "",
    "## Top 20 (one entry per pair of meshes; the JSON has every row)", "", ...topPairs(scan.rows, 20).map(line), "",
    "## Excluded", "", ...scan.excluded.map((e) => `- ${e.kind}: ${e.count} × ${e.reason}${e.areaM2 ? ` (${e.areaM2.toFixed(1)} m²)` : ""}, e.g. ${e.examples.slice(0, 3).join("; ")}`), "",
    "## Not covered", "", ...LIMITS.map((l) => `- ${l}`), "",
  ].join("\n");
}

async function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { out: { type: "string" } } });
  const [station] = positionals;
  if (station !== "shinjuku" && station !== "ikebukuro") throw new Error("Usage: geometry-scan.ts <shinjuku|ikebukuro> [--out <dir>]");
  const started = performance.now();
  const { roots, viewpoints } = await buildScannedScene(station);
  const built = performance.now();
  const found = scanGeometry(roots, viewpoints), scan = { ...found, rows: found.rows.map(toEnu) };
  const seconds = (performance.now() - started) / 1000;
  const dir = resolve(values.out ?? join(tmpdir(), "gteki-geometry-scan"));
  await mkdir(dir, { recursive: true });
  const text = summary(station, scan, seconds);
  await writeFile(join(dir, `${station}.json`), `${JSON.stringify({ station, frame: "station ENU metres", seconds, buildSeconds: (built - started) / 1000, limits: LIMITS, ...scan }, null, 1)}\n`);
  await writeFile(join(dir, `${station}.md`), text);
  console.log(`${text}\nWrote ${join(dir, station)}.{json,md}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then(() => process.exit(0), (error) => { console.error(error); process.exit(1); });
}
