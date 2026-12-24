// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
// The surveyed flight to the Central gates (stair025, edge n_top__n_low) as the explorer shows it (#2351).
import { readFileSync } from "node:fs";
import * as THREE from "three";
import { expect, it } from "vitest";
import { createRouter, DEFAULT_PROFILE } from "../../../packages/navigation/src/index.ts";
import { buildGreybox } from "../../../apps/web/src/explorer/greybox.ts";
import { greyboxSceneProbes } from "../../../apps/web/src/explorer/greyboxScene.ts";
import { buildLiveScene } from "../../../apps/web/src/explorer/liveScene.ts";
import { decodeRecipe } from "../../../apps/web/src/explorer/cutRecipe.ts";
import { floorProbe } from "../../../apps/web/src/explorer/routeGaps.ts";
import { explorerTargets } from "../../../apps/web/src/explorer/raycast.ts";
import { wallToRenderer } from "../../../apps/web/src/explorer/walker.ts";
import { loadBundle } from "../../../packages/godot/src/load-bundle.ts";
import { loadScene } from "../../../packages/godot/src/route-clip-audit.ts";

type Triangle = [THREE.Vector3, THREE.Vector3, THREE.Vector3];
/** The flight and the floors at its foot and head, in renderer axes. */
const AREA = new THREE.Box3(new THREE.Vector3(52, 27, -133), new THREE.Vector3(59, 31, -125));

function drawnTriangles(roots: readonly THREE.Object3D[]): Triangle[] {
  const out: Triangle[] = [], box = new THREE.Box3(), matrix = new THREE.Matrix4();
  for (const root of roots) {
    root.updateMatrixWorld(true);
    root.traverseVisible((o) => {
      const mesh = o as THREE.InstancedMesh;
      if (!mesh.isMesh) return;
      const { index, attributes: { position } } = mesh.geometry;
      mesh.geometry.computeBoundingBox();
      for (let n = 0; n < (mesh.isInstancedMesh ? mesh.count : 1); n++) {
        if (mesh.isInstancedMesh) { mesh.getMatrixAt(n, matrix); matrix.premultiply(mesh.matrixWorld); } else matrix.copy(mesh.matrixWorld);
        if (!box.copy(mesh.geometry.boundingBox!).applyMatrix4(matrix).intersectsBox(AREA)) continue;
        for (let i = 0; i + 2 < (index?.count ?? position!.count); i += 3) {
          const t = [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(position!, index ? index.getX(i + k) : i + k).applyMatrix4(matrix)) as Triangle;
          if (box.setFromPoints(t).intersectsBox(AREA)) out.push(t);
        }
      }
    });
  }
  return out;
}

/** The highest drawn surface under `y` at a plan point. */
function heightBelow(triangles: readonly Triangle[], x: number, y: number, z: number): number {
  let top = -Infinity;
  for (const [a, b, c] of triangles) {
    const d = (b.x - a.x) * (c.z - a.z) - (c.x - a.x) * (b.z - a.z);
    if (Math.abs(d) < 1e-9) continue;
    const u = ((x - a.x) * (c.z - a.z) - (c.x - a.x) * (z - a.z)) / d, v = ((b.x - a.x) * (z - a.z) - (x - a.x) * (b.z - a.z)) / d;
    if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
    const h = a.y + u * (b.y - a.y) + v * (c.y - a.y);
    if (h <= y) top = Math.max(top, h);
  }
  return top;
}

