// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";
import { afterEach, beforeEach, expect, it } from "vitest";

// Every station, store, shop and address below is invented.
const tool = fileURLToPath(new URL("./station-directory.mjs", import.meta.url));
const HEADER = "floor_label\tname_ja\tname_latin\tcategory\tzone_text\tsource_url\tfetched_jst";
const row = (floor, ja, { latin = "", category = "", zone = "", url = "https://guide.example/1f", fetched = "2026-12-01" } = {}) =>
  [floor, ja, latin, category, zone, url, fetched].join("\t");
const tsv = (...rows) => [HEADER, ...rows, ""].join("\n");
const entry = (fields = {}) => ({ station: "試験駅", store: "架空百貨店", buildingId: null, file: "a.tsv", sourceTier: "S", ...fields });

// The building check reads the PARCO guide's real host and ft field. The shops listed on it here are invented too.
const MAIN = { url: "https://ikebukuro.parco.jp/floor/detail/?f=1f&ft=type1" };
const PPARCO = { url: "https://ikebukuro.parco.jp/floor/detail/?f=1f&ft=type2" };
const SHOP_PAGE = { url: "https://ikebukuro.parco.jp/shop/detail/?id=1" };
const TENANT_PAGE = { url: "https://tenant.example/branch" };

let work;
beforeEach(() => { work = mkdtempSync(join(tmpdir(), "gteki-station-directory-")); });
afterEach(() => rmSync(work, { recursive: true, force: true }));

function build(manifest, files, out = join(work, "out"), collection) {
  for (const [name, content] of Object.entries(files)) writeFileSync(join(work, name), content);
  writeFileSync(join(work, "manifest.json"), JSON.stringify(manifest));
  const args = [tool, join(work, "manifest.json"), out];
  if (collection) args.push(put("collection.json", JSON.stringify(collection)));
  const { status, stderr } = spawnSync(process.execPath, args, { encoding: "utf8" });
  return { status, stderr, out };
}

/** A file in the folder of the collection, which is not the folder of the manifest. */
function put(name, content) {
  const path = join(work, "models", name);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
  return path;
}

const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");

/** A GLB cut down to the JSON that names its solids. */
function glb(solids) {
  const json = Buffer.from(JSON.stringify({ nodes: solids.map((name, mesh) => ({ name, mesh })), meshes: solids.map(name => ({ name })) }));
  const head = Buffer.alloc(20);
  head.writeUInt32LE(json.length, 12);
  return Buffer.concat([head, json]);
}

/** The folder a viewer build leaves for one station. `shells`, `page` and `script` replace parts of what it would write. */
function model(dir, id, solids, { shells = {}, page = {}, script = "addEventListener('hashchange', () => {})" } = {}) {
  const station = Buffer.from(`${id} station.glb`), data = glb(solids);
  put(`${dir}/shells.glb`, data);
  put(`${dir}/shells.json`, JSON.stringify({
    schema: "gteki.station-shells/1", stationId: id, stationSha256: sha256(station), navigation_use: "NOT_FOR_ROUTING", geometry_status: "UNVERIFIED",
    model: { file: "shells.glb", sha256: sha256(data) }, buildings: solids.map(solid => ({ id: solid, sourceIndex: 0 })), ...shells,
  }));
  const payload = { id, data: station.toString("base64"), shells: { data: data.toString("base64") }, ...page };
  return put(`${dir}/index.html`, `<!doctype html><script>window.STATION=${JSON.stringify(payload)};document.title=window.STATION.id;</script><script>${script}</script>`);
}

/** Runs the generated page's own script. `state` is what the browser kept for the page when it was left. */
function open(out, state) {
  const { window } = new JSDOM(readFileSync(join(out, "index.html"), "utf8"), {
    runScripts: "dangerously", beforeParse: page => state && page.history.replaceState(state, ""),
  });
  const { document } = window;
  const control = id => document.getElementById(id);
  const change = (id, event, value) => {
    control(id).value = value;
    control(id).dispatchEvent(new window.Event(event));
  };
  return {
    window,
    document,
    control,
    search: text => change("search", "input", text),
    pick: (id, label) => change(id, "change", [...control(id).options].find(option => option.text.startsWith(label)).value),
    names: () => [...document.querySelectorAll("#results h2")].map(name => name.textContent),
    results: () => [...document.querySelectorAll("#results > li")],
  };
}

