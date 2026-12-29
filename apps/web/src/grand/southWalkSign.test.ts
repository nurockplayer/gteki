// @vitest-environment jsdom
// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import * as THREE from "three";
import { expect, it, vi } from "vitest";
import { parseStationFiles } from "@gteki/schema";
import { nodeDisplayZ } from "@gteki/navigation";
import sjkStation from "../../../../stations/shinjuku/gteki/station.json" with { type: "json" };
import sjkGraph from "../../../../stations/shinjuku/gteki/graph.json" with { type: "json" };
import sjkPois from "../../../../stations/shinjuku/gteki/pois.json" with { type: "json" };
import sjkTenants from "../../../../stations/shinjuku/gteki/tenants.json" with { type: "json" };
import shinjukuPlan from "../../../../stations/shinjuku/data/plan.json" with { type: "json" };
import { buildStation } from "../../../../stations/shinjuku/scene/build.ts";
import type { Plan } from "../../../../stations/shinjuku/scene/layout.ts";
import { dressAstraB1 } from "../explorer/astraB1.ts";
import { stationCrossing } from "../ui/stationCrossing.ts";
import { southWalk } from "./southWalk.ts";

// Player cameras read back from the running desktop (b1view) and 390x844 low-tier (b1low) builds on 2026-12-29 JST,
// as corridor u, w and height above the B1 gate floor in metres.
const STAIR_SIDE = [
  ["desktop 10-back-settled", -66.75931, 142.92244, 3.97271],
  ["desktop 11-down-settled / 10-opening", -66.02529, 141.77416, 3.98737],
  ["low 10-back-settled", -66.85491, 142.92095, 3.96092],
  ["low 11-down-settled / 10-opening", -66.05608, 141.82838, 3.97202],
] as const;
const GATE_SIDE = [
  ["desktop 05-gate-facing", -86.17468, 139.10805, 0.95],
  ["low 05-gate-facing", -86.36940, 139.06816, 0.95],
  ["low 05-full-gate", -89.13795, 138.98502, 0.95],
  ["desktop 05-full-gate", -89.31008, 139.01051, 0.95],
] as const;