it.each(["high", "low"] as const)("keeps the flight to the Central gates clear of rails and its floors whole (%s)", async (tier) => {
  const bundle = await loadBundle("stations/ikebukuro");
  const scene = await loadScene("ikebukuro", bundle, tier, false);
  try {
    const { root, walkable, colliders = [], cameraBlockers = [] } = scene;
    const targets = explorerTargets(walkable, colliders, cameraBlockers), walls = (scene.walls ?? []).map(wallToRenderer);
    const hasFloor = floorProbe(new THREE.Raycaster(), targets.ground, true), router = createRouter(bundle);
    const traversable = (edge: (typeof bundle.edges)[number]) => router.isTraversable(edge, DEFAULT_PROFILE);
    const greybox = buildGreybox(bundle, traversable, hasFloor, greyboxSceneProbes(targets.collider, walls), tier);
    // The survey as built, before the explorer cuts or adds anything.
    const surveyed = drawnTriangles([root]);
    const recipe = decodeRecipe(new Uint8Array(Buffer.from(readFileSync(new URL(`./stairwell-cut.${tier}.b64.txt`, import.meta.url), "utf8"), "base64")));
    const live = buildLiveScene({
      root, bundle, traversable, hasFloor, greybox, openings: greybox.openings, originalTargets: targets,
      walkable, colliders, cameraBlockers, walls, tier, recipe, portalInstances: [],
    });
    expect(live.stairwellCut.stats.recipe).toBe("replayed");
    const drawn = drawnTriangles([root, greybox.root, live.connectors.root, ...(live.stairwellCut.finish ? [live.stairwellCut.finish] : [])]);

    // 1. Nothing drawn 0.2-1.8 m above the step within 0.4 m of the route line.
    const line = bundle.edges.find((e) => e.id === "n_top__n_low")!.geometry!.map((p) => new THREE.Vector3(p.x, 0, -p.y));
    const segment = new THREE.Line3(), flat = new THREE.Vector3(), near = new THREE.Vector3();
    const inCorridor = (p: THREE.Vector3) => line.slice(1).some((to, i) =>
      segment.set(line[i]!, to).closestPointToPoint(flat.set(p.x, 0, p.z), true, near).distanceTo(flat) < 0.4);
    const corridor = new THREE.Box3().setFromPoints(line).expandByVector(new THREE.Vector3(0.4, 0, 0.4)), box = new THREE.Box3();
    corridor.min.y = 27.58 + 0.2; corridor.max.y = 28.66 + 1.8;
    // The survey's steps and floors under the corridor: all a height above the step needs.
    const steps = surveyed.filter((t) => box.setFromPoints(t).max.y < 28.75 && box.max.y - box.min.y < 0.05
      && box.max.x > corridor.min.x && box.min.x < corridor.max.x && box.max.z > corridor.min.z && box.min.z < corridor.max.z);
    // Halve each triangle's longest side down to 5 cm, dropping the halves that miss the corridor.
    const blocks = ([a, b, c]: Triangle): boolean => {
      if (!box.setFromPoints([a, b, c]).intersectsBox(corridor)) return false;
      const ab = a.distanceTo(b), bc = b.distanceTo(c), ca = c.distanceTo(a), longest = Math.max(ab, bc, ca);
      if (longest > 0.05) {
        const [p, q, r] = longest === ab ? [a, b, c] : longest === bc ? [b, c, a] : [c, a, b], middle = p.clone().lerp(q, 0.5);
        return blocks([p, middle, r]) || blocks([middle, q, r]);
      }
      if (!inCorridor(a)) return false;
      const above = a.y - heightBelow(steps, a.x, 28.75, a.z);
      return above > 0.2 && above < 1.8;
    };
    const blocked = drawn.filter(blocks).map((t) => t.map((p) => [p.x, -p.z, p.y].map((v) => v.toFixed(2)).join(", ")).join(" | "));
    expect.soft(blocked).toEqual([]);

    // 2. The floor at the head of the flight, 2.4 m wide along the route, and at its foot.
    const holes: string[] = [];
    for (const [ax, ay, bx, by, z] of [[57.5, 128, 55.75, 129.17, 28.66], [54, 130.5, 52.5, 130.5, 27.58]] as const) {
      const length = Math.hypot(bx - ax, by - ay), dx = (bx - ax) / length, dy = (by - ay) / length;
      for (let s = 0; s <= length; s += 0.1) for (let w = -1.2; w <= 1.2; w += 0.1) {
        const x = ax + dx * s - dy * w, y = ay + dy * s + dx * w;
        const floor = heightBelow(surveyed, x, 28.75, -y);
        // Steps cross both ends of these strips at a slant. The walking height is the survey's own surface.
        if (floor < z - 0.05) continue;
        if (Math.abs(heightBelow(drawn, x, floor + 0.05, -y) - floor) > 0.05) holes.push(`${x.toFixed(2)}, ${y.toFixed(2)}`);
      }
    }
    expect(holes).toEqual([]);
  } finally { scene.dispose?.(); }
  // About 10 s of CPU per tier, but a shared host under load gave one tier 246 s of wall time.
}, 600_000);
