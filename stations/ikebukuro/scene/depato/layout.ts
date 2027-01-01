import { WALKER_BODY } from "@gteki/scene-api";
import type { SceneContext } from "@gteki/scene-api";
import type { StationBundle, Edge, Node } from "@gteki/schema";

type TenantCoverage = "complete" | "partial" | "unknown";
interface DepatoFloor {
  level: string;
  order: number;
  category: string;
  label: { ja: string; en: string };
  tenants: { ja: string; en: string; category?: string; zone_text?: string }[];
  source: string;
  read: string;
  section_id?: string;
  tenant_coverage?: TenantCoverage;
}

export interface DepatoStore {
  id: string;
  name: { ja: string; en: string };
  building: string | null;
  floors: DepatoFloor[];
}

type SourceFloor = Omit<DepatoFloor, "tenant_coverage"> & { tenant_coverage?: string };
type SourceStore = Omit<DepatoStore, "floors"> & { floors: SourceFloor[] };

export function readDepatoFloors(data: { version: number; stores: SourceStore[] }) {
  return data.stores.map(store => ({
    ...store,
    floors: store.floors.map(floor => {
      const coverage = floor.tenant_coverage ?? "unknown";
      if (coverage !== "complete" && coverage !== "partial" && coverage !== "unknown") {
        throw new Error(`Invalid tenant_coverage for ${store.id} ${floor.level}: ${coverage}`);
      }
      return { ...floor, tenant_coverage: coverage } satisfies DepatoFloor;
    }),
  }));
}

export type PlanPoint = [number, number]; // renderer x, z (east, south), metres

// The shell stays neutral. Store colours belong to trim and name bands.
export const retailShell = {
  wall: "#fcfcfc",
  grid: "#d3d6da",
  floors: { concrete: "#a7a9ab", "warm-grey": "#b1a99e", taupe: "#cbbfae", "newoman-tile": "#a0978d" },
} as const;

export interface DepatoInput {
  store: DepatoStore;
  footprint: PlanPoint[];
  poiId: string;
  sourceId: string;
  elevations: Record<string, number>;
  circulation?: { aisleX: number; from: number; to: number };
  upperBank?: { transfer: string; x: number; from: number; to: number };
  /** Flights below `transfer`, for basement plates that stop short of the main bank. `land` is the turning depth past each end, `crossZ` the walk between the banks on `transfer`. */
  lowerBank?: { transfer: string; x: number; from: number; to: number; land: number; crossZ: number };
  floorFootprint?: (level: string) => PlanPoint[];
  tobuLift?: { x: number; z: number; entrance: string; destinations: string[]; source: string };
  flights?: Record<string, "escalator" | "stairs">; // keyed by the upper landing
  lifts?: { from: string; to: string; x: number; z: number; label: { ja: string; en: string }; source: string }[];
  retailBounds?: { left: number; right: number; front: number; back: number };
  palette?: { accent: string; band: string; floor: keyof typeof retailShell.floors };
  floorTreatments?: Record<string, {
    palette?: DepatoInput["palette"];
    display: "showcases" | "categories" | "islands";
    finish: "food-hall" | "retail-tile";
    // Reassign only the listings that fit the surviving islands. Never move a bay or invent a slot run.
    islandOrder?: (bays: readonly Readonly<Pick<Counter, "x" | "z" | "facing">>[], listings: readonly number[]) => number[];
    directory?: "framed";
    replaceStock?: boolean;
    features: { point: PlanPoint; listing: number; facing?: number; goods?: GoodsTones; display?: Display }[];
    tables?: PlanPoint[];
    racks?: PlanPoint[];
    figures?: PlanPoint[];
    seating?: PlanPoint[];
    wallMarker?: PlanPoint;
  }>;
  mainAisleShowcases?: {
    level: string;
    width: number;
    bays: { point: PlanPoint; tenant: string }[];
    wallMarker: PlanPoint;
  };
  retailBays?: {
    level: string;
    bays: { point: PlanPoint; tenant: string; facing: -1 | 1; kind: "fragrance" | "boutique" }[];
  };
  paidListings?: Record<string, number>; // trailing listings whose fare-side floor is outside this preview
  slotOrders?: Record<string, SlotOrder>;
  roof?: { level: string; edgeX: number; label: { ja: string; en: string } };
  /** A public passage walled off inside one level: counters stay clear of it and a flight stops at its wall. */
  passage?: { level: string; left: number; right: number; front: number; back: number };
  lift?: PlanPoint;
  entrances: { level: string; point: PlanPoint; outsideNode: string; inward?: PlanPoint }[];
}

/** Exit 22's stair n_c__x22 climbs inside PARCO beside the public passage. Its well, as planes that are positive inside:
 *  the whole surveyed flight, 8.4 m wide with its two side walls, not just the walking line near its edge. */