it("keeps one record per building, floor and name with all of its dated sources", () => {
  const { status, stderr, out } = build([
    entry({ buildingId: "bldg-0001" }),
    entry({ buildingId: "bldg-0002", file: "b.tsv", sourceTier: "P" }),
    entry({ station: "見本駅", store: "白紙ビル", file: "empty.tsv" }),
  ], {
    "a.tsv": tsv(
      row("1F", "見本堂", { latin: "MIHONDO", category: "食品 [kind=shop]", zone: "通路の右側", fetched: "2026-12-01T23:30:00+09:00" }),
      row("1F", "見本堂", { category: "喫茶", url: "https://guide.example/cafe", fetched: "2026-12-03 09:05 JST" }),
      row("1F", "見本堂", { latin: "MIHONDO", category: "食品", fetched: "2026-12-01 08:00:00 JST" }),
      row("B1F", "見本堂", { latin: "MIHONDO", category: "食品", fetched: "2026-12-02" }),
      row("1F", "取扱銘柄甲", { category: "服飾 [kind=brand]" }),
      row("1F", "取扱銘柄乙", { category: "服飾", zone: "平場 [kind=brand]" }),
    ),
    "b.tsv": tsv(row("1F", "見本堂", { latin: "MIHONDO" })),
    "empty.tsv": tsv(),
  });
  expect({ status, stderr }).toEqual({ status: 0, stderr: "" });

  const shop = { station: "試験駅", store: "架空百貨店", buildingId: "bldg-0001", floor_label: "1F", name_ja: "見本堂", latin_names: ["MIHONDO"], categories: ["食品"] };
  const source = { source_url: "https://guide.example/1f", fetched_jst: "2026-12-01", sourceTier: "S" };
  const directory = JSON.parse(readFileSync(join(out, "directory.json"), "utf8"));
  expect(directory).toEqual({
    navigation_use: "NOT_FOR_ROUTING",
    notice: expect.stringContaining("未經現場查證"),
    stores: [
      { station: "試験駅", store: "架空百貨店", buildingId: "bldg-0001", records: 2 },
      { station: "試験駅", store: "架空百貨店", buildingId: "bldg-0002", records: 1 },
      { station: "見本駅", store: "白紙ビル", buildingId: null, records: 0 },
    ],
    records: [
      { ...shop, categories: ["食品", "喫茶"], sources: [source, { ...source, source_url: "https://guide.example/cafe", fetched_jst: "2026-12-03" }] },
      { ...shop, floor_label: "B1F", sources: [{ ...source, fetched_jst: "2026-12-02" }] },
      { ...shop, buildingId: "bldg-0002", categories: [], sources: [{ ...source, sourceTier: "P" }] },
    ],
  });

  expect(readdirSync(out).sort()).toEqual(["directory.json", "index.html"]);
  expect(statSync(out).mode & 0o777).toBe(0o700);
  for (const file of readdirSync(out)) {
    expect(statSync(join(out, file)).mode & 0o777).toBe(0o600);
    const text = readFileSync(join(out, file), "utf8");
    for (const hidden of ["通路の右側", "取扱銘柄", "[kind=", ".tsv", work]) expect(text).not.toContain(hidden);
  }
});

