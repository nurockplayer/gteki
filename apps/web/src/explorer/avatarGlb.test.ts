import { afterEach, describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import fs from "node:fs";
import { gzipSync } from "node:zlib";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { catClips, loadGlbAvatar } from "./avatarGlb.ts";
import { catAvatarFixture, catGaitAvatarFixture, fadeUniform, skinnedAvatarFixture } from "./avatarGlb.fixture.ts";
import { fetchGlb } from "./fetchGlb.ts";
import { ASSET_SCHEME, fencedUrlResolver } from "./assetFence.ts";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("preserves the seven Fripouille gait checks in the shipped skin", async () => {
  const cat = fs.readFileSync(new URL("../../public/avatars/cat.glb", import.meta.url));
  // Only the skeleton and vertex positions are evaluated in this Node test.
  const loader = new GLTFLoader().register(() => ({
    name: "testGeometryOnly",
    loadTexture: async () => new THREE.Texture(),
  }));
  const { scene, animations } = await loader.parseAsync(Uint8Array.from(cat).buffer, "");
  scene.updateMatrixWorld(true);
  const mesh = scene.getObjectByProperty("isSkinnedMesh", true) as THREE.SkinnedMesh;
  const { bones } = mesh.skeleton;
  const { position, skinIndex, skinWeight } = mesh.geometry.attributes;
  const sides = ["L", "R"] as const;
  const point = (name: string) => bones.find((bone) => bone.name === name)!.getWorldPosition(new THREE.Vector3());
  const region = (name: string) => {
    const joint = bones.findIndex((bone) => bone.name === name);
    return Array.from({ length: position!.count }, (_, index) => index).filter((index) =>
      [0, 1, 2, 3].some((slot) => skinIndex!.getComponent(index, slot) === joint
        && skinWeight!.getComponent(index, slot) > 0.5));
  };
  const paws = sides.map((side) => region(`hindpaw_${side}`));
  const thighs = sides.map((side) => region(`hindleg_hip_${side}`));
  const tipBase = point("tail_06");
  const backward = tipBase.clone().sub(point("tail_05"));
  const tipIndex = region("tail_06").reduce((best, candidate) => {
    const distance = (index: number) => new THREE.Vector3().fromBufferAttribute(position!, index)
      .applyMatrix4(mesh.matrixWorld).sub(tipBase).dot(backward);
    return distance(candidate) > distance(best) ? candidate : best;
  });
  const vertex = (index: number) => mesh.getVertexPosition(index, new THREE.Vector3()).applyMatrix4(mesh.matrixWorld);
  const up = new THREE.Vector3(0, 1, 0);
  const reference = JSON.parse(fs.readFileSync(new URL(
    "../../../../tools/blender/character/cat_gait_reference.json", import.meta.url,
  ), "utf8")) as Record<string, {
    contacts: number[];
    frames: { gap: number; backbone: number; tail: [number, number, number]; reach_share: number[]; toe_height: number[] }[];
  }>;
  const range = (values: number[]) => Math.max(...values) - Math.min(...values);
  const mixer = new THREE.AnimationMixer(scene);
  for (const clip of ["walk", "trot", "run"]) {
    const animation = animations.find(({ name }) => name === clip)!;
    const source = reference[clip]!;
    expect(Math.round(animation.duration * 60)).toBe(source.frames.length);
    mixer.stopAllAction().clipAction(animation).play();
    const poses = source.frames.map((_, frame) => {
      mixer.setTime(frame / 60);
      scene.updateMatrixWorld(true);
      const hips = sides.map((side) => point(`hindleg_hip_${side}`));
      const shoulders = sides.map((side) => point(`foreleg_shoulder_${side}`));
      const centre = hips[0]!.clone().lerp(hips[1]!, 0.5);
      const backbone = shoulders[0]!.clone().lerp(shoulders[1]!, 0.5).sub(centre);
      const forward = backbone.clone().setY(0).normalize();
      const lateral = up.clone().cross(forward);
      const width = hips[0]!.clone().sub(hips[1]!).dot(lateral);
      if (width < 0) lateral.negate();
      const margins = sides.map((side, i) => point(`hindpaw_${side}`).sub(centre).dot(lateral) * (i === 0 ? 1 : -1));
      const reach = sides.map((side, i) => point(`forepaw_${side}`).sub(shoulders[i]!).dot(forward));
      const reachShare = sides.map((side, i) => {
        const upper = point(`foreleg_upper_${side}`);
        const lower = point(`foreleg_lower_${side}`);
        const length = shoulders[i]!.distanceTo(upper) + upper.distanceTo(lower) + lower.distanceTo(point(`forepaw_${side}`));
        return reach[i]! / length;
      });
      const tip = vertex(tipIndex);
      const tail = tip.clone().sub(point("tail_01"));
      const toe = paws.map((indices) => Math.min(...indices.map((index) => vertex(index).y)) / centre.y);
      const outline = thighs.map((indices, i) => Math.max(...indices.map((index) =>
        vertex(index).sub(centre).dot(lateral) * (i === 0 ? 1 : -1))));
      const thighAngle = sides.map((side, i) => {
        const thigh = point(`hindleg_upper_${side}`).sub(hips[i]!);
        return Math.atan2(thigh.dot(forward), -thigh.y);
      });
      return {
        gap: (margins[0]! + margins[1]!) / Math.abs(width), margin: Math.min(...margins), width: Math.abs(width),
        reach, reachShare, backbone: backbone.length(), toe, outline, thighAngle,
        tail: new THREE.Vector3(tail.dot(lateral), tail.dot(forward), tail.y),
        tailClearance: tip.y - (clip === "walk" ? 0 : Math.max(...sides.map((side) => point(`hindleg_lower_${side}`).y))),
      };
    });
    expect.soft(Math.max(...source.contacts.map((i) => Math.abs(poses[i]!.gap / source.frames[i]!.gap - 1))),
      `${clip} hind gap`).toBeLessThanOrEqual(0.20);
    expect.soft(Math.min(...poses.map((pose) => pose.margin)), `${clip} hind clearance`).toBeGreaterThan(0);
    if (clip === "run") {
      const [left, right] = sides.map((_, side) => Math.max(...poses.map((pose) => pose.reach[side]!)));
      expect.soft(Math.abs(left! - right!) / Math.max(left!, right!), "run fore reach symmetry").toBeLessThanOrEqual(0.10);
      expect.soft(range(poses.map((pose) => pose.backbone)), "run spine flex")
        .toBeGreaterThanOrEqual(0.80 * range(source.frames.map((frame) => frame.backbone)));
    }
    expect.soft(Math.max(...poses.map((pose, i) => pose.tail.angleTo(new THREE.Vector3(...source.frames[i]!.tail)))),
      `${clip} tail direction`).toBeLessThan(Math.PI / 2);
    expect.soft(Math.min(...poses.map((pose) => pose.tailClearance)), `${clip} tail clearance`).toBeGreaterThan(0);
    expect.soft(Math.max(...poses.flatMap((pose, i) => pose.toe.map((height, side) =>
      Math.abs(height - source.frames[i]!.toe_height[side]!)))), `${clip} toe height`).toBeLessThanOrEqual(0.05);
    expect.soft(Math.max(...poses.flatMap((pose, i) => pose.toe.filter((_, side) =>
      source.frames[i]!.toe_height[side]! <= 0.03))), `${clip} planted toe`).toBeLessThanOrEqual(0.03);
    expect.soft(Math.max(...poses.flatMap((pose) => sides.map((_, side) => {
      const angle = pose.thighAngle[side]!;
      const other = poses.reduce((best, next) =>
        Math.abs(next.thighAngle[1 - side]! - angle) < Math.abs(best.thighAngle[1 - side]! - angle) ? next : best);
      return Math.abs(pose.outline[side]! - other.outline[1 - side]!) / pose.width;
    }))), `${clip} mirrored hip`).toBeLessThanOrEqual(0.05);
    for (const [side, name] of sides.entries()) {
      expect.soft(Math.max(...poses.map((pose) => pose.reachShare[side]!)), `${clip} ${name} normalized fore reach`)
        .toBeGreaterThanOrEqual(0.80 * Math.max(...source.frames.map((pose) => pose.reach_share[side]!)));
    }
  }
}, 30_000);

describe("loadGlbAvatar", () => {
  it.each([false, true])("decodes the original cat bytes with the existing loader and resource fence (HTTP gzip: %s)", async (httpGzip) => {
    const cat = fs.readFileSync(new URL("../../public/avatars/cat.glb", import.meta.url));
    const url = "/assets/cat.glb.gz";
    const refused: string[] = [];
    const manager = new THREE.LoadingManager();
    manager.setURLModifier(fencedUrlResolver(new Map([["assets/cat.glb", url]]), refused));
    const loader = new GLTFLoader(manager).setResourcePath(`${ASSET_SCHEME}assets/`);
    const asset = catAvatarFixture();
    const parse = vi.spyOn(loader, "parseAsync").mockResolvedValue(asset as any);
    const fetch = vi.fn().mockResolvedValue(httpGzip
      ? new Response(cat, { headers: { "Content-Encoding": "gzip" } })
      : new Response(gzipSync(cat)));
    vi.stubGlobal("fetch", fetch);
    const load = vi.fn(); manager.onLoad = load;
    expect(await fetchGlb(loader, url)).toBe(asset);
    expect(fetch).toHaveBeenCalledWith(url);
    expect(Buffer.from(parse.mock.calls[0]![0] as ArrayBuffer)).toEqual(cat);
    expect(parse.mock.calls[0]![1]).toBe(`${ASSET_SCHEME}assets/`);
    expect(refused).toEqual([]);
    expect(load).toHaveBeenCalledOnce();
  }, 30_000);

  it("keeps plain GLBs on loadAsync", async () => {
    const loader = new GLTFLoader();
    const load = vi.spyOn(loader, "loadAsync").mockResolvedValue({} as any);
    await fetchGlb(loader, "/avatars/cat.glb");
    expect(load).toHaveBeenCalledWith("/avatars/cat.glb");
  });

  it("loads a generated skin, normalizes its feet/height, and advances idle/walk/run with one mixer", async () => {
    const asset = skinnedAvatarFixture();
    const update = vi.spyOn(THREE.AnimationMixer.prototype, "update");
    const loader = { loadAsync: vi.fn().mockResolvedValue(asset) };
    const rig = await loadGlbAvatar("/avatar.glb", { quality: "low", loader });
    expect(loader.loadAsync).toHaveBeenCalledWith("/avatar.glb");
    const bounds = new THREE.Box3().setFromObject(rig.root);
    expect(bounds.min.y).toBeCloseTo(0);
    expect(bounds.max.y).toBeCloseTo(1.7);
    expect(bounds.getCenter(new THREE.Vector3()).x).toBeCloseTo(0);
    expect(bounds.getCenter(new THREE.Vector3()).z).toBeCloseTo(0);
    expect(asset.scene.rotation.y).toBe(0); // authored -Z, no implicit +Z axis fix
    expect(asset.mesh.castShadow).toBe(true);
    expect(asset.accessory.castShadow).toBe(true);
    expect(asset.mesh.frustumCulled).toBe(false);
    rig.update(0.25, 0);
    expect(asset.spine.rotation.z).toBeCloseTo(0.05);
    rig.update(0.25, 1.4);
    expect(asset.spine.rotation.z).toBeCloseTo(0.3);
    rig.update(0.25, 3.4);
    expect(asset.spine.rotation.z).toBeCloseTo(0.5);
    expect(new Set(update.mock.contexts).size).toBe(1);
    rig.dispose();
  });

  it("requires a skin and releases rejected asset resources", async () => {
    const scene = new THREE.Group();
    const geometry = new THREE.BoxGeometry();
    const material = new THREE.MeshStandardMaterial({ map: new THREE.Texture() });
    scene.add(new THREE.Mesh(geometry, material));
    const disposals = [geometry, material, material.map!].map((resource) => vi.spyOn(resource, "dispose"));
    await expect(loadGlbAvatar("/bad.glb", { quality: "high", loader: { loadAsync: async () => ({ scene, animations: [] }) } })).rejects.toThrow("SkinnedMesh");
    for (const dispose of disposals) expect(dispose).toHaveBeenCalledTimes(1);
  });

  it("rejects invalid bounds and propagates loader failures", async () => {
    const asset = skinnedAvatarFixture();
    asset.geometry.scale(1, 0, 1);
    await expect(loadGlbAvatar("/flat.glb", { quality: "high", loader: { loadAsync: async () => asset } })).rejects.toThrow("bounds");
    await expect(loadGlbAvatar("/missing.glb", { quality: "high", loader: { loadAsync: async () => { throw new Error("404"); } } })).rejects.toThrow("404");
  });

  it("shares one sanitized fade uniform across cloned material arrays and rigid accessories", async () => {
    const asset = skinnedAvatarFixture();
    const sourceHooks = asset.materials.map((material) => material.onBeforeCompile);
    const rig = await loadGlbAvatar("/avatar.glb", { quality: "high", loader: { loadAsync: async () => asset } });
    const materials = asset.mesh.material as THREE.Material[];
    expect(materials[0]).not.toBe(asset.materials[0]);
    expect(materials[1]).not.toBe(asset.materials[1]);
    expect(materials[2]).toBe(materials[0]);
    expect(asset.accessory.material).toBe(materials[0]);
    const uniforms = materials.map(fadeUniform);
    expect(new Set(uniforms).size).toBe(1);
    const versions = materials.map((material) => material.version);
    for (const [input, expected] of [[0.35, 0.35], [-1, 0], [2, 1], [NaN, 1]]) {
      rig.setFade(input!);
      for (const uniform of uniforms) expect(uniform.value).toBe(expected);
    }
    expect(materials.map((material) => material.version)).toEqual(versions);
    expect(asset.materials.map((material) => material.onBeforeCompile)).toEqual(sourceHooks);
    for (const source of asset.materials) expect(fadeUniform(source)).toBeUndefined();
    rig.dispose();
  });

  it("sets the environment on every clone without adopting the borrowed environment texture", async () => {
    const asset = skinnedAvatarFixture();
    const rig = await loadGlbAvatar("/avatar.glb", { quality: "high", loader: { loadAsync: async () => asset } });
    const env = new THREE.Texture();
    const disposeEnv = vi.spyOn(env, "dispose");
    const materials = asset.mesh.material as THREE.MeshStandardMaterial[];
    rig.setEnvMap(env);
    for (const material of materials) {
      expect(material.envMap).toBe(env);
      expect(material.envMapIntensity).toBe(0.6);
    }
    rig.setEnvMap(env, 0.4);
    for (const material of materials) expect(material.envMapIntensity).toBe(0.4);
    for (const material of asset.materials) expect(material.envMap).toBeNull();
    rig.setEnvMap(null);
    for (const material of materials) expect(material.envMap).toBeNull();
    rig.dispose();
    expect(disposeEnv).not.toHaveBeenCalled();
  });

  it("disposes each unique geometry/material/texture once, including unused scenes and a late bone texture", async () => {
    const asset = skinnedAvatarFixture();
    const unused = new THREE.Group();
    const unusedMaterial = new THREE.MeshBasicMaterial({ map: asset.textures[0]! });
    unused.add(new THREE.Mesh(asset.geometry, unusedMaterial));
    const rig = await loadGlbAvatar("/avatar.glb", { quality: "high", loader: { loadAsync: async () => ({ ...asset, scenes: [asset.scene, unused] }) } });
    asset.skeleton.computeBoneTexture(); // renderer's lazy allocation, simulated without WebGL
    const resources = new Set([asset.geometry, ...asset.materials, unusedMaterial, ...asset.mesh.material as THREE.Material[], ...asset.textures, asset.skeleton.boneTexture!]);
    const counts = new Map([...resources].map((resource) => {
      const count = { value: 0 };
      resource.addEventListener("dispose", () => count.value++);
      return [resource, count] as const;
    }));
    const stop = vi.spyOn(THREE.AnimationMixer.prototype, "stopAllAction");
    const uncache = vi.spyOn(THREE.AnimationMixer.prototype, "uncacheRoot");
    rig.dispose();
    rig.dispose();
    rig.update(0.1, 1);
    for (const count of counts.values()) expect(count.value).toBe(1);
    expect(stop).toHaveBeenCalledTimes(1);
    expect(uncache).toHaveBeenCalledExactlyOnceWith(asset.scene);
    expect(asset.skeleton.boneTexture).toBeNull();
  });

  it("closes each owned ImageBitmap once, because Texture.dispose() does not", async () => {
    class MockImageBitmap {
      closed = 0;
      close(): void { this.closed++; }
    }
    vi.stubGlobal("ImageBitmap", MockImageBitmap);
    const asset = skinnedAvatarFixture();
    const bitmap = new MockImageBitmap();
    // Two textures decoded from one image: the bitmap is owned once.
    asset.textures[0]!.image = bitmap as unknown as HTMLImageElement;
    asset.textures[1]!.image = bitmap as unknown as HTMLImageElement;
    const rig = await loadGlbAvatar("/avatar.glb", { quality: "high", loader: { loadAsync: async () => asset } });
    rig.dispose();
    expect(bitmap.closed).toBe(1);
  });

  it("disposes and fades Line and Points primitives, not only meshes", async () => {
    const asset = skinnedAvatarFixture();
    const lineGeometry = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(20, 0, 5), new THREE.Vector3(20, 170, 5)]);
    const lineMaterial = new THREE.LineBasicMaterial();
    const line = new THREE.Line(lineGeometry, lineMaterial);
    const pointsGeometry = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(20, 85, 5)]);
    const pointsMaterial = new THREE.PointsMaterial();
    const points = new THREE.Points(pointsGeometry, pointsMaterial);
    asset.scene.add(line, points);
    const rig = await loadGlbAvatar("/avatar.glb", { quality: "high", loader: { loadAsync: async () => asset } });
    // Faded like the mesh: the clones share its uniform, and the source materials stay unpatched.
    expect(line.material).not.toBe(lineMaterial);
    expect(points.material).not.toBe(pointsMaterial);
    const uniform = fadeUniform(line.material as THREE.Material);
    expect(fadeUniform(points.material as THREE.Material)).toBe(uniform);
    expect(fadeUniform(lineMaterial)).toBeUndefined();
    const disposals = [lineGeometry, lineMaterial, pointsGeometry, pointsMaterial, line.material as THREE.Material, points.material as THREE.Material]
      .map((resource) => vi.spyOn(resource, "dispose"));
    rig.dispose();
    for (const dispose of disposals) expect(dispose).toHaveBeenCalledTimes(1);
  });

  it("keeps unlit materials unlit when the station probe is set", async () => {
    const asset = skinnedAvatarFixture();
    const unlit = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    unlit.position.set(20, 85, 5);
    asset.scene.add(unlit);
    const rig = await loadGlbAvatar("/avatar.glb", { quality: "high", loader: { loadAsync: async () => asset } });
    const env = new THREE.Texture();
    rig.setEnvMap(env);
    expect((unlit.material as THREE.MeshBasicMaterial).envMap).toBeNull();
    expect((asset.mesh.material as THREE.MeshStandardMaterial[])[0]!.envMap).toBe(env);
    rig.dispose();
  });

  it("clones gteki_toon materials as MeshToonMaterial with the shared ramp and keeps the fade; others stay standard", async () => {
    const asset = skinnedAvatarFixture();
    asset.materials[1]!.userData = { gteki_toon: 1 };
    const rig = await loadGlbAvatar("/avatar.glb", { quality: "high", loader: { loadAsync: async () => asset } });
    const materials = asset.mesh.material as THREE.Material[];
    expect(materials[1]).toBeInstanceOf(THREE.MeshToonMaterial);
    const toon = materials[1] as THREE.MeshToonMaterial;
    expect(toon.gradientMap).toBeInstanceOf(THREE.DataTexture);
    expect(toon.gradientMap!.minFilter).toBe(THREE.NearestFilter);
    expect(toon.gradientMap!.generateMipmaps).toBe(false);
    expect(materials[0]).toBeInstanceOf(THREE.MeshStandardMaterial);
    expect(materials[0]).not.toBeInstanceOf(THREE.MeshToonMaterial);
    const uniform = fadeUniform(toon);
    rig.setFade(0.35);
    expect(uniform.value).toBe(0.35);
    rig.dispose();
  });

  it("accepts a rig with no clips", async () => {
    const asset = skinnedAvatarFixture();
    asset.animations = [];
    const rig = await loadGlbAvatar("/avatar.glb", { quality: "low", loader: { loadAsync: async () => asset } });
    expect(() => rig.update(0.1, 3)).not.toThrow();
    rig.dispose();
  });
});

