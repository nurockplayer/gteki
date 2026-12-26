// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { stationEnuProjector } from '../../tools/gis/src/station-enu.ts'
import { stationGround, type Vec, type Part } from '../../tools/gis/src/station-ground.ts'
import { stationStairs } from '../../tools/gis/src/station-stairs.ts'
import { stationLinks } from '../../tools/gis/src/station-links.ts'
import { startCrossing, advanceCrossing, nearbyLink } from '../../tools/gis/src/station-crossing.ts'

const member = 'udx/ubld/53394651_ubld_6697_op.gml'
const original = '9f7c428fee845a4685a5b928fd2cc03384b96a10a6875fe8765dd096a45a7419'
const selected = 'b33d774555b16d7e8a479eafa97939b7ab6aa24079601d9a6aae603fddcf2dd2'
const building = 'ubld_016ebcec-840c-4bc2-a845-05397425d0ac'
const rooms = [2,3,6,7]
const hash = (b:Buffer) => createHash('sha256').update(b).digest('hex')
function select(input:Buffer) {
  if (hash(input) === original) {
    const s = input.toString('utf8')
    const start = s.indexOf('gml:id="'+building+'"')
    assert(start > 0)
    const end = s.indexOf('>', start)+1
    const blocks = s.slice(end,s.indexOf('</uro:UndergroundBuilding>',end))
      .match(/<bldg:interiorRoom>.*?<\/bldg:interiorRoom>/gs)!
    input = Buffer.from(s.slice(0,s.indexOf('</gml:boundedBy>')+'</gml:boundedBy>'.length)
      + s.slice(s.lastIndexOf('<core:cityObjectMember>',start),end)
      + rooms.map(i=>blocks[i]).join('')
      + '</uro:UndergroundBuilding></core:cityObjectMember>\n</core:CityModel>')
  }
  assert.equal(hash(input),selected,'unexpected selected CityGML SHA256')
  return input.toString('utf8')
}
const args=process.argv.slice(2)
const check=args.includes('--check')
const [file,flag,frn]=args.filter(arg=>arg!=='--check')
assert(file && (!flag || flag==='--frn') && args.length===1+Number(check)+(frn?2:0),
  'survey.mts [--check] member.gml [--frn entrance.gml]')
const xml = select(readFileSync(file))
const origin = {lat:35.711,lon:139.7735,hM:0}
const project = stationEnuProjector(origin)
// Recorded independently of the walk. Optional --frn remeasures both gaps.
const entranceEvidence={
  feature:'frn_4dae63bc-9964-4a57-b697-91db4f894117',
  member:'udx/frn/53394651_frn_6697_op.gml',
  original:'a737850099a7fa26e3954fa037986f9ab6950557c68d10e3a8411359a2326b59',
  selected:'141e1e9581b298a2903cbd8921ae6d9ea0925598ddb64c6f50dcf6dbd160d897',
  nearestFloorVertexGapM:{6:0.000181458,7:0.168137187},
  scope:'Station identification only. Distinct vertices. Excluded from walk mesh.'
}
function checkEntrance(input:Buffer){
  const {feature,original,selected,nearestFloorVertexGapM}=entranceEvidence
  if(hash(input)===original){
    const s=input.toString('utf8'), start=s.indexOf('gml:id="'+feature+'"')
    assert(start>0)
    input=Buffer.from(s.slice(0,s.indexOf('</gml:boundedBy>')+'</gml:boundedBy>'.length)
      +s.slice(s.lastIndexOf('<core:cityObjectMember>',start),
        s.indexOf('</core:cityObjectMember>',start)+'</core:cityObjectMember>'.length)
      +'\n</core:CityModel>')
  }
  assert.equal(hash(input),selected)
  function vertices(text:string){
    return [...text.matchAll(/<gml:posList>([^<]+)</g)].flatMap(([,list])=>{
      const v=list.trim().split(/\s+/).map(Number)
      return Array.from({length:v.length/3},(_,i)=>project(v[3*i],v[3*i+1],v[3*i+2]))
    })
  }
  const sign=vertices(input.toString('utf8'))
  for(const room of [6,7] as const){
    const block=xml.split('<bldg:interiorRoom>')[rooms.indexOf(room)+1]
    const floor=vertices(block.match(/<bldg:FloorSurface\b.*?<\/bldg:FloorSurface>/gs)!.join(''))
    let gap=Infinity, nearest
    for(const p of floor)for(const q of sign){
      const d=Math.hypot(...p.map((v,i)=>v-q[i]))
      if(d<gap){gap=d;nearest={floor:p,frn:q}}
    }
    assert(gap>0 && Number.isFinite(gap))
    assert.equal(Number(gap.toFixed(9)),nearestFloorVertexGapM[room],`FRN gap for room ${room}`)
    console.log(feature,room,gap,nearest)
  }
}
if(frn)checkEntrance(readFileSync(frn))