it("finds listings by station, facility and either name, whatever their width", () => {
  const { out } = build([
    entry({ buildingId: "bldg-0001" }),
    entry({ station: "見本駅", store: "模型モール", file: "b.tsv", sourceTier: "P" }),
    entry({ station: "見本駅", store: "白紙ビル", file: "empty.tsv" }),
  ], {
    "a.tsv": tsv(
      row("1F", "ミホン珈琲", { latin: "Ｍｉｈｏｎ Coffee", category: "喫茶" }),
      row("3F", "ミホン珈琲", { url: "https://guide.example/3f", fetched: "2026-12-05 10:00 JST" }),
    ),
    "b.tsv": tsv(row("屋上(10F)", "ﾀﾞﾐｰ書房", { latin: "DUMMY BOOKS" })),
    "empty.tsv": tsv(),
  });
  const page = open(out);
  expect(page.names()).toEqual(["ミホン珈琲", "ミホン珈琲", "ﾀﾞﾐｰ書房"]);
  expect(page.control("count").textContent).toMatch(/3 筆名錄紀錄.*不是經查證的店家數/);
  expect(page.document.querySelector(".notice").textContent).toMatch(/本機私人.*未經現場查證.*NOT_FOR_ROUTING/);

  // Floors stay apart, and each result carries its own source, date and building.
  const [first, third, roof] = page.results();
  expect([first, third, roof].map(result => result.querySelector(".floor").textContent)).toEqual(["1F", "3F", "屋上(10F)"]);
  expect(first.textContent).toContain("bldg-0001");
  expect(roof.textContent).toContain("未定位");
  expect(third.querySelector("a").href).toBe("https://guide.example/3f");
  expect(third.textContent).toContain("2026-12-05 JST");

  for (const [query, names] of [
    ["ﾐﾎﾝ", ["ミホン珈琲", "ミホン珈琲"]],
    ["ダミー", ["ﾀﾞﾐｰ書房"]],
    ["mihon　ＣＯＦＦＥＥ", ["ミホン珈琲"]],
    ["dummy", ["ﾀﾞﾐｰ書房"]],
    ["試験駅", ["ミホン珈琲", "ミホン珈琲"]],
    ["見本駅 モール", ["ﾀﾞﾐｰ書房"]],
    ["試験駅 モール", []],
  ]) {
    page.search(query);
    expect(page.names(), query).toEqual(names);
  }

  page.search("");
  page.pick("station", "見本駅");
  expect(page.names()).toEqual(["ﾀﾞﾐｰ書房"]);
  expect([...page.control("store").options].map(option => option.text).join()).not.toContain("架空百貨店");
  page.pick("store", "白紙ビル");
  expect(page.names()).toEqual([]);
  expect(page.control("count").textContent).toContain("沒有列出店名");
  page.pick("station", "全部");
  page.pick("store", "架空百貨店");
  expect(page.names()).toEqual(["ミホン珈琲", "ミホン珈琲"]);
});

it("keeps a historical http source unchanged in the data and never links to it", () => {
  const http = "http://old-guide.example/brand/?page=2&floor=%EF%BC%91%E9%9A%8E&q=";
  const { status, stderr, out } = build([entry({ sourceTier: "P" })], {
    "a.tsv": tsv(
      row("1階", "見本堂", { url: http, fetched: "2026-11-27 01:53 JST" }),
      row("1階", "見本堂", { url: "https://guide.example/1f", fetched: "2026-12-01" }),
    ),
  });
  expect({ status, stderr }).toEqual({ status: 0, stderr: "" });
  const [record] = JSON.parse(readFileSync(join(out, "directory.json"), "utf8")).records;
  expect(record.sources).toEqual([
    { source_url: http, fetched_jst: "2026-11-27", sourceTier: "P" },
    { source_url: "https://guide.example/1f", fetched_jst: "2026-12-01", sourceTier: "P" },
  ]);

  const { document, results } = open(out);
  const [historical, current] = results()[0].querySelectorAll("dd p");
  expect(historical.textContent).toMatch(/^old-guide\.example 2026-11-27 JST .*歷史來源，僅供核對$/);
  expect(current.textContent).toMatch(/^guide\.example 2026-12-01 JST /);
  expect(current.textContent).not.toContain("歷史來源");
  expect([...document.querySelectorAll("a, area, form")].map(link => link.href)).toEqual(["https://guide.example/1f"]);
});

it("shows hostile text as text and loads nothing", () => {
  const name = "</script><script>window.injected = 1</script><!--<script>";
  const latin = "<img src=x onerror=\"window.injected = 2\">";
  const { out } = build([entry({ station: "\"><b>駅</b>", store: "'&lt;店", buildingId: "<i>bldg</i>" })], {
    "a.tsv": tsv(row("<u>1F</u>", name, { latin, category: "$& ${x} \\u003c" })),
  });
  const { window, document, names, results, control } = open(out);
  expect(window.injected).toBeUndefined();
  expect(names()).toEqual([name]);
  for (const text of ["\"><b>駅</b>", "'&lt;店", "<i>bldg</i>", "<u>1F</u>", latin, "$& ${x} \\u003c"]) expect(results()[0].textContent).toContain(text);
  expect(control("station").options[1].text).toBe("\"><b>駅</b>");
  expect(document.querySelectorAll("img, b, i, u, iframe, script[src], link[rel=stylesheet]")).toHaveLength(0);
  expect(document.querySelectorAll("script")).toHaveLength(2);
  expect(document.querySelector("meta[http-equiv=Content-Security-Policy]").content).toContain("default-src 'none'");
});

