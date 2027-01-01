import type { AcousticZone } from "@gteki/scene-api";
import type { VoicePlayer } from "../../shared/voice.ts";
// Procedural station ambience (WebAudio noise plus original recorded crowd fragments): an
// HVAC/concourse bed and footsteps whose density follows the number of pedestrians near the
// listener. Occasional quiet spatial crowd fragments replace the old constant white-noise
// murmur and only play while pedestrians are nearby. Chimes and announcements live in
// station-sound.ts under the #858 ruling (original chime, own sentences, no recordings).

export interface AmbienceInput {
  /** Pedestrians within ~8 m of the listener. */
  nearby: number;
  zone?: AcousticZone;
  /** 0..1 openness of the space around the listener (wide hall = 1). */
  openness: number;
  /** Listener position in renderer space, for placing spatial crowd fragments nearby. */
  listener?: { x: number; y: number; z: number };
}

export interface AmbienceOptions {
  voice?: VoicePlayer | null;
  isMuted?: () => boolean;
  random?: () => number;
}

export function noiseBuffer(ctx: AudioContext, seconds: number, brown: boolean) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  let last = 0;
  let s = 12345;
  for (let i = 0; i < len; i++) {
    s = (s * 1664525 + 1013904223) >>> 0;
    const w = (s / 4294967296) * 2 - 1;
    if (brown) {
      last = (last + 0.02 * w) / 1.02;
      d[i] = last * 3.5;
    } else d[i] = w;
  }
  return buf;
}

const CROWD_MIN_INTERVAL_S = 8;
const CROWD_MAX_INTERVAL_S = 18;
const CROWD_RADIUS_MIN_M = 2;
const CROWD_RADIUS_MAX_M = 7;
const CROWD_GAIN = 0.28;
/** Recorded beds ease down while a spatial PA clip is speaking, then return. */
const RECORDED_DUCK = 0.45;

