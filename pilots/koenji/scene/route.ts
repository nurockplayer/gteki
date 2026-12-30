// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
// Three metres, +x east and -z north. Only the replay starts by placing a body.
function p(id: string, x: number, y: number, z: number) { return { id, x, y, z }; }
export const passage = [
  p("south", 0, 0, 29), p("wideTurn", 0, 0, 1.85), p("ordinaryTurn", 0, 0, -0.835), p("north", 0, 0, -30),
];
// Where the minimap changes between ground and gates: a street end and a gate end 1 cm apart on each side of the lanes.
const gateApron = [p("apronSouth", 0, 0, 4.01), p("gateSouth", 0, 0, 4), p("gateNorth", 0, 0, -3), p("apronNorth", 0, 0, -3.01)];
const paid = p("paid", -8.5, 0, 0);
const wide = [passage[0]!, passage[1]!, p("gate", -5, 0, 1.85), p("insideWide", -8.5, 0, 1.85), paid];
const ordinary = [passage[3]!, passage[2]!, p("ordinary", -5, 0, -0.835), p("insideOrdinary", -8.5, 0, -0.835), paid];

function climb(id: string, x: number, y: number, z: number, dir: number) {
  // GLB bottom slab, 12 risers, intermediate slab, 13 risers, top slab.
  return [
    p(id + "Foot", x + dir * 0.8, y, z),
    p(id + "LowerLanding", x + dir * 4.4, y + 1.92, z),
    p(id + "UpperLanding", x + dir * 5.9, y + 1.92, z),
    p(id + "Head", x + dir * 9.8, y + 4, z),
  ];
}
const common = [...climb("hall", -11, 0, 0, -1), p("mezzanine", -23.7, 4, 0)];
function branch(id: string, z: number, x: number, dir: number) {
  return [p(id + "Turn", -23.7, 4, z), ...climb(id, x, 4, z, dir), p(id, x + 12 * dir, 8, z)];
}
const local = branch("local", 7.5, -26, -1), rapid = branch("rapid", -7.5, -21.4, 1);
export const route = [...wide, ...common, ...local];
export const rapidRoute = [...ordinary, ...common, ...rapid];
export const transfer = [...local].reverse().concat(common.at(-1)!, rapid);

// Break each side into legs shorter than the replay controller's 40 second limit.
function island(id: string, end: number, z: number) {
  const xs = [1 - end, -75, -37, 0, 37, 75, end - 1];
  return [1, -1].flatMap(s => (s === 1 ? xs : [...xs].reverse()).map(x => p(id + s + "x" + x, x, 8, z + 2.55 * s)));
}
const southPal = [
  passage[1]!, p("southTurn", 0, 0, 24.5), p("palGate", -17.5, 0, 24.5),
  p("palArch", -26, 0, 24.5), p("palShops", -26, 0, 32), p("palRecords", -26, 0, 43.5),
];
// K4: out from under the roof, over the crossing, then into the corner café,
// past the counter to the window bar. K8 carries the street on south.
const palLook = [
  southPal.at(-1)!, p("lookCrossing", -26, 0, 48.6), p("lookCafeFront", -26, 0, 56), p("lookSouth", -26, 0, 60),
];
const lookCafe = [palLook[2]!, p("cafeDoor", -21, 0, 56), p("cafeWindow", -21, 0, 52.4)];
const lookArms = [p("lookWest", -32.5, 0, 48.6), p("lookEast", -19.5, 0, 48.6)];
// K8: down LOOK street to the rail at the corner of Shin-koenji Exit 2, with a
// look into the side lane. The way back repeats every point.
const lookStreet = [
  palLook.at(-1)!, p("lookPubFront", -26, 0, 67.1), p("lookGuide", -26, 0, 75.35), p("lookLaneMouth", -26, 0, 85.3),
  p("lookLane", -20, 0, 85.3), p("lookLaneBack", -26, 0, 85.3), p("lookBooks", -26, 0, 92.4),
  p("lookArch", -26, 0, 102.58), p("lookCorner", -26, 0, 106.3), p("lookEnd", -26, 0, 110.75),
];
const lookReturn = [...lookStreet].reverse();
// K5: through the open vintage shop front, round the rack and back out.
const vintageOut = p("vintageOut", -26, 0, 31.9), vintageRoom = p("vintageRoom", -31.4, 0, 31.9);
const palVintage = [
  vintageOut, p("vintageDoor", -29.3, 0, 31.9), vintageRoom, p("vintageSouthAisle", -31.4, 0, 33.62),
  p("vintageBack", -34.7, 0, 33.62), p("vintageCoat", -34.7, 0, 32.8), p("vintageCurtain", -34.7, 0, 30.52),
  p("vintageNorthAisle", -31.4, 0, 30.52), vintageRoom, vintageOut,
];
// K6: up the real stairs to the record shop and round the middle bins.
const recordTop = p("recordTop", -10.75, 4, 38.75);
const palRecords = [
  p("recordOut", -26, 0, 38.75), p("recordDoor", -23, 0, 38.75), ...climb("record", -22.8, 0, 38.75, 1),
  recordTop, p("recordNorthAisle", -10.75, 4, 36.95), p("recordWindow", -8.5, 4, 36.95),
  p("recordSouthAisle", -8.5, 4, 40.7), p("recordTurn", -10.75, 4, 40.7), recordTop,
];
const recordReturn = [...palRecords].reverse();
// K7: under the short noren, along the counter and into the free place at the menu.
const pubAisle = p("pubAisle", -20.6, 0, 67.1);
const lookPub = [
  lookStreet[1]!, p("pubDoor", -23.5, 0, 67.1), p("pubRoom", -21.5, 0, 67.1), pubAisle,
  p("pubSouthSeats", -20.6, 0, 68.6), p("pubNorthSeats", -20.6, 0, 66.4), pubAisle,
];
const pubReturn = [...lookPub].reverse();
export const paths = { passage, gateApron, southPal, palVintage, palRecords, recordReturn, palLook, lookCafe, lookArms, lookStreet, lookReturn, lookPub, pubReturn, route, rapidRoute, transfer, localDeck: island("jb", 102, 7.5), rapidDeck: island("jc", 120, -7.5) };

