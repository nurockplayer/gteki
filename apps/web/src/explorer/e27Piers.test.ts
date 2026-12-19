// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { expect, it, vi } from "vitest";
import { claddingTwin } from "./astraKit.ts";
import { dressE27Piers } from "./e27Piers.ts";

const root = "../../../../stations/shinjuku/";
const floor = -42.87;
type XY = { x: number; y: number };
type Level = { label: string; z: number; ceilingZ: number; walls: Array<{ finish?: string }> };
const twin = (base: THREE.MeshStandardMaterial) => claddingTwin(base, {
  floorY: "uv", tint: 0xcad3d1, skirt: null, detail: true, cacheKey: "astra-platform-wall",
}, "astra-B6-wall");

it("selects only the measured returns and end panels in B6, including both sides in the central escalator view", async () => {
  // Read the station's own clipped wall segments. Keep even the trackside panels
  // here as negative controls. The walk normally replaces those with screen doors.
  const codec = root + "scene/layout-codec.ts", builder = root + "scene/build.ts";
  const { decodeLayoutSnapshot } = await import(/* @vite-ignore */ codec) as {
    decodeLayoutSnapshot(text: string): { layout: { levels: Level[] } };
  };
  const { cladWallGeometry } = await import(/* @vite-ignore */ builder) as {
    cladWallGeometry(walls: Level["walls"]): THREE.BufferGeometry;
  };
  const raw = readFileSync(new URL(root + "data/layout-baked.bin", import.meta.url));
  const level = decodeLayoutSnapshot(JSON.parse(gunzipSync(raw).toString()).snapshot).layout.levels.find(l => l.label === "B6")!;
  expect(level.z).toBe(floor);
  const front = cladWallGeometry(level.walls.filter(w => !w.finish)), back = front.clone();
  const index = back.index!;
  for (let i = 0; i < index.count; i += 3) {
    const first = index.getX(i);
    index.setX(i, index.getX(i + 2));
    index.setX(i + 2, first);
  }
  back.computeVertexNormals();
  const source = mergeGeometries([front, back])!;
  const base = new THREE.MeshStandardMaterial(), prior = twin(base);
  const mesh = new THREE.InstancedMesh(source, prior, 1);
  mesh.userData.tightCulling = true;
  mesh.setMatrixAt(0, new THREE.Matrix4());
  const finish = dressE27Piers([mesh], floor), painted = mesh.geometry, material = mesh.material;
  const disposeGeometry = vi.spyOn(painted, "dispose"), disposeMaterial = vi.spyOn(material, "dispose");
  try {
    expect(finish).toMatchObject({ piers: 4, ends: 4 });
    expect(source.hasAttribute("e27Enamel")).toBe(false);
    expect(painted.index!.array).toEqual(source.index!.array);
    for (const key of ["position", "normal", "uv"]) {
      expect(painted.getAttribute(key).array).toEqual(source.getAttribute(key).array);
    }
    // Independent source check: every tagged triangle sits wholly on an allowed
    // B029 inner-ring segment, never on an outer track edge or a side wall.
    const plan = JSON.parse(readFileSync(new URL(root + "data/plan.json", import.meta.url), "utf8"));
    const platform = plan.levels.find((l: Level) => l.label === "B6");
    const rings: XY[][] = platform.spaces.find((s: { id: string }) => s.id === "9bce8f9cca5a4304ab3a33512952ebe8").rings;
    const allowed = [[2, 3, 7], [2, 16, 20], [3, 2, 7], [3, 16, 20], [2, 0, 1], [3, 0, 1], [1, 0, 1], [1, 4, 5]]
      .flatMap(([r, a, b]) => {
        const line = rings[r!]!.slice(a!, b! + 1).map(p => new THREE.Vector3(p.x, 0, -p.y));
        return line.slice(1).map((v, i) => new THREE.Line3(line[i]!, v));
      });
    const point = (i: number) => new THREE.Vector3().fromBufferAttribute(painted.getAttribute("position"), i).setY(0);
    const mask = painted.getAttribute("e27Enamel");
    let count = 0;
    for (let i = 0; i < painted.index!.count; i += 3) {
      const ids = [0, 1, 2].map(j => painted.index!.getX(i + j));
      const corners = ids.map(point);
      const on = allowed.some(edge => corners.every(p => edge.closestPointToPoint(p, true, new THREE.Vector3()).distanceTo(p) < .001));
      expect(ids.map(id => mask.getX(id))).toEqual(on ? [1, 1, 1] : [0, 0, 0]);
      if (on) count++;
    }
    expect(count).toBe(22 * 2 * 2); // 22 clipped panels, two triangles, both windings
    const origin = new THREE.Vector3(-20.23, -41.25, -114.87);
    const direction = new THREE.Vector3(-17.85, -42.02, -117.9).sub(origin).normalize();
    const hits = new THREE.Raycaster(origin, direction, 0, 4.5).intersectObject(mesh);
    expect(hits.length).toBeGreaterThanOrEqual(2);
    expect(hits[0]!.distance).toBeCloseTo(3.93, 1);
    for (const hit of hits.slice(0, 2)) expect(mask.getX(hit.face!.a)).toBe(1);
    const again = dressE27Piers([mesh], floor);
    expect(again).toMatchObject({ piers: 0, ends: 0 });
    again.dispose();
    expect(mesh.geometry).toBe(painted);
  } finally {
    finish.dispose(); finish.dispose();
    expect(mesh.geometry).toBe(source);
    expect(mesh.material).toBe(prior);
    expect(disposeGeometry).toHaveBeenCalledOnce();
    expect(disposeMaterial).toHaveBeenCalledOnce();
    mesh.dispose(); source.dispose(); front.dispose(); back.dispose(); prior.dispose(); base.dispose();
  }
});

it("keeps the cladding hook and removes its post-film stripe on enamel only", () => {
  const base = new THREE.MeshStandardMaterial();
  base.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace("#include <opaque_fragment>",
      "float stripeCoverage = .8;\n#include <opaque_fragment>");
  };
  const prior = twin(base);
  const source = new THREE.BufferGeometry();
  source.setAttribute("position", new THREE.Float32BufferAttribute([
    -17.26, floor, -117.18, -17.6, floor, -117.07, -17.6, floor + 3.6, -117.07,
  ], 3));
  const mesh = new THREE.Mesh(source, prior);
  mesh.position.y = .1;
  const wrong = dressE27Piers([mesh], floor);
  expect(wrong.piers).toBe(0);
  expect(mesh.geometry).toBe(source);
  wrong.dispose();
  mesh.position.y = 0;
  const finish = dressE27Piers([mesh], floor);
  try {
    expect(finish.piers).toBe(1);
    expect(mesh.material.customProgramCacheKey()).not.toBe(prior.customProgramCacheKey());
    const shader = { ...THREE.ShaderLib.standard } as unknown as THREE.WebGLProgramParametersWithUniforms;
    mesh.material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
    expect(shader.vertexShader).toContain("vE27Enamel = e27Enamel;");
    expect(shader.fragmentShader).toContain("float astraBr =");
    expect(shader.fragmentShader).toContain("float stripeCoverage = .8;");
    expect(shader.fragmentShader).toContain("if (vE27Enamel > .5) stripeCoverage = 0.");
    expect(shader.fragmentShader).toContain("#include <opaque_fragment>");
  } finally {
    finish.dispose(); source.dispose(); prior.dispose(); base.dispose();
  }
});
