import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { landingStairs } from "../../../../stations/shared/catalog-placement.ts";
import { loadGlbAvatar } from "./avatarGlb.ts";
import { avatarMotion, CAT_TURN_RATE, fitCatToTreads, updateCatRig } from "./avatarMotion.ts";
import { placePawShadows } from "./contactShadow.ts";

async function catOnStairs() {
  const bytes = readFileSync(new URL("../../public/avatars/cat.glb", import.meta.url));
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  loader.register(() => ({ name: "geometryOnly", loadTexture: async () => new THREE.Texture() }));
  const rig = await loadGlbAvatar("cat", { quality: "high", cat: true, heightM: 0.345,
    loader: { loadAsync: () => loader.parseAsync(new Uint8Array(bytes).buffer, "") } });
  const body = new THREE.Group(), p = body.position, v = new THREE.Vector3();
  body.add(rig.root);
  const cat = rig.root.getObjectByName("VIS_cat") as THREE.SkinnedMesh;
  const flight = landingStairs([new THREE.Matrix4().makeRotationY(Math.PI).setPosition(-9, -4, 27)]);
  return { rig, body, p, v, cat, flight };
}

it("keeps the animated cat clear of the step edge in both directions and when stopped", async () => {
  const { rig, body, p, v, cat, flight } = await catOnStairs();
  let worst = 1, gap = 0, jump = 0;
  for (const [yaw, speed] of [[0, 0], [0, 1.45], [Math.PI, 1.45], [Math.PI / 2, 0]] as const) {
    body.rotation.y = yaw;
    let last: number | undefined;
    for (let j = 0; j <= 60; j++) {
      const d = 8.4 + (j - 30) * (yaw === Math.PI ? 1 : -1) * 0.02;
      p.set(-9, -2.08 + (d - 5.9) * 0.16 / 0.3, 27 + d);
      const stair = flight(p)!;
      updateCatRig(rig, 1 / 60, speed, stair, p, yaw);
      rig.root.position.y = 0;
      fitCatToTreads(rig.root, stair, p, yaw);
      body.updateMatrixWorld(true);
      let min = 1;
      for (let i = 0; i < cat.geometry.getAttribute("position").count; i++) {
        cat.getVertexPosition(i, v).applyMatrix4(cat.matrixWorld);
        min = Math.min(min, v.y - stair.height(v.x, v.z));
      }
      const y = p.y + rig.root.position.y;
      if (last !== undefined) jump = Math.max(jump, Math.abs(y - last));
      last = y;
      worst = Math.min(worst, min);
      gap = Math.max(gap, min);
    }
  }
  rig.dispose();
  expect(worst).toBeGreaterThan(-0.002);
  expect(gap).toBeLessThan(0.045);
  expect(jump).toBeLessThan(0.06);
});

it("keeps four contact shadows when a stop on a flight outlasts the automatic sit timer", async () => {
  const { rig, p, body, flight } = await catOnStairs();
  const shadows = Array.from({ length: 4 }, () => new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial()));
  body.rotation.y = Math.PI;
  p.set(-9, -1.6, 33.8);
  const stair = flight(p)!;
  for (let i = 0; i < 36; i++) {
    updateCatRig(rig, 1 / 6, 0, stair, p, Math.PI);
    fitCatToTreads(rig.root, stair, p, Math.PI);
  }
  placePawShadows(shadows, rig.root, body, p.y, stair.height);
  expect(Math.min(...shadows.map(s => s.material.opacity))).toBeGreaterThan(0.25);
  rig.dispose();
});

it("puts the shadow on the supporting lip when the ankle hangs over its edge", async () => {
  const { rig, p, body, flight } = await catOnStairs();
  const shadows = Array.from({ length: 4 }, () => new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial()));
  body.rotation.y = Math.PI / 2;
  p.set(-9, -2.08 + (9.45 - 5.9) * 0.16 / 0.3, 36.45);
  const stair = flight(p)!;
  updateCatRig(rig, 1 / 60, 0, stair, p, Math.PI / 2);
  const contacts = fitCatToTreads(rig.root, stair, p, Math.PI / 2);
  body.updateMatrixWorld(true);
  placePawShadows(shadows, rig.root, body, p.y, stair.height, contacts);
  const hind = shadows[2]!;
  const position = body.localToWorld(hind.position.clone());
  expect(hind.material.opacity).toBeGreaterThan(0.25);
  expect(position.y).toBeCloseTo(stair.height(position.x, position.z) + 0.012, 5);
  rig.dispose();
});

