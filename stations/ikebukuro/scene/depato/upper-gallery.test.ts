// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
// Upper exhibit halls (2026-12-17 JST): candidate gating, source fidelity and per-counter fit inside the measured shells.
import { enuToRenderer } from "../../../../packages/geo/src/index.ts";
import type { SceneContext } from "@gteki/scene-api";
import { parseStationFiles } from "@gteki/schema";
import * as THREE from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import floorData from "../../data/depato-floors.json";
import graph from "../../gteki/graph.json";
import manifest from "../../gteki/station.json";
import pois from "../../gteki/pois.json";
import tenants from "../../gteki/tenants.json";
import { buildDepatoInterior } from "./interior.ts";
import { depatoDirectories, depatoFrontages, type DepatoLayout } from "./layout.ts";
import { ikebukuroDepatoLayouts, previewBundle } from "./pilot.ts";
import { upperGalleryPlan } from "./upper-gallery.ts";

type P = readonly [number, number];
type Rect = { x0: number; x1: number; z0: number; z1: number };
const SHELLS: Record<string, P[]> = {
  lower: [[-203.75, 83.75], [-203.75, 95.28], [-209, 95.28], [-209, 99.3], [-205.36, 103.89], [-206.94, 108], [-180.5, 108], [-180.5, 83.75]],
  upper: [[-188.5, 95], [-188.5, 104.5], [-192.44, 104.5], [-194.76, 110.5], [-170.75, 110.5], [-170.75, 95]],
  eslow: [[-172.75, -8], [-166.45, -8.75], [-166.99, -14.05], [-146.96, -16.09], [-146.7, -13.82], [-142.55, -14.2], [-142.75, -16.48], [-135.05, -17.3], [-133.43, 0.95], [-134.58, 2.1], [-171.22, 6.48]],
  esmid: [[-172.75, -8], [-166.45, -8.75], [-166.99, -14.05], [-146.96, -16.09], [-146.32, -9.98], [-136.12, -11], [-135.32, -2.68], [-133.78, -2.8], [-133.55, -0.31], [-144.58, 0.68], [-146.93, 3.56], [-171.22, 6.48]],
  eshigh: [[-172.75, -8], [-166.45, -8.75], [-166.99, -14.05], [-146.96, -16.09], [-146.32, -9.98], [-136.12, -11], [-135.45, -3.9], [-146.78, -2.84], [-146.32, 2.62], [-146.93, 3.56], [-171.22, 6.48]],
};
// [store, level, shell, bays placed]; every listing has a bay.
const CASES: [string, string, string, number][] = [
  ...[["2F", 13], ["3F", 21], ["4F", 23], ["5F", 20], ["6F", 13], ["7F", 17], ["8F", 24]].map(([l, n]) => ["lumine-ikebukuro", l, "lower", n] as [string, string, string, number]),
  ["lumine-ikebukuro", "9F", "upper", 8], ["lumine-ikebukuro", "10F", "upper", 11],
  ...[["2F", 3], ["3F", 1]].map(([l, n]) => ["esola-ikebukuro", l, "eslow", n] as [string, string, string, number]),
  ["esola-ikebukuro", "4F", "esmid", 2],
  ...[["5F", 5], ["6F", 6], ["7F", 3], ["8F", 3]].map(([l, n]) => ["esola-ikebukuro", l, "eshigh", n] as [string, string, string, number]),
];
const DISPLAY: Record<string, string> = {
  "NOSE SHOP": "beauty", "LE TALON": "accessories", "RAGTAG": "fashion", "STARBUCKS COFFEE": "dining", "ふりそでMODE WEDDING BOX": "fashion",
  "PLAZA": "neutral", "La Maison ensoleille table": "food", "Zoff": "accessories", "KALDI COFFEE FARM": "food", "ReFa": "beauty",
  "お直しコンシェルジュ　BIG MAMA": "neutral", "ドコモショップ": "neutral", "築地玉寿司": "dining", "KOMEHYO買取センター": "neutral",
  "ABC Cooking Studio": "neutral", "coca": "fashion", "HMV": "neutral", "Oh My Glasses TOKYO": "accessories", "本と珈琲 梟書茶房": "dining",
  "K-two": "neutral", "スーモカウンター": "neutral", "H¹T": "neutral",
};
const KIND: Record<string, string | undefined> = { fashion: "boutique", accessories: "accessories", beauty: "fragrance" };

