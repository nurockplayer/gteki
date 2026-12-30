import * as THREE from "three";
import { clock, type Kit, lamp, material } from "../../../../apps/web/src/grand/kit.ts";
import type { Nav, Spot } from "../../../../apps/web/src/grand/nav.ts";
import { EXPLORER_SOUTH, GATES, HALL, SOUTH_FRONT, Y } from "../../../../apps/web/src/grand/plan.ts";
import { type Person, People, POSE, route } from "../../../../apps/web/src/grand/people.ts";
import { hang, jr } from "../../../../apps/web/src/grand/station.ts";


// The hall in front of the JR south gate, in the hall's own frame at the Explorer's recorded place (EXPLORER_SOUTH):
// +w leads out to the street, +u to the right of someone walking in. The hall's floor, ceiling, side walls and the
// gates are the live hall's own (grand/southWalk.ts); this area adds the askew front in the building's wall and its
// boards, and nothing behind the gates. Which things stand here follows photos of the real gate; how many, how large
// and where is illustrative.

/** The line of the building's front across the hall, askew along the wall. */
const SKEW = 0.1227;
export const front = (u: number) => SOUTH_FRONT(u);
/** The floor goes on behind the gates up to here; the paid area beyond stays in the live hall, not in this area. */
export const PAID = 106;
const GATE = { u0: 12, u1: 34, w: GATES[2].w, office: 36.6 };
const spot = (u: number, w: number): Spot => { const [x, z] = EXPLORER_SOUTH.frame.to(u, w); return { x, y: Y.south, z }; };

type Row = Parameters<typeof jr>[0][number] & { /** Where the row sends people, a place id or a spot; null when it is not open here, which the row then says. */ to: Spot | "west-plaza" | null };
/** A hanging board. `front` faces people who walk in, `back` those who walk out. */
interface Board { u: number; w: number; front: Row[]; back: Row[] }
const TO_GATE: Row = { ja: "JR線 南改札・のりば 14・15", en: "JR Lines · South Gate · Platforms 14 · 15", tag: "JR", color: "#39883c", arrow: "↑", to: spot(25, 113) };
const STREET: Row = { ja: "南口・甲州街道", en: "South Exit · Kōshū-kaidō", exit: true, arrow: "↑", to: spot(25, 172) };
const WEST: Row = { ja: "西口方面", en: "West Exit side", exit: true, arrow: "→", to: "west-plaza" };
export const BOARDS: Board[] = [
  { u: 25, w: 154, front: [TO_GATE], back: [STREET, WEST] },
  { u: 16, w: 138, front: [TO_GATE], back: [STREET] },
  { u: 34, w: 138, front: [TO_GATE], back: [STREET] },
];

/** The wedge the hall takes in front of its old front line, out to the askew front in the building's wall, and what stops a walker on the street before the hall takes them in. */
export function hallGround(nav: Nav): void {
  const y = Y.south, { u0, u1 } = HALL;
  nav.floor({ id: "south-front", zone: "street", poly: [EXPLORER_SOUTH.frame.to(u0, 152), EXPLORER_SOUTH.frame.to(u0, front(u0) + 4), EXPLORER_SOUTH.frame.to(u1, front(u1) + 4), EXPLORER_SOUTH.frame.to(u1, 152)], a: 0, b: 0, c: y });
  for (const u of [u0, u1]) nav.line(EXPLORER_SOUTH.frame, u, 152, u, front(u), y, Y.southCeil);
  // The gate row stays with the hall; a walker here stops at the line until the hall takes them in.
  nav.line(EXPLORER_SOUTH.frame, u0, GATE.w, u1, GATE.w, y, y + 1.1);
}

/** The askew front the hall takes in the building's wall: its frame and name sign, and the boards hanging in the hall. */
export function hall(kit: Kit): void {
  const panel = material("panel", { rough: 0.45 }), light = lamp(2.4), dark = material("plain", { rough: 0.5 });
  const F = EXPLORER_SOUTH.frame, { u0, u1 } = HALL, y = Y.south, top = Y.southCeil;
  kit.in(F.x, 0, F.z, F.angle, () => {
    // Lights in the wedge beyond the live hall's own ceiling.
    for (let u = u0 + 3; u < u1; u += 6) for (let w = 153; w < front(u) - 1; w += 4) kit.box(light, 0xfff7ea, u, top - 0.02, w, 3.2, 0.03, 0.24);
    for (const u of [u0, u1]) kit.span(panel, 0xe6e2d8, u - 0.1, u + 0.1, y, top, 153, front(u));
    const middle = (u0 + u1) / 2, turn = Math.atan(SKEW), half = (u1 - u0) / 2 / Math.cos(turn);
    kit.in(middle, 0, front(middle), turn, () => {
      kit.span(panel, 0x55524d, -half - 0.6, half + 0.6, top, top + 0.7, -0.6, 0.25);
      for (const x of [-half - 0.6, half]) kit.span(panel, 0x55524d, x, x + 0.6, y - 0.35, top, -0.6, 0.25);
      kit.box(dark, 0x171c20, 0, top + 0.5, 0.33, 12.2, 1.2, 0.14);
      kit.sign(0, top + 0.5, 0.406, 12, 1.05, 0, "station-name", jr([{ ja: "新宿駅 南口", en: "Shinjuku Station · South Exit", tag: "JR", color: "#39883c" }]));
    });
    for (const [i, b] of BOARDS.entries()) hang(kit, b.u, y + 3.3, b.w, b.front.length + b.back.length > 2 ? 7.2 : 4.6, 0.9, 0, `hall-in-${i}`, jr(b.front), top, { key: `hall-out-${i}`, draw: jr(b.back) });
  });
}

/** Standing beside the walls and at the office, and walking in and out through open lanes, clear of the way through the middle. */
export function crowd(): Person[] {
  const F = EXPLORER_SOUTH.frame;
  const facing = (du: number, dw: number) => { const [ax, az] = F.to(0, 0), [bx, bz] = F.to(du, dw); return Math.atan2(ax - bx, az - bz); };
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
      const [u, w] = EXPLORER_SOUTH.frame.from(p.x, p.z);
      mark(p.y > Y.south && p.y < Y.southCeil + 2 && u > HALL.u0 - 1 && u < HALL.u1 + 1 && w > PAID - 1 && w < HALL.w1 + 12);
      people.group.visible = Math.abs(u - 25) < 90 && w > 40 && w < 240;
      if (!people.group.visible) return;
      clock.value += dt;
      people.update(dt);
    },
    dispose() { gone = true; mark(false); },
  };
}
