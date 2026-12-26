// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import type { Node, Poi, StationBundle } from "@gteki/schema";
import type { DepatoLayout } from "../../../../stations/ikebukuro/scene/depato/layout.ts";

export type AtlasText = { ja: string; en: string };
/** A directory listing. `zone` is the source zone_text verbatim; `paid` marks listings inside the ticket gates. */
export type AtlasTenant = AtlasText & { zone?: string; paid?: boolean };
export type AtlasCoverage = "complete" | "partial" | "unknown";
export type AtlasRef = { label: AtlasText; source: string };
export type AtlasFloor = {
  level: string; label: AtlasText; elevation: number; footprint: readonly (readonly [number, number])[]; tenants: readonly AtlasTenant[];
  coverage?: AtlasCoverage; source?: string; read?: string; refs?: readonly AtlasRef[];
  /** Preview only: an isolated display hall of a guide floor the ordinary preview does not model; no entrance, no vertical link. */
  exhibit?: true;
};
/** A floor-guide row without a 3D plate. */
export type AtlasDirectoryFloor = Omit<AtlasFloor, "elevation" | "footprint">;
/** `floors` are the modeled plates. `directoryFloors`, when present, is the store's whole floor guide low to high: each modeled
 * floor once (as in `floors`), plus the guide's other sections, which may repeat a level (Seibu's annex). Absent when all are modeled. */
export type AtlasStore = {
  id: string; poiId: string; name: AtlasText; floors: readonly AtlasFloor[]; exitPoiId: string | null; directoryFloors?: readonly AtlasDirectoryFloor[];
  /** The exit official maps print beside the store when the walking graph does not reach it: a name to show, never a route. */
  namedExitPoiId?: string;
};

type SourceTenant = AtlasText & { zone_text?: string; category?: string };
type SourceFloor = { level: string; label: AtlasText; tenants: readonly SourceTenant[]; tenant_coverage?: string; source?: string; read?: string; order?: number; category?: string };

/** The parts of a department-store preview layout the atlas reads. `DepatoLayout` satisfies it. */
interface AtlasLayoutSource {
  input: { store: { id: string; name: AtlasText }; poiId: string; paidListings?: Record<string, number>; entrances?: readonly { outsideNode: string }[] };
  floors: readonly SourceFloor[];
  /** Renderer y of a level's floor plate. */
  height(level: string): number;
  /** The authored plate of a level, footprint in renderer x, z (east, south) metres. */
  plate(level: string): { footprint: readonly (readonly [number, number])[] };
}

/** Store id → the station exit node its committed street approach starts from, or null when no reliable one exists. */
type ApproachExits = ReadonlyMap<string, string | null>;

/** `${store id}\u0000${level}` → the directory sections merged into that floor, from committed source. */
type FloorSections = ReadonlyMap<string, readonly SourceFloor[]>;

/** Store id → its committed floor guide in source order, modeled or not. */
type FloorGuides = ReadonlyMap<string, readonly SourceFloor[]>;

type StationAtlasSource = { layouts: readonly AtlasLayoutSource[]; exits: ApproachExits; flagships: readonly string[]; sections?: FloorSections; guides?: FloorGuides };

// Ikebukuro approach exits, each from committed station source. A store is mapped only where its preview
// approach and its shipped POI connector name the same exit; a station-side passage tie is not an exit.
const IKEBUKURO_APPROACH_EXITS: ApproachExits = new Map([
  // pilot.ts tobuRoute: preview sidewalk from the Exit 18 stair top to the 1F door; shop-ikb-tobudept's connector is x18.
  // The B1 station tie stays skipped (#2238), so no B1 shortcut is implied.
  ["tobu-ikebukuro", "x18"],
  // At Exit 5, which has no node (NAMED_EXITS). shop-ikb-esola ties to the JR South Gate (g_jr_s); a gate tie is not an exit.
  ["esola-ikebukuro", null],
  // depato-rollout.json streetApproach.exit; shop-ikb-pparco's connector is x22.
  ["ikebukuro-pparco", "x22"],
  // The station tie is the B1 South Passage junction sp_e; the POI's x38 is a geometric nearest-exit guess.
  ["seibu-ikebukuro", null],
  // The B1 door ties to passage node n_h and the 1F street door has no exit approach; the POI's x22 is a geometric guess.
  ["ikebukuro-parco", null],
  // shop-ikb-lumine ties to the JR South Gate (g_jr_s, the access page's wording); a gate tie is not an exit, and the
  // preview's x15 street approach is authored, not sourced.
  ["lumine-ikebukuro", null],
]);

