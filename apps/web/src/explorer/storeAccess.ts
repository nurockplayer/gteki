// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import type { Edge, Node, StationBundle, Vec3N } from "@gteki/schema";
import type { AtlasStore, AtlasText } from "./storeAtlas.ts";

/** Renderer x, y, z (east, up, south) in metres. */
export type AccessPoint = readonly [number, number, number];
export type StoreDoor = {
  level: string; name: AtlasText; point: AccessPoint;
  /** Renderer x, z unit direction into the store, as the interior builder uses it. */
  inward?: readonly [number, number];
  /** https page the door position was read from; absent for modeled doors with no committed source. */
  source?: string; checked?: string;
  /** The committed placement note, verbatim (English). */
  placement?: string;
};
export type StoreAccess = {
  doors: StoreDoor[];
  /** Paraphrase of the official access page in `source`; never a modeled route. */
  advice?: AtlasText;
  source?: string;
  /** From the store's mapped station exit (`AtlasStore.exitPoiId`) to `doors[0]`, along authored preview segments only. */
  approach?: ReadonlyArray<AccessPoint>;
};

/**
 * Store access: the modeled doors of one atlas store and, where the committed data draws one, the authored street
 * approach from its mapped station exit to the first door.
 *
 * Doors are exactly the interior builder's `plan.input.entrances` (same points, heights from `plan.height`, same
 * inward rule); none is skipped or added. The approach is read from the station's own preview bundle, built here
 * from the untouched public bundle (or the `?next=1` bundle as it is, which already carries the preview) and never
 * returned. Authored preview nodes are the ones the department-store builders name `depato-…`; every other node is
 * the station's own. The approach walks back from the door along authored walk edges (each step must be the only
 * one), until it reaches a station node, which must be the exit node of the store's mapped exit POI. So both
 * bundles give the same approach. The drawn line must be continuous: each edge's geometry starts where the last one
 * ended, the first at the exit node and the last at the door. Anything else (a station-side passage tie, a detached
 * door past an unmodeled section, an ambiguous fork, a break in the geometry, a store the atlas leaves unmapped)
 * yields doors only. No edge is added and no route changes.
 */

/** The parts of a department-store preview layout this file reads. `DepatoLayout` satisfies it. */
interface AccessLayout {
  input: { store: { id: string }; entrances: readonly PlanEntrance[] };
  bounds: { front: number };
  height(level: string): number;
}
type PlanEntrance = {
  level: string; point: readonly [number, number]; outsideNode: string; inward?: readonly [number, number];
  // Rollout rows spread their entrance record into the plan, so these ride along when the data has them.
  source?: unknown; checkedAt?: unknown; placement?: unknown;
};
type StationAccessSource = { layouts: readonly AccessLayout[]; preview: StationBundle };

const hasPreview = (bundle: StationBundle) => bundle.nodes.some(n => isAuthored(n.id));

const adapters = new Map<string, (bundle: StationBundle) => Promise<StationAccessSource>>([
  ["ikebukuro", async bundle => {
    const { ikebukuroDepatoLayouts, previewBundle } = await import("../../../../stations/ikebukuro/scene/depato/pilot.ts");
    return { layouts: ikebukuroDepatoLayouts(), preview: hasPreview(bundle) ? bundle : previewBundle(bundle) };
  }],
  ["shinjuku", async bundle => {
    const { layouts, depatoPreviewBundle } = await import("../../../../stations/shinjuku/scene/depato.ts");
    return { layouts, preview: hasPreview(bundle) ? bundle : depatoPreviewBundle(bundle) };
  }],
]);

/**
 * Official access pages, verified 2026-12-15 JST unless a row says otherwise. Advice paraphrases them; it names no
 * number or direction they do not. `toeiLine` rows get TOEI_LINE only while an approach is drawn: the Shinjuku
 * approaches start at an unnumbered Toei exit of the station data, never at a gate or exit the page names.
 */
