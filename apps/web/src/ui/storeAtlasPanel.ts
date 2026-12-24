/**
 * Department-store floor directory (2026-12-15 JST). Loaded on demand by the app shell, never with the cold
 * open: it lists the floors and published tenant names the store atlas data carries, and nothing else. No shop
 * is placed or routed to; the one route it offers ends at the real station exit the data links to a store.
 */
import type { AtlasDirectoryFloor, AtlasStore, AtlasTenant, AtlasText } from "../explorer/storeAtlas.ts";
import { annexGuide, bookNotice, seibuLevels, type SeibuWing } from "./seibuAnnex.ts";
import "./storeAtlasPanel.css";

export type AtlasLang = "ja" | "en";

const STR = {
  ja: {
    title: "百貨店フロア",
    preview: "参考",
    directoryOnly: "フロアガイドのみ",
    annex: "別館",
    close: "百貨店フロアを閉じる",
    store: "百貨店",
    floors: "フロア",
    find: "この百貨店でブランドを探す",
    findLabel: "この百貨店の掲載からブランドを探す",
    listings: "掲載テナント",
    count: (n: number) => `${n}件`,
    none: "このフロアの掲載テナント情報はありません。",
    noFloors: "この百貨店のフロア情報はありません。",
    noHits: (q: string) => `「${q}」はこの百貨店の掲載にありません。`,
    hits: (n: number) => `${n}件の一致`,
    loading: "フロア情報を読み込み中…",
    failed: "フロア情報を読み込めませんでした。",
    retry: "再試行",
    empty: "この駅で表示できる百貨店フロアはありません。",
    disclosure: "参考表示：形・配置はおおよそです。",
    routeScope: "ルートは駅出口までです（店舗・店内は案内しません）。",
    route: (exit: string) => `${exit}までのルート`,
    noExit: "この百貨店と結びつく駅出口が確認できないため、ルートは出していません。",
    selected: (store: string, level: string, n: number) => `${store} ${level}、掲載${n}件`,
    paid: "改札内",
    zone: (z: string) => (/^\d+$/.test(z) ? `案内番号 ${z}` : z),
    zoneTitle: (z: string) => `館内案内の区画：${z}（物理的な位置ではありません）`,
    partial: "この階の掲載は一部のみです。",
    unknownCoverage: "この階の掲載がどこまで網羅されているかは不明です。",
    source: "出典",
    read: (d: string) => `取得 ${d}`,
    inside: "店内を見る",
    insideLabel: (store: string, level: string) => `${store} ${level}の店内を3Dで見る（参考再現）`,
    zoom: "拡大",
    zoomLabel: (level: string) => `${level}を拡大表示（オフで百貨店全体）`,
    zoomOn: (level: string) => `${level}を拡大表示しています`,
    zoomOff: "百貨店全体を表示しています",
    access: "入口を確認",
    accessLabel: (store: string) => `${store}の入口を確認`,
    accessTitle: (store: string) => `${store}の入口`,
    accessBack: "フロア一覧へ戻る",
    accessLoading: "入口情報を読み込み中…",
    accessNone: "この百貨店の入口情報はまだありません。",
    accessFailed: "入口情報を読み込めませんでした。",
    doors: "入口を選ぶ",
    approachFull: "出口からの全景",
    approachNear: "入口に戻る",
    approachNote: "全景の点線は目安で、確認済みの経路ではありません。",
    checked: (d: string) => `確認 ${d}`,
    routeTo: (exit: string) => `駅構内のルートは駅出口（${exit}）までです。`,
    routeNone: "この百貨店と結びつく駅出口が確認できないため、駅構内のルートはありません。",
    illustrative: "点線・入口の位置・店内表示は参考の図示で、確認済みの経路ではありません。",
    officialSource: "出典：公式アクセス",
    doorSource: "出典：入口・フロア案内",
    gate: (gate: string) => `${gate}まで`,
    gateLabel: (gate: string) => `${gate}までの駅構内ルート（改札まで。店舗・店内は案内しません）`,
    gateNote: (gate: string) => `${gate}までの駅構内ルートです。改札から店舗・店内へは案内しません。`,
    gateLegend: (gate: string) => `「${gate}まで」は改札までのルートです（店舗・店内は案内しません）。`,
    gateExitNote: (gate: string) => `駅出口とは結びついていません。「入口を確認」から${gate}までのルート（改札まで）を選べます。`,
    annexAccess: "別館の入口位置は未確認のため、入口・ルートは表示していません。",
    gatePick: "改札を選ぶ",
    gateAgain: "改札を選び直してください",
    namedExit: (exit: string) => `出口は${exit}です。この出口は経路データにつながっていないため、出口までの経路はありません。`,
    gateUnder: (gate: string) => `「入口を確認」から${gate}までのルート（改札まで）を選べます。`,
    gateManyNote: (n: number) => `駅出口とは結びついていません。「入口を確認」から改札（${n}か所）を選び、改札までのルートを出せます。`,
    exhibit: "展示図・階高と売場位置は推定",
    exhibitKey: "展示図の階（階高・売場位置は推定）",
    exhibitTag: "展示図",
    exhibitNote: "展示図：フロアと掲載は公開フロア情報、建物の範囲はPLATEAUの外形です。階高・動線・売場の位置は不明で、図は推定です。ルート・入口は表示しません。",
  },
  en: {
    title: "Store floors",
    preview: "Preview",
    directoryOnly: "Directory only",
    annex: "Annex",
    close: "Close store floors",
    store: "Store",
    floors: "Floors",
    find: "Find a brand in this store",
    findLabel: "Find a brand in this store's listings",
    listings: "Listed tenants",
    count: (n: number) => `${n} listed`,
    none: "No tenant listings for this floor.",
    noFloors: "No floor information for this store.",
    noHits: (q: string) => `No listing in this store matches "${q}".`,
    hits: (n: number) => `${n} ${n === 1 ? "match" : "matches"}`,
    loading: "Loading store floors…",
    failed: "Couldn't load the store floors.",
    retry: "Retry",
    empty: "No store floors to show at this station.",
    disclosure: "Preview: outlines are approximate.",
    routeScope: "The route ends at the station exit, not the store or its interior.",
    route: (exit: string) => `Route to ${exit}`,
    noExit: "No station exit is reliably linked to this store, so no route is offered.",
    selected: (store: string, level: string, n: number) => `${store} ${level}, ${n} listed`,
    paid: "Inside gates",
    zone: (z: string) => (/^\d+$/.test(z) ? `Dir. no. ${z}` : z),
    zoneTitle: (z: string) => `Directory zone: ${z} (not a physical location)`,
    partial: "Listings for this floor are partial.",
    unknownCoverage: "How complete the listings are for this floor is unknown.",
    source: "Source",
    read: (d: string) => `Retrieved ${d}`,
    inside: "Look inside",
    insideLabel: (store: string, level: string) => `View ${store} ${level} in 3D (illustrative)`,
    zoom: "Zoom",
    zoomLabel: (level: string) => `Close-up of ${level} (off: whole store)`,
    zoomOn: (level: string) => `Showing ${level} close up`,
    zoomOff: "Showing the whole store",
    access: "Entrances",
    accessLabel: (store: string) => `Check the entrances of ${store}`,
    accessTitle: (store: string) => `${store} entrances`,
    accessBack: "Back to floors",
    accessLoading: "Loading entrance details…",
    accessNone: "No entrance details for this store yet.",
    accessFailed: "Couldn't load the entrance details.",
    doors: "Choose an entrance",
    approachFull: "Show approach",
    approachNear: "At entrance",
    approachNote: "The dashed approach in this view is approximate, not a verified path.",
    checked: (d: string) => `Checked ${d}`,
    routeTo: (exit: string) => `Station routing ends at the station exit (${exit}).`,
    routeNone: "No station exit is reliably linked to this store, so there is no station route.",
    illustrative: "The dotted line, door positions and interior views are illustrative, not verified paths.",
    officialSource: "Source: official access",
    doorSource: "Source: entrance / floor guide",
    gate: (gate: string) => `To ${gate} (gate only)`,
    gateLabel: (gate: string) => `Station route to ${gate} only; no directions to the store or inside it`,
    gateNote: (gate: string) => `Station route to the ${gate} only; no directions from the gate to the store or inside it.`,
    gateLegend: (gate: string) => `"To ${gate}" routes to the gate only, not to the store or its interior.`,
    gateExitNote: (gate: string) => `No station exit is linked to this store. Under Entrances you can route to the ${gate} (gate only).`,
    annexAccess: "Annex entrance locations are unverified, so no entrances or route are shown.",
    gatePick: "Choose a gate",
    gateAgain: "Choose the gate again",
    namedExit: (exit: string) => `Use ${exit}. It isn't connected in the route data, so there is no walk to it.`,
    gateUnder: (gate: string) => `Under Entrances you can route to the ${gate} (gate only).`,
    gateManyNote: (n: number) => `No station exit is linked to this store. Under Entrances you can pick one of ${n} gates and route to it (gate only).`,
    exhibit: "Illustration · estimated height and layout",
    exhibitKey: "Illustrated floor (estimated height and layout)",
    exhibitTag: "Illustration",
    exhibitNote: "Illustration: floors and listings are from the published guide, bounded by the PLATEAU building shell. Floor heights, circulation and shop positions are unknown and drawn as estimates. No route or entrances are shown.",
  },
} as const;

