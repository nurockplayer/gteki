import { readFileSync } from "node:fs";
import { createRouter, DEFAULT_PROFILE, describeRoute, routeBetween, routePolyline } from "@gteki/navigation";
import { parseStationFiles } from "@gteki/schema";
import type { NavmeshPaths } from "@gteki/scene-api";
import { expect, it } from "vitest";
import { STATION_WALKS, WalkBook } from "./stationWalks.ts";

for (const station of ["shinjuku", "ikebukuro"]) {
  it(`has two continuous ${station} walks to real guide destinations`, () => {
    const read = (path: string) => JSON.parse(readFileSync(new URL(`../../../../stations/${station}/${path}.json`, import.meta.url), "utf8"));
    const data = parseStationFiles(read("gteki/station"), read("gteki/graph"), read("gteki/pois"), read("gteki/tenants"));
    if (!data.ok) throw new Error(JSON.stringify(data.issues));
    const { bundle } = data;
    const router = createRouter(bundle);
    const paths: NavmeshPaths = read("navmesh-paths");
    const walks = STATION_WALKS.filter(w => w.station === station);
    expect(walks).toHaveLength(2);
    for (const walk of walks) {
      const from = bundle.pois.find(p => p.id === walk.from)!;
      const to = bundle.pois.find(p => p.id === walk.to)!;
      const route = routeBetween(router, { kind: "poi", poi: from }, to, DEFAULT_PROFILE);
      if (!route.ok) throw new Error(`${walk.id}: ${route.reason}`);
      expect(routePolyline(bundle, route, undefined, paths.edges, paths.joins).length, walk.id).toBeGreaterThan(1);
      for (const lang of ["ja", "en"] as const) {
        const end = describeRoute(bundle, route, lang, to, from).at(-1)!;
        expect(end.kind).toBe("arrive");
        expect(end.connector || end.modeledEnd).toBeFalsy();
      }
    }
  });
}

it("keeps reached stops, pinned destinations and earned tickets distinct across stations and reloads", () => {
  const data = new Map<string, string>();
  const storage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); } };
  const book = new WalkBook(storage);
  const walk = STATION_WALKS[0]!;
  book.pin(walk.station, walk.to);
  book.arrive(walk.station, undefined, walk.to);
  expect(book.completed.size).toBe(0);
  book.arrive(walk.station, walk.from, walk.to);
  book.arrive(walk.station, walk.from, walk.to);
  const next = new WalkBook(storage);
  expect([...next.completed]).toEqual([walk.id]);
  expect(next.visited(walk.station, walk.to)).toBe(true);
  expect(next.visited("ikebukuro", walk.to)).toBe(false);
  expect(next.pinned(walk.station, walk.to)).toBe(true);
  next.pin(walk.station, walk.to);
  expect(new WalkBook(storage).pinned(walk.station, walk.to)).toBe(false);
});

it("keeps a playable session when the browser denies storage", () => {
  const book = new WalkBook({ getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); } });
  book.arrive("ikebukuro", "east-exit-b1", "exit-35");
  expect(book.completed.size).toBe(1);
  expect(book.sessionOnly).toBe(true);
});
