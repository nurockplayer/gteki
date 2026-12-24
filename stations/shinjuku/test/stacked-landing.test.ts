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
