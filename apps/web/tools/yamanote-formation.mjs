// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
//
// A reference model of one whole Yamanote Line E235-0 train, as an offline page, a GLB and a receipt:
//   node apps/web/tools/yamanote-formation.mjs <new-private-dir-outside-git>
// Metres, Y up from the top of the rail, +X from car 1 to car 11, origin at the middle of the train on the track
// centreline. The train stands on a straight track of its own and belongs to no station. Only PUBLISHED comes from
// print; every other size, here and in train-formation-kit.mjs, is drawn to look right and is owned up to in the receipt.
import { drawTrain, formationPage, MASK, packTrain, privateDir, writeFormation } from "./train-formation-kit.mjs";

const SOURCES = [
  {
    credit: "JICA 報告書 12305538_02.pdf 表2.2.4", url: "https://openjicareport.jica.go.jp/pdf/12305538_02.pdf#page=16",
    checked: "2026-12-24 06:12 JST", use: "Facts only (OD-35). No text, table or drawing is copied.",
  },
  {
    credit: "J-TREC（総合車両製作所）第7号 26ページ（移転前のサイト）", url: "https://www.j-trec.co.jp/company/070/07/jtr07.pdf#page=26",
    checked: "2026-12-24 06:12 JST", use: "Facts only (OD-35). No text, table or drawing is copied.",
    note: "Archived citation: the publisher's website has moved.",
  },
];
const PUBLISHED = [
  { id: "gauge", value: 1.067, unit: "m", meaning: "Between the inner faces of the rails", source: 0 },
  { id: "bodyLengthIntermediate", value: 19.5, unit: "m", meaning: "Body length of an ordinary car", source: 0 },
  { id: "bodyLengthCab", value: 19.57, unit: "m", meaning: "Body length of each cab car", source: 0 },
  { id: "bodyWidth", value: 2.95, unit: "m", meaning: "Body width", source: 0 },
  { id: "nominalCarLength", value: 20, unit: "m", meaning: "Nominal length of one car, used as the pitch", source: 1 },
  { id: "cars", value: 11, unit: "cars", meaning: "Cars in the train", source: 1 },
  { id: "doorsPerSide", value: 4, unit: "doors", meaning: "Passenger doorways on each side of a car", source: 1 },
];
const size = Object.fromEntries(PUBLISHED.map(({ id, value }) => [id, value]));
const OMITTED = [
  "Pantographs: the two sources do not say which cars carry them.",
  "Seats, handrails and other interior fittings.",
  "Logos, car numbers, route signs and advertising.",
  "Any station, platform, stopping position, direction of travel or service.",
];

const FACE = {
  nose: { inset: 0.22, depth: 0.22 }, rake: 0,
  screens: [[-1, 1, 1.98, 2.92]],
  plates: [["black", [-1.12, 1.12, 1.76, 3.26], 0.12, MASK], ["line-green", [-1.12, 1.12, 1.06, 1.68], 0.1, 0.012]],
  headlamps: [[-1, -0.58, 3.05, 3.15], [0.58, 1, 3.05, 3.15]],
  taillamps: [[-1, -0.76, 1.84, 1.9], [0.76, 1, 1.84, 1.9]],
};

const [, , target] = process.argv;
if (!target) {
  console.error("Usage: node apps/web/tools/yamanote-formation.mjs <new-private-dir-outside-git>");
  process.exit(2);
}
const dir = await privateDir(target);
const train = drawTrain({
  gauge: size.gauge, pitch: size.nominalCarLength, cars: size.cars, doors: size.doorsPerSide, width: size.bodyWidth,
  carLength: size.bodyLengthIntermediate, cabLength: size.bodyLengthCab,
  paints: { "line-green": { color: "#86bd2b", roughness: 0.5 } }, face: FACE, body: "steel", leaf: "line-green", front: "steel",
});
const { heights, bogies, doorways, windows, roof, cab, standing, track } = train.notes;
const statement = {
  navigation_use: "NOT_FOR_ROUTING", geometry_status: "REFERENCE_SCALE_ILLUSTRATIVE_DETAIL", published: PUBLISHED,
  assumptions: [
    `${heights} The printed height is left out, because the table is not known to measure it from the railhead.`,
    bogies, `Doorways are illustrative apart from their number: ${doorways}`, windows, roof, cab, standing,
    "Car 10 differs in body detail on real trains. That is not in the two sources, so it has the same approximate shell as the other intermediate cars.",
    "Colours are a plain technical livery: silver, with line green on the doors and the nose.",
    track,
  ],
  omitted: OMITTED, sources: SOURCES,
};
const { glb, ...measured } = await packTrain(train, {
  name: "Yamanote Line E235-0 reference train", statement,
  copyright: "GTEki contributors. Reference scale model with illustrative detail, NOT_FOR_ROUTING. Sources and assumptions: scene extras.",
});
const receipt = { schema: "gteki.yamanote-formation/1", title: "山手線 E235系0番台 11両編成 参考モデル", ...statement, ...measured };
await writeFormation(dir, { glb, receipt, html: await formationPage({ title: receipt.title, receipt, glb }) });
