// Original, render-only casing where the Exit 2 (E27) passage crosses the north switchback's
// pitched shaft wall under its second flight on B1 (S2 f026). Fitting sizes are illustrative.
// Each side of the 1.587 m passage void the wall bottom follows the first flight's pitch and
// stops 0-0.76 m above the B1 slab. This fills only that gap, in the wall's own plane and over
// the measured slab, then adds skirting and two stainless jamb casings with a lit reveal.
// The void, walls, slabs, colliders, camera and navigation are left as they are.
import * as THREE from "three";
import { stableHypot } from "./stable-hypot.ts";
import type { BuiltStation } from "./build.ts";
import { pointInRings, type Layout, type WallSeg, type XY } from "./layout.ts";

const B1 = "toei-nwd-m1";
// ENU midpoints of the two jamb pieces in the f026 probe: B1#1241 (east) and B1#1242 (west).
const JAMBS = [[-52.0095, 147.322], [-53.8485, 146.58]] as const;
/** Casing half-depth, casing width, skirting height and its top line, sink into the slab. */
export const CASING = { T: .03, W: .07, SKIRT: .12, LINE: .135, SINK: .005 } as const;
const { T, W, SKIRT, LINE, SINK } = CASING;

export type CasingSpan = { s0: number; s1: number; floor: number; b0: number; b1: number; top0: number; top1: number };

/** The measured wall line: s runs from the east jamb (0) west across the void (gap), d is +toward the passage under the flight. */
export function switchbackCasing(layout: Pick<Layout, "levels">) {
  const lv = layout.levels.find(l => l.floorId === B1);
  if (!lv) return null;
  const shaft = lv.walls.filter(w => w.finish === "shaft" && w.profile && stableHypot(w.b.x - w.a.x, w.b.y - w.a.y) > .01);
  const mid = (w: WallSeg) => ({ x: (w.a.x + w.b.x) / 2, y: (w.a.y + w.b.y) / 2 });
  const [east, west] = JAMBS.map(([x, y]) => shaft.find(w => stableHypot(mid(w).x - x, mid(w).y - y) < .01));
  if (!east || !west) return null;
  const len = stableHypot(east.b.x - east.a.x, east.b.y - east.a.y), o = east.b;
  const u = { x: (east.b.x - east.a.x) / len, y: (east.b.y - east.a.y) / len }, n = { x: u.y, y: -u.x };
  const at = (s: number, d = 0): XY => ({ x: o.x + u.x * s + n.x * d, y: o.y + u.y * s + n.y * d });
  const S = (p: XY) => (p.x - o.x) * u.x + (p.y - o.y) * u.y, D = (p: XY) => (p.x - o.x) * n.x + (p.y - o.y) * n.y;
  const gap = S(west.a);
  if (Math.abs(gap - 1.587) > .01 || Math.abs(D(west.a)) > .005 || Math.abs(D(west.b)) > .005) return null;
  const line = shaft.filter(w => Math.abs(D(w.a)) < .005 && Math.abs(D(w.b)) < .005 && S(w.b) > S(w.a));
  const floorAt = (p: XY) => lv.slabs.find(s => Math.abs(s.z - lv.z) < .01 && pointInRings(p, s.rings))?.z ?? null;
  // Follow the contiguous pieces away from each jamb; the lowest band where a range is split.
  const chain = (start: WallSeg, dir: 1 | -1) => {
    const out = [start];
    for (let cur = start; ;) {
      const edge = dir < 0 ? S(cur.a) : S(cur.b);
      const next = line.filter(w => Math.abs((dir < 0 ? S(w.b) : S(w.a)) - edge) < 1e-3 && !out.includes(w))
        .sort((p, q) => Math.min(p.profile!.bottomA, p.profile!.bottomB) - Math.min(q.profile!.bottomA, q.profile!.bottomB))[0];
      if (!next) return out;
      out.push(cur = next);
    }
  };
  // Keep only lengths with the B1 slab on both faces, sampled every 1/20 of a piece; each side
  // ends at the first piece with no slab under it.
  const spans: CasingSpan[] = [];
  const sample = (w: WallSeg) => {
    const count = spans.length, s0 = S(w.a), s1 = S(w.b), p = w.profile!, run: [number, number][] = [];
    const flush = () => {
      if (run.length > 1) {
        const [t0, floor] = run[0]!, t1 = run.at(-1)![0], lerp = (a: number, b: number, t: number) => a + (b - a) * t;
        spans.push({ s0: lerp(s0, s1, t0), s1: lerp(s0, s1, t1), floor, b0: lerp(p.bottomA, p.bottomB, t0), b1: lerp(p.bottomA, p.bottomB, t1),
          top0: lerp(p.topA, p.topB, t0), top1: lerp(p.topA, p.topB, t1) });
      }
      run.length = 0;
    };
    for (let k = 0; k <= 20; k++) {
      const s = s0 + (s1 - s0) * k / 20, f = floorAt(at(s, .05)), g = floorAt(at(s, -.05));
      if (f !== null && g !== null && Math.abs(f - g) < .005) run.push([k / 20, f]);
      else flush();
    }
    flush();
    return spans.length > count;
  };
  for (const side of [chain(east, -1), chain(west, 1)]) for (const w of side) if (!sample(w)) break;
  spans.sort((a, b) => a.s0 - b.s0);
  const jamb = (s: number, dir: 1 | -1, top: number) => {
    const span = spans.find(sp => sp.s0 <= Math.min(s, s + dir * W) + 1e-3 && sp.s1 >= Math.max(s, s + dir * W) - 1e-3);
    return span && { s, dir, top, floor: span.floor };
  };
  const je = jamb(0, -1, east.profile!.topB), jw = jamb(gap, 1, west.profile!.topA);
  // The passage void must already be clear through the walking band; never fill or narrow it.
  if (!je || !jw || line.some(w => S(w.b) > 1e-3 && S(w.a) < gap - 1e-3 && Math.min(w.profile!.bottomA, w.profile!.bottomB) < je.floor + 2.1)) return null;
  return { o, u, n, gap, at, spans, jambs: [je, jw] };
}