it("plants each sole when stopped facing up or down, then restores the flat-floor pose", async () => {
  const { rig, body, p, v, cat, flight } = await catOnStairs();
  const paws = ["forepaw_L", "forepaw_R", "hindpaw_L", "hindpaw_R"];
  const index = cat.geometry.getAttribute("skinIndex"), weight = cat.geometry.getAttribute("skinWeight");
  const soles = paws.map(name => {
    const bone = cat.skeleton.bones.findIndex(b => b.name === name);
    const vertices: number[] = [];
    for (let i = 0; i < index.count; i++) for (let j = 0; j < 4; j++) {
      if (index.getComponent(i, j) === bone && weight.getComponent(i, j) > 0.5) vertices.push(i);
    }
    return vertices;
  });
  for (const [d, yaw] of [[8.4, 0], [7.57, 0], [6.8, Math.PI], [7.78, Math.PI]] as const) {
    body.rotation.y = yaw;
    p.set(-9, -2.08 + (d - 5.9) * 0.16 / 0.3, 27 + d);
    const stair = flight(p)!;
    updateCatRig(rig, 0, 0, stair, p, yaw);
    const pose = cat.skeleton.bones.map(b => b.quaternion.toArray());
    fitCatToTreads(rig.root, stair, p, yaw);
    body.updateMatrixWorld(true);
    for (const [foot, vertices] of soles.entries()) {
      let gap = Infinity;
      for (const i of vertices) {
        cat.getVertexPosition(i, v).applyMatrix4(cat.matrixWorld);
        gap = Math.min(gap, v.y - stair.height(v.x, v.z));
      }
      expect(gap, `${paws[foot]} at ${d}`).toBeLessThan(0.015);
    }
    rig.root.rotation.set(0, 0, 0);
    rig.root.position.y = 0;
    updateCatRig(rig, 0, 0, null, p, yaw);
    expect(cat.skeleton.bones.map(b => b.quaternion.toArray())).toEqual(pose);
    expect(rig.root.position.z).toBe(0);
  }
  rig.dispose();
});

it.each([["M03", Math.PI], ["JR", Math.PI / 2]])("rests all four paws on one tread when stopped sideways after a walk (%s)", async (_, turn) => {
  const { rig, body, p, v, cat } = await catOnStairs();
  const place = new THREE.Matrix4().makeRotationY(turn).setPosition(-9, -4, 27);
  const flight = landingStairs([place]);
  const index = cat.geometry.getAttribute("skinIndex"), weight = cat.geometry.getAttribute("skinWeight");
  const paws = ["forepaw_L", "forepaw_R", "hindpaw_L", "hindpaw_R"].map(name => cat.skeleton.bones.findIndex(b => b.name === name));
  const shadows = paws.map(() => new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial()));
  for (const side of [1, -1]) for (const d of [9.45, 9.5, 9.55, 9.65, 9.75, 7.03, 4.38]) {
    const yaw = turn + side * Math.PI / 2;
    const where = `${side} at ${d}`;
    body.rotation.y = yaw;
    const ramp = (Math.min(3.6, d - 0.8) + Math.max(0, d - 5.9)) * 0.16 / 0.3;
    p.set(0, ramp, -d).applyMatrix4(place);
    const stair = flight(p)!;
    const player = p.toArray();
    let contacts: ReturnType<typeof fitCatToTreads>, last = 0, jump = 0;
    const frame = (dt: number, speed: number) => {
      updateCatRig(rig, dt, speed, stair, p, yaw);
      contacts = fitCatToTreads(rig.root, stair, p, yaw);
      jump = Math.max(jump, Math.abs(rig.root.position.y - last));
      last = rig.root.position.y;
    };
    // Turn onto the flight, then watch the stop itself for a snap.
    for (let i = 0; i < 20; i++) frame(1 / 60, 1.45);
    jump = 0;
    for (let i = 0; i < 60; i++) frame(1 / 60, 0);
    expect(jump, where).toBeLessThan(0.03);
    for (let i = 0; i < 30; i++) frame(1 / 6, 0);
    body.updateMatrixWorld(true);
    placePawShadows(shadows, rig.root, body, p.y, stair.height, contacts);
    const gaps = paws.map(() => Infinity);
    let low = Infinity;
    for (let i = 0; i < index.count; i++) {
      cat.getVertexPosition(i, v).applyMatrix4(cat.matrixWorld);
      const gap = v.y - stair.height(v.x, v.z);
      low = Math.min(low, gap);
      for (let j = 0; j < 4; j++) {
        const foot = paws.indexOf(index.getComponent(i, j));
        if (foot >= 0 && weight.getComponent(i, j) > 0.5) gaps[foot] = Math.min(gaps[foot]!, gap);
      }
    }
    expect(low, where).toBeGreaterThan(-0.002);
    expect(Math.max(...gaps), `${where}: ${gaps}`).toBeLessThan(0.015);
    expect(Math.min(...shadows.map(s => s.material.opacity)), where).toBeGreaterThan(0.25);
    expect(p.toArray()).toEqual(player);
    // Setting off again must not pop back over the lip either.
    jump = 0;
    for (let i = 0; i < 20; i++) frame(1 / 60, 1.45);
    expect(jump, `${where} setting off`).toBeLessThan(0.06);
    updateCatRig(rig, 0, 0, null, p, yaw);
    expect([rig.root.position.x, rig.root.position.z]).toEqual([0, 0]);
  }
  rig.dispose();
  // Fourteen stops take over a second of CPU, and longer than the default 5 s on a busy host.
}, 20_000);

