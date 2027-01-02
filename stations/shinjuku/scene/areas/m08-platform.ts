import type { SceneContext } from "@gteki/scene-api";
import type { AreaDrawing, AreaGround } from "@gteki/scene-api/areas";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { Nav } from "../../../../apps/web/src/grand/nav.ts";
import { DOORS, TRACK } from "../../../../pilots/shin-koenji/scene/train.ts";
import { catalogPart } from "../../../shared/catalog-placement.ts";
import { Blocks, type Draw, neutral, Signs, SignSheet, text } from "../../../shared/plateau-city/parts.ts";
import { platformBay } from "../../../shared/plateau-city/platform-finish.ts";
import { addEastHall } from "./m08-platform-east.ts";
import { B1, EAST, ROOF, BENCH, BENCHES, buildPlatform, COLUMNS, DECK, doorMatrices, F, STAIR, VOLUME, Y } from "./m08-platform-plan.ts";
import { navGround } from "./nav-mesh.ts";
import { stableHypot } from "../stable-hypot.ts";

const LINE = "#f62e36", NAVY = "#142040", { PI } = Math;
const C = DECK.ceiling, E = DECK.edge, L = DECK.half * 2;
/** Bottom of the track bed below the deck, and the rail head at Shin-koenji's drop from its own deck at -4. */
const BED = VOLUME.y0 - Y, RAIL = TRACK.railTop + 4;

const files = {
  doors: {
    full: new URL("../../../../assets/library/platform-half/full/glb/gteki_platform_half_gate_l6000.glb", import.meta.url),
    low: new URL("../../../../assets/library/platform-half/mobile/glb/gteki_platform_half_gate_l6000.glb", import.meta.url),
  },
  edge: {
    full: new URL("../../../../assets/library/glb/gteki_platform_edge_l6000_dots.glb", import.meta.url),
    low: new URL("../../../../assets/library/mobile/glb/gteki_platform_edge_l6000_dots.glb", import.meta.url),
  },
  column: {
    full: new URL("../../../../assets/library/glb/gteki_column_round_d600_h3200.glb", import.meta.url),
    low: new URL("../../../../assets/library/mobile/glb/gteki_column_round_d600_h3200.glb", import.meta.url),
  },
  bench: {
    full: new URL("../../../../assets/library/glb/gteki_bench_3seat_slat.glb", import.meta.url),
    low: new URL("../../../../assets/library/mobile/glb/gteki_bench_3seat_slat.glb", import.meta.url),
  },
};

const M08_FLOORS = Object.assign(new Set(["rail:metro-m08:metro-m08-b2", "rail:metro-m08:metro-m08-b1"]), { hideSelected: true as const });

export function platformGround(): AreaGround {
  const nav = buildPlatform(new Nav());
  let z = 0;
  const shutters = addEastHall(nav, () => z);
  const ground = navGround(nav, shutters);
  // Cut the camera sheet over the stairs too. The B1 ceiling continues over the full flight.
  const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const roof = (x0: number, x1: number, z0: number, z1: number, y: number, frame = F) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, z1 - z0), material);
    mesh.rotation.set(-PI / 2, 0, frame.angle);
    const [x, z] = frame.to((x0 + x1) / 2, (z0 + z1) / 2);
    mesh.position.set(x, y, z);
    mesh.updateMatrixWorld(true);
    return mesh;
  };
  return {
    ...ground,
    labelFloorsAt(p) {
      return nav.at(p.x, p.z, p.y) ? M08_FLOORS : null;
    },
    carryWalker(p, dt, guided) {
      z = p.z;
      return ground.carryWalker!(p, dt, guided);
    },
    cameraBlockers: [
      roof(-VOLUME.u, STAIR.mouth, -VOLUME.w, VOLUME.w, Y + C),
      roof(STAIR.mouth, STAIR.back, -VOLUME.w, -STAIR.half, Y + C),
      roof(STAIR.mouth, STAIR.back, STAIR.half, VOLUME.w, Y + C),
      roof(STAIR.back, VOLUME.u, -VOLUME.w, VOLUME.w, Y + C),
      roof(-27, 8, -9.6, 14.4, ROOF, EAST),
    ],
  };
}

