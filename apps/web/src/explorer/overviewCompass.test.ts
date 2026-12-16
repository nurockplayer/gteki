// @vitest-environment jsdom
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  COMPASS_LAYOUTS, COMPASS_PLACE, OverviewCompass, SCALE_MIN_ELEVATION_DEG, compassEligible, needleDeg, niceScaleMetres,
  pixelsPerMetre, placeCompass, readAppState, readCompass, resetDuration, resetTheta, scaleText, snapPx, stopOrbitGlide,
  viewHeadingDeg, wrapAngle, type CompassAppState, type CompassGate, type CompassLayout, type CompassReading, type Rect,
} from "./overviewCompass.ts";
import { frameBounds } from "./overviewFraming.ts";

afterEach(() => { document.body.innerHTML = ""; vi.restoreAllMocks(); });

/** Two angles in degrees agree modulo 360. */
const sameDeg = (a: number | null, b: number) => a !== null && Math.abs(wrapAngle(THREE.MathUtils.degToRad(a - b))) < 1e-6;

const CSS = { w: 1280, h: 800 };

/** A camera looking at `target` along compass heading `headingDeg` (clockwise from north, -z), `elevationDeg` down. */
function viewCamera(target: THREE.Vector3, radius: number, elevationDeg: number, headingDeg: number, aspect = CSS.w / CSS.h): THREE.PerspectiveCamera {
  const camera = new THREE.PerspectiveCamera(60, aspect, 0.1, 5000);
  const e = THREE.MathUtils.degToRad(elevationDeg);
  const h = THREE.MathUtils.degToRad(headingDeg);
  const look = new THREE.Vector3(Math.sin(h) * Math.cos(e), -Math.sin(e), -Math.cos(h) * Math.cos(e));
  camera.position.copy(target).addScaledVector(look, -radius);
  camera.lookAt(target);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  return camera;
}

const reading = (): CompassReading => ({ needleDeg: null, metres: null, px: 0 });

/** Measured on screen: the CSS px between two points `metres` apart along the screen horizontal through the focus. */
function projectedPx(camera: THREE.PerspectiveCamera, target: THREE.Vector3, metres: number, cssWidth: number, dpr = 1): number {
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
  const a = target.clone().addScaledVector(right, -metres / 2).project(camera);
  const b = target.clone().addScaledVector(right, metres / 2).project(camera);
  // NDC spans the drawing buffer (CSS width × DPR); dividing by the DPR returns CSS px.
  return ((b.x - a.x) * (cssWidth * dpr)) / 2 / dpr;
}

describe("orientation", () => {
  it("reads true north as -z and east as +x", () => {
    expect(viewHeadingDeg(0, -1)).toBeCloseTo(0, 9);
    expect(viewHeadingDeg(1, 0)).toBeCloseTo(90, 9);
    expect(viewHeadingDeg(0, 1)).toBeCloseTo(180, 9);
    expect(viewHeadingDeg(-1, 0)).toBeCloseTo(270, 9);
    expect(viewHeadingDeg(0, 0)).toBeNull();
  });

  it("turns the needle against the camera heading at every cardinal and in between", () => {
    const target = new THREE.Vector3(12, -8, -40);
    for (const [heading, needle] of [[0, 0], [90, -90], [180, 180], [270, 90], [45, -45], [315, 45]] as const) {
      const r = readCompass(viewCamera(target, 120, 42, heading), target, CSS.w, 84, reading());
      expect(sameDeg(r.needleDeg, needle)).toBe(true);
      expect(sameDeg(needleDeg(heading), needle)).toBe(true);
    }
  });

  it("keeps the needle on the heading however steep the view", () => {
    const target = new THREE.Vector3();
    for (const elevation of [5, 30, 60, 85]) {
      expect(sameDeg(readCompass(viewCamera(target, 60, elevation, 90), target, CSS.w, 84, reading()).needleDeg, -90)).toBe(true);
    }
  });

  it("wraps angles to (-π, π]", () => {
    expect(wrapAngle(Math.PI)).toBeCloseTo(Math.PI, 12);
    expect(wrapAngle(-Math.PI)).toBeCloseTo(Math.PI, 12);
    expect(wrapAngle((3 * Math.PI) / 2)).toBeCloseTo(-Math.PI / 2, 12);
    expect(wrapAngle(-5 * Math.PI + 0.25)).toBeCloseTo(-Math.PI + 0.25, 12);
  });
});

