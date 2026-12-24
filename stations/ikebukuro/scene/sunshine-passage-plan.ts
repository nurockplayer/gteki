// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import type { Edge, Floor, Node, StationBundle } from "@gteki/schema";

// Local plan axes: u along the west frontage, v into the site, in metres.
export const sunshinePoint = (u: number, v: number): readonly [number, number] =>
  [592 - 0.55 * u + 0.835 * v, -19 + 0.835 * u + 0.55 * v];

// Preview dimensions, in renderer metres. The portal faces the existing
// shopping street just beyond Sunshine Vision. See docs/qa/ikebukuro-delivery.md.
const unit = 1 / Math.sqrt(10);
export const passage = {
  grade: 31.6, level: 27.1, galleryX: 490, galleryZ: -29, length: 96,
  floor: "sunshine-passage-b1",
  // Keep the real street rendering through the open end of the escalator
  // enclosure, even once the camera drops below the usual street gate.
  byFlight(x: number, y: number, z: number) {
    if (x < 471 || x > 490 || y < this.level || y > this.grade + 4) return false;
    const [a,b] = this.at(0,0), v = (x-a+3*(z-b))*unit;
    return v >= 6 && v <= 29 && Math.abs(3*(x-a)-(z-b))*unit < 4.45;
  },
  // u across the three escalators, v downhill. +u is left when descending.
  at(u: number, v: number): [number, number] {
    return [470 + (3 * (u + 4.8) + v) * unit, -53 + (3 * v - u - 4.8) * unit];
  },
};

// This disconnected model belongs to a rehearsal and its minimap only.
// Never append it to the station router, public search or step-free network.
export function passagePlan() {
  const { grade, level, floor, at, galleryX, galleryZ, length } = passage;
  const b1: Floor = { id: floor, operatorId: "public", ordinal: -1, intermediate: false, sourceLabels: [],
    elevationM: null, elevationSource: "unknown", renderElevationM: level, displayNames: [
      { lang: "ja", text: "地下通路 B1" }, { lang: "en", text: "Passage B1" },
    ] };
  const node = (key: string, [x, z]: [number, number], height: number): Node => ({
    id: "sunpass-" + key, position: { x, y: -z, z: height }, floorId: height === grade ? "street" : floor,
    kind: "junction", inOut: height === grade ? "outside" : "inside", sourceRefs: [],
  });
  const nodes = [
    node("bridge", [480.53, -56.51], grade),
    node("turn", at(0, 0), grade), node("upper", at(0, 12), grade),
    node("lower", at(0, 21), level), node("bend", at(0, 27), level),
    node("hall", [galleryX, galleryZ], level), node("west", [galleryX + length - 2, galleryZ], level),
  ];
  const edges = nodes.slice(1).map((end, i): Edge => {
    const start = nodes[i]!, a = start.position, b = end.position;
    const ride = start.floorId !== end.floorId;
    return {
      id: start.id + "__" + end.id, from: start.id, to: end.id,
      mode: ride ? "escalator" : "walk", direction: "both",
      geometry: [a, b], geometryZ: "symbolic", lengthM: Math.hypot(b.x-a.x, b.y-a.y, b.z!-a.z!),
      verification: "synthetic", closed: false, hours: null, paid: false, crossesFareBoundary: false,
      steps: ride, wheelchair: null,
      accessEvidence: { checkedDate: "2026-12-21", sourceIds: ["sunshine-city-en-access-2026-11"],
        method: "Operator describes the walk from outside Exit 35 via Sunshine Vision. No rail fare gate in the simulation. Operating status and usable lanes unknown." },
      geometryEvidence: { checkedDate: "2026-12-21", sourceIds: [], method: "Illustrative passage rehearsal only" },
    };
  });
  return { b1, nodes, edges };
}

