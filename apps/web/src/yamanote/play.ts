import "./play.css";
import { canonicalizeWalk, nextRequested } from "../next.ts";
import { crossingHref } from "../ui/stationCrossing.ts";
import { rallyTrip } from "../ui/stationLinks.ts";
import stage from "./stage.html?raw";
import { CAT_MODEL_CREDIT } from "../credits.ts";
import { initialLang, strings } from "../i18n.ts";
import { createFilm, platformSun } from "./grade.ts";
import * as T from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import shinjuku from "../../../../stations/shinjuku/data/rail/jr-yamanote.json";
import ikebukuro from "../../../../stations/ikebukuro/data/rail/jr.json";
import { city } from "../../../../stations/shared/yamanote/city.ts";
import { shopName } from "./arcade.ts";
import { concourse } from "./concourse.ts";
import { arcadeCrowd } from "./crowd.ts";
import {
  passage,
  route,
  touches,
  pierRows,
  counters,
  gateAt,
  shopAt,
  shopRows,
  hallHalf,
  circuit,
  destinations,
  streets,
  wing,
  hallLength,
  courtStart,
  marketAt,
  courtPiers,
  districtAt,
} from "./passage.ts";
import { jyDirection } from "../../../../stations/shared/yamanote/service.ts";
import { buildPlatform, kitGuide, stampX, stampZ } from "../../../../stations/shared/yamanote/platform.ts";
import { cabinDepth, platformX, queueDepth, metroLines, type MetroStop } from "./service.ts";
import { destination as awayStation, stopSpec, type AwayStation } from "./destination.ts";
import {
  changes,
  codeOf,
  homeLine,
  hubs,
  junctionAt,
  junctions,
  key as nodeKey,
  lines,
  nearestHub,
  plan,
  sections,
  stopByCode,
  stopsIn,
  type Leg,
  type MetroLine,
  type Node,
} from "./network.ts";
import { frontHit } from "./pick.ts";
import {
  remoteFree,
  remoteHeight,
  remoteLevel,
  remotePlace,
  remoteRadius,
  remoteRoute,
  remoteStops,
  ticketBank,
  transferSpot,
  type Spot,
} from "./remote.ts";
import { boardingZ } from "../../../../stations/shared/yamanote/train.ts";
import { type Platform } from "../../../../stations/shared/yamanote/kit.ts";
import { loadGlbAvatar } from "../explorer/avatarGlb.ts";
import { CAT_AVATAR_GLB_URL, CAT_AVATAR_HEIGHT_M } from "../explorer/avatarSelection.ts";
import { contactShadow } from "../explorer/contactShadow.ts";
import kioskFull from "../../../../assets/library/rally/full/glb/gteki_ticket_kiosk_funnel.glb?url";
import kioskMobile from "../../../../assets/library/rally/mobile/glb/gteki_ticket_kiosk_funnel.glb?url";
import { fetchGlb } from "../explorer/fetchGlb.ts";
import { variants } from "../../../../tools/blender/character/commuter-variants.provenance.json";

const el = (id: string) => document.getElementById(id)!;
document.body.innerHTML = stage;
const params = new URLSearchParams(location.search);
const locale = (params.get("lang") ?? "ja").toLowerCase();
const language = locale.startsWith("zh") ? "zh" : initialLang();
const t = (zh: string, ja: string, en: string) => (language === "zh" ? zh : language === "ja" ? ja : en);
document.documentElement.lang = language === "zh" ? "zh-Hant" : language;
const day =
  (params.get("play") ??
    params.get("station") ??
    (location.pathname.endsWith("/play.html") ? "shinjuku" : "ikebukuro")) === "ikebukuro";
const station = day ? "ikebukuro" : "shinjuku";
const face = day ? ikebukuro.platforms.find((p) => p.number === 6)! : shinjuku.platforms[0]!;
// The Ikebukuro lane describes each half of a two-face island separately.
const spec: Platform = {
  station,
  width: face.width_m * (day ? 2 : 1),
  length: face.length_m,
  // The representative 14 deck supplies dimensions only. The playable ride
  // from Shinjuku toward Ikebukuro departs on the outer loop, track 15.
  number: day ? face.number : 15,
};
// Match the explorer's small-screen budget, including short landscape displays.
const low = matchMedia("(max-width:720px), (pointer:coarse)").matches || Math.min(screen.width, screen.height) < 700;
const h = spec.width / 2;
const levels = day ? ikebukuro.levels : shinjuku.levels;
const drop = levels.find((l) => l.id === face.level)!.z_m - levels.find((l) => l.label === "B1")!.z_m;
const layout = passage(spec, drop);
const number = day ? "13" : "17";
// The game's own Metro line from its JR hub; the line in service changes
// as the cat rides on across the network.
const line = metroLines[station];
// The rally compresses the descent into two flights. Print the operator's
// floor label (Toei E27 B7F), independently of the simulation's lower deck.
const metroFloor = day ? "B2" : "B7";
const hubCode = line.stops[0]!.code;
const stopName = (stop: MetroStop) => t(stop.zh, stop.ja, stop.en);
const lineName = (l: MetroLine) => t(l.zh, l.ja, l.en);
// The north run of the Oedo Line shares the name; say which run it is.
const runName = (l: MetroLine) =>
  l.id === "N" ? lineName(l) + t(" · 都廳前–飯田橋", " · 都庁前–飯田橋", " · Tochomae–Iidabashi") : lineName(l);
// Arriving from the other hub: start on the home Metro platform,
// optionally walking on to JR. The URL keeps only the game and language.
const entry = params.get("entry");
const entryJR = params.get("jr") === "1";
if (entry || params.has("jr") || params.getAll("next").includes("1")) {
  const clean = new URLSearchParams(params);
  clean.delete("entry");
  clean.delete("jr");
  canonicalizeWalk(clean);
  history.replaceState(history.state, "", "?" + clean + location.hash);
}
// JR East, Yamanote inner / outer stop order, checked 2026-12-19 JST.
// https://www.jreast.co.jp/equipment/equipment_1/wheelchair/pdf/yamanote.pdf
const stopsJR = [
  [13, "池袋", "Ikebukuro"], [14, "目白", "Mejiro"], [15, "高田馬場", "Takadanobaba"],
  [16, "新大久保", "Shin-Okubo"], [17, "新宿", "Shinjuku"],
] as const;
const strip = document.querySelector<HTMLOListElement>(".jy-stops")!;
strip.ariaLabel = t("山手線 · 乘車順序", "山手線・停車駅", "Yamanote stops in travel order");
for (const [id, ja, en] of day ? stopsJR : [...stopsJR].reverse()) {
  const stop = document.createElement("li"), code = document.createElement("b");
  code.textContent = "JY" + id;
  stop.append(code, language === "en" ? en : ja);
  strip.append(stop);
}
el("code").textContent = number;
el("ja").textContent = day ? "池袋" : "新宿";
el("en").textContent = day ? "Ikebukuro" : "Shinjuku";
el("track").textContent = language === "en" ? "Yamanote · Track " + spec.number : spec.number + " 番線　山手線";
const label = (id: string, text: string) => {
  el(id).setAttribute("aria-label", text);
  el(id).title = text;
};
const link = (id: string) => el(id) as HTMLAnchorElement;
// The rally only carries the Explorer walk the visitor chose; the old one is `next=0`.
const next = nextRequested(params);
const old: Record<string, string> = next ? {} : { next: "0" };
const playUrl = (key: string) => "./?" + new URLSearchParams({ play: key, lang: language, ...old });
const exploreUrl = (query: Record<string, string>) =>
  "./?" +
  new URLSearchParams({
    station,
    ...old,
    lang: language === "zh" ? "ja" : language,
    ...(language === "zh" ? { returnLang: "zh" } : {}),
    ...query,
  });