/** The text in the wanted language, else the other one (a listing may carry only one). */
export function atlasText(text: AtlasText, lang: AtlasLang): string {
  return (lang === "en" ? text.en || text.ja : text.ja || text.en).trim();
}

/** A store's exit known by number only: names it and says why no walk leads there. The shopping list shows the same line. */
export const namedExitNote = (exit: string, lang: AtlasLang) => STR[lang].namedExit(exit);

export function atlasZone(zone: string, lang: AtlasLang) {
  return { text: STR[lang].zone(zone), title: STR[lang].zoneTitle(zone) };
}

const directory = (store: AtlasStore) => store.directoryFloors ?? store.floors;
// A row the source names as the annex (Seibu's 別館). Entrance, gate and exit data describe the main building only.
const isAnnex = (f: AtlasDirectoryFloor) => /^別館/u.test(f.label.ja) || /^Annex\b/i.test(f.label.en);
// Only one guide row can own a plate. Match its source and label too: an annex may repeat the same level.
function plateRow(store: AtlasStore, level: string): number {
  const plate = store.floors.find((f) => f.level === level);
  if (!plate) return -1;
  return directory(store).findIndex((f) => f.level === level && f.source === plate.source
    && f.label.ja === plate.label.ja && f.label.en === plate.label.en);
}
/** AtlasFloor's opt-in `exhibit: true` (2026-12-17 JST): an illustrated plate whose heights and layout are estimated. */
export const isExhibit = (f: object | undefined): boolean => (f as { exhibit?: unknown } | undefined)?.exhibit === true;
// Only the row that owns a plate can be an exhibit; directory-only rows and annex repeats keep their own semantics.
const exhibitRow = (store: AtlasStore, row: number): boolean => {
  const level = directory(store)[row]?.level;
  return level !== undefined && plateRow(store, level) === row && isExhibit(store.floors.find((f) => f.level === level));
};

export function rowTitle(store: AtlasStore, row: number, lang: AtlasLang): string {
  const floors = directory(store), floor = floors[row]!;
  // Name a wing only when the source does. For other repeats use their position within the level.
  if (isAnnex(floor)) return `${STR[lang].annex} ${floor.level}`;
  const prior = floors.slice(0, row).filter((f) => f.level === floor.level).length;
  return prior ? `${floor.level} (${prior + 1})` : floor.level;
}

/** 1F when the store has one, else its lowest real floor (floors are sorted low to high); null without floors. */
export function defaultLevel(floors: readonly AtlasDirectoryFloor[]): string | null {
  const ground = floors.find((f) => f.level.normalize("NFKC").trim().toUpperCase() === "1F");
  return (ground ?? floors[0])?.level ?? null;
}

/** Width, case and kana folded, spaces and dots dropped: "ﾙｲ・ｳﾞｨﾄﾝ" finds "ルイ・ヴィトン". */
export function foldQuery(text: string): string {
  return text.normalize("NFKC").toLowerCase()
    .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))
    .replace(/[\s・･·.\-‐－’'&＆|｜]/g, "");
}

export type TenantHit = { storeId: string; source?: string; level: string; row: number; index: number; tenant: AtlasTenant };

// A station approach belongs to the main building. Directory-only floors, illustrated
// exhibits and annexes may share a floor number, but cannot inherit its directions.
export function canGuideListing(store: AtlasStore, hit: TenantHit): boolean {
  const floor = directory(store)[hit.row];
  return store.id === hit.storeId && !!floor && floor.level === hit.level && floor.source === hit.source &&
    floor.tenants[hit.index] === hit.tenant && !hit.tenant.paid && !isAnnex(floor) &&
    plateRow(store, hit.level) === hit.row && !exhibitRow(store, hit.row);
}

/** Tenants of this one store whose ja or en name or directory zone contains the query, floor order then list order. */
export function findTenants(store: AtlasStore, query: string): TenantHit[] {
  const q = foldQuery(query);
  if (!q) return [];
  const hits: TenantHit[] = [];
  for (const [row, floor] of directory(store).entries()) {
    floor.tenants.forEach((tenant, index) => {
      if (foldQuery(tenant.ja).includes(q) || foldQuery(tenant.en).includes(q) || (tenant.zone && foldQuery(tenant.zone).includes(q))) {
        hits.push({ storeId: store.id, source: floor.source, level: floor.level, row, index, tenant });
      }
    });
  }
  return hits;
}

/** What the access card shows; the data lane's `StoreAccess` satisfies it. */
export type AtlasAccessDoor = { level: string; name: AtlasText; source?: string; checked?: string };
export type AtlasAccess = { doors: readonly AtlasAccessDoor[]; advice?: AtlasText; source?: string; approach?: ReadonlyArray<readonly [number, number, number]> };
/** `pick`: the gate chosen in this card (store-bound); kept from loading to ready, gone when the card closes. */
type AccessState = { state: "loading" | "error" | "ready"; data: AtlasAccess | null; door: number; full?: boolean; pick?: { storeId: string; poiId: string } };
const hasApproach = (d: AtlasAccess): boolean => Array.isArray(d.approach) && d.approach.length >= 2 && d.approach.every((p) => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite));
/** The real ticket gate a store's official access page names (see `storeGateAccess`); the route ends at that gate. */
export type AtlasGate = { name: AtlasText; source: string; advice: AtlasText };
/** One of several validated gates of a store, keyed by the gate's real POI id in the loaded station. */
export type AtlasGateOption = AtlasGate & { poiId: string };
/** What the card offers: the chosen option (`poiId` set) or the single gate; `gate` null when the pick went stale. */
type GateChoice = { gate: AtlasGate | null; poiId?: string; list: readonly AtlasGateOption[] | null };

