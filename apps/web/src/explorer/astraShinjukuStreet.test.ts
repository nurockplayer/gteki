import * as THREE from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AstraSkin } from "./astraSkin.ts";
import { dressShinjukuStreet } from "./astraShinjukuStreet.ts";
import { collectOpeningClips, setOpeningNearClip } from "./followCamera.ts";

/** The Exit 1 kit as exit-look.ts loadExitOpening leaves it: the trim (stair handrail) carries the opening clip. */
function exitKit() {
  const clip = new THREE.Plane(new THREE.Vector3(0, 1, 0), 1e6);
  const trim = new THREE.MeshStandardMaterial({ name: "gteki_exit1_trim" });
  trim.clippingPlanes = [clip];
  trim.userData.openingNearClip = clip;
  const steel = new THREE.MeshStandardMaterial({ name: "gteki_exit1_steel" });
  const box = new THREE.BoxGeometry(1, 1, 1);
  type AnyMat = THREE.Material | THREE.Material[];
  const rail: THREE.Mesh<THREE.BoxGeometry, AnyMat> = new THREE.Mesh(box, trim);
  const post: THREE.Mesh<THREE.BoxGeometry, AnyMat> = new THREE.Mesh(box, steel);
  const both: THREE.Mesh<THREE.BoxGeometry, AnyMat> = new THREE.Mesh(box, [steel, trim]);
  const kit = new THREE.Group();
  kit.name = "exit1-baked-look";
  kit.add(rail, post, both);
  const surface = new THREE.Group();
  surface.name = "surface-render-only";
  surface.add(kit);
  const root = new THREE.Group();
  root.add(surface);
  return { root, surface, clip, trim, steel, rail, post, both };
}