// Heading at the stop (degrees), then frames walked uphill before stopping again.
it.each([[130, 24], [130, 4], [90, 24]])("turns from a sideways rest at %i° up the flight without a pop (%i frames)", async (degrees, walked) => {
  const { rig, body, p, v, cat, flight } = await catOnStairs();
  let yaw = degrees * Math.PI / 180;
  const to = (z: number) => p.set(-9, -2.08 + (z - 27 - 5.9) * 0.16 / 0.3, z);
  to(34.965);
  const last = p.clone();
  let height: number | undefined;
  const frame = (speed?: number) => {
    const motion = avatarMotion(last, p, 1 / 60, yaw, yaw, CAT_TURN_RATE);
    yaw = body.rotation.y = motion.yaw;
    last.copy(p);
    const stair = flight(p)!;
    updateCatRig(rig, 1 / 60, speed ?? motion.speed, stair, p, yaw);
    fitCatToTreads(rig.root, stair, p, yaw);
    const y = p.y + rig.root.position.y, moved = Math.abs(y - (height ?? y));
    height = y;
    return moved;
  };
  frame(1.45);
  for (let i = 0; i < 45; i++) frame();
  for (let i = 0; i < 24; i++) {
    if (i < walked) to(p.z + 1.45 / 60);
    const where = `frame ${i}, yaw ${(yaw * 180 / Math.PI).toFixed(0)}`;
    expect(frame(), where).toBeLessThan(0.06);
    body.updateMatrixWorld(true);
    const stair = flight(p)!;
    let low = Infinity;
    for (let j = 0; j < cat.geometry.getAttribute("position").count; j++) {
      cat.getVertexPosition(j, v).applyMatrix4(cat.matrixWorld);
      low = Math.min(low, v.y - stair.height(v.x, v.z));
    }
    expect(low, where).toBeGreaterThan(-0.002);
  }
  updateCatRig(rig, 0, 0, null, p, yaw);
  expect([rig.root.position.x, rig.root.position.z]).toEqual([0, 0]);
  rig.dispose();
});

// Heading (degrees), direction along the flight, frames walked between two stops.
it.each([[90, 1, 4], [90, 1, 8], [-90, 1, 6], [70, 1, 10], [110, 1, 2], [90, -1, 4], [-90, -1, 1], [110, -1, 3]])(
  "settles again without a jump after a short start from a sideways rest (%i°, %i, %i frames)", async (degrees, way, walked) => {
    const { rig, body, p, v, cat, flight } = await catOnStairs();
    for (const start of [34.72, 34.81, 34.9, 34.98]) {
      let yaw = degrees * Math.PI / 180, height: number | undefined;
      const to = (z: number) => p.set(-9, -2.08 + (z - 27 - 5.9) * 0.16 / 0.3, z);
      const last = to(start).clone();
      updateCatRig(rig, 0, 0, null, p, yaw);
      const frame = (speed?: number) => {
        const motion = avatarMotion(last, p, 1 / 60, yaw, yaw, CAT_TURN_RATE);
        yaw = body.rotation.y = motion.yaw;
        last.copy(p);
        updateCatRig(rig, 1 / 60, speed ?? motion.speed, flight(p)!, p, yaw);
        fitCatToTreads(rig.root, flight(p)!, p, yaw);
        const y = p.y + rig.root.position.y, moved = Math.abs(y - (height ?? y));
        height = y;
        return moved;
      };
      const low = () => {
        const stair = flight(p)!;
        let min = Infinity;
        body.updateMatrixWorld(true);
        for (let i = 0; i < cat.geometry.getAttribute("position").count; i++) {
          cat.getVertexPosition(i, v).applyMatrix4(cat.matrixWorld);
          min = Math.min(min, v.y - stair.height(v.x, v.z));
        }
        return min;
      };
      frame(1.45);
      for (let i = 0; i < 45; i++) frame();
      for (let i = 0; i < walked + 50; i++) {
        if (i < walked) to(p.z + way * 1.45 / 60);
        const where = `start ${start}, frame ${i}, yaw ${(yaw * 180 / Math.PI).toFixed(0)}`;
        expect(frame(), where).toBeLessThan(0.06);
        if (i % 3 === 0) expect(low(), where).toBeGreaterThan(-0.002);
      }
    }
    rig.dispose();
  });