for (const key of ["shinjuku", "ikebukuro"]) link(key).href = playUrl(key);
for (const a of document.querySelectorAll<HTMLAnchorElement>(".languages a")) {
  a.href = "./?" + new URLSearchParams({ play: station, lang: a.lang.split("-")[0]!, ...old });
  if (a.lang === document.documentElement.lang) a.setAttribute("aria-current", "true");
}
label("world", t("山手線月台與地下街", "山手線ホームと地下街", "Yamanote platform and shopping arcade"));
label("camera", t("切換視角", "視点を変更", "Change view") + " · C");
label("sound", t("切換聲音", "音声切替", "Toggle sound") + " · M");
label("menu", t("車站選單", "駅メニュー", "Station menu"));
label("close", t("關閉選單", "閉じる", "Close"));
el("title").textContent = t("山手線集章之旅", "山手線スタンプの旅", "Yamanote stamp rally");
document.title = "GTEki — " + el("title").textContent;
el("disclaimer").textContent = t("遊戲場景，非實測", "ゲーム内のイメージです", "Illustrative game scene");
el("night").textContent = t("雨夜", "雨上がり", "Rainy night");
el("dusk").textContent = t("夕照", "夕暮れ", "Sunset");
el("mission-text").textContent = t(
  "找到兩站的紅色集章台，收集紀念章。",
  "両駅の赤いスタンプ台で、記念スタンプを集めよう。",
  "Collect both stamps at the red desks on the platforms.",
);
el("keys").textContent = t(
  "WASD 移動　拖曳環視　C 視角　E 互動　G 地下街",
  "WASD 移動　ドラッグで見回す　C 視点　E 操作　G 地下街",
  "WASD Move　Drag to look　C View　E Interact　G Arcade",
);
el("controls").textContent = t(
  "搖桿或 WASD 移動，拖曳環視。按 C 切換視角，E 互動，G 往返地下街，空白鍵讓貓叫。在 B1 點選攤位或按 L 繞行廣場。",
  "スティックか WASD で移動。ドラッグで見回す。C で視点変更、E で操作、G で地下街とホームを往復、スペースで鳴く。地下街では店をタップするか、L で広場を一周。",
  "Move with the stick or WASD. Drag to look. C changes view, E interacts, G guides you between the arcade and platform, and Space meows. On B1, tap a food stall or press L for the next stop.",
);
el("notes").textContent = t(
  "場景、時刻及轉場為遊戲演出。站內導覽提供日文與英文。",
  "風景、時刻、駅間の移動はゲーム内の演出です。",
  "Scenery, train times and station transitions are fictional.",
);
el("stroll").textContent = t("第一人稱漫遊　▷　20 秒", "ホームを散歩　▷　20 秒", "First-person walk　▷　20 s");
el("again").textContent = t("再玩一次集章", "スタンプを集め直す", "Restart stamp rally");
el("takeover").textContent = t(
  "輕觸畫面或按任一鍵接手",
  "タップかキー入力で自由に歩く",
  "Tap or press a key to take control",
);
el("map-name").textContent = t("探索車站", "駅構内へ", "Explore");
label("explore", t("完整站內導覽 ↗", "構内マップ ↗", "Full station map ↗"));
const platformLabel = el("track").textContent;
const arcadeLabel = t("地下街", "地下街", "Arcade");
const gateLabel = day ? t("中央1改札", "中央1改札", "Central Gate 1") : t("西改札", "西改札", "West Gate");
const backLabel = t("回月台", "ホーム", "Platform");
const stairsLabel = t("連絡樓梯", "連絡階段", "Stairs");
const passageBtn = el("passage");
const circuitBtn = el("circuit");
const connections = el("connections");
const wayfinding = el("wayfinding");
connections.querySelector("span")!.textContent = t("出口・轉乘", "出口・乗換", "Exits & lines");
const squares = [
  day ? t("貓頭鷹廣場", "ふくろう広場", "Owl Square") : t("星時計廣場", "星時計広場", "Star Clock"),
  t("手打蕎麥麵", "手打ち蕎麦", "Soba counter"),
  t("炭火烤雞串", "炭火やきとり", "Yakitori"),
  day ? t("池袋壁畫", "池袋の壁画", "Owl mural") : t("新宿壁畫", "新宿の壁画", "Skyline mural"),
  t("甘味處", "甘味処", "Sweet shop"),
  t("現炸天婦羅", "揚げたて", "Tempura"),
  day ? t("旅行書店", "旅の書店", "Travel Books") : t("夜間唱片行", "夜のレコード", "Night Records"),
  t("轉乘大廳", "乗換広場", "Transfer hall"),
  day ? t("西口廣場", "西口広場", "West Plaza") : t("西口街頭", "西口駅前", "West Exit"),
  day ? t("有樂町線", "有楽町線", "Yurakucho Line") : t("大江戶線", "大江戸線", "Oedo Line"),
  t("西口通道", "西口通路", "West Passage"),
  t("轉乘通道", "乗換通路", "Metro Passage"),
  t("燈籠橫丁", "提灯横丁", "Lantern Alley"),
  day ? t("夕映廣場", "夕映え広場", "Sunset Square") : t("星光廣場", "星降る広場", "Starlight Square"),
  t("咖啡街", "珈琲通り", "Coffee Street"),
  t("行人穿越道", "横断歩道", "Crosswalk"),
  t("剪票口大廳", "改札コンコース", "Ticket hall"),
];
// District 17, the street square above whichever away stop the cat is at.
const plazaName = (stop: MetroStop) => t(stop.zh + "站前", stop.ja + "駅前", stop.en);
// Each away square's guided loop, in the order of remoteStops, named after
// what its square builds there: the entrance plaza, the shops on the right,
// the vista and the shops on the left.
const awayNames: Partial<Record<string, readonly string[]>> = {
  Y10: [
    t("電車咖啡廣場", "トラムカフェ広場", "Tram café plaza"),
    t("麵包工房 小麥堂", "パン工房 こむぎ堂", "Komugi Bakery"),
    t("高樓遠景", "タワーの眺め", "Tower vista"),
    t("繪本之森", "絵本の森", "Picture books"),
  ],
  Y11: [
    t("山門廣場", "山門広場", "Temple gate plaza"),
    t("門前茶屋", "門前茶屋", "Teahouse"),
    t("五重塔", "五重塔", "Pagoda"),
    t("和紙店", "和紙の店", "Paper shop"),
  ],
  Y12: [
    t("賞花橋", "花見橋", "Hanami Bridge"),
    t("河畔花店", "川辺の花屋", "Riverside florist"),
    t("神田川", "神田川", "Kanda River"),
    t("西點店", "洋菓子店", "Patisserie"),
  ],
  E28: [
    t("雕塑廣場", "彫刻広場", "Sculpture plaza"),
    t("市民會館", "市民ホール", "Civic Hall"),
    t("雙子塔", "ツインタワー", "Twin towers"),
    t("夜間圖書室", "夜の図書室", "Night Library"),
  ],
  E29: [
    t("燈籠橫丁", "提灯横丁", "Lantern alley"),
    t("夜鳴蕎麥麵", "夜鳴きそば", "Late-night noodles"),
    t("光之瀑布", "光の滝", "Illuminated waterfall"),
    t("金魚店", "金魚屋", "Goldfish shop"),
  ],
  E30: [
    t("光之時鐘", "光の時計", "Luminous clock"),
    t("唱片行", "レコード店", "Record shop"),
    t("空中迴廊", "空中回廊", "Elevated skywalk"),
    t("夜景咖啡館", "夜景喫茶", "Night-view café"),
  ],
  Y13: [
    t("船著場", "船着場", "Boat landing"),
    t("運河咖啡", "運河カフェ", "Canal café"),
    t("外濠鐵橋", "外濠の鉄橋", "Moat rail bridge"),
    t("花店", "花屋", "Florist"),
  ],
  E05: [
    t("石疊小路", "石畳の小路", "Stone lane"),
    t("甘味處", "甘味処", "Sweets shop"),
    t("神社石階", "神社の石段", "Shrine steps"),
    t("和傘店", "和傘の店", "Parasol shop"),
  ],
  E04: [
    t("柳樹廣場", "柳の広場", "Willow court"),
    t("蕎麥店", "蕎麦屋", "Soba shop"),
    t("電車紀念館", "電車の記念館", "Tram museum"),
    t("陶器店", "陶器の店", "Pottery"),
  ],
  E03: [
    t("玻璃溫室", "ガラスの温室", "Glasshouse"),
    t("藥草茶屋", "薬草茶屋", "Herb tea"),
    t("玫瑰花園", "バラ園", "Rose garden"),
    t("植物書店", "植物の本屋", "Botanical books"),
  ],
  E02: [
    t("光柱廣場", "光の庭", "Light garden"),
    t("深夜食堂", "深夜食堂", "Night diner"),
    t("霓虹大道", "ネオン通り", "Neon avenue"),
    t("音樂店", "音楽の店", "Music shop"),
  ],
  E01: [
    t("大時鐘", "大時計広場", "Clock plaza"),
    t("相機店", "カメラ店", "Camera shop"),
    t("高架列車", "高架の電車", "Elevated railway"),
    t("居酒屋", "居酒屋", "Izakaya"),
  ],
};
// Iidabashi's two stations share one square.
awayNames.E06 = awayNames.Y13;
// The Iidabashi link's squares look out over a parapet at ground 3 m below
// (canal, shrine lane, tram street, viaduct, avenue, rose garden): their
// vista lookout stands nearer the parapet and the cat camera cranes up there.
const craneStops = new Set(["Y13", "E06", "E05", "E04", "E03", "E02", "E01"]);
// Height of the island landmark (centre at square z 14) seen from the
// entrance sight, so its top stays in frame: clock, pillars, glasshouse, willow, tree.
const islandTop: Partial<Record<string, number>> = { E01: 13.8, E02: 7.2, E03: 8.1, E04: 6.2, E05: 3.8 };
const awayGateLabel = t("剪票口", "改札", "Fare gates");
const exitLabel = t("出口・地面", "出口・地上", "Exit to street");
const exitBtn = document.createElement("button");
exitBtn.type = "button";
exitBtn.id = "exit";
exitBtn.hidden = true;
exitBtn.innerHTML = '<svg viewBox="0 0 24 24"><path d="M12 20V5m-6 6 6-6 6 6" /></svg><span></span>';
el("directions").append(exitBtn);
el("controls").textContent += t(
  " 1F 可穿越馬路逛街。在地下鐵月台按 E 搭一站地下鐵，或打開路線圖（R）選擇有樂町線、大江戶線上的任何一站：貓會自己搭車、在飯田橋步行轉乘、在都廳前換月台，一路帶到目的地；移動或取消即可中斷，途中停站時按 E 可下車。到站後點「出口」或按 L 走上地面逛一圈，按 G 隨時搭車返回 JR。",
  " 1F では横断歩道から商店街へ。地下鉄ホームで E を押すと地下鉄で一駅、路線図（R）なら有楽町線・大江戸線のどの駅も選べます。飯田橋の徒歩乗換や都庁前のホーム移動も含めて案内し、移動か取消で中断できます。途中駅では E で降車。到着後は「出口」か L で地上を一周、G でいつでも電車で JR に戻ります。",
  " Cross the street on 1F. On the platform, E rides the Metro one stop, and the network map (R) picks any station on the Yurakucho and Oedo lines: the cat rides, walks the Iidabashi transfer and changes platform at Tochomae all the way there; move or cancel to stop, and E gets off at a stop on the way. After arriving, tap Exit or press L to walk the streets above; G rides back to JR from anywhere.",
);
// The network map: every station on the Yurakucho line and both Oedo runs,
// each run in its colour, with the two junctions between them. It opens on
// any Metro platform and anywhere at an away stop; a station starts the trip.
const mapBtn = document.createElement("button");
mapBtn.type = "button";
mapBtn.id = "metro-map";
mapBtn.hidden = true;
mapBtn.setAttribute("popovertarget", "metro-sheet");
const mapRoundel = document.createElement("i");
mapRoundel.className = "roundel";
mapRoundel.textContent = line.letter;
const mapText = document.createElement("span");
mapText.textContent = t("路線圖", "路線図", "Line map");
mapBtn.append(mapRoundel, mapText);
el("directions").append(mapBtn);
label("metro-map", mapText.textContent + " · R");
const sheet = document.createElement("div");
sheet.id = "metro-sheet";
sheet.popover = "auto";
sheet.setAttribute("role", "dialog");
sheet.setAttribute("aria-labelledby", "metro-title");
sheet.style.setProperty("--line", line.hud);
sheet.innerHTML =
  '<header><i class="roundel"></i><div><strong id="metro-title"></strong><small></small></div>' +
  '<button type="button" class="flip"><svg viewBox="0 0 24 24"><path d="M4 8h15l-4-4M20 16H5l4 4" /></svg></button>' +
  '<button type="button" class="dismiss" popovertarget="metro-sheet" popovertargetaction="hide">×</button></header>' +
  '<p class="bound"></p>' +
  '<div class="trip" hidden><p class="trip-head"><span></span><button type="button" data-cancel></button></p><ol class="steps"></ol></div>' +
  '<div class="network"></div>';
const flipBtn = sheet.querySelector<HTMLButtonElement>(".flip")!;
const boundText = sheet.querySelector(".bound")!;
const trip = sheet.querySelector<HTMLElement>(".trip")!;
const tripSteps = trip.querySelector<HTMLOListElement>(".steps")!;
const cancelTrip = trip.querySelector<HTMLButtonElement>("[data-cancel]")!;
cancelTrip.textContent = t("取消行程", "取り消す", "Cancel trip");
flipBtn.setAttribute("aria-label", t("切換方向", "方向を変える", "Switch direction"));
flipBtn.title = flipBtn.getAttribute("aria-label")!;
sheet.querySelector(".dismiss")!.setAttribute("aria-label", t("關閉", "閉じる", "Close"));
// The whole network from this game's hub: its own line, then on across each
// junction. Every station is one [data-to] button; Tochomae, listed once,
// appears as a marker on the other run, and each junction row offers the
// connecting platform directly ([data-change]).
const stationButtons = new Map<string, HTMLButtonElement>();
const changeButtons: { button: HTMLButtonElement; at: Node[] }[] = [];
const network = sheet.querySelector(".network")!;
for (const section of sections(homeLine[station])) {
  const run = lines[section.line];
  if (section.via) {
    const via = document.createElement("div");
    via.className = "via";
    via.dataset.kind = section.via;
    const icon = document.createElement("i");
    icon.setAttribute("aria-hidden", "true");
    icon.textContent = section.via === "walk" ? "⇄" : "⇅";
    const text = document.createElement("span");
    text.textContent =
      section.via === "walk"
        ? t("飯田橋 Y13 ⇄ E06 步行轉乘", "飯田橋 Y13 ⇄ E06 徒歩乗換", "Iidabashi Y13 ⇄ E06 · walk")
        : t("都廳前 E28 同站換月台", "都庁前 E28 ホーム乗換", "Tochomae E28 · change platform");
    const change = document.createElement("button");
    change.type = "button";
    change.dataset.change = section.via;
    change.hidden = true;
    via.append(icon, text, change);
    network.append(via);
    // The two platforms of this junction.
    const junction = junctions.find((j) => j.kind === section.via)!;
    changeButtons.push({ button: change, at: [junction.a, junction.b] });
  }
  const block = document.createElement("section");
  block.className = "run";
  block.dataset.line = section.line;
  block.style.setProperty("--line", run.hud);
  const head = document.createElement("h3");
  const roundel = document.createElement("i");
  roundel.className = "roundel";
  roundel.textContent = run.letter;
  const title = document.createElement("span");
  title.textContent = runName(run);
  head.append(roundel, title);
  const list = document.createElement("ol");
  list.className = "line";
  for (const { code, index, button: own } of section.stops) {
    const stop = run.stops[index]!;
    const item = document.createElement("li");
    const dot = document.createElement("i"),
      tag = document.createElement("b"),
      name = document.createElement("span"),
      other = document.createElement("em"),
      note = document.createElement("small");
    tag.textContent = code;
    name.textContent = stopName(stop);
    other.textContent = language === "en" ? stop.ja : stop.en;
    if (own) {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.to = code;
      if (hubs[code]) button.dataset.hub = "true";
      if (junctionAt({ line: section.line, index })) button.dataset.junction = "true";
      button.append(dot, tag, name, other, note);
      item.append(button);
      stationButtons.set(code, button);
    } else {
      // The junction platform on this run, listed as a button on the other.
      item.className = "marker";
      note.textContent = t("同站換月台", "ホーム乗換", "change here");
      item.append(dot, tag, name, other, note);
    }
    list.append(item);
  }
  block.append(head, list);
  network.append(block);
}
el("world").append(sheet);
const gateName = day ? gateLabel : t("大江戶線 E27 改札", "大江戸線 E27 改札", "Oedo E27 gates");
const explore = link("explore");
explore.href = crossingHref(station, language, next);
label("explore", t("步行接續站內導覽", "駅構内へ歩く", "Walk into the station") + " · " + gateName);
link("cross").textContent = day
  ? t("新宿地下街 · 大江戶線", "新宿地下街 · 大江戸線", "Shinjuku · Oedo Line")
  : t("池袋 · 中央改札", "池袋 · 中央改札", "Ikebukuro · Central Gate");
link("cross").href = exploreUrl(
  day ? { station: "shinjuku", open: "world" } : { station: "ikebukuro", jump: "central" },
);
link("connect").textContent = t("搜尋車站、商店及出口", "駅・お店・出口を検索", "Find stations, shops and exits");
link("connect").href = exploreUrl({ open: "search" });
const shortcut = rallyTrip(station, next);
if (shortcut) {
  link("route").textContent = day
    ? t("中央 1 改札往 6 番線 ↗", "中央1改札から6番線へ ↗", "Central Gate 1 to track 6 ↗")
    : t("都營改札往大江戶線月台 ↗", "都営改札から大江戸線ホームへ ↗", "Toei gate to Oedo platform ↗");
  link("route").href = exploreUrl({ ...shortcut, open: "search" });
} else link("route").remove();

const credit = CAT_MODEL_CREDIT;
el("credits").querySelector("summary")!.textContent = t(
  "模型與動作來源",
  "モデル・モーションの出典",
  "Model and animation credits",
);
el("attribution").textContent = credit.attribution;
el("motion").textContent =
  language === "zh"
    ? "由 GTEki 貢獻者改編骨架：依新製作的銀虎斑模型重新擺放關節，貼圖、權重和動作都重新製作，沒有使用原模型的外型和貼圖。"
    : credit.modification[language]!;
for (const { label, href } of [credit.source, credit.author, credit.license]) {
  if (!href) continue;
  const anchor = document.createElement("a");
  anchor.textContent = label;
  anchor.href = href;
  anchor.target = "_blank";
  anchor.rel = "noopener noreferrer";
  el("sources").append(anchor);
}

let messageTimer = 0;
function toast(text: string) {
  el("toast").textContent = text;
  clearTimeout(messageTimer);
  messageTimer = window.setTimeout(() => (el("toast").textContent = ""), 2800);
}

