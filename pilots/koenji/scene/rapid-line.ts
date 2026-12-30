// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/** The Chūō Rapid at the rapid island: ten-car E233s on tracks 3 (from Shinjuku) and 4 (to Shinjuku), their clock,
 * and where a player boards and steps off. Door positions come from the shared series table and nowhere else. */
import { WALKER_BODY, type SceneContext } from "../../../packages/scene-api/src/index.ts";
import { stopPose, type StopPhase } from "../../../stations/shared/rolling-stock/motion.ts";
import { RAPID_BODY, RAPID_CARS, RAPID_CAR, RAPID_DOOR, RAPID_FLOOR, RAPID_SIDE, rapidCarCentre, rapidCarDoors, rapidCarSet } from "../../../stations/shared/rolling-stock/rapid.ts";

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
const CARS = RAPID_CARS, CAR = RAPID_CAR, DOOR = RAPID_DOOR;

/** Platform deck level and rail top in world metres. */
export const RAPID_DECK = DECK, RAPID_RAIL = RAIL;
/** World z of a stopped train's centre on this track. */
export const rapidTrainZ = (track: RapidTrack) => AXIS + TRACKS[track].side * (HALF + 1.5 + CLEAR);
/** Depth from the platform edge of the car's inner wall face on the platform side. */
export const RAPID_WALL = 1.5 + CLEAR - (RAPID_SIDE - 0.07);
/** Depth from the platform edge at which a walker in the doorway is clear inside the car. */
export const RAPID_CAR_CLEAR = -(RAPID_WALL + WALKER_BODY.radiusM + 1e-4);

export type RapidTrack = 3 | 4;
export type RapidPhase = StopPhase;
interface Rect { x: readonly [number, number]; z: readonly [number, number] }
export interface StepOff { x: number; y: number; z: number; /** Unit direction away from the train. */ facing: { x: 0; z: -1 | 1 }; /** What stands in the way, if anything does. */ blocked: "stair" | null }
export interface RapidDoor { track: RapidTrack; /** 0 to 39 from the west end of the platform. */ index: number; /** 0 to 9 from the west end. */ car: number; x: number; /** Platform edge. */ z: number; stepOff: StepOff }
export interface Boarding { track: RapidTrack; door: RapidDoor; /** One stop of one train; the next train has another. */ service: string }

/** Side of the island each track is on, and the way its trains run. Shinjuku is toward +x. */
const TRACKS = { 3: { side: 1, run: -1 }, 4: { side: -1, run: 1 } } as const;
const NUMBERS = [3, 4] as const;

/** Clear of the edge wall for a 0.3 m walker. The stair is reported rather than stepped round. */
export function stepOff(track: RapidTrack, x: number, stair: Rect = STAIR): StepOff {
  const { side } = TRACKS[track], z = AXIS + side * (HALF - 1.2), reach = 0.3;
  const inside = x > stair.x[0] - reach && x < stair.x[1] + reach && z > stair.z[0] - reach && z < stair.z[1] + reach;
  return { x, y: DECK, z, facing: { x: 0, z: side > 0 ? -1 : 1 }, blocked: inside ? "stair" : null };
}
/** All 80 platform-side doors of the two stopped trains. */
export const rapidDoors: readonly RapidDoor[] = NUMBERS.flatMap(track => Array.from({ length: CARS }, (_, car) => car)
  .flatMap(car => rapidCarDoors(car).map(d => ({ car, x: rapidCarCentre(car) + d })))
  .map((d, index) => ({ track, index, ...d, z: AXIS + TRACKS[track].side * HALF, stepOff: stepOff(track, d.x) })));

/** Seconds from the start of a cycle at which each phase ends. */
const ENDS: readonly (readonly [RapidPhase, number])[] = [["approach", 20], ["stopped", 21.5], ["opening", 23.5], ["open", 48.5], ["closing", 50.5], ["closed", 52], ["leaving", 74], ["away", 90]];
export const RAPID_CYCLE = 90;
const OPEN_AT = 23.5, TRAVEL = WORLD_END + CARS * CAR / 2;
/** Where a train is `seconds` into its cycle: metres travelled past the stop, and door opening from 0 to 1. */
function pose(seconds: number) {
  return stopPose(ENDS, seconds, TRAVEL);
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

  async function build(fetchCar?: FetchCar, env?: InstanceType<Three["Texture"]>) {
    // Imported here, so a scene that never asks for trains does not fetch the loader either.
    const body = await import("../../../stations/shared/rolling-stock/bodies.ts")
      .then(async m => { if (env) m.reflect(env); await m.loadShells({}, fetchCar, ["e233"]); return m.shell("chuo"); })
      .catch(error => { console.warn("Koenji rapid: car bodies did not load, using the simple train", error); return undefined; });
    if (gone) return "simple" as const;
    for (const t of trains) {
      const { side } = TRACKS[t.track];
      t.group.name = `koenji-rapid-${t.track}`;
      // Local +z runs along world +x, so local +x faces −z: the platform for track 3.
      t.group.rotation.y = Math.PI / 2;
      t.group.position.set(0, RAIL, AXIS + side * (HALF + 1.5 + CLEAR));
      const set = rapidCarSet({ side, opening: t.opening, body, wrap: endsAtViaduct });
      t.group.add(set.group);
      materials.push(...set.materials); geometries.push(...set.geometries);
      group.add(t.group);
    }
    ready = true;
    update(clock);
    return body ? "body" as const : "simple" as const;
  }

  return {
    /** Empty until `load()` resolves. Set `visible` to hide both trains. */
    group,
    /** True once both trains (bodies or the simple fallback) are in the scene. */
    get ready() { return ready; },
    doors: rapidDoors,
    trains: trains as readonly RapidTrain[],
    /** Fetches the bodies once. `env` is what the stainless sides reflect. "simple" when they did not load: a plain
     * train with the same doors stands in. */
    load: (fetchCar?: FetchCar, env?: InstanceType<Three["Texture"]>) => (loading ??= build(fetchCar, env)),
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
    /** The door of the platform-4 train whose doors are closed around a player inside the car, or nothing. */
    aboardAt(p: { x: number; y: number; z: number }): Boarding | null {
      const t = trains.find(t => t.track === 4)!;
      if (!ready || t.phase !== "closed" || Math.abs(p.y - (RAIL + RAPID_FLOOR)) > 0.5) return null;
      const zc = rapidTrainZ(4), inner = RAPID_SIDE - 0.07, r = WALKER_BODY.radiusM;
      // Inside the car walls, clear of them by the body radius (with slack for the frame before the push).
      if (p.z > zc + inner - r + 0.05 || p.z < zc - inner + r - 0.05) return null;
      const half = RAPID_BODY / 2 - r + 0.05;
      const car = Array.from({ length: CARS }, (_, c) => c).find(c => Math.abs(p.x - rapidCarCentre(c)) <= half);
      if (car === undefined) return null;
      const door = rapidDoors.filter(d => d.track === 4 && d.car === car)
        .reduce((a, b) => Math.abs(b.x - p.x) < Math.abs(a.x - p.x) ? b : a);
      return { track: 4, door, service: t.service };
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
