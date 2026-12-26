// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/** Commuters from the project's own GLBs, posed on the GPU: one draw per outfit for the whole crowd. */
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { clock, seeded } from "./kit.ts";

const OUTFITS = ["suit", "overcoat", "trench", "cardigan", "knit", "bomber"] as const;
const COATS = [0x262b33, 0x3c4450, 0x6b5a48, 0x8a8f94, 0x5b2f33, 0x2f4a43, 0xb9a88c, 0x44506b, 0x7a4a34, 0xd2ccc0, 0x1d1f22, 0x536b52];
export const POSE = { walk: 0, stand: 1, sit: 2, serve: 3, phone: 4 } as const;
export interface Person { x: number; y: number; z: number; ry: number; pose: number; speed: number; path?: Route; s?: number; side?: number }
export interface Route { pts: { x: number; y: number; z: number }[]; len: number[]; total: number; roundEnds?: boolean }
export function route(pts: { x: number; y: number; z: number }[]): Route {
  const len = [0]; for (let i = 1; i < pts.length; i++) len.push(len[i - 1]! + Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.y - pts[i - 1]!.y, pts[i]!.z - pts[i - 1]!.z));
  return { pts, len, total: len[len.length - 1]! };
}

let pending: Promise<THREE.BufferGeometry[]> | null = null;
function load(low: boolean): Promise<THREE.BufferGeometry[]> {
  return (pending ??= Promise.all(OUTFITS.map(async name => {
    const { scene } = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}commuter-variants/${low ? "low" : "high"}/${name}.glb`);
    const at = (n: string) => scene.getObjectByName("VIS_" + n)!.position, parts: THREE.BufferGeometry[] = [];
    // limb: 0 body, 1 head, ±2 thigh, ±3 shin/foot, ±4 upper arm, ±5 forearm (sign = left/right).
    const joints: [string, number, string, string][] = [["body", 0, "body", "body"], ["head", 1, "head", "head"]];
    for (const [s, k] of [["l", 1], ["r", -1]] as const) joints.push([`thigh_${s}`, 2 * k, `thigh_${s}`, `thigh_${s}`], [`shin_${s}`, 3 * k, `shin_${s}`, `thigh_${s}`], [`foot_${s}`, 3 * k, `shin_${s}`, `thigh_${s}`], [`upper_arm_${s}`, 4 * k, `upper_arm_${s}`, `upper_arm_${s}`], [`forearm_${s}`, 5 * k, `forearm_${s}`, `upper_arm_${s}`]);
    for (const [part, limb, knee, hip] of joints) scene.getObjectByName("VIS_" + part)!.traverse(o => {
      if (!(o instanceof THREE.Mesh)) return;
      const m = o.material as THREE.MeshStandardMaterial, g = (o.geometry as THREE.BufferGeometry).index ? (o.geometry as THREE.BufferGeometry).toNonIndexed() : (o.geometry as THREE.BufferGeometry).clone();
      for (const k of Object.keys(g.attributes)) if (k !== "position" && k !== "normal") g.deleteAttribute(k);
      const p = at(part); g.translate(p.x, p.y, p.z);
      const n = g.getAttribute("position").count, outer = m.name.endsWith("_outer"), a = at(knee), b = at(hip), c = outer ? new THREE.Color(1, 1, 1) : m.color;
      const fill = (size: number, v: number[]) => { const arr = new Float32Array(n * size); for (let i = 0; i < n; i++) arr.set(v, i * size); return new THREE.BufferAttribute(arr, size); };
      g.setAttribute("aCol", fill(4, [c.r, c.g, c.b, outer ? 1 : 0])); g.setAttribute("aKnee", fill(3, [a.x, a.y, a.z])); g.setAttribute("aHip", fill(4, [b.x, b.y, b.z, limb]));
      parts.push(g);
    });
    return mergeGeometries(parts)!;
  })));
}

const VERT = /* glsl */ `
attribute vec4 aCol;attribute vec3 aKnee;attribute vec4 aHip;attribute vec4 aWho;uniform float uT;varying vec4 vCol;
mat3 pitch(float a){float c=cos(a),s=sin(a);return mat3(1.,0.,0.,0.,c,s,0.,-s,c);}
void pose(inout vec3 p,inout vec3 n){
  float limb=abs(aHip.w),side=sign(aHip.w),mode=aWho.y,ph=uT*aWho.z*4.1+aWho.x*6.283;
  float th=0.,sh=0.,ua=0.,fa=0.;
  if(mode<.5){float s=sin(ph)*side;th=s*.5;sh=-max(0.,cos(ph)*side)*.85-.06;ua=-s*.42;fa=.34;}
  else if(mode<1.5){float s=sin(uT*.7+aWho.x*9.);th=0.;ua=.04+.02*s;fa=.12;}
  else if(mode<2.5){th=1.5;sh=-1.5;ua=.42;fa=.7;}
  else if(mode<3.5){ua=.62+.1*sin(uT*1.3+aWho.x*8.)*side;fa=.95;}
  else{ua=side<0.?.62:.05;fa=side<0.?1.5:.15;}
  if(limb>2.5&&limb<3.5){mat3 m=pitch(sh);p=m*(p-aKnee)+aKnee;n=m*n;}
  if(limb>4.5){mat3 m=pitch(fa);p=m*(p-aKnee)+aKnee;n=m*n;}
  if(limb>1.5){mat3 m=pitch(limb<3.5?th:ua);p=m*(p-aHip.xyz)+aHip.xyz;n=m*n;}
  if(mode<.5)p.y+=abs(cos(ph))*.022-.02;
  if(mode>1.5&&mode<2.5)p.y-=.44;
  if(limb>.5&&limb<1.5&&mode>3.5){mat3 m=pitch(-.32);p=m*(p-aHip.xyz)+aHip.xyz;n=m*n;}
}`;
function material(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.82 });
  m.onBeforeCompile = s => {
    s.uniforms.uT = clock;
    s.vertexShader = s.vertexShader.replace("#include <common>", `#include <common>\n${VERT}`)
      .replace("#include <beginnormal_vertex>", "vec3 objectNormal=normal;vec3 posed=position;pose(posed,objectNormal);vCol=aCol;").replace("#include <begin_vertex>", "vec3 transformed=posed;");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec4 vCol;").replace("#include <color_fragment>", "diffuseColor.rgb*=mix(vCol.rgb,vColor.rgb,vCol.a);");
  };
  m.customProgramCacheKey = () => "grand-people";
  return m;
}

/** Where the visitor stands and looks; people far off or well behind are not drawn. */
export const view = { x: 0, y: 0, z: 0, dx: 0, dz: -1, on: false, far: 115 };

export class People {
  readonly group = new THREE.Group();
  private readonly meshes: { mesh: THREE.InstancedMesh; who: THREE.InstancedBufferAttribute; list: Person[]; at: Float32Array; tag: Float32Array; tint: Float32Array }[] = [];
  private readonly t = new THREE.Object3D();
  ready: Promise<void>;
  constructor(readonly list: Person[], low = false, seed = 7) {
    this.group.name = "people";
    this.ready = load(low).then(geometries => {
      const r = seeded(seed), mat = material(), color = new THREE.Color();
      geometries.forEach((base, k) => {
        const mine = list.filter((_, i) => i % geometries.length === k);
        if (!mine.length) return;
        const g = base.clone(), who = new THREE.InstancedBufferAttribute(new Float32Array(mine.length * 4), 4), mesh = new THREE.InstancedMesh(g, mat, mine.length);
        mine.forEach((p, i) => { who.setXYZW(i, r(), p.pose, p.speed, 0); mesh.setColorAt(i, color.set(COATS[Math.floor(r() * COATS.length)]!)); });
        g.setAttribute("aWho", who); mesh.frustumCulled = false; mesh.userData.noAO = true; mesh.castShadow = true; mesh.receiveShadow = true;
        const at = new Float32Array(mine.length * 16); this.meshes.push({ mesh, who, list: mine, at, tag: (who.array as Float32Array).slice(), tint: (mesh.instanceColor!.array as Float32Array).slice() }); this.group.add(mesh); this.place(mine, at, 0, true); this.show(this.meshes[this.meshes.length - 1]!);
      });
    });
  }
  private place(list: Person[], at: Float32Array, dt: number, all = false) {
    const t = this.t;
    list.forEach((p, i) => {
      if (p.path) {
        p.s = (p.s! + p.speed * dt) % p.path.total;
        const { pts, len } = p.path; let k = 1; while (k < len.length - 1 && len[k]! < p.s) k++;
        const a = pts[k - 1]!, b = pts[k]!, dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz) || 1;
        let f = (p.s - len[k - 1]!) / (len[k]! - len[k - 1]! || 1), o = p.side ?? 0;
        const want = Math.atan2(-dx, -dz);
        if (p.path.roundEnds) {
          // Each straight leg contributes a quarter-circle at either end. Replace the arc
          // length rθ by its forward projection r sin θ and face the tangent throughout.
          const bend = (f < 0.5 ? -1 : 1) * Math.max(0, Math.PI / 2 - Math.min(f, 1 - f) * d / o);
          f += o * (Math.sin(bend) - bend) / d;
          o *= Math.cos(bend);
          p.ry = want + bend;
        } else {
          const turn = Math.atan2(Math.sin(want - p.ry), Math.cos(want - p.ry));
          p.ry += all ? turn : turn * Math.min(1, dt * 5);
        }
        t.position.set(a.x + dx * f - (dz / d) * o, a.y + (b.y - a.y) * f, a.z + dz * f + (dx / d) * o);
      } else if (all) t.position.set(p.x, p.y, p.z); else return;
      t.rotation.y = p.ry; t.updateMatrix(); t.matrix.toArray(at, i * 16);
    });
  }
  private show(m: (typeof this.meshes)[number]) {
    const to = m.mesh.instanceMatrix.array as Float32Array, who = m.who.array as Float32Array, tint = m.mesh.instanceColor!.array as Float32Array, moved = this.group.matrixWorld.elements; let n = 0;
    for (let i = 0; i < m.list.length; i++) {
      const x = m.at[i * 16 + 12]! + moved[12]! - view.x, y = m.at[i * 16 + 13]! + moved[13]! - view.y, z = m.at[i * 16 + 14]! + moved[14]! - view.z, d = Math.hypot(x, y, z);
      if (view.on && (d > view.far || Math.hypot(x, z) < 0.95 && Math.abs(y) < 1.5 || (d > 9 && x * view.dx + z * view.dz < d * 0.25))) continue;
      for (let j = 0; j < 16; j++) to[n * 16 + j] = m.at[i * 16 + j]!; for (let j = 0; j < 4; j++) who[n * 4 + j] = m.tag[i * 4 + j]!; for (let j = 0; j < 3; j++) tint[n * 3 + j] = m.tint[i * 3 + j]!; n++;
    }
    m.mesh.count = n; m.mesh.instanceMatrix.needsUpdate = true; m.who.needsUpdate = true; m.mesh.instanceColor!.needsUpdate = true;
  }
  update(dt: number) { for (const m of this.meshes) { if (m.list.some(p => p.path)) this.place(m.list, m.at, dt); this.show(m); } }
  dispose() { for (const m of this.meshes) { m.mesh.geometry.dispose(); m.mesh.dispose(); } }
}