type Official = { source: string; advice: AtlasText; toeiLine?: true };
const TOEI_LINE: AtlasText = {
  ja: "点線は都営線の出口からの参考経路です。起点は公式案内の指定ではありません。",
  en: "The dashed line is illustrative. Its starting point at a Toei exit was chosen for this preview.",
};
const LUMINE_SHINJUKU: Official = { source: "https://www.lumine.ne.jp/shinjuku/access/index.html", toeiLine: true, advice: {
  ja: "公式案内（ルミネ新宿1・2共通）：JR・小田急線・京王線の南口、京王線ルミネ口（直結）、京王新線・都営新宿線・大江戸線の京王新線口から。",
  en: "Official access (shared LUMINE Shinjuku 1/2 guide): the JR, Odakyu or Keio South Exit; the Keio Line LUMINE Exit (direct); or the Keio New Line Exit from the Keio New Line and Toei Shinjuku and Oedo lines.",
} };
const ISETAN_SHINJUKU: Official = { source: "https://www.mistore.jp/store/shinjuku/access.html", advice: {
  ja: "公式案内（伊勢丹新宿店への案内で、特定の入口ではありません）：新宿三丁目駅の丸ノ内線伊勢丹方面改札、または副都心線新宿三丁目交差点改札から。",
  en: "Official access (to the Isetan Shinjuku store, not a specific door): at Shinjuku-sanchome, the Marunouchi Line Isetan-side gate or the Fukutoshin Line Shinjuku-sanchome Crossing gate.",
} };
const OFFICIAL = new Map<string, Official>([
  ["tobu-ikebukuro", { source: "https://www.tobu-dept.jp/sp/ikebukuro/access/", advice: {
    ja: "公式案内：池袋駅西口に直結。JR中央1・2改札、東武東上線中央1・2改札から。18番出口からの点線はプレビュー用の作図で、公式の経路ではありません。",
    en: "Official access: directly linked to Ikebukuro Station's West Exit, from the JR Central 1/2 gates or the Tobu Tojo Line Central 1/2 gates. The dashed line from Exit 18 is a preview drawing, not an official route.",
  } }],
  ["takashimaya-shinjuku", { source: "https://www.takashimaya.co.jp/shinjuku/access/", advice: {
    ja: "公式案内：JR新宿駅の新南改札・ミライナタワー改札から。副都心線新宿三丁目駅からは地下1階の地下鉄入口へ（この地図には入口がありません）。",
    en: "Official access: from the JR Shinjuku New South or Miraina Tower gates. From Shinjuku-sanchome (Fukutoshin Line), use the B1 subway entrance (not on this map).",
  } }],
  // Re-checked 2026-12-17 JST: the page also lists JR 中央西口（京王口） and Odakyu 地下西口改札.
  ["keio-shinjuku", { source: "https://www.keionet.com/info/shinjuku/access/", toeiLine: true, advice: {
    ja: "公式案内：京王線は「京王百貨店口」、都営線は「JR新宿駅寄り出口」から。JR中央西口（京王口）、小田急線地下西口改札からも。",
    en: "Official access: from the Keio Department Store gate on the Keio Line, or the exit toward JR Shinjuku Station on the Toei lines. Also from JR's Central West Exit (Keio Exit) or the Odakyu Underground West Gate.",
  } }],
  // Checked 2026-12-17 JST. One joint page for both buildings, so both carry it word for word.
  ["lumine-1-shinjuku", LUMINE_SHINJUKU],
  ["lumine-2-shinjuku", LUMINE_SHINJUKU],
  // Checked 2026-12-17 JST.
  ["newoman-shinjuku", { source: "https://www.newoman.jp/shinjuku/access/", toeiLine: true, advice: {
    ja: "公式案内：JRミライナタワー改札・甲州街道改札・新南改札から。",
    en: "Official access: from the JR Miraina Tower, Koshu-kaido or New South gates.",
  } }],
  // Checked 2026-12-17 JST. Store-wide directions for both buildings; the time-limited front gate is left out.
  ["isetan-shinjuku-main", ISETAN_SHINJUKU],
  ["isetan-shinjuku-mens", ISETAN_SHINJUKU],
  // Checked 2026-12-17 JST: the accessibility guide names the B1 entrance on the Metro Promenade. Arrival only.
  ["shinjuku-marui-main", { source: "https://www.0101.co.jp/003/access/", toeiLine: true, advice: {
    ja: "公式案内：新宿三丁目駅からはメトロプロムナードの地下1階入口へ（この地図には入口がありません）。",
    en: "Official access: from Shinjuku-sanchome, the B1 entrance on the Metro Promenade (not on this map).",
  } }],
  // Checked 2026-12-17 JST: the lift access guide's own route. Not a nearest-exit claim.
  ["shinjuku-marui-annex", { source: "https://www.0101.co.jp/005/access/", toeiLine: true, advice: {
    ja: "公式案内（エレベーター利用の経路）：新宿三丁目駅（丸ノ内線・副都心線）B4出口から地上へ出て、新宿三丁目交差点を渡り新宿通りのアネックスへ。",
    en: "Official access (its lift-user route): from Shinjuku-sanchome (Marunouchi/Fukutoshin lines), Exit B4 to the street, then cross at the Shinjuku-sanchome intersection to the annex on Shinjuku-dori.",
  } }],
  ["seibu-ikebukuro", { source: "https://www.sogo-seibu.jp/ikebukuro/access/", advice: {
    ja: "公式案内：本館は駅の東側。JR南改札、または西武線の地下1階改札から。",
    en: "Official access: the main building is on the station's east side, from the JR South Gate or the Seibu Line B1 gate.",
  } }],
  ["lumine-ikebukuro", { source: "https://www.lumine.ne.jp/ikebukuro/access/", advice: {
    ja: "公式案内：JR南改札を出て正面右手。",
    en: "Official access: ahead on the right as you leave the JR South Gate.",
  } }],
  // The same operator page the 1F door was read from.
  ["esola-ikebukuro", { source: "https://www.metropro-sc.jp/esola-ikebukuro/shop/page.jsp?id=2", advice: {
    ja: "公式案内：JR南改札を出て右へ約70m。有楽町線は南通路西改札が入口のそば。",
    en: "Official access: from the JR South Gate, go right about 70 m. On the Yurakucho Line, the South Passage West gate is near the entrance.",
  } }],
]);

