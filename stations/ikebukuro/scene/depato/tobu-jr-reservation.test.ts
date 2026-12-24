// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { WALKER_BODY, type SceneContext } from "@gteki/scene-api";
import { parseStationFiles } from "@gteki/schema";
import * as THREE from "three";
import { expect, it } from "vitest";
import graph from "../../gteki/graph.json";
import pois from "../../gteki/pois.json";
import manifest from "../../gteki/station.json";
import tenants from "../../gteki/tenants.json";
import rollout from "../../data/depato-rollout.json";
import lane from "../../data/rail/jr.json";
import type { PlanPoint } from "./layout.ts";
import { ikebukuroDepatoLayouts, previewBundle } from "./pilot.ts";
import { buildTobuInterior } from "./tobu-interior.ts";
import { TOBU_JR_LEVEL, tobuJrReservation } from "./tobu-jr-reservation.ts";

// Exact station ENU (x east, y north, z up) → renderer (x, z, -y); vitest cannot resolve @gteki/geo here.
const enuToRenderer = ({ x, y, z }: { x: number; y: number; z: number }): [number, number, number] => [x, z, -y];

// 2026-12-16 JST. All 16 Metropolitan gate ⇄ platform walks crossed Tobu's 2F east perimeter wall at ENU
// (-77.51, 17, 37.50). The deck now runs through a walled notch, so these checks use the built physics.
const station = parseStationFiles(manifest, graph, pois, tenants);
if (!station.ok) throw new Error("Ikebukuro station files failed validation");
const plan = ikebukuroDepatoLayouts().find(layout => layout.input.store.id === "tobu-ikebukuro")!;
const ctx = { THREE, bundle: previewBundle(station.bundle), enuToRenderer, quality: "low", previewNext: true } as SceneContext;
const interior = buildTobuInterior(ctx, plan);
const footprint = rollout.stores.find(store => store.id === "tobu-ikebukuro")!.footprint as PlanPoint[];
const jr = tobuJrReservation(footprint);
const y2 = plan.height(TOBU_JR_LEVEL);

type Lane = { waypoints: { id: string; position: number[] }[]; gates: { id: string; position?: number[] }[];
  connectors: { from: string; to: string; kind: string; via?: number[][] }[] };
const data = lane as unknown as Lane;
const pos = (id: string) => (data.waypoints.find(w => w.id === id)?.position ?? data.gates.find(g => g.id === id)!.position)!;
const walk = (from: string, to: string) => [pos(from), ...(data.connectors.find(c => c.from === from && c.to === to)!.via ?? []), pos(to)];
const segments = [
  walk("jr-metropolitan-public-stair-top", "jr-metropolitan-public"),
  walk("jr-metropolitan-public", "jr-metropolitan-paid"),
  ...data.connectors.filter(c => c.from === "jr-metropolitan-paid" && c.kind === "walk").map(c => walk(c.from, c.to)),
].flatMap(line => line.slice(1).map((b, i) => [line[i]!, b] as const));
const v = (x: number, y: number, z: number) => new THREE.Vector3(...enuToRenderer({ x, y, z }));
const caster = new THREE.Raycaster();
const hits = (meshes: THREE.Object3D[], from: THREE.Vector3, to: THREE.Vector3) => {
  const direction = to.clone().sub(from);
  caster.set(from, direction.clone().normalize());
  caster.near = 0;
  caster.far = direction.length();
  return caster.intersectObjects(meshes, false);
};
const edgeDistance = ([x, z]: PlanPoint) => Math.min(...jr.outline.map((a, i) => {
  const b = jr.outline[(i + 1) % jr.outline.length]!, dx = b[0] - a[0], dz = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(x - a[0] - t * dx, z - a[1] - t * dz);
}));

it("cuts the notch into Tobu 2F only and keeps every PLATEAU vertex", () => {
  expect(plan.plate(TOBU_JR_LEVEL).footprint).toEqual(jr.plate);
  for (const level of ["1F", "3F", "8F"]) expect(plan.plate(level).footprint, level).toEqual(footprint);
  expect(jr.plate.filter(p => footprint.some(q => q[0] === p[0] && q[1] === p[1]))).toEqual(footprint);
  expect(jr.plate).toHaveLength(footprint.length + jr.outline.length);
});

it("opens the Metropolitan deck walk through Tobu's 2F shell across the deck width", () => {
  const blocked: string[] = [];
  for (const [a, b] of segments) {
    const length = Math.hypot(b[0]! - a[0]!, b[1]! - a[1]!), ux = (b[0]! - a[0]!) / length, uy = (b[1]! - a[1]!) / length;
    for (const side of [-1.3, 0, 1.3]) for (const lift of [0.25, 1, WALKER_BODY.bodyTopM - 0.05]) {
      const from = v(a[0]! - uy * side, a[1]! + ux * side, a[2]! + lift), to = v(b[0]! - uy * side, b[1]! + ux * side, b[2]! + lift);
      if (hits(interior.colliders, from, to).length) blocked.push(`${a} → ${b} side ${side} +${lift}`);
    }
  }
  expect(blocked).toEqual([]);
});

