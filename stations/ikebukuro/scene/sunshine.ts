// Sunshine City street preview, 2026-11-26 JST.
// Exit 35 and Sunshine 60 Street: https://sunshinecity.jp/en/information/access.html
// West plaza, ALPA west entrance, Sunshine 60 lobby and World Import Mart north-side entrance:
// https://sunshinecity.jp/information/floor_map/1f.html
// Authored walk centreline and doorway offsets, aligned to the pinned PLATEAU roads/buildings
// (53394577). Grades are simplified to join the modeled exit and the existing street backing.
import { markPostFxEmitter, type BuildScene, type InteractableSpec, type SceneContext, type StationScene } from "@gteki/scene-api";
import type { Edge, Node, Poi, StationBundle } from "@gteki/schema";
import type { BufferGeometry, Camera, Mesh, MeshBasicMaterial, Object3D, Vector3 } from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { contactShadow } from "../../../apps/web/src/explorer/contactShadow.ts";
import { cutRegions, disposePortalCuts, type CutRegion, type PortalCutResources } from "../../../apps/web/src/explorer/portalCut.ts";
import floorData from "../data/depato-floors.json";
import { contextVisibleAt, createContextMaterial } from "./context.ts";
import { buildCrowd, buildShopkeepers } from "./crowd.ts";
import { buildExit35Street } from "./exit35-street.ts";
import { fivewayWalkers, greenWalkers, sun60Walkers } from "./exit35-walkers.ts";
import { buildFivewayCorners } from "./fiveway-corners.ts";
import { buildDepatoInterior } from "./depato/interior.ts";
import { depatoBundle, depatoLayout, readDepatoFloors, type DepatoInput, type PlanPoint } from "./depato/layout.ts";
import { wireIkebukuroFilmGrade } from "./film-grade-wiring.ts";
import { BAY_PLATE_M, bayPlateLabels, paintBayPlate, paintShutter, SHUTTER_HOOD, SHUTTER_SLAT_M } from "../../shared/shuttered-bay.ts";
import { buildShopStrip } from "./kit_shop_strip.ts";
import { LANDMARK_FACADE, LANDMARK_SIGN } from "./landmark-style.ts";
import { buildObservatoryArcade, observatoryArcadeBundle, observatoryArcadePlan, observatoryHall, observatoryLanding, sunshineGrade as grade, sunshinePoint as point } from "./sunshine-observatory-arcade.ts";
import { buildFountainPlaza, fountainPlazaBundle, fountainPlazaShell } from "./sunshine-fountain-plaza.ts";
import { buildSunshinePassage, passageCut } from "./sunshine-passage.ts";
import { buildAlpaWay } from "./sunshine-alpa.ts";
import { buildAquariumWay } from "./sunshine-aquarium-way.ts";
import { buildAquariumLobby } from "./sunshine-aquarium-lobby.ts";
import { buildAquariumEntrance } from "./sunshine-aquarium-entrance.ts";
import { aquariumWay, passage as passageLayout, westDoor } from "./sunshine-passage-plan.ts";

type Point = readonly [number, number];
const stores = [
  {
    id: "sunshine-city-60", ja: "サンシャイン60", en: "Sunshine 60",
    footprint: [[0, 0], [57, 0], [57, 84], [0, 84]],
    entrance: [15, 0], outward: [-0.835, -0.55], height: 21, color: LANDMARK_FACADE.F3_coolGrey,
  },
  {
    id: "sunshine-city-alpa", ja: "専門店街アルパ", en: "ALPA",
    footprint: [[-34, 12], [-5, 12], [-5, 88], [64, 88], [64, 163], [-36, 163], [-36, 72], [-34, 72]],
    entrance: [-17, 12], outward: [-0.835, -0.55], height: 16, color: LANDMARK_FACADE.F1_stoneBeige,
  },
  {
    id: "sunshine-city-world-import-mart", ja: "ワールドインポートマート", en: "World Import Mart",
    footprint: [[-79, 163], [-7, 163], [-7, 222], [-79, 222]],
    entrance: [-79, 204], outward: [0.55, -0.835], height: 48, color: LANDMARK_FACADE.F2_warmGrey,
  },
] as const;

const doorPoint = (store: typeof stores[number], distance: number): Point => {
  const [u, v] = store.entrance;
  const [x, z] = point(u, v);
  return [x + store.outward[0] * distance, z + store.outward[1] * distance];
};

const directory = "https://sunshinecity.jp/information/floor_map/";
const aquarium = "https://sunshinecity.jp/en/aquarium/access/";
const planetarium = "https://sunshinecity.jp/file/official/barrierfree/facility/manten.html";
const skyRestaurants = "https://sunshinecity.jp/en/facility/sky-restaurant.html";
const observatory = "https://sunshinecity.jp/observatory/access/";
const towerOffices = "https://co.sunshinecity.co.jp/file/pdf/about/ssc_katsuyo_book.pdf";

const escalators = (...landings: string[]): NonNullable<DepatoInput["flights"]> =>
  Object.fromEntries(landings.map(level => [level, "escalator"]));
const transferFloor = (level: string, source: string) => ({
  level, order: Number(level.slice(0, -1)), category: "other", label: { ja: "乗継フロア", en: "Transfer landing" },
  tenants: [], source, read: "2026-11-26",
});

// Public stops come from the recorded floor directory. The landings used solely
// to connect the published escalator runs do not get search entries.
const interiorSites: {
  site: typeof stores[number]; aisleX: number; from: number;
  flights: NonNullable<DepatoInput["flights"]>; transfer: string[];
  elevations: Record<string, number>;
  lifts: [string, string, number, string, string, string][];
}[] = [
  {
    site: stores[0], aisleX: 598, from: 4, transfer: ["2F"],
    flights: escalators("B1", "1F", "2F", "3F", "4F"),
    elevations: { "36F": 164, "58F": 242.9, "59F": 247, "60F": 251 },
    lifts: [
      ["4F", "5F", -4, "低層階", "Low-rise lift", directory],
      ["4F", "7F", 0, "低層階", "Low-rise lift", directory],
      ["4F", "8F", 4, "低層階", "Low-rise lift", directory],
      ["1F", "36F", 0, "オフィス", "Office lift", towerOffices],
      ["B1", "58F", -4, "スカイレストラン", "Sky restaurant lift", skyRestaurants],
      ["B1", "59F", 0, "スカイレストラン", "Sky restaurant lift", skyRestaurants],
      ["58F", "59F", 4, "スカイレストラン", "Sky restaurant lift", skyRestaurants],
      ["B1", "60F", observatoryLanding.x - 598, "展望台", "Observatory lift", observatory],
    ],
  },
  {
    site: stores[1], aisleX: 633, from: -20, transfer: [], elevations: {},
    flights: escalators("1F", "2F", "3F"), lifts: [],
  },
  {
    site: stores[2], aisleX: 786, from: 38, transfer: ["7F", "8F"],
    flights: { ...escalators("1F", "2F", "3F", "4F", "5F", "6F", "7F", "8F", "9F"), "10F": "stairs" },
    elevations: { "5F": grade + 19.3, "6F": grade + 25.1, "7F": grade + 31, "8F": grade + 36.8, "9F": grade + 42.6, "10F": grade + 48 },
    lifts: [
      ["1F", "9F", -5, "館内", "Building lift", directory],
      ["1F", "10F", 9, "水族館", "Aquarium lift", aquarium],
      ["B1", "10F", 3, "プラネタリウム", "Planetarium lift", planetarium],
    ],
  },
];

