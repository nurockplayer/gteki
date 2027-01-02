// Ikebukuro station scene (gteki.scene/0.1): PLATEAU B1 passages dressed for an L2 look.
// Truth stays in gteki/*.json; this file is presentation only and never adds routes.
// Uses ctx.THREE so it shares the explorer's three instance.
import type * as THREE_NS from "three";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { markPostFxEmitter } from "@gteki/scene-api";
import { streamHeroZones, type HeroZone } from "@gteki/scene-api/hero-zones";
import { ENV_INTENSITY, createMaterials } from "./materials.ts";
import { type FinishManifest, loadFinishPacks } from "./finishes.ts";
import { buildFloorIndex, noseDistances, wallFloorAttribute } from "./geomattrs.ts";
import { buildSigns, LOW_TEXEL_SCALE, type SignSpec, type IdentityBoard } from "./signs.ts";
import { type AccessFences, buildAccessFences } from "./fences.ts";
import { buildExit18Mouth } from "./exit18_mouth.ts";
import { buildExit32Finish } from "./exit32_finish.ts";
import { buildExit25Finish } from "./exit25_finish.ts";
import { finishExit39 } from "./exit39_finish.ts";
import { surveyedStairChecks } from "./surveyedStairs.ts";
import { type KitGraph, type KitManifest, loadKit } from "./kit.ts";
import { type CatalogPlacement, lazyKitCatalog } from "./kit_catalog_loader.ts";
import { type ColumnsFile, loadColumnKit } from "./kit_columns.ts";
import { buildShopStrip } from "./kit_shop_strip.ts";
import { type Opening, type Shop, collectShopBays, loadShopKit } from "./kit_shops.ts";
import { openingShops } from "./opening-shops.ts";
import { loadSignKit } from "./kit_signs.ts";
import { buildCrowd, buildShopkeepers, type Lane } from "./crowd.ts";
import { currentTimeBand, type TimeBand } from "./time-band.ts";
import { createAmbience } from "./ambience.ts";
import { createStreetAmbience } from "./street-ambience.ts";
import { createZoneAcoustics, ZONE_ACOUSTICS } from "./zone-acoustics.ts";
import { createStationSound } from "./station-sound.ts";
import { createVoicePlayer } from "../../shared/voice.ts";
import { CONTEXT_GLB, CONTEXT_ROAD_COLOR, contextVisibleAt, cutContextStairOpenings, createContextBlockers, createContextMaterial, dressContext, streetRenderY, trackCamera } from "./context.ts";
import { EXIT35_FRAME, exit35Enu } from "./exit35-finish.ts";
import { buildEastConcourse } from "./east-concourse.ts";
import { buildExit35Hall } from "./exit35-hall.ts";
import { buildExit35Rails } from "./exit35-rails.ts";
import { passage } from "./sunshine-passage-plan.ts";
import { addLandmarks } from "./landmarks.ts";
import { addStreetMatte } from "./street-matte.ts";
import { loadN02Overlay } from "./n02_overlay.ts";
import { cutDepatoCeilings } from "./depato-ceiling.ts";
import crowdLanes from "./crowd_lanes.json";
import finishManifest from "./finishes.json";
import signage from "./signage.json";
import identity from "./identity.json";
import walkBridges from "./walk_bridges.json";
import underfloorBacking from "./underfloor_backing.json";
import accessFences from "./access_fences.json";
import kitManifest from "./kit/kit.json";
import kitPlacements from "./kit_placements.json";
import columnsFile from "./columns.json";
import shopPlacements from "./shop_placements.json";
import shopOpenings from "./shop_openings.json";
import interactionData from "./interactables.ts";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import graph from "../gteki/graph.json";
import litMeta from "../gteki/assets/ikebukuro_b1_lit.meta.json";

import type { AcousticZone, SceneContext, SpawnPoint, StationScene, WallSegment } from "@gteki/scene-api";
import { WALKER_BODY, buildWallProps, wallPropDrawRanges } from "@gteki/scene-api";
import { cutRegions, disposePortalCuts, type PortalCutResources } from "../../../apps/web/src/explorer/portalCut.ts";
import { atStreetTop } from "../../../apps/web/src/explorer/streetBackdrop.ts";
import { contactShadow } from "../../../apps/web/src/explorer/contactShadow.ts";
import wallPropPlacements from "./wall-props.ts";

type ThreeNS = typeof THREE_NS;

/**
 * The overhead wayfinding signs are GTEki's own, generated from the route graph (desk-checked, not surveyed;
 * scene/signage.json), not placed at surveyed sign positions. The web app shows a hint when a scene declares this (#203 B14).
 */
export const generatedSignageFromGraph = true;

const GLB = "assets/ikebukuro_b1_lit.glb";
const GLB_FALLBACK = "assets/ikebukuro_b1.glb";
const LIGHTMAP = { high: "assets/ikebukuro_b1_lightmap.webp", low: "assets/ikebukuro_b1_lightmap_2k.webp" };

/** Art-direction trim on top of the physically decoded bake (fixture emission is bright; ~0.12 matches a ~600 lx concourse look). */
const LIGHTMAP_GAIN = 0.09;

const previewShopStrips = [
  {
    // North wall immediately east of Central 2, up to the recessed opening.
    start: [-8.27, 75.106, 27.91],
    yawDeg: -23.3,
    counters: [
      { width: 1.45, ja: "ニューデース・キオスク", en: "NEWDEYS KIOSK", accent: "#865127", display: "convenience", keeper: 1 },
      { width: 1.55, ja: "オリンジン弁当", en: "ORINJIN BENTO", accent: "#265c65", display: "takeaway" },
      { width: 1.45, ja: "モロゾヴ", en: "MOROZOVU", accent: "#8a3559", display: "sweets" },
      { width: 1.36, ja: "ドドール珈琲", en: "DODOUR COFFEE", accent: "#455a3e", display: "coffee", keeper: 0 },
    ],
  },
  {
    // The short wall between the recessed opening and the next wall return.
    start: [1.28, 70.82, 27.91],
    yawDeg: -23.28,
    counters: [
      { width: 2.03, ja: "青山フラワーマーケッ堂", en: "AOYAMA FLOWER MARKET-DO", accent: "#3c6452", display: "flowers" },
    ],
  },
  {
    // Continue along the same side of Central Passage on the adjoining wall.
    start: [3.48, 70.53, 27.91],
    yawDeg: -23.28,
    counters: [
      { width: 2.38, ja: "コスメキッチン堂", en: "COSME KITCHEN-DO", accent: "#84506e", display: "cosmetics" },
      { width: 2.31, ja: "くまさわ書店", en: "KUMASAWA BOOKS", accent: "#435e79", display: "books", keeper: 0 },
    ],
  },
  {
    // Wrap the west end of the original row, short of the North Passage fence.
    start: [-7.61, 77.18, 27.91],
    yawDeg: -113.28,
    counters: [
      { width: 2.02, ja: "ほっともっと亭", en: "HOTTO MOTTO-TEI", accent: "#4e6958", display: "takeaway", keeper: 1 },
    ],
  },
  {
    // Public wall on the Marunouchi/Tobu approach before the window and gate cluster.
    start: [-64.16, 91.85, 27.91],
    yawDeg: -113.28,
    counters: [
      { width: 1.87, ja: "リアット屋", en: "RIATTO-YA REPAIR", accent: "#35586a", display: "repair" },
      { width: 1.95, ja: "ステラおばさんのクッキー屋", en: "AUNT STELLA COOKIE-YA", accent: "#80513e", display: "cookies", keeper: 0 },
      { width: 2.04, ja: "リトルマーメイト", en: "LITTLE MERMATE", accent: "#8c672e", display: "bakery" },
    ],
  },
  {
    // First solid wall at the foot of the n_e descent, before the narrow recess.
    start: [111.74, 109.77, 26.24],
    yawDeg: -22.2,
    counters: [
      { width: 1.63, ja: "宝くじチャンスセンタ堂", en: "CHANCE CENTER-DO", accent: "#933f47", display: "lottery", keeper: 1 },
    ],
  },
  {
    // Continue past the recess on the same wall, up to the North Hall opening.
    start: [114.47, 108.65, 26.24],
    yawDeg: -22.2,
    counters: [
      { width: 2.15, ja: "ナチュラルキッチン堂", en: "NATURAL KITCHEN-DO", accent: "#597151", display: "homeware" },
      { width: 2.21, ja: "靴下軒", en: "KUTSUSHITA-KEN", accent: "#73536f", display: "legwear", keeper: 0 },
      { width: 2.46, ja: "パリスキズ", en: "PARIS KIZ ACCESSORIES", accent: "#555075", display: "hairwear" },
    ],
  },
  {
    // North Hall right wall. Array order runs away from the No. 1 crossing (R2, R1).
    start: [124.26, 104.65, 26.24],
    yawDeg: -22.2,
    counters: [
      { width: 2.36, ja: "スリーコイン堂", en: "3COIN-DO", accent: "#365c68", display: "homeware" },
      { width: 2.54, ja: "チュチュアンネ", en: "TUTUANNE", accent: "#743d53", display: "legwear", keeper: 0 },
    ],
  },
  {
    // Station-side wall of East Hall, before the descent to the 34/35 turn.
    start: [101.00, 36.43, 27.79],
    yawDeg: -25.3,
    counters: [
      { width: 2.26, ja: "ミスターミニッド", en: "MISTER MINID", accent: "#335b5a", display: "shoeKeys", keeper: 0 },
      { width: 2.27, ja: "キレイ写真屋", en: "KIREI PHOTO-YA", accent: "#654b69", display: "idPhoto" },
    ],
  },
] as const;

const westShopStrips = [
  {
    // Public-facing return of the surveyed window block, beyond the earlier west row.
    start: [-77.18, 97.54, 27.91],
    yawDeg: -113.28,
    counters: [
      { width: 2.42, ja: "ルピシ屋", en: "LUPICI-YA TEA", accent: "#51683e", display: "tea", keeper: 1 },
    ],
  },
  {
    // Public side of the wall at the west bend, after the fenced gate frontage.
    start: [-95.696, 103.675, 27.91],
    yawDeg: 66.72,
    counters: [
      { width: 1.55, ja: "ニューデース", en: "NEWDEYS", accent: "#943f36", display: "convenience" },
      { width: 1.39, ja: "ダイソ堂", en: "DAISO-DO PHONE GEAR", accent: "#405879", display: "phone" },
    ],
  },
  {
    // Public face of the long wall at the West Hall turn toward Exit 13.
    start: [-121.16, 122.38, 27.91],
    yawDeg: 67.9,
    fascia: [1.73, 2.40],
    counters: [
      { width: 1.51, ja: "アインズ＆トルポ", en: "AINZ & TULPO", accent: "#2c8572", display: "cosmetics" },
      { width: 1.44, ja: "プロローク", en: "PROLOUGUE", accent: "#b2603a", display: "apparel" },
      { width: 1.63, ja: "ジュエリー ツヅミ", en: "JEWELRY TSUZUMI", accent: "#89612e", display: "jewelry", keeper: 0 },
    ],
  },
] as const;

const southShopStrips = [
  {
    // Public wall return beside the Exit 38 stairs, before the turn down toward Exit 41.
    start: [54.20, -62.95, 29.05],
    yawDeg: -94.7,
    counters: [
      { width: 1.67, ja: "トモニ屋", en: "TOMONI-YA", accent: "#a34e32", display: "convenience", keeper: 0 },
      { width: 1.62, ja: "ニューデース・キオスク", en: "NEWDEYS KIOSK", accent: "#33766d", display: "convenience" },
    ],
  },
  {
    // Public side of the fence west of JR South Gate, along the approach to Exit 4.
    start: [-84.00, -45.43, 27.58],
    yawDeg: 178.1,
    fascia: [1.635, 2.175],
    endMenu: true,
    counters: [
      { width: 1.72, ja: "ローゾン・メトロス", en: "LAWZON METRO'S", accent: "#a65032", display: "convenience", keeper: 1 },
      { width: 1.66, ja: "フルーリスト・ボンマルシュ", en: "FLEURISTE BON MARCHE-YA", accent: "#525996", display: "flowers" },
    ],
  },
] as const;

