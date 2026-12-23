// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
//
// Draws a reference train for yamanote-formation.mjs and train-formation.mjs, and packs it as a GLB and an offline page.
// The caller brings the main sizes, the paints and the cab end. Every other size below is drawn to look right, and
// `notes` owns up to it for the caller's receipt. Metres, Y up from the top of the rail, +X from car 1 to the last car.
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

// Drawn, not measured. Heights are above the top of the rail.
const SKIN = 0.05, SILL = 0.95, FLOOR = 1.13, EAVES = 3.12, CROWN = 3.65, SHOULDER = 0.3;
const DOOR = { width: 1.3, foot: 1.15, head: 3 };
const PANE = { foot: 1.95, head: 2.88 };
const WHEEL = 0.43, AXLE = 1.05;
const GANGWAY = [-0.43, 0.43, FLOOR, 3.06];
/** How thick the plates on the face of a cab are. The outermost one ends the body. */
export const MASK = 0.02;
/** How far a cab car's doorways sit back from the cab, to leave room for the crew. */
const CAB_SHIFT = 0.55;
/** What each side of a doorway needs, from its middle, for the leaves to slide open inside the wall. */
const POCKET = 1.35;

export const PAINT = {
  steel: { color: "#d3d8da", roughness: 0.42, metalness: 0.1, side: DoubleSide },
  roof: { color: "#8b9396", roughness: 0.8 },
  black: { color: "#14191c", roughness: 0.25 },
  glass: { color: "#2b4048", roughness: 0.08, transparent: true, opacity: 0.72 },
  rubber: { color: "#24292b", roughness: 0.9 },
  underframe: { color: "#4b5356", roughness: 0.8 },
  wheel: { color: "#7b7f80", roughness: 0.45, metalness: 0.2 },
  "lamp-white": { color: "#f2f5ee", roughness: 0.2 },
  "lamp-red": { color: "#9b1f1c", roughness: 0.2 },
  concrete: { color: "#b9b3a4", roughness: 0.95 },
};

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

const span = (middle, width, { foot, head }) => [middle - width / 2, middle + width / 2, foot, head];
const flip = ([x0, x1, y0, y1]) => [-x1, -x0, y0, y1];
/** Two copies of a piece made for the +Z side, one for each side of the car. */
const bothSides = (make) => [make((area) => area), make(flip).rotateY(Math.PI)];
const holds = ([x0, x1, y0, y1], [a0, a1, b0, b1]) => x0 < a0 && a1 < x1 && y0 < b0 && b1 < y1;

/** The part of a piece's surface between two heights. */
function layer(piece, low, high) {
  const { array } = (piece.index ? piece.toNonIndexed() : piece).getAttribute("position");
  const positions = [];
  for (let i = 0; i < array.length; i += 9) {
    let corners = [0, 3, 6].map((at) => Array.from(array.slice(i + at, i + at + 3)));
    for (const above of [([, y]) => y - low, ([, y]) => high - y]) {
      corners = corners.flatMap((a, j) => {
        const b = corners[(j + 1) % corners.length], [p, q] = [above(a), above(b)];
        return [...(p >= 0 ? [a] : []), ...(p * q < 0 ? [a.map((v, axis) => v + ((b[axis] - v) * p) / (p - q))] : [])];
      });
    }
    for (let j = 2; j < corners.length; j++) positions.push(...corners[0], ...corners[j - 1], ...corners[j]);
  }
  return new BufferGeometry().setAttribute("position", new Float32BufferAttribute(positions, 3));
}

const round = (value) => Number(value.toFixed(4));
const bounds = (object) => new Box3().setFromObject(object, true);

/**
 * A whole train on its own straight track.
 *
 * `face` is the cab end, drawn for a body 2.95 m wide, with areas as [across from, to, up from, to]: how far its `nose`
 * draws in and how long it is, how far it leans back per metre of height (`rake`), its `screens`, its `plates` as
 * [paint, area, corner radius, thickness], and its lamps. `body`, `leaf` and `front` name the paints of the shell, the
 * door leaves and the cab end. `bands` are the [from, to] heights at which paint "band" runs around the car. `sills` adds
 * a tread to each doorway.
 */
