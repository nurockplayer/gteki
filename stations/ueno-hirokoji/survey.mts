// SPDX-FileCopyrightText: GTEki contributors
// SPDX-License-Identifier: Apache-2.0
import { readStation } from '../../tools/gis/src/station-reader.ts'
import { stationMesh } from '../../tools/gis/src/station-mesh.ts'
import { stationGround } from '../../tools/gis/src/station-ground.ts'
import { stationStairs } from '../../tools/gis/src/station-stairs.ts'
import { startCrossing, advanceCrossing, nearbyLink, type Crossing } from '../../tools/gis/src/station-crossing.ts'
import { stationLinks } from '../../tools/gis/src/station-links.ts'
import type { Face, Point } from '../../tools/gis/src/station-types.ts'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { writeFileSync, readFileSync, mkdtempSync, rmSync } from 'node:fs'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'

const origin={lat:35.7079,lon:139.7731,hM:0}
const rooms=[
  'room_9dd5452b-0f31-409d-8a73-54054b1284f7',
  'room_01ef4eb5-43a7-4619-95a6-8797748b9625',
  'room_8e277df9-f163-4c7a-a742-62a11194f18d',
  'room_e8b9e7dd-b8d5-4ec1-947e-9c71fa9cc45f',
]
const original='bd9811fbb6fefea1b33c7e35ff9e998498d2c50f12b34113252b474ba1b736d6'
const selected='cec3e53b26c78bff2741faf3c276ec5080c54c3239af8475e5573b65e2e12b62'
const sha=(bytes:Buffer)=>createHash('sha256').update(bytes).digest('hex')

function subset(raw:Buffer) {
  if(raw.length===25169855){
    assert.equal(sha(raw),original)
    const member='<core:cityObjectMember>'
    const start=raw.indexOf('<uro:UndergroundBuilding gml:id="ubld_31081da0-9655-4cea-b224-1f49316ebc97"')
    const bound='</gml:boundedBy>'
    assert(start>0)
    const result=[raw.subarray(0,raw.indexOf(bound)+bound.length),
      raw.subarray(raw.lastIndexOf(member,start),raw.indexOf('>',start)+1)]
    const end='</bldg:interiorRoom>'
    const body=raw.subarray(start,raw.indexOf('</uro:UndergroundBuilding>',start))
    const offsets:number[]=[]
    for(let pos=body.indexOf('<bldg:interiorRoom>');pos>=0;pos=body.indexOf('<bldg:interiorRoom>',pos+1))
      offsets.push(pos)
    assert.equal(offsets.length,12)
    for(const i of [0,6,8,9]){
      const pos=offsets[i]
      result.push(body.subarray(pos,body.indexOf(end,pos)+end.length))
    }
    raw=Buffer.concat([...result,Buffer.from('</uro:UndergroundBuilding></core:cityObjectMember>\n</core:CityModel>')])
  }
  assert.equal(raw.length,2412786)
  assert.equal(sha(raw),selected)
  return raw
}

const args=process.argv.slice(2)
const check=args[0]==='--check'
if(check)args.shift()
assert.equal(args.length,1,'[--check] ubld.gml')
const faces:(Face & {room:number})[]=[]
const tmp=mkdtempSync(join(tmpdir(),'g15-'))
try {
  const path=join(tmp,'west.gml')
  writeFileSync(path,subset(readFileSync(args[0])))
  await readStation(path,origin,f=>{
    let owner:Face["feature"]|null=f.feature
    while(owner&&owner.type!=='Room')owner=owner.parent
    const room=rooms.indexOf(owner?.id??'')
    assert(room>=0)
    faces.push({...f,room})
  })
} finally {
  rmSync(tmp,{recursive:true})
}
const floors=rooms.map((_,r)=>new Set(faces.filter(f=>f.room===r&&f.kind==='floor').map(f=>f.feature?.id)).size)
assert.deepEqual(floors,[31,9,18,34])

