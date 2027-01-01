import { expect, it } from "vitest";
import { createTrainSound, rumbleLevel, trainSoundCues } from "./train-sound.ts";

it("crosses each cue once per cycle and ignores clock jumps", () => {
  const cues = [];
  for (let t = 0.25; t <= 120; t += 0.25) cues.push(...trainSoundCues(t - 0.25, t % 120, 120));
  expect(cues).toEqual(["brake", "doorOpen", "doorClose", "approach"]);
  expect(trainSoundCues(0, 10, 120)).toEqual([]);
  expect(rumbleLevel(70)).toBe(0);
  expect(rumbleLevel(5)).toBeGreaterThan(rumbleLevel(20));
});

it("chimes at the stop and skips far or muted doors", () => {
  const tones: number[] = []; const chimes: unknown[] = []; let muted = false;
  const param = () => ({ value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime() {} });
  const node = () => ({ connect: (n: unknown) => n, disconnect() {} });
  const ctx = { sampleRate: 10, currentTime: 0, state: "running", createBuffer: () => ({ getChannelData: () => new Float32Array(20) }), createBufferSource: () => ({ ...node(), start() {}, stop() {} }), createBiquadFilter: () => ({ ...node(), frequency: param() }), createGain: () => ({ ...node(), gain: param() }), createPanner: () => ({ ...node(), positionX: param(), positionY: param(), positionZ: param() }), createOscillator: () => { tones.push(1); return { ...node(), frequency: param(), start() {}, stop() {} }; } } as unknown as AudioContext;
  const sound = createTrainSound({ context: ctx, destination: {} as AudioNode, isMuted: () => muted, chimeAt: (at) => chimes.push(at) });
  const stop = { x: 0, y: 0, z: 0 }; const track = { tt: 107.75, headway: 120, stop, stopEnds: [stop, stop] as [{ x: number; y: number; z: number }, { x: number; y: number; z: number }], pos: null as { x: number; y: number; z: number } | null };
  sound.update([track], stop); track.tt = 108; sound.update([track], stop);
  expect(chimes).toEqual([stop]);
  expect(sound.info().cues).toBe(1);
  track.tt = 15.75; sound.update([track], stop); track.tt = 16; sound.update([track], { x: 41, y: 0, z: 0 });
  track.tt = 34.75; sound.update([track], stop); muted = true; track.tt = 35; sound.update([track], stop);
  expect(tones).toHaveLength(0); expect(sound.info().cues).toBe(1); sound.dispose();
});

it("places cues beside the outer cars and braking beside the moving train", () => {
  const positions: { x: number; y: number; z: number }[] = []; const chimes: unknown[] = [];
  const param = () => ({ value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime() {} });
  const node = () => ({ connect: (n: unknown) => n, disconnect() {} });
  const ctx = { sampleRate: 10, currentTime: 0, state: "running", createBuffer: () => ({ getChannelData: () => new Float32Array(20) }), createBufferSource: () => ({ ...node(), start() {}, stop() {} }), createBiquadFilter: () => ({ ...node(), frequency: param() }), createGain: () => ({ ...node(), gain: param() }), createPanner: () => { const x = param(), y = param(), z = param(); const p = { ...node(), positionX: x, positionY: y, positionZ: z }; positions.push({ get x() { return x.value; }, get y() { return y.value; }, get z() { return z.value; } }); return p; }, createOscillator: () => ({ ...node(), frequency: param(), start() {}, stop() {} }) } as unknown as AudioContext;
  const sound = createTrainSound({ context: ctx, destination: {} as AudioNode, chimeAt: (at) => chimes.push(at) });
  const stop = { x: 0, y: 0, z: 0 }, listener = { x: 58, y: 0, z: 0 };
  const track = { tt: 107.75, headway: 120, stop, stopEnds: [{ x: -58.1, y: 0, z: 0 }, { x: 58.1, y: 0, z: 0 }] as [typeof stop, typeof stop], pos: null as typeof stop | null };
  sound.update([track], listener); track.tt = 108; sound.update([track], listener);
  expect(chimes).toHaveLength(1);
  expect((chimes[0] as typeof listener).x).toBeCloseTo(listener.x);
  track.tt = 15.75; sound.update([track], listener); track.tt = 16; sound.update([track], listener);
  expect(positions.at(-1)!.x).toBeCloseTo(58);
  track.tt = 7.75; track.pos = { x: 0, y: 0, z: 20 }; sound.update([track], listener);
  track.tt = 8; sound.update([track], { x: 58, y: 0, z: 20 });
  expect(positions.at(-1)!.z).toBeCloseTo(20);
  sound.dispose();
});

