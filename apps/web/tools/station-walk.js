// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
//
// First-person walk through the offline survey. It draws the inspector's own geometry buffers with its own
// materials and lens, so the inspector's section, layers and camera stay as they were.
import {
  BoxGeometry, Color, DirectionalLight, DoubleSide, FogExp2, HemisphereLight, InstancedMesh, Mesh, Object3D, MeshLambertMaterial, PerspectiveCamera,
  PointLight, Scene,
} from "three";
import { stationGround } from "../../../tools/gis/src/station-ground.ts";

const EYE = 1.58;
const SPEED = 1.4;
const TURN = 1.6;
/** A slow frame walks at most MAX_DT seconds, in sweeps of STEP seconds. */
const MAX_DT = 0.1;
const STEP = 0.05;
const PITCH = 1.3;
const STICK = 44;
const HAZE = "#d9c8a6";
const HAZE_DENSITY = 0.016;
const COLORS = {
  floor: "#a99a7e", wall: "#e9dfca", ceiling: "#d2c6ae", door: "#bd7a2a", window: "#93bfc3", fitment: "#94846a",
};
const KEYS = {
  KeyW: [0, 1], ArrowUp: [0, 1], KeyS: [0, -1], ArrowDown: [0, -1], KeyA: [-1, 0], KeyD: [1, 0],
};
const TURNS = { ArrowLeft: 1, ArrowRight: -1 };

const CSS = `
.sv-walk{position:absolute;inset:0;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none}
.sv-look{position:absolute;inset:0;cursor:grab;touch-action:none}
.sv-look:active{cursor:grabbing}
.sv .sv-look:focus-visible{outline-offset:-3px}
.sv-walk header{position:absolute;top:max(16px,env(safe-area-inset-top));left:max(16px,env(safe-area-inset-left));
  right:max(16px,env(safe-area-inset-right));display:flex;align-items:flex-start;justify-content:space-between;
  gap:12px;pointer-events:none}
.sv-place{min-width:0;padding:8px 12px;background:rgb(244 238 223/.92);border-left:3px solid var(--amber);
  border-radius:0 4px 4px 0;font-size:12px}
.sv-place h2{margin:0;font:600 17px/1.35 "Hiragino Mincho ProN","Yu Mincho","Noto Serif JP",serif;overflow-wrap:anywhere}
.sv-place p{margin:2px 0 0}
.sv .sv-exit{flex:none;min-height:44px;padding:0 16px;pointer-events:auto;font-weight:600;color:#fffaf0;
  background:var(--ink);border-radius:4px}
.sv .sv-stairs{position:absolute;left:50%;transform:translateX(-50%);bottom:25%;background:var(--ink);
  color:white;min-height:44px;padding:0 20px;border-radius:4px;border-bottom:3px solid var(--amber)}
.sv-blocked{position:absolute;left:50%;top:62%;transform:translateX(-50%);width:max-content;max-width:calc(100% - 32px);
  margin:0;padding:8px 16px;text-align:center;font-size:14px;font-weight:600;color:#fffaf0;background:rgb(18 63 73/.94);
  border-bottom:3px solid var(--amber);border-radius:4px;pointer-events:none}
.sv-blocked:empty{display:none}
.sv-walk footer{position:absolute;left:0;right:0;bottom:0;pointer-events:none;text-align:center;font-size:12px;
  padding:8px max(16px,env(safe-area-inset-right)) max(10px,env(safe-area-inset-bottom)) max(16px,env(safe-area-inset-left));
  background:rgb(244 238 223/.88)}
.sv-walk footer p{margin:0;overflow-wrap:anywhere}
.sv-walk footer p+p{color:var(--soft);font-size:11px}
.sv-touch,.sv-stick{display:none}
.sv-stick{position:absolute;left:max(22px,env(safe-area-inset-left));bottom:calc(100% + 18px);width:124px;height:124px;
  border-radius:50%;pointer-events:auto;touch-action:none;background:rgb(244 238 223/.5);border:2px solid rgb(18 63 73/.75)}
.sv-stick i{position:absolute;inset:32px;display:grid;place-content:center;border-radius:50%;font-style:normal;
  font-weight:600;color:#fffaf0;background:var(--ink)}
@media (any-pointer:coarse){.sv-stick{display:block}}
@media (hover:none){.sv-touch{display:inline}.sv-desk{display:none}}
@media (max-height:480px){.sv-stick{width:104px;height:104px;bottom:calc(100% + 8px)}.sv-stick i{inset:24px}}`;

