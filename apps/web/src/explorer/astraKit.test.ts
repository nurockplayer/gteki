import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { claddingTwin, markPiers, rallyFinish } from "./astraKit.ts";

describe("claddingTwin", () => {
  it("parenthesizes a negative floor datum so the contact height never emits `--`", () => {
    const twin = claddingTwin(new THREE.MeshStandardMaterial(), { floorY: -7.8, tint: 0xffffff, skirt: 0.1, cacheKey: "neg" }, "neg-twin");
    const shader = {
      vertexShader: "#include <project_vertex>\nvoid main() {\n}",
      fragmentShader: "#include <map_fragment>\n#include <roughnessmap_fragment>\nvoid main() {\n}",
    };
    twin.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
    expect(shader.fragmentShader).not.toContain("--");
    expect(shader.fragmentShader).toContain("float astraH = astraY-(-7.800);");
  });
});

/** A vertical wall panel from (ax, az) to (bx, bz), 3 m tall, as two triangles. */
function panel(ax: number, az: number, bx: number, bz: number): number[] {
  return [ax, 0, az, bx, 0, bz, bx, 3, bz, ax, 0, az, bx, 3, bz, ax, 3, az];
}

describe("markPiers", () => {
  it("flags a closed column loop and leaves open wall runs alone", () => {
    const column = [[0, 0], [0.8, 0], [0.8, 0.8], [0, 0.8]] as const;
    const positions = [
      ...column.flatMap(([x, z], i) => panel(x, z, column[(i + 1) % 4]![0], column[(i + 1) % 4]![1])),
      // An L-shaped wall run of the same size is open, so it is not a pier.
      ...panel(3, 0, 4, 0), ...panel(4, 0, 4, 1),
      // A long straight wall.
      ...panel(-6, 5, 6, 5),
    ];
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    const mesh = new THREE.Mesh(geometry);
    const { piers, unmark } = markPiers([mesh]);
    expect(piers).toBe(1);
    const flag = geometry.getAttribute("astraPier") as THREE.BufferAttribute;
    const flagged = Array.from({ length: flag.count }, (_, i) => flag.getX(i));
    expect(flagged.slice(0, 24).every((v) => v === 1)).toBe(true);
    expect(flagged.slice(24).every((v) => v === 0)).toBe(true);
    unmark();
    expect(geometry.getAttribute("astraPier")).toBeUndefined();
  });
});

/** Run a twin's hook over stand-in chunks, as the renderer would. */
function compiled(twin: THREE.MeshStandardMaterial) {
  const shader = {
    vertexShader: "#include <project_vertex>\nvoid main() {\n}",
    fragmentShader: "#include <map_fragment>\n#include <roughnessmap_fragment>\nvoid main() {\n}",
  };
  twin.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
  return shader;
}

describe("claddingTwin detail", () => {
  const base = { floorY: "uv" as const, tint: 0xd9d4c6, skirt: 0.3, cacheKey: "wall" };

  it("leaves twins without `detail` exactly as before and keys the detailed program apart", () => {
    const material = new THREE.MeshStandardMaterial();
    const plain = claddingTwin(material, { ...base, pierAccent: 0xb0186f }, "plain");
    const detailed = claddingTwin(material, { ...base, pierAccent: 0xb0186f, detail: true }, "detailed");
    const a = compiled(plain), b = compiled(detailed);
    for (const token of ["astraU", "astraPierEdge", "astraEdgeV", "astraGuard", "astraDu"]) {
      expect(a.vertexShader + a.fragmentShader).not.toContain(token);
    }
    expect(b.vertexShader).toContain("attribute vec2 astraPierEdge;");
    expect(b.vertexShader).toContain("astraU = uv.x*2.4;");
    expect(b.fragmentShader).toContain("varying vec2 astraEdgeV;");
    // Joints on the station's own enamel module (underground-look.ts wall seams).
    expect(b.fragmentShader).toContain("fract(astraU/1.2+.5)");
    expect(b.fragmentShader).toContain("astraH0*.77-.14");
    // Same base material, different generated code: the program cache must not hand one the other's program.
    expect(detailed.customProgramCacheKey()).not.toBe(plain.customProgramCacheKey());
  });

  it("only references the skirt and pier terms the variant declares", () => {
    const material = new THREE.MeshStandardMaterial();
    // Platform walls: no skirt, no piers. An undeclared astraLip or astraOnPier would fail to compile on the GPU.
    const platform = compiled(claddingTwin(material, { ...base, skirt: null, bands: [[0.115, 0.325, 0xb0186f]], detail: true }, "platform"));
    for (const token of ["astraLip", "astraSkirt", "astraOnPier", "astraEdgeV", "astraPierEdge"]) {
      expect(platform.vertexShader + platform.fragmentShader).not.toContain(token);
    }
    expect(platform.fragmentShader).toContain("float astraField = 1.;");
    // Shaft walls: a skirt but no piers.
    const shaft = compiled(claddingTwin(material, { ...base, detail: true }, "shaft"));
    expect(shaft.fragmentShader).toContain("float astraLip");
    expect(shaft.fragmentShader).toContain("max(astraSkirt, astraLip)");
    for (const token of ["astraOnPier", "astraEdgeV", "astraPierEdge"]) expect(shaft.vertexShader + shaft.fragmentShader).not.toContain(token);
  });
});

