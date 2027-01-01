// @vitest-environment jsdom
// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/** The boards over the South Gate name every platform the hall reaches, with arrows turned from where they hang. */
import * as THREE from "three";
import { expect, it, vi } from "vitest";
import { EXPLORER_SOUTH, GRAND_SOUTH, LINES, S, Y, southTurn } from "./plan.ts";
import { buildSouthHall } from "./station.ts";

/** The gate sign's rows: the two Yamanote tracks and the two Chuo rapid stairways the hall reaches. */
const ROWS = [
  { no: 14, tag: "14", ja: "渋谷・品川", en: "Shibuya, Shinagawa", color: LINES.yamanote.color },
  { no: 15, tag: "15", ja: "池袋・上野", en: "Ikebukuro, Ueno", color: LINES.yamanote.color },
  { no: 12, tag: "JC", ja: "11・12 高尾方面", en: "for Takao", color: LINES.chuo.color },
  { no: 8, tag: "JC", ja: "7・8 四ツ谷・東京方面", en: "for Yotsuya, Tōkyō", color: LINES.chuo.color },
] as const;

const PLACES = [["Explorer", EXPLORER_SOUTH], ["Grand", GRAND_SOUTH]] as const;

it.each(PLACES)("draws 14, 15, 12 and 8 on the %s South Gate sign, each with the arrow southTurn gives where it hangs", (_, place) => {
  const texts: string[] = [], tags: { at: number; fill: string }[] = [];
  let fill = "";
  const context = new Proxy({}, {
    get: (_, key) => key === "fillText" ? (s: string) => { texts.push(String(s)); }
      : key === "roundRect" ? () => { tags.push({ at: texts.length, fill }); }
      : key === "createLinearGradient" || key === "createRadialGradient" ? () => ({ addColorStop() {} })
      : key === "measureText" ? () => ({ width: 10 }) : () => undefined,
    set: (_, key, value) => { if (key === "fillStyle") fill = String(value); return true; },
  });
  const spy = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as unknown as CanvasRenderingContext2D);
  try { buildSouthHall(1, place, null); } finally { spy.mockRestore(); }

  for (const { no, tag, ja, en, color } of ROWS) {
    const arrow = southTurn(no, place);
    const at = texts.findIndex((_, i) => texts[i] === arrow && texts[i + 1] === tag && texts[i + 2] === ja && texts[i + 3] === en);
    expect(at, `row "${arrow} ${tag} ${ja} ${en}" drawn on the gate sign`).toBeGreaterThanOrEqual(0);
    const tagColor = tags.find(t => t.at === at + 1 && t.fill === color);
    expect(tagColor, `row ${no} tag drawn in ${color}`).toBeDefined();
  }
});

it.each(PLACES)("hangs both %s South Gate boards clear of the walker at w 102 and below the ceiling", (_, place) => {
  const context = new Proxy({}, {
    get: (_, key) => key === "createLinearGradient" || key === "createRadialGradient" ? () => ({ addColorStop() {} })
      : key === "measureText" ? () => ({ width: 10 }) : () => undefined,
    set: () => true,
  });
  const spy = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as unknown as CanvasRenderingContext2D);
  let hall: THREE.Group;
  try { hall = buildSouthHall(1, place, null); } finally { spy.mockRestore(); }
  hall.updateMatrixWorld(true);

  const centre = 25 + place.du, instance = new THREE.Matrix4();
  let low = Infinity, high = -Infinity, seen = 0;
  hall.traverse(o => {
    if (!(o instanceof THREE.Mesh)) return;
    const position = o.geometry.attributes.position as THREE.BufferAttribute;
    for (let k = 0; k < (o instanceof THREE.InstancedMesh ? o.count : 1); k++) {
      const m = o.matrixWorld.clone();
      if (o instanceof THREE.InstancedMesh) { o.getMatrixAt(k, instance); m.multiply(instance); }
      for (let i = 0; i < position.count; i++) {
        const v = new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(m);
        const [u, w] = S.from(v.x, v.z);
        if (Math.abs(u - centre) <= 3.5 && Math.abs(w - 102) <= 0.25 && v.y >= Y.south) { low = Math.min(low, v.y); high = Math.max(high, v.y); seen++; }
      }
    }
  });
  expect(seen, "board and rod vertices at w 102").toBeGreaterThan(0);
  expect(low - Y.south, "lowest board or rod over the floor").toBeGreaterThanOrEqual(2.4);
  expect(high, "highest board or rod against the ceiling").toBeLessThanOrEqual(Y.southCeil + 1e-3);
});

