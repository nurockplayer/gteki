import { readFileSync } from "node:fs";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { describe, expect, it, vi } from "vitest";
import { createRouter, routeBetween, routePolyline } from "@gteki/navigation";
import { WALKER_BODY, WALKER_SPEED } from "@gteki/scene-api";
import { clearWalkElevation, Explorer } from "./explorer.ts";
import { CAT_SCALE, ESCALATOR_SHOT, FOLLOW, FOLLOW_CAT, FOLLOW_CAT_NEXT, NO_SLOPE, SLOPE, catShoulder, descentAimDrop, followPose, type CameraHold } from "./followCamera.ts";
import { guidePaceSpans, type PaceSpan } from "./guidePace.ts";
import { cumulativeLengths, samplePolyline } from "./walker.ts";
import type { IdentityBoard } from "./identityBoards.ts";
import { castAll, explorerTargets } from "./raycast.ts";
import { loadGlbAvatar } from "./avatarGlb.ts";
import { CAT_AVATAR_HEIGHT_M } from "./avatarSelection.ts";
import { CAT_VERB_SECONDS } from "./catMeow.ts";
import { parseStationFiles } from "@gteki/schema";
import ikebukuroStation from "../../../../stations/ikebukuro/gteki/station.json";
import ikebukuroGraph from "../../../../stations/ikebukuro/gteki/graph.json";
import ikebukuroPois from "../../../../stations/ikebukuro/gteki/pois.json";
import { navmeshPaths as ikebukuroPaths, previewBundle as ikebukuroPreview } from "../../../../stations/ikebukuro/gteki/scene.ts";
import { planCentralWalk } from "../ui/centralWalk.ts";

/** Exercise the real camera wiring with CPU raycasts; no renderer or browser is constructed. */
function cameraStand() {
  const pos = new THREE.Vector3();
  const avatar = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.5, 0.7));
  avatar.position.y = 0.25;
  const camera = new THREE.PerspectiveCamera(50, 1, 0.05, 2000);
  const pose = followPose(new THREE.Vector3(0, 1.62, 0), 0, -0.12);
  camera.position.copy(pose.pivot).addScaledVector(pose.back, FOLLOW.defaultDistance);
  const state = {
    stairsFraming: { progress: 0, weight: 0 }, stairsLens: false, previewNext: false, escalatorProgress: 0, escalatorWeight: 0, escalatorAxis: new THREE.Vector3(0, 0, -1),
    pos, avatar, camera, slope: { ...NO_SLOPE }, slopeY: 0, firstPerson: false, mode: "walk",
    yaw: 0, guideYawRate: 0, pitch: -0.12, camDistance: FOLLOW.defaultDistance as number, boomRaise: 0, bodyRaiseHold: { seconds: 0, target: 0 },
    cameraTargets: [] as THREE.Object3D[], cameraSides: new Set<THREE.Object3D>(), blockerTargets: new Set<THREE.Object3D>(),
    ray: new THREE.Raycaster(), reducedMotion: false, squeezed: false,
    setFov: vi.fn(), avatarRig: { root: new THREE.Group(), setFade: vi.fn() },
    composer: { settings: { reflections: true }, setAvatarFade: vi.fn() },
    qaCamera: {} as CameraHold, qaCameraSnap: false, qaAvatarFade: null as number | null,
    boomActual: 0, cameraFade: 1, descentDrop: 0, fadeStale: false,
    guide: null as { s: number; spans: readonly PaceSpan[] } | null,
    // The station has no identity boards here, so guide starts never reframe the look.
    identityBoards: [] as IdentityBoard[], identityPlaced: false,
  };
  return Object.assign(Object.create(Explorer.prototype) as typeof state, state);
}

const place = (state: ReturnType<typeof cameraStand>, snap = false) => {
  (Explorer.prototype as unknown as { placeCamera(this: typeof state, dt: number, snap: boolean): void })
    .placeCamera.call(state, 1 / 60, snap);
};

const setTargets = (state: ReturnType<typeof cameraStand>, targets: THREE.Object3D[]) => {
  state.cameraTargets = targets;
  state.cameraSides = new Set(targets);
};

/** fitOverview on a 320x640 phone with a bottom panel (top 275.61) and a configurable top bar; returns where the box centre lands (CSS px y). */
function overviewCentreY(panelClass: string, w = 320, barHeight = 92): number {
  const rect = (l: number, t: number, ww: number, hh: number) => ({ left: l, top: t, right: l + ww, bottom: t + hh, width: ww, height: hh });
  const topbar = { getClientRects: () => [1], getBoundingClientRect: () => rect(0, 0, w, barHeight) };
  const panel = { classList: { contains: (c: string) => c === panelClass }, getClientRects: () => [1], getBoundingClientRect: () => rect(0, 275.61, w, 364.39) };
  const host = { getBoundingClientRect: () => rect(0, 0, w, 640), parentElement: { querySelector: (s: string) => (s === ".topbar" ? topbar : null) } };
  const camera = new THREE.PerspectiveCamera(60, w / 640, 0.1, 2000);
  const orbit = { target: new THREE.Vector3(), update: vi.fn() };
  const box = new THREE.Box3(new THREE.Vector3(-155, 25, -179), new THREE.Vector3(172, 36, 179));
  const state = Object.assign(Object.create(Explorer.prototype), {
    framed: box, framedPts: null, doorCloseUp: null, viewSize: { w, h: 640 }, host, panelEl: panel, creditEl: null, sheetEl: null, minimapEl: null, mode: "overview", camera, orbit,
  });
  (Explorer.prototype as unknown as { fitOverview(this: object): void }).fitOverview.call(state);
  camera.lookAt(orbit.target);
  camera.updateMatrixWorld(true);
  camera.updateProjectionMatrix();
  return (1 - box.getCenter(new THREE.Vector3()).project(camera).y) * 320;
}

describe("fitOverview under the top bar", () => {
  it("moves a phone's overview down only for the open station-levels panel", () => {
    expect(overviewCentreY("station-levels")).toBeGreaterThan(overviewCentreY("search-panel") + 20);
  });

  it("fits below a wrapped preview switch when the available band is just under half, but rejects unusable space", () => {
    expect(overviewCentreY("station-levels", 320, 134)).toBeGreaterThan(overviewCentreY("station-levels") + 10);
    expect(overviewCentreY("station-levels", 320, 180)).toBeCloseTo(overviewCentreY("search-panel"), 6);
  });

  it("leaves a desktop-width station-levels panel on the ordinary free area", () => {
    expect(overviewCentreY("station-levels", 1200)).toBeCloseTo(overviewCentreY("search-panel", 1200), 6);
  });
});

const pocket = () => {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1.05, 32, 24), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  mesh.position.copy(followPose(new THREE.Vector3(0, 1.62, 0), 0, -0.12).pivot);
  mesh.updateMatrixWorld(true);
  return mesh;
};

it("keeps the cat's spine and two paws clear of the Exit 1 landing and nosing on phone at 1.21 s", async () => {
  const { loadShinjukuBundle } = await import("../../../../stations/shinjuku/data/bundle.ts");
  const { assembleScene } = await import("../../../../stations/shinjuku/gteki/scene.ts");
  const { withCanvasStub } = await import("../../../../stations/shinjuku/test/helpers/scene-digest.ts");
  const { bundle } = loadShinjukuBundle();
  const station = withCanvasStub(() => assembleScene({ THREE, bundle, quality: "low", previewNext: true } as never));
  try {
    station.root.updateMatrixWorld(true);
    const occluders = station.cameraBlockers!.filter(mesh => mesh instanceof THREE.Mesh &&
      (mesh.name === "walkable" || (!Array.isArray(mesh.material) && mesh.material.name === "mat.nosing")));
    const state = Object.assign(cameraStand(), {
      catAvatar: true, previewNext: true, mode: "guide", openingState: "ended", arrivalState: "waiting",
      station: { key: "shinjuku", bundle }, camDistance: CAT_SCALE.distance, pitch: CAT_SCALE.pitch,
      setFov: Explorer.prototype["setFov"], catVerbPhone: { matches: true },
    });
    state.camera.aspect = 412 / 839;
    state.camera.near = 0.1;
    state.camera.fov = CAT_SCALE.opening.phone.fov;
    state.camera.updateProjectionMatrix();
    // Renderer-space route pose and joint positions from the #1908 phone replay (2026-12-04 09:41 JST).
    const start = new THREE.Vector3(-59.9, 0, -211.96);
    state.pos.set(-59.800995, -0.355025, -210.969154);
    const s = 1.0875;
    state.yaw = Math.atan2(-0.1, -1);
    state.guide = Object.assign({ s, spans: [{ fromS: 0, toS: s, maxMps: 0.9, scales: true, mode: "stairs" as const }] }, {
      pts: [start, state.pos.clone()], cum: [0, s], routeNodes: ["n:a06f3d191885497bac197b666c4daef9"],
    });
    setTargets(state, occluders);
    place(state, true);
    state.camera.updateMatrixWorld();
    const rays = new THREE.Raycaster();
    const hidden = Object.entries({
      spine: new THREE.Vector3(-59.786711, -0.231698, -210.847419),
      forepaw: new THREE.Vector3(-59.752010, -0.438245, -210.749509),
      hindpaw: new THREE.Vector3(-59.788389, -0.303670, -211.047932),
    }).flatMap(([joint, point]) => {
      const toward = point.clone().sub(state.camera.position);
      rays.set(state.camera.position, toward.clone().normalize());
      rays.near = state.camera.near;
      rays.far = toward.length();
      const hit = castAll(rays, occluders)[0];
      return hit ? [`${joint}: ${hit.object.name || ((hit.object as THREE.Mesh).material as THREE.Material).name}`] : [];
    });
    expect(hidden).toEqual([]);
  } finally {
    station.dispose();
  }
}, 30_000);

