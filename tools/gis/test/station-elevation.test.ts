// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

import { describe, expect, it } from 'vitest';
import { registerElevations } from '../src/station-elevation.js';

const origin={lat:35,lon:139,hM:null as number|null,crs:'EPSG:6668',datum:'JGD2011' as const};
const station={id:'demo',graphSha256:'abcd',origin};
const foot=(id:string,x:number,ordinal:number,z:number|null=null)=>({
  id,x,y:2,ordinal,z,operatorId:'T',floorId:'f'+ordinal,
});
const a=foot('a',0,-1), b=foot('b',4,0), c=foot('c',4,1);
const edges=[
  {id:'S',mode:'stairs',from:a,to:b,closed:false,direction:'both',riseM:null,verification:'verified'},
  {id:'L',mode:'elevator',from:c,to:b,closed:true,direction:'forward',riseM:null,verification:'verified'},
];
const header='節點,東 m,北 m,實測高度 m,高程基準,測量誤差 m,來源文件與定位,來源授權,測量日期及時區';
const rows=(...items:string[])=>Buffer.from('\uFEFF'+[header,...items].join('\r\n')+'\r\n');
const reading=(id:string,h:number,datum='LOCAL:site',error=0.01)=>
  [id,id==='a'?0:4,2,h,datum,error,'"Field, point '+id+'"','own','2026-12-27T00:00:00+09:00'].join(',');
const absolute=(id:string,h:number)=>reading(id,h,'EPSG:6697');
const local=[reading('a',-1),reading('b',3),reading('c',7.5)];

describe('station elevation registration',()=>{
  it('fits a single vertical translation using independent controls and retains the source edge',()=>{
    const data=rows(...local,absolute('a',21),absolute('b',25.02));
    const r=registerElevations(station,edges,data);
    expect(r.alignments[0]).toMatchObject({status:'aligned',datum:'LOCAL:site'});
    expect(r.alignments[0].offsetM).toBeCloseTo(22.01);
    expect(r.landings.find(p=>p.id==='c')!.heightM).toBeCloseTo(29.51);
    expect(r.connections[1]).toMatchObject({id:'L',basis:'registered',riseM:null,closed:true,direction:'forward'});
    expect(r.connections[1].candidateRiseM).toBeCloseTo(-4.5);
    expect(r.connections[1].errorM).toBeCloseTo(0.02);
    expect(c.z).toBeNull();
  });

  it('keeps a relative rise but never counts a repeated control as a second anchor',()=>{
    const r=registerElevations(station,edges,rows(...local,absolute('a',21),absolute('a',21)));
    expect(r.alignments[0]).toMatchObject({status:'insufficient',offsetM:null});
    expect(r.landings.find(p=>p.id==='c')!.heightM).toBeNull();
    expect(r.connections[1]).toMatchObject({basis:'relative',candidateRiseM:-4.5});
  });

  it('does not merge inconsistent controls or different unattached survey datums',()=>{
    const bad=registerElevations(station,edges,rows(...local,absolute('a',21),absolute('b',26)));
    expect(bad.alignments[0]).toMatchObject({status:'conflict',offsetM:null});
    expect(bad.connections[1]).toMatchObject({basis:'conflict',candidateRiseM:null});
    const split=registerElevations(station,edges,rows(local[0],reading('b',3,'LOCAL:other')));
    expect(split.connections[0]).toMatchObject({basis:'unresolved',candidateRiseM:null});
  });

  it('isolates conflicting local readings at a landing that is not a control',()=>{
    const r=registerElevations(station,edges,rows(absolute('a',21),absolute('b',24),reading('a',1),reading('b',4),
      reading('c',6,'LOCAL:site',0.02),reading('c',6.1,'LOCAL:site',0.02)));
    expect(r.alignments[0]).toMatchObject({status:'aligned',offsetM:20});
    expect(r.connections[0]).toMatchObject({basis:'survey',candidateRiseM:3});
    expect(r.connections[1]).toMatchObject({basis:'conflict',candidateRiseM:null});
  });

  it('preserves the ENU origin, original height and conflicts with supplied evidence',()=>{
    const known={...station,origin:{...origin,hM:20,crs:'EPSG:6697'}};
    const link={...edges[0],from:{...a,z:1},to:{...b,z:5},riseM:4};
    const r=registerElevations(known,[link],rows(absolute('a',19)));
    expect(r.landings.find(p=>p.id==='a')).toMatchObject({z:1,sourceHeightM:21,status:'conflict'});
    expect(r.connections[0]).toMatchObject({riseM:4,candidateRiseM:null,basis:'conflict'});
    expect(registerElevations(known,[link]).connections[0].basis).toBe('existing');
  });

  it('rejects a reversed or uncertain height order and does not equate different operators',()=>{
    for(const height of [21,20,21.01]) {
      const r=registerElevations(station,edges,rows(absolute('a',21),absolute('b',height)));
      expect(r.connections[0].candidateRiseM).toBeNull();
    }
    const other={...edges[0],to:{...b,operatorId:'X'}};
    expect(registerElevations(station,[other],rows(absolute('a',21),absolute('b',25))).connections[0].candidateRiseM).toBeNull();
  });

  it('does not infer a direction when decimal error bounds touch zero in either direction',()=>{
    const both=[edges[0],{...edges[0],id:'down',from:b,to:a}];
    const rises=(h:number)=>registerElevations(station,both,
      rows(reading('a',10,'EPSG:6697',1.2),reading('b',h,'EPSG:6697',1.2))).connections;
    for (const link of rises(12.4)) {
      expect(link).toMatchObject({basis:'unresolved',reason:'uncertain-sign',candidateRiseM:null});
    }
    expect(rises(12.401).map(e=>e.basis)).toEqual(['survey','survey']);
  });

  it('never uses illustrative geometry as a control or a registered rise',()=>{
    const known={...station,origin:{...origin,hM:0,crs:'EPSG:6697'}};
    const link={...edges[0],from:{...a,z:3.4},to:{...b,z:9.2},riseM:5.8,verification:'geometry_only'};
    const r=registerElevations(known,[link],rows(local[0],local[1]));
    expect(r.alignments[0].offsetM).toBeNull();
    expect(r.landings.every(p=>p.sourceHeightM===null)).toBe(true);
    expect(r.connections[0]).toMatchObject({riseM:5.8,basis:'relative',candidateRiseM:4});
  });

  it('accepts a blank field sheet and a unique XY match, rejects stale or ambiguous bindings',()=>{
    expect(registerElevations(station,edges,rows('a,0,2,,,,,,')).landings[0].heightM).toBeNull();
    const one=absolute('a',0).slice(1);
    expect(registerElevations(station,edges,rows(one)).landings[0].heightM).toBe(0);
    for (const invalid of [absolute('b',25).slice(1),absolute('z',25),absolute('a',21).replace(',0,2',',4,2'),
      reading('a',21,'floor'),reading('a',21,'EPSG:6697',-1),absolute('a',21).replace('own',''),
      absolute('a',21).replace('+09:00',''),absolute('a',21).replace(',21,',',,')]) {
      expect(()=>registerElevations(station,edges,rows(invalid))).toThrow();
    }
  });
});
