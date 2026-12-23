// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
//
// A reference model of one whole Yamanote Line E235-0 train, as an offline page, a GLB and a receipt:
//   node apps/web/tools/yamanote-formation.mjs <new-private-dir-outside-git>
// Metres, Y up from the top of the rail, +X from car 1 to car 11, origin at the middle of the train on the track
// centreline. The train stands on a straight track of its own and belongs to no station. Only PUBLISHED comes from
// print; every other size below is drawn to look right and is owned up to in ASSUMPTIONS.
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import {
  Box3, BoxGeometry, BufferGeometry, CylinderGeometry, DoubleSide, ExtrudeGeometry, Float32BufferAttribute, Group,
  LatheGeometry, Mesh, MeshStandardMaterial, Path, Scene, Shape, Vector2,
} from "three";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { mergeGeometries, mergeVertices, toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { build } from "vite";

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
const {
  gauge: GAUGE, bodyLengthIntermediate, bodyLengthCab, bodyWidth, nominalCarLength: PITCH, cars: CARS, doorsPerSide: DOORS,
} = Object.fromEntries(PUBLISHED.map(({ id, value }) => [id, value]));

// Drawn, not measured. Heights are above the top of the rail.
const HALF = bodyWidth / 2, SKIN = 0.05;
const SILL = 0.95, FLOOR = 1.13, EAVES = 3.12, CROWN = 3.65, SHOULDER = 0.3;
const DOOR = { pitch: 4.9, width: 1.3, foot: 1.15, head: 3 };
const PANE = { foot: 1.95, head: 2.88 };
const WHEEL = 0.43, AXLE = 1.05, BOGIE = 6.9;
const NOSE = 0.22, MASK = 0.02;
/** How far a cab car's doorways sit back from the cab, to leave room for the crew. */
const CAB_SHIFT = 0.55;

const ASSUMPTIONS = [
  `Heights are illustrative and drawn above the railhead: floor ${FLOOR} m, roof crown ${CROWN} m. The printed height is left out, because the table is not known to measure it from the railhead.`,
  `Bogies and wheels are illustrative: bogies ${BOGIE} m either side of the middle of the car, axle spacing ${2 * AXLE} m, wheels ${2 * WHEEL} m across.`,
  `Doorways are illustrative apart from their number: ${DOOR.width} m wide and ${DOOR.pitch} m apart, each with two sliding door leaves, and ${CAB_SHIFT} m further from the cab on a cab car.`,
  "Window sizes and positions are illustrative.",
  "The roof curve, the one roof unit on each car and the cases below the floor are illustrative.",
  "The cab end, its windscreen, lamps, skirt and crew doors are illustrative.",
  `Each body stands in the middle of its nominal ${PITCH} m, and couplers are drawn to meet at the ${PITCH} m marks. The gaps between bodies follow from that and are not published.`,
  "Car 10 differs in body detail on real trains. That is not in the two sources, so it has the same approximate shell as the other intermediate cars.",
  "Colours are a plain technical livery: silver, with line green on the doors and the nose.",
  "The track is straight and level, for scale only. Rail section and sleepers are illustrative.",
];
const OMITTED = [
  "Pantographs: the two sources do not say which cars carry them.",
  "Seats, handrails and other interior fittings.",
  "Logos, car numbers, route signs and advertising.",
  "Any station, platform, stopping position, direction of travel or service.",
];

const PAINT = Object.fromEntries(Object.entries({
  steel: { color: "#d3d8da", roughness: 0.42, metalness: 0.1, side: DoubleSide },
  "line-green": { color: "#86bd2b", roughness: 0.5 },
  roof: { color: "#8b9396", roughness: 0.8 },
  black: { color: "#14191c", roughness: 0.25 },
  glass: { color: "#2b4048", roughness: 0.08, transparent: true, opacity: 0.72 },
  rubber: { color: "#24292b", roughness: 0.9 },
  underframe: { color: "#4b5356", roughness: 0.8 },
  wheel: { color: "#7b7f80", roughness: 0.45, metalness: 0.2 },
  "lamp-white": { color: "#f2f5ee", roughness: 0.2 },
  "lamp-red": { color: "#9b1f1c", roughness: 0.2 },
  concrete: { color: "#b9b3a4", roughness: 0.95 },
}).map(([name, look]) => [name, Object.assign(new MeshStandardMaterial({ metalness: 0, ...look }), { name })]));

const block = (x0, x1, y0, y1, z0, z1) =>
  new BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);