describe("Explorer follow camera wiring", () => {
  it("chooses the highest full-length free-walk elevation before a blocker", () => {
    const obstacle = new THREE.Mesh(new THREE.BoxGeometry(2, 0.7, 0.2), new THREE.MeshBasicMaterial());
    obstacle.position.set(0, 0.6, 1);
    obstacle.updateMatrixWorld(true);
    const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(), 0, 2.4);
    const clear = (angle: number) => {
      ray.set(new THREE.Vector3(), new THREE.Vector3(0, Math.sin(angle), Math.cos(angle)));
      return ray.intersectObject(obstacle).length === 0;
    };
    const elevation = clearWalkElevation(0, 0.6, clear);
    expect(elevation).toBeGreaterThan(0);
    expect(elevation).toBeLessThan(0.6);
    expect(clear(elevation)).toBe(true);
    expect(clear(elevation + 1e-5)).toBe(false);
  });
  it("keeps modelled stair supports underfoot while the visible stairs block the camera", () => {
    const support = new THREE.Mesh(new THREE.PlaneGeometry(10, 10).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ visible: false }));
    support.userData.gtekiStairWalkSupport = true;
    support.userData.gteki_role = "walkable";
    const floor = new THREE.Mesh(support.geometry, support.material);
    const stairs = new THREE.Mesh(new THREE.BoxGeometry(10, 0.2, 10), new THREE.MeshBasicMaterial());
    stairs.position.y = -0.1;
    stairs.userData.gtekiCameraTargetOnly = true;
    stairs.updateMatrixWorld(true);
    const targets = explorerTargets([support, floor], [], [stairs, support]);
    expect(targets.ground).toContain(support);
    expect(targets.sky).toContain(support);
    expect(targets.camera).toEqual([floor, stairs]);
    expect(targets.blockers.has(support)).toBe(false);
    expect(support.userData.gteki_role).toBe("walkable");
    const state = cameraStand();
    state.cameraTargets = targets.camera;
    state.cameraSides = new Set(targets.camera);
    place(state, true);
    expect(state.camera.position.y).toBeGreaterThanOrEqual(0);
  });
  it.each(["flat", "stairs", "default escalator", "next escalator"])("checks body casts on %s", (mode) => {
    const state = Object.assign(cameraStand(), { catAvatar: true, previewNext: mode === "next escalator", escalatorProgress: mode === "next escalator" ? 1 : 0 });
    if (mode === "stairs" || mode === "default escalator") {
      state.mode = "guide";
      state.guide = { s: 1, spans: [{ fromS: 0, toS: 10, maxMps: 0.9, scales: true, mode: mode === "stairs" ? "stairs" : "escalator" }] };
      Object.assign(state.guide, { pts: [new THREE.Vector3(), new THREE.Vector3(0, -4, -20)], cum: [0, Math.sqrt(416)] });
    }
    const target = new THREE.Mesh(new THREE.PlaneGeometry(1, 1));
    target.position.set(100, 100, 100);
    target.updateMatrixWorld(true);
    setTargets(state, [target]);
    const casts = vi.spyOn(state.ray, "set");
    place(state);
    // The preview sweeps the centre and bottom of the lens. Default stairs also select a pitch.
    expect(casts).toHaveBeenCalledTimes(mode === "next escalator" ? 2 : mode === "stairs" ? 7 : 4);
    if (mode === "next escalator") expect(state.escalatorWeight).toBeGreaterThan(0);
  });
  it.each([false, true].flatMap((floor) => [
    { motion: "walk", speed: 1.4, turn: 0, floor },
    { motion: "run", speed: WALKER_SPEED.runMps, turn: 0, floor },
    { motion: "walk with steady yaw", speed: 1.4, turn: 0.3, floor },
  ]))("keeps the boom steady for 10 seconds of $motion with floor=$floor", ({ speed, turn, floor, motion }) => {
    const state = cameraStand();
    if (floor) {
      const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial());
      ground.position.y = -0.01;
      ground.updateMatrixWorld(true);
      setTargets(state, [ground]);
    }
    place(state, true);
    const steady: number[] = [];
    for (let frame = 1; frame <= 600; frame++) {
      state.yaw += turn / 60;
      state.pos.x -= Math.sin(state.yaw) * speed / 60;
      state.pos.z -= Math.cos(state.yaw) * speed / 60;
      place(state);
      // Check every frame, including startup: locomotion must never accumulate boom length.
      expect(state.boomActual).toBeLessThanOrEqual(FOLLOW.defaultDistance + 1e-9);
      expect(Math.abs(state.boomActual - FOLLOW.defaultDistance)).toBeLessThan(0.05);
      if (frame >= 120) steady.push(state.boomActual);
    }
    expect(Math.max(...steady) - Math.min(...steady)).toBeLessThan(0.001);
    console.info(`${motion}, floor=${floor}: steady boom ${Math.min(...steady).toFixed(6)}..${Math.max(...steady).toFixed(6)} m; at 10 s ${state.boomActual.toFixed(6)} m`);
  });

  it("ramps the rendered avatar fade after an occluder appears and remains on its near side", () => {
    const state = cameraStand();
    place(state, true);
    setTargets(state, [pocket()]);
    const pivot = followPose(new THREE.Vector3(0, 1.62, 0), 0, -0.12).pivot;
    let distance = state.camera.position.distanceTo(pivot);
    let fade = 1;
    let rampFrames = 0;
    for (let i = 0; i < 60; i++) {
      place(state);
      const next = state.camera.position.distanceTo(pivot);
      const nextFade = state.avatarRig.setFade.mock.lastCall![0] as number;
      expect(next).toBeLessThanOrEqual(distance + 1e-9);
      expect(next).toBeLessThan(1.05 - state.camera.near);
      expect(nextFade).toBeLessThanOrEqual(fade + 1e-9);
      if (nextFade < fade - 1e-9) rampFrames++;
      expect(state.composer.setAvatarFade.mock.lastCall![1]).toBe(nextFade);
      distance = next;
      fade = nextFade;
    }
    expect(rampFrames).toBeGreaterThanOrEqual(3);
    expect(fade).toBeLessThan(1);
    expect(distance).toBeLessThanOrEqual(1.05 - FOLLOW.clearance + 1e-9);
  });

  it.each(["placement", "reduced motion"])("snaps the boom for %s", (reason) => {
    const state = cameraStand();
    setTargets(state, [pocket()]);
    state.reducedMotion = reason === "reduced motion";
    place(state, reason === "placement");
    const first = state.camera.position.clone();
    place(state);
    expect(state.camera.position.distanceTo(first)).toBeLessThan(1e-9);
  });
});

const qa = (state: ReturnType<typeof cameraStand>) => state as unknown as Explorer;
const wall = (z: number, side: THREE.Side = THREE.DoubleSide) => {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshBasicMaterial({ side }));
  mesh.position.z = z;
  mesh.updateMatrixWorld(true);
  return mesh;
};

