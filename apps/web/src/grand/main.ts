// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import * as THREE from "three";
import rollout from "../../../../stations/shinjuku/data/depato-rollout.json";
import type { City } from "./city.ts";
import { clock, dispose } from "./kit.ts";
import { Nav, type Floor, type Frame, type Spot } from "./nav.ts";
import { ISLANDS, LINES, S, TRACKS, Y, buildNav, places, storeDoors, trackNo, type Place, type Track } from "./plan.ts";
import { POSE, People, route, view, type Person } from "./people.ts";
import { RIDES, Ride, type RideId } from "./ride.ts";
import { Stage, type Mood } from "./stage.ts";
import { buildStation, type Station } from "./station.ts";
import type { Interior } from "./store.ts";
import { THEMES } from "./themes.ts";
import type { Tokyo } from "./tokyo.ts";
import { Traffic } from "./trains.ts";
import "./grand.css";

const q = new URLSearchParams(location.search), app = document.getElementById("app")!, coarse = matchMedia("(pointer: coarse)").matches, low = q.get("q") ? q.get("q") === "low" : coarse;
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", html = "", parent: HTMLElement = app) => { const e = document.createElement(tag); if (cls) e.className = cls; e.innerHTML = html; parent.append(e); return e; };
const boot = el("section", "boot", `<h1>新宿駅</h1><p>月台、改札、13 間百貨<br>搭電車到池袋和東京</p><div></div>`), progress = (p: number) => { (boot.querySelector("div") as HTMLElement).style.setProperty("--p", `${p * 100}%`); return new Promise(r => setTimeout(r, 0)); };
const where = el("div", "where"), openButton = el("button", "open", "地圖・搭車"), prompts = el("div", "prompt"), toast = el("div", "toast"), trip = el("div", "trip"), stick = el("div", "stick"), fade = el("div", "fade"), panel = el("aside", "panel");
toast.setAttribute("role", "status"); if (q.has("bare")) app.classList.add("bare");

const stage = new Stage(app, low), camera = stage.camera, me: Spot & { yaw: number; pitch: number } = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 }, feet = new THREE.Vector3();
const doors = storeDoors(rollout.stores as never), spots = places(doors), storeName = (id: string) => THEMES[id]!.ja;

/** A world is whatever is on stage now. */
interface World { id: string; root: THREE.Object3D; nav: Nav; frame: Frame; mood(f: Floor | null): Mood; name(f: Floor | null): [string, string, string]; tick(dt: number, f: Floor | null): void; options(f: Floor | null): Option[]; leave?(): void }
interface Option { label: string; run(): void }
let world: World | null = null, busy = true, floor: Floor | null = null, eye = 1.6, path: Spot[] = [], auto = false, bob = 0;

const say = (() => { let t = 0; return (s: string, ms = 3600) => { toast.textContent = s; toast.classList.add("on"); clearTimeout(t); t = window.setTimeout(() => toast.classList.remove("on"), ms); }; })();
let audio: AudioContext | null = null;
const tone = (notes: readonly (readonly [number, number])[], gain = 0.06) => { if (!audio || audio.state !== "running") return; for (const [f, at] of notes) { const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + at; o.type = "sine"; o.frequency.value = f; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.015); g.gain.exponentialRampToValueAtTime(0.0004, t + 0.7); o.connect(g).connect(audio.destination); o.start(t); o.stop(t + 0.75); } };
const CHIME = { gate: [[1180, 0], [1570, 0.09]], doors: [[784, 0], [659, 0.22], [523, 0.44], [659, 0.66], [784, 0.88]], arrive: [[523, 0], [659, 0.18], [784, 0.36]] } as const;
addEventListener("pointerdown", () => { audio ??= new AudioContext(); void audio.resume(); }, { passive: true });

