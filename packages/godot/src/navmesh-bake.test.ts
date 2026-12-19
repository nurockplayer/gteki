import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { NavMeshQuery } from "recast-navigation";
import { bakeNavmesh, checkMinRegionArea, completePath, RECAST_MIN_REGION_AREA } from "./navmesh-bake.ts";
import { validateLinkSnap, verticalLinkCandidates } from "./navmesh-links.ts";
import { NAVMESH_BAKE } from "./navmesh-fallback.ts";
// Two 4 m rooms divided by a wall. The doorway is 1.6 m wide when open.
function rooms(door: boolean, width = 1.6) {
  const positions: number[] = [], indices: number[] = [];
  function quad(a: number[], b: number[], c: number[], d: number[]) {
    const base = positions.length / 3;
    positions.push(...a, ...b, ...c, ...d);
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  quad([0, 0, 0], [0, 0, 4], [8, 0, 4], [8, 0, 0]);
  const wall = (z0: number, z1: number) => quad([4, 0, z0], [4, 2.5, z0], [4, 2.5, z1], [4, 0, z1]);
  if (door) { wall(0, 2-width/2); wall(2+width/2, 4); } else wall(0, 4);
  return { positions, indices };
}

describe("navmesh spike", () => {
  it.each([true, false])("respects the doorway (open: %s)", async (door) => {
    const { positions, indices } = rooms(door);
    const result = await bakeNavmesh(positions, indices);
    expect(result.success).toBe(true);
    if (!result.success) throw new Error(result.error);
    const query = new NavMeshQuery(result.navMesh);
    const path = completePath(query, { x: 2, y: 0, z: 2 }, { x: 6, y: 0, z: 2 });
    expect(path !== null).toBe(door);
    query.destroy();
    result.navMesh.destroy();
  });
  it("accepts the finer sweep grid and rejects invalid settings", async () => {
    const { positions, indices } = rooms(true);
    const result = await bakeNavmesh(positions, indices, { cellSizeM: 0.1, climbM: 0.45, radiusM: 0.2 });
    expect(result.success).toBe(true);
    if (result.success) result.navMesh.destroy();
    await expect(bakeNavmesh(positions, indices, { cellSizeM: 0 })).rejects.toThrow();
    await expect(bakeNavmesh(positions, indices, { climbM: -1 })).rejects.toThrow();
  });
  it("builds a one-way off-mesh candidate and retains it through a bake", async () => {
    const { positions, indices } = rooms(false);
    const base = await bakeNavmesh(positions, indices);
    if (!base.success) throw new Error(base.error);
    const query = new NavMeshQuery(base.navMesh);
    const points: Record<string, {x:number;y:number;z:number}> = { a:{x:3,y:0,z:2}, b:{x:5,y:0,z:2}, high:{x:5,y:3,z:2} };
    const result = verticalLinkCandidates([
      { id:"one", mode:"stairs", from:"a", to:"b", direction:"forward" },
      { id:"missing", mode:"elevator", from:"a", to:"high", direction:"both" },
      { id:"walk", mode:"walk", from:"a", to:"b", direction:"both" },
    ], id => points[id], query, () => true);
    expect(result.candidates.map(c => c.edgeId)).toEqual(["one"]);
    expect(result.failed).toEqual([{ edgeId:"missing", reason:"snap_failed" }]);
    expect(result.candidates[0]!.connection.bidirectional).toBe(false);
    const unsafe = verticalLinkCandidates([{ id:"blocked", mode:"stairs", from:"a", to:"b", direction:"both" }], id => points[id], query, id => id !== "b");
    expect(unsafe.failed).toEqual([{ edgeId:"blocked", reason:"unsafe_snap" }]);
    query.destroy(); base.navMesh.destroy();
    const linked = await bakeNavmesh(positions, indices, { offMeshConnections: result.candidates.map(c => c.connection) });
    if (!linked.success) throw new Error(linked.error);
    const linkedQuery = new NavMeshQuery(linked.navMesh);
    expect(completePath(linkedQuery, points.a!, points.b!)).not.toBeNull();
    expect(completePath(linkedQuery, points.b!, points.a!)).toBeNull();
    linkedQuery.destroy(); linked.navMesh.destroy();
  });
});

it("rejects a vertical link snap across a scene wall", async () => {
  const THREE = await import("three");
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(8,8).rotateX(-Math.PI/2), new THREE.MeshBasicMaterial({side:THREE.DoubleSide}));
  floor.updateMatrixWorld(true);
  const probe = { ground:[floor], collider:[], walls:[{a:{x:0,y:-2},b:{x:0,y:2},zMin:0,zMax:2}] };
  expect(validateLinkSnap(probe,{x:-0.5,y:0,z:0},{x:0.5,y:0,z:0})).toBe("wall");
  expect(validateLinkSnap(probe,{x:0.1,y:0,z:0},{x:0.5,y:0,z:0})).toBeNull();
  floor.geometry.dispose(); floor.material.dispose();
});

