// CPU replay of production methods; rendering/UI callbacks alone are omitted (2026-11-17 JST).
import fs from "node:fs";
import { parse } from "@babel/parser";
import { stripTypeScriptTypes } from "node:module";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { WALKER_BODY, WALKER_SPEED, glbPrimitivePlugin } from "@gteki/scene-api";
import * as follow from "../followCamera.ts";
import * as walker from "../walker.ts";
import * as body from "../bodyCollision.ts";
import { LOOK_PITCH } from "../identityFraming.ts";
import { insideGreyboxOpening } from "../greyboxScene.ts";
import { castAll, castCamera, portalWallNormal } from "../raycast.ts";
import { buildWorld, nearby } from "../../../../../stations/ikebukuro/pipeline/walker_replay.ts";
import { loadKit, type KitGraph, type KitManifest } from "../../../../../stations/ikebukuro/scene/kit.ts";
import { solveRaisedBoom as beforeSolver } from "./gateCameraBefore.ts";

export async function gateCameraReplay() {
  const json = (path: string) => JSON.parse(fs.readFileSync(path, "utf8"));
  const graph = json("stations/ikebukuro/gteki/graph.json");
  const node = graph.nodes.find((n: { id: string }) => n.id === "g_jr_s");
  const centre = new THREE.Vector3(node.position.x, node.position.z, -node.position.y);
  const world = nearby(await buildWorld(), centre, 16);
  const targets = [...world.ground, ...world.collider];
  // The #1378 negative control replayed the walker against this original South Gate fence.
  const historicalWorld = nearby(await buildWorld([
    { a: [-59.868, -35.571], b: [-72.132, -28.929], z0: 27.53, z1: 29.78 },
  ]), centre, 16);
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).register(glbPrimitivePlugin)
    .register(() => ({ name: "CPU_OMIT_TEXTURES", loadTexture: () => Promise.resolve(new THREE.Texture()) }));
  const kit = await loadKit(THREE, {
    assetUrl: (uri) => uri,
    loadGlb: async (uri) => {
      const data = fs.readFileSync(`stations/ikebukuro/gteki/${uri}`);
      return loader.parseAsync(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength), "");
    },
  }, json("stations/ikebukuro/scene/kit/kit.json") as KitManifest,
  json("stations/ikebukuro/scene/access_fences.json").marks, false, graph as KitGraph);
  const built = kit.build(THREE, new THREE.Texture(), (x, y, z) => new THREE.Vector3(x, z, -y));
  // Extract the named methods exactly, including current body sliding, casts and final smoothing.
  const source = fs.readFileSync(new URL("../explorer.ts", import.meta.url), "utf8");
  const declarations = parse(source, { sourceType: "module", plugins: ["typescript"] }).program.body
    .flatMap((node) => node.type === "ExportNamedDeclaration" && node.declaration?.type === "ClassDeclaration" ? [node.declaration] : []);
  const explorer = declarations.find((node) => node.id?.name === "Explorer")!;
  const names = ["walkFrom", "beginFreeWalk", "stepWalk", "applyWalkLook", "endLiftRide", "stepLiftFraming", "placeFollowCamera", "placeCamera", "followHead", "groundAt", "colliderCast", "blockedByColliders", "setFov", "applyAvatarFade"];
  const methods = explorer.body.body.filter((node) => node.type === "ClassMethod" && node.key.type === "Identifier" && names.includes(node.key.name))
    .map((node) => source.slice(node.start!, node.end!)).join("\n");
  const code = stripTypeScriptTypes(`class CpuExplorer { ${methods} }`);
  const dependencies = { THREE, ...follow, ...walker, ...body, WALKER_BODY, LOOK_PITCH, insideGreyboxOpening, castAll, portalWallNormal,
    R: (x: number, y: number, z: number) => new THREE.Vector3(x, z, -y), EYE: WALKER_BODY.eyeM, RADIUS: WALKER_BODY.radiusM,
    WALK: WALKER_SPEED.walkMps, RUN: WALKER_SPEED.runMps,
    STAIR_POSE: { lift: 0.218, desktop: { distance: 2.25, lens: 55 }, phone: { distance: 2.4, lens: 65 } } };
  // Pre-#2103 FOLLOW_CAT baseline for #1378 before-solver negative controls; all "after" runs use current FOLLOW_CAT.
  const HISTORICAL_FOLLOW_CAT = { pivotY: 0.42, shoulder: 0.2, distance: 2.4, lift: 0.12, drop: 0, pitch: 0 } as const;
  function run(heading: number, walking: boolean, before = false, away = false, replayWorld = world, cameraCast = castCamera, followCat: typeof follow.FOLLOW_CAT | typeof HISTORICAL_FOLLOW_CAT = follow.FOLLOW_CAT) {
    const cameraTargets = [...replayWorld.ground, ...replayWorld.collider];
    const deps = { ...dependencies, FOLLOW_CAT: followCat, castCamera: cameraCast, solveRaisedBoom: before ? beforeSolver : follow.solveRaisedBoom };
    const Cpu = new Function(...Object.keys(deps), `${code}; return CpuExplorer;`)(...Object.values(deps));
    const e = new Cpu();
    Object.assign(e, {
      camera: new THREE.PerspectiveCamera(60, 1024 / 640, .05, 1000), pos: centre.clone(), ray: new THREE.Raycaster(),
      stationScene: { cameraGateAisles: before ? [] : built.cameraGateAisles },
      cameraTargets, cameraSides: new Set(cameraTargets), blockerTargets: new Set(), groundTargets: replayWorld.ground, colliderTargets: replayWorld.collider,
      walkable: replayWorld.ground, colliders: replayWorld.collider, walls: [], greyboxOpenings: [], sceneColliderTargets: new Set(), portalExemptions: 0,
      ...(followCat === HISTORICAL_FOLLOW_CAT ? {} : { station: { key: "ikebukuro" } }), catAvatar: true, previewNext: false, firstPerson: false, mode: "walk", guide: null, qaCamera: {}, qaCameraSnap: false,
      openingState: "waiting", openingRelease: null, arrivalState: "waiting", arrivalElapsed: 0, arrivalRearm: false, arrivalStart: {},
      slope: { speed: 0, velocity: 0, on: false, level: 0 }, slopeY: centre.y, descentDrop: 0, escalatorProgress: 0, escalatorWeight: 0,
      stairsFraming: { progress: 0, weight: 0 }, bodyRaiseHold: { seconds: 0, target: 0 }, camDistance: followCat.distance, pitch: followCat.pitch, yaw: -heading * Math.PI / 180,
      boomRaise: 0, boomActual: 0, squeezed: false, reducedMotion: false, cameraFade: 1, fadeStale: false, qaAvatarFade: null,
      events: {}, moving: false, lastAvatarPos: centre.clone(), bodyYaw: 0,
      input: { consumeLook: () => ({ dx: 0, dy: 0, zoom: 0 }), move: () => ({ x: 0, y: e.forward ? 1 : 0, run: false }) },
      interactionController: { update: () => ({}) }, publishInteraction() {}, setCameraFocus() {}, stopGuide() {}, setMode() {}, frameInitialIdentity() {},
    });
    if (!e.walkFrom(node.position, heading)) throw new Error("g_jr_s has no ground");
    if (away) e.pos.x += 10;
    const frames = [];
    for (let frame = 0; frame <= 132; frame++) {
      if (frame && walking) { e.forward = true; e.stepWalk(1 / 60); }
      e.placeCamera(frame ? 1 / 60 : 0, frame === 0);
      e.camera.updateMatrixWorld(true);
      const gate = built.cameraGateAisles.find((g) => g.node === "g_jr_s")!;
      const local = e.camera.position.clone().applyMatrix4(gate.worldToLocal);
      const probes = [.08, .22, .42].map((y) => e.pos.clone().add(new THREE.Vector3(0, y, 0)).project(e.camera));
      const nearRadius = e.camera.near * Math.hypot(1, Math.tan(THREE.MathUtils.degToRad(e.camera.fov) / 2) * Math.hypot(1, e.camera.aspect));
      frames.push({ camera: e.camera.position.toArray(), quaternion: e.camera.quaternion.toArray(), fov: e.camera.fov,
        raise: e.boomRaise, probes, inside: gate.cabinets.some((box) => box.containsPoint(local)),
        nearInside: gate.cabinets.some((box) => box.distanceToPoint(local) <= nearRadius),
      });
    }
    return frames;
  }
  function runShippedWalkingControl() {
    const fences = targets.filter((o) => o.userData.gteki_role === "access_fences_collider");
    let obliqueFenceHits = 0;
    let missedFenceHits = 0;
    const frames = run(167, true, true, false, world, (ray, cameraTargets, cameraSides) => {
      const hits = castCamera(ray, cameraTargets, cameraSides);
      const { x, z } = ray.ray.direction;
      if (Math.abs(x) > 1e-6 && Math.abs(z) > 1e-6) {
        // Use Three's mesh intersections as an independent reference for the replay's actual boom and shoulder rays.
        for (const expected of ray.intersectObjects(fences, false)) {
          if (expected.point.distanceTo(centre) > 3) continue;
          obliqueFenceHits++;
          if (!hits.some((hit) => hit.object === expected.object && Math.abs(hit.distance - expected.distance) < 1e-5)) {
            missedFenceHits++;
          }
        }
      }
      return hits;
    }, HISTORICAL_FOLLOW_CAT);
    return { frames, obliqueFenceHits, missedFenceHits };
  }
  return { run, runShippedWalkingControl, runHistoricalControl: () => run(167, true, true, false, historicalWorld, castCamera, HISTORICAL_FOLLOW_CAT), built, targets, kit };
}