export function drawTrain({
  gauge: GAUGE, pitch: PITCH, cars: CARS, doors: DOORS, width, carLength, cabLength, paints, face: FACE, body: BODY, leaf, front: FRONT,
  bands = [], sills = false,
}) {
  const HALF = width / 2, SLIM = HALF / 1.475, WIDE = (GAUGE - 1.067) / 2;
  const DOOR_PITCH = Number((PITCH / DOORS - 0.1).toFixed(3)), BOGIE = Number((PITCH / 2 - 3.1).toFixed(3)), CASES = (BOGIE - 2) / 4.9;
  const NOSE = { inset: FACE.nose.inset * SLIM, depth: FACE.nose.depth };
  const CREW_DOOR = [cabLength / 2 - 1.335, cabLength / 2 - 0.735, DOOR.foot, 2.95];
  if (PITCH - Math.max(carLength, cabLength) < 0.2) throw new Error(`Bodies ${carLength} m long leave no room for couplers in ${PITCH} m`);
  // The tightest place is behind the last doorway of a cab car: its pocket, a small window and the end of the body.
  if (DOOR_PITCH < 2 * POCKET + 0.3 || ((DOORS - 1) / 2) * DOOR_PITCH + 2.255 > Math.min(carLength, cabLength) / 2) {
    throw new Error(`${DOORS} doors on each side do not fit a body ${carLength} m long`);
  }

  const paint = Object.fromEntries(Object.entries({ ...PAINT, ...paints })
    .map(([name, looks]) => [name, Object.assign(new MeshStandardMaterial({ metalness: 0, ...looks }), { name })]));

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
      return section(NOSE.inset * (1 - Math.cos(turn))).map(({ x, y }) => [from + NOSE.depth * Math.sin(turn), y, x]);
    });
    const positions = [];
    for (let i = 0; i < 4; i++) for (let j = 0; j + 1 < rings[0].length; j++) {
      const [a, b, c, d] = [rings[i][j], rings[i + 1][j], rings[i + 1][j + 1], rings[i][j + 1]];
      positions.push(...a, ...b, ...c, ...a, ...c, ...d);
    }
    return new BufferGeometry().setAttribute("position", new Float32BufferAttribute(positions, 3));
  }

  /** Lean a piece of the cab end back from the sill, by more the nearer it is to the face. */
  function lean(piece) {
    const at = piece.getAttribute("position"), from = cabLength / 2 - MASK - NOSE.depth;
    for (let i = 0; i < at.count; i++) {
      const x = at.getX(i);
      at.setX(i, x - FACE.rake * (at.getY(i) - SILL) * Math.min(1, (x - from) / NOSE.depth));
    }
    return piece;
  }

  /** Pieces by paint, with the bands cut out of them and painted. */
  function banded(base, pieces) {
    if (!bands.length) return { [base]: pieces };
    const edges = [0, ...bands.flat(), 9], painted = { [base]: [], band: [] };
    for (const piece of pieces) for (let i = 0; i + 1 < edges.length; i++) painted[i % 2 ? "band" : base].push(layer(piece, edges[i], edges[i + 1]));
    return painted;
  }

  /** One shape for many nodes: the pieces of each paint become one primitive. Returns a function that places a node. */
  function shared(...layers) {
    const pieces = {};
    for (const [name, list] of layers.flatMap(Object.entries)) if (list.length) (pieces[name] ??= []).push(...list);
    const paintsUsed = Object.keys(pieces);
    const geometry = mergeVertices(mergeGeometries(paintsUsed.map((name) => mergeGeometries(pieces[name].map((piece) => {
      const bare = piece.index ? piece.toNonIndexed() : piece;
      bare.deleteAttribute("uv");
      return toCreasedNormals(bare, 0.6);
    }))), true));
    return (part, name, { x = 0, z = 0, turned = false } = {}) => {
      const mesh = new Mesh(geometry, paintsUsed.map((used) => paint[used]));
      mesh.name = name;
      mesh.userData = { part };
      mesh.position.set(x, 0, z);
      if (turned) mesh.rotation.y = Math.PI;
      return mesh;
    };
  }

  const doorways = (shift) => Array.from({ length: DOORS }, (_, i) => (i - (DOORS - 1) / 2) * DOOR_PITCH - shift);
  /** An area of the cab end at the width of this body. */
  const fitted = ([z0, z1, y0, y1]) => [z0 * SLIM, z1 * SLIM, y0, y1];
  const lamps = [...FACE.headlamps, ...FACE.taillamps];

  /** The shell of a car and its side panes. A cab car's nose is at +X. */
  function shell(cab) {
    const half = (cab ? cabLength : carLength) / 2, doors = doorways(cab ? CAB_SHIFT : 0);
    const flat = half - MASK, front = cab ? flat - NOSE.depth : half - SKIN, back = SKIN - half;
    // Every pane leaves room beside the doorways for the leaves to slide open inside the wall.
    const between = doors.slice(1).map((x) => span(x - DOOR_PITCH / 2, DOOR_PITCH - 2 * POCKET, PANE));
    const last = [doors.at(-1) + POCKET + 0.02, half - 0.33, PANE.foot, PANE.head];
    const quarter = [half - 0.615, half - 0.335, 2.1, PANE.head];
    const panes = cab
      ? [...between, [0.135 - half, doors[0] - POCKET - 0.02, PANE.foot, PANE.head], ...(quarter[1] < front ? [quarter] : [])]
      : [...between, flip(last), last];
    const holes = [
      ...doors.map((x) => [span(x, DOOR.width, DOOR), 0.05]), ...panes.map((area) => [area, 0.07]),
      ...(cab ? [[CREW_DOOR, 0.05]] : []),
    ];
    const top = section().slice(1, -1), under = section(SKIN).slice(1, -1).reverse();
    const end = (from) => across(section(), [outline(GANGWAY, 0.06)], SKIN, from);
    return {
      doors,
      body: shared(
        banded(BODY, bothSides((at) => along(outline(at([back, front, SILL, EAVES])), holes.map(([area, r]) => outline(at(area), r)), SKIN, HALF))),
        { [BODY]: [end(-half), ...(cab ? [] : [end(half - SKIN)])] },
        cab ? banded(FRONT, [nose(front), across(section(NOSE.inset), FACE.screens.map((area) => outline(fitted(area), 0.08)), 0.02, flat - 0.02)].map(lean)) : {},
        {
          roof: [across([...top, ...under], [], front - back, back)],
          underframe: [block(back, front, SILL + 0.05, FLOOR, SKIN - HALF, HALF - SKIN)],
        },
        ...(cab ? FACE.plates : []).map(([name, area, r, thick]) => ({
          [name]: [lean(across(outline(fitted(area), r), [
            ...FACE.screens.filter((hole) => holds(area, hole)).map((hole) => outline(fitted(hole), 0.08)),
            ...lamps.filter((hole) => holds(area, hole)).map((hole) => outline(fitted(hole), 0.02)),
          ], thick, flat))],
        })),
      ),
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
    return shared(
      banded(leaf, [along(outline([0.012, reach, FLOOR, DOOR.head + 0.03]), [outline(pane, 0.06)], 0.034, 0.017)]),
      { glass: [along(outline(pane, 0.06), [], 0.01, 0.005)], rubber: [block(0.001, 0.012, FLOOR, DOOR.head + 0.03, -0.017, 0.017)] },
    );
  }

  /** The tread at the foot of one doorway of the +Z side. */
  const doorSill = () => shared({ wheel: [block(0.05 - DOOR.width / 2, DOOR.width / 2 - 0.05, DOOR.foot, DOOR.foot + 0.02, HALF - SKIN, HALF)] });

  /** What only a cab car has besides its shell: glazing, lamps, crew doors, the wall behind the crew and the skirt. */
  function cabKit() {
    const half = cabLength / 2, flat = half - MASK, pane = [CREW_DOOR[0] + 0.1, CREW_DOOR[1] - 0.1, 2, 2.8];
    const wing = (side) => block(-0.3, 0.3, 0.22, 0.93, -0.02, 0.02).rotateY(side * 0.75).translate(half - 0.465, 0, side * 1.155 * SLIM);
    const lit = (areas) => areas.map((area) => lean(across(outline(fitted(area), 0.02), [], 0.012, flat)));
    return shared(
      {
        glass: [
          ...FACE.screens.map((area) => lean(across(outline(fitted(area), 0.08), [], 0.012, flat - 0.004))),
          ...bothSides((at) => along(outline(at(pane), 0.05), [], 0.01, HALF - 0.022)),
        ],
      },
      banded(BODY, bothSides((at) => along(outline(at(CREW_DOOR), 0.05), [outline(at(pane), 0.05)], 0.02, HALF - 0.014))),
      {
        steel: [
          across([[-0.95, 0.22], [0.95, 0.22], [0.95, 0.93], [0.4, 0.93], [0.4, 0.66], [-0.4, 0.66], [-0.4, 0.93], [-0.95, 0.93]]
            .map(([x, y]) => new Vector2(x * SLIM, y)), [], 0.04, half - 0.285),
          wing(1), wing(-1),
        ],
        rubber: [
          across(section(2 * SKIN), [], SKIN, half - 2.165), block(half - 0.835, half - 0.385, FLOOR, 1.94, -1.1 * SLIM, 1.1 * SLIM),
          ...bothSides((at) => along(outline(at([CREW_DOOR[0] + 0.05, CREW_DOOR[0] + 0.08, 1.55, 1.95])), [], 0.012, HALF - 0.002)),
        ],
        underframe: [block(half - 0.585, half - 0.325, 0.6, SILL + 0.05, -0.9 * SLIM, 0.9 * SLIM)],
        "lamp-white": lit(FACE.headlamps),
        "lamp-red": lit(FACE.taillamps),
      },
    );
  }

  /** Drawn on a 1.067 m gauge; the wheels and all that holds them move out with the rails. */
  function bogie() {
    // From the back of the wheel over the flange and the tread to the hub: [radius, distance from the track centreline].
    const rim = [[0.09, 0.5], [0.457, 0.497], [0.457, 0.519], [WHEEL, 0.532], [0.428, 0.628], [0.36, 0.628],
      [0.34, 0.585], [0.17, 0.575], [0.14, 0.64], [0.09, 0.64]].map(([x, y]) => new Vector2(x, y + WIDE));
    const wheel = () => new LatheGeometry(rim, 28).rotateX(Math.PI / 2);
    const frame = [[-1.45, 0.52], [-0.8, 0.46], [-0.45, 0.36], [0.45, 0.36], [0.8, 0.46], [1.45, 0.52], [1.45, 0.66], [0.75, 0.7],
      [-0.75, 0.7], [-1.45, 0.66]].map(([x, y]) => new Vector2(x, y));
    const axles = [-AXLE, AXLE];
    return shared({
      wheel: axles.flatMap((x) => [wheel(), wheel().rotateY(Math.PI), new CylinderGeometry(0.09, 0.09, 1.7 + 2 * WIDE, 12).rotateX(Math.PI / 2)]
        .map((piece) => piece.translate(x, WHEEL, 0))),
      underframe: [
        block(-0.28, 0.28, 0.44, 0.66, -0.82 - WIDE, 0.82 + WIDE),
        ...[-1, 1].flatMap((side) => [
          along(frame, [], 0.13, side * (0.9 + WIDE) + 0.065),
          ...axles.map((x) => block(x - 0.15, x + 0.15, 0.28, 0.58, side * (0.88 + WIDE) - 0.13, side * (0.88 + WIDE) + 0.13)),
        ]),
      ],
      rubber: [-1, 1].map((side) => new CylinderGeometry(0.27, 0.27, 0.32, 20).translate(0, 0.84, side * 0.85)),
    });
  }

  /** Half of the bellows between two cars, for the +X end. It stops short of the end of the car's own pitch. */
  function gangway() {
    const [x0, x1, y0, y1] = GANGWAY, start = carLength / 2 - 0.005, step = (PITCH / 2 - start - 0.015) / 4;
    const rib = (wide, from) =>
      across(outline([x0 - wide, x1 + wide, y0 - 0.06, y1 + wide], 0.08), [outline(GANGWAY, 0.06)], step, from);
    return shared({ rubber: [0.15, 0.1, 0.15, 0.1].map((wide, i) => rib(wide, start + step * i)) });
  }

  const coupler = () => shared({
    underframe: [block(carLength / 2 - 0.8, PITCH / 2 - 0.18, 0.82, 0.94, -0.07, 0.07), across(outline([-0.15, 0.15, 0.73, 1.03], 0.05), [], 0.19, PITCH / 2 - 0.19)],
  });

  const roofUnit = () => shared({
    steel: [across([[-0.95, 3.48], [0.95, 3.48], [0.95, 3.8], [0.82, 3.92], [-0.82, 3.92], [-0.95, 3.8]]
      .map(([x, y]) => new Vector2(x * SLIM, y)), [], 3.6, -1.8)],
    rubber: [-0.85, 0.85].map((x) => new CylinderGeometry(0.45, 0.45, 0.05, 24).translate(x, 3.925, 0)),
  });

  const underfloor = () => shared({
    underframe: [[-4.9, -2.9, 0.42], [-2.6, -0.5, 0.36], [-0.2, 1.7, 0.45], [2, 4.9, 0.38]].map(([x0, x1, y]) => [x0 * CASES, x1 * CASES, y])
      .flatMap(([x0, x1, y]) => [block(x0, x1, y, SILL + 0.05, 0.5, HALF - 0.175), block(-x1, -x0, y, SILL + 0.05, 0.175 - HALF, -0.5)]),
  });

  /** Straight track for one car. The gauge is the clear distance between the rail heads. */
  function trackPanel() {
    const half = [[0.0325, 0], [0.0325, -0.036], [0.009, -0.05], [0.009, -0.118], [0.0635, -0.14], [0.0635, -0.153]];
    const rail = [...half, ...half.map(([x, y]) => [-x, y]).reverse()].map(([x, y]) => new Vector2(x, y));
    const sleepers = Math.round(PITCH / 0.606), step = PITCH / sleepers;
    return shared({
      wheel: [-1, 1].map((side) => across(rail, [], PITCH, -PITCH / 2).translate(0, 0, side * (GAUGE / 2 + 0.0325))),
      concrete: Array.from({ length: sleepers }, (_, i) => (i + 0.5) * step - PITCH / 2)
        .map((x) => block(x - 0.11, x + 0.11, -0.34, -0.155, -1 - WIDE, 1 + WIDE)),
    });
  }

  const kinds = { cab: shell(true), intermediate: shell(false) };
  const slide = doorLeaf(), cab = cabKit(), truck = bogie(), bellows = gangway(), hook = coupler(), unit = roofUnit(), cases = underfloor();
  const tread = sills && doorSill(), formation = new Group(), track = new Group(), panel = trackPanel();
  formation.name = "formation";
  track.name = "track";
  for (let n = 1; n <= CARS; n++) {
    const type = n === 1 || n === CARS ? "cab" : "intermediate";
    const { body, glazing, doors } = kinds[type];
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
    doors.forEach((at, i) => {
      for (const side of [-1, 1]) {
        const name = `${id}-door-${i + 1}-${side < 0 ? "n" : "p"}`;
        for (const turned of [true, false]) {
          car.add(slide("door-leaf", `${name}-${turned ? "a" : "b"}`, { x: at, z: side * (HALF - SKIN - 0.022), turned }));
        }
        if (tread) car.add(tread("door-sill", `${name}-sill`, { x: at, turned: side < 0 }));
      }
    });
    formation.add(car);
    track.add(panel("track", `track-${String(n).padStart(2, "0")}`, { x }));
  }
  const scene = new Scene();
  scene.add(formation, track);
  scene.updateMatrixWorld(true);
  return {
    scene, formation, pitch: PITCH,
    notes: {
      heights: `Heights are illustrative and drawn above the railhead: floor ${FLOOR} m, roof crown ${CROWN} m.`,
      bogies: `Bogies and wheels are illustrative: bogies ${BOGIE} m either side of the middle of the car, axle spacing ${2 * AXLE} m, wheels ${2 * WHEEL} m across.`,
      doorways: `${DOOR.width} m wide and ${DOOR_PITCH} m apart, each with two sliding door leaves, and ${CAB_SHIFT} m further from the cab on a cab car.`,
      windows: "Window sizes and positions are illustrative.",
      roof: "The roof curve, the one roof unit on each car and the cases below the floor are illustrative.",
      cab: "The cab end, its windscreen, lamps, skirt and crew doors are illustrative.",
      standing: `Each body stands in the middle of its nominal ${PITCH} m, and couplers are drawn to meet at the ${PITCH} m marks. The gaps between bodies follow from that and are not published.`,
      track: "The track is straight and level, for scale only. Rail section and sleepers are illustrative.",
    },
  };
}