describe("Explorer wall fallback and QA controls", () => {
  it.each([THREE.FrontSide, THREE.BackSide, THREE.DoubleSide])("stays on the avatar side of a wall below the minimum, with material side %s", (side) => {
    const state = cameraStand();
    setTargets(state, [wall(0.2, side)]);
    place(state, true);
    expect(state.camera.position.z).toBeLessThanOrEqual(0.2 - state.camera.near - FOLLOW.nearEpsilon);
    expect(state.boomActual).toBeLessThan(FOLLOW.minDistance);
    expect(state.cameraFade).toBe(FOLLOW.fadeMin);
    expect(state.camera.position.toArray().every(Number.isFinite)).toBe(true);
    expect((state.cameraTargets[0] as THREE.Mesh).material).toHaveProperty("side", side);
  });

  it("checks the interpolated camera direction when yaw sweeps across a wall", () => {
    const state = cameraStand();
    setTargets(state, [wall(0.8)]);
    state.yaw = Math.PI / 2; // Solved boom is parallel to the wall; interpolated old position crosses it.
    place(state);
    expect(state.camera.position.z).toBeLessThan(0.8 - state.camera.near);
  });

  it("moves to the solved raise immediately while walking past a slab lip", () => {
    const state = cameraStand();
    const lip = new THREE.Mesh(new THREE.BoxGeometry(10, 1.97, 0.2), new THREE.MeshBasicMaterial());
    lip.position.set(0, 1.97 / 2, 0.6);
    lip.updateMatrixWorld(true);
    setTargets(state, [lip]);
    place(state);
    expect(state.boomRaise).toBeGreaterThan(0);
    expect(state.camera.position.y).toBeGreaterThan(1.97);
    expect(state.boomActual).toBeGreaterThanOrEqual(FOLLOW.comfortDistance);
  });

  it("damps a wall-clearing raise when a band still caps the boom at 0.5 m", () => {
    const state = cameraStand();
    const pose = followPose(new THREE.Vector3(0, 1.62, 0), state.yaw, state.pitch);
    const band = new THREE.Mesh(new THREE.SphereGeometry(0.8, 64, 48), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    band.position.copy(pose.pivot);
    band.userData.stairwellBandFaceStart = 0;
    band.updateMatrixWorld(true);
    const lip = new THREE.Mesh(new THREE.BoxGeometry(10, 2.07, 0.2), new THREE.MeshBasicMaterial());
    lip.position.set(0, 2.07 / 2, 1.0);
    lip.updateMatrixWorld(true);
    state.camera.position.copy(pose.pivot).addScaledVector(pose.back, 0.5);
    state.boomActual = 0.5;
    setTargets(state, [band, lip]);
    const lerp = vi.spyOn(state.camera.position, "lerp");
    place(state);
    expect(state.boomRaise).toBeGreaterThan(0);
    expect(state.boomActual).toBeCloseTo(0.5, 2);
    expect(lerp.mock.lastCall![1]).toBeCloseTo(1 - Math.exp(-10 / 60), 12);
  });

  it("limits fade recovery when a raised boom clears a squeeze in one frame", () => {
    const state = cameraStand();
    setTargets(state, [pocket()]);
    place(state, true);
    const fade = state.cameraFade;
    expect(fade).toBeLessThan(1);
    expect(state.boomActual).toBeLessThan(FOLLOW.fadeStart);

    const lip = new THREE.Mesh(new THREE.BoxGeometry(10, 1.97, 0.2), new THREE.MeshBasicMaterial());
    lip.position.set(0, 1.97 / 2, 0.6);
    lip.updateMatrixWorld(true);
    setTargets(state, [lip]);
    place(state);
    expect(state.boomRaise).toBeGreaterThan(0);
    expect(state.boomActual).toBeGreaterThanOrEqual(FOLLOW.comfortDistance);
    expect(state.cameraFade).toBeGreaterThan(fade);
    expect(state.cameraFade - fade).toBeLessThanOrEqual(FOLLOW.fadeRecoverPerS / 60 + 1e-12);
    expect(state.avatarRig.setFade.mock.lastCall).toEqual([state.cameraFade]);
    expect(state.composer.setAvatarFade.mock.lastCall).toEqual([state.avatarRig.root, state.cameraFade]);
  });

  it.each(["placement", "reduced motion", "QA camera cut", "resuming after the overview"])("snaps fade recovery for %s", (reason) => {
    const state = cameraStand();
    setTargets(state, [pocket()]);
    place(state, true);
    expect(state.cameraFade).toBeLessThan(1);
    setTargets(state, []);
    state.reducedMotion = reason === "reduced motion";
    if (reason === "QA camera cut") qa(state).setCamera({ distance: FOLLOW.defaultDistance });
    state.fadeStale = reason === "resuming after the overview";
    place(state, reason === "placement");
    expect(state.cameraFade).toBe(1);
    expect(state.avatarRig.setFade.mock.lastCall).toEqual([1]);
    expect(state.composer.setAvatarFade.mock.lastCall).toEqual([state.avatarRig.root, 1]);
    expect(state.fadeStale).toBe(false);
  });

  it("keeps streaming Seibu B1 at the walker's position while the first-person cat is hidden", () => {
    const setCameraFocus = vi.fn();
    const state = Object.assign(cameraStand(), {
      previewNext: true, catAvatar: true, firstPerson: true, stationScene: { setCameraFocus },
    });
    state.avatar.visible = false;
    state.pos.set(22.9055, 27.7, 89);
    place(state, true);
    state.pos.z += 1;
    place(state);
    expect(setCameraFocus.mock.calls.map(call => call[3].toArray())).toEqual([
      [22.9055, 27.7, 89], [22.9055, 27.7, 90],
    ]);
    expect(setCameraFocus.mock.lastCall![0]).toBeNull();
  });

  it("fades immediately on entry to first person", () => {
    const state = cameraStand();
    place(state, true);
    state.firstPerson = true;
    place(state);
    expect(state.cameraFade).toBe(FOLLOW.fadeMin);
    expect(state.avatarRig.setFade.mock.lastCall).toEqual([FOLLOW.fadeMin]);
    expect(state.composer.setAvatarFade.mock.lastCall).toEqual([state.avatarRig.root, FOLLOW.fadeMin]);
  });

  it("leaves ordinary controls alone until called, holds the requested pose, then releases it", () => {
    const state = cameraStand();
    state.yaw = 0.4;
    place(state, true);
    expect(state.yaw).toBe(0.4);
    qa(state).setCamera({ yaw: 1, pitch: -0.5, distance: 2 });
    place(state);
    const held = state.camera.position.clone();
    state.yaw = -1; // Guide steering or pointer input between frames.
    state.pitch = 0.2;
    state.camDistance = 5;
    place(state);
    expect(state.camera.position.distanceTo(held)).toBeLessThan(1e-9);
    expect(qa(state).cameraInfo()).toEqual({
      lock: 0, fov: 50, far: 2000, slopeOn: false, boomWanted: 2, boomActual: 2,
      raise: 0, pitch: -0.5, yaw: 1, avatarFade: 1, reflections: true, mode: "walk",
    });
    qa(state).setCamera(null);
    state.yaw = 0.6;
    place(state);
    expect(state.yaw).toBe(0.6);
  });

  it("holds the same fade in the body and postprocessing and releases immediately", () => {
    const state = cameraStand();
    place(state, true);
    qa(state).holdAvatarFade(0.5);
    place(state);
    expect(qa(state).cameraInfo().avatarFade).toBe(0.5);
    expect(state.avatarRig.setFade.mock.lastCall).toEqual([0.5]);
    expect(state.composer.setAvatarFade.mock.lastCall).toEqual([state.avatarRig.root, 0.5]);
    qa(state).holdAvatarFade(null);
    expect(qa(state).cameraInfo().avatarFade).toBe(1);
    expect(state.avatarRig.setFade.mock.lastCall).toEqual([1]);
  });

  it("reports reflections only when the postprocessing pass is active", () => {
    const state = cameraStand();
    expect(qa(state).cameraInfo().reflections).toBe(true);
    state.composer.settings.reflections = false;
    expect(qa(state).cameraInfo().reflections).toBe(false);
    Object.assign(state, { composer: null }); // Low quality has no composer.
    expect(qa(state).cameraInfo().reflections).toBe(false);
  });
});

describe("Explorer placement snapping", () => {
  it.each([0, 9])("replaces stale boom length %s on placement and keeps it on the next frame", (stale) => {
    const state = cameraStand();
    state.boomActual = stale;
    state.pos.set(100, 5, -100);
    state.camera.position.set(-50, 20, 50);
    place(state, true);
    expect(state.boomActual).toBeCloseTo(FOLLOW.defaultDistance, 9);
    place(state);
    expect(state.boomActual).toBeCloseTo(FOLLOW.defaultDistance, 9);
  });

  it("eases the lens through a teleport placement and snaps it only for a pinned QA camera", () => {
    const state = cameraStand();
    state.setFov.mockImplementation((...args: unknown[]) => {
      (Explorer.prototype as unknown as { setFov(target: number, snap: boolean, dt: number): void })
        .setFov.apply(state, args as [number, boolean, number]);
    });
    state.camera.fov = 60; // Start guide left the overview lens.
    place(state, true);
    expect(state.camera.fov).toBeGreaterThan(50);
    expect(state.camera.fov).toBeLessThan(60);
    for (let frame = 0; frame < 120; frame++) place(state);
    expect(state.camera.fov).toBe(50);
    state.camera.fov = 60;
    qa(state).setCamera({ yaw: 0 });
    place(state);
    expect(state.camera.fov).toBe(50);
    qa(state).setCamera(null);
  });

  it("marks guide starts, seeks and restarts for the same solved camera snap", () => {
    const state = Object.assign(cameraStand(), { mode: "guide", lastAvatarPos: new THREE.Vector3(), teleported: false, bodyYaw: 0 });
    const route = [0, 2].map((x, i) => ({ x, y: 0, z: 0, zKnown: true, stepIndex: i, floorId: "b1" }));
    qa(state).startGuide(route);
    expect(state.teleported).toBe(true);
    state.teleported = false;
    qa(state).seekGuide(1);
    expect(state.teleported).toBe(true);
    expect(state.pos.x).toBe(1);
    state.camera.position.set(50, 50, 50);
    place(state, state.teleported);
    expect(state.boomActual).toBeCloseTo(FOLLOW.defaultDistance);
    state.teleported = false;
    qa(state).startGuide(route);
    expect(state.teleported).toBe(true);
    expect(state.pos.x).toBe(0);
    place(state, state.teleported);
    expect(state.boomActual).toBeCloseTo(FOLLOW.defaultDistance);
  });
});

describe("Explorer descending framing", () => {
  it.each([0.5, Math.tan(Math.PI / 6)].flatMap((grade) => [-0.12, 0.2].map((pitch) => ({ grade, pitch }))))("keeps feet above the bottom eight percent at 60 degrees, descending at grade=$grade, pitch=$pitch", ({ grade, pitch }) => {
    const state = cameraStand();
    state.pitch = pitch;
    // Run the real FOV transition as well as the camera placement, without a renderer.
    state.setFov.mockImplementation((...args: unknown[]) => {
      (Explorer.prototype as unknown as { setFov(target: number, snap: boolean, dt: number): void })
        .setFov.apply(state, args as [number, boolean, number]);
    });
    place(state, true);
    const runMps = 0.9 / Math.hypot(1, grade);
    for (let frame = 0; frame < 120; frame++) {
      state.pos.z -= runMps / 60;
      state.pos.y -= runMps * grade / 60;
      place(state);
    }
    expect(state.camera.fov).toBe(60);
    state.camera.updateMatrixWorld(true);
    const footY = state.pos.clone().project(state.camera).y;
    // Negative control: the unchanged boom with the original pure aim target. At an upward-looking
    // pitch it reproduces the reported crop; the default pitch already clears -0.84 before the fix.
    const original = state.camera.clone();
    original.lookAt(followPose(state.pos.clone().add(new THREE.Vector3(0, WALKER_BODY.eyeM, 0)), state.yaw, pitch).target);
    original.updateMatrixWorld(true);
    const beforeY = state.pos.clone().project(original).y;
    process.stdout.write(`descending grade=${grade.toFixed(6)}, pitch=${pitch}: foot NDC ${beforeY.toFixed(6)} -> ${footY.toFixed(6)}\n`);
    if (pitch > 0) expect(beforeY).toBeLessThan(-0.84);
    expect(footY).toBeGreaterThan(-0.84);
    expect(footY).toBeGreaterThan(beforeY);
  });

  it.each([0, 0.5])("preserves the pure pose on level/up-stairs at grade=%s", (grade) => {
    const state = cameraStand();
    state.reducedMotion = true; // Compare the solved pose directly, without positional damping.
    for (let frame = 0; frame < 120; frame++) {
      state.pos.z -= 0.9 / 60;
      state.pos.y += grade * 0.9 / 60;
      place(state);
      const pose = followPose(state.pos.clone().add(new THREE.Vector3(0, WALKER_BODY.eyeM, 0)), state.yaw, state.pitch);
      const expected = new THREE.PerspectiveCamera();
      expected.position.copy(pose.pivot).addScaledVector(pose.back, FOLLOW.defaultDistance);
      expected.lookAt(pose.target);
      expect(state.descentDrop).toBe(0);
      expect(state.camera.position.distanceTo(expected.position)).toBeLessThan(1e-12);
      expect(state.camera.quaternion.angleTo(expected.quaternion)).toBeLessThan(1e-7);
    }
  });

  it("eases descending aim in and out, and snaps for reduced motion and placements", () => {
    const state = cameraStand();
    place(state, true);
    for (let frame = 0; frame < 30; frame++) {
      state.pos.y -= 0.4 / 60;
      place(state);
    }
    expect(state.descentDrop).toBeGreaterThan(0);
    expect(state.descentDrop).toBeLessThan(descentAimDrop(state.slope));
    state.reducedMotion = true;
    state.pos.y -= 0.4 / 60;
    place(state);
    expect(state.descentDrop).toBe(descentAimDrop(state.slope));
    state.reducedMotion = false;
    const descending = state.descentDrop;
    for (let frame = 0; frame < 30; frame++) place(state);
    expect(state.descentDrop).toBeGreaterThan(0);
    expect(state.descentDrop).toBeLessThan(descending);
    for (let frame = 0; frame < 90; frame++) place(state);
    expect(state.descentDrop).toBe(0);
    state.descentDrop = descending;
    place(state, true);
    expect(state.descentDrop).toBe(0);
    expect(state.slope).toEqual(NO_SLOPE);
  });
});

describe("default cat stair framing", () => {
  it.each([1.6, 0.7])("keeps stair framing across a 1.5 m landing at aspect %s", (aspect) => {
    const state = Object.assign(cameraStand(), { catAvatar: true, mode: "guide", camDistance: FOLLOW_CAT.distance, pitch: FOLLOW_CAT.pitch });
    state.camera.aspect = aspect;
    // The first flight also contains a 1.2 m flat between descending segments.
    const pts = [new THREE.Vector3(), new THREE.Vector3(0, -0.5, -1), new THREE.Vector3(0, -0.5, -2.2),
      new THREE.Vector3(0, -2, -5.2), new THREE.Vector3(0, -2, -6.7), new THREE.Vector3(0, -4, -10.7)];
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1]! + pts[i]!.distanceTo(pts[i - 1]!));
    const spans: PaceSpan[] = [1, 2, 3, 5].map(i => ({ fromS: cum[i - 1]!, toS: cum[i]!, maxMps: 0.9, scales: true, mode: "stairs" }));
    state.guide = { s: 0, spans };
    Object.assign(state.guide, { pts, cum });
    for (const s of [cum[1]! + 0.6, cum[3]! + 0.75, cum[4]! + 1]) {
      state.guide.s = s;
      const p = samplePolyline(pts, cum, s);
      state.pos.set(p.x, p.y, p.z);
      state.avatar.position.copy(state.pos).y += 0.25;
      place(state, true);
      expect(state.stairsLens).toBe(true);
      expect(state.stairsFraming.weight).toBe(1);
      expect(state.setFov.mock.lastCall?.[0]).toBe(aspect >= 1 ? 55 : 65);
      const centre = state.pos.clone().add(new THREE.Vector3(0, 0.25, 0));
      const offset = state.camera.position.clone().sub(centre);
      expect(Math.atan2(offset.y, Math.hypot(offset.x, offset.z))).toBeGreaterThanOrEqual(Math.atan(0.5) + THREE.MathUtils.degToRad(8) - 1e-7);
    }
  });

  it.each([1.6, 0.7])("uses D2 framing on guide stairs at aspect %s", (aspect) => {
    const state = Object.assign(cameraStand(), { catAvatar: true, mode: "guide", camDistance: FOLLOW_CAT.distance, pitch: FOLLOW_CAT.pitch });
    state.camera.aspect = aspect;
    state.guide = { s: 1, spans: [{ fromS: 0, toS: 10, maxMps: 0.9, scales: true, mode: "stairs" }] };
    const axis = new THREE.Vector3(0, 4, -20).normalize();
    Object.assign(state.guide, { pts: [new THREE.Vector3(), axis.clone().multiplyScalar(20)], cum: [0, 20] });
    for (let i = 0; i < 120; i++) place(state);
    const pose = followPose(new THREE.Vector3(0, FOLLOW_CAT.pivotY, 0), 0, FOLLOW_CAT.pitch, 0.2 * Math.min(1, aspect), 0.218, 0);
    expect(state.camera.position.distanceTo(pose.pivot.clone().addScaledVector(pose.back, aspect >= 1 ? 2.25 : 2.4))).toBeLessThan(0.001);
    expect(state.camDistance).toBe(1.9);
    expect(state.setFov.mock.lastCall?.[0]).toBe(aspect >= 1 ? 55 : 65);
  });

  it.each([["shinjuku", 50], ["ikebukuro", 55]])("uses waist-level walk framing and skips default body-clearance casts in %s", (key, fov) => {
    const state = Object.assign(cameraStand(), { station: { key }, catAvatar: true, camDistance: 1.9, pitch: -0.069 });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40).rotateX(-Math.PI / 2));
    floor.position.y = -0.01;
    floor.updateMatrixWorld(true);
    setTargets(state, [floor]);
    const casts = vi.spyOn(state.ray, "set");
    place(state, true);
    // Includes the final boom collision cast, with no default body-clearance casts.
    expect(casts).toHaveBeenCalledTimes(4);
    expect(state.camera.position.x).toBeCloseTo(0.2, 10);
    expect(state.camera.position.y).toBeCloseTo(0.945918113, 8);
    expect(state.camera.position.z).toBeCloseTo(1.860394369, 8);
    expect(state.camera.getWorldDirection(new THREE.Vector3()).y).toBeCloseTo(-0.10608480954658735, 10);
    expect(state.setFov.mock.lastCall?.[0]).toBe(fov);
  });

  it.each([1.6, 0.7].flatMap(aspect => [0.2, 0.5, Math.tan(Math.PI / 6)].map(grade => ({ aspect, grade }))))(
    "clears descending tread nosings by slope + 8 degrees at aspect=$aspect, grade=$grade", ({ aspect, grade }) => {
      const state = Object.assign(cameraStand(), { catAvatar: true, mode: "guide", camDistance: FOLLOW_CAT.distance, pitch: FOLLOW_CAT.pitch });
      state.camera.aspect = aspect;
      state.guide = { s: 1, spans: [{ fromS: 0, toS: 10, maxMps: 0.9, scales: true, mode: "stairs" }] };
      Object.assign(state.guide, { pts: [new THREE.Vector3(), new THREE.Vector3(0, -20 * grade, -20)], cum: [0, Math.hypot(20, 20 * grade)] });
      for (let i = 0; i < 120; i++) {
        place(state);
        const offset = state.camera.position.clone().sub(new THREE.Vector3(0, 0.25, 0));
        expect(Math.atan2(offset.y, Math.hypot(offset.x, offset.z))).toBeGreaterThanOrEqual(Math.atan(grade) + THREE.MathUtils.degToRad(8) - 1e-7);
      }
      const pivot = new THREE.Vector3(0.2 * Math.min(1, aspect), FOLLOW_CAT.pivotY, 0);
      expect(state.camera.position.distanceTo(pivot)).toBeCloseTo(aspect >= 1 ? 2.25 : 2.4, 3);
      if (aspect >= 1 && grade >= 0.5) {
        state.camera.updateMatrixWorld(true);
        const feet = (1 - state.pos.clone().project(state.camera).y) / 2;
        expect(feet).toBeGreaterThanOrEqual(0.80);
        expect(feet).toBeLessThanOrEqual(0.86);
      }
    });

  it.each([1.6, 0.7])("leaves a QA-pinned stair distance unscaled at aspect %s", (aspect) => {
    const state = Object.assign(cameraStand(), { catAvatar: true, mode: "guide", camDistance: FOLLOW_CAT.distance, pitch: FOLLOW_CAT.pitch });
    state.camera.aspect = aspect;
    state.guide = { s: 1, spans: [{ fromS: 0, toS: 10, maxMps: 0.9, scales: true, mode: "stairs" }] };
    Object.assign(state.guide, { pts: [new THREE.Vector3(), new THREE.Vector3(0, -4, -20)], cum: [0, Math.sqrt(416)] });
    place(state, true);
    qa(state).setCamera({ distance: 3 });
    place(state);
    expect(state.boomActual).toBeCloseTo(3, 10);
    expect(state.stairsLens).toBe(false);
    const pose = followPose(new THREE.Vector3(0, FOLLOW_CAT.pivotY, 0), 0, FOLLOW_CAT.pitch, 0.2 * Math.min(1, aspect), FOLLOW_CAT.lift, 0);
    expect(state.camera.position.distanceTo(pose.pivot.clone().addScaledVector(pose.back, 3))).toBeLessThan(1e-9);
  });

  it.each([1.6, 0.7])("releases descending stair aim without a one-frame snap at aspect %s", (aspect) => {
    const state = Object.assign(cameraStand(), { catAvatar: true, mode: "guide", camDistance: FOLLOW_CAT.distance, pitch: FOLLOW_CAT.pitch });
    state.camera.aspect = aspect;
    state.guide = { s: 1, spans: [{ fromS: 0, toS: 10, maxMps: 0.9, scales: true, mode: "stairs" }] };
    Object.assign(state.guide, { pts: [new THREE.Vector3(), new THREE.Vector3(0, -10, -20)], cum: [0, Math.sqrt(500)] });
    for (let i = 0; i < 120; i++) place(state);
    state.guide.s = 12.4; // The boom has cleared the stairs and its landing carry-over.
    for (let i = 0; i < 180; i++) {
      const before = state.camera.quaternion.clone();
      place(state);
      expect(THREE.MathUtils.radToDeg(before.angleTo(state.camera.quaternion))).toBeLessThanOrEqual(3);
    }
    const pose = followPose(new THREE.Vector3(0, FOLLOW_CAT.pivotY, 0), 0, FOLLOW_CAT.pitch, 0.2 * Math.min(1, aspect), FOLLOW_CAT.lift, FOLLOW_CAT.drop);
    const expected = new THREE.PerspectiveCamera();
    expected.position.copy(pose.pivot).addScaledVector(pose.back, FOLLOW_CAT.distance);
    expected.lookAt(pose.target);
    expect(state.camera.quaternion.angleTo(expected.quaternion)).toBeLessThan(1e-7);
  });

  it.each(["flat", "free walk", "escalator"])("uses waist-level %s framing", (mode) => {
    const state = Object.assign(cameraStand(), { catAvatar: true, mode: mode === "free walk" ? "walk" : "guide", camDistance: 1.9, pitch: -0.069 });
    const spanMode = mode === "escalator" ? "escalator" : "walk";
    state.guide = { s: 1, spans: [{ fromS: 0, toS: 10, maxMps: 0.9, scales: true, mode: spanMode }] };
    for (let i = 0; i < 120; i++) place(state);
    const pose = followPose(new THREE.Vector3(0, 0.56, 0), 0, -0.069, 0.2, 0.138, 0);
    expect(state.camera.position.distanceTo(pose.pivot.clone().addScaledVector(pose.back, 1.9))).toBeLessThan(0.001);
    expect(state.setFov.mock.lastCall?.[0]).toBe(mode === "escalator" ? 60 : 50);
  });

  it.each([1.6, 0.7])("eases view direction and lens on stairs at aspect %s", (aspect) => {
    const state = Object.assign(cameraStand(), { catAvatar: true, mode: "guide", camDistance: FOLLOW_CAT.distance, pitch: FOLLOW_CAT.pitch });
    state.guide = { s: 13, spans: [{ fromS: 0, toS: 10, maxMps: 0.9, scales: true, mode: "stairs" }] };
    Object.assign(state.guide, { pts: [new THREE.Vector3(), new THREE.Vector3(0, 4, -20)], cum: [0, Math.sqrt(416)] });
    state.camera.aspect = aspect;
    const stairFov = aspect >= 1 ? 55 : 65;
    state.setFov.mockImplementation((...args: unknown[]) => {
      (Explorer.prototype as unknown as { setFov(target: number, snap: boolean, dt: number): void }).setFov.apply(state, args as [number, boolean, number]);
    });
    place(state, true);
    for (const s of [1, 13]) {
      state.guide.s = s;
      for (let i = 0; i < 180; i++) {
        const before = state.camera.quaternion.clone(), fov = state.camera.fov;
        place(state);
        expect(THREE.MathUtils.radToDeg(before.angleTo(state.camera.quaternion))).toBeLessThanOrEqual(3);
        const target = s === 1 ? stairFov : state.slope.on ? 60 : 50;
        expect(state.setFov.mock.lastCall?.[0]).toBe(target);
        expect(Math.abs(state.camera.fov - target)).toBeLessThanOrEqual(Math.abs(fov - target) + 1e-9);
        expect(state.camera.fov).toBeLessThanOrEqual(Math.max(60, stairFov));
        expect(state.stairsLens).toBe(s === 1);
      }
      expect(state.camera.fov).toBe(s === 1 ? stairFov : 50);
    }
  });
});