// B1 rehearsal meets the existing Alpa bypass. Keep its original links,
// directions and closures all the way to the audience side of the stage.
export const westDoor: [number, number] = [611.37, -26.595]; // sunshinePoint(-17, 12)
export function alpaPlan(bundle: StationBundle) {
  const prefix = "depato-sunshine-city-alpa-B1-";
  const ids = ["bypass","odori-west","odori-turn","odori-east","fountain-entry","fountain-audience"].map(k => prefix+k);
  const hall: Node[] = [], links: Edge[] = [];
  for (const id of ids) {
    const n = bundle.nodes.find(n => n.id === id);
    if (!n || n.floorId !== prefix+"floor" || n.position.z !== passage.level) return null;
    const prev = hall.at(-1);
    if (prev) {
      const edge = bundle.edges.find(e => e.from === prev.id && e.to === id);
      if (!edge || edge.mode !== "walk" || edge.paid || edge.crossesFareBoundary) return null;
      links.push(edge);
    }
    hall.push(n);
  }
  const { galleryX, galleryZ, length, level } = passage;
  const stop = (key: string, [x,z]: [number,number]): Node => ({
    id: "alpa-"+key, position: { x, y: -z, z: level }, floorId: prefix+"floor",
    kind: "junction", inOut: "inside", sourceRefs: [],
  });
  const entry = [
    stop("west", [galleryX+length-2,galleryZ]), stop("left", [584,-37.5]),
    stop("bend", [594.815,-37.5]), stop("door", westDoor),
  ];
  const nodes = [...entry,...hall];
  const edges = entry.map((start, i): Edge => {
    const end = nodes[i+1]!, a = start.position, b = end.position;
    return { id: start.id+"__"+end.id, from: start.id, to: end.id,
      mode: "walk", direction: "both", geometry: [a,b], geometryZ: "symbolic",
      lengthM: Math.hypot(b.x-a.x,b.y-a.y), verification: "synthetic",
      hours: null, paid: false, closed: false, crossesFareBoundary: false, steps: false, wheelchair: null,
      accessEvidence: { checkedDate: "2026-12-22", sourceIds: ["sunshine-city-en-access-2026-11"],
        method: "Operator B1 visitor map. No rail fare gate in this simulation. On-site access and hours unverified." },
      geometryEvidence: { checkedDate: "2026-12-22", sourceIds: [],
        method: "B1 west desk to Alpa in the rehearsal only. Dimensions and access are unverified." } };
  });
  return { nodes, edges: [...edges,...links], entry, entryEdges: edges };
}

// The illustrated links stop at the existing floor circulation. Use the actual
// pair of one-way escalators and lift 1, never the B1 planetarium lift.
export const aquariumWay = {
  portal: sunshinePoint(-17,163),
  aisle: [sunshinePoint(4.3,113), sunshinePoint(4.3,124), sunshinePoint(-17,124),
    sunshinePoint(-17,158), sunshinePoint(-17,163), sunshinePoint(-17,168),
    [754,50], [768,34], [781.5,34], [781.5,36]] as const,
  plaza: "depato-sunshine-city-alpa-B1-fountain-audience",
  mart: "depato-sunshine-city-world-import-mart-",
};

export function aquariumPlan(bundle: StationBundle) {
  const { plaza, mart, aisle } = aquariumWay;
  const at = (id: string) => bundle.nodes.find(n => n.id === id);
  const start = at(plaza), join = at(mart+"B1-aisle"), roof = at(mart+"10F-roof");
  if (!start || !join || !roof || start.position.z !== passage.level || join.position.z !== passage.level) return null;
  const nodes: Node[] = [], edges: Edge[] = [];
  const stop = (like: Node, id: string, [x,z]: readonly [number,number]): Node => {
    const n: Node = { ...like, id: "aquarium-"+id, kind:"junction", position: { x, y:-z, z:like.position.z }, sourceRefs:[] };
    nodes.push(n);
    return n;
  };
  const connect = (path: Node[]) => path.slice(1).forEach((to,i) => {
    const from = path[i]!, a = from.position, b = to.position;
    edges.push({ id:from.id+"__"+to.id, from:from.id, to:to.id, mode:"walk", direction:"both",
      lengthM:Math.hypot(a.x-b.x,a.y-b.y), geometry:[a,b], geometryZ:"symbolic", verification:"synthetic",
      hours:null, paid:false, closed:false, crossesFareBoundary:false, steps:false, wheelchair:null,
      accessEvidence:{checkedDate:"2026-12-22",sourceIds:[],method:"Operator aquarium access diagram. Check service and local signs."},
      geometryEvidence:{checkedDate:"2026-12-22",sourceIds:[],method:"Illustrative mall rehearsal only. No surveyed path."} });
  });
  connect([start,...aisle.map((point,i) => stop(i<4 ? start : join, "b1-"+i, point)),join]);
  const end = stop(roof,"entrance",[795,40]);
  connect([roof,end]);
  return { nodes, edges, start, end };
}

export function passageMap(bundle: StationBundle) {
  if (!bundle.nodes.some(n => n.id === "sunshine-expressway-west")) return bundle;
  const { b1, nodes, edges } = passagePlan();
  const alpa = alpaPlan(bundle);
  const aquarium = aquariumPlan(bundle);
  return { ...bundle, floors: [...bundle.floors, b1], nodes: [...bundle.nodes, ...nodes, ...alpa?.entry ?? [], ...aquarium?.nodes ?? []],
    edges: [...bundle.edges, ...edges, ...alpa?.entryEdges ?? [], ...aquarium?.edges ?? []] };
}
