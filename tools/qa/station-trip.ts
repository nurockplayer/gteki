// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createRouter, routeBetween, type RouteProfile } from "../../packages/navigation/src/index.ts";
import { parseStationFiles, type Poi } from "../../packages/schema/src/index.ts";
import { buildLayout, WalkWorld, type Plan } from "../../stations/shinjuku/scene/layout.ts";
import { Player, type GuidePoint } from "../../stations/shinjuku/app/src/player.ts";
import { assertPathWithinStore, ensurePrivateStore, repoRoot, writeJson } from "../gis/src/common.ts";

const profiles: Record<string, RouteProfile> = {
  regular: { fare: "ticketed", stepFree: false },
  "step-free": { fare: "ticketed", stepFree: true },
  stairs: { fare: "ticketed", stepFree: false, avoidModes: ["elevator", "escalator"] },
  escalator: { fare: "ticketed", stepFree: false, avoidModes: ["elevator", "stairs"] },
  unpaid: { fare: "unpaid_only", stepFree: false },
  "known-hours": { fare: "ticketed", stepFree: false, hours: "require_known" },
};

const fps = 30;
const round = (v: number) => Math.round(v * 1000) / 1000;
const still = { forward: 0, strafe: 0, run: false };

/** One uninterrupted run of the E27 guide. A lift transfer is a controller event, never a swept path. */
export function walkGuide(world: WalkWorld, points: (GuidePoint & { liftCar?: boolean })[]) {
  const first = points[0]!, end = points.at(-1)!, player = new Player(world, first);
  const trace: [number, number, number, number, number][] = [];
  const liftEvents: { frame: number; step: number }[] = [];
  const checkpoints: { frame: number; reachedFrame: number | null; support: "ground" | "in-car" | "missing" | null; step: number; horizontalM: number; verticalM: number }[] = [];
  let arrived = false, frame = 0, escalatorFrames = 0, confirmed = 0;
  const close = (a: { x:number; y:number; z:number }, b: GuidePoint) =>
    Math.hypot(a.x-b.x, a.y-b.y) <= 0.6 && Math.abs(a.z-b.z) <= 0.35;
  const sample = () => trace.push([frame, round(player.x), round(player.y), round(player.z), player.guideIndex - 1]);
  const result = (status: string, next = points[Math.min(player.guideIndex, points.length - 1)]!) => {
    return { status, trace, liftEvents, checkpoints, escalatorFrames, frames: frame,
      stop: status === "arrived" ? null : { nodeId: next.nodeId, x: player.x, y: player.y, z: player.z },
      endErrorM: { horizontal: Math.hypot(player.x - end.x, player.y - end.y), vertical: Math.abs(player.z - end.z) } };
  };
  player.onGuideEvent = e => {
    if (e.type === "arrived") arrived = true;
    else liftEvents.push({ frame, step: player.guideIndex - 2 });
  };
  player.startGuide(points);
  sample();
  if (world.groundAt(first, first.z) === null) return result("no-ground", first);
  const metres = points.slice(1).reduce((s,p,i) => s + Math.hypot(p.x - points[i]!.x, p.y - points[i]!.y, p.z - points[i]!.z), 0);
  const limit = Math.ceil((metres / 0.5 + 60) * fps);
  while (!arrived && frame < limit) {
    const { x, y, z, guideIndex: target } = player;
    frame++;
    player.update(1 / fps, still, player.heading);
    if (player.carriedByEscalator) escalatorFrames++;
    const lift = liftEvents.at(-1);
    const transfer = lift?.frame === frame;
    // The guide can finish the approach and teleport within the same update.
    // Store the actual boarding pose once, including back-to-back transfers.
    if (transfer) {
      const last = trace.at(-1)!;
      if (last[0] === frame-1) last[4] = lift.step;
      else trace.push([frame-1,round(x),round(y),round(z),lift.step]);
    }
    if (frame % 6 === 0 || player.guideIndex !== target || arrived || frame === limit) sample();
    if (!transfer && Math.hypot(player.x - x, player.y - y, player.z - z) > 1) {
      if (trace.at(-1)![0] !== frame) sample();
      return result("jump");
    }
    for (let i = target; i < player.guideIndex; i++) {
      const p = points[i]!;
      const at = p.elevator ? player : { x,y,z };
      checkpoints.push({ frame, reachedFrame: null, support: null, step: i-1, horizontalM: round(Math.hypot(p.x-at.x,p.y-at.y)), verticalM: round(Math.abs(p.z-at.z)) });
    }
    // The guide can switch targets early on stairs. Require the body to reach each
    // accepted point before the next one, including the approach before a lift jumps.
    while (confirmed < checkpoints.length) {
      const p = points[confirmed+1]!;
      const before = !p.elevator && close({x,y,z},p);
      if (!before && ((transfer && !p.elevator) || !close(player,p))) break;
      const body = before ? {x,y,z} : player;
      const cp = checkpoints[confirmed]!;
      // The model has no static floor in the shaft. A car point must be between
      // two transfer events. Both hall approaches and the final landing need ground.
      const inCar = transfer && p.elevator && p.liftCar && points[confirmed+2]?.elevator;
      cp.support = inCar ? "in-car" : world.groundAt(body,body.z) === null ? "missing" : "ground";
      if (cp.support === "missing") return result("no-ground",p);
      cp.reachedFrame = before ? frame-1 : frame;
      confirmed++;
    }
    if (confirmed+1 < checkpoints.length) return result("missed-checkpoint",points[confirmed+1]!);
  }
  if (!arrived) return result("stuck");
  if (!close(player,end)) return result("off-target");
  if (world.groundAt(player,player.z) === null) return result("no-ground");
  return result("arrived");
}