async function swap(label: string, fn: () => Promise<World> | World, at: () => { x: number; y: number; z: number; face: number }) {
  busy = true; clearGuide(); if (panel.classList.contains("on")) hidePanel(); fade.textContent = label; fade.classList.add("on"); await new Promise(r => setTimeout(r, 340));
  try { if (world) { stage.scene.remove(world.root); world.leave?.(); } world = await fn(); stage.scene.add(world.root); put(at()); stage.set(world.mood(floor), feet); step(0); } finally { fade.classList.remove("on"); busy = false; }
}
/** Hold the controls while a place's code arrives, so a second press cannot start a second trip. */
async function fetched<T>(code: Promise<T>): Promise<T | null> { busy = true; try { return await code; } catch { busy = false; say("載入失敗，請檢查網路後再試一次。"); return null; } }
function put(p: { x: number; y: number; z: number; face?: number }, pitch = 0) { me.x = p.x; me.y = p.y; me.z = p.z; if (p.face !== undefined) me.yaw = p.face; me.pitch = pitch; floor = world!.nav.at(me.x, me.z, me.y)?.floor ?? null; feet.set(me.x, me.y, me.z); }

// ---- Shinjuku -------------------------------------------------------------------------------------------------
let station: Station, city: City, traffic: Traffic, nav: Nav, walkers: People, shinjuku: World, aboard: Track | null = null, leaving = -1;
const rideOf = (t: Track): RideId => t.dest === "tokyo" ? "chuo-tokyo" : t.line === "yamanote" ? "yamanote-ikebukuro" : "saikyo-ikebukuro";
async function buildShinjuku() {
  await progress(0.1); const { buildCity, cityBlocks } = await import("./city.ts"); await progress(0.3);
  const root = new THREE.Group(), blocks = cityBlocks(doors); nav = new Nav(); buildNav(nav, blocks); await progress(0.45);
  station = buildStation(); await progress(0.62); traffic = new Traffic(low ? 8 : 16); await progress(0.75); city = buildCity(blocks, doors, low); await progress(0.92);
  walkers = new People(crowd(), low, 11); root.add(station.group, traffic.group, city.group, walkers.group);
  traffic.arrived = t => { if (world === shinjuku && floor?.zone === "platform" && t.island === islandHere()) { tone(CHIME.arrive); if (t.dest) say(`${t.no} 番線　${LINES[t.line].ja}　${t.ja}　到站，可以上車`); } };
  traffic.closing = t => { if (world !== shinjuku) return; if (aboard === t) depart(t); else if (t.island === islandHere() && floor?.zone === "platform") tone(CHIME.doors, 0.045); };
  let clockBoards = 0, inGate = false;
  shinjuku = {
    id: "shinjuku", root, nav, frame: S,
    mood: f => f?.zone === "b1" ? (me.y > -1.2 ? "street" : "b1") : f?.zone === "south" ? "hall" : f?.zone === "platform" || f?.zone.startsWith("train") ? "platform" : "street",
    name: f => { const z = f?.zone ?? ""; if (z.startsWith("train-")) { const t = trackNo(+z.slice(6)); return [`${t.no} 番線`, `${LINES[t.line].ja}　${t.ja}`, "車內・門關閉後發車"]; } if (z === "platform") { const i = islandHere(), [a, b] = ISLANDS[i]!.faces; return ["月台", `${b.no}・${a.no} 番線`, `${LINES[b.line].ja}／${LINES[a.line].ja}`]; } if (z === "b1") return ["B1", f!.id === "concourse" ? "改札內大廳" : "東西自由通路", f!.id === "concourse" ? "往 1–16 番線" : "東口、西口、ルミネエスト、京王"]; if (z === "south") return ["2F", "南口大廳", "南改札・甲州街道"]; return ["地上", me.x > 80 ? "東口側" : "西口側", nearestStore()]; },
    tick(dt, f) {
      traffic.update(dt); city.update(dt); walkers.update(dt);
      const under = f?.zone === "b1" && me.y < -3 && Math.abs(S.from(me.x, me.z)[0]) < 96; city.group.visible = !under; station.b1.visible = me.y < 0.6;
      const gate = !!f?.id.startsWith("gate-"); if (gate && !inGate) tone(CHIME.gate); inGate = gate;
      const z = f?.zone ?? "", now = z.startsWith("train-") ? trackNo(+z.slice(6)) : null; if (now !== aboard && leaving < 0) { aboard = now; if (now) say(`已上車：${LINES[now.line].ja}　往${now.dest === "tokyo" ? "東京" : "池袋"}。車門關閉後發車。`); }
      if (leaving >= 0 && aboard) { leaving += dt; traffic.door(aboard, Math.max(0, 1 - leaving / 1.3)); aboard.state.open = true; if (leaving > 1.7) { const t = aboard; leaving = -1; aboard = null; void goRide(rideOf(t)).then(() => traffic.release(t)); } }
      if ((clockBoards -= dt) < 0) { clockBoards = 1; const rows = [15, 8, 7, 4].map(n => trackNo(n)).map(t => { const w = traffic.wait(t); return { no: t.no, line: LINES[t.line].ja, color: LINES[t.line].color, ja: t.ja, wait: w ? `${Math.ceil(w)} 秒` : "停車中" }; }); for (const b of station.boards) b.draw(rows); }
    },
    options(f) {
      if (aboard) { const t = aboard; return leaving < 0 && t.state.open ? [{ label: `現在發車　往${t.dest === "tokyo" ? "東京" : "池袋"}`, run: () => depart(t) }] : []; }
      if (f?.zone === "platform") { const t = TRACKS.filter(t => t.dest && t.island === islandHere()).sort((a, b) => traffic.wait(a) - traffic.wait(b))[0]; if (t && !t.state.open) return [{ label: `叫 ${t.no} 番線列車進站（往${t.dest === "tokyo" ? "東京" : "池袋"}）`, run: () => traffic.stand(t) }]; }
      const d = doors.find(d => Math.hypot(d.x - me.x, d.z - me.z) < 5 && Math.abs(d.y - me.y) < 1.5); return d ? [{ label: `進入 ${storeName(d.id)}（${d.level}）${d.note ?? ""}`, run: () => void goStore(d.id, d.level, "door") }] : [];
    },
  };
}
const islandHere = () => { const u = S.from(me.x, me.z)[0]; return ISLANDS.reduce((b, s, i) => Math.abs(s.u - u) < Math.abs(ISLANDS[b]!.u - u) ? i : b, 0); };
const nearestStore = () => { const d = doors.filter(d => d.y >= 0).sort((a, b) => Math.hypot(a.x - me.x, a.z - me.z) - Math.hypot(b.x - me.x, b.z - me.z))[0]!; return `最近的百貨：${storeName(d.id)} ${Math.round(Math.hypot(d.x - me.x, d.z - me.z))} m`; };
function depart(t: Track) { if (leaving >= 0) return; traffic.held = t; leaving = 0; tone(CHIME.doors); say("車門即將關閉"); }
function crowd(): Person[] {
  const list: Person[] = [], n = low ? 0.35 : 1, P = (u: number, y: number, w: number) => { const [x, z] = S.to(u, w); return { x, y, z }; };
  ISLANDS.forEach((s, i) => { for (let k = 0; k < 44 * n; k++) { const side = k % 2 ? 1 : -1, w = s.w0 + 20 + ((k * 37 + i * 11) % Math.floor(s.w1 - s.w0 - 40)), p = P(s.u + side * (2.55 + ((k * 7) % 5) * 0.12), Y.platform, w); if (s.u + 1.9 > s.u && w % 5 < 0) continue; list.push({ ...p, ry: S.angle - (side * Math.PI) / 2 + ((k * 13) % 7) * 0.1 - 0.3, pose: k % 3 ? POSE.phone : POSE.stand, speed: 1 }); } });
  const loop = (pts: [number, number][], y: number, count: number) => { const r = route([...pts, ...[...pts].reverse()].map(([u, w]) => P(u, y, w))); for (let k = 0; k < count * n; k++) list.push({ x: 0, y, z: 0, ry: 0, pose: POSE.walk, speed: 1 + ((k * 7) % 5) * 0.12, path: r, s: (r.total * ((k * 0.618) % 1)), side: 0.5 + ((k * 5) % 7) * 0.32 }); };
  loop([[-95, -48], [105, -48]], Y.b1, 60); loop([[-95, -40.5], [105, -40.5]], Y.b1, 26); loop([[-36, -29], [38, -29]], Y.b1, 26); loop([[-30, 3], [37, 3]], Y.b1, 18); loop([[-38, 91], [86, 91]], Y.south, 30); loop([[24, 112], [24, 121], [20, 128], [20, 148]], Y.south, 22);
  const W = (pts: [number, number][], count: number) => { const r = route([...pts, ...[...pts].reverse()].map(([x, z]) => ({ x, y: 0, z }))); for (let k = 0; k < count * n; k++) list.push({ x: 0, y: 0, z: 0, ry: 0, pose: POSE.walk, speed: 0.95 + ((k * 7) % 5) * 0.12, path: r, s: r.total * ((k * 0.618) % 1), side: 0.4 + ((k * 5) % 7) * 0.4 }); };
  for (const d of doors) if (d.y === 0) { const a = d.x - d.in[0] * 4.2, b = d.z - d.in[1] * 4.2, tx = -d.in[1], tz = d.in[0]; let l = 0, r = 0; while (l < 45 && walkable(a - tx * (l + 2), b - tz * (l + 2))) l += 2; while (r < 45 && walkable(a + tx * (r + 2), b + tz * (r + 2))) r += 2; if (l + r > 12) W([[a - tx * l, b - tz * l], [a + tx * r, b + tz * r]], 12); }
  return list;
}
const walkable = (x: number, z: number) => nav.at(x, z, 0)?.floor.id === "street" && nav.clear(x, z, 0, 1.4);
const goShinjuku = (at: { x: number; y: number; z: number; face: number }, label = "新宿") => { trip.classList.remove("on"); return swap(label, () => shinjuku, () => at); };
/** Doors are met from a few steps back, as far as the pavement allows. */
const goPlace = (id: string) => { const p = spots.find(s => s.id === id)!, at = { ...p.at }; if (id.startsWith("door-")) for (let i = 0; i < 12; i++) { const next = { x: at.x + Math.sin(p.face) * 0.5, y: at.y, z: at.z + Math.cos(p.face) * 0.5 }; if (!nav.straight(at, next) || !nav.clear(next.x, next.z, next.y, 0.6)) break; Object.assign(at, next); } return goShinjuku({ ...at, face: p.face }, placeName(p)); };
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
  await swap(`${storeName(id)}　${row.level}`, () => {
    const it = (inside = m.buildFloor(id, index, low)); let turning = false;
    const out = () => leaveStore(id, row.level);
    return {
      id: `store:${id}:${index}`, root: it.group, nav: it.plan.nav, frame: m.outline(id) && FLAT, mood: () => it.plan.roof ? "roof" : "floor",
      name: () => [row.level, storeName(id), m.label(row)],
      tick(dt) { it.update(dt); if (turning || busy) return; if (me.y > 2.9 && it.plan.up) { turning = true; void goStore(id, index + 1, "up"); } else if (me.y < -2.9 && it.plan.down) { turning = true; void goStore(id, index - 1, "down"); } },
      options() { const list: Option[] = [], near = (x: number, z: number, r: number) => Math.hypot(me.x - x, me.z - z) < r; if (me.x < it.lift[0] + 0.2 && me.x > it.lift[0] - 3 && Math.abs(me.z - it.lift[1]) < 4.4) list.push({ label: "搭電梯選樓層", run: () => showPanel("floors") }); if (it.plan.exit && near(it.plan.exit.x, it.plan.exit.z, 2.4)) list.push({ label: "走出百貨", run: out }); return list; },
      leave() { dispose(it.group); inside = null; },
    };
  }, () => ({ ...inside!.spawn[by], y: 0 }));
}
const FLAT = { to: (u: number, w: number) => [u, w] as const, from: (x: number, z: number) => [x, z] as const, rect: () => [] } as unknown as Frame;

