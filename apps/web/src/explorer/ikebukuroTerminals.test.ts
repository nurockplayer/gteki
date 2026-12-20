// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import * as THREE from "three";
import { afterEach, expect, it, vi } from "vitest";
import { buildTerminal } from "./ikebukuroTerminals.ts";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

// The unit environment has no rasterizer. Keep the real meshes, UVs and textures.
function preview(code: "TJ01" | "SI01") {
  const ink: { text: string; x: number; y: number }[] = [];
  const gradient = () => ({ addColorStop() {} });
  const ctx = {
    fillRect() {}, beginPath() {}, fill() {}, arc() {},
    createLinearGradient: gradient, createRadialGradient: gradient,
    fillText(text: string, x: number, y: number) { ink.push({ text, x, y }); },
  };
  vi.stubGlobal("document", { createElement: () => ({ getContext: () => ctx }) });
  const model = buildTerminal(code);
  model.root.updateMatrixWorld(true);
  return { ...model, ink };
}

for (const layout of [
  {
    code: "TJ01", tracks: [-14, -2, 10], islands: [-8, 4], controlled: 14,
    faces: [[-10, "1", "川越方面"], [-6, "2", "川越方面"], [2, "3", "東武東上線"],
      [6, "4", "東武東上線"], [14, "5", "TJライナー"]],
    ticket: "座席指定券",
  },
  {
    code: "SI01", tracks: [-18, -6, 6, 18], islands: [-22.5, -12, 0, 12], controlled: 22.5,
    faces: [[-22.5, "1", "降車専用"], [-14, "2", "所沢"], [-10, "3", "所沢"],
      [-2, "4", "降車専用"], [2, "5", "所沢"], [10, "6", "降車専用"],
      [14, "7", "所沢"], [22.5, "特急", "Laview"]],
    ticket: "特急券",
  },
] as const) {
  const { code, tracks, controlled, islands } = layout;

  it(code + " connects the platform heads on foot, with a continuous floor and no track shortcuts", () => {
    const { root, spawn, move, dispose } = preview(code);
    try {
      let p = spawn;
      for (const center of islands) {
        const lane = center + 1.2;
        p = move(p.x, p.z, lane - p.x, 0);
        expect(p.x).toBeCloseTo(lane);
        p = move(p.x, p.z, 0, -spawn.z - 26);
        expect(p.z).toBeCloseTo(-26);
        const ray = new THREE.Raycaster(new THREE.Vector3(p.x, 1.58, p.z), new THREE.Vector3(0, -1, 0));
        expect(ray.intersectObject(root)[0]!.point.y).toBeCloseTo(0);
        for (const side of [-1, 1]) {
          const edge = move(p.x, p.z, side * 1000, 0);
          const half = center === -22.5 ? 2.5 : 4;
          expect((edge.x - center) * side).toBeGreaterThan(half - 1);
          expect((edge.x - center) * side).toBeLessThan(half);
        }
        const end = move(p.x, p.z, 0, -1000);
        expect(end.z).toBeGreaterThan(-200);
        expect(end.z).toBeLessThan(-198);
        p = move(end.x, end.z, 0, spawn.z - end.z);
        expect(p.z).toBeCloseTo(spawn.z);
      }
      for (const x of tracks) {
        const atHead = move(spawn.x, spawn.z, x - spawn.x, -spawn.z + 2);
        const stop = move(atHead.x, atHead.z, 0, -1000);
        expect(stop.x).toBeCloseTo(x);
        expect(stop.z).toBeGreaterThan(0);
        expect(stop.z).toBeLessThan(1);
        const bed = new THREE.Raycaster(new THREE.Vector3(x, 1.58, -26), new THREE.Vector3(0, -1, 0));
        expect(bed.intersectObject(root)[0]!.point.y).toBeLessThan(-0.8);
      }
    } finally {
      dispose();
    }
  });

  it(code + " sweeps long diagonal steps and slides along the first barrier without entering the restricted deck", () => {
    const { spawn, move, dispose } = preview(code);
    try {
      const c = islands[1]!;
      const post = move(c, spawn.z, 0, -600);
      expect(post.z).toBeGreaterThan(-10);
      expect(post.z).toBeLessThan(-9);
      expect(move(c, post.z, 0, -1)).toEqual(post);
      const slide = move(c, post.z, 1.2, -1);
      expect(slide.x).toBeCloseTo(c + 1.2);
      expect(slide.z).toBeCloseTo(post.z);
      expect(move(slide.x, slide.z, 0, -7).z).toBeCloseTo(post.z - 7);
      const diagonal = move(c + 1.2, -12, 90, -60);
      expect(diagonal.x).toBeLessThan(c + 4);
      expect(diagonal.z).toBeCloseTo(-72);
      const last = move(spawn.x, spawn.z, controlled - spawn.x, 0);
      for (const offset of [-1.4, 0, 1.4]) {
        const stop = move(last.x, last.z, offset, -500);
        expect(stop.z).toBeGreaterThan(-5.5);
        expect(stop.z).toBeLessThan(-4);
        expect(move(stop.x, stop.z, 0, -5)).toEqual(stop);
      }
      const outer = move(controlled, spawn.z, 1000, 1000);
      expect(outer.x).toBeLessThan(code === "SI01" ? 25 : 16);
      expect(outer.z).toBeLessThan(12);
      expect(move(outer.x, outer.z, -1, -1000).z).toBeGreaterThan(-5.5);
    } finally {
      dispose();
    }
  });

  it(code + " shows the correct face and service at each entrance, including the unnumbered express", () => {
    const { root, ink, spawn, dispose } = preview(code);
    try {
      const signs = root.getObjectByName("terminal-signs") as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
      const sheet = signs.material.map!.image as HTMLCanvasElement;
      for (const [x, badge, service] of layout.faces) {
        const eye = new THREE.Vector3(x, 1.58, spawn.z);
        const aim = new THREE.Vector3(x, 3, -1.2).sub(eye).normalize();
        const first = new THREE.Raycaster(eye, aim, 0, 14).intersectObject(root)[0]!;
        expect(first.object).toBe(signs);
        const u = first.uv!.x * sheet.width, v = (1 - first.uv!.y) * sheet.height;
        const words = ink.filter(t => Math.abs(t.x - u) < 512 && Math.abs(t.y - v) < 140).map(t => t.text);
        expect(words).toContain(badge);
        expect(words.join(" ")).toContain(service);
        expect(words.join(" ")).toMatch(/[A-Za-z]{3}/);
      }
      expect(ink.map(t => t.text).join(" ")).toContain(layout.ticket);
      expect(ink.some(t => t.text === "8")).toBe(false);
    } finally {
      dispose();
    }
  });
}

it("batches the full terminal and frees each owned GPU resource exactly once", () => {
  const { root, dispose } = preview("SI01");
  const host = new THREE.Group();
  host.add(root);
  const owned = new Set<{ dispose(): void }>();
  let draws = 0;
  root.traverse(node => {
    expect(node).not.toBeInstanceOf(THREE.Light);
    if (!(node instanceof THREE.Mesh)) return;
    if (node instanceof THREE.InstancedMesh) owned.add(node);
    owned.add(node.geometry);
    const material = node.material as THREE.MeshStandardMaterial | THREE.MeshBasicMaterial;
    expect(Array.isArray(material)).toBe(false);
    draws++;
    owned.add(material);
    if (material.map) owned.add(material.map);
  });
  expect(draws).toBeLessThanOrEqual(30);
  const calls = [...owned].map(resource => vi.spyOn(resource, "dispose"));
  dispose();
  dispose();
  expect(root.parent).toBeNull();
  expect(root.children).toHaveLength(0);
  for (const call of calls) expect(call).toHaveBeenCalledTimes(1);
});