function soundscape() {
  let ctx: AudioContext | undefined, rumble: GainNode, filter: BiquadFilterNode, sole: AudioBuffer;
  function toggle() {
    if (!ctx) {
      ctx = new AudioContext();
      const buf = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate),
        samples = buf.getChannelData(0);
      for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
      // One soft shoe strike. Reuse the buffer, varying pitch and direction
      // with each nearby footfall, only when the player's sound is on.
      sole = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.16), ctx.sampleRate);
      const strike = sole.getChannelData(0);
      let low = 0;
      for (let i = 0; i < strike.length; i++) {
        const t = i / ctx.sampleRate;
        low += 0.18 * (samples[i]! - low);
        strike[i] =
          (0.23 * Math.sin(720 * t) + low * 0.6) * Math.exp(-31 * t) +
          0.14 * samples[i]! * Math.exp(-200 * Math.abs(t - 0.039));
      }
      const noise = ctx.createBufferSource();
      noise.buffer = buf;
      noise.loop = true;
      filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      rumble = ctx.createGain();
      rumble.gain.value = 0.025;
      noise.connect(filter).connect(rumble).connect(ctx.destination);
      noise.start();
    } else if (ctx.state === "running") {
      void ctx.suspend();
    } else {
      void ctx.resume();
    }
    ctx.onstatechange = () => el("sound").setAttribute("aria-pressed", String(ctx?.state === "running"));
    el("sound").setAttribute("aria-pressed", String(ctx.state === "running"));
  }
  function melody(notes: number[]) {
    if (!ctx || ctx.state !== "running") return;
    const ac = ctx;
    notes.forEach((freq, i) => {
      const at = ac.currentTime + 0.134 * i,
        osc = ac.createOscillator(),
        gain = ac.createGain();
      osc.frequency.value = freq;
      osc.type = "sine";
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.045, at + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.65);
      osc.connect(gain).connect(ac.destination);
      osc.start(at);
      osc.stop(at + 0.67);
    });
  }
  return {
    toggle,
    melody,
    footstep(distance: number, pan: number, pitch: number) {
      if (ctx?.state !== "running") return;
      const source = ctx.createBufferSource();
      source.buffer = sole;
      source.playbackRate.value = pitch;
      const gain = ctx.createGain();
      gain.gain.value = 0.18 * (1 - distance / 5.5) ** 2;
      const stereo = ctx.createStereoPanner();
      stereo.pan.value = pan;
      source.connect(gain).connect(stereo).connect(ctx.destination);
      source.start();
    },
    update(speed: number) {
      if (ctx?.state === "running") {
        filter.frequency.value = 253 + speed * 860;
        rumble.gain.value = 0.035 + 0.17 * speed;
      }
    },
  };
}

// The commuter GLBs store their rigid limbs as siblings, with local origins
// at the joints. Reparent once, retaining the rest pose and shared geometry.
function commuterWalk(source: T.Group, index: number) {
  const walker = source.clone();
  walker.rotation.set(0, index % 2 ? Math.PI : 0, 0);
  walker.position.set(-h - (index % 2 ? 6.5 : 5.37), -0.014, 0);
  const part = (name: string) => walker.getObjectByName("VIS_" + name)!;
  const limbs = ["l", "r"].map((side) => {
    const thigh = part("thigh_" + side),
      calf = part("shin_" + side),
      shoe = part("foot_" + side);
    const arm = part("upper_arm_" + side),
      elbow = part("forearm_" + side);
    thigh.attach(calf);
    calf.attach(shoe);
    arm.attach(elbow);
    elbow.rotation.x = 0.23;
    return { thigh, calf, shoe, arm };
  });
  const speed = 1.16 + (index % 2) * 0.14;
  const direction = index % 2 ? 1 : -1;
  let distance = [50, 39, 15, 79][index]!;
  return {
    walker,
    step(dt: number) {
      distance = (distance + dt * speed) % 100;
      const phase = (distance * Math.PI) / 0.64;
      walker.position.z = direction * (distance - 50);
      walker.position.y = -0.014 - 0.04 * Math.cos(phase) ** 2;
      for (const [i, { thigh, calf, shoe, arm }] of limbs.entries()) {
        const angle = phase + i * Math.PI;
        const stride = Math.cos(angle),
          lift = Math.max(0, -Math.sin(angle));
        thigh.rotation.x = 0.36 * stride + 0.23 * lift;
        calf.rotation.x = -0.58 * lift - 0.04;
        shoe.rotation.x = -thigh.rotation.x - calf.rotation.x - 0.24 * lift;
        arm.rotation.x = -0.25 * stride;
      }
    },
  };
}

