import { expect, it } from "vitest";
import * as THREE from "three";
import { WALKER_BODY } from "@gteki/scene-api";
import { resolveWalls, wallToRenderer } from "../../../apps/web/src/explorer/walker.ts";
import { loadShinjukuBundle } from "../data/bundle.ts";
import { assembleScene } from "../gteki/scene.ts";
import { withCanvasStub } from "./helpers/scene-digest.ts";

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
      const point = new THREE.Vector3(x, -21.035, -164.0325);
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
    const index = panels.geometry.index!;
    const positions = panels.geometry.getAttribute("position");
    const corner = new THREE.Vector3(-47.623, -23.59, -164.591);
    const spans: number[] = [];
    for (let i = 0; i < index.count; i += 3) {
      const a = new THREE.Vector3().fromBufferAttribute(positions, index.getX(i));
      if (a.distanceTo(corner) > 0.001) continue;
      const b = new THREE.Vector3().fromBufferAttribute(positions, index.getX(i + 1));
      if (a.y === b.y) spans.push(a.distanceTo(b));
    }
    expect(spans.some(span => span > 0.10 && span < 0.15), "middle guard return retains its 13 cm span").toBe(true);
  } finally {
    scene.dispose();
  }
}, 60_000);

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
  } finally {
    scene.dispose();
  }
}, 60_000);