type Tint = (material: THREE.Material, a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => THREE.Material | null;
const PA = new THREE.Vector3(), PB = new THREE.Vector3(), PC = new THREE.Vector3();

/** Triangles of a non-indexed geometry at `idx`, keeping every vertex attribute of the source. */
function subset(g: THREE.BufferGeometry, idx: number[]): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry();
  for (const name of Object.keys(g.attributes)) {
    const attr = g.getAttribute(name), size = attr.itemSize, array = new Float32Array(idx.length * size);
    idx.forEach((v, i) => {
      for (let k = 0; k < size; k++) array[i * size + k] = k === 0 ? attr.getX(v) : k === 1 ? attr.getY(v) : k === 2 ? attr.getZ(v) : attr.getW(v);
    });
    out.setAttribute(name, new THREE.BufferAttribute(array, size));
  }
  return out;
}

/** A library part at every placement, one draw for each of its materials; `pick` recolours triangles for this area only. */
async function place(root: THREE.Group, url: URL, at: readonly THREE.Matrix4[], pick?: Tint): Promise<void> {
  const part = await catalogPart(url), byMaterial = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const add = (material: THREE.Material, geometry: THREE.BufferGeometry) =>
    byMaterial.set(material, [...(byMaterial.get(material) ?? []), geometry]);
  part.updateMatrixWorld(true);
  part.traverse(node => {
    if (!(node instanceof THREE.Mesh) || node.name.startsWith("COL_")) return;
    const geometry = node.geometry.clone().applyMatrix4(node.matrixWorld);
    if (!pick) return add(node.material, geometry);
    const g = geometry.index ? geometry.toNonIndexed() : geometry, pos = g.getAttribute("position");
    const lists = new Map<THREE.Material, number[]>();
    for (let i = 0; i < pos.count; i += 3) {
      PA.fromBufferAttribute(pos, i); PB.fromBufferAttribute(pos, i + 1); PC.fromBufferAttribute(pos, i + 2);
      const material = pick(node.material, PA, PB, PC) ?? node.material;
      lists.set(material, [...(lists.get(material) ?? []), i, i + 1, i + 2]);
    }
    for (const [material, idx] of lists) add(material, subset(g, idx));
  });
  for (const [material, geometries] of byMaterial) {
    const mesh = new THREE.InstancedMesh(mergeGeometries(geometries)!, neutral(material), at.length);
    at.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.name = material.name;
    root.add(mesh);
  }
}

/** A repeating canvas picture that covers `w` × `h` metres. */
function tiled(px: number, w: number, h: number, draw: Draw, roughness: number): THREE.MeshStandardMaterial {
  const canvas = document.createElement("canvas");
  canvas.width = px;
  canvas.height = Math.round(px * h / w);
  draw(canvas.getContext("2d")!, canvas.width, canvas.height);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 8;
  return neutral(new THREE.MeshStandardMaterial({ map, roughness }), 0.3);
}
function sheet(w: number, h: number, tileW: number, tileH: number): THREE.PlaneGeometry {
  const geometry = new THREE.PlaneGeometry(w, h), uv = geometry.getAttribute("uv");
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w / tileW, uv.getY(i) * h / tileH);
  return geometry;
}

/** 0.4 m speckled grey tiles with loose steps of dark ones across the deck. */
const paving: Draw = (g, W) => {
  const n = 12, s = W / n;
  const dark = new Set(["1,2", "2,2", "3,3", "4,3", "5,2", "7,3", "8,4", "9,4", "10,3", "4,9", "5,9"]);
  for (let x = 0; x < n; x++) for (let y = 0; y < n; y++) {
    const k = (x * 7 + y * 13) % 5;
    g.fillStyle = dark.has(`${x},${y}`) ? "#4a514c" : `rgb(${176 + k * 3},${176 + k * 3},${170 + k * 3})`;
    g.fillRect(x * s, y * s, s, s);
  }
  for (let i = 0; i < 9000; i++) {
    g.fillStyle = i % 2 ? "rgba(255,255,255,.13)" : "rgba(30,34,32,.13)";
    g.fillRect((i * 0.754877 % 1) * W, (i * 0.569840 % 1) * W, W / 512, W / 512);
  }
  g.fillStyle = "#77786f";
  for (let i = 0; i < n; i++) { g.fillRect(i * s, 0, W / 400, W); g.fillRect(0, i * s, W, W / 400); }
};
/** Track walls: upright ochre enamel panels under a deep red band. Drawn 2.4 m wide, bed to ceiling. */
const panels = (height: number): Draw => (g, W, H) => {
  const m = H / height, y = (above: number) => H - (above - BED) * m;
  g.fillStyle = "#b99a5f"; g.fillRect(0, 0, W, H);
  g.fillStyle = "#c2b795"; g.fillRect(0, 0, W, y(2.05));
  g.fillStyle = "#6d6654"; g.fillRect(0, y(-0.25), W, H);
  g.fillStyle = "#6a1424"; g.fillRect(0, y(2.05), W, 0.28 * m);
  g.fillStyle = "rgba(255,255,255,.12)"; g.fillRect(0, y(2.02), W, 0.04 * m);
  g.fillStyle = "#5c4a2a";
  for (let i = 0; i < 4; i++) g.fillRect(i * W / 4, 0, W / 170, y(-0.25));
};

