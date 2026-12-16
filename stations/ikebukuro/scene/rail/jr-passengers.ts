import type { SceneContext, SpawnPoint, StationScene } from "@gteki/scene-api";
import type { Edge, Node } from "@gteki/schema";
import type { Camera, Group, Vector3, WebGLRenderer } from "three";
import { contactShadow } from "../../../../apps/web/src/explorer/contactShadow.ts";
import { CAT_NPC_FADE } from "../../../../apps/web/src/explorer/followCamera.ts";
import { buildCrowd } from "../crowd.ts";
import { currentTimeBand } from "../time-band.ts";

/**
 * Riders on the JR preview islands (2026-12-16 JST). Art direction only: no passenger counts, timetable, door
 * positions or boarding. They load and unload with the JR chunk and use the station's own procedural commuters
 * (crowd.ts dressing, one instanced draw, no collision). With a DOM canvas and a renderer they add one instanced
 * blob contact shadow, under each rider only while their feet are on their island deck's flat height.
 *
 * Everyone stands on the island deck jr.ts builds, behind its tactile strip, clear of the stair and escalator wells
 * and their landings, the column line, the 1F walk links and the platform arrival points. Waiting riders never move
 * (dressing speed 0, so their feet stay planted and only the crowd's idle sway, breath and head checks play).
 * Pacing riders walk a fixed loop at one constant speed and turn on semicircles, so their gait always matches their
 * ground speed: they never stop, and so never step in place. Positions are a pure function of time.
 */

type XY = [number, number];

/** One island deck in station ENU metres, as jr.ts lays it out. */
export interface RiderIsland {
  id: string;
  left: number;
  right: number;
  south: number;
  north: number;
  floor: number;
  columnX: number;
  columnYs: readonly number[];
  /** Flights through this deck: `low` is the y where the flight's lower end is, `high` the y of its deck landing. */
  wells: readonly { x: number; width: number; low: number; high: number }[];
  /** The Yamanote kit island: its own tactile line, fence and platform doors, so no one waits at either face. */
  kit: boolean;
}

/** Route lines and points on the island floor to keep clear. */
export interface RiderGuards {
  walks: readonly [XY, XY][];
  points: readonly XY[];
}

export interface RiderLoop {
  /** Loop centre line. */
  x: number;
  /** Straight run from `ya` to `yb`, turning on semicircles of radius `r` beyond each end. */
  ya: number;
  yb: number;
  r: number;
  /** Side of the centre line the northbound run is on. */
  hand: 1 | -1;
}

export type JrRider =
  | { island: string; kind: "standing"; x: number; y: number; z: number; face: XY }
  | { island: string; kind: "walking"; z: number; loop: RiderLoop; speed: number; offset: number };

/** Clearances in metres, from a rider's centre (bodies are about 0.25 m in radius). */
export const RIDER = {
  /** From the deck edge: behind the bare islands' tactile band (0.25–0.585 m) with a body and a step to spare. */
  edge: 1.25,
  /** From the deck edge on the kit island (tactile line to 0.94 m, platform doors at the edge). */
  kitEdge: 2.4,
  walkerEdge: 1.9,
  /** From the 1F walk links (the routes to the stairs, lifts and platform arrivals). */
  corridor: 1.2,
  walkerCorridor: 1,
  /** From a stair or escalator opening, and from the landing apron past its top. */
  well: 0.8,
  apron: 3.2,
  landing: 0.5,
  column: 0.75,
  /** From platform arrival points and spawn points. */
  target: 3,
  /** From each island end, where the end stairs, escalators and lifts land. */
  ends: 4,
  /** Between people of different groups, and from a pacing loop's path. */
  groupGap: 1.6,
  walkerGap: 0.9,
  /** Loop centre offsets from the island's middle tried for pacing riders. */
  lanes: [2.2, 2.5, 2.8, 3.1],
  turn: [0.45, 0.6],
  loop: [10, 22],
  speed: [0.95, 1.25],
  groups: { bare: 3, kit: 1 },
  gap: [7, 14],
  /** Per island, so no island's riders depend on another's. */
  perIsland: 11,
} as const;

