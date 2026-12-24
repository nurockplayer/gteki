import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { astraFinishFor } from "../../../apps/web/src/explorer/astraSkin.ts";
import { centralBandMount, liftDiffuse } from "./central-kit.ts";
import placements from "./central-kit-placements.json";
import signage from "./signage.json";
import graph from "../gteki/graph.json";

const make = (name: string, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) =>
  new THREE.MeshStandardMaterial({ name, color: 0xd9d2c4, roughness: .4, ...extra });

describe("central kit diffuse lift", () => {
  it("keeps the fake self-light but skins the ceramic as paint, not a lamp", () => {
    const m = make("gteki_central_ceramic");
    // An untouched material carries the default shader hook, so the skin already treats it as paint.
    expect(astraFinishFor(m)).toBe("paint");
    // Negative control: the pre-fix lift (emissive copy at .69, no mark) reads as a lamp.
    const unmarked = m.clone();
    unmarked.emissive.copy(unmarked.color);
    unmarked.emissiveIntensity = .69;
    expect(unmarked.userData.astraShell).toBeUndefined();
    expect(astraFinishFor(unmarked)).toBe("lit");
    liftDiffuse(m);
    expect(m.emissiveIntensity).toBe(.69);
    expect(m.emissive.getHex()).toBe(m.color.getHex());
    expect(m.userData.astraShell).toBeDefined();
    expect(astraFinishFor(m)).toBe("paint");
  });

  it("marks metal finishes as alloy", () => {
    const a = make("gteki_central_steel");
    const b = make("gteki_central_frame_x", { metalness: .9 });
    liftDiffuse(a);
    liftDiffuse(b);
    expect(astraFinishFor(a)).toBe("alloy");
    expect(astraFinishFor(b)).toBe("alloy");
  });

  it("leaves real emitters and lamp-named finishes to the skin", () => {
    const real = make("gteki_central_panel", { emissive: new THREE.Color(0xffffff), emissiveIntensity: 1 });
    liftDiffuse(real);
    expect(real.userData.astraShell).toBeUndefined();
    expect(real.emissiveIntensity).toBe(1);
    const lamp = make("gteki_central_diffuser");
    liftDiffuse(lamp);
    expect(lamp.userData.astraShell).toBeUndefined();
    expect(astraFinishFor(lamp)).toBe("lit");
  });
});

describe("Central Passage lightbox mounts", () => {
  it("preserves the K2 ceiling mount at c_mid and the left/right exits on both faces of all four boxes", () => {
    const boxes = Object.values(placements.zones).flatMap(zone => Object.entries(zone.signs));
    expect(boxes).toHaveLength(4);
    const fixed = "sign-c_mid-or_n__c_mid-r";
    expect(boxes.map(([id]) => id)).toContain(fixed);
    const up = new THREE.Vector3(0, 1, 0);
    for (const [id, entry] of boxes) {
      const sign = signage.signs.find(s => s.id === id)!;
      const { floor, ceiling, x, y, angle } = centralBandMount(sign, entry);
      if (id === fixed) {
        // Original K2 seat. Using the newly split edge's bearing here would point both exits to one side.
        expect([floor, ceiling, x, y]).toEqual([27.91, 30.5, -27.64, 73.793]);
        expect(angle * 180 / Math.PI).toBeCloseTo(78.03925632, 7);
      } else {
        expect((angle - Math.atan2(sign.facing.x, -sign.facing.y)) * 180 / Math.PI).toBeCloseTo(12, 8);
      }
      for (const back of [false, true]) {
        const right = new THREE.Vector3(back ? -1 : 1, 0, 0).applyAxisAngle(up, angle);
        const westOnLeft = (sign.facing.x < 0) !== back;
        for (const exit of ["x13f", "x36f"]) {
          const p = graph.nodes.find(n => n.id === exit)!.position;
          const delta = new THREE.Vector3(p.x - x, 0, y - p.y);
          const side = (exit === "x13f") === westOnLeft ? -1 : 1;
          expect(delta.dot(right) * side, `${id} ${back ? "back" : "front"} ${exit}`).toBeGreaterThan(id === fixed ? 28 : 0);
        }
      }
    }
  });
});
