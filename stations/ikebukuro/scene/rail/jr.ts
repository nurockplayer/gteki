import { buildEscalatorSteps } from "../escalator-steps.ts";
import { buildPlatform } from "../../../shared/yamanote/platform.ts";
import type { SceneContext, StationScene } from "@gteki/scene-api";
import type { RailLane } from "@gteki/scene-api/rail-registry";
import type { BufferGeometry, Camera, MeshBasicMaterial, Object3D, Vector3 } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { cutRegions, disposePortalCuts, type PortalCutResources } from "../../../../apps/web/src/explorer/portalCut.ts";
import { prepareRayTrees } from "../../../../apps/web/src/explorer/meshBvh.ts";
import { buildJrPassengers, planJrPassengers, riderGuards, type RiderIsland } from "./jr-passengers.ts";
import { buildJrTrains, planJrTrains, type JrFace } from "./jr-trains.ts";
import { buildMetropolitanDeck } from "./metropolitan-deck.ts";

/** Box corners are x + 2y + 4z; quads wind outward in ENU. The last value fakes overhead light (as metropolitan-deck). */
const FACES: [number, number, number, number, number][] = [
  [0, 4, 6, 2, 0.95], [1, 3, 7, 5, 0.95], [0, 1, 5, 4, 1], [2, 6, 7, 3, 1], [0, 2, 3, 1, 0.74], [4, 5, 7, 6, 1.06],
];
/**
 * Island dress palette, reused from this lane and the Metropolitan deck: steel and yellow from the batches below,
 * graphite, rail, platinum, skirt, socket frame and strip light from metropolitan-deck.ts. Joint is yellow at 0.8.
 */
const INK = {
  steel: 0x686b69, graphite: 0x3d4044, frame: 0x8f9391, purlin: 0x9a9d9b, drip: 0xd0d2cf, housing: 0xc2c5c2,
  diffuser: 0xfffbf1, socket: 0x2b2d30, jacket: 0x9a9d9b, coping: 0xd0d2cf, yellow: 0xe5b33c, joint: 0xb78f30,
  recess: 0x2f3235,
};
/**
 * Hanging platform boards. They hang from the rafters nearest a 12 m cadence around the mid-platform arrival
 * (offsets from the island middle), with the bottom 2.25 m above the deck. Each face is 0.6 m tall, drawn at 200 px/m.
 * Narrow halves get a shorter board, and wide halves stop at 3.4 m.
 */
const BOARD = { cadence: [-19, -7, 5, 17], bottom: 2.25, tall: 0.6, depth: 0.08, wide: 3.4, ppm: 200, px: 120 };
const BOARD_FONT = `"Hiragino Sans", "Hiragino Kaku Gothic ProN", "Noto Sans JP", "Yu Gothic", Meiryo, sans-serif`;
const BOARD_INK = { face: "#1a2124", seam: "#0d1214", rivet: "#55616a", rule: "#4b575b", paper: "#f3f1e8", sub: "#b4bec1", dark: "#0e1618" };
type BoardFace = { number: string; ja: string; en: string; code: string; accent: string; stationJa: string; stationEn: string };

/**
 * Paints one face of a platform board with only fillRect and fillText. The layout puts the track end on the left.
 * `mirror` moves whole blocks, never glyphs, so the number tile sits over the track from both directions.
 */
function paintBoard(ink: CanvasRenderingContext2D, ox: number, oy: number, w: number, face: BoardFace, mirror: boolean) {
  const h = BOARD.px;
  const at = (x: number, width: number) => mirror ? ox + w - x - width : ox + x;
  const rect = (x: number, y: number, width: number, tall: number, fill: string) => {
    ink.fillStyle = fill;
    ink.fillRect(at(x, width), oy + y, width, tall);
  };
  /** `near` aligns toward the track end of its block. */
  const write = (value: string, x: number, width: number, baseline: number, size: number, fill: string,
    align: "near" | "center", spacing = 0, weight = 800) => {
    Object.assign(ink, {
      font: `${weight} ${size}px ${BOARD_FONT}`, fillStyle: fill, letterSpacing: `${spacing}px`, textBaseline: "alphabetic",
      textAlign: align === "center" ? "center" : mirror ? "right" : "left",
    });
    const left = at(x, width);
    ink.fillText(value, align === "center" ? left + width / 2 : mirror ? left + width : left, oy + baseline, width);
  };
  const tile = h, inner = 6, station = 112;
  rect(0, 0, w, h, BOARD_INK.face);
  // A line-colour rule along the head carries the track tile's colour to the inner accent edge.
  rect(0, 0, w, 5, face.accent);
  rect(0, h - 3, w, 3, BOARD_INK.seam);
  rect(0, 0, tile, h, face.accent);
  rect(tile, 0, 3, h, BOARD_INK.seam);
  write(face.number, 0, tile, 86, 80, BOARD_INK.dark, "center");
  write("番線  TRACK", 0, tile, 109, 13, BOARD_INK.dark, "center", 1, 700);
  rect(w - inner, 0, inner, h, face.accent);
  const stationX = w - inner - 14 - station;
  write(face.stationJa, stationX, station, 64, 40, BOARD_INK.paper, "center", 4);
  write(face.stationEn.toUpperCase(), stationX, station, 96, 13, BOARD_INK.sub, "center", 2.5, 700);
  rect(stationX - 12, 26, 2, 70, BOARD_INK.rule);
  let end = stationX - 26;
  if (face.code) {
    const [, letters = face.code, digits = ""] = /^([A-Z]+)(\d+)$/.exec(face.code) ?? [];
    const chip = 54, x = end - chip;
    rect(x, 26, chip, 70, face.accent);
    rect(x + 4, 30, chip - 8, 62, BOARD_INK.paper);
    write(letters, x + 4, chip - 8, 55, 18, BOARD_INK.dark, "center");
    write(digits, x + 4, chip - 8, 84, 26, BOARD_INK.dark, "center");
    end = x - 12;
  }
  const body = tile + 18;
  write(face.ja, body, end - body, 62, 40, BOARD_INK.paper, "near");
  write(face.en.toUpperCase(), body, end - body, 94, 15, BOARD_INK.sub, "near", 1.5, 700);
  for (const [x, y] of [[tile + 8, 11], [w - inner - 12, 11], [tile + 8, h - 13], [w - inner - 12, h - 13]] as const) {
    rect(x, y, 4, 4, BOARD_INK.rivet);
  }
}

/** Clear width of a JR escalator's steps, between the skirt decks (m). */
const JR_STEP_WIDTH = 1.1;

