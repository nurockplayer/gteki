// Orange Road east lane or_s__or_n (2026-12-17 JST): the shipped Ikebukuro crowd (every graph edge, crowd_lanes.json, the
// ticket-gate queues, desktop 150 / phone 56 walkers, morning band) read back from the instances it draws. Dense two-way
// traffic is placed only through buildCrowd's own `arrivals` hook, on real edges; nothing extends the lane or the graph.
// Floor truth is the east ramp from test/orange-road.test.ts (27.58 m TP, +0.33 m over s = 64.735..69.310 m on its wall
// frame), which that test holds to the walkable GLB ground within 0.01 m. The
// floor, contact-shadow and join checks are plain assertions. The floor and shadow ones need the lane polyline to break at
// the ramp foot and head (graph geometry); the crowd only follows the polyline. Gate arrivals (#627) are not asserted here.
// Feet and off-lane shadows are held to the graph elevation at each walker's own arc (graphZ),
// not at a clamped projection onto whichever segment is nearest, which misread a laterally offset walker by up to 11 mm.
// High-tier soles are held to the floor under each sole point's own XY (graph profile, and
// the measured ramp on the lane), not under the walker's origin: a sole 0.2 m fore/aft on the 7 % ramp sits 1.5 cm off it.
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { buildCrowd, type Lane } from "./crowd.ts";
import crowdLanes from "./crowd_lanes.json";
import graph from "../gteki/graph.json";
import station from "../gteki/station.json";

type XY = { x: number; y: number };
type Edge = Parameters<typeof buildCrowd>[1][number];
const edges = graph.edges as Edge[];
const edge = (id: string) => edges.find(e => e.id === id)!;
const lanes = crowdLanes.lanes as Record<string, Lane>;
const gates = (graph as { nodes: { id: string; kind?: string }[] }).nodes.filter(n => n.kind === "ticket_gate").map(n => n.id);
const toRenderer = (x: number, y: number, z: number) => new THREE.Vector3(x, z, -y);
const LANE = "or_s__or_n", GATE_PATHS = ["sp_m__g_jr_s", "c_mid__g_jr_c1"];
const MOUTHS = { or_n: [LANE, "c_w__or_n", "or_n__c_mid"], or_s: [LANE, "sp_m__or_s", "or_s__sw_h"] };
const FOCUS = [...new Set([...MOUTHS.or_n, ...MOUTHS.or_s])];
const TIERS = ["high", "low"] as const;
type Tier = (typeof TIERS)[number];

// Wall frame and measured floor, copied from test/orange-road.test.ts.
const W = Math.hypot(14.922, 34.708), wx = 14.922 / W, wy = 34.708 / W;
const stationing = (x: number, y: number) => (x + 87.535) * wx + (y + 20.144) * wy;
const wallOffset = (x: number, y: number) => (x + 87.535) * wy - (y + 20.144) * wx;
const floorAt = (s: number) => 27.58 + 0.33 * Math.min(1, Math.max(0, (s - 64.735) / 4.575));
const RAMP = [64.735, 69.31] as const, STRIP = [-3.101, -0.599] as const;

const polys = (station.coverage.areas as { status: string; polygon?: XY[] }[])
  .filter(a => a.status === "routable" && a.polygon).map(a => a.polygon!);
