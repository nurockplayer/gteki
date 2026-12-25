import { readFileSync } from "node:fs";
import * as THREE from "three";
import { expect, it, vi } from "vitest";
import { parseStationFiles } from "@gteki/schema";
import { createRouter, routePolyline } from "../../../packages/navigation/src/index.ts";
import { createSearchIndex } from "../../../packages/search/src/index.ts";
import { previewBundle } from "../gteki/scene.ts";
import { enuToRenderer } from "../../../packages/geo/src/index.ts";
import { buildDepatoInterior } from "./depato/interior.ts";
import { buildObservatoryArcade, observatoryArcadePlan, observatoryLanding } from "./sunshine-observatory-arcade.ts";
import { STREET_FRONTAGE, sunshineLayouts } from "./sunshine.ts";

/** Only canvas painting is stubbed. The geometry, collision meshes and rays are real. */
const stubPainting = () => {
  const gradient = () => ({ addColorStop() {} });
  const paint = new Proxy({ createLinearGradient: gradient, measureText: (text: string) => ({ width: text.length * 20 }) },
    { get: (target, key) => Reflect.get(target, key) ?? (() => undefined), set: () => true });
  vi.stubGlobal("document", { createElement: () => ({ width: 1, height: 1, getContext: () => paint }) });
};

it("routes both Fountain Plaza names from East Exit 35 to the Alpa B1 audience floor in next preview only", async () => {
  const read = (file: string): unknown => JSON.parse(readFileSync(new URL(`../gteki/${file}.json`, import.meta.url), "utf8"));
  const parsed = parseStationFiles(read("station"), read("graph"), read("pois"));
  if (!parsed.ok) throw new Error("Ikebukuro bundle failed to parse");
  const preview = await previewBundle(parsed.bundle);
  const search = createSearchIndex(preview);
  const router = createRouter(preview);
  for (const query of ["噴水広場", "Fountain Plaza"]) {
    const hit = search.search(query)[0];
    expect(hit?.poi.id).toBe("sunshine-city-fountain-plaza");
    const route = router.route(["x35"], hit!.poi.connectorNodeIds);
    if (!route.ok) throw new Error(route.message);
    const arrival = preview.nodes.find(node => node.id === route.nodeIds.at(-1));
    expect(arrival).toMatchObject({
      id: expect.stringMatching(/^depato-sunshine-city-alpa-B1-/),
      floorId: "depato-sunshine-city-alpa-B1-floor",
    });
  }
  expect(parsed.bundle.pois.some(poi => poi.id === "sunshine-city-fountain-plaza")).toBe(false);
});

it("guides the Plaza visitor to the observatory lift on B1 while default Sunshine search still ends at Exit 35", async () => {
  const read = (file: string): unknown => JSON.parse(readFileSync(new URL(`../gteki/${file}.json`, import.meta.url), "utf8"));
  const parsed = parseStationFiles(read("station"), read("graph"), read("pois"));
  if (!parsed.ok) throw new Error("Ikebukuro bundle failed to parse");

  const hit = createSearchIndex(parsed.bundle).search("Sunshine City")[0];
  expect(hit?.poi.id).toBe("landmark-sunshine-city");
  const defaultRoute = createRouter(parsed.bundle).route(["c_g2"], hit!.poi.connectorNodeIds);
  expect(defaultRoute.ok && defaultRoute.nodeIds.at(-1)).toBe("x35");

  const preview = await previewBundle(parsed.bundle);
  const plaza = preview.pois.find(poi => poi.id === "sunshine-city-fountain-plaza")!;
  const route = createRouter(preview).route(plaza.connectorNodeIds, ["depato-sunshine-city-60-B1-lift-7"]);
  if (!route.ok) throw new Error(route.message);
  expect(route.nodeIds).toContain("depato-sunshine-city-alpa-B1-odori-east");
  expect(route.nodeIds.at(-1)).toBe("depato-sunshine-city-60-B1-lift-7");
  expect(route.nodeIds.every(id => /-B1-/.test(id))).toBe(true);
  expect(routePolyline(preview, route).at(-1)).toMatchObject({ x: 602, y: -19.4, z: 27.1 });
});

it("shutters the 60-dori shop bays and names none of them", () => {
  // 2026-12-16 JST (lead-decision #2255): no verified tenant at these bays, so no name, menu board or goods comes back.
  const finishes = STREET_FRONTAGE.flatMap(([, , bays]) => bays);
  expect(new Set(finishes)).toEqual(new Set(["lobby", "shutter", "service"]));
  expect(finishes.filter(finish => finish === "shutter")).toHaveLength(7);
  const removed = ["ゼッテリヤ", "ZETTERIYA", "エービーシー", "ABC MART", "サンリヨ", "SANRIYO", "マーメイト", "MERMAITE", "バーガーセット", "ぬいぐるみ"];
  expect(readFileSync(new URL("./sunshine.ts", import.meta.url), "utf8")).not.toMatch(new RegExp(removed.join("|")));
});

it("stops the follow camera at the observatory lift front when the visitor turns to look back out", () => {
  stubPainting();
  try {
    const { x, z, walkZ } = observatoryLanding, floor = 27.1;
    const arcade = buildObservatoryArcade({ THREE, quality: "high" } as never, observatoryArcadePlan(), floor);
    arcade.root.updateMatrixWorld(true);
    const doors = arcade.root.getObjectByName("sunshine-observatory-lift-faces") as THREE.Mesh;
    for (const across of [-0.6, 0.3, 0.6]) {
      const back = new THREE.Raycaster(new THREE.Vector3(x + across, floor + 0.95, walkZ), new THREE.Vector3(0, 0, 1));
      const drawn = back.intersectObject(doors)[0]!.distance;
      const stop = back.intersectObjects([...arcade.colliders, ...arcade.cameraBlockers], false)[0]?.distance ?? Infinity;
      expect(stop).toBeLessThan(drawn);
      expect(stop).toBeGreaterThan(z - walkZ); // The floor up to the lift stays clear.
    }
    arcade.dispose();
  } finally {
    vi.unstubAllGlobals();
  }
});