/** Visual fixtures on the public passage walls and columns. */
function buildPassageDressing(THREE: ThreeNS, toRenderer: (x: number, y: number, z: number) => THREE_NS.Vector3) {
  const canvas = document.createElement("canvas");
  canvas.width = 2048;
  canvas.height = 336;
  const art = canvas.getContext("2d")!;
  const rect = (colour: string, x: number, y: number, w: number, h: number) => {
    art.fillStyle = colour;
    art.fillRect(x, y, w, h);
  };
  const title = (label: string, x: number, y: number, size: number, colour: string) => {
    art.textAlign = "center";
    art.font = `bold ${size}px sans-serif`;
    art.fillStyle = colour;
    art.fillText(label, x, y, 218);
  };
  for (const [slot, [paper, ink, heading, english]] of ([
    ["#284b55", "#eae3ba", "まちの灯り展", "CITY LIGHTS"],
    ["#d8ac72", "#613d3d", "紙とことば", "PAPER & WORDS"],
  ] as const).entries()) {
    const x = slot * 256;
    rect(paper, x, 0, 256, 320);
    title(heading, x + 128, 56, 32, ink);
    title(english, x + 128, 83, 17, ink);
    art.fillStyle = ink;
    art.beginPath();
    art.arc(x + 151, 151, 42, 0, Math.PI * 2);
    art.fill();
    for (const [i, height] of [49, 86, 61, 36, 57].entries()) {
      rect(ink, x + 36 + i * 38, 240 - height, 24, height);
    }
    rect(ink, x + 33, 246, 190, 3);
    title(slot === 0 ? "光と影の風景" : "ことばの小さな展示", x + 128, 284, 17, ink);
  }

  art.save();
  art.translate(512, 0);
  rect("#74354d", 0, 0, 256, 320);
  title("レコード市", 128, 51, 36, "#ffe8bb");
  title("RECORD FAIR", 128, 80, 20, "#ffe8bb");
  for (const [radius, colour] of [[77, "#322737"], [66, "#4b3d50"], [58, "#322737"], [23, "#f0b16e"], [4, "#322737"]] as const) {
    art.fillStyle = colour;
    art.beginPath();
    art.arc(128, 178, radius, 0, Math.PI * 2);
    art.fill();
  }
  title("SATURDAY  11:00–17:00", 128, 287, 17, "#ffe8bb");
  art.translate(256, 0);
  rect("#e5ebd4", 0, 0, 256, 320);
  rect("#4d7251", 20, 20, 216, 190);
  for (const [x, y, turn] of [[83, 125, -0.55], [135, 86, 0.32], [166, 145, 0.66]] as const) {
    art.strokeStyle = "#e7d59c";
    art.beginPath();
    art.moveTo(125, 192);
    art.lineTo(x, y);
    art.stroke();
    art.fillStyle = "#e7d59c";
    art.beginPath();
    art.ellipse(x, y - 8, 13, 31, turn, 0, Math.PI * 2);
    art.fill();
  }
  title("草花の会", 128, 251, 34, "#355540");
  title("BOTANICAL WORKSHOP", 128, 282, 16, "#355540");
  art.translate(256, 0);
  rect("#253b68", 0, 0, 256, 320);
  rect("#f2b488", 24, 22, 208, 143);
  for (const [y, colour] of [[70, "#b67087"], [101, "#745a83"], [132, "#374f78"]] as const) {
    art.fillStyle = colour;
    art.beginPath();
    art.moveTo(24, y);
    art.bezierCurveTo(100, y + 55, 145, y - 42, 232, y + 12);
    art.lineTo(232, 165);
    art.lineTo(24, 165);
    art.fill();
  }
  title("川辺の映画", 128, 223, 36, "#fff3d4");
  title("RIVERSIDE CINEMA", 128, 254, 19, "#fff3d4");
  title("SUNDAY  18:00", 128, 289, 16, "#fff3d4");
  art.translate(256, 0);
  rect("#ecece4", 0, 0, 256, 320);
  rect("#244b61", 0, 0, 256, 88);
  title("B1 フロア案内", 128, 40, 28, "#ffffff");
  title("FLOOR GUIDE", 128, 69, 17, "#ffffff");
  rect("#a5b7b4", 40, 146, 176, 28);
  rect("#a5b7b4", 112, 161, 32, 99);
  rect("#e4bd57", 29, 111, 51, 33);
  rect("#e4bd57", 176, 111, 51, 33);
  title("34", 54, 136, 22, "#292e32");
  title("35", 201, 136, 22, "#292e32");
  rect("#aa4741", 118, 215, 20, 20);
  title("現在地  •  You are here", 128, 290, 18, "#244b61");

  art.translate(256, 0);
  rect("#414e50", 0, 0, 512, 320);
  rect("#d5e2de", 5, 5, 502, 47);
  title("コインロッカー", 256, 26, 20, "#294449");
  title("COIN LOCKERS", 256, 44, 14, "#294449");
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 8; col++) {
      const x = 6 + col * 63, y = 58 + row * 85;
      rect(row === 0 ? "#aec4bc" : "#90aaa5", x, y, 59, 80);
      rect("#d9e2dc", x + 3, y + 3, 53, 2);
      rect("#435353", x + 42, y + 33, 9, 26);
      rect("#d4d9cb", x + 44, y + 37, 5, 3);
      rect("#e3e5dd", x + 6, y + 7, 21, 13);
      title(String(101 + row * 8 + col), x + 16, y + 17, 9, "#304548");
    }
  }
  art.restore();
  rect("#5c6667", 0, 320, 16, 16);
  rect("#677f7b", 16, 320, 16, 16);

  const parts: THREE_NS.BufferGeometry[] = [];
  const mount = (slot: number, x: number, y: number, z: number, yaw: number, width: number, height: number, depth: number) => {
    const angle = yaw * Math.PI / 180;
    const origin = toRenderer(x, y, z);
    const add = (geometry: THREE_NS.BufferGeometry, offset: number, left: number, top: number, w: number, h: number) => {
      const uv = geometry.getAttribute("uv");
      for (let i = 0; i < uv.count; i++) {
        uv.setXY(i, (left + w * uv.getX(i)) / canvas.width, 1 - (top + h * (1 - uv.getY(i))) / canvas.height);
      }
      geometry.translate(0, 0, offset).rotateY(angle).translate(origin.x, origin.y, origin.z);
      const unindexed = geometry.index ? geometry.toNonIndexed() : geometry;
      if (unindexed !== geometry) geometry.dispose();
      parts.push(unindexed);
    };
    add(new THREE.BoxGeometry(width, height, depth), depth / 2, slot === 6 ? 24 : 8, 328, 0, 0);
    add(new THREE.PlaneGeometry(width - 0.05, height - 0.05), depth + 0.002, slot * 256 + 1, 1, slot === 6 ? 510 : 254, 318);
  };
  mount(0, 127.425, 35.931, 27.80, -77.67, 0.50, 0.64, 0.027); // col_008, west
  mount(1, 127.926, 35.500, 27.92, 12.33, 0.50, 0.64, 0.027); // col_008, passage
  mount(5, 130.742, 36.552, 28.06, -77.67, 0.50, 0.64, 0.033); // col_009, west
  mount(6, 136.38, 34.69, 27.74, -45.3, 2.74, 1.72, 0.36); // divider wall, passage face
  // Exit 35 lightboxes share the original poster sheet and draw. Follow the two wall bearings.
  for (const [slot, s] of [[2, 17.43], [3, 18.59]] as const)
    mount(slot, ...exit35Enu(s, .927 + (s - 15.315) * .134, 28.23), -45.3, 1.12, 1.4, .04);
  mount(0, ...exit35Enu(19.66, -2.948, 28.23), 134.7, 1.18, 1.48, .04);
  mount(4, ...exit35Enu(13.21, -3.49, 28.23), 142.35, 1.16, 1.45, .04);
  mount(1, ...exit35Enu(14.42, -3.49, 28.23), 142.35, 1.16, 1.45, .04);
  // East concourse, P1 stretch s≈70–120 m (x 45–92): framed displays on the square columns (faces turned
  // to the walker; col_263 north-west and return faces, north side kept clear) and on the sleeve-clad kit
  // columns, the north corridor wall run and the oblique north-east wall. Non-directional designs only.
  mount(0, 48.141, 40.440, 29.90, -23.3, .66, .84, .03); // col_260, south-west face
  mount(2, 53.297, 38.220, 29.90, -23.3, .66, .84, .03); // col_261, south-west face
  mount(3, 58.429, 36.014, 29.90, -23.3, .66, .84, .03); // col_262, south-west face
  mount(4, 63.240, 34.676, 29.90, -113.3, .66, .84, .03); // col_263, north-west face, approach view
  mount(1, 64.358, 34.194, 29.90, 66.7, .66, .84, .03); // col_263, south-east face, return view
  mount(2, 72.28, 40.42, 29.85, -23.3, .90, 1.20, .05); // north corridor wall, first bay (normal -23.3)
  mount(3, 73.45, 40.04, 29.85, -23.3, .90, 1.20, .05); // north corridor wall, second bay
  mount(0, 85.00, 39.00, 29.42, -26.3, .90, 1.15, .05); // oblique north-east wall
  mount(1, 86.50, 38.26, 29.42, -26.3, .90, 1.15, .05);
  mount(4, 88.00, 37.51, 29.42, -26.3, .90, 1.15, .05);
  mount(0, 75.630, 32.551, 29.62, 156.7, .52, .68, .06); // col_298, north-east face
  mount(2, 80.374, 30.524, 29.41, 156.7, .52, .68, .06); // col_299, north-east face
  mount(1, 73.994, 28.579, 29.62, 156.7, .52, .68, .06); // col_297, north-east face
  mount(1, 82.585, 35.601, 29.41, -25.6, .52, .68, .06); // col_301, south-west face
  mount(3, 87.223, 33.186, 29.20, -26.4, .52, .68, .06); // col_302, south-west face
  mount(0, 91.680, 30.989, 29.20, -23.9, .52, .68, .06); // col_271, south-west face
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.MeshBasicMaterial({ map: texture, toneMapped: false });
  const batch = (name: string) => {
    const mesh = new THREE.Mesh(mergeGeometries(parts)!, material);
    mesh.name = name;
    for (const part of parts.splice(0)) part.dispose();
    return mesh;
  };
  const exit35 = batch("ikebukuro_exit35_station_fixtures");
  mount(2, -124.98, 121.77, 29.26, -22.1, 0.88, 1.10, 0.03);
  mount(3, -126.07, 122.21, 29.26, -22.1, 0.70, 0.89, 0.03);
  const westHall = batch("ikebukuro_west_hall_posters");
  mount(4, 48.79, -62.83, 30.46, -4.7, 0.76, 0.95, 0.03); // Exit 38 stair return, passage face
  mount(0, -82.22, -41.06, 29.02, 90, 0.50, 0.64, 0.03); // col_057, east face
  const southPassage = batch("ikebukuro_south_passage_posters");
  return { exit35, westHall, southPassage, dispose: () => {
    exit35.geometry.dispose();
    westHall.geometry.dispose();
    southPassage.geometry.dispose();
    material.dispose();
    texture.dispose();
  } };
}

/** Spawn suggestions: graph node + heading along the passage (compass degrees). */
const SPAWNS: { nodeId: string; headingDeg: number; label: string }[] = [
  { nodeId: "c_mid", headingDeg: 100, label: "中央通路 Central Passage" },
  { nodeId: "c_e2", headingDeg: 100, label: "東口方面 toward East exits" },
  { nodeId: "sp_e", headingDeg: 92, label: "南通路 South Passage (east)" },
  { nodeId: "n_h", headingDeg: 95, label: "北通路 North Passage (east)" },
  { nodeId: "w_c", headingDeg: 340, label: "西口地下広場 West Exit hall" },
  { nodeId: "sw_h", headingDeg: 110, label: "西口（南）地下広場 West Exit (South) hall" },
];

// Central B1. Approach the gate from both concourse arms, keeping the opening sightline clear.
// The gate edge runs OUT from the gate. Incoming passengers funnel to its centre as they brake.
type CentralArrival = NonNullable<Parameters<typeof buildCrowd>[14]>[number];
const GATE_2_EDGE = "g_jr_c2__c_g2", WEST_EDGE = "c_mid__c_g2", EAST_EDGE = "c_g2__c_c";
const gateIn1: CentralArrival = { id: GATE_2_EDGE, fraction: 0.175, forward: false, offset: 0.55 };
const gateOut1: CentralArrival = { id: GATE_2_EDGE, fraction: 0.04, forward: true, offset: 0.76 };
const gateIn2: CentralArrival = { id: GATE_2_EDGE, fraction: 0.345, forward: false, offset: 0.18 };
const gateIn3: CentralArrival = { id: GATE_2_EDGE, fraction: 0.515, forward: false, offset: 0.74 };
const gateIn4: CentralArrival = { id: GATE_2_EDGE, fraction: 0.685, forward: false, offset: -0.52 };
const westNear: CentralArrival = { id: WEST_EDGE, fraction: 0.55, forward: true, offset: 0.6 };
const westPair: CentralArrival = { id: WEST_EDGE, fraction: 0.45, forward: true, offset: -0.5 };
const westFar: CentralArrival = { id: WEST_EDGE, fraction: 0.12, forward: true, offset: 0.3 };
const eastNear: CentralArrival = { id: EAST_EDGE, fraction: 0.3, forward: false, offset: 0.5 };
const eastPair: CentralArrival = { id: EAST_EDGE, fraction: 0.36, forward: false, offset: -0.5 };
const eastFar: CentralArrival = { id: EAST_EDGE, fraction: 0.62, forward: false, offset: 0 };
const CENTRAL_ARRIVALS: Record<TimeBand, { desktop: readonly CentralArrival[]; phone: readonly CentralArrival[] }> = {
  morning: {
    desktop: [gateIn1, gateOut1, gateIn2, gateIn3, gateIn4, westNear, westPair, westFar, eastNear, eastPair, eastFar],
    phone: [gateIn1, gateOut1, gateIn2, gateIn3, westNear, eastNear, eastFar],
  },
  midday: {
    desktop: [gateIn1, gateOut1, gateIn2, gateIn3, westNear, westPair, eastNear, eastFar],
    phone: [gateIn1, gateOut1, gateIn2, westNear, eastNear],
  },
  evening: {
    desktop: [gateIn1, gateOut1, gateIn2, westNear, eastNear, eastFar],
    phone: [gateIn1, gateOut1, gateIn2, eastNear],
  },
};

/** Also cover players entering from the map instead of a Central deep link. */
function centralArrivals(search: string | undefined, preview: boolean | undefined, band: TimeBand, low: boolean) {
  const params = new URLSearchParams(search ?? "");
  if (preview || search === undefined || params.has("qaCrowdSeed")) return undefined;
  return low ? CENTRAL_ARRIVALS[band].phone : CENTRAL_ARRIVALS[band].desktop;
}

/**
 * The crowd's blob contact shadow (as at Shinjuku), only with a DOM canvas and a renderer. `SceneContext.renderer`
 * is the real WebGLRenderer (makeEnvironment builds its PMREM from it); headless hosts have neither.
 */
function crowdContactShadow(renderer: THREE_NS.WebGLRenderer | undefined) {
  if (typeof document === "undefined" || !renderer) return undefined;
  try {
    return contactShadow(0.44, 0.36);
  } catch {
    return undefined;
  }
}

function splitPortals(THREE: ThreeNS, mesh: THREE_NS.Mesh, routes: [THREE_NS.Vector3, THREE_NS.Vector3][]) {
  // Horizontal openings above 31 m TP are the tops of exit stairs (street daylight);
  // everything else is an opening into space the open data does not model.
  const src = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry;
  const pos = src.getAttribute("position") as THREE_NS.BufferAttribute;
  const sky: number[] = [];
  const beyond: number[] = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const ab = new THREE.Vector3(), n = new THREE.Vector3();
  const triangle = new THREE.Triangle();
  const prisms = routes.map(([start, end]) => {
    const length = Math.hypot(end.x - start.x, end.z - start.z);
    const dx = length ? (end.x - start.x) / length : 1;
    const dz = length ? (end.z - start.z) / length : 0;
    const box = new THREE.Box3(
      new THREE.Vector3(0, Math.min(start.y, end.y), -0.75),
      new THREE.Vector3(length, Math.max(start.y, end.y) + WALKER_BODY.bodyTopM, 0.75),
    );
    return { start, dx, dz, box };
  });
  for (let i = 0; i < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
    b.fromBufferAttribute(pos, i + 1).applyMatrix4(mesh.matrixWorld);
    c.fromBufferAttribute(pos, i + 2).applyMatrix4(mesh.matrixWorld);
    n.subVectors(c, b).cross(ab.subVectors(a, b)).normalize();
    const cy = (a.y + b.y + c.y) / 3;
    const isSky = Math.abs(n.y) > 0.9 && cy > 31;
    // Keep the full stair segment's foot-to-head span open, not just its midpoint.
    if (isSky && prisms.some(({ start, dx, dz, box }) => {
      for (const [src, dst] of [[a, triangle.a], [b, triangle.b], [c, triangle.c]] as const) {
        const x = src.x - start.x, z = src.z - start.z;
        dst.set(x * dx + z * dz, src.y, -x * dz + z * dx);
      }
      return box.intersectsTriangle(triangle);
    })) continue;
    const target = isSky ? sky : beyond;
    target.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
  }
  const make = (arr: number[], band: boolean) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(arr, 3));
    if (band) g.setAttribute("band", new THREE.Float32BufferAttribute(openingBands(arr), 2));
    g.computeVertexNormals();
    return g;
  };
  return { sky: make(sky, false), beyond: make(beyond, true) };
}

/** Door triangles in world space, minus every door panel (connected by shared vertices) a route segment
 * crosses at walking height. */
function solidDoors(THREE: ThreeNS, mesh: THREE_NS.Mesh, routes: [THREE_NS.Vector3, THREE_NS.Vector3][]): THREE_NS.BufferGeometry {
  const { arr, isOpen } = openPanels(THREE, mesh, routes);
  const out: number[] = [];
  for (let t = 0; t < arr.length / 9; t++) if (!isOpen(t)) out.push(...arr.slice(t * 9, t * 9 + 9));
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(out, 3));
  return geo;
}

/** Verified graph edges as renderer-space segments; `ids` narrows them to those edges. */
function verifiedSegments(toRenderer: (x: number, y: number, z: number) => THREE_NS.Vector3, ids?: readonly string[]) {
  return (graph as { edges: { id: string; verification: string; geometry: { x: number; y: number; z: number }[] }[] }).edges
    .filter((e) => e.verification === "verified" && (!ids || ids.includes(e.id)))
    .flatMap((e) => e.geometry.slice(1).map((b, i): [THREE_NS.Vector3, THREE_NS.Vector3] => [toRenderer(e.geometry[i]!.x, e.geometry[i]!.y, e.geometry[i]!.z), toRenderer(b.x, b.y, b.z)]));
}

/**
 * Verified edges whose doorway panels are drawn open, not only walked through (2026-12-16 JST). Exit 18's flight
 * passes two surveyed PLATEAU doorways (ubld_6115731d rooms 1-2 and 2-3, one Door face per room side, see
 * shop_openings.json). solidDoors already leaves all four faces out of the walker and camera colliders, but the lit
 * shopfront material still drew them across the passage, and the follow camera sat inside the second one.
 */
export const OPEN_DOORWAY_EDGES: readonly string[] = ["w_n__x18"];

/**
 * Visual only: drop from the drawn `doors` meshes exactly the panels the colliders leave open for `edgeIds` (the same
 * solidDoors test on the same verified segments, so never a panel the walker cannot pass). Colliders, bakes, other
 * panels and the GLB stay as they are. disposePortalCuts restores the surveyed geometry; call it before the GLB's.
 * `reveal` is the doorwayReveal geometry of the opened panels (also in `geometries`, so freed with the cut).
 */
export function openRouteDoorways(THREE: ThreeNS, doors: readonly THREE_NS.Mesh[],
  toRenderer: (x: number, y: number, z: number) => THREE_NS.Vector3, edgeIds = OPEN_DOORWAY_EDGES): PortalCutResources & { reveal: THREE_NS.BufferGeometry | null } {
  const res: PortalCutResources = { geometries: [], materials: [], portalMeshes: new Map(), originals: new Map(), clippedMeshes: [], instances: [] };
  const routes = verifiedSegments(toRenderer, edgeIds);
  const panels = new Map<string, number[]>();
  for (const [mi, m] of doors.entries()) {
    const { arr, isOpen, panel } = openPanels(THREE, m, routes);
    const src = m.geometry, idx = src.index, keep: number[] = [];
    for (let t = 0; t < arr.length / 9; t++) {
      if (!isOpen(t)) for (let k = 0; k < 3; k++) keep.push(idx ? idx.getX(t * 3 + k) : t * 3 + k);
      else { const key = `${mi}:${panel(t)}`; panels.set(key, [...panels.get(key) ?? [], ...arr.slice(t * 9, t * 9 + 9)]); }
    }
    if (keep.length * 3 === arr.length) continue;
    const g = src.clone();
    g.setIndex(keep);
    res.originals.set(m, { geometry: src, material: m.material });
    res.geometries.push(g);
    m.geometry = g;
  }
  const reveal = doorwayReveal(THREE, [...panels.values()]);
  if (reveal) res.geometries.push(reveal);
  return { ...res, reveal };
}

