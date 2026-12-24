import * as THREE from "three";
import { expect, it, vi } from "vitest";
import { loadShinjukuBundle } from "../data/bundle.ts";
import plan from "../data/plan.json" with { type: "json" };
import { buildLayout, pointInRings, type Plan } from "../scene/layout.ts";
import { CASING, mountSwitchbackCasing, switchbackCasing } from "../scene/switchback-casing.ts";

it("grounds the Exit 2 passage jambs on the measured B1 slab without touching the 1.587 m void", () => {
  const layout = buildLayout(loadShinjukuBundle().bundle, plan as unknown as Plan, { pitchedCeilings: true });
  const b1 = layout.levels.find(l => l.floorId === "toei-nwd-m1")!, before = JSON.stringify(b1.walls);
  const fit = switchbackCasing(layout)!;
  // f026 measurements: B1#1241 ends at the east jamb, B1#1242 starts at the west jamb.
  expect(fit.gap).toBeCloseTo(1.587, 2);
  expect(fit.jambs.map(j => [j.s, j.dir, +j.top.toFixed(3), +j.floor.toFixed(3)])).toEqual([[0, -1, -6.277, -7.8], [fit.gap, 1, -5.879, -7.8]]);
  for (const sp of fit.spans) expect(sp.floor).toBeCloseTo(-7.8, 3);
  const east = fit.spans.filter(sp => sp.s1 <= 1e-3), west = fit.spans.filter(sp => sp.s0 >= fit.gap - 1e-3);
  expect(east.length + west.length).toBe(fit.spans.length);
  // East bay (B1#1240/1241) hovered 0.60-0.76 m; the west side 0.28 m at the jamb, tapering to the slab.
  expect(east.at(-1)!.b1 - east.at(-1)!.floor).toBeCloseTo(.599, 2);
  expect(Math.max(...east.map(sp => sp.b0 - sp.floor))).toBeGreaterThan(.7);
  expect(Math.min(...east.map(sp => sp.s0))).toBeLessThan(-.74);
  expect(west[0]!.s0).toBeCloseTo(fit.gap, 3);
  expect(west[0]!.b0 - west[0]!.floor).toBeCloseTo(.282, 2);
  expect(west.some(sp => sp.b1 < sp.floor)).toBe(true);

  const group = new THREE.Group();
  const fixture = mountSwitchbackCasing({ layout, levelGroups: new Map([["toei-nwd-m1", group]]) })!;
  expect(group.children).toEqual([fixture.mesh]);
  expect(JSON.stringify(b1.walls)).toBe(before);
  const { geometry, material } = fixture.mesh;
  expect(geometry.index!.count / 3).toBeLessThan(400);
  const pos = geometry.attributes.position!;
  let eastIn = 0, westIn = 0;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) - fit.o.x, y = -pos.getZ(i) - fit.o.y, z = pos.getY(i);
    const s = x * fit.u.x + y * fit.u.y, d = x * fit.n.x + y * fit.n.y;
    // Never deeper than the casing, never inside the void beyond the 1 mm reveal light.
    expect(Math.abs(d)).toBeLessThanOrEqual(CASING.T + 1e-4);
    expect(s <= .0011 || s >= fit.gap - .0011).toBe(true);
    if (s > 0 && s < fit.gap / 2) eastIn = Math.max(eastIn, s);
    if (s < fit.gap && s >= fit.gap / 2) westIn = Math.max(westIn, fit.gap - s);
    // Backed: between the slab and the wall top of a measured span with the B1 slab under it.
    const sp = fit.spans.find(sp => s >= sp.s0 - .0015 && s <= sp.s1 + .0015);
    if (!sp) throw new Error(`casing vertex ${i} off the measured wall at s=${s.toFixed(3)}`);
    const t = Math.min(1, Math.max(0, (s - sp.s0) / (sp.s1 - sp.s0 || 1)));
    if (z < sp.floor - CASING.SINK - 1e-4 || z > sp.top0 + (sp.top1 - sp.top0) * t + 1e-4) throw new Error(`unbacked casing vertex ${i} at s=${s.toFixed(3)} z=${z.toFixed(3)}`);
    const p = fit.at(Math.min(Math.max(s, sp.s0), sp.s1), d);
    expect(b1.slabs.some(sl => Math.abs(sl.z + 7.8) < .01 && pointInRings(p, sl.rings))).toBe(true);
  }
  // Clear width through the void: 1.587 m less the two 1 mm reveal lights.
  expect(fit.gap - eastIn - westIn).toBeGreaterThan(1.584);

  expect(switchbackCasing({ levels: [] })).toBeNull();
  expect(switchbackCasing({ levels: [{ ...b1, walls: b1.walls.filter(w => !(Math.abs(w.a.x + 53.665) < .01 && Math.abs(w.a.y - 146.654) < .01)) }] })).toBeNull();
  expect(mountSwitchbackCasing({ layout, levelGroups: new Map() })).toBeNull();
  const releaseGeometry = vi.spyOn(geometry, "dispose"), releaseMaterial = vi.spyOn(material, "dispose");
  fixture.dispose();
  expect(group.children).toHaveLength(0);
  expect(releaseGeometry).toHaveBeenCalledOnce();
  expect(releaseMaterial).toHaveBeenCalledOnce();
}, 15_000); // Rebuilding the complete station layout took over 5 s on hosted CI (#2295).
