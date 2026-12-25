import { readFileSync } from "node:fs";
import * as THREE from "three";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { createRouter, routeBetween, routePolyline } from "@gteki/navigation";
import type { StationScene } from "@gteki/scene-api";
import { parseStationFiles, type StationBundle } from "@gteki/schema";
import { Explorer } from "./explorer.ts";
import { CAT_SCALE, NO_SLOPE } from "./followCamera.ts";
import { guidePaceSpans, type PaceSpan } from "./guidePace.ts";
import { prepareRayTrees } from "./meshBvh.ts";
import { castAll } from "./raycast.ts";

/*
 * The preview follow camera over real escalator heads (#2255): the guide walks the cat onto the ride at 60 Hz with the
 * production stepGuide and placeCamera, and rays measure the scene the visitor sees. No renderer is constructed.
 */
// Loaded by path, so the app typecheck does not pull in the stations' scene modules.
const load = (path: string) => import(/* @vite-ignore */ new URL(`../../../../${path}`, import.meta.url).href);
const json = (path: string) => JSON.parse(readFileSync(new URL(`../../../../${path}`, import.meta.url), "utf8"));

const DESKTOP = 1280 / 800, PHONE = 390 / 844;
const NEAR = 0.05;

interface Walk {
  station: string;
  bundle: StationBundle;
  polyline: ReturnType<typeof routePolyline>;
  spans: PaceSpan[];
  nodeIds: string[];
  /** Camera and walker targets, as Explorer.refreshRayTargets lists them. */
  targets: THREE.Object3D[];
  /** Drawn meshes except treads, floors, walls and ceilings: balustrades, handrails, newels, floor guards, slab edges. */
  parts: THREE.Mesh[];
}

const material = (mesh: THREE.Mesh) => [mesh.material].flat()[0]!;
/** One ride per escalator step: a step drawn in several segments is several spans. */
function rides(walk: Walk) {
  const merged: { fromS: number; toS: number }[] = [];
  for (const { mode, fromS, toS } of walk.spans) {
    if (mode !== "escalator") continue;
    const last = merged.at(-1);
    if (last && Math.abs(last.toS - fromS) < 1e-6) last.toS = toS;
    else merged.push({ fromS, toS });
  }
  return merged;
}

/** One 60 Hz frame of the shot, from the cat: distance and height in metres, heading, pitch and lens in degrees. */
interface Frame { s: number; distance: number; height: number; heading: number; pitch: number; lens: number }