const inside = (poly: readonly P[], x: number, z: number) => {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, az] = poly[i]!, [bx, bz] = poly[j]!;
    if ((az > z) !== (bz > z) && x < (bx - ax) * (z - az) / (bz - az) + ax) hit = !hit;
  }
  return hit;
};
const edgeDistance = (poly: readonly P[], x: number, z: number) => Math.min(...poly.map(([ax, az], i) => {
  const [bx, bz] = poly[(i + 1) % poly.length]!, dx = bx - ax, dz = bz - az;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(x - ax - t * dx, z - az - t * dz);
}));
/** The rect grown by m lies inside the shell: its outline sampled every ≤ 0.2 m, and no shell vertex inside it. */
const rectFits = (poly: readonly P[], { x0, x1, z0, z1 }: Rect, m: number) => {
  const [a, b, c, d] = [x0 - m, x1 + m, z0 - m, z1 + m], pts: P[] = [];
  const nx = Math.ceil((b - a) / 0.2), nz = Math.ceil((d - c) / 0.2);
  for (let i = 0; i <= nx; i++) pts.push([a + (b - a) * i / nx, c], [a + (b - a) * i / nx, d]);
  for (let i = 0; i <= nz; i++) pts.push([a, c + (d - c) * i / nz], [b, c + (d - c) * i / nz]);
  return pts.every(([x, z]) => inside(poly, x, z)) && !poly.some(([x, z]) => x > a && x < b && z > c && z < d);
};
const gap = (p: Rect, q: Rect) => Math.hypot(Math.max(0, q.x0 - p.x1, p.x0 - q.x1), Math.max(0, q.z0 - p.z1, p.z0 - q.z1));
const rectDistance = (r: Rect, x: number, z: number) => Math.hypot(Math.max(0, r.x0 - x, x - r.x1), Math.max(0, r.z0 - z, z - r.z1));

type Counter = ReturnType<typeof depatoFrontages>["counters"][number];
const portal = (c: Counter) => c.kind === "boutique" || c.kind === "accessories";
// Collider and display reach along the facing: portals −1.57…+0.51 m, showcases and counters ±0.55 m; 4 m along z.
const front = (c: Counter) => c.x + c.facing * (portal(c) ? 0.51 : 0.55);
const footprint = (c: Counter): Rect => {
  const [a, b] = [c.x - c.facing * (portal(c) ? 1.57 : 0.55), front(c)].sort((p, q) => p - q);
  return { x0: a!, x1: b!, z0: c.z - c.showcaseWidth! / 2, z1: c.z + c.showcaseWidth! / 2 };
};
const zone = (c: Counter): Rect => {
  const [a, b] = [front(c), front(c) + c.facing * 2.4].sort((p, q) => p - q);
  return { x0: a!, x1: b!, z0: c.z - c.showcaseWidth! / 2, z1: c.z + c.showcaseWidth! / 2 };
};

const station = () => {
  const s = parseStationFiles(manifest, graph, pois, tenants);
  if (!s.ok) throw new Error("Ikebukuro station files failed validation");
  return previewBundle(s.bundle);
};
const sourceRow = (id: string, level: string) => floorData.stores.find(s => s.id === id)!.floors.filter(f => f.level === level);
const base = (id: string) => ikebukuroDepatoLayouts().find(l => l.input.store.id === id)!;
const ordinal = (level: string) => Number(level.replace("F", ""));
const plan = (id: string, level: string) => {
  const p = upperGalleryPlan(id, level);
  if (!p) throw new Error(`No exhibit plan for ${id} ${level}`);
  return p;
};