const floorStores = readDepatoFloors(floorData);
export function sunshineLayouts() {
  return interiorSites.map(({ site, aisleX, from, flights, elevations, transfer, lifts }) => {
    const store = floorStores.find(row => row.id === site.id)!;
    const roof = store.floors.find(floor => floor.level === "RF");
    const floors: DepatoInput["store"]["floors"] = store.floors.filter(floor => floor !== roof).map(floor =>
      roof && floor.level === "10F" ? { ...floor, tenants: [...floor.tenants, ...roof.tenants] } : floor);
    floors.push(...transfer.map(level => transferFloor(level, roof ? aquarium : directory)));
    const plan = depatoLayout({
      store: { ...store, floors },
      footprint: site.footprint.map(([u, v]) => [...point(u, v)] as PlanPoint),
      poiId: site.id, sourceId: "sunshine-city-en-access-2026-11", elevations: { "1F": grade, ...elevations },
      flights, lifts: lifts.map(([fromLevel, to, dx, ja, en, source]) =>
        ({ from: fromLevel, to, x: aisleX + dx, z: to === "60F" ? observatoryLanding.z : from + 18, label: { ja, en }, source })),
      ...(roof && { roof: { level: "10F", edgeX: aisleX + 6, label: { ja: `RF ${roof.label.ja}`, en: `RF ${roof.label.en}` } } }),
      circulation: { aisleX, from, to: from + 12 },
      ...(site.id === "sunshine-city-60" && { passage: { level: "B1", ...observatoryHall } }),
      retailBounds: { left: aisleX - 11, right: aisleX + 11, front: from - 12, back: from + 28 },
      entrances: [{ level: "1F", point: [...doorPoint(site, 0)], outsideNode: site.id, inward: [-site.outward[0], -site.outward[1]] }],
    });
    // Furnish the public concourse around the escalator without filling the entire building mass.
    plan.counters = plan.counters.filter(([x, z]) => Math.abs(x - aisleX) < 11 && z > from - 12 && z < from + 28 &&
      (lifts.length === 0 || z < from + 12 || z > from + 23));
    return { ...plan, plaza: site.id === "sunshine-city-alpa" ? fountainPlazaShell(point, plan) : undefined };
  });
}

const westCorner = "sunshine-city-west-corner";
const plaza = "sunshine-city-west-plaza";
const approach: [string, Point, number?][] = [
  ["sunshine-exit-apron", [161, -13], 31.35],
  ["sunshine-green-street", [195, 12]],
  ["sunshine-green-street-turn", [218, 27]],
  ["sunshine-60-street", [231, 24]],
  ["sunshine-60-street-mid", [351, -11]],
  ["sunshine-expressway-west", [470, -53]],
  ["sunshine-expressway-east", [509, -66]],
  ["sunshine-crossing-north", [512, 25]],
  ["sunshine-crossing-west", [528, 24]],
  ["sunshine-crossing-east", [547, 35]],
  [westCorner, [590, -33]],
  [plaza, [599, -26]],
];
const northSide: [string, Point][] = [
  ["sunshine-west-side", [606, -57]],
  ["sunshine-north-corner", [631, -96]],
  ["sunshine-north-side", [674, -71]],
  ["sunshine-prince-crossing", [719, -41]],
  ["sunshine-import-mart-side", [760, -14]],
  ["sunshine-import-mart-apron", [809, 19]],
];

const sourceIds = ["sunshine-city-en-access-2026-11", "plateau-13116-tran-53394577", "plateau-13116-bldg-53394577"];
const evidence = {
  sourceIds, checkedDate: "2026-11-26",
  method: "Authored exterior preview aligned to PLATEAU streets and building masses; entrance identities from Sunshine City's official 1F map.",
};

export function sunshineBundle(bundle: StationBundle): StationBundle {
  const street = bundle.nodes.find(n => n.id === "x35")!;
  const nodes: Node[] = [];
  const edges: Edge[] = [];
  function addPath(start: Node, points: readonly [string, Point, number?][]) {
    let from = start;
    for (const [id, [x, z], y = grade] of points) {
      const to: Node = { id, floorId: "street", position: { x, y: -z, z: y }, kind: "junction", inOut: "outside", sourceRefs: [] };
      nodes.push(to);
      edges.push({
        id: `${from.id}__${id}`, from: from.id, to: id, direction: "both", mode: "walk",
        geometry: [from.position, to.position],
        lengthM: Math.hypot(x - from.position.x, -z - from.position.y, y - from.position.z!),
        paid: false, crossesFareBoundary: false, wheelchair: null, steps: false, closed: false, hours: null,
        verification: "verified", geometryEvidence: evidence, accessEvidence: { ...evidence, sourceIds: [] },
      });
      from = to;
    }
    return from;
  }
  const entrancePlaza = addPath(street, approach);
  const corner = nodes.find(n => n.id === westCorner)!;
  const [tower, alpa, mart] = stores;
  const doors = [
    addPath(entrancePlaza, [["sunshine-tower-apron", doorPoint(tower, 12)], [tower.id, doorPoint(tower, 1)]]),
    addPath(entrancePlaza, [[alpa.id, doorPoint(alpa, 1)]]),
    addPath(corner, [...northSide, [mart.id, doorPoint(mart, 1)]]),
  ];
  const stops: Poi[] = stores.map((store, i) => ({
    id: store.id, category: "shop", names: [{ lang: "ja", text: store.ja }, { lang: "en", text: store.en }],
    aliases: [], floorId: "street", displayPosition: doors[i]!.position, connectorNodeIds: [store.id],
    paid: false, evidence,
  }));
  const pois = bundle.pois.map(p => p.id !== "landmark-sunshine-city" ? p : {
    ...p, displayPosition: entrancePlaza.position, connectorNodeIds: [plaza], aliases: [], evidence, notes: [],
  });
  const interiors = sunshineLayouts().reduce((current, plan) => {
    const interior = depatoBundle(current, plan);
    const store = plan.input.store;
    const floors: Poi[] = floorData.stores.find(row => row.id === store.id)!.floors.map(floor => {
      const destination = floor.level === "RF" ? "10F-roof" : `${floor.level}-aisle`;
      const goal = interior.nodes.find(n => n.id === `depato-${store.id}-${destination}`)!;
      return {
        id: `${store.id}-${floor.level}`, category: "shop", floorId: goal.floorId,
        names: [{ lang: "ja", text: `${store.name.ja} ${floor.level}` }, { lang: "en", text: `${store.name.en} ${floor.level}` }],
        aliases: [{ lang: "ja", text: floor.label.ja }, { lang: "en", text: floor.label.en }],
        displayPosition: goal.position, connectorNodeIds: [goal.id], paid: false,
        evidence: { ...evidence, method: `Public floor and vertical-link type from the Sunshine City directory; interior geometry is illustrative. ${floor.source}` },
      };
    });
    // The original search entries still end outside. Only floor-specific searches route inside.
    const withFloors = { ...interior, pois: [...current.pois, ...floors] };
    return store.id === alpa.id ? fountainPlazaBundle(withFloors, point) : withFloors;
  }, { ...bundle, nodes: [...bundle.nodes, ...nodes], edges: [...bundle.edges, ...edges], pois: [...pois, ...stops] });
  return observatoryArcadeBundle(interiors, observatoryArcadePlan());
}

