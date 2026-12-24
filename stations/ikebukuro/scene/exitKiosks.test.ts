// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { readFileSync } from "node:fs";
import * as T from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { glbPrimitivePlugin, WALKER_BODY } from "@gteki/scene-api";
import type { StationBundle } from "@gteki/schema";
import { expect, it } from "vitest";
import { stairwellWells } from "../../../apps/web/src/explorer/stairwellCut.ts";
import section from "../data/plateau-section.json";
import { CONTEXT_GLB, cutContextStairOpenings } from "./context.ts";
import { EXIT_KIOSKS } from "./exitKiosks.ts";
import { ringDistance, ringSides, type EnuXY } from "./exit32_mouth.ts";

const base = new URL("../gteki/", import.meta.url);
const read = (path: string) => JSON.parse(readFileSync(new URL(path, base), "utf8"));
const bundle = { ...read("station.json"), ...read("graph.json") } as StationBundle;
const subset = { ...bundle, edges: bundle.edges.filter(e => EXIT_KIOSKS.some(k => k.edgeId === e.id)) };
const wells = stairwellWells(subset, e => !e.closed);
type Kiosk = typeof EXIT_KIOSKS[number];
const xyz = ([x, n]: EnuXY, tp: number) => new T.Vector3(x, tp, -n);
const point = (index: number) => section.xyz.slice(3 * index, 3 * index + 3);
const mm = (p: EnuXY, z: number) => [...p, z].map(v => Math.round(v * 1000));

it("registers every upper nose and soffit against the source surfaces independently of the graph", () => {
  expect(section.sourceSha256).toBe("38f17964f0f6e2a41534aad8f6f5c83a3b083bc1d035946442fb52b1c901ac09");
  expect(wells).toHaveLength(4);
  // Consecutive pairs of source triangles (EF_35 tread, InteriorWallSurface over flight).
  const indices = { x11: [14421,10098], x15: [14549,5991], x17: [14293,10110], x26: [15839,482] } as const;
  for (const { id, edgeId, inner, outer, top, lowerCeiling, outward } of EXIT_KIOSKS) {
    const [t, w] = indices[id], [a, b, c, d] = inner;
    const tread = section.fitment.slice(t * 3, t * 3 + 6).map(point);
    const beam = section.wall.slice(w * 3, w * 3 + 6).map(point);
    expect(tread).toEqual(expect.arrayContaining([mm(a,top), mm(b,top)]));
    expect(beam).toEqual(expect.arrayContaining([mm(c,top), mm(d,top), mm(c,lowerCeiling), mm(d,lowerCeiling)]));
    const back = tread.find(v => v[0] !== mm(a,top)[0] && v[0] !== mm(b,top)[0])!;
    const advance = (a[0] - back[0]!/1000)*outward[0] + (a[1] - back[1]!/1000)*outward[1];
    expect(advance).toBeCloseTo(0.30, 2);
    expect(Math.hypot(...outward)).toBeCloseTo(1, 10);
    for (const p of inner) expect(ringDistance(outer)(...p)).toBeCloseTo(.10, 2);
    const node = bundle.nodes.find(n => n.id === id)!;
    expect(subset.edges.find(e => e.id === edgeId)?.to).toBe(id);
    expect(node.position.z).toBe(top);
    expect(ringDistance(inner)(node.position.x, node.position.y)).toBeGreaterThan(0);
  }
});

type Plane = (p: T.Vector3) => number;
const sides = (ring: readonly EnuXY[]): Plane[] => ringSides(ring).map(f => p => f(p.x,-p.z));
// Intersect the source triangles in 3D. Measure projected EN area so a gently
// sloping road is compared on the same basis as the level underside of the hut.
function area(tri: T.Vector3[], planes: Plane[]) {
  let poly = tri;
  for (const h of planes) {
    const next: T.Vector3[] = [];
    poly.forEach((p, i) => {
      const q = poly[(i+1)%poly.length]!, a = h(p), b = h(q);
      if (a >= 0) next.push(p);
      if (a*b < 0) next.push(p.clone().lerp(q, a/(a-b)));
    });
    if (next.length < 3) return 0;
    poly = next;
  }
  return Math.abs(poly.reduce((sum,p,i) => {
    const q = poly[(i+1)%poly.length]!;
    return sum + p.x*q.z - p.z*q.x;
  },0))/2;
}

