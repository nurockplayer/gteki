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
  return {
    door: linkDoor,
    yaw: linkYaw,
    floor: box(4.8,.08,end,0,-.04,end/2),
    walls: [
      box(5.2,.08,end,0,3.39,end/2), box(5,3.35,.12,0,1.675,end+.06),
      ...[-1,1].flatMap(side => [box(.12,3.35,end,side*2.36,1.675,end/2),
        box(.6,2.8,.12,side*2.3,1.4,.06)]),
    ],
    contains(p: {x:number;y:number;z:number}) {
      v.set(p.x,p.y,p.z).applyMatrix4(local);
      return Math.abs(v.x) <= 2.4 && v.z >= -.05 && v.z <= end && v.y > -.3 && v.y < 3.35;
    },
    update(parent: THREE.Group, south: number) {
      if (!view && south > z-48) {
        const passage = seibuPassage(T,passageLength,low);
        const hall = seibuArrival(T,low);
        hall.position.z = passageLength;
        view = new T.Group();
        view.name = "seibu-b1-link";
        view.applyMatrix4(placement);
        // The gallery is wider and taller than the 4 × 2.8 m aperture.
        // Finish its north face, including the return past the plate corner.
        const bronze = new T.MeshBasicMaterial({color:0x71503c});
        const trim = (w:number,h:number,a:number,b:number) => {
          const m = new T.Mesh(new T.BoxGeometry(w,h,.12), bronze);
          m.position.set(a,b,.06);
          view!.add(m);
        };
        trim(5.2,.55,0,3.075);
        for (const side of [-1,1]) trim(.6,2.8,side*2.3,1.4);
        view.add(passage,hall);
        parent.add(view);
      }
      if (view) view.visible = south > z-48;
    },
    unload() {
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