async function play() {
  const renderer = new T.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(devicePixelRatio, low ? 1.35 : 1.6));
  el("world").prepend(renderer.domElement);
  const camera = new T.PerspectiveCamera(61, 1, 0.037, 245);
  const scene = new T.Scene();
  scene.background = new T.Color(day ? 0xffce95 : 0x192947);
  scene.fog = new T.FogExp2(day ? 0xffddb0 : 0x30455f, 0.014);
  let redraw = true;
  const resize = () => {
    redraw = true;
    camera.aspect = innerWidth / innerHeight;
    camera.fov = camera.aspect < 1 ? 74 : 61;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight, false);
  };
  resize();
  window.addEventListener("resize", resize);
  const ambient = new T.HemisphereLight(day ? 0xfff4de : 0xe6f2ff, day ? 0xffc8a0 : 0xa6a1c5, day ? 1.63 : 1.37);
  const sun = new T.DirectionalLight(day ? 0xffcf95 : 0xffebcd, day ? 2.03 : 1.69);
  sun.position.set(day ? 10 : -8, day ? 3.6 : 8, day ? -14.2 : -6);
  const rim = new T.DirectionalLight(0x83d5ff, 0.78);
  rim.position.set(4, 3, 5);
  scene.add(ambient, sun, rim);
  const hdr = !low && renderer.extensions.has("EXT_color_buffer_float");
  const film = hdr ? createFilm(renderer, camera, day) : null;
  const timetable = kitGuide(spec);
  const bound = jyDirection(spec);
  timetable.rows[0]!.direction = { ja: bound.loop + "・" + bound.ja + "方面", en: "for " + bound.en };
  const platform = buildPlatform(spec, false, hdr, undefined, timetable);
  const outside = new T.Group();
  outside.add(city(spec), platform.root);
  const inside = concourse(spec, layout, hdr, camera);
  scene.add(outside, inside.root);
  for (const row of pierRows)
    for (const side of [-1, 1]) {
      const contact = contactShadow(1.03, 0.75);
      contact.position.set(side * 3.7, 0.013, -row);
      inside.hall.add(contact);
    }
  for (const row of courtPiers) {
    for (const side of [-1, 1]) {
      const foot = contactShadow(1.23, 0.9);
      foot.position.set(side * 8.64, 0.014, -row);
      inside.court.add(foot);
    }
  }
  for (const x of counters) {
    const contact = contactShadow(1, 0.86);
    contact.scale.set(0.67, 1, 1.67);
    contact.position.set(x, 0.016, -gateAt);
    inside.hall.add(contact);
  }
  const quality = low ? "low" : "high";
  const cat = await loadGlbAvatar(CAT_AVATAR_GLB_URL, {
    quality,
    cat: true,
    previewNext: true,
    heightM: CAT_AVATAR_HEIGHT_M,
  });
  const body = cat.root,
    shadow = contactShadow(0.39, 0.73);
  body.add(shadow);
  shadow.scale.set(0.8, 1, 1.18);
  body.position.set(h - 2.18, 0, 13.22);
  scene.add(body);
  for (const b of platform.blocks) {
    const foot = contactShadow(1, 0.84);
    foot.position.set(b.x, 0.004, b.z);
    foot.scale.set(b.w * 0.82 + 0.27, 1, b.d * 0.82 + 0.29);
    outside.add(foot);
  }
  const loader = new GLTFLoader();
  const commuters = await Promise.all(
    variants.map(async ({ id, palette }, i) => {
      const glb = await fetchGlb(
        loader,
        `./commuter-variants/${quality}/${id}.glb${import.meta.env.PROD ? ".gz" : ""}`,
      );
      const model = glb.scene;
      model.traverse((o) => {
        if (!(o instanceof T.Mesh)) return;
        const mat = o.material as T.MeshStandardMaterial;
        const key = mat.name.slice("gteki_commuter_".length) as keyof typeof palette;
        mat.color.set(palette[key]);
      });
      const positions = [
        [h - 1.26, -1.15],
        [h - 1.32, -7.65],
        [h - 1.43, -10.76],
        [-h + 1.32, -2.4],
        [-h + 1.32, 4.9],
        [h - 1.16, 6.74],
      ];
      const [x, z] = positions[i]!;
      model.position.set(x!, 0, z!);
      platform.blocks.push({ x: x!, z: z!, w: 0.37, d: 0.32 });
      model.rotation.y = i === 3 || i === 4 ? 1.15 : -1.29 + i * 0.035;
      model.add(contactShadow(0.52, 0.67));
      outside.add(model);
      return model;
    }),
  );
  const heads = commuters.map((model) => model.getObjectByName("VIS_head")!);
  const walkers = commuters.slice(0, low ? 2 : 4).map((m, i) => commuterWalk(m, i));
  const audio = soundscape();
  const crowd = arcadeCrowd(commuters, inside.hall, layout, day, low, audio.footstep);
  const cooks = [2, 3, 1, 4].map((variant, i) => {
    const s = i < 2 ? -1 : 1;
    const cook = commuters[variant]!.clone();
    cook.position.set(s * 2.028, 0, -marketAt + (i % 2 ? -2.28 : 2.28) + s * 0.41);
    cook.rotation.set(0, (-s * Math.PI) / 2, 0);
    // Reuse the commuter rig without its shoulder bag. Keep the passenger's
    // own materials intact when dressing the four stall attendants.
    const coat = new T.MeshStandardMaterial({ color: i % 2 ? 0x2a3849 : 0xfff2da, roughness: 0.85 });
    cook.traverse((node) => {
      if (!(node instanceof T.Mesh)) return;
      if (node.material.name === "gteki_commuter_carry") node.visible = false;
      if (node.material.name === "gteki_commuter_outer") node.material = coat;
    });
    const head = cook.getObjectByName("VIS_head")!;
    const hat = new T.Mesh(
      new T.CylinderGeometry(0.148, 0.139, 0.102, 16),
      new T.MeshStandardMaterial({ color: i % 2 ? 0x252428 : 0xfff6db }),
    );
    const top = new T.Box3().setFromObject(head).max.y - head.getWorldPosition(new T.Vector3()).y;
    hat.position.set(0, top - 0.03, 0);
    head.add(hat);
    for (const side of ["l", "r"]) {
      const arm = cook.getObjectByName("VIS_upper_arm_" + side)!;
      const forearm = cook.getObjectByName("VIS_forearm_" + side)!;
      arm.attach(forearm);
      forearm.rotation.x = 1.04;
      arm.rotation.x = 0.28;
    }
    inside.court.add(cook);
    return { head, arm: cook.getObjectByName("VIS_upper_arm_r")! };
  });
  for (const { walker } of walkers) outside.add(walker);
  const shadowPass = day ? platformSun(renderer, scene, platform.root, low) : null;
  if (day) {
    for (const subject of [body, ...commuters])
      subject.traverse((o) => {
        if (o instanceof T.Mesh && !o.material.transparent) o.layers.enable(2);
      });
  }
  const keys = new Set<string>();
  const stick = new T.Vector2(),
    joy = el("joy"),
    map = el("map") as HTMLDialogElement;
  const held = { x: 0, y: 0, id: -1, drag: 0 };
  let yaw = 0,
    pitch = 0.036,
    first = false,
    auto = false,
    transfer = false;
  let seconds = 2.35,
    previous = performance.now(),
    near = false,
    opened = false;
  // Carry a small, validated fragment between stations when storage is blocked.
  // Session links never write over a visitor's permanent stamp book.
  const carried = new URLSearchParams(location.hash.slice(1)).get("stamps");
  let temporary = carried !== null;
  let saved = carried ?? "";
  if (!temporary) {
    try {
      saved = localStorage.getItem("gteki.jy.stamps") ?? "";
    } catch {
      temporary = true;
    }
  }
  const stamps = new Set(saved.split(",").filter((n) => n === "13" || n === "17"));
  function saveStamps() {
    if (temporary) return;
    try {
      localStorage.setItem("gteki.jy.stamps", [...stamps].join(","));
    } catch {
      temporary = true;
    }
  }
  const goal = new T.Vector3();
  const updateStamps = () => {
    if (temporary) {
      el("temporary").hidden = false;
      el("temporary").textContent = t("進度僅保留在此連結", "進行状況はこのリンクのみ", "Progress in this link only");
      const hash = "#stamps=" + [...stamps].join(",");
      history.replaceState(history.state, "", hash);
      for (const a of document.querySelectorAll<HTMLAnchorElement>("#world a[href]")) {
        if (a.origin === location.origin) a.hash = hash;
      }
    }
    for (const n of stamps) el("s" + n).classList.add("collected");
    el("count").textContent = stamps.size + " / 2";
    el("again").hidden = stamps.size !== 2;
    const ride = stamps.has(number);
    goal.set(ride ? h - 1.07 : stampX(spec.width) + 0.48, 0, ride ? boardingZ : stampZ + 0.82);
  };
  updateStamps();
  el("again").onclick = () => {
    stamps.clear();
    saveStamps();
    for (const badge of document.querySelectorAll(".collected")) badge.classList.remove("collected");
    updateStamps();
    map.close();
    toast(t("新的集章之旅開始了", "スタンプの旅をもう一度", "New stamp rally started"));
  };
  function changeView() {
    first = !first;
    body.visible = !first;
    pitch = first ? -0.05 : 0.036;
    // On the Iidabashi link a person steps up to the parapet; the cat's
    // lookout stays 1.3 m back under the crane camera.
    if (service.away && !service.riding && craneStops.has(stopsNow()[service.at]!.code)) {
      awayStops[2]!.z += first ? -1.3 : 1.3;
      if (auto && destination === awayStops[2]) visitAway(2);
    }
    toast(first ? t("第一人稱", "一人称", "First person") : t("貓咪視角", "猫の視点", "Cat view"));
  }
  const blocks = [...platform.blocks, ...layout.blocks];
  // Both meeting points are outside the readers. The JR West Gate does
  // not have a verified station anchor. Use the Toei gate in Shinjuku.
  const { meeting } = layout;
  const arcadeGoal = new T.Vector3(0, -drop, layout.bottom - 24.7);
  const upstairs = new T.Vector3(0.5, 0, layout.lip + 5.35);
  const signal = inside.signal;
  const queue = new T.Vector3(platformX, -drop - 2 * wing.rise, layout.bottom - queueDepth);
  const sights = [
    ...circuit,
    ...destinations,
    ...[-wing.lane, wing.lane].map((x) => ({ x, z: -89, lookX: x, lookZ: -93 })),
    ...streets,
  ];
  const stops = sights.map(({ x, z }) => new T.Vector3(x, layout.height(layout.bottom + z, x), layout.bottom + z));
  const choices = [8, 9, 7, 6, 3, 12, 13, 14].map((index) => {
    const button = document.createElement("button");
    const badge = document.createElement("b");
    badge.textContent = index === 8 || index >= 12 ? "1F" : index === 9 ? metroFloor : "B1";
    if (index === 8 || index >= 12) badge.style.background = "#ffce44";
    if (index === 9) badge.style.background = day ? "#e4c285" : "#ff9fbf";
    button.append(badge, squares[index]!);
    button.onclick = () => {
      wayfinding.hidePopover();
      if (!auto && !transfer) visitStop(index);
    };
    wayfinding.append(button);
    return { index, button };
  });
  let nextStop = 0;
  let path: T.Vector3[] = [];
  let destination = goal;
  // The stop picked while the cat walks to the boarding point, or -1.
  let pending = -1;
  // A guided trip across the network: rides, a walk at Iidabashi and a change
  // of platform at Tochomae, run one leg at a time. `jr` continues to the JR
  // platform at the hub it ends at.
  let journey: { to: string; legs: Leg[]; step: number; jr: boolean } | null = null;
  // The change on foot in progress; `swapped` once the cat has turned in the
  // B1 hall and the station became the connecting one.
  let changing: Extract<Leg, { kind: "walk" | "platform" }> | null = null;
  let swapped = false;
  const legNow = () => (journey ? journey.legs[journey.step] : undefined);
  // At the away station the square overlaps the platform in plan; compare levels too.
  const atMetro = () =>
    body.position.x > 0 &&
    layout.bottom - body.position.z >= wing.end &&
    (!service.away || body.position.y < -drop - wing.rise);
  const subway = inside.subway;
  // Away stops built so far. The ride warms up the stops it passes, one build
  // per frame; when it ends, every stop but the current one is released.
  // Builds are per platform (line and index): at a junction the two builds
  // share a hall, and a change swaps one for the other in that hall. The JR
  // hubs have no away build; their platform is the hub's own.
  const remotes = new Map<string, AwayStation>();
  const warm: { node: Node; square: boolean }[] = [];
  const service = subway.service;
  const stopsNow = () => service.line.stops;
  const builds = (n: Node) => !hubs[codeOf(n)];
  // One bank rides with the platform, outside the per-stop release() tree.
  // Start loading on the first away build, while the train is still in transit.
  let kiosks: T.Group | undefined;
  function mountKiosks() {
    const bank = new T.Group();
    bank.position.y = 2 * wing.rise;
    subway.platform.add(bank);
    const url = low ? kioskMobile : kioskFull;
    void fetchGlb(loader, import.meta.env.PROD ? url + ".gz" : url).then(({ scene }) => {
      scene.updateMatrixWorld(true);
      scene.traverse((part) => {
        if (!(part instanceof T.Mesh) || part.name.endsWith("-colonly")) return;
        const row = new T.InstancedMesh(part.geometry, part.material, ticketBank.centres.length);
        row.name = "kiosk · " + part.name;
        ticketBank.centres.forEach((x, i) => {
          const placement = new T.Matrix4().makeRotationY(Math.PI).setPosition(x, 0, -ticketBank.back);
          row.setMatrixAt(i, placement.multiply(part.matrixWorld));
        });
        bank.add(row);
      });
    }).catch((err) => console.error("Rally ticket machines", err));
    return bank;
  }
  function remoteAt(n: Node) {
    if (!builds(n)) return undefined;
    const k = nodeKey(n);
    let remote = remotes.get(k);
    if (!remote) {
      kiosks ??= mountKiosks();
      remote = awayStation(spec, low, n.line, n.index);
      subway.platform.add(remote.root);
      remotes.set(k, remote);
    }
    return remote;
  }
  function prune() {
    warm.length = 0;
    const keep = nodeKey(service.node);
    for (const [k, remote] of remotes)
      if (k !== keep) {
        remote.dispose();
        remotes.delete(k);
      }
  }
  function prepare(to: number) {
    const line = service.line.id;
    const step = Math.sign(to - service.at);
    for (let i = service.at + step; i !== to; i += step) warm.push({ node: { line, index: i }, square: false });
    warm.push({ node: { line, index: to }, square: true });
  }
  const here = (): Spot => ({
    x: body.position.x,
    depth: layout.bottom - body.position.z,
    y: body.position.y + drop,
  });
  const toWorld = (s: Spot) => new T.Vector3(s.x, s.y - drop, layout.bottom - s.depth);
  const awayStops = remoteStops.map(toWorld);
  // At E28 the two side stops look a few metres along the facade (3/4 view)
  // instead of square-on at the long civic walls. Every other square is square-on.
  const sightsFor = (along: number) =>
    remoteStops.map((s) => {
      const turn = s.lookX !== s.x ? along : 0;
      return { x: s.x, z: -s.depth, lookX: s.lookX, lookZ: -(s.lookDepth + turn), lift: s.lift };
    });
  const squareOn = sightsFor(0),
    civic = sightsFor(5.5);
  let awayNext = 0,
    awayReached = -1;
  // Set up the stop in service on arrival, by train or on foot: the loop
  // starts again and the lookouts move for that square. Y12's river lookout
  // stands 4.5 m nearer the canal railing; on the Iidabashi link the vista
  // lookout stands at square z 30 (z 31.3 in first person, at the parapet).
  function configureAway() {
    const code = stopsNow()[service.at]!.code;
    awayNext = 0;
    awayReached = -1;
    awayStops[2]!.copy(toWorld(remoteStops[2]!));
    if (code === "Y12") awayStops[2]!.z -= 4.5;
    else if (craneStops.has(code)) awayStops[2]!.z -= first ? 6.3 : 5;
    riverView = poolView = craneView = entryView = 0;
    // Force the exit label to refresh for the new stop's names.
    delete exitBtn.dataset.stop;
  }
  // Floor under a point, on the cat's own level at the away station.
  const floorAt = (z: number, x: number) =>
    service.away ? remoteHeight(x, layout.bottom - z, body.position.y + drop) - drop : layout.height(z, x);
  // Stop any guided walk, waiting train and trip. Movement, Stop, Cancel trip,
  // the menu and any other walk all come through here.
  function cancelWalk() {
    auto = false;
    service.cancel();
    pending = -1;
    journey = null;
    changing = null;
    swapped = false;
    // A cancelled trip no longer needs the stops it warmed up.
    if (!service.riding) prune();
  }
  // `keep` continues the current trip: the walk is one of its legs.
  function guide(to = goal, keep = false) {
    if (service.riding) return;
    const kept = { journey, changing, swapped };
    cancelWalk();
    if (keep) ({ journey, changing, swapped } = kept);
    path = service.away
      ? remoteRoute(here(), { x: to.x, depth: layout.bottom - to.z, y: to.y + drop })
          .map(toWorld)
          .reverse()
      : route(body.position, to, layout, blocks);
    auto = path.length !== 0;
    destination = to;
    if (!auto) toast(t("請移動到通道後再試", "通路に移動してください", "Move onto the path and try again"));
  }
  // Walk to the boarding point, then ride the line in service to stop `to`.
  // At the away station the walk starts from anywhere. Trips call this for
  // each ride; it never ends the trip it belongs to.
  function board(to: number) {
    if (transfer || service.riding || !(atMetro() || service.away) || to === service.at || !stopsNow()[to]) return false;
    wayfinding.hidePopover?.();
    if (body.position.distanceTo(queue) > 0.21) {
      guide(queue, true);
      if (!auto) return false;
      pending = to;
    } else if (!service.request(to)) return false;
    prepare(to);
    return true;
  }
  // Plan and start a trip to a station code, or to one exact platform (the
  // connecting one at a junction). Picking the trip under way again changes
  // nothing; picking another replaces it.
  function startTrip(to: string | Node, jr = false) {
    if (transfer || service.riding) return;
    const legs = plan(service.node, to);
    if (!legs?.length) return;
    const code = typeof to === "string" ? to : codeOf(to);
    if (journey && journey.to === code && journey.jr === jr && JSON.stringify(journey.legs.at(-1)) === JSON.stringify(legs.at(-1)))
      return;
    cancelWalk();
    journey = { to: code, legs, step: 0, jr };
    runLeg();
  }
  // E, the action button, the platform sign or edge: one stop on.
  const hop = () => startTrip({ line: service.line.id, index: service.onward });
  // G from anywhere away: back by train to the nearest JR hub.
  function toJR() {
    const best = nearestHub(service.node);
    if (best) startTrip(best.code, true);
  }
  const transferPoint = toWorld(transferSpot);
  function runLeg() {
    const leg = legNow();
    if (!journey || !leg) return finishTrip();
    if (leg.kind === "ride") {
      if (!board(leg.to)) journey = null;
      return;
    }
    // On foot: up to the B1 hall, turn at the transfer roundel, and back
    // down to the connecting platform, which is built meanwhile.
    changing = leg;
    swapped = false;
    guide(transferPoint, true);
    if (!auto) {
      journey = changing = null;
      return;
    }
    warm.push({ node: leg.to, square: true });
    toast(changeText(leg));
  }
  // At the roundel: the connecting station takes over, then walk down.
  function swapPlatform() {
    const leg = changing!;
    remoteAt(leg.to)?.open();
    if (!service.switchTo(leg.to.line, leg.to.index)) return cancelWalk();
    swapped = true;
    // Arriving on foot sets up the new stop's lookouts and loop like a ride.
    configureAway();
    shownIdentity = shownSheet = "";
    guide(queue, true);
    if (!auto) cancelWalk();
  }
  // The change ends at the boarding point of the connecting platform.
  function changed() {
    changing = null;
    swapped = false;
    if (!journey) return;
    journey.step++;
    runLeg();
  }
  // A ride ended at the stop it was bound for: continue, or finish.
  function rideEnded() {
    const leg = legNow();
    if (!journey || leg?.kind !== "ride" || leg.line !== service.line.id || leg.to !== service.at) {
      journey = null;
      return finishTrip(false);
    }
    journey.step++;
    runLeg();
  }
  function finishTrip(jr = journey?.jr ?? false) {
    journey = null;
    changing = null;
    const hub = hubs[codeOf(service.node)];
    if (hub && hub !== station) return leaveFor(hub, jr);
    if (jr && !service.away) guide(upstairs);
  }
  // The legacy b2 entry names the game deck, independent of the operator floor label.
  function leaveFor(place: string, jr: boolean) {
    if (transfer) return;
    transfer = true;
    cancelWalk();
    sheet.hidePopover?.();
    audio.melody([880, 659, 784]);
    const hub = stopByCode(place === "ikebukuro" ? "Y09" : "E27");
    el("curtain").querySelector("div")!.textContent = hub.ja;
    el("curtain").querySelector("span")!.textContent = t("地下鐵月台", "地下鉄ホーム", "Metro platform") + (place === "ikebukuro" ? " B2" : " B7");
    el("curtain").classList.remove("ready");
    el("world").inert = true;
    const query = new URLSearchParams({ play: place, lang: language, entry: "b2", ...(jr ? { jr: "1" } : {}), ...old });
    const hash = temporary ? "#stamps=" + [...stamps].join(",") : "";
    window.setTimeout(() => location.assign("./?" + query + hash), 1000);
  }
  const lineOf = (n: Node) => lines[n.line];
  const directionNames = (n: Node) => {
    const l = lineOf(n).stops;
    return [...(n.index > 0 ? [l[0]!] : []), ...(n.index < l.length - 1 ? [l.at(-1)!] : [])];
  };
  function changeText(leg: Extract<Leg, { kind: "walk" | "platform" }>) {
    const to = lineOf(leg.to),
      there = to.stops[leg.to.index]!;
    if (leg.kind === "walk")
      return t(
        "步行轉乘 → " + to.zh + " " + there.code + " " + there.zh,
        "徒歩で乗換 → " + to.ja + " " + there.code + " " + there.ja,
        "Walk to the " + to.en + " · " + there.code + " " + there.en,
      );
    const ends = directionNames(leg.to);
    return t(
      "同站換月台 → " + to.zh + "（往" + ends.map((s) => s.zh).join("・") + "）",
      "ホームを移動 → " + to.ja + "（" + ends.map((s) => s.ja).join("・") + " 方面）",
      "Change platform → " + to.en + " for " + ends.map((s) => s.en).join(" / "),
    );
  }
  function legText(leg: Leg) {
    if (leg.kind !== "ride") return changeText(leg);
    const l = lines[leg.line],
      a = l.stops[leg.from]!,
      b = l.stops[leg.to]!,
      n = Math.abs(leg.to - leg.from);
    return t(
      l.zh + "  " + a.code + " → " + b.code + " " + b.zh + " · " + n + " 站",
      l.ja + "  " + a.code + " → " + b.code + " " + b.ja + " · " + n + " 駅",
      l.en + "  " + a.code + " → " + b.code + " " + b.en + " · " + (n === 1 ? "1 stop" : n + " stops"),
    );
  }
  const tripNote = (legs: Leg[]) => {
    const n = stopsIn(legs),
      c = changes(legs);
    const stops = n ? t(n + " 站", n + " 駅", n === 1 ? "1 stop" : n + " stops") : "";
    const walks = c ? t(c + " 次轉乘", "乗換 " + c + " 回", c === 1 ? "1 change" : c + " changes") : "";
    return [stops, walks].filter(Boolean).join(" · ");
  };
  // Leave the train at the stop it stands at, on the way to somewhere else.
  // The "get off here" toast is only true while the doors stand open.
  let alightHint = "";
  function clearAlightHint() {
    if (alightHint && el("toast").textContent === alightHint) {
      clearTimeout(messageTimer);
      el("toast").textContent = "";
    }
    alightHint = "";
  }
  function alightHere() {
    if (!service.alight()) return;
    clearAlightHint();
    // Getting off on the way ends the trip here.
    journey = null;
    remoteAt({ line: service.line.id, index: service.target })?.open();
    audio.melody([880, 659, 784]);
  }
  const openMap = () => {
    if (!mapBtn.hidden && !sheet.matches(":popover-open")) sheet.showPopover();
  };
  for (const [code, button] of stationButtons)
    button.onclick = () => {
      sheet.hidePopover();
      startTrip(code);
    };
  for (const { button, at } of changeButtons)
    button.onclick = () => {
      sheet.hidePopover();
      const here = at.find((n) => n.line === service.line.id && n.index === service.at);
      if (here) startTrip(junctionAt(here)!.to);
    };
  cancelTrip.onclick = () => {
    sheet.hidePopover();
    // Too late once the doors take the rider; a stale click keeps the trip.
    if (!service.riding) cancelWalk();
  };
  flipBtn.onclick = () => {
    if (service.turnAround()) renderSheet();
  };
  // The network list: where the cat is, each station's stops and changes
  // from here, and the trip under way with its steps.
  function renderSheet() {
    const node = service.node,
      bound = service.bound,
      active = service.line;
    const hereCode = codeOf(node);
    const stops = active.stops;
    const end = stops[bound > 0 ? stops.length - 1 : 0]!;
    sheet.dataset.bound = String(bound);
    sheet.dataset.line = active.id;
    sheet.style.setProperty("--line", active.hud);
    sheet.querySelector("header .roundel")!.textContent = mapRoundel.textContent = active.letter;
    sheet.querySelector("#metro-title")!.textContent = runName(active);
    sheet.querySelector("header small")!.textContent =
      stopName(stops[service.at]!) + " " + hereCode + " · " + (language === "en" ? active.ja : active.en);
    boundText.textContent = t("往" + end.zh + "方向", end.ja + " 方面", "Toward " + end.en) + "  →";
    flipBtn.disabled = service.at === 0 || service.at === stops.length - 1 || journey !== null || pending >= 0;
    flipBtn.setAttribute("aria-pressed", String(bound < 0));
    // Stations the trip passes, for the route highlight.
    const via = new Set<string>();
    for (const leg of journey?.legs ?? []) {
      if (leg.kind !== "ride") {
        via.add(codeOf(leg.from));
        via.add(codeOf(leg.to));
        continue;
      }
      const s = Math.sign(leg.to - leg.from);
      for (let i = leg.from; i !== leg.to + s; i += s) via.add(lines[leg.line].stops[i]!.code);
    }
    for (const [code, button] of stationButtons) {
      const stop = stopByCode(code);
      const current = code === hereCode;
      const legs = current ? [] : (plan(node, code) ?? []);
      button.disabled = current;
      if (current) button.setAttribute("aria-current", "location");
      else button.removeAttribute("aria-current");
      button.setAttribute("aria-pressed", String(journey?.to === code));
      button.classList.toggle("on-route", via.has(code) && !current && journey?.to !== code);
      const note = current ? t("目前位置", "現在地", "You are here") : tripNote(legs);
      button.querySelector("small")!.textContent = note;
      button.setAttribute(
        "aria-label",
        (current ? "" : hubs[code] ? t("前往 JR 轉乘站 ", "JR 乗換駅へ ", "To the JR hub ") : t("前往 ", "行き先 ", "Go to ")) +
          stopName(stop) +
          " " +
          code +
          " · " +
          note,
      );
    }
    for (const { button, at } of changeButtons) {
      const here = at.find((n) => n.line === node.line && n.index === node.index);
      button.hidden = !here || journey !== null;
      if (!here) continue;
      const to = junctionAt(here)!.to;
      const name = to.line === "N" ? runName(lines.N) : lineName(lines[to.line]);
      button.textContent = t("改去 ", "乗換 ", "Go to ") + name + " " + codeOf(to);
      button.setAttribute("aria-label", changeText({ kind: junctionAt(here)!.kind, from: here, to }));
    }
    trip.hidden = journey === null;
    if (journey) {
      const to = stopByCode(journey.to);
      trip.querySelector("span")!.textContent =
        stopName(stops[service.at]!) + " → " + to.code + "  " + stopName(to) + (journey.jr ? " · JR" : "");
      tripSteps.replaceChildren(
        ...journey.legs.map((leg, i) => {
          const item = document.createElement("li");
          const mark = document.createElement("i");
          mark.className = "roundel";
          const target = leg.kind === "ride" ? lines[leg.line] : lineOf(leg.to);
          mark.textContent = leg.kind === "ride" ? target.letter : leg.kind === "walk" ? "⇄" : "⇅";
          item.style.setProperty("--line", target.hud);
          item.dataset.kind = leg.kind;
          if (i < journey!.step) item.className = "done";
          if (i === journey!.step) item.setAttribute("aria-current", "step");
          item.append(mark, legText(leg));
          return item;
        }),
      );
    }
  }
  // Every opening (the button, a tap, R or a hall plate) starts at the top, so
  // the header and any trip under way with its Cancel are in view. While the
  // sheet stays open, re-renders leave the scroll where the user put it.
  sheet.addEventListener("toggle", () => {
    renderSheet();
    if (sheet.matches(":popover-open")) sheet.scrollTop = 0;
  });
  function visitStop(index: number) {
    if (service.riding || service.away) return;
    const target = stops[index]!;
    const stop = sights[index]!;
    // Keep the lettering in frame on a narrow screen. In first person walk
    // to the outer gallery. The cat's following camera already sits farther back.
    if (index < circuit.length && stop.x)
      target.x = camera.aspect < 0.7 ? Math.sign(stop.x) * (first ? 10.06 : 7.69) : stop.x;
    if (stop === destinations[3]) target.z = layout.bottom + stop.z + (first && camera.aspect < 0.7 ? 1.56 : 0);
    if (body.position.distanceTo(target) > 0.22) guide(target);
  }
  // The away loop: up to the exit plaza first, then around the square.
  function visitAway(index: number) {
    if (service.riding || !service.away || transfer) return;
    awayNext = index;
    const target = awayStops[index]!;
    if (body.position.distanceTo(target) > 0.22) guide(target);
    else awayNext = (index + 1) % awayStops.length;
  }
  exitBtn.onclick = () => {
    if (!auto && !exitBtn.hidden) visitAway(awayNext);
  };
  // The straight line between the street and the Metro cuts through a wall.
  // Count the remaining turns (paths are stored goal first).
  function metresLeft() {
    let prev = body.position;
    let distance = 0;
    for (let i = path.length - 1; i >= 0; i--) {
      const next = path[i]!;
      distance += Math.hypot(
        next.x - prev.x,
        next.z - prev.z,
        service.away ? next.y - prev.y : layout.height(next.z, next.x) - layout.height(prev.z, prev.x),
      );
      prev = next;
    }
    return Math.ceil(distance);
  }
  function visit() {
    if (transfer || service.riding) return;
    if (auto || service.waiting) return cancelWalk();
    if (service.away) return toJR();
    guide(body.position.z < layout.gates ? upstairs : arcadeGoal);
  }
  passageBtn.onclick = visit;
  function enterStation() {
    if (transfer || service.away || service.riding) return;
    transfer = true;
    el("world").inert = true;
    el("curtain").querySelector("div")!.textContent = gateName;
    el("curtain").querySelector("span")!.textContent = t("接續站內導覽", "駅構内へ", "Continue inside");
    el("curtain").classList.remove("ready");
    window.setTimeout(() => location.assign(explore.href), 450);
  }
  explore.onclick = (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    if (service.away || service.riding) return;
    e.preventDefault();
    if (transfer) return;
    if (body.position.distanceTo(meeting) < 0.75) return enterStation();
    guide(meeting);
  };
  const continueWalk = el("continue-walk");
  continueWalk.textContent = t("走到", "徒歩で", "Walk via ") + gateName + t(" · 接續站內導覽 →", "から駅構内へ →", " →");
  continueWalk.onclick = () => {
    map.close();
    explore.click();
  };
  const crossGate = el("cross-gate");
  const gateEntry = gateName + t(" · 進入站內 →", " · 駅構内へ →", " · Enter station →");
  const skipWalk = t("略過步行，直接進站 →", "歩行をスキップして駅構内へ →", "Skip walk and enter station →");
  crossGate.onclick = enterStation;
  circuitBtn.onclick = () => {
    if (!auto && !transfer && !circuitBtn.hidden) visitStop(nextStop);
  };
  function action() {
    if (transfer) return;
    if (service.riding) return service.canAlight ? alightHere() : changeView();
    if (auto || service.waiting) return cancelWalk();
    if (atMetro()) return hop();
    if (service.away) return visitAway(awayNext);
    if (layout.bottom - body.position.z >= wing.end) return visitStop(nextStop);
    if (!near) {
      guide();
      return;
    }
    auto = false;
    if (!stamps.has(number)) {
      stamps.add(number);
      saveStamps();
      updateStamps();
      near = false;
      audio.melody([523, 659, 784, 1046]);
      toast(
        stamps.size === 2
          ? t("兩站集章完成！", "両駅のスタンプを集めました！", "Both stamps collected!")
          : t("紀念章入手！", "スタンプを押しました！", "Stamp collected!"),
      );
      cat.meow?.();
    } else if (opened) {
      transfer = true;
      audio.melody([880, 659, 784]);
      el("curtain").querySelector("div")!.textContent = day ? "新宿" : "池袋";
      el("curtain").querySelector("span")!.textContent = day
        ? t("抵達後換至 15 番線", "到着後は15番線へ", "Change to track 15 on arrival")
        : t("抵達後換至 6 番線", "到着後は6番線へ", "Change to track 6 on arrival");
      el("curtain").classList.remove("ready");
      el("world").inert = true;
      el("curtain").append(strip.cloneNode(true));
      window.setTimeout(() => location.assign(link(day ? "shinjuku" : "ikebukuro").href), 3000);
    } else toast(t("車門開啟後即可換站", "ドアが開くまでお待ちください", "Wait for the doors to open"));
  }
  // Both walks stay in the playable corridor. The camera and player share
  // the same position so taking control never teleports the player.
  const walk = new T.CatmullRomCurve3(
    (day
      ? [
          [4.52, 15.2],
          [4.16, 13.3],
          [3.83, 11.36],
          [3.56, 9.89],
          [3.56, 8.84],
          [3.92, 7.41],
          [4.41, 5.51],
          [4.96, 3.52],
          [5.97, 2.6],
        ]
      : [
          [1.38, 14.44],
          [1.18, 12.42],
          [1.03, 10.24],
          [0.86, 7.87],
          [0.62, 5.61],
          [0.63, 3.4],
          [0.64, 1.37],
          [1.19, 1.13],
          [2.41, 2.6],
        ]
    ).map(([x, z]) => new T.Vector3(x!, 0, z!)),
    false,
    "catmullrom",
  );
  const look = new T.CatmullRomCurve3(
    (day
      ? [
          [-0.015, 0.016],
          [-0.47, 0.063],
          [-0.055, 0.016],
          [1.24, -0.213],
          [0.54, -0.105],
          [-0.153, 0.02],
          [-0.04, 0.154],
          [-0.61, 0.029],
          [-1.56, -0.095],
        ]
      : [
          [0.006, -0.08],
          [0.31, 0.032],
          [0.038, 0.024],
          [-0.25, -0.033],
          [-0.49, -0.06],
          [0.6, -0.208],
          [1.19, -0.224],
          [-0.19, 0.012],
          [-1.55, -0.045],
        ]
    ).map(([a, b]) => new T.Vector3(a!, b!, 0)),
    false,
    "catmullrom",
    0.38,
  );
  let strolling = false,
    walkTime = 0;
  const angles = new T.Vector3();
  function stroll() {
    map.close();
    auto = false;
    keys.clear();
    first = true;
    body.visible = false;
    strolling = true;
    walkTime = 0;
    seconds = day ? 36.64 : 39.4;
    el("world").classList.add("strolling");
    el("takeover").hidden = false;
  }
  function takeOver() {
    if (!strolling) return;
    near = goal.distanceTo(body.position) < 1.11;
    strolling = false;
    el("world").classList.remove("strolling");
    el("takeover").hidden = true;
  }
  el("stroll").onclick = stroll;
  el("takeover").onclick = takeOver;
  if (new URLSearchParams(location.search).get("tour") === "1") stroll();
  el("action").onclick = action;
  el("camera").onclick = changeView;
  el("sound").onclick = audio.toggle;
  el("menu").onclick = () => {
    map.showModal();
    audio.update(0);
    keys.clear();
    if (!service.riding) cancelWalk();
  };
  el("close").onclick = () => map.close();
  window.addEventListener("pageshow", (e) => {
    // A restored document can have a closed curtain and a stale stamp count after boarding.
    if (e.persisted) location.reload();
  });
  window.addEventListener("keydown", (e) => {
    if (transfer || map.open || e.metaKey || e.altKey || e.ctrlKey) return;
    if (e.code === "Space" && e.target instanceof HTMLButtonElement) e.preventDefault();
    if (e.repeat) return;
    takeOver();
    if (e.code === "KeyC") changeView();
    if (e.code === "KeyM") audio.toggle();
    if (e.code === "KeyE") action();
    if (e.code === "KeyG") visit();
    if (e.code === "KeyL") (service.away ? exitBtn : circuitBtn).click();
    if (e.code === "KeyR" && !mapBtn.hidden) sheet.togglePopover();
    if (e.code === "Space") {
      cat.meow?.();
      crowd.meow();
      audio.melody([655, 784, 640]);
    }
    if (["KeyW", "KeyS", "KeyA", "KeyD", "ArrowLeft", "ArrowRight", "ArrowDown", "ArrowUp"].includes(e.code))
      if (!service.riding) cancelWalk();
    keys.add(e.code);
  });
  window.addEventListener("keyup", (e) => keys.delete(e.code));
  window.addEventListener("blur", () => {
    keys.clear();
    stick.set(0, 0);
    held.id = -1;
  });
  const canvas = renderer.domElement;
  canvas.onpointerdown = (e) => {
    takeOver();
    canvas.setPointerCapture(e.pointerId);
    held.id = e.pointerId;
    held.drag = 0;
    held.x = e.clientX;
    held.y = e.clientY;
  };
  canvas.onpointermove = (e) => {
    if (held.id !== e.pointerId) return;
    held.drag += Math.hypot(e.clientX - held.x, e.clientY - held.y);
    if (service.riding) lookAround = T.MathUtils.clamp(lookAround - (e.clientX - held.x) * 0.005, -1.8, 1.8);
    yaw -= (e.clientX - held.x) * 0.0044;
    pitch = T.MathUtils.clamp(pitch - (e.clientY - held.y) * 0.0037, -1.06, 0.95);
    held.x = e.clientX;
    held.y = e.clientY;
  };
  canvas.onpointerup = (e) => {
    if (
      auto ||
      transfer ||
      service.riding ||
      service.waiting ||
      held.drag > 8 ||
      e.pointerId !== held.id ||
      body.position.z >= layout.gates ||
      (body.position.z > layout.bottom - courtStart && Math.abs(body.position.x) > hallHalf)
    )
      return;
    // Pick only on release. The first solid surface distinguishes a visible
    // counter from the one behind a column, another shop or a passer-by.
    const ray = new T.Raycaster();
    // Include the follow camera's setback when picking across the square.
    ray.far = 30;
    ray.setFromCamera(new T.Vector2((2 * e.clientX) / innerWidth - 1, 1 - (2 * e.clientY) / innerHeight), camera);
    const { origin, direction } = ray.ray;
    // A hidden group's children don't block the tap (#2213).
    const front = frontHit(ray.intersectObject(atMetro() || service.away ? subway.root : inside.hall));
    if (!front) return;
    if (service.away) {
      // Exit plates and the station name start the walk up. Metro plates in
      // the hall offer the line map; the platform sign and edge board onward.
      const { awayStop, toMetro, board: sign } = front.object.userData;
      if (typeof awayStop === "number") visitAway(awayStop);
      // Opened after this tap, so its release doesn't light-dismiss the sheet.
      else if (toMetro) window.setTimeout(openMap);
      else if (sign || (atMetro() && layout.bottom - front.point.z > wing.limit - 0.16)) hop();
      return;
    }
    if (atMetro()) {
      if (front.object.userData.board || layout.bottom - front.point.z > wing.limit - 0.16) hop();
      return;
    }
    // Only the first visible sign can take us to its own shop. Never
    // widen the occlusion tolerance for unrelated pillars or people.
    const link = front.object.userData.destination;
    if (typeof link === "number") {
      // Both arrows on the station mural are independent touch targets.
      const u = front.uv?.x ?? 0.5;
      visitStop(link === 7 && u < 0.32 ? 8 : link === 7 && u > 0.68 ? 9 : link);
      return;
    }
    const entrance = front.object.userData.shopEntrance as { side: number; z: number } | undefined;
    if (entrance && front.distance <= 21) {
      guide(new T.Vector3(entrance.side * (hallHalf + 2), -drop, layout.bottom + entrance.z));
      return;
    }
    const { x, y, z } = front.point;
    const depth = layout.bottom - z;
    if (depth >= hallLength) return;
    if (depth >= courtStart) {
      if (y + drop < 0.04 || y + drop > 4.1) return;
      const district = districtAt(x, depth);
      const point = circuit[district]!;
      const onTarget =
        district === 0
          ? Math.abs(x) < 1.67 && Math.abs(depth + point.lookZ) < 1.67
          : district === 3
            ? Math.abs(x) < 4.83 && Math.abs(depth + point.lookZ) < 0.17
            : Math.abs(x) < 3.26 &&
              Math.abs(origin.x) > 3.26 &&
              origin.x * x > 0 &&
              Math.abs(depth + point.lookZ) < 2.27;
      if (onTarget) visitStop(district);
      return;
    }
    // The same route solver takes the player through the doorway even if
    // they tapped the front window or a panel inside the shop.
    const side = Math.sign(direction.x);
    if (!side) return;
    const distance = (side * hallHalf - origin.x) / direction.x;
    if (distance <= 0 || distance > 21 || front.distance + 0.2 < distance) return;
    const hit = ray.ray.at(distance, new T.Vector3());
    if (hit.y + drop < 0 || hit.y + drop > 3.1) return;
    const row = shopRows.find((r) => Math.abs(hit.z - layout.bottom + r) < 2.94);
    if (row !== undefined) guide(new T.Vector3(side * (hallHalf + 2), -drop, layout.bottom - row));
  };
  canvas.onlostpointercapture = () => (held.id = -1);
  const drag = (e: PointerEvent) => {
    if (!joy.hasPointerCapture(e.pointerId)) return;
    const r = joy.getBoundingClientRect();
    stick.set((e.clientX - r.left - 50) / 34, (e.clientY - r.top - 50) / 34).clampLength(0, 1);
    joy.firstElementChild!.setAttribute("style", `transform:translate(${stick.x * 31}px,${stick.y * 31}px)`);
  };
  joy.onpointerdown = (e) => {
    if (service.riding) return;
    cancelWalk();
    joy.setPointerCapture(e.pointerId);
    drag(e);
  };
  joy.onpointermove = drag;
  joy.onlostpointercapture = () => {
    stick.set(0, 0);
    joy.firstElementChild!.removeAttribute("style");
  };
  const v = new T.Vector3(),
    forward = new T.Vector3(),
    pin = new T.Vector3();
  const key = (a: string, b: string) => Number(keys.has(a) || keys.has(b));
  function free(x: number, z: number, r?: number) {
    if (service.away) return remoteFree(x, layout.bottom - z, body.position.y + drop, r ?? remoteRadius);
    return layout.inside(x, z, r) && !blocks.some((b) => touches(x, z, b, r));
  }
  let incline = 0,
    red = false,
    riverView = 0,
    poolView = 0,
    craneView = 0,
    entryView = 0;
  // Vertical field of view: 61° (portrait 74°), widened only by the link's
  // third-person crane views. Rides, tours and first person use the normal one.
  function setFov(extra = 0) {
    const fov = (camera.aspect < 1 ? 74 : 61) + extra;
    if (Math.abs(camera.fov - fov) < 0.01) return;
    camera.fov = fov;
    camera.updateProjectionMatrix();
  }
  let lookAround = 0;
  const boardingStart = new T.Vector3();
  function subwayRide(dt: number) {
    const { progress, boarding, closing, turning, leaving, direction, speed } = service;
    const pos = body.position;
    const old = pos.z;
    pos.x = T.MathUtils.lerp(boardingStart.x, platformX, boarding);
    pos.z = T.MathUtils.lerp(boardingStart.z, layout.bottom - cabinDepth, boarding) + leaving * (cabinDepth - 108.55);
    body.rotation.y = (-direction * Math.PI * (closing + turning)) / 2;
    cat.update(dt, Math.abs(pos.z - old) / dt);
    // The camera passes through the actual doorway behind the cat, then
    // moves down the aisle. Pull in before turning back to the platform.
    yaw = -direction * (1.37 * closing + (Math.PI - 1.37) * turning) + lookAround * speed;
    const follow = 1.8 - 0.92 * boarding + 0.86 * leaving;
    const boom = first ? 0 : follow + 1.02 * speed;
    const sway = speed * Math.sin(progress * 39) * 0.023;
    setFov();
    camera.position.set(
      pos.x + Math.sin(yaw) * boom,
      pos.y + (first ? 1.54 : 0.84) + 0.008 * speed * Math.sin(progress * 67),
      pos.z + T.MathUtils.clamp(Math.cos(yaw) * boom, -0.96, 1.74) + sway,
    );
    camera.rotation.set(
      (first ? -0.038 : -0.31 + 0.36 * (1 - boarding + leaving)) + 0.235 * speed * (first ? 0 : 1),
      yaw,
      0.007 * speed * Math.sin(progress * 27),
      "YXZ",
    );
    camera.updateMatrixWorld();
    body.visible = !first;
    el("target").hidden = true;
    incline = 0;
  }
  function move(dt: number) {
    const pos = body.position;
    const speed = keys.has("ShiftLeft") ? 4.38 : auto && destination !== goal ? 3.54 : 2.69;
    v.set(
      stick.x + key("KeyD", "ArrowRight") - key("KeyA", "ArrowLeft"),
      0,
      stick.y + key("KeyS", "ArrowDown") - key("KeyW", "ArrowUp"),
    );
    if (auto) {
      const next = path.at(-1)!;
      v.subVectors(next, pos).y = 0;
      if (v.length() <= speed * dt && path.length > 1) path.pop();
      let wanted = Math.atan2(-v.x, -v.z);
      // A portrait camera looking straight along B1 cannot see the shops.
      // Ease toward the nearest storefront while finishing the guided walk.
      if (destination === arcadeGoal && camera.aspect < 0.86) {
        const turn = 1 - T.MathUtils.smoothstep(pos.distanceTo(arcadeGoal), 0.45, 5);
        const shopYaw = Math.atan2(hallHalf, pos.z - layout.bottom + shopRows[2]!);
        wanted += Math.atan2(Math.sin(shopYaw - wanted), Math.cos(shopYaw - wanted)) * turn;
      }
      if (destination === queue && pos.distanceTo(destination) < 1.2) wanted = 0;
      const awaySight = (stopsNow()[service.at]!.code === "E28" ? civic : squareOn)[awayStops.indexOf(destination)];
      const stop = sights[stops.indexOf(destination)] ?? awaySight;
      let aim = first ? -0.05 : 0.036;
      if (stop) {
        // Y11's pagoda stands left of the stairs on the lower terrace: a
        // portrait screen turns a little toward it and first person tilts
        // a little higher so the finial stays in frame.
        const pagoda = awaySight === squareOn[2] && stopsNow()[service.at]!.code === "Y11";
        const turn = 1 - T.MathUtils.smoothstep(pos.distanceTo(destination), 1.9, 5.4);
        const dx = T.MathUtils.lerp(pos.x, destination.x, turn) - stop.lookX - (pagoda && camera.aspect < 1 ? 1.5 : 0),
          dz = T.MathUtils.lerp(pos.z - layout.bottom, stop.z, turn) - stop.lookZ;
        const toward = Math.atan2(dx, dz);
        wanted += Math.atan2(Math.sin(toward - wanted), Math.cos(toward - wanted)) * turn;
        // The vista tilts a few degrees up toward the landmark beyond the square.
        // At the Iidabashi link's entrance sight, tilt up just enough for the
        // island landmark's top (the E01 clock, E03 glasshouse) to clear the frame.
        let tall = 0;
        const top = awaySight === squareOn[0] && service.away ? islandTop[stopsNow()[service.at]!.code] : undefined;
        if (top !== undefined) {
          const base = awayStops[0]!;
          const reach = Math.max(1, Math.hypot(camera.position.x - base.x, camera.position.z - (base.z - 11)));
          const over = Math.atan2(base.y + top - camera.position.y, reach) - T.MathUtils.degToRad(camera.fov / 2) + 0.06;
          tall = Math.max(0, over - (first ? 0 : 0.124));
        }
        const lift = (awaySight?.lift ?? 0) + (pagoda && first ? 0.06 : 0) + tall;
        aim += ((first ? (stop === circuit[0] ? 0.092 : lift) : 0.124 + lift) - aim) * turn;
      }
      yaw += Math.atan2(Math.sin(wanted - yaw), Math.cos(wanted - yaw)) * (1 - Math.exp(-dt * 5));
      pitch += (aim - pitch) * (1 - Math.exp(-dt * 5));
      v.multiplyScalar(1 / Math.max(v.length(), speed * dt));
    } else v.applyAxisAngle(T.Object3D.DEFAULT_UP, yaw).clampLength(0, 1);
    if (map.open || transfer || service.waiting) v.setScalar(0);
    const ox = pos.x,
      oz = pos.z;
    const x = ox + v.x * speed * dt,
      z = oz + v.z * speed * dt;
    red = !service.away && x < 0 && signal.blocked(layout.bottom - z);
    if (red) {
      if (free(x, oz)) pos.x = x;
    } else if (free(x, z)) pos.set(x, pos.y, z);
    else if (free(x, oz)) pos.x = x;
    else if (free(ox, z)) pos.z = z;
    pos.y = floorAt(pos.z, pos.x);
    const dist = Math.hypot(pos.x - ox, pos.z - oz);
    if (dist > 0.00001) {
      const heading = Math.atan2(ox - pos.x, oz - pos.z);
      body.rotation.y +=
        Math.atan2(Math.sin(heading - body.rotation.y), Math.cos(heading - body.rotation.y)) * (1 - Math.exp(-dt * 15));
    }
    cat.update(dt, dist / dt);
    const range = goal.distanceTo(pos);
    near = range < 1.11;
    if (auto && destination.distanceTo(pos) < (destination === goal ? 1.11 : 0.21)) {
      auto = false;
      if (destination === meeting) enterStation();
      if (destination === queue && pending >= 0) service.request(pending);
      pending = -1;
      // A change on foot: turn at the roundel, then end on the new platform.
      if (changing && destination === transferPoint) swapPlatform();
      else if (changing && destination === queue) changed();
      const reached = awayStops.indexOf(destination);
      if (reached >= 0) {
        awayReached = reached;
        awayNext = (reached + 1) % awayStops.length;
      }
    }
    if (service.waiting) {
      yaw += Math.atan2(-Math.sin(yaw), Math.cos(yaw)) * (1 - Math.exp(-dt * 7));
      pitch = T.MathUtils.damp(pitch, 0.028, 7, dt);
    }
    // Y12: the canal lies below the railing and the koi pool below its granite
    // rim, so on the street near the river lookout (and gently at the pool)
    // the cat camera cranes up, backs off and looks down. The weights follow
    // the cat's distance and ease in time, so arriving and leaving never snap.
    // The Iidabashi link (Y13, E06, E05–E01) uses the same eased crane at its
    // vista, where garden, tram street, canal or avenue lie 3 m below a
    // parapet 1.2 m high at square z 32.3, and at the entrance sight, where
    // Iidabashi's landing rim hides the rowboats and the other squares'
    // landmarks need a little more room.
    const awayCode = service.away ? stopsNow()[service.at]!.code : "";
    const onSquare = service.away && remotePlace(pos.x, layout.bottom - pos.z, pos.y + drop) === "street";
    const canal = onSquare && awayCode === "Y12";
    const onLink = onSquare && craneStops.has(awayCode);
    const rowboats = awayCode === "Y13" || awayCode === "E06";
    const closeTo = (i: number, far: number, on = canal) =>
      on ? 1 - T.MathUtils.smoothstep(Math.hypot(pos.x - awayStops[i]!.x, pos.z - awayStops[i]!.z), 0.8, far) : 0;
    riverView = T.MathUtils.damp(riverView, closeTo(2, 5.5), 2.5, dt);
    poolView = T.MathUtils.damp(poolView, closeTo(0, 4), 2.5, dt);
    craneView = T.MathUtils.damp(craneView, closeTo(2, 6.5, onLink), 2.2, dt);
    entryView = T.MathUtils.damp(entryView, closeTo(0, 4.5, onLink), 2.5, dt);
    const boats = rowboats ? entryView : 0;
    forward.set(-Math.sin(yaw), 0, -Math.cos(yaw));
    // At the lookouts the boom grows with the rise so the whole cat stays in
    // the lower part of the frame: 4.25 m (portrait 4.5) at the canal, 2.6 m
    // (portrait 2.78) at the pool. The free() sweep below still shortens it.
    // On the link the vista boom is 4.2 m (portrait 4.5) from the lookout at
    // z 30, and the entrance boom only 0.3 m (0.2) longer: the stair opening
    // and rear wall are close behind the entrance sight at z 3.
    const portrait = camera.aspect < 1;
    let boom = first
      ? 0
      : (portrait ? 2.35 : 1.89) +
        (portrait ? 2.15 : 2.36) * riverView +
        (portrait ? 0.43 : 0.71) * poolView +
        (portrait ? 2.15 : 2.31) * craneView +
        (portrait ? 0.2 : 0.3) * entryView +
        // Iidabashi's boat landing: 2.65 m in total, so the whole cat fits.
        (portrait ? 0.1 : 0.46) * boats;
    // ...but never back past square z 0.3, just ahead of the exit stair top.
    const landing = awayStops[0]!.z + 2.7;
    if (!first) {
      for (let t = 0.05; t < boom; t += 0.07) {
        const x = pos.x - forward.x * t,
          z = pos.z - forward.z * t;
        if (!free(x, z, 0.077) || (boats > 0.001 && z > landing)) {
          boom = t - 0.055;
          break;
        }
      }
      body.visible = boom > 0.54;
    }
    camera.position.copy(pos).addScaledVector(forward, -boom);
    // Look a few treads ahead, keeping the cat framed across the landings.
    const dy = floorAt(pos.z + forward.z * 2.6, pos.x) - floorAt(pos.z - forward.z * 2.6, pos.x);
    incline = T.MathUtils.damp(incline, Math.atan2(dy, 5.2), 12, dt);
    const eye = first ? 1.58 : 0.45 + boom * (0.215 - Math.sin(pitch) * 0.69);
    const floor = floorAt(camera.position.z, camera.position.x);
    // Link vista: the camera stands about 4.8 m (portrait 5.8) above the
    // square, so the ground beyond the parapet shows from about 2 m past the
    // tram rails while the cat stays in the lower frame and the horizon in
    // the upper. Iidabashi's entrance: about 2.1 m, over the landing rim.
    // First person never cranes; it steps to the parapet and looks down.
    const rise = first
      ? 0
      : 2.15 * riverView + 0.8 * poolView + (portrait ? 5.07 : 4.13) * craneView + (portrait ? 1.5 : 1.4) * boats;
    const dip =
      riverView * (first ? 0.22 : 0.46) +
      poolView * (first ? 0.1 : 0.27) +
      craneView * (first ? (portrait ? 0.38 : 0.42) : portrait ? 0.53 : 0.577) +
      boats * (first ? 0.08 : portrait ? 0.32 : 0.39);
    camera.position.y = T.MathUtils.clamp(pos.y + eye + rise - Math.tan(incline) * boom, floor + 0.34, floor + 2.66 + rise);
    camera.rotation.set(T.MathUtils.clamp(pitch + incline - dip, -1.32, 1.22), yaw, 0, "YXZ");
    // Widen the lens with the same eased weights, for room above the far
    // roofs and below the cat: vista 75° (portrait 80°), boat landing 69°
    // (portrait 78°). First person keeps the normal lens.
    setFov(first ? 0 : craneView * (portrait ? 6 : 14) + boats * (portrait ? 4 : 8));
    camera.updateMatrixWorld();
    const ride = stamps.has(number);
    pin.set(ride ? h - 0.12 : stampX(spec.width), ride ? 1.63 : 2.33, ride ? boardingZ : stampZ).project(camera);
    const target = el("target");
    target.hidden =
      near ||
      pos.z < layout.lip ||
      (auto && destination !== goal) ||
      pin.z > 1 ||
      pin.z < -1 ||
      Math.abs(pin.x) > 0.96 ||
      Math.abs(pin.y) > 0.92;
    target.style.transform = `translate(${((pin.x + 1) * innerWidth) / 2}px,${((1 - pin.y) * innerHeight) / 2}px) translate(-50%,-100%)`;
    target.querySelector("b")!.textContent = Math.ceil(range) + " m";
  }
  let last = "",
    shownIdentity = "",
    shownSheet = "",
    shownSky = "";
  function step(now: number) {
    const dt = T.MathUtils.clamp((now - previous) / 1000, 0.001, 0.064);
    previous = now;
    // Keep a still frame behind the menu. Let the browser handle interaction
    // without queuing more shadow and reflection passes while the game is paused.
    if (map.open && !redraw) return;
    redraw = false;
    seconds += dt;
    const state = platform.update(seconds);
    const below = body.position.z < layout.lip;
    if (!below && opened !== state.open) audio.melody(state.open ? [659, 784, 988] : [784, 660]);
    opened = state.open;
    const phase = service.phase;
    const doors = service.doors;
    const couldAlight = service.canAlight;
    if (!map.open) service.advance(dt);
    if (atMetro()) {
      if (phase !== service.phase) {
        if (service.phase === "boarding") {
          boardingStart.copy(body.position);
          lookAround = 0;
          keys.clear();
          stick.set(0, 0);
          audio.melody([660, 832, 990]);
          sheet.hidePopover?.();
        } else if (service.phase === "arrived") audio.melody([988, 784, 880, 659]);
        // A stop on the way: through riders stay aboard unless they get off.
        // The chime marks the halt; the instruction waits for the doors.
        else if (service.phase === "stopped") audio.melody([880, 740]);
      } else if (doors === 1 && service.doors < 1) audio.melody([784, 620]);
      else if (doors < 1 && service.doors === 1) audio.melody([659, 988]);
      if (!couldAlight && service.canAlight) {
        alightHint =
          stopName(stopsNow()[service.here]!) +
          " · " +
          (matchMedia("(pointer:coarse)").matches
            ? t("點「下車」可在此下車", "「降りる」で下車", "Tap Get off to leave here")
            : t("按 E 在此下車", "E でこの駅で降りる", "Press E to get off here"));
        toast(alightHint);
      } else if (couldAlight && !service.canAlight) clearAlightHint();
    }
    audio.update(
      atMetro() ? service.speed : state.speed * T.MathUtils.smoothstep(body.position.z, layout.bottom, layout.lip),
    );
    for (const [i, passenger] of commuters.entries()) {
      const sway = seconds * 1.13 + i * 3;
      passenger.rotation.z = 0.012 * Math.sin(sway);
      const head = heads[i]!;
      const glance = state.open ? 0.06 : 0.34 * Math.sin(sway * 0.46);
      head.rotation.y = T.MathUtils.damp(head.rotation.y, glance, 3, dt);
      head.rotation.x = -0.065 + 0.07 * Math.sin(sway * 0.61);
    }
    for (const walker of walkers) walker.step(dt);
    if (strolling) {
      walkTime = Math.min(20, walkTime + dt);
      const progress = walkTime / 20;
      walk.getPoint(progress, body.position);
      look.getPoint(progress, angles);
      yaw = angles.x;
      pitch = angles.y;
      camera.position.copy(body.position);
      camera.position.y = 1.58 + 0.012 * Math.sin(walkTime * 10.5);
      camera.rotation.set(pitch, yaw, 0, "YXZ");
      setFov();
      if (walkTime >= 20) takeOver();
    }
    if (service.riding) subwayRide(dt);
    else if (!strolling) {
      if (phase === "alighting") {
        // The ride ended this frame: start the new stop afresh.
        keys.clear();
        stick.set(0, 0);
        pitch = first ? -0.05 : 0.036;
        lookAround = 0;
        configureAway();
        prune();
        rideEnded();
        const next = legNow();
        if (transfer) {
          // Leaving for the other game's hub.
        } else if (next && next.kind !== "ride") toast(stopName(stopsNow()[service.at]!) + " · " + changeText(next));
        else if (service.away && !journey) {
          toast(
            stopName(stopsNow()[service.at]!) +
              " · " +
              exitLabel +
              " ↑ · " +
              (matchMedia("(pointer:coarse)").matches
                ? t("點「↩ JR」可返回", "「↩ JR」で戻れます", "Tap ↩ JR to go back")
                : t("按 G 返回 JR", "G で JR へ戻る", "Press G for JR")),
          );
        }
      }
      move(dt);
    }
    if (!service.away && !service.riding) crowd.update(dt, seconds, body.position, state.open, yaw, camera.position);
    if (body.position.z < layout.bottom - wing.crossing + 6 && body.position.x > 0)
      crowd.inCar(inside.subway.car, seconds, service.speed * Math.sin(service.progress * 2 * Math.PI));
    if (inside.update(dt, body.position, crowd.travellers)) audio.melody([1047, 1568]);
    // Away stops: one warm-up build per frame. The stop beside the train must
    // exist even before its turn, the square opens where the cat is, and only
    // the stop the platform currently represents is shown and animated.
    const job = warm.shift();
    if (job) {
      const remote = remoteAt(job.node);
      if (job.square) remote?.open();
    }
    const shown: Node = { line: service.line.id, index: service.shown };
    const shownKey = nodeKey(shown);
    remoteAt(shown);
    if (kiosks) kiosks.visible = builds(shown);
    if (service.away && !service.riding) remoteAt(service.node)?.open();
    for (const [k, remote] of remotes) {
      remote.root.visible = k === shownKey;
      if (remote.root.visible && subway.root.visible)
        remote.update(dt, body.position.x, layout.bottom - body.position.z, body.position.y + drop);
    }
    // Away, the sky and haze follow the stop's own hour.
    const sky = service.away && !service.riding ? stopSpec(spec, service.line.id, codeOf(service.node)).station : station;
    if (sky !== shownSky) {
      shownSky = sky;
      const lit = sky === "ikebukuro";
      (scene.background as T.Color).set(lit ? 0xffce95 : 0x192947);
      (scene.fog as T.FogExp2).color.set(lit ? 0xffddb0 : 0x30455f);
    }
    if (inside.hall.visible && inside.court.visible) {
      for (const [i, { head, arm }] of cooks.entries()) {
        const serve = crowd.service[i]!;
        head.rotation.y = T.MathUtils.lerp(0.38 * Math.sin(seconds * 0.76 + i * 2.36), 0.22, serve);
        head.rotation.x = -0.14 + 0.092 * Math.sin(seconds * 2.31 + i) + serve * 0.12;
        arm.rotation.x = 0.32 + 0.24 * Math.cos(seconds * 3.31 + i * 1.72) + serve * 0.33;
      }
    }
    outside.visible = body.position.z > layout.bottom - 3.3;
    const away = service.away;
    const depth = layout.bottom - body.position.z;
    const awayPlace = away && !service.riding ? remotePlace(body.position.x, depth, body.position.y + drop) : "";
    const zone = awayPlace || layout.zone(body.position.z);
    const offPlatform = zone !== "platform";
    const arcade = zone === "arcade";
    const shop = arcade ? shopAt(day, body.position.x, body.position.z - layout.bottom) : -1;
    // Away: 9 on the Metro platform, 16 below ground, 17 on the square.
    const district = service.riding
      ? 9
      : awayPlace
        ? awayPlace === "metro"
          ? 9
          : awayPlace === "street"
            ? 17
            : 16
        : districtAt(body.position.x, depth);
    const metro = district === 9;
    const onStreet = !away && (district === 8 || district >= 12);
    const boarding = service.riding || service.waiting;
    // Where the train stands or last left, the ride's end and its next stop.
    const active = service.line;
    const stationHere = active.stops[service.here]!;
    const onward = active.stops[service.onward]!;
    const rideTo = active.stops[boarding ? service.target : pending];
    const upcoming = active.stops[service.next];
    const loopNames = awayNames[active.stops[service.at]!.code] ?? [];
    const world = el("world");
    const linePhase = metro ? service.phase : "";
    // The whole away station carries the Metro identity, not just its platform.
    const metroId = metro || away;
    const isChanging = changing !== null;
    const identity = [
      linePhase,
      metroId ? stationHere.code : "",
      rideTo?.code,
      upcoming?.code,
      service.hops,
      active.id,
      journey?.to,
      isChanging,
    ].join("|");
    if (identity !== shownIdentity) {
      shownIdentity = identity;
      world.dataset.metro = linePhase;
      world.dataset.station = metroId ? stationHere.code : "JY" + number;
      world.dataset.target = rideTo?.code ?? "";
      world.dataset.next = upcoming?.code ?? "";
      // For QA: the platform's code and service, the trip's end, and a change on foot.
      world.dataset.metroCode = stationHere.code;
      world.dataset.metroLine = active.id;
      world.dataset.tripTo = journey?.to ?? "";
      world.dataset.changing = String(isChanging);
      el("prefix").textContent = metroId ? active.letter : "JY";
      el("code").textContent = metroId ? stationHere.code.slice(1) : number;
      el("ja").textContent = metroId ? stationHere.ja : line.stops[0]!.ja;
      el("en").textContent = metroId ? stationHere.en : line.stops[0]!.en;
      world.classList.toggle("onboard", service.riding);
      world.classList.toggle("subway", metroId);
      world.classList.toggle("changing", isChanging);
      world.style.setProperty("--line", active.hud);
      // The trip strip runs from where the ride began to where it ends, with
      // a tick for every stop on the way.
      const from = active.stops[service.at]!;
      el("from-station").textContent = from.code + "  " + stopName(from);
      el("next-station").textContent = rideTo ? rideTo.code + "  " + stopName(rideTo) : "";
      const bar = el("travel").querySelector("div")!;
      for (const tick of bar.querySelectorAll("b")) tick.remove();
      for (let k = 1; k < service.hops; k++) {
        const tick = document.createElement("b");
        tick.style.left = (100 * k) / service.hops + "%";
        bar.append(tick);
      }
    }
    if (service.riding) el("travel").style.setProperty("--done", String(service.journey));
    const level = awayPlace
      ? remoteLevel(body.position.y + drop)
      : !offPlatform
        ? "JR"
        : depth < wing.end
          ? "B1"
          : body.position.x < 0
            ? "1F"
            : "B2";
    const place = awayPlace
      ? awayPlace === "gates"
        ? awayGateLabel
        : awayPlace === "stairs"
          ? stairsLabel
          : awayPlace === "street"
            ? plazaName(stationHere)
            : squares[district]!
      : shop >= 0
        ? shopName(shop, language === "en")
        : depth >= wing.start && depth < wing.end
          ? stairsLabel
          : district >= 0
            ? squares[district]!
            : arcade
              ? arcadeLabel
              : zone === "stairs"
                ? stairsLabel
                : gateLabel;
    const showGate = !transfer && !service.away && !service.riding
      && (auto ? destination === meeting : body.position.distanceToSquared(meeting) < 2.25);
    const gateText = auto ? skipWalk : gateEntry;
    if (showGate && crossGate.textContent !== gateText) crossGate.textContent = gateText;
    if (crossGate.hidden === showGate) crossGate.hidden = !showGate;
    const autoPassage = auto && destination !== goal;
    const displayLevel = !awayPlace && level === "B2" ? metroFloor : level;
    const track = offPlatform ? displayLevel + "　" + place : platformLabel;
    if (el("track").textContent !== track) el("track").textContent = track;
    // The line map is offered on the home Metro platform and anywhere away.
    const offerMap = !service.riding && !transfer && (away || metro);
    const sheetKey = [
      nodeKey(service.node),
      service.bound,
      service.waiting ? service.target : pending,
      offerMap,
      journey?.to,
      journey?.step,
      isChanging,
    ].join("|");
    if (sheetKey !== shownSheet) {
      shownSheet = sheetKey;
      mapBtn.hidden = !offerMap;
      if (!offerMap) sheet.hidePopover?.();
      renderSheet();
    }
    if (
      world.dataset.rail !== (boarding ? "busy" : away ? "away" : "home") ||
      el("world").dataset.zone !== zone ||
      el("world").dataset.guiding !== String(auto) ||
      el("world").dataset.district !== String(district) ||
      el("world").dataset.level !== level ||
      el("world").dataset.shop !== String(shop) ||
      world.dataset.awayStop !== String(awayReached) ||
      exitBtn.dataset.stop !== String(awayNext)
    ) {
      world.dataset.awayStop = String(awayReached);
      exitBtn.dataset.stop = String(awayNext);
      // Away, one button leads up to the exit plaza and then around the square.
      continueWalk.hidden = away || boarding;
      exitBtn.hidden = !away || auto || boarding;
      const exitText = level === "1F" ? (loopNames[awayNext] ?? exitLabel) : exitLabel;
      exitBtn.querySelector("span")!.textContent = exitText;
      label("exit", (level === "1F" ? t("帶路到", "案内", "Guide to ") : "") + exitText + " · L");
      el("world").dataset.district = String(district);
      el("world").dataset.level = level;
      world.dataset.rail = boarding ? "busy" : away ? "away" : "home";
      nextStop = onStreet
        ? district === 12
          ? 13
          : district === 13
            ? 14
            : district === 14
              ? 8
              : 12
        : district >= circuit.length
          ? 3
          : (district + 1) % circuit.length;
      connections.hidden = auto || !arcade || away || boarding;
      if (connections.hidden) wayfinding.hidePopover?.();
      for (const choice of choices) {
        if (choice.index === district) choice.button.setAttribute("aria-current", "location");
        else choice.button.removeAttribute("aria-current");
      }
      circuitBtn.hidden = connections.hidden;
      circuitBtn.querySelector("span")!.textContent = squares[nextStop]!;
      label("circuit", t("帶路到", "案内", "Guide to ") + squares[nextStop] + " · L");
      el("world").dataset.shop = String(shop);
      el("world").dataset.zone = zone;
      el("world").dataset.guiding = String(auto);
      passageBtn.textContent =
        auto || service.waiting
          ? t("停止", "中止", "Stop")
          : away
            ? "↩ JR"
            : arcade
              ? "↑ " + backLabel
              : "↓ " + arcadeLabel;
      label("passage", passageBtn.textContent + " · G");
      el("stroll").hidden = offPlatform;
    }
    const ride = stamps.has(number);
    const toShop = autoPassage ? shopAt(day, destination.x, destination.z - layout.bottom) : -1;
    const nextPlace = destination === meeting ? gateName :
      loopNames[awayStops.indexOf(destination)] ??
      squares[stops.indexOf(destination)] ??
      (toShop >= 0 ? shopName(toShop, language === "en") : destination === arcadeGoal ? arcadeLabel : backLabel);
    // On a trip with more legs to come, its end follows the current step.
    const beyond = journey && journey.to !== rideTo?.code ? "  ⇢ " + journey.to : "";
    const hint = red
      ? t("等綠燈", "信号待ち", "Walk signal in") + " " + signal.wait + " s"
      : changing && auto
        ? (swapped
            ? "↓ " + lineName(active) + " " + stationHere.code + " " + t("月台", "ホーム", "platform")
            : changeText(changing)) +
          "　" +
          metresLeft() +
          " m" +
          beyond
      : service.riding
        ? service.phase === "boarding"
          ? t("上車中", "乗車中", "Boarding") + " → " + stopName(rideTo!)
          : service.phase === "running"
            ? t("下一站 ", "次は ", "Next  ") + stopName(upcoming!) + beyond
            : service.phase === "stopped"
              ? stationHere.code + " " + stopName(stationHere) + " · " + t("下一站 ", "次は ", "next ") + stopName(upcoming!)
              : t("抵達 ", "到着 ", "Arrived  ") + stopName(stationHere)
        : service.waiting
          ? "→ " + stopName(rideTo!) + " · " + t("候車", "発車待ち", "Doors in") + " " + service.wait + " s"
          : auto && destination === queue
            ? t("前往候車線", "乗車位置へ", "Boarding point") + (rideTo ? " → " + stopName(rideTo) : "")
            : metro && !auto
              ? service.doors === 1
                ? t("車門已開", "ドア開", "Doors open")
                : away
                  ? "↑ " + exitLabel + " · " + t("後方樓梯", "後ろの階段", "stairs behind")
                  : lineName(active)
              : away && !auto && level !== "1F"
                ? level + "　↑ " + exitLabel
                : autoPassage
                ? nextPlace + "　" + metresLeft() + " m"
                : arcade && shop < 0 && district === -1 && !auto
                  ? t("B1　點店面進店", "B1　店をタップ", "B1　Tap a storefront")
                  : offPlatform && !auto
                    ? displayLevel + "　" + place
                    : ride
                      ? near
                        ? opened
                          ? t("車門已開啟", "ドアが開きました", "Doors open")
                          : t("等候開門", "ドアが開くまで", "Doors in") + " " + Math.ceil(state.remaining) + " s"
                        : t("前往月台乘車處", "乗車位置へ", "Head to the train")
                      : t("尋找紅色集章台", "赤いスタンプ台へ", "Find the red desk");
    const title = service.riding
      ? service.canAlight
        ? t("下車", "降りる", "Get off")
        : t("切換視角", "視点変更", "View")
      : service.waiting
        ? t("取消", "中止", "Cancel")
        : metro && !auto
          ? language === "en"
            ? "→ " + onward.code
            : language === "ja"
              ? onward.ja + "へ"
              : "搭往" + onward.zh
          : onStreet && !auto
            ? t("逛街", "街歩き", "Stroll")
            : away && !auto
              ? level === "1F"
                ? t("下一景點", "次の見どころ", "Next sight")
                : t("出口", "出口", "Exit")
              : autoPassage
              ? t("停止帶路", "中止", "Stop")
              : offPlatform && !auto
                ? ride
                  ? t("去乘車", "乗車", "Train")
                  : t("回去集章", "集める", "Rally")
                : near
                  ? ride
                    ? opened
                      ? day
                        ? t("去新宿", "新宿へ", "Shinjuku")
                        : t("去池袋", "池袋へ", "Ikebukuro")
                      : t("候車中", "待機中", "Wait")
                    : t("蓋章", "押す", "Stamp")
                  : auto
                    ? t("停止帶路", "中止", "Stop")
                    : t("帶路", "案内", "Guide");
    if (last !== hint + title) {
      label("action", metro && !auto && !boarding ? title + " · " + onward.en + " · E" : title + " · E");
      el("hint").textContent = hint;
      el("action").textContent = title;
      last = hint + title;
    }
    if (outside.visible) shadowPass?.();
    if (film) film(scene);
    else renderer.render(scene, camera);
  }
  // Returning on foot starts at the same public threshold, facing back to JR.
  if (entry === "gate") {
    body.position.copy(meeting);
    body.rotation.y = yaw = day ? 0 : Math.PI;
    guide(upstairs);
  } else if (entry === "b2") {
    body.position.copy(queue);
    body.rotation.y = yaw = Math.PI;
    toast(
      stopName(line.stops[0]!) +
        " " +
        hubCode +
        " · " +
        (entryJR ? t("前往 JR 月台", "JR ホームへ", "On to the JR platform") : t("G 前往 JR", "G で JR へ", "G for JR")),
    );
    if (entryJR) guide(upstairs);
  }
  step(previous);
  renderer.setAnimationLoop(step);
  el("curtain").classList.add("ready");
  el("world").inert = false;
}
void play().catch((err) => {
  const msg = strings(initialLang()).startupError;
  const curtain = el("curtain");
  curtain.setAttribute("role", "alert");
  const heading = document.createElement("h1"),
    hint = document.createElement("p"),
    detail = document.createElement("small");
  heading.textContent = msg.title;
  hint.textContent = msg.hint;
  detail.className = "startup-error-detail";
  detail.textContent = String(err);
  curtain.replaceChildren(heading, hint, detail, link("connect"));
  console.error(err);
});
