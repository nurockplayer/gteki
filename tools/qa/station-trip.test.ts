// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

import { describe, expect, it } from "vitest";
import { replayTrips, walkGuide } from "./station-trip.ts";
import { WalkWorld, type Layout } from "../../stations/shinjuku/scene/layout.ts";

describe("entrance to platform replay", () => {
  it("runs each direction through the real E27 guide and keeps unknown hours and fare exclusions", async () => {
    const report = await replayTrips("shinjuku", "poi:exit:1", "poi:platform:oedo");
    const regular = report.trips.filter(t => t.profile === "regular");
    expect(regular.map(t => t.from)).toEqual(["poi:exit:1", "poi:platform:oedo"]);
    for (const t of regular) {
      expect(t.status).toBe("arrived");
      expect(t.route?.unknowns.map(u => u.kind)).toContain("hours");
      expect(t.route?.crossesFareBoundary).toBe(true);
      expect(t.walk!.trace.length).toBeGreaterThan(10);
      expect(t.walk!.checkpoints).toHaveLength(t.route!.steps.length);
      expect(t.walk!.checkpoints.every(cp => cp.reachedFrame !== null)).toBe(true);
      expect(t.walk!.endErrorM.vertical).toBeLessThanOrEqual(0.35);
      expect(t.walk!.endErrorM.horizontal).toBeLessThanOrEqual(0.6);
    }
    for (const profile of ["unpaid", "known-hours"]) {
      expect(report.trips.filter(t => t.profile === profile).map(t => t.status)).toEqual(["no_path", "no_path"]);
    }
    expect(report).toMatchObject({ navigation_use: "NOT_FOR_ROUTING", routable: false });
  }, 60_000);

  it("does not substitute an unconnected POI or route on geometry-only edges", async () => {
    const ike = await replayTrips("ikebukuro");
    expect(ike.summary.platforms).toBe(0);
    expect(ike.trips).toEqual([]);
    const tokyo = await replayTrips("tokyo");
    expect(tokyo.trips.length).toBeGreaterThan(0);
    expect(tokyo.trips.every(t => t.status === "no_path" && t.walk === null)).toBe(true);
  });

  it("identifies an obstructed approach without restarting at the next node", () => {
    const layout = { levels: [], pads: [], runs: [], runWalls: [], linkStrips: [], streetPads: [] } as unknown as Layout;
    const world = new WalkWorld(layout);
    world.addSlab({ spaceId: "start", category: "walkway", fare: "free", z: 0,
      rings: [[{x:-2,y:-1},{x:1,y:-1},{x:1,y:1},{x:-2,y:1}]] });
    const walk = walkGuide(world, [{nodeId:"a",x:0,y:0,z:0},{nodeId:"b",x:5,y:0,z:0},{nodeId:"c",x:5,y:0,z:3,elevator:true}]);
    expect(walk.status).toBe("stuck");
    expect(walk.stop?.nodeId).toBe("b");
    expect(walk.liftEvents).toHaveLength(0);
  });

  it("does not accept a skipped mezzanine even when the end of the guide is on the right floor", () => {
    const layout = { levels: [], pads: [], runs: [], runWalls: [], linkStrips: [], streetPads: [] } as unknown as Layout;
    const world = new WalkWorld(layout);
    world.addSlab({ spaceId: "ground", category: "walkway", fare: "free", z: 0,
      rings: [[{x:-2,y:-2},{x:7,y:-2},{x:7,y:2},{x:-2,y:2}]] });
    const walk = walkGuide(world, [{nodeId:"a",x:0,y:0,z:0},{nodeId:"b",x:2,y:0,z:3},{nodeId:"c",x:5,y:0,z:0}]);
    expect(walk.status).toBe("missed-checkpoint");
    expect(walk.stop?.nodeId).toBe("b");
  });

  it("distinguishes consecutive in-car transfers from unsupported lift landings", () => {
    const layout = { levels: [], pads: [], runs: [], runWalls: [], linkStrips: [], streetPads: [] } as unknown as Layout;
    const world = new WalkWorld(layout);
    for (const [x,z] of [[0,0],[5,3]] as const) {
      world.addSlab({ spaceId: "landing"+z, category: "walkway", fare: "free", z,
        rings: [[{x:x-1,y:-1},{x:x+1,y:-1},{x:x+1,y:1},{x:x-1,y:1}]] });
    }
    const points = [{nodeId:"a",x:0,y:0,z:0},{nodeId:"b",x:2,y:0,z:0,elevator:true,liftCar:true},
      {nodeId:"c",x:2,y:0,z:3,elevator:true,liftCar:true},{nodeId:"d",x:5,y:0,z:3,elevator:true}];
    const w = walkGuide(world,points);
    expect(w.status).toBe("arrived");
    expect(w.checkpoints.map(c=>c.support)).toEqual(["in-car","in-car","ground"]);
    const approach = walkGuide(world,[{nodeId:"approach",x:-0.8,y:0,z:0},...points]);
    const boarding = approach.liftEvents[0]!;
    expect(boarding.frame-1).toBe(approach.checkpoints[0]!.reachedFrame);
    for (const { frame, step } of approach.liftEvents) {
      const before = approach.trace.filter(p=>p[0]===frame-1);
      expect(before).toHaveLength(1);
      expect(before[0]![4]).toBe(step);
    }
    expect(walkGuide(world,points.slice(0,-1)).status).toBe("no-ground");
    expect(walkGuide(world,points.map(p=>({...p,liftCar:false}))).status).toBe("no-ground");
  });
});
