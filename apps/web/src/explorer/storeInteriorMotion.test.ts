// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { describe, expect, it } from "vitest";
import { AMBIENT_FPS, MAX_DT_S, activeCrowd, createFrameLoop, findCrowd, type CrowdNode, type MotionMode } from "./storeInteriorMotion.ts";

/** A fake 60 Hz display: rAF callbacks run one per vsync; nothing runs on its own. */
function rig(fps: number = AMBIENT_FPS.desktop) {
  const q = new Map<number, (t: number) => void>();
  let next = 1, t = 0;
  const r = {
    mode: "idle" as MotionMode, fps, draws: [] as { now: number; dt: number }[], raf: 0, caf: 0,
    loop: null as unknown as ReturnType<typeof createFrameLoop>,
    vsync() { t += 1000 / 60; const run = [...q]; q.clear(); for (const [, cb] of run) cb(t); },
    run(ms: number) { for (const end = t + ms; t + 1000 / 60 <= end + 1e-6;) r.vsync(); },
    get queued() { return q.size; },
  };
  r.loop = createFrameLoop({
    raf: cb => { r.raf++; q.set(next, cb); return next++; },
    caf: id => { r.caf++; q.delete(id); },
    mode: () => r.mode, fps: () => r.fps,
    draw: (now, dt) => { r.draws.push({ now, dt }); },
  });
  return r;
}

