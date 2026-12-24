// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
// Department-store browsers (2026-12-16 JST): one staged shopper per safe counter stretch, on the counter-side lane the
// crowd always used, spaced apart and clear of circulation. They pause at the display and never leave their stretch.
// With `keepPresence` (Tobu), a floor where no lane fits keeps a standing window shopper at a real counter instead.
import type * as T from "three";
import type { StationBundle } from "@gteki/schema";
import { contactShadow } from "../../../../apps/web/src/explorer/contactShadow.ts";
import { buildCrowd } from "../crowd.ts";
import type { DepatoLayout, PlanPoint } from "./layout.ts";

export type Box = { x0: number; x1: number; z0: number; z1: number };
/**
 * A lane piece in renderer plan (x, z) at floor height y, parallel to its counter's face; the display is at -facing in x.
 * z0 === z1 is a standing window shopper, who looks along `view` (crowd heading) at the nearest point of the counter.
 */
export type Stretch = { id: string; counter: number; x: number; z0: number; z1: number; facing: number; y: number; view?: number };
type Segment = readonly [PlanPoint, PlanPoint];
type Contact = T.Mesh<T.PlaneGeometry, T.MeshBasicMaterial>;

/**
 * Body radius, centre-to-centre spacing between shoppers, lane offset and half-length (the crowd's existing counter
 * lanes), shortest stretch, guide clearance (layout.ts reserves walk edges by the same 1.2 m), scan step and turn time;
 * the old lanes' ±0.2 m side offsets and the kit counter's half depth (the lane's clearance from the display face).
 */
export const SHOPPER = {
  radiusM: 0.3, gapM: 1.5, laneM: 1.3, halfM: 1.3, minM: 0.6, guideM: 1.2, stepM: 0.1, turnS: 0.6, shiftM: 0.2, counterM: 0.55,
} as const;

const boxGap = (b: Box, x: number, z: number) => Math.hypot(Math.max(b.x0 - x, 0, x - b.x1), Math.max(b.z0 - z, 0, z - b.z1));
const segmentGap = ([a, b]: Segment, x: number, z: number) => {
  const dx = b[0] - a[0], dz = b[1] - a[1], l = dx * dx + dz * dz;
  const t = l ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l)) : 0;
  return Math.hypot(x - a[0] - t * dx, z - a[1] - t * dz);
};
/** Closest approach of two stretches: every position on one stays this far from every position on the other. */
export const stretchGap = (a: Stretch, b: Stretch) => Math.hypot(a.x - b.x, Math.max(0, a.z0 - b.z1, b.z0 - a.z1));
export const boxOf = (points: readonly PlanPoint[], pad = 0): Box => ({
  x0: Math.min(...points.map(p => p[0])) - pad, x1: Math.max(...points.map(p => p[0])) + pad,
  z0: Math.min(...points.map(p => p[1])) - pad, z1: Math.max(...points.map(p => p[1])) + pad,
});
export const inBox = (b: Box | undefined, x: number, z: number) => Boolean(b) && x >= b!.x0 && x <= b!.x1 && z >= b!.z0 && z <= b!.z1;

/** Plan boxes of the colliders between this floor and head height. Shells wider than 6 m both ways are left to `supports`. */
export function colliderBoxes(colliders: readonly T.Mesh[], y: number): Box[] {
  return colliders.flatMap(({ geometry: g }) => {
    if (!g.boundingBox) g.computeBoundingBox();
    const { min, max } = g.boundingBox!;
    return max.y > y + 0.05 && min.y < y + 1.8 && (max.x - min.x <= 6 || max.z - min.z <= 6)
      ? [{ x0: min.x, x1: max.x, z0: min.z, z1: max.z }] : [];
  });
}