/** Stand sideways for 0.75 s, then walk straight uphill for 0.5 s or `walked` frames: rise, sole gaps and clearance of each walking frame. */
async function turnUphill(hz: number, start = 34.98, degrees = 90, walked = 0.5 * hz) {
  const { rig, body, p, v, cat, flight } = await catOnStairs();
  let yaw = degrees * Math.PI / 180, height: number | undefined;
  const to = (z: number) => p.set(-9, -2.08 + (z - 27 - 5.9) * 0.16 / 0.3, z);
  const last = to(start).clone();
  const frames: { where: string; moved: number; nearest: number; low: number }[] = [];
  for (let i = -Math.round(0.75 * hz); i < walked; i++) {
    if (i >= 0) to(p.z + 1.45 / hz);
    const motion = avatarMotion(last, p, 1 / hz, yaw, Math.PI, CAT_TURN_RATE);
    yaw = body.rotation.y = motion.yaw;
    last.copy(p);
    const stair = flight(p)!;
    updateCatRig(rig, 1 / hz, motion.speed, stair, p, yaw);
    const soles = fitCatToTreads(rig.root, stair, p, yaw)!.map(c => c.gap);
    const y = p.y + rig.root.position.y, moved = Math.abs(y - (height ?? y));
    height = y;
    if (i < 0) continue;
    body.updateMatrixWorld(true);
    let low = Infinity;
    for (let j = 0; j < cat.geometry.getAttribute("position").count; j++) {
      cat.getVertexPosition(j, v).applyMatrix4(cat.matrixWorld);
      low = Math.min(low, v.y - stair.height(v.x, v.z));
    }
    frames.push({ where: `frame ${i}, yaw ${(yaw * 180 / Math.PI).toFixed(0)}, soles ${soles.map(gap => (gap * 1000).toFixed(0))}`,
      moved, nearest: Math.min(...soles), low });
  }
  rig.dispose();
  return frames;
}

it.each([30, 60])("does not jump when the turn out of a sideways rest ends uphill (%i Hz)", async hz => {
  const frames = await turnUphill(hz);
  for (const { where, low } of frames) expect(low, where).toBeGreaterThan(-0.002);
  for (const { where, moved } of frames) expect(moved, where).toBeLessThan(0.06);
});

it("the first 30 Hz step out of a sideways rest rises less than 60 mm", async () => {
  const [first] = await turnUphill(30);
  expect(first!.moved, first!.where).toBeLessThan(0.06);
});
it.each([30, 60])("a sole stays on the treads through the turn uphill (%i Hz)", async hz => {
  for (const { where, nearest } of await turnUphill(hz)) expect(nearest, where).toBeLessThan(0.015);
});
it.each([[34.82, 90, 30], [34.82, 90, 60], [34.98, -90, 30], [34.98, -90, 60]])(
  "keeps its height, soles and skin on the treads turning uphill from %f at %i° (%i Hz)", async (start, degrees, hz) => {
    const frames = await turnUphill(hz, start, degrees);
    const worst = (of: (f: typeof frames[number]) => number) => frames.reduce((a, b) => of(b) > of(a) ? b : a);
    const jump = worst(f => f.moved), gap = worst(f => f.nearest), dip = worst(f => -f.low);
    expect.soft(jump.moved, jump.where).toBeLessThan(0.06);
    expect.soft(gap.nearest, gap.where).toBeLessThan(0.015);
    expect.soft(dip.low, dip.where).toBeGreaterThan(-0.002);
  });
