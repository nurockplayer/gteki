// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import * as THREE from "three";
import { catalogPart } from "../../../../stations/shared/catalog-placement.ts";
import { placeEquipmentBank } from "../../../../stations/shared/equipment-bank.ts";
import rollout from "../../../../stations/shinjuku/data/depato-rollout.json";
import type { City } from "./city.ts";
import { dragLook } from "./dragLook.ts";
import { clock, dispose } from "./kit.ts";
import { Frame, GUIDE_REACH, Nav, type Floor, type Spot } from "./nav.ts";
import { ISLANDS, LINES, S, TRACKS, WEST_LOCKERS, Y, buildNav, places, seesB1, storeDoors, trackNo, type Place, type Track } from "./plan.ts";
import { crowd } from "./crowd.ts";
import { People, view } from "./people.ts";
import { RIDES, Ride, type RideId } from "./ride.ts";
import { Stage, type Mood } from "./stage.ts";
import { buildStation, type Station } from "./station.ts";
import type { Interior } from "./store.ts";
import { THEMES } from "./themes.ts";
import { arrival, rideOf, tokyoHref } from "./links.ts";
import { isLivery, loadShells } from "../../../../stations/shared/rolling-stock/bodies.ts";
import { Traffic } from "./trains.ts";
import "./grand.css";

const q = new URLSearchParams(location.search), app = document.getElementById("app")!, coarse = matchMedia("(pointer: coarse)").matches, low = q.get("q") ? q.get("q") === "low" : coarse;
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", html = "", parent: HTMLElement = app) => { const e = document.createElement(tag); if (cls) e.className = cls; e.innerHTML = html; parent.append(e); return e; };
const boot = el("section", "boot", `<h1>新宿駅</h1><p>月台、改札、13 間百貨<br>搭電車到池袋和東京</p><div></div>`), progress = (p: number) => { (boot.querySelector("div") as HTMLElement).style.setProperty("--p", `${p * 100}%`); return new Promise(r => setTimeout(r, 0)); };
const hud = el("div", "hud"), where = el("div", "where", "", hud);
const openButton = el("button", "open", "地圖・搭車", hud), toast = el("div", "toast", "", hud);
const prompts = el("div", "prompt"), trip = el("div", "trip"), stick = el("div", "stick"), fade = el("div", "fade"), panel = el("aside", "panel");
toast.setAttribute("role", "status"); if (q.has("bare")) app.classList.add("bare");

const stage = new Stage(app, low), camera = stage.camera, me: Spot & { yaw: number; pitch: number } = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 }, feet = new THREE.Vector3();
const doors = storeDoors(rollout.stores), spots = places(doors, camera.aspect < 1), storeName = (id: string) => THEMES[id]!.ja;

/** A world is whatever is on stage now. */
interface World { id: string; root: THREE.Object3D; nav: Nav; frame: Frame; mood(f: Floor | null): Mood; name(f: Floor | null): [string, string, string]; tick(dt: number, f: Floor | null): void; options(f: Floor | null): Option[]; leave?(): void }
interface Option { label: string; run(): void }
let world: World | null = null, busy = true, floor: Floor | null = null, eye = 1.6, path: Spot[] = [], auto = false, bob = 0;

const say = (() => { let t = 0; return (s: string, ms = 3600) => { toast.textContent = s; toast.classList.add("on"); clearTimeout(t); t = window.setTimeout(() => toast.classList.remove("on"), ms); }; })();
let audio: AudioContext | null = null;
const tone = (notes: readonly (readonly [number, number])[], gain = 0.06) => { if (!audio || audio.state !== "running") return; for (const [f, at] of notes) { const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + at; o.type = "sine"; o.frequency.value = f; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.015); g.gain.exponentialRampToValueAtTime(0.0004, t + 0.7); o.connect(g).connect(audio.destination); o.start(t); o.stop(t + 0.75); } };
const CHIME = { gate: [[1180, 0], [1570, 0.09]], doors: [[784, 0], [659, 0.22], [523, 0.44], [659, 0.66], [784, 0.88]], arrive: [[523, 0], [659, 0.18], [784, 0.36]] } as const;
addEventListener("pointerdown", () => { audio ??= new AudioContext(); void audio.resume(); }, { passive: true });

