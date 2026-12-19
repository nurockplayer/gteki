import type { Poi, StationBundle } from "@gteki/schema";
import type { ExplorerPose } from "../explorer/explorer.ts";
import type { Lang } from "../i18n.ts";
import { arrowRotationDeg, toMinimap } from "./minimapGeometry.ts";
import { poiNoteText } from "./noRouteText.ts";
import { endsAtTopStep, surveyAnchors, type SurveyAnchor } from "./surveyAnchors.ts";

type Nearby = { exit: SurveyAnchor; metres: number; bearing: number };
const degrees = (n: number) => `${(Math.round(n) + 360) % 360}°`;

function svg(name: string, attrs: Record<string, string | number>, text?: string) {
  const item = document.createElementNS("http://www.w3.org/2000/svg", name);
  for (const [key, value] of Object.entries(attrs)) item.setAttribute(key, String(value));
  if (text) item.textContent = text;
  return item;
}

/** North up. Fit the actual player and three nearby markers, leaving a separate strip for the scale. */
function diagram(pose: ExplorerPose, nearby: Nearby[], lang: Lang) {
  const map = svg("svg", { viewBox: "0 0 320 158", class: "top-step-map", "aria-hidden": "true" });
  const offsets = nearby.map(({ exit }) => toMinimap(exit.east, exit.north, pose, "north-up", 1));
  const xs = [0, ...offsets.map(p => p.x)], ys = [0, ...offsets.map(p => p.y)];
  const width = Math.max(...xs) - Math.min(...xs), height = Math.max(...ys) - Math.min(...ys);
  const m = Math.max(width / 254, height / 98, 0.2);
  const x = 148 - (Math.min(...xs) + width / 2) / m, y = 68 - (Math.min(...ys) + height / 2) / m;
  const scale = m < 0.4 ? 10 : 20, bar = scale / m;
  const grid = svg("g", { stroke: "#98bbd1", opacity: 0.13 });
  for (let i = x % bar; i < 320; i += bar) grid.append(svg("path", { d: `M${i} 0v158` }));
  for (let j = y % bar; j < 158; j += bar) grid.append(svg("path", { d: `M0 ${j}h320` }));
  map.append(grid,
    svg("text", { x: 300, y: 17, "text-anchor": "middle" }, "N"),
    svg("path", { d: "M300 21l5 14-5-3-5 3z", fill: "currentColor" }),
    svg("path", { d: `M14 139v5h${bar}v-5`, fill: "none", stroke: "currentColor", "stroke-width": 2 }),
    svg("text", { x: 22 + bar, y: 148 }, `${scale} m`));
  for (const [i, p] of offsets.entries()) {
    const marker = svg("g", { transform: `translate(${x + p.x / m} ${y + p.y / m})`, "data-exit": nearby[i]!.exit.id });
    marker.append(svg("circle", { r: 10.5, fill: "#ffdc8f" }),
      svg("text", { y: 4.5, "text-anchor": "middle", fill: "#14202b" }, nearby[i]!.exit.short[lang]));
    map.append(marker);
  }
  const here = svg("g", { transform: `translate(${x} ${y})`, class: "top-step-player" });
  here.append(svg("circle", { r: 13, fill: "#264739", stroke: "#baf468" }),
    svg("path", { d: "M0 -10L7 8 0 5 -7 8Z", fill: "#baf468", transform: `rotate(${arrowRotationDeg(pose, "north-up")})` }));
  map.append(here);
  return map;
}

