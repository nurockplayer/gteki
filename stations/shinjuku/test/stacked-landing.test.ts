import { expect, it } from "vitest";
import polygonClipping from "polygon-clipping";
import { loadShinjukuBundle } from "../data/bundle.ts";
import planJson from "../data/plan.json" with { type: "json" };
import { buildLayout, pointInRings, type Plan, type XY } from "../scene/layout.ts";

// #2258: Exit 2's -1.68 m switchback landing sits over the -6.24 m landing of the switchback below it. No wall that
// reaches into the upper landing's head band may hang above its floor or stand inside it as a loose fin.
it("keeps every wall at Exit 2's upper landing standing on its floor and on its edge", () => {
  const { bundle } = loadShinjukuBundle();
  const layout = buildLayout(bundle, planJson as unknown as Plan, { pitchedCeilings: true });
  const edges = ["e:82c9a2c2cd704a348fbeb423d07cb125", "e:636c6fc9d3ca4ba19cb9c690274a7943", "e:0564105d1e914395848a2b09c12368c5"];
  const slabs = [...layout.pads, ...layout.linkStrips].filter((s) => edges.some((id) => s.spaceId.includes(id)) && Math.abs(s.z + 1.68) < 0.01);
  expect(slabs.length).toBeGreaterThanOrEqual(3);
  const z = slabs[0]!.z;
  const polygons = slabs.map((s) => s.rings.map((r) => r.map((p) => [p.x, p.y] as [number, number])));
  const landing = polygonClipping.union(polygons[0]!, ...polygons.slice(1)).map((poly) => poly.map((r) => r.map(([x, y]) => ({ x: x!, y: y! }))));
  const toEdge = (p: XY) => Math.min(...landing.flat().flatMap((ring) => ring.slice(1).map((b, i) => {
    const a = ring[i]!, dx = b.x - a.x, dy = b.y - a.y, t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(a.x + dx * t - p.x, a.y + dy * t - p.y);
  })));
  const bad: string[] = [];
  for (const lv of layout.levels) for (const w of lv.walls) {
    const profile = w.profile ?? { bottomA: w.zMin, bottomB: w.zMin, topA: w.zMax, topB: w.zMax };
    for (const t of [0.1, 0.5, 0.9]) {
      const p = { x: w.a.x + (w.b.x - w.a.x) * t, y: w.a.y + (w.b.y - w.a.y) * t };
      const bottom = profile.bottomA + (profile.bottomB - profile.bottomA) * t, top = profile.topA + (profile.topB - profile.topA) * t;
      // Only walls that reach into the landing's head band, at or inside its edge.
      if (top <= z + 0.05 || bottom >= -0.18 || (!landing.some((rings) => pointInRings(p, rings)) && toEdge(p) > 0.02)) continue;
      const where = `${lv.label} (${p.x.toFixed(2)}, ${p.y.toFixed(2)}) ${bottom.toFixed(2)}..${top.toFixed(2)}`;
      if (bottom > z + 0.01) bad.push(`hangs above the floor: ${where}`);
      if (toEdge(p) > 0.02) bad.push(`stands inside the landing: ${where}`);
    }
  }
  expect(bad).toEqual([]);
}, 15_000); // Rebuilding the complete station layout took over 5 s on hosted CI (#2295).

// #2258: the end walls of the switchback below used to stand on the treads of the flights that leave the upper landing.
it("keeps every wall that crosses Exit 2's upper flights off their treads", () => {
  const { bundle } = loadShinjukuBundle();
  const layout = buildLayout(bundle, planJson as unknown as Plan, { pitchedCeilings: true });
  const edges = ["e:82c9a2c2cd704a348fbeb423d07cb125", "e:636c6fc9d3ca4ba19cb9c690274a7943", "e:0564105d1e914395848a2b09c12368c5"];
  // The landing's own edge beside each flight mouth: the two faces of the pier the art director accepted. They stay.
  const piers = [[{ x: -48.75, y: 145.78 }, { x: -48.36, y: 144.83 }], [{ x: -49.91, y: 148.08 }, { x: -48.91, y: 145.71 }]] as const;
  const near = (p: XY, q: XY) => Math.hypot(p.x - q.x, p.y - q.y) < 0.02;
  const bad: string[] = [];
  for (const id of edges) {
    const edge = bundle.edges.find((e) => e.id === id)!, run = layout.runs.find((r) => r.edgeId === id);
    const [a, b] = run ? [run.a, run.b] : [edge.from, edge.to].map((n) => ({ ...bundle.nodes.find((q) => q.id === n)!.position, z: layout.nodeZ.get(n)! }));
    const L = Math.hypot(b!.x - a!.x, b!.y - a!.y), u = { x: (b!.x - a!.x) / L, y: (b!.y - a!.y) / L };
    const along = (p: XY) => (p.x - a!.x) * u.x + (p.y - a!.y) * u.y, across = (p: XY) => (p.y - a!.y) * u.x - (p.x - a!.x) * u.y;
    // The flat link's floor is its own slab; a wall on that slab's edge bounds it.
    const floors = layout.linkStrips.filter((s) => s.spaceId.includes(id));
    const walkable = (p: XY) => run ? Math.abs(across(p)) <= run.width / 2
      : [[0, 0], [0.02, 0], [-0.02, 0], [0, 0.02], [0, -0.02]].every(([x, y]) => floors.some((s) => pointInRings({ x: p.x + x!, y: p.y + y! }, s.rings)));
    expect(run ?? floors[0]).toBeDefined();
    for (const lv of layout.levels) for (const w of lv.walls) {
      // Side walls run along the flight.
      if (Math.abs(along(w.b) - along(w.a)) > Math.abs(across(w.b) - across(w.a))) continue;
      if (piers.some(([p, q]) => near(w.a, p) && near(w.b, q))) continue;
      const topA = w.profile?.topA ?? w.zMax, topB = w.profile?.topB ?? w.zMax;
      for (let i = 0; i <= 100; i++) {
        const t = i / 100, p = { x: w.a.x + (w.b.x - w.a.x) * t, y: w.a.y + (w.b.y - w.a.y) * t }, s = along(p);
        if (s < 0 || s > L || !walkable(p)) continue;
        const top = topA + (topB - topA) * t - (a!.z + (b!.z - a!.z) * s / L);
        if (top <= 0.05 || top >= 2) continue;
        bad.push(`${id.slice(0, 6)} ${s.toFixed(2)} m along, ${across(p).toFixed(2)} m across: top ${top.toFixed(2)} m above the tread`);
        break;
      }
    }
  }
  expect(bad).toEqual([]);
}, 15_000);