async function swap(label: string, fn: () => World, at: () => { x: number; y: number; z: number; face: number }) {
  busy = true; clearGuide(); if (panel.classList.contains("on")) hidePanel(); fade.textContent = label; fade.classList.add("on"); await new Promise(r => setTimeout(r, 340));
  try {
    const next = fn();
    if (world) { stage.scene.remove(world.root); world.leave?.(); }
    world = next;
    stage.scene.add(next.root);
    put(at());
    stage.set(next.mood(floor), feet);
  } finally { fade.classList.remove("on"); busy = false; }
  step(0);
}
/** Hold the controls while a place's code arrives, so a second press cannot start a second trip. */
async function fetched<T>(code: Promise<T>): Promise<T | null> { busy = true; try { return await code; } catch { busy = false; say("載入失敗，請檢查網路後再試一次。"); return null; } }
function put(p: { x: number; y: number; z: number; face?: number; pitch?: number }, pitch = p.pitch ?? 0) { me.x = p.x; me.y = p.y; me.z = p.z; if (p.face !== undefined) me.yaw = p.face; me.pitch = pitch; floor = world!.nav.at(me.x, me.z, me.y)?.floor ?? null; feet.set(me.x, me.y, me.z); }

// ---- Shinjuku -------------------------------------------------------------------------------------------------
const rideTracks = [15, 4, 3, 8, 7].map(trackNo);
let station: Station, city: City, traffic: Traffic, nav: Nav, walkers: People, shinjuku: World, aboard: Track | null = null, leaving = -1;
async function buildShinjuku() {
  await progress(0.1); const { buildCity, cityBlocks } = await import("./city.ts"); await progress(0.3);
  const root = new THREE.Group(), blocks = cityBlocks(); nav = new Nav(); buildNav(nav, blocks); await progress(0.45);
  station = buildStation();
  const [locker, lockerB] = await Promise.all([
    catalogPart(low
      ? new URL("../../../../assets/library/coin-locker/mobile/coin-locker.glb", import.meta.url)
      : new URL("../../../../assets/library/coin-locker/full/coin-locker.glb", import.meta.url)),
    catalogPart(low
      ? new URL("../../../../assets/library/coin-locker/mobile/bank-b/coin-locker.glb", import.meta.url)
      : new URL("../../../../assets/library/coin-locker/full/bank-b/coin-locker.glb", import.meta.url)),
  ]);
  const { first, width, count, back } = WEST_LOCKERS;
  const bays = Array.from({ length: count }, (_, i) => {
    const [x, z] = S.to(first + i * width, back);
    return new THREE.Matrix4().makeRotationY(S.angle + Math.PI).setPosition(x, Y.b1, z);
  });
  placeEquipmentBank(station.b1, [[locker, bays.filter((_, i) => i % 2 === 0)], [lockerB, bays.filter((_, i) => i % 2 === 1)]]);
  await progress(0.62);
  // `?train=classic` keeps the built-in trains; `?livery=keihin` dresses the Saikyō trains in another line's colours.
  const livery = q.get("livery");
  if (q.get("train") !== "classic") await loadShells(isLivery(livery) ? { saikyo: livery } : {}).catch((e: unknown) => console.warn("Car bodies did not load; using the built-in trains.", e));
  traffic = new Traffic(low ? 8 : 16); await progress(0.75); city = buildCity(blocks, doors, low); await progress(0.92);
  station.b1.add(city.passageDoors);
  walkers = new People(crowd(low, nav, doors), low, 11); root.add(station.group, traffic.group, city.group, walkers.group);
  // A train with no ride yet can be boarded while it stands. Put the passenger back on the platform before it leaves.
  const alight = (t: Track) => { put(spots.find(p => p.id === `track-${t.no}`)!.at); say(`${t.no} 番線的班車目前沒有可以前往的車站，已請你回到月台。`); };
  traffic.arrived = t => { if (world === shinjuku && floor?.zone === "platform" && t.island === islandHere()) { tone(CHIME.arrive); say(`${t.no} 番線　${LINES[t.line].ja}　${t.ja}　到站，可以${t.dest ? "上車" : "上車參觀"}`); } };
  traffic.closing = t => { if (world !== shinjuku) return; if (aboard === t) { if (t.dest) depart(t); else alight(t); } else if (t.island === islandHere() && floor?.zone === "platform") tone(CHIME.doors, 0.045); };
  let clockBoards = 0, inGate = false;
  shinjuku = {
    id: "shinjuku", root, nav, frame: S,
    mood: f => f?.zone === "transfer" ? "hall" : f?.zone === "b1" ? (me.y > -1.2 ? "street" : "b1") : f?.zone === "south" ? "hall" : f?.zone === "platform" || f?.zone.startsWith("train") ? "platform" : "street",
    name: f => { const z = f?.zone ?? ""; if (z === "transfer") return [f!.id === "south-b1" ? "B1" : f!.id.startsWith("odakyu") ? "2F" : "↑↓", f!.id.startsWith("odakyu") ? "小田急改札前" : "南口連絡通路", "JR 南改札方面・3D 示意"]; if (z.startsWith("train-")) { const t = trackNo(+z.slice(6)); return [`${t.no} 番線`, `${LINES[t.line].ja}　${t.ja}`, t.dest ? "車內・門關閉後發車" : "車內參觀"]; } if (z === "platform") { const i = islandHere(), [a, b] = ISLANDS[i]!.faces; return ["月台", `${b.no}・${a.no} 番線`, `${LINES[b.line].ja}／${LINES[a.line].ja}`]; } if (z === "b1") return ["B1", f!.id === "concourse" ? "改札內大廳" : "東西自由通路", f!.id === "concourse" ? "往 1–16 番線" : "東口、西口、ルミネエスト、京王"]; if (z === "south") return ["2F", "南口大廳", "南改札・甲州街道"]; return ["地上", me.x > 80 ? "東口側" : "西口側", nearestStore()]; },
    tick(dt, f) {
      traffic.update(dt); city.update(dt); walkers.update(dt);
      const under = f?.zone === "b1" && me.y < -3 && Math.abs(S.from(me.x, me.z)[0]) < 96; city.group.visible = !under && f?.zone !== "transfer"; station.b1.visible = seesB1(me.x, me.y, me.z);
      const gate = !!f?.id.startsWith("gate-"); if (gate && !inGate) tone(CHIME.gate); inGate = gate;
      const z = f?.zone ?? "", now = z.startsWith("train-") ? trackNo(+z.slice(6)) : null; if (now !== aboard && leaving < 0) { aboard = now; if (now) say(`已上車：${LINES[now.line].ja}　${now.dest ? `往${now.dest === "tokyo" ? "東京" : "池袋"}。車門關閉後發車。` : "這班車目前只能上車參觀，關門前會請你回到月台。"}`); }
      if (leaving >= 0 && aboard) { leaving += dt; traffic.door(aboard, Math.max(0, 1 - leaving / 1.3)); aboard.state.open = true; if (leaving > 1.7) { const t = aboard; leaving = -1; aboard = null; void goRide(rideOf(t)).then(() => traffic.release(t)); } }
      if ((clockBoards -= dt) < 0) { clockBoards = 1; const rows = rideTracks.map(t => { const w = traffic.wait(t); return { no: t.no, line: LINES[t.line].ja, color: LINES[t.line].color, ja: t.ja, wait: w ? `${Math.ceil(w)} 秒` : "停車中" }; }); for (const b of station.boards) b.draw(rows); }
    },
    options(f) {
      if (aboard) { const t = aboard; return t.dest && leaving < 0 && t.state.open ? [{ label: `現在發車　往${t.dest === "tokyo" ? "東京" : "池袋"}`, run: () => depart(t) }] : []; }
      if (f?.zone === "platform") {
        const island = ISLANDS[islandHere()]!;
        const t = trackNo(island.faces[S.from(me.x, me.z)[0] < island.u ? 0 : 1].no);
        if (t.dest && !t.state.open) return [{ label: `叫 ${t.no} 番線列車進站（往${t.dest === "tokyo" ? "東京" : "池袋"}）`, run: () => traffic.stand(t) }];
      }
      const d = doors.find(d => Math.hypot(d.x - me.x, d.z - me.z) < 5 && Math.abs(d.y - me.y) < 1.5); return d ? [{ label: `進入 ${storeName(d.id)}（${d.level}）${d.note ?? ""}`, run: () => void goStore(d.id, d.level, "door") }] : [];
    },
  };
}
const islandHere = () => { const u = S.from(me.x, me.z)[0]; return ISLANDS.reduce((b, s, i) => Math.abs(s.u - u) < Math.abs(ISLANDS[b]!.u - u) ? i : b, 0); };
const nearestStore = () => { const d = doors.filter(d => d.y >= 0).sort((a, b) => Math.hypot(a.x - me.x, a.z - me.z) - Math.hypot(b.x - me.x, b.z - me.z))[0]!; return `最近的百貨：${storeName(d.id)} ${Math.round(Math.hypot(d.x - me.x, d.z - me.z))} m`; };
function depart(t: Track) { if (leaving >= 0) return; traffic.held = t; leaving = 0; tone(CHIME.doors); say("車門即將關閉"); }
const goShinjuku = (at: { x: number; y: number; z: number; face: number; pitch?: number }, label = "新宿") => swap(label, () => shinjuku, () => at);
/** Frame the storefront for a direct jump. A guided walk still ends at the door. */
function goPlace(id: string) {
  const p = spots.find(s => s.id === id)!, at = { ...p.at, face: p.face, pitch: id.startsWith("track-") ? -0.14 : 0 };
  if (id.startsWith("door-")) {
    // From the approach point the 8.8 m marquee projects 0.45 m towards
    // the camera. Back up only along a continuous, unobstructed path.
    const halfView = camera.aspect * Math.tan(camera.fov * Math.PI / 360);
    const back = id.endsWith("-b1") ? 6 : Math.min(14, Math.max(6, 0.45 + 4.8 / halfView));
    for (let d = 0; d < back; d += 0.5) {
      const next = { x: at.x + Math.sin(p.face) * 0.5, y: at.y, z: at.z + Math.cos(p.face) * 0.5 };
      if (!nav.straight(at, next) || !nav.clear(next.x, next.z, next.y, 0.6)) break;
      Object.assign(at, next);
    }
    at.pitch = id.endsWith("-b1") ? 0.08 : Math.min(0.2, Math.atan2(1.5, 2.4 + Math.hypot(at.x - p.at.x, at.z - p.at.z)));
  }
  return goShinjuku(at, placeName(p));
}
const placeName = (p: Place) => p.id.startsWith("door-") ? `${storeName(p.ja)}${p.id.endsWith("-b1") ? " B1 入口" : ""}` : p.zh;

