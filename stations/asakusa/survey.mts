// SPDX-FileCopyrightText: GTEki contributors
// SPDX-License-Identifier: Apache-2.0
import { readStation } from '../../tools/gis/src/station-reader.ts'
import { stationMesh } from '../../tools/gis/src/station-mesh.ts'
import { stationGround } from '../../tools/gis/src/station-ground.ts'
import { stationStairs } from '../../tools/gis/src/station-stairs.ts'
import { startCrossing, advanceCrossing, nearbyLink, type Crossing } from '../../tools/gis/src/station-crossing.ts'
import { stationLinks } from '../../tools/gis/src/station-links.ts'
import type { Face, Point } from '../../tools/gis/src/station-types.ts'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { writeFileSync, readFileSync, mkdtempSync, rmSync } from 'node:fs'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'

const rooms=['room_393a3062-5e3f-44ae-81f7-84e7caa3cb75','room_231cb276-da9d-4e31-8ee3-3f5ee7a4e125','room_45f743f4-53ea-41f1-abc0-410541d7dfd9']
const origin={lat:35.7114, lon:139.798,hM:0}
const faces:(Face & {room:number})[]=[]
const mesh=stationMesh()
const sources=[
  ['13106-bldg-28543',142672806,
    '57e8a933ccf054d5e1eece56ebe23ff38392522d8f7037c467cd81d792f6f644',
    '984b3088d5c3474f55da8ebc613c284080fa1da23d1c5b376d612a51aaa6688d'],
  ['13106-ubld-6',11292588,
    'f938dcc3c270677989b329e2bcd4863d37d0d0298d1389602e486766ebf63e72',
    '84e0abaebbd7e9388cdfe7628203b1bca69e858344460def3a1e795fa99cbac0']
] as const
const sha=(bytes:Buffer)=>createHash('sha256').update(bytes).digest('hex')

function subset(path:string,index:number) {
  const [id,size,full,selected]=sources[index]
  const raw=readFileSync(path)
  const marker='>'+id+'<'
  const pos=raw.indexOf(marker)
  assert(pos>=0 && pos===raw.lastIndexOf(marker),id)
  const close='</core:cityObjectMember>'
  const first=raw.lastIndexOf('<core:cityObjectMember',pos)
  const last=raw.indexOf(close,pos)
  assert(first>=0 && last>pos)
  if (sha(raw)===selected) return path
  assert.equal(raw.length,size)
  assert.equal(sha(raw),full)
  const bound='</gml:boundedBy>'
  const end=raw.indexOf(bound)
  assert(end>0 && end<first)
  const bytes=Buffer.concat([raw.subarray(0,end+bound.length),raw.subarray(first,last+close.length),
    Buffer.from('\n</core:CityModel>')])
  assert.equal(sha(bytes),selected)
  const out=join(tmp,id+'.gml')
  writeFileSync(out,bytes)
  return out
}

const args=process.argv.slice(2)
const preview=args[0]==='--preview'
if (preview) args.shift()
const output=preview ? args.shift() : null
if (preview) assert(output && /\.html$/i.test(output),'--preview requires a new .html path')
const check=!preview && args[0]==='--check'
if (check)args.shift()
assert.equal(args.length,2,'[--check | --preview new.html] bldg.gml ubld.gml')
const tmp=mkdtempSync(join(tmpdir(),'asakusa-'))
try {
  for (const [index,input] of args.entries()) {
    await readStation(subset(input,index),origin,f=>{
      let owner:Face["feature"]|null=f.feature
      while (owner && owner.type!=='Room') owner=owner.parent
      const room=rooms.indexOf(owner?.id??'')
      if (room<0)return
      assert.equal(index,Number(room!==0))
      faces.push({...f,room})
      mesh.add(f)
    })
  }
} finally {
  rmSync(tmp,{recursive:true})
}
const floors=rooms.map((_,r)=>new Set(faces.filter(f=>f.room===r&&f.kind==='floor').map(f=>f.feature?.id)).size)
assert.deepEqual(floors,[6,7,41])

const {parts,stats}=await mesh.finish()
assert.equal(stats.rejected,0)
const ground=stationGround(parts), flights=stationStairs(parts)
const links=stationLinks(parts,ground,flights)

