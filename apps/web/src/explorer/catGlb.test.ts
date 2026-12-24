import { readFileSync } from "node:fs";
import { Box3, Texture, Vector3, type BufferAttribute, type SkinnedMesh } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { describe, expect, it } from "vitest";
import { loadGlbAvatar } from "./avatarGlb.ts";
import { avatarGlbUrl, CAT_AVATAR_GLB_URL, CAT_AVATAR_HEIGHT_M } from "./avatarSelection.ts";

/**
 * The shipped cat GLB, parsed straight from its JSON chunk (no Three): the contract the build
 * script must keep and the runtime relies on (#854). The file itself is the source of record.
 */
interface GlbJson {
  meshes?: { primitives: { indices?: number; attributes?: Record<string, number> }[] }[];
  accessors?: { count: number; bufferView: number; byteOffset?: number; componentType: number; type: string; normalized?: boolean }[];
  bufferViews?: { byteOffset?: number; byteLength: number; byteStride?: number }[];
  images?: { bufferView: number }[];
  nodes?: { name?: string; mesh?: number; skin?: number; extras?: { gteki_cat?: { calib?: Record<string, number>; variants?: Record<string, { calib_mps: number; cycle_s: number }> } } }[];
  skins?: { joints: number[] }[];
  animations?: { name?: string }[];
}

function readGlbJson(url: URL): { json: GlbJson; bin: Buffer; bytes: number } {
  const data = readFileSync(url);
  expect(data.readUInt32LE(0)).toBe(0x46546c67); // magic "glTF"
  const jsonLength = data.readUInt32LE(12);
  expect(data.readUInt32LE(16)).toBe(0x4e4f534a); // chunk type "JSON"
  const binHeader = 20 + jsonLength;
  const binLength = data.readUInt32LE(binHeader);
  expect(data.readUInt32LE(binHeader + 4)).toBe(0x004e4942); // chunk type "BIN\0"
  return {
    json: JSON.parse(data.subarray(20, binHeader).toString("utf8")) as GlbJson,
    bin: data.subarray(binHeader + 8, binHeader + 8 + binLength),
    bytes: data.byteLength,
  };
}

function readAccessor(json: GlbJson, bin: Buffer, index: number): number[][] {
  const accessor = json.accessors![index]!;
  const view = json.bufferViews![accessor.bufferView]!;
  const components = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[accessor.type as "SCALAR" | "VEC2" | "VEC3" | "VEC4"];
  const componentBytes = { 5121: 1, 5123: 2, 5126: 4 }[accessor.componentType as 5121 | 5123 | 5126];
  const stride = view.byteStride ?? components * componentBytes;
  const start = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
  const read = (offset: number): number => {
    if (accessor.componentType === 5126) return bin.readFloatLE(offset);
    if (accessor.componentType === 5121) {
      const value = bin.readUInt8(offset);
      return accessor.normalized ? value / 255 : value;
    }
    const value = bin.readUInt16LE(offset);
    return accessor.normalized ? value / 65535 : value;
  };
  return Array.from({ length: accessor.count }, (_, row) =>
    Array.from({ length: components }, (_, column) => read(start + row * stride + column * componentBytes)),
  );
}

const { json, bin, bytes } = readGlbJson(new URL("../../public/avatars/cat.glb", import.meta.url));
const nodes = json.nodes ?? [];
const names = new Set(nodes.map((n) => n.name));
const clips = (json.animations ?? []).map((a) => a.name);

