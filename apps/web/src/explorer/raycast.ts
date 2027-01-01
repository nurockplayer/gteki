import * as THREE from "three";
import { raycastObject } from "./meshBvh.ts";
import { portalDepthAxis, portalWidthAxis, type Box } from "./greybox.ts";

const clippedPortals = new WeakMap<THREE.Object3D, readonly Box[]>();
export function setClippedPortals(mesh: THREE.Object3D, boxes: readonly Box[]): void { clippedPortals.set(mesh, boxes); }
export function clearClippedPortals(mesh: THREE.Object3D): void { clippedPortals.delete(mesh); }
export function hasClippedPortals(mesh: THREE.Object3D): boolean { return clippedPortals.has(mesh); }
export function portalWallNormal(normal: THREE.Vector3, box: Box): boolean { return Math.abs(normal.dot(box.wallNormal ?? box.along)) >= Math.sqrt(3) / 2; }
export function portalPassable(hit: THREE.Intersection): boolean {
  if (!hit.face) return false;
  const normal = hit.face.normal.clone().applyMatrix3(new THREE.Matrix3().getNormalMatrix(hit.object.matrixWorld)).normalize();
  return clippedPortals.get(hit.object)?.some(box => portalWallNormal(normal, box) && hit.point.y >= box.center.y + 0.05 && hit.point.y <= box.center.y + box.height && Math.abs(hit.point.clone().sub(box.center).dot(portalWidthAxis(box))) <= box.width / 2 && Math.abs(hit.point.clone().sub(box.center).dot(portalDepthAxis(box))) <= box.depth / 2) ?? false;
}

/**
 * The meshes a list of scene objects stands for when ray-tested. A scene's `walkable` / `colliders` are
 * `Object3D[]`, so floors and walls may arrive nested inside a `THREE.Group`. A listed Mesh stands for
 * itself only (a GLB's classified lists name every physical mesh, so a "visual" child under a floor stays
 * visual); a listed non-mesh stands for every Mesh below it. Nothing else counts (sprites, lines, helpers
 * and labels never do; a three.js helper and everything below it is pruned, even though some helpers are
 * meshes, and so is a listed object inside one), and a subtree the scene filed in the other list keeps that classification.
 */
export function castTargets(objects: readonly THREE.Object3D[], filedElsewhere: readonly THREE.Object3D[] = []): THREE.Object3D[] {
  const own = new Set(objects);
  const other = new Set(filedElsewhere.filter((o) => !own.has(o)));
  const out = new Set<THREE.Object3D>();
  const visit = (o: THREE.Object3D) => {
    if (other.has(o) || isHelper(o)) return;
    if ((o as THREE.Mesh).isMesh) out.add(o);
    for (const child of o.children) visit(child);
  };
  for (const o of objects) {
    // A listed mesh may be part of a helper (an ArrowHelper's cone that a GLB role pass picked up).
    if (insideHelper(o)) continue;
    if ((o as THREE.Mesh).isMesh) {
      out.add(o);
      for (const child of o.children) if (child.userData.portalInstanceCopy) out.add(child);
    } else visit(o);
  }
  return [...out];
}

/**
 * three.js helpers, core and addons: their `type` names a Helper (PointLightHelper is a Mesh, ArrowHelper
 * holds one, LightProbeGridHelperWebGL is an InstancedMesh), or they flag themselves (`isViewHelper`).
 */
function isHelper(o: THREE.Object3D): boolean {
  if (o.type.includes("Helper")) return true;
  const flags = o as unknown as Record<string, unknown>;
  return Object.keys(o).some((k) => /^is\w*Helper$/.test(k) && flags[k] === true);
}

function insideHelper(o: THREE.Object3D): boolean {
  for (let x: THREE.Object3D | null = o; x; x = x.parent) if (isHelper(x)) return true;
  return false;
}

/** Hits against precomputed `castTargets` (each target tested on its own, never its descendants). */
/** The explorer's ray-test sets, built once per loaded scene. */
export interface ExplorerTargets {
  /** Ground under the walker (walkable surfaces). */
  ground: THREE.Object3D[];
  /** Walls the walker bumps into. */
  collider: THREE.Object3D[];
  /** Walls and floors: the street probe's sky test. Camera-only blockers never hide the sky. */
  sky: THREE.Object3D[];
  /** What the follow camera stops at: walls, floors and camera-only blockers (which add, never replace). */
  camera: THREE.Object3D[];
  /** The camera-only blocker meshes, so a hit on one may pull the camera closer than its usual minimum. */
  blockers: ReadonlySet<THREE.Object3D>;
}