it("rejects a snap across an unsupported floor gap", async () => {
  const THREE = await import("three");
  const makeFloor=(x:number) => { const m=new THREE.Mesh(new THREE.PlaneGeometry(2,4).rotateX(-Math.PI/2),new THREE.MeshBasicMaterial({side:THREE.DoubleSide})); m.position.x=x; m.updateMatrixWorld(true); return m; };
  const left=makeFloor(-2), right=makeFloor(2);
  expect(validateLinkSnap({ground:[left,right],collider:[],walls:[]},{x:-1.5,y:0,z:0},{x:1.5,y:0,z:0})).toBe("floor");
  left.geometry.dispose(); right.geometry.dispose(); left.material.dispose(); right.material.dispose();
});

it("connects two separate floors using a stair link", async () => {
  const positions=[0,0,0, 0,0,4, 4,0,4, 4,0,0, 0,3,0, 0,3,4, 4,3,4, 4,3,0];
  const indices=[0,1,2,0,2,3,4,5,6,4,6,7];
  const base=await bakeNavmesh(positions,indices);
  if (!base.success) throw new Error(base.error);
  const query=new NavMeshQuery(base.navMesh);
  const points={a:{x:2,y:0,z:2},b:{x:2,y:3,z:2}};
  const built=verticalLinkCandidates([{id:"stair",mode:"stairs",from:"a",to:"b",direction:"both"}],id=>points[id as keyof typeof points],query,()=>true);
  expect(built.candidates).toHaveLength(1);
  query.destroy(); base.navMesh.destroy();
  const linked=await bakeNavmesh(positions,indices,{offMeshConnections:built.candidates.map(c=>c.connection)});
  if (!linked.success) throw new Error(linked.error);
  const q=new NavMeshQuery(linked.navMesh);
  const { queryPathWithLinks }=await import("./navmesh-audit.ts");
  const found = queryPathWithLinks(linked.navMesh,q,points.a,points.b);
  expect(found?.some(p=>p.link?.userId===1)).toBe(true);
  q.destroy(); linked.navMesh.destroy();
});

it("attaches a fallback connector from a snapped neighbour", async () => {
  const positions=[0,0,0,0,0,4,4,0,4,4,0,0,0,3,0,0,3,4,4,3,4,4,3,0];
  const indices=[0,1,2,0,2,3,4,5,6,4,6,7];
  const base=await bakeNavmesh(positions,indices); if (!base.success) throw new Error(base.error);
  const query=new NavMeshQuery(base.navMesh), points={a:{x:7,y:0,z:2},neighbor:{x:2,y:0,z:2},b:{x:2,y:3,z:2}};
  const snapped=query.findClosestPoint(points.neighbor,{halfExtents:{x:1.5,y:0.6,z:1.5}});
  const built=verticalLinkCandidates([{id:"stairs",mode:"stairs",from:"a",to:"b",direction:"both"}],id=>points[id as keyof typeof points],query,()=>true,id=>id==="a" ? {point:snapped.point,neighborId:"neighbor",edgeId:"walk"} : null);
  expect(built.candidates[0]?.fallback?.from?.neighborId).toBe("neighbor");
  query.destroy(); base.navMesh.destroy();
  const linked=await bakeNavmesh(positions,indices,{offMeshConnections:built.candidates.map(c=>c.connection)}); if (!linked.success) throw new Error(linked.error);
  const q=new NavMeshQuery(linked.navMesh), {queryPathWithLinks}=await import("./navmesh-audit.ts");
  expect(queryPathWithLinks(linked.navMesh,q,snapped.point,points.b)?.some(p=>p.link?.userId===1)).toBe(true);
  q.destroy(); linked.navMesh.destroy();
});