// ---- Stores ----------------------------------------------------------------------------------------------------
let inside: Interior | null = null;
function leaveStore(id: string, level = "1F") {
  const p = spots.find(s => s.id === `door-${id}${level === "B1" ? "-b1" : ""}`)!;
  void goShinjuku({ ...p.at, face: p.face + Math.PI });
}
const entranceNote = (id: string) => {
  const note = doors.find(d => d.id === id)?.note;
  return note ? `・${note}` : "";
};
async function goStore(id: string, level: string | number, by: "lift" | "up" | "down" | "door") {
  const m = await fetched(import("./store.ts")); if (!m) return; const rows = m.floorsOf(id), index = typeof level === "number" ? level : Math.max(0, rows.findIndex(r => r.level === level)), row = rows[index]!;
  let it: Interior;
  await swap(`${storeName(id)}　${row.level}`, () => {
    it = m.buildFloor(id, index, low);
    // Leave the shared city buffers outside the disposable shop geometry.
    const root = it.plan.roof ? new THREE.Group().add(it.group, m.roofView(id, city)) : it.group;
    let turning = false;
    const out = () => leaveStore(id, row.level);
    return {
      id: `store:${id}:${index}`, root, nav: it.plan.nav, frame: FLAT, mood: () => it.plan.roof ? "roof" : "floor",
      name: () => [row.level, storeName(id), m.label(row)],
      tick(dt) { it.update(dt); if (turning || busy) return; if (me.y > 2.9 && it.plan.above !== undefined) { turning = true; void goStore(id, it.plan.above, "up"); } else if (me.y < -2.9 && it.plan.below !== undefined) { turning = true; void goStore(id, it.plan.below, "down"); } },
      options() { const list: Option[] = [], near = (x: number, z: number, r: number) => Math.hypot(me.x - x, me.z - z) < r; if (me.x < it.lift[0] + 0.2 && me.x > it.lift[0] - 3 && Math.abs(me.z - it.lift[1]) < 4.4) list.push({ label: "搭電梯選樓層", run: () => showPanel("floors") }); if (it.plan.exit && near(it.plan.exit.x, it.plan.exit.z, 2.4)) list.push({ label: "走出百貨", run: out }); return list; },
      leave() { dispose(it.group); inside = null; },
    };
  }, () => {
    inside = it;
    return { ...it.spawn[by], y: 0 };
  });
}
const FLAT = new Frame(0, 0, 0);

