// @vitest-environment jsdom
import * as THREE from "three";
import { expect, it, vi } from "vitest";
import { RailRideDemo } from "./railRideDemo.ts";
import { chuoKoenjiRide, railRides, southPlatformRide, yoyogiReturnRide } from "./railRoutes.ts";
import { RIDE_CABIN, RIDE_EYE } from "./railRideScene.ts";
import type { RailBoarding } from "./railTravel.ts";
import type { RailRideAudio } from "./railRideDemo.ts";

// Drive the real modal, including its animation callback, without a GPU.
const gpu = vi.hoisted(() => ({
  init: null as (() => Promise<void>) | null,
  pmrem: 0,
  clears: 0,
  renders: 0,
  dispose: 0,
}));
vi.mock("three/webgpu", () => {
  class Renderer {
    domElement = document.createElement("canvas");
    isWebGPURenderer = true as const;
    outputColorSpace = "";
    toneMapping = 0;
    autoClear = true;
    setPixelRatio() {}
    setSize() {}
    initialized = false;
    async init() {
      if (gpu.init) await gpu.init();
      this.initialized = true;
      return this;
    }
    clear() { gpu.clears++; }
    clearDepth() {}
    render() { gpu.renders++; }
    async dispose() { gpu.dispose++; }
  }
  class WebGPUBackend {}
  class StandardNodeLibrary {}
  class PMREMGenerator {
    fromScene() { gpu.pmrem++; return { texture: {}, dispose() {} }; }
    dispose() {}
  }
  return { Renderer, WebGPUBackend, StandardNodeLibrary, PMREMGenerator };
});
const update = vi.hoisted(() => vi.fn<(pose: { doors: number; distance: number }) => void>());
vi.mock("./railRideScene.ts", async (load) => ({
  ...await load<typeof import("./railRideScene.ts")>(),
  buildRailRideScene: () => ({ cabin: {}, world: {}, update, dispose() {} }),
}));

it("waits for WebGPU init before creating the environment or drawing", async () => {
  let frame: FrameRequestCallback;
  vi.spyOn(performance, "now").mockReturnValue(1000);
  vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) => { frame = fn; return 1; });
  let release!: () => void;
  gpu.init = () => new Promise<void>(resolve => { release = resolve; });
  const before = { pmrem: gpu.pmrem, renders: gpu.renders };
  const host = document.createElement("main");
  const link = railRides("tokyo").find(r => r.to === "shinjuku")!;
  const demo = new RailRideDemo(host, link, "en", vi.fn(async () => true), vi.fn());
  try {
    frame!(2000);
    expect(gpu.pmrem).toBe(before.pmrem);
    expect(gpu.renders).toBe(before.renders);
    release();
    await demo.ready;
    expect(gpu.pmrem).toBe(before.pmrem + 1);
    frame!(3000);
    expect(gpu.renders).toBeGreaterThan(before.renders);
  } finally {
    demo.dispose();
    gpu.init = null;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});

it("does not touch the renderer after disposal during initialization, and releases it once init settles", async () => {
  vi.spyOn(performance, "now").mockReturnValue(1000);
  vi.stubGlobal("requestAnimationFrame", () => 1);
  let release!: () => void;
  gpu.init = () => new Promise<void>(resolve => { release = resolve; });
  const before = { pmrem: gpu.pmrem, renders: gpu.renders, dispose: gpu.dispose };
  const host = document.createElement("main");
  const link = railRides("tokyo").find(r => r.to === "shinjuku")!;
  const close = vi.fn();
  const demo = new RailRideDemo(host, link, "en", vi.fn(), close);
  try {
    demo.dispose();
    expect(host.querySelector(".rail-ride")).toBeNull();
    expect(gpu.dispose).toBe(before.dispose);
    release();
    await demo.ready;
    expect(gpu.pmrem).toBe(before.pmrem);
    expect(gpu.renders).toBe(before.renders);
    expect(gpu.dispose).toBe(before.dispose + 1);
    expect(close).not.toHaveBeenCalled();
  } finally {
    demo.dispose();
    gpu.init = null;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});

it("shows a WebGPU initialization failure visibly and exits the ride cleanly", async () => {
  vi.spyOn(performance, "now").mockReturnValue(1000);
  vi.stubGlobal("requestAnimationFrame", () => 1);
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  gpu.init = () => Promise.reject(new Error("no WebGPU adapter"));
  const before = { pmrem: gpu.pmrem, renders: gpu.renders };
  const host = document.createElement("main");
  document.body.append(host);
  const link = railRides("tokyo").find(r => r.to === "shinjuku")!;
  const arrive = vi.fn(async () => true), close = vi.fn();
  const demo = new RailRideDemo(host, link, "en", arrive, close);
  try {
    await demo.ready;
    expect(host.querySelector<HTMLElement>(".rail-ride")!.dataset.stage).toBe("failed");
    expect(host.querySelector(".rail-ride-stage")!.textContent).toContain("Could not start the ride view");
    expect(host.querySelector(".rail-ride-message")!.textContent).toContain("WebGPU");
    expect(host.querySelector<HTMLButtonElement>(".rail-ride-action")!.textContent).toBe("Exit ride");
    expect(gpu.pmrem).toBe(before.pmrem);
    expect(gpu.renders).toBe(before.renders);
    expect(warn).toHaveBeenCalledOnce();
    host.querySelector<HTMLButtonElement>(".rail-ride-action")!.click();
    expect(close).toHaveBeenCalledOnce();
    expect(host.querySelector(".rail-ride")).toBeNull();
    expect(arrive).not.toHaveBeenCalled();
  } finally {
    demo.dispose();
    host.remove();
    gpu.init = null;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});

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
    // Exercise the real modal teardown without constructing the train's WebGPU renderer.
    const demo: RailRideDemo = Object.assign(Object.create(RailRideDemo.prototype), {
      stage, root, focusBefore: launcher, previousInert: new Map([[launcher, false]]),
      ready: Promise.resolve(), ride: { dispose: vi.fn() }, renderer: { initialized: true, dispose: vi.fn() },
    });
    demo.dispose();
    expect(document.activeElement, stage).toBe(stage === "arrived" ? document.body : launcher);
  }
  launcher.remove();
});