it("bakes a greybox floor and keeps its shell as obstacles", async () => {
  const THREE = await import("three");
  const { buildGreybox } = await import("../../../apps/web/src/explorer/greybox.ts");
  const { appendMeshes, triangleKey } = await import("./navmesh-bake.ts");
  const bundle = { floors:[{id:"f",renderElevationM:0}], nodes:[{id:"a",floorId:"f",position:{x:0,y:0,z:0}},{id:"b",floorId:"f",position:{x:10,y:0,z:0}}], edges:[{id:"e",from:"a",to:"b",mode:"walk"}] } as never;
  const grey = buildGreybox(bundle, () => true, () => false, { colliderNear:()=>false, wallHit:()=>null }, "low", true);
  grey.root.updateMatrixWorld(true);
  const data = grey.navFloors!, geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(data,3));
  const a = new THREE.Vector3(...data.slice(0,3) as [number,number,number]);
  const b = new THREE.Vector3(...data.slice(3,6) as [number,number,number]);
  const c = new THREE.Vector3(...data.slice(6,9) as [number,number,number]);
  expect(b.sub(a).cross(c.sub(a)).y).toBeGreaterThan(0);
  const floor = new THREE.Mesh(geometry); floor.updateMatrixWorld(true);
  const positions: number[] = [], indices: number[] = [], keys = new Set<string>();
  for (let i=0; i+8<data.length; i+=9) keys.add(triangleKey(data.slice(i,i+9)));
  appendMeshes([floor],positions,indices,false);
  appendMeshes(grey.colliders,positions,indices,true,new Map(),keys);
  const baked = await bakeNavmesh(positions,indices);
  if (!baked.success) throw new Error(baked.error);
  const query = new NavMeshQuery(baked.navMesh);
  expect(completePath(query,{x:1,y:0,z:0},{x:9,y:0,z:0})).not.toBeNull();
  expect(completePath(query,{x:5,y:0,z:0},{x:5,y:0,z:3})).toBeNull();
  query.destroy(); baked.navMesh.destroy(); geometry.dispose();
});

it("includes a greybox landing pad in the baked navmesh", async () => {
  const THREE=await import("three"), {buildGreybox}=await import("../../../apps/web/src/explorer/greybox.ts"), {appendMeshes,triangleKey}=await import("./navmesh-bake.ts");
  const bundle={floors:[{id:"low",renderElevationM:0},{id:"high",renderElevationM:4}],nodes:[{id:"a",floorId:"low",position:{x:0,y:0,z:0}},{id:"b",floorId:"high",position:{x:0,y:0,z:4}}],edges:[{id:"stairs",from:"a",to:"b",mode:"stairs"}]} as never;
  const grey=buildGreybox(bundle,()=>true,p=>p.z<2,{colliderNear:()=>false,wallHit:()=>null},"low",true);
  expect(grey.stats.landingPads).toBe(1);
  const data=grey.navFloors!, geometry=new THREE.BufferGeometry(); geometry.setAttribute("position",new THREE.Float32BufferAttribute(data,3));
  const floor=new THREE.Mesh(geometry); floor.updateMatrixWorld(true);
  const positions:number[]=[], indices:number[]=[], keys=new Set<string>();
  for (let i=0;i+8<data.length;i+=9) keys.add(triangleKey(data.slice(i,i+9)));
  appendMeshes([floor],positions,indices,false); appendMeshes(grey.colliders,positions,indices,true,new Map(),keys);
  const baked=await bakeNavmesh(positions,indices,{cellSizeM:0.1}); if (!baked.success) throw new Error(baked.error);
  const query=new NavMeshQuery(baked.navMesh), found=query.findClosestPoint({x:0,y:4,z:0},{halfExtents:{x:1,y:0.6,z:1}});
  expect(found.success && !!found.polyRef && Math.abs(found.point.y-4)<0.6).toBe(true);
  query.destroy(); baked.navMesh.destroy(); geometry.dispose();
});

it("cuts only the portal opening out of a scene collider", async () => {
  const THREE = await import("three");
  const { appendMeshes } = await import("./navmesh-bake.ts");
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(8,4).rotateX(-Math.PI/2).translate(4,0,2));
  const wall = new THREE.Mesh(new THREE.BoxGeometry(0.05,2.5,4)); wall.position.set(4,1.25,2);
  floor.updateMatrixWorld(true); wall.updateMatrixWorld(true);
  const opening = {center:new THREE.Vector3(4,0,2), along:new THREE.Vector3(1,0,0), across:new THREE.Vector3(0,0,1), width:1.6, depth:0.6, height:2.3};
  const positions: number[] = [], indices: number[] = [];
  appendMeshes([floor],positions,indices,false);
  appendMeshes([wall],positions,indices,true,new Map([[wall,[opening]]]));
  const baked = await bakeNavmesh(positions,indices);
  if (!baked.success) throw new Error(baked.error);
  const query = new NavMeshQuery(baked.navMesh);
  expect(completePath(query,{x:2,y:0,z:2},{x:6,y:0,z:2})).not.toBeNull();
  const detour = completePath(query,{x:2,y:0,z:0.5},{x:6,y:0,z:0.5});
  expect(detour).not.toBeNull();
  expect(detour!.some(p => p.z > 1.2)).toBe(true);
  query.destroy(); baked.navMesh.destroy(); floor.geometry.dispose(); wall.geometry.dispose();
});