const inPoly = (x: number, y: number, poly: XY[]) => {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!, b = poly[j]!;
    if ((a.y > y) !== (b.y > y) && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
};

interface Seg { edge: string; ax: number; ay: number; ux: number; uy: number; len: number; along: number; za: number; zb: number; lane?: Lane }
const segs: Seg[] = [];
for (const id of [...FOCUS, ...GATE_PATHS]) {
  const g = edge(id).geometry;
  for (let k = 1, along = 0; k < g.length; k++) {
    const a = g[k - 1]!, b = g[k]!, len = Math.hypot(b.x - a.x, b.y - a.y);
    segs.push({ edge: id, ax: a.x, ay: a.y, ux: (b.x - a.x) / len, uy: (b.y - a.y) / len, len, along, za: a.z!, zb: b.z!, lane: lanes[id] });
    along += len;
  }
}
const hlen = (id: string) => segs.filter(s => s.edge === id).reduce((sum, s) => sum + s.len, 0);
const LANE_M = hlen(LANE);

/** The focus or gate-path segment whose lane band (+0.15 m for the high tier's torso sway) holds this ENU point, nearest the centreline. */
function locate(x: number, y: number) {
  let best: { s: Seg; d: number } | null = null, bestOff = Infinity;
  for (const s of segs) {
    const rx = x - s.ax, ry = y - s.ay, d = rx * s.ux + ry * s.uy, off = rx * s.uy - ry * s.ux; // + is right of from→to
    if (d < -0.15 || d > s.len + 0.15 || Math.abs(off) >= Math.abs(bestOff)) continue;
    const bin = s.lane ? Math.min(s.lane.left.length - 1, Math.max(0, Math.floor((s.along + d) / s.lane.stepM))) : 0;
    if (off < -(s.lane?.left[bin] ?? 0) - 0.15 || off > (s.lane?.right[bin] ?? 0) + 0.15) continue;
    bestOff = off;
    best = { s, d };
  }
  return best;
}
/**
 * Graph elevation under a drawn walker on edge `e`. sampleWalker puts it at centre(arc) plus a sideways offset square to the
 * segment holding that arc, so the arc is exact on a segment whose foot point lies inside it; inside a bend two can, and the
 * walker faces its own (heading hx, hy). Otherwise (a torso a few mm past an outer corner) the nearest segment's foot,
 * continued along the edge's own z profile instead of clamped to that segment.
 */
function graphZ(e: string, x: number, y: number, hx: number, hy: number, near: { s: Seg; d: number }) {
  const own = segs.filter(s => s.edge === e);
  let best = Infinity, arc = near.s.along + near.d;
  for (const s of own) {
    const rx = x - s.ax, ry = y - s.ay, d = rx * s.ux + ry * s.uy, turn = Math.abs(hx * s.uy - hy * s.ux);
    if (d >= -1e-4 && d <= s.len + 1e-4 && Math.abs(rx * s.uy - ry * s.ux) < 3 && turn < best) { best = turn; arc = s.along + d; }
  }
  const s = own.find(q => arc <= q.along + q.len) ?? own.at(-1)!;
  return s.za + (s.zb - s.za) * Math.min(1, Math.max(0, (arc - s.along) / s.len));
}
/** Beyond a gate line (up to 3 m on, within 1 m of the gate path's last leg): the paid side. */
const pastGate = (x: number, y: number) => GATE_PATHS.some(id => {
  const s = segs.filter(q => q.edge === id).at(-1)!, rx = x - s.ax, ry = y - s.ay, d = rx * s.ux + ry * s.uy - s.len;
  return d > 0.05 && d < 3 && Math.abs(rx * s.uy - ry * s.ux) < 1;
});
const pointAt = (id: string, m: number) => {
  const s = segs.find(q => q.edge === id && m <= q.along + q.len) ?? segs.filter(q => q.edge === id).at(-1)!;
  const t = (m - s.along) / s.len;
  return toRenderer(s.ax + s.ux * (m - s.along), s.ay + s.uy * (m - s.along), s.za + (s.zb - s.za) * t);
};

// Placed walkers (agent index order), metres of horizontal distance from each edge's first point; offset is to the walker's right.
const place = (id: string, metres: number[], forward: boolean) =>
  metres.map((m, k) => ({ id, fraction: m / hlen(id), forward, offset: k % 2 ? 0.45 : -0.45 }));
const ARRIVALS = [
  // Head-on on the east ramp (lane metres 84.4..89.0): 8 uphill from the south, 8 downhill from the north.
  ...place(LANE, [70, 71.2, 72.4, 73.6, 74.8, 76, 77.2, 78.4], true),
  ...place(LANE, [95, 96.2, 97.4, 98.6, 99.8, 101, 102.2, 103.4], false),
  // North mouth or_n: both ways in the lane mouth, plus the Central west hall and Central concourse converging on it.
  ...place(LANE, [108, 111, 114], true), ...place(LANE, [121, 124], false),
  ...place("c_w__or_n", [2.5, 7.5, 12.5], true), ...place("or_n__c_mid", [6, 11, 16, 21], false),
  // South mouth or_s: both ways in the lane mouth, plus the South passage from both sides.
  ...place(LANE, [9, 12, 15], false), ...place(LANE, [2, 5], true),
  ...place("sp_m__or_s", [16, 21, 26], true), ...place("or_s__sw_h", [6, 11, 16], false),
];

const note = (list: string[], text: string) => { if (list.length < 6) list.push(text); };

function simulate(tier: Tier, kind: "crossing" | "exposure") {
  const crossing = kind === "crossing", count = tier === "high" ? 150 : 56, dt = crossing ? 1 / 60 : 1 / 30;
  const contact = new THREE.Mesh(new THREE.PlaneGeometry(0.44, 0.36), new THREE.MeshBasicMaterial());
  const crowd = buildCrowd(THREE, edges, toRenderer, count, new THREE.Texture(), lanes, "morning", gates, contact,
    undefined, undefined, undefined, undefined, undefined, crossing ? ARRIVALS : undefined);
  const mesh = (name: string) => crowd.group.children.find(c => c.name === name) as THREE.InstancedMesh;
  const body = mesh(tier === "low" ? "crowd_low" : "crowd_torso"), shoe = tier === "high" ? mesh("crowd_shoe") : null;
  const shadow = mesh("commuter-contact-shadows");
  // Test the actual rendered heel, ball and toe at their own XY, including stance roll.
  // A few centreline samples miss the pivot vertex when the shoe rolls off its toe.
  const sole: THREE.Vector3[] = [];
  if (shoe) {
    const p = shoe.geometry.getAttribute("position");
    for (let vtx = 0; vtx < p.count; vtx++) {
      if (p.getY(vtx) <= -0.045) sole.push(new THREE.Vector3().fromBufferAttribute(p, vtx));
    }
    expect(sole.length).toBeGreaterThan(3);
  }
  // Crossing: an overhead view of the whole lane and both mouths (nothing there relocates). Exposure: eye height in the
  // lane 20 m south of the ramp foot, looking up it, so far walkers relocate around this viewer as in the explorer.
  let camera: THREE.Camera;
  if (crossing) {
    camera = new THREE.OrthographicCamera(-75, 75, 75, -75, 0.1, 400);
    camera.position.set(-70, 180, -20);
    camera.lookAt(-70, 0, -19.9);
  } else {
    camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 300);
    camera.position.copy(pointAt(LANE, 64)).y += 1.6;
    camera.lookAt(pointAt(LANE, 110).setY(29.1));
  }
  camera.updateMatrixWorld(true);
  const render = () => body.onBeforeRender(null as never, null as never, camera, null as never, null as never, null as never);

  const r = {
    feetLo: Infinity, feetHi: -Infinity, floorDev: 0, floorAt: "", stripOut: [] as string[], unroutable: [] as string[],
    pastGate: [] as string[], gap: Infinity, gapAt: "", stall: 0, stallAt: "", lanePops: [] as string[], mouthPops: [] as string[],
    blinks: [] as string[], up: new Set<number>(), down: new Set<number>(), north: new Set<number>(), south: new Set<number>(),
    laneFrames: 0, reversals: 0, gateToward: 0, gateAway: 0, shadowLane: [0, 0] as [number, number], shadowNext: [0, 0] as [number, number], shadowRamp: 0,
    shadowDev: 0, shadowAt: "", maxJump: 0, jumpAt: "",
    joins: { or_n: { into: 0, out: 0, other: 0 }, or_s: { into: 0, out: 0, other: 0 } },
  };
  const prev = Array.from({ length: count }, () => ({ x: NaN, y: NaN, on: "", hidden: false, fwd: false }));
  const anchor = Array.from({ length: count }, () => ({ x: NaN, y: NaN, t: 0 }));
  const m = new THREE.Matrix4(), ms = new THREE.Matrix4(), v = new THREE.Vector3(), w = new THREE.Vector3(), h = new THREE.Vector3();
  render();
  for (let f = 1; f * dt <= (crossing ? 30 : 60) + 1e-9; f++) {
    const t = f * dt;
    crowd.update(dt, t);
    render();
    const seen: { x: number; y: number }[] = [];
    for (let i = 0; i < count; i++) {
      const p = prev[i]!, a = anchor[i]!;
      body.getMatrixAt(i, m);
      if (m.elements[5] === 0) {
        if (crossing && p.on && !GATE_PATHS.includes(p.on)) note(r.blinks, `${i} vanished on ${p.on} at ${t.toFixed(2)} s`);
        Object.assign(p, { x: NaN, y: NaN, on: "", hidden: true });
        a.x = NaN;
        continue;
      }
      v.setFromMatrixPosition(m);
      h.setFromMatrixColumn(m, 2);
      const x = v.x, y = -v.z, at = locate(x, y);
      if (x > -125 && x < -10 && y > -50 && y < 90 && !polys.some(q => inPoly(x, y, q))) note(r.unroutable, `${i} (${x.toFixed(2)}, ${y.toFixed(2)}) at ${t.toFixed(2)} s`);
      if (pastGate(x, y)) note(r.pastGate, `${i} (${x.toFixed(2)}, ${y.toFixed(2)}) at ${t.toFixed(2)} s`);
      if (!at) {
        Object.assign(p, { x, y, on: "", hidden: false });
        a.x = NaN;
        continue;
      }
      const e = at.s.edge, onGate = GATE_PATHS.includes(e), along = at.s.along + at.d, s = stationing(x, y);
      const gz = graphZ(e, x, y, h.x, -h.z, at);
      const fwd = h.x * at.s.ux - h.z * at.s.uy > 0; // heading from→to (north on the lane, into the gate on a gate path)
      if (crossing && p.hidden && f > 1) note(r.blinks, `${i} appeared on ${e} at ${t.toFixed(2)} s`);
      // Rendered feet over the floor: the low tier's instance origin; the high tier's lowest shoe-sole point, each point
      // against the graph floor (dg) and the measured lane floor (dm) at its own XY.
      let dg = v.y - gz, dm = v.y - floorAt(s);
      if (shoe) {
        dg = dm = Infinity;
        for (const sd of [0, 1]) {
          shoe.getMatrixAt(2 * i + sd, ms);
          for (const l of sole) {
            w.copy(l).applyMatrix4(ms);
            const px = w.x, py = -w.z;
            dg = Math.min(dg, w.y - graphZ(e, px, py, h.x, -h.z, { s: at.s, d: at.d + (px - x) * at.s.ux + (py - y) * at.s.uy }));
            dm = Math.min(dm, w.y - floorAt(stationing(px, py)));
          }
        }
      }
      r.feetLo = Math.min(r.feetLo, dg);
      r.feetHi = Math.max(r.feetHi, dg);
      shadow.getMatrixAt(i, ms);
      const unshaded = ms.elements[0] === 0 ? 1 : 0; // [with, without] a contact shadow
      // A drawn shadow lies 0.012 m over the floor the walker stands on (the measured ramp floor on the lane).
      const ground = e === LANE ? floorAt(s) : gz;
      if (!unshaded && Math.abs(ms.elements[13]! - 0.012 - ground) > r.shadowDev) {
        r.shadowDev = Math.abs(ms.elements[13]! - 0.012 - ground); r.shadowAt = `${e} ${along.toFixed(2)} m, ${t.toFixed(2)} s`;
      }
      if (e === LANE) {
        r.laneFrames++;
        (fwd ? r.north : r.south).add(i);
        if (p.on === LANE && p.fwd !== fwd) r.reversals++;
        if (Math.abs(dm) > r.floorDev) { r.floorDev = Math.abs(dm); r.floorAt = `walker ${i} lane ${along.toFixed(2)} m, ${fwd ? "uphill" : "downhill"}, ${t.toFixed(2)} s`; }
        if (s >= RAMP[0] && s <= RAMP[1]) (fwd ? r.up : r.down).add(i);
        const o = wallOffset(x, y);
        if (s > -17 && s < 84 && (o < STRIP[0] + 0.15 || o > STRIP[1] - 0.15)) note(r.stripOut, `${i} offset ${o.toFixed(3)} at s ${s.toFixed(2)}, ${t.toFixed(2)} s`);
        if (s < RAMP[0] - 1 || s > RAMP[1] + 1) r.shadowLane[unshaded]++;
        else if (s > RAMP[0] + 0.3 && s < RAMP[1] - 0.3 && !unshaded) r.shadowRamp++; // a flat disc would cut the slope
      } else if (!onGate) r.shadowNext[unshaded]++;
      if (onGate) r[fwd ? "gateToward" : "gateAway"]++;
      // Joining one edge from another at a mouth.
      if (p.on && p.on !== e) {
        for (const [mouth, ids] of Object.entries(MOUTHS) as [keyof typeof MOUTHS, string[]][]) {
          if (!ids.includes(p.on) || !ids.includes(e)) continue;
          const j = r.joins[mouth];
          if (e === LANE) j.into++; else if (p.on === LANE) j.out++; else j.other++;
        }
      }
      // Popping: a drawn walker that moves > 0.15 m in one 1/60 s frame (≈ 9 m/s; walking plus a sidestep is < 5 m/s).
      if (crossing && p.on && !onGate) {
        const jump = Math.hypot(x - p.x, y - p.y);
        if (jump > r.maxJump) { r.maxJump = jump; r.jumpAt = `${i} ${p.on}→${e} at ${along.toFixed(1)} m, ${t.toFixed(2)} s`; }
        if (jump > 0.15) {
          const interior = e === LANE && p.on === LANE && along > 3 && along < LANE_M - 3;
          note(interior ? r.lanePops : r.mouthPops, `${i} ${jump.toFixed(2)} m ${p.on}→${e} at ${along.toFixed(1)} m, ${t.toFixed(2)} s`);
        }
      }
      // Sticking: in the lane or a mouth edge (gate lines stand by design), < 0.25 m of progress for > 4 s.
      if (onGate || !(Math.hypot(x - a.x, y - a.y) < 0.25)) Object.assign(a, { x, y, t });
      else if (t - a.t > r.stall) { r.stall = t - a.t; r.stallAt = `${i} on ${e} at ${along.toFixed(1)} m, ${t.toFixed(2)} s`; }
      for (const q of seen) {
        const d = Math.hypot(x - q.x, y - q.y);
        if (d < r.gap) { r.gap = d; r.gapAt = `${e} ${along.toFixed(1)} m, ${t.toFixed(2)} s`; }
      }
      seen.push({ x, y });
      Object.assign(p, { x, y, on: e, hidden: false, fwd });
    }
  }
  crowd.dispose();
  const { up, down, north, south, ...rest } = r;
  console.info(`orange-crowd ${tier} ${kind} ${new Date().toISOString()} UTC ${JSON.stringify({ ...rest, up: up.size, down: down.size, north: north.size, south: south.size })}`);
  return r;
}
const runs = new Map<string, ReturnType<typeof simulate>>();
const run = (tier: Tier, kind: "crossing" | "exposure") =>
  runs.get(tier + kind) ?? runs.set(tier + kind, simulate(tier, kind)).get(tier + kind)!;

