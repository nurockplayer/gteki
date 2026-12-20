// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
// The PLATEAU exterior constrains each detached display volume. The storey
// heights and rooms remain illustrative. No inference about access or routes.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { Matrix4, Mesh, ShapeUtils, Vector2, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { expect, it } from "vitest";
import source from "../../../../docs/gis/context/ikebukuro-landmarks-next.json";
import type { PlanPoint } from "./layout.ts";
import { ikebukuroDepatoLayouts } from "./pilot.ts";
import { upperGalleryPlan } from "./upper-gallery.ts";

async function shell(names: readonly ("lumine" | "tobu" | "esola" | "parco" | "seibu" | "pparco")[]) {
  const bytes = readFileSync(new URL("../../gteki/assets/ikebukuro_landmarks_next.glb", import.meta.url));
  expect(createHash("sha256").update(bytes).digest("hex")).toBe(source.outputSha256);
  expect([source.frame, source.lod, source.navigationUse]).toEqual(["ikebukuro-station-enu-v0", "LOD2", "NOT_FOR_ROUTING"]);
  const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, "");
  scene.updateMatrixWorld(true);
  const faces: Vector3[][] = [];
  const edges = new Map<string, { ends: Vector3[]; uses: number; balance: number }>();
  for (const name of names) {
    const mesh = scene.getObjectByName(name);
    if (!(mesh instanceof Mesh)) throw new Error("Missing landmark " + name);
    expect(mesh.matrixWorld.equals(new Matrix4())).toBe(true); // native E, TP, South
    expect(mesh.geometry.index).toBeNull();
    const p = mesh.geometry.getAttribute("position");
    expect(p.count).toBe(source.bounds[name].triangles * 3);
    for (let i = 0; i < p.count; i += 3) {
      const face = [i, i + 1, i + 2].map(j => new Vector3().fromBufferAttribute(p, j));
      faces.push(face);
      face.forEach((a, j) => {
        const b = face[(j + 1) % 3]!, u = a.toArray().join(), v = b.toArray().join();
        const key = u < v ? u + "/" + v : v + "/" + u;
        const edge = edges.get(key) ?? { ends: [a, b], uses: 0, balance: 0 };
        edge.uses++;
        edge.balance += u < v ? 1 : -1;
        edges.set(key, edge);
      });
    }
  }
  // The west GLB has holes elsewhere. Reject their full vertical projections
  // locally rather than closing gaps or assuming a globally watertight model.
  const open = [...edges.values()].filter(e => e.uses !== 2 || e.balance !== 0).map(e => e.ends);
  return { faces, open };
}

// Clip a face (even a vertical wall) or edge to a CCW triangular column.
// Linear TP varies between the extrema of the resulting polygon's vertices.
function clip(polygon: Vector3[], column: Vector2[]) {
  for (let i = 0; i < 3 && polygon.length; i++) {
    const a = column[i]!, b = column[(i + 1) % 3]!;
    const side = (p: Vector3) => (b.x - a.x) * (p.z - a.y) - (b.y - a.y) * (p.x - a.x);
    const out: Vector3[] = [];
    for (let j = 0; j < polygon.length; j++) {
      const p = polygon[j]!, q = polygon[(j + 1) % polygon.length]!;
      const s = side(p), t = side(q);
      if (s >= 0) out.push(p);
      if ((s < 0) !== (t < 0)) out.push(p.clone().lerp(q, s / (s - t)));
    }
    polygon = out;
  }
  return polygon;
}

function fits(model: Awaited<ReturnType<typeof shell>>, ring: PlanPoint[], tp: number) {
  const points = ring.map(p => new Vector2(...p));
  const columns = ShapeUtils.triangulateShape(points, []).map(ids => ids.map(i => points[i]!));
  const area = Math.abs(ShapeUtils.area(points));
  if (!(area > 0) || Math.abs(columns.reduce((s, c) => s + ShapeUtils.area(c), 0) - area) > 1e-7) return false;
  return columns.every(column => {
    if (model.open.some(edge => clip(edge, column).length)) return false;
    const size = ShapeUtils.area(column);
    const tolerance = Math.min(size * 1e-6, 1e-7);
    let below = 0, above = 0;
    const seams = new Map<number, number>();
    for (const face of model.faces) {
      const part = clip(face, column);
      if (!part.length) continue;
      const heights = part.map(v => v.y), lo = Math.min(...heights), hi = Math.max(...heights);
      const signed = ShapeUtils.area(part.map(v => new Vector2(v.x, v.z)));
      if (hi < tp - 0.0001) below += signed;
      else if (lo > tp + 3.8 + 0.0001) above -= signed;
      else if (face.some(v => v.y !== lo)) return false; // a sloping roof or wall entering the room
      else seams.set(lo, (seams.get(lo) ?? 0) + signed);
    }
    // Without open edges or crossing walls the winding is constant over this
    // column. Its integral must cover the entire area once from both sides.
    // Only opposite horizontal caps at the exact same TP can cancel inside.
    return Math.abs(below - size) < tolerance && Math.abs(above - size) < tolerance &&
      [...seams.values()].every(net => Math.abs(net) < tolerance);
  });
}

for (const { id, names, last } of [
  // The west building is split by triangle centroid for materials only.
  { id: "lumine-ikebukuro", names: ["lumine", "tobu"], last: 10 },
  { id: "esola-ikebukuro", names: ["esola"], last: 8 },
  // Likewise the east building is split by material, while P’PARCO is a separate solid.
  { id: "ikebukuro-parco", names: ["parco", "seibu"], last: 8 },
  { id: "seibu-ikebukuro", names: ["seibu", "parco"], last: 7 },
  { id: "ikebukuro-pparco", names: ["pparco"], last: 8 },
] as const) {
  it(`${id} encloses each whole upper gallery and its 3.8 m clear height`, async () => {
    const model = await shell(names);
    const base = ikebukuroDepatoLayouts().find(p => p.input.store.id === id)!;
    for (let n = 2; n <= last; n++) {
      const level = n + "F", plan = upperGalleryPlan(id, level);
      if (!plan) throw new Error("Missing gallery " + level);
      const ring = plan.plate(level).footprint, tp = plan.height(level);
      expect(tp).toBeCloseTo(base.height("1F") + (n - 1) * (id === "ikebukuro-parco" ? 4.25 : 4.5), 8);
      expect(fits(model, ring, tp), level).toBe(true);
      if (n === last) {
        if (id === "seibu-ikebukuro") {
          const lower = upperGalleryPlan(id, "6F")!;
          expect(fits(model, lower.plate("6F").footprint, tp), "6F plate crosses the lower roof at 7F").toBe(false);
        }
        expect(fits(model, base.plate("1F").footprint, tp), "uncut street plate at upper TP").toBe(false);
        expect(fits(model, ring, 1 + Math.max(...names.map(name => source.bounds[name].max[1]!))), "above roof").toBe(false);
      }
    }
  });
}
