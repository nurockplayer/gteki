import { ESCALATOR_MPS, type StationBoarding, type StationLook } from "@gteki/scene-api";
import { createRouter, DEFAULT_PROFILE, describeRoute, destinationNodeIds, explainNoPathBetween, floorDisplayName, instructionPoints, nodeDisplayZ, routeBetween, routePolyline, ROUTE_PACE } from "@gteki/navigation";
import type { Instruction, NoPathCause, PolylinePoint, RouteFailure, RouteProfile, RouteResult, Router } from "@gteki/navigation";
import type { Poi, Source, StationBundle, Tenant } from "@gteki/schema";
import { createSearchIndex, searchKey } from "@gteki/search";
import type { SearchHit, SearchIndex } from "@gteki/search";
import { Box3, Vector3 } from "three";
import { centralStart, planSeibuWalk, seibuAnnex, planAquarium, planCentralWalk, planPassage, planSunshineWalk, sunshineAquarium, sunshineBridge, sunshineEntry, sunshineFountain, sunshineWest, type CentralStop } from "./centralWalk.ts";
import { westStops } from "./centralWest.ts";
import type { Exit35Walk } from "./exit35Walk.ts";
import { prepareRailStage } from "./railStage.ts";
import { Explorer, type ExplorerEvents, type ExplorerOptions } from "../explorer/explorer.ts";
import { grandReturn } from "./grandReturn.ts";
import { R } from "../explorer/geometry.ts";
import { configureOpeningShot, OPENING_SHOTS } from "../explorer/followCamera.ts";
import { pixelRatioCap } from "../explorer/pixelRatio.ts";
import { castAll } from "../explorer/raycast.ts";
import { prepareRayTrees } from "../explorer/meshBvh.ts";
import { avatarGlbUrl, avatarKind, catGait } from "../explorer/avatarSelection.ts";
import { catCameraEnabled } from "../explorer/catCameraWiring.ts";
import { resolveStationLook } from "../explorer/station-look.ts";
import { guideStops } from "../explorer/guideStops.ts";
import { cumulativeLengths } from "../explorer/walker.ts";
import { firstStopFor, guideKeyActionGuarded, instructionStartsM, jumpTarget, StepClock } from "../explorer/guideSteps.ts";
import { DEFAULT_GUIDE_TIER, guidePaceSpans, guideTierSpeed, isGuideTier, nextGuideTier, paceReadout, polylineLengthM, rideCuts, watchedDistance, type GuideTierId, type PaceSpan } from "../explorer/guidePace.ts";
import { coverageText, initialLang, pick, strings, type Lang } from "../i18n.ts";
import { HOURS_STALE_DAYS, hoursStale, printedHours } from "../hours.ts";
import { loadHolidays, openNow } from "../openNow.ts";
import { listStations, PRIVATE_BUILD, StationLoadError, type LoadedStation, type StationEntry } from "../registry.ts";
import { farePassThroughView } from "./farePassThroughText.ts";
import { noPathView } from "../noPath.ts";
import { isUnlocatedShop, noRouteText, poiNoteText } from "./noRouteText.ts";
import { firstDirection, OEDO_PLATFORM } from "./firstDirection.ts";
import { onwardTrip } from "./onwardTrip.ts";
import { unverifiedSources } from "./unverifiedSteps.ts";
import { appendLevelChanges } from "./levelChanges.ts";
import { categoriesIn } from "./categoryFilter.ts";
import { barrierFreeResults } from "./barrierFree.ts";
import { arrivalPrecision, merchantCardEl, merchantCardModel } from "./merchantCard.ts";
import { stationClock } from "../stationClock.ts";
import { assetDerivationPresentation, dataFileCredits, dataFileRowText, factsOnlyCredit, MODEL_CREDITS, overrideCredits, sourceCredit } from "../credits.ts";
import { creditEntries, creditLineFor, entryRightsLabels, groupLicenses } from "../creditLine.ts";
import { applyAria, COMBO_CLOSED, comboboxKeys, inputAria, isImeKeydown, listboxRole, normalizeCombo, optionAria, type ComboState } from "./combobox.ts";
import { createLabelSearch, nodeLabel, poiLabel } from "./labels.ts";
import { tenantAsOfNote, tenantCheckedDate, tenantDestinationTitle, printedFloor, tenantLabel, tenantResultTags } from "./tenantDisplay.ts";
import { LiveRegion, freshnessReason, joinLive, routeLiveMessage, searchLiveMessage, unknownLabel } from "./live.ts";
import { MascotSlot, type MascotEvent } from "./mascot.ts";
import { REDUCED_MOTION_QUERY, watchReducedMotion } from "./motion.ts";
import { hasRailRides, platformRide, type RailBoarding, type RailDemoLink } from "./railTravel.ts";
import { matchingWalk, type StationWalk, WalkBook } from "./stationWalks.ts";
import { journalLabel, openWalkJournal, walkMilestone } from "./walkJournal.ts";
import { spawnHeading } from "./spawnHeading.ts";
import { StationIdentityView } from "./identityCard.ts";
import type { RailRideDemo } from "./railRideDemo.ts";
import type { SeibuWing } from "./seibuAnnex.ts";
import type { AtlasGate, StoreAtlasPanel, TenantHit } from "./storeAtlasPanel.ts";
import type { AtlasStore, AtlasText } from "../explorer/storeAtlas.ts";
import type { LevelPlace, LevelPlaceKind, LevelRouteHint, StationLevelPanel } from "./stationLevelPanel.ts";
import type { StationLevel } from "../explorer/stationLevels.ts";
import { levelSectionY } from "../explorer/stationSection.ts";
// Styles only (the entry button is on screen before the rail's code loads); the panel module itself loads on click.
import "./stationLevelPanel.css";
import { storeGateAccess, storeGateOptions } from "../explorer/storeGates.ts";
import { shouldHandleGuideKey } from "./railKeyGuard.ts";
import { Minimap } from "./minimap.ts";
import { topStepInfo } from "./topStepInfo.ts";
import { PanelFold } from "./panelFold.ts";
import { InteractionPrompt } from "./interactionPrompt.ts";
import { emptySuggestions, exampleQueries, pushRecent, readRecent, writeRecent } from "./emptySuggestions.ts";
import { coldOpenPair, demoPair, markFirstRunDone, shouldShowFirstRun } from "./firstRun.ts";
import { countdownCard, escalatorArrow, guideCardText, type GuideCard } from "./guideCard.ts";
import { escalatorEtaSuffix } from "./escalatorEta.ts";
import { bootProgress, FrameReadiness, type BootStage } from "./bootCard.ts";
import { shortStationLabel } from "./shortStationLabel.ts";
import { stationCrossing, crossingRequest } from "./stationCrossing.ts";
import { createGateNotice, jrGateText } from "../explorer/gateNotice.ts";
import { canonicalizeWalk, nextRequested, walkParams } from "../next.ts";
import { directoryHref, hasGameContext, homeHref, isLandingStation, landingFor, landingHref, stationHref, SWITCH_STATIONS, SWITCH_TRIAL_STATIONS, type LandingStation, type SwitchStation } from "./stationLinks.ts";
import { hudIcon, type HudIcon } from "./hudIcons.ts";
import { feedbackStrings, type FeedbackLang } from "../i18n.ts";
import { approxArea, mountApproxArea } from "./searchPosition.ts";

/** Public dead end on E27's B1 where the illustrative passage to the JR South Gate starts. */
const SOUTH_PASSAGE = "n:c01041e096fe4f6c8ed23520375ef2fd";

/** The station each boardable track's train is bound for, and the train button's wording for it. */
type BoardOffer = { to: string; ja: string; en: string };
const BOARDINGS: Partial<Record<string, Record<number, BoardOffer>>> = {
  yoyogi: {
    1: { to: "shinjuku", ja: "1番線 新宿・池袋方面に乗る", en: "Board 1 · Shinjuku & Ikebukuro" },
    2: { to: "tokyo", ja: "2番線 渋谷・品川方面に乗る", en: "Board 2 · Shibuya & Shinagawa" },
  },
  koenji: {
    4: { to: "shinjuku", ja: "4番線 新宿方面に乗る", en: "Board 4 · Shinjuku" },
  },
};
const boardsAt = (key: string | undefined): boolean => key !== undefined && Object.hasOwn(BOARDINGS, key);
const boardOffer = (key: string | undefined, track: number): BoardOffer | undefined => key === undefined ? undefined : BOARDINGS[key]?.[track];

/**
 * The platform floor beside the door the rider boarded, on Shinjuku platform 8 (Chuo Rapid E233).
 * Koenji and Shinjuku number the same 40 doors west to east, so the door index maps onto the plan's
 * door positions. An E233 stands there with the same six open doors as the South segment; a door outside
 * it lands beside the nearest modelled platform door.
 */
function southPlatformPlace(plan: typeof import("../grand/plan.ts"), boarded: RailBoarding | undefined) {
  if (!boarded || !Number.isInteger(boarded.door)) return null;
  const t = plan.trackNo(8);
  const doors = plan.carCentres(t).flatMap((c, i, all) =>
    plan.doorOffsets(t.line, plan.carEnd(i, all.length)).map(d => c + d));
  const mapped = doors[boarded.door];
  if (mapped === undefined) return null;
  const flight = plan.southFlight(8);
  const w = flight.doors.includes(mapped) ? mapped
    : flight.doors.reduce((a, b) => Math.abs(b - mapped) < Math.abs(a - mapped) ? b : a);
  const across = flight.island.u + flight.t.side * 2.6;
  const stair = flight.island.u + (plan.STAIR[0] + plan.STAIR[1]) / 2;
  const at = (u: number, at: number) => { const [x, z] = plan.S.to(u, at); return { x, y: -z, z: plan.Y.platform }; };
  // Face the foot of the platform's south stairs (flight.w0), not the island across. Doors beside the
  // flight (past its foot along +w) reach it back along the platform, not through the stair well's side.
  const foot = flight.flight.w0;
  return { door: at(across, w), aisle: w >= foot ? at(across, foot) : at(stair, foot) };
}

/** The open store floor directory (2026-12-15 JST); its modules load on the click that opens it. */
type AtlasSession = {
  /** Bumped on every open and close: a load that finishes after either is dropped. */
  generation: number;
  station: LoadedStation;
  opener: HTMLElement | null;
  initialStore?: string;
  initialListing?: TenantHit;
  /** Opened from the walk (#2366): closing returns there. Unset when the visitor was already on the overview. */
  fromWalk?: boolean;
  /** The first panel was up on opening, with the landing's opening shot if the visitor had not looked around yet. */
  landing?: { shot: Explorer["openingShot"] };
  /** A Central 2 trip paused at its destination while the visitor browses. */
  parkedWalk?: Exit35Walk;
  panel: StoreAtlasPanel | null;
  view: ReturnType<typeof import("../explorer/storeAtlasView.ts").mountStoreAtlas> | null;
  /** The loaded stores, as handed to the panel (empty until they arrive). */
  stores: readonly AtlasStore[];
  /** The selected store's mapped station exit, marked on its existing label; null when it has none. */
  exitPoiId: string | null;
  /** The open entrance card: its details and illustrative overlay, both loaded on its click. */
  access: AtlasAccessSession | null;
  /** The open (or opening) interior view; closing it disposes the renderer. */
  interior: { close(): void } | null;
};

/** An isolated display floor has no connection to a station exit or a gate. Recheck even on a stale panel callback. */
function onExhibit(a: AtlasSession, selection = a.panel?.selection): boolean {
  if (!selection?.storeId || !selection.level) return false;
  return a.stores.find(s => s.id === selection.storeId)?.floors.some(f => f.level === selection.level && f.exhibit === true) === true;
}

type AccessViewModule = typeof import("../explorer/storeAccessView.ts");
type AtlasAccessSession = {
  data: NonNullable<Awaited<ReturnType<typeof import("../explorer/storeAccess.ts").loadStoreAccess>>> | null;
  mount: AccessViewModule["mountStoreAccess"] | null;
  view: ReturnType<AccessViewModule["mountStoreAccess"]> | null;
  door: number;
  full: boolean;
};

/**
 * The store (and floor, when one was picked) an explicit atlas handoff came from (2026-12-15 JST). It describes the
 * destination only while that destination is still the handed-off POI of the same loaded station; the route itself
 * always ends there: the store's mapped station exit (`exit`), or the ticket gate its official access page names
 * (`gate`), never the store or its interior. A gate handoff is re-resolved by `storeId` through `storeGateAccess`
 * on the station's public base bundle every time it is shown (2026-12-16 JST).
 */
type AtlasHandoff = { poiId: string; storeId: string; station: LoadedStation; store: AtlasText; level: string | null; kind: "exit" | "gate" };

/**
 * The phone layout for the level rail and its route handoff (2026-12-16 JST): the 720 px layout, or a short touch
 * landscape (e.g. 844 x 390, the same query the sheet's CSS uses), where the folded planner leaves the route sheet
 * only a sliver. A fine pointer above 720 px keeps the desktop planner and sheet.
 */
const compactPhone = (): boolean =>
  typeof matchMedia === "function" && (matchMedia("(max-width: 720px)").matches || matchMedia("(pointer: coarse) and (max-height: 480px)").matches);

/**
 * The open station level rail (2026-12-16 JST): a view layer over the full overview, never a route or a move; only an
 * explicit ここから / ここまで press hands a zoomed place to the planner (`useLevelPlace`). Its panel and the level
 * data load on the click that opens it; a close, station change or mode change drops a stale load.
 */
type LevelsSession = {
  /** Bumped on every open and close: a load or selection that lands after either is dropped. */
  generation: number;
  /** The live loaded station (identity only: a station change drops the session). */
  station: LoadedStation;
  /**
   * The one bundle every level read uses (levels, highlight, places, connector, labels): the station's own parsed
   * data (`baseBundle`), never a `?next=1` preview expansion layered over it; the plain bundle when nothing expanded.
   * The router, search and full overview keep `station.bundle`.
   */
  bundle: StationBundle;
  mod: typeof import("../explorer/stationLevels.ts") | null;
  panel: StationLevelPanel | null;
  /** The levels in the current language, highest first, as the panel lists them. */
  levels: StationLevel[];
  /** The selected level's highlight (at the close-up scale while a place is zoomed to); null while All floors is shown. */
  mount: { bounds: import("three").Box3; dispose(): void; relabel?(lang: Lang): void } | null;
  surveyEntry?: HTMLButtonElement;
  surveyRequest?: object;
  /** The POI labels on screen are the shown level's subset: leaving the level or the layer redraws them all. */
  labelsFiltered: boolean;
  /** The place zoomed to on the shown level (its label drawn as selected); null for the whole level. */
  place: string | null;
  /** The shown level's part of the explicit route (blue strokes, loaded on demand); dropped with the mount. */
  ink: { dispose(): void } | null;
  /** The explorer hides the full all-level route while a level is mounted (restored by the drop). */
  routeHidden: boolean;
  /** A route hint went to the panel and has not been cleared. */
  hinted: boolean;
};

/**
 * The level panel's place select lists only these POI categories (gates, platforms, exits, then lifts and toilets);
 * a toilet is a reference area only, never a surveyed door or entry.
 */
const LEVEL_PLACE_KIND: Partial<Record<Poi["category"], LevelPlaceKind>> = { ticket_gate: "gate", platform: "platform", exit: "exit", elevator: "elevator", toilet: "toilet" };
/** The only level places the planner may take as an endpoint (ここから / ここまで); never a lift or a toilet. */
const LEVEL_ENDPOINT_CATEGORIES: ReadonlySet<Poi["category"]> = new Set<Poi["category"]>(["ticket_gate", "platform", "exit"]);
/** Plan footprint (metres) and height of the box framed around a chosen place's connector. */
const LEVEL_PLACE_FRAME_M = 22;
const LEVEL_PLACE_FRAME_H_M = 4;

/** The level rail's entry and failure text; the rail's own strings load with it. */
const SURVEY_TITLE = { ja: "地下空間の3D断面 · 2023", en: "Underground survey · 2023" };
const LEVELS_ENTRY = {
  ja: { label: "階層", title: "駅の階層をひとつずつ表示", failed: "階層を開けませんでした" },
  en: { label: "Levels", title: "Show the station one level at a time", failed: "Couldn't open the levels" },
} as const;

/** The Ikebukuro landing's boot card: the station and the gate it opens at (`c_g2`, JR Central 2 Gate). */
const isParcoMain = (q: string) => /^池袋(?:ぱるこ|parco)(?:本館)?$/.test(searchKey(q));

const IKEBUKURO_BOOT = {
  ja: { title: "池袋", sub: "中央2改札" },
  en: { title: "Ikebukuro", sub: "Central 2 Gate" },
} as const;

/** The entry's glyph: two levels cut in section with an up/down shaft (the store button shows stacked plates). */
function levelsIcon(): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 20 20");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  svg.classList.add("levels-entry-icon");
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", "M2.5 6.5h8M2.5 13.5h8M15 3.5v13M12.5 6 15 3.5 17.5 6M12.5 14 15 16.5 17.5 14");
  svg.append(path);
  return svg;
}

/** IANA time zone of the supported stations; routes are timed in it and waits name it. */
const STATION_TIME_ZONE = "Asia/Tokyo";

/** Where a route starts: a POI (via its verified entrances) or a graph node (spawn / avatar). */
type Origin = { kind: "poi"; poi: Poi; atPreviewEntrance?: boolean } | { kind: "node"; nodeId: string; label: string };

/** A destination picked at another station while a departure is chosen here: shown beside it, never routed. */
interface Onward { station: StationEntry; directory: StationBundle; poi: Poi; tenant: Tenant | null }
/** The departure left behind by opening an onward station, to come back to. */
interface TripBack { station: StationEntry; origin: Origin; onward: Onward }

interface State {
  lang: Lang;
  entries: StationEntry[];
  entry: StationEntry | null;
  loaded: LoadedStation | null;
  router: Router | null;
  search: SearchIndex | null;
  origin: Origin | null;
  destination: Poi | null;
  /** Set when the destination was picked through a store's brand directory (#419); routing still goes to the store. */
  destinationTenant: Tenant | null;
  /** Set by the store atlas's route action; shown beside the destination only while it is that same exit. */
  atlasHandoff: AtlasHandoff | null;
  /** Set only while `destination` is null. */
  onward: Onward | null;
  tripBack: TripBack | null;
  profile: { stepFree: boolean; unpaidOnly: boolean; strictHours: boolean };
  route: RouteResult | RouteFailure | null;
  /** Which enabled option made the last `no_path` refuse (null = not a no_path). */
  noPath: NoPathCause | null;
  /** The search category filter (#213): one of the loaded station's categories, or null for no filter. */
  filter: Poi["category"] | "barrier_free" | null;
  openNow: boolean;
  polyline: PolylinePoint[];
  instructions: Instruction[];
  activeInstruction: number;
}

const GUIDE_TIER_KEY = "gteki.guideTier";

function safeStorage(): Storage | null {
  try { return localStorage; } catch { return null; }
}

// Carry the stamp book through explorer URL rewrites when browser storage is unavailable.
function rallyFragment(): string {
  return /^#stamps=(?:(?:13|17)(?:,(?:13|17))?)?$/.test(location.hash) ? location.hash : "";
}

function readGuideTier(): GuideTierId {
  try {
    const v = localStorage.getItem(GUIDE_TIER_KEY);
    return isGuideTier(v) ? v : DEFAULT_GUIDE_TIER;
  } catch { return DEFAULT_GUIDE_TIER; }
}

function writeGuideTier(id: GuideTierId): void {
  try { localStorage.setItem(GUIDE_TIER_KEY, id); } catch { /* storage unavailable: the choice lasts for the session */ }
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};


// Provisional store search destinations, measured to the modeled exit rather than an entrance.
const nearestModeledExits: Record<string, string> = {
  "shop-sjk-isetan-honkan": "poi:exit:1", "shop-sjk-isetan-mens": "poi:exit:1",
  "shop-sjk-odakyudept": "poi:exit:1", "shop-sjk-keio": "poi:exit:1",
  "shop-sjk-takashimaya": "poi:exit:4", "shop-sjk-marui-honkan": "poi:exit:1",
  "shop-sjk-marui-annex": "poi:exit:1", "shop-sjk-lumine1": "poi:exit:1",
  "shop-sjk-lumine2": "poi:exit:1", "shop-sjk-lumineest": "poi:exit:1",
  "shop-sjk-newoman": "poi:exit:3",
};

export class App {
  private readonly s: State = {
    lang: initialLang(), entries: [], entry: null, loaded: null, router: null, search: null,
    origin: null, destination: null, destinationTenant: null, atlasHandoff: null, onward: null, tripBack: null, profile: { stepFree: false, unpaidOnly: false, strictHours: false },
    route: null, noPath: null, filter: null, openNow: false, polyline: [], instructions: [], activeInstruction: 0,
  };
  private explorer!: Explorer;
  private explorerEvents!: ExplorerEvents;
  private explorerOptions!: ExplorerOptions;
  private platformStage?: {
    station: LoadedStation; ride: RailRideDemo; host: HTMLElement; explorer: Explorer; events: ExplorerEvents;
    work: ReturnType<typeof prepareRailStage>;
  };
  private readonly editingSearch = { from: false, to: false };
  private panelFold!: PanelFold;
  private readonly identityView = new StationIdentityView();
  private book: WalkBook | null = null;
  private railRide: RailRideDemo | null = null;
  /** The open door offered right now; unchanged frames keep the same object so a click validates against it. */
  private boardPrompt: StationBoarding | null = null;
  /** The track, door and service of the last valid press, for the ride that follows. */
  private boarded: StationBoarding | null = null;
  /** The closed-train stop an automatic ride started from, so leaving that ride does not start it again. */
  private autoRideService: string | symbol | null = null;
  /** The ride scene's code loads on the click that starts it, never with the cold open. */
  private railRideLoading = false;
  private loadRailRoutes = () => import("./railRoutes.ts");
  private loadRailRideDemo = () => import("./railRideDemo.ts");
  private loadRidePicker = () => import("./ridePicker.ts");
  /**
   * The active ride's destination data and scene module load, started before alighting and reused on arrival.
   * A rejected load stays resolved as `ok: false` so it is never an unhandled rejection; the arrival retries it.
   */
  private railLoad: {
    ride: RailRideDemo;
    station: StationEntry;
    previewNext: boolean;
    look: StationLook | undefined;
    /** Started in the background before arrival: a failed one is tried again once on arrival. */
    preload: boolean;
    promise: Promise<{ ok: true; loaded: LoadedStation } | { ok: false; error: unknown }>;
  } | null = null;
  private readonly ui = {
    stationSelect: el("select", "station-select"),
    banner: el("div", "banner"),
    fromInput: el("input", "field-input"),
    toInput: el("input", "field-input"),
    fromNote: el("p", "field-note"),
    toNote: el("p", "field-note"),
    toAtlas: el("p", "field-note atlas-handoff"),
    tripBack: el("div", "trip-back"),
    swap: el("button", "swap", "⇅"),
    fromResults: el("div", "results"),
    toResults: el("div", "results"),
    fields: el("div", "fields"),
    filterRow: el("div", "filter-row"),
    categoryFilter: el("select", "category-filter"),
    openNowFilter: el("input", "open-now-filter"),
    openNowLabel: el("span"),
    firstRun: el("div", "first-run"),
    firstRunTry: el("button", "first-run-try"),
    firstRunClose: el("button", "first-run-close", "×"),
    spawnChips: el("div", "chips"),
    profile: el("div", "chips profile"),
    sheet: el("section", "sheet"),
    hud: el("div", "hud"),
    topbar: el("header", "topbar"),
    minimap: new Minimap(() => this.explorer.getPose(), () => this.explorer.previewNext),
    coverage: el("dialog", "coverage"),
    toast: el("div", "toast"),
    langBtn: el("button", "ghost lang"),
    feedbackBtn: el("button", "ghost feedback"),
    coverageBtn: el("button", "ghost coverage"),
    railBtn: el("button", "ghost rail-launch"),
    hint: el("div", "hint"),
    credit: el("footer", "credit-line"),
    greyboxLegend: el("div", "greybox-legend"),
    panel: el("section", "panel"),
    panelEntry: el("button", "panel-entry"),
    centralBack: el("button", "central-back"),
    atlasEntry: el("button", "store-atlas-open store-atlas-entry"),
    levelsEntry: el("button", "station-levels-entry"),
    more: el("button", "ghost more", "⋯"),
    live: new LiveRegion(() => this.t),
    mascot: new MascotSlot(() => this.t, (text) => this.ui.live.announce(text)),
  };
  /** Listbox state of the two search comboboxes. */
  private readonly combo: Record<"from" | "to", ComboState> = { from: COMBO_CLOSED, to: COMBO_CLOSED };
  /** Pending and failed directories stay null so a focus never starts a retry loop. */
  private readonly directories = new Map<string, { bundle: StationBundle; search: SearchIndex } | null>();
  private panelExpanded = false;
  private atlas: AtlasSession | null = null;
  private atlasGeneration = 0;
  private levels: LevelsSession | null = null;
  private levelsGeneration = 0;
  /**
   * The level handoff's own "choose the other end" prompt while it is still the toast on screen, with the end it asks
   * for (2026-12-16 JST). Any later toast takes its place; reopening the levels or filling that end retires it.
   */
  private levelHint: { text: string; missing: "from" | "to" } | null = null;
  /**
   * The cold-open sample origin, by reference, while it is still the planner's untouched origin. It is not where the
   * visitor is: the store atlas route handoff drops it and asks for a starting point. Any origin the visitor picks,
   * the same POI included, is a new object and is kept.
   */
  private coldOpenSampleOrigin: Origin | null = null;
  /** The cold-open sample destination while it is still untouched; any explicit destination pick clears it. */
  private coldOpenSampleDestination: Poi | null = null;
  private coldOpen = false;
  /** Which landing this page opened on; Shinjuku owns the poster, Exit 1 street and guide. */
  private coldStation: LandingStation | null = null;
  /** Whether the loaded station list carries Koenji's trial entry, so the switch can offer it. */
  private hasKoenji = false;
  private shopRowApproach: Omit<Instruction, "text"> | undefined;
  private seibuGuide = false;
  private exitGuide?: typeof Exit35Walk;
  /** The full preview behind the guided walks the app offers. The planner and search never use it (#2255). */
  private preview: { bundle: StationBundle; router: Router; exits: Map<string, Poi | undefined> } | null = null;
  /** The place whose preview walk the visitor chose, and whether the current route is that walk. */
  private previewPoi: string | null = null;
  private onPreview = false;
  private freePreview = false;
  private exitWalk: Exit35Walk | null = null;
  private bootValue = 0;
  private bootWalkAt: number | null = null;
  private bootFrames = new FrameReadiness();
  /** When the last IME composition ended anywhere on the page; the guide keys ignore its confirming keys. */
  private compositionEndMs = -Infinity;
  private readonly interactionPrompt = new InteractionPrompt(() => this.t, () => this.explorer.interact(), (text) => this.ui.live.announce(text));

  constructor(private readonly root: HTMLElement) {
    this.panelFold = new PanelFold(root, this.ui.panel, this.ui.panelEntry, () => Boolean(this.explorer?.sceneError));
  }

  dispose(): void {
    this.openGeneration++;
    this.stationReady = false;
    this.boardPrompt = null;
    this.boarded = null;
    this.railRide?.dispose();
    this.railRide = null;
    this.clearRailLoad();
    this.closeLevels({ focus: false, reframe: false });
    this.ui.minimap.dispose();
  }

  private get t() {
    return strings(this.s.lang);
  }

  async start(): Promise<void> {
    const params = walkParams(location.search);
    const previewNext = nextRequested(params);
    const inspecting = params.get("inspect") === "1";
    const inspectedView = inspecting && params.has("view");
    const freshOpening = params.get("open") !== "search" && !params.has("from") && !params.has("to") && !inspectedView;
    this.coldStation = landingFor(params);
    this.coldOpen = this.coldStation !== null;
    if (this.coldOpen) this.panelFold.fold();
    this.layout(previewNext);
    const look = resolveStationLook(params);
    this.explorerEvents = {
      onMode: (mode) => this.onMode(mode),
      onWalkPosition: (x, y, z) => this.onWalkPosition(x, y, z),
      onWalkStart: () => {
        this.ui.centralBack.hidden = true;
        if (this.coldOpen && this.root.querySelector(".exit35-entry")) this.beginExitWalk(false);
        this.ui.hint.hidden = false;
        this.panelFold.fold(true);
      },
      onInteraction: (state) => this.interactionPrompt.render(state),
      onGreyboxLegend: (visible) => { this.ui.greyboxLegend.hidden = !visible; },
      onGuideProgress: (p) => {
        this.gateNotice?.(this.explorer.avatarEnu, true);
        if (this.exitWalk) this.exitWalk.update(p.done);
        else this.onGuideProgress(p);
      },
      onGuideStop: (index) => this.onGuideStop(index),
      onPoiClick: (id) => {
        // The store directory owns the overview while open: a label click never changes the planner behind it.
        if (this.atlas) return;
        const poi = this.s.loaded?.bundle.pois.find((p) => p.id === id);
        if (poi) this.setDestination(poi);
      },
    };
    this.explorerOptions = { avatarGlbUrl: avatarGlbUrl(params, location.href), avatarKind: avatarKind(params), catGait: catGait(params), strayCamera: catCameraEnabled(params), maxPixelRatio: pixelRatioCap(params), previewNext, look };
    this.explorer = new Explorer(this.root.querySelector(".viewport") as HTMLElement, this.explorerEvents, this.explorerOptions);
    await this.explorer.ready;
    // Both landings are indoors. Wait for the boot card to lift independently of the street backdrop.
    this.explorer.presentationDeferred = this.coldOpen;
    this.explorer.cardUp = this.coldOpen;
    // A hidden or back-forward-cached page gives its GPU memory back; a restored one reloads (#1392).
    addEventListener("pagehide", () => { this.dispose(); this.explorer.dispose(); });
    addEventListener("pageshow", (e) => { if (e.persisted) location.reload(); });
    this.root.classList.toggle("next", this.explorer.previewNext);
    // The overview is framed into the part of the view the search panel leaves free (below it on a phone,
    // to its right on a desktop); the panel's own size changes refit it (see Explorer.setPanel).
    this.explorer.setPanel(this.ui.panel);
    this.explorer.setMinimap(this.ui.minimap.el);
    this.explorer.setLegend(this.ui.greyboxLegend);
    const updateHudHeight = () => this.root.style.setProperty("--hud-height", `${this.ui.hud.offsetHeight}px`);
    // The open planner's measured bottom: on a desktop the route sheet below it ends there, so the two never overlap
    // and the sheet's time and actions stay reachable. A folded (hidden) planner clears it.
    const updatePanelBottom = () => {
      const r = this.ui.panel.getBoundingClientRect();
      if (r.height > 0) this.root.style.setProperty("--panel-bottom", `${Math.ceil(r.bottom - this.root.getBoundingClientRect().top)}px`);
      else this.root.style.removeProperty("--panel-bottom");
    };
    // The planner hangs from the top bar: it moves, without resizing, when the bar does.
    const updateTopbarBottom = () => {
      this.root.style.setProperty("--topbar-bottom", `${Math.round(this.ui.topbar.getBoundingClientRect().bottom)}px`);
      updatePanelBottom();
    };
    updateTopbarBottom();
    window.addEventListener("resize", updateTopbarBottom);
    const brand = this.ui.topbar.querySelector(".brand")!;
    const updateBrandRight = () => this.root.style.setProperty("--brand-right", `${Math.ceil(brand.getBoundingClientRect().right)}px`);
    updateBrandRight();
    window.addEventListener("resize", updateBrandRight);
    // The overview's store floors button sits just right of the folded Search button, whatever its label width; its
    // height (--entry-h) is the entry row a folded short-landscape sheet stops under (styles.css).
    const updateEntryRight = () => {
      const r = this.ui.panelEntry.getBoundingClientRect();
      if (r.width > 0) this.root.style.setProperty("--panel-entry-right", `${Math.ceil(r.right - this.root.getBoundingClientRect().left)}px`);
      if (r.height > 0) this.root.style.setProperty("--entry-h", `${Math.ceil(r.height)}px`);
    };
    window.addEventListener("resize", updateEntryRight);
    // The levels button follows the store floors button the same way (its label width differs by language). That
    // button moves without resizing when the planner folds or opens, so the planner's own size changes re-measure too.
    const updateAtlasEntryRight = () => {
      const r = this.ui.atlasEntry.getBoundingClientRect();
      if (r.width > 0) this.root.style.setProperty("--atlas-entry-right", `${Math.ceil(r.right - this.root.getBoundingClientRect().left)}px`);
    };
    if (typeof ResizeObserver !== "undefined") {
      // CSS offsets can reflow siblings during the initial WebKit resize.
      // Commit them once, in dependency order, outside observer delivery.
      let pending = false;
      const sizes = new ResizeObserver(() => {
        if (pending) return;
        pending = true;
        requestAnimationFrame(() => {
          pending = false;
          updateHudHeight();
          updateTopbarBottom();
          updateBrandRight();
          updateEntryRight();
          updateAtlasEntryRight();
          // The expanded header moves the phone planner without resizing
          // it. Fit the map to the final gap above the route sheet.
          this.explorer.refitOverview();
        });
      });
      for (const el of [this.ui.hud, this.ui.panel, this.ui.topbar, brand, this.ui.panelEntry, this.ui.atlasEntry]) sizes.observe(el);
    }
    window.addEventListener("resize", updateAtlasEntryRight);
    // On a phone the open route sheet is a bottom occluder of the same kind (#385).
    this.explorer.setSheet(this.ui.sheet);
    this.explorer.setGuideTier(readGuideTier());
    this.bindGuideKeys();
    watchReducedMotion((reduce) => {
      this.explorer.setReducedMotion(reduce);
      this.ui.mascot.setMotion(reduce, this.explorer.qualityLevel === "low");
    });
    this.exposeTestHooks();
    const stations = await listStations();
    this.hasKoenji = stations.some((e) => e.key === "koenji");
    this.s.entries = stations.filter((e) => !e.trial);
    this.setBootStage("stations");
    this.renderStationSelect();
    if (typeof matchMedia === "function") {
      matchMedia("(max-width: 600px)").addEventListener("change", () => this.renderStationSelect());
      matchMedia("(max-width: 720px)").addEventListener("change", () => this.positionSearchFilters());
    }
    const wanted = params.get("station") ?? this.coldStation;
    const entry = stations.find((e) => e.key === wanted) ?? this.s.entries.find((e) => !e.synthetic) ?? this.s.entries[0]!;
    const from = params.get("from");
    const to = params.get("to");
    const jump = params.get("jump");
    // A bare Ikebukuro landing (no jump, no open) arrives at Central 2 exactly like `jump=central`.
    const arrival = crossingRequest(params) && wanted === entry.key ? "rally" : this.coldStation === "ikebukuro" ? "central"
      : wanted === "ikebukuro" && from === null && to === null &&
        (jump === "central" || (jump === "sunshine" && this.explorer.previewNext)) ? jump : undefined;
    const survey = previewNext && (entry.key === "shinjuku" || entry.key === "ikebukuro") && params.get("open") === "search" && jump === "section" && !from && !to;
    await this.openStation(entry, from, to, false, arrival, freshOpening && !arrival);
    if (survey && this.s.loaded?.key === entry.key && this.explorer.currentMode === "overview") this.toggleLevels(true);
    if (inspecting) {
      if (inspectedView) this.panelFold.fold();
      const { mountSceneInspector } = await import("../explorer/sceneInspector.ts");
      mountSceneInspector(this.explorer.inspectorHost(), this.root, () => this.s.entry?.key ?? "");
    }
  }

  // ---- Layout ----------------------------------------------------------------------

