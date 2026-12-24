/**
 * Overview compass and scale (2026-12-16 JST). A small plaque on the real-coordinate station overview (Shinjuku and
 * Ikebukuro, full map, zoomed place or station level): a north-up needle that turns with the orbit camera and a 1/2/5
 * metric bar calibrated at the orbit focus. The renderer frame is ENU with +x east and -z north (`@gteki/geo`), so
 * true north is -z.
 *
 * The bar is measured along the screen horizontal through the focus, from the camera's own projection and the canvas's
 * CSS width (never the drawing buffer), and is marked "~": it holds near the focus only, not at other depths. A view
 * too close to the horizon has no single local scale, so the bar is hidden there.
 *
 * Tapping the 44 px dial turns the heading to north around the same target, at the same distance and pitch. Nothing
 * is refitted. The turn is stepped by the explorer's own frame loop, a reduced-motion visitor gets it at once, and any
 * orbit, pan or zoom stops it. The plaque sits at the top right of the view, beside the map controls. It moves beside
 * a right rail or under a row, and is hidden when no place is free, outside the overview, and while the boot card, the
 * cold open, the store directory, a modal dialog or a QA capture (held frames) is shown. It is redrawn only when the
 * camera, the viewport or the surrounding UI changes.
 */
import * as THREE from "three";
import "./overviewCompass.css";

const TAU = Math.PI * 2;
const DEG = 180 / Math.PI;

/** Angle wrapped to (-π, π]. */
export function wrapAngle(a: number): number {
  const w = a - TAU * Math.floor((a + Math.PI) / TAU);
  return w <= -Math.PI ? w + TAU : w;
}

/**
 * Compass heading of a renderer-frame look direction: degrees clockwise from true north in [0, 360). East is +x and
 * north is -z. Null when the direction has no horizontal part (straight down or up).
 */
export function viewHeadingDeg(dx: number, dz: number): number | null {
  if (dx * dx + dz * dz < 1e-12) return null;
  const deg = Math.atan2(dx, -dz) * DEG;
  return deg < 0 ? deg + 360 : deg >= 360 ? deg - 360 : deg;
}

/** Clockwise screen rotation (degrees, (-180, 180]) that turns a north-up needle to north for a view on `headingDeg`. */
export function needleDeg(headingDeg: number): number {
  return wrapAngle(-headingDeg / DEG) * DEG;
}

/**
 * CSS pixels per metre for a segment along the screen horizontal at view depth `depthM`. `projX` is the projection
 * matrix's x scale (`elements[0]`, which includes fov, aspect and zoom), and NDC x spans the canvas's CSS width. The
 * device pixel ratio does not enter. Null when there is no positive, finite value.
 */
export function pixelsPerMetre(projX: number, cssWidth: number, depthM: number): number | null {
  if (!(projX > 0) || !(cssWidth > 0) || !(depthM > 0)) return null;
  const ppm = (projX * cssWidth) / 2 / depthM;
  return Number.isFinite(ppm) ? ppm : null;
}

/** The shortest and longest lengths the bar may name, in metres. */
export const SCALE_RANGE_M = { min: 0.1, max: 10_000 } as const;

/**
 * The longest 1, 2 or 5 × 10^k metres that fits in `maxPx` at `ppm`. The bar then fills 40-100% of its room. Null
 * outside SCALE_RANGE_M or without a scale.
 */
export function niceScaleMetres(ppm: number, maxPx: number): number | null {
  if (!(ppm > 0) || !(maxPx > 0) || !Number.isFinite(ppm)) return null;
  const limit = maxPx / ppm;
  const k = Math.floor(Math.log10(limit));
  const base = 10 ** k;
  // A hair of slack so an exact 2 or 5 (limit / base rounding to 4.9999…) still picks its own step.
  const lead = (limit / base) * (1 + 1e-9);
  const metres = (lead >= 5 ? 5 : lead >= 2 ? 2 : 1) * base;
  return metres >= SCALE_RANGE_M.min - 1e-12 && metres <= SCALE_RANGE_M.max ? metres : null;
}