// ---- Ride and Tokyo --------------------------------------------------------------------------------------------
async function goRide(id: RideId) {
  const r = RIDES[id]; let ride!: Ride, shown = -1, over = false;
  const finish = () => { if (over) return; over = true; const to = r.stops[r.stops.length - 1]!.ja; if (to === "池袋") { busy = true; fade.textContent = "池袋"; fade.classList.add("on"); setTimeout(() => { location.href = "./index.html?station=ikebukuro&via=grand"; }, 380); } else if (to === "東京") void goTokyo("train"); else { const t = r.line === "chuo" ? 12 : 14, p = spots.find(s => s.id === `track-${t}`)!; void goShinjuku({ ...p.at, face: p.face }, "新宿").then(() => say(`新宿到了　${t} 番線`)); } };
  await swap(`${LINES[r.line].ja}　${r.ja}`, () => {
    ride = new Ride(id, low);
    trip.style.setProperty("--c", LINES[r.line].color); trip.innerHTML = `<ol>${r.stops.map(s => `<li>${s.ja}</li>`).join("")}</ol>`; trip.classList.add("on");
    return { id: `ride:${id}`, root: ride.group, nav: ride.nav, frame: ride.frame, mood: () => "train", name: () => ["車內", LINES[r.line].ja, `下一站　${ride.next.ja}`],
      tick(dt) { ride.update(dt); if (shown !== ride.leg) { shown = ride.leg; trip.querySelectorAll("li").forEach((e, i) => e.classList.toggle("now", i === shown + 1)); say(`下一站　${ride.next.ja}　${ride.next.en}`); tone(CHIME.arrive, 0.04); } if (ride.done) finish(); },
      options: () => ride.done || ride.t > ride.total - 5 ? [] : [{ label: `快轉到${r.stops[r.stops.length - 1]!.ja}`, run: () => ride.skip() }], leave() { trip.classList.remove("on"); dispose(ride.group); } };
  }, () => ride.start);
}
export type TokyoSpot = "train" | "platform" | "hall" | "plaza" | "b1" | "concourse";
async function goTokyo(at: TokyoSpot) {
  const m = await fetched(import("./tokyo.ts")); if (!m) return; let t!: Tokyo; const { T, B1_SPAWN } = m;
  const at2 = { train: { x: 5.7, y: T.platform + 0.04, z: 2.4, face: Math.PI / 2 }, platform: { x: -2.6, y: T.platform, z: 6, face: Math.PI + 0.35 }, concourse: { x: 4, y: 0, z: 50, face: Math.PI }, hall: { x: 0, y: 0, z: 94, face: Math.PI }, plaza: { x: 0, y: 0, z: 172, face: 0 }, b1: { ...B1_SPAWN, face: Math.atan2(-0.383, -0.924) } };
  await swap("東京", async () => {
    t = m.buildTokyo(low); if (at === "b1") await t.b1; else t.b1.catch(() => say("地下街模型載入失敗，其他區域可以走。"));
    const s = T.stairDown;
    return { id: "tokyo", root: t.group, nav: t.nav, frame: t.frame, mood: f => f?.zone === "b1" ? "b1" : f?.zone === "concourse" ? "b1" : f?.zone === "dome" || f?.zone === "stairs" ? "hall" : f?.zone === "plaza" ? "street" : "platform",
      name: f => f?.zone === "b1" ? ["B1", "東京駅 地下街", "PLATEAU 測繪模型"] : f?.zone === "plaza" ? ["地上", "丸の内駅前広場", "赤煉瓦駅舎"] : f?.zone === "dome" ? ["1F", "丸の内ドーム", "丸の内口"] : f?.zone === "concourse" || f?.zone === "stairs" ? ["1F", "東京駅 大廳", "中央線・丸の内口・地下街"] : f?.zone === "train" ? ["車內", "中央線快速", "往新宿"] : ["3F", "東京駅 中央線月台", "1・2 番線"],
      tick(dt, f) { t.update(dt); if (!busy && f?.id === "b1-stair" && me.y < -3.6) { if (t.ready.b1) { const b = at2.b1; busy = true; fade.textContent = "B1"; fade.classList.add("on"); setTimeout(() => { put(b); fade.classList.remove("on"); busy = false; }, 340); } else say("地下街載入中…"); } },
      options(f) { if (f?.zone === "train") return [{ label: "搭中央線回新宿", run: () => void goRide("chuo-shinjuku") }]; if (f?.zone === "b1" && Math.hypot(me.x - B1_SPAWN.x, me.z - B1_SPAWN.z) < 4) return [{ label: "上樓到丸の内", run: () => { put({ x: (s.x0 + s.x1) / 2, y: 0, z: s.z0 - 1.6, face: -Math.PI / 2 }); } }]; return []; },
      leave() { dispose(t.group); } };
  }, () => at2[at]);
  if (at === "train") say("東京到了。走出車廂，往下就是丸の内口。", 5200);
}