/** Store id → the exit POI printed beside it on an official map, for a store whose exit is not in the walking graph. */
const NAMED_EXITS: ReadonlyMap<string, string> = new Map([
  // Tokyo Metro's station map, as of 2026.10, read by eye 2026-12-24 JST; its accessibility page still prints the old number 4.
  // https://www.tokyometro.jp/station/ikebukuro/yardmap/index_print.html
  ["esola-ikebukuro", "exit-5"],
]);

const adapters = new Map<string, () => Promise<StationAtlasSource>>([
  ["ikebukuro", async () => {
    const [{ ikebukuroDepatoLayouts }, directory] = await Promise.all([
      import("../../../../stations/ikebukuro/scene/depato/pilot.ts"),
      import("../../../../stations/ikebukuro/data/depato-floors.json"),
    ]);
    // The preview models a few levels per store; the directory lists the rest of the same committed floor guide.
    const guides = new Map(directory.default.stores.map(st => [st.id, st.floors] as const));
    return { layouts: ikebukuroDepatoLayouts(), exits: IKEBUKURO_APPROACH_EXITS, flagships: ["tobu-ikebukuro"], guides };
  }],
  ["shinjuku", async () => {
    const [{ layouts }, rollout, directory] = await Promise.all([
      import("../../../../stations/shinjuku/scene/depato.ts"),
      import("../../../../stations/shinjuku/data/depato-rollout.json"),
      import("../../../../stations/shinjuku/data/depato-floors.json"),
    ]);
    // Each store's documented street approach starts at a modeled exit node (Exit 1, 3 or 4).
    const exits = new Map(rollout.default.stores.map(row => [row.id, row.streetApproach.exitNode] as const));
    // NEWoMan 2F merges four directory sections; keep each one's own source.
    const newoman = directory.default.stores.find(st => st.id === "newoman-shinjuku");
    const sections = new Map([["newoman-shinjuku\u00002F", (newoman?.floors ?? []).filter(f => f.level === "2F")]]);
    return { layouts, exits, flagships: ["takashimaya-shinjuku", "keio-shinjuku"], sections };
  }],
  // Every building of the committed directory with a PLATEAU outline. None is tied to a station exit: no walking data covers them.
  ["tokyo", async () => {
    const { tokyoAtlasLayouts } = await import("../../../../stations/tokyo/scene/depato.ts");
    return { layouts: tokyoAtlasLayouts, exits: new Map(), flagships: ["daimaru-tokyo", "tokyo-ichibangai", "kitte-marunouchi"] };
  }],
]);

/** Modeled department stores of one station, flagships first, floors low to high. Station code loads on demand.
 * `includeExhibits` (the app passes true only under `?next=1`) may append validated upper exhibit halls; see `withExhibits`. */
export async function loadStoreAtlas(stationKey: string, bundle: StationBundle, includeExhibits = false): Promise<AtlasStore[]> {
  const adapter = adapters.get(stationKey);
  if (!adapter) return [];
  const source = await adapter();
  const { layouts, exits, flagships, sections, guides } = source;
  const stores = atlasStores(layouts, exits, flagships, bundle, sections, guides);
  return includeExhibits ? (await withExhibits(stationKey, source, stores, bundle)).stores : stores;
}

/** The validated plan behind an atlas `exhibit` floor, for the interior renderer; null unless the opted-in atlas lists that floor. */
export async function loadExhibitPlan(stationKey: string, bundle: StationBundle, storeId: string, level: string): Promise<DepatoLayout | null> {
  const adapter = EXHIBIT_LEVELS.get(storeId)?.includes(level) ? adapters.get(stationKey) : undefined;
  if (!adapter) return null;
  const source = await adapter();
  const stores = atlasStores(source.layouts, source.exits, source.flagships, bundle, source.sections, source.guides);
  return (await withExhibits(stationKey, source, stores, bundle)).plans.get(`${storeId}\u0000${level}`) ?? null;
}

// Only detached, PLATEAU-bounded upper halls. Esola 9F is partial. The main PARCO mezzanine
// cannot fit between 1F and 2F at the preview storey height and remains directory-only.
const parcoLevels = ["2F", "3F", "4F", "5F", "6F", "7F", "8F"];
const SEIBU_MAIN = "https://www.sogo-seibu.jp/ikebukuro/floor-guide";
const EXHIBIT_LEVELS: ReadonlyMap<string, readonly string[]> = new Map([
  ["seibu-ikebukuro", ["2F", "3F", "4F", "5F", "6F", "7F"]],
  ["ikebukuro-parco", parcoLevels],
  ["ikebukuro-pparco", parcoLevels],
  ["esola-ikebukuro", ["2F", "3F", "4F", "5F", "6F", "7F", "8F"]],
  ["lumine-ikebukuro", ["2F", "3F", "4F", "5F", "6F", "7F", "8F", "9F", "10F"]],
]);