/** The circulation layout.ts keeps free of counters: this floor's preview walk edges and the escalator banks it lands on. */
export function retailReservations(plan: DepatoLayout, level: string, bundle?: Pick<StationBundle, "nodes" | "edges">) {
  const prefix = `depato-${plan.input.store.id}-${level}-`;
  const nodes = new Map((bundle?.nodes ?? []).filter(n => n.id.startsWith(prefix)).map(n => [n.id, n.position]));
  const corridors: Segment[] = (bundle?.edges ?? []).flatMap(e => {
    const a = nodes.get(e.from), b = nodes.get(e.to);
    return e.mode === "walk" && a && b ? [[[a.x, -a.y], [b.x, -b.y]] as Segment] : [];
  });
  const previous = plan.floors[plan.floors.findIndex(f => f.level === level) - 1];
  const banks = new Set([plan.bank(level), ...(previous ? [plan.bank(previous.level)] : [])]);
  const reserved: Box[] = [...banks].map(({ x, from, to }) => ({ x0: x - 6, x1: x + 4.8, z0: from - 5, z1: to + 4 }));
  return { corridors, reserved };
}

/**
 * Deterministic: counters in their given order, at most `cap`. A counter is a candidate only where the crowd lane was
 * before (more than 6 m off the main aisle, both full-length ends inside the plate), so no floor gains shoppers. Its
 * stretch is the contiguous safe part of that lane around the counter: on flat support, clear of colliders, reserved
 * circulation and `blocked` areas by a body radius. A stretch closer than `gapM` to a kept one, on the same lane or
 * across the aisle, is dropped, so two shoppers can never meet.
 *
 * `keepPresence` only acts when that gives the floor nobody (Tobu's tower plates, where the counters stand at the
 * escalator-bank reservation and its walk loop). Each counter, same order, cap, gaps and safety, then tries: the longest
 * safe walkable run (≥ minM) on its 1.3 m lane or the ±0.2 m side lanes, with no full-length endpoint rule; else a
 * standing window shopper in the middle of the first lane's shorter run; else one at either end of its own collider body,
 * the lanes' face clearance out. Floors that already have shoppers are unchanged.
 */
export function retailStretches(o: {
  counters: readonly { x: number; z: number; facing: number }[]; aisleX: number; y: number; cap: number;
  contains(point: PlanPoint): boolean;
  supports(x: number, z: number): boolean;
  obstacles: readonly Box[]; reserved: readonly Box[]; corridors: readonly Segment[];
  blocked?(x0: number, x1: number, z0: number, z1: number): boolean;
  keepPresence?: boolean;
}): Stretch[] {
  const { radiusM: r, laneM, halfM, stepM, minM, gapM, guideM, shiftM, counterM } = SHOPPER;
  const ring = Array.from({ length: 8 }, (_, k) => [Math.cos(k * Math.PI / 4) * r, Math.sin(k * Math.PI / 4) * r] as const);
  const safe = (x: number, z: number) => o.supports(x, z) && ring.every(([dx, dz]) => o.supports(x + dx, z + dz)) &&
    o.obstacles.every(b => boxGap(b, x, z) >= r) && o.reserved.every(b => boxGap(b, x, z) >= r) &&
    o.corridors.every(s => segmentGap(s, x, z) >= guideM + r) && !o.blocked?.(x - r, x + r, z - r, z + r);
  const out: Stretch[] = [], steps = Math.round(halfM / stepM);
  o.counters.forEach(({ x, z, facing }, counter) => {
    if (out.length >= o.cap || Math.abs(x - o.aisleX) <= 6) return;
    const px = x + facing * laneM;
    if (!o.contains([px, z - halfM]) || !o.contains([px, z + halfM]) || !safe(px, z)) return;
    let z0 = z, z1 = z;
    for (let k = 1; k <= steps && safe(px, z - k * stepM); k++) z0 = z - k * stepM;
    for (let k = 1; k <= steps && safe(px, z + k * stepM); k++) z1 = z + k * stepM;
    const s: Stretch = { id: `retail-${counter}`, counter, x: px, z0, z1, facing, y: o.y };
    if (z1 - z0 >= minM - 1e-9 && out.every(t => stretchGap(s, t) >= gapM)) out.push(s);
  });
  if (out.length || !o.keepPresence) return out;
  const fits = (x: number, z: number) => o.contains([x, z]) && safe(x, z), lanes = [laneM, laneM - shiftM, laneM + shiftM];
  o.counters.forEach(({ x, z, facing }, counter) => {
    if (out.length >= o.cap || Math.abs(x - o.aisleX) <= 6) return;
    const id = `retail-${counter}`, body = o.obstacles.find(b => inBox(b, x, z));
    const look = (px: number, pz: number) => body
      ? Math.atan2(Math.min(Math.max(px, body.x0), body.x1) - px, Math.min(Math.max(pz, body.z0), body.z1) - pz) : Math.atan2(-facing, 0);
    const stand = (px: number, pz: number): Stretch => ({ id, counter, x: px, z0: pz, z1: pz, facing, y: o.y, view: look(px, pz) });
    // Longest run of safe steps on each lane, in steps from the counter's centre.
    const runs = lanes.flatMap(lane => {
      const px = x + facing * lane;
      let best: [number, number] | undefined, k0: number | undefined;
      for (let k = -steps; k <= steps + 1; k++) {
        if (k <= steps && fits(px, z + k * stepM)) k0 ??= k;
        else if (k0 !== undefined) { if (!best || k - 1 - k0 > best[1] - best[0]) best = [k0, k - 1]; k0 = undefined; }
      }
      return best ? [{ px, a: best[0], b: best[1] }] : [];
    });
    const walk = runs.find(({ a, b }) => (b - a) * stepM >= minM - 1e-9), short = runs[0];
    let s: Stretch | undefined = walk ? { id, counter, x: walk.px, z0: z + walk.a * stepM, z1: z + walk.b * stepM, facing, y: o.y }
      : short && stand(short.px, z + Math.floor((short.a + short.b) / 2) * stepM);
    if (!s && body) {
      // Counter ends, at the lanes' clearance from the display face, across the end face from its centre (display side first).
      const cx = (body.x0 + body.x1) / 2, n = Math.floor((body.x1 - body.x0) / 2 / stepM + 1e-9);
      const across = [0, ...Array.from({ length: n }, (_, i) => [facing * (i + 1), -facing * (i + 1)]).flat()].map(k => cx + k * stepM);
      const ends = lanes.flatMap(lane => [body.z1 + lane - counterM, body.z0 - lane + counterM]);
      for (const pz of ends) { const px = across.find(px => fits(px, pz)); if (px !== undefined) { s = stand(px, pz); break; } }
    }
    if (s && out.every(t => stretchGap(s!, t) >= gapM)) out.push(s);
  });
  return out;
}

