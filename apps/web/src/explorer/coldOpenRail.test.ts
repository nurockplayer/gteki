// Exit 1 cold open: no handrail may cross the cat or the middle of the frame (#2219, the #2103 camera height).
import * as THREE from "three";
import { readFileSync } from "node:fs";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { expect, it, vi } from "vitest";
import { Explorer } from "./explorer.ts";
import { AstraSkin, astraStationFrame } from "./astraSkin.ts";
import { CAT_SCALE, NO_SLOPE, collectOpeningClips } from "./followCamera.ts";

// Exit 1 street-top spawn (renderer frame) from the Shinjuku bundle node n:a06f3d19….
const CAT = new THREE.Vector3(-59.9, 0, -211.96);

function followCamera(aspect: number, targets: THREE.Object3D[]) {
  const camera = new THREE.PerspectiveCamera(50, aspect, 0.05, 2000);
  const avatar = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.5, 0.7));
  avatar.position.y = 0.25;
  const state = Object.assign(Object.create(Explorer.prototype) as Explorer, {
    camera, pos: CAT.clone(), avatar, stairsFraming: { progress: 0, weight: 0 }, stairsLens: false, previewNext: false,
    escalatorProgress: 0, escalatorWeight: 0, escalatorAxis: new THREE.Vector3(0, 0, -1), slope: { ...NO_SLOPE }, slopeY: 0,
    firstPerson: false, mode: "walk", yaw: -THREE.MathUtils.degToRad(174), guideYawRate: 0, pitch: CAT_SCALE.pitch, camDistance: CAT_SCALE.distance,
    boomRaise: 0, bodyRaiseHold: { seconds: 0, target: 0 }, cameraTargets: targets, cameraSides: new Set(targets), blockerTargets: new Set<THREE.Object3D>(),
    ray: new THREE.Raycaster(), reducedMotion: false, squeezed: false, setFov: vi.fn(), avatarRig: { root: new THREE.Group(), setFade: vi.fn() },
    composer: { settings: { reflections: true }, setAvatarFade: vi.fn() }, qaCamera: {}, qaCameraSnap: false, qaAvatarFade: null,
    boomActual: 0, cameraFade: 1, descentDrop: 0, fadeStale: false, guide: null, identityBoards: [], identityPlaced: false,
    catAvatar: true, openingState: "ended", arrivalState: "waiting", station: { key: "shinjuku", bundle: {} }, catVerbPhone: { matches: aspect < 1 },
    setCameraFocus: vi.fn(), applyAvatarFade: vi.fn(),
  });
  (state as unknown as { placeCamera(dt: number, snap: boolean): void }).placeCamera(1 / 60, true);
  camera.updateMatrixWorld(true);
  return camera;
}

function openingCamera(aspect: number, previewNext: boolean, openingClips: THREE.Plane[]) {
  const camera = new THREE.PerspectiveCamera(60, aspect, 0.05, 200);
  const state = Object.assign(Object.create(Explorer.prototype) as Explorer, {
    camera, pos: CAT.clone(), openingState: "active", openingOrigin: "poi:exit:1", previewNext, catAvatar: false,
    openingClips, strayCameraRequested: false, strayCamera: null, stairsLens: false, boomRaise: 0, gateAimHeld: false, squeezed: false,
    setCameraFocus: vi.fn(), applyAvatarFade: vi.fn(), qaSceneTarget: new THREE.Vector3(),
  });
  (state as unknown as { placeCamera(dt: number, snap: boolean): void }).placeCamera(0, true);
  camera.updateMatrixWorld(true);
  return camera;
}

