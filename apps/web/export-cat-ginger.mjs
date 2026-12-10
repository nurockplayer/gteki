// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
// Requires native gltfpack 1.3 on PATH (with WebP support).
// From the repo root: node apps/web/export-cat-ginger.mjs /path/to/cat_A_ginger_v8b.glb
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { AnimationMixer, Box3, Texture, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

const source = readFileSync(process.argv[2]);
const jsonEnd = 20 + source.readUInt32LE(12);
const gltf = JSON.parse(source.toString("utf8", 20, jsonEnd));
const binary = source.subarray(jsonEnd + 8);
const names = { Cat_Idle: "idle", Cat_Walk: "walk", Cat_Trot: "trot", Cat_Gallop_Run: "run" };
const root = gltf.nodes[gltf.scenes[gltf.scene].nodes[0]];
root.rotation = [0, 1, 0, 0]; // Half-turn around Y. Each mesh and its skin inherit the same transform.
for (const clip of gltf.animations) clip.name = names[clip.name] ?? clip.name;

function glb(bin) {
  const json = Buffer.from(JSON.stringify(gltf));
  const paddedJson = Buffer.concat([json, Buffer.alloc((4 - json.length % 4) % 4, " ")]);
  const header = Buffer.alloc(20);
  header.write("glTF");
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(header.length + paddedJson.length + 8 + bin.length, 8);
  header.writeUInt32LE(paddedJson.length, 12);
  header.write("JSON", 16);
  const binHeader = Buffer.alloc(8);
  binHeader.writeUInt32LE(bin.length);
  binHeader.write("BIN", 4);
  return Buffer.concat([header, paddedJson, binHeader, bin]);
}

// Substitute blank textures while measuring strides. gltfpack encodes the real textures below.
const loader = new GLTFLoader().register(() => ({ name: "node-textures", loadTexture: async () => new Texture() }));
const { scene, animations } = await loader.parseAsync(Uint8Array.from(glb(binary)).buffer, "");
scene.updateMatrixWorld(true);
const scale = 0.345 / new Box3().setFromObject(scene).getSize(new Vector3()).y;
const body = scene.getObjectByName("Cat_A_Ginger001");
const { position, skinIndex, skinWeight } = body.geometry.attributes;
const paws = ["handL", "handR", "hind_pawL", "hind_pawR"].map((name) => {
  const joint = body.skeleton.bones.findIndex((bone) => bone.name === name);
  return Array.from({ length: position.count }, (_, i) => i).filter((i) => position.getY(i) < 0.012 &&
    [0, 1, 2, 3].some((slot) => skinIndex.getComponent(i, slot) === joint && skinWeight.getComponent(i, slot) > 0.5));
});
const mixer = new AnimationMixer(scene);
const sample = new Vector3();
const hz = 120;
const calib = {};
for (const name of ["walk", "trot", "run"]) {
  mixer.stopAllAction();
  const clip = animations.find((clip) => clip.name === name);
  const action = mixer.clipAction(clip).play();
  const frames = Array.from({ length: Math.round(clip.duration * hz) }, (_, frame) => {
    action.time = frame / hz;
    mixer.update(0);
    scene.updateMatrixWorld(true);
    return paws.map((vertices) => {
      let y = Infinity;
      let z = 0;
      for (const vertex of vertices) {
        body.localToWorld(body.getVertexPosition(vertex, sample));
        y = Math.min(y, sample.y);
        z += sample.z;
      }
      return { y, z: z / vertices.length };
    });
  });
  // With the cat facing -Z, grounded soles travel backward (+Z) on the in-place clip.
  const speeds = frames.slice(1).flatMap((frame, i) => frame.flatMap(({ y, z }, paw) => {
    const previous = frames[i][paw];
    return Math.max(y, previous.y) < 0.008 && z > previous.z ? [(z - previous.z) * hz * scale] : [];
  })).sort((a, b) => a - b);
  if (!speeds.length) throw new Error(`No stance samples for ${name}`);
  calib[name] = speeds[Math.floor(speeds.length / 2)];
}
root.extras = { ...root.extras, gteki_cat: { calib } };

// The lick clip opens seated with both forepaws down. Hold that first key for one second.
const lick = gltf.animations.find((clip) => clip.name === "Cat_Lick_Paw");
const time = Buffer.alloc(4);
time.writeFloatLE(1);
const timeView = gltf.bufferViews.push({ buffer: 0, byteOffset: binary.length, byteLength: 4 }) - 1;
const input = gltf.accessors.push({ bufferView: timeView, componentType: 5126, count: 1, type: "SCALAR", min: [1], max: [1] }) - 1;
const sit = { name: "sit", channels: [], samplers: [] };
for (const { target, sampler } of lick.channels) {
  const accessor = gltf.accessors[lick.samplers[sampler].output];
  const view = gltf.bufferViews[accessor.bufferView];
  const offset = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
  const identity = { translation: [0, 0, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1] };
  const bind = gltf.nodes[target.node][target.path] ?? identity[target.path];
  if (bind.every((value, i) => Math.abs(value - binary.readFloatLE(offset + i * 4)) < 0.00001)) continue;
  const output = gltf.accessors.push({ ...accessor, count: 1 }) - 1;
  sit.channels.push({ target, sampler: sit.samplers.length });
  sit.samplers.push({ input, output });
}
gltf.animations.push(sit);
gltf.buffers[0].byteLength = binary.length + time.length;
const scratch = mkdtempSync(join(tmpdir(), "gteki-cat-ginger-"));
try {
  const fitted = join(scratch, "fitted.glb");
  const output = fileURLToPath(new URL("./public/avatars/cat-ginger.glb", import.meta.url));
  writeFileSync(fitted, glb(Buffer.concat([binary, time])));
  execFileSync("gltfpack", [
    "-i", fitted, "-o", output, "-cc",
    "-kn", "-km", "-ke", "-ac", "-af", "0", // Keep rig names, materials, extras and clip samples.
    "-vpf", "-vp", "12", // Quantize without inserting transforms into the fitted rig.
    "-tw", "-tl", "color", "384", "-tl", "normal,attrib", "256", "-tj", "1",
  ], { stdio: "inherit" });
} finally {
  rmSync(scratch, { recursive: true });
}
console.log("Ginger stance speeds (m/s)", calib);
