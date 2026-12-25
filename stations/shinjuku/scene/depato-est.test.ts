// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { readFileSync } from "node:fs";
import type { SceneContext } from "@gteki/scene-api";
import { createRouter, routePolyline } from "@gteki/navigation";
import { parseStationFiles } from "@gteki/schema";
import * as THREE from "three";
import { expect, it } from "vitest";
import { enuToRenderer } from "../../../packages/geo/src/index.ts";
import { buildDepatoInterior } from "../../ikebukuro/scene/depato/interior.ts";
import { depatoFrontages } from "../../ikebukuro/scene/depato/layout.ts";
import graph from "../gteki/graph.json";
import pois from "../gteki/pois.json";
import manifest from "../gteki/station.json";
import tenants from "../gteki/tenants.json";
import rollout from "../data/depato-rollout.json";
import surface from "../data/surface.json";
import { depatoPreviewBundle, layouts } from "./depato.ts";
import { inside } from "./surface-street.ts";

it("walks from the Exit 1 street to the Lumine Est east door on modeled paving (#2232)", () => {
  const station = parseStationFiles(manifest, graph, pois, tenants);
  if (!station.ok) throw new Error("Shinjuku station files failed validation");
  const bundle = depatoPreviewBundle(station.bundle);
  const row = rollout.stores.find(store => store.id === "lumine-est-shinjuku")!;
  const door = "depato-lumine-est-shinjuku-1F-door0";
  const route = createRouter(bundle, { allowUnverified: true }).route(row.streetApproach.exitNode, door);
  expect(route.ok, "street to Lumine Est 1F door").toBe(true);
  if (!route.ok) return;
  // The preview walk support follows the authored approach; it must end at the door's outside node.
  const [x, y, z] = row.streetApproach.waypoints.at(-1)!;
  const outside = bundle.nodes.find(node => node.id === row.entrance.outsideNode)!.position;
  expect({ x, y: -z!, z: y }).toEqual(outside);
  const points = routePolyline(bundle, route).slice(0, -1);
  const buildings = surface.buildings.map(building => building.rings);
  const blocked = points.slice(1).flatMap((b, i) => {
    const a = points[i]!;
    const count = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) * 2));
    return Array.from({ length: count }, (_, j) => ({ x: a.x + (b.x - a.x) * j / count, y: a.y + (b.y - a.y) * j / count }))
      .filter(point => inside(point, buildings));
  });
  expect(blocked, "street approach crosses a PLATEAU building").toEqual([]);
});