const mesh=stationMesh()
for(const f of faces)mesh.add(f)
const {parts,stats}=await mesh.finish()
assert.equal(stats.rejected,0)
assert.equal(stats.triangles,faces.length)
const ground=stationGround(parts)
const automatic=stationStairs(parts)
const firstPass=stationLinks(parts,ground,automatic)
const gltf=([x,y,h]:number[]):Point=>[x,h,-y]
const enu=([x,h,z]:number[]):Point=>[x,-z,h]
const distance=(a:number[],b:number[])=>Math.hypot(...a.map((x,i)=>x-b[i]))
const plan=(a:number[],b:number[])=>Math.hypot(a[0]-b[0],a[1]-b[1])
const mix=(a:number[],b:number[],t=.5)=>a.map((x,i)=>x+(b[i]-x)*t)

// Upper horizontal edges of the risers, grouped by installation, low to high.
// The adjacent nosings bound each tread. The last is the upper landing lip.
function measure(prefix:string,count:number){
  const ff=faces.filter(f=>f.kind==='fitment'&&f.feature?.id?.startsWith('inst_'+prefix))
  const ids=new Set(ff.map(f=>f.feature!.id))
  assert.equal(ids.size,1)
  const noses=ff.flatMap(f=>{
    const r=f.rings[0].slice(0,-1)
    const h=Math.max(...r.map(p=>p[2]))
    const edge=r.filter(p=>p[2]===h)
    return edge.length===2 && r.some(p=>h-p[2]>.08)?[edge]:[]
  }).sort((a,b)=>a[0][2]-b[0][2])
  assert.equal(noses.length,count)
  const mid=noses.map(([a,b])=>mix(a,b))
  // Reference a regular interior nose, since the lowest step fans out at the bend.
  const [a,b]=noses[3]
  const side=[(b[0]-a[0])/plan(a,b),(b[1]-a[1])/plan(a,b)]
  const lateral=(p:number[])=>(p[0]-mid[3][0])*side[0]+(p[1]-mid[3][1])*side[1]
  assert(noses.every(([a,b])=>lateral(a)*lateral(b)<0))
  const width=2*Math.min(...noses.flat().map(p=>Math.abs(lateral(p))))
  const axis=mid.map(p=>[p[0]-side[0]*lateral(p),p[1]-side[1]*lateral(p),p[2]])
  const treads=axis.slice(1).map((p,i)=>{
    const q=axis[i],d=plan(p,q)
    assert(d>.2&&d<.5&&p[2]-q[2]>.08&&p[2]-q[2]<.23)
    return gltf([...mix(q,p).slice(0,2),q[2]])
  })
  const run=plan(axis[0],axis.at(-1)!)/(count-1)
  const rise=(mid.at(-1)![2]-mid[0][2])/(count-1)
  return {id:ff[0].feature!.id,noses,axis,flight:{treads,width,run,rise}}
}
const stairs=[measure('345dc',9),measure('5c021',10),measure('f6c22',10),
  measure('c8e0f',14),measure('4732e',18),measure('7935b',13)]
// Retain automatic flights including their terminal horizontal face. Only
// c8e0f is truncated by detection (two irregular bottom treads missing).
const detected=stairs.map(({axis},i)=>{
  const found=automatic.find(f=>plan(enu(f.treads.at(-1)!),axis.at(-1)!)<.25)
  assert(found)
  assert.equal(found.treads.length,axis.length-(i===3?2:0))
  return found
})
const flights=detected.map((f,i)=>i===3?stairs[i].flight:f)
const verified=stationLinks(parts,ground,flights)
assert.deepEqual(verified.links.map(l=>l.flight),[1,2,3,4,5])
const [one,two,three,four,five]=verified.links
const route=[
  [], one, [[-19.5,-14.6],[-20.35,-14.25]], two,
  [[-19.4,-6.2],[-19.55,-5.05],[-22.38,-2.35]], three,
  [[-23.55,5.1],[-23.15,8.3],[-24.1,9.4],[-29,9.5]], four,
  [], five,
  [[-50.6,11.55],[-51.55,13.5],[-51.1,20.65],[-47.6,21.8],[-25,19.65],[-22,20],[-19.84,23.69]]
]
function slice(f:Face,z:number) {
  const cuts:number[][]=[]
  for (const ring of f.rings)for (let i=1;i<ring.length;i++) {
    const a=ring[i-1],b=ring[i]
    if ((a[2]>z)!==(b[2]>z)) cuts.push(a.map((x,j)=>x+(b[j]-x)*(z-a[2])/(b[2]-a[2])))
  }
  if (cuts.length<2) return []
  assert.equal(cuts.length,2) // every source face here is a triangle
  return [cuts]
}

