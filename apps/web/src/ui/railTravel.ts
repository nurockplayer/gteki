/** A deliberately separate, demo-only rail layer. It must never alter pedestrian graph truth. */
export type RailStationKey = "ikebukuro" | "shinjuku" | "tokyo" | "shibuya";

export interface RailDemoLink {
  readonly from: RailStationKey;
  readonly to: RailStationKey;
  readonly lineId: "jr-saikyo" | "jr-shonan-shinjuku" | "jr-yamanote" | "jr-chuo-rapid";
  readonly lineJa: string;
  readonly lineEn: string;
  readonly via?: readonly { ja: string; en: string }[];
  /** Platform numbers are JR East's published information, not a survey of this scene; say so in both languages. */
  readonly platformJa: string;
  readonly platformEn: string;
  /** `via` names only some of the stops on the way: the overlay has to say so. */
  readonly abridged?: true;
  /** Node to step out at, where the arrival station has that platform. Otherwise its first spawn node. */
  readonly arrivalNode?: string;
}

/**
 * First cross-station journey. No promise that either current 3D station scene
 * includes a surveyed JR platform (Shinjuku's existing animated train is Toei Oedo).
 * Platform numbers come from JR East's published station pages, cited in #235
 * (https://www.jreast.co.jp/estation/stations/108.html and .../866.html); neither station's
 * platform has been surveyed on site, so every label says so in both languages.
 */
const LINKS: Record<"ikebukuro" | "shinjuku", RailDemoLink> = {
  ikebukuro: {
    from: "ikebukuro", to: "shinjuku", lineId: "jr-saikyo",
    lineJa: "JR 埼京線", lineEn: "JR Saikyo Line",
    platformJa: "JR 池袋駅 1 番線（新宿方面）、JR 東日本公表（未調査）",
    platformEn: "JR Ikebukuro Station platform 1 (toward Shinjuku), per JR East, not surveyed",
  },
  shinjuku: {
    from: "shinjuku", to: "ikebukuro", lineId: "jr-saikyo",
    lineJa: "JR 埼京線", lineEn: "JR Saikyo Line",
    platformJa: "JR 新宿駅 1–4 番線（列車により異なる）、JR 東日本公表（未調査）",
    platformEn: "JR Shinjuku Station platforms 1–4 (varies by train), per JR East, not surveyed",
  },
};

const NAMES: Record<RailStationKey, { ja: string; en: string }> = {
  ikebukuro: { ja: "池袋", en: "Ikebukuro" }, shinjuku: { ja: "新宿", en: "Shinjuku" },
  tokyo: { ja: "東京", en: "Tokyo" }, shibuya: { ja: "渋谷", en: "Shibuya" },
};
export function railStationName(station: RailStationKey, lang: "ja" | "en"): string { return NAMES[station][lang]; }

const stop = (ja: string, en: string) => ({ ja, en });
const UENO = stop("上野", "Ueno"), SHINAGAWA = stop("品川", "Shinagawa"), HARAJUKU = stop("原宿", "Harajuku"), YOYOGI = stop("代々木", "Yoyogi");
const KANDA = stop("神田", "Kanda"), OCHANOMIZU = stop("御茶ノ水", "Ochanomizu"), YOTSUYA = stop("四ツ谷", "Yotsuya");
type Loop = "inner" | "outer";
/**
 * Yamanote loop direction and published track. Inner (内回り) runs Tokyo, Ueno, Ikebukuro, Shinjuku, Shibuya, Shinagawa, Tokyo.
 * Tokyo: https://timetables.jreast.co.jp/2611/timetable/tt1039/1039120.html (4 inner, 5 outer). Shinjuku and Ikebukuro: their
 * station data. Shibuya's numbers are not confirmed from an official page, so none is shown.
 */