it.each(["lumine-est-shinjuku", "lumine-1-shinjuku"])(
  "places %s 1F signs in the floor-guide order and on the correct sides",
  id => {
    const station = parseStationFiles(manifest, graph, pois, tenants);
    if (!station.ok) throw new Error("Shinjuku station files failed validation");
    const bundle = depatoPreviewBundle(station.bundle);
    const plan = layouts.find(layout => layout.input.store.id === id)!;
    const floor = plan.floors.find(row => row.level === "1F")!;
    const rows = readFileSync(new URL(`../data/depato-slot-order/${id}-1F-slot-order.tsv`, import.meta.url), "utf8")
      .trimEnd().split(/\r?\n/).slice(1).map(row => {
        const [name = "", run = "", ordinal = "", side = ""] = row.split("\t");
        return { name, run, ordinal: Number(ordinal), side };
      });
    const directory = readFileSync(new URL(`../data/depato-tenants/${id}.tsv`, import.meta.url), "utf8")
      .split(/\r?\n/).map(row => row.split("\t"))
      .filter(([level]) => level === "1F").map(([, name]) => name!).sort();
    expect(rows.map(row => row.name).sort(), `${id}: slot-order TSV names must match the 1F tenant directory`).toEqual(directory);
    expect(floor.tenants.map(tenant => tenant.ja).sort(), `${id}: imported 1F directory names`).toEqual(directory);

    const ctx = { THREE, bundle, enuToRenderer, quality: "low" } as SceneContext;
    const { root, setAvatar, update, dispose } = buildDepatoInterior(ctx, plan);
    try {
      const [x, z] = plan.input.entrances[0]!.point;
      setAvatar({ x, y: plan.height("1F"), z });
      update(new THREE.PerspectiveCamera());
      let triangles = 0, draws = 0;
      const signs: { name: string; x: number; z: number; facing: number }[] = [];
      root.traverseVisible(object => {
        if (!(object instanceof THREE.Mesh)) return;
        const positions = object.geometry.getAttribute("position");
        triangles += (object.geometry.index?.count ?? positions.count) / 3 *
          (object instanceof THREE.InstancedMesh ? object.count : 1);
        draws++;
        if (object.name !== "retail-tenant-signs-1F") return;
        const normals = object.geometry.getAttribute("normal");
        (object.userData.listings as number[]).forEach((listing, i) => {
          let x = 0, z = 0;
          for (let vertex = i * 6; vertex < (i + 1) * 6; vertex++) {
            x += positions.getX(vertex) / 6;
            z += positions.getZ(vertex) / 6;
          }
          signs.push({ name: floor.tenants[listing]!.ja, x, z, facing: Math.sign(normals.getX(i * 6)) });
        });
      });
      expect(signs.map(sign => sign.name).sort()).toEqual(directory);
      console.info(`${id} 1F: ${triangles} triangles / ${draws} draws`);

      const at = (x: number, z: number) => signs.filter(sign =>
        Math.abs(sign.x - x) < 0.6 && Math.abs(sign.z - z) < 0.01);
      const runs = id === "lumine-est-shinjuku" ? [
        { run: "south-landing-northbound-left", direction: -1, signs: signs.filter(sign => sign.x < 161) },
        { run: "south-landing-northbound-right", direction: -1, signs: signs.filter(sign => sign.x > 161) },
      ] : [
        { run: "keio-new-line-lobby-right", direction: -1, signs: at(-26.5, -263) },
        { run: "keio-new-line-aisle-right", direction: -1, signs: [...at(-8.8, -249.3), ...at(-16, -264.8)] },
        { run: "keio-new-line-aisle-left", direction: -1, signs: at(-28, -242.6) },
        { run: "main-entry-left", direction: -1, signs: at(-28, -248.5) },
        { run: "keio-line-passage-right", direction: -1, signs: at(-13, -258.5) },
      ];
      const placed = runs.flatMap(({ run, direction, signs }) => signs
        .sort((a, b) => direction * (a.z - b.z))
        .map((sign, i) => ({ name: sign.name, run, ordinal: i + 1, side: sign.facing === direction ? "right" : "left" })));
      if (id === "lumine-1-shinjuku") {
        placed.push(...at(-27, -255.1).map(sign => ({ name: sign.name, run: "GAP", ordinal: 0, side: "" })));
      }
      const order = (a: typeof placed[number], b: typeof placed[number]) =>
        a.run.localeCompare(b.run) || a.ordinal - b.ordinal;
      expect(placed.sort(order), JSON.stringify(signs)).toEqual(rows.sort(order));
      expect(triangles).toBeLessThanOrEqual(32_000);
      expect(draws).toBeLessThanOrEqual(26);
    } finally {
      dispose();
    }
  },
);