describe("frame loop", () => {
  it("draws a still scene once per request and then owns no frame", () => {
    const r = rig();
    r.loop.kick(); r.loop.kick(); r.loop.kick();
    expect(r.queued).toBe(1);
    r.run(1000);
    expect(r.draws).toHaveLength(1);
    expect(r.queued).toBe(0);
    expect(r.loop.pending).toBe(false);
  });

  it("caps an animating crowd at the desktop budget with steady dt", () => {
    const r = rig(AMBIENT_FPS.desktop);
    r.mode = "ambient"; r.loop.kick(); r.run(2000);
    expect(r.draws.length).toBeGreaterThanOrEqual(2 * 24);
    expect(r.draws.length).toBeLessThanOrEqual(2 * 30);
    for (const d of r.draws.slice(1)) { expect(d.dt).toBeGreaterThan(0.025); expect(d.dt).toBeLessThan(0.055); }
    expect(r.draws[0]!.dt).toBe(0);
    // Simulated time keeps up with real time: skipped vsyncs accumulate into dt, nothing is lost.
    const sim = r.draws.reduce((s, d) => s + d.dt, 0), span = (r.draws.at(-1)!.now - r.draws[0]!.now) / 1000;
    expect(sim).toBeCloseTo(span, 6);
  });

  it("caps the constrained tier lower, with dt inside the clamp", () => {
    const r = rig(AMBIENT_FPS.low);
    r.mode = "ambient"; r.loop.kick(); r.run(2000);
    expect(r.draws.length).toBeGreaterThanOrEqual(2 * 18);
    expect(r.draws.length).toBeLessThanOrEqual(2 * 22);
    expect(Math.max(...r.draws.map(d => d.dt))).toBeLessThanOrEqual(MAX_DT_S);
  });

  it("draws every vsync for a gesture or tween, then falls back to the cap", () => {
    const r = rig();
    r.mode = "native"; r.loop.kick(); r.run(1000);
    expect(r.draws.length).toBeGreaterThanOrEqual(59);
    r.draws.length = 0; r.mode = "ambient"; r.run(1000);
    expect(r.draws.length).toBeLessThanOrEqual(30);
    expect(r.draws.length).toBeGreaterThanOrEqual(24);
  });

  it("a gesture request during ambient draws on the next vsync", () => {
    const r = rig();
    r.mode = "ambient"; r.loop.kick(); r.run(500);
    r.draws.length = 0; r.loop.kick(); r.vsync();
    expect(r.draws).toHaveLength(1);
  });

  it("stops when the mode goes idle (crowd hidden or reduced motion)", () => {
    const r = rig();
    r.mode = "ambient"; r.loop.kick(); r.run(300);
    r.mode = "idle"; r.run(300);
    const n = r.draws.length;
    r.run(1000);
    expect(r.draws).toHaveLength(n);
    expect(r.queued).toBe(0);
  });

  it("stops when off (hidden, detached, lost, unsized) and restarts with dt 0", () => {
    const r = rig();
    r.mode = "ambient"; r.loop.kick(); r.run(300);
    r.mode = "off"; r.run(300);
    const n = r.draws.length;
    r.run(2000);
    expect(r.draws).toHaveLength(n);
    expect(r.queued).toBe(0);
    r.mode = "ambient"; r.loop.kick(); r.vsync();
    expect(r.draws.at(-1)!.dt).toBe(0);
  });

  it("cancel drops the pending frame and the clock; a long hidden gap never becomes a catch-up step", () => {
    const r = rig();
    r.mode = "ambient"; r.loop.kick(); r.run(300);
    r.loop.cancel();
    expect(r.queued).toBe(0);
    r.run(5000);
    r.loop.kick(); r.vsync();
    expect(r.draws.at(-1)!.dt).toBe(0);
  });

  it("clamps a stalled frame to MAX_DT_S", () => {
    const q: ((t: number) => void)[] = [], dts: number[] = [];
    const l = createFrameLoop({ raf: cb => q.push(cb), caf: () => {}, mode: () => "native", fps: () => 30, draw: (_, dt) => dts.push(dt) });
    l.kick(); q.shift()!(16); q.shift()!(16 + 4000);
    expect(dts).toEqual([0, MAX_DT_S]);
  });

  it("stop is final: cancels the pending frame and ignores kick and poke", () => {
    const r = rig();
    r.mode = "ambient"; r.loop.kick();
    expect(r.queued).toBe(1);
    r.loop.stop();
    expect(r.caf).toBe(1); expect(r.queued).toBe(0);
    r.loop.kick(); r.loop.poke(); r.run(1000);
    expect(r.draws).toHaveLength(0); expect(r.queued).toBe(0);
  });

  it("stop during a draw schedules nothing afterwards", () => {
    const q: ((t: number) => void)[] = [];
    const l = createFrameLoop({ raf: cb => q.push(cb), caf: () => {}, mode: () => "ambient", fps: () => 30, draw: () => l.stop() });
    l.kick(); q.shift()!(16);
    expect(q).toHaveLength(0); expect(l.pending).toBe(false);
  });

  it("poke starts only a loop the mode wants, once", () => {
    const r = rig();
    r.loop.poke(); expect(r.queued).toBe(0);
    r.mode = "ambient"; r.loop.poke(); r.loop.poke(); expect(r.queued).toBe(1);
    r.run(100); expect(r.draws.length).toBeGreaterThan(0);
  });

  it("keeps a single owner: a draw that kicks itself does not double-schedule", () => {
    const q: ((t: number) => void)[] = [];
    const l = createFrameLoop({ raf: cb => q.push(cb), caf: () => {}, mode: () => "native", fps: () => 30, draw: () => { l.kick(); l.kick(); } });
    l.kick();
    for (let i = 0; i < 5; i++) { q.shift()!(i * 16.7); expect(q).toHaveLength(1); }
  });
});

const node = (name: string, over: Partial<CrowdNode> = {}): CrowdNode => ({ name, visible: true, parent: null, children: [], userData: {}, ...over });
const add = (p: CrowdNode, c: CrowdNode) => { c.parent = p; (p.children as CrowdNode[]).push(c); return c; };
const crowdMesh = (group: CrowdNode, count: number, role = "ambient_crowd") => add(group, node("m", { count, userData: { gteki_role: role } }));

