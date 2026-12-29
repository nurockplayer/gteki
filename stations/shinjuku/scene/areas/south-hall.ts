import * as THREE from "three";
import { clock, type Draw, type Kit, lamp, material, text } from "../../../../apps/web/src/grand/kit.ts";
import type { Nav, Spot } from "../../../../apps/web/src/grand/nav.ts";
import { GATES, HALL, S, Y } from "../../../../apps/web/src/grand/plan.ts";
import { type Person, People, POSE, route } from "../../../../apps/web/src/grand/people.ts";
import { gateMachines, hang, jr, staffedWindow, vending } from "../../../../apps/web/src/grand/station.ts";
import { advert } from "../../../../apps/web/src/grand/trains.ts";

// The hall in front of the JR south gate, in the station plan's frame: +w leads out to the street, +u to the right of
// someone walking in. Which things stand here follows photos of the real gate; how many, how large and where is
// illustrative.

/** The line of the building's front across the hall. */
const SKEW = 0.1227;
export const front = (u: number) => 159.7 + (42.5 - u) * SKEW;
/** The floor goes on behind the gates up to here. The rest of the concourse is not part of this area. */
export const PAID = 106;
const GATE = { u0: 12, u1: 34, w: GATES[2].w, office: 36.6 };
/** Lanes shut by their flaps: those beside a machine with a red lamp. */
const SHUT = [14, 19, 24, 29];
const spot = (u: number, w: number): Spot => { const [x, z] = S.to(u, w); return { x, y: Y.south, z }; };

type Row = Parameters<typeof jr>[0][number] & { /** Where the row sends people, a place id or a spot; null when it is not open here, which the row then says. */ to: Spot | "west-plaza" | null };
/** A hanging board. `front` faces people who walk in, `back` those who walk out. */
interface Board { u: number; w: number; front: Row[]; back: Row[] }
const TO_GATE: Row = { ja: "JR線 南改札", en: "JR Lines · South Gate", tag: "JR", color: "#39883c", arrow: "↑", to: spot(25, 113) };
const PLATFORMS: Row = { ja: "のりば 1–16（準備中）", en: "Platforms 1–16 · not open in this preview", tag: "JR", color: "#39883c", to: null };
const STREET: Row = { ja: "南口・甲州街道", en: "South Exit · Kōshū-kaidō", exit: true, arrow: "↑", to: spot(25, 172) };
const WEST: Row = { ja: "西口方面", en: "West Exit side", exit: true, arrow: "→", to: "west-plaza" };
export const BOARDS: Board[] = [
  { u: 25, w: 154, front: [TO_GATE], back: [STREET, WEST] },
  { u: 16, w: 138, front: [TO_GATE, PLATFORMS], back: [STREET] },
  { u: 34, w: 138, front: [TO_GATE, PLATFORMS], back: [STREET] },
];

/** Floor and walls of the hall, and what stands in the walker's way. */
export function hallGround(nav: Nav): void {
  const y = Y.south, { u0, u1 } = HALL, { w } = GATE;
  nav.slab("south-hall", "street", S, u0, u1, PAID, HALL.w1, y);
  nav.line(S, u0, PAID, u1, PAID, y, Y.southCeil);
  for (const u of [u0, u1]) nav.line(S, u, PAID, u, front(u), y, Y.southCeil);
  for (let u = GATE.u0 + 0.5; u < GATE.u1; u++) nav.block(S, u - 0.11, u + 0.11, w - 0.95, w + 0.95, y, y + 1.1);
  for (const u of SHUT) nav.line(S, u - 0.4, w, u + 0.4, w, y, y + 1.1);
  nav.line(S, u0, w, GATE.u0 + 0.5, w, y, y + 1.1);
  nav.line(S, GATE.u1 - 0.5, w, u1, w, y, y + 1.1);
  nav.block(S, GATE.office - 1.35, GATE.office + 1.35, w - 0.95, w + 0.95, y, y + 2.6);
  nav.block(S, 34.05, 34.75, w - 0.35, w + 0.35, y, Y.southCeil);
  nav.block(S, u0, u0 + 0.75, 141.4, 144.8, y, y + 1.9);
}

const label = (ja: string, en: string): Draw => (g, w, h) => {
  g.fillStyle = "#2f8f3a"; g.fillRect(0, 0, w, h);
  g.fillStyle = "#e9f3e6"; for (const y of [0.08, 0.89]) g.fillRect(0, h * y, w, h * 0.03);
  if (!ja) return;
  text(g, ja, w / 2, h * 0.42, h * 0.46, "#fff", { align: "center", weight: 800 }); text(g, en, w / 2, h * 0.76, h * 0.17, "#fff", { align: "center" });
};

