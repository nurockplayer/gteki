// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/** The ride itself: a real car interior with an invented, looping city outside. Stops are real; distances are compressed. */
import * as THREE from "three";
import { Faces, type Look } from "./city.ts";
import { outward } from "./street.ts";
import { Kit, lamp, material, seeded, text, type Draw } from "./kit.ts";
import { Frame, Nav } from "./nav.ts";
import { LINES, Y, cabDepth, doorOffsets, type LineId } from "./plan.ts";
import { POSE, People, type Person } from "./people.ts";
import { bench, movingSteps, vending } from "./station.ts";
import { buildTrain, lcd } from "./trains.ts";

export type RideId = "yamanote-ikebukuro" | "saikyo-ikebukuro" | "chuo-tokyo" | "chuo-shinjuku" | "yamanote-shinjuku";
interface Stop { ja: string; en: string; no: string }
const st = (ja: string, en: string, no: string): Stop => ({ ja, en, no });
const SJ = (c: string) => st("新宿", "Shinjuku", c), IK = (c: string) => st("池袋", "Ikebukuro", c);
const YAMANOTE = [SJ("JY17"), st("新大久保", "Shin-Ōkubo", "JY16"), st("高田馬場", "Takadanobaba", "JY15"), st("目白", "Mejiro", "JY14"), IK("JY13")];
const CHUO = [SJ("JC05"), st("四ツ谷", "Yotsuya", "JC04"), st("御茶ノ水", "Ochanomizu", "JC03"), st("神田", "Kanda", "JC02"), st("東京", "Tokyo", "JC01")];
export const RIDES: Record<RideId, { line: LineId; stops: Stop[]; ja: string; en: string }> = {
  "yamanote-ikebukuro": { line: "yamanote", stops: YAMANOTE, ja: "池袋・上野方面", en: "for Ikebukuro, Ueno" },
  "yamanote-shinjuku": { line: "yamanote", stops: [...YAMANOTE].reverse(), ja: "新宿・渋谷方面", en: "for Shinjuku, Shibuya" },
  "saikyo-ikebukuro": { line: "saikyo", stops: [SJ("JA11"), IK("JA12")], ja: "池袋・大宮方面", en: "for Ikebukuro, Ōmiya" },
  "chuo-tokyo": { line: "chuo", stops: CHUO, ja: "東京方面", en: "for Tokyo" },
  "chuo-shinjuku": { line: "chuo", stops: [...CHUO].reverse(), ja: "新宿・高尾方面", en: "for Shinjuku, Takao" },
};

const GAP = 420, RUN = 17, REST = 5, LOOP = 420;
export const nameplate = (s: Stop, color: string, prev?: Stop, next?: Stop): Draw => (g, w, h) => {
  g.fillStyle = "#fbfbf8"; g.fillRect(0, 0, w, h); g.fillStyle = color; g.fillRect(0, h * 0.66, w, h * 0.13);
  text(g, s.ja, w / 2, h * 0.3, h * 0.36, "#1a1f23", { align: "center", weight: 700 }); text(g, s.en, w / 2, h * 0.56, h * 0.12, "#1a1f23", { align: "center" }); g.strokeStyle = color; g.lineWidth = 16; g.strokeRect(60, h * 0.14, h * 0.3, h * 0.3); text(g, s.no, 60 + h * 0.15, h * 0.29, h * 0.1, "#1a1f23", { align: "center", weight: 800 });
  if (prev) text(g, prev.ja, 50, h * 0.9, h * 0.12, "#1a1f23"); if (next) text(g, `${next.ja} ▶`, w - 50, h * 0.9, h * 0.12, "#1a1f23", { align: "right" });
};

