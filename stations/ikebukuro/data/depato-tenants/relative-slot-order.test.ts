import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

const floors = [
  ["ikebukuro", "seibu-ikebukuro", "B1F"],
  ["ikebukuro", "tobu-ikebukuro", "1F"],
  ["ikebukuro", "esola-ikebukuro", "B1"],
  ["ikebukuro", "ikebukuro-parco", "B1F", "type1"],
  ["shinjuku", "lumine-est-shinjuku", "1F"],
  ["shinjuku", "lumine-1-shinjuku", "1F"],
  ["shinjuku", "keio-shinjuku", "1階"],
  ["shinjuku", "odakyu-shinjuku", "1F"],
] as const;

test("relative slot order covers each floor's directory and uses unique ordinals per run", () => {
  for (const [station, store, floor, building] of floors) {
    const directory = new URL(`../../../${station}/data/`, import.meta.url);
    const rows = (filename: string) => readFileSync(new URL(filename, directory), "utf8")
      .trimEnd().split("\n").slice(1).map(line => line.split("\t"));
    const names = rows(`depato-tenants/${store}.tsv`)
      .filter(([level, , , , , source]) => level === floor &&
        (building === undefined || new URL(source!).searchParams.get("ft") === building))
      .map(([, name]) => name);
    const slots = rows(`depato-slot-order/${store}-${floor}-slot-order.tsv`);
    expect(slots.map(([name]) => name).sort(), store).toEqual(names.sort());

    const ordinals = slots.filter(([, run]) => run !== "GAP")
      .map(([, run, ordinal]) => `${run}:${Number(ordinal)}`);
    expect(new Set(ordinals).size, store).toBe(ordinals.length);
  }
});