// ---- Ride --------------------------------------------------------------------------------------------
async function goRide(id: RideId) {
  const r = RIDES[id]; let ride!: Ride, shown = -1, over = false;
  const finish = () => {
    if (over) return;
    over = true;
    const target = arrival(id);
    if (typeof target === "string") {
      busy = true; fade.textContent = r.stops[r.stops.length - 1]!.ja; fade.classList.add("on");
      setTimeout(() => { location.href = target; }, 380);
      return;
    }
    const p = spots.find(s => s.id === `track-${target}`)!;
    void goShinjuku({ ...p.at, face: p.face }, "新宿").then(() => say(`新宿到了　${target} 番線`));
  };
  await swap(`${LINES[r.line].ja}　${r.ja}`, () => {
    ride = new Ride(id, low);
    return { id: `ride:${id}`, root: ride.group, nav: ride.nav, frame: ride.frame, mood: () => "train", name: () => ["車內", LINES[r.line].ja, `下一站　${ride.next.ja}`],
      tick(dt) { ride.update(dt); if (shown !== ride.leg) { shown = ride.leg; trip.querySelectorAll("li").forEach((e, i) => e.classList.toggle("now", i === shown + 1)); say(`下一站　${ride.next.ja}　${ride.next.en}`); tone(CHIME.arrive, 0.04); } if (ride.done) finish(); },
      options: () => ride.done || ride.t > ride.total - 5 ? [] : [{ label: `快轉到${r.stops[r.stops.length - 1]!.ja}`, run: () => ride.skip() }], leave() { trip.classList.remove("on"); dispose(ride.group); } };
  }, () => {
    trip.style.setProperty("--c", LINES[r.line].color); trip.innerHTML = `<ol>${r.stops.map(s => `<li>${s.ja}</li>`).join("")}</ol>`; trip.classList.add("on");
    return ride.start;
  });
}
// ---- Guide ------------------------------------------------------------------------------------------------------
const arrow = (() => { const s = new THREE.Shape([[-0.3, 0.05], [0, 0.35], [0.3, 0.05], [0.3, -0.15], [0, 0.15], [-0.3, -0.15]].map(([x, y]) => new THREE.Vector2(x!, y!))), g = new THREE.ShapeGeometry(s).rotateX(-Math.PI / 2); const m = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ color: 0xffd400, side: THREE.DoubleSide }), 90); m.frustumCulled = false; m.count = 0; stage.scene.add(m); return m; })();
let arrivalFace: number | undefined;
function clearGuide() { path = []; auto = false; arrivalFace = undefined; arrow.count = 0; }
function guide(to: Spot, walk: boolean, face?: number) {
  if (!world) return; const r = world.nav.route(world.frame, me, to); if (!r) return say("從這裡走不到，請改用「直接前往」。");
  // A route may end up to a metre from the target. In front of a train that can put the rider against a closed panel.
  if (face !== undefined && world.nav.straight(r[r.length - 1]!, to)) r.push(to);
  path = r.slice(1); auto = walk; arrivalFace = face; drawGuide();
  const d = r.reduce((s, p, i) => i ? s + Math.hypot(p.x - r[i - 1]!.x, p.z - r[i - 1]!.z) : 0, 0); say(`${walk ? "自動步行" : "跟著黃色箭頭走"}，約 ${Math.round(d)} m。`);
}
const dummy = new THREE.Object3D();
function drawGuide() { let n = 0, a: Spot = me, left = 1; for (const b of path) { const d = Math.hypot(b.x - a.x, b.z - a.z), yaw = Math.atan2(-(b.x - a.x), -(b.z - a.z)); while (left < d && n < 90) { const f = left / d; dummy.position.set(a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f + 0.04, a.z + (b.z - a.z) * f); dummy.rotation.set(Math.atan2(b.y - a.y, d), yaw, 0, "YXZ"); dummy.updateMatrix(); arrow.setMatrixAt(n++, dummy.matrix); left += 1.5; } left -= d; a = b; } arrow.count = n; arrow.instanceMatrix.needsUpdate = true; }

