// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { expect, it, vi } from "vitest";
import { parseStationFiles, validateBundle } from "../../packages/schema/src/index.ts";
import { createRouter } from "../../packages/navigation/src/index.ts";
import { route } from "../../pilots/shin-koenji/scene/route.ts";
import { DOORS, HEADWAY, PASS, TRACK, heardAt, passAt, trainAt } from "../../pilots/shin-koenji/scene/train.ts";
import { rumbleLevel, trainSoundCues } from "../../stations/shinjuku/gteki/train-sound.ts";
import { manifest, graph, places } from "../../pilots/shin-koenji/pipeline/data.ts";

it("keeps the entire illustrative walk outside real guidance", () => {
  const parsed = parseStationFiles(manifest, graph, places);
  expect(parsed.ok, JSON.stringify(parsed.issues)).toBe(true);
  const bundle = parsed.bundle!;
  expect(validateBundle(bundle).filter(i => i.level === "error")).toEqual([]);
  expect(bundle.station.synthetic).toBe(false);
  expect(bundle.floors.every(f => f.elevationM === null)).toBe(true);
  expect(bundle.pois.map(p => p.connectorNodeIds[0])).toEqual([
    "exit1", "gate1", "platform1", "underpass", "platform2", "gate2", "exit2",
  ]);
  expect(bundle.nodes.map(n => n.position)).toEqual(route.map(p => ({ x: p.x, y: -p.z || 0, z: p.y })));
  expect(bundle.edges.map(e => [e.from, e.to])).toEqual(route.slice(1).map((p, i) => [route[i]!.id, p.id]));
  expect(bundle.edges.filter(e => e.mode === "gate")).toHaveLength(2);
  expect(bundle.edges.every(e => e.verification === "geometry_only" && e.accessEvidence === null && e.wheelchair === null)).toBe(true);
  const router = createRouter(bundle);
  for (const stepFree of [true, false]) for (const e of bundle.edges) {
    expect(router.isTraversable(e, { fare: "ticketed", stepFree })).toBe(false);
  }
  for (const [a, b] of [["exit1", "platform1"], ["exit2", "platform2"], ["exit1", "exit2"]] as const) {
    expect(router.route(a, b).ok).toBe(false);
    expect(router.route(b, a).ok).toBe(false);
  }
});

// The city shells are a local download. Everything the walker meets below the street is authored or shared kit.
vi.mock("../../stations/shared/plateau-city/city.ts", () => ({
  loadCityBackdrop: async ({ THREE }: any) => ({ root: new THREE.Group(), dispose() {} }),
}));

/** The app's own modules, untyped here: they belong to the app's tsconfig, and only stations and apps resolve "three". */
const app = (path: string): Promise<any> => import(/* @vite-ignore */ new URL("../../" + path, import.meta.url).href);