/** World-space triangles of a door or window mesh, and whether triangle t's panel (triangles joined by shared
 * vertices) is crossed by a route segment at walking height. */
function openPanels(THREE: ThreeNS, mesh: THREE_NS.Mesh, routes: [THREE_NS.Vector3, THREE_NS.Vector3][]) {
  mesh.updateWorldMatrix(true, false);
  const g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry;
  const src = g.attributes.position!;
  const v = new THREE.Vector3();
  const arr: number[] = [];
  for (let i = 0; i < src.count; i++) {
    v.fromBufferAttribute(src, i).applyMatrix4(mesh.matrixWorld);
    arr.push(v.x, v.y, v.z);
  }
  if (g !== mesh.geometry) g.dispose();
  const tris = arr.length / 9;
  const parent = Array.from({ length: tris }, (_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i]!)));
  const owner = new Map<string, number>();
  for (let t = 0; t < tris; t++) {
    for (let k = 0; k < 3; k++) {
      const o = t * 9 + k * 3;
      const key = `${arr[o]!.toFixed(2)},${arr[o + 1]!.toFixed(2)},${arr[o + 2]!.toFixed(2)}`;
      const prev = owner.get(key);
      if (prev === undefined) owner.set(key, t);
      else parent[find(t)] = find(prev);
    }
  }
  // 2D (x, z) segment intersection, inclusive.
  const cross = (ax: number, az: number, bx: number, bz: number, cx: number, cz: number, dx: number, dz: number) => {
    const den = (bx - ax) * (dz - cz) - (bz - az) * (dx - cx);
    if (Math.abs(den) < 1e-9) return false;
    const t = ((cx - ax) * (dz - cz) - (cz - az) * (dx - cx)) / den;
    const u = ((cx - ax) * (bz - az) - (cz - az) * (bx - ax)) / den;
    return t >= 0 && t <= 1 && u >= 0 && u <= 1;
  };
  const open = new Set<number>();
  for (let t = 0; t < tris; t++) {
    const r = find(t);
    if (open.has(r)) continue;
    const o = t * 9;
    const ylo = Math.min(arr[o + 1]!, arr[o + 4]!, arr[o + 7]!);
    const yhi = Math.max(arr[o + 1]!, arr[o + 4]!, arr[o + 7]!);
    for (const [a, b] of routes) {
      const y = (a.y + b.y) / 2;
      if (y + 1.8 < ylo || y + 0.1 > yhi) continue; // the triangle spans no body height on this segment
      if ([0, 1, 2].some((k) => {
        const p = o + k * 3, q = o + ((k + 1) % 3) * 3;
        return cross(a.x, a.z, b.x, b.z, arr[p]!, arr[p + 2]!, arr[q]!, arr[q + 2]!);
      })) {
        open.add(r);
        break;
      }
    }
  }
  return { arr, isOpen: (t: number) => open.has(find(t)), panel: find };
}

type Chain = { p: number[]; s: number }[];

/**
 * Finish for the wall depth an open doorway exposes (2026-12-16 JST). PLATEAU models each room as its own shell,
 * so a doorway between two rooms is two Door faces, one per room, a wall's depth apart, with no floor, jamb or
 * head between them: open, that depth read as pure black. Each opened face is paired with the parallel opened face
 * across the wall (5–50 cm, same base, overlapping span) and the two surveyed outlines are joined: a sill plate
 * between their bottom edges, and jamb/soffit lining ruled between the rest of the outlines (side, head, side),
 * matched by side height and by position along the head. Every vertex is an outline point of a surveyed face, so
 * both clear openings stay exactly as surveyed: where the faces differ (a stepped head, a wider far face) the
 * lining splays between them instead of narrowing either. Group 0 is the sill, group 1 the lining. Null if no pair.
 */
function doorwayReveal(THREE: ThreeNS, panels: number[][]): THREE_NS.BufferGeometry | null {
  const faces = panels.map((p) => {
    const v = new Map<string, number[]>(), seen = new Map<string, number>();
    let nx = 0, nz = 0;
    for (let o = 0; o < p.length; o += 9) {
      const k = [0, 1, 2].map((i) => { const q = p.slice(o + i * 3, o + i * 3 + 3), key = q.map((x) => x.toFixed(3)).join(); v.set(key, q); return key; });
      for (let e = 0; e < 3; e++) { const key = [k[e]!, k[(e + 1) % 3]!].sort().join("|"); seen.set(key, (seen.get(key) ?? 0) + 1); }
      const ax = p[o + 3]! - p[o]!, ay = p[o + 4]! - p[o + 1]!, az = p[o + 5]! - p[o + 2]!;
      const bx = p[o + 6]! - p[o]!, by = p[o + 7]! - p[o + 1]!, bz = p[o + 8]! - p[o + 2]!;
      const cx = ay * bz - az * by, cz = ax * by - ay * bx, sign = nx * cx + nz * cz < 0 ? -1 : 1;
      nx += sign * cx; nz += sign * cz;
    }
    const len = Math.hypot(nx, nz), adj = new Map<string, string[]>(), pts = [...v.values()];
    for (const [e, n] of seen) if (n === 1) { const [a, b] = e.split("|") as [string, string]; adj.set(a, [...adj.get(a) ?? [], b]); adj.set(b, [...adj.get(b) ?? [], a]); }
    return { v, adj, n: [nx / len, nz / len] as const, y0: Math.min(...pts.map((q) => q[1]!)), mx: pts.reduce((s, q) => s + q[0]!, 0) / pts.length, mz: pts.reduce((s, q) => s + q[2]!, 0) / pts.length };
  }).filter((f) => Number.isFinite(f.n[0]));
  type Face = (typeof faces)[number];
  const span = (f: Face, t: readonly number[]) => { const u = [...f.v.values()].map((q) => q[0]! * t[0]! + q[2]! * t[1]!); return [Math.min(...u), Math.max(...u)] as const; };
  // Bottom-left corner up the side, along the head and down to bottom-right, as s: side 0-1, head 1-2, side 2-3.
  const chain = (f: Face, t: readonly number[]): Chain | null => {
    const u = (k: string) => f.v.get(k)![0]! * t[0]! + f.v.get(k)![2]! * t[1]!, low = (k: string) => f.v.get(k)![1]! - f.y0 < 0.01;
    const bottom = [...f.adj.keys()].filter(low);
    if (!bottom.length) return null;
    const start = bottom.reduce((a, b) => (u(b) < u(a) ? b : a)), end = bottom.reduce((a, b) => (u(b) > u(a) ? b : a));
    const path = [start];
    for (let prev = "", cur = start; path.length <= f.adj.size;) {
      const next = f.adj.get(cur)!.find((k) => k !== prev && (cur !== start || !low(k)));
      if (!next) return null;
      prev = cur; cur = next; path.push(cur);
      if (low(cur)) break;
    }
    if (path.at(-1) !== end) return null;
    const q = path.map((k) => ({ p: f.v.get(k)!, u: u(k) })), u0 = q[0]!.u, u1 = q.at(-1)!.u;
    let a = 0, b = q.length - 1;
    while (a + 1 < q.length && Math.abs(q[a + 1]!.u - u0) < 0.01) a++;
    while (b - 1 > 0 && Math.abs(q[b - 1]!.u - u1) < 0.01) b--;
    const hl = q[a]!.p[1]! - f.y0, hr = q[b]!.p[1]! - f.y0;
    if (a >= b || hl < 0.5 || hr < 0.5 || u1 - u0 < 0.5) return null;
    return q.map((c, k) => ({ p: c.p, s: k <= a ? (c.p[1]! - f.y0) / hl : k >= b ? 3 - (c.p[1]! - f.y0) / hr : 1 + (c.u - u0) / (u1 - u0) }));
  };
  const out: number[][] = [[], []];
  const tri = (g: number, a: number[], b: number[], c: number[]) => {
    const e = [0, 1, 2].map((i) => b[i]! - a[i]!), f = [0, 1, 2].map((i) => c[i]! - a[i]!);
    if (Math.hypot(e[1]! * f[2]! - e[2]! * f[1]!, e[2]! * f[0]! - e[0]! * f[2]!, e[0]! * f[1]! - e[1]! * f[0]!) > 2e-6) out[g]!.push(...a, ...b, ...c);
  };
  const at = (c: Chain, k: number, s: number) => {
    const a = c[Math.max(k - 1, 0)]!, b = c[Math.min(k, c.length - 1)]!, f = b.s - a.s > 1e-9 ? (s - a.s) / (b.s - a.s) : 0;
    return a.p.map((x, i) => x + (b.p[i]! - x) * f);
  };
  const cands: [number, number, number][] = [];
  for (let i = 0; i < faces.length; i++) for (let j = i + 1; j < faces.length; j++) {
    const fi = faces[i]!, fj = faces[j]!, [nx, nz] = fi.n, t = [-nz, nx];
    if (Math.abs(nx * fj.n[0] + nz * fj.n[1]) < 0.99 || Math.abs(fi.y0 - fj.y0) > 0.05) continue;
    const d = Math.abs((fj.mx - fi.mx) * nx + (fj.mz - fi.mz) * nz), [a0, a1] = span(fi, t), [b0, b1] = span(fj, t);
    if (d >= 0.05 && d <= 0.5 && Math.min(a1, b1) - Math.max(a0, b0) >= 0.5 * Math.min(a1 - a0, b1 - b0)) cands.push([d, i, j]);
  }
  const used = new Set<number>();
  let pairs = 0;
  for (const [, i, j] of cands.sort((a, b) => a[0] - b[0])) {
    if (used.has(i) || used.has(j)) continue;
    const t = [-faces[i]!.n[1], faces[i]!.n[0]], A = chain(faces[i]!, t), B = chain(faces[j]!, t);
    if (!A || !B) continue;
    used.add(i).add(j); pairs++;
    tri(0, A[0]!.p, A.at(-1)!.p, B.at(-1)!.p); tri(0, A[0]!.p, B.at(-1)!.p, B[0]!.p);
    const S: number[][][] = [];
    for (let x = 0, y = 0; x < A.length || y < B.length;) {
      const sa = A[x]?.s ?? Infinity, sb = B[y]?.s ?? Infinity;
      if (Math.abs(sa - sb) < 1e-6) S.push([A[x++]!.p, B[y++]!.p]);
      else if (sa < sb) S.push([A[x++]!.p, at(B, y, sa)]);
      else S.push([at(A, x, sb), B[y++]!.p]);
    }
    for (let k = 1; k < S.length; k++) { tri(1, S[k - 1]![0]!, S[k]![0]!, S[k]![1]!); tri(1, S[k - 1]![0]!, S[k]![1]!, S[k - 1]![1]!); }
  }
  if (!pairs) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute([...out[0]!, ...out[1]!], 3));
  g.addGroup(0, out[0]!.length / 3, 0);
  g.addGroup(out[0]!.length / 3, out[1]!.length / 3, 1);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  g.userData.pairs = pairs;
  return g;
}

/**
 * Sill plate and lining for doorwayReveal, in the station's own stainless: the column kick plates' brushed steel
 * (materials.ts COLUMN_CLAD: linear 0.50/0.53/0.57, metalness 0.8, roughness ~0.35, env ~1.2), and its darker
 * top-edge tone for the trodden sill. The reveal has no lightmap UVs, so it reads by the shared environment
 * reflection like other stainless details, never by a new light or emission. Both faces drawn.
 */
export function doorwayRevealMaterials(THREE: ThreeNS, env: THREE_NS.Texture | null): THREE_NS.MeshStandardMaterial[] {
  const steel = (r: number, g: number, b: number, roughness: number) => new THREE.MeshStandardMaterial({
    color: new THREE.Color(r, g, b), metalness: 0.8, roughness, envMap: env, envMapIntensity: 1.2, side: THREE.DoubleSide,
  });
  return [steel(0.36, 0.38, 0.41, 0.42), steel(0.5, 0.53, 0.57, 0.35)];
}

/** Raycast-only world-space batches per face side, source and role. The explorer's triangle BVH
 * rejects distant triangles without scanning hundreds of tiles for each body/camera ray.
 * Keep roles (`userData.gteki_role`) so a hit tells a stair tread from floor. */
function raycastTiles(THREE: ThreeNS, meshes: THREE_NS.Object3D[], byRole = false): THREE_NS.Mesh<THREE_NS.BufferGeometry, THREE_NS.MeshBasicMaterial>[] {
  const sides = new Map<number, THREE_NS.MeshBasicMaterial>();
  const buckets = new Map<string, { side: number; role: string; source: string; pos: number[] }>();
  const v = new THREE.Vector3();
  for (const o of meshes) {
    const m = o as THREE_NS.Mesh;
    if (!m.isMesh) continue;
    m.updateWorldMatrix(true, false);
    const mat = m.material as THREE_NS.Material | THREE_NS.Material[];
    const side = Array.isArray(mat) ? THREE.DoubleSide : mat.side;
    const role = (m.userData.gteki_role as string | undefined) || m.name || (byRole ? "floor" : "collider");
    const source = (m.userData.gteki_source as string | undefined) || "plateau";
    const g = m.geometry;
    const src = g.attributes.position!;
    const idx = g.index;
    const n = idx ? idx.count : src.count;
    const tri: number[] = new Array(9);
    for (let i = 0; i + 2 < n; i += 3) {
      for (let k = 0; k < 3; k++) {
        v.fromBufferAttribute(src, idx ? idx.getX(i + k) : i + k).applyMatrix4(m.matrixWorld);
        tri[k * 3] = v.x; tri[k * 3 + 1] = v.y; tri[k * 3 + 2] = v.z;
      }
      const key = `${side}:${source}:${role}`;
      let b = buckets.get(key);
      if (!b) buckets.set(key, (b = { side, role, source, pos: [] }));
      b.pos.push(...tri);
    }
  }
  const out: THREE_NS.Mesh<THREE_NS.BufferGeometry, THREE_NS.MeshBasicMaterial>[] = [];
  for (const [, b] of [...buckets].sort(([a], [c]) => (a < c ? -1 : a > c ? 1 : 0))) {
    let mat = sides.get(b.side);
    if (!mat) sides.set(b.side, (mat = new THREE.MeshBasicMaterial({ side: b.side as THREE_NS.Side })));
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(b.pos, 3));
    geo.computeBoundingSphere();
    geo.computeBoundingBox();
    const t = new THREE.Mesh(geo, mat);
    t.userData.gteki_role = b.role;
    t.userData.gteki_source = b.source;
    t.visible = false;
    t.matrixAutoUpdate = false;
    t.updateMatrixWorld(true);
    out.push(t);
  }
  return out;
}

/** Per-vertex (bottom, top) height of the opening each triangle belongs to (connected by shared vertices). */
function openingBands(arr: number[]): number[] {
  const tris = arr.length / 9;
  const parent = Array.from({ length: tris }, (_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i]!)));
  const owner = new Map<string, number>();
  for (let t = 0; t < tris; t++) {
    for (let k = 0; k < 3; k++) {
      const o = t * 9 + k * 3;
      const key = `${arr[o]!.toFixed(2)},${arr[o + 1]!.toFixed(2)},${arr[o + 2]!.toFixed(2)}`;
      const prev = owner.get(key);
      if (prev === undefined) owner.set(key, t);
      else parent[find(t)] = find(prev);
    }
  }
  const lo = new Map<number, number>(), hi = new Map<number, number>();
  for (let t = 0; t < tris; t++) {
    const r = find(t);
    for (let k = 0; k < 3; k++) {
      const y = arr[t * 9 + k * 3 + 1]!;
      lo.set(r, Math.min(lo.get(r) ?? Infinity, y));
      hi.set(r, Math.max(hi.get(r) ?? -Infinity, y));
    }
  }
  const out: number[] = [];
  for (let t = 0; t < tris; t++) {
    const r = find(t);
    for (let k = 0; k < 3; k++) out.push(lo.get(r)!, hi.get(r)!);
  }
  return out;
}