describe("orange lane crowd: dense two-way crossings on the ramp and at both mouths", () => {
  it.each(TIERS)("%s tier: walks both ways over the ramp and through both mouths on the lane's own floor, inside the public strip", tier => {
    const r = run(tier, "crossing");
    expect(r.up.size, "uphill walkers on the ramp").toBeGreaterThanOrEqual(4);
    expect(r.down.size, "downhill walkers on the ramp").toBeGreaterThanOrEqual(4);
    for (const j of Object.values(r.joins)) {
      expect(j.out).toBeGreaterThanOrEqual(2);
      expect(j.into + j.out + j.other).toBeGreaterThanOrEqual(4);
    }
    // Drawn feet follow the graph polyline the crowd walks (the high tier's flat sole rocks a few mm through a stance).
    if (tier === "low") expect(Math.max(-r.feetLo, r.feetHi)).toBeLessThanOrEqual(0.001);
    else { expect(r.feetLo).toBeGreaterThanOrEqual(-0.02); expect(r.feetHi).toBeLessThanOrEqual(0.01); }
    expect(r.shadowNext[0], "contact shadows drawn on the flat mouth edges").toBeGreaterThan(0);
    expect(r.gateToward, "walkers on the JR South / Central 1 gate paths").toBeGreaterThan(0);
    expect(r.stripOut).toEqual([]);
    expect(r.unroutable).toEqual([]);
    expect(r.pastGate).toEqual([]);
    expect(r.gap, r.gapAt).toBeGreaterThanOrEqual(tier === "low" ? 0.4 : 0.3); // high: torso origin, a few cm off the feet
    expect(r.stall, r.stallAt).toBeLessThanOrEqual(4);
    expect(r.lanePops).toEqual([]);
    expect(r.blinks).toEqual([]);
  }, 60_000);

  it.each(TIERS)("%s tier: the default station (no placed walkers) sends people both ways through the lane", tier => {
    const r = run(tier, "exposure");
    expect(r.north.size).toBeGreaterThanOrEqual(1);
    expect(r.south.size).toBeGreaterThanOrEqual(1);
    expect(r.stripOut).toEqual([]);
    expect(r.unroutable).toEqual([]);
    expect(r.stall, r.stallAt).toBeLessThanOrEqual(4);
  }, 60_000);
});