it("keeps the 2F walls and slab off a walker climbing the public stair into the deck", () => {
  const [x, by, bz] = pos("jr-metropolitan-public-stair-bottom") as [number, number, number];
  const [, ty, tz] = pos("jr-metropolitan-public-stair-top") as [number, number, number];
  const count = Math.ceil((tz - bz) / 0.18), blocked: string[] = [], slab: string[] = [];
  let checked = 0;
  for (let y = by + 0.125; y < ty; y += 0.25) {
    const feet = bz + Math.ceil((y - by) / (ty - by) * count) * (tz - bz) / count;
    if (feet + WALKER_BODY.bodyTopM < y2 - 0.5) continue;
    checked++;
    for (const lift of [0.25, 1, WALKER_BODY.bodyTopM - 0.05]) for (const [dx, dy] of [[0, 0.5], [1, 0], [-1, 0]] as const) {
      if (hits(interior.colliders, v(x, y, feet + lift), v(x + dx, y + dy, feet + lift)).length) blocked.push(`y ${y} +${lift} toward ${dx},${dy}`);
    }
    // Where the walker's body spans the 2F floor plane, no slab may cross the stair.
    if (feet < y2 && feet + WALKER_BODY.bodyTopM > y2) for (const side of [-1.3, 0, 1.3]) {
      if (hits(interior.walkable, v(x + side, y, y2 + 0.05), v(x + side, y, y2 - 0.05)).length) slab.push(`y ${y} side ${side}`);
    }
  }
  expect(checked).toBeGreaterThan(10);
  expect(blocked).toEqual([]);
  expect(slab).toEqual([]);
});

it("walls the channel off from retail on every side except the crossed perimeter edge", () => {
  const open: string[] = [];
  for (let i = 0; i + 1 < jr.outline.length; i++) {
    const a = jr.outline[i]!, b = jr.outline[i + 1]!, length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const ux = (b[0] - a[0]) / length, uz = (b[1] - a[1]) / length;
    const into = jr.inside([(a[0] + b[0]) / 2 - uz * 0.3, (a[1] + b[1]) / 2 + ux * 0.3]) ? 1 : -1;
    const nx = -uz * into, nz = ux * into;
    for (let s = 0.25; s < length - 0.1; s += 0.5) for (const lift of [0.5, 2.5]) {
      const px = a[0] + ux * s, pz = a[1] + uz * s;
      const channel = new THREE.Vector3(px + nx * 0.4, y2 + lift, pz + nz * 0.4);
      const retail = new THREE.Vector3(px - nx * 0.4, y2 + lift, pz - nz * 0.4);
      if (!hits(interior.colliders, channel, retail).length) open.push(`channel → retail at ${px.toFixed(2)},${pz.toFixed(2)} +${lift}`);
      if (!hits(interior.colliders, retail, channel).length) open.push(`retail → channel at ${px.toFixed(2)},${pz.toFixed(2)} +${lift}`);
    }
  }
  // The rest of the crossed east wall still stands on both sides of the mouth.
  const first = jr.outline[0]!, last = jr.outline.at(-1)!, length = Math.hypot(last[0] - first[0], last[1] - first[1]);
  const ux = (last[0] - first[0]) / length, uz = (last[1] - first[1]) / length;
  const into = plan.plate("1F").contains([(first[0] + last[0]) / 2 - uz * 0.5, (first[1] + last[1]) / 2 + ux * 0.5]) ? 1 : -1;
  for (const [px, pz] of [[first[0] - ux, first[1] - uz], [last[0] + ux, last[1] + uz]] as const) {
    const inside = new THREE.Vector3(px - uz * into * 0.4, y2 + 1, pz + ux * into * 0.4);
    const outside = new THREE.Vector3(px + uz * into * 0.4, y2 + 1, pz - ux * into * 0.4);
    if (!hits(interior.colliders, inside, outside).length) open.push(`east perimeter at ${px.toFixed(2)},${pz.toFixed(2)}`);
  }
  expect(open).toEqual([]);
});