function slice(f:Face,z:number) {
  const cuts:number[][]=[]
  for (const ring of f.rings)for (let i=1;i<ring.length;i++) {
    const a=ring[i-1],b=ring[i]
    if ((a[2]>z)!==(b[2]>z)) cuts.push(a.map((x,j)=>x+(b[j]-x)*(z-a[2])/(b[2]-a[2])))
  }
  if (cuts.length<2) return []
  const spread=[0,1].map(j=>Math.max(...cuts.map(p=>p[j]))-Math.min(...cuts.map(p=>p[j])))
  cuts.sort((a,b)=>a[+(spread[1]>spread[0])]-b[+(spread[1]>spread[0])])
  return cuts.filter((_,i)=>i%2===0).map((p,i)=>[p,cuts[i*2+1]])
}

// Omit just the two stair installations and their ramp proxies for overhead rays.
// Keep every source face in the native mesh.
const envelope=stationMesh()
for (const f of faces)if (f.room!==1 || !['fitment','floor'].includes(f.kind))envelope.add(f)
const triangles=(await envelope.finish()).parts.flatMap(({kind,indices,positions})=>{
  const result=[]
  for (let i=0;i<indices.length;i+=3) {
    const [a,b,c]=[0,1,2].map(j=>{
      const k=indices[i+j]*3
      return [positions[k],-positions[k+2],positions[k+1]]
    })
    const det=(b[0]-a[0])*(c[1]-a[1])-(c[0]-a[0])*(b[1]-a[1])
    if (Math.abs(det)<1e-9) continue
    result.push({kind,a,b,c,at(x:number,y:number) {
      const u=((x-a[0])*(c[1]-a[1])-(y-a[1])*(c[0]-a[0]))/det
      const v=((y-a[1])*(b[0]-a[0])-(x-a[0])*(b[1]-a[1]))/det
      return [1-u-v,u,v]
    }})
  }
  return result
})

const hall=[[-5.45,2.5],[-3,2.6],[-.45,4.55],[0.65,9.1],[2.9,12.1],[5,11.7],[9,7.75]]
const passage=[[2,-2],[-.6,-3.95],[-1.85,-6.55],[-1.93,-10.48]]

function mix(a:number[],b:number[],t:number) {return a.map((x,j)=>x+(b[j]-x)*t)}

function distance(a:number[],b:number[]) {return Math.hypot(...a.map((x,j)=>x-b[j]))}

const xy=(p:number[])=>p.slice(0,2)
const mid=(a:number[],b:number[])=>mix(a,b,.5)
const flat=(f:Face)=>f.rings[0].every(p=>p[2]===f.rings[0][0][2])
const treads=faces.filter(f=>f.room===1&&f.kind==='fitment'&&flat(f))
  .sort((a,b)=>b.rings[0][0][2]-a.rings[0][0][2])
assert.equal(treads.length,23)

function edges(face:Face) {
  const ring=face.rings[0]
  return ring.slice(1).map((b,i)=>({center:mid(ring[i],b),width:distance(ring[i],b)}))
    .filter(e=>e.width>3.5).sort((a,b)=>b.center[1]-a.center[1])
}
const landing=faces.find(f=>f.room===1&&f.kind==='floor'&&flat(f))!
const [upper,lower]=edges(landing)
const top=edges(treads[0])[0].center
const lastNose=edges(treads.at(-1)!)[1].center
const matchesNose=(e:{center:number[]})=>distance(xy(e.center),xy(lastNose))<.001
const bottomFloor=faces.find(f=>f.room===2&&f.kind==='floor'&&edges(f).some(matchesNose))!
const bottom=edges(bottomFloor).find(matchesNose)!.center
const rim=faces.find(f=>f.room===0&&f.kind==='floor'&&f.rings[0].length>100)!
const lip=edges(rim).find(e=>distance(e.center,top)<.01)!.center
const door=faces.find(f=>f.feature?.id==='dor_9b91abf1-8348-434a-9c0f-b5c3d8760c50')!

const gltf=([x,y,z]:number[]):Point=>[x,z,-y]
const enu=([x,h,z]:number[]):Point=>[x,-z,h]
const stepGroups=[...Map.groupBy(treads,f=>f.feature!.id!).values()]
assert.deepEqual(stepGroups.map(g=>g.length),[11,12])
assert.equal(stepGroups[0][0].rings[0][0][2],lip[2])
assert.equal(stepGroups[1][0].rings[0][0][2],lower.center[2])