const shibuya = railRides("shinjuku").find(r => r.to === "shibuya")!;
const tokyo = southPlatformRide(14);

function rideVoice() {
  const param = () => ({ value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime() {}, cancelScheduledValues() {} });
  const source = { buffer: null as AudioBuffer | null, onended: null as (() => void) | null, starts: 0, stops: 0, connect: (n: unknown) => n, disconnect() {}, start() { source.starts++; }, stop() { source.stops++; } };
  const ctx = {
    state: "running", currentTime: 0,
    decodeAudioData: vi.fn(async () => ({ duration: 4 } as AudioBuffer)),
    createBufferSource: () => source,
    createBiquadFilter: () => ({ type: "lowpass", frequency: param(), Q: param(), connect: (n: unknown) => n, disconnect() {} }),
    createGain: () => ({ gain: param(), connect: (n: unknown) => n, disconnect() {} }),
  } as unknown as AudioContext;
  const fetched: string[] = [];
  const fetchVoice = vi.fn(async (url: string) => {
    fetched.push(String(url));
    return { ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(8) };
  });
  return { ctx, source, fetched, fetchVoice };
}

it("plays the single in-car arrival clip on approach and cancels it on exit", async () => {
  const { ctx, source, fetched, fetchVoice } = rideVoice();
  vi.stubGlobal("fetch", fetchVoice);

  // A speculative target request while boarding never announces or loads a clip.
  const speculative = board(shibuya, "en", () => true, undefined, { context: ctx, destination: {} as AudioNode });
  try {
    speculative.choice()!.click();
    speculative.tick(1000);
    expect(fetched).toEqual([]);
    expect(source.starts).toBe(0);
  } finally { speculative.dispose(); }

  // Ordinary arrival to Shinjuku: exactly one car-timbre clip, stopped when the ride exits.
  vi.stubGlobal("fetch", fetchVoice);
  const direct = railRides("ikebukuro").find(r => r.to === "shinjuku")!;
  const ride = board(direct, "en", undefined, undefined, { context: ctx, destination: {} as AudioNode });
  try {
    ride.action.click();
    ride.tick(5000);
    await vi.waitFor(() => expect(source.starts).toBe(1));
    expect(ride.arrive).not.toHaveBeenCalled();
    ride.tick(9000);
    await Promise.resolve();
    expect(ride.arrive).toHaveBeenCalledOnce();
    expect(fetched).toHaveLength(1);
    expect(fetched[0]).toContain("/audio/voice/arrival-shinjuku.opus");
    expect(source.starts).toBe(1);
    ride.action.click();
    expect(source.stops).toBe(1);
  } finally { ride.dispose(); }
});

it("finishes announcing a real intermediate stop before alighting, without naming the terminus", async () => {
  const { ctx, source, fetched, fetchVoice } = rideVoice();
  vi.stubGlobal("fetch", fetchVoice);
  const ride = board(shibuya, "en", () => true, undefined, { context: ctx, destination: {} as AudioNode });
  try {
    ride.action.click();
    ride.tick(5000);
    expect(fetched).toHaveLength(1);
    expect(fetched[0]).toContain("/audio/voice/arrival-yoyogi.opus");
    expect(ride.arrive).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(source.starts).toBe(1));
    source.onended!();
    ride.tick(9000);
    ride.tick(10000);
    expect(ride.stage()).toBe("stopped");
    ride.choice()!.click();
    await Promise.resolve();
    expect(ride.arrive).toHaveBeenCalledExactlyOnceWith("yoyogi", "platform-2");
    expect(fetched).toHaveLength(1);
    expect(source.starts).toBe(1);
  } finally { ride.dispose(); }
});

it("does not announce a passing stop that is unavailable to the rider", () => {
  const { ctx, fetched, fetchVoice } = rideVoice();
  vi.stubGlobal("fetch", fetchVoice);
  const ride = board(shibuya, "en", () => false, undefined, { context: ctx, destination: {} as AudioNode });
  try {
    ride.action.click();
    ride.tick(5000);
    ride.tick(9000);
    expect(fetched).toEqual([]);
  } finally { ride.dispose(); }
});

