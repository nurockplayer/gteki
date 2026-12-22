// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import type { PolylinePoint } from "@gteki/navigation";

type Position = Pick<PolylinePoint, "x" | "y" | "z">;
/** `meters` is the walked distance from this crumb back to the line. */
type Crumb = { point: PolylinePoint; meters: number };

/** This close to the line, the walker is back on it. */
const CLEAR_M = 0.35;
const SAMPLE_M = 0.18;
/** Keep an extra crumb where a long frame would otherwise cut a corner by more than this. */
const BEND_M = 0.05;
/** The guide walks the trail itself, so it matches tightly. */
const GUIDE_M = 0.1;
/** A free walker retracing by hand. Well under the 0.6 m that a wall keeps between two body centres. */
const RETRACE_M = 0.18;
/** And heading back within about 25 degrees of the way they came. */
const RETRACE_COS = 0.9;
/** Only the latest crumbs are compared, so an update has a fixed cost and never reaches a distant part of the trail. */
const WINDOW = 12;

const distance = (a: Position, b: Position) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

function closest(a: Position, b: Position, p: Position) {
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy + (p.z - a.z) * dz) / (dx * dx + dy * dy + dz * dz || 1)));
  const point = { x: a.x + dx * t, y: a.y + dy * t, z: a.z + dz * t };
  return { t, point, gap: distance(point, p) };
}

/** The ground walked by hand since leaving the line, less whatever has been walked back. */
export class CentralTrail {
  private crumbs: Crumb[] = [];
  /** Where the oldest crumb joins the line. */
  private home?: PolylinePoint;
  /** Last place on the trail, usually between two crumbs. */
  private head?: PolylinePoint;
  /** Metres on foot since the newest crumb, so doubling back still leaves a crumb near the tip. */
  private walked = 0;

  get active() { return this.home !== undefined; }
  get length() { return this.crumbs.length; }

  sample(index: number): Readonly<Position> | undefined { return this.crumbs.at(index)?.point; }

  clear(): void {
    this.crumbs.length = 0;
    this.home = this.head = undefined;
    this.walked = 0;
  }

  /** Call for every position, walking or guided. `projected` is the nearest point on the line and `gap` its distance. */
  update(here: Position, projected: PolylinePoint, gap: number, walking: boolean): void {
    if (gap < CLEAR_M) { this.clear(); return; }
    const at = { ...projected, x: here.x, y: here.y, z: here.z };
    if (!walking) { this.unwind(at); return; }
    const from = this.head ?? at, returned = this.retrace(from, at);
    this.head = at;
    const last = this.crumbs.at(-1)?.point;
    if (!last) {
      this.home = { ...projected };
      this.push(at);
    } else if (returned) this.walked = distance(at, last);
    else if ((this.walked += distance(from, at)) > SAMPLE_M) {
      if (closest(last, at, from).gap > BEND_M) this.push(from);
      this.push(at);
    }
  }

  /** The way back, newest first. The caller adds the join with the line. */
  reverse(): PolylinePoint[] {
    return this.crumbs.map(c => ({ ...c.point })).reverse();
  }

  /** Metres back to the line along the trail, including the last link onto it. */
  meters(here: Position): number {
    const last = this.crumbs.at(-1);
    return last ? distance(here, last.point) + last.meters : this.home ? distance(here, this.home) : 0;
  }

  private push(point: PolylinePoint) {
    this.crumbs.push({ point, meters: this.meters(point) });
    this.walked = 0;
  }

  /** The point before crumb `i` on the way out, or the join with the line. */
  private before(i: number) { return i > 0 ? this.crumbs[i - 1]!.point : this.home!; }

  /** Follow the guide along the trail. One frame can pass several crumbs; take the first stretch that fits. */
  private unwind(at: PolylinePoint) {
    let keep = this.crumbs.length, best = GUIDE_M;
    if (!this.head || !keep) return;
    let from: Position = this.head;
    for (let i = keep, end = Math.max(0, keep - WINDOW); i >= end; i--) {
      const to = this.before(i), { gap, point } = closest(from, to, at);
      if (gap < best) { best = gap; keep = i; this.head = { ...at, ...point }; }
      else if (best < GUIDE_M) break;
      from = to;
    }
    this.crumbs.length = keep;
    this.walked = distance(at, this.before(keep));
  }

  /** Drop what a free walker has walked back over. Crossing the trail or walking beside it keeps every crumb. */
  private retrace(from: Position, at: Position) {
    const mx = at.x - from.x, my = at.y - from.y, moved = Math.hypot(mx, my);
    if (moved < 1e-6) return false;
    let returned = false;
    for (let i = this.crumbs.length - 1, end = Math.max(0, i - WINDOW + 1); i >= end; i--) {
      const a = this.crumbs[i]!.point, b = this.before(i), { t, gap } = closest(a, b, at);
      // Compare headings on plan: on stairs the feet rise in steps, not along the slope.
      const dx = b.x - a.x, dy = b.y - a.y;
      const back = t > 0 && gap <= RETRACE_M && mx * dx + my * dy > RETRACE_COS * moved * Math.hypot(dx, dy);
      if (back) { this.crumbs.length = i; returned = true; }
      if (returned && (!back || t < 1)) break;
    }
    return returned;
  }
}
