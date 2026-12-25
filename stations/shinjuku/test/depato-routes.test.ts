// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { createRouter, describeRoute, routePolyline } from "@gteki/navigation";
import { expect, it } from "vitest";
import { loadShinjukuBundle } from "../data/bundle.ts";
import rollout from "../data/depato-rollout.json";
import plan from "../data/plan.json";
import surface from "../data/surface.json";
import { previewBundle } from "../gteki/scene.ts";
import { protectFareAndAccess } from "../scene/fare-fence.ts";
import { buildLayout, type Plan } from "../scene/layout.ts";
import type { SurfaceData } from "../scene/surface-data.ts";
import { inside, surfacePaving } from "../scene/surface-street.ts";

// The authored street walks are drawn, not routed (#2255). These geometry checks opt in to follow them.
const drawnRouter = (bundle: Parameters<typeof createRouter>[0]) => createRouter(bundle, { allowUnverified: true });
/** Where the drawn walk to a store ends: its 1F door, or the last modeled street point when the door is detached. */
const drawnEnd = ({ id, streetApproach }: typeof rollout.stores[number]) => streetApproach.detachedDoorApproach
  ? `depato-${id}-modeled-end` : `depato-${id}-1F-door0`;

it("keeps the Isetan and Marui street guides on the rendered paving", { timeout: 60_000 }, async () => {
  const base = loadShinjukuBundle().bundle;
  const bundle = await previewBundle(base);
  const router = drawnRouter(bundle);
  const layout = buildLayout(base, plan as Plan);
  protectFareAndAccess(layout, plan as Plan, base);
  const paving = surfacePaving(surface as SurfaceData, layout, base, true);
  const offPaving = ["isetan-shinjuku-main", "isetan-shinjuku-mens", "shinjuku-marui-main", "shinjuku-marui-annex"].flatMap(id => {
    const row = rollout.stores.find(store => store.id === id)!;
    const route = router.route(row.streetApproach.exitNode, drawnEnd(row));
    if (!route.ok) throw new Error(route.message);

    const points = routePolyline(bundle, route);
    const bad = points.slice(1).flatMap((b, i) => {
      const a = points[i]!;
      const count = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) * 4));
      // The route starts on the top stair at Exit 1. Sample the walk from the stair mouth onward.
      return Array.from({ length: count }, (_, j) => ({
        x: a.x + (b.x - a.x) * (j + 1) / count,
        y: a.y + (b.y - a.y) * (j + 1) / count,
      })).filter(point => !inside(point, paving));
    });
    return bad.length ? [{ id, firstOffPaving: bad[0] }] : [];
  });
  expect(offPaving).toEqual([]);
});

it("draws the walk to public depato doors without routing it, and keeps interior circulation illustrative", async () => {
  const bundle = await previewBundle(loadShinjukuBundle().bundle);
  const router = createRouter(bundle), drawn = drawnRouter(bundle);
  const station = "n:9ff85d09ae4e40469ec227099d95c775";
  // The mapped Oedo concourse has no public passage between its north half (exits 1/2/5, `station`) and its south
  // half (exits 3/4/6), so south-side doors are reached from exit 6 rather than by tapping through the paid area (#2255 A10).
  const south = bundle.pois.find(poi => poi.id === "poi:exit:6")!.connectorNodeIds;
  const stores = [
    ["lumine-1-shinjuku", [station]], ["lumine-2-shinjuku", [station]], ["newoman-shinjuku", south], ["lumine-est-shinjuku", [station]],
    ["keio-shinjuku", [station]], ["odakyu-shinjuku", [station]], ["takashimaya-shinjuku", south],
  ] as const;

  for (const [id, origin] of stores) {
    const { entrance } = rollout.stores.find(row => row.id === id)!;
    const prefix = `depato-${id}-`;
    const doorId = `${prefix}1F-door0`;
    expect(router.route([...origin], [doorId]), id).toMatchObject({ ok: false, reason: "no_path" });
    expect(drawn.route([...origin], [doorId]), id).toMatchObject({ ok: true });
    const door = bundle.edges.find(edge => edge.from === entrance.outsideNode && edge.to === doorId)!;
    expect(door.verification, id).toBe(entrance.source ? "verified" : "geometry_only");
    expect(door.accessEvidence?.method, id).toBe(entrance.source || undefined);
    const interiorNodes = new Set(bundle.nodes.filter(node => node.floorId.startsWith(prefix)).map(node => node.id));
    const interior = bundle.edges.filter(edge => interiorNodes.has(edge.from) && interiorNodes.has(edge.to));
    expect(interior.every(edge => edge.verification === "geometry_only"), id).toBe(true);
  }

  for (const { id, entrance, poiId } of rollout.stores) {
    expect(bundle.pois.find(poi => poi.id === poiId)!.connectorNodeIds, id).toEqual([]);
    const door = bundle.edges.find(edge => edge.from === entrance.outsideNode && edge.to === `depato-${id}-1F-door0`)!;
    if (door.verification !== "verified") continue;
    const ids = door.accessEvidence?.sourceIds ?? [];
    expect(ids.length > 0 && ids.every(sourceId => bundle.sources.some(source =>
      source.id === sourceId && Boolean(source.datasetDate) &&
      (source.url === entrance.source || source.downloadUrls?.includes(entrance.source)))), id).toBe(true);
  }
});

it("ends off-network depato guides on modeled streets with a straight-line door direction", async () => {
  const bundle = await previewBundle(loadShinjukuBundle().bundle);
  const router = drawnRouter(bundle);
  for (const id of ["isetan-shinjuku-main", "isetan-shinjuku-mens"]) {
    const row = rollout.stores.find(store => store.id === id)!;
    const poi = bundle.pois.find(candidate => candidate.id === row.poiId)!;
    const route = router.route(row.streetApproach.exitNode, drawnEnd(row));
    expect(route.ok, id).toBe(true);
    if (!route.ok) throw new Error(route.message);

    const points = routePolyline(bundle, route);
    expect(Math.max(...points.map(point => point.y)), id).toBeLessThanOrEqual(290);
    expect(route.nodeIds, id).not.toContain(`depato-${id}-1F-door0`);
    const end = points.at(-1)!;
    expect(end, id).toMatchObject({ x: 213.2, y: 278.4 });
    const [doorX, doorZ] = row.entrance.point as [number, number];
    const distance = Math.round(Math.hypot(doorX - end.x, -doorZ - end.y));
    expect(describeRoute(bundle, route, "ja", poi).at(-1)?.text, id)
      .toBe(`入口は北東 約${distance}m（未整備区間）`);
  }
});