/** Vertex positions of a mesh in world space (xyz per vertex). */
function worldPositions(THREE: ThreeNS, m: THREE_NS.Mesh): Float32Array {
  const src = m.geometry.attributes.position!;
  const out = new Float32Array(src.count * 3);
  const v = new THREE.Vector3();
  for (let i = 0; i < src.count; i++) {
    v.fromBufferAttribute(src, i).applyMatrix4(m.matrixWorld);
    out.set([v.x, v.y, v.z], i * 3);
  }
  return out;
}

/**
 * Shading data derived from the GLB's own surfaces (no geometry is changed): for walls and columns the walking
 * surface under every vertex (skirting and kick plates sit at a fixed height above the local floor), for stair
 * surfaces each vertex's distance from its tread's front edge (non-slip nosing). See geomattrs.ts.
 */
function attachSurfaceData(THREE: ThreeNS, byRole: Map<string, THREE_NS.Mesh[]>) {
  const floorTris: number[] = [];
  for (const m of [...(byRole.get("floor") ?? []), ...(byRole.get("stairs_ramps") ?? [])]) {
    const pos = worldPositions(THREE, m);
    const idx = m.geometry.index;
    const n = idx ? idx.count : pos.length / 3;
    for (let i = 0; i < n; i++) {
      const k = (idx ? idx.getX(i) : i) * 3;
      floorTris.push(pos[k]!, pos[k + 1]!, pos[k + 2]!);
    }
  }
  const floors = buildFloorIndex(floorTris);
  for (const role of ["wall", "barriers"])
    for (const m of byRole.get(role) ?? [])
      m.geometry.setAttribute("aFloorY", new THREE.BufferAttribute(wallFloorAttribute(worldPositions(THREE, m), m.geometry.index?.array ?? null, floors), 1));
  for (const m of byRole.get("stairs_ramps") ?? []) {
    const idx = m.geometry.index;
    m.geometry.setAttribute("aNose", new THREE.BufferAttribute(noseDistances(worldPositions(THREE, m), idx ? idx.array : null), 1));
  }
  return floors;
}

/** Small studio-like environment for reflections, built with ctx.THREE (no example imports). */
function makeEnvironment(THREE: ThreeNS, renderer: THREE_NS.WebGLRenderer) {
  const env = new THREE.Scene();
  env.background = new THREE.Color(0x2a2722);
  const panel = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.97, 0.92).multiplyScalar(6) });
  const strip = new THREE.BoxGeometry(0.6, 0.05, 6);
  for (let i = -3; i <= 3; i++) {
    const m = new THREE.Mesh(strip, panel);
    m.position.set(i * 2.2, 3, 0);
    env.add(m);
  }
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshBasicMaterial({ color: 0x6b655c }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -1.6;
  env.add(floor);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const target = pmrem.fromScene(env, 0.02);
  strip.dispose();
  panel.dispose();
  floor.geometry.dispose();
  (floor.material as THREE_NS.Material).dispose();
  pmrem.dispose();
  return target; // caller disposes the render target (texture.dispose() alone leaks it)
}

/**
 * The walker's world, built once for the scene and, with stub materials, for the access replay
 * (pipeline/walker_replay.ts): the GLB's walkable and collider meshes by role, the solid doors, windows and
 * portal closures, the walk-bridge strips and the access-fence collider. Returned untiled; buildScene tiles them.
 * Nothing here touches the DOM, a renderer or a texture.
 */
export function assembleCollision(
  THREE: ThreeNS,
  gltfScene: THREE_NS.Object3D,
  o: {
    /** Material for a role (the scene's own; an access replay passes stubs with the same `roleSide`). */
    materialFor: (role: string) => THREE_NS.Material | undefined;
    toRenderer: (x: number, y: number, z: number) => THREE_NS.Vector3;
    enuToRenderer: (p: { x: number; y: number; z: number }) => readonly number[];
    fenceCollider: THREE_NS.Object3D;
  },
) {
  const { toRenderer } = o;
  const walkable: THREE_NS.Object3D[] = [];
  const colliders: THREE_NS.Object3D[] = [];
  const extra: THREE_NS.Mesh[] = [];
  const routeSegments = verifiedSegments(toRenderer);
  const meshesByRole = new Map<string, THREE_NS.Mesh[]>();
  gltfScene.traverse((obj) => {
    const m = obj as THREE_NS.Mesh;
    if (!m.isMesh) return;
    const role = (m.userData.gteki_role as string) ?? m.name;
    m.userData.gteki_source = "plateau";
    meshesByRole.set(role, [...(meshesByRole.get(role) ?? []), m]);
    if (role === "portals") {
      const { sky, beyond } = splitPortals(THREE, m, routeSegments);
      const beyondMesh = new THREE.Mesh(beyond, o.materialFor("portal_beyond"));
      beyondMesh.userData.gteki_role = "portal_beyond";
      beyondMesh.userData.gteki_source = "boundary";
      // Nothing past these openings is modelled: block walker and camera there.
      colliders.push(beyondMesh);
      extra.push(new THREE.Mesh(sky, o.materialFor("portal_sky")), beyondMesh);
      m.visible = false;
      return;
    }
    const mat = o.materialFor(role);
    if (mat) m.material = mat;
    if (role === "floor" || role === "stairs_ramps") walkable.push(m);
    // Ceilings too: walker side-rays (0.45/1.25 m) never reach them, but they keep the follow camera inside.
    if (role === "wall" || role === "barriers" || role === "transport" || role === "ceiling") colliders.push(m);
    if (role === "doors" || role === "windows") {
      // Shopfront doors and glazing open onto unmodelled rooms and must be solid. A panel a verified
      // route passes through, such as an exit's doors, stays open.
      const solid = new THREE.Mesh(solidDoors(THREE, m, routeSegments), o.materialFor("portal_beyond"));
      solid.visible = false;
      solid.userData.gteki_role = `${role}_solid`;
      solid.userData.gteki_source = "boundary";
      colliders.push(solid);
      extra.push(solid);
    }
    m.matrixAutoUpdate = false;
  });

  // Invisible strips over hairline cracks between PLATEAU floor polygons (pipeline/build_walkfix.py):
  // without them a ground ray landing in a sliver finds nothing and the walker stalls mid-floor.
  let bridges: THREE_NS.Mesh<THREE_NS.BufferGeometry, THREE_NS.MeshBasicMaterial> | null = null;
  const quads = (walkBridges as { quads: number[][][] }).quads;
  if (quads.length) {
    const pos = new Float32Array(quads.length * 12);
    const idx: number[] = [];
    quads.forEach((q, i) => {
      q.forEach(([x, y, z], k) => pos.set(o.enuToRenderer({ x: x!, y: y!, z: z! }), i * 12 + k * 3));
      idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeBoundingSphere();
    bridges = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })); // winding varies per crack
    bridges.name = "walk_bridges";
    bridges.userData.gteki_role = "walk_bridges";
    bridges.userData.gteki_source = "procedural";
    bridges.visible = false;
    bridges.updateMatrixWorld(true);
    bridges.matrixAutoUpdate = false;
    walkable.push(bridges);
  }

  colliders.push(o.fenceCollider);
  return { walkable, colliders, extra, meshesByRole, bridges };
}

/** Raycast-only tiles of the walker's world: what `StationScene.walkable` and `.colliders` are. */
export function tileCollision(THREE: ThreeNS, world: { walkable: THREE_NS.Object3D[]; colliders: THREE_NS.Object3D[] }) {
  return { walkable: raycastTiles(THREE, world.walkable, true), colliders: raycastTiles(THREE, world.colliders) };
}

/** Clear the surveyed side faces, ceiling fragments and daylight cap inside the x39 enclosure. */
function cutX39Shell(THREE: ThreeNS, root: THREE_NS.Object3D, toRenderer: (x: number, y: number, z: number) => THREE_NS.Vector3) {
  const bounds = new THREE.Box3().setFromPoints([toRenderer(168.1, -178.31, 29.84), toRenderer(176.35, -182.55, 35.05)]);
  const { min, max } = bounds;
  const resources: PortalCutResources = { geometries: [], materials: [], portalMeshes: new Map(), originals: new Map(), clippedMeshes: [], instances: [] };
  cutRegions(root, [{
    key: bounds, bounds, clip: null,
    planes: [p => p.x - min.x, p => max.x - p.x, p => p.y - min.y, p => max.y - p.y, p => p.z - min.z, p => max.z - p.z],
    accepts: () => true,
    rejectsMesh: mesh => !["wall", "ceiling", "portals"].includes(mesh.userData.gteki_role ?? mesh.name),
    admits: (_piece, mesh, triangle) => (mesh.userData.gteki_role ?? mesh.name) !== "portals" ||
      (triangle[0]!.y > 31 && triangle.every(p => Math.abs(p.y - triangle[0]!.y) < 0.01)),
  }], resources, new Set(), false);
  return resources;
}