it("leaves an obstruction intact and does not bridge it", async()=>{
  const THREE=await import("three"), {appendMeshes,applyBridgeGeometry}=await import("./navmesh-bake.ts"), {bridgeGapGeometry}=await import("./navmesh-bridge.ts"), {auditPolyline}=await import("./route-clip-audit.ts");
  const floor=new THREE.Mesh(new THREE.PlaneGeometry(8,4).rotateX(-Math.PI/2).translate(4,0,2)); floor.updateMatrixWorld(true);
  const pillar=new THREE.Mesh(new THREE.BoxGeometry(0.3,2.5,4)); pillar.position.set(4,1.25,2); pillar.updateMatrixWorld(true);
  const positions:number[]=[],indices:number[]=[]; appendMeshes([floor],positions,indices,false); appendMeshes([pillar],positions,indices,true);
  const line=[{x:2,y:-2,z:0,floorId:"f",zKnown:true,stepIndex:0},{x:6,y:-2,z:0,floorId:"f",zKnown:true,stepIndex:0}];
  const bridge=bridgeGapGeometry(line,[{startM:1,endM:3,class:"scene_obstruction"}],2); expect(bridge.indices).toHaveLength(0);
  const old=indices.slice(); applyBridgeGeometry(positions,indices,bridge); expect(indices).toEqual(old);
  const built=await bakeNavmesh(positions,indices,{cellSizeM:0.1,radiusM:0.3}); if(!built.success) throw new Error(built.error);
  const q=new NavMeshQuery(built.navMesh); expect(completePath(q,{x:2,y:0,z:2},{x:6,y:0,z:2})).toBeNull();
  const safe=completePath(q,{x:1,y:0,z:2},{x:2,y:0,z:2}); expect(safe).not.toBeNull();
  expect(auditPolyline({ground:[floor],collider:[pillar],walls:[]},safe!.map(p=>({...line[0]!,x:p.x,y:-p.z,z:p.y}))).wallHits).toBe(0); q.destroy(); built.navMesh.destroy(); floor.geometry.dispose(); pillar.geometry.dispose();
});

it("adds a ceiling only over a clear strip and rejects steep step ramps",async()=>{
  const {bridgeGapGeometry}=await import("./navmesh-bridge.ts"),{ceilingClearance}=await import("./navmesh-bake.ts");
  const line=[{x:0,y:0,z:0,floorId:"f",zKnown:true,stepIndex:0},{x:2,y:0,z:0,floorId:"f",zKnown:true,stepIndex:0}];
  const gap={startM:0,endM:2,class:"missing_floor" as const};
  const clear=bridgeGapGeometry(line,[gap],2,vs=>ceilingClearance([],[],vs));
  const beam=[0,2,-2,2,2,-2,2,2,2,0,2,2];
  const blocked=bridgeGapGeometry(line,[gap],2,vs=>ceilingClearance(beam,[0,1,2,0,2,3],vs));
  expect(blocked.indices.length).toBeLessThan(clear.indices.length);
  const steep=[line[0]!,{...line[1]!,z:2}]; expect(bridgeGapGeometry(steep,[{...gap,class:"step"}],2).indices).toHaveLength(0);
  const step=[line[0]!,{...line[0]!,x:1,z:0.6},{...line[1]!,z:0.6}];
  const ramp=bridgeGapGeometry(step,[{...gap,class:"step"}],2); expect(ramp.indices.length).toBeGreaterThan(0);
  expect(ramp.positions[13]).toBeCloseTo(0.15);
});

it("bridges a missing floor",async()=>{
  const {bridgeGapGeometry}=await import("./navmesh-bridge.ts"), {applyBridgeGeometry}=await import("./navmesh-bake.ts");
  const positions=[0,0,0,0,0,4,3,0,4,3,0,0,5,0,0,5,0,4,8,0,4,8,0,0],indices=[0,1,2,0,2,3,4,5,6,4,6,7];
  const start={x:2,y:0,z:2},end={x:6,y:0,z:2},base=await bakeNavmesh(positions,indices,{cellSizeM:0.1,radiusM:0.3}); if(!base.success) throw new Error(base.error);
  const q0=new NavMeshQuery(base.navMesh); expect(completePath(q0,start,end)).toBeNull(); q0.destroy(); base.navMesh.destroy();
  const line=[{x:2,y:-2,z:0,floorId:"f",zKnown:true,stepIndex:0},{x:6,y:-2,z:0,floorId:"f",zKnown:true,stepIndex:0}];
  applyBridgeGeometry(positions,indices,bridgeGapGeometry(line,[{startM:1,endM:3,class:"missing_floor"}],2));
  const rebuilt=await bakeNavmesh(positions,indices,{cellSizeM:0.1,radiusM:0.3}); if(!rebuilt.success) throw new Error(rebuilt.error);
  const q=new NavMeshQuery(rebuilt.navMesh); expect(completePath(q,start,end)).not.toBeNull(); q.destroy(); rebuilt.navMesh.destroy();
});