export default function buildJr(ctx: SceneContext, lane: RailLane, scene: StationScene) {
  const { THREE, bundle } = ctx;
  const root = new THREE.Group();
  root.name = "jr-platform-preview";
  const walkable: Object3D[] = [];
  const colliders: Object3D[] = [];
  const deck = new THREE.MeshBasicMaterial({ color: 0xb6b1a2 });
  const steps = new THREE.MeshBasicMaterial({ color: 0x887f73 });
  const yellow = new THREE.MeshBasicMaterial({ color: 0xe5b33c });
  const steel = new THREE.MeshBasicMaterial({ color: 0x686b69 });
  const ballast = new THREE.MeshBasicMaterial({ color: 0x383937 });
  const canopy = new THREE.MeshBasicMaterial({ color: 0xc6c9c4 });
  const escalator = new THREE.MeshBasicMaterial({ color: 0x484b4c });
  const batches = new Map<MeshBasicMaterial, Map<"ground" | "wall" | "detail", BufferGeometry[]>>();
  const boxGeometry = new THREE.BoxGeometry();
  const add = (material: MeshBasicMaterial, role: "ground" | "wall" | "detail", geometry: BufferGeometry) => {
    const groups = batches.get(material) ?? new Map();
    batches.set(material, groups);
    const batch = groups.get(role) ?? [];
    groups.set(role, batch);
    batch.push(geometry);
  };
  const box = (x0: number, x1: number, y0: number, y1: number, top: number, depth: number,
    material: MeshBasicMaterial, role: "ground" | "wall" | "detail" = "detail") => {
    add(material, role, boxGeometry.clone().scale(x1 - x0, depth, y1 - y0)
      .translate(...ctx.enuToRenderer({ x: (x0 + x1) / 2, y: (y0 + y1) / 2, z: top - depth / 2 })));
  };
  const beam = (a: Vector3, b: Vector3, width: number, depth: number, material: MeshBasicMaterial, role: "ground" | "wall" | "detail", overlap = 0.24) => {
    const delta = b.clone().sub(a);
    const length = Math.hypot(delta.x, delta.z);
    const geometry = boxGeometry.clone().scale(Math.hypot(length, delta.y) + overlap, depth, width);
    geometry.translate(0, -depth / 2, 0).rotateZ(Math.atan2(delta.y, length)).rotateY(Math.atan2(-delta.z, delta.x));
    const mid = a.clone().lerp(b, 0.5);
    add(material, role, geometry.translate(mid.x, mid.y, mid.z));
  };
  // Every bare island's dress goes into one vertex-coloured batch: one extra draw, nothing walkable or solid.
  const dress = { position: [] as number[], color: [] as number[], index: [] as number[] };
  const tint = new THREE.Color();
  /** ENU box from z0 to z1. `lit` skips the face shading, for diffusers. */
  const slab = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, hex: number, lit = false) => {
    if (x1 - x0 < 1e-4 || y1 - y0 < 1e-4 || z1 - z0 < 1e-4) return;
    tint.setHex(hex);
    for (const [a, b, c, d, shade] of FACES) {
      const base = dress.position.length / 3, gain = lit ? 1 : shade;
      for (const corner of [a, b, c, d]) {
        dress.position.push(...ctx.enuToRenderer({ x: corner & 1 ? x1 : x0, y: corner & 2 ? y1 : y0, z: corner & 4 ? z1 : z0 }));
        dress.color.push(Math.min(1, tint.r * gain), Math.min(1, tint.g * gain), Math.min(1, tint.b * gain));
      }
      dress.index.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  };
  const edges = bundle.edges.filter(edge => edge.id.startsWith("rail:jr:"));
  const height = bundle.floors.find(floor => floor.id === "jr-1f")!.renderElevationM;
  const liftWalks: import("three").Box3[] = [];
  const liftHalf = 1.15;
  const liftEdges = edges.filter(edge => edge.mode === "elevator");
  const liftStops = new Set(liftEdges.flatMap(edge => [edge.from, edge.to]));
  const flights = edges.filter(edge => edge.mode === "stairs" || edge.mode === "escalator").map(edge => {
    const [a, b] = [edge.geometry[0]!, edge.geometry.at(-1)!];
    const [low, high] = a.z! < b.z! ? [a, b] : [b, a];
    const width = edge.mode === "escalator" ? 1.9 : 2.6;
    return { low, high, width, material: edge.mode === "escalator" ? escalator : steps };
  });
  const point = (p: { x: number; y: number; z: number | null }) => new THREE.Vector3(...ctx.enuToRenderer({ ...p, z: p.z! }));
  const cuts: PortalCutResources = { geometries: [], materials: [], portalMeshes: new Map(), originals: new Map(), clippedMeshes: [], instances: [] };
  const cutBox = (min: Vector3, max: Vector3) => ({
    key: {}, bounds: new THREE.Box3(min, max), clip: null, accepts: () => true,
    planes: [
      (p: Vector3) => p.x - min.x, (p: Vector3) => max.x - p.x,
      (p: Vector3) => p.y - min.y, (p: Vector3) => max.y - p.y,
      (p: Vector3) => p.z - min.z, (p: Vector3) => max.z - p.z,
    ],
  });
  const barriers = new Set(["access_fences", "portal_beyond", "wall", "barriers", "ceiling", "transport"]);
  type Opening = { floorEdge: [[number, number], [number, number]]; floorZ: number; headZ: number; publicNormal: [number, number] };
  const north = lane.gates.find(gate => gate.id === "jr-north-public") as (RailLane["gates"][number] & { opening?: Opening }) | undefined;
  const fenceRails: Object3D[] = [];
  const railOpenings: ReturnType<typeof cutBox>[] = [];
  const northRuns = new Set<string>();
  // JR loads after the hall finish has copied the ceiling. Those non-pickable
  // panels and lamps must follow the stair cuts, never the gate or walk cuts.
  const ceilingTrim: Object3D[] = [], stairCuts: ReturnType<typeof cutBox>[] = [];
  const targets = [...(scene.colliders ?? [])];
  scene.root.traverse(object => {
    if (barriers.has(object.userData.gteki_role)) targets.push(object);
    if (object.userData.gteki_role === "light_fixtures" || object.name === "astra-ikb-soffit" ||
        object.name === "astra-ikb-orange-wash" ||
        object.name === "astra-ikb-luminaires") ceilingTrim.push(object);
    if (object.userData.gteki_role === "kit_fence_rail") fenceRails.push(object);
  });
  const openings = [];
  for (const edge of edges) {
    if (edge.mode !== "walk" && edge.mode !== "gate") continue;
    if (edge.mode === "gate" && edge.to === "jr-north-paid" && north?.opening) {
      const approach = point(edge.geometry[0]!), threshold = point(edge.geometry[1]!), paid = point(edge.geometry.at(-1)!);
      // The PLATEAU floor/portal edge is ~10 cm public of the opening line. Project onto the
      // actual edge so the 2.6 m wide deck butts up to it, without the usual 12 cm end laps.
      const { floorEdge: [[x0, y0], [x1, y1]], floorZ, headZ } = north.opening;
      const start = point({ x: x0, y: y0, z: floorZ });
      const span = point({ x: x1, y: y1, z: floorZ }).sub(start).normalize();
      const lip = start.clone().addScaledVector(span, paid.clone().sub(start).dot(span));
      beam(lip, paid, 2.6, 0.16, deck, "ground", 0);

      // Only the two temporary boundaries cross this surveyed opening. Cut the hoarding,
      // its desktop rail and collision, and the portal cap, never a broad slab of the station.
      const min = approach.clone().min(threshold).add(new THREE.Vector3(-1.3, -0.01, -1.3));
      const max = approach.clone().max(threshold).add(new THREE.Vector3(1.3, headZ - floorZ, 1.3));
      const mouth = cutBox(min, max);
      const normal = approach.clone().sub(threshold).normalize();
      const side = (v: Vector3) => v.dot(span) - lip.dot(span);
      mouth.planes.push(v => 1.3 + side(v), v => 1.3 - side(v),
        v => v.dot(normal) - threshold.dot(normal), v => approach.dot(normal) - v.dot(normal));
      const boundary = new Set(["access_fences", "access_fences_collider", "portal_beyond"]);
      openings.push({ ...mouth, rejectsMesh: (mesh: Object3D) => !boundary.has(mesh.userData.gteki_role) });
      railOpenings.push(mouth);
      continue;
    }
    // The 1F junction splits two overlapping walks on an existing island deck. No second floor.
    if (edge.from.endsWith("-north-join") || edge.to.endsWith("-north-join")) continue;
    const northWalk = edge.from === "jr-north-paid";
    for (let i = 1; i < edge.geometry.length; i++) {
      const a = point(edge.geometry[i - 1]!), b = point(edge.geometry[i]!);
      // The two north stair approaches share their graded trunk. Draw it only once.
      if (northWalk) {
        const key = [a.x, a.y, a.z, b.x, b.y, b.z].join(",");
        if (northRuns.has(key)) continue;
        northRuns.add(key);
      }
      const axis = b.clone().sub(a).normalize().multiplyScalar(liftHalf + 0.08);
      if (i === 1 && liftStops.has(edge.from)) a.add(axis);
      if (i === edge.geometry.length - 1 && liftStops.has(edge.to)) b.sub(axis);
      if (edge.attributes?.deferredScene !== false) {
        beam(a, b, 2.6, 0.16, deck, "ground");
        // The four straight N-S walks extend beyond the southern island ends.
        if (a.y === height && b.y === height && a.x === b.x && (liftStops.has(edge.from) || liftStops.has(edge.to))) {
          liftWalks.push(new THREE.Box3().setFromPoints([a, b]).expandByVector(new THREE.Vector3(1.3, 0.08, 0.12)));
        }
      }
      if (northWalk || Math.min(a.y, b.y) > 30) continue;
      const min = a.clone().min(b).add(new THREE.Vector3(-1.3, 0.03, -1.3));
      const max = a.clone().max(b).add(new THREE.Vector3(1.3, 2.65, 1.3));
      // Walk and gate links open partitions below the surveyed ceiling.
      openings.push({ ...cutBox(min, max), rejectsMesh: (mesh: Object3D) => mesh.userData.gteki_role === "ceiling" });
      // The freestanding enamel panels are a separate visual batch. Match only the
      // gate apertures, including the panel feet just below the passage floor.
      if (edge.mode === "gate") railOpenings.push(cutBox(min.clone().setY(Math.min(a.y, b.y) - 0.12), max));
    }
  }

  // Enclose the two exposed edges beside Central 2. The oblique floor lip
  // comes from ikebukuro_b1_lit.glb (floor triangle edge, EN metres).
  // These plain returns are preview scenery. Do not bridge the void with
  // another floor or cut the public side of the gate.
  const central = bundle.nodes.find(node => node.id === "jr-central-2-paid")!.position;
  const lip = (x: number) => 77.557 - (x + 7.423) * (83.321 - 77.557) / (20.823 - 7.423);
  const jamb = 1.3, corner = central.y - jamb, floor = central.z!;
  const westTip = -7.423 - (corner - 77.557) * (20.823 - 7.423) / (83.321 - 77.557);
  const lastStair = bundle.nodes.find(node => node.id === "jr-island-7-8-central-2-bottom")!.position;
  for (const side of [-1, 1]) {
    const x = central.x + side * jamb;
    const start = lip(x), end = side < 0 ? westTip : lastStair.x;
    const returnPanel = (s: number, t: number, inset: number, top: number, depth: number, material: MeshBasicMaterial, solid = false) => {
      const outer = x + side * .12, inner = x + side * inset;
      box(Math.min(inner, outer), Math.max(inner, outer), s, t, floor + top, depth, material, solid ? "wall" : "detail");
    };
    returnPanel(start, corner, 0, 2.45, 2.48, canopy, true);
    // Recessed kick plate, a brushed rail and the narrow panel joints.
    returnPanel(start, corner, -.012, .17, .17, steel);
    returnPanel(start, corner, -.015, 1.06, .045, steel);
    for (let n = corner - .9; n > start; n -= .9) returnPanel(n, n + .012, -.006, 2.45, 2.28, steps);
    const a = Math.min(x, end), b = Math.max(x, end);
    box(a, b, corner - .12, corner, floor + 2.45, 2.48, canopy, "wall");
    box(a, b, corner, corner + .012, floor + .17, .17, steel);
    box(a, b, corner, corner + .015, floor + 1.06, .045, steel);
    for (let u = a + .9; u < b - .012; u += .9) box(u, u + .012, corner, corner + .006, floor + 2.45, 2.28, steps);
  }
  // North side of the same 2.6 m paid walk. Without a return here a walker
  // looking towards 5/6 sees under the entire platform deck. Follow the
  // existing beam to the oblique B1 floor edge, leaving both flights open.
  // All finishes are illustrative. No floor infill or changes to the walk.
  const far = central.y + jamb, rim = lastStair.x + .46;
  // The other side meets a different floor edge. The GLB turns at
  // (-27.405, 85.286) towards (-26.884, 86.496), not along lip(x).
  const lipEnd = -27.405 + (far - 85.286) * (.521 / 1.21);
  const cap = floor + 2.45;
  for (const [a, b] of [[lipEnd, central.x - jamb], [central.x + jamb, lastStair.x - jamb]] as const) {
    box(a, b, far, far + .12, cap, 2.48, canopy, "wall");
    box(a, b, far - .016, far, floor + 1.06, .045, steel);
    for (let u = a + .9; u < b - .012; u += .9) box(u, u + .012, far - .006, far, cap, 2.28, steps);
    box(a, b, corner, far, cap + .12, .12, canopy, "wall");
  }
  // The stairs start on the walk's centreline. Stop the headers at the
  // first riser and line the exposed cheeks up to the underside of 1F.
  for (const start of [central, lastStair]) {
    const top = flights.find(f => f.low.x === start.x && f.low.y === start.y && f.low.z === start.z)?.high;
    if (!top) continue;
    const east = start === lastStair;
    box(start.x - jamb, east ? rim : start.x + jamb, corner, central.y, cap + .12, .12, canopy, "wall");
    for (const side of [-1, 1]) {
      const x = start.x + side * jamb, outer = x + side * .12;
      box(Math.min(x, outer), Math.max(x, outer), east && side > 0 ? start.y : far,
        top.y, top.z! - .12, top.z! - floor - .09, canopy, "wall");
    }
  }
  // Leave the walker room to turn on the last centreline. A recessed
  // steel plinth covers the beam end (.12 m overlap), without adding ground.
  box(lastStair.x + .11, rim, corner, central.y, floor + .17, .20, steel);
  box(rim, rim + .12, corner - .12, central.y, cap, 2.48, canopy, "wall");
  box(rim + .12, lastStair.x + jamb + .12, central.y - .12, central.y, cap, 2.48, canopy, "wall");
  box(lastStair.x, rim, corner - .12, corner, cap, 2.48, canopy, "wall");

  // Beyond the surveyed South Gate shell, enclose the paid passage up to its east turn.
  const southHall = bundle.nodes.find(node => node.id === "jr-south-paid-hall")!.position;
  const west = southHall.x - 1.3, east = southHall.x + 1.3;
  const entrance = -28, end = southHall.y + 1.3;
  const ceiling = 30.19, thickness = 0.12;
  const wallHeight = ceiling - southHall.z!;
  box(west - thickness, east + thickness, entrance, end + thickness, ceiling + thickness, thickness, canopy, "wall");
  box(west - thickness, west, entrance, end + thickness, ceiling, wallHeight, canopy, "wall");
  box(east, east + thickness, entrance, southHall.y - 1.3, ceiling, wallHeight, canopy, "wall");
  box(west, east + thickness, end, end + thickness, ceiling, wallHeight, canopy, "wall");

  // Enclose the paid 2F deck from the Metropolitan gate through its four existing stair turns.
  const metropolitan = buildMetropolitanDeck(ctx, {
    paidId: "jr-metropolitan-paid", width: 2.6,
    platformNumber: id => {
      const number = lane.platforms.find(platform => platform.id === id)?.number;
      return number === undefined || number === null ? null : String(number);
    },
  });
  if (metropolitan) {
    for (const fill of metropolitan.fills) box(fill.x0, fill.x1, fill.y0, fill.y1, fill.top, fill.depth, deck, "ground");
    root.add(...metropolitan.meshes);
    colliders.push(...metropolitan.colliders);
  }

  // The surveys give the JR escalators no direction, so their steps climb until a guide rides one down.
  const movingFlights = flights.filter(f => f.material === escalator);
  const moving = movingFlights.length ? buildEscalatorSteps(THREE,
    movingFlights.map(({ low, high }) => ({ from: point(low), to: point(high), free: true })), JR_STEP_WIDTH) : null;
  if (moving) { root.add(moving.mesh); ctx.movingSteps?.add(moving); }
  const treadSupport: BufferGeometry[] = [];
  for (const { low, high, width, material } of flights) {
    const start = point(low), end = point(high);
    const count = Math.ceil((end.y - start.y) / 0.18);
    const dy = (end.y - start.y) / count;
    const dz = (end.z - start.z) / count;
    if (material !== escalator) for (let i = 0; i < count; i++) {
      const tread = start.z + dz * i;
      box(low.x - width / 2, low.x + width / 2, -Math.max(tread, tread + dz), -Math.min(tread, tread + dz),
        start.y + dy * (i + 1), dy + 0.1, material, "ground");
    }
    // Walkers keep a smooth incline underfoot; what shows is the moving steps between two skirt decks.
    if (material === escalator) {
      const length = Math.hypot(end.y - start.y, end.z - start.z), mid = start.clone().lerp(end, 0.5);
      treadSupport.push(boxGeometry.clone().scale(width, 0.1, length).translate(0, -0.05, 0)
        .rotateX(Math.atan2(start.y - end.y, end.z - start.z)).translate(mid.x, mid.y, mid.z));
    }
    if (material === escalator) for (const side of [-1, 1]) {
      const deckWidth = (width - JR_STEP_WIDTH) / 2, x = side * (JR_STEP_WIDTH + deckWidth) / 2;
      beam(start.clone().setX(low.x + x).add(new THREE.Vector3(0, 0.2, 0)), end.clone().setX(low.x + x).add(new THREE.Vector3(0, 0.2, 0)), deckWidth, 0.5, steel, "detail", 0);
    }
    for (const offset of [-width / 2, width / 2]) {
      const side = new THREE.Vector3(offset, 0.9, 0);
      const inset = 1.5 / Math.abs(end.z - start.z);
      beam(start.clone().lerp(end, inset).add(side), end.clone().add(side), 0.08, 0.9, steel, "wall");
    }
    if (start.y < 30) {
      const min = start.clone().min(end).add(new THREE.Vector3(-width / 2, 0.03, -0.16));
      const max = start.clone().max(end).add(new THREE.Vector3(width / 2, 2.65, 0.16));
      const stair = cutBox(min, max);
      stairCuts.push(stair);
      openings.push(stair);
    }
  }
  const sign = (number: string, ja: string, en: string, accent: string) => {
    const canvas = document.createElement("canvas");
    canvas.width = 512;
    canvas.height = 128;
    const ink = canvas.getContext("2d")!;
    ink.fillStyle = "#25332d";
    ink.fillRect(0, 0, 512, 128);
    ink.fillStyle = accent;
    ink.fillRect(0, 0, 108, 128);
    ink.fillStyle = "#172511";
    ink.font = "bold 88px sans-serif";
    ink.fillText(number, 24, 95, 70);
    ink.fillStyle = "#fff";
    ink.font = "bold 42px sans-serif";
    ink.fillText(ja, 127, 59, 365);
    ink.font = "28px sans-serif";
    ink.fillText(en, 127, 102, 365);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const board = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.9, 0.06), new THREE.MeshBasicMaterial({ map: texture }));
    root.add(board);
    return board;
  };
  // North: square to the measured North Passage opening (jr.json `opening`), hung from its head over the threshold node,
  // facing the public side and clear of the walk. No generic decoration signs this gate. Only the opening is measured.
  if (north?.opening && north.position) {
    const { publicNormal: [px, py], headZ } = north.opening;
    const unit = Math.hypot(px, py), nx = px / unit, ny = py / unit, [x, y] = north.position;
    const scale = 2 / 3.6, top = headZ - 0.05, bottom = top - 0.9 * scale;
    const board = sign("JR", "北改札", "North Gate", "#91c934");
    board.name = "jr-north-gate-sign";
    board.scale.set(scale, scale, 1);
    board.rotation.y = Math.atan2(nx, -ny);
    board.position.set(...ctx.enuToRenderer({ x, y, z: (top + bottom) / 2 }));
    // The opening plane and the surveyed ceiling edge are distinct. Return the
    // brackets to the public side (the ceiling starts about 0.10 m into the hall).
    for (const along of [-0.7, 0.7]) {
      add(steel, "detail", boxGeometry.clone().scale(0.04, headZ - top, 0.22).rotateY(board.rotation.y)
        .translate(...ctx.enuToRenderer({ x: x + ny * along + nx * 0.09, y: y - nx * along + ny * 0.09, z: (headZ + top) / 2 })));
    }
  }
  for (const [id, ja, en, facing] of [
    ["jr-metropolitan-public", "メトロポリタン改札", "Metropolitan Gate", -1],
  ] as const) {
    const [x, y, z] = lane.gates.find(gate => gate.id === id)!.position!;
    const threshold = x - 3 * facing;
    const board = sign("JR", ja, en, "#91c934");
    board.rotation.y = facing * Math.PI / 2;
    board.position.set(...ctx.enuToRenderer({ x: threshold, y, z: z + 2.45 }));
    for (const side of [y - 1.6, y + 1.6]) {
      box(threshold - 0.18, threshold + 0.18, side - 0.16, side + 0.16, z + 2.1, 2.1, steel, "wall");
    }
  }
  const roof = height + 3.65;
  const labels = (lane as RailLane & { serviceNames: Record<string, RailLane["line"] & { stationCode?: string }> }).serviceNames;
  const accent: Record<string, string> = { JA: "#69c4ab", JS: "#f39b73", JY: "#91c934" };
  const streetBounds = new THREE.Box3();
  let detail: ReturnType<typeof buildPlatform> | undefined;
  const names = bundle.station.identity?.names ?? [];
  const stationJa = names.find(name => name.lang === "ja")?.text ?? "池袋";
  const stationEn = names.find(name => name.lang === "en")?.text ?? "Ikebukuro";
  /** Platform board plans: one atlas row per platform face, and every hang shares one merged, textured draw. */
  const faces = new Map<string, BoardFace & { row: number; px: number }>();
  const hangs: { face: string; x0: number; x1: number; y: number; z0: number; trackWest: boolean; rods: [number, number][] }[] = [];
  const up = new THREE.Vector3(...ctx.enuToRenderer({ x: 0, y: 0, z: 1 }))
    .sub(new THREE.Vector3(...ctx.enuToRenderer({ x: 0, y: 0, z: 0 }))).normalize();
  const riderIslands: RiderIsland[] = [];
  const trainFaces: JrFace[] = [];
  for (let i = 0; i < lane.platforms.length; i += 2) {
    const [west, east] = [lane.platforms[i]!, lane.platforms[i + 1]!];
    const [[westFace, south], [, north]] = west.centerline!;
    const [[eastFace]] = east.centerline!;
    const center = (westFace + eastFace) / 2;
    const left = center - west.width_m!, right = center + east.width_m!;
    const wells = flights.filter(({ low, high }) => low.x > left && low.x < right && low.z! < height && high.z === height
      && Math.max(low.y, high.y) > south && Math.min(low.y, high.y) < north);
    const spans = wells.map(({ low, high, width }) => {
      const x0 = low.x - width / 2, x1 = low.x + width / 2;
      if (low.y > south && low.y < north) {
        box(x0, x1, low.y - 0.05, low.y + 0.05, height + 0.95, 0.95, steel, "wall");
      }
      return { x0, x1, y0: Math.max(south, Math.min(low.y, high.y)), y1: Math.min(north, Math.max(low.y, high.y)) };
    });
    const columns = [...new Set([left, right, ...spans.flatMap(span => [span.x0, span.x1])])].sort((a, b) => a - b);
    for (let j = 1; j < columns.length; j++) {
      const x0 = columns[j - 1]!, x1 = columns[j]!;
      let y = south;
      for (const span of spans.filter(s => s.x0 < x1 && s.x1 > x0).sort((a, b) => a.y0 - b.y0)) {
        if (span.y0 > y) box(x0, x1, y, span.y0, height, 0.28, deck, "ground");
        y = Math.max(y, span.y1);
      }
      if (y < north) box(x0, x1, y, north, height, 0.28, deck, "ground");
    }

    for (const [edge, direction] of [[left, -1], [right, 1]] as const) {
      const beside = (a: number, b: number, z: number, depth: number, material: MeshBasicMaterial, end = north) =>
        box(Math.min(edge + a * direction, edge + b * direction), Math.max(edge + a * direction, edge + b * direction),
          south, end, z, depth, material);
      beside(-0.55, -0.25, height + 0.012, 0.02, yellow);
      beside(0, 3.2, height - 0.88, 0.3, ballast);
      beside(0.68, 0.78, height - 0.62, 0.16, steel);
      beside(2.115, 2.215, height - 0.62, 0.16, steel);
      for (let y = south + 0.5; y < north; y += 1.2) {
        const a = edge + 0.35 * direction, b = edge + 2.48 * direction;
        box(Math.min(a, b), Math.max(a, b), y, y + 0.24, height - 0.76, 0.1, steps);
      }
    }
    const yamanote = ctx.previewNext && east.number === 6;
    const columnYs = [47, 58, 82, 90];
    const middle = (south + north) / 2;
    // The kit island runs its own Yamanote train. Track centres are midway between the rails laid above.
    if (!yamanote) {
      for (const [platform, trackX] of [[west, left - 1.4475], [east, right + 1.4475]] as const) {
        trainFaces.push({
          number: platform.number, service: platform.services[0] ?? "", trackX, south, north,
          arrivalY: bundle.nodes.find(node => node.id === platform.id)?.position.y ?? middle,
        });
      }
    }
    if (yamanote) {
      detail = buildPlatform({station: "ikebukuro", number: 6, width: right - left, length: north - south}, true, false,
        { x: 1.4, zs: columnYs.map(y => middle - y) });
      detail.root.position.set(...ctx.enuToRenderer({x: center, y: middle, z: height}));
      root.add(detail.root);
    } else {
      box(left + 0.65, right - 0.65, south + 1, north - 1, roof, 0.24, canopy);
    }
    for (const y of columnYs) {
      box(center + 1.28, center + 1.52, y - 0.12, y + 0.12, roof, roof - height, canopy, "wall");
    }
    const y0 = south + 1, y1 = north - 1, under = roof - 0.24, columnX = center + 1.4;
    riderIslands.push({
      id: `${west.number ?? west.id}-${east.number ?? east.id}`, left, right, south, north, floor: height, columnX, columnYs,
      wells: wells.map(({ low, high, width }) => ({ x: low.x, width, low: low.y, high: high.y })), kit: yamanote === true,
    });
    const bays = columnYs.filter(y => y > y0 && y < y1);
    // Deep frames on the existing columns; each bay (and each end) splits into shallow rafters near 4 m apart.
    const stations = [y0, ...bays, y1];
    const rafters: number[] = [];
    for (let k = 1; k < stations.length; k++) {
      const a = stations[k - 1]!, b = stations[k]!, n = Math.max(1, Math.round((b - a) / 4));
      for (let s = 1; s < n; s++) rafters.push(a + (b - a) * s / n);
    }

    // Platform boards hang across the rafters, inside each numbered face's own half and under the roof slab, so they never
    // reach over the track. They skip stair wells, lifts, columns and, on the Yamanote kit island, the kit's own boards.
    // Kit z values come from stations/shared/yamanote/platform.ts and graphics.ts (exit boards, departures, exit sign).
    const kitBoards = yamanote ? [-19, 0, 16, -20.26, -1.26, 14.74, 11.2].map(z => middle - z) : [];
    const hung = [...new Set(BOARD.cadence.map(offset => rafters.length
      ? rafters.reduce((best, y) => Math.abs(y - middle - offset) < Math.abs(best - middle - offset) ? y : best)
      : middle + offset))];
    // Only meshes: the kit's train glows are sprites, which cannot be raycast without a camera.
    const kitRoof: Object3D[] = [];
    if (yamanote && detail) {
      detail.root.updateMatrixWorld(true);
      detail.root.traverse(object => { if ((object as import("three").Mesh).isMesh) kitRoof.push(object); });
    }
    for (const platform of yamanote ? [west] : [west, east]) {
      const service = platform.services[0], name = service ? labels[service] : undefined;
      if (platform.number === null || !service || !name || !platform.centerline) continue;
      const trackWest = platform === west;
      const face = platform.centerline[0][0];
      const [lo, hi] = trackWest ? [left + 0.8, center - 0.15] : [center + 0.15, right - 0.8];
      const width = Math.min(BOARD.wide, hi - lo - 0.15);
      if (width < 1.5) continue;
      // Centre on the face's own boarding line, pulled inside the roofed half where that would overhang.
      const mid = Math.min(hi - width / 2, Math.max(lo + width / 2, face));
      const x0 = mid - width / 2, x1 = mid + width / 2, z0 = height + BOARD.bottom, top = z0 + BOARD.tall + 0.05;
      if (!faces.has(platform.id)) {
        faces.set(platform.id, {
          number: String(platform.number), ja: name.ja, en: name.en, code: name.stationCode ?? "",
          accent: accent[service] ?? "#c2c5c2", stationJa, stationEn, row: faces.size, px: Math.round(width * BOARD.ppm),
        });
      }
      for (const y of hung) {
        const blocked = spans.some(s => x0 < s.x1 && x1 > s.x0 && y + 0.4 > s.y0 && y - 0.4 < s.y1)
          || columnYs.some(c => Math.abs(c - y) < 0.5 && x0 < columnX + 0.3 && x1 > columnX - 0.3)
          || liftEdges.some(edge => edge.geometry.some(p => Math.abs(p.x - mid) < width / 2 + liftHalf && Math.abs(p.y - y) < liftHalf + 0.4))
          || kitBoards.some(k => Math.abs(k - y) < 2.5);
        if (blocked) continue;
        // Two rods per board, kept off the dress spine over the column line, up to the rafter soffit or the kit roof.
        const rods = [x0 + 0.3, x1 - 0.3].map(x => Math.abs(x - columnX) < 0.3 ? columnX + Math.sign(mid - columnX || 1) * 0.3 : x)
          .map((x): [number, number] => {
            if (!kitRoof.length) return [x, under - 0.18];
            const from = new THREE.Vector3(...ctx.enuToRenderer({ x, y, z: top }));
            const hit = new THREE.Raycaster(from, up, 0, 3).intersectObjects(kitRoof, false)[0];
            return [x, hit ? top + hit.distance : height + 3.8];
          });
        hangs.push({ face: platform.id, x0, x1, y, z0, trackWest, rods });
      }
    }

    if (!yamanote) {
      // Restrained commuter-rail dress for the bare island. Roof members and lamps keep a 3 m clear datum; at rider
      // height only the column jackets stand, and edge trim lies within 2 cm of the deck. Wells stay untouched.
      const x0 = left + 0.65, x1 = right - 0.65;
      slab(columnX - 0.13, columnX + 0.13, y0, y1, under - 0.34, under, INK.steel);
      slab(columnX - 0.15, columnX + 0.15, y0, y1, under - 0.36, under - 0.34, INK.graphite);
      for (const y of bays) {
        const h0 = Math.max(x0, columnX - 1.6), h1 = Math.min(x1, columnX + 1.6);
        slab(x0, x1, y - 0.11, y + 0.11, under - 0.18, under, INK.steel);
        slab(x0, x1, y - 0.13, y + 0.13, under - 0.2, under - 0.18, INK.graphite);
        slab(h0, h1, y - 0.11, y + 0.11, under - 0.34, under - 0.18, INK.steel);
        slab(h0, h1, y - 0.13, y + 0.13, under - 0.36, under - 0.34, INK.graphite);
      }
      for (const y of rafters) {
        slab(x0, x1, y - 0.06, y + 0.06, under - 0.16, under, INK.frame);
        slab(x0, x1, y - 0.075, y + 0.075, under - 0.18, under - 0.16, INK.steel);
      }
      const purlins = Math.max(2, Math.round((x1 - x0) / 1.5));
      for (let k = 1; k < purlins; k++) {
        const x = x0 + (x1 - x0) * k / purlins;
        if (Math.abs(x - columnX) > 0.4) slab(x - 0.04, x + 0.04, y0, y1, under - 0.08, under, INK.purlin);
      }
      // Fascia tray: a dark band wraps the slab edge, with a pale drip line along its foot.
      for (const [a, b] of [[x0 - 0.06, x0], [x1, x1 + 0.06]] as const) {
        slab(a, b, y0 - 0.06, y1 + 0.06, under - 0.2, roof + 0.04, INK.graphite);
        slab(a - 0.02, b + 0.02, y0 - 0.08, y1 + 0.08, under - 0.23, under - 0.2, INK.drip);
      }
      for (const [a, b] of [[y0 - 0.06, y0], [y1, y1 + 0.06]] as const) {
        slab(x0, x1, a, b, under - 0.2, roof + 0.04, INK.graphite);
        slab(x0, x1, a - 0.02, b + 0.02, under - 0.23, under - 0.2, INK.drip);
      }

      // Suspended twin-tube fluorescent runs, one centred in each rafter bay over both boarding zones.
      const run = 2.44, lamp = height + 3.2;
      const fixture = (x: number, mid: number) => {
        const a = mid - run / 2, b = mid + run / 2;
        slab(x - 0.1, x + 0.1, a, b, lamp - 0.09, lamp, INK.housing);
        for (const y of [a + 0.3, b - 0.3]) slab(x - 0.01, x + 0.01, y - 0.01, y + 0.01, lamp, under, INK.socket);
        for (const start of [a + 0.04, mid + 0.04]) {
          slab(x - 0.07, x + 0.07, start, start + 1.14, lamp - 0.13, lamp - 0.09, INK.diffuser, true);
        }
        for (const [s0, s1] of [[a, a + 0.04], [mid - 0.04, mid + 0.04], [b - 0.04, b]] as const) {
          slab(x - 0.075, x + 0.075, s0, s1, lamp - 0.135, lamp - 0.085, INK.socket);
        }
      };
      const inset = Math.min(2, (right - left) / 5);
      const marks = [...stations, ...rafters].sort((a, b) => a - b);
      for (let k = 1; k < marks.length; k++) {
        const mid = (marks[k - 1]! + marks[k]!) / 2;
        if (marks[k]! - marks[k - 1]! < run + 0.6 || hung.some(y => Math.abs(mid - y) < run / 2 + 0.15)) continue;
        for (const x of [left + inset, right - inset]) fixture(x, mid);
      }

      // Column foot plates, kick and stainless jacket to a 1.8 m datum, and a capital under the girder.
      for (const y of bays) {
        if (spans.some(s => columnX + 0.3 > s.x0 && columnX - 0.3 < s.x1 && y + 0.3 > s.y0 && y - 0.3 < s.y1)) continue;
        slab(columnX - 0.25, columnX + 0.25, y - 0.25, y + 0.25, height, height + 0.02, INK.steel);
        slab(columnX - 0.16, columnX + 0.16, y - 0.16, y + 0.16, height, height + 0.15, INK.graphite);
        slab(columnX - 0.15, columnX + 0.15, y - 0.15, y + 0.15, height + 0.15, height + 1.8, INK.jacket);
        slab(columnX - 0.16, columnX + 0.16, y - 0.16, y + 0.16, height + 1.8, height + 1.83, INK.graphite);
        slab(columnX - 0.2, columnX + 0.2, y - 0.2, y + 0.2, under - 0.5, under - 0.36, INK.steel);
      }

      // Edge: pale coping lip, inner guide line and 0.3 m tile joints on the yellow band, dark recess under the lip.
      const clear = (a: number, b: number) => {
        let open: [number, number][] = [[south, north]];
        for (const s of spans) {
          if (s.x0 >= b || s.x1 <= a) continue;
          open = open.flatMap(([p, q]) => ([[p, Math.min(q, s.y0)], [Math.max(p, s.y1), q]] as [number, number][])
            .filter(([u, v]) => v - u > 0.05));
        }
        return open;
      };
      for (const [edge, direction] of [[left, -1], [right, 1]] as const) {
        const band = (a: number, b: number) => {
          const lo = Math.min(edge + a * direction, edge + b * direction), hi = Math.max(edge + a * direction, edge + b * direction);
          return { lo, hi, open: clear(lo, hi) };
        };
        for (const [a, b, z0, z1, hex] of [
          [-0.25, 0.03, height - 0.08, height + 0.008, INK.coping],
          [-0.585, -0.55, height, height + 0.018, INK.yellow],
          [-0.42, -0.32, height - 0.88, height - 0.28, INK.recess],
        ] as const) {
          const { lo, hi, open } = band(a, b);
          for (const [p, q] of open) slab(lo, hi, p, q, z0, z1, hex);
        }
        const { lo, hi, open } = band(-0.55, -0.25);
        for (const [p, q] of open) {
          for (let y = south + Math.ceil((p - south) / 0.3 + 1e-6) * 0.3; y < q - 0.01; y += 0.3) {
            slab(lo, hi, y - 0.006, y + 0.006, height + 0.008, height + 0.016, INK.joint);
          }
        }
      }
    }
    streetBounds.expandByPoint(new THREE.Vector3(left - 3.2, height - 1.3, -north));
    streetBounds.expandByPoint(new THREE.Vector3(right + 3.2, roof + 0.2, -south));
  }

  // One atlas holds both mirrored layouts per platform and a row of flat swatches for frames, end caps and rods. Every
  // board instance adds only vertices to a single merged draw.
  if (hangs.length) {
    const pad = 4, swatch = 24, rows = faces.size;
    const regionW = Math.max(...[...faces.values()].map(face => face.px));
    const fills = [BOARD_INK.face, BOARD_INK.seam, "#8e9391", ...new Set([...faces.values()].map(face => face.accent))];
    const width = Math.max(pad + 2 * (regionW + pad), pad + fills.length * (swatch + pad));
    const tall = pad + rows * (BOARD.px + pad) + swatch + pad;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = tall;
    const ink = canvas.getContext("2d")!;
    ink.fillStyle = BOARD_INK.face;
    ink.fillRect(0, 0, width, tall);
    for (const face of faces.values()) {
      for (const mirror of [false, true]) {
        paintBoard(ink, pad + (mirror ? regionW + pad : 0), pad + face.row * (BOARD.px + pad), face.px, face, mirror);
      }
    }
    const swatchY = pad + rows * (BOARD.px + pad);
    const flat = new Map(fills.map((fill, k) => {
      ink.fillStyle = fill;
      ink.fillRect(pad + k * (swatch + pad), swatchY, swatch, swatch);
      return [fill, [(pad + k * (swatch + pad) + swatch / 2) / width, 1 - (swatchY + swatch / 2) / tall] as [number, number]];
    }));
    /** UV corners (bottom-left, bottom-right, top-right, top-left) of a face's layout; the track is on the left unless mirrored. */
    const region = (face: BoardFace & { row: number; px: number }, mirror: boolean): [number, number][] => {
      const x = pad + (mirror ? regionW + pad : 0), y = pad + face.row * (BOARD.px + pad);
      const u0 = (x + 0.5) / width, u1 = (x + face.px - 0.5) / width;
      const v1 = 1 - (y + 0.5) / tall, v0 = 1 - (y + BOARD.px - 0.5) / tall;
      return [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
    };
    const sheet = { position: [] as number[], uv: [] as number[], index: [] as number[] };
    const quad = (corners: { x: number; y: number; z: number }[], uv: [number, number][]) => {
      const base = sheet.position.length / 3;
      corners.forEach((corner, k) => {
        sheet.position.push(...ctx.enuToRenderer(corner));
        sheet.uv.push(...uv[k]!);
      });
      sheet.index.push(base, base + 1, base + 2, base, base + 2, base + 3);
    };
    /** A box in flat swatches. `ends` paints the west and east end faces. `open` leaves the ±y faces to the caller. */
    const solid = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, fill: string,
      ends: [string, string] = [fill, fill], open = false) => {
      FACES.forEach(([a, b, c, d], k) => {
        if (open && (k === 2 || k === 3)) return;
        const uv = flat.get(k === 0 ? ends[0] : k === 1 ? ends[1] : k === 4 ? BOARD_INK.seam : fill)!;
        quad([a, b, c, d].map(corner => ({ x: corner & 1 ? x1 : x0, y: corner & 2 ? y1 : y0, z: corner & 4 ? z1 : z0 })),
          [uv, uv, uv, uv]);
      });
    };
    for (const { face: id, x0, x1, y, z0, trackWest, rods } of hangs) {
      const face = faces.get(id)!;
      const z1 = z0 + BOARD.tall, s = y - BOARD.depth / 2, n = y + BOARD.depth / 2;
      solid(x0, x1, s, n, z0, z1, BOARD_INK.face, trackWest ? [face.accent, BOARD_INK.face] : [BOARD_INK.face, face.accent], true);
      // Read looking north, the south face has west on the viewer's left; read looking south, the north face has east.
      quad([{ x: x0, y: s, z: z0 }, { x: x1, y: s, z: z0 }, { x: x1, y: s, z: z1 }, { x: x0, y: s, z: z1 }], region(face, !trackWest));
      quad([{ x: x1, y: n, z: z0 }, { x: x0, y: n, z: z0 }, { x: x0, y: n, z: z1 }, { x: x1, y: n, z: z1 }], region(face, trackWest));
      solid(x0 - 0.02, x1 + 0.02, y - 0.06, y + 0.06, z1, z1 + 0.05, "#8e9391");
      for (const [x, top] of rods) {
        solid(x - 0.016, x + 0.016, y - 0.016, y + 0.016, z1 + 0.05, top - 0.04, "#8e9391");
        solid(x - 0.05, x + 0.05, y - 0.05, y + 0.05, top - 0.04, top, BOARD_INK.face);
      }
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(sheet.position, 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(sheet.uv, 2));
    geometry.setIndex(sheet.index);
    geometry.computeBoundingSphere();
    const boards = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ map: texture }));
    boards.name = "jr-platform-boards";
    boards.userData.boards = hangs.map(({ face, x0, x1, y, z0, trackWest }) =>
      ({ platform: face, number: faces.get(face)!.number, x0, x1, y, bottom: z0, top: z0 + BOARD.tall, trackWest }));
    root.add(boards);
  }
  openings.push(cutBox(
    new THREE.Vector3(streetBounds.min.x, height - 0.03, streetBounds.min.z),
    new THREE.Vector3(streetBounds.max.x, streetBounds.max.y, streetBounds.max.z),
  ));
  // Each kit part has a single material and hundreds of static placements.
  // Bake only the placements touching a gate into the owner's local frame.
  // This keeps the remaining panel ends at one draw per part, even at North.
  const panels: Object3D[] = [];
  for (const rail of fenceRails) {
    if (!(rail instanceof THREE.InstancedMesh)) { panels.push(rail); continue; }
    rail.updateWorldMatrix(true, false);
    const geometry = rail.geometry as BufferGeometry;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    const local = new THREE.Matrix4(), world = new THREE.Matrix4(), bounds = new THREE.Box3();
    const parts: BufferGeometry[] = [];
    const placements = [];
    for (let i = 0; i < rail.count; i++) {
      rail.getMatrixAt(i, local);
      bounds.copy(geometry.boundingBox!).applyMatrix4(world.multiplyMatrices(rail.matrixWorld, local));
      if (!railOpenings.some(region => region.bounds.intersectsBox(bounds))) continue;
      parts.push(geometry.clone().applyMatrix4(local));
      placements.push({ owner: rail, index: i, matrix: local.clone() });
    }
    if (!parts.length) continue;
    const batch = mergeGeometries(parts)!;
    for (const part of parts) part.dispose();
    cuts.geometries.push(batch);
    const copy = new THREE.Mesh(batch, rail.material);
    copy.name = rail.name;
    copy.userData = { ...rail.userData, portalInstanceCopy: true };
    copy.castShadow = rail.castShadow;
    copy.receiveShadow = rail.receiveShadow;
    copy.layers.mask = rail.layers.mask;
    rail.add(copy);
    panels.push(copy);
    const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
    for (const placement of placements) {
      cuts.instances.push({ ...placement, copy });
      rail.setMatrixAt(placement.index, hidden);
    }
    rail.instanceMatrix.needsUpdate = true;
    rail.boundingBox = rail.boundingSphere = null;
  }
  if (panels.length) cutRegions(panels, railOpenings, cuts);
  cutRegions(targets, openings, cuts);
  prepareRayTrees([...cuts.originals.keys()]);
  if (ceilingTrim.length) cutRegions(ceilingTrim, stairCuts, cuts);

  root.userData.cutStreetContext = (context: Object3D, blockers: Object3D[]) => {
    const southernAccess = cutBox(new THREE.Vector3(-107, 30.8, -35), new THREE.Vector3(10, 39.8, 9));
    cutRegions([context, ...blockers], [cutBox(streetBounds.min, streetBounds.max), southernAccess], cuts);
    prepareRayTrees(blockers);
  };

  const liftSign = sign("EV", "エレベーター", "Lift", "#e5b33c");
  root.remove(liftSign);
  const liftBoards = new THREE.InstancedMesh(liftSign.geometry, liftSign.material, liftEdges.length * 2);
  root.add(liftBoards);
  const cars = liftEdges.map((edge, i) => {
    const [low, high] = [point(edge.geometry[0]!), point(edge.geometry.at(-1)!)];
    const half = liftHalf;
    const car = new THREE.Mesh(new THREE.BoxGeometry(2 * half, 0.16, 2 * half).translate(0, -0.08, 0), canopy);
    car.position.copy(low);
    root.add(car);
    walkable.push(car);
    for (const x of [low.x - half, low.x + half]) {
      box(x - 0.06, x + 0.06, -low.z - half, -low.z + half, high.y + 2.4, high.y + 2.4 - low.y, steel, "wall");
    }
    box(low.x - half, low.x + half, -low.z + half, -low.z + half + 0.08, low.y + 2.6, 2.6, steel, "wall");
    box(low.x - half, low.x + half, -low.z - half - 0.08, -low.z - half, high.y + 2.6, 2.6, steel, "wall");
    for (const [stop, floor] of [low, high].entries()) {
      const signMatrix = new THREE.Matrix4().makeScale(0.65, 0.65, 0.65)
        .setPosition(floor.x, floor.y + 2.2, floor.z + (stop === 0 ? half : -half));
      liftBoards.setMatrixAt(i * 2 + stop, signMatrix);
    }
    return { car, low, high, target: low.y, riding: false, boarded: false, dwell: 0 };
  });
  if (treadSupport.length) {
    const support = new THREE.Mesh(mergeGeometries(treadSupport)!, new THREE.MeshBasicMaterial());
    support.name = "jr-escalator-support";
    support.visible = false;
    root.add(support);
    walkable.push(support);
    for (const geometry of treadSupport) geometry.dispose();
  }
  for (const [material, groups] of batches) for (const [role, geometries] of groups) {
    const mesh = new THREE.Mesh(mergeGeometries(geometries)!, material);
    root.add(mesh);
    if (role === "ground") walkable.push(mesh);
    if (role === "wall") colliders.push(mesh);
    for (const geometry of geometries) geometry.dispose();
  }
  if (dress.index.length) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(dress.position, 3));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(dress.color, 3));
    geometry.setIndex(dress.index);
    geometry.computeBoundingSphere();
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ vertexColors: true }));
    mesh.name = "jr-island-dress";
    root.add(mesh);
  }
  boxGeometry.dispose();

  // Waiting and pacing riders on the islands (jr-passengers.ts): visual only, never walkable or solid.
  const riders = buildJrPassengers(ctx, scene, planJrPassengers(riderIslands,
    riderGuards(edges, bundle.nodes, scene.spawnPoints ?? [], height, "jr-1f")));
  root.add(riders.group);
  // Standing trains (jr-trains.ts): one static draw, never walkable or solid.
  const trains = buildJrTrains(ctx, planJrTrains(trainFaces), height);
  root.add(trains.group);

  const jrFloors = new Set(lane.levels.map(level => level.id));
  return {
    root, walkable, colliders,
    labelFloorsAt(position: Vector3) {
      // The platforms and unrelated street exits share the same height band.
      const x = position.x, y = -position.z;
      // Keep the same labels through the upper treads and lift approach.
      // Limit a flight to its actual rise, rather than the air above its well.
      for (const { low, high, width } of flights) {
        if (Math.abs(x - low.x) > width / 2 || high.y === low.y) continue;
        const t = (y - low.y) / (high.y - low.y);
        if (t < 0 || t > 1) continue;
        const rise = position.y - THREE.MathUtils.lerp(low.z!, high.z!, t);
        if (rise >= -0.08 && rise <= 0.18 + 0.08) return jrFloors;
      }
      for (const { high, low } of cars) {
        if (Math.abs(x - high.x) <= liftHalf && Math.abs(position.z - high.z) <= liftHalf &&
            position.y >= low.y - 0.08 && position.y <= high.y + 0.08) return jrFloors;
      }
      if (Math.abs(position.y - height) > 0.08) return null;
      for (const walk of liftWalks) if (walk.containsPoint(position)) return jrFloors;
      for (const island of riderIslands) {
        if (x < island.left || x > island.right || y < island.south || y > island.north) continue;
        const inWell = island.wells.some(w => Math.abs(x - w.x) < w.width / 2 &&
          y > Math.min(w.low, w.high) && y < Math.max(w.low, w.high));
        if (!inWell) return jrFloors;
      }
      return null;
    },
    update(dt: number, elapsed: number, camera?: Camera) {
      detail?.update(elapsed);
      moving?.update(elapsed);
      riders.update(dt, elapsed, camera);
    },
    carryWalker(position: Vector3, dt: number, guided = false) {
      riders.follow(position);
      let riding = false;
      for (const lift of cars) {
        const { car, low, high } = lift;
        const dx = Math.abs(position.x - low.x), dz = position.z - low.z;
        if (guided) {
          lift.riding = false;
          if (Math.hypot(dx, dz) < 0.06 && position.y >= low.y && position.y <= high.y) {
            lift.target = car.position.y = position.y;
            car.updateMatrixWorld();
          }
          continue;
        }
        const near = dx < 1.05 && Math.abs(dz) < 2.5;
        const inCar = dx < 0.85 && Math.abs(dz) < 1;
        if (!inCar) {
          lift.riding = false;
          lift.boarded = false;
          lift.dwell = 0;
        }
        if (!lift.riding && near && !lift.boarded) {
          const lowerDoor = dz > 0 && Math.abs(position.y - low.y) < 0.34;
          const upperDoor = dz < 0 && Math.abs(position.y - high.y) < 0.34;
          if (lowerDoor || upperDoor) lift.target = lowerDoor ? low.y : high.y;
          if (inCar && Math.abs(position.y - car.position.y) < 0.12 && Math.hypot(dx, dz) < 0.33) {
            lift.dwell += dt;
            if (lift.dwell >= 0.22) {
              lift.riding = true;
              lift.boarded = true;
              lift.target = car.position.y === low.y ? high.y : low.y;
              position.x = low.x;
              position.z = low.z;
            }
          }
        }
        const remaining = lift.target - car.position.y;
        if (remaining !== 0) {
          car.position.y = Math.abs(remaining) <= 1.6 * dt
            ? lift.target : car.position.y + Math.sign(remaining) * 1.6 * dt;
          car.updateMatrixWorld();
        }
        if (lift.riding) {
          position.y = car.position.y;
          riding = true;
          lift.riding = car.position.y !== lift.target;
        }
      }
      return riding;
    },
    dispose() {
      // First: these detach the riders' and trains' groups, which are not meshes, before the loop below disposes direct children.
      riders.dispose();
      if (moving) { ctx.movingSteps?.delete(moving); root.remove(moving.mesh); moving.dispose(); }
      trains.dispose();
      detail?.dispose();
      disposePortalCuts(cuts);
      root.removeFromParent();
      liftBoards.dispose();
      const materials = new Set<MeshBasicMaterial>();
      for (const object of root.children) {
        const mesh = object as import("three").Mesh<BufferGeometry, MeshBasicMaterial>;
        mesh.geometry.dispose();
        materials.add(mesh.material);
      }
      for (const material of materials) {
        material.map?.dispose();
        material.dispose();
      }
    },
  };
}