/** Corners of a rectangle, rounded when `r` is given. */
function outline([x0, x1, y0, y1], r = 0) {
  if (!r) return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([x, y]) => new Vector2(x, y));
  return [[x1 - r, y0 + r, -90], [x1 - r, y1 - r, 0], [x0 + r, y1 - r, 90], [x0 + r, y0 + r, 180]].flatMap(([x, y, from]) =>
    [0, 30, 60, 90].map((turn) => new Vector2(r, 0).rotateAround(new Vector2(), ((from + turn) * Math.PI) / 180).add(new Vector2(x, y))));
}

/** A flat plate with real openings, from its (along, up) outline; its outer face looks to +Z at `outer`. */
function along(edge, openings, depth, outer) {
  const shape = new Shape(edge);
  shape.holes = openings.map((points) => new Path(points));
  return new ExtrudeGeometry(shape, { depth, bevelEnabled: false }).translate(0, 0, outer - depth);
}

/** The same for a plate across the track, from its (across, up) outline: it reaches from x = `from` for `depth`. */
const across = (edge, openings, depth, from) => along(edge, openings, depth, depth).rotateY(Math.PI / 2).translate(from, 0, 0);

/** The outside of a body seen along the track, from one sill over the roof to the other, drawn in by `inset`. */
function section(inset = 0) {
  const side = HALF - inset, crown = CROWN - 0.6 * inset, reach = side - SHOULDER, rise = crown - EAVES;
  // The roof is the arc through the crown that meets both shoulder arcs without a corner.
  const radius = (reach ** 2 + rise ** 2 - SHOULDER ** 2) / (2 * (rise - SHOULDER));
  const tilt = Math.atan2(reach, radius - rise);
  const half = [new Vector2(side, SILL)];
  for (let i = 0; i <= 5; i++) {
    const turn = (i / 5) * (Math.PI / 2 - tilt);
    half.push(new Vector2(reach + SHOULDER * Math.cos(turn), EAVES + SHOULDER * Math.sin(turn)));
  }
  for (let i = 1; i <= 4; i++) {
    const turn = tilt * (1 - i / 4);
    half.push(new Vector2(radius * Math.sin(turn), crown - radius + radius * Math.cos(turn)));
  }
  return [...half, ...half.slice(0, -1).reverse().map(({ x, y }) => new Vector2(-x, y))];
}

/** The rounded edge of the cab end: body sections that draw in on the way to the flat face. */
function nose(from) {
  const rings = Array.from({ length: 5 }, (_, i) => {
    const turn = (i / 4) * (Math.PI / 2);
    return section(NOSE * (1 - Math.cos(turn))).map(({ x, y }) => [from + NOSE * Math.sin(turn), y, x]);
  });
  const positions = [];
  for (let i = 0; i < 4; i++) for (let j = 0; j + 1 < rings[0].length; j++) {
    const [a, b, c, d] = [rings[i][j], rings[i + 1][j], rings[i + 1][j + 1], rings[i][j + 1]];
    positions.push(...a, ...b, ...c, ...a, ...c, ...d);
  }
  const geometry = new BufferGeometry().setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
}

/** One shape for many nodes: the pieces of each paint become one primitive. Returns a function that places a node. */
function shared(pieces) {
  const paints = Object.keys(pieces);
  const geometry = mergeVertices(mergeGeometries(paints.map((paint) => mergeGeometries(pieces[paint].map((piece) => {
    const bare = piece.index ? piece.toNonIndexed() : piece;
    bare.deleteAttribute("uv");
    return toCreasedNormals(bare, 0.6);
  }))), true));
  return (part, name, { x = 0, z = 0, turned = false } = {}) => {
    const mesh = new Mesh(geometry, paints.map((paint) => PAINT[paint]));
    mesh.name = name;
    mesh.userData = { part };
    mesh.position.set(x, 0, z);
    if (turned) mesh.rotation.y = Math.PI;
    return mesh;
  };
}

