// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/**
 * Frame ownership for the store-interior preview (2026-12-16 JST): one rAF owner that draws at the native rate for
 * gestures and tweens, at a capped rate while a visible floor crowd animates, and not at all when the scene is still.
 * Pure (no three, no DOM) so scheduling can be tested with a fake clock.
 */
/** "off": nothing may draw (disposed, context lost, hidden, detached, no size). "idle": still scene, draw only when asked. */
export type MotionMode = "off" | "idle" | "ambient" | "native";

/** Ambient budget: ~30 fps on desktop (24-30 band; 60 Hz yields every 2nd vsync), ~20 fps on the constrained tier (phones, coarse pointers, Save-Data). */
export const AMBIENT_FPS = { desktop: 30, low: 20 } as const;
/** Longest step handed to the simulation; above the ~50 ms of a 20 fps budget so capped frames keep real time. */
export const MAX_DT_S = 0.1;
/** rAF timestamps jitter around the interval; a callback this close to due is drawn rather than skipped to the next vsync. */
const SLACK_MS = 2;

export interface FrameLoopDeps {
  raf(cb: (now: number) => void): number;
  caf(id: number): void;
  mode(): MotionMode;
  fps(): number;
  /** dt in seconds since the previous draw of this run: 0 on the first draw after a stop, never above MAX_DT_S. */
  draw(now: number, dt: number): void;
}

export function createFrameLoop(d: FrameLoopDeps) {
  let id = 0, last = 0, forced = false, stopped = false;
  const schedule = () => { if (!id && !stopped) id = d.raf(tick); };
  const tick = (now: number) => {
    id = 0;
    if (stopped) return;
    const m = d.mode();
    if (m === "off") { last = 0; forced = false; return; }
    if (m === "idle" && !forced) { last = 0; return; }
    if (m === "ambient" && !forced && last && now - last < 1000 / d.fps() - SLACK_MS) { schedule(); return; }
    const dt = last ? Math.min(Math.max(now - last, 0) / 1000, MAX_DT_S) : 0;
    last = now; forced = false;
    d.draw(now, dt);
    const next = d.mode();
    if (next === "ambient" || next === "native") schedule();
    else last = 0;
  };
  return {
    /** Ask for one frame (and the loop, if the mode wants one). One pending callback at most. */
    kick() { if (stopped) return; forced = true; schedule(); },
    /** Re-evaluate the mode without forcing a draw (e.g. the crowd became visible); starts the loop only if it wants one. */
    poke() { const m = d.mode(); if (m === "ambient" || m === "native") schedule(); },
    /** Drop the pending frame and the clock (tab hidden, synchronous first draw); the loop can be kicked again. */
    cancel() { if (id) d.caf(id); id = 0; last = 0; forced = false; },
    /** Cancel the pending frame for good. */
    stop() { stopped = true; if (id) d.caf(id); id = 0; last = 0; forced = false; },
    get pending() { return id !== 0; },
  };
}

/** The part of a three Object3D this module reads, so tests need no three. */
export interface CrowdNode {
  name: string; visible: boolean; parent: CrowdNode | null; children: readonly CrowdNode[];
  count?: number; userData: Record<string, unknown>;
}
const shown = (n: CrowdNode | null) => { for (; n; n = n.parent) if (!n.visible) return false; return true; };
const walk = (n: CrowdNode, fn: (n: CrowdNode) => void) => { fn(n); for (const c of n.children) walk(c, fn); };

/** Instances drawn by the ambient meshes under `group` (no ancestor check: callers prune hidden subtrees). */
const drawn = (group: CrowdNode) => { let n = 0; walk(group, m => { if (m.visible && m.userData.gteki_role === "ambient_crowd") n += m.count ?? 0; }); return n; };

/**
 * The first named crowd group under `root` that is actually rendered: its whole parent chain visible and a positive
 * instance count. Hidden subtrees (other floors of a multi-floor build) are pruned, not entered, and the search stops
 * at the first match. Called on events (first draw, resize, context restore), never per frame.
 */
export function findCrowd(root: CrowdNode, name = "ikebukuro_crowd"): CrowdNode | null {
  if (!shown(root)) return null;
  const stack: CrowdNode[] = [root];
  while (stack.length) {
    const n = stack.pop()!;
    if (!n.visible) continue;
    if (n.name === name && drawn(n) > 0) return n;
    for (let i = n.children.length - 1; i >= 0; i--) stack.push(n.children[i]!);
  }
  return null;
}
/** Instances actually drawn: sum of `count` over ambient-crowd meshes whose whole parent chain is visible and that hang from `root`. */
export function activeCrowd(group: CrowdNode | null, root: CrowdNode): number {
  if (!group || !shown(group)) return 0;
  let top: CrowdNode | null = group; while (top?.parent) top = top.parent;
  if (top !== root) return 0; // detached from the scene: a stale reference never keeps the loop alive
  let n = 0;
  walk(group, m => { if (m.userData.gteki_role === "ambient_crowd" && shown(m)) n += m.count ?? 0; });
  return n;
}
