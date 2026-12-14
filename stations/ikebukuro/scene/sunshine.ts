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
import { buildDepatoInterior } from "./depato/interior.ts";
import { depatoBundle, depatoLayout, readDepatoFloors, type DepatoInput, type PlanPoint } from "./depato/layout.ts";
import { wireIkebukuroFilmGrade } from "./film-grade-wiring.ts";
import { buildShopStrip } from "./kit_shop_strip.ts";
import { LANDMARK_FACADE, LANDMARK_SIGN } from "./landmark-style.ts";
import { buildObservatoryArcade, observatoryArcadeBundle, observatoryArcadePlan, observatoryLanding, sunshineGrade as grade, sunshinePoint as point } from "./sunshine-observatory-arcade.ts";
import { buildFountainPlaza, fountainPlazaBundle, fountainPlazaShell } from "./sunshine-fountain-plaza.ts";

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
        verification: "verified", geometryEvidence: evidence, accessEvidence: evidence,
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
  const yaw = Math.atan(0.36), cos = Math.cos(yaw), sin = Math.sin(yaw);
  const near = -44, far = 27, drain = 4.8;
  const block = new THREE.Group();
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
    add(flat(far - near, 0.19), 0x827b70, middle, 0.005, z);
    for (let x = near + 0.2; x < far; x += 0.40) add(flat(0.038, 0.14), 0x514d47, x, 0.009, z);
    const lamp = side < 0 ? 5 : -22;
    post(lamp, 1.93, z + side * 0.47, 0.068, 3.86, 0x535d5b);
    box(lamp, 3.81, z + side * 0.07, 0.09, 0.08, 0.89, 0x535d5b);
    box(lamp, 3.76, z - side * 0.41, 0.32, 0.12, 0.28, 0xcac7ba);
  }
  for (const x of [near + 1.3, far - 1.3]) {
    for (const z of [-4.3, -2.9, -1.45, 0.65, 2.45, 4.25]) {
      post(x, 0.39, z, 0.095, 0.78, 0x4d5957);
      post(x, 0.69, z, 0.098, 0.07, 0xd6c7a2);
    }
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

  const coats = [0xb46149, 0x508887, 0xd1a54f, 0x557da7, 0xad7892, 0x668456,
    0x6d839e, 0xca8c57, 0x8f719a, 0x599994, 0xcdab83, 0xa4565b];
  const lanes = [-5.65, -3.45, -1.3, 1.4, 3.5, 5.65];
  const pedestrians = coats.map((coat, i) => {
    const lane = i % lanes.length;
    const offset = lanes[lane]!;
    const nearHalf = i < lanes.length;
    const start = nearHalf ? -28 - lane * 0.58 : -3 + lane * 0.64;
    const length = nearHalf ? 22 : 24 - lane * 0.64;
    const speed = 1.05 + (i % 4) * 0.11;
    const phase = lane * 2.9 + (i % 2 === 0 ? 3 : length);
    return { coat, speed, sample(elapsed: number, position: Vector3, direction: Vector3) {
      const t = (elapsed * speed + phase) % (2 * length);
      const forward = t < length ? 1 : -1;
      const x = start + (forward === 1 ? t : 2 * length - t);
      position.set(260 + x * cos + offset * sin, grade, 16.6 - x * sin + offset * cos);
      direction.set(forward * cos, 0, -forward * sin);
      return true;
    } };
  });
  const crowd = buildCrowd(THREE, [], (x, y, z) => new THREE.Vector3(...ctx.enuToRenderer({ x, y, z })),
    0, env ?? null, {}, "midday", [], contactShadow(0.38, 0.36), pedestrians);
  root.add(crowd.group);
  return {
    root,
    update(dt: number, elapsed: number, camera: Camera) {
      const { x, y } = camera.position;
      root.visible = x > 185 && x < 325 && contextVisibleAt(y, grade);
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

function buildStreetFrontage(ctx: SceneContext) {
  const { THREE } = ctx;
  const finishes = {
    burger: { accent: "#514074", ja: "ゼッテリヤ", en: "ZETTERIYA" },
    shoes: { accent: "#28576c", ja: "エービーシー・マート堂", en: "ABC MART-DO" },
    characters: { accent: "#994526", ja: "サンリヨ", en: "SANRIYO" },
    bakery: { accent: "#265f47", ja: "マーメイトカフェ", en: "MERMAITE CAFE" },
    lobby: { accent: "#404650" },
    shutter: { accent: "#535650" },
    service: { accent: "#424e48" },
  } as const;
  type Finish = keyof typeof finishes;
  // Ground-floor edges in renderer x/z, identical in the two PLATEAU tiers.
  const faces: readonly [Point, Point, readonly Finish[]][] = [
    [[250.712, -4.820], [250.443, 4.761], ["service", "shutter"]],
    [[250.443, 4.761], [254.567, 7.626], ["lobby"]],
    [[254.567, 7.626], [259.648, 7.920], ["burger", "shoes"]],
    [[259.648, 7.920], [274.003, 2.781], ["lobby", "shutter", "service"]],
    [[267.617, 22.611], [254.642, 27.378], ["characters", "bakery"]],
    [[254.642, 27.378], [251.209, 33.552], ["lobby", "shutter"]],
    [[251.209, 33.552], [250.901, 35.273], ["service"]],
  ];
  const cell = ctx.quality === "low" ? 256 : 512;
  const canvas = document.createElement("canvas");
  canvas.width = cell * 4;
  canvas.height = cell * 2;
  const ink = canvas.getContext("2d")!;
  const slots = Object.entries(finishes);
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
  const litEntry = (x: number, y: number, w: number, h: number, cool: boolean) => {
    const backdrop = ink.createLinearGradient(x, y, x, y + h);
    backdrop.addColorStop(0, cool ? "#aec9cc" : "#d6bb97");
    backdrop.addColorStop(0.45, cool ? "#c9e0de" : "#ffe2ae");
    backdrop.addColorStop(1, cool ? "#617d83" : "#8c6755");
    rect(x - 4, y - 5, w + 8, h + 10, "#343638");
    rect(x, y, w, h, backdrop);
    rect(x + w * 0.14, y + h * 0.12, w * 0.72, 5, cool ? "#edfbf3" : "#fff3c5");
    rect(x + w * 0.13, y + h * 0.25, w * 0.74, h * 0.54, cool ? "#9ab5b6" : "#c19470");
    rect(x + w * 0.18, y + h * 0.27, w * 0.64, h * 0.45, cool ? "#bdcfcb" : "#efd0a1");
    rect(x, y + h * 0.84, w, 3, cool ? "#829ca1" : "#b79474");
  };
  slots.forEach(([finish, sign], i) => {
    ink.setTransform(cell / 320, 0, 0, cell / 320, (i % 4) * cell, Math.floor(i / 4) * cell);
    // Fascia and mullions share the existing facade's horizontal band.
    const featured = finish === "burger" || finish === "shoes";
    const band = featured ? 65 : 51;
    rect(0, 0, 320, 320, "#70695f");
    rect(0, 0, 320, band, sign.accent);
    rect(0, band, 320, 4, "#c3b6a2");
    rect(0, band + 4, 320, 7, "#363637");
    rect(0, 309, 320, 11, "#57534d");
    if ("ja" in sign) {
      ink.textAlign = "center";
      ink.textBaseline = "middle";
      ink.fillStyle = "#fff4dc";
      ink.font = `700 ${featured ? 40 : 27}px "GTEki Sign JP", sans-serif`;
      ink.fillText(sign.ja, 160, featured ? 21 : 17, featured ? 300 : 274);
      ink.font = `800 ${featured ? 27 : 17}px "GTEki Sign JP", sans-serif`;
      ink.fillText(sign.en, 160, featured ? 51 : 39, featured ? 300 : 272);
    }
    if (finish === "burger" || finish === "lobby") {
      glaze(17, featured ? 81 : 71, 286, featured ? 35 : 45, true);
      litEntry(17, 126, 139, 183, finish === "lobby");
      litEntry(164, 126, 139, 183, finish === "lobby");
      for (const x of [140, 172]) rect(x, 216, 8, 27, "#dac4a1");
      if (finish === "burger") {
        rect(100, 90, 120, 24, sign.accent);
        ink.fillStyle = "#fff4dc";
        ink.font = '700 14px "GTEki Sign JP", sans-serif';
        ink.fillText("バーガーセット", 160, 102);
        for (const x of [68, 236]) {
          rect(x - 24, 145, 48, 62, "#f2e0b5");
          ink.fillStyle = "#bd7b38";
          ink.beginPath();
          ink.ellipse(x, 171, 17, 9, 0, Math.PI, 2 * Math.PI);
          ink.fill();
          rect(x - 17, 173, 34, 4, "#6b9258");
          rect(x - 16, 178, 32, 6, "#734336");
          rect(x - 17, 185, 34, 5, "#d48c41");
        }
      }
    } else if (finish === "shutter" || finish === "service") {
      glaze(11, 72, 298, 37, false);
      rect(11, 115, 298, 195, "#44494a");
      if (finish === "shutter") {
        for (let y = 124; y < 309; y += 8) rect(17, y, 286, 2, "#6d726f");
        rect(143, 284, 34, 3, "#b4aa92");
      } else {
        rect(29, 124, 262, 190, "#555b5a");
        rect(212, 214, 26, 4, "#bfad8e");
      }
    } else if (finish === "shoes") {
      litEntry(15, 82, 290, 211, false);
      for (const y of [149, 209, 269]) {
        rect(29, y, 262, 5, "#a88967");
        for (const [i, colour] of ["#a74e57", "#3f778a", "#a76d41"].entries()) {
          const x = 68 + i * 91;
          ink.fillStyle = colour;
          ink.beginPath();
          ink.moveTo(x - 28, y - 6);
          ink.lineTo(x - 25, y - 29);
          ink.lineTo(x - 8, y - 27);
          ink.quadraticCurveTo(x + 3, y - 14, x + 22, y - 15);
          ink.quadraticCurveTo(x + 31, y - 15, x + 30, y - 6);
          ink.fill();
          rect(x - 30, y - 6, 61, 5, "#f1e8ce");
        }
      }
    } else if (finish === "characters") {
      glaze(13, 72, 222, 163, true);
      litEntry(249, 72, 58, 237, false);
      for (let i = 0; i < 9; i++) rect(13 + i * 24.67, 84, 24.67, 14, i % 2 ? "#f4dba9" : sign.accent);
      rect(34, 111, 113, 27, "#e8d9b4");
      ink.fillStyle = "#493733";
      ink.font = '700 20px "GTEki Sign JP", sans-serif';
      ink.fillText("ぬいぐるみ", 90, 125);
      for (const [i, colour] of ["#b87f91", "#6b8a9c", "#ac8d65", "#7f8f66"].entries()) {
        const x = 42 + i * 52;
        ink.fillStyle = colour;
        ink.beginPath();
        ink.ellipse(x, 211, 16, 15, 0, 0, Math.PI * 2);
        ink.ellipse(x - 8, 196, 5, 11, -0.25, 0, Math.PI * 2);
        ink.ellipse(x + 8, 196, 5, 11, 0.25, 0, Math.PI * 2);
        ink.fill();
        rect(x - 6, 209, 3, 3, "#312731");
        rect(x + 4, 209, 3, 3, "#312731");
      }
      rect(8, 233, 232, 8, "#bc9a72");
      rect(13, 241, 222, 67, "#735142");
    } else {
      litEntry(12, 72, 72, 237, true);
      rect(59, 214, 10, 4, "#dfcaa6");
      glaze(94, 72, 214, 222, true);
      for (const y of [148, 198, 250]) {
        for (const [i, colour] of ["#bf7841", "#cca454", "#be8147", "#b47342", "#ba8462", "#d3a45a"].entries()) {
          const x = 116 + i * 32;
          ink.fillStyle = colour;
          ink.beginPath();
          ink.ellipse(x, y - 7, 12, 8, -0.12, 0, Math.PI * 2);
          ink.fill();
          rect(x - 4, y - 12, 8, 2, "#f7e7c5");
        }
        rect(94, y, 214, 5, "#ded1ab");
      }
      rect(194, 70, 5, 226, "#3d5249");
    }
  });

  // The context band runs from 32.5 + 2.8 m to 32.5 + 3.4 m.
  const top = 35.9;
  const panels = faces.flatMap(([a, b, bays]) => {
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const yaw = Math.atan2(-dz, dx);
    return bays.map((finish, index) => {
      const i = slots.findIndex(([key]) => key === finish);
      const t = (index + 0.5) / bays.length;
      // Offset the face by 8 mm to resolve depth against the backing wall.
      const panel = new THREE.PlaneGeometry(Math.hypot(dx, dz) / bays.length, top - grade)
        .rotateY(yaw).translate(a[0] + dx * t + Math.sin(yaw) * 0.008, (grade + top) / 2,
          a[1] + dz * t + Math.cos(yaw) * 0.008);
      const uv = panel.getAttribute("uv");
      for (let v = 0; v < uv.count; v++) {
        uv.setXY(v, ((i % 4) * cell + 0.5 + uv.getX(v) * (cell - 1)) / canvas.width,
          1 - (Math.floor(i / 4) * cell + 0.5 + (1 - uv.getY(v)) * (cell - 1)) / canvas.height);
      }
      return panel;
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
  let landmarks!: Object3D;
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
  const merged = landmarks.getObjectByName("ctx_bldg_landmark_sunshine") as Mesh;
  merged.geometry.dispose();
  merged.geometry = triangles(neighbours);
  merged.name = "ctx_bldg_sunshine_neighbours";

  const group = new THREE.Group();
  group.name = "sunshine-city-exteriors";
  const street = streetSurface(ctx);
  const facades: Mesh<BufferGeometry, MeshBasicMaterial>[] = [];
  const overlays = stores.map(store => {
    const footprint = new THREE.Shape(store.footprint.map(([u, v]) => {
      const [x, z] = point(u, v);
      return new THREE.Vector2(x, -z);
    }));
    let mass: BufferGeometry = new THREE.ExtrudeGeometry(footprint, { depth: store.height, bevelEnabled: false });
    mass.rotateX(-Math.PI / 2);
    mass.translate(0, grade - 0.35, 0);
    // Keep the PLATEAU tower and its aligned upper sign in the existing skyline view.
    if (store.id === stores[0].id) {
      const shaft = triangles(towerVertices);
      const combined = mergeGeometries([mass.deleteAttribute("uv"), shaft])!;
      mass.dispose();
      shaft.dispose();
      mass = combined;
    }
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
  landmarks.add(group);
  group.updateWorldMatrix(true, true);
  const layouts = sunshineLayouts();
  const alpa = layouts[1]!;
  const tower = layouts[0]!;
  const low = ctx.quality === "low";
  const toRenderer = (x: number, y: number, z: number) => new THREE.Vector3(...ctx.enuToRenderer({ x, y, z }));
  const streetShops = buildStreetFrontage(ctx);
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
  const streetKeeper = { position: toRenderer(264.75, -23.98, grade), yaw: 200.2 * Math.PI / 180, accent: "#994526" };
  const keepers = buildShopkeepers(THREE, [[streetKeeper], alpaShops.keepers]);
  group.add(streetShops.mesh, keepers.meshes[0]!, streetDressing.root);
  const alpaFrontage = new THREE.Group();
  alpaFrontage.name = "alpa-b1-approach-frontage";
  alpaFrontage.visible = false;
  alpaFrontage.add(alpaShops.mesh, keepers.meshes[1]!);
  scene.root.add(alpaFrontage);
  const arcadePlan = observatoryArcadePlan();
  const plazaShell = alpa.plaza!;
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
  // The street backing is visible from the upper atrium and would cover the B1 stage.
  cutRegions(landmarks.getObjectByName("ctx_road_landmark_ring")!, [atriumCut(31)], resources);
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
  await document.fonts.load('600 32px "GTEki Sign JP"', "噴水広場展望台" + layouts.flatMap(plan => plan.floors.flatMap(floor => [plan.input.store.name.ja, floor.label.ja, ...floor.tenants.map(tenant => tenant.ja)])).join(""));
  const interiors = layouts.map(plan => buildDepatoInterior(ctx, plan, scene.generatedMeshEnvMap,
    plan === alpa ? plazaShell : undefined, undefined, plan === alpa ? arcadePlan.alpaOpening : plan === tower ? arcadePlan.towerOpening : undefined));
  const arcade = buildObservatoryArcade(ctx, arcadePlan, tower.height("B1"));
  const lobby = buildSunshineLobby(ctx, tower.height("B1"));
  const fountain = buildFountainPlaza(ctx, point, alpa);
  detailStores.push(...interiors);
  const lifts: InteractableSpec[] = layouts.flatMap(plan =>
    plan.input.lifts!.flatMap((lift, i) => ([[lift.from, lift.to], [lift.to, lift.from]] as const).map(([from, to]) => {
      const roof = plan.input.roof;
      const level = roof && to === roof.level && lift.x > roof.edgeX ? "RF" : to;
      const walkZ = plan === tower && from === "B1" && to === "60F" ? observatoryLanding.walkZ : lift.z;
      return {
        id: `depato-${plan.input.store.id}-${from}-lift-${i}`, kind: "elevator",
        layer: "fictional", simulated: true, anchor: { x: lift.x, y: plan.height(from), z: walkZ },
        radiusM: 1.25, steps: [], lift: { level, arrival: { x: lift.x, y: plan.height(to), z: lift.z - 2.6 } },
      };
    })));
  scene.root.add(fountain.root, arcade.root, lobby.root, ...interiors.flatMap(interior => [interior.root, interior.connectorRoot]));
  return wireIkebukuroFilmGrade({
    ...scene,
    interactables: [...(scene.interactables ?? []), ...lifts],
    walkable: [...scene.walkable, street, ...fountain.walkable, ...arcade.walkable, ...interiors.flatMap(interior => interior.walkable)],
    colliders: [...(scene.colliders ?? []), ...facades, ...fountain.colliders, ...arcade.colliders, lobby.collider, ...interiors.flatMap(interior => interior.colliders)],
    cameraBlockers: [...(scene.cameraBlockers ?? []), ...fountain.cameraBlockers, ...arcade.cameraBlockers, lobby.collider, ...interiors.flatMap(interior => interior.cameraBlockers)],
    update(dt, elapsed, camera) {
      scene.update?.(dt, elapsed, camera);
      fountain.update(dt, elapsed);
      if (camera) {
        streetDressing.update(dt, elapsed, camera);
        lobby.update(camera);
        const { x, y } = camera.position;
        alpaFrontage.visible = x > alpa.stair.x && y >= alpaY && y < grade - 1;
      }
    },
    dispose() {
      disposePortalCuts(resources);
      fountain.dispose();
      arcade.dispose();
      lobby.dispose();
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