function center(f:Face) {
  const [a,b]=edges(f)
  return mid(a.center,b.center)
}
const base=stepGroups[0].at(-1)!
const ref=center(base)
const [a,b]=base.rings[0]
assert(distance(a,b)>4)
const side=xy(b).map((v,i)=>(v-a[i])/distance(a,b))

function flight(group:Face[]) {
  let width=Infinity
  // The highest horizontal polygon is a landing lip, retained in the source mesh.
  const projected=group.slice(1).reverse().map(f=>{
    const c=center(f)
    const offset=side[0]*(c[0]-ref[0])+side[1]*(c[1]-ref[1])
    const p=[c[0]-offset*side[0],c[1]-offset*side[1],c[2]]
    const ring=f.rings[0]
    const signs=ring.slice(1).map(([x,y],i)=>{
      const [u,v]=ring[i]
      return Math.sign((x-u)*(p[1]-v)-(y-v)*(p[0]-u))
    })
    assert(signs[0]&&signs.every(s=>s===signs[0]))
    for (const edge of edges(f))width=Math.min(width,edge.width-2*Math.abs(offset))
    return gltf(p)
  })
  const n=projected.length-1
  const [x,y,z]=projected[0],last=projected[n]
  return {treads:projected,width,run:Math.hypot(last[0]-x,last[2]-z)/n,rise:(last[1]-y)/n}
}
const measured=stepGroups.toReversed().map(flight)
const verified=stationLinks(parts,ground,measured)
assert.deepEqual(verified.links.map(l=>l.flight),[0,1])
const [lowerLink,upperLink]=verified.links

const line:number[][]=hall.map(p=>[...p,lip[2]])
const stops=[0]
for (const link of [upperLink,lowerLink]) {
  stops.push(line.length)
  line.push(...startCrossing(measured,link,false).path.map(enu))
  stops.push(line.length-1)
}
// Intersect each plan leg with the floor triangulation in barycentric coordinates.

function trace(a:number[],b:number[],low:boolean) {
  const spans=[]
  for (const t of triangles) {
    if (t.kind!=='floor'||(low?Math.max(t.a[2],t.b[2],t.c[2])>.331:t.a[2]!==Math.fround(4.047))) continue
    let lo=0,hi=1
    const u=t.at(a[0],a[1]),v=t.at(b[0],b[1])
    for (let j=0;j<3;j++) {
      if (u[j]<0&&v[j]<0)hi=-1
      else if (u[j]<0)lo=Math.max(lo,u[j]/(u[j]-v[j]))
      else if (v[j]<0)hi=Math.min(hi,u[j]/(u[j]-v[j]))
    }
    if (hi<=lo) continue
    const point=(k:number)=>{
      const [r,s,w]=mix(u,v,k)
      return [...mix(xy(a),xy(b),k),r*t.a[2]+s*t.b[2]+w*t.c[2]]
    }
    spans.push({lo,hi,point})
  }
  let last=0
  for (const {lo,hi,point} of spans.sort((a,b)=>a.lo-b.lo)) {
    if (hi<=last) continue
    assert(lo-last<1e-6)
    if (low) {
      assert(distance(line.at(-1)!,point(lo))<1e-5)
      line.push(point(hi))
    }
    last=hi
  }
  assert(last>1-1e-6)
}

for (let i=1;i<=stops[1];i++)trace(line[i-1],line[i],false)
passage.unshift(xy(line.at(-1)!))
for (let i=1;i<passage.length;i++)trace(passage[i-1],passage[i],true)
stops.push(line.length-1)

function sample(points:number[][]) {
  const out=[points[0]]
  for (let i=1;i<points.length;i++) {
    const a=points[i-1],b=points[i],n=Math.ceil(distance(a,b)/.02)
    for (let j=1;j<=n;j++)out.push(mix(a,b,j/n))
  }
  return out
}

// No restart after a failed move. Only the links checked on the complete mesh can cross.