describe("markPiers edge data", () => {
  it("measures each pier face from its ends, zero elsewhere, and unmark removes it", () => {
    const column = [[0, 0], [0.8, 0], [0.8, 0.8], [0, 0.8]] as const;
    const positions = [...column.flatMap(([x, z], i) => panel(x, z, column[(i + 1) % 4]![0], column[(i + 1) % 4]![1])), ...panel(-6, 5, 6, 5)];
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    const { unmark } = markPiers([new THREE.Mesh(geometry)]);
    const edge = geometry.getAttribute("astraPierEdge") as THREE.BufferAttribute;
    for (let face = 0; face < 4; face++) {
      const along = Array.from({ length: 6 }, (_, k) => edge.getX(face * 6 + k));
      for (let k = 0; k < 6; k++) expect(edge.getY(face * 6 + k)).toBeCloseTo(0.8, 5);
      // Every vertex sits on one of the face's two arrises: 0 m or 0.8 m along it, and both occur.
      expect(along.every((t) => Math.abs(t) < 1e-5 || Math.abs(t - 0.8) < 1e-5)).toBe(true);
      expect(along.some((t) => Math.abs(t) < 1e-5) && along.some((t) => Math.abs(t - 0.8) < 1e-5)).toBe(true);
    }
    for (let v = 24; v < edge.count; v++) expect([edge.getX(v), edge.getY(v)]).toEqual([0, 0]);
    unmark();
    expect(geometry.getAttribute("astraPierEdge")).toBeUndefined();
  });

  it("marks plain walls with zeros, so a pier twin never reads a stale attribute default", () => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(panel(-6, 5, 6, 5), 3));
    const { piers, unmark } = markPiers([new THREE.Mesh(geometry)]);
    expect(piers).toBe(0);
    const flag = geometry.getAttribute("astraPier") as THREE.BufferAttribute;
    const edge = geometry.getAttribute("astraPierEdge") as THREE.BufferAttribute;
    expect(Array.from(flag.array).every((v) => v === 0)).toBe(true);
    expect(Array.from(edge.array).every((v) => v === 0)).toBe(true);
    unmark();
    expect(geometry.getAttribute("astraPier")).toBeUndefined();
  });

  it("gives corner vertices two faces share no edge data, so a guard never smears round the arris", () => {
    // Indexed column: the four bottom and four top corners are shared by the faces either side.
    const corners = [[0, 0], [0.8, 0], [0.8, 0.8], [0, 0.8]] as const;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute([...corners.flatMap(([x, z]) => [x, 0, z]), ...corners.flatMap(([x, z]) => [x, 3, z])], 3));
    geometry.setIndex(corners.flatMap((_, i) => { const j = (i + 1) % 4; return [i, j, j + 4, i, j + 4, i + 4]; }));
    const { piers } = markPiers([new THREE.Mesh(geometry)]);
    expect(piers).toBe(1);
    const flag = geometry.getAttribute("astraPier") as THREE.BufferAttribute;
    const edge = geometry.getAttribute("astraPierEdge") as THREE.BufferAttribute;
    expect(Array.from(flag.array).every((v) => v === 1)).toBe(true);
    for (let v = 0; v < edge.count; v++) expect(edge.getY(v)).toBe(0);
  });
});

describe("rallyFinish tread", () => {
  it("keys riser and nosing detail into distinct programs and leaves other finishes untouched", () => {
    const plain = rallyFinish("paint", 0x9b998e), riser = rallyFinish("paint", 0x9b998e, { tread: "riser" });
    const nosing = rallyFinish("alloy", 0x202c33, { tread: "nosing" });
    expect(plain.fragmentShader).not.toMatch(/treadTop|groove|vUv\.y/);
    expect(riser.fragmentShader).toContain("smoothstep(.885, .915, vUv.y)");
    expect(nosing.fragmentShader).toContain("float groove");
    // Grooves only on the nosing's top face, never down its front or the enclosure trims that share mat.nosing.
    expect(nosing.fragmentShader).toContain("float treadTop = smoothstep(.9, .97, N.y);");
    expect(new Set([plain.fragmentShader, riser.fragmentShader, nosing.fragmentShader]).size).toBe(3);
    // A textured finish reads its uv through the map transform, not the step parts' own uv: no tread detail.
    const textured = rallyFinish("paint", 0xffffff, { map: new THREE.Texture(), tread: "nosing" });
    expect(textured.fragmentShader).not.toContain("groove");
  });
});
