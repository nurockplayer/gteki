// Astra parity (2026-12-14 JST): the Ikebukuro `?next=1` JR lane (stations/ikebukuro/scene/rail/jr.ts) in the
// Yamanote rally's look. The lane builder merges flat MeshBasic boxes per colour and role (deck, steps, yellow line,
// steel, ballast, canopy, escalator), which the global skin never converts. This dresser reads those boxes back
// (each is a transformed unit BoxGeometry), hides the flat meshes and draws the same boxes again:
// - on each island pair, one rally Kit (stations/shared/yamanote/kit.ts, the rally platform's own finishes) in
//   island-local coordinates: stone deck, coping and white line, ribbed tactile strip, trackbed asphalt, rails on
//   webs, sleepers, end fences at the stair wells, painted columns with plinth and ivory panel, a canopy with
//   fascia, battens and two rows of cased lights (the only emitters);
// - stairs, escalators, paid-hall floors, handrails, lift shafts and the South paid-hall shell as merged
//   MeshStandard parts in the rally palette, which the global skin then lights; ink nosings on every tread; a rally
//   passage dado, gold line, accent band and luminaires inside the South paid hall;
// - lift cars take a lit alloy floor.
// Look only: the hidden flat meshes keep their geometry and still take the walk and wall rays; nothing is added to
// the lane's walkable or collider lists. Every change returns a restore, so `?skin=legacy` never sees any of it.
import * as T from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { Kit, release, type Finish } from "../../../../stations/shared/yamanote/kit.ts";

/** The lane builder's flat colours (jr.ts). */
export const JR_FLAT = {
  deck: 0xb6b1a2, steps: 0x887f73, yellow: 0xe5b33c, steel: 0x686b69, ballast: 0x383937, canopy: 0xc6c9c4, escalator: 0x484b4c,
} as const;
type Source = keyof typeof JR_FLAT;
const SOURCE = new Map<number, Source>(Object.entries(JR_FLAT).map(([k, v]) => [v, k as Source]));

export const JR_LANE = "jr-platform-preview";

/** One box read back from a merged geometry: its full transform (unit box → lane space) and size. */
export interface FlatBox { source: Source; matrix: T.Matrix4; center: T.Vector3; size: T.Vector3; tilted: boolean }

const unitAxes = [new T.Vector3(), new T.Vector3(), new T.Vector3()];
/**
 * Read the boxes of a merged BoxGeometry batch back: BoxGeometry lays out 24 vertices as the +x, −x, +y, −y, +z, −z
 * faces (4 each), and every transform jr.ts applies (scale, then rotations and translations) is affine, so each face
 * pair's mean difference is that box axis and the vertex mean is its centre. Null when the layout does not fit.
 */
export function readBoxes(geometry: T.BufferGeometry, source: Source): FlatBox[] | null {
  const pos = geometry.attributes.position as T.BufferAttribute | undefined;
  if (!pos || pos.count % 24 !== 0) return null;
  const out: FlatBox[] = [];
  const mean = (start: number, n: number, into: T.Vector3) => {
    into.set(0, 0, 0);
    for (let i = start; i < start + n; i++) into.x += pos.getX(i), into.y += pos.getY(i), into.z += pos.getZ(i);
    return into.multiplyScalar(1 / n);
  };
  const a = new T.Vector3(), b = new T.Vector3();
  for (let base = 0; base < pos.count; base += 24) {
    for (let k = 0; k < 3; k++) unitAxes[k]!.copy(mean(base + 8 * k, 4, a)).sub(mean(base + 8 * k + 4, 4, b));
    const [x, y, z] = unitAxes as [T.Vector3, T.Vector3, T.Vector3];
    const center = mean(base, 24, new T.Vector3());
    const size = new T.Vector3(x.length(), y.length(), z.length());
    if (!(size.x > 0 && size.y > 0 && size.z > 0)) return null;
    const matrix = new T.Matrix4().makeBasis(x, y, z).setPosition(center);
    const tilted = Math.abs(y.y / size.y) < 0.9999 || Math.abs(x.x / size.x) < 0.9999;
    out.push({ source, matrix, center, size, tilted });
  }
  return out;
}

/** An island pair (two platform faces on one deck), from the deck slabs: lane-space bounds and deck top. */
export interface Island { x0: number; x1: number; z0: number; z1: number; top: number; rally: boolean }