const roundel = (g: CanvasRenderingContext2D, x: number, y: number, r: number, number = "08") => {
  g.beginPath(); g.arc(x, y, r, 0, PI * 2); g.fillStyle = "#fff"; g.fill();
  g.lineWidth = r * 0.17; g.strokeStyle = LINE; g.beginPath(); g.arc(x, y, r * 0.9, 0, PI * 2); g.stroke();
  text(g, "M", x, y - r * 0.36, r * 0.62, "#111", "center", r * 1.3, 800);
  text(g, number, x, y + r * 0.28, r * 0.78, "#111", "center", r * 1.4, 800);
};
const TRACKS = {
  1: { side: 1, ja: "西新宿・中野坂上・荻窪・方南町方面", en: "for Nishi-shinjuku, Nakano-sakaue, Ogikubo, Honancho", next: ["西新宿", "Nishi-shinjuku", "07"], last: ["新宿三丁目", "Shinjuku-sanchome"] },
  2: { side: -1, ja: "赤坂見附・銀座・大手町・池袋方面", en: "for Akasaka-mitsuke, Ginza, Otemachi, Ikebukuro", next: ["新宿三丁目", "Shinjuku-sanchome", "09"], last: ["西新宿", "Nishi-shinjuku"] },
} as const;
type Track = keyof typeof TRACKS;
const NUMBERS: Track[] = [1, 2];

