// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

import { mkdir, mkdtemp } from 'node:fs/promises';
import { join } from 'node:path';
import { assertPathWithinStore, ensurePrivateStore, writeJson } from './common.js';
import { readInputs, type Pixels } from './floor-ocr.js';
import { classifyRegions } from './floor-regions-classify.js';
import { regionCandidates } from './floor-regions.js';
import { visitRegion } from './floor-regions-shapes.js';

type Regions = ReturnType<typeof classifyRegions>['regions'];
type Span = { start:number; end:number };
interface Wall {
  vertical:boolean; edge:number; sign:number; thickness:number; passageId:string; runs:Span[];
}
interface Opening {
  shopId:string; passageId:string; box:number[]; widthPx:number; flanksPx:number[];
}

// A gap must interrupt a straight ink band between the same pair of classified areas.
// The full rectangle, not just its midpoint, must be clear on the source image.
function openings(regions: Regions, { width,height,data }: Pixels) {
  const found: Opening[] = [];
  const owner = new Uint16Array(width*height); // upstream limit 5000 regions, zero for unassigned ink
  regions.forEach((r,i) => visitRegion(r,width,p => { owner[p] = i+1; }));
  const dark = (p:number) => Math.max(data[4*p],data[4*p+1],data[4*p+2]) < 128;
  for (const [index,shop] of regions.entries()) {
    if (shop.classification.kind !== 'shop') continue;
    const walls = new Map<string,Wall>();
    // Outer and hole rings both keep the shop on the right in screen coordinates.
    for (const ring of [shop.outer,...shop.holes]) ring.forEach(([x,y],i) => {
      const [u,v] = ring[(i+1)%ring.length];
      const vertical = x===u, sign = Math.sign(vertical ? v-y : x-u);
      const edge = vertical ? x : y, step = sign*(vertical ? 1 : width);
      const a = vertical ? y : x, b = vertical ? v : u;
      const limit = sign===1 ? (vertical ? width : height)-edge : edge;
      for (let t=Math.min(a,b); t<Math.max(a,b); t++) {
        const first = (vertical ? t*width+edge : edge*width+t) + Math.min(0,step);
        let depth = 0;
        while (depth<limit && depth<16 && !owner[first+depth*step] && dark(first+depth*step)) depth++;
        if (!depth || depth===limit) continue;
        const passage = regions[owner[first+depth*step]-1];
        if (passage?.classification.reason !== 'passage') continue;
        const key = [vertical,edge,sign,depth,passage.id].join('/');
        let wall = walls.get(key);
        if (!wall) {
          wall = {vertical,edge,sign,thickness:depth,passageId:passage.id,runs:[]};
          walls.set(key,wall);
        }
        const previous = wall.runs.at(-1);
        if (previous?.end===t) previous.end++;
        else wall.runs.push({start:t,end:t+1});
      }
    });
    for (const {vertical,edge,sign,thickness,passageId,runs} of walls.values()) {
      const low = Math.min(edge,edge+sign*thickness);
      runs.sort((a,b) => a.start-b.start);
      for (let i=1; i<runs.length; i++) {
        const left = runs[i-1], right = runs[i], start = left.end, gap = right.start-start;
        const flanksPx = [left.end-left.start,right.end-right.start];
        if (gap<Math.max(8,2*thickness) || Math.min(...flanksPx)<Math.max(6,thickness)) continue;
        const point = (t:number,n:number) => vertical ? t*width+n : n*width+t;
        let clear = true;
        for (let t=start; t<right.start && clear; t++) {
          const inside = point(t,sign>0 ? low-1 : low+thickness);
          const outside = point(t,sign>0 ? low+thickness : low-1);
          if (owner[inside]!==index+1 || regions[owner[outside]-1]?.id!==passageId) clear=false;
          for (let n=low; n<low+thickness; n++) {
            const p = point(t,n);
            if (!owner[p]) {
              if (Math.min(data[4*p],data[4*p+1],data[4*p+2])<245) clear=false;
            } else if (owner[p]!==owner[inside] && owner[p]!==owner[outside]) clear=false;
            else if (dark(p)) {
              // A dark fill can extend into the gap. Ink restored to a region by the
              // text mask must still match that side's fill before we count it as clear.
              const side = owner[p]===owner[inside] ? inside : outside;
              if ([0,1,2].some(c => Math.abs(data[4*p+c]-data[4*side+c])>16)) clear=false;
            }
          }
        }
        if (!clear) continue;
        const box = vertical ? [low,start,thickness,gap] : [start,low,gap,thickness];
        found.push({shopId:shop.id,passageId,box,widthPx:gap,flanksPx});
      }
    }
  }
  return found;
}

export async function floorEntrances(manifestPath:string, reportPath:string) {
  const inputs = await readInputs(manifestPath);
  const plan = classifyRegions(await regionCandidates(inputs,reportPath),inputs.pixels);
  const entrances = openings(plan.regions,inputs.pixels);
  const store = ensurePrivateStore(), parent = join(store,'out','floor-entrances');
  await mkdir(parent,{recursive:true});
  await assertPathWithinStore(store,parent);
  const output = await mkdtemp(join(parent,'plan-'));
  await writeJson(join(output,'entrances.json'),{...plan,format:'floor-entrances/1',entrances});
  return {output,floorId:plan.floorId,entrances:entrances.length,shopsWithOpenings:new Set(entrances.map(e => e.shopId)).size};
}
