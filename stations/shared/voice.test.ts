import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import manifest from "../../tools/audio/voice/manifest.json";
import { describe, expect, it, vi } from "vitest";
import { arrivalVoiceClip, createVoicePlayer, VOICE_CLIPS, VOICE_TIMBRE, type VoicePlayer } from "./voice.ts";
import { createAmbience } from "../ikebukuro/scene/ambience.ts";

const flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };

function fakeVoiceContext(state: AudioContextState = "running") {
  let nextDecode: Promise<AudioBuffer> | null = null;
  const fetched: string[] = [];
  const starts: { buffer: AudioBuffer | null; stopped: boolean; source: FakeSource }[] = [];
  const filters: FakeFilter[] = [];
  const panners: FakePanner[] = [];
  const gains: FakeGain[] = [];
  type FakeSource = {
    buffer: AudioBuffer | null; onended: (() => void) | null; started: number; stopped: number;
    connect(n: unknown): unknown; disconnect(): void; start(): void; stop(): void;
  };
  type FakeFilter = { type: BiquadFilterType; frequency: { value: number }; Q: { value: number }; connect(n: unknown): unknown; disconnect(): void };
  type FakePanner = {
    panningModel: string; distanceModel: string; refDistance: number;
    positionX: { value: number }; positionY: { value: number }; positionZ: { value: number };
    connect(n: unknown): unknown; disconnect(): void; setPosition(x: number, y: number, z: number): void;
  };
  type FakeGain = { gain: { value: number }; connect(n: unknown): unknown; disconnect(): void };
  let nodes = 0;
  let disconnects = 0;
  const ctx = {
    get state() { return state; },
    set state(next: AudioContextState) { state = next; },
    currentTime: 0,
    decodeAudioData: vi.fn(() => nextDecode ?? Promise.resolve({ duration: 3 } as AudioBuffer)),
    createBufferSource: vi.fn(() => {
      const source: FakeSource = {
        buffer: null, onended: null, started: 0, stopped: 0,
        connect: (n: unknown) => n, disconnect() { disconnects++; },
        start() { source.started++; }, stop() { source.stopped++; },
      };
      starts.push({ get buffer() { return source.buffer; }, get stopped() { return source.stopped > 0; }, source });
      return source;
    }),
    createBiquadFilter: vi.fn(() => {
      const filter: FakeFilter = {
        type: "lowpass", frequency: { value: 0 }, Q: { value: 0 },
        connect: (n: unknown) => n, disconnect() { disconnects++; },
      };
      filters.push(filter);
      return filter;
    }),
    createGain: vi.fn(() => {
      const gain: FakeGain = { gain: { value: 0 }, connect: (n: unknown) => n, disconnect() { disconnects++; } };
      gains.push(gain);
      return gain;
    }),
    createPanner: vi.fn(() => {
      const panner: FakePanner = {
        panningModel: "", distanceModel: "", refDistance: 0,
        positionX: { value: 0 }, positionY: { value: 0 }, positionZ: { value: 0 },
        connect: (n: unknown) => n, disconnect() { disconnects++; },
        setPosition(x: number, y: number, z: number) { panner.positionX.value = x; panner.positionY.value = y; panner.positionZ.value = z; },
      };
      panners.push(panner);
      return panner;
    }),
  };
  const fetchStub = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    fetched.push(url);
    return { ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(8) } as unknown as Response;
  });
  return {
    context: ctx as unknown as AudioContext,
    raw: ctx, fetchStub, fetched, starts, filters, panners, gains,
    holdDecode() {
      let resolve!: (buffer: AudioBuffer) => void;
      let reject!: (error: unknown) => void;
      nextDecode = new Promise<AudioBuffer>((res, rej) => { resolve = res; reject = rej; });
      return { resolve: (buffer = { duration: 3 } as AudioBuffer) => resolve(buffer), reject };
    },
    releaseDecode() { nextDecode = null; },
    disconnectCount: () => disconnects,
    nodeCount: () => nodes++,
  };
}

const destination = {} as AudioNode;
const at = { x: 10, y: 1, z: -2 };

