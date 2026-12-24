/** Fine line icons for the first-screen HUD: 20 px grid, 1.5 px stroke in currentColor, hidden from AT. */
const PATHS = {
  /** A walked path that turns and ends in an arrowhead: the guide. */
  walk: "M4 16.5h4.5a2.5 2.5 0 0 0 2.5-2.5V8.5A2.5 2.5 0 0 1 13.5 6H16M13.5 3.5 16 6l-2.5 2.5",
  /** An isometric slab with a floor below it: the whole-station 3D map. */
  overview: "M10 3.5 16.5 7 10 10.5 3.5 7zM3.5 10.5 10 14l6.5-3.5M3.5 14 10 17.5l6.5-3.5",
  /** A lens and handle: search and route. */
  search: "M8.5 3.5a5 5 0 1 0 0 10 5 5 0 0 0 0-10zM12.2 12.2l4.3 4.3",
  /** Two stacked plates: a layer over the verified map. */
  layers: "M10 4 17 8l-7 4-7-4zM3 12l7 4 7-4",
  /** Three flat floor plates stacked in elevation: a department store's floors. */
  floors: "M5.5 3.5h9l2 2.5h-13zM5.5 9h9l2 2.5h-13zM5.5 14.5h9l2 2.5h-13z",
} as const;

export type HudIcon = keyof typeof PATHS;

export function hudIcon(name: HudIcon): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 20 20");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  svg.classList.add("hud-icon", `hud-icon-${name}`);
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", PATHS[name]);
  svg.append(path);
  return svg;
}