/** Expand `#include <chunk>` the way three's program builder does. */
const expand = (src: string): string => src.replace(/^[ \t]*#include +<([\w.]+)>/gm, (_, name: string) => expand((THREE.ShaderChunk as Record<string, string>)[name] ?? ""));

describe("dressShinjukuStreet Exit 1 handrail clip", () => {
  it("keeps the same plane and openingNearClip on the rail's own finish, through the skin pass and restore", () => {
    const { root, clip, trim, steel, rail, post, both } = exitKit();
    const camera = new THREE.PerspectiveCamera();
    const restore = dressShinjukuStreet(root, camera, "", false)!;
    expect(restore).toBeTypeOf("function");

    const dressed = rail.material;
    expect(dressed).toBeInstanceOf(THREE.ShaderMaterial);
    if (!(dressed instanceof THREE.ShaderMaterial)) throw new Error("rail not dressed");
    expect(dressed.clipping).toBe(true);
    expect(dressed.clippingPlanes?.[0]).toBe(clip);
    expect(dressed.userData.openingNearClip).toBe(clip);
    // One finish per clipped source; no other finish is cut.
    const [bothSteel, bothTrim] = both.material as THREE.Material[];
    expect(bothTrim).toBe(dressed);
    expect(post.material).toBe(bothSteel);
    const postMat = post.material;
    if (!(postMat instanceof THREE.Material)) throw new Error("post material missing");
    expect(postMat.clippingPlanes ?? []).toHaveLength(0);
    // Kit materials get their part detail in the kit frame; the clipped rail keeps it on its own twin.
    expect(dressed.defines.EXIT_PART).toBe(1);
    expect(dressed.fragmentShader).toMatch(/varying vec3 loc, ln;/);
    expect((postMat as THREE.ShaderMaterial).defines.EXIT_PART).toBe(1);
    expect("clipping" in postMat ? postMat.clipping : false).toBe(false);

    // The clip chunks resolve to a plane test in both stages once three defines the plane count.
    const vs = expand(`#define NUM_CLIPPING_PLANES 1\n${dressed.vertexShader}`);
    const fs = expand(`#define NUM_CLIPPING_PLANES 1\n#define UNION_CLIPPING_PLANES 1\n${dressed.fragmentShader}`);
    expect(vs.indexOf("vec4 mvPosition")).toBeGreaterThan(-1);
    expect(vs.indexOf("vClipPosition = - mvPosition.xyz")).toBeGreaterThan(vs.indexOf("vec4 mvPosition"));
    expect(fs).toMatch(/uniform vec4 clippingPlanes\[/);
    expect(fs).toMatch(/discard/);

    // The global skin runs after the dressers and leaves street ShaderMaterials alone.
    new AstraSkin({ day: false, streetY: 0, floors: [] }).apply(root);
    expect(rail.material).toBe(dressed);
    const planes = collectOpeningClips(root);
    expect(planes).toEqual([clip]);
    camera.position.set(0, 1.6, 3);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    setOpeningNearClip(planes, camera);
    expect(dressed.clippingPlanes![0]!.constant).not.toBe(1e6);
    setOpeningNearClip(planes, null);

    // #2251 on the same plane three clips with (negative side dropped): a camera at the origin looking down -z cuts
    // the rail nearer than 1.6 m and keeps it farther out; a null camera restores the plane.
    const origin = new THREE.PerspectiveCamera();
    origin.updateMatrixWorld(true);
    setOpeningNearClip(planes, origin);
    const side = (z: number) => dressed.clippingPlanes![0]!.distanceToPoint(new THREE.Vector3(0, 0, z));
    expect(dressed.clippingPlanes![0]).toBe(clip);
    expect(side(-1)).toBeLessThan(0);
    expect(side(-2)).toBeGreaterThan(0);
    setOpeningNearClip(planes, null);
    expect(side(-1)).toBeGreaterThan(0);

    restore();
    expect(rail.material).toBe(trim);
    expect(post.material).toBe(steel);
    expect(collectOpeningClips(root)).toEqual([clip]);
  });
});

describe("dressShinjukuStreet shopfront faces", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("draws only abstract light: no text in the sign atlas", () => {
    const calls: string[] = [];
    const gradient = { addColorStop: () => {} };
    const context = new Proxy({} as Record<string, unknown>, {
      get: (target, key: string) => key in target ? target[key] : (...args: unknown[]) => {
        calls.push(key);
        return key.startsWith("create") ? gradient : key === "measureText" ? { width: 10 * String(args[0] ?? "").length } : undefined;
      },
      set: (target, key: string, value) => (target[key] = value, true),
    });
    vi.stubGlobal("document", { createElement: () => ({ width: 0, height: 0, getContext: () => context }) });

    const { root, surface } = exitKit();
    surface.userData.streetPlan = {
      exit1: { x: 0, y: 0, ux: 0, uy: 1, halfWidth: 1.5, halfLength: 4 },
      kerbs: [[-12, 5, 12, 5]],
      lamps: [[3, 6]],
      roofs: [[0, 15, 20]],
      // A long, tall wall: shop units, blades and upper-floor boxes all draw.
      walls: [[-10, 9, 10, 9, 0, -1, 22]],
    };
    const restore = dressShinjukuStreet(root, new THREE.PerspectiveCamera(), "", false)!;
    expect(surface.getObjectByName("astra-street-signs")).toBeDefined();
    expect(calls.filter((c) => c === "fillRect").length).toBeGreaterThan(10);
    expect(calls.filter((c) => /Text$/.test(c))).toEqual([]);
    restore();
    expect(surface.getObjectByName("astra-street-signs")).toBeUndefined();
  });
});

describe("dressShinjukuStreet ground clip", () => {
  // The west street area cuts the Explorer's own street out where it draws its own (stations/shinjuku/scene/areas/).
  it("can be cut by clipping planes on every material of the street, the facades and the department stores", () => {
    const root = new THREE.Group(), surface = new THREE.Group();
    surface.name = "surface-render-only";
    const names = ["ground", "asphalt", "paint", "stone", "facade-0", "facade-1"];
    for (const name of names) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
      mesh.name = `surface-${name}`;
      surface.add(mesh);
    }
    // A department store's walls and its street band: the south hall opens through Lumine 2's.
    const stores = new THREE.Group();
    stores.name = "department-stores-next";
    for (const name of ["store:facade", "store:street"]) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
      mesh.name = `surface-${name}`;
      stores.add(mesh);
      names.push(name);
    }
    surface.add(stores);
    root.add(surface);
    const restore = dressShinjukuStreet(root, new THREE.PerspectiveCamera(), "", false)!;
    for (const name of names) {
      const material = (surface.getObjectByName(`surface-${name}`) as THREE.Mesh).material as THREE.ShaderMaterial;
      expect(material, name).toBeInstanceOf(THREE.ShaderMaterial);
      const main = expand(`#define NUM_CLIPPING_PLANES 4\n#define UNION_CLIPPING_PLANES 0\n${material.fragmentShader}`).split("void main()")[1]!;
      expect(main, name).toMatch(/clippingPlanes\[[\s\S]*discard/);
    }
    restore();
  });
});