const floor=faces.filter(f=>f.kind==='floor')
const seams=[0,1,2].map(room=>{
  const left=floor.filter(f=>f.room===room).flatMap(f=>f.rings[0])
  const right=floor.filter(f=>f.room===room+1).flatMap(f=>f.rings[0])
  const common=left.filter(p=>right.some(q=>distance(p,q)<1e-7))
  const [a,b]=[...new Map(common.map(p=>[p.join(),p])).values()]
  assert(a&&b&&plan(a,b)>.01)
  return {edge:[a,b],span:plan(a,b)}
})
function intersection(a:number[],b:number[],[c,d]:number[][]){
  const cross=(p:number[],q:number[],r:number[])=>(q[0]-p[0])*(r[1]-p[1])-(q[1]-p[1])*(r[0]-p[0])
  const u=cross(c,d,a),v=cross(c,d,b)
  if(u===v||u*v>0||cross(a,b,c)*cross(a,b,d)>0)return
  return u/(u-v)
}
// Preserve changes in grade at Float32 triangle edges. Only ground.move
// supplies the actual height and decides whether a step can be made.
const edges=floor.flatMap(f=>f.rings[0].slice(1).map((p,i)=>[p.map(Math.fround),f.rings[0][i].map(Math.fround)]))
const start=[-20.422,-20.102,2.881]
let foot=ground.stand(gltf(start))!
assert(foot)
const line=[enu(foot)]
const legs:{from:number,to:number,flight?:number}[]=[]
const counts=[{moves:0,advances:0},{moves:0,advances:0}]
function walk(target:number[],back=false){
  const a=enu(foot),n=Math.ceil(plan(a,target)/.02)
  for(let j=1;j<=n;j++){
    const [x,y]=mix(a,target,j/n)
    const next=ground.move(foot,x-foot[0],-y-foot[2])
    assert(next)
    counts[+back].moves++
    foot=next
  }
  if(target.length===3)assert(distance(enu(foot),target)<1e-5)
}
function cross(flight:number,up:boolean){
  const choice=nearbyLink(ground,verified.links,foot)
  assert(choice&&choice.up===up&&choice.link.flight===flight)
  let state:Crossing|null=startCrossing(flights,choice.link,up)
  const path=state.path.map(enu)
  assert(distance(path[0],enu(foot))<1e-6)
  while(state){
    const step:ReturnType<typeof advanceCrossing>=advanceCrossing(ground,foot,state,.02)
    assert(!step.blocked&&distance(foot,step.foot)<=.020001)
    assert(++counts[+up].advances<2000)
    state=step.crossing
    foot=step.foot
  }
  assert(distance(enu(foot),path.at(-1)!)<1e-6)
  return path
}
for(const [i,part] of route.entries()){
  const from=line.length-1
  if(Array.isArray(part)){
    const next=route[i+1]
    const goals=[...part]
    if(next&&!Array.isArray(next))goals.push(enu(next.high))
    for(const b of goals){
      const a=enu(foot)
      const cuts=edges.map(e=>intersection(a,b,e)).filter((t):t is number=>t!==undefined&&t>0&&t<1)
      for(const t of [...new Set(cuts)].sort((x,y)=>x-y)){
        const p=mix(a.slice(0,2),b,t)
        if(plan(enu(foot),p)<1e-6||plan(p,b)<1e-6)continue
        walk(p)
        line.push(enu(foot))
      }
      walk(b)
      line.push(enu(foot))
    }
    legs.push({from,to:line.length-1})
  }else{
    line.push(...cross(part.flight,false).slice(1))
    legs.push({from,to:line.length-1,flight:part.flight})
  }
}
function refused(dx:number,dn:number){
  assert.equal(ground.move(foot,dx,-dn),null)
  return [foot[0]+dx,-foot[2]+dn,foot[1]]
}
const beyondEnd=refused(.0164,.0114)
// Turn on the same foot. Never call stand to resume.
for(const {from,to,flight} of legs.toReversed()){
  if(flight){
    const back=cross(flight,true)
    assert.equal(back.length,to-from+1)
    back.forEach((p,i)=>assert(distance(p,line[to-i])<1e-6))
  }else for(let i=to-1;i>=from;i--)walk(line[i],true)
}
assert(distance(enu(foot),line[0])<1e-6)
const beyondStart=refused(-.00344,-.0197)
const top=enu(flights[0].treads.at(-1)!)
assert.equal(ground.stand(gltf(top)),null)

