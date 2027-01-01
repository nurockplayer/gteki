/** A deliberately separate, demo-only rail layer. It must never alter pedestrian graph truth. */
import { arrivalVoiceClip, type VoiceClipKey } from "../../../../stations/shared/voice.ts";

export type RailStationKey = "ikebukuro" | "shinjuku" | "tokyo" | "shibuya" | "yoyogi" | "koenji";

/** The single recorded arrival announcement for each supported destination. */
export function railArrivalClip(station: RailStationKey): VoiceClipKey {
  const clip = arrivalVoiceClip(station);
  if (!clip) throw new Error(`no arrival voice clip for ${station}`);
  return clip;
}
export type RailAlight = { readonly to: RailStationKey; readonly arrivalNode: string };
/** Where the rider boarded: the same track, door and car the walker pressed, for placing them on arrival. */
export interface RailBoarding {
  readonly track: number;
  readonly door: number;
  readonly car?: number;
  readonly service: string | symbol;
}

export interface RailDemoLink {
  readonly from: RailStationKey;
  readonly to: RailStationKey;
  readonly lineId: "jr-saikyo" | "jr-shonan-shinjuku" | "jr-yamanote" | "jr-chuo-rapid";
  readonly lineJa: string;
  readonly lineEn: string;
  readonly via?: readonly { ja: string; en: string; alight?: RailAlight }[];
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
export const LINKS: Record<"ikebukuro" | "shinjuku", RailDemoLink> = {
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

export const NAMES: Record<RailStationKey, { ja: string; en: string }> = {
  ikebukuro: { ja: "池袋", en: "Ikebukuro" }, shinjuku: { ja: "新宿", en: "Shinjuku" },
  tokyo: { ja: "東京", en: "Tokyo" }, shibuya: { ja: "渋谷", en: "Shibuya" },
  yoyogi: { ja: "代々木", en: "Yoyogi" },
  koenji: { ja: "高円寺", en: "Koenji" },
};
export function railStationName(station: RailStationKey, lang: "ja" | "en"): string { return NAMES[station][lang]; }

/** Station-wide picker only. Yoyogi's return requires boarding at track 1; Koenji's ride starts at a platform 4 door. */
export function hasRailRides(station: string): station is Exclude<RailStationKey, "yoyogi" | "koenji"> {
  return station !== "yoyogi" && station !== "koenji" && Object.hasOwn(NAMES, station);
}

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