const doorways = (shift) => Array.from({ length: DOORS }, (_, i) => (i - (DOORS - 1) / 2) * DOOR.pitch - shift);
const span = (middle, width, { foot, head }) => [middle - width / 2, middle + width / 2, foot, head];
const flip = ([x0, x1, y0, y1]) => [-x1, -x0, y0, y1];
/** Two copies of a piece made for the +Z side, one for each side of the car. */
const bothSides = (make) => [make((area) => area), make(flip).rotateY(Math.PI)];

const GANGWAY = [-0.43, 0.43, FLOOR, 3.06];
const WINDSCREEN = [-1, 1, 1.98, 2.92];
const HEADLAMPS = [[-1, -0.58, 3.05, 3.15], [0.58, 1, 3.05, 3.15]];
const TAILLAMPS = [[-1, -0.76, 1.84, 1.9], [0.76, 1, 1.84, 1.9]];
const CREW_DOOR = [8.45, 9.05, DOOR.foot, 2.95];

/** The shell of a car and its side panes. A cab car's nose is at +X. */
function shell(cab) {
  const half = (cab ? bodyLengthCab : bodyLengthIntermediate) / 2, shift = cab ? CAB_SHIFT : 0;
  const face = half - MASK, front = cab ? face - NOSE : half - SKIN, back = SKIN - half;
  // Every pane leaves room beside the doorways for the leaves to slide open inside the wall.
  const between = Array.from({ length: DOORS - 1 }, (_, i) => span(doorways(shift)[i] + DOOR.pitch / 2, 2.2, PANE));
  const panes = cab
    ? [...between, span(-9.46, 0.38, PANE), [9.17, 9.45, 2.1, PANE.head]]
    : [...between, span(-9.07, 0.7, PANE), span(9.07, 0.7, PANE)];
  const holes = [
    ...doorways(shift).map((x) => [span(x, DOOR.width, DOOR), 0.05]), ...panes.map((area) => [area, 0.07]),
    ...(cab ? [[CREW_DOOR, 0.05]] : []),
  ];
  const top = section().slice(1, -1), under = section(SKIN).slice(1, -1).reverse();
  const end = (from) => across(section(), [outline(GANGWAY, 0.06)], SKIN, from);
  return {
    body: shared({
      steel: [
        ...bothSides((at) => along(outline(at([back, front, SILL, EAVES])), holes.map(([area, r]) => outline(at(area), r)), SKIN, HALF)),
        end(-half),
        ...(cab ? [nose(front), across(section(NOSE), [outline(WINDSCREEN, 0.08)], 0.02, face - 0.02)] : [end(half - SKIN)]),
      ],
      roof: [across([...top, ...under], [], front - back, back)],
      underframe: [block(back, front, SILL + 0.05, FLOOR, SKIN - HALF, HALF - SKIN)],
      ...(cab && {
        black: [across(outline([-1.12, 1.12, 1.76, 3.26], 0.12),
          [outline(WINDSCREEN, 0.08), ...[...HEADLAMPS, ...TAILLAMPS].map((area) => outline(area, 0.02))], MASK, face)],
        "line-green": [across(outline([-1.12, 1.12, 1.06, 1.68], 0.1), [], 0.012, face)],
      }),
    }),
    glazing: shared({
      glass: panes.flatMap((area) => bothSides((at) => along(outline(at(area), 0.07), [], 0.01, HALF - 0.015))),
      rubber: between.flatMap(([x0, x1]) => bothSides((at) =>
        along(outline(at([(x0 + x1) / 2 - 0.03, (x0 + x1) / 2 + 0.03, PANE.foot, PANE.head])), [], 0.02, HALF - 0.008))),
    }),
  };
}

/** One sliding leaf. Its closing edge is at x = 0, and it is the same from both faces, so half a turn makes its partner. */
function doorLeaf() {
  const pane = [0.13, 0.53, 1.9, PANE.head], reach = DOOR.width / 2 + 0.04;
  return shared({
    "line-green": [along(outline([0.012, reach, FLOOR, DOOR.head + 0.03]), [outline(pane, 0.06)], 0.034, 0.017)],
    glass: [along(outline(pane, 0.06), [], 0.01, 0.005)],
    rubber: [block(0.001, 0.012, FLOOR, DOOR.head + 0.03, -0.017, 0.017)],
  });
}

