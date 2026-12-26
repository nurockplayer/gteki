// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/** Walkable floors, thin walls and routes for the grand Shinjuku scene. No three.js here, so tests can walk it. */
export type P2 = readonly [number, number];
export interface Floor {
  id: string; zone: string; poly: P2[]; holes: P2[][];
  /** y = a·x + b·z + c */
  a: number; b: number; c: number;
  /** Escalator belt speed in world x/z (m/s). */
  flow?: P2;
  on?: () => boolean;
}
export interface Wall { ax: number; az: number; bx: number; bz: number; y0: number; y1: number; on?: () => boolean }
export interface Spot { x: number; y: number; z: number }

/** A local plan: u across, w along (+w is local +z), turned by `angle` about y like a three.js group. */
export class Frame {
  readonly cos: number; readonly sin: number;
  constructor(readonly x: number, readonly z: number, readonly angle: number) { this.cos = Math.cos(angle); this.sin = Math.sin(angle); }
  to(u: number, w: number): P2 { return [this.x + u * this.cos + w * this.sin, this.z - u * this.sin + w * this.cos]; }
  from(x: number, z: number): P2 {
    const dx = x - this.x, dz = z - this.z;
    return [dx * this.cos - dz * this.sin, dx * this.sin + dz * this.cos];
  }
  rect(u0: number, u1: number, w0: number, w1: number): P2[] { return [this.to(u0, w0), this.to(u1, w0), this.to(u1, w1), this.to(u0, w1)]; }
}

export function inside(poly: readonly P2[], x: number, z: number): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!, b = poly[j]!;
    if ((a[1] > z) !== (b[1] > z) && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) hit = !hit;
  }
  return hit;
}

const CELL = 6, STEP = 0.5;
export const BODY = 0.3;
// The guide must round a corner before heading for the next waypoint. Allow the
// belt motion in one 50 ms step (up to 3.1 cm), well inside the body radius.
export const GUIDE_REACH = 0.04;
const cell = (x: number, z: number) => (Math.floor(x / CELL) + 4096) * 8192 + Math.floor(z / CELL) + 4096;

export class Nav {
  readonly floors: Floor[] = [];
  readonly walls: Wall[] = [];
  private readonly floorGrid = new Map<number, Floor[]>();
  private readonly wallGrid = new Map<number, Wall[]>();