  private layout(previewNext = false): void {
    this.book = previewNext ? new WalkBook(safeStorage()) : null;
    this.root.innerHTML = "";
    this.root.className = "app";
    this.root.dataset.mode = "overview";
    const viewport = el("div", "viewport");
    const top = this.ui.topbar;
    const brand = el("div", "brand");
    const home = el("a", "logo", "GTEki");
    home.href = "./";
    brand.append(home, el("span", "tagline", this.t.tagline));
    if (PRIVATE_BUILD) {
      const badge = el("span", "private-badge", "PRIVATE");
      badge.title = "非公開ビルド（OD-35）";
      brand.append(badge);
    }
    this.ui.stationSelect.addEventListener("change", () => {
      const entry = this.s.entries.find((e) => e.key === this.ui.stationSelect.value);
      if (entry) { topMore.open = false; this.dismissColdOpen(); void this.openStation(entry); }
    });
    // Each landing is a full page load: the same clean start as a fresh visit, and Back returns to the last one.
    const switcher = el("nav", "station-switch");
    const layer = el("a", "layer-preview");
    const knob = el("span", "layer-preview-state");
    knob.setAttribute("aria-hidden", "true");
    // Name, separator and tag: one line on wide screens, two short lines on phones (the separator hides).
    const layerLabel = el("span", "layer-preview-label");
    layerLabel.append(el("span", "layer-preview-name"), el("span", "layer-preview-sep"), el("span", "layer-preview-tag"));
    layer.append(hudIcon("layers"), layerLabel, knob);
    this.ui.langBtn.addEventListener("click", () => {
      this.s.lang = this.s.lang === "ja" ? "en" : "ja";
      const url = new URL(location.href);
      url.searchParams.set("lang", this.s.lang);
      history.replaceState(history.state, "", url);
      this.renderStationSelect();
      this.ui.minimap.setLang(this.s.lang);
      this.layoutText();
      this.interactionPrompt.refresh();
      // The level panel relabels first, so the refresh below redraws the POI labels once, for the level still shown.
      this.relabelLevels();
      this.refreshAll(true);
      if (this.s.onward) this.announceOnward();
      this.renderHud();
      const atlas = this.atlas;
      atlas?.panel?.setLang(this.s.lang);
      if (atlas) {
        // Language-bound parts are rebuilt: the interior closes, the door overlay is remade in the new language.
        atlas.interior?.close();
        if (atlas.access?.view) this.showAtlasDoor(atlas, atlas.access.door, atlas.access.full);
      }
    });
    this.ui.coverageBtn.addEventListener("click", () => this.openCoverage());
    this.ui.railBtn.hidden = true;
    this.ui.railBtn.addEventListener("click", () => void this.chooseRailRide());
    this.southBoard.addEventListener("click", () => {
      const no = this.explorer.southBoardingTrack;
      if (no) void this.startRailRide(undefined, undefined, no);
    });
    const actions = el("div", "top-actions");
    const topMore = el("details", "top-more");
    topMore.append(el("summary", "top-more-button", "…"));
    const menuItems = el("div", "top-more-items");
    const allStations = el("label", "top-more-station");
    allStations.append(el("span", "top-more-station-label"), this.ui.stationSelect);
    const journalLink = () => {
      const button = el("button", "journal-link");
      button.setAttribute("aria-haspopup", "dialog");
      button.setAttribute("aria-keyshortcuts", "J");
      button.onclick = () => { topMore.open = false; this.openJournal(); };
      return button;
    };
    menuItems.append(el("nav", "landmark-picker"), allStations);
    // The rally is offered only to a visit that came from it; home and station links stay in the Explorer.
    if (hasGameContext(new URLSearchParams(location.search), location.hash)) {
      const play = el("a", "jy-play");
      play.href = "./";
      menuItems.append(play);
    }
    if (this.book) menuItems.append(journalLink());
    menuItems.append(this.ui.feedbackBtn);
    topMore.append(menuItems);
    this.ui.feedbackBtn.addEventListener("click", () => {
      topMore.open = false;
      const language = this.feedbackLanguage();
      void import("./feedback.ts").then(({ buildFeedbackPayload, openFeedback }) => {
        if (document.querySelector(".feedback-dialog")) return;
        openFeedback(language, (message) => buildFeedbackPayload(message, language, this.explorer, this.s.loaded?.bundle ?? null, this.s.entry?.key ?? null));
      }).catch((error: unknown) => this.toast(String(error), 5000));
    });
    actions.append(this.ui.coverageBtn, this.ui.langBtn, topMore);
    const syncTop = () => {
      if (this.explorer.currentMode === "guide") menuItems.append(this.ui.langBtn);
      else actions.insertBefore(this.ui.langBtn, topMore);
    };
    this.root.addEventListener("transitionend", syncTop);
    this.syncTopMenu = syncTop;
    top.append(brand, switcher, layer, actions);

    const panel = this.ui.panel;
    this.ui.more.addEventListener("click", () => { this.panelExpanded = !this.panelExpanded; this.updatePanelCollapse(); });
    const fromRow = this.field("from", this.ui.fromInput, this.ui.fromResults, this.ui.fromNote);
    const toRow = this.field("to", this.ui.toInput, this.ui.toResults, this.ui.toNote);
    // The store floor an atlas handoff came from, under the exit it routes to (see renderAtlasHandoff).
    this.ui.toAtlas.id = "gteki-to-atlas";
    this.ui.toAtlas.hidden = true;
    this.ui.toInput.setAttribute("aria-describedby", `${this.ui.toNote.id} ${this.ui.toAtlas.id}`);
    toRow.append(this.ui.toAtlas);
    const swap = this.ui.swap;
    swap.title = this.t.swap;
    swap.setAttribute("aria-label", this.t.swap);
    swap.addEventListener("click", () => this.swap());
    const fields = this.ui.fields;
    fields.append(fromRow, toRow, swap);
    // #213: narrow both search lists to one POI category. Only the loaded station's own categories are offered.
    this.ui.categoryFilter.addEventListener("change", () => {
      const v = this.ui.categoryFilter.value;
      this.s.filter = v === "" ? null : v as State["filter"];
      // The change comes from the select, which holds focus, so no result list can still be on screen.
      this.closeResults("to");
      this.closeResults("from");
      if (this.s.filter === "barrier_free") {
        this.ui.toInput.focus();
        this.renderResults("to");
      }
    });
    const filterRow = this.ui.filterRow;
    this.ui.openNowFilter.type = "checkbox";
    this.ui.openNowFilter.checked = this.s.openNow;
    this.ui.openNowFilter.addEventListener("change", () => {
      this.s.openNow = this.ui.openNowFilter.checked;
      this.closeResults("to");
      this.closeResults("from");
      // The holiday table loads on first use; a list opened before it arrives is redrawn with the real states.
      if (this.s.openNow) void loadHolidays().then(() => {
        for (const which of ["to", "from"] as const) if (this.s.openNow && this.combo[which].open) this.renderResults(which);
      }).catch(() => {});
    });
    const openNowLabel = el("label");
    openNowLabel.append(this.ui.openNowFilter, this.ui.openNowLabel);
    filterRow.append(this.ui.categoryFilter, openNowLabel);
    this.ui.firstRun.hidden = true;
    this.ui.firstRunClose.type = "button";
    this.ui.firstRunClose.addEventListener("click", () => {
      this.firstRunDismissed = true;
      markFirstRunDone(safeStorage());
      this.syncPanelMascot();
    });
    this.ui.firstRunTry.type = "button";
    this.ui.firstRunTry.addEventListener("click", () => {
      const pair = this.s.loaded ? demoPair(this.s.loaded.key, this.s.loaded.bundle.pois) : null;
      if (!pair) return;
      this.firstRunDismissed = true;
      markFirstRunDone(safeStorage());
      this.setOrigin({ kind: "poi", poi: pair.from });
      this.setDestination(pair.to);
    });
    const firstRunSteps = el("ol", "first-run-steps");
    this.ui.firstRun.append(this.ui.firstRunClose, firstRunSteps, this.ui.firstRunTry);
    this.ui.tripBack.hidden = true;
    panel.append(this.identityView.overview, this.ui.banner, fields, this.ui.tripBack, filterRow, this.ui.firstRun, this.ui.spawnChips, this.ui.profile, el("a", "directory-link"), this.ui.more);

    const cold = el("div", "cold-open");
    cold.setAttribute("role", "group");
    if (this.coldStation) cold.dataset.station = this.coldStation;
    const title = el("div", "cold-open-title");
    title.id = "cold-open-title";
    cold.setAttribute("aria-labelledby", title.id);
    const action = (cls: string, icon: HudIcon) => {
      const button = el("button", cls);
      button.type = "button";
      button.append(hudIcon(icon), el("span", "hud-label"));
      return button;
    };
    // Search & route leads at both stations; the map and the guide follow as two shorter actions. DOM order is
    // display order, so Tab reads the dock as it looks. Ikebukuro has no first-visit route: map and planner only.
    const guide = action("primary", "walk");
    guide.hidden = this.coldStation === "ikebukuro";
    const overview = action("cold-open-overview", "overview");
    const search = action("cold-open-search", "search");
    const atlasOpen = action("store-atlas-open", "floors");
    const coldActions = el("div", "cold-open-actions");
    const coldHint = el("div", "cold-open-hint");
    coldHint.setAttribute("aria-hidden", "true");
    coldActions.append(overview, guide, atlasOpen);
    if (this.book) {
      const heading = el("div", "walk-heading");
      heading.append(title, journalLink());
      cold.append(heading);
    } else cold.append(title);
    if (previewNext && this.coldStation === "ikebukuro" && !PRIVATE_BUILD) {
      const entry = el("div", "exit35-entry");
      const auto = el("button", "exit35-auto"), free = el("button", "exit35-free");
      auto.onclick = () => this.beginExitWalk(true);
      free.onclick = () => this.beginExitWalk(false);
      entry.append(auto, free);
      const trips = el("button", "central-open");
      trips.type = "button";
      trips.onclick = () => void this.openCentralPicker(trips);
      const secondary = el("div", "central-choices");
      // A visitor searching for a gate can still reach its approach walk.
      // A search-only result must never become a route to a guessed gate.
      const back = this.ui.centralBack;
      back.type = "button";
      back.hidden = true;
      fields.before(back);
      back.onclick = () => { this.directoryFromSearch(); };
      secondary.append(trips, search);
      cold.append(entry, secondary);
    }
    if (!search.parentElement) cold.append(search);
    cold.append(coldActions, coldHint);
    cold.hidden = true;
    this.root.classList.toggle("cold-opening", this.coldOpen);
    guide.addEventListener("click", () => { this.dismissColdOpen(true); this.startGuide(); });
    overview.addEventListener("click", () => {
      // Phone and desktop alike: the full map owns the screen, so fold the planner and close the route sheet.
      // Frame while cold open is active so the overview mode callback keeps the planner folded.
      this.panelFold.fold();
      this.ui.sheet.classList.remove("open");
      this.explorer.frameAll();
      this.dismissColdOpen();
    });
    search.addEventListener("click", () => {
      this.ui.centralBack.hidden = !(this.coldOpen && this.ui.centralBack.isConnected && this.atCentralLanding());
      this.dismissColdOpen();
      this.panelFold.open(true);
    });
    atlasOpen.addEventListener("click", () => this.openAtlas(atlasOpen));
    this.ui.atlasEntry.type = "button";
    this.ui.atlasEntry.append(hudIcon("floors"), el("span", "hud-label"));
    this.ui.atlasEntry.addEventListener("click", () => this.openAtlas(this.ui.atlasEntry));
    // Station levels: a toggle on the overview only (CSS shows it there); nothing opens it on its own.
    this.ui.levelsEntry.type = "button";
    this.ui.levelsEntry.setAttribute("aria-expanded", "false");
    this.ui.levelsEntry.append(levelsIcon(), el("span", "hud-label"));
    this.ui.levelsEntry.addEventListener("click", () => this.toggleLevels());
    // The planner (opened by PanelFold on this click) never stands over the level panel: search closes it.
    this.ui.panelEntry.addEventListener("click", () => { this.dismissColdOpen(); this.closeLevels({ focus: false }); });
    this.root.append(cold);
    this.ui.hint.setAttribute("role", "note");
    this.ui.greyboxLegend.hidden = true;
    this.root.append(viewport, top, panel, this.ui.panelEntry, this.ui.atlasEntry, this.ui.levelsEntry, this.ui.sheet, this.ui.hud, this.ui.minimap.el, this.ui.toast, this.identityView.card, this.ui.live.el, this.ui.coverage, this.ui.hint, this.ui.credit, this.ui.greyboxLegend);
    // The first-paint poster belongs to a landing only: any other view hides one the page may have painted, so it
    // never stays over (or takes focus from) the Explorer.
    if (!this.coldOpen) {
      const stale = document.getElementById("cold-open-poster");
      if (stale) stale.hidden = true;
    }
    // Both landings (Shinjuku gate 1, Ikebukuro Central 2) keep one boot card up until the walk settles: the page's
    // first-paint poster when it painted one, else a card of the same shape. Never both.
    if (this.coldOpen) {
      const poster = document.documentElement.dataset.coldOpen === "1" ? document.getElementById("cold-open-poster") : null;
      const boot = poster ?? el("div", "boot-card");
      boot.classList.add("boot-card");
      if (!poster) {
        const track = el("div", "boot-track");
        track.setAttribute("role", "progressbar");
        track.setAttribute("aria-valuemin", "0");
        track.setAttribute("aria-valuemax", "100");
        track.append(el("div", "boot-fill"));
        boot.append(el("div", "boot-brand logo", "GTEki"), el("div", "boot-title"), el("div", "boot-sub"), track, el("div", "boot-status"));
      }
      this.root.append(boot);
      this.setBootStage("start");
      let previous = 0;
      const frame = (now: number) => {
        if (boot.hidden || boot.classList.contains("lifting")) return;
        const phase = this.explorer?.phase;
        if (phase === "graph" || phase === "scene" || phase === "composer" || phase === "ready") this.setBootStage(phase);
        if (this.bootWalkAt !== null && previous && this.bootFrames.push(now - previous, now - this.bootWalkAt, this.explorer.openingLate)) {
          performance.mark("boot-lift");
          this.setBootStage("settled");
          boot.classList.add("lifting");
          this.explorer.cardUp = false;
          const finishLift = () => {
            this.removeBootCard();
            if (this.coldOpen) {
              cold.hidden = false;
              requestAnimationFrame(() => this.explorer.startPlayablePresentation());
            }
          };
          if (matchMedia("(prefers-reduced-motion: reduce)").matches) finishLift();
          else setTimeout(finishLift, poster ? 400 : 250);
          return;
        }
        previous = now;
        requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    }
    this.layoutText();
  }

  private setBootStage(stage: BootStage): void {
    const track = this.root.querySelector<HTMLElement>(".boot-track");
    if (!track) return;
    this.bootValue = Math.max(this.bootValue, bootProgress(stage));
    track.setAttribute("aria-valuenow", String(Math.round(this.bootValue * 100)));
    track.querySelector<HTMLElement>(".boot-fill")!.style.width = `${this.bootValue * 100}%`;
  }

  /** Lift, failure and dismissal alike: the boot card (or the adopted first-paint poster) goes and never returns. */
  private removeBootCard(): void {
    this.explorer.cardUp = false;
    const boot = this.root.querySelector<HTMLElement>(".boot-card");
    if (boot) boot.hidden = true;
    const poster = document.getElementById("cold-open-poster");
    if (poster) poster.hidden = true;
  }

  /** A landing's boot card still on screen (not yet lifted or removed). */
  private bootCardUp(): boolean {
    const boot = this.root.querySelector<HTMLElement>(".boot-card");
    return Boolean(boot && !boot.hidden);
  }

  private layoutText(): void {
    const t = this.t;
    const book = this.book;
    if (book) this.root.querySelectorAll(".journal-link").forEach(link => { link.textContent = journalLabel(this.s.lang, book); });
    this.ui.greyboxLegend.textContent = t.greyboxLegend;
    this.trialNote.textContent = t.trialNote;
    this.root.querySelector<HTMLElement>(".tagline")!.textContent = t.tagline;
    const boot = this.root.querySelector<HTMLElement>(".boot-card");
    if (boot) {
      // Each landing names the place it opens at; Ikebukuro's comes from IKEBUKURO_BOOT, not the Shinjuku strings.
      const place = this.coldStation === "ikebukuro" ? IKEBUKURO_BOOT[this.s.lang] : t.boot;
      const title = boot.querySelector<HTMLElement>(".boot-title");
      if (title) title.textContent = place.title;
      const sub = boot.querySelector<HTMLElement>(".boot-sub");
      if (sub) sub.textContent = place.sub;
      const status = boot.querySelector<HTMLElement>(".boot-status");
      if (status) status.textContent = t.loading;
      boot.querySelector<HTMLElement>(".boot-track")?.setAttribute("aria-label", t.loading);
    }
    this.setGameLinks();
    this.updateCrossingLink();
    for (const link of this.root.querySelectorAll(".jy-play")) {
      link.textContent = this.s.lang === "ja" ? "山手線　駅スタンプの旅 →" : "Yamanote · Stamp Rally →";
    }
    const cold = this.root.querySelector<HTMLElement>(".cold-open");
    if (cold) {
      cold.querySelector<HTMLElement>(".cold-open-title")!.textContent = this.coldStation === "ikebukuro" ? t.coldOpen.titleIkebukuro : t.coldOpen.title;
      const entry = cold.querySelector(".exit35-entry");
      if (entry) {
        const ja = this.s.lang === "ja";
        cold.querySelector(".cold-open-title")!.textContent = ja ? "B1 · JR 中央2改札外" : "B1 · Outside JR Central 2";
        cold.querySelector(".central-open")!.textContent = ja ? "電車・お店・出口" : "Trains · Shops · Exits";
        this.ui.centralBack.textContent = "← " + cold.querySelector(".central-open")!.textContent;
        entry.querySelector(".exit35-auto")!.textContent = ja ? "35番出口へ案内 →" : "Guide to Exit 35 →";
        entry.querySelector(".exit35-free")!.textContent = ja ? "自由に歩く" : "Walk freely";
      }
      // Short screens show the short copy (CSS, from data-short); the full text stays the text and the name.
      for (const [selector, text, short] of [
        [".primary", t.coldOpen.guide, t.coldOpen.guideShort],
        [".cold-open-overview", t.coldOpen.overview, t.coldOpen.overviewShort],
        [".cold-open-search", t.coldOpen.search, t.coldOpen.searchShort],
        [".store-atlas-open", t.storeAtlas.open, t.storeAtlas.openShort],
      ] as const) {
        const button = cold.querySelector<HTMLElement>(selector)!;
        const label = button.querySelector<HTMLElement>(".hud-label")!;
        label.textContent = text;
        label.dataset.short = short;
        button.setAttribute("aria-label", text);
      }
      cold.querySelector<HTMLElement>(".cold-open-hint")!.textContent = matchMedia("(pointer: coarse)").matches ? t.coldOpen.hintTouch : t.coldOpen.hintKeys;
    }
    this.ui.stationSelect.setAttribute("aria-label", t.stationSwitch.all);
    this.root.querySelector<HTMLElement>(".top-more-station-label")!.textContent = t.stationSwitch.all;
    document.documentElement.lang = this.s.lang;
    const picker = this.root.querySelector<HTMLElement>(".landmark-picker")!;
    picker.setAttribute("aria-label", t.landmarkPicker.title);
    picker.replaceChildren(el("strong", undefined, t.landmarkPicker.title));
    const places = [
      [t.landmarkPicker.shinjuku, "station=shinjuku"],
      [t.landmarkPicker.central, "station=ikebukuro&jump=central"],
    ];
    const next = new URLSearchParams(location.search).get("next") !== "0";
    if (next) {
      places.push([t.landmarkPicker.sunshine, "station=ikebukuro&jump=sunshine"]);
    }
    for (const [label, query] of places) {
      const link = el("a", undefined, label);
      link.href = `?${query}${next ? "" : "&next=0"}&lang=${this.s.lang}${rallyFragment()}`;
      picker.append(link);
    }
    this.ui.langBtn.textContent = t.language;
    this.ui.feedbackBtn.textContent = feedbackStrings(this.feedbackLanguage()).title;
    this.ui.langBtn.dataset.short = this.s.lang === "ja" ? "EN" : "日本語";
    this.ui.coverageBtn.textContent = t.coverage;
    this.ui.panelEntry.textContent = t.searchEntry;
    this.ui.atlasEntry.querySelector<HTMLElement>(".hud-label")!.textContent = t.storeAtlas.open;
    this.ui.atlasEntry.setAttribute("aria-label", t.storeAtlas.open);
    const levelsEntry = LEVELS_ENTRY[this.s.lang];
    this.ui.levelsEntry.querySelector<HTMLElement>(".hud-label")!.textContent = levelsEntry.label;
    this.ui.levelsEntry.title = levelsEntry.title;
    // The narrowest phones show the glyph only; the name stays the accessible label.
    this.ui.levelsEntry.setAttribute("aria-label", levelsEntry.label);
    this.labelRailButton();
    this.ui.more.setAttribute("aria-label", t.options);
    const steps = this.ui.firstRun.querySelector<HTMLOListElement>(".first-run-steps")!;
    steps.replaceChildren(...([t.firstRun.step1, t.firstRun.step2, t.firstRun.step3].map((text) => el("li", undefined, text))));
    this.ui.firstRunTry.textContent = t.firstRun.tryRoute;
    this.ui.firstRunClose.setAttribute("aria-label", t.firstRun.close);
    this.ui.categoryFilter.setAttribute("aria-label", t.categoryFilter);
    this.ui.openNowLabel.textContent = t.openNowFilter;
    this.ui.fromInput.placeholder = t.fromPlaceholder;
    this.ui.toInput.placeholder = t.toPlaceholder;
    this.root.querySelectorAll<HTMLElement>("[data-label]").forEach((n) => { n.textContent = t[n.dataset.label as "from" | "to"]; });
    this.ui.hint.textContent = matchMedia("(pointer: coarse)").matches ? t.touchHint : t.controlsHint;
  }

  private field(which: "from" | "to", input: HTMLInputElement, results: HTMLDivElement, note: HTMLParagraphElement): HTMLDivElement {
    const row = el("div", `field field-${which}`);
    const label = el("label", "field-label");
    label.dataset.label = which;
    input.type = "search";
    input.autocomplete = "off";
    input.spellcheck = false;
    input.id = `gteki-${which}`;
    label.htmlFor = input.id;
    results.id = `gteki-${which}-listbox`;
    applyAria(input, inputAria(COMBO_CLOSED, results.id));
    input.addEventListener("input", () => {
      this.editingSearch[which] = true;
      if (which === "to" && this.s.onward) {
        this.s.onward = null;
        this.renderOnwardControls();
        this.renderSheet();
      }
      this.renderResults(which);
    });
    input.addEventListener("focus", () => {
      if (which === "to") this.loadOtherDirectories();
      this.renderResults(which);
    });
    let compositionEndMs = -Infinity;
    input.addEventListener("compositionend", () => { compositionEndMs = performance.now(); });
    input.addEventListener("keydown", (e) => {
      // The Enter that confirms an IME conversion is not a pick (Safari reports it as not composing).
      if (isImeKeydown(e, compositionEndMs, performance.now())) return;
      // Arrows reopen a closed list.
      if (!this.combo[which].open && (e.key === "ArrowDown" || e.key === "ArrowUp")) this.renderResults(which);
      const out = comboboxKeys(this.combo[which], e.key);
      if (!out.handled) return;
      e.preventDefault();
      if (out.pick !== null) results.querySelectorAll<HTMLElement>('[role="option"]')[out.pick]?.click();
      else this.setCombo(which, out);
    });
    input.addEventListener("blur", () => setTimeout(() => this.closeResults(which), 160));
    // Keep endpoint limits beside the field so the input still holds its searchable label.
    note.id = `gteki-${which}-note`;
    note.hidden = true;
    input.setAttribute("aria-describedby", note.id);
    row.append(label, input, results, note);
    return row;
  }

  // ---- Station ---------------------------------------------------------------------

  private setGameLinks() {
    const play = this.ui.stationSelect.value === "ikebukuro" ? "ikebukuro" : "shinjuku";
    const params = new URLSearchParams(location.search);
    const lang = params.get("returnLang") === "zh" ? "zh" : this.s.lang;
    const next = params.get("next") !== "0", old: Record<string, string> = next ? {} : { next: "0" };
    for (const a of this.root.querySelectorAll<HTMLAnchorElement>("a.jy-play")) {
      a.href = "./?" + new URLSearchParams({ play, lang, ...old }) + rallyFragment();
    }
    for (const a of this.root.querySelectorAll<HTMLAnchorElement>("a.logo")) a.href = homeHref(this.s.lang, next) + rallyFragment();
    for (const a of this.root.querySelectorAll<HTMLAnchorElement>("a.directory-link")) {
      a.href = directoryHref(this.s.entry?.key ?? params.get("station") ?? this.coldStation ?? "ikebukuro", this.s.lang, next, rallyFragment());
      a.textContent = this.s.lang === "en" ? "Search without 3D" : "3Dなしで検索";
    }
    this.renderStationSwitch();
  }

  /** The station switch and the preview layer: both are landings, so language, preview and stamps carry over. */
  private renderStationSwitch(): void {
    const t = this.t;
    const nav = this.root.querySelector<HTMLElement>(".station-switch");
    const layer = this.root.querySelector<HTMLAnchorElement>(".layer-preview");
    if (!nav || !layer) return;
    const params = new URLSearchParams(location.search);
    const preview = nextRequested(params);
    const current = this.s.entry?.key ?? this.coldStation;
    const hash = rallyFragment();
    nav.setAttribute("aria-label", t.stationSwitch.label);
    const keys: readonly SwitchStation[] = this.hasKoenji ? [...SWITCH_STATIONS, ...SWITCH_TRIAL_STATIONS] : SWITCH_STATIONS;
    nav.replaceChildren(...keys.map((key) => {
      const link = el("a", "station-switch-link");
      link.dataset.station = key;
      const line = el("span", "station-switch-line");
      line.setAttribute("aria-hidden", "true");
      link.append(line, el("span", "station-switch-name"));
      if (key === "koenji") link.append(el("span", "station-switch-short", t.stationSwitch.koenjiShort));
      link.href = stationHref(key, this.s.lang, preview, hash);
      link.querySelector<HTMLElement>(".station-switch-name")!.textContent = t.stationSwitch[key];
      // The phone form may shorten the visible name; the accessible name always keeps the whole one.
      link.setAttribute("aria-label", t.stationSwitch[key]);
      if (key === current) link.setAttribute("aria-current", "page");
      return link;
    }));
    // The preview's JR and store floors are never verified: the control always says so, on and off.
    layer.hidden = !isLandingStation(current);
    if (isLandingStation(current)) layer.href = landingHref(current, this.s.lang, !preview, hash);
    layer.dataset.on = preview ? "1" : "0";
    layer.querySelector<HTMLElement>(".layer-preview-name")!.textContent = t.layerPreview.name;
    layer.querySelector<HTMLElement>(".layer-preview-sep")!.textContent = t.layerPreview.sep;
    layer.querySelector<HTMLElement>(".layer-preview-tag")!.textContent = t.layerPreview.tag;
    // The name never depends on how the label wraps: always the whole label, plus the way back when on.
    layer.setAttribute("aria-label", preview ? `${t.layerPreview.label} — ${t.layerPreview.leave}` : t.layerPreview.label);
  }

  private renderStationSelect(): void {
    const selected = this.ui.stationSelect.value;
    const isPhone = typeof matchMedia === "function" && matchMedia("(max-width: 600px)").matches;
    this.ui.stationSelect.innerHTML = "";
    // A link-only trial is named here only while it is the open station.
    for (const e of this.s.entry?.trial ? [this.s.entry, ...this.s.entries] : this.s.entries) {
      const fullLabel = e.synthetic ? `⚠ ${e.label}` : e.label;
      const [ja, en] = e.label.split(" · ");
      const localizedLabel = this.s.lang === "en" ? en ?? e.label : ja!;
      const label = isPhone ? shortStationLabel(e.label, this.s.lang) : localizedLabel;
      const o = el("option", undefined, e.synthetic ? `⚠ ${label}` : label);
      o.value = e.key;
      o.title = fullLabel;
      this.ui.stationSelect.append(o);
    }
    this.ui.stationSelect.value = selected;
  }

  private openGeneration = 0;
  /** True only once the selected station's data and scene are both current; endpoint controls wait for it. */
  private stationReady = false;
  private crossing: ReturnType<typeof stationCrossing> = null;
  private gateNotice: ReturnType<typeof createGateNotice> | null = null;
  private readonly toRally = el("a", "jy-crossing");
  /** Kept in the top bar, in every mode, for as long as a link-only trial station is open. */
  private readonly trialNote = el("p", "trial-note");

  private updateCrossingLink(): void {
    const key = this.s.entry?.key;
    if (!isLandingStation(key)) return;
    const params = new URLSearchParams(location.search);
    const lang = params.get("returnLang") === "zh" ? "zh" : this.s.lang;
    this.toRally.href = "./?" + new URLSearchParams({ play: key, lang, entry: "gate", ...(params.get("next") === "0" ? { next: "0" } : {}) }) + rallyFragment();
    this.toRally.textContent = lang === "zh" ? "山手線 · 走回月台 →"
      : lang === "ja" ? "山手線 · ホームへ歩く →" : "Walk to Yamanote →";
  }
  /** #463: one optional approximate-area figure per endpoint note, keyed to the station load, the record and the language. */
  private approxAreas = new Map<HTMLElement, { key: string; loaded: unknown; handle: { dispose(): void } }>();

  private async openStation(entry: StationEntry, fromId?: string | null, toId?: string | null, fromRide: LoadedStation | false = false, jump?: "central" | "sunshine" | "rally", freshOpening = false): Promise<void> {
    if (!fromRide) { this.railRide?.dispose(); this.railRide = null; this.clearRailLoad(); }
    // The directory and the level rail belong to the station they were opened on: drop them before the scene changes.
    this.closeAtlas({ focus: false, reframe: false });
    this.closeLevels({ focus: false, reframe: false });
    if (!this.coldOpen) this.panelFold.open();
    this.ui.railBtn.hidden = true;
    if (boardsAt(this.s.entry?.key)) {
      this.boardPrompt = null;
      this.boarded = null;
      this.labelRailButton();
    }
    this.southBoard.hidden = true;
    this.crossing = null;
    this.toRally.hidden = true;
    this.endExitWalk();
    this.ui.hint.hidden = Boolean(jump);
    // A later selection supersedes this one: never let a slow station overwrite the one now selected.
    const generation = ++this.openGeneration;
    const current = () => generation === this.openGeneration;
    const stage = fromRide && fromRide.railArrivalNode === "jr-island-7-8"
      && this.platformStage?.ride === this.railRide && this.platformStage?.station.bundle === fromRide.bundle
      ? this.platformStage : undefined;
    if (!stage) this.explorer.cancelPendingLoad(entry.key);
    const trialShown = this.s.entry?.trial || entry.trial;
    this.s.entry = entry;
    if (trialShown) this.renderStationSelect();
    this.trialNote.textContent = this.t.trialNote;
    if (entry.trial) this.ui.topbar.append(this.trialNote);
    else this.trialNote.remove();
    this.ui.topbar.querySelector(".grand-return")?.remove();
    const url = new URL(location.href);
    canonicalizeWalk(url.searchParams);
    const back = grandReturn(url.searchParams, entry.key);
    if (back) {
      const row = el("div", "grand-return");
      const link = el("a", "", back.label);
      link.href = back.href;
      link.lang = "zh-Hant";
      row.append(link);
      this.ui.topbar.append(row);
    } else if (url.searchParams.get("via") === "grand") {
      url.searchParams.delete("via");
    }
    if (url.href !== location.href) history.replaceState(history.state, "", url);
    this.positionSearchFilters();
    this.ui.stationSelect.value = entry.key;
    this.setGameLinks();
    // Drop the previous station's services now, not after the await: nothing may search or route
    // against the old bundle while the new one loads.
    this.stationReady = false;
    this.ui.centralBack.hidden = true;
    this.s.loaded = null;
    this.ui.minimap.setStation(null, this.s.lang);
    this.s.router = null;
    this.preview = null;
    this.previewPoi = null;
    this.onPreview = false;
    this.southThrough = null;
    this.railDoorPrev = null;
    this.freePreview = jump === "sunshine";
    this.s.search = null;
    this.s.origin = null;
    this.coldOpenSampleOrigin = null;
    this.s.destination = null;
    this.coldOpenSampleDestination = null;
    this.s.destinationTenant = null;
    this.s.atlasHandoff = null;
    this.s.onward = null;
    this.s.tripBack = null;
    this.renderOnwardControls();
    // The filter names a category of the previous station's bundle: start the new station unfiltered.
    this.s.filter = null;
    this.s.route = null;
    this.s.polyline = [];
    this.s.instructions = [];
    this.renderCredit();
    this.ui.fromInput.value = "";
    this.ui.toInput.value = "";
    this.renderEndpointNote(this.ui.fromNote, null);
    this.renderEndpointNote(this.ui.toNote, null);
    this.renderAtlasHandoff();
    this.closeResults("from");
    this.closeResults("to");
    this.ui.mascot.clear();
    this.ui.sheet.innerHTML = "";
    this.renderSpawnChips(undefined);
    this.toast("");
    const names = this.identityView.showCard(entry.identity, entry.label, this.s.lang);
    this.ui.live.announce(`${names.ja} ${names.kana} ${names.en} · ${this.t.loading}`);
    try {
      // Keep the Central 2 guide out of the Shinjuku opening. Load it alongside
      // Ikebukuro so its buttons are synchronous as soon as the station is ready.
      const [loaded, guide] = await Promise.all([
        fromRide || entry.load(this.explorer.previewNext, this.explorer.requestedLook),
        entry.key === "ikebukuro" ? import("./exit35Walk.ts") : undefined,
      ]);
      if (!current()) { this.removeBootCard(); return; }
      this.exitGuide = guide?.Exit35Walk;
      this.setBootStage("data");
      this.identityView.showCard(loaded.bundle.station.identity, entry.label, this.s.lang);
      this.s.loaded = loaded;
      this.s.router = createRouter(loaded.bundle, { allowUnverified: PRIVATE_BUILD });
      this.s.search = createLabelSearch(loaded.bundle);
      if (loaded.guideBundle) this.preview = { bundle: loaded.guideBundle,
        router: createRouter(loaded.guideBundle, { allowUnverified: PRIVATE_BUILD }), exits: new Map() };
      const guided = this.guideSource()!;
      const staged = stage && await stage.work.take();
      if (!current()) {
        if (staged) { stage.host.remove(); stage.explorer.dispose(); }
        this.removeBootCard();
        return;
      }
      if (staged) {
        const previous = this.explorer;
        this.root.querySelector(".viewport")!.remove();
        this.explorer = stage.explorer;
        this.platformStage = undefined;
        Object.assign(stage.events, this.explorerEvents);
        stage.host.inert = false;
        stage.host.style.visibility = "";
        this.explorer.setPanel(this.ui.panel);
        this.explorer.setMinimap(this.ui.minimap.el);
        this.explorer.setLegend(this.ui.greyboxLegend);
        this.explorer.setSheet(this.ui.sheet);
        this.explorer.setGuideTier(readGuideTier());
        this.explorer.setReducedMotion(matchMedia(REDUCED_MOTION_QUERY).matches);
        this.explorer.holdFrames(false);
        this.onMode("walk");
        previous.dispose();
        performance.mark("ike-stage-active");
      }
      const ready = staged || await this.explorer.loadStation({ ...loaded, bundle: guided.bundle }, guided.router);
      if (!current()) { this.removeBootCard(); return; }
      this.identityView.hideCard();
      if (!ready) { if (this.coldOpen) { this.dismissColdOpen(); this.panelFold.open(); } return; }
      this.ui.minimap.setStation(guided.bundle, this.s.lang);
      this.toast(this.explorer.sceneError ? `${this.t.sceneFallback}: ${this.explorer.sceneError}` : "", this.explorer.sceneError ? 6000 : 0);
      // Beneath the search fields (the toast fades): the 3D scene failed and the line map is shown instead.
      if (this.explorer.sceneError) this.mascotSay({ kind: "scene_fallback" }, this.ui.panel);
    } catch (err) {
      if (!current()) { this.removeBootCard(); return; }
      if (this.coldOpen) { this.dismissColdOpen(); this.panelFold.open(); }
      this.s.loaded = null;
      this.s.router = null;
      this.s.search = null;
      this.identityView.hideCard();
      if (fromRide) throw err;
      this.showLoadError(err);
      return;
    }
    this.stationReady = true;
    this.gateNotice = entry.key === "ikebukuro" ? createGateNotice(this.s.loaded.bundle) : null;
    if (!this.explorer.sceneError) {
      this.crossing = stationCrossing(entry.key, this.s.loaded.baseBundle ?? this.s.loaded.bundle);
      this.updateCrossingLink();
    }
    this.ui.railBtn.hidden = !hasRailRides(entry.key) || !this.s.entries.some(e => e.key !== entry.key && hasRailRides(e.key));
    // A station opened straight into the overview changes no mode, so nothing else has put the ride button in the HUD yet.
    if (this.explorer.currentMode === "overview" && !this.ui.railBtn.isConnected) this.renderHud();
    const pois = this.s.loaded.bundle.pois;
    const from = pois.find((p) => p.id === fromId);
    const to = pois.find((p) => p.id === toId);
    if (from) this.s.origin = { kind: "poi", poi: from };
    if (to) this.s.destination = to;
    this.gateLeg = null;
    if (from && this.s.origin && to?.id === "poi:gate:1") {
      const id = new URLSearchParams(location.search).get("beyondGate");
      const onward = pois.find(p => p.id === id);
      if (onward && onward.id !== "toei-sjk-locker-a1" && firstDirection(entry.key, from.id, onward.id, this.s.lang)) {
        this.gateLeg = { origin: this.s.origin, onward };
      }
    }
    const pair = this.coldOpen && !fromRide ? coldOpenPair(entry.key, pois) : null;
    if (pair) {
      const sample: Origin = { kind: "poi", poi: pair.from };
      this.setOrigin(sample);
      if (this.s.origin === sample) this.coldOpenSampleOrigin = sample;
      this.setDestination(pair.to, null, true);
      if (this.s.destination === pair.to) this.coldOpenSampleDestination = pair.to;
    }
    // A landing's sample route owns the first frame: it starts exactly on the route's first point (Shinjuku: ticket
    // gate 1 on B1) with that POI's own opening shot, in the preview too. The scene's preview pose is only for a fresh
    // non-landing opening (or a station without a landing) and never overrides the landing.
    const opening = !pair && freshOpening && (this.explorer.previewNext || !isLandingStation(entry.key)) ? this.s.loaded.scene?.openingPose : undefined;
    if (pair || opening) {
      const first = this.s.polyline[0];
      if (pair ? first : opening) {
        const walking = pair
          ? this.explorer.walkFrom(first!, spawnHeading(this.s.loaded.bundle, this.s.origin, this.s.polyline))
          : this.explorer.walkFrom(opening!.position, opening!.desktop.heading);
        if (walking) this.explorer.setOpeningShot(pair ? pair.from.id : opening!);
        if (pair) {
          performance.mark("boot-walk");
          this.bootWalkAt = performance.now();
        }
        this.panelFold.fold();
      } else { this.dismissColdOpen(); this.panelFold.open(); }
      if (!pair) {
        this.refreshAll();
        this.updateUrl();
      }
    } else {
      const landing = this.coldOpen && jump === "central" && entry.key === "ikebukuro";
      if (this.coldOpen && !landing) { this.dismissColdOpen(); this.panelFold.open(); }
      if (jump === "rally") {
        const gate = this.crossing;
        if (gate && this.explorer.walkFrom(gate.position, gate.heading)) {
          this.panelFold.fold();
        } else {
          this.panelFold.open();
          this.toast(this.s.lang === "ja" ? "改札の位置を確認できません" : "Gate unavailable", 4500);
        }
      } else if (jump) {
        const bundle = this.s.loaded.bundle;
        const nodeId = jump === "sunshine" ? "sunshine-city-west-plaza" : "c_g2";
        const position = bundle.nodes.find((node) => node.id === nodeId)!.position;
        if (jump === "central") configureOpeningShot(nodeId);
        const heading = jump === "sunshine"
          ? spawnHeading(null, null, [
            position,
            bundle.nodes.find((node) => node.id === "sunshine-city-alpa")!.position,
          ])
          : OPENING_SHOTS[nodeId]!.desktop.heading;
        // Leave room above the gates for the overhead Central 2 sign.
        const walking = jump === "central"
          ? this.explorer.walkFrom({ x: position.x, y: position.y - 1.3, z: position.z! }, heading)
          : this.explorer.walkFromNode(bundle, nodeId, heading);
        if (!walking) {
          if (landing) { this.dismissColdOpen(); this.panelFold.open(); }
          this.showLoadError(new Error(`Cannot start free walk at ${nodeId}`));
          return;
        }
        if (jump === "central") this.explorer.setOpeningShot(nodeId);
        this.panelFold.fold();
      }
      if (landing) {
        // The boot card lifts once the Central 2 walk settles and then shows the landing card (once); without a boot
        // card up the landing card shows now.
        if (this.bootCardUp()) {
          performance.mark("boot-walk");
          this.bootWalkAt = performance.now();
        } else this.root.querySelector<HTMLElement>(".cold-open")!.hidden = false;
      }
      this.refreshAll();
      this.updateUrl();
      // An explicit ?from and ?to that resolved to a drawn route (never a sample, never a jump): on a phone the route,
      // the map and the Search / Stores / Levels chips show, the planner folded. A refused route keeps it open.
      if (from && to && !jump && !landing) this.foldForLevelRoute(false);
    }
  }

  /** Measure the same round trip for the full directory and the west passage sheet. */
  private centralMeters(stop: CentralStop, origin?: CentralStop): number | null {
    const source = this.guideSource();
    if (!source || stop.poiId === (origin ?? centralStart).poiId) return null;
    const profile = this.profile();
    const plan = (back: boolean) => planCentralWalk(source.bundle, source.router, profile, stop.poiId, back, this.explorer, origin?.poiId, true);
    const out = plan(false);
    if (!out || !plan(true)) return null;
    return Math.ceil(out.points.reduce((m, p, i, points) => {
      const q = points[i - 1];
      return q ? m + Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z) : m;
    }, 0));
  }