// ---- Guide ------------------------------------------------------------------------------------------------------
const arrow = (() => { const s = new THREE.Shape([[-0.3, 0.05], [0, 0.35], [0.3, 0.05], [0.3, -0.15], [0, 0.15], [-0.3, -0.15]].map(([x, y]) => new THREE.Vector2(x!, y!))), g = new THREE.ShapeGeometry(s).rotateX(-Math.PI / 2); const m = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ color: 0xffd400, side: THREE.DoubleSide }), 90); m.frustumCulled = false; m.count = 0; stage.scene.add(m); return m; })();
function clearGuide() { path = []; auto = false; arrow.count = 0; }
function guide(to: Spot, walk: boolean) {
  if (!world) return; const r = world.nav.route(world.frame, me, to); if (!r) return say("從這裡走不到，請改用「直接前往」。"); path = r.slice(1); auto = walk; drawGuide();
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
  const here = world === shinjuku, jump = (id: string): [string, () => void, boolean?][] => { const p = spots.find(s => s.id === id)!; return [...(here ? [["帶路", () => guide(p.at, true)] as [string, () => void]] : []), ["直接前往", () => void goPlace(id), here]]; };
  if (tab === "ride") {
    el("h3", "", "從新宿出發", list); for (const [n, to] of [[15, "池袋"], [4, "池袋"], [8, "東京"], [7, "東京"]] as const) { const t = trackNo(n); row(list, `往${to}　${LINES[t.line].ja}`, `${n} 番線・${t.ja}`, jump(`track-${n}`), badge(t)); }
    el("h3", "", "立刻上車", list); row(list, "山手線　新宿 → 池袋", "抵達後接到原有的池袋站", [["上車", () => void goRide("yamanote-ikebukuro")]]); row(list, "中央線　新宿 → 東京", "抵達東京駅中央線月台", [["上車", () => void goRide("chuo-tokyo")]]);
    el("h3", "", "東京駅", list); for (const [id, a, b] of [["platform", "中央線月台", "1・2 番線"], ["hall", "丸の内ドーム", "丸の内口"], ["plaza", "丸の内駅前広場", "赤煉瓦駅舎"], ["b1", "地下街", "既有的 PLATEAU 測繪模型"]] as const) row(list, a, b, [["直接前往", () => void goTokyo(id), true]]);
  } else if (tab === "station") {
    el("h3", "", "出口與改札", list); for (const p of spots.slice(0, 6)) row(list, p.zh, "", jump(p.id)); el("h3", "", "月台", list); for (const t of [...TRACKS].sort((a, b) => a.no - b.no)) row(list, LINES[t.line].ja, `${t.ja}${t.dest ? "・可搭乘" : ""}`, jump(`track-${t.no}`), badge(t));
  } else if (tab === "stores") {
    const m = await import("./store.ts"), find = el("input", "find", "", list); find.placeholder = "找店名，例如 紀伊國屋"; find.setAttribute("aria-label", "搜尋店名"); const out = el("div", "", "", list);
    const all = () => { out.innerHTML = ""; for (const id of m.storeIds) { const f = m.floorsOf(id), d = spots.find(s => s.id === `door-${id}`)!; row(out, storeName(id), `${f[0]!.level}–${f[f.length - 1]!.level}・${f.reduce((s, r) => s + r.tenants.length, 0)} 個櫃位名稱${entranceNote(id)}`, [...(here ? [["帶路", () => guide(d.at, true)] as [string, () => void]] : []), ["進店", () => void goStore(id, f.some(r => r.level === "1F") ? "1F" : 0, "door"), true]]); } };
    find.oninput = () => { const s = find.value.trim().toLowerCase(); if (!s) return all(); out.innerHTML = ""; let n = 0; for (const id of m.storeIds) m.floorsOf(id).forEach((f, i) => { for (const t of f.tenants) if (n < 40 && `${t.ja} ${t.en ?? ""}`.toLowerCase().includes(s)) { n++; row(out, t.ja, `${storeName(id)} ${f.level}${entranceNote(id)}`, [["前往", () => void goStore(id, i, "lift").then(() => { const b = inside?.plan.booths.find(b => b.names.includes(t)); if (b) guide({ x: b.stand.x, y: 0, z: b.stand.z }, true); })]]); } }); if (!n) el("p", "note", "找不到這個店名。", out); }; all();
  } else if (tab === "floors" && inside) {
    const m = await import("./store.ts"), { id, index } = inside.plan, rows = m.floorsOf(id); el("h3", "", storeName(id), list); rows.map((f, i) => ({ f, i })).reverse().forEach(({ f, i }) => row(list, m.label(f), f.tenants.slice(0, 4).map(t => t.ja).join("、"), i === index ? [] : [["前往", () => { tone(CHIME.arrive, 0.04); void goStore(id, i, "lift"); }]], `<i style="background:#11181e">${f.level}</i>`, i === index));
    if (inside.plan.booths.some(b => b.names.length)) { el("h3", "", `這一層的店（${rows[index]!.level}）`, list); for (const b of inside.plan.booths) for (const t of b.names.slice(0, 6)) row(list, t.ja, t.category ?? "", [["帶路", () => guide({ x: b.stand.x, y: 0, z: b.stand.z }, true)]]); }
    row(list, "離開百貨", `回到街上${entranceNote(id)}`, [["離開", () => leaveStore(id)]]);
  } else el("div", "note", `<h3>操作</h3><p>WASD 或方向鍵走路，Shift 跑步，拖曳轉頭，E 互動，M 開地圖。手機用左下搖桿。</p><h3>哪些依據資料</h3><p>建築外形與高度、道路、11 間百貨的街道入口、各樓層的店名、7–16 番線的位置與間距，以及東京地下街模型。東口以東的車道是從建築之間的空隙推算的。</p><h3>哪些是示意</h3><p>新宿マルイ メン與タカシマヤ タイムズスクエア 南館的建築對應及入口位置為示意。JR 站內的隔間、樓梯、改札位置與裝修，1–6 番線的位置，百貨內的櫃位位置與裝潢，車窗外的風景，伊勢丹東南側資料未涵蓋處補上的街區，東京駅的月台、大廳、圓頂與立面。不能用來找路。</p><h3>資料來源</h3><p>国土交通省 Project PLATEAU 3D都市モデル（新宿区・渋谷区、中央区 2025年度）を加工，CC BY 4.0。樓層資訊取自各百貨公開的樓層介紹，未使用商標圖樣。</p>`, list);
  panel.classList.add("on"); (panel.querySelector("header button") as HTMLElement).focus({ preventScroll: true });
}
openButton.onclick = () => void showPanel(inside ? "floors" : tab);

