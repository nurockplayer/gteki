// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import * as T from "three";
import type { StationScene } from "../../../packages/scene-api/src/index.ts";
import catalog from "../../../assets/library/npc/catalog.json";
import settings from "../../../assets/library/npc/crowd.json";
import { NpcLibrary, type Dress, type NpcActor } from "./actor.ts";
import { assign, checkSettings, chooseTier, type Area, type Band, type Commuter, type Tier } from "./profiles.ts";

const models = new Map(catalog.people.map(p => [p.id, p]));
const bags = new Map(catalog.accessories.map(p => [p.id, p.file]));
const config = checkSettings(settings, [...models.keys()], [...bags.keys()]);

export interface NpcStation {
  station: string;
  gates: ReadonlySet<string>;
}
interface Candidate {
  index: number;
  area: Area;
  distance: number;
  inView: boolean;
  position: T.Vector3;
  heading: number;
  metres: number;
  pace: number;
  fade: number;
}
interface Slot {
  person: Commuter;
  actor?: NpcActor;
  requested?: Tier;
  pending?: NpcActor;
  failed?: boolean;
}

/** Use the station's probe and sightline dither, not the procedural face/garment shaders. */
function commuterShade(surface: T.MeshPhysicalMaterial, twin?: T.MeshNormalMaterial): Dress {
  return (mesh, fade) => {
    const original = mesh.material as T.MeshStandardMaterial;
    const mat = surface.clone();
    mat.vertexColors = !!mesh.geometry.getAttribute("color");
    mat.map = original.map;
    mat.normalMap = original.normalMap;
    mat.normalScale.copy(original.normalScale);
    mat.alphaTest = original.alphaTest;
    mat.side = original.side;
    mat.roughness = original.roughness;
    function patch(m: T.Material, base: T.Material) {
      m.onBeforeCompile = (shader, renderer) => {
        base.onBeforeCompile(shader, renderer);
        shader.vertexShader = shader.vertexShader.replace("attribute float openingFade;", "uniform float openingFade;");
        shader.uniforms.openingFade = fade;
      };
      m.customProgramCacheKey = () => "npc-" + base.customProgramCacheKey();
    }
    patch(mat, surface);
    mesh.material = mat;
    if (twin) {
      const normal = twin.clone();
      normal.side = mat.side;
      patch(normal, twin);
      mesh.userData.gteki_gtao_twin = normal;
    }
  };
}

// The POI placer needs the drawn torso and head even when their instanced proxy is hidden.
// Sample the four extremes of each horizontal band once, then skin only those points on demand.
const silhouettes = new WeakMap<T.BufferGeometry, number[]>();
function silhouette(mesh: T.SkinnedMesh) {
  const geometry = mesh.geometry;
  let indices = silhouettes.get(geometry);
  if (!indices) {
    const position = geometry.getAttribute("position");
    const joints = geometry.getAttribute("skinIndex");
    const rows = new Map<number, number[]>();
    for (let i = 0; i < position.count; i++) {
      const bone = mesh.skeleton.bones[joints.getX(i)]!;
      if (!/Head|Eye|Neck|Spine|Shoulder/.test(bone.name)) continue;
      const band = Math.floor(position.getY(i) * 12);
      const row = rows.get(band);
      if (!row) { rows.set(band, [i, i, i, i]); continue; }
      if (position.getX(i) < position.getX(row[0]!)) row[0] = i;
      if (position.getX(i) > position.getX(row[1]!)) row[1] = i;
      if (position.getZ(i) < position.getZ(row[2]!)) row[2] = i;
      if (position.getZ(i) > position.getZ(row[3]!)) row[3] = i;
    }
    indices = [...new Set(Array.from(rows.values()).flat())];
    silhouettes.set(geometry, indices);
  }
  return indices;
}