const chain=[{plan:0,space:0}]
for(const [i,b] of line.slice(1).entries()){
  chain.push({plan:chain[i].plan+plan(line[i],b),space:chain[i].space+distance(line[i],b)})
}
const joins=seams.map(({edge,span})=>{
  for(let i=1;i<line.length;i++){
    const t=intersection(line[i-1],line[i],edge)
    if(t===undefined)continue
    const at=mix(line[i-1],line[i],t)
    if(Math.abs(at[2]-edge[0][2])<1e-5)
      return {edge,span,at,metres:chain[i-1].plan+plan(line[i-1],at)}
  }
  throw Error('missing seam')
})

// Additional descriptive samples only. Native sweeps and link cells above
// are the continuous body checks, including doors and all installations.
const ceilings=faces.filter(f=>f.kind==='ceiling').map(f=>{
  const [a,b,c]=f.rings[0],u=b.map((v,i)=>v-a[i]),v=c.map((x,i)=>x-a[i])
  const det=u[0]*v[1]-u[1]*v[0]
  return ([x,y,h]:number[])=>{
    const s=((x-a[0])*v[1]-(y-a[1])*v[0])/det
    const t=((y-a[1])*u[0]-(x-a[0])*u[1])/det
    const d=a[2]+s*u[2]+t*v[2]-h
    return s>=0&&t>=0&&s+t<=1&&d>0?d:Infinity
  }
})
const sides=faces.filter(f=>['wall','door','window','fitment'].includes(f.kind)
  &&!stairs.some(s=>s.id===f.feature?.id)).map(f=>{
    const [a,b,c]=f.rings[0]
    return {f,lo:Math.min(a[2],b[2],c[2]),hi:Math.max(a[2],b[2],c[2]),
      x:Math.min(a[0],b[0],c[0]),X:Math.max(a[0],b[0],c[0]),
      y:Math.min(a[1],b[1],c[1]),Y:Math.max(a[1],b[1],c[1])}
  })
function radius(p:number[]){
  let best=Infinity
  for(const {f,lo,hi,x,X,y,Y} of sides){
    if(p[0]+best<x||p[0]-best>X||p[1]+best<y||p[1]-best>Y)continue
    for(const h of [.15,.9,1.74]){
      const z=p[2]+h
      if(z<lo||z>hi)continue
      for(const [a,b] of slice(f,z)){
        const dx=b[0]-a[0],dy=b[1]-a[1]
        const t=((p[0]-a[0])*dx+(p[1]-a[1])*dy)/(dx*dx+dy*dy||1)
        best=Math.min(best,plan(p,mix(a,b,Math.max(0,Math.min(1,t)))))
      }
    }
  }
  return best
}
const segments=legs.map(({from,to,flight})=>{
  let head=Infinity,side=Infinity,missing=0
  for(let i=from;i<to;i++){
    const a=line[i],b=line[i+1],n=Math.ceil(distance(a,b)/.02)
    for(let j=0;j<=n;j++){
      const p=mix(a,b,j/n),h=Math.min(...ceilings.map(ray=>ray(p)))
      if(!isFinite(h))missing++
      head=Math.min(head,h)
      side=Math.min(side,radius(p))
    }
  }
  return {from,to,flight,metres:chain[to].plan,plan:chain[to].plan-chain[from].plan,
    space:chain[to].space-chain[from].space,dz:line[to][2]-line[from][2],head:Number.isFinite(head)?head:null,missing,side}
})
const total=chain.at(-1)!
assert(segments.every(s=>s.side>.22&&(s.head===null||s.head>1.75)))
const skip=automatic.find(f=>f.treads.length===24)!
assert(skip.width<1.1&&flights.slice(4).every(f=>f.width>4))
const boundary=floor.filter(f=>f.room===3).flatMap(f=>f.rings[0].slice(1).map((p,i)=>[p,f.rings[0][i]]))
  .find(([a,b])=>a[0]>-21&&b[0]>-21&&Math.min(a[1],b[1])>22&&plan(a,b)>4)!