// ---- Input ------------------------------------------------------------------------------------------------------
const keys = new Set<string>(), pad = { x: 0, y: 0 }; let options: Option[] = [];
addEventListener("keydown", e => { if ((e.target as HTMLElement).tagName === "INPUT") { if (e.key === "Escape") hidePanel(); return; } keys.add(e.code); if (e.code === "Escape") hidePanel(); if (e.repeat) return; if (e.code === "KeyE" && options[0] && !busy) options[0].run(); if (e.code === "KeyM") panel.classList.contains("on") ? hidePanel() : void showPanel(); if (e.code.startsWith("Arrow") && !panel.classList.contains("on")) e.preventDefault(); });
addEventListener("keyup", e => keys.delete(e.code)); addEventListener("blur", () => keys.clear());
let drag = -1, px = 0, py = 0; const canvas = stage.renderer.domElement;
canvas.addEventListener("pointerdown", e => { if (drag >= 0) return; drag = e.pointerId; px = e.clientX; py = e.clientY; canvas.setPointerCapture(e.pointerId); canvas.focus({ preventScroll: true }); });
canvas.addEventListener("pointermove", e => { if (e.pointerId !== drag) return; const k = e.pointerType === "touch" ? 0.0052 : 0.0034; me.yaw += (e.clientX - px) * k; me.pitch = Math.max(-1.25, Math.min(1.3, me.pitch + (e.clientY - py) * k)); px = e.clientX; py = e.clientY; });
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
    while (path.length && Math.hypot(path[0]!.x - me.x, path[0]!.z - me.z) < 0.35) path.shift();
    if (path.length) { const p = path[0]!, d = Math.hypot(p.x - me.x, p.z - me.z); if (auto) { const v = Math.min(d, 3.4 * dt), yaw = Math.atan2(-(p.x - me.x), -(p.z - me.z)), t = Math.atan2(Math.sin(yaw - me.yaw), Math.cos(yaw - me.yaw)); dx = ((p.x - me.x) / d) * v; dz = ((p.z - me.z) / d) * v; if (drag < 0) me.yaw += t * Math.min(1, dt * 3.5); me.pitch *= 1 - Math.min(1, dt * 2); bob += v; } drawGuide(); } else if (arrow.count) { arrow.count = 0; if (auto) say("到了。"); auto = false; }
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
  await buildShinjuku(); const go = q.get("at"), store = q.get("store"), ride = q.get("ride"), tokyo = q.get("tokyo");
  if (store) await goStore(store, q.get("floor") ?? "1F", "lift"); else if (ride) await goRide((ride === "ikebukuro" ? "yamanote-shinjuku" : ride) as RideId); else if (tokyo) await goTokyo(tokyo as TokyoSpot); else await goPlace(spots.some(s => s.id === go) ? go! : "east-plaza");
  await progress(1); stage.renderer.setAnimationLoop(frame); boot.classList.add("off"); canvas.focus({ preventScroll: true });
}
start().catch(e => { console.error(e); boot.querySelector("p")!.textContent = "場景載入失敗，請重新整理。"; });

/** Hook for checks and screenshots. */
Object.assign(window, { grand: { me, put: (x: number, y: number, z: number, yaw: number, pitch = 0) => put({ x, y, z, face: yaw }, pitch), at: (id: string) => goPlace(id), store: goStore, ride: goRide, tokyo: goTokyo, step, guide, say, stage, state: () => ({ world: world?.id, busy, zone: floor?.zone, floor: floor?.id, options: options.map(o => o.label), path: path.length, booths: inside?.plan.booths.length }), run: (i = 0) => options[i]?.run(), info: () => ({ calls: stage.renderer.info.render.calls, tris: stage.renderer.info.render.triangles, geo: stage.renderer.info.memory.geometries }), S, traffic: () => traffic, plan: () => inside?.plan, track: trackNo } });
