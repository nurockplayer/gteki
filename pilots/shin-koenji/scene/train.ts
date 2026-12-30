// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import type { SceneContext } from "../../../packages/scene-api/src/index.ts";
import { stopPose, type StopPhase } from "../../../stations/shared/rolling-stock/motion.ts";

type Three = SceneContext["THREE"];

/**
 * Game alignment shared with the 2000 series model (#2527). Design assumptions, not a survey. Each platform is
 * authored in its own frame: platform 2 is platform 1 turned half round. Trains run from local +x to -x.
 */
export const TRACK = { deckHalf: 60, deckEdge: 4, railTop: -5.065, z: 2.5, carWidth: 2.78, trainHalf: 54 };
export const DOORS = Array.from({ length: 18 }, (_, i) => -51 + i * 6);

/**
 * Seconds in the cycle that stations/shinjuku/gteki/train-sound.ts already uses: braking at 8, doors open at 16 and
 * close at 35. Platform 2 runs half a cycle later.
 */
export const HEADWAY = 120;
/** Until rolling stock exists a train only goes by out of sight, beyond the bend of the arrival tunnel. */
export const PASS = { seconds: 14, from: 104, to: 66 };

/**
 * The stopping train's cycle, on the same clock as train-sound.ts: stopped by 14 s, doors open at 16 s and close at 35 s,
 * leaves from 40 s and is gone by 54 s.
 */
const STOPPING: readonly (readonly [StopPhase, number])[] = [
  ["approach", 14], ["stopped", 16], ["opening", 18], ["open", 35], ["closing", 37], ["closed", 40], ["leaving", 54], ["away", HEADWAY],
];
/** Metres either side of the stop, so the whole 108 m train clears the 120 m deck by 0 and 54 s. */
const TRAVEL = TRACK.deckHalf + TRACK.trainHalf;

export interface Train {
  phase: StopPhase;
  /** Metres past the stop, in the running direction (local +x to -x); 0 while it stands here. */
  along: number;
  /** 0 to 1. */
  open: number;
  /** True only while the train stands here with the doors fully open. */
  boarding: boolean;
}

/** The train on `side` at `elapsed` seconds, or null while none is here. Platform 2 runs half a cycle later. */
export function trainAt(elapsed: number, side: 1 | -1): Train | null {
  if (elapsed < 0) return null;
  const pose = stopPose(STOPPING, (elapsed + (side === 1 ? 0 : HEADWAY / 2)) % HEADWAY, TRAVEL);
  return pose.phase === "away" ? null : { ...pose, boarding: pose.phase === "open" };
}

export interface Pass {
  /** 1 = platform 1, -1 = platform 2. */
  side: 1 | -1;
  /** Seconds into the pass. */
  t: number;
  /** Lamp and sound source in scene coordinates. */
  x: number;
  y: number;
  z: number;
  /** 0 to 1, for the light and nothing else. */
  power: number;
}

export function passAt(elapsed: number): Pass | null {
  for (const side of [1, -1] as const) {
    const t = (elapsed + (side === 1 ? 0 : HEADWAY / 2)) % HEADWAY;
    if (t >= PASS.seconds) continue;
    const u = t / PASS.seconds, x = PASS.from + (PASS.to - PASS.from) * u;
    return { side, t, x: side * x, y: TRACK.railTop + 1, z: side * (TRACK.z + bend(x)), power: Math.sin(Math.PI * u) ** 2 };
  }
  return null;
}

/** Sideways drift of the tunnel past the end of the platform, so its far end is never in view. */
export function bend(x: number): number {
  return Math.max(0, Math.abs(x) - TRACK.deckHalf) ** 2 / 260;
}

/**
 * What the train sound tool is told. Its brake and door cues sit at 8, 16 and 35 s, so the pass is squeezed below 8
 * and nothing sounds like a train that stopped. A tunnel carries sound further than open air, hence the shorter reach.
 */
export function heardAt(pass: Pass | null, ear: { x: number; y: number; z: number }) {
  const audible = pass && ear.y < -1.5;
  const stop = { x: 0, y: TRACK.railTop, z: 0 };
  if (!audible) return { tt: 60, headway: HEADWAY, stop, stopEnds: [stop, stop] as [typeof stop, typeof stop], pos: null };
  const dx = pass.x - ear.x, dy = pass.y - ear.y, dz = pass.z - ear.z, d = Math.hypot(dx, dy, dz);
  const k = (3 + d * 0.14 + Math.max(0, Math.abs(ear.z) - 11)) / d;
  return { tt: pass.t * 7.5 / PASS.seconds, headway: HEADWAY, stop, stopEnds: [stop, stop] as [typeof stop, typeof stop],
    pos: { x: ear.x + dx * k, y: ear.y + dy * k, z: ear.z + dz * k } };
}

/** Lamp position and power, shared by every track-side finish. */
export type Lamp = { value: InstanceType<Three["Vector4"]> };

/** Let a finish take the moving lamp in its own shader. No scene light, so other materials pay nothing for it. */
export function lampLit(material: InstanceType<Three["Material"]>, lamp: Lamp): void {
  const before = material.onBeforeCompile, key = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    shader.uniforms.m03Lamp = lamp;
    shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vM03;")
      .replace("#include <project_vertex>", `#include <project_vertex>
        vec4 m03 = vec4(transformed, 1.);
        #ifdef USE_INSTANCING
          m03 = instanceMatrix * m03;
        #endif
        vM03 = (modelMatrix * m03).xyz;`);
    shader.fragmentShader = shader.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vM03;\nuniform vec4 m03Lamp;")
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
        vec3 m03To = m03Lamp.xyz - vM03;
        float m03Facing = max(dot(normal, normalize((viewMatrix * vec4(m03To, 0.)).xyz)), 0.);
        totalEmissiveRadiance += diffuseColor.rgb * vec3(1., .95, .84) * m03Lamp.w * (.12 + m03Facing) * 9. / (1. + dot(m03To, m03To) * .03);`);
  };
  material.customProgramCacheKey = () => key + "|m03-lamp";
}