/**
 * Door names, `${store id}\u0000${level}`, each the name or cue its committed source gives, with the level first.
 * A name applies only to a sourced door whose placement note still carries `cue`, or whose source is still `source`;
 * otherwise the door keeps the plain level name. Never used for a modeled door.
 */
const DOOR_NAMES = new Map<string, AtlasText & ({ cue: string } | { source: string })>([
  // Shinjuku: depato-rollout.json entrance.placement, read 2026-11-25 JST.
  ["takashimaya-shinjuku\u00001F", { ja: "1F 明治通り口", en: "1F Meiji-dori entrance", cue: "1F Meiji-dori entrance" }],
  ["keio-shinjuku\u00001F", { ja: "1F 南側入口", en: "1F south entrance", cue: "south-side entrance" }],
  ["odakyu-shinjuku\u00001F", { ja: "1F 正面入口", en: "1F front entrance", cue: "1F front entrance" }],
  ["isetan-shinjuku-main\u00001F", { ja: "1F A入口", en: "1F Door A", cue: "door A" }],
  ["isetan-shinjuku-mens\u00001F", { ja: "1F N入口", en: "1F Door N", cue: "door N" }],
  ["newoman-shinjuku\u00001F", { ja: "1F 入口（ブルーボトルコーヒー横）", en: "1F entrance by Blue Bottle Coffee", cue: "beside Blue Bottle Coffee" }],
  ["lumine-1-shinjuku\u00001F", { ja: "1F 入口（エレベーター横）", en: "1F entrance by the lift", cue: "entrance beside the lift" }],
  ["lumine-2-shinjuku\u00001F", { ja: "1F 通り側入口", en: "1F street entrance", cue: "street entrance" }],
  ["lumine-est-shinjuku\u00001F", { ja: "1F 東側入口", en: "1F east-side entrance", cue: "midway along the east side" }],
  ["shinjuku-marui-main\u00001F", { ja: "1F 入口（Apple横）", en: "1F entrance by Apple", cue: "doorway beside Apple" }],
  ["shinjuku-marui-annex\u00001F", { ja: "1F 入口（ゴジラ・ストア横）", en: "1F entrance by the Godzilla Store", cue: "street doors between the Godzilla Store" }],
  // Ikebukuro: Esola's rollout placement; LUMINE's 1F guide street access and PARCO's street frontage photos (DOOR_SOURCES).
  ["esola-ikebukuro\u00001F", { ja: "1F 西側入口", en: "1F west entrance", cue: "west facade" }],
  ["lumine-ikebukuro\u00001F", { ja: "1F 通り側入口", en: "1F street entrance", source: "https://www.lumine.ne.jp/uploads/pdfs/lumine/000064/000064/261101.pdf" }],
  ["ikebukuro-pparco\u00001F", { ja: "1F 通り側入口", en: "1F street entrance", source: "https://www.parco.co.jp/parcomi/ikebukuro/media/07/" }],
]);

