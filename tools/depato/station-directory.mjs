// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
//
// Private offline directory of what each store's own floor guide lists, for finding a listing and
// checking it against the source building shell.
//
//   node tools/depato/station-directory.mjs <manifest.json> <new-output-dir> [collection.json]
//
// The manifest is an array of { station, store, buildingId, file, sourceTier }. Station and store are
// display names, buildingId is the recorded source building or null, file is a depato-tenants TSV
// relative to the manifest, and sourceTier is "S" or "P". The output is a new folder outside Git
// with index.html (standalone, no network) and directory.json. Station data is never changed.
//
// Each file lists one verified building, because all of its rows go to the entry's building. Split a
// table that covers several buildings first, into one TSV and one entry per building. Two depato-tenants
// tables need this, by the marks import-tenants.mjs reads:
//   ikebukuro-parco.tsv       PARCO guide rows with ft=type2 are P'PARCO, its other rows PARCO main
//   takashimaya-shinjuku.tsv  floors starting with "南館 " are the south building, the others the main one
// Either pair in one building stops the run, and so does one TSV, under any path or link, listed for two
// buildings. Nothing else in a row is read as a building, so no other mix or wrong buildingId is noticed.
//
// A record is one name_ja on one floor_label of one building, exactly as the guide writes them.
// Repeated rows become one record with every source, read date, Latin name and category. The same
// name on another floor or in another building stays separate. Rows marked [kind=brand] are left out
// and zone_text is never written. A record is a directory entry, not a verified shop, and says
// nothing about position, doors, routes or opening.
//
// An https source is a link. An http source is historical provenance: directory.json keeps its
// address unchanged and the page names only its host, with a warning. It is never linked, fetched or
// upgraded to https.
//
// The optional collection adds offline 3D pages: { "stations": [{ station, id, dir }], "train": "page.html" }.
// Station is a station of the manifest, id its stationId in shells.json, and dir holds shells.json,
// shells.glb and the index.html that apps/web/tools/station-view-build.mjs made from them. Paths are
// relative to the collection file and stay inside its folder. Only the pages are copied, to
// stations/<id>/index.html and train/index.html. A listing links to a building when its own station's
// shells hold exactly that buildingId. The link shows the outside of the building, never a shop.
//
// Every problem in a listing is reported as file:line. Any problem, also in the collection, stops the run
// before anything is written.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { isDeepStrictEqual } from "node:util";

const HEADER = "floor_label\tname_ja\tname_latin\tcategory\tzone_text\tsource_url\tfetched_jst";
const NOTICE = "只供本機私人查閱，請勿公開。店名、樓層與分類照各館公布的網頁抄錄，未經現場查證，來源與讀取日列在每筆紀錄下。"
  + "紀錄不表示店面位置、門口、路線或營業狀況。建物 ID 指來源建物外殼，不是店面位置。不可用於導航（NOT_FOR_ROUTING）。";

const USAGE = `usage: node tools/depato/station-directory.mjs <manifest.json> <new-output-dir> [collection.json]
Each file in the manifest must list one verified building. Split a table that covers several buildings into one TSV per building first.`;
const SPLIT = "Split by verified building, with one TSV and one manifest building for each";

const filled = value => typeof value === "string" && value.trim() !== "";

/** The JST date of a read time written as a date, "date time JST" or ISO with +09:00. */
function jstDate(text) {
  const [, date, time = "00:00"] = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}(?::\d{2})?)(?: JST|\+09:00))?$/.exec(text) ?? [];
  const read = new Date(`${date}T${time}Z`);
  return !Number.isNaN(read.getTime()) && read.toISOString().startsWith(date) ? date : null;
}

