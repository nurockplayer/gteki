// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/**
 * Art for the Marunouchi Line ride underground: the tunnel and the side platforms seen from the car.
 * The frame is the ride frame of railRideScene: metres, y = 0 at the car floor, the train heads
 * toward -z and the platforms stand across the aisle from the car doors. M03–M07 open on the -x
 * side; the last stop (M08) opens on +x. Nothing here carries a station name, a sign or a logo; the
 * four intermediate stops are illustrative.
 *
 * Not wired yet: the ride still builds its daylight world with buildWorld(). This module takes the
 * same scene, leg count and low-tier flag so that the ride can swap it in without retiming anything.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { RIDE_DISTANCE } from "./railRideScene.ts";

/** Tunnel module length (m). The tunnel is a row of these, recentred by distance % MODULE. */
const MODULE = 16;
/** Enough modules to reach past the fog in both directions: 10 × 16 m = 160 m, ±80 m about the eye. */
const MODULES = 10;

/** -x tunnel wall and platform back wall, and the far (+x) wall of the double-track box. */
const WALL_X = -6.3;
const FAR_X = 6.4;
const BED_Y = -1.33;
const CEIL_Y = 3.55;
const RAIL_TOP = -1.065;
const NEIGHBOUR_X = 4.6;

/** Platform floor top, its track edge and its extent along z relative to the stop. */
const PLATFORM_TOP = -0.016;
const PLATFORM_EDGE = 1.53;
/** Platform back wall face, measured from the car centreline; the box ends just behind it. */
const PLATFORM_WALL = 5.8;
const PLATFORM_BACK = 5.86;
const PLATFORM_Z0 = -40;
const PLATFORM_Z1 = 24;
const PLATFORM_CEIL_Y = 3.35;

/** Half-height platform door line and its 6 m modules; door leaves meet at the module centre. */
const GATE_X = 1.84;
const GATE_MODULE = 6;
const GATE_COUNT = 10;
const GATE_FIRST = -36;
/**
 * Sliding leaves run on a track on the platform side of the fixed panels (as on the real
 * Marunouchi half-height doors, where open leaves hide behind the silver housings), clear of the
 * deepest fixed part (the base plinth reaches 1.93 m from the car centreline).
 */
const GATE_LEAF_X = GATE_X + 0.13;
const GATE_LEAF_HALF = 0.5;
const GATE_LEAF_WIDTH = 2 * GATE_LEAF_HALF;
/** Open leaves stop well behind the 2 m fixed panels, so none shows inside the car door even at an angle. */
const GATE_TRAVEL = 1.35;
/** Leaf z inside a module relative to the door centre; fixed mullions sit at ±1.0. */
const GATE_LEAF_MODULES = [-6, 0, 6];

const PLATFORM_SPAN = PLATFORM_Z1 - PLATFORM_Z0;
const PLATFORM_MID = (PLATFORM_Z0 + PLATFORM_Z1) / 2;
const PLATFORM_WIDTH = PLATFORM_BACK - PLATFORM_EDGE;
const PLATFORM_CX = (PLATFORM_EDGE + PLATFORM_BACK) / 2;

type P3 = readonly [number, number, number];
const hash = (x: number, y: number) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
const grey = (v: number): P3 => [v, v, v];

function texture(size: number, texel: (x: number, y: number) => P3): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) data.set([...texel(x, y), 255], (y * size + x) * 4);
  const t = new THREE.DataTexture(data, size, size);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/** Near-white concrete grain with a 4 m form joint, multiplied by the vertex colours. */
function concreteTexture(): THREE.DataTexture {
  return texture(128, (x, y) => {
    const grain = hash(Math.floor(x / 4), Math.floor(y / 4)) * 0.55 + hash(Math.floor(x / 9) + 7, Math.floor(y / 9) + 3) * 0.45;
    let v = 214 + (grain - 0.5) * 44;
    if (x < 2 || y < 2) v *= 0.7;
    else if (x > 125 || y > 125) v *= 0.86;
    return grey(v);
  });
}

