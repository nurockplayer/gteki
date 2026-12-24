import { readFileSync } from "node:fs";
import type { SceneContext } from "@gteki/scene-api";
import { parseStationFiles } from "@gteki/schema";
import * as THREE from "three";
import { afterEach, expect, it, vi } from "vitest";
import rollout from "../../data/depato-rollout.json";
import jr from "../../data/rail/jr.json";
import type { PlanPoint } from "../depato/layout.ts";
import { tobuJrReservation } from "../depato/tobu-jr-reservation.ts";
import { railBundle } from "../rail.ts";
import buildJr from "./jr.ts";
import { buildMetropolitanDeck, CLEARANCE_TOP_Z, TOBU_NOTCH_EAST_X } from "./metropolitan-deck.ts";

afterEach(() => vi.unstubAllGlobals());

const read = (file: string) => JSON.parse(readFileSync(new URL(`../../gteki/${file}.json`, import.meta.url), "utf8"));
const parsed = parseStationFiles(read("station"), read("graph"), read("pois"));
if (!parsed.ok) throw new Error("Ikebukuro bundle failed to parse");
const bundle = railBundle(parsed.bundle);
const ctx = { THREE, bundle, enuToRenderer: ({ x, y, z }) => [x, z, -y] } as SceneContext;
const options = {
  paidId: "jr-metropolitan-paid", width: 2.6,
  platformNumber: (id: string) => {
    const platform = jr.platforms.find(p => p.id === id);
    return platform ? String(platform.number) : null;
  },
};
const position = (id: string) => bundle.nodes.find(node => node.id === id)!.position;
const paid = position("jr-metropolitan-paid");
const deckZ = paid.z!;
const enu = (x: number, y: number, z: number) => new THREE.Vector3(x, z, -y);
const SOUTH = new THREE.Vector3(0, 0, 1), NORTH = new THREE.Vector3(0, 0, -1);
const EAST = new THREE.Vector3(1, 0, 0), WEST = new THREE.Vector3(-1, 0, 0);
const UP = new THREE.Vector3(0, 1, 0), DOWN = new THREE.Vector3(0, -1, 0);
const hit = (meshes: THREE.Object3D[], origin: THREE.Vector3, direction: THREE.Vector3, far = Infinity) =>
  new THREE.Raycaster(origin, direction, 0, far).intersectObjects(meshes, false)[0];

it("derives the four existing branches, their stair heads and truthful platform pairs", () => {
  const deck = buildMetropolitanDeck(ctx, options)!;
  try {
    expect(deck.branches.map(branch => branch.platforms)).toEqual([["1", "2"], ["3", "4"], ["5", "6"], ["7", "8"]]);
    for (const [i, island] of ["1-2", "3-4", "5-6", "7-8"].entries()) {
      const head = position(`jr-island-${island}-metropolitan-top`);
      expect([deck.branches[i]!.x, deck.branches[i]!.top, head.z]).toEqual([head.x, head.y, deckZ]);
    }
    const last = deck.branches.at(-1)!.x;
    expect(deck.fills).toHaveLength(1);
    const [fill] = deck.fills;
    // The cap stays inside the stair's tread width and the deck's existing half width.
    expect(fill!.x0).toBeCloseTo(last + 0.12);
    expect(fill!.x1).toBeCloseTo(last + 1.3);
    expect([fill!.y0, fill!.y1, fill!.top, fill!.depth]).toEqual([paid.y - 1.3, paid.y - 0.12, deckZ, 0.16]);
  } finally {
    deck.dispose();
  }
});