// Frames walked until the ordinary climb has the legs again.
it.each([[34.98, 90, 30, 21], [34.98, 90, 60, 42], [34.98, -90, 30, 21], [34.98, -90, 60, 42], [34.82, 90, 30, 19], [34.82, 90, 60, 40]])(
  "keeps to the treads from %f at %i° until the walk takes over (%i Hz, %i frames)", async (start, degrees, hz, walked) => {
    const frames = await turnUphill(hz, start, degrees, walked);
    expect(frames).toHaveLength(walked);
    for (const { where, moved, nearest, low } of frames) {
      expect.soft(moved, where).toBeLessThan(0.06);
      expect.soft(nearest, where).toBeLessThan(0.015);
      expect.soft(low, where).toBeGreaterThan(-0.002);
    }
  });
// The ordinary climb after that turn, and three straight climbs of the upper flight from a stop facing it.
it.each([[34.98, 90, 1], [34.98, -90, 1], [34.82, 90, 1], [33.15, 180, 2.3], [33.22, 180, 2.3], [33.3, 180, 2.2]].flatMap(([start, degrees, seconds]) => [30, 60].map(hz => [start!, degrees!, seconds!, hz] as const)))(
  "keeps a sole on the treads walking uphill from %f at %i° for %f s (%i Hz)", async (start, degrees, seconds, hz) => {
    const frames = await turnUphill(hz, start, degrees, Math.round(seconds * hz));
    expect(frames).toHaveLength(Math.round(seconds * hz));
    for (const { where, moved, nearest, low } of frames) {
      expect.soft(moved, where).toBeLessThan(0.06);
      expect.soft(nearest, where).toBeLessThan(0.015);
      expect.soft(low, where).toBeGreaterThan(-0.002);
    }
  });
// Both flights in one walk, at the trot from the lower landing. The landings and the first and last step of a flight are left out.
it.each([30, 60])("keeps a sole on the treads all the way up both flights (%i Hz)", async hz => {
  const { rig, body, p, v, cat, flight } = await catOnStairs();
  let height: number | undefined, checked = 0;
  body.rotation.y = Math.PI;
  for (let i = 0, d = 0.3 + 1.45 / hz; d <= 9.55; i++, d += 1.45 / hz) {
    p.set(-9, -4 + (Math.min(3.6, Math.max(0, d - 0.8)) + Math.max(0, d - 5.9)) * 0.16 / 0.3, 27 + d);
    const stair = flight(p)!;
    updateCatRig(rig, 1 / hz, 1.45, stair, p, Math.PI);
    const soles = fitCatToTreads(rig.root, stair, p, Math.PI)!.map(c => c.gap);
    const y = p.y + rig.root.position.y, moved = Math.abs(y - (height ?? y));
    height = y;
    if (d < 1.05 || (d > 4.15 && d < 6.15)) continue;
    checked++;
    body.updateMatrixWorld(true);
    let low = Infinity;
    for (let j = 0; j < cat.geometry.getAttribute("position").count; j++) {
      cat.getVertexPosition(j, v).applyMatrix4(cat.matrixWorld);
      low = Math.min(low, v.y - stair.height(v.x, v.z));
    }
    const where = `frame ${i}, run ${d.toFixed(2)}, soles ${soles.map(gap => (gap * 1000).toFixed(0))}`;
    expect.soft(moved, where).toBeLessThan(0.06);
    expect.soft(Math.min(...soles), where).toBeLessThan(0.015);
    expect.soft(low, where).toBeGreaterThan(-0.002);
  }
  rig.dispose();
  expect(checked).toBeGreaterThan(4 * hz);
}, 20_000);
// The same walk with nothing left out, from the approach to the top landing, and one that meets every step at another point of the stride.
// The last three meet the first step of a flight with a front elbow or a drawn-up forepaw.
it.each([[0.3, 1, 30], [0.3, 1, 60], [0.35, 0, 30], [0.35, 0, 60], [0.3, 0, 30], [0.3 + 0.29 / 3, 0, 30], [0.3725, 0, 60]])(
  "keeps a sole on the treads from the floor to the top landing, from %f (first frame %i, %i Hz)", async (start, first, hz) => {
    const { rig, body, p, v, cat, flight } = await catOnStairs();
    const index = cat.geometry.getAttribute("skinIndex"), weight = cat.geometry.getAttribute("skinWeight");
    const sole = Array.from({ length: index.count }, (_, i) => {
      const main = [0, 1, 2, 3].reduce((a, b) => weight.getComponent(i, b) > weight.getComponent(i, a) ? b : a);
      return /^(fore|hind)paw_/.test(cat.skeleton.bones[index.getComponent(i, main)]!.name);
    });
    let height: number | undefined;
    body.rotation.y = Math.PI;
    const frames = Math.floor(9.9 * hz / 1.45);
    for (let i = first; i < first + frames; i++) {
      const d = start + i * 1.45 / hz;
      p.set(-9, -4 + (Math.min(3.6, Math.max(0, d - 0.8)) + Math.min(3.9, Math.max(0, d - 5.9))) * 0.16 / 0.3, 27 + d);
      const stair = flight(p)!;
      updateCatRig(rig, 1 / hz, 1.45, stair, p, Math.PI);
      fitCatToTreads(rig.root, stair, p, Math.PI);
      const y = p.y + rig.root.position.y, moved = Math.abs(y - (height ?? y));
      height = y;
      body.updateMatrixWorld(true);
      let low = Infinity, nearest = Infinity;
      for (let j = 0; j < index.count; j++) {
        cat.getVertexPosition(j, v).applyMatrix4(cat.matrixWorld);
        const gap = v.y - stair.height(v.x, v.z);
        low = Math.min(low, gap);
        if (sole[j]) nearest = Math.min(nearest, gap);
      }
      const where = `frame ${i - first + 1}, run ${d.toFixed(3)}`;
      expect.soft(moved, `${where} height`).toBeLessThan(0.06);
      expect.soft(nearest, `${where} sole`).toBeLessThan(0.015);
      expect.soft(low, `${where} skin`).toBeGreaterThan(-0.002);
    }
    rig.dispose();
  }, 20_000);