describe("upper exhibit halls: gating and source", () => {
  it("plans each candidate from its one complete guide row, deep-copied, at the illustrated storey height", () => {
    const pristine = JSON.stringify(floorData);
    for (const [id, level, shell] of CASES) {
      const p = plan(id, level), [row] = sourceRow(id, level), b = base(id);
      expect(sourceRow(id, level)).toHaveLength(1);
      expect(row!.tenant_coverage).toBe("complete");
      expect(p.floors).toHaveLength(1);
      expect(p.floors[0]).toEqual(row);
      expect(p.floors[0]).not.toBe(row);
      expect(p.floors[0]!.tenants).not.toBe(row!.tenants);
      expect(p.floors[0]!.tenants[0]).not.toBe(row!.tenants[0]);
      expect(p.input.store.floors).toEqual([row]);
      expect([p.input.store.id, p.input.store.name, p.input.store.building, p.input.poiId, p.input.sourceId])
        .toEqual([b.input.store.id, b.input.store.name, b.input.store.building, b.input.poiId, b.input.sourceId]);
      expect(p.height(level)).toBeCloseTo(b.height("1F") + (ordinal(level) - 1) * 4.5, 9);
      expect(p.input.footprint).toEqual(SHELLS[shell]);
      expect(p.plate(level).footprint).toEqual(SHELLS[shell]);
      // Standalone: no door, flight, lift, bank, plate override, roof or slot data.
      expect(p.input.entrances).toEqual([]);
      for (const key of ["lift", "lifts", "tobuLift", "upperBank", "flights", "floorFootprint", "roof", "slotOrders", "mainAisleShowcases", "retailBays", "paidListings"] as const) {
        expect(p.input[key], key).toBeUndefined();
      }
      expect(Object.keys(p.input.floorTreatments!)).toEqual([level]);
    }
    expect(base("lumine-ikebukuro").height("1F")).toBe(31.85);
    expect(base("esola-ikebukuro").height("1F")).toBe(32.64);
    expect(JSON.stringify(floorData)).toBe(pristine);
  });

  it("returns a fresh plan each call, so edits to one never reach the source or the next plan", () => {
    const first = plan("lumine-ikebukuro", "8F"), clean = JSON.stringify(plan("lumine-ikebukuro", "8F").floors);
    first.floors[0]!.tenants.push({ ja: "検証用", en: "probe" });
    first.floors[0]!.label.ja = "検証用";
    first.input.store.name.ja = "検証用";
    expect(JSON.stringify(plan("lumine-ikebukuro", "8F").floors)).toBe(clean);
    expect(plan("lumine-ikebukuro", "8F").input.store.name.ja).toBe(base("lumine-ikebukuro").input.store.name.ja);
    expect(sourceRow("lumine-ikebukuro", "8F")[0]!.label.ja).not.toBe("検証用");
  });

  it("refuses every other store, level, alias and key", () => {
    const yes = new Set(CASES.map(([id, level]) => `${id} ${level}`));
    for (let n = 2; n <= 7; n++) yes.add(`seibu-ikebukuro ${n}F`);
    for (const wing of ["ikebukuro-parco", "ikebukuro-pparco"])
      for (let n = 2; n <= 8; n++) yes.add(`${wing} ${n}F`);
    for (const store of floorData.stores) for (const level of [...new Set(store.floors.map(f => f.level))]) {
      expect(upperGalleryPlan(store.id, level) !== null, `${store.id} ${level}`).toBe(yes.has(`${store.id} ${level}`));
    }
    const refused: [string, string][] = [
      ["esola-ikebukuro", "9F"], ["esola-ikebukuro", "1F"], ["esola-ikebukuro", "B1"], ["lumine-ikebukuro", "1F"], ["lumine-ikebukuro", "B1"],
      ["lumine-ikebukuro", "11F"], ["lumine-ikebukuro", "RF"], ["lumine-ikebukuro", "2f"], ["lumine-ikebukuro", " 2F"], ["lumine-ikebukuro", "２F"],
      ["lumine-ikebukuro", "F2"], ["lumine-ikebukuro", "02F"], ["lumine-ikebukuro", "2"], ["lumine-ikebukuro", ""], ["lumine", "2F"], ["esola", "2F"],
      ["LUMINE-IKEBUKURO", "2F"], ["lumine-ikebukuro ", "2F"], ["shop-ikb-lumine", "2F"], ["lumine-est-shinjuku", "2F"], ["seibu-ikebukuro", "8F"],
      ["tobu-ikebukuro", "2F"], ["ikebukuro-parco", "M2F"], ["ikebukuro-pparco", "9F"], ["__proto__", "2F"], ["lumine-ikebukuro", "__proto__"], ["constructor", "2F"],
      ["lumine-ikebukuro", "toString"], ["hasOwnProperty", "hasOwnProperty"],
    ];
    for (const [id, level] of refused) expect(upperGalleryPlan(id, level), `${id} ${level}`).toBeNull();
  });
});