/** Hanging board over a boarding side. The number stands on the track's side of the board. */
const direction = (n: Track, numberLeft: boolean): Draw => (g, W, H) => {
  g.fillStyle = NAVY; g.fillRect(0, 0, W, H);
  const x = numberLeft ? H * 0.1 : W - H * 0.9;
  g.fillStyle = "#fff"; g.fillRect(x, H * 0.1, H * 0.8, H * 0.8);
  text(g, String(n), x + H * 0.4, H * 0.53, H * 0.74, NAVY, "center", H, 800);
  const r = H * 0.37, at = numberLeft ? H * 1.42 : W - H * 1.42;
  roundel(g, at, H / 2, r);
  const from = numberLeft ? H * 1.95 : H * 0.15;
  text(g, TRACKS[n].ja, from, H * 0.36, H * 0.42, "#fff", "left", W - H * 2.15, 700);
  text(g, TRACKS[n].en, from, H * 0.76, H * 0.23, "#e6ebf5", "left", W - H * 2.15, 600);
};
/** Station name set into three wall panels. The next stop is on the right, where its train goes. */
const stationName = (n: Track): Draw => (g, W, H) => {
  const { next, last } = TRACKS[n];
  g.fillStyle = "#f4f4f0"; g.fillRect(0, 0, W, H);
  g.fillStyle = LINE; g.fillRect(0, 0, W, H * 0.13); g.fillRect(0, H * 0.87, W, H * 0.13);
  text(g, last[0], W * 0.035, H * 0.4, H * 0.18, "#8d8f90", "left", W * 0.22);
  text(g, last[1], W * 0.035, H * 0.58, H * 0.12, "#8d8f90", "left", W * 0.24);
  text(g, "新　宿", W * 0.52, H * 0.4, H * 0.32, "#16181a", "center", W * 0.3, 800);
  text(g, "Shinjuku", W * 0.52, H * 0.68, H * 0.21, "#16181a", "center", W * 0.3);
  text(g, next[0], W * 0.855, H * 0.34, H * 0.18, "#16181a", "right", W * 0.17);
  text(g, next[1], W * 0.855, H * 0.5, H * 0.11, "#16181a", "right", W * 0.19);
  roundel(g, W * 0.8, H * 0.7, H * 0.13, next[2]);
  text(g, "→", W * 0.985, H * 0.42, H * 0.42, "#16181a", "right", W * 0.12, 800);
  g.fillStyle = "#5c4a2a"; for (const x of [1 / 3, 2 / 3]) g.fillRect(W * x, 0, W * 0.004, H);
  roundel(g, W / 3, H / 2, H * 0.27);
};
/** Plate on a column: line colour, number, name. */
const plate: Draw = (g, W, H) => {
  g.fillStyle = "#fbfbf8"; g.fillRect(0, 0, W, H);
  g.fillStyle = LINE; g.fillRect(0, 0, W, H * 0.07); g.fillRect(0, H * 0.93, W, H * 0.07);
  roundel(g, W / 2, H * 0.34, W * 0.34);
  text(g, "新宿", W / 2, H * 0.68, W * 0.32, "#16181a", "center", W * 0.9, 800);
  text(g, "Shinjuku", W / 2, H * 0.84, W * 0.17, "#16181a", "center", W * 0.9);
};
const gate = (ja: string, en: string, arrow = "↑"): Draw => (g, W, H) => {
  g.fillStyle = "#ffd21f"; g.fillRect(0, 0, W, H);
  text(g, arrow, H * 0.5, H * 0.5, H * 0.72, "#15181c", "center", H, 800);
  text(g, ja, H * 1.05, H * 0.38, H * 0.44, "#15181c", "left", W - H * 1.3, 800);
  text(g, en, H * 1.05, H * 0.77, H * 0.25, "#15181c", "left", W - H * 1.3, 600);
};
const notice: Draw = (g, W, H) => {
  g.fillStyle = "#fff"; g.fillRect(0, 0, W, H);
  g.fillStyle = "#e0a100"; g.fillRect(0, 0, W * 0.02, H); g.fillRect(W * 0.98, 0, W * 0.02, H);
  text(g, "この先は準備中　イメージ（未実測）", W / 2, H * 0.36, H * 0.27, "#1b1d20", "center", W * 0.9, 800);
  text(g, "Not open yet. Illustrative, not surveyed", W / 2, H * 0.72, H * 0.19, "#1b1d20", "center", W * 0.9, 600);
};
/** Plain colour fields for the lit frames on the track walls. */
const picture = (a: string, b: string): Draw => (g, W, H) => {
  const fade = g.createLinearGradient(0, 0, W, H);
  fade.addColorStop(0, a); fade.addColorStop(1, b);
  g.fillStyle = fade; g.fillRect(0, 0, W, H);
  g.fillStyle = "rgba(255,255,255,.75)"; g.beginPath(); g.arc(W * 0.64, H * 0.4, H * 0.2, 0, PI * 2); g.fill();
  g.fillRect(W * 0.1, H * 0.74, W * 0.6, H * 0.05); g.fillRect(W * 0.1, H * 0.84, W * 0.4, H * 0.035);
};
const PICTURES = [["#1d4c86", "#6fb4d8"], ["#2f7a5a", "#c9dc8b"], ["#8a3a55", "#f0b79b"]] as const;