  private async openWest(button: HTMLButtonElement, stops: CentralStop[]) {
    const walk = this.exitWalk, origin = walk?.location, lang = this.s.lang;
    if (!walk || !origin || button.disabled) return;
    const current = () => this.exitWalk === walk && walk.location === origin && this.stationReady && this.s.lang === lang;
    button.disabled = true;
    try {
      const { openWestSheet } = await import("./westSheet.ts");
      if (!current()) return;
      const options = stops.map(stop => ({ stop, meters: this.centralMeters(stop, origin) }));
      openWestSheet(this.root, lang, origin, options, stop => current() && this.beginExitWalk(true, stop), button);
    } catch (error) {
      if (current()) {
        console.warn("West passage unavailable", error);
        this.toast(this.t.storeAtlas.failed, 5000);
      }
    } finally {
      button.disabled = false;
    }
  }

  private atCentralLanding(): boolean {
    const { loaded, origin, destination } = this.s;
    if (!this.stationReady || loaded?.key !== "ikebukuro" || origin || destination ||
        this.exitWalk || this.atlas || this.explorer.currentMode !== "walk") return false;
    const gate = loaded.bundle.nodes.find(n => n.id === "c_g2")?.position;
    const feet = this.explorer.avatarEnu;
    return !!feet && gate?.z != null && Math.hypot(feet.x - gate.x, feet.y - (gate.y - 1.3), feet.z - gate.z) < 0.1;
  }

  /** Never replace an existing planner choice or move someone who left the landing. */
  private directoryFromSearch(line?: CentralStop["transfer"]): boolean {
    const trips = this.root.querySelector<HTMLButtonElement>(".central-open");
    if (!trips || this.ui.centralBack.hidden || !this.atCentralLanding()) return false;
    this.ui.centralBack.hidden = true;
    this.closeResults("from");
    this.closeResults("to");
    this.panelFold.fold();
    this.resumeCentralLanding();
    void this.openCentralPicker(trips, line);
    return true;
  }

  private resumeCentralLanding(): void {
    this.resumeLanding("c_g2");
    this.root.querySelector<HTMLElement>(".central-open")?.focus({ preventScroll: true });
  }

  /** Either station's first panel again, over the walk; no shot keeps the visitor's own camera. */
  private resumeLanding(shot: Explorer["openingShot"]): void {
    this.coldOpen = true;
    this.root.classList.add("cold-opening");
    this.root.querySelector<HTMLElement>(".cold-open")!.hidden = false;
    if (shot) this.explorer.setOpeningShot(shot);
    this.updateUrl();
  }

  private canPreviewSeibu() {
    const { stepFree, strictHours } = this.s.profile;
    return this.explorer.previewNext && !stepFree && !strictHours;
  }

  private async openCentralPicker(button: HTMLButtonElement, line?: CentralStop["transfer"]): Promise<void> {
    const station = this.s.loaded, walk = this.exitWalk, lang = this.s.lang;
    if (!station || station.key !== "ikebukuro" || !this.stationReady || button.disabled) return;
    const origin = walk?.location;
    const current = () => this.s.loaded === station && this.stationReady && this.s.lang === lang &&
      (walk ? this.exitWalk === walk && !!origin && walk.location === origin : this.coldOpen);
    button.disabled = true;
    button.setAttribute("aria-busy", "true");
    try {
      const { centralPicker } = await import("./centralPicker.ts");
      await centralPicker(this.root, station.baseBundle ?? station.bundle, this.guideSource()!.bundle, lang, current,
        stop => this.beginExitWalk(true, stop), (id, hit) => this.openAtlas(this.ui.atlasEntry, id, hit),
        stop => current() ? this.centralMeters(stop, origin) : null, origin, line, this.canPreviewSeibu());
    } catch (error) {
      if (current()) {
        console.warn("Station directory unavailable", error);
        this.toast(this.t.storeAtlas.failed, 5000);
      }
    } finally {
      button.disabled = false;
      button.removeAttribute("aria-busy");
    }
  }

  private beginExitWalk(auto: boolean, stop?: CentralStop): boolean {
    const { loaded } = this.s, source = this.guideSource();
    const origin = this.exitWalk?.location;
    const Exit35Walk = this.exitGuide;
    if (!Exit35Walk || !loaded || loaded.key !== "ikebukuro" || !source || !(this.coldOpen || origin) || !this.stationReady) return false;
    const { bundle, router } = source;
    const seibu = stop === seibuAnnex;
    if (seibu && (!this.canPreviewSeibu() || origin?.poiId !== "south-passage")) return false;
    const to35 = origin === sunshineEntry && stop?.poiId === "exit-35";
    const toEntry = origin === sunshineBridge && stop === sunshineEntry;
    const toBridge = origin === sunshineWest && stop === sunshineBridge;
    const aquarium = stop === sunshineAquarium;
    const toWest = origin === sunshineFountain && stop === sunshineWest;
    const mall = stop === sunshineFountain || toWest;
    const passage = stop === sunshineWest || toBridge || mall;
    const shops = stop === sunshineBridge || toEntry;
    const street = stop === sunshineEntry || shops || to35 || passage || aquarium;
    if (street && !this.explorer.previewNext) return false;
    if (aquarium || toWest) {
      if (origin !== sunshineFountain) return false;
    } else if (mall || toBridge) {
      if (origin !== sunshineWest) return false;
    } else if (passage || toEntry) {
      if (origin !== sunshineBridge) return false;
    } else if (street && (shops || to35 ? origin !== sunshineEntry : origin?.poiId !== "exit-35")) return false;
    const planned = (back: boolean) => seibu ? planSeibuWalk(bundle, this.profile(), back, this.explorer)
      : aquarium ? planAquarium(bundle, this.profile(), back, this.explorer)
      : passage ? planPassage(bundle, router, this.profile(), back !== (toBridge || toWest), this.explorer, mall)
      : street ? planSunshineWalk(bundle, router, this.profile(), back !== (to35 || toEntry), this.explorer, shops ? "shops" : "fiveway")
      : planCentralWalk(bundle, router, this.profile(), stop?.poiId ?? "exit-35", back, this.explorer, origin?.poiId);
    const sourced = new Set(loaded.bundle.edges.filter(e => e.verification === "verified").map(e => e.id));
    const plan = (back: boolean) => {
      const leg = planned(back);
      return leg && { ...leg, preview: leg.route.steps.some(s => !sourced.has(s.edgeId)) };
    };
    const leg = plan(false);
    if (!leg || (stop && !plan(true))) {
      if (!stop || seibu || street || stop === centralStart) this.toast(this.s.lang === "ja" ? "この条件では案内できません" : "No verified route with these settings", 4200);
      return false;
    }
    this.endExitWalk();
    this.dismissColdOpen();
    this.panelFold.fold();
    const west = street ? [] : westStops(loaded.baseBundle ?? loaded.bundle, bundle);
    this.exitWalk = new Exit35Walk(this.root, this.explorer, leg, () => this.s.lang, plan,
      ({ points, route }) => {
        this.explorer.showRoute(points);
        this.ui.minimap.setRoute({ points, steps: route.steps }, null);
      }, () => this.endExitWalk(), stop, button => void this.openCentralPicker(button),
      (store, hit) => this.openAtlas(this.ui.atlasEntry, store, hit), origin, next => this.beginExitWalk(true, next),
      { stops: west, open: button => void this.openWest(button, west) }, this.canPreviewSeibu(), seibu ? bundle : undefined,
      this.s.entries.some(e => e.key === "shinjuku") ? () => void this.startRailRide(this.exitWalk) : undefined);
    this.exitWalk.open(auto);
    return true;
  }

  private endExitWalk(): void {
    const walk = this.exitWalk;
    if (!walk) return;
    this.exitWalk = null;
    walk.dispose();
    this.ui.minimap.setRoute(null, null);
  }

  private dismissColdOpen(startWalk = false): void {
    this.explorer.presentationDeferred = false;
    this.explorer.setOpeningShot(null, startWalk);
    this.removeBootCard();
    if (!this.coldOpen) return;
    this.coldOpen = false;
    this.root.classList.remove("cold-opening");
    const card = this.root.querySelector<HTMLElement>(".cold-open");
    if (card) card.hidden = true;
    this.updateUrl();
  }

  // ---- Store floors (2026-12-15 JST) -----------------------------------------------------

  /**
   * Open the department-store floor directory over the full station overview (planner folded, route sheet
   * closed, as the dock's map button leaves it). The panel, the floor data and the overlay meshes load here,
   * on this click; a close, station change or second open before they arrive drops the stale load.
   */
  private openAtlas(opener: HTMLElement, initialStore?: string, initialListing?: TenantHit): void {
    if (this.atlas) { this.atlas.panel?.focus(); return; }
    const station = this.s.loaded;
    if (!this.stationReady || !station || this.railRide) return;
    // One overview layer at a time: the directory frames the whole station itself.
    this.closeLevels({ focus: false, reframe: false });
    // Read before framing the map, which ends the walk and its opening shot.
    const fromWalk = this.explorer.currentMode !== "overview";
    const landing = this.coldOpen ? { shot: this.explorer.openingShot } : undefined;
    const parkedWalk = initialStore && this.exitWalk || undefined;
    if (parkedWalk) {
      // stopGuide emits walk mode synchronously, which would close a just-created atlas.
      // Detach the HUD and line first. A planner handoff discards the parked trip.
      this.endExitWalk();
      this.explorer.stopGuide();
    }
    this.atlas = { generation: ++this.atlasGeneration, station, opener, initialStore, initialListing, fromWalk, landing, parkedWalk,
      panel: null, view: null, stores: [], exitPoiId: null, access: null, interior: null };
    this.root.classList.add("atlas-open");
    this.panelFold.fold();
    this.ui.sheet.classList.remove("open");
    this.closeResults("from");
    this.closeResults("to");
    // Framed while the directory is set, so the overview mode callback keeps the planner folded.
    this.explorer.frameAll();
    this.dismissColdOpen();
    void this.loadAtlas(this.atlas.generation);
  }

  private liveAtlas(generation: number): AtlasSession | null {
    const a = this.atlas;
    return a && a.generation === generation && this.s.loaded === a.station ? a : null;
  }

  private async loadAtlas(generation: number): Promise<void> {
    let a = this.liveAtlas(generation);
    if (!a) return;
    if (!a.panel) {
      let mod: typeof import("./storeAtlasPanel.ts");
      try {
        mod = await import("./storeAtlasPanel.ts");
      } catch (error) {
        if (!this.liveAtlas(generation)) return;
        console.warn("store atlas panel failed to load", error);
        this.closeAtlas();
        this.toast(this.t.storeAtlas.failed, 5000);
        return;
      }
      a = this.liveAtlas(generation);
      if (!a) return;
      const station = a.station;
      const panel = new mod.StoreAtlasPanel({
        lang: this.s.lang,
        exitName: (poiId, lang) => this.atlasExitName(station, poiId, lang),
        onSelect: (storeId, level) => this.selectAtlas(generation, storeId, level),
        onDirectoryOnly: storeId => this.selectAtlas(generation, storeId, null),
        onRoute: (exitPoiId) => this.routeToAtlasExit(generation, exitPoiId),
        onClose: () => this.closeAtlas(),
        onRetry: () => { const live = this.liveAtlas(generation); if (live?.panel) { live.panel.setLoading(); void this.loadAtlas(generation); } },
        onAnnex: this.explorer.previewNext && station.key === "ikebukuro"
          ? (wing, level) => this.openAtlasInterior(generation, "seibu-ikebukuro", level, wing) : undefined,
        onInside: (storeId, level) => this.openAtlasInterior(generation, storeId, level),
        onCloseUp: () => { const sel = this.liveAtlas(generation)?.panel?.selection; if (sel?.storeId && sel.level !== null) this.selectAtlas(generation, sel.storeId, sel.level); },
        onAccess: (storeId) => void this.openAtlasAccess(generation, storeId),
        onDoor: (index) => { const live = this.liveAtlas(generation); if (live?.access) this.showAtlasDoor(live, index); },
        onApproach: (full) => { const live = this.liveAtlas(generation); if (live?.access) this.showAtlasDoor(live, 0, full); },
        onAccessClose: () => this.closeAtlasAccess(generation),
        gate: (storeId) => this.atlasGate(generation, storeId),
        gateOptions: (storeId) => this.atlasGateOptions(generation, storeId),
        onGate: (storeId, poiId) => this.routeToAtlasGate(generation, storeId, poiId),
      });
      a.panel = panel;
      // The panel takes the search panel's place as the overview's occluder: the map fits the area it leaves.
      this.root.append(panel.el);
      this.explorer.setPanel(panel.el);
      panel.focus();
    }
    try {
      const [{ loadStoreAtlas }, { mountStoreAtlas }] = await Promise.all([
        import("../explorer/storeAtlas.ts"),
        import("../explorer/storeAtlasView.ts"),
      ]);
      if (!this.liveAtlas(generation)) return;
      this.dropAtlasAccess(a);
      const stores = await loadStoreAtlas(a.station.key, a.station.bundle, this.explorer.previewNext);
      a = this.liveAtlas(generation);
      if (!a?.panel) return;
      a.view?.dispose();
      a.view = null;
      if (stores.length) a.view = mountStoreAtlas(this.explorer.scene, stores);
      // Only a focus the panel itself placed (its close button while loading) moves on to the store choice.
      const moveFocus = document.activeElement === document.body || a.panel.el.querySelector(".atlas-close") === document.activeElement;
      a.stores = stores;
      this.markAtlasExit(a, null);
      a.panel.setStores(stores, a.initialStore, a.initialListing);
      if (moveFocus) a.panel.focus();
    } catch (error) {
      a = this.liveAtlas(generation);
      if (!a?.panel) return;
      console.warn("store atlas failed to load", error);
      a.panel.setError();
    }
  }

  /** Highlight one store floor and frame it; the avatar and the planner are untouched. */
  private selectAtlas(generation: number, storeId: string, level: string | null): void {
    const a = this.liveAtlas(generation);
    if (!a) return;
    const exitPoiId = onExhibit(a, { storeId, level }) ? null : a.stores.find((s) => s.id === storeId)?.exitPoiId ?? null;
    this.markAtlasExit(a, exitPoiId && this.atlasExitName(a.station, exitPoiId, this.s.lang) ? exitPoiId : null);
    // A directory-only listing has no plate. In particular the Seibu annex shares
    // level names with the main building, so a matching name alone is insufficient.
    if (level === null || a.panel?.directoryOnly) {
      this.setAtlasPlatesVisible(false);
      this.explorer.frameAll();
      return;
    }
    if (!a.view) return;
    this.setAtlasPlatesVisible(true);
    const box = a.view.select(storeId, level);
    // The whole store by default; the panel's close-up frames the chosen plate alone while every wire stays drawn.
    const framed = a.panel?.closeUp ? a.view.floorBox(storeId, level) : box;
    if (!framed.isEmpty()) this.explorer.frameAll(framed);
  }

  /**
   * The entrance card: the store's access details and their illustrative overlay load on this click. A newer
   * request, the card closing, a station change or the directory closing drops a slower one. Nothing here
   * touches the planner, the avatar or the route; the station route still ends at the store's verified exit.
   */
  private async openAtlasAccess(generation: number, storeId: string): Promise<void> {
    const a = this.liveAtlas(generation);
    const store = a?.stores.find((s) => s.id === storeId);
    if (!a || !store || onExhibit(a)) return;
    this.dropAtlasAccess(a);
    const access: AtlasAccessSession = { data: null, mount: null, view: null, door: 0, full: false };
    a.access = access;
    const live = () => { const l = this.liveAtlas(generation); return l?.access === access ? l : null; };
    try {
      const [{ loadStoreAccess }, { mountStoreAccess }] = await Promise.all([
        import("../explorer/storeAccess.ts"),
        import("../explorer/storeAccessView.ts"),
      ]);
      if (!live()) return;
      const data = await loadStoreAccess(a.station.key, a.station.bundle, store);
      const l = live();
      if (!l) return;
      access.data = data;
      access.mount = mountStoreAccess;
      l.panel?.setAccess(data);
      if (data?.doors.length) this.showAtlasDoor(l, 0);
    } catch (error) {
      const l = live();
      if (!l) return;
      console.warn("store access failed to load", error);
      l.panel?.setAccess("error");
    }
  }

  /** Show one door's illustrative overlay in place of the previous one and frame it. */
  private showAtlasDoor(a: AtlasSession, index: number, full = false): void {
    const access = a.access;
    if (!access?.data || !access.mount) return;
    try { access.view?.dispose(); } catch (error) { console.warn("store access overlay dispose failed", error); }
    finally { access.view = null; }
    access.door = index;
    // The whole authored approach (door 0 only, existing points only) joins the door close-up box.
    const path = index === 0 && full ? access.data.approach : undefined;
    access.full = !!path && path.length >= 2;
    // Close up, the directory's plates and edges (drawn through the station shell) would cut across the door: they
    // step aside until the card closes, the directory closes or the whole approach is shown.
    this.setAtlasPlatesVisible(access.full);
    try {
      access.view = access.mount(this.explorer.scene, access.data, index, this.s.lang, access.full);
      if (!access.view.box.isEmpty()) {
        const box = access.view.box.clone();
        if (access.full) for (const [x, y, z] of path!) box.expandByPoint(box.min.clone().set(x, y, z));
        // A door alone is seen close up from outside it; the full approach keeps the standard overview look.
        this.explorer.frameAll(box, access.full ? undefined : access.view.closeUp ?? undefined);
      }
    } catch (error) {
      console.warn("store access overlay failed", error);
      // A half-built overlay never stays (a language switch would restore it); the card shows its retry state.
      const failed = access.view;
      try { failed?.dispose(); } catch (disposeError) { console.warn("store access overlay dispose failed", disposeError); }
      finally { access.view = null; }
      this.setAtlasPlatesVisible(true);
      a.panel?.setAccess("error");
    }
  }

  private dropAtlasAccess(a: AtlasSession): void {
    const access = a.access;
    a.access = null;
    this.setAtlasPlatesVisible(true);
    try { access?.view?.dispose(); } catch (error) { console.warn("store access overlay dispose failed", error); }
  }

  /** Show or hide the directory's world overlay (by its scene name); only its visibility changes, never its content. */
  private setAtlasPlatesVisible(visible: boolean): void {
    const plates = this.explorer.scene.getObjectByName("store-atlas");
    if (plates) plates.visible = visible && !this.atlas?.panel?.directoryOnly;
  }

  /** The card closed: its overlay goes and the still-selected floor is framed again. */
  private closeAtlasAccess(generation: number): void {
    const a = this.liveAtlas(generation);
    if (!a) return;
    this.dropAtlasAccess(a);
    const sel = a.panel?.selection;
    if (sel?.storeId && sel.level !== null) this.selectAtlas(generation, sel.storeId, sel.level);
  }

  /** The full-screen illustrative interior of one floor; its dialog and renderer load on this click. */
  private openAtlasInterior(generation: number, storeId: string, level: string, wing?: SeibuWing): void {
    const a = this.liveAtlas(generation);
    const store = a?.stores.find((s) => s.id === storeId);
    if (!a || !store || a.interior) return;
    if (wing ? !this.explorer.previewNext || a.station.key !== "ikebukuro" || a.panel?.annexLevel(wing) !== level : a.panel?.directoryOnly) return;
    const slot: { close(): void } = { close: () => { if (a.interior === slot) a.interior = null; } };
    a.interior = slot;
    import("./storeInteriorDialog.ts").then(({ openStoreInterior }) => {
      if (a.interior !== slot || !this.liveAtlas(generation)) return;
      let lastReady = level;
      const view = openStoreInterior(this.root, {
        lang: this.s.lang, stationKey: a.station.key, bundle: a.station.bundle, store, level, wing,
        onLevelReady: (ready) => { lastReady = ready; },
        onClose: (byUser) => {
          if (a.interior !== slot) return;
          a.interior = null;
          if (!this.liveAtlas(generation)) return;
          if (byUser && !wing && lastReady !== level) a.panel?.returnFromInterior(storeId, lastReady);
          if (byUser) a.panel?.el.querySelector<HTMLElement>(wing ? `.atlas-${wing}` : ".atlas-inside")?.focus({ preventScroll: true });
        },
      });
      slot.close = () => view.close();
    }, (error) => {
      if (a.interior !== slot) return;
      a.interior = null;
      console.warn("store interior failed to load", error);
      this.toast(this.t.storeAtlas.interiorFailed, 5000);
    });
  }

  /**
   * Mark the selected store's mapped exit on its existing label and quiet the other exit labels (still legible).
   * Only classes change: no label is added, moved or forced visible, and a decluttered or hidden label stays so.
   * The explorer's own labels are marked even before CSS2D has attached them (the first selection on opening).
   * The floor badge is told where that label sits so its pill keeps clear of it.
   * Done on selection and after a label rebuild, never per frame; `null` clears the mark.
   */
  private markAtlasExit(a: AtlasSession | null, exitPoiId: string | null): void {
    if (a) a.exitPoiId = exitPoiId;
    const target = a ? exitPoiId : null;
    this.root.classList.toggle("atlas-exit-mapped", target !== null);
    const labels = new Set(this.explorer.poiLabelElements?.() ?? []);
    for (const label of this.root.querySelectorAll<HTMLElement>(".gteki-labels .poi-label")) labels.add(label);
    for (const label of labels) {
      if (!label.classList.contains("cat-exit")) continue;
      label.classList.toggle("atlas-exit-target", target !== null && label.dataset.poi === target);
    }
    a?.view?.avoid((target && this.explorer.poiLabelBox?.(target)) || null);
  }

  /** The localized name of a real exit POI of the station the directory was opened on; null for anything else. */
  private atlasExitName(station: LoadedStation, poiId: string, lang: Lang): string | null {
    const poi = station.bundle.pois.find((p) => p.id === poiId);
    return poi?.category === "exit" ? poiLabel(station.bundle, poi, lang, strings(lang)) : null;
  }

  /**
   * The footer action: the store's linked station exit becomes the planner's destination, with the current
   * origin and route options. An origin that is that exit itself, or the untouched cold-open sample, is dropped and
   * the traveller is asked for one.
   * Nothing starts walking: the planner shows the route, or the prompt, as for any destination they pick.
   */
  private routeToAtlasExit(generation: number, exitPoiId: string): void {
    const a = this.liveAtlas(generation);
    if (!a || !this.stationReady || onExhibit(a)) return;
    const exit = a.station.bundle.pois.find((p) => p.id === exitPoiId);
    if (exit?.category !== "exit") return;
    // The chosen store and floor, read before the panel goes: the planner keeps them as a reminder by the exit.
    const sel = a.panel?.selection;
    const store = a.stores.find((s) => s.id === sel?.storeId && s.exitPoiId === exit.id);
    this.handOffAtlas(a, exit, store ? { poiId: exit.id, storeId: store.id, station: a.station, store: store.name, level: sel?.level ?? null, kind: "exit" } : null);
  }

  /**
   * The official ticket gate of a store in the directory's own station, validated afresh against the live bundle
   * (`storeGateAccess`); null for a stale directory, an unknown store or a gate that no longer checks out.
   */
  private atlasGateOptions(generation: number, storeId: string): (AtlasGate & { poiId: string })[] {
    const a = this.liveAtlas(generation);
    if (!a?.stores.some((s) => s.id === storeId) || onExhibit(a)) return [];
    const { key, baseBundle, bundle } = a.station;
    return storeGateOptions(key, baseBundle ?? bundle, storeId)
      .filter((hit) => this.storeGate(a.station, storeId, hit.poiId) !== null);
  }

  private atlasGate(generation: number, storeId: string): AtlasGate | null {
    const a = this.liveAtlas(generation);
    if (!a?.stores.some((s) => s.id === storeId) || onExhibit(a)) return null;
    const hit = this.storeGate(a.station, storeId)?.hit;
    return hit ? { name: hit.name, source: hit.source, advice: hit.advice } : null;
  }

  /**
   * A store's official gate on the loaded station: `storeGateAccess` over the station's public base bundle (never a
   * `?next=1` expansion), and the routed bundle's own POI of that id, once, still the same unpaid ticket gate on the
   * same connector node. Null for a station that is no longer the loaded one or anything that fails.
   */
  private storeGate(station: LoadedStation, storeId: string, poiId?: string): { hit: NonNullable<ReturnType<typeof storeGateAccess>>; gate: Poi } | null {
    if (station !== this.s.loaded) return null;
    const base = station.baseBundle ?? station.bundle;
    const hit = storeGateAccess(station.key, base, storeId, poiId);
    if (!hit) return null;
    const node = base.pois.find((p) => p.id === hit.poiId)?.connectorNodeIds[0];
    const live = station.bundle.pois.filter((p) => p.id === hit.poiId);
    const gate = live[0];
    if (live.length !== 1 || !gate || gate.category !== "ticket_gate" || gate.paid !== false || gate.connectorNodeIds.length !== 1 || gate.connectorNodeIds[0] !== node) return null;
    return { hit, gate };
  }

  /**
   * The access card's gate action: the gate the selected store's official access page names becomes the planner's
   * destination. A requested id must resolve afresh for this store, live bundle and generation;
   * the route ends at the gate, and the planner says so beside the store floor.
   */
  private routeToAtlasGate(generation: number, storeId: string, poiId?: string): void {
    const a = this.liveAtlas(generation);
    if (!a || !this.stationReady || onExhibit(a)) return;
    const sel = a.panel?.selection;
    const store = a.stores.find((s) => s.id === storeId);
    if (!store || sel?.storeId !== store.id) return;
    const gate = this.storeGate(a.station, store.id, poiId)?.gate;
    if (!gate) return;
    // The store and its floor (none picked is fine) always go along: the arrival card needs them to say "gate only".
    this.handOffAtlas(a, gate, { poiId: gate.id, storeId: store.id, station: a.station, store: store.name, level: sel.level ?? null, kind: "gate" });
  }

  /**
   * Shared atlas → planner handoff: the directory (and any access card) closes, the planner opens on the target
   * with the current origin and route options. An origin that is the target itself, or the untouched cold-open
   * sample, is dropped and the traveller is asked for one. Nothing starts walking.
   */
  private handOffAtlas(a: AtlasSession, target: Poi, handoff: AtlasHandoff | null): void {
    this.closeAtlas({ focus: false });
    const o = this.s.origin;
    // The untouched cold-open sample is not the visitor's location: never route from it.
    // Nor is an origin the live bundle no longer has (a carried-over POI or node): ask for one instead.
    const stale = o && (o.kind === "poi" ? !a.station.bundle.pois.includes(o.poi) : !a.station.bundle.nodes.some((n) => n.id === o.nodeId));
    if (o && (stale || o === this.coldOpenSampleOrigin || (o.kind === "poi" ? o.poi.id === target.id : target.connectorNodeIds.includes(o.nodeId)))) this.s.origin = null;
    this.coldOpenSampleOrigin = null;
    this.panelFold.open();
    this.s.atlasHandoff = handoff;
    this.setDestination(target);
    if (!this.s.origin) {
      this.ui.fromInput.focus();
      const hint = this.t.storeAtlas.chooseOrigin(poiLabel(a.station.bundle, target, this.s.lang, this.t));
      this.toast(hint, 6000);
      // The same scoped prompt as the level handoff: only this exact toast goes once an origin fills the request.
      this.levelHint = { text: hint, missing: "from" };
    }
  }

  /**
   * Close the directory: overlay and panel go, the search panel is the overview's occluder again and (unless the
   * caller moves on elsewhere) the view it was opened from returns: the walk with its first panel or trip card, or
   * the standard full-station frame with the planner still folded.
   */
  private closeAtlas({ focus = true, reframe = true }: { focus?: boolean; reframe?: boolean } = {}): void {
    const a = this.atlas;
    if (!a) return;
    this.atlasGeneration++;
    a.interior?.close();
    this.dropAtlasAccess(a);
    try { a.view?.dispose(); } catch (error) { console.warn("store atlas overlay dispose failed", error); }
    a.panel?.el.remove();
    this.markAtlasExit(null, null);
    this.explorer.setPanel(this.ui.panel);
    this.root.classList.remove("atlas-open");
    // Still set while framing: the overview mode callback must not unfold the planner.
    const resume = focus && reframe && a.fromWalk && this.stationReady && this.s.loaded === a.station;
    if (reframe && !resume) this.explorer.frameAll();
    this.atlas = null;
    if (resume) {
      // The atlas changes only the camera. Return to the same feet, with no spawn or snap.
      this.explorer.setMode("walk");
      if (a.parkedWalk) {
        this.exitWalk = a.parkedWalk;
        this.exitWalk.open(false);
        this.root.querySelector<HTMLElement>(".exit35-more")?.focus({ preventScroll: true });
      } else if (a.landing) {
        // No focus on the panel's own button: a keyboard-focused button would keep W from walking.
        this.resumeLanding(a.landing.shot);
        if (a.initialStore) this.root.querySelector<HTMLElement>(".central-open")?.focus({ preventScroll: true });
      }
      return;
    }
    if (!focus) return;
    const opener = a.opener?.isConnected && a.opener.getClientRects().length > 0 ? a.opener : this.ui.atlasEntry;
    opener.focus({ preventScroll: true });
  }

  // ---- Station levels (2026-12-16 JST) ---------------------------------------------------

  /**
   * Open the level panel over the current overview, or close it (the entry is a toggle). Like the store directory,
   * the level view owns the map: the planner folds (and stays folded while levels are picked) and a phone's route
   * sheet closes. The route and the endpoints stay as they are and the avatar does not move; the panel's code and
   * the levels derived from the loaded bundle arrive on this click.
   */
  private toggleLevels(survey = false): void {
    if (this.levels) { this.closeLevels(); return; }
    const station = this.s.loaded;
    if (!this.stationReady || !station || this.railRide || this.atlas) return;
    this.retireLevelHint();
    this.levels = { generation: ++this.levelsGeneration, station, bundle: station.baseBundle ?? station.bundle, mod: null, panel: null, levels: [], mount: null, labelsFiltered: false, place: null, ink: null, routeHidden: false, hinted: false };
    this.panelFold.fold();
    this.closeResults("from");
    this.closeResults("to");
    if (compactPhone()) this.ui.sheet.classList.remove("open");
    this.ui.levelsEntry.setAttribute("aria-expanded", "true");
    this.ui.levelsEntry.setAttribute("aria-busy", "true");
    void this.loadLevels(this.levels.generation, survey);
  }

  private liveLevels(generation: number): LevelsSession | null {
    const l = this.levels;
    return l && l.generation === generation && this.s.loaded === l.station ? l : null;
  }

  private async loadLevels(generation: number, survey: boolean): Promise<void> {
    let panelMod: typeof import("./stationLevelPanel.ts");
    let levelMod: typeof import("../explorer/stationLevels.ts");
    let levels: StationLevel[];
    try {
      [panelMod, levelMod] = await Promise.all([import("./stationLevelPanel.ts"), import("../explorer/stationLevels.ts")]);
      const live = this.liveLevels(generation);
      if (!live) return;
      // The language of the moment the data lands: a switch while loading is already in it.
      levels = levelMod.stationLevels(live.bundle, this.s.lang);
    } catch (error) {
      if (!this.liveLevels(generation)) return;
      console.warn("station levels failed to load", error);
      this.closeLevels({ reframe: false });
      this.toast(LEVELS_ENTRY[this.s.lang].failed, 5000);
      return;
    }
    const l = this.liveLevels(generation)!;
    const panel = new panelMod.StationLevelPanel({
      lang: this.s.lang,
      levels,
      privateBuild: PRIVATE_BUILD,
      onSelect: (levelId) => this.selectLevel(generation, levelId),
      onPlace: (poiId) => this.focusLevelPlace(generation, poiId),
      onEndpoint: (poiId, end) => this.useLevelPlace(generation, poiId, end),
      onClose: () => this.closeLevels(),
    });
    l.mod = levelMod;
    l.levels = levels;
    l.panel = panel;
    if (this.explorer.previewNext && l.station.scene?.surveySection) {
      const entry = el("button", "survey-entry", SURVEY_TITLE[this.s.lang]);
      entry.type = "button";
      entry.addEventListener("click", () => void this.openSurvey(l));
      panel.el.querySelector(".levels-head")!.after(entry);
      l.surveyEntry = entry;
    }
    this.ui.levelsEntry.removeAttribute("aria-busy");
    this.ui.levelsEntry.setAttribute("aria-controls", panel.el.id);
    this.root.append(panel.el);
    // The panel is the overview's occluder while open (the folded planner is not), through the same free-area fit
    // as the planner: the right rail leaves the map to its left, the phone's bottom bar leaves the map above it.
    this.explorer.setPanel(panel.el);
    // Focus moves in only from the entry (or from nowhere, as a tap on a phone or tablet leaves it); a visitor
    // who moved on keeps theirs. Either way only the pill bar scrolls, never the page.
    const active = document.activeElement;
    if (!active || active === document.body || active === this.ui.levelsEntry) panel.focus();
    else panel.revealSelected();
    if (survey && l.surveyEntry) void this.openSurvey(l);
  }