function streetSurface(ctx: SceneContext) {
  const { THREE } = ctx;
  const vertices: number[] = [];
  const append = (a: number[], b: number[], c: number[]) => vertices.push(...a, ...b, ...c);
  const render = (p: Node["position"]) => ctx.enuToRenderer({ ...p, z: p.z! });
  for (const edge of ctx.bundle.edges) {
    if (!edge.to.startsWith("sunshine-")) continue;
    const [a, b] = edge.geometry!.map(render);
    const dx = b![0] - a![0], dz = b![2] - a![2];
    const length = Math.hypot(dx, dz);
    const first = edge.from === "x35";
    // Meet the open stair lip at its own width. Overlap adjoining slabs at street corners.
    const end = (p: readonly number[], shift: number, width: number, side: number) =>
      [p[0]! + (dx * shift + dz * width * side) / length, p[1]!, p[2]! + (dz * shift - dx * width * side) / length];
    const a0 = end(a!, first ? -0.12 : -2.1, first ? 0.9 : 2.1, -1);
    const a1 = end(a!, first ? -0.12 : -2.1, first ? 0.9 : 2.1, 1);
    const b0 = end(b!, 2.1, 2.1, -1), b1 = end(b!, 2.1, 2.1, 1);
    append(a0, b0, a1);
    append(a1, b0, b1);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  geometry.computeVertexNormals();
  const material = new THREE.MeshBasicMaterial({ color: 0x777874, side: THREE.DoubleSide, fog: false });
  const street = new THREE.Mesh(geometry, material);
  street.name = "sunshine-city-walkable-street";
  return street;
}

function buildStreetDressing(ctx: SceneContext, env: StationScene["generatedMeshEnvMap"]) {
  const { THREE } = ctx;
  const root = new THREE.Group();
  root.name = "sunshine-60-dori-street-dressing";
  root.visible = false;
  // The straight ground-floor faces on either side of the block share this axis.
  const yaw = Math.atan(0.36);
  const near = -44, far = 27, drain = 4.8;
  const block = new THREE.Group();
  block.name = "sunshine-60-entrance-paving";
  block.position.set(260, grade, 16.6);
  block.rotation.y = yaw;
  root.add(block);

  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const ink = canvas.getContext("2d")!;
  ink.fillStyle = "#8b8279";
  ink.fillRect(0, 0, 128, 128);
  const stone = ["#baa999", "#bcafa1", "#ac9e94", "#b4a8a2", "#bcaea0", "#b6a599"];
  for (let row = 0; row < 4; row++) {
    for (let col = -1; col < 4; col++) {
      ink.fillStyle = stone[(row * 3 + col + 1) % stone.length]!;
      ink.fillRect(col * 32 + (row % 2) * 16 + 1, row * 32 + 1, 30, 30);
    }
  }
  const paving = new THREE.CanvasTexture(canvas);
  paving.colorSpace = THREE.SRGBColorSpace;
  paving.wrapS = paving.wrapT = THREE.RepeatWrapping;
  paving.anisotropy = Math.min(4, ctx.renderer.capabilities.getMaxAnisotropy());
  const pavingMaterial = new THREE.MeshBasicMaterial({ map: paving, vertexColors: true, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  const furnitureParts: BufferGeometry[] = [], pavingParts: BufferGeometry[] = [];
  const tint = (part: BufferGeometry, colour: number) => {
    const c = new THREE.Color(colour);
    const colors = new Float32Array(part.getAttribute("position").count * 3);
    for (let i = 0; i < colors.length; i += 3) c.toArray(colors, i);
    part.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    return part;
  };
  const add = (part: BufferGeometry, colour: number, x: number, y: number, z: number) => {
    tint(part, colour).translate(x, y, z);
    const unindexed = part.index ? part.toNonIndexed() : part;
    if (unindexed !== part) part.dispose();
    furnitureParts.push(unindexed);
  };
  const flat = (length: number, width: number) => new THREE.PlaneGeometry(length, width).rotateX(-Math.PI / 2);
  const pave = (part: BufferGeometry, colour: number, repeatX: number, repeatZ: number) => {
    const p = part.getAttribute("position"), uv = part.getAttribute("uv");
    for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / repeatX, p.getZ(i) / repeatZ);
    pavingParts.push(tint(part, colour));
  };
  const box = (x: number, y: number, z: number, l: number, h: number, w: number, c: number) =>
    add(new THREE.BoxGeometry(l, h, w), c, x, y, z);
  const post = (x: number, y: number, z: number, r: number, h: number, c: number) =>
    add(new THREE.CylinderGeometry(r, r, h, 8), c, x, y, z);
  const middle = (near + far) / 2;
  pave(flat(far - near, drain * 2).translate(middle, 0, 0), 0xdcd9d4, 2, 1.45);

  // The outer paving follows the two shop returns at the near end of the block.
  const edges: readonly Point[][] = [
    [[near, -8.7], [-15, -8.7], [-5, -14.38], [-2.07, -10.28], [2.61, -8.30], [far, -8.30]],
    [[near, 8.7], [-20, 8.7], [-14.01, 12.98], [-8.69, 8.34], [far, 8.31]],
  ];
  for (const [i, edge] of edges.entries()) {
    const side = i === 0 ? -1 : 1;
    const z = side * drain;
    for (let j = 1; j < edge.length; j++) {
      const [x0, outer0] = edge[j - 1]!;
      const [x1, outer1] = edge[j]!;
      const slab = flat(x1 - x0, 1);
      const p = slab.getAttribute("position");
      for (let v = 0; v < p.count; v++) {
        const x = p.getX(v) + (x0 + x1) / 2;
        const outer = p.getX(v) < 0 ? outer0 : outer1;
        const cross = p.getZ(v) * side > 0 ? outer : z;
        p.setXYZ(v, x, 0, cross);
      }
      pave(slab, 0xffffff, 1.6, 1.6);
    }
    // The cross-street occupies the first part of the slab. Start the
    // longitudinal drains past the far gutter, clear of the zebra.
    const start = -17.2;
    add(flat(far - start, 0.19), 0x827b70, (far + start) / 2, 0.005, z);
    for (let x = start + 0.2; x < far; x += 0.40) add(flat(0.038, 0.14), 0x514d47, x, 0.009, z);
    const lamp = side < 0 ? 5 : -10;
    post(lamp, 1.93, z + side * 0.47, 0.068, 3.86, 0x535d5b);
    box(lamp, 3.81, z + side * 0.07, 0.09, 0.08, 0.89, 0x535d5b);
    box(lamp, 3.76, z - side * 0.41, 0.32, 0.12, 0.28, 0xcac7ba);
  }
  for (const z of [-4.3, -2.9, -1.45, 0.65, 2.45, 4.25]) {
    post(far - 1.3, 0.39, z, 0.095, 0.78, 0x4d5957);
    post(far - 1.3, 0.69, z, 0.098, 0.07, 0xd6c7a2);
  }
  // Signal housings and short guard rails at the two waiting areas.
  // Unlit lenses: this illustration cannot tell a visitor when to cross.
  for (const [x, z, sign] of [[-43.2, 3.8, 1], [-16.5, -8, -1], [-16.5, 3.8, -1]] as const) {
    const steel = 0x394048;
    post(x, 2.97, z, .086, 5.94, steel);
    post(x, .43, z, .139, .86, 0x555754);
    for (const h of [.24, .77, 2.78, 3.41, 5.17, 5.75]) post(x, h, z, .109, .066, 0xb8b8ad);
    box(x, 3.07, z, .15, .74, .95, steel);
    const side = z < 0 ? 1 : -1;
    for (const y of [2.89, 3.25]) {
      box(x + sign * .095, y, z + side * .38, .23, .35, .36, 0x222831);
      box(x + sign * .25, y + .14, z + side * .38, .24, .045, .36, steel);
      add(new THREE.CylinderGeometry(.123, .123, .025, 12).rotateZ(Math.PI / 2),
        0x38424a, x + sign * .22, y, z + side * .38);
    }
    if (z < 0) continue;
    box(x + sign * 2, 5.23, z, 4.08, .11, .107, steel);
    add(new THREE.BoxGeometry(3.33, .06, .06).rotateZ(-sign * .16), steel, x + sign * 1.64, 5.5, z);
    box(x + sign * 3.29, 5.05, z, 1.39, .45, .27, steel);
    for (const d of [2.85, 3.29, 3.73]) {
      add(new THREE.CylinderGeometry(.143, .143, .14, 12).rotateX(Math.PI / 2), 0x272f37, x + sign * d, 5.05, z - .18);
    }
    for (const a of [0, 1.45, 2.90, 4.35]) post(x, .46, z + a, .048, .92, steel);
    for (const y of [.34, .88]) box(x, y, z + 2.175, .055, .06, 4.35, steel);
  }
  const tube = (from: [number, number, number], to: [number, number, number], radius: number, colour: number) => {
    const a = new THREE.Vector3(...from), b = new THREE.Vector3(...to);
    const axis = b.clone().sub(a);
    const part = new THREE.CylinderGeometry(radius, radius, axis.length(), 8);
    part.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis.normalize()));
    const center = a.lerp(b, 0.5);
    add(part, colour, center.x, center.y, center.z);
  };
  // The rack, cycle and shop furniture sit outside the through walking line.
  for (const z of [-7.80, -7.17]) {
    const rack = 0x737f7d;
    post(-14.9, 0.32, z, 0.036, 0.64, rack);
    post(-13.95, 0.32, z, 0.036, 0.64, rack);
    tube([-14.9, 0.64, z], [-13.95, 0.64, z], 0.036, rack);
  }
  const bikeZ = -6.93, bikeMetal = 0x354440, bikePaint = 0x438472;
  for (const x of [-15, -13.88]) {
    add(new THREE.TorusGeometry(0.317, 0.025, 6, 24), 0x363738, x, 0.342, bikeZ);
    add(new THREE.TorusGeometry(0.292, 0.011, 6, 24), 0xadafab, x, 0.342, bikeZ);
    for (const a of [0, Math.PI / 3, 2 * Math.PI / 3]) {
      const dx = 0.278 * Math.cos(a), dy = 0.278 * Math.sin(a);
      tube([x - dx, 0.342 - dy, bikeZ], [x + dx, 0.342 + dy, bikeZ], 0.006, 0x969894);
    }
  }
  const rear: [number, number, number] = [-13.88, 0.342, bikeZ];
  const crank: [number, number, number] = [-14.23, 0.36, bikeZ];
  const saddle: [number, number, number] = [-14.12, 0.86, bikeZ];
  const stem: [number, number, number] = [-14.84, 0.81, bikeZ];
  for (const [a, b] of [[rear, crank], [rear, saddle], [crank, saddle], [crank, stem], [saddle, stem]] as const) {
    tube(a, b, 0.026, bikePaint);
  }
  tube(stem, [-15, 0.342, bikeZ], 0.026, bikeMetal);
  tube(stem, [-14.81, 0.98, bikeZ], 0.022, bikeMetal);
  tube([-14.81, 0.98, bikeZ - 0.20], [-14.81, 0.98, bikeZ + 0.20], 0.02, bikeMetal);
  box(saddle[0], 0.90, bikeZ, 0.23, 0.056, 0.15, 0x343333);

  for (const z of [-7.30, -6.72]) {
    tube([-11.94, 0.04, z], [-11.68, 0.94, z], 0.032, 0x70513d);
    tube([-11.43, 0.04, z], [-11.68, 0.94, z], 0.032, 0x70513d);
  }
  add(new THREE.BoxGeometry(0.065, 0.69, 0.66).rotateZ(-0.28), 0x765541, -11.78, 0.57, -7.01);
  add(new THREE.BoxGeometry(0.012, 0.57, 0.54).rotateZ(-0.28), 0x315950, -11.817, 0.581, -7.01);
  for (const [y, width] of [[0.75, 0.31], [0.64, 0.39], [0.53, 0.33], [0.45, 0.27]] as const) {
    add(new THREE.BoxGeometry(0.006, 0.018, width).rotateZ(-0.28), 0xe9d8ae, -11.828 + (y - 0.58) * 0.28, y, -7.01);
  }
  box(-8.55, 0.24, -7.05, 1.65, 0.48, 0.76, 0x6e7270);
  box(-8.55, 0.49, -7.05, 1.72, 0.075, 0.82, 0x89857a);
  for (const [x, h, colour] of [[-9.06, 0.69, 0x61774b], [-8.55, 0.78, 0x789358], [-8.04, 0.67, 0x536e52]] as const) {
    add(new THREE.IcosahedronGeometry(0.37, 1).scale(1, 0.85, 0.89), colour, x, h, -7.05);
  }
  const furnitureMaterial = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  const furniture = mergeGeometries(furnitureParts)!;
  const slabs = mergeGeometries(pavingParts)!;
  block.add(new THREE.Mesh(furniture, furnitureMaterial), new THREE.Mesh(slabs, pavingMaterial));
  for (const part of [...furnitureParts, ...pavingParts]) part.dispose();

  const { pedestrians, crossing } = fivewayWalkers(grade, yaw);
  const eye = new THREE.Vector3();
  const crowd = buildCrowd(THREE, [], (x, y, z) => new THREE.Vector3(...ctx.enuToRenderer({ x, y, z })),
    0, env ?? null, {}, "midday", [], contactShadow(0.38, 0.36), [...pedestrians, ...greenWalkers(), ...crossing, ...sun60Walkers(grade, eye)]);
  root.add(crowd.group);
  return {
    root,
    update(dt: number, elapsed: number, camera: Camera) {
      const { x, y, z } = camera.position;
      // On the return the entrance slabs are in front of the camera
      // all the way from the overpass. Culling them exposes the ground below.
      block.visible = x > 185 && (x < 325 || (x < 510 && Math.abs(z + 11 + (x - 351) * 42/119) < 32));
      root.visible = (block.visible || (x > 130 && x <= 185 && z > -44 && z < 38)) &&
        (contextVisibleAt(y, grade) || passageLayout.byFlight(x,y,z));
      eye.copy(camera.position);
      if (root.visible) crowd.update(dt, elapsed, camera.position);
    },
    dispose() {
      crowd.dispose();
      furniture.dispose();
      slabs.dispose();
      furnitureMaterial.dispose();
      pavingMaterial.dispose();
      paving.dispose();
    },
  };
}