const kinds = {FloorSurface:'floor',InteriorWallSurface:'wall',CeilingSurface:'ceiling',
  IntBuildingInstallation:'fitment',Door:'door', ClosureSurface:'closure'} as const
type Face = {room:number, id:string, owner:string, kind:Part['kind']|'closure', p:Vec[]}
const faces:Face[]=[]
const roomIds:string[]=[]
// Only the pinned subset. Solid references repeat the inline polygons. No retriangulation.
assert(!xml.includes('<gml:interior'))
let owner='', id='', kind:Face['kind']='closure'
for (const [,tag,value,list] of xml.matchAll(/<(?:bldg|gml):(\w+) gml:id="([^"]+)"|<gml:posList>([^<]+)</g)) {
  if (tag==='Room') roomIds.push(value)
  if (tag in kinds) { kind=kinds[tag as keyof typeof kinds]; owner=value }
  if (tag==='Polygon') id=value
  if (!list) continue
  const v=list.trim().split(/\s+/).map(Number)
  assert.equal(v.length,12)
  assert.deepEqual(v.slice(0,3),v.slice(9))
  const p=[0,3,6].map(i=>{
    const [x,n,y]=project(v[i],v[i+1],v[i+2])
    return [x,y,-n].map(Math.fround) as Vec
  })
  faces.push({room:rooms[roomIds.length-1],id,owner,kind,p})
}
assert.equal(faces.length,3692)
const parts:Part[]=[]
for(const k of Object.values(kinds)){
  if(k==='closure') continue
  const positions=new Float32Array(faces.filter(f=>f.kind===k).flatMap(f=>f.p.flat()))
  parts.push({kind:k,positions,indices:Uint32Array.from({length:positions.length/3},(_,i)=>i)})
}
const ground=stationGround(parts)
const flights=stationStairs(parts)
const distance=(a:Vec,b:Vec)=>Math.hypot(a[0]-b[0],a[2]-b[2])
// The only west flight is the regular part of the southwest installation.
const seed=flights.find(f=>f.treads[0][0]<0)!
const a=seed.treads[0], b=seed.treads.at(-1)!
const ux=(b[0]-a[0])/distance(a,b), uz=(b[2]-a[2])/distance(a,b)
const s=([x,,z]:Vec)=>(x-a[0])*ux+(z-a[2])*uz
const t=([x,,z]:Vec)=>(z-a[2])*ux-(x-a[0])*uz
const at=(d:number,y:number,w=0):Vec=>[a[0]+d*ux-w*uz,y,a[2]+d*uz+w*ux]
const stair=faces.filter(f=>f.room===7&&f.kind==='fitment')
const flat=stair.filter(f=>f.p.every(p=>p[1]===f.p[0][1]))
const levels=[...new Set(flat.map(f=>f.p[0][1]))].sort((a,b)=>a-b)
function slice(p:Vec[]){
  return p.flatMap((v,i)=>{
    const w=p[(i+1)%p.length]
    if((t(v)>0)===(t(w)>0))return []
    return [s(v)+(s(w)-s(v))*t(v)/(t(v)-t(w))]
  })
}
const strips=levels.map(y=>{
  const cuts=flat.filter(f=>f.p[0][1]===y).flatMap(f=>slice(f.p))
  return {y,lo:Math.min(...cuts),hi:Math.max(...cuts)}
})
const extra=strips.filter(o=>o.y<a[1]).map(o=>at((o.lo+o.hi)/2,o.y))
// Use only the common width, including the notch. Every axis centre is
// inside a real horizontal triangle interval. The top strip is the landing lip.
const treads=[...extra,...seed.treads]
assert.equal(treads.length,levels.length-1)
treads.forEach((v,i)=>{
  assert.equal(v[1],levels[i])
  assert(flat.some(f=>{
    const cuts=slice(f.p)
    return f.p[0][1]===v[1]&&Math.min(...cuts)<=s(v)&&Math.max(...cuts)>=s(v)
  }))
})
const width=2*Math.min(...flat.flatMap(f=>f.p.map(v=>Math.abs(t(v)))))
assert.equal(new Set(stair.map(f=>f.owner)).size,1)
const flight={width,treads,run:distance(treads[0],b)/(treads.length-1),
  rise:(b[1]-treads[0][1])/(treads.length-1)}