/** Group the 0.28 m deck slabs into islands: slabs whose footprints touch belong to the same deck. */
export function findIslands(boxes: FlatBox[]): Island[] {
  const slabs = boxes.filter((b) => b.source === "deck" && !b.tilted && Math.abs(b.size.y - 0.28) < 0.01);
  const islands: Island[] = [];
  for (const s of slabs) {
    const r = { x0: s.center.x - s.size.x / 2, x1: s.center.x + s.size.x / 2, z0: s.center.z - s.size.z / 2, z1: s.center.z + s.size.z / 2, top: s.center.y + 0.14 };
    const hit = islands.find((i) => Math.abs(i.top - r.top) < 0.05 && r.x0 <= i.x1 + 0.01 && r.x1 >= i.x0 - 0.01 && r.z0 <= i.z1 + 0.01 && r.z1 >= i.z0 - 0.01);
    if (hit) {
      hit.x0 = Math.min(hit.x0, r.x0); hit.x1 = Math.max(hit.x1, r.x1);
      hit.z0 = Math.min(hit.z0, r.z0); hit.z1 = Math.max(hit.z1, r.z1);
    } else islands.push({ ...r, rally: false });
  }
  return islands.sort((p, q) => p.x0 - q.x0);
}

/** The island a box belongs to (deck, edges, tracks either side, canopy and columns), or null for halls and stairs. */
function islandOf(b: FlatBox, islands: Island[]): Island | null {
  const tread = (b.source === "steps" && b.size.x > 2.3) || b.source === "escalator";
  if (tread) return null;
  for (const i of islands) {
    if (b.center.x < i.x0 - 3.7 || b.center.x > i.x1 + 3.7 || b.center.z < i.z0 - 1.5 || b.center.z > i.z1 + 1.5) continue;
    if (b.center.y < i.top - 1.2 || b.center.y > i.top + 3.9) continue;
    // Walk links on the deck are dressed as deck; sloped links and handrails belong to the stairs.
    if (b.tilted && !(b.source === "deck" && Math.abs(b.center.y + b.size.y / 2 - i.top) < 0.03 && b.center.x > i.x0 && b.center.x < i.x1)) return null;
    return i;
  }
  return null;
}

const keep = (o: T.Object3D) => { o.traverse((c) => { c.userData.astraSkin = false; }); return o; };
const euler = new T.Euler(), quat = new T.Quaternion(), vPos = new T.Vector3(), vScale = new T.Vector3();

/** Put one read-back box into a Kit, at the same place (kit origin at `o`), with a rally colour and finish. */
function kitBox(k: Kit, o: T.Vector3, b: FlatBox, color: number, finish: Finish = "paint", grow = new T.Vector3()) {
  b.matrix.decompose(vPos, quat, vScale);
  euler.setFromQuaternion(quat, "YXZ");
  k.box(vPos.x - o.x, vPos.y - o.y, vPos.z - o.z, vScale.x + grow.x, vScale.y + grow.y, vScale.z + grow.z, color, finish, euler.z, euler.y, false, euler.x);
}