/** Side 1 is the south bank. Side -1 is the north one, given in the same coordinates half a turn round. */
async function gateWalk(quality: "high" | "low") {
  const [THREE, { Explorer }, { InteractionController }, { explorerTargets }, { buildScene }] = await Promise.all([
    app("stations/shared/node_modules/three/build/three.module.js"), app("apps/web/src/explorer/explorer.ts"),
    app("apps/web/src/explorer/interaction.ts"), app("apps/web/src/explorer/raycast.ts"),
    app("pilots/shin-koenji/gteki/scene.ts"),
  ]);
  const scene = await buildScene({ THREE, quality });
  scene.root.updateMatrixWorld(true);
  const targets = explorerTargets(scene.walkable, scene.colliders, scene.cameraBlockers);
  const solids = targets.collider.map((object: any) => ({ object, box: new THREE.Box3().setFromObject(object) }));
  const walker = Object.assign(Object.create(Explorer.prototype), {
    mode: "walk", interactionController: new InteractionController([]), events: {}, walls: [], greyboxOpenings: [],
    walkable: scene.walkable, colliders: scene.colliders, ray: new THREE.Raycaster(),
    groundTargets: targets.ground, sceneColliderTargets: new Set(targets.collider),
    pos: new THREE.Vector3(), yaw: 0, pitch: 0, camDistance: 3,
    input: { consumeLook: () => ({ dx: 0, dy: 0, zoom: 0 }), move: () => ({ x: 0, y: 1, run: false }) },
  });
  /** Hold W along (dx, dz) with the app's own walk step until `reach` metres away or stopped. */
  function hold(side: number, x: number, z: number, dx: number, dz: number, reach: number) {
    const start = new THREE.Vector3(side * x, -4, side * z);
    walker.pos.copy(start);
    walker.yaw = Math.atan2(-side * dx, -side * dz);
    walker.colliderTargets = solids.filter((s: any) => s.box.distanceToPoint(start) < reach + 2).map((s: any) => s.object);
    for (let frame = 0; frame < 600 && walker.pos.distanceTo(start) < reach; frame++) {
      const last = walker.pos.clone();
      walker.stepWalk(1 / 60);
      if (walker.pos.distanceTo(last) < 1e-5) break;
    }
    return { x: side * walker.pos.x, z: side * walker.pos.z };
  }
  /** The bank's collider bounds, and the drawn vertices between knee and reader height. */
  function bank(side: number) {
    const cabinets = solids.filter((s: any) => s.object.name.startsWith("COL_cabinet") && Math.abs(s.box.min.x) < 15 && s.box.min.z * side > 0)
      .map(({ box }: any) => side > 0 ? [box.min.x, box.max.x] : [-box.max.x, -box.min.x]).sort((a: number[], b: number[]) => a[0]! - b[0]!) as [number, number][];
    const aisles = cabinets.slice(1).map((c, i) => ({ x: (cabinets[i]![1] + c[0]) / 2, width: c[0] - cabinets[i]![1] }));
    const drawn: number[] = [], at = new THREE.Matrix4(), v = new THREE.Vector3();
    scene.root.getObjectByName("kit gate").traverse((mesh: any) => {
      if (!mesh.isInstancedMesh) return;
      const position = mesh.geometry.getAttribute("position");
      for (let i = 0; i < mesh.count; i++) for (let j = 0; j < position.count; j++) {
        mesh.getMatrixAt(i, at);
        v.fromBufferAttribute(position, j).applyMatrix4(at);
        if (v.z * side > 0 && v.y > -3.9 && v.y < -3) drawn.push(v.x * side);
      }
    });
    return { cabinets, aisles, drawn };
  }
  /** Bounds of every drawn instance, by mesh group name prefix. */
  function drawnBoxes(prefix: string) {
    const out: any[] = [], at = new THREE.Matrix4();
    scene.root.traverse((mesh: any) => {
      if (!mesh.isInstancedMesh || !(mesh.parent.name.startsWith(prefix) || mesh.name.startsWith(prefix))) return;
      mesh.geometry.computeBoundingBox();
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, at);
        out.push(mesh.geometry.boundingBox.clone().applyMatrix4(at));
      }
    });
    return out;
  }
  return { hold, bank, drawnBoxes, solids, THREE, scene };
}