it("pages through 7,000 records", () => {
  const { out } = build([entry()], {
    "a.tsv": tsv(...Array.from({ length: 7000 }, (_, i) => row(`${i % 9 + 1}F`, `見本店${i}`))),
  });
  const { results, search, control } = open(out);
  expect(results()).toHaveLength(50);
  control("more").click();
  expect(results()).toHaveLength(100);
  search("見本店699");
  expect(results()).toHaveLength(11);
  expect(control("more").hidden).toBe(true);
}, 20_000);

it.each([
  ["renamed columns", { "a.tsv": tsv(row("1F", "見本堂")).replace("name_ja", "name") }, "a.tsv:1"],
  ["an empty file", { "a.tsv": "" }, "a.tsv:1"],
  ["a missing column", { "a.tsv": tsv(row("1F", "見本堂"), "1F\t見本堂\thttps://guide.example/1f\t2026-12-01") }, "a.tsv:3"],
  ["a blank floor", { "a.tsv": tsv(row("1F", "見本堂"), row(" ", "見本堂")) }, "a.tsv:3"],
  ["a blank name", { "a.tsv": tsv(row("1F", "", { latin: "MIHONDO" })) }, "a.tsv:2"],
  ["a source on another protocol", { "a.tsv": tsv(row("1F", "見本堂", { url: "ftp://guide.example/1f" })) }, "a.tsv:2"],
  ["a script as a source", { "a.tsv": tsv(row("1F", "見本堂", { url: "javascript:alert('https://guide.example')" })) }, "a.tsv:2"],
  ["an https source with a sign-in", { "a.tsv": tsv(row("1F", "見本堂", { url: "https://user:secret@guide.example/1f" })) }, "a.tsv:2"],
  ["an http source with a sign-in", { "a.tsv": tsv(row("1F", "見本堂", { url: "http://user@guide.example/1f" })) }, "a.tsv:2"],
  ["an http source without a host", { "a.tsv": tsv(row("1F", "見本堂", { url: "http:///1f" })) }, "a.tsv:2"],
  ["an undated http source", { "a.tsv": tsv(row("1F", "見本堂", { url: "http://guide.example/1f", fetched: "" })) }, "a.tsv:2"],
  ["a malformed address", { "a.tsv": tsv(row("1F", "見本堂", { url: "https:/guide.example/1f" })) }, "a.tsv:2"],
  ["a source that is no address", { "a.tsv": tsv(row("1F", "見本堂", { url: "館内案内" })) }, "a.tsv:2"],
  ["an undated row", { "a.tsv": tsv(row("1F", "見本堂", { fetched: "" })) }, "a.tsv:2"],
  ["an impossible date", { "a.tsv": tsv(row("1F", "見本堂", { fetched: "2026-02-30" })) }, "a.tsv:2"],
  ["a read time outside JST", { "a.tsv": tsv(row("1F", "見本堂", { fetched: "2026-12-01T20:00:00Z" })) }, "a.tsv:2"],
  ["text that is not UTF-8", { "a.tsv": Buffer.concat([Buffer.from(HEADER + "\n1F\t"), Buffer.from([0x8c, 0xa9, 0x96, 0x7b])]) }, "a.tsv"],
  ["a missing file", {}, "a.tsv"],
])("publishes nothing for %s", (_, files, where) => {
  const { status, stderr, out } = build([entry({ store: "先に読む店", file: "good.tsv" }), entry()], { "good.tsv": tsv(row("1F", "見本堂")), ...files });
  expect(status).toBe(1);
  expect(stderr).toMatch(new RegExp(`^${where}: `, "m"));
  expect(existsSync(out)).toBe(false);
});

