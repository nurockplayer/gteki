// Astra parity (2026-12-14 JST, #2204): walkable platforms for `?next=1` rail lanes that have no scene module of
// their own (Odakyu), in the Yamanote rally's platform language: asphalt deck under the wet stone, tactile edge,
// platform doors where the lane records them, trackbeds with buffer stops, a lit soffit with cased lamp rows and
// cream walls carrying the line colour. Built with the station (not on approach), so the explorer's greybox skips
// every walk that now has a floor; corridors, gates and stairs between the lane's nodes stay generated. Geometry
// follows the lane JSON (centerlines, widths, levels); routes and graph are untouched.
import * as T from "three";
import type { SceneContext, StationScene } from "@gteki/scene-api";
import type { RailLane } from "@gteki/scene-api/rail-registry";
import { Kit, pavement, release, type Platform } from "../../../shared/yamanote/kit.ts";
import { endFence, keepRallyLook, trackSign } from "./rally-dress.ts";
import { stableHypot } from "../stable-hypot.ts";

type XY = [number, number];

/** Operators' published line colours (no line-colour data for these lines exists in the repo yet). */
const LINE_COLOURS: Record<string, { hex: number; css: string; ink: string; ja: string; en: string }> = {
  OH: { hex: 0x2288cc, css: "#2288cc", ink: "#ffffff", ja: "小田急線", en: "Odakyu Line" },
};
/** Faces with platform doors, from the lane's own notes (odakyu.json gaps: door-equipped faces 4, 5, 8 and 9). */
const PLATFORM_DOORS: Record<string, number[]> = { OH: [4, 5, 8, 9] };
/** Faces closer than this (m) share one island walk surface; wider gaps hold a track. */
const ISLAND_GAP = 2.8;
/** Trackbed centre from a lone face's edge (rally platform.ts: half + 1.77). */
const BED_OFFSET = 1.77;

export interface LayoutFace { id: string; number: number; track: string; s: number; half: number; along: [number, number]; doors: boolean; side: -1 | 1 }
export interface LayoutIsland { faces: LayoutFace[]; s: [number, number]; along: [number, number] }
export interface LayoutBed { track: string; s: number; along: [number, number] }
export interface LayoutLevel { level: string; z: number; origin: XY; u: XY; v: XY; islands: LayoutIsland[]; beds: LayoutBed[] }

/**
 * Plan of a lane's platforms per level in a level frame: `u` runs from the platform entries (centerline[0]) to their
 * far ends, `v` across (s), `along` is measured on `u` from `origin`. Faces closer than ISLAND_GAP form one island;
 * each track's bed lies between the faces that share it, or BED_OFFSET beyond a lone face's edge, away from its
 * island partner; each face's tactile edge (`side`) looks at its bed.
 */