it("builds all sourced Lumine Est 1F frontages within the standing phone budget", () => {
  const station = parseStationFiles(manifest, graph, pois, tenants);
  if (!station.ok) throw new Error("Shinjuku station files failed validation");
  const bundle = depatoPreviewBundle(station.bundle);
  const plan = layouts.find(layout => layout.input.store.id === "lumine-est-shinjuku")!;
  const floor = plan.floors.find(row => row.level === plan.input.entrances[0]!.level)!;
  const sourced = readFileSync(new URL("../data/depato-tenants/lumine-est-shinjuku.tsv", import.meta.url), "utf8")
    .trimEnd().split("\n").map(row => row.split("\t"))
    .filter(([level]) => level === "1F").map(([, name]) => name);
  const frontage = depatoFrontages(plan, floor, bundle, plan.counters);
  const firstAisle = frontage.counters.filter(bay => bay.z >= -489.5 && bay.z <= -476);
  const facingPairs = firstAisle.filter(bay => bay.facing === 1).flatMap(left =>
    firstAisle.filter(right => right.facing === -1 && right.z === left.z)
      .map(right => ({ left: left.x + 0.55, right: right.x - 0.55 })));
  expect(facingPairs).toHaveLength(4);
  for (const { left, right } of facingPairs) {
    expect(right - left).toBeGreaterThanOrEqual(3);
    expect(right - left).toBeLessThanOrEqual(5);
    expect((left + right) / 2).toBeCloseTo(161);
  }
  const ctx = { THREE, bundle, enuToRenderer, quality: "low" } as SceneContext;
  const { root, setAvatar, update, dispose } = buildDepatoInterior(ctx, plan);
  try {
    setAvatar({ x: 166, y: plan.height("1F"), z: -472 });
    update(new THREE.PerspectiveCamera());
    let triangles = 0, draws = 0;
    const signed: number[] = [];
    root.traverseVisible(object => {
      if (!(object instanceof THREE.Mesh)) return;
      const geometry = object.geometry;
      triangles += (geometry.index?.count ?? geometry.getAttribute("position").count) / 3 *
        (object instanceof THREE.InstancedMesh ? object.count : 1);
      draws++;
      if (object.name === "retail-tenant-signs-1F") signed.push(...object.userData.listings);
    });
    const names = signed.sort((a, b) => a - b).map(index => floor.tenants[index]!.ja);
    console.info(`Lumine Est 1F: ${triangles} triangles / ${draws} draws / ${names.length} of ${sourced.length} names`);
    expect(names).toEqual(sourced);
    expect(frontage.counters.filter(bay => bay.dressed).map(bay => floor.tenants[bay.listing!]!.ja).sort())
      .toEqual([...sourced.slice(0, 3), "Pacific BAKE HOUSE"].sort());
    expect(triangles).toBeLessThanOrEqual(32_000);
    expect(draws).toBeLessThanOrEqual(26);

    const floorMesh = root.getObjectByName("retail-floor-1F") as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
    const texture = floorMesh.material.map as THREE.DataTexture;
    const data = texture.image.data as Uint8Array;
    const darkest = data.reduce((min: number, value: number, index: number) =>
      index % 4 === 3 ? min : Math.min(min, value), 255);
    // The darkest texel can reach full grout (0.68) under ambient fill alone (0.82).
    expect(darkest).toBeGreaterThanOrEqual(Math.floor(255 * 0.82 * 0.68));

    const pieces: { position: THREE.Vector3; size: THREE.Vector3; color: THREE.Color }[] = [];
    const matrix = new THREE.Matrix4(), rotation = new THREE.Quaternion();
    root.traverseVisible(object => {
      if (!(object instanceof THREE.InstancedMesh) || object.instanceColor === null) return;
      for (let i = 0; i < object.count; i++) {
        const position = new THREE.Vector3(), size = new THREE.Vector3(), color = new THREE.Color();
        object.getMatrixAt(i, matrix);
        matrix.decompose(position, rotation, size);
        object.getColorAt(i, color);
        pieces.push({ position, size, color });
      }
    });
    for (const bay of frontage.counters.filter(bay => bay.facing === -1)) {
      const name = floor.tenants[bay.listing!]!.ja;
      const atEdge = pieces.filter(({ position }) => position.x <= bay.x + 0.3 && position.x >= bay.x - 0.8 &&
        Math.abs(position.z - bay.z) < 1.65);
      expect.soft(atEdge.some(({ position, size }) => position.y < plan.height("1F") + 1.85 &&
        size.y < 0.12 && size.z > 1.5), `${name} counter or rail`).toBe(true);
      const tones = bay.goods!.map(tone => new THREE.Color(tone));
      expect.soft(atEdge.filter(({ color }) => tones.some(tone =>
        Math.abs(color.r - tone.r) + Math.abs(color.g - tone.g) + Math.abs(color.b - tone.b) < 0.001)).length,
      `${name} goods at the aisle edge`).toBeGreaterThanOrEqual(3);
    }
    const mannequin = root.getObjectByName("retail-mannequin-1F");
    expect.soft(mannequin?.children.some(child => child instanceof THREE.Mesh)).toBe(true);
    const aisleX = (facingPairs[0]!.left + facingPairs[0]!.right) / 2;
    expect.soft(pieces.some(({ position, size }) => Math.abs(position.x - aisleX) < 0.5 &&
      Math.abs(position.z - plan.bounds.front) <= 2 && size.x >= 4 && size.y >= 2), "closing frontage").toBe(true);
  } finally {
    dispose();
  }
});