const {links,rejected}=stationLinks(parts,ground,[flight])
assert.deepEqual(rejected,[])
const raw=stationLinks(parts,ground,flights)
assert.equal(raw.links.length,0)
assert.equal(extra.length,2)
const link=links[0]
const entry=at(5.32,link.high[1],-.8)
const probe:Vec=[29.8,link.low[1],-10.56]
const target=ground.stand([28.8,link.low[1],-10.42])
assert(target)
const hall:Vec[]=[link.low,[-3.3,link.low[1],4.4],[20.9,link.low[1],1.1],
  [20,link.low[1],-9.2],target]
const stop=hall.at(-1)!
const route=[entry,link.high,...hall]
const length=(a:Vec,b:Vec)=>Math.hypot(distance(a,b),a[1]-b[1])
const pairs=<T,>(v:T[])=>v.slice(1).map((b,i)=>[v[i],b] as const)
const heading=(a:Vec,b:Vec)=>(Math.atan2(b[0]-a[0],a[2]-b[2])*180/Math.PI+360)%360
function replay(up:boolean,start:Vec){
  const order=up?[...route].reverse():route
  let foot=start
  assert.deepEqual(foot,order[0])
  let steps=0,crossingSteps=0,metres=0,peakHall=link.low[1]
  for(const [from,to] of pairs(order)){
    assert.deepEqual(foot,from)
    if(from===(up?link.low:link.high)){
      assert.deepEqual(nearbyLink(ground,links,foot),{link,up})
      let crossing:ReturnType<typeof startCrossing>|null=startCrossing([flight],link,up)
      assert.deepEqual(crossing.path[0],foot)
      metres+=pairs(crossing.path).reduce((sum,[p,q])=>sum+length(p,q),0)
      while(crossing){
        const result=advanceCrossing(ground,foot,crossing,.05)
        assert(!result.blocked)
        foot=result.foot
        crossing=result.crossing
        crossingSteps++
      }
    }else{
      for(let n=Math.ceil(distance(from,to)/.05);n;n--){
        const next=ground.move(foot,(to[0]-foot[0])/n,(to[2]-foot[2])/n)
        assert(next,`blocked from ${foot} towards ${to}`)
        metres+=length(foot,next)
        foot=next
        if(from!==entry&&to!==entry) peakHall=Math.max(peakHall,foot[1])
        steps++
      }
    }
    assert.deepEqual(foot,to)
    assert.deepEqual(ground.stand(foot),foot)
  }
  return {steps,crossingSteps,metres,peakHall,end:foot}
}
const outbound=replay(false,ground.stand(entry)!), inbound=replay(true,outbound.end)