// ---- Panel ------------------------------------------------------------------------------------------------------
type Tab = "ride" | "station" | "stores" | "floors" | "about";
let tab: Tab = "ride";
const row = (p: HTMLElement, title: string, sub: string, buttons: [string, () => void, boolean?][], badge = "", here = false) => { const r = el("div", here ? "row here" : "row", `${badge}<div></div>`, p), d = r.querySelector("div")!; d.textContent = title; if (sub) { const s = document.createElement("small"); s.textContent = sub; d.append(s); } for (const [label, fn, alt] of buttons) { const b = el("button", alt ? "alt" : "", label, r); b.onclick = () => { hidePanel(); fn(); }; } return r; };
const badge = (t: Track) => `<i style="background:${LINES[t.line].color};${t.line === "sobu" || t.line === "yamanote" ? "color:#14181b" : ""}">${t.no}</i>`;
function hidePanel() { panel.classList.remove("on"); openButton.focus({ preventScroll: true }); stage.renderer.domElement.focus({ preventScroll: true }); }
async function showPanel(t: Tab = tab) {
  tab = t === "floors" && !inside ? "ride" : t; panel.innerHTML = ""; panel.setAttribute("aria-label", "地圖與搭車");
  const head = el("header", "", "<h2>地圖・搭車</h2>", panel); el("button", "", "關閉", head).onclick = hidePanel; const tabs = el("div", "tabs", "", panel), list = el("div", "list", "", panel);
  for (const [id, name] of [["ride", "搭車"], ["station", "車站"], ["stores", "百貨"], ...(inside ? [["floors", "樓層"]] : []), ["about", "說明"]] as [Tab, string][]) { const b = el("button", "", name, tabs); b.setAttribute("aria-selected", String(id === tab)); b.onclick = () => void showPanel(id); }
  const here = world === shinjuku, jump = (id: string): [string, () => void, boolean?][] => { const p = spots.find(s => s.id === id)!; return [...(here ? [["帶路", () => guide(p.at, true, p.face)] as [string, () => void]] : []), ["直接前往", () => void goPlace(id), here]]; };
  if (tab === "ride") {
    el("h3", "", "從新宿出發", list);
    for (const t of rideTracks) {
      row(list, `往${t.dest === "tokyo" ? "東京" : "池袋"}　${LINES[t.line].ja}`, `${t.no} 番線・${t.ja}`, jump(`track-${t.no}`), badge(t));
    }
    el("h3", "", "立刻上車", list); row(list, "山手線　新宿 → 池袋", "抵達後開啟池袋站探索器", [["上車", () => void goRide("yamanote-ikebukuro")]]); row(list, "中央線　新宿 → 東京", "抵達後開啟東京站探索器", [["上車", () => void goRide("chuo-tokyo")]]);
    row(list, "東京站", "在車站探索器中開啟", [["直接前往", () => location.assign(tokyoHref), true]]);
  } else if (tab === "station") {
    el("h3", "", "出口與改札", list); for (const p of spots.slice(0, 6)) row(list, p.zh, "", jump(p.id)); el("h3", "", "月台", list); for (const t of [...TRACKS].sort((a, b) => a.no - b.no)) row(list, LINES[t.line].ja, `${t.ja}${t.dest ? "・可搭乘" : ""}`, jump(`track-${t.no}`), badge(t));
  } else if (tab === "stores") {
    const m = await import("./store.ts"), find = el("input", "find", "", list); find.placeholder = "找店名，例如 紀伊國屋"; find.setAttribute("aria-label", "搜尋店名"); const out = el("div", "", "", list);
    const building = (id: string) => { const f = m.floorsOf(id), d = spots.find(s => s.id === `door-${id}`)!; row(out, storeName(id), `${f[0]!.level}–${f[f.length - 1]!.level}・${new Set(f.flatMap(r => r.tenants.map(t => t.ja))).size} 個店名${entranceNote(id)}`, [...(here ? [["帶路", () => guide(d.at, true, d.face)] as [string, () => void]] : []), ["進店", () => void goStore(id, f.some(r => r.level === "1F") ? "1F" : 0, "door"), true]]); };
    const all = () => { out.innerHTML = ""; m.storeIds.forEach(building); };
    find.oninput = () => {
      const s = find.value.trim().toLowerCase();
      if (!s) return all();
      out.innerHTML = "";
      const hits = m.searchStores(s);
      for (const hit of hits) {
        if (!("tenant" in hit)) { building(hit.id); continue; }
        const { id, index: i, tenant: t } = hit;
        const locationLabel = `${storeName(id)} ${m.floorsOf(id)[i]!.level}`;
        const result = row(out, t.ja, locationLabel + entranceNote(id), [["前往", () => void goStore(id, i, "lift").then(() => { const b = inside?.plan.booths.find(b => b.names.includes(t)); if (b) guide({ x: b.stand.x, y: 0, z: b.stand.z }, true, b.stand.face); })]]);
        if (hit.detail) {
          const note = result.querySelector("small")!;
          note.append(" · ");
          for (const part of hit.detail.text.split(/(?<=・|\/ )/)) {
            const segment = document.createElement("span");
            segment.textContent = part;
            note.append(segment);
          }
          result.querySelector("button")!.setAttribute("aria-label", hit.detail.action);
        }
      }
      if (!hits.length) el("p", "note", "找不到這個店名。", out);
    };
    all();
  } else if (tab === "floors" && inside) {
    const m = await import("./store.ts"), { id, index } = inside.plan, rows = m.floorsOf(id); el("h3", "", storeName(id), list); rows.map((f, i) => ({ f, i })).reverse().forEach(({ f, i }) => row(list, m.label(f), f.tenants.slice(0, 4).map(t => t.ja).join("、"), i === index ? [] : [["前往", () => { tone(CHIME.arrive, 0.04); void goStore(id, i, "lift"); }]], `<i style="background:#11181e">${f.level}</i>`, i === index));
    const floor = rows[index]!;
    if (floor.tenants.length) {
      el("h3", "", `這一層的店（${floor.level}）`, list);
      // Several names can share a booth and a single tenant can span many booths.
      for (const tenant of floor.tenants) {
        const b = inside.plan.booths.find(b => b.names.includes(tenant));
        row(list, tenant.ja, tenant.category ?? "", b ? [["帶路", () => guide({ x: b.stand.x, y: 0, z: b.stand.z }, true, b.stand.face)]] : []);
      }
    }
    row(list, "離開百貨", `回到街上${entranceNote(id)}`, [["離開", () => leaveStore(id)]]);
  } else el("div", "note", `
    <h3>操作</h3><p>WASD 或方向鍵走路，Shift 跑步，拖曳轉頭，E 互動，M 開地圖。手機用左下搖桿。搭車抵達東京或池袋後，可從探索器上方搭車回新宿。</p>
    <h3>哪些依據資料</h3><p>建築外形與高度、道路、11 間百貨的入口、各樓層的店名，以及 7–16 番線的位置與間距。</p>
    <h3>哪些是示意</h3><p>新宿マルイ メン與タカシマヤ タイムズスクエア 南館的建築對應與入口位置為示意。JR 站內隔間、樓梯、改札、1–6 番線位置、百貨櫃位與裝潢、車窗外景，以及缺少道路資料處的車道和路面標線也為示意。僅供探索，不能用來導航。</p>
    <h3>資料來源</h3><p lang="ja">出典：国土交通省 Project PLATEAU（3D都市モデル）を加工して作成（建物の基部を地表面の高さにそろえて表示）</p>
    <p>樓層與店名取自各百貨公開的樓層介紹。實際營業狀況以各館公告為準。</p>`, list);
  panel.classList.add("on"); (panel.querySelector("header button") as HTMLElement).focus({ preventScroll: true });
}
openButton.onclick = () => void showPanel(inside ? "floors" : tab);

