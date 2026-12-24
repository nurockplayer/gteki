// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

import { readFile } from "node:fs/promises";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { expect, it } from "vitest";
import { glbPrimitivePlugin } from "@gteki/scene-api";
import { CONTEXT_GLB } from "./context.ts";
import { removeLandmarkContext } from "./landmarks.ts";
import { surveyCity } from "./surveyCity.ts";

async function load(uri: string) {
  const buf = await readFile(new URL("../gteki/" + uri, import.meta.url));
  const data = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  return (await new GLTFLoader().register(glbPrimitivePlugin).parseAsync(data, "")).scene;
}

const cases = [
  { tier: "low", triangles: 10812, tp: [27.3, 93.4], first: [-235.13943, 32.2, -7.05681], replaced: 736 },
  { tier: "high", triangles: 119919, tp: [27.251, 136.384], first: [-258.25354, 57.821, 15.63316], replaced: 33131 },
] as const;

for (const { tier, triangles, tp, first, replaced } of cases) {
  it(`${tier}: keeps indexed PLATEAU buildings in (E, TP, -N), omits roads and owns all its vertices`, async () => {
    const context = await load(CONTEXT_GLB[tier]);
    context.visible = false; // the street is detached / hidden in the section view
    const tile = context.getObjectByName("ctx_bldg_t00_00") as THREE.Mesh;
    const original = tile.geometry, index = original.getIndex()!, pos = original.getAttribute("position");
    expect(index).not.toBeNull();
    const out = surveyCity(context)!;
    expect(out.index).toBeNull();
    expect(Object.keys(out.attributes)).toEqual(["position"]);
    const p = out.getAttribute("position");
    expect(p.count).toBe(3 * triangles);
    expect(p.array.byteLength).toBe(36 * triangles);
    expect(out.boundingBox!.min.y).toBeCloseTo(tp[0], 3);
    expect(out.boundingBox!.max.y).toBeCloseTo(tp[1], 3);
    expect(out.boundingBox!.min.x).toBeCloseTo(-290.59027, 3);
    expect(out.boundingBox!.min.z).toBeCloseTo(-322.72144, 3);
    expect(out.boundingBox!.max.x).toBeCloseTo(314.28644, 3);
    expect(out.boundingBox!.max.z).toBeCloseTo(310.80475, 3);
    first.forEach((value, axis) => expect(p.array[axis]).toBeCloseTo(value, 4));
    const i = index.getX(0);
    p.setXYZ(0, 0, 0, 0);
    out.dispose();
    expect(pos.getX(i)).toBeCloseTo(first[0], 4);
    expect(tile.geometry).toBe(original);
    expect(tile.geometry.index).toBe(index);
    expect(context.visible).toBe(false);
  });

  it(`${tier}: restores the four removed buildings as six local shells exactly once in preview`, async () => {
    const context = await load(CONTEXT_GLB[tier]);
    // The pilot drops source ranges before the preview installs its LOD2 material partitions.
    removeLandmarkContext(THREE, context, tier);
    const landmarks = await load("assets/ikebukuro_landmarks_next.glb");
    landmarks.name = "landmarks-next";
    for (const shell of landmarks.children) shell.name = "ctx_bldg_landmark_" + shell.name;
    context.add(landmarks);
    const old = landmarks.clone();
    old.visible = false;
    context.add(old);
    const duplicate = landmarks.getObjectByName("ctx_bldg_landmark_tobu")!.clone();
    landmarks.add(duplicate);
    const untrusted = new THREE.Mesh(new THREE.BoxGeometry());
    untrusted.name = "ctx_bldg_sunshine_neighbours";
    landmarks.add(untrusted);
    const out = surveyCity(context)!;
    expect(out.getAttribute("position").count).toBe(3 * (triangles - replaced + 33131));
    expect(out.boundingBox!.max.y).toBeCloseTo(136.384, 3); // Lumine, not the distant Sunshine tower
    expect(out.boundingBox!.max.x).toBeCloseTo(314.28644, 3);
    expect(old.visible).toBe(false);
    expect(duplicate.parent).toBe(landmarks);
    out.dispose();
    landmarks.visible = false;
    const local = surveyCity(context)!;
    expect(local.getAttribute("position").count).toBe(3 * (triangles - replaced));
    local.dispose();
  });
}

it("bakes parent and child transforms and the active triangles without updating the live scene", async () => {
  const context = await load(CONTEXT_GLB.low);
  const tile = context.getObjectByName("ctx_bldg_t00_00") as THREE.Mesh;
  const root = new THREE.Group(), parent = new THREE.Group();
  root.visible = false;
  root.position.set(10, 30, -100);
  parent.matrixAutoUpdate = false;
  parent.matrix.makeRotationY(Math.PI / 2);
  root.add(parent);
  parent.add(tile);
  tile.position.set(1, 2, 3);
  tile.geometry = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute([
    900, 900, 900, 0, 0, 0, 0, 1, 1, 1, 1, 0,
  ], 3));
  tile.geometry.setIndex([0, 1, 2, 1, 3, 2]);
  tile.geometry.setDrawRange(3, 3);
  const initialMatrix = tile.matrix.clone(), initialWorld = tile.matrixWorld.clone();
  const out = surveyCity(root)!;
  expect(Array.from(out.getAttribute("position").array)).toEqual([13, 32, -101, 13, 33, -102, 14, 33, -101]);
  expect(tile.matrix).toEqual(initialMatrix);
  expect(tile.matrixWorld).toEqual(initialWorld);
  expect(root.visible).toBe(false);
  expect(tile.geometry.drawRange).toEqual({ start: 3, count: 3 });
  out.dispose();
  parent.visible = false;
  expect(surveyCity(root)).toBeNull();
  parent.visible = true;
  tile.userData.frame_id = "shinjuku-station-enu-v0";
  expect(surveyCity(root)).toBeNull();
  expect(surveyCity(new THREE.Group())).toBeNull();
});