export const PARCO_EXIT22 = { left: 70.9, right: 84.5, front: -126.1, back: -113.1, bottom: 28.35, top: 34.9 };
const exit22Along = (x: number, z: number) => 0.9062 * (x - 72.5) + 0.4229 * (z + 118);
const exit22Across = (x: number, z: number) => 0.4229 * (x - 72.5) - 0.9062 * (z + 118);
export const parcoExit22Planes: ((p: { x: number; y: number; z: number }) => number)[] = [
  p => exit22Along(p.x, p.z) + 1.2, p => 9.3 - exit22Along(p.x, p.z),
  p => exit22Across(p.x, p.z) + 0.95, p => 8.25 - exit22Across(p.x, p.z),
  p => p.y - PARCO_EXIT22.bottom, p => PARCO_EXIT22.top - p.y,
];
/** PARCO's own two plates open less: from where the station's ceiling stops, or its top shows from 1F, to just past the landing. */
export const parcoExit22Opening = [p => exit22Along(p.x, p.z) - 2.6, p => 8.6 - exit22Along(p.x, p.z), ...parcoExit22Planes.slice(2)] as typeof parcoExit22Planes;
/** Guards on 1F along that opening's two long sides and over its foot: centre, size and yaw. The landing end is the way out. */
export const PARCO_EXIT22_GUARDS = [[5.54, -1.01, 6.12, 0.12], [5.54, 8.31, 6.12, 0.12], [2.54, 3.65, 0.12, 9.2]].map(([a, c, length, depth]) => ({
  x: 72.5 + 0.9062 * a! + 0.4229 * c!, z: -118 + 0.4229 * a! - 0.9062 * c!, length: length!, depth: depth!, yaw: -Math.atan2(0.4229, 0.9062) }));
/** Whether a counter of `width` along z at this point, 1.1 m deep, stays off that well. */
export const clearsParcoExit22 = ([x, z]: PlanPoint, width: number) => {
  const along = exit22Along(x, z), across = exit22Across(x, z), reach = Math.hypot(0.55, width / 2);
  return along < -1.2 - reach || along > 9.3 + reach || across < -0.95 - reach || across > 8.25 + reach;
};