it.each([
  ["no stores", []],
  ["an unknown source tier", [entry({ sourceTier: "X" })]],
  ["an unrecorded building left out", [entry({ buildingId: undefined })]],
  ["a store without a name", [entry({ store: "" })]],
])("publishes nothing for a manifest with %s", (_, manifest) => {
  const { status, stderr, out } = build(manifest, { "a.tsv": tsv(row("1F", "見本堂")) });
  expect(status).toBe(1);
  expect(stderr).toMatch(/^manifest/m);
  expect(existsSync(out)).toBe(false);
});

it.each([
  ["PARCO and P'PARCO in one table", [entry()], {
    "a.tsv": tsv(row("1F", "見本堂", MAIN), row("1F", "模型屋", PPARCO), row("2F", "模型屋", PPARCO)),
  }, "a.tsv:3", "a.tsv:2"],
  ["a PARCO shop page without ft in a P'PARCO table", [entry()], {
    "a.tsv": tsv(row("1F", "模型屋", PPARCO), row("B2F", "見本堂", SHOP_PAGE)),
  }, "a.tsv:3", "a.tsv:2"],
  ["PARCO and P'PARCO tables for one store", [entry(), entry({ file: "b.tsv" })], {
    "a.tsv": tsv(row("1F", "見本堂", MAIN)),
    "b.tsv": tsv(row("1F", "模型屋", PPARCO)),
  }, "b.tsv:2", "a.tsv:2"],
  ["PARCO and P'PARCO stores on one building ID", [
    entry({ buildingId: "bldg-0001" }),
    entry({ store: "白紙ビル", buildingId: "bldg-0001", file: "b.tsv" }),
  ], {
    "a.tsv": tsv(row("1F", "見本堂", MAIN)),
    "b.tsv": tsv(row("1F", "模型屋", PPARCO)),
  }, "b.tsv:2", "a.tsv:2"],
  ["南館 floors in the table of another building", [entry()], {
    "a.tsv": tsv(row("12F", "見本堂"), row("南館 1F～5F", "模型屋", TENANT_PAGE)),
  }, "a.tsv:3", "a.tsv:2"],
])("publishes nothing for %s", (_, manifest, files, where, other) => {
  const { status, stderr, out } = build(manifest, files);
  expect(status).toBe(1);
  expect(stderr).toMatch(new RegExp(`^${where}: .*${other} .*Split by verified building`, "m"));
  expect(stderr).toContain("problems found: 1\n");
  expect(existsSync(out)).toBe(false);
});

it.each([
  ["another station", "a.tsv", { station: "見本駅" }],
  ["another store by another path", "./a.tsv", { store: "白紙ビル" }],
  ["another building by a symbolic link", "symbolic.tsv", { buildingId: "bldg-0002" }],
  ["an unrecorded building by a hard link", "hard.tsv", { buildingId: null }],
])("publishes nothing when one TSV is listed again for %s", (_, file, other) => {
  const listing = tsv(row("1F", "見本堂"));
  writeFileSync(join(work, "a.tsv"), listing);
  symlinkSync("a.tsv", join(work, "symbolic.tsv"));
  linkSync(join(work, "a.tsv"), join(work, "hard.tsv"));
  const { status, stderr, out } = build([entry({ buildingId: "bldg-0001" }), entry({ buildingId: "bldg-0001", file, ...other })], { "a.tsv": listing });
  expect(status).toBe(1);
  expect(stderr).toMatch(/^manifest\[1\]: .*same file as.*manifest\[0\].*Split by verified building/m);
  expect(existsSync(out)).toBe(false);
});