/** Hidden when the cat comes this close (horizontal metres), as the station's staged people are. */
const CAT_CLEAR_M = 1;
/** The cat's body centre above its feet, for the crowd's camera-to-focus line. */
const CAT_FOCUS_M = 0.3;
/** Beyond this distance from the islands, past the fog, the riders are neither drawn nor updated. */
const VIEW_M = 160;
/** The concourse crowd's blob footprint, a little lighter on the open island decks. */
const RIDER_CONTACT ={ radiusM: 0.44, opacity: 0.3 } as const;
/** The floor whose render elevation is the island deck top in jr.ts. */
const RIDER_DECK_FLOOR = "jr-1f";

/**
 * The riders' contact shadow, as the concourse crowd's (scene.ts), only with a DOM canvas and a renderer; headless
 * hosts have neither. The crowd owns and disposes it.
 */
function riderContactShadow(renderer: WebGLRenderer | undefined) {
  if (typeof document === "undefined" || !renderer) return undefined;
  try {
    return contactShadow(RIDER_CONTACT.radiusM, RIDER_CONTACT.opacity);
  } catch {
    return undefined;
  }
}

function random(text: string) {
  let seed = 0x811c9dc5;
  for (const c of text) seed = Math.imul(seed ^ c.charCodeAt(0), 0x01000193);
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rectGap = (x: number, y: number, x0: number, x1: number, y0: number, y1: number) =>
  Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(y0 - y, 0, y - y1));

export function segmentGap(x: number, y: number, [ax, ay]: XY, [bx, by]: XY) {
  const dx = bx - ax, dy = by - ay, length = dx * dx + dy * dy;
  const t = length > 0 ? Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / length)) : 0;
  return Math.hypot(x - ax - t * dx, y - ay - t * dy);
}

/** Each flight's deck opening, clamped to the island as jr.ts clamps its slabs, and the apron past its landing. */
export function islandOpenings(island: RiderIsland) {
  return island.wells.map(({ x, width, low, high }) => {
    const x0 = x - width / 2, x1 = x + width / 2, far = high + Math.sign(high - low) * RIDER.apron;
    return {
      well: { x0, x1, y0: Math.max(island.south, Math.min(low, high)), y1: Math.min(island.north, Math.max(low, high)) },
      apron: { x0, x1, y0: Math.min(high, far), y1: Math.max(high, far) },
    };
  });
}

/** The 1F walk links of the lane's own edges and the arrival, spawn and lift points on that floor. */
export function riderGuards(edges: readonly Edge[], nodes: readonly Node[], spawns: readonly SpawnPoint[], floor: number, floorId: string): RiderGuards {
  const on = (z: number | null | undefined) => z !== null && z !== undefined && Math.abs(z - floor) < 0.01;
  const walks = edges.filter(edge => edge.mode === "walk" || edge.mode === "gate").flatMap(edge =>
    edge.geometry.slice(1).flatMap((b, k) => {
      const a = edge.geometry[k]!;
      return on(a.z) && on(b.z) ? [[[a.x, a.y], [b.x, b.y]] as [XY, XY]] : [];
    }));
  const points: XY[] = [
    ...nodes.filter(node => node.kind === "platform" && node.floorId === floorId).map(node => [node.position.x, node.position.y] as XY),
    ...spawns.filter(spawn => Math.abs(spawn.z - floor) < 0.5).map(spawn => [spawn.x, spawn.y] as XY),
    ...edges.filter(edge => edge.mode === "elevator").flatMap(edge => edge.geometry.filter(p => on(p.z)).map(p => [p.x, p.y] as XY)),
  ];
  return { walks, points };
}

function placeable(island: RiderIsland, guards: RiderGuards, edge: number, walk: number) {
  const openings = islandOpenings(island);
  return (x: number, y: number) => {
    if (x < island.left + edge || x > island.right - edge) return false;
    if (y < island.south + RIDER.ends || y > island.north - RIDER.ends) return false;
    for (const { well, apron } of openings) {
      if (rectGap(x, y, well.x0, well.x1, well.y0, well.y1) < RIDER.well) return false;
      if (rectGap(x, y, apron.x0, apron.x1, apron.y0, apron.y1) < RIDER.landing) return false;
    }
    if (island.columnYs.some(cy => Math.hypot(x - island.columnX, y - cy) < RIDER.column)) return false;
    if (guards.walks.some(([a, b]) => segmentGap(x, y, a, b) < walk)) return false;
    return !guards.points.some(([px, py]) => Math.hypot(x - px, y - py) < RIDER.target);
  };
}