describe("cat.glb (#854)", () => {
  it("stays inside the avatar geometry and embedded fur texture budgets", () => {
    expect(bytes).toBeLessThanOrEqual(1_200_000);
    expect(json.meshes).toHaveLength(1);
    expect(json.meshes![0]!.primitives).toHaveLength(1);
    const indices = json.meshes![0]!.primitives[0]!.indices;
    expect(indices).toBeDefined();
    expect(json.accessors![indices!]!.count / 3).toBeLessThanOrEqual(5_000);
    const images = json.images ?? [];
    expect(images.length).toBeGreaterThanOrEqual(1);
    expect(images.length).toBeLessThanOrEqual(3);
    expect(images.reduce((total, image) => total + json.bufferViews![image.bufferView]!.byteLength, 0))
      .toBeLessThanOrEqual(350_000);
    expect(json.meshes![0]!.primitives[0]!.attributes?.TEXCOORD_0).toBeDefined();
  });

  it("retains exactly the 30 named skin joints", () => {
    expect(names.has("neutral_bone")).toBe(false);
    const skins = json.skins ?? [];
    expect(skins).toHaveLength(1);
    const joints = skins[0]!.joints.map((index) => nodes[index]?.name);
    expect(joints.sort()).toEqual([
      "root", "spine_01", "spine_02", "spine_03", "neck", "head", "ear_L", "ear_R",
      "tail_01", "tail_02", "tail_03", "tail_04", "tail_05", "tail_06",
      ...["L", "R"].flatMap((side) => [
        `foreleg_shoulder_${side}`, `foreleg_upper_${side}`, `foreleg_lower_${side}`, `forepaw_${side}`,
        `hindleg_hip_${side}`, `hindleg_upper_${side}`, `hindleg_lower_${side}`, `hindpaw_${side}`,
      ]),
    ].sort());
  });

  it("weights every eye vertex to head (#1060)", () => {
    const primitive = json.meshes![0]!.primitives[0]!;
    const colors = readAccessor(json, bin, primitive.attributes!.COLOR_0!);
    const joints = readAccessor(json, bin, primitive.attributes!.JOINTS_0!);
    const weights = readAccessor(json, bin, primitive.attributes!.WEIGHTS_0!);
    const skinJoints = json.skins![0]!.joints;
    const srgb = (channel: number): number => (channel <= 0.0031308 ? 12.92 * channel : 1.055 * channel ** (1 / 2.4) - 0.055) * 255;
    const eyeColors = [[0xdf, 0xa5, 0x45], [0x14, 0x12, 0x10]];
    const eyeVertices = colors.flatMap((color, index) => {
      const rgb = color.slice(0, 3).map(srgb);
      return eyeColors.some((target) => rgb.every((channel, i) => Math.abs(channel - target[i]!) <= 2)) ? [index] : [];
    });

    expect(eyeVertices.length).toBeGreaterThan(0);
    for (const vertex of eyeVertices) {
      const strongestSlot = weights[vertex]!.reduce((best, weight, slot, all) => weight > all[best]! ? slot : best, 0);
      const jointIndex = skinJoints[joints[vertex]![strongestSlot]!];
      expect(nodes[jointIndex!]?.name, `eye vertex ${vertex}`).toBe("head");
    }
  });

  it("ships the locomotion clips and a finite positive walk/trot/run calibration", () => {
    for (const name of ["idle", "sit", "walk", "trot", "run"]) expect(clips, name).toContain(name);
    const calib = nodes
      .map((n) => n.extras?.gteki_cat?.calib)
      .filter((c): c is Record<string, number> => Boolean(c));
    expect(calib).toHaveLength(1);
    for (const speed of ["walk", "trot", "run"]) {
      expect(Number.isFinite(calib[0]![speed]), speed).toBe(true);
      expect(calib[0]![speed]!, speed).toBeGreaterThan(0);
    }
    const variants = nodes.find((n) => n.extras?.gteki_cat?.calib)?.extras?.gteki_cat?.variants;
    const variantNames = ["trot_a", "run_a", "trot_b", "run_b"];
    expect(Object.keys(variants ?? {}).sort()).toEqual([...variantNames].sort());
    for (const name of variantNames) {
      expect(clips, name).toContain(name);
      for (const field of ["calib_mps", "cycle_s"] as const) {
        expect(Number.isFinite(variants![name]![field]), `${name}.${field}`).toBe(true);
        expect(variants![name]![field], `${name}.${field}`).toBeGreaterThan(0);
      }
    }
  });
});