/** What only a cab car has besides its shell: glazing, lamps, crew doors, the wall behind the crew and the skirt. */
function cabKit() {
  const face = bodyLengthCab / 2 - MASK, pane = [CREW_DOOR[0] + 0.1, CREW_DOOR[1] - 0.1, 2, 2.8];
  const wing = (side) => block(-0.3, 0.3, 0.22, 0.93, -0.02, 0.02).rotateY(side * 0.75).translate(9.32, 0, side * 1.155);
  return shared({
    glass: [
      across(outline(WINDSCREEN, 0.08), [], 0.012, face - 0.004),
      ...bothSides((at) => along(outline(at(pane), 0.05), [], 0.01, HALF - 0.022)),
    ],
    steel: [
      ...bothSides((at) => along(outline(at(CREW_DOOR), 0.05), [outline(at(pane), 0.05)], 0.02, HALF - 0.014)),
      across([[-0.95, 0.22], [0.95, 0.22], [0.95, 0.93], [0.4, 0.93], [0.4, 0.66], [-0.4, 0.66], [-0.4, 0.93], [-0.95, 0.93]]
        .map(([x, y]) => new Vector2(x, y)), [], 0.04, 9.5),
      wing(1), wing(-1),
    ],
    rubber: [
      across(section(2 * SKIN), [], SKIN, 7.62), block(8.95, 9.4, FLOOR, 1.94, -1.1, 1.1),
      ...bothSides((at) => along(outline(at([CREW_DOOR[0] + 0.05, CREW_DOOR[0] + 0.08, 1.55, 1.95])), [], 0.012, HALF - 0.002)),
    ],
    underframe: [block(9.2, 9.46, 0.6, SILL + 0.05, -0.9, 0.9)],
    "lamp-white": HEADLAMPS.map((area) => across(outline(area, 0.02), [], 0.012, face)),
    "lamp-red": TAILLAMPS.map((area) => across(outline(area, 0.02), [], 0.012, face)),
  });
}

function bogie() {
  // From the back of the wheel over the flange and the tread to the hub: [radius, distance from the track centreline].
  const rim = [[0.09, 0.5], [0.457, 0.497], [0.457, 0.519], [WHEEL, 0.532], [0.428, 0.628], [0.36, 0.628],
    [0.34, 0.585], [0.17, 0.575], [0.14, 0.64], [0.09, 0.64]].map(([x, y]) => new Vector2(x, y));
  const wheel = () => new LatheGeometry(rim, 28).rotateX(Math.PI / 2);
  const frame = [[-1.45, 0.52], [-0.8, 0.46], [-0.45, 0.36], [0.45, 0.36], [0.8, 0.46], [1.45, 0.52], [1.45, 0.66], [0.75, 0.7],
    [-0.75, 0.7], [-1.45, 0.66]].map(([x, y]) => new Vector2(x, y));
  const axles = [-AXLE, AXLE];
  return shared({
    wheel: axles.flatMap((x) => [wheel(), wheel().rotateY(Math.PI), new CylinderGeometry(0.09, 0.09, 1.7, 12).rotateX(Math.PI / 2)]
      .map((piece) => piece.translate(x, WHEEL, 0))),
    underframe: [
      block(-0.28, 0.28, 0.44, 0.66, -0.82, 0.82),
      ...[-1, 1].flatMap((side) => [
        along(frame, [], 0.13, side * 0.9 + 0.065),
        ...axles.map((x) => block(x - 0.15, x + 0.15, 0.28, 0.58, side * 0.88 - 0.13, side * 0.88 + 0.13)),
      ]),
    ],
    rubber: [-1, 1].map((side) => new CylinderGeometry(0.27, 0.27, 0.32, 20).translate(0, 0.84, side * 0.85)),
  });
}

/** Half of the bellows between two cars, for the +X end. It stops short of the 20 m mark. */
function gangway() {
  const [x0, x1, y0, y1] = GANGWAY;
  const rib = (wide, from) =>
    across(outline([x0 - wide, x1 + wide, y0 - 0.06, y1 + wide], 0.08), [outline(GANGWAY, 0.06)], 0.06, from);
  const start = bodyLengthIntermediate / 2 - 0.005;
  return shared({ rubber: [0.15, 0.1, 0.15, 0.1].map((wide, i) => rib(wide, start + 0.06 * i)) });
}

