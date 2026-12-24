import { floorDisplayName, instructionPoints } from "@gteki/navigation";
import type { Instruction, PolylinePoint, RouteResult } from "@gteki/navigation";
import type { EdgeMode, StationBundle } from "@gteki/schema";
import type { Lang } from "../i18n.ts";
import "./levelChanges.css";

/**
 * The route's floor changes, in walking order, as tappable chips under the route actions: where the stairs,
 * escalator or lift is. Each change comes from the route's own steps (explicit connector mode and from/to
 * floor IDs) and frames that connector, entry junction included, in the 3D overview. Nothing is invented:
 * a change that is not evidenced (unverified or synthetic edges, a floor change inside a walk, no drawn
 * points) is left out, and direction is shown only when the route's own instructions evidence it.
 */

export type LevelChangeMode = Extract<EdgeMode, "stairs" | "escalator" | "elevator" | "ramp">;

export interface LevelChange {
  mode: LevelChangeMode;
  /** Indices into route.steps covered by this connector, in traversal order (flights plus landing walks). */
  stepIndexes: number[];
  fromFloorId: string;
  toFloorId: string;
  /** Floors the connector passes on the way (landings, or a lift's intermediate stops), in order. */
  viaFloorIds: string[];
  /** Only when the route's instructions evidence it; null = not evidenced, so not shown. */
  vertical: "up" | "down" | null;
  /** The connector's polyline points, including the junction it is entered from. */
  points: PolylinePoint[];
}

const VERTICAL_MODES: ReadonlySet<EdgeMode> = new Set<EdgeMode>(["stairs", "escalator", "elevator", "ramp"]);

/** Level changes along an ok route, in traversal order; empty for a synthetic route or one without any. */
export function levelChanges(
  bundle: StationBundle,
  route: RouteResult,
  polyline: readonly PolylinePoint[],
  instructions: readonly Instruction[],
): LevelChange[] {
  if (route.synthetic) return [];
  const steps = route.steps;
  const edges = new Map(bundle.edges.map((e) => [e.id, e]));
  const floors = new Map(bundle.floors.map((f) => [f.id, f]));
  const drawn = new Set(polyline.map((p) => p.stepIndex));
  const changes: LevelChange[] = [];

  let i = 0;
  while (i < steps.length) {
    const first = steps[i]!;
    if (!VERTICAL_MODES.has(first.mode)) { i++; continue; }
    const mode = first.mode as LevelChangeMode;
    const indexes = [i];
    const visited = new Set([first.fromFloorId, first.toFloorId]);
    let end = i;
    // Extend over the same connector: directly chained flights or lift segments, and flights joined by
    // a walk across an intermediate landing (switchback stairs).
    for (;;) {
      let j = end + 1;
      while (j < steps.length && steps[j]!.mode === "walk" && steps[j]!.fromFloorId === steps[j]!.toFloorId
        && steps[j]!.fromFloorId === steps[end]!.toFloorId && floors.get(steps[j]!.fromFloorId)?.intermediate === true) j++;
      const next = steps[j];
      if (!next || next.mode !== mode || next.fromFloorId !== steps[end]!.toFloorId) break;
      // A flight back to a floor already passed (up to a mezzanine, then down again) is a change of its own.
      if (next.toFloorId !== next.fromFloorId && visited.has(next.toFloorId)) break;
      visited.add(next.toFloorId);
      for (let k = end + 1; k <= j; k++) indexes.push(k);
      end = j;
    }
    i = end + 1;

    const last = steps[end]!;
    if (first.fromFloorId === last.toFloorId) continue;
    // Only verified edges, and only steps the route line actually draws.
    if (!indexes.every((k) => edges.get(steps[k]!.edgeId)?.verification === "verified" && drawn.has(k))) continue;
    const points = instructionPoints(polyline, { stepIndexes: indexes });
    if (points.length < 2) continue;

    const via: string[] = [];
    for (const k of indexes) {
      const floor = steps[k]!.toFloorId;
      if (k !== end && floor !== first.fromFloorId && floor !== last.toFloorId && via.at(-1) !== floor) via.push(floor);
    }
    // Direction from the route's own instructions over these flights; disagreement or none = not evidenced.
    const senses = new Set<"up" | "down">();
    for (const ins of instructions) {
      if (ins.vertical && ins.kind === mode && ins.stepIndexes.some((k) => indexes.includes(k))) senses.add(ins.vertical);
    }
    const vertical = senses.size === 1 ? [...senses][0]! : null;
    changes.push({ mode, stepIndexes: indexes, fromFloorId: first.fromFloorId, toFloorId: last.toFloorId, viaFloorIds: via, vertical, points });
  }
  return changes;
}