function replay(up:boolean) {
  const order=up?stops.toReversed():stops
  let foot=ground.stand(gltf(line[order[0]]))
  assert(foot)
  let moves=0,advances=0
  for (const [i,end] of order.slice(1).entries()) {
    const start=order[i]
    const leg=line.slice(Math.min(start,end),Math.max(start,end)+1)
    if (up)leg.reverse()
    if (i===1||i===3) {
      const link=verified.links.find(l=>distance(up?l.low:l.high,foot!)<.001)
      assert(link)
      const choice=nearbyLink(ground,verified.links,foot)
      assert(choice?.link===link&&choice.up===up)
      let crossing:Crossing|null=startCrossing(measured,link,up)
      assert.deepEqual(crossing.path.map(enu),leg)
      while (crossing) {
        const result=advanceCrossing(ground,foot,crossing,.02)
        advances++
        assert(!result.blocked && distance(foot,result.foot)<=.020001 && advances<500)
        foot=result.foot
        crossing=result.crossing
      }
    }else{
      for (const p of sample(leg).slice(1)) {
        const [x,h,z]=gltf(p)
        foot=ground.move(foot,x-foot[0],z-foot[2])
        assert(foot&&Math.abs(foot[1]-h)<.001)
        moves++
      }
    }
    assert(distance(foot,gltf(line[end]))<.001)
  }
  return {moves,advances,finish:enu(foot),blocked:false}
}

function head([x,y,h]:number[]) {
  let nearest=Infinity
  for (const t of triangles) {
    const [u,v,w]=t.at(x,y)
    if (Math.min(u,v,w)<-1e-7) continue
    const dz=u*t.a[2]+v*t.b[2]+w*t.c[2]-h
    if (dz>.01)nearest=Math.min(nearest,dz)
  }
  return nearest
}

function near(p:number[],[a,b]:number[][]) {
  const dx=b[0]-a[0],dy=b[1]-a[1]
  const t=((p[0]-a[0])*dx+(p[1]-a[1])*dy)/(dx*dx+dy*dy||1)
  return distance(xy(p),xy(mix(a,b,Math.max(0,Math.min(1,t)))))
}
const barriers=faces.filter(f=>['wall','fitment','door','window'].includes(f.kind)
  && !(f.room===1&&f.kind==='fitment')).map(f=>{
  const heights=f.rings[0].map(p=>p[2])
  return {f,min:Math.min(...heights),max:Math.max(...heights)}
})

function width(p:number[]) {
  let radius=Infinity
  for (const dh of [.15,.9,1.74]) {
    const h=p[2]+dh
    for (const {f,min,max} of barriers) {
      if (min>h||max<h) continue
      for (const seg of slice(f,h))radius=Math.min(radius,near(p,seg))
    }
  }
  return radius*2
}

function length(points:number[][]) {
  return points.slice(1).reduce((m,p,i)=>m+distance(p,points[i]),0)
}
const lengths=(ps:number[][])=>({plan:length(ps.map(xy)),space:length(ps)})
// A crossing interpolates centres. For the physical section, intersect its plan
// axis with each actual nosing and retain both heights at the vertical drop.

