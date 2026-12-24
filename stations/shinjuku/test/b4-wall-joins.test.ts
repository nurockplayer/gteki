import { readFileSync } from "node:fs";
import { afterAll, beforeAll, expect, it } from "vitest";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import type { StationScene } from "@gteki/scene-api";
import { loadShinjukuBundle } from "../data/bundle.ts";
import { assembleScene } from "../gteki/scene.ts";
import { loadExitLook } from "../scene/exit-look.ts";
import { withCanvasStub } from "./helpers/scene-digest.ts";
import { dressShinjukuLower } from "../../../apps/web/src/explorer/astraShinjukuLower.ts";
import { prepareRayTrees, raycastObject } from "../../../apps/web/src/explorer/meshBvh.ts";

// #2329: the default look's walls (exit look plus the rally skin) around the B4 concourse (level-B3) and the
// B4–B7 escalator bank. Heights are metres in ENU; the B4 floor is -23.74 and the B7 platform is -42.87.
const B4 = -23.74, B4_CEILING = -20.64, B7 = -42.87;
/** The painted stripe in textures.ts wallTexture, metres above the UV datum. */
const PAINTED = [2.26, 2.35];

let scene: StationScene, undress: () => void;
const meshes: THREE.Mesh[] = [];
const shaders = new Map<THREE.Material, { uniforms: Record<string, { value: any }>; fragmentShader: string }>();

beforeAll(async () => {
  const { bundle } = loadShinjukuBundle();
  const ctx = { THREE, bundle, quality: "high", look: "day",
    loadGlb: async (uri: string) => {
      const file = readFileSync(new URL(`../gteki/${uri}`, import.meta.url));
      return new GLTFLoader().parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer, "");
    },
    loadTexture: async () => new THREE.Texture() } as never;
  const exitLook = await withCanvasStub(() => loadExitLook(ctx, "day"));
  scene = withCanvasStub(() => assembleScene(ctx, undefined, undefined, { exitLook }));
  undress = withCanvasStub(() => dressShinjukuLower(scene.root));
  scene.root.updateMatrixWorld(true);
  scene.root.traverseVisible((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    if (/^(astra-.*-wall|mat\.wall)$/.test(([o.material].flat()[0] as THREE.Material).name)) meshes.push(o);
  });
  prepareRayTrees(meshes);
}, 120_000);
afterAll(() => { undress?.(); scene?.dispose(); });

