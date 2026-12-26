// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import { RailRideDemo } from "./railRideDemo.ts";
import { railRides } from "./railRoutes.ts";

// Drive the real modal, including its animation callback, without a GPU.
vi.mock("three", async (load) => ({
  ...await load<typeof import("three")>(),
  WebGLRenderer: class {
    domElement = document.createElement("canvas");
    setPixelRatio() {} setSize() {} clear() {} clearDepth() {} render() {} dispose() {} forceContextLoss() {}
  },
  PMREMGenerator: class {
    fromScene() { return { texture: {}, dispose() {} }; }
    dispose() {}
  },
}));
const update = vi.hoisted(() => vi.fn<(pose: { doors: number }) => void>());
vi.mock("./railRideScene.ts", async (load) => ({
  ...await load<typeof import("./railRideScene.ts")>(),
  buildRailRideScene: () => ({ cabin: {}, world: {}, update, dispose() {} }),
}));

it.each([1.2, 2])("keeps the train on time at %s fps without counting time in a hidden tab", async (fps) => {
  let now = 1000, frame: FrameRequestCallback;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) => { frame = fn; return 1; });
  const host = document.createElement("main");
  const link = railRides("tokyo").find(r => r.to === "shinjuku")!;
  const arrive = vi.fn(async () => true);
  const demo = new RailRideDemo(host, link, "en", arrive, vi.fn());
  try {
    const action = host.querySelector<HTMLButtonElement>(".rail-ride-action")!;
    action.click();
    const stops = new Set<string>();
    // 4 runs of 9 s plus 3 dwells of 1.9 s, rounded up to the next frame.
    const frames = Math.ceil(41.7 * fps);
    for (let i = 0; i < frames; i++) {
      if (i === 5) {
        vi.spyOn(document, "hidden", "get").mockReturnValue(true);
        document.dispatchEvent(new Event("visibilitychange"));
        now += 120_000;
        vi.spyOn(document, "hidden", "get").mockReturnValue(false);
        document.dispatchEvent(new Event("visibilitychange"));
      }
      expect(arrive).not.toHaveBeenCalled();
      now += 1000 / fps;
      frame!(now);
      const label = host.querySelector(".rail-ride-stage")!.textContent!;
      if (label.startsWith("At ")) stops.add(label);
    }
    expect(arrive).toHaveBeenCalledOnce();
    expect([...stops]).toEqual(["At Kanda", "At Ochanomizu", "At Yotsuya"]);
    await Promise.resolve();
    expect(action.textContent).toBe("Exit train");
  } finally {
    demo.dispose();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});

it("shows the open doors before departing if a frame stalls just after stopping", () => {
  let frame: FrameRequestCallback;
  vi.spyOn(performance, "now").mockReturnValue(1000);
  vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) => { frame = fn; return 1; });
  const host = document.createElement("main");
  const link = railRides("tokyo").find(r => r.to === "shinjuku")!;
  const demo = new RailRideDemo(host, link, "en", vi.fn(), vi.fn());
  try {
    host.querySelector<HTMLButtonElement>(".rail-ride-action")!.click();
    const stage = host.querySelector(".rail-ride-stage")!;
    frame!(9984);
    frame!(10002); // 18 ms into opening the doors.
    expect(stage.textContent).toBe("At Kanda");
    expect(update.mock.lastCall![0].doors).toBeCloseTo(0.02);
    frame!(11922); // 1.92 s without a frame, past the end of the dwell.
    expect(update.mock.lastCall![0].doors).toBe(1);
    expect(stage.textContent).toBe("At Kanda");
    frame!(11938);
    expect(stage.textContent).toBe("Next stop: Ochanomizu");
  } finally {
    demo.dispose();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});

it("returns focus to the launcher on cancellation or error, but leaves walking keys free on arrival", () => {
  const launcher = document.createElement("button");
  document.body.append(launcher);
  for (const stage of ["boarding", "moving", "error", "arrived"]) {
    const root = document.createElement("section"), exit = document.createElement("button");
    root.append(exit);
    document.body.append(root);
    exit.focus();
    // Exercise the real modal teardown without constructing the train's WebGL renderer.
    const demo: RailRideDemo = Object.assign(Object.create(RailRideDemo.prototype), {
      stage, root, focusBefore: launcher, previousInert: new Map([[launcher, false]]),
      ride: { dispose: vi.fn() }, renderer: { dispose: vi.fn(), forceContextLoss: vi.fn() },
    });
    demo.dispose();
    expect(document.activeElement, stage).toBe(stage === "arrived" ? document.body : launcher);
  }
  launcher.remove();
});