it("keeps tables that are split by building and reads no other field as a building", () => {
  const { status, stderr, out } = build([
    entry({ store: "模型モール", buildingId: "bldg-0001", file: "main.tsv" }),
    entry({ store: "模型モール", buildingId: "bldg-0002", file: "second.tsv" }),
    entry({ station: "見本駅", file: "tower.tsv" }),
    entry({ station: "見本駅", store: "架空百貨店 南館", file: "south.tsv" }),
    entry({ station: "見本駅", store: "白紙ビル", file: "areas.tsv" }),
    entry({ station: "見本駅", store: "白紙ビル", file: "areas.tsv", sourceTier: "P" }),
  ], {
    "main.tsv": tsv(row("1F", "見本堂", MAIN), row("B2F", "期間限定店", SHOP_PAGE)),
    "second.tsv": tsv(row("1F", "見本堂", PPARCO), row("2F", "模型屋", TENANT_PAGE)),
    "tower.tsv": tsv(row("1階", "見本堂"), row("12F", "模型屋", TENANT_PAGE)),
    "south.tsv": tsv(row("南館 1F～5F", "見本堂"), row("南館 6F", "模型屋", TENANT_PAGE)),
    "areas.tsv": tsv(
      row("1F", "見本堂", { url: "https://guide.example/?area=area01&floor=1f&ft=type1" }),
      row("エキソト", "模型屋", { url: "https://guide.example/?area=area02&floor=101f&ft=type2" }),
    ),
  });
  expect({ status, stderr }).toEqual({ status: 0, stderr: "" });
  expect(JSON.parse(readFileSync(join(out, "directory.json"), "utf8")).stores).toEqual([
    { station: "試験駅", store: "模型モール", buildingId: "bldg-0001", records: 2 },
    { station: "試験駅", store: "模型モール", buildingId: "bldg-0002", records: 2 },
    { station: "見本駅", store: "架空百貨店", buildingId: null, records: 2 },
    { station: "見本駅", store: "架空百貨店 南館", buildingId: null, records: 2 },
    { station: "見本駅", store: "白紙ビル", buildingId: null, records: 2 },
  ]);
});

it("writes only to a new folder outside Git", () => {
  const files = { "a.tsv": tsv(row("1F", "見本堂")) };
  mkdirSync(join(work, "repo/.git"), { recursive: true });
  mkdirSync(join(work, "repo/public"));
  symlinkSync(join(work, "repo/public"), join(work, "link"));
  for (const out of [join(work, "repo/public/out"), join(work, "link/out")]) {
    const { status, stderr } = build([entry()], files, out);
    expect({ status, stderr }).toEqual({ status: 1, stderr: expect.stringContaining("Git") });
  }
  expect(readdirSync(join(work, "repo/public"))).toEqual([]);

  mkdirSync(join(work, "taken"));
  writeFileSync(join(work, "taken/index.html"), "kept");
  const { status, stderr } = build([entry()], files, join(work, "taken"));
  expect({ status, stderr }).toEqual({ status: 1, stderr: expect.stringContaining("already exists") });
  expect(readFileSync(join(work, "taken/index.html"), "utf8")).toBe("kept");
});

// The second id needs every kind of escaping a link can need.
const [TOWER, SHARED] = ["bldg_1", "bldg_甲.2/+ %#&"];
const STATION_A = { station: "試験駅", id: "test-a", dir: "a-x1" };
const STATION_B = { station: "見本駅", id: "test-b", dir: "nested/b-x2" };
const modelLinks = node => [...node.querySelectorAll("a")].map(link => link.getAttribute("href")).filter(href => !href.startsWith("https:"));