/** An http or https address without a sign-in. URL parsing alone would repair a malformed "https:/host". */
const isSource = text => /^https?:\/\/[^\s\\/?#@]+(?:[/?#][^\s\\]*)?$/i.test(text) && URL.canParse(text);

function readListing(path, file, problems) {
  let text;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(readFileSync(path));
  } catch (error) {
    problems.push(`${file}: ${error.message}`);
    return [];
  }
  const [header, ...lines] = text.trimEnd().split(/\r?\n/);
  if (header !== HEADER) {
    problems.push(`${file}:1: the columns must be ${HEADER.replaceAll("\t", ", ")}`);
    return [];
  }
  return lines.flatMap((line, index) => {
    const reject = reason => {
      problems.push(`${file}:${index + 2}: ${reason}`);
      return [];
    };
    const cells = line.split("\t").map(cell => cell.trim());
    if (cells.length !== 7) return reject(`expected 7 columns, found ${cells.length}`);
    if (line.includes("[kind=brand]")) return [];
    const [floor_label, name_ja, name_latin, category, , source_url, fetched] = cells;
    const fetched_jst = jstDate(fetched);
    if (!floor_label || !name_ja) return reject("floor_label and name_ja must be filled");
    if (!isSource(source_url)) return reject("source_url must be a complete http or https address without a sign-in");
    if (!fetched_jst) return reject(`fetched_jst must be a JST date, found "${fetched}"`);
    return [{ at: `${file}:${index + 2}`, floor_label, name_ja, name_latin, category: category.replace("[kind=shop]", "").trim(), source_url, fetched_jst }];
  });
}

function readDirectory(manifestPath) {
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  if (!Array.isArray(manifest) || !manifest.length) throw new Error("manifest must be an array with at least one store");
  const problems = [];
  const stores = new Map();
  const records = new Map();
  const files = new Map();
  const claims = new Map();
  /** Notes the first row that puts each named part of a two-building table in one manifest building. */
  const claim = (building, part, at) => {
    if (!claims.has(building)) claims.set(building, new Map());
    if (!claims.get(building).has(part)) claims.get(building).set(part, at);
  };
  for (const [index, entry] of manifest.entries()) {
    const { station, store, buildingId, file, sourceTier } = entry ?? {};
    if (![station, store, file].every(filled) || (buildingId !== null && !filled(buildingId)) || !["S", "P"].includes(sourceTier)) {
      problems.push(`manifest[${index}]: station, store and file must be text, buildingId text or null, and sourceTier "S" or "P"`);
      continue;
    }
    const building = JSON.stringify([station, store, buildingId]);
    const path = join(dirname(manifestPath), file);
    if (existsSync(path)) {
      // Device and inode name the file itself, so links and other spellings of its path are the same TSV.
      const { dev, ino } = statSync(path, { bigint: true });
      const first = files.get(`${dev}:${ino}`) ?? { index, building };
      files.set(`${dev}:${ino}`, first);
      if (first.building !== building) {
        problems.push(`manifest[${index}]: ${file} is the same file as in manifest[${first.index}], listed there for another station, store or building. ${SPLIT}`);
        continue;
      }
    }
    if (!stores.has(building)) stores.set(building, { station, store, buildingId, records: 0 });
    for (const row of readListing(path, file, problems)) {
      const { at, floor_label, name_ja, name_latin, category, source_url, fetched_jst } = row;
      const { hostname, searchParams } = new URL(source_url);
      if (hostname === "ikebukuro.parco.jp") {
        // PARCO main and P'PARCO are separate recorded shells, so they never share a buildingId, whatever the store name.
        claim(`PARCO ${buildingId ?? building}`, searchParams.get("ft") === "type2" ? "P'PARCO (ft=type2)" : "PARCO main (not ft=type2)", at);
      }
      claim(building, floor_label.startsWith("南館 ") ? "on a 南館 floor" : "on a floor outside 南館", at);
      const key = JSON.stringify([building, floor_label, name_ja]);
      if (!records.has(key)) {
        records.set(key, { station, store, buildingId, floor_label, name_ja, latin_names: [], categories: [], sources: [] });
        stores.get(building).records++;
      }
      const { latin_names, categories, sources } = records.get(key);
      if (name_latin && !latin_names.includes(name_latin)) latin_names.push(name_latin);
      if (category && !categories.includes(category)) categories.push(category);
      if (!sources.some(s => s.source_url === source_url && s.fetched_jst === fetched_jst && s.sourceTier === sourceTier)) {
        sources.push({ source_url, fetched_jst, sourceTier });
      }
    }
  }
  for (const [[part, at], other] of [...claims.values()].map(parts => [...parts])) {
    if (other) problems.push(`${other[1]}: this row is ${other[0]}, but ${at} in the same building is ${part}. ${SPLIT}`);
  }
  if (problems.length) throw new Error(`nothing was written, problems found: ${problems.length}\n${problems.join("\n")}`);
  return { navigation_use: "NOT_FOR_ROUTING", notice: NOTICE, stores: [...stores.values()], records: [...records.values()] };
}