it("does not bridge narrow gaps and makes 1.5 metre node pads",async()=>{
  const {bridgeGapGeometry,linkPadGeometry}=await import("./navmesh-bridge.ts");
  const line=[{x:0,y:0,z:0,floorId:"f",zKnown:true,stepIndex:0},{x:4,y:0,z:0,floorId:"f",zKnown:true,stepIndex:0}];
  const bridge=bridgeGapGeometry(line,[{startM:1,endM:2,class:"narrow"}],0.5);
  expect(bridge.indices).toEqual([]);
  const pad=linkPadGeometry({x:0,y:2,z:0});
  expect(Math.max(...pad.positions.filter((_,i)=>i%3===0))-Math.min(...pad.positions.filter((_,i)=>i%3===0))).toBe(1.5);
  expect(pad.indices).toHaveLength(6);
});

it("keeps bridge and landing strips within authored endpoints",async()=>{
  const {bridgeGapGeometry,linkStripGeometry}=await import("./navmesh-bridge.ts"),{auditPolyline}=await import("./route-clip-audit.ts");
  const a={x:0,y:0,z:0,floorId:"f",zKnown:true,stepIndex:0},b={...a,x:2};
  const bridge=bridgeGapGeometry([a,b],[{startM:0,endM:2,class:"missing_floor"}],1.5);
  const strip=linkStripGeometry({ground:[],collider:[],walls:[]},a,b,auditPolyline).geometry!;
  for (const g of [bridge,strip]) { const xs=g.positions.filter((_,i)=>i%3===0); expect(Math.min(...xs)).toBeGreaterThanOrEqual(0); expect(Math.max(...xs)).toBeLessThanOrEqual(2); }
});

it("connects a missing link landing with a pad and strip",async()=>{
  const {bridgeGapGeometry,linkPadGeometry}=await import("./navmesh-bridge.ts"), {applyBridgeGeometry}=await import("./navmesh-bake.ts");
  const positions=[0,0,0,0,0,4,4,0,4,4,0,0],indices=[0,1,2,0,2,3], p={x:5.5,y:0,z:2};
  const base=await bakeNavmesh(positions,indices,{cellSizeM:0.1,radiusM:0.3}); if(!base.success) throw new Error(base.error);
  const q0=new NavMeshQuery(base.navMesh), absent=q0.findClosestPoint(p,{halfExtents:{x:0.6,y:0.6,z:0.6}}),hit=q0.findClosestPoint(p,{halfExtents:{x:3,y:0.6,z:3}});
  expect(absent.polyRef).toBe(0); expect(hit.polyRef).not.toBe(0);
  const a={x:p.x,y:-p.z,z:p.y,floorId:"f",zKnown:true,stepIndex:0}, b={...a,x:hit.point.x,y:-hit.point.z,z:hit.point.y};
  const len=Math.hypot(a.x-b.x,a.y-b.y), strip=bridgeGapGeometry([a,b],[{startM:0,endM:len,class:"other"}],1.5),pad=linkPadGeometry(p);
  applyBridgeGeometry(positions,indices,strip); applyBridgeGeometry(positions,indices,pad); q0.destroy(); base.navMesh.destroy();
  const built=await bakeNavmesh(positions,indices,{cellSizeM:0.1,radiusM:0.3}); if(!built.success) throw new Error(built.error);
  const q1=new NavMeshQuery(built.navMesh), landed=q1.findClosestPoint(p,{halfExtents:{x:0.6,y:0.6,z:0.6}});
  expect(landed.polyRef).not.toBe(0); expect(completePath(q1,hit.point,p)).not.toBeNull(); q1.destroy(); built.navMesh.destroy();
});

it("does not open a wall or construct an overly steep landing strip",async()=>{
  const {linkStripGeometry,linkPadClear}=await import("./navmesh-bridge.ts"),{auditPolyline}=await import("./route-clip-audit.ts");
  const probe={ground:[],collider:[],walls:[{a:{x:0,y:-2},b:{x:0,y:2},zMin:0,zMax:3}]};
  const p=(x:number,z:number)=>({x,y:0,z,floorId:"f",zKnown:true,stepIndex:0});
  expect(linkStripGeometry(probe,p(-1,0),p(1,0),auditPolyline).reason).toBe("wall");
  expect(linkPadClear(probe,p(0,0),auditPolyline)).toBe(false);
  expect(linkStripGeometry({...probe,walls:[]},p(0,0),p(0.5,0.6),auditPolyline).reason).toBe("steep");
});


