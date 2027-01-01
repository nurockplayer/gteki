/** Every ride between the four stations. Loaded on request: the first page load must not carry it. */
import { hasRailRides, LINKS, NAMES, type RailDemoLink, type RailStationKey } from "./railTravel.ts";

const stop = (ja: string, en: string) => ({ ja, en });
const UENO = stop("上野", "Ueno"), SHINAGAWA = stop("品川", "Shinagawa"), HARAJUKU = stop("原宿", "Harajuku");
// JR East: https://www.jreast.co.jp/equipment/equipment_1/wheelchair/pdf/yamanote.pdf
const YOYOGI_INNER = { ...NAMES.yoyogi, alight: { to: "yoyogi", arrivalNode: "platform-2" } } as const;
const SHIBUYA_SHINAGAWA = stop("渋谷・品川", "Shibuya and Shinagawa");
const KANDA = stop("神田", "Kanda"), OCHANOMIZU = stop("御茶ノ水", "Ochanomizu"), YOTSUYA = stop("四ツ谷", "Yotsuya");
type Loop = "inner" | "outer";
/**
 * Yamanote loop direction and published track. Inner (内回り) runs Tokyo, Ueno, Ikebukuro, Shinjuku, Shibuya, Shinagawa, Tokyo.
 * Tokyo: https://timetables.jreast.co.jp/2611/timetable/tt1039/1039120.html (4 inner, 5 outer). Shinjuku and Ikebukuro: their
 * station data. Shibuya's numbers are not confirmed from an official page, so none is shown.
 */
const TRACKS: Record<Exclude<RailStationKey, "koenji">, Record<Loop, string | null>> = {
  yoyogi: { inner: "2", outer: "1" },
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
function yamanote(from: Exclude<RailStationKey, "koenji">, to: RailStationKey, loop: Loop, via: readonly { ja: string; en: string }[], abridged?: true): RailDemoLink {
  const node = ARRIVE[to]?.[loop];
  return {
    from, to, lineId: "jr-yamanote", lineJa: loop === "inner" ? "JR 山手線内回り" : "JR 山手線外回り", lineEn: `JR Yamanote Line · ${loop === "inner" ? "Inner" : "Outer"} loop`,
    via, ...boardAt(from, TRACKS[from][loop], via[0] ?? NAMES[to]), ...(abridged && { abridged }), ...(node && { arrivalNode: node }),
  };
}
/** A boarded South Gate train overrides the general picker’s faster line for this pair.
 * JR East loop order: https://media.jreast.co.jp/articles/1214 */
export function southPlatformRide(no: 14 | 15): RailDemoLink {
  if (no === 15) return {
    ...yamanote("shinjuku", "ikebukuro", "outer", [stop("新大久保", "Shin-Okubo"), stop("高田馬場", "Takadanobaba"), stop("目白", "Mejiro")]),
    ...boardAt("shinjuku", "15", stop("池袋・上野", "Ikebukuro and Ueno")), arrivalNode: "jr-island-7-8",
  };
  return {
    ...yamanote("shinjuku", "tokyo", "inner", [
      YOYOGI_INNER, HARAJUKU, NAMES.shibuya, stop("恵比寿", "Ebisu"), stop("目黒", "Meguro"), stop("五反田", "Gotanda"),
      stop("大崎", "Osaki"), SHINAGAWA, stop("高輪ゲートウェイ", "Takanawa Gateway"), stop("田町", "Tamachi"),
      stop("浜松町", "Hamamatsucho"), stop("新橋", "Shimbashi"), stop("有楽町", "Yurakucho"),
    ]),
    ...boardAt("shinjuku", "14", SHIBUYA_SHINAGAWA),
  };
}

/** The caller must restore the South walk at track 15, never the default Oedo spawn. */
export function yoyogiReturnRide(originNode: string): RailDemoLink | null {
  if (originNode !== "platform-1") return null;
  return { ...yamanote("yoyogi", "shinjuku", "outer", []), arrivalNode: "platform-15" };
}

export function yoyogiOnwardRide(originNode: string): RailDemoLink | null {
  if (originNode !== "platform-2") return null;
  const service = southPlatformRide(14);
  return {
    ...service, from: "yoyogi", via: service.via!.slice(1),
    ...boardAt("yoyogi", TRACKS.yoyogi.inner, SHIBUYA_SHINAGAWA),
  };
}

const NAKANO = stop("中野", "Nakano");
const chuo = (from: RailStationKey, to: RailStationKey, via: readonly { ja: string; en: string }[], track: string, arrivalNode?: string): RailDemoLink => ({
  from, to, lineId: "jr-chuo-rapid", lineJa: "JR 中央線快速", lineEn: "JR Chuo Line Rapid", via, ...boardAt(from, track, NAMES[to]), ...(arrivalNode && { arrivalNode }),
});
/** Koenji ⇄ Shinjuku on the Chuo Rapid, shown as one stop at Nakano. Track and arrival node come from the boarding face. */
export function chuoKoenjiRide(from: "koenji" | "shinjuku", to: "koenji" | "shinjuku", track: string, arrivalNode: string): RailDemoLink {
  return chuo(from, to, [NAKANO], track, arrivalNode);
}
/** Every ride out of a station, best known line first. Rides are scenes: none carries a time. */
const RIDES: Record<Exclude<RailStationKey, "yoyogi" | "koenji">, readonly RailDemoLink[]> = {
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
    yamanote("shinjuku", "shibuya", "inner", [YOYOGI_INNER, HARAJUKU]),
    chuo("shinjuku", "tokyo", [YOTSUYA, OCHANOMIZU, KANDA], "7・8", "west-c"),
  ],
  shibuya: [
    yamanote("shibuya", "shinjuku", "outer", [HARAJUKU, NAMES.yoyogi]),
    yamanote("shibuya", "ikebukuro", "outer", [NAMES.shinjuku], true),
    yamanote("shibuya", "tokyo", "inner", [SHINAGAWA], true),
  ],
};
export function railRides(stationKey: string): readonly RailDemoLink[] { return hasRailRides(stationKey) ? RIDES[stationKey] : []; }
export function railDemoLink(stationKey: string): RailDemoLink | null { return railRides(stationKey)[0] ?? null; }