describe("metric scale at the orbit focus", () => {
  it("matches the camera's own projection in CSS px, at any zoom, aspect and device pixel ratio", () => {
    const target = new THREE.Vector3(30, -12, 75);
    for (const [w, h] of [[1280, 800], [390, 844], [2560, 1440]] as const) {
      for (const zoom of [1, 2.5]) {
        const camera = viewCamera(target, 90, 40, 33, w / h);
        camera.zoom = zoom;
        camera.updateProjectionMatrix();
        const ppm = pixelsPerMetre(camera.projectionMatrix.elements[0]!, w, camera.position.distanceTo(target))!;
        for (const dpr of [1, 2, 3]) expect(projectedPx(camera, target, 10, w, dpr)).toBeCloseTo(10 * ppm, 6);
        const r = readCompass(camera, target, w, 84, reading());
        expect(r.px).toBeCloseTo(r.metres! * ppm, 9);
        expect(projectedPx(camera, target, r.metres!, w, 3)).toBeCloseTo(r.px, 6);
      }
    }
  });

  it("picks a 1, 2 or 5 bar that fills 40-100% of its room as the view zooms", () => {
    const target = new THREE.Vector3();
    let last = 0;
    for (const radius of [4, 9, 25, 70, 200, 600, 2500]) {
      const r = readCompass(viewCamera(target, radius, 45, 120), target, CSS.w, 84, reading());
      expect(r.metres).not.toBeNull();
      const exp = 10 ** Math.floor(Math.log10(r.metres!) + 1e-9);
      expect([1, 2, 5]).toContain(Math.round(r.metres! / exp));
      expect(r.px).toBeGreaterThanOrEqual(0.4 * 84 - 1e-9);
      expect(r.px).toBeLessThanOrEqual(84 + 1e-9);
      // Zooming out never names a shorter length.
      expect(r.metres!).toBeGreaterThanOrEqual(last);
      last = r.metres!;
    }
  });

  it("names nothing outside its range or without a scale", () => {
    expect(niceScaleMetres(1, 84)).toBe(50);
    expect(niceScaleMetres(1, 100)).toBe(100);
    expect(niceScaleMetres(4, 84)).toBe(20);
    expect(niceScaleMetres(1000, 84)).toBeNull();
    expect(niceScaleMetres(0.001, 84)).toBeNull();
    expect(niceScaleMetres(0, 84)).toBeNull();
    expect(niceScaleMetres(Number.POSITIVE_INFINITY, 84)).toBeNull();
    expect(pixelsPerMetre(1, 1280, 0)).toBeNull();
    expect(pixelsPerMetre(1, 0, 10)).toBeNull();
  });

  it("hides the bar near the horizon and for the dial-only shape", () => {
    const target = new THREE.Vector3();
    expect(readCompass(viewCamera(target, 80, SCALE_MIN_ELEVATION_DEG - 5, 0), target, CSS.w, 84, reading()).metres).toBeNull();
    expect(readCompass(viewCamera(target, 80, SCALE_MIN_ELEVATION_DEG + 5, 0), target, CSS.w, 84, reading()).metres).not.toBeNull();
    const dial = readCompass(viewCamera(target, 80, 45, 0), target, CSS.w, 0, reading());
    expect(dial.metres).toBeNull();
    expect(sameDeg(dial.needleDeg, 0)).toBe(true);
  });

  it("labels the length as approximate", () => {
    expect(scaleText(20)).toBe("~20 m");
    expect(scaleText(1)).toBe("~1 m");
    expect(scaleText(0.5)).toBe("~50 cm");
    expect(scaleText(0.2)).toBe("~20 cm");
    expect(scaleText(2000)).toBe("~2 km");
  });

  it("snaps bar lengths to whole device pixels", () => {
    expect(snapPx(33.4, 1)).toBe(33);
    expect(snapPx(33.4, 3) * 3).toBeCloseTo(100, 9);
    expect(Math.abs(snapPx(57.123, 2) - 57.123)).toBeLessThanOrEqual(0.25);
    expect(snapPx(10.2, Number.NaN)).toBe(10);
  });
});