it("collects the station models and links a listing only to its own measured building", () => {
  const pages = {
    "stations/test-a/index.html": model(STATION_A.dir, "test-a", [TOWER, SHARED, "bldg_unlisted"]),
    "stations/test-b/index.html": model(STATION_B.dir, "test-b", ["bldg_3"]),
    "train/index.html": put("rolling/stock.html", "<!doctype html><title>架空の列車</title>"),
  };
  const listings = [
    ["試験駅", "架空百貨店", TOWER, "stations/test-a/index.html#building=bldg_1"],
    // Two facilities in one building lead to the same shell.
    ["試験駅", "模型モール", SHARED, `stations/test-a/index.html#building=${encodeURIComponent(SHARED)}`],
    ["試験駅", "駅上食堂街", SHARED, `stations/test-a/index.html#building=${encodeURIComponent(SHARED)}`],
    ["試験駅", "未記録館", null],
    ["試験駅", "殻なし館", "bldg_"],
    ["試験駅", "他駅の建物", "bldg_3"],
    ["見本駅", "別館", "bldg_3", "stations/test-b/index.html#building=bldg_3"],
    ["見本駅", "他駅の建物", TOWER],
    ["模型のない駅", "本館", TOWER],
  ];
  const manifest = listings.map(([station, store, buildingId], i) => entry({ station, store, buildingId, file: `${i}.tsv` }));
  const files = Object.fromEntries(listings.map(([, store], i) => [`${i}.tsv`, tsv(row("1F", `${store}の店`))]));
  const { status, stderr, out } = build(manifest, files, undefined, { stations: [STATION_A, STATION_B], train: "rolling/stock.html" });
  expect({ status, stderr }).toEqual({ status: 0, stderr: "" });

  const { document, results } = open(out);
  expect(results().map(modelLinks)).toEqual(listings.map(([, , , href]) => href ? [href] : []));
  for (const [i, [, , buildingId, href]] of listings.entries()) {
    if (!href) continue;
    expect(results()[i].textContent).toMatch(/外觀參考，不是門口、路線或店面位置/);
    expect(new URLSearchParams(href.split("#")[1]).get("building")).toBe(buildingId);
  }
  // The general links name a station or the train and never a building or a store.
  const general = [...document.querySelectorAll("nav a")];
  expect(general.map(link => link.getAttribute("href"))).toEqual(Object.keys(pages));
  expect(general.map(link => link.textContent)).toEqual([expect.stringContaining("試験駅"), expect.stringContaining("見本駅"), expect.stringContaining("列車")]);
  expect(document.querySelector("nav").textContent).toMatch(/不標示.*店家的位置/);

  // Nothing but the named pages is copied, byte for byte, and the page tells nothing about where they came from.
  const written = readdirSync(out, { recursive: true, withFileTypes: true });
  expect(written.filter(item => item.isFile()).map(item => join(item.parentPath, item.name)).sort())
    .toEqual(["directory.json", "index.html", ...Object.keys(pages)].map(name => join(out, name)));
  for (const item of written) expect(statSync(join(item.parentPath, item.name)).mode & 0o777).toBe(item.isFile() ? 0o600 : 0o700);
  for (const [name, source] of Object.entries(pages)) expect(readFileSync(join(out, name)).equals(readFileSync(source))).toBe(true);
  const html = readFileSync(join(out, "index.html"), "utf8");
  for (const hidden of [work, STATION_A.dir, STATION_B.dir, "rolling", "stock.html", "bldg_unlisted"]) expect(html).not.toContain(hidden);

  // Without the third argument the same manifest gives the same data and no trace of a model.
  const plain = build(manifest, files, join(work, "plain"));
  expect({ status: plain.status, stderr: plain.stderr }).toEqual({ status: 0, stderr: "" });
  expect(readdirSync(plain.out).sort()).toEqual(["directory.json", "index.html"]);
  expect(readFileSync(join(plain.out, "directory.json"), "utf8")).toBe(readFileSync(join(out, "directory.json"), "utf8"));
  const alone = open(plain.out);
  expect(alone.names()).toHaveLength(listings.length);
  expect(alone.document.querySelector("nav")).toBeNull();
  expect(modelLinks(alone.document)).toEqual([]);
});

it("offers no train when the collection has none, and keeps the filters for the way back from a model", () => {
  model(STATION_A.dir, "test-a", [TOWER]);
  const { status, stderr, out } = build([
    entry({ buildingId: TOWER }),
    entry({ store: "模型モール", buildingId: TOWER, file: "b.tsv" }),
  ], { "a.tsv": tsv(row("1F", "見本堂")), "b.tsv": tsv(row("2F", "見本堂"), row("3F", "ダミー書房")) }, undefined, { stations: [STATION_A] });
  expect({ status, stderr }).toEqual({ status: 0, stderr: "" });
  expect(readdirSync(out).sort()).toEqual(["directory.json", "index.html", "stations"]);

  const page = open(out);
  expect(modelLinks(page.document.querySelector("nav"))).toEqual(["stations/test-a/index.html"]);
  page.pick("station", "試験駅");
  page.pick("store", "模型モール");
  page.search("見本堂");
  expect(page.results().map(result => result.querySelector(".floor").textContent)).toEqual(["2F"]);
  page.document.addEventListener("click", event => event.preventDefault());
  page.results()[0].querySelector("a[href^=stations]").click();

  const back = open(out, page.window.history.state);
  expect(["search", "station", "store"].map(id => back.control(id).value)).toEqual(["search", "station", "store"].map(id => page.control(id).value));
  expect(back.results().map(result => result.querySelector(".floor").textContent)).toEqual(["2F"]);
});

