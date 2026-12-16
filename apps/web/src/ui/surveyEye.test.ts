// @vitest-environment jsdom
import { Vector3 } from "three";
import { describe, it, expect } from "vitest";
import { surveyLens } from "./surveyEye.ts";
import { buildUndergroundSection, surveyEnvelope, type SectionData } from "../../../../stations/shared/undergroundSection.ts";
import i1 from "../../../../stations/ikebukuro/data/plateau-section.json" with { type: "json" };
import i2 from "../../../../stations/ikebukuro/data/plateau-envelope.json" with { type: "json" };
import s1 from "../../../../stations/shinjuku/data/plateau-section.json" with { type: "json" };
import s2 from "../../../../stations/shinjuku/data/plateau-envelope.json" with { type: "json" };
describe("independent PLATEAU interior camera", () => {
  for (const [id, source, cover, tp] of [
    ["shinjuku", s1, s2, 33.333],
    ["ikebukuro", i1, i2, 27.91],
  ] as const) {
    it(`inspects the real ${id} floor and keeps its position and orientation when switching language`, () => {
      const d = source as unknown as SectionData;
      const model = buildUndergroundSection(d, id);
      const ceiling = surveyEnvelope(cover as unknown as Parameters<typeof surveyEnvelope>[0], d, id);
      const lens = surveyLens(model.root, ceiling);
      const host = document.createElement("div");
      document.body.append(host);
      const enter = (v: Vector3 | null) => lens.open(host, "ja", id === "ikebukuro", v, () => {});
      try {
        expect(enter(new Vector3(0, 0, 0))).toBeNull();
        const view = enter(null)!;
        try {
          const camera = view.frame(0), start = camera.position.clone();
          expect(start.y).toBeCloseTo(tp + 1.58, 3);
          const key = (code: string, down: boolean) => window.dispatchEvent(new KeyboardEvent(down ? "keydown" : "keyup", { code }));
          key("KeyW", true);
          for (let i = 0; i < 200; i++) view.frame(.05);
          key("KeyW", false);
          expect(camera.position.distanceTo(start)).toBeGreaterThan(20);
          key("ArrowRight", true);
          view.frame(.05);
          key("ArrowRight", false);
          const pose = camera.position.clone(), turn = camera.quaternion.clone();
          view.relabel("en");
          expect(host.querySelector<HTMLElement>(".survey-eye")?.lang).toBe("en");
          expect(view.frame(0).position.equals(pose)).toBe(true);
          expect(camera.quaternion.equals(turn)).toBe(true);
          expect(view.scene.getObjectByName(model.root.name)).toBeUndefined();
          expect(model.root.children).toHaveLength(2);
        } finally { view.dispose(); }
        expect(host.querySelector(".survey-eye")).toBeNull();
      } finally {
        lens.dispose();
        model.dispose();
        host.remove();
      }
    });
  }
});
