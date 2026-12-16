// Station level navigator (2026-12-16 JST): the station's walkable levels over the full 3D overview, a right rail
// on wide screens and short landscape phones (where the rail itself scrolls) and a compact bottom bar of swipeable
// level pills on other phones. Choosing a level or a place is a view
// only: the shell highlights and frames it, and nothing routes, moves the avatar or changes the planner. The one
// exception is explicit: a zoomed gate, exit or platform the shell marks as a planner endpoint shows a small
// ここから / ここまで pair, and only a press on one of them asks the shell to hand that place over. Loaded on the
// click that opens it.
import type { StationLevel } from "../explorer/stationLevels.ts";
import type { Lang } from "../i18n.ts";
import "./stationLevelPanel.css";

export type LevelText = {
  title: string;
  all: string;
  close: string;
  list: string;
  legend: string;
  /** Line colours: the unpaid (outside the ticket gates) and paid (inside) passages. */
  unpaid: string;
  paid: string;
  exits: string;
  gates: string;
  vertical: string;
  verticalHint: string;
  scope: string;
  scopePrivate: string;
  empty: string;
  showing: (label: string) => string;
  showingAll: string;
  /** The place select's name, its optgroup headings for platforms, lifts and toilets, and its reset option for the kinds listed. */
  placeList: string;
  platforms: string;
  elevators: string;
  /** Toilets are a reference location only: no surveyed door, entry, guidance or step-free claim. */
  toilets: string;
  /** What is announced for a toilet zoomed to: the area around its label, for reference. */
  referenceArea: (label: string) => string;
  placePrompt: (kinds: readonly LevelPlaceKind[]) => string;
  /** The explicit endpoint pair under a zoomed gate, exit or platform, and its group name. */
  fromHere: string;
  toHere: string;
  endpointsFor: (label: string) => string;
  /** The shell's prompt for the field still missing after a handoff. */
  chooseOrigin: (label: string) => string;
  chooseDestination: (label: string) => string;
};

export type LevelPlaceKind = "gate" | "platform" | "exit" | "elevator" | "toilet";
/**
 * One gate, platform, exit, lift or toilet labelled on the shown level: its POI id and its label as drawn on the map.
 * `endpoint` is set by the shell only for a place the planner can take as it is on this level.
 */
export type LevelPlace = { id: string; label: string; kind: LevelPlaceKind; endpoint?: boolean };
const PLACE_KINDS: readonly LevelPlaceKind[] = ["gate", "platform", "exit", "elevator", "toilet"];
/** Only these kinds ever show the endpoint pair; a lift or a toilet (a reference area) never does. */
const ENDPOINT_KINDS: ReadonlySet<LevelPlaceKind> = new Set(["gate", "platform", "exit"]);
/** More kinds than this and the reset option names the first two and "others" (it stays one short line on a phone). */
const PROMPT_KINDS_MAX = 3;
const KIND_JA: Record<LevelPlaceKind, string> = { gate: "改札", platform: "ホーム", exit: "出口", elevator: "エレベーター", toilet: "トイレ" };
const KIND_EN: Record<LevelPlaceKind, string> = { gate: "gate", platform: "platform", exit: "exit", elevator: "lift", toilet: "toilet" };