it("keeps the tower's escalator and counters off the visitor's side of the passage", async () => {
  stubPainting();
  try {
    const read = (file: string): unknown => JSON.parse(readFileSync(new URL(`../gteki/${file}.json`, import.meta.url), "utf8"));
    const parsed = parseStationFiles(read("station"), read("graph"), read("pois"));
    if (!parsed.ok) throw new Error("Ikebukuro bundle failed to parse");
    const ctx = { THREE, bundle: await previewBundle(parsed.bundle), enuToRenderer, quality: "high", previewNext: true } as never;
    const plan = observatoryArcadePlan(), floor = 27.1;
    const arcade = buildObservatoryArcade(ctx, plan, floor);
    const tower = buildDepatoInterior(ctx, sunshineLayouts()[0]!, undefined, undefined, undefined, plan.towerOpening);
    tower.setAvatar({ x: observatoryLanding.x, y: floor, z: observatoryLanding.walkZ });
    tower.update(new THREE.PerspectiveCamera());
    tower.root.updateMatrixWorld(true);

    // The passage's own floor outlines the visitor's side. The last case on the north wall is 0.57 m deep.
    const ground = arcade.walkable[0]!.geometry.getAttribute("position");
    const areas = Array.from({ length: ground.count / 3 }, (_, i) =>
      [0, 1, 2].map(j => [ground.getX(i * 3 + j), ground.getZ(i * 3 + j)] as const));
    areas.push([[602, 14.53], [606, 14.53], [606, 15.1], [602, 15.1]]);
    const inside = (triangle: THREE.Vector3[]) => areas.some(area => {
      const middle = [0, 1].map(axis => area.reduce((sum, p) => sum + p[axis]!, 0) / area.length);
      const planes = area.map(([x, z], i) => {
        const [bx, bz] = area[(i + 1) % area.length]!;
        const side = (px: number, pz: number) => (px - x) * (bz - z) - (pz - z) * (bx - x);
        const sign = Math.sign(side(middle[0]!, middle[1]!));
        return (p: THREE.Vector3) => sign * side(p.x, p.z) / Math.hypot(bx - x, bz - z) - 0.005;
      });
      planes.push(p => p.y - floor - 0.025, p => floor + 2.7 - p.y);
      let piece = triangle;
      for (const plane of planes) {
        piece = piece.flatMap((a, i) => {
          const b = piece[(i + 1) % piece.length]!, da = plane(a), db = plane(b);
          const cut = da >= 0 !== db >= 0 ? [a.clone().lerp(b, da / (da - db))] : [];
          return da >= 0 ? [a, ...cut] : cut;
        });
      }
      return piece.length > 2;
    });
    let checked = 0;
    const found = new Set<string>();
    tower.root.traverseVisible(object => {
      const mesh = object as THREE.InstancedMesh;
      // The lift's own marker frames and boards belong at the doors.
      if (!mesh.isMesh || /^retail-(floor|shell|frames|signs)-/.test(mesh.name)) return;
      const position = mesh.geometry.getAttribute("position"), index = mesh.geometry.index;
      for (let i = 0; i < (mesh.isInstancedMesh ? mesh.count : 1); i++) {
        const matrix = mesh.matrixWorld.clone();
        if (mesh.isInstancedMesh) {
          const own = new THREE.Matrix4();
          mesh.getMatrixAt(i, own);
          matrix.multiply(own);
        }
        for (let j = 0; j < (index?.count ?? position.count); j += 3) {
          checked++;
          if (inside([0, 1, 2].map(k => new THREE.Vector3().fromBufferAttribute(position, index ? index.getX(j + k) : j + k).applyMatrix4(matrix)))) {
            found.add(mesh.name || "retail glass");
          }
        }
      }
    });
    expect(checked).toBeGreaterThan(1000);
    expect([...found]).toEqual([]);
    tower.dispose();
    arcade.dispose();
  } finally {
    vi.unstubAllGlobals();
  }
}, 30_000);

it("sets the observatory lift door in a wall: no way past its frame to the concourse", () => {
  stubPainting();
  try {
    const { x } = observatoryLanding, floor = 27.1;
    const arcade = buildObservatoryArcade({ THREE, quality: "high" } as never, observatoryArcadePlan(), floor);
    arcade.root.updateMatrixWorld(true);
    const drawn = (arcade.root.children as THREE.Mesh<THREE.BufferGeometry, THREE.Material>[]).filter(mesh => mesh.visible && !mesh.material.transparent);
    for (const [px, pz] of [[602, 17.3], [600, 19.4], [604.3, 21.6]]) {
      const from = new THREE.Vector3(px, floor + 1.2, pz);
      for (const across of [-2.9, -2, -1.4, 1.4, 2, 2.9]) for (const height of [0.3, 1.2, 2.2]) {
        const beyond = new THREE.Vector3(x + across, floor + height, 22.95).sub(from);
        const ray = new THREE.Raycaster(from, beyond.clone().normalize(), 0, beyond.length());
        for (const walls of [drawn, arcade.colliders]) {
          expect(ray.intersectObjects(walls, false).length, `from ${px},${pz} past ${across} at ${height}`).toBeGreaterThan(0);
        }
      }
    }
    arcade.dispose();
  } finally {
    vi.unstubAllGlobals();
  }
});
