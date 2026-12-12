// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { resolveStationAcousticProfile } from "../../../../stations/shared/acoustic-zones.ts";

export function createStationAcoustics(context: AudioContext, input: GainNode, output: AudioNode) {
  type Profile = ReturnType<typeof resolveStationAcousticProfile>;
  const dry = context.createGain();
  input.connect(dry).connect(output);
  const reverbs = new Map<Profile, { convolver: ConvolverNode; filter: BiquadFilterNode; wet: GainNode }>();
  let active: Profile | undefined;

  return {
    setZone(hint: Parameters<typeof resolveStationAcousticProfile>[0]) {
      const profile = resolveStationAcousticProfile(hint);
      if (active === profile) return;
      let reverb = reverbs.get(profile);
      if (!reverb) {
        const length = Math.ceil(context.sampleRate * profile.rt60Seconds);
        const impulse = context.createBuffer(1, length, context.sampleRate);
        const samples = impulse.getChannelData(0);
        let seed = 12345;
        for (let i = 0; i < length; i++) {
          seed = (seed * 1664525 + 1013904223) >>> 0;
          samples[i] = (seed / 2147483648 - 1) * Math.exp(-Math.log(1000) * i / length);
        }
        const convolver = context.createConvolver();
        convolver.buffer = impulse;
        const filter = context.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.value = profile.lowpassHz;
        const wet = context.createGain();
        wet.gain.value = 0;
        input.connect(wet).connect(convolver).connect(filter).connect(output);
        reverb = { convolver, filter, wet };
        reverbs.set(profile, reverb);
      }
      const now = context.currentTime;
      if (active) reverbs.get(active)!.wet.gain.setTargetAtTime(0, now, 0.08);
      reverb.wet.gain.setTargetAtTime(profile.wetGain, now, 0.08);
      dry.gain.setTargetAtTime(1 - profile.wetGain, now, 0.08);
      active = profile;
    },
    dispose() {
      dry.disconnect();
      for (const { convolver, filter, wet } of reverbs.values()) {
        wet.disconnect();
        convolver.disconnect();
        filter.disconnect();
      }
    },
  };
}