it.each([
  { name: "desktop 1280x800", aspect: 1280 / 800, next: false, mode: "opening" },
  { name: "phone 390x844", aspect: 390 / 844, next: false, mode: "opening" },
  { name: "desktop 1280x800 follow", aspect: 1280 / 800, next: false, mode: "follow" },
  { name: "phone 390x844 follow", aspect: 390 / 844, next: false, mode: "follow" },
  // The default Astra skin swaps the rail for a shader twin; the opening clip must survive the swap (#2251).
  { name: "desktop 1280x800 astra skin", aspect: 1280 / 800, next: false, mode: "opening", skin: true },
  { name: "desktop 1476x940 astra skin", aspect: 1476 / 940, next: false, mode: "opening", skin: true },
])("cold open $name: no rail between the camera and the cat or the frame centre", async ({ aspect, next, mode, skin }: { aspect: number; next: boolean; mode: string; skin?: boolean }) => {
  const { loadShinjukuBundle } = await import("../../../../stations/shinjuku/data/bundle.ts");
  const { assembleScene } = await import("../../../../stations/shinjuku/gteki/scene.ts");
  const { withCanvasStub } = await import("../../../../stations/shinjuku/test/helpers/scene-digest.ts");
  const { bundle } = loadShinjukuBundle();
  const { loadExitLook } = await import("../../../../stations/shinjuku/scene/exit-look.ts");
  const loader = new GLTFLoader().register(() => ({ name: "geometry-only", loadTexture: async () => new THREE.Texture() }));
  const ctx = {
    THREE, bundle, quality: "low", previewNext: next,
    loadGlb: async (path: string) => {
      const bytes = readFileSync(new URL(`../../../../stations/shinjuku/gteki/${path}`, import.meta.url));
      return loader.parseAsync(Uint8Array.from(bytes).buffer, "");
    },
    loadTexture: async () => new THREE.Texture(),
  };
  const exitLook = await withCanvasStub(() => loadExitLook(ctx as never, "night"));
  const station = withCanvasStub(() => assembleScene(ctx as never, undefined, undefined, { exitLook }));
  station.root.updateMatrixWorld(true);
  if (skin) {
    const astra = new AstraSkin({ day: false, ...astraStationFrame(bundle) });
    expect(astra.apply(station.root)).toBeGreaterThan(0);
    const twins: THREE.Material[] = [];
    station.root.traverse((o) => { for (const m of [(o as THREE.Mesh).material].flat()) if (m instanceof THREE.ShaderMaterial && m.userData.openingNearClip) twins.push(m); });
    expect(twins.length, "the skinned handrail keeps its opening clip").toBeGreaterThan(0);
    for (const m of twins) expect(m.clippingPlanes).toContain(m.userData.openingNearClip);
  }
  // Anything solid and visible: invisible colliders and see-through glass do not hide the cat.
  const solid: THREE.Object3D[] = [];
  station.root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mats = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]);
    if (mats.every((m) => m.visible === false || (m.transparent && m.opacity < 0.5) || (m.transparent && m.depthWrite === false))) return;
    solid.push(o);
  });
  const camera = mode === "follow" ? followCamera(aspect, station.cameraBlockers ?? []) : openingCamera(aspect, next, collectOpeningClips(station.root));
  const ray = new THREE.Raycaster();
  // A fragment on the clipped side of its material's clipping planes is not drawn, so it hides nothing.
  const drawn = (h: THREE.Intersection) => ![(h.object as THREE.Mesh).material].flat().some((m) => m.clippingPlanes?.some((plane) => plane.distanceToPoint(h.point) < 0));
  const hits = new Set<string>();
  const probe = (label: string, target: THREE.Vector3) => {
    const dir = target.clone().sub(camera.position);
    const dist = dir.length();
    ray.set(camera.position, dir.normalize());
    ray.far = dist;
    const hit = ray.intersectObjects(solid, true).find(drawn);
    if (hit) hits.add(`${label}: ${hit.object.name || "(unnamed)"} y=${hit.point.y.toFixed(2)} at ${hit.distance.toFixed(2)}/${dist.toFixed(2)} m`);
  };
  // The cat is about 0.45 m tall and 0.7 m long; sample its whole body, one ray every 5 cm of height.
  for (const dx of [-0.2, 0, 0.2]) for (let y = 0.05; y <= 0.45; y += 0.05) probe(`cat x${dx} y${y.toFixed(2)}`, CAT.clone().add(new THREE.Vector3(dx, y, 0)));
  // And the middle of the frame, upper half: a rail there cuts the shot even when it misses the cat.
  for (const ndcY of [0, 0.25, 0.5]) {
    const dir = new THREE.Vector3(0, ndcY, 0.5).unproject(camera).sub(camera.position).normalize();
    ray.set(camera.position, dir);
    ray.far = CAT.distanceTo(camera.position);
    const hit = ray.intersectObjects(solid, true).find(drawn);
    if (hit) hits.add(`centre ndcY=${ndcY}: ${hit.object.name || "(unnamed)"} y=${hit.point.y.toFixed(2)} at ${hit.distance.toFixed(2)} m`);
  }
  expect([...hits]).toEqual([]);
}, 60_000);

// Exit 1 cold open: the amber "not modelled" bands draw on top of everything, so on the street vista they would
// pile up through the walls. They wait for the first walk, guide or overview; the route data is untouched.
it("cold open street keeps through-wall no-model bands back until the visitor acts", () => {
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(8, 8).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial());
  const routeGroup = new THREE.Group();
  const explorer = Object.create(Explorer.prototype) as Explorer;
  Object.assign(explorer, {
    previewNext: false, mode: "walk", routeGroup, renderer: { setOpaqueSort: vi.fn() }, avatarRig: { root: new THREE.Group() },
    ray: new THREE.Raycaster(), groundTargets: [floor], greyboxSegments: [], greyboxLegendVisible: false, routeStairCat: new THREE.Vector4(),
    coldOpenStreet: true, openingState: "active", openingOrigin: "poi:exit:1", openingClips: [], camera: new THREE.PerspectiveCamera(),
    cameraFocus: null, cameraSignFocus: null, poiGroup: new THREE.Group(), setCameraFocus: vi.fn(),
  });
  const veil = () => (explorer as unknown as { applyOpeningRouteVeil(): void }).applyOpeningRouteVeil();
  vi.stubGlobal("document", {
    createElement: () => ({ getContext: () => ({ clearRect() {}, fillRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {} }) }),
  });
  try {
    explorer.showRoute([-2, 0, 2].map((x, i) => ({ x, y: 0, z: 0, zKnown: true, stepIndex: i - 1, floorId: "B1", sceneGap: i === 2 ? true as const : undefined })));
    const band = routeGroup.getObjectByName("route-no-model") as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
    expect(band.material.depthTest).toBe(false);
    expect(band.visible, "hidden on the street opening shot").toBe(false);
    expect(routeGroup.getObjectByName("route-ribbon"), "the walking route itself stays").toBeTruthy();
    expect(routeGroup.userData.noModelRuns, "the no-model legend still counts the run").toBe(1);
    // Overview keeps its always-on-top look even if the opening shot still holds.
    Object.assign(explorer, { mode: "overview" }); veil();
    expect(band.visible).toBe(true);
    Object.assign(explorer, { mode: "walk" }); veil();
    expect(band.visible).toBe(false);
    // Any other opening hold (not the street cold open) is unchanged.
    Object.assign(explorer, { coldOpenStreet: false }); veil();
    expect(band.visible).toBe(true);
    Object.assign(explorer, { coldOpenStreet: true }); veil();
    // The first walk or guide releases the shot and brings the band back.
    explorer.setOpeningShot(null);
    expect(band.visible).toBe(true);
  } finally {
    vi.unstubAllGlobals();
    explorer.clearRoute();
    floor.geometry.dispose();
    floor.material.dispose();
  }
});