/** Approximate enclosure panels around the surveyed exit flights, in ENU metres. */
function exitStairEnclosures(THREE: ThreeNS, toRenderer: (x: number, y: number, z: number) => THREE_NS.Vector3, low: boolean) {
  const positions: number[] = [], colors: number[] = [];
  const roof = new THREE.Color(0xc1beb7), wall = new THREE.Color(0xaaa79f);
  const lamp = new THREE.Color(1.5, 1.4, 1.25);
  const slab = new THREE.Color(0xb3b3ae);
  // Cut edge of the x39 landings: the paving stone in shade, so an edge does not merge with the floor below it.
  const stoneEdge = new THREE.Color(0.2, 0.18, 0.155);
  if (!low) {
    roof.multiplyScalar(1.55);
    lamp.multiplyScalar(2);
  }
  const triangle = (a: THREE_NS.Vector3, b: THREE_NS.Vector3, c: THREE_NS.Vector3, color: THREE_NS.Color) => {
    for (const p of [a, b, c]) {
      positions.push(p.x, p.y, p.z);
      colors.push(color.r, color.g, color.b);
    }
  };
  const panel = (a: THREE_NS.Vector3, b: THREE_NS.Vector3, c: THREE_NS.Vector3, d: THREE_NS.Vector3, color: THREE_NS.Color) => {
    triangle(a, b, c, color);
    triangle(a, c, d, color);
  };

  // x35: from the open street mouth above the follow camera down to the existing concourse ceiling.
  // The wider side also covers the escalators parallel to these flights.
  const x35 = (along: number, across: number, height: number) =>
    toRenderer(154 - 0.792 * along + 0.611 * across, 18.5 + 0.611 * along + 0.792 * across, height);
  // Exit 35: the sloping ceiling drops below the road before the cut ends (#2488).
  // The solid base in the street photos is about a third of the opening height.
  // Follow the grade from the landing (31.265 m) to the road at the back (31.64 m).
  const plinth = wall.clone().lerp(stoneEdge, 0.65);
  const rimTop = (along: number) => 32.21 + (along + 3.4) * 0.028;
  const profile = [[-3.4, 34.05, 31], [0, 34.05, 31], [4.6, 32.2, 28.8], [10.4, 29.43, 26.8]] as const;
  for (let i = 1; i < profile.length; i++) {
    const [a, topA, baseA] = profile[i - 1]!;
    const [b, topB, baseB] = profile[i]!;
    panel(x35(a, -4.15, topA), x35(b, -4.15, topB), x35(b, 1.7, topB), x35(a, 1.7, topA), roof);
    for (const side of [-4.15, 1.7]) {
      panel(x35(a, side, baseA), x35(b, side, baseB), x35(b, side, topB), x35(a, side, topA), wall);
      // Close the inside of the low wall down to the roof, starting exactly where they meet.
      const riseA = rimTop(a) - topA, riseB = rimTop(b) - topB;
      if (riseA > 0) {
        panel(x35(a, side, topA), x35(b, side, topB), x35(b, side, rimTop(b)), x35(a, side, rimTop(a)), plinth);
      } else if (riseB > 0) {
        const meet = a + (b - a) * -riseA / (riseB - riseA);
        triangle(x35(meet, side, rimTop(meet)), x35(b, side, topB), x35(b, side, rimTop(b)), plinth);
      }
    }
    for (const offset of [-0.78, 0.78]) {
      panel(x35(a, offset - 0.045, topA - 0.025), x35(b, offset - 0.045, topB - 0.025),
        x35(b, offset + 0.045, topB - 0.025), x35(a, offset + 0.045, topA - 0.025), lamp);
    }
  }
  // Mitred corners join both sides to the back, leaving the street mouth clear.
  const rim = (along: number, side: number, rear: boolean) => {
    const top = rimTop(along);
    const at = (out: number, h: number) => x35(along + (rear ? out : 0), side + Math.sign(side) * out, h);
    const points = [at(0.22, 31.15), at(0.22, top - 0.045), at(0.175, top), at(0, top)] as const;
    if (!rear) {
      panel(points[0], points[1], points[3], at(0, 31.15), plinth);
      triangle(points[1], points[2], points[3], wall);
    }
    return points;
  };
  const [end, depth] = profile.at(-1)!;
  const border = [rim(-3.4, -4.15, false), rim(end, -4.15, true), rim(end, 1.7, true), rim(-3.4, 1.7, false)] as const;
  for (let i = 1; i < border.length; i++) {
    const a = border[i - 1]!, b = border[i]!;
    for (const [j, tint] of [plinth, wall, slab].entries()) panel(a[j]!, b[j]!, b[j + 1]!, a[j + 1]!, tint);
  }
  panel(border[1][3], border[2][3], x35(end, 1.7, depth), x35(end, -4.15, depth), plinth);
  // Close the strip uncovered by the road cut. Tuck the inner edge under the treads
  // and follow both flights and the intermediate landing out to the right wall.
  const x35Apron = [[-0.035, 31.265], [4.28, 29.25], [4.6, 29.08], [5.35, 29.08], [10, 27], [10.4, 26.88]] as const;
  for (let i = 1; i < x35Apron.length; i++) {
    const [a, h] = x35Apron[i - 1]!, [b, k] = x35Apron[i]!;
    panel(x35(a, 0.85, i === 1 ? h : h - 0.2), x35(b, 0.85, k - 0.2), x35(b, 1.7, k), x35(a, 1.7, h), slab);
  }
  // Continue the sightline past the end of the x35 canopy into daylight.
  // The underside faces the stairs, leaving the street and overview open from above.
  const skyGeometry = new THREE.BufferGeometry().setFromPoints([
    x35(-12, -4.15, 34.05), x35(-3.4, -4.15, 34.05), x35(-3.4, 1.7, 34.05),
    x35(-12, -4.15, 34.05), x35(-3.4, 1.7, 34.05), x35(-12, 1.7, 34.05),
  ]);
  skyGeometry.computeVertexNormals();
  const x35Daylight = new THREE.Mesh(skyGeometry, new THREE.MeshBasicMaterial({ color: new THREE.Color(0.86, 0.92, 1.0) }));
  x35Daylight.name = "ikebukuro-x35-daylight";
  x35Daylight.userData.gteki_role = "stairs_ramps";

  // x39: enclose the upper switchback up to the open street mouth at the east end.
  const x39Shell = positions.length / 3;
  const x39 = (x: number, y: number, height = 35.05) => toRenderer(x, y, height);
  panel(x39(168.1, -177), x39(176.35, -177), x39(176.35, -182.55), x39(168.1, -182.55), roof);
  panel(x39(168.1, -177, 29.3), x39(168.1, -182.55, 29.3), x39(168.1, -182.55), x39(168.1, -177), wall);
  panel(x39(168.1, -182.55, 29.3), x39(176.35, -182.55, 29.3), x39(176.35, -182.55), x39(168.1, -182.55), wall);
  // The north side follows the upper stair edge and meets the surveyed ceiling
  // of the lower flight at 31.84 m, leaving the passage below it clear.
  panel(x39(168.1, -178.31, 31.84), x39(176.35, -178.31, 31.84), x39(176.35, -178.31), x39(168.1, -178.31), wall);
  // Continue that wall to the floor on either side of the lower passage.
  const returnBase = 29.29;
  const eastJamb = 174.35;
  for (const [west, east] of [[168.1, 172.407], [eastJamb, 176.35]] as const) {
    panel(x39(west, -178.31, returnBase), x39(east, -178.31, returnBase),
      x39(east, -178.31, 31.84), x39(west, -178.31, 31.84), wall);
  }
  panel(x39(176.35, -178.31, returnBase), x39(176.35, -182.55, returnBase), x39(176.35, -182.55, 32.79), x39(176.35, -178.31, 32.79), wall);
  const x39ShellEnd = positions.length / 3;
  // Join the east return to the surveyed floor, overlapping just below its 29.30 m surface.
  panel(x39(eastJamb, -178.31, returnBase), x39(176.35, -178.31, returnBase),
    x39(176.35, -179.25, returnBase), x39(eastJamb, -179.25, returnBase), slab);
  for (const y of [-178.4, -181.25]) {
    panel(x39(169.2, y, 35.025), x39(173.6, y, 35.025), x39(173.6, y + 0.09, 35.025), x39(169.2, y + 0.09, 35.025), lamp);
  }

  // The surveyed treads and risers are open underneath and at their sides. Close the exposed
  // upper flights with a smooth soffit, stringer faces and a landing fascia below the walking surface.
  const stairSlab = (topLeft: THREE_NS.Vector3, topRight: THREE_NS.Vector3, footLeft: THREE_NS.Vector3, footRight: THREE_NS.Vector3, edge = slab) => {
    const below = (p: THREE_NS.Vector3) => p.clone().setY(p.y - 0.32);
    const a = below(topLeft), b = below(topRight), c = below(footLeft), d = below(footRight);
    panel(a, b, d, c, slab);
    panel(topLeft, a, c, footLeft, edge);
    panel(topRight, footRight, d, b, edge);
    panel(topLeft, topRight, b, a, edge);
  };
  stairSlab(x35(-0.035, -0.94, 31.265), x35(-0.035, 0.96, 31.265),
    x35(4.28, -0.94, 29.25), x35(4.28, 0.96, 29.25));
  // Front and back edges of the surveyed treads (stair068, stair060 and stair055).
  const topLeft = x39(172.431, -178.354, 32.646), topRight = x39(172.993, -179.753, 32.646);
  const flights = [
    { foot: [x39(170.802, -178.512, 31.565), x39(171.364, -179.912, 31.565)], end: [topLeft, topRight], steps: 8 },
    { foot: [x39(171.657, -182.1, 30.187), x39(172.545, -180.926, 30.187)],
      end: [x39(170.414, -181.159, 31.07), x39(171.302, -179.986, 31.07)], steps: 6 },
    { foot: [x39(173.047, -180.264, 29.487), x39(174.253, -181.183, 29.487)],
      end: [x39(172.576, -180.882, 29.86), x39(173.782, -181.801, 29.86)], steps: 3 },
  ] as const;
  for (const { foot, end, steps } of flights) {
    const below = (p: THREE_NS.Vector3) => p.clone().setY(p.y - 0.32);
    const [footLeft, footRight] = foot, [endLeft, endRight] = end;
    panel(below(footLeft), below(footRight), below(endRight), below(endLeft), slab);
    // A narrow curb closes the side of the surveyed stair all the way up: along the nosings,
    // then level beside the top tread (`end` is that tread's back edge, one going past its nosing).
    // Its cap and outer face sit outside the tread footprint.
    const lastNose = (from: THREE_NS.Vector3, to: THREE_NS.Vector3) => from.clone().lerp(to, (steps - 1) / steps).setY(to.y);
    const noseLeft = lastNose(footLeft, endLeft), noseRight = lastNose(footRight, endRight);
    for (const [start, finish, acrossStart, acrossEnd] of [
      [footLeft, noseLeft, footRight, noseRight], [noseLeft, endLeft, noseRight, endRight],
      [footRight, noseRight, footLeft, noseLeft], [noseRight, endRight, noseLeft, endLeft],
    ] as const) {
      const innerStart = start.clone().setY(start.y + 0.06);
      const innerEnd = finish.clone().setY(finish.y + 0.06);
      const outerStart = start.clone().lerp(acrossStart, -0.025).setY(innerStart.y);
      const outerEnd = finish.clone().lerp(acrossEnd, -0.025).setY(innerEnd.y);
      panel(innerStart, innerEnd, outerEnd, outerStart, wall);
      panel(innerStart, below(start), below(finish), innerEnd, wall);
      panel(outerStart, outerEnd, below(outerEnd).setY(finish.y - 0.32), below(outerStart).setY(start.y - 0.32), wall);
      // Close the hollow curb where it stops: at the flight's foot and behind its top tread.
      if (start === footLeft || start === footRight) panel(innerStart, outerStart, below(outerStart).setY(start.y - 0.32), below(start), wall);
      if (finish === endLeft || finish === endRight) panel(innerEnd, outerEnd, below(outerEnd).setY(finish.y - 0.32), below(finish), wall);
    }
  }

  // Continue the top tread straight into its level landing, keeping the lower turn open.
  const landingLeft = topLeft.clone().add(new THREE.Vector3(1, 0, 0));
  const landingRight = topRight.clone().add(new THREE.Vector3(1, 0, 0));
  stairSlab(landingLeft, landingRight, topLeft, topRight, stoneEdge);
  // The north guard stands on the landing against the wall. The south one is carried on brackets outside
  // the landing edge, so its posts leave the whole landing free for a visitor.
  const southGuard = (p: THREE_NS.Vector3) => p.clone().setZ(p.z + 0.20);
  const northGuard = (p: THREE_NS.Vector3, across: THREE_NS.Vector3) => p.clone().addScaledVector(across.clone().sub(p).normalize(), 0.10);
  const x39LandingGuards = ([
    [southGuard(topRight), southGuard(landingRight)],
    [northGuard(topLeft, topRight), northGuard(landingLeft, landingRight)],
  ] as const).map(([start, end]) => ({ a: { x: start.x, y: -start.z }, b: { x: end.x, y: -end.z }, zMin: start.y, zMax: start.y + 0.9,
    source: "procedural", role: "barriers" }));
  const southPosts = [0.25, 0.75, 0.97];
  for (const t of southPosts) {
    const edge = topRight.clone().lerp(landingRight, t), post = southGuard(edge);
    const [x0, x1, z0, z1] = [edge.x - 0.03, edge.x + 0.03, edge.z, post.z + 0.03];
    const at = (x: number, z: number, drop: number) => new THREE.Vector3(x, edge.y - drop, z);
    for (const drop of [0.1, 0.16]) panel(at(x0, z0, drop), at(x1, z0, drop), at(x1, z1, drop), at(x0, z1, drop), stoneEdge);
    for (const x of [x0, x1]) panel(at(x, z0, 0.1), at(x, z1, 0.1), at(x, z1, 0.16), at(x, z0, 0.16), stoneEdge);
    panel(at(x0, z1, 0.1), at(x1, z1, 0.1), at(x1, z1, 0.16), at(x0, z1, 0.16), stoneEdge);
  }
  // The surveyed middle landing is a bare sheet at two levels. Give its free sides an edge and a soffit.
  for (const [height, rim] of [
    [31.22, [[170.414, -181.159], [169.055, -180.131], [171.302, -179.986]]],
    [31.41, [[169.055, -180.131], [168.532, -179.735], [169.33, -178.679], [170.802, -178.512], [171.317, -179.794]]],
  ] as const) {
    const under = height - 0.32;
    for (let i = 1; i < rim.length - 1; i++) {
      const [x0, y0] = rim[i - 1]!, [x1, y1] = rim[i]!, [x2, y2] = rim[i + 1]!, [xo, yo] = rim[0]!;
      panel(x39(x0, y0, height), x39(x1, y1, height), x39(x1, y1, under), x39(x0, y0, under), stoneEdge);
      triangle(x39(xo, yo, under), x39(x1, y1, under), x39(x2, y2, under), slab);
    }
  }
  // The two undersides are 0.19 m apart: carry the upper one to the lower one's edge and close the step between them.
  triangle(x39(169.055, -180.131, 31.09), x39(171.317, -179.794, 31.09), x39(171.302, -179.986, 31.09), slab);
  panel(x39(169.055, -180.131, 31.09), x39(171.302, -179.986, 31.09), x39(171.302, -179.986, 30.9), x39(169.055, -180.131, 30.9), slab);
  // The lower landing slab stops at the surveyed walls round the 29.30 m floor. Its edge stands 5 mm in front
  // of them, so the step down has the landings' edge colour without sharing a plane with the survey.
  const floorEdge = [[172.407, -178.31], [172.4526, -178.6693], [172.2865, -178.6913], [172.4114, -179.8334], [173.2534, -179.7318]] as const;
  for (let i = 1; i < floorEdge.length; i++) {
    const [x0, y0] = floorEdge[i - 1]!, [x1, y1] = floorEdge[i]!;
    panel(x39(x0, y0, returnBase), x39(x1, y1, returnBase), x39(x1, y1, 29.84), x39(x0, y0, 29.84), stoneEdge);
  }
  // Cap the ground behind the surveyed walls east of the lower flight.
  const cap = ([[173.9, -182.55], [176.35, -182.55], [176.35, -179.25], [175.536, -179.25], [175.348, -179.496], [175.42, -179.551],
    [174.204, -181.147], [174.253, -181.183], [173.9, -181.646]] as const).map(([x, y]) => new THREE.Vector2(x, y));
  for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(cap, []) as [number, number, number][]) {
    triangle(x39(cap[a]!.x, cap[a]!.y, 29.84), x39(cap[b]!.x, cap[b]!.y, 29.84), x39(cap[c]!.x, cap[c]!.y, 29.84), slab);
  }
  panel(x39(175.536, -179.25, returnBase), x39(176.35, -179.25, returnBase), x39(176.35, -179.25, 29.84), x39(175.536, -179.25, 29.84), stoneEdge);
  const thresholdStart = positions.length;
  panel(topLeft, landingLeft, landingRight, topRight, slab);
  // Close the survey seam between the two coplanar triangles at the lower flight's landing.
  triangle(x39(172.332, -177.769, 29.2), x39(172.334, -177.770, 29.2), x39(174.219, -177.463, 29.2), slab);
  // Continue the lower landing below the surveyed floor. Its notch follows
  // stair055 on both sides and stops at the back of the top tread.
  const apron = [...floorEdge.slice(0, 4), [172.9, -180.457], [172.576, -180.882], [173.782, -181.801]] as const;
  for (let i = 1; i < apron.length; i++) {
    const [x0, y0] = apron[i - 1]!, [x1, y1] = apron[i]!;
    panel(x39(168.1, y0, 29.84), x39(x0, y0, 29.84), x39(x1, y1, 29.84), x39(168.1, y1, 29.84), slab);
  }
  // Between the floor's south edge and the flight, carry the slab on to the surveyed wall.
  panel(x39(172.4114, -179.8334, 29.84), x39(173.2534, -179.7318, 29.84), x39(173.375, -179.83, 29.84), x39(172.9, -180.457, 29.84), slab);
  const notchEnd = x39(173.782, -181.801, 29.84), corner = x39(173.9, -181.801, 29.84);
  panel(x39(168.1, -181.801, 29.84), corner, x39(173.9, -182.55, 29.84), x39(168.1, -182.55, 29.84), slab);
  triangle(notchEnd, x39(173.9, -181.646, 29.84), corner, slab);
  // Continue the x35 upper tread back to the canopy mouth across the street landing.
  panel(x35(-3.4, -4.15, 31.265), x35(-0.035, -4.15, 31.265),
    x35(-0.035, 1.7, 31.265), x35(-3.4, 1.7, 31.265), slab);
  const thresholdGeometry = new THREE.BufferGeometry();
  thresholdGeometry.setAttribute("position", new THREE.Float32BufferAttribute(positions.slice(thresholdStart), 3));
  const threshold = new THREE.Mesh(thresholdGeometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  threshold.userData.gteki_role = "stairs_ramps";

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  mesh.name = "ikebukuro-exit-stair-enclosures";
  mesh.userData.gteki_role = "stairs_ramps";
  mesh.add(x35Daylight);
  // Keep a separate camera target so the follow boom cannot cross a panel.
  const blocker = mesh.clone(false);
  blocker.userData.gteki_role = "camera_blocker";
  blocker.userData.gteki_source = "procedural";

  // The surveyed treads have no handrails. Follow their edges instead of the
  // graph's wider switchback, whose generic guards bridge adjacent flights.
  const railGeometry = new THREE.CylinderGeometry(0.026, 0.026, 1, 8);
  const railMaterial = new THREE.MeshBasicMaterial({ color: 0x929a9e });
  finishExit39(THREE, mesh, railMaterial, x39Shell, x39ShellEnd, thresholdStart / 3);
  const rail = (from: THREE_NS.Vector3, to: THREE_NS.Vector3) => {
    const section = new THREE.Mesh(railGeometry, railMaterial);
    section.userData.gteki_role = "stairs_ramps";
    const direction = to.clone().sub(from);
    section.position.copy(from).lerp(to, 0.5);
    section.scale.y = direction.length();
    section.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
    mesh.add(section);
  };
  // Use open rails on the level landing so the guard does not veil the stairs below.
  for (const [i, { a, b, zMin, zMax }] of x39LandingGuards.entries()) {
    const south = i === 0;
    const start = x39(a.x, a.y, zMax), end = x39(b.x, b.y, zMax);
    rail(start, end);
    for (const t of south ? southPosts : [0, 0.25, 0.75, 1]) {
      const top = start.clone().lerp(end, t);
      rail(top.clone().setY(zMin - (south ? 0.16 : 0.04)), top);
    }
  }
  const x39Walls: WallSegment[] = [...x39LandingGuards];
  for (const { foot, end, steps } of flights) {
    for (const inset of [0.04, 0.96]) {
      const bottom = foot[0].clone().lerp(foot[1], inset);
      const top = end[0].clone().lerp(end[1], inset);
      const firstPost = bottom.clone().lerp(top, 0.02).setY(bottom.y - 0.04);
      const lastPost = top.clone().lerp(bottom, 0.02).setY(top.y - 0.04);
      const risePerStep = (top.y - bottom.y) / (steps - 1);
      const railStart = bottom.clone().setY(bottom.y + 0.82);
      const railEnd = top.clone().setY(top.y + 0.82 + risePerStep);
      rail(railStart, railEnd);
      // The upper flight's south rail turns out to the bracketed landing guard.
      if (end[0] === topLeft && inset === 0.96) rail(railEnd, x39(x39LandingGuards[0]!.a.x, x39LandingGuards[0]!.a.y, x39LandingGuards[0]!.zMax));
      rail(firstPost, railStart.clone().lerp(railEnd, 0.02));
      rail(lastPost, railEnd.clone().lerp(railStart, 0.02));
      // Use the rail's footprint and each tread's own height for walker collision.
      for (let step = 0; step < steps; step++) {
        const from = bottom.clone().lerp(top, step / steps);
        const to = bottom.clone().lerp(top, (step + 1) / steps);
        x39Walls.push({
          a: { x: from.x, y: -from.z }, b: { x: to.x, y: -to.z },
          zMin: bottom.y + risePerStep * step,
          zMax: THREE.MathUtils.lerp(railStart.y, railEnd.y, (step + 1) / steps),
          source: "procedural", role: "barriers",
        });
      }
    }
  }
  // Match the opaque, two-sided shell in the desktop depth pass. Alpha zero marks the
  // enclosure as matte in the floor-reflection pass while keeping its normals and depth.
  const normal = new THREE.MeshNormalMaterial({
    side: THREE.DoubleSide, blending: THREE.NoBlending, transparent: true, opacity: 0,
  });
  normal.allowOverride = false;
  return { mesh, blocker, normal, threshold, railGeometry, railMaterial, x35Daylight, x39Walls };
}

// The open end of the canopy is in view from both flights, well before the camera reaches
// street height. Use the walker's feet in the same plan frame as the canopy and its road cut.
function onExit35Flight(position: THREE_NS.Vector3) {
  const { origin, along, across, landingEnd, floor } = EXIT35_FRAME;
  if (position.y <= 26.88 || position.y > floor) return false;
  const east = position.x - origin[0], north = -position.z - origin[1];
  const a = east * along[0] + north * along[1], b = east * across[0] + north * across[1];
  // Stay between the two edges of the stair slab. The parallel escalator is also under the canopy.
  return a >= landingEnd && a <= 10.4 && b >= -0.94 && b <= 0.96;
}

// The walker has already moved on an exit spawn or jump. The host places its camera after update(),
// and the floor probe can lag by a whole render (or be skipped by a cut). Use the walker for this step
// so the street and its camera blockers are present before the first boom cast.
export function createStreetContextGate(
  root: THREE_NS.Object3D,
  exitTops: readonly THREE_NS.Vector3[],
  probe: Pick<ReturnType<typeof trackCamera>, "read"> | null,
) {
  let exitEye: number | undefined;
  let flight = false;
  return {
    approach(position: THREE_NS.Vector3) {
      flight = onExit35Flight(position);
      exitEye = atStreetTop(position, exitTops) ? position.y + WALKER_BODY.eyeM : undefined;
    },
    visible(camera: THREE_NS.Camera | undefined, grade: number | null) {
      const y = exitEye ?? camera?.position.y;
      const onFlight = flight;
      exitEye = undefined;
      flight = false;
      if (y === undefined) {
        const seen = probe?.read();
        return seen != null && contextVisibleAt(seen.y, grade, seen.fogged);
      }
      // Overview disables host fog. Auxiliary desktop passes may draw without fog during a walk.
      let host = root;
      while (host.parent) host = host.parent;
      const fogged = (host as THREE_NS.Scene).fog != null;
      return onFlight ? grade !== null && fogged : contextVisibleAt(y, grade, fogged);
    },
  };
}