describe("Explorer free-walk stair descent", () => {
  const walkStand = () => Object.assign(cameraStand(), {
    previewNext: true, catAvatar: true, camDistance: CAT_SCALE.distance, pitch: CAT_SCALE.pitch, yaw: 0.7,
  });

  it("keeps the walking shoulder angle and lifts smoothly as downhill speed builds", () => {
    const state = walkStand();
    place(state, true);
    const forward = new THREE.Vector3(-Math.sin(state.yaw), 0, -Math.cos(state.yaw));
    const level = state.camera.position.clone().sub(state.pos);
    let height = level.y;
    for (let frame = 0; frame < 15; frame++) {
      state.pos.y -= 0.01;
      place(state);
      const offset = state.camera.position.clone().sub(state.pos);
      expect(offset.dot(forward)).toBeLessThan(0);
      expect(Math.atan2(offset.x, offset.z)).toBeCloseTo(Math.atan2(level.x, level.z), 6);
      expect(offset.y - height).toBeGreaterThanOrEqual(-1e-9);
      expect(offset.y - height).toBeLessThan(0.15);
      expect(state.camera.getWorldDirection(new THREE.Vector3()).dot(forward)).toBeGreaterThan(0);
      height = offset.y;
    }
    expect(height).toBeGreaterThan(CAT_SCALE.downhillHeight);
    expect(state.camera.getWorldDirection(new THREE.Vector3()).y).toBeLessThan(0);
  });

  it("blends descent camera height into and out of Meow", () => {
    const state = Object.assign(walkStand(), {
      bodyYaw: 0.7, phase: "ready", station: { key: "shinjuku" },
      catPose: null as { seconds: number } | null,
    });
    place(state, true);
    state.slope = { ...NO_SLOPE, velocity: -0.6 };
    const descendFrame = () => {
      state.pos.y -= 0.01;
      place(state);
      return state.camera.position.y - state.pos.y;
    };
    const descentHeight = descendFrame();

    (state as unknown as { catVerb(verb: "meow"): void }).catVerb("meow");
    const pose = state.catPose!;
    let previousHeight = descentHeight;
    for (let frame = 1; frame < CAT_VERB_SECONDS * 60; frame++) {
      pose.seconds = frame / 60;
      const height = descendFrame();
      expect(Math.abs(height - previousHeight), `Meow frame ${frame}`).toBeLessThan(0.12);
      if (frame === 30) expect(height).toBeLessThan(descentHeight - 0.4);
      previousHeight = height;
    }
    state.catPose = null;
    const recoveredHeight = descendFrame();
    expect(Math.abs(recoveredHeight - previousHeight)).toBeLessThan(0.12);
    expect(recoveredHeight).toBeCloseTo(descentHeight, 6);
  });

  it("raises the trailing lens past a tread and sweeps it below a low ceiling", () => {
    const state = walkStand();
    state.yaw = 0;
    place(state, true);
    state.slope = { ...NO_SLOPE, velocity: -0.5 };
    const tread = new THREE.Mesh(new THREE.BoxGeometry(4, 0.64, 1), new THREE.MeshBasicMaterial());
    tread.position.set(0, 0.32, 1.3);
    tread.updateMatrixWorld(true);
    setTargets(state, [tread]);
    place(state);
    expect(state.camera.position.z).toBeCloseTo(CAT_SCALE.distance, 6);
    expect(state.camera.position.y).toBeGreaterThan(0.64);

    const ceiling = new THREE.Mesh(new THREE.BoxGeometry(4, 0.2, 4), new THREE.MeshBasicMaterial());
    ceiling.position.y = 1;
    ceiling.updateMatrixWorld(true);
    setTargets(state, [tread, ceiling]);
    place(state);
    expect(state.camera.position.y).toBeLessThan(0.9);
    expect(state.camera.position.z).toBeGreaterThan(0);
    expect(state.camera.position.z).toBeLessThan(CAT_SCALE.distance);
  });
});