export function explorerTargets(walkable: readonly THREE.Object3D[], colliders: readonly THREE.Object3D[], cameraBlockers: readonly THREE.Object3D[] = []): ExplorerTargets {
  // A blocker nested in a floor or wall group stays camera-only; one listed explicitly in both lists keeps both.
  const ground = castTargets(walkable, [...colliders, ...cameraBlockers]);
  const collider = castTargets(colliders, [...walkable, ...cameraBlockers]);
  const sky = [...new Set([...collider, ...ground])];
  const blockers = castTargets(cameraBlockers, [...walkable, ...colliders]).filter((o) => !o.userData.gtekiStairWalkSupport);
  // A mesh listed both as a wall and as a camera blocker is tested once.
  const camera = [...new Set([...sky, ...blockers])].filter((o) => !o.userData.gtekiStairWalkSupport && !o.userData.gtekiMovementOnly);
  for (const targets of [ground, collider, sky, camera]) indexStores(targets);
  // Ordinary camera-only surfaces reuse this list but retain the normal boom minimum.
  return { ground, collider, sky, camera, blockers: new Set(blockers.filter((o) => !o.userData.gtekiCameraTargetOnly)) };
}

// Ikebukuro's preview has over 2,000 detached store proxies. A single step casts
// dozens of short rays. Skip whole consecutive runs before testing individual
// meshes or swapping camera materials, then the proxies of a reached run whose own
// bounds the ray misses. Each refreshed target list gets its own index, preserving
// the original order even for coincident surfaces.
type StoreRun = { start: number; end: number; offset: number; box: THREE.Box3; boxes: THREE.Box3[] };
const storeIndex = new WeakMap<readonly THREE.Object3D[], { runs: StoreRun[]; common: THREE.Object3D[] }>();

function indexStores(targets: THREE.Object3D[]): void {
  if (!targets.some(o => o.userData.gtekiStaticStore !== undefined)) return;
  const runs: StoreRun[] = [];
  const common: THREE.Object3D[] = [];
  for (let i = 0; i < targets.length;) {
    const start = i, store = targets[i]!.userData.gtekiStaticStore;
    if (store === undefined) { common.push(targets[i++]!); continue; }
    const box = new THREE.Box3(), boxes: THREE.Box3[] = [];
    while (i < targets.length && targets[i]!.userData.gtekiStaticStore === store) {
      const own = new THREE.Box3().expandByObject(targets[i++]!).expandByScalar(0.001);
      boxes.push(own);
      box.union(own);
    }
    runs.push({ start, end: i, offset: common.length, box, boxes });
  }
  storeIndex.set(targets, { runs, common });
}

function misses({ ray, far }: THREE.Raycaster, box: THREE.Box3): boolean { return box.distanceToPoint(ray.origin) > far || !ray.intersectsBox(box); }

/** Three finds a plain mesh's hits inside its bounds; an overhead callback or another raycast (instances too) may answer from elsewhere. */
function hitsInBounds(o: THREE.Object3D): boolean { return o.raycast === THREE.Mesh.prototype.raycast && o.userData.gtekiOverheadRaycast === undefined; }

function rayCandidates(ray: THREE.Raycaster, targets: readonly THREE.Object3D[]): readonly THREE.Object3D[] {
  const index = storeIndex.get(targets);
  if (!index) return targets;
  // Most rays around JR miss every store. Reuse that list without copying it.
  const { runs, common } = index;
  let kept: THREE.Object3D[] | undefined;
  let next = 0;
  for (const { start, end, offset, box, boxes } of runs) {
    if (misses(ray, box)) continue;
    for (let i = start; i < end; i++) {
      const target = targets[i]!;
      if (misses(ray, boxes[i - start]!) && hitsInBounds(target)) continue;
      kept ??= [];
      for (; next < offset; next++) kept.push(common[next]!);
      kept.push(target);
    }
  }
  if (!kept) return common;
  for (; next < common.length; next++) kept.push(common[next]!);
  return kept;
}

/**
 * `ray.intersectObjects(targets, false)`, with each static mesh's tree (prepareRayTrees, built at load) picking
 * the triangles three tests: the same hits in the same order, without testing every triangle of a merged mesh.
 */
export function castAll(ray: THREE.Raycaster, targets: readonly THREE.Object3D[]): THREE.Intersection[] {
  const hits: THREE.Intersection[] = [];
  for (const object of rayCandidates(ray, targets)) if (object.layers.test(ray.layers)) raycastObject(object, ray, hits);
  return hits.filter(hit => !portalPassable(hit)).sort((a, b) => a.distance - b.distance);
}

/** World bounds without computing or caching anything on the object; null for anything but a plain mesh. */
function plainBounds(o: THREE.Object3D): THREE.Box3 | null {
  const mesh = o as THREE.Mesh, position = mesh.isMesh && !(o as THREE.InstancedMesh).isInstancedMesh ? mesh.geometry?.getAttribute("position") : undefined;
  return position ? (mesh.geometry.boundingBox?.clone() ?? new THREE.Box3().setFromBufferAttribute(position as THREE.BufferAttribute)).applyMatrix4(o.matrixWorld) : null;
}

/**
 * 2 cm (over survey and Float32 rounding, under the 4–5 cm walk QA) to one riser (stairWalk's 0.21 m); straight down; level faces,
 * |world normal y| >= 0.5, either way up: the support is drawn DoubleSide, so a straight-down ray meets its top and its underside.
 */
const TREAD_PICK = { liftM: 0.02, riserM: 0.21, downY: -0.999, levelY: 0.5 } as const;

