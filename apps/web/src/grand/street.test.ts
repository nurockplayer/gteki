// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/** Each caller's deck parapet opens where that caller's own hall stands. */
import * as THREE from "three";
import { expect, it, vi } from "vitest";
import { Kit, seeded } from "./kit.ts";
import type { P2 } from "./nav.ts";
import { EXPLORER_SOUTH, EXIT_W, EXITS, HALL, S, Y } from "./plan.ts";
import { buildStreet } from "./street.ts";

/** A canvas whose 2D context draws nothing, enough for the road inference. */
function canvasStub() {
  const paint = new Proxy({}, {
    get: (_, key) => key === "getImageData" ? (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) })
      : key === "measureText" ? () => ({ width: 1 }) : () => {},
    set: () => true,
  });
  return { createElement: () => ({ width: 1, height: 1, getContext: () => paint }) };
}

/** Every drawn kit instance, with its colour and world position. */
function pieces(root: THREE.Object3D) {
  const out: { color: number; x: number; y: number; z: number }[] = [];
  const m = new THREE.Matrix4(), p = new THREE.Vector3();
  root.traverse(o => {
    if (!(o instanceof THREE.InstancedMesh) || !o.instanceColor) return;
    for (let i = 0; i < o.count; i++) {
      o.getMatrixAt(i, m);
      p.setFromMatrixPosition(m.premultiply(o.matrixWorld));
      out.push({ color: new THREE.Color().fromBufferAttribute(o.instanceColor, i).getHex(), x: p.x, y: p.y, z: p.z });
    }
  });
  return out;
}

/** The drawn parapet's rail bars and posts, and the deck's lamp poles. */
function parapet(root: THREE.Object3D) {
  const all = pieces(root);
  const rail = all.filter(p => p.color === 0x7b858a && p.y >= Y.south + 0.45 && p.y <= Y.south + 1.2);
  const lampPoles = all.filter(p => p.color === 0x3b4246 && p.y >= Y.south + 3 && p.y <= Y.south + 4);
  return { rail, lampPoles };
}

function built(kit: Kit) {
  const root = new THREE.Group();
  vi.stubGlobal("document", canvasStub());
  try {
    buildStreet(root, kit, [], seeded(2026));
  } finally { vi.unstubAllGlobals(); }
  root.add(kit.build());
  root.updateMatrixWorld(true);
  return root;
}

function builtExplorer(kit: Kit) {
  const ring = S.rect(-225, -40, -165, 300);
  const stairs: P2[][] = [
    [[-61, -212], [-58, -212], [-58, -207], [-61, -207]],
    [[-57, -151], [-45, -151], [-45, -141], [-57, -141]],
    ...EXITS.filter(e => e.id === "west").map(e => S.rect(e.u0, e.u1, EXIT_W.hole[0], EXIT_W.hole[1])),
  ];
  const root = new THREE.Group();
  vi.stubGlobal("document", canvasStub());
  try {
    buildStreet(root, kit, [], seeded(2026), ring, stairs, EXPLORER_SOUTH.frame);
  } finally { vi.unstubAllGlobals(); }
  root.add(kit.build());
  root.updateMatrixWorld(true);
  return root;
}

it("keeps the Grand street parapet and lamps clear of Grand's own hall mouth", () => {
  const { rail, lampPoles } = parapet(built(new Kit("street-test")));
  const at = (p: { x: number; z: number }) => S.from(p.x, p.z);
  const along = rail.map(at).filter(([, w]) => w > 150 && w < 176);
  // No rail bar or post stands across Grand's hall mouth.
  expect(along.filter(([u]) => u > HALL.u0 && u < HALL.u1).map(([u, w]) => `u ${u.toFixed(1)} w ${w.toFixed(1)}`)).toEqual([]);
  // West of the hall, where the Explorer's hall frame had shifted the gap, the parapet stands again as on main.
  expect(along.filter(([u]) => u > -30 && u < -2).length, "parapet west of the Grand hall").toBeGreaterThan(0);
  expect(along.filter(([u]) => u < HALL.u0 - 1.5).length, "west of the hall").toBeGreaterThan(0);
  expect(along.filter(([u]) => u > HALL.u1 + 1.5).length, "east of the hall").toBeGreaterThan(0);
  const poles = lampPoles.map(at).filter(([u, w]) => w > 150 && w < 176);
  expect(poles.filter(([u]) => u > HALL.u0 && u < HALL.u1).map(([u, w]) => `u ${u.toFixed(1)} w ${w.toFixed(1)}`), "lamps in the Grand hall mouth").toEqual([]);
});

it("keeps the Explorer street's parapet gap where the Explorer's own hall stands", () => {
  const { rail } = parapet(builtExplorer(new Kit("street-test")));
  const F = EXPLORER_SOUTH.frame;
  const along = rail.map(p => F.from(p.x, p.z)).filter(([u, w]) => w > 150 && w < 170 && u > HALL.u0 - 60 && u < HALL.u1 + 60);
  expect(along.filter(([u]) => u > HALL.u0 && u < HALL.u1).map(([u, w]) => `u ${u.toFixed(1)} w ${w.toFixed(1)}`)).toEqual([]);
  expect(along.filter(([u]) => u < HALL.u0 - 1.5).length, "west of the hall").toBeGreaterThan(0);
  expect(along.filter(([u]) => u > HALL.u1 + 1.5).length, "east of the hall").toBeGreaterThan(0);
});