/** Entry and panel text. The entry label is kept short and distinct from the store directory (百貨店フロア). */
export const LEVEL_TEXT: Record<Lang, LevelText> = {
  ja: {
    title: "階層",
    all: "全フロア",
    close: "階層を閉じる",
    list: "表示する階層",
    legend: "凡例",
    unpaid: "改札外",
    paid: "改札内",
    exits: "出口",
    gates: "改札",
    vertical: "他の階へ",
    verticalHint: "階段・エスカレーター・エレベーター・スロープの乗り口（重複なし）",
    scope: "公開データで地図化した一部の通路のみ。駅全体ではありません。",
    scopePrivate: "このビルドのデータで地図化した一部の通路のみ。駅全体ではありません。",
    empty: "この駅で表示できる階層はまだありません。",
    showing: (label) => `${label}を表示中`,
    showingAll: "全フロアを表示中",
    placeList: "この階の場所",
    platforms: "ホーム",
    elevators: "エレベーター",
    toilets: "トイレ（位置の目安）",
    referenceArea: (label) => `${label}付近（位置の目安）`,
    placePrompt: (kinds) => kinds.length > PROMPT_KINDS_MAX
      ? `${kinds.slice(0, 2).map((k) => KIND_JA[k]).join("・")}などを拡大`
      : `${kinds.map((k) => KIND_JA[k]).join("・")}を拡大`,
    fromHere: "ここから",
    toHere: "ここまで",
    endpointsFor: (label) => `${label}を経路に使う`,
    chooseOrigin: (label) => `${label}までの出発地を選んでください`,
    chooseDestination: (label) => `${label}からの目的地を選んでください`,
  },
  en: {
    title: "Levels",
    all: "All floors",
    close: "Close levels",
    list: "Level to show",
    legend: "Key",
    unpaid: "Outside gates",
    paid: "Inside gates",
    exits: "Exits",
    gates: "Gates",
    vertical: "To other levels",
    verticalHint: "Distinct stair, escalator, lift and ramp access points",
    scope: "Only passages mapped from public data; not the whole station.",
    scopePrivate: "Only passages mapped in this build's data; not the whole station.",
    empty: "No levels to show for this station yet.",
    showing: (label) => `Showing ${label}`,
    showingAll: "Showing all floors",
    placeList: "Places on this level",
    platforms: "Platforms",
    elevators: "Lifts",
    toilets: "Toilets (reference area only)",
    referenceArea: (label) => `the area around ${label} (reference only)`,
    placePrompt: (kinds) => {
      const words = kinds.map((k) => KIND_EN[k]);
      const list = words.length > PROMPT_KINDS_MAX
        ? `${words.slice(0, 2).join(", ")} or other place`
        : words.length > 1 ? `${words.slice(0, -1).join(", ")} or ${words.at(-1)}` : words[0] ?? "place";
      return `Zoom to ${/^[aeiou]/.test(list) ? "an" : "a"} ${list}`;
    },
    fromHere: "From here",
    toHere: "To here",
    endpointsFor: (label) => `Use ${label} for a route`,
    chooseOrigin: (label) => `Choose where to start for ${label}`,
    chooseDestination: (label) => `Choose where to go from ${label}`,
  },
};

/** The shell's explicit route on the shown level: whether it is drawn here, and the landings it uses to enter or leave this level. */
export type LevelRouteHint = {
  visible: boolean;
  landings: readonly { mode: string; direction: "up" | "down"; travel: "enter" | "leave" }[];
};
const ROUTE_LANDINGS_MAX = 4;
type RouteText = {
  none: string; yours: string; landings: string; more: (n: number) => string;
  enter: string; leave: string; up: string; down: string; other: string; modes: Record<string, string>;
};
const ROUTE_TEXT: Record<Lang, RouteText> = {
  ja: {
    none: "この階には経路が表示されていません", yours: "あなたの経路", landings: "この階の乗り口", more: (n) => `ほか${n}件`,
    enter: "到着", leave: "出発", up: "上り", down: "下り", other: "階移動",
    modes: { stairs: "階段", escalator: "エスカレーター", elevator: "エレベーター", lift: "エレベーター", slope: "スロープ", ramp: "スロープ" },
  },
  en: {
    none: "No route shown on this floor", yours: "Your route", landings: "Level changes on this floor", more: (n) => `+${n} more`,
    enter: "Arrive", leave: "Leave", up: "up", down: "down", other: "Level change",
    modes: { stairs: "Stairs", escalator: "Escalator", elevator: "Lift", lift: "Lift", slope: "Ramp", ramp: "Ramp" },
  },
};