// Run distance of the first frame, then the frames in which the right forepaw goes over the first lip of a flight.
it.each([[0.3 + 1.45 / 60, 60, 12, 18], [0.3 + 1.45 / 60, 60, 222, 228]])(
  "carries the right elbow over the first lip instead of dropping it into the step, from %f (%i Hz, frames %i to %i)", async (start, hz, from, to) => {
    const { rig, body, p, flight } = await catOnStairs();
    const lower = rig.root.getObjectByName("forepaw_R")!.parent!.parent!;
    const bend = new THREE.Vector3(), last = new THREE.Vector3(), shoulder = new THREE.Vector3();
    body.rotation.y = Math.PI;
    for (let i = 0; i < to; i++) {
      const d = start + i * 1.45 / hz;
      p.set(-9, -4 + (Math.min(3.6, Math.max(0, d - 0.8)) + Math.min(3.9, Math.max(0, d - 5.9))) * 0.16 / 0.3, 27 + d);
      const stair = flight(p)!;
      updateCatRig(rig, 1 / hz, 1.45, stair, p, Math.PI);
      fitCatToTreads(rig.root, stair, p, Math.PI);
      body.updateMatrixWorld(true);
      last.copy(bend);
      lower.getWorldPosition(bend).sub(lower.parent!.getWorldPosition(shoulder));
      if (i + 1 >= from) expect.soft(bend.angleTo(last) * 180 / Math.PI, `frame ${i + 1}, run ${d.toFixed(3)}`).toBeLessThan(90);
    }
    rig.dispose();
  });