/** Real Ikebukuro with every ordinary store preview composed in: each door's outside node and each modeled level's aisle. */
function ikebukuroPreview(bundle: StationBundle, layouts: readonly AtlasLayoutSource[]) {
  const ids = new Set(bundle.nodes.map(n => n.id));
  return bundle.station?.id === "ikebukuro" && layouts.length > 0 && layouts.every(l => (l.input.entrances ?? []).every(e => ids.has(e.outsideNode))
    && l.floors.every(f => ids.has(`depato-${l.input.store.id}-${f.level}-aisle`)));
}

/** Appends exhibit floors above a candidate store's modeled ones, rising in guide order; each is one complete guide row that
 * `directoryFloors` already lists identically. The bundle, exits, directory rows and other stores are left as they are. */
async function withExhibits(stationKey: string, source: StationAtlasSource, stores: AtlasStore[], bundle: StationBundle) {
  const plans = new Map<string, DepatoLayout>();
  if (stationKey !== "ikebukuro" || !source.guides || !ikebukuroPreview(bundle, source.layouts)) return { stores, plans };
  const { upperGalleryPlan } = await import("../../../../stations/ikebukuro/scene/depato/upper-gallery.ts");
  const out = stores.map(store => {
    const levels = EXHIBIT_LEVELS.get(store.id), layout = source.layouts.find(l => l.input.store.id === store.id), guide = source.guides!.get(store.id);
    if (!levels || !layout || !guide || !store.directoryFloors) return store;
    const orderOf = (level: string) => guide.find(g => g.level === level && (store.id !== "seibu-ikebukuro" || g.source === SEIBU_MAIN))?.order ?? NaN;
    let top = Math.max(...store.floors.map(f => f.elevation)), order = Math.max(...store.floors.map(f => orderOf(f.level)));
    if (!Number.isFinite(top) || !Number.isFinite(order)) return store;
    const added: AtlasFloor[] = [];
    for (const level of levels) {
      if (store.floors.some(f => f.level === level)) continue;
      const plan = upperGalleryPlan(store.id, level);
      const floor = plan && exhibitFloor(store, layout, guide, level, plan);
      if (!plan || !floor || !(floor.elevation - top > PLANE_GAP) || !(orderOf(level) > order)) continue;
      added.push(floor);
      plans.set(`${store.id}\u0000${level}`, plan);
      top = floor.elevation; order = orderOf(level);
    }
    return added.length ? { ...store, floors: [...store.floors, ...added] } : store;
  });
  return { stores: out, plans };
}

/** One exhibit floor, or null for a missing, repeated, partial, wrong-store, mismatched, connected or unbounded plan. */
function exhibitFloor(store: AtlasStore, layout: AtlasLayoutSource, guide: readonly SourceFloor[], level: string, plan: DepatoLayout): AtlasFloor | null {
  // Only the separately sourced, explicitly labelled Seibu annex repeats levels.
  // Ignore it for plate ownership only. Other repeats still veto the exhibit.
  const seibu = store.id === "seibu-ikebukuro";
  const candidate = (r: Pick<SourceFloor, "level" | "source" | "label">) => r.level === level &&
    !(seibu && r.source === SEIBU_MAIN + "/annex-bookstore" && /^別館/u.test(r.label.ja) && /^Annex\b/i.test(r.label.en));
  const rows = guide.filter(candidate), listed = store.directoryFloors!.filter(candidate);
  const { input } = plan, only = plan.floors[0], src = rows[0];
  if (!src || rows.length !== 1 || listed.length !== 1 || coverageOf(src.tenant_coverage) !== "complete") return null;
  if (seibu && (src.source !== SEIBU_MAIN || /^別館/u.test(src.label.ja) || /^Annex\b/i.test(src.label.en) ||
    !src.read || !src.tenants.length || src.tenants.length !== listed[0]!.tenants.length || input.flights)) return null;
  if (input.store.id !== store.id || input.poiId !== store.poiId || plan.floors.length !== 1 || only?.level !== level) return null;
  if (input.entrances.length || input.lift || input.lifts?.length || input.tobuLift || input.upperBank || guideKey(only) !== guideKey(src)) return null;
  const elevation = plan.height(level), footprint = plan.plate(level).footprint;
  if (!Number.isFinite(elevation) || !validFootprint(footprint)) return null;
  // Built exactly as guideFloors builds this unmodeled row, so the listing and its chips stay the ones the directory shows.
  const row: AtlasDirectoryFloor = { level, label: text(src.label), tenants: directory(src.tenants, layout.input.paidListings?.[level] ?? 0), ...provenance(src, undefined) };
  if (JSON.stringify(row) !== JSON.stringify(listed[0])) return null;
  return { ...row, elevation, footprint: footprint.map(([x, z]) => [x, z] as const), exhibit: true };
}