type Hit = { at: THREE.Vector3; mesh: THREE.Mesh; level: string; h: number; distance: number; along: number; gradient: number };
/** Station along the B4–B7 bank (e:ac906cd95e89401b9b11858e02f20895), metres. */
const alongBank = (x: number, y: number) => 0.277 * x - 0.961 * y;
/** First wall surface along an ENU ray; h is the height above the walking datum, as the wall shader reads it. */
function cast(eye: number[], to: number[]): Hit | undefined {
  const origin = new THREE.Vector3(eye[0], eye[2], -eye[1]!);
  const ray = new THREE.Raycaster(origin, new THREE.Vector3(to[0], to[2], -to[1]!).sub(origin).normalize());
  const list: THREE.Intersection[] = [];
  for (const mesh of meshes) raycastObject(mesh, ray, list);
  const hit = list.sort((a, b) => a.distance - b.distance)[0];
  if (!hit) return;
  const mesh = hit.object as THREE.Mesh, { position, uv } = mesh.geometry.attributes;
  // The datum's rise per metre along the bank, from the face that was hit.
  const [low, , high] = [hit.face!.a, hit.face!.b, hit.face!.c]
    .map((i) => ({ s: alongBank(position!.getX(i), -position!.getZ(i)), datum: position!.getY(i) - uv!.getY(i) * 3.2 })).sort((m, n) => m.s - n.s);
  const gradient = high!.s - low!.s > 0.01 ? (high!.datum - low!.datum) / (high!.s - low!.s) : 0;
  return { along: alongBank(hit.point.x, -hit.point.z), gradient, at: new THREE.Vector3(hit.point.x, -hit.point.z, hit.point.y), mesh, level: mesh.parent!.name, h: hit.uv!.y * 3.2, distance: hit.distance };
}
function shaderOf(mesh: THREE.Mesh) {
  const material = [mesh.material].flat()[0] as THREE.Material;
  if (!shaders.has(material)) {
    const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
    material.onBeforeCompile(shader as never, null as never);
    shaders.set(material, shader);
  }
  return shaders.get(material)!;
}
/** Line-colour bands of a wall material, metres above its datum: the skin's own, plus the painted stripe. */
function bandsOf(mesh: THREE.Mesh): number[][] {
  const oedo = new THREE.Color(0xb0186f);
  const color = `vec3(${oedo.r.toFixed(3)},${oedo.g.toFixed(3)},${oedo.b.toFixed(3)})`;
  const own = shaderOf(mesh).fragmentShader.split("diffuseColor.rgb = mix(diffuseColor.rgb, ").filter((s) => s.startsWith(color))
    .map((s) => /smoothstep\(([\d.]+), [\d.]+, astraY\)\*\(1\.-smoothstep\(([\d.]+),/.exec(s)!.slice(1, 3).map(Number));
  return own.length ? own : [PAINTED];
}
/** World heights of the band tops at a station along the bank. */
const bandTops = (hit: Hit, station: number) => bandsOf(hit.mesh).map(([, top]) => hit.at.z - hit.h + (station - hit.along) * hit.gradient + top!);

it("closes the B4 corner from ceiling to floor", () => {
  // Default walk, n:453ea111, 6 m: the concourse edge turns at this plan corner.
  const eye = [-49.2, 164.9], corner = [-55.51, 158.39];
  const depth = Math.hypot(corner[0]! - eye[0]!, corner[1]! - eye[1]!);
  const across = [(corner[1]! - eye[1]!) / depth, -(corner[0]! - eye[0]!) / depth];
  const open: string[] = [];
  for (let z = B4 + 0.05; z < B4_CEILING; z += 0.25) for (let side = -0.1; side <= 0.1; side += 0.01) {
    const hit = cast([...eye, z], [corner[0]! + across[0]! * side, corner[1]! + across[1]! * side, z]);
    if (!hit || Math.abs(hit.distance - depth) > 0.3) open.push(`${side.toFixed(2)} m, z ${z.toFixed(2)}: ${hit ? (hit.distance - depth).toFixed(2) + " m behind" : "nothing"}`);
  }
  expect(open).toEqual([]);
});

/** Default walk, n:c2d39002, 15 m: a level fan over the whole enclosure and the wall beside it. */
function enclosureFan(): Hit[] {
  const eye = [-51, 156.9, -21.9];
  const fan: Hit[] = [];
  for (let y = 147.5; y <= 155; y += 0.005) {
    const hit = cast(eye, [-30, y, eye[2]!]);
    if (hit) fan.push(hit);
  }
  return fan;
}

it("carries the bands across every join of the B4 escalator enclosure", () => {
  const fan = enclosureFan();
  const joins = fan.slice(1).flatMap((b, i) => {
    const a = fan[i]!;
    return a.mesh !== b.mesh && a.at.distanceTo(b.at) < 0.7 ? [{ a, b }] : [];
  });
  expect(joins.length).toBeGreaterThan(1);
  for (const { a, b } of joins) {
    // The shell stands 0.3 m proud of the shaft wall, so one level ray meets them at two stations of a pitched line.
    const station = (a.along + b.along) / 2, tops = [bandTops(a, station), bandTops(b, station)];
    expect(tops[0]!.length, JSON.stringify(tops)).toBe(tops[1]!.length);
    tops[0]!.forEach((top, i) => expect(Math.abs(top - tops[1]![i]!), JSON.stringify(tops)).toBeLessThanOrEqual(0.01));
  }
});

it("keeps the bank's own finish off the concourse wall beside the enclosure", () => {
  // The blank strip is the wall shader's: the bank's lighting volume repainted a slice of the level-B3 wall.
  const repainted = enclosureFan().filter((hit) => {
    if (hit.level !== "level-B3") return false;
    const { uniforms: u, fragmentShader } = shaderOf(hit.mesh);
    const margin = Number(/metres\.y > s2Bounds\.y - ([\d.]+)/.exec(fragmentShader)![1]);
    const o = u.s2Origin!.value, axis = u.s2Axis!.value, box = u.s2Bounds!.value, pitch = u.s2Pitch!.value;
    const dx = hit.at.x - o.x, dy = hit.at.y - o.y;
    const along = dx * axis.x + dy * axis.y, side = dy * axis.x - dx * axis.y, height = hit.at.z - o.z - along * pitch.x;
    return side > box.y - margin && side < box.y + box.w + margin && height > -0.55 && height < pitch.y + 0.55 && along > box.x && along < box.x + box.z;
  });
  expect(repainted.map((hit) => hit.at.toArray().map((v) => +v.toFixed(2)))).toEqual([]);
});

it("keeps one stripe line through the B4–B7 shaft where the platform finish starts", () => {
  // The seam is the wall shader's, not the geometry's: inside the platform's height the deck branch draws the
  // stripe, above it the bank's branch does. Run both real expressions on the right wall just either side.
  const seamZ = (u: Record<string, { value: any }>) => u.platformHeight!.value.x + u.platformHeight!.value.y + 0.16;
  const a = [-31.93, 151.94, B4], b = [-22.07, 117.78, B7]; // e:ac906cd95e89401b9b11858e02f20895
  const length = Math.hypot(b[0]! - a[0]!, b[1]! - a[1]!), axis = [(b[0]! - a[0]!) / length, (b[1]! - a[1]!) / length];
  const at = (z: number, up: number) => {
    const t = (z - up - a[2]!) / (b[2]! - a[2]!);
    const eye = [a[0]! + (b[0]! - a[0]!) * t, a[1]! + (b[1]! - a[1]!) * t, z];
    return cast(eye, [eye[0]! + axis[1]!, eye[1]! - axis[0]!, z])!;
  };
  const probe = at(-39, 2.3);
  const seam = seamZ(shaderOf(probe.mesh).uniforms);
  const step = (lo: number, hi: number, x: number) => { const t = Math.max(0, Math.min(1, (x - lo) / (hi - lo))); return t * t * (3 - 2 * t); };
  const stripeTop = (z: number, deck: boolean) => {
    const drawn: number[] = [];
    for (let up = 0.5; up < 3; up += 0.005) {
      const hit = at(z, up);
      const { uniforms, fragmentShader } = shaderOf(hit.mesh);
      const blocks = fragmentShader.split("vec2 walls = texture2D(s2Lightmap");
      const source = deck ? blocks[0]! : blocks[1]!;
      const lines = [...blocks[0]!.matchAll(/float stripe = ([^;]+);/g)];
      const stripe = lines.at(deck ? -1 : 0)![1]!, coverage = [...source.matchAll(/stripeCoverage = ([^;]+);/g)].at(deck ? -1 : 0)![1]!;
      const magenta = bandsOf(hit.mesh).some(([lo, hi]) => hit.h > lo! && hit.h < hi!);
      const scope = { smoothstep: step, aa: 0.005, lineEdge: 0.005, h: hit.h, deckHeight: z - uniforms.platformHeight!.value.x, light: { b: 0 }, fade: 1,
        finish: magenta ? { r: 0.7, g: 0.1 } : { r: 0.8, g: 0.75 } } as Record<string, unknown>;
      const run = (expression: string) => new Function(...Object.keys(scope), `return ${expression}`)(...Object.values(scope)) as number;
      const box = uniforms.s2Bounds!.value, axis = uniforms.s2Axis!.value, o = uniforms.s2Origin!.value;
      const dx = hit.at.x - o.x, dy = hit.at.y - o.y, along = dx * axis.x + dy * axis.y - box.x, side = dy * axis.x - dx * axis.y - box.y;
      scope.onBank = along > 0 && along < box.z && side > -0.12 && side < box.w + 0.12;
      scope.lineHeight = run(/float lineHeight = ([^;]+);/.exec(fragmentShader)?.[1] ?? "deckHeight");
      scope.stripe = run(stripe);
      if (run(coverage) > 0.5) drawn.push(hit.h);
    }
    return Math.max(...drawn);
  };
  const below = stripeTop(seam - 0.005, true), above = stripeTop(seam + 0.005, false);
  expect(Math.abs(below - above), `stripe top above the steps: ${below} below the seam, ${above} above it`).toBeLessThanOrEqual(0.01);
  expect(above).toBeCloseTo(PAINTED[1]!, 1);
});