/** Rides from 5 m before the head at `headS` to `toS`, and samples what the lens is near and what stands before the cat. */
function film(walk: Walk, headS: number, aspect: number, toS: number, every = 0.5, trace: Frame[] = []) {
  const state = Object.assign(Object.create(Explorer.prototype), {
    stairsFraming: { progress: 0, weight: 0 }, stairsLens: false, previewNext: true, escalatorProgress: 0, escalatorWeight: 0, escalatorAxis: new THREE.Vector3(0, 0, -1),
    pos: new THREE.Vector3(), avatar: new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.3, 0.5)), camera: new THREE.PerspectiveCamera(55, aspect, NEAR, 2000),
    slope: { ...NO_SLOPE }, slopeY: 0, firstPerson: false, mode: "guide", yaw: 0, guideYawRate: 0, pitch: CAT_SCALE.pitch, camDistance: CAT_SCALE.distance,
    boomRaise: 0, bodyRaiseHold: { seconds: 0, target: 0 }, cameraTargets: walk.targets, cameraSides: new Set(walk.targets), blockerTargets: new Set(),
    ray: new THREE.Raycaster(), reducedMotion: false, squeezed: false, avatarRig: { root: new THREE.Group(), setFade: vi.fn() },
    composer: { settings: { reflections: true }, setAvatarFade: vi.fn() }, qaCamera: {}, qaCameraSnap: false, qaAvatarFade: null, boomActual: 0, cameraFade: 1,
    descentDrop: 0, fadeStale: false, guide: null, identityBoards: [], identityPlaced: false, station: { key: walk.station, bundle: walk.bundle }, catAvatar: true,
    lastAvatarPos: new THREE.Vector3(), teleported: false, bodyYaw: 0, tier: "walk", events: {}, stationScene: null,
    input: { consumeLook: () => ({ dx: 0, dy: 0, zoom: 0 }), move: () => ({ x: 0, y: 0, run: false }) },
  });
  state.startGuide(walk.polyline, Math.max(0, headS - 5), [], walk.spans, walk.nodeIds);
  state.placeCamera(1 / 60, true);
  const camera: THREE.PerspectiveCamera = state.camera, pos: THREE.Vector3 = state.pos;
  const ray = new THREE.Raycaster(), previous = camera.position.clone(), samples = [];
  let next = headS - 3, step = 0;
  while (state.guide.s < toS) {
    state.stepGuide(1 / 60);
    state.placeCamera(1 / 60);
    step = Math.max(step, camera.position.distanceTo(previous));
    previous.copy(camera.position);
    const forward = camera.getWorldDirection(new THREE.Vector3());
    trace.push({ s: state.guide.s - headS, distance: camera.position.distanceTo(pos), height: camera.position.y - pos.y,
      heading: THREE.MathUtils.radToDeg(Math.atan2(forward.x, -forward.z)), pitch: THREE.MathUtils.radToDeg(Math.asin(forward.y)), lens: camera.fov });
    if (state.guide.s < next) { if (state.guide.s < headS - 3) step = 0; continue; }
    next += every;
    camera.updateMatrixWorld();
    const hit = (far: number) => { ray.far = far; return castAll(ray, walk.parts)[0]; };
    let gap = 1;
    for (let i = 0; i < 16; i++) for (const lift of [-0.9, -0.4, 0, 0.4, 0.9]) {
      const turn = (i * Math.PI) / 8;
      ray.near = 0;
      ray.set(camera.position, new THREE.Vector3(Math.cos(turn) * Math.cos(lift), Math.sin(lift), Math.sin(turn) * Math.cos(lift)));
      gap = Math.min(gap, hit(gap)?.distance ?? gap);
    }
    const sightlines = [0.05, 0.3].filter((height) => {
      const cat = pos.clone().setY(pos.y + height), toward = cat.sub(camera.position);
      ray.set(camera.position, toward.clone().normalize());
      return hit(toward.length());
    }).length;
    // Share of the frame where one of the parts stands nearer to the lens than the cat does.
    const reach = camera.position.distanceTo(pos), across = 24, down = 15;
    let before = 0;
    for (let y = 0; y < down; y++) for (let x = 0; x < across; x++) {
      ray.setFromCamera(new THREE.Vector2(((x + 0.5) / across) * 2 - 1, 1 - ((y + 0.5) / down) * 2), camera);
      if (hit(reach)) before++;
    }
    const cat = pos.clone().setY(pos.y + 0.15).project(camera);
    samples.push({ s: state.guide.s - headS, gap, sightlines, share: before / (across * down), step, cat: Math.max(Math.abs(cat.x), Math.abs(cat.y)), fov: camera.fov });
    step = 0;
  }
  return samples;
}

type Sample = ReturnType<typeof film>[number];
const report = (samples: Sample[]) => samples.map((x) => `${x.s.toFixed(2)} gap=${x.gap.toFixed(2)} cross=${x.sightlines} share=${x.share.toFixed(2)} step=${x.step.toFixed(4)} cat=${x.cat.toFixed(2)} fov=${x.fov.toFixed(0)}`).join("\n");

