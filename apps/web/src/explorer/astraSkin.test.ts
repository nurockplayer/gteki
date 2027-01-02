import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { markAstraShell } from "@gteki/scene-api";
import type { StationBundle } from "@gteki/schema";
import { b1HeroZone } from "../../../../stations/shinjuku/scene/b1-lightmap.ts";
import { Explorer } from "./explorer.ts";
import { AstraSkin, astraFinishFor, astraStationFrame, bindHallLights, toneKeptMaterials } from "./astraSkin.ts";
import { collectOpeningClips, setOpeningNearClip } from "./followCamera.ts";
import { StreetBackdrop } from "./streetBackdrop.ts";

it.each(["?skin=legacy", "?station=shinjuku&next=1"])("uses the Astra film for %s", search => {
  vi.stubGlobal("location", new URL(search, "https://example.org/"));
  try {
    const film = vi.fn();
    const explorer = Object.assign(Object.create(Explorer.prototype), {
      station: { key: "shinjuku" }, quality: "high", astraFilms: new Map([[false, film]]),
    });
    explorer.setupComposer();
    expect(explorer.astraFilm).toBe(film);
  } finally {
    vi.unstubAllGlobals();
  }
});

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

describe("B1 light grid", () => {
  it("keeps the Shinjuku preview's live Cycles hook and releases its sheen on unbind", () => {
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshStandardMaterial({ name: "mat.floor" }));
    floor.name = "walkable";
    const root = new THREE.Group().add(floor);
    const zone = b1HeroZone({ THREE } as Parameters<typeof b1HeroZone>[0], root);
    const unbind = bindHallLights([floor], [new THREE.Matrix4().makeTranslation(0, 3, 0)], new THREE.Vector2(1, 0), 0, [4, 3.6]);
    expect(astraFinishFor(floor.material)).toBeNull();
    toneKeptMaterials(root);
    const compile = () => {
      const shader = { vertexShader: "#include <worldpos_vertex>", fragmentShader: "void main() {\n#include <opaque_fragment>\n}", uniforms: {} };
      floor.material.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
      return shader;
    };
    const before = compile(), key = floor.material.customProgramCacheKey();
    expect(before.uniforms).toHaveProperty("hallMap");
    expect(before.fragmentShader).toMatch(/if \(b1Enabled\)[\s\S]+outgoingLight = hallStone/);
    unbind();
    const after = compile();
    expect(after.uniforms).toHaveProperty("b1Atlas");
    expect(after.uniforms).not.toHaveProperty("hallMap");
    expect(floor.material.customProgramCacheKey()).not.toBe(key);
    zone.dispose();
  });

  it("keeps gaps, stepped ceilings and the padded edge dark and releases the shared lamp map", () => {
    const mesh = () => new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshStandardMaterial());
    const paid = mesh(), free = mesh(), wall = mesh(), root = new THREE.Group().add(paid, free, wall);
    const lamps = [-1, 0, 1].map(i => new THREE.Matrix4().makeTranslation(3.6, i === 0 ? -4 : -4.7, i * 4));
    const unbind = bindHallLights([paid, free], lamps, new THREE.Vector2(0, 1), -7.8, [4, 3.6]);
    const skin = new AstraSkin({ day: true, streetY: 0, floors: [-7.8] });
    const uniform = (m: THREE.Mesh) => (m.material as THREE.ShaderMaterial).uniforms.hallMap?.value;
    skin.apply(root);
    const map = uniform(paid) as THREE.DataTexture;
    expect(uniform(free)).toBe(map);
    expect(uniform(wall)).toBeUndefined();
    expect(map.image.data).toEqual(new Uint8Array([0, 0, 0, 0, 0, 0, 255, 0, 255, 0, 0, 0, 0, 0, 0]));
    let disposed = 0;
    map.addEventListener("dispose", () => disposed++);
    skin.restore();
    unbind();
    expect(disposed).toBe(1);
    skin.apply(root);
    expect(uniform(paid)).toBeUndefined();
    skin.restore();
  });
});

it("can keep the street daylight and haze while still dressing the ground", () => {
  const street = new StreetBackdrop();
  const sky = street.group.children.find(o => o instanceof THREE.Mesh && o.material instanceof THREE.ShaderMaterial) as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  const ground = street.group.getObjectByName("street-backdrop-ground") as THREE.Mesh;
  const original = ground.material;
  const colours = () => ["uZenith", "uHorizon"].map(key => sky.material.uniforms[key]!.value.getHex());
  const daylight = colours();
  const skin = new AstraSkin({ day: false, streetY: 0, floors: [0] });
  skin.applyStreet(street.group, true);
  expect(colours()).toEqual(daylight);
  expect(ground.material).not.toBe(original);
  skin.restore();
  street.dispose();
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