export type StationLevelPanelOptions = {
  lang: Lang;
  /** Highest to lowest, as `stationLevels` returns them. */
  levels: readonly StationLevel[];
  /** A private build counts its own loaded network, which is not only public data. */
  privateBuild?: boolean;
  /** A level id, or null for all floors. Only called on a change. */
  onSelect: (levelId: string | null) => void;
  onClose: () => void;
  /** A place on the shown level to zoom to, or null for the whole level again. Only called on a change. */
  onPlace?: (poiId: string | null) => void;
  /** A press on ここから (`from`) or ここまで (`to`) for the zoomed place; never called by a level or place change. */
  onEndpoint?: (poiId: string, end: "from" | "to") => void;
};

let nextId = 0;

function node<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

/** Arrow keys walk the buttons both ways: down/right is the next one in reading order (the rail is vertical, the phone bar horizontal). */
const STEP: Record<string, 1 | -1> = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 };

export class StationLevelPanel {
  readonly el: HTMLElement;
  private lang: Lang;
  private levels: readonly StationLevel[];
  private current: string | null = null;
  private readonly title: HTMLHeadingElement;
  private readonly closeBtn: HTMLButtonElement;
  private readonly nav: HTMLDivElement;
  private readonly allBtn: HTMLButtonElement;
  private readonly list: HTMLUListElement;
  private readonly legend: HTMLUListElement;
  private readonly empty: HTMLParagraphElement;
  private readonly scope: HTMLParagraphElement;
  private readonly placeSelect: HTMLSelectElement;
  /** The zoomed place's own recorded note (`StationLevel.placeNotes`), under the select; hidden when there is none. */
  private readonly placeNote: HTMLParagraphElement;
  private readonly endpoints: HTMLDivElement;
  private readonly fromBtn: HTMLButtonElement;
  private readonly toBtn: HTMLButtonElement;
  private places: readonly LevelPlace[] = [];
  private hint: LevelRouteHint | null = null;
  private readonly route: HTMLDivElement;
  /** When a press began in the panel (event time), until its click; -Infinity when none is pending. */
  private pressAt = -Infinity;