it("keeps the public B1 soffit out of every sight line to the first hanging sign, from the stairs and from the gate", () => {
  const context = new Proxy({}, { get: (_, key) => key === "createLinearGradient" || key === "createRadialGradient" ? () => ({ addColorStop() {} })
    : key === "measureText" ? () => ({ width: 10 }) : () => undefined, set: () => true });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as CanvasRenderingContext2D);
  const bundle = parseStationFiles(sjkStation, sjkGraph, sjkPois, sjkTenants).bundle!;
  const crossing = stationCrossing("shinjuku", bundle)!;
  const gate = bundle.nodes.find(n => n.id === crossing.node)!;
  const height = nodeDisplayZ(gate, bundle.floors.find(f => f.id === gate.floorId));
  const station = buildStation(bundle, shinjukuPlan as unknown as Plan, { quality: "low" } as never);
  station.root.updateMatrixWorld(true);
  const undress = dressAstraB1(station.root, new THREE.PerspectiveCamera(), "", false);
  const walk = southWalk({ ...gate.position, z: height.z, zKnown: height.known, floorId: gate.floorId, stepIndex: 0 }, crossing.heading, 1, false);
  const leg = walk.build(station.root);

  // Corridor frame from the walk's own guide points: (-74,139), (25,139) and (25,123).
  const world = (p: { x: number; y: number; z: number }) => new THREE.Vector3(p.x, p.z, -p.y);
  const foot = world(walk.points[0]!), hall = world(walk.points[7]!), turn = world(walk.points[8]!);
  const U = hall.clone().sub(foot).setY(0).normalize(), W = hall.clone().sub(turn).setY(0).normalize();
  const at = (u: number, w: number, h: number) => foot.clone().setY(height.z + h).addScaledVector(U, u + 74).addScaledVector(W, w - 139);
  const local = (v: THREE.Vector3) => { const d = v.clone().sub(foot); return { u: d.dot(U) - 74, w: d.dot(W) + 139, h: v.y - height.z }; };

  // The sign as built: every vertex of the hall within its housing, both faces included.
  const sign: THREE.Vector3[] = [];
  const instance = new THREE.Matrix4();
  leg.group.traverse(o => {
    if (!(o instanceof THREE.Mesh)) return;
    const position = o.geometry.attributes.position as THREE.BufferAttribute;
    for (let k = 0; k < (o instanceof THREE.InstancedMesh ? o.count : 1); k++) {
      const m = o.matrixWorld.clone();
      if (o instanceof THREE.InstancedMesh) { o.getMatrixAt(k, instance); m.multiply(instance); }
      for (let i = 0; i < position.count; i++) {
        const v = new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(m), p = local(v);
        if (Math.abs(p.u + 78) < 0.1 && p.w > 137.5 && p.w < 142.5 && p.h > 2.6 && p.h < 3.44) sign.push(v);
      }
    }
  });
  const range = (f: (p: { u: number; w: number; h: number }) => number) => { const all = sign.map(v => f(local(v))); return [Math.min(...all), Math.max(...all)]; };
  const [u0, u1] = range(p => p.u), [w0, w1] = range(p => p.w), [h0, h1] = range(p => p.h);
  expect([u0, u1, w0, w1, h0, h1].map(x => +x!.toFixed(2))).toEqual([-78.08, -77.92, 137.56, 142.44, 2.67, 3.43]);
  // Both faces across the whole board, text and arrow included, as well as the case's own vertices.
  const targets = [...sign];
  for (const u of [u0!, u1!]) for (let i = 0; i <= 12; i++) for (let j = 0; j <= 6; j++) targets.push(at(u, w0! + (w1! - w0!) * i / 12, h0! + (h1! - h0!) * j / 6));

  const soffits: THREE.Mesh[] = [];
  station.root.getObjectByName("level-B1")!.traverse(o => { if (o instanceof THREE.Mesh && (o.material as THREE.Material).name === "astra-b1-soffit") soffits.push(o); });
  expect(soffits.length).toBeGreaterThan(0);
  const uniforms = (soffits[0]!.material as THREE.ShaderMaterial).uniforms;
  // The soffit shader drops a fragment strictly inside this rectangle.
  const dropped = (p: THREE.Vector3) => {
    const f = uniforms.cutFrame!.value as THREE.Vector4, h = uniforms.cutHalf!.value as THREE.Vector2;
    const x = p.x - f.x, z = p.z - f.y;
    return Math.abs(x * f.z + z * f.w) < h.x && Math.abs(z * f.z - x * f.w) < h.y;
  };
  const ray = new THREE.Raycaster();
  const sight = (cameras: readonly (readonly [string, number, number, number])[]) => {
    let crossed = 0;
    const blocked: string[] = [];
    for (const [name, u, w, h] of cameras) {
      const eye = at(u, w, h);
      for (const target of targets) {
        const reach = target.clone().sub(eye);
        ray.set(eye, reach.clone().normalize());
        ray.far = reach.length();
        for (const hit of ray.intersectObjects(soffits, false)) {
          crossed++;
          if (!dropped(hit.point)) { const p = local(hit.point), t = local(target); blocked.push(`${name}: soffit at u=${p.u.toFixed(3)} w=${p.w.toFixed(3)} hides u=${t.u.toFixed(3)} w=${t.w.toFixed(3)} H=${t.h.toFixed(3)}`); }
        }
      }
    }
    return { crossed, blocked };
  };

  // On the flight, looking back at the sign.
  leg.update(at(-67.97034, 141.89222, 3.015), 0, true);
  const stairs = sight(STAIR_SIDE);
  // Walking up to the corridor from the gate, before entering it.
  leg.update(at(-88, 139, 0), 0, undefined);
  expect(leg.group.visible).toBe(true);
  const gateSide = sight(GATE_SIDE);
  leg.dispose();
  undress();

  expect(stairs.crossed).toBeGreaterThan(0);
  expect(gateSide.crossed).toBeGreaterThan(0);
  expect(stairs.blocked.slice(0, 5)).toEqual([]);
  expect(gateSide.blocked.slice(0, 5)).toEqual([]);
}, 60_000);
