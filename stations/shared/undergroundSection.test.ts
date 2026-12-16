// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { buildUndergroundSection, type SectionData } from "./undergroundSection.ts";

// Synthetic 4 m room: floor at TP 20, north and east walls up to TP 23, one fitment panel.
const XYZ = [
  [0, 0, 20000], [4000, 0, 20000], [4000, 4000, 20000], [0, 4000, 20000], // 0-3 floor corners (E, N, TP mm)
  [0, 4000, 23000], [4000, 4000, 23000], [4000, 0, 23000], // 4-6 wall tops
  [4000, 4000, 20000], // 7 duplicates 2, so welding is exercised
  [1000, 1000, 20000], [2000, 1000, 20000], [1000, 1000, 21000], // 8-10 fitment
];
const fixture = (): SectionData => ({
  schema: "gteki.plateau.section/1",
  sourceSha256: "ab".repeat(32),
  origin: [35.687, 139.6994, 0],
  xyz: XYZ.flat(),
  floor: [0, 1, 2, 0, 2, 3],
  wall: [3, 2, 5, 3, 5, 4, 1, 7, 5, 1, 5, 6],
  fitment: [8, 9, 10],
});

// Adjacent, coplanar panels with duplicated seam vertices (15 = 12 and 18 = 13).
const openings = (): SectionData => {
  const d = fixture();
  d.xyz.push(
    1000, 1500, 20000, 2000, 1500, 20000, 2000, 1500, 22000, 1000, 1500, 22000,
    2000, 1500, 20000, 3000, 1500, 20000, 3000, 1500, 22000, 2000, 1500, 22000,
  );
  d.door = [11, 12, 13, 11, 13, 14];
  d.window = [15, 16, 17, 15, 17, 18];
  return d;
};

const parts = (s: ReturnType<typeof buildUndergroundSection>) => {
  const [mesh, hair] = s.root.children as [THREE.Mesh, THREE.LineSegments];
  return { mesh, hair, mats: [...(mesh.material as THREE.ShaderMaterial[]), hair.material as THREE.ShaderMaterial] };
};