/**
 * Opt-in (`modelledStairTreadEdges`, applied in liveScene) for one visually modelled stair's own invisible walk support. On a
 * straight-down ray, a level support hit (its top or its underside, each on its own) is dropped when the first station ground hit
 * at or below it on the same ray (same near, far and layers; castAll, so portals count as everywhere) lies TREAD_PICK.liftM to
 * riserM under it: the surveyed tread or landing carries the walker there. Every other hit is three's own, in three's order: any
 * other ray, side faces (|normal y| < 0.5), support over a gap or past the ray's reach, more than a riser above the ground, flush
 * with it or under it. The ground (`ground`, read live so later chunks count, minus every connector mesh, kept to targets whose
 * bounds reach the support's) is queried only after a level support hit. No geometry changes. Returns false, changing nothing,
 * for a support that already has its own raycast.
 */
export function preferAuthoredGround(support: THREE.Mesh, ground: readonly THREE.Object3D[]): boolean {
  const own = THREE.Mesh.prototype.raycast, normal = new THREE.Vector3(), normalMatrix = new THREE.Matrix3();
  if (support.raycast !== own) return false;
  let near: THREE.Object3D[] = [], seen = -1, reach: THREE.Box3 | null = null, busy = false;
  const station = () => {
    if (seen !== ground.length) {
      seen = ground.length;
      const r = (reach ??= plainBounds(support)?.expandByVector(new THREE.Vector3(0.05, TREAD_PICK.riserM + 0.05, 0.05)) ?? null);
      near = ground.filter((o) => o !== support && o.userData.connector !== true && o.userData.gtekiStairWalkSupport !== true && (!r || (plainBounds(o)?.intersectsBox(r) ?? true)));
    }
    return near;
  };
  const level = (h: THREE.Intersection) => !!h.face && Math.abs(normal.copy(h.face.normal).applyNormalMatrix(normalMatrix.getNormalMatrix(support.matrixWorld)).y) >= TREAD_PICK.levelY;
  support.raycast = (raycaster, intersects) => {
    const hits: THREE.Intersection[] = [];
    own.call(support, raycaster, hits);
    if (busy || raycaster.ray.direction.y > TREAD_PICK.downY || !hits.some(level)) { intersects.push(...hits); return; }
    let under: THREE.Intersection[];
    busy = true;
    try { under = castAll(raycaster, station()); } finally { busy = false; }
    for (const h of hits) {
      const g = level(h) ? under.find((s) => s.distance >= h.distance - 1e-6) : undefined, lift = g ? h.point.y - g.point.y : NaN;
      if (!(lift >= TREAD_PICK.liftM && lift <= TREAD_PICK.riserM)) intersects.push(h);
    }
  };
  return true;
}

const TWO_SIDED = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });

/**
 * Ray-test `targets` like castAll, but meshes in `twoSided` (camera blockers) are hit from both sides
 * whatever their material says, so a ceiling stops the camera from below however its normals face, whether
 * it came from a GLB role or a scene module (Godot enables back-face collision to match). Their materials
 * are swapped only for the duration of the test and never changed.
 */
export function castCamera(ray: THREE.Raycaster, targets: readonly THREE.Object3D[], twoSided: ReadonlySet<THREE.Object3D>): THREE.Intersection[] {
  if (twoSided.size === 0) return castAll(ray, targets);
  targets = rayCandidates(ray, targets);
  const saved = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
  for (const object of targets) {
    if (!twoSided.has(object)) continue;
    const mesh = object as THREE.Mesh;
    saved.set(mesh, mesh.material);
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(() => TWO_SIDED) : TWO_SIDED;
  }
  try {
    return castAll(ray, targets);
  } finally {
    for (const [mesh, material] of saved) mesh.material = material;
  }
}

/**
 * Keep a smoothed camera position on the pivot's side of every camera-only blocker: if the segment from
 * the pivot to `position` crosses one, `position` is pulled in to `clearance` in front of it (to the pivot
 * at most). Interpolation toward a clamped target can otherwise sweep the camera through a ceiling while
 * the walker turns. Mutates and returns `position`.
 */
export function keepBelowBlockers(pivot: THREE.Vector3, position: THREE.Vector3, blockers: readonly THREE.Object3D[], clearance: number, ray = new THREE.Raycaster()): THREE.Vector3 {
  if (blockers.length === 0) return position;
  const offset = position.clone().sub(pivot);
  const length = offset.length();
  if (length < 1e-9) return position;
  ray.set(pivot, offset.divideScalar(length));
  ray.near = 0;
  ray.far = length + clearance;
  const hit = castCamera(ray, blockers, new Set(blockers))[0];
  if (hit) position.copy(pivot).addScaledVector(offset, Math.min(length, Math.max(0, hit.distance - clearance)));
  return position;
}

/**
 * The see-through (sign) meshes the camera cut may fade: never one that is walkable, a collider, a camera
 * blocker or any camera target. A mesh that is both a sign and a camera blocker stops the camera and stays solid.
 */
export function cuttableSigns(signs: readonly THREE.Object3D[], solids: readonly (readonly THREE.Object3D[])[]): THREE.Object3D[] {
  const solid = new Set(solids.flat());
  return signs.filter((o) => !solid.has(o));
}
