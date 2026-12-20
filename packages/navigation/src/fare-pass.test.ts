import { describe, expect, it } from "vitest";
import { validateBundle } from "@gteki/schema";
import type { Edge, StationBundle, Weekday } from "@gteki/schema";
import { createRouter, explainNoPath } from "./index.ts";
import type { RouteFailure, RouteProfile, RouteResult } from "./index.ts";
import { createRouterForTest } from "./router.ts";
import { FARE_PASS_THROUGH } from "./fareState.ts";
import { createSyntheticBundle, syntheticEdge } from "./fixtures.ts";

// #2255 A10: a ticketed route never enters the paid area through one boundary and leaves it through another (no ride
// edges exist, so that is a tap in, tap out used as a passage). Invented graphs only.
const T: RouteProfile = { fare: "ticketed", stepFree: false };
const TS: RouteProfile = { fare: "ticketed", stepFree: true };
const EVIDENCE = { sourceIds: ["fixture-access"], method: "synthetic-fixture", checkedDate: "2026-10-20" };
const win = (open: string, close: string, days?: Weekday[]): NonNullable<Edge["hours"]> => ({ kind: "window", open, close, ...(days ? { days } : {}), evidence: EVIDENCE });
const E = (id: string, from: string, to: string, o: Partial<Edge> = {}) => syntheticEdge(id, from, to, o);
const P = (id: string, from: string, to: string, o: Partial<Edge> = {}) => E(id, from, to, { paid: true, ...o });
const G = (id: string, from: string, to: string, o: Partial<Edge> = {}) => E(id, from, to, { mode: "gate", paid: true, crossesFareBoundary: true, ...o });
const NOEV = { accessEvidence: null } as const;
const EXTRA = ["p1", "p2", "p3", "p4", "c", "q", "m", "pl", "pl2", "pp"];

function bundleOf(edges: Edge[]): StationBundle {
  const b = createSyntheticBundle(edges);
  EXTRA.forEach((id, i) => b.nodes.push({ id, floorId: "concourse", position: { x: 30 + 10 * i, y: 5, z: 0 }, kind: "junction", inOut: null, sourceRefs: [] }));
  expect(validateBundle(b).filter((issue) => issue.level === "error")).toEqual([]);
  return b;
}
const route = (edges: Edge[], from: string | string[], to: string | string[], profile = T) => createRouter(bundleOf(edges)).route(from, to, profile);
const ids = (r: RouteResult | RouteFailure) => (r.ok ? r.steps.map((s) => s.edgeId) : `${r.reason}${"detail" in r ? `:${String(r.detail)}` : ""}`);
const PASS = `no_path:${FARE_PASS_THROUGH}`;

// start–a unpaid, a⇄p1 gate, p1–p2 paid, p2⇄goal gate: 40 m of tap in, tap out.
const THROUGH = [E("start-a", "start", "a"), G("gate-in", "a", "p1"), P("paid-walk", "p1", "p2"), G("gate-out", "p2", "goal")];
const PASSAGE = E("passage", "start", "goal", { lengthM: 300 });