  private async openSurvey(l: LevelsSession): Promise<void> {
    const load = l.station.scene?.surveySection, panel = l.panel, entry = l.surveyEntry;
    if (!load || !entry || !panel || !this.explorer.previewNext || l.surveyRequest) return;
    this.selectLevel(l.generation, null);
    const request = l.surveyRequest = {};
    entry.disabled = true;
    entry.setAttribute("aria-busy", "true");
    const current = () => this.liveLevels(l.generation) === l && l.surveyRequest === request;
    try {
      const { mountSurveySection } = await import("./surveySection.ts");
      if (!current()) return;
      const model = await load();
      if (!current()) { model.dispose(); return; }
      try {
        l.mount = mountSurveySection(panel.el, this.explorer, model, l.station.key, this.s.lang, () => {
          this.selectLevel(l.generation, null);
          entry.focus({ preventScroll: true });
        }, l.bundle);
      } catch (error) {
        model.dispose();
        this.explorer.setSurveyScene(null);
        panel.el.classList.remove("survey-open");
        panel.el.querySelector(".survey-tools")?.remove();
        throw error;
      }
    } catch (error) {
      if (!current()) return;
      console.warn("station survey failed to load", error);
      this.explorer.frameAll();
      this.toast(LEVELS_ENTRY[this.s.lang].failed, 5000);
    } finally {
      if (current()) this.cancelSurveyRequest(l);
    }
  }

  private cancelSurveyRequest(l: LevelsSession): void {
    if (!l.surveyRequest) return;
    l.surveyRequest = undefined;
    if (l.surveyEntry) {
      l.surveyEntry.disabled = false;
      l.surveyEntry.removeAttribute("aria-busy");
    }
  }


  /** Show one level (highlight, frame and label it) or, for null, All floors: the normal overview and every label. */
  private selectLevel(generation: number, levelId: string | null): void {
    const l = this.liveLevels(generation);
    if (!l?.mod || !l.panel) return;
    this.dropLevelMount(l);
    l.place = null;
    const level = levelId === null ? undefined : l.levels.find((x) => x.id === levelId);
    const text = l.panel.text;
    if (!level) {
      l.panel.setSelected(null);
      if (l.labelsFiltered) this.refreshPoiLabels();
      this.explorer.frameAll();
      this.ui.live.announce(text.showingAll);
      return;
    }
    if (!this.mountLevel(l, level, false)) return;
    l.panel.setPlaces(this.levelPlaces(l, level).map((p) => p.place));
    this.refreshPoiLabels();
    if (!l.mount!.bounds.isEmpty()) this.explorer.frameAll(l.mount!.bounds, { levelPoints: level.points });
    this.ui.live.announce(text.showing(level.label));
  }

  /**
   * (Re)draw the shown level's highlight, whole-floor or at the close-up scale of a zoomed place (same frame). On a
   * failure nothing stays drawn or held: the panel falls back to All floors with every label, and a toast says so.
   */
  private mountLevel(l: LevelsSession, level: StationLevel, detail: boolean): boolean {
    this.dropLevelMount(l);
    try {
      l.mount = l.mod!.mountStationLevel(this.explorer.scene, l.bundle, level, detail);
      // An underground level is drawn in section (the storeys over it cut away); it goes with the highlight.
      this.explorer.setLevelSection(levelSectionY(level, l.levels));
      // Every shown level hides the full all-level route (the sample too); only an explicit route's own ink is drawn.
      this.explorer.setLevelRouteHidden(true);
      l.routeHidden = true;
      this.startLevelInk(l, level, detail);
      return true;
    } catch (error) {
      console.warn("station level overlay failed", error);
      this.dropLevelMount(l);
      l.place = null;
      l.panel!.setSelected(null);
      if (l.labelsFiltered) this.refreshPoiLabels();
      this.toast(LEVELS_ENTRY[this.s.lang].failed, 5000);
      return false;
    }
  }

  /**
   * The shown level's gates, platforms, exits, lifts and toilets for the place select: only POIs the level labels
   * (`stationLevelPois`: public, tied to a connector the level anchors, never search-only), never one placed only by an
   * approximate point, each once, named as their map label (`poiLabel` over the session's base bundle). The POI is
   * the level's copy, so its first connector is on the level (a lift shared by several levels zooms on each level's own).
   */
  private levelPlaces(l: LevelsSession, level: StationLevel): { poi: Poi; place: LevelPlace }[] {
    const b = l.bundle;
    const seen = new Set<string>();
    const out: { poi: Poi; place: LevelPlace }[] = [];
    const endpoint = this.levelEndpointResolver(l, level);
    for (const poi of l.mod!.stationLevelPois(b, level)) {
      const kind = LEVEL_PLACE_KIND[poi.category];
      if (!kind || !poi.connectorNodeIds.length || poi.approximatePosition || seen.has(poi.id)) continue;
      seen.add(poi.id);
      const place: LevelPlace = { id: poi.id, kind, label: poiLabel(b, poi, this.s.lang, this.t) };
      if (endpoint(poi)) place.endpoint = true;
      out.push({ poi, place });
    }
    return out;
  }

  /**
   * The live planner POI a level place may hand over as an endpoint, or null (2026-12-16 JST). Only a gate, exit or
   * platform the level shows whole: the level's entry is the session bundle's own object (every connector anchored
   * on this level, so no id shared with another storey), and the loaded bundle holds exactly one POI of that id
   * (`ownsPoi`) with the same category and floor, the same connectors in the same order, each on the same floor of
   * this level at the same position. A `?next=1` overwrite, a changed node or a connector on another floor is
   * refused rather than routed to; the planner never gets a level's label copy.
   */
  private levelEndpointResolver(l: LevelsSession, level: StationLevel): (entry: Poi) => Poi | null {
    const loaded = this.s.loaded;
    if (!this.stationReady || !loaded || loaded !== l.station) return () => null;
    const members = new Set(level.id.split("+"));
    let nodes: { base: Map<string, StationBundle["nodes"][number]>; live: Map<string, StationBundle["nodes"][number]> } | null = null;
    return (entry) => {
      if (!LEVEL_ENDPOINT_CATEGORIES.has(entry.category) || entry.approximatePosition) return null;
      const base = l.bundle.pois.find((p) => p.id === entry.id);
      if (!base || entry !== base) return null;
      const matches = loaded.bundle.pois.filter((p) => p.id === entry.id);
      const live = matches.length === 1 ? matches[0]! : null;
      if (!live || !this.ownsPoi(live) || live.category !== base.category || live.floorId !== base.floorId || live.approximatePosition) return null;
      const ids = live.connectorNodeIds;
      if (!ids.length || ids.length !== base.connectorNodeIds.length) return null;
      nodes ??= { base: new Map(l.bundle.nodes.map((n) => [n.id, n])), live: new Map(loaded.bundle.nodes.map((n) => [n.id, n])) };
      const same = ids.every((id, i) => {
        const a = nodes!.live.get(id);
        const b = nodes!.base.get(id);
        return id === base.connectorNodeIds[i] && !!a && !!b && members.has(a.floorId) && a.floorId === b.floorId
          && a.position.x === b.position.x && a.position.y === b.position.y && a.position.z === b.position.z;
      });
      return same ? live : null;
    };
  }

  /**
   * ここから / ここまで on a zoomed level place (2026-12-16 JST), the planner handoff the store directory uses: resolved
   * afresh from the live session, level, zoomed place and loaded bundle (a stale press after a relabel, a level or
   * place change, a close or a station switch does nothing). The panel closes and the planner opens with the route
   * options as they were. The other endpoint is kept when the visitor chose it; it is dropped when it is the
   * untouched cold-open sample or the same place (same POI or a shared connector node), together with a dropped
   * destination's brand and store floor. A missing field is focused and asked for. Nothing starts walking, and a
   * refused route is shown as refused.
   */
  private useLevelPlace(generation: number, poiId: string, end: "from" | "to"): void {
    const l = this.liveLevels(generation);
    if (!l?.mod || !l.panel || !l.mount || !this.stationReady || this.atlas || this.railRide) return;
    if (l.place !== poiId || l.panel.place !== poiId) return;
    const level = l.levels.find((x) => x.id === l.panel!.selected);
    const entry = level ? this.levelPlaces(l, level).find((p) => p.place.id === poiId) : undefined;
    const poi = level && entry?.place.endpoint ? this.levelEndpointResolver(l, level)(entry.poi) : null;
    if (!poi) return;
    const text = l.panel.text;
    const label = entry!.place.label;
    const samePlace = (p: Poi) => p.id === poi.id || p.connectorNodeIds.some((id) => poi.connectorNodeIds.includes(id));
    this.closeLevels();
    this.panelFold.open();
    if (end === "to") {
      const o = this.s.origin;
      if (o && (o === this.coldOpenSampleOrigin || (o.kind === "poi" ? samePlace(o.poi) : poi.connectorNodeIds.includes(o.nodeId)))) this.s.origin = null;
      this.coldOpenSampleOrigin = null;
      this.s.atlasHandoff = null;
      this.setDestination(poi);
      if (!this.s.origin) {
        this.ui.fromInput.focus();
        const hint = text.chooseOrigin(label);
        this.toast(hint, 6000);
        this.levelHint = { text: hint, missing: "from" };
      } else this.foldForLevelRoute();
      return;
    }
    const d = this.s.destination;
    if (d && (d === this.coldOpenSampleDestination || samePlace(d))) {
      this.s.destination = null;
      this.s.destinationTenant = null;
      this.s.atlasHandoff = null;
    }
    this.coldOpenSampleDestination = null;
    this.setOrigin({ kind: "poi", poi });
    if (!this.s.destination && !this.s.onward) {
      this.ui.toInput.focus();
      const hint = text.chooseDestination(label);
      this.toast(hint, 6000);
      this.levelHint = { text: hint, missing: "to" };
    } else this.foldForLevelRoute();
  }

  /**
   * Take down the level handoff's own prompt (only while it is still the toast shown; no other message, and no
   * announcement). Called when the levels open again and when the end it asked for is filled, however that happens.
   */
  private retireLevelHint(): void {
    const hint = this.levelHint;
    this.levelHint = null;
    if (!hint || this.ui.toast.textContent !== hint.text) return;
    clearTimeout(this.toastTimer);
    this.ui.toast.classList.remove("show");
  }

  /**
   * A level handoff that completed a drawn route on a phone (the 720 px layout): the planner folds, so the open
   * result sheet and the map stay in view, and the Search button reopens it with every choice kept. A missing end or
   * a refused route keeps the planner open to edit; a wider screen keeps it as it is. Nothing starts walking.
   */
  private foldForLevelRoute(moveFocus = true): void {
    if (!this.s.route?.ok || !this.s.origin || !this.s.destination) return;
    if (!compactPhone()) return;
    this.panelFold.fold();
    if (this.root.dataset.panel !== "folded") return;
    // Framed again for the map the folded planner frees, as the route itself frames it.
    if (this.explorer.currentMode === "overview") this.explorer.focusPoints(this.s.polyline);
    // An initial URL route never moves focus (nothing the visitor did); a handoff does, below.
    if (!moveFocus) return;
    // Focus never stays in the folded planner or on nothing: the Search button that reopens it takes it.
    const active = document.activeElement as HTMLElement | null;
    if (!active || active === document.body || this.ui.panel.contains(active) || active.getClientRects().length === 0)
      this.ui.panelEntry.focus({ preventScroll: true });
  }

  /**
   * Zoom the overview to one place of the shown level (about 22 m around its first connector on the level, at the
   * height the labels use; never a connector on another storey, even of a shared lift) and draw its label as
   * selected; null frames the whole level again. A toilet is announced as the area around it, for reference only.
   * The highlight is redrawn at the close-up scale on entering a place and whole-floor on leaving (never place to
   * place). A view change only: no endpoint, route, avatar or graph change.
   */
  private focusLevelPlace(generation: number, poiId: string | null): void {
    const l = this.liveLevels(generation);
    if (!l?.mod || !l.panel || !l.mount) return;
    const level = l.levels.find((x) => x.id === l.panel!.selected);
    if (!level) return;
    const b = l.bundle;
    const chosen = poiId === null ? undefined : this.levelPlaces(l, level).find((p) => p.place.id === poiId);
    const members = level.id.split("+");
    const node = chosen && b.nodes.find((n) => n.id === chosen.poi.connectorNodeIds[0] && members.includes(n.floorId));
    if (!chosen || !node) {
      const wasPlace = l.place !== null;
      l.place = null;
      if (wasPlace && !this.mountLevel(l, level, false)) return;
      l.panel.setPlaces(this.levelPlaces(l, level).map((p) => p.place));
      this.refreshPoiLabels();
      if (!l.mount!.bounds.isEmpty()) this.explorer.frameAll(l.mount!.bounds, { levelPoints: level.points });
      this.ui.live.announce(l.panel.text.showing(level.label));
      return;
    }
    if (l.place === null && !this.mountLevel(l, level, true)) return;
    l.place = chosen.place.id;
    this.refreshPoiLabels();
    const at = R(node.position.x, node.position.y, nodeDisplayZ(node, b.floors.find((f) => f.id === node.floorId)).z);
    this.explorer.frameAll(new Box3().setFromCenterAndSize(at, new Vector3(LEVEL_PLACE_FRAME_M, LEVEL_PLACE_FRAME_H_M, LEVEL_PLACE_FRAME_M)));
    const text = l.panel.text;
    this.ui.live.announce(text.showing(chosen.place.kind === "toilet" ? text.referenceArea(chosen.place.label) : chosen.place.label));
  }

  private dropLevelMount(l: LevelsSession): void {
    this.cancelSurveyRequest(l);
    const mount = l.mount;
    l.mount = null;
    this.dropLevelInk(l);
    if (l.routeHidden) {
      l.routeHidden = false;
      this.explorer.setLevelRouteHidden(false);
    }
    if (mount) this.explorer.setLevelSection(null);
    try { mount?.dispose(); } catch (error) { console.warn("station level overlay dispose failed", error); }
  }

  private sendRouteHint(l: LevelsSession, state: LevelRouteHint | null): void {
    l.hinted = state !== null;
    l.panel?.setRouteHint?.(state);
  }

  /** Take down the level's route strokes and tell the panel there is none. */
  private dropLevelInk(l: LevelsSession): void {
    const ink = l.ink;
    l.ink = null;
    try { ink?.dispose(); } catch (error) { console.warn("station level route dispose failed", error); }
    if (l.hinted) this.sendRouteHint(l, null);
  }

  /**
   * Draw the explicit route's part on the shown level (2026-12-16 JST): only a route both of whose ends the visitor
   * chose (never the cold-open sample), over the public base bundle alone (no `?next=1` expansion, shop or Seibu
   * approach legs, private build). The modules load on demand; a stale landing (level, route, station) is dropped.
   */
  private startLevelInk(l: LevelsSession, level: StationLevel, detail: boolean): void {
    const { route, polyline, origin, destination, loaded } = this.s;
    if (!route?.ok || !origin || !destination || loaded !== l.station
      || origin === this.coldOpenSampleOrigin || destination === this.coldOpenSampleDestination) {
      this.sendRouteHint(l, null);
      return;
    }
    if (PRIVATE_BUILD || loaded.bundle !== l.bundle || this.shopRowApproach || this.seibuGuide) {
      this.sendRouteHint(l, { visible: false, landings: [] });
      return;
    }
    const mount = l.mount;
    const live = () => this.levels === l && l.mount === mount && this.s.route === route && this.s.polyline === polyline && this.s.loaded === l.station;
    void (async () => {
      try {
        const [routeMod, inkMod] = await Promise.all([import("../explorer/levelRoute.ts"), import("../explorer/levelInk.ts")]);
        if (!live()) return;
        const data = routeMod.levelRoute(l.bundle, level, route.steps, polyline);
        // Nothing on this level at all: no strokes and no landing. A landing alone (a zero-length run, e.g. a street
        // level whose last edge goes down to B1) still draws its dot and tells the panel its direction hint.
        if (data.runs.length === 0 && data.landings.length === 0) { this.sendRouteHint(l, { visible: false, landings: [] }); return; }
        const ink = inkMod.mountLevelInk(this.explorer.scene, data, detail);
        if (!live()) { ink.dispose(); return; }
        l.ink = ink;
        this.sendRouteHint(l, { visible: true, landings: data.landings });
      } catch (error) {
        console.warn("station level route failed", error);
        if (live()) this.sendRouteHint(l, { visible: false, landings: [] });
      }
    })();
  }

  /**
   * A newly drawn route takes the overview camera: the panel goes back to All floors, the floor highlight goes and
   * every label returns (the route's own ends among them).
   */
  private releaseLevelForRoute(): void {
    const l = this.levels;
    if (!l?.mount && !l?.surveyRequest) return;
    this.dropLevelMount(l);
    l.place = null;
    l.panel?.setSelected(null);
    if (l.labelsFiltered) this.refreshPoiLabels();
  }

  /**
   * The language changed: relabel the panel in place (level names come from floorDisplayName in the new language).
   * Called before the shell's own refresh, which redraws the labels once, for the level still shown.
   */
  private relabelLevels(): void {
    const l = this.levels;
    // A load in flight reads the language when it lands.
    if (!l?.mod || !l.panel) return;
    if (l.surveyEntry) l.surveyEntry.textContent = SURVEY_TITLE[this.s.lang];
    l.mount?.relabel?.(this.s.lang);
    l.levels = l.mod.stationLevels(l.bundle, this.s.lang);
    if (!l.panel.setLevels(l.levels, this.s.lang)) {
      l.place = null;
      if (l.mount) {
        this.dropLevelMount(l);
        this.explorer.frameAll();
      }
      return;
    }
    // The place select in the new language; a place still listed stays chosen (and framed).
    const level = l.mount ? l.levels.find((x) => x.id === l.panel!.selected) : undefined;
    if (!level) return;
    const places = this.levelPlaces(l, level).map((p) => p.place);
    if (!places.some((p) => p.id === l.place)) l.place = null;
    l.panel.setPlaces(places, l.place);
  }

  /**
   * Close the panel: the highlight and panel go, every label returns and the planner is the occluder again (still
   * folded, as the store directory leaves it). A level in view gives way to the normal overview (unless the caller
   * moves the camera elsewhere); a camera the visitor moved stays.
   */
  private closeLevels({ focus = true, reframe = true }: { focus?: boolean; reframe?: boolean } = {}): void {
    const l = this.levels;
    if (!l) return;
    this.levelsGeneration++;
    this.levels = null;
    const hadLevel = l.mount !== null;
    const hadFocus = l.panel?.hasFocus ?? false;
    this.dropLevelMount(l);
    if (l.panel) {
      l.panel.el.remove();
      this.explorer.setPanel(this.ui.panel);
    }
    // Only the labels of the station the panel was on, and only when they were a level's subset.
    if (l.labelsFiltered && this.s.loaded === l.station) this.refreshPoiLabels();
    const entry = this.ui.levelsEntry;
    entry.setAttribute("aria-expanded", "false");
    entry.removeAttribute("aria-busy");
    entry.removeAttribute("aria-controls");
    if (reframe && hadLevel && this.explorer.currentMode === "overview") this.explorer.frameAll();
    if (focus && (hadFocus || document.activeElement === document.body) && entry.getClientRects().length > 0) entry.focus({ preventScroll: true });
  }

  private openJournal(controls = false): void {
    const { loaded, lang, destination, route } = this.s;
    const book = this.book;
    if (!book || !this.stationReady || !loaded) return;
    const resume = this.explorer.currentMode === "guide" && !this.explorer.guidePaused && !this.arrived;
    if (resume) this.explorer.setGuidePaused(true);
    openWalkJournal(this.root, {
      lang, book, station: loaded.key, bundle: loaded.bundle, destination, controls,
      onClose: () => { if (resume && route === this.s.route) this.explorer.setGuidePaused(false); },
      onWalk: walk => void this.startWalk(walk),
      onPlace: poi => { this.dismissColdOpen(); this.leaveGuide(); this.setDestination(poi); },
    });
  }

  private async startWalk(walk: StationWalk): Promise<void> {
    const entry = this.s.entries.find(e => e.key === walk.station)!;
    if (this.coldOpen && this.s.origin?.kind === "poi" && this.s.origin.poi.id === walk.from && this.s.destination?.id === walk.to) {
      this.dismissColdOpen(true);
    } else {
      this.dismissColdOpen();
      this.leaveGuide();
      if (entry !== this.s.entry) {
        await this.openStation(entry, walk.from, walk.to);
        if (!this.stationReady || this.s.entry !== entry) return;
      } else {
        const pois = this.s.loaded!.bundle.pois;
        this.s.origin = { kind: "poi", poi: pois.find(p => p.id === walk.from)! };
        // A journal walk is its own route, not the store handoff's, even when it ends at the same gate.
        this.s.atlasHandoff = null;
        this.setDestination(pois.find(p => p.id === walk.to)!);
      }
    }
    if (this.s.route?.ok) this.startGuide();
  }

  private recordArrival(): void {
    const { loaded, origin, destination, instructions } = this.s;
    const book = this.book;
    if (this.southThrough || !book || !loaded || !destination || this.endsOnConnector() || instructions.at(-1)?.modeledEnd || this.provisionalExit(destination)) return;
    book.arrive(loaded.key, origin?.kind === "poi" ? origin.poi.id : undefined, destination.id);
    this.root.querySelectorAll(".journal-link").forEach(link => { link.textContent = journalLabel(this.s.lang, book); });
  }

  private labelRailButton(offer?: BoardOffer): void {
    if (offer) {
      const label = this.s.lang === "ja" ? offer.ja : offer.en;
      if (this.ui.railBtn.textContent !== label) {
        this.ui.railBtn.classList.remove("ghost");
        this.ui.railBtn.textContent = this.ui.railBtn.title = label;
      }
      return;
    }
    this.ui.railBtn.classList.add("ghost");
    this.ui.railBtn.textContent = this.s.lang === "ja" ? "電車に乗る（デモ・未調査）" : "Ride train (demo, not surveyed)";
    this.ui.railBtn.title = this.s.lang === "ja" ? "JR 乗車デモ（行き先を選ぶ）" : "JR ride demo (choose a destination)";
  }

  /** Offers the train button at an open door of the station's boardable track: one path for every station. */
  private updateBoard() {
    const station = this.s.entry?.key;
    const idle = this.stationReady && !this.railRide && this.explorer.currentMode === "walk";
    const at = idle ? this.explorer.boarding?.(this.explorer.avatarEnu) : null;
    const offer = at ? boardOffer(station, at.track) : undefined;
    const next = at && offer && this.s.entries.some(e => e.key === offer.to) ? at : null;
    // Inside the platform-4 train once its doors have closed: the ride starts on its own, already under way.
    if (idle && !next && !this.railRideLoading && boardsAt(station)) {
      const inside = this.explorer.aboard?.(this.explorer.avatarEnu);
      if (inside && inside.track === 4 && inside.service !== this.autoRideService) void this.startRailRide(undefined, undefined, undefined, inside);
    }
    // Keep one prompt through unchanged frames. Leaving and returning must invalidate an in-flight click.
    const old = this.boardPrompt;
    if (!next || old?.track !== next.track || old.door !== next.door || old.service !== next.service) {
      this.boardPrompt = next;
    }
    if (next && offer) this.labelRailButton(offer);
    if (this.ui.railBtn.hidden === !!next) this.ui.railBtn.hidden = !next;
    return this.boardPrompt;
  }

  // Use only this build's alternate import on the next click if the browser cached a rejection.
  private railRoutes() {
    return this.loadRailRoutes().catch(() => {
      this.loadRailRoutes = import.meta.glob<typeof import("./railRoutes.ts")>("./railRoutes.ts", { query: "?retry" })["./railRoutes.ts"]!;
    });
  }

  private trainLoadError(): void {
    this.toast(this.s.lang === "ja" ? "電車のデモを読み込めませんでした。もう一度試すか、ページを再読み込みしてください。"
      : "Couldn’t load the train demo. Try again or refresh the page.", 6000);
  }

  /** "Ride train": straight aboard with one destination, otherwise ask where to. */
  private async chooseRailRide(): Promise<void> {
    if (!this.stationReady || this.railRide || this.railRideLoading) return;
    const from = this.s.entry?.key ?? "", generation = this.openGeneration;
    if (from === "yoyogi" || from === "koenji") return this.startRailRide();
    // Retry only the failed chunk on the next click, with a fresh URL for browsers that cache the rejection.
    const [routes, picker] = await Promise.all([
      this.railRoutes(),
      this.loadRidePicker().catch(() => {
        this.loadRidePicker = import.meta.glob<typeof import("./ridePicker.ts")>("./ridePicker.ts", { query: "?retry" })["./ridePicker.ts"]!;
      }),
    ]);
    if (generation !== this.openGeneration || this.s.entry?.key !== from || !this.stationReady) return;
    if (!routes || !picker) return this.trainLoadError();
    // Only rides whose destination this build carries.
    const rides = routes.railRides(from).filter(r => this.s.entries.some(e => e.key === r.to));
    if (rides.length < 2) return void this.startRailRide(undefined, rides[0]);
    if (this.root.querySelector(".ride-picker")) return;
    picker.openRidePicker(this.root, rides, this.s.lang, ride => {
      if (generation === this.openGeneration) void this.startRailRide(undefined, ride);
    });
  }

  /** Sets a rider down on the platform deck beside the door they boarded, on the station's own ground. */
  private stepOffRide(boarded: StationBoarding): void {
    if (this.s.entry?.key === "shinjuku" && this.explorer.stepOffSouth(boarded)) return;
    const spot = this.explorer.stepOff?.(boarded);
    if (spot) this.explorer.walkFrom(spot, spot.headingDeg, "platform");
  }

  private clearRailLoad(): void {
    this.platformStage?.work.cancel();
    this.platformStage = undefined;
    this.railLoad = null;
  }

  private preparePlatform(ride: RailRideDemo, station: LoadedStation): void {
    const node = "jr-island-7-8";
    const bundle = station.guideBundle ?? station.bundle;
    const host = el("div", "viewport");
    host.style.visibility = "hidden";
    host.inert = true;
    this.root.append(host);
    const events: ExplorerEvents = {};
    let explorer: Explorer;
    try {
      explorer = new Explorer(host, events, this.explorerOptions);
    } catch (error) {
      host.remove();
      throw error;
    }
    explorer.holdFrames(true);
    const work = prepareRailStage({
      load: async () => {
        performance.mark("ike-stage-load");
        await explorer.ready;
        const router = createRouter(bundle, { allowUnverified: PRIVATE_BUILD });
        const loaded = await explorer.loadStation({ ...station, bundle, railArrivalNode: node }, router);
        if (!loaded || explorer.sceneError) throw new Error(explorer.sceneError || "Station interrupted");
        performance.mark("ike-stage-built");
      },
      walk: async () => {
        const heading = spawnHeading(station.bundle, { kind: "node", nodeId: node }, []);
        if (!await explorer.walkFromTrain(station.bundle, node, heading)) throw new Error("JR arrival missing");
        explorer.setOpeningShot(null);
      },
      draw: async () => {
        await explorer.drawRailLanding();
        performance.mark("ike-stage-gpu-ready");
      },
      dispose: () => { host.remove(); explorer.dispose(); },
    });
    this.platformStage = { ride, station, host, explorer, work, events };
  }

  /** One destination load per ride and options: the same in-flight or finished load is reused on arrival. */
  private railLoadFor(ride: RailRideDemo, station: StationEntry, preload = false) {
    const previewNext = this.explorer.previewNext, look = this.explorer.requestedLook;
    const held = this.railLoad;
    if (held && held.ride === ride && held.station === station && held.previewNext === previewNext && held.look === look) return held;
    const promise = station.load(previewNext, look).then(
      (loaded): { ok: true; loaded: LoadedStation } => ({ ok: true, loaded }),
      (error: unknown): { ok: false; error: unknown } => ({ ok: false, error }),
    );
    return (this.railLoad = { ride, station, previewNext, look, preload, promise });
  }

  /** The ride destination, reusing its background load. A failed preload is tried again on arrival. */
  private async railDestination(ride: RailRideDemo, station: StationEntry): Promise<LoadedStation> {
    const first = this.railLoadFor(ride, station);
    let held = first;
    let result = await first.promise;
    if (!result.ok) {
      if (this.railLoad === first) this.clearRailLoad();
      // Only a background preload gets a second chance here; an arrival load reports its own failure.
      if (!first.preload || this.railRide !== ride) throw result.error;
      held = this.railLoadFor(ride, station);
      result = await held.promise;
      if (!result.ok) {
        if (this.railLoad === held) this.clearRailLoad();
        throw result.error;
      }
    }
    if (result.loaded.sceneImportError && this.railLoad === held) this.clearRailLoad();
    return result.loaded;
  }

  /** Short playable JR ride: a ride scene, not a surveyed station-to-platform path. */
  private async startRailRide(walk?: typeof this.exitWalk, chosen?: RailDemoLink, track?: 14 | 15, inside?: StationBoarding): Promise<void> {
    const generation = this.openGeneration;
    if (!this.stationReady || this.railRide || this.railRideLoading) return;
    const face = walk?.location?.poiId;
    const south = this.southThrough;
    try {
      this.railRideLoading = true;
      let link = walk ? platformRide(face ?? "") : chosen;
      const prompt = this.boardPrompt;
      const stop = this.s.entry?.key;
      const yoyogi = stop === "yoyogi", koenji = stop === "koenji", shinjuku = stop === "shinjuku";
      const stillInside = () => {
        if (!inside) return true;
        if (shinjuku) return inside.track === 15 && inside.service === this.explorer.southDoorService;
        const now = koenji ? this.explorer.aboard?.(this.explorer.avatarEnu) : null;
        return !!now && now.track === inside.track && now.door === inside.door && now.service === inside.service;
      };
      if (inside) {
        if (!((koenji && inside.track === 4) || (shinjuku && inside.track === 15)) || !stillInside()) return;
        this.boarded = inside;
        this.autoRideService = inside.service;
      } else if ((yoyogi || koenji) && (!prompt || this.updateBoard() !== prompt)) return;
      if (koenji && prompt && !inside) this.boarded = prompt;
      if (yoyogi || koenji || track) {
        const routes = await this.railRoutes();
        if (generation !== this.openGeneration) return;
        if (!routes) {
          if (inside) this.stepOffRide(inside);
          return this.trainLoadError();
        }
        if (track) {
          link = routes.southPlatformRide(track);
          if (track === 15 && !this.explorer.previewNext) link = { ...link, arrivalNode: undefined };
        } else if (inside) {
          link = routes.chuoKoenjiRide("koenji", "shinjuku", String(inside.track), "platform-8");
        } else if (prompt && this.updateBoard() === prompt) {
          link = koenji ? routes.chuoKoenjiRide("koenji", "shinjuku", String(prompt.track), "platform-8")
            : prompt.track === 1 ? routes.yoyogiReturnRide("platform-1") : routes.yoyogiOnwardRide("platform-2");
        } else return;
      }
      if (!link || !this.s.entries.some(e => e.key === link.to)) return;
      const demo = await this.loadRailRideDemo().catch(() => {
        this.loadRailRideDemo = import.meta.glob<typeof import("./railRideDemo.ts")>("./railRideDemo.ts", { query: "?retry" })["./railRideDemo.ts"]!;
      });
      if (!this.stationReady || this.railRide || this.s.entry?.key !== link.from || generation !== this.openGeneration) return;
      if (!demo) {
        if (inside) this.stepOffRide(inside);
        return this.trainLoadError();
      }
      if (walk && (walk !== this.exitWalk || walk.location?.poiId !== face)) return;
      if (track && (south !== this.southThrough || track !== this.explorer.southBoardingTrack
        || (inside && stop === "shinjuku" && (inside.track !== 15 || inside.service !== this.explorer.southDoorService)))) return;
      if ((link.from === "yoyogi" || link.from === "koenji") && !inside) {
        if (!prompt || this.updateBoard() !== prompt) return;
      }
      this.closeLevels({ focus: false, reframe: false });
      let landing: Explorer["yoyogi"] = null;
      const { entry: departure, loaded: boarded, origin, destination: goal } = this.s;
      const pose = this.explorer.getPose();
      const ride: RailRideDemo = new demo.RailRideDemo(
        this.root, link, this.s.lang,
        async (to, arrivalNode, boardedDoor) => {
          // A retry owns the same ride, but opening a station advances openGeneration.
          // A normal station selection disposes the ride and must win over either load.
          if (this.railRide !== ride) return false;
          let step = "destination";
          const failed = async (reason: string, error?: unknown) => {
            if (this.railRide !== ride) return false;
            console.warn(`[gteki] rail arrival ${to}/${arrivalNode} ${step} ${reason}`, error ?? "");
            if (this.s.entry !== departure && boarded && departure) {
              // The scene was already replaced. Rebuild from the loaded departure data
              // without requesting its files again. A failed ground probe leaves the feet in place.
              await this.openStation(departure, origin?.kind === "poi" ? origin.poi.id : null, goal?.id, boarded);
              if (this.railRide !== ride || !this.stationReady) return false;
              if (track) {
                const hall = south ?? (await import("../grand/southWalk.ts")).southWalk(0, this.s.lang === "ja");
                if (this.railRide !== ride) return false;
                if (south) this.computeRoute(false, () => south);
                const { x, y, z } = this.explorer.avatarEnu;
                this.explorer.mountSouthWalk(hall, Infinity).update(R(x, y, z), 0, true);
                this.explorer.setMode("walk");
              } else if (pose && pose.mode !== "overview") {
                this.explorer.walkFrom({ x: pose.east, y: pose.north, z: pose.up }, pose.headingDeg, "platform");
              } else {
                const start = boarded.bundle.spawnNodeIds?.[0];
                if (start) this.explorer.walkFromNode(boarded.bundle, start, spawnHeading(boarded.bundle, { kind: "node", nodeId: start }, []), "railArrival");
              }
              this.panelFold.fold();
            }
            return false;
          };
          const destination = this.s.entries.find(e => e.key === to);
          if (!destination) return failed("station missing");
          if ((link.from === "yoyogi" || link.from === "koenji") && (to !== link.to || arrivalNode !== link.arrivalNode)) return failed("wrong endpoint");
          if (to === "yoyogi" && arrivalNode !== "platform-2") return failed("wrong platform");
          try {
            // Keep the departure walk intact until the station data and scene module are available.
            step = "station.load";
            const loaded = await this.railDestination(ride, destination);
            if (this.railRide !== ride) return false;
            if (loaded.sceneImportError) return failed("scene import threw", loaded.sceneImportError);
            step = "openStation";
            const stagedExplorer = this.platformStage?.explorer;
            await this.openStation(destination, undefined, undefined, arrivalNode ? { ...loaded, railArrivalNode: arrivalNode } : loaded);
            if (this.railRide !== ride) return false;
            if (!this.stationReady || this.s.entry !== destination || !this.s.loaded) return failed("loadStation returned false");
            if (this.explorer.sceneError) return failed("scene build threw", this.explorer.sceneError);
            const { bundle } = this.s.loaded;
            if (link.from === "yoyogi" && to === "shinjuku") {
              if (!this.crossing) return failed("south crossing missing");
              step = "southWalk import";
              const { southBodies, southWalk } = await import("../grand/southWalk.ts");
              // The player steps out beside the train, so it has to stand there from the first frame.
              step = "southBodies";
              await southBodies();
              if (this.railRide !== ride) return false;
              step = "walkFromSouthTrain";
              this.southThrough = southWalk(1, this.s.lang === "ja");
              this.onPreview = true;
              if (!this.explorer.walkFromSouthTrain(this.southThrough)) return failed("returned false");
              this.panelFold.fold();
              return true;
            }
            if (link.from === "koenji" && to === "shinjuku") {
              if (!this.crossing) return failed("south crossing missing");
              step = "southPlatform import";
              const [plan, { southBodies, southWalk }] = await Promise.all([import("../grand/plan.ts"), import("../grand/southWalk.ts")]);
              // The E233 has to stand at platform 8 from the first frame.
              step = "southBodies";
              await southBodies();
              if (this.railRide !== ride) return false;
              step = "southPlatformPlace";
              // No boarded door means this ride did not start at a platform door: never guess a landing.
              const boardedAt: RailBoarding | undefined = boardedDoor ?? prompt ?? undefined;
              if (!boardedAt) return failed("boarding missing");
              const place = southPlatformPlace(plan, boardedAt);
              if (!place) return failed("platform door missing");
              step = "walkFromSouthFloor";
              this.southThrough = southWalk(1, this.s.lang === "ja");
              this.onPreview = true;
              if (!this.explorer.walkFromSouthFloor(this.southThrough, place.door, place.aisle)) return failed("returned false");
              this.panelFold.fold();
              return true;
            }
            if (to === "yoyogi" && !this.explorer.yoyogi) return failed("yoyogi capability missing");
            const node = bundle.nodes.some(n => n.id === arrivalNode) ? arrivalNode
              : to === "yoyogi" || link.from === "yoyogi" ? undefined : bundle.spawnNodeIds?.[0];
            if (!node) return failed("arrival node missing");
            step = "spawnHeading";
            const heading = spawnHeading(bundle, { kind: "node", nodeId: node }, []);
            if (node === "jr-island-7-8") {
              step = "walkFromTrain";
              if (this.explorer !== stagedExplorer && !await this.explorer.walkFromTrain(bundle, node, heading)) return failed("returned false");
              if (this.railRide !== ride) return false;
            } else {
              step = "walkFromNode";
              if (!this.explorer.walkFromNode(bundle, node, heading, "railArrival")) return failed("returned false");
            }
            step = "setOpeningShot";
            // Arriving by train is not opening the station at its start: never hold the opening pose here, and
            // release one still held from before so the ordinary follow camera frames the cat before any input.
            this.explorer.setOpeningShot(null);
            this.panelFold.fold();
            if (to === "yoyogi") landing = this.explorer.yoyogi;
            return true;
          } catch (error) {
            return failed("threw", error);
          }
        },
        () => {
          if (this.railRide !== ride) return;
          // The arrived sheet can outlast the stop. Start the dwell only on release.
          if (landing && this.explorer.yoyogi === landing) landing.alight();
          this.railRide = null;
          this.clearRailLoad();
          // Leaving the automatic ride before arrival sets the rider down beside the door they used.
          if (inside && this.s.entry?.key === link.from) this.stepOffRide(inside);
          if (boardsAt(this.s.entry?.key)) this.updateBoard();
        },
        this.explorer.qualityLevel === "low",
        (to, node) => to === "yoyogi" && node === "platform-2" && this.s.entries.some(e => e.key === to),
        inside ?? prompt ?? undefined,
        inside ? true : undefined,
        inside ? true : undefined,
        this.explorer.rideAudio?.() ?? null,
      );
      this.railRide = ride;
      this.clearRailLoad();
      // A ride whose destination cannot be left earlier is fixed now: warm its data and scene module while riding.
      const arrival = this.s.entries.find(e => e.key === link.to);
      if (arrival && !link.via?.some(s => s.alight)) {
        const held = this.railLoadFor(ride, arrival, true);
        if (arrival.key === "ikebukuro" && link.arrivalNode === "jr-island-7-8") {
          void held.promise.then(result => {
            if (this.railRide !== ride || this.railLoad !== held || !result.ok || result.loaded.sceneImportError) return;
            this.preparePlatform(ride, result.loaded);
          }).catch(error => console.warn("[gteki] cannot stage platform", error));
        }
      }
      if (boardsAt(link.from)) this.updateBoard();
    } catch (error) {
      this.railRide?.dispose();
      this.railRide = null;
      this.clearRailLoad();
      this.toast(String(error), 5000);
    } finally {
      this.railRideLoading = false;
    }
  }

