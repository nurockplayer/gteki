import { expect, it } from "vitest";
import * as THREE from "three";
import { WALKER_BODY } from "@gteki/scene-api";
import { resolveWalls, wallToRenderer } from "../../../apps/web/src/explorer/walker.ts";
import { loadShinjukuBundle } from "../data/bundle.ts";
import plan from "../data/plan.json" with { type: "json" };
import { assembleScene } from "../gteki/scene.ts";
import { prepareLayout } from "../scene/build-cache.ts";
import type { Plan } from "../scene/layout.ts";
import { withCanvasStub } from "./helpers/scene-digest.ts";

function middleGuardSpans(geometry: THREE.BufferGeometry): number[] {
  const index = geometry.index!;
  const positions = geometry.getAttribute("position");
  const corner = new THREE.Vector3(-47.623, -23.59, -164.591);
  const returnNormal = new THREE.Vector3(0.04515, 0, 0.12795).normalize();
  // The adjoining pane shares the corner and turns only slightly from the return.
  const minNormalAlignment = Math.cos(0.002);
  const normal = new THREE.Vector3();
  const spans: number[] = [];
  for (let i = 0; i < index.count; i += 3) {
    const vertices = [0, 1, 2].map(offset =>
      new THREE.Vector3().fromBufferAttribute(positions, index.getX(i + offset)));
    THREE.Triangle.getNormal(vertices[0]!, vertices[1]!, vertices[2]!, normal);
    if (Math.abs(normal.dot(returnNormal)) < minNormalAlignment) continue;
    for (let a = 0; a < vertices.length; a++) {
      const start = vertices[a]!;
      if (start.distanceTo(corner) > 0.001) continue;
      for (let b = 0; b < vertices.length; b++) {
        if (a === b) continue;
        const end = vertices[b]!;
        if (start.y === end.y) spans.push(start.distanceTo(end));
      }
    }
  }
  return spans;
}

it("keeps the 453ea111 approach clear of the detached sleeve and overlapping skirt faces", async () => {
  const { bundle } = loadShinjukuBundle();
  const scene = await withCanvasStub(() => assembleScene({ THREE, bundle, quality: "low" } as never));
  try {
    scene.root.updateMatrixWorld(true);
    const walls: THREE.Mesh[] = [];
    const finishes: THREE.Mesh[] = [];
    scene.root.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      const name = (object.material as THREE.Material).name;
      if (name === "mat.wall") walls.push(object);
      if (name === "mat.glass" || name === "mat.steel") finishes.push(object);
    });
    const downhill = new THREE.Vector3(-28.4, 0, 10.24).normalize();
    const sliver = new THREE.Vector3(-48.6555, -21.9, -164.0325);
    const towardHall = new THREE.Raycaster(sliver.clone().addScaledVector(downhill, -0.3), downhill, 0, 0.6);
    expect.soft(towardHall.intersectObjects(walls, false), "detached B3 sleeve in the 453ea111 sightline").toHaveLength(0);

    const camera = new THREE.Vector3(-44.652456, -20.983165, -166.610787);
    for (const x of [-48.639, -48.6555, -48.672]) {
      // On the header that remains above the 2.85 m opening (#1976).
      const point = new THREE.Vector3(x, -20.75, -164.0325);
      const throughSlot = new THREE.Raycaster(camera, point.sub(camera).normalize(), 0, 6);
      expect.soft(throughSlot.intersectObjects(walls, false)[0]?.distance,
        `continuous B3 cladding at x=${x}`).toBeCloseTo(4.76, 1);
    }

    // Across the inside of the guard, just uphill from the B3 comb, at skirt height.
    const outward = new THREE.Vector3(downhill.z, 0, -downhill.x).negate();
    const skirtLevel = new THREE.Vector3(-48.21, -23.74, -165.23)
      .addScaledVector(downhill, -1.6).add(new THREE.Vector3(0, 0.94, 0));
    const acrossSkirt = new THREE.Raycaster(skirtLevel, outward, 0.68, 0.73);
    const hits = acrossSkirt.intersectObjects(finishes, false);
    expect(hits.map(hit => (hit.object as THREE.Mesh<THREE.BufferGeometry, THREE.Material>).material.name),
      "only the skirt occupies the lower guard band").toEqual(["mat.steel"]);
  } finally {
    scene.dispose();
  }
}, 60_000);