/** Bounded visual layer over the existing simulation. No new paths, collisions, clock or RNG. */
export function createNpcCast(site: NpcStation, band: Band, phone: boolean, surface: T.MeshPhysicalMaterial,
                              twin?: T.MeshNormalMaterial) {
  const lod = phone ? config.lod.phone : config.lod.desktop;
  const group = new T.Group();
  group.name = "npc-commuters";
  group.userData.gteki_role = "ambient_crowd";
  // The composer retains this array even when it registers the station before the first load.
  const depthTwins: { root: T.Group; mesh: T.Mesh; twin: T.Material; original: T.Material }[] = [];
  if (twin) group.userData.gteki_gtao_depth_twins = depthTwins;

  function attach({ root }: NpcActor) {
    if (twin) root.traverse(mesh => {
      if (!(mesh instanceof T.Mesh) || !mesh.userData.gteki_gtao_twin) return;
      depthTwins.push({ root, mesh, twin: mesh.userData.gteki_gtao_twin, original: mesh.material });
      // A later composer rebuild must not also snapshot this mesh as a permanent twin.
      delete mesh.userData.gteki_gtao_twin;
    });
    group.add(root);
  }

  function retire(actor: NpcActor | undefined) {
    if (!actor) return;
    for (let i = depthTwins.length - 1; i >= 0; i--) {
      if (depthTwins[i]!.root === actor.root) depthTwins.splice(i, 1);
    }
    actor.dispose();
  }

  const library = new NpcLibrary(file =>
    import.meta.env.BASE_URL + catalog.assetBase + file + (import.meta.env.PROD ? ".gz" : ""));
  const dress = commuterShade(surface, twin);
  const active = new Map<number, Slot>();
  const records: Candidate[] = [];
  const nearby: Candidate[] = [];
  const wanted = new Set<number>();
  const vertices: T.Vector3[] = [];

  function select(c: Candidate) {
    // Reuse the look whose closest copy is furthest away when an outfit class is exhausted.
    const distance = new Map<string, number>();
    for (const [index, { person }] of active) {
      const d = c.position.distanceToSquared(records[index]!.position);
      distance.set(person.id, Math.min(distance.get(person.id) ?? Infinity, d));
    }
    const present = new Set([...distance.keys()].sort((a, b) => distance.get(b)! - distance.get(a)!));
    return assign(config, site.station, c.area, band, c.index, present);
  }

  function request(slot: Slot, index: number, tier: Tier) {
    slot.requested = tier;
    slot.failed = false;
    slot.pending?.dispose();
    slot.pending = undefined;
    if (slot.actor?.tier === tier) return;
    const { id, accessory } = slot.person;
    void library.actor(models.get(id)!, tier, bags.get(accessory), dress).then(actor => {
      if (!actor) return;
      if (active.get(index) !== slot || slot.requested !== tier) { actor.dispose(); return; }
      slot.pending?.dispose();
      slot.pending = actor;
    }).catch(error => {
      if (slot.requested === tier) slot.failed = true;
      console.warn("[gteki] NPC asset unavailable", id, tier, error);
    });
  }

  return {
    group,
    consider(index: number, path: { id: string; from: string; to: string }, distanceSq: number, position: T.Vector3,
             heading: number, metres: number, pace: number, fade: number, inView = true) {
      // The frustum comes from the previous render. Keep the immediate surround ready
      // through a turn, using only rig slots left over after all visible walkers.
      if (distanceSq > (lod.mobile + .7) ** 2 || (!inView && distanceSq > 36)) return;
      const distance = Math.sqrt(distanceSq);
      if (!chooseTier(lod, distance, active.get(index)?.actor?.tier)) return;
      const area = path.id.startsWith("street:") ? "street"
        : site.gates.has(path.from) || site.gates.has(path.to) ? "gate" : "concourse";
      const c = records[index] ??= { index, position: new T.Vector3(), area, distance, heading, metres, pace, fade, inView };
      c.position.copy(position);
      c.inView = inView;
      c.area = area; c.distance = distance; c.heading = heading; c.metres = metres; c.pace = pace; c.fade = fade;
      nearby.push(c);
    },
    finish(time: number, hideProxy: (index: number, actor: NpcActor) => void, hideWaiting: (index: number) => void) {
      nearby.sort((a, b) => +b.inView - +a.inView || a.distance - b.distance || a.index - b.index);
      // Inside the full-detail radius even a single frame of the proxy changes the person's identity.
      for (let i = lod.limit; i < nearby.length; i++) {
        const c = nearby[i]!;
        if (c.distance <= config.lod.desktop.full) hideWaiting(c.index);
      }
      nearby.length = Math.min(nearby.length, lod.limit);
      wanted.clear();
      for (const c of nearby) wanted.add(c.index);
      for (const [i, slot] of active) if (!wanted.has(i)) {
        retire(slot.actor);
        slot.pending?.dispose();
        active.delete(i);
      }
      for (const c of nearby) {
        let slot = active.get(c.index);
        // Freeze appearance through a gate crossing and LOD changes, until the walker leaves view.
        if (!slot) {
          slot = { person: select(c) };
          active.set(c.index, slot);
        }
        const tier = chooseTier(lod, c.distance, slot.actor?.tier)!;
        if (tier !== slot.requested) request(slot, c.index, tier);
        // Swap on the frame that poses the replacement. Never leave a gap while loading.
        if (slot.pending) {
          retire(slot.actor);
          slot.actor = slot.pending;
          slot.pending = undefined;
          attach(slot.actor);
        }
        const a = slot.actor;
        if (!a) {
          if (!slot.failed && c.distance <= config.lod.desktop.full) hideWaiting(c.index);
          continue;
        }
        a.root.position.copy(c.position);
        a.root.rotation.y = c.heading;
        a.root.visible = true;
        a.fade.value = c.fade;
        a.pose(c.metres / a.stride, time + c.index * .79, c.pace);
        hideProxy(c.index, a);
      }
      nearby.length = 0;
    },
    visitUpperBody(visit: Parameters<NonNullable<StationScene["forEachCommuterUpperBody"]>>[0]) {
      for (const [index, { actor }] of active) {
        if (!actor || !actor.fade.value) continue;
        actor.root.updateMatrixWorld(true);
        actor.root.traverseVisible(mesh => {
          if (!(mesh instanceof T.SkinnedMesh)) return;
          const points = silhouette(mesh);
          if (!points.length) return;
          vertices.length = points.length;
          points.forEach((v, i) => mesh.getVertexPosition(v, vertices[i] ??= new T.Vector3()));
          visit(vertices, mesh.matrixWorld, index);
        });
      }
    },
    dispose() {
      for (const slot of active.values()) {
        retire(slot.actor);
        slot.pending?.dispose();
      }
      active.clear();
      group.removeFromParent();
      library.dispose();
    },
  };
}