/** East flight. The two outside belts are fenced at both ends. */
function eastFlight(b: Blocks, signs: Signs) {
  const box = b.box.bind(b), { mouth, start, back, stairHalf, half } = STAIR;
  const run = back - start, rise = B1 - Y, mid = (start + back) / 2, ceiling = ROOF - Y;
  const pitch = Math.atan2(rise, run), length = run / Math.cos(pitch);
  const tread = run / 27;
  for (let i = 0; i < 27; i++) {
    const u = start + (i + 0.5) * tread, y = (i + 1) * rise / 27;
    box(u, y / 2, 0, tread, y, stairHalf * 2, 0xb9b7af, "stone");
    box(u - tread / 2 + 0.028, y + 0.003, 0, 0.05, 0.008, stairHalf * 2, 0x53524b);
    for (const s of [-1, 1]) {
      box(u, y / 2, s * 1.65, tread, y, 0.84, 0x303234, "metal");
      box(u - tread / 2 + 0.018, y + 0.004, s * 1.65, 0.03, 0.008, 0.8, 0xe2af2b);
    }
  }
  box(back - 0.05, C / 2, 0, 0.1, C, 2 * half, 0xe9e7dd);
  box(mouth, (C + ceiling) / 2, 0, 0.12, ceiling - C, 2 * half, 0xe9e7dd);
  box((mouth + back) / 2, ceiling + 0.04, 0, back - mouth, 0.08, 2 * half, 0xdad9d2);
  for (const s of [-1, 1]) {
    box((mouth + back) / 2, ceiling / 2, s * (half - 0.05), back - mouth, ceiling, 0.1, 0xecebe5);
    box(mid, ceiling - 0.03, s * 1.1, run, 0.05, 0.18, 0xfffffa, "lit");
    for (const w of [stairHalf, 2.06]) {
      box(mid, rise / 2 + 0.42, s * w, length, 0.94, 0.09, 0xbfc6c8, "metal", 0, 0, pitch);
      box(mid, rise / 2 + 0.94, s * w, length, 0.08, 0.11, 0x28292d, "paint", 0, 0, pitch);
      for (const [u, y] of [[start, 0], [back, rise]] as const) {
        box(u, y + 0.5, s * w, 0.18, 0.94, 0.12, 0xbfc6c8, "metal");
        box(u, y + 0.94, s * w, 0.3, 0.08, 0.11, 0x28292d);
      }
    }
    for (const [u, y] of [[mouth + 0.04, 0], [back, rise]] as const) {
      box(u, y + 0.48, s * 1.65, 0.06, 0.96, 0.8, 0x46474a);
      for (const h of [0.24, 0.8]) box(u, y + h, s * 1.65, 0.075, 0.09, 0.8, 0xf8be22);
    }
  }
  box(mid, rise / 2 + 0.9, 0, length, 0.055, 0.055, 0xb4bbbe, "metal", 0, 0, pitch);
  box((mouth + start) / 2, 0.9, 0, start - mouth, 0.055, 0.055, 0xb4bbbe, "metal");
  for (let i = 0; i <= 6; i++) box(i ? start + run * i / 6 : mouth, 0.45 + rise * i / 6, 0, 0.05, 0.9, 0.05, 0xb4bbbe, "metal");
  for (const z of [0.5, 0.6, 0.7]) box(47.2, 0.012, z, 4.8, 0.012, 0.085, 0xf2c400);
  box(49.62, 0.012, 0, 0.42, 0.016, 2.3, 0xf2c400);
  for (let i = 0; i < 22; i++) for (let j = 0; j < 4; j++)
    box(49.47 + j * 0.1, 0.024, -1.05 + i * 0.1, 0.045, 0.012, 0.045, 0xffdc38);
  // Readable from the side walk and from the front door facing across the platform.
  signs.add("east-side", 1.85, 0.42, 49.46, 2.62, -3.25, -PI / 2, 250, gate("東改札", "East Gate", "↗"));
  box(49.52, 2.62, -3.25, 0.1, 0.46, 1.9, 0x25282a);
  signs.add("east-back", 1.04, 0.34, 51, 1.57, -2.21, PI, 360, gate("東改札", "East Gate", "→"));
  signs.add("east-return", 1.85, 0.42, 53, 2.55, -3.25, -PI / 2, 250, gate("東改札", "East Gate", "↶"));
  box(53.06, 2.55, -3.25, 0.1, 0.46, 1.9, 0x25282a);
  signs.add("east-column", 0.56, 0.92, 41.68, 1.55, -2.75, -PI / 2, 320, (g, W, H) => {
    g.fillStyle = "#ffd21f"; g.fillRect(0, 0, W, H);
    for (const [i, t] of ["↗", "東改札", "East Gate", "A6–A9", "B9–B13"].entries())
      text(g, t, W / 2, (i + 0.55) * H / 5, H * (i === 0 ? 0.19 : 0.13), "#15181c", "center", W * 0.92);
  });
}