function board(link: typeof shibuya, lang: "ja" | "en", available?: (to: string, node: string) => boolean, boarded?: RailBoarding, audio: RailRideAudio | null = null) {
  let now = 1000, frame: FrameRequestCallback;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) => { frame = fn; return 1; });
  const host = document.createElement("main");
  document.body.append(host);
  const arrive = vi.fn(async (_to: string, _node: string | undefined, _boarded?: unknown) => true), close = vi.fn();
  const demo = new RailRideDemo(host, link, lang, arrive, close, false, available, boarded, false, false, audio);
  return {
    demo, host, arrive, close, tick: (ms: number) => { now = 1000 + ms; frame(now); },
    stage: () => host.querySelector<HTMLElement>(".rail-ride")!.dataset.stage,
    action: host.querySelector<HTMLButtonElement>(".rail-ride-action")!,
    choice: () => host.querySelector<HTMLButtonElement>(".rail-ride-alight:not([hidden])"),
    dispose() { demo.dispose(); host.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); },
  };
}

it.each([railRides("ikebukuro")[0]!, shibuya])("keeps Board/Exit as the only direct sheet button on the ride to $to", link => {
  const ride = board(link, "en", link === shibuya ? () => true : undefined);
  try {
    const buttons = ride.host.querySelectorAll(".rail-ride-sheet > button");
    expect(buttons).toHaveLength(1);
    expect(buttons[0]).toBe(ride.action);
  } finally { ride.dispose(); }
});

it.each([shibuya, tokyo])("waits at Yoyogi until the rider continues to $to without a request", async link => {
  const ride = board(link, "en", () => true);
  try {
    ride.action.click();
    ride.tick(8999);
    ride.tick(9000);
    expect(ride.stage()).toBe("moving");
    ride.choice()?.click(); // The doors have only just started opening.
    expect(ride.arrive).not.toHaveBeenCalled();
    ride.tick(10000);
    const atYoyogi = update.mock.lastCall![0].distance;
    expect(ride.stage()).toBe("stopped");
    expect(update.mock.lastCall![0].doors).toBe(1);
    ride.tick(40000);
    vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    document.dispatchEvent(new Event("visibilitychange"));
    ride.tick(160000);
    vi.spyOn(document, "hidden", "get").mockReturnValue(false);
    document.dispatchEvent(new Event("visibilitychange"));
    ride.tick(161000);
    expect(ride.stage()).toBe("stopped");
    expect(update.mock.lastCall![0]).toMatchObject({ doors: 1, distance: atYoyogi });
    expect(ride.choice()?.textContent).toContain("Get off at Yoyogi");
    expect(ride.action.textContent).toContain(link === shibuya ? "Stay aboard for Shibuya" : "Stay aboard for Tokyo");
    expect(ride.host.querySelectorAll(".rail-ride-sheet > button")).toHaveLength(1);
    expect(ride.arrive).not.toHaveBeenCalled();
    ride.choice()!.focus();
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab" }));
    expect(document.activeElement).toBe(ride.host.querySelector(".rail-ride-cancel"));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", shiftKey: true }));
    expect(document.activeElement).toBe(ride.choice());
    ride.action.click();
    ride.action.click();
    expect(ride.choice()).toBeNull();
    ride.tick(161450);
    expect(update.mock.lastCall![0].doors).toBeCloseTo(0.5);
    expect(update.mock.lastCall![0].distance).toBe(atYoyogi);
    ride.tick(162000);
    expect(update.mock.lastCall![0]).toMatchObject({ doors: 0, distance: atYoyogi });
    const stops = new Set<string>();
    for (let ms = 163000; ms <= 331000; ms += 1000) {
      ride.tick(ms);
      const label = ride.host.querySelector(".rail-ride-stage")!.textContent!;
      if (label.startsWith("At ")) stops.add(label);
    }
    expect([...stops]).toEqual(link.via!.slice(1).map(stop => "At " + stop.en));
    await Promise.resolve();
    expect(ride.arrive).toHaveBeenCalledExactlyOnceWith(link.to, link.arrivalNode);
    expect(ride.host.textContent).toContain(link === shibuya ? "Arrived at Shibuya" : "Arrived at Tokyo");
  } finally { ride.dispose(); }
});

it.each([shibuya, tokyo])("can request Yoyogi before boarding or on the way to $to", async link => {
  const ja = link === tokyo;
  const ride = board(link, ja ? "ja" : "en", (to, node) => to === "yoyogi" && node === "platform-2");
  try {
    expect(ride.choice()?.textContent).toContain(ja ? "代々木で降りる" : "Get off at Yoyogi");
    if (ja) { ride.action.click(); ride.tick(5000); }
    ride.choice()!.click();
    expect(ride.choice()?.textContent).toContain(ja ? "東京" : "Shibuya");
    if (!ja) ride.action.click();
    ride.tick(8999);
    expect(ride.arrive).not.toHaveBeenCalled();
    ride.tick(9000);
    expect(ride.arrive).not.toHaveBeenCalled();
    ride.tick(40000);
    ride.tick(70000);
    expect(ride.stage()).toBe("stopped");
    expect(update.mock.lastCall![0].doors).toBe(1);
    expect(ride.arrive).not.toHaveBeenCalled();
    const exit = ride.choice()!;
    expect(exit.textContent).toContain(ja ? "代々木で降りる" : "Get off at Yoyogi");
    exit.click();
    exit.click();
    await Promise.resolve();
    expect(ride.arrive).toHaveBeenCalledExactlyOnceWith("yoyogi", "platform-2");
    expect(ride.host.textContent).toContain(ja ? "代々木 に到着しました" : "Arrived at Yoyogi");
    expect(ride.host.textContent).toContain(ja ? "2番線" : "platform 2");
    expect(ride.choice()).toBeNull();
    ride.action.click();
    expect(ride.close).toHaveBeenCalledOnce();
  } finally { ride.dispose(); }
});