it("announces an actual approach once near the platform and ignores mid-cycle loads, seeks, distance and mute", () => {
  const param = () => ({ value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime() {} });
  const node = () => ({ connect: (n: unknown) => n, disconnect() {} });
  const ctx = { sampleRate: 10, currentTime: 0, state: "running", createBuffer: () => ({ getChannelData: () => new Float32Array(20) }), createBufferSource: () => ({ ...node(), start() {}, stop() {} }), createBiquadFilter: () => ({ ...node(), frequency: param() }), createGain: () => ({ ...node(), gain: param() }), createPanner: () => ({ ...node(), positionX: param(), positionY: param(), positionZ: param() }), createOscillator: () => ({ ...node(), frequency: param(), start() {}, stop() {} }) } as unknown as AudioContext;
  const stop = { x: 0, y: 0, z: 0 };
  const trackAt = (tt: number) => ({ tt, headway: 120, stop, stopEnds: [{ x: -58.1, y: 0, z: 0 }, { x: 58.1, y: 0, z: 0 }] as [typeof stop, typeof stop], pos: null as typeof stop | null });
  const make = (muted = () => false) => {
    const approaches: { x: number; y: number; z: number }[] = [];
    const sound = createTrainSound({ context: ctx, destination: {} as AudioNode, chimeAt: () => {}, isMuted: muted, onApproach: (at) => approaches.push(at) });
    return { sound, approaches };
  };

  // Mid-cycle load: the first update never crosses a cue, and the next 0.25 s stays inside the window.
  const mid = make();
  const loaded = trackAt(110);
  mid.sound.update([loaded], stop); loaded.tt = 110.25; mid.sound.update([loaded], stop);
  expect(mid.approaches).toHaveLength(0);
  mid.sound.dispose();

  // A seek over the approach boundary (gap > 2 s) is ignored.
  const seek = make();
  const jumped = trackAt(20);
  seek.sound.update([jumped], stop); jumped.tt = 108; seek.sound.update([jumped], stop);
  expect(seek.approaches).toHaveLength(0);
  seek.sound.dispose();

  // Real crossing near the platform: once, at the closest point on the stops.
  const near = make();
  const crossing = trackAt(107.75);
  near.sound.update([crossing], stop); crossing.tt = 108; near.sound.update([crossing], { x: 10, y: 0, z: 0 });
  expect(near.approaches).toHaveLength(1);
  expect(near.approaches[0]!.x).toBeCloseTo(10, 12);
  expect(near.approaches[0]).toMatchObject({ y: 0, z: 0 });
  crossing.tt = 108.25; near.sound.update([crossing], { x: 10, y: 0, z: 0 });
  expect(near.approaches).toHaveLength(1);
  near.sound.dispose();

  // Far listener (beyond 40 m of the stop coordinate) and muted: no callback.
  const far = make();
  const farTrack = trackAt(107.75);
  far.sound.update([farTrack], stop); farTrack.tt = 108; far.sound.update([farTrack], { x: 120, y: 0, z: 0 });
  expect(far.approaches).toHaveLength(0);
  far.sound.dispose();

  let muted = true;
  const quiet = make(() => muted);
  const quietTrack = trackAt(107.75);
  quiet.sound.update([quietTrack], stop); quietTrack.tt = 108; quiet.sound.update([quietTrack], stop);
  expect(quiet.approaches).toHaveLength(0);
  muted = false;
  quiet.sound.dispose();
});