/** "~20 m", "~1 km", "~50 cm". The tilde says that the length holds only near the view centre. */
export function scaleText(metres: number): string {
  if (metres >= 1000) return `~${+(metres / 1000).toPrecision(3)} km`;
  if (metres >= 1) return `~${+metres.toPrecision(3)} m`;
  return `~${Math.round(metres * 100)} cm`;
}

/** Device-pixel snap of a CSS length, so the bar's ends stay crisp at any DPR. */
export function snapPx(px: number, dpr: number): number {
  const r = dpr > 0 && Number.isFinite(dpr) ? dpr : 1;
  return Math.round(px * r) / r;
}

/**
 * The lowest view elevation (degrees above the horizon) at which one local scale is offered. Lower than this, the
 * ground's depth changes too fast across the view for any single bar to hold.
 */
export const SCALE_MIN_ELEVATION_DEG = 20;

/** What the plaque shows for one camera: the needle's rotation, and the bar's length in metres and CSS px (or none). */
export interface CompassReading { needleDeg: number | null; metres: number | null; px: number }

/**
 * Read the needle and the scale bar from a camera and its orbit focus. Fills `out` without allocating. `barPx` is the
 * bar's room in CSS px, 0 for no bar. `cssWidth` is the canvas's CSS width.
 */
export function readCompass(camera: THREE.PerspectiveCamera, target: THREE.Vector3, cssWidth: number, barPx: number, out: CompassReading): CompassReading {
  const { x, y, z, w } = camera.quaternion;
  // The camera's look direction: its local -Z through the quaternion (minus the rotation matrix's third column).
  const fx = -2 * (x * z + w * y);
  const fy = -2 * (y * z - w * x);
  const fz = -(1 - 2 * (x * x + y * y));
  const heading = viewHeadingDeg(fx, fz);
  out.needleDeg = heading === null ? null : needleDeg(heading);
  out.metres = null;
  out.px = 0;
  if (barPx <= 0) return out;
  const p = camera.position;
  const depth = (target.x - p.x) * fx + (target.y - p.y) * fy + (target.z - p.z) * fz;
  const elevation = Math.asin(THREE.MathUtils.clamp(-fy, -1, 1)) * DEG;
  if (elevation < SCALE_MIN_ELEVATION_DEG) return out;
  const ppm = pixelsPerMetre(camera.projectionMatrix.elements[0]!, cssWidth, depth);
  const metres = ppm === null ? null : niceScaleMetres(ppm, barPx);
  if (metres === null || ppm === null) return out;
  out.metres = metres;
  out.px = metres * ppm;
  return out;
}

/** The north reset's length: 0.35 s for a small turn up to 0.75 s for a half turn. */
export function resetDuration(turnRad: number): number {
  return 0.35 + 0.4 * Math.min(1, Math.abs(turnRad) / Math.PI);
}

/** Orbit azimuth during the reset: from `theta0` (already wrapped, so the short way round) to 0, eased in and out. */
export function resetTheta(theta0: number, elapsed: number, duration: number): number {
  const t = duration > 0 ? THREE.MathUtils.clamp(elapsed / duration, 0, 1) : 1;
  const e = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
  return theta0 * (1 - e);
}

/**
 * Ends an OrbitControls glide: the damped rotation and pan it keeps applying after a release. three r186 keeps them
 * in `_sphericalDelta` and `_panOffset`. A field that is missing is skipped.
 */
export function stopOrbitGlide(orbit: object): void {
  const o = orbit as { _sphericalDelta?: { set(r: number, p: number, t: number): unknown }; _panOffset?: { set(x: number, y: number, z: number): unknown } };
  o._sphericalDelta?.set(0, 0, 0);
  o._panOffset?.set(0, 0, 0);
}

// ---- Placement ------------------------------------------------------------------------------------------------

export interface Rect { x: number; y: number; w: number; h: number }

