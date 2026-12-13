import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { markAstraShell } from "@gteki/scene-api";
import type { StationBundle } from "@gteki/schema";
import { astraFinishFor, astraStationFrame } from "./astraSkin.ts";

const hooked = (m: THREE.Material, key: string) => {
  m.onBeforeCompile = (shader) => { shader.fragmentShader += `// ${key}`; };
  m.customProgramCacheKey = () => key;
  return m;
};

describe("astraFinishFor", () => {
  it("keeps materials with their own shader hook unless the station marked it as its old look", () => {
    expect(astraFinishFor(new THREE.MeshStandardMaterial())).toBe("paint");
    expect(astraFinishFor(hooked(new THREE.MeshStandardMaterial(), "rider-animation"))).toBeNull();
    const shell = hooked(new THREE.MeshStandardMaterial(), "old-look");
    markAstraShell(shell);
    expect(astraFinishFor(shell)).toBe("paint");
  });

  it("opts back out once something wraps the marked hook, also on a dresser's clone", () => {
    const shell = hooked(new THREE.MeshStandardMaterial(), "old-look");
    markAstraShell(shell);
    const clone = hooked(shell.clone(), "old-look|dresser");
    expect(astraFinishFor(clone)).toBeNull();
    hooked(shell, "old-look|camera-cut");
    expect(astraFinishFor(shell)).toBeNull();
  });

  it("takes the marked finish and never lights a lamp housing", () => {
    const diffuser = hooked(new THREE.MeshStandardMaterial(), "diffuser");
    markAstraShell(diffuser, { finish: "lit" });
    expect(astraFinishFor(diffuser)).toBe("lit");
    expect(astraFinishFor(new THREE.MeshStandardMaterial({ name: "mat.lightHousing" }))).toBe("alloy");
    expect(astraFinishFor(new THREE.MeshBasicMaterial())).toBeNull();
    expect(astraFinishFor(new THREE.MeshStandardMaterial({ toneMapped: false }))).toBeNull();
  });

  it("shades an emissive-mapped palette atlas as a surface, not a lamp", () => {
    const atlas = new THREE.Texture(), leds = new THREE.Texture();
    const palette = new THREE.MeshStandardMaterial({ name: "gteki_palette", map: atlas, emissiveMap: leds, emissive: 0xffffff });
    expect(astraFinishFor(palette)).toBe("paint");
    expect(astraFinishFor(new THREE.MeshStandardMaterial({ emissive: 0xffffff }))).toBe("lit");
  });
});

describe("astraStationFrame", () => {
  it("puts the street at the station's own ordinal-0 floor", () => {
    const floor = (ordinal: number, renderElevationM: number, intermediate = false) => ({ ordinal, renderElevationM, intermediate });
    const ikebukuro = { floors: [floor(-1, 27.9), floor(0, 32.5)] } as unknown as StationBundle;
    expect(astraStationFrame(ikebukuro)).toEqual({ streetY: 32.5, floors: [27.9, 32.5] });
    const shinjuku = { floors: [floor(1, 0), floor(0, 0), floor(-0.5, -6.19, true), floor(-1, -7.8)] } as unknown as StationBundle;
    expect(astraStationFrame(shinjuku).streetY).toBe(0);
  });
});