describe("Explorer guide stair lens", () => {
  it("uses cat-scale framing on a level preview guide", () => {
    const state = Object.assign(cameraStand(), { previewNext: true, catAvatar: true, mode: "guide", camDistance: CAT_SCALE.distance, pitch: CAT_SCALE.pitch });
    state.guide = { s: 1, spans: [{ fromS: 0, toS: 10, maxMps: 0.9, scales: true, mode: "walk" }] };
    place(state, true);
    expect(state.camera.position.y - state.pos.y).toBeCloseTo(0.95, 3);
    expect(state.camera.position.z - state.pos.z).toBeCloseTo(1.9, 3);
    expect(state.setFov.mock.lastCall?.[0]).toBe(55);
  });

  it.each([1280 / 800, 390 / 844])("keeps the lower hall in view over the cat on stair016 at aspect %s", (aspect) => {
    // Central 2 → Exit 35 at 148.1 m, including the risers under the trailing camera (57ce06ed1).
    const pts = [
      [114, 27.79, -30.556], [115, 27.79, -30.5], [115.701, 27.79, -31.201],
      [115.708, 27.64, -31.208], [115.978, 27.64, -31.478], [115.985, 27.49, -31.485],
      [116.08, 27.49, -31.58], [117.5, 26.88, -32.5],
    ].map(([x, y, z]) => new THREE.Vector3(x, y, z));
    const cum = cumulativeLengths(pts);
    const state = Object.assign(cameraStand(), {
      station: { key: "ikebukuro", bundle: { pois: [] } }, mode: "guide", previewNext: true, catAvatar: true,
      camDistance: CAT_SCALE.distance, pitch: CAT_SCALE.pitch, yaw: -Math.PI / 4,
      setFov: Explorer.prototype["setFov"],
      guide: { s: cum[6]!, pts, cum, steps: [-1, 0, 1, 1, 1, 1, 1, 1],
        routeNodes: ["e_hall", "e_hall_stair_top", "e_hall_stair_foot"],
        spans: cum.slice(2).map((toS, i) => ({ fromS: cum[i + 1]!, toS, mode: "stairs" as const, maxMps: 0.9, scales: true })),
      },
    });
    state.camera.aspect = aspect;
    state.pos.copy(pts[6]!);
    place(state, true);
    state.camera.updateMatrixWorld();
    // At the turn the visitor needs to see into the passage at normal follow height, not just the treads.
    const hall = pts[7]!.clone().setY(26.88 + CAT_SCALE.levelHeight);
    for (const p of [hall, state.pos.clone(), state.pos.clone().setY(state.pos.y + CAT_AVATAR_HEIGHT_M)]) {
      const ndc = p.project(state.camera);
      expect(Math.max(Math.abs(ndc.x), Math.abs(ndc.y), Math.abs(ndc.z))).toBeLessThan(1);
    }
  });

  it("keeps the escalator shoulder inside a nearby right wall", () => {
    const state = Object.assign(cameraStand(), { previewNext: true, catAvatar: true, mode: "guide", lastAvatarPos: new THREE.Vector3(), teleported: false, bodyYaw: 0, pitch: 0, camDistance: CAT_SCALE.distance });
    state.camera.aspect = 1.6;
    const route = [
      { x: 0, y: 0, z: 0, zKnown: true, stepIndex: -1, floorId: "b1" },
      { x: 0, y: 10, z: -5, zKnown: true, stepIndex: 0, floorId: "b1" },
    ];
    const spans = guidePaceSpans(route, [{ mode: "escalator" }], []);
    qa(state).startGuide(route, 0, [], spans);
    state.guide!.s = 1;
    const side = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    side.rotation.y = Math.PI / 2;
    side.position.x = 0.08;
    side.updateMatrixWorld(true);
    setTargets(state, [side]);
    for (let i = 0; i < 120; i++) place(state);
    expect(qa(state).cameraInfo().lock).toBe(1);
    expect(state.camera.position.x).toBeLessThan(side.position.x);
    expect(state.squeezed).toBe(true);
  });

  it.each([false, true])("frames a descending cat escalator with previewNext=%s", (previewNext) => {
    const state = Object.assign(cameraStand(), { previewNext, catAvatar: true, mode: "guide", lastAvatarPos: new THREE.Vector3(), teleported: false, bodyYaw: 0, pitch: previewNext ? -0.5 : 0, camDistance: previewNext ? CAT_SCALE.distance : FOLLOW_CAT_NEXT.distance });
    state.camera.aspect = 1.6;
    state.camera.fov = previewNext ? 55 : 60;
    state.setFov = vi.fn((target: number, snap: boolean, dt: number) => {
      (Explorer.prototype as unknown as { setFov(target: number, snap: boolean, dt: number): void }).setFov.call(state, target, snap, dt);
    });
    const route = [
      { x: 0, y: 0, z: 0, zKnown: true, stepIndex: -1, floorId: "b1" },
      { x: 0, y: Math.sqrt(75), z: -5, zKnown: true, stepIndex: 0, floorId: "b1" },
      { x: 0, y: 20, z: -5, zKnown: true, stepIndex: 1, floorId: "b1" },
    ];
    const spans = guidePaceSpans(route, [{ mode: "escalator" }, { mode: "walk" }], []);
    qa(state).startGuide(route, 0, [], spans);
    state.guide!.s = 0.01;
    const axis = new THREE.Vector3(0, -0.5, -Math.sqrt(0.75));
    for (let i = 0; i < 120; i++) {
      state.guide!.s += 0.9 / 60;
      state.pos.addScaledVector(axis, 0.9 / 60);
      place(state);
      if (previewNext) {
        expect(state.camera.fov).toBeGreaterThanOrEqual(55);
        expect(state.camera.fov).toBeLessThanOrEqual(106);
      } else expect(state.camera.fov).toBe(60);
    }
    expect((state as unknown as Explorer).cameraInfo().lock).toBe(previewNext ? 1 : 0);
    if (previewNext) {
      expect(state.setFov.mock.lastCall?.[0]).toBe(106);
      expect(state.camera.fov).toBeGreaterThan(105);
      const offset = state.camera.position.clone().sub(state.pos);
      expect(offset.y).toBeCloseTo(1.24, 3);
      expect(offset.z).toBeGreaterThan(0);
      expect(Math.hypot(offset.x, offset.z)).toBeLessThan(CAT_SCALE.distance);
      const forward = state.camera.getWorldDirection(new THREE.Vector3()).setY(0).normalize();
      expect(forward.dot(axis.clone().setY(0).normalize())).toBeGreaterThan(0.98);
    }
    state.guide!.s = spans[0]!.toS;
    const renderedPitch = () => THREE.MathUtils.radToDeg(Math.asin(state.camera.getWorldDirection(new THREE.Vector3()).y));
    for (let i = 0; i < 72; i++) {
      const before = renderedPitch();
      place(state);
      if (previewNext) expect(Math.abs(renderedPitch() - before)).toBeLessThanOrEqual(3);
    }
    expect((state as unknown as Explorer).cameraInfo().lock).toBe(0);
    if (previewNext) {
      expect(state.setFov.mock.lastCall?.[0]).toBeCloseTo(55, 1);
      expect(state.camera.position.y - state.pos.y).toBeCloseTo(0.95, 2);
      expect(state.camera.position.z - state.pos.z).toBeCloseTo(1.9, 2);
    } else expect(state.setFov.mock.lastCall?.[0]).toBe(50);
  });

  it("locks both escalator rides on Shinjuku's default guided route", async () => {
    const { loadShinjukuBundle } = await import("../../../../stations/shinjuku/data/bundle.ts");
    const { bundle } = loadShinjukuBundle();
    const origin = bundle.pois.find(poi => poi.id === "poi:exit:1")!;
    const destination = bundle.pois.find(poi => poi.id === "poi:platform:oedo")!;
    const route = routeBetween(createRouter(bundle), { kind: "poi", poi: origin }, destination, { fare: "ticketed", stepFree: false });
    if (!route.ok) throw new Error(route.message);
    expect(route.steps.filter(step => step.mode === "escalator")).toHaveLength(2);

    const polyline = routePolyline(bundle, route);
    const spans = guidePaceSpans(polyline, route.steps, []);
    const rides = spans.filter(span => span.mode === "escalator");
    for (const previewNext of [false, true]) {
      const state = Object.assign(cameraStand(), { station: { key: "shinjuku" }, previewNext, catAvatar: true, mode: "guide", lastAvatarPos: new THREE.Vector3() });
      qa(state).startGuide(polyline, 0, [], spans, route.nodeIds);
      const guide = qa(state)["guide"]!;
      const locks = rides.map(({ fromS, toS }) => {
        guide.s = (fromS + toS) / 2;
        const { x, y, z } = samplePolyline(guide.pts, guide.cum, guide.s);
        state.pos.set(x, y, z);
        place(state, true);
        return qa(state).cameraInfo().lock;
      });
      expect(locks, `previewNext=${previewNext}`).toEqual(rides.map(() => 1));
    }
  });

  it.each([["standing", 0], ["running", 3.4]] as const)("keeps the %s cat at walking scale after a portrait escalator ride", async (_, speed) => {
    const asset = Uint8Array.from(readFileSync(new URL("../../public/avatars/cat.glb", import.meta.url)));
    // The Node runner needs the real mesh and animation, with no browser image decoding.
    const gltf = await new GLTFLoader().register(() => ({ name: "geometry-only", loadTexture: async () => new THREE.Texture() })).parseAsync(asset.buffer, "");
    const rig = await loadGlbAvatar("cat.glb", { quality: "low", heightM: CAT_AVATAR_HEIGHT_M, cat: true, loader: { loadAsync: async () => gltf } });
    const state = Object.assign(cameraStand(), {
      previewNext: true, catAvatar: true, mode: "guide", camDistance: CAT_SCALE.distance,
      escalatorProgress: 1, pitch: CAT_SCALE.pitch, avatarRig: rig, avatar: rig.root,
    });
    state.camera.aspect = 390 / 844;
    state.camera.fov = 105;
    state.setFov = vi.fn((target: number, snap: boolean, dt: number) => {
      (Explorer.prototype as unknown as { setFov(target: number, snap: boolean, dt: number): void }).setFov.call(state, target, snap, dt);
    });
    const heights: number[] = [];
    for (let i = 1; i <= 120; i++) {
      state.pos.z -= 3.4 / 60;
      state.avatar.position.copy(state.pos);
      rig.update(1 / 60, speed);
      place(state);
      if (speed ? i <= 60 : i % 60 !== 0) continue;
      state.camera.updateMatrixWorld();
      state.avatar.updateMatrixWorld(true);
      const vertex = new THREE.Vector3();
      let top = -Infinity, bottom = Infinity;
      state.avatar.traverse((object) => {
        if (!(object instanceof THREE.SkinnedMesh)) return;
        object.skeleton.update();
        for (let v = 0; v < object.geometry.getAttribute("position").count; v++) {
          object.getVertexPosition(v, vertex).applyMatrix4(object.matrixWorld).project(state.camera);
          top = Math.max(top, vertex.y);
          bottom = Math.min(bottom, vertex.y);
        }
      });
      heights.push((top - bottom) / 2);
    }
    // The standing cat checks the lens at 1 s and 2 s. A gallop flattens and stretches the cat, so it is judged over a second of strides.
    if (!speed) for (const height of heights) {
      expect(height).toBeGreaterThanOrEqual(0.14);
      expect(height).toBeLessThanOrEqual(0.20);
    }
    const mean = heights.reduce((sum, height) => sum + height, 0) / heights.length;
    expect(mean).toBeGreaterThanOrEqual(0.13);
    expect(mean).toBeLessThanOrEqual(0.20);
    rig.dispose();
  });

  it.each(["stairs", "escalator"] as const)("widens on shallow %s and holds across a short landing", (mode) => {
    const state = Object.assign(cameraStand(), { mode: "guide", lastAvatarPos: new THREE.Vector3(), teleported: false, bodyYaw: 0 });
    const route = [
      { x: 0, y: 0, z: 0, zKnown: true, stepIndex: -1, floorId: "b1" },
      { x: 0, y: 0.5, z: -10, zKnown: true, stepIndex: 0, floorId: "b1" },
      { x: 0, y: 0.5, z: -20, zKnown: true, stepIndex: 1, floorId: "b1" },
    ];
    const spans = guidePaceSpans(route, [{ mode }, { mode: "walk" }], []);
    qa(state).startGuide(route, 0, [], spans);
    place(state, true);
    expect(state.setFov.mock.lastCall?.[0]).toBe(60);
    for (let i = 0; i < 60; i++) {
      state.guide!.s += 0.9 / 60;
      state.pos.y += 0.045 / 60; // Far below SLOPE.enter.
      place(state);
    }
    expect(state.slope.speed).toBeLessThan(SLOPE.enter);
    expect(state.setFov.mock.lastCall?.[0]).toBe(60);
    state.guide!.s = spans[0]!.toS;
    for (let i = 0; i < SLOPE.hold * 60 - 1; i++) place(state);
    expect(state.setFov.mock.lastCall?.[0]).toBe(60);
    // Another stair flight before hold expires resets the landing timer.
    state.guide!.s = 1;
    place(state);
    state.guide!.s = spans[0]!.toS;
    for (let i = 0; i < SLOPE.hold * 60 + 1; i++) place(state);
    expect(state.setFov.mock.lastCall?.[0]).toBe(50);
  });

  it("keeps level walking at 50 even if an old guide has a stairs span", () => {
    const state = cameraStand();
    state.guide = { s: 1, spans: [{ fromS: 0, toS: 10, maxMps: 0.9, scales: true, mode: "stairs" }] };
    for (let i = 0; i < 120; i++) place(state);
    expect(state.slope.on).toBe(false);
    expect(state.setFov.mock.lastCall?.[0]).toBe(50);
  });
});


