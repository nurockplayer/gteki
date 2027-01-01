import { readFile } from "node:fs/promises";
import * as THREE from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRouter } from "@gteki/navigation";
import { createSyntheticBundle, syntheticEdge } from "../../../../packages/navigation/src/fixtures.ts";
import { createStationAudio } from "./audio.ts";
import { createCrowd, type Crowd } from "./crowd.ts";

vi.mock("./avatar.ts", async () => {
  const { Group } = await import("three");
  return { createAvatar: vi.fn(() => ({
    object: new Group(), update: vi.fn(), setColorway: vi.fn(), setDistance: vi.fn(), dispose: vi.fn(),
  })) };
});

vi.mock("./characters/batch.ts", async () => {
  const { Group } = await import("three");
  return { createCharacterBatch: vi.fn(() => ({ object: new Group(), sync: vi.fn(), prepare: vi.fn(), dispose: vi.fn() })) };
});

const voiceLog = vi.hoisted(() => ({
  players: [] as Array<{ context: unknown; destination: unknown }>,
  plays: [] as Array<{
    clip: string;
    opts: { at?: { x: number; y: number; z: number }; gain?: number; onDone?: () => void };
  }>,
  cancels: 0,
  disposes: 0,
}));

vi.mock("../../../shared/voice.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../shared/voice.ts")>();
  return {
    ...actual,
    createVoicePlayer: (options: Parameters<typeof actual.createVoicePlayer>[0]) => {
      voiceLog.players.push({ context: options.context, destination: options.destination });
      const inner = actual.createVoicePlayer(options);
      return {
        play(clip: Parameters<typeof inner.play>[0], opts?: Parameters<typeof inner.play>[1]) {
          voiceLog.plays.push({ clip, opts: opts ?? {} });
          return inner.play(clip, opts);
        },
        cancelPa() { inner.cancelPa(); },
        cancel() { voiceLog.cancels += 1; inner.cancel(); },
        isPaActive() { return inner.isPaActive(); },
        dispose() { voiceLog.disposes += 1; inner.dispose(); },
      };
    },
  };
});

interface ParamLike {
  value: number;
  setValueAtTime(value: number, time: number): void;
  linearRampToValueAtTime(value: number, time: number): void;
  exponentialRampToValueAtTime(value: number, time: number): void;
  setTargetAtTime(value: number, time: number, constant: number): void;
  cancelScheduledValues(time: number): void;
}

function fakeParam(value = 0): ParamLike {
  return {
    value,
    setValueAtTime(next) { this.value = next; },
    linearRampToValueAtTime(next) { this.value = next; },
    exponentialRampToValueAtTime(next) { this.value = next; },
    setTargetAtTime(next) { this.value = next; },
    cancelScheduledValues() {},
  };
}

interface SourceRecord {
  buffer: unknown;
  loop: boolean;
  decoded: boolean;
  started: boolean;
  stopped: boolean;
  onended: (() => void) | null;
}

const contexts: FakeAudioContext[] = [];
const fetched: string[] = [];

class FakeAudioContext {
  state: AudioContextState = "suspended";
  currentTime = 0;
  sampleRate = 100;
  destination = { connect: (next: unknown) => next, disconnect() {} };
  listener = {
    positionX: fakeParam(), positionY: fakeParam(), positionZ: fakeParam(),
    forwardX: fakeParam(), forwardY: fakeParam(), forwardZ: fakeParam(),
    upX: fakeParam(), upY: fakeParam(), upZ: fakeParam(),
    setPosition() {}, setOrientation() {},
  };
  createdBuffers: Array<{ duration: number; getChannelData: () => Float32Array }> = [];
  startedSources: SourceRecord[] = [];
  oscillators: number[] = [];
  decodedBuffers = new WeakSet<object>();