/** Distance from a deferred non-Central-2 gate array that triggers immediate loading (keeps Central 2 at ~15 m deferred). */
export const OTHER_GATE_LOAD_RADIUS_M = 12;
/** Distance from a deferred square column that triggers immediate loading (keeps Central 2 at ~41 m deferred). */
export const SQUARE_COLUMN_LOAD_RADIUS_M = 35;

export function nearAnyXZ(position: THREE_NS.Vector3, points: readonly THREE_NS.Vector3[], radiusM: number): boolean {
  const r2 = radiusM * radiusM;
  for (const p of points) {
    const dx = position.x - p.x, dz = position.z - p.z;
    if (dx * dx + dz * dz <= r2) return true;
  }
  return false;
}

/** True while Explorer is showing the station overview (metric grid present or camera elevated above street level). */
export function isOverviewCamera(root: THREE_NS.Object3D, camera: THREE_NS.Camera, streetY: number | null): boolean {
  let host: THREE_NS.Object3D = root;
  while (host.parent) host = host.parent;
  if (host.children.some((c) => c.name === "overview-metric-grid")) return true;
  return camera.position.y > (streetY ?? 32) + 25;
}

export async function buildScene(ctx: SceneContext): Promise<StationScene> {
  let phaseStart = performance.now();
  const measure = (phase: string) => {
    const end = performance.now();
    performance.measure(`ikebukuro:scene:${phase}`, { start: phaseStart, end });
    phaseStart = end;
  };
  const THREE = ctx.THREE;
  const low = ctx.quality === "low";
  const toRenderer = (x: number, y: number, z: number) => new THREE.Vector3(...ctx.enuToRenderer({ x, y, z }));
  // Kit finish packs (scene/finishes.json, empty today): a role without one keeps its procedural texture.
  const northCast = ctx.previewNext && !low ? import("./north-link-people.ts").catch(error => {
    console.warn("[ikebukuro] North Link crowd unavailable", error);
    return null;
  }) : null;
  const finishes = await loadFinishPacks(THREE, ctx, finishManifest as FinishManifest, low);
  const mats = createMaterials(THREE, low, finishes.packs, ctx.previewNext);
  if (ctx.previewNext) {
    // The retail overlay meets the surveyed concourse at the same B1 level.
    // Give the surveyed floor depth priority where the two surfaces overlap.
    const floor = mats.byRole.floor!;
    floor.polygonOffset = true;
    floor.polygonOffsetFactor = -1;
    floor.polygonOffsetUnits = -1;
    if (!low) markPostFxEmitter(mats.byRole.light_fixtures);
  }
  const root = new THREE.Group();
  root.name = "ikebukuro";
  // These flights have surveyed stair meshes. Omit the overlapping display stairs, lights and short rails.
  // The short flights inside the station (stair025 to the Central gates, stair016 on the way to Exit 35, stair001, stair002
  // and stair024) are surveyed whole and open: walls or treads hold both sides and no slab lies over them. A well along the
  // graph line only cut the floor at their foot and head and railed the steps (#2351, #2364).
  const openStairs = ["n_top__n_low", "e_hall_stair_top__e_hall_stair_foot", "s41_stair_foot__s41_stair_top", "s38_j__s41_j", "sp_e__s38_w"];
  // n_e__ne_j is surveyed too: stair010, stair020 and the esc03 escalators fill the opening, the PLATEAU floor at 28.45
  // already ends at the stair head (walk_bridges carries the 0.3 m strip to the top nosing) and the 26.24 floor reaches
  // the foot. Its graph well only cut the floor at the foot and top, hung bands and a rail across the opening and drew
  // the connector's bent legs as extra rails and dark nosing panels over the steps (#2387). Omit both visuals, but keep
  // its connector walk support and colliders as for a guarded edge (not in modelledStairCollisionEdges).
  // ne_j__x26 (stair057) is surveyed whole too: the 26.24 floor reaches its foot, the PLATEAU stairs_ramps landing at 32.25
  // meets its head, walls hold both sides and no drawn slab lies over the walking line (the 32.25 portals shell is hidden).
  // Its graph well cut the visible surveyed nosings (kit_catalog:nosing:3) and the walkable walk_bridges stair, left a floor
  // gap at the top and hung a band and rails inside the width; the connector's dark nosing strips and rails also stood in
  // the walking line (#2387). Keep its camera seam pin in the probe: the high tier's top nosing supplies a 32.05 m cap level.
  const surveyedOpenStairs = [...openStairs, "n_e__ne_j", "ne_j__x26"];
  root.userData.modelledOpenStairEdges = surveyedOpenStairs;
  // w_n__x17 and w_nw__x10 are surveyed whole (PLATEAU stairs_ramps treads, kit nosings and rails, walls on both
  // sides), but the visible 32.56 ceiling and the 33.15 portals lip cross their top flights, so their graph wells must
  // stay. Keep the cut, the camera probe and the rail guard walls; suppress only the connector's own flights, dark
  // nosing panels and rails, and the well band and rail drawn inside the width (#2387).
  // n_c__x22 is surveyed whole too (PLATEAU stairs_ramps treads, kit nosings and rails at stair041 and stair059, one
  // wall holding its b side), but its top flight rises through the visible ceiling at 32.23, so its graph well cut must
  // stay. Its connector's own flights and rails stood 0.35 m beside the walking line and the well band and rail hung
  // over the top flight (#2387): drop the connector visuals and hide the well band and rail drawing, keep the cut,
  // camera probe, rail guard walls, walk support and colliders.
  root.userData.modelledStairEdges = ["w_n__x18", "e_low__x35", "s39_f__x39", "ne_k__x32", "ne_j__x25", "w_n__x17", "w_nw__x10", "n_c__x22", ...surveyedOpenStairs];
  // At 35 the straight support rose above stair017, its landing and stair051. Use the measured treads
  // and side barriers at 35 and 39. Exit 18 keeps its generated support and walls, but its graph enters stair070 and stair071
  // by a one-riser leg, so that support stood up to a riser above the surveyed landings: there, on straight-down rays, the
  // surveyed treads and landings under it carry the walker (raycast.ts preferAuthoredGround).
  root.userData.modelledStairCollisionEdges = ["s39_f__x39", "e_low__x35", ...openStairs];
  root.userData.modelledStairTreadEdges = ["w_n__x18"];
  root.userData.modelledStairwellSlabEdges = ["e_low__x35", "s39_f__x39"];
  // The surveyed x18 stair walls and coping follow the real opening. Its offset graph well still stops
  // the follow camera, but its two generic slab-edge bands would hang across stair071.
  // At x32 the guard follows the closure, not the offset graph rectangles. Preserve the original
  // probe, walk-support and barrier geometry (including the high-tier glass), suppress only their visuals.
  // x25 likewise (exit25_finish.ts): its graph rectangles hung slab bands and 2.2 m rails across the 3.05 m opening.
  // At x27 the two slab ends at the turn float across the descending treads. Keep the full camera probe and rails.
  // At w_n__x17 and w_nw__x10 the surveyed stairs fill the wells: hide their band and rail drawing, keep the camera
  // blocker and walls. n_c__x22 likewise (#2387).
  root.userData.stairwellProbeOnlyBandEdges = ["w_n__x18", "ne_k__x32", "ne_j__x25", "e_27j__x27", "w_n__x17", "w_nw__x10", "n_c__x22"];
  if (ctx.previewNext) {
    // The transverse slab ends at these joints run across the walking line
    // when the camera bands are merged into the solid shell.
    root.userData.stairwellCameraSeams = ["e_27j__x27", "ne_j__x26", "n_e__ne_j"];
  }
  root.userData.stairwellProbeOnlyRailEdges = ["ne_k__x32", "ne_j__x25", "e_low__x35", "w_n__x17", "w_nw__x10", "n_c__x22"];
  root.userData.modelledStairwellRailEdges = ["s39_f__x39"];
  const { mesh: stairEnclosures, blocker: stairEnclosureBlocker, normal: stairEnclosureNormal, threshold, railGeometry, railMaterial, x35Daylight, x39Walls } =
    exitStairEnclosures(THREE, toRenderer, low);
  root.userData.gteki_gtao_depth_twins = [{ mesh: stairEnclosures, twin: stairEnclosureNormal, original: stairEnclosures.material }];

  // On train arrival the pilot needs street context before it can finish cutting
  // the station. Overlap the two GLBs, keeping the same optional-context fallback.
  const streetAsset = ctx.railArrivalNode
    ? ctx.loadGlb(CONTEXT_GLB[ctx.quality]).catch(() => null) : null;
  let gltf: GLTF;
  let baked = true;
  try {
    gltf = await ctx.loadGlb(GLB);
  } catch {
    gltf = await ctx.loadGlb(GLB_FALLBACK);
    baked = false;
  }
  measure("baseAssets");
  gltf.scene.updateMatrixWorld(true);
  const x39Cut = cutX39Shell(THREE, gltf.scene, toRenderer);
  measure("x39Cut");
  // Kit pieces (scene/kit/kit.json, tier by quality): visual-only instances on data the station already has.
  // They never enter `walkable` or `colliders`; a piece that fails to load leaves the procedural label board.
  // The three JR gate nodes get one REPRESENTATIVE array each (aisle count and orientation unverified; see kit.ts).
  const columns = (columnsFile as unknown as ColumnsFile).columns;
  // Curated shopfronts (#209): visual only, in the surveyed PLATEAU openings.
  const shops = (shopPlacements as unknown as { shops: Shop[] }).shops;
  const openings = (shopOpenings as unknown as { openings: Opening[] }).openings;
  const retail = ctx.previewNext ? openingShops(shops, openings) : { shops, openings };
  const manifest = kitManifest as KitManifest;
  // Load the 2K lightmap first on both tiers; desktop upgrades seamlessly to the 4K bake once the visitor moves.
  const lightmapAsset = baked
    ? ctx.loadTexture(LIGHTMAP.low, { colorSpace: "srgb", flipY: false }).catch(() => null) : null;
  const shopInputs = {
    shops: [...retail.shops, ...(ctx.privateShops?.shops ?? [])] as Shop[],
    openings: [...retail.openings, ...(ctx.privateShops?.openings ?? [])] as Opening[],
  };
  const [kit, centralKit, ticketHall, eagerShopKit, signKit] = await Promise.all([
    loadKit(THREE, ctx, manifest, (accessFences as AccessFences).marks, low,
      graph as unknown as KitGraph, new URL("../../../assets/library/jp-station/silver-green.glb", import.meta.url), ctx.previewNext === true),
    ctx.previewNext ? import("./central-kit.ts").then(module => module.default) : null,
    ctx.previewNext ? import("./ticket-hall.ts") : null,
    ctx.previewNext ? null : loadShopKit(THREE, ctx, manifest, shopInputs.shops, shopInputs.openings, low),
    // Phones keep the sign frames but not their rods.
    loadSignKit(THREE, ctx, manifest, low, { omitPhoneRods: true }),
  ]);
  const nonCentralColumns = centralKit ? columns.filter(c => !centralKit.columns.has(c.id)) : columns;
  const deferredSquareColumns = ctx.previewNext && !low ? nonCentralColumns.filter(c => c.kit === "gteki_column_square_600") : [];
  const eagerColumns = deferredSquareColumns.length ? nonCentralColumns.filter(c => c.kit !== "gteki_column_square_600") : nonCentralColumns;
  const columnKit = await loadColumnKit(THREE, ctx, manifest, eagerColumns, low);
  measure("kitAssets");
  const fences = buildAccessFences(THREE, accessFences as AccessFences, toRenderer, kit.railed, ctx.previewNext);
  const { walkable, colliders, extra, meshesByRole, bridges } = assembleCollision(THREE, gltf.scene, {
    materialFor: (role) => mats.byRole[role],
    toRenderer,
    enuToRenderer: ctx.enuToRenderer,
    fenceCollider: fences.collider,
  });
  // Keep the surveyed panels for collision. Apply the central passage door cut after this one.
  const doorways = openRouteDoorways(THREE, meshesByRole.get("doors") ?? [], toRenderer);
  const floors = attachSurfaceData(THREE, meshesByRole);
  root.userData.surveyedStairChecks = surveyedStairChecks(THREE, root, meshesByRole.get("stairs_ramps") ?? []);
  measure("collisionAndSurfaceData");
  root.add(gltf.scene, ...extra);
  const backingPositions = underfloorBacking.triangles.flatMap(({ enu }) => enu.flatMap(([x, y, z]) =>
    ctx.enuToRenderer({ x: x!, y: y!, z: z! })));
  const backingGeometry = new THREE.BufferGeometry();
  backingGeometry.setAttribute("position", new THREE.Float32BufferAttribute(backingPositions, 3));
  backingGeometry.computeVertexNormals();
  backingGeometry.computeBoundingSphere();
  const backingMaterial = mats.byRole.floor!.clone() as THREE_NS.MeshStandardMaterial;
  backingMaterial.side = THREE.DoubleSide;
  backingMaterial.lightMap = null;
  const backing = new THREE.Mesh(backingGeometry, backingMaterial);
  backing.name = "underfloor_backing";
  backing.userData.gteki_role = "underfloor_backing";
  backing.userData.gteki_source = "plateau";
  backing.matrixAutoUpdate = false;
  root.add(backing);
  if (bridges) root.add(bridges);

  // Surveyed floor outside the routable areas (e.g. the JR-Tobu passage, possibly a fare-paid transfer
  // concourse) has no verified access: it stays visible, but their outline is fenced and labelled.
  root.add(fences.visual, fences.collider);

  // Neutral decorative wall props (#858 item 12): one merged mesh (one draw; the interactive machine's reaction
  // shares that draw) and one invisible box collider per prop for the walker.
  const wallProps = buildWallProps(THREE, mergeGeometries, toRenderer, wallPropPlacements, "ikebukuro");
  root.add(wallProps);
  const propColliderMaterial = new THREE.MeshBasicMaterial({ visible: false });
  const propColliders: THREE_NS.Mesh[] = [];
  for (const p of wallPropPlacements) {
    const height = p.kind === "kiosk" ? 2 : 1.85;
    const geometry = new THREE.BoxGeometry(p.w, height, p.d);
    const centre = toRenderer(p.wall[0] + p.n[0] * (p.d / 2 - 0.02), p.wall[1] + p.n[1] * (p.d / 2 - 0.02), p.z + height / 2);
    geometry.rotateY(Math.atan2(p.n[0], -p.n[1]));
    geometry.translate(centre.x, centre.y, centre.z);
    const collider = new THREE.Mesh(geometry, propColliderMaterial);
    collider.name = `wall-prop-collider:${p.id}`;
    collider.userData.gteki_role = "collider";
    collider.userData.gteki_source = "procedural";
    propColliders.push(collider);
    colliders.push(collider);
  }

  // Street-level context buildings (#39): visual only, so they never join walkable or colliders (and
  // assembleCollision never sees them). They do stop the follow camera, through separate low-poly blockers
  // (context.ts) that the explorer reads once at resolve, so they exist now and fill when the context arrives.
  // The explorer has no context slot, so the gate is station-side: the
  // group is in the scene only while the camera is at street height and the scene is fogged (see context.ts),
  // which keeps underground draws exactly as before and keeps it out of the overview's framing box. It loads in the
  // background (it is only ever seen at street level, so the station is walkable before it arrives) and fails soft:
  // no file, no layer.
  const streetY = streetRenderY(ctx.bundle.floors);
  const sunshineStreet = ctx.bundle.nodes.find(n => n.id === "sunshine-green-street-turn")?.position;
  const sunshineWestPlaza = ctx.bundle.nodes.find(n => n.id === "sunshine-city-west-plaza")?.position;
  const streetFloors = new Set(ctx.bundle.floors.filter((f) => f.ordinal === 0 && !f.intermediate).map((f) => f.id));
  const streetNodes = ctx.bundle.nodes.filter(n => streetFloors.has(n.floorId));
  const streetPoints = streetNodes.map(n => toRenderer(n.position.x, n.position.y, n.position.z ?? 0));
  // Shops also have ordinal-zero floors. Only a street exit tread resolves
  // the overlap with the JR platforms, never a nearby shop entrance.
  const streetExitTops = streetPoints.filter((_, i) => streetNodes[i]!.kind === "exit" && streetNodes[i]!.floorId === "street");
  const contextBlockers = createContextBlockers(THREE, streetPoints);
  let context: THREE_NS.Object3D | null = null;
  let contextMaterial: THREE_NS.Material | null = null;
  let contextRoadMaterial: THREE_NS.Material | null = null;
  let disposeStreetDressing: (() => void) | null = null;
  let disposed = false;
  // The flat railway ribbons cut blue bands across the preview's continuous ground.
  const n02Overlay = ctx.previewNext ? null : loadN02Overlay(THREE, ctx, root);
  let contextPending: Promise<void> | null = null;
  const ensureContext = (): Promise<void> => {
    if (contextPending) return contextPending;
    contextPending = (streetAsset ?? ctx.loadGlb(CONTEXT_GLB[ctx.quality])).then(
      async (loaded) => {
        if (!loaded) return;
        const material = createContextMaterial(THREE, { streetY, facade: true });
        const roadMaterial = createContextMaterial(THREE, { color: CONTEXT_ROAD_COLOR });
        if (ctx.previewNext) roadMaterial.fog = false;
        dressContext(loaded.scene, material, roadMaterial);
        const releaseDressing = ctx.previewNext ? await addLandmarks(ctx, loaded.scene, roadMaterial)
          : addStreetMatte(THREE, loaded.scene, streetPoints.filter((_, i) => streetNodes[i]!.kind === "exit"));
        await cutContextStairOpenings(THREE, loaded.scene, ctx.bundle);
        if (disposed) {
          releaseDressing?.();
          loaded.scene.traverse((o) => (o as THREE_NS.Mesh).geometry?.dispose());
          material.dispose();
          roadMaterial.dispose();
          return;
        }
        disposeStreetDressing = releaseDressing;
        loaded.scene.name = "street-context";
        // This subtree draws Ikebukuro's own (PLATEAU) road surface, so the explorer's pavement plane yields (#181).
        loaded.scene.userData.gteki_street_surface = true;
        loaded.scene.visible = false;
        contextBlockers.fill(loaded.scene);
        const contextListeners = root.userData.onContextAttach as Array<(ctxRoot: THREE_NS.Object3D) => void> | undefined;
        if (contextListeners) for (const fn of contextListeners) fn(loaded.scene);
        context = loaded.scene;
        contextMaterial = material;
        contextRoadMaterial = roadMaterial;
      },
      () => undefined,
    );
    return contextPending;
  };
  if (streetAsset) void ensureContext();
  // Camera-less hosts can still fall back to the last floor draw.
  const probe = meshesByRole.get("floor")?.[0] ?? [...meshesByRole.values()].flat()[0] ?? null;
  const cameraTrack = probe ? trackCamera(probe) : null;
  const streetGate = createStreetContextGate(root, streetPoints.filter((_, i) => streetNodes[i]!.kind === "exit"), cameraTrack);
  let jrContextCut = false;
  const setContext = (show: boolean) => {
    n02Overlay?.setVisible(show && context !== null);
    if (!context) return;
    // Keep the fallback sky until the preview actually has a street to look at.
    if (ctx.previewNext) x35Daylight.visible = !show;
    if (ctx.previewNext && show && !jrContextCut) {
      const cut = root.getObjectByName("jr-platform-preview")?.userData.cutStreetContext;
      if (cut) {
        cut(context, contextBlockers.meshes);
        jrContextCut = true;
      }
    }
    if (show && context.parent !== root) root.add(context);
    else if (!show && context.parent === root) root.remove(context);
    context.visible = show;
    contextBlockers.setActive(show);
  };

  // Lightmap (baked by pipeline/blender_bake_lighting.py, TEXCOORD_1). Falls back to a hemisphere rig.
  const lightmapIntensity = (litMeta as { encoding: { scale: number } }).encoding.scale * Math.PI * LIGHTMAP_GAIN;
  let lightmap = await lightmapAsset;
  if (lightmap) {
    try {
      // WebP (from the bake PNG) stores (L / scale)^(1/2.2); sRGB decode approximates the 2.2 gamma. Cycles bakes
      // "diffuse light" (outgoing = albedo * L) while three computes irradiance * albedo / PI.
      if (low) {
        const source = lightmap.image as HTMLImageElement;
        const canvas = document.createElement("canvas");
        canvas.width = source.width / 2;
        canvas.height = source.height / 2;
        canvas.getContext("2d", { willReadFrequently: true })!.drawImage(source, 0, 0, canvas.width, canvas.height);
        lightmap.image = canvas;
        lightmap.needsUpdate = true;
      }
      lightmap.channel = 1;
      mats.setLightmap(lightmap, lightmapIntensity);
    } catch {
      lightmap = null;
    }
  }
  let hiResLightmapPending: Promise<void> | null = null;
  const ensureHiResLightmap = (): Promise<void> => {
    if (low || !baked || !lightmap) return Promise.resolve();
    if (hiResLightmapPending) return hiResLightmapPending;
    hiResLightmapPending = ctx.loadTexture(LIGHTMAP.high, { colorSpace: "srgb", flipY: false }).then(
      (hiRes) => {
        if (disposed) { hiRes.dispose(); return; }
        hiRes.channel = 1;
        const prev = lightmap;
        lightmap = hiRes;
        mats.setLightmap(hiRes, lightmapIntensity);
        prev?.dispose();
      },
      () => undefined,
    );
    return hiResLightmapPending;
  };
  root.add(new THREE.HemisphereLight(0xfff4e6, 0x5a544b, lightmap ? 0.06 : 1.35));
  measure("lightmapAndShell");

  // Reflections for the glossy floor and stainless details.
  const envTarget = makeEnvironment(THREE, ctx.renderer);
  measure("environment");
  const env = envTarget.texture;
  // Every baked material gets its own envMap so an explorer-level scene.environment never double-lights it.
  for (const role of ["floor", "barriers", "transport", "wall", "stairs_ramps", "ceiling", "floor_elements"]) {
    const m = mats.byRole[role] as THREE_NS.MeshStandardMaterial;
    m.envMap = env;
    // Brushed-steel escalators need visible reflections: the baked lightmap only lights the diffuse part.
    m.envMapIntensity = ENV_INTENSITY[role] ?? 0.2;
  }
  // The open doorways' sill and lining (doorwayReveal), freed with their cut.
  if (doorways.reveal) {
    const reveal = new THREE.Mesh(doorways.reveal, doorwayRevealMaterials(THREE, env));
    doorways.materials.push(...reveal.material);
    reveal.name = "doorway_reveal";
    reveal.userData.gteki_role = "doorway_reveal";
    reveal.matrixAutoUpdate = false;
    root.add(reveal);
  }

  const runLateAttach = (group: THREE_NS.Object3D) => {
    const listeners = root.userData.onLateAttach as Array<(g: THREE_NS.Object3D) => void> | undefined;
    if (listeners) for (const fn of listeners) fn(group);
  };
  const builtKit = kit.build(THREE, env, toRenderer);
  root.add(builtKit.group);
  const otherGateAnchors = kit.gates
    .filter((g) => g.node !== "g_jr_c2")
    .map((g) => toRenderer(g.x, g.y, g.z + g.lift));
  let otherGatesPending: Promise<void> | null = kit.loadOtherGates ? null : Promise.resolve();
  const ensureOtherGates = (): Promise<void> => {
    if (otherGatesPending) return otherGatesPending;
    otherGatesPending = kit.loadOtherGates!(THREE, env, toRenderer, builtKit.group, builtKit.cameraGateAisles);
    return otherGatesPending;
  };
  root.add(columnKit.build(THREE, env, toRenderer).group);
  const squareColumnAnchors = deferredSquareColumns.map((c) => toRenderer(c.centre[0], c.centre[1], c.base_z));
  let squareColumnKit: Awaited<ReturnType<typeof loadColumnKit>> | null = null;
  let squareColumnsPending: Promise<void> | null = deferredSquareColumns.length ? null : Promise.resolve();
  const ensureSquareColumns = (): Promise<void> => {
    if (squareColumnsPending) return squareColumnsPending;
    squareColumnsPending = loadColumnKit(THREE, ctx, manifest, deferredSquareColumns, low).then(
      (loaded) => {
        if (disposed) { loaded.dispose(); return; }
        squareColumnKit = loaded;
        const group = loaded.build(THREE, env, toRenderer).group;
        root.add(group);
        runLateAttach(group);
      },
      () => undefined,
    );
    return squareColumnsPending;
  };
  const shopBays: NonNullable<StationScene["shopBays"]>[number][] = [];
  const refreshShopBays = () => {
    if (ctx.previewNext) shopBays.splice(0, shopBays.length, ...collectShopBays(root));
  };
  let shopKit = eagerShopKit;
  if (shopKit) root.add(shopKit.build(THREE, env, toRenderer).group);
  let shopKitPending: Promise<void> | null = shopKit ? Promise.resolve() : null;
  const ensureShopKit = (): Promise<void> => {
    if (shopKitPending) return shopKitPending;
    shopKitPending = loadShopKit(THREE, ctx, manifest, shopInputs.shops, shopInputs.openings, low).then(
      (built) => {
        if (disposed) { built.dispose(); return; }
        shopKit = built;
        const group = shopKit.build(THREE, env, toRenderer).group;
        root.add(group);
        runLateAttach(group);
        refreshShopBays();
      },
      () => undefined,
    );
    return shopKitPending;
  };
  const shopStrips = ctx.previewNext ? previewShopStrips.map(strip => buildShopStrip(THREE, strip, toRenderer, low)) : [];
  for (const strip of shopStrips) root.add(strip.mesh);
  const passageDressing = ctx.previewNext ? buildPassageDressing(THREE, toRenderer) : null;
  if (passageDressing) root.add(passageDressing.exit35);
  const eastConcourse = ctx.previewNext ? buildEastConcourse(THREE, toRenderer) : null;
  if (eastConcourse) root.add(eastConcourse.group);
  const shopkeepers = ctx.previewNext ? buildShopkeepers(THREE, shopStrips.map(strip => strip.keepers)) : null;
  for (const mesh of shopkeepers?.meshes ?? []) root.add(mesh);
  const westStrips = ctx.previewNext ? westShopStrips.map(strip => buildShopStrip(THREE, strip, toRenderer, low)) : [];
  // The station-side west concourse counters (c_w → w_c → w_w): the explorer's shopfront spill dresses only these.
  for (const strip of westStrips) strip.mesh.userData.gteki_west_arcade = true;
  const westKeepers = ctx.previewNext ? buildShopkeepers(THREE, westStrips.map(strip => strip.keepers)) : null;
  const westDressing = new THREE.Group();
  // The opening camera's frustum reaches past the Central walls. Submit the west frontage only on approach.
  const westApproachX = toRenderer(-48, 0, 0).x;
  westDressing.visible = false;
  if (passageDressing && westKeepers) {
    westDressing.add(passageDressing.westHall, ...westStrips.map(strip => strip.mesh), ...westKeepers.meshes);
    root.add(westDressing);
  }
  const southStrips = ctx.previewNext ? southShopStrips.map(strip => buildShopStrip(THREE, strip, toRenderer, low)) : [];
  const southKeepers = ctx.previewNext ? buildShopkeepers(THREE, southStrips.map(strip => strip.keepers)) : null;
  const southDressing = new THREE.Group();
  const southApproach = toRenderer(-107, -22, 0);
  southDressing.visible = false;
  if (passageDressing && southKeepers) {
    southDressing.add(passageDressing.southPassage, ...southStrips.map(strip => strip.mesh), ...southKeepers.meshes);
    root.add(southDressing);
  }
  // Surveyed stair/escalator dressing is visual only. Stream once the walker nears any placement (CULL_M = 50 m).
  const catalogList = (kitPlacements as unknown as { placements: CatalogPlacement[] }).placements;
  const catalogAnchors = catalogList.map((p) => toRenderer(p.origin[0], p.origin[1], p.origin[2]));
  const shopAnchors = shopInputs.openings.map((o) => toRenderer(o.centre[0], o.centre[1], o.centre[2]));
  const catalogKit = lazyKitCatalog(THREE, ctx, catalogList, low, root, env, toRenderer, runLateAttach);

  // Low quality paints signs at LOW_TEXEL_SCALE (~168 px/m) instead of 300: under a third of the texture memory, still legible at phone size.
  const signSpecs = [...(signage as { signs: SignSpec[] }).signs];
  if (ctx.previewNext) {
    // From the ISP stalls, turn right onto the public passage towards Central 2.
    const junction = signSpecs.find(sign => sign.id === "sign-n_c-n_c__n_e")!;
    const gate = junction.back![0]!.gates.find(entry => entry.id === "jr-central-gate-2")!;
    signSpecs.push({
      id: "isp-central-2-repeater", kind: "repeat",
      position: { x: 80.9, y: 107.3, z: 30.96 },
      facing: { x: 0.923, y: 0.385 }, scale: 0.8, maxWidthM: 1.65,
      exits: [], gates: [gate], arrow: "right",
    });
  }
  const signs = buildSigns(THREE, centralKit ? signSpecs.filter(s => !centralKit.signs.has(s.id)) : signSpecs, toRenderer, ctx.renderer.capabilities.getMaxAnisotropy(), low ? LOW_TEXEL_SCALE : 1, ctx.renderer.capabilities.maxTextureSize,
    signKit.facePlaneM === undefined ? undefined : { facePlaneM: signKit.facePlaneM }, (identity as { boards: IdentityBoard[] }).boards, meshesByRole.get("ceiling")!, ctx.previewNext === true);
  root.add(signs.group);
  root.add(signKit.build(THREE, env, toRenderer, signs.layouts).group);
  let centralLook: ReturnType<typeof import("./central-look.ts").buildCentralLook> | undefined;
  let centralB1: HeroZone | undefined;
  if (ctx.previewNext && baked) {
    const { applyCentralLook, buildCentralLook } = await import("./central-look.ts");
    centralLook = buildCentralLook(THREE, meshesByRole, floors, signs.layouts, (columnsFile as unknown as ColumnsFile).columns);
    mats.setCentralWallFinish();
    centralB1 = applyCentralLook(ctx, root, mats.byRole, centralLook);
  }
  // The next preview's department-store basements bring their own ceilings. The cut rebuilds ceiling and
  // light-fixture meshes without an index, so it runs after the Central look has read the shipped fixture boxes.
  const depatoCeilingCut = ctx.previewNext ? cutDepatoCeilings(THREE, gltf.scene,
    (await import("./depato/pilot.ts")).ikebukuroDepatoLayouts(), graph as Parameters<typeof cutDepatoCeilings>[3]) : null;

  // Ticket gates are the graph's `ticket_gate` nodes: commuters queue briefly at them (#627).
  const gateIds = (graph as { nodes: { id: string; kind?: string }[] }).nodes.filter((n) => n.kind === "ticket_gate").map((n) => n.id);
  const crowdBand = currentTimeBand(globalThis.location?.search, new Date());
  const crowdContact = crowdContactShadow(ctx.renderer);
  // Apple Road, B1: decorative walkers with bodies of their own (high tier preview only).
  const linkPeople = baked ? (await northCast)?.northLinkPeople(THREE, crowdBand) : null;
  const crowd = buildCrowd(THREE, (graph as { edges: Parameters<typeof buildCrowd>[1] }).edges, toRenderer, low ? 56 : 150, env, (crowdLanes as { lanes: Record<string, Lane> }).lanes, crowdBand, gateIds,
    crowdContact, linkPeople?.dressing,
    undefined, undefined, undefined, undefined, centralArrivals(globalThis.location?.search, ctx.previewNext, crowdBand, low));
  if (linkPeople) crowd.group.add(linkPeople.mesh);
  root.add(crowd.group);

  let zone: AcousticZone = "passage";
  let acoustics: ReturnType<typeof createZoneAcoustics> | null = null;
  let ambience: ReturnType<typeof createAmbience> | null = null;
  let streetAmbience: ReturnType<typeof createStreetAmbience> | null = null;
  let stationSound: ReturnType<typeof createStationSound> | null = null;
  let voice: ReturnType<typeof createVoicePlayer> | null = null;
  const startAudio: NonNullable<StationScene["startAudio"]> = (audio) => {
    if (acoustics) return;
    acoustics = createZoneAcoustics(audio.context, audio.destination);
    voice = createVoicePlayer({ context: audio.context, destination: acoustics.input, isMuted: audio.isMuted });
    ambience = createAmbience(audio.context, acoustics.input, undefined, { voice, isMuted: audio.isMuted });
    streetAmbience = createStreetAmbience(audio.context, acoustics.input);
    // Station sound (#859): gates are ticket_gate nodes; with no escalator or platform nodes here,
    // announcements also come from the stairs and the approach chime is heard from behind the gates.
    const stationNodes = (graph as { nodes: { id: string; kind?: string; position: { x: number; y: number; z: number | null }; renderZ?: number }[] }).nodes;
    const siteAt = (n: { position: { x: number; y: number; z: number | null }; renderZ?: number }) =>
      toRenderer(n.position.x, n.position.y, n.position.z ?? n.renderZ ?? 0);
    const gateSites = stationNodes.filter((n) => n.kind === "ticket_gate");
    stationSound = createStationSound({
      context: audio.context,
      destination: acoustics.input,
      isMuted: audio.isMuted,
      stationNameJa: "池袋",
      voice,
      sites: {
        gates: gateSites.map(siteAt),
        announce: stationNodes.filter((n) => n.kind === "ticket_gate" || n.kind === "stair_end").map(siteAt),
        chime: gateSites.map(siteAt),
      },
    });
  };
  if (ctx.audio) startAudio(ctx.audio);

  const nodes = new Map((graph as { nodes: { id: string; position: { x: number; y: number; z: number | null } }[] }).nodes.map((n) => [n.id, n]));
  const spawnPoints: SpawnPoint[] = [];
  for (const s of SPAWNS) {
    const p = nodes.get(s.nodeId)?.position;
    if (p && p.z !== null) spawnPoints.push({ x: p.x, y: p.y, z: p.z, headingDeg: s.headingDeg, nodeId: s.nodeId, label: s.label });
  }

  // Batch collision by role/source/side; the explorer prepares each batch's triangle BVH at load.
  const { walkable: walkTiles, colliders: colliderTiles } = tileCollision(THREE, { walkable, colliders });
  measure("dressingAndCollisionTiles");
  const disposeCentralKit = await centralKit?.install(ctx, root, meshesByRole, walkTiles, env);
  const disposeTicketHall = ticketHall ? await ticketHall.install(ctx, root, signs.layouts, env) : null;
  measure("centralKit");
  const rayTiles = [...walkTiles, ...colliderTiles];
  // The stand point is 1.6 m toward the passage. Probe the authored floor and nearby
  // collision; if necessary, slide along the window in 0.1 m increments.
  const shop = (shopPlacements as unknown as { shops: Shop[] }).shops.find((s) => s.id === interactionData.shopId)!;
  const opening = (shopOpenings as unknown as { openings: Opening[] }).openings.find((o) => o.polygon_ids.some((id) => shop.openings.includes(id)))!;
  const angle = opening.normal_deg * Math.PI / 180;
  const nx = Math.cos(angle), ny = Math.sin(angle);
  const groundRay = new THREE.Raycaster(), wallRay = new THREE.Raycaster();
  root.updateMatrixWorld(true);
  let anchor = toRenderer(opening.centre[0] + nx * 1.6, opening.centre[1] + ny * 1.6, opening.base_z);
  for (let i = 0; i <= 40; i++) {
    const offset = i === 0 ? 0 : Math.ceil(i / 2) * 0.1 * (i % 2 ? 1 : -1);
    const p = toRenderer(opening.centre[0] + nx * 1.6 - ny * offset, opening.centre[1] + ny * 1.6 + nx * offset, opening.base_z);
    groundRay.set(p.clone().add(new THREE.Vector3(0, 1, 0)), new THREE.Vector3(0, -1, 0));
    groundRay.far = 1.5;
    const floor = groundRay.intersectObjects(walkTiles, true)[0];
    const clear = [0, Math.PI / 2, Math.PI, 3 * Math.PI / 2].every((a) => {
      wallRay.set(p.clone().add(new THREE.Vector3(0, 0.8, 0)), new THREE.Vector3(Math.cos(a), 0, Math.sin(a)));
      wallRay.far = 0.3;
      return wallRay.intersectObjects(colliderTiles, true).length === 0;
    });
    if (floor && clear) { anchor = p; anchor.y = floor.point.y; break; }
  }
  const windowPos = toRenderer(...opening.centre);
  const parts: THREE_NS.BufferGeometry[] = [];
  const part = (width: number, height: number, depth: number, x: number, y: number, z: number, color: number) => {
    const geometry = new THREE.BoxGeometry(width, height, depth);
    geometry.translate(x, y, z);
    const c = new THREE.Color(color);
    const colors = new Float32Array(geometry.getAttribute("position").count * 3);
    for (let i = 0; i < colors.length; i += 3) { colors[i] = c.r; colors[i + 1] = c.g; colors[i + 2] = c.b; }
    geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    parts.push(geometry);
  };
  part(2.5, 0.05, 0.03, 0, 0.6, 0, 0xffd28a);
  part(2.5, 0.05, 0.03, 0, 1.8, 0, 0xffd28a);
  part(0.05, 1.15, 0.03, -1.225, 1.2, 0, 0xffd28a);
  part(0.05, 1.15, 0.03, 1.225, 1.2, 0, 0xffd28a);
  part(0.30, 0.38, 0.16, 0, 0.765, 0.08, 0xf4ead6);
  part(0.31, 0.08, 0.17, 0, 0.815, 0.08, 0x1f5a45);
  const geometry = mergeGeometries(parts)!;
  parts.forEach((part) => part.dispose());
  const material = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const reaction = new THREE.Mesh(geometry, material);
  reaction.position.copy(windowPos).add(new THREE.Vector3(nx * 0.16, 0, -ny * 0.16));
  reaction.rotation.y = Math.atan2(nx, -ny);
  reaction.visible = false;
  reaction.userData.gtekiInteractionId = shop.id;
  root.add(reaction);
  // The interactive wall prop (#858 item 12): decorative, never a POI. Its reaction is part of the same mesh's
  // index, so the station extends the draw range while the explorer shows the marker.
  const vending = wallPropPlacements.find((p) => p.interaction)!;
  const [vx, vy, vz] = ctx.enuToRenderer({ x: vending.wall[0] + vending.n[0] * (vending.d + 0.6), y: vending.wall[1] + vending.n[1] * (vending.d + 0.6), z: vending.z });
  const propMarkers = wallProps.children.filter((o) => typeof o.userData.gtekiInteractionId === "string");
  const propDraws = wallPropDrawRanges(wallProps);
  let propFull = false;
  const interactables = [
    { id: shop.id, kind: "shop", layer: "fictional" as const, simulated: true as const,
      anchor: { x: anchor.x, y: anchor.y, z: anchor.z }, radiusM: 0.9,
      steps: interactionData.steps, reward: interactionData.reward, once: interactionData.once },
    { id: vending.interaction!, kind: "vending", layer: "fictional" as const, simulated: true as const,
      anchor: { x: vx, y: vy, z: vz }, radiusM: 0.9,
      steps: [{ id: "look", seconds: 1.2 }, { id: "sit", seconds: 1.5 }, { id: "react", seconds: 2.0 }], once: false },
  ];
  // The explorer indexes label occluders before the first station update.
  // Authored stair meshes are exempt from the host's stairwell cut.
  root.add(stairEnclosures);
  // Exit 18's street mouth: sill, coping and wall returns around the surveyed closure; visual only (exit18_mouth.ts).
  const x18Mouth = buildExit18Mouth(THREE, toRenderer);
  root.add(x18Mouth.mesh);
  const x32Finish = buildExit32Finish(THREE, toRenderer);
  root.add(x32Finish.mesh);
  // Exit 25: lining, coping and handrails inside the surveyed opening under the street kiosk; visual only (exit25_finish.ts).
  const x25Finish = buildExit25Finish(THREE, toRenderer);
  root.add(x25Finish.mesh);
  // Exit 35: the two handrails on the left wall of the lower flight; visual only (exit35-rails.ts).
  const x35Rails = buildExit35Rails(THREE, toRenderer);
  root.add(x35Rails.mesh);
  const x35Hall = ctx.previewNext ? buildExit35Hall(THREE, low, toRenderer) : null;
  if (x35Hall) root.add(x35Hall.group);
  let catalogStarted = false;
  let initialApproach: THREE_NS.Vector3 | null = null;
  refreshShopBays();
  const scene: StationScene = {
    root,
    ...(ctx.previewNext && {
      shopBays,
      labelFloorsAt: (position: THREE_NS.Vector3) => atStreetTop(position, streetExitTops) ? streetFloors : null,
    }),
    interactables,
    walkable: [...walkTiles, threshold],
    colliders: colliderTiles,
    walls: x39Walls,
    cameraBlockers: [...contextBlockers.meshes, stairEnclosureBlocker],
    cameraGateAisles: builtKit.cameraGateAisles,
    spawnPoints,
    environment: { lighting: lightmap ? "scene" : "default", background: 0x0e0d0b, fog: { color: 0x1b1915, near: 25, far: low ? 120 : 180 }, exposure: 1.0 },
    // With a lightmap the hemisphere is only 0.06 and scene.environment is null, so the explorer's generated
    // meshes take this map to pick up any light at all (#1008).
    ...(lightmap ? { generatedMeshEnvMap: env } : {}),
    startAudio,
    setAcousticZone: (next: AcousticZone) => { zone = next; acoustics?.setZone(next); streetAmbience?.setZone(next); },
    settled: async () => { await Promise.all([catalogKit.settled(), ensureContext(), ensureShopKit(), ensureHiResLightmap(), ensureOtherGates(), ensureSquareColumns()]); },
    ...(ctx.previewNext ? { surveyCity: async () => {
      const [, { surveyCity }] = await Promise.all([ensureContext(), import("./surveyCity.ts")]);
      return !disposed && context ? surveyCity(context) : null;
    } } : {}),
    daylightAt: onExit35Flight,
    approach: (position) => {
      streetGate.approach(position);
      if (!initialApproach) initialApproach = position.clone();
      else if (initialApproach.distanceToSquared(position) > 0.25) {
        if (!hiResLightmapPending) void ensureHiResLightmap();
        if (!otherGatesPending) void ensureOtherGates();
        if (!squareColumnsPending) void ensureSquareColumns();
      }
      if (!otherGatesPending && nearAnyXZ(position, otherGateAnchors, OTHER_GATE_LOAD_RADIUS_M)) void ensureOtherGates();
      if (!squareColumnsPending && nearAnyXZ(position, squareColumnAnchors, SQUARE_COLUMN_LOAD_RADIUS_M)) void ensureSquareColumns();
      if (!catalogStarted && nearAnyXZ(position, catalogAnchors, 60)) {
        catalogStarted = true;
        catalogKit.start();
      }
      if (!shopKitPending && nearAnyXZ(position, shopAnchors, 60)) void ensureShopKit();
      if (!contextPending && (onExit35Flight(position) || (streetY !== null && position.y >= streetY - 4) || nearAnyXZ(position, streetExitTops, 55))) void ensureContext();
    },
    setCameraNearFade: (startM, endM) => crowd.setCameraNearFade(startM, endM, ctx.previewNext),
    setCameraFocus: (p, sign, opening, avatar) => crowd.setCameraFocus(p?.x ?? null, p?.y, p?.z, sign, opening, avatar),
    update: (dt, elapsed, camera) => {
      if (camera) {
        catalogKit.update(camera);
        if (!otherGatesPending && nearAnyXZ(camera.position, otherGateAnchors, OTHER_GATE_LOAD_RADIUS_M)) void ensureOtherGates();
        if (!squareColumnsPending && nearAnyXZ(camera.position, squareColumnAnchors, SQUARE_COLUMN_LOAD_RADIUS_M)) void ensureSquareColumns();
        if (isOverviewCamera(root, camera, streetY)) {
          if (!hiResLightmapPending) void ensureHiResLightmap();
          if (!otherGatesPending) void ensureOtherGates();
          if (!squareColumnsPending) void ensureSquareColumns();
          if (!shopKitPending) void ensureShopKit();
          if (!catalogStarted) {
            catalogStarted = true;
            catalogKit.start();
          }
        }
        westDressing.visible = camera.position.x < westApproachX;
        // Keep the South Passage fixtures out of the opening and the West Exit (South) golden view.
        southDressing.visible = camera.position.z > southApproach.z && camera.position.x > southApproach.x;
      }
      crowd.update(dt, elapsed, ctx.previewNext ? camera?.position : undefined);
      shopkeepers?.update(dt);
      westKeepers?.update(dt);
      southKeepers?.update(dt);
      const ear = camera?.position;
      ambience?.update({ nearby: crowd.nearby(), openness: ZONE_ACOUSTICS[zone].openness, ...(ear ? { listener: { x: ear.x, y: ear.y, z: ear.z } } : {}) });
      streetAmbience?.update();
      stationSound?.update(dt, camera);
      // The local 60-dori grade is below the highest 1F in the station bundle.
      const grade = ctx.previewNext && camera && sunshineStreet && sunshineWestPlaza &&
        camera.position.x >= sunshineStreet.x && camera.position.x <= sunshineWestPlaza.x
        ? sunshineStreet.z! : streetY;
      const eye = camera?.position;
      const showStreet = streetGate.visible(camera, grade) ||
        !!(ctx.previewNext && sunshineWestPlaza && eye && passage.byFlight(eye.x, eye.y, eye.z));
      if (showStreet && !contextPending) void ensureContext();
      if (context) setContext(showStreet);
      const full = propMarkers.some((o) => o.visible);
      if (full !== propFull) {
        propFull = full;
        wallProps.geometry.setDrawRange(0, full ? propDraws.full : propDraws.idle);
      }
    },
    dispose() {
      stairEnclosures.geometry.dispose();
      stairEnclosures.material.dispose();
      x18Mouth.dispose();
      x32Finish.dispose();
      x25Finish.dispose();
      x35Rails.dispose();
      x35Hall?.dispose();
      stairEnclosureNormal.dispose();
      railGeometry.dispose();
      railMaterial.dispose();
      x35Daylight.geometry.dispose();
      x35Daylight.material.dispose();
      threshold.geometry.dispose();
      threshold.material.dispose();
      geometry.dispose();
      material.dispose();
      wallProps.geometry.dispose();
      (wallProps.material as THREE_NS.Material).dispose();
      for (const collider of propColliders) collider.geometry.dispose();
      propColliderMaterial.dispose();
      stationSound?.dispose();
      ambience?.dispose();
      streetAmbience?.dispose();
      voice?.dispose();
      voice = null;
      acoustics?.dispose();
      cameraTrack?.dispose();
      disposed = true;
      n02Overlay?.dispose();
      contextBlockers.dispose();
      disposeStreetDressing?.();
      if (context) {
        setContext(false);
        context.traverse((o) => (o as THREE_NS.Mesh).geometry?.dispose());
        contextMaterial?.dispose();
        contextRoadMaterial?.dispose();
      }
      crowd.dispose();
      linkPeople?.dispose();
      crowdContact?.geometry.dispose();
      crowdContact?.material.map?.dispose();
      crowdContact?.material.dispose();
      mats.dispose();
      centralLook?.lamps.dispose();
      centralLook?.joints.dispose();
      finishes.dispose();
      kit.dispose();
      columnKit.dispose();
      squareColumnKit?.dispose();
      shopKit?.dispose();
      for (const strip of shopStrips) strip.dispose();
      for (const strip of westStrips) strip.dispose();
      westKeepers?.dispose();
      for (const strip of southStrips) strip.dispose();
      southKeepers?.dispose();
      passageDressing?.dispose();
      eastConcourse?.dispose();
      shopkeepers?.dispose();
      catalogKit.dispose();
      signKit.dispose();
      signs.dispose();
      envTarget.dispose();
      lightmap?.dispose();
      disposeCentralKit?.();
      disposeTicketHall?.();
      disposePortalCuts(doorways);
      disposePortalCuts(x39Cut);
      if (depatoCeilingCut) disposePortalCuts(depatoCeilingCut);
      gltf.scene.traverse((o) => (o as THREE_NS.Mesh).geometry?.dispose());
      for (const e of extra) e.geometry.dispose();
      bridges?.geometry.dispose();
      fences.dispose();
      bridges?.material.dispose();
      for (const t of rayTiles) t.geometry.dispose();
      for (const m of new Set(rayTiles.map((t) => t.material))) m.dispose();
    },
  };
  return centralB1 ? streamHeroZones(ctx, scene, [centralB1]) : scene;
}
