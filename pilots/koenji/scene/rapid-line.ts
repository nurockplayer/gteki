// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/** The Chūō Rapid at the rapid island: ten-car E233s on tracks 3 (from Shinjuku) and 4 (to Shinjuku), their clock,
 * and where a player boards and steps off. Door positions come from the shared series table and nowhere else. */
import type { SceneContext } from "../../../packages/scene-api/src/index.ts";
import { doorMaterial, leaves, type Leaf } from "../../../stations/shared/rolling-stock/doors.ts";
import { SERIES } from "../../../stations/shared/rolling-stock/series.ts";

type Three = SceneContext["THREE"];
type Material = InstanceType<Three["Material"]>;
type Geometry = InstanceType<Three["BufferGeometry"]>;
type Group = InstanceType<Three["Group"]>;
/** Reads a car GLB by file name. Left out, bodies.ts fetches it. */
type FetchCar = (file: string) => Promise<InstanceType<Three["Object3D"]>>;

/** The rapid island in railway.ts: axis, half width, platform level. */
const AXIS = -7.5, HALF = 4.5, DECK = 8;
/** Guards and kerb round its stair opening. */
const STAIR: Rect = { x: [-21.4, -11], z: [AXIS - 1.54, AXIS + 1.54] };
/** Rail top on the viaduct, and the x where the track run ends. */
const RAIL = 6.93, WORLD_END = 138;
/** The edge strips stand 52 mm proud of the slab and the bodies are 1.483 m a side, so a train on the track centre
 * would cut into them. It runs this much further from the platform. */
const CLEAR = 0.07;
const CARS = 10, CAR = 20, BODY = 19.5, SIDE = 1.475, FLOOR = 1.13, DOOR = 1.3;

export type RapidTrack = 3 | 4;
export type RapidPhase = "away" | "approach" | "stopped" | "opening" | "open" | "closing" | "closed" | "leaving";
interface Rect { x: readonly [number, number]; z: readonly [number, number] }
export interface StepOff { x: number; y: number; z: number; /** Unit direction away from the train. */ facing: { x: 0; z: -1 | 1 }; /** What stands in the way, if anything does. */ blocked: "stair" | null }
export interface RapidDoor { track: RapidTrack; /** 0 to 39 from the west end of the platform. */ index: number; /** 0 to 9 from the west end. */ car: number; x: number; /** Platform edge. */ z: number; stepOff: StepOff }
export interface Boarding { track: RapidTrack; door: RapidDoor; /** One stop of one train; the next train has another. */ service: string }

/** Side of the island each track is on, and the way its trains run. Shinjuku is toward +x. */
const TRACKS = { 3: { side: 1, run: -1 }, 4: { side: -1, run: 1 } } as const;
const NUMBERS = [3, 4] as const;
const carCentre = (car: number) => (car - (CARS - 1) / 2) * CAR;
const carEnd = (car: number) => car === 0 ? -1 : car === CARS - 1 ? 1 : 0;
const carDoors = (car: number): readonly number[] => {
  const { lead, mid } = SERIES.e233, end = carEnd(car);
  return end < 0 ? lead : end > 0 ? lead.map(d => -d).reverse() : mid;
};

/** Clear of the edge wall for a 0.3 m walker. The stair is reported rather than stepped round. */
export function stepOff(track: RapidTrack, x: number, stair: Rect = STAIR): StepOff {
  const { side } = TRACKS[track], z = AXIS + side * (HALF - 1.2), reach = 0.3;
  const inside = x > stair.x[0] - reach && x < stair.x[1] + reach && z > stair.z[0] - reach && z < stair.z[1] + reach;
  return { x, y: DECK, z, facing: { x: 0, z: side > 0 ? -1 : 1 }, blocked: inside ? "stair" : null };
}
/** All 80 platform-side doors of the two stopped trains. */
export const rapidDoors: readonly RapidDoor[] = NUMBERS.flatMap(track => Array.from({ length: CARS }, (_, car) => car)
  .flatMap(car => carDoors(car).map(d => ({ car, x: carCentre(car) + d })))
  .map((d, index) => ({ track, index, ...d, z: AXIS + TRACKS[track].side * HALF, stepOff: stepOff(track, d.x) })));

