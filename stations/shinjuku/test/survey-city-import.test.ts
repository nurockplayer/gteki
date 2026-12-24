// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { createHash } from "node:crypto";
import { StationFrame } from "@gteki/geo";
import { expect, it } from "vitest";
import manifest from "../sources/surface-manifest.json" with { type: "json" };
import { buildSurveyCity } from "../tools/import-survey-city.ts";
import { ORIGIN, parseBuildings } from "../tools/import-surface.ts";

const frame = new StationFrame(ORIGIN);
type Rect = [number, number, number, number];
function feature(id: string, footprint: Rect, court?: Rect) {
  function ring([w, s, e, n]: Rect) {
    const points = [[w, s], [w, n], [e, n], [e, s], [w, s]].map(([x, y]) => {
      const p = frame.toGeodetic({ x: x!, y: y!, z: 36.2 });
      return [p.lat, p.lon, 36.2].join(" ");
    });
    return `<gml:LinearRing><gml:posList>${points.join(" ")}</gml:posList></gml:LinearRing>`;
  }
  return `<bldg:Building gml:id="${id}"><gml:name>Ignored</gml:name><bldg:measuredHeight uom="m">23.1</bldg:measuredHeight>
    <bldg:lod1Solid><gml:Polygon><gml:exterior>${ring(footprint)}</gml:exterior>
    ${court ? `<gml:interior>${ring(court)}</gml:interior>` : ""}</gml:Polygon></bldg:lod1Solid></bldg:Building>`;
}
const xml = (features: string) => `<core:CityModel srsName="urn:ogc:def:crs:EPSG::6697">${features}</core:CityModel>`;
const previous = feature("existing", [2, 405, 10, 410]);
const surface = { version: 1, origin: ORIGIN, source: manifest.datasetUrl, buildings: parseBuildings(xml(previous), [[0, 400]]) };
const section: Parameters<typeof buildSurveyCity>[0] = {
  schema: "gteki.plateau.section/1", origin: [35.687, 139.6994, 0],
  sourceSha256: "013e81b5798027387a2fdd4d4cac4d7cd25f9d0816afde2a40710c4bb7b6f977",
  xyz: [0, 400000, 20000, 300000, 400000, 22500, 0, 700000, 20000, 260000, 660000, 32000],
  floor: [0, 1, 2, 3, 3, 3], // last vertex participates only in a collapsed projection
};

function fixture(...members: string[]) {
  const sources = structuredClone(manifest), tiles = new Map<string, Buffer>();
  sources.files.filter(f => f.kind === "bldg").forEach((file, i) => {
    const data = Buffer.from(xml(members[i] ?? ""));
    tiles.set(file.path, data);
    file.bytes = data.length;
    file.sha256 = createHash("sha256").update(data).digest("hex");
  });
  const read = (name: string) => tiles.get(name)!;
  return { sources, read };
}

it("selects whole LOD1 footprints around the indexed EN floor projection and subtracts the E27 set", () => {
  const { sources, read } = fixture(
    previous + feature("z-edge", [140, 260, 150, 270]) + feature("beyond", [140, 250, 150, 269.9]),
    feature("box-only", [250, 650, 260, 660]), // >141 m from the hypotenuse, despite overlapping both axis ranges
    feature("a-under", [-200, 200, 500, 900]),
    feature("courtyard", [-200, 200, 500, 900], [-150, 250, 450, 850]),
  );
  const result = buildSurveyCity(section, surface, sources, read);
  expect(Object.keys(result)).toEqual(["version", "origin", "buildings"]);
  expect(result.origin).toEqual(ORIGIN);
  expect(result.buildings.map(b => b.id)).toEqual(["a-under:0", "z-edge:0"]);
  expect(result.buildings[1]).toEqual({
    id: "z-edge:0", rings: [[[140, 260], [140, 270], [150, 270], [150, 260], [140, 260]]],
    groundHeight: 36.2, height: 23.1, heightSource: "measuredHeight", usage: null, storeys: null,
  });
  sources.files.reverse();
  expect(JSON.stringify(buildSurveyCity(section, surface, sources, read))).toBe(JSON.stringify(result));
});

it("fails closed on mismatched inputs, missing tiles, invalid indices and empty or duplicate deltas", () => {
  const { sources, read } = fixture(previous);
  const run = (input = section, base = surface, files = sources) => buildSurveyCity(input, base, files, read);
  expect(() => run()).toThrow(/Empty/);
  expect(() => run({ ...section, origin: [35.7297, 139.7114, 0] })).toThrow(/origin/);
  expect(() => run({ ...section, sourceSha256: "0".repeat(64) })).toThrow(/source/);
  expect(() => run({ ...section, floor: [0, 1, 4] })).toThrow(/floor/);
  expect(() => run({ ...section, floor: [0, 0, 0] })).toThrow(/projection/);
  expect(() => run(section, { ...surface, origin: { ...ORIGIN, h: 35 } })).toThrow(/origin/);
  expect(() => run(section, surface, { ...sources, files: sources.files.filter(f => !f.path.startsWith("53394525")) })).toThrow(/tiles/);
  const tile = sources.files.find(f => f.kind === "bldg")!;
  tile.bytes++;
  expect(() => run()).toThrow(/Hash\/bytes/);
  tile.bytes--;
  tile.sha256 = "0".repeat(64);
  expect(() => run()).toThrow(/Hash\/bytes/);
  const one = feature("repeated", [10, 410, 20, 420]), twice = fixture(one, one);
  expect(() => buildSurveyCity(section, surface, twice.sources, twice.read)).toThrow(/duplicate/);
});

it("checks the selected building's own source name and tile, including a part already in surface.json", () => {
  const id = "bldg_a72cedc4-b63f-4a3a-8c00-80b3411912f8";
  const named = feature(id, [3, 405, 10, 410]).replace("Ignored", "新宿駅");
  const existing = { ...surface, buildings: parseBuildings(xml(named), [[0, 400]]) };
  const other = feature("unrelated", [20, 410, 25, 415]).replace("Ignored", "新宿駅");
  const run = (...tiles: string[]) => {
    const { sources, read } = fixture(...tiles);
    return buildSurveyCity(section, existing, sources, read);
  };
  expect(run(named + other).buildings.map(b => b.id)).toEqual(["unrelated:0"]);
  expect(() => run(other)).toThrow(/Missing survey building identity/);
  expect(() => run(other, named)).toThrow(/identity mismatch/);
  expect(() => run(named.replace("新宿駅", "別棟") + other)).toThrow(/identity mismatch/);
  expect(() => run(named.replace("<gml:name>新宿駅</gml:name>", "<bldg:Room><gml:name>新宿駅</gml:name></bldg:Room>") + other))
    .toThrow(/identity mismatch/);
});