it.each(["high", "low"] as const)("lets the player through every open gate aisle and nowhere else (%s)", async quality => {
  const { hold, bank, drawnBoxes, solids, THREE, scene } = await gateWalk(quality);
  const near = 21.65, far = 20.35;
  for (const side of [1, -1]) {
    const { cabinets, aisles, drawn } = bank(side);
    expect(aisles).toHaveLength(4);
    // The wide aisle stays on the tactile path.
    expect(aisles[3]!.x).toBeCloseTo(-9, 3);
    const stuck: string[] = [], leaked: string[] = [];
    for (const [i, { x, width }] of aisles.entries()) {
      expect(drawn.filter(v => Math.abs(v - x) < width / 2 - 0.02), `drawn inside aisle ${i}`).toEqual([]);
      for (const dir of [-1, 1]) for (const degrees of [0, 15, -15, 30, -30]) for (const off of [0, 0.1, -0.1]) {
        const turn = degrees * Math.PI / 180;
        const end = hold(side, x + off - Math.tan(turn) * 0.9, (dir < 0 ? near : far) - dir * 0.9, Math.sin(turn), dir * Math.cos(turn), 2.9);
        if ((end.z - (dir < 0 ? far : near)) * dir < 0.3) stuck.push(`aisle ${i} dir ${dir} ${degrees} deg off ${off}: ${end.x.toFixed(2)}, ${end.z.toFixed(2)}`);
      }
    }
    // Straight at the whole line, wall to wall: only a body that fits an aisle comes out.
    // The twelve body rays may shave up to 6 cm off a corner.
    const middles = cabinets.map(([a, b]) => (a + b) / 2);
    for (const x of [...Array.from({ length: 83 }, (_, i) => -13.6 + i * 0.1), ...middles]) for (const dir of [-1, 1]) {
      if (aisles.some(a => Math.abs(x - a.x) < a.width / 2 - 0.3 + 0.06)) continue;
      const end = hold(side, x, 21 - dir * 1.55, 0, dir, 2.7);
      if ((end.z - 21) * dir > 0) leaked.push(`${x.toFixed(2)} dir ${dir}: ${end.x.toFixed(2)}, ${end.z.toFixed(2)}`);
    }
    for (const x of [-20, -9, 6]) for (const dx of [-0.5, 0, 0.5]) {
      const end = hold(side, x, 5.4, dx, -1, 3);
      if (end.z < 4.3) leaked.push(`platform barrier ${x}: ${end.z.toFixed(2)}`);
    }
    expect(stuck, `side ${side} stuck`).toEqual([]);
    expect(leaked, `side ${side} leaked`).toEqual([]);
  }
  // Both closed lifts: beside gate 1, and behind its own gate at the end of platform 2.
  expect(hold(1, -6.6, 24, 1, 0, 3).x).toBeLessThan(-5.13);
  expect(hold(-1, 55.5, 7.25, 1, 0, 6).x).toBeLessThan(59.84);

  // The deck is walkable past the last door on both sides, and shut along the whole edge and at both ends.
  for (const side of [1, -1]) {
    for (const dx of [-1, 1]) for (const x of [4, 16, 28, 40]) expect(Math.abs(hold(side, dx * x, 7, dx, 0, 12).x)).toBeGreaterThan(x + 11.9);
    for (const dx of [-1, 1]) expect(Math.abs(hold(side, dx * 57, 7, dx, 0, 6).x)).toBeLessThan(TRACK.deckHalf);
    for (let x = -58; x <= 58; x += 4) expect(hold(side, x, 5.4, 0, -1, 3).z).toBeGreaterThan(4.3);
  }
  // A 2.78 m car on either track, 108 m long and 3.48 m above the rails, meets nothing drawn or solid.
  const half = TRACK.carWidth / 2, body = (side: number) => new THREE.Box3(
    new THREE.Vector3(-TRACK.trainHalf, TRACK.railTop + 0.25, side * TRACK.z - half),
    new THREE.Vector3(TRACK.trainHalf, TRACK.railTop + 3.48, side * TRACK.z + half));
  const parts = [...drawnBoxes("M03"), ...drawnBoxes("kit doors"), ...drawnBoxes("kit edge"), ...drawnBoxes("kit column")];
  expect(parts.length).toBeGreaterThan(1000);
  for (const side of [1, -1]) {
    expect(parts.filter(p => p.intersectsBox(body(side)))).toEqual([]);
    expect(solids.filter((s: any) => s.box.intersectsBox(body(side)))).toEqual([]);
  }
  // Eighteen door modules a side, centred on the shared train doors.
  const modules = drawnBoxes("kit doors").filter(p => p.max.x - p.min.x > 5.5);
  for (const side of [1, -1]) {
    const centres = new Set(modules.filter(p => p.min.z * side > 0).map(p => Math.round((p.min.x + p.max.x) * 50) / 100 || 0));
    expect([...centres].sort((a, b) => a - b)).toEqual(DOORS);
  }
  // Supports: one evenly spaced row, none doubled.
  const supports = [...new Set(drawnBoxes("kit column").map(p => Math.round((p.min.x + p.max.x) * 50) / 100))].sort((a, b) => a - b);
  expect(supports).toEqual(Array.from({ length: 24 }, (_, i) => -57.5 + i * 5));
  // Under the lowered passage ceiling, nothing drawn hangs below two metres.
  const head = new THREE.Box3(new THREE.Vector3(-0.9, -7.8, -4.9), new THREE.Vector3(0.9, -6, 4.9));
  expect(parts.filter(p => p.intersectsBox(head))).toEqual([]);
  // Frame hook: the far platform ends and track are drawn from the platform, and left out of the passage below.
  const camera = new THREE.PerspectiveCamera(), end = scene.root.getObjectByName("kit edge east");
  const seen = (y: number, z: number) => {
    camera.position.set(0, y, z);
    scene.update(0.1, 7, camera);
    return [end.visible, scene.root.getObjectByName("M03 track").visible];
  };
  expect(seen(-2.4, 7)).toEqual([true, true]);
  expect(seen(-6.4, 0)).toEqual([false, false]);
  scene.dispose();
}, 120_000);