describe("guide yaw preview", () => {
  it.each([false, true])("keeps default steering and eases only with next=%s", (next) => {
    const target = 100 * Math.PI / 180;
    const state = Object.assign(cameraStand(), {
      previewNext: next, mode: "guide", arrivalState: "waiting", arrivalDestination: null,
      guideIdentityHoldS: 0, tier: "walk", events: {},
      guide: { pts: [new THREE.Vector3(), new THREE.Vector3(-10 * Math.sin(target), 0, -10 * Math.cos(target))], cum: [0, 10], steps: [0, 0], s: 0, paused: true, holding: false, stops: [], spans: [] },
      input: { consumeLook: vi.fn(() => ({ dx: 0, dy: 0, zoom: 0 })), move: () => ({ x: 0, y: 0 }) },
    });
    const step = () => (Explorer.prototype as any).stepGuide.call(state, 1 / 60);
    step();
    if (next) {
      expect(state.yaw).toBeGreaterThan(0);
      expect(state.yaw).toBeLessThan(Math.PI / 180);
      expect(state.guideYawRate).toBeGreaterThan(0);
      state.input.consumeLook.mockReturnValueOnce({ dx: 1, dy: 0, zoom: 0 });
      step();
      expect(state.guideYawRate).toBe(0);
    } else {
      expect(state.yaw).toBeCloseTo(target * (4 / 60), 12);
    }
  });
});

