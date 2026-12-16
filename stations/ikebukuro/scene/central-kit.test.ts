import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { astraFinishFor } from "../../../apps/web/src/explorer/astraSkin.ts";
import { liftDiffuse } from "./central-kit.ts";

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