  constructor(private readonly opts: StationLevelPanelOptions) {
    this.lang = opts.lang;
    this.levels = opts.levels;
    const id = `gteki-levels-${++nextId}`;
    this.el = node("section", "station-levels");
    this.el.id = id;
    this.el.setAttribute("role", "region");
    this.title = node("h2", "levels-title");
    this.title.id = `${id}-title`;
    this.el.setAttribute("aria-labelledby", this.title.id);
    this.closeBtn = node("button", "levels-close");
    this.closeBtn.type = "button";
    this.closeBtn.append(closeIcon());
    this.closeBtn.addEventListener("click", () => this.opts.onClose());
    const head = node("div", "levels-head");
    head.append(this.title, this.closeBtn);
    this.allBtn = node("button", "levels-all");
    this.allBtn.type = "button";
    this.allBtn.addEventListener("click", () => this.choose(null));
    this.list = node("ul", "levels-list");
    this.list.setAttribute("role", "list");
    this.legend = node("ul", "levels-legend");
    this.legend.setAttribute("role", "list");
    this.empty = node("p", "levels-empty");
    this.scope = node("p", "levels-scope");
    this.nav = node("div", "levels-nav");
    this.nav.setAttribute("role", "group");
    this.nav.append(this.allBtn, this.list);
    // One native select for the shown level's gates, platforms, exits, lifts and toilets; its first option shows the whole level.
    this.placeSelect = node("select", "levels-place");
    this.placeSelect.addEventListener("change", () => {
      this.renderEndpoints();
      this.opts.onPlace?.(this.placeSelect.value || null);
    });
    this.placeNote = node("p", "levels-place-note");
    this.placeNote.id = `${id}-place-note`;
    this.placeNote.hidden = true;
    // The explicit endpoint pair for the zoomed place; hidden unless the shell marked that place as an endpoint.
    this.endpoints = node("div", "levels-endpoints");
    this.endpoints.setAttribute("role", "group");
    this.fromBtn = node("button", "levels-endpoint levels-from");
    this.toBtn = node("button", "levels-endpoint levels-to");
    for (const [b, end] of [[this.fromBtn, "from"], [this.toBtn, "to"]] as const) {
      b.type = "button";
      b.addEventListener("click", () => this.useEndpoint(end));
    }
    this.endpoints.append(this.fromBtn, this.toBtn);
    this.route = node("div", "levels-route");
    this.route.hidden = true;
    this.el.append(head, this.nav, this.placeSelect, this.placeNote, this.endpoints, this.route, this.empty, this.legend, this.scope);
    // Arrow keys walk the floor buttons like a lift panel; Escape closes the layer (the shell returns focus).
    this.el.addEventListener("keydown", (e) => this.onKey(e));
    // Focus by Tab, Option+Tab or assistive tech brings the control into view under the pinned head, as arrow keys do.
    // A press's own focus (Chromium focuses on mousedown) is left alone, so the target cannot slide out from under
    // the finger before its click. Checked again next frame, once WebKit has laid out and run its own focus scroll.
    const done = () => { this.pressAt = -Infinity; };
    this.el.addEventListener("pointerdown", (e) => { this.pressAt = e.timeStamp; }, true);
    for (const t of ["click", "pointercancel"]) this.el.addEventListener(t, done, true);
    this.el.addEventListener("focusin", (e) => {
      const t = e.target as HTMLElement;
      if (e.timeStamp - this.pressAt < 1000 || t === this.el) return;
      this.reveal(t);
      globalThis.requestAnimationFrame?.(() => { if (document.activeElement === t) this.reveal(t); });
    });
    this.render();
  }

  /** The place zoomed to on the shown level, or null for the whole level. */
  get place(): string | null {
    return this.placeSelect.value || null;
  }

  /**
   * The shown level's places (gates, then platforms, exits, lifts and toilets; each id once), with
   * `selected` chosen when listed, else the whole level. No places hides the select. Never calls back.
   */
  setPlaces(places: readonly LevelPlace[], selected: string | null = null): void {
    const seen = new Set<string>();
    this.places = PLACE_KINDS.flatMap((kind) => places.filter((p) => p.kind === kind && !seen.has(p.id) && seen.add(p.id)));
    this.renderPlaces(selected);
  }

  /**
   * The explicit route's state for the shown level, or null for none (no difference at all). Kept across language
   * and level changes, shown only while a level (not All floors) is selected, and dropped when All floors is chosen.
   * Never calls back.
   */
  setRouteHint(state: LevelRouteHint | null): void {
    this.hint = state ? { visible: state.visible, landings: state.landings.map((l) => ({ ...l })) } : null;
    this.renderRoute();
  }

