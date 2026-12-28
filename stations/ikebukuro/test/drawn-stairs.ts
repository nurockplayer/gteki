// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
// What the explorer draws at a surveyed flight, for central_stair_rails.test.ts and exit35_stair.test.ts (#2351, #2364).
import { readFileSync } from "node:fs";
import * as THREE from "three";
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
import anchors from "../scene/dressing_anchors.json" with { type: "json" };

type Triangle = [THREE.Vector3, THREE.Vector3, THREE.Vector3];
/** A graph edge and the surveyed flight it climbs. */
export type Flight = readonly [edgeId: string, stairId: string];
/** Floor checked past the first and the last nosing. */
const LANDING_M = 1.2;

function flightOf([edgeId, stairId]: Flight) {
  const { nosings } = anchors.stair_flights.find((f) => f.id === stairId)!, foot = nosings[0]!, head = nosings.at(-1)!;
  const [ax, ay, bx, by, low] = foot as [number, number, number, number, number], high = head[4]!;
  const width = Math.hypot(bx - ax, by - ay), wx = (bx - ax) / width, wy = (by - ay) / width;
  // Up the flight: the head's offset from the foot, square to the nosings.
  const along = (head[0]! - ax) * -wy + (head[1]! - ay) * wx, side = Math.sign(along), run = Math.abs(along);
  const at = (s: number, w: number): [number, number] => [ax + wx * w - wy * side * s, ay + wy * w + wx * side * s];
  const area = new THREE.Box3().setFromPoints([[-LANDING_M, 0], [-LANDING_M, width], [run + LANDING_M, 0], [run + LANDING_M, width]]
    .flatMap(([s, w]) => { const [x, y] = at(s!, w!); return [new THREE.Vector3(x, low - 0.5, -y), new THREE.Vector3(x, high + 2, -y)]; }));
  return { edgeId, stairId, width, run, low, high, riser: (high - low) / (nosings.length - 1), at, area };
}

