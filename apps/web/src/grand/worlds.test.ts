// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { describe, expect, it, vi } from "vitest";
vi.mock("three/examples/jsm/loaders/GLTFLoader.js", () => ({ GLTFLoader: class {} }));
import { Group } from "three";
vi.mock("./people.ts", async original => ({
  ...await original<typeof import("./people.ts")>(),
  People: class { group = new Group(); },
}));
import rollout from "../../../../stations/shinjuku/data/depato-rollout.json";
import { Frame, GUIDE_REACH } from "./nav.ts";
import { Kit } from "./kit.ts";
import { buildFloor, floorsOf, planFloor, searchStores, storeIds } from "./store.ts";

const O = new Frame(0, 0, 0);
describe("store floors", () => {
  it("covers thirteen stores", () => expect(storeIds).toHaveLength(13));

  it.each([
    ["isetan-shinjuku-main", "1F"], ["keio-shinjuku", "1F"], ["keio-shinjuku", "B1"],
    ["odakyu-shinjuku", "1F"], ["lumine-1-shinjuku", "1F"],
  ])("faces an open aisle from the %s %s door", (id, level) => {
    const signs = vi.spyOn(Kit.prototype, "sign").mockImplementation(() => {});
    const { spawn: { door }, plan } = buildFloor(id, floorsOf(id).findIndex(f => f.level === level), true);
    signs.mockRestore();
    const { x, z, face } = door;
    expect(Math.hypot(x - plan.exit!.x, z - plan.exit!.z)).toBeLessThan(2.4);
    // B1 has a shorter diagonal approach between the food stalls and the shop backs.
    const reach = level === "B1" ? 9 : 15;
    for (let d = 0; d <= reach; d += 0.25) {
      const px = x - d * Math.sin(face), pz = z - d * Math.cos(face);
      expect(plan.nav.at(px, pz, 0)).toBeTruthy();
      expect(plan.nav.clear(px, pz, 0, 0.5), `aisle at ${d} m`).toBe(true);
    }
  });

  it("keeps Odakyu 2F counters and tenants in place when the building moves in world coordinates", () => {
    const id = "odakyu-shinjuku", index = floorsOf(id).findIndex(f => f.level === "2F");
    const site = rollout.stores.find(s => s.id === id)!, saved = site.footprint;
    const placement = () => planFloor(id, index).booths.map(b =>
      [Math.round(b.x * 1000), Math.round(b.z * 1000), b.names.map(t => t.ja)]);
    const expected = placement();
    try {
      site.footprint = saved.map(([x, z]) => [x! + 10, z!]);
      expect(placement()).toEqual(expected);
    } finally { site.footprint = saved; }
  });

  it("keeps all five Nitori floors between the street and the bookshop in the South Building", () => {
    const rows = floorsOf("takashimaya-shinjuku-south");
    expect(rows.map(f => f.level)).toEqual(["1F", "2F", "3F", "4F", "5F", "6F", "7F"]);
    expect(rows.slice(0, 5).every(f => f.tenants.length === 1 && f.tenants[0]!.ja === "ニトリ")).toBe(true);
    expect(rows[5]!.tenants[0]!.ja).toBe("Books Kinokuniya Tokyo");
  });

  it("brings visitors to the bookshop on 6F and the theatre on 7F", () => {
    const id = "takashimaya-shinjuku-south";
    expect(planFloor(id, 5).booths[0]!.kind).toBe("books");
    expect(planFloor(id, 6).booths[0]!.kind).toBe("theatre");
  });

  const search = (query: string) => searchStores(query.toLowerCase()).map(hit =>
    "tenant" in hit ? [hit.id, floorsOf(hit.id)[hit.index]!.level, hit.tenant.ja] : [hit.id]);

  it.each([
    ["伊勢丹新宿店 本館", ["isetan-shinjuku-main"]],
    ["伊勢丹", ["isetan-shinjuku-main", "isetan-shinjuku-mens"]],
    ...["新宿髙島屋", "髙島屋", "新宿高島屋", "高島屋"].map(q => [q, ["takashimaya-shinjuku"]] as const),
  ] as const)("finds buildings first for %s", (query, ids) => {
    const hits = search(query);
    expect(hits.slice(0, ids.length)).toEqual(ids.map(id => [id]));
    expect(hits.filter(h => h.length === 1)).toHaveLength(ids.length);
  });

  it("lists all Lumine buildings once before matching shops", () => {
    expect(search("ルミネ")).toEqual([
      ["lumine-1-shinjuku"], ["lumine-est-shinjuku"], ["lumine-2-shinjuku"],
      ["lumine-est-shinjuku", "B2", "オニツカタイガールミネエスト新宿2"],
      ["lumine-2-shinjuku", "7F", "ルミネ the よしもと"],
    ]);
  });

  it.each([
    ["va", "2F", "va"], ["ソン", "4F", "ソン"], ["Kinokuniya", "B1", "紀ノ国屋"],
  ])("ranks %s first at Takashimaya", (query, level, name) => {
    const hits = search(query);
    const rank = hits.findIndex(h => h[2] === name);
    expect(hits[0], rank < 0 ? "outside first 40" : `found at #${rank + 1}`).toEqual(["takashimaya-shinjuku", level, name]);
  });

  it("distinguishes same-name counters on the same floor in the row and accessible action", () => {
    for (const id of storeIds) floorsOf(id).forEach((floor, index) => {
      const counts = new Map<string, number>();
      for (const { ja } of floor.tenants) counts.set(ja, (counts.get(ja) ?? 0) + 1);
      for (const [name, count] of counts) {
        if (count < 2) continue;
        const details = searchStores(name.trim().toLowerCase()).flatMap(hit =>
          "tenant" in hit && hit.id === id && hit.index === index && hit.tenant.ja === name ? [hit.detail] : []);
        const tag = `${id} ${floor.level} ${name}`;
        expect(new Set(details.map(d => d?.text)).size, tag).toBe(count);
        expect(new Set(details.map(d => d?.action)).size, tag).toBe(count);
        for (const d of details) {
          expect(d?.action, tag).toMatch(/^前往 /);
          expect(d?.action, tag).toContain(d!.text);
        }
      }
    });
  });

  it("returns every displayed shop name on all its floors in directory order", () => {
    const names = new Map<string, { id: string; index: number; tenant: { ja: string } }[]>();
    for (const id of storeIds) floorsOf(id).forEach((floor, index) => {
      for (const tenant of floor.tenants) {
        const key = tenant.ja.trim().toLowerCase();
        if (!names.has(key)) names.set(key, []);
        names.get(key)!.push({ id, index, tenant });
      }
    });
    for (const [query, expected] of names) {
      const hits = searchStores(query);
      for (const [i, hit] of expected.entries()) {
        const actual = hits[i];
        if (!actual || !("tenant" in actual) || actual.tenant !== hit.tenant || actual.id !== hit.id || actual.index !== hit.index)
          throw new Error(`${query} #${i + 1}: expected ${hit.id}/${hit.index}, got ${JSON.stringify(actual)}`);
      }
    }
  }, 15000);

  it("distinguishes Kinokuniya books, theatre and groceries in department store search", () => {
    const books = ["takashimaya-shinjuku-south", "6F", "Books Kinokuniya Tokyo"];
    const theatre = ["takashimaya-shinjuku-south", "7F", "紀伊國屋サザンシアターTAKASHIMAYA"];
    const grocery = ["takashimaya-shinjuku", "B1", "紀ノ国屋"];
    for (const name of ["紀伊國屋", "紀伊国屋"]) {
      expect(search(name)).toEqual([books, theatre]);
      expect(search(name + "書店")).toEqual([books]);
    }
    for (const name of ["紀ノ国屋", "紀ノ國屋"]) expect(search(name)).toEqual([grocery]);
    expect(search("Kinokuniya")).toEqual([
      grocery, ["lumine-2-shinjuku", "1F", "KINOKUNIYA entrée【コンコースショップ】"], books,
    ]);
    expect(search("サザンシアター")).toEqual([theatre]);
    expect(search("紀伊國屋書店 新宿本店")).toEqual([]);
    expect(search("紀伊.*屋")).toEqual([]);
  });

  it("treats NEWoMan’s four 2F areas as one level for the escalators", () => {
    const id = "newoman-shinjuku", rows = floorsOf(id);
    expect(rows.map(f => f.level)).toEqual(["1F", "M2", "2F", "2F", "2F", "2F", "3F", "4F", "5F", "6F", "7F"]);
    for (const index of [2, 3, 4, 5]) {
      const p = planFloor(id, index);
      expect(p.above).toBe(6);
      expect(p.below).toBe(1);
    }
    expect(planFloor(id, 1).above).toBe(2);
    expect(planFloor(id, 6).below).toBe(2);
    expect(planFloor(id, 10).above).toBeUndefined();
  });

  it("gives each named rooftop garden, golf school and barbecue area its own walkable destination", () => {
    let gardens = 0, destinations = 0;
    for (const id of storeIds) floorsOf(id).forEach((row, index) => {
      if (row.category !== "rooftop") return;
      gardens++;
      const p = planFloor(id, index), [x, z] = p.core;
      for (const t of row.tenants) {
        const stop = p.booths.find(b => b.names.includes(t));
        expect(stop, t.ja).toBeDefined();
        const goal = { x: stop!.stand.x, y: 0, z: stop!.stand.z };
        expect(p.nav.clear(goal.x, goal.z, 0), t.ja).toBe(true);
        expect(p.nav.route(O, { x: x - 6.5, y: 0, z }, goal), t.ja).not.toBeNull();
        destinations++;
      }
    });
    expect(gardens).toBe(7);
    expect(destinations).toBe(5);
  });

  it("rounds the end of the lift bank on the way to the Takashimaya food hall", () => {
    const p = planFloor("takashimaya-shinjuku", 0);
    const here = { x: p.core[0] - 6.5, y: 0, z: p.core[1] }, { x, z } = p.booths[40]!.stand;
    const path = p.nav.route(O, here, { x, y: 0, z })!;
    for (const q of path.slice(1)) {
      for (let i = 0; i < 350; i++) {
        const dx = q.x - here.x, dz = q.z - here.z, d = Math.hypot(dx, dz);
        if (d < GUIDE_REACH) break;
        const speed = Math.min(0.17, d);
        p.nav.move(here, dx * speed / d, dz * speed / d);
      }
      expect(Math.hypot(q.x - here.x, q.z - here.z)).toBeLessThan(GUIDE_REACH);
    }
    expect(Math.hypot(x - here.x, z - here.z)).toBeLessThan(2.5);
  });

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