/** Door sources the plan does not carry, `${store id}\u0000${level}`, each from committed project evidence. */
const DOOR_SOURCES = new Map<string, { source: string; checked: string }>([
  // pilot.ts luminePlan: the 1F door is fitted to the street access in the official 1F guide (2026-11-25 JST).
  ["lumine-ikebukuro\u00001F", { source: "https://www.lumine.ne.jp/uploads/pdfs/lumine/000064/000064/261101.pdf", checked: "2026-11-25 JST" }],
  // depato-rollout.json streetApproach.frontage; pilot.ts accessEvidence checkedDate 2026-11-25.
  ["ikebukuro-pparco\u00001F", { source: "https://www.parco.co.jp/parcomi/ikebukuro/media/07/", checked: "2026-11-25 JST" }],
]);

const cache = new WeakMap<StationBundle, Promise<StationAccessSource>>();

/** Doors and approach of one atlas store; null when the station has no adapter or the store no modeled layout. */
export async function loadStoreAccess(stationKey: string, bundle: StationBundle, store: AtlasStore): Promise<StoreAccess | null> {
  const adapter = adapters.get(stationKey);
  if (!adapter) return null;
  let pending = cache.get(bundle);
  if (!pending) {
    pending = adapter(bundle);
    cache.set(bundle, pending);
    pending.catch(() => cache.delete(bundle));
  }
  const { layouts, preview } = await pending;
  const layout = layouts.find(l => l.input.store.id === store.id);
  return layout ? storeAccess(layout, preview, bundle, store) : null;
}

/** Builds one store's access from its layout and preview bundle. Exported for tests; the app calls `loadStoreAccess`. */
export function storeAccess(layout: AccessLayout, preview: StationBundle, bundle: StationBundle, store: AtlasStore): StoreAccess | null {
  const doors = layout.input.entrances.map(e => door(layout, store.id, e));
  if (!doors.length) return null;
  const official = OFFICIAL.get(store.id);
  const found = approach(layout, preview, bundle, store);
  // The approach ends at doors[0]; a store has at most one approach door.
  if (found && found.door > 0) doors.unshift(...doors.splice(found.door, 1));
  const advice = official && (official.toeiLine && found ? { ja: official.advice.ja + TOEI_LINE.ja, en: `${official.advice.en} ${TOEI_LINE.en}` } : official.advice);
  return { doors, ...(official ? { source: official.source, advice: advice! } : {}), ...(found ? { approach: found.points } : {}) };
}

function door(layout: AccessLayout, storeId: string, e: PlanEntrance): StoreDoor {
  const side = DOOR_SOURCES.get(`${storeId}\u0000${e.level}`);
  const source = safeSource(e.source) ?? side?.source;
  const checked = typeof e.checkedAt === "string" ? e.checkedAt : side?.checked;
  // Same rule as depatoBundle: a door on the plan front faces south, any other east-side door faces west.
  const front = Math.abs(e.point[1] - layout.bounds.front) < 0.1;
  const inward = e.inward ?? (front ? [0, 1] as const : [-1, 0] as const);
  const placement = typeof e.placement === "string" ? e.placement : undefined;
  return {
    level: e.level,
    name: source ? doorName(storeId, e.level, source, placement) : { ja: `${e.level} 入口（参考位置）`, en: `${e.level} entrance (modeled)` },
    point: [e.point[0], layout.height(e.level), e.point[1]],
    inward: [inward[0], inward[1]],
    ...(source ? { source } : {}), ...(checked && source ? { checked } : {}),
    ...(placement ? { placement } : {}),
  };
}

function doorName(storeId: string, level: string, source: string, placement: string | undefined): AtlasText {
  const named = DOOR_NAMES.get(`${storeId}\u0000${level}`);
  const holds = named && ("cue" in named ? !!placement?.includes(named.cue) : named.source === source);
  return holds ? { ja: named.ja, en: named.en } : { ja: `${level} 入口`, en: `${level} entrance` };
}

const safeSource = (v: unknown): string | undefined => {
  if (typeof v !== "string") return undefined;
  try { return new URL(v).protocol === "https:" ? v : undefined; } catch { return undefined; }
};

