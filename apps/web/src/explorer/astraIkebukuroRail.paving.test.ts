import { readFileSync } from "node:fs";
import type { SceneContext } from "@gteki/scene-api";
import type { RailLane } from "@gteki/scene-api/rail-registry";
import { parseStationFiles } from "@gteki/schema";
import * as THREE from "three";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import jr from "../../../../stations/ikebukuro/data/rail/jr.json";
import { railBundle } from "../../../../stations/ikebukuro/scene/rail.ts";
import {
  apronShade, bakedShade, COLUMN_FOOT, COLUMN_IVORY, DECK_STONE, DRESS_LAMP, dressIkebukuroRail, findIslands, JR_FLAT, PAVING, paveIsland, readBoxes,
  VERTEX_DRESS,
  type DeckRect,
} from "./astraIkebukuroRail.ts";

type Rec = { x0: number; x1: number; y0: number; y1: number; z0: number; z1: number; color: number };
/** paveIsland only lays plan-aligned boxes: record them as AABBs. */
function record(slabs: DeckRect[], columns: Array<{ x: number; z: number }>) {
  const boxes: Rec[] = [];
  const paving = paveIsland({
    box: (x: number, y: number, z: number, w: number, h: number, d: number, color: number) => {
      boxes.push({ x0: x - w / 2, x1: x + w / 2, y0: y - h / 2, y1: y + h / 2, z0: z - d / 2, z1: z + d / 2, color });
    },
  } as never, slabs, columns, 7);
  return { boxes, paving };
}

/** A 14 × 68 m island cut around stair wells the way jr.ts cuts its deck slabs. */
function slabsAround(wells: DeckRect[]): DeckRect[] {
  const cuts = [...new Set([-7, 7, ...wells.flatMap((w) => [w.x0, w.x1])])].sort((a, b) => a - b);
  const out: DeckRect[] = [];
  for (let j = 1; j < cuts.length; j++) {
    const x0 = cuts[j - 1]!, x1 = cuts[j]!;
    let z = -34;
    for (const w of wells.filter((v) => v.x0 < x1 && v.x1 > x0).sort((a, b) => a.z0 - b.z0)) {
      if (w.z0 > z) out.push({ x0, x1, z0: z, z1: w.z0 });
      z = Math.max(z, w.z1);
    }
    if (z < 34) out.push({ x0, x1, z0: z, z1: 34 });
  }
  return out;
}

const lum = (hex: number) => { const c = new THREE.Color(hex); return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b; };
const within = (x: number, z: number, r: { x0: number; x1: number; z0: number; z1: number }) => x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1;
/** The box lies inside one of the source slabs. */
const insideOne = (b: Rec, slabs: DeckRect[]) =>
  slabs.some((s) => b.x0 >= s.x0 - 1e-9 && b.x1 <= s.x1 + 1e-9 && b.z0 >= s.z0 - 1e-9 && b.z1 <= s.z1 + 1e-9);
/** Pairs of boxes whose plans overlap. */
function stacked(list: Rec[]): number {
  const sorted = [...list].sort((a, b) => a.x0 - b.x0);
  let n = 0;
  for (let i = 0; i < sorted.length; i++) {
    for (let j = i + 1; j < sorted.length && sorted[j]!.x0 < sorted[i]!.x1 - 1e-9; j++) {
      const a = sorted[i]!, b = sorted[j]!;
      if (Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0) > 1e-9 && Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 1e-9) n++;
    }
  }
  return n;
}

