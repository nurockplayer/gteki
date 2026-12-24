import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import * as THREE from "three";
import { expect, it } from "vitest";
import { loadShinjukuBundle } from "../data/bundle.ts";
import plan from "../data/plan.json" with { type: "json" };
import { assembleScene } from "../gteki/scene.ts";
import { prepareLayout } from "../scene/build-cache.ts";
import { RUN_WALL_OFFSET, type Plan } from "../scene/layout.ts";
import { withCanvasStub } from "./helpers/scene-digest.ts";

// #1235: the tread ends and the stringer beside them used to share a plane and flicker.
it("keeps the side faces of every flight's steps off its stringer", () => {
  const { bundle } = loadShinjukuBundle();
  const layoutBakeText = gunzipSync(readFileSync(new URL("../data/layout-baked.bin", import.meta.url))).toString("utf8");
  const { layout } = prepareLayout(bundle, plan as unknown as Plan, { reuse: true, layoutBakeText });
  const scene = withCanvasStub(() => assembleScene({ THREE, bundle, quality: "low" } as never, undefined, undefined, { layoutBakeText }));
  try {
    scene.root.updateMatrixWorld(true);
    const runs = layout.runs.filter((r) => r.mode === "stairs" && Math.abs(r.b.z - r.a.z) >= 0.05);
    expect(runs).toHaveLength(29);
    /** Upright triangles facing across the flight, near its side: [distance across, then (along, height) per corner]. */
    type Face = { across: number; box: [number, number, number, number] };
    const sideFaces = (material: string, r: typeof runs[number]) => {
      const dx = r.b.x - r.a.x, dy = r.b.y - r.a.y, L = Math.hypot(dx, dy), faces: Face[] = [], v = new THREE.Vector3();
      // The merged stair meshes are drawn as one identity instance each.
      scene.root.traverse((o) => {
        if (!(o instanceof THREE.Mesh) || o.material.name !== material || o.material.visible === false) return;
        const position = o.geometry.attributes.position!, index = o.geometry.index!;
        for (let i = 0; i < index.count; i += 3) {
          const p = [0, 1, 2].map((k) => {
            v.fromBufferAttribute(position, index.getX(i + k)).applyMatrix4(o.matrixWorld);
            const x = v.x - r.a.x, y = -v.z - r.a.y;
            return { along: (x * dx + y * dy) / L, across: (y * dx - x * dy) / L, z: v.y };
          });
          const across = p.map((q) => q.across), along = p.map((q) => q.along), z = p.map((q) => q.z);
          if (Math.max(...across) - Math.min(...across) > 1e-4 || Math.abs(Math.abs(across[0]!) - r.width / 2 - RUN_WALL_OFFSET) > 0.02) continue;
          if (Math.max(...along) < 0 || Math.min(...along) > L || Math.max(...z) < Math.min(r.a.z, r.b.z) - 0.5 || Math.min(...z) > Math.max(r.a.z, r.b.z) + 0.5) continue;
          faces.push({ across: across[0]!, box: [Math.min(...along), Math.max(...along), Math.min(...z), Math.max(...z)] });
        }
      });
      return faces;
    };
    const bad: string[] = [];
    for (const r of runs) {
      const steps = sideFaces("mat.stair", r), stringer = sideFaces("mat.nosing", r);
      expect(steps.length, r.edgeId).toBeGreaterThan(0);
      expect(stringer.length, r.edgeId).toBeGreaterThan(0);
      const close = steps.filter((s) => stringer.some((t) => Math.abs(s.across - t.across) <= 0.001 + 1e-5
        && Math.min(s.box[1], t.box[1]) - Math.max(s.box[0], t.box[0]) > 0.01 && Math.min(s.box[3], t.box[3]) - Math.max(s.box[2], t.box[2]) > 0.01));
      if (close.length) bad.push(`${r.edgeId}: ${close.length} of ${steps.length} step side faces`);
    }
    expect(bad).toEqual([]);
  } finally {
    scene.dispose();
  }
}, 15_000);