function measure(mesh: T.Mesh, k: Kiosk) {
  const slab: Plane[] = [p => p.y-k.lowerCeiling, p => k.top-p.y];
  const inside = [...sides(k.inner), ...slab], rim = [...sides(k.outer), ...slab];
  const edge = subset.edges.find(e => e.id === k.edgeId)!;
  const extent = new T.Box3().setFromPoints(edge.geometry!.map(p => xyz([p.x,p.y], p.z!))).expandByScalar(3);
  const mask: Plane[] = [p=>p.x-extent.min.x, p=>extent.max.x-p.x, p=>p.z-extent.min.z, p=>extent.max.z-p.z];
  const { index, attributes: { position } } = mesh.geometry;
  const tri = [new T.Vector3(), new T.Vector3(), new T.Vector3()];
  const standing: string[] = [];
  let opening = 0, border = 0, outside = 0;
  for (let i=0; i<(index?.count ?? position!.count); i+=3) {
    tri.forEach((p,j) => p.fromBufferAttribute(position!, index ? index.getX(i+j) : i+j).applyMatrix4(mesh.matrixWorld));
    if (mask.some(h => tri.every(p => h(p)<0))) continue;
    // Include every facade, gable and roof over this envelope. Compare actual vertices, not just area.
    if (mesh.name.startsWith("ctx_bldg_") && tri.some(p => p.y > k.top)) standing.push(JSON.stringify(tri.map(p => p.toArray())));
    const inner = area(tri,inside), outer = area(tri,rim);
    opening += inner;
    border += outer-inner;
    outside += area(tri,[...mask,...slab])-outer;
  }
  return {opening,border,outside,standing:standing.sort()};
}

for (const [tier, uri] of Object.entries(CONTEXT_GLB)) {
  it(`${tier}: restores the road outside each measured opening, without cutting a door or roof`, async () => {
    const buf = readFileSync(new URL(uri,base));
    const { scene } = await new GLTFLoader().register(glbPrimitivePlugin).parseAsync(Uint8Array.from(buf).buffer,"");
    scene.updateMatrixWorld(true);
    // The same graph with generic ids reproduces the old rectangular cuts up to street level.
    const legacy = scene.clone(true), current = scene.clone(true);
    await cutContextStairOpenings(T, legacy, { ...subset, edges: subset.edges.map(e => ({...e,id:"old-"+e.id})) });
    await cutContextStairOpenings(T, current, subset);
    for (const k of EXIT_KIOSKS) {
      const tile = k.id === "x26" ? "t01_01" : "t00_01";
      for (const kind of ["bldg","road"]) {
        const name = "ctx_"+kind+"_"+tile, get = (root: T.Object3D) => root.getObjectByName(name) as T.Mesh;
        const before = measure(get(scene), k), old = measure(get(legacy), k), now = measure(get(current), k);
        const key = tier+" "+k.id+" "+kind;
        console.log("KIOSK17 "+JSON.stringify({key, orig:before.opening, old:old.opening, now:now.opening, rim:before.border,
          oldOver:before.border+before.outside-old.border-old.outside, rimDiff:now.border-before.border, outDiff:now.outside-before.outside}));
        expect.soft(before.opening,key).toBeGreaterThan(1);
        expect.soft(old.opening,key).toBeGreaterThan(.01);
        expect.soft(now.opening,key).toBeLessThan(1e-4);
        expect.soft(Math.abs(now.border-before.border),key).toBeLessThan(.001);
        expect.soft(Math.abs(now.outside-before.outside),key).toBeLessThan(.001);
        if (kind==="road") expect.soft(before.outside-old.outside,key).toBeGreaterThan(.1);
        else {
          expect(before.standing.length,key).toBeGreaterThan(0);
          expect(now.standing,key).toEqual(before.standing);
          // The measured head remains inside the surveyed exterior. Keep the
          // front-facing obstruction at exactly the same pose and distance.
          const [a,b] = subset.edges.find(e => e.id===k.edgeId)!.geometry!.slice(-2);
          const dir = new T.Vector3(b!.x-a!.x,0,a!.y-b!.y).normalize();
          const eye = xyz([b!.x,b!.y],k.top+WALKER_BODY.eyeM);
          const material = new T.MeshBasicMaterial({side:T.DoubleSide});
          const sight = (m: T.Mesh) => {
            const copy = new T.Mesh(m.geometry,material);
            copy.matrixWorld.copy(m.matrixWorld);
            const cast = (d:T.Vector3) => new T.Raycaster(eye,d).intersectObject(copy,false)[0]?.distance;
            return [cast(dir),cast(new T.Vector3(0,1,0))];
          };
          const reference = sight(get(scene));
          expect(reference[0]).toBeCloseTo(({x11:.703,x15:.640,x17:.356,x26:.353})[k.id],3);
          expect(reference[1]).toBeGreaterThan(.6);
          expect(sight(get(current))).toEqual(reference);
          material.dispose();
        }
      }
    }
  },60_000);
}