const TEXT = {
  ja: {
    group: "階の移動（押すと3Dでその場所を表示）",
    mode: { stairs: "階段", escalator: "エスカレーター", elevator: "エレベーター", ramp: "スロープ" },
    vertical: { up: "上り", down: "下り" },
    label: (mode: string, from: string, to: string, vertical: string | null, via: string[]) =>
      `${mode}：${from}から${to}へ${vertical ? `（${vertical}）` : ""}${via.length ? `、${via.join("・")}経由` : ""}。3Dで場所を表示`,
  },
  en: {
    group: "Level changes (tap to show the spot in 3D)",
    mode: { stairs: "Stairs", escalator: "Escalator", elevator: "Lift", ramp: "Ramp" },
    vertical: { up: "up", down: "down" },
    label: (mode: string, from: string, to: string, vertical: string | null, via: string[]) =>
      `${mode} from ${from} to ${to}${vertical ? `, ${vertical}` : ""}${via.length ? `, via ${via.join(", ")}` : ""}. Show in 3D`,
  },
} as const;

/** Small line icons on a 16 px grid, in currentColor, hidden from assistive tech (the button label says it). */
const ICONS: Record<LevelChangeMode, string> = {
  stairs: "M2 13.5h3v-3h3v-3h3v-3h3",
  escalator: "M1.5 13.5h3l7-8h3M1.5 10h2l6-7h5",
  elevator: "M3.5 2.5h9v11h-9zM8 4.5 6.2 6.8h3.6zM8 11.5 6.2 9.2h3.6z",
  ramp: "M1.5 13.5h13v-5z",
};

function modeIcon(mode: LevelChangeMode): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  svg.classList.add("level-change-icon");
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", ICONS[mode]);
  svg.append(path);
  return svg;
}

/**
 * Append the strip of level changes to the route card (nothing when the route has none). A tap only frames
 * that connector in the overview through `focus`; it never starts the guide, changes the route or moves the avatar.
 */
export function appendLevelChanges(
  card: HTMLElement,
  bundle: StationBundle,
  route: RouteResult,
  polyline: readonly PolylinePoint[],
  instructions: readonly Instruction[],
  lang: Lang,
  focus: (points: PolylinePoint[]) => void,
): void {
  const changes = levelChanges(bundle, route, polyline, instructions);
  if (changes.length === 0) return;
  const t = TEXT[lang];
  const floors = new Map(bundle.floors.map((f) => [f.id, f]));
  const name = (id: string) => floorDisplayName(floors.get(id), lang);
  const strip = document.createElement("div");
  strip.className = "level-changes";
  strip.setAttribute("role", "group");
  strip.setAttribute("aria-label", t.group);
  for (const change of changes) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `level-change level-change-${change.mode}`;
    button.dataset.mode = change.mode;
    button.dataset.steps = change.stepIndexes.join(",");
    const from = name(change.fromFloorId), to = name(change.toFloorId);
    const label = t.label(t.mode[change.mode], from, to, change.vertical ? t.vertical[change.vertical] : null, change.viaFloorIds.map(name));
    button.setAttribute("aria-label", label);
    button.title = label;
    const floorsText = document.createElement("span");
    floorsText.className = "level-change-floors";
    floorsText.textContent = `${from} → ${to}`;
    button.append(modeIcon(change.mode), floorsText);
    if (change.vertical) {
      const sense = document.createElement("span");
      sense.className = "level-change-sense";
      sense.setAttribute("aria-hidden", "true");
      sense.textContent = change.vertical === "up" ? "↑" : "↓";
      button.append(sense);
    }
    button.addEventListener("click", () => {
      for (const other of strip.querySelectorAll(".level-change.is-focused")) other.classList.remove("is-focused");
      button.classList.add("is-focused");
      focus(change.points);
    });
    strip.append(button);
  }
  card.append(strip);
}
