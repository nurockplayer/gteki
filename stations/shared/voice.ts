// Shared WebAudio voice layer: original scripts synthesized with VOICEVOX Nemo (see
// apps/web/src/audio/voice/SOURCES.md). Clips decode lazily and are cached per AudioContext;
// nothing is fetched until a clip actually plays on a running (unlocked) context. PA clips
// (hall, platform, arrivals) are mutually exclusive per context, and every player tracks its
// own nodes so mute, cancellation and disposal can stop a clip or drop a late decode.

export type VoiceClipKey =
  | "hall"
  | "handrail"
  | "baggage"
  | "walking-phone"
  | "platform"
  | "crowd"
  | "arrival-ikebukuro"
  | "arrival-shinjuku"
  | "arrival-shibuya"
  | "arrival-tokyo"
  | "arrival-koenji"
  | "arrival-yoyogi";

export type VoiceSpace = "hall" | "platform" | "car" | "crowd";

export interface VoiceClipSpec {
  /** Built asset URL; untransformed imports do not fetch until play(). */
  readonly url: string;
  readonly space: VoiceSpace;
  /** PA clips share one slot per AudioContext so announcements never overlap. */
  readonly pa: boolean;
  readonly gain: number;
}

export const VOICE_CLIPS: Record<VoiceClipKey, VoiceClipSpec> = {
  hall: { url: new URL("../../apps/web/src/audio/voice/hall.opus", import.meta.url).href, space: "hall", pa: true, gain: 0.9 },
  "handrail": { url: new URL("../../apps/web/src/audio/voice/handrail.opus", import.meta.url).href, space: "hall", pa: true, gain: 0.9 },
  "baggage": { url: new URL("../../apps/web/src/audio/voice/baggage.opus", import.meta.url).href, space: "hall", pa: true, gain: 0.9 },
  "walking-phone": { url: new URL("../../apps/web/src/audio/voice/walking-phone.opus", import.meta.url).href, space: "hall", pa: true, gain: 0.9 },
  platform: { url: new URL("../../apps/web/src/audio/voice/platform.opus", import.meta.url).href, space: "platform", pa: true, gain: 0.9 },
  crowd: { url: new URL("../../apps/web/src/audio/voice/crowd.opus", import.meta.url).href, space: "crowd", pa: false, gain: 0.32 },
  "arrival-ikebukuro": { url: new URL("../../apps/web/src/audio/voice/arrival-ikebukuro.opus", import.meta.url).href, space: "car", pa: true, gain: 0.95 },
  "arrival-shinjuku": { url: new URL("../../apps/web/src/audio/voice/arrival-shinjuku.opus", import.meta.url).href, space: "car", pa: true, gain: 0.95 },
  "arrival-shibuya": { url: new URL("../../apps/web/src/audio/voice/arrival-shibuya.opus", import.meta.url).href, space: "car", pa: true, gain: 0.95 },
  "arrival-tokyo": { url: new URL("../../apps/web/src/audio/voice/arrival-tokyo.opus", import.meta.url).href, space: "car", pa: true, gain: 0.95 },
  "arrival-koenji": { url: new URL("../../apps/web/src/audio/voice/arrival-koenji.opus", import.meta.url).href, space: "car", pa: true, gain: 0.95 },
  "arrival-yoyogi": { url: new URL("../../apps/web/src/audio/voice/arrival-yoyogi.opus", import.meta.url).href, space: "car", pa: true, gain: 0.95 },
};

const ARRIVAL_CLIPS: Record<string, VoiceClipKey> = {
  ikebukuro: "arrival-ikebukuro",
  shinjuku: "arrival-shinjuku",
  shibuya: "arrival-shibuya",
  tokyo: "arrival-tokyo",
  koenji: "arrival-koenji",
  yoyogi: "arrival-yoyogi",
};

/** Correct single arrival clip key for a supported station, or null for anything else. */
export function arrivalVoiceClip(station: string): VoiceClipKey | null {
  return Object.hasOwn(ARRIVAL_CLIPS, station) ? ARRIVAL_CLIPS[station]! : null;
}

export interface VoiceFilter {
  readonly type: BiquadFilterType;
  readonly frequency: number;
  readonly Q: number;
}

/** Modest tone shaping that distinguishes hall PA, platform PA, in-car PA and crowd. */
export const VOICE_TIMBRE: Record<VoiceSpace, readonly VoiceFilter[]> = {
  hall: [{ type: "highpass", frequency: 240, Q: 0.7 }, { type: "lowpass", frequency: 5200, Q: 0.7 }],
  platform: [{ type: "highpass", frequency: 300, Q: 0.7 }, { type: "lowpass", frequency: 4600, Q: 0.7 }],
  car: [{ type: "highpass", frequency: 180, Q: 0.7 }, { type: "lowpass", frequency: 6400, Q: 0.7 }],
  crowd: [{ type: "lowpass", frequency: 3000, Q: 0.7 }],
};

export interface PlayVoiceOptions {
  /** Renderer-space position; omit for a centered (in-car) clip. */
  at?: { x: number; y: number; z: number };
  gain?: number;
  /** Only after decoding and starting a source on the live bus. */
  onStart?: () => void;
  /** Fires once when the clip ends, fails to start, or is cancelled. */
  onDone?: () => void;
}