it.each(["forward", "both", "paired"] as const)("routes through a fare-gate link (%s)", async direction => {
  // The machine opening remains physically open, but erosion disconnects the two walk areas.
  const { positions, indices } = rooms(true, 0.5);
  const points = { a:{x:3,y:0,z:2}, b:{x:5,y:0,z:2} };
  const edges = [{ id:"gate", mode:"gate", from:"a", to:"b", direction:direction === "both" ? "both" as const : "forward" as const }];
  if (direction === "paired") edges.push({ id:"return", mode:"gate", from:"b", to:"a", direction:"forward" });
  const base = await bakeNavmesh(positions,indices);
  if (!base.success) throw new Error(base.error);
  const query = new NavMeshQuery(base.navMesh);
  expect(completePath(query,points.a,points.b)).toBeNull();
  const THREE = await import("three");
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(16,16).rotateX(-Math.PI/2), new THREE.MeshBasicMaterial({side:THREE.DoubleSide}));
  floor.updateMatrixWorld(true);
  const probe = {ground:[floor],collider:[],walls:[
    {a:{x:4,y:0},b:{x:4,y:-1.75},zMin:0,zMax:2.5},
    {a:{x:4,y:-2.25},b:{x:4,y:-4},zMin:0,zMax:2.5},
  ]};
  const built = verticalLinkCandidates(edges,id=>points[id as keyof typeof points],query,(_id,node,snap)=>validateLinkSnap(probe,node,snap)===null);
  expect(built.failed).toEqual([]);
  expect(built.candidates).toHaveLength(edges.length);
  expect(built.candidates.every(c=>c.connection.bidirectional === (direction === "both"))).toBe(true);
  query.destroy(); base.navMesh.destroy();
  const linked = await bakeNavmesh(positions,indices,{offMeshConnections:built.candidates.map(c=>c.connection)});
  if (!linked.success) throw new Error(linked.error);
  const q = new NavMeshQuery(linked.navMesh), {queryPathWithLinks} = await import("./navmesh-audit.ts");
  const attached = new Set<number>();
  for (let i=0;i<linked.navMesh.getMaxTiles();i++) {
    const tile=linked.navMesh.getTile(i), header=tile.header();
    if (!header) continue;
    for (let j=0;j<header.offMeshConCount();j++) {
      const connection=tile.offMeshCons(j), ends=new Set<number>();
      let next=tile.polys(connection.poly()).firstLink(), guard=0;
      while (next !== 0xffffffff && guard++ < header.maxLinkCount()) {
        const link=tile.links(next); if (link.ref()) ends.add(link.edge()); next=link.next();
      }
      if (ends.has(0) && ends.has(1)) attached.add(connection.userId());
    }
  }
  expect([...attached].sort()).toEqual(built.candidates.map(c=>c.connection.userId).sort());
  const candidate = built.candidates.find(c=>c.edgeId === "gate")!;
  const path = queryPathWithLinks(linked.navMesh,q,candidate.connection.startPosition,candidate.connection.endPosition);
  const crossing = path?.find(p=>p.link?.userId === candidate.connection.userId);
  expect(crossing).toBeDefined();
  expect(crossing!.point.x).toBeLessThan(4);
  expect(crossing!.link!.end.x).toBeGreaterThan(4);
  expect(crossing!.point.z).toBeCloseTo(2);
  expect(crossing!.link!.end.z).toBeCloseTo(2);
  expect(completePath(q,points.b,points.a) !== null).toBe(direction !== "forward");
  if (direction === "paired") {
    const returning=built.candidates.find(c=>c.edgeId === "return")!;
    const reverse=queryPathWithLinks(linked.navMesh,q,returning.connection.startPosition,returning.connection.endPosition);
    expect(reverse?.filter(p=>p.link).map(p=>p.link!.userId)).toEqual([returning.connection.userId]);
  }
  q.destroy(); linked.navMesh.destroy(); floor.geometry.dispose(); floor.material.dispose();
});