describe("north reset timing", () => {
  it("eases from the start heading to north the short way round", () => {
    for (const theta0 of [2.5, -2.5, 0.3]) {
      const d = resetDuration(theta0);
      expect(d).toBeGreaterThanOrEqual(0.35);
      expect(d).toBeLessThanOrEqual(0.75);
      let prev = Math.abs(theta0);
      for (let t = 0; t <= d + 1e-9; t += d / 20) {
        const now = Math.abs(resetTheta(theta0, t, d));
        expect(now).toBeLessThanOrEqual(prev + 1e-12);
        prev = now;
      }
      expect(resetTheta(theta0, 0, d)).toBeCloseTo(theta0, 12);
      expect(resetTheta(theta0, d, d)).toBe(theta0 * 0);
    }
  });
});

describe("placement", () => {
  const [row, stack, dial] = COMPASS_LAYOUTS as readonly [CompassLayout, CompassLayout, CompassLayout];
  const clear = (p: { x: number; y: number; layout: { w: number; h: number } }, occluders: readonly Rect[]) =>
    occluders.every((o) => p.x + p.layout.w + COMPASS_PLACE.gap <= o.x || p.x - COMPASS_PLACE.gap >= o.x + o.w
      || p.y + p.layout.h + COMPASS_PLACE.gap <= o.y || p.y - COMPASS_PLACE.gap >= o.y + o.h);

  it("sits at the top right of a free view, under the top bar", () => {
    expect(placeCompass(CSS, [])).toEqual({ x: CSS.w - COMPASS_PLACE.margin - row.w, y: COMPASS_PLACE.margin, layout: row });
    const topbar = { x: 0, y: 0, w: CSS.w, h: 58 };
    expect(placeCompass(CSS, [topbar])).toEqual({ x: CSS.w - COMPASS_PLACE.margin - row.w, y: 58 + COMPASS_PLACE.gap, layout: row });
  });

  it("steps left of the desktop station-level rail, beside the map controls", () => {
    const occluders = [
      { x: 0, y: 0, w: CSS.w, h: 58 },
      { x: 16, y: 66, w: 400, h: 520 }, // planner on the left
      { x: CSS.w - 16 - 224, y: 66, w: 224, h: 640 }, // level rail on the right
    ];
    const p = placeCompass(CSS, occluders)!;
    expect(p.layout).toBe(row);
    expect(p.y).toBe(66);
    expect(p.x).toBe(CSS.w - 16 - 224 - COMPASS_PLACE.gap - row.w);
    expect(clear(p, occluders)).toBe(true);
  });

  it("takes the narrow shape beside a phone's control row rather than dropping a row", () => {
    const phone = { w: 390, h: 844 };
    const occluders = [{ x: 0, y: 0, w: 390, h: 56 }, { x: 16, y: 64, w: 284, h: 40 }];
    const p = placeCompass(phone, occluders)!;
    expect(p.layout).toBe(stack);
    expect(p).toMatchObject({ x: 390 - COMPASS_PLACE.margin - stack.w, y: 64 });
    expect(clear(p, occluders)).toBe(true);
    // A wider row leaves only the dial.
    const wide = [{ x: 0, y: 0, w: 390, h: 56 }, { x: 16, y: 64, w: 300, h: 40 }, { x: 16, y: 120, w: 358, h: 400 }];
    const q = placeCompass(phone, wide)!;
    expect(q.layout).toBe(dial);
    expect(clear(q, wide)).toBe(true);
  });

  it("fits the stack right of the station switch on a 320x640 phone with levels open, but not behind a full-width top bar", () => {
    const phone = { w: 320, h: 640 };
    const levels = { x: 8, y: 270, w: 304, h: 226 };
    // Measured by parts: controls line, station switch (x10..182), and the layer preview chip (x10..138).
    const parts = [{ x: 10, y: 8, w: 300, h: 36 }, { x: 10, y: 50, w: 172, h: 36 }, { x: 10, y: 92, w: 128, h: 36 }, levels];
    const p = placeCompass(phone, parts)!;
    expect(p.layout).toBe(stack);
    expect(p).toMatchObject({ x: 320 - COMPASS_PLACE.margin - stack.w, y: 44 + COMPASS_PLACE.gap });
    expect(clear(p, parts)).toBe(true);
    // The whole top bar (0..134) as one box pushes it below the bar, onto the map.
    const q = placeCompass(phone, [{ x: 0, y: 0, w: 320, h: 134 }, levels])!;
    expect(q.y).toBeGreaterThanOrEqual(134 + COMPASS_PLACE.gap);
  });

  it("hides when no free place is left near the top", () => {
    expect(placeCompass({ w: 100, h: 100 }, [])).toBeNull();
    const phone = { w: 390, h: 844 };
    expect(placeCompass(phone, [{ x: 0, y: 0, w: 390, h: 380 }])).toBeNull();
  });

  it("never touches a control", () => {
    let seed = 7;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 200; i++) {
      const view = { w: 320 + rand() * 1600, h: 480 + rand() * 900 };
      const occluders = Array.from({ length: 1 + Math.floor(rand() * 6) }, () => ({ x: rand() * view.w, y: rand() * view.h * 0.6, w: 20 + rand() * 300, h: 20 + rand() * 200 }));
      const p = placeCompass(view, occluders);
      if (!p) continue;
      expect(clear(p, occluders)).toBe(true);
      expect(p.x).toBeGreaterThanOrEqual(COMPASS_PLACE.margin);
      expect(p.x + p.layout.w).toBeLessThanOrEqual(view.w - COMPASS_PLACE.margin + 1e-6);
      expect(p.y + p.layout.h).toBeLessThanOrEqual(view.h * COMPASS_PLACE.maxBottomShare);
    }
  });
});

