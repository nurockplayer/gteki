import { crossingRequest } from "./stationCrossing.ts";

/** The two real stations with a clean first-screen landing. Each opens at an existing scene pose. */
export const LANDING_STATIONS = ["shinjuku", "ikebukuro"] as const;
export type LandingStation = typeof LANDING_STATIONS[number];

/** The station switch, in the Yamanote inner loop's order from Tokyo. */
export const SWITCH_STATIONS = ["tokyo", "ikebukuro", "shinjuku", "shibuya"] as const;
/** Trial stations the switch offers while the build carries their entry; Shin-koenji stays link-only. */
export const SWITCH_TRIAL_STATIONS = ["koenji"] as const;
export type SwitchStation = typeof SWITCH_STATIONS[number] | typeof SWITCH_TRIAL_STATIONS[number];

/** The switch's link: a landing, or for a station without one its own opening walk. */
export function stationHref(station: SwitchStation, lang: string, preview: boolean, hash = ""): string {
  if (isLandingStation(station)) return landingHref(station, lang, preview, hash);
  return `?${new URLSearchParams({ station, ...(!preview && { next: "0" }), lang })}${hash}`;
}

/** The text directory (`directorySearch.ts`): search without the 3D view. */
export function directoryHref(station: string, lang: string, next: boolean, hash = ""): string {
  return `?${new URLSearchParams({ directory: "1", station, ...(!next && { next: "0" }), lang })}${hash}`;
}

export function isLandingStation(key: string | null | undefined): key is LandingStation {
  return (LANDING_STATIONS as readonly string[]).includes(key ?? "");
}

/**
 * Which landing a URL opens, or null for deep links and legacy views. Shinjuku lands inside at ticket gate 1 on
 * B1; Ikebukuro at Central 2 (`c_g2`, the `jump=central` pose), both for an explicit `jump=central` and for a bare
 * `?station=ikebukuro` with no `jump` and no `open`. Any other jump (sunshine) or `open=` keeps its own view.
 */
export function landingFor(params: URLSearchParams): LandingStation | null {
  if (crossingRequest(params) || params.get("open") === "search" || params.has("from") || params.has("to")) return null;
  // An inspector link restores its own camera view.
  if (params.get("inspect") === "1" && params.has("view")) return null;
  // Stationless world and exterior-look links predate the Ikebukuro home.
  const station = params.get("station") ?? (params.get("open") === "world" || params.has("look") ? "shinjuku" : "ikebukuro");
  if (station === "shinjuku") return "shinjuku";
  if (station !== "ikebukuro") return null;
  const jump = params.get("jump");
  if (jump === "central") return "ikebukuro";
  return jump === null && !params.has("open") ? "ikebukuro" : null;
}

/** A full-page link to a station's landing in the default walk or the old one (`next=0`). */
export function landingHref(station: LandingStation, lang: string, preview: boolean, hash = ""): string {
  const p = new URLSearchParams({ station });
  if (!preview) p.set("next", "0");
  if (station === "ikebukuro") p.set("jump", "central");
  p.set("lang", lang);
  return `?${p}${hash}`;
}

/** The Explorer home: the default Ikebukuro landing in the current language. Never the rally. */
export function homeHref(lang: string, next = true): string {
  return `./?${new URLSearchParams({ lang, ...(next ? {} : { next: "0" }) })}`;
}

/**
 * Only a visit that came from the rally offers the way back to it: an explicit `returnLang` or a `#stamps=` hash.
 * `next=1` alone is the real-station preview layer, not game context.
 */
export function hasGameContext(params: URLSearchParams, hash: string): boolean {
  return params.has("returnLang") || hash.startsWith("#stamps=");
}

/**
 * The trip the rally menu's route shortcut opens in the Explorer, or null for no shortcut: the old Ikebukuro walk
 * (`next=0`) has no JR platform 6 to route to.
 */
export function rallyTrip(station: LandingStation, next: boolean): { from: string; to: string } | null {
  if (station === "shinjuku") return { from: "poi:gate:1", to: "poi:platform:oedo" };
  return next ? { from: "jr-central-gate-1", to: "jr-platform-6" } : null;
}