const TRACKS: Record<RailStationKey, Record<Loop, string | null>> = {
  tokyo: { inner: "4", outer: "5" }, shinjuku: { inner: "14", outer: "15" }, ikebukuro: { inner: "5・6", outer: "7・8" }, shibuya: { inner: null, outer: null },
};
const ARRIVE: Partial<Record<RailStationKey, Record<Loop, string>>> = {
  tokyo: { inner: "platform-4", outer: "platform-5" }, shibuya: { inner: "platform-inner", outer: "platform-outer" },
};
function boardAt(from: RailStationKey, track: string | null, to: { ja: string; en: string }) {
  return track === null
    ? { platformJa: `JR ${NAMES[from].ja}駅 ${to.ja}方面 · 番線は未確認・未調査`, platformEn: `JR ${NAMES[from].en} Station, toward ${to.en} · Track number unconfirmed, not surveyed` }
    : { platformJa: `JR ${NAMES[from].ja}駅 ${track} 番線（${to.ja}方面）、JR 東日本公表（未調査）`, platformEn: `JR ${NAMES[from].en} Station track ${track} (toward ${to.en}), per JR East, not surveyed` };
}
function yamanote(from: RailStationKey, to: RailStationKey, loop: Loop, via: readonly { ja: string; en: string }[], abridged?: true): RailDemoLink {
  const node = ARRIVE[to]?.[loop];
  return {
    from, to, lineId: "jr-yamanote", lineJa: loop === "inner" ? "JR 山手線内回り" : "JR 山手線外回り", lineEn: `JR Yamanote Line · ${loop === "inner" ? "Inner" : "Outer"} loop`,
    via, ...boardAt(from, TRACKS[from][loop], via[0] ?? NAMES[to]), ...(abridged && { abridged }), ...(node && { arrivalNode: node }),
  };
}
const chuo = (from: "tokyo" | "shinjuku", to: "tokyo" | "shinjuku", via: readonly { ja: string; en: string }[], track: string): RailDemoLink => ({
  from, to, lineId: "jr-chuo-rapid", lineJa: "JR 中央線快速", lineEn: "JR Chuo Line Rapid", via, ...boardAt(from, track, NAMES[to]), ...(to === "tokyo" && { arrivalNode: "west-c" }),
});
/** Every ride out of a station, best known line first. Rides are scenes: none carries a time. */
const RIDES: Record<RailStationKey, readonly RailDemoLink[]> = {
  tokyo: [
    yamanote("tokyo", "ikebukuro", "inner", [UENO], true),
    chuo("tokyo", "shinjuku", [KANDA, OCHANOMIZU, YOTSUYA], "1・2"),
    yamanote("tokyo", "shibuya", "outer", [SHINAGAWA], true),
  ],
  ikebukuro: [
    LINKS.ikebukuro,
    yamanote("ikebukuro", "shibuya", "inner", [NAMES.shinjuku], true),
    yamanote("ikebukuro", "tokyo", "outer", [UENO], true),
  ],
  shinjuku: [
    LINKS.shinjuku,
    yamanote("shinjuku", "shibuya", "inner", [YOYOGI, HARAJUKU]),
    chuo("shinjuku", "tokyo", [YOTSUYA, OCHANOMIZU, KANDA], "7・8"),
  ],
  shibuya: [
    yamanote("shibuya", "shinjuku", "outer", [HARAJUKU, YOYOGI]),
    yamanote("shibuya", "ikebukuro", "outer", [NAMES.shinjuku], true),
    yamanote("shibuya", "tokyo", "inner", [SHINAGAWA], true),
  ],
};
export function railRides(stationKey: string): readonly RailDemoLink[] { return Object.hasOwn(RIDES, stationKey) ? RIDES[stationKey as RailStationKey] : []; }
export function railDemoLink(stationKey: string): RailDemoLink | null { return railRides(stationKey)[0] ?? null; }

// Only the four Shinjuku-bound faces in stations/ikebukuro/data/rail/jr.json.
// JR East inner-loop order: https://media.jreast.co.jp/articles/1214
const inner = [
  { ja: "目白", en: "Mejiro" },
  { ja: "高田馬場", en: "Takadanobaba" },
  { ja: "新大久保", en: "Shin-Okubo" },
] as const;

export function platformRide(poiId: string): RailDemoLink | null {
  if (poiId === "jr-platform-1") return LINKS.ikebukuro;
  const shonan = poiId === "jr-platform-2";
  if (!shonan && poiId !== "jr-platform-5" && poiId !== "jr-platform-6") return null;
  const n = poiId.slice(-1);
  return {
    from: "ikebukuro", to: "shinjuku",
    ...(shonan
      ? { lineId: "jr-shonan-shinjuku", lineJa: "JR 湘南新宿ライン", lineEn: "JR Shonan–Shinjuku Line" } as const
      : { lineId: "jr-yamanote", lineJa: "JR 山手線内回り", lineEn: "JR Yamanote Line · Inner loop", via: inner } as const),
    platformJa: `JR 池袋駅 ${n} 番線（新宿方面）· 参考配置（未調査）`,
    platformEn: `JR Ikebukuro Station platform ${n} · Illustrative, not surveyed`,
  };
}