// ---- Input ------------------------------------------------------------------------------------------------------
const keys = new Set<string>(), pad = { x: 0, y: 0 }; let options: Option[] = [];
addEventListener("keydown", e => { if ((e.target as HTMLElement).tagName === "INPUT") { if (e.key === "Escape") hidePanel(); return; } keys.add(e.code); if (e.code === "Escape") hidePanel(); if (e.repeat) return; if (e.code === "KeyE" && options[0] && !busy) options[0].run(); if (e.code === "KeyM") panel.classList.contains("on") ? hidePanel() : void showPanel(); if (e.code.startsWith("Arrow") && !panel.classList.contains("on")) e.preventDefault(); });
addEventListener("keyup", e => keys.delete(e.code)); addEventListener("blur", () => keys.clear());
let drag = -1, px = 0, py = 0; const canvas = stage.renderer.domElement;
canvas.addEventListener("pointerdown", e => { if (drag >= 0) return; drag = e.pointerId; px = e.clientX; py = e.clientY; canvas.setPointerCapture(e.pointerId); canvas.focus({ preventScroll: true }); });
canvas.addEventListener("pointermove", e => { if (e.pointerId !== drag) return; dragLook(me, e.clientX - px, e.clientY - py, e.pointerType === "touch"); px = e.clientX; py = e.clientY; });
for (const n of ["pointerup", "pointercancel"] as const) canvas.addEventListener(n, e => { if (e.pointerId === drag) drag = -1; });
const knob = (e: PointerEvent | null) => { if (!e) { pad.x = pad.y = 0; } else { const r = stick.getBoundingClientRect(), x = (e.clientX - r.left - 58) / 50, y = (e.clientY - r.top - 58) / 50, l = Math.max(1, Math.hypot(x, y)); pad.x = x / l; pad.y = y / l; } stick.style.setProperty("--x", `${pad.x * 38}px`); stick.style.setProperty("--y", `${pad.y * 38}px`); };
stick.addEventListener("pointerdown", e => { stick.setPointerCapture(e.pointerId); knob(e); }); stick.addEventListener("pointermove", e => { if (stick.hasPointerCapture(e.pointerId)) knob(e); }); for (const n of ["pointerup", "pointercancel"] as const) stick.addEventListener(n, () => knob(null));

