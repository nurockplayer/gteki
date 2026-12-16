import { readFileSync } from "node:fs";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { describe, expect, it } from "vitest";
import { dressIkebukuroCentral, inHall, stoneTint } from "./astraIkebukuro.ts";
import {
  layerCover, ORANGE_FINISH, ORANGE_ROAD, ORANGE_WASH, orangeCoords, orangeCut, orangeFade, orangeMean, orangeRect, orangeStone, orangeWash,
} from "./astraIkebukuroOrange.ts";
import { planFadeGLSL, planFadeUniforms } from "./astraKit.ts";

const file = (path: string) => readFileSync(new URL(`../../../../stations/ikebukuro/gteki/${path}`, import.meta.url));
type Pt = { x: number; y: number; z?: number };
const graph = JSON.parse(file("graph.json").toString()) as { nodes: Array<{ id: string; position: Pt }>; edges: Array<{ id: string; geometry?: Pt[] }> };
const station = JSON.parse(file("station.json").toString()) as { coverage: { areas: Array<{ id: string; polygon?: Pt[] }> } };
/** (s, u) of an ENU point. */
const su = (p: Pt) => orangeCoords(p.x, -p.y);
const gain = new THREE.Vector3(0.74, 0.8, 0.88);
const luma = ([r, g, b]: readonly number[]) => 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
/** The probe's walk height along s (orange-road.test.ts): TP 27.58, the east ramp to 27.91 over s 64.735…69.31. */
const height = (s: number) => 27.58 + 0.33 * Math.max(0, Math.min(1, (s - 64.735) / 4.575));

describe("Orange Road terrazzo: the measured frame (2026-12-17 JST)", () => {
  it("is the probe frame: or_s, or_n and the lane's ends sit on the u = -2 probe line at their measured stationing", () => {
    const node = (id: string) => graph.nodes.find((n) => n.id === id)!.position;
    const [ss, us] = su(node("or_s")), [sn, un] = su(node("or_n"));
    expect(ss).toBeCloseTo(-19.68, 1); expect(sn).toBeCloseTo(107.09, 1);
    expect(Math.abs(us + 2)).toBeLessThan(0.2); expect(Math.abs(un + 2)).toBeLessThan(0.2);
    const lane = graph.edges.find((e) => e.id === "or_s__or_n")!.geometry!;
    // The field stays inside the chord, from the wall face's first vertex to the Central Passage.
    expect(ORANGE_ROAD.s[0]).toBeGreaterThanOrEqual(su(lane[0]!)[0]);
    expect(ORANGE_ROAD.s[1]).toBeLessThanOrEqual(su(lane.at(-1)!)[0]);
  });

  it("spans exactly the wall face to the column-line faces, containing the routable strip", () => {
    expect(ORANGE_ROAD.u).toEqual([-3.31, 0]);
    const strip = station.coverage.areas.find((a) => a.id === "slice7-orange")!.polygon!;
    for (const p of strip) { const u = su(p)[1]; expect(u).toBeGreaterThan(ORANGE_ROAD.u[0]); expect(u).toBeLessThan(ORANGE_ROAD.u[1]); }
  });

  it("agrees between orangeRect and orangeCoords", () => {
    const rect = orangeRect();
    for (const [s, u, inside] of [[1, -2, true], [95, -0.1, true], [-1, -2, false], [97, -2, false], [50, -3.4, false], [50, 0.1, false]] as const) {
      const x = -87.535 + s * 0.394973 + u * 0.918693, z = -(-20.144 + s * 0.918693 - u * 0.394973);
      const [s2, u2] = orangeCoords(x, z);
      expect(s2).toBeCloseTo(s, 4); expect(u2).toBeCloseTo(u, 4);
      expect(inHall(rect, x, z)).toBe(inside);
    }
  });
});