function profile(group:Face[],leg:number[][],baseHeight:number) {
  const start=leg[0],end=leg.at(-1)!
  const out=[start]
  for (const [i,f] of group.entries()) {
    const ring=f.rings[0]
    const j=ring.findIndex((p,j)=>j>0&&distance(mid(ring[j-1],p),edges(f)[1].center)<1e-6)
    assert(j>0)
    const [x,y]=ring[j-1],dx=ring[j][0]-x,dy=ring[j][1]-y
    const cross=([u,v]:number[])=>(u-x)*dy-(v-y)*dx
    const p=mix(start,end,cross(start)/(cross(start)-cross(end)))
    assert(near(p,[ring[j-1],ring[j]])<1e-6)
    out.push([...xy(p),ring[0][2]],[...xy(p),group[i+1]?.rings[0][0][2]??baseHeight])
  }
  out.push(end)
  return out
}
const sections=stops.slice(1).map((end,i)=>{
  const leg=line.slice(stops[i],end+1)
  if (i===1) return profile(stepGroups[0],leg,upper.center[2])
  if (i===3) return profile(stepGroups[1],leg,bottom[2])
  return leg
})
const segments=stops.slice(1).map((end,i)=>{
  const start=stops[i],path=line.slice(start,end+1),ps=sample(sections[i])
  const minHead=Math.min(...ps.map(head)),centeredWidth=Math.min(...ps.map(width))
  return {start,end,...lengths(path),minHead,centeredWidth}
})
const down=replay(false),up=replay(true)
const end=line.at(-1)!
const south=faces.find(f=>f.room===2&&f.kind==='floor'&&f.rings[0].some(p=>p[1]<-10.8))!
const runs=stepGroups.map((group,k)=>{
  const id=group[0].feature!.id
  assert(group.every(f=>f.feature?.type==='IntBuildingInstallation'&&f.feature.id===id))
  const risers=faces.filter(f=>f.feature?.id===id&&!flat(f))
  let maxNoseOffset=0
  const drops=group.map((f,i)=>{
    const [,edge]=edges(f)
    const next=i+1<group.length?edges(group[i+1])[0].center:k?bottom:upper.center
    const h=mid(edge.center,next)[2]
    // At the change in width, the shared riser consists of three triangles.
    assert(risers.some(r=>slice(r,h).some(s=>near(edge.center,s)<.001)))
    const ring=(i+1<group.length?group[i+1]:k?bottomFloor:landing).rings[0]
    const offsets=ring.slice(1).flatMap((p,j)=>p[2]===next[2]&&ring[j][2]===next[2]
      ? [near(edge.center,[ring[j],p])] : [])
    maxNoseOffset=Math.max(maxNoseOffset,Math.min(...offsets))
    assert(maxNoseOffset<.0001)
    return edge.center[2]-next[2]
  })
  const widths=group.flatMap(f=>edges(f).map(e=>e.width))
  return {id,maxNoseOffset,steps:drops.length,riseRange:[Math.min(...drops),Math.max(...drops)],
    edgeWidthRange:[Math.min(...widths),Math.max(...widths)]}
})
assert.notEqual(runs[0].id,runs[1].id)
assert.equal(flights.length,3)
assert.equal(links.links.length,0)
assert.equal(ground.move(gltf(end),0,.02),null)
assert(segments.every(s=>Number.isFinite(s.minHead+s.centeredWidth)&&s.minHead>=1.75&&s.centeredWidth>=.44))
const delta=(a:number[],b:number[])=>({horizontal:distance(xy(a),xy(b)),dz:b[2]-a[2]})
const total=lengths(line)
const receipt={
  source:'MLIT PLATEAU 台東区 2025 • CC BY 4.0 • GTEki 抽出・座標変換・計測・作図 (README.md)',
  crs:'EPSG:6697 / GRS80 ENU m, z = source height',origin,rooms,floors,stats,
  westDoor:{id:door.feature!.id,width:distance(door.rings[0][0],door.rings[0][3]),
    height:door.rings[0][1][2]-door.rings[0][0][2]},
  runs,joins:{
    hallToFirst:delta(lip,top),
    firstToLanding:delta(edges(treads[10])[1].center,upper.center),
    landingToSecond:delta(lower.center,edges(treads[11])[0].center),
    secondToB1:delta(lastNose,bottom)
  },
  southFloorEdgeDistance:near(end,south.rings[0].slice(1,3)),
  landingDepth:distance(upper.center,lower.center),
  segments,down:total,up:{...lengths(line.toReversed()),order:'reverse ENU and segments'},
  roundTrip:lengths([...line,...line.toReversed()]),
  native:{radius:.22,height:1.75,grade:.25,maxSample:.02,automatic:{detected:flights.length,...links},
    grouped:measured.map(({treads,width,run,rise})=>({count:treads.length,width,run,rise})),
    linkIndicesENU:stops.slice(1,-1),crossingAndLanding:lengths(line.slice(stops[1],stops[4]+1)),down,up,
    southProbe:{from:end,dy:-.02,accepted:false}},
  limits:'西扉の内側からB1南端手前まで。南西の設備・工事状況不明。階段は観測のみ。出口・改札・店舗・段差解消経路への接続は未確認。',
  ENU:line
}