/** 4 × 4 tiles per image: 0.2 m wall tiles with the UV scale used below. */
function tileTexture(): THREE.DataTexture {
  return texture(64, (x, y) => {
    const tx = Math.floor(x / 16), ty = Math.floor(y / 16);
    const gx = x % 16, gy = y % 16;
    if (gx < 1 || gy < 1) return grey(140);
    const tint = 232 + (hash(tx + 1, ty + 5) - 0.5) * 16;
    return grey(tint);
  });
}

/** BoxGeometry UVs stretched to metres, so a repeating map never stretches with the box. */
function metricUv(g: THREE.BufferGeometry, w: number, h: number, d: number, tile: number): void {
  const uv = g.getAttribute("uv");
  const spans: readonly (readonly [number, number])[] = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let i = 0; i < uv.count; i++) {
    const [su, sv] = spans[Math.floor(i / 6)]!;
    uv.setXY(i, uv.getX(i) * su / tile, uv.getY(i) * sv / tile);
  }
}

/** Collects coloured boxes and merges them into one draw call. */
class Batch {
  private readonly parts: THREE.BufferGeometry[] = [];
  box(color: THREE.ColorRepresentation, w: number, h: number, d: number, x: number, y: number, z: number, tile = 0): this {
    const g = new THREE.BoxGeometry(w, h, d).toNonIndexed();
    if (tile) metricUv(g, w, h, d, tile);
    g.translate(x, y, z);
    const tint = new THREE.Color(color), n = g.getAttribute("position").count;
    const rgb = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) tint.toArray(rgb, i * 3);
    g.setAttribute("color", new THREE.BufferAttribute(rgb, 3));
    this.parts.push(g);
    return this;
  }
  merge(): THREE.BufferGeometry {
    return mergeGeometries(this.parts);
  }
}

/**
 * Tunnel module, local z in [-8, 8]: concrete box, cable runs, lamps, our track, and a variant of
 * the trim without the +x neighbouring track where M08's platform stands in its place.
 */