const check = (ok, problem) => { if (!ok) throw new Error(problem); };
/** Runs one step and names its place when it fails. */
const at = (place, step) => {
  try {
    return step();
  } catch (error) {
    throw new Error(`${place}: ${error.message}`);
  }
};
const sha256 = data => createHash("sha256").update(data).digest("hex");

/**
 * The page of each station and what the directory may link to in it. A page has to carry exactly the two
 * models its shells.json describes, or a building link could open at another building or at none.
 */
function readCollection(path, stores) {
  const { stations, train } = JSON.parse(readFileSync(path, "utf8"));
  const home = realpathSync(dirname(path));
  const read = (...names) => {
    const file = realpathSync(join(home, ...names));
    check(relative(home, file).split(sep)[0] !== "..", `${join(...names)} is outside the folder of the collection`);
    return readFileSync(file);
  };
  const pages = {};
  check(Array.isArray(stations) && stations.length, "stations must list at least one station model");
  const models = stations.map(({ station, id, dir }, index) => at(`stations[${index}]`, () => {
    check(stores.some(s => s.station === station), `the manifest has no station "${station}"`);
    check(/^[a-z0-9][a-z0-9-]*$/.test(id), `id must be lower-case letters, digits and hyphens, found "${id}"`);
    check(stations.findIndex(s => s.station === station || s.id === id) === index, `"${station}" or its id ${id} is listed before`);

    const manifest = JSON.parse(read(dir, "shells.json"));
    check(manifest.schema === "gteki.station-shells/1" && manifest.stationId === id, `shells.json was not made for ${id}`);
    check(manifest.navigation_use === "NOT_FOR_ROUTING" && manifest.geometry_status === "UNVERIFIED",
      "shells.json must say NOT_FOR_ROUTING and UNVERIFIED");
    const shells = read(dir, "shells.glb");
    check(manifest.model.file === "shells.glb" && manifest.model.sha256 === sha256(shells), "shells.glb SHA-256 mismatch");
    // The JSON chunk starts at byte 20 of a GLB, after its length at byte 12.
    const { nodes } = JSON.parse(shells.toString("utf8", 20, 20 + shells.readUInt32LE(12)));
    const buildings = manifest.buildings.map(building => building.id);
    check(buildings.length && new Set(buildings).size === buildings.length
      && isDeepStrictEqual(nodes.map(node => node.name).sort(), buildings.toSorted()), "shells.glb and the building list differ");

    const page = read(dir, "index.html");
    const html = page.toString("utf8");
    const [, payload] = /window\.STATION=(.*?);document\.title=/s.exec(html) ?? [];
    check(payload, "index.html is not a station page");
    const shown = JSON.parse(payload);
    check(shown.id === id && shown.shells?.data === shells.toString("base64")
      && sha256(Buffer.from(shown.data, "base64")) === manifest.stationSha256, "index.html was not built from these shells and their station");
    // Pages built before building links ignore the address.
    check(html.includes("hashchange"), "index.html cannot open at a building, build it again with station-view-build.mjs");

    pages[`stations/${id}/index.html`] = page;
    return { station, id, buildings: buildings.filter(b => stores.some(s => s.station === station && s.buildingId === b)) };
  }));
  if (train !== undefined) pages["train/index.html"] = at("train", () => read(train));
  return { pages, collection: { stations: models, train: train !== undefined } };
}

