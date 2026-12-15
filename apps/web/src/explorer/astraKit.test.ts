import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { claddingTwin, markPiers } from "./astraKit.ts";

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
