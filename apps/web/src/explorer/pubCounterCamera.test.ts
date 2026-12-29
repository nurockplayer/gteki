import * as THREE from "three";
import { expect, it } from "vitest";
import { lookIzakaya } from "../../../../pilots/koenji/scene/look-izakaya.ts";
import { Blocks } from "../../../../stations/shared/plateau-city/parts.ts";
import { Explorer } from "./explorer.ts";
import { CAT_SCALE, NO_SLOPE } from "./followCamera.ts";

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
  const state = {
    pos: new THREE.Vector3(-20.6, 0, 67.1), lastAvatarPos: new THREE.Vector3(), avatar,
    camera: new THREE.PerspectiveCamera(55, aspect, 0.05, 2000), mode: "walk", firstPerson: false, previewNext: true, catAvatar: true,
    yaw: -Math.PI / 2, bodyYaw: 0, pitch: CAT_SCALE.pitch, camDistance: CAT_SCALE.distance, slope: { ...NO_SLOPE }, slopeY: 0, descentDrop: 0,
    stairsFraming: { progress: 0, weight: 0 }, escalatorProgress: 0, escalatorWeight: 0, escalatorAxis: new THREE.Vector3(0, 0, -1),
    boomRaise: 0, boomActual: 0, bodyRaiseHold: { seconds: 0, target: 0 }, cameraFade: 1, guide: null, ray: new THREE.Raycaster(),
    cameraTargets: walls as THREE.Object3D[], cameraSides: new Set<THREE.Object3D>(walls), blockerTargets: new Set<THREE.Object3D>(),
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