export function createAmbience(ctx: AudioContext, destination: AudioNode, recorded?: { concourse: AudioBuffer; platform: AudioBuffer }, options: AmbienceOptions = {}) {
  const master = ctx.createGain();
  master.gain.value = 0;
  master.connect(destination);
  master.gain.linearRampToValueAtTime(0.9, ctx.currentTime + 2.5); // fade in

  const voice = options.voice ?? null;
  const isMuted = options.isMuted ?? (() => false);
  const random = options.random ?? Math.random;
  let crowdNextAt = Infinity;
  let crowdLevel = 0;

  function scheduleCrowd(now: number, nearby: number) {
    const density = Math.max(0, Math.min(1, (nearby - 1) / 5));
    const base = CROWD_MAX_INTERVAL_S + (CROWD_MIN_INTERVAL_S - CROWD_MAX_INTERVAL_S) * density;
    crowdNextAt = now + base * (0.8 + 0.4 * random());
  }

  function updateCrowd(input: AmbienceInput) {
    if (!voice) return;
    if (isMuted() || input.nearby <= 0) {
      if (crowdLevel > 0) voice.cancel("crowd");
      crowdNextAt = Infinity;
      crowdLevel = 0;
      return;
    }
    if (!Number.isFinite(crowdNextAt)) {
      scheduleCrowd(ctx.currentTime, input.nearby);
      return;
    }
    if (ctx.currentTime >= crowdNextAt && !crowdLevel && !voice.isPaActive()) {
      const listener = input.listener ?? { x: 0, y: 0, z: 0 };
      const angle = random() * Math.PI * 2;
      const radius = CROWD_RADIUS_MIN_M + random() * (CROWD_RADIUS_MAX_M - CROWD_RADIUS_MIN_M);
      const gain = CROWD_GAIN * (0.7 + 0.3 * input.openness);
      const accepted = voice.play("crowd", {
        at: { x: listener.x + Math.cos(angle) * radius, y: listener.y, z: listener.z + Math.sin(angle) * radius },
        gain,
        onDone: () => { crowdLevel = 0; },
      });
      crowdLevel = accepted ? gain : 0;
      crowdNextAt = ctx.currentTime + 20 + 20 * random();
    }
  }

  if (recorded) {
    const layers = [recorded.concourse, recorded.platform].map((buffer) => {
      const source = ctx.createBufferSource(); source.buffer = buffer; source.loop = true;
      const gain = ctx.createGain(); gain.gain.value = 0;
      source.connect(gain).connect(destination); source.start();
      return { source, gain };
    });
    return {
      info: () => ({ bedGain: layers[0]!.gain.gain.value + layers[1]!.gain.gain.value, murmurGain: crowdLevel }),
      update(input: AmbienceInput) {
        updateCrowd(input);
        const duck = voice?.isPaActive() ? RECORDED_DUCK : 1;
        layers[0]!.gain.gain.setTargetAtTime((input.zone === "concourse" || input.zone === "passage" ? 0.60 : 0) * duck, ctx.currentTime, 0.8);
        layers[1]!.gain.gain.setTargetAtTime((input.zone === "platform" ? 0.65 : 0) * duck, ctx.currentTime, 0.8);
      },
      dispose() {
        master.disconnect();
        for (const { source, gain } of layers) { source.stop(); source.disconnect(); gain.disconnect(); }
      },
    };
  }

  // HVAC / room tone: looped brown noise, low-passed.
  const bed = ctx.createBufferSource();
  bed.buffer = noiseBuffer(ctx, 6, true);
  bed.loop = true;
  const bedLp = ctx.createBiquadFilter();
  bedLp.type = "lowpass";
  bedLp.frequency.value = 320;
  const bedGain = ctx.createGain();
  bedGain.gain.value = 0.16;
  bed.connect(bedLp).connect(bedGain).connect(master);
  bed.start();

  // Footsteps: short filtered noise bursts, scheduled ahead.
  const click = noiseBuffer(ctx, 0.08, false);
  const stepBus = ctx.createGain();
  stepBus.gain.value = 1.0;
  // A touch of hard-surface reflection: two short feedback-free delays.
  const d1 = ctx.createDelay(0.2), d2 = ctx.createDelay(0.2);
  d1.delayTime.value = 0.045;
  d2.delayTime.value = 0.083;
  const refl = ctx.createGain();
  refl.gain.value = 0.22;
  stepBus.connect(master);
  stepBus.connect(d1).connect(refl).connect(master);
  stepBus.connect(d2).connect(refl);

  let rate = 0; // steps per second
  let nextAt = ctx.currentTime + 0.5;
  let seed = 99;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);

  function step(at: number) {
    const src = ctx.createBufferSource();
    src.buffer = click;
    src.playbackRate.value = 0.7 + rnd() * 0.5;
    const hp = ctx.createBiquadFilter();
    hp.type = "bandpass";
    hp.frequency.value = 1400 + rnd() * 1800;
    hp.Q.value = 1.4;
    const g = ctx.createGain();
    const level = 0.05 + rnd() * 0.08;
    g.gain.setValueAtTime(level, at);
    g.gain.exponentialRampToValueAtTime(0.0005, at + 0.06);
    const pan = ctx.createStereoPanner();
    pan.pan.value = rnd() * 1.6 - 0.8;
    src.connect(hp).connect(g).connect(pan).connect(stepBus);
    src.start(at);
    src.stop(at + 0.09);
  }

  return {
    info() {
      return { bedGain: bedGain.gain.value, murmurGain: crowdLevel };
    },
    update(input: AmbienceInput) {
      // each walker ~1.8 steps/s; distant ones are masked by the bed
      rate = Math.min(14, input.nearby * 1.8);
      updateCrowd(input);
      bedGain.gain.setTargetAtTime(0.13 + 0.06 * input.openness, ctx.currentTime, 2);
      const horizon = ctx.currentTime + 0.25;
      if (nextAt < ctx.currentTime) nextAt = ctx.currentTime;
      while (rate > 0.2 && nextAt < horizon) {
        step(nextAt);
        nextAt += (1 / rate) * (0.5 + rnd());
      }
      if (rate <= 0.2) nextAt = ctx.currentTime + 0.3;
    },
    dispose() {
      master.gain.cancelScheduledValues(ctx.currentTime);
      master.gain.setTargetAtTime(0, ctx.currentTime, 0.2);
      setTimeout(() => {
        bed.stop();
        master.disconnect();
      }, 600);
    },
  };
}