function tunnelModule(low: boolean): {
  shell: THREE.BufferGeometry;
  trim: THREE.BufferGeometry;
  trimNoNeighbour: THREE.BufferGeometry;
  glow: THREE.BufferGeometry;
} {
  const shell = new Batch(), trim = new Batch(), trimNoNeighbour = new Batch(), glow = new Batch();
  const L = MODULE + 0.04;

  // Concrete box: bed, both walls, ceiling, haunches and the low cable walkways.
  const wallH = CEIL_Y - BED_Y, wallY = (CEIL_Y + BED_Y) / 2;
  shell.box("#4b4a46", FAR_X - WALL_X + 0.6, 0.25, L, (FAR_X + WALL_X) / 2, BED_Y - 0.125, 0, 4);
  shell.box("#6e6c66", 0.3, wallH, L, WALL_X - 0.15, wallY, 0, 4);
  shell.box("#5f5e59", 0.3, wallH, L, FAR_X + 0.15, wallY, 0, 4);
  shell.box("#63625d", FAR_X - WALL_X + 0.6, 0.25, L, (FAR_X + WALL_X) / 2, CEIL_Y + 0.125, 0, 4);
  shell.box("#75736d", 0.34, 0.34, L, WALL_X + 0.17, CEIL_Y - 0.17, 0, 4);
  shell.box("#686660", 0.34, 0.34, L, FAR_X - 0.17, CEIL_Y - 0.17, 0, 4);
  shell.box("#5f5e59", 0.5, 0.38, L, WALL_X + 0.26, BED_Y + 0.19, 0, 4);
  shell.box("#5b5a55", 0.45, 0.34, L, FAR_X - 0.225, BED_Y + 0.17, 0, 4);

  // Wall ribs give the near wall a rhythm at speed.
  const ribs = low ? [-4, 4] : [-6, -2, 2, 6];
  for (const z of ribs) {
    shell.box("#8c8a84", 0.16, 3.85, 0.36, WALL_X + 0.08, 1.38, z, 4);
    shell.box("#8c8a84", 0.16, 3.85, 0.36, FAR_X - 0.08, 1.38, z, 4);
  }

  // Wall trim shared by both variants: cables, brackets, conduit, junction box and lamps.
  const addWallTrim = (b: Batch) => {
    const cableY = [1.56, 1.74, 1.9, 2.08], cableC = ["#3d3e3f", "#55504a", "#2e3031", "#48453f"];
    cableY.forEach((y, i) => b.box(cableC[i]!, 0.07, 0.07, L, WALL_X + 0.25, y, 0));
    const bracketStep = low ? 4 : 2;
    for (let z = -MODULE / 2 + bracketStep / 2; z < MODULE / 2; z += bracketStep) {
      b.box("#4c4d4b", 0.28, 0.05, 0.07, WALL_X + 0.15, 1.52, z);
    }
    b.box("#4a4b49", 0.1, 3.0, 0.12, WALL_X + 0.24, 0.2, 5.6);
    b.box("#565a5c", 0.14, 0.7, 0.5, WALL_X + 0.19, 1.15, 5.6);
    b.box("#6c6e6c", 0.03, 0.5, 0.38, WALL_X + 0.27, 1.15, 5.6);
    for (const z of [-4, 4]) {
      b.box("#2c2e2f", 0.16, 0.3, 1.34, WALL_X + 0.09, 2.45, z);
      b.box("#303234", 0.4, 0.08, 1.6, -1.2, CEIL_Y - 0.06, z);
      glow.box("#fff4d6", 0.05, 0.17, 1.12, WALL_X + 0.185, 2.45, z);
      glow.box("#fff6e2", 0.26, 0.035, 1.4, -1.2, CEIL_Y - 0.115, z);
    }
  };
  addWallTrim(trim);
  addWallTrim(trimNoNeighbour);

  // Our track runs under the car; the neighbouring track on +x is dropped where M08's platform is.
  const addTrack = (b: Batch, cx: number) => {
    for (const dx of [-0.7175, 0.7175]) b.box("#7a7068", 0.07, 0.14, L, cx + dx, RAIL_TOP - 0.07, 0);
    const sleeperStep = low ? 3.2 : 1.6;
    for (let z = -MODULE / 2 + sleeperStep / 2; z < MODULE / 2; z += sleeperStep) {
      const tone = (Math.round(z / sleeperStep) & 1) ? "#58534e" : "#4b4642";
      b.box(tone, 2.3, 0.1, 0.22, cx, BED_Y + 0.05, z);
    }
    b.box("#6d5a4c", 0.09, 0.08, L, cx + 1.24, RAIL_TOP - 0.04, 0);
    b.box("#8f8a74", 0.05, 0.11, L, cx + 1.24, RAIL_TOP + 0.12, 0);
  };
  addTrack(trim, 0);
  addTrack(trim, NEIGHBOUR_X);
  addTrack(trimNoNeighbour, 0);

  return { shell: shell.merge(), trim: trim.merge(), trimNoNeighbour: trimNoNeighbour.merge(), glow: glow.merge() };
}

/**
 * One side platform (local z relative to the stop), with closed half-height platform doors whose
 * openings sit at z = -6, 0 and +6 beside the car. `side` is -1 for the -x platform (M03–M07) and
 * +1 for the +x platform (M08).
 */
