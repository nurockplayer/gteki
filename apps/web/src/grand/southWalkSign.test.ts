// @vitest-environment jsdom
// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import * as THREE from "three";
import { expect, it, vi } from "vitest";
import { parseStationFiles } from "@gteki/schema";
import sjkStation from "../../../../stations/shinjuku/gteki/station.json" with { type: "json" };
import sjkGraph from "../../../../stations/shinjuku/gteki/graph.json" with { type: "json" };
import sjkPois from "../../../../stations/shinjuku/gteki/pois.json" with { type: "json" };
import sjkTenants from "../../../../stations/shinjuku/gteki/tenants.json" with { type: "json" };
import shinjukuPlan from "../../../../stations/shinjuku/data/plan.json" with { type: "json" };
import { buildStation } from "../../../../stations/shinjuku/scene/build.ts";
import type { Plan } from "../../../../stations/shinjuku/scene/layout.ts";
import { dressAstraB1 } from "../explorer/astraB1.ts";
import { EXPLORER_SOUTH } from "./plan.ts";
import { southWalk } from "./southWalk.ts";

// Player cameras read back from the running desktop (b1view) and 390x844 low-tier (b1low) builds on 2026-12-29 JST,
// as hall u, w and height above B1 in metres. Taken in the old copy, whose first sign hung at u=-78: `along` below
// keeps each eye's distance from the sign, now at the end of the passage.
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

/** The sign board hangs here along the hall. */
const SIGN = -82.8;

it("keeps the public B1 soffit out of every sight line to the first hanging sign, from the stairs and from the gate", () => {
  const context = new Proxy({}, { get: (_, key) => key === "createLinearGradient" || key === "createRadialGradient" ? () => ({ addColorStop() {} })
    : key === "measureText" ? () => ({ width: 10 }) : () => undefined, set: () => true });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as CanvasRenderingContext2D);
  const bundle = parseStationFiles(sjkStation, sjkGraph, sjkPois, sjkTenants).bundle!;
  const station = buildStation(bundle, shinjukuPlan as unknown as Plan, { quality: "low", previewNext: true } as never);
  station.root.updateMatrixWorld(true);
  const undress = dressAstraB1(station.root, new THREE.PerspectiveCamera(), "", false);
  const leg = southWalk(1, false).build();
  const F = EXPLORER_SOUTH.frame, B1 = EXPLORER_SOUTH.b1;
  const at = (u: number, w: number, h: number) => { const [x, z] = F.to(u, w); return new THREE.Vector3(x, B1 + h, z); };
  const local = (v: THREE.Vector3) => { const [u, w] = F.from(v.x, v.z); return { u, w, h: v.y - B1 }; };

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
        if (Math.abs(p.u - SIGN) < 0.1 && p.w > 137.5 && p.w < 142.5 && p.h > 2.6 && p.h < 3.44) sign.push(v);
      }
    }
  });
  const range = (f: (p: { u: number; w: number; h: number }) => number) => { const all = sign.map(v => f(local(v))); return [Math.min(...all), Math.max(...all)]; };
  const [u0, u1] = range(p => p.u), [w0, w1] = range(p => p.w), [h0, h1] = range(p => p.h);
  expect([u0, u1, w0, w1, h0, h1].map(x => +x!.toFixed(2))).toEqual([-82.88, -82.72, 137.56, 142.44, 2.67, 3.43]);
  // Both faces across the whole board, text and arrow included, as well as the case's own vertices.
  const targets = [...sign];
  for (const u of [u0!, u1!]) for (let i = 0; i <= 12; i++) for (let j = 0; j <= 6; j++) targets.push(at(u, w0! + (w1! - w0!) * i / 12, h0! + (h1! - h0!) * j / 6));

  const soffits: THREE.Mesh[] = [];
  station.root.getObjectByName("level-B1")!.traverse(o => { if (o instanceof THREE.Mesh && (o.material as THREE.Material).name === "astra-b1-soffit") soffits.push(o); });
  expect(soffits.length).toBeGreaterThan(0);
  const ray = new THREE.Raycaster();
  const sight = (cameras: readonly (readonly [string, number, number, number])[]) => {
    const blocked: string[] = [];
    for (const [name, u, w, h] of cameras) {
      const eye = at(u + SIGN + 78, w, h);
      for (const target of targets) {
        const reach = target.clone().sub(eye);
        ray.set(eye, reach.clone().normalize());
        ray.far = reach.length();
        for (const hit of ray.intersectObjects(soffits, false)) {
          const p = local(hit.point), t = local(target);
          blocked.push(`${name}: soffit at u=${p.u.toFixed(3)} w=${p.w.toFixed(3)} hides u=${t.u.toFixed(3)} w=${t.w.toFixed(3)} H=${t.h.toFixed(3)}`);
        }
      }
    }
    return blocked;
  };

  const stairs = sight(STAIR_SIDE), gateSide = sight(GATE_SIDE);
  // The same rays do meet the soffit once a ceiling hangs across them.
  const cover = new THREE.Mesh(new THREE.PlaneGeometry(200, 200).rotateX(Math.PI / 2));
  cover.position.copy(at(SIGN, 140, 2.5));
  cover.updateMatrixWorld(true);
  soffits.push(cover);
  expect(sight(GATE_SIDE).length).toBeGreaterThan(0);
  leg.dispose();
  undress();

  expect(stairs.slice(0, 5)).toEqual([]);
  expect(gateSide.slice(0, 5)).toEqual([]);
}, 60_000);