describe("cat avatar", () => {
  it.each([
    { gait: { trot: "a" as const }, speed: 1.2, expected: "trot_a", rate: 1.2 / 1.5 },
    { gait: { run: "a" as const }, speed: 2.5, expected: "run_a", rate: 2.5 / 3 },
    { gait: { trot: "b" as const }, speed: 1.2, expected: "trot_b", rate: 1.2 / 2 },
    { gait: { run: "b" as const }, speed: 2.5, expected: "run_b", rate: 2.5 / 4 },
    { gait: undefined, speed: 1.2, expected: "trot", rate: 1.2 },
    { gait: undefined, speed: 2.5, expected: "run", rate: 2.5 / 2.285714285714286 },
  ])("selects $expected with the matching stride rate", async ({ gait, speed, expected, rate }) => {
    const asset = catGaitAvatarFixture();
    const actions = new Map<string, THREE.AnimationAction>();
    const original = THREE.AnimationMixer.prototype.clipAction;
    vi.spyOn(THREE.AnimationMixer.prototype, "clipAction").mockImplementation(function (this: THREE.AnimationMixer, clip: string | THREE.AnimationClip, root?: THREE.AnimationObjectGroup | THREE.Object3D, blendMode?: THREE.AnimationBlendMode) {
      const action = original.call(this, clip, root, blendMode);
      if (action) actions.set(typeof clip === "string" ? clip : clip.name, action);
      return action;
    });
    const rig = await loadGlbAvatar("/cat.glb", {
      quality: "low", loader: { loadAsync: async () => asset }, cat: true,
      ...(gait ? { catGait: gait } : {}),
    });
    rig.update(0.25, speed);
    expect(actions.get(expected)?.isRunning()).toBe(true);
    expect(actions.get(expected)?.timeScale).toBeCloseTo(rate);
    rig.dispose();
  });

  it("falls back to legacy trot and run when variant metadata is missing", async () => {
    for (const [speed, expected] of [[1.2, "trot"], [2.5, "run"]] as const) {
      const asset = catGaitAvatarFixture({ variants: false });
      const actions = new Map<string, THREE.AnimationAction>();
      const original = THREE.AnimationMixer.prototype.clipAction;
      const spy = vi.spyOn(THREE.AnimationMixer.prototype, "clipAction").mockImplementation(function (this: THREE.AnimationMixer, clip: string | THREE.AnimationClip, root?: THREE.AnimationObjectGroup | THREE.Object3D, blendMode?: THREE.AnimationBlendMode) {
        const action = original.call(this, clip, root, blendMode);
        if (action) actions.set(typeof clip === "string" ? clip : clip.name, action);
        return action;
      });
      const rig = await loadGlbAvatar("/cat.glb", {
        quality: "low", loader: { loadAsync: async () => asset }, cat: true, catGait: { run: "a" },
      });
      rig.update(0.25, speed);
      expect(actions.get(expected)?.isRunning()).toBe(true);
      rig.dispose();
      spy.mockRestore();
    }
  });

  it("lifts the head without accumulating and ignores downward pitch", async () => {
    const asset = catAvatarFixture();
    const neck = new THREE.Bone();
    neck.name = "neck";
    neck.rotation.z = 0.4;
    const head = new THREE.Bone();
    head.name = "head";
    head.rotation.y = 0.3;
    const point = new THREE.Object3D();
    point.position.z = -10;
    asset.scene.add(neck);
    neck.add(head);
    head.add(point);
    const rig = await loadGlbAvatar("/cat.glb", { quality: "low", loader: { loadAsync: async () => asset }, cat: true });
    rig.root.rotation.y = 0.7;
    const height = () => point.getWorldPosition(new THREE.Vector3()).y;
    rig.update(0.1, 0);
    const level = height();
    rig.setLookPitch!(0.5);
    for (let i = 0; i < 300; i++) rig.update(0.016, 0);
    expect(height()).toBeGreaterThan(level);
    const pose = head.quaternion.clone();
    for (let i = 0; i < 300; i++) rig.update(0.016, 0);
    expect(head.quaternion.angleTo(pose)).toBeLessThan(0.00001);
    rig.setLookPitch!(-0.4);
    for (let i = 0; i < 300; i++) rig.update(0.016, 0);
    expect(height()).toBeCloseTo(level);
    rig.dispose();
  });

  it("accepts missing bones and leaves human rigs without a look control", async () => {
    const cat = catAvatarFixture();
    const rig = await loadGlbAvatar("/cat.glb", { quality: "low", loader: { loadAsync: async () => cat }, cat: true });
    rig.setLookPitch!(0.5);
    rig.setTurnLead!(0.7);
    expect(rig.meow!()).toBe(true);
    expect(() => rig.update(0.1, 0)).not.toThrow();
    rig.dispose();
    const human = catAvatarFixture();
    const humanRig = await loadGlbAvatar("/human.glb", { quality: "low", loader: { loadAsync: async () => human } });
    expect(humanRig.setLookPitch).toBeUndefined();
    expect(humanRig.meow).toBeUndefined();
    expect(humanRig.setTurnLead).toBeUndefined();
    humanRig.dispose();
  });

  it("turns the head toward a positive lead without accumulating, alongside the meow and the look lift", async () => {
    const asset = catAvatarFixture();
    // A point ahead of the fixture's own head bone, the way the cat faces (-Z).
    const point = new THREE.Object3D();
    point.position.z = -40;
    asset.scene.getObjectByName("head")!.add(point);
    const rig = await loadGlbAvatar("/cat.glb", { quality: "low", loader: { loadAsync: async () => asset }, cat: true });
    const at = () => point.getWorldPosition(new THREE.Vector3());
    // Trot steadily: a moving cat never reaches the 4 s sit switch, so the clip stays put.
    for (let i = 0; i < 20; i++) rig.update(0.016, 1.2);
    const level = at();
    rig.setTurnLead!(0.7);
    for (let i = 0; i < 60; i++) rig.update(0.016, 1.2);
    // Positive rotation about up swings a point ahead of the head toward -X.
    expect(at().x).toBeLessThan(level.x - 0.01);
    rig.setTurnLead!(0);
    for (let i = 0; i < 300; i++) rig.update(0.016, 1.2);
    expect(at().distanceTo(level)).toBeLessThan(1e-9);
    // The lead adds to the meow and the camera-pitch lift instead of replacing them.
    rig.setTurnLead!(0.7);
    rig.setLookPitch!(0.5);
    expect(rig.meow!()).toBe(true);
    for (let i = 0; i < 20; i++) rig.update(0.016, 1.2);
    const mixed = at();
    expect(mixed.x).toBeLessThan(level.x - 0.01);
    expect(mixed.y).toBeGreaterThan(level.y + 0.001);
    rig.setTurnLead!(0);
    rig.setLookPitch!(0);
    for (let i = 0; i < 300; i++) rig.update(0.016, 1.2);
    expect(at().distanceTo(level)).toBeLessThan(1e-9);
    rig.dispose();
  });

  it("moves the ears and tail for one meow and restores them afterwards", async () => {
    const asset = catAvatarFixture();
    const ear = new THREE.Bone();
    ear.name = "ear_L";
    const tail = new THREE.Bone();
    tail.name = "tail_04";
    const earTip = new THREE.Object3D();
    earTip.position.set(0, 40, 0);
    const tailTip = new THREE.Object3D();
    tailTip.position.set(0, 0, 40);
    ear.add(earTip);
    tail.add(tailTip);
    asset.scene.add(ear, tail);
    const rig = await loadGlbAvatar("/cat.glb", { quality: "low", loader: { loadAsync: async () => asset }, cat: true });
    rig.root.rotation.y = 0.7;
    rig.update(0.1, 0);
    const earLevel = earTip.getWorldPosition(new THREE.Vector3());
    const tailLevel = tailTip.getWorldPosition(new THREE.Vector3());
    expect(rig.meow!()).toBe(true);
    rig.update(0.2, 0);
    expect(earTip.getWorldPosition(new THREE.Vector3()).distanceTo(earLevel)).toBeGreaterThan(0.001);
    expect(tailTip.getWorldPosition(new THREE.Vector3()).distanceTo(tailLevel)).toBeGreaterThan(0.001);
    for (let i = 0; i < 80; i++) rig.update(0.016, 0);
    expect(earTip.getWorldPosition(new THREE.Vector3()).distanceTo(earLevel)).toBeLessThan(1e-9);
    expect(tailTip.getWorldPosition(new THREE.Vector3()).distanceTo(tailLevel)).toBeLessThan(1e-9);
    // The camera-pitch lift still works once the meow has ended.
    rig.setLookPitch!(0.5);
    for (let i = 0; i < 300; i++) rig.update(0.016, 0);
    const head = asset.scene.getObjectByName("head")!;
    expect(head.quaternion.angleTo(new THREE.Quaternion())).toBeGreaterThan(0.05);
    rig.dispose();
  });

  it("ignores a second meow while one plays and accepts it afterwards", async () => {
    const rig = await loadGlbAvatar("/cat.glb", { quality: "low", loader: { loadAsync: async () => catAvatarFixture() }, cat: true });
    expect(rig.meow!()).toBe(true);
    rig.update(0.1, 0);
    expect(rig.meow!()).toBe(false);
    for (let i = 0; i < 80; i++) rig.update(0.016, 0);
    expect(rig.meow!()).toBe(true);
    rig.dispose();
  });

  it("scales to the cat body height, flags its materials and draws above the route band", async () => {
    const asset = catAvatarFixture();
    const rig = await loadGlbAvatar("/cat.glb", { quality: "low", loader: { loadAsync: async () => asset }, heightM: 0.345, cat: true });
    const bounds = new THREE.Box3().setFromObject(rig.root);
    expect(bounds.min.y).toBeCloseTo(0);
    expect(bounds.max.y).toBeCloseTo(0.345);
    for (const material of asset.mesh.material as THREE.Material[]) {
      expect(material.transparent).toBe(true);
      expect(material.depthWrite).toBe(true);
    }
    expect(asset.mesh.renderOrder).toBe(30);
    expect(asset.accessory.renderOrder).toBe(30);
    rig.dispose();
  });

  it("follows the cat gait thresholds and the 4 s sit timer", async () => {
    const asset = catAvatarFixture();
    const rig = await loadGlbAvatar("/cat.glb", { quality: "low", loader: { loadAsync: async () => asset }, cat: true });
    const pose = () => asset.spine.rotation.z;
    rig.update(0.4, 0.02);
    expect(pose()).toBeCloseTo(0.1); // idle
    rig.update(0.4, 0.5);
    expect(pose()).toBeCloseTo(0.2); // walk
    rig.update(0.4, 1.2);
    expect(pose()).toBeCloseTo(0.3); // trot
    rig.update(0.4, 2.5);
    expect(pose()).toBeCloseTo(0.4); // run
    for (let step = 0; step < 10; step++) rig.update(0.5, 0);
    expect(pose()).toBeCloseTo(0.5); // idle long enough to sit
    rig.update(0.5, 0.5);
    expect(pose()).toBeCloseTo(0.2); // moving again
    rig.dispose();
  });

  it("plays each locomotion clip at speed / calib and leaves idle alone", () => {
    const asset = catAvatarFixture();
    const mixer = new THREE.AnimationMixer(asset.scene);
    const calib = { walk: 0.40625, trot: 1, run: 2.285714285714286 };
    const action = (name: string) => mixer.clipAction(asset.animations.find((clip) => clip.name === name)!);
    const animate = catClips(mixer, asset.animations, calib);
    animate(0.5, 0.1);
    mixer.update(0.1);
    expect(action("walk").isRunning()).toBe(true);
    expect(action("walk").getEffectiveTimeScale()).toBeCloseTo(0.5 / calib.walk);
    animate(1.5, 0.1);
    mixer.update(0.1);
    expect(action("trot").isRunning()).toBe(true);
    expect(action("trot").getEffectiveTimeScale()).toBeCloseTo(1.5);
    animate(2.5, 0.1);
    mixer.update(0.1);
    expect(action("run").getEffectiveTimeScale()).toBeCloseTo(2.5 / calib.run);
    animate(0, 0.5);
    mixer.update(0.5);
    expect(action("idle").isRunning()).toBe(true);
    expect(action("idle").getEffectiveTimeScale()).toBeCloseTo(1);
    mixer.stopAllAction();
  });
});