it("offers retry at the chosen stop after a missing file, and still lets the rider exit", async () => {
  const ride = board(tokyo, "ja", () => true);
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    ride.arrive.mockRejectedValueOnce(new Error("404 yoyogi/graph")).mockResolvedValueOnce(false);
    ride.action.click();
    ride.tick(9000);
    ride.tick(10000);
    ride.choice()!.click();
    await Promise.resolve();
    expect(ride.host.querySelector(".rail-ride-stage")!.textContent).toBe("到着駅を開けませんでした");
    expect(ride.action.textContent).toMatch(/再試行|もう一度/);
    expect(warn).toHaveBeenCalledOnce();
    expect(warn.mock.calls[0]!.join(" ")).toMatch(/onArrival.*404 yoyogi\/graph/);
    ride.action.click();
    await Promise.resolve();
    expect(ride.stage()).toBe("error");
    expect(ride.host.querySelector(".rail-ride-stage")!.textContent).toBe("到着駅を開けませんでした");
    ride.action.click();
    await Promise.resolve();
    expect(ride.stage()).toBe("arrived");
    expect(ride.host.textContent).toContain("代々木 に到着しました");
    expect(ride.host.textContent).toContain("2番線");
    ride.host.querySelector<HTMLButtonElement>(".rail-ride-cancel")!.click();
    expect(ride.host.querySelector(".rail-ride")).toBeNull();
  } finally { ride.dispose(); }
});

it("cancels a requested stop and ignores a queued frame after disposal", () => {
  const ride = board(shibuya, "en", () => true);
  try {
    ride.choice()!.click();
    ride.action.click();
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    ride.tick(10000);
    expect(ride.close).toHaveBeenCalledOnce();
    expect(ride.arrive).not.toHaveBeenCalled();
    expect(ride.host.children).toHaveLength(0);
  } finally { ride.dispose(); }
});

it.each([shibuya, tokyo])("can undo the request on the way to $to, then alight during the actual stop", async link => {
  const ride = board(link, "en", () => true);
  try {
    ride.choice()!.click();
    ride.choice()!.click();
    ride.action.click();
    ride.tick(9000);
    ride.tick(39000);
    expect(ride.stage()).toBe("stopped");
    expect(update.mock.lastCall![0].doors).toBe(1);
    expect(ride.arrive).not.toHaveBeenCalled();
    ride.choice()!.click();
    await Promise.resolve();
    expect(ride.arrive).toHaveBeenCalledExactlyOnceWith("yoyogi", "platform-2");
  } finally { ride.dispose(); }
});

it("can reverse a preselection at the open doors with reduced motion", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
  const ride = board(tokyo, "ja", () => true);
  try {
    ride.choice()!.click();
    ride.action.click();
    ride.tick(5000);
    ride.tick(45000);
    ride.tick(75000);
    expect(ride.arrive).not.toHaveBeenCalled();
    expect(ride.stage()).toBe("stopped");
    expect(update.mock.lastCall![0].doors).toBe(1);
    expect(ride.action.textContent).toContain("東京まで乗る");
    ride.action.click();
    ride.tick(76000);
    expect(update.mock.lastCall![0].doors).toBe(0);
    expect(ride.host.textContent).toContain("次は 原宿");
    expect(ride.host.querySelector(".rail-ride-route")!.textContent).toContain("東京");
    ride.tick(84000);
    expect(ride.host.textContent).toContain("原宿 に停車中");
    for (let ms = 85000; ms <= 245000; ms += 1000) ride.tick(ms);
    await Promise.resolve();
    expect(ride.arrive).toHaveBeenCalledExactlyOnceWith(tokyo.to, tokyo.arrivalNode);
  } finally { ride.dispose(); }
});

it("keeps the original trip for unavailable, unconnected and opposite-track stops", () => {
  const reverse = railRides("shibuya").find(r => r.to === "shinjuku")!;
  for (const [link, available] of [[shibuya, undefined], [tokyo, () => false], [reverse, () => true]] as const) {
    const ride = board(link, "en", available);
    try {
      expect(ride.choice()).toBeNull();
      ride.action.click();
      for (let ms = 1000; ms <= 170000; ms += 1000) {
        ride.tick(ms);
        expect(ride.choice()).toBeNull();
      }
      expect(ride.arrive).toHaveBeenCalledExactlyOnceWith(link.to, link.arrivalNode);
    } finally { ride.dispose(); }
  }
});

it.each(["en", "ja"] as const)("rides from Koenji through Nakano to Shinjuku platform 8 without ending at Nakano (%s)", async lang => {
  const link = chuoKoenjiRide("koenji", "shinjuku", "4", "platform-8");
  const boarded: RailBoarding = { track: 4, door: 32, car: 8, service: "stop-1" };
  const ride = board(link, lang, () => false, boarded);
  try {
    ride.action.click();
    let atNakano = "";
    for (let ms = 1000; ms <= 31000; ms += 1000) {
      ride.tick(ms);
      const title = ride.host.querySelector(".rail-ride-stage")!.textContent!;
      if (ms === 10000) atNakano = title;
      if (ms === 10000) {
        expect(ride.choice(), "no getting off at Nakano").toBeNull();
        expect(ride.arrive).not.toHaveBeenCalled();
      }
    }
    expect(atNakano).toBe(lang === "ja" ? "中野 に停車中" : "At Nakano");
    expect(ride.arrive).toHaveBeenCalledOnce();
    expect(ride.arrive.mock.calls[0]!.slice(0, 2)).toEqual(["shinjuku", "platform-8"]);
    expect(ride.arrive.mock.calls[0]![2]).toEqual(boarded);
    await Promise.resolve();
    expect(ride.host.querySelector(".rail-ride-stage")!.textContent).toContain(lang === "ja" ? "新宿" : "Shinjuku");
    const message = ride.host.querySelector(".rail-ride-message")!.textContent!;
    expect(message).toContain(lang === "ja" ? "8番線" : "platform 8");
    expect(message).not.toMatch(/14|15|大江戸|Oedo/);
  } finally { ride.dispose(); }
});