  private showLoadError(err: unknown): void {
    this.ui.sheet.innerHTML = "";
    const box = el("div", "card error");
    box.append(el("h2", undefined, this.t.validationFailed));
    if (err instanceof StationLoadError) {
      const list = el("ul", "issues");
      for (const i of err.issues.filter((x) => x.level === "error").slice(0, 30)) list.append(el("li", undefined, `${i.code} · ${i.ref ?? ""} · ${i.message}`));
      box.append(list);
    } else box.append(el("pre", undefined, String(err)));
    this.ui.sheet.append(box);
    this.ui.sheet.classList.add("open");
    this.toast("");
    // A sibling of the error card; the card announces nothing, so the mascot line is the announcement.
    this.mascotSay({ kind: "load_error" }, this.ui.sheet);
  }

  /**
   * The POI labels over the scene. While a station level is shown, only the labels that level anchors (its own
   * copies, first connector on the level; `stationLevelPois`) are drawn; otherwise every label. Only the labels
   * change: the bundle the router, the endpoints and the avatar use is never replaced or modified. A level's subset
   * and its names come from the session's base bundle (no preview-only floor, POI or overwrite); All floors and
   * every other view draw the loaded (possibly expanded) bundle as before.
   */
  private showPoiLabels(b: StationBundle): void {
    const l = this.levels;
    // Session identity is the live loaded station's own (expanded) bundle; the level data is its base.
    const level = l?.mod && l.mount && l.station.bundle === b ? l.levels.find((x) => x.id === l.panel?.selected) : undefined;
    let shown = b;
    let named = b;
    if (l && level) {
      try {
        shown = { ...l.bundle, pois: l.mod!.stationLevelPois(l.bundle, level) };
        named = l.bundle;
      } catch (error) {
        console.warn("station level labels failed", error);
      }
    }
    if (l) l.labelsFiltered = shown !== b;
    // A place zoomed to on the shown level is drawn as selected (declutter keeps it) only while it is in view.
    const place = l && shown !== b ? l.place ?? undefined : undefined;
    this.explorer.showPois(shown, (p) => poiLabel(named, p, this.s.lang, this.t), [this.s.destination?.id, this.s.origin?.kind === "poi" ? this.s.origin.poi.id : undefined, place].filter(Boolean) as string[]);
    // Rebuilt labels lose the directory's exit mark: put it back on the new ones.
    if (this.atlas) this.markAtlasExit(this.atlas, this.atlas.exitPoiId);
  }

  /** Redraw the labels of the loaded station for the level now shown (or all of them). */
  private refreshPoiLabels(): void {
    const b = this.s.loaded?.bundle;
    if (b && this.stationReady) this.showPoiLabels(b);
  }

  /** Once both ends are chosen, fold options away (phone layout uses this to free the 3D view). */
  private updatePanelCollapse(): void {
    const ready = Boolean(this.s.origin && (this.s.destination || this.s.onward));
    this.ui.panel.classList.toggle("collapsed", ready && !this.panelExpanded);
    this.ui.more.classList.toggle("hidden", !ready);
    this.ui.more.textContent = this.panelExpanded ? "︿" : "⋯";
    this.ui.more.setAttribute("aria-expanded", String(this.panelExpanded));
  }

  private refreshAll(languageChanged = false): void {
    if (this.s.origin || this.s.destination) this.ui.centralBack.hidden = true;
    // The level handoff asked for this end: once it is filled (search, chip, swap, anything), the prompt goes.
    const hint = this.levelHint;
    if (hint && (hint.missing === "from" ? this.s.origin : this.s.destination ?? this.s.onward)) this.retireLevelHint();
    this.renderOnwardControls();
    this.renderIdentity();
    this.renderCredit();
    const b = this.s.loaded?.bundle;
    this.renderBanner(b);
    this.renderCategoryFilter(b);
    this.renderSpawnChips(b);
    this.renderProfile();
    // The lists show the previous language / selection: drop them.
    this.closeResults("from");
    this.closeResults("to");
    this.ui.fromInput.value = this.originLabel();
    this.ui.toInput.value = this.destinationLabel();
    this.editingSearch.from = this.editingSearch.to = false;
    const origin = this.originPoi();
    this.renderEndpointNote(this.ui.fromNote, this.s.origin?.kind === "poi" || origin?.category === "exit" ? origin : null);
    this.renderEndpointNote(this.ui.toNote, this.s.destination);
    this.renderAtlasHandoff();
    if (b) this.showPoiLabels(b);
    const route = this.s.route;
    if (languageChanged && this.exitWalk) this.exitWalk.update();
    else if (languageChanged && this.shopRowApproach && b && route?.ok) {
      // The opening flag is gone once the guide starts. Keep the B1 path and translate its instructions in place.
      this.s.instructions = this.routeInstructions(b, route, this.s.destination ?? undefined);
      this.renderSheet();
    } else {
      this.computeRoute(languageChanged && !!this.levels);
    }
    if (languageChanged && this.levels && compactPhone()) this.ui.sheet.classList.remove("open");
    this.syncPanelMascot();
  }

  /**
   * The search category filter (#213): "all" plus the categories this station's bundle actually has, in a
   * fixed order. A category the station does not have is never offered; a leftover filter is dropped.
   */
  private renderCategoryFilter(b: StationBundle | undefined): void {
    const select = this.ui.categoryFilter;
    const categories = b ? categoriesIn(b.pois) : [];
    if (this.s.filter !== null && this.s.filter !== "barrier_free" && !categories.includes(this.s.filter)) this.s.filter = null;
    select.replaceChildren();
    const all = el("option", undefined, this.t.categoryAll);
    all.value = "";
    select.append(all);
    const barrierFree = el("option", undefined, this.t.barrierFree);
    barrierFree.value = "barrier_free";
    select.append(barrierFree);
    for (const c of categories) {
      const o = el("option", undefined, this.t.categoryNames[c] ?? c);
      o.value = c;
      select.append(o);
    }
    select.value = this.s.filter ?? "";
    select.hidden = categories.length === 0;
  }

  private renderBanner(b: StationBundle | undefined): void {
    this.ui.banner.innerHTML = "";
    if (!b) return;
    const synthetic = b.station.synthetic;
    this.ui.banner.className = `banner ${synthetic ? "warn" : "info"}`;
    this.ui.banner.textContent = synthetic ? this.t.synthetic : this.t.realCandidate;
    const fresh = b.coverage.freshness;
    if (fresh) this.ui.banner.append(el("span", "muted", ` · ${this.t.freshness} ${fresh}`));
    this.ui.banner.append(el("span", "muted", ` · ${this.t.noIndoorPositioning}`));
    // Only a station whose scene draws its own signs from the graph is told that they mark no surveyed position.
    if (this.sceneSignsFromGraph()) this.ui.banner.append(el("span", "muted", ` · ${this.t.generatedSigns}`));
  }

  /** The loaded scene declares that its wayfinding signs are GTEki's own, generated from the graph (#203 B14). */
  private sceneSignsFromGraph(): boolean {
    const scene = this.s.loaded?.scene as { generatedSignageFromGraph?: unknown } | null | undefined;
    return !this.explorer.sceneError && scene?.generatedSignageFromGraph === true;
  }

  private renderSpawnChips(b: StationBundle | undefined): void {
    this.ui.spawnChips.innerHTML = "";
    if (!b || !this.stationReady) return;
    const ids = b.spawnNodeIds ?? [];
    for (const id of ids.slice(0, 6)) {
      const label = this.nodeLabel(b, id);
      const chip = el("button", "chip", `${this.t.startHere}: ${label}`);
      chip.addEventListener("click", () => this.setOrigin({ kind: "node", nodeId: id, label }));
      this.ui.spawnChips.append(chip);
    }
    if (this.explorer.currentMode !== "overview") {
      const chip = el("button", "chip accent", this.t.avatarHere);
      chip.addEventListener("click", () => this.originFromAvatar());
      this.ui.spawnChips.append(chip);
    }
  }

  private renderProfile(): void {
    this.ui.profile.innerHTML = "";
    const add = (key: keyof State["profile"], label: string) => {
      const chip = el("button", `chip toggle${this.s.profile[key] ? " on" : ""}`, label);
      chip.setAttribute("aria-pressed", String(this.s.profile[key]));
      chip.addEventListener("click", () => { this.s.profile[key] = !this.s.profile[key]; this.profileChanged(); });
      this.ui.profile.append(chip);
    };
    add("stepFree", this.t.stepFree);
    add("unpaidOnly", this.t.unpaidOnly);
    add("strictHours", this.t.strictHours);
  }

  private profileChanged(): void {
    this.renderProfile();
    this.computeRoute();
    this.announceOnward();
  }

  // ---- Search ----------------------------------------------------------------------

  private positionSearchFilters(): void {
    const { fields, filterRow } = this.ui;
    if (this.s.entry?.key === "ikebukuro" && typeof matchMedia === "function" && matchMedia("(max-width: 720px)").matches) {
      fields.before(filterRow);
    } else {
      fields.after(filterRow);
    }
  }

  private poiName(p: Poi): string {
    if (this.s.entry?.key === "ikebukuro" && this.s.lang === "en" && p.category === "exit" && this.s.loaded) {
      return poiLabel(this.s.loaded.bundle, p, this.s.lang, this.t);
    }
    return pick(p.names, this.s.lang) || p.id;
  }

  private nodeLabel(b: StationBundle, nodeId: string): string {
    return nodeLabel(b, nodeId, this.s.lang, this.t);
  }

  /** The preview, or the station itself when nothing was added to it. */
  private guideSource(): { bundle: StationBundle; router: Router } | null {
    const { loaded, router } = this.s;
    return this.preview ?? (loaded && router ? { bundle: loaded.bundle, router } : null);
  }

  /** The street exit where the preview's walk to a search-only place leaves the station. */
  private previewExit(poi: Poi): Poi | undefined {
    const preview = this.preview;
    if (!preview || !this.s.loaded) return undefined;
    if (!preview.exits.has(poi.id)) {
      const goal = preview.bundle.pois.find(p => p.id === poi.id);
      const exits = this.s.loaded.bundle.pois.filter(p => p.category === "exit" && p.floorId === "street" && p.connectorNodeIds.length);
      const walk = goal?.paid === false && goal.connectorNodeIds.length
        ? preview.router.route(exits.flatMap(p => p.connectorNodeIds), goal.connectorNodeIds, { ...DEFAULT_PROFILE, fare: "unpaid_only" }) : null;
      preview.exits.set(poi.id, walk?.ok ? exits.find(p => p.connectorNodeIds.includes(walk.nodeIds[0]!)) : undefined);
    }
    return preview.exits.get(poi.id);
  }

  /** The guided walk over the preview between the picked ends, when the public record stops short of one of them. */
  private offeredWalk(): { store: Poi; origin: Origin; destination: Poi } | null {
    const { origin, destination } = this.s, preview = this.preview;
    if (!preview || !origin || !destination) return null;
    const drawn = (poi: Poi) => preview.bundle.pois.find(p => p.id === poi.id) ?? poi;
    const ends = [destination, ...(origin.kind === "poi" ? [origin.poi] : [])];
    const store = ends.find(p => drawn(p).connectorNodeIds.join() !== p.connectorNodeIds.join());
    if (!store) return null;
    const from: Origin = origin.kind === "poi" ? { kind: "poi", poi: drawn(origin.poi) } : origin;
    const to = drawn(destination);
    return routeBetween(preview.router, from, to, this.profile()).ok ? { store, origin: from, destination: to } : null;
  }

  private previewOffer(): HTMLElement | null {
    const walk = this.onPreview ? null : this.offeredWalk();
    if (!walk) return null;
    const box = el("div", "actions preview-walk");
    const start = el("button", undefined, this.t.previewWalk(this.poiName(walk.destination)));
    start.addEventListener("click", () => {
      this.previewPoi = walk.store.id;
      this.computeRoute();
      this.renderEndpointNote(this.ui.fromNote, this.originPoi());
      this.renderEndpointNote(this.ui.toNote, this.s.destination);
      if (this.s.route?.ok) this.startGuide();
    });
    box.append(el("p", "guide-provisional-note", this.t.routePreview), start);
    return box;
  }

  /** A picked endpoint that is search-only shows its note (e.g. "as of 2020; current status unknown") under the field. */
  private provisionalExit(poi: Poi | null): Poi | undefined {
    if (!poi || poi.connectorNodeIds.length || (this.onPreview && poi.id === this.previewPoi)) return undefined;
    if (this.s.entry?.key !== "shinjuku") return this.previewExit(poi);
    const exitId = nearestModeledExits[poi.id];
    return this.s.loaded?.bundle.pois.find(p => p.id === exitId);
  }

  /**
   * "新宿髙島屋 14F · 駅の出口まで" or "西武池袋本店 1F · 改札まで（店舗内は案内なし）": the store floor an atlas handoff
   * came from, while the destination is still that exit or gate. The route ends there; the store floor is context
   * only, never a routed endpoint.
   */
  private atlasHandoffText(): string | null {
    const h = this.liveAtlasHandoff();
    if (!h) return null;
    const store = this.atlasHandoffStore(h.handoff);
    if (h.handoff.kind === "gate") return this.s.lang === "ja" ? `${store} · 改札まで（店舗内は案内なし）` : `${store} · To gate only (no in-store directions)`;
    return this.s.lang === "ja" ? `${store} · 駅の出口まで` : `${store} · Station exit only`;
  }

  /** "西武池袋本店 1F", or the store alone when no floor was picked. */
  private atlasHandoffStore(h: AtlasHandoff): string {
    const name = (this.s.lang === "en" ? h.store.en || h.store.ja : h.store.ja || h.store.en).trim();
    return h.level ? `${name} ${h.level}` : name;
  }

  /**
   * The atlas handoff while it still describes the destination: same loaded station, destination still the handed-off
   * POI and, for a gate, that store's official gate re-resolved now (`storeGate`), with its official advice.
   */
  private liveAtlasHandoff(): { handoff: AtlasHandoff; advice: AtlasText | null; gate: Poi | null; name: AtlasText | null } | null {
    const h = this.s.atlasHandoff;
    const d = this.s.destination;
    if (!h || !d || h.poiId !== d.id || h.station !== this.s.loaded) return null;
    if (h.kind === "exit") return { handoff: h, advice: null, gate: null, name: null };
    const live = this.storeGate(h.station, h.storeId, h.poiId);
    if (!live || live.gate !== d) return null;
    return { handoff: h, advice: live.hit.advice, gate: live.gate, name: live.hit.name };
  }

  /**
   * The arrival card's gate-only note (2026-12-16 JST): only once the guide has arrived at the very gate a store's
   * official access page names, on the real graph route that ends on its connector (no synthetic route, preview
   * approach, modeled end or connector stop). It says the guide ends at the gate, keeps the store and floor as
   * context and adds the operator's own onward directions as text; nothing is drawn or measured past the gate.
   */
  private atlasGateArrival(): { context: string; advice: string; name: string | null } | null {
    if (!this.arrived || this.explorer.currentMode !== "guide" || !this.stationReady) return null;
    const h = this.liveAtlasHandoff();
    const route = this.s.route;
    const end = this.s.instructions.at(-1);
    if (!h?.gate || !route?.ok || route.synthetic || route.nodeIds.at(-1) !== h.gate.connectorNodeIds[0]) return null;
    if (end?.kind !== "arrive" || end.modeledEnd || end.connector || this.seibuGuide || this.shopRowApproach) return null;
    const store = this.atlasHandoffStore(h.handoff);
    const ja = this.s.lang === "ja";
    return {
      context: ja ? `${store} · 案内はこの改札まで（店舗内は案内なし）` : `${store} · The guide ends at this gate (no in-store directions)`,
      advice: ja ? `店舗公式の案内：${h.advice!.ja}` : `Store's official directions: ${h.advice!.en}`,
      // English headline: the official gate name just revalidated; Japanese keeps the station's own label.
      name: ja ? null : h.name?.en.trim() || null,
    };
  }

  private renderAtlasHandoff(): void {
    const text = this.atlasHandoffText();
    this.ui.toAtlas.textContent = text ?? "";
    this.ui.toAtlas.hidden = text === null;
  }

  private provisionalNote(): string {
    return this.s.lang === "ja" ? "暫定：最寄りのモデル内出口まで。店舗入口は未確認。" : "Provisional: nearest modeled exit; store entrance unverified.";
  }

  /** Read public limits only at the same exit connector, even in the expanded preview. */
  private publicExit(poi: Poi | null) {
    const loaded = this.s.loaded;
    if (!loaded || poi?.category !== "exit" || poi.connectorNodeIds.length !== 1 ||
      loaded.bundle.station.id !== "ikebukuro" || !loaded.bundle.pois.includes(poi)) return null;
    const id = poi.connectorNodeIds[0];
    const node = loaded.bundle.nodes.find(n => n.id === id);
    if (!node || node.floorId !== poi.floorId) return null;
    // A preview may replace POIs or add doors. Only use public notes at the same public connector.
    const base = loaded.baseBundle;
    const source = base ? base.pois.find(p => p.id === poi.id) : poi;
    if (!source || source.category !== "exit" || source.floorId !== node.floorId ||
      source.connectorNodeIds.length !== 1 || source.connectorNodeIds[0] !== id) return null;
    if (base && !base.nodes.some(n => n.id === id && n.kind === node.kind && n.floorId === node.floorId &&
      n.inOut === node.inOut && n.position.x === node.position.x && n.position.y === node.position.y && n.position.z === node.position.z)) return null;

    return { node, source };
  }

  /** Both the option and the picked field describe the same end of the walk, before any route exists. */
  private exitLimit(poi: Poi | null, which: "from" | "to"): string | null {
    const match = this.publicExit(poi);
    if (!match) return null;
    const { node, source } = match;
    const lang = this.s.lang;
    const start = poiNoteText(source, lang, "origin");
    const modeled = poiNoteText(source, lang, "modeled_end");
    if (modeled && node.kind === "exit" && node.floorId === "street") return which === "to" ? modeled : start;
    if (node.kind !== "stair_end" || node.floorId !== "b1" || node.inOut !== "inside") return null;
    if (which === "to") return poiNoteText(source, lang) ?? (lang === "ja"
      ? "地下1階のここから先は階段です。階段と地上出口は経路に含まれません。"
      : "The stairs start here on B1. The stairs and street exit are not included.");
    if (start) return start;
    const foot = lang === "ja" ? "地下1階の階段下から出発します。階段と地上出口は経路に含まれません。"
      : "Start at the foot of the stairs on B1. The stairs and street exit are not included.";
    return source.id !== "exit-20c" ? foot : foot + (lang === "ja"
      ? "現在の通行可否と利用時間は未確認です。" : " Current access and hours are unconfirmed.");
  }

  private plannerNote(poi: Poi): string | null {
    // The network's B3 stop lacks a matching station-map point. Never present it as a confirmed stop.
    if (this.s.entry?.key === "shinjuku" && poi.id === "poi:elevator:2")
      return this.s.lang === "ja"
        ? "資料上のB3は経路図ではB4と表示されます。構内地図で停止を確認できません。現地の案内をご確認ください。"
        : "Source level B3 appears as B4 on the route map. The station map does not confirm this stop. Check signs on site.";
    return poiNoteText(poi, this.s.lang);
  }

  private renderEndpointNote(box: HTMLParagraphElement, poi: Poi | null): void {
    const note = this.provisionalExit(poi) ? this.provisionalNote()
      : poi && (poi.connectorNodeIds.length === 0 || poi.category === "toilet" || poi.category === "elevator") ? this.plannerNote(poi)
      : this.exitLimit(poi, box === this.ui.fromNote ? "from" : "to");
    // An approximate point says so beside the note: its floor is unverified and the ± radius is not for directions (#463).
    const floor = poi?.approximatePosition ? this.floorLabel(poi) : null;
    const approximate = poi ? this.approximateText(poi) : null;
    const description = poi?.descriptions?.find((d) => d.lang === this.s.lang)?.text;
    const text = [description, floor, note, approximate].filter(Boolean).join(" · ");
    box.textContent = text;
    box.hidden = text === "";
    this.renderApproxArea(box, poi);
  }

  /** #463: the search-only "Approx. area" figure for an S03 approximate gate or transfer picked here; next preview only. */
  private renderApproxArea(box: HTMLElement, poi: Poi | null): void {
    const loaded = this.s.loaded, lang = this.s.lang;
    const area = poi && loaded && this.stationReady && this.explorer?.previewNext && this.ownsPoi(poi) ? approxArea(loaded, poi, lang) : null;
    const key = area ? `${area.id}|${lang}` : "", cur = this.approxAreas.get(box);
    if (cur && area && cur.key === key && cur.loaded === loaded) return;
    cur?.handle.dispose();
    this.approxAreas.delete(box);
    if (!area || !loaded) return;
    const city = this.explorer.surveyCity;
    this.approxAreas.set(box, { key, loaded, handle: mountApproxArea(box, area, lang, city ? () => city() : undefined) });
  }

  /**
   * A shop's printed hours (OD-32): the page's own wording, then the date GT-Eki read it, the may-have-changed
   * label and the official page. Hidden when the page
   * printed nothing (status UNKNOWN) or the reading is older than HOURS_MAX_AGE_DAYS, so an old timetable is
   * never shown as if it were current.
   */
  private hoursBlock(poi: Poi | null): HTMLElement | null {
    const hours = poi?.hours;
    const now = new Date();
    const text = printedHours(hours, now);
    if (!hours || !text) return null;
    const box = el("div", "poi-hours");
    const source = el("a", "hours-source", this.t.hoursSource);
    source.href = hours.sourceUrl;
    source.target = "_blank";
    source.rel = "noopener noreferrer";
    const asOf = el("p", "muted hours-asof", `${this.t.hoursAsOf(hours.retrievedAt)} · `);
    asOf.append(source);
    box.append(el("p", "hours-text", text), asOf);
    // Over HOURS_STALE_DAYS old: still shown, but the card says the reading is old (OD-32).
    if (hoursStale(hours, now)) box.append(el("p", "hours-stale", this.t.hoursStale(HOURS_STALE_DAYS)));
    return box;
  }

  /** The floor label for display; an approximate POI's floor is a label match, not a surveyed floor (#463). */
  private floorLabel(poi: Poi): string | null {
    if (!poi.floorId) return null;
    const label = floorDisplayName(this.s.loaded?.bundle.floors.find((f) => f.id === poi.floorId), this.s.lang);
    return poi.approximatePosition ? this.t.floorUnverified(label) : label;
  }

  /** The search-display line for an approximate position, its ± radius rounded up to a whole metre (#463). */
  private approximateText(poi: Poi): string | null {
    return poi.approximatePosition ? this.t.approximatePosition(Math.ceil(poi.approximatePosition.uncertaintyM)) : null;
  }

  private originLabel(): string {
    const o = this.s.origin;
    if (!o) return "";
    return o.kind === "poi" ? this.poiName(o.poi) : o.label;
  }

  /** The destination field and route-card title: the store, or "store — brand（floor）" after a tenant pick. */
  private destinationLabel(): string {
    const d = this.s.destination;
    if (!d) return this.s.onward ? `${this.onwardName(this.s.onward)} · ${this.stationName(this.s.onward.station)}` : "";
    const tenant = this.s.destinationTenant;
    return tenant ? tenantDestinationTitle(this.poiName(d), tenantLabel(tenant, this.s.lang), this.s.lang, this.t) : this.poiName(d);
  }

  private stationName(entry: StationEntry): string {
    return shortStationLabel(entry.label, this.s.lang);
  }

  private parcoMainName(): string {
    return this.s.lang === "en" ? "Ikebukuro PARCO Main Building" : "池袋パルコ 本館";
  }

  private onwardName({ station, poi, tenant }: Onward): string {
    if (tenant) return tenantDestinationTitle(this.poiName(poi), tenantLabel(tenant, this.s.lang), this.s.lang, this.t);
    return station.key === "ikebukuro" && poi.id === "shop-ikb-parco" ? this.parcoMainName() : this.poiName(poi);
  }

  /** A tenant of the loaded bundle by id (the result list may outlive a station switch). */
  private findTenant(id: string): Tenant | null {
    return this.s.loaded?.bundle.tenants?.find((t) => t.id === id) ?? null;
  }

  // A building query must open the main store itself, never a tenant or the separate P’PARCO.
  private directoryHits(key: string, search: SearchIndex, q: string, categories?: Poi["category"][]) {
    const main = key === "ikebukuro" && isParcoMain(q);
    return search.search(main ? "池袋パルコ" : q, { limit: Infinity, lang: this.s.lang, categories })
      .filter(hit => main ? hit.poi.id === "shop-ikb-parco" : hit.tenant);
  }

  private loadOtherDirectories(): void {
    for (const entry of this.s.entries) {
      if (entry.synthetic || entry.key === this.s.entry?.key || this.directories.has(entry.key)) continue;
      this.directories.set(entry.key, null);
      void entry.loadDirectory().then((bundle) => {
        const search = createSearchIndex(bundle);
        this.directories.set(entry.key, { bundle, search });
        const q = this.ui.toInput.value.trim();
        if (this.s.filter === "barrier_free") return;
        const categories = this.s.filter ? [this.s.filter] : undefined;
        if (document.activeElement !== this.ui.toInput || !this.combo.to.open || !q || entry.key === this.s.entry?.key ||
          !this.directoryHits(entry.key, search, q, categories).length) return;
        const previous = this.ui.toResults.querySelectorAll<HTMLElement>('[role="option"]')[this.combo.to.active];
        const poiId = previous?.dataset.poi;
        const station = previous?.dataset.station ?? this.s.entry?.key;
        this.renderResults("to");
        const rows = [...this.ui.toResults.querySelectorAll<HTMLElement>('[role="option"]')];
        const active = poiId ? rows.findIndex((row) => row.dataset.poi === poiId &&
          (row.dataset.station ?? this.s.entry?.key) === station) : -1;
        this.setCombo("to", { ...this.combo.to, active });
      }).catch(() => { /* An unavailable directory is silently skipped for this app session. */ });
    }
  }

  private renderResults(which: "from" | "to"): void {
    const input = which === "from" ? this.ui.fromInput : this.ui.toInput;
    const box = which === "from" ? this.ui.fromResults : this.ui.toResults;
    this.closeResults(which);
    if (!this.s.search || !this.s.loaded) return;
    const q = input.value.trim();
    const barrierFree = this.s.filter === "barrier_free";
    const category = this.s.filter === "barrier_free" ? null : this.s.filter;
    const categories = category ? [category] : undefined;
    // The field can show a localized or decorated label that is not indexed.
    const onward = which === "to" && !this.editingSearch.to ? this.s.onward : null;
    const picked = this.editingSearch[which] ? null
      : which === "to" ? this.s.destination ?? onward?.poi ?? null : this.s.origin?.kind === "poi" ? this.s.origin.poi : null;
    const tenant = which === "to" ? onward?.tenant ?? this.s.destinationTenant : null;
    const pickedHit: (SearchHit & { station?: StationEntry; directory?: StationBundle }) | null = picked ? {
      ...(onward ? { station: onward.station, directory: onward.directory } : {}),
      poi: picked, score: 0, matched: "", routable: picked.connectorNodeIds.length > 0,
      tenant: tenant ? { id: tenant.id, ...tenantLabel(tenant, this.s.lang) } : undefined,
    } : null;
    const nearby = barrierFree ? barrierFreeResults(this.s.loaded.bundle, this.s.search, this.s.router, this.s.origin, picked ? "" : q, this.s.lang, this.profile())
      .filter((hit) => !picked || hit.poi === picked) : null;
    const groups = q || barrierFree ? null : emptySuggestions(this.s.loaded.bundle.pois, which, {
      filter: category, recentIds: readRecent(safeStorage(), this.s.entry!.key),
      limit: this.s.openNow ? this.s.loaded.bundle.pois.length : undefined,
    });
    const groupHeaders = new Map<number, string>();
    let suggestionIndex = 0;
    for (const group of groups ?? []) {
      groupHeaders.set(suggestionIndex, group.key === "recent"
        ? this.t.suggestRecent
        : which === "from" ? this.t.suggestPopularFrom : this.t.suggestPopularTo);
      suggestionIndex += group.pois.length;
    }
    const parcoMain = this.s.entry?.key === "ikebukuro" && isParcoMain(q);
    let hits: (SearchHit & { station?: StationEntry; directory?: StationBundle })[] = nearby ?? (pickedHit
      ? (category && category !== pickedHit.poi.category ? [] : [pickedHit]) : q
      // Open now filters after ranking, so it ranks every candidate: a closed shop must not use up the list (#724 review).
      ? this.s.search.search(parcoMain ? "池袋パルコ" : q, { limit: this.s.openNow ? this.s.loaded.bundle.pois.length : 8, lang: this.s.lang, categories })
      : (groups ?? []).flatMap((group) => group.pois.map((poi) => ({ poi, score: 0, matched: "", routable: true }))));
    if (parcoMain && !pickedHit && !barrierFree) hits = hits.filter(h => h.poi.id === "shop-ikb-parco");
    // Generic lift searches from a platform should not start with a lift on another level.
    const origin = this.s.origin;
    if (which === "to" && q && !barrierFree && !pickedHit && origin?.kind === "poi" && origin.poi.category === "platform"
        && origin.poi.floorId && hits[0]?.poi.category === "elevator") {
      const floor = origin.poi.floorId;
      const nodes = this.s.loaded.bundle.nodes;
      const serves = (h: SearchHit) => h.poi.category === "elevator" &&
        h.poi.connectorNodeIds.some(id => nodes.some(n => n.id === id && n.floorId === floor));
      // Prefer the platform stop only among equally ranked lifts. A specific stop name wins.
      const first = hits[0]!;
      const best = hits.findIndex(h => h.score === first.score && serves(h));
      if (best > 0) hits.unshift(...hits.splice(best, 1));
    }
    hits = hits.map(h => this.provisionalExit(h.poi) ? { ...h, routable: true } : h);
    const statuses = new Map<string, ReturnType<typeof openNow>>();
    const now = new Date();
    // Closed shops are dropped while Open now is on; the other-category count below drops them too.
    const notClosed = (h: SearchHit) => !this.s.openNow || h.poi.category !== "shop" || openNow(h.poi.hours, now) !== "closed";
    if (this.s.openNow && !barrierFree) {
      for (const h of hits) if (h.poi.category === "shop") statuses.set(h.poi.id, openNow(h.poi.hours, now));
      hits = hits.filter((h) => statuses.get(h.poi.id) !== "closed");
      const shops = hits.filter((h) => h.poi.category === "shop")
        .sort((a, b) => Number(statuses.get(a.poi.id) === "unknown") - Number(statuses.get(b.poi.id) === "unknown"));
      let shopIndex = 0;
      hits = hits.map((h) => h.poi.category === "shop" ? shops[shopIndex++]! : h).slice(0, 8);
      // Rebuild suggestion headings after filtering/reordering, so they still describe their rows.
      groupHeaders.clear();
      let previous: string | undefined;
      hits.forEach((h, i) => {
        const group = groups?.find((g) => g.pois.some((p) => p.id === h.poi.id));
        const title = group && (group.key === "recent" ? this.t.suggestRecent
          : which === "from" ? this.t.suggestPopularFrom : this.t.suggestPopularTo);
        if (title && title !== previous) groupHeaders.set(i, title);
        previous = title;
      });
    }
    if (which === "to" && q && !pickedHit && !barrierFree) {
      for (const entry of this.s.entries) {
        if (entry.synthetic || entry.key === this.s.entry?.key) continue;
        const directory = this.directories.get(entry.key);
        if (!directory) continue;
        // Same Open now rule as the local rows: closed shops dropped, open before unknown, then the first three.
        const unknownLast = (hit: SearchHit) => Number(this.s.openNow && hit.poi.category === "shop" && openNow(hit.poi.hours, now) === "unknown");
        const brands = this.directoryHits(entry.key, directory.search, q, categories)
          .filter(notClosed)
          .sort((x, y) => unknownLast(x) - unknownLast(y)).slice(0, 3);
        if (!brands.length) continue;
        groupHeaders.set(hits.length, this.t.otherStationHeader(entry.label));
        hits.push(...brands.map((hit) => ({ ...hit, station: entry, directory: directory.bundle })));
      }
    }
    this.ui.live.announce(searchLiveMessage(this.t, hits.length));
    if (hits.length === 0) {
      // Nothing in the filtered category: say how many the other categories have, and offer to drop the filter.
      const elsewhere = q && this.s.filter
        ? pickedHit ? Number(notClosed(pickedHit))
          : this.s.search.search(q, { limit: this.s.openNow ? this.s.loaded.bundle.pois.length : 8, lang: this.s.lang }).filter(notClosed).slice(0, 8).length
        : 0;
      const none = el("div", "result empty", this.t.noResults);
      if (elsewhere > 0) {
        none.setAttribute("role", "presentation");
        const label = this.t.otherCategoryHits(elsewhere === 8 ? "8+" : String(elsewhere));
        const all = el("button", "result other-categories", label);
        applyAria(all, optionAria(COMBO_CLOSED, box.id, 0, label));
        all.addEventListener("mousedown", (e) => e.preventDefault());
        all.addEventListener("click", () => {
          this.s.filter = null;
          this.ui.categoryFilter.value = "";
          this.renderResults(which);
        });
        box.append(none, all);
      } else {
        none.setAttribute("role", "option");
        none.setAttribute("aria-disabled", "true");
        box.append(none);
      }
      this.mascotSay({ kind: "search_empty" }, box);
      this.setCombo(which, { open: true, count: elsewhere > 0 ? 1 : 0, active: -1 });
      return;
    }
    const severalStations = hits.some((h) => h.station);
    hits.forEach((h, i) => {
      const groupHeader = groupHeaders.get(i);
      if (groupHeader) {
        const header = el("div", "result-group", groupHeader);
        header.setAttribute("role", "presentation");
        header.setAttribute("aria-hidden", "true");
        box.append(header);
      }
      const b = el("button", `result cat-${h.poi.category}${h.routable ? "" : " disabled"}`);
      b.dataset.poi = h.poi.id;
      if (h.station) {
        b.dataset.station = h.station.key;
        b.classList.add("other-station");
      }
      const dot = el("span", "dot");
      dot.setAttribute("aria-hidden", "true");
      // All three M25 signs match “Marunouchi”. Keep the printed Japanese and
      // distinguish them with their indexed English names, even for a line-only search.
      const m25 = this.s.lang === "en" && this.s.entry?.key === "ikebukuro" && !h.station &&
        !h.routable && h.poi.category === "ticket_gate" && h.poi.aliases?.some(a => a.text === "M25")
        ? h.poi.aliases.find(a => a.lang === "en" && /^Marunouchi Line Central Passage (East|Central|West) Gate$/.test(a.text))?.text
        : undefined;
      const building = (parcoMain || h.station?.key === "ikebukuro") && h.poi.id === "shop-ikb-parco" && !h.tenant
        ? this.parcoMainName() : null;
      const name = el("span", "result-name", m25 ? "M25 · " + m25 : building ?? this.poiName(h.poi));
      const meta = el("span", "result-meta");
      const floor = this.floorLabel(h.poi);
      const searchOnly = isUnlocatedShop(h.poi) ? this.t.shopSearchOnly : this.t.searchOnly;
      // A brand from the store's own directory (#419) replaces the store floor: the printed floor is the useful one.
      const description = h.poi.descriptions?.find((d) => d.lang === this.s.lang)?.text;
      const tags = h.tenant
        ? tenantResultTags(h, this.s.lang, this.t)
        : m25 ? [this.poiName(h.poi), ...(floor ? [floor] : [])]
        : [floor, h.matched && h.matched !== name.textContent && h.matched !== description ? `“${h.matched}”` : null].filter(Boolean) as string[];
      const distance = nearby?.[i];
      if (distance) {
        if (!floor) {
          const floorIds = new Set(this.s.loaded!.bundle.nodes.filter((n) => h.poi.connectorNodeIds.includes(n.id)).map((n) => n.floorId));
          tags.unshift([...floorIds].map((id) => floorDisplayName(this.s.loaded!.bundle.floors.find((f) => f.id === id), this.s.lang)).join(" / ") || this.t.floorUnknown);
        }
        tags.push(distance.distanceM === null ? this.t.distanceUnknown : distance.distanceKind === "route"
          ? this.t.routeDistance(Math.round(distance.distanceM)) : this.t.straightDistance(Math.round(distance.distanceM)));
        if (distance.connectsToGate) tags.push(this.t.connectsToGate);
      }
      if (this.s.openNow && h.poi.category === "shop")
        tags.push((statuses.get(h.poi.id) ?? openNow(h.poi.hours, now)) === "open" ? this.t.openNowOpen : this.t.hoursUnknown);
      if (!h.routable) tags.push(searchOnly);
      meta.textContent = tags.join(" · ");
      // The directory is unverified: say since when it was checked, as a second line.
      const checkedDate = h.tenant ? tenantCheckedDate((h.directory ?? this.s.loaded?.bundle)?.tenants, h.tenant.id) : null;
      const asOf = h.tenant && checkedDate ? this.t.tenantAsOf(checkedDate) : null;
      const stationName = severalStations ? this.stationName(h.station ?? this.s.entry!) : null;
      // The query matched another printed name of the brand: say which, with its floor, before the building.
      const match = h.tenant && h.matched && h.matched !== h.tenant.name
        ? `${h.matched} · ${printedFloor(h.tenant.floorLabel, this.s.lang, this.t)}` : null;
      b.append(dot);
      if (stationName) b.append(el("span", "result-station", stationName));
      if (match) b.append(el("span", "result-match", match));
      b.append(name, meta);
      if (description) b.append(el("span", "result-note", description));
      if (asOf) b.append(el("span", "result-asof", asOf));
      // A search-only POI's note (e.g. a 2020 status word in the copied name) is shown beside it, not only in routes.
      // A routable store whose route ends at a station gate says so, and carries its note too (#213).
      const arrival = h.routable ? arrivalPrecision(h.poi) : null;
      const note = this.provisionalExit(h.poi) ? this.provisionalNote()
        : h.routable && !arrival && h.poi.category !== "toilet" && h.poi.category !== "elevator" ? this.exitLimit(h.poi, which) : this.plannerNote(h.poi);
      const tie = arrival ? this.t.merchant.precision[arrival]
        : !h.routable && h.poi.category === "shop" ? this.t.merchant.precision.unverified : null;
      if (tie) b.append(el("span", "result-note", tie));
      if (note) b.append(el("span", "result-note", note));
      // An approximate point is search display only: show the ± radius and that it is not used for directions (#463).
      const approximate = this.approximateText(h.poi);
      if (approximate) b.append(el("span", "result-approx", approximate));
      // The accessible name carries the visible tags, the as-of line, the tie label, the note and the approximate warning.
      applyAria(b, optionAria(COMBO_CLOSED, box.id, i, [...(h.station ? [this.t.otherStationHeader(h.station.label)] : stationName ? [stationName] : []), ...(match ? [match] : []), name.textContent, ...(description ? [description] : []), ...tags, ...(asOf ? [asOf] : []), ...(tie ? [tie] : []), ...(note ? [note] : []), ...(approximate ? [approximate] : [])].join(", ")));
      b.addEventListener("mousedown", (e) => e.preventDefault());
      b.addEventListener("click", async () => {
        this.closeResults(which);
        input.blur();
        if (h.station) {
          // The untouched cold-open sample is not the visitor's departure: nothing is lost by leaving it.
          if (this.s.origin && this.s.origin !== this.coldOpenSampleOrigin) {
            this.setOnward({ station: h.station, directory: h.directory!, poi: h.poi,
              tenant: h.directory!.tenants?.find((x) => x.id === h.tenant?.id) ?? null });
          } else await this.openOtherStation(h.station, h.poi.id, h.tenant?.id, this.s.tripBack);
          return;
        }
        const key = this.s.entry?.key;
        if (key) writeRecent(safeStorage(), key, pushRecent(readRecent(safeStorage(), key), h.poi.id));
        // Only this unlocated Metro gate has a checked western approach.
        // Open the sign and question, leaving the passage walk an explicit choice.
        if (which === "to" && !h.routable && h.poi.id === "metro-m-central-west-gate" &&
            this.ownsPoi(h.poi) && this.directoryFromSearch("M25")) return;
        // A brand is not a destination of its own: the store carries the route (#419).
        if (which === "from") this.setOrigin({ kind: "poi", poi: h.poi });
        else this.setDestination(h.poi, h.tenant ? this.findTenant(h.tenant.id) : null);
      });
      box.append(b);
    });
    // The examples name other categories, so they are left out under a category filter.
    if (!q && !this.s.filter) {
      const examples = exampleQueries(this.s.loaded.bundle.pois, this.s.lang, this.t.toiletWord);
      if (examples.length) {
        const hint = el("div", "result-hint", this.t.suggestTry(examples.join(this.s.lang === "ja" ? "、" : ", ")));
        hint.setAttribute("role", "presentation");
        box.append(hint);
      }
    }
    this.setCombo(which, { open: true, count: hits.length, active: -1 });
  }

