// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/**
 * Store plans for the buildings around Tokyo Station, for the store atlas and its interiors. Each plan is the building's own
 * PLATEAU outline turned to its long axis, with the floors its directory prints stacked at an even height (a listing may jump
 * from 6F to 35F). Escalators, doors and every counter position are illustrative: no public page says where a shop is.
 */
import { depatoLayout, readDepatoFloors, type DepatoLayout, type PlanPoint } from "../../ikebukuro/scene/depato/layout.ts";
import city from "../data/city.json" with { type: "json" };
import directory from "../data/directory.json" with { type: "json" };

const PALETTES: Record<string, [accent: string, band: string]> = {
  "daimaru-tokyo": ["#2f6b5a", "#e8efe9"], "tokyo-ichibangai": ["#b8472e", "#f4e6dc"], "kitte-marunouchi": ["#8c3b36", "#efe7df"], "marunouchi-building": ["#5a4a3c", "#ece5da"],
  "shin-marunouchi-building": ["#6b2f3c", "#eee4e2"], "marunouchi-oazo": ["#2e5f86", "#e2eaf0"], "tokia-tokyo-building": ["#3c4a55", "#e4e8ea"], "marunouchi-brick-square": ["#93503a", "#f0e4da"],
  "iiyo-marunouchi": ["#c8742c", "#f6eadb"], "marunouchi-terrace": ["#556b45", "#e8ece0"], "tokyo-torch-terrace": ["#a8562a", "#f2e6da"], "tokyo-midtown-yaesu": ["#7a6a4e", "#eeeade"],
};

/** Keeps the part of a ring with z ≥ cut (one half-plane of Sutherland and Hodgman). */
function clipFront(ring: readonly PlanPoint[], cut: number): PlanPoint[] {
  return ring.flatMap((p, i): PlanPoint[] => {
    const q = ring[(i + 1) % ring.length]!, inP = p[1] >= cut, inQ = q[1] >= cut;
    const cross: PlanPoint[] = inP === inQ ? [] : [[p[0] + (q[0] - p[0]) * (cut - p[1]) / (q[1] - p[1]), cut]];
    return [...(inP ? [p] : []), ...cross];
  });
}
const inside = (ring: readonly PlanPoint[], x: number, z: number) => {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const a = ring[i]!, b = ring[j]!; if ((a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) hit = !hit; }
  return hit;
};

/** The outline turned so its longest wall runs along z, centred, with a straight front wide enough for a door. */
export function storeOutline(ring: readonly (readonly number[])[]): PlanPoint[] {
  const pts = ring.map(([x, y]): PlanPoint => [x!, -y!]), edges = pts.map((p, i) => { const q = pts[(i + 1) % pts.length]!; return [q[0] - p[0], q[1] - p[1]] as const; });
  const [dx, dz] = edges.reduce((a, b) => Math.hypot(...a) >= Math.hypot(...b) ? a : b), a = Math.atan2(dx, dz), c = Math.cos(a), s = Math.sin(a);
  const turned = pts.map(([x, z]): PlanPoint => [x * c - z * s, x * s + z * c]), xs = turned.map(p => p[0]), zs = turned.map(p => p[1]);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cz = (Math.min(...zs) + Math.max(...zs)) / 2;
  let out = turned.map(([x, z]): PlanPoint => [x - cx, z - cz]);
  const wide = (r: readonly PlanPoint[]) => { const f = Math.min(...r.map(p => p[1])), xs = r.filter(p => p[1] - f < 0.01).map(p => p[0]); return Math.max(...xs) - Math.min(...xs); };
  for (let i = 0; i < 40 && wide(out) < 14; i++) out = clipFront(out, Math.min(...out.map(p => p[1])) + 0.5);
  return out.map(([x, z]) => [Math.round(x * 100) / 100, Math.round(z * 100) / 100]);
}

/** A spot for the escalators with clear floor around them, nearest the middle of the front half. */
function bank(ring: readonly PlanPoint[]): { x: number; from: number } {
  const xs = ring.map(p => p[0]), zs = ring.map(p => p[1]), front = Math.min(...zs), back = Math.max(...zs);
  let best = { x: 0, from: front + 26, cost: Infinity };
  for (let from = front + 8; from < back - 22; from += 2) for (let x = Math.min(...xs) + 8; x < Math.max(...xs) - 7; x += 1) {
    if (![-7, 0, 7].every(dx => [-7, 0, 6, 12, 20].every(dz => inside(ring, x + dx, from + dz)))) continue;
    const cost = Math.abs(x) + Math.abs(from - front - 24); if (cost < best.cost) best = { x, from, cost };
  }
  if (best.cost === Infinity) throw new Error("no room for the escalators");
  return best;
}

const rings = city.stores as Record<string, { ring: number[][]; baseM: number }>;
export const tokyoLayouts: readonly DepatoLayout[] = readDepatoFloors(directory).flatMap(store => {
  const row = directory.stores.find(s => s.id === store.id)!, place = rings[store.id];
  if (!place) return [];
  const footprint = storeOutline(place.ring), at = bank(footprint), front = Math.min(...footprint.map(p => p[1])), edge = footprint.filter(p => p[1] === front).map(p => p[0]);
  const ground = store.floors.findIndex(f => f.level === "1F"), [accent, band] = PALETTES[store.id] ?? ["#4a5560", "#e8eaec"];
  const door = Math.max(Math.min(...edge) + 4, Math.min(Math.max(...edge) - 4, at.x));
  return [depatoLayout({
    store, footprint, poiId: row.poiId, sourceId: row.sourceId, elevations: Object.fromEntries(store.floors.map((f, i) => [f.level, 3.4 + (i - ground) * 4.5])),
    circulation: { aisleX: at.x, from: at.from, to: at.from + 12 }, palette: { accent, band, floor: "warm-grey" }, entrances: [{ level: "1F", point: [door, front], outsideNode: `door-${store.id}`, inward: [0, 1] }],
  })];
});