it("guards every open side east of the Tobu notch, with lining in front and nothing duplicated inside the notch", () => {
  const deck = buildMetropolitanDeck(ctx, options)!;
  const [guard, trim] = deck.meshes as [THREE.Mesh, THREE.Mesh];
  try {
    const east = deck.branches.at(-1)!.x + 1.3;
    const opening = (x: number) => deck.branches.some(branch => Math.abs(x - branch.x) < 1.5);
    const at = (x: number, y: number) => enu(x, y, deckZ + 1);
    for (let x = TOBU_NOTCH_EAST_X + 0.25; x < east - 0.3; x += 0.5) {
      expect(hit([guard], at(x, paid.y), SOUTH)?.distance).toBeCloseTo(1.3, 4);
      const lining = hit([trim], at(x, paid.y), SOUTH)!.distance;
      expect(lining).toBeGreaterThan(1.2);
      expect(lining).toBeLessThan(1.3);
      if (opening(x)) continue;
      expect(hit([guard], at(x, paid.y), NORTH)?.distance).toBeCloseTo(1.3, 4);
      expect(hit([trim], at(x, paid.y), NORTH)!.distance).toBeLessThan(1.3);
    }
    expect(hit([guard], at(east - 1.3, paid.y), EAST)?.distance).toBeCloseTo(1.3, 4);
    for (const branch of deck.branches) {
      for (let y = paid.y + 1.6; y < branch.top - 0.05; y += 0.4) {
        expect(hit([guard], at(branch.x, y), EAST)?.distance).toBeCloseTo(1.3, 4);
        expect(hit([guard], at(branch.x, y), WEST)?.distance).toBeCloseTo(1.3, 4);
        expect(hit([trim], at(branch.x, y), WEST)!.distance).toBeLessThan(1.3);
      }
    }
    for (let x = paid.x + 0.25; x < deck.notchEast.south - 0.25; x += 0.5) {
      expect(hit([guard], at(x, paid.y), SOUTH, 3)).toBeUndefined();
      expect(hit([trim], at(x, paid.y), SOUTH)!.distance).toBeGreaterThan(1.2);
    }
    for (let x = paid.x + 0.25; x < deck.notchEast.north - 0.25; x += 0.5) {
      expect(hit([guard], at(x, paid.y), NORTH, 3)).toBeUndefined();
    }
  } finally {
    deck.dispose();
  }
});

it("seals the slanted Tobu seam on both sides: guard overlaps each real notch wall end, no 0.1 m ray finds a gap", () => {
  const deck = buildMetropolitanDeck(ctx, options)!;
  const [guard] = deck.meshes as [THREE.Mesh];
  const walls: THREE.Mesh[] = [];
  try {
    const store = rollout.stores.find(s => s.id === "tobu-ikebukuro")!;
    const outline = tobuJrReservation(store.footprint as PlanPoint[]).outline;
    const north = { x: outline[0]![0], y: -outline[0]![1] }, south = { x: outline.at(-1)![0], y: -outline.at(-1)![1] };
    // The reservation's notch walls: 0.16 m boxes centred on the notch edges, ending at the perimeter edge points.
    for (const [edge, wallY] of [[north, -outline[1]![1]], [south, -outline.at(-2)![1]]] as const) {
      const x0 = outline[1]![0] - 1, length = edge.x - x0;
      const wall = new THREE.Mesh(new THREE.BoxGeometry(length, 3, 0.16));
      wall.position.copy(enu(x0 + length / 2, wallY, deckZ + 1.5));
      wall.updateMatrixWorld(true);
      walls.push(wall);
    }
    expect(Math.abs(north.x - -76.7789)).toBeLessThan(1e-3);
    expect(Math.abs(south.x - -78.1173)).toBeLessThan(1e-3);
    // Real overlap with each wall end, not just a butt joint (north guard x, south guard x).
    expect(deck.notchEast.north).toBeLessThan(north.x - 0.03);
    expect(deck.notchEast.south).toBeLessThan(south.x - 0.03);
    for (let x = -78.3; x <= -76.5 + 1e-9; x += 0.1) {
      for (const height of [0.3, 1.0, 2.2]) {
        for (const [dir, wall, reach] of [[SOUTH, walls[1]!, 1.3], [NORTH, walls[0]!, 1.3]] as const) {
          const origin = enu(x, paid.y, deckZ + height);
          const solid = hit([guard, wall], origin, dir, reach + 0.2);
          expect(solid, `x=${x.toFixed(1)} h=${height}`).toBeDefined();
          expect(solid!.distance).toBeGreaterThan(reach - 1e-4);
          expect(solid!.distance).toBeLessThan(reach + 0.2 - 0.05);
        }
      }
    }
    // Overlap at each wall end: both solids answer the same ray.
    for (const [x, dir, wall] of [[south.x - 0.02, SOUTH, walls[1]!], [deck.notchEast.south + 0.02, SOUTH, walls[1]!],
      [-77.0, NORTH, walls[0]!], [deck.notchEast.north + 0.02, NORTH, walls[0]!]] as const) {
      const origin = enu(x, paid.y, deckZ + 1);
      expect(hit([wall], origin, dir, 1.6), `wall x=${x}`).toBeDefined();
    }
    for (const x of [-77.6, deck.notchEast.south + 0.02, deck.notchEast.south + 0.5]) {
      expect(hit([guard], enu(x, paid.y, deckZ + 1), SOUTH)?.distance, `south guard x=${x}`).toBeCloseTo(1.3, 4);
    }
    for (const x of [deck.notchEast.north + 0.02, deck.notchEast.north + 0.3]) {
      expect(hit([guard], enu(x, paid.y, deckZ + 1), NORTH)?.distance, `north guard x=${x}`).toBeCloseTo(1.3, 4);
    }
    expect(hit([guard], enu(-77.0, paid.y, deckZ + 1), NORTH, 3)).toBeUndefined();
  } finally {
    for (const wall of walls) wall.geometry.dispose();
    deck.dispose();
  }
});