describe("shared voice clips", () => {
  it("ships the same credited Opus files as the production manifest and the player", () => {
    const folder = join(import.meta.dirname, "../../apps/web/src/audio/voice");
    const files = manifest.assets.map(asset => asset.file).sort();
    expect(readdirSync(folder).filter(file => file.endsWith(".opus")).sort()).toEqual(files);
    expect(Object.keys(VOICE_CLIPS).map(key => key + ".opus").sort()).toEqual(files);
    for (const file of files) {
      const header = readFileSync(join(folder, file)).subarray(0, 512);
      expect(header.includes("OpusHead"), file).toBe(true);
      expect(header.includes(manifest.engine.credit), file).toBe(true);
    }
  });

  it("lists all twelve shipped clips with distinct hall, platform, car and crowd timbres", () => {
    expect(Object.keys(VOICE_CLIPS).sort()).toEqual([
      "arrival-ikebukuro", "arrival-koenji", "arrival-shibuya", "arrival-shinjuku",
      "arrival-tokyo", "arrival-yoyogi", "baggage", "crowd", "hall", "handrail", "platform", "walking-phone",
    ]);
    for (const [key, spec] of Object.entries(VOICE_CLIPS)) {
      expect(spec.url, key).toContain(`/audio/voice/${key}.opus`);
    }
    expect(VOICE_CLIPS.hall.space).toBe("hall");
    expect(VOICE_CLIPS.platform.space).toBe("platform");
    expect(VOICE_CLIPS.crowd.space).toBe("crowd");
    for (const key of ["arrival-ikebukuro", "arrival-koenji", "arrival-shinjuku", "arrival-shibuya", "arrival-tokyo", "arrival-yoyogi"] as const) {
      expect(VOICE_CLIPS[key].space, key).toBe("car");
      expect(VOICE_CLIPS[key].pa, key).toBe(true);
    }
    expect(VOICE_TIMBRE.hall).not.toEqual(VOICE_TIMBRE.platform);
    expect(VOICE_TIMBRE.car).not.toEqual(VOICE_TIMBRE.hall);
    expect(VOICE_TIMBRE.car).not.toEqual(VOICE_TIMBRE.platform);
  });

  it("maps each supported rail station to its own arrival clip and rejects unknown keys", () => {
    const keys = ["ikebukuro", "shinjuku", "tokyo", "shibuya", "yoyogi", "koenji"] as const;
    for (const key of keys) expect(arrivalVoiceClip(key)).toBe(`arrival-${key}`);
    expect(new Set(keys.map(arrivalVoiceClip)).size).toBe(6);
    for (const bad of ["", "harajuku", "hall", "platform", "crowd", "toei-oedo"]) expect(arrivalVoiceClip(bad)).toBeNull();
  });
});