// Independent measurements only. Intersect triangles with each segment's local frame.
// The enclosing rectangle includes both end discs, so its lowest soffit is conservative.
const radius=.22, body=1.75
function clip(p:Vec[],side:(v:Vec)=>number):Vec[]{
  const out:Vec[]=[]
  p.forEach((v,i)=>{
    const w=p[(i+1)%p.length],d=side(v),e=side(w)
    if(d>=0)out.push(v)
    if((d>=0)!==(e>=0))out.push(v.map((x,j)=>x+(w[j]-x)*d/(d-e)) as Vec)
  })
  return out
}
function pointGap(p:Vec,a:Vec,b:Vec){
  const dx=b[0]-a[0],dz=b[2]-a[2]
  const u=Math.min(1,Math.max(0,((p[0]-a[0])*dx+(p[2]-a[2])*dz)/(dx*dx+dz*dz)||0))
  return Math.hypot(a[0]+u*dx-p[0],a[2]+u*dz-p[2])
}
function section(from:Vec,to:Vec,p:Vec[],pad:number){
  const d=distance(from,to),x=(to[0]-from[0])/d,z=(to[2]-from[2])/d
  const along=(v:Vec)=>(v[0]-from[0])*x+(v[2]-from[2])*z
  const across=(v:Vec)=>(v[2]-from[2])*x-(v[0]-from[0])*z
  return clip(clip(clip(clip(p,v=>along(v)+pad),v=>d+pad-along(v)),
    v=>pad+across(v)),v=>pad-across(v))
}
function gap(a:Vec,b:Vec,p:Vec[]){
  if(section(a,b,p,0).length)return 0
  return Math.min(...p.flatMap((v,i)=>{
    const w=p[(i+1)%p.length]
    return [pointGap(v,a,b),pointGap(a,v,w),pointGap(b,v,w)]
  }))
}
const stairPath=startCrossing([flight],link,false).path
const plan=[entry,...stairPath,...hall.slice(1)]
const minima:Record<string,{m:number,face:number}>={}
function record(key:string,m:number,face:number){
  if(m<(minima[key]?.m??Infinity))minima[key]={m,face}
}
const floorTrace=new Set<number>(), seams=new Set<number>()
const pillars=new Map<string,Vec>()
function grade([a,b,c]:Vec[]){
  const [x,y,z]=b.map((v,i)=>v-a[i]),[u,v,w]=c.map((n,i)=>n-a[i])
  return Math.hypot(y*w-v*z,x*v-u*y)/Math.abs(x*w-u*z)
}
const floorEdges=new Map<string,{p:Vec[],i:number,count:number}>()
faces.forEach(({p,room,kind,owner},i)=>{
  if(room===2&&kind==='fitment'&&!pillars.has(owner)){
    const all=faces.filter(f=>f.owner===owner).flatMap(f=>f.p)
    const centre=([0,1,2].map(j=>{
      const v=all.map(q=>q[j])
      return (Math.min(...v)+Math.max(...v))/2
    })) as Vec
    if(centre[2]>-1)pillars.set(owner,centre)
  }
  if(kind==='floor' && grade(p)<=.25){
    for(const [a,b] of pairs([...p,p[0]])){
      const key=[String(a),String(b)].sort().join('|')
      const edge=floorEdges.get(key)??{p:[a,b],i,count:0}
      edge.count++
      floorEdges.set(key,edge)
    }
  }
})
for(const [a,b] of pairs(plan)){
  const crossing=stairPath.includes(a)&&stairPath.includes(b)
  const high=Math.max(a[1],b[1]),low=Math.min(a[1],b[1])
  const zone=crossing?'stair':a===entry?'entry':'hall'
  let top=high
  if(!crossing){
    for(const [i,f] of faces.entries()){
      if(f.kind!=='floor'&&f.kind!=='closure')continue
      const cut=section(a,b,f.p,radius)
      if(!cut.length)continue
      if(f.kind==='closure'){seams.add(i);continue}
      if(grade(f.p)>.25)continue
      floorTrace.add(i)
      top=Math.max(top,...cut.map(v=>v[1]))
    }
    for(const e of floorEdges.values())if(e.count===1)
      record(zone+'FloorEdge',gap(a,b,e.p),e.i)
  }
  for(const [i,f] of faces.entries()){
    if(f.kind==='closure'||f.kind==='floor')continue
    const p=f.p
    if(f.kind!=='fitment'||f.room!==7){
      for(const v of section(a,b,p,radius))record(zone+'Headroom',v[1]-top,i)
    }
    if(f.kind==='ceiling'||f.kind==='fitment'&&f.room===7)continue
    const slab=clip(clip(p,v=>v[1]-low),v=>top+body-v[1])
    if(!slab.length)continue
    const d=gap(a,b,slab)
    record(f.kind,d,i)
    if(f.kind==='wall')record(zone+'Wall',d,i)
    if(f.kind==='door'&&f.room===7)record('insideDoor',d,i)
    if(pillars.has(f.owner))record(f.owner,d,i)
  }
}
// Beyond the visitor stop: test the seam separately in both directions.
const across=ground.move(stop,probe[0]-stop[0],probe[2]-stop[2])
assert.deepEqual(across,probe)
assert.deepEqual(ground.move(across,stop[0]-probe[0],stop[2]-probe[2]),stop)
const edge=faces[2909].p.filter(p=>p[1]===probe[1])
assert.equal(edge.length,2)
const setback=pointGap(stop,edge[0],edge[1])
assert(setback>radius)
const blocked=ground.move(probe,edge[0][0]/2+edge[1][0]/2-probe[0],edge[0][2]/2+edge[1][2]/2-probe[2])
assert.equal(blocked,null)
const legs=pairs(route).map(([p,q])=>({
  m:distance(p,q),deg:heading(p,q),returnDeg:heading(q,p)
}))
const seamsAt=[1560,1547].map((i,j)=>{
  const [a,b]=faces[i].p.filter(p=>p[1]<4)
  const floors=faces.flatMap((f,k)=>f.kind==='floor'&&[a,b].every(p=>f.p.some(q=>String(p)===String(q)))?[k]:[])
  assert.equal(floors.length,2)
  const [u,v]=j?[stop,probe]:pairs(hall)[0]
  const side=(p:Vec)=>(p[0]-a[0])*(b[2]-a[2])-(p[2]-a[2])*(b[0]-a[0])
  assert(side(u)*side(v)<0)
  const frac=side(u)/(side(u)-side(v))
  const x=u[0]+frac*(v[0]-u[0]),z=u[2]+frac*(v[2]-u[2])
  const along=(z-a[2])/(b[2]-a[2])
  assert(along>0&&along<1)
  return {floors,at:[x,a[1]+along*(b[1]-a[1]),z],edge:[a,b],fromPrevious:distance(u,v)*frac,toNext:distance(u,v)*(1-frac)}
})
assert.equal([...floorEdges.values()].filter(e=>e.count===1).length,ground.stats.openFloorEdges)
for(const [key,{m}] of Object.entries(minima))assert(m>(key.endsWith('Headroom')?body:radius),key)
// Face indices are stable because both accepted sources reduce to the same bytes.
// Check the opposite door faces, then the actual lip and bottom riser joins.
function common(i:number,j:number){
  return faces[i].p.filter(p=>faces[j].p.some(q=>String(p)===String(q)))
}
assert.equal(common(3464,3611).length,3)
assert.equal(common(3466,3621).length,3)
const [left,right]=common(3466,3621).filter(p=>p[1]===entry[1])
const side=(v:Vec)=>(v[0]-left[0])*(right[2]-left[2])-(v[2]-left[2])*(right[0]-left[0])
assert(side(entry)*side(link.high)>0)
const entryFloors=faces.flatMap(({room,kind,p},i)=>{
  if(kind!=='floor'||room!==7||p[0][1]!==entry[1])return []
  const signs=p.map((q,j)=>{
    const r=p[(j+1)%3]
    return Math.sign((r[0]-q[0])*(entry[2]-q[2])-(r[2]-q[2])*(entry[0]-q[0]))
  })
  return signs.every(n=>n===signs[0])?[i]:[]
})
assert.equal(entryFloors.length,1)
const joins=[[3478,3685],[3474,3622]].map(([floor,installation])=>{
  const edge=common(floor,installation)
  assert.equal(edge.length,2)
  return {floor,installation,width:distance(edge[0],edge[1])}
})
const evidence=[...new Set([3464,3466,3611,3621,3685,3622,3686,3688,3689,3690,3691,3478,3496,3474,3483,130,1987,1984,1983,2908,2909,
  ...seamsAt.flatMap(o=>o.floors),...Object.values(minima).map(v=>v.face)])]