function drawnTriangles(roots: readonly THREE.Object3D[], areas: readonly THREE.Box3[]): Triangle[] {
  const out: Triangle[] = [], box = new THREE.Box3(), matrix = new THREE.Matrix4(), inArea = () => areas.some((area) => area.intersectsBox(box));
  for (const root of roots) {
    root.updateMatrixWorld(true);
    root.traverseVisible((o) => {
      const mesh = o as THREE.InstancedMesh;
      if (!mesh.isMesh || mesh.userData.gteki_role === "ambient_crowd") return; // Walking people are not part of the stair.
      const { index, attributes: { position } } = mesh.geometry;
      mesh.geometry.computeBoundingBox();
      for (let n = 0; n < (mesh.isInstancedMesh ? mesh.count : 1); n++) {
        if (mesh.isInstancedMesh) { mesh.getMatrixAt(n, matrix); matrix.premultiply(mesh.matrixWorld); } else matrix.copy(mesh.matrixWorld);
        box.copy(mesh.geometry.boundingBox!).applyMatrix4(matrix);
        if (!inArea()) continue;
        for (let i = 0; i + 2 < (index?.count ?? position!.count); i += 3) {
          const t = [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(position!, index ? index.getX(i + k) : i + k).applyMatrix4(matrix)) as Triangle;
          box.setFromPoints(t);
          if (inArea()) out.push(t);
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

export interface FlightCheck {
  /** Drawn triangles 0.2-1.8 m above the step within 0.4 m of the route line. */
  blocked: string[];
  /** Points of the flight and its landings, across its full width, without a drawn floor or step within 0.05 m of the walking height. */
  holes: string[];
  /** How many points `holes` looked at. */
  points: number;
}

/** Builds the station as the explorer does, with the shipped stairwell recipe, and checks each flight in it. */
export async function checkFlights(tier: "high" | "low", flights: readonly Flight[],
  inspectCut?: (cut: ReturnType<typeof buildLiveScene>["stairwellCut"], root: THREE.Object3D) => void,
): Promise<Record<string, FlightCheck>> {
  const bundle = await loadBundle("stations/ikebukuro");
  const scene = await loadScene("ikebukuro", bundle, tier, false);
  try {
    const { root, walkable, colliders = [], cameraBlockers = [] } = scene;
    const targets = explorerTargets(walkable, colliders, cameraBlockers), walls = (scene.walls ?? []).map(wallToRenderer);
    const hasFloor = floorProbe(new THREE.Raycaster(), targets.ground, true), router = createRouter(bundle);
    const traversable = (edge: (typeof bundle.edges)[number]) => router.isTraversable(edge, DEFAULT_PROFILE);
    const greybox = buildGreybox(bundle, traversable, hasFloor, greyboxSceneProbes(targets.collider, walls), tier);
    const shapes = flights.map(flightOf), areas = shapes.map((s) => s.area);
    // The survey as built, before the explorer cuts or adds anything.
    const survey = drawnTriangles([root], areas);
    const recipe = decodeRecipe(new Uint8Array(Buffer.from(readFileSync(new URL(`../scene/stairwell-cut.${tier}.b64.txt`, import.meta.url), "utf8"), "base64")));
    const live = buildLiveScene({
      root, bundle, traversable, hasFloor, greybox, openings: greybox.openings, originalTargets: targets,
      walkable, colliders, cameraBlockers, walls, tier, recipe, portalInstances: [],
    });
    if (live.stairwellCut.stats.recipe !== "replayed") throw new Error(`the shipped ${tier} recipe is ${live.stairwellCut.stats.recipe}`);
    inspectCut?.(live.stairwellCut, root);
    const shown = drawnTriangles([root, greybox.root, live.connectors.root, ...(live.stairwellCut.finish ? [live.stairwellCut.finish] : [])], areas);

    const box = new THREE.Box3(), out: Record<string, FlightCheck> = {};
    for (const { edgeId, width, run, low, high, riser, at, area } of shapes) {
      const within = (t: Triangle) => box.setFromPoints(t).intersectsBox(area);
      const surveyed = survey.filter(within), drawn = shown.filter(within);
      const line = bundle.edges.find((e) => e.id === edgeId)!.geometry!.map((p) => new THREE.Vector3(p.x, 0, -p.y));
      const segment = new THREE.Line3(), flat = new THREE.Vector3(), near = new THREE.Vector3();
      const inCorridor = (p: THREE.Vector3) => area.containsPoint(p) && line.slice(1).some((to, i) =>
        segment.set(line[i]!, to).closestPointToPoint(flat.set(p.x, 0, p.z), true, near).distanceTo(flat) < 0.4);
      const corridor = new THREE.Box3().setFromPoints(line).expandByVector(new THREE.Vector3(0.4, 0, 0.4));
      corridor.min.y = low - riser + 0.2; corridor.max.y = high + 1.8;
      corridor.intersect(area);
      // The survey's steps and floors under the corridor: all a height above the step needs.
      const steps = surveyed.filter((t) => box.setFromPoints(t).max.y < high + 0.1 && box.max.y - box.min.y < 0.05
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
        const above = a.y - heightBelow(steps, a.x, high + 0.1, a.z);
        return above > 0.2 && above < 1.8;
      };
      const check: FlightCheck = { blocked: drawn.filter(blocks).map((t) => t.map((p) => [p.x, -p.z, p.y].map((v) => v.toFixed(2)).join(", ")).join(" | ")), holes: [], points: 0 };
      for (let s = -LANDING_M; s <= run + LANDING_M; s += 0.1) for (let w = 0.1; w < width - 0.05; w += 0.1) {
        const [x, y] = at(s, w), walking = heightBelow(surveyed, x, high + 0.1, -y);
        // A side wall cuts off a corner of some landings: the survey itself has no floor there.
        if (walking < low - riser - 0.05) continue;
        check.points++;
        if (Math.abs(heightBelow(drawn, x, walking + 0.05, -y) - walking) > 0.05) check.holes.push(`${x.toFixed(2)}, ${y.toFixed(2)}`);
      }
      out[edgeId] = check;
    }
    return out;
  } finally { scene.dispose?.(); }
}