it("floors the channel under the deck edges and gate posts, outside the retail plate", () => {
  const retail = plan.plate(TOBU_JR_LEVEL), unsupported: string[] = [], inRetail: string[] = [];
  const probe = (x: number, y: number, what: string) => {
    const point: PlanPoint = [x, -y];
    if (!jr.inside(point)) return;
    if (retail.contains(point)) inRetail.push(what);
    const floor = hits(interior.walkable, v(x, y, y2 + 0.3), v(x, y, y2 - 0.3));
    if (!floor.some(hit => Math.abs(hit.point.y - y2) < 0.01)) unsupported.push(what);
  };
  for (const [a, b] of segments) {
    const length = Math.hypot(b[0]! - a[0]!, b[1]! - a[1]!), ux = (b[0]! - a[0]!) / length, uy = (b[1]! - a[1]!) / length;
    for (let s = 0.25; s < length; s += 0.5) for (const side of [-1.35, 1.35]) {
      probe(a[0]! + ux * s - uy * side, a[1]! + uy * s + ux * side, `${a} → ${b} at ${s} side ${side}`);
    }
  }
  const [gx, gy] = pos("jr-metropolitan-public") as [number, number];
  for (const offset of [-1.75, -1.6, 1.6, 1.75]) probe(gx + 3, gy + offset, `gate post or sign at ${offset}`);
  expect(inRetail).toEqual([]);
  expect(unsupported).toEqual([]);
});

it("keeps 2F counters and fixtures out of the channel", () => {
  expect(plan.plate(TOBU_JR_LEVEL).counters.filter(([x, z]) => jr.overlaps(x - 0.55, x + 0.55, z - 2, z + 2))).toEqual([]);
  const intruders: number[] = [];
  interior.colliders.forEach((mesh, i) => {
    const p = mesh.geometry.getAttribute("position");
    for (let k = 0; k < p.count; k++) {
      const point: PlanPoint = [p.getX(k), p.getZ(k)];
      if (p.getY(k) > y2 + 0.05 && p.getY(k) < y2 + 2.5 && jr.inside(point) && edgeDistance(point) > 0.1) { intruders.push(i); break; }
    }
  });
  expect(intruders).toEqual([]);
});

it("counts the reserved deck as station, not store", () => {
  const [gx, gy, gz] = pos("jr-metropolitan-paid") as [number, number, number];
  const deck = new THREE.Vector3(...enuToRenderer({ x: gx + 3, y: gy, z: gz }));
  expect(jr.inside([deck.x, deck.z])).toBe(true);
  expect(interior.occupies(deck)).toBe(false);
  expect(interior.occupies({ x: deck.x, y: plan.height("1F"), z: deck.z })).toBe(true);
  expect(interior.occupies({ x: deck.x, y: plan.height("3F"), z: deck.z })).toBe(true);
  expect(interior.occupies({ x: deck.x, y: y2, z: deck.z - 8 })).toBe(true);
});