function emit(name:string,content:string) {
  if (preview) return
  const url=new URL(name,import.meta.url)
  if (check)assert(readFileSync(url,'utf8')===content,name+' differs')
  else writeFileSync(url,content)
}
const json=(x:unknown)=>JSON.stringify(x,(_,v)=>typeof v==='number'?+v.toFixed(6):v)
emit('receipt.json','{\n'+Object.entries(receipt).map(([k,v])=>
  '  "'+k+'": '+(k==='ENU'?'[\n    '+line.map(json).join(',\n    ')+'\n  ]':json(v))).join(',\n')+'\n}\n')

// North-up sections through the wall rings. Pair sorted cuts across all rings
// so that openings remain open. Door leaves have their own symbol.
const ink='#153348',teal='#00776e',rust='#b94120',muted='#496478'
const svg=[`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1000" viewBox="0 0 1200 1000" lang="ja">
<title>東武浅草駅 1F 西側開口から B1 南端手前までの往復計測</title>
<rect width="1200" height="1000" fill="#f6f5ef"/>
<rect width="1200" height="102" fill="${ink}"/>
<defs><clipPath id="hall"><rect x="32" y="161" width="545" height="480"/></clipPath></defs>
<g font-family="Noto Sans CJK JP, Yu Gothic, sans-serif">`]

function label(x:number,y:number,s:string,size=15,color=ink,bold=false) {
  svg.push(`<text x="${x}" y="${y}" font-size="${size}" fill="${color}" font-weight="${bold?700:400}">${s}</text>`)
}
const num=(v:number)=>+v.toFixed(2)
const path=(ps:number[][])=>'M'+ps.map(([x,y])=>num(x)+' '+num(y)).join('L')

function draw(d:string,stroke:string,w=1,fill='none') {
  svg.push(`<path d="${d}" stroke="${stroke}" stroke-width="${w}" fill="${fill}" fill-rule="evenodd" stroke-linejoin="round"/>`)
}