/** Reusable circulation plan: any number of floors, with paired station-family escalators per pair. */
export function depatoLayout(input: DepatoInput) {
  const { store, footprint, elevations } = input;
  const ordinal = (level: string) => level.startsWith("B") ? -Number(level.slice(1)) : Number(level.replace("F", "")) - 1;
  const height = (level: string) => elevations[level] ?? elevations["1F"]! + ordinal(level) * 4.5;
  const floors = [...store.floors].sort((a, b) => height(a.level) - height(b.level));
  const boundsOf = (points: PlanPoint[]) => {
    const xs = points.map(p => p[0]), zs = points.map(p => p[1]);
    return { left: Math.min(...xs), right: Math.max(...xs), front: Math.min(...zs), back: Math.max(...zs) };
  };
  const bounds = boundsOf(footprint);
  const flight = (upper: string) => input.flights ? input.flights[upper] : "escalator";
  const aisleX = input.circulation?.aisleX ?? (bounds.left + bounds.right) / 2;
  const stair = { x: aisleX, from: input.circulation?.from ?? bounds.front + 26, to: input.circulation?.to ?? bounds.front + 38, width: 4.2, land: 2 };
  const upper = input.upperBank && { ...input.upperBank, width: stair.width, land: stair.land };
  const lower = input.lowerBank && { ...input.lowerBank, width: stair.width };
  const bank = (level: string): typeof stair => upper && height(level) >= height(upper.transfer) ? upper
    : lower && height(level) < height(lower.transfer) ? lower : stair;
  const crossZ = lower ? lower.crossZ : upper ? Math.max(stair.to, upper.to) + 4 : stair.to + 4;
  const plateFor = (points: PlanPoint[], banks: (typeof stair)[], main: typeof stair) => {
    const bounds = boundsOf(points);
    const contains = ([x, z]: PlanPoint) => {
      let inside = false;
      for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
        const a = points[i]!, b = points[j]!;
        if ((a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
      }
      return inside;
    };
    const counters: PlanPoint[] = [];
    for (let rowZ = bounds.front + 12; rowZ < bounds.back - 5; rowZ += 7) {
      for (const side of [-1, 1]) for (let offset = 2.3; offset < (bounds.right - bounds.left) / 2; offset += 4) {
        const x = main.x + side * offset;
        if (banks.some(b => rowZ > b.from - 5 && rowZ < b.to + 5 && Math.abs(x - b.x) < 6)) continue;
        // The tower's first east-side row faces the landing across the cross-aisle.
        const z = main === upper && banks.length === 1 && side === 1 && rowZ === bounds.front + 12 ? bounds.back - 3 : rowZ;
        if (input.entrances.some(e => Math.abs(e.point[1] - z) < 4)) continue;
        if (upper && Math.abs(z - crossZ) < 3) continue;
        if (input.tobuLift && Math.abs(z - input.tobuLift.z) < 5 && Math.abs(x - input.tobuLift.x) < 5) continue;
        if ([-0.55, 0.55].every(dx => [-2, 2].every(dz => contains([x + dx, z + dz])))) counters.push([x, z]);
      }
    }
    return { footprint: points, bounds, counters, contains };
  };
  const base = plateFor(footprint, [stair], stair);
  const plates = input.floorFootprint && new Map(floors.map(({ level }) => [
    level, plateFor(input.floorFootprint!(level), level === upper?.transfer ? [stair, upper] : level === lower?.transfer ? [stair, lower] : [bank(level)], bank(level)),
  ]));
  const plate = (level: string) => plates?.get(level) ?? base;
  /** The plate of the floor someone at height `y` is on. */
  const plateAt = (y: number) => plate((floors.filter(f => height(f.level) <= y + 1).at(-1) ?? floors[0]!).level);
  return { input, ...base, floors, height, aisleX, stair, bank, crossZ, flight, plate, plateAt };
}
export type DepatoLayout = ReturnType<typeof depatoLayout>;

type GoodsTones = readonly [string, string, string];
type Display = "food" | "dining" | "fashion" | "accessories" | "beauty" | "neutral";
type RetailBayKind = "fragrance" | "boutique" | "accessories" | "island";
type IslandDisplay = "beauty" | "shoes" | "watch" | "jewellery" | "luggage" | "accessories";
type Counter = {
  x: number; z: number; facing: number; listing?: number; showcaseWidth?: number;
  dressed?: boolean; kind?: RetailBayKind; display?: Display; goods?: GoodsTones;
  islandDisplay?: IslandDisplay;
};
// A run names its bays by counter index, by preview plan point (`at`), or only by a preferred start (`near`): then
// fitSlotRuns picks them from the bays that survived every entrance, bank, path and showcase filter.
type SlotRun = { side: "left" | "right"; bays?: number[]; at?: PlanPoint[]; near?: PlanPoint };
// withholdGaps (opt-in): GAP rows have no official side or order, so their listings keep no storefront, sign or pick target.
type SlotOrder = { rows: { name: string; run: string; ordinal: number; side: string }[]; runs: Record<string, SlotRun>; withholdGaps?: boolean };
type SlotBay = Pick<Counter, "x" | "z" | "facing" | "listing" | "showcaseWidth">;

/**
 * Fits each `near` run onto existing bays only. A line is the bays sharing x and facing (left = facing -1), ordered away
 * from the level's door; ordinal k+1 is the next existing bay on that line. A showcase already holding one of the run's
 * listings anchors the run there. Other runs, larger first, take the free window nearest `near` on the nearest same-side
 * line that has one. Breaks: "aisle" = next bay on the line across filtered positions (over 1.5 × pitch); "split" = no
 * line had a whole free window, so the run continues on free stretches of parallel lines, an unmodelled gap.
 */
export function fitSlotRuns(counters: readonly SlotBay[], tenants: DepatoFloor["tenants"], order: SlotOrder, door: PlanPoint) {
  const sideOf = (i: number) => counters[i]!.facing < 0 ? "left" : "right";
  const far = (i: number) => Math.hypot(counters[i]!.x - door[0], counters[i]!.z - door[1]);
  const span = (a: number, b: number) => Math.hypot(counters[a]!.x - counters[b]!.x, counters[a]!.z - counters[b]!.z);
  const grouped = new Map<string, number[]>(), key = (i: number) => `${sideOf(i)} ${counters[i]!.x.toFixed(2)}`;
  counters.forEach((_, i) => grouped.set(key(i), [...grouped.get(key(i)) ?? [], i]));
  const lines = [...grouped.values()].map(line => line.sort((a, b) => far(a) - far(b)));
  const lineOf = new Map(lines.flatMap(line => line.map(i => [i, line] as const)));
  const pitch = Math.min(...lines.flatMap(line => line.slice(1).map((b, k) => span(line[k]!, b))));
  const members = (run: string) => order.rows.filter(row => row.run === run);
  const size = (run: string) => Math.max(0, ...members(run).map(row => row.ordinal));
  const anchors = (run: string) => members(run).flatMap(row => {
    const i = counters.findIndex(c => c.showcaseWidth !== undefined && c.listing !== undefined && tenants[c.listing]!.ja === row.name);
    return i < 0 ? [] : [{ row, i }];
  });
  const fail = (run: string, side: string, row = members(run)[0]) => new Error(`No ${side} bay for ${row?.name} at ${run} ${row?.ordinal}`);
  const claimed = new Set<number>();
  type RunBreak = { after: number; kind: "aisle" | "split" };
  const fit: Record<string, { side: "left" | "right"; at: PlanPoint[]; breaks: RunBreak[] }> = {};
  const runs = Object.keys(order.runs).filter(run => order.runs[run]!.near)
    .sort((a, b) => Number(anchors(b).length > 0) - Number(anchors(a).length > 0) || size(b) - size(a));
  for (const run of runs) {
    const { side, near } = order.runs[run]!, n = size(run), held = anchors(run);
    let at: number[];
    if (held.length) {
      const wrong = held.find(({ i }) => sideOf(i) !== side);
      if (wrong) throw fail(run, side, wrong.row);
      const line = lineOf.get(held[0]!.i)!, start = line.indexOf(held[0]!.i) - held[0]!.row.ordinal + 1;
      at = start < 0 ? [] : line.slice(start, start + n);
      if (at.length < n || at.some(b => claimed.has(b)) || held.some(({ row, i }) => at[row.ordinal - 1] !== i)) throw fail(run, side, held[0]!.row);
    } else {
      const toNear = (i: number) => Math.hypot(counters[i]!.x - near![0], counters[i]!.z - near![1]);
      const stretches = lines.filter(line => sideOf(line[0]!) === side)
        .sort((a, b) => Math.abs(counters[a[0]!]!.x - near![0]) - Math.abs(counters[b[0]!]!.x - near![0]) || counters[a[0]!]!.x - counters[b[0]!]!.x)
        .map(line => line.reduce<number[][]>((out, b, k) => {
          if (claimed.has(b)) return out;
          if (k && !claimed.has(line[k - 1]!)) out[out.length - 1]!.push(b); else out.push([b]);
          return out;
        }, []));
      const windows = stretches.map(line => line.flatMap(s => Array.from({ length: Math.max(0, s.length - n + 1) }, (_, k) => s.slice(k, k + n))));
      at = windows.find(ws => ws.length)?.sort((a, b) => toNear(a[0]!) - toNear(b[0]!))[0]
        ?? stretches.flatMap(line => [...line].sort((a, b) => b.length - a.length || toNear(a[0]!) - toNear(b[0]!))).flat().slice(0, n);
      if (at.length < n) throw fail(run, side);
    }
    at.forEach(b => claimed.add(b));
    fit[run] = { side, at: at.map((b): PlanPoint => [counters[b]!.x, counters[b]!.z]), breaks: at.slice(1).flatMap<RunBreak>((b, k) => {
      const line = lineOf.get(at[k]!)!;
      return line[line.indexOf(at[k]!) + 1] !== b ? [{ after: k + 1, kind: "split" }]
        : span(at[k]!, b) > 1.5 * pitch ? [{ after: k + 1, kind: "aisle" }] : [];
    }) };
  }
  return fit;
}

// Permutes listings only: every bay and listing survives once. GAP listings keep their bay unless an ordered one takes it.
// With withholdGaps their bays become generic stock counters of the same footprint.
function orderCounters(counters: Counter[], tenants: DepatoFloor["tenants"], order: SlotOrder, door?: PlanPoint): Counter[] {
  if (!door && Object.values(order.runs).some(run => run.near)) throw new Error("Fitted slot runs need an entrance on their level");
  const fitted: Record<string, SlotRun> = door ? fitSlotRuns(counters, tenants, order, door) : {};
  const placed = [...counters], targets = new Set<number>(), moved = new Set<number>();
  const onto = (counter: Counter, bay: Counter) => ({ ...counter, x: bay.x, z: bay.z, facing: bay.facing, showcaseWidth: bay.showcaseWidth });
  const near = ([x, z]: PlanPoint) => {
    const hits = counters.flatMap((c, i) => Math.abs(c.x - x) < 0.01 && Math.abs(c.z - z) < 0.01 ? [i] : []);
    return hits.length === 1 ? hits[0] : undefined;
  };
  for (const { name, run, ordinal, side } of order.rows) {
    if (run === "GAP") continue;
    const aisle = fitted[run] ?? order.runs[run];
    const point = aisle?.at?.[ordinal - 1];
    const index = point ? near(point) : aisle?.bays?.[ordinal - 1];
    if (index === undefined || aisle?.side !== side) {
      throw new Error(`No ${side} bay for ${name} at ${run} ${ordinal}`);
    }
    const source = counters.findIndex(({ listing }) => listing !== undefined && tenants[listing]!.ja === name);
    if (!counters[index] || source < 0) throw new Error(`Missing counter or bay for ${name} at ${run} ${ordinal}`);
    if (targets.has(index) || moved.has(source)) throw new Error(`Duplicate bay or listing for ${name} at ${run} ${ordinal}`);
    targets.add(index); moved.add(source);
    placed[index] = onto(counters[source]!, counters[index]!);
  }
  const vacated = [...moved].filter(i => !targets.has(i)).sort((a, b) => a - b);
  for (const i of vacated) { const { listing: _, ...stock } = counters[i]!; placed[i] = stock; }
  counters.forEach((counter, i) => {
    if (targets.has(i) && !moved.has(i) && counter.listing !== undefined) {
      const free = vacated.shift()!;
      placed[free] = onto(counter, counters[free]!);
    }
  });
  if (!order.withholdGaps) return placed;
  const gaps = new Set(order.rows.filter(row => row.run === "GAP").map(row => row.name));
  return placed.map(counter => {
    if (counter.listing === undefined || !gaps.has(tenants[counter.listing]!.ja)) return counter;
    const { listing: _, ...stock } = counter;
    return stock;
  });
}

function islandDisplay({ ja, category = "", zone_text = "" }: DepatoFloor["tenants"][number]): IslandDisplay {
  if (/化粧品|香水/u.test(category)) return "beauty";
  if (/靴/u.test(category)) return "shoes";
  if (/宝飾/u.test(zone_text) || /アクセサリー/u.test(zone_text) || /モーブッサン|ダミアーニ/u.test(ja)) return "jewellery";
  if (/時計/u.test(category)) return "watch";
  if (/旅行鞄|スーツケース/u.test(category) || /サムソナイト|ハートマン/u.test(ja)) return "luggage";
  return "accessories";
}

function listingDisplay(category = ""): Display {
  const parts = category.toLowerCase().trim().split(/\s*[／/]\s*/u);
  if (parts.some(part => /^(japanese candied apple|fresh cake|drink|クレープリー|フレッシュケーキ)$/u.test(part))) return "food";
  if (parts.some(part => /^(cafe|restaurant|restaurants|カフェ|レストラン)$/u.test(part))) return "dining";
  if (parts.some(part => /^(food|sweets|fresh cake|食品|菓子|スイーツ|グルメ＆スイーツ)$/u.test(part))) return "food";
  if (parts.some(part => /^(fragrance|cosmetics|beauty products|コスメ＆ビューティー)$/u.test(part))) return "beauty";
  if (parts.some(part => /^(accessories|bags?|jewelry|shoes|women's shoes|japanese pop culture goods|靴|バッグ|アクセサリー|ファッション雑貨|ジュエリー・アクセサリー)$/u.test(part))) return "accessories";
  if (parts.some(part => /^(women's|men's|kids|baby|apparel|fashion|boutique|ファッション|プレステージブティック|レディスファッション|レディス・メンズファッション|韓国ブランド)$/u.test(part))) return "fashion";
  return "neutral";
}

export function depatoDirectories(
  { THREE, bundle }: SceneContext, plan: DepatoLayout, level: string,
  anchors: readonly { x: number; z: number; yaw: number }[], well?: DepatoLayout["stair"],
) {
  const floorId = `depato-${plan.input.store.id}-${level}-floor`;
  const nodes = new Map(bundle.nodes.map(node => [node.id, node]));
  const links = bundle.edges.flatMap(edge => {
    if (edge.mode !== "walk") return [];
    const from = nodes.get(edge.from)!;
    const to = nodes.get(edge.to)!;
    if (from.floorId !== floorId && to.floorId !== floorId) return [];
    const geometry = edge.geometry ?? [from.position, to.position];
    return geometry.slice(1).map((end, i) => {
      const start = geometry[i]!;
      const origin = new THREE.Vector3(start.x, 0, -start.y);
      const delta = new THREE.Vector3(end.x, 0, -end.y).sub(origin);
      return { ray: new THREE.Ray(origin, delta.clone().normalize()), length: delta.length() };
    });
  });
  const { contains } = plan.plate(level);
  const hit = new THREE.Vector3(), clearance = WALKER_BODY.radiusM + 0.03;
  const offsets = [0, -0.5, 0.5, -1, 1, -1.5, 1.5, -2, 2, -2.5, 2.5, -3, 3, -3.5, 3.5, -4, 4];
  const nearby = offsets.flatMap(dx => offsets.map(dz => ({ dx, dz })))
    .sort((a, b) => Math.hypot(a.dx, a.dz) - Math.hypot(b.dx, b.dz));
  const directories = anchors.map(({ x, z, yaw }) => {
    const c = Math.abs(Math.cos(yaw)), s = Math.abs(Math.sin(yaw));
    const halfX = (1.56 * c + 0.085 * s) / 2 + clearance;
    const halfZ = (1.56 * s + 0.085 * c) / 2 + clearance;
    for (const { dx, dz } of nearby) {
      const px = x + dx, pz = z + dz;
      const minX = px - halfX, maxX = px + halfX, minZ = pz - halfZ, maxZ = pz + halfZ;
      if (![minX, maxX].every(cx => [minZ, maxZ].every(cz => contains([cx, cz])))) continue;
      if (well && minX < well.x + well.width / 2 && maxX > well.x - well.width / 2 &&
          minZ < well.to && maxZ > well.from) continue;
      const bounds = new THREE.Box3(new THREE.Vector3(minX, -1, minZ), new THREE.Vector3(maxX, 1, maxZ));
      if (links.some(({ ray, length }) => bounds.containsPoint(ray.origin) ||
          (ray.intersectBox(bounds, hit) && ray.origin.distanceTo(hit) <= length))) continue;
      return { x: px, z: pz, yaw, bounds };
    }
    throw new Error(`No clear directory placement on ${floorId} near (${x}, ${z})`);
  });
  const clearsDirectory = ([x, z]: PlanPoint, width: number) => directories.every(({ bounds: { min, max } }) =>
    x + 0.55 <= min.x || x - 0.55 >= max.x || z + width / 2 <= min.z || z - width / 2 >= max.z);
  return { directories, clearsDirectory };
}

export function depatoFrontages(
  plan: DepatoLayout, floor: DepatoLayout["floors"][number], bundle: StationBundle,
  defaults: PlanPoint[], allows: (point: PlanPoint, width: number) => boolean = () => true,
) {
  const { level, tenants } = floor;
  const plate = plan.plate(level), bank = plan.bank(level);
  const paid = plan.input.paidListings?.[level] ?? 0;
  const treatment = plan.input.floorTreatments?.[level];
  const showcase = plan.input.mainAisleShowcases?.level === level ? plan.input.mainAisleShowcases : undefined;
  const retail = plan.input.retailBays;
  const order = plan.input.slotOrders?.[level];
  const place = (counters: Counter[]) =>
    order ? orderCounters(counters, tenants, order, plan.input.entrances.find(e => e.level === level)?.point) : counters;
  if (retail?.level === level) {
    const counters: Counter[] = retail.bays.map(({ point: [x, z], facing, kind, tenant }) => {
      const listing = tenants.findIndex(name => name.ja === tenant);
      if (listing < 0) throw new Error(`Missing ${level} retail tenant: ${tenant}`);
      return { x, z, facing, listing, kind };
    });
    const gap = tenants.length - new Set(counters.map(bay => bay.listing)).size;
    return { width: 4, counters: place(counters), capacity: {
      level, floorId: `depato-${plan.input.store.id}-${level}-floor`, listings: tenants.length,
      bays: counters.length, gap, reason: gap ? "authored public concourse and circulation clearances" : "",
      incomplete: floor.tenant_coverage === "partial",
    } };
  }
  const palette = treatment?.palette ?? plan.input.palette;
  const showcases = treatment?.display === "showcases";
  const islands = treatment?.display === "islands";
  const usesCase = (display: Display) => showcases || Boolean(palette && display === "food");
  const featured: Counter[] = treatment?.features.map(({ point: [x, z], listing, facing = Math.sign(bank.x - x), goods, display: authoredDisplay }) => {
    const category = tenants[listing]!.category ?? "";
    const display = authoredDisplay ?? (plan.input.store.id === "lumine-ikebukuro" && (category === "フラワー" || category === "時計") ? "accessories" :
      plan.input.store.id === "lumine-ikebukuro" && (category === "コスメショップ" || category === "フレグランス") ? "beauty" : listingDisplay(category));
    const kind = showcases ? undefined : display === "beauty" ? "fragrance" : display === "fashion" ? "boutique" :
      display === "accessories" ? "accessories" : undefined;
    const dressed = usesCase(display) || Boolean(palette && (category === "カフェ" || authoredDisplay === "dining"));
    return { x, z, facing, listing, kind, display, goods, dressed, showcaseWidth: 4 };
  }) ?? [];
  for (const { point: [x, z], tenant } of showcase?.bays ?? []) {
    const listing = tenants.findIndex(name => name.ja === tenant);
    if (listing < 0) throw new Error(`Missing ${level} showcase tenant: ${tenant}`);
    featured.push({ x, z, facing: Math.sign(bank.x - x), listing, showcaseWidth: showcase!.width, dressed: true });
  }
  if (treatment?.replaceStock) {
    const gap = tenants.length - new Set(featured.map(bay => bay.listing)).size;
    return { width: 4, counters: place(featured), capacity: {
      level, floorId: `depato-${plan.input.store.id}-${level}-floor`, listings: tenants.length,
      bays: featured.length, gap, reason: gap ? "authored public concourse and circulation clearances" : "",
      incomplete: floor.tenant_coverage === "partial",
    } };
  }
  const enter = plan.input.entrances.find(e => e.level === level);
  const entranceZ = enter?.point[1] ?? bank.to + 2;
  const groups = new Map<string, number[]>();
  tenants.slice(0, tenants.length - paid).forEach((tenant, index) => {
    const key = tenant.zone_text ? `zone:${tenant.zone_text}` : `category:${tenant.category || floor.category}`;
    const group = groups.get(key);
    if (group) group.push(index);
    else groups.set(key, [index]);
  });
  let listings = [...groups.values()].flat();

  let width = 4;
  let counters: Counter[] = defaults.filter(point => allows(point, width)).map(([x, z]) => ({ x, z, facing: x < bank.x ? 1 : -1 }));
  if (!showcases && !showcase && (listings.length > counters.length || listings.length > 80)) {
    width = 1.5;
    const prefix = `depato-${plan.input.store.id}-${level}-`;
    const nodes = new Map(bundle.nodes.filter(n => n.id.startsWith(prefix)).map(n => [n.id, n.position]));
    // Reserve the existing guide's doors, landing turns, bypass and lift access.
    const passages = bundle.edges.flatMap(edge => {
      const a = nodes.get(edge.from), b = nodes.get(edge.to);
      return edge.mode === "walk" && a && b ? [
        [Math.min(a.x,b.x)-1.2, Math.max(a.x,b.x)+1.2, Math.min(-a.y,-b.y)-1.2, Math.max(-a.y,-b.y)+1.2],
      ] : [];
    });
    const floorIndex = plan.floors.indexOf(floor);
    const previous = plan.floors[floorIndex-1];
    const banks = new Set([bank, ...(previous ? [plan.bank(previous.level)] : [])]);
    for (const { x, from, to } of banks) passages.push([x - 6, x + 4.8, from - 5, to + 4]);
    const { left, right, front, back } = plan.input.retailBounds ?? plate.bounds;
    const rows: { distance: number; counters: Counter[] }[] = [];
    // Two 1.1 m counter bodies share a back. Aisles between rows are 2.6 m wide.
    for (let center = bank.x + 2.4 - Math.floor((bank.x + 2.4 - left)/4.8)*4.8; center < right; center += 4.8) {
      for (let start = front + 2; start < back; start += 21) {
        const row: Counter[] = [];
        // Break both faces every 12 bays so the cross-aisles run through the whole plate.
        for (const facing of [-1, 1]) for (let i = 0; i < 12; i++) {
          const x = center + facing * 0.55, z = start + width / 2 + (facing < 0 ? i : 11-i) * 1.55;
          if (!allows([x,z], width) || passages.some(([l,r,f,b]) => x+0.55>l! && x-0.55<r! && z+0.75>f! && z-0.75<b!)) continue;
          const edgeX = x - facing * 0.56, aisleX = x + facing * 1.95;
          if (Math.min(edgeX, aisleX) < left || Math.max(edgeX, aisleX) > right || z + 1.1 > back) continue;
          if ([edgeX, aisleX].every(px => [-1.1,1.1].every(dz => plate.contains([px,z+dz])))) row.push({ x, z, facing });
        }
        if (row.length) rows.push({ distance: Math.hypot(center - (enter?.point[0] ?? bank.x), start + 9 - entranceZ), counters: row });
      }
    }
    counters = rows.sort((a,b) => a.distance - b.distance).flatMap(row => row.counters);
  } else {
    counters.sort((a,b) => Math.hypot(a.x-(enter?.point[0] ?? bank.x),a.z-entranceZ) -
      Math.hypot(b.x-(enter?.point[0] ?? bank.x),b.z-entranceZ));
  }
  if (featured.length) {
    counters = counters.filter(({ x, z }) => !featured.some(bay => {
      const portal = bay.kind === "boutique" || bay.kind === "accessories";
      return Math.abs(x - bay.x + (portal ? bay.facing * 0.5 : 0)) < (portal ? 1.65 : 1.1) &&
        Math.abs(z - bay.z) < (width + 4) / 2;
    }));
    const featuredListings = new Set(featured.map(bay => bay.listing));
    listings = listings.filter(listing => !featuredListings.has(listing));
  }
  const bays = counters.length + featured.length;
  const placed = Math.min(counters.length, listings.length);
  if (islands || (!showcases && placed && (width === 1.5 || floor.tenant_coverage === "complete"))) counters.length = placed;
  if (islands && treatment.islandOrder) {
    const shown = listings.slice(0, placed), available = new Set(shown);
    listings = treatment.islandOrder(counters, shown);
    if (listings.length !== placed || !listings.every(i => available.delete(i)) || available.size !== 0) {
      throw new Error(`Invalid island listing permutation for ${plan.input.store.id} ${level}`);
    }
  }
  counters = [...featured, ...counters.map((counter, i) => {
    const listing = listings[i];
    if (islands) return { ...counter, listing, kind: "island" as const, islandDisplay: islandDisplay(tenants[listing!]!) };
    const display = treatment?.display === "categories" || palette ? listingDisplay(tenants[listing!]?.category) : undefined;
    return { ...counter, listing, dressed: usesCase(display ?? "neutral"), display };
  })];
  const gap = tenants.length - placed - featured.length;
  const reasons = [
    ...(gap > paid ? [plan.input.retailBounds ? "authored public concourse and circulation clearances" : "aisle, shell and circulation clearances"] : []),
    ...(paid ? [`${paid} listings beyond the modeled fare boundary`] : []),
  ];
  const withheld = order?.withholdGaps ? order.rows.filter(row => row.run === "GAP").length : 0;
  if (withheld) reasons.push(`${withheld} listings without a supported bay in this layout, listed without a 3D storefront`);
  return { width, counters: place(counters), capacity: {
    level, floorId: `depato-${plan.input.store.id}-${level}-floor`, listings: tenants.length, bays, gap: gap + withheld, reason: reasons.join("; "),
    incomplete: floor.tenant_coverage === "partial",
  } };
}

/** Preview-only graph, kept out of the published station's survey data. */
export function depatoBundle(bundle: StationBundle, plan: DepatoLayout): StationBundle {
  const { store, entrances } = plan.input;
  const odakyuOrKeio = store.id === "odakyu-shinjuku" || store.id === "keio-shinjuku";
  const fullStore = plan.input.lifts !== undefined || plan.input.lift !== undefined || odakyuOrKeio;
  const nodes: Node[] = [], edges: Edge[] = [];
  const prefix = `depato-${store.id}`;
  const evidence = { sourceIds: [plan.input.sourceId], method: "Owner-requested generated interior preview; circulation and tenant placements are illustrative, not surveyed", checkedDate: "2026-11-22" };
  const id = (level: string, part: string) => `${prefix}-${level}-${part}`;
  const node = (level: string, part: string, x: number, z: number) => {
    const n: Node = { id: id(level, part), floorId: id(level, "floor"), position: { x, y: -z, z: plan.height(level) }, kind: "junction", inOut: "inside", sourceRefs: [] };
    nodes.push(n); return n;
  };
  const edge = (a: Node, b: Node, mode: Edge["mode"] = "walk", authoredSource?: string) => {
    const access = authoredSource ? { ...evidence, method: `Public lift access: ${authoredSource}; preview lift positions are illustrative.` } : { ...evidence, sourceIds: [] };
    edges.push({ id: `${a.id}__${b.id}`, from: a.id, to: b.id, direction: mode === "escalator" || mode === "stairs" ? "forward" : "both", mode,
      lengthM: Math.hypot(b.position.x - a.position.x, b.position.y - a.position.y, b.position.z! - a.position.z!),
      geometry: [a.position, b.position], paid: false, crossesFareBoundary: false, wheelchair: mode === "walk" || mode === "elevator", steps: mode === "escalator" || mode === "stairs",
      hours: null, closed: false, verification: fullStore ? "verified" : "geometry_only", geometryEvidence: mode === "elevator" && plan.input.tobuLift ? { ...evidence, method: `Public restaurant lift access: ${plan.input.tobuLift.source}; preview stops are illustrative` } : evidence, accessEvidence: fullStore ? access : null,
      ...(authoredSource ? { attributes: { deferredScene: true } } :
        // Sunshine City cuts its own floor and ceiling openings, including the stairs to 10F.
        (mode === "escalator" || mode === "stairs") && (odakyuOrKeio || store.id.startsWith("sunshine-city-"))
          ? { attributes: { authoredStairwell: true } } : {}) });
  };
  const halls = (level: string, bank: typeof plan.stair, suffix = "") => {
    const { x, from, to, land } = bank;
    const lower = node(level, "lower" + suffix, x, from - land);
    const upper = node(level, "upper" + suffix, x, to + land);
    const aisle = node(level, "aisle" + suffix, x - 4, from - land);
    const bypass = node(level, "bypass" + suffix, x - 4, to + land);
    edge(lower, aisle); edge(aisle, bypass); edge(bypass, upper);
    return { lower, upper, aisle, bypass };
  };
  const liftStops: Node[] = [];
  let previousLift: Node | undefined;
  let previous: ReturnType<typeof halls> | undefined;
  for (const [index, floor] of plan.floors.entries()) {
    const { level } = floor, bank = plan.bank(level), main = halls(level, bank);
    const { bypass } = main;
    const below = plan.floors[index - 1]?.level;
    if (plan.input.lift && floor.category !== "rooftop") {
      const [x, z] = plan.input.lift;
      const hall = node(level, "lift-hall", plan.aisleX - 4, z);
      const lift = node(level, "lift", x, z);
      edge(main.aisle, hall); edge(hall, bypass); edge(hall, lift);
      if (previousLift) edge(previousLift, lift, "elevator");
      previousLift = lift;
    }
    const mode = plan.flight(level);
    if (previous && below && mode) {
      const incoming = plan.bank(below), { x, from, to } = incoming;
      const arrival = incoming === bank ? main : halls(level, incoming, "-arrival");
      if (arrival !== main) {
        const a = node(level, "transfer-from", incoming.x - 4, plan.crossZ);
        const b = node(level, "transfer-to", bank.x - 4, plan.crossZ);
        edge(arrival.bypass, a); edge(a, b); edge(b, bypass);
      }
      const takeoff = node(below, "takeoff", x - 0.95, from);
      const landing = node(level, "landing", x - 0.95, to);
      edge(previous.lower, takeoff); edge(takeoff, landing, mode); edge(landing, arrival.upper);
      const downStart = node(level, "down-start", x + 0.95, from);
      const downEnd = node(below, "down-end", x + 0.95, to);
      edge(arrival.lower, downStart); edge(downStart, downEnd, mode); edge(downEnd, previous.upper);
    }
    previous = main;
    const lift = plan.input.tobuLift;
    if (lift && (level === lift.entrance || lift.destinations.includes(level))) {
      const stop = node(level, "lift", lift.x, lift.z - 2);
      const turn = node(level, "lift-turn", bank.x - 4, plan.crossZ);
      const lobby = node(level, "lift-lobby", lift.x, plan.crossZ);
      edge(bypass, turn); edge(turn, lobby); edge(lobby, stop);
      liftStops.push(stop);
    }
    for (const [i, entrance] of entrances.filter(e => e.level === floor.level).entries()) {
      const door = node(floor.level, `door${i}`, ...entrance.point);
      if (floor.level === "1F") door.kind = "exit";
      const front = Math.abs(entrance.point[1] - plan.bounds.front) < 0.1;
      const inward = entrance.inward ?? (front ? [0,1] : [-1,0]);
      // Marui Main's diagonal frontage needs a deeper turn to keep the cross-aisle inside its footprint.
      const depth = store.id === "shinjuku-marui-main" ? 4 : 2;
      const inside = node(floor.level, `inside${i}`, entrance.point[0] + inward[0]! * depth, entrance.point[1] + inward[1]! * depth);
      const insideZ = -inside.position.y;
      const east = inside.position.x > plan.aisleX && insideZ > plan.stair.from - 2 && insideZ < plan.stair.to + 2;
      const approach = node(floor.level, `approach${i}`, plan.aisleX + (east ? 4 : -4), insideZ);
      edge(door, inside); edge(inside, approach);
      if(east){
        const around = node(floor.level, `around${i}`, plan.aisleX + 4, plan.stair.to + 2);
        edge(approach, around); edge(around, bypass);
      }else edge(approach, bypass);
      edge(bundle.nodes.find(n => n.id === entrance.outsideNode)!, door);
    }
  }
  for (const stop of liftStops.slice(1)) edge(liftStops[0]!, stop, "elevator");
  const roof = plan.input.roof;
  if (roof) {
    const deck = node(roof.level, "roof", roof.edgeX + 3, plan.stair.to + 2);
    edge(nodes.find(n => n.id === id(roof.level, "upper"))!, deck);
  }
  for (const [i, lift] of (plan.input.lifts ?? []).entries()) {
    const stop = (level: string) => {
      const car = node(level, `lift-${i}`, lift.x, lift.z);
      car.kind = "elevator";
      const landing = roof && level === roof.level && lift.x > roof.edgeX ? "roof" : "upper";
      edge(nodes.find(n => n.id === id(level, landing))!, car);
      return car;
    };
    edge(stop(lift.from), stop(lift.to), "elevator", lift.source);
  }
  const goal = nodes.find(n => n.id === id(plan.floors[0]!.level, "aisle"))!;
  return { ...bundle,
    floors: [...bundle.floors, ...plan.floors.map((f, index) => ({ id: id(f.level, "floor"), operatorId: "public", sourceLabels: [],
      ordinal: odakyuOrKeio ? f.order : f.category === "rooftop" ? index - plan.floors.findIndex(row => row.level === "1F") : f.level.startsWith("M") ? f.order - 1 : f.level.startsWith("B") ? -Number(f.level.slice(1)) : Number(f.level.replace("F", "")) - 1,
      intermediate: f.level.startsWith("M"), elevationM: null, elevationSource: "unknown" as const, renderElevationM: plan.height(f.level), displayNames: [{ lang: "ja", text: `${store.name.ja} ${f.level}` }, { lang: "en", text: `${store.name.en} ${f.level}` }] }))],
    nodes: [...bundle.nodes, ...nodes], edges: [...bundle.edges, ...edges],
    pois: bundle.pois.map(p => p.id !== plan.input.poiId ? p : { ...p, floorId: goal.floorId, displayPosition: goal.position, connectorNodeIds: [goal.id], aliases: [...p.aliases, { lang: "ja", text: "デパ地下" }, { lang: "en", text: `${store.name.en} food hall` }], evidence, notes: [{ lang: "ja", text: "生成された店内プレビュー。通路・売場位置は実測ではありません。" }, { lang: "en", text: "Generated interior preview; aisles and tenant positions are illustrative." }] }),
  };
}