describe("cat-ginger.glb (#1830)", () => {
  const url = new URL("../../public/avatars/cat-ginger.glb", import.meta.url);

  it("keeps the fitted rig, corneas, budgets and normalized animation contract", async () => {
    const { json, bytes } = readGlbJson(url);
    expect(bytes).toBeLessThanOrEqual(1_850_000);
    const skinned = json.nodes!.filter((node) => node.skin !== undefined);
    const primitives = skinned.flatMap((node) => json.meshes![node.mesh!]!.primitives);
    expect(primitives).toHaveLength(3);
    expect(primitives.reduce((sum, primitive) => sum + json.accessors![primitive.indices!]!.count / 3, 0))
      .toBeLessThanOrEqual(24_000);
    expect(json.images!.length).toBeLessThanOrEqual(4);
    expect(json.images!.reduce((sum, image) => sum + json.bufferViews![image.bufferView]!.byteLength, 0))
      .toBeLessThanOrEqual(350_000);

    expect(json.skins).toHaveLength(1);
    const jointNames = json.skins![0]!.joints.map((index) => json.nodes![index]!.name);
    expect(jointNames.sort()).toEqual([
      "hips", "spine_01", "spine_02", "spine_03", "chest", "neck_01", "neck_02", "head",
      ...Array.from({ length: 9 }, (_, i) => `tail_0${i + 1}`),
      ...["L", "R"].flatMap((side) =>
        ["scapula", "upperarm", "forearm", "hand", "thigh", "shin", "foot", "hind_paw"].map((name) => `${name}.${side}`)),
    ].sort());

    // Use the runtime decoder for geometry and clips. The browser exercises WebP decoding.
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
      .register(() => ({ name: "EXT_texture_webp", loadTexture: async () => new Texture() }));
    const data = Uint8Array.from(readFileSync(url));
    const asset = await loader.parseAsync(data.buffer, "");

    const corneas = skinned.filter((node) => node.name?.startsWith("Amber cornea "));
    expect(corneas).toHaveLength(2);
    for (const cornea of corneas) {
      const attributes = json.meshes![cornea.mesh!]!.primitives[0]!.attributes!;
      const joints: BufferAttribute = await asset.parser.getDependency("accessor", attributes.JOINTS_0!);
      const weights: BufferAttribute = await asset.parser.getDependency("accessor", attributes.WEIGHTS_0!);
      const head = json.skins![cornea.skin!]!.joints.findIndex((index) => json.nodes![index]!.name === "head");
      expect(Array.from({ length: weights.count }, (_, vertex) => [0, 1, 2, 3].reduce((sum, slot) =>
        joints.getComponent(vertex, slot) === head ? sum + weights.getComponent(vertex, slot) : sum, 0))
        .every((weight) => weight >= 0.999)).toBe(true);
    }

    asset.scene.updateMatrixWorld(true);
    const head = asset.scene.getObjectByName("head")!.getWorldPosition(new Vector3());
    const hips = asset.scene.getObjectByName("hips")!.getWorldPosition(new Vector3());
    expect(head.z).toBeLessThan(hips.z);
    expect(Math.abs(new Box3().setFromObject(asset.scene).min.y)).toBeLessThanOrEqual(0.002);
    const rig = await loadGlbAvatar(url.href, { cat: true, quality: "high", heightM: CAT_AVATAR_HEIGHT_M, loader: {
      loadAsync: async () => asset,
    } });
    try {
      const bounds = new Box3();
      rig.root.updateMatrixWorld(true);
      rig.root.traverse((object) => {
        if ((object as SkinnedMesh).isSkinnedMesh) bounds.expandByObject(object);
      });
      expect(bounds.max.y - bounds.min.y).toBeCloseTo(0.345, 5);
    } finally {
      rig.dispose();
    }
    for (const name of ["idle", "sit", "walk", "trot", "run"]) expect(asset.animations.map((clip) => clip.name)).toContain(name);
    const calib = json.nodes!.find((node) => node.extras?.gteki_cat)?.extras?.gteki_cat?.calib;
    // Median pace of backward-moving, grounded sole samples at 0.345 m.
    for (const [name, measured] of Object.entries({ walk: 0.20149, trot: 0.33760, run: 0.93728 })) {
      expect(Number.isFinite(calib?.[name]), name).toBe(true);
      expect(calib![name]!, name).toBeGreaterThan(0);
      expect(Math.abs(calib![name]! / measured - 1), name).toBeLessThanOrEqual(0.02);
    }
  });

  it("defaults to silver-grey in both stations and keeps ginger opt-in separate from gait comparisons", () => {
    const resolve = (query: string) => avatarGlbUrl(new URLSearchParams(query), "https://gteki.example/") ?? CAT_AVATAR_GLB_URL;
    for (const query of ["", "station=shinjuku", "station=ikebukuro", "next=0", "next=1"]) {
      expect(resolve(query), query).toBe("/avatars/cat.glb");
      expect(resolve(query + "&catCoat=ginger"), query).toBe("/avatars/cat-ginger.glb");
    }
    for (const query of ["skin=legacy", "station=other", "catCoat=ginger&catGait=b", "catGait=legacy", "next=1&catGait=a", "next=1&catGait=b", "next=1&catGait=legacy"]) {
      expect(resolve(query), query).toBe("/avatars/cat.glb");
    }
  });
});