/** One plaque shape: its box (CSS px) and how much room it gives the bar (0: dial only). `penalty` ranks shapes. */
export interface CompassLayout { kind: "row" | "stack" | "dial"; w: number; h: number; barPx: number; penalty: number }

/** The dial's tap target (CSS px). */
export const COMPASS_DIAL_PX = 44;
const ROW_BAR_PX = 84;
const STACK_BAR_PX = 52;
/** A view this wide or narrower is a phone: its top bar is measured part by part while the level panel shows. */
const NARROW_VIEW_PX = 720;

/**
 * Wide: the bar left of the dial. Narrow: the bar under the dial. Tight: the dial alone. Each must match the CSS in
 * overviewCompass.css. The penalties prefer a fuller plaque, unless it would sit a whole control row lower.
 */
export const COMPASS_LAYOUTS: readonly CompassLayout[] = [
  { kind: "row", w: 10 + ROW_BAR_PX + 4 + COMPASS_DIAL_PX, h: COMPASS_DIAL_PX, barPx: ROW_BAR_PX, penalty: 0 },
  { kind: "stack", w: STACK_BAR_PX + 12, h: COMPASS_DIAL_PX + 28, barPx: STACK_BAR_PX, penalty: 20 },
  { kind: "dial", w: COMPASS_DIAL_PX, h: COMPASS_DIAL_PX, barPx: 0, penalty: 44 },
];

/** Inset from the view's edges, clearance around every control, and the share of the view height the plaque may reach. */
export const COMPASS_PLACE = { margin: 12, gap: 8, maxBottomShare: 0.45 } as const;

export interface CompassPlacement { x: number; y: number; layout: CompassLayout }

const overlaps = (x: number, y: number, w: number, h: number, o: Rect, gap: number): boolean =>
  x - gap < o.x + o.w && x + w + gap > o.x && y - gap < o.y + o.h && y + h + gap > o.y;

/**
 * Where the plaque goes in a `view`-sized canvas (CSS px) with UI `occluders` over it, in canvas coordinates. Each
 * shape is tried at the top right, beside the left edge of each control and below the bottom edge of each control.
 * The plaque never touches a control, stays inside the margins and above `maxBottomShare` of the height. The lowest
 * cost wins: distance from the top and from the right edge, plus the shape's penalty. Null: no free place.
 */
export function placeCompass(view: { w: number; h: number }, occluders: readonly Rect[], layouts: readonly CompassLayout[] = COMPASS_LAYOUTS, place: { margin: number; gap: number; maxBottomShare: number } = COMPASS_PLACE): CompassPlacement | null {
  const { margin, gap } = place;
  const right = view.w - margin;
  const bottom = view.h * place.maxBottomShare;
  let best: CompassPlacement | null = null;
  let bestCost = Infinity;
  const live = occluders.filter((o) => o.w > 0 && o.h > 0);
  for (const layout of layouts) {
    const xs = [right - layout.w, ...live.map((o) => o.x - gap - layout.w)];
    const ys = [margin, ...live.map((o) => o.y + o.h + gap)];
    for (const x of xs) {
      if (x < margin || x + layout.w > right + 1e-6) continue;
      for (const y of ys) {
        if (y < margin || y + layout.h > bottom) continue;
        const cost = y + (right - (x + layout.w)) + layout.penalty;
        if (cost >= bestCost || live.some((o) => overlaps(x, y, layout.w, layout.h, o, gap))) continue;
        best = { x, y, layout };
        bestCost = cost;
      }
    }
  }
  return best;
}

// ---- Eligibility ----------------------------------------------------------------------------------------------

/** The explorer's side: overview mode, a ready load, a real-coordinate station scene, and no held QA capture. */
export interface CompassGate { overview: boolean; ready: boolean; realStation: boolean; held: boolean }

/** The app shell's side, read from its DOM: its mode, and what currently owns the screen. */
export interface CompassAppState { mode: string | undefined; booting: boolean; coldOpening: boolean; atlasOpen: boolean; dialogOpen: boolean }