  private put<T>(grid: Map<number, T[]>, x0: number, x1: number, z0: number, z1: number, item: T) {
    for (let x = Math.floor(x0 / CELL); x <= Math.floor(x1 / CELL); x++)
      for (let z = Math.floor(z0 / CELL); z <= Math.floor(z1 / CELL); z++) {
        const k = (x + 4096) * 8192 + z + 4096, list = grid.get(k);
        if (list) list.push(item); else grid.set(k, [item]);
      }
  }
  floor(f: Omit<Floor, "holes"> & { holes?: P2[][] }): Floor {
    const full: Floor = { ...f, holes: f.holes ?? [] };
    const xs = f.poly.map(p => p[0]), zs = f.poly.map(p => p[1]);
    this.floors.push(full);
    this.put(this.floorGrid, Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs), full);
    return full;
  }
  slab(id: string, zone: string, f: Frame, u0: number, u1: number, w0: number, w1: number, y: number, extra: Partial<Floor> = {}) {
    return this.floor({ id, zone, poly: f.rect(u0, u1, w0, w1), a: 0, b: 0, c: y, ...extra });
  }
  /** Slope from y0 at w0 to y1 at w1 (or along u when `across`). */
  ramp(id: string, zone: string, f: Frame, u0: number, u1: number, w0: number, w1: number, y0: number, y1: number, across = false, belt = 0) {
    const k = across ? (y1 - y0) / (u1 - u0) : (y1 - y0) / (w1 - w0);
    const [dx, dz] = across ? [f.cos, -f.sin] : [f.sin, f.cos], start = across ? u0 : w0;
    return this.floor({
      id, zone, poly: f.rect(u0, u1, w0, w1), a: k * dx, b: k * dz, c: y0 - k * start - k * (f.x * dx + f.z * dz),
      ...(belt ? { flow: [dx * belt, dz * belt] as P2 } : {}),
    });
  }
  wall(a: P2, b: P2, y0: number, y1: number, on?: () => boolean) {
    const w: Wall = { ax: a[0], az: a[1], bx: b[0], bz: b[1], y0, y1, ...(on ? { on } : {}) };
    this.walls.push(w);
    this.put(this.wallGrid, Math.min(w.ax, w.bx) - BODY, Math.max(w.ax, w.bx) + BODY, Math.min(w.az, w.bz) - BODY, Math.max(w.az, w.bz) + BODY, w);
  }
  ring(poly: readonly P2[], y0: number, y1: number) { poly.forEach((p, i) => this.wall(p, poly[(i + 1) % poly.length]!, y0, y1)); }
  line(f: Frame, u0: number, w0: number, u1: number, w1: number, y0: number, y1: number, on?: () => boolean) { this.wall(f.to(u0, w0), f.to(u1, w1), y0, y1, on); }
  block(f: Frame, u0: number, u1: number, w0: number, w1: number, y0: number, y1: number) { this.ring(f.rect(u0, u1, w0, w1), y0, y1); }

  at(x: number, z: number, y: number, up = STEP, down = 0.8): { floor: Floor; y: number } | null {
    let best: { floor: Floor; y: number } | null = null;
    for (const f of this.floorGrid.get(cell(x, z)) ?? []) {
      const h = f.a * x + f.b * z + f.c;
      if (h > y + up || h < y - down || (best && Math.abs(best.y - y) <= Math.abs(h - y))) continue;
      if (f.on && !f.on()) continue;
      if (!inside(f.poly, x, z) || f.holes.some(q => inside(q, x, z))) continue;
      best = { floor: f, y: h };
    }
    return best;
  }
  private near(x: number, z: number) { return this.wallGrid.get(cell(x, z)) ?? []; }
  clear(x: number, z: number, y: number, r = BODY): boolean {
    for (const w of this.near(x, z)) {
      if (w.y1 < y + 0.35 || w.y0 > y + 1.6 || (w.on && !w.on())) continue;
      const dx = w.bx - w.ax, dz = w.bz - w.az, t = Math.max(0, Math.min(1, ((x - w.ax) * dx + (z - w.az) * dz) / (dx * dx + dz * dz || 1)));
      if ((x - w.ax - dx * t) ** 2 + (z - w.az - dz * t) ** 2 < r * r) return false;
    }
    return true;
  }
  /** Move a body, sliding along walls and never leaving a floor. */
  move(p: Spot, dx: number, dz: number): Floor | null {
    const n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.2));
    let last = this.at(p.x, p.z, p.y);
    for (let i = 0; i < n; i++) {
      for (const [mx, mz] of [[dx / n, dz / n], [dx / n, 0], [0, dz / n]] as const) {
        let x = p.x + mx, z = p.z + mz;
        for (let pass = 0; pass < 3; pass++) for (const w of this.near(x, z)) {
          if (w.y1 < p.y + 0.35 || w.y0 > p.y + 1.6 || (w.on && !w.on())) continue;
          const ex = w.bx - w.ax, ez = w.bz - w.az, t = Math.max(0, Math.min(1, ((x - w.ax) * ex + (z - w.az) * ez) / (ex * ex + ez * ez || 1)));
          const ox = x - w.ax - ex * t, oz = z - w.az - ez * t, d = Math.hypot(ox, oz);
          if (d >= BODY || d < 1e-6) continue;
          x += (ox / d) * (BODY - d); z += (oz / d) * (BODY - d);
        }
        const g = this.at(x, z, p.y);
        if (!g || !this.clear(x, z, g.y, BODY - 0.02)) continue;
        p.x = x; p.z = z; p.y = g.y; last = g;
        break;
      }
    }
    return last?.floor ?? null;
  }

  /** Weighted A* on a half-metre lattice laid along `f`. Returns world points, or null when there is no way. */
  route(f: Frame, from: Spot, to: Spot, limit = 900_000): Spot[] | null {
    const G = 0.5, snap = (s: Spot) => { const [u, w] = f.from(s.x, s.z); return [Math.round(u / G), Math.round(w / G)] as const; };
    const [su, sw] = snap(from), [tu, tw] = snap(to);
    const id = (u: number, w: number, y: number) => ((u + 4096) * 8192 + w + 4096) * 64 + Math.round((y + 20) / 1.6);
    type N = { u: number; w: number; y: number; g: number; up: N | null; shut: boolean };
    const seen = new Map<number, N>(), heap: { n: N; f: number }[] = [];
    const push = (n: N, cost: number) => {
      let i = heap.push({ n, f: cost }) - 1;
      while (i) { const q = (i - 1) >> 1; if (heap[q]!.f <= heap[i]!.f) break; [heap[q], heap[i]] = [heap[i]!, heap[q]!]; i = q; }
    };
    const pop = () => {
      const top = heap[0]!, end = heap.pop()!;
      if (heap.length) {
        heap[0] = end;
        for (let i = 0; ;) { let k = 2 * i + 1; if (k >= heap.length) break; if (k + 1 < heap.length && heap[k + 1]!.f < heap[k]!.f) k++; if (heap[k]!.f >= heap[i]!.f) break; [heap[k], heap[i]] = [heap[i]!, heap[k]!]; i = k; }
      }
      return top.n;
    };
    const h = (u: number, w: number, y: number) => 1.6 * (Math.hypot(u - tu, w - tw) * G + Math.abs(y - to.y) * 2);
    // An open train can leave before the walker reaches the platform. Allow
    // its temporary floor only when the trip starts or ends on that floor.
    const startFloor = this.at(from.x, from.z, from.y)?.floor, endFloor = this.at(to.x, to.z, to.y)?.floor;
    const stand = (u: number, w: number, y: number) => {
      const [x, z] = f.to(u * G, w * G), g = this.at(x, z, y);
      if (g?.floor.on && g.floor !== startFloor && g.floor !== endFloor) return null;
      return g && this.clear(x, z, g.y) ? g : null;
    };
    let first: N | null = null;
    for (let r = 0; r < 5 && !first; r++) for (let i = -r; i <= r && !first; i++) for (let j = -r; j <= r && !first; j++) {
      const g = stand(su + i, sw + j, from.y);
      if (g) first = { u: su + i, w: sw + j, y: g.y, g: 0, up: null, shut: false };
    }
    if (!first) return null;
    seen.set(id(first.u, first.w, first.y), first); push(first, 0);
    let end: N | null = null;
    while (heap.length && seen.size < limit) {
      const n = pop();
      if (n.shut) continue;
      n.shut = true;
      if (Math.abs(n.u - tu) <= 2 && Math.abs(n.w - tw) <= 2 && Math.abs(n.y - to.y) < 1) { end = n; break; }
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
        if (!i && !j) continue;
        const g = stand(n.u + i, n.w + j, n.y);
        if (!g) continue;
        const [mx, mz] = f.to((n.u + i / 2) * G, (n.w + j / 2) * G), m = this.at(mx, mz, n.y);
        if (!m || !this.clear(mx, mz, m.y)) continue;
        // Never against an escalator belt.
        if (g.floor.flow) { const [ax, az] = f.to(i, j), [ox, oz] = f.to(0, 0); if ((ax - ox) * g.floor.flow[0] + (az - oz) * g.floor.flow[1] < -0.05) continue; }
        const cost = n.g + Math.hypot(i, j) * G, k = id(n.u + i, n.w + j, g.y), old = seen.get(k);
        if (old && (old.shut || old.g <= cost)) continue;
        const next: N = { u: n.u + i, w: n.w + j, y: g.y, g: cost, up: n, shut: false };
        seen.set(k, next); push(next, cost + h(next.u, next.w, next.y));
      }
    }
    if (!end) return null;
    const raw: Spot[] = [];
    for (let n: N | null = end; n; n = n.up) { const [x, z] = f.to(n.u * G, n.w * G); raw.push({ x, y: n.y, z }); }
    raw.reverse();
    // Pull the string tight wherever a straight walk stays on the floor.
    const out = [raw[0]!];
    for (let i = 0; i < raw.length - 1;) {
      let k = Math.min(raw.length - 1, i + 60);
      while (k > i + 1 && !this.straight(raw[i]!, raw[k]!)) k = Math.max(i + 1, Math.floor((i + k) / 2));
      out.push(raw[(i = k)]!);
    }
    return out;
  }
  straight(a: Spot, b: Spot): boolean {
    const d = Math.hypot(b.x - a.x, b.z - a.z), n = Math.ceil(d / 0.25);
    let y = a.y;
    for (let i = 1; i <= n; i++) {
      const x = a.x + ((b.x - a.x) * i) / n, z = a.z + ((b.z - a.z) * i) / n, g = this.at(x, z, y);
      if (!g || !this.clear(x, z, g.y)) return false;
      y = g.y;
    }
    return Math.abs(y - b.y) < 0.4;
  }
}
