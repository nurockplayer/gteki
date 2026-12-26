// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

import { describe, expect, it } from 'vitest';
import type { Part } from '../src/station-ground.js';
import { landingSurvey } from '../src/station-landings.js';

// ENU surface, z rises along x. The renderer stores east, height, negative north.
function sheet(west:number, east:number, z:number, grade=0, kind:Part['kind']='floor'):Part {
  const top=z+(east-west)*grade;
  return {kind, positions:new Float32Array([west,z,-9,east,top,-9,east,top,-11,west,z,-11]),
    indices:new Uint32Array([0,1,2,0,2,3])};
}
const foot={x:0,y:10,z:4};

describe('landing evidence at the source coordinates',()=>{
  it('keeps the original foot and reports both vertical and same-height plan gaps',()=>{
    const probe=landingSurvey([sheet(-1,1,0),sheet(1,3,4)]);
    const v=probe(foot);
    expect(v).toMatchObject({status:'height-gap',deltaM:-4,planGapM:1,supported:false});
    expect(foot.z).toBe(4);
    expect(probe({...foot,z:0.03})).toMatchObject({status:'supported',planGapM:0});
    expect(probe({...foot,z:0.031}).status).toBe('height-gap');
    expect(probe({...foot,y:-10}).status).toBe('outside');
  });

  it('separates a hole, an incomplete footprint and an obstruction',()=>{
    const cut=landingSurvey([sheet(-2,-0.5,4),sheet(0.5,2,4)]);
    expect(cut(foot)).toMatchObject({status:'hole',deltaM:null,planGapM:0.5});
    expect(cut({...foot,x:0.6}).status).toBe('footprint');
    const blocked=landingSurvey([sheet(-2,2,4),sheet(-1,1,5.6,0,'ceiling')]);
    expect(blocked(foot)).toMatchObject({status:'obstruction',supported:false});
  });

  it('interpolates a slope at the actual foot, retaining steep faces as evidence only',()=>{
    const slope=landingSurvey([sheet(-2,2,3.6,0.2)]);
    expect(slope(foot).status).toBe('supported');
    expect(slope({...foot,x:1}).planGapM).toBeCloseTo(0.85,4);
    expect(landingSurvey([sheet(-2,2,3,0.5)])(foot)).toMatchObject({status:'slope',planGapM:null});
  });

  it('counts the floor we stand on only once when a steep face snaps to it',()=>{
    const probe=landingSurvey([sheet(-1,1,4),sheet(-0.02,0.02,3.97,0.5)]);
    const hit=probe({...foot,z:null});
    expect(hit.surfaces).toHaveLength(2);
    expect(hit.candidatesM).toEqual([4]);
    expect(hit.status).toBe('unmeasured');
  });

  it('never fills an unknown height from a different footprint or guesses between stacked floors',()=>{
    const unknown={...foot,z:null};
    const first=sheet(-1,1,4);
    expect(landingSurvey([first])(unknown)).toMatchObject({status:'unmeasured',supported:null,candidatesM:[4]});
    expect(landingSurvey([first,sheet(-1,1,8)])(unknown)).toMatchObject({status:'ambiguous',candidatesM:[4,8]});
    expect(landingSurvey([first])({...unknown,y:-10})).toMatchObject({status:'outside',supported:null,candidatesM:[]});
  });
});