/**
 * 60-dori ground-floor frontage, renderer x/z edges identical in the two PLATEAU tiers, each split into bays. No
 * tenant at any of these bays is verified in gteki/pois.json, so the shop bays are shuttered (digital-twin standard
 * §3, lead-decision #2255, 2026-12-16 JST): the shared shutter in the facade's wall colour with a bay number plate,
 * no name, poster or lit window. Lobby and service doors keep their own finish.
 */
export const STREET_FRONTAGE: readonly (readonly [Point, Point, readonly ("lobby" | "shutter" | "service")[]])[] = [
  [[250.712, -4.820], [250.443, 4.761], ["service", "shutter"]],
  [[250.443, 4.761], [254.567, 7.626], ["lobby"]],
  [[254.567, 7.626], [259.648, 7.920], ["shutter", "shutter"]],
  [[259.648, 7.920], [274.003, 2.781], ["lobby", "shutter", "service"]],
  [[267.617, 22.611], [254.642, 27.378], ["shutter", "shutter"]],
  [[254.642, 27.378], [251.209, 33.552], ["lobby", "shutter"]],
  [[251.209, 33.552], [250.901, 35.273], ["service"]],
];

function buildStreetFrontage(ctx: SceneContext) {
  const { THREE } = ctx;
  /** The facade's own wall colour, which the shutters take. */
  const wall = "#70695f";
  const accents = { lobby: "#404650", shutter: wall, service: "#424e48" } as const;
  // One cell per shuttered bay with its number plate painted on the shutter box, so a plate costs no geometry; the
  // lobby and service cells follow. Same canvas size as before, the cells share it.
  // Each shuttered bay's width (m), in face order, so its plate is painted at its true size.
  const widths = STREET_FRONTAGE.flatMap(([a, b, bays]) => bays.filter((finish) => finish === "shutter")
    .map(() => Math.hypot(b[0] - a[0], b[1] - a[1]) / bays.length));
  const labels = bayPlateLabels(widths.length);
  const cells = [...labels.map((label, i) => ["shutter", label, widths[i]!] as const), ["lobby", "", 0] as const,
    ["service", "", 0] as const];
  const cols = Math.ceil(Math.sqrt(cells.length));
  const size = ctx.quality === "low" ? 512 : 1024;
  const cell = Math.floor(size / cols);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ink = canvas.getContext("2d")!;
  const rect = (x: number, y: number, w: number, h: number, fill: string | CanvasGradient) => {
    ink.fillStyle = fill;
    ink.fillRect(x, y, w, h);
  };
  const glaze = (x: number, y: number, w: number, h: number, warm: boolean) => {
    const tint = ink.createLinearGradient(x, y, x + w * 0.45, y + h);
    tint.addColorStop(0, warm ? "#5c5345" : "#303e48");
    tint.addColorStop(0.22, warm ? "#e5cc9d" : "#667b81");
    tint.addColorStop(1, warm ? "#8b7860" : "#303a45");
    rect(x - 4, y - 5, w + 8, h + 10, "#262a2b");
    rect(x, y, w, h, tint);
    rect(x, y, w, 5, "#343337");
  };
  const litEntry = (x: number, y: number, w: number, h: number) => {
    const backdrop = ink.createLinearGradient(x, y, x, y + h);
    backdrop.addColorStop(0, "#aec9cc");
    backdrop.addColorStop(0.45, "#c9e0de");
    backdrop.addColorStop(1, "#617d83");
    rect(x - 4, y - 5, w + 8, h + 10, "#343638");
    rect(x, y, w, h, backdrop);
    rect(x + w * 0.14, y + h * 0.12, w * 0.72, 5, "#edfbf3");
    rect(x + w * 0.13, y + h * 0.25, w * 0.74, h * 0.54, "#9ab5b6");
    rect(x + w * 0.18, y + h * 0.27, w * 0.64, h * 0.45, "#bdcfcb");
    rect(x, y + h * 0.84, w, 3, "#829ca1");
  };
  // The shutter's rect in the 320-unit cell: below the fascia band, between the facade's side margins.
  const shutterBox = { x: 11, y: 66, w: 298, h: 243 };
  cells.forEach(([finish, label, width], i) => {
    ink.setTransform(cell / 320, 0, 0, cell / 320, (i % cols) * cell, Math.floor(i / cols) * cell);
    // Fascia and mullions share the existing facade's horizontal band.
    const band = 51;
    rect(0, 0, 320, 320, wall);
    rect(0, 0, 320, band, accents[finish]);
    rect(0, band, 320, 4, "#c3b6a2");
    rect(0, band + 4, 320, 7, "#363637");
    rect(0, 309, 320, 11, "#57534d");
    if (finish === "lobby") {
      glaze(17, 71, 286, 45, true);
      litEntry(17, 126, 139, 183);
      litEntry(164, 126, 139, 183);
      for (const x of [140, 172]) rect(x, 216, 8, 27, "#dac4a1");
    } else if (finish === "shutter") {
      const { x, y, w, h } = shutterBox;
      paintShutter(ink, x, y, w, h, wall, Math.round(h / 320 * 3.4 / SHUTTER_SLAT_M));
      // The plate on the shutter box, 5 cm in from the right-hand rail; the cell spans the bay's width by 3.4 m.
      const pw = BAY_PLATE_M.width / width * 320, ph = BAY_PLATE_M.height / 3.4 * 320;
      paintBayPlate(ink, x + w - w * 0.025 - 0.05 / width * 320 - pw, y + h * SHUTTER_HOOD / 2 - ph / 2, pw, ph, label);
    } else {
      glaze(11, 72, 298, 37, false);
      rect(11, 115, 298, 195, "#44494a");
      rect(29, 124, 262, 190, "#555b5a");
      rect(212, 214, 26, 4, "#bfad8e");
    }
  });
  const toAtlas = (geometry: BufferGeometry, index: number) => {
    const uv = geometry.getAttribute("uv");
    for (let v = 0; v < uv.count; v++) {
      uv.setXY(v, ((index % cols) * cell + 0.5 + uv.getX(v) * (cell - 1)) / canvas.width,
        1 - (Math.floor(index / cols) * cell + 0.5 + (1 - uv.getY(v)) * (cell - 1)) / canvas.height);
    }
  };

  // The context band runs from 32.5 + 2.8 m to 32.5 + 3.4 m.
  const top = 35.9;
  let plate = 0;
  const panels = STREET_FRONTAGE.flatMap(([a, b, bays]) => {
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const yaw = Math.atan2(-dz, dx);
    const length = Math.hypot(dx, dz) / bays.length;
    return bays.flatMap((finish, index) => {
      const t = (index + 0.5) / bays.length;
      const centre = (offset: number) => [a[0] + dx * t + Math.sin(yaw) * offset, (grade + top) / 2, a[1] + dz * t + Math.cos(yaw) * offset] as const;
      // Offset the face by 8 mm to resolve depth against the backing wall.
      const panel = new THREE.PlaneGeometry(length, top - grade).rotateY(yaw).translate(...centre(0.008));
      toAtlas(panel, finish === "shutter" ? plate++ : cells.findIndex(([f]) => f === finish));
      return [panel];
    });
  });
  const geometry = mergeGeometries(panels)!;
  for (const panel of panels) panel.dispose();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.MeshBasicMaterial({ map: texture, toneMapped: false });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = "sunshine-60-dori-frontage";
  return { mesh, dispose() { geometry.dispose(); material.dispose(); texture.dispose(); } };
}

