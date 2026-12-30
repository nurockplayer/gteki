// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { ESCALATOR_MPS } from "@gteki/scene-api";
import * as THREE from "three";
import type { Instruction, PolylinePoint } from "@gteki/navigation";
import type { StationBoarding } from "@gteki/scene-api";
import { clock, dispose } from "./kit.ts";
import { Nav } from "./nav.ts";
import { EXPLORER_SOUTH, HALL, S, HALF, SOUTH_TRACKS, STAIR, Y, carCentres, carEnd, doorOffsets, southApproach, southDoors, southFlight, southStanding, southTracks, southTransfer, type SouthTrain } from "./plan.ts";
import { loadShells, reflect, shell } from "../../../../stations/shared/rolling-stock/bodies.ts";
import { buildSouthHall, standSouthTrains } from "./station.ts";
import { MOUTH_AT, buildSouthLink, ownLight, southLinkNav, southLinkRoute } from "../explorer/southLink.ts";

const F = EXPLORER_SOUTH.frame, B1 = EXPLORER_SOUTH.b1;
/** Half the width a walker's centre keeps in the mouth. */
const REACH = 0.95;

let bodies: Promise<boolean> | undefined, loaded = false;
/** Fetch the E235 and the Chūō Rapid E233 for the South tracks. False when their files cannot be loaded; the next approach tries again. */
export const southBodies = () => bodies ??= loadShells({}, undefined, ["e235", "e233"]).then(() => loaded = true, () => { bodies = undefined; return false; });