export const loopLength = ({ ya, yb, r }: RiderLoop) => 2 * (yb - ya) + 2 * Math.PI * r;

/** Feet (ENU) and unit heading of a rider at `time` seconds. */
export function riderAt(rider: JrRider, time: number, out = { x: 0, y: 0, dx: 0, dy: 1 }) {
  if (rider.kind === "standing") {
    out.x = rider.x;
    out.y = rider.y;
    [out.dx, out.dy] = rider.face;
    return out;
  }
  const { x, ya, yb, r, hand } = rider.loop;
  const run = yb - ya, turn = Math.PI * r, lap = 2 * (run + turn);
  let s = (rider.offset + time * rider.speed) % lap;
  if (s < 0) s += lap;
  if (s < run) {
    out.x = x + hand * r; out.y = ya + s; out.dx = 0; out.dy = 1;
  } else if ((s -= run) < turn) {
    const a = s / r;
    out.x = x + hand * r * Math.cos(a); out.y = yb + r * Math.sin(a); out.dx = -hand * Math.sin(a); out.dy = Math.cos(a);
  } else if ((s -= turn) < run) {
    out.x = x - hand * r; out.y = yb - s; out.dx = 0; out.dy = -1;
  } else {
    const a = (s - run) / r;
    out.x = x - hand * r * Math.cos(a); out.y = ya - r * Math.sin(a); out.dx = hand * Math.sin(a); out.dy = -Math.cos(a);
  }
  return out;
}

/** `face` turned by `angle` toward `toward`. */
function turnToward([dx, dy]: XY, angle: number, [tx, ty]: XY): XY {
  const c = Math.cos(angle), s = Math.sin(angle);
  const a: XY = [dx * c - dy * s, dx * s + dy * c], b: XY = [dx * c + dy * s, -dx * s + dy * c];
  return a[0] * tx + a[1] * ty >= b[0] * tx + b[1] * ty ? a : b;
}

type Kind = "single" | "pair" | "talk" | "back";

/** A small group at `y` along one face. `side` is -1 for the west face, 1 for the east; `track` points over the edge. */
function group(kind: Kind, edge: number, side: -1 | 1, y: number, kit: boolean, rand: () => number) {
  const at = (depth: number) => edge - side * depth;
  const track: XY = [side, 0];
  const along: XY = [0, rand() < 0.5 ? 1 : -1];
  const back = kit ? RIDER.kitEdge + 0.1 : 2.3;
  if (kind === "single") {
    const d = 1.3 + 0.5 * rand();
    return [{ x: at(d), y, face: turnToward(track, 0.25 * rand(), along) }];
  }
  if (kind === "pair") {
    const d = 1.3 + 0.4 * rand();
    return [
      { x: at(d), y, face: turnToward(track, 0.12, [0, 1]) },
      { x: at(d + 0.08), y: y + 0.66, face: turnToward(track, 0.12, [0, -1]) },
    ];
  }
  if (kind === "talk") {
    const d = (kit ? back : 2) + 0.5 * rand();
    return [
      { x: at(d), y, face: turnToward([0, 1], 0.35, track) },
      { x: at(d + 0.15), y: y + 0.95, face: turnToward([0, -1], 0.35, track) },
    ];
  }
  return [{ x: at(back + 0.6 * rand()), y, face: turnToward(along, 0.2 + 0.3 * rand(), track) }];
}