describe("voice player", () => {
  it("fetches nothing until a play call on a running context, and only the needed clip", async () => {
    const f = fakeVoiceContext("suspended");
    const player = createVoicePlayer({ context: f.context, destination, fetch: f.fetchStub as unknown as typeof fetch });
    expect(f.fetchStub).not.toHaveBeenCalled();
    expect(player.play("hall", { at })).toBe(false);
    expect(f.fetchStub).not.toHaveBeenCalled();

    f.raw.state = "running";
    expect(player.play("hall", { at })).toBe(true);
    await flush();
    expect(f.fetchStub).toHaveBeenCalledOnce();
    expect(f.fetched[0]).toContain("/audio/voice/hall.opus");
    expect(f.raw.decodeAudioData).toHaveBeenCalledOnce();
    expect(f.starts).toHaveLength(1);
    expect(f.starts[0]!.source.started).toBe(1);
    player.dispose();
  });

  it("caches decoded buffers per context and reuses them across plays and players", async () => {
    const f = fakeVoiceContext();
    const a = createVoicePlayer({ context: f.context, destination, fetch: f.fetchStub as unknown as typeof fetch });
    a.play("hall");
    await flush();
    expect(f.starts).toHaveLength(1);
    f.starts[0]!.source.onended!();
    expect(a.play("hall")).toBe(true);
    await flush();
    expect(f.fetchStub).toHaveBeenCalledOnce();
    expect(f.raw.decodeAudioData).toHaveBeenCalledOnce();
    expect(f.starts).toHaveLength(2);
    f.starts[1]!.source.onended!();
    const b = createVoicePlayer({ context: f.context, destination, fetch: f.fetchStub as unknown as typeof fetch });
    b.play("hall");
    await flush();
    expect(f.fetchStub).toHaveBeenCalledOnce();
    expect(f.starts).toHaveLength(3);
    a.dispose();
    b.dispose();
  });

  it("applies spatial panners and space-specific filtering, and centers car clips", async () => {
    const f = fakeVoiceContext();
    const player = createVoicePlayer({ context: f.context, destination, fetch: f.fetchStub as unknown as typeof fetch });

    player.play("hall", { at });
    await flush();
    expect(f.panners).toHaveLength(1);
    expect({ x: f.panners[0]!.positionX.value, y: f.panners[0]!.positionY.value, z: f.panners[0]!.positionZ.value }).toEqual(at);
    expect(f.filters.map((x) => [x.type, x.frequency.value])).toEqual([["highpass", 240], ["lowpass", 5200]]);
    expect(f.gains.at(-1)!.gain.value).toBeCloseTo(VOICE_CLIPS.hall.gain);
    f.starts.at(-1)!.source.onended!();

    const onStart = vi.fn();
    player.play("platform", { at, onStart });
    expect(onStart).not.toHaveBeenCalled();
    await flush();
    expect(onStart).toHaveBeenCalledOnce();
    expect(f.panners.at(-1)!.refDistance).toBe(7.5);
    const platformFilter = f.filters.at(-1)!;
    expect([platformFilter.type, platformFilter.frequency.value]).toEqual(["lowpass", 4600]);
    expect([VOICE_TIMBRE.platform[0]!.type, VOICE_TIMBRE.platform[0]!.frequency]).not.toEqual([VOICE_TIMBRE.hall[0]!.type, VOICE_TIMBRE.hall[0]!.frequency]);
    f.starts.at(-1)!.source.onended!();

    const pannersBefore = f.panners.length;
    const filtersBefore = f.filters.length;
    player.play("arrival-tokyo");
    await flush();
    expect(f.panners).toHaveLength(pannersBefore);
    expect(f.filters.slice(filtersBefore).map((x) => [x.type, x.frequency.value])).toEqual(
      VOICE_TIMBRE.car.map((x) => [x.type, x.frequency]),
    );
    f.starts.at(-1)!.source.onended!();

    player.play("crowd", { at, gain: 0.2 });
    await flush();
    expect(f.gains.at(-1)!.gain.value).toBe(0.2);
    expect(f.panners).toHaveLength(pannersBefore + 1);
    expect(f.filters.at(-1)!.frequency.value).toBe(VOICE_TIMBRE.crowd[0]!.frequency);
    expect(player.isPaActive()).toBe(false);
    player.dispose();
  });

  it("never overlaps PA clips, allows quiet crowd fragments beside PA, and blocks PA while muted", async () => {
    const f = fakeVoiceContext();
    let muted = false;
    const a = createVoicePlayer({ context: f.context, destination, isMuted: () => muted, fetch: f.fetchStub as unknown as typeof fetch });
    const b = createVoicePlayer({ context: f.context, destination, isMuted: () => muted, fetch: f.fetchStub as unknown as typeof fetch });
    expect(a.play("hall", { at })).toBe(true);
    expect(a.isPaActive()).toBe(true);
    expect(a.play("platform", { at })).toBe(false);
    expect(b.play("arrival-tokyo")).toBe(false);
    expect(b.play("crowd", { at })).toBe(true);
    await flush();
    expect(f.starts).toHaveLength(2);
    expect(f.fetched.filter((u) => u.includes("arrival-tokyo"))).toHaveLength(0);

    a.cancelPa();
    expect(a.isPaActive()).toBe(false);
    expect(f.starts[0]!.source.stopped).toBe(1);
    expect(f.starts[1]!.source.stopped).toBe(0);
    expect(b.play("arrival-tokyo")).toBe(true);
    expect(b.isPaActive()).toBe(true);
    await flush();

    b.cancelPa();
    muted = true;
    expect(a.play("hall", { at })).toBe(false);
    muted = false;
    expect(a.play("hall", { at })).toBe(true);
    await flush();
    a.dispose();
    b.dispose();
  });

  it("leaves station voices behind when boarding and restores them on exit", async () => {
    const f = fakeVoiceContext();
    const bus = { context: f.context, destination, fetch: f.fetchStub as unknown as typeof fetch };
    const station = createVoicePlayer(bus);
    station.play("hall");
    station.play("crowd");
    await flush();
    const car = createVoicePlayer({ ...bus, inCar: true });
    expect(f.starts.map(s => s.source.stopped)).toEqual([1, 1]);
    expect(station.play("platform")).toBe(false);
    expect(station.play("crowd")).toBe(false);
    expect(car.play("arrival-shinjuku")).toBe(true);
    await flush();
    car.dispose();
    expect(station.play("platform")).toBe(true);
    station.dispose();
  });

  it("stops active nodes on dispose and releases the PA slot", async () => {
    const f = fakeVoiceContext();
    const a = createVoicePlayer({ context: f.context, destination, fetch: f.fetchStub as unknown as typeof fetch });
    const b = createVoicePlayer({ context: f.context, destination, fetch: f.fetchStub as unknown as typeof fetch });
    const done = vi.fn();
    a.play("hall", { at, onDone: done });
    await flush();
    expect(f.starts).toHaveLength(1);
    a.dispose();
    expect(done).toHaveBeenCalledOnce();
    expect(f.starts[0]!.source.stopped).toBe(1);
    expect(f.disconnectCount()).toBeGreaterThan(0);
    expect(a.play("hall", { at })).toBe(false);
    expect(b.play("platform", { at })).toBe(true);
    await flush();
    b.dispose();
  });

  it("drops a late decode after dispose or mute without starting nodes", async () => {
    const f = fakeVoiceContext();
    const decode = f.holdDecode();
    const done = vi.fn();
    const a = createVoicePlayer({ context: f.context, destination, fetch: f.fetchStub as unknown as typeof fetch });
    a.play("hall", { at, onDone: done });
    await flush();
    expect(f.fetchStub).toHaveBeenCalledOnce();
    a.dispose();
    expect(done).toHaveBeenCalledOnce();
    decode.resolve();
    await flush();
    expect(f.starts).toHaveLength(0);
    expect(a.isPaActive()).toBe(false);
    f.releaseDecode();
  });

  it("drops a late decode when the host is muted, and frees the PA slot", async () => {
    const f = fakeVoiceContext();
    const decode = f.holdDecode();
    let muted = false;
    const player = createVoicePlayer({ context: f.context, destination, isMuted: () => muted, fetch: f.fetchStub as unknown as typeof fetch });
    const done = vi.fn();
    const onStart = vi.fn();
    expect(player.play("platform", { at, onStart, onDone: done })).toBe(true);
    await flush();
    muted = true;
    decode.resolve();
    await flush();
    expect(f.starts).toHaveLength(0);
    expect(onStart).not.toHaveBeenCalled();
    expect(done).toHaveBeenCalledOnce();
    expect(player.isPaActive()).toBe(false);
    muted = false;
    expect(player.play("platform", { at })).toBe(true);
    await flush();
    expect(f.starts).toHaveLength(1);
    player.dispose();
  });

  it("cancels a pending request once and removes failed decodes from the cache", async () => {
    const f = fakeVoiceContext();
    const decode = f.holdDecode();
    const done = vi.fn();
    const a = createVoicePlayer({ context: f.context, destination, fetch: f.fetchStub as unknown as typeof fetch });
    const b = createVoicePlayer({ context: f.context, destination, fetch: f.fetchStub as unknown as typeof fetch });
    a.play("hall", { onDone: done });
    await flush();
    a.dispose();
    expect(done).toHaveBeenCalledOnce();
    decode.resolve();
    await flush();
    expect(f.starts).toHaveLength(0);
    expect(b.play("platform", { at })).toBe(true);
    await flush();
    expect(f.starts).toHaveLength(1);
    f.starts[0]!.source.onended!();
    b.dispose();

    const failing = fakeVoiceContext();
    const fetchOnce = vi.fn()
      .mockResolvedValueOnce({ ok: false, status: 503, arrayBuffer: async () => new ArrayBuffer(0) } as unknown as Response)
      .mockResolvedValueOnce({ ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(8) } as unknown as Response);
    const c = createVoicePlayer({ context: failing.context, destination, fetch: fetchOnce as unknown as typeof fetch });
    const failDone = vi.fn();
    expect(c.play("arrival-yoyogi", { onDone: failDone })).toBe(true);
    await flush();
    expect(failDone).toHaveBeenCalledOnce();
    expect(c.isPaActive()).toBe(false);
    expect(c.play("arrival-yoyogi")).toBe(true);
    await flush();
    expect(fetchOnce).toHaveBeenCalledTimes(2);
    expect(failing.starts).toHaveLength(1);
    expect(c.isPaActive()).toBe(true);
    c.dispose();
  });
});