function platformParts(low: boolean, side: -1 | 1): {
  tile: THREE.BufferGeometry;
  trim: THREE.BufferGeometry;
  gates: THREE.BufferGeometry;
  glow: THREE.BufferGeometry;
} {
  const tile = new Batch(), trim = new Batch(), gates = new Batch(), glow = new Batch();
  const top = PLATFORM_TOP;
  const x = (magnitude: number) => side * magnitude;

  // Slab, tiled floor, edge coping and tactile strip.
  trim.box("#77756f", PLATFORM_WIDTH, 0.25, PLATFORM_SPAN, x(PLATFORM_CX), top - 0.125, PLATFORM_MID);
  tile.box("#c9c5bb", PLATFORM_WIDTH - 0.02, 0.04, PLATFORM_SPAN, x(PLATFORM_CX), top - 0.02, PLATFORM_MID, 2.0);
  trim.box("#d9d6cd", 0.13, 0.016, PLATFORM_SPAN, x(PLATFORM_EDGE + 0.065), top + 0.008, PLATFORM_MID);
  trim.box("#d9b43c", 0.3, 0.012, PLATFORM_SPAN, x(2.55), top + 0.012, PLATFORM_MID);

  // Tiled back wall and its bands: skirting, dark and red lines, top ink band.
  const wallH = PLATFORM_CEIL_Y - top;
  tile.box("#f0ece2", 0.06, wallH, PLATFORM_SPAN, x(PLATFORM_WALL + 0.03), top + wallH / 2, PLATFORM_MID, 0.8);
  const bandX = x(PLATFORM_WALL - 0.015);
  trim.box("#445365", 0.03, 0.13, PLATFORM_SPAN, bandX, top + 0.065, PLATFORM_MID);
  trim.box("#9e2236", 0.03, 0.05, PLATFORM_SPAN, bandX, top + 0.995, PLATFORM_MID);
  trim.box("#c92940", 0.03, 0.15, PLATFORM_SPAN, bandX, top + 1.125, PLATFORM_MID);
  trim.box("#202e3a", 0.03, 0.274, PLATFORM_SPAN, bandX, PLATFORM_CEIL_Y - 0.137, PLATFORM_MID);

  // Warm ceiling with ribs and two rows of strip lights.
  trim.box("#cac2ac", PLATFORM_WIDTH, 0.16, PLATFORM_SPAN, x(PLATFORM_CX), PLATFORM_CEIL_Y + 0.08, PLATFORM_MID);
  const ribStep = low ? 3.2 : 1.6;
  for (let z = PLATFORM_Z0 + 0.8; z < PLATFORM_Z1; z += ribStep) {
    trim.box("#796e5b", PLATFORM_WIDTH, 0.04, 0.05, x(PLATFORM_CX), PLATFORM_CEIL_Y - 0.02, z);
  }
  for (const row of [PLATFORM_CX - PLATFORM_WIDTH * 0.25, PLATFORM_CX + PLATFORM_WIDTH * 0.25]) {
    trim.box("#9a9c99", 0.4, 0.04, PLATFORM_SPAN - 0.1, x(row), PLATFORM_CEIL_Y - 0.05, PLATFORM_MID);
    for (let z = PLATFORM_Z0 + 2.5; z <= PLATFORM_Z1 - 1.4; z += 3) {
      glow.box("#fffaf0", 0.32, 0.02, 2.88, x(row), PLATFORM_CEIL_Y - 0.08, z);
    }
  }

  // Columns near the back wall every 8 m (16 m on the low tier).
  const columnStep = low ? 16 : 8;
  for (let z = PLATFORM_Z0 + 4; z < PLATFORM_Z1; z += columnStep) {
    trim.box("#9a9c99", 0.6, 3.24, 0.6, x(5.25), top + 1.64, z);
    trim.box("#4d5155", 0.66, 0.16, 0.66, x(5.25), top + 0.08, z);
    trim.box("#2f3336", 0.66, 0.12, 0.66, x(5.25), top + 3.18, z);
  }

  // Half-height platform doors: 10 fixed modules of 6 m; the red sliding leaves are instanced in the world.
  for (let k = 0; k < GATE_COUNT; k++) {
    const zc = GATE_FIRST + k * GATE_MODULE;
    // Keep the plinth and cap on the fixed housings, clear of the sliding opening.
    for (const dir of [-1, 1]) {
      const z = zc + dir * 2;
      gates.box("#24272a", 0.18, 0.16, 2, x(GATE_X), top + 0.08, z);
      gates.box("#34373b", 0.16, 0.06, 2, x(GATE_X), top + 1.27, z);
      gates.box("#b6bbbe", 0.06, 1.08, 2, x(GATE_X), top + 0.7, z);
      gates.box("#c2c7ca", 0.16, 1.1, 0.07, x(GATE_X), top + 0.7, zc + dir * 2.965);
      gates.box("#d2d6d8", 0.12, 1.1, 0.07, x(GATE_X), top + 0.7, zc + dir);
    }
  }

  return { tile: tile.merge(), trim: trim.merge(), gates: gates.merge(), glow: glow.merge() };
}

