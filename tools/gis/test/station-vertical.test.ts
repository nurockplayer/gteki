// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

import { describe, expect, it } from 'vitest';
import type { Edge, Node, StationBundle } from '../../../packages/schema/src/index.js';
import { stationGround, type Part } from '../src/station-ground.js';
import { auditVertical } from '../src/station-vertical.js';

// Invented station. The mezzanine and lift stop have the same plan position on separate levels.
const evidence = {sourceIds:['test'],method:'synthetic',checkedDate:'2026-12-26'};
function edge(id:string, mode:Edge['mode'], from:string, to:string):Edge {
  const steps = mode==='stairs' || mode==='escalator';
  return {id,mode,from,to,direction:mode==='escalator'?'forward':'both',paid:false,crossesFareBoundary:false,
    closed:false,wheelchair:!steps,steps,hours:{kind:'always',evidence},verification:'synthetic',
    lengthM:null,geometryEvidence:evidence,accessEvidence:evidence};
}
function sample():StationBundle {
  const node = (id:string,floorId:string,x:number,z:number,kind:Node['kind']='junction'):Node =>
    ({id,floorId,position:{x,y:2,z},kind,inOut:null,sourceRefs:[]});
  return {schema:'gteki.station/0.1',station:{id:'sample',synthetic:true,frame:'ENU',names:[],operators:[],
    origin:{lat:35,lon:139,hM:0,crs:'EPSG:6697',datum:'JGD2011'},datasetVersion:'1',generatedAt:'2026-12-26T00:00:00Z'},
    sources:[],pois:[],coverage:{summary:[],areas:[],gaps:[],freshness:null},
    floors:['B1','M','1'].map((id,i)=>({id,ordinal:i,operatorId:'A',sourceLabels:[],intermediate:id==='M',
      elevationM:2*i,elevationSource:'measured',renderElevationM:2*i})),
    nodes:[node('a','B1',0,0),node('b','M',4,2),node('c','1',10,4),node('d','1',0,4),
      node('p','B1',1,0),node('q','M',5,2),node('r','1',11,4)],
    edges:[edge('S','stairs','a','b'),edge('L','elevator','a','d'),edge('E','escalator','b','c'),
      edge('ap','walk','a','p'),edge('bq','walk','b','q'),edge('cr','walk','c','r'),edge('dr','walk','d','r'),
      edge('split','stairs','q','b')]};
}
function reverse(e:Edge) { [e.from,e.to]=[e.to,e.from]; }

