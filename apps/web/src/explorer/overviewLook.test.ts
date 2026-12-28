import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { OverviewLook } from "./overviewLook.ts";
import { STREET_SURFACE_FLAG } from "./streetBackdrop.ts";

const GRID = "overview-metric-grid";
const gridOf = (scene: THREE.Scene) => scene.getObjectByName(GRID) as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> | undefined;
const box = (w: number, h: number, d: number, x = 0, y = 0, z = 0): THREE.Mesh => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial());
  mesh.position.set(x, y, z);
  return mesh;
};

describe("overview look", () => {
  it.each([
    { active: false, failAt: 2 }, { active: true, failAt: 3 }, { active: true, failAt: 0 },
  ])("restores the incoming look after compilation (overview=$active, failure at $failAt)", ({ active, failAt }) => {
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(), look = new OverviewLook();
    const fog = scene.fog = new THREE.Fog(0xffffff, 10, 200);
    const sky = scene.background = new THREE.Color(0x123456);
    const root = new THREE.Group(), station = box(1, 1, 1), sibling = box(2, 2, 2);
    const material = station.material as THREE.Material;
    material.side = THREE.DoubleSide;
    sibling.name = "greybox-lights";
    sibling.userData.greybox = true;
    root.add(station, sibling);
    scene.add(root);
    look.set(scene, root, active);
    const grid = gridOf(scene), background = scene.background;
    const calls: string[] = [];
    const compile = (o: THREE.Object3D, lens: THREE.Camera, target: THREE.Scene) => {
      expect(lens).toBe(camera);
      expect(target).toBe(scene);
      const overview = calls.length < 2;
      expect(scene.fog).toBe(overview ? null : fog);
      expect(material.side).toBe(overview ? THREE.FrontSide : THREE.DoubleSide);
      calls.push(o === station ? "station" : o.name);
      if (calls.length === failAt) throw new Error("compile failed");
    };
    const prepare = () => look.prepareStation({ compile } as unknown as THREE.WebGLRenderer, scene, station, camera);
    if (failAt) expect(prepare).toThrow("compile failed");
    else prepare();
    expect(calls).toEqual(["station", GRID, "station"].slice(0, failAt || 3));
    expect(look.isActive).toBe(active);
    expect(gridOf(scene)).toBe(grid);
    expect(scene.background).toBe(background);
    expect(scene.fog).toBe(active ? null : fog);
    expect(material.side).toBe(active ? THREE.FrontSide : THREE.DoubleSide);
    expect(sibling.visible).toBe(!active);
    look.set(scene, root, false);
    expect(scene.background).toBe(sky);
    expect(scene.fog).toBe(fog);
    expect(material.side).toBe(THREE.DoubleSide);
    expect(sibling.visible).toBe(true);
  });

  it("drops fog and back faces in overview and restores both exactly", () => {
    const scene = new THREE.Scene();
    const fog = new THREE.Fog(0x111111, 25, 180);
    scene.fog = fog;
    const background = new THREE.Color(0x0e0d0b);
    scene.background = background;
    const root = new THREE.Group();
    const ceiling = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
    const sign = new THREE.MeshBasicMaterial({ side: THREE.BackSide });
    const shared = new THREE.Mesh(new THREE.PlaneGeometry(), ceiling);
    root.add(shared, new THREE.Mesh(new THREE.PlaneGeometry(), ceiling), new THREE.Mesh(new THREE.PlaneGeometry(), [sign, ceiling]));
    scene.add(root);
    const look = new OverviewLook();
    look.set(scene, root, true);
    expect(scene.fog).toBeNull();
    // Slate fallback backdrop (#1a3043, the grid's edge colour), not the old flat grey.
    expect((scene.background as THREE.Color).getHexString(THREE.SRGBColorSpace)).toBe("1a3043");
    expect(ceiling.side).toBe(THREE.FrontSide);
    expect(sign.side).toBe(THREE.BackSide);
    look.set(scene, root, true); // idempotent
    expect(scene.children.filter((c) => c.name === GRID)).toHaveLength(1);
    look.set(scene, root, false);
    expect(scene.fog).toBe(fog);
    expect(scene.background).toBe(background);
    expect(ceiling.side).toBe(THREE.DoubleSide);
    expect(sign.side).toBe(THREE.BackSide);
    expect(gridOf(scene)).toBeUndefined();
    expect(scene.children).toEqual([root]);
    expect(look.isActive).toBe(false);
  });

  it("draws the grid as a background that cannot hide, haze, clip, pick or bound anything", () => {
    const scene = new THREE.Scene();
    const root = new THREE.Group();
    root.add(box(40, 6, 20, 10, -12, 5));
    scene.add(root);
    const rootBefore = new THREE.Box3().setFromObject(root);
    const look = new OverviewLook();
    look.set(scene, root, true);
    const grid = gridOf(scene)!;
    expect(grid.parent).toBe(scene); // never inside the station root (traversal, framing, routes)
    expect(root.getObjectByName(GRID)).toBeUndefined();
    const m = grid.material;
    expect(m.depthTest).toBe(false);
    expect(m.depthWrite).toBe(false);
    expect(m.fog).toBe(false);
    expect(m.clipping).toBe(false);
    expect(m.toneMapped).toBe(false);
    expect(m.transparent).toBe(false);
    expect(grid.frustumCulled).toBe(false);
    expect(grid.renderOrder).toBeLessThan(0);
    expect(m.fragmentShader).not.toMatch(/discard|gl_FragDepth/);
    expect(m.fragmentShader).toContain("fwidth");
    expect(m.fragmentShader).toContain("#include <colorspace_fragment>");
    // No real vertices: an override-material pass draws a zero-area triangle.
    expect(Array.from(grid.geometry.getAttribute("position").array).every((v) => v === 0)).toBe(true);
    // Bounds and picking see only the station.
    expect(new THREE.Box3().setFromObject(root).equals(rootBefore)).toBe(true);
    expect(new THREE.Box3().setFromObject(scene).equals(rootBefore)).toBe(true);
    const ray = new THREE.Raycaster(new THREE.Vector3(10, 100, 5), new THREE.Vector3(0, -1, 0));
    const hits = ray.intersectObject(scene, true);
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.every((h) => h.object !== grid)).toBe(true);
    look.set(scene, root, false);
  });

  it("puts the metric plane just below the lowest station geometry and re-derives it on re-entry", () => {
    const scene = new THREE.Scene();
    const root = new THREE.Group();
    root.add(box(100, 4, 60, 20, -8, -10)); // y -10..-6, x -30..70, z -40..20
    const street = box(1000, 1, 1000, 0, -50);
    street.userData[STREET_SURFACE_FLAG] = true;
    const hiddenPit = box(2, 2, 2, 0, -80);
    hiddenPit.visible = false;
    root.add(street, hiddenPit);
    scene.add(root);
    const look = new OverviewLook();
    look.set(scene, root, true);
    const grid = gridOf(scene)!;
    const u = grid.material.uniforms;
    expect(u.uBaseY!.value).toBeCloseTo(-10.5);
    expect(u.uCentre!.value.x).toBeCloseTo(20);
    expect(u.uCentre!.value.y).toBeCloseTo(-10);
    expect(u.uRadius!.value).toBeCloseTo(Math.hypot(100, 60) / 2);
    look.set(scene, root, false);
    root.add(box(10, 2, 10, 0, -31)); // a deeper platform arrives
    look.set(scene, root, true);
    expect(gridOf(scene)).toBe(grid); // reused, not reallocated
    expect(u.uBaseY!.value).toBeCloseTo(-32.5);
    look.set(scene, root, false);
  });

  it("falls back to finite values against an empty (still loading) world", () => {
    const scene = new THREE.Scene();
    const look = new OverviewLook();
    look.set(scene, new THREE.Group(), true);
    const u = gridOf(scene)!.material.uniforms;
    expect(Number.isFinite(u.uBaseY!.value)).toBe(true);
    expect(u.uRadius!.value).toBeGreaterThan(0);
    look.set(scene, new THREE.Group(), false);
    expect(scene.children).toHaveLength(0);
    expect(scene.background).toBeNull();
  });
});