describe("upper exhibit halls: source rows that must not plan", () => {
  afterEach(() => { vi.doUnmock("../../data/depato-floors.json"); vi.resetModules(); });
  it("refuses a repeated, partial, unknown-coverage, empty or missing row and still plans the untouched ones", async () => {
    const data = structuredClone(floorData) as unknown as { stores: { id: string; floors: { level: string; tenant_coverage?: string; tenants: unknown[] }[] }[] };
    const lumine = data.stores.find(s => s.id === "lumine-ikebukuro")!, esola = data.stores.find(s => s.id === "esola-ikebukuro")!;
    lumine.floors.push(structuredClone(lumine.floors.find(f => f.level === "5F")!));
    lumine.floors.find(f => f.level === "9F")!.tenant_coverage = "partial";
    delete lumine.floors.find(f => f.level === "3F")!.tenant_coverage;
    lumine.floors.splice(lumine.floors.findIndex(f => f.level === "7F"), 1);
    esola.floors.find(f => f.level === "4F")!.tenants = [];
    esola.floors.find(f => f.level === "6F")!.tenant_coverage = "partial";
    vi.resetModules();
    vi.doMock("../../data/depato-floors.json", () => ({ default: data }));
    const mocked = (await import("./upper-gallery.ts")).upperGalleryPlan;
    for (const [id, level] of [["lumine-ikebukuro", "5F"], ["lumine-ikebukuro", "9F"], ["lumine-ikebukuro", "3F"], ["lumine-ikebukuro", "7F"],
      ["esola-ikebukuro", "4F"], ["esola-ikebukuro", "6F"]] as const) expect(mocked(id, level), `${id} ${level}`).toBeNull();
    for (const [id, level] of [["lumine-ikebukuro", "2F"], ["lumine-ikebukuro", "10F"], ["esola-ikebukuro", "2F"], ["esola-ikebukuro", "8F"]] as const) {
      expect(mocked(id, level)?.floors[0]?.level, `${id} ${level}`).toBe(level);
    }
  });
});