describe('cross-floor acceptance',()=>{
  it('pairs by stable edge, honours an intermediate landing and canonicalises both-way storage only',()=>{
    const now=sample(); reverse(now.edges[0]); now.edges.reverse();
    const report=auditVertical(now,sample());
    expect(report.summary).toMatchObject({verdict:'pass',pass:3,fail:0,incomplete:0,sameFloor:1});
    expect(report.sameFloor.map(e=>e.id)).toEqual(['split']);
    expect(report.rows.find(r=>r.id==='L')?.current).toMatchObject({riseM:4,spanM:0,wheelchair:true});
    expect(report.rows.find(r=>r.id==='E')?.current?.directions).toEqual([{from:'b',to:'c',entry:true,exit:true}]);
  });

  it('locates reversed service, missing and extra edges, displaced landings and changed access',()=>{
    const now=sample();
    reverse(now.edges[2]); now.edges[1].wheelchair=false; now.edges[1].paid=true; now.edges[1].closed=true;
    now.nodes[3].position.x=1.05;
    now.edges[0].id='new';
    const r=auditVertical(now,sample());
    const issues=(id:string)=>r.rows.find(row=>row.id===id)!.failures;
    expect(issues('E')).toContain('direction');
    expect(issues('S')).toEqual(['missing']);
    expect(issues('new')).toContain('extra');
    expect(issues('L')).toEqual(expect.arrayContaining(['landingXY','wheelchair','paid','closed']));
    expect(r.rows.find(x=>x.id==='L')?.current?.directions).toEqual([]);
    expect(r.summary).toMatchObject({verdict:'fail',fail:4});
  });

  it('detects changes of floor, mode, height, severed approaches and incorrect geometry endpoints',()=>{
    const now=sample();
    now.edges[0].mode='escalator'; now.edges[0].direction='forward';
    now.nodes[3].floorId='M'; now.nodes[3].position.z=2;
    now.edges[5].direction='forward'; reverse(now.edges[5]);
    now.edges[2].geometry=[{x:7,y:2,z:2},now.nodes[2].position];
    const r=auditVertical(now,sample());
    const issues=(id:string)=>r.rows.find(row=>row.id===id)!.failures;
    expect(issues('S')).toContain('mode');
    expect(issues('L')).toEqual(expect.arrayContaining(['floor','landingZ']));
    expect(issues('E')).toEqual(expect.arrayContaining(['endpointXY','exit']));
  });

  it('keeps absent measurements, access and a missing reference out of the pass count',()=>{
    const now=sample();
    now.nodes[3].position.z=null; now.nodes[3].renderZ=4; now.floors[2].elevationM=null;
    now.edges[1].wheelchair=null; now.edges[1].accessEvidence=null;
    const r=auditVertical(now,structuredClone(now)), lift=r.rows.find(x=>x.id==='L')!;
    expect(lift.current?.riseM).toBeNull();
    expect(lift.unknown).toEqual(expect.arrayContaining(['height','access']));
    expect(r.summary.verdict).toBe('incomplete');
    expect(auditVertical(sample()).summary).toMatchObject({verdict:'incomplete',pass:0});
    expect(auditVertical({...now,edges:[]},{...now,edges:[]}).summary.verdict).toBe('incomplete');
  });

  it('uses actual glTF up and minus north for body support and refuses a shifted reference frame',()=>{
    const part:Part={kind:'floor',positions:new Float32Array([-2,0,-3, 2,0,-3, 2,0,-1, -2,0,-1]),
      indices:new Uint32Array([0,1,2,0,2,3])};
    const r=auditVertical(sample(),sample(),stationGround([part]));
    const lift=r.rows.find(x=>x.id==='L')!;
    expect(lift.current?.from.supported).toBe(true);
    expect(lift.current?.to.supported).toBe(false);
    expect(lift.failures).toContain('support');
    const other=sample(); other.station.origin.lat+=0.00001;
    expect(()=>auditVertical(sample(),other)).toThrow(/frame/i);
  });
});

describe('reference, service-day and winding flight comparisons',()=>{
  it('leaves an otherwise identical row incomplete without access evidence in the reference',()=>{
    const before=sample();
    before.edges[1].accessEvidence=null;
    const report=auditVertical(sample(),before);
    expect(report.rows.find(r=>r.id==='L')).toMatchObject({verdict:'incomplete',failures:[],unknown:['access']});
  });

  it('interprets the same overnight close on the same service days but detects a one-minute loss',()=>{
    const service=(close:string)=>{
      const b=sample();
      b.edges[1].hours={kind:'window',open:'22:00',close,days:['fri','sat'],evidence};
      return b;
    };
    const lift=(close:string)=>auditVertical(service(close),service('26:00')).rows.find(r=>r.id==='L');
    expect(lift('02:00')?.verdict).toBe('pass');
    expect(lift('01:59')?.failures).toEqual(['hours']);
  });

  it('uses the intermediate points of a returning stair when its landings coincide in plan',()=>{
    const b=sample();
    const a=b.nodes[0].position, end=b.nodes[1].position;
    end.x=a.x;
    b.edges[0].geometry=[a,{x:1,y:3,z:1},end];
    expect(auditVertical(b,b).rows.find(r=>r.id==='S')?.verdict).toBe('pass');
    b.edges[0].geometry=[a,end];
    expect(auditVertical(b,b).rows.find(r=>r.id==='S')?.failures).toEqual(['span']);
  });

  it('does not count a sub-tolerance endpoint offset as travel after snapping to the landings',()=>{
    const before=sample();
    const a=before.nodes[0].position, end=before.nodes[1].position;
    end.x=a.x;
    before.edges[0].geometry=[a,{x:a.x+3,y:a.y,z:1},end];
    const now=structuredClone(before);
    now.edges[0].geometry=[a,{...end,x:end.x+0.1}];
    expect(auditVertical(now,before).rows.find(r=>r.id==='S')?.failures).toEqual(['span']);
  });
});