describe("eligibility", () => {
  const gate: CompassGate = { overview: true, ready: true, realStation: true, held: false };
  const app: CompassAppState = { mode: "overview", booting: false, coldOpening: false, atlasOpen: false, dialogOpen: false };

  it("shows only on a ready real-coordinate overview that nothing else owns", () => {
    expect(compassEligible(gate, app)).toBe(true);
    expect(compassEligible(gate, { ...app, mode: undefined })).toBe(true);
    for (const key of ["overview", "ready", "realStation"] as const) expect(compassEligible({ ...gate, [key]: false }, app)).toBe(false);
    expect(compassEligible({ ...gate, held: true }, app)).toBe(false);
    for (const mode of ["walk", "guide"]) expect(compassEligible(gate, { ...app, mode })).toBe(false);
    for (const key of ["booting", "coldOpening", "atlasOpen", "dialogOpen"] as const) expect(compassEligible(gate, { ...app, [key]: true })).toBe(false);
  });

  it("reads the shell's boot card, cold open, store directory and dialogs", () => {
    document.body.innerHTML = "";
    const root = document.createElement("div");
    root.className = "app";
    root.dataset.mode = "overview";
    document.body.append(root);
    expect(readAppState(root, document)).toEqual(app);
    const boot = document.createElement("div");
    boot.className = "boot-card";
    root.append(boot);
    expect(readAppState(root, document).booting).toBe(true);
    boot.hidden = true;
    expect(readAppState(root, document).booting).toBe(false);
    root.classList.add("cold-opening", "atlas-open");
    expect(readAppState(root, document)).toMatchObject({ coldOpening: true, atlasOpen: true });
    const dialog = document.createElement("dialog");
    dialog.setAttribute("open", "");
    document.body.append(dialog);
    expect(readAppState(root, document).dialogOpen).toBe(true);
    expect(readAppState(null, document)).toMatchObject({ mode: undefined, booting: false, atlasOpen: false });
  });
});

