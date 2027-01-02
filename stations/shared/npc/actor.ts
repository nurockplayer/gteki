// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import * as T from "three";
import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";
import { fetchGlb } from "../../../apps/web/src/explorer/fetchGlb.ts";
import type { Tier } from "./profiles.ts";

export interface NpcModel {
  id: string;
  motion: string;
  full: { file: string };
  mobile: { file: string };
}
export type Dress = (mesh: T.Mesh, fade: { value: number }) => void;

interface OutfitMaterial {
  source: T.Material;
  colour: T.Material;
  normal?: T.Material;
  opening: { value: number };
}

function releasePart(part: OutfitMaterial) {
  part.colour.dispose();
  part.normal?.dispose();
}

function release(asset: GLTF) {
  const textures = new Set<T.Texture>();
  asset.scene.traverse(o => {
    if (!(o instanceof T.Mesh)) return;
    o.geometry.dispose();
    if (o instanceof T.SkinnedMesh) o.skeleton.dispose();
    for (const value of Object.values(o.material)) if (value instanceof T.Texture) textures.add(value);
    o.material.dispose();
  });
  for (const map of textures) {
    map.dispose();
    if (typeof ImageBitmap !== "undefined" && map.image instanceof ImageBitmap) map.image.close();
  }
}

/** A cache belongs to a scene. Models share geometry, textures and clips, never a posed skeleton. */
export class NpcLibrary {
  private readonly files = new Map<string, Promise<GLTF>>();
  private readonly loader = new GLTFLoader();
  // Keep one unused station material per source so the last walker leaving a tier
  // does not evict its shader program. Skeletons are always released on departure.
  private readonly spare = new Map<T.Material, OutfitMaterial>();
  private closed = false;
  private readonly url: (file: string) => string;

  constructor(url: (file: string) => string) { this.url = url; }

  private load(file: string) {
    let source = this.files.get(file);
    if (!source) {
      source = fetchGlb(this.loader, this.url(file));
      this.files.set(file, source);
    }
    return source;
  }

  async actor(model: NpcModel, tier: Tier, bag: string | undefined, dress?: Dress) {
    const [source, motion, prop] = await Promise.all([
      this.load(model[tier].file), this.load(model.motion + ".glb"), bag ? this.load(bag) : undefined,
    ]);
    if (this.closed) return null;
    const root = new T.Group();
    root.name = "npc:" + model.id + ":" + tier;
    const rig = clone(source.scene);
    rig.scale.setScalar(source.parser.json.asset.extras.scale);
    root.add(rig);
    const mixer = new T.AnimationMixer(rig);
    const walk = mixer.clipAction(T.AnimationClip.findByName(motion.animations, "Walk")!).play();
    const idle = mixer.clipAction(T.AnimationClip.findByName(motion.animations, "Idle")!).play();
    const fade = { value: 1 };
    const grip = rig.getObjectByName("mixamorigRightHandMiddle1")!;
    const carried = prop?.scene.clone();
    if (carried) {
      carried.name = "carry";
      carried.rotation.y = -Math.PI / 2;
      root.add(carried);
    }
    const bends = carried ? [
      ["Arm", -.10] as const,
      ...["Index", "Middle", "Ring", "Pinky"].flatMap(finger =>
        [[`Hand${finger}1`, .44], [`Hand${finger}2`, 1.04], [`Hand${finger}3`, .53]] as const),
    ].map(([suffix, angle]) => {
      const joint = rig.getObjectByName("mixamorigRight" + suffix)!;
      return { joint, angle, original: joint.quaternion.clone() };
    }) : [];
    const parent = new T.Quaternion(), direction = new T.Quaternion(), bend = new T.Quaternion();
    const axis = new T.Vector3();
    const skins = new Set<T.Skeleton>();
    const parts: OutfitMaterial[] = [];
    root.traverse(o => {
      if (!(o instanceof T.Mesh)) return;
      o.frustumCulled = false;
      if (o instanceof T.SkinnedMesh) skins.add(o.skeleton);
      if (!dress) return;
      const source = o.material as T.Material;
      let part = this.spare.get(source);
      if (part) {
        this.spare.delete(source);
        o.material = part.colour;
        if (part.normal) o.userData.gteki_gtao_twin = part.normal;
      } else {
        const opening = { value: 1 };
        dress(o, opening);
        part = { source, colour: o.material, normal: o.userData.gteki_gtao_twin, opening };
      }
      parts.push(part);
    });
    // Median horizontal travel of the ankle-to-toe contact point while planted,
    // sampled at 48 phases on each JP-01 walk bank, relative to exported root travel.
    const contactRatio = model.motion === "commute-a" ? .966 : model.motion === "commute-b" ? .981 : 1;
    const feet = ["Left", "Right"].map(side => ({
      ankle: rig.getObjectByName("mixamorig" + side + "Foot")!,
      toe: rig.getObjectByName("mixamorig" + side + "ToeBase")!,
    }));
    return {
      root, tier, fade, feet, stride: motion.parser.json.asset.extras.stride * rig.scale.x * contactRatio,
      /** Phase counts strides, independent of frame rate. Idle time continues through a stop. */
      pose(phase: number, time: number, walking: number) {
        for (const part of parts) part.opening.value = fade.value;
        walk.time = (phase - Math.floor(phase)) * walk.getClip().duration;
        idle.time = time % idle.getClip().duration;
        walk.setEffectiveWeight(walking);
        idle.setEffectiveWeight(1 - walking);
        for (const { joint, original } of bends) joint.quaternion.copy(original);
        mixer.update(0);
        if (carried) {
          // A rigid handle follows the knuckle. Gravity keeps the case upright as the wrist rotates.
          // Open the upper arm slightly to clear the hip, then wrap the fingers round the grip.
          // Express these bends in the walker's frame, regardless of the source bone rolls.
          root.getWorldQuaternion(direction);
          for (const { joint, angle, original } of bends) {
            original.copy(joint.quaternion);
            joint.parent!.getWorldQuaternion(parent).invert();
            axis.set(0, 0, 1).applyQuaternion(direction).applyQuaternion(parent);
            joint.quaternion.premultiply(bend.setFromAxisAngle(axis, angle));
          }
          grip.getWorldPosition(carried.position);
          root.worldToLocal(carried.position);
          carried.position.x += .022;
          carried.position.y -= .018;
          carried.rotation.x = -.09 * walking * Math.sin(phase * Math.PI * 2);
        }
      },
      dispose: () => {
        root.removeFromParent();
        mixer.stopAllAction();
        mixer.uncacheRoot(rig);
        skins.forEach(s => s.dispose());
        for (const part of parts) {
          if (this.closed || this.spare.has(part.source)) releasePart(part);
          else this.spare.set(part.source, part);
        }
      },
    };
  }

  dispose() {
    this.closed = true;
    this.spare.forEach(releasePart);
    this.spare.clear();
    for (const promise of this.files.values()) void promise.then(release, () => { /* caller reports the failed load */ });
    this.files.clear();
  }
}

export type NpcActor = NonNullable<Awaited<ReturnType<NpcLibrary["actor"]>>>;