it.each(PLACES)("carries the 南改札 plate on only the upper %s South Gate board from the back, with both fronts still named", (_, place) => {
  interface SlotDraw { x: number; y: number; w: number; h: number; texts: string[] }
  const slots: SlotDraw[] = [];
  const t = { a: 1, d: 1, e: 0, f: 0, stack: [] as { a: number; d: number; e: number; f: number }[], slot: null as SlotDraw | null };
  const context = new Proxy({}, {
    get: (_, key) => key === "save" ? () => { t.stack.push({ a: t.a, d: t.d, e: t.e, f: t.f }); }
      : key === "restore" ? () => { const s = t.stack.pop(); if (s) { t.a = s.a; t.d = s.d; t.e = s.e; t.f = s.f; } }
      : key === "translate" ? (x: number, y: number) => { t.e += t.a * x; t.f += t.d * y; }
      : key === "scale" ? (x: number, y: number) => { t.a *= x; t.d *= y; }
      : key === "rect" ? (x: number, y: number, w: number, h: number) => {
          if (w > 8 && h > 8) slots.push(t.slot = { x: t.e + t.a * x, y: t.f + t.d * y, w: t.a * w, h: t.d * h, texts: [] });
        }
      : key === "fillText" ? (s: string, x: number, y: number) => { t.slot?.texts.push(String(s)); }
      : key === "createLinearGradient" || key === "createRadialGradient" ? () => ({ addColorStop() {} })
      : key === "measureText" ? () => ({ width: 10 }) : () => undefined,
    set: () => true,
  });
  const spy = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as unknown as CanvasRenderingContext2D);
  let hall: THREE.Group;
  try { hall = buildSouthHall(1, place, null); } finally { spy.mockRestore(); }
  hall.updateMatrixWorld(true);

  const centre = 25 + place.du, boards: { y: number; dw: number; texts: string[] }[] = [];
  const nrm = new THREE.Vector3();
  hall.traverse(o => {
    if (!(o instanceof THREE.Mesh) || !o.name.startsWith("signs-")) return;
    const pos = o.geometry.attributes.position as THREE.BufferAttribute, nor = o.geometry.attributes.normal as THREE.BufferAttribute;
    const uvs = o.geometry.attributes.uv as THREE.BufferAttribute, idx = o.geometry.index!;
    const height = ((o.material as THREE.MeshBasicMaterial).map!.image as HTMLCanvasElement).height;
    for (let q = 0; q < idx.count; q += 6) {
      const ids = [idx.getX(q), idx.getX(q + 1), idx.getX(q + 2), idx.getX(q + 5)];
      const pts = ids.map(i => new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld));
      const uws = pts.map(p => S.from(p.x, p.z));
      const us = uws.map(([u]) => u), ws = uws.map(([, w]) => w);
      const cu = (Math.min(...us) + Math.max(...us)) / 2, cw = (Math.min(...ws) + Math.max(...ws)) / 2;
      if (Math.abs(cu - centre) > 0.25 || Math.abs(cw - 102) > 0.25 || Math.max(...us) - Math.min(...us) < 6.7) continue;
      const cy = pts.reduce((s, p) => s + p.y, 0) / 4;
      nrm.fromBufferAttribute(nor, ids[0]!).transformDirection(o.matrixWorld);
      const dw = S.from(pts[0]!.x + nrm.x, pts[0]!.z + nrm.z)[1] - S.from(pts[0]!.x, pts[0]!.z)[1];
      const uvq = ids.map(i => new THREE.Vector2().fromBufferAttribute(uvs, i));
      const ux = uvq.map(p => p.x), vy = uvq.map(p => p.y);
      const x0 = Math.min(...ux) * 2048 - 0.7, x1 = Math.max(...ux) * 2048 + 0.7;
      const y0 = (1 - Math.max(...vy)) * height - 0.7, y1 = (1 - Math.min(...vy)) * height + 0.7;
      const slot = slots.find(s => Math.abs(s.x - x0) <= 1.2 && Math.abs(s.w - (x1 - x0)) <= 2.5 && Math.abs(s.y - y0) <= 1.2 && Math.abs(s.h - (y1 - y0)) <= 2.5);
      boards.push({ y: cy, dw, texts: slot?.texts ?? [] });
    }
  });

  const front = boards.filter(b => b.dw > 0.9), back = boards.filter(b => b.dw < -0.9);
  expect(front.length, "fronts of the two boards at w 102").toBe(2);
  expect(front.find(b => b.y < 10.3)?.texts.some(s => s.includes("高尾方面")), "lower board front names its Chuo rapid rows").toBe(true);
  expect(front.find(b => b.y > 10.3)?.texts.some(s => s.includes("池袋・上野")), "upper board front names its Yamanote rows").toBe(true);
  const plates = back.filter(b => b.texts.some(s => s.includes("南改札")));
  expect(plates.length, "南改札 plates seen from the back at w 102").toBe(1);
  expect(plates[0]!.y, "南改札 plate on the upper board").toBeGreaterThan(10.4);
  expect(back.length, "back plates at w 102").toBe(1);
});
