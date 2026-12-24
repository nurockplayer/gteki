// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import type { Lang } from "../i18n.ts";
import "./centralRetrace.css";

/** off: left the route by hand. return: the guide is walking back. paused: that walk is on hold. away: on the route, the wrong way. */
export type RetraceMode = "off" | "return" | "paused" | "away" | "blocked";

// A pictogram, not a map: four footprints between the route line (a flag for the destination
// when walking away) and the walker. It has no arrowhead and stands for no real bearing.
const step = (x: number, y: number, turn: number) =>
  `<g class="central-retrace-step" transform="rotate(${turn} ${x} ${y})">` +
  `<ellipse cx="${x}" cy="${y}" rx="3.2" ry="1.9"/><circle cx="${x - 4.4}" cy="${y}" r="1.2"/></g>`;
const art = `<svg class="central-retrace-art" viewBox="0 0 56 24" aria-hidden="true" focusable="false">` +
  `<rect class="central-retrace-line" x="2" y="4" width="3" height="16" rx="1.5"/>` +
  `<path class="central-retrace-goal" d="M2 4.5h1.6v15H2zM3.6 5l5.6 2.6-5.6 2.6z"/>` +
  `<g>${step(16, 8.5, -8)}${step(24.5, 15.5, 8)}${step(33, 8.5, -8)}${step(41.5, 15.5, 8)}</g>` +
  `<g class="central-retrace-you"><circle cx="51" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="1.6"/>` +
  `<circle cx="51" cy="12" r="1"/></g>` +
  `<path class="central-retrace-pause" d="M48.4 8.5h1.9v7h-1.9zM51.7 8.5h1.9v7h-1.9z"/></svg>`;

const captions: Record<RetraceMode, Record<Lang, string>> = {
  off: { ja: "足あとをたどるとルートに戻れます。", en: "Your footsteps lead back to the route." },
  return: { ja: "ガイドが足あとをたどっています。", en: "The guide is retracing your footsteps." },
  paused: { ja: "足あとをたどる途中で一時停止中です。", en: "Paused partway back along your footsteps." },
  blocked: { ja: "自動案内を停止しました。周囲をご確認ください。", en: "Guide stopped. Check your surroundings." },
  away: { ja: "この方向は目的地から離れていきます。", en: "This way leads away from your destination." },
};
const units: Record<Lang, string> = { ja: "戻る距離", en: "to retrace" };

/**
 * The way-back row of the route card, under its cue. It only describes: no button, no live
 * region, and one set of nodes that is written to only when the mode, whole metre or language changes.
 */
export function centralRetrace() {
  const el = document.createElement("div");
  el.className = "central-retrace";
  el.hidden = true;
  el.innerHTML = art + `<span class="central-retrace-caption"></span>` +
    `<span class="central-retrace-left"><strong></strong><small></small></span>`;
  const caption = el.children[1]!, left = el.children[2] as HTMLElement;
  const metres = left.children[0]!, unit = left.children[1]!;
  const write = (node: Element, text: string) => { if (node.textContent !== text) node.textContent = text; };
  let last = "";
  return {
    el,
    /** `meters` is what is left of the walked trail. It is rounded up, and left out when walking away or at zero. */
    update(mode: RetraceMode | null, meters: number, lang: Lang): void {
      const m = mode && mode !== "away" && meters > 0 && Number.isFinite(meters) ? Math.ceil(meters) : 0;
      const key = mode ? mode + m + lang : "";
      if (key === last) return;
      last = key;
      if (el.hidden === !!mode) el.hidden = !mode;
      if (!mode) return;
      if (el.dataset.mode !== mode) el.dataset.mode = mode;
      write(caption, captions[mode][lang]);
      if (left.hidden === !!m) left.hidden = !m;
      if (!m) return;
      write(metres, m + " m");
      write(unit, units[lang]);
    },
  };
}