describe("crowd detection", () => {
  const scene = () => node("scene");
  it("finds the named group and sums drawn instances of ambient meshes only", () => {
    const s = scene(), holder = add(s, node("store-interior")), g = add(holder, node("ikebukuro_crowd"));
    crowdMesh(g, 30); crowdMesh(g, 12); crowdMesh(g, 99, "shadow");
    expect(findCrowd(s)).toBe(g);
    expect(activeCrowd(g, s)).toBe(42);
  });
  it("is zero with no group, a hidden group or parent, a hidden mesh, or no instances", () => {
    const s = scene(), holder = add(s, node("store-interior")), g = add(holder, node("ikebukuro_crowd"));
    expect(findCrowd(scene())).toBeNull(); expect(activeCrowd(null, s)).toBe(0);
    const m = crowdMesh(g, 5);
    expect(activeCrowd(g, s)).toBe(5);
    m.visible = false; expect(activeCrowd(g, s)).toBe(0); m.visible = true;
    g.visible = false; expect(activeCrowd(g, s)).toBe(0); g.visible = true;
    holder.visible = false; expect(activeCrowd(g, s)).toBe(0); holder.visible = true;
    m.count = 0; expect(activeCrowd(g, s)).toBe(0);
  });
  it("ignores a stale group that was removed from the scene", () => {
    const s = scene(), holder = add(s, node("store-interior")), g = add(holder, node("ikebukuro_crowd"));
    crowdMesh(g, 8);
    expect(activeCrowd(g, s)).toBe(8);
    holder.parent = null; (s.children as CrowdNode[]).length = 0;
    expect(activeCrowd(g, s)).toBe(0);
  });
  it("skips a hidden first floor and picks the visible upper floor's crowd (B2 hidden, 15F shown)", () => {
    const s = scene(), holder = add(s, node("store-interior")), root = add(holder, node("interior"));
    const b2 = add(root, node("floor-B2", { visible: false })), f15 = add(root, node("floor-15F"));
    const cb2 = add(b2, node("ikebukuro_crowd")), c15 = add(f15, node("ikebukuro_crowd"));
    crowdMesh(cb2, 20); crowdMesh(c15, 16);
    expect(findCrowd(s)).toBe(c15);
    expect(activeCrowd(findCrowd(s), s)).toBe(16);
    // The floor switches: the stale pick is inert, a fresh search follows the visible floor.
    b2.visible = true; f15.visible = false;
    expect(activeCrowd(c15, s)).toBe(0);
    expect(findCrowd(s)).toBe(cb2);
  });
  it("skips a zero-instance group and a group with only hidden meshes before an active one", () => {
    const s = scene(), a = add(s, node("a")), b = add(s, node("b")), c = add(s, node("c"));
    crowdMesh(add(a, node("ikebukuro_crowd")), 0);
    crowdMesh(add(b, node("ikebukuro_crowd")), 9).visible = false;
    const live = add(c, node("ikebukuro_crowd")); crowdMesh(live, 7);
    expect(findCrowd(s)).toBe(live);
  });
  it("is null when every floor is hidden or empty, or the root itself is hidden", () => {
    const s = scene(), f1 = add(s, node("f1", { visible: false })), f2 = add(s, node("f2", { visible: false })), f3 = add(s, node("f3"));
    crowdMesh(add(f1, node("ikebukuro_crowd")), 4); crowdMesh(add(f2, node("ikebukuro_crowd")), 4); add(f3, node("ikebukuro_crowd"));
    expect(findCrowd(s)).toBeNull();
    f1.visible = true; expect(findCrowd(s)).not.toBeNull();
    s.visible = false; expect(findCrowd(s)).toBeNull();
  });
  it("does not enter hidden subtrees (no scan of other floors)", () => {
    const s = scene(), hidden = add(s, node("f", { visible: false })), live = add(s, node("g"));
    let reads = 0; const spy = add(hidden, node("deep"));
    Object.defineProperty(spy, "children", { get() { reads++; return []; } });
    crowdMesh(add(live, node("ikebukuro_crowd")), 3);
    findCrowd(s);
    expect(reads).toBe(0);
  });
});
