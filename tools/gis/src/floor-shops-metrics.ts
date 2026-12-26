// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

import { NodeIO } from '@gltf-transform/core';
import { place } from './floor-register.js';
import type { Ring } from './floor-regions-shapes.js';
import type { buildShops } from './floor-shops.js';
import { stationGround, type Part, type Vec } from './station-ground.js';

type Build = Awaited<ReturnType<typeof buildShops>>;
type Model = Build['result'];
type XY = Ring[number];
type Edge = {a:XY; b:XY};
type Probe = Edge & {id:string; expect:'open'|'blocked'};
const distance = (a:number[], b:number[]) => Math.hypot(a[0]-b[0],a[1]-b[1]);
const scaled = (p:number[], scale:number):XY => [p[0]*scale,p[1]*scale];
const lerp = (a:XY, b:XY, t:number):XY => [a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1])];

export async function readMesh({result,bytes}: Build) {
  const areas = new Map<string,number>();
  if (!bytes) return {areas,ground:null};
  const meshes = (await new NodeIO().readBinary(bytes)).getRoot().listMeshes();
  const parts = meshes.map(mesh => {
    const primitive = mesh.listPrimitives()[0];
    return {kind:mesh.getName(),positions:primitive.getAttribute('POSITION')!.getArray(),
      indices:primitive.getIndices()!.getArray()} as Part;
  });
  // Calculate each footprint from the triangle range in the encoded file, including cutouts.
  const {positions:p,indices:index} = parts.find(part => part.kind === 'floor')!;
  for (const {category,first,count,feature} of result.spans!) {
    if (category !== 'floor') continue;
    const id = result.features![feature!].id!;
    let area = 0;
    for (let i = first*3; i < (first+count)*3; i += 3) {
      const a = index[i]*3, b = index[i+1]*3, c = index[i+2]*3;
      area += Math.abs((p[b]-p[a])*(p[c+2]-p[a+2]) - (p[c]-p[a])*(p[b+2]-p[a+2]))/2;
    }
    areas.set(id,(areas.get(id) ?? 0)+area);
  }
  return {areas,ground:stationGround(parts)};
}

export function crossings(probes:Probe[], model:Model, ground:ReturnType<typeof stationGround>|null) {
  const point = (p:XY):Vec => {
    const [east,north] = place(model.transform,p);
    return [east,model.baseM,-north];
  };
  const tests = probes.flatMap(probe => {
    const {id,a,b,expect} = probe;
    return [[a,b],[b,a]].map(([from,to]) => {
      const start = point(from), end = point(to);
      const dx = end[0]-start[0], dz = end[2]-start[2];
      // A bad endpoint or a step outside the walker's two-metre reach proves no barrier.
      const reason = !ground ? 'no-model' : Math.hypot(dx,dz)>2+1e-6 ? 'too-long' :
        !ground.stand(start) ? 'unsupported-start' : !ground.stand(end) ? 'unsupported-end' : null;
      const observed = reason ? null : ground!.move(start,dx,dz) ? 'open' : 'blocked';
      return {id,from,to,expect,observed,reason};
    });
  });
  function errors(expected:string) {
    const checked = tests.filter(t => t.observed && t.expect === expected), of = checked.length;
    const count = checked.filter(t => t.observed !== expected).length;
    return {count,of,rate:of ? count/of : null};
  }
  return {tests,falseOpen:errors('blocked'),falseBlocked:errors('open'),untestable:tests.filter(t => t.reason).length};
}

// Restore the exact pixel grid on which the wall spans were split. For the metric
// comparison keep the same image origin and axes, but apply each scale separately.
export function wallEdges(model:Model) {
  const {a,b,tx,ty} = model.transform, square = a*a+b*b;
  const pixel = ({x,y}:{x:number;y:number}):XY => [
    Math.round(((x-tx)*a+(y-ty)*b)/square), Math.round(((x-tx)*b-(y-ty)*a)/square),
  ];
  const byShop = new Map<string,{walls:Edge[]; guards:Edge[]}>();
  for (const c of model.collisions) for (const id of c.owners) {
    if (!byShop.has(id)) byShop.set(id,{walls:[],guards:[]});
    const {walls,guards} = byShop.get(id)!;
    const edge = {a:pixel(c.a),b:pixel(c.b)};
    if (c.role === 'held') guards.push(edge);
    else walls.push(edge); // The lintel represents the boundary across an opening once.
  }
  return byShop;
}

const edgesOf = (ring:Ring) => ring.map((a,i) => ({a,b:ring[(i+1)%ring.length]}));
function areaOf(ring:Ring) {
  return Math.abs(edgesOf(ring).reduce((area,{a,b}) => area+a[0]*b[1]-a[1]*b[0],0))/2;
}