it("keeps every 2F walk centreline clear with 2.4 m headroom and stays under the street-context cut", () => {
  const deck = buildMetropolitanDeck(ctx, options)!;
  const [guard] = deck.meshes as [THREE.Mesh];
  try {
    for (const mesh of deck.meshes) {
      const bounds = mesh.geometry.boundingBox!;
      expect(bounds.max.y).toBeLessThan(CLEARANCE_TOP_Z);
      expect(bounds.min.y).toBeGreaterThan(deckZ - 0.5);
    }
    const walks = bundle.edges.filter(edge => edge.id.startsWith("rail:jr:") && (edge.mode === "walk" || edge.mode === "gate")
      && edge.geometry.every(p => Math.abs(p.z! - deckZ) < 1e-6));
    expect(walks.length).toBeGreaterThanOrEqual(5);
    for (const edge of walks) {
      for (let i = 1; i < edge.geometry.length; i++) {
        const a = enu(edge.geometry[i - 1]!.x, edge.geometry[i - 1]!.y, deckZ);
        const b = enu(edge.geometry[i]!.x, edge.geometry[i]!.y, deckZ);
        const along = b.clone().sub(a), length = along.length();
        along.normalize();
        const side = new THREE.Vector3(-along.z, 0, along.x);
        for (const offset of [-0.3, 0, 0.3]) {
          for (const height of [0.25, 0.9, 1.6]) {
            const origin = a.clone().addScaledVector(side, offset).add(new THREE.Vector3(0, height, 0));
            expect(hit(deck.meshes, origin, along, length)).toBeUndefined();
          }
          for (let t = 0; t <= length; t += 0.25) {
            const foot = a.clone().addScaledVector(along, t).addScaledVector(side, offset);
            const above = hit(deck.meshes, foot.clone().add(new THREE.Vector3(0, 0.05, 0)), UP);
            if (above) expect(above.point.y).toBeGreaterThanOrEqual(deckZ + 2.4);
          }
        }
      }
    }
    // No guard over a stair tread or the deck interior.
    for (const branch of deck.branches) {
      for (let x = branch.x - 1.25; x <= branch.x + 1.25; x += 0.25) {
        for (let y = paid.y - 1.25; y < branch.top + 6; y += 0.25) {
          expect(hit([guard], enu(x, y, deckZ + 2.6), DOWN, 8)).toBeUndefined();
        }
      }
    }
  } finally {
    deck.dispose();
  }
});

it("adds two shared-material draws to the JR chunk, caps the last turn walkably and disposes with the chunk", () => {
  vi.stubGlobal("document", { createElement: () => ({ getContext: () => ({ fillRect() {}, fillText() {} }) }) });
  const chunk = buildJr(ctx, jr as unknown as Parameters<typeof buildJr>[1], { root: new THREE.Group(), walkable: [] });
  chunk.root.updateMatrixWorld(true);
  const treatment = chunk.root.children.filter(child => child.name.startsWith("jr-metropolitan-deck-")) as THREE.Mesh[];
  expect(treatment.map(mesh => mesh.name)).toEqual(["jr-metropolitan-deck-guard", "jr-metropolitan-deck-finish"]);
  const [guard, trim] = treatment as [THREE.Mesh, THREE.Mesh];
  const material = guard.material as THREE.MeshBasicMaterial;
  expect(trim.material).toBe(material);
  expect([material.vertexColors, material.map]).toEqual([true, null]);
  expect(chunk.colliders).toContain(guard);
  expect(chunk.colliders).not.toContain(trim);
  expect(chunk.walkable).not.toContain(guard);
  expect(chunk.walkable).not.toContain(trim);
  const triangles = treatment.reduce((sum, mesh) => sum + mesh.geometry.index!.count / 3, 0);
  expect(triangles).toBeLessThan(10_000);

  const last = position("jr-island-7-8-metropolitan-top").x;
  for (const [x, y] of [[last + 1.2, paid.y - 1.2], [last + 0.7, paid.y - 0.7], [last - 1.2, paid.y - 1.2], [last + 1.2, paid.y + 1.2]]) {
    expect(hit(chunk.walkable, enu(x!, y!, deckZ + 0.5), DOWN, 1)?.distance).toBeCloseTo(0.5, 4);
  }

  let disposed = 0;
  for (const target of [guard.geometry, trim.geometry, material]) target.addEventListener("dispose", () => disposed++);
  chunk.dispose();
  expect(disposed).toBe(3);
});