/** The page's own script. Listing text only becomes text and properties here, never markup. */
function browse() {
  const PAGE = 50;
  const [data, search, station, store, count, results, more] =
    ["data", "search", "station", "store", "count", "results", "more"].map(id => document.getElementById(id));
  const { stores, records, collection } = JSON.parse(data.textContent);
  const element = (tag, properties, ...children) => {
    const node = Object.assign(document.createElement(tag), properties);
    node.append(...children);
    return node;
  };
  // NFKC gives half-width kana and full-width Latin letters their usual width.
  const fold = text => text.normalize("NFKC").toLowerCase();
  const searchable = records.map(r => fold([r.station, r.store, r.name_ja, ...r.latin_names].join("\n")));
  const stations = [...new Set(stores.map(s => s.station))];
  // A store with several buildings is one choice. Each result still names its own building.
  const facilities = [];
  for (const s of stores) {
    const same = facilities.find(f => f.station === s.station && f.store === s.store);
    if (same) same.records += s.records;
    else facilities.push({ ...s });
  }

  const sourceLine = s => {
    const { protocol, hostname } = new URL(s.source_url);
    const read = ` ${s.fetched_jst} JST 讀取，來源層級 ${s.sourceTier}`;
    if (protocol !== "https:") return element("p", {}, `${hostname}${read}，`, element("strong", { textContent: "歷史來源，僅供核對" }));
    return element("p", {}, element("a", { href: s.source_url, target: "_blank", rel: "noopener noreferrer", textContent: hostname }), read);
  };
  // The browser loads this page again on the way back from a model, so the link keeps the filters.
  const modelLink = (href, textContent) => element("a", {
    className: "model", href, textContent,
    onclick: () => history.replaceState({ search: search.value, station: station.value, store: store.value }, ""),
  });
  const shellRow = r => {
    const model = collection?.stations.find(s => s.station === r.station);
    return !model?.buildings.includes(r.buildingId) ? [] : [
      element("dt", { textContent: "3D 模型" }),
      element("dd", {},
        modelLink(`stations/${model.id}/index.html#building=${encodeURIComponent(r.buildingId)}`, "標示這棟建物外殼"),
        element("p", { textContent: "外觀參考，不是門口、路線或店面位置" }))];
  };
  const card = r => element("li", {},
    element("p", { className: "floor", lang: "ja", textContent: r.floor_label }),
    element("div", {},
      element("h2", { lang: "ja", textContent: r.name_ja }),
      ...r.latin_names.filter(name => name !== r.name_ja).map(name => element("p", { className: "latin", textContent: name })),
      element("p", { textContent: `${r.station} · ${r.store}` }),
      element("dl", {},
        element("dt", { textContent: "分類" }),
        element("dd", { lang: "ja", textContent: r.categories.join("、") || "—" }),
        element("dt", { textContent: "建物 ID" }),
        element("dd", { textContent: r.buildingId ?? "未定位（沒有記錄建物 ID）" }),
        ...shellRow(r),
        element("dt", { textContent: "來源" }),
        element("dd", {}, ...r.sources.map(sourceLine)))));

  let matches = [];
  function showMore() {
    results.append(...matches.slice(results.childElementCount, results.childElementCount + PAGE).map(card));
    const left = matches.length - results.childElementCount;
    more.hidden = left === 0;
    more.textContent = `再顯示 ${Math.min(PAGE, left)} 筆（還有 ${left.toLocaleString("zh-TW")} 筆）`;
  }
  function refresh() {
    const words = fold(search.value).split(/\s+/).filter(Boolean);
    const facility = facilities[store.value];
    matches = records.filter((r, i) => (!station.value || r.station === station.value)
      && (!facility || (r.station === facility.station && r.store === facility.store))
      && words.every(word => searchable[i].includes(word)));
    count.textContent = `符合 ${matches.length.toLocaleString("zh-TW")} 筆名錄紀錄，全部共 ${records.length.toLocaleString("zh-TW")} 筆。這是名錄紀錄數，不是經查證的店家數。`
      + (facility?.records === 0 ? "這個館別的來源名錄沒有列出店名。" : "");
    results.replaceChildren();
    showMore();
  }
  function listFacilities() {
    store.replaceChildren(new Option("全部館別", ""), ...stations.filter(name => !station.value || name === station.value).map(name =>
      element("optgroup", { label: name }, ...facilities.flatMap((f, i) => f.station === name ? [new Option(`${f.store}（${f.records} 筆）`, i)] : []))));
  }

  if (collection) {
    document.querySelector(".filters").before(element("nav", {},
      element("h2", { textContent: "車站 3D 模型" }),
      element("p", { textContent: "整站的地下空間與周邊建物外殼，未經驗證，不標示任何店家的位置。" }),
      element("p", {}, ...collection.stations.map(s => modelLink(`stations/${s.id}/index.html`, `${s.station} 整站模型`))),
      ...(collection.train ? [
        element("h2", { textContent: "列車參考" }),
        element("p", { textContent: "獨立的外觀參考，不表示車站的軌道、列車或營運狀況。" }),
        element("p", {}, modelLink("train/index.html", "列車參考模型")),
      ] : [])));
  }
  station.append(...stations.map(name => new Option(name, name)));
  search.addEventListener("input", refresh);
  store.addEventListener("change", refresh);
  station.addEventListener("change", () => {
    listFacilities();
    refresh();
  });
  more.addEventListener("click", showMore);
  const kept = history.state;
  if (kept) [search.value, station.value] = [kept.search, kept.station];
  listFacilities();
  if (kept) store.value = kept.store;
  refresh();
}