async function input(dir: string, file: string) {
  const bytes = await readFile(join(dir,file));
  return { value: JSON.parse(bytes.toString("utf8")), sha256: createHash("sha256").update(bytes).digest("hex") };
}

/** Use public route permissions even in the private report. Never create a platform tie from proximity. */
export async function replayTrips(station: string, exitId?: string, platformId?: string) {
  if (!["shinjuku","ikebukuro","tokyo","shibuya"].includes(station)) throw new Error("Unknown station");
  const dir = join(repoRoot,"stations",station);
  const [manifest,graph,pois] = await Promise.all(["station.json","graph.json","pois.json"].map(file=>input(join(dir,"gteki"),file)));
  const parsed = parseStationFiles(manifest!.value,graph!.value,pois!.value);
  if (!parsed.ok || parsed.bundle.station.id!==station) throw new Error("Invalid station bundle for "+station);
  const { bundle } = parsed, router = createRouter(bundle);
  const select = (category: Poi["category"], id?: string) => {
    const matches = bundle.pois.filter(p => p.category===category && p.connectorNodeIds.length && (id===undefined || p.id===id));
    if (id!==undefined && !matches.length) throw new Error("No connected "+category+" POI with id "+id);
    return matches;
  };
  const exits = select("exit",exitId), platforms = select("platform",platformId);
  const nodes = new Map(bundle.nodes.map(n=>[n.id,n]));
  const plan = station==="shinjuku" ? await input(join(dir,"data"),"plan.json") : null;
  const layout = plan && buildLayout(bundle,plan.value as Plan);
  const world = layout && new WalkWorld(layout);

  function trip(a: Poi,b: Poi,profile: string) {
    const pair = { from:a.id, to:b.id, profile };
    const route = routeBetween(router,{kind:"poi",poi:a},b,profiles[profile]!);
    if (!route.ok) return { ...pair,status:route.reason,message:route.message,route:null,walk:null };
    if (!world || !layout) return { ...pair,status:"no-scene",message:null,route,walk:null };
    const points = route.nodeIds.map((nodeId,i) => {
      const {x,y}=nodes.get(nodeId)!.position, z=layout.nodeZ.get(nodeId);
      if (z===undefined) throw new Error("No scene height for "+nodeId);
      const incoming=route.steps[i-1], outgoing=route.steps[i], mode=incoming?.mode;
      const liftCar=nodes.get(nodeId)!.kind==="elevator" && incoming?.mode==="elevator" && outgoing?.mode==="elevator" &&
        (incoming.fromFloorId!==incoming.toFloorId || outgoing.fromFloorId!==outgoing.toFloorId);
      return {x,y,z,nodeId,liftCar,elevator:mode==="elevator",escalator:mode==="escalator"};
    });
    const walk = walkGuide(world,points);
    return { ...pair,status:walk.status,message:null,route,walk };
  }
  const trips=exits.flatMap(exit=>platforms.flatMap(platform=>Object.keys(profiles)
    .flatMap(profile=>[trip(exit,platform,profile),trip(platform,exit,profile)])));
  const statusCounts: Record<string,number>={};
  for (const t of trips) statusCounts[t.status]=(statusCounts[t.status]??0)+1;
  const summary={exits:exits.length,platforms:platforms.length,attempts:trips.length,statusCounts};
  const endpoints=[...exits,...platforms].map(p=>({id:p.id,category:p.category,name:p.names.find(n=>n.lang==="ja")?.text??p.id}));
  return {format:"station-trip/1",navigation_use:"NOT_FOR_ROUTING",geometry_status:"UNVERIFIED",routable:false,
    station,version:bundle.station.datasetVersion,origin:bundle.station.origin,
    hashes:{station:manifest!.sha256,graph:graph!.sha256,pois:pois!.sha256,plan:plan?.sha256??null},
    sources:bundle.sources.map(({id,attribution,license,rights})=>({id,attribution,license,rights})),
    floors:Object.fromEntries(bundle.floors.map(f=>[f.id,f.displayNames?.find(n=>n.lang==="ja")?.text??f.id])),
    scene:world?"E27_ANALYTIC_SYMBOLIC":null,fps,profiles,endpoints,summary,trips};
}

async function main(args:string[]) {
  if (args.length!==1 && args.length!==3) throw new Error("replay:trip <station> [exit-poi platform-poi]");
  const report=await replayTrips(args[0]!,args[1],args[2]);
  const store=ensurePrivateStore(),parent=join(store,"out","station-trip");
  await mkdir(parent,{recursive:true});
  await assertPathWithinStore(store,parent);
  const output=await mkdtemp(join(parent,"run-"));
  await writeJson(join(output,"trips.json"),report);
  const page=await readFile(new URL("./station-trip.html",import.meta.url),"utf8");
  await writeFile(join(output,"index.html"),page.replace("/*REPORT*/null",()=>JSON.stringify(report).replaceAll("<","\\u003c")));
  console.log(JSON.stringify({output,...report.summary,navigation_use:report.navigation_use,routable:false}));
}

if (process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) await main(process.argv.slice(2));