  private renderRoute(): void {
    const hint = this.hint;
    const r = this.route;
    if (!hint || this.current === null) { r.replaceChildren(); r.hidden = true; r.classList.remove("is-none"); return; }
    const t = ROUTE_TEXT[this.lang];
    r.hidden = false;
    r.classList.toggle("is-none", !hint.visible);
    if (!hint.visible) { r.replaceChildren(node("span", "levels-route-text", t.none)); return; }
    const swatch = node("span", "levels-route-swatch");
    swatch.setAttribute("aria-hidden", "true");
    const head = node("div", "levels-route-head");
    head.append(swatch, node("span", "levels-route-text", t.yours));
    const kids: HTMLElement[] = [head];
    const seen = new Set<string>();
    const items = hint.landings.filter((l) => {
      const k = `${l.mode}|${l.direction}|${l.travel}`;
      return !seen.has(k) && seen.add(k);
    });
    if (items.length) {
      const ul = node("ul", "levels-route-landings");
      ul.setAttribute("role", "list");
      ul.setAttribute("aria-label", t.landings);
      for (const l of items.slice(0, ROUTE_LANDINGS_MAX)) {
        const mode = t.modes[l.mode.toLowerCase()] ?? t.other;
        const travel = l.travel === "enter" ? t.enter : t.leave;
        const dir = l.direction === "up" ? t.up : t.down;
        const li = node("li", `levels-route-landing is-${l.travel}`);
        li.setAttribute("aria-label", this.lang === "ja" ? `${travel}・${mode}・${dir}` : `${travel}, ${mode.toLowerCase()}, ${dir}`);
        const arrow = node("span", "levels-route-arrow", l.direction === "up" ? "↑" : "↓");
        const label = node("span", "levels-route-mode", mode);
        const tag = node("span", "levels-route-travel", travel);
        for (const s of [arrow, label, tag]) s.setAttribute("aria-hidden", "true");
        li.append(arrow, label, tag);
        ul.append(li);
      }
      if (items.length > ROUTE_LANDINGS_MAX) ul.append(node("li", "levels-route-more", t.more(items.length - ROUTE_LANDINGS_MAX)));
      kids.push(ul);
    }
    r.replaceChildren(...kids);
  }

  /** The selected level id, or null for all floors. */
  get selected(): string | null {
    return this.current;
  }

  get text(): LevelText {
    return LEVEL_TEXT[this.lang];
  }

  /**
   * New language (and the levels relabelled for it). The selection survives when its level is still listed;
   * returns false when it was dropped, so the shell can let its overlay go too.
   */
  setLevels(levels: readonly StationLevel[], lang: Lang): boolean {
    this.lang = lang;
    this.levels = levels;
    const kept = this.current === null || levels.some((l) => l.id === this.current);
    if (!kept) { this.current = null; this.places = []; this.hint = null; }
    this.render();
    this.revealSelected();
    return kept;
  }

  /** Mark a level as shown without calling back (the shell already acted on it, or reset it). */
  setSelected(levelId: string | null): void {
    const next = levelId !== null && this.levels.some((l) => l.id === levelId) ? levelId : null;
    if (next === this.current) return;
    this.current = next;
    if (next === null) this.hint = null;
    this.places = [];
    this.renderPlaces(null);
    this.syncSelection();
    this.revealSelected();
  }

  /** Focus the shown choice (All floors when nothing else is), without scrolling the page. */
  focus(): void {
    const target = this.pressedButton() ?? this.closeBtn;
    target.focus({ preventScroll: true });
    this.reveal(target);
  }

  /** Scroll the shown choice into its own list (the phone's pill bar, the rail's floor list or the scrolling rail); never the page. */
  revealSelected(): void {
    const b = this.pressedButton();
    if (b) this.reveal(b);
  }

  /** True when focus is inside the panel. */
  get hasFocus(): boolean {
    return this.el.contains(document.activeElement);
  }

  private choose(levelId: string | null): void {
    if (levelId === this.current) return;
    this.current = levelId;
    if (levelId === null) this.hint = null;
    // A new level brings its own places (the shell lists them); the last level's go now.
    this.places = [];
    this.renderPlaces(null);
    this.syncSelection();
    this.revealSelected();
    this.opts.onSelect(levelId);
  }

  private buttons(): HTMLButtonElement[] {
    return [this.allBtn, ...this.list.querySelectorAll<HTMLButtonElement>(".levels-btn")].filter((b) => !b.hidden);
  }

  private pressedButton(): HTMLButtonElement | undefined {
    return this.buttons().find((b) => b.getAttribute("aria-pressed") === "true");
  }