/** The passage and south hall at their recorded place. Local to the 3D walk, never an edge of the public station graph. */
export function southWalk(index: number, ja: boolean) {
  const nav = new Nav();
  let standing: SouthTrain[] = [];
  southLinkNav(nav);
  southApproach(nav, true, ESCALATOR_MPS, EXPLORER_SOUTH);
  nav.slab("south-hall", "south", F, HALL.u0, HALL.u1, HALL.w0, 152, Y.south);
  southTransfer(nav, ESCALATOR_MPS, EXPLORER_SOUTH, () => standing);
  nav.line(F, HALL.u0, 152, HALL.u1, 152, Y.south, 11);
  for (const [u,a,b] of [[8,119,137],[8,143,152],[42,119,152]] as const)
    nav.line(F, u, a, u, b, Y.south, 11);

  function section(start: PolylinePoint, step: number) {
    const points: PolylinePoint[] = [], instructions: Instruction[] = [];
    function leg([x, z]: readonly [number, number], y: number, text: string) {
      const last = points.at(-1) ?? start;
      const floorId = "preview:south";
      points.push({ x, y:-z, z:y, floorId, zKnown:false, stepIndex:step });
      instructions.push({ kind:"walk", stepIndexes:[step++], text, toFloorId:floorId,
        vertical:null, distanceM: Math.hypot(x-last.x, z+last.y, y-last.z) });
    }
    return { points, instructions, leg };
  }
  const { points, instructions } = southLinkRoute(index, ja);
  const hall = section(points.at(-1)!, index + points.length);
  const labels = ja
    ? ["JR線 南改札方面へ直進", "最初のエスカレーターを上る", "踊り場を直進", "もう一度エスカレーターを上る", "短い階段へ直進", "階段を下りる", "小田急改札を左に見て直進"]
    : ["Go straight towards JR South Gate", "Ride the first escalator up", "Cross the landing", "Ride the second escalator up", "Continue to the short stairs", "Walk down the stairs", "Pass the Odakyu gates on your left"];
  EXPLORER_SOUTH.runs.forEach(({ b, high }, i) => hall.leg(F.to(b,139),high,labels[i]!));
  hall.leg(F.to(25,139),Y.south,ja ? "南口ホールを直進" : "Cross the South Hall");
  hall.leg(F.to(25,123),Y.south,ja ? "左へ曲がり、JR南改札の手前へ" : "Turn left towards JR South Gate");
  points.push(...hall.points);
  instructions.push(...hall.instructions, { kind:"arrive", stepIndexes:[], vertical:null, distanceM:0, toFloorId:"preview:south",
    text:ja ? "2F・JR南改札の改札外に到着（3Dイメージ）" : "Outside JR South Gate on 2F (3D preview)" });

  const platforms = SOUTH_TRACKS.map(no => ({ ...southFlight(no), no }));
  function platform(no: 14 | 15) {
    const { t, island, flight, doors } = platforms.find(p => p.t.no === no)!;
    const stair = island.u + (STAIR[0] + STAIR[1]) / 2;
    const door = doors.findLast(w => w < flight.w0 - 1)!;
    const path = section(points.at(-1)!, index + points.length);
    path.leg(S.to(25 + EXPLORER_SOUTH.du,102),Y.south,ja ? "JR南改札を通って直進" : "Enter JR South Gate and follow the Yamanote signs");
    // The gates now face platform 14's stairs. Platform 15's are ahead on the left.
    if (no === 14) path.leg(S.to(stair,flight.w1),flight.y1,ja ? `正面の14番線の階段へ直進（${t.ja}）` : `Go straight to the stairs for platform 14 · ${t.en}`);
    else {
      path.leg(S.to(stair,102),Y.south,ja ? `左折して${no}番線へ（${t.ja}）` : `Turn left for platform ${no} · ${t.en}`);
      path.leg(S.to(stair,flight.w1),flight.y1,ja ? "右折して階段へ" : "Turn right to the stairs");
    }
    path.leg(S.to(stair,flight.w0),flight.y0,ja ? "階段を下りてホームへ" : "Go down the stairs to the platform");
    path.leg(S.to(stair,door),Y.platform,ja ? "階段を出て直進" : "Continue past the foot of the stairs");
    path.leg(S.to(island.u + t.side*2.6,door),Y.platform,ja
      ? `${t.side < 0 ? "左" : "右"}の${no}番線乗車口へ`
      : `Turn ${t.side < 0 ? "left" : "right"} to the doors on platform ${no}`);
    path.instructions.push({ kind:"arrive", stepIndexes:[], vertical:null, distanceM:0, toFloorId:"preview:south",
      text:ja ? `山手線 ${no}番線 · ${t.ja}` : `Yamanote Line · Platform ${no} ${t.en}` });
    return path;
  }

  /** `env` is what the trains' stainless sides reflect. The Explorer lights Shinjuku without an environment. */
  function build(env?: THREE.Texture) {
    if (env) reflect(env);
    const group = new THREE.Group(), hall = buildSouthHall(ESCALATOR_MPS, EXPLORER_SOUTH, null);
    const trains = hall.getObjectByName("south-trains") as THREE.Group | undefined;
    const light = new THREE.HemisphereLight(0xfffaf0,0xdde7ff,2);
    const link = buildSouthLink(), own = ownLight(link);
    group.add(link, hall, light);
    group.updateMatrixWorld(true);
    group.visible = false;
    const barrier = new THREE.Mesh(new THREE.BufferGeometry(),new THREE.MeshBasicMaterial({side:THREE.DoubleSide}));
    /** The walls that stand now also stop the camera. */
    function fence() {
      const vertices: number[] = [];
      for (const {ax,az,bx,bz,y0,y1,on} of nav.walls) {
        if (on && !on()) continue;
        vertices.push(ax,y0,az, bx,y0,bz, bx,y1,bz, ax,y0,az, bx,y1,bz, ax,y1,az);
      }
      barrier.geometry.dispose();
      barrier.geometry = new THREE.BufferGeometry().setAttribute("position",new THREE.Float32BufferAttribute(vertices,3));
    }
    standing = [];
    fence();
    // A ride back from Yoyogi lands on the platform with the files already here.
    let e235: boolean | undefined = loaded || undefined, asked = loaded;
    let jy: SouthTrain | null = null, rapid: "simple" | "body" | null = null;
    /** The E235 stands from the moment it is loaded, but never replaces a train in view; the shared JY train fills in.
     * The E233 likewise keeps the simple stand-in while in view until its body is loaded. */
    function stand(inView: boolean) {
      if (!trains) return;
      if (!asked) { asked = true; void southBodies().then(ok => { e235 = ok; }); }
      const jyNext: SouthTrain | null = e235 && !(inView && jy === "classic") ? "e235"
        : jy ?? (e235 === false || inView ? "classic" : null);
      const rapidNext: "simple" | "body" | null = rapid === "simple" && inView ? "simple"
        : shell("chuo") ? "body" : rapid || inView ? "simple" : null;
      if (jyNext === jy && rapidNext === rapid) return;
      jy = jyNext; rapid = rapidNext;
      standing = [...(jy ? [jy] : []), ...(rapid ? ["e233" as const] : [])];
      standSouthTrains(trains, standing, rapid === "simple");
      trains.updateMatrixWorld(true);
      fence();
    }
    let inside = false, walled = false;
    /** Metres sideways and on from the public junction towards the passage, or null away from its level. */
    const fromMouth = (x: number, y: number, z: number) => {
      const [u,w] = S.from(x,z);
      return Math.abs(y-B1) < .5 ? { side: u-MOUTH_AT.u, on: MOUTH_AT.w-w } : null;
    };
    return {
      get inside() { return inside; },
      /** The passage's own walls bound the camera from the wall opening on. Before it the station's targets do. */
      get walled() { return walled; },
      group, camera: [barrier],
      boarding(pos: THREE.Vector3): 14 | 15 | null {
        if (!inside || Math.abs(pos.y-Y.platform) > .15) return null;
        const aboard = nav.at(pos.x,pos.z,pos.y)?.floor.id;
        const [u,w] = S.from(pos.x,pos.z);
        for (const { no, t, island } of platforms) {
          if (aboard === `train-${no}`) return no;
          const across = (u-island.u)*t.side, doors = southDoors(no, southStanding(no, standing) ?? "e235");
          if (across >= 2.3 && across <= HALF && doors.some(d => Math.abs(w-d) <= .65)) return no;
        }
        return null;
      },
      /** The open door a player at this point can board, on the Chūō Rapid tracks (8 and 12): the same data Koenji's
       * boarding interface returns. No ride is offered from these tracks yet. */
      boardingAt(pos: THREE.Vector3): StationBoarding | null {
        if (!inside || Math.abs(pos.y-Y.platform) > .15) return null;
        const [u,w] = S.from(pos.x,pos.z);
        for (const no of southTracks("chuo")) {
          const { t, island } = southFlight(no), across = (u-island.u)*t.side;
          if (across < 2.3 || across > HALF) continue;
          const doors = southDoors(no, southStanding(no, standing) ?? "e233");
          const d = doors.find(x => Math.abs(w-x) <= .65);
          if (d === undefined) continue;
          const all = carCentres(t).flatMap((c, i, list) => doorOffsets(t.line, carEnd(i, list.length)).map(k => c + k));
          const index = all.findIndex(x => Math.abs(x-d) < 1e-9);
          if (index < 0) continue;
          return { track: no, door: index, car: Math.floor(index / doorOffsets(t.line, 0).length), service: `shinjuku-chuo-${no}` };
        }
        return null;
      },
      update(pos: THREE.Vector3, dt: number, guideInside: boolean | undefined, overview = false) {
        clock.value += dt;
        const mouth = fromMouth(pos.x,pos.y,pos.z);
        if (guideInside !== undefined) inside = guideInside;
        else if (!inside && mouth && mouth.on > 0 && mouth.on < MOUTH_AT.opening + 1 && Math.abs(mouth.side) <= REACH) inside = true;
        // The last public stretch looks straight into the passage from up to 30 m away.
        group.visible = !overview && (inside || Boolean(mouth && Math.hypot(mouth.side, mouth.on) < 35));
        hall.visible = inside;
        // Below the 2F hall the platforms are out of view.
        if (group.visible) stand(inside && pos.y > 0);
        // The light would reach the station too, so it comes in over the first metres. The passage's own fill stands in
        // for it until then, at the same brightness (irradiance over pi).
        const lit = !inside ? 0 : mouth ? THREE.MathUtils.smoothstep(mouth.on, 0, 5) : 1;
        light.intensity = lit * 2;
        light.visible = inside;
        own.fill.value = (1 - lit) * 2 / Math.PI;
        walled = inside && !(mouth && mouth.on <= MOUTH_AT.opening);
        // The public station stays rendered while the opening can still come into view. Its street and shops cross
        // the approach further on.
        return inside && S.from(pos.x,pos.z)[0] > MOUTH_AT.u + 12;
      },
      move(pos: THREE.Vector3, dx: number, dz: number, dt: number) {
        if (!inside) return false;
        const flow = nav.at(pos.x,pos.z,pos.y)?.floor.flow;
        if (flow) { dx += flow[0]*dt; dz += flow[1]*dt; }
        const next = fromMouth(pos.x+dx,pos.y,pos.z+dz);
        if (next && next.on < -.2) {
          inside = false;
          return false;
        }
        nav.move(pos,dx,dz);
        return true;
      },
      dispose() {
        group.removeFromParent();
        if (trains) standSouthTrains(trains, null);
        dispose(group);
        own.dispose();
        group.traverse(o => {
          if (o instanceof THREE.Mesh && (o.name === "escalator-steps")) o.material.dispose();
        });
        barrier.geometry.dispose();
        barrier.material.dispose();
      },
    };
  }
  return { points, instructions, platform, build };
}