function gap(p:number[],[a,b]:number[][]){
  const dx=b[0]-a[0],dy=b[1]-a[1]
  return Math.abs(dx*(p[1]-a[1])-dy*(p[0]-a[0]))/plan(a,b)
}
const endGap=gap(line.at(-1)!,boundary)
assert(endGap>.22&&gap(beyondEnd,boundary)<.22)
assert(verified.rejected[0].reason==='no standable floor at the upper end')
const report={
  source:'MLIT Project PLATEAU 13106 Taito 2025 / 13106-ubld-14, modified by GTEki',
  original,selected,origin,order:[9,6,0,8],rooms,floors,stats,
  limits:{radius:.22,body:1.75,grade:.25,step:.02},
  automatic:{count:automatic.length,accepted:firstPass.links.map(l=>l.flight),rejected:firstPass.rejected,
    excluded:{flight:automatic.indexOf(skip),reason:'possible escalator',width:skip.width,treads:skip.treads.length}},
  stairs:stairs.map(({id,noses},i)=>{
    const {treads,width,run,rise}=flights[i]
    return {id,automaticIndex:automatic.indexOf(detected[i]),detected:detected[i].treads.length,
      noses:noses.length,treads:treads.length,width,run,rise,
      method:i===3?'paired nosings':'stationStairs',rejection:verified.rejected.find(r=>r.flight===i)?.reason}
  }),
  limitsENU:{boundary,endGap,endReason:'next step would extend the footprint beyond the four-room subset',top,topStand:false,dropToStart:top[2]-line[0][2],planToStart:plan(top,line[0]),
    refusedAboveStart:beyondStart,refusedBeyondFloor:beyondEnd},
  joins,segments,total,roundTrip:{plan:2*total.plan,space:2*total.space},
  down:counts[0],back:counts[1],returned:enu(foot),ENU:line,
}

