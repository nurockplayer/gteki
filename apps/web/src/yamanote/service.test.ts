import { describe, expect, it } from "vitest";
import { codeOf, lines, plan } from "./network.ts";
import { crosswalk, metroLines, MetroService } from "./service.ts";
import { wing, town } from "./passage.ts";

const dt = 0.057;
// Advance until `done` holds, recording every frame. Fails if it never does.
function run(train: MetroService, done: () => boolean, each: () => void = () => {}) {
  for (let i = 0; i < 4000; i++) {
    if (done()) return;
    train.advance(dt);
    each();
  }
  throw Error("Never reached: " + done.toString());
}
// Ride from wherever the train is to `to`, checking the doors, the motion
// and every stop on the way.
function ride(train: MetroService, to: number) {
  const from = train.at;
  expect(train.request(to)).toBe(true);
  const halts: number[] = [];
  const phases = new Set<string>();
  let leg = -1,
    offset = 0,
    journey = 0,
    turn = 0;
  run(
    train,
    () => train.phase === "platform" && train.at === to,
    () => {
      phases.add(train.phase);
      if (!train.riding) return;
      expect(train.terminus).toBe(to > from ? train.last : 0);
      if ((train.phase === "boarding" && train.boarding < 1) || train.phase === "alighting") {
        expect(train.doors).toBe(1);
        expect(train.carX).toBe(0);
      }
      if (train.speed > 0) expect(train.doors).toBe(0);
      if (train.phase === "stopped") {
        expect(train.speed).toBe(0);
        if (halts.at(-1) !== train.here) halts.push(train.here);
        expect(train.next).toBe(train.here + Math.sign(to - from));
      }
      // Travel never reverses within a leg, and the whole ride only advances.
      if (train.leg === leg) expect(train.offset).toBeGreaterThanOrEqual(offset);
      leg = train.leg;
      offset = train.offset;
      expect(train.journey).toBeGreaterThanOrEqual(journey);
      journey = train.journey;
      // The rider turns smoothly, never snapping between frames.
      expect(Math.abs(train.turning - turn)).toBeLessThan(0.12);
      turn = train.turning;
    },
  );
  expect(train.doors).toBe(1);
  return { halts, phases };
}

describe("Metro line", () => {
  it("lists each game's line in order from its JR hub", () => {
    expect(metroLines.ikebukuro.stops.map((s) => s.code)).toEqual(["Y09", "Y10", "Y11", "Y12", "Y13"]);
    expect(metroLines.shinjuku.stops.map((s) => s.code)).toEqual(["E27", "E28", "E29", "E30"]);
    expect(metroLines.ikebukuro.stops.map((s) => s.en)).toEqual([
      "Ikebukuro",
      "Higashi-ikebukuro",
      "Gokokuji",
      "Edogawabashi",
      "Iidabashi",
    ]);
    expect(metroLines.shinjuku.stops.map((s) => s.ja)).toEqual(["新宿", "都庁前", "西新宿五丁目", "中野坂上"]);
    for (const line of Object.values(lines))
      for (const stop of line.stops) for (const name of [stop.ja, stop.kana, stop.en, stop.zh, stop.sc]) expect(name).not.toBe("");
  });

  it("counts only each game's hub as home; every other platform is away", () => {
    const north = new MetroService(lines.N, "Y");
    expect([north.at, north.away, north.bound, north.onward]).toEqual([0, true, 1, 1]);
    expect(new MetroService(lines.E, "E").away).toBe(false);
    expect(new MetroService(lines.E, "Y").away).toBe(true);
    expect(new MetroService().away).toBe(false);
  });
});

describe("Changing platform", () => {
  it("switches line only on foot, never with a train requested or running", () => {
    const train = new MetroService(lines.E, "E");
    ride(train, 1);
    expect(train.request(2)).toBe(true);
    expect(train.switchTo("N", 0)).toBe(false);
    train.cancel();
    expect(train.switchTo("N", 0)).toBe(true);
    expect([train.line.id, train.at, train.target, train.away, train.phase]).toEqual(["N", 0, 0, true, "platform"]);
    // Station 0 of the north run is an away platform; the train runs on from it.
    expect([train.bound, train.terminus, train.turnAround()]).toEqual([1, 6, false]);
    expect(ride(train, 6).halts).toEqual([1, 2, 3, 4, 5]);
    expect(train.switchTo("Y", 9)).toBe(false);
    expect(train.switchTo("Y", 4)).toBe(true);
    expect([train.line.id, train.at, train.bound]).toEqual(["Y", 4, -1]);
    train.request(2);
    run(train, () => train.phase === "running");
    expect(train.switchTo("N", 6)).toBe(false);
    expect(train.line.id).toBe("Y");
  });

  it("rides the whole network hub to hub, halting at every stop and changing on foot", () => {
    for (const [home, from, to] of [
      ["Y", { line: "Y", index: 0 }, "E27"],
      ["E", { line: "E", index: 0 }, "Y09"],
    ] as const) {
      const legs = plan(from, to)!;
      const train = new MetroService(lines[from.line], home);
      const visited = [codeOf(from)];
      for (const leg of legs) {
        if (leg.kind === "ride") {
          expect([train.line.id, train.at]).toEqual([leg.line, leg.from]);
          const { halts } = ride(train, leg.to);
          for (const i of halts) visited.push(train.line.stops[i]!.code);
          visited.push(train.line.stops[leg.to]!.code);
        } else {
          expect(train.switchTo(leg.to.line, leg.to.index)).toBe(true);
          visited.push(codeOf(leg.to));
        }
      }
      expect(codeOf(train.node)).toBe(to);
      const forward = ["Y09", "Y10", "Y11", "Y12", "Y13", "E06", "E05", "E04", "E03", "E02", "E01", "E28", "E28", "E27"];
      expect(visited).toEqual(home === "Y" ? forward : [...forward].reverse());
    }
  });
});