const receipt={
  source:{credit:'国土交通省 Project PLATEAU 台東区 2025 CC BY 4.0 / GTEki 加工',member,original,selected,building,rooms,roomIds,origin,axes:'east, TP, south (m)',
    index:'0-based selected gml:Polygon order',triangles:faces.length,virtual:faces.length-ground.stats.triangles,
    interiorRings:0,ground:ground.stats},
  scope:'Model only. No external crossing, gate, access or eastern ascent verified.',
  body:{radius,height:body,grade:.25},
  frn:entranceEvidence,
  entrance:{room:7,side:'inside the upper door',entryFloors,doorFaces:[3464,3466,3611,3621],width:distance(left,right),
    distanceToDoor:pointGap(entry,left,right)},
  route,legs,planM:legs.reduce((v,l)=>v+l.m,0),outbound,inbound,
  stair:{joins,owner:stair[0].owner,rawFlights:flights.map(f=>f.treads.length),rawRejected:raw.rejected,
    seed:flights.indexOf(seed),addedAxisSections: strips.slice(0,extra.length),width,run:flight.run,rise:flight.rise,
    risers:levels.length,drop:link.high[1]-link.low[1],depths:strips.map(o=>o.hi-o.lo),
    stairPath,link,lowerStand:slice(stair[0].p)[0]-s(link.low),upperStand:s(link.high)-strips.at(-1)!.lo},
  floorEnvelope:[...floorTrace],maxEnvelopeGrade:Math.max(...[...floorTrace].map(i=>grade(faces[i].p))),
  virtualAtJoins:[...seams],seamsAt,pillars:Object.fromEntries(pillars),minima,
  stop:{owner:faces[2909].owner,edge,step:faces[2909].p[0][1]-probe[1],setback,bodyGap:setback-radius,
    reason:'Turn before 2/3. No accepted east link.',
    separateProbe:{probe,setback:pointGap(probe,edge[0],edge[1]),seamBothWays:true,moveToRiserBlocked:true}},
  evidence:Object.fromEntries(evidence.map(i=>[i,[faces[i].room,faces[i].kind,faces[i].id]]))
}
const compact=(value:unknown)=>value===entranceEvidence
  ? JSON.stringify(entranceEvidence)
  : JSON.stringify(value,(_,v)=>typeof v==='number'?+v.toFixed(6):v)