export function platformLayout(lane: RailLane): LayoutLevel[] {
  const doors = new Set(PLATFORM_DOORS[lane.lineCode] ?? []);
  const levels: LayoutLevel[] = [];
  for (const level of lane.levels) {
    const platforms = lane.platforms.filter((p) => p.level === level.id && p.centerline && p.width_m);
    if (!platforms.length) continue;
    let ux = 0, uy = 0;
    for (const p of platforms) { const [[ax, ay], [bx, by]] = p.centerline!; const l = stableHypot(bx - ax, by - ay); ux += (bx - ax) / l; uy += (by - ay) / l; }
    const ul = stableHypot(ux, uy); ux /= ul; uy /= ul;
    const origin: XY = [platforms.reduce((s, p) => s + p.centerline![0][0], 0) / platforms.length, platforms.reduce((s, p) => s + p.centerline![0][1], 0) / platforms.length];
    const v: XY = [uy, -ux];
    const along = ([x, y]: XY) => (x - origin[0]) * ux + (y - origin[1]) * uy;
    const across = ([x, y]: XY) => (x - origin[0]) * v[0] + (y - origin[1]) * v[1];
    const faces: LayoutFace[] = platforms.map((p) => {
      const [a, b] = p.centerline!;
      const face: LayoutFace = { id: p.id, number: Number(p.number), track: String(p.track), s: (across(a) + across(b)) / 2, half: p.width_m! / 2,
        along: [Math.min(along(a), along(b)), Math.max(along(a), along(b))], doors: doors.has(Number(p.number)), side: 1 };
      return face;
    }).sort((a, b) => a.s - b.s);
    const islands: LayoutIsland[] = [];
    for (const face of faces) {
      const last = islands.at(-1);
      if (last && face.s - face.half - last.s[1] < ISLAND_GAP) {
        last.faces.push(face);
        last.s[1] = Math.max(last.s[1], face.s + face.half);
        last.along = [Math.min(last.along[0], face.along[0]), Math.max(last.along[1], face.along[1])];
      } else islands.push({ faces: [face], s: [face.s - face.half, face.s + face.half], along: [...face.along] });
    }
    const islandOf = (f: LayoutFace) => islands.find((i) => i.faces.includes(f))!;
    const beds: LayoutBed[] = [];
    for (const track of new Set(faces.map((f) => f.track))) {
      const on = faces.filter((f) => f.track === track);
      const span: [number, number] = [Math.min(...on.map((f) => f.along[0])), Math.max(...on.map((f) => f.along[1]))];
      let s: number;
      if (on.length > 1) {
        const [lo, hi] = [on[0]!, on.at(-1)!];
        s = (lo.s + lo.half + hi.s - hi.half) / 2;
      } else {
        const f = on[0]!, island = islandOf(f);
        // A lone face looks away from its island partner; a lone single face takes the side with more room.
        const out = island.faces.length > 1 ? (f.s - (island.s[0] + island.s[1]) / 2 >= 0 ? 1 : -1) : (f.s >= 0 ? 1 : -1);
        s = out > 0 ? island.s[1] + BED_OFFSET : island.s[0] - BED_OFFSET;
      }
      beds.push({ track, s, along: span });
      for (const f of on) f.side = s >= f.s ? 1 : -1;
    }
    levels.push({ level: level.id, z: level.z_m, origin, u: [ux, uy], v, islands, beds });
  }
  return levels;
}

/** Rects [x0, x1, z0, z1] of `rect` minus `hole` (both axis-aligned in the same frame). */
function subtract(rect: number[], hole: number[]): number[][] {
  const [x0, x1, z0, z1] = rect as [number, number, number, number];
  const [hx0, hx1, hz0, hz1] = hole as [number, number, number, number];
  if (hx1 <= x0 || hx0 >= x1 || hz1 <= z0 || hz0 >= z1) return [rect];
  const out: number[][] = [];
  if (hz0 > z0) out.push([x0, x1, z0, hz0]);
  if (hz1 < z1) out.push([x0, x1, hz1, z1]);
  const mz0 = Math.max(z0, hz0), mz1 = Math.min(z1, hz1);
  if (hx0 > x0) out.push([x0, hx0, mz0, mz1]);
  if (hx1 < x1) out.push([hx1, x1, mz0, mz1]);
  return out;
}

function bed(b: Kit, x: number, z0: number, z1: number, colour: number) {
  const span = z1 - z0, cz = (z0 + z1) / 2;
  b.box(x, -0.925, cz, 3.92, 0.3, span, 0x38393f, "asphalt");
  for (let z = z0 + 0.33; z < z1; z += 0.66) b.box(x, -0.748, z, 2.58, 0.136, 0.218, 0x655f59);
  for (const side of [-1, 1]) {
    const rx = x + side * 0.553;
    b.box(rx, -0.634, cz, 0.081, 0.156, span, 0x62524a);
    b.box(rx, -0.537, cz, 0.108, 0.059, span, 0xa7a6a3, "alloy");
    b.box(x + side * 1.41, -0.552, cz, 0.076, 0.14, span, 0x292e34);
  }
  // Terminal buffer stop at the concourse end, in the line colour with a red lamp.
  const end = z1 - 0.6;
  b.box(x, -0.3, end, 2.2, 0.62, 0.5, 0x3a4248, "alloy");
  b.box(x, 0.06, end - 0.27, 2.0, 0.22, 0.06, colour);
  for (const side of [-1, 1]) b.box(x + side * 0.7, -0.05, end - 0.3, 0.28, 0.28, 0.08, 0xffdf6a, "paint");
  b.box(x, 0.3, end, 0.18, 0.18, 0.18, 0xff4a3a, "lit");
}

