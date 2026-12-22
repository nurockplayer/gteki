// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { readFileSync } from "node:fs";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { describe, expect, it } from "vitest";
import { CENTRAL_B1, CENTRAL_GATES, dressIkebukuroCentral, dressIkebukuroPiers, GATE_REACH, inHall, WEST_ARCADE } from "./astraIkebukuro.ts";
import { capSkirt, findPiers, onPier, PIER, pierEnamel, pierGeometry, withinPier, type Pier } from "./astraIkebukuroPier.ts";

const FLOOR = 27.91, BAND = [27.79, 28.03] as const, DEG = Math.PI / 180;
const west = (x: number, z: number) => WEST_ARCADE.some((r) => inHall(r, x, z)) && !inHall(CENTRAL_B1, x, z);
/** Renderer (x, z) of hall coordinates (along, across) on the 20° station axis. */
const hall = (a: number, c: number) => [a * Math.cos(20 * DEG) - c * Math.sin(20 * DEG), a * Math.sin(20 * DEG) + c * Math.cos(20 * DEG)] as const;
/** A PLATEAU-like prism (BoxGeometry: each side one quad of two triangles) standing on the floor, yawed about up. */
const prism = (x: number, z: number, w: number, d: number, h: number, yaw: number) =>
  new THREE.BoxGeometry(w, h, d).applyMatrix4(new THREE.Matrix4().makeRotationY(yaw * DEG).setPosition(x, FLOOR + h / 2, z));
/** Two west piers from scene/columns.json (col_046 square, col_027 rect, both 3.518 m tall). */
const A = { x: -90.08, z: -104.102, w: 1.815, d: 1.815, yaw: 66.74 }, B = { x: -104.481, z: -115.809, w: 1.832, d: 1.395, yaw: 66.72 };
const H = 31.428 - FLOOR;

/** Barriers: the two piers, a Central B1 pier, a wall, a low barrier and an open three-sided run, all in one mesh. */
function barriers() {
  const [wx, wz] = hall(-150, -100), [lx, lz] = hall(-140, -90), [ux, uz] = hall(-130, -100);
  const side = (yaw: number, dx: number, dz: number) =>
    new THREE.PlaneGeometry(1, 3).applyMatrix4(new THREE.Matrix4().makeRotationY(yaw * DEG).setPosition(ux + dx, FLOOR + 1.5, uz + dz));
  const mesh = new THREE.Mesh(mergeGeometries([
    prism(A.x, A.z, A.w, A.d, H, A.yaw), prism(B.x, B.z, B.w, B.d, H, B.yaw),
    // The Central B1 control is col_122. Also include a closed west rectangle
    // with no column record, formerly misidentified from its shape alone.
    prism(-38.712, -75.196, 1.008, .956, 2.39, 66.74), prism(-114.66, -120, 1.837, 1.337, 3.52, 66.7),
    prism(wx, wz, 10, 0.3, 3.5, -20), prism(lx, lz, 1.2, 0.1, 1.1, -20),
    side(0, 0, 0.5), side(90, 0.5, 0), side(-90, -0.5, 0),
  ])!, new THREE.MeshBasicMaterial());
  mesh.userData.gteki_role = "barriers";
  return mesh;
}
const level = (y: number, role: string, down = false) => {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(300, 300).rotateX(down ? Math.PI / 2 : -Math.PI / 2).translate(-100, y, -110), new THREE.MeshBasicMaterial());
  mesh.userData.gteki_role = role;
  return mesh;
};
const near = (p: Pier, q: { x: number; z: number }) => Math.hypot(p.centre.x - q.x, p.centre.y - q.z);