it("a reverse gate edge does not permit gate-out backwards", async () => {
  const {positions,indices}=rooms(true,0.5);
  const points={a:{x:3,y:0,z:2},b:{x:5,y:0,z:2}};
  const base=await bakeNavmesh(positions,indices); if (!base.success) throw new Error(base.error);
  const query=new NavMeshQuery(base.navMesh);
  const built=verticalLinkCandidates([
    {id:"gate-out",mode:"gate",from:"a",to:"b",direction:"forward"},
    {id:"gate-in",mode:"gate",from:"b",to:"a",direction:"forward"},
  ],id=>points[id as keyof typeof points],query,()=>true);
  const out=built.candidates.find(c=>c.edgeId === "gate-out")!;
  expect(out).toBeDefined();
  query.destroy(); base.navMesh.destroy();
  // Keep the opposing graph edge but omit its physical link: only gate-out could provide B→A.
  const linked=await bakeNavmesh(positions,indices,{offMeshConnections:[out.connection]});
  if (!linked.success) throw new Error(linked.error);
  const q=new NavMeshQuery(linked.navMesh), {queryPathWithLinks}=await import("./navmesh-audit.ts");
  expect(queryPathWithLinks(linked.navMesh,q,out.connection.startPosition,out.connection.endPosition)?.some(p=>p.link?.userId === out.connection.userId)).toBe(true);
  expect(queryPathWithLinks(linked.navMesh,q,out.connection.endPosition,out.connection.startPosition)).toBeNull();
  q.destroy(); linked.navMesh.destroy();
});

// The official public recipe from NAVMESH_BAKE: 0.10 m cells, 0.30 m radius, 0.40 m climb, one 25.6 m tile.
// OFFICIAL keeps Recast's default island filter; SHIPPED adds the one shared minRegionArea the public bake uses.
const OFFICIAL = { cellSizeM:NAVMESH_BAKE.cellSizeM, radiusM:NAVMESH_BAKE.agentRadiusM, climbM:NAVMESH_BAKE.walkableClimbM, tileSize:NAVMESH_BAKE.tileSize };
const SHIPPED = { ...OFFICIAL, minRegionArea:NAVMESH_BAKE.minRegionArea };
// Upward floor quads [x0, y, z0, x1, z1] in the renderer frame, plus matching probe meshes.
function floorQuads(rects: readonly [number,number,number,number,number][]) {
  const positions: number[] = [], indices: number[] = [], meshes: THREE.Mesh[] = [];
  for (const [x0,y,z0,x1,z1] of rects) {
    const base = positions.length/3;
    positions.push(x0,y,z0, x0,y,z1, x1,y,z1, x1,y,z0); indices.push(base,base+1,base+2, base,base+2,base+3);
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(x1-x0,z1-z0).rotateX(-Math.PI/2).translate((x0+x1)/2,y,(z0+z1)/2), new THREE.MeshBasicMaterial({side:THREE.DoubleSide}));
    mesh.updateMatrixWorld(true); meshes.push(mesh);
  }
  return { positions, indices, meshes, dispose: () => meshes.forEach(m => { m.geometry.dispose(); (m.material as THREE.Material).dispose(); }) };
}