// The data block has no "<", so no listing text can close it or open another element.
const page = (directory, collection) => `<!doctype html>
<html lang="zh-Hant">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<link rel="icon" href="data:,">
<title>車站百貨名錄（本機私人）</title>
<style>
:root { color-scheme: light dark; --line: #d5dae0; --dim: #56616d; --tint: #f2f5f8 }
@media (prefers-color-scheme: dark) { :root { --line: #3b424a; --dim: #a9b3bd; --tint: #22272d } }
* { box-sizing: border-box }
body { margin: 0; font: 1rem/1.6 system-ui, "PingFang TC", "Hiragino Sans", "Noto Sans TC", sans-serif }
main { max-width: 52rem; margin: auto; padding: 1.25rem 1rem 3rem; overflow-wrap: anywhere }
h1 { margin: 0 0 .75rem; font-size: 1.5rem; line-height: 1.3 }
h2 { margin: 0; font-size: 1.125rem; line-height: 1.4 }
p, dd { margin: 0 }
.notice { padding: .75rem 1rem; border-radius: .5rem; background: var(--tint) }
.filters { display: grid; gap: .75rem; margin: 1.25rem 0 }
label { display: grid; gap: .25rem; min-width: 0 }
input, select, button { width: 100%; min-height: 2.75rem; padding: .25rem .75rem; font: inherit }
ul { margin: 1rem 0; padding: 0; list-style: none }
li { display: grid; grid-template-columns: 4.5rem minmax(0, 1fr); gap: 1rem; padding: 1rem 0; border-top: 1px solid var(--line) }
.floor { font-size: 1.125rem; font-weight: 700; line-height: 1.4 }
.latin, dt { color: var(--dim) }
nav { margin: 1.25rem 0 }
.model { display: inline-flex; align-items: center; min-height: 2.75rem; margin-right: 1.25rem; font-weight: 600 }
dl { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: .125rem .75rem; margin: .5rem 0 0; font-size: .875rem }
@media (min-width: 40rem) { .filters { grid-template-columns: 2fr 1fr 1fr } }
</style>
</head>
<body>
<main>
<h1>車站百貨名錄</h1>
<p class="notice">${NOTICE}</p>
<div class="filters">
<label>搜尋<input id="search" type="search" autocomplete="off" placeholder="車站、館名、日文或拉丁文店名"></label>
<label>車站<select id="station" autocomplete="off"><option value="">全部車站</option></select></label>
<label>館別<select id="store" autocomplete="off"></select></label>
</div>
<p id="count" role="status"></p>
<ul id="results"></ul>
<button id="more" type="button"></button>
</main>
<script id="data" type="application/json">${JSON.stringify({ ...directory, collection }).replaceAll("<", "\\u003c")}</script>
<script>(${browse})()</script>
</body>
</html>
`;

function main([manifestPath, target, collectionPath, ...rest]) {
  if (!target || rest.length) throw new Error(USAGE);
  const out = resolve(target);
  if (existsSync(out)) throw new Error(`output folder already exists: ${out}`);
  for (let folder = realpathSync(dirname(out)); ; folder = dirname(folder)) {
    if (existsSync(join(folder, ".git"))) throw new Error(`output folder must be outside Git, ${folder} is a checkout`);
    if (folder === dirname(folder)) break;
  }
  const directory = readDirectory(manifestPath);
  const { pages, collection } = collectionPath === undefined ? {} : at("collection", () => readCollection(collectionPath, directory.stores));
  const files = { "directory.json": JSON.stringify(directory, null, 2) + "\n", "index.html": page(directory, collection), ...pages };
  mkdirSync(out, { mode: 0o700 });
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(dirname(join(out, name)), { recursive: true, mode: 0o700 });
    writeFileSync(join(out, name), content, { mode: 0o600 });
  }
  console.log(`${directory.records.length} directory records, ${directory.stores.length} store buildings: ${join(out, "index.html")}`);
}

try {
  main(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
