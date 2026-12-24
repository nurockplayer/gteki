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

  it(code + " keeps its roof inside the shell and clear of the trains and walkways", () => {
    const { root, spawn, move, dispose } = preview(code);
    try {
      const half = code === "SI01" ? 25 : 16, roof = code === "SI01" ? 7.2 : 5.9;
      const shell = new THREE.Box3().setFromObject(root);
      // Existing end posts and contact shadows overhang the walls by up to 0.25 m.
      expect(shell.min.x).toBeGreaterThan(-half - 0.3);
      expect(shell.max.x).toBeLessThan(half + 0.3);
      expect(shell.min.z).toBeGreaterThan(-200.3);
      expect(shell.max.z).toBeLessThan(12.01);
      expect(shell.max.y).toBeLessThan(roof + 0.25);

      const envelopes = tracks.map(x => new THREE.Box3(
        new THREE.Vector3(x - 1.42, -0.9, -196), new THREE.Vector3(x + 1.42, 4.41, -3.95)));
      const unit = new THREE.Box3(new THREE.Vector3(-0.5, -0.5, -0.5), new THREE.Vector3(0.5, 0.5, 0.5));
      const m = new THREE.Matrix4(), part = new THREE.Box3();
      for (const name of ["terminal-structure", "terminal-hardware", "terminal-lamps"]) {
        const mesh = root.getObjectByName(name) as THREE.InstancedMesh;
        for (let i = 0; i < mesh.count; i++) {
          mesh.getMatrixAt(i, m);
          part.copy(unit).applyMatrix4(m);
          expect(envelopes.some(e => e.intersectsBox(part)), name + " " + i).toBe(false);
        }
      }

      // Beside a pillar, between frames, and in the hall.
      for (const center of islands) {
        for (const z of [5, -8.6, -10, -15, -30]) {
          const p = move(center + 1.2, spawn.z, 0, z - spawn.z);
          expect(p.z).toBeCloseTo(z);
          const up = new THREE.Raycaster(new THREE.Vector3(p.x, 1.58, p.z), new THREE.Vector3(0, 1, 0));
          expect(up.intersectObject(root)[0]!.point.y).toBeGreaterThan(4.8);
        }
      }
    } finally {
      dispose();
    }
  });

  it(code + " frames each track with posts that stay behind the end rail", () => {
    const { root, spawn, move, dispose } = preview(code);
    try {
      for (const track of tracks) {
        for (const side of [-1, 1]) {
          const x = track + side * 1.84;
          if (Math.abs(x) > 15.5 && code === "TJ01") continue; // carried by the wall pier
          const eye = new THREE.Vector3(x, 1.58, spawn.z);
          const hit = new THREE.Raycaster(eye, new THREE.Vector3(0, 0, -1)).intersectObject(root)[0]!;
          expect(hit.object.name).toBe("terminal-hardware");
          expect(hit.point.z).toBeCloseTo(-0.22);
          expect(move(x, spawn.z, 0, -50).z).toBeGreaterThan(0.5);
        }
      }
    } finally {
      dispose();
    }
  });
}

it("lights the tracks from skylights at Seibu and the platforms from slatted trays at Tobu", () => {
  for (const [code, open, solid, low, high] of [
    ["SI01", -6, 0, 6.5, 7.14], ["TJ01", -8, -2, 5.3, 5.68],
  ] as const) {
    const { root, dispose } = preview(code);
    try {
      const above = (x: number) => new THREE.Raycaster(
        new THREE.Vector3(x, 1.58, 7.3), new THREE.Vector3(0, 1, 0)).intersectObject(root)[0]!;
      const hit = above(open + 0.8);
      expect(hit.object.name).toBe("terminal-canopy");
      expect(hit.point.y).toBeGreaterThan(low);
      expect(hit.point.y).toBeLessThan(high + 0.001);
      expect(above(solid + 0.8).object.name).toBe("terminal-structure");
    } finally {
      dispose();
    }
  }
});

it.each(["TJ01", "SI01"] as const)("batches the full %s terminal and frees each owned GPU resource exactly once", code => {
  const { root, dispose } = preview(code);
  const host = new THREE.Group();
  host.add(root);
  const owned = new Set<{ dispose(): void }>();
  let draws = 0, triangles = 0;
  root.traverse(node => {
    expect(node).not.toBeInstanceOf(THREE.Light);
    if (!(node instanceof THREE.Mesh)) return;
    if (node instanceof THREE.InstancedMesh) owned.add(node);
    owned.add(node.geometry);
    const material = node.material as THREE.MeshStandardMaterial | THREE.MeshBasicMaterial;
    expect(Array.isArray(material)).toBe(false);
    draws++;
    triangles += (node instanceof THREE.InstancedMesh ? node.count : 1) * node.geometry.index!.count / 3;
    owned.add(material);
    if (material.map) owned.add(material.map);
  });
  expect(draws).toBeLessThanOrEqual(30);
  expect(triangles).toBeLessThan(72_000);
  const calls = [...owned].map(resource => vi.spyOn(resource, "dispose"));
  dispose();
  dispose();
  expect(root.parent).toBeNull();
  expect(root.children).toHaveLength(0);
  for (const call of calls) expect(call).toHaveBeenCalledTimes(1);
});
