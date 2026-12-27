// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { ESCALATOR_MPS } from "@gteki/scene-api";
import * as THREE from "three";
import type { Instruction, PolylinePoint } from "@gteki/navigation";
import { clock, dispose } from "./kit.ts";
import { Nav } from "./nav.ts";
import { HALL, S, SOUTH_APPROACH, Y, southApproach } from "./plan.ts";
import { buildSouthHall } from "./station.ts";

/** Local to this rehearsal. No new edges in the public station graph. */
export function southWalk(gate: PolylinePoint, heading: number, index: number, ja: boolean) {
  const nav = new Nav();
  southApproach(nav, true, ESCALATOR_MPS);
  nav.slab("south-hall", "south", S, HALL.u0, HALL.u1, HALL.w0, 152, Y.south);
  for (const w of [HALL.w0, 152]) nav.line(S, HALL.u0, w, HALL.u1, w, Y.south, 11);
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
  const points: PolylinePoint[] = [], instructions: Instruction[] = [];
  function leg(u: number, w: number, y: number, text: string) {
    const p = point(u,w,y), last = points.at(-1) ?? gate;
    const floorId = "preview:south";
    points.push({ x:p.x, y:-p.z, z:p.y, floorId, zKnown:false, stepIndex:index });
    instructions.push({ kind:"walk", stepIndexes:[index++], text, toFloorId:floorId,
      vertical:null, distanceM: Math.hypot(p.x-last.x, p.z+last.y, p.y-last.z) });
  }
  const labels = ja
    ? ["ここからはイメージです。JR線 南改札方面へ直進", "最初のエスカレーターを上る", "踊り場を直進", "もう一度エスカレーターを上る", "短い階段へ直進", "階段を下りる", "小田急改札を左に見て直進"]
    : ["Illustrative section · Go straight towards JR South Gate", "Ride the first escalator up", "Cross the landing", "Ride the second escalator up", "Continue to the short stairs", "Walk down the stairs", "Pass the Odakyu gates on your left"];
  SOUTH_APPROACH.forEach(({ b, high }, i) => leg(b,139,high,labels[i]!));
  leg(25,139,Y.south,ja ? "南口ホールを直進" : "Cross the South Hall");
  leg(25,123,Y.south,ja ? "左へ曲がり、JR南改札の手前へ" : "Turn left towards JR South Gate");
  instructions.push({ kind:"arrive", stepIndexes:[], vertical:null, distanceM:0, toFloorId:"preview:south",
    text:ja ? "2F・JR南改札の改札外に到着（3Dイメージ）" : "Outside JR South Gate on 2F (3D preview)" });

  function build() {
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
    let inside = false, previousU = -Infinity;
    const rotation = new THREE.Matrix4().makeRotationY(-angle);
    return {
      get inside() { return inside; },
      group, camera: [barrier],
      update(pos: THREE.Vector3, dt: number, guideInside: boolean | undefined) {
        clock.value += dt;
        const p = pos.clone().applyMatrix4(inverse);
        const [u,w] = S.from(p.x,p.z);
        if (guideInside !== undefined) inside = guideInside;
        else if (!inside && previousU < -87 && u >= -87 && u < -86.5 && w > 137.3 && w < 142.7 && Math.abs(p.y-Y.b1)<0.25) inside = true;
        previousU = u;
        group.visible = inside || (u >= -97 && u < -87 && Math.abs(w-139)<5 && Math.abs(p.y-Y.b1)<1);
        light.intensity = THREE.MathUtils.smoothstep(u, -87, -82) * 2;
        light.visible = inside;
        return inside && u > -82;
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
        group.removeFromParent();
        dispose(group);
        (group.getObjectByName("escalator-steps") as THREE.Mesh<THREE.BufferGeometry, THREE.Material>).material.dispose();
        walls.dispose();
        barrier.material.dispose();
      },
    };
  }
  return { points, instructions, build };
}