it("holds the cat sit clip immediately when requested", () => {
  const root = new THREE.Group();
  const mixer = new THREE.AnimationMixer(root);
  const idle = new THREE.AnimationClip("idle", 1, []);
  const sit = new THREE.AnimationClip("sit", 1, []);
  let holding = true;
  const update = catClips(mixer, [idle, sit], undefined, () => holding ? "sit" : null);
  update(0, 0.01);
  expect(mixer.clipAction(sit).isRunning()).toBe(true);
  holding = false;
  update(0, 0.01);
  expect(mixer.clipAction(idle).isRunning()).toBe(true);
});

it("plays start and stop once, then returns to the gait and idle", () => {
  const mixer = new THREE.AnimationMixer(new THREE.Group());
  const clips = ["idle", "sit", "walk", "start", "stop"].map((name) => new THREE.AnimationClip(name, 0.5, []));
  const action = (name: string) => mixer.clipAction(clips.find((clip) => clip.name === name)!);
  const update = catClips(mixer, clips, undefined);
  update(0.2, 0.1);
  expect(action("start").isRunning()).toBe(true);
  mixer.update(0.6);
  update(0.2, 0.1);
  expect(action("walk").isRunning()).toBe(true);
  update(0, 0.1);
  expect(action("stop").isRunning()).toBe(true);
  mixer.update(0.6);
  update(0, 0.1);
  expect(action("idle").isRunning()).toBe(true);
});

