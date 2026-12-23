// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
//
// A private reference model of one formation of a train, as an offline page, a GLB and a receipt:
//   node apps/web/tools/train-formation.mjs <definition.json> <formation-id> <new-private-dir-outside-git>
//
// The definition stays outside this repository. It is { schema: "gteki.train-definition/1", title, sources, facts,
// drawn, look, formations }:
//   sources     [{ credit, url (https), locator, checked: "YYYY-MM-DD HH:MM JST", tier: "P" }]
//   facts       { <dimension>: { value, unit, source: <index in sources>, printed: <as the source prints it> } }
//   drawn       { <dimension>: { value, unit, why: <why no published value is used> } }
//   look        { body, band, face: "#RRGGBB", cab: "split" | "panoramic" | "gangway" }
//   formations  { <id>: { cars: { value, source }, collection: { value: "third-rail" | "overhead", source }, pantographCars: null } }
// Every dimension below is given once, in facts or in drawn. Anything wrong stops the run before it writes.
// The train stands on a straight track of its own and belongs to no station, as in yamanote-formation.mjs.
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { drawTrain, formationPage, MASK, packTrain, PAINT, privateDir, writeFormation } from "./train-formation-kit.mjs";

/** What a definition has to give, and the values the drawn parts can follow. */
const DIMENSIONS = {
  gauge: { unit: "m", from: 1, to: 1.5, meaning: "Between the inner faces of the rails", ja: "軌間（レールの内側）" },
  pitch: { unit: "m", from: 14, to: 21, meaning: "Nominal length of one coupled car, used as the pitch", ja: "1両の公称長" },
  width: { unit: "m", from: 2.45, to: 3, meaning: "Body width", ja: "車体幅" },
  doors: { unit: "count", from: 1, to: 6, meaning: "Passenger doorways on each side of a car", ja: "片側のドア数" },
  bodyLength: { unit: "m", from: 13, to: 21, meaning: "Length of the body shell alone, the same for cab and intermediate cars", ja: "車体長" },
};
const COLLECTION = {
  "third-rail": {
    ja: "第三軌条", missing: "集電靴と第三軌条（位置が定義にないため）",
    omitted: "Collector shoes and the third rail: the definition does not say where they are.",
  },
  overhead: {
    ja: "架空電車線", missing: "パンタグラフと架線（どの車両にあるかが定義にないため）",
    omitted: "Pantographs and the overhead line: the definition does not say which cars carry pantographs.",
  },
};
const mirrored = (areas) => areas.flatMap(([z0, z1, ...heights]) => [[-z1, -z0, ...heights], [z0, z1, ...heights]]);
/** Three plain cab ends, copied from no real train. drawTrain says what the numbers are. */
const CABS = {
  // Two windscreens with a pillar between them, on a nearly square end.
  split: {
    nose: { inset: 0.12, depth: 0.12 }, rake: 0,
    screens: mirrored([[0.12, 1.08, 1.98, 2.9]]),
    plates: mirrored([[0.07, 1.18, 1.88, 3]]).map((area) => ["black", area, 0.1, MASK]),
    headlamps: mirrored([[0.72, 1.12, 1.24, 1.42]]), taillamps: mirrored([[0.48, 0.66, 1.24, 1.42]]),
  },
  // One wide windscreen on a rounded end that leans back.
  panoramic: {
    nose: { inset: 0.25, depth: 0.5 }, rake: 0.1,
    screens: [[-1.1, 1.1, 1.96, 3]],
    plates: [["black", [-1.18, 1.18, 1.85, 3.1], 0.14, MASK], ["face", [-1.18, 1.18, 0.95, 1.2], 0.06, MASK]],
    headlamps: mirrored([[0.62, 1.12, 1.32, 1.4]]), taillamps: mirrored([[0.36, 0.56, 1.32, 1.4]]),
  },
  // A flat end with a door in the middle.
  gangway: {
    nose: { inset: 0.08, depth: 0.08 }, rake: 0,
    screens: [...mirrored([[0.62, 1.14, 1.98, 2.9]]), [-0.27, 0.27, 1.98, 2.86]],
    plates: [
      ...mirrored([[0.54, 1.24, 1.88, 3]]).map((area) => ["black", area, 0.08, MASK]),
      ["rubber", [-0.47, 0.47, 1, 3.1], 0.05, 0.008], ["face", [-0.4, 0.4, 1.07, 3.03], 0.04, MASK],
    ],
    headlamps: mirrored([[0.78, 1.18, 1.24, 1.42]]), taillamps: mirrored([[0.56, 0.72, 1.24, 1.42]]),
  },
};
/** Heights of the coloured bands: under the windows and over the doors. */
const BANDS = [[1.55, 1.8], [3.04, 3.1]];