describe("buildUndergroundSection", () => {
  it("maps ENU millimetres to (E, TP, -N) metres without moving any vertex", () => {
    const s = buildUndergroundSection(fixture(), "shinjuku");
    const { mesh, hair } = parts(s);
    expect(s.bounds.min.toArray()).toEqual([0, 20, -4]);
    expect(s.bounds.max.toArray().map((x) => x + 0)).toEqual([4, 23, 0]);
    expect(hair.geometry.getAttribute("position")).toBe(mesh.geometry.getAttribute("position"));
    const p = mesh.geometry.getAttribute("position");
    XYZ.forEach(([e, n, tp], i) => {
      const w = new THREE.Vector3().fromBufferAttribute(p, i).applyMatrix4(mesh.matrix);
      expect(w.x).toBeCloseTo(e! / 1000, 6);
      expect(w.y).toBeCloseTo(tp! / 1000, 6);
      expect(w.z).toBeCloseTo(-n! / 1000, 6);
    });
    expect(mesh.position.x % 10).toBe(0); // plan centre snapped to 10 m keeps the 1 m / 10 m joints world-aligned
    expect(mesh.matrixAutoUpdate).toBe(false);
    expect(s.root.userData).toEqual({ preview: "section", sourceSha256: "ab".repeat(32) });
  });

  it("keeps each source set as one draw group with double-sided, untonemapped, fog-free shaders", () => {
    const { mesh, mats } = parts(buildUndergroundSection(fixture(), "shinjuku"));
    expect(mesh.geometry.groups).toEqual([
      { start: 0, count: 6, materialIndex: 0 },
      { start: 6, count: 12, materialIndex: 1 },
      { start: 18, count: 3, materialIndex: 2 },
    ]);
    expect(Array.from(mesh.geometry.index!.array)).toEqual([...fixture().floor, ...fixture().wall, ...fixture().fitment]);
    expect(mesh.geometry.index!.array).toBeInstanceOf(Uint16Array);
    expect(mats.map((m) => m.defines.KIND)).toEqual([0, 1, 2, 3]);
    for (const m of mats) {
      expect(m.side).toBe(THREE.DoubleSide);
      expect([m.toneMapped, m.fog, m.clipping, m.transparent]).toEqual([false, false, false, false]);
      expect(m.fragmentShader).toContain("#include <colorspace_fragment>");
    }
  });

  it("adds at most two opaque groups to the same mesh and clips the two reveals with the original ink", () => {
    const d = openings();
    d.origin = [35.7297, 139.7114, 0];
    const s = buildUndergroundSection(d, "ikebukuro");
    const { mesh, hair, mats } = parts(s);
    expect(s.root.children).toHaveLength(2);
    expect(mesh.geometry.groups).toEqual([
      { start: 0, count: 6, materialIndex: 0 },
      { start: 6, count: 12, materialIndex: 1 },
      { start: 18, count: 3, materialIndex: 2 },
      { start: 21, count: 6, materialIndex: 3 },
      { start: 27, count: 6, materialIndex: 4 },
    ]);
    expect(Array.from(mesh.geometry.index!.array)).toEqual([...d.floor, ...d.wall, ...d.fitment, ...d.door!, ...d.window!]);
    expect(hair.geometry.getAttribute("position")).toBe(mesh.geometry.getAttribute("position"));
    expect(mats.slice(3).map((m) => m.name)).toEqual(["IkebukuroSectionDoor", "IkebukuroSectionWindow", "IkebukuroSectionEdge"]);
    expect(mats[3]!.uniforms.uA!.value).not.toEqual(mats[4]!.uniforms.uA!.value);
    const bias = mats.map((m) => m.polygonOffsetUnits);
    expect(bias[1]!).toBeGreaterThan(bias[3]!);
    expect(bias[3]!).toBeGreaterThan(bias[4]!);
    expect(bias[4]!).toBeGreaterThan(bias[5]!);
    s.slice(21.5, 20.75);
    for (const m of mats) {
      expect([m.side, m.transparent, m.depthWrite]).toEqual([THREE.DoubleSide, false, true]);
      for (const u of ["uLow", "uHigh", "uInk"]) expect(m.uniforms[u]).toBe(mats[0]!.uniforms[u]);
      expect(m.uniforms.uLow!.value + mesh.position.y).toBeCloseTo(20.7495, 6);
      expect(m.uniforms.uHigh!.value + mesh.position.y).toBeCloseTo(21.5005, 6);
    }
    s.dispose();
  });

  it("keeps each optional slot stable and skips empty groups", () => {
    const d = openings();
    for (const [door, window, slots] of [
      [[], [], [0, 1, 2]], [d.door!, [], [0, 1, 2, 3]], [[], d.window!, [0, 1, 2, 4]],
    ] as const) {
      const s = buildUndergroundSection({ ...d, door: [...door], window: [...window] }, "shinjuku");
      const { mesh, mats } = parts(s);
      expect(mesh.geometry.groups.map((g) => g.materialIndex)).toEqual(slots);
      if (window.length) expect(mats[4]!.name).toBe("ShinjukuSectionWindow");
      if (door.length) expect(mats[3]!.name).toBe("ShinjukuSectionDoor");
      s.dispose();
    }
  });

  it("welds a shared door/window seam once and omits both triangle diagonals", () => {
    const s = buildUndergroundSection(openings(), "shinjuku");
    const ix = parts(s).hair.geometry.index!.array;
    const drawn: string[] = [];
    for (let i = 0; i < ix.length; i += 2) if (ix[i]! >= 11) drawn.push(`${ix[i]}-${ix[i + 1]}`);
    expect(drawn.sort()).toEqual(["11-12", "11-14", "12-13", "12-16", "13-14", "13-17", "16-17"]);
    s.dispose();
  });

  it("draws outlines and the wall corner crease but not coplanar triangulation diagonals", () => {
    const { hair } = parts(buildUndergroundSection(fixture(), "shinjuku"));
    const ix = Array.from(hair.geometry.index!.array), pairs = new Set<string>();
    for (let i = 0; i < ix.length; i += 2) pairs.add([ix[i]!, ix[i + 1]!].sort((a, b) => a - b).join("-"));
    expect([...pairs].sort()).toEqual(["0-1", "0-3", "1-2", "1-6", "2-3", "2-5", "3-4", "4-5", "5-6"]);
    expect(ix.length).toBe(18); // floor-wall shared edges drawn once
  });

  it("marks wall and fitment feet for the contact cue, nothing else", () => {
    const { mesh } = parts(buildUndergroundSection(fixture(), "shinjuku"));
    const shade = Array.from(mesh.geometry.getAttribute("aShade").array);
    expect(shade).toEqual([0, 255, 255, 255, 0, 0, 0, 255, 255, 255, 0]);
  });

  it("slices by exact TP through shared uniforms only, with mm-tolerant band limits", () => {
    const s = buildUndergroundSection(fixture(), "shinjuku");
    const { mesh, mats } = parts(s);
    const p = mesh.geometry.getAttribute("position");
    const version = p.version;
    const kept = () => XYZ.map((_, i) => p.getY(i) >= mats[0]!.uniforms.uLow!.value && p.getY(i) <= mats[0]!.uniforms.uHigh!.value);
    expect(kept().every(Boolean)).toBe(true);
    s.slice(20, 21);
    expect(kept()).toEqual(XYZ.map(([, , tp]) => tp! <= 21000));
    s.slice(23, 20.001); // reversed band is ordered; 20.001 excludes the TP 20 floor
    expect(kept()).toEqual(XYZ.map(([, , tp]) => tp! > 20000));
    s.slice(-Infinity, Infinity);
    expect(kept().every(Boolean)).toBe(true);
    for (const m of mats) expect(m.uniforms.uLow).toBe(mats[0]!.uniforms.uLow);
    expect(p.version).toBe(version);
    expect(() => s.slice(Number.NaN, 30)).toThrow(RangeError);
  });

  it("uses the selected station's exact origin and scene names", () => {
    const d = fixture();
    expect(() => buildUndergroundSection(d, "ikebukuro")).toThrow("invalid origin");
    d.origin = [35.7297, 139.7114, 0];
    expect(() => buildUndergroundSection(d, "shinjuku")).toThrow("invalid origin");
    const s = buildUndergroundSection(d, "ikebukuro");
    expect(s.root.name).toBe("ikebukuro-underground-section");
    expect(s.root.children.map((o) => o.name)).toEqual(["ikebukuro-section-surfaces", "ikebukuro-section-edges"]);
    expect(parts(s).mats.map((m) => m.name)).toEqual(["Floor", "Wall", "Fitment", "Edge"].map((kind) => "IkebukuroSection" + kind));
  });

  it.each(["floor", "wall", "fitment", "door", "window"] as const)("clips %s triangles in world coordinates even with no vertex in the band", (set) => {
    const d: SectionData = {
      ...fixture(), floor: [], wall: [], fitment: [],
      xyz: [123000, 296000, 31000, 131000, 296000, 39000, 123000, 304000, 39000],
    };
    d[set] = [0, 1, 2];
    const s = buildUndergroundSection(d, "shinjuku");
    const { mesh, mats } = parts(s);
    const box = s.bounds.clone(), geometry = mesh.geometry.getAttribute("position");
    const before = Array.from(geometry.array);
    s.slice(36, 37);
    const low = mats[0]!.uniforms.uLow!.value;
    const visible = s.bandBounds(33, 35)!;
    expect(visible.min.distanceTo(new THREE.Vector3(123, 32.9995, -300.0005))).toBeLessThan(1e-6);
    expect(visible.max.distanceTo(new THREE.Vector3(127.0005, 35.0005, -296))).toBeLessThan(1e-6);
    expect(s.bandBounds(35, 33)).toEqual(visible);
    expect(new THREE.Box3().setFromPoints(s.bandOutline(33, 35))).toEqual(visible);
    expect(s.bandBounds(40, 50)).toBeNull();
    expect(() => s.bandBounds(31, NaN)).toThrow(RangeError);
    expect(s.bounds).toEqual(box);
    expect(Array.from(geometry.array)).toEqual(before);
    expect(mats[0]!.uniforms.uLow!.value).toBe(low);
  });

  it("frames the clipped diagonal instead of the empty corners of its world box", () => {
    const s = buildUndergroundSection({
      ...fixture(), floor: [], wall: [], fitment: [], window: [0, 1, 2, 3, 3, 3],
      xyz: [
        100000, 150000, 30000, 200000, 250000, 40000, 102000, 150000, 30000,
        -200000, 0, 35000, 900000, 900000, 35000, // degenerate face and unreferenced point
      ],
    }, "shinjuku");
    // None of the original triangle's corners survives. Both sloping sides cross both planes.
    const cut = [31.9995, 38.0005].flatMap((y) => [100, 102].map((x) =>
      new THREE.Vector3(x, 30, -150).lerp(new THREE.Vector3(200, 40, -250), (y - 30) / 10)));
    const outline = s.bandOutline(38, 32);
    expect(outline.length).toBeLessThanOrEqual(1000);
    expect(new THREE.Box3().setFromPoints(outline)).toEqual(s.bandBounds(32, 38));
    for (const axis of [new THREE.Vector3(1, 0, 1), new THREE.Vector3(-0.3, 0.6, 1), new THREE.Vector3(1, -1, -0.2)]) {
      const dots = outline.map((p) => p.dot(axis));
      for (const p of cut) {
        expect(p.dot(axis)).toBeGreaterThanOrEqual(Math.min(...dots) - 1e-8);
        expect(p.dot(axis)).toBeLessThanOrEqual(Math.max(...dots) + 1e-8);
      }
    }
    const across = outline.map((p) => p.x + p.z);
    expect(Math.max(...across) - Math.min(...across)).toBeLessThan(3); // world box would span >120
    expect(s.bandOutline(41, Infinity)).toEqual([]);
    s.dispose();
  });

  it("keeps a horizontal floor at the band limit and excludes stray vertices and degenerate triangles", () => {
    const d = fixture();
    d.xyz.push(12000, 12000, 20000, 16000, 16000, 20000, 20000, 20000, 20000, -100000, 0, 20000);
    d.floor.push(11, 12, 13, 14, 14, 14);
    d.wall = [];
    d.fitment = [];
    const s = buildUndergroundSection(d, "shinjuku");
    expect(s.bandBounds(20, 20)).toEqual(new THREE.Box3(new THREE.Vector3(0, 20, -4), new THREE.Vector3(4, 20, 0)));
    expect(s.bandBounds(20.001, Infinity)).toBeNull();
    d.floor = [11, 12, 13];
    expect(buildUndergroundSection(d, "shinjuku").bandBounds(-Infinity, Infinity)).toBeNull();
  });

  it.each<[string, (d: SectionData) => void]>([
    ["schema", (d) => { (d as { schema: string }).schema = "gteki.plateau.section/0"; }],
    ["sourceSha256", (d) => { d.sourceSha256 = "abc"; }],
    ["sourceSha256", (d) => { d.sourceSha256 = "x".repeat(64); }],
    ["origin", (d) => { d.origin = [35.69, 139.7, 0]; }],
    ["xyz", (d) => { d.xyz[4] = 0.5; }],
    ["xyz", (d) => { d.xyz.pop(); }],
    ["wall", (d) => { d.wall[0] = 11; }],
    ["fitment", (d) => { d.fitment.push(1); }],
    ["door", (d) => { d.door = [0, 1, 11]; }],
    ["door", (d) => { d.door = [0, 1]; }],
    ["window", (d) => { d.window = [0, -1, 2]; }],
    ["window", (d) => { d.window = [0, 1, 1.5]; }],
  ])("fails closed on invalid %s", (what, mutate) => {
    const d = fixture();
    mutate(d);
    expect(() => buildUndergroundSection(d, "shinjuku")).toThrow(`invalid ${what}`);
  });

  it.each<[() => SectionData, number]>([[fixture, 6], [openings, 8]])("disposes geometry and materials and detaches the root (%s)", (make, resources) => {
    const s = buildUndergroundSection(make(), "shinjuku");
    const { mesh, hair, mats } = parts(s);
    const parent = new THREE.Group().add(s.root);
    let n = 0;
    for (const t of [mesh.geometry, hair.geometry, ...mats]) t.addEventListener("dispose", () => n++);
    s.dispose();
    expect(n).toBe(resources);
    expect(parent.children).toHaveLength(0);
    expect(s.root.children).toHaveLength(0);
  });
});