describe("orange lane crowd: floor, contact shadows and joins (walkfix17)", () => {
  it.each(TIERS)("%s tier: stands lane walkers on the measured ramp floor both ways", tier => {
    const r = run(tier, "crossing");
    expect(r.up.size).toBeGreaterThanOrEqual(4);
    expect(r.down.size).toBeGreaterThanOrEqual(4);
    // Low: the instance origin is the feet. High: the lowest sole point against the measured floor under that point.
    expect(r.floorDev, r.floorAt).toBeLessThanOrEqual(tier === "low" ? 0.005 : 0.025);
  }, 60_000);
  it.each(TIERS)("%s tier: grounds walkers with a contact shadow on every level stretch of the lane, and none on the ramp", tier => {
    const r = run(tier, "crossing");
    expect(r.shadowLane[0], "shaded lane frames off the ramp").toBeGreaterThan(0);
    expect(r.shadowLane[1], "unshaded lane frames off the ramp").toBe(0);
    expect(r.shadowRamp, "shaded frames on the ramp slope").toBe(0);
    expect(r.shadowDev, r.shadowAt).toBeLessThanOrEqual(0.002);
  }, 60_000);
  it.each(TIERS)("%s tier: joins and leaves the lane at both mouths, and passes its pinches, without a drawn jump", tier => {
    const r = run(tier, "crossing");
    expect(r.mouthPops).toEqual([]);
    expect(r.lanePops).toEqual([]);
    expect(r.blinks).toEqual([]);
    expect(r.maxJump, r.jumpAt).toBeLessThanOrEqual(0.15);
  }, 60_000);
});