it("passes only out of sight, with light and sound from one place and no stopping cues", () => {
  const cues: string[] = [];
  let before = heardAt(passAt(0), { x: 0, y: -2.4, z: 7 }).tt, passes = 0, was = false;
  for (let i = 0; i <= HEADWAY * 20; i++) {
    const elapsed = i / 10, ear = { x: 0, y: -2.4, z: 7 };
    const pass = passAt(elapsed), heard = heardAt(pass, ear);
    cues.push(...trainSoundCues(before, heard.tt, HEADWAY));
    before = heard.tt;
    expect(Boolean(heard.pos)).toBe(Boolean(pass));
    if (pass && !was) passes++;
    was = Boolean(pass);
    if (!pass) continue;
    // Beyond the platform, on the side its train would arrive from: right, facing the track.
    expect(pass.x * pass.side).toBeGreaterThan(TRACK.deckHalf + 5);
    expect(rumbleLevel(heard.tt)).toBeGreaterThan(0);
    const lamp = Math.atan2(pass.z - ear.z, pass.x - ear.x), sound = Math.atan2(heard.pos!.z - ear.z, heard.pos!.x - ear.x);
    expect(sound).toBeCloseTo(lamp, 6);
    expect(heardAt(pass, { x: -9, y: 1.6, z: 43 }).pos).toBeNull();
  }
  expect(cues).toEqual([]);
  expect(passes).toBe(5);
  expect(passAt(0)!.power).toBeCloseTo(0);
  expect(passAt(PASS.seconds / 2)!.power).toBeCloseTo(1);
  expect(passAt(PASS.seconds - 0.01)!.power).toBeLessThan(0.001);
});

/** Elapsed seconds at which `side` is `t` seconds into its 120 s cycle. */
const cycle = (side: 1 | -1, t: number) => side === 1 ? t : t + HEADWAY / 2;

