// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import type { SceneContext } from "@gteki/scene-api";
import { parseStationFiles } from "@gteki/schema";
import * as THREE from "three";
import { expect, it } from "vitest";
import { enuToRenderer } from "../../../../packages/geo/src/index.ts";
import manifest from "../../gteki/station.json";
import graph from "../../gteki/graph.json";
import pois from "../../gteki/pois.json";
import tenants from "../../gteki/tenants.json";
import { ikebukuroDepatoLayouts, previewBundle } from "./pilot.ts";
import { buildTobuInterior } from "./tobu-interior.ts";
import { tobuJrReservation } from "./tobu-jr-reservation.ts";

const station = parseStationFiles(manifest, graph, pois, tenants);
if (!station.ok) throw new Error("Ikebukuro station files failed validation");
const bundle = previewBundle(station.bundle);
const plan = ikebukuroDepatoLayouts().find(l => l.input.store.id === "tobu-ikebukuro")!;
const floor = plan.height("1F"), clear = 3.8;
const well = tobuJrReservation(plan.input.footprint).stairwell(floor, floor + clear, plan.height("2F"));
const { x0, x1, z0, z1 } = well.box;

it.each(["low", "high"] as const)("clads only the exterior of the existing 1F stairwell on %s", quality => {
  const ctx = { THREE, bundle, enuToRenderer, quality, previewNext: true } as SceneContext;
  const interior = buildTobuInterior(ctx, plan);
  const camera = new THREE.PerspectiveCamera();
  const visit = () => {
    interior.setAvatar({ x: x0 - 1, y: floor, z: (z0 + z1) / 2 });
    interior.update(camera);
    return interior.root.getObjectByName("jr-stairwell-1F") as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  };
  try {
    const mesh = visit(), { geometry, material } = mesh;
    expect(mesh.visible).toBe(true);
    expect(mesh.children).toHaveLength(0);
    expect(geometry.groups).toHaveLength(0);
    expect(material).toBeInstanceOf(THREE.MeshBasicMaterial);
    expect(material).toMatchObject({ side: THREE.DoubleSide, vertexColors: true, depthTest: true, depthWrite: true, transparent: false, map: null });

    // The first four boxes of the visual still exactly match the enclosure collider. The remaining
    // two horizontal quads close the JR stair from above and must not receive the retail finish.
    const p = geometry.getAttribute("position"), n = geometry.getAttribute("normal"), color = geometry.getAttribute("color");
    const panel = geometry.getAttribute("tobuPanel");
    expect(p.count).toBe(4 * 36 + 12);
    expect(interior.colliders.some(({ geometry: g }) => {
      const points = g.getAttribute("position");
      return points.count === 4 * 36 && points.array.every((v, i) => v === p.array[i]);
    })).toBe(true);
    expect(interior.colliders.every(o => !o.geometry.hasAttribute("tobuPanel"))).toBe(true);
    const stationColor = new THREE.Vector3(...new THREE.Color("#c6c9c4").toArray());
    const covered = new Set<string>();
    let inside = 0;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i), nx = n.getX(i), nz = n.getZ(i);
      const eastWest = Math.abs(nx) > .99;
      const outer = eastWest ? Math.abs(x - (nx < 0 ? x0 - .08 : x1 + .08)) < .00002 :
        Math.abs(nz) > .99 && Math.abs(z - (nz < 0 ? z0 - .08 : z1 + .08)) < .00002;
      if (outer) {
        covered.add(`${nx},${nz}`);
        // The overlapping corner returns and broad panels sample identical metre coordinates.
        expect(panel.getX(i)).toBeCloseTo((eastWest ? z - z0 : x - x0) + .08, 4);
        expect(panel.getY(i)).toBeCloseTo(p.getY(i) - floor, 4);
        expect(panel.getZ(i)).toBeCloseTo((eastWest ? z1 - z0 : x1 - x0) + .16, 4);
      } else {
        expect(panel.getZ(i)).toBe(0);
        if (i >= 144 || Math.abs(nx) + Math.abs(nz) > .99) {
          expect(new THREE.Vector3().fromBufferAttribute(color, i).distanceToSquared(stationColor)).toBeLessThan(1e-10);
          inside++;
        }
      }
    }
    expect(inside).toBe(4 * 6 + 12);
    expect(covered.size).toBe(4);

    const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.basic.vertexShader,
      fragmentShader: THREE.ShaderLib.basic.fragmentShader } as THREE.WebGLProgramParametersWithUniforms;
    material.onBeforeCompile(shader, null as never);
    expect(shader.uniforms.tobuClear!.value).toBeCloseTo(clear);
    expect(shader.vertexShader).toContain("vTobuPanel = tobuPanel;");
    expect(shader.fragmentShader).toContain("gl_FrontFacing && vTobuPanel.z > 0.");
    expect(shader.fragmentShader).toContain("vTobuPanel.y <= tobuClear");
    expect(shader.fragmentShader).toContain("fwidth(vTobuPanel.xy)");
    expect(shader.fragmentShader).toContain("#include <opaque_fragment>");

    let disposed = 0;
    material.addEventListener("dispose", () => disposed++);
    interior.update(camera, 0, 0, false);
    expect(disposed).toBe(1);
    expect(interior.root.getObjectByName(mesh.name)).toBeUndefined();
    const reloaded = visit();
    expect(reloaded.geometry.getAttribute("tobuPanel")).toBe(panel);
    expect(reloaded.material).not.toBe(material);
    expect(reloaded.material.customProgramCacheKey()).toBe(material.customProgramCacheKey());
  } finally { interior.dispose(); }
}, 15_000);