/** Read the shell state from the `.app` root (null: no shell, for example a QA harness) and its document. */
export function readAppState(root: HTMLElement | null, doc: Document): CompassAppState {
  return {
    mode: root?.dataset.mode,
    // The landing's boot card, or the first-paint poster it adopted, until it is lifted.
    booting: root?.querySelector(".boot-card:not([hidden])") != null,
    coldOpening: root?.classList.contains("cold-opening") ?? false,
    atlasOpen: root?.classList.contains("atlas-open") ?? false,
    dialogOpen: doc.querySelector("dialog[open]") !== null,
  };
}

/** The plaque belongs only to a ready real-coordinate overview that nothing else owns. */
export function compassEligible(gate: CompassGate, app: CompassAppState): boolean {
  return gate.overview && gate.ready && gate.realStation && !gate.held
    && (app.mode === undefined || app.mode === "overview")
    && !app.booting && !app.coldOpening && !app.atlasOpen && !app.dialogOpen;
}

// ---- The plaque ---------------------------------------------------------------------------------------------

export interface CompassDeps {
  camera: THREE.PerspectiveCamera;
  /** The orbit target (OrbitControls.target), read live. */
  target: THREE.Vector3;
  /** The canvas's CSS size, read live. */
  viewSize: { readonly w: number; readonly h: number };
  gate(): CompassGate;
  reducedMotion(): boolean;
  /**
   * Fill `out` with the centre of the auto-framed bounds and return true while an automatic frame is held. A framed
   * overview's orbit target is offset to fit the free rect, so this, not the target, is the displayed station centre.
   * Absent or false: the orbit target is the focus.
   */
  frameCenter?(out: THREE.Vector3): boolean;
  /** The visitor took the heading: end automatic refitting and any orbit glide, as a drag would. */
  takeOver(): void;
  /** Apply a written camera pose now (OrbitControls.update), for a reset outside the frame loop. */
  updateOrbit(): void;
  /** The plaque appeared, moved, changed shape or went: labels make room again. */
  onLayout(): void;
}

const SVG_NS = "http://www.w3.org/2000/svg";
const TEXT = {
  ja: { group: "方位と縮尺", reset: "北を上にする", scale: (s: string) => `縮尺（画面中央付近）${s}` },
  en: { group: "Orientation and scale", reset: "Turn the view north-up", scale: (s: string) => `Scale near the view centre: ${s}` },
} as const;
/** Attributes whose changes can move, show or hide the shell's controls. */
const WATCHED = ["class", "hidden", "open", "aria-expanded", "data-mode", "data-panel"];

/** The dial's ticks: four cardinals and four intercardinals; the north tick gives way to the N. */
const TICKS = Array.from({ length: 7 }, (_, i) => {
  const a = ((i + 1) * Math.PI) / 4;
  const r0 = (i + 1) % 2 === 0 ? 13.6 : 15.2;
  const r1 = 17;
  const f = (v: number) => +v.toFixed(2);
  return `M${f(r0 * Math.sin(a))} ${f(-r0 * Math.cos(a))}L${f(r1 * Math.sin(a))} ${f(-r1 * Math.cos(a))}`;
}).join("");

function svg<K extends keyof SVGElementTagNameMap>(doc: Document, tag: K, attrs: Record<string, string | number>): SVGElementTagNameMap[K] {
  const e = doc.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
}