// Nearest point on a segment, indexed by a bounding box hierarchy for traced stair-step edges.
function index(edges:Edge[], scale:number) {
  type Box = {min:XY; max:XY; edges?:Edge[]; left?:Box; right?:Box};
  function split(items:Edge[]):Box {
    const min:XY = [Infinity,Infinity], max:XY = [-Infinity,-Infinity];
    for (const {a,b} of items) for (const k of [0,1]) {
      min[k] = Math.min(min[k],a[k],b[k]);
      max[k] = Math.max(max[k],a[k],b[k]);
    }
    if (items.length<=8) return {min,max,edges:items};
    const axis = max[0]-min[0]>max[1]-min[1] ? 0 : 1;
    items.sort((p,q) => p.a[axis]+p.b[axis]-q.a[axis]-q.b[axis]);
    const mid = Math.floor(items.length/2);
    return {min,max,left:split(items.slice(0,mid)),right:split(items.slice(mid))};
  }
  const tree = split(edges.map(({a,b}) => ({a:scaled(a,scale),b:scaled(b,scale)})));
  return (p:XY) => {
    let nearest:XY = [0,0], best = Infinity;
    function bound({min,max}:Box) {
      return Math.hypot(Math.max(0,min[0]-p[0],p[0]-max[0]),Math.max(0,min[1]-p[1],p[1]-max[1]));
    }
    function visit(box:Box) {
      if (bound(box)>=best) return;
      if (!box.edges) {
        const l = box.left!, r = box.right!;
        if (bound(l)<bound(r)) { visit(l); visit(r); } else { visit(r); visit(l); }
        return;
      }
      for (const {a,b} of box.edges) {
        const u = b[0]-a[0], v = b[1]-a[1];
        const t = ((p[0]-a[0])*u+(p[1]-a[1])*v)/(u*u+v*v);
        const q = lerp(a,b,Math.max(0,Math.min(1,t))), d = distance(p,q);
        if (d<best) { best = d; nearest = q; }
      }
    }
    visit(tree);
    return {metres:best,nearest};
  };
}

export function compareShop(mark:{outer:Ring;holes:Ring[]}, walls:Edge[], areaM2:number, reference:number, scale:number) {
  const referenceAreaM2 = (areaOf(mark.outer)-mark.holes.reduce((s,h) => s+areaOf(h),0))*reference**2;
  const areaDeltaM2 = areaM2-referenceAreaM2;
  const boundary = [mark.outer,...mark.holes].flatMap(edgesOf);
  let total = 0, samples = 0, maxM = -1;
  let worst:{truth:XY;model:XY};
  function sample(edges:Edge[], from:number, other:Edge[], to:number, reverse:boolean) {
    const nearest = index(other,to);
    for (const {a,b} of edges) {
      const steps = Math.ceil(distance(a,b));
      for (let i=0;i<=steps;i++) {
        const p = lerp(a,b,i/steps), hit = nearest(scaled(p,from));
        total += hit.metres;
        samples++;
        if (hit.metres>maxM) {
          maxM = hit.metres;
          const q = scaled(hit.nearest,1/to);
          worst = reverse ? {truth:q,model:p} : {truth:p,model:q};
        }
      }
    }
  }
  sample(boundary,reference,walls,scale,false);
  sample(walls,scale,boundary,reference,true);
  return {referenceAreaM2,areaM2,areaDeltaM2,areaErrorPercent:100*Math.abs(areaDeltaM2)/referenceAreaM2,
    wall:{maxM,meanM:total/samples,samples,worst:worst!}};
}

// Use the physical blocking faces across a gap, which need not coincide with the ink centre.
// Measure the projected clear width once, ignoring transverse returns in a stepped fill.
export function openingFace(box:number[], guards:Edge[]) {
  const [x,y,w,h] = box, axis = w>h ? 0 : 1, across = 1-axis;
  const lo = box[axis], hi = lo+box[axis+2];
  const spans = guards.filter(({a,b}) => a[across]===b[across] && a[across]>=box[across] &&
    a[across]<=box[across]+box[across+2] && a[axis]>=lo && b[axis]<=hi).sort((p,q) => p.a[axis]-q.a[axis]);
  let cursor = lo, total = 0;
  for (const {a,b} of spans) {
    if (a[axis]!==cursor) return null;
    total += (b[axis]-a[axis])*a[across];
    cursor = b[axis];
  }
  if (cursor!==hi) return null;
  const point = (q:number):XY => axis===0 ? [q,total/(hi-lo)] : [total/(hi-lo),q];
  return {a:point(lo),b:point(hi)};
}

export function compareOpening(mark:{a:number[];b:number[]}, face:Edge, reference:number, scale:number) {
  const center = ({a,b}:{a:number[];b:number[]},unit:number) => scaled([a[0]+b[0],a[1]+b[1]],unit/2);
  const widthM = distance(face.a,face.b)*scale, referenceWidthM = distance(mark.a,mark.b)*reference;
  return {widthM,referenceWidthM,widthErrorM:Math.abs(widthM-referenceWidthM),
    centerM:distance(center(mark,reference),center(face,scale))};
}
