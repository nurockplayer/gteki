/** The two real stations with a clean first-screen landing. Each opens at an existing scene pose. */
export const LANDING_STATIONS = ["shinjuku", "ikebukuro"] as const;
export type LandingStation = typeof LANDING_STATIONS[number];

export function isLandingStation(key: string | null | undefined): key is LandingStation {
  return (LANDING_STATIONS as readonly string[]).includes(key ?? "");
}

/**
 * Which landing a URL opens, or null for deep links and legacy views. Shinjuku lands on its Exit 1
 * walk; Ikebukuro only with the existing `jump=central` pose, so a bare `?station=ikebukuro` stays the overview.
 */
export function landingFor(params: URLSearchParams): LandingStation | null {
  if (params.get("open") === "search" || params.has("from") || params.has("to")) return null;
  const station = params.get("station") ?? "shinjuku";
  if (station === "shinjuku") return "shinjuku";
  return station === "ikebukuro" && params.get("jump") === "central" ? "ikebukuro" : null;
}

/** A full-page link to a station's landing, optionally in the `next=1` preview. */
export function landingHref(station: LandingStation, lang: string, preview: boolean, hash = ""): string {
  const p = new URLSearchParams({ station });
  if (preview) p.set("next", "1");
  if (station === "ikebukuro") p.set("jump", "central");
  p.set("lang", lang);
  return `?${p}${hash}`;
}

/** The Explorer home: the default Shinjuku landing in the current language. Never the rally. */
export function homeHref(lang: string): string {
  return `./?${new URLSearchParams({ lang })}`;
}

/**
 * Only a visit that came from the rally offers the way back to it: an explicit `returnLang` or a `#stamps=` hash.
 * `next=1` alone is the real-station preview layer, not game context.
 */
export function hasGameContext(params: URLSearchParams, hash: string): boolean {
  return params.has("returnLang") || hash.startsWith("#stamps=");
}
