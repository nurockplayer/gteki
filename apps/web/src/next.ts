/** The two landings default to the next walk (also used by index.html for their posters).
 * Tokyo and Shibuya still opt in. During a ride the URL can still name the departure station. */
export const nextRequested = (params: URLSearchParams, station = params.get("station")): boolean =>
  station === "tokyo" || station === "shibuya" ? params.get("next") === "1" : params.get("next") !== "0";