it("keeps the B3 guard collision, signs and posts with the fitted panels", async () => {
  const { bundle } = loadShinjukuBundle();
  const scene = await withCanvasStub(() => assembleScene({ THREE, bundle, quality: "low" } as never));
  try {
    scene.root.updateMatrixWorld(true);
    const uphill = new THREE.Vector3(28.4, 0, -10.24).normalize();
    const across = new THREE.Vector3(uphill.z, 0, -uphill.x);
    const approach = new THREE.Vector3(-48.21, -23.74, -165.23)
      .addScaledVector(uphill, 0.3).addScaledVector(across, 0.25);
    const walls = scene.walls!.map(wallToRenderer);
    const resolved = resolveWalls(approach.x, approach.z, WALKER_BODY.radiusM, approach.y, WALKER_BODY.bodyTopM, walls);
    expect.soft(Math.hypot(resolved.x - approach.x, resolved.z - approach.z), "open approach beside the divider").toBeLessThan(0.005);
    const boundary = new THREE.Vector3(-44.832, -23.740, -166.843);
    const stopped = resolveWalls(boundary.x, boundary.z, WALKER_BODY.radiusM, boundary.y, WALKER_BODY.bodyTopM, walls);
    expect.soft(Math.hypot(stopped.x - boundary.x, stopped.z - boundary.z), "B3 access boundary blocks the walker").toBeGreaterThan(0.15);

    const panels = scene.root.getObjectByName("static-glass-finishes")!;
    const signs = scene.root.getObjectByName("Restricted area") as THREE.Mesh;
    const positions = signs.geometry.getAttribute("position");
    const normals = signs.geometry.getAttribute("normal");
    const gaps: Array<number | null> = [];
    for (let i = 0; i < positions.count; i += 8) {
      const center = new THREE.Vector3().fromBufferAttribute(positions, i)
        .lerp(new THREE.Vector3().fromBufferAttribute(positions, i + 3), 0.5);
      if (Math.abs(center.y + 22.92) > 0.05 || center.x < -49.2 || center.x > -42.2 || center.z < -167 || center.z > -163) continue;
      const towardGuard = new THREE.Vector3().fromBufferAttribute(normals, i).negate();
      const [hit] = new THREE.Raycaster(center, towardGuard, 0, 0.06).intersectObject(panels);
      gaps.push(hit?.distance ?? null);
    }
    expect.soft(gaps, "all five restricted signs at the bank sit on their panels").toHaveLength(5);
    expect.soft(gaps.filter(gap => gap === null || Math.abs(gap - 0.035) > 0.005), "detached sign gaps").toEqual([]);

    const steel = scene.root.getObjectByName("static-steel-finishes")!;
    for (const [x, north] of [[-47.623, 164.591], [-47.035, 163.075]] as const) {
      const acrossPost = new THREE.Raycaster(new THREE.Vector3(x - 0.04, -23.19, -north), new THREE.Vector3(1, 0, 0), 0, 0.08);
      expect.soft(acrossPost.intersectObject(steel).length, `guard post near ${x}, ${north}`).toBeGreaterThan(0);
    }
  } finally {
    scene.dispose();
  }
}, 60_000);

it("keeps the middle B3 guard return at its modeled width", async () => {
  const { bundle } = loadShinjukuBundle();
  const scene = await withCanvasStub(() => assembleScene({ THREE, bundle, quality: "high" } as never));
  try {
    const panels = scene.root.getObjectByName("static-glass-finishes") as THREE.Mesh;
    const spans = middleGuardSpans(panels.geometry);
    expect(spans.some(span => span > 0.10 && span < 0.15), "middle guard return retains its 13 cm span").toBe(true);
  } finally {
    scene.dispose();
  }
}, 60_000);

it("measures the middle B3 guard return width independently of triangle index order", async () => {
  const { bundle } = loadShinjukuBundle();
  const scene = await withCanvasStub(() => assembleScene({ THREE, bundle, quality: "high" } as never));
  try {
    const panels = scene.root.getObjectByName("static-glass-finishes") as THREE.Mesh;
    const geometry = panels.geometry.clone();
    const index = geometry.index!;
    const rotated = index.array.slice();
    for (let i = 0; i < index.count; i += 3) {
      const first = rotated[i]!;
      rotated[i] = rotated[i + 1]!;
      rotated[i + 1] = rotated[i + 2]!;
      rotated[i + 2] = first;
    }
    geometry.setIndex(new THREE.BufferAttribute(rotated, 1));
    const spans = middleGuardSpans(geometry);
    expect(spans.some(span => span > 0.10 && span < 0.15), "cyclically rotated triangles retain the 13 cm span").toBe(true);
    geometry.dispose();
  } finally {
    scene.dispose();
  }
}, 60_000);