it("uses turn lead with hysteresis and returns to the normal clip", async () => {
  const asset = catAvatarFixture();
  asset.animations.push(...["turn_l", "turn_r"].map((name) => new THREE.AnimationClip(name, 1, [])));
  const play = vi.spyOn(THREE.AnimationAction.prototype, "play");
  const rig = await loadGlbAvatar("/cat.glb", { quality: "low", loader: { loadAsync: async () => asset }, cat: true });
  const lastClip = () => (play.mock.contexts.at(-1) as THREE.AnimationAction).getClip().name;
  rig.setTurnLead!(0.8);
  rig.update(0.1, 0.2);
  expect(lastClip()).toBe("turn_l");
  rig.setTurnLead!(0.3);
  rig.update(0.1, 0.2);
  expect(lastClip()).toBe("turn_l");
  rig.setTurnLead!(-0.8);
  rig.update(0.1, 0.2);
  expect(lastClip()).toBe("turn_r");
  rig.setTurnLead!(0.1);
  rig.update(0.1, 0.2);
  expect(lastClip()).toBe("walk");
  rig.update(0.1, 0);
  expect(lastClip()).toBe("idle");
  rig.dispose();
});

it("pairs variant gait clips with their calibration and falls back together", () => {
  const mixer = new THREE.AnimationMixer(new THREE.Group());
  const clips = ["idle", "walk", "trot", "run", "trot_a", "run_a"].map((name) => new THREE.AnimationClip(name, 1, []));
  const calib = { walk: 0.4, trot: 1, run: 2 };
  const variants = { trot_a: { calib_mps: 1.5 }, run_a: { calib_mps: 2.5 }, trot_b: { calib_mps: 1.7 } };
  const action = (name: string) => mixer.clipAction(clips.find((clip) => clip.name === name)!);
  const update = catClips(mixer, clips, calib, undefined, undefined, variants, { run: "a" });
  for (const [speed, name, stride] of [[1.2, "trot", 1], [3.4, "run_a", 2.5], [0.5, "walk", 0.4]] as const) {
    update(speed, 0.1); mixer.update(0.1);
    expect(action(name).isRunning()).toBe(true);
    expect(action(name).getEffectiveTimeScale()).toBeCloseTo(speed / stride);
  }
});