// All ten starting phases at 30 and 60 Hz over the ascent: both final foreleg offsets stay within 30 mm
// of their shoulders sideways, with the skin, soles and body height held on the treads.
it("constrains both final foreleg offsets to 30 mm across the ascent", async () => {
  const { rig, body, p, v, cat, flight } = await catOnStairs();
  body.rotation.y = Math.PI;
  const side = new THREE.Vector3(1, 0, 0).applyQuaternion(body.quaternion).normalize();
  const forelegs = ["forepaw_L", "forepaw_R"].map(name => {
    const paw = rig.root.getObjectByName(name)!;
    const elbow = paw.parent!.parent!;
    return { shoulder: elbow.parent!, elbow };
  });
  const index = cat.geometry.getAttribute("skinIndex"), weight = cat.geometry.getAttribute("skinWeight");
  const sole = Array.from({ length: index.count }, (_, i) => {
    const main = [0, 1, 2, 3].reduce((a, b) => weight.getComponent(i, b) > weight.getComponent(i, a) ? b : a);
    return /^(fore|hind)paw_/.test(cat.skeleton.bones[index.getComponent(i, main)]!.name);
  });
  const shoulder = new THREE.Vector3(), elbow = new THREE.Vector3();
  let worst = 0, where = "", contactFailures = 0;
  for (const hz of [30, 60]) for (let phase = 0; phase < 10; phase++) {
    const start = 0.3 + phase * 1.45 / 30 / 10;
    const frames = Math.floor(9.9 * hz / 1.45);
    let height: number | undefined;
    for (let i = 0; i < frames; i++) {
      const d = start + (i + 1) * 1.45 / hz; // as the game draws it: the first frame has moved
      p.set(-9, -4 + (Math.min(3.6, Math.max(0, d - 0.8)) + Math.min(3.9, Math.max(0, d - 5.9))) * 0.16 / 0.3, 27 + d);
      const stair = flight(p)!;
      updateCatRig(rig, 1 / hz, 1.45, stair, p, Math.PI);
      fitCatToTreads(rig.root, stair, p, Math.PI);
      const y = p.y + rig.root.position.y, moved = Math.abs(y - (height ?? y));
      height = y;
      body.updateMatrixWorld(true);
      const at = `${hz} Hz phase ${phase} frame ${i}, run ${d.toFixed(3)}`;
      for (const { shoulder: sh, elbow: el } of forelegs) {
        const offset = Math.abs(el.getWorldPosition(elbow).sub(sh.getWorldPosition(shoulder)).dot(side));
        if (offset > worst) worst = offset, where = at;
      }
      let low = Infinity, nearest = Infinity;
      for (let j = 0; j < index.count; j++) {
        cat.getVertexPosition(j, v).applyMatrix4(cat.matrixWorld);
        const gap = v.y - stair.height(v.x, v.z);
        low = Math.min(low, gap);
        if (sole[j]) nearest = Math.min(nearest, gap);
      }
      if (!(low > -0.002 && nearest < 0.015 && moved < 0.06)) contactFailures++;
    }
  }
  rig.dispose();
  expect(contactFailures, "contact failures across the ascent").toBe(0);
  expect(worst * 1000, `worst foreleg offset at ${where}`).toBeLessThanOrEqual(30);
}, 180_000);

// At 60 Hz the unmodified stride moves a hind paw up to 30.9 mm and a knee up to 20.9 mm relative to
// the body. Allow a larger step across the lip, but never an entire 160 mm riser in one frame.
// The old climb moved a hind paw 157.6 mm in one frame and dipped before the second flight.
it("spreads each hind step up both flights and keeps the body climbing over the landing", async () => {
  const { rig, body, p, flight } = await catOnStairs();
  const hind = ["hindpaw_L", "hindpaw_R"].map(name => {
    const paw = rig.root.getObjectByName(name)!;
    return { paw, knee: paw.parent!.parent! };
  });
  const world = new THREE.Vector3();
  let localPaw: THREE.Vector3[] = [], localKnee: THREE.Vector3[] = [], lastY: number | undefined;
  let worstPaw = 0, worstKnee = 0, worstDrop = 0, wherePaw = "", whereKnee = "", whereDrop = "";
  body.rotation.y = Math.PI;
  for (let i = 0; i < 409; i++) {
    const d = 0.3 + (i + 1) * 1.45 / 60;
    p.set(-9, -4 + (Math.min(3.6, Math.max(0, d - 0.8)) + Math.min(3.9, Math.max(0, d - 5.9))) * 0.16 / 0.3, 27 + d);
    const stair = flight(p)!;
    updateCatRig(rig, 1 / 60, 1.45, stair, p, Math.PI);
    fitCatToTreads(rig.root, stair, p, Math.PI);
    body.updateMatrixWorld(true);
    const paws = hind.map(({ paw }) => rig.root.worldToLocal(paw.getWorldPosition(world).clone()));
    const knees = hind.map(({ knee }) => rig.root.worldToLocal(knee.getWorldPosition(world).clone()));
    const at = `frame ${i}, run ${d.toFixed(3)}`;
    if (localPaw.length) for (let k = 0; k < 2; k++) {
      const pawMove = paws[k]!.distanceTo(localPaw[k]!), kneeMove = knees[k]!.distanceTo(localKnee[k]!);
      if (pawMove > worstPaw) worstPaw = pawMove, wherePaw = `${at}, ${k ? "right" : "left"} paw`;
      if (kneeMove > worstKnee) worstKnee = kneeMove, whereKnee = `${at}, ${k ? "right" : "left"} knee`;
    }
    localPaw = paws, localKnee = knees;
    const y = p.y + rig.root.position.y;
    if (lastY !== undefined && d >= 0.8) {
      const dy = y - lastY;
      if (dy < worstDrop) worstDrop = dy, whereDrop = at;
    }
    lastY = y;
  }
  rig.dispose();
  expect(worstPaw * 1000, `worst hind paw move at ${wherePaw}`).toBeLessThanOrEqual(110);
  expect(worstKnee * 1000, `worst hind knee move at ${whereKnee}`).toBeLessThanOrEqual(110);
  expect(worstDrop * 1000, `worst body drop at ${whereDrop}`).toBeGreaterThanOrEqual(-12);
}, 60_000);