/** Dress one island pair; the kit's origin is the deck centre so the rally light field (bays, edge glow) lines up. */
function dressIsland(island: Island, boxes: FlatBox[]): Kit {
  const width = island.x1 - island.x0, length = island.z1 - island.z0;
  const o = new T.Vector3((island.x0 + island.x1) / 2, island.top, (island.z0 + island.z1) / 2);
  const k = new Kit({ station: "ikebukuro", width, length, number: 0 });
  const half = width / 2;
  for (const b of boxes) {
    const x = b.center.x - o.x, y = b.center.y - o.y, z = b.center.z - o.z;
    const top = y + b.size.y / 2;
    switch (b.source) {
      case "deck":
        kitBox(k, o, b, 0xb3ad9f);
        break;
      case "ballast":
        kitBox(k, o, b, 0x38393f, "asphalt");
        break;
      case "steps": // sleepers
        kitBox(k, o, b, 0x655f59);
        break;
      case "steel":
        if (b.size.y < 0.2 && b.size.z > 1) {
          // Rail: a dark web with the polished head on top (platform.ts trackbed()).
          kitBox(k, o, b, 0x62524a);
          k.box(x, top - 0.0295, z, 0.108, 0.059, b.size.z, 0xa7a6a3, "alloy");
        } else if (b.size.y > 0.8 && b.size.y < 1.1) {
          // Well-end barrier: the rally end fence (alloy rail, steel panel, yellow band).
          kitBox(k, o, b, 0x536578, "alloy");
          k.box(x, top - 0.03, z, b.size.x + 0.02, 0.059, b.size.z + 0.04, 0xa9b2bc, "alloy");
          k.box(x, top - 0.47, z, b.size.x + 0.01, 0.116, b.size.z + 0.03, 0xedbb41);
        } else kitBox(k, o, b, 0x626e7a, "alloy");
        break;
      case "yellow": {
        if (island.rally) break; // the rally platform draws its own edges()
        // The line keeps its place; the rally edge adds coping, a white line and the strip's ribs.
        const side = Math.sign(x) || 1, edge = side * half;
        kitBox(k, o, b, 0xf7bd39, "paint", new T.Vector3(0, 0.004, 0));
        for (let zz = z - b.size.z / 2 + 0.125; zz < z + b.size.z / 2; zz += 0.25) k.box(x, top + 0.004, zz, b.size.x, 0.004, 0.012, 0xbd8629);
        k.box(edge - side * 0.17, top - 0.006, z, 0.104, 0.02, b.size.z, 0xedf0eb);
        k.box(edge - side * 0.06, top - 0.008, z, 0.12, 0.015, b.size.z, 0x666974, "asphalt");
        break;
      }
      case "canopy":
        if (b.size.y > 2) {
          if (island.rally) break; // the rally platform's own columns stand here
          column(k, x, z, top);
        } else if (b.size.x > 3) canopy(k, x, z, b.size.x, b.size.z, y, top);
        else kitBox(k, o, b, 0x626e7a, "alloy"); // sign hangers
        break;
      case "escalator":
        break;
    }
  }
  return k;
}

/** A rally platform column (platform.ts roof()): painted shaft, alloy plinth and foot, ivory panel, line band. */
function column(k: Kit, x: number, z: number, top: number) {
  k.box(x, top / 2, z, 0.24, top, 0.24, 0x337570);
  k.box(x, 0.27, z, 0.42, 0.54, 0.48, 0x3c494e, "alloy");
  k.box(x, 0.04, z, 0.595, 0.078, 0.649, 0x384048);
  k.box(x, 1.515, z, 0.344, 1.632, 0.38, 0xe8e9dc);
  k.box(x, 2.276, z, 0.354, 0.14, 0.397, 0x007d69);
  k.box(x, top - 0.12, z, 0.36, 0.1, 0.36, 0xc2d4c2, "alloy");
}

/** The rally canopy (platform.ts roof(), day palette) on the builder's slab: fascia, battens and cased lights. */
function canopy(k: Kit, x: number, z: number, w: number, d: number, y: number, top: number) {
  const bottom = y - (top - y);
  k.box(x, y, z, w, top - bottom, d, 0xa4998d);
  for (const s of [-1, 1]) {
    k.box(x + s * (w / 2 + 0.04), y - 0.1, z, 0.087, 0.391, d, 0x337570, "alloy");
    k.box(x + s * (w / 2 - 0.3), bottom - 0.12, z, 0.16, 0.24, d, 0x337570, "alloy");
    k.box(x + s * (w / 2 - 0.3), bottom - 0.25, z, 0.33, 0.049, d, 0xc2d4c2, "alloy");
  }
  for (let bx = x - w / 2 + 0.6; bx < x + w / 2 - 0.5; bx += 0.333) k.box(bx, bottom - 0.04, z, 0.047, 0.08, d, 0xaba08a, "alloy");
  // Two rows of cased fluorescent lights, 1.12 m in from each platform edge like the rally's, every 3 m.
  const span = w + 1.3;
  for (const s of [-1, 1]) {
    const lx = x + s * (span / 2 - 1.12);
    for (let lz = z - d / 2 + 1.5; lz < z + d / 2 - 1; lz += 3) {
      k.box(lx, bottom - 0.14, lz, 0.35, 0.122, 2.91, 0x505662, "alloy");
      k.box(lx, bottom - 0.216, lz, 0.307, 0.039, 2.85, 0xf9f1da, "lit");
    }
  }
}