  /** Close one results list (focus is left alone). */
  private closeResults(which: "from" | "to"): void {
    this.setCombo(which, COMBO_CLOSED);
  }

  /**
   * The one place the popup and its ARIA state are kept in step: store the state, drop the options of a
   * closed list (`.results:empty` hides the box), set the listbox role and the input's
   * aria-expanded / aria-activedescendant, and mark the active option. Visible popup <=> aria-expanded.
   */
  private setCombo(which: "from" | "to", st: ComboState): void {
    const state = normalizeCombo(st);
    this.combo[which] = state;
    const input = which === "from" ? this.ui.fromInput : this.ui.toInput;
    const box = which === "from" ? this.ui.fromResults : this.ui.toResults;
    if (!state.open) {
      // Every close (Escape included) frees the mascot first, so a search_empty line never outlives its list.
      this.releaseMascot(box);
      box.replaceChildren();
    }
    const role = listboxRole(state);
    if (role) box.setAttribute("role", role);
    else box.removeAttribute("role");
    applyAria(input, inputAria(state, box.id));
    box.querySelectorAll('[role="option"]').forEach((o, i) => o.setAttribute("aria-selected", String(i === state.active)));
    if (state.active >= 0) {
      const opt = box.querySelectorAll<HTMLElement>('[role="option"]')[state.active];
      if (opt && typeof opt.scrollIntoView === "function") opt.scrollIntoView({ block: "nearest" });
    }
    this.syncPanelMascot();
  }

  /**
   * The mascot's two panel states. start_hint (dog, under the fields) shows while the station is ready with no
   * destination, no route and no results list open; the first-run card shares that gate. The mascot never
   * displaces another line. scene_fallback is only re-said here so it follows the language.
   */
  /** Set once the first-run card is closed or used; covers a session where storage cannot keep the flag. */
  private firstRunDismissed = false;

  private syncPanelMascot(): void {
    const m = this.ui.mascot;
    const want = this.stationReady && !this.s.destination && !this.s.onward && !this.s.route && !this.combo.from.open && !this.combo.to.open;
    const pair = this.s.loaded ? demoPair(this.s.loaded.key, this.s.loaded.bundle.pois) : null;
    this.ui.firstRun.hidden = !(want && !this.firstRunDismissed && shouldShowFirstRun(safeStorage()));
    this.ui.firstRunTry.hidden = !pair;
    const key = m.info().lineKey;
    if (key === "scene_fallback") { this.mascotSay({ kind: "scene_fallback" }, this.ui.panel); return; }
    if (want && (key === null || key === "start_hint")) {
      this.mascotSay({ kind: "start_hint" }, this.ui.panel, this.ui.spawnChips);
    } else if (!want && key === "start_hint") {
      m.clear();
      m.setResident(false);
    }
  }

  /** Endpoints must come from the station that is loaded now (a stale result list may still be clickable). */
  private ownsPoi(p: Poi): boolean {
    return this.stationReady && (this.s.loaded?.bundle.pois.includes(p) ?? false);
  }

  private setOrigin(o: Origin): void {
    if (!this.stationReady) return;
    if (o.kind === "poi" && !this.ownsPoi(o.poi)) return;
    if (o.kind === "node" && !this.s.loaded?.bundle.nodes.some((n) => n.id === o.nodeId)) return;
    this.s.origin = o;
    // An explicit choice replaces the sample (the cold-open seeding records its own origin after this call).
    if (o !== this.coldOpenSampleOrigin) this.coldOpenSampleOrigin = null;
    this.refreshAll();
    this.updateUrl();
    this.announceOnward();
  }

  /** Keep the departure and show the other station's destination beside it; only the card's button leaves. */
  private setOnward(onward: Onward): void {
    this.firstRunDismissed = true;
    markFirstRunDone(safeStorage());
    this.coldOpenSampleDestination = null;
    this.s.destination = null;
    this.previewPoi = null;
    this.s.destinationTenant = null;
    this.s.atlasHandoff = null;
    this.s.onward = onward;
    this.refreshAll();
    this.updateUrl();
    this.announceOnward();
  }

  private onwardTrip() {
    const { onward, origin, entry, lang, profile } = this.s;
    if (!onward || !origin || !entry) return null;
    // "Outside gates only" refuses a start inside the gates here too, so no signs into JR are given.
    const fareConflict = profile.unpaidOnly && origin.kind === "poi" && origin.poi.paid === true
      ? noPathView(this.t, { kind: "endpoint", ends: [{ end: "origin", paid: true }] })!.text : null;
    return onwardTrip(
      { station: entry.key, stationName: this.stationName(entry), name: this.originLabel(),
        originId: origin.kind === "poi" && !origin.atPreviewEntrance ? origin.poi.id : null },
      { station: onward.station.key, stationName: this.stationName(onward.station), name: this.onwardName(onward) }, lang, fareConflict);
  }

  private announceOnward(): void {
    const trip = this.onwardTrip();
    if (trip) this.ui.live.announce(joinLive([trip.title, trip.from, trip.to, trip.fareConflict ?? "", ...trip.steps, trip.limit], this.t));
  }

  private onwardCard(): HTMLElement | null {
    const trip = this.onwardTrip();
    const { onward, origin, entry } = this.s;
    if (!trip || !onward || !origin || !entry) return null;
    const card = el("div", "card onward");
    card.append(el("h2", undefined, trip.title), el("p", "onward-end", trip.from), el("p", "onward-end", trip.to),
      ...(trip.fareConflict ? [el("p", "direction-step", trip.fareConflict)] : []),
      ...trip.steps.map((step) => el("p", "direction-step", step)), el("p", "direction-limit", trip.limit));
    const actions = el("div", "actions");
    const open = el("button", undefined, this.t.showOtherStation(this.stationName(onward.station)));
    open.addEventListener("click", () =>
      void this.openOtherStation(onward.station, onward.poi.id, onward.tenant?.id, { station: entry, origin, onward }));
    actions.append(open);
    if (trip.fareConflict) {
      const relax = el("button", "chip accent", this.t.noPath.relax(this.t.unpaidOnly));
      relax.addEventListener("click", () => { this.s.profile.unpaidOnly = false; this.profileChanged(); });
      actions.append(relax);
    }
    card.append(actions);
    return card;
  }

  /** Open another station at a destination. `back` keeps the way back, also while it loads or if it fails to. */
  private async openOtherStation(station: StationEntry, poiId: string, tenantId: string | undefined, back: TripBack | null): Promise<void> {
    const opening = this.openStation(station, null, poiId);
    this.s.tripBack = back;
    this.renderOnwardControls();
    await opening;
    const destination = this.s.destination;
    if (this.s.entry?.key === station.key && destination?.id === poiId && tenantId)
      this.setDestination(destination, this.findTenant(tenantId));
  }

  /** Reopen the departure's station with the departure and the onward destination as they were. */
  private async returnToDeparture(back: TripBack): Promise<void> {
    const opening = this.openStation(back.station);
    const generation = this.openGeneration;
    this.s.tripBack = back;
    this.renderOnwardControls();
    await opening;
    if (generation !== this.openGeneration || !this.stationReady) return;
    this.s.tripBack = null;
    this.s.onward = back.onward;
    const o = back.origin;
    // The reloaded bundle has its own objects: find the same place in it.
    const poi = o.kind === "poi" ? this.s.loaded!.bundle.pois.find((p) => p.id === o.poi.id) : undefined;
    this.setOrigin(o.kind === "poi" && poi ? { ...o, poi } : o);
  }

  /** The planner parts that follow the onward destination and the way back. */
  private renderOnwardControls(): void {
    this.updatePanelCollapse();
    // Another station's place cannot be a start here.
    this.ui.swap.disabled = this.s.onward !== null;
    const back = this.s.tripBack;
    this.ui.tripBack.hidden = !back;
    this.ui.tripBack.replaceChildren();
    if (!back) return;
    const o = back.origin;
    const button = el("button", undefined, this.t.backToDeparture(this.stationName(back.station), o.kind === "poi" ? this.poiName(o.poi) : o.label));
    button.addEventListener("click", () => void this.returnToDeparture(back));
    this.ui.tripBack.append(button);
  }

  private gateLeg: { origin: Origin; onward: Poi } | null = null;

  private beyondGate(): Poi | null {
    return this.gateLeg && this.s.origin === this.gateLeg.origin && this.s.destination?.id === "poi:gate:1"
      ? this.gateLeg.onward : null;
  }

  /** `tenant` is set only when the destination was picked through a store's brand directory (#419). */
  private setDestination(p: Poi, tenant: Tenant | null = null, auto = false, gateLeg: App["gateLeg"] = null): void {
    if (!this.ownsPoi(p)) return;
    if (!auto) {
      this.firstRunDismissed = true;
      markFirstRunDone(safeStorage());
      this.coldOpenSampleDestination = null;
    }
    this.gateLeg = gateLeg;
    this.s.destination = p;
    this.s.onward = null;
    this.previewPoi = null;
    this.s.destinationTenant = tenant;
    // A different destination ends the atlas handoff's store context; the same exit picked again keeps it.
    if (this.s.atlasHandoff?.poiId !== p.id) this.s.atlasHandoff = null;
    this.refreshAll();
    this.updateUrl();
  }

  private swap(): void {
    const o = this.s.origin;
    const d = this.s.destination;
    this.s.destination = o?.kind === "poi" ? o.poi : null;
    this.coldOpenSampleDestination = null;
    // The previous destination's brand, and store floor, do not describe the new one.
    this.s.destinationTenant = null;
    this.s.atlasHandoff = null;
    this.s.origin = d ? { kind: "poi", poi: d } : null;
    this.refreshAll();
    this.updateUrl();
  }

  /** The origin as a POI a reversed route can end at: a POI origin, or a graph-node origin that is a POI's connector. */
  private originPoi(): Poi | null {
    const o = this.s.origin;
    if (!o) return null;
    return o.kind === "poi" ? o.poi : (this.s.loaded?.bundle.pois.find((p) => p.connectorNodeIds.includes(o.nodeId)) ?? null);
  }

  /** After arrival: back to the overview with origin and destination swapped and the route recomputed. */
  private reverseRoute(): void {
    const from = this.originPoi();
    const to = this.s.destination;
    if (!from || !to) return;
    this.leaveGuide();
    this.s.origin = { kind: "poi", poi: to };
    this.s.destination = from;
    this.coldOpenSampleDestination = null;
    this.s.destinationTenant = null;
    this.s.atlasHandoff = null;
    this.refreshAll();
    this.updateUrl();
  }

  /** After arrival: back to the overview with the destination search focused (its text selected, so typing replaces it). */
  private searchAgain(): void {
    this.leaveGuide();
    this.ui.toInput.focus();
    this.ui.toInput.select();
  }

  private leaveGuide(): void {
    this.explorer.stopGuide();
    this.explorer.frameAll();
  }

  /** Nearest graph node to the avatar (on the avatar's level band). Virtual, never GPS. */
  private originFromAvatar(): void {
    // The avatar belongs to the scene: until the new station's scene is up it still stands in the old one.
    const b = this.stationReady ? this.s.loaded?.bundle : undefined;
    if (!b) return;
    const a = this.explorer.avatarEnu;
    // Preview geometry is not joined to the public record: starting on one of its nodes would find no route (#2255).
    const usable = new Set((this.s.loaded?.baseBundle ?? b).edges.filter((e) => this.s.router?.isTraversable(e, DEFAULT_PROFILE)).flatMap((e) => [e.from, e.to]));
    let best: { id: string; d: number } | null = null;
    let place: { poi: Poi; d: number } | null = null;
    for (const n of b.nodes) {
      const z = n.position.z ?? n.renderZ ?? b.floors.find((f) => f.id === n.floorId)?.renderElevationM ?? 0;
      if (Math.abs(z - a.z) > 2.5) continue;
      const d = Math.hypot(n.position.x - a.x, n.position.y - a.y);
      if (d >= 25) continue;
      if (usable.has(n.id)) {
        if (!best || d < best.d) best = { id: n.id, d };
      } else if (this.preview && !best && (!place || d < place.d)) {
        // At a preview entrance far from the station, pick the public POI. Only its marked walk uses this node.
        const drawn = this.preview.bundle.pois.find(p => p.connectorNodeIds.includes(n.id));
        const poi = drawn && b.pois.find(p => p.id === drawn.id && p.connectorNodeIds.some(id => usable.has(id)));
        if (poi) place = { poi, d };
      }
    }
    if (best) this.setOrigin({ kind: "node", nodeId: best.id, label: `${this.t.avatarHere} → ${this.nodeLabel(b, best.id)}` });
    else if (place) {
      this.previewPoi = null;
      this.setOrigin({ kind: "poi", poi: place.poi, atPreviewEntrance: true });
    }
  }

  private updateUrl(): void {
    const p = new URLSearchParams(location.search);
    if (p.get("station") !== this.s.entry?.key || this.s.origin || this.s.destination) p.delete("jump");
    if (p.get("station") !== this.s.entry?.key) { p.delete("view"); p.delete("pick"); }
    if (this.s.entry) p.set("station", this.s.entry.key);
    if (!this.coldOpen && this.s.origin?.kind === "poi" && !this.s.origin.atPreviewEntrance) p.set("from", this.s.origin.poi.id); else p.delete("from");
    if (!this.coldOpen && this.s.destination) p.set("to", this.s.destination.id); else p.delete("to");
    const onward = this.beyondGate();
    if (onward) p.set("beyondGate", onward.id); else p.delete("beyondGate");
    history.replaceState(null, "", `${location.pathname}?${p.toString()}${rallyFragment()}`);
  }

  // ---- Routing ---------------------------------------------------------------------

  private profile(): RouteProfile {
    // Station-local time: both supported stations are in Asia/Tokyo.
    const tokyo = stationClock(new Date(), STATION_TIME_ZONE);
    return {
      fare: this.s.profile.unpaidOnly ? "unpaid_only" : "ticketed",
      stepFree: this.s.profile.stepFree,
      hours: this.s.profile.strictHours ? "require_known" : "warn_unknown",
      at: { weekday: tokyo.weekday, minutes: tokyo.minutes },
      today: tokyo.date,
      timeZone: STATION_TIME_ZONE,
    };
  }

  /** The record ties a building to its nearest exit, so that pair fails as "same place" though the preview walks it. */
  private previewBeyondNote(): string | undefined {
    const r = this.s.route;
    return r && !r.ok && r.reason === "start_equals_goal" && this.offeredWalk() && !this.onPreview ? this.t.previewBeyondData : undefined;
  }

  private previewOriginNote(): string | undefined {
    const o = this.s.origin;
    if (this.onPreview || o?.kind !== "poi" || !o.atPreviewEntrance) return;
    const exit = this.s.loaded?.bundle.pois.find(p => p.category === "exit" && p.connectorNodeIds.some(id => o.poi.connectorNodeIds.includes(id)));
    return exit && this.t.previewOriginAt(this.poiName(exit));
  }

  /** Signs to start with when the picked pair has no route because the destination is search only. */
  private firstDirection() {
    const { origin: o, route: r, destination, entry, lang } = this.s;
    if (!r || r.ok || r.reason !== "unknown_goal" || o?.kind !== "poi" || o.atPreviewEntrance) return null;
    return firstDirection(entry?.key, o.poi.id, destination?.id, lang);
  }

  private southThrough: ReturnType<typeof import("../grand/southWalk.ts").southWalk> | null = null;
  /** Last published walk position in ENU, for detecting a deliberate step through an open train door. */
  private railDoorPrev: { x: number; y: number; z: number } | null = null;
  private readonly southBoard = el("button", "primary south-board");
  /** Whether the HUD on screen is the hall's. */
  private southHud = false;
  private southTrack(id = this.s.destination?.id) {
    return id === "poi:jreast-platform:14" ? 14 : id === "poi:jreast-platform:15" ? 15 : null;
  }

  private async loadSouthWalk(button: HTMLButtonElement) {
    button.disabled = true;
    const mod = await import("../grand/southWalk.ts").catch(() => null);
    if (!mod) {
      button.disabled = false;
      if (button.isConnected) this.toast(this.s.lang === "ja" ? "3D経路を読み込めません。再読み込みしてください。" : "Could not load the 3D walk. Refresh the page.", 5000);
    }
    return mod;
  }

  // A continuous rehearsal is a separate option even where we have no verified onward directions.
  private offerSouthWalk(card: HTMLElement, b: StationBundle) {
    const { origin, destination, lang, profile } = this.s;
    const no = this.southTrack();
    if (origin?.kind !== "poi" || origin.atPreviewEntrance || origin.poi.id !== OEDO_PLATFORM ||
      !destination || (destination.id !== "poi:jreast-gate:7" && !no) || profile.stepFree || profile.unpaidOnly ||
      !stationCrossing(this.s.loaded!.key, b)) return;
    const through = el("button", "primary south-through", lang === "ja"
      ? `大江戸線ホームから${no ? "山手線"+no+"番線" : "JR南改札"}まで通しで歩く（3Dイメージ）`
      : `Walk from the Oedo platform to ${no ? "Yamanote platform "+no : "JR South Gate"} (3D preview)`);
    through.addEventListener("click", async () => {
      const mod = await this.loadSouthWalk(through);
      if (!mod || !through.isConnected || origin !== this.s.origin || destination !== this.s.destination) return;
      this.computeRoute(false, mod.southWalk);
      if (this.southThrough) this.startGuide();
    });
    card.append(el("p", "direction-limit", lang === "ja"
      ? "B1改札から先は想定経路です。現地の道案内には使えません。"
      : "The connection beyond the B1 gates is illustrative. Do not use it for navigation."), through);
  }

  /** Join a guide ending at Gate 1 to the south walk by the public passage between them. Returns the walk's entry, m. */
  private extendSouth(southWalk: typeof import("../grand/southWalk.ts").southWalk, step: number): number | null {
    const { loaded, router, lang, polyline, instructions, route: leg } = this.s;
    const gate = loaded && stationCrossing(loaded.key, loaded.bundle)?.node;
    const start = leg?.ok ? leg.nodeIds.at(-1) : gate;
    if (!gate || !start || !router) return null;
    const { bundle } = loaded;
    const route = router.route([start], [SOUTH_PASSAGE], this.profile());
    if (!route.ok) return null;
    const nav = PRIVATE_BUILD ? null : this.explorer.navmeshRoutePaths();
    polyline.push(...routePolyline(bundle, route, this.explorer.connectorRoutePaths(), nav?.edges, nav?.joins)
      .slice(1).map(p => ({ ...p, stepIndex: p.stepIndex + step })));
    const entry = polylineLengthM(polyline);
    const walk = southWalk(step + route.steps.length, lang === "ja");
    polyline.push(...walk.points);
    instructions.splice(-1, 1, ...describeRoute(bundle, route, lang).filter(i => i.kind !== "start" && i.kind !== "arrive")
      .map(i => ({ ...i, stepIndexes: i.stepIndexes.map(n => n + step) })), ...walk.instructions);
    this.southThrough = walk;
    this.onPreview = true;
    return entry;
  }

  private offerSouthAtGate(box: HTMLElement) {
    const { loaded, origin, destination, route, profile } = this.s;
    const crossing = this.crossing;
    if (loaded?.key !== "shinjuku" || !crossing || !route?.ok || route.nodeIds.at(-1) !== crossing.node ||
      origin?.kind !== "poi" || origin.atPreviewEntrance || origin.poi.id !== "poi:exit:1" ||
      destination?.id !== "poi:gate:1" || profile.stepFree || profile.unpaidOnly) return;
    this.offerSouthContinue(box);
  }

  /** B1 Gate 1's illustrative walk on to JR South Gate, in the same scene. */
  private offerSouthContinue(box: HTMLElement) {
    const { route, profile, lang } = this.s;
    if (!route?.ok || profile.stepFree || profile.unpaidOnly) return;
    const button = el("button", "primary south-continue", lang === "ja"
      ? "ここからJR南改札へ歩く（3Dイメージ）"
      : "Continue to JR South Gate (3D preview)");
    button.addEventListener("click", async () => {
      const mod = await this.loadSouthWalk(button);
      if (!mod || !button.isConnected || !this.arrived || this.explorer.currentMode !== "guide" || route !== this.s.route) return;
      const from = polylineLengthM(this.s.polyline);
      const entry = this.extendSouth(mod.southWalk, route.steps.length);
      if (entry !== null) this.resumeSouth("poi:jreast-gate:7", from, entry);
    });
    box.append(el("p", "guide-provisional-note", lang === "ja"
      ? "案内はB1改札までです。ここから先はイメージで、現地の道案内には使えません。"
      : "Guidance ends at the B1 gates. The walk beyond is illustrative and cannot be used for navigation."), button);
  }

  private appendPlatform(no: 14 | 15) {
    const path = this.southThrough!.platform(no);
    this.s.polyline.push(...path.points);
    this.s.instructions.splice(-1, 1, ...path.instructions);
  }

  private continueSouth(no: 14 | 15) {
    if (!this.southThrough || !this.arrived || this.s.destination?.id !== "poi:jreast-gate:7") return;
    const from = polylineLengthM(this.s.polyline);
    this.appendPlatform(no);
    this.resumeSouth("poi:jreast-platform:" + no, from);
  }

  private resumeSouth(id: string, from: number, entry?: number) {
    const target = this.s.loaded!.bundle.pois.find(p => p.id === id)!;
    this.s.destination = target;
    this.ui.toInput.value = this.destinationLabel();
    this.renderEndpointNote(this.ui.toNote, target);
    this.explorer.showRoute(this.s.polyline, this.escalatorSpans, false, true);
    if (entry !== undefined) this.explorer.mountSouthWalk(this.southThrough!, entry);
    this.renderSheet();
    this.updateUrl();
    this.startGuide(from);
    this.renderHud();
  }

  private onWalkPosition(x: number, y: number, z: number): void {
    this.exitWalk?.update();
    const prev = this.railDoorPrev;
    this.railDoorPrev = { x, y, z };
    if (prev && this.s.entry?.key === "shinjuku" && !this.railRide && !this.railRideLoading
      && this.explorer.currentMode === "walk") {
      const door = this.explorer.railDoorCross(R(prev.x, prev.y, prev.z), R(x, y, z));
      if (door) void this.startRailRide(undefined, undefined, door.track, door);
    }
    const hall = this.inSouthHall;
    if (hall !== this.southHud) {
      // The opening card stays up for a first walk; the hall's note and boarding button are in the HUD it covers.
      if (hall) this.dismissColdOpen();
      this.renderHud();
    } else if (hall) this.updateSouthBoard();
    if (boardsAt(this.s.entry?.key)) this.updateBoard();
    const show = this.crossing?.near({ x, y, z }) ?? false;
    if (this.toRally.hidden === show) this.toRally.hidden = !show;
    if (this.gateNotice?.({ x, y, z }, this.exitWalk?.coversGate ?? false)) this.toast(jrGateText[this.s.lang], 4500);
  }

  /** Where the walker stands decides, so a hall reached without a route has the same HUD. */
  private get inSouthHall(): boolean {
    return Boolean(this.southThrough || this.explorer.inSouthHall);
  }

  private updateSouthBoard() {
    const no = this.explorer.southBoardingTrack;
    this.southBoard.hidden = !no || !this.s.entries.some(e => e.key === (no === 14 ? "tokyo" : "ikebukuro"));
    if (this.southBoard.hidden) return;
    const label = this.s.lang === "ja" ? no === 14 ? "14番線から東京まで乗る" : "15番線から池袋まで乗る"
      : no === 14 ? "Ride to Tokyo · 14" : "Ride to Ikebukuro · 15";
    if (this.southBoard.textContent !== label) this.southBoard.textContent = label;
  }


  private southNotice() {
    const track = this.southTrack();
    if (track) return this.s.lang === "ja" ? `山手線 ${track}番線 · B1改札から先はイメージ` : `Platform ${track} · Illustrative beyond B1 gates`;
    return this.s.lang === "ja" ? "JR南改札まで · B1改札から先はイメージ" : "JR South Gate · Illustrative beyond B1 gates";
  }

  private computeRoute(keepLevel = false, south?: typeof import("../grand/southWalk.ts").southWalk): void {
    this.southThrough = null;
    this.endExitWalk();
    const { loaded } = this.s;
    const end = this.s.origin?.kind === "poi" ? this.s.origin.poi.id : null;
    // Ikebukuro's platform links (including the rally) request the illustrated paid-area walk directly.
    const platform = loaded?.key === "ikebukuro" && this.s.destination?.category === "platform";
    const walk = platform || (this.previewPoi && [end, this.s.destination?.id].includes(this.previewPoi)) ? this.offeredWalk() : null;
    this.onPreview = walk !== null;
    const { origin, destination } = walk ?? this.s;
    const { router = null, bundle = null } = (walk ? this.preview : loaded && { router: this.s.router, bundle: loaded.bundle }) ?? {};
    this.s.route = null;
    this.s.noPath = null;
    this.s.polyline = [];
    this.s.instructions = [];
    this.shopRowApproach = undefined;
    this.seibuGuide = false;
    this.explorer.clearRoute(true);
    // A shown level's strokes belong to the route just cleared; a new good route resets the level view below.
    if (this.levels) this.dropLevelInk(this.levels);
    this.ui.minimap.setRoute(null, null);
    if (!router || !bundle || !loaded || !origin || !destination) { this.renderSheet(); return; }
    this.freePreview = false;
    // One multi-source query: the router ranks entrances by its own cost and keeps "already there";
    // routeBetween also applies the fare policy to the POIs themselves.
    const profile = this.profile();
    const originExit = origin.kind === "poi" ? this.provisionalExit(origin.poi) : undefined;
    const destinationExit = this.provisionalExit(destination);
    const shopRow = this.coldOpen && this.explorer.previewNext && origin.kind === "poi"
      && origin.poi.id === "poi:exit:1" && destination.id === "poi:platform:oedo"
      ? loaded.scene?.openingPose?.position : undefined;
    // The shop row is already below Exit 1. Join its platform route at the B1 junction south of the stairwell.
    const routeOrigin = shopRow ? { kind: "node" as const, nodeId: "n:e764ee9de7834a9aae179ce41bbf2e9a" }
      : originExit ? { kind: "poi" as const, poi: { ...originExit, connectorNodeIds: originExit.connectorNodeIds } } : origin;
    const crossing = south && stationCrossing(loaded.key, bundle);
    const routeDestination = crossing
      ? { ...bundle.pois.find(p => p.id === "poi:gate:1")!, connectorNodeIds: [crossing.node] }
      : destinationExit ? { ...destination, connectorNodeIds: destinationExit.connectorNodeIds } : destination;
    let best: RouteResult | RouteFailure = routeBetween(router, routeOrigin, routeDestination, profile);
    // A landmark's public connector may be hundreds of metres from the avatar. Only the preview starts here.
    if (best.ok && !walk && origin.kind === "poi" && origin.atPreviewEntrance) {
      best = { ok: false, reason: "unknown_start", message: "No verified walk from the avatar to the station" };
    }
    this.s.route = best;
    // First directions start inside the gates. "Outside gates only" refuses that before the missing entrance matters.
    if (!best.ok && this.s.profile.unpaidOnly && (this.firstDirection() ||
      (loaded.key === "shinjuku" && this.southTrack() && origin.kind === "poi" && !origin.atPreviewEntrance && origin.poi.id === OEDO_PLATFORM))) this.s.route = best = { ...best, reason: "no_path" };
    // Only after a no_path: re-ask with the user's own options relaxed to say which one refused.
    if (!best.ok && best.reason === "no_path") this.s.noPath = explainNoPathBetween(router, bundle, routeOrigin, routeDestination, profile);
    const tieStatus = this.stepFreeTieStatus();
    const failureText = tieStatus && tieStatus !== "stepFreeTie" ? this.t.merchant[tieStatus]
      : this.s.noPath ? noPathView(this.t, this.s.noPath)?.text
      : !best.ok && best.reason === "unknown_goal" && isUnlocatedShop(destination) ? this.t.shopNoRoute : undefined;
    if (best.ok) {
      // Baked navmesh paths are public-graph data: the private build keeps its graph polylines (gteki-private#4).
      const nav = PRIVATE_BUILD ? null : this.explorer.navmeshRoutePaths();
      this.s.polyline = routePolyline(bundle, best, this.explorer.connectorRoutePaths(), nav?.edges, nav?.joins);
      const first = this.s.polyline[0];
      let minimapSteps = best.steps;
      if (shopRow && first) {
        // Give the preview approach its own instruction without renumbering the graph steps.
        const stepIndex = best.steps.length;
        const start = { ...first, ...shopRow, zKnown: false };
        const aroundStairs = { ...start, y: 192.8, stepIndex };
        const approach = this.explorer.previewWalkLeg(start, [aroundStairs, { ...first, stepIndex }]);
        this.s.polyline = approach ? [start, ...approach, ...this.s.polyline.slice(1)] : [];
        if (approach) {
          const lengths = Array<number>(best.steps.length + 1).fill(0);
          for (let i = 1; i < this.s.polyline.length; i++) {
            const a = this.s.polyline[i - 1]!;
            const b = this.s.polyline[i]!;
            lengths[b.stepIndex] = lengths[b.stepIndex]! + Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
          }
          const distanceM = lengths[stepIndex]!;
          const estimatedSeconds = best.steps.reduce((seconds, step, i) => {
            if (step.mode === "elevator") return seconds + ROUTE_PACE.elevatorSeconds;
            const pace = step.mode === "stairs" ? ROUTE_PACE.stairsMps
              : step.mode === "escalator" ? ROUTE_PACE.escalatorMps : ROUTE_PACE.walkMps;
            return seconds + lengths[i]! / pace;
          }, best.waitSeconds + distanceM / ROUTE_PACE.walkMps);
          best = { ...best, totalLengthM: polylineLengthM(this.s.polyline), estimatedSeconds };
          this.s.route = best;
          this.shopRowApproach = {
            kind: "walk", stepIndexes: [stepIndex], distanceM, vertical: null,
            toFloorId: first.floorId,
          };
          // The minimap draws only points with a known step, so describe the approach to it as well.
          minimapSteps = [...best.steps, {
            edgeId: "preview:shop-row-approach", fromNodeId: "preview:shop-row", toNodeId: best.nodeIds[0]!, reversed: false,
            mode: "walk", lengthM: distanceM, fromFloorId: first.floorId, toFloorId: first.floorId,
          }];
        }
      }
      if (!this.s.polyline.length) {
        this.s.route = { ok:false, reason:"no_path", message:"No continuous navmesh guide path" };
        this.ui.live.announce(routeLiveMessage(this.t, this.s.route));
        this.renderSheet();
        return;
      }
      this.s.instructions = this.routeInstructions(bundle, best, destinationExit ?? destination, !shopRow && origin.kind === "poi" ? origin.poi : undefined);
      if (destinationExit) {
        const arrival = this.s.instructions.at(-1)!;
        const separator = this.s.lang === "ja" ? "。" : ". ";
        arrival.text = this.t.arrivedAt(this.poiName(destinationExit)) + separator + this.provisionalNote();
      }
      const southEntry = south ? this.extendSouth(south, best.steps.length) : null;
      if (southEntry !== null) {
        const no = this.southTrack();
        if (no) this.appendPlatform(no);
      }
      this.s.activeInstruction = 0;
      this.escalatorSpans = guidePaceSpans(this.s.polyline, best.steps, []).filter((span) => span.mode === "escalator");
      if (!keepLevel) this.releaseLevelForRoute();
      this.explorer.showRoute(this.s.polyline, this.escalatorSpans, Boolean(shopRow));
      if (southEntry !== null) this.explorer.mountSouthWalk(this.southThrough!, southEntry);
      else this.ui.minimap.setRoute({ points: this.s.polyline, steps: minimapSteps }, destination);
      if (!keepLevel && this.explorer.currentMode === "overview") this.explorer.focusPoints(this.s.polyline);
      if (loaded.key === "ikebukuro" && this.explorer.previewNext && destination.id === "shop-ikb-seibu-honten" && best.nodeIds.at(-1) === "sp_e") {
        this.addSeibuPreview(loaded.bundle, best);
      }
      // Relabelling replaces the polyline, but the same level, place or survey still owns the view.
      const l = this.levels;
      if (keepLevel && l?.mount) {
        const level = l.levels.find(x => x.id === l.panel?.selected);
        if (level) this.startLevelInk(l, level, l.place !== null);
      }
    }
    const direction = this.firstDirection();
    this.ui.live.announce(this.southThrough ? this.southNotice() : direction ? joinLive([direction.title, direction.first, direction.next, direction.limit], this.t)
      : routeLiveMessage(this.t, this.s.route, failureText ?? this.previewBeyondNote() ?? this.previewOriginNote()));
    this.renderSheet();
  }