it("keeps an eroded lift-car landing only when the island filter is lowered, and keeps it isolated", async () => {
  // A 1.2 m square car floor (x 6..7.2, z 1.4..2.6, centre 6.6, 2) erodes by 3 cells per edge plus Recast's one-cell
  // ledge rejection to a small region: at or above the shipped 3² = 9 cells, under Recast's default 8² = 64,
  // and 4.6 m from the hall, far beyond the 1.5 m link snap. A 1 m car is only 2 × 2 cells after the same
  // erosion, under 9, so it stays dropped (negative control below).
  expect(NAVMESH_BAKE.minRegionArea).toBe(3);
  const scene = floorQuads([[0,0,0,4,4],[6,0,1.4,7.2,2.6],[0,3,0,4,4]]);
  const probe = { ground:scene.meshes, collider:[], walls:[] };
  const points = { car:{x:6.6,y:0,z:2}, up:{x:2,y:3,z:2}, hall:{x:2,y:0,z:2} };
  const lift = [{ id:"lift", mode:"elevator", from:"car", to:"up", direction:"both" as const }];
  const link = (query: NavMeshQuery) => verticalLinkCandidates(lift, id => points[id as keyof typeof points], query, (_id,node,snap) => validateLinkSnap(probe,node,snap) === null);
  const legacy = await bakeNavmesh(scene.positions, scene.indices, OFFICIAL); if (!legacy.success) throw new Error(legacy.error);
  const q0 = new NavMeshQuery(legacy.navMesh);
  expect(q0.findClosestPoint(points.car,{halfExtents:{x:0.6,y:0.6,z:0.6}}).polyRef).toBe(0);
  expect(link(q0).failed).toEqual([{ edgeId:"lift", reason:"snap_failed" }]);
  q0.destroy(); legacy.navMesh.destroy();
  const kept = await bakeNavmesh(scene.positions, scene.indices, SHIPPED); if (!kept.success) throw new Error(kept.error);
  const q1 = new NavMeshQuery(kept.navMesh), built = link(q1);
  expect(built.failed).toEqual([]);
  const start = built.candidates[0]!.connection.startPosition;
  // The scene-validated snap lands on the car floor itself, within its eroded footprint around the centre.
  expect(Math.abs(start.x-6.6)).toBeLessThan(0.25);
  expect(Math.abs(start.z-2)).toBeLessThan(0.25);
  expect(Math.abs(start.y)).toBeLessThan(0.2);
  expect(completePath(q1, points.hall, start)).toBeNull();
  expect(completePath(q1, start, points.hall)).toBeNull();
  q1.destroy(); kept.navMesh.destroy(); scene.dispose();
  // Negative control: the former 1 m car (x 6..7, z 1.5..2.5) leaves 2 × 2 cells, under 9, so even SHIPPED drops it.
  const small = floorQuads([[0,0,0,4,4],[6,0,1.5,7,2.5],[0,3,0,4,4]]);
  const smallProbe = { ground:small.meshes, collider:[], walls:[] };
  const smallPoints = { ...points, car:{x:6.5,y:0,z:2} };
  const sm = await bakeNavmesh(small.positions, small.indices, SHIPPED); if (!sm.success) throw new Error(sm.error);
  const smq = new NavMeshQuery(sm.navMesh);
  expect(smq.findClosestPoint(smallPoints.car,{halfExtents:{x:0.6,y:0.6,z:0.6}}).polyRef).toBe(0);
  expect(verticalLinkCandidates(lift, id => smallPoints[id as keyof typeof smallPoints], smq, (_id,node,snap) => validateLinkSnap(smallProbe,node,snap) === null).failed)
    .toEqual([{ edgeId:"lift", reason:"snap_failed" }]);
  smq.destroy(); sm.navMesh.destroy(); small.dispose();
  // A 0.75 m speck erodes to at most 2 × 2 cells, under 9, so the shipped filter still drops it.
  const speck = floorQuads([[0,0,0,4,4],[6,0,1.5,6.75,2.25]]);
  const s = await bakeNavmesh(speck.positions, speck.indices, SHIPPED); if (!s.success) throw new Error(s.error);
  const sq = new NavMeshQuery(s.navMesh);
  expect(sq.findClosestPoint({x:6.375,y:0,z:1.875},{halfExtents:{x:0.6,y:0.6,z:0.6}}).polyRef).toBe(0);
  sq.destroy(); s.navMesh.destroy(); speck.dispose();
});

it("still refuses sub-diameter gaps and doorways with the lowered island filter", async () => {
  const lowered = SHIPPED;
  // A 0.4 m floor gap (under the 0.6 m walker diameter) beside a retained 1.2 m square island (x 4.4..5.6).
  const gap = floorQuads([[0,0,0,4,4],[4.4,0,1.4,5.6,2.6]]);
  const g = await bakeNavmesh(gap.positions, gap.indices, lowered); if (!g.success) throw new Error(g.error);
  const gq = new NavMeshQuery(g.navMesh), island = gq.findClosestPoint({x:5,y:0,z:2},{halfExtents:{x:0.3,y:0.6,z:0.3}});
  expect(island.polyRef).not.toBe(0); expect(island.point.x).toBeGreaterThan(4.4);
  expect(completePath(gq,{x:2,y:0,z:2},island.point)).toBeNull();
  gq.destroy(); g.navMesh.destroy(); gap.dispose();
  for (const [width, open] of [[0.4, false], [1.6, true]] as const) {
    const { positions, indices } = rooms(true, width);
    const r = await bakeNavmesh(positions, indices, lowered); if (!r.success) throw new Error(r.error);
    const q = new NavMeshQuery(r.navMesh);
    expect(completePath(q,{x:2,y:0,z:2},{x:6,y:0,z:2}) !== null).toBe(open);
    q.destroy(); r.navMesh.destroy();
  }
});

it("accepts only a whole-cell island filter no larger than Recast's default", async () => {
  const { positions, indices } = rooms(true);
  for (const bad of [0, -1, 1.5, Number.NaN, Infinity, Number("2x"), RECAST_MIN_REGION_AREA+1, Number.MAX_SAFE_INTEGER+1])
    await expect(bakeNavmesh(positions, indices, { ...OFFICIAL, minRegionArea:bad })).rejects.toThrow(/min region area/);
  expect(checkMinRegionArea(1)).toBe(1);
  expect(checkMinRegionArea(NAVMESH_BAKE.minRegionArea)).toBe(3);
  expect(checkMinRegionArea(RECAST_MIN_REGION_AREA)).toBe(RECAST_MIN_REGION_AREA);
});