const MARKUP = `
<div class="sv-look" tabindex="0" role="application" aria-label="一人称の視界。W A S D で移動、左右の矢印キーかドラッグで見回す、Esc で終了"></div>
<header><div class="sv-place"><h2></h2><p>未検証の地下モデルです。経路案内には使えません。</p></div>
<button type="button" class="sv-exit">歩行を終了</button></header>
<button type="button" class="sv-stairs" hidden></button>
<p class="sv-blocked" role="status"></p>
<footer><div class="sv-stick" aria-hidden="true"><i>移動</i></div>
<p><span class="sv-desk">W A S D で移動　ドラッグで見回す　Esc で終了</span><span class="sv-touch">スティックで移動　画面をドラッグして見回す</span></p>
<p>床の線は 1 m 間隔です。階段の縁取りは表示用です。</p><p class="sv-source"></p></footer>`;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

/** A metre grid on the floor: the survey has no texture, so without it walking gives no sense of motion. */
function ruled(material) {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vGrid;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvGrid = position.xz;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vGrid;")
      .replace("#include <color_fragment>", `#include <color_fragment>
vec2 gridPixel = max(fwidth(vGrid), vec2(1e-5));
vec2 gridLine = 1.0 - min(abs(fract(vGrid - 0.5) - 0.5) / gridPixel, 1.0);
diffuseColor.rgb *= 1.0 - 0.2 * max(gridLine.x, gridLine.y) * (1.0 - smoothstep(0.08, 0.4, max(gridPixel.x, gridPixel.y)));`);
  };
  return material;
}

// Illustrative metal nosings with a recessed dark grip. The two strips share one
// draw call and never enter the survey buffers, collision checks or connectivity.
function stairEdges(analysis) {
  const steps = analysis.links.flatMap(({ flight, flights = [flight] }) => flights).flatMap((flight) => {
    const { treads, run, width } = analysis.flights[flight];
    const a = treads[0], b = treads.at(-1);
    const angle = Math.atan2(b[0] - a[0], b[2] - a[2]);
    return treads.map(center => ({ center, angle, run, width }));
  });
  const edges = new InstancedMesh(new BoxGeometry(), new MeshLambertMaterial(), 2 * steps.length);
  const pose = new Object3D();
  steps.forEach(({ center, angle, run, width }, i) => {
    pose.rotation.y = angle;
    pose.position.fromArray(center);
    // Leave the riser face exposed even when the surveyed nosing is slightly skewed.
    pose.translateZ(.06 - run / 2);
    pose.position.y += .002;
    pose.scale.set(width - .09, .006, .078);
    pose.updateMatrix();
    edges.setMatrixAt(2 * i, pose.matrix);
    edges.setColorAt(2 * i, new Color("#ded9bf"));
    pose.position.y += .004;
    pose.scale.set(width - .12, .003, .044);
    pose.updateMatrix();
    edges.setMatrixAt(2 * i + 1, pose.matrix);
    edges.setColorAt(2 * i + 1, new Color("#43484a"));
  });
  return edges;
}

function buildScene(byKind, lamp, analysis) {
  const scene = new Scene();
  scene.background = new Color(HAZE);
  scene.fog = new FogExp2(HAZE, HAZE_DENSITY);
  const side = new DirectionalLight("#ffe9c8", 0.45);
  side.position.set(0.5, 0.6, 0.3);
  scene.add(new HemisphereLight("#fff6e4", "#b59f7d", 1.6), side, lamp);
  for (const [kind, meshes] of Object.entries(byKind)) {
    const opening = kind === "door" || kind === "window";
    const material = new MeshLambertMaterial({
      color: COLORS[kind], side: DoubleSide, flatShading: true,
      // Doors and windows can lie in the plane of their wall.
      polygonOffset: opening, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    });
    if (kind === "floor") ruled(material);
    for (const mesh of meshes) scene.add(new Mesh(mesh.geometry, material));
  }
  if (analysis?.links.length) scene.add(stairEdges(analysis));
  return scene;
}

/**
 * `paint(scene, camera, haze)` draws one frame. `enter()` returns false when the spawn is not a safe stand;
 * the host then calls `resize(width, height)`, which draws the first frame.
 */