export async function drawPlatform({ quality, renderer }: SceneContext): Promise<AreaDrawing> {
  const low = quality === "low", kind = low ? "low" : "full";
  const root = new THREE.Group();
  root.name = "m08-platform";
  root.userData.illustrative = true;
  root.position.set(F.x, Y, F.z);
  root.rotation.y = F.angle;
  const b = new Blocks(THREE, "m08"), box = b.box.bind(b);
  const signSheet = new SignSheet(THREE, 2048, renderer?.capabilities.getMaxAnisotropy() ?? 4), signs = new Signs(signSheet, b);

  // Deck.
  const floor = new THREE.Mesh(sheet(L, E * 2, 4.8, 4.8), tiled(low ? 512 : 1024, 4.8, 4.8, paving, 0.42));
  floor.rotation.x = -PI / 2;
  root.add(floor);
  // Both track walls in one draw.
  const height = C + 0.35 - BED;
  const wall = [0, PI].map(turn => sheet(VOLUME.u * 2, height, 2.4, height).translate(0, height / 2 + BED, -VOLUME.w + 0.05).rotateY(turn));
  root.add(new THREE.Mesh(mergeGeometries(wall), tiled(low ? 512 : 1024, 2.4, height, panels(height), 0.4)));

  for (const n of NUMBERS) b.at(0, 0, 0, TRACKS[n].side < 0 ? 0 : PI, () => {
    // Authored as the north side, with the track towards -Z. Track 1 is the same half turned round.
    box(0, BED + 0.02, -6.7, VOLUME.u * 2, 0.04, 3.4, 0x2f2e2c, "stone");
    box(0, BED / 2 - 0.05, -E + 0.08, L, -BED - 0.1, 0.16, 0x3d3c39);
    for (const e of [-1, 1]) box(0, RAIL - 0.07, -E - 1.5 + e * 0.75, VOLUME.u * 2, 0.14, 0.07, 0xa7a29a, "metal");
    // The trough stays dark above the train, behind a pale beam over the doors.
    box(0, C + 0.32, -6.75, VOLUME.u * 2, 0.06, 3.4, 0x34332f);
    box(0, C + 0.02, -E - 0.02, L, 0.42, 0.3, 0xc5c7c7);
    box(0, C + 0.05, -E - 0.35, L, 0.1, 0.3, 0xa9acac);
    for (let i = 0; i < 3; i++) for (const e of [-1, 1]) {
      const u = e * (TRACK.trainHalf + 1 + i * 2);
      box(u, 0.65, -E + 0.15, 1.98, 1.24, 0.17, 0xc3c5c7, "metal");
      box(u, 1.29, -E + 0.15, 2, 0.05, 0.2, 0x9aa0a4, "metal");
      box(u, 0.1, -E + 0.15, 2, 0.2, 0.18, 0x30363b, "metal");
    }
    // The phone palette gives the coping one material, so its warning strip is laid on top.
    if (low) box(0, 0.012, -E + 1.03, L, 0.012, 0.3, 0xf2c400);
    // Waiting lines beside every door and the blue strip that names the stops.
    for (const u of DOORS) for (const e of [-1, 1]) {
      box(u + e * 1.35, 0.004, -E + 2.05, 0.05, 0.006, 1.3, 0x7fa3c4, "stone");
      box(u + e * 2.0, 0.004, -E + 2.05, 0.05, 0.006, 1.3, 0x7fa3c4, "stone");
    }
    for (let u = -57; u <= 57; u += 12) signs.add(`name-${n}`, 2.7, 0.62, u, 1.62, -VOLUME.w + 0.075, 0, 240, stationName(n));
    for (let i = 0; i < 9; i++) {
      const u = -51 + i * 12, [a, c] = PICTURES[i % 3]!;
      box(u + 1.6, 1.45, -VOLUME.w + 0.08, 1.62, 1.12, 0.1, 0x24262a, "metal");
      signs.add(`picture-${i % 3}`, 1.5, 1, u + 1.6, 1.45, -VOLUME.w + 0.14, 0, 120, picture(a, c));
    }
  });

  // Ceiling: light neutral metal panels with a light row over each edge and two over the middle. The stairwells stay open.
  const panel = 0xc9cbcb, mouth = STAIR.mouth, side = E - STAIR.half;
  const bay = { slat: 0xb8bbbc, frame: 0xa6aaab, panel: 0xd0d2d1, louver: 0x7b7f81, vent: 0xe2e4e3, blade: 0xb8babb };
  box(0, C + 0.08, 0, mouth * 2, 0.16, E * 2, panel, "metal");
  for (const w of [-E / 2, E / 2]) for (const [u, length] of [[-36, 18], [-18, 18], [0, 18], [18, 18], [36, 18], [-47.25, 4.5], [47.25, 4.5]] as const)
    if (length === 18) b.at(u, C, w, 0, () => platformBay(b, E, length, bay));
    else for (const row of [-E / 4, E / 4]) box(u, C - 0.03, w + row, length, 0.02, 0.32, 0xfffffa, "lit");
  for (const e of [-1, 1]) {
    const run = DECK.half - mouth, mid = e * (mouth + run / 2);
    for (const s of [-1, 1]) {
      box(mid, C + 0.08, s * (STAIR.half + side / 2), run, 0.16, side, panel, "metal");
      box(mid, C - 0.03, s * (E - 1.25), run, 0.02, 0.32, 0xfffffa, "lit");
    }
    box(e * (STAIR.back + DECK.half) / 2, C + 0.08, 0, DECK.half - STAIR.back, 0.16, STAIR.half * 2, panel, "metal");
    // End wall, and the dark mouths of the tunnels beside it.
    box(e * (DECK.half + 0.05), C / 2, 0, 0.1, C, E * 2, 0xe4e2da);
    for (const s of [-1, 1]) box(e * VOLUME.u, (C + BED) / 2, s * 6.75, 0.1, C - BED + 0.6, 3.6, 0x0b0b0d);

    const facing = -e * PI / 2;
    if (e > 0) eastFlight(b, signs);
    else {
      // Stairwell: white side walls, a flight rising outwards into its shaft, a yellow barrier across the foot.
      const shaft = VOLUME.y1 - Y, deep = STAIR.back - mouth, x = e * (mouth + deep / 2);
      for (const s of [-1, 1]) box(x, shaft / 2, s * (STAIR.half - 0.06), deep, shaft, 0.12, 0xecebe5);
      box(e * (STAIR.back - 0.05), shaft / 2, 0, 0.1, shaft, STAIR.half * 2, 0xdedcd4);
      box(x, shaft - 0.04, 0, deep, 0.08, STAIR.half * 2, 0xd9d4c6);
      box(x, shaft - 0.1, 0, deep - 1, 0.03, 0.3, 0xfffffa, "lit");
      const steps = 25, tread = 0.31, rise = 4.1 / steps;
      for (let i = 0; i < steps; i++) {
        const u = e * (mouth + 0.6 + (i + 0.5) * tread), top = (i + 1) * rise;
        box(u, top / 2, 0, tread, top, STAIR.half * 2 - 0.24, 0xb4b1a8, "stone");
        box(u - e * (tread / 2 - 0.025), top + 0.003, 0, 0.05, 0.008, STAIR.half * 2 - 0.24, 0x5a5a56);
      }
      const slope = Math.atan2(rise, tread);
      for (const w of [-STAIR.half + 0.2, 0, STAIR.half - 0.2])
        box(e * (mouth + 0.6 + steps * tread / 2), 2.05 + 0.88, w, steps * tread / Math.cos(slope), 0.045, 0.045, 0xc9cdd0, "metal", 0, 0, e * slope);
      for (const y of [0.55, 1]) box(e * (mouth + 0.05), y, 0, 0.05, 0.05, STAIR.half * 2 - 0.24, 0xf0b400);
      for (let w = -2; w <= 2; w += 1) box(e * (mouth + 0.05), 0.5, w, 0.05, 1, 0.05, 0xf0b400);
      signs.add("notice", 1.9, 0.42, e * (mouth - 0.01), 0.78, 0, facing, 200, notice);
    }
    box(e * (mouth + 0.05), C - 0.24, 0, 0.14, 0.5, STAIR.half * 2, 0x2a2c30, "metal");
    signs.add(e < 0 ? "west" : "east", 3.2, 0.42, e * (mouth - 0.03), C - 0.24, 0, facing, 220, e < 0 ? gate("西改札", "West Gate") : gate("東改札", "East Gate"));
  }

  // Hanging boards over both boarding sides, read from either way along the deck.
  for (const u of [-45, -27, -15, 3, 15, 27, 45]) for (const n of NUMBERS) {
    const w = TRACKS[n].side * 2.75, y = C - 0.36;
    box(u, y, w, 0.12, 0.4, 3.06, 0x1a1f2c, "metal");
    for (const s of [-1, 1]) box(u, C - 0.08, w + s * 1.2, 0.04, 0.18, 0.04, 0x55585c, "metal");
    // Looking along ±u with the board ahead, its track is on the left or the right.
    for (const e of [-1, 1]) signs.add(`to-${n}-${e}`, 3, 0.35, u + e * 0.065, y, w, e * PI / 2, 260, direction(n, e * TRACKS[n].side > 0));
  }
  COLUMNS.forEach(([u, w], i) => { if (i % 2 === 0) for (const e of [-1, 1]) if (!(u === 42 && w < 0 && e < 0)) signs.add("plate", 0.3, 0.48, u + e * 0.315, 1.62, w, e * PI / 2, 300, plate); });

  // This platform's doors and columns: light metal cabinets, white leaves and columns, red only on the posts at each cabinet end.
  const finish = (name: string, color: number, roughness: number, metalness: number) => {
    const m = neutral(new THREE.MeshStandardMaterial({ color, roughness, metalness }));
    m.name = name;
    return m;
  };
  const doorMetal = finish("m08_door_metal", 0xcdd1d4, 0.45, 0.3), doorLeaf = finish("m08_door_white", 0xf1f1ee, 0.5, 0.08);
  const doorRed = finish("m08_door_red", 0xad050b, 0.37, 0.27), columnWhite = finish("m08_column_white", 0xf0efea, 0.5, 0.05);
  const eps = 1e-4;
  const inBox = (p: THREE.Vector3, lo: readonly [number, number, number], hi: readonly [number, number, number]) =>
    p.x >= lo[0] - eps && p.x <= hi[0] + eps && p.y >= lo[1] - eps && p.y <= hi[1] + eps && p.z >= lo[2] - eps && p.z <= hi[2] + eps;
  const doorColours: Tint = (_, a, b, c) => {
    const tri = [a, b, c];
    if (tri.every(p => inBox(p, [0.11, 0.04, -4.01], [0.20, 1.20, -1.98]))) return doorLeaf;
    if (tri.every(p => inBox(p, [0.05, 0.15, -4.075], [0.25, 1.27, -1.925]) && (Math.abs(p.z + 2) <= 0.075 || Math.abs(p.z + 4) <= 0.075))) return doorRed;
    return doorMetal;
  };
  const columnColours: Tint = (material, a, b, c) => {
    if (material.name === "gteki_wall_panel_enamel") return columnWhite;
    // The phone palette keeps every finish in one mesh; the enamel body is the cylinder at r = 0.3 between base and cap.
    if (material.name.startsWith("gteki_palette") && [a, b, c].every(p => Math.abs(stableHypot(p.x, p.z) - 0.3) <= 0.0008 && p.y >= 0.179 && p.y <= 3.171)) return columnWhite;
    return null;
  };
  const at = (u: number, y: number, w: number, yaw = 0, sy = 1) => new THREE.Matrix4().makeRotationY(yaw).scale(new THREE.Vector3(1, sy, 1)).setPosition(u, y, w);
  const half = new THREE.Matrix4().makeRotationY(PI);
  const edges = Array.from({ length: 20 }, (_, i) => at(-60 + i * 6, 0.005, -E + 0.68, -PI / 2)).flatMap(m => [m, half.clone().multiply(m)]);
  await Promise.all([
    place(root, files.doors[kind], doorMatrices(), doorColours),
    place(root, files.edge[kind], edges),
    place(root, files.column[kind], COLUMNS.map(([u, w]) => at(u, 0, w, 0, C / 3.2)), columnColours),
    place(root, files.bench[kind], BENCHES.flatMap(u => [-1, 0, 1].flatMap(i => [1, -1].map(s => at(u + i * (BENCH.half * 2 / 3), 0, s * 0.27, s > 0 ? 0 : PI))))),
  ]);
  root.add(b.build(), signs.build());
  return { root, dispose: () => signSheet.dispose() };
}