let shinjuku: { down: Walk; up: Walk }, ikebukuro: Walk;
beforeAll(async () => {
  const { withCanvasStub } = await load("stations/shinjuku/test/helpers/scene-digest.ts");
  const { makeGreybox } = await load("packages/godot/src/navmesh-greybox.ts");
  const drawn = (...roots: THREE.Object3D[]) => {
    const parts: THREE.Mesh[] = [];
    for (const root of roots) {
      root.updateMatrixWorld(true);
      root.traverseVisible((o) => {
        if (!(o instanceof THREE.Mesh) || o instanceof THREE.InstancedMesh || !material(o).visible || material(o).opacity === 0) return;
        if (!/invisible|walkable|tactile|truss|wall|ceil|floor|sign|light/i.test(`${o.name} ${material(o).name}`)) parts.push(o);
      });
    }
    prepareRayTrees(parts);
    return parts;
  };
  {
    const { loadShinjukuBundle } = await load("stations/shinjuku/data/bundle.ts");
    const { buildScene } = await load("stations/shinjuku/gteki/scene.ts");
    const nav = json("stations/shinjuku/navmesh-paths.json");
    const bundle: StationBundle = loadShinjukuBundle().bundle;
    const scene: StationScene = await withCanvasStub(() => buildScene({ THREE, bundle, quality: "low" }));
    const live = makeGreybox(bundle, scene, false);
    const targets = [...live.targets.ground, ...live.targets.collider, ...live.grey.colliders, ...(scene.cameraBlockers ?? [])];
    const parts = drawn(scene.root, live.grey.root, live.connectors.root, live.stairwellCut.finish);
    const paths = new Map([...live.connectors.pathByEdge as Map<string, THREE.Vector3[]>].map(([id, path]) => [id, path.map((p) => ({ x: p.x, y: -p.z, z: p.y }))]));
    const poi = (id: string) => bundle.pois.find((p) => p.id === id)!;
    const walk = (from: string, to: string): Walk => {
      const route = routeBetween(createRouter(bundle), { kind: "poi", poi: poi(from) }, poi(to), { fare: "ticketed", stepFree: false });
      if (!route.ok) throw new Error(route.message);
      const polyline = routePolyline(bundle, route, paths, nav.edges, nav.joins);
      return { station: "shinjuku", bundle, polyline, spans: guidePaceSpans(polyline, route.steps, []), nodeIds: route.nodeIds, targets, parts };
    };
    shinjuku = { down: walk("poi:gate:1", "poi:platform:oedo"), up: walk("poi:platform:oedo", "poi:gate:1") };
  }
  {
    const { railBundle } = await load("stations/ikebukuro/scene/rail.ts");
    const jr = await load("stations/ikebukuro/scene/rail/jr.ts");
    const parsed = parseStationFiles(json("stations/ikebukuro/gteki/station.json"), json("stations/ikebukuro/gteki/graph.json"), json("stations/ikebukuro/gteki/pois.json"));
    if (!parsed.ok) throw new Error("Ikebukuro bundle failed to parse");
    const bundle: StationBundle = railBundle(parsed.bundle);
    const lane = withCanvasStub(() => jr.default({ THREE, bundle, enuToRenderer: ({ x, y, z }: { x: number; y: number; z: number }) => [x, z, -y], previewNext: true },
      json("stations/ikebukuro/data/rail/jr.json"), { root: new THREE.Group(), walkable: [], dispose() {} }));
    // The lane merges treads, risers and decks with the flights' sides. The flights run along z: leave out what is walked on.
    const parts = drawn(lane.root).map((mesh) => {
      const geometry = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry, at = geometry.getAttribute("position");
      const upright: THREE.Vector3[] = [];
      for (let i = 0; i < at.count; i += 3) {
        const face = [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(at, i + k).applyMatrix4(mesh.matrixWorld)) as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
        const normal = new THREE.Triangle(...face).getNormal(new THREE.Vector3());
        if (Math.max(Math.abs(normal.y), Math.abs(normal.z)) < 0.95) upright.push(...face);
      }
      return new THREE.Mesh(new THREE.BufferGeometry().setFromPoints(upright), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    }).filter((mesh) => mesh.geometry.getAttribute("position").count > 0);
    prepareRayTrees(parts);
    const flight = bundle.edges.find((e) => e.id === "rail:jr:jr-island-3-4-south-escalator-bottom__jr-island-3-4-south-escalator-top")!.geometry!;
    // Down from the platform: a straight approach on the flight's own axis, the drawn flight, and the concourse.
    const foot = flight[0]!, head = flight.at(-1)!;
    const polyline = [{ ...head, y: head.y + 6 }, head, foot, { ...foot, y: foot.y - 6 }]
      .map((p, i) => ({ x: p.x, y: p.y, z: p.z!, zKnown: true, stepIndex: i - 1, floorId: "b1" }));
    ikebukuro = { station: "ikebukuro", bundle, polyline, spans: guidePaceSpans(polyline, [{ mode: "walk" }, { mode: "escalator" }, { mode: "walk" }], []), nodeIds: [],
      targets: [...lane.walkable, ...(lane.colliders ?? [])], parts };
  }
}, 120_000);

/** Clear of every part, with the cat in view and no cut: what holds at every head, getting on and getting off. */
function expectClear(samples: Sample[]) {
  const log = report(samples);
  // The near plane's corner is 0.135 m from the lens at the widest shaft shot.
  expect(Math.min(...samples.map((x) => x.gap)), `lens to the nearest part\n${log}`).toBeGreaterThan(0.15);
  expect(samples.filter((x) => x.sightlines > 0), `a part between the lens and the cat\n${log}`).toEqual([]);
  expect(Math.max(...samples.map((x) => x.cat)), `cat in frame\n${log}`).toBeLessThan(0.75);
}

describe.each([["desktop", DESKTOP], ["phone", PHONE]] as const)("guided down past an escalator head, %s", (device, aspect) => {
  it.each([
    ["Shinjuku B1", () => shinjuku.down, 0],
    ["Shinjuku B4", () => shinjuku.down, 1],
    ["Ikebukuro JR platform", () => ikebukuro, 0],
  ] as const)("%s: stays clear and close, and settles like the middle of the ride", (_, walk, index) => {
    const { fromS: headS, toS } = rides(walk())[index]!;
    const samples = film(walk(), headS, aspect, headS + 5);
    const log = report(samples);
    expectClear(samples);
    // The treads carry the lens 0.0083 m a frame, and it rides along without rising or sinking of its own.
    expect(Math.max(...samples.filter((x) => x.s > 0.3).map((x) => x.step)), `lens travel on the treads\n${log}`).toBeLessThan(0.0105);
    // Handrails, guards and slab edges in front of the cat. A phone's narrow frame sees few of them.
    const share = (from: number) => Math.max(...samples.filter((x) => x.s >= from).map((x) => x.share));
    if (device === "phone") expect(share(-3), `share before the cat\n${log}`).toBeLessThan(0.05);
    else {
      // The ride's own handrails and the edge of the well flank the lens until it has passed under the floor.
      expect(share(-3), `share before the cat\n${log}`).toBeLessThan(0.38);
      const middle = film(walk(), (headS + toS) / 2 + 3, aspect, (headS + toS) / 2 + 0.4);
      expect(share(3.5), `share before the cat past the head, against the middle of the ride\n${log}`).toBeLessThan(middle[0]!.share + 0.03);
    }
  }, 60_000);
});

/** Fastest speed (per second) and sharpest change of speed between two frames (per second, in one frame) of each value. */
function motion(frames: Frame[]) {
  const speed = (key: keyof Frame) => frames.slice(1).map((f, i) => {
    const d = f[key] - frames[i]![key];
    return (key === "heading" ? ((d + 540) % 360) - 180 : d) * 60;
  });
  return Object.fromEntries((["distance", "height", "heading", "pitch", "lens"] as const).map((key) => {
    const v = speed(key);
    return [key, { from: frames[0]![key], to: frames.at(-1)![key], low: Math.min(...frames.map((f) => f[key])), high: Math.max(...frames.map((f) => f[key])),
      fastest: Math.max(...v.map(Math.abs)), jerk: Math.max(...v.slice(1).map((x, i) => Math.abs(x - v[i]!))) }];
  })) as Record<"distance" | "height" | "heading" | "pitch" | "lens", { from: number; to: number; low: number; high: number; fastest: number; jerk: number }>;
}

describe.each([["desktop", DESKTOP], ["phone", PHONE]] as const)("closing in on the head, %s", (_, aspect) => {
  it.each([["Shinjuku B1", 0], ["Shinjuku B4", 1]] as const)("%s: the lens does not open and shut again, and no part of the move starts abruptly", (name, index) => {
    const { fromS: headS } = rides(shinjuku.down)[index]!, frames: Frame[] = [];
    film(shinjuku.down, headS, aspect, headS + 1.5, 9, frames);
    const near = motion(frames.filter((f) => f.s >= -1.5));
    const log = `${name}\n${Object.entries(near).map(([k, v]) => `${k}: ${Object.entries(v).map(([n, x]) => `${n} ${x.toFixed(3)}`).join(", ")}`).join("\n")}`;
    expect(near.lens.high - near.lens.from, log).toBeLessThan(2);
    expect(near.lens.jerk, log).toBeLessThan(2);
    expect(near.pitch.jerk, log).toBeLessThan(8);
    expect(near.heading.jerk, log).toBeLessThan(12);
    expect(near.height.jerk, log).toBeLessThan(0.05);
    expect(near.distance.jerk, log).toBeLessThan(0.15);
  }, 60_000);
});

it.each([["desktop", DESKTOP], ["phone", PHONE]] as const)("guided up past the Shinjuku heads, %s: stays clear", (_, aspect) => {
  for (const { toS } of rides(shinjuku.up)) expectClear(film(shinjuku.up, toS, aspect, toS + 3, 0.5));
}, 60_000);