  constructor() { contexts.push(this); }
  resume(): Promise<void> { this.state = "running"; return Promise.resolve(); }
  close(): Promise<void> { this.state = "closed"; return Promise.resolve(); }
  createBuffer(_channels: number, length: number, rate: number) {
    const data = new Float32Array(length);
    const buffer = { duration: length / rate, getChannelData: () => data };
    this.createdBuffers.push(buffer);
    return buffer as unknown as AudioBuffer;
  }
  decodeAudioData(_data: ArrayBuffer): Promise<AudioBuffer> {
    const buffer = { duration: 1.5, getChannelData: () => new Float32Array(1) };
    this.decodedBuffers.add(buffer);
    return Promise.resolve(buffer as unknown as AudioBuffer);
  }
  createBufferSource() {
    const ctx = this;
    const record: SourceRecord = {
      buffer: null, loop: false, decoded: false, started: false, stopped: false, onended: null,
    };
    return {
      get buffer() { return record.buffer; },
      set buffer(value) { record.buffer = value; },
      get loop() { return record.loop; },
      set loop(value: boolean) { record.loop = value; },
      get onended() { return record.onended; },
      set onended(value: (() => void) | null) { record.onended = value; },
      connect(next: unknown) { return next; },
      disconnect() {},
      start() {
        record.started = true;
        record.decoded = typeof record.buffer === "object" && record.buffer !== null
          && ctx.decodedBuffers.has(record.buffer);
        ctx.startedSources.push(record);
      },
      stop() { record.stopped = true; },
    } as unknown as AudioBufferSourceNode;
  }
  createOscillator() {
    const ctx = this;
    const frequency = fakeParam();
    return {
      type: "sine",
      frequency,
      connect(next: unknown) { return next; },
      disconnect() {},
      onended: null as (() => void) | null,
      start() { ctx.oscillators.push(frequency.value); },
      stop() {},
    } as unknown as OscillatorNode;
  }
  createGain() {
    return {
      gain: fakeParam(1), connect: (next: unknown) => next, disconnect() {},
    } as unknown as GainNode;
  }
  createBiquadFilter() {
    return {
      type: "lowpass", frequency: fakeParam(), Q: fakeParam(),
      connect: (next: unknown) => next, disconnect() {},
    } as unknown as BiquadFilterNode;
  }
  createConvolver() {
    return {
      buffer: null, connect: (next: unknown) => next, disconnect() {},
    } as unknown as ConvolverNode;
  }
  createDynamicsCompressor() {
    return {
      threshold: fakeParam(), knee: fakeParam(), ratio: fakeParam(), attack: fakeParam(), release: fakeParam(),
      connect: (next: unknown) => next, disconnect() {},
    } as unknown as DynamicsCompressorNode;
  }
  createPanner() {
    return {
      panningModel: "equalpower", distanceModel: "inverse",
      refDistance: 1, maxDistance: 10000, rolloffFactor: 1,
      positionX: fakeParam(), positionY: fakeParam(), positionZ: fakeParam(),
      connect: (next: unknown) => next, disconnect() {}, setPosition() {},
    } as unknown as PannerNode;
  }
}

const listener = { x: 0, y: 0, z: 0, heading: 0 };
const state = (count: number, at: { x: number; y: number; z: number } | null = null) => ({
  speed: 0, onStairs: false, onEscalator: false, levelLabel: "B1", ceilingHeight: 3.2,
  nearby: { count, at: count > 0 ? at ?? { x: 2, y: 3, z: 4 } : null },
});
const voiceSources = (context: FakeAudioContext) => context.startedSources.filter((source) => source.decoded);