const random = (text: string) => {
  let seed = 0x811c9dc5;
  for (const c of text) seed = Math.imul(seed ^ c.charCodeAt(0), 0x01000193);
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};
const turnTo = (a: number, b: number, k: number) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k * k * (3 - 2 * k);
export type Pose = { x: number; z: number; heading: number; walked: number; standing: boolean };

/**
 * One shopper's loop over 2–3 display stops on its stretch, as a pure function of time: at each stop turn to the
 * display, look for 2.5–7 s, turn back, then ease to the next stop at a browsing 0.55–0.8 m/s. Heading is the crowd's
 * atan2(dx, dz); `walked` is the distance covered on the current walk (0 while standing). A stretch shorter than minM
 * stands still at z0 looking along `view` (speed 0: the crowd plants the feet and plays its idle breathing and glances).
 */
export function browseLoop(s: Stretch) {
  const view = s.view ?? Math.atan2(-s.facing, 0);
  if (s.z1 - s.z0 < SHOPPER.minM - 1e-9) {
    return { speed: 0, period: 1, view, at: (_time: number, out: Pose): Pose => Object.assign(out, { x: s.x, z: s.z0, heading: view, walked: 0, standing: true }) };
  }
  const rnd = random(`${s.id}@${s.x.toFixed(2)},${s.z0.toFixed(2)}`), speed = 0.55 + 0.25 * rnd(), length = s.z1 - s.z0;
  const n = length >= 1.6 ? 2 : 1, stops = Array.from({ length: n + 1 }, (_, k) => s.z0 + length * k / n);
  const order = [...stops.keys(), ...[...stops.keys()].slice(1, -1).reverse()];
  const along = (dz: number) => dz >= 0 ? 0 : Math.PI;
  let total = 0;
  const legs = order.map((k, j) => {
    const at = stops[k]!, to = stops[order[(j + 1) % order.length]!]!;
    const leg = { t0: total, stand: 2.5 + 4.5 * rnd(), walk: Math.abs(to - at) / speed, at, to };
    total += leg.stand + leg.walk;
    return leg;
  });
  const period = total, offset = rnd() * period;
  return {
    speed, period, view,
    at(time: number, out: Pose): Pose {
      let u = ((time + offset) % period + period) % period, j = 0;
      while (j < legs.length - 1 && u >= legs[j + 1]!.t0) j++;
      const leg = legs[j]!, from = legs[(j + legs.length - 1) % legs.length]!.at, turn = SHOPPER.turnS;
      u -= leg.t0;
      out.x = s.x;
      if (u < leg.stand) {
        const arrive = along(leg.at - from), leave = along(leg.to - leg.at);
        out.z = leg.at; out.walked = 0; out.standing = true;
        out.heading = u < turn ? turnTo(arrive, view, u / turn) : u > leg.stand - turn ? turnTo(view, leave, (u - leg.stand + turn) / turn) : view;
      } else {
        const e = (1 - Math.cos(Math.PI * Math.min(1, (u - leg.stand) / leg.walk))) / 2;
        out.z = leg.at + (leg.to - leg.at) * e; out.walked = Math.abs(leg.to - leg.at) * e; out.standing = false;
        out.heading = along(leg.to - leg.at);
      }
      return out;
    },
  };
}