const MAX_STEPS = 64;
const SAME = 1e-6;
const same = (a: AccessPoint, b: AccessPoint) => Math.abs(a[0] - b[0]) < SAME && Math.abs(a[1] - b[1]) < SAME && Math.abs(a[2] - b[2]) < SAME;

function approach(layout: AccessLayout, preview: StationBundle, bundle: StationBundle, store: AtlasStore): { door: number; points: AccessPoint[] } | null {
  if (!store.exitPoiId) return null;
  const exitPoi = bundle.pois.find(p => p.id === store.exitPoiId && p.category === "exit");
  if (!exitPoi) return null;
  const nodes = new Map(preview.nodes.map(n => [n.id, n]));
  const authored = preview.edges.filter(e => (isAuthored(e.from) || isAuthored(e.to)) && e.mode === "walk" && !e.closed && !e.paid);
  for (const [i, entrance] of layout.input.entrances.entries()) {
    if (!isAuthored(entrance.outsideNode)) continue;
    const target: AccessPoint = [entrance.point[0], layout.height(entrance.level), entrance.point[1]];
    // The builder's threshold edge: outside node → the door node at the door's own point.
    const doorEdge = authored.find(e => e.from === entrance.outsideNode && same(rendererOf(nodes.get(e.to)?.position), target));
    if (!doorEdge) continue;
    const chain: { edge: Edge; from: string }[] = [{ edge: doorEdge, from: entrance.outsideNode }];
    const seen = new Set([doorEdge.to, entrance.outsideNode]);
    let current = entrance.outsideNode;
    while (isAuthored(current) && chain.length <= MAX_STEPS) {
      const here = current;
      const back = authored.filter(e => (e.from === here || e.to === here) && !seen.has(e.from === here ? e.to : e.from) && streetSide(nodes.get(e.from === here ? e.to : e.from)));
      if (back.length !== 1) break;
      const prev = back[0]!.from === here ? back[0]!.to : back[0]!.from;
      chain.unshift({ edge: back[0]!, from: prev });
      seen.add(prev);
      current = prev;
    }
    const exit = nodes.get(current);
    if (!exit || isAuthored(current) || exit.kind !== "exit" || !exitPoi.connectorNodeIds.includes(current)) continue;
    const points = continuous(chain, nodes, exit, target);
    if (points) return { door: i, points };
  }
  return null;
}

/**
 * The chain's polyline, or null where it would bridge a break: every edge needs two or more finite points and
 * starts where the previous edge ended (the first at the exit node, at its stored or render height), and the last
 * ends at the door. Only repeated joints are dropped; no point is moved or added.
 */
function continuous(chain: ReadonlyArray<{ edge: Edge; from: string }>, nodes: ReadonlyMap<string, Node>, exit: Node, target: AccessPoint): AccessPoint[] | null {
  const starts = [rendererOf(exit.position), ...(exit.renderZ !== undefined ? [rendererOf({ ...exit.position, z: exit.renderZ })] : [])];
  const points: AccessPoint[] = [];
  for (const { edge, from } of chain) {
    const a = nodes.get(edge.from), b = nodes.get(edge.to);
    const raw = edge.geometry && edge.geometry.length >= 2 ? edge.geometry : a && b ? [a.position, b.position] : [];
    const run = (edge.from === from ? raw : [...raw].reverse()).map(rendererOf);
    if (run.length < 2 || !run.every(q => q.every(Number.isFinite))) return null;
    const joint = points.at(-1);
    if (joint ? !same(joint, run[0]!) : !starts.some(s => same(s, run[0]!))) return null;
    for (const q of run) if (!points.length || !same(points.at(-1)!, q)) points.push(q);
  }
  return points.length >= 2 && same(points.at(-1)!, target) ? points : null;
}

/** Nodes the department-store preview builders add; every station node keeps its own, non-`depato-` id. */
const isAuthored = (id: string) => id.startsWith("depato-");

/** A street-side step: a station node (where the walk stops) or an authored node that is not inside a store. */
const streetSide = (node: Node | undefined) => !!node && (!isAuthored(node.id) || node.inOut !== "inside");

const rendererOf = (p: Vec3N | undefined): AccessPoint => p ? [p.x, p.z ?? Number.NaN, -p.y] : [Number.NaN, Number.NaN, Number.NaN];