it("returns to Shinjuku South track 15 without directing the player to Oedo", async () => {
  const ride = board(yoyogiReturnRide("platform-1")!, "en");
  try {
    ride.action.click();
    ride.tick(9000);
    await Promise.resolve();
    expect(ride.arrive).toHaveBeenCalledExactlyOnceWith("shinjuku", "platform-15");
    expect(ride.host.textContent).toContain("platform 15");
    expect(ride.host.textContent).not.toContain("Oedo");
  } finally { ride.dispose(); }
});

function autoBoardRide(link: typeof tokyo, arrive: (to: string, node: string | undefined) => Promise<boolean>,
  available: (to: string, node: string | undefined) => boolean = () => true, boarded?: RailBoarding, underWay = false, lang: "ja" | "en" = "en") {
  let now = 1000, frame: FrameRequestCallback;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) => { frame = fn; return 1; });
  const host = document.createElement("main");
  document.body.append(host);
  const close = vi.fn();
  const demo = new RailRideDemo(host, link, lang, arrive, close, false, available, boarded, underWay, true);
  type Camera = { rotation: { y: number }; position: { x: number; z: number }; getWorldDirection(v: THREE.Vector3): THREE.Vector3 };
  const camera = (demo as unknown as { camera: Camera }).camera;
  const canvas = host.querySelector("canvas")!;
  Object.defineProperty(canvas, "getBoundingClientRect", { configurable: true, value: () => ({ left: 0, top: 0, right: 800, bottom: 500, width: 800, height: 500 }) });
  return {
    demo, host, close, arrive, camera,
    tick: (ms: number) => { now = 1000 + ms; frame(now); },
    stage: () => host.querySelector<HTMLElement>(".rail-ride")?.dataset.stage,
    x: () => (demo as unknown as { camera: { position: { x: number; z: number } } }).camera.position.x,
    z: () => (demo as unknown as { camera: { position: { x: number; z: number } } }).camera.position.z,
    key: (type: "keydown" | "keyup", code: string) => window.dispatchEvent(new KeyboardEvent(type, { code, key: code.slice(-1) })),
    touch: (type: "pointerdown" | "pointermove" | "pointerup" | "pointercancel", x: number, y: number, id = 1) => {
      const e = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y });
      Object.defineProperty(e, "pointerType", { value: "touch" });
      Object.defineProperty(e, "pointerId", { value: id });
      canvas.dispatchEvent(e);
    },
    dispose() { demo.dispose(); host.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); },
  };
}

it("walks aboard without a click, keeps held entry input inside, and only exits through an open door at a stop", async () => {
  const arrive = vi.fn(async () => true);
  const ride = autoBoardRide(southPlatformRide(14), arrive);
  try {
    // Held entry key: the ride departs on its own after a visible step in from outside the door.
    ride.key("keydown", "KeyA");
    ride.tick(1000);
    ride.tick(1300);
    expect(ride.stage()).toBe("boarding");
    expect(ride.x()).toBeLessThan(RIDE_EYE.x);
    const outside = ride.x();
    ride.tick(1600);
    expect(ride.stage()).toBe("moving");
    ride.tick(1700);
    // Still holding entry input: no step back out, and no exit while in motion.
    expect(ride.x()).toBeCloseTo(RIDE_EYE.x);
    ride.key("keyup", "KeyA");
    ride.tick(1800);
    ride.key("keydown", "KeyW");
    ride.key("keydown", "KeyA");
    for (let t = 1900; t <= 3000; t += 100) ride.tick(t);
    expect(arrive).not.toHaveBeenCalled();
    expect(ride.x()).toBeGreaterThanOrEqual(-1.11);
    ride.key("keyup", "KeyW");
    ride.key("keyup", "KeyA");
    // Arrive at Yoyogi: doors open, the train waits a while, the walker steps out.
    ride.tick(12600);
    expect(ride.stage()).toBe("moving");
    expect(arrive).not.toHaveBeenCalled();
    // Touch stick walks out through the nearest open door.
    const cam = (ride.demo as unknown as { camera: { rotation: { y: number } } }).camera;
    const yaw = cam.rotation.y, fx = -Math.sin(yaw), fz = -Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
    const dx = -1.85 - ride.x(), dz = 2.47 - ride.z(), m = Math.hypot(dx, dz);
    const mx = (dx / m) * rx + (dz / m) * rz, my = (dx / m) * fx + (dz / m) * fz;
    ride.touch("pointerdown", 300, 300);
    ride.touch("pointermove", 300 + mx * 48, 300 - my * 48);
    for (let t = 12700; t <= 14800 && !arrive.mock.calls.length; t += 100) ride.tick(t);
    await Promise.resolve();
    expect(arrive).toHaveBeenCalledWith("yoyogi", "platform-2");
    expect(ride.close).toHaveBeenCalledOnce();
    expect(outside).toBeLessThan(RIDE_EYE.x - 1);
  } finally { ride.dispose(); }
});

