import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { WALKER_BODY } from "@gteki/scene-api";
import graph from "../gteki/graph.json";
import { buildExit32Finish } from "./exit32_finish.ts";
import { ringDistance, ringSides, X32_MOUTH } from "./exit32_mouth.ts";

const { inner, outer, lowerCeiling, top, headroom, roof } = X32_MOUTH;
const render = (e: number, n: number, tp: number) => new THREE.Vector3(e, tp, -n);
const build = () => buildExit32Finish(THREE, render);
const inside = ringDistance(outer), sides = ringSides(inner);
const epsilon = 0.00005; // float32 rounding at E 160 m

describe("Ikebukuro 32 · illustrative finish at the PLATEAU opening", () => {
  it("joins the surveyed rim without covering a tread, the upper landing or the open headroom", () => {
    const { mesh, dispose } = build();
    const p = mesh.geometry.getAttribute("position");
    const points = Array.from({ length: p.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(p, i));
    for (const xy of [...inner, ...outer]) {
      const corner = render(...xy, top);
      expect(points.some(v => v.distanceTo(corner) < epsilon)).toBe(true);
    }
    expect(points.every(v => inside(v.x, -v.z) >= -epsilon && v.y >= lowerCeiling - epsilon && v.y <= roof)).toBe(true);
    const x32 = graph.nodes.find((node) => node.id === "x32")!.position;
    const body = render(x32.x, x32.y, top);
    let clearance = Infinity, intrusions = 0, degenerate = 0;
    const closest = new THREE.Vector3();
    for (let i = 0; i < points.length; i += 3) {
      const tri = points.slice(i, i + 3);
      const face = new THREE.Triangle(tri[0]!, tri[1]!, tri[2]!);
      if (face.getArea() < 1e-10) degenerate++;
      if (tri.every(v => v.y >= headroom - epsilon)) continue;
      // The entire triangle must stay behind one side, not just its three vertices.
      if (!sides.some(side => tri.every(v => side(v.x, -v.z) <= epsilon))) intrusions++;
      if (tri.every(v => v.y <= top + epsilon)) continue; // flush sill and slab returns
      for (const h of [0.20, 0.65, 0.94, 1.1, 1.46, WALKER_BODY.bodyTopM]) {
        body.y = top + h;
        clearance = Math.min(clearance, face.closestPointToPoint(body, closest).distanceTo(body));
      }
    }
    expect({ intrusions, degenerate }).toEqual({ intrusions: 0, degenerate: 0 });
    expect(clearance).toBeGreaterThan(WALKER_BODY.radiusM);
    dispose();
  });

  it("guards both long sides and the back above the buried flight, with no rail across the north exit", () => {
    const { mesh, dispose } = build();
    const at = (i: number, height: number) => render(...inner[i]!, top + height);
    for (const height of [0.25, 0.90]) {
      const center = at(0, height).lerp(at(2, height), 0.5);
      for (let side = 0; side < 4; side++) {
        const middle = at(side, height).lerp(at((side + 1) % 4, height), 0.5);
        const ray = new THREE.Raycaster(center, middle.clone().sub(center).normalize());
        expect(ray.intersectObject(mesh).length > 0, `side ${side}`).toBe(side !== 2);
      }
    }
    dispose();
  });

  it("keeps a legible marker in the ascent and arrival views without a crossbar in the eye line", () => {
    const { mesh, dispose } = build();
    const p = mesh.geometry.getAttribute("position"), colors = mesh.geometry.getAttribute("color");
    // Recorded portrait follow cameras at frames 133 and 147. Check against this new mesh only.
    for (const [x, y, z, yaw, lintel] of [[158.29, 32.12, -109.35, 7.22, true], [158.95, 33.56, -114.06, 57.79, false]] as const) {
      const camera = new THREE.PerspectiveCamera(65, 390 / 844, 0.05, 300);
      camera.position.set(x, y, z);
      camera.rotation.set(THREE.MathUtils.degToRad(-3.95), THREE.MathUtils.degToRad(yaw), 0, "YXZ");
      camera.updateMatrixWorld();
      const plate: THREE.Vector3[] = [];
      for (let i = 0; i < p.count; i++) {
        if ((p.getY(i) > headroom) === lintel && colors.getX(i) > 0.9 && colors.getZ(i) < 0.08)
          plate.push(new THREE.Vector3().fromBufferAttribute(p, i));
      }
      expect(plate).toHaveLength(6);
      const center = new THREE.Box3().setFromPoints(plate).getCenter(new THREE.Vector3());
      const hit = new THREE.Raycaster(camera.position, center.clone().sub(camera.position).normalize()).intersectObject(mesh)[0]!;
      expect(hit.point.distanceTo(center)).toBeLessThan(0.02);
      const ndc = new THREE.Box3().setFromPoints(plate.map(v => v.project(camera)));
      expect(ndc.min.x).toBeGreaterThan(-1); expect(ndc.max.x).toBeLessThan(1);
      expect(ndc.min.y).toBeGreaterThan(-1); expect(ndc.max.y).toBeLessThan(1);
      expect((ndc.max.x - ndc.min.x) * 195).toBeGreaterThan(30);
      expect((ndc.max.y - ndc.min.y) * 422).toBeGreaterThan(16);
    }
    dispose();
  });

  it("uses a single non-colliding draw with a depth twin and releases all three resources", () => {
    const finish = build();
    const { mesh } = finish;
    expect(mesh.children).toHaveLength(0);
    expect(mesh.geometry.groups).toHaveLength(0);
    expect(mesh.userData).toMatchObject({ gteki_role: "stairs_ramps", gteki_source: "procedural" });
    expect(Object.keys(finish).sort()).toEqual(["dispose", "mesh"]);
    const twin = mesh.userData.gteki_gtao_twin as THREE.MeshNormalMaterial;
    let released = 0;
    for (const resource of [mesh.geometry, mesh.material, twin]) resource.addEventListener("dispose", () => released++);
    finish.dispose();
    expect(released).toBe(3);
  });
});