const crowds: Crowd[] = [];
beforeEach(() => {
  contexts.length = 0;
  fetched.length = 0;
  voiceLog.players.length = 0;
  voiceLog.plays.length = 0;
  voiceLog.cancels = 0;
  voiceLog.disposes = 0;
  vi.spyOn(Math, "random").mockReturnValue(0.5);
  vi.stubGlobal("AudioContext", FakeAudioContext);
  vi.stubGlobal("fetch", vi.fn(async (url: string | URL | Request) => {
    fetched.push(String(url));
    return { ok: true, arrayBuffer: async () => new ArrayBuffer(8) };
  }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  for (const crowd of crowds) crowd.dispose();
  crowds.length = 0;
});

function crowdFixture() {
  const bundle = createSyntheticBundle([
    syntheticEdge("a-b", "a", "b", { mode: "walk", lengthM: 20, direction: "forward" }),
  ]);
  bundle.nodes = [
    { ...bundle.nodes[0]!, id: "a", position: { x: 10, y: 10, z: -999 } },
    { ...bundle.nodes[0]!, id: "b", position: { x: 30, y: 10, z: -999 } },
  ];
  bundle.pois = bundle.nodes.map((node, i) => ({
    ...bundle.pois[0]!, id: `poi-${i}`, category: i === 0 ? "exit" : "platform", connectorNodeIds: [node.id],
  }));
  return { bundle, nodeZ: () => 0 };
}

describe("standalone station audio", () => {
  it("removes the looping white-noise chatter and keeps HVAC and other procedural sound", async () => {
    const audio = createStationAudio();
    expect(voiceLog.players).toHaveLength(0);
    await audio.start();
    expect(voiceLog.players).toHaveLength(1);
    await audio.start();
    expect(voiceLog.players).toHaveLength(1);
    const context = contexts[0]!;
    expect(voiceLog.players[0]!.context).toBe(context);
    expect(voiceLog.players[0]!.destination).toBeTruthy();
    // Room brown loop and wind brown loop remain; the white-noise chatter loop is gone.
    const loops = context.startedSources.filter((source) => source.loop);
    expect(loops).toHaveLength(2);
    const white = context.createdBuffers[0]!;
    expect(white.duration).toBe(3);
    expect(loops.some((source) => source.buffer === white)).toBe(false);
    expect(context.oscillators).toContain(57);
    expect(context.oscillators).toContain(113);
    for (let t = 0; t <= 120; t += 5) {
      context.currentTime = t;
      audio.update(0.016, listener, state(0));
    }
    expect(voiceLog.plays).toHaveLength(0);
    expect(fetched).toHaveLength(0);
    expect(voiceSources(context)).toHaveLength(0);
    audio.dispose();
  });

  it.each([
    [0, 6, 20],
    [0.5, 9, 30],
    [0.999, 11.994, 39.98],
  ])("plays a positioned crowd voice near commuters after %s → first %ss, gap %ss", async (random, first, gap) => {
    vi.spyOn(Math, "random").mockReturnValue(random);
    const audio = createStationAudio();
    await audio.start();
    const context = contexts[0]!;
    const nearby = state(1, { x: 2, y: 3, z: 4 });
    context.currentTime = first - 0.01;
    audio.update(0.016, listener, nearby);
    expect(voiceLog.plays).toHaveLength(0);
    expect(fetched).toHaveLength(0);
    context.currentTime = first;
    audio.update(0.016, listener, nearby);
    expect(voiceLog.plays).toHaveLength(1);
    expect(voiceLog.plays[0]!.clip).toBe("crowd");
    expect(voiceLog.plays[0]!.opts.at).toEqual({ x: 2, y: 4, z: -3 });
    expect(voiceLog.plays[0]!.opts.gain).toBe(0.28);
    expect(fetched).toHaveLength(1);
    expect(fetched[0]).toMatch(/\/apps\/web\/src\/audio\/voice\/crowd\.opus$/);
    await vi.waitFor(() => expect(voiceSources(context)).toHaveLength(1));
    // While the clip is still playing, no duplicate starts even past the next due time.
    context.currentTime = 100;
    audio.update(0.016, listener, nearby);
    expect(voiceLog.plays).toHaveLength(1);
    voiceSources(context)[0]!.onended?.();
    context.currentTime = first + gap - 0.01;
    audio.update(0.016, listener, nearby);
    expect(voiceLog.plays).toHaveLength(1);
    context.currentTime = first + gap + 1e-6;
    audio.update(0.016, listener, nearby);
    expect(voiceLog.plays).toHaveLength(2);
    expect(fetched).toHaveLength(1);
    audio.dispose();
  });

  it("stops active and pending voices on mute, empty crowd, and dispose without duplicates", async () => {
    const audio = createStationAudio();
    await audio.start();
    const context = contexts[0]!;
    const nearby = state(1, { x: 2, y: 3, z: 4 });
    context.currentTime = 9;
    audio.update(0.016, listener, nearby);
    expect(voiceLog.plays).toHaveLength(1);
    await vi.waitFor(() => expect(voiceSources(context)).toHaveLength(1));
    // Mute stops the active clip and blocks new plays or requests.
    audio.setMuted(true);
    expect(voiceSources(context)[0]!.stopped).toBe(true);
    expect(voiceLog.cancels).toBeGreaterThan(0);
    context.currentTime = 50;
    audio.update(0.016, listener, nearby);
    expect(voiceLog.plays).toHaveLength(1);
    expect(fetched).toHaveLength(1);
    // Unmuting restarts the gentle 6-12 s delay instead of replaying immediately.
    context.currentTime = 100;
    audio.setMuted(false);
    audio.update(0.016, listener, nearby);
    expect(voiceLog.plays).toHaveLength(1);
    context.currentTime = 108.9;
    audio.update(0.016, listener, nearby);
    expect(voiceLog.plays).toHaveLength(1);
    context.currentTime = 109;
    audio.update(0.016, listener, nearby);
    expect(voiceLog.plays).toHaveLength(2);
    await vi.waitFor(() => expect(voiceSources(context).filter((source) => !source.stopped)).toHaveLength(1));
    // Nobody nearby stops the active clip; toggling to an empty crowd stays silent.
    const active = voiceSources(context).filter((source) => !source.stopped)[0]!;
    for (let t = 110; t < 250; t += 10) {
      context.currentTime = t;
      audio.update(0.016, listener, state(0));
    }
    expect(active.stopped).toBe(true);
    expect(voiceLog.plays).toHaveLength(2);
    expect(fetched).toHaveLength(1);
    expect(voiceSources(context).filter((source) => !source.stopped)).toHaveLength(0);
    // Dispose stops an active clip and releases the single player.
    context.currentTime = 260;
    audio.update(0.016, listener, nearby);
    await vi.waitFor(() => expect(voiceSources(context).filter((source) => !source.stopped)).toHaveLength(1));
    expect(voiceLog.plays).toHaveLength(3);
    audio.dispose();
    expect(voiceSources(context).filter((source) => !source.stopped)).toHaveLength(0);
    expect(voiceLog.disposes).toBe(1);
    await audio.start();
    audio.update(0.016, listener, nearby);
    expect(voiceLog.players).toHaveLength(1);
    expect(voiceLog.plays).toHaveLength(3);
  });

  it("cancels a pending crowd request on mute or when nobody is nearby before it starts", async () => {
    for (const stop of ["mute", "empty"] as const) {
      let release!: (response: unknown) => void;
      const pending = new Promise((resolve) => { release = resolve; });
      vi.stubGlobal("fetch", vi.fn(() => pending));
      voiceLog.plays.length = 0;
      const audio = createStationAudio();
      await audio.start();
      const context = contexts.at(-1)!;
      context.currentTime = 9;
      audio.update(0.016, listener, state(1, { x: 2, y: 3, z: 4 }));
      expect(voiceLog.plays).toHaveLength(1);
      if (stop === "mute") audio.setMuted(true);
      else audio.update(0.016, listener, state(0));
      release({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) });
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(voiceSources(context)).toHaveLength(0);
      audio.dispose();
    }
  });

  it("counts active visible commuters within 8 m on the same level as nearby crowd", () => {
    const { bundle, nodeZ } = crowdFixture();
    const crowd = createCrowd(THREE, bundle, createRouter(bundle), nodeZ, { max: 1, seed: 123 });
    crowds.push(crowd);
    const far = { x: 0, y: 10, z: 0 };
    for (let i = 0; i < 100; i++) crowd.update(0, far);
    expect(crowd.count).toBe(1);
    expect(crowd.nearby).toEqual({ count: 0, at: null });
    const near = { x: 7, y: 10, z: 0 };
    crowd.update(0, near);
    expect(crowd.nearby).toEqual({ count: 1, at: { x: 10, y: 10, z: 0 } });
    // Within render visibility and 8 m but one level up: not counted.
    crowd.update(0, { x: 7, y: 10, z: 4 });
    expect(crowd.nearby).toEqual({ count: 0, at: null });
    crowd.setMax(0);
    crowd.update(0, near);
    expect(crowd.nearby).toEqual({ count: 0, at: null });
    crowd.dispose();
  });

  it("credits VOICEVOX Nemo with its terms link in help and coverage", async () => {
    const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
    const main = await readFile(new URL("./main.ts", import.meta.url), "utf8");
    for (const text of [html, main]) {
      expect(text).toContain("VOICEVOX Nemo");
      expect(text).toContain("https://voicevox.hiroshiba.jp/nemo/term/");
    }
  });
});