describe("Ikebukuro JR island paving", () => {
  const wells = [{ x0: -2, x1: 0.6, z0: -30, z1: -18 }, { x0: 1.9, x1: 4.5, z0: 5, z1: 15 }];
  const slabs = slabsAround(wells);
  // The kit columns on the builder's column line; the one at z 11 stands too close to the second well for a surround.
  const columns = [22, 11, -13, -21].map((z) => ({ x: 1.4, z }));
  const { boxes, paving } = record(slabs, columns);
  const face = boxes.filter((b) => Math.abs(b.y1) < 1e-9), grout = boxes.filter((b) => Math.abs(b.y1 + PAVING.grout) < 1e-9);

  it("lays only between the dropped deck and the deck face, each piece inside one slab", () => {
    expect(paving.aprons).toBe(3);
    expect(paving.panels).toBeGreaterThan(1500);
    expect(face.length + grout.length).toBe(boxes.length);
    // Panels from the grout face to the deck face; under them one grout bed per slab, exactly that slab, down to the
    // dropped deck. No grout strips.
    for (const b of face) expect(b.y0).toBeCloseTo(-PAVING.grout, 9);
    for (const b of grout) expect(b.y0).toBeCloseTo(-PAVING.depth, 9);
    expect([paving.grout, grout.length]).toEqual([slabs.length, slabs.length]);
    for (const s of slabs) {
      expect(grout.some((b) => [b.x0 - s.x0, b.x1 - s.x1, b.z0 - s.z0, b.z1 - s.z1].every((d) => Math.abs(d) < 1e-9))).toBe(true);
    }
    for (const b of boxes) expect(insideOne(b, slabs)).toBe(true);
  });

  it("never stacks two faces on one spot (no z-fight on the deck face or the grout face)", () => {
    expect(stacked(face)).toBe(0);
    expect(stacked(grout)).toBe(0);
  });

  it("keeps overlapping source slabs to their union, one face per spot", () => {
    // Two slabs sharing a metre of deck: everything stays inside one of them, nothing doubles over the shared strip.
    const lapped = [{ x0: -7, x1: 1, z0: -10, z1: 10 }, { x0: 0, x1: 7, z0: -10, z1: 10 }];
    const { boxes: laid, paving: counts } = record(lapped, []);
    const top = laid.filter((b) => Math.abs(b.y1) < 1e-9), beds = laid.filter((b) => b.y1 < 0);
    expect(counts.panels).toBeGreaterThan(200);
    for (const b of laid) expect(insideOne(b, lapped)).toBe(true);
    expect([stacked(top), stacked(beds)]).toEqual([0, 0]);
    // The beds tile the union exactly (14 × 20 m).
    expect(beds.reduce((a, b) => a + (b.x1 - b.x0) * (b.z1 - b.z0), 0)).toBeCloseTo(280, 6);
  });

  it("covers the whole deck with panels or grout, thin joints only, and leaves the wells open", () => {
    const bucket = new Map<string, Rec[]>();
    const key = (x: number, z: number) => `${Math.floor(x)},${Math.floor(z)}`;
    for (const b of boxes) {
      for (let x = Math.floor(b.x0); x <= Math.floor(b.x1); x++) {
        for (let z = Math.floor(b.z0); z <= Math.floor(b.z1); z++) bucket.set(`${x},${z}`, [...(bucket.get(`${x},${z}`) ?? []), b]);
      }
    }
    let seed = 1, deck = 0, joint = 0, holes = 0, overWell = 0;
    const rand = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
    for (let n = 0; n < 40000; n++) {
      const x = -7 + 14 * rand(), z = -34 + 68 * rand();
      const hits = (bucket.get(key(x, z)) ?? []).filter((b) => within(x, z, b));
      if (wells.some((w) => within(x, z, w))) { if (hits.length) overWell++; continue; }
      deck++;
      if (!hits.length) holes++;
      else if (hits.every((b) => b.y1 < 0)) joint++;
    }
    expect([holes, overWell]).toEqual([0, 0]);
    // Open joints: 14 mm on a 0.6 × 0.9 m module is about 4 % of the deck.
    expect(joint / deck).toBeGreaterThan(0.02);
    expect(joint / deck).toBeLessThan(0.07);
  });

  it("keeps field joints out of the edge bands and lines them up across slabs", () => {
    // Rows across the island at cell middles, clear of the column surrounds. j 10 crosses the first well; the others
    // cross the island's slab seams at x −2, 0.6, 1.9 and 4.5 without a well.
    const nx = Math.round((14 - 2 * PAVING.edge) / PAVING.module.x), nz = Math.round(68 / PAVING.module.z);
    const lines = new Set<string>(), full: Array<Set<string>> = [];
    for (const j of [3, 10, 40, 60, 72]) {
      const z = -34 + (68 * (j + 0.5)) / nz, own = new Set<string>();
      const row = face.filter((b) => b.z0 < z && b.z1 > z).sort((a, b) => a.x0 - b.x0);
      expect(row[0]!.x0).toBeCloseTo(-7, 9);
      expect(row.at(-1)!.x1).toBeCloseTo(7, 9);
      for (let i = 1; i < row.length; i++) {
        const gap = row[i]!.x0 - row[i - 1]!.x1, x = row[i - 1]!.x1 + gap / 2;
        expect(gap).toBeGreaterThan(-1e-9);
        // Flush: a slab seam through one panel. Wide: a stair well.
        if (gap < 1e-9 || wells.some((w) => within(x, z, w))) continue;
        expect(gap).toBeCloseTo(PAVING.joint, 9);
        expect(x).toBeGreaterThan(-7 + PAVING.edge - PAVING.joint);
        expect(x).toBeLessThan(7 - PAVING.edge + PAVING.joint);
        own.add(x.toFixed(4));
        lines.add(x.toFixed(4));
      }
      if (!wells.some((w) => z > w.z0 && z < w.z1)) full.push(own);
    }
    expect(lines.size).toBe(nx - 1);
    // Every row clear of the wells has every line: the joints run straight on across the slab seams.
    expect(full.length).toBe(4);
    for (const own of full) expect([...own].sort()).toEqual([...lines].sort());
  });

  it("shifts panel tone subtly and grades each column surround darker toward the foot", () => {
    const deck = lum(DECK_STONE);
    const panels = face.filter((b) => !columns.some((c) => within((b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2,
      { x0: c.x - 0.6, x1: c.x + 0.6, z0: c.z - 0.6, z1: c.z + 0.6 })));
    // ±3.5 % hashed, −3.5 % in the boarding band, +5 % on the few replaced panels.
    expect(Math.max(...panels.map((b) => Math.abs(lum(b.color) / deck - 1)))).toBeLessThan(0.1);
    expect(new Set(panels.map((b) => b.color)).size).toBeGreaterThan(12);
    for (const b of grout) expect(lum(b.color) / deck).toBeLessThan(0.6);
    // Surround: contact shade at the foot, fading to nearly the deck tone at the apron's joint.
    const s = PAVING.apron / PAVING.rings, shades = Array.from({ length: PAVING.rings }, (_, r) => apronShade((r + 0.5) * s));
    for (let r = 1; r < shades.length; r++) expect(shades[r]!).toBeGreaterThan(shades[r - 1]!);
    expect(shades[0]!).toBeLessThan(0.8);
    expect(shades.at(-1)!).toBeGreaterThan(0.97);
    // The surround starts under the foot plate itself.
    const c = columns[0]!;
    expect(face.some((b) => Math.abs(b.x1 - b.x0 - COLUMN_FOOT.x) < 1e-9 && Math.abs((b.z0 + b.z1) / 2 - c.z) < 1e-9)).toBe(true);
  });

  it("lays nothing on a deck too narrow for a field", () => {
    const narrow = record([{ x0: -0.6, x1: 0.6, z0: -5, z1: 5 }], []);
    expect(narrow.paving).toEqual({ panels: 0, grout: 0, aprons: 0 });
    expect(narrow.boxes).toEqual([]);
  });
});

/**
 * kit.ts finishMaterial "paint" as the island kits draw it (day, outdoor, no PLATFORM_SUN so the sun term is a flat
 * 0.55), before distance haze: one vertical face's linear colour.
 */
function paintFace(hex: number, n: THREE.Vector3, light: number, wear: number): number[] {
  const col = new THREE.Color(hex), L = new THREE.Vector3(1, 0.36, -1.42).normalize();
  const ambient = [0.48, 0.5, 0.59], fill = [0.88, 0.79, 0.68], direct = [3.35, 1.89, 0.89].map((v) => v * 0.55);
  const k = (i: number) => ambient[i]! * (0.4 + 0.25 * n.y) + fill[i]! * light * (0.29 + 0.22 * n.y + 0.14 * Math.abs(n.z))
    + direct[i]! * Math.max(0, n.dot(L));
  return [col.r * k(0) * wear, col.g * k(1) * wear, col.b * k(2) * wear];
}

describe("Ikebukuro JR column exposure", () => {
  const sides = [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]].map(([x, y, z]) => new THREE.Vector3(x, y, z));
  // Brightest case: a bay crest, the 8 m island's edge glow on the panel's outer face (column 1.4 m off centre), full wear.
  const glow = Math.exp(-Math.abs(1.4 + 0.172 - 4 + 1.1) * 0.78);
  const worst = (hex: number) => Math.max(...sides.flatMap((n) => paintFace(hex, n, 0.56 + 0.27 + 0.51 * glow, 1.08)));

  it("lights the ivory panel as ivory, not a lantern", () => {
    expect(worst(0xe8e9dc)).toBeGreaterThan(1); // the rally's ivory clips here
    expect(worst(COLUMN_IVORY)).toBeLessThan(0.95);
    // The sun-facing face at an ordinary spot stays a warm light ivory.
    const [r, g, b] = paintFace(COLUMN_IVORY, sides[3]!, 0.56, 0.98) as [number, number, number];
    const lit = new THREE.Color().setRGB(r, g, b).getRGB({ r: 0, g: 0, b: 0 }, THREE.SRGBColorSpace);
    expect(Math.min(lit.r, lit.g, lit.b)).toBeGreaterThan(0.65);
    expect(lit.r - lit.b).toBeLessThan(0.2);
    expect(lit.r).toBeGreaterThan(lit.b);
  });
});