export async function buildSunshineScene(ctx: SceneContext, base: BuildScene, detailStores: ReturnType<typeof buildDepatoInterior>[]): Promise<StationScene> {
  const { THREE } = ctx;
  let landmarks: Object3D | null = null;
  const towerVertices: number[] = [], neighbours: number[] = [];
  const triangles = (vertices: number[]) => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
    geometry.computeVertexNormals();
    return geometry;
  };
  const scene = await base({ ...ctx, loadGlb: async uri => {
    const loaded = await ctx.loadGlb(uri);
    if (uri !== "assets/ikebukuro_landmarks_next.glb") return loaded;
    landmarks = loaded.scene;
    const backing = landmarks.getObjectByName("sunshine") as Mesh;
    const original = backing.geometry.getAttribute("position");
    for (let i = 0; i < original.count; i += 3) {
      const x = (original.getX(i) + original.getX(i + 1) + original.getX(i + 2)) / 3 - 592;
      const z = (original.getZ(i) + original.getZ(i + 1) + original.getZ(i + 2)) / 3 + 19;
      const u = -0.55 * x + 0.835 * z, v = 0.835 * x + 0.55 * z;
      const highest = Math.max(original.getY(i), original.getY(i + 1), original.getY(i + 2));
      const target = u > 0 && u < 58 && v > 0 && v < 86 && highest > 53 ? towerVertices
        : v > 228 || (u < -36 && v > 87 && v < 161) ? neighbours : null;
      if (target) for (let j = i; j < i + 3; j++) target.push(original.getX(j), original.getY(j), original.getZ(j));
    }
    // Clear the replaced podium before the base scene copies the backing into camera blockers.
    backing.geometry.dispose();
    backing.geometry = triangles([...towerVertices, ...neighbours]);
    return loaded;
  } });

  const group = new THREE.Group();
  group.name = "sunshine-city-exteriors";
  const street = streetSurface(ctx);
  const facades: Mesh<BufferGeometry, MeshBasicMaterial>[] = [];
  let towerShaft: Mesh | null = null;
  const overlays = stores.map(store => {
    const footprint = new THREE.Shape(store.footprint.map(([u, v]) => {
      const [x, z] = point(u, v);
      return new THREE.Vector2(x, -z);
    }));
    const mass: BufferGeometry = new THREE.ExtrudeGeometry(footprint, { depth: store.height, bevelEnabled: false });
    mass.rotateX(-Math.PI / 2);
    mass.translate(0, grade - 0.35, 0);
    if (store.id === stores[0].id) mass.deleteAttribute("uv");
    mass.clearGroups();
    const material = createContextMaterial(THREE, { color: new THREE.Color(store.color).getHex(), streetY: grade, facade: true });
    material.fog = false;
    const facade = new THREE.Mesh(mass, material);
    facade.name = `sunshine-facade:${store.id}`;
    facades.push(facade);

    const canvas = document.createElement("canvas");
    canvas.width = 512;
    canvas.height = 256;
    const g = canvas.getContext("2d")!;
    const alpa = store.id === "sunshine-city-alpa";
    const width = alpa ? 8 : 10;
    const height = alpa ? 4 : 4.65;
    if (alpa) {
      g.fillStyle = LANDMARK_SIGN.band;
      g.fillRect(0, 0, 512, 256);
      g.fillStyle = "#445761";
      for (let x = 18; x < 480; x += 120) g.fillRect(x, 91, 113, 163);
    } else {
      const tower = store.id === "sunshine-city-60";
      g.fillStyle = store.color;
      g.fillRect(0, 0, 512, 256);
      for (const x of [12, 384]) {
        g.fillStyle = "#445761";
        g.fillRect(x, 105, 116, 144);
        g.fillStyle = "#667983";
        g.fillRect(x, 105, 116, 39);
        g.fillStyle = store.color;
        g.fillRect(x + 56, 105, 4, 144);
      }
      g.fillStyle = tower ? "#3F484E" : LANDMARK_SIGN.band;
      g.fillRect(74, 15, 364, 79);
      g.fillRect(121, 94, 270, 17);
      for (const x of [124, 359]) {
        g.fillRect(x, 111, 29, 145);
        g.fillStyle = tower ? "#7C8C95" : "#B79E80";
        g.fillRect(x + 3, 113, 23, 141);
        g.fillStyle = "#445761";
        g.fillRect(x + 7, 120, 15, 116);
        g.fillStyle = LANDMARK_SIGN.letters;
        g.fillRect(x + 12, 188, 5, 15);
        g.fillStyle = tower ? "#3F484E" : LANDMARK_SIGN.band;
      }
    }
    g.textAlign = "center";
    g.fillStyle = LANDMARK_SIGN.letters;
    g.font = '600 38px "GTEki Sign JP", sans-serif';
    g.fillText(store.en, 256, 62, alpa ? 476 : 342);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const overlay = new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshBasicMaterial({ map: texture, fog: false }));
    overlay.name = `sunshine-door:${store.id}`;
    // The signed street front sits ahead of the interior wall and bronze door frame.
    const [x, z] = doorPoint(store, alpa ? 0.025 : 0.17);
    overlay.position.set(x, grade + height / 2, z);
    overlay.rotation.y = Math.atan2(store.outward[0], store.outward[1]);
    return overlay;
  });
  group.add(street, ...facades, ...overlays);
  group.updateWorldMatrix(true, true);
  const layouts = sunshineLayouts();
  const alpa = layouts[1]!;
  const tower = layouts[0]!;
  const low = ctx.quality === "low";
  const toRenderer = (x: number, y: number, z: number) => new THREE.Vector3(...ctx.enuToRenderer({ x, y, z }));
  const streetShops = buildStreetFrontage(ctx);
  const green = buildExit35Street(THREE, low);
  const corners = buildFivewayCorners(THREE, low);
  const streetFloors = new Set(["street"]);
  // Walking back, labels across the tracks used to sit directly over the "35" sign.
  // Keep distant labels off the corner buildings and the shopping street.
  const near35 = (p: Vector3) => {
    if (p.y <= 31.15 || p.y >= 31.8) return null;
    const dx = p.x - 154, dz = p.z + 18.5;
    const along = .792 * dx + .611 * dz;
    if (along >= -.5 && along <= 53 && Math.abs(.611 * dx - .792 * dz) <= 3.2) return along + 15;
    if (p.x >= 192 && p.x <= 221 && Math.abs(p.z - 12 - (p.x - 195) * 15/23) < 4 ||
        p.x >= 215 && p.x <= 351 && Math.abs(p.z - 24 + (p.x - 231) * 7/24) < 4.5 ||
        p.x > 351 && p.x <= 470 && Math.abs(p.z + 11 + (p.x - 351) * 42/119) < 4.5 ||
        p.x > 470 && p.x <= 481 && Math.abs(p.z + 53 + (p.x - 470) / 3) < 4.5) return 68;
    return null;
  };
  const streetDressing = buildStreetDressing(ctx, scene.generatedMeshEnvMap);
  const [alpaX, alpaZ] = point(-5, 85.5);
  const alpaY = alpa.height("B1");
  // West entrance to plaza, right wall. The frontage starts at the plaza end (R2, R1).
  const alpaShops = buildShopStrip(THREE, {
    start: [alpaX + 0.05, -alpaZ + 0.08, alpaY],
    yawDeg: 146.6,
    counters: [
      { width: 3.5, ja: "ロジタ屋", en: "ROJITA-YA", accent: "#675449", display: "apparel", keeper: 1 },
      { width: 3.3, ja: "ピーツー屋", en: "P2-YA PET SUPPLIES", accent: "#674f65", display: "pets" },
    ],
  }, toRenderer, low);
  // The 60-dori bays are shuttered, so no shopkeeper stands at them; the Alpa counters keep theirs.
  const keepers = buildShopkeepers(THREE, [alpaShops.keepers]);
  group.add(streetShops.mesh, streetDressing.root, green.group, corners.group);
  const alpaFrontage = new THREE.Group();
  alpaFrontage.name = "alpa-b1-approach-frontage";
  alpaFrontage.visible = false;
  alpaFrontage.add(alpaShops.mesh, keepers.meshes[0]!);
  scene.root.add(alpaFrontage);
  const arcadePlan = observatoryArcadePlan();
  const eastDoor: PlanPoint = [...aquariumWay.portal];
  const plazaShell = {
    ...alpa.plaza!, westDoor, eastDoor,
    // Leave a clear diagonal through the generated counter rows to the
    // B1 bypass. Do not move the stair, directory or any route anchor.
    clearsCounter: (p: PlanPoint) => alpa.plaza!.clearsCounter(p) ||
      (p[0] >= 620 && p[0] < 630 && Math.abs(p[1]+6-(p[0]-629)*1.168) < 3.8),
  };
  const resources: PortalCutResources = { geometries: [], materials: [], portalMeshes: new Map(), originals: new Map(), clippedMeshes: [], instances: [] };
  const cutout = plazaShell.cutout;
  const atriumCut = (y: number): CutRegion => ({
    key: {}, clip: null, accepts: normal => Math.abs(normal.y) > 0.9,
    bounds: new THREE.Box3().setFromPoints(cutout.flatMap(([x, z]) => [
      new THREE.Vector3(x, y - 0.05, z), new THREE.Vector3(x, y + 0.05, z),
    ])),
    planes: [
      ...cutout.map(([x, z], i) => {
        const [bx, bz] = cutout[(i + 1) % cutout.length]!;
        return (p: Vector3) => (p.x - x) * (bz - z) - (p.z - z) * (bx - x);
      }),
      p => p.y - (y - 0.05), p => y + 0.05 - p.y,
    ],
  });
  let landmarksAttached = false;
  const attachLandmarks = () => {
    if (landmarksAttached || !landmarks) return;
    landmarksAttached = true;
    const merged = landmarks.getObjectByName("ctx_bldg_landmark_sunshine") as Mesh | undefined;
    if (merged) {
      merged.geometry.dispose();
      merged.geometry = triangles(neighbours);
      merged.name = "ctx_bldg_sunshine_neighbours";
    }
    // Keep the PLATEAU tower and its aligned upper sign in the existing skyline view.
    if (towerVertices.length && !towerShaft) {
      towerShaft = new THREE.Mesh(triangles(towerVertices), facades[0]!.material);
      towerShaft.name = "sunshine-facade:sunshine-city-60-tower";
      group.add(towerShaft);
    }
    landmarks.add(group);
    group.updateWorldMatrix(true, true);
    // The street backing is visible from the upper atrium and would cover the B1 stage.
    const ring = landmarks.getObjectByName("ctx_road_landmark_ring");
    if (ring) cutRegions(ring, [atriumCut(31)], resources);
    cutRegions(landmarks.parent ?? landmarks, [passageCut(THREE)], resources);
  };
  if (landmarks) attachLandmarks();
  else {
    const contextListeners = (scene.root.userData.onContextAttach ??= []) as Array<(context: Object3D) => void>;
    contextListeners.push(() => attachLandmarks());
  }
  layouts.forEach((plan, i) => {
    const site = stores[i]!;
    const [x, z] = doorPoint(site, 0), [nx, nz] = site.outward;
    const across = (p: Vector3) => (p.x - x) * nz - (p.z - z) * nx;
    const depth = (p: Vector3) => (p.x - x) * nx + (p.z - z) * nz;
    const opening: CutRegion = {
      key: {}, clip: null, accepts: normal => Math.abs(normal.y) < 0.5,
      bounds: new THREE.Box3(new THREE.Vector3(x - 2.1, grade - 0.1, z - 2.1), new THREE.Vector3(x + 2.1, grade + 2.8, z + 2.1)),
      planes: [p => 2 + across(p), p => 2 - across(p), p => 0.2 + depth(p), p => 0.2 - depth(p), p => p.y - grade + 0.1, p => grade + 2.8 - p.y],
    };
    const { x: aisle, from, to, width } = plan.stair;
    const well: CutRegion = {
      key: {}, clip: null, accepts: normal => Math.abs(normal.y) > 0.9,
      bounds: new THREE.Box3(new THREE.Vector3(aisle - width / 2, grade - 0.4, from), new THREE.Vector3(aisle + width / 2, grade - 0.3, to)),
      planes: [p => p.x - aisle + width / 2, p => aisle + width / 2 - p.x, p => p.z - from, p => to - p.z, p => p.y - grade + 0.4, p => grade - 0.3 - p.y],
    };
    const cuts = [opening, well];
    // Alpa's street mass has a bottom cap at 1F, across the B1 atrium.
    if (plan === alpa) cuts.push(atriumCut(grade - 0.35));
    cutRegions([facades[i]!, overlays[i]!], cuts, resources);
  });
  await document.fonts.load('600 32px "GTEki Sign JP"', "噴水広場展望台サンシャイン水族館行きエレベーター入場口チケット" + layouts.flatMap(plan => plan.floors.flatMap(floor => [plan.input.store.name.ja, floor.label.ja, ...floor.tenants.map(tenant => tenant.ja)])).join(""));
  const gallery = buildAquariumWay(THREE,low);
  const interiors = layouts.map(plan => buildDepatoInterior(ctx, plan, scene.generatedMeshEnvMap,
    plan === alpa ? plazaShell : undefined, undefined, plan === alpa ? arcadePlan.alpaOpening : plan === tower ? arcadePlan.towerOpening : eastDoor,
    plan === tower ? undefined : gallery.portalView));
  const arcade = buildObservatoryArcade(ctx, arcadePlan, tower.height("B1"));
  const lobby = buildSunshineLobby(ctx, tower.height("B1"));
  const fountain = buildFountainPlaza(ctx, point, alpa);
  const passage = buildSunshinePassage(ctx);
  const mall = buildAlpaWay(THREE,low);
  const carHall = buildAquariumLobby(THREE,low);
  const entrance = buildAquariumEntrance(THREE,low);
  const aquariumSolids = [gallery.blocker,...carHall.colliders,...entrance.colliders];
  carHall.root.visible = entrance.root.visible = false;
  scene.root.add(passage.root,mall.root,gallery.root,carHall.root,entrance.root);
  passage.root.visible = false;
  // The enclosed plaza is over 650 m from JR. Allow the whole approach
  // (including the arcade and surrounding streets) before showing its interior.
  let showPlaza = true;
  detailStores.push(...interiors);
  const lifts: InteractableSpec[] = layouts.flatMap(plan =>
    plan.input.lifts!.flatMap((lift, i) => ([[lift.from, lift.to], [lift.to, lift.from]] as const).map(([from, to]) => {
      const roof = plan.input.roof;
      const level = roof && to === roof.level && lift.x > roof.edgeX ? "RF" : to;
      const walkZ = plan === tower && from === "B1" && to === "60F" ? observatoryLanding.walkZ : lift.z;
      const express = lift.source === aquarium ? plan.floors.filter(f=>plan.height(f.level)>=grade)
        .map(f=>({level:f.level==="10F" ? "RF · 10F" : f.level, y:plan.height(f.level)})) : undefined;
      return {
        id: `depato-${plan.input.store.id}-${from}-lift-${i}`, kind: "elevator",
        layer: "fictional", simulated: true, anchor: { x: lift.x, y: plan.height(from), z: walkZ },
        radiusM: 1.25, steps: [], lift: { level, express, arrival: { x: lift.x, y: plan.height(to), z: express ? lift.z : lift.z - 2.6 } },
      };
    })));
  scene.root.add(fountain.root, arcade.root, lobby.root, ...interiors.flatMap(interior => [interior.root, interior.connectorRoot]));
  return wireIkebukuroFilmGrade({
    ...scene,
    labelRangeAt: near35,
    labelFloorsAt: p => near35(p) != null ? streetFloors : scene.labelFloorsAt?.(p) ?? null,
    interactables: [...(scene.interactables ?? []), ...lifts],
    walkable: [...scene.walkable, street, ...passage.walkable, ...fountain.walkable, ...arcade.walkable, ...interiors.flatMap(interior => interior.walkable)],
    colliders: [...(scene.colliders ?? []), ...facades, ...passage.colliders, mall.collider, ...fountain.colliders, ...aquariumSolids, ...arcade.colliders, lobby.collider, ...interiors.flatMap(interior => interior.colliders)],
    cameraBlockers: [...(scene.cameraBlockers ?? []), ...passage.cameraBlockers, mall.collider, ...fountain.cameraBlockers, ...aquariumSolids, ...arcade.cameraBlockers, lobby.collider, ...interiors.flatMap(interior => interior.cameraBlockers)],
    approach(position) {
      scene.approach?.(position);
      // The gallery's return before Alpa fully occludes the plaza.
      const { x, y, z } = position;
      const inPassage = y < grade - .15 && x >= 474 && x <= passageLayout.galleryX + passageLayout.length + 1 &&
        z > -48 && z < passageLayout.galleryZ + 5.2;
      showPlaza = !inPassage && position.distanceToSquared(fountain.root.position) <= 240 ** 2;
    },
    update(dt, elapsed, camera) {
      scene.update?.(dt, elapsed, camera);
      // Only walking and guiding send an approach each frame. Keep the full
      // overview, and resume the jets at the current absolute time on return.
      fountain.root.visible = showPlaza;
      showPlaza = true;
      if (fountain.root.visible) fountain.update(dt, elapsed);
      if (camera) {
        const { x, y } = camera.position;
        passage.approach(camera.position);
        mall.approach(camera.position);
        gallery.approach(camera.position);
        carHall.root.visible = x>710 && y>30 && y<112;
        entrance.root.visible = carHall.root.visible && y>74;
        if(entrance.root.visible) entrance.update(elapsed);
        streetDressing.update(dt, elapsed, camera);
        lobby.update(camera);
        alpaFrontage.visible = x > alpa.stair.x && y >= alpaY && y < grade - 1;
      }
    },
    dispose() {
      disposePortalCuts(resources);
      passage.dispose();
      mall.dispose();
      gallery.dispose();
      carHall.dispose();
      entrance.dispose();
      fountain.dispose();
      arcade.dispose();
      lobby.dispose();
      green.dispose();
      corners.dispose();
      streetShops.dispose();
      streetDressing.dispose();
      alpaShops.dispose();
      keepers.dispose();
      interiors.forEach(interior => interior.dispose());
      street.geometry.dispose();
      street.material.dispose();
      for (const facade of facades) {
        facade.geometry.dispose();
        facade.material.dispose();
      }
      towerShaft?.geometry.dispose();
      for (const door of overlays) {
        door.geometry.dispose();
        door.material.map!.dispose();
        door.material.dispose();
      }
      group.removeFromParent();
      scene.dispose();
    },
  }, ctx.previewNext, position => fountain.occupies(position) ? "plaza"
    : detailStores.some(store => store.occupies(position)) ? "retail" : "concourse");
}