export interface StoreAtlasPanelOptions {
  lang: AtlasLang;
  /** The localized name of a real station exit in the loaded bundle; null when the id is not one. */
  exitName: (poiId: string, lang: AtlasLang) => string | null;
  onSelect: (storeId: string, level: string) => void;
  /** Clear the previous 3D display. The selected listing has no plate to frame. */
  onDirectoryOnly?: (storeId: string) => void;
  onRoute: (exitPoiId: string) => void;
  onClose: () => void;
  onRetry: () => void;
  /** Open the illustrative 3D view of a store floor. */
  onAnnex?: (wing: SeibuWing, level: string) => void;
  onInside: (storeId: string, level: string) => void;
  /** The floor close-up was toggled: re-frame the current selection, reading `closeUp`. A store change turns it off. */
  onCloseUp?: (closeUp: boolean) => void;
  /** Load the entrance details of a store and answer with `setAccess`; also the card's retry. */
  onAccess: (storeId: string) => void;
  /** Another door of the open access card was chosen (index into `doors`). */
  onDoor: (index: number) => void;
  /** The first door's approach toggle: frame the whole authored approach (true) or the door close-up (false). */
  onApproach?: (full: boolean) => void;
  /** The access card closed; the store and floor selection are unchanged. */
  onAccessClose: () => void;
  /** The validated official gate of a store in the loaded station, or null; asked on every render, never cached. */
  gate?: (storeId: string) => AtlasGate | null;
  /** The store's validated gates when it has several (asked fresh on every render); used when a nonempty valid list. */
  gateOptions?: (storeId: string) => readonly AtlasGateOption[];
  /**
   * The gate action of the access card: the shell re-resolves the gate itself. With `gateOptions` the chosen gate's
   * POI id is passed too; without them only the store id (the single-gate contract).
   */
  onGate?: (storeId: string, poiId?: string) => void;
}

type PanelState = "loading" | "error" | "empty" | "ready";

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

let panelSeq = 0;

export class StoreAtlasPanel {
  readonly el = el("section", "store-atlas");
  private lang: AtlasLang;
  private state: PanelState = "loading";
  private stores: readonly AtlasStore[] = [];
  private storeId: string | null = null;
  /** Store-local directory row, including repeated levels in different wings. */
  private row = -1;
  private get level(): string | null {
    const store = this.store();
    return store ? directory(store)[this.row]?.level ?? null : null;
  }
  private query = "";
  /** The tenant a search result pointed at: marked in its floor's list until another floor or store is chosen. */
  private mark: number | null = null;

  private readonly eyebrow = el("h2", "atlas-title");
  private readonly titleText = el("span");
  private readonly badge = el("span", "atlas-badge");
  private readonly close = el("button", "atlas-close");
  private readonly storeLabel = el("label", "atlas-store-label");
  private readonly storeLabelText = el("span", "atlas-store-caption");
  private readonly select = el("select", "atlas-store");
  private readonly chips = el("div", "atlas-floors");
  private readonly find = el("input", "atlas-find");
  private readonly body = el("div", "atlas-body");
  private readonly status = el("div", "atlas-status");
  private readonly details = el("div", "atlas-details");
  private readonly disclosure = el("p", "atlas-disclosure");
  private readonly route = el("button", "atlas-route");
  private readonly exitNote = el("p", "atlas-exit-note");
  private readonly live = el("div", "atlas-live");
  private readonly actions = el("div", "atlas-actions");
  private readonly directoryNote = el("span", "atlas-directory-only");
  private readonly exhibitNote = el("span", "atlas-exhibit-note");
  private readonly exhibitKey = el("p", "atlas-exhibit-key");
  private readonly wingButtons = { annex: el("button", "atlas-annex"), books: el("button", "atlas-books") };
  private readonly inside = el("button", "atlas-inside");
  private readonly accessBtn = el("button", "atlas-access");
  private readonly zoom = el("button", "atlas-zoom");
  private zoomed = false;
  private readonly card = el("section", "atlas-access-card");
  private access: AccessState | null = null;
  private chipWatch: ResizeObserver | null = null;
  private chipWidth = 0;

