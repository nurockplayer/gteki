// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import type * as THREE from "three";
import { linkDoor, linkYaw, passageLength, hallDepth } from "./seibuLinkPlan.ts";
import { seibuPassage } from "./seibuPassage.ts";
import { seibuArrival } from "./seibuArrival.ts";

export function seibuLink(T: typeof THREE, level: number, low: boolean) {
  const [x,z] = linkDoor, end = passageLength + hallDepth;
  const placement = new T.Matrix4().makeRotationY(linkYaw).setPosition(x,level,z);
  const local = placement.clone().invert(), v = new T.Vector3();
  const box = (w:number,h:number,d:number,a:number,b:number,c:number) =>
    new T.BoxGeometry(w,h,d).translate(a,b,c).applyMatrix4(placement);
  let view: THREE.Group | undefined;
  let idle: number | undefined;
  let furnished = false;
  function prepare(parent: THREE.Group) {
    if (!view) {
      const passage = seibuPassage(T,passageLength,low);
      view = new T.Group();
      view.name = "seibu-b1-link";
      view.applyMatrix4(placement);
      // The gallery is wider and taller than the 4 × 2.8 m aperture.
      // Finish its north face, including the return past the plate corner.
      // The same three returns, with the frame, reveals and inlaid strips
      // batched in one draw. Keep the clear 4 m opening and both signs free.
      const parts: [number, number, number, number, number, number, number][] = [
        [5.2,.55,.12,0,3.075,.06,0x51352a],
        [4.34,.09,.24,0,2.845,-.01,0x71503c],
        [4.34,.018,.25,0,2.818,-.01,0xffda98],
      ];
      for (const side of [-1,1]) {
        parts.push([.6,2.8,.12,side*2.3,1.4,.06,0x574233],
          [.165,2.8,.24,side*2.085,1.4,-.01,0x543a2b],
          [.02,2.8,.25,side*2.02,1.4,-.01,0xe0b97e],
          [.02,2.8,.25,side*2.15,1.4,-.01,0xc69c61],
          [.18,.16,.26,side*2.09,.08,-.01,0x372c24]);
      }
      const trim = new T.InstancedMesh(new T.BoxGeometry(), new T.MeshBasicMaterial(), parts.length);
      parts.forEach(([w,h,d,a,b,c,color],i) => {
        trim.setMatrixAt(i,new T.Matrix4().makeScale(w,h,d).setPosition(a,b,c));
        trim.setColorAt(i,new T.Color(color));
      });
      view.add(trim);
      view.add(passage);
      view.visible = false;
      parent.add(view);
    } else if (!furnished) {
      const hall = seibuArrival(T,low);
      hall.position.z = passageLength;
      view.add(hall);
      furnished = true;
    }
  }
  function cancel() {
    if (idle !== undefined) cancelIdleCallback(idle);
    idle = undefined;
  }
  return {
    door: linkDoor,
    yaw: linkYaw,
    floor: box(4.8,.08,end,0,-.04,end/2),
    walls: [
      box(5.2,.08,end,0,3.39,end/2), box(5,3.35,.12,0,1.675,end-.04),
      ...[-1,1].flatMap(side => [box(.12,3.35,end,side*2.36,1.675,end/2),
        box(.6,2.8,.12,side*2.3,1.4,.06)]),
    ],
    contains(p: {x:number;y:number;z:number}) {
      v.set(p.x,p.y,p.z).applyMatrix4(local);
      return Math.abs(v.x) <= 2.4 && v.z >= -.05 && v.z <= end && v.y > -.3 && v.y < 3.35;
    },
    update(parent: THREE.Group, south: number) {
      // Spread the two builds over separate idle periods as the shopper
      // passes the escalators. A fast approach still gets a complete room.
      const visible = south > z-48;
      if (!furnished && visible) {
        cancel();
        if (!view) prepare(parent);
        prepare(parent);
      } else if (!furnished && south > z-80 && idle === undefined && typeof requestIdleCallback === "function") {
        idle = requestIdleCallback(() => {
          idle = undefined;
          prepare(parent);
        });
      }
      if (view) view.visible = visible;
    },
    unload() {
      cancel();
      furnished = false;
      if (!view) return;
      const resources = new Set<{ dispose(): void }>();
      view.traverse(o => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        if (mesh instanceof T.InstancedMesh) resources.add(mesh);
        resources.add(mesh.geometry);
        for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
          resources.add(m);
          if ("map" in m && m.map instanceof T.Texture) resources.add(m.map);
        }
      });
      view.removeFromParent();
      view = undefined;
      resources.forEach(r => r.dispose());
    },
  };
}
