// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { readFileSync } from "node:fs";
import type { SceneContext } from "@gteki/scene-api";
import { parseStationFiles } from "@gteki/schema";
import * as THREE from "three";
import { afterEach, expect, it, vi } from "vitest";
import jr from "../../data/rail/jr.json";
import { railBundle } from "../rail.ts";
import buildJr from "./jr.ts";
import { buildJrTrains, JR_TRAIN, type JrTrain } from "./jr-trains.ts";

afterEach(() => vi.unstubAllGlobals());

const context = () => {
  const read = (file: string) => JSON.parse(readFileSync(new URL(`../../gteki/${file}.json`, import.meta.url), "utf8"));
  const parsed = parseStationFiles(read("station"), read("graph"), read("pois"));
  if (!parsed.ok) throw new Error("Ikebukuro bundle failed to parse");
  return { THREE, bundle: railBundle(parsed.bundle), enuToRenderer: ({ x, y, z }) => [x, z, -y] } as SceneContext;
};
const trianglesOf = (mesh: THREE.Mesh) => mesh.geometry.getIndex()!.count / 3;

it("stands one train at faces 1, 3 and 8, inside its track gap and clear of every JR walk, stair and lift", () => {
  vi.stubGlobal("document", { createElement: () => ({ getContext: () => ({ fillRect() {}, fillText() {} }) }) });
  const ctx = context();
  const chunk = buildJr(ctx, jr as unknown as Parameters<typeof buildJr>[1], { root: new THREE.Group(), walkable: [] });
  let mesh: THREE.Mesh | undefined;
  const disposed = vi.fn();
  try {
    mesh = chunk.root.getObjectByName("jr-trains") as THREE.Mesh;
    mesh.geometry.addEventListener("dispose", disposed);
    (mesh.material as THREE.Material).addEventListener("dispose", disposed);
    expect(chunk.walkable).not.toContain(mesh);
    expect(chunk.colliders ?? []).not.toContain(mesh);
    const trains = mesh.userData.trains as JrTrain[];
    expect(trains.map(train => [train.number, train.service, train.heading])).toEqual([[1, "JA", -1], [3, "JS", 1], [8, "JY", 1]]);

    const height = ctx.bundle.floors.find(floor => floor.id === "jr-1f")!.renderElevationM;
    const islands = [0, 2, 4, 6].map(i => {
      const [west, east] = [jr.platforms[i]!, jr.platforms[i + 1]!];
      const centre = (west.centerline[0]![0]! + east.centerline[0]![0]!) / 2;
      return { left: centre - west.width_m, right: centre + east.width_m };
    });
    const position = mesh.geometry.getAttribute("position");
    const boxes = trains.map(() => new THREE.Box3());
    const p = new THREE.Vector3();
    for (let k = 0; k < position.count; k++) {
      p.fromBufferAttribute(position, k);
      boxes[trains.findIndex(train => Math.abs(train.x - p.x) < 2)]!.expandByPoint(p);
    }
    trains.forEach((train, k) => {
      const { min, max } = boxes[k]!;
      // Close to its own edge without touching the coping, which reaches 0.03 m over the track.
      const gaps = islands.flatMap(island => [island.left - max.x, min.x - island.right]).filter(gap => gap > -2);
      expect(Math.min(...gaps), `face ${train.number}`).toBeGreaterThan(0.05);
      expect(Math.min(...gaps), `face ${train.number}`).toBeLessThan(0.12);
      // Between the platform ends, on the rails, and under the 3.85 m opened through the street context.
      expect([-max.z > 35, -min.z > 35, -max.z < 103, -min.z < 103]).toEqual([true, true, true, true]);
      expect(min.y - height).toBeGreaterThanOrEqual(-0.63);
      expect(max.y - height).toBeLessThan(3);
      const arrival = ctx.bundle.nodes.find(node => node.id === `jr-platform-${train.number}`)!.position.y;
      expect(Math.min(...JR_TRAIN.doors.map(door => Math.abs(train.y + door - arrival)))).toBeLessThan(0.01);
      // Existing 2.6 m treads with 2.2 m of headroom. The Metropolitan link over track 2 is why that track is empty.
      for (const edge of ctx.bundle.edges.filter(e => e.id.startsWith("rail:jr:"))) {
        edge.geometry.slice(1).forEach((b, i) => {
          const a = edge.geometry[i]!, steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 0.25));
          for (let s = 0; s <= steps; s++) {
            const x = a.x + (b.x - a.x) * s / steps, y = a.y + (b.y - a.y) * s / steps, z = a.z! + (b.z! - a.z!) * s / steps;
            const hit = x + 1.3 > min.x && x - 1.3 < max.x && y + 1.3 > -max.z && y - 1.3 < -min.z && z + 2.2 > min.y && z - 0.16 < max.y;
            if (hit) throw new Error(`${edge.id} meets the train at face ${train.number}`);
          }
        });
      }
    });
  } finally {
    chunk.dispose();
  }
  expect(disposed).toHaveBeenCalledTimes(2);
  expect(mesh!.parent?.parent ?? null).toBeNull();
});

it("bakes every train into one draw, with glazing after the opaque body and a lighter low tier", () => {
  const ctx = context();
  const plan: JrTrain[] = [{ number: 1, service: "JA", x: 0, y: 0, heading: -1 }, { number: 3, service: "JS", x: 10, y: 0, heading: 1 }, { number: 8, service: "JY", x: 20, y: 0, heading: 1 }];
  const [high, low] = (["high", "low"] as const).map(quality => buildJrTrains({ ...ctx, quality }, plan, 0)) as [ReturnType<typeof buildJrTrains>, ReturnType<typeof buildJrTrains>];
  try {
    expect(high.group.children).toHaveLength(1);
    const [mesh, light] = [high.group.children[0], low.group.children[0]] as [THREE.Mesh, THREE.Mesh];
    expect(trianglesOf(mesh)).toBeLessThan(40_000);
    expect(trianglesOf(light)).toBeLessThan(trianglesOf(mesh) * 0.9);
    expect([mesh.castShadow, mesh.receiveShadow]).toEqual([false, false]);
    const index = mesh.geometry.getIndex()!, color = mesh.geometry.getAttribute("color");
    const opaque = mesh.userData.opaqueIndices as number;
    expect(opaque).toBeGreaterThan(0);
    expect(opaque).toBeLessThan(index.count);
    let misplaced = 0;
    for (let i = 0; i < index.count; i++) if ((color.getW(index.getX(i)) === 1) !== (i < opaque)) misplaced++;
    expect(misplaced).toBe(0);
    // Looking in from the platform, the first solid surface behind a window is the saloon, not the body side.
    mesh.updateMatrixWorld(true);
    const hits: THREE.Intersection[] = [];
    THREE.Mesh.prototype.raycast.call(mesh, new THREE.Raycaster(new THREE.Vector3(3, 1.2, 0.6), new THREE.Vector3(-1, 0, 0)), hits);
    hits.sort((a, b) => a.distance - b.distance);
    const alpha = (hit: THREE.Intersection) => color.getW(hit.face!.a);
    expect(alpha(hits[0]!)).toBeLessThan(1);
    const solid = hits.find(hit => alpha(hit) === 1);
    expect(solid === undefined || solid.point.x < 1.2).toBe(true);
  } finally {
    high.dispose();
    low.dispose();
  }
});