  /**
   * Bring `target` inside whichever of its scrollers overflows (the nav scrolls sideways on a phone, the list down on
   * the rail), then inside the panel itself when it is the scroller (the short-landscape rail), below its pinned head
   * and above its 8 px bottom padding (so a focus ring is not clipped).
   */
  private reveal(target: HTMLElement): void {
    const head = this.title.parentElement!;
    for (const box of [this.list, this.nav, this.el]) {
      const panel = box === this.el;
      if (!box.contains(target) || (panel && (head.contains(target) || !/auto|scroll/.test(getComputedStyle(box).overflowY)))) continue;
      const r = target.getBoundingClientRect();
      const b = box.getBoundingClientRect();
      const top = panel ? Math.max(b.top, head.getBoundingClientRect().bottom) : b.top, bottom = panel ? b.bottom - 8 : b.bottom;
      if (!panel && box.scrollWidth > box.clientWidth + 1) {
        if (r.left < b.left) box.scrollLeft -= b.left - r.left + 12;
        else if (r.right > b.right) box.scrollLeft += r.right - b.right + 12;
      }
      if (box.scrollHeight > box.clientHeight + 1) {
        if (r.top < top) box.scrollTop -= top - r.top;
        else if (r.bottom > bottom) box.scrollTop += r.bottom - bottom;
      }
    }
  }