describe("Orange Road terrazzo: the finish", () => {
  const fade = { glsl: planFadeGLSL({ axis: new THREE.Vector2(1, 0), along: [0, 1], across: [0, 1], width: 1.5 }), uniforms: {} };

  it("hands the corridor from the hall stone to the terrazzo with one complementary mask", () => {
    const cut = orangeCut(fade);
    expect(cut.glsl).toContain("float astraFadeHall(vec2 p){");
    expect(cut.glsl).toContain("return astraFadeHall(p)*(1.-orangeField(p));");
    expect(orangeFade().glsl).toContain("return orangeField(p);");
    // The same mask text on both sides, so a pixel is tinted once.
    const mask = (g: string) => g.slice(g.indexOf("const vec2 OR_O"), g.indexOf("float astraFade(vec2 p){ return"));
    expect(mask(cut.glsl)).toBe(mask(orangeFade().glsl));
    expect(() => orangeCut({ glsl: "float other(vec2 p){ return 1.; }", uniforms: {} })).toThrow();
    const uniforms = planFadeUniforms({ axis: new THREE.Vector2(1, 0), along: [0, 1], across: [0, 1], width: 1.5 });
    expect(orangeCut({ glsl: fade.glsl, uniforms }).uniforms).toBe(uniforms);
  });

  it("keeps the stone overlay's blend, bias and depth state, and its slabs everywhere else", () => {
    const plain = stoneTint(fade, gain), terrazzo = stoneTint(orangeFade(), gain, null, orangeRect().axis, orangeStone(true));
    for (const k of ["blending", "blendSrc", "blendDst", "blendSrcAlpha", "blendDstAlpha", "polygonOffsetFactor", "polygonOffsetUnits", "depthWrite", "transparent"] as const) {
      expect(terrazzo[k]).toBe(plain[k]);
    }
    expect(terrazzo.fragmentShader).not.toMatch(/sampler2D|texture2D/);
    expect(terrazzo.fragmentShader).toMatch(/min\(gain\*m\*vec3\(1\.\+warm, 1\., 1\.-warm\)\*stoneColor, vec3\(1\.500000\)\)/);
    expect(terrazzo.fragmentShader).not.toContain("vec2 h = vec2(dot(p, AX)");
    expect(plain.fragmentShader).toContain("float joint = mix(max(band(e.x, J, fw.x), band(e.y, J, fw.y)), 4.*J/S, far);");
    expect(plain.fragmentShader).not.toMatch(/orangeH|stoneColor/);
    // Desktop lays both aggregate layers, the phone one.
    expect(orangeStone(true).body.match(/orangeChips\(/g)).toHaveLength(2);
    expect(orangeStone(false).body.match(/orangeChips\(/g)).toHaveLength(1);
  });

  it("is warm grey with amber aggregate at about the stone's brightness", () => {
    for (const hq of [true, false]) {
      const mean = orangeMean(hq);
      expect(luma(mean)).toBeGreaterThan(0.93); expect(luma(mean)).toBeLessThan(1.02);
      expect(mean[0] / mean[2]).toBeGreaterThan(1.04); expect(mean[0] / mean[2]).toBeLessThan(1.25);
    }
    const [amber] = ORANGE_FINISH.chips;
    expect(amber![0] > amber![1] && amber![1] > amber![2]).toBe(true);
    expect(ORANGE_FINISH.p.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 9);
    // A chip at most r1 / 0.79 cells from its centre (the angular metric): within half a cell, so 2×2 cells suffice.
    for (const l of ORANGE_FINISH.layers) { expect(l.r[1] / 0.79).toBeLessThanOrEqual(0.5); expect(layerCover(l.r)).toBeGreaterThan(0.15); }
    expect(ORANGE_FINISH.warm + ORANGE_FINISH.warmDrift / 2).toBeLessThan(0.05);
  });

  it("frames the field with a thin, closed, neutral dark stone border: no lane line, nothing tactile-yellow", () => {
    const { border } = ORANGE_FINISH, body = orangeStone(true).body;
    expect(body).toContain("float edge = min(oe.x, oe.y)");
    expect(border.width).toBeLessThanOrEqual(0.1);
    expect(border.inset + border.width).toBeLessThan((ORANGE_ROAD.u[1] - ORANGE_ROAD.u[0]) / 4);
    expect(Math.max(...border.color) - Math.min(...border.color)).toBeLessThanOrEqual(0.05);
    expect(luma(border.color)).toBeLessThan(0.75); expect(luma(border.color)).toBeGreaterThan(0.55);
    // Square tiles, no stripes: nothing points along the corridor.
    expect(body).toMatch(/fract\(tq\/0\.600000\)/);
  });

  it("washes the ceiling gently and warmly, only round the luminaires it is given", () => {
    const peak = ORANGE_WASH.base.map((b, i) => 1 + b + ORANGE_WASH.pool[i]!);
    expect(Math.max(...peak)).toBeLessThan(1.15);
    expect(peak[0]! > peak[1]! && peak[1]! > peak[2]!).toBe(true);
    const none = orangeWash([]);
    expect(none.uniforms.pools).toBeUndefined();
    expect(none.fragmentShader).not.toContain("pools[");
    const some = orangeWash([new THREE.Vector2(40, -1.6), new THREE.Vector2(4, -1.6)]);
    expect((some.uniforms.pools!.value as THREE.Vector2[]).map((p) => p.x)).toEqual([4, 40]);
    expect(some.fragmentShader).toContain("uniform vec2 pools[2];");
    expect(orangeWash(Array.from({ length: 80 }, (_, i) => new THREE.Vector2(i, -1))).fragmentShader).toContain(`pools[${ORANGE_WASH.maxPools}]`);
    expect([some.depthWrite, some.polygonOffsetFactor, some.blendSrc]).toEqual([false, -4, THREE.DstColorFactor]);
  });
});

/** Heights of the overlay triangles over (x, z) in plan. */
const overlayAt = (positions: ArrayLike<number>, x: number, z: number) => {
  const ys: number[] = [];
  for (let i = 0; i + 8 < positions.length; i += 9) {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = Array.from({ length: 9 }, (_, k) => positions[i + k]!) as [number, number, number, number, number, number, number, number, number];
    const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (Math.abs(d) < 1e-9) continue;
    const l1 = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d, l2 = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d, l3 = 1 - l1 - l2;
    if (l1 >= 0 && l2 >= 0 && l3 >= 0) ys.push(l1 * ay + l2 * by + l3 * cy);
  }
  return ys;
};
const loadStation = async () => {
  const loader = new GLTFLoader().register(() => ({ name: "headless-textures", loadTexture: async () => new THREE.Texture() }));
  return (await loader.parseAsync(new Uint8Array(file("assets/ikebukuro_b1_lit.glb")).buffer, "")).scene;
};
/** Renderer (x, z) at (s, u). */
const at = (s: number, u: number) => { const [ax, az] = [0.394973, -0.918693]; return [-87.535 + s * ax - u * az, 20.144 + s * az + u * ax] as const; };

describe("Orange Road terrazzo on the real B1 floor", () => {
  it("lies once on the corridor's own floor, slope included, and the hall stone hands that floor over", async () => {
    const root = new THREE.Group();
    root.add(await loadStation());
    root.updateMatrixWorld(true);
    const before = root.children.length;
    const dispose = dressIkebukuroCentral(root, new THREE.PerspectiveCamera(), "", true)!;
    const added = root.children.slice(before) as THREE.Mesh[];
    const orange = added.filter((m) => m.name === "astra-ikb-orange-stone");
    expect(orange).toHaveLength(1);
    const pos = orange[0]!.geometry.attributes.position!.array;
    const pad = orangeRect(ORANGE_ROAD.pad + 1e-3);
    for (let i = 0; i < pos.length; i += 3) {
      expect(inHall(pad, pos[i]!, pos[i + 2]!)).toBe(true);
      expect(pos[i + 1]! > ORANGE_ROAD.floor[0] && pos[i + 1]! < ORANGE_ROAD.floor[1]).toBe(true);
    }
    const stones = added.filter((m) => m.name === "astra-ikb-stone");
    for (let s = 1.03; s < ORANGE_ROAD.s[1]; s += 2) for (const u of [-2, -1]) {
      const [x, z] = at(s, u), ys = overlayAt(pos, x, z);
      expect(ys, `s=${s.toFixed(2)} u=${u}`).toHaveLength(1);
      expect(Math.abs(ys[0]! - height(s)), `s=${s.toFixed(2)} u=${u}`).toBeLessThan(s > 64 && s < 70 ? 0.04 : 0.03);
      // Any hall stone under the same point is cut by the field mask: one tint per pixel, no double gain.
      for (const m of stones) if (overlayAt(m.geometry.attributes.position!.array, x, z).length) {
        expect((m.material as THREE.ShaderMaterial).fragmentShader, `s=${s.toFixed(2)}`).toContain("astraFadeHall(p)*(1.-orangeField(p))");
      }
    }
    // The ceiling wash, where the corridor has a level ceiling: over the field, at ceiling height, never a fixture.
    const stats = root.userData.astraIkebukuro;
    expect(stats.orangeFloorTris).toBeGreaterThan(0);
    for (const wash of added.filter((m) => m.name === "astra-ikb-orange-wash")) {
      const w = wash.geometry.attributes.position!.array;
      for (let i = 0; i < w.length; i += 3) {
        expect(inHall(orangeRect(1e-3), w[i]!, w[i + 2]!)).toBe(true);
        expect(w[i + 1]!).toBeGreaterThan(ORANGE_ROAD.floor[0] + ORANGE_ROAD.ceiling[0] - 0.01);
      }
    }
    expect(added.filter((m) => /orange/.test(m.name)).every((m) => m instanceof THREE.Mesh && !(m instanceof THREE.InstancedMesh))).toBe(true);
    const [rx, rz] = at(30, -2), ray = new THREE.Raycaster(new THREE.Vector3(rx, 40, rz), new THREE.Vector3(0, -1, 0));
    for (const m of added.filter((o) => /orange/.test(o.name))) expect(ray.intersectObject(m)).toEqual([]);
    // eslint-disable-next-line no-console
    console.log("astra-ikb orange", JSON.stringify({ floorTris: stats.orangeFloorTris, ceilingTris: stats.orangeCeilingTris, pools: stats.orangePools }));
    dispose();
    expect(root.children.length).toBe(before);
    expect(root.userData.astraIkebukuro).toBeUndefined();
  }, 60_000);
});