it("stays aboard automatically after an intermediate stop of a walked boarding", async () => {
  const arrive = vi.fn(async () => true);
  const ride = autoBoardRide(southPlatformRide(14), arrive);
  try {
    ride.tick(1000);
    ride.tick(2000);
    expect(ride.stage()).toBe("moving");
    ride.tick(11000);
    const atYoyogi = update.mock.lastCall![0].distance;
    expect(arrive).not.toHaveBeenCalled();
    ride.tick(14000);
    expect(ride.stage()).toBe("moving");
    ride.tick(15500);
    ride.tick(15600);
    expect(update.mock.lastCall![0].distance).toBeGreaterThan(atYoyogi);
    expect(arrive).not.toHaveBeenCalled();
  } finally { ride.dispose(); }
});

function touchDir(ride: ReturnType<typeof autoBoardRide>, dx: number, dz: number): void {
  const yaw = ride.camera.rotation.y, fx = -Math.sin(yaw), fz = -Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
  const m = Math.hypot(dx, dz), ux = dx / m, uz = dz / m;
  const mx = ux * rx + uz * rz, my = ux * fx + uz * fz;
  ride.touch("pointerdown", 300, 300);
  ride.touch("pointermove", 300 + mx * 48, 300 - my * 48);
}
function touchTo(ride: ReturnType<typeof autoBoardRide>, tx: number, tz: number): void {
  touchDir(ride, tx - ride.x(), tz - ride.z());
}

it("follows the ride camera when walking and blocks the far wall and unsupported stops", async () => {
  const arrive = vi.fn(async () => true);
  const ride = autoBoardRide(southPlatformRide(14), arrive, () => false);
  try {
    ride.tick(1000);
    ride.tick(2000);
    expect(ride.stage()).toBe("moving");
    ride.key("keydown", "KeyW");
    const f = ride.camera.getWorldDirection(new THREE.Vector3());
    const x0 = ride.x(), z0 = ride.z();
    for (let t = 2100; t <= 2600; t += 100) ride.tick(t);
    const dx = ride.x() - x0, dz = ride.z() - z0, m = Math.hypot(dx, dz);
    expect(m).toBeGreaterThan(0.2);
    const hl = Math.hypot(f.x, f.z);
    expect((dx / m) * (f.x / hl) + (dz / m) * (f.z / hl)).toBeGreaterThan(0.999);
    ride.key("keyup", "KeyW");
    ride.tick(2700);
    // The train stops at Yoyogi with its doors open, but this ride offers no stop there.
    for (let t = 2800; t <= 11000; t += 100) ride.tick(t);
    expect(update.mock.lastCall![0].doors).toBe(1);
    expect(arrive).not.toHaveBeenCalled();
    touchTo(ride, -2, 2.47);
    let low = Infinity, high = -Infinity;
    for (let t = 11100; t <= 13000; t += 100) { ride.tick(t); low = Math.min(low, ride.x()); high = Math.max(high, ride.x()); }
    expect(arrive).not.toHaveBeenCalled();
    expect(low).toBeGreaterThanOrEqual(-RIDE_CABIN.wall + 0.3 - 0.01);
    // The +x wall is closed on every side: no door corridor there.
    touchDir(ride, 1, 0);
    for (let t = 13100; t <= 14500; t += 100) { ride.tick(t); high = Math.max(high, ride.x()); }
    expect(high).toBeLessThanOrEqual(RIDE_CABIN.wall - 0.3 + 0.01);
    expect(arrive).not.toHaveBeenCalled();
  } finally { ride.dispose(); }
});

it("pulls the walker inside if the doors close before the threshold is crossed", async () => {
  const arrive = vi.fn(async () => true);
  const ride = autoBoardRide(southPlatformRide(14), arrive);
  try {
    ride.tick(1000);
    ride.tick(2000);
    for (let t = 2100; t <= 11000; t += 100) ride.tick(t);
    expect(update.mock.lastCall![0].doors).toBe(1);
    touchTo(ride, -1.35, 2.47);
    let t = 11100;
    for (; t <= 13000 && ride.x() > -1.25; t += 100) ride.tick(t);
    expect(ride.x()).toBeLessThanOrEqual(-1.25);
    expect(ride.x()).toBeGreaterThan(-(RIDE_CABIN.wall + 0.35));
    ride.touch("pointerup", 0, 0);
    ride.tick(t);
    // Stay aboard past the walk-boarded dwell: the doors close; the walker is back inside the car.
    ride.tick(16000);
    ride.tick(16100);
    expect(arrive).not.toHaveBeenCalled();
    expect(ride.close).not.toHaveBeenCalled();
    expect(ride.x()).toBeGreaterThanOrEqual(-RIDE_CABIN.wall + 0.3 - 1e-6);
    expect(ride.stage()).toBe("moving");
  } finally { ride.dispose(); }
});