const guideKey = (f: SourceFloor) => JSON.stringify([f.level, f.order, f.category, f.label.ja, f.label.en, f.source ?? null, f.read ?? null,
  coverageOf(f.tenant_coverage) ?? null, f.tenants.map(t => [t.ja, t.en, t.zone_text ?? null, t.category])]);

/** Builds the atlas from layouts. Exported for tests; the app calls `loadStoreAtlas`. */
export function atlasStores(layouts: readonly AtlasLayoutSource[], exits: ApproachExits, flagships: readonly string[], bundle: StationBundle, sections: FloorSections = new Map(), guides: FloorGuides = new Map()): AtlasStore[] {
  const nodes = new Map(bundle.nodes.map(n => [n.id, n]));
  const pois = new Map(bundle.pois.map(p => [p.id, p]));
  const seen = new Set<string>();
  const stores: AtlasStore[] = [];
  for (const layout of layouts) {
    const { store, poiId } = layout.input;
    const poi = pois.get(poiId);
    if (seen.has(store.id) || !poi) continue;
    const floors = atlasFloors(layout, sections);
    if (!floors.length) continue;
    seen.add(store.id);
    const directoryFloors = guideFloors(layout, floors, guides.get(store.id));
    const named = NAMED_EXITS.get(store.id);
    stores.push({ id: store.id, poiId, name: text(store.name), floors, exitPoiId: approachExit(exits.get(store.id), poi, nodes, bundle.pois), ...(directoryFloors ? { directoryFloors } : {}),
      ...(named && pois.get(named)?.category === "exit" ? { namedExitPoiId: named } : {}) });
  }
  const rank = (id: string) => { const i = flagships.indexOf(id); return i < 0 ? flagships.length : i; };
  return stores.map((store, i) => ({ store, i })).sort((a, b) => rank(a.store.id) - rank(b.store.id) || a.i - b.i).map(({ store }) => store);
}

const PLANE_GAP = 0.01;

function atlasFloors(layout: AtlasLayoutSource, sections: FloorSections): AtlasFloor[] {
  const levels = new Set<string>();
  const floors: AtlasFloor[] = [];
  for (const floor of layout.floors) {
    if (!floor.level || levels.has(floor.level)) continue;
    levels.add(floor.level);
    const elevation = layout.height(floor.level);
    const footprint = layout.plate(floor.level).footprint;
    if (!Number.isFinite(elevation) || !validFootprint(footprint)) continue;
    floors.push({ level: floor.level, label: text(floor.label), elevation,
      footprint: footprint.map(([x, z]) => [x, z] as const),
      tenants: directory(floor.tenants, layout.input.paidListings?.[floor.level] ?? 0),
      ...provenance(floor, sections.get(`${layout.input.store.id}\u0000${floor.level}`)) });
  }
  floors.sort((a, b) => a.elevation - b.elevation);
  // Two levels on one plane would draw as one slab; keep the first listed. An invalid first listing of a
  // level is not replaced by a later repeat (annex sections repeat levels).
  const kept: AtlasFloor[] = [];
  for (const floor of floors) if (!kept.length || floor.elevation - kept.at(-1)!.elevation > PLANE_GAP) kept.push(floor);
  return kept;
}

/** The whole floor guide by source order. A level's first section is its modeled floor when there is one, as the preview
 * picks it; later sections of a level (annexes) and unmodeled levels are read from the guide by the same rules. Undefined
 * when every row is modeled, or when the guide lacks an order or a modeled level, so nothing is guessed. */
