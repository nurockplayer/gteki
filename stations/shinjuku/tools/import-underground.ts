// Offline only. pnpm exec tsx stations/shinjuku/tools/import-underground.ts /private/tmp/gteki-2527/plateau
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { runInNewContext } from "node:vm";
import { ecefToGeodetic, type Enu } from "@gteki/geo";
import { ORIGIN, surfaceEnu } from "./import-surface.ts";

// Same-survey CityGML floor matches, and two JR-side base heights in surface.json.
// The game flattens the street. Its station.origin.hM is null.
const separation = 36.99, streetTP = 37.5;
export function undergroundEnu(x: number, y: number, z: number): Enu {
  const g = ecefToGeodetic(x, y, z);
  return surfaceEnu(g.lat, g.lon, g.h - separation - streetTP);
}

type Tile = { content: { uri: string }; children?: Tile[] };
function leaves(tile: Tile): string[] {
  return tile.children?.length ? tile.children.flatMap(leaves) : [tile.content.uri];
}

// Three's bundled Emscripten wrapper is a classic script, not an ES module.
async function draco() {
  const base = import.meta.resolve("three/addons/libs/draco/draco_wasm_wrapper.js");
  const factory = runInNewContext(readFileSync(new URL(base), "utf8") + "\nDracoDecoderModule");
  return factory({ wasmBinary: readFileSync(new URL("draco_decoder.wasm", base)) });
}

type Face = [Enu, Enu, Enu];
type Surface = { id: string; type: string; faces: Face[] };
function decode(b: Buffer, D: Awaited<ReturnType<typeof draco>>) {
  const u32 = (i: number) => b.readUInt32LE(i);
  const json = (i: number, n: number) => JSON.parse(b.toString("utf8", i, i + n));
  const start = 28 + u32(12) + u32(16);
  const batch = json(start, u32(20));
  const glb = start + u32(20) + u32(24);
  const gltf = json(glb + 20, u32(glb + 12));
  const [x, y, z] = gltf.extensions.CESIUM_RTC.center;
  // One mesh and primitive per leaf in this edition.
  const ext = gltf.meshes[0].primitives[0].extensions.KHR_draco_mesh_compression;
  const view = gltf.bufferViews[ext.bufferView];
  const offset = glb + 28 + u32(glb + 12) + (view.byteOffset ?? 0);
  const decoder = new D.Decoder(), mesh = new D.Mesh();
  const status = decoder.DecodeArrayToMesh(b.subarray(offset, offset + view.byteLength), view.byteLength, mesh);
  if (!status.ok()) throw Error(status.error_msg());
  function read(name: string) {
    const attr = decoder.GetAttributeByUniqueId(mesh, ext.attributes[name]);
    const data = new D.DracoFloat32Array();
    decoder.GetAttributeFloatForAllPoints(mesh, attr, data);
    const values = Array.from<number>({ length: data.size() });
    for (let i = 0; i < values.length; i++) values[i] = data.GetValue(i);
    D.destroy(data);
    return values;
  }
  const ids = read("_BATCHID"), p = read("POSITION");
  const surfaces = new Map<number, Surface>(), face = new D.DracoInt32Array();
  function point(i: number) {
    const j = 3 * face.GetValue(i);
    // glTF Y up → tile Z up, then add the double-precision RTC centre in ECEF.
    return undergroundEnu(x + p[j]!, y - p[j + 2]!, z + p[j + 1]!);
  }
  for (let i = 0; i < mesh.num_faces(); i++) {
    decoder.GetFaceFromMesh(mesh, i, face);
    const k = ids[face.GetValue(0)]!, type = batch.feature_type[k];
    if (!["uro:FloorSurface", "uro:Door", "uro:ClosureSurface"].includes(type)) continue;
    if (!surfaces.has(k)) surfaces.set(k, { id: batch.gml_id[k], type, faces: [] });
    surfaces.get(k)!.faces.push([point(0), point(1), point(2)]);
  }
  D.destroy(face);
  D.destroy(mesh);
  D.destroy(decoder);
  return [...surfaces.values()];
}

const cm = (n: number) => Math.round(n * 100) / 100;
const key = (p: Enu) => [p.x, p.y, p.z].join();
// Every FloorSurface in this release has a single exterior. Cancel internal
// triangle edges before quantising so narrow strips retain their topology.
function footprint(faces: Face[]) {
  const edges = new Map<string, [Enu, Enu]>();
  let area = 0;
  for (const [a, b, c] of faces) {
    area += Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) / 2;
    for (const [p, q] of [[a, b], [b, c], [c, a]] as const) {
      if (!edges.delete(key(q) + "/" + key(p))) edges.set(key(p) + "/" + key(q), [p, q]);
    }
  }
  const next = new Map([...edges.values()].map(([a, b]) => [key(a), b]));
  let p = faces[0]![0];
  const ring: Enu[] = [];
  do {
    ring.push(p);
    p = next.get(key(p))!;
  } while (key(p) !== key(ring[0]!));
  // Decimetre grid. Keep sub-grid detail for thin faces that would collapse.
  const grid = ring.map(({ x, y }) => [Math.round(10 * x), Math.round(10 * y)] as const);
  const distinct = grid.filter(([x, y], i) => x !== grid.at(i - 1)![0] || y !== grid.at(i - 1)![1]);
  const outline = distinct.filter(([x, y], i) => {
    const [a, b] = distinct.at(i - 1)!, [c, d] = distinct[(i + 1) % distinct.length]!;
    return (x - a) * (d - y) !== (y - b) * (c - x) || (x - a) * (c - x) + (y - b) * (d - y) < 0;
  });
  const fine = area < 0.01 || outline.length < 3;
  return [area < 0.01 ? Number(area.toFixed(5)) : cm(area), fine ? ring.flatMap(p => [cm(10 * p.x), cm(10 * p.y)]) : outline.flat()];
}