function buildSunshineLobby(ctx: SceneContext, base: number) {
  const { THREE } = ctx;
  // The room branches off the bare B1 plate beyond the lift approach.
  const x0 = 610.2, z0 = 24.9, width = 12, depth = 9.6, ceiling = 3.45;
  const root = new THREE.Group();
  root.name = "sunshine-60-b1-lobby";
  root.visible = false;
  const finish: BufferGeometry[] = [], solid: BufferGeometry[] = [], lamps: BufferGeometry[] = [];
  const colors = (g: BufferGeometry, tint: number) => {
    const color = new THREE.Color(tint);
    const values = new Float32Array(g.getAttribute("position").count * 3);
    for (let i = 0; i < values.length; i += 3) color.toArray(values, i);
    g.setAttribute("color", new THREE.BufferAttribute(values, 3));
    return g;
  };
  const box = (x: number, y: number, z: number, w: number, h: number, d: number) =>
    new THREE.BoxGeometry(w, h, d).translate(x0 + x, base + y, z0 + z);
  const trim = (x: number, y: number, z: number, w: number, h: number, d: number, tint: number) =>
    finish.push(colors(box(x, y, z, w, h, d), tint));
  const body = (x: number, y: number, z: number, w: number, h: number, d: number, tint: number) => {
    const g = box(x, y, z, w, h, d);
    solid.push(g.clone());
    finish.push(colors(g, tint));
  };
  const panelRun = (from: number, to: number, edge: number, alongX: boolean) => {
    const strip = (center: number, y: number, span: number, h: number, thickness: number, tint: number, structural = false) => {
      const add = structural ? body : trim;
      if (alongX) add(center, y, edge, span, h, thickness, tint);
      else add(edge, y, center, thickness, h, span, tint);
    };
    const center = (from + to) / 2, span = to - from;
    strip(center, ceiling / 2, span, ceiling, 0.12, 0xece1ce, true);
    strip(center, 0.18, span, 0.36, 0.17, 0x887160);
    strip(center, 0.375, span, 0.03, 0.18, 0xc1a383);
    const panels = Math.ceil(span / 1.4);
    for (let i = 0; i < panels; i++) {
      strip(from + (i + 0.5) * span / panels, 1.74, span / panels - 0.018, 2.7, 0.15,
        [0xf0e5d4, 0xeaddc9, 0xf2e9da][i % 3]!);
    }
  };
  panelRun(0, width, 0, true);
  panelRun(0, width, depth, true);
  panelRun(0, depth, width, false);
  // The west opening leaves the existing lift-side bypass clear.
  panelRun(3.8, depth, 0, false);
  body(0, 3.16, 1.9, 0.18, 0.58, 3.8, 0xddc8a9);
  trim(0, 1.46, 0.08, 0.26, 2.92, 0.16, 0xb4987a);
  trim(0, 1.46, 3.73, 0.26, 2.92, 0.16, 0xb4987a);
  body(width / 2, ceiling + 0.035, depth / 2, width, 0.07, depth, 0xf3ebde);

  // Reception faces the passage. The deep toe kick and warm battens frame the fascia.
  body(9.45, 0.49, 2.62, 0.9, 0.84, 2.68, 0xbe9b78);
  trim(9.45, 0.075, 2.62, 0.81, 0.15, 2.55, 0x756759);
  trim(9.45, 0.96, 2.62, 1.03, 0.10, 2.84, 0xf2e8da);
  for (let i = 0; i < 23; i++) trim(8.985, 0.44, 1.40 + i * 0.11, 0.035, 0.69, 0.055, 0xcbaa86);
  trim(9.5, 1.16, 2.08, 0.11, 0.30, 0.43, 0x536061);
  trim(9.5, 1.028, 2.08, 0.24, 0.035, 0.46, 0x776f61);

  for (const x of [3.05, 6.08]) {
    body(x, 0.25, 8.55, 2.10, 0.19, 0.62, 0xc3a27e);
    trim(x, 0.415, 8.55, 2.02, 0.14, 0.57, 0x9d9c7d);
    for (const dx of [-0.78, 0.78]) trim(x + dx, 0.09, 8.55, 0.11, 0.18, 0.46, 0x756759);
  }
  body(10.95, 0.31, 8.53, 0.70, 0.62, 0.70, 0xcbbb9f);
  trim(10.95, 0.616, 8.53, 0.59, 0.02, 0.59, 0x7c6955);
  for (let i = 0; i < 7; i++) {
    const angle = i * Math.PI * 2 / 7;
    const leaf = new THREE.SphereGeometry(1, 6, 4)
      .scale(0.11, 0.31, 0.052).rotateZ(0.66).rotateY(angle)
      .translate(x0 + 10.95 - Math.cos(angle) * 0.14, base + 0.86 + (i % 3) * 0.1, z0 + 8.53 + Math.sin(angle) * 0.14);
    finish.push(colors(leaf, [0x6e8264, 0x849770, 0x5b735d][i % 3]!));
  }
  trim(11.91, 1.82, 6.27, 0.10, 1.25, 3.08, 0x9c8166);

  const lampPitch = 2.4;
  for (let x = lampPitch / 2; x < width; x += lampPitch) {
    for (let z = lampPitch / 2; z < depth; z += lampPitch) {
      const disc = (radius: number, y: number) => new THREE.CircleGeometry(radius, 12)
        .rotateX(Math.PI / 2).translate(x0 + x, base + y, z0 + z);
      finish.push(colors(disc(0.18, ceiling - 0.006), 0xbfa98a));
      lamps.push(disc(0.135, ceiling - 0.011));
    }
  }

  const batch = (geometries: BufferGeometry[], material: MeshBasicMaterial) => {
    const mesh = new THREE.Mesh(mergeGeometries(geometries)!, material);
    geometries.forEach(g => g.dispose());
    root.add(mesh);
    return mesh;
  };
  const material = (props: ConstructorParameters<typeof THREE.MeshBasicMaterial>[0] = {}) =>
    new THREE.MeshBasicMaterial({ fog: false, toneMapped: false, ...props });
  batch(finish, material({ vertexColors: true }));
  const glow = material({ color: 0xfff2d5 });
  if (ctx.quality === "high") markPostFxEmitter(glow);
  batch(lamps, glow);
  const collider = batch(solid, material({ side: THREE.DoubleSide }));
  collider.visible = false;

  const stone = document.createElement("canvas");
  stone.width = stone.height = 256;
  const tile = stone.getContext("2d")!;
  tile.fillStyle = "#a99d8e";
  tile.fillRect(0, 0, 256, 256);
  for (const [i, tint] of ["#cbc2b5", "#d2c9bc", "#cec5b8", "#c9c0b3"].entries()) {
    const x = (i % 2) * 128, y = Math.floor(i / 2) * 128;
    const gradient = tile.createLinearGradient(x, y, x + 128, y + 128);
    gradient.addColorStop(0, tint);
    gradient.addColorStop(1, "#d8cfc2");
    tile.fillStyle = gradient;
    tile.fillRect(x + 2, y + 2, 126, 126);
  }
  const floorMap = new THREE.CanvasTexture(stone);
  floorMap.colorSpace = THREE.SRGBColorSpace;
  floorMap.wrapS = floorMap.wrapT = THREE.RepeatWrapping;
  floorMap.repeat.set(width / lampPitch, depth / lampPitch);
  const floorMaterial = material({ map: floorMap });
  // A wide satin highlight follows the lamp grid with no reflection pass.
  floorMaterial.onBeforeCompile = shader => {
    const varying = `varying vec3 lobbyView;
`;
    shader.vertexShader = varying + shader.vertexShader.replace("#include <project_vertex>", `
      #include <project_vertex>
      lobbyView = cameraPosition - (modelMatrix * vec4(transformed, 1.0)).xyz;
    `);
    shader.fragmentShader = varying + shader.fragmentShader.replace("#include <map_fragment>", `
      #include <map_fragment>
      vec2 offset = fract(vMapUv) - 0.5;
      float pool = exp(-8.0 * dot(offset, offset));
      float grazing = 1.0 - max(normalize(lobbyView).y, 0.0);
      diffuseColor.rgb *= 0.95 + 0.045 * pool;
      diffuseColor.rgb += vec3(1.0, 0.96, 0.9) * pool * (0.012 + 0.022 * grazing * grazing);
    `);
  };
  batch([new THREE.PlaneGeometry(width, depth).rotateX(-Math.PI / 2)
    .translate(x0 + width / 2, base + 0.008, z0 + depth / 2)], floorMaterial);

  const board = document.createElement("canvas");
  board.width = 1024;
  board.height = 512;
  const ink = board.getContext("2d")!;
  ink.fillStyle = "#434942";
  ink.fillRect(0, 0, 1024, 396);
  ink.fillStyle = "#f3ebde";
  ink.font = "600 51px sans-serif";
  ink.fillText("オフィス案内", 43, 79);
  ink.font = "600 30px sans-serif";
  ink.fillText("OFFICE DIRECTORY", 445, 76);
  ink.fillStyle = "#cdb694";
  ink.fillRect(43, 111, 938, 3);
  const observatoryFloor = floorStores.find(store => store.id === stores[0].id)!.floors.find(floor => floor.level === "60F")!;
  ink.fillStyle = "#e1cba4";
  ink.font = "600 39px sans-serif";
  ink.fillText(observatoryFloor.level, 45, 179);
  ink.fillStyle = "#f3ebde";
  ink.font = "500 42px sans-serif";
  ink.fillText(`${observatoryFloor.label.ja}  /  ${observatoryFloor.label.en}`, 211, 179);
  for (let i = 0; i < 3; i++) {
    const y = 179 + i * 82;
    ink.fillStyle = "#637065";
    if (i > 0) ink.fillRect(45, y - 17, 370, 10);
    ink.fillRect(43, y + 22, 938, 2);
  }
  ink.fillStyle = "#514b43";
  ink.fillRect(0, 400, 1024, 112);
  ink.fillStyle = "#f3ebde";
  ink.textAlign = "center";
  ink.font = "600 62px sans-serif";
  ink.fillText("受付  /  INFORMATION", 512, 477);
  const signs = new THREE.CanvasTexture(board);
  signs.colorSpace = THREE.SRGBColorSpace;
  const sign = (x: number, y: number, z: number, w: number, h: number, top: number, bottom: number) => {
    const g = new THREE.PlaneGeometry(w, h).rotateY(-Math.PI / 2).translate(x0 + x, base + y, z0 + z);
    const uv = g.getAttribute("uv");
    for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - (bottom - uv.getY(i) * (bottom - top)) / board.height);
    return g;
  };
  batch([sign(11.858, 1.82, 6.27, 2.96, 1.14, 2, 394), sign(8.96, 0.68, 2.62, 1.67, 0.18, 402, 510)], material({ map: signs }));

  const eye = new THREE.Vector3();
  return {
    root, collider,
    update(camera: Camera) {
      camera.getWorldPosition(eye);
      root.visible = eye.y >= base && eye.y < base + 3.8 &&
        eye.x > 605.2 && eye.x < x0 + width + 2 && eye.z > 22.85 && eye.z < z0 + depth + 2;
    },
    dispose() {
      root.removeFromParent();
      for (const mesh of root.children as Mesh<BufferGeometry, MeshBasicMaterial>[]) {
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
      floorMap.dispose();
      signs.dispose();
    },
  };
}