/** The merged MeshStandard parts for halls and stairs; the global skin turns them into the rally finish. */
const HALL = {
  floor: { color: 0xaaa597, name: "rally paid hall floor stone" },
  tread: { color: 0xa9a89f, name: "rally stair tread stone" },
  nosing: { color: 0x202c33, name: "rally stair nosing" },
  escalator: { color: 0x6a7276, name: "rally escalator step alloy", metalness: 0.6 },
  steel: { color: 0x8e9aa0, name: "rally handrail steel", metalness: 0.6 },
  shell: { color: 0xd9d4c6, name: "rally paid hall ivory wall" },
} as const;
type HallPart = keyof typeof HALL;

function hallPart(b: FlatBox): HallPart {
  switch (b.source) {
    case "deck": return "floor";
    case "steps": return "tread";
    case "escalator": return "escalator";
    case "canopy": return "shell";
    default: return "steel";
  }
}

/** Ink nosings on each stair tread, on the edge facing the tread below (concourse stairs, rally-dress rallyStair()). */
function nosings(treads: FlatBox[]): T.Matrix4[] {
  const flights = new Map<string, FlatBox[]>();
  for (const t of treads) {
    const key = `${(t.center.x - t.size.x / 2).toFixed(1)},${(t.center.x + t.size.x / 2).toFixed(1)}`;
    flights.set(key, [...(flights.get(key) ?? []), t]);
  }
  const out: T.Matrix4[] = [];
  for (const flight of flights.values()) {
    for (const t of flight) {
      // The nearest tread along the same flight tells which way it climbs (flights may share an x span).
      let next: FlatBox | null = null;
      for (const n of flight) {
        if (n === t || Math.abs(n.center.y - t.center.y) > 0.4) continue;
        if (!next || Math.abs(n.center.z - t.center.z) < Math.abs(next.center.z - t.center.z)) next = n;
      }
      if (!next) continue;
      const up = Math.sign((next.center.z - t.center.z) * (next.center.y - t.center.y)) || 1;
      const top = t.center.y + t.size.y / 2, front = t.center.z - up * (t.size.z / 2 - 0.03);
      out.push(new T.Matrix4().compose(new T.Vector3(t.center.x, top + 0.004, front), quat.identity(), new T.Vector3(t.size.x - 0.07, 0.011, 0.048)));
    }
  }
  return out;
}

/** The rally passage dado, gold line, accent band and a luminaire row inside the South paid-hall shell (rallyPassage()). */
function passage(shell: FlatBox[]): Kit | null {
  const roof = shell.find((b) => b.size.y < 0.2);
  if (!roof) return null;
  const walls = shell.filter((b) => b.size.y > 1);
  if (!walls.length) return null;
  const floorY = Math.min(...walls.map((w) => w.center.y - w.size.y / 2));
  const o = new T.Vector3(roof.center.x, floorY, roof.center.z);
  const k = new Kit({ station: "ikebukuro", width: roof.size.x, length: roof.size.z, number: 0 }, true);
  const height = roof.center.y - roof.size.y / 2 - floorY;
  for (const w of walls) {
    const alongZ = w.size.z > w.size.x;
    const len = alongZ ? w.size.z : w.size.x;
    // Inner face: the wall side facing the hall centre.
    const toward = alongZ ? Math.sign(o.x - w.center.x) : Math.sign(o.z - w.center.z);
    const face = (alongZ ? w.center.x + toward * w.size.x / 2 : w.center.z + toward * w.size.z / 2) + toward * 0.016;
    const at = (y: number, h: number, color: number, finish: Finish = "paint") => alongZ
      ? k.box(face - o.x, y, w.center.z - o.z, 0.03, h, len, color, finish)
      : k.box(w.center.x - o.x, y, face - o.z, len, h, 0.03, color, finish);
    at(0.205, 0.41, 0x425159, "alloy");
    at(0.42, 0.02, 0xc0c8c8, "alloy");
    at(2.034, 0.045, 0xe3ad49);
    at(2.259, 0.344, 0x3b6794);
  }
  const along = roof.size.z > roof.size.x;
  const len = along ? roof.size.z : roof.size.x;
  for (let s = -len / 2 + 2; s + 1.9 <= len / 2 + 0.01; s += 4) {
    const [x, z] = along ? [0, s] : [s, 0], [w, d] = along ? [0.294, 3.796] : [3.796, 0.294];
    k.box(x, height - 0.06, z, w, 0.113, d, 0x3a4248, "alloy");
    k.box(x, height - 0.13, z, w * 0.77, 0.03, d * 0.977, 0xe3f5ff, "lit");
  }
  k.root.position.copy(o);
  return k;
}