const json='{\n'+Object.entries(receipt).map(([k,v])=>'  "'+k+'": '+compact(v)).join(',\n')+'\n}\n'

// North-up plan. Limit the drawing to the approach, keeping the full mesh for replay.
const ink='#142f44', teal='#006964', rust='#b33c1d', gold='#ffcc62', muted='#476275'
const svg=[`<svg xmlns="http://www.w3.org/2000/svg" lang="ja" width="1160" height="1000" viewBox="0 0 1160 1000">
<title>京成上野駅　改札には到達しません（位置は未確認）。東京メトロの改札・出入口、ベーカリーを含む店舗には到達しません。</title>
<defs><clipPath id="plan"><rect x="32" y="132" width="1096" height="538"/></clipPath></defs>
<rect width="1160" height="1000" fill="#faf8f1"/>
<rect width="1160" height="123" fill="${ink}"/>
<g font-family="Noto Sans CJK JP, Yu Gothic, sans-serif">`]
function label(x:number,y:number,text:string,size=16,color=ink,bold=false){
  svg.push(`<text x="${x}" y="${y}" font-size="${size}" fill="${color}" font-weight="${bold?700:400}">${text}</text>`)
}
const n=(v:number)=>+v.toFixed(2)
const xy=([x,,z]:Vec)=>[410+21*x,440+21*z]
const path=(p:number[][])=>'M'+p.map(v=>v.map(n).join(' ')).join('L')
function line(p:number[][],color:string,width=2,fill='none',dash=''){
  svg.push(`<path d="${path(p)}" fill="${fill}" stroke="${color}" stroke-width="${width}" stroke-linejoin="round" stroke-dasharray="${dash||'none'}"/>`)
}
function dot([x,y]:number[],r:number,color:string){
  svg.push(`<circle cx="${n(x)}" cy="${n(y)}" r="${r}" fill="${color}"/>`)
}
label(40,33,'GTEki   /   UENO   01     +     歩行計測',16,gold,true)
label(38,79,'京成上野駅　南西の扉から地下の分岐へ',31,'white',true)
label(41,109,'改札には到達しません（位置は未確認）。東京メトロ上野駅の改札・出入口や、ベーカリーを含む各店舗には到達しません。',16,gold,true)
label(792,43,'片道  57.20 m　｜　下り  17 段',21,'white',true)
label(792,76,'往復同じ線をたどる　・　北が上',16,'#c1e7e3')
svg.push('<g clip-path="url(#plan)">')
const visible=faces.filter(f=>f.p.some(p=>p[2]>-16)&&f.p.some(p=>p[0]<35))
for(const f of visible){
  if(f.kind!=='floor'||f.room===3&&f.p.every(p=>p[1]>6))continue
  const fill=f.room===2?'#e0edea':f.room===3?'#eee2cd':'#d0e0e6'
  line(f.p.map(xy),fill,.7,fill)
}
// Slice the walls, doors and installed objects. The stair noses are the
// lower horizontal edges of the vertical riser triangles.
for(const f of visible){
  const {kind,room,p}=f
  if(kind==='fitment'&&(room===7||f.owner===faces[2909].owner)){
    const bottom=p.filter(v=>v[1]===Math.min(...p.map(q=>q[1])))
    if(bottom.length===2)line(bottom.map(xy),room===7?muted:rust,1.6)
    continue
  }
  if(!['wall','door','fitment'].includes(kind))continue
  for(const h of room===7?[4.5,7.3]:[room===6?7.3:4.5]){
    const cut=p.flatMap((v,i)=>{
      const w=p[(i+1)%3]
      if((v[1]>h)===(w[1]>h))return []
      return [v.map((q,j)=>q+(w[j]-q)*(h-v[1])/(w[1]-v[1])) as Vec]
    })
    if(cut.length===2)line(cut.map(xy),kind==='door'?rust:ink,kind==='door'?3:2)
  }
}
for(const join of seamsAt)line(join.edge.map(xy),muted,1.8,'none','5 4')
for(const centre of pillars.values())dot(xy(centre),6.2,ink)
line(edge.map(xy),rust,5)
line(route.map(xy),'white',10)
line(route.map(xy),teal,5)
for(const [a,b] of pairs(route).slice(1)){
  const [x,y]=xy(a),[u,v]=xy(b)
  for(const f of [.36,.67]){
    const k=(f<.5?1:-1)/Math.hypot(u-x,v-y)
    const dx=(u-x)*k,dy=(v-y)*k,c=x+(u-x)*f,d=y+(v-y)*f
    line([[c-6*dx-6*dy,d-6*dy+6*dx],[c+5*dx,d+5*dy],[c-6*dx+6*dy,d-6*dy-6*dx]],teal,2,teal)
  }
}
for(const p of [entry,...hall]){
  dot(xy(p),7,teal)
  dot(xy(p),3.5,'white')
}
dot(xy(stop),8,rust)
svg.push('</g>')
label(55,165,'平面　｜　地上・地下',18,ink,true)
line([[75,244],[75,191],[67,209],[83,209],[75,191]],ink,2,ink)
label(96,209,'北',16,ink,true)
line([[126,233],[231,233]],ink,4)
for(const x of [126,231])line([[x,227],[x,239]],ink)
label(124,258,'0',14)
label(215,258,'5 m',14)
label(54,316,'往路',17,teal,true)
label(54,345,'円柱を左に３本見て進む。')
label(54,371,'３本目を過ぎたら左へ。')
label(54,397,'広い通路に出て右へ折れる。')
label(448,298,'復路',17,teal,true)
label(448,327,'東階段を背に西へ。')
label(448,353,'左折して南へ進み、')
label(448,379,'円柱を回って右へ。')
label(55,493,'南西の扉内',17,teal,true)
label(54,517,'6.313 m',15,muted)
line([[81,523],[81,592],[92,612]],teal,1.5)
label(123,674,'17 段下る',16,ink,true)
label(268,610,'階段下',16,teal,true)
label(312,480,'１',16,ink,true)
label(421,462,'２',16,ink,true)
label(776,428,'３',16,ink,true)
label(479,555,'地下ホール　約 24.4 m 直進',18,teal,true)
label(900,491,'左折',16,teal,true)
label(918,350,'北へ 10.3 m',16,teal,true)
label(810,215,'右折',16,teal,true)
label(887,200,'東へ 8.9 m',16,teal,true)
line([[1015,230],[1036,308],[1036,371]],rust,1.5)
label(961,397,'折り返し',18,rust,true)
label(961,424,'東階段の初段',16,rust)
label(961,449,'1.50 m 手前',16,rust)
label(935,626,'破線　部屋の境界',15,muted)
label(935,651,'赤線　扉・東階段',15,rust)
line([[35,689],[1125,689]],ink,1.5)
label(43,727,'南西階段の縦断面',20,ink,true)
label(43,752,'縦横同縮尺　｜　左が地上',14,muted)
const profile=(d:number,y:number)=>[70+(s(link.high)-d)*66,902-(y-link.low[1])*66]
const sectionPath=[profile(s(link.high),link.high[1])]
for(const strip of strips.slice().reverse()){
  sectionPath.push(profile(strip.hi,strip.y),profile(strip.lo,strip.y))
}
sectionPath.push(profile(strips[0].lo,link.low[1]),profile(s(link.low),link.low[1]))
// Offset the section to keep its labels outside the silhouette.
const drawn=sectionPath.map(([x,y])=>[x+202,y])
line(drawn,teal,3)
dot(drawn[0],5,teal)
dot(drawn.at(-1)!,5,teal)
label(255,770,'6.313 m',16,ink,true)
label(507,740,'高低差  2.881 m',18,teal,true)
label(507,767,'蹴上げ  16.8 ～ 18.3 cm',15,muted)
label(507,794,'踏面奥行  約 33 ～ 36 cm',15,muted)
label(646,860,'3.432 m',16,ink,true)
line([[47,886],[113,886]],ink,3)
label(60,871,'1 m',14)
label(756,742,'帰りは同じ階段を上る',18,ink,true)
label(756,777,'円柱３本を右に見て西へ進む。')
label(756,805,'最後の柱からやや左へ約 5.8 m。')
label(756,833,'17 段上り、扉の手前で止まる。')
label(756,888,'改札・屋外・東階段の上りは対象外。',15,rust,true)
line([[35,929],[1125,929]],ink,1)
label(41,956,'出典　国土交通省 Project PLATEAU 台東区 2025（CC BY 4.0）　GTEki が抽出・座標変換・計測・作図',15,muted)
label(41,982,'非公式のモデル検証図。現地の通行可否・工事・扉の開閉は未確認。現地の表示と係員の案内を優先してください。',15,muted)
svg.push('</g></svg>')
for(const [name,data] of [['receipt.json',json],['preview.svg',svg.join('\n')+'\n']]){
  const url=new URL(name,import.meta.url)
  if(check)assert(readFileSync(url,'utf8')===data,'stale '+name)
  else writeFileSync(url,data)
}
console.log(check?'checked':'generated',outbound,inbound)
