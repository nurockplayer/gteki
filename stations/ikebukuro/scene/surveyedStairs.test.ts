import { readFileSync } from "node:fs";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { expect, it } from "vitest";
import { createRouter, routePolyline, type NavmeshEdgePaths } from "../../../packages/navigation/src/index.ts";
import { glbPrimitivePlugin, roleOf } from "@gteki/scene-api";
import { loadBundle } from "../../../packages/godot/src/load-bundle.ts";
import { routeGroundCounts, sceneMeshProbe } from "../../../apps/web/src/explorer/routeGroundQa.ts";
import { surveyedStairChecks, surveyedTreads } from "./surveyedStairs.ts";

const read = (file: string) => readFileSync(new URL(file, import.meta.url));
const nav = JSON.parse(read("../navmesh-paths.json").toString()) as {
  edges: NavmeshEdgePaths;
  joins: Record<string, number[][]>;
};

it("pins the actual middle tread of every surveyed flight to its two EF_35 nosings", () => {
  const anchors = JSON.parse(read("./dressing_anchors.json").toString()) as {
    source: { gml_sha256: string };
    stair_flights: { id: string; nosings: number[][] }[];
  };
  expect(anchors.source.gml_sha256).toBe("38f17964f0f6e2a41534aad8f6f5c83a3b083bc1d035946442fb52b1c901ac09");
  expect(Object.fromEntries(Object.entries(surveyedTreads).map(([id, rows]) => [id, rows.map(r => r[0])]))).toEqual({
    w_n__x18: ["stair069", "stair070", "stair071"],
    ne_j__x25: ["stair011", "stair052"],
    ne_k__x32: ["stair005", "stair014", "stair056"],
    e_low__x35: ["stair017", "stair051"],
    s39_f__x39: ["stair003", "stair023", "stair055", "stair060", "stair068"],
    n_top__n_low: ["stair025"],
    e_hall_stair_top__e_hall_stair_foot: ["stair016"],
    s41_stair_foot__s41_stair_top: ["stair001"],
    s38_j__s41_j: ["stair002"],
    sp_e__s38_w: ["stair024"],
  });
  for (const sample of Object.values(surveyedTreads).flat()) {
    const { nosings } = anchors.stair_flights.find(f => f.id === sample[0])!;
    const i = Math.floor(nosings.length / 2), nose = nosings[i]!;
    expect(sample).toEqual([sample[0], nose[4], ...nose.slice(0, 4), ...nosings[i + 1]!.slice(0, 4)]);
  }
});

it.each(["ikebukuro_b1_lit", "ikebukuro_b1"])("checks the drawn step against every flight of %s, in both directions", async file => {
  const loader = new GLTFLoader().register(glbPrimitivePlugin);
  const { scene } = await loader.parseAsync(new Uint8Array(read("../gteki/assets/" + file + ".glb")).buffer, "");
  const stairs = scene.getObjectByName("stairs_ramps") as THREE.Mesh;
  expect(roleOf(stairs)).toBe("stairs_ramps");
  stairs.userData.gteki_source = "plateau"; // assembleCollision on the original shell
  const checks = surveyedStairChecks(THREE, scene, [stairs]);
  const bundle = await loadBundle("stations/ikebukuro"), router = createRouter(bundle);
  const count = (from: string, to: string) => {
    const route = router.route(from, to);
    if (!route.ok) throw new Error(route.reason);
    const points = routePolyline(bundle, route, undefined, nav.edges, nav.joins);
    return routeGroundCounts(points, p => p.y, route.steps, bundle, () => false, undefined, checks).verticalWithoutConnector;
  };
  const surveyed = bundle.edges.filter(e => checks.has(e.id));
  expect(surveyed).toHaveLength(10);
  for (const edge of surveyed) {
    expect(count(edge.from, edge.to), edge.id).toBe(0);
    expect(count(edge.to, edge.from), edge.id).toBe(0);
  }
  expect(count("x25", "x32")).toBe(0);
  expect(count("x32", "x25")).toBe(0);

  // Losing even one of the two triangles of a single middle tread invalidates that edge.
  const g = stairs.geometry, index = g.getIndex()!, pos = g.getAttribute("position");
  for (const [id, flights] of Object.entries(surveyedTreads)) {
    const path = nav.edges[id]!.forward!.map(p => new THREE.Vector3(p[0]!, p[2]!, -p[1]!));
    const check = checks.get(id)!;
    expect(check(path, 1.5), id).toBe(true);
    // Only a stair of several flights has an order to break.
    expect(check(path.slice().reverse(), 1.5), id).toBe(flights.length === 1);
    expect(check(path, 0.001), id).toBe(false);
    for (const [flight, tp, ae, an] of flights) {
      let cut = -1;
      for (let i = 0; i < index.count; i += 3) {
        const tri = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
        if (tri.every(k => Math.abs(pos.getY(k) - tp) < 0.0005) &&
            tri.some(k => Math.hypot(pos.getX(k) - ae, -pos.getZ(k) - an) < 0.0005)) { cut = i; break; }
      }
      expect(cut, flight).toBeGreaterThanOrEqual(0);
      const saved = index.getX(cut);
      index.setX(cut, index.getX(cut + 1));
      try { expect(check(path, 1.5), flight).toBe(false); }
      finally { index.setX(cut, saved); }
    }
  }
  // The shared build-time probe must continue to reject the mixed role.
  const p = new THREE.Vector3(110.673, 27.82, -113.98725);
  expect(sceneMeshProbe([scene])(p, 1.5)).toBe(false);
  const check25 = checks.get("ne_j__x25")!;
  expect(check25([p, p], 1.5)).toBe(false);
  expect(check25(nav.edges.ne_k__x32!.forward!.map(p => new THREE.Vector3(p[0]!, p[2]!, -p[1]!)), 1.5)).toBe(false);
  stairs.position.y += 0.01;
  expect(count("x25", "x32")).toBe(2);
  stairs.position.y -= 0.01;
  stairs.userData.gteki_source = "procedural";
  expect(count("x25", "x32")).toBe(2);
  stairs.userData.gteki_source = "plateau";
  stairs.visible = false;
  expect(count("x25", "x32")).toBe(2);
  scene.traverse(o => {
    if (!(o instanceof THREE.Mesh)) return;
    o.geometry.dispose();
    for (const m of [o.material].flat()) m.dispose();
  });
});