/** Seconds from the start of a cycle at which each phase ends. */
const ENDS: readonly (readonly [RapidPhase, number])[] = [["approach", 20], ["stopped", 21.5], ["opening", 23.5], ["open", 48.5], ["closing", 50.5], ["closed", 52], ["leaving", 74], ["away", 90]];
export const RAPID_CYCLE = 90;
const OPEN_AT = 23.5, TRAVEL = WORLD_END + CARS * CAR / 2;
/** Where a train is `seconds` into its cycle: metres travelled past the stop, and door opening from 0 to 1. */
function pose(seconds: number) {
  const i = ENDS.findIndex(e => seconds < e[1]), [phase, end] = ENDS[i]!, start = i ? ENDS[i - 1]![1] : 0, p = (seconds - start) / (end - start);
  const along = phase === "approach" ? -TRAVEL * (1 - p) ** 2 : phase === "leaving" ? TRAVEL * p ** 2 : 0;
  return { phase, along, open: phase === "opening" ? p : phase === "open" ? 1 : phase === "closing" ? 1 - p : 0 };
}

/** The same material, dissolving over the last metres of the viaduct so a train never hangs in the air past it. */
function endsAtViaduct<M extends Material>(source: M): M {
  const m = source.clone() as M;
  m.onBeforeCompile = (s, renderer) => {
    source.onBeforeCompile(s, renderer);
    s.vertexShader = "varying float vRapidX;\n" + s.vertexShader.replace("#include <fog_vertex>", `#include <fog_vertex>
      {vec4 q=vec4(transformed,1.);
      #ifdef USE_INSTANCING
      q=instanceMatrix*q;
      #endif
      vRapidX=(modelMatrix*q).x;}`);
    s.fragmentShader = "varying float vRapidX;\n" + s.fragmentShader.replace("#include <clipping_planes_fragment>", `#include <clipping_planes_fragment>
      if(${WORLD_END.toFixed(1)}-abs(vRapidX)<12.*fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453))discard;`);
  };
  m.customProgramCacheKey = () => source.customProgramCacheKey() + "|koenji-rapid";
  return m;
}

type Box = readonly [x: number, y: number, z: number, w: number, h: number, d: number, color: number];
/** Cabin of one car; with `plain`, also the sides, roof and ends that the CAD body would bring. Local z runs along the train. */
function carBoxes(car: number, plain: boolean) {
  const zc = carCentre(car), end = carEnd(car), cab = end ? SERIES.e233.cab : 0, L = BODY, room = L - cab, mid = zc - end * cab / 2;
  const solid: Box[] = [[0, FLOOR - 0.08, zc, 2.8, 0.14, L, 0x9b9a95], [0, 3.42, mid, 2.7, 0.05, room, 0xf2f2ee]], lit: Box[] = [];
  if (end) solid.push([0, (FLOOR + 3.42) / 2, zc + end * (L / 2 - cab), 2.8, 3.42 - FLOOR, 0.06, 0xe9e7e0]);
  if (plain) {
    solid.push([0, 0.75, zc, 2.3, 0.5, L - 1, 0x2c3237], [0, 3.6, zc, 2.8, 0.1, L, 0x9da5aa]);
    for (const e of [-1, 1]) solid.push([0, 2.3, zc + e * (L / 2 - 0.04), 2.8, 2.5, 0.08, e === end ? 0xf1f1ee : 0xc3c8ca]);
    if (end) solid.push([0, 2.55, zc + end * (L / 2 + 0.01), 2.4, 1.1, 0.04, 0x1d262c]);
  }
  for (const s of [-1, 1]) {
    lit.push([s * 0.62, 3.38, mid, 0.13, 0.05, room - 0.8, 0xfff6e6]);
    const x = s * (SIDE - 0.035);
    if (plain) solid.push([x, 3.28, zc, 0.07, 0.6, L, 0xc3c8ca]);
    const cuts = [-L / 2, ...carDoors(car).flatMap(d => [d - DOOR / 2, d + DOOR / 2]), L / 2];
    for (let i = 0; i < cuts.length; i += 2) {
      const a = cuts[i]!, b = cuts[i + 1]!, z = zc + (a + b) / 2, len = b - a;
      if (plain) solid.push([x, 1.45, z, 0.07, 0.9, len, 0xc3c8ca], [x, 2.44, z, 0.07, 1.08, len, 0x303941], [s * (SIDE + 0.003), 1.61, z, 0.006, 0.4, len, 0xf26a21]);
      // Seats between the doors, and at a car end that has no cab.
      const inCab = end < 0 ? i === 0 : end > 0 && i + 2 === cuts.length;
      if (!inCab) solid.push([s * 1.16, 1.5, z, 0.46, 0.14, len - 0.3, 0xc96a35], [s * 1.36, 1.82, z, 0.08, 0.5, len - 0.3, 0xc96a35], [s * 1.2, 2.94, z, 0.36, 0.03, len - 0.2, 0xc9ced1]);
    }
    for (const d of carDoors(car)) solid.push([s * 1.42, FLOOR - 0.01, zc + d, 0.1, 0.04, DOOR, 0xffbd16]);
  }
  return { solid, lit };
}