  private routeInstructions(bundle: StationBundle, route: RouteResult, destination?: Poi, origin?: Poi): Instruction[] {
    // A preview can carry a different copy of the POI. Keep the verified top-step limit used by search.
    const target = destination?.floorId === "street" && this.s.loaded?.baseBundle ? this.publicExit(destination)?.source : undefined;
    const instructions = describeRoute(bundle, route, this.s.lang, target ?? destination, origin);
    // The shared presenter uses a generic start for exits. Name the actual starting tread on this walk.
    const from = origin ?? this.originPoi(), first = instructions[0];
    if (first?.kind === "start" && from?.floorId === "street" && from.connectorNodeIds[0] === route.nodeIds[0]) {
      first.text = this.exitLimit(from, "from") ?? first.text;
    }
    const approach = this.shopRowApproach;
    if (approach) instructions.splice(1, 0, { ...approach, text: this.t.b1ApproachLeg(Math.round(approach.distanceM)) });
    return instructions;
  }

  private addSeibuPreview(bundle: StationBundle, route: RouteResult): void {
    const approach = this.s.polyline.at(-1)!;
    const arrival = this.s.instructions.at(-1)!;
    this.seibuGuide = true;
    arrival.text = this.t.seibuApproachEnd;
    if (route.profile.stepFree || this.explorer.sceneError) return;

    const stepIndex = route.steps.length;
    const waypoints = ["door0", "inside0", "approach0", "aisle"].map((part): PolylinePoint => {
      const node = bundle.nodes.find(n => n.id === `depato-seibu-ikebukuro-B1-${part}`)!;
      return { x: node.position.x, y: node.position.y, z: node.position.z!, zKnown: false, floorId: node.floorId, stepIndex };
    });
    const door = waypoints[0]!;
    // Align with the clear centre of the authored doorway from the public passage.
    const preview = this.explorer.previewWalkLeg(approach, [{ ...door, y: door.y + 4 }, ...waypoints]);
    if (!preview) return;
    const end = preview.at(-1)!;
    this.s.polyline = [...this.s.polyline, ...preview];
    arrival.text = this.t.seibuPreviewEnd;
    arrival.toFloorId = end.floorId;
    this.s.instructions.splice(-1, 0, {
      kind: "walk", stepIndexes: [stepIndex], distanceM: polylineLengthM([approach, ...preview]),
      vertical: null, toFloorId: end.floorId, text: this.t.seibuPreviewLeg,
    });
  }

  private renderSheet(): void {
    const sheet = this.ui.sheet;
    this.releaseMascot(sheet);
    sheet.innerHTML = "";
    const r = this.s.route;
    const b = this.s.loaded?.bundle;
    const onward = this.onwardCard();
    sheet.classList.toggle("open", Boolean((r && b) || onward));
    if (r && b) this.fillSheet(sheet, r, b);
    else if (onward) sheet.append(onward);
    // Opening, closing or resizing the sheet changes the phone's free area: refit an automatic overview (#385).
    this.explorer.refitOverview();
  }

  /** Fill the open route sheet; `renderSheet` owns the open class and the overview refit. */
  private fillSheet(sheet: HTMLElement, r: RouteResult | RouteFailure, b: StationBundle): void {
    const t = this.t;
    const direction = this.firstDirection();
    if (direction) {
      const card = el("div", "card first-direction");
      card.append(el("h2", undefined, direction.title), el("p", "direction-step", direction.first),
        el("p", "direction-step", direction.next), el("p", "direction-limit", direction.limit));
      // The mapped northwest gate is an optional stopping point, not an identified Keio entrance.
      const { origin, destination, router, lang } = this.s;
      const gate = b.pois.find(p => p.id === "poi:gate:1");
      if (origin && destination && router && gate && destination.id !== "toei-sjk-locker-a1"
        && routeBetween(router, origin, gate, this.profile()).ok) {
        const walk = el("button", "primary", lang === "ja" ? "B1北西側の改札まで案内" : "Route to B1 northwest gates only");
        walk.addEventListener("click", () => this.setDestination(gate, null, false, { origin, onward: destination }));
        card.append(el("p", "direction-limit", lang === "ja"
          ? "別の区間案内です。改札を出ます。京王新線口との対応は未確認です。"
          : "This separate walk exits the gates. Their match to the Keio New Line Gate is unconfirmed."), walk);
        this.offerSouthWalk(card, b);
      }
      const note = poiNoteText(this.s.destination, this.s.lang);
      if (note) card.append(el("p", "muted", note));
      sheet.append(card);
      return;
    }
    const onward = this.beyondGate();
    const resume = onward && el("button", "resume-directions", this.s.lang === "ja"
      ? `${this.poiName(onward)}の案内に戻る` : `Back to directions for ${this.poiName(onward)}`);
    if (resume && onward) resume.addEventListener("click", () => this.setDestination(onward));
    if (!r.ok) {
      const card = el("div", "card no-route");
      if (resume) card.append(resume);
      const view = farePassThroughView(t, this.s.lang, r, this.s.noPath)
        ?? (r.reason === "no_path" && this.s.noPath ? noPathView(t, this.s.noPath) : null);
      const tieStatus = this.stepFreeTieStatus();
      const offer = this.previewOffer();
      card.append(el("h2", undefined, t.noRoute), el("p", undefined, view?.text ?? this.previewBeyondNote() ?? this.previewOriginNote() ?? noRouteText(t, r, this.s.destination)));
      if (tieStatus && tieStatus !== "stepFreeTie") card.append(el("p", "entrance-unverified", t.merchant[tieStatus]));
      // The picked brand came from an unverified directory (#419): the failed card says when it was checked.
      const asOf = tenantAsOfNote(this.s.destinationTenant, t);
      if (asOf) card.append(el("p", "muted tenant-asof", asOf));
      const origin = this.s.origin?.kind === "poi" ? this.s.origin.poi : null;
      const endpointNote = r.reason === "unknown_goal" ? poiNoteText(this.s.destination, this.s.lang)
        : r.reason === "unknown_start" ? poiNoteText(origin, this.s.lang) : null;
      if (endpointNote) card.append(el("p", "muted", endpointNote));
      // A search-only shop's card still says what its page printed for opening hours (OD-32).
      const hours = this.hoursBlock(this.s.destination);
      if (hours) card.append(hours);
      if (view && view.relax.length > 0) {
        const relax = el("div", "actions");
        const relaxOff = (keys: typeof view.relax) => { for (const k of keys) this.s.profile[k] = false; this.profileChanged(); };
        if (view.all) {
          const b = el("button", "chip accent", t.noPath.relaxAll);
          b.addEventListener("click", () => relaxOff(view.relax));
          relax.append(b);
        } else {
          for (const k of view.relax) {
            const b = el("button", "chip accent", t.noPath.relax(t[k]));
            b.addEventListener("click", () => relaxOff([k]));
            relax.append(b);
          }
        }
        card.append(relax);
      }
      if (offer) card.append(offer);
      if (r.reason === "unknown_goal") this.offerSouthWalk(card, b);
      sheet.append(card);
      // The shop's own recorded facts (source, checked date, precision) sit beside the no-route card (#213).
      const merchant = this.merchantCard();
      if (merchant) sheet.append(merchant);
      // A sibling of the frozen card, so the card's own text and structure stay untouched.
      if (!this.previewBeyondNote()) this.mascotSay({ kind: "no_path", reason: r.reason }, sheet);
      return;
    }
    const card = el("div", "card route");
    if (resume) {
      card.append(el("h2", "route-title", this.destinationLabel()), resume);
    }
    if (this.onPreview && !this.southThrough) card.append(el("p", "guide-provisional-note", t.routePreview));
    const destTenant = this.s.destinationTenant;
    // A tenant destination names the brand on the store's card; the route still ends at the store's entrances.
    if (destTenant) card.append(el("h2", "route-title", this.destinationLabel()));
    // An atlas handoff names the store floor the exit was chosen for; the route still ends at the exit.
    const handoff = this.atlasHandoffText();
    if (handoff) card.append(el("p", "atlas-handoff", handoff));
    const head = el("div", "route-head");
    head.append(
      el("strong", "big", t.minutes(Math.max(1, Math.round(r.estimatedSeconds / 60)))),
      el("span", undefined, t.meters(Math.round(r.totalLengthM))),
      el("span", undefined, t.floors(r.floorChanges)),
    );
    if (this.southThrough) card.append(el("h2", "route-title", this.southNotice()));
    else card.append(head);
    // The time estimate's assumed pace, taken from the router's own constants (never a copy), and the guide is its own pace.
    if (!this.southThrough) card.append(el("p", "muted pace-note", t.paceNote(ROUTE_PACE.walkMps, ROUTE_PACE.stairsMps)));
    // No station records an on-site check, so a real station's route is always said to be desk-checked only (synthetic data says so itself).
    if (!r.synthetic && !this.onPreview) card.append(el("p", "desk-check", t.deskChecked));
    // Store floors above ground are not modelled: the guide stops at the store, never at the brand's floor.
    // The brand came from an unverified directory (#419), so the card repeats when it was checked.
    if (destTenant) {
      const asOf = tenantAsOfNote(destTenant, t);
      card.append(el("p", "muted tenant-floors", asOf ? `${t.tenantFloorsNotGuided} · ${asOf}` : t.tenantFloorsNotGuided));
    }
    // The destination's printed hours, if its page printed any and the reading is still recent (OD-32).
    const destHours = this.hoursBlock(this.s.destination);
    if (destHours) card.append(destHours);

    const badges = el("div", "badges");
    const badge = (text: string, cls: string, title?: string) => { const x = el("span", `badge ${cls}`, text); if (title) x.title = title; badges.append(x); };
    if (r.synthetic) badge(t.syntheticShort, "warn", t.synthetic);
    if (unverifiedSources(b, r.steps) !== null) badge(t.routeUnverified, "warn");
    for (const u of r.unknowns) badge(`${unknownLabel(t, u.kind)} ×${u.edgeIds.length}`, "unknown");
    // Waiting for an opening window is part of the time, and is said so.
    if (r.waitSeconds > 0) badge(t.waiting(Math.max(1, Math.round(r.waitSeconds / 60))), "info");
    if (r.timeRestricted.length) badge(`${t.timeWindow}: ${r.timeRestricted.map((w) => `${w.open}–${w.close}`).join(", ")}`, "unknown");
    if (r.crossesFareBoundary === true) badge(t.paidCrossing, "info");
    if (r.stale === true) badge(t.stale, "warn");
    // UNKNOWN freshness is shown whatever its cause: undated sources, or a year/month date straddling the cutoff.
    else if (r.stale === null) badge(t.freshnessUnknown, "unknown");
    if (r.steps.some((s) => s.mode === "stairs")) badge(t.routeStairs, "info");
    if (this.s.polyline.some((p) => !p.zKnown)) badge(t.symbolicHeight, "muted");
    if (r.operatorIds.length > 1) badge(`${t.operators}: ${r.operatorIds.join(" → ")}`, "info");
    card.append(badges);
    // Why the freshness is stale or unknown, as text: a tooltip alone is invisible on touch (#203 B5).
    const reason = freshnessReason(t, r);
    if (reason) card.append(el("p", `freshness-reason${r.stale === true ? " warn" : ""}`, reason));
    if (r.unknowns.length > 0) this.mascotSay({ kind: "route_unknowns" }, card);

    const actions = el("div", "actions");
    const guide = el("button", "primary", t.guide);
    guide.addEventListener("click", () => this.startGuide());
    const walk = el("button", undefined, t.walk);
    walk.addEventListener("click", () => {
      const first = this.s.polyline[0];
      if (first && this.explorer.walkFrom(first, spawnHeading(this.s.loaded?.bundle ?? null, this.s.origin, this.s.polyline)))
        this.panelFold.fold(); // The route sheet leaves the walk view with the panel (styles.css).
    });
    const overview = el("button", "ghost", t.overview);
    overview.addEventListener("click", () => this.explorer.focusPoints(this.s.polyline));
    actions.append(guide, walk, overview);
    card.append(actions);
    const offer = this.previewOffer();
    if (offer) card.append(offer);
    appendLevelChanges(card, b, r, this.s.polyline, this.s.instructions, this.s.lang, (points) => this.explorer.focusPoints(points));

    const list = el("ol", "instructions");
    this.s.instructions.forEach((ins, i) => {
      const li = el("li", `ins ins-${ins.kind}${i === this.s.activeInstruction ? " active" : ""}`);
      li.append(el("span", "ins-icon"), el("span", "ins-text", ins.text));
      const src = unverifiedSources(b, r.steps, ins.stepIndexes);
      if (src !== null) {
        li.classList.add("unverified");
        li.append(el("span", "ins-unverified", t.unverifiedStep(src.join(this.s.lang === "ja" ? "、" : ", "))));
      }
      li.addEventListener("click", () => {
        // Frame the whole described segment, from the junction where it starts.
        const pts = instructionPoints(this.s.polyline, ins);
        if (pts.length) this.explorer.focusPoints(pts);
      });
      list.append(li);
    });
    card.append(list);

    const prov = el("details", "provenance");
    prov.append(el("summary", undefined, `${t.sources} · ${t.oldestSource} ${r.oldestSourceDate ?? "?"}${r.evidenceCheckedDate ? `${t.dateJoiner}${t.deskCheckedOn} ${r.evidenceCheckedDate}` : ""}`));
    const creditRows = (ids: Iterable<string>) => {
      const list = el("ul");
      for (const id of ids) {
        const s = b.sources.find((x) => x.id === id);
        if (!s) continue;
        const li = this.creditItem(s);
        if (s.datasetDate) li.append(el("span", "muted", ` · ${s.datasetDate}`));
        list.append(li);
      }
      return list;
    };
    prov.append(creditRows(r.sourceIds));
    // Endpoint sources name the origin/destination (e.g. an exit alias); they are never evidence of the path
    // (#491, OD-22), so they are listed apart instead of beside the path's sources.
    const nameIds = r.endpointSourceIds.filter((id) => !r.sourceIds.includes(id));
    if (nameIds.length) {
      prov.append(el("p", "muted", t.nameEvidence), creditRows(nameIds));
    }
    card.append(prov);
    // A store routed to its printed station-level tie or a map-read door, not a verified door, says so (#213).
    const arrivalTie = this.s.destination && arrivalPrecision(this.s.destination) ? this.s.destination : null;
    if (arrivalTie) {
      card.append(el("p", "muted entrance-unverified", r.profile.stepFree && arrivalPrecision(arrivalTie) === "tie" ? t.merchant.stepFreeTie : t.merchant.precision[arrivalPrecision(arrivalTie)!]));
      const arrivalNote = poiNoteText(arrivalTie, this.s.lang);
      if (arrivalNote) card.append(el("p", "muted", arrivalNote));
    }
    sheet.append(card);
    const merchant = this.merchantCard();
    if (merchant) sheet.append(merchant);
  }

  private stepFreeTieStatus(): "stepFreeTie" | "noStepFreeTie" | "unsurveyedStepFreeTie" | null {
    const { destination, route, profile, noPath, router, loaded, origin } = this.s;
    if (!destination || destination.category !== "shop" || arrivalPrecision(destination) !== "tie" || !profile.stepFree || !route) return null;
    if (route.ok) return "stepFreeTie";
    if (route.reason !== "no_path" || noPath?.kind !== "option" || noPath.options.length !== 1) return null;
    const cause = noPath.options[0]!;
    if (cause.option !== "stepFree") return null;
    if (cause.noData || cause.evidence === "unknown" || cause.evidence === "mixed") return "unsurveyedStepFreeTie";
    if (!cause.complete || cause.evidence !== "known" || !router || !loaded || !origin) return null;
    // The explanation samples one relaxed route. A tie is known inaccessible only if
    // it is reachable under the profile and every route to it needs a known barrier.
    const knownBarriers = loaded.bundle.edges.filter((edge) => edge.mode === "stairs" || edge.mode === "escalator"
      || edge.accessEvidence && (edge.wheelchair === false || edge.steps === true)).map((edge) => edge.id);
    const relaxed = { ...this.profile(), stepFree: false };
    const allKnownInaccessible = destinationNodeIds(destination).every((nodeId) => {
      const target = { kind: "nodes" as const, nodeIds: [nodeId] };
      const reachable = routeBetween(router, origin, target, relaxed).ok;
      const reachableWithoutBarriers = routeBetween(router, origin, target, {
        ...relaxed, extraClosedEdgeIds: knownBarriers,
      }).ok;
      return reachable && !reachableWithoutBarriers;
    });
    return allKnownInaccessible ? "noStepFreeTie" : "unsurveyedStepFreeTie";
  }

  /** The merchant card (#213) for a shop destination, or null: only a shop carries a directory listing. */
  private merchantCard(): HTMLElement | null {
    const poi = this.s.destination;
    const b = this.s.loaded?.bundle;
    if (!poi || poi.category !== "shop" || !b) return null;
    return merchantCardEl(merchantCardModel(poi, b.sources, this.s.lang, this.floorLabel(poi),
      (b.tenants ?? []).filter((tenant) => tenant.poiId === poi.id), this.stepFreeTieStatus()), this.t, b.sources, this.s.lang);
  }

  // ---- Modes / HUD -----------------------------------------------------------------

  private syncTopMenu: () => void = () => {};

  private onMode(mode: "overview" | "walk" | "guide"): void {
    if (mode !== "walk") this.ui.centralBack.hidden = true;
    if (mode === "overview") this.endExitWalk();
    this.root.dataset.mode = mode;
    if (mode !== "guide") { this.root.classList.remove("arrival", "arrival-left", "arrival-bottom"); this.explorer.setArrivalBeacon(false); }
    this.syncTopMenu();
    if (mode !== "guide") {
      this.escalatorSpan = undefined;
      this.root.classList.remove("escalator");
      this.explorer.setRouteQuiet(false);
    }
    // The directory is an overview view: walking or guiding ends it. While it is open the planner stays folded.
    if (mode !== "overview" && this.atlas) this.closeAtlas({ focus: false, reframe: false });
    // The level rail is an overview layer too: walking or guiding drops it (the walk camera is the explorer's own).
    if (mode !== "overview") this.closeLevels({ focus: false, reframe: false });
    if (mode === "overview" && !this.coldOpen && !this.atlas) this.panelFold.open();
    else if (mode === "guide" || (mode === "walk" && typeof matchMedia === "function" && matchMedia("(max-width: 720px)").matches)) this.panelFold.fold();
    this.renderIdentity(mode);
    this.renderSpawnChips(this.s.loaded?.bundle);
    this.renderHud();
    // A collapsed map has no polling timer, so the mode change itself must re-evaluate its visibility (#220).
    this.ui.minimap.syncVisibility();
  }

  /** Inside the panel observed by setPanel: its ResizeObserver already accounts for this header (#114). */
  private renderIdentity(mode = this.explorer.currentMode): void {
    this.identityView.renderOverview(this.stationReady ? this.s.loaded?.bundle : undefined, this.s.entry?.label ?? "", this.s.lang, mode);
    if (!this.identityView.card.hidden && this.s.entry) {
      this.identityView.showCard(this.s.loaded?.bundle.station.identity ?? this.s.entry.identity, this.s.entry.label, this.s.lang);
    }
  }

  private renderHud(): void {
    const hud = this.ui.hud;
    // The ride button is its own HUD row (#375), above the mode row; `hidden` alone decides whether it shows,
    // since openStation sets it after the HUD may already have rendered. Clearing the HUD detaches it, so a
    // keyboard user who had focused it gets the focus back.
    const rideFocused = document.activeElement === this.ui.railBtn;
    const placeRide = (host: HTMLElement): void => {
      host.append(this.ui.railBtn);
      if (rideFocused && !this.ui.railBtn.hidden) this.ui.railBtn.focus({ preventScroll: true });
    };
    this.root.classList.toggle("arrival", this.explorer.currentMode === "guide" && this.arrived);
    hud.innerHTML = "";
    this.guideCountdown = null;
    hud.append(this.interactionPrompt.el);
    const mode = this.explorer.currentMode;
    if (boardsAt(this.s.entry?.key)) this.updateBoard();
    this.announceInstruction();
    if (mode === "overview") {
      placeRide(hud);
      this.trackInstruction();
      return;
    }
    const t = this.t;
    const ins = this.guideHudInstruction();
    if (mode === "guide" && this.arrived && ins) {
      const box = this.guideBox(ins);
      if (this.southThrough) {
        if (this.southTrack()) {
          this.updateSouthBoard();
          box.append(this.southBoard);
        } else {
          const options = el("div", "south-options");
          for (const no of [14, 15] as const) {
            const label = this.s.lang === "ja" ? no === 14 ? "14 渋谷・品川 → 東京" : "15 池袋・上野"
              : no === 14 ? "14 Tokyo via Shibuya" : "15 Ikebukuro";
            const button = el("button", "primary", label);
            button.dataset.southTrack = String(no);
            button.addEventListener("click", () => this.continueSouth(no));
            options.append(button);
          }
          box.append(options);
        }
      } else this.offerSouthAtGate(box);
      hud.append(box);
      const row = el("div", "hud-row arrival-controls");
      const more = el("button", "ghost guide-more", "…");
      more.setAttribute("aria-label", t.moreControls);
      more.setAttribute("aria-expanded", "false");
      const menu = el("div", "arrival-menu");
      menu.hidden = true;
      if (!this.southThrough && !this.endsOnConnector()) {
        const reverse = el("button", "reverse-route", t.reverseRoute);
        reverse.disabled = !this.originPoi() || !this.s.destination;
        reverse.addEventListener("click", () => this.reverseRoute());
        menu.append(reverse);
      }
      const again = el("button", "ghost search-again", t.searchAgain);
      again.addEventListener("click", () => this.searchAgain());
      const prev = el("button", "ghost guide-step guide-prev", "‹");
      prev.setAttribute("aria-label", t.guidePrev);
      prev.title = t.guidePrevTitle;
      prev.addEventListener("click", () => this.jumpGuide(-1));
      const stop = el("button", "ghost", t.exitGuide);
      stop.addEventListener("click", () => this.explorer.stopGuide());
      menu.append(again, prev, stop);
      more.addEventListener("click", () => { menu.hidden = !menu.hidden; row.classList.toggle("menu-open", !menu.hidden); more.setAttribute("aria-expanded", String(!menu.hidden)); });
      row.append(more, menu);
      hud.append(row);
      this.trackInstruction();
      this.arrivalPlacementKey = "";
      const placementRun = ++this.arrivalPlacementRun;
      requestAnimationFrame(() => this.placeArrivalCard(placementRun));
      return;
    }
    if (mode === "guide" && ins) hud.append(this.guideBox(ins));
    if (mode === "walk") hud.append(this.toRally);
    this.southHud = this.inSouthHall;
    if (mode === "walk" && (this.southHud || this.s.entry?.key === "yoyogi")) {
      hud.append(el("p", "guide-provisional-note", this.s.lang === "ja"
        ? "3Dイメージ・現地案内用ではありません" : "Illustrative 3D walk · Do not use for navigation"));
    } else if (mode === "walk" && (this.onPreview || this.freePreview)) hud.append(el("p", "guide-provisional-note", t.routePreview));
    if (mode === "walk" && this.southHud) {
      this.updateSouthBoard();
      hud.append(this.southBoard);
    } else if (mode !== "guide") placeRide(hud);
    const row = el("div", "hud-row");
    let modeButtons = row;
    if (mode === "guide") {
      row.classList.add("guide-actions");
      const more = el("button", "ghost guide-more");
      const dots = el("span", "guide-more-dots", "…");
      const pauseIcon = el("span", "guide-more-pause", "⏸︎");
      more.append(dots, pauseIcon);
      more.setAttribute("aria-label", t.moreControls);
      const phoneMenu = () => getComputedStyle(pauseIcon).display !== "none";
      const menu = el("div", "guide-menu");
      const group = el("div", "hud-guide");
      let pausedByMenu = false;
      const pause = el("button", "guide-pause", this.explorer.guidePaused ? t.resume : t.pause);
      const setPaused = (paused: boolean) => {
        this.explorer.setGuidePaused(paused);
        pause.textContent = paused ? t.resume : t.pause;
      };
      const sync = () => {
        more.setAttribute("aria-expanded", String(this.guideMoreOpen));
        row.classList.toggle("menu-open", this.guideMoreOpen);
      };
      more.addEventListener("click", () => {
        this.guideMoreOpen = !this.guideMoreOpen;
        if (this.guideMoreOpen && phoneMenu()) {
          pausedByMenu = !this.explorer.guidePaused;
          setPaused(true);
        } else if (pausedByMenu) {
          pausedByMenu = false;
          setPaused(false);
        }
        sync();
      });
      pause.addEventListener("click", () => {
        setPaused(!this.explorer.guidePaused);
        if (phoneMenu()) {
          pausedByMenu = false;
          this.guideMoreOpen = false;
          sync();
          more.focus();
        }
      });
      const speed = el("button", "ghost guide-speed");
      const showSpeed = (): void => {
        const tier = this.explorer.guideTier;
        const name = t.guideTier[tier];
        const readout = paceReadout(this.guidePace.totalM, tier, this.guidePace.spans);
        speed.textContent = t.guideSpeedLabel(name, readout);
        speed.setAttribute("aria-label", t.guideSpeedAria(name, readout));
        speed.title = t.guideSpeedAria(name, readout);
      };
      showSpeed();
      speed.addEventListener("click", () => {
        const next = nextGuideTier(this.explorer.guideTier);
        this.explorer.setGuideTier(next);
        writeGuideTier(next);
        showSpeed();
      });
      const stop = el("button", "ghost", t.exitGuide);
      stop.addEventListener("click", () => this.explorer.stopGuide());
      const prev = el("button", "ghost guide-step guide-prev", "‹");
      const next = el("button", "ghost guide-step guide-next", "›");
      for (const [b, label, title, dir] of [[prev, t.guidePrev, t.guidePrevTitle, -1], [next, t.guideNext, t.guideNextTitle, 1]] as const) {
        b.setAttribute("aria-label", label);
        b.setAttribute("aria-keyshortcuts", dir < 0 ? "[ PageUp" : "] PageDown");
        b.title = title;
        b.addEventListener("click", () => this.jumpGuide(dir));
      }
      const search = el("button", "ghost search-again guide-menu-search", t.searchAgain);
      search.addEventListener("click", () => this.searchAgain());
      for (const button of [prev, next, speed]) button.classList.add("guide-extra");
      group.append(pause, stop, search, prev, next, speed);
      modeButtons = el("div", "guide-mode-buttons guide-extra");
      menu.append(group, modeButtons);
      row.append(more, menu);
      sync();
    }
    const fp = el("button", "ghost", t.firstPerson);
    fp.classList.toggle("on", this.explorer.firstPersonOn);
    fp.addEventListener("click", () => fp.classList.toggle("on", this.explorer.toggleFirstPerson()));
    const ov = el("button", "ghost", t.overview);
    ov.addEventListener("click", () => this.explorer.frameAll());
    const net = el("button", "ghost", t.graphOverlay);
    let netOn = this.explorer.graphOverlayOn;
    net.classList.toggle("on", netOn);
    net.addEventListener("click", () => { netOn = !netOn; this.explorer.setGraphOverlay(netOn); net.classList.toggle("on", netOn); });
    const snd = el("button", "ghost", this.explorer.audioMuted ? t.soundOff : t.soundOn);
    snd.setAttribute("aria-pressed", String(!this.explorer.audioMuted));
    snd.addEventListener("click", () => {
      const muted = !this.explorer.audioMuted;
      this.explorer.setMuted(muted);
      snd.textContent = muted ? t.soundOff : t.soundOn;
      snd.setAttribute("aria-pressed", String(!muted));
    });
    modeButtons.append(fp, net, ov, snd);
    hud.append(row);
    if (mode === "guide") placeRide(modeButtons);
    this.syncGuideStep();
    this.trackInstruction();
  }

  /** Next is disabled on the last instruction (arrival); the arrival follow-up row shows only once the guide has arrived. */
  private syncGuideStep(): void {
    const hud = this.ui.hud;
    const guiding = this.explorer.currentMode === "guide";
    const next = hud.querySelector<HTMLButtonElement>("button.guide-next");
    if (next) next.disabled = this.s.activeInstruction >= this.s.instructions.length - 1;
    hud.querySelector(".hud-arrival")?.remove();
    const row = hud.querySelector(".hud-row");
    if (!guiding || !this.arrived || !row) return;
    const t = this.t;
    const after = el("div", "hud-row hud-arrival");
    const again = el("button", "ghost search-again", t.searchAgain);
    again.addEventListener("click", () => this.searchAgain());
    // Not offered where the destination was not reached (the arrival toast says so): there is nothing to reverse back from.
    if (!this.southThrough && !this.endsOnConnector()) {
      const reverse = el("button", "reverse-route", t.reverseRoute);
      reverse.disabled = !this.originPoi() || !this.s.destination;
      reverse.addEventListener("click", () => this.reverseRoute());
      after.append(reverse);
    }
    after.append(again);
    row.before(after);
  }

  private arrivalPlacementRun = 0;
  private arrivalPlacementKey = "";

  private placeArrivalCard(run: number): void {
    if (run !== this.arrivalPlacementRun || !this.root.classList.contains("arrival") || this.explorer.currentMode !== "guide") return;
    const card = this.ui.hud.querySelector<HTMLElement>(".top-step-info, .hud-instruction");
    const cat = this.explorer.catScreenBox();
    const key = card && cat ? [innerWidth, innerHeight, cat.left, cat.right, cat.top, cat.bottom, card.offsetWidth, card.offsetHeight, this.ui.hud.offsetHeight].join(",") : "";
    if (card && cat && key !== this.arrivalPlacementKey) {
      this.arrivalPlacementKey = key;
      const previousLeft = this.root.classList.contains("arrival-left");
      const previousBottom = this.root.classList.contains("arrival-bottom");
      let fits = false;
      for (const [left, bottom] of [[false, false], [true, false], [false, true], [true, true]]) {
        this.root.classList.toggle("arrival-left", left);
        this.root.classList.toggle("arrival-bottom", bottom);
        const r = (card.parentElement?.querySelector(".walk-reward") ? card.parentElement : card).getBoundingClientRect();
        if (r.right <= cat.left || r.left >= cat.right || r.bottom <= cat.top || r.top >= cat.bottom) { fits = true; break; }
      }
      if (!fits) {
        this.root.classList.toggle("arrival-left", previousLeft);
        this.root.classList.toggle("arrival-bottom", previousBottom);
      }
    }
    requestAnimationFrame(() => this.placeArrivalCard(run));
  }

  private instructionEl: Element | null = null;
  private instructionSize: ResizeObserver | null = null;

  /** Keep `--hud-clear` (the gap from the viewport bottom to the guide box's top edge + 8 px) current for the toast, which sits above the box while one shows; unset otherwise. */
  private trackInstruction(): void {
    const cur = this.ui.hud.querySelector(".hud-line");
    if (cur !== this.instructionEl) {
      this.instructionSize?.disconnect();
      this.instructionEl = cur;
      if (cur && typeof ResizeObserver !== "undefined") (this.instructionSize ??= new ResizeObserver(() => this.trackInstruction())).observe(cur);
    }
    const r = cur?.getBoundingClientRect();
    if (r) this.root.style.setProperty("--hud-clear", `${Math.round(window.innerHeight - r.top) + 8}px`);
    else this.root.style.removeProperty("--hud-clear");
  }

  /** Refresh the guide HUD's instruction and pause label in place (the buttons must not be replaced mid-click); full rebuild if it isn't a guide HUD. */
  private updateGuideHud(): void {
    const hud = this.ui.hud;
    if ((this.arrived || this.root.classList.contains("arrival"))) { this.renderHud(); return; }
    const pause = hud.querySelector<HTMLButtonElement>("button.guide-pause");
    if (this.explorer.currentMode !== "guide" || !pause) { this.renderHud(); return; }
    const ins = this.guideHudInstruction();
    const cur = hud.querySelector(".hud-instruction");
    if (!ins) { hud.querySelector(".hud-line")?.remove(); this.guideCountdown = null; }
    else if (cur) {
      const old = hud.querySelector(".hud-line");
      const replacement = this.guideBox(ins);
      old?.replaceWith(replacement);
    }
    else hud.prepend(this.guideBox(ins));
    pause.textContent = this.explorer.guidePaused ? this.t.resume : this.t.pause;
    this.syncGuideStep();
    this.announceInstruction();
    this.trackInstruction();
  }

  private spokenInstruction: Instruction | null = null;
  private guideMoreOpen = false;
  /** Update the compact cue and its distance in place as the guide advances or rewinds. */
  private guideCountdown: ((s: number) => void) | null = null;

  /** Where the displayed instruction starts and the next one does (guide metres); null outside a guide run. */
  private guideSpan(ins: Instruction): { startM: number; endM: number } | null {
    const i = this.s.instructions.indexOf(ins);
    const startM = i < 0 ? undefined : this.guideStarts[i];
    return startM === undefined ? null : { startM, endM: this.guideStarts[i + 1] ?? this.guidePace.totalM };
  }
  private escalatorSpans: PaceSpan[] = [];
  private escalatorSpan: PaceSpan | undefined;

  private guideHudInstruction(): Instruction | undefined {
    const end = this.s.instructions.at(-1);
    // Guide distance and route length are summed in different coordinate frames.
    if (end?.modeledEnd && this.guideS >= this.guidePace.totalM - 10 - 1e-6) return end;
    const index = this.s.activeInstruction;
    const current = this.s.instructions[index];
    const next = this.s.instructions[index + 1];
    // Keep junction directions on the active card. For simple turns, preview the next bend.
    const opposite = current?.kind === "turn_left" && next?.kind === "turn_right" ||
      current?.kind === "turn_right" && next?.kind === "turn_left";
    if (opposite && !current.junctions?.length && this.guideS >= this.guideStarts[index]! + 1 && this.guideStarts[index + 1]! - this.guideS <= 6 + 1e-6) return next;
    // The south passage's mouth and corner come long after the turn before them: say where the route goes next.
    if (next && this.southThrough && [0, 1].includes(this.southThrough.instructions.indexOf(next)) && this.guideStarts[index + 1]! - this.guideS <= 10) return next;
    return current;
  }