// The lane, built by path as the rail registry does (see astraIkebukuroRail.test.ts).
type LaneBuilder = (ctx: SceneContext, lane: RailLane, scene: { root: THREE.Object3D; walkable: THREE.Object3D[]; dispose(): void }) => {
  root: THREE.Object3D; walkable: THREE.Object3D[]; colliders?: THREE.Object3D[]; dispose(): void;
};
const JR_BUILDER = "../../../../stations/ikebukuro/scene/rail/jr.ts";
let buildJr: LaneBuilder;
const ink = new Proxy({}, { get: (_, key) => key === "measureText" ? () => ({ width: 10 })
  : key === "createRadialGradient" || key === "createLinearGradient" ? () => ({ addColorStop() {} }) : () => undefined, set: () => true });

beforeAll(async () => {
  buildJr = ((await import(/* @vite-ignore */ JR_BUILDER)) as { default: LaneBuilder }).default;
  vi.stubGlobal("document", { createElement: () => ({ width: 0, height: 0, getContext: () => ink }) });
});
afterAll(() => vi.unstubAllGlobals());

function buildLane(previewNext: boolean) {
  const read = (file: string) => JSON.parse(readFileSync(new URL(`../../../../stations/ikebukuro/gteki/${file}.json`, import.meta.url), "utf8"));
  const parsed = parseStationFiles(read("station"), read("graph"), read("pois"));
  if (!parsed.ok) throw new Error("Ikebukuro bundle failed to parse");
  const ctx = { THREE, bundle: railBundle(parsed.bundle), enuToRenderer: ({ x, y, z }) => [x, z, -y], previewNext } as SceneContext;
  const station = new THREE.Group();
  const chunk = buildJr(ctx, jr as unknown as RailLane, { root: new THREE.Group(), walkable: [], dispose() {} });
  station.add(chunk.root);
  return { station, chunk };
}