it("does not walk out on a key held across the doors opening, repeats included, until it is released", async () => {
  const arrive = vi.fn(async () => true);
  const ride = autoBoardRide(southPlatformRide(14), arrive);
  try {
    ride.tick(1000);
    ride.tick(2000);
    ride.tick(2100);
    for (let t = 2200; t <= 10500; t += 100) ride.tick(t);
    ride.key("keydown", "KeyW");
    ride.key("keydown", "KeyA");
    for (let t = 10600; t <= 11000; t += 100) ride.tick(t);
    expect(update.mock.lastCall![0].doors).toBe(1);
    const heldX = ride.x(), heldZ = ride.z();
    for (let t = 11100; t <= 12500; t += 100) {
      window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyA", key: "a", repeat: true }));
      ride.tick(t);
    }
    expect(arrive).not.toHaveBeenCalled();
    expect(ride.x()).toBeCloseTo(heldX);
    expect(ride.z()).toBeCloseTo(heldZ);
    // Release to neutral, then a fresh press walks out and arrives once.
    ride.key("keyup", "KeyW");
    ride.key("keyup", "KeyA");
    ride.tick(12600);
    touchTo(ride, -1.85, 2.47);
    for (let t = 12700; t <= 14000 && !arrive.mock.calls.length; t += 100) ride.tick(t);
    await Promise.resolve();
    expect(arrive).toHaveBeenCalledTimes(1);
    expect(arrive).toHaveBeenCalledWith("yoyogi", "platform-2");
    expect(ride.close).toHaveBeenCalledOnce();
  } finally { ride.dispose(); }
});

it("does not walk out on a touch stick held across the doors opening either", async () => {
  const arrive = vi.fn(async () => true);
  const ride = autoBoardRide(southPlatformRide(14), arrive);
  try {
    ride.tick(1000);
    ride.tick(2000);
    ride.tick(2100);
    for (let t = 2200; t <= 10000; t += 100) ride.tick(t);
    touchTo(ride, -2.5, 2.47);
    for (let t = 10100; t <= 11000; t += 100) ride.tick(t);
    const heldX = ride.x();
    for (let t = 11100; t <= 12500; t += 100) ride.tick(t);
    expect(arrive).not.toHaveBeenCalled();
    expect(ride.x()).toBeCloseTo(heldX);
    expect(ride.x()).toBeGreaterThanOrEqual(-RIDE_CABIN.wall + 0.3 - 0.01);
    ride.touch("pointerup", 0, 0);
    ride.tick(12600);
    touchTo(ride, -1.85, 2.47);
    for (let t = 12700; t <= 14000 && !arrive.mock.calls.length; t += 100) ride.tick(t);
    await Promise.resolve();
    expect(arrive).toHaveBeenCalledTimes(1);
    expect(ride.close).toHaveBeenCalledOnce();
  } finally { ride.dispose(); }
});

it("rides on foot under way with autoBoard: closed doors, Nakano without exit, waits inside at Shinjuku, leaves on a fresh walk", async () => {
  const link = chuoKoenjiRide("koenji", "shinjuku", "4", "platform-8");
  const boarded: RailBoarding = { track: 4, door: 32, car: 8, service: "stop-1" };
  const arrive = vi.fn(async () => true);
  const ride = autoBoardRide(link, arrive, () => false, boarded, true);
  try {
    // Starts moving at once, with the doors closed and no step in.
    ride.tick(1100);
    ride.tick(1200);
    expect(ride.stage()).toBe("moving");
    expect(update.mock.lastCall![0].doors).toBe(0);
    expect(ride.x()).toBeCloseTo(RIDE_EYE.x);
    expect(ride.z()).toBeCloseTo(RIDE_EYE.z);
    // Nakano: doors open and close and the train goes on without a press or an exit.
    for (let t = 1300; t <= 10500; t += 100) ride.tick(t);
    expect(ride.host.querySelector(".rail-ride-stage")!.textContent).toBe("At Nakano");
    expect(update.mock.lastCall![0].doors).toBe(1);
    expect(arrive).not.toHaveBeenCalled();
    const atNakano = update.mock.lastCall![0].distance;
    for (let t = 10600; t <= 16000; t += 100) ride.tick(t);
    expect(arrive).not.toHaveBeenCalled();
    expect(update.mock.lastCall![0].distance).toBeGreaterThan(atNakano);
    // Shinjuku: the doors open and the player stays inside the car while no input is given.
    for (let t = 16100; t <= 25000; t += 100) ride.tick(t);
    expect(ride.host.querySelector(".rail-ride-stage")!.textContent).toBe("At Shinjuku");
    expect(update.mock.lastCall![0].doors).toBe(1);
    for (let t = 25100; t <= 40000; t += 100) ride.tick(t);
    expect(arrive).not.toHaveBeenCalled();
    expect(ride.close).not.toHaveBeenCalled();
    expect(ride.stage()).toBe("moving");
    // A fresh walk through the open door leaves the car on Shinjuku platform 8, closing the ride once.
    touchTo(ride, -1.85, 2.47);
    for (let t = 40100; t <= 42000 && !arrive.mock.calls.length; t += 100) ride.tick(t);
    await Promise.resolve();
    expect(arrive).toHaveBeenCalledExactlyOnceWith("shinjuku", "platform-8", boarded);
    expect(ride.close).toHaveBeenCalledOnce();
  } finally { ride.dispose(); }
});

