// `?next=1` street walkers (2026-12-16 JST): Exit 1 commuters also walk the authored, PLATEAU-fitted preview pavements
// (the shared Isetan/Marui trunk and both Marui runs). These are preview paths, never observed walks.
import * as THREE from "three";
import type { Edge } from "@gteki/schema";
import { describe, expect, it } from "vitest";
import { buildCrowd, type Lane } from "../../ikebukuro/scene/crowd.ts";
import { loadShinjukuBundle } from "../data/bundle.ts";
import rollout from "../data/depato-rollout.json";
import plan from "../data/plan.json";
import surface from "../data/surface.json";
import { depatoPreviewBundle } from "../scene/depato.ts";
import { protectFareAndAccess } from "../scene/fare-fence.ts";
import { buildLayout, type Plan } from "../scene/layout.ts";
import type { SurfaceData } from "../scene/surface-data.ts";
import { inside, surfaceStreets } from "../scene/surface-street.ts";
import { crowdEdges, EXIT_1_OPENING_WALK, previewStreetCrowd } from "./explorer-crowd.ts";

const EXIT_1 = "n:a06f3d191885497bac197b666c4daef9";
const MAIN = "depato-shinjuku-marui-main-";
const ANNEX = "depato-shinjuku-marui-annex-";
const base = loadShinjukuBundle().bundle;
const preview = depatoPreviewBundle(base);
const nodeById = new Map(base.nodes.map((n) => [n.id, n]));
const nodeZ = (id: string) => {
  const n = nodeById.get(id);
  return n ? n.position.z ?? n.renderZ ?? 0 : 0;
};
const street = previewStreetCrowd(preview, base, nodeZ);
const toRenderer = (x: number, y: number, z: number) => new THREE.Vector3(x, z, -y);
type XY = { x: number; y: number };