function guideFloors(layout: AtlasLayoutSource, floors: readonly AtlasFloor[], guide: readonly SourceFloor[] | undefined): AtlasDirectoryFloor[] | undefined {
  const rows = (guide ?? []).map((g, i) => ({ g, i })).filter(({ g }) => g.level);
  const first = new Map<string, number>();
  for (const { g, i } of rows) if (!first.has(g.level)) first.set(g.level, i);
  if (!rows.length || !rows.every(({ g }) => Number.isFinite(g.order)) || floors.some(f => !first.has(f.level))) return undefined;
  const modeled = new Map(floors.map(f => [f.level, f]));
  const out = rows.sort((a, b) => a.g.order! - b.g.order! || a.i - b.i).map(({ g, i }): AtlasDirectoryFloor => {
    const lead = first.get(g.level) === i, m = lead ? modeled.get(g.level) : undefined;
    if (m) { const { elevation: _e, footprint: _f, ...row } = m; return row; }
    return { level: g.level, label: text(g.label), tenants: directory(g.tenants, lead ? layout.input.paidListings?.[g.level] ?? 0 : 0), ...provenance(g, undefined) };
  });
  return out.length > floors.length ? out : undefined;
}

function validFootprint(points: readonly (readonly [number, number])[]) {
  if (points.length < 3 || !points.every(p => Number.isFinite(p[0]) && Number.isFinite(p[1]))) return false;
  let area = 0;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) area += points[j]![0] * points[i]![1] - points[i]![0] * points[j]![1];
  return Math.abs(area) / 2 >= 1;
}

const text = ({ ja, en }: AtlasText): AtlasText => ({ ja, en: en || ja });

function directory(tenants: readonly SourceTenant[], paidCount: number): AtlasTenant[] {
  const keys = new Set<string>();
  const out: AtlasTenant[] = [];
  tenants.forEach((raw, i) => {
    const t = text(raw);
    const zone = raw.zone_text?.trim() ? raw.zone_text : undefined;
    // The trailing paidCount listings are the fare-side ones.
    const paid = i >= tenants.length - paidCount;
    const key = `${t.ja}\u0000${t.en}\u0000${zone ?? ""}\u0000${paid}`;
    if (!t.ja.trim() || keys.has(key)) return;
    keys.add(key);
    out.push({ ...t, ...(zone ? { zone } : {}), ...(paid ? { paid: true } : {}) });
  });
  return out;
}

const COVERAGE_RANK: readonly AtlasCoverage[] = ["complete", "partial", "unknown"];
const coverageOf = (v: unknown): AtlasCoverage | undefined => COVERAGE_RANK.find(c => c === v);
const safeSource = (v: unknown): string | undefined => {
  if (typeof v !== "string") return undefined;
  try { return new URL(v).protocol === "https:" ? v : undefined; } catch { return undefined; }
};

/** Coverage, read date and source of a floor; a merged floor reports each section's source as a ref instead of one. */
function provenance(floor: SourceFloor, merged: readonly SourceFloor[] | undefined): Partial<AtlasFloor> {
  if (merged && merged.length > 1) {
    const refs = merged.flatMap(m => { const source = safeSource(m.source); return source ? [{ label: text(m.label), source }] : []; });
    const coverages = merged.map(m => coverageOf(m.tenant_coverage));
    const reads = new Set(merged.map(m => m.read));
    const coverage = coverages.includes(undefined) ? undefined : COVERAGE_RANK[Math.max(...coverages.map(c => COVERAGE_RANK.indexOf(c!)))];
    const read = reads.size === 1 ? [...reads][0] : undefined;
    return { ...(coverage ? { coverage } : {}), ...(read ? { read } : {}), ...(refs.length ? { refs } : {}) };
  }
  const coverage = coverageOf(floor.tenant_coverage), source = safeSource(floor.source);
  return { ...(coverage ? { coverage } : {}), ...(source ? { source } : {}), ...(floor.read ? { read: floor.read } : {}) };
}

/** The exit POI the store's approach starts from, only when the loaded bundle confirms it unambiguously. */
function approachExit(nodeId: string | null | undefined, store: Poi, nodes: ReadonlyMap<string, Node>, pois: readonly Poi[]): string | null {
  if (!nodeId || nodes.get(nodeId)?.kind !== "exit") return null;
  const stationExits = pois.filter(p => p.category === "exit");
  // The store's own connector must not name a different station exit. Preview store doors are exit-kind
  // nodes too, but no exit POI owns them, so they do not count as a disagreement.
  if (store.connectorNodeIds.some(id => id !== nodeId && stationExits.some(p => p.connectorNodeIds.includes(id)))) return null;
  const exits = stationExits.filter(p => p.connectorNodeIds.includes(nodeId));
  return exits.length === 1 ? exits[0]!.id : null;
}