it("stands a train centred at all 18 doors on both platforms from 14 to 40 s", () => {
  // Six 18.0 m cars with doors at -6, 0 and +6 m around each car centre.
  const carDoors = Array.from({ length: 6 }, (_, car) => (car - 2.5) * 18).flatMap(c => [-6, 0, 6].map(d => c + d)).sort((a, b) => a - b);
  expect(carDoors).toEqual(DOORS);
  for (const side of [1, -1] as const) {
    for (let t = 14; t <= 40; t += 0.25) {
      const train = trainAt(cycle(side, t), side);
      expect(train, `side ${side} at ${t} s`).not.toBeNull();
      expect(train!.phase, `side ${side} at ${t} s`).not.toBe("away");
      expect(train!.along, `side ${side} at ${t} s`).toBe(0);
      // The train moved -x in its platform frame, so each car door sits at side * (d - along).
      expect(carDoors.map(d => side * (d - train!.along)).sort((a, b) => a - b), `side ${side} doors`).toEqual(DOORS);
    }
    expect(trainAt(cycle(side, 13.9), side)!.along, `side ${side} before stopping`).toBeLessThan(0);
    expect(trainAt(cycle(side, 40.1), side)!.along, `side ${side} after leaving`).toBeGreaterThan(0);
  }
});

it("keeps the doors shut while the train moves and boards only while they are fully open", () => {
  for (const side of [1, -1] as const) {
    const dt = 1 / 60;
    let boarded = 0, closing = 0, opening = 0;
    for (let t = 0; t < HEADWAY; t += dt) {
      const train = trainAt(cycle(side, t), side);
      if (!train) continue;
      const next = trainAt(cycle(side, t + dt), side);
      if (train.phase === "approach" || train.phase === "leaving") expect(train.open, `side ${side} moving at ${t} s`).toBe(0);
      if (next && Math.abs(next.along - train.along) > 0) expect(train.open, `side ${side} moving at ${t} s`).toBe(0);
      if (train.phase === "closing") { closing++; expect(train.boarding, `side ${side} closing at ${t} s`).toBe(false); }
      if (train.phase === "opening") { opening++; expect(train.boarding, `side ${side} opening at ${t} s`).toBe(false); }
      if (train.boarding) {
        boarded++;
        expect(train.phase, `side ${side} boarding at ${t} s`).toBe("open");
        expect(train.along, `side ${side} boarding at ${t} s`).toBe(0);
        expect(train.open, `side ${side} boarding at ${t} s`).toBe(1);
      }
    }
    expect(opening).toBeGreaterThan(0);
    expect(closing).toBeGreaterThan(0);
    expect(boarded).toBeGreaterThan(0);
  }
});

it("moves continuously at 60 Hz across two cycles and has no train before 0 s or after 54 s", () => {
  for (const side of [1, -1] as const) {
    expect(trainAt(-1 / 60, side)).toBeNull();
    expect(trainAt(-10, side)).toBeNull();
    expect(trainAt(cycle(side, 54), side)).toBeNull();
    expect(trainAt(cycle(side, 100), side)).toBeNull();
    expect(trainAt(cycle(side, 0), side)).not.toBeNull();
    expect(trainAt(cycle(side, 53.9), side)).not.toBeNull();
    let prev = trainAt(0, side), travelled = 0;
    for (let i = 1; i <= 2 * HEADWAY * 60; i++) {
      const train = trainAt(i / 60, side);
      if (prev && train) {
        const step = Math.abs(train.along - prev.along);
        // A 108 m train clears the 120 m deck by 54 s: under 30 m/s a 1/60 s step stays within 0.5 m.
        expect(step, `side ${side} at ${(i / 60).toFixed(3)} s`).toBeLessThanOrEqual(0.5);
        travelled += step;
      }
      prev = train;
    }
    expect(travelled).toBeGreaterThan(100);
  }
});

it("runs the platforms 60 s apart and never opens doors on both at once", () => {
  const doorsOpen = { 1: 0, "-1": 0 };
  for (let t = 0; t < HEADWAY; t += 0.05) {
    const a = trainAt(t, 1), b = trainAt(t, -1);
    expect(b, `platform 2 at ${t} s`).toEqual(trainAt(t + HEADWAY / 2, 1));
    expect(Boolean(a && b && a.open > 0 && b.open > 0), `both open at ${t} s`).toBe(false);
    expect(Boolean(a?.boarding && b?.boarding), `both boarding at ${t} s`).toBe(false);
    if (a) doorsOpen[1] = Math.max(doorsOpen[1], a.open);
    if (b) doorsOpen["-1"] = Math.max(doorsOpen["-1"], b.open);
  }
  expect(doorsOpen).toEqual({ 1: 1, "-1": 1 });
  // One stops while the other is away.
  expect(trainAt(74, 1)).toBeNull();
  expect(trainAt(74, -1)!.along).toBe(0);
});