/** Move a built Kit's instanced meshes straight under the lane (its disposer walks direct mesh children only). */
function mount(lane: T.Object3D, k: Kit, origin: T.Vector3, added: T.Object3D[]) {
  for (const mesh of [...k.build().children]) {
    mesh.position.add(origin);
    mesh.updateMatrix();
    (mesh as T.InstancedMesh).computeBoundingSphere?.();
    lane.add(keep(mesh));
    added.push(mesh);
  }
}

/** Dress the JR lane once it has joined the station root; null when it is absent or already dressed. */
export function dressIkebukuroRail(root: T.Object3D): (() => void) | null {
  const lane = root.children.find((o) => o.name === JR_LANE);
  if (!lane || lane.userData.astraIkebukuroRail) return null;
  const flat: T.Mesh[] = [], boxes: FlatBox[] = [];
  const cars: T.Mesh[] = [];
  for (const o of lane.children) {
    if (!(o instanceof T.Mesh) || o instanceof T.InstancedMesh || !(o.material instanceof T.MeshBasicMaterial) || o.material.map) continue;
    const source = SOURCE.get(o.material.color.getHex());
    if (!source) continue;
    // A lift car is its own mesh (it moves); the batches are merged and sit at the lane origin.
    if (o.geometry.type === "BoxGeometry") { cars.push(o); continue; }
    const read = readBoxes(o.geometry, source);
    if (!read) continue;
    flat.push(o);
    boxes.push(...read);
  }
  if (!flat.length) return null;
  lane.userData.astraIkebukuroRail = true;

  const islands = findIslands(boxes);
  // The rally's own platform (islands 5/6 under `?next=1`) brings its edges and columns.
  for (const rally of lane.children.filter((o) => o.name.startsWith("Yamanote"))) {
    const at = rally.position;
    const hit = islands.find((i) => at.x > i.x0 && at.x < i.x1 && at.z > i.z0 && at.z < i.z1);
    if (hit) hit.rally = true;
  }
  const byIsland = new Map<Island, FlatBox[]>(islands.map((i) => [i, []]));
  const hall = new Map<HallPart, T.Matrix4[]>();
  const treads: FlatBox[] = [], shell: FlatBox[] = [];
  for (const b of boxes) {
    const island = islandOf(b, islands);
    if (island) { byIsland.get(island)!.push(b); continue; }
    const part = hallPart(b);
    hall.set(part, [...(hall.get(part) ?? []), b.matrix]);
    if (part === "tread") treads.push(b);
    if (part === "shell") shell.push(b);
  }
  hall.set("nosing", nosings(treads));

  const added: T.Object3D[] = [];
  for (const [island, own] of byIsland) {
    const k = dressIsland(island, own);
    mount(lane, k, new T.Vector3((island.x0 + island.x1) / 2, island.top, (island.z0 + island.z1) / 2), added);
  }
  const hallKit = passage(shell);
  if (hallKit) mount(lane, hallKit, hallKit.root.position.clone(), added);

  const unit = new T.BoxGeometry();
  for (const [part, matrices] of hall) {
    if (!matrices.length) continue;
    const spec = HALL[part];
    const geometry = mergeGeometries(matrices.map((m) => unit.clone().applyMatrix4(m)))!;
    const mesh = new T.Mesh(geometry, new T.MeshStandardMaterial({ color: spec.color, name: spec.name, roughness: 0.72, metalness: "metalness" in spec ? spec.metalness : 0 }));
    mesh.name = `astra-jr-${part}`;
    lane.add(mesh);
    added.push(mesh);
  }
  unit.dispose();

  const was = flat.map((m) => m.visible);
  for (const m of flat) m.visible = false;
  const carMaterial = cars.length ? new T.MeshStandardMaterial({ color: 0xa9b2bc, name: "rally lift car floor alloy", roughness: 0.5, metalness: 0.6 }) : null;
  const carWas = cars.map((c) => c.material);
  for (const c of cars) c.material = carMaterial!;

  return () => {
    cars.forEach((c, i) => { c.material = carWas[i]!; });
    carMaterial?.dispose();
    flat.forEach((m, i) => { m.visible = was[i]!; });
    for (const o of added) release(o);
    delete lane.userData.astraIkebukuroRail;
  };
}
