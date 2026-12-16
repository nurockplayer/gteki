import { buildPlatform } from "../../../shared/yamanote/platform.ts";
import type { SceneContext, StationScene } from "@gteki/scene-api";
import type { RailLane } from "@gteki/scene-api/rail-registry";
import type { BufferGeometry, MeshBasicMaterial, Object3D, Vector3 } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { cutRegions, disposePortalCuts, type PortalCutResources } from "../../../../apps/web/src/explorer/portalCut.ts";
import { prepareRayTrees } from "../../../../apps/web/src/explorer/meshBvh.ts";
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
  const beam = (a: Vector3, b: Vector3, width: number, depth: number, material: MeshBasicMaterial, role: "ground" | "wall") => {
    const delta = b.clone().sub(a);
    const length = Math.hypot(delta.x, delta.z);
    const geometry = boxGeometry.clone().scale(Math.hypot(length, delta.y) + 0.24, depth, width);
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
  const edges =bundle.edges.filter(edge => edge.id.startsWith("rail:jr:"));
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
  const targets = [...(scene.colliders ?? [])];
  scene.root.traverse(object => {
    if (barriers.has(object.userData.gteki_role)) targets.push(object);
  });
  const openings = [];
  for (const edge of edges) {
    if (edge.mode !== "walk" && edge.mode !== "gate") continue;
    for (let i = 1; i < edge.geometry.length; i++) {
      const a = point(edge.geometry[i - 1]!), b = point(edge.geometry[i]!);
      const axis = b.clone().sub(a).normalize().multiplyScalar(liftHalf + 0.08);
      if (i === 1 && liftStops.has(edge.from)) a.add(axis);
      if (i === edge.geometry.length - 1 && liftStops.has(edge.to)) b.sub(axis);
      if (edge.attributes?.deferredScene !== false) beam(a, b, 2.6, 0.16, deck, "ground");
      if (Math.min(a.y, b.y) > 30) continue;
      const min = a.clone().min(b).add(new THREE.Vector3(-1.3, 0.03, -1.3));
      const max = a.clone().max(b).add(new THREE.Vector3(1.3, 2.65, 1.3));
      // Walk and gate links open partitions below the surveyed ceiling.
      openings.push({ ...cutBox(min, max), rejectsMesh: (mesh: Object3D) => mesh.userData.gteki_role === "ceiling" });
    }
  }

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

  for (const { low, high, width, material } of flights) {
    const start = point(low), end = point(high);
    const count = Math.ceil((end.y - start.y) / 0.18);
    const dy = (end.y - start.y) / count;
    const dz = (end.z - start.z) / count;
    for (let i = 0; i < count; i++) {
      const tread = start.z + dz * i;
      box(low.x - width / 2, low.x + width / 2, -Math.max(tread, tread + dz), -Math.min(tread, tread + dz),
        start.y + dy * (i + 1), dy + 0.1, material, "ground");
    }
    for (const offset of [-width / 2, width / 2]) {
      const side = new THREE.Vector3(offset, 0.9, 0);
      const inset = 1.5 / Math.abs(end.z - start.z);
      beam(start.clone().lerp(end, inset).add(side), end.clone().add(side), 0.08, 0.9, steel, "wall");
    }
    if (start.y < 30) {
      const min = start.clone().min(end).add(new THREE.Vector3(-width / 2, 0.03, -0.16));
      const max = start.clone().max(end).add(new THREE.Vector3(width / 2, 2.65, 0.16));
      openings.push(cutBox(min, max));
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
  for (const [id, ja, en, facing] of [
    ["jr-north-public", "北改札", "North Gate", 1],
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
  const height = bundle.floors.find(floor => floor.id === "jr-1f")!.renderElevationM;
  const roof = height + 3.65;
  const labels = (lane as RailLane & { serviceNames: Record<string, RailLane["line"]> }).serviceNames;
  const accent: Record<string, string> = { JA: "#69c4ab", JS: "#f39b73", JY: "#91c934" };
  const streetBounds = new THREE.Box3();
  let detail: ReturnType<typeof buildPlatform> | undefined;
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
    if (yamanote) {
      const middle = (south + north) / 2;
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
    const boardY = 73.5;
    if (!yamanote) {
      // Restrained commuter-rail dress for the bare island. Roof members and lamps keep a 3 m clear datum; at rider
      // height only the column jackets stand, and edge trim lies within 2 cm of the deck. Wells stay untouched.
      const x0 = left + 0.65, x1 = right - 0.65, y0 = south + 1, y1 = north - 1;
      const under = roof - 0.24, columnX = center + 1.4;
      const bays = columnYs.filter(y => y > y0 && y < y1);
      // Deep frames on the existing columns; each bay (and each end) splits into shallow rafters near 4 m apart.
      const stations = [y0, ...bays, y1];
      const rafters: number[] = [];
      for (let k = 1; k < stations.length; k++) {
        const a = stations[k - 1]!, b = stations[k]!, n = Math.max(1, Math.round((b - a) / 4));
        for (let s = 1; s < n; s++) rafters.push(a + (b - a) * s / n);
      }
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
        if (marks[k]! - marks[k - 1]! < run + 0.6 || Math.abs(mid - boardY) < run / 2 + 0.1) continue;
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
    for (const platform of yamanote ? [west] : [west, east]) {
      const face = platform.centerline![0][0];
      const x = face + Math.sign(face - center);
      const service = platform.services[0]!;
      const name = labels[service]!;
      const y = boardY;
      const board = sign(String(platform.number), `池袋　${name.ja}`, `Ikebukuro · ${name.en}`, accent[service]!);
      board.scale.x = 0.86;
      board.position.set(...ctx.enuToRenderer({ x, y, z: height + 2.1 }));
      box(x - 0.08, x + 0.08, y - 0.08, y + 0.08, roof, roof - height - 2.5, canopy);
    }
    streetBounds.expandByPoint(new THREE.Vector3(left - 3.2, height - 1.3, -north));
    streetBounds.expandByPoint(new THREE.Vector3(right + 3.2, roof + 0.2, -south));
  }
  openings.push(cutBox(
    new THREE.Vector3(streetBounds.min.x, height - 0.03, streetBounds.min.z),
    new THREE.Vector3(streetBounds.max.x, streetBounds.max.y, streetBounds.max.z),
  ));
  cutRegions(targets, openings, cuts);
  prepareRayTrees([...cuts.originals.keys()]);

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

  return {
    root, walkable, colliders,
    update(_dt: number, elapsed: number) { detail?.update(elapsed); },
    carryWalker(position: Vector3, dt: number, guided = false) {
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