it("publishes exactly the two Koenji trials and isolates them from private routing", async () => {
  const { discoverStations, publishableAssets, gtekiStations } = await app("apps/web/stations-plugin.ts");
  const { trials } = await app("apps/web/trials.ts");
  const root = (path: string) => decodeURIComponent(new URL("../../" + path, import.meta.url).pathname);
  const regular = discoverStations([root("stations")]).map((s: any) => s.dir);
  const pilots = ["shin-koenji", "koenji"];
  for (const id of pilots) expect(regular).not.toContain(id);
  const shipped = discoverStations([root("stations")], null, trials);
  expect(shipped.map((s: any) => s.dir)).toEqual([...regular, ...pilots]);
  expect(shipped.filter((s: any) => s.trial).map((s: any) => s.dir)).toEqual(pilots);
  // The station files and the PLATEAU shells pass the same publication rules as every other station.
  const published = publishableAssets(shipped);
  for (const id of pilots) expect([...published.get(id)]).toEqual(["assets/city.glb"]);
  const code = (roots: string[], options: object) => {
    const plugin = gtekiStations(roots, options);
    plugin.configResolved({ command: "serve", root: root("apps/web") });
    return plugin.load("\0virtual:gteki-stations") as string;
  };
  const publicCode = code([root("stations")], { trials });
  expect(publicCode.match(/trial: true/g)).toHaveLength(2);
  const roots = [root("stations"), root("pilots")];
  const preview = code(roots, { trials });
  expect(preview).not.toContain("trial: true");
  const privateOptions = { trials, overlay: root("no-overlay") };
  const privateCode = code([root("stations")], privateOptions);
  const privatePreview = code(roots, privateOptions);
  for (const id of pilots) {
    const listed = (text: string) => text.split(`dir: "${id}"`).length - 1;
    expect(listed(publicCode)).toBe(1);
    expect(listed(preview)).toBe(1);
    expect(listed(privateCode)).toBe(0);
    expect(listed(privatePreview)).toBe(0);
  }
  for (const id of regular) expect(privatePreview).toContain(`dir: "${id}"`);
});

it("keeps street labels local to the exit beside the player", async () => {
  const [THREE, { buildScene }] = await Promise.all([
    app("stations/shared/node_modules/three/build/three.module.js"),
    app("pilots/shin-koenji/gteki/scene.ts"),
  ]);
  const scene = await buildScene({ THREE, quality: "low" });
  try {
    const at = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    const exits = [at(-9, 0, 43), at(9, 0, -43)];
    for (const [own, other] of [[exits[0], exits[1]], [exits[1], exits[0]]] as const) {
      const range = scene.labelRangeAt?.(own) ?? null;
      expect(range).toBe(25);
      expect(own.distanceTo(other)).toBeGreaterThan(range!);
      expect(own.distanceTo(own)).toBeLessThanOrEqual(range!);
      const near = at(own.x + (own.z > 0 ? 25 : -25), 0, own.z);
      expect(near.distanceTo(own)).toBeCloseTo(25, 5);
      expect(scene.labelRangeAt?.(near)).toBe(25);
      expect(near.distanceTo(other)).toBeGreaterThan(25);
    }
    // The ticket hall, both platforms and the underpass keep the long-range labels.
    for (const p of [at(-4, -4, 18), at(-9, -4, 21), at(-9, -4, 10), at(9, -4, -10), at(9, -4, -21), at(0, -8, 0)]) {
      expect(scene.labelRangeAt?.(p)).toBeNull();
    }
  } finally {
    scene.dispose();
  }
});