export class OverviewCompass {
  readonly el: HTMLDivElement;
  private readonly dial: HTMLButtonElement;
  private readonly scaleEl: HTMLDivElement;
  private readonly label: HTMLSpanElement;
  private readonly bar: SVGSVGElement;
  private readonly barParts: [line: SVGRectElement, left: SVGRectElement, right: SVGRectElement];
  private readonly card: SVGGElement;
  private readonly doc: Document;
  private readonly root: HTMLElement | null;
  private readonly mutations: MutationObserver;
  private readonly sizes: ResizeObserver | null;
  private dirty = true;
  private reobserve = true;
  private placement: CompassPlacement | null = null;
  private blocked: { x0: number; y0: number; x1: number; y1: number } | null = null;
  private lang: "ja" | "en" | null = null;
  private readonly occluders: Rect[] = [];
  private readonly reading: CompassReading = { needleDeg: null, metres: null, px: 0 };
  private shownNeedle = NaN;
  private shownMetres: number | null = null;
  private shownPx = NaN;
  private reset: { theta0: number; elapsed: number; duration: number } | null = null;
  private readonly offset = new THREE.Vector3();
  private readonly spherical = new THREE.Spherical();
  /**
   * The vertical axis a reset turned the rig about (the framed bounds' centre), kept after the reset as the scale's
   * focus for as long as the camera and target stay where the reset left them. `eye0`/`target0` are the pose the
   * running reset started from; `eyeEnd`/`targetEnd` the last pose it wrote.
   */
  private hasPivot = false;
  private readonly pivot = new THREE.Vector3();
  private readonly eye0 = new THREE.Vector3();
  private readonly target0 = new THREE.Vector3();
  private readonly eyeEnd = new THREE.Vector3();
  private readonly targetEnd = new THREE.Vector3();
  private readonly focus = new THREE.Vector3();