  private onKey(e: KeyboardEvent): void {
    this.pressAt = -Infinity;
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === "Escape") {
      // The place select keeps the browser's own Escape (an open list closes, nothing else happens).
      if (e.target === this.placeSelect) return;
      e.preventDefault();
      e.stopPropagation();
      this.opts.onClose();
      return;
    }
    const buttons = this.buttons();
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (at < 0) return;
    let next = -1;
    const step = STEP[e.key];
    if (step) next = Math.min(buttons.length - 1, Math.max(0, at + step));
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = buttons.length - 1;
    if (next < 0) return;
    e.preventDefault();
    buttons[next]!.focus({ preventScroll: true });
    this.reveal(buttons[next]!);
  }

  private render(): void {
    const t = this.text;
    this.el.lang = this.lang;
    this.title.textContent = t.title;
    this.closeBtn.setAttribute("aria-label", t.close);
    this.closeBtn.title = t.close;
    this.allBtn.textContent = t.all;
    this.nav.setAttribute("aria-label", t.list);
    this.legend.setAttribute("aria-label", t.legend);
    this.list.replaceChildren(...this.levels.map((level) => {
      const li = node("li");
      const b = node("button", "levels-btn");
      b.type = "button";
      b.dataset.level = level.id;
      b.append(node("span", "levels-node"), node("span", "levels-label", level.label));
      b.addEventListener("click", () => this.choose(level.id));
      li.append(b);
      return li;
    }));
    this.empty.textContent = t.empty;
    this.empty.hidden = this.levels.length > 0;
    this.allBtn.hidden = this.levels.length === 0;
    this.scope.textContent = this.opts.privateBuild ? t.scopePrivate : t.scope;
    this.renderPlaces(this.place);
    this.syncSelection();
  }

  /** The select: the reset option naming the kinds present, then a group per kind in the panel's own words. */
  private renderPlaces(selected: string | null): void {
    const t = this.text;
    const select = this.placeSelect;
    const kinds = PLACE_KINDS.filter((k) => this.places.some((p) => p.kind === k));
    select.setAttribute("aria-label", t.placeList);
    const reset = node("option", undefined, t.placePrompt(kinds));
    reset.value = "";
    const heading: Record<LevelPlaceKind, string> = { gate: t.gates, platform: t.platforms, exit: t.exits, elevator: t.elevators, toilet: t.toilets };
    select.replaceChildren(reset, ...kinds.map((kind) => {
      const group = node("optgroup");
      group.label = heading[kind];
      for (const p of this.places) {
        if (p.kind !== kind) continue;
        const option = node("option", undefined, p.label);
        option.value = p.id;
        group.append(option);
      }
      return group;
    }));
    select.value = selected !== null && this.places.some((p) => p.id === selected) ? selected : "";
    select.hidden = this.places.length === 0;
    this.renderEndpoints();
  }

  /** The zoomed place when the shell marked it as a planner endpoint (a gate, exit or platform only), else undefined. */
  private endpointPlace(): LevelPlace | undefined {
    const id = this.place;
    const p = id === null ? undefined : this.places.find((x) => x.id === id);
    return p?.endpoint && ENDPOINT_KINDS.has(p.kind) && this.opts.onEndpoint ? p : undefined;
  }

  /** Show the pair for the zoomed endpoint place only, bound to its id; any other state hides it. */
  private renderEndpoints(): void {
    const t = this.text;
    const p = this.endpointPlace();
    this.fromBtn.textContent = t.fromHere;
    this.toBtn.textContent = t.toHere;
    this.endpoints.dataset.place = p?.id ?? "";
    if (p) this.endpoints.setAttribute("aria-label", t.endpointsFor(p.label));
    else this.endpoints.removeAttribute("aria-label");
    this.endpoints.hidden = !p;
    // The zoomed place's recorded note (a lift's unconfirmed stop, say), as the data words it; tied to the select.
    const id = this.place;
    const text = id !== null && this.places.some((x) => x.id === id) ? this.levels.find((l) => l.id === this.current)?.placeNotes?.[id] : undefined;
    this.placeNote.textContent = text ?? "";
    this.placeNote.hidden = !text;
    if (text) this.placeSelect.setAttribute("aria-describedby", this.placeNote.id);
    else this.placeSelect.removeAttribute("aria-describedby");
  }

  /** A press counts only for the place the pair was drawn for, while it is still the zoomed endpoint place. */
  private useEndpoint(end: "from" | "to"): void {
    const p = this.endpointPlace();
    if (!p || this.endpoints.hidden || this.endpoints.dataset.place !== p.id) return;
    this.opts.onEndpoint!(p.id, end);
  }

  /**
   * Pressed state, and the key for the level in view: a line swatch for each passage kind the level actually
   * draws (outside the gates in green, inside in lilac), then the yellow exit ring, white gate square and pale
   * vertical tick with their counts, in the overlay's own colours. All floors draws no overlay, so no key.
   */
  private syncSelection(): void {
    const t = this.text;
    this.renderRoute();
    this.allBtn.setAttribute("aria-pressed", String(this.current === null));
    for (const b of this.list.querySelectorAll<HTMLButtonElement>(".levels-btn")) {
      b.setAttribute("aria-pressed", String(b.dataset.level === this.current));
    }
    const level = this.levels.find((l) => l.id === this.current);
    this.el.classList.toggle("has-level", Boolean(level));
    if (!level) { this.legend.replaceChildren(); this.legend.hidden = true; return; }
    this.legend.hidden = false;
    const key = (kind: string, label: string, count?: number, hint?: string) => {
      const li = node("li", `levels-key levels-key-${kind}`);
      if (hint) li.title = hint;
      const swatch = node("span", "levels-swatch");
      swatch.setAttribute("aria-hidden", "true");
      li.append(swatch, node("span", "levels-key-label", label));
      if (count !== undefined) li.append(node("span", "levels-key-count", String(count)));
      return li;
    };
    const keys: HTMLLIElement[] = [];
    if (level.hasUnpaid) keys.push(key("unpaid", t.unpaid));
    if (level.hasPaid) keys.push(key("paid", t.paid));
    keys.push(key("exits", t.exits, level.exits), key("gates", t.gates, level.gates), key("vertical", t.vertical, level.vertical, t.verticalHint));
    this.legend.replaceChildren(...keys);
  }
}

function closeIcon(): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  svg.classList.add("levels-close-icon");
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", "M4 4l8 8M12 4l-8 8");
  svg.append(path);
  return svg;
}