it("excludes the adjoining panel when its last section is wider than the middle B3 guard return", () => {
  const corner = new THREE.Vector3(-47.623, -23.59, -164.591);
  // The two faces meet at a shallow angle, as in the B3 glass mesh.
  const returnEnd = corner.clone().add(new THREE.Vector3(0.12795, 0, -0.04515).setLength(0.08));
  const adjoiningEnd = corner.clone().add(new THREE.Vector3(0.35250, 0, -0.12711).setLength(0.13));
  const top = new THREE.Vector3(0, 0.96, 0);
  const geometry = new THREE.BufferGeometry().setFromPoints([
    corner, returnEnd, returnEnd.clone().add(top), corner.clone().add(top),
    adjoiningEnd, adjoiningEnd.clone().add(top),
  ]);
  geometry.setIndex([0, 1, 2, 0, 2, 3, 4, 0, 3, 4, 3, 5]);
  expect(middleGuardSpans(geometry)).toEqual([expect.closeTo(0.08, 4)]);
  geometry.dispose();
});

it("keeps the B3 guard frames outside the three escalator balustrades", async () => {
  const { bundle } = loadShinjukuBundle();
  const scene = await withCanvasStub(() => assembleScene({ THREE, bundle, quality: "low" } as never));
  try {
    scene.root.updateMatrixWorld(true);
    const fences: THREE.Mesh[] = [];
    scene.root.traverse(object => {
      if (object instanceof THREE.Mesh && object.name === "static-glass-finishes") fences.push(object);
    });
    const feet = [
      { x: -48.21, y: 165.23, dx: 28.4, dy: 10.24 },
      { x: -47.62, y: 163.74, dx: 28.33, dy: 10.28 },
      { x: -47, y: 162.21, dx: 28.19, dy: 10.45 },
    ];
    for (const { x, y, dx, dy } of feet) {
      const uphill = new THREE.Vector3(dx, 0, -dy).normalize();
      const across = new THREE.Vector3(-uphill.z, 0, uphill.x).negate();
      const foot = new THREE.Vector3(x, -23.74, -y);
      const atBalustrade = foot.clone().addScaledVector(across, 0.705);
      atBalustrade.y += 0.65;
      const intoBalustrade = new THREE.Raycaster(atBalustrade, uphill, 0, 0.4);
      const outOfBalustrade = new THREE.Raycaster(atBalustrade.clone().addScaledVector(uphill, 0.4), uphill.clone().negate(), 0, 0.4);
      const hits = [...intoBalustrade.intersectObjects(fences), ...outOfBalustrade.intersectObjects(fences)];
      expect.soft(hits.map(hit => hit.point.toArray()), `guard frame crossing the balustrade at ${x}, ${y}`).toEqual([]);
    }

    // Intersect complete guard spans with the retained skirt planes, then
    // check the local height at each crossing on the incline.
    const { layout } = prepareLayout(bundle, plan as unknown as Plan);
    const guards = scene.walls!.filter(w => w.source === "fence" && Math.abs(w.zMin + 23.79) < 0.06);
    const crossings: Array<{ x: number; z: number }> = [];
    for (const run of layout.runs.filter(r => r.mode === "escalator" &&
      feet.some(foot => Math.hypot(foot.x - r.a.x, foot.y - r.a.y) < 0.03 ||
        Math.hypot(foot.x - r.b.x, foot.y - r.b.y) < 0.03))) {
      const axis = new THREE.Vector2(run.b.x - run.a.x, run.b.y - run.a.y);
      for (const skirt of layout.runWalls.filter(w => w.runEdgeId === run.edgeId)) {
        const along = new THREE.Vector2(skirt.b.x - skirt.a.x, skirt.b.y - skirt.a.y);
        for (const guard of guards) {
          const span = new THREE.Vector2(guard.b.x - guard.a.x, guard.b.y - guard.a.y);
          const start = new THREE.Vector2(guard.a.x - skirt.a.x, guard.a.y - skirt.a.y);
          const denominator = along.cross(span);
          if (Math.abs(denominator) < 1e-8) continue;
          const skirtT = start.cross(span) / denominator;
          const guardT = start.cross(along) / denominator;
          if (skirtT < 0 || skirtT > 1 || guardT < 0 || guardT > 1) continue;
          const x = skirt.a.x + along.x * skirtT;
          const north = skirt.a.y + along.y * skirtT;
          const rise = new THREE.Vector2(x - run.a.x, north - run.a.y).dot(axis) / axis.lengthSq();
          const step = THREE.MathUtils.lerp(run.a.z, run.b.z, rise);
          if (step + 0.22 > guard.zMin + 0.05 && step - 0.12 < guard.zMax) crossings.push({ x, z: -north });
        }
      }
    }
    expect(crossings, "B3 guard spans crossing the steel skirts at overlapping heights").toEqual([]);
  } finally {
    scene.dispose();
  }
}, 60_000);