export interface RapidTrain { track: RapidTrack; group: Group; phase: RapidPhase; /** Metres past the stop, in the running direction. */ along: number; /** 0 to 1. */ open: number; service: string }

/** Add `group` to the scene, `load()` when the trains are wanted and `update()` each frame. */
export function rapidLine(T: Three) {
  const group = new T.Group(); group.name = "koenji-rapid-line";
  // The two tracks run half a cycle apart.
  const trains = NUMBERS.map((track, i) => ({ track, group: new T.Group(), start: -i * RAPID_CYCLE / 2, opening: { value: 0 }, phase: "away" as RapidPhase, along: 0, open: 0, service: "" }));
  const materials: Material[] = [], geometries: Geometry[] = [];
  let clock = 0, ready = false, gone = false, loading: Promise<"body" | "simple"> | undefined;

  function update(seconds: number) {
    clock = seconds;
    for (const t of trains) {
      const n = Math.floor((seconds - t.start) / RAPID_CYCLE), now = pose(seconds - t.start - n * RAPID_CYCLE);
      Object.assign(t, now, { service: `${t.track}:${t.start}:${n}` });
      t.opening.value = now.open;
      t.group.position.x = TRACKS[t.track].run * now.along;
      t.group.visible = now.phase !== "away";
    }
  }

  function boxes(list: Box[], material: Material) {
    const geometry = new T.BoxGeometry(), mesh = new T.InstancedMesh(geometry, material, list.length), m = new T.Matrix4(), c = new T.Color();
    list.forEach(([x, y, z, w, h, d, color], i) => { mesh.setMatrixAt(i, m.makeScale(w, h, d).setPosition(x, y, z)); mesh.setColorAt(i, c.set(color)); });
    geometries.push(geometry); materials.push(material);
    return mesh;
  }
  async function build(fetchCar?: FetchCar) {
    // Imported here, so a scene that never asks for trains does not fetch the loader either.
    const body = await import("../../../stations/shared/rolling-stock/bodies.ts")
      .then(async m => { await m.loadShells({}, fetchCar); return m.shell("chuo"); })
      .catch(error => { console.warn("Koenji rapid: car bodies did not load, using the simple train", error); return undefined; });
    if (gone) return "simple" as const;
    const own = new Map<Material, Material>();
    const cars = Array.from({ length: CARS }, (_, car) => ({ car, z: carCentre(car), end: carEnd(car) as -1 | 0 | 1, pantograph: !carEnd(car) && car % 3 === 1 }));
    for (const t of trains) {
      const { side } = TRACKS[t.track], parts = cars.map(c => carBoxes(c.car, !body));
      t.group.name = `koenji-rapid-${t.track}`;
      // Local +z runs along world +x, so local +x faces −z: the platform for track 3.
      t.group.rotation.y = Math.PI / 2;
      t.group.position.set(0, RAIL, AXIS + side * (HALF + 1.5 + CLEAR));
      body?.add(t.group, cars);
      t.group.traverse(o => {
        if (!(o instanceof T.Mesh)) return;
        const shared = o.material as Material;
        if (!own.has(shared)) { const m = endsAtViaduct(shared); own.set(shared, m); materials.push(m); }
        o.material = own.get(shared)!;
      });
      const cabin = boxes(parts.flatMap(p => p.solid), endsAtViaduct(new T.MeshStandardMaterial({ roughness: 0.7 })));
      cabin.name = "cabin"; cabin.castShadow = !body; cabin.receiveShadow = true;
      const lamps = boxes(parts.flatMap(p => p.lit), endsAtViaduct(new T.MeshBasicMaterial()));
      lamps.name = "lamps";
      t.group.add(cabin, lamps);
      const list: Leaf[] = [], bands: Leaf[] = [], top = (body?.doorTop ?? 2.97) + 0.01, band = body?.band ?? [1.41, 1.81];
      for (const c of cars) for (const d of carDoors(c.car)) for (const s of [-1, 1]) for (const k of [-1, 1]) {
        // Only the platform side opens.
        const at = { z: c.z + d + k * DOOR / 4, d: DOOR / 2, slide: s === side ? k * DOOR / 2 : 0 };
        list.push({ ...at, x: s * (SIDE - 0.03), y: (FLOOR + top) / 2, w: 0.04, h: top - FLOOR, color: 0xc3c8ca });
        bands.push({ ...at, x: s * (SIDE - 0.008), y: (band[0] + band[1]) / 2, w: 0.004, h: band[1] - band[0], color: body?.livery.band ?? 0xf26a21 });
      }
      for (const [part, skin] of [[list, "car"], [bands, "band"]] as const) {
        const material = endsAtViaduct(doorMaterial(t.opening, skin)), mesh = leaves(part, material);
        mesh.name = `leaves-${skin}`; materials.push(material); geometries.push(mesh.geometry); t.group.add(mesh);
      }
      group.add(t.group);
    }
    ready = true;
    update(clock);
    return body ? "body" as const : "simple" as const;
  }

  return {
    /** Empty until `load()` resolves. Set `visible` to hide both trains. */
    group,
    doors: rapidDoors,
    trains: trains as readonly RapidTrain[],
    /** Fetches the bodies once. "simple" when they did not load: a plain train with the same doors stands in. */
    load: (fetchCar?: FetchCar) => (loading ??= build(fetchCar)),
    update,
    /** The fully open door a player at this point can walk through, or nothing. */
    boardingAt(p: { x: number; y: number; z: number }): Boarding | null {
      if (!ready || Math.abs(p.y - DECK) > 1) return null;
      for (const t of trains) {
        const inward = HALF - (p.z - AXIS) * TRACKS[t.track].side;
        if (t.phase !== "open" || inward < 0 || inward > 1.5) continue;
        const door = rapidDoors.find(d => d.track === t.track && Math.abs(d.x - p.x) <= DOOR / 2);
        if (door) return { track: t.track, door, service: t.service };
      }
      return null;
    },
    /** Restart a track's clock with its train standing here, doors just fully open: a ride arriving at Koenji. */
    arrive(track: RapidTrack, seconds: number) {
      trains.find(t => t.track === track)!.start = seconds - OPEN_AT;
      update(seconds);
    },
    /** Call before the scene's own disposal: the body geometry is shared with other stations and must survive it. */
    dispose() {
      gone = true; ready = false;
      group.removeFromParent();
      group.traverse(o => { if (o instanceof T.InstancedMesh) o.dispose(); });
      for (const r of [...materials, ...geometries]) r.dispose();
      group.clear();
    },
  };
}
export type RapidLine = ReturnType<typeof rapidLine>;