/** Lay out each island's pacing loops first, then the waiting groups clear of them. Deterministic per island id. */
export function planJrPassengers(islands: readonly RiderIsland[], guards: RiderGuards): JrRider[] {
  const riders: JrRider[] = [];
  for (const island of islands) {
    const first = riders.length;
    const rand = random(`jr-riders:${island.id}`);
    const middle = (island.left + island.right) / 2;
    const walkable = placeable(island, guards, RIDER.walkerEdge, RIDER.walkerCorridor);
    const loops: RiderLoop[] = [];
    for (const side of [-1, 1] as const) {
      const r = RIDER.turn[0] + rand() * (RIDER.turn[1] - RIDER.turn[0]);
      let best: { x: number; from: number; to: number } | null = null;
      for (const offset of RIDER.lanes) {
        const x = middle + side * offset;
        let from = NaN;
        for (let k = 0, y = island.south; y <= island.north + 1e-9; y = island.south + ++k * 0.25) {
          const ok = walkable(x - r, y) && walkable(x, y) && walkable(x + r, y);
          if (ok && Number.isNaN(from)) from = y;
          const last = y + 0.25 > island.north + 1e-9;
          if (!Number.isNaN(from) && (!ok || last)) {
            const to = ok ? y : y - 0.25;
            if (!best || to - from > best.to - best.from) best = { x, from, to };
            from = NaN;
          }
        }
      }
      if (!best) continue;
      // The run leaves room for each semicircle inside the clear stretch.
      const room = best.to - best.from - 2 * r;
      if (room < RIDER.loop[0]) continue;
      const run = Math.min(room, RIDER.loop[0] + rand() * (RIDER.loop[1] - RIDER.loop[0]));
      const ya = best.from + r + rand() * (room - run);
      const loop: RiderLoop = { x: best.x, ya, yb: ya + run, r, hand: rand() < 0.5 ? -1 : 1 };
      const speed = RIDER.speed[0] + rand() * (RIDER.speed[1] - RIDER.speed[0]);
      const walker = { island: island.id, kind: "walking" as const, z: island.floor, loop, speed, offset: rand() * loopLength(loop) };
      const probe = { ...walker, speed: 1, offset: 0 };
      let fits = true;
      for (let s = 0; s < loopLength(loop) && fits; s += 0.2) {
        const p = riderAt(probe, s);
        fits = walkable(p.x, p.y);
      }
      if (!fits) continue;
      loops.push(loop);
      riders.push(walker);
    }

    const standable = placeable(island, guards, island.kit ? RIDER.kitEdge : RIDER.edge, RIDER.corridor);
    const nearLoop = (x: number, y: number) => loops.some(loop => segmentGap(x, y, [loop.x, loop.ya], [loop.x, loop.yb]) - loop.r < RIDER.walkerGap);
    const placed: XY[] = [];
    const kinds: readonly Kind[] = island.kit ? ["talk", "back"] : ["single", "single", "pair", "talk", "back"];
    for (const side of [-1, 1] as const) {
      const edge = side < 0 ? island.left : island.right;
      let groups = 0;
      for (let y = island.south + RIDER.ends + 3 * rand(); y < island.north - RIDER.ends;) {
        if (groups >= (island.kit ? RIDER.groups.kit : RIDER.groups.bare)) break;
        const members = group(kinds[Math.floor(rand() * kinds.length)]!, edge, side, y, island.kit, rand);
        const fits = riders.length - first + members.length <= RIDER.perIsland && members.every(p => standable(p.x, p.y) && !nearLoop(p.x, p.y)
          && placed.every(([px, py]) => Math.hypot(p.x - px, p.y - py) >= RIDER.groupGap));
        if (!fits) {
          y += 0.75;
          continue;
        }
        for (const { x: px, y: py, face } of members) {
          riders.push({ island: island.id, kind: "standing", x: px, y: py, z: island.floor, face });
          placed.push([px, py]);
        }
        groups++;
        y += RIDER.gap[0] + rand() * (RIDER.gap[1] - RIDER.gap[0]);
      }
    }
  }
  return riders;
}

export interface JrPassengers {
  readonly riders: readonly JrRider[];
  readonly group: Group;
  update(dt: number, elapsed: number, camera?: Camera): void;
  /** The walker (cat) position in renderer space, from the chunk's carryWalker. */
  follow(position: Vector3): void;
  dispose(): void;
}