/** The GLB of a drawn train, which carries `statement` with it, and what the model measures, for the receipt. */
export async function packTrain({ scene, formation, pitch }, { name, statement, copyright }) {
  scene.name = name;
  scene.userData = statement;
  // The exporter reads its own blobs with the browser's FileReader, which Node does not have.
  globalThis.FileReader = class {
    async readAsArrayBuffer(blob) {
      this.result = await blob.arrayBuffer();
      this.onloadend();
    }
  };
  const glb = Buffer.from(await new GLTFExporter().parseAsync(scene, { binary: true, trs: true, copyright }));
  const shapes = new Set();
  let triangles = 0;
  scene.traverse(({ isMesh, geometry }) => {
    if (!isMesh) return;
    shapes.add(geometry);
    triangles += geometry.index.count / 3;
  });
  const bodies = formation.children.map((car) => {
    const { min, max } = bounds(car.children.find(({ userData }) => userData.part === "body"));
    return { ...car.userData, centre: car.position.x, from: round(min.x), to: round(max.x), bodyLength: round(max.x - min.x), bodyWidth: round(max.z - min.z) };
  });
  const cars = bodies.map((car, i) => ({ ...car, gapToNext: i + 1 < bodies.length ? round(bodies[i + 1].from - car.to) : null }));
  const { min, max } = bounds(formation);
  return {
    glb,
    frame: {
      units: "m", axes: [`along the track, from car 1 to car ${cars.length}`, "up from the top of the rail", "across the track"],
      origin: "Middle of the train on the track centreline, at the top of the rail", placement: "None: not tied to any station, track or direction of travel",
    },
    lengths: { nominal: round(pitch * cars.length), bodyEnvelope: round(cars.at(-1).to - cars[0].from) },
    cars,
    model: {
      file: "formation.glb", bytes: glb.length, sha256: createHash("sha256").update(glb).digest("hex"), triangles,
      storedTriangles: [...shapes].reduce((sum, { index }) => sum + index.count / 3, 0),
      bounds: { min: min.toArray().map(round), max: max.toArray().map(round) },
    },
  };
}

