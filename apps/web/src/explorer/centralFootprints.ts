// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import * as THREE from "three";

import type { CentralTrail } from "../ui/centralTrail.ts";

// A cat's tracks, oriented back towards the line. Each print sits on an
// actual sample of the player's walk. There is no link across a missing span.
function padGeometry() {
  const positions: number[] = [], colors: number[] = [];
  const mint = new THREE.Color(0xd4ff99), ink = new THREE.Color(0x173939);
  function oval(x: number, z: number, rx: number, rz: number) {
    const point = (i: number, scale: number, color: THREE.Color) => {
      const a = i * Math.PI / 6;
      positions.push(x + rx * scale * Math.cos(a), 0, z + rz * scale * Math.sin(a));
      colors.push(color.r, color.g, color.b);
    };
    for (let i = 0; i < 12; i++) {
      point(0, 0, mint); point(i + 1, .76, mint); point(i, .76, mint);
      point(i, .76, ink); point(i + 1, .76, ink); point(i, 1, ink);
      point(i + 1, .76, ink); point(i + 1, 1, ink); point(i, 1, ink);
    }
  }
  oval(0, .037, .071, .054);
  for (const side of [-1, 1]) {
    oval(.029 * side, -.058, .024, .035);
    oval(.078 * side, -.025, .021, .029);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  return geometry;
}

/** A single batch. Keep only the nearby history on the GPU, batched in one draw. */
export function centralFootprints(scene: THREE.Scene) {
  const prints = new THREE.InstancedMesh(padGeometry(), new THREE.MeshBasicMaterial({
    vertexColors: true, toneMapped: false, depthWrite: false, userData: { routeFloorOverlay: true },
  }), 40);
  prints.name = "central-walked-footprints";
  prints.raycast = () => {};
  // Above the vaulted North Link's floor (astraIkebukuroVault.ts, 0.5) in the same floor-overlay layer; the ribbon is 5.
  prints.renderOrder = 1;
  prints.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  prints.frustumCulled = false;
  prints.visible = false;
  const matrix = new THREE.Matrix4();
  scene.add(prints);
  let latest: ReturnType<CentralTrail["sample"]>;
  return {
    update(trace: CentralTrail) {
      if (latest === trace.sample(-1)) return;
      latest = trace.sample(-1);
      let count = 0;
      // Index from the route end so the marks stay anchored when one new
      // sample appears or is consumed. Local -Z points towards the older step.
      const newest = trace.length - 1 - (trace.length % 2);
      for (let i = newest; i > 0 && i > newest - 80; i -= 2) {
        const p = trace.sample(i)!, prev = trace.sample(i - 1)!;
        const dx = prev.x - p.x, dy = prev.y - p.y;
        if (Math.hypot(dx, dy) < .12 || Math.abs(p.z - prev.z) > .1) continue;
        matrix.makeRotationY(Math.atan2(-dx, dy)).setPosition(p.x, p.z + .035, -p.y);
        prints.setMatrixAt(count++, matrix);
      }
      prints.visible = count > 0;
      prints.count = count;
      prints.instanceMatrix.needsUpdate = true;
    },
    dispose() {
      prints.removeFromParent();
      prints.geometry.dispose();
      prints.material.dispose();
      prints.dispose();
    },
  };
}