/** buildCrowd dressing for one stretch. Contact only on the floor plate the stretch was checked against. */
export function shopperDressing(s: Stretch) {
  const loop = browseLoop(s), pose: Pose = { x: 0, z: 0, heading: 0, walked: 0, standing: true };
  const person = {
    speed: loop.speed, contactY: s.y,
    sample(time: number, position: T.Vector3, direction: T.Vector3): boolean {
      loop.at(time, pose);
      // buildCrowd advances a dressed person's legs by time × speed: report the distance walked on this walk, so the feet
      // keep pace with the floor, and 0 while standing, which plants them and lets the idle look-around play.
      person.speed = time > 0 ? pose.walked / time : 0;
      position.set(pose.x, s.y, pose.z);
      direction.set(Math.sin(pose.heading), 0, Math.cos(pose.heading));
      return true;
    },
  };
  return person;
}

/**
 * The whole-body crowd with only these staged shoppers (no ambient walkers, no paths), or null with none. `contact` is
 * asked for only when someone stands on this floor, so a floor without shoppers costs no texture.
 */
export function buildRetailShoppers(THREE: typeof T, stretches: readonly Stretch[], envMap: T.Texture | null, contact?: () => Contact | undefined) {
  if (!stretches.length) return null;
  const crowd = buildCrowd(THREE, [], (x, y, z) => new THREE.Vector3(x, z, -y), 0, envMap, {}, undefined, [], contact?.(),
    stretches.map(shopperDressing));
  crowd.group.userData.retailStretches = stretches;
  return crowd;
}

const once = (resource: { dispose(): void }) => {
  const dispose = resource.dispose.bind(resource);
  let done = false;
  resource.dispose = () => { if (!done) { done = true; dispose(); } };
};
const defaultContact = () => {
  if (typeof document === "undefined") return undefined;
  try { return contactShadow(0.42, 0.3); } catch { return undefined; }
};

/**
 * One soft contact texture per store load, made on first use and shared by every floor's shoppers. Each floor's crowd
 * disposes its contact on unload; the store's geometry, material and texture still free once. `dispose` covers a load
 * whose crowds never took it and readies the next load.
 */
export function storeContact(make: () => Contact | undefined = defaultContact) {
  let mesh: Contact | undefined, made = false;
  return {
    get() {
      if (!made) { made = true; mesh = make(); if (mesh) [mesh.geometry, mesh.material, mesh.material.map].forEach(r => r && once(r)); }
      return mesh;
    },
    dispose() { mesh?.geometry.dispose(); mesh?.material.map?.dispose(); mesh?.material.dispose(); mesh = undefined; made = false; },
  };
}