const coupler = () => shared({
  underframe: [block(8.95, 9.82, 0.82, 0.94, -0.07, 0.07), across(outline([-0.15, 0.15, 0.73, 1.03], 0.05), [], 0.19, PITCH / 2 - 0.19)],
});

const roofUnit = () => shared({
  steel: [across([[-0.95, 3.48], [0.95, 3.48], [0.95, 3.8], [0.82, 3.92], [-0.82, 3.92], [-0.95, 3.8]]
    .map(([x, y]) => new Vector2(x, y)), [], 3.6, -1.8)],
  rubber: [-0.85, 0.85].map((x) => new CylinderGeometry(0.45, 0.45, 0.05, 24).translate(x, 3.925, 0)),
});

const underfloor = () => shared({
  underframe: [[-4.9, -2.9, 0.42], [-2.6, -0.5, 0.36], [-0.2, 1.7, 0.45], [2, 4.9, 0.38]]
    .flatMap(([x0, x1, y]) => [block(x0, x1, y, SILL + 0.05, 0.5, 1.3), block(-x1, -x0, y, SILL + 0.05, -1.3, -0.5)]),
});

/** 20 m of straight track. The gauge is the clear distance between the rail heads. */
function trackPanel() {
  const half = [[0.0325, 0], [0.0325, -0.036], [0.009, -0.05], [0.009, -0.118], [0.0635, -0.14], [0.0635, -0.153]];
  const rail = [...half, ...half.map(([x, y]) => [-x, y]).reverse()].map(([x, y]) => new Vector2(x, y));
  const sleepers = 33, step = PITCH / sleepers;
  return shared({
    wheel: [-1, 1].map((side) => across(rail, [], PITCH, -PITCH / 2).translate(0, 0, side * (GAUGE / 2 + 0.0325))),
    concrete: Array.from({ length: sleepers }, (_, i) => (i + 0.5) * step - PITCH / 2)
      .map((x) => block(x - 0.11, x + 0.11, -0.34, -0.155, -1, 1)),
  });
}

function assemble() {
  const kinds = { cab: { ...shell(true), shift: CAB_SHIFT }, intermediate: { ...shell(false), shift: 0 } };
  const leaf = doorLeaf(), cab = cabKit(), truck = bogie(), bellows = gangway(), hook = coupler(), unit = roofUnit(), cases = underfloor();
  const formation = new Group(), track = new Group(), panel = trackPanel();
  formation.name = "formation";
  track.name = "track";
  for (let n = 1; n <= CARS; n++) {
    const type = n === 1 || n === CARS ? "cab" : "intermediate";
    const { body, glazing, shift } = kinds[type];
    const id = `car-${String(n).padStart(2, "0")}`, x = (n - (CARS + 1) / 2) * PITCH;
    const car = new Group();
    car.name = id;
    car.userData = { car: n, type };
    car.position.x = x;
    if (n === 1) car.rotation.y = Math.PI;
    car.add(body("body", `${id}-body`), glazing("glazing", `${id}-glazing`), unit("roof-unit", `${id}-roof-unit`), cases("underfloor", `${id}-underfloor`));
    for (const end of [-1, 1]) {
      const name = end < 0 ? "a" : "b", turned = end < 0;
      car.add(truck("bogie", `${id}-bogie-${name}`, { x: end * BOGIE }), hook("coupler", `${id}-coupler-${name}`, { turned }));
      if (end < 0 || type === "intermediate") car.add(bellows("gangway", `${id}-gangway-${name}`, { turned }));
      else car.add(cab("cab", `${id}-cab`));
    }
    doorways(shift).forEach((at, i) => {
      for (const side of [-1, 1]) for (const turned of [true, false]) {
        const name = `${id}-door-${i + 1}-${side < 0 ? "n" : "p"}-${turned ? "a" : "b"}`;
        car.add(leaf("door-leaf", name, { x: at, z: side * (HALF - SKIN - 0.022), turned }));
      }
    });
    formation.add(car);
    track.add(panel("track", `track-${String(n).padStart(2, "0")}`, { x }));
  }
  const scene = new Scene();
  scene.add(formation, track);
  scene.updateMatrixWorld(true);
  return { scene, formation };
}

const round = (value) => Number(value.toFixed(4));
const bounds = (object) => new Box3().setFromObject(object, true);