describe("ticketed routes never pass through the paid area", () => {
  it("takes the longer legal passage over a cheaper tap-through to the same endpoint, under the requested profile", () => {
    const r = route([...THROUGH, PASSAGE], "start", "goal");
    expect(ids(r)).toEqual(["passage"]);
    expect(r.ok && r.profile).toEqual(T);
  });

  it("refuses with a stable discriminant when only a tap-through connects, and a plain no_path otherwise", () => {
    const r = route([...THROUGH, E("goal-c", "goal", "c")], "start", "goal");
    expect(ids(r)).toBe(PASS);
    expect(r.ok ? "" : r.message).toMatch(/paid area/);
    expect(ids(route([...THROUGH, E("goal-c", "goal", "c"), E("iso", "q", "m")], "start", "q"))).toBe("no_path");
  });

  it("keeps boarding, alighting and gates as endpoints", () => {
    const edges = [...THROUGH, PASSAGE];
    expect(ids(route(edges, "start", "p2"))).toEqual(["start-a", "gate-in", "paid-walk"]);
    expect(ids(route(edges, "p1", "start"))).toEqual(["gate-in", "start-a"]);
    expect(ids(route(edges, "p2", "goal"))).toEqual(["gate-out"]);
    expect(ids(route(edges, "start", "p1"))).toEqual(["start-a", "gate-in"]);
  });

  // A paid start p1 leaves at out1 (allowed: nothing entered yet), then may not tap in at in2 and out again at out2.
  const OIO = [P("p1-pp", "p1", "pp"), G("out1", "p1", "a"), E("start-a", "start", "a"), G("in2", "a", "p3"), P("p3-p4", "p3", "p4"),
    G("out2", "p4", "goal"), E("goal-c", "goal", "c")];
  it("OIO: after an initial paid start exits, a re-entry may not exit again (bare-node origin)", () => {
    expect(ids(route([...OIO, E("a-goal", "a", "goal", { lengthM: 300 })], "p1", "goal"))).toEqual(["out1", "a-goal"]);
    expect(ids(route(OIO, "p1", "goal"))).toBe(PASS);
  });

  it("keeps a true paid→unpaid→paid transfer", () => {
    expect(ids(route(OIO, "p1", "p4"))).toEqual(["out1", "in2", "p3-p4"]);
  });

  // in at gate-in, paid→paid transfer gate xfer to q, then out at q-out.
  const XFER = [...THROUGH.slice(0, 3), G("xfer", "p2", "q"), P("q-m", "q", "m"), G("q-out", "m", "goal"), E("goal-c", "goal", "c")];
  it("keeps paid→paid transfer gates, from an entry or a paid start, but not as a way back out after entering", () => {
    expect(ids(route(XFER, "start", "m"))).toEqual(["start-a", "gate-in", "paid-walk", "xfer", "q-m"]);
    expect(ids(route(XFER, "p1", "goal"))).toEqual(["paid-walk", "xfer", "q-m", "q-out"]);
    expect(ids(route(XFER, "start", "goal"))).toBe(PASS);
  });

  it("C2: no tap in, tap out on the way to a paid goal either", () => {
    const edges = [...THROUGH, E("goal-c", "goal", "c"), G("gate-again", "c", "p3"), P("paid-far", "p3", "p4"),
      E("start-q", "start", "q", { lengthM: 300 }), G("gate-q", "q", "p4")];
    expect(ids(route(edges, "start", "p4"))).toEqual(["start-q", "gate-q"]);
  });

  it("C3: two gates meeting at a landing with no side of its own read as in, then out; the landing stays an endpoint", () => {
    const edges = [E("start-a", "start", "a"), G("gate-in", "a", "m"), G("gate-out", "m", "goal"), PASSAGE];
    expect(ids(route(edges, "start", "goal"))).toEqual(["passage"]);
    expect(ids(route(edges, "start", "m"))).toEqual(["start-a", "gate-in"]);
  });

  it("C4: a landing whose only paid edge is an inbound one-way escalator is still paid", () => {
    const edges = [E("start-a", "start", "a"), G("gate-in", "a", "m"), G("gate-out", "m", "goal"), P("plat", "pl", "pl2"),
      P("esc-up", "pl", "m", { mode: "escalator", direction: "forward" }), PASSAGE];
    expect(ids(route(edges, "start", "goal"))).toEqual(["passage"]);
  });

  it("C5/C6b/C12: an unevidenced paid interior, unevidenced endpoints or a closed paid stub do not hide the pass-through", () => {
    const c5 = [E("start-a", "start", "a"), G("gate-in", "a", "p1"), P("paid-walk", "p1", "p2", NOEV), G("gate-out", "p2", "goal"), PASSAGE];
    expect(ids(route(c5, "start", "goal"))).toEqual(["passage"]);
    expect(ids(route([...THROUGH, E("passage", "start", "goal", { lengthM: 300, ...NOEV })], "start", "goal"))).toEqual(["passage"]);
    expect(ids(route([...THROUGH, PASSAGE, P("stub", "goal", "pp", { closed: true })], "start", "goal"))).toEqual(["passage"]);
  });

  it("C6: the legal alternative may use an unevidenced link (ticketed allows it, reported), no over-refusal", () => {
    const r = route([...THROUGH, E("start-q", "start", "q"), E("q-c", "q", "c", { lengthM: 280, ...NOEV }), E("c-goal", "c", "goal")], "start", "goal");
    expect(ids(r)).toEqual(["start-q", "q-c", "c-goal"]);
    expect(r.ok && r.unknowns.find((u) => u.kind === "paid")?.edgeIds).toEqual(["q-c"]);
  });

  it("controls: a paid walk without a boundary is not an entry; unknown boundaries and sides keep today's behaviour", () => {
    const c10 = [E("start-a", "start", "a"), P("a-p1", "a", "p1"), P("p1-p2", "p1", "p2"), E("p2-goal", "p2", "goal"), PASSAGE];
    expect(ids(route(c10, "start", "goal"))).toEqual(["start-a", "a-p1", "p1-p2", "p2-goal"]);
    // Gates without access evidence: no known crossing, so nothing to refuse (reported UNKNOWN as before).
    const unknownGates = [E("start-a", "start", "a"), G("gate-in", "a", "p1", NOEV), P("paid-walk", "p1", "p2"), G("gate-out", "p2", "goal", NOEV), PASSAGE];
    const r = route(unknownGates, "start", "goal");
    expect(ids(r)).toEqual(["start-a", "gate-in", "paid-walk", "gate-out"]);
    expect(r.ok && r.unknowns.find((u) => u.kind === "fare_boundary")?.edgeIds).toEqual(["gate-in", "gate-out"]);
    // A boundary between landings with no evidenced side anywhere: direction UNKNOWN, nothing decided.
    expect(ids(route([G("g1", "start", "m"), G("g2", "m", "goal")], "start", "goal"))).toEqual(["g1", "g2"]);
    // unpaid_only is untouched (never crosses a boundary at all).
    expect(ids(route([...THROUGH, PASSAGE], "start", "goal", { fare: "unpaid_only", stepFree: false }))).toEqual(["passage"]);
  });

  it("C9: step-free with stairs as the only legal way is a pass-through no_path that explain still blames on stepFree", () => {
    const b = bundleOf([...THROUGH, E("stairs", "start", "goal", { mode: "stairs", lengthM: 300 })]);
    const router = createRouter(b);
    expect(ids(router.route("start", "goal", TS))).toBe(PASS);
    expect(explainNoPath(router, b, "start", "goal", TS)).toMatchObject({ kind: "option", options: [expect.objectContaining({ option: "stepFree" })] });
  });

  it("strict hours: an unknown-hours legal passage is excluded and the refusal is a pass-through no_path", () => {
    const edges = [...THROUGH, E("passage", "start", "goal", { lengthM: 300, hours: null })];
    expect(ids(route(edges, "start", "goal", { ...T, hours: "require_known" }))).toBe(PASS);
    const warned = route(edges, "start", "goal");
    expect(ids(warned)).toEqual(["passage"]);
    expect(warned.ok && warned.unknowns.map((u) => u.kind)).toContain("hours");
  });

  it("timed: waits for the legal passage instead of tapping through, exactly as the unpruned search does", () => {
    const b = bundleOf([...THROUGH, E("passage", "start", "goal", { lengthM: 300, hours: win("06:00", "07:00") })]);
    const at: RouteProfile = { ...T, at: { weekday: "mon", minutes: 300 } };
    const r = createRouter(b).route("start", "goal", at);
    expect(ids(r)).toEqual(["passage"]);
    expect(r.ok && r.waitSeconds).toBe(3600);
    expect(createRouterForTest(b, { unpruned: true }).route("start", "goal", at)).toEqual(r);
    const never = bundleOf([...THROUGH, E("passage", "start", "goal", { lengthM: 300, hours: win("06:00", "07:00", []) })]);
    expect(ids(createRouter(never).route("start", "goal", at))).toBe(PASS);
  });

  // #2259 REENTRY: from paid pp, out at o1 and back in at i1 reaches p2 for 20; the inside walk costs 50.
  const REENTRY = [E("start-a", "start", "a"), G("o1", "pp", "a"), G("i1", "a", "p2"), G("i-other", "a", "other"), P("pp-p2", "pp", "p2", { lengthM: 50 })];
  it("REENTRY: a paid start never leaves and re-enters the same operator's paid area while an inside route exists", () => {
    expect(ids(route(REENTRY, "pp", "p2"))).toEqual(["pp-p2"]);
    const b = bundleOf([...REENTRY, E("goal-c", "goal", "c", { hours: win("00:00", "24:00") })]);
    const at: RouteProfile = { ...T, at: { weekday: "mon", minutes: 0 } };
    const timed = createRouter(b).route("pp", "p2", at);
    expect(ids(timed)).toEqual(["pp-p2"]);
    expect(createRouterForTest(b, { unpruned: true }).route("pp", "p2", at)).toEqual(timed);
  });

  it("REENTRY: without an inside route under the profile, today's out-and-back-in stays (step-free, true transfer)", () => {
    const stairs = REENTRY.map((e) => (e.id === "pp-p2" ? P("pp-p2", "pp", "p2", { lengthM: 50, mode: "stairs" }) : e));
    expect(ids(route(stairs, "pp", "p2", TS))).toEqual(["o1", "i1"]);
    expect(ids(route(stairs, "pp", "p2"))).toEqual(["pp-p2"]);
  });

  it("REENTRY: a start of UNKNOWN side that walks onto the paid area is held to the same rule (#2265)", () => {
    // c has only an unevidenced link to pp, so its side is UNKNOWN.
    expect(ids(route([...REENTRY, E("c-pp", "c", "pp", NOEV)], "c", "p2"))).toEqual(["c-pp", "pp-p2"]);
  });

  it("REENTRY: a known-unpaid start that reaches the paid area by an unevidenced gate is held to it too (#2265, #2268)", () => {
    // q is unpaid (q-m), u-in has no access evidence so it is not a counted entry; from pp, out at o1 and back in at i1 is cheaper.
    expect(ids(route([...REENTRY, E("q-m", "q", "m"), G("u-in", "q", "pp", NOEV)], "q", "p2"))).toEqual(["u-in", "pp-p2"]);
  });

  it("REENTRY: an inconclusive strict search stays UNKNOWN instead of falling back to the re-entry (#2265)", () => {
    // The only inside route is 54 weekly passages, so it ends past the 366-day horizon; out at o1 and in at i1 is always open.
    const chain = Array.from({ length: 54 }, (_, i) =>
      P(`w${i}`, i === 0 ? "pp" : `w${i}`, i === 53 ? "p2" : `w${i + 1}`, { direction: "forward", lengthM: 60, hours: win("00:00", "00:01", ["mon"]) }));
    const b = createSyntheticBundle([...REENTRY.filter((e) => e.id !== "pp-p2"), ...chain]);
    const node = b.nodes.find((n) => n.id === "a")!;
    for (const id of [...EXTRA, ...Array.from({ length: 53 }, (_, i) => `w${i + 1}`)]) b.nodes.push({ ...node, id });
    expect(validateBundle(b).filter((issue) => issue.level === "error")).toEqual([]);
    const r = createRouter(b).route("pp", "p2", { ...T, at: { weekday: "mon", minutes: 0 } });
    expect(r).toMatchObject({ ok: false, reason: "search_limit" });
  });

  it("REENTRY: nor walks back into the operator it left by way of another operator's paid area (#2265 item 3)", () => {
    // Out at o1, in at operator B's i-other, then B's paid link into p2 (operator A) costs 25; the inside walk 50.
    expect(ids(route([...REENTRY, P("other-p2", "other", "p2", { lengthM: 5 })], "pp", "p2"))).toEqual(["pp-p2"]);
  });

  it("REENTRY: re-entering another operator's paid area stays allowed", () => {
    // `other` sits on operator B's concourse; the paid walk to it costs 50, out at o1 and in at i-other 20.
    const edges = [...REENTRY, P("pp-other", "pp", "other", { lengthM: 50 }), P("other-q", "other", "q")];
    expect(ids(route(edges, "pp", "other"))).toEqual(["o1", "i-other"]);
  });

  it("an entered label never stands in for a dearer, later one that has not entered (untimed and timed)", () => {
    // From paid pp: out at o1 and back in at i1 reaches p2 for 20 (entered); the paid walk gets there for 50 (not entered).
    // Only the latter may leave at gate-out.
    const b = bundleOf([E("start-a", "start", "a"), G("o1", "pp", "a"), G("i1", "a", "p2"), P("pp-p2", "pp", "p2", { lengthM: 50 }),
      G("gate-out", "p2", "goal"), E("goal-c", "goal", "c", { hours: win("00:00", "24:00") })]);
    const at: RouteProfile = { ...T, at: { weekday: "mon", minutes: 0 } };
    expect(ids(createRouter(b).route("pp", "goal"))).toEqual(["pp-p2", "gate-out"]);
    const timed = createRouter(b).route("pp", "goal", at);
    expect(ids(timed)).toEqual(["pp-p2", "gate-out"]);
    expect(createRouterForTest(b, { unpruned: true }).route("pp", "goal", at)).toEqual(timed);
  });
});
