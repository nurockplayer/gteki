import * as THREE from "three";
import { expect, it } from "vitest";
import { lookIzakaya } from "../../../../pilots/koenji/scene/look-izakaya.ts";
import { Blocks } from "../../../../stations/shared/plateau-city/parts.ts";
import { Explorer } from "./explorer.ts";
import { CAT_SCALE, NO_SLOPE } from "./followCamera.ts";
import { bodyBlock, hitNormal, pushOut } from "./bodyCollision.ts";
import { castAll, explorerTargets } from "./raycast.ts";

/** The real follow camera on a preview cat among the pub's real colliders, with no renderer. */
function catInPub(aspect: number) {
  const walls: THREE.Mesh[] = [];
  const wall = (x: number, y: number, z: number, w: number, h: number, d: number) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    mesh.position.set(x, y, z);
    mesh.updateMatrixWorld(true);
    walls.push(mesh);
    return mesh;
  };
  lookIzakaya({ floor() {}, wall } as never, new Blocks(THREE, "test"), { add() {} } as never);
  const avatar = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.3, 0.6).translate(0, 0.15, 0));
  const targets = explorerTargets([], walls, []);
  const state = {
    pos: new THREE.Vector3(-20.6, 0, 67.1), lastAvatarPos: new THREE.Vector3(), avatar,
    camera: new THREE.PerspectiveCamera(55, aspect, 0.05, 2000), mode: "walk", firstPerson: false, previewNext: true, catAvatar: true,
    yaw: -Math.PI / 2, bodyYaw: 0, pitch: CAT_SCALE.pitch, camDistance: CAT_SCALE.distance, slope: { ...NO_SLOPE }, slopeY: 0, descentDrop: 0,
    stairsFraming: { progress: 0, weight: 0 }, escalatorProgress: 0, escalatorWeight: 0, escalatorAxis: new THREE.Vector3(0, 0, -1),
    boomRaise: 0, boomActual: 0, bodyRaiseHold: { seconds: 0, target: 0 }, cameraFade: 1, guide: null, ray: new THREE.Raycaster(),
    cameraTargets: targets.camera, cameraSides: new Set<THREE.Object3D>(targets.camera), colliderTargets: targets.collider, blockerTargets: targets.blockers,
    qaCamera: {}, qaAvatarFade: null, avatarRig: { setFade() {} }, events: {}, interactionSnapshot: "",
  };
  return Object.assign(Object.create(Explorer.prototype) as typeof state & { placeCamera(dt: number, snap: boolean): void }, state);
}

it.each([["desktop", 1280 / 800], ["phone", 390 / 844]])("turns round at the pub counter with a level view and the cat in it (%s)", (_, aspect) => {
  // The free place at the menu, then right beside a stool.
  for (const z of [67.1, 66.4]) for (const way of [1, -1]) {
    const cat = catInPub(aspect);
    cat.pos.z = z;
    cat.placeCamera(0, true);
    const pitch = () => THREE.MathUtils.radToDeg(Math.asin(cat.camera.getWorldDirection(new THREE.Vector3()).y));
    const level = pitch();
    // Half a turn to face the street, a second standing still, half a turn back to the counter.
    for (let frame = 1; frame <= 240; frame++) {
      if (frame <= 60 || (frame > 120 && frame <= 180)) cat.yaw += way * Math.PI / 60;
      cat.avatar.position.copy(cat.pos);
      cat.avatar.rotation.y = cat.yaw;
      cat.avatar.updateMatrixWorld(true);
      cat.placeCamera(1 / 60, false);
      cat.camera.updateMatrixWorld(true);
      const at = `z ${z}, way ${way}, frame ${frame}`;
      expect(Math.abs(pitch() - level), at).toBeLessThan(6);
      expect(cat.pos.clone().setY(0.15).project(cat.camera).y, at).toBeGreaterThan(-1);
      if (frame === 120) {
        // The counter has the boom, and the door is in frame.
        expect(cat.boomActual, at).toBeLessThan(1.2);
        const door = new THREE.Vector3(-23.4, 1, 67.1).project(cat.camera);
        expect(Math.max(Math.abs(door.x), Math.abs(door.y)), at).toBeLessThan(1);
      }
    }
  }
});

it.each([["desktop", 1280 / 800], ["phone", 390 / 844]])("settles beside every pub stool after the player turns (%s)", (_, aspect) => {
  // Every standing spot the walker reaches against a stool: from the aisle west of it, and the open north or south end.
  for (const z of [65.6, 66.4, 67.8, 68.6]) {
    const stool = new THREE.Box3(new THREE.Vector3(-20.13, 0, z - 0.19), new THREE.Vector3(-19.75, 0.52, z + 0.19));
    for (const [label, from, step] of [
      ["west", new THREE.Vector3(-20.6, 0, z), new THREE.Vector3(1, 0, 0)],
      ["north", new THREE.Vector3(-19.94, 0, z - 0.8), new THREE.Vector3(0, 0, 1)],
      ["south", new THREE.Vector3(-19.94, 0, z + 0.8), new THREE.Vector3(0, 0, -1)],
    ] as const) {
      const probe = catInPub(aspect);
      const cast = (origin: THREE.Vector3, dir: THREE.Vector3, far: number) => {
        probe.ray.set(origin, dir);
        probe.ray.near = 0;
        probe.ray.far = far;
        const hit = castAll(probe.ray, probe.colliderTargets)[0];
        return hit ? { distance: hit.distance, normal: hitNormal(hit, dir) } : null;
      };
      if (pushOut(from, cast, 0.3).distanceTo(from) > 1e-3) continue;
      const stand = from.clone();
      for (let i = 0; i < 200; i++) {
        const next = stand.clone().addScaledVector(step, 1.45 / 60);
        if (bodyBlock(stand, next, cast, 0.3)) break;
        stand.copy(next);
      }
      // Only a spot the stool itself stops the walker at counts as beside that stool.
      if (Math.abs(stool.distanceToPoint(stand) - 0.3) > 0.15) continue;
      for (let dir = 0; dir < 8; dir++) {
        const cat = catInPub(aspect);
        cat.pos.copy(stand);
        cat.yaw = dir * Math.PI / 4;
        cat.placeCamera(0, true);
        const distances: number[] = [];
        for (let frame = 1; frame <= 120; frame++) {
          cat.avatar.position.copy(cat.pos);
          cat.avatar.rotation.y = cat.yaw;
          cat.avatar.updateMatrixWorld(true);
          cat.placeCamera(1 / 60, false);
          distances.push(cat.camera.position.distanceTo(cat.pos));
        }
        const at = `stool ${z}, ${label} side, direction ${dir}`;
        // After one second the boom is settled: no frame moves it over 1 cm and it does not pump in and out.
        const settled = distances.slice(59);
        let rising = false, falling = false;
        for (let i = 1; i < settled.length; i++) {
          const change = settled[i]! - settled[i - 1]!;
          expect(Math.abs(change), `${at}, frame ${60 + i}: ${settled.map(d => d.toFixed(3)).join(" ")}`).toBeLessThanOrEqual(0.01);
          if (change > 1e-6) rising = true;
          if (change < -1e-6) falling = true;
        }
        expect(rising && falling, `${at} pumps: ${settled.map(d => d.toFixed(3)).join(" ")}`).toBe(false);
      }
    }
  }
});