it.each([
  ["no stations", "at least one", { stations: [] }],
  ["a station the directory does not have", "stations[0]: the manifest has no station", { stations: [{ ...STATION_A, station: "無い駅" }] }],
  ["an id that climbs out of the output", "id must be", { stations: [{ ...STATION_A, id: "../test-a" }] }, { stationId: "../test-a" }, { id: "../test-a" }],
  ["an id in upper case", "id must be", { stations: [{ ...STATION_A, id: "Test-A" }] }, { stationId: "Test-A" }, { id: "Test-A" }],
  ["one station with two models", "stations[1]: \"試験駅\" or its id test-b is listed before", { stations: [STATION_A, { ...STATION_B, station: STATION_A.station }] }],
  ["one model for two stations", "stations[1]: \"見本駅\" or its id test-a is listed before", { stations: [STATION_A, { ...STATION_A, station: STATION_B.station }] }],
  ["a folder outside the collection", "outside the folder", { stations: [{ ...STATION_A, dir: "../outside" }] }],
  ["a link that leaves the collection", "outside the folder", { stations: [{ ...STATION_A, dir: "link" }] }],
  ["a folder that is not there", "ENOENT", { stations: [{ ...STATION_A, dir: "none" }] }],
  ["a train outside the collection", "train: ../outside/index.html is outside the folder", { stations: [STATION_A], train: "../outside/index.html" }],
  ["a train that is not there", "train: ENOENT", { stations: [STATION_A], train: "none/index.html" }],
  ["a blank train", "train: EISDIR", { stations: [STATION_A], train: "" }],
  ["shells of another station", "not made for test-a", undefined, { stationId: "test-b" }],
  ["shells of another schema", "not made for test-a", undefined, { schema: "gteki.station-shells/2" }],
  ["shells offered for routing", "NOT_FOR_ROUTING", undefined, { navigation_use: "ROUTING" }],
  ["shells said to be verified", "UNVERIFIED", undefined, { geometry_status: "VERIFIED" }],
  ["shells that are not the listed file", "shells.glb SHA-256", undefined, { model: { file: "shells.glb", sha256: sha256("older") } }],
  ["a listed building without a solid", "building list differ", undefined, { buildings: [{ id: TOWER }, { id: SHARED }] }],
  ["a building listed twice", "building list differ", undefined, { buildings: [{ id: TOWER }, { id: TOWER }] }],
  ["a page of another station", "not built from these shells", undefined, {}, { id: "test-b" }],
  ["a page of another station model", "not built from these shells", undefined, {}, { data: Buffer.from("older").toString("base64") }],
  ["a page of other shells", "not built from these shells", undefined, {}, { shells: { data: glb([SHARED]).toString("base64") } }],
  ["a page without shells", "not built from these shells", undefined, {}, { shells: undefined }],
  ["a page that cannot open at a building", "cannot open at a building", undefined, {}, {}, "/* built before building links */"],
])("publishes nothing for a collection with %s", (_, reason, collection = { stations: [STATION_A] }, shells, page, script) => {
  model(STATION_A.dir, "test-a", [TOWER], { shells, page, script });
  model(STATION_B.dir, "test-b", ["bldg_3"]);
  model("../outside", "test-a", [TOWER]);
  symlinkSync(join(work, "outside"), join(work, "models/link"));
  const manifest = [entry({ buildingId: TOWER }), entry({ station: STATION_B.station, buildingId: "bldg_3", file: "b.tsv" })];
  const listing = tsv(row("1F", "見本堂"));
  const { status, stderr, out } = build(manifest, { "a.tsv": listing, "b.tsv": listing }, undefined, collection);
  expect({ status, stderr }).toEqual({ status: 1, stderr: expect.stringMatching(/^collection: /) });
  expect(stderr).toContain(reason);
  expect(existsSync(out)).toBe(false);
});