describe("Metro and street crossings", () => {
  it("holds the green signal if the cat stops in the street", () => {
    const light = crosswalk();
    for (let i = 0; i < 210; i++) light.advance(0.05, 119);
    expect(light.green).toBe(true);
    expect(Math.abs(light.cab)).toBeGreaterThan(5);
    light.advance(0.06, town.curb + 1);
    expect(light.blocked(wing.limit)).toBe(true);
    let passed = false;
    for (let i = 0; i < 260; i++) {
      light.advance(0.05, wing.limit - 0.15);
      if (Math.abs(light.cab) < 4.36) {
        passed = true;
        expect(light.blocked(119)).toBe(true);
      }
    }
    expect(passed).toBe(true);
    expect(light.green).toBe(true);
  });

  it("only boards at stopped, fully open doors and rides one stop out and back", () => {
    const train = new MetroService();
    train.advance(8.8);
    expect(train.carX).toBeGreaterThan(0);
    train.request(1);
    train.advance(0.1);
    expect(train.waiting).toBe(true);
    train.cancel();
    expect(train.phase).toBe("platform");
    for (const to of [1, 0]) {
      const { halts, phases } = ride(train, to);
      expect(halts).toEqual([]);
      for (const phase of ["boarding", "running", "arrived", "alighting", "platform"]) expect(phases.has(phase)).toBe(true);
      expect(phases.has("stopped")).toBe(false);
      expect(train.away).toBe(to !== 0);
    }
  });
});

describe("Metro service along the line", () => {
  it("stops at every station on the way with the rider aboard, in both directions", () => {
    const train = new MetroService();
    expect(ride(train, 3).halts).toEqual([1, 2]);
    expect(train.at).toBe(3);
    expect(ride(train, 0).halts).toEqual([2, 1]);
    expect(train.at).toBe(0);
  });

  it("shows each stop beside the train in turn, never skipping one", () => {
    const train = new MetroService();
    const shown = [train.shown];
    train.request(3);
    run(
      train,
      () => train.phase === "platform" && train.at === 3,
      () => {
        if (shown.at(-1) !== train.shown) shown.push(train.shown);
      },
    );
    expect(shown).toEqual([0, 1, 2, 3]);
  });

  it("turns at the ends of the line and keeps the direction of travel between them", () => {
    const train = new MetroService();
    expect([train.bound, train.onward, train.turnAround()]).toEqual([1, 1, false]);
    expect(train.request(0)).toBe(false);
    expect(train.request(-1)).toBe(false);
    expect(train.request(5)).toBe(false);
    expect(train.request(1.5)).toBe(false);
    ride(train, 2);
    expect([train.bound, train.onward]).toEqual([1, 3]);
    expect(train.turnAround()).toBe(true);
    expect([train.bound, train.onward, train.terminus]).toEqual([-1, 1, 0]);
    // Y12 runs on to Y13, the line's end at Iidabashi.
    ride(train, 4);
    expect([train.bound, train.onward, train.terminus, train.turnAround()]).toEqual([-1, 3, 0, false]);
    ride(train, 1);
    expect([train.bound, train.onward]).toEqual([-1, 0]);
  });

  it("lets the rider get off at an intermediate stop without moving again", () => {
    const train = new MetroService();
    train.request(3);
    run(train, () => train.phase === "running");
    expect(train.alight()).toBe(false);
    run(train, () => train.canAlight);
    expect(train.here).toBe(1);
    const offset = train.offset;
    let turn = train.turning;
    expect(train.alight()).toBe(true);
    expect(train.target).toBe(1);
    run(
      train,
      () => train.phase === "platform",
      () => {
        if (!train.riding) return;
        expect(train.phase === "arrived" || train.phase === "alighting").toBe(true);
        expect(train.offset).toBe(offset);
        expect(train.speed).toBe(0);
        expect(Math.abs(train.turning - turn)).toBeLessThan(0.12);
        turn = train.turning;
      },
    );
    expect([train.at, train.target, train.doors]).toEqual([1, 1, 1]);
    // From there the line continues either way.
    expect(ride(train, 3).halts).toEqual([2]);
  });

  it("gets off late in the halt without the walk out jumping ahead", () => {
    const train = new MetroService();
    train.request(2);
    run(train, () => train.canAlight);
    // Four seconds on, just before the doors start to close.
    for (let i = 0; i < 70; i++) train.advance(dt);
    expect(train.canAlight).toBe(true);
    const turn = train.turning;
    expect(train.alight()).toBe(true);
    expect(train.leaving).toBe(0);
    train.advance(dt);
    expect(train.phase).toBe("alighting");
    expect(train.leaving).toBeGreaterThan(0);
    expect(train.leaving).toBeLessThan(0.05);
    expect(Math.abs(train.turning - turn)).toBeLessThan(0.02);
    expect(train.doors).toBe(1);
  });

  it("cancels a waiting request and ignores new ones while riding", () => {
    const train = new MetroService();
    expect(train.request(2)).toBe(true);
    expect([train.waiting, train.target]).toEqual([true, 2]);
    expect(train.request(3)).toBe(true);
    expect(train.target).toBe(3);
    train.cancel();
    expect([train.phase, train.target, train.at]).toEqual(["platform", 0, 0]);
    train.request(2);
    run(train, () => train.phase === "running");
    expect(train.request(1)).toBe(false);
    train.cancel();
    expect([train.target, train.riding]).toEqual([2, true]);
    run(train, () => train.phase === "platform");
    expect(train.at).toBe(2);
  });
});