export const blocked: { from: number[]; to: number[]; height?: number }[] = [
  { from: [-17.5, 0, 23.5], to: [-17.5, 0, 21.8] }, // PAL gate post
  { from: [-20, 0, 26], to: [-20, 0, 28] }, // shop window
  { from: [-27.1, 0, 30.9], to: [-29.7, 0, 30.9] }, // vintage shop door frame
  { from: [-27.1, 0, 32.91], to: [-29.7, 0, 32.91] },
  { from: [-26, 0, 33.55], to: [-28.1, 0, 33.55] }, // rack beside the door
  { from: [-34.7, 0, 32.8], to: [-32.95, 0, 32.8] }, // rack inside
  { from: [-32.95, 0, 33.62], to: [-32.95, 0, 32.8] },
  { from: [-32.95, 0, 30.52], to: [-32.95, 0, 32.8] },
  { from: [-34.7, 0, 33.62], to: [-35.73, 0, 33.62] }, // workbench
  { from: [-34, 0, 30.52], to: [-34, 0, 28.9] }, // side shelves
  { from: [-33.4, 0, 33.62], to: [-33.4, 0, 34.96] },
  { from: [-34.7, 0, 31.9], to: [-36.6, 0, 31.9] }, // back wall
  { from: [-24.2, 0, 38], to: [-22.6, 0, 38] }, // record shop: lightbox and display case beside the opening
  { from: [-24, 0, 39.75], to: [-22.6, 0, 39.75] },
  { from: [-18, 1.92, 38.75], to: [-18, 1.92, 37.4] }, // stair sides
  { from: [-18, 1.92, 38.75], to: [-18, 1.92, 40.12] },
  { from: [-11.8, 4, 37], to: [-13.1, 4, 37] }, // walls beside the stair head
  { from: [-11.8, 4, 40.55], to: [-13.1, 4, 40.55] },
  { from: [-10.75, 4, 38.75], to: [-9.55, 4, 38.75] }, // middle bins
  { from: [-8.5, 4, 38.75], to: [-6.75, 4, 38.75] }, // window bins
  ...[65.8, 68.4].flatMap(z => [
    { from: [-24.6, 0, z], to: [-22.9, 0, z] }, // pub: lattice window beside the opening, from the street and from inside
    { from: [-22.2, 0, z], to: [-23.6, 0, z] },
  ]),
  { from: [-20.6, 0, 67.1], to: [-19.2, 0, 67.1] }, // pub counter
  // Pub stools are 0.52 m high, so only the walker's lower body ray (0.5 m) stops on them, not the 0.62 m probe height.
  ...[65.6, 66.4, 67.8, 68.6].map(z => ({ from: [-20.6, 0, z], to: [-19.94, 0, z], height: 0.5 })), // pub stools
  ...[-1, 1].map(s => ({ from: [-20.6, 0, 67.1], to: [-20.6, 0, 67.1 + s * 2.9] })), // pub side walls
  ...[77.9, 99.7, 108.65].flatMap(z => [-1, 1].map(s => (
    { from: [-26, 0, z], to: [-26 + s * 3.2, 0, z] }))), // LOOK shopfronts and end railings
  ...[-1, 1].map(s => ({ from: [-20, 0, 85.3], to: [-20, 0, 85.3 + s * 2.6] })), // LOOK side lane
  { from: [-20, 0, 85.3], to: [-17.6, 0, 85.3] }, // planters closing the lane
  { from: [-27.9, 0, 110.75], to: [-27.9, 0, 112.5] }, // corner planters
  { from: [-24.1, 0, 110.75], to: [-24.1, 0, 112.5] },
  { from: [-26, 0, 110.75], to: [-26, 0, 112.5] }, // temporary middle railing
  { from: [-32, 0, 48.6], to: [-35, 0, 48.6] }, // west side street
  { from: [-20, 0, 48.6], to: [-17, 0, 48.6] }, // east side street
  { from: [-25, 0, 53], to: [-21.5, 0, 53] }, // café street window
  { from: [-21, 0, 50], to: [-21, 0, 52.4] }, // café crossing window
  { from: [-21, 0, 56], to: [-18, 0, 56] }, // café counter
  { from: [-3.4, 0, 1.01], to: [-5, 0, 1.01] }, // reader cabinet
  { from: [-3, 0, 8], to: [-5, 0, 8] }, // ticket machine
  { from: [3, 0, 2], to: [5, 0, 2] }, // east frontage
  { from: [-24, 4, 0], to: [-27, 4, 0] },
  { from: [-23, 4, -8], to: [-23, 4, -10] },
  { from: [-30, 8, 10], to: [-30, 8, 7.5] },
  { from: [-16, 8, -10], to: [-16, 8, -7.5] },
  ...[1, -1].flatMap(s => [
    { from: [3, 8, s * 10.5], to: [3, 8, s * 13] },
    { from: [3, 8, s * 4.5], to: [3, 8, s * 2] },
    ...[-1, 1].map(d => {
      const end = s === 1 ? 102 : 120;
      return { from: [d * (end - 2), 8, s * 10], to: [d * (end + 1), 8, s * 10] };
    }),
  ]),
];