// ---- Loop -------------------------------------------------------------------------------------------------------
let shownWhere = "", shownPrompt = "";
function step(dt: number) {
  if (!world) return; clock.value += dt;
  if (!busy) {
    let f = (keys.has("KeyW") || keys.has("ArrowUp") ? 1 : 0) - (keys.has("KeyS") || keys.has("ArrowDown") ? 1 : 0) - pad.y, s = (keys.has("KeyD") ? 1 : 0) - (keys.has("KeyA") ? 1 : 0) + pad.x; const turn = (keys.has("ArrowLeft") ? 1 : 0) - (keys.has("ArrowRight") ? 1 : 0); me.yaw += turn * dt * 1.9;
    if (panel.classList.contains("on")) f = s = 0; const l = Math.hypot(f, s), pace = keys.has("ShiftLeft") || keys.has("ShiftRight") ? 6.4 : 3.1; let dx = 0, dz = 0;
    if (l > 0.08) { auto = false; const k = (pace * dt * Math.min(1, l)) / l, sn = Math.sin(me.yaw), cs = Math.cos(me.yaw); dx = (-sn * f + cs * s) * k; dz = (-cs * f - sn * s) * k; bob += pace * dt * Math.min(1, l); }
    while (path.length && Math.hypot(path[0]!.x - me.x, path[0]!.z - me.z) < (auto ? GUIDE_REACH : 0.35)) path.shift();
    if (path.length) { const p = path[0]!, d = Math.hypot(p.x - me.x, p.z - me.z); if (auto) { const v = Math.min(d, 3.4 * dt), yaw = Math.atan2(-(p.x - me.x), -(p.z - me.z)), t = Math.atan2(Math.sin(yaw - me.yaw), Math.cos(yaw - me.yaw)); dx = ((p.x - me.x) / d) * v; dz = ((p.z - me.z) / d) * v; if (drag < 0) me.yaw += t * Math.min(1, dt * 3.5); me.pitch *= 1 - Math.min(1, dt * 2); bob += v; } drawGuide(); } else if (auto || arrow.count) {
      if (auto) {
        if (arrivalFace !== undefined && drag < 0) me.yaw = arrivalFace;
        say("到了。");
      }
      clearGuide();
    }
    if (floor?.flow) { dx += floor.flow[0] * dt; dz += floor.flow[1] * dt; }
    if (dx || dz) floor = world.nav.move(me, dx, dz) ?? floor; else floor = world.nav.at(me.x, me.z, me.y)?.floor ?? floor;
  }
  view.on = true; view.far = world.id.startsWith("store") ? 42 : 115; view.x = me.x; view.y = me.y; view.z = me.z; view.dx = -Math.sin(me.yaw); view.dz = -Math.cos(me.yaw);
  world.tick(dt, floor); feet.set(me.x, me.y, me.z);
  const mood = world.mood(floor); if (mood !== stage.now) stage.set(mood, feet);
  eye += (me.y + 1.6 - eye) * (dt ? Math.min(1, dt * 14) : 1); if (Math.abs(me.y + 1.6 - eye) > 1.2) eye = me.y + 1.6;
  camera.position.set(me.x, eye + Math.sin(bob * 3.6) * 0.018 + (world.id.startsWith("ride") ? Math.sin(clock.value * 9) * 0.0035 : 0), me.z); camera.rotation.set(me.pitch, me.yaw, 0, "YXZ");
  const w = world.name(floor), key = w.join("|"); if (key !== shownWhere) { shownWhere = key; where.innerHTML = "<b></b><span></span>"; where.children[0]!.textContent = w[0]; where.children[1]!.textContent = w[1]; const sm = document.createElement("small"); sm.textContent = w[2]; where.children[1]!.append(sm); }
  options = busy ? [] : world.options(floor); const pk = options.map(o => o.label).join("|"); if (pk !== shownPrompt) { shownPrompt = pk; prompts.innerHTML = ""; options.forEach((o, i) => { const b = el("button", i ? "" : "main", `${i ? "" : "<kbd>E</kbd>"}<span></span>`, prompts); b.querySelector("span")!.textContent = o.label; b.onclick = () => { options[i]?.run(); canvas.focus({ preventScroll: true }); }; }); }
}
let before = 0;
function frame(now: number) { const dt = Math.min(0.05, (now - before) / 1000 || 0); before = now; step(dt); stage.render(feet); }