export function createWalk({ root, station, byKind, paint, onExit }) {
  const style = document.createElement("style");
  style.textContent = CSS;
  document.head.append(style);
  const panel = document.createElement("section");
  panel.className = "sv-walk";
  panel.setAttribute("aria-label", "一人称の歩行表示");
  panel.hidden = true;
  panel.innerHTML = MARKUP;
  const [surface, title, leave, notice, stick, source] =
    [".sv-look", "h2", ".sv-exit", ".sv-blocked", ".sv-stick", ".sv-source"].map((name) => panel.querySelector(name));
  const knob = stick.firstElementChild;
  const stairs = panel.querySelector(".sv-stairs");
  let crossing = null;

  // A landing in reach in plan may be behind glass, across a narrow gap or on another storey.
  function nearby() {
    let best = .85, choice = null;
    for (const link of station.analysis?.links ?? []) {
      for (const end of [link.low, link.high]) {
        const dx = end[0] - foot[0], dz = end[2] - foot[2];
        const distance = Math.hypot(dx, dz);
        if (distance >= best || Math.abs(end[1] - foot[1]) > .25) continue;
        const at = ground.move(foot, dx, dz);
        if (!at || Math.abs(at[1] - end[1]) > .001) continue;
        choice = { link, up: end === link.low };
        best = distance;
      }
    }
    return choice;
  }

  function climb() {
    if (crossing) return;
    const choice = nearby();
    if (!choice) return;
    const { link, up } = choice;
    // Use the same straight axis as the clearance check, even on mm-rounded treads.
    const [x, , z] = link.low, dx = link.high[0] - x, dz = link.high[2] - z;
    // Between two flights the path stays level from one end of the measured landing to the other.
    const [lower, upper = []] = (link.flights ?? [link.flight]).map((n) => station.analysis.flights[n].treads);
    const centres = [...lower, ...(link.landing ?? []), ...upper].map(([tx, ty, tz]) => {
      const t = ((tx - x) * dx + (tz - z) * dz) / (dx * dx + dz * dz);
      return [x + dx * t, ty, z + dz * t];
    });
    const path = [link.low, ...centres, link.high];
    if (!up) path.reverse();
    crossing = { path, approaching: true };
    blocked = false;
    surface.focus();
    wake();
  }

  // Approach on the current ground first. Follow the checked line through each measured
  // tread and landing at constant speed, ending on the opposite standable landing.
  function advance(distance) {
    while (crossing && distance > 0) {
      const to = crossing.path[0];
      const delta = to.map((value, i) => value - foot[i]);
      const length = Math.hypot(...delta);
      if (distance < length) {
        const next = foot.map((value, i) => value + delta[i] * distance / length);
        if (crossing.approaching) {
          const at = ground.move(foot, next[0] - foot[0], next[2] - foot[2]);
          if (!at) { crossing = null; blocked = true; return; }
          foot = at;
        } else foot = next;
        return;
      }
      foot = crossing.path.shift();
      crossing.approaching = false;
      distance -= length;
      if (!crossing.path.length) crossing = null;
    }
  }
  title.textContent = station.title;
  source.textContent = station.credit;
  root.append(panel);

  const camera = new PerspectiveCamera(62, 1, 0.08, 260);
  camera.rotation.order = "YXZ";
  const lamp = new PointLight("#ffdcae", 1, 0, 0.6);
  const held = new Set();
  const push = { x: 0, y: 0 };
  let ground = null;
  let scene = null;
  let foot = null;
  let yaw = 0;
  let pitch = 0;
  let look = null;
  let thumb = null;
  let blocked = false;
  let frame = 0;
  let last = 0;
  let listeners = null;

  function render() {
    camera.position.set(foot[0], foot[1] + EYE, foot[2]);
    camera.rotation.set(pitch, yaw, 0);
    camera.updateMatrixWorld();
    lamp.position.copy(camera.position);
    const choice = !crossing && nearby();
    stairs.hidden = !choice;
    if (choice) stairs.textContent = choice.up ? "階段を上る" : "階段を下りる";
    const text = blocked ? "モデル上、この先へは進めません" : "";
    if (notice.textContent !== text) notice.textContent = text;
    document.body.dataset.foot = JSON.stringify(foot);
    paint(scene, camera, HAZE_DENSITY);
  }

  /** Wanted direction in the view's own axes (right, ahead), at most 1 long. */
  function intent() {
    let x = push.x, y = push.y;
    for (const code of held) if (KEYS[code]) { x += KEYS[code][0]; y += KEYS[code][1]; }
    const length = Math.max(1, Math.hypot(x, y));
    return [x / length, y / length];
  }

  function walk(right, ahead, dt) {
    const steps = Math.ceil(dt / STEP);
    const reach = (SPEED * dt) / steps;
    const dx = (right * Math.cos(yaw) - ahead * Math.sin(yaw)) * reach;
    const dz = (-right * Math.sin(yaw) - ahead * Math.cos(yaw)) * reach;
    for (let i = 0; i < steps; i++) {
      const next = ground.move(foot, dx, dz);
      if (!next) return false;
      foot = next;
    }
    return true;
  }

  // Frames run only while something moves; a blocked walker waits for the next input.
  function tick(now) {
    frame = 0;
    const dt = last ? Math.min((now - last) / 1000, MAX_DT) : 0;
    last = now;
    let turn = 0;
    for (const code of held) turn += TURNS[code] ?? 0;
    yaw += turn * TURN * dt;
    const [right, ahead] = intent();
    const moving = right !== 0 || ahead !== 0;
    if (crossing) advance(dt * 1.05);
    else if (!moving) blocked = false;
    else if (dt) blocked = !walk(right, ahead, dt);
    render();
    if (crossing || turn || (moving && !(dt && blocked))) frame = requestAnimationFrame(tick);
    else last = 0;
  }

  function wake() {
    if (!frame) frame = requestAnimationFrame(tick);
  }

  function centreStick() {
    thumb = null;
    push.x = push.y = 0;
    knob.style.transform = "";
    wake();
  }

  function release() {
    held.clear();
    look = null;
    centreStick();
  }

  function moveStick(event) {
    if (event.pointerId !== thumb) return;
    const box = stick.getBoundingClientRect();
    let x = (event.clientX - box.left - box.width / 2) / STICK;
    let y = (event.clientY - box.top - box.height / 2) / STICK;
    const length = Math.max(1, Math.hypot(x, y));
    x /= length;
    y /= length;
    knob.style.transform = `translate(${x * STICK}px,${y * STICK}px)`;
    const live = Math.hypot(x, y) > 0.15;
    push.x = live ? x : 0;
    push.y = live ? -y : 0;
    wake();
  }

  function listen() {
    listeners = new AbortController();
    const on = (node, type, handler) => node.addEventListener(type, handler, { signal: listeners.signal });
    on(window, "keydown", (event) => {
      // macOS drops the keyup of a key released under Command, so a modifier lets go of everything.
      if (event.metaKey || event.ctrlKey || event.altKey) return release();
      if (event.code === "Escape") return exit();
      if (!KEYS[event.code] && !TURNS[event.code]) return;
      event.preventDefault();
      if (event.repeat) return;
      held.add(event.code);
      wake();
    });
    on(window, "keyup", (event) => { if (held.delete(event.code)) wake(); });
    on(window, "blur", release);
    on(document, "visibilitychange", release);
    on(surface, "pointerdown", (event) => {
      if (look || event.button) return;
      surface.setPointerCapture(event.pointerId);
      look = { id: event.pointerId, x: event.clientX, y: event.clientY };
    });
    on(surface, "pointermove", (event) => {
      if (look?.id !== event.pointerId) return;
      // The view follows the hand, about twice as fast as the picture itself.
      const rate = (2.2 * camera.fov * Math.PI) / 180 / surface.clientHeight;
      yaw += (event.clientX - look.x) * rate;
      pitch = clamp(pitch + (event.clientY - look.y) * rate, -PITCH, PITCH);
      look.x = event.clientX;
      look.y = event.clientY;
      wake();
    });
    on(surface, "lostpointercapture", (event) => { if (look?.id === event.pointerId) look = null; });
    on(stick, "pointerdown", (event) => {
      if (thumb !== null) return;
      stick.setPointerCapture(event.pointerId);
      thumb = event.pointerId;
      moveStick(event);
    });
    on(stick, "pointermove", moveStick);
    on(stick, "lostpointercapture", (event) => { if (event.pointerId === thumb) centreStick(); });
    on(stairs, "click", climb);
    on(leave, "click", exit);
  }

  function enter(link) {
    ground ??= stationGround(Object.entries(byKind).flatMap(([kind, meshes]) => meshes.map(({ geometry }) => (
      { kind, positions: geometry.attributes.position.array, indices: geometry.index.array }))));
    foot = ground.stand(link?.low ?? station.walk.spawn);
    if (!foot) return false;
    scene ??= buildScene(byKind, lamp, station.analysis);
    crossing = null;
    const [dx, dz] = link ? [link.high[0] - link.low[0], link.high[2] - link.low[2]] : station.walk.direction;
    yaw = Math.atan2(-dx, -dz);
    pitch = link ? -.27 : 0;
    blocked = false;
    panel.hidden = false;
    document.body.dataset.walk = "1";
    listen();
    surface.focus();
    return true;
  }

  function exit() {
    listeners.abort();
    listeners = null;
    release();
    cancelAnimationFrame(frame);
    frame = last = 0;
    panel.hidden = true;
    delete document.body.dataset.walk;
    delete document.body.dataset.foot;
    onExit();
  }

  return {
    enter,
    wake,
    get active() { return listeners !== null; },
    resize(width, height) {
      camera.aspect = width / height;
      camera.fov = width < height ? 75 : 62;
      camera.updateProjectionMatrix();
      render();
    },
  };
}