it("keeps the shoulder clear when drawing the right elbow in on running frame 52", async () => {
  const { rig, body, p, v, cat, flight } = await catOnStairs();
  body.rotation.y = Math.PI;
  const elbow = rig.root.getObjectByName("forepaw_R")!.parent!.parent!;
  for (let frame = 1; frame <= 52; frame++) {
    const d = 0.3 + frame * (2.6 / 60);
    p.set(-9, -4 + Math.max(0, d - 0.8) * 0.16 / 0.3, 27 + d);
    const stair = flight(p)!;
    updateCatRig(rig, 1 / 60, 2.6, stair, p, Math.PI);
    const contacts = fitCatToTreads(rig.root, stair, p, Math.PI)!;
    if (frame !== 52) continue;
    body.updateMatrixWorld(true);
    let low = Infinity;
    for (let i = 0; i < cat.geometry.getAttribute("position").count; i++) {
      cat.getVertexPosition(i, v).applyMatrix4(cat.matrixWorld);
      low = Math.min(low, v.y - stair.height(v.x, v.z));
    }
    const elbowX = elbow.getWorldPosition(v).x;
    const lateral = elbowX - elbow.parent!.getWorldPosition(v).x;
    expect.soft(low, `frame ${frame} skin`).toBeGreaterThan(-0.002);
    expect.soft(Math.min(...contacts.map(c => c.gap)), `frame ${frame} sole`).toBeLessThan(0.015);
    expect.soft(Math.abs(lateral), `frame ${frame} elbow`).toBeLessThanOrEqual(0.030);
  }
  rig.dispose();
});

it("keeps the right elbow below the shoulder on both walking entries", async () => {
  const { rig, body, p, v, flight } = await catOnStairs();
  body.rotation.y = Math.PI;
  const elbow = rig.root.getObjectByName("forepaw_R")!.parent!.parent!;
  for (let frame = 1; frame <= 230; frame++) {
    const d = 0.3 + frame * (1.45 / 60);
    p.set(-9, -4 + (Math.min(3.6, Math.max(0, d - 0.8)) + Math.max(0, d - 5.9)) * 0.16 / 0.3, 27 + d);
    const stair = flight(p)!;
    updateCatRig(rig, 1 / 60, 1.45, stair, p, Math.PI);
    fitCatToTreads(rig.root, stair, p, Math.PI);
    if ((frame >= 12 && frame <= 19) || frame >= 223) {
      const y = elbow.getWorldPosition(v).y;
      expect.soft(y, `frame ${frame} elbow`).toBeLessThan(elbow.parent!.getWorldPosition(v).y);
    }
  }
  rig.dispose();
});

// From z = 37.2 at 60 Hz, main (407d0000c) turns either upper arm at most 16.16°
// per frame across both entries. Apply the rounded limit to every step, including
// the repeated flips at frames 38, 39 and 260 through both flights and landings.
it("keeps the front legs from flipping or spreading through both downhill flights", async () => {
  const { rig, body, p, v, flight } = await catOnStairs();
  const arms = ["forepaw_L", "forepaw_R"].map(name => ({
    elbow: rig.root.getObjectByName(name)!.parent!.parent!, last: new THREE.Vector3(),
  }));
  for (let frame = 1; frame <= Math.floor(9.9 * 60 / 1.45); frame++) {
    const d = 10.2 - frame * 1.45 / 60;
    p.set(-9, -4 + (Math.min(3.6, Math.max(0, d - 0.8)) + Math.min(3.9, Math.max(0, d - 5.9))) * 0.16 / 0.3, 27 + d);
    const stair = flight(p)!;
    updateCatRig(rig, 1 / 60, 1.45, stair, p, 0);
    fitCatToTreads(rig.root, stair, p, 0);
    body.updateMatrixWorld(true);
    for (const { elbow, last } of arms) {
      const bend = elbow.getWorldPosition(new THREE.Vector3()).sub(elbow.parent!.getWorldPosition(v));
      if (frame > 1) {
        const where = `frame ${frame} ${elbow.name}`;
        expect.soft(bend.angleTo(last) * 180 / Math.PI, where + " turn").toBeLessThanOrEqual(17);
        expect.soft(Math.abs(bend.x), where + " sideways").toBeLessThanOrEqual(0.030);
      }
      last.copy(bend);
    }
  }
  rig.dispose();
});
