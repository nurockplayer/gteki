import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { markAstraShell } from "@gteki/scene-api";
import type { StationBundle } from "@gteki/schema";
import { AstraSkin, astraFinishFor, astraStationFrame } from "./astraSkin.ts";
import { collectOpeningClips, setOpeningNearClip } from "./followCamera.ts";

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

describe("AstraSkin opening near clip", () => {
  it("keeps the station's opening clip plane on the skinned twin so the explorer can still move it", () => {
    const clip = new THREE.Plane(new THREE.Vector3(0, 1, 0), 1e6);
    const trim = new THREE.MeshStandardMaterial({ name: "gteki_exit1_trim" });
    trim.clippingPlanes = [clip];
    trim.userData.openingNearClip = clip;
    const rail = new THREE.Mesh(new THREE.BoxGeometry(1, 0.05, 0.05), trim);
    const root = new THREE.Group().add(rail);
    const skin = new AstraSkin({ day: false, streetY: 0, floors: [0] });
    expect(skin.apply(root)).toBe(1);
    const twin = rail.material as unknown as THREE.ShaderMaterial;
    expect(twin).toBeInstanceOf(THREE.ShaderMaterial);
    expect(twin.clipping).toBe(true);
    expect(twin.clippingPlanes?.[0]).toBe(clip);
    expect(twin.userData.openingNearClip).toBe(clip);
    expect(collectOpeningClips(root)).toEqual([clip]);
    // The explorer's camera move reaches the plane the twin clips against; release passes everything again.
    const camera = new THREE.PerspectiveCamera();
    camera.position.set(0, 1, 0);
    camera.lookAt(0, 1, -5);
    camera.updateMatrixWorld();
    setOpeningNearClip(collectOpeningClips(root), camera);
    expect(twin.clippingPlanes![0]!.distanceToPoint(new THREE.Vector3(0, 1, -1))).toBeLessThan(0);
    setOpeningNearClip(collectOpeningClips(root), null);
    expect(twin.clippingPlanes![0]!.distanceToPoint(new THREE.Vector3(0, 1, -1))).toBeGreaterThan(0);
    skin.restore();
    expect(rail.material).toBe(trim);
    expect(collectOpeningClips(root)).toEqual([clip]);
  });
});