describe("OverviewCompass", () => {
  function stand(options: { theta?: number; reduced?: boolean } = {}) {
    const root = document.createElement("div");
    root.className = "app";
    root.dataset.mode = "overview";
    const host = document.createElement("div");
    host.className = "viewport";
    const canvas = document.createElement("canvas");
    host.append(canvas);
    root.append(host);
    document.body.append(root);
    const camera = new THREE.PerspectiveCamera(60, CSS.w / CSS.h, 0.1, 5000);
    const orbit = new OrbitControls(camera, canvas);
    orbit.enableDamping = !options.reduced;
    orbit.maxPolarAngle = Math.PI * 0.49;
    orbit.target.set(14, -6, 22);
    camera.position.copy(orbit.target).add(new THREE.Vector3().setFromSphericalCoords(80, 0.8, options.theta ?? 2.5));
    orbit.update();
    const state = { gate: { overview: true, ready: true, realStation: true, held: false } as CompassGate, reduced: options.reduced ?? false };
    const takeOver = vi.fn(() => stopOrbitGlide(orbit));
    const onLayout = vi.fn();
    const compass = new OverviewCompass(host, {
      camera, target: orbit.target, viewSize: CSS,
      gate: () => state.gate, reducedMotion: () => state.reduced,
      takeOver, updateOrbit: () => { orbit.update(); }, onLayout,
    });
    orbit.addEventListener("change", () => compass.refresh());
    compass.sync();
    const frame = () => { compass.step(1 / 60); orbit.update(); };
    const spherical = () => new THREE.Spherical().setFromVector3(camera.position.clone().sub(orbit.target));
    const dialButton = compass.el.querySelector<HTMLButtonElement>(".overview-compass-dial")!;
    return { root, host, camera, orbit, state, compass, takeOver, onLayout, frame, spherical, dialButton };
  }

  it("builds an accessible plaque at the top right with a turning needle and a bar", () => {
    const s = stand();
    const el = s.compass.el;
    expect(el.parentElement).toBe(s.host);
    expect(el.hidden).toBe(false);
    expect(el.getAttribute("role")).toBe("group");
    expect(el.dataset.layout).toBe("row");
    expect(el.dataset.scale).toBe("on");
    expect(el.style.top).toBe(`${COMPASS_PLACE.margin}px`);
    expect(el.style.right).toBe(`${COMPASS_PLACE.margin}px`);
    expect(s.dialButton.type).toBe("button");
    expect(s.dialButton.getAttribute("aria-label")).toBeTruthy();
    expect(el.querySelector(".overview-compass-label")!.textContent).toMatch(/^~\d+ (m|km|cm)$/);
    expect(el.querySelector(".overview-compass-scale")!.getAttribute("aria-label")).toMatch(/~\d+/);
    // theta 2.5 rad: the camera looks along heading -2.5 rad, so the needle turns by +2.5 rad.
    const card = el.querySelector(".overview-compass-card")!;
    expect(Number(/rotate\((-?[\d.]+)\)/.exec(card.getAttribute("transform")!)![1])).toBeCloseTo(THREE.MathUtils.radToDeg(2.5), 0);
    expect(s.compass.blockedRect()).toEqual({ x0: CSS.w - COMPASS_PLACE.margin - COMPASS_LAYOUTS[0]!.w, y0: COMPASS_PLACE.margin, x1: CSS.w - COMPASS_PLACE.margin, y1: COMPASS_PLACE.margin + 44 });
  });

  it("writes nothing when the camera has not moved", () => {
    const s = stand();
    const writes = vi.spyOn(Element.prototype, "setAttribute");
    s.compass.refresh();
    s.compass.refresh();
    s.compass.step(1 / 60);
    expect(writes).not.toHaveBeenCalled();
  });

  it("turns to north about the same target, radius and pitch, ending an orbit glide", () => {
    const s = stand({ theta: 2.5 });
    // A released drag still gliding when the dial is tapped.
    s.orbit.rotateLeft(0.4);
    const before = s.spherical();
    const target = s.orbit.target.clone();
    s.dialButton.click();
    expect(s.takeOver).toHaveBeenCalledTimes(1);
    expect(s.compass.resetting).toBe(true);
    let prev = Math.abs(before.theta);
    for (let i = 0; i < 60; i++) {
      s.frame();
      const now = s.spherical();
      expect(Math.abs(wrapAngle(now.theta))).toBeLessThanOrEqual(prev + 1e-9);
      prev = Math.abs(wrapAngle(now.theta));
      expect(now.radius).toBeCloseTo(before.radius, 9);
      expect(now.phi).toBeCloseTo(before.phi, 9);
      expect(s.orbit.target.distanceTo(target)).toBeLessThan(1e-12);
    }
    expect(s.compass.resetting).toBe(false);
    for (let i = 0; i < 120; i++) s.frame();
    expect(wrapAngle(s.spherical().theta)).toBeCloseTo(0, 9);
    const r = readCompass(s.camera, s.orbit.target, CSS.w, 84, reading());
    expect(sameDeg(r.needleDeg, 0)).toBe(true);
    expect(s.compass.el.querySelector(".overview-compass-card")!.getAttribute("transform")).toMatch(/^rotate\(-?0\)$/);
  });

  it("takes the short way round from either side", () => {
    for (const theta of [2.9, -2.9]) {
      const s = stand({ theta });
      s.dialButton.click();
      for (let i = 0; i < 50; i++) {
        s.frame();
        const now = wrapAngle(s.spherical().theta);
        expect(Math.sign(now) === Math.sign(theta) || Math.abs(now) < 1e-9).toBe(true);
      }
      document.body.innerHTML = "";
    }
  });

  it("cuts straight to north for reduced motion", () => {
    const s = stand({ theta: -1.2, reduced: true });
    const before = s.spherical();
    s.dialButton.click();
    expect(s.compass.resetting).toBe(false);
    const now = s.spherical();
    expect(wrapAngle(now.theta)).toBeCloseTo(0, 9);
    expect(now.radius).toBeCloseTo(before.radius, 9);
    expect(now.phi).toBeCloseTo(before.phi, 9);
  });

  it("does nothing when the view already faces north", () => {
    const s = stand({ theta: 0 });
    s.dialButton.click();
    expect(s.takeOver).not.toHaveBeenCalled();
    expect(s.compass.resetting).toBe(false);
  });

  it("stops where it is when the visitor takes the camera", () => {
    const s = stand({ theta: 2 });
    s.dialButton.click();
    for (let i = 0; i < 10; i++) s.frame();
    s.compass.cancelReset();
    const held = s.spherical().theta;
    for (let i = 0; i < 30; i++) s.frame();
    expect(s.spherical().theta).toBeCloseTo(held, 9);
    expect(Math.abs(held)).toBeGreaterThan(0.1);
  });

  it("hides outside the eligible overview and ends a reset there", () => {
    const s = stand();
    s.dialButton.click();
    s.state.gate = { ...s.state.gate, overview: false };
    s.compass.sync();
    expect(s.compass.el.hidden).toBe(true);
    expect(s.compass.resetting).toBe(false);
    expect(s.compass.blockedRect()).toBeNull();
    expect(s.onLayout).toHaveBeenCalled();
    s.state.gate = { ...s.state.gate, overview: true, held: true };
    s.compass.sync();
    expect(s.compass.el.hidden).toBe(true);
    s.state.gate = { ...s.state.gate, held: false };
    s.compass.sync();
    expect(s.compass.el.hidden).toBe(false);
  });

  it("follows the shell: the store directory hides it and its close brings it back", async () => {
    const s = stand();
    s.root.classList.add("atlas-open");
    await new Promise((r) => setTimeout(r, 0));
    s.compass.step(0);
    expect(s.compass.el.hidden).toBe(true);
    s.root.classList.remove("atlas-open");
    await new Promise((r) => setTimeout(r, 0));
    s.compass.step(0);
    expect(s.compass.el.hidden).toBe(false);
  });

  it("ignores changes inside the explorer's own view", async () => {
    const s = stand();
    s.compass.step(0);
    const measure = vi.spyOn(s.host, "getBoundingClientRect");
    s.host.querySelector("canvas")!.classList.add("x");
    s.compass.el.classList.add("y");
    await new Promise((r) => setTimeout(r, 0));
    s.compass.step(0);
    expect(measure).not.toHaveBeenCalled();
  });

  it("turns a framed overview about the framed centre: its screen place and scale hold", () => {
    for (const reduced of [false, true]) {
      document.body.innerHTML = "";
      const view = { w: 320, h: 640 };
      const root = document.createElement("div");
      root.className = "app";
      root.dataset.mode = "overview";
      const host = document.createElement("div");
      const canvas = document.createElement("canvas");
      host.append(canvas);
      root.append(host);
      document.body.append(root);
      const box = { min: new THREE.Vector3(-60, -10, -40), max: new THREE.Vector3(80, 20, 50) };
      const centre = new THREE.Vector3().addVectors(box.min, box.max).multiplyScalar(0.5);
      // Production framing into a short free strip at the top: the pose's target is offset from the box centre.
      const pose = frameBounds(box, { fovDeg: 60, aspect: view.w / view.h, viewport: view, free: { x: 0, y: 0, w: view.w, h: 200 } });
      expect(pose.target.distanceTo(centre)).toBeGreaterThan(1);
      const camera = new THREE.PerspectiveCamera(60, view.w / view.h, 0.1, 5000);
      const orbit = new OrbitControls(camera, canvas);
      orbit.enableDamping = !reduced;
      orbit.target.copy(pose.target);
      camera.position.copy(pose.position);
      orbit.update();
      let framed = true;
      const compass = new OverviewCompass(host, {
        camera, target: orbit.target, viewSize: view,
        gate: () => ({ overview: true, ready: true, realStation: true, held: false }), reducedMotion: () => reduced,
        frameCenter: (out) => { if (!framed) return false; out.copy(centre); return true; },
        takeOver: () => { framed = false; stopOrbitGlide(orbit); }, updateOrbit: () => { orbit.update(); }, onLayout: () => {},
      });
      orbit.addEventListener("change", () => compass.refresh());
      compass.sync();
      const screen = () => { camera.updateMatrixWorld(); return centre.clone().project(camera); };
      const expectedLabel = () => {
        const f = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
        const depth = centre.clone().sub(camera.position).dot(f);
        const ppm = pixelsPerMetre(camera.projectionMatrix.elements[0]!, view.w, depth)!;
        return scaleText(niceScaleMetres(ppm, COMPASS_LAYOUTS[0]!.barPx)!);
      };
      const label = () => compass.el.querySelector(".overview-compass-label")!.textContent;
      const start = screen();
      const targetOffset = orbit.target.distanceTo(centre);
      const eyeDist = camera.position.distanceTo(orbit.target);
      expect(label()).toBe(expectedLabel());
      const check = () => {
        const now = screen();
        expect(now.x).toBeCloseTo(start.x, 6);
        expect(now.y).toBeCloseTo(start.y, 6);
        expect(now.z).toBeCloseTo(start.z, 6);
        expect(orbit.target.distanceTo(centre)).toBeCloseTo(targetOffset, 6);
        expect(camera.position.distanceTo(orbit.target)).toBeCloseTo(eyeDist, 6);
        expect(label()).toBe(expectedLabel());
      };
      const dial = compass.el.querySelector<HTMLButtonElement>(".overview-compass-dial")!;
      const theta0 = wrapAngle(new THREE.Spherical().setFromVector3(camera.position.clone().sub(orbit.target)).theta);
      dial.click();
      if (!reduced) {
        for (let i = 0; i < 12; i++) { compass.step(1 / 60); orbit.update(); check(); }
        // A second tap mid-turn keeps the same axis and finishes the same short way round.
        dial.click();
        for (let i = 0; i < 90; i++) { compass.step(1 / 60); orbit.update(); check(); }
      }
      expect(compass.resetting).toBe(false);
      expect(wrapAngle(new THREE.Spherical().setFromVector3(camera.position.clone().sub(orbit.target)).theta)).toBeCloseTo(0, 6);
      check();
      expect(Math.abs(theta0)).toBeGreaterThan(0.1);
      // A fresh orbit drag ends the reference: the bar goes back to the orbit target.
      compass.cancelReset();
      compass.refresh();
      const f = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
      const depth = orbit.target.clone().sub(camera.position).dot(f);
      const ppm = pixelsPerMetre(camera.projectionMatrix.elements[0]!, view.w, depth)!;
      expect(label()).toBe(scaleText(niceScaleMetres(ppm, COMPASS_LAYOUTS[0]!.barPx)!));
    }
  });

  it("tears down its element and observers", async () => {
    const s = stand();
    s.compass.dispose();
    expect(s.compass.el.isConnected).toBe(false);
    expect(s.compass.blockedRect()).toBeNull();
    const measure = vi.spyOn(s.host, "getBoundingClientRect");
    s.root.classList.add("atlas-open");
    await new Promise((r) => setTimeout(r, 0));
    s.compass.step(0);
    expect(measure).not.toHaveBeenCalled();
  });
});