/** A builder colour quad (4 vertices from `v`) as written: DRESS_LAMP, with the face's bake or none. */
function lampQuad(color: ArrayLike<number>, v: number, shade: number): boolean {
  const lamp = new THREE.Color(DRESS_LAMP);
  return [1, shade].some((s) => [0, 1, 2, 3].every((c) => [lamp.r, lamp.g, lamp.b].every((l, ch) =>
    Math.abs(color[(v + c) * 3 + ch]! - Math.min(1, l * s)) < 1e-5)));
}

describe("Ikebukuro JR lane paving", () => {
  for (const previewNext of [true, false]) {
    it(`paves every non-rally island at the deck face, slabs dropped under it (previewNext ${previewNext})`, () => {
      const { station, chunk } = buildLane(previewNext);
      const deck = chunk.root.children.filter((o): o is THREE.Mesh => o instanceof THREE.Mesh && o.material instanceof THREE.MeshBasicMaterial
        && o.material.color.getHex() === JR_FLAT.deck && o.geometry.type !== "BoxGeometry");
      const islands = findIslands(deck.flatMap((m) => readBoxes(m.geometry, "deck") ?? []));
      const rally = chunk.root.children.filter((o) => o.name.startsWith("Yamanote")).map((o) => o.position);
      const paved = islands.filter((i) => !rally.some((p) => p.x > i.x0 && p.x < i.x1));

      const restore = dressIkebukuroRail(station)!;
      station.updateMatrixWorld(true);
      const stats = chunk.root.userData.astraIkebukuroRail as { paved: number; panels: number; aprons: number };
      expect(stats.paved).toBe(paved.length);
      expect(paved.length).toBe(previewNext ? 3 : 4);
      expect(stats.aprons).toBeGreaterThan(0);
      // Instance budget: about one panel per 0.54 m² of deck, shared by the island kits' existing paint draws.
      expect(stats.panels).toBeLessThan(paved.length * 2400);

      const m = new THREE.Matrix4(), unit = new THREE.Box3(new THREE.Vector3(-0.5, -0.5, -0.5), new THREE.Vector3(0.5, 0.5, 0.5));
      const paint = chunk.root.children.filter((o): o is THREE.InstancedMesh => o instanceof THREE.InstancedMesh && o.name === "JR · paint");
      for (const island of paved) {
        let atFace = 0;
        for (const mesh of paint) {
          for (let i = 0; i < mesh.count; i++) {
            mesh.getMatrixAt(i, m);
            const b = unit.clone().applyMatrix4(m.premultiply(mesh.matrixWorld));
            const cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2;
            if (cx < island.x0 || cx > island.x1 || cz < island.z0 || cz > island.z1 || Math.abs(b.max.y - island.top) > 1e-4) continue;
            atFace++;
            // Nothing slab-sized stays at the deck face: the face is panels (the widest run on under the edge band).
            expect((b.max.x - b.min.x) * (b.max.z - b.min.z)).toBeLessThan(1.2);
          }
        }
        expect(atFace).toBeGreaterThan(500);
      }
      restore();
      chunk.dispose();
    });

    it(`lights the builder's vertex-coloured dress and lamps, and restores it exactly (previewNext ${previewNext})`, () => {
      const { station, chunk } = buildLane(previewNext);
      const dressed = chunk.root.children.filter((o): o is THREE.Mesh => o instanceof THREE.Mesh && o.name in VERTEX_DRESS);
      expect(dressed.map((o) => o.name).sort()).toEqual(Object.keys(VERTEX_DRESS).sort());
      const before = dressed.map((o) => ({
        material: o.material, color: Float32Array.from(o.geometry.getAttribute("color").array),
        index: Array.from(o.geometry.index!.array), normal: o.geometry.getAttribute("normal") !== undefined,
      }));
      for (const [i, o] of dressed.entries()) {
        expect(o.material).toBeInstanceOf(THREE.MeshBasicMaterial);
        expect(before[i]!.normal).toBe(false);
      }

      const restore = dressIkebukuroRail(station)!;
      const stats = chunk.root.userData.astraIkebukuroRail as { litDress: number };
      expect(stats.litDress).toBe(dressed.length);
      const n = new THREE.Vector3();
      let cut = 0, lampQuads = 0;
      for (const [i, o] of dressed.entries()) {
        const g = o.geometry, was = before[i]!;
        // A lit MeshStandard the global skin converts, keeping the vertex colours.
        expect(o.material).toBeInstanceOf(THREE.MeshStandardMaterial);
        expect((o.material as THREE.MeshStandardMaterial).vertexColors).toBe(true);
        const normal = g.getAttribute("normal"), color = g.getAttribute("color");
        // Every drawn vertex keeps its own colour with only the face bake divided out.
        const count = Math.min(g.drawRange.count, g.index!.count), drawn = new Set(Array.from(g.index!.array).slice(0, count));
        let worst = 0;
        for (const v of drawn) {
          const s = bakedShade(n.fromBufferAttribute(normal, v));
          worst = Math.max(worst, ...[color.getX(v), color.getY(v), color.getZ(v)].map((c, ch) => Math.abs(c * s - was.color[v * 3 + ch]!)));
        }
        expect(worst).toBeLessThan(1e-6);
        // What left the draw range is exactly the lamp faces as built (two triangles per quad).
        const quads = new Set(Array.from(g.index!.array).slice(count).map((v) => Math.floor(v / 4)));
        for (const q of quads) expect(lampQuad(was.color, 4 * q, bakedShade(n.fromBufferAttribute(normal, 4 * q)))).toBe(true);
        cut += g.index!.count - count;
        if (VERTEX_DRESS[o.name]) {
          for (let q = 0; q < g.getAttribute("position").count / 4; q++) {
            if (lampQuad(was.color, 4 * q, bakedShade(n.fromBufferAttribute(normal, 4 * q)))) lampQuads++;
          }
        } else {
          // The guard is a collider: its index and draw range stay as built.
          expect(count).toBe(g.index!.count);
          expect(Array.from(g.index!.array)).toEqual(was.index);
        }
      }
      expect(cut).toBe(6 * lampQuads);
      expect(lampQuads).toBeGreaterThan(0);
      const lamps = chunk.root.children.find((o) => o.name === "jr-dress-lamps") as THREE.Mesh;
      expect(lamps.material).toBeInstanceOf(THREE.MeshStandardMaterial);
      expect((lamps.material as THREE.MeshStandardMaterial).emissive.equals(new THREE.Color(DRESS_LAMP))).toBe(true);
      expect(lamps.geometry.index!.count).toBe(cut);

      restore();
      for (const [i, o] of dressed.entries()) {
        const g = o.geometry, was = before[i]!;
        expect(o.material).toBe(was.material);
        const color = g.getAttribute("color").array;
        expect(color.length === was.color.length && was.color.every((c, k) => c === color[k])).toBe(true);
        expect(Array.from(g.index!.array)).toEqual(was.index);
        expect(g.getAttribute("normal")).toBeUndefined();
        expect([g.drawRange.start, g.drawRange.count]).toEqual([0, Infinity]);
      }
      expect(chunk.root.children.some((o) => o.name === "jr-dress-lamps")).toBe(false);
      // And dresses again from the restored state.
      const again = dressIkebukuroRail(station)!;
      expect((chunk.root.userData.astraIkebukuroRail as { litDress: number }).litDress).toBe(dressed.length);
      again();
      chunk.dispose();
    });
  }
});
