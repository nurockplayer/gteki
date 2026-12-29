// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { ESCALATOR_MPS } from "@gteki/scene-api";
import * as THREE from "three";
import type { Instruction, PolylinePoint } from "@gteki/navigation";
import { clock, dispose } from "./kit.ts";
import { Nav } from "./nav.ts";
import { HALL, S, SOUTH_APPROACH, SOUTH_TRACKS, STAIR, Y, southApproach, southFlight, southTransfer } from "./plan.ts";
import { release } from "../../../../stations/shared/yamanote/kit.ts";
import { buildSouthHall } from "./station.ts";
import { cutAstraB1, type CeilingCut } from "../explorer/astraB1.ts";

/** Local to this rehearsal. No new edges in the public station graph. */
export function southWalk(gate: PolylinePoint, heading: number, index: number, ja: boolean) {
  const nav = new Nav();
  southApproach(nav, true, ESCALATOR_MPS);
  nav.slab("south-hall", "south", S, HALL.u0, HALL.u1, HALL.w0, 152, Y.south);
  southTransfer(nav, ESCALATOR_MPS);
  nav.line(S, HALL.u0, 152, HALL.u1, 152, Y.south, 11);
  for (const [u,a,b] of [[8,119,137],[8,143,152],[42,119,152]] as const)
    nav.line(S, u, a, u, b, Y.south, 11);

  // Align the landing with the public aisle beyond the gate. First 6 m use Explorer collision.
  const angle = Math.PI / 2 - heading * Math.PI / 180 - S.angle;
  const transform = new THREE.Matrix4().makeRotationY(angle);
  const point = (u: number, w: number, y: number) => {
    const [x,z] = S.to(u,w);
    return new THREE.Vector3(x,y,z).applyMatrix4(transform);
  };
  transform.setPosition(new THREE.Vector3(gate.x,gate.z,-gate.y).sub(point(-93,139,Y.b1)));
  const inverse = transform.clone().invert();
  function section(start: PolylinePoint, step: number) {
    const points: PolylinePoint[] = [], instructions: Instruction[] = [];
    function leg(u: number, w: number, y: number, text: string) {
      const p = point(u,w,y), last = points.at(-1) ?? start;
      const floorId = "preview:south";
      points.push({ x:p.x, y:-p.z, z:p.y, floorId, zKnown:false, stepIndex:step });
      instructions.push({ kind:"walk", stepIndexes:[step++], text, toFloorId:floorId,
        vertical:null, distanceM: Math.hypot(p.x-last.x, p.z+last.y, p.y-last.z) });
    }
    return { points, instructions, leg };
  }
  const { points, instructions, leg } = section(gate, index);
  const labels = ja
    ? ["ここからはイメージです。JR線 南改札方面へ直進", "最初のエスカレーターを上る", "踊り場を直進", "もう一度エスカレーターを上る", "短い階段へ直進", "階段を下りる", "小田急改札を左に見て直進"]
    : ["Illustrative section · Go straight towards JR South Gate", "Ride the first escalator up", "Cross the landing", "Ride the second escalator up", "Continue to the short stairs", "Walk down the stairs", "Pass the Odakyu gates on your left"];
  SOUTH_APPROACH.forEach(({ b, high }, i) => leg(b,139,high,labels[i]!));
  leg(25,139,Y.south,ja ? "南口ホールを直進" : "Cross the South Hall");
  leg(25,123,Y.south,ja ? "左へ曲がり、JR南改札の手前へ" : "Turn left towards JR South Gate");
  instructions.push({ kind:"arrive", stepIndexes:[], vertical:null, distanceM:0, toFloorId:"preview:south",
    text:ja ? "2F・JR南改札の改札外に到着（3Dイメージ）" : "Outside JR South Gate on 2F (3D preview)" });

  const platforms = SOUTH_TRACKS.map(southFlight);
  function platform(no: 14 | 15) {
    const { t, island, flight, doors } = platforms.find(p => p.t.no === no)!;
    const stair = island.u + (STAIR[0] + STAIR[1]) / 2;
    const door = doors.findLast(w => w < flight.w0 - 1)!;
    const path = section(points.at(-1)!, index + points.length);
    path.leg(25,102,Y.south,ja ? "JR南改札を通って直進" : "Enter JR South Gate and follow the Yamanote signs");
    path.leg(stair,102,Y.south,ja ? `左折して${no}番線へ（${t.ja}）` : `Turn left for platform ${no} · ${t.en}`);
    path.leg(stair,flight.w1,flight.y1,ja ? "右折して階段へ" : "Turn right to the stairs");
    path.leg(stair,flight.w0,flight.y0,ja ? "階段を下りてホームへ" : "Go down the stairs to the platform");
    path.leg(stair,door,Y.platform,ja ? "階段を出て直進" : "Continue past the foot of the stairs");
    path.leg(island.u + t.side*2.6,door,Y.platform,ja
      ? `${t.side < 0 ? "左" : "右"}の${no}番線乗車口へ`
      : `Turn ${t.side < 0 ? "left" : "right"} to the doors on platform ${no}`);
    path.instructions.push({ kind:"arrive", stepIndexes:[], vertical:null, distanceM:0, toFloorId:"preview:south",
      text:ja ? `山手線 ${no}番線 · ${t.ja}` : `Yamanote Line · Platform ${no} ${t.en}` });
    return path;
  }

  /** `station`: the public station's root. Its B1 soffit opens over the first flight while the corridor shows. */
  function build(station?: THREE.Object3D) {
    // From the top of the first flight back past the first hanging sign (u=-78): the public soffit sits 3.1 m over
    // the gate floor, through the sign. -79.7 clears the gate-side sight lines to the sign's top edge.
    const low = -79.7, high = SOUTH_APPROACH[1]!.b, centre = point((low + high) / 2, 140, 0);
    const along = point((low + high) / 2 + 1, 140, 0).sub(centre);
    const well: CeilingCut = { x: centre.x, z: centre.z, ax: along.x, az: along.z, along: (high - low) / 2, across: 3 };
    const group = buildSouthHall(ESCALATOR_MPS);
    group.applyMatrix4(transform);
    group.updateMatrixWorld(true);
    group.visible = false;
    const light = new THREE.HemisphereLight(0xfffaf0,0xdde7ff,2);
    group.add(light);
    const walls = new THREE.BufferGeometry(), vertices: number[] = [];
    for (const {ax,az,bx,bz,y0,y1} of nav.walls) {
      vertices.push(ax,y0,az, bx,y0,bz, bx,y1,bz, ax,y0,az, bx,y1,bz, ax,y1,az);
    }
    walls.setAttribute("position",new THREE.Float32BufferAttribute(vertices,3));
    walls.applyMatrix4(transform);
    const barrier = new THREE.Mesh(walls,new THREE.MeshBasicMaterial({side:THREE.DoubleSide}));
    let inside = false, walled = false, previousU = -Infinity;
    const rotation = new THREE.Matrix4().makeRotationY(-angle);
    return {
      get inside() { return inside; },
      /** The corridor walls bound the camera. From u=-82 back to the gate the station's own targets do. */
      get walled() { return walled; },
      group, camera: [barrier],
      boarding(pos: THREE.Vector3): 14 | 15 | null {
        if (!inside) return null;
        const p = pos.clone().applyMatrix4(inverse);
        if (Math.abs(p.y-Y.platform) > .15) return null;
        const [u,w] = S.from(p.x,p.z);
        for (const { no, t, island, doors } of platforms) {
          const across = (u-island.u)*t.side;
          if (across >= 2.3 && across < 3.95 && doors.some(d => Math.abs(w-d) <= .65)) return no;
        }
        return null;
      },
      update(pos: THREE.Vector3, dt: number, guideInside: boolean | undefined, overview = false) {
        clock.value += dt;
        const p = pos.clone().applyMatrix4(inverse);
        const [u,w] = S.from(p.x,p.z);
        if (guideInside !== undefined) inside = guideInside;
        else if (!inside && previousU < -87 && u >= -87 && u < -86.5 && w > 137.3 && w < 142.7 && Math.abs(p.y-Y.b1)<0.25) inside = true;
        previousU = u;
        group.visible = inside || (u >= -97 && u < -87 && Math.abs(w-139)<5 && Math.abs(p.y-Y.b1)<1);
        if (overview) group.visible = false;
        if (station) cutAstraB1(station, group.visible ? well : null);
        light.intensity = THREE.MathUtils.smoothstep(u, -87, -82) * 2;
        light.visible = inside;
        walled = inside && u > -82;
        // The B1 opening comes into view partway down the first flight. Keep the public
        // station rendered until its top (u=-60), where the landing still hides the opening.
        return inside && u > -60;
      },
      move(pos: THREE.Vector3, dx: number, dz: number, dt: number) {
        if (!inside) return false;
        const p = pos.clone().applyMatrix4(inverse);
        const delta = new THREE.Vector3(dx,0,dz).applyMatrix4(rotation);
        const flow = nav.at(p.x,p.z,p.y)?.floor.flow;
        if (flow) { delta.x += flow[0]*dt; delta.z += flow[1]*dt; }
        if (S.from(p.x+delta.x,p.z+delta.z)[0] < -87) {
          inside = false;
          return false;
        }
        nav.move(p,delta.x,delta.z);
        pos.copy(p.applyMatrix4(transform));
        return true;
      },
      dispose() {
        if (station) cutAstraB1(station, null);
        group.removeFromParent();
        for (const no of SOUTH_TRACKS) {
          const train = group.getObjectByName("jy-boarding-" + no);
          if (train) release(train);
        }
        dispose(group);
        group.traverse(o => {
          if (o instanceof THREE.Mesh && (o.name === "escalator-steps" || o.geometry.hasAttribute("aSlide"))) o.material.dispose();
        });
        walls.dispose();
        barrier.material.dispose();
      },
    };
  }
  return { points, instructions, platform, build };
}
