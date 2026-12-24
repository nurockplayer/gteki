// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import * as THREE from "three";
import { expect, it } from "vitest";
import { roleOf } from "@gteki/scene-api";
import { loadBundle } from "../../../packages/godot/src/load-bundle.ts";
import { loadScene } from "../../../packages/godot/src/route-clip-audit.ts";
import { surveyedTreads } from "./surveyedStairs.ts";

const compile = (material: THREE.Material) => {
  const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.basic.vertexShader,
    fragmentShader: THREE.ShaderLib.basic.fragmentShader } as THREE.WebGLProgramParametersWithUniforms;
  material.onBeforeCompile(shader, null as never);
  expect(shader.fragmentShader).toContain("#include <opaque_fragment>");
  return shader;
};

it.each(["low", "high"] as const)("finishes the retained walls at x39 without blocking the measured stair068 on %s", async quality => {
  const bundle = await loadBundle("stations/ikebukuro");
  const scene = await loadScene("ikebukuro", bundle, quality, false);
  let disposed = 0;
  try {
    const shell = scene.root.getObjectByName("ikebukuro-exit-stair-enclosures") as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
    const { geometry, material } = shell;
    const p = geometry.getAttribute("position"), part = geometry.getAttribute("x39Part");
    expect(geometry.groups).toHaveLength(0);
    expect(material).toMatchObject({ side: THREE.DoubleSide, vertexColors: true, depthWrite: true, transparent: false, map: null });
    const blocker = scene.cameraBlockers!.find(m => m instanceof THREE.Mesh && m.geometry === geometry);
    expect(blocker?.userData.gteki_role).toBe("camera_blocker");
    const twins = scene.root.userData.gteki_gtao_depth_twins as { mesh: THREE.Mesh; original: THREE.Material }[];
    expect(twins.find(t => t.mesh === shell)?.original).toBe(material);
    const counts = [0, 0, 0, 0, 0];
    for (let i = 0; i < p.count; i++) {
      const k = part.getX(i);
      counts[k] = counts[k]! + 1;
      if (!k) continue;
      expect(p.getX(i)).toBeGreaterThan(168); // Never exit 35.
      const axis = k === 1 ? p.getZ(i) : k === 2 ? p.getX(i) : p.getY(i);
      const planes = k === 1 ? [178.31, 182.55] : k === 2 ? [168.1, 176.35] : k === 3 ? [35.05] : [32.646];
      expect(planes.some(value => Math.abs(value - axis) < 0.00002)).toBe(true);
    }
    expect(counts.slice(1)).toEqual([24, 12, 6, 6]); // Four long panels, two ends, one roof, one landing.
    const surface = compile(material);
    expect(surface.vertexShader).toContain("vec4(position, x39Part)");
    expect(surface.fragmentShader).toContain("if (vX39.w > .5)");
    const rails = shell.children.filter(m => m instanceof THREE.Mesh && m.geometry instanceof THREE.CylinderGeometry) as THREE.Mesh<THREE.CylinderGeometry, THREE.MeshBasicMaterial>[];
    expect(rails).toHaveLength(28);
    const rail = rails[0]!;
    expect(new Set(rails.map(m => m.material)).size).toBe(1);
    expect(compile(rail.material).fragmentShader).toContain("railReflection39");
    for (const resource of [geometry, material, rail.geometry, rail.material]) resource.addEventListener("dispose", () => disposed++);

    // The two real approach views, at the last guided point, 68° vertical field of view.
    const { geometry: line } = bundle.edges.find(e => e.id === "s39_f__x39")!;
    const top = line!.at(-1)!, previous = line!.at(-2)!;
    const eye = new THREE.Vector3(top.x, top.z! + 1.62, -top.y);
    const up = new THREE.Vector3(top.x - previous.x, 0, previous.y - top.y).normalize();
    const visible: THREE.Mesh[] = [];
    const ray = new THREE.Raycaster(eye, up.clone(), .025, 6);
    scene.root.traverseVisible(o => { if (o instanceof THREE.Mesh && ray.layers.test(o.layers)) visible.push(o); });
    for (const [sign, slope, x, y, z] of [[1, -.10, 174.57, 34.048, 178.31], [-1, -.34, 168.1, 32.689, 180.467]] as const) {
      ray.set(eye, up.clone().multiplyScalar(sign).setY(slope).normalize());
      const hit = ray.intersectObjects(visible, false)[0]!;
      expect(hit.object.uuid, hit.object.name).toBe(shell.uuid);
      expect(hit.point.distanceTo(new THREE.Vector3(x, y, z))).toBeLessThan(.002);
      expect(part.getX(hit.face!.a)).toBe(sign === 1 ? 1 : 2);
    }
    const [id, tp, ax, an, , , , , dx, dn] = surveyedTreads.s39_f__x39!.at(-1)!;
    expect(id).toBe("stair068");
    const tread = new THREE.Vector3((ax + dx) / 2, tp, -(an + dn) / 2);
    const down = tread.clone().sub(eye).normalize();
    expect(Math.asin(-down.y)).toBeGreaterThan(Math.atan(.34) + THREE.MathUtils.degToRad(34));
    ray.set(eye, down);
    const hit = ray.intersectObjects(visible, false)[0]!;
    expect(hit.object.userData.gteki_source, hit.object.name).toBe("plateau");
    expect(roleOf(hit.object)).toBe("stairs_ramps");
    expect(hit.point.distanceTo(tread)).toBeLessThan(.002);
  } finally { scene.dispose?.(); }
  expect(disposed).toBe(4);
}, 30_000);