/** 390x844 ride canvas with the phone camera framing, and the left-half stick point (28% across, 49% down). */
function phoneRide(ride: ReturnType<typeof autoBoardRide>) {
  const root = ride.host.querySelector<HTMLElement>(".rail-ride")!;
  Object.defineProperty(root, "clientWidth", { value: 390 });
  Object.defineProperty(root, "clientHeight", { value: 844 });
  const canvas = ride.host.querySelector("canvas")!;
  Object.defineProperty(canvas, "getBoundingClientRect", { value: () => ({ left: 0, top: 0, right: 390, bottom: 844, width: 390, height: 844 }) });
  window.dispatchEvent(new Event("resize"));
  return { x: 390 * 0.28, y: 844 * 0.49 };
}

function koenjiRideUnderWay(arrive: (to: string, node: string | undefined) => Promise<boolean>) {
  const link = chuoKoenjiRide("koenji", "shinjuku", "4", "platform-8");
  const boarded: RailBoarding = { track: 4, door: 32, car: 8, service: "stop-1" };
  return { ride: autoBoardRide(link, arrive, () => false, boarded, true), boarded };
}

it("walk out of the walked-on ride at the open Shinjuku terminus with the phone touch stick drag", async () => {
  const arrive = vi.fn(async () => true);
  const { ride, boarded } = koenjiRideUnderWay(arrive);
  try {
    const stick = phoneRide(ride);
    for (let t = 100; t <= 25000; t += 100) ride.tick(t);
    expect(ride.stage()).toBe("moving");
    expect(update.mock.lastCall![0].doors).toBe(1);
    // Finger at 28% across, 49% down of the phone canvas; drag 37 px left and 31 px up, and hold.
    ride.touch("pointerdown", stick.x, stick.y);
    ride.touch("pointermove", stick.x - 37, stick.y - 31);
    for (let t = 25100; t <= 29000 && !arrive.mock.calls.length; t += 100) ride.tick(t);
    await Promise.resolve();
    expect(arrive).toHaveBeenCalledExactlyOnceWith("shinjuku", "platform-8", boarded);
    expect(ride.close).toHaveBeenCalledOnce();
  } finally { ride.dispose(); }
});

it("keeps the touch stick working after a pointercancel, after lifting, and with a second finger", async () => {
  const arrive = vi.fn(async () => true);
  const { ride, boarded } = koenjiRideUnderWay(arrive);
  try {
    const stick = phoneRide(ride);
    for (let t = 100; t <= 25000; t += 100) ride.tick(t);
    expect(update.mock.lastCall![0].doors).toBe(1);
    // A drag the browser cancels as a pan: the stick clears, and a new touch takes over.
    ride.touch("pointerdown", stick.x, stick.y, 1);
    ride.touch("pointermove", stick.x - 37, stick.y - 31, 1);
    ride.tick(25100);
    ride.touch("pointercancel", stick.x - 37, stick.y - 31, 1);
    ride.touch("pointerdown", stick.x, stick.y, 2);
    ride.touch("pointermove", stick.x - 37, stick.y - 31, 2);
    ride.tick(25200);
    // A second finger rests on the stick side; lifting the first finger hands it the stick.
    ride.touch("pointerdown", stick.x - 10, stick.y - 10, 3);
    ride.touch("pointerup", stick.x - 37, stick.y - 31, 2);
    ride.touch("pointermove", stick.x - 47, stick.y - 41, 3);
    for (let t = 25300; t <= 29000 && !arrive.mock.calls.length; t += 100) ride.tick(t);
    await Promise.resolve();
    expect(arrive).toHaveBeenCalledExactlyOnceWith("shinjuku", "platform-8", boarded);
    expect(ride.close).toHaveBeenCalledOnce();
  } finally { ride.dispose(); }
});

it.each(["en", "ja"] as const)("at the open walked-on terminus the card says to walk out through the open door, and at Nakano to stay aboard (%s)", async lang => {
  const link = chuoKoenjiRide("koenji", "shinjuku", "4", "platform-8");
  const boarded: RailBoarding = { track: 4, door: 32, car: 8, service: "stop-1" };
  const arrive = vi.fn(async () => true);
  const ride = autoBoardRide(link, arrive, () => false, boarded, true, lang);
  try {
    // Nakano: doors open at the intermediate stop; still aboard the train.
    for (let t = 100; t <= 10500; t += 100) ride.tick(t);
    expect(update.mock.lastCall![0].doors).toBe(1);
    const atNakano = ride.host.querySelector(".rail-ride-sheet")!.textContent!;
    expect(atNakano).toMatch(lang === "ja" ? /そのままご乗車ください/ : /Stay aboard/);
    expect(atNakano).toMatch(lang === "ja" ? /新宿まで乗車中/ : /Riding to Shinjuku/);
    expect(atNakano).not.toMatch(lang === "ja" ? /ドアから降りて/ : /walk out through the open door/i);
    // The terminus comes up: a fresh open door means walk out, not stay aboard or ride on.
    for (let t = 10600; t <= 25000; t += 100) ride.tick(t);
    expect(update.mock.lastCall![0].doors).toBe(1);
    const atShinjuku = ride.host.querySelector(".rail-ride-sheet")!.textContent!;
    expect(atShinjuku).toMatch(lang === "ja" ? /開いたドアから降りて/ : /walk out through the open door/i);
    expect(atShinjuku).not.toMatch(lang === "ja" ? /そのままご乗車|まで乗車中/ : /Stay aboard|Riding to/);
    expect(arrive).not.toHaveBeenCalled();
  } finally { ride.dispose(); }
});