describe("west concourse pier enamel (2026-12-22 JST)", () => {
  it("finds the two measured west piers and nothing else", () => {
    const piers = findPiers(barriers(), west, BAND);
    expect(piers).toHaveLength(2);
    for (const [p, c] of [[piers.find((q) => near(q, A) < 0.5)!, A], [piers.find((q) => near(q, B) < 0.5)!, B]] as const) {
      expect(near(p, c)).toBeLessThan(1e-3);
      expect([...p.half].sort((x, y) => x - y).map((h) => h * 2)).toEqual([c.w, c.d].sort((x, y) => x - y).map((v) => expect.closeTo(v, 3)));
      expect(p.floorY).toBeCloseTo(FLOOR, 4);
      expect(p.top - p.floorY).toBeCloseTo(H, 3);
    }
    // Central B1's pier is left out by the hall test only: unfiltered, the same rule finds it, and still no wall, barrier or open run.
    expect(findPiers(barriers(), () => true, BAND)).toHaveLength(3);
  });

  it("clads only each pier's faces from the dado to the soffit, wound outward, and lays a level floor quad round each foot", () => {
    const mesh = barriers(), piers = findPiers(mesh, west, BAND);
    const soffit = FLOOR + 3;
    const { geometry, ranges, faceTris, floorQuads } = pierGeometry(mesh, west, piers, { ceilingAt: () => soffit, floorAt: () => FLOOR });
    expect(floorQuads).toBe(2);
    const pos = geometry.attributes.position!, nrm = geometry.attributes.normal!, pa = geometry.attributes.pa!, pb = geometry.attributes.pb!;
    expect(pos.count).toBe(3 * (faceTris + 2 * floorQuads));
    // Complete and single: the faces cover each pier's perimeter from the dado to the soffit exactly once.
    let area = 0;
    for (let k = 0; k < pos.count; k += 3) {
      const v = [0, 1, 2].map((j) => new THREE.Vector3().fromBufferAttribute(pos, k + j));
      if (nrm.getY(k) < 0.5) area += new THREE.Vector3().subVectors(v[1]!, v[0]!).cross(new THREE.Vector3().subVectors(v[2]!, v[0]!)).length() / 2;
    }
    expect(area).toBeCloseTo((4 * A.w + 2 * (B.w + B.d)) * (soffit - FLOOR - PIER.dado), 2);
    ranges.forEach(([start, count], i) => {
      const p = piers[i]!;
      for (let k = start; k < start + count; k += 3) {
        const v = [0, 1, 2].map((j) => new THREE.Vector3().fromBufferAttribute(pos, k + j));
        const n = new THREE.Vector3().fromBufferAttribute(nrm, k);
        const wound = new THREE.Vector3().subVectors(v[1]!, v[0]!).cross(new THREE.Vector3().subVectors(v[2]!, v[0]!));
        expect(wound.dot(n)).toBeGreaterThan(0);
        for (const [j, w] of v.entries()) {
          if (n.y > 0.5) {
            expect(w.y).toBeCloseTo(FLOOR + PIER.lift, 4);
            expect(withinPier(p, w.x, w.z, PIER.reach + 0.05 + 1e-4)).toBe(true);
            expect(pb.getX(k + j)).toBeCloseTo(p.half[0], 5);
            continue;
          }
          expect(w.y).toBeGreaterThanOrEqual(FLOOR + PIER.dado - 1e-4);
          expect(w.y).toBeLessThanOrEqual(soffit + 1e-4);
          expect(onPier(p, w.x, w.z, 1e-3)).toBe(true);
          // Outward: the face normal points away from the pier's centre.
          expect(n.x * (w.x - p.centre.x) + n.z * (w.z - p.centre.y)).toBeGreaterThan(0);
          const width = pa.getY(k + j);
          expect([2 * p.half[0], 2 * p.half[1]].some((s) => Math.abs(s - width) < 1e-4)).toBe(true);
          expect(pa.getX(k + j)).toBeGreaterThanOrEqual(0);
          expect(pa.getX(k + j)).toBeLessThanOrEqual(width + 1e-6);
          expect([pa.getZ(k + j), pa.getW(k + j)]).toEqual([expect.closeTo(FLOOR, 4), expect.closeTo(soffit, 4)]);
        }
      }
    });
    // No soffit found: up to the pier's own top.
    const bare = pierGeometry(mesh, west, piers, {}).geometry.attributes.position!;
    let top = 0;
    for (let i = 0; i < bare.count; i++) top = Math.max(top, bare.getY(i));
    expect(top).toBeCloseTo(FLOOR + H, 3);
  });

  it("lays no floor quad over a step or a hole beside the foot", () => {
    const mesh = barriers(), piers = findPiers(mesh, west, BAND);
    const nearB = (x: number, z: number) => Math.hypot(x - B.x, z - B.z) < 3;
    expect(pierGeometry(mesh, west, piers, { floorAt: (x, z) => (nearB(x, z) ? FLOOR + 0.05 : FLOOR) }).floorQuads).toBe(1);
    expect(pierGeometry(mesh, west, piers, { floorAt: (x, z) => (nearB(x, z) && x > B.x ? null : FLOOR) }).floorQuads).toBe(1);
  });

  it("is one look-only draw that leaves out piers a kit sleeve covers and disposes what it made", () => {
    const enamel = pierEnamel(barriers(), west, BAND, { floorAt: () => FLOOR, ceilingAt: () => FLOOR + 3 })!;
    const { mesh } = enamel, geometry = mesh.geometry, material = mesh.material as THREE.ShaderMaterial;
    expect(mesh.name).toBe("astra-ikb-pier-enamel");
    expect(mesh.userData.astraSkin).toBe(false);
    expect([material.transparent, material.depthWrite, material.depthTest, material.side]).toEqual([true, false, true, THREE.FrontSide]);
    expect([material.blendSrc, material.blendDst]).toEqual([THREE.DstColorFactor, THREE.SrcAlphaFactor]);
    expect(material.fragmentShader).not.toMatch(/\$\{|sampler2D|texture2D/);
    const hits: THREE.Intersection[] = [];
    mesh.raycast(new THREE.Raycaster(new THREE.Vector3(A.x, FLOOR + 1.5, A.z + 5), new THREE.Vector3(0, 0, -1)), hits);
    expect(hits).toHaveLength(0);
    const a = enamel.piers.findIndex((p) => near(p, A) < 0.5), pos = geometry.attributes.position!;
    let ofA = 0;
    for (let i = 0; i < pos.count; i++) if (withinPier(enamel.piers[a]!, pos.getX(i), pos.getZ(i), PIER.reach + 0.1)) ofA++;
    expect(ofA).toBeGreaterThan(0);
    expect(enamel.hide([new THREE.Vector2(A.x, A.z)])).toBe(1);
    const kept = geometry.index!;
    expect(kept.count).toBe(pos.count - ofA);
    for (let i = 0; i < kept.count; i++) {
      const v = new THREE.Vector3().fromBufferAttribute(geometry.attributes.position!, kept.getX(i));
      expect(withinPier(enamel.piers[a]!, v.x, v.z, PIER.reach + 0.1)).toBe(false);
    }
    expect(enamel.hide([new THREE.Vector2(A.x, A.z), new THREE.Vector2(0, 0)])).toBe(1);
    expect(geometry.index).toBe(kept);
    expect(enamel.hide([])).toBe(0);
    expect(geometry.index).toBeNull();
    let disposed = 0;
    geometry.addEventListener("dispose", () => disposed++);
    material.addEventListener("dispose", () => disposed++);
    enamel.dispose();
    expect(disposed).toBe(2);
  });

  it("adds the enamel once on desktop, updates it as kit sleeves join, never on phone, and restores", () => {
    const root = new THREE.Group();
    root.add(barriers(), level(FLOOR, "floor"), level(FLOOR + 3, "ceiling", true));
    root.updateMatrixWorld(true);
    const before = root.children.length;
    expect(dressIkebukuroPiers(root, false)).toBeNull();
    expect(root.getObjectByName("astra-ikb-pier-enamel")).toBeUndefined();
    const restore = dressIkebukuroPiers(root, true)!;
    expect(root.children.slice(before).map((o) => o.name)).toEqual(["astra-ikb-pier-enamel"]);
    expect(root.userData.astraIkbPierEnamel).toMatchObject({ piers: 2, floorQuads: 2, hidden: 0, draws: 1 });
    expect(root.userData.astraIkbPierEnamel.faceTris).toBeGreaterThan(0);
    expect(dressIkebukuroPiers(root, true)).toBeNull();
    expect(root.children.length).toBe(before + 1);
    // The kit's sleeve over pier A joins: its own skirt sleeve is added and the enamel leaves that pier to it.
    const kit = new THREE.InstancedMesh(new THREE.BoxGeometry(0.6, 0.1, 0.6).translate(0, 0.05, 0), new THREE.MeshBasicMaterial(), 1);
    kit.name = "kit_column:gteki_column_square_600:test";
    kit.userData = { gteki_role: "kit_column" };
    kit.setMatrixAt(0, new THREE.Matrix4().makeRotationY(A.yaw * DEG).setPosition(A.x, FLOOR, A.z));
    const group = new THREE.Group();
    group.add(kit);
    root.add(group);
    const sleeves = dressIkebukuroPiers(root, true)!;
    expect(root.userData.astraIkbPierEnamel.hidden).toBe(1);
    sleeves();
    restore();
    group.removeFromParent();
    expect(root.children.length).toBe(before);
    expect(root.userData.astraIkbPierEnamel).toBeUndefined();
    // Restored, the next pass builds it again.
    const again = dressIkebukuroPiers(root, true)!;
    expect(root.getObjectByName("astra-ikb-pier-enamel")).toBeDefined();
    again();
  });

  it("caps the phone dado in its own shader only inside the west concourse", () => {
    const material = capSkirt(new THREE.MeshBasicMaterial({ color: 0x374141 }), "float astraFade(vec2 p){ return 1.; }", FLOOR);
    const shader = { vertexShader: THREE.ShaderLib.basic.vertexShader, fragmentShader: THREE.ShaderLib.basic.fragmentShader, uniforms: {} };
    material.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
    expect(shader.vertexShader).toMatch(/vSkirtW = \(modelMatrix\*vec4\(transformed, 1\.\)\)\.xyz;/);
    expect(shader.fragmentShader).toMatch(/varying vec3 vSkirtW;[\s\S]*astraFade\(vSkirtW\.xz\)/);
    expect(shader.fragmentShader).toContain(`h = vSkirtW.y-${FLOOR.toFixed(4)}`);
    expect(material.customProgramCacheKey()).toBe("astra-ikb-skirt-cap");
  });
});

describe("west concourse pier enamel on the station (2026-12-22 JST)", () => {
  const stationFile = (path: string) => readFileSync(new URL(`../../../../stations/ikebukuro/gteki/${path}`, import.meta.url));
  const loadStation = async () => {
    const loader = new GLTFLoader().register(() => ({ name: "headless-textures", loadTexture: async () => new THREE.Texture() }));
    return (await loader.parseAsync(new Uint8Array(stationFile("assets/ikebukuro_b1_lit.glb")).buffer, "")).scene;
  };
  type Column = { id: string; centre: [number, number]; width: number; depth: number; base_z: number; top_z: number; kit: string | null };
  const columns = (JSON.parse(readFileSync(new URL("../../../../stations/ikebukuro/scene/columns.json", import.meta.url)).toString()) as { columns: Column[] })
    .columns.map((c) => ({ ...c, x: c.centre[0], z: -c.centre[1] })).filter((c) => west(c.x, c.z));
  const graph = JSON.parse(stationFile("graph.json").toString()) as { nodes: Array<{ id: string; position: { x: number; y: number } }> };

  it("finds the measured columns of the west concourse in the barriers and clads nothing else", async () => {
    const root = new THREE.Group();
    root.add(await loadStation());
    root.updateMatrixWorld(true);
    let barriersMesh: THREE.Mesh | undefined;
    root.traverse((o) => { if (!barriersMesh && o instanceof THREE.Mesh && o.userData.gteki_role === "barriers") barriersMesh = o; });
    const piers = findPiers(barriersMesh!, west, BAND);
    expect(columns.length).toBe(20);
    // Every pier is a measured column (centre, plan size, foot); the full west set must match one-to-one.
    for (const p of piers) {
      const c = columns.find((q) => near(p, q) < 0.3);
      expect(c, `${p.centre.x.toFixed(2)},${p.centre.y.toFixed(2)}`).toBeDefined();
      expect(Math.max(...p.half) * 2).toBeCloseTo(Math.max(c!.width, c!.depth), 0);
      expect(p.floorY).toBeCloseTo(c!.base_z, 1);
    }
    expect(piers).toHaveLength(columns.length);
    for (const c of columns) expect(piers.filter(p => near(p, c) < .05), c.id).toHaveLength(1);
    // Desktop: one draw far from both JR Central gates; phone: nothing added. Restores.
    const before = root.children.length;
    expect(dressIkebukuroPiers(root, false)).toBeNull();
    expect(root.children.length).toBe(before);
    const restore = dressIkebukuroPiers(root, true)!;
    const mesh = root.getObjectByName("astra-ikb-pier-enamel") as THREE.Mesh;
    expect(root.children.length).toBe(before + 1);
    const gates = CENTRAL_GATES.map((id) => graph.nodes.find((n) => n.id === id)!.position).map((p) => new THREE.Vector2(p.x, -p.y));
    const pos = mesh.geometry.attributes.position!;
    for (let i = 0; i < pos.count; i++) {
      expect(inHall(CENTRAL_B1, pos.getX(i), pos.getZ(i))).toBe(false);
      expect(Math.min(...gates.map((g) => Math.hypot(g.x - pos.getX(i), g.y - pos.getZ(i))))).toBeGreaterThan(GATE_REACH + 4);
    }
    expect(root.userData.astraIkbPierEnamel).toMatchObject({ piers: columns.length, draws: 1 });
    expect(root.userData.astraIkbPierEnamel.faceTris).toBeGreaterThanOrEqual(8 * columns.length);
    restore();
    expect(root.children.length).toBe(before);
  }, 30_000);

  it("caps the barriers' dado strip on phone only, in the same draw", async () => {
    for (const highQuality of [false, true]) {
      const root = new THREE.Group();
      root.add(await loadStation());
      root.updateMatrixWorld(true);
      const dispose = dressIkebukuroCentral(root, new THREE.PerspectiveCamera(), "", highQuality)!;
      const strip = root.getObjectByName("astra-ikb-skirt-barriers") as THREE.Mesh;
      expect(strip.material).toBeInstanceOf(THREE.MeshBasicMaterial);
      expect((strip.material as THREE.Material).customProgramCacheKey() === "astra-ikb-skirt-cap", `${highQuality}`).toBe(!highQuality);
      expect(root.getObjectByName("astra-ikb-pier-enamel")).toBeUndefined();
      dispose();
    }
  }, 40_000);
});