  constructor(private readonly opts: StoreAtlasPanelOptions) {
    this.lang = opts.lang;
    const id = `store-atlas-${++panelSeq}`;
    this.el.id = id;
    this.el.setAttribute("role", "region");
    this.eyebrow.id = `${id}-title`;
    this.el.setAttribute("aria-labelledby", this.eyebrow.id);
    this.eyebrow.append(this.titleText, this.badge);

    this.close.type = "button";
    this.close.append(closeIcon());
    this.close.addEventListener("click", () => this.opts.onClose());
    const head = el("header", "atlas-head");
    head.append(this.eyebrow, this.close);

    this.select.id = `${id}-store`;
    this.storeLabel.htmlFor = this.select.id;
    this.storeLabel.append(this.storeLabelText);
    this.select.addEventListener("change", () => this.chooseStore(this.select.value));
    const storeRow = el("div", "atlas-store-row");
    storeRow.append(this.storeLabel, this.select);

    this.chips.setAttribute("role", "group");
    this.chips.addEventListener("keydown", (e) => this.chipKeys(e));

    this.find.type = "search";
    this.find.autocomplete = "off";
    this.find.spellcheck = false;
    this.find.addEventListener("input", () => { this.query = this.find.value; this.renderBody(); });
    this.find.addEventListener("keydown", (e) => {
      // The first Escape clears a typed query; the next one (bubbling to the panel) closes the directory.
      if (e.key === "Escape" && this.find.value && !e.isComposing) {
        e.preventDefault();
        e.stopPropagation();
        this.find.value = "";
        this.query = "";
        this.renderBody();
      }
    });
    const search = el("div", "atlas-search");
    search.append(this.find);

    this.status.setAttribute("role", "status");
    this.route.type = "button";
    this.route.addEventListener("click", () => {
      const store = this.store();
      if (store?.exitPoiId && !this.annex && !this.exhibit && this.opts.exitName(store.exitPoiId, this.lang)) this.opts.onRoute(store.exitPoiId);
    });
    this.disclosure.id = `${id}-disclosure`;
    this.route.setAttribute("aria-describedby", this.disclosure.id);
    const foot = el("footer", "atlas-foot");
    foot.append(this.route, this.disclosure, this.exitNote);

    this.live.className = "atlas-live sr-only";
    this.live.setAttribute("aria-live", "polite");

    for (const [button, d] of [[this.inside, INSIDE_ICON], [this.accessBtn, ACCESS_ICON], [this.zoom, ZOOM_ICON]] as const) {
      button.type = "button";
      button.append(icon(d, "atlas-action-icon"), el("span", "atlas-action-label"));
    }
    this.inside.addEventListener("click", () => {
      if (this.storeId && this.level !== null && !this.directoryOnly) this.opts.onInside(this.storeId, this.level);
    });
    this.accessBtn.addEventListener("click", () => this.openAccess());
    this.zoom.addEventListener("click", () => {
      if (!this.storeId || this.level === null || this.directoryOnly) return;
      this.zoomed = !this.zoomed;
      this.renderActions();
      this.live.textContent = this.zoomed ? STR[this.lang].zoomOn(this.level) : STR[this.lang].zoomOff;
      this.opts.onCloseUp?.(this.zoomed);
    });
    this.actions.append(this.inside, this.accessBtn, this.zoom);
    for (const wing of ["annex", "books"] as const) {
      const button = this.wingButtons[wing];
      button.type = "button";
      button.addEventListener("click", () => {
        const level = this.annexLevel(wing);
        if (level) this.opts.onAnnex?.(wing, level);
      });
      if (opts.onAnnex) this.actions.append(button);
    }
    this.exhibitKey.id = `${id}-exhibit`;
    this.card.id = `${id}-access`;
    this.card.setAttribute("aria-labelledby", `${id}-access-title`);

    this.el.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !e.defaultPrevented && !e.isComposing && e.keyCode !== 229) {
        e.preventDefault();
        e.stopPropagation();
        // The access card is a step inside the directory: Escape returns from it first.
        if (this.access) this.closeAccess();
        else this.opts.onClose();
      }
    });
    // Keep the close control, building and active floor outside the scroller.
    this.details.append(this.exhibitKey, this.actions, search, this.body, this.card, this.status, foot);
    this.el.append(head, storeRow, this.chips, this.details, this.live);
    this.render();
  }

  /** Focus the selected listing, the building choice, or the close button while loading. */
  focus(): void {
    const match = this.body.querySelector<HTMLElement>(".atlas-tenant.is-hit");
    (this.state === "ready" ? match ?? this.select : this.close).focus({ preventScroll: true });
  }

  /** Whether the chosen floor is framed close up instead of the whole store (off on open and on every store change). */
  get closeUp(): boolean { return this.zoomed; }

  /** The directory may list a floor absent from the 3D preview. */
  get directoryOnly(): boolean {
    const store = this.store();
    return !!store && this.level !== null && plateRow(store, this.level) !== this.row;
  }

  /**
   * The chosen floor is an illustrated exhibit plate: zoom and Inside stay, but no exit route, entrances or gate are
   * offered (the shell should also drop late access or route answers while this holds). False on every normal floor.
   */
  get exhibit(): boolean {
    const store = this.store();
    return !!store && exhibitRow(store, this.row);
  }

  annexLevel(wing: SeibuWing): string | null {
    const store = this.store();
    if (!store || !this.opts.onAnnex || this.state !== "ready" || this.access || !this.directoryOnly) return null;
    const floor = directory(store)[this.row];
    return floor && seibuLevels(store, wing).includes(floor) ? floor.level : null;
  }

  private floorBadge(store: AtlasStore, row: number): string {
    const floor = directory(store)[row];
    return this.opts.onAnnex && floor && seibuLevels(store, "annex").includes(floor)
      ? (this.lang === "ja" ? "別館 3Dイメージ" : "Annex · 3D preview") : STR[this.lang].directoryOnly;
  }

  /** An annex row: the main building's entrances, gate and exit are not offered for it. */
  private get annex(): boolean {
    const store = this.store(), floor = store ? directory(store)[this.row] : undefined;
    return !!floor && isAnnex(floor);
  }

  /** Whether the access card is showing (Escape then returns from it, not from the directory). */
  get accessOpen(): boolean { return this.access !== null; }

  /** The card's answer: the details, null when the store has none, "error" when loading failed. Door 0 is shown. */
  setAccess(data: AtlasAccess | null | "error"): void {
    if (!this.access) return;
    // A gate picked while the card was loading stays picked; any other answer starts the card afresh.
    const pick = this.access.state === "loading" ? this.access.pick : undefined;
    this.access = data === "error" ? { state: "error", data: null, door: 0, pick } : { state: "ready", data, door: 0, pick };
    this.renderAccess();
  }

  /** Back to the floor list with focus on the action that opened the card; store and floor are kept. */
  closeAccess(): void {
    if (!this.access) return;
    const refocus = this.card.contains(document.activeElement) || document.activeElement === document.body;
    this.access = null;
    this.render();
    if (refocus) {
      this.details.scrollTop = 0;
      this.accessBtn.focus({ preventScroll: true });
    }
    this.opts.onAccessClose();
  }

  private openAccess(): void {
    const store = this.store();
    if (!store || this.state !== "ready" || this.annex || this.exhibit) return;
    // The card's retry keeps its gate pick for the same store; a fresh card has none.
    const pick = this.access?.pick?.storeId === store.id ? this.access.pick : undefined;
    this.access = { state: "loading", data: null, door: 0, pick };
    this.render();
    this.card.querySelector<HTMLElement>(".atlas-access-close")?.focus({ preventScroll: true });
    this.opts.onAccess(store.id);
  }

  /**
   * Back from the 3D interior of `level`: select that store's modeled floor row (notifying onSelect) without moving
   * focus, changing store or the close-up. Ignored unless ready on the same store with the card closed, on a modeled
   * main-building row, and the level resolves to its own modeled row.
   */
  returnFromInterior(storeId: string, level: string): void {
    const store = this.store();
    if (this.state !== "ready" || !store || store.id !== storeId || this.access || this.annex || this.directoryOnly) return;
    const row = plateRow(store, level), floor = directory(store)[row];
    if (!floor || isAnnex(floor)) return;
    const searched = !!this.query || !!this.find.value;
    this.query = "";
    this.find.value = "";
    if (row !== this.row) this.chooseRow(row);
    else if (this.mark !== null || searched) { this.mark = null; this.renderBody(); }
  }

  setLang(lang: AtlasLang): void {
    if (lang === this.lang) return;
    this.lang = lang;
    this.render();
  }

  setLoading(): void { this.state = "loading"; this.access = null; this.render(); }
  setError(): void { this.state = "error"; this.access = null; this.render(); }

  /** A directory result can open its exact row without briefly framing the default floor. */
  setStores(stores: readonly AtlasStore[], initialStore?: string, hit?: TenantHit): void {
    this.stores = stores;
    this.access = null;
    this.state = stores.length ? "ready" : "empty";
    this.storeId = null;
    this.render();
    if (stores[0]) this.chooseStore(stores.find(s => s.id === initialStore)?.id ?? stores[0].id, hit);
  }

  /** The current selection (for tests and the shell's QA hook). */
  get selection(): { storeId: string | null; level: string | null } {
    return { storeId: this.storeId, level: this.level };
  }

  private store(): AtlasStore | null {
    return this.stores.find((s) => s.id === this.storeId) ?? null;
  }

  private chooseStore(storeId: string, hit?: TenantHit): void {
    const store = this.stores.find((s) => s.id === storeId);
    if (!store) return;
    this.storeId = store.id;
    this.query = "";
    this.find.value = "";
    this.mark = null;
    this.row = -1;
    this.zoomed = false;
    this.render();
    if (hit?.storeId === store.id) {
      // The panel reloads the atlas with the preview plates. An annex and the
      // main building can share a floor number, so recheck the guide and listing.
      const floor = directory(store)[hit.row], tenant = floor?.tenants[hit.index];
      if (floor?.level === hit.level && floor.source === hit.source && tenant &&
        tenant.ja === hit.tenant.ja && tenant.en === hit.tenant.en &&
        tenant.zone === hit.tenant.zone && tenant.paid === hit.tenant.paid) {
        this.chooseRow(hit.row, hit.index);
        return;
      }
    }
    const level = defaultLevel(store.floors) ?? defaultLevel(directory(store));
    if (level !== null) {
      const plate = plateRow(store, level);
      this.chooseRow(plate >= 0 ? plate : directory(store).findIndex((f) => f.level === level));
    }
  }

  private chooseRow(row: number, mark: number | null = null): void {
    const store = this.store();
    if (!store) return;
    const floor = directory(store)[row];
    if (!floor) return;
    this.row = row;
    if (this.directoryOnly) this.zoomed = false;
    this.mark = mark;
    this.renderChips();
    this.renderActions();
    this.renderBody();
    this.renderRoute();
    const t = STR[this.lang];
    const selected = t.selected(atlasText(store.name, this.lang), rowTitle(store, row, this.lang), floor.tenants.length);
    this.live.textContent = this.directoryOnly ? `${selected} · ${this.floorBadge(store, row)}${this.annex ? ` · ${t.annexAccess}` : ""}`
      : this.exhibit ? `${selected} · ${t.exhibit}` : selected;
    if (this.directoryOnly) this.opts.onDirectoryOnly?.(store.id);
    else this.opts.onSelect(store.id, floor.level);
  }

  private render(): void {
    const t = STR[this.lang];
    this.el.dataset.state = this.state;
    this.el.lang = this.lang;
    this.titleText.textContent = t.title;
    this.badge.textContent = t.preview;
    this.close.setAttribute("aria-label", t.close);
    this.close.title = t.close;
    this.storeLabelText.textContent = t.store;
    this.chips.setAttribute("aria-label", t.floors);
    this.find.placeholder = t.find;
    this.find.setAttribute("aria-label", t.findLabel);
    const ready = this.state === "ready";
    this.el.setAttribute("aria-busy", String(this.state === "loading"));
    // The access card takes the list's place; the store and floor choice wait unchanged for the way back.
    for (const part of [this.select.parentElement!, this.chips, this.exhibitKey, this.actions, this.find.parentElement!, this.body]) part.hidden = !ready || !!this.access;
    this.renderStatus();
    this.renderStores();
    this.renderChips();
    this.renderActions();
    this.renderBody();
    this.renderAccess();
    this.renderRoute();
  }

  private renderActions(): void {
    const t = STR[this.lang];
    const store = this.store();
    const name = store ? atlasText(store.name, this.lang) : "";
    this.inside.querySelector(".atlas-action-label")!.textContent = t.inside;
    this.accessBtn.querySelector(".atlas-action-label")!.textContent = t.access;
    const only = this.directoryOnly;
    this.actions.classList.toggle("is-directory", only);
    this.directoryNote.textContent = t.directoryOnly;
    const ja = this.lang === "ja";
    this.wingButtons.annex.textContent = ja ? "別館 3D" : "Annex · 3D";
    this.wingButtons.books.textContent = ja ? "旧書籍館 3D（閉鎖）" : "Book Wing · 3D archive";
    this.wingButtons.annex.hidden = !this.annexLevel("annex");
    this.wingButtons.books.hidden = !this.annexLevel("books");
    if (only && this.wingButtons.annex.hidden) this.actions.prepend(this.directoryNote);
    else this.directoryNote.remove();
    // An exhibit floor keeps Inside and Zoom; its short warning takes the Entrances slot.
    const ex = this.exhibit;
    this.actions.classList.toggle("is-exhibit", ex);
    this.exhibitNote.textContent = t.exhibit;
    if (ex) this.actions.prepend(this.exhibitNote);
    else this.exhibitNote.remove();
    this.inside.hidden = this.zoom.hidden = only;
    this.inside.disabled = this.zoom.disabled = !store || this.level === null || only;
    this.accessBtn.hidden = this.annex || ex;
    this.accessBtn.disabled = !store || this.annex || ex;
    this.inside.setAttribute("aria-label", store && this.level !== null ? `${t.insideLabel(name, this.level)}${ex ? ` · ${t.exhibit}` : ""}` : t.inside);
    this.accessBtn.setAttribute("aria-label", store ? t.accessLabel(name) : t.access);
    this.accessBtn.setAttribute("aria-controls", this.card.id);
    this.accessBtn.setAttribute("aria-expanded", String(!!this.access));
    this.zoom.querySelector(".atlas-action-label")!.textContent = t.zoom;
    this.zoom.setAttribute("aria-pressed", String(this.zoomed));
    this.zoom.setAttribute("aria-label", store && this.level !== null ? t.zoomLabel(this.level) : t.zoom);
  }

  /** The entrance card: sourced text and link, door choice, and what is verified (the exit) versus illustrative. */
  private renderAccess(): void {
    const a = this.access;
    const store = this.store();
    // Re-rendering replaces the card's controls: focus inside it stays, on the same door or else on the way back.
    const focused = this.card.contains(document.activeElement) ? (document.activeElement as HTMLElement) : null;
    this.card.replaceChildren();
    this.card.hidden = !a || !store || this.state !== "ready";
    if (!a || !store || this.card.hidden) return;
    const t = STR[this.lang];
    this.card.lang = this.lang;
    this.card.setAttribute("aria-busy", String(a.state === "loading"));
    const back = el("button", "atlas-access-close");
    back.type = "button";
    back.append(icon("M12 4.5 6.5 10l5.5 5.5", "atlas-action-icon"), el("span", undefined, t.accessBack));
    back.addEventListener("click", () => this.closeAccess());
    const title = el("h3", "atlas-access-title", t.accessTitle(atlasText(store.name, this.lang)));
    title.id = this.card.getAttribute("aria-labelledby")!;
    const status = el("div", "atlas-access-status");
    status.setAttribute("role", "status");
    this.card.append(back, title, status);

    if (a.state === "loading") status.append(el("p", undefined, t.accessLoading));
    else if (a.state === "error") {
      const retry = el("button", "atlas-retry", t.retry);
      retry.type = "button";
      retry.addEventListener("click", () => this.openAccess());
      status.append(el("p", "atlas-error", t.accessFailed), retry);
    } else if (!a.data?.doors.length) {
      status.append(el("p", undefined, t.accessNone));
      if (a.data) this.renderAdvice(a.data, null);
    } else this.renderDoors(a.door, a.data);

    const choice = this.gateChoice(store.id);
    if (choice) this.renderGate(store.id, choice, a);
    const gate = choice?.gate ?? null;
    const exit = store.exitPoiId ? this.opts.exitName(store.exitPoiId, this.lang) : null;
    const legend = el("ul", "atlas-access-legend");
    if (exit) legend.append(el("li", "is-route", t.routeTo(exit)));
    if (gate) legend.append(el("li", "is-route is-gate", t.gateLegend(atlasText(gate.name, this.lang))));
    const named = exit ? null : this.namedExit(store);
    if (named) legend.append(el("li", "is-route", named));
    if (!exit && !named && !choice) legend.append(el("li", "is-route", t.routeNone));
    legend.append(el("li", "is-illustrative", t.illustrative));
    this.card.append(legend);
    if (!focused) return;
    const keep = focused.classList.contains("atlas-gate-route") ? this.card.querySelector<HTMLElement>(".atlas-gate-route")
      : focused.classList.contains("atlas-gate-pick") ? this.card.querySelector<HTMLElement>(".atlas-gate-pick")
      : focused.classList.contains("atlas-show-approach") ? this.card.querySelector<HTMLElement>(".atlas-show-approach")
      : focused.dataset.index !== undefined ? this.card.querySelector<HTMLElement>(`button.atlas-door[data-index="${focused.dataset.index}"]`) : null;
    (keep ?? back).focus({ preventScroll: true });
  }

  private namedExit(store: AtlasStore): string | null {
    const name = store.namedExitPoiId ? this.opts.exitName(store.namedExitPoiId, this.lang) : null;
    return name && namedExitNote(name, this.lang);
  }

  /** The store's validated official gate, asked fresh from the shell (null without a resolver or an association). */
  private gate(storeId: string): AtlasGate | null {
    return this.opts.gate?.(storeId) ?? null;
  }

  /** The shell's gate options when a nonempty list of distinct, named POI ids; anything else falls back to `gate`. */
  private gateList(storeId: string): readonly AtlasGateOption[] | null {
    const list = this.opts.gateOptions?.(storeId);
    if (!Array.isArray(list) || !list.length) return null;
    const ok = list.every((g) => typeof g?.poiId === "string" && g.poiId.trim() !== "" && !!g.name && atlasText(g.name, this.lang) !== "");
    return ok && new Set(list.map((g) => g.poiId)).size === list.length ? list : null;
  }

  /** The card's gate: the picked option (first by default), else the single gate; null when the store has none. */
  private gateChoice(storeId: string): GateChoice | null {
    const list = this.gateList(storeId);
    if (!list) { const gate = this.gate(storeId); return gate ? { gate, list: null } : null; }
    const pick = this.access?.pick?.storeId === storeId ? this.access.pick.poiId : undefined;
    // A pick the shell no longer offers is not swapped for another gate: the card asks for a new choice.
    const gate = pick === undefined ? list[0]! : list.find((g) => g.poiId === pick) ?? null;
    return { gate, poiId: gate?.poiId, list };
  }

  /**
   * The gate action: what it does (a station route that ends at the gate, nothing past it), the store-specific
   * advice and its source unless the card already carries the official advice, an optional choice of gate and the
   * button itself. Choosing a gate only changes the card; the route is planned on the button's click.
   */
  private renderGate(storeId: string, choice: GateChoice, a: AccessState): void {
    const t = STR[this.lang];
    const { gate, poiId, list } = choice;
    const name = gate ? atlasText(gate.name, this.lang) : "";
    const box = el("div", "atlas-gate");
    const official = a.state === "ready" && a.data?.advice ? atlasText(a.data.advice, this.lang) : "";
    const advice = gate ? atlasText(gate.advice, this.lang) : "";
    if (gate && a.state !== "loading" && !official && advice) {
      // Longer advice and its source stay in the scrollable part below the action.
      this.card.append(el("p", "atlas-access-advice atlas-gate-advice", advice));
      const linked = [...this.card.querySelectorAll<HTMLAnchorElement>(".atlas-access-source")].some((l) => l.getAttribute("href") === gate.source);
      if (isHttps(gate.source) && !linked) this.card.append(sourceRow(gate.source, t.officialSource, null));
    }
    if (list && (list.length > 1 || !gate)) {
      const row = el("div", "atlas-gate-pick-row");
      const label = el("label", "atlas-gate-pick-label", t.gatePick);
      const pick = el("select", "atlas-gate-pick");
      pick.id = label.htmlFor = `${this.card.id}-gate`;
      if (!gate) pick.append(Object.assign(el("option", undefined, t.gateAgain), { value: "", disabled: true, selected: true }));
      for (const g of list) pick.append(Object.assign(el("option", undefined, atlasText(g.name, this.lang)), { value: g.poiId }));
      pick.value = poiId ?? "";
      pick.addEventListener("change", () => {
        if (!pick.isConnected || !this.access || this.storeId !== storeId) return;
        if (!this.gateList(storeId)?.some((g) => g.poiId === pick.value)) { this.renderAccess(); return; }
        this.access = { ...this.access, pick: { storeId, poiId: pick.value } };
        this.renderAccess();
      });
      row.append(label, pick);
      box.append(row);
    }
    const go = el("button", "atlas-gate-route");
    go.type = "button";
    go.disabled = !gate;
    go.append(icon(GATE_ICON, "atlas-action-icon"), el("span", "atlas-action-label", gate ? t.gate(name) : t.gateAgain));
    go.setAttribute("aria-label", gate ? t.gateLabel(name) : t.gateAgain);
    go.addEventListener("click", () => {
      // Only ids leave the panel; the shell resolves and validates the gate itself. A detached button or a list that
      // no longer resolves to the gate this button named hands nothing over.
      if (!go.isConnected || !this.access || this.storeId !== storeId || this.exhibit) return;
      const now = this.gateChoice(storeId);
      if (poiId === undefined) { if (now && !now.list && now.gate) this.opts.onGate?.(storeId); }
      else if (now?.list && now.poiId === poiId) this.opts.onGate?.(storeId, poiId);
    });
    box.append(go);
    if (gate) box.append(el("p", "atlas-gate-note", t.gateNote(name)));
    // The action sits directly under the title, above doors and sources.
    this.card.querySelector(".atlas-access-title")?.after(box);
  }

  /** The official advice, then the official access page it paraphrases (unless that page is already linked). */
  private renderAdvice(data: AtlasAccess, linked: string | null): void {
    const t = STR[this.lang];
    const advice = data.advice ? atlasText(data.advice, this.lang) : "";
    if (advice) this.card.append(el("p", "atlas-access-advice", advice));
    const official = data.source && isHttps(data.source) ? data.source : null;
    if (official && official !== linked) this.card.append(sourceRow(official, advice ? t.officialSource : t.source, null));
  }

  private renderDoors(selected: number, data: AtlasAccess): void {
    const t = STR[this.lang];
    const door = data.doors[Math.min(selected, data.doors.length - 1)]!;
    const doorText = (d: AtlasAccessDoor) => {
      const span = el("span", "atlas-door-name");
      const name = atlasText(d.name, this.lang);
      // A name that already starts with its level ("1F 入口") does not repeat it.
      if (!name.normalize("NFKC").toUpperCase().startsWith(d.level.normalize("NFKC").toUpperCase())) span.append(el("span", "atlas-hit-level", d.level));
      span.append(el("span", undefined, name));
      return span;
    };
    if (data.doors.length > 1) {
      const group = el("div", "atlas-doors");
      group.setAttribute("role", "group");
      group.setAttribute("aria-label", t.doors);
      data.doors.forEach((d, index) => {
        const b = el("button", "atlas-door");
        b.type = "button";
        b.dataset.index = String(index);
        b.setAttribute("aria-pressed", String(d === door));
        b.append(doorText(d));
        b.addEventListener("click", () => {
          if (!this.access || this.access.door === index) return;
          this.access = { ...this.access, door: index, full: false };
          this.renderAccess();
          this.opts.onDoor(index);
        });
        group.append(b);
      });
      this.card.append(group);
    } else {
      // The only door is shown, not offered as a choice.
      const one = el("p", "atlas-door atlas-door-one");
      one.append(doorText(door));
      this.card.append(one);
    }
    if (selected === 0 && hasApproach(data)) {
      const full = !!this.access?.full;
      const b = el("button", "atlas-show-approach", full ? t.approachNear : t.approachFull);
      b.type = "button";
      b.setAttribute("aria-pressed", String(full));
      b.title = t.approachNote;
      b.addEventListener("click", () => {
        if (!this.access) return;
        this.access = { ...this.access, full: !full };
        this.renderAccess();
        this.opts.onApproach?.(!full);
      });
      this.card.append(b);
      if (full) this.card.append(el("p", "atlas-approach-note", t.approachNote));
    }
    // The door's own entrance or floor guide with its checked date, then the official advice and its access page.
    const own = door.source && isHttps(door.source) ? door.source : null;
    const official = data.source && isHttps(data.source) ? data.source : null;
    if (own || door.checked) this.card.append(sourceRow(own, own && official && own !== official ? t.doorSource : t.source, door.checked ? t.checked(door.checked) : null));
    this.renderAdvice(data, own);
  }

  private renderStatus(): void {
    const t = STR[this.lang];
    this.status.replaceChildren();
    this.status.hidden = this.state === "ready";
    if (this.state === "loading") this.status.append(el("p", "atlas-loading", t.loading));
    else if (this.state === "empty") this.status.append(el("p", "atlas-empty", t.empty));
    else if (this.state === "error") {
      const retry = el("button", "atlas-retry", t.retry);
      retry.type = "button";
      retry.addEventListener("click", () => this.opts.onRetry());
      this.status.append(el("p", "atlas-error", t.failed), retry);
    }
  }

  private renderStores(): void {
    const options = this.stores.map((store) => {
      const o = el("option", undefined, atlasText(store.name, this.lang));
      o.value = store.id;
      o.lang = this.lang;
      const other = atlasText(store.name, this.lang === "ja" ? "en" : "ja");
      if (other && other !== o.textContent) o.title = other;
      return o;
    });
    this.select.replaceChildren(...options);
    if (this.storeId) this.select.value = this.storeId;
  }

  private renderChips(): void {
    const store = this.store();
    // Re-rendering replaces the chips: a keyboard user on the row keeps focus, now on the active chip.
    const hadFocus = this.chips.contains(document.activeElement);
    const chips = (store ? directory(store) : []).map((floor, index) => {
      const title = rowTitle(store!, index, this.lang);
      const chip = el("button", "atlas-chip", title);
      chip.type = "button";
      chip.dataset.level = floor.level;
      chip.dataset.row = String(index);
      const active = index === this.row;
      chip.classList.toggle("active", active);
      chip.setAttribute("aria-pressed", String(active));
      chip.tabIndex = active || (this.row < 0 && index === 0) ? 0 : -1;
      const label = atlasText(floor.label, this.lang);
      const name = label && label !== floor.level ? `${title} ${label}` : title;
      if (plateRow(store!, floor.level) !== index) {
        chip.classList.add("is-directory");
        chip.title = this.floorBadge(store!, index);
      } else if (exhibitRow(store!, index)) {
        chip.classList.add("is-exhibit");
        chip.title = STR[this.lang].exhibit;
      }
      chip.setAttribute("aria-label", chip.title ? `${name} · ${chip.title}` : name);
      chip.addEventListener("click", () => { if (index !== this.row || this.mark !== null) this.chooseRow(index); });
      return chip;
    });
    this.chips.replaceChildren(...chips);
    // The key explains the chip mark; shown (and tied to the row) only when this store has an exhibit floor.
    const keyed = chips.some((c) => c.classList.contains("is-exhibit"));
    this.exhibitKey.textContent = STR[this.lang].exhibitKey;
    this.exhibitKey.hidden = !keyed || this.state !== "ready" || !!this.access;
    if (keyed) this.chips.setAttribute("aria-describedby", this.exhibitKey.id);
    else this.chips.removeAttribute("aria-describedby");
    this.chips.hidden = this.state !== "ready" || !!this.access || chips.length === 0;
    const active = this.chips.querySelector<HTMLElement>(".atlas-chip.active");
    if (active && hadFocus) active.focus({ preventScroll: true });
    if (active) requestAnimationFrame(() => this.scrollChip(active));
    this.watchChips();
  }

  /** Keep the active chip fully in view when the row resizes (window, rotation, language); gone with the panel. */
  private watchChips(): void {
    if (this.chipWatch || typeof ResizeObserver !== "function" || !this.el.isConnected) return;
    this.chipWidth = this.chips.clientWidth;
    const watch = new ResizeObserver(() => {
      if (!this.el.isConnected) { watch.disconnect(); if (this.chipWatch === watch) this.chipWatch = null; return; }
      const width = this.chips.clientWidth;
      if (width === this.chipWidth) return;
      this.chipWidth = width;
      const active = this.chips.querySelector<HTMLElement>(".atlas-chip.active");
      if (active) this.scrollChip(active, true);
    });
    watch.observe(this.chips);
    this.chipWatch = watch;
  }

  /** Scroll only the chip row (never the page), centring the active chip. */
  private scrollChip(chip: HTMLElement, instant = false): void {
    if (!chip.isConnected) return;
    const row = this.chips;
    const left = chip.offsetLeft - (row.clientWidth - chip.offsetWidth) / 2;
    const reduce = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (typeof row.scrollTo === "function") row.scrollTo({ left: Math.max(0, left), behavior: reduce || instant ? "auto" : "smooth" });
  }

  /** Arrow keys move between floor chips (one tab stop for the row); Home and End jump to the ends. */
  private chipKeys(e: KeyboardEvent): void {
    const chips = [...this.chips.querySelectorAll<HTMLButtonElement>(".atlas-chip")];
    const at = chips.indexOf(document.activeElement as HTMLButtonElement);
    if (at < 0) return;
    const to = e.key === "ArrowRight" || e.key === "ArrowDown" ? Math.min(chips.length - 1, at + 1)
      : e.key === "ArrowLeft" || e.key === "ArrowUp" ? Math.max(0, at - 1)
        : e.key === "Home" ? 0 : e.key === "End" ? chips.length - 1 : -1;
    if (to < 0) return;
    e.preventDefault();
    chips[at]!.tabIndex = -1;
    chips[to]!.tabIndex = 0;
    chips[to]!.focus();
    this.scrollChip(chips[to]!);
  }

  private renderBody(): void {
    const t = STR[this.lang];
    const store = this.store();
    this.body.replaceChildren();
    if (this.state !== "ready" || !store) return;
    const floors = directory(store);
    if (floors.length === 0) {
      this.body.append(el("p", "atlas-none", t.noFloors));
      return;
    }
    if (foldQuery(this.query)) {
      this.renderHits(store);
      return;
    }
    const floor = floors[this.row];
    if (!floor) return;
    const head = el("div", "atlas-floor-head");
    const label = atlasText(floor.label, this.lang);
    const title = rowTitle(store, this.row, this.lang);
    const level = el("span", "atlas-level", title);
    const category = el("span", "atlas-category", label && label !== floor.level ? label : t.listings);
    head.append(level, category);
    if (floor.tenants.length) head.append(el("span", "atlas-count", t.count(floor.tenants.length)));
    this.body.append(head);
    if (floor.coverage !== "complete") {
      this.body.append(el("p", "atlas-coverage", floor.coverage === "partial" ? t.partial : t.unknownCoverage));
    }
    if (floor.tenants.length === 0) {
      this.body.append(el("p", "atlas-none", t.none));
      this.appendSource(floor);
      return;
    }
    const list = el("ul", "atlas-tenants");
    list.setAttribute("aria-label", `${title} ${t.listings}`);
    let marked: HTMLElement | null = null;
    floor.tenants.forEach((tenant, index) => {
      const li = this.tenantItem(tenant);
      if (this.mark === index) {
        li.classList.add("is-hit");
        li.tabIndex = -1;
        li.setAttribute("aria-current", "true");
        marked = li;
      }
      list.append(li);
    });
    this.body.append(list);
    this.appendSource(floor);
    if (marked) {
      const target: HTMLElement = marked;
      requestAnimationFrame(() => {
        if (!target.isConnected || this.access) return;
        // The positioned list is the row's offset parent. Keep the result
        // below the sticky floor heading, even in the short phone panel.
        const room = this.body.clientHeight - head.offsetHeight - target.offsetHeight;
        this.body.scrollTop = Math.max(0, target.offsetTop - head.offsetHeight - Math.max(0, room / 2));
        // Returning from Entrances restores keyboard focus to that control.
        if (this.actions.contains(document.activeElement)) return;
        // Short landscape screens also need to reveal the list in the details pane.
        const pane = this.details.getBoundingClientRect(), list = this.body.getBoundingClientRect();
        if (list.bottom > pane.bottom) this.details.scrollTop += list.bottom - pane.bottom + 2;
        else if (list.top < pane.top) this.details.scrollTop += list.top - pane.top - 2;
      });
    } else this.body.scrollTop = this.details.scrollTop = 0;
  }

  private renderHits(store: AtlasStore): void {
    const t = STR[this.lang];
    const hits = findTenants(store, this.query);
    const query = this.query.trim();
    this.live.textContent = hits.length ? t.hits(hits.length) : t.noHits(query);
    if (!hits.length) {
      this.body.append(el("p", "atlas-none", t.noHits(query)));
      return;
    }
    this.body.append(el("div", "atlas-floor-head", t.hits(hits.length)));
    const list = el("ul", "atlas-hits");
    for (const hit of hits) {
      const li = el("li");
      const button = el("button", "atlas-hit");
      button.type = "button";
      button.dataset.level = hit.level;
      button.dataset.row = String(hit.row);
      const name = this.tenantName(hit.tenant);
      if (plateRow(store, hit.level) !== hit.row) name.append(el("span", "atlas-directory-only", this.floorBadge(store, hit.row)));
      else if (exhibitRow(store, hit.row)) name.append(Object.assign(el("span", "atlas-exhibit-tag", t.exhibitTag), { title: t.exhibit }));
      button.append(el("span", "atlas-hit-level", rowTitle(store, hit.row, this.lang)), name);
      button.addEventListener("click", () => {
        this.query = "";
        this.find.value = "";
        this.chooseRow(hit.row, hit.index);
        this.chips.querySelector<HTMLElement>(".atlas-chip.active")?.focus({ preventScroll: true });
      });
      li.append(button);
      list.append(li);
    }
    this.body.append(list);
    this.body.scrollTop = 0;
  }

  /** Per-level source links at the end of the scrolling content; only https URLs become links. */
  private appendSource(floor: AtlasDirectoryFloor): void {
    const t = STR[this.lang];
    const refs = floor.refs?.length ? floor.refs.map((r) => ({ label: atlasText(r.label, this.lang), source: r.source }))
      : floor.source ? [{ label: "", source: floor.source }] : [];
    if (floor.source === annexGuide && (floor.level === "B1" || floor.level === "1F")) {
      refs.push({ label: this.lang === "ja" ? "三省堂書店 閉鎖のお知らせ" : "Sanseido closure notice", source: bookNotice });
    }
    const links = refs.filter((r) => isHttps(r.source));
    if (!links.length && !floor.read) return;
    const row = el("p", "atlas-source");
    for (const r of links) {
      const a = el("a", "atlas-source-link", r.label ? `${t.source}: ${r.label}` : t.source);
      a.href = r.source;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      row.append(a);
    }
    if (floor.read) row.append(el("span", "atlas-source-read", t.read(floor.read)));
    this.body.append(row);
  }

  private tenantItem(tenant: AtlasTenant): HTMLLIElement {
    const li = el("li", "atlas-tenant");
    li.append(this.tenantName(tenant));
    return li;
  }

  /** The name in the panel's language, with the other one beside it in quiet type when it differs. */
  private tenantName(tenant: AtlasTenant): HTMLElement {
    const name = el("span", "atlas-name");
    const main = atlasText(tenant, this.lang);
    const otherLang = this.lang === "ja" ? "en" : "ja";
    const other = atlasText(tenant, otherLang);
    const primary = el("span", "atlas-name-main", main);
    primary.lang = (this.lang === "en" ? tenant.en : tenant.ja) ? this.lang : otherLang;
    name.append(primary);
    if (other && other !== main) {
      const secondary = el("span", "atlas-name-alt", other);
      secondary.lang = otherLang;
      name.append(secondary);
    }
    const t = STR[this.lang];
    if (tenant.zone) {
      const { text, title } = atlasZone(tenant.zone, this.lang);
      const zone = el("span", "atlas-zone", text);
      zone.title = title;
      name.append(zone);
    }
    if (tenant.paid) name.append(el("span", "atlas-paid", t.paid));
    return name;
  }

  private renderRoute(): void {
    const t = STR[this.lang];
    const store = this.store();
    const annex = this.annex;
    // An exhibit floor offers no route, gate or exit note: only what the illustration is and is not.
    const ex = this.state === "ready" && this.exhibit;
    const exit = this.state === "ready" && store?.exitPoiId && !annex && !ex ? this.opts.exitName(store.exitPoiId, this.lang) : null;
    this.route.hidden = !exit;
    this.route.disabled = !exit;
    const preview = this.directoryOnly ? "" : ex ? t.exhibitNote : t.disclosure;
    this.disclosure.textContent = exit ? `${preview} ${t.routeScope}`.trim() : preview;
    this.disclosure.classList.toggle("is-exhibit", ex);
    // In the entrance view the card's own legend carries the scope and illustrative warnings; the footer notes would repeat them.
    const inAccess = this.access !== null && !!store && this.state === "ready";
    this.disclosure.hidden = inAccess || (!exit && !preview);
    this.exitNote.hidden = inAccess || this.state !== "ready" || !store || !!exit || ex;
    // A store whose official gate is known is not "without a route": the note points to the gate-only option.
    const choice = this.state === "ready" && store && !exit && !annex && !ex ? this.gateChoice(store.id) : null;
    const many = choice?.list && choice.list.length > 1 ? choice.list.length : 0;
    const named = store && !annex ? this.namedExit(store) : null;
    this.exitNote.textContent = named ? [named, choice?.gate && t.gateUnder(atlasText(choice.gate.name, this.lang))].filter(Boolean).join(this.lang === "ja" ? "" : " ") : annex ? t.annexAccess : many ? t.gateManyNote(many) : choice?.gate ? t.gateExitNote(atlasText(choice.gate.name, this.lang)) : t.noExit;
    if (exit) this.route.textContent = t.route(exit);
  }
}