describe("guide arrival shot", () => {
  it.each([["active", false], ["ended", false], ["active", true]] as const)("releases and re-arms a %s shot after seeking back (immediate return: %s)", (initial, immediate) => {
    const state = Object.assign(cameraStand(), {
      previewNext: true, mode: "guide", arrivalState: initial, arrivalDestination: "poi:platform:oedo", arrivalElapsed: 1.2,
      arrivalStart: { yaw: 0, pitch: -0.12, distance: FOLLOW.defaultDistance }, guideIdentityHoldS: 0,
      guideAllStops: [], lastAvatarPos: new THREE.Vector3(), bodyYaw: 0,
      guide: { pts: [new THREE.Vector3(), new THREE.Vector3(0, 0, -10)], cum: [0, 10], steps: [0, 0], s: 10, paused: true, holding: false, stops: [], spans: [] },
      tier: "walk", events: {}, input: { consumeLook: () => ({ dx: 0, dy: 0, zoom: 0 }), move: () => ({ x: 0, y: 0 }) },
    });
    qa(state).seekGuide(1);
    expect(state.arrivalState).toBe("ended");
    if (immediate) qa(state).seekGuide(10);
    place(state);
    expect(state.arrivalElapsed).toBeLessThan(1.2);
    expect(state.arrivalState).toBe("ended");
    for (let i = 0; i < 75; i++) place(state);
    expect(state.arrivalState).toBe("waiting");
    qa(state).seekGuide(10);
    (Explorer.prototype as any).stepGuide.call(state, 1 / 60);
    expect(state.arrivalState).toBe("active");
  });

  it("hands movement the rendered shot direction", () => {
    const state = Object.assign(cameraStand(), {
      previewNext: true, mode: "guide", arrivalState: "active", arrivalDestination: "poi:platform:oedo", arrivalElapsed: 1.2,
      guideIdentityHoldS: 0, guide: {}, setMode: vi.fn(),
      input: { consumeLook: () => ({ dx: 0, dy: 0, zoom: 0 }), move: () => ({ x: 0, y: 1 }) },
    });
    const yaw = -THREE.MathUtils.degToRad(165), pitch = -0.1;
    state.camera.lookAt(new THREE.Vector3(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)).add(state.camera.position));
    (Explorer.prototype as any).stepGuide.call(state, 1 / 60);
    expect(state.yaw).toBeCloseTo(yaw);
    expect(state.pitch).toBeCloseTo(pitch);
  });

  it("clears the shot when switching to overview and back to walk", () => {
    const state = Object.assign(cameraStand(), {
      mode: "guide", arrivalState: "active", arrivalDestination: "poi:platform:oedo", arrivalElapsed: 1.2,
      guideIdentityHoldS: 0, restoreZone: vi.fn(), orbit: { target: new THREE.Vector3(), enabled: false },
      avatar: { visible: true }, input: { enabled: true }, routeGroup: new THREE.Group(),
      setCameraFocus: vi.fn(), setRouteMarkersVisible: vi.fn(), street: { restore: vi.fn() },
      overviewLook: { set: vi.fn() }, events: {}, updateGreyboxLegend: vi.fn(),
    });
    (Explorer.prototype as any).setMode.call(state, "overview");
    (Explorer.prototype as any).setMode.call(state, "walk");
    expect(state.arrivalState).toBe("ended");
    expect(state.arrivalDestination).toBeNull();
    expect(state.arrivalElapsed).toBe(0);
    place(state, true);
    expect(state.setFov.mock.lastCall?.[0]).toBe(50);
  });
  it.each([[false, undefined], [true, undefined], [false, "day"]] as const)("checks one-shot arrival with next=%s and look=%s", (next, look) => {
    const state = Object.assign(cameraStand(), {
      previewNext: next, mode: "guide", arrivalState: "waiting", arrivalDestination: "poi:platform:oedo", arrivalElapsed: 0,
      station: { key: "shinjuku" }, requestedLook: look,
      guideIdentityHoldS: 0, tier: "walk", events: {},
      guide: { pts: [new THREE.Vector3(), new THREE.Vector3(0, 0, -1)], cum: [0, 1], steps: [0, 0], s: 1, paused: true, holding: false, stops: [], spans: [] },
      input: { consumeLook: vi.fn(() => ({ dx: 0, dy: 0, zoom: 0 })), move: vi.fn(() => ({ x: 0, y: 0, run: false })) },
    });
    const step = () => (Explorer.prototype as any).stepGuide.call(state, 1 / 60);
    step();
    expect(state.arrivalState).toBe(next || look ? "active" : "waiting");
    if (next || look) {
      state.input.consumeLook.mockReturnValueOnce({ dx: 1, dy: 0, zoom: 0 });
      step();
      expect(state.arrivalState).toBe("ended");
      for (let i = 0; i < 75; i++) place(state);
      expect(state.arrivalState).toBe("ended");
      step();
      expect(state.arrivalState).toBe("ended");
    }
  });
});