  constructor(private readonly host: HTMLElement, private readonly deps: CompassDeps) {
    const doc = (this.doc = host.ownerDocument);
    this.root = host.parentElement;
    const el = (this.el = doc.createElement("div"));
    el.className = "overview-compass";
    el.setAttribute("role", "group");
    el.hidden = true;
    el.dataset.scale = "off";

    const scale = (this.scaleEl = doc.createElement("div"));
    scale.className = "overview-compass-scale";
    scale.setAttribute("role", "img");
    const label = (this.label = doc.createElement("span"));
    label.className = "overview-compass-label";
    label.setAttribute("aria-hidden", "true");
    const bar = (this.bar = svg(doc, "svg", { class: "overview-compass-bar", height: 8, "aria-hidden": "true", focusable: "false" }));
    this.barParts = [
      svg(doc, "rect", { class: "overview-compass-bar-line", y: 3.25, height: 1.5 }),
      svg(doc, "rect", { class: "overview-compass-bar-tick", y: 0.5, width: 1.5, height: 7 }),
      svg(doc, "rect", { class: "overview-compass-bar-tick", y: 0.5, width: 1.5, height: 7 }),
    ];
    bar.append(...this.barParts);
    scale.append(label, bar);

    const dial = (this.dial = doc.createElement("button"));
    dial.type = "button";
    dial.className = "overview-compass-dial";
    const face = svg(doc, "svg", { viewBox: "-22 -22 44 44", width: COMPASS_DIAL_PX, height: COMPASS_DIAL_PX, "aria-hidden": "true", focusable: "false" });
    const card = (this.card = svg(doc, "g", { class: "overview-compass-card" }));
    const n = svg(doc, "text", { class: "overview-compass-n", x: 0, y: -10.4, "text-anchor": "middle" });
    n.textContent = "N";
    card.append(
      svg(doc, "path", { class: "overview-compass-ticks", d: TICKS }),
      n,
      svg(doc, "path", { class: "overview-compass-needle-n", d: "M0 -9.2L2.7 0H-2.7Z" }),
      svg(doc, "path", { class: "overview-compass-needle-s", d: "M0 9.2L2.7 0H-2.7Z" }),
    );
    face.append(svg(doc, "circle", { class: "overview-compass-ring", r: 17.5 }), card, svg(doc, "circle", { class: "overview-compass-pivot", r: 1.4 }));
    dial.append(face);
    // The dial is UI, not map: its presses never reach the canvas's orbit or the host's listeners.
    dial.addEventListener("pointerdown", (e) => e.stopPropagation());
    dial.addEventListener("click", (e) => { e.stopPropagation(); this.startReset(); });
    el.append(scale, dial);
    host.append(el);

    // The shell's controls come and go by attribute (classes, hidden, open menus and dialogs) and new panels; any
    // change outside the explorer's own view marks the placement stale, and the next frame re-places it.
    this.mutations = new MutationObserver((records) => {
      for (const r of records) {
        if (host.contains(r.target)) continue;
        if (r.type === "childList") this.reobserve = true;
        this.dirty = true;
      }
    });
    this.mutations.observe(doc.body, { subtree: true, attributes: true, attributeFilter: WATCHED });
    this.mutations.observe(doc.documentElement, { attributes: true, attributeFilter: ["lang"] });
    if (this.root) this.mutations.observe(this.root, { childList: true });
    this.sizes = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => { this.dirty = true; });
  }

  /** Re-evaluate now: the explorer's mode, load or capture state, or the viewport changed. */
  sync(): void {
    this.apply();
  }

  /** The camera moved (an orbit `change`): turn the needle and re-measure the bar. No-op while hidden. */
  refresh(): void {
    const p = this.placement;
    if (!p || this.el.hidden) return;
    const r = readCompass(this.deps.camera, this.focusPoint(), this.deps.viewSize.w, p.layout.barPx, this.reading);
    if (r.needleDeg !== null) {
      // A tenth of a degree is below what the 44 px dial can show; skip writes that would not change a pixel.
      const deg = Math.round(r.needleDeg * 10) / 10;
      if (deg !== this.shownNeedle) {
        this.shownNeedle = deg;
        this.card.setAttribute("transform", `rotate(${deg})`);
      }
    }
    const metres = r.metres;
    const px = metres === null ? 0 : snapPx(r.px, this.doc.defaultView?.devicePixelRatio ?? 1);
    if (metres === this.shownMetres && px === this.shownPx) return;
    const before = this.shownMetres;
    this.shownMetres = metres;
    this.shownPx = px;
    const state = metres === null ? "off" : "on";
    if (this.el.dataset.scale !== state) this.el.dataset.scale = state;
    if (metres === null) {
      if (before !== null) this.updateBlocked();
      return;
    }
    if (metres !== before) {
      const text = scaleText(metres);
      this.label.textContent = text;
      this.scaleEl.setAttribute("aria-label", TEXT[this.lang ?? "en"].scale(text));
    }
    const room = p.layout.barPx;
    const x0 = p.layout.kind === "stack" ? (room - px) / 2 : room - px;
    const [line, left, right] = this.barParts;
    line.setAttribute("x", String(x0));
    line.setAttribute("width", String(px));
    left.setAttribute("x", String(x0));
    right.setAttribute("x", String(x0 + px - 1.5));
    if (before === null) this.updateBlocked();
  }

  /** Called by the explorer's frame step, before OrbitControls.update: re-place when stale, advance a north reset. */
  step(dt: number): void {
    if (this.dirty) this.apply();
    const r = this.reset;
    if (!r) return;
    r.elapsed = this.deps.reducedMotion() ? r.duration : r.elapsed + dt;
    this.writeTheta(resetTheta(r.theta0, r.elapsed, r.duration), r.theta0);
    if (r.elapsed >= r.duration) this.reset = null;
  }

  /** A north reset is under way. */
  get resetting(): boolean {
    return this.reset !== null;
  }

  /** Stop a north reset where it is: the visitor took the camera, a new framing started or the overview ended. */
  cancelReset(): void {
    this.reset = null;
    this.hasPivot = false;
  }

  /** The plaque's box in canvas CSS px while it is shown, for the label declutter; null otherwise. */
  blockedRect(): { x0: number; y0: number; x1: number; y1: number } | null {
    return this.blocked;
  }

  dispose(): void {
    this.cancelReset();
    this.mutations.disconnect();
    this.sizes?.disconnect();
    this.el.remove();
    this.placement = null;
    this.blocked = null;
  }

  /** The point the bar is calibrated at: the framed bounds' centre, else the pivot of a reset still in place, else the target. */
  private focusPoint(): THREE.Vector3 {
    const { camera, target } = this.deps;
    if (this.deps.frameCenter?.(this.focus)) {
      // A (new) automatic frame owns the view again.
      this.hasPivot = false;
      return this.focus;
    }
    if (this.hasPivot) {
      if (this.reset || (camera.position.distanceToSquared(this.eyeEnd) < 1e-4 && target.distanceToSquared(this.targetEnd) < 1e-4)) return this.pivot;
      this.hasPivot = false;
    }
    return target;
  }

  /**
   * Turn the heading to north about a vertical axis through the displayed centre (the framed bounds' centre, else the
   * target): the eye and the target both swing round it, so distance, pitch and the centre's place on screen stay.
   */
  private startReset(): void {
    if (!this.placement || this.el.hidden) return;
    const { camera, target } = this.deps;
    this.spherical.setFromVector3(this.offset.subVectors(camera.position, target));
    const theta0 = wrapAngle(this.spherical.theta);
    if (Math.abs(theta0) < 1e-4) return;
    // Read the frame centre before takeOver releases the frame. Repeated or mid-turn taps keep the pivot in place.
    if (this.deps.frameCenter?.(this.focus)) {
      this.pivot.copy(this.focus);
      this.hasPivot = true;
    } else if (!(this.hasPivot && this.focusPoint() === this.pivot)) {
      this.pivot.copy(target);
      this.hasPivot = true;
    }
    this.deps.takeOver();
    this.eye0.copy(camera.position);
    this.target0.copy(target);
    if (this.deps.reducedMotion()) {
      this.reset = null;
      this.writeTheta(0, theta0);
      this.deps.updateOrbit();
      return;
    }
    this.reset = { theta0, elapsed: 0, duration: resetDuration(theta0) };
  }

  /** Eye and target at azimuth `theta` (0: north-up), turned about the pivot from the pose the reset began in. */
  private writeTheta(theta: number, theta0: number): void {
    const { camera, target } = this.deps;
    const d = theta - theta0;
    this.turnAbout(this.eye0, camera.position, Math.cos(d), Math.sin(d));
    this.turnAbout(this.target0, target, Math.cos(d), Math.sin(d));
    this.eyeEnd.copy(camera.position);
    this.targetEnd.copy(target);
  }

  private turnAbout(from: THREE.Vector3, to: THREE.Vector3, c: number, s: number): void {
    const p = this.pivot;
    const x = from.x - p.x, z = from.z - p.z;
    to.set(p.x + x * c + z * s, from.y, p.z + z * c - x * s);
  }

  private apply(): void {
    this.dirty = false;
    if (this.reobserve) this.observeShell();
    const lang = this.doc.documentElement.lang.startsWith("ja") ? "ja" : "en";
    if (lang !== this.lang) {
      this.lang = lang;
      const t = TEXT[lang];
      this.el.setAttribute("aria-label", t.group);
      this.dial.setAttribute("aria-label", t.reset);
      this.dial.title = t.reset;
      if (this.shownMetres !== null) this.scaleEl.setAttribute("aria-label", t.scale(scaleText(this.shownMetres)));
    }
    const view = this.deps.viewSize;
    const gate = this.deps.gate();
    // The shell is read only for an explorer that could show the plaque (walk and guide stop at the gate).
    const eligible = view.w > 0 && view.h > 0 && gate.overview && compassEligible(gate, readAppState(this.root, this.doc));
    if (!eligible) this.cancelReset();
    this.show(eligible ? placeCompass(view, this.measure()) : null);
  }

  private show(next: CompassPlacement | null): void {
    const prev = this.placement;
    const same = prev === next || (prev && next && prev.layout === next.layout && prev.x === next.x && prev.y === next.y);
    if (!same) {
      this.placement = next;
      if (next) {
        const s = this.el.style;
        s.top = `${next.y}px`;
        s.right = `${this.deps.viewSize.w - next.x - next.layout.w}px`;
        if (prev?.layout !== next.layout) {
          this.el.dataset.layout = next.layout.kind;
          this.scaleEl.style.width = `${next.layout.barPx}px`;
          this.bar.setAttribute("width", String(next.layout.barPx));
          // The bar is redrawn for the new room.
          this.shownPx = NaN;
          this.shownMetres = null;
        }
      }
    }
    const hidden = next === null;
    if (this.el.hidden !== hidden) this.el.hidden = hidden;
    if (!hidden) this.refresh();
    if (!same || (this.blocked === null) !== hidden) this.updateBlocked();
  }

  private updateBlocked(): void {
    const p = this.placement;
    let next: { x0: number; y0: number; x1: number; y1: number } | null = null;
    if (p && !this.el.hidden) {
      // Without a bar only the dial is drawn, at the plaque's top right.
      const w = this.shownMetres === null ? COMPASS_DIAL_PX : p.layout.w;
      const h = this.shownMetres === null ? COMPASS_DIAL_PX : p.layout.h;
      next = { x0: p.x + p.layout.w - w, y0: p.y, x1: p.x + p.layout.w, y1: p.y + h };
    }
    const b = this.blocked;
    if (b === next || (b && next && b.x0 === next.x0 && b.y0 === next.y0 && b.x1 === next.x1 && b.y1 === next.y1)) return;
    this.blocked = next;
    this.deps.onLayout();
  }

  /** Watch the size of every shell element beside the explorer's view (panels come and go as direct children). */
  private observeShell(): void {
    this.reobserve = false;
    if (!this.sizes || !this.root) return;
    this.sizes.disconnect();
    for (const child of this.root.children) {
      if (child === this.host) continue;
      this.sizes.observe(child);
      // A phone's top bar is measured by its parts, so a part resizing (a wrapped row, a preview chip) re-places.
      if (child.classList.contains("topbar")) for (const part of child.children) this.sizes.observe(part);
    }
  }

  /**
   * The shell's visible controls over the canvas, in canvas px: every element beside the explorer's view, plus open
   * menus and listboxes that hang outside their parents. Measured only when the placement is stale.
   */
  private measure(): Rect[] {
    const out = this.occluders;
    out.length = 0;
    const root = this.root;
    if (!root) return out;
    const origin = this.host.getBoundingClientRect();
    const view = this.doc.defaultView;
    const add = (e: Element): void => {
      if (!(e instanceof HTMLElement) || e.hidden || e.getClientRects().length === 0) return;
      const style = view?.getComputedStyle(e);
      if (style && (style.visibility === "hidden" || style.opacity === "0")) return;
      const r = e.getBoundingClientRect();
      // Visually hidden live regions and other 1 px helpers cover nothing.
      if (r.width * r.height < 4) return;
      out.push({ x: r.left - origin.left, y: r.top - origin.top, w: r.width, h: r.height });
    };
    // On a phone with the station-level panel on screen, the full-width top bar is mostly empty beside its station
    // switch: measure its visible parts instead, so the plaque can sit in the spare space to the right of them.
    const narrow = origin.width <= NARROW_VIEW_PX;
    let byParts = false;
    if (narrow) {
      const levels = root.querySelector(".station-levels");
      byParts = levels instanceof HTMLElement && !levels.hidden && levels.getClientRects().length > 0;
    }
    const addParts = (e: Element, depth: number): void => {
      for (const part of e.children) {
        // A wrapper without a box of its own (display: contents) stands for its children.
        if (depth < 2 && part instanceof HTMLElement && !part.hidden && part.getClientRects().length === 0 && view?.getComputedStyle(part).display === "contents") addParts(part, depth + 1);
        else add(part);
      }
    };
    for (const child of root.children) {
      if (child === this.host) continue;
      if (byParts && child.classList.contains("topbar")) addParts(child, 0);
      else add(child);
      for (const hanging of child.querySelectorAll("details[open] > :not(summary), [role='listbox'], [role='menu']")) add(hanging);
    }
    return out;
  }
}