/** The definition written in `json`, or the first thing that is wrong with it or with its formation `id`. */
function readDefinition(json, id) {
  const { schema, title, sources = [], facts = {}, drawn = {}, look = {}, formations = {} } = JSON.parse(json);
  const check = (ok, problem) => { if (!ok) throw new Error(`Definition refused: ${problem}`); };
  const text = (value) => typeof value === "string" && value.trim() !== "";
  const sourced = (at, given) => check(Number.isInteger(given.source) && sources[given.source], `${at}.source must be the index of a source`);

  check(schema === "gteki.train-definition/1", 'schema must be "gteki.train-definition/1"');
  check(text(title), "title must be text");
  sources.forEach(({ credit, url, locator, checked, tier }, i) => {
    check(text(credit) && text(locator), `sources[${i}] needs a credit and a locator`);
    check(text(url) && url.startsWith("https://") && URL.canParse(url), `sources[${i}].url must be an https address`);
    check(/^\d{4}-\d\d-\d\d \d\d:\d\d JST$/.test(checked), `sources[${i}].checked must be written as YYYY-MM-DD HH:MM JST`);
    check(tier === "P", `sources[${i}].tier must be "P"`);
  });

  for (const [name, group] of Object.entries({ facts, drawn })) for (const key of Object.keys(group)) {
    check(Object.hasOwn(DIMENSIONS, key), `${name}.${key} is not a dimension`);
  }
  for (const [key, { unit, from, to }] of Object.entries(DIMENSIONS)) {
    // Of a key written twice in one group JSON.parse keeps the last, so the text itself is counted as well.
    const once = [...json.matchAll(new RegExp(`"${key}"\\s*:`, "g"))].length < 2;
    check(once && Object.hasOwn(facts, key) !== Object.hasOwn(drawn, key), `${key} must be in facts or in drawn, and only once`);
    const printed = Object.hasOwn(facts, key), at = `${printed ? "facts" : "drawn"}.${key}`, given = facts[key] ?? drawn[key];
    check(given.unit === unit, `${at}.unit must be "${unit}"`);
    check(Number.isFinite(given.value) && given.value >= from && given.value <= to && (unit === "m" || Number.isInteger(given.value)),
      `${at}.value must be a number from ${from} to ${to}`);
    if (printed) sourced(at, given);
    check(text(printed ? given.printed : given.why), `${at}.${printed ? "printed" : "why"} must be text`);
  }

  for (const part of ["body", "band", "face"]) check(/^#[0-9a-f]{6}$/i.test(look[part]), `look.${part} must be a colour such as #1a2b3c`);
  check(Object.hasOwn(CABS, look.cab), `look.cab must be one of ${Object.keys(CABS).join(", ")}`);

  check(Object.hasOwn(formations, id), `no formation "${id}", only ${Object.keys(formations).map((name) => `"${name}"`).join(", ")}`);
  const { cars, collection, pantographCars } = formations[id], at = `formations.${id}`;
  check(Number.isInteger(cars?.value) && cars.value >= 2 && cars.value <= 16, `${at}.cars.value must be a whole number from 2 to 16`);
  sourced(`${at}.cars`, cars);
  check(Object.hasOwn(COLLECTION, collection?.value), `${at}.collection.value must be one of ${Object.keys(COLLECTION).join(", ")}`);
  sourced(`${at}.collection`, collection);
  check(pantographCars === null, `${at}.pantographCars must be null: numbered pantographs are not drawn yet`);
  return { schema, title, sources, facts, drawn, look, formation: { id, cars, collection, pantographCars } };
}

const [, , file, id, target] = process.argv;
if (!target) {
  console.error("Usage: node apps/web/tools/train-formation.mjs <definition.json> <formation-id> <new-private-dir-outside-git>");
  process.exit(2);
}
const dir = await privateDir(target);
const json = await readFile(file, "utf8");
const { schema, title, sources, facts, drawn, look, formation } = readDefinition(json, id);
const { cars, collection } = formation, supply = COLLECTION[collection.value];
const { gauge, pitch, width, doors, bodyLength } = Object.fromEntries(Object.entries({ ...facts, ...drawn }).map(([key, { value }]) => [key, value]));
const known = (key) => Object.hasOwn(facts, key);
const train = drawTrain({
  gauge, pitch, width, doors, cars: cars.value, carLength: bodyLength, cabLength: bodyLength,
  paints: Object.fromEntries(["body", "band", "face"].map((part) => [part, { ...PAINT.steel, color: look[part] }])),
  face: CABS[look.cab], body: "body", leaf: "body", front: "face", bands: BANDS, sills: true,
});

const { heights, bogies, doorways, windows, roof, cab, standing, track } = train.notes;
const listed = (group) => Object.keys(DIMENSIONS).filter((key) => Object.hasOwn(group, key))
  .map((key) => ({ id: key, meaning: DIMENSIONS[key].meaning, ...group[key] }));
const statement = {
  navigation_use: "NOT_FOR_ROUTING", geometry_status: "REFERENCE_SCALE_ILLUSTRATIVE_DETAIL", distribution: "PRIVATE",
  formation, published: listed(facts), drawn: listed(drawn),
  assumptions: [
    heights, bogies, `Doorways are illustrative${known("doors") ? " apart from their number" : ", as is their number"}: ${doorways} Their sills are illustrative too.`,
    windows, roof,
    `${cab} Its shape is the plain "${look.cab}" one of three, not that of the real train.`, standing,
    "Cab cars and intermediate cars have the same body length, and all intermediate cars share one shell.",
    "Colours and the bands are illustrative.", track,
  ],
  omitted: [
    supply.omitted, "Seats, handrails and other interior fittings.", "Logos, car numbers, route signs and advertising.",
    "Any station, platform, stopping position, direction of travel or service.",
  ],
  limitations: [
    "Private use only: the sources are tier P. Do not publish or pass on this model, its page or this receipt.",
    "A reference for scale, not a survey. Do not use it for routes, boarding positions or clearances.",
  ],
  sources,
};
const { glb, ...measured } = await packTrain(train, {
  name: title, statement,
  copyright: "Private reference scale model with illustrative detail, NOT_FOR_ROUTING, not for distribution. Sources and assumptions: scene extras.",
});
const exact = known("pitch") && known("bodyLength"), { nominal, bodyEnvelope } = measured.lengths;
const receipt = {
  schema: "gteki.train-formation/1", title, definition: { schema, sha256: createHash("sha256").update(json).digest("hex") },
  ...statement, ...measured,
  lengths: {
    nominal, bodyEnvelope,
    basis: {
      nominal: `${known("pitch") ? "Published" : "Approximate, from a drawn"} nominal car length times the published number of cars`,
      bodyEnvelope: `${exact ? "From published lengths" : "Approximate, from a drawn length"}: from the first body to the end of the last`,
    },
  },
};

const mark = (key) => (known(key) ? "公表値" : "図示用"), from = ({ source }) => `出典${source + 1}`;
const size = (key, value) => `${value}${DIMENSIONS[key].unit === "m" ? " m" : "か所"}`;
const names = (group) => listed(group).map((entry) => DIMENSIONS[entry.id].ja);
const words = {
  label: `${title} ${cars.value}両編成の立体図。ドラッグで回転、二本指または右ドラッグで移動、ホイールまたはピンチで拡大縮小`,
  heading: title,
  note: `私的利用に限る縮尺の参考モデルです。${names(facts).length ? `公表値は${names(facts).join("、")}だけです。` : ""}${
    [...names(drawn), "高さ", "台車", "ドアと窓の位置", "屋根", "先頭部", "塗装"].join("、")}は図示用です。駅での停車位置や経路案内には使えません。`,
  rows: [
    ["編成", `${id}・${cars.value}両（${from(cars)}）`],
    ["集電方式", `${supply.ja}（${from(collection)}）`],
    ...Object.entries(DIMENSIONS).map(([key, { ja }]) => [ja, known(key)
      ? `${size(key, facts[key].value)}・公表値（原文「${facts[key].printed}」、${from(facts[key])}）`
      : `${size(key, drawn[key].value)}・図示用の概算（${drawn[key].why}）`]),
    ["計算値", `編成の公称長 ${nominal} m（1両の公称長 × 両数）、車体の端から端まで ${bodyEnvelope} m${exact ? "" : "（概算）"}`],
    ["図示用", "レール上面からの高さ、台車と車輪、ドアと窓の位置と大きさ、ドアの踏み板、屋根と床下の機器、先頭部の形、車両の間隔、線路、塗装。車体長は先頭車も中間車も同じとしています。"],
    ["省略", `${supply.missing}、車内、ロゴ・番号・表示`],
    ...sources.map(({ credit, locator, checked }, i) => [`出典${i + 1}`, `${credit}、${locator}、${checked} 確認（私的利用のみ）`]),
  ],
  captions: [
    `公称長 ${nominal} m（${mark("pitch")}から計算）・車体の端から端まで ${bodyEnvelope} m${exact ? "" : "（概算）"}・${supply.ja}`,
    ...measured.cars.map(({ type }) =>
      `${type === "cab" ? "先頭車" : "中間車"}・車体長 ${bodyLength} m（${mark("bodyLength")}）・片側${doors}ドア（${mark("doors")}）`),
  ],
};
await writeFormation(dir, { glb, receipt, html: await formationPage({ title: `${title} 参考モデル`, receipt, glb, words }) });
