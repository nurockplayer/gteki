// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { describe, expect, it, vi } from "vitest";
vi.mock("three/examples/jsm/loaders/GLTFLoader.js", () => ({ GLTFLoader: class {} }));
import { Frame } from "./nav.ts";
import { floorsOf, planFloor, storeIds } from "./store.ts";

const O = new Frame(0, 0, 0);
describe("store floors", () => {
  it("covers thirteen stores", () => expect(storeIds).toHaveLength(13));
  it.each(storeIds)("%s: every floor has shops, a way up, down and out", id => {
    const rows = floorsOf(id); let exits = 0;
    rows.forEach((row, i) => {
      const p = planFloor(id, i), [cx, cz] = p.core, lift = { x: cx - 6.5, y: 0, z: cz }, tag = `${id} ${row.level}`;
      expect.soft(p.nav.at(lift.x, lift.z, 0), tag).not.toBeNull(); expect.soft(p.nav.clear(lift.x, lift.z, 0), tag).toBe(true);
      if (p.up) expect.soft(p.nav.route(O, lift, { x: cx - 1.5, y: 3, z: cz + 1.3 }), `${tag} up`).not.toBeNull();
      if (p.down) expect.soft(p.nav.route(O, lift, { x: cx + 1.5, y: -3, z: cz - 1.3 }), `${tag} down`).not.toBeNull();
      if (p.exit) { exits++; expect.soft(p.nav.route(O, lift, { ...p.exit, y: 0 }), `${tag} exit`).not.toBeNull(); }
      if (p.roof) return;
      expect.soft(p.booths.length, tag).toBeGreaterThan(2);
      expect.soft(new Set(p.booths.flatMap(b => b.names)).size, tag).toBe(new Set(row.tenants).size);
      for (const b of [p.booths[0]!, p.booths[p.booths.length >> 1]!, p.booths[p.booths.length - 1]!]) expect.soft(p.nav.route(O, lift, { x: b.stand.x, y: 0, z: b.stand.z }), `${tag} ${b.names[0]?.ja}`).not.toBeNull();
    });
    if (!["shinjuku-marui-men", "takashimaya-shinjuku-south"].includes(id)) expect(exits, id).toBeGreaterThan(0);
  });
});