describe("shinjuku preview street walkers", () => {
  it("adds the street runs to the preview bundle only and leaves graph and evidence untouched", () => {
    expect(previewStreetCrowd(base, base, nodeZ)).toEqual({ edges: [], lanes: {} });
    const before = JSON.stringify(preview);
    expect(previewStreetCrowd(preview, base, nodeZ)).toEqual(street);
    expect(JSON.stringify(preview)).toBe(before);
    expect(street.edges.map((e) => [e.from, e.to])).toEqual([
      [EXIT_1, `${MAIN}approach-11`],
      [`${MAIN}approach-11`, `${MAIN}street`],
      // Same coordinates as the main run's approach-11: one fork, not two stacked ends.
      [`${MAIN}approach-11`, `${ANNEX}street`],
    ]);
    // The authored Marui street legs only (preview-added walks outside the deferred store interiors).
    const publicIds = new Set(base.edges.map((e) => e.id));
    const authored = new Map(preview.edges.filter((e) => !publicIds.has(e.id) && e.mode === "walk" && !e.attributes?.deferredScene &&
      e.to.startsWith("depato-shinjuku-marui-"))
      .flatMap((e) => e.geometry?.map((p) => [`${p.x},${p.y}`, p.z] as const) ?? []));
    for (const e of street.edges) {
      expect(e.verification).toBe("verified");
      expect(street.lanes[e.id]!.signed).toBe(true);
      expect(street.lanes[e.id]!.left.length).toBe(street.lanes[e.id]!.right.length);
      for (const p of e.geometry) expect(Number.isFinite(p.z)).toBe(true);
      // Exit 1 takes the station's node height; every street point keeps its own authored height, never a stand-in 0.
      expect(e.geometry[0]!.z).toBe(e.from === EXIT_1 ? nodeZ(EXIT_1) : authored.get(`${e.geometry[0]!.x},${e.geometry[0]!.y}`));
      for (const p of e.geometry.slice(1)) expect(p.z).toBe(authored.get(`${p.x},${p.y}`));
    }
  });

  it("starts the street only at a known Exit 1 height: none omits every run, a known street-level 0 is kept", () => {
    // scene.ts passes undefined when a node has neither layout height nor renderZ (its station commuters still take 0 there).
    const exitAt = (z: number | undefined) => (id: string) => id === EXIT_1 ? z : nodeZ(id);
    expect(previewStreetCrowd(preview, base, exitAt(undefined))).toEqual({ edges: [], lanes: {} });
    const level = previewStreetCrowd(preview, base, exitAt(0));
    expect(level.edges.map((e) => e.id)).toEqual(street.edges.map((e) => e.id));
    expect(level.edges[0]!.geometry[0]!.z).toBe(0);
  });

  it("drops a run whose leg is missing, not walkable, unverified, closed, deferred or already in the public graph", () => {
    const legIndex = (from: string, to: string) => preview.edges.findIndex((e) => e.from === from && e.to === to);
    const ends = (from: string, to: string, change: (e: Edge) => Edge | null) => {
      const i = legIndex(from, to);
      expect(i).toBeGreaterThanOrEqual(0);
      const edges = preview.edges.flatMap((e, j) => j !== i ? [e] : [change(e)].filter((x): x is Edge => x !== null));
      return previewStreetCrowd({ ...preview, edges }, base, nodeZ).edges.map((e) => e.to);
    };
    const trunk = [`${MAIN}approach-5`, `${MAIN}approach-6`] as const;
    for (const change of [
      () => null,
      (e: Edge) => ({ ...e, mode: "stairs" as const }),
      (e: Edge) => ({ ...e, verification: "geometry_only" as const }),
      (e: Edge) => ({ ...e, closed: true }),
      (e: Edge) => ({ ...e, attributes: { ...e.attributes, deferredScene: true } }),
      // A leg without an authored height is dropped, not walked at street 0.
      (e: Edge) => ({ ...e, geometry: [e.geometry![0]!, { ...e.geometry![1]!, z: null }] }),
    ]) {
      // Without the trunk, the Marui runs would start mid-pavement: nothing is kept.
      expect(ends(...trunk, change)).toEqual([]);
    }
    const publicLeg = preview.edges[legIndex(...trunk)]!;
    expect(previewStreetCrowd(preview, { ...base, edges: [...base.edges, publicLeg] }, nodeZ).edges).toEqual([]);
    // A broken branch leaves the trunk and the other branch.
    expect(ends(`${ANNEX}approach-14`, `${ANNEX}approach-15`, (e) => ({ ...e, verification: "geometry_only" })))
      .toEqual([`${MAIN}approach-11`, `${MAIN}street`]);
  });

  it("walks the authored Isetan/Marui pavements once and none of the asphalt approaches", () => {
    const kept = street.edges.flatMap((e) => e.geometry.slice(1).map((b, i) => [e.geometry[i]!, b] as const));
    const key = ([a, b]: readonly [XY, XY]) => [a, b].map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).sort().join(">");
    expect(new Set(kept.map(key)).size).toBe(kept.length);
    const distance = (p: XY, [a, b]: readonly [XY, XY]) => {
      const dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy;
      const t = l ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l)) : 0;
      return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
    };
    const near = (p: XY, m: number) => kept.some((leg) => distance(p, leg) <= m);
    // Every other Isetan/Marui street leg lies on a kept one, so no second lane walks beside it.
    const family = /^depato-(isetan-shinjuku-(main|mens)|shinjuku-marui-(main|annex))-/;
    const legs = preview.edges.filter((e) => family.test(e.to) && !e.attributes?.deferredScene);
    expect(legs.length).toBeGreaterThan(kept.length);
    for (const e of legs) for (const p of e.geometry!) expect(near(p, 0.3), `${e.id} beside the kept runs`).toBe(true);
    // No walker runs along the approaches that cross asphalt. Lumine Est is checked from its south run only,
    // because its first legs share the trunk's pavement.
    for (const row of rollout.stores) {
      if (/isetan|marui/.test(row.id)) continue;
      const own = row.id === "lumine-est-shinjuku" ? row.streetApproach.waypoints.slice(12) : row.streetApproach.waypoints;
      for (const [x, , z] of own) expect(near({ x: x!, y: -z! }, 2.5), `${row.id} waypoint ${x},${z}`).toBe(false);
    }
  });

  it("keeps every lane off the preview asphalt and PLATEAU buildings, on the approach support", { timeout: 120_000 }, () => {
    const layout = buildLayout(base, plan as Plan);
    protectFareAndAccess(layout, plan as Plan, base);
    const asphalt = surfaceStreets(surface as SurfaceData, layout, base, true).asphalt;
    const buildings = surface.buildings.map((b) => b.rings);
    // depato.ts mounts a 1.8 m half-width walkable strip along each authored approach.
    const supports = rollout.stores.map((row) => {
      const exit = nodeById.get(row.streetApproach.exitNode)!.position;
      return [{ x: exit.x, y: exit.y }, ...row.streetApproach.waypoints.map(([x, , z]) => ({ x: x!, y: -z! }))];
    });
    const onSupport = (p: XY) => supports.some((pts) => pts.slice(1).some((b, i) => {
      const a = pts[i]!, dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy;
      const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l));
      return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy) <= 1.8;
    }));
    // The crowd's own lane rule: one bin index from the horizontal distance walked, capped by the left array.
    const offLane = (laneOf: (id: string) => Lane) => street.edges.flatMap((e) => {
      const lane = laneOf(e.id), bad: string[] = [];
      let along = 0;
      for (let i = 1; i < e.geometry.length; i++) {
        const a = e.geometry[i - 1]!, b = e.geometry[i]!, length = Math.hypot(b.x - a.x, b.y - a.y);
        const ux = (b.x - a.x) / length, uy = (b.y - a.y) / length;
        for (let s = 0; s <= length; s += 0.25) {
          const k = Math.min(lane.left.length - 1, Math.floor((along + s) / lane.stepM));
          for (const [side, w] of [[1, lane.left[k]!], [-1, lane.right[k]!]] as const) {
            for (const t of [0, w / 2, w]) {
              const p = { x: a.x + ux * s - side * uy * t, y: a.y + uy * s + side * ux * t };
              if (inside(p, asphalt) || inside(p, buildings) || !onSupport(p)) bad.push(`${e.id} ${p.x.toFixed(1)},${p.y.toFixed(1)}`);
            }
          }
        }
        along += length;
      }
      return bad;
    });
    expect(offLane((id) => street.lanes[id]!)).toEqual([]);
    // The check bites: the station's default 0.8 m walk lane would put shoulders on asphalt or into facades here.
    expect(offLane(() => ({ stepM: 1000, left: [0.8], right: [0.8] })).length).toBeGreaterThan(0);
  });

  it("keeps each walker's centre 0.2 m inside both measured sides and eases it between lane steps", () => {
    // Every street leg with its own horizontal start along the run (ENU metres), and left/right of travel from the first node.
    const segments = street.edges.flatMap((e) => {
      let along = 0;
      return e.geometry.slice(1).map((b, i) => {
        const a = e.geometry[i]!, length = Math.hypot(b.x - a.x, b.y - a.y);
        const leg = { id: e.id, key: `${e.id}#${i}`, a, ux: (b.x - a.x) / length, uy: (b.y - a.y) / length, length, along };
        along += length;
        return leg;
      });
    });
    // Street runs alone, so every drawn person walks one of them. Low tier: a crowd_low matrix stands at the feet.
    const walk = (lanes: Record<string, Lane>) => {
      const crowd = buildCrowd(THREE, street.edges, toRenderer, 80, new THREE.Texture(), lanes, undefined, [], undefined, [], false, 7);
      try {
        const people = crowd.group.getObjectByName("crowd_low") as THREE.InstancedMesh;
        const m = new THREE.Matrix4(), feet = new THREE.Vector3();
        const last = new Map<number, { key: string; along: number; across: number; delta: number }>();
        let outside = 0, worst = 0, lateral = 0, samples = 0;
        for (let frame = 1; frame <= 1800; frame++) {
          crowd.update(1 / 60, frame / 60);
          for (let i = 0; i < people.count; i++) {
            people.getMatrixAt(i, m);
            feet.setFromMatrixPosition(m);
            const p = { x: feet.x, y: -feet.z };
            // Only a person within reach (1.3 m) of exactly one leg, 1.5 m clear of its ends: corners and the Marui fork are skipped.
            const near = m.determinant() === 0 ? [] : segments.flatMap((leg) => {
              const dx = p.x - leg.a.x, dy = p.y - leg.a.y;
              const t = dx * leg.ux + dy * leg.uy, tc = Math.max(0, Math.min(leg.length, t));
              return Math.hypot(dx - tc * leg.ux, dy - tc * leg.uy) <= 1.3 ? [{ leg, t, across: dy * leg.ux - dx * leg.uy }] : [];
            });
            if (near.length !== 1 || near[0]!.t < 1.5 || near[0]!.t > near[0]!.leg.length - 1.5) {
              last.delete(i);
              continue;
            }
            const { leg, t, across } = near[0]!;
            const lane = street.lanes[leg.id]!, along = leg.along + t;
            const k = Math.min(lane.left.length - 1, Math.floor(along / lane.stepM));
            const over = Math.max(across - (lane.left[k]! - 0.2), -(lane.right[k]! - 0.2) - across);
            samples++;
            if (over > 0.005) outside++;
            worst = Math.max(worst, over);
            // Lateral step between frames on the same leg, walking on in one direction (no turn-back, block or re-entry).
            const before = last.get(i), delta = before ? along - before.along : 0;
            if (before && before.key === leg.key && Math.abs(delta) > 0.003 && Math.abs(delta) < 0.1 &&
                Math.sign(delta) === Math.sign(before.delta)) lateral = Math.max(lateral, Math.abs(across - before.across));
            last.set(i, { key: leg.key, along, across, delta });
          }
        }
        return { outside, worst, lateral, samples };
      } finally {
        crowd.dispose();
      }
    };
    const signed = walk(street.lanes);
    console.info(`Shinjuku ?next=1 street lanes, 80: ${signed.samples} samples, ${signed.outside} outside, worst ${signed.worst.toFixed(3)} m, lateral step ${signed.lateral.toFixed(3)} m`);
    expect(signed.samples).toBeGreaterThan(10_000);
    expect(signed.outside).toBe(0);
    // Walking pace eases the bounds by under 1 cm a frame; a sidestep around a blocker moves at most 0.05 m.
    expect(signed.lateral).toBeLessThanOrEqual(0.15);
    // The check bites: the unsigned rule (each side floored at 0, then cut at the step) lets shoulders past a narrow side
    // and snaps walkers sideways where a step narrows.
    const unsigned = walk(Object.fromEntries(Object.entries(street.lanes).map(([id, { stepM, left, right }]) => [id, { stepM, left, right }])));
    expect(unsigned.outside).toBeGreaterThan(0);
    expect(unsigned.lateral).toBeGreaterThan(0.15);
  }, 60_000);

  it.each((["morning", "midday", "evening"] as const).flatMap((band) => [80, 150].map((count) => [count, band] as const)))(
    "seed 7, %i %s: street runs leave the station's seeded start, opening walker included, as it was", (count, band) => {
      const station = crowdEdges(base, nodeZ);
      const start = (edges: typeof station.edges, lanes: Record<string, Lane>) => {
        const crowd = buildCrowd(THREE, edges, toRenderer, count, new THREE.Texture(), lanes, band, [], undefined, [], true, 7,
          undefined, EXIT_1_OPENING_WALK);
        try {
          crowd.update(0, 0); // places everyone; no step taken
          return (crowd.group.children as THREE.InstancedMesh[]).map((mesh) =>
            ({ name: mesh.name, count: mesh.count, matrices: Array.from(mesh.instanceMatrix?.array ?? []) }));
        } finally {
          crowd.dispose();
        }
      };
      const before = start(station.edges, station.lanes);
      const after = start([...station.edges, ...street.edges], { ...station.lanes, ...street.lanes });
      // No added instances, and every station commuter (the held Exit 1 walker among them) stands where it stood.
      expect(after.map(({ name, count: n }) => [name, n])).toEqual(before.map(({ name, count: n }) => [name, n]));
      expect(before.some((mesh) => mesh.matrices.some((v, i) => i % 16 === 12 && v !== 0))).toBe(true);
      expect(after.map((mesh, i) => mesh.matrices.filter((v, j) => v !== before[i]!.matrices[j]).length)).toEqual(before.map(() => 0));
    }, 60_000);

  it("seed 7, 80 evening: the opening hold takes the same single commuter out of the Exit 1 corridor with street runs", () => {
    const station = crowdEdges(base, nodeZ);
    const camera = new THREE.PerspectiveCamera(76, 412 / 839, 0.05, 100);
    camera.position.set(-60.14, 1.61, -214.42);
    camera.lookAt(-59.9, 0.3, -211.96);
    const cat = new THREE.Vector3(-59.9, 0.3, -211.96);
    const run = (edges: typeof station.edges, lanes: Record<string, Lane>, hold: boolean) => {
      const crowd = buildCrowd(THREE, edges, toRenderer, 80, new THREE.Texture(), lanes, "evening", [], undefined, [], true, 7,
        undefined, EXIT_1_OPENING_WALK);
      try {
        const people = crowd.group.getObjectByName("crowd_low") as THREE.InstancedMesh;
        crowd.setCameraFocus(null, 0, 0, null, { camera, floorY: 0 }, cat);
        for (let frame = 0; frame < 45; frame++) crowd.update(1 / 60, frame / 60, camera.position);
        if (hold) crowd.holdOpeningWalk();
        crowd.setCameraFocus(null, 0, 0, null, null, cat);
        const m = new THREE.Matrix4();
        const drawn: boolean[][] = [];
        let corridorFrames = 0;
        for (let frame = 0; frame <= 450; frame++) {
          if (frame > 0) crowd.update(1 / 60, (45 + frame) / 60, camera.position);
          const now: boolean[] = [];
          let inCorridor = false;
          for (let i = 0; i < people.count; i++) {
            people.getMatrixAt(i, m);
            now.push(m.determinant() !== 0);
            if (now[i] && EXIT_1_OPENING_WALK.inCorridor({ x: m.elements[12]!, z: m.elements[14]! })) inCorridor = true;
          }
          if (frame <= 360 && inCorridor) corridorFrames++;
          drawn.push(now);
        }
        return { corridorFrames, drawn };
      } finally {
        crowd.dispose();
      }
    };
    const singled = (edges: typeof station.edges, lanes: Record<string, Lane>) => {
      const free = run(edges, lanes, false), held = run(edges, lanes, true);
      // The hold changes only the opening walker's drawing (everyone walks the same either way): whoever is drawn
      // differently in any frame after the release is that walker.
      const walker = free.drawn[0]!.flatMap((_, i) => free.drawn.some((frame, f) => f > 0 && frame[i] !== held.drawn[f]![i]) ? [i] : []);
      const back = held.drawn.findIndex((frame, f) => f > 1 && walker.every((i) => frame[i]));
      return { walker, back, corridorFrames: held.corridorFrames, freeCorridorFrames: free.corridorFrames };
    };
    const before = singled(station.edges, station.lanes);
    const after = singled([...station.edges, ...street.edges], { ...station.lanes, ...street.lanes });
    console.info(`Shinjuku ?next=1 opening walker, 80 evening: station ${JSON.stringify(before)}, with streets ${JSON.stringify(after)}`);
    expect(before.walker).toHaveLength(1);
    expect(before.back).toBeGreaterThan(0);
    // One commuter, the same one, held until the same frame; the corridor stays clear while it is held.
    expect({ walker: after.walker, back: after.back, corridorFrames: after.corridorFrames })
      .toEqual({ walker: before.walker, back: before.back, corridorFrames: 0 });
    // The hold does the clearing: unheld, someone is drawn in the corridor.
    expect(after.freeCorridorFrames).toBeGreaterThan(0);
  }, 60_000);

  it.each([80, 150])("seed 7: %i commuters bring moving people both ways along the Lumine Est walk in steady draws", (count) => {
    const station = crowdEdges(base, nodeZ);
    // As the scene builds it: the Exit 1 opening walk (and its station-only seeded start) comes with the street runs.
    const reference = buildCrowd(THREE, station.edges, toRenderer, count, new THREE.Texture(), station.lanes, "evening", [], undefined, [], true, 7,
      undefined, EXIT_1_OPENING_WALK);
    const draws = reference.group.children.map((m) => [m.name, (m as THREE.InstancedMesh).count]);
    reference.dispose();
    const crowd = buildCrowd(THREE, [...station.edges, ...street.edges], toRenderer, count, new THREE.Texture(),
      { ...station.lanes, ...street.lanes }, "evening", [], undefined, [], true, 7, undefined, EXIT_1_OPENING_WALK);
    try {
      const meshes = crowd.group.children as THREE.InstancedMesh[];
      expect(meshes.map((m) => [m.name, m.count])).toEqual(draws);
      const people = meshes.find((m) => m.name === "crowd_low" || m.name === "crowd_torso")!;
      // Standing on the Lumine Est walk between its approach-8 and approach-9, looking east along it.
      const est = rollout.stores.find((row) => row.id === "lumine-est-shinjuku")!.streetApproach.waypoints;
      const [ax, , az] = est[8]!, [bx, , bz] = est[9]!;
      const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.05, 500);
      camera.position.set((ax! + bx!) / 2, 1.6, (az! + bz!) / 2);
      camera.lookAt(bx!, 1.2, bz!);
      camera.updateMatrixWorld(true);
      const m = new THREE.Matrix4();
      const feet = () => Array.from({ length: people.count }, (_, i) => {
        people.getMatrixAt(i, m);
        return m.determinant() === 0 ? null : new THREE.Vector3().setFromMatrixPosition(m);
      });
      const onStreet = (p: THREE.Vector3 | null): p is THREE.Vector3 => !!p && p.y > -1 && p.distanceTo(camera.position) < 30;
      let last = feet(), earlier = last, nearNow = 0, minGap = Infinity, maxJump = 0;
      const east = new Set<number>(), west = new Set<number>();
      for (let frame = 1; frame <= 1200; frame++) {
        people.onBeforeRender(null as never, null as never, camera, null as never, null as never, null as never);
        crowd.update(1 / 60, frame / 60, camera.position);
        expect(meshes.map((mesh) => mesh.count)).toEqual(draws.map(([, n]) => n));
        const now = feet();
        // No near pop: a person drawn in consecutive frames near the camera only walks.
        now.forEach((p, i) => {
          const q = last[i];
          if (p && q && p.distanceTo(camera.position) < 20) maxJump = Math.max(maxJump, p.distanceTo(q));
        });
        last = now;
        if (frame % 30) continue;
        if (frame < 600) {
          earlier = now;
          continue;
        }
        const near = now.filter(onStreet);
        for (let i = 0; i < near.length; i++) for (let j = i + 1; j < near.length; j++) minGap = Math.min(minGap, near[i]!.distanceTo(near[j]!));
        now.forEach((p, i) => {
          const q = earlier[i];
          if (!onStreet(p) || !q || p.distanceTo(q) < 0.3 || p.distanceTo(q) > 1.5) return;
          (p.x > q.x ? east : west).add(i);
        });
        earlier = now;
        nearNow = near.length;
      }
      console.info(`Shinjuku ?next=1 street seed 7, ${count}: ${nearNow} near, ${east.size} east / ${west.size} west, gap ${minGap.toFixed(2)} m, jump ${maxJump.toFixed(3)} m`);
      expect(nearNow).toBeGreaterThanOrEqual(8);
      expect(east.size).toBeGreaterThan(0);
      expect(west.size).toBeGreaterThan(0);
      expect(minGap).toBeGreaterThanOrEqual(0.45);
      expect(maxJump).toBeLessThan(0.5);
    } finally {
      crowd.dispose();
    }
  }, 60_000);

  it.each([80, 150])("seed 7, %i evening: a guide walking from Exit 1 toward Lumine Est at 3.4 m/s meets people already ahead, both ways", (count) => {
    // GPU blind spot (2026-12-16 JST): walking this guide without stopping, the long straight from 155 m to 237 m showed nobody
    // ahead, since out-of-view arrivals on a straight can only land behind a moving camera.
    const station = crowdEdges(base, nodeZ);
    const reference = buildCrowd(THREE, station.edges, toRenderer, count, new THREE.Texture(), station.lanes, "evening", [], undefined, [], true, 7,
      undefined, EXIT_1_OPENING_WALK);
    const draws = reference.group.children.map((m) => [m.name, (m as THREE.InstancedMesh).count]);
    reference.dispose();
    const crowd = buildCrowd(THREE, [...station.edges, ...street.edges], toRenderer, count, new THREE.Texture(),
      { ...station.lanes, ...street.lanes }, "evening", [], undefined, [], true, 7, undefined, EXIT_1_OPENING_WALK);
    try {
      const meshes = crowd.group.children as THREE.InstancedMesh[];
      expect(meshes.map((m) => [m.name, m.count])).toEqual(draws);
      const people = meshes.find((m) => m.name === "crowd_low" || m.name === "crowd_torso")!;
      // Low tier draws a matrix at the feet, high tier at the chest: test the body's middle against the view.
      const bodyLift = people.name === "crowd_low" ? 0.9 : 0;
      // The guide's line: Exit 1, then the Lumine Est street approach, whose legs run beside the shared trunk up to approach-11.
      const exit = nodeById.get(EXIT_1)!.position;
      const route = [new THREE.Vector3(exit.x, 0, -exit.y), ...rollout.stores.find((row) => row.id === "lumine-est-shinjuku")!
        .streetApproach.waypoints.map(([x, , z]) => new THREE.Vector3(x!, 0, z!))];
      const cum = route.map(() => 0);
      for (let i = 1; i < route.length; i++) cum[i] = cum[i - 1]! + route[i]!.distanceTo(route[i - 1]!);
      const onRoute = (d: number, out: THREE.Vector3) => {
        let i = 1;
        while (i < route.length - 1 && cum[i]! < d) i++;
        return out.lerpVectors(route[i - 1]!, route[i]!, Math.min(1, Math.max(0, (d - cum[i - 1]!) / (cum[i]! - cum[i - 1]!))));
      };
      // The 155 m point is within a few metres of where the GPU run stood, camera (72.54, 0.97, -248.83).
      expect(onRoute(155, new THREE.Vector3()).distanceTo(new THREE.Vector3(72.54, 0, -248.83))).toBeLessThan(3);
      const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.05, 2000);
      const look = new THREE.Vector3(), body = new THREE.Vector3(), forward = new THREE.Vector3();
      const frustum = new THREE.Frustum(), viewProj = new THREE.Matrix4(), m = new THREE.Matrix4();
      const feet = () => Array.from({ length: people.count }, (_, i) => {
        people.getMatrixAt(i, m);
        return m.determinant() === 0 ? null : new THREE.Vector3().setFromMatrixPosition(m);
      });
      // Drawn, on the street, 3-40 m away and inside the camera's view.
      const seen = (p: THREE.Vector3) => {
        const h = Math.hypot(p.x - camera.position.x, p.z - camera.position.z);
        return p.y > -1 && h >= 3 && h <= 40 && frustum.containsPoint(body.set(p.x, p.y + bodyLift, p.z));
      };
      const OPENING_S = 3, SPEED = 3.4, FPS = 60, END_M = 240, STREET_M = 51, BLIND = [155, 237] as const;
      let last = feet(), pops = 0, maxJump = 0, samples = 0, aheadSamples = 0;
      const recent: (THREE.Vector3 | null)[][] = [];
      const ahead = new Set<number>(), sameWay = new Set<number>(), oncoming = new Set<number>(), oncomingBlind = new Set<number>();
      for (let frame = 1; frame <= Math.ceil((OPENING_S + END_M / SPEED) * FPS); frame++) {
        const t = frame / FPS, walked = Math.max(0, t - OPENING_S) * SPEED;
        if (t < OPENING_S) {
          // The opening at Exit 1, looking back into the station (the opening-hold camera above), before the guide starts.
          camera.position.set(-60.14, 1.61, -214.42);
          camera.lookAt(-59.9, 0.3, -211.96);
        } else {
          onRoute(walked, camera.position).setY(0.97);
          camera.lookAt(onRoute(walked + 10, look).setY(0.9));
        }
        camera.updateMatrixWorld(true);
        frustum.setFromProjectionMatrix(viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
        people.onBeforeRender(null as never, null as never, camera, null as never, null as never, null as never);
        crowd.update(1 / FPS, t, camera.position);
        expect(meshes.map((mesh) => mesh.count)).toEqual(draws.map(([, n]) => n));
        const now = feet();
        now.forEach((p, i) => {
          const q = last[i];
          // No one appears in view: whoever is placed or moved stays hidden until a frame shows the spot out of view.
          if (p && !q && seen(p)) pops++;
          // No teleport near the camera along the straight: from 155 m on, the trunk's last corners are over 30 m behind.
          if (p && q && walked >= BLIND[0] && p.y > -1 && p.distanceTo(camera.position) < 30) maxJump = Math.max(maxJump, p.distanceTo(q));
        });
        last = now;
        if (frame % 15) continue;
        recent.push(now);
        if (recent.length > 3) recent.shift();
        if (walked < STREET_M || recent.length < 3) continue;
        // Out on the street, past the Exit 1 frontage: who is in view ahead, and which way they walk (0.5 s earlier).
        const before = recent[0]!, blind = walked >= BLIND[0] && walked <= BLIND[1];
        camera.getWorldDirection(forward).setY(0).normalize();
        let any = false;
        now.forEach((p, i) => {
          if (!p || !seen(p)) return;
          any = true;
          if (blind) ahead.add(i);
          const q = before[i];
          if (!q || p.distanceTo(q) > 1.5) return;
          const along = (p.x - q.x) * forward.x + (p.z - q.z) * forward.z;
          if (along > 0.25) sameWay.add(i);
          if (along < -0.25) {
            oncoming.add(i);
            if (blind) oncomingBlind.add(i);
          }
        });
        if (blind) {
          samples++;
          if (any) aheadSamples++;
        }
      }
      console.info(`Shinjuku ?next=1 Exit 1 → Lumine Est guide, seed 7, ${count}: someone ahead in ${aheadSamples}/${samples} samples of ` +
        `${BLIND[0]}-${BLIND[1]} m, ${ahead.size} people (${oncomingBlind.size} oncoming); street ${sameWay.size} same way / ` +
        `${oncoming.size} oncoming; ${pops} pops, jump ${maxJump.toFixed(3)} m`);
      // 82 m at 3.4 m/s, four samples a second.
      expect(samples).toBeGreaterThan(90);
      expect(pops).toBe(0);
      expect(maxJump).toBeLessThan(0.5);
      // Before this change: nobody ahead in the whole stretch.
      expect(aheadSamples / samples).toBeGreaterThanOrEqual(0.2);
      expect(oncomingBlind.size).toBeGreaterThan(0);
      expect(sameWay.size).toBeGreaterThan(0);
      expect(oncoming.size).toBeGreaterThan(0);
    } finally {
      crowd.dispose();
    }
  }, 180_000);
});