/** The offline page. `words` is what it says about a train; without them it is the page of the Yamanote train. */
export async function formationPage({ title, receipt, glb, words }) {
  // Loaded only here, so that a refused definition is refused at once.
  const { build } = await import("vite");
  const built = await build({
    configFile: false, publicDir: false, logLevel: "error", root: import.meta.dirname,
    define: words ? {} : { "window.FORMATION.words": "undefined" },
    build: { write: false, lib: { entry: join(import.meta.dirname, "yamanote-formation-view.js"), formats: ["iife"], name: "FormationView" } },
  });
  const [bundle] = Array.isArray(built) ? built : [built];
  const [script] = bundle.output;
  if (bundle.output.length !== 1 || script.type !== "chunk") throw new Error("Expected one inline scene");
  const notice = await readFile(join(import.meta.dirname, "../node_modules/three/LICENSE"), "utf8");
  const payload = JSON.stringify({ receipt, data: glb.toString("base64"), words }).replaceAll("<", "\\u003c");
  return `<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>${title.replaceAll("&", "&amp;").replaceAll("<", "&lt;")} · GTEki</title></head>
<body><!-- ${notice} --><script>window.FORMATION=${payload};</script>
<script>${script.code.replace(/<\/script/gi, "<\\/script")}</script></body></html>`;
}

/** The full path of a new output directory, which must not be inside a repository. */
export async function privateDir(target) {
  const dir = resolve(target);
  for (let at = await realpath(dirname(dir)); ; at = dirname(at)) {
    if (existsSync(join(at, ".git"))) throw new Error(`Choose a directory outside any git repository, not one in ${at}`);
    if (at === dirname(at)) break;
  }
  return dir;
}

export async function writeFormation(dir, { glb, receipt, html }) {
  await mkdir(dir);
  await writeFile(join(dir, "formation.glb"), glb);
  await writeFile(join(dir, "formation.json"), JSON.stringify(receipt, null, 2) + "\n");
  await writeFile(join(dir, "index.html"), html);
}