/**
 * The lane's platforms, beds, soffit and walls, one group per level. Kit-local frame per level: +z runs from the far
 * ends to the entries (the rally's stair end), x across.
 */
export function buildPreviewPlatforms(ctx: SceneContext, lane: RailLane) {
  const colour = LINE_COLOURS[lane.lineCode] ?? { hex: 0x8a96a0, css: "#8a96a0", ink: "#ffffff", ja: lane.line.ja, en: lane.line.en };
  const root = new T.Group();
  root.name = `rail-preview:${lane.lineCode}`;
  const walkable: T.Object3D[] = [];
  const unit = new T.BoxGeometry();
  const deckMaterial = new T.MeshBasicMaterial({ visible: false });
  const levels = platformLayout(lane);
  const paid = new Map((lane.paidConcourseNodes ?? []).map((n) => [n.id, { level: n.level, p: n.position }]));
  const levelZ = new Map(lane.levels.map((l) => [l.id, l.z_m]));
  for (const L of levels) {
    const enu = (along: number, s: number, z = L.z) => ctx.enuToRenderer({ x: L.origin[0] + L.u[0] * along + L.v[0] * s, y: L.origin[1] + L.u[1] * along + L.v[1] * s, z });
    const o = new T.Vector3(...enu(0, 0)), zAxis = new T.Vector3(...enu(-1, 0)).sub(o).normalize(), xAxis = new T.Vector3(...enu(0, 1)).sub(o).normalize();
    // Kit frame: x = s (across, +v), z = -along. Mirror when +v does not land on the renderer's right of +z.
    const mirror = zAxis.clone().cross(xAxis).y > 0 ? 1 : -1;
    const group = new T.Group();
    group.position.copy(o);
    group.rotation.y = Math.atan2(zAxis.x, zAxis.z);
    group.scale.x = mirror;
    group.name = `${root.name}:${L.level}`;
    root.add(group);
    const indoor = L.z < -1;
    const ceiling = indoor ? 4.2 : 4.9;
    // Connector stairwells: the lane's level changes between paid hubs (plan rect along the leg, 6 m wide).
    const legs = lane.connectors.flatMap((c) => {
      const a = paid.get(c.from), b = paid.get(c.to);
      if (!a || !b || a.level === b.level) return [];
      const [hi, low] = levelZ.get(a.level)! > levelZ.get(b.level)! ? [a, b] : [b, a];
      const p = (q: XY) => ({ along: (q[0] - L.origin[0]) * L.u[0] + (q[1] - L.origin[1]) * L.u[1], s: (q[0] - L.origin[0]) * L.v[0] + (q[1] - L.origin[1]) * L.v[1] });
      const ph = p(hi.p), pl = p(low.p);
      // The upper end is the stair head: the deck keeps it; the soffit below opens half a metre past it.
      const [top, foot] = [ph.along, pl.along];
      const lo = Math.min(top, foot), hiA = Math.max(top, foot);
      const reach = (keep: number): [number, number] => [top >= foot ? -hiA - keep : -hiA - 1, top >= foot ? -lo + 1 : -lo + keep];
      const [dz0, dz1] = reach(0), [uz0, uz1] = reach(0.5);
      const sx: [number, number] = [Math.min(ph.s, pl.s) - 3, Math.max(ph.s, pl.s) + 3];
      return [{ down: hi.level === L.level ? [...sx, dz0, dz1] : null, up: low.level === L.level ? [...sx, uz0, uz1] : null }];
    });
    // The rally platform finish (night) on both levels; its indoor concourse finish blows out the ivory plates.
    const level = new Kit({ station: "shinjuku", width: 7, length: 40, number: 0 });
    const minS = Math.min(...L.islands.map((i) => i.s[0]), ...L.beds.map((b) => b.s - 2.2)) - 0.6;
    const maxS = Math.max(...L.islands.map((i) => i.s[1]), ...L.beds.map((b) => b.s + 2.2)) + 0.6;
    const far = Math.max(...L.islands.map((i) => i.along[1])), near = Math.min(...L.islands.map((i) => i.along[0]));
    for (const b of L.beds) bed(level, b.s, -(b.along[1] + 40), -b.along[0] + 2.5, colour.hex);
    // Soffit: dark slab with battens across the tracks and a line-colour fascia; holes over stairs rising from here.
    const slab = [minS, maxS, -(far + 6), -near + 3.5];
    let pieces = [slab];
    for (const leg of legs) if (leg.up) pieces = pieces.flatMap((r) => subtract(r, leg.up!));
    for (const [x0, x1, z0, z1] of pieces as Array<[number, number, number, number]>) {
      level.box((x0 + x1) / 2, ceiling + 0.15, (z0 + z1) / 2, x1 - x0, 0.3, z1 - z0, 0x404a58);
      for (let z = Math.ceil(z0 / 1.2) * 1.2; z < z1; z += 1.2) level.box((x0 + x1) / 2, ceiling - 0.04, z, x1 - x0, 0.08, 0.05, 0x2a333c, "alloy");
    }
    // Underground: cream walls with the line colour (rally metro(): cream 0xcad3d1, bands at 0.22 and 2.36 m) beyond
    // the beds. At ground level the sides stay open like the rally's platform (walls there hid the city from JR 14):
    // the soffit ends in a line-colour fascia.
    for (const x of [minS - 0.1, maxS + 0.1]) {
      const z0 = indoor ? -(far + 40) : slab[2]!, z1 = slab[3]!, cz = (z0 + z1) / 2, len = z1 - z0;
      if (!indoor) {
        level.box(x, ceiling - 0.05, cz, 0.12, 0.62, len, 0x485b70, "alloy");
        level.box(x + Math.sign(x) * 0.065, ceiling - 0.12, cz, 0.012, 0.18, len, colour.hex);
        continue;
      }
      level.box(x, ceiling / 2 - 0.6, cz, 0.2, ceiling + 1.2, len, 0xcad3d1);
      for (const y of [0.22, 2.36]) level.box(x - Math.sign(x) * 0.11, y, cz, 0.02, 0.21, len, colour.hex);
    }
    group.add(keepRallyLook(level.build()));

    for (const island of L.islands) {
      const width = island.s[1] - island.s[0], length = island.along[1] - island.along[0];
      const cs = (island.s[0] + island.s[1]) / 2, ca = (island.along[0] + island.along[1]) / 2;
      const spec: Platform = { station: "shinjuku", width, length, number: island.faces[0]!.number };
      const b = new Kit(spec);
      const kitRoot = b.root;
      kitRoot.position.set(cs, 0, -ca);
      const half = width / 2, end = length / 2;
      // Deck pieces (island-local): walkable boxes and the rally stone, holes where stairs drop to the level below.
      let deck = [[-half, half, -end, end]];
      for (const leg of legs) {
        if (!leg.down) continue;
        const [x0, x1, z0, z1] = leg.down as [number, number, number, number];
        deck = deck.flatMap((r) => subtract(r, [x0 - cs, x1 - cs, z0 + ca, z1 + ca]));
      }
      for (const [x0, x1, z0, z1] of deck as Array<[number, number, number, number]>) {
        const w = x1 - x0, d = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
        if (w < 0.3 || d < 0.3) continue;
        b.box(cx, -0.286, cz, w, 0.56, d, 0x535560, "asphalt");
        const stone = pavement({ ...spec, width: w, length: d }, false);
        stone.position.set(cx, 0.004, cz);
        kitRoot.add(stone);
        const floor = new T.Mesh(unit, deckMaterial);
        floor.position.set(cx, -0.18, cz);
        floor.scale.set(w, 0.36, d);
        kitRoot.add(floor);
        walkable.push(floor);
      }
      for (const face of island.faces) {
        const x = face.s - cs + face.side * (face.half - 0.773);
        const z0 = -(face.along[1] - ca), z1 = -(face.along[0] - ca), cz = (z0 + z1) / 2, len = z1 - z0;
        const s = face.side;
        // Tactile strip, white line and the dark coping (rally platform.ts edges()).
        b.box(x, 0.009, cz, 0.336, 0.014, len, 0xf7bd39);
        b.box(x + s * 0.34, 0.011, cz, 0.104, 0.02, len, 0xedf0eb);
        b.box(x + s * 0.596, 0.009, cz, 0.29, 0.015, len, 0x666974, "asphalt");
        for (let z = z0 + 0.6; z < z1; z += 1.2) {
          b.box(x + s * 0.542, 0.02, z, 0.098, 0.015, 0.7, 0x252c32);
          if (!face.doors) continue;
          // Platform doors: alloy posts, glass leaves and the line-colour band (rally edges(), JY green → line colour).
          const edge = x + s * 0.877;
          b.box(edge, 0.574, z, 0.103, 1.164, 0.103, 0x69757c, "alloy");
          b.box(edge, 0.58, z + 0.6, 0.069, 1.022, 1.12, 0x798694, "glass");
          b.box(edge, 1.151, z + 0.6, 0.152, 0.075, 1.2, 0x97a6a9, "alloy");
          b.box(edge, 0.678, z + 0.6, 0.09, 0.083, 1.2, colour.hex);
        }
        // Lamp rows over each face (rally roof(): cased strips every 3 m above the walking line).
        const lampX = face.s - cs + face.side * Math.max(0.3, face.half - 1.12);
        for (let z = z0 + 1.5; z < z1 - 1; z += 3) {
          b.box(lampX, ceiling - 0.62, z, 0.35, 0.122, 2.91, 0x505662, "alloy");
          b.box(lampX, ceiling - 0.698, z, 0.307, 0.039, 2.85, 0xf9f1da, "lit");
          for (const dz of [-0.98, 0.98]) b.rod(lampX, ceiling - 0.3, z + dz, 0.016, 0.6, 0x626e7a);
        }
        // Track signs facing the concourse end: the track number on the line colour, no JR nameplate.
        for (const at of [z1 - 9, cz]) {
          trackSign(b, face.s - cs, 2.72, at, false, { ja: colour.ja, en: colour.en, chip: String(face.number),
            chipColor: colour.css, chipInk: colour.ink, key: `track-${face.number}` }, 2.6);
        }
      }
      // Columns down the island (rally roof() posts: paint shaft, alloy base, ivory plate, line-colour band).
      const columnX = island.faces.length > 1 ? 0 : -island.faces[0]!.side * Math.max(0, half - 1.1);
      for (let z = -end + 6; z < end - 4; z += 12) {
        b.box(columnX, ceiling / 2, z, 0.26, ceiling, 0.26, 0x485b70, "alloy");
        b.box(columnX, 0.27, z, 0.42, 0.54, 0.42, 0x3c494e, "alloy");
        b.box(columnX, 1.515, z, 0.3, 1.632, 0.3, 0xe8e9dc);
        b.box(columnX, 2.276, z, 0.31, 0.14, 0.31, colour.hex);
        // Benches either side of every other column (rally furnishings(), reduced to seat, back and legs).
        if (Math.round((z + end) / 12) % 2) continue;
        for (const dz of [-1.6, 1.6]) {
          b.box(columnX, 0.452, z + dz, 0.45, 0.06, 1.9, 0x3e586c, "alloy");
          b.box(columnX - 0.2, 0.72, z + dz, 0.06, 0.42, 1.9, 0x4a758d, "alloy");
          for (const e of [-0.8, 0.8]) b.box(columnX, 0.21, z + dz + e, 0.36, 0.42, 0.06, 0x536578, "alloy");
        }
      }
      endFence(b, -half, half, -end + 0.08);
      b.build();
      group.add(keepRallyLook(kitRoot));
    }
  }
  root.traverse((o) => { if (o.userData.astraSkin === undefined) o.userData.astraSkin = false; });
  return {
    root, walkable, colliders: [] as T.Object3D[],
    dispose() {
      release(root);
      unit.dispose();
      deckMaterial.dispose();
    },
  };
}