/** The gate line across the hall: machines, rails, the office window and the long curved sign above. */
function gates(kit: Kit): void {
  const y = Y.south, { w } = GATE, steel = material("metal", { metal: 0.8, rough: 0.36 }), dark = material("plain", { rough: 0.5 }), paint = material("plain", { rough: 0.55 });
  gateMachines(kit, GATE.u0, GATE.u1, y, w, 0x6fb23c);
  for (const u of SHUT) for (const s of [-1, 1]) kit.box(paint, 0xd8583a, u + s * 0.2, y + 0.72, w, 0.36, 0.34, 0.04);
  for (const [a, b] of [[HALL.u0, GATE.u0 + 0.38], [GATE.u1 - 0.38, 34.06], [34.74, GATE.office - 1.3], [GATE.office + 1.3, HALL.u1]] as const) {
    for (const h of [0.55, 1.05]) kit.rod(steel, 0xb4babd, (a + b) / 2, y + h, w, 0.025, b - a, 0, Math.PI / 2);
    for (let i = 0, n = Math.ceil((b - a) / 1.2); i <= n; i++) kit.rod(steel, 0xb4babd, a + 0.05 + (b - a - 0.1) * i / n, y + 0.52, w, 0.022, 1.04);
  }
  staffedWindow(kit, GATE.office, y, w);
  kit.box(dark, 0x171c20, GATE.office, y + 2.91, w + 0.8, 2.6, 0.56, 0.14);
  kit.sign(GATE.office, y + 2.91, w + 0.876, 2.5, 0.48, 0, "office", jr([{ ja: "ご案内", en: "Information" }]));
  // The round column where the row of machines ends.
  kit.rod(paint, 0xf0f0ea, 34.4, (y + Y.southCeil) / 2, w, 0.34, Y.southCeil - y);
  kit.rod(paint, 0x2f8f3a, 34.4, y + 2.2, w, 0.35, 0.5);
  kit.box(dark, 0x171c20, 34.4, y + 1.6, w + 0.36, 0.5, 0.62, 0.05);
  kit.sign(34.4, y + 1.6, w + 0.391, 0.46, 0.58, 0, "south-gate-plate", (g, W, h) => { g.fillStyle = "#fff"; g.fillRect(0, 0, W, h); text(g, "南改札", W / 2, h * 0.42, 270, "#1c5e27", { align: "center", weight: 800 }); text(g, "South Gate", W / 2, h * 0.72, 150, "#1c5e27", { align: "center" }); });
  // The sign above bends towards the street, in straight pieces with a white joint between them.
  const n = 5, joint = (i: number): [number, number] => { const u = 10 + (24 * i) / n; return [u, w + 1.3 + 1.2 * (1 - ((u - 22) / 12) ** 2)]; };
  const turn = (i: number) => { const [a, b] = [joint(i), joint(i + 1)]; return -Math.atan2(b[1] - a[1], b[0] - a[0]); };
  for (let i = 0; i < n; i++) {
    const [a, b] = [joint(i), joint(i + 1)], length = Math.sqrt((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2) - 0.1;
    kit.in((a[0] + b[0]) / 2, y + 3.15, (a[1] + b[1]) / 2, turn(i), () => {
      kit.box(paint, 0x2f8f3a, 0, 0, 0, length, 0.9, 0.26);
      kit.sign(0, 0, 0.136, length, 0.9, 0, i === 2 ? "fascia-name" : "fascia", i === 2 ? label("新宿駅 南改札", "Shinjuku Station · South Gate") : label("", ""));
      for (const s of [-1, 1]) kit.rod(steel, 0x596168, s * length * 0.3, 0.75, 0, 0.02, 0.6);
    });
  }
  for (let i = 0; i <= n; i++) { const [u, z] = joint(i); kit.box(paint, 0xf4f5f1, u, y + 3.15, z, 0.14, 0.96, 0.34, (turn(Math.max(0, i - 1)) + turn(Math.min(n - 1, i))) / 2); }
}

/** The hall through the station building: floor, ceiling, sides, the framed opening in the building's front, and the gate. */
export function hall(kit: Kit): void {
  const stone = material("granite", { rough: 0.6 }), panel = material("panel", { rough: 0.45 }), wood = material("wood", { rough: 0.55 }), light = lamp(2.4), dark = material("plain", { rough: 0.5 });
  const { u0, u1 } = HALL, y = Y.south, top = Y.southCeil;
  kit.in(S.x, 0, S.z, S.angle, () => {
    // A darker band under the gates.
    kit.span(stone, 0x5c5d5c, u0, u1, y - 0.35, y, PAID, 120.6);
    kit.span(stone, 0xaaa79f, u0, u1, y - 0.35, y, 120.6, HALL.w1);
    // The front runs askew: the ceiling follows it in strips that end behind the frame's head.
    for (let u = u0; u < u1; u += 2) kit.span(wood, 0xb48c62, u, u + 2, top, top + 0.3, PAID, front(u + 1));
    kit.span(panel, 0xe6e2d8, u0, u1, y, top, PAID - 0.2, PAID);
    for (const u of [u0 - 0.2, u1]) kit.span(panel, 0xe6e2d8, u, u + 0.2, y, top, PAID, front(u));
    for (let u = u0 + 3; u < u1; u += 6) for (let w = PAID + 3; w < front(u) - 1; w += 4) kit.box(light, 0xfff7ea, u, top - 0.02, w, 3.2, 0.03, 0.24);
    const middle = (u0 + u1) / 2, turn = Math.atan(SKEW), half = (u1 - u0) / 2 / Math.cos(turn);
    kit.in(middle, 0, front(middle), turn, () => {
      kit.span(panel, 0x55524d, -half - 0.6, half + 0.6, top, top + 0.7, -0.6, 0.25);
      for (const x of [-half - 0.6, half]) kit.span(panel, 0x55524d, x, x + 0.6, y - 0.35, top, -0.6, 0.25);
      kit.box(dark, 0x171c20, 0, top + 0.5, 0.33, 12.2, 1.2, 0.14);
      kit.sign(0, top + 0.5, 0.406, 12, 1.05, 0, "station-name", jr([{ ja: "新宿駅 南口", en: "Shinjuku Station · South Exit", tag: "JR", color: "#39883c" }]));
    });
    gates(kit);
    for (const [i, b] of BOARDS.entries()) hang(kit, b.u, y + 3.3, b.w, b.front.length + b.back.length > 2 ? 7.2 : 4.6, 0.9, 0, `hall-in-${i}`, jr(b.front), top, { key: `hall-out-${i}`, draw: jr(b.back) });
    // The end of the walk behind the gates says so.
    kit.box(dark, 0x171c20, 25, y + 2.1, PAID + 0.05, 10.2, 1.3, 0.1);
    kit.sign(25, y + 2.1, PAID + 0.106, 10, 1.1, 0, "hall-end", jr([PLATFORMS]));
    for (let i = 0; i < 10; i++) {
      const right = i % 2 === 1, u = right ? u1 : u0, w = 111 + i * 4.6 + (i > 1 ? 4 : 0), s = right ? -1 : 1;
      if (!right && w > 139 && w < 147) continue; // The vending machines.
      kit.box(dark, 0x2a3136, u + s * 0.04, y + 1.75, w, 0.08, 1.7, 3.1);
      kit.sign(u + s * 0.086, y + 1.75, w, 2.96, 1.56, s * Math.PI / 2, `ad-${i % 8}`, advert(i));
    }
    for (let i = 0; i < 3; i++) vending(kit, u0 + 0.37, y, 142 + i * 1.1, Math.PI / 2, i);
  });
}

/** Standing beside the walls and at the office, and walking in and out through open lanes, clear of the way through the middle. */
export function crowd(): Person[] {
  const facing = (du: number, dw: number) => { const [ax, az] = S.to(0, 0), [bx, bz] = S.to(du, dw); return Math.atan2(ax - bx, az - bz); };
  const standing = ([
    [11, 128, 1, 0.3], [12.2, 128.6, -1, -0.4, POSE.phone], [38.4, 131, -1, 0.4, POSE.phone], [39.4, 146, -1, 0], [38.6, 147.1, 0.6, -1],
    [9.6, 143.1, -1, 0], [36.8, 119.4, 0, -1], [37.8, 109.5, -0.5, 1, POSE.phone],
  ] as [number, number, number, number, number?][]).map(([u, w, du, dw, pose]): Person => ({ ...spot(u, w), ry: facing(du, dw), pose: pose ?? POSE.stand, speed: 0 }));
  const loops = [[16, 18, 150, 1.25], [31, 33, 152, 1.15]].map(([a, b, w, speed]) => ({ path: route([spot(a!, w!), spot(a!, 109), spot(b!, 109), spot(b!, w!), spot(a!, w!)]), speed: speed! }));
  // One pace for each loop, so that nobody walks through the one ahead.
  const walking = loops.flatMap(({ path, speed }) => [0.02, 0.24, 0.55, 0.79].map((s): Person => ({ ...path.pts[0]!, ry: 0, pose: POSE.walk, speed, path, s: s * path.total })));
  return [...standing, ...walking];
}

/** What moves while the hall is near. `below` are the places under it: the Explorer keeps a selected one marked on every floor, which here shows through the floor. */
export function life(low: boolean, below: ReadonlySet<string>, dress: (o: THREE.Object3D) => void) {
  const people = new People(crowd(), low);
  let gone = false;
  people.ready.then(() => { if (gone) people.dispose(); else dress(people.group); }).catch(error => console.warn("[gteki] no people in the south hall", error));
  const mark = (inside: boolean) => {
    for (const label of document.querySelectorAll<HTMLElement>(inside ? ".poi-label.selected" : ".poi-label.under-hall")) label.classList.toggle("under-hall", inside && below.has(label.dataset.poi ?? ""));
  };
  return {
    group: people.group,
    update(dt: number, { position: p }: THREE.Camera) {
      const [u, w] = S.from(p.x, p.z);
      mark(p.y > Y.south && p.y < Y.southCeil + 2 && u > HALL.u0 - 1 && u < HALL.u1 + 1 && w > PAID - 1 && w < HALL.w1 + 12);
      people.group.visible = Math.abs(u - 25) < 90 && w > 40 && w < 240;
      if (!people.group.visible) return;
      clock.value += dt;
      people.update(dt);
    },
    dispose() { gone = true; mark(false); },
  };
}
