// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import catalog from "../../../assets/library/npc/catalog.json";
import settings from "../../../assets/library/npc/crowd.json";
import { checkSettings } from "./profiles.ts";

const assets = new URL("../../../assets/library/npc/", import.meta.url);
const published = new URL(catalog.assetBase, new URL("../../../apps/web/public/", import.meta.url));
function inspect(record: { file: string; bytes: number; sha256: string; triangles: number }) {
  const buffer = readFileSync(new URL(record.file, published));
  expect(buffer.length).toBe(record.bytes);
  expect(buffer.readUInt32LE(8)).toBe(record.bytes);
  expect(createHash("sha256").update(buffer).digest("hex")).toBe(record.sha256);
  const end = 20 + buffer.readUInt32LE(12);
  const doc = JSON.parse(buffer.toString("utf8", 20, end));
  let triangles = 0;
  for (const mesh of doc.meshes ?? []) for (const p of mesh.primitives)
    triangles += doc.accessors[p.indices].count / 3;
  expect(triangles).toBe(record.triangles);
  return { doc, data: buffer.subarray(end + 8) };
}

it("pairs every enabled look and prop with the catalog, a compatible skeleton and lighter geometry", () => {
  checkSettings(settings, catalog.people.map(p => p.id), catalog.accessories.map(p => p.id));
  const notices = readFileSync(new URL("LICENSES.txt", published), "utf8");
  const banks = new Map(catalog.motions.map(m => {
    const { doc, data } = inspect(m);
    expect(doc.asset.copyright).toBe(notices);
    expect(doc.animations.map((a: { name: string }) => a.name).sort()).toEqual(["Idle", "Walk"]);
    expect(doc.asset.extras.stride).toBeGreaterThan(0);
    const names = new Set<string>();
    for (const clip of doc.animations) for (const { sampler, target } of clip.channels) {
      const name = doc.nodes[target.node].name;
      names.add(name);
      if (clip.name === "Walk" && name === "mixamorig:Hips" && target.path === "translation") {
        const ac = doc.accessors[clip.samplers[sampler].output];
        const start = (doc.bufferViews[ac.bufferView].byteOffset ?? 0) + (ac.byteOffset ?? 0);
        for (const offset of [0, 8]) {
          expect(data.readFloatLE(start + offset)).toBeCloseTo(0, 5);
          expect(data.readFloatLE(start + offset + (ac.count - 1) * 12)).toBeCloseTo(0, 5);
        }
      }
    }
    return [m.id, names];
  }));
  for (const model of catalog.people) {
    expect(model.mobile.triangles).toBeLessThan(model.full.triangles);
    expect(model.mobile.bytes).toBeLessThan(model.full.bytes);
    expect(readFileSync(new URL("portraits/" + model.id + ".jpg", assets)).readUInt16BE(0)).toBe(0xffd8);
    let mount: number[] | undefined;
    for (const tier of ["full", "mobile"] as const) {
      const { doc } = inspect(model[tier]);
      expect(doc.asset.copyright).toBe(notices);
      expect(doc.asset.extras).toMatchObject({ id: model.id, tier, motion: model.motion });
      const names = new Set(doc.skins[0].joints.map((j: number) => doc.nodes[j].name));
      expect(names.size).toBe(80);
      const spine = doc.nodes.find((node: { name: string }) => node.name === "mixamorig:Spine2");
      const socket = doc.nodes.findIndex((node: { name: string }) => node.name === "npcBack");
      expect(spine.children).toContain(socket);
      const matrix = doc.nodes[socket].matrix;
      expect(matrix).toHaveLength(16);
      if (tier === "full") mount = matrix;
      else expect(matrix).toEqual(mount);
      expect(names.has("mixamorig:RightHandMiddle1")).toBe(true);
      expect([...banks.get(model.motion)!].filter(name => !names.has(name))).toEqual([]);
      for (const mesh of doc.meshes) for (const p of mesh.primitives) {
        expect(p.attributes.JOINTS_0).toBeDefined();
        expect(p.attributes.WEIGHTS_0).toBeDefined();
      }
    }
  }
  for (const bag of catalog.accessories) {
    const { doc } = inspect(bag);
    expect(doc.meshes).toHaveLength(1);
    expect(doc.asset.extras.grip).toBe(bag.id === "backpack" ? "back" : "right");
  }
});