// 2026-12-16 JST. Below the deck the same flight climbed into Tobu 1F's slab (32.41 m) at ENU y≈3.9–5.2: a 0.48 m
// step up on the way up and support in mid-air on the way down. The flight now runs in a walled 1F stairwell.
it("walls the Metropolitan stair through Tobu 1F: clear treads, closed flanks, open retail aisles", () => {
  const below = plan.floors[plan.floors.findIndex(f => f.level === TOBU_JR_LEVEL) - 1]!.level, y1 = plan.height(below);
  expect(below).toBe("1F");
  const well = jr.stairwell(y1, y1 + 3.8, y2), { x0, x1, z0, z1 } = well.box; // 1F accessories: 3.8 m clear
  const [sx, by, bz] = pos("jr-metropolitan-public-stair-bottom") as [number, number, number];
  const [, ty, tz] = pos("jr-metropolitan-public-stair-top") as [number, number, number];
  const count = Math.ceil((tz - bz) / 0.18), body = [0.25, 1, WALKER_BODY.bodyTopM - 0.05], problems: string[] = [];
  // Ascent and descent: no store floor within a step down or a body height of a tread, no store wall inside the
  // treads, and below 2F no store collider over the head anywhere within the walker's radius.
  for (let y = by + 0.125; y < ty; y += 0.25) {
    const feet = bz + Math.ceil((y - by) / (ty - by) * count) * (tz - bz) / count;
    for (const dx of [-1.3, 0, 1.3]) {
      if (hits(interior.walkable, v(sx + dx, y, feet + WALKER_BODY.bodyTopM), v(sx + dx, y, feet - WALKER_BODY.stepDownM)).length) problems.push(`store floor at y ${y} side ${dx}`);
    }
    for (const lift of body) for (const [dx, dy] of [[1.3, 0], [-1.3, 0], [0, 0.5]] as const) {
      if (hits(interior.colliders, v(sx, y, feet + lift), v(sx + dx, y + dy, feet + lift)).length) problems.push(`wall at y ${y} +${lift} toward ${dx},${dy}`);
    }
    if (feet + WALKER_BODY.bodyTopM < y2 - 0.05) for (const dx of [-1, 0, 1]) for (const dy of [-0.3, 0, 0.3]) {
      const at = (lift: number) => v(sx + dx, y + dy, feet + lift);
      if (hits(interior.colliders, at(WALKER_BODY.bodyBottomM), at(WALKER_BODY.bodyTopM)).length) problems.push(`overhead at y ${y} near ${dx},${dy}`);
    }
  }
  // Flanks: every well edge closed from the stair to the shop floor and back; the sides also one step below 1F.
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  ([[[x0, z0], [x0, z1]], [[x1, z0], [x1, z1]], [[x0, z0], [x1, z0]], [[x0, z1], [x1, z1]]] as const).forEach(([a, b], edge) => {
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / length, uz = (b[1] - a[1]) / length;
    for (let s = 0.25; s < length - 0.1; s += 0.5) for (const lift of edge < 2 ? [-0.3, 0.5, 1.5, 2.5, 3.5] : [0.5, 1.5, 2.5, 3.5]) {
      const px = a[0] + ux * s, pz = a[1] + uz * s, nx = Math.sign(cx - px) * Math.abs(uz), nz = Math.sign(cz - pz) * Math.abs(ux);
      const stair = new THREE.Vector3(px + nx * 0.4, y1 + lift, pz + nz * 0.4), shop = new THREE.Vector3(px - nx * 0.4, y1 + lift, pz - nz * 0.4);
      if (!hits(interior.colliders, stair, shop).length || !hits(interior.colliders, shop, stair).length) problems.push(`open edge ${edge} at ${px.toFixed(2)},${pz.toFixed(2)} +${lift}`);
    }
  });
  // Retail: floored, unobstructed aisles on both sides of the well, and the door → x=-104 → escalator route clear of it.
  for (const x of [x0 - 1, x1 + 1]) {
    for (let z = z0 - 1; z <= z1 + 1; z += 0.5) {
      const floor = hits(interior.walkable, new THREE.Vector3(x, y1 + 0.3, z), new THREE.Vector3(x, y1 - 0.3, z));
      if (!floor.some(hit => Math.abs(hit.point.y - y1) < 0.01)) problems.push(`no aisle floor at ${x.toFixed(2)},${z.toFixed(2)}`);
    }
    for (const lift of body) if (hits(interior.colliders, new THREE.Vector3(x, y1 + lift, z1 + 1), new THREE.Vector3(x, y1 + lift, z0 - 1)).length) problems.push(`aisle at x ${x.toFixed(2)} blocked +${lift}`);
  }
  const route = ["door0", "inside0", "approach0", "bypass"].map(part => {
    const { x, y, z } = ctx.bundle.nodes.find(n => n.id === `depato-tobu-ikebukuro-1F-${part}`)!.position;
    return v(x, y, z!);
  });
  route.slice(1).forEach((b, i) => {
    const a = route[i]!, r = WALKER_BODY.radiusM;
    if (well.overlaps(Math.min(a.x, b.x) - r, Math.max(a.x, b.x) + r, Math.min(a.z, b.z) - r, Math.max(a.z, b.z) + r)) problems.push(`route leg ${i} reaches the well`);
    for (const lift of body) if (hits(interior.colliders, a.clone().setY(y1 + lift), b.clone().setY(y1 + lift)).length) problems.push(`route leg ${i} blocked +${lift}`);
  });
  expect(problems).toEqual([]);
  // The stair in its well is station; the aisle beside it and the 2F sales floor over its foot stay store.
  expect(interior.occupies(v(sx, 8, bz + (8 - by) / (ty - by) * (tz - bz)))).toBe(false);
  expect(interior.occupies({ x: x0 - 1, y: y1, z: cz })).toBe(true);
  expect(interior.occupies({ x: sx, y: y2, z: cz })).toBe(true);
  expect(() => jr.stairwell(y2, y2 + 3.8, y2 + 4.5)).toThrow(/no longer climbs/);
});

it("refuses a plate or footprint that would leave the deck unwalled", () => {
  const unnotched = { ...plan, plate: (level: string) => plan.plate(level === TOBU_JR_LEVEL ? "1F" : level) };
  expect(() => buildTobuInterior(ctx, unnotched)).toThrow(/lacks the JR Metropolitan deck notch/);
  expect(() => tobuJrReservation([[-105.5, -147.5], [-65, -147.5], [-65, -124], [-105.5, -124]])).toThrow(/no longer crosses/);
  // An east bay that ends between the deck edges would cut a second perimeter edge.
  expect(() => tobuJrReservation([[-120, -50], [-80, -50], [-80, -16], [-120, -16]])).toThrow(/one perimeter edge/);
});