function fakeAmbienceContext() {
  const param = (value = 0) => ({
    value,
    setValueAtTime(v: number) { this.value = v; },
    linearRampToValueAtTime(v: number) { this.value = v; },
    exponentialRampToValueAtTime(v: number) { this.value = v; },
    setTargetAtTime(v: number) { this.value = v; },
    cancelScheduledValues() {},
  });
  const node = (extra: object = {}) => ({ connect: (n: unknown) => n, disconnect() {}, ...extra });
  const gains: { gain: ReturnType<typeof param> }[] = [];
  const sources: { loop: boolean; started: number; stopped: number }[] = [];
  let oscillators = 0;
  const ctx = {
    state: "running", currentTime: 0, sampleRate: 10,
    createBuffer: (channels: number, len: number) => ({
      numberOfChannels: channels, sampleRate: 10, duration: len / 10,
      getChannelData: () => new Float32Array(len),
    }),
    createBufferSource: () => {
      const s = { ...node(), buffer: null as unknown, loop: false, playbackRate: param(1), started: 0, stopped: 0,
        start() { s.started++; }, stop() { s.stopped++; } };
      sources.push(s);
      return s;
    },
    createBiquadFilter: () => node({ type: "lowpass", frequency: param(), Q: param() }),
    createGain: () => {
      const g = { ...node(), gain: param(1) };
      gains.push(g);
      return g;
    },
    createDelay: () => node({ delayTime: param() }),
    createStereoPanner: () => node({ pan: param() }),
    createOscillator: () => { oscillators++; throw new Error("ambience must not create a murmur oscillator"); },
  };
  return { context: ctx as unknown as AudioContext, ctx, gains, sources, oscillators: () => oscillators };
}

