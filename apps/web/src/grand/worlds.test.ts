// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import fs from "node:fs";
import { describe, expect, it, vi } from "vitest";
vi.mock("three/examples/jsm/loaders/GLTFLoader.js", () => ({ GLTFLoader: class {} }));
import { Frame, Nav } from "./nav.ts";
import { floorsOf, planFloor, storeIds } from "./store.ts";
import { B1_SPAWN, T, meshNav, tokyoNav } from "./tokyo.ts";

const O = new Frame(0, 0, 0);
describe("store floors", () => {
  it("covers thirteen stores", () => expect(storeIds).toHaveLength(13));
  it.each(storeIds)("%s: every floor has shops, a way up, down and out", id => {
    const rows = floorsOf(id), added = ["shinjuku-marui-men", "takashimaya-shinjuku-south"].includes(id); let exits = 0;
    rows.forEach((row, i) => {
      const p = planFloor(id, i), [cx, cz] = p.core, lift = { x: cx - 6.5, y: 0, z: cz }, tag = `${id} ${row.level}`;
      // Require aisles that work even when furnishings fill the whole booth.
      if (added) for (const b of p.booths) p.nav.block(new Frame(b.x, b.z, b.a), -b.w / 2, b.w / 2, -b.d, 0, 0, 3);
      if (added && row.level === "1F") expect.soft(p.exit, tag).not.toBeNull();
      expect.soft(p.nav.at(lift.x, lift.z, 0), tag).not.toBeNull(); expect.soft(p.nav.clear(lift.x, lift.z, 0), tag).toBe(true);
      if (p.up) expect.soft(p.nav.route(O, lift, { x: cx - 1.5, y: 3, z: cz + 1.3 }), `${tag} up`).not.toBeNull();
      if (p.down) expect.soft(p.nav.route(O, lift, { x: cx + 1.5, y: -3, z: cz - 1.3 }), `${tag} down`).not.toBeNull();
      if (p.exit) { exits++; expect.soft(p.nav.route(O, lift, { ...p.exit, y: 0 }), `${tag} exit`).not.toBeNull(); }
      if (p.roof) return;
      expect.soft(p.booths.length, tag).toBeGreaterThan(2);
      expect.soft(new Set(p.booths.flatMap(b => b.names)).size, tag).toBe(new Set(row.tenants).size);
      for (const b of added ? p.booths : [p.booths[0]!, p.booths[p.booths.length >> 1]!, p.booths[p.booths.length - 1]!]) {
        if (added) expect.soft(p.nav.clear(b.stand.x, b.stand.z, 0), tag).toBe(true);
        expect.soft(p.nav.route(O, lift, { x: b.stand.x, y: 0, z: b.stand.z }), `${tag} ${b.names[0]?.ja}`).not.toBeNull();
      }
    });
    expect(exits, id).toBeGreaterThan(0);
  });
});

describe("Tokyo", () => {
  const nav = new Nav(); tokyoNav(nav);
  const train = { x: 5.7, y: T.platform + 0.04, z: 2.4 }, plaza = { x: 0, y: 0, z: 172 }, b1 = { x: -18.9, y: -4.4, z: 60.8 };
  it("walks from the train to the forecourt, the basement stair and back", () => {
    expect.soft(nav.route(O, train, plaza)).not.toBeNull(); expect.soft(nav.route(O, train, b1)).not.toBeNull(); expect.soft(nav.route(O, plaza, train)).not.toBeNull(); expect.soft(nav.route(O, b1, train)).not.toBeNull();
  });
  it("walks the PLATEAU basement from its published spawn", () => {
    const b = fs.readFileSync(new URL("../../public/grand/tokyo-b1.glb", import.meta.url)), n = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + n).toString()), base = 28 + n, mesh = new Nav();
    const read = (name: string) => { const p = j.meshes[j.nodes.find((q: { name: string }) => q.name === name).mesh].primitives[0], get = (i: number, k: number) => { const a = j.accessors[i], v = j.bufferViews[a.bufferView], off = base + (v.byteOffset ?? 0) + (a.byteOffset ?? 0), size = a.componentType === 5123 ? 2 : 4, stride = v.byteStride ?? size * k; return Array.from({ length: a.count * k }, (_, q) => { const at = off + Math.floor(q / k) * stride + (q % k) * size; return a.componentType === 5126 ? b.readFloatLE(at) : size === 2 ? b.readUInt16LE(at) : b.readUInt32LE(at); }); }; const pos = get(p.attributes.POSITION, 3); return p.indices === undefined ? pos : get(p.indices, 1).flatMap(i => pos.slice(i * 3, i * 3 + 3)); };
    meshNav(mesh, read("floor"), read("wall"), T.mesh);
    const start = mesh.at(B1_SPAWN.x, B1_SPAWN.z, B1_SPAWN.y); expect(start).not.toBeNull();
    const seen = new Set<string>(), todo = [{ ...B1_SPAWN }]; while (todo.length && seen.size < 60000) { const p = todo.pop()!; for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) { const x = p.x + dx, z = p.z + dz, k = `${Math.round(x)},${Math.round(z)}`; if (seen.has(k)) continue; const q = { ...p }; mesh.move(q, dx, dz); if (Math.hypot(q.x - x, q.z - z) < 0.12) { seen.add(k); todo.push(q); } } }
    expect(seen.size).toBeGreaterThan(3000); // square metres reached
  });
});