/** One source line: a link (https only) labelled as what it is, and an optional date. */
function sourceRow(link: string | null, label: string, date: string | null): HTMLParagraphElement {
  const row = el("p", "atlas-source");
  if (link) {
    const a = el("a", "atlas-access-source atlas-source-link", label);
    a.href = link;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    row.append(a);
  }
  if (date) row.append(el("span", "atlas-source-read", date));
  return row;
}

function isHttps(url: string): boolean {
  try { return new URL(url).protocol === "https:"; } catch { return false; }
}

/** A room drawn as an open box: look inside. */
const INSIDE_ICON = "M3.5 6.5 10 3.5l6.5 3v7L10 16.5l-6.5-3zM3.5 6.5 10 9.5l6.5-3M10 9.5v7";
/** A door frame with an arrow walking into it: the entrances. */
const ACCESS_ICON = "M8.5 3.5h7v13h-7M12 10H3.5M6.5 7 3.5 10l3 3";
/** A magnifier with a plus: frame the chosen floor close up. */
const ZOOM_ICON = "M8.5 3.5a5 5 0 1 0 0 10a5 5 0 1 0 0-10zM12.2 12.2l4.3 4.3M6.5 8.5h4M8.5 6.5v4";
/** Two gate cabinets with a walkway between them: the route to a ticket gate. */
const GATE_ICON = "M4 4.5v11M16 4.5v11M4 9h3.5M16 9h-3.5M10 4.5v2M10 13.5v2";

export function icon(d: string, cls: string): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 20 20");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  svg.classList.add(cls);
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", d);
  svg.append(path);
  return svg;
}

const closeIcon = (): SVGSVGElement => icon("M5.5 5.5l9 9M14.5 5.5l-9 9", "atlas-close-icon");