it("replaces the white-noise murmur with quiet occasional spatial crowd fragments tied to nearby walkers", () => {
  vi.useFakeTimers();
  try {
    const f = fakeAmbienceContext();
    const plays: { clip: string; opts: { at?: { x: number; y: number; z: number }; gain?: number } }[] = [];
    const fake: VoicePlayer = {
      play(clip, opts = {}) { plays.push({ clip, opts }); return true; },
      cancelPa() {}, cancel: vi.fn(), isPaActive: () => false, dispose() {},
    };
    const ambience = createAmbience(f.context, {} as AudioNode, undefined, { voice: fake, random: () => 0 });
    expect(f.oscillators()).toBe(0);
    // Only the looped HVAC bed remains; no looped white-noise murmur source.
    expect(f.sources.filter((s) => s.loop)).toHaveLength(1);

    const listener = { x: 5, y: 1, z: -3 };
    ambience.update({ nearby: 0, openness: 1, listener });
    for (let t = 1; t <= 60; t++) { f.ctx.currentTime = t; ambience.update({ nearby: 0, openness: 1, listener }); }
    expect(plays).toEqual([]);

    f.ctx.currentTime = 61;
    ambience.update({ nearby: 1, openness: 1, listener }); // schedules 18 * 0.8 = 14.4 s ahead
    f.ctx.currentTime = 75.3;
    ambience.update({ nearby: 1, openness: 1, listener });
    expect(plays).toHaveLength(0);
    f.ctx.currentTime = 75.5;
    ambience.update({ nearby: 1, openness: 1, listener });
    expect(plays).toHaveLength(1);
    expect(plays[0]!.clip).toBe("crowd");
    expect(plays[0]!.opts.gain!).toBeLessThan(0.3);
    const at = plays[0]!.opts.at!;
    const distance = Math.hypot(at.x - listener.x, at.y - listener.y, at.z - listener.z);
    expect(distance).toBeGreaterThanOrEqual(2);
    expect(distance).toBeLessThanOrEqual(7);
    expect(ambience.info().murmurGain).toBeGreaterThan(0);
    expect(f.oscillators()).toBe(0);

    ambience.update({ nearby: 0, openness: 1, listener });
    expect(fake.cancel).toHaveBeenCalledWith("crowd");
    expect(ambience.info().murmurGain).toBe(0);
    ambience.dispose();
    vi.runAllTimers();
  } finally {
    vi.useRealTimers();
  }
});

it("softens recorded Shinjuku beds while a PA clip is active", () => {
  const f = fakeAmbienceContext();
  let pa = true;
  const fake: VoicePlayer = {
    play: () => true, cancelPa() {}, cancel() {}, isPaActive: () => pa, dispose() {},
  };
  const buffer = { duration: 3 } as AudioBuffer;
  const ambience = createAmbience(f.context, {} as AudioNode, { concourse: buffer, platform: buffer }, { voice: fake });
  ambience.update({ nearby: 0, zone: "concourse", openness: 1 });
  expect(f.gains[1]!.gain.value).toBeCloseTo(0.60 * 0.45, 5);
  expect(f.gains[2]!.gain.value).toBe(0);
  pa = false;
  ambience.update({ nearby: 0, zone: "platform", openness: 1 });
  expect(f.gains[1]!.gain.value).toBe(0);
  expect(f.gains[2]!.gain.value).toBeCloseTo(0.65, 5);
  ambience.dispose();
});
