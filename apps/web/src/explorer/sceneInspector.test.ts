import * as THREE from "three";
import { expect, it } from "vitest";
import { Explorer } from "./explorer.ts";
import { NO_SLOPE } from "./followCamera.ts";
import { onStillPress, parseReproduction, reproductionUrl, type InspectorSelection, type InspectorView } from "./sceneInspector.ts";

const selection: InspectorSelection = {
  name: "west passage, slab & rail/2",
  origin: [12.345678901234567, 1.6180339887498949, -8.1],
  point: [14.2, 0.1 + 0.2, -11.7320508075688772],
};

it.each<InspectorView>([
  {
    mode: "walk", position: [12.345678901234567, 1.6180339887498949, -8.1], quaternion: [0.01, -0.7071067811865476, 0.02, 0.7071067811865475],
    fov: 55.5, walker: [13.1, -5.2, -9.4], bodyYaw: 1.1, yaw: -2.0943951023931953, pitch: -0.12, distance: 2.4,
  },
  { mode: "overview", position: [120.5, 300.25, 80.125], target: [3.3, -6, 9.9], fov: 45, near: 0.1, far: 1830.7 },
])("round-trips the $mode camera pose and the selection through the reproduction URL", (view) => {
  const url = new URL(reproductionUrl(
    "https://example.test/app/?next=1&look=night&from=exit-1&utm_source=chat&qaSceneQuery=1#stamps=1", "ikebukuro", view, selection,
  ));

  expect(parseReproduction(url.searchParams)).toEqual({ view, selection });
  expect(url.pathname + url.hash).toBe("/app/");
  expect([...url.searchParams.keys()].sort()).toEqual(["inspect", "look", "next", "pick", "station", "view"]);
  expect(url.searchParams.get("station")).toBe("ikebukuro");
});

it("selects on a still press and not when the press moved before release", () => {
  const canvas = new EventTarget();
  const selected: [number, number][] = [];
  onStillPress(canvas, (x, y) => selected.push([x, y]));
  const send = (type: string, clientX: number, clientY: number) =>
    canvas.dispatchEvent(Object.assign(new Event(type), { pointerId: 1, button: 0, isPrimary: true, clientX, clientY }));

  send("pointerdown", 100, 100);
  send("pointermove", 130, 100);
  send("pointerup", 130, 100);
  // A drag that comes back to where it began is still a drag.
  send("pointerdown", 100, 100);
  send("pointermove", 130, 100);
  send("pointermove", 100, 100);
  send("pointerup", 100, 100);
  expect(selected).toEqual([]);

  send("pointerdown", 100, 100);
  send("pointermove", 101, 101);
  send("pointerup", 101, 101);
  expect(selected).toEqual([[101, 101]]);
});

it("has the camera in the restored walk view before the next frame, so the panel measures from there", () => {
  const camera = new THREE.PerspectiveCamera(60, 1.6, 0.1, 1200);
  camera.position.set(-48, 353, 324);
  const explorer = Object.create(Explorer.prototype) as Explorer;
  Object.assign(explorer, {
    camera, scene: new THREE.Scene(), renderer: { domElement: {} }, avatar: new THREE.Group(), ray: new THREE.Raycaster(),
    mode: "walk", firstPerson: false, previewNext: false, catAvatar: false, moving: false, liftRide: { plan: null, cancel: () => null },
    pos: new THREE.Vector3(), lastAvatarPos: new THREE.Vector3(), guide: null, input: { enabled: true },
    openingState: "ended", arrivalState: "waiting", station: { key: "ikebukuro" }, qaCamera: {},
    stairsFraming: { progress: 0, weight: 0 }, slope: NO_SLOPE, slopeY: 0, descentDrop: 0,
    escalatorProgress: 0, escalatorAxis: new THREE.Vector3(), cameraTargets: [], cameraSides: new Set(), cameraFade: 1,
  });
  const view: InspectorView = {
    mode: "walk", position: [-13.9, 29.03, -69.8], quaternion: [0, 0, 0, 1], fov: 55,
    walker: [-13.5, 27.9, -71.5], bodyYaw: 0, yaw: -0.4, pitch: -0.17, distance: 1.9,
  };

  explorer.inspectorHost().restoreView(view);

  expect(camera.position.toArray()).toEqual(view.position);
  expect(camera.fov).toBe(55);
});