export interface VoicePlayer {
  /** Accepts a play request when unmuted on a running context; never blocks. Returns false if skipped. */
  play(clip: VoiceClipKey, opts?: PlayVoiceOptions): boolean;
  /** Stops only this player's PA clip(s) and pending PA requests. */
  cancelPa(): void;
  /** Stop a particular clip, or all pending and active clips owned by this player. */
  cancel(clip?: VoiceClipKey): void;
  /** True while any PA clip is pending or active on the shared context. */
  isPaActive(): boolean;
  dispose(): void;
}

export interface VoicePlayerOptions {
  context: AudioContext;
  destination: AudioNode;
  isMuted?: () => boolean;
  /** While aboard, leave sounds from the station behind. */
  inCar?: boolean;
  /** Test seam; defaults to global fetch at play time. */
  fetch?: typeof fetch;
}

interface ContextVoiceState {
  buffers: Map<VoiceClipKey, Promise<AudioBuffer>>;
  players: Set<VoicePlayer>;
  car: VoicePlayer | null;
  pa: Playback | null;
}

const contextStates = new WeakMap<AudioContext, ContextVoiceState>();

function stateFor(context: AudioContext): ContextVoiceState {
  let state = contextStates.get(context);
  if (!state) {
    state = { buffers: new Map(), players: new Set(), car: null, pa: null };
    contextStates.set(context, state);
  }
  return state;
}

function loadClip(context: AudioContext, clip: VoiceClipKey, fetcher?: typeof fetch): Promise<AudioBuffer> {
  const state = stateFor(context);
  let pending = state.buffers.get(clip);
  if (!pending) {
    const spec = VOICE_CLIPS[clip];
    const request = fetcher ?? globalThis.fetch;
    pending = (async () => {
      const response = await request(spec.url);
      if (!response.ok) throw new Error(`voice clip ${clip} failed: ${response.status}`);
      return context.decodeAudioData(await response.arrayBuffer());
    })();
    state.buffers.set(clip, pending);
    pending.catch(() => { if (state.buffers.get(clip) === pending) state.buffers.delete(clip); });
  }
  return pending;
}

interface Playback {
  clip: VoiceClipKey;
  onDone: (() => void) | undefined;
  source?: AudioBufferSourceNode;
  nodes: AudioNode[];
}

/** A mute gesture cancels even a pending decode, including a ride on the same master bus. */
export function cancelVoices(context: AudioContext): void {
  contextStates.get(context)?.players.forEach(player => player.cancel());
}

export function createVoicePlayer(options: VoicePlayerOptions): VoicePlayer {
  const { context, destination } = options;
  const state = stateFor(context);
  const owned = new Set<Playback>();
  let disposed = false;

  function finish(playback: Playback, stop = false): void {
    if (!owned.delete(playback)) return;
    if (state.pa === playback) state.pa = null;
    if (playback.source) {
      playback.source.onended = null;
      if (stop) playback.source.stop();
    }
    for (const node of playback.nodes) node.disconnect();
    playback.onDone?.();
  }

  function audible(): boolean {
    return !disposed && !options.isMuted?.() && context.state === "running" && (!state.car || state.car === player);
  }

  async function start(playback: Playback, opts: PlayVoiceOptions): Promise<void> {
    const { clip, nodes } = playback;
    const spec = VOICE_CLIPS[clip];
    try {
      const buffer = await loadClip(context, clip, options.fetch);
      if (!owned.has(playback) || !audible()) return finish(playback);
      const source = context.createBufferSource();
      source.buffer = buffer;
      nodes.push(source);
      let node: AudioNode = source;
      for (const preset of VOICE_TIMBRE[spec.space]) {
        const filter = context.createBiquadFilter();
        filter.type = preset.type;
        filter.frequency.value = preset.frequency;
        filter.Q.value = preset.Q;
        node.connect(filter);
        nodes.push(filter);
        node = filter;
      }
      const gain = context.createGain();
      gain.gain.value = opts.gain ?? spec.gain;
      node.connect(gain);
      nodes.push(gain);
      node = gain;
      if (opts.at) {
        const panner = context.createPanner();
        panner.panningModel = "equalpower";
        panner.distanceModel = "inverse";
        // A line of platform speakers covers a wider area than a single hall speaker.
        panner.refDistance = spec.space === "platform" ? 7.5 : 5;
        panner.positionX.value = opts.at.x;
        panner.positionY.value = opts.at.y;
        panner.positionZ.value = opts.at.z;
        node.connect(panner);
        nodes.push(panner);
        node = panner;
      }
      node.connect(destination);
      source.onended = () => finish(playback);
      source.start();
      playback.source = source;
      opts.onStart?.();
    } catch (error) {
      if (owned.has(playback)) console.warn(`Could not play voice clip ${clip}`, error);
      finish(playback);
    }
  }

  const player: VoicePlayer = {
    play(clip, opts = {}) {
      const { pa } = VOICE_CLIPS[clip];
      if (!audible() || (pa && state.pa)) return false;
      const playback: Playback = { clip, nodes: [], onDone: opts.onDone };
      owned.add(playback);
      if (pa) state.pa = playback;
      void start(playback, opts);
      return true;
    },
    cancelPa() {
      if (state.pa && owned.has(state.pa)) finish(state.pa, true);
    },
    cancel(clip) {
      for (const playback of owned) if (!clip || playback.clip === clip) finish(playback, true);
    },
    isPaActive: () => state.pa !== null,
    dispose() {
      disposed = true;
      state.players.delete(player);
      if (state.car === player) state.car = null;
      player.cancel();
    },
  };
  if (options.inCar) {
    state.car = player;
    cancelVoices(context);
  }
  state.players.add(player);
  return player;
}