/** One vertex-coloured, unlit mesh on the B1 group: infill, skirting, two casings and their reveal lights. */
export function mountSwitchbackCasing(built: Pick<BuiltStation, "layout" | "levelGroups">) {
  const group = built.levelGroups.get(B1), fit = group && switchbackCasing(built.layout);
  if (!group || !fit) return null;
  const positions: number[] = [], colors: number[] = [], index: number[] = [], color = new THREE.Color();
  type C = [s: number, d: number, z: number, rgb: number];
  const quad = (...corners: C[]) => {
    const i = positions.length / 3;
    for (const [s, d, z, rgb] of corners) {
      const p = fit.at(s, d);
      positions.push(p.x, z, -p.y);
      color.setHex(rgb);
      colors.push(color.r, color.g, color.b);
    }
    index.push(i, i + 1, i + 2, i, i + 2, i + 3);
  };
  const kick = (h: number) => new THREE.Color(0x1c1a18).lerp(new THREE.Color(0x2b2824), Math.min(1, h / .4)).getHex();
  for (const sp of fit.spans) {
    const F = sp.floor;
    // Infill: two skins 2 mm off the wall plane, lapping 4 mm over the wall bottom, only where it hovers.
    let { s0, s1, b0, b1 } = sp;
    if (b0 - F > .004 || b1 - F > .004) {
      if (b0 - F <= .004 || b1 - F <= .004) {
        const sm = s0 + (s1 - s0) * (b0 - F - .004) / (b0 - b1);
        if (b0 - F <= .004) [s0, b0] = [sm, F + .004]; else [s1, b1] = [sm, F + .004];
      }
      for (const d of [.002, -.002]) quad([s0, d, F - SINK, 0x1c1a18], [s1, d, F - SINK, 0x1c1a18], [s1, d, b1 + .004, kick(b1 - F)], [s0, d, b0 + .004, kick(b0 - F)]);
    }
    // Skirting on both faces, stopping at the casings.
    const a = sp.s1 <= 1e-3 ? sp.s0 : Math.max(sp.s0, fit.gap + W), b = sp.s1 <= 1e-3 ? Math.min(sp.s1, -W) : sp.s1;
    if (b - a < .01) continue;
    for (const f of [1, -1]) {
      const d = f * .012;
      quad([a, d, F - SINK, 0x262d32], [b, d, F - SINK, 0x262d32], [b, d, F + SKIRT, 0x536067], [a, d, F + SKIRT, 0x536067]);
      quad([a, d, F + SKIRT, 0x859195], [b, d, F + SKIRT, 0x859195], [b, d, F + LINE, 0xd9d9cd], [a, d, F + LINE, 0xd9d9cd]);
      quad([a, 0, F + LINE, 0xb9bdb6], [b, 0, F + LINE, 0xb9bdb6], [b, d, F + LINE, 0xc9ccc4], [a, d, F + LINE, 0xc9ccc4]);
    }
  }
  for (const { s, dir, top, floor: F } of fit.jambs) {
    const e = s + dir * W, z0 = F - SINK, z1 = F + LINE;
    for (const f of [1, -1]) {
      const d = f * T;
      // Face: plinth block, then satin stainless lit from the reveal side.
      quad([s, d, z0, 0x262d32], [e, d, z0, 0x262d32], [e, d, z1, 0x4b555b], [s, d, z1, 0x4b555b]);
      quad([s, d, z1, 0xa8a59c], [e, d, z1, 0x8c8a83], [e, d, top, 0xb4b1a7], [s, d, top, 0xd4cfc1]);
      // Return back to the wall plane, in the casing's own shade.
      quad([e, 0, z0, 0x2a2e31], [e, d, z0, 0x2a2e31], [e, d, top, 0x8a877f], [e, 0, top, 0x6f6d67]);
    }
    quad([s, -T, z0, 0x2a2f33], [s, T, z0, 0x2a2f33], [s, T, z1, 0x4f585e], [s, -T, z1, 0x4f585e]);
    quad([s, -T, z1, 0xbdb8aa], [s, T, z1, 0xbdb8aa], [s, T, top, 0xe0d8c3], [s, -T, top, 0xe0d8c3]);
    quad([s, -T, top, 0x9a978f], [e, -T, top, 0x9a978f], [e, T, top, 0x9a978f], [s, T, top, 0x9a978f]);
    // Warm LED line set 1 mm proud in the reveal; the void narrows by 1 mm per side.
    const l = s - dir * .001;
    if (top - .1 > F + .5) quad([l, -.008, F + .18, 0xffe9bd], [l, .008, F + .18, 0xffe9bd], [l, .008, top - .1, 0xfff6e2], [l, -.008, top - .1, 0xfff6e2]);
  }
  if (!index.length) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(index);
  const material = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, toneMapped: false });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = "shinjuku-switchback-casing";
  mesh.userData = { goldenRole: "stairs_ramps", astraSkin: false };
  group.add(mesh);
  return { mesh, dispose() { mesh.removeFromParent(); geometry.dispose(); material.dispose(); } };
}