async function toGlb(scene) {
  // The exporter reads its own blobs with the browser's FileReader, which Node does not have.
  globalThis.FileReader = class {
    async readAsArrayBuffer(blob) {
      this.result = await blob.arrayBuffer();
      this.onloadend();
    }
  };
  const copyright = "GTEki contributors. Reference scale model with illustrative detail, NOT_FOR_ROUTING. Sources and assumptions: scene extras.";
  return Buffer.from(await new GLTFExporter().parseAsync(scene, { binary: true, trs: true, copyright }));
}

function measure(formation) {
  const cars = formation.children.map((car) => {
    const { min, max } = bounds(car.children.find(({ userData }) => userData.part === "body"));
    return { ...car.userData, centre: car.position.x, from: round(min.x), to: round(max.x), bodyLength: round(max.x - min.x), bodyWidth: round(max.z - min.z) };
  });
  return cars.map((car, i) => ({ ...car, gapToNext: i + 1 < cars.length ? round(cars[i + 1].from - car.to) : null }));
}

async function page(receipt, glb) {
  const built = await build({
    configFile: false, publicDir: false, logLevel: "error", root: import.meta.dirname,
    build: { write: false, lib: { entry: join(import.meta.dirname, "yamanote-formation-view.js"), formats: ["iife"], name: "FormationView" } },
  });
  const [bundle] = Array.isArray(built) ? built : [built];
  const [script] = bundle.output;
  if (bundle.output.length !== 1 || script.type !== "chunk") throw new Error("Expected one inline scene");
  const notice = await readFile(join(import.meta.dirname, "../node_modules/three/LICENSE"), "utf8");
  const payload = JSON.stringify({ receipt, data: glb.toString("base64") }).replaceAll("<", "\\u003c");
  return `<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>山手線 E235系0番台 11両編成 参考モデル · GTEki</title></head>
<body><!-- ${notice} --><script>window.FORMATION=${payload};</script>
<script>${script.code.replace(/<\/script/gi, "<\\/script")}</script></body></html>`;
}

const [, , target] = process.argv;
if (!target) {
  console.error("Usage: node apps/web/tools/yamanote-formation.mjs <new-private-dir-outside-git>");
  process.exit(2);
}
const dir = resolve(target);
for (let at = await realpath(dirname(dir)); ; at = dirname(at)) {
  if (existsSync(join(at, ".git"))) throw new Error(`Choose a directory outside any git repository, not one in ${at}`);
  if (at === dirname(at)) break;
}

const { scene, formation } = assemble();
const statement = {
  navigation_use: "NOT_FOR_ROUTING", geometry_status: "REFERENCE_SCALE_ILLUSTRATIVE_DETAIL",
  published: PUBLISHED, assumptions: ASSUMPTIONS, omitted: OMITTED, sources: SOURCES,
};
scene.name = "Yamanote Line E235-0 reference train";
scene.userData = statement;
const glb = await toGlb(scene);
const shapes = new Set();
let triangles = 0;
scene.traverse(({ isMesh, geometry }) => {
  if (!isMesh) return;
  shapes.add(geometry);
  triangles += geometry.index.count / 3;
});
const cars = measure(formation), { min, max } = bounds(formation);
const receipt = {
  schema: "gteki.yamanote-formation/1", title: "山手線 E235系0番台 11両編成 参考モデル", ...statement,
  frame: {
    units: "m", axes: ["along the track, from car 1 to car 11", "up from the top of the rail", "across the track"],
    origin: "Middle of the train on the track centreline, at the top of the rail", placement: "None: not tied to any station, track or direction of travel",
  },
  lengths: { nominal: PITCH * CARS, bodyEnvelope: round(cars.at(-1).to - cars[0].from) },
  cars,
  model: {
    file: "formation.glb", bytes: glb.length, sha256: createHash("sha256").update(glb).digest("hex"), triangles,
    storedTriangles: [...shapes].reduce((sum, { index }) => sum + index.count / 3, 0),
    bounds: { min: min.toArray().map(round), max: max.toArray().map(round) },
  },
};
const html = await page(receipt, glb);
await mkdir(dir);
await writeFile(join(dir, "formation.glb"), glb);
await writeFile(join(dir, "formation.json"), JSON.stringify(receipt, null, 2) + "\n");
await writeFile(join(dir, "index.html"), html);