// Plan cuts. Each band uses a horizontal plane within the staircase
// enclosure. Clip both ends at the band limits to avoid superposed floors.
function cut(f:Face){
  const bands=[
    [[-30,-20.33,4.65],[-20.33,-16,3.15],[-16,-10,1.55],[-10,-1.1,.6],[-1.1,1,-.2],[1,6,-1.35]],
    [[0,20,-1.55]],
    [[-52,-43,-6.35],[-43,-39,-4.6],[-39,-36,-3.1],[-36,-25,-1.55]],
    [[0,30,-6.5]]
  ][f.room]
  const j=f.room===2?0:1
  return bands.flatMap(([lo,hi,z])=>slice(f,z).flatMap(([a,b])=>{
    if(a[j]>b[j])[a,b]=[b,a]
    if(b[j]<lo||a[j]>=hi)return []
    const at=(v:number)=>mix(a,b,(v-a[j])/(b[j]-a[j]))
    return [[a[j]<lo?at(lo):a,b[j]>hi?at(hi):b]]
  }))
}
const ink='#172f44',muted='#476376',teal='#00766c',rust='#bc4024',paper='#f2f5f4'
const svg=[`<svg xmlns="http://www.w3.org/2000/svg" width="1500" height="1250" viewBox="0 0 1500 1250" lang="ja">
<title>上野広小路 01 ｜ 都営上野御徒町 A4 側の往復計測</title>
<desc>起点 A は街路より下の踊り場。階段を五区間下り、四室の抽出範囲の境界手前 E で同じ線を戻る。</desc>
<rect width="1500" height="1250" fill="${paper}"/>
<g font-family="Noto Sans CJK JP, Hiragino Sans, sans-serif" stroke-linejoin="round" stroke-linecap="round">`]
const fmt=(v:number)=>+v.toFixed(2)
function label(x:number,y:number,s:string,size=17,color=ink,bold=false,anchor='start'){
  svg.push(`<text x="${fmt(x)}" y="${fmt(y)}" text-anchor="${anchor}" font-size="${size}" font-weight="${bold?700:400}" fill="${color}">${s}</text>`)
}
function path(ps:number[][],color:string,w:number,fill='none',dash=''){
  svg.push(`<path d="M${ps.map(([x,y])=>fmt(x)+','+fmt(y)).join(' ')}" stroke="${color}" stroke-width="${w}" fill="${fill}"${dash?' stroke-dasharray="'+dash+'"':''}/>`)
}
function badge([x,y]:number[],s:string){
  svg.push(`<circle cx="${fmt(x)}" cy="${fmt(y)}" r="13" fill="${s==='E'?rust:ink}" stroke="white" stroke-width="2"/>`)
  label(x,y+6,s,16,'white',true,'middle')
}
function arrow(a:number[],b:number[]){
  const [x,y]=mix(a,b),dx=(b[0]-a[0])/plan(a,b),dy=(b[1]-a[1])/plan(a,b)
  path([[x-6*dx-6*dy,y-6*dy+6*dx],[x+7*dx,y+7*dy],[x-6*dx+6*dy,y-6*dy-6*dx]],teal,2,teal)
}
for(const [x,y,w,h] of [[35,128,405,690],[460,128,1005,321],[460,465,1005,353],[35,835,1430,350]])
  svg.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="15" fill="white"/>`)
label(42,55,'上野広小路  01    /    都営 上野御徒町  E09・A4 側',34,ink,true)
label(44,94,'A から緑の線をたどり、E で同じ線を戻る。東京メトロ G15 の改札・売場・街路への経路は未確認。',19)
label(1440,54,'片道  '+total.space.toFixed(2)+' m',30,teal,true,'end')
label(1440,92,'三次元長   /   往復  '+(2*total.space).toFixed(2)+' m',18,muted,false,'end')
const marks=[line[0],...joins.map(j=>j.at),line.at(-1)!]
const stations=[0,...joins.map(j=>j.metres),total.plan]
const panels=[
  {rooms:[0],x:660,y:264,k:20,lo:0,hi:1},
  {rooms:[1,2],x:1690,y:508,k:22,lo:1,hi:3},
  {rooms:[3],x:1710,y:1005,k:21,lo:3,hi:4}
]
for(const {rooms:which,x,y,k,lo,hi} of panels){
  const map=([e,n]:number[])=>[x+k*e,y-k*n]
  const local=faces.filter(f=>which.includes(f.room))
  for(const f of local.filter(f=>f.kind==='floor'))path(f.rings[0].map(map),'#e0edec',1,'#e0edec')
  for(const f of local.filter(f=>f.kind!=='floor'&&f.kind!=='ceiling'&&!stairs.some(s=>s.id===f.feature?.id))){
    for(const edge of cut(f))path(edge.map(map),f.kind==='wall'?ink:muted,f.kind==='wall'?2.6:1.4)
  }
  for(const [i,stair] of stairs.entries())if(which.includes(i<4?0:2)){
    for(const edge of stair.noses)path(edge.map(map),i?muted:rust,1.4)
  }
  const points=[marks[lo],...line.filter((_,i)=>chain[i].plan>stations[lo]&&chain[i].plan<stations[hi]),marks[hi]].map(map)
  path(points,'white',7)
  path(points,teal,4)
  for(const {from,to,flight} of legs){
    if(flight&&chain[from].plan>=stations[lo]&&chain[to].plan<=stations[hi])
      arrow(map(line[from]),map(line[to]))
  }
  if(lo===0){
    const [a,b]=stairs[0].noses[0].map(map)
    path([mix(a,b,-.35),mix(a,b,1.35)],rust,4)
    arrow(map([-19.55,-5.05]),map([-22.38,-2.35]))
  }
  if(lo===1)arrow(map([-24.1,9.4]),map([-29,9.5]))
  if(lo===3){
    path(boundary.map(map),rust,5,'none','6 5')
    arrow(map([-51.55,13.5]),map([-51.1,20.65]))
    arrow(map([-47.6,21.8]),map([-25,19.65]))
  }
  for(let i=lo;i<=hi;i++)badge(map(marks[i]),'ABCDE'[i])
  const [sx,sy]=lo===0?[64,779]:lo===1?[500,410]:[1280,778]
  path([[sx,sy-6],[sx,sy],[sx+5*k,sy],[sx+5*k,sy-6]],ink,2)
  label(sx,sy-13,'5 m',15)
}
label(59,158,'01   A4 側の階段',22,ink,true)
label(60,203,'↑ 北',17,muted,true)
label(235,207,'通路へ',16,teal,true)
label(59,298,'階段  3',18,teal,true)
label(59,325,'14 段差',16,muted)
label(305,405,'−0.321 m',16)
label(60,502,'階段  2',18,teal,true)
label(60,559,'踊り場',17)
label(60,584,'+1.274 m',16,muted)
label(319,601,'階段  1',17,teal,true)
label(60,661,'起点  +2.881 m',19,ink,true)
label(60,694,'上の階段は未通過',16,rust)
label(60,720,'上端に立てる床なし',16,rust)
label(263,751,'+4.305 m',17,rust,true)
label(486,156,'02   中間通路と幅広の階段',22,ink,true)
label(1440,165,'北 ↑',16,muted,true,'end')
label(492,213,'−7.577 m',16)
label(712,420,'階段  5',18,teal,true)
label(869,420,'階段  4',18,teal,true)
label(1050,420,'−2.542 m',16)
label(1211,422,'−2.490 m',16)
label(1260,222,'階段北側の細い併設部',16,muted)
label(1260,250,'幅 1.01 m・対象外',16,muted)
label(486,505,'03',22,ink,true)
label(1342,510,'折返し',19,rust,true)
label(1342,538,'四室の範囲端',16,rust)
label(1342,567,'−7.444 m',16)
label(927,744,'下部ホール',22,ink,true)
label(927,775,'柱を避けて東へ進む',17,muted)
label(790,799,'−7.577 m',16)
label(1340,312,'濃線  壁の断面',15,ink)
label(1340,338,'横線  段鼻',15,muted)
label(1340,364,'緑線  往復',15,teal)
label(1340,390,'赤線  未通過',15,rust)
label(1419,700,'北 ↑',16,muted,true,'end')

label(60,876,'展開断面',23,ink,true)
label(228,875,'横軸は水平累計距離  /  縦軸は標高（m）',17,muted)
label(1435,875,'最大下降  '+(line[0][2]-Math.min(...line.map(p=>p[2]))).toFixed(3)+' m    ・    階段  5 区間',18,teal,true,'end')
const X=(m:number)=>172+12.15*m,Y=(h:number)=>986-18*h
for(const h of [2.881,-.321,-2.49,-5.463,-7.577]){
  path([[139,Y(h)],[1425,Y(h)]],'#d7e1e4',1)
  label(126,Y(h)+5,h.toFixed(3),15,muted,false,'end')
}
for(const {from,to,flight} of legs){
  const a=line[from],b=line[to]
  const section=[[X(chain[from].plan),Y(a[2])]]
  if(flight){
    const noses=stairs[flight].noses.toReversed()
    for(const [i,edge] of noses.entries()){
      const t=intersection(a,b,edge)
      assert(t!==undefined)
      const x=X(chain[from].plan+t*plan(a,b))
      section.push([x,Y(edge[0][2])],[x,Y(noses[i+1]?.[0][2]??b[2])])
    }
    label(X((chain[from].plan+chain[to].plan)/2)+17,Y(a[2])-11,String(flight),16,teal,true)
  }else for(let i=from+1;i<to;i++)section.push([X(chain[i].plan),Y(line[i][2])])
  section.push([X(chain[to].plan),Y(b[2])])
  path(section,teal,2.8)
}
for(const [i,p] of marks.entries()){
  const x=X(stations[i]),y=Y(p[2])
  path([[x,y],[x,1141]],muted,1,'none','3 5')
  badge([x,y],'ABCDE'[i])
  label(x,1166,stations[i].toFixed(2),16,ink,true,'middle')
}
label(58,1166,'水平 m',16,muted)
label(1015,1065,'下部ホール   +0.133 m',17,muted)
label(44,1219,'出典：国土交通省 Project PLATEAU 台東区 2025 を GTEki が加工',16,muted)
label(1456,1219,'非公式の計測図   /   色は凡例用。壁・床・手すりの実際の色は不明。',16,muted,false,'end')
svg.push('</g></svg>')

function output(name:string,data:string){
  const path=join(import.meta.dirname,name)
  if(check)assert(readFileSync(path).equals(Buffer.from(data)),name+' differs')
  else writeFileSync(path,data)
}
const json=JSON.stringify(report,(_,v)=>typeof v==='number'?+v.toFixed(7):v,2)
output('receipt.json',json.replace(/\[\s+(-?[\d.]+),\s+(-?[\d.]+),\s+(-?[\d.]+)\s+\]/g,'[$1, $2, $3]')+'\n')
output('preview.svg',svg.join('\n')+'\n')
console.log(check?'verified':'generated',total)