function extract(folder: string, D: Awaited<ReturnType<typeof draco>>) {
  const sha256: Record<string, string> = {};
  function read(path: string) {
    const b = readFileSync(join(folder, path));
    sha256[path] = createHash("sha256").update(b).digest("hex");
    return b;
  }
  const levels: Record<string, unknown[][]> = {}, changes: unknown[][] = [], doors: unknown[][] = [], limits: unknown[][] = [];
  // S03 search areas and the southern edge of the east-west passage, not gate labels.
  const centres = [[15.93, 569.70], [167.57, 581.78], [64.2, 467.64], [137.58, 486.81]] as const;
  for (const lod of ["lod1", "lod4"]) {
    const root = JSON.parse(read(lod + "/tileset.json").toString()).root;
    for (const uri of leaves(root)) {
      const bytes = read(lod + "/" + uri);
      if (lod === "lod1") continue; // envelope only, no interior surfaces
      for (const { id, type, faces } of decode(bytes, D)) {
        const short = id.split("_")[1]!.slice(0, 8);
        const points = faces.flat().sort((a, b) => a.z - b.z);
        const lo = points[0]!, hi = points.at(-1)!;
        if (type === "uro:FloorSurface") {
          (levels[cm(lo.z)] ??= []).push([short, ...footprint(faces)]);
          if (hi.z - lo.z >= 0.1) changes.push([short, cm(lo.x), cm(lo.y), cm(lo.z), cm(hi.x), cm(hi.y), cm(hi.z)]);
        } else {
          const xs = points.map(p => p.x), ys = points.map(p => p.y);
          const x = (Math.min(...xs) + Math.max(...xs)) / 2, y = (Math.min(...ys) + Math.max(...ys)) / 2;
          if (type === "uro:Door") {
            if (centres.some(([a, b]) => Math.hypot(x - a, y - b) <= 30)) doors.push([short, cm(x), cm(y), cm(lo.z)]);
          } else if (["7e5c8373", "94465a89", "762cba53", "85937246", "3580927c", "2725e869"].includes(short)) {
            limits.push([id, cm(x), cm(y), cm(lo.z), cm(Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)))]);
          }
        }
      }
    }
  }
  const url = (asset: string, lod: string) => `https://assets.cms.plateau.reearth.io/assets/${asset}/13104_shinjuku-ku_pref_2025_citygml_1_op_ubld_3dtiles_${lod}/tileset.json`;
  const manifest = {
    edition: "MLIT PLATEAU Shinjuku-ku FY2025, 53394536, 13104-ubld-1, 3D Tiles 1.0",
    licence: "PLATEAU site policy (PDL 1.0), https://www.mlit.go.jp/plateau/site-policy/", faq: "https://www.mlit.go.jp/plateau/faq/",
    survey: "2023 survey, creationDate 2024-03-15 JST, LOD4.1 公共測量成果, 地図情報レベル500, LidarSLAM計測の測量成果, lod1HeightType 点群から取得_最低値",
    urls: { lod4: url("7d/d6f2c5-80ca-4c58-ac34-a67de3786d04", "lod4"), lod1: url("e0/cde421-8b25-40de-9924-4e7d944f58cf", "lod1") },
    inputs: "Tilesets and leaf files only. LOD1 envelope hashed only. No parent geometry.",
    sha256, origin: ORIGIN, separation, streetTP,
    transform: "Draco (x,-z,y) + CESIUM_RTC centre -> ECEF -> GRS80 geodetic -> station EN at h=0. Up = ellipsoid h - separation - streetTP (m).",
    control: "plateau-section.json (EPSG:6697 CityGML SHA256 013e81b5798027387a2fdd4d4cac4d7cd25f9d0816afde2a40710c4bb7b6f977). 9842 per-face unique vertices matched to nearest floor XYZ using provisional h-37. h-TP range 36.975..37.007 m, median 36.989.",
    accuracy: "Local constant separation residual <0.02 m vs same survey, not absolute accuracy. Street 0 proxy = surface.json bldg_a72cedc4 and bldg_aaead465 bases. Absolute station datum unknown. XY grid error <=0.071 m, heights rounded to cm.",
    schema: {
      ids: "Unique first 8 hex digits of bdry_ (floors) or door_ UUID. No fare labels, connectivity or access inferred.",
      levels: "Minimum relative z (m) -> [id, projected m2 before rounding, open ring E,N,... in dm, finer for collapsed faces]. Height groups are not storey names.",
      changes: "Floor relief >=0.10 m: [id, low E,N,z, high E,N,z] m, extreme vertices, not centrelines. Includes near-vertical edges as well as possible stairs, ramps and slopes.",
      doors: "[id, bbox centre E,N, sill min z] m within 30 m of search centres", centres,
      limits: "Selected ClosureSurface [id, bbox centre E,N, min z, plan span] m. Survey limits only."
    }
  };
  return { manifest, levels, changes, doors, limits };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const data = extract(process.argv[2]!, await draco());
  writeFileSync(new URL("../data/rail/evidence/underground.json", import.meta.url), JSON.stringify(data) + "\n");
}
