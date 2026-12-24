// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { stableHypot } from "./stable-hypot.ts";
import type { SceneContext } from "@gteki/scene-api";
import type { DepatoLayout, PlanPoint } from "../../ikebukuro/scene/depato/layout.ts";

// Keio's 1F guide (keionet.com/info/shinjuku/floor/01.html, read 2026-12-17 JST) puts cosmetics on the left and the
// women's shoe block on the right of the south entrance. It gives no shop XY and no order from this door, so the
// inlays and the suspended directory indicate sides only. The shared 1F islands already carry assigned goods,
// fittings and tenant panels. Do not put a department label or a second product on an arbitrary tenant's counter.
const DEPTH: readonly [number, number] = [0.5, 7.5];
const HALF: readonly [number, number] = [0.2, 1.9]; // across range, either side of the walking line
const LIFT = 0.012; // above the retail floor; the inlays are flat and never a collider
export const keioArrivalZones = [
  { id: "cosmetics-left", side: -1, color: "#e4cbc8", ink: "#522437", ja: "化粧品", en: "Cosmetics" },
  { id: "shoes-right", side: 1, color: "#bccab3", ink: "#173e39", ja: "婦人靴", en: "Women’s Shoes" },
] as const;
const THRESHOLD = { depth: [0.25, 0.45], color: "#b79f78" } as const;

type Quad = readonly [PlanPoint, PlanPoint, PlanPoint, PlanPoint];
export interface KeioArrivalPad { id: string; color: string; quad: Quad }

/** Pad corners in plan coordinates. Right-hand across is +1: from inward (0, -1) (towards -Z) it is +X. */
export function keioArrivalPads(door: PlanPoint, inward: PlanPoint): KeioArrivalPad[] {
  const length = stableHypot(inward[0], inward[1]);
  const fx = inward[0] / length, fz = inward[1] / length;
  const at = (depth: number, across: number): PlanPoint =>
    [door[0] + fx * depth - fz * across, door[1] + fz * depth + fx * across];
  const rect = (d0: number, d1: number, a0: number, a1: number): Quad => [at(d0, a0), at(d0, a1), at(d1, a1), at(d1, a0)];
  return [
    ...keioArrivalZones.map(({ id, side, color }) => ({
      id, color, quad: rect(DEPTH[0], DEPTH[1], side * HALF[0], side * HALF[1]),
    })),
    { id: "threshold", color: THRESHOLD.color, quad: rect(THRESHOLD.depth[0], THRESHOLD.depth[1], -HALF[1], HALF[1]) },
  ];
}

type Three = SceneContext["THREE"];