function dot([x,y]:number[],r=5,color=teal) {
  svg.push(`<circle cx="${num(x)}" cy="${num(y)}" r="${r}" fill="${color}" stroke="white" stroke-width="1.5"/>`)
}
const m=(n:number)=>n.toFixed(2)+' m'
label(36,39,'東武浅草駅   /   TS01     +     台東区  13106',16,'#a2dbd2')
label(34,80,'西側の開口から、階段で B1 南端の手前へ',29,'white',true)
label(810,43,'往復をモデル内で確認   ｜   片道',16,'#a2dbd2')
label(810,78,'水平  '+m(total.plan)+'     空間  '+m(total.space),21,'white',true)
label(34,141,'01    1F   コンコース',22,ink,true)
label(611,141,'02    階段と B1 通路',22,ink,true)
draw('M590 125V650M34 666H1166M34 898H1166','#bdcbd0')
const hallPt=([x,y]:number[])=>[270+25*x,485-25*y]
const lowPt=([x,y]:number[])=>[826+24*x,355-24*y]
for (const r of [0,2]) {
  const pt=r?lowPt:hallPt
  const room=faces.filter(f=>f.room===r)
  if (!r)svg.push('<g clip-path="url(#hall)">')
  const polygon=(f:Face)=>f.rings.map(ring=>path(ring.map(pt))+'Z').join('')
  for (const f of room)if (f.kind==='floor')draw(polygon(f),'#d8e8e7',.8,'#d8e8e7')
  for (const kind of ['wall','fitment','door']) {
    const cuts=room.filter(f=>f.kind===kind).flatMap(f=>slice(f,r?1.1:4.9))
    draw(cuts.map(s=>path(s.map(pt))).join(''),kind==='door'?'#237cb4':kind==='wall'?ink:'#875329',kind==='wall'?3:4)
  }
  if (r) {
    draw(polygon(landing),ink,1,'#fffdf5')
    for (const f of treads)draw(polygon(f),'#815d31',.85,'#f0cf92')
    const stairWalls=faces.filter(f=>f.room===1&&f.kind==='wall').flatMap(f=>slice(f,1.1))
    assert.equal(stairWalls.length,9)
    draw(stairWalls.map(s=>path(s.map(pt))).join(''),ink,3)
  }else svg.push('</g>')
  const ps=(r?line.slice(stops[1]):sections[0]).map(pt)
  draw(path(ps),'white',7)
  draw(path(ps),teal,3.6)
  for (const p of r?[ps[0],lowPt(line[stops[4]]),ps.at(-1)!]:[ps[0],ps.at(-1)!])dot(p,6)
  const x=r?633:59,y=r?191:211
  draw(`M${x} ${y+30}v-30l-5 10h10l-5-10`,ink,2,ink)
  label(x-6,y-6,'N',14)
  draw(`M${x+19} ${y+27}v5h${r?72:75}v-5`,ink,2)
  label(x+36,y+23,'3 m',13)
}
dot(lowPt(line[stops[2]]),4,rust)
label(34,395,'A   西扉内側',15,ink,true)
label(34,419,'扉幅 '+m(receipt.westDoor.width),14,muted)
label(402,365,'B   階上',16,ink,true)
label(315,282,'柱',14,'#875329')
label(345,538,'青   扉     茶   柱・設備',15,muted)
label(345,565,'緑   往復の観測線',15,teal,true)
label(345,594,'北側は図外へ続く',14,muted)
label(1054,185,'B   階上',16,ink,true)
label(1070,235,'上段  11 段',15)
label(1035,283,'C   踊り場',15,rust,true)
draw('M978 271L1025 278',rust,1.5)
label(1015,326,'下段  12 段',15)
label(970,380,'D   B1',16,ink,true)
label(933,475,'南西の設備周辺',15,muted)
label(933,500,'工事状況は不明',15,muted)
draw('M696 569L919 498','#875329',1)
label(809,614,'E   床端の手前で折り返し',16,ink,true)
label(809,638,'さらに南へ 2 cm で判定不可',14,rust)
label(34,700,'03    展開断面',20,ink,true)
label(208,699,'水平距離に沿った実測踏面   ｜   縦横同縮尺   ｜   数値は原資料の標高（m）',15,muted)
const profilePts=sections.flat()
const sectionPt=(p:number[],i:number)=>[66+24*length(profilePts.slice(0,i+1).map(xy)),857-24*p[2]]
const section=profilePts.map(sectionPt)
for (const h of [0,2,4])draw('M53 '+(857-h*24)+'H1151','#d2d9d9')
draw(path(section),teal,3)
for (const [letter,i] of [0,1,2,4,5].entries()) {
  const [x,y]=sectionPt(line[stops[i]],sections.slice(0,i).flat().length-(i===5?1:0))
  dot([x,y],4,i===2?rust:teal)
  label(Math.round(x)-(i===5?70:9),Math.round(y)-14,'ABCDE'[letter]+'  '+line[stops[i]][2].toFixed(3),14,ink,true)
}
label(66,799,'コンコース   '+m(segments[0].plan),16,teal,true)
label(66,831,'階段の有効幅（共通軸）    上段 '+m(measured[1].width)+'    下段 '+m(measured[0].width),15,muted)
label(66,859,'踊り場の奥行 '+m(distance(upper.center,lower.center))+'    リンク端間の水平移動 '+(segments[2].plan*100).toFixed(2)+' cm',15,muted)
label(851,817,'B1 通路   '+m(segments[4].plan),16,teal,true)
label(34,928,'非公式の計測図です。改札・出口番号・店舗への接続や現地の通行可否は未確認です。車いす経路の案内ではありません。',16,ink,true)
label(34,956,'出典：国土交通省 Project PLATEAU  台東区 2025（CC BY 4.0）を GTEki が抽出・座標変換・計測・作図。',14,muted)
label(34,981,'www.geospatial.jp/ckan/dataset/plateau-13106-taito-ku-2025     •     www.mlit.go.jp/plateau/site-policy/     •     creativecommons.org/licenses/by/4.0/',13,muted)
emit('preview.svg',svg.join('\n')+'\n</g></svg>\n')

