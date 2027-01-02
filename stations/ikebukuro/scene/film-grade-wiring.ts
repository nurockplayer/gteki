// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import type { StationScene } from "@gteki/scene-api";
import { Scene, type Camera, type Object3D, type Vector3 } from "three";
import {
  applyFogToScene,
  blendFilmGradeProfiles,
  resolveZoneFilmGrade,
  type FilmGradeMood,
  type FilmGradeProfile,
} from "../../shared/film-grade.ts";

const moods = {
  concourse: "concourse-fluorescent",
  retail: "arcade-warm-night",
  plaza: "plaza-airy",
} as const satisfies Record<string, FilmGradeMood>;

function stationProfile(mood: FilmGradeMood): FilmGradeProfile {
  const { profile } = resolveZoneFilmGrade(mood, mood, 1);
  const { fog } = profile;
  // Keep the Central white and cream finishes bright under ACES and keep dark
  // preset fog from obscuring the lit ceilings and walls at corridor distances.
  return {
    ...profile,
    toneMappingExposure: profile.toneMappingExposure * 1.2,
    fog: fog.type === "exp2" ? { ...fog, density: fog.density * 0.25 } : fog,
  };
}

export function wireIkebukuroFilmGrade(
  station: StationScene,
  previewNext: boolean | undefined,
  zoneAt: (position: Vector3) => keyof typeof moods,
): StationScene {
  if (!previewNext) return station;

  let nextMood: FilmGradeMood | undefined;
  let mood: FilmGradeMood | undefined;
  let profile: FilmGradeProfile | undefined;
  let transition: { from: FilmGradeProfile; to: FilmGradeProfile; progress: number } | undefined;
  let walkCamera: Camera | undefined;
  let restoreToneMapping: (() => void) | undefined;
  let detach: (() => void) | undefined;

  function attach(host: Scene) {
    const before = host.onBeforeRender;
    const after = host.onAfterRender;
    // WebGPU keys every render pipeline on the fog node. Keep the walk fog
    // separate from the host's overview fog and update only its uniforms.
    let walkFog: Scene["fog"] = null;
    let previousFog: Scene["fog"] | undefined;
    host.onBeforeRender = function (...args) {
      before.apply(this, args);
      const [renderer, , camera] = args;
      if (!profile || camera !== walkCamera || host.overrideMaterial) return;
      const { toneMapping, toneMappingExposure } = renderer;
      const gradeExposure = profile.toneMappingExposure;
      restoreToneMapping ??= () => {
        renderer.toneMapping = toneMapping;
        if (renderer.toneMappingExposure === gradeExposure) renderer.toneMappingExposure = toneMappingExposure;
      };
      // compileAsync invokes this hook before the draw without an after hook.
      if (previousFog === undefined) previousFog = host.fog;
      applyFogToScene(host, profile, { renderer, reuse: walkFog });
      walkFog = host.fog;
    };
    host.onAfterRender = function (...args) {
      if (previousFog !== undefined) {
        host.fog = previousFog;
        previousFog = undefined;
      }
      after.apply(this, args);
    };
    return () => {
      if (previousFog !== undefined) host.fog = previousFog;
      host.onBeforeRender = before;
      host.onAfterRender = after;
    };
  }

  return {
    ...station,
    approach(position) {
      station.approach?.(position);
      nextMood = moods[zoneAt(position)];
    },
    update(dt, elapsed, camera) {
      // The desktop OutputPass reads exposure after the scene render. Restore
      // it at the next step, before the explorer updates its own zone lighting.
      restoreToneMapping?.();
      restoreToneMapping = undefined;
      station.update?.(dt, elapsed, camera);
      const targetMood = nextMood;
      nextMood = undefined;
      if (!targetMood || !camera) {
        mood = undefined;
        profile = undefined;
        transition = undefined;
        return;
      }
      walkCamera = camera;
      if (targetMood !== mood) {
        const target = stationProfile(targetMood);
        transition = profile ? { from: profile, to: target, progress: 0 } : undefined;
        profile ??= target;
        mood = targetMood;
      }
      if (transition) {
        transition.progress += dt / 0.8;
        profile = blendFilmGradeProfiles(transition.from, transition.to, transition.progress);
        if (transition.progress >= 1) transition = undefined;
      }
      if (!detach) {
        let host: Object3D = station.root;
        while (host.parent) host = host.parent;
        if (host instanceof Scene) detach = attach(host);
      }
    },
    dispose() {
      restoreToneMapping?.();
      detach?.();
      station.dispose();
    },
  };
}