describe("Explorer escalator crest clearance", () => {
  // A walked top landing, a 30 degree descent of 6 m (12 m of treads, top comb at renderer z = 0) and the bottom landing.
  const DROP = 6, RUN = DROP / Math.tan(Math.PI / 6);
  const route = [
    { x: 0, y: -6, z: 0, zKnown: true, stepIndex: -1, floorId: "b1" },
    { x: 0, y: 0, z: 0, zKnown: true, stepIndex: 0, floorId: "b1" },
    { x: 0, y: RUN, z: -DROP, zKnown: true, stepIndex: 1, floorId: "b1" },
    { x: 0, y: RUN + 6, z: -DROP, zKnown: true, stepIndex: 2, floorId: "b1" },
  ];
  // Glass balustrades with skirts and handrails, 1.0 m over the treads at +/-0.55 m, newels 1.6 m onto each landing.
  // `d` is the horizontal distance past the top comb.
  const RAIL_M = 1, NEWEL_M = 1.6, HALF_WIDTH_M = 0.55;
  const treadY = (d: number) => -THREE.MathUtils.clamp(d, 0, RUN) * Math.tan(Math.PI / 6);
  const railTop = (d: number) => (d < -NEWEL_M || d > RUN + NEWEL_M ? -Infinity : treadY(d) + RAIL_M);
  const balustrades = () => {
    const positions: number[] = [];
    const start = -NEWEL_M, end = RUN + NEWEL_M, count = Math.ceil((end - start) / 0.1);
    for (const x of [-HALF_WIDTH_M, HALF_WIDTH_M]) {
      for (let i = 0; i < count; i++) {
        const d0 = start + ((end - start) * i) / count, d1 = start + ((end - start) * (i + 1)) / count;
        const low0 = [x, treadY(d0) - 0.3, -d0], high0 = [x, treadY(d0) + RAIL_M, -d0];
        const low1 = [x, treadY(d1) - 0.3, -d1], high1 = [x, treadY(d1) + RAIL_M, -d1];
        positions.push(...low0, ...high0, ...low1, ...high0, ...high1, ...low1);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    mesh.updateMatrixWorld(true);
    return mesh;
  };

  it.each([false, true].flatMap((previewNext) => [1.6, 390 / 844].map((aspect) => ({ previewNext, aspect }))))(
    "holds the trailing lens clear of the rails with the cat in view, previewNext=$previewNext, aspect $aspect", ({ previewNext, aspect }) => {
      const spans = guidePaceSpans(route, [{ mode: "walk" }, { mode: "escalator" }, { mode: "walk" }], []);
      const ride = spans.find((span) => span.mode === "escalator")!;
      expect(ride.toS - ride.fromS).toBeCloseTo(2 * DROP, 9);
      const rig = () => {
        const rigged = Object.assign(cameraStand(), {
          station: { key: "shinjuku" }, previewNext, catAvatar: true, mode: "guide", lastAvatarPos: new THREE.Vector3(), teleported: false, bodyYaw: 0,
          camDistance: previewNext ? CAT_SCALE.distance : FOLLOW_CAT_NEXT.distance, pitch: previewNext ? CAT_SCALE.pitch : FOLLOW_CAT.pitch,
        });
        rigged.camera.aspect = aspect;
        rigged.camera.updateProjectionMatrix();
        rigged.setFov = vi.fn((target: number, snap: boolean, dt: number) => {
          (Explorer.prototype as unknown as { setFov(target: number, snap: boolean, dt: number): void }).setFov.call(rigged, target, snap, dt);
        });
        qa(rigged).startGuide(route, 0, [], spans);
        return rigged;
      };
      const state = rig();
      const path = state.guide as unknown as { s: number; pts: THREE.Vector3[]; cum: number[] };
      const axis = path.pts[2]!.clone().sub(path.pts[1]!).normalize();
      const moveTo = (s: number) => {
        path.s = s;
        const { x, y, z } = samplePolyline(path.pts, path.cum, s);
        state.pos.set(x, y, z);
      };
      // As in the GPU sampling: seek 0.2 m before the comb, then ride at 0.5 m/s and 60 Hz.
      moveTo(ride.fromS - 0.2);
      place(state, true);
      const panels = balustrades();
      const rays = new THREE.Raycaster();
      const shot = aspect < 1 ? ESCALATOR_SHOT.phone : ESCALATOR_SHOT.desktop;
      // The steady shaft shot: lens height over the feet and horizontal trail.
      const steady = previewNext
        ? { height: 1.24, back: CAT_SCALE.distance * 0.55 + 0.04 }
        : { height: shot.boom * 0.5 + shot.height, back: shot.boom * Math.cos(Math.PI / 6) };
      let crestFrames = 0, steadyUnderRail = 0;
      while (path.s < ride.fromS + 8) {
        moveTo(path.s + 0.5 / 60);
        place(state);
        state.camera.updateMatrixWorld();
        const boarded = path.s - ride.fromS;
        if (boarded < 1.4 || boarded > 5) continue;
        const at = `${boarded.toFixed(2)} m after boarding`;
        // Negative control: the steady shot held through the crest would sit under the rail tops here.
        if (state.pos.y + steady.height < railTop(-state.pos.z - steady.back)) steadyUnderRail++;
        const camera = state.camera.position;
        const lift = new THREE.Vector3(0, 0.02, 0);
        const points = {
          forepaw: state.pos.clone().addScaledVector(axis, 0.15).add(lift),
          hindpaw: state.pos.clone().addScaledVector(axis, -0.15).add(lift),
          head: state.pos.clone().addScaledVector(axis, 0.12).add(new THREE.Vector3(0, 0.32, 0)),
        };
        for (const [name, point] of Object.entries(points)) {
          const ndc = point.clone().project(state.camera);
          expect(Math.abs(ndc.x), `${name} x, ${at}`).toBeLessThan(0.95);
          expect(Math.abs(ndc.y), `${name} y, ${at}`).toBeLessThan(0.95);
          expect(ndc.z, `${name} depth, ${at}`).toBeLessThan(1);
          const toward = point.clone().sub(camera);
          rays.set(camera, toward.clone().normalize());
          rays.far = toward.length();
          expect(rays.intersectObject(panels).length, `${name} sightline through a balustrade, ${at}`).toBe(0);
        }
        // While the lens passes the newels, comb and crest.
        const cameraAt = -camera.z;
        if (cameraAt < -NEWEL_M || cameraAt > 1.2) continue;
        crestFrames++;
        if (previewNext) {
          // The preview rides below the handrails, in its own lane: no corner of the near plane reaches a balustrade.
          const { near, fov } = state.camera, corner = near * Math.hypot(1, Math.tan(THREE.MathUtils.degToRad(fov) / 2) * Math.hypot(1, aspect));
          expect(HALF_WIDTH_M - Math.abs(camera.x), `balustrade clearance, ${at}`).toBeGreaterThanOrEqual(corner);
          const cat = state.pos.clone().add(new THREE.Vector3(0, 0.15, 0)).sub(camera);
          rays.set(camera, cat.clone().normalize());
          rays.far = cat.length();
          expect(rays.intersectObject(panels).length, `lens to cat through a balustrade, ${at}`).toBe(0);
        } else {
          // The default look stays over the rails: every rail top near the lens is below it.
          let rail = -Infinity;
          for (let d = cameraAt - 0.5; d <= cameraAt + 1 + 1e-9; d += 0.05) rail = Math.max(rail, railTop(d));
          expect(camera.y - rail, `rail clearance, ${at}`).toBeGreaterThanOrEqual(0.15);
        }
        expect(Math.abs(camera.x), `lateral offset, ${at}`).toBeLessThan(0.06);
      }
      expect(crestFrames).toBeGreaterThan(60);
      expect(steadyUnderRail).toBeGreaterThan(0);
      // Past the crest the steady shaft composition is back: lock, shoulder and height.
      expect(qa(state).cameraInfo().lock).toBe(1);
      const offset = state.camera.position.clone().sub(state.pos);
      if (previewNext) {
        expect(offset.y).toBeCloseTo(1.24, 3);
        // The reference rig has the crest correction disabled and rides the identical motion (same start, snap, 60 Hz steps and temporal smoothing),
        // so the steady shoulder is compared like for like rather than against an instant snapped pose.
        const reference = rig();
        (reference as unknown as { escalatorCrest: () => null }).escalatorCrest = () => null;
        const refPath = reference.guide as unknown as { s: number; pts: THREE.Vector3[]; cum: number[] };
        const refMoveTo = (s: number) => {
          refPath.s = s;
          const { x, y, z } = samplePolyline(refPath.pts, refPath.cum, s);
          reference.pos.set(x, y, z);
        };
        refMoveTo(ride.fromS - 0.2);
        place(reference, true);
        while (refPath.s < ride.fromS + 8) {
          refMoveTo(refPath.s + 0.5 / 60);
          place(reference);
        }
        expect(refPath.s).toBe(path.s);
        const steadyOffset = reference.camera.position.clone().sub(reference.pos);
        expect(offset.x).toBeCloseTo(steadyOffset.x, 3);
        expect(offset.y).toBeCloseTo(steadyOffset.y, 3);
        expect(Math.abs(offset.x)).toBeGreaterThan(0.05);
      } else {
        expect(offset.x).toBeCloseTo(catShoulder(aspect), 3);
        expect(Math.abs(offset.y - steady.height)).toBeLessThan(0.05);
      }
    });

  it("leaves a ride that starts on the treads to the steady shot", () => {
    const state = Object.assign(cameraStand(), {
      station: { key: "shinjuku" }, previewNext: true, catAvatar: true, mode: "guide", lastAvatarPos: new THREE.Vector3(), teleported: false, bodyYaw: 0,
      camDistance: CAT_SCALE.distance, pitch: CAT_SCALE.pitch,
    });
    state.camera.aspect = 1.6;
    const treads = route.slice(1).map((point, i) => ({ ...point, stepIndex: i - 1 }));
    const spans = guidePaceSpans(treads, [{ mode: "escalator" }, { mode: "walk" }], []);
    qa(state).startGuide(treads, 0, [], spans);
    const path = state.guide as unknown as { s: number; pts: THREE.Vector3[]; cum: number[] };
    path.s = 2.5;
    const { x, y, z } = samplePolyline(path.pts, path.cum, path.s);
    state.pos.set(x, y, z);
    place(state, true);
    expect(state.camera.position.y - state.pos.y).toBeCloseTo(1.24, 3);
  });
});

// #2570: the return walk starts on the Exit 35 flight, so the trailing lens has no route behind it.
it.each([1280 / 800, 390 / 844])("looks down the Exit 35 flight from the first frame of the return at aspect %s", async (aspect) => {
  const parsed = parseStationFiles(ikebukuroStation, ikebukuroGraph, ikebukuroPois);
  if (!parsed.ok) throw new Error("Ikebukuro station data failed validation");
  const bundle = await ikebukuroPreview(parsed.bundle), nav = await ikebukuroPaths();
  const { points, route } = planCentralWalk(bundle, createRouter(bundle), { fare: "ticketed", stepFree: false }, "exit-35", true, {
    navmeshRoutePaths: () => nav, connectorRoutePaths: () => new Map(), previewWalkLeg: (_start, path) => path.slice(),
  })!;
  const state = Object.assign(cameraStand(), {
    station: { key: "ikebukuro", bundle }, previewNext: true, catAvatar: true, mode: "guide", tier: "run",
    lastAvatarPos: new THREE.Vector3(), bodyYaw: 0, pitch: CAT_SCALE.pitch, camDistance: CAT_SCALE.distance, events: {},
    input: { consumeLook: () => ({ dx: 0, dy: 0, zoom: 0 }), move: () => ({ x: 0, y: 0 }) },
    setFov: Explorer.prototype["setFov"],
  });
  state.camera.aspect = aspect;
  qa(state).startGuide(points, 0, [], guidePaceSpans(points, route.steps, []), route.nodeIds);
  const guide = state.guide as unknown as { s: number; pts: THREE.Vector3[]; cum: number[] };
  const screenY = (ahead: number) => {
    const { x, y, z } = samplePolyline(guide.pts, guide.cum, guide.s + ahead);
    const ndc = new THREE.Vector3(x, y, z).project(state.camera);
    expect(Math.max(Math.abs(ndc.x), Math.abs(ndc.y)), `${ahead} m ahead at ${guide.s.toFixed(2)} m`).toBeLessThan(1);
    return ndc.y;
  };
  for (let frame = 0; frame <= 8 * 60; frame++) {
    if (frame) (state as unknown as { stepGuide(dt: number): void }).stepGuide(1 / 60);
    place(state, frame === 0);
    state.camera.updateMatrixWorld();
    const pitch = THREE.MathUtils.radToDeg(Math.asin(state.camera.getWorldDirection(new THREE.Vector3()).y));
    expect(pitch, `pitch at ${guide.s.toFixed(2)} m`).toBeGreaterThan(-45);
    // The route runs up the screen from the cat instead of behind it.
    expect(screenY(2) - screenY(0), `route at ${guide.s.toFixed(2)} m`).toBeGreaterThan(0.1);
    screenY(4);
  }
}, 30_000); // Loads the real station and its paths.