export interface MarunouchiRideWorld {
  /** Shifts the tunnel and the platforms; `distance` is metres travelled since departure. */
  update(distance: number): void;
  /**
   * Opens the three platform door leaves beside the car at `stop` (0…legs) by `open` (0…1); every
   * other door stays shut. The leaves slide on the platform side of the fixed panels.
   */
  setPlatformDoors(stop: number, open: number): void;
  /** Releases every geometry, material and texture this world created. */
  dispose(): void;
}

/**
 * Builds the underground Marunouchi ride world in `scene`, in place of the daylight buildWorld().
 * `legs` is the number of rides between stops (5 for M03 → M08), `legs + 1` platforms are drawn;
 * the last stop (M08) opens on the +x side and all earlier stops on -x.
 */
export function buildMarunouchiRideWorld(scene: THREE.Scene, legs: number, low = false): MarunouchiRideWorld {
  const root = new THREE.Group();
  root.name = "marunouchi-ride-world";
  const fog = new THREE.Fog("#0b0d10", 24, 70);
  scene.fog = fog;
  scene.add(root);

  const hemisphere = new THREE.HemisphereLight("#dfe4e6", "#57524b", 1.45);
  const lamp = new THREE.DirectionalLight("#fff4e2", 1.7);
  lamp.position.set(4, 7, 3);
  root.add(hemisphere, lamp);

  const concrete = concreteTexture(), tiles = tileTexture();
  const shellMat = new THREE.MeshStandardMaterial({ vertexColors: true, map: concrete, roughness: 0.95, metalness: 0 });
  const tileMat = new THREE.MeshStandardMaterial({ vertexColors: true, map: tiles, roughness: 0.75, metalness: 0 });
  const tunnelTrimMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.65, metalness: 0 });
  const platformTrimMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.65, metalness: 0 });
  const gateMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.1 });
  const tunnelGlowMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  const platformGlowMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });

  const line = new THREE.Group(), stations = new THREE.Group();
  line.name = "tunnel";
  stations.name = "platforms";
  root.add(line, stations);

  const tunnel = tunnelModule(low);
  const moduleOffsets = Array.from({ length: MODULES }, (_, i) => -80 + MODULE / 2 + i * MODULE);
  const instanced = (g: THREE.BufferGeometry, m: THREE.Material, group: THREE.Group, name: string) => {
    const mesh = new THREE.InstancedMesh(g, m, MODULES);
    mesh.name = name;
    mesh.frustumCulled = false;
    const matrix = new THREE.Matrix4();
    moduleOffsets.forEach((z, i) => mesh.setMatrixAt(i, matrix.makeTranslation(0, 0, z)));
    mesh.instanceMatrix.needsUpdate = true;
    group.add(mesh);
    return mesh;
  };

  // The tunnel repeats every 16 m; M08's platform stands in place of the +x neighbour track.
  instanced(tunnel.shell, shellMat, line, "marunouchi-tunnel-shell");
  const trimMesh = instanced(tunnel.trim, tunnelTrimMat, line, "marunouchi-tunnel-trim");
  const trimNoNeighbourMesh = instanced(tunnel.trimNoNeighbour, tunnelTrimMat, line, "marunouchi-tunnel-trim-m08");
  instanced(tunnel.glow, tunnelGlowMat, line, "marunouchi-tunnel-glow");

  // Platforms: stops 0…legs-1 on -x, the last stop (M08) mirrored onto +x, merged into 4 batches.
  const left = platformParts(low, -1), right = platformParts(low, 1);
  const platformGeometry = (key: "tile" | "trim" | "gates" | "glow") => {
    const parts: THREE.BufferGeometry[] = [];
    for (let i = 0; i < legs; i++) parts.push(left[key].clone().translate(0, 0, -i * RIDE_DISTANCE));
    parts.push(right[key].clone().translate(0, 0, -legs * RIDE_DISTANCE));
    const merged = mergeGeometries(parts);
    parts.forEach(part => part.dispose());
    return merged;
  };
  const addPlatform = (geom: THREE.BufferGeometry, mat: THREE.Material, name: string) => {
    const mesh = new THREE.Mesh(geom, mat);
    mesh.name = name;
    stations.add(mesh);
  };
  addPlatform(platformGeometry("tile"), tileMat, "marunouchi-platform-tiles");
  addPlatform(platformGeometry("trim"), platformTrimMat, "marunouchi-platform-trim");
  addPlatform(platformGeometry("gates"), gateMat, "marunouchi-platform-gates-fixed");
  addPlatform(platformGeometry("glow"), platformGlowMat, "marunouchi-platform-glow");
  for (const key of ["tile", "trim", "gates", "glow"] as const) { left[key].dispose(); right[key].dispose(); }

  // Sliding leaves: two per opening, all ten openings of every platform in one InstancedMesh so
  // every platform's doors cost one draw call; only the three beside the car move, at `openStop`.
  const leafGeometry = new Batch().box("#c21d23", 0.055, 1.28, GATE_LEAF_WIDTH, 0, 0, 0).merge();
  const leaves = new THREE.InstancedMesh(leafGeometry, gateMat, (legs + 1) * GATE_COUNT * 2);
  leaves.name = "marunouchi-platform-gates";
  leaves.frustumCulled = false;
  stations.add(leaves);
  let openStop = -1, openAmount = 0;
  const placeLeaves = () => {
    const matrix = new THREE.Matrix4();
    let i = 0;
    for (let stop = 0; stop <= legs; stop++) {
      const side = stop === legs ? 1 : -1;
      const along = -stop * RIDE_DISTANCE;
      for (let k = 0; k < GATE_COUNT; k++) {
        const zc = GATE_FIRST + k * GATE_MODULE;
        const travel = stop === openStop && GATE_LEAF_MODULES.includes(zc) ? GATE_TRAVEL * openAmount : 0;
        for (const dz of [-GATE_LEAF_HALF, GATE_LEAF_HALF]) {
          const z = along + zc + dz + Math.sign(dz) * travel;
          leaves.setMatrixAt(i++, matrix.makeTranslation(side * GATE_LEAF_X, PLATFORM_TOP + 0.66, z));
        }
      }
    }
    leaves.count = i;
    leaves.instanceMatrix.needsUpdate = true;
  };
  placeLeaves();
  const setPlatformDoors = (stop: number, open: number) => {
    openStop = stop;
    openAmount = Math.min(1, Math.max(0, open));
    placeLeaves();
  };

  const halfModule = MODULE / 2 + 0.02;
  const withTrack: number[] = [], withoutNeighbour: number[] = [], scratch = new THREE.Matrix4();
  const place = (mesh: THREE.InstancedMesh, centres: number[]) => {
    centres.forEach((z, i) => mesh.setMatrixAt(i, scratch.makeTranslation(0, 0, z)));
    mesh.count = centres.length;
    mesh.instanceMatrix.needsUpdate = true;
  };
  const update = (distance: number) => {
    const shift = distance % MODULE;
    line.position.z = shift;
    stations.position.z = distance;
    // Modules overlapping M08's platform span omit the +x neighbour track; the rest keep it.
    const m8low = distance - legs * RIDE_DISTANCE + PLATFORM_Z0;
    const m8high = distance - legs * RIDE_DISTANCE + PLATFORM_Z1;
    withTrack.length = 0;
    withoutNeighbour.length = 0;
    for (const offset of moduleOffsets) {
      const zc = shift + offset;
      if (zc + halfModule > m8low && zc - halfModule < m8high) withoutNeighbour.push(offset);
      else withTrack.push(offset);
    }
    place(trimMesh, withTrack);
    place(trimNoNeighbourMesh, withoutNeighbour);
  };
  update(0);

  return {
    update,
    setPlatformDoors,
    dispose() {
      const used = new Set<{ dispose(): void }>();
      root.traverse(object => {
        if (!(object instanceof THREE.Mesh)) return;
        if (object instanceof THREE.InstancedMesh) used.add(object);
        used.add(object.geometry);
        const material = object.material as THREE.MeshStandardMaterial;
        used.add(material);
        if (material.map) used.add(material.map);
      });
      used.add(concrete);
      used.add(tiles);
      scene.remove(root);
      if (scene.fog === fog) scene.fog = null;
      scene.updateMatrixWorld();
      for (const item of used) item.dispose();
    },
  };
}