function details(body: HTMLElement, pose: ExplorerPose | null, at: SurveyAnchor, exits: SurveyAnchor[], lang: Lang, note: string) {
  const ja = lang === "ja";
  const span = (cls: string, text: string) => {
    const s = document.createElement("span");
    s.className = cls; s.textContent = text;
    return s;
  };
  body.replaceChildren();
  // The camera and nearby street blocks are not location evidence. Use the avatar's guide pose only at this landing.
  if (pose?.mode === "guide" && Math.hypot(at.east - pose.east, at.north - pose.north) <= 1 &&
      Math.abs(at.tp - pose.up) <= 0.3 && Number.isFinite(pose.headingDeg)) {
    const neighbours = exits.filter(exit => exit !== at).map(exit => {
      const e = exit.east - pose.east, n = exit.north - pose.north;
      return { exit, metres: Math.hypot(e, n), bearing: Math.atan2(e, n) * 180 / Math.PI };
    }).filter(p => p.metres <= 120).sort((a, b) => a.metres - b.metres).slice(0, 3);
    if (neighbours.length) {
      const heading = degrees(pose.headingDeg);
      body.append(span("top-step-heading", ja ? `ゲーム内の現在地 · 向き ${heading}（北＝0°）` : `You in game · Facing ${heading} (N = 0°)`),
        diagram(pose, neighbours, lang));
      const list = document.createElement("ul");
      for (const { exit, metres, bearing } of neighbours) {
        const item = document.createElement("li");
        item.append(span("top-step-number", exit.label[lang]), span("", `${Math.round(metres)} m · ${degrees(bearing)}`));
        list.append(item);
      }
      body.append(list, span("top-step-limit", ja ? "直線距離です。地上の経路案内はありません。" : "Straight-line distances. No street route."));
    }
  }
  body.append(span("top-step-note", note));
  body.scrollTop = 0;
}

/** The arrival card's existing information disclosure. No planner, camera or floor selection changes. */
export function topStepInfo(bundle: StationBundle, poi: Poi, lang: Lang, note: string, getPose: () => ExplorerPose | null) {
  if (bundle.station.id !== "ikebukuro" || poi.floorId !== "street" || !bundle.pois.includes(poi) ||
      poiNoteText(poi, lang, "modeled_end") !== note || !endsAtTopStep(poi)) return null;
  const exits = surveyAnchors(bundle).filter(a => a.kind === "exit");
  const at = exits.find(a => a.id === poi.id);
  if (!at) return null;
  const panel = document.createElement("div"), toggle = document.createElement("button"), body = document.createElement("div");
  panel.className = "top-step-info";
  toggle.type = "button";
  toggle.className = "hud-instruction guide-card";
  const label = document.createElement("span"), cue = document.createElement("span"), icon = document.createElement("span");
  label.className = "guide-card-line";
  label.textContent = lang === "ja" ? `${at.short.ja}番出口の最上段です` : `Exit ${at.short.en} · At the top step`;
  const nearby = lang === "ja" ? "周辺の出口と通行の注意" : "Nearby exits & access notes";
  cue.textContent = nearby;
  label.append(cue);
  icon.className = "guide-card-icon";
  icon.setAttribute("aria-hidden", "true");
  icon.textContent = "ⓘ";
  toggle.append(label, icon);
  body.id = "top-step-directions";
  body.hidden = true;
  body.tabIndex = 0;
  body.setAttribute("role", "region");
  body.setAttribute("aria-label", nearby);
  toggle.setAttribute("aria-controls", body.id);
  toggle.setAttribute("aria-expanded", "false");
  const expand = (open: boolean) => {
    if (open) details(body, getPose(), at, exits, lang, note);
    body.hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
    cue.textContent = open ? (lang === "ja" ? "周辺の案内を閉じる" : "Hide nearby exits") : nearby;
    icon.textContent = open ? "×" : "ⓘ";
    if (!open) toggle.focus({ preventScroll: true });
  };
  toggle.addEventListener("click", () => expand(body.hidden === true));
  panel.addEventListener("keydown", e => {
    if (body.hidden) return;
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); expand(false); }
    if (e.target === body && ["PageUp", "PageDown", "Home", "End", "ArrowUp", "ArrowDown"].includes(e.key)) e.stopPropagation();
  });
  panel.append(toggle, body);
  return panel;
}