describe("upper exhibit halls: floor geometry and counters", () => {
  const bundle = station();
  const ctx = { THREE, bundle, enuToRenderer, quality: "low" } as SceneContext;
  const directoriesOf = (p: DepatoLayout, level: string) => depatoDirectories(ctx, p, level,
    [p.stair.from - 2, p.stair.to + 2].map((z, i) => ({ x: p.aisleX - 3, z: z - (i ? -1 : 1) * 0.055, yaw: i ? Math.PI : 0 }))).directories;

  it.each(CASES)("%s %s fits every listed counter, its aisle and a camera stand-off inside the %s shell", (id, level, shell, placed) => {
    const p = plan(id, level), poly = SHELLS[shell]!, floor = p.floors[0]!;
    const { counters, capacity } = depatoFrontages(p, floor, bundle, [], () => true);
    expect(counters.map(c => c.listing)).toEqual([...Array(placed).keys()]);
    expect(capacity.gap).toBe(floor.tenants.length - placed);
    expect(capacity.incomplete).toBe(false);
    const feet = counters.map(footprint);
    const directories = directoriesOf(p, level).map(({ bounds: { min, max } }) => ({ x0: min.x, x1: max.x, z0: min.z, z1: max.z }));
    counters.forEach((c, i) => {
      const name = floor.tenants[c.listing!]!.ja, label = `${level} ${name}`;
      expect(Math.abs(c.facing), label).toBe(1);
      expect(c.showcaseWidth, label).toBe(4);
      expect(c.display, label).toBeDefined();
      if (DISPLAY[name]) expect(c.display, label).toBe(DISPLAY[name]);
      expect(c.kind, label).toBe(KIND[c.display!]);
      // Footprint clear of the 0.16 m perimeter wall, other counters and both framed directories.
      expect(rectFits(poly, feet[i]!, 0.25), `${label} footprint`).toBe(true);
      feet.forEach((f, j) => { if (j !== i) expect(gap(feet[i]!, f), `${label} vs ${floor.tenants[counters[j]!.listing!]!.ja}`).toBeGreaterThanOrEqual(0.05); });
      for (const d of directories) expect(gap(feet[i]!, d), `${label} vs directory`).toBeGreaterThan(0.2);
      // A 2.4 m public aisle along the whole front, then an eye point a step clear of walls and counters.
      expect(rectFits(poly, zone(c), 0.25), `${label} aisle`).toBe(true);
      feet.forEach((f, j) => { if (j !== i) expect(gap(zone(c), f), `${label} aisle`).toBeGreaterThan(0); });
      const eye = [front(c) + c.facing * 1.4, c.z] as const;
      expect(edgeDistance(poly, ...eye), `${label} eye`).toBeGreaterThanOrEqual(0.66);
      for (const f of [...feet, ...directories]) expect(rectDistance(f, ...eye), `${label} eye`).toBeGreaterThanOrEqual(0.5);
    });
    // The interior viewer's first standing seed (plate centre) lies in the shell.
    const xs = poly.map(q => q[0]), zs = poly.map(q => q[1]);
    expect(p.contains([(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...zs) + Math.max(...zs)) / 2])).toBe(true);
  });

  it("LUMINE 10F adds its eleventh bay clear on all four sides", () => {
    const p = plan("lumine-ikebukuro", "10F");
    const feet = depatoFrontages(p, p.floors[0]!, bundle, [], () => true).counters.map(footprint), last = feet[10]!;
    expect(rectFits(SHELLS.upper!, last, 1.4)).toBe(true);
    for (const f of feet.slice(0, 10)) expect(gap(last, f)).toBeGreaterThanOrEqual(2);
  });

  it.each(CASES)("%s %s builds one walled room with no connector and a standable eye before every counter", (id, level) => {
    const p = plan(id, level), y = p.height(level);
    const interior = buildDepatoInterior(ctx, p);
    try {
      expect(interior.walkable).toHaveLength(1);
      expect(interior.connectorRoot.children).toHaveLength(0);
      expect(interior.cameraBlockers).toHaveLength(0);
      const ray = new THREE.Raycaster(), o = new THREE.Vector3(), d = new THREE.Vector3();
      const { counters } = depatoFrontages(p, p.floors[0]!, bundle, [], () => true);
      for (const c of counters) {
        const label = `${level} ${p.floors[0]!.tenants[c.listing!]!.ja}`, ex = front(c) + c.facing * 1.4;
        ray.set(o.set(ex, y + 1, c.z), d.set(0, -1, 0)); ray.far = 1.4;
        expect(ray.intersectObjects(interior.walkable, false)[0]?.point.y, `${label} floor`).toBeCloseTo(y, 3);
        for (const h of [0.45, 1.58]) for (let k = 0; k < 8; k++) {
          ray.set(o.set(ex, y + h, c.z), d.set(-Math.sin(k * Math.PI / 4), 0, -Math.cos(k * Math.PI / 4))); ray.far = 0.5;
          expect(ray.intersectObjects(interior.colliders, false), `${label} clear at ${h} m, heading ${k}`).toEqual([]);
        }
      }
      if (level === "2F" || level === "9F" || (id === "esola-ikebukuro" && level === "4F")) {
        interior.setAvatar({ x: front(counters[0]!) + counters[0]!.facing * 1.4, y, z: counters[0]!.z });
        interior.update(new THREE.PerspectiveCamera());
        expect(interior.root.children.length, "loads").toBeGreaterThan(0);
      }
    } finally { interior.dispose(); }
  });
});