export class Ride {
  readonly group = new THREE.Group();
  readonly nav = new Nav();
  readonly frame = new Frame(0, 0, 0);
  readonly start = { x: -0.25, y: Y.train, z: 7.4, face: -0.16 };
  private readonly loops: THREE.Object3D[] = [];
  private readonly halts: THREE.Object3D[] = [];
  private readonly open: { value: number };
  readonly people: People;
  t = 0; done = false; speed = 0; leg = 0;
  get stops() { return RIDES[this.id].stops; }
  readonly total: number;
  constructor(readonly id: RideId, low: boolean) {
    const r = RIDES[id], line = LINES[r.line], n = r.stops.length; this.total = (n - 1) * RUN + (n - 2) * REST;
    const train = buildTrain(r.line, { line: r.line, ja: r.ja, en: r.en, side: -1 }, 3, undefined, lcd(line.color, `${line.ja}　${r.stops[n - 1]!.ja} 行`, r.stops.map(s => s.ja), 0));
    this.group.add(train.group); this.open = train.open;
    // Car floor, seats, gangways.
    const f = this.frame; this.nav.slab("car", "train", f, -1.4, 1.4, -29, 29, Y.train); this.nav.block(f, -1.4, 1.4, -29, 29, 0, 3);
    const crowd: Person[] = [], rnd = seeded(n * 31);
    for (const c of [-20, 0, 20]) {
      // The first and last cars lead: their doors differ and a cab takes the outer end.
      const end = Math.sign(c) as -1 | 0 | 1, cab = end ? cabDepth(r.line) : 0, tip = c + end * 9.75;
      const cuts = [-9.75 + (end < 0 ? cab : 0), ...doorOffsets(r.line, end).flatMap(d => [d - 0.65, d + 0.65]), 9.75 - (end > 0 ? cab : 0)];
      if (cab) this.nav.block(f, -1.4, 1.4, Math.min(tip, tip - end * cab), Math.max(tip, tip - end * cab), 0, 3);
      for (let i = 0; i < cuts.length; i += 2) { const a = c + cuts[i]!, b = c + cuts[i + 1]!; if (b - a < 1.5) continue; for (const s of [-1, 1]) { this.nav.block(f, s > 0 ? 0.98 : -1.4, s > 0 ? 1.4 : -0.98, a + 0.1, b - 0.1, 0, 2.6); for (let z = a + 0.5; z < b - 0.3; z += 0.5) if (rnd() < (low ? 0.35 : 0.6)) crowd.push({ x: s * 1.12, y: Y.train, z, ry: (s * Math.PI) / 2, pose: POSE.sit, speed: 1 }); } }
      for (const e of [-1, 1]) for (const s of [-1, 1]) this.nav.line(f, s * 0.5, c + e * 9.75, s * 1.4, c + e * 9.75, 0, 3);
      for (let i = 0; i < (low ? 3 : 7); i++) { const x = (i % 2 ? 1 : -1) * 0.62, z = c - 7 + i * 2.35; if (Math.abs(z - 5.4) < 2.4) continue; crowd.push({ x, y: Y.train, z, ry: x > 0 ? -Math.PI / 2 : Math.PI / 2, pose: i % 3 ? POSE.phone : POSE.stand, speed: 1 }); }
    }
    this.people = new People(crowd, low, n); this.group.add(this.people.group);
    // The loop outside: viaduct, tracks, poles, a dusk city, and the outer moat on the Chūō line.
    const k = new Kit("outside"), rough = material("plain", { rough: 0.95, local: true }), steel = material("metal", { metal: 0.7, rough: 0.4, local: true }), stone = material("plain", { rough: 0.9, local: true }), moat = r.line === "chuo", faces = new Faces(), tones = [0xb9b1a4, 0x8b969c, 0xa39a8e, 0xc9c6bf, 0x8e8a86, 0xa98f7c, 0xd3cbbb];
    k.box(rough, 0x5d5a55, 0, -0.32, 0, 24, 0.5, LOOP); for (const u of [0, 4.1, -4.1, 8.2]) for (const s of [-0.54, 0.54]) k.box(steel, 0x8d8379, u + s, 0.02, 0, 0.07, 0.14, LOOP);
    for (let z = -LOOP / 2; z < LOOP / 2; z += 0.75) for (const u of [0, 4.1, -4.1, 8.2]) k.box(rough, 0x8f8b84, u, -0.06, z, 2.3, 0.09, 0.24);
    for (const x of [-12, 12]) k.box(stone, 0xa9a69e, x, 0.35, 0, 0.3, 1.2, LOOP);
    for (let z = -LOOP / 2 + 20; z < LOOP / 2; z += 40) { for (const x of [-11, 11]) k.rod(steel, 0x7d868b, x, 3.4, z, 0.14, 7.6); k.box(steel, 0x7d868b, 0, 6.8, z, 22, 0.22, 0.22); }
    for (const u of [0, 4.1, -4.1, 8.2]) k.box(rough, 0x2b2f31, u, 5.4, 0, 0.025, 0.025, LOOP);
    if (moat) { k.box(material("plain", { rough: 0.06, metal: 0.2, local: true }), 0x2c4a4a, -34, -5.4, 0, 34, 0.2, LOOP); k.box(rough, 0x5e7344, -14.5, -3, 0, 5, 3.4, LOOP, 0, 0, 0.5); k.box(rough, 0x5e7344, -53, -3.4, 0, 8, 4, LOOP, 0, 0, -0.4); for (let i = 0; i < 70; i++) { const z = -LOOP / 2 + i * 6, x = i % 2 ? -55 : -15.5, s = 1 + rnd() * 0.5; k.rod(rough, 0x5b4636, x, -0.6, z, 0.16, 4 * s); for (let c = 0; c < 4; c++) k.put("leaf", rough, [0xb0893a, 0x6f7f3c, 0xc4a336][i % 3]!, x + Math.cos(c * 2) * 0.9, 1.6 * s + (c % 2), z + Math.sin(c * 2) * 0.9, 3.2 * s, 2.7 * s, 3.2 * s, c); } }
    for (const side of [-1, 1]) for (let row = 0; row < 4; row++) for (let z = -LOOP / 2; z < LOOP / 2 - 14;) {
      const w = 9 + rnd() * 13, d = 9 + rnd() * 10, x = side * ((moat && side < 0 ? 66 : 17) + row * 24 + rnd() * 5 + d / 2), h = 9 + rnd() * 16 + row * 7 + (rnd() > 0.93 ? 60 : 0), y = -6, ring = outward([[x - d / 2, z], [x + d / 2, z], [x + d / 2, z + w], [x - d / 2, z + w]]), seed = rnd(), look: Look = { color: tones[Math.floor(rnd() * tones.length)]!, p: [3.3, 2.1 + seed, 0.5 + seed * 0.2, 0.46], style: h > 45 ? 1 : seed < 0.6 ? 0 : 2, lit: 0.5, shop: 0 };
      ring.forEach((p, i) => faces.wall(p, ring[(i + 1) % 4]!, y, y + h, look, seed, y + h)); const v = ring.map(p => new THREE.Vector3(p[0], y + h, p[1])), uv = ring.map(p => [p[0], p[1]] as [number, number]), up = new THREE.Vector3(0, 1, 0); faces.tri([v[0]!, v[1]!, v[2]!], up, [uv[0]!, uv[1]!, uv[2]!], look, seed, 999); faces.tri([v[0]!, v[2]!, v[3]!], up, [uv[0]!, uv[2]!, uv[3]!], look, seed, 999); z += w + 1 + rnd() * 3;
    }
    const chunk = k.build(); const shell = faces.mesh(); chunk.add(shell); chunk.traverse(o => { if (o instanceof THREE.Mesh) o.castShadow = false; });
    const other = chunk.clone(); this.loops.push(chunk, other); this.group.add(chunk, other);
    r.stops.forEach((s, i) => { const h = this.halt(s, line.color, r.stops[i - 1], r.stops[i + 1]); this.halts.push(h); this.group.add(h); });
    movingSteps(); this.update(0);
  }
  private halt(s: Stop, color: string, prev?: Stop, next?: Stop): THREE.Object3D {
    const k = new Kit(`halt-${s.no}`), tile = material("tile", { rough: 0.35, local: true }), paint = material("plain", { rough: 0.5, local: true }), steel = material("metal", { metal: 0.7, rough: 0.4, local: true }), L = lamp(2.4), x = 5.95, len = 200;
    k.box(tile, 0xb9b6ae, x, Y.platform - 0.5, 0, 8.6, 1, len); k.box(paint, 0xe8bd1c, x - 3.5, Y.platform + 0.006, 0, 0.3, 0.012, len); k.box(paint, 0xeceae2, x - 4.22, Y.platform + 0.004, 0, 0.16, 0.012, len);
    k.box(paint, 0xdfe0da, x, Y.platform + 3.6, 0, 7.6, 0.12, len); k.box(paint, parseInt(color.slice(1), 16), x - 3.8, Y.platform + 3.5, 0, 0.06, 0.3, len);
    for (let z = -len / 2 + 6; z < len / 2; z += 12) { k.box(steel, 0xc3c8ca, x, Y.platform + 1.8, z, 0.3, 3.6, 0.3); for (const e of [-1.8, 1.8]) k.box(L, 0xfff6e6, x + e, Y.platform + 3.5, z + 3, 0.2, 0.05, 6); }
    for (let z = -84; z < 90; z += 28) { k.in(x + 1.2, Y.platform, z, -Math.PI / 2, () => { k.box(paint, 0x2a3136, 0, 1.75, -0.05, 3.3, 1.2, 0.1); for (const e of [-1.4, 1.4]) k.rod(steel, 0x596168, e, 0.6, -0.05, 0.04, 1.2); k.sign(0, 1.75, 0.006, 3.2, 1.1, 0, `np-${s.no}`, nameplate(s, color, prev, next), { density: 240 }); }); bench(k, x + 1.4, Y.platform, z + 9, -Math.PI / 2, 5); vending(k, x + 1.8, Y.platform, z + 14, -Math.PI / 2, z); }
    const people: Person[] = [], r = seeded(s.ja.charCodeAt(0)); for (let i = 0; i < 26; i++) people.push({ x: x - 2.2 + r() * 2.4, y: Y.platform, z: -48 + r() * 96, ry: Math.PI / 2 + (r() - 0.5), pose: r() > 0.5 ? POSE.stand : POSE.phone, speed: 1 });
    const g = k.build(); g.add(new People(people, true, 4).group); return g;
  }
  /** Distance covered at time t: ease away, cruise, ease in; rest at each stop. */
  private at(t: number): { s: number; leg: number; rest: number } {
    const n = this.stops.length - 1, cycle = RUN + REST, leg = Math.min(n - 1, Math.floor(t / cycle)), p = Math.min(1, (t - leg * cycle) / RUN), e = p < 0.3 ? (p * p) / 0.42 : p > 0.7 ? 1 - ((1 - p) * (1 - p)) / 0.42 : 0.3 * 0.3 / 0.42 + ((p - 0.3) * 0.6) / 0.42;
    return { s: (leg + e) * GAP, leg, rest: p >= 1 ? t - leg * cycle - RUN : -1 };
  }
  update(dt: number) {
    const before = this.at(this.t).s; this.t = Math.min(this.total, this.t + dt); const { s, leg, rest } = this.at(this.t); this.speed = dt ? (s - before) / dt : 0; this.leg = leg; this.done = this.t >= this.total;
    this.people.update(dt); const m = s % LOOP; this.loops[0]!.position.z = m; this.loops[1]!.position.z = m - LOOP;
    this.halts.forEach((h, i) => { h.position.z = s - i * GAP; h.visible = Math.abs(h.position.z) < 330; });
    this.open.value = rest < 0 ? 0 : Math.min(1, Math.max(0, rest - 0.5)) * Math.min(1, Math.max(0, REST - 0.4 - rest));
  }
  get next() { return this.stops[Math.min(this.stops.length - 1, this.leg + 1)]!; }
  skip() { this.t = Math.max(this.t, this.total - 4.5); }
}