/** Draws the riders with the station's commuters in one instanced mesh under the JR chunk. */
export function buildJrPassengers(ctx: SceneContext, scene: StationScene, riders: readonly JrRider[]): JrPassengers {
  const { THREE } = ctx;
  // enuToRenderer is a fixed frame change: keep its origin and axes and avoid per-frame arrays.
  const [ox, oy, oz] = ctx.enuToRenderer({ x: 0, y: 0, z: 0 });
  const axis = (x: number, y: number, z: number) => {
    const [ax, ay, az] = ctx.enuToRenderer({ x, y, z });
    return [ax - ox, ay - oy, az - oz] as const;
  };
  const [ex, ey, ez] = [axis(1, 0, 0), axis(0, 1, 0), axis(0, 0, 1)];
  const place = (out: Vector3, x: number, y: number, z: number) =>
    out.set(ox + x * ex[0] + y * ey[0] + z * ez[0], oy + x * ex[1] + y * ey[1] + z * ez[1], oz + x * ex[2] + y * ey[2] + z * ez[2]);
  const cat = new THREE.Vector3(Infinity, 0, 0);
  const at = { x: 0, y: 0, dx: 0, dy: 1 };
  // Contact only on the flat island deck: jr.ts lays every island's deck top at the bundle's `jr-1f` render elevation.
  // A rider at any other height, or a frame whose height varies across the deck, gets none.
  const deck = ctx.bundle?.floors.find(floor => floor.id === RIDER_DECK_FLOOR)?.renderElevationM;
  const level = Math.abs(ex[1]) < 1e-9 && Math.abs(ey[1]) < 1e-9;
  const dressing = riders.map(rider => ({
    speed: rider.kind === "walking" ? rider.speed : 0,
    contactY: level && deck !== undefined && rider.z === deck ? oy + deck * ez[1] : undefined,
    sample(time: number, position: Vector3, direction: Vector3) {
      riderAt(rider, time, at);
      place(position, at.x, at.y, rider.z);
      direction.set(at.dx * ex[0] + at.dy * ey[0], at.dx * ex[1] + at.dy * ey[1], at.dx * ex[2] + at.dy * ey[2]).normalize();
      // Anyone the cat reaches leaves the view, as the station's staged people do.
      return !(Math.abs(position.y - cat.y) < 1.5 && (position.x - cat.x) ** 2 + (position.z - cat.z) ** 2 < CAT_CLEAR_M ** 2);
    },
  }));
  const crowd = buildCrowd(THREE, [], (x, y, z) => place(new THREE.Vector3(), x, y, z), 0, scene.generatedMeshEnvMap ?? null,
    {}, currentTimeBand(globalThis.location?.search, new Date()), [],
    dressing.some(person => person.contactY !== undefined) ? riderContactShadow(ctx.renderer) : undefined, dressing);
  crowd.group.name = "jr-platform-riders";
  crowd.group.userData.riders = riders;
  // The explorer sets the cat fade on the base scene only; the riders take the same one. Too close, they leave the view.
  crowd.setCameraNearFade(CAT_NPC_FADE.startM, CAT_NPC_FADE.endM, ctx.previewNext === true);
  // `?qaCrowd=off` hides every commuter; keep that.
  const shown = crowd.group.visible;
  const bounds = new THREE.Box3();
  const point = new THREE.Vector3();
  for (const rider of riders) {
    const reach = rider.kind === "walking" ? [[rider.loop.x - rider.loop.r, rider.loop.ya - rider.loop.r], [rider.loop.x + rider.loop.r, rider.loop.yb + rider.loop.r]] : [[rider.x, rider.y]];
    for (const [x, y] of reach) bounds.expandByPoint(place(point, x!, y!, rider.z)).expandByPoint(place(point, x!, y!, rider.z + 2));
  }
  return {
    riders,
    group: crowd.group,
    update(dt, elapsed, camera) {
      crowd.group.visible = shown && riders.length > 0 && (!camera || bounds.distanceToPoint(camera.position) < VIEW_M);
      if (!crowd.group.visible) return;
      if (cat.x !== Infinity) crowd.setCameraFocus(cat.x, cat.y + CAT_FOCUS_M, cat.z);
      crowd.update(dt, elapsed, camera?.position);
    },
    follow(position) { cat.copy(position); },
    dispose() {
      crowd.group.removeFromParent();
      crowd.dispose();
    },
  };
}