  private guideJunctionCue(ins: Instruction): ((s: number) => string | undefined) | undefined {
    if ((ins.kind !== "turn_left" && ins.kind !== "turn_right") ||
      ins !== this.s.instructions[this.s.activeInstruction] || ins.junctions?.[0]?.action !== "straight") return undefined;
    const text = this.s.lang === "ja"
      ? { straight: "そのまま直進", keep_left: "左寄りに進む", keep_right: "右寄りに進む" }
      : { straight: "Continue straight", keep_left: "Keep left", keep_right: "Keep right" };
    const lengths = cumulativeLengths(this.s.polyline);
    const cues: { fromM: number; line: string }[] = [];
    let previousM: number | undefined;
    for (const junction of ins.junctions) {
      // The point before the outgoing step is the junction. The first atM starts at
      // the final turn, after any folded lead turns. Allow a metre to clear each turn or fork.
      const k = this.s.polyline.findIndex(p => p.stepIndex === junction.stepIndex);
      if (k < 1) break;
      const at = lengths[k - 1]!;
      cues.push({ fromM: (previousM ?? at - junction.atM) + 1, line: text[junction.action] });
      previousM = at;
    }
    cues.reverse();
    return s => cues.find(cue => cue.fromM <= s)?.line;
  }

  /** Announce the displayed instruction once per change; forgotten outside the guide. */
  private announceInstruction(): void {
    const ins = this.explorer.currentMode === "guide" ? this.guideHudInstruction() ?? null : null;
    if (ins === this.spokenInstruction) return;
    this.spokenInstruction = ins;
    if (!ins) return;
    const notice = this.gateArrivalNotice();
    this.ui.live.announce(notice ? joinLive([ins.text, notice], this.t) : ins.text);
  }

  private gateArrivalNotice(): string | null {
    const onward = this.arrived && this.beyondGate();
    if (!onward) return null;
    // Reverse the landmarks in JR East's South Gate walk, not the escalator direction.
    // https://media.jreast.co.jp/articles/5644 — the mapped gate has no confirmed operator name.
    if (onward.id === "poi:jreast-gate:7") return this.s.lang === "ja"
      ? "連続案内はここまで。「南口方面・JR線」の表示を確認してください。屋内で階段などを2回上り、短い階段を下りて小田急の改札を通り過ぎます。待ち合わせは2FのJR南改札の改札外です。新南改札とは別です。"
      : "Continuous guidance ends here. Confirm 南口方面・JR線 signs first. Stay indoors, go up twice, descend the short flight and pass the Odakyu gates. Meet outside JR South Gate (南改札) on 2F, not New South Gate.";
    return this.s.lang === "ja"
      ? `案内はここまで。${this.poiName(onward)}までは現地の表示をご確認ください。`
      : `Guidance ends here. Check local signs for ${this.poiName(onward)}.`;
  }

  /** The guide's current step or arrival card. */
  private guideBox(ins: Instruction): HTMLElement {
    this.guideCountdown = null;
    const box = el("div", "hud-line");
    const { loaded, origin, destination, activeInstruction, instructions, lang } = this.s;
    const walk = this.book && loaded && origin?.kind === "poi" && destination && matchingWalk(loaded.key, origin.poi.id, destination.id);
    if (walk && this.book) box.append(walkMilestone(walk, lang, this.book, activeInstruction, instructions.length - 1, this.arrived, () => this.openJournal()));
    const exit = this.provisionalExit(this.s.destination);
    if (exit) box.append(el("p", "guide-provisional-note", this.provisionalNote()));
    if (this.onPreview) box.append(el("p", "guide-provisional-note", this.southThrough ? this.southNotice() : this.t.routePreview));
    if (this.escalatorSpan && !this.arrived) {
      let distance = 0;
      let start = this.s.polyline[0];
      let end = start;
      for (let i = 1; i < this.s.polyline.length; i++) {
        const a = this.s.polyline[i - 1]!, b = this.s.polyline[i]!;
        if (distance <= this.escalatorSpan.fromS + 0.001) start = a;
        distance += Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
        if (distance >= this.escalatorSpan.toS - 0.001) { end = b; break; }
      }
      const floor = floorDisplayName(this.s.loaded?.bundle.floors.find((f) => f.id === end?.floorId), this.s.lang).replace(/GL[–-]B1 landing/g, "B1");
      const suffix = this.escalatorSpan.maxMps ? escalatorEtaSuffix(watchedDistance(this.guideS, this.escalatorSpan.toS, this.southThrough ? [] : rideCuts(this.escalatorSpans)) / this.escalatorSpan.maxMps) : "";
      box.append(el("div", "hud-instruction", `${escalatorArrow(start!.z, end!.z)} ${floor}${suffix}`));
      return box;
    }
    // The last ten metres also display the limit. Only the completed guide can show a player-relative map.
    if (this.arrived && this.stationReady && ins.kind === "arrive" && ins.modeledEnd && loaded && this.s.route?.ok) {
      const match = this.publicExit(destination);
      if (match?.node.kind === "exit" && match.node.id === this.s.route.nodeIds.at(-1)) {
        const info = topStepInfo(loaded.baseBundle ?? loaded.bundle, match.source, lang, ins.text, () => this.explorer.getPose());
        if (info) { box.append(info); return box; }
      }
    }
    const notice = this.gateArrivalNotice();
    if (notice) {
      box.append(el("p", "guide-provisional-note", notice));
      if (this.beyondGate()?.id === "poi:jreast-gate:7") this.offerSouthContinue(box);
    }
    const gateArrival = this.atlasGateArrival();
    const stated: GuideCard = ins.modeledEnd || (this.arrived && (this.seibuGuide || this.southThrough)) ? { line: ins.text, detail: null }
      : exit && this.arrived ? { line: this.t.arrivedAt(this.poiName(exit)), detail: null }
      : guideCardText(ins, { arrived: this.arrived, connector: this.endsOnConnector(),
        name: walk ? walk.compactArrivalName?.[lang] ?? poiLabel(loaded!.bundle, destination!, lang, this.t) : gateArrival?.name ?? this.destinationLabel(),
        t: this.t, lang, next: true, keepDistance: this.explorer.previewNext });
    const span = this.guideSpan(ins);
    let card = countdownCard(stated, this.guideS, span);
    const junctionCue = this.guideJunctionCue(ins);
    let cue = junctionCue?.(this.guideS);
    const instruction = el("div", "hud-instruction");
    const line = el("span", "guide-card-line", cue ?? card.line);
    instruction.append(line);
    box.append(instruction);
    // Secondary text after the gate arrival line (read in that order), grouped in one subtle full-width panel under the card.
    if (gateArrival) {
      const notes = el("div", "atlas-gate-notes");
      notes.append(el("p", "guide-provisional-note atlas-gate-arrival", gateArrival.context), el("p", "guide-provisional-note atlas-gate-advice", gateArrival.advice));
      box.append(notes);
    }
    let distanceText: HTMLElement | null = null;
    let refreshCompact: (() => void) | undefined;
    if ((stated.distance !== undefined && span) || junctionCue) this.guideCountdown = (s) => {
      const next = countdownCard(stated, s, span);
      const nextCue = junctionCue?.(s);
      if (next.distance === card.distance && nextCue === cue) return;
      card = next;
      line.textContent = nextCue ?? card.line;
      if (distanceText) distanceText.textContent = card.distance!;
      if (nextCue !== cue) {
        cue = nextCue;
        refreshCompact?.();
      }
    };
    requestAnimationFrame(() => {
      if (!instruction.isConnected) return;
      const overflow = line.scrollWidth > line.clientWidth || line.scrollHeight > line.clientHeight;
      const now = card;
      if (!now.detail && !overflow) return;
      const button = el("button", "hud-instruction guide-card");
      button.setAttribute("aria-expanded", "false");
      const label = el("span", "guide-card-line");
      const distanceIndex = now.distance === undefined ? -1 : now.line.indexOf(now.distance);
      distanceText = now.distance === undefined ? null : el("span", "guide-card-distance", now.distance);
      const compactLabel = now.distance === undefined ? [now.line] : [
        el("span", "guide-card-action", now.line.slice(0, distanceIndex)),
        distanceText!,
        el("span", "guide-card-action", now.line.slice(distanceIndex + now.distance.length)),
      ];
      const compact = () => cue ? [cue] : compactLabel;
      label.append(...compact());
      refreshCompact = () => {
        if (button.getAttribute("aria-expanded") === "false") label.replaceChildren(...compact());
      };
      const icon = el("span", "guide-card-icon", "ⓘ");
      icon.setAttribute("role", "img");
      icon.setAttribute("aria-label", this.t.dataNotes);
      button.append(label, icon);
      button.addEventListener("click", () => {
        const open = button.getAttribute("aria-expanded") !== "true";
        button.setAttribute("aria-expanded", String(open));
        label.replaceChildren(...(open ? [card.detail ?? card.line] : compact()));
      });
      instruction.replaceWith(button);
    });
    return box;
  }

  /** Move the one mascot into `host` and let it speak (it is shared; the last place to ask wins). */
  private mascotSay(ev: MascotEvent, host: Element, before: Node | null = null): void {
    this.ui.mascot.setResident(false);
    host.insertBefore(this.ui.mascot.root, before);
    this.ui.mascot.say(ev);
  }

  /** Hide the mascot if it currently lives in `host` (which is about to be emptied or closed). */
  private releaseMascot(host: Element): void {
    if (!host.contains(this.ui.mascot.root)) return;
    this.ui.mascot.clear();
    this.ui.mascot.setResident(false);
  }

  /** The running guide's length and pace spans: the speed button's effective pace is read from them on each tier change, not per frame. */
  private guidePace: { totalM: number; spans: readonly PaceSpan[] } = { totalM: 0, spans: [] };

  /** Guide along the route, stopping where each wait for an opening happens. */
  private startGuide(fromS = 0): void {
    const stops = guideStops(this.s.polyline, this.s.instructions);
    this.guideWaits = stops.map((x) => x.instruction);
    const spans = this.s.route?.ok ? guidePaceSpans(this.s.polyline, this.s.route.steps, this.s.instructions) : [];
    if (this.southThrough) {
      const lengths = cumulativeLengths(this.s.polyline);
      this.s.polyline.forEach((p, i) => {
        if (p.floorId !== "preview:south") return;
        const rise = p.z - this.s.polyline[i-1]!.z;
        if (rise) spans.push({ fromS: lengths[i-1]!, toS: lengths[i]!, maxMps: rise > 0 ? ESCALATOR_MPS : 0.9,
          scales: false, mode: rise > 0 ? "escalator" : "stairs" });
      });
    }
    // The guide opens on the first move; "Start" carries no direction and would only flash.
    if (!fromS && this.s.instructions[0]?.kind === "start" && this.s.instructions.length > 1) {
      this.s.activeInstruction = 1;
      this.ui.sheet.querySelectorAll(".ins").forEach((n, i) => n.classList.toggle("active", i === 1));
    }
    this.guideStarts = instructionStartsM(this.s.polyline, this.s.instructions);
    this.guideFirst = this.s.instructions[0]?.kind === "start" && this.s.instructions.length > 1 ? 1 : 0;
    this.guideS = fromS;
    this.insClock.reset();
    this.jumpPin = null;
    this.arrived = false;
    this.explorer.setArrivalBeacon(false);
    this.guideMoreOpen = false;
    this.guidePace = { totalM: polylineLengthM(this.s.polyline), spans };
    const destination = this.s.destination?.id ?? null;
    const modeledEnd = this.s.instructions.at(-1)?.modeledEnd;
    this.explorer.startGuide(this.s.polyline, fromS, stops.map((x) => x.point), spans, this.s.route?.ok ? this.s.route.nodeIds : [],
      modeledEnd ? null : destination, modeledEnd ? destination : null);
  }

  /** Per guide run: where each instruction starts (m), the first one the guide shows, and how far the guide has got. */
  private guideStarts: number[] = [];
  private guideFirst = 0;
  private guideS = 0;
  /** Guide time (not counting pauses or arrival) spent in the active instruction, for Previous's restart rule. */
  private readonly insClock = new StepClock();
  /** After a jump: the distance the guide landed at; the active instruction stays as chosen until the guide moves off it. */
  private jumpPin: number | null = null;
  private arrived = false;

  /**
   * Previous / Next: jump the guide to an instruction's start. Only the guide distance moves (explorer.seekGuide); the
   * avatar, camera and wait stops follow through the guide's normal per-frame path. Pause state is kept.
   */
  private jumpGuide(dir: 1 | -1): void {
    if (this.explorer.currentMode !== "guide") return;
    const j = jumpTarget(this.guideS, this.guideStarts, dir, this.insClock.elapsedS, this.s.activeInstruction, this.guideFirst);
    if (!j) return;
    this.s.activeInstruction = j.index;
    this.explorer.seekGuide(j.s, firstStopFor(this.guideWaits, j.index));
    this.guideS = j.s;
    this.insClock.reset();
    this.jumpPin = j.s;
    const last = this.s.instructions.length - 1;
    this.arrived = j.index === last && this.s.instructions[last]?.kind === "arrive";
    if (this.arrived) this.recordArrival();
    this.explorer.setArrivalBeacon(this.arrived);
    this.updateGuideHud();
    this.ui.sheet.querySelectorAll(".ins").forEach((n, i) => n.classList.toggle("active", i === j.index));
  }

  /** A route ending on a stair/escalator/ramp connector has not reached the destination: the last instruction says so. */
  private endsOnConnector(): boolean {
    return !!this.s.instructions[this.s.instructions.length - 1]?.connector;
  }

  /** `[` / `]` or PageUp / PageDown step the guide; never while typing in a field or with a dialog open. */
  private bindGuideKeys(): void {
    // IME composition can start anywhere on the page, and Safari can land the confirming keydown on a
    // non-input target. Track the end of composition document-wide so no guide shortcut fires from it.
    document.addEventListener("compositionend", () => { this.compositionEndMs = performance.now(); }, true);
    window.addEventListener("keydown", (e) => {
      if (this.railRide) return;
      if (this.exitWalk && !document.querySelector("dialog[open]")) {
        if (e.key === "Escape" || e.key === "/") this.endExitWalk();
        else return;
      }
      if (this.book && (e.key === "?" || e.key.toLowerCase() === "j") && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey &&
          !isImeKeydown(e, this.compositionEndMs, performance.now(), true) &&
          shouldHandleGuideKey("next", e.target as HTMLElement | null, !!document.querySelector("dialog[open]"), this.railRide !== null)) {
        e.preventDefault();
        this.openJournal(e.key === "?");
        return;
      }
      // Escape anywhere outside a dialog returns from the entrance card, else closes the store directory
      // (inside the panel, the panel handles Escape itself).
      if (e.key === "Escape" && this.atlas && !e.defaultPrevented && !e.isComposing && e.keyCode !== 229 && !document.querySelector("dialog[open]")) {
        e.preventDefault();
        if (this.atlas.panel?.accessOpen) this.atlas.panel.closeAccess();
        else this.closeAtlas();
        return;
      }
      // Escape on the map closes the level rail too (inside the rail, the rail handles it; fields keep theirs).
      if (e.key === "Escape" && this.levels && !e.defaultPrevented && !e.isComposing && e.keyCode !== 229 &&
          shouldHandleGuideKey("next", e.target as HTMLElement | null, !!document.querySelector("dialog[open]"), this.railRide !== null)) {
        e.preventDefault();
        this.closeLevels();
        return;
      }
      if (e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey && !e.isComposing && shouldHandleGuideKey("next", e.target as HTMLElement | null, this.ui.coverage.open, this.railRide !== null)) {
        e.preventDefault();
        this.closeAtlas({ focus: false });
        // The planner never opens over the level panel: search takes the overview back from it.
        this.closeLevels({ focus: false });
        this.panelFold.open(true);
        return;
      }
      if (e.code === "KeyE" && !e.repeat && !e.isComposing && this.explorer.currentMode === "walk" &&
          shouldHandleGuideKey("next", e.target as HTMLElement | null, this.ui.coverage.open, this.railRide !== null)) {
        e.preventDefault();
        this.explorer.interact();
      }
      const action = guideKeyActionGuarded(e, this.compositionEndMs, performance.now());
      if (this.explorer.currentMode !== "guide" || !shouldHandleGuideKey(
        action,
        e.target as HTMLElement | null,
        this.ui.coverage.open,
        this.railRide !== null,
      )) return;
      e.preventDefault();
      this.jumpGuide(action === "next" ? 1 : -1);
    });
  }

  /** The guide reached a wait: it is paused there, and the wait stays the active instruction until resumed. */
  private onGuideStop(index: number): void {
    const wait = this.guideWaits[index];
    if (wait === undefined) return;
    this.s.activeInstruction = wait;
    this.insClock.reset();
    this.updateGuideHud();
    this.ui.sheet.querySelectorAll(".ins").forEach((n, i) => n.classList.toggle("active", i === wait));
    this.toast(this.s.instructions[wait]!.text, 4000);
  }

  private onGuideProgress(p: { s: number; stepIndex: number; done: boolean }): void {
    // Guide time stops while paused and at arrival (the guide stays in guide mode there; Previous must not read that as time spent).
    this.insClock.tick(performance.now(), !this.explorer.guidePaused && !this.arrived && !p.done);
    const previousCue = this.guideHudInstruction();
    this.guideS = p.s;
    {
      const span = this.escalatorSpans.find((s) => s.fromS <= p.s && p.s < s.toS);
      const changed = span !== this.escalatorSpan;
      this.escalatorSpan = span;
      this.root.classList.toggle("escalator", !!span);
      if (changed) { this.explorer.setRouteQuiet(!!span); this.updateGuideHud(); }
      else if (span) {
        const card = this.ui.hud.querySelector<HTMLElement>(".hud-instruction");
        const suffix = span.maxMps ? escalatorEtaSuffix(watchedDistance(p.s, span.toS, this.southThrough ? [] : rideCuts(this.escalatorSpans)) / span.maxMps) : "";
        if (card) card.textContent = (card.textContent ?? "").replace(/(?: · ~\d+ s)?$/, suffix);
      }
    }
    // Just after a jump the guide stands on the instruction's first point, which still reports the previous step: keep the chosen one.
    if (this.jumpPin !== null) {
      if (!p.done && Math.abs(p.s - this.jumpPin) < 0.05) return;
      this.jumpPin = null;
    }
    // Stopped at a wait (onGuideStop): it stays the active instruction until the guide is resumed.
    if (this.s.instructions[this.s.activeInstruction]?.kind === "wait" && this.explorer.guidePaused) return;
    const idx = this.s.instructions.findIndex((ins) => ins.stepIndexes.includes(p.stepIndex));
    const next = p.done ? this.s.instructions.length - 1 : idx;
    if (next >= 0 && next !== this.s.activeInstruction) {
      this.s.activeInstruction = next;
      this.insClock.reset();
      this.arrived = p.done;
      if (this.arrived) this.recordArrival();
      this.explorer.setArrivalBeacon(this.arrived);
      this.updateGuideHud();
      this.ui.sheet.querySelectorAll(".ins").forEach((n, i) => n.classList.toggle("active", i === next));
    } else if (previousCue !== this.guideHudInstruction()) {
      this.updateGuideHud();
    }
    this.guideCountdown?.(p.s);
  }

  /**
   * A credit line for one source, or for several sources sharing an attribution: titles (linked), the attribution once,
   * the distinct licences (linked) and the modification notice; facts-only and owner-override sources add their wording
   * and safe decision link (the Coverage dialog and the route card's 出典 both use this).
   */
  private creditItem(...sources: Source[]): HTMLLIElement {
    const link = (text: string, href: string | null): HTMLElement => {
      if (!href) return el("span", undefined, text);
      const a = el("a", undefined, text);
      a.href = href;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      return a;
    };
    const li = el("li");
    sources.forEach((s, i) => {
      const c = sourceCredit(s, this.s.lang);
      if (i) li.append(el("span", "muted", "、"));
      li.append(link(c.title, c.href));
    });
    const attribution = sources[0]?.attribution.replace(/\s+/g, " ").trim() ?? "";
    if (attribution) li.append(el("span", "muted", ` — ${attribution}`));
    const licenses = groupLicenses(sources, this.s.lang);
    if (licenses.length) {
      li.append(el("span", "muted", " ("));
      licenses.forEach((l, i) => { if (i) li.append(el("span", "muted", ", ")); li.append(link(l.name, l.href)); });
      li.append(el("span", "muted", ")"));
    }
    if (sources.some((s) => s.modified)) li.append(el("span", "muted", ` · ${this.t.modified}`));
    for (const s of sources) {
      const facts = factsOnlyCredit(s, this.t);
      if (!facts) continue;
      li.append(el("span", "muted", ` · ${facts.text}`));
      if (facts.decision) li.append(el("span", "muted", " ("), link(facts.decision.label, facts.decision.href), el("span", "muted", ")"));
    }
    const override = overrideCredits(sources, this.t);
    if (override) {
      li.append(el("span", "muted", ` · ${override.text}`));
      if (override.decisions.length) {
        li.append(el("span", "muted", " ("));
        override.decisions.forEach((decision, i) => {
          if (i) li.append(el("span", "muted", ", "));
          li.append(link(decision.label, decision.href));
        });
        li.append(el("span", "muted", ")"));
      }
    }
    return li;
  }

  /** The persistent credit line (bottom strip, above the safe-area inset): drawn sources' attributions, each once; "Credits" opens the full list. */
  private renderCredit(): void {
    const b = this.s.loaded?.bundle;
    const text = b ? creditLineFor(b, this.s.lang) : "";
    const box = this.ui.credit;
    box.innerHTML = "";
    box.hidden = !text;
    this.root.classList.toggle("has-credit", Boolean(text));
    // The strip is a second occluder for the overview's free area: keep the slice above it (#114).
    this.explorer.setCreditLine(text ? box : null);
    if (!text) return;
    box.setAttribute("aria-label", this.t.creditsLabel);
    const line = el("span", "credit-text", text);
    line.title = text;
    const btn = el("button", "ghost credit-btn", this.t.credits);
    // The text does not take pointer events (joystick area), so the button carries the full text as its tooltip too.
    btn.title = text;
    btn.setAttribute("aria-haspopup", "dialog");
    btn.addEventListener("click", () => this.openCoverage());
    box.append(line, btn);
  }

  // ---- Coverage --------------------------------------------------------------------

  private openCoverage(): void {
    const b = this.s.loaded?.bundle;
    const d = this.ui.coverage;
    d.innerHTML = "";
    const close = el("button", "ghost close", "×");
    close.setAttribute("aria-label", this.t.close);
    close.addEventListener("click", () => d.close());
    d.append(close, el("h2", undefined, this.t.coverage));
    if (b) {
      d.append(el("p", undefined, `${b.station.synthetic ? this.t.synthetic : this.t.realCandidate} · ${this.t.noIndoorPositioning}`));
      d.append(el("p", undefined, pick(b.coverage.summary, this.s.lang)));
      if (b.coverage.areas.length) {
        const ul = el("ul");
        for (const a of b.coverage.areas) ul.append(el("li", `cov-${a.status}`, `${this.t.coverageStatus[a.status] ?? a.status} · ${pick(a.label, this.s.lang)}${a.note ? ` — ${coverageText(a.note, this.s.lang)}` : ""}`));
        d.append(ul);
      }
      d.append(el("h3", undefined, this.t.gaps));
      const gaps = el("ul");
      for (const g of b.coverage.gaps)
        gaps.append(
          el(
            "li",
            undefined,
            `${coverageText(g.zone, this.s.lang)}: ${coverageText(g.missingFact, this.s.lang)} → ${coverageText(g.fieldWorkNeeded, this.s.lang)}`,
          ),
        );
      if (!b.coverage.gaps.length) gaps.append(el("li", "muted", "—"));
      d.append(gaps, el("h3", undefined, this.t.sources));
      const src = el("ul");
      // Every source exactly once, including those cited only by assets or coverage. Sources sharing an attribution form one item;
      // facts-only and blank-attribution sources stay single. Rights are plain language (#130), never the internal enum.
      for (const g of creditEntries(b.sources)) {
        const li = this.creditItem(...g.sources);
        // creditItem already renders the full owner-override line and decision link; keep other rights labels here.
        const rights = entryRightsLabels(g.sources, this.t).filter((label) => label !== this.t.rightsOwnerOverride);
        if (rights.length) li.append(el("span", "muted", ` · ${rights.join(" / ")}`));
        src.append(li);
      }
      const voiceCredit = el("p", undefined, this.s.lang === "ja" ? "音声合成 · " : "Speech synthesis · ");
      const nemo = el("a", undefined, "VOICEVOX Nemo");
      nemo.href = "https://voicevox.hiroshiba.jp/nemo/term/";
      nemo.target = "_blank";
      nemo.rel = "noopener noreferrer";
      voiceCredit.append(nemo);
      if (this.s.entry?.key === "shinjuku") {
        void import("../audio/youtube-cc/SOURCES.md?raw").then(({ default: stationAudioSources }) => {
          for (const line of stationAudioSources.split("\n").filter((line) => line.startsWith("- `"))) {
            src.append(el("li", undefined, line.slice(line.indexOf(': "') + 2)));
          }
        });
      }
      d.append(src, voiceCredit);
      // Third-party 3D model credits (#854): the upstream credit line verbatim with source, author and licence links.
      d.append(el("h3", undefined, this.t.models3d));
      const models = el("ul");
      const modelLink = (label: string, href: string | null): HTMLElement => {
        if (!href) return el("span", undefined, label);
        const a = el("a", undefined, label);
        a.href = href;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        return a;
      };
      for (const m of MODEL_CREDITS) {
        const li = el("li", undefined, m.attribution);
        li.append(el("span", "muted", " · "), modelLink(m.source.label, m.source.href), el("span", "muted", " / "));
        li.append(modelLink(m.author.label, m.author.href), el("span", "muted", " / "), modelLink(m.license.label, m.license.href));
        li.append(el("span", "muted", ` · ${m.modification[this.s.lang] ?? m.modification.en}`));
        models.append(li);
      }
      d.append(models);
      // Asset modification notices (e.g. "Blender build from PLATEAU …") disclose how sources were processed.
      const derived = (b.assets ?? []).filter((a) => a.derivation);
      if (derived.length) {
        const ul = el("ul");
        for (const a of derived) {
          const li = el("li");
          const presentation = assetDerivationPresentation(a.derivation!, a.derivationSummary, this.s.lang, this.t.derivationDetails);
          li.append(document.createTextNode(`${a.id}: ${presentation.text}`));
          if (presentation.details !== null) {
            const details = el("details");
            details.append(el("summary", undefined, presentation.detailsLabel!), document.createTextNode(presentation.details));
            li.append(" ", details);
          }
          li.append(document.createTextNode(` — ${a.sourceIds.map((id) => b.sources.find((s) => s.id === id)?.title ?? id).join(", ")}`));
          ul.append(li);
        }
        d.append(el("h3", undefined, this.t.assetDerivations), ul);
      }
      // Declared data files that GTEki derived from sources (#121); authored config files are never credited.
      const dataRows = dataFileCredits(b.dataFiles, b.sources);
      if (dataRows.length) {
        const ul = el("ul");
        for (const f of dataRows) {
          const li = el("li");
          li.append(document.createTextNode(dataFileRowText(f)));
          ul.append(li);
        }
        d.append(el("h3", undefined, this.t.dataFileDerivations), ul);
      }
    }
    // Provenance is stored verbatim; show its routing restriction in plain language.
    const textNodes = document.createTreeWalker(d, NodeFilter.SHOW_TEXT);
    while (textNodes.nextNode()) {
      const node = textNodes.currentNode;
      node.textContent = node.textContent!.replace(/\bNOT_FOR_ROUTING\b/g, this.s.lang === "ja" ? "経路案内には不使用" : "not used for directions");
    }
    // Separate source records and coverage polygons can have identical visible rows.
    // Combine their wording while retaining every distinct source link.
    for (const ul of d.querySelectorAll("ul")) {
      const seen = new Map<string, Element>();
      for (const li of [...ul.children]) {
        const key = li.textContent ?? "";
        const previous = seen.get(key);
        if (!previous) { seen.set(key, li); continue; }
        const hrefs = new Set([...previous.querySelectorAll("a")].map((a) => a.getAttribute("href")));
        for (const a of li.querySelectorAll("a")) {
          if (hrefs.has(a.getAttribute("href"))) continue;
          previous.append(" / ", a.cloneNode(true));
          hrefs.add(a.getAttribute("href"));
        }
        li.remove();
      }
    }
    d.showModal();
  }

  /** Instruction indexes of the current guide run's stops, in the order given to the explorer. */
  private feedbackLanguage(): FeedbackLang {
    return new URLSearchParams(location.search).get("lang") === "zh" ? "zh" : this.s.lang;
  }

  private guideWaits: number[] = [];
  private toastTimer = 0;

  private toast(text: string, ms = 0): void {
    // A newer message takes the toast: the level handoff's prompt is no longer what it shows.
    this.levelHint = null;
    clearTimeout(this.toastTimer);
    this.ui.toast.textContent = text;
    const card = this.root.querySelector<HTMLElement>(".exit35");
    if (card) this.root.style.setProperty("--exit35-bottom", `${card.offsetTop + card.offsetHeight}px`);
    this.ui.live.announce(text);
    this.ui.toast.classList.toggle("show", Boolean(text));
    if (ms) this.toastTimer = window.setTimeout(() => this.ui.toast.classList.remove("show"), ms);
  }

  /** Stable hooks for the QA lane's browser automation (read-mostly). */
  private exposeTestHooks(): void {
    const sceneQuery = new URLSearchParams(location.search).get("qaSceneQuery") === "1"
      ? this.explorer.sceneQuery(() => this.s.route?.ok ? this.s.route.steps : [])
      : undefined;
    (window as unknown as { __gteki: unknown }).__gteki = {
      version: "gteki.web/0.1",
      scanProbe: () => ({ explorer: this.explorer, castAll, prepareRayTrees, ...(sceneQuery && {
        sceneQuery,
        // Read-only plan for the loaded-scene sweep. The browser test grounds
        // the entire polyline itself, including the baked public sections.
        centralWalkPlan: (from: string, to: string) => {
          const { loaded } = this.s, source = this.guideSource();
          if (loaded?.key !== "ikebukuro" || !source || !this.stationReady || !this.explorer.previewNext) return null;
          return planCentralWalk(source.bundle, source.router, this.profile(), to, false, this.explorer, from, true);
        },
        centralExitPath: (id: string, back: boolean) => {
          const { loaded } = this.s, source = this.guideSource();
          if (loaded?.key !== "ikebukuro" || !source || !this.stationReady ||
              !loaded.bundle.pois.some(p => p.id === id && p.category === "exit")) return null;
          return planCentralWalk(source.bundle, source.router, this.profile(), id, back, this.explorer)?.points ?? null;
        },
      }) }),
      ...(sceneQuery && { sceneQuery: { player: sceneQuery.player, pick: sceneQuery.pick, near: sceneQuery.near } }),
      stations: () => this.s.entries.map((e) => ({ key: e.key, label: e.label, synthetic: e.synthetic })),
      openStation: (key: string) => { const e = this.s.entries.find((x) => x.key === key); return e ? this.openStation(e) : Promise.reject(new Error(`no station ${key}`)); },
      setOrigin: (poiId: string) => { const p = this.s.loaded?.bundle.pois.find((x) => x.id === poiId); if (p) this.setOrigin({ kind: "poi", poi: p }); return Boolean(p); },
      setDestination: (poiId: string) => { const p = this.s.loaded?.bundle.pois.find((x) => x.id === poiId); if (p) this.setDestination(p); return Boolean(p); },
      setProfile: (patch: Partial<State["profile"]>) => { Object.assign(this.s.profile, patch); this.renderProfile(); this.computeRoute(); },
      route: () => this.s.route,
      routeEndpoints: () => ({ from: this.s.origin?.kind === "poi" ? this.s.origin.poi.id : null, to: this.s.destination?.id ?? null, first: this.s.polyline[0] ?? null }),
      instructions: () => this.s.instructions.map((i) => i.text),
      mode: () => this.explorer.currentMode,
      interaction: () => this.explorer.interaction,
      interactables: () => this.explorer.interactableInfo(),
      startGuide: () => this.startGuide(),
      quietHud: () => ({ spans: this.escalatorSpans, opacity: this.explorer.routeRibbonOpacity() }),
      seekGuide: (s: number) => this.explorer.seekGuide(s, 0),
      guideControls: () => ({ paused: this.explorer.guidePaused, tier: this.explorer.guideTier, speed: guideTierSpeed(this.explorer.guideTier), instruction: this.s.activeInstruction, distanceM: this.guideS, arrived: this.arrived }),
      hud: () => [...this.ui.hud.querySelectorAll("button")].map((b) => b.textContent),
      labels: () => this.explorer.labelInfo(),
      overviewFrame: () => this.explorer.overviewFrame(),
      stationIdentity: () => this.identityView.info(),
      quality: () => this.explorer.qualityLevel,
      mascot: () => this.ui.mascot.info(),
      avatar: () => this.explorer.avatarEnu,
      camera: () => this.explorer.cameraInfo(),
      setCamera: (patch: { yaw?: number; pitch?: number; distance?: number } | null) => this.explorer.setCamera(patch),
      holdAvatarFade: (value: number | null) => this.explorer.holdAvatarFade(value),
      sceneInfo: () => this.explorer.sceneInfo(),
      overviewDraws: () => this.explorer.overviewDraws(),
      goldenRenderState: () => this.explorer.goldenRenderState(),
      holdFrames: (hold: boolean) => this.explorer.holdFrames(hold),
      goldenFrame: () => this.explorer.goldenFrame(),
      goldenProbe: (...args: Parameters<Explorer["goldenProbe"]>) => this.explorer.goldenProbe(...args),
      setView: ({ node, headingDeg }: { node: string; headingDeg: number }) => this.s.loaded
        ? this.explorer.setView(this.s.loaded.bundle, node, headingDeg)
        : { placed: false, placeMs: 0, turnMs: 0 },
      layer: (name: string, visible?: boolean) => this.explorer.layer(name, visible),
      portalView: () => this.explorer.portalView(),
      routeGroundCheck: () => this.explorer.routeGroundCheck(this.s.polyline, this.s.route?.ok ? this.s.route.steps : [], guideStops(this.s.polyline, this.s.instructions).map(({ point }) => polylineLengthM(this.s.polyline.slice(0, point + 1)))),
      projectEnu: (points: { x: number; y: number; z: number }[]) => this.explorer.projectEnu(points),
      signFaces: () => this.explorer.signFaces(),
      identity: () => this.explorer.identity(),
      arrivalFrame: () => this.explorer.arrivalFrame(),
      openingFrame: () => this.explorer.openingFrame(),
      setRouteMarkersVisible: (visible: boolean) => this.explorer.setRouteMarkersVisible(visible),
      phase: () => this.explorer.phase,
      audio: () => this.explorer.audioInfo(),
      walkFromNode: (nodeId: string) => (this.s.loaded ? this.explorer.walkFromNode(
        this.s.loaded.bundle,
        nodeId,
        spawnHeading(this.s.loaded.bundle, { kind: "node", nodeId }, []),
      ) : false),
      simulate: (seconds: number, keys: string[] = []) => this.explorer.simulate(seconds, keys),
      walkPath: (points: { x: number; z: number; y?: number }[], opts?: { speed?: "walk" | "run"; dt?: number; maxSeconds?: number; onStep?: (i: number) => void }) => this.explorer.walkPath(points, opts),
      signClearance: (radiusM?: number) => this.explorer.signClearance(radiusM),
      storeAtlas: () => this.atlas
        ? { open: true, state: this.atlas.panel?.el.dataset.state ?? "loading", ...(this.atlas.panel?.selection ?? { storeId: null, level: null }), exitPoiId: this.atlas.exitPoiId, access: this.atlas.access !== null, interior: this.atlas.interior !== null }
        : { open: false },
      stationLevels: () => this.levels
        ? { open: true, loaded: this.levels.panel !== null, levels: this.levels.levels.map((l) => ({ id: l.id, label: l.label, exits: l.exits, gates: l.gates, vertical: l.vertical, hasPaid: l.hasPaid ?? false, hasUnpaid: l.hasUnpaid ?? false })), selected: this.levels.panel?.selected ?? null, highlighted: this.levels.mount !== null, labelsFiltered: this.levels.labelsFiltered }
        : { open: false },
    };
  }
}