// One shared face sheet. Outboard pictograms leave the two captions together near the walking line.
const W = 640, H = 256;
function directoryTexture(THREE: Three) {
  if (typeof document === "undefined") return null;
  const sheet = document.createElement("canvas");
  sheet.width = W; sheet.height = H * 2;
  const p = sheet.getContext("2d");
  if (!p) return null;
  for (const [i, { side, color, ink, ja, en }] of keioArrivalZones.entries()) {
    p.save();
    p.translate(0, i * H);
    p.fillStyle = ink;
    p.fillRect(0, 0, W, H);
    p.fillStyle = "#fff9ef";
    p.textAlign = "center"; p.textBaseline = "middle";
    const x = W / 2 - side * 92;
    p.font = '600 122px "GTEki Sign JP", sans-serif';
    p.fillText(ja, x, 89, 420);
    p.font = '600 59px Arial, sans-serif';
    p.fillText(en, x, 198, 417);

    p.translate(side < 0 ? 0 : W - 184, 0);
    p.fillStyle = color; p.fillRect(0, 0, 184, H);
    p.fillStyle = ink;
    if (side < 0) {
      // Original atomiser silhouette, ribbed stopper and inset label.
      p.fillRect(65, 45, 54, 28);
      p.fillRect(75, 77, 34, 18);
      p.beginPath();
      p.roundRect(33, 92, 118, 116, [30, 30, 12, 12]);
      p.fill();
      p.fillStyle = "#fff8ec";
      p.fillRect(56, 126, 72, 45);
      p.fillStyle = "#b88762";
      for (const u of [73, 84, 95, 106]) p.fillRect(u, 45, 4, 28);
      p.fillRect(68, 145, 48, 7);
    } else {
      // Original side profile of a pump, with a narrow highlight along the lining.
      p.beginPath();
      p.moveTo(27, 193); p.lineTo(24, 136);
      p.quadraticCurveTo(5, 102, 32, 63);
      p.bezierCurveTo(60, 126, 84, 149, 122, 146);
      p.quadraticCurveTo(175, 159, 169, 181);
      p.quadraticCurveTo(162, 197, 102, 193);
      p.bezierCurveTo(77, 192, 70, 142, 43, 140);
      p.lineTo(37, 193); p.closePath(); p.fill();
      p.beginPath(); p.moveTo(32, 84); p.quadraticCurveTo(69, 162, 125, 155);
      p.lineWidth = 5; p.strokeStyle = "#e3c794"; p.stroke();
    }
    p.restore();
  }
  const texture = new THREE.CanvasTexture(sheet);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

// In a walker's frame +X is right, +Z points back to the door. Both panels face arriving visitors only.
// The bronze housings, lips, suspension rods and ceiling caps share one batch. The faces take one more draw.
function sectionSigns(THREE: Three, [x, z]: PlanPoint, [nx, nz]: PlanPoint, floor: number, clear: number) {
  const depth = 6.55, center = 2.60, top = center + 0.32;
  const box = new THREE.BoxGeometry(), normal = box.getAttribute("normal");
  const shade = new THREE.BufferAttribute(new Float32Array(normal.count * 3), 3);
  for (let i = 0; i < normal.count; i++) {
    const v = 0.72 + 0.25 * normal.getY(i) + 0.22 * normal.getZ(i) - 0.09 * normal.getX(i);
    shade.setXYZ(i, v, v, v);
  }
  box.setAttribute("color", shade);
  const metal = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false });
  const body = new THREE.InstancedMesh(box, metal, 14);
  body.name = "keio-south-suspension-1F";
  body.rotation.y = Math.atan2(-nx, -nz);
  body.position.set(x + nx * depth, floor, z + nz * depth);
  const matrix = new THREE.Matrix4();
  let count = 0;
  const part = (u: number, y: number, v: number, width: number, height: number, thick: number, color: string) => {
    body.setMatrixAt(count, matrix.makeScale(width, height, thick).setPosition(u, y, v));
    body.setColorAt(count++, new THREE.Color(color));
  };
  const panels = keioArrivalZones.map(({ side }, index) => {
    const u = side * 0.94;
    part(u, center, 0, 1.52, 0.64, 0.12, "#52403a");
    part(u, center, 0.066, 1.49, 0.61, 0.012, "#e0c290");
    part(u, center - 0.32, 0, 1.46, 0.012, 0.073, "#ffe5b2");
    for (const a of [u - 0.51, u + 0.51]) {
      part(a, (top + clear) / 2, 0, 0.028, clear - top, 0.028, "#95744f");
      part(a, clear - 0.025, 0, 0.106, 0.05, 0.106, "#645141");
    }
    const face = new THREE.PlaneGeometry(1.45, 0.58).translate(u, center, 0.074);
    const uv = face.getAttribute("uv");
    // The top row in Canvas maps to high V. Inset two pixels against the neighbouring panel.
    for (let i = 0; i < uv.count; i++) uv.setY(i, ((1 - index) * H + 2 + (H - 4) * uv.getY(i)) / (2 * H));
    return face;
  });
  body.computeBoundingSphere();
  const geometry = mergeGeometries(panels);
  panels.forEach(g => g.dispose());
  const map = directoryTexture(THREE);
  const sign = new THREE.MeshBasicMaterial({ map, fog: false, side: THREE.FrontSide, toneMapped: false });
  const faces = new THREE.Mesh(geometry, sign);
  faces.name = "keio-south-directory-1F";
  body.add(faces);
  return { body, dispose() {
    map?.dispose(); geometry.dispose(); sign.dispose(); body.dispose(); box.dispose(); metal.dispose();
  } };
}

export function buildKeioArrival({ THREE }: Pick<SceneContext, "THREE">, layout: DepatoLayout, clear: number) {
  const [door, inward] = [layout.input.entrances[0]!.point, layout.input.entrances[0]!.inward!];
  const y = layout.height("1F") + LIFT;
  const pads = keioArrivalPads(door, inward);
  const position: number[] = [], color: number[] = [];
  for (const { quad, color: hex } of pads) {
    const tone = new THREE.Color(hex);
    for (const i of [0, 1, 2, 0, 2, 3]) {
      position.push(quad[i]![0], y, quad[i]![1]);
      color.push(tone.r, tone.g, tone.b);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(color, 3));
  const material = new THREE.MeshBasicMaterial({
    vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = "keio-south-door-sections-1F";
  const signs = sectionSigns(THREE, door, inward, layout.height("1F"), clear);
  mesh.add(signs.body);
  return { root: mesh, pads, dispose() {
    mesh.removeFromParent();
    signs.dispose(); geometry.dispose(); material.dispose();
  } };
}