async function start() {
  const go = q.get("at"), store = q.get("store"), ride = q.get("ride"), tokyo = q.get("tokyo");
  if (tokyo && !store && !ride) return location.replace(tokyoHref);
  await buildShinjuku();
  if (store) await goStore(store, q.get("floor") ?? "1F", "lift"); else if (ride) await goRide((ride === "ikebukuro" ? "yamanote-shinjuku" : ride) as RideId); else if (go === "south-hall") await goPlace("south-b1"); else await goPlace(spots.some(s => s.id === go) ? go! : "east-plaza");
  if (!store && !ride && go === "south-hall") {
    const meeting = spots.find(s => s.id === "south-meeting")!;
    guide(meeting.at, true, meeting.face);
    if (path.length) say("B1 → 小田急改札前 → 2F JR 南改札外・3D 示意，請勿用於現場導航", 6500);
  }
  await progress(1); stage.renderer.setAnimationLoop(frame); boot.classList.add("off"); canvas.focus({ preventScroll: true });
}
start().catch(e => { console.error(e); boot.querySelector("p")!.textContent = "場景載入失敗，請重新整理。"; });

/** Hook for checks and screenshots. */
Object.assign(window, { grand: { me, put: (x: number, y: number, z: number, yaw: number, pitch = 0) => put({ x, y, z, face: yaw }, pitch), at: (id: string) => goPlace(id), store: goStore, ride: goRide, step, guide, say, stage, state: () => ({ world: world?.id, busy, zone: floor?.zone, floor: floor?.id, options: options.map(o => o.label), path: path.length, booths: inside?.plan.booths.length }), run: (i = 0) => options[i]?.run(), info: () => ({ calls: stage.renderer.info.render.calls, tris: stage.renderer.info.render.triangles, geo: stage.renderer.info.memory.geometries }), S, traffic: () => traffic, plan: () => inside?.plan, track: trackNo } });