// Build only after both native replays. The display copy omits the six
// sloping proxies, never the landing, installation faces or collision input.
if (output) {
  const models = []
  for (const room of rooms.keys()) {
    const display = stationMesh()
    for (const f of faces) {
      if (f.room !== room || (room === 1 && f.kind === 'floor' && f !== landing)) continue
      if (f !== door) display.add(f) // A gets its own display material below.
    }
    const result = await display.finish()
    assert.equal(result.stats.rejected, 0)
    for (const {kind, positions, indices} of result.parts) {
      models.push({room, kind, positions: Array.from(positions, v => +v.toFixed(5)), indices: [...indices]})
    }
  }

  const cuts = [4.9, 1.1].map((height, i) => faces
    .filter(f => f.room === i * 2 && ['wall', 'fitment', 'door'].includes(f.kind))
    .flatMap(f => slice(f, height).map(segment => segment.map(gltf))))
  const profiles = stepGroups.map(group => group.map(f => {
    const ring = f.rings[0]
    const [, nose] = edges(f)
    const i = ring.findIndex((p,j) => j > 0 && distance(mid(ring[j-1],p),nose.center) < 1e-6)
    assert(i > 0)
    return [ring[i-1], ring[i]].map(gltf)
  }))
  const frames = faces.filter(f => f.kind === 'door' && f !== door ||
    f.kind === 'fitment' && f.room !== 1 && f.rings[0].length === 5)
    .filter(f => !flat(f))
    .map(f => ({room:f.room, kind:f.kind, ring:f.rings[0].slice(0,-1).map(gltf)}))
  // readStation deliberately omits virtual ClosureSurface objects. Match
  // exposed sill / lintel pairs on the hall shell only. The stair aperture
  // has no matching lintel and must remain open between the two rooms.
  const exposed = new Map<string,Point[]>()
  for (const f of faces) {
    if (f.room !== 0) continue
    for (const ring of f.rings) for (const [i,a] of ring.slice(0,-1).entries()) {
      const b = ring[i+1]
      if (distance(xy(a),xy(b)) < 1.3) continue
      const key = [a.join(','), b.join(',')].sort().join('|')
      if (!exposed.delete(key)) exposed.set(key,[a,b])
    }
  }
  const limits = []
  for (const [a,b] of exposed.values()) for (const [c,d] of exposed.values()) {
    if (c[2]-a[2] < 2) continue
    const same = (p:Point,q:Point) => distance(xy(p),xy(q)) < .001
    if ((same(a,c) && same(b,d)) || (same(a,d) && same(b,c))) {
      limits.push({edge:[gltf(a),gltf(b)], height:c[2]})
    }
  }
  assert.equal(limits.length,7)
  // The B1 floor ends under the matching ceiling edge (virtual closure).
  const boundary = south.rings[0].slice(1,3)
  const ceiling = faces.filter(f=>f.room===2 && f.kind==='ceiling').flatMap(f=>f.rings.flat())
  const heights = boundary.map(p=>ceiling.find(q=>distance(xy(p),xy(q))<.001)?.[2])
  assert(heights[0] && heights[0]===heights[1])
  const west = door.rings[0]
  // Keep the full plane, but leave neutral margins behind the west
  // reveal and the south pier. The B1 soffit drops to 1.98 m in front.
  function section([a,b]:Point[],top:number,margin:number,drop=0) {
    return {corner:a, top, edge:[mix(a,b,margin),b], height:top-drop}
  }
  const sections = [
    section([west[0],west[3]].map(gltf),west[1][2],.015),
    section(boundary.map(gltf),heights[0],.18,.15),
  ]
  const data = {models, cuts, profiles, frames, limits, sections, line:line.map(gltf), stops, top:gltf(top)}
  const gis = createRequire(new URL('../../tools/gis/package.json', import.meta.url))
  const {build} = gis('esbuild')
  const {outputFiles} = await build({
    absWorkingDir:import.meta.dirname, entryPoints:['walk.js'], bundle:true, write:false,
    alias:{three:join(import.meta.dirname,'../../tools/gis/node_modules/three/build/three.module.js')},
    loader:{'.glsl':'text'}, format:'iife', target:'es2022', minify:true, legalComments:'inline',
  })
  const local = (file:string) => readFileSync(new URL(file, import.meta.url),'utf8')
  const script = outputFiles[0].text.replace(/<\/script/gi, '<\\/script')
  const html = local('walk.html.in')
    .replace('<!--css-->', () => '<style>'+local('walk.css')+'</style>')
    .replace('<!--survey-->', () => svg.join('\n')+'\n</g></svg>')
    .replace('<!--licence-->', () => local('../../tools/gis/node_modules/three/LICENSE'))
    .replace('<!--model-->', () => json(data))
    .replace('<!--bundle-->', () => '<script>'+script+'</script>')
  writeFileSync(output,html,{flag:'wx'})
}
