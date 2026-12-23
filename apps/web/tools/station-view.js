// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
//
// Offline survey viewer for one generated underground station. The host page sets
// window.STATION = { id, title, credit, triangles, rooms, data, walk } with `data` a base64 GLB:
// metres, Y up (T.P. height), +X east, -Z north, meshes named by semantic kind. `walk` is
// { spawn: [x, y, z], direction: [dx, dz] }, or absent when the survey has no safe place to stand.
// `shells`, when present, is { data, sources: [{ credit, source, license }] }: buildings in the same frame,
// shown over the overview on request and never part of the station. The address "#building=<id>", with the
// building's exact id percent-encoded, opens the page with them shown and that one picked out.
import {
  Box3, BufferAttribute, Color, DepthTexture, DirectionalLight, DoubleSide, HalfFloatType, HemisphereLight, MOUSE,
  Mesh, MeshLambertMaterial, OrthographicCamera, PerspectiveCamera, Plane, PlaneGeometry, Scene, ShaderMaterial,
  Sphere, TOUCH, Vector2, Vector3, WebGLRenderTarget, WebGLRenderer,
} from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { diagnostics } from "./station-diagnostics.js";
import { createShells, PICKED } from "./station-shells.js";
import { createWalk } from "./station-walk.js";

const PAPER = "#f4eedf";
const PETROL = "#123f49";
const AMBER = "#cf8420";
/** Floor colour by T.P. height, deep to shallow; the ruler strip uses the same three stops. */
const RAMP = ["#23626e", "#86ada2", "#ecc987"].map((hex) => new Color(hex));
/** `tint` is how strongly a surface takes the height colour. */
const KINDS = {
  floor: { color: "#e6dcc4", tint: 1, layer: null },
  wall: { color: "#fbf6e9", tint: 0.16, layer: "shell" },
  door: { color: AMBER, tint: 0, layer: "shell" },
  window: { color: "#9ccbd0", tint: 0, layer: "shell" },
  ceiling: { color: "#d9d1be", tint: 0, layer: "ceiling" },
  fitment: { color: "#b8a583", tint: 0, layer: "fitment" },
};
const LAYERS = [
  { id: "shell", label: "壁・建具", on: true },
  { id: "ceiling", label: "天井", on: false },
  { id: "fitment", label: "設備", on: true },
];
const MODES = [
  { id: "solid", label: "立体" },
  { id: "plan", label: "平面" },
  { id: "perspective", label: "透視" },
];
const BIN = 0.25;
const MIN_SECTION = 0.5;
const FOV = 38;

const CSS = `
html,body{margin:0;height:100%;overflow:hidden;background:${PAPER}}
.sv{--paper:${PAPER};--ink:${PETROL};--soft:#4d6a6d;--rule:#cfc5ad;--amber:${AMBER};
  position:fixed;inset:0;color:var(--ink);-webkit-text-size-adjust:100%;
  font:13px/1.5 "Hiragino Sans","Hiragino Kaku Gothic ProN","Yu Gothic UI","Noto Sans JP",sans-serif;
  font-variant-numeric:tabular-nums}
.sv *{box-sizing:border-box}
.sv [hidden]{display:none!important}
.sv canvas.sv-view{position:absolute;inset:0;width:100%;height:100%;display:block;cursor:grab;outline-offset:-3px}
.sv canvas.sv-view:active{cursor:grabbing}
.sv button{font:inherit;color:inherit;background:none;border:0;margin:0;padding:0;cursor:pointer;
  -webkit-tap-highlight-color:transparent}
.sv :focus-visible{outline:2px solid var(--amber);outline-offset:2px}
.sv-ui{position:absolute;inset:0;pointer-events:none;display:grid;gap:12px;
  grid-template:"head ruler" auto "foot ruler" minmax(0,1fr) "dock dock" auto / minmax(0,1fr) auto;
  padding:max(18px,env(safe-area-inset-top)) max(20px,env(safe-area-inset-right))
    max(14px,env(safe-area-inset-bottom)) max(20px,env(safe-area-inset-left))}
.sv-head{grid-area:head;position:relative;justify-self:start;max-width:min(30rem,100%)}
.sv-head h1{margin:0;font:600 28px/1.25 "Hiragino Mincho ProN","Yu Mincho","Noto Serif JP",serif;
  letter-spacing:.03em;overflow-wrap:anywhere;text-shadow:0 0 6px var(--paper),0 0 2px var(--paper)}
.sv-note{display:inline-block;margin:6px 0 0;padding:2px 0 2px 10px;border-left:3px solid var(--amber);
  background:rgb(244 238 223/.85)}
.sv-pick{display:block;width:fit-content;font-size:12px;border-left:12px solid ${PICKED};overflow-wrap:anywhere}
.sv-pick b{display:inline-block}
.sv-pick span{display:block}
.sv .sv-enter{display:block;min-height:44px;margin-top:10px;padding:0 20px;pointer-events:auto;font-size:15px;font-weight:600;
  color:#fffaf0;background:var(--ink);border-bottom:3px solid var(--amber);border-radius:4px}
.sv .sv-enter:disabled{color:var(--ink);background:rgb(244 238 223/.94);cursor:default}
.sv-facts{margin-top:8px;pointer-events:auto}
.sv-facts summary{display:inline-block;padding:6px 0;cursor:pointer;color:var(--soft);
  text-decoration:underline;text-underline-offset:4px;text-decoration-color:var(--rule);list-style:none}
.sv-facts summary::-webkit-details-marker{display:none}
.sv-facts dl{display:grid;grid-template-columns:auto auto;gap:3px 18px;width:max-content;max-width:100%;
  margin:2px 0 0;padding:10px 14px;background:rgb(244 238 223/.93);border:1px solid var(--rule);border-radius:4px}
.sv-facts dt{color:var(--soft)}
.sv-facts dd{margin:0;text-align:right;font-weight:600}
.sv-analysis{display:inline-block;vertical-align:top;pointer-events:auto;position:relative;margin:6px 12px 0 0}
.sv-analysis summary{padding:7px 12px;background:var(--paper);color:var(--ink);font-weight:600;
  border:1px solid var(--ink);border-radius:4px;cursor:pointer}
.sv-analysis section{position:absolute;z-index:2;margin-top:4px;padding:12px;width:min(284px,100vw - 32px);
  background:#fffaf0;border:1px solid var(--rule);border-radius:4px;box-shadow:0 5px 16px #123f4920;
  max-height:calc(100dvh - 205px);overflow:auto}
.sv-analysis p{font-size:15px;margin:2px 0 10px}
.sv-analysis select{width:100%;font:inherit;color:inherit;background:var(--paper);height:40px;border:1px solid var(--rule)}
.sv-analysis div{display:flex;align-items:center;justify-content:space-between;margin-top:4px;font-weight:600}
.sv-analysis button{min-width:44px;min-height:44px;font-size:18px}
.sv-analysis button:disabled{opacity:.4}
.sv-analysis section>button{width:100%;color:white;background:var(--ink);font-size:14px;border-radius:4px;margin-top:6px}
.sv-analysis small{display:block;font-size:11px;color:var(--soft);overflow-wrap:anywhere}
.sv-analysis small:last-child{margin-top:8px}
.sv-pin{position:absolute;transform:translate(-50%,-100%);padding:2px 7px;color:white;background:#93351d;
  border:2px solid white;border-radius:100% 100% 100% 0;box-shadow:0 2px 4px #0003;pointer-events:none}
.sv-pin:first-child{background:var(--ink);transform:translate(-50%,0);border-radius:100% 0 100% 100%}
.sv-analysis+.sv-facts{display:inline-block;vertical-align:top}
.sv-analysis+.sv-facts dl{position:absolute;left:0}
@media (max-height:480px){.sv-analysis section{max-height:calc(100dvh - 165px)}}
.sv-foot{grid-area:foot;align-self:end;display:flex;align-items:flex-end;gap:16px}
.sv-compass{pointer-events:auto!important;width:44px;height:44px;border-radius:50%;
  background:rgb(244 238 223/.9)!important;border:1px solid var(--rule)!important}
.sv-compass span{display:flex;flex-direction:column;align-items:center;justify-content:center;
  width:100%;height:100%;font-size:11px;font-weight:600;line-height:1}
.sv-compass span::before{content:"";margin-bottom:3px;border:5px solid transparent;border-top:0;
  border-bottom:11px solid var(--amber)}
.sv-scale{padding-bottom:3px;font-size:12px;text-shadow:0 0 4px var(--paper)}
.sv-scale i{display:block;height:6px;margin-top:2px;border:solid var(--ink);border-width:0 1.5px 1.5px}
.sv-ruler{grid-area:ruler;align-self:center;height:min(100%,500px);min-height:170px;pointer-events:auto;
  display:flex;flex-direction:column;padding:10px 8px 8px 10px;background:rgb(244 238 223/.92);
  border:1px solid var(--rule);border-radius:4px;touch-action:none;user-select:none;-webkit-user-select:none}
.sv-ruler h2{margin:0;font-size:12px;line-height:1.4;font-weight:600;white-space:nowrap}
.sv-ruler p{margin:0;font-size:11px;line-height:1.4;color:var(--soft);white-space:nowrap}
.sv-track{position:relative;flex:1;min-height:0;margin:26px 34px 26px 0}
.sv-track canvas{position:absolute;inset:0;width:100%;height:100%;image-rendering:pixelated;
  background:#e9e0cb}
.sv-mask{position:absolute;left:0;right:0;background:rgb(244 238 223/.82)}
.sv-tick{position:absolute;left:100%;transform:translateY(-50%);padding-left:9px;font-size:11px;line-height:1;
  color:var(--soft);white-space:nowrap}
.sv-tick::before{content:"";position:absolute;left:0;top:50%;width:6px;border-top:1px solid var(--soft)}
.sv-grip{position:absolute;right:0;left:-74px;height:40px;cursor:ns-resize;touch-action:none}
.sv-grip.up{transform:translateY(-100%);border-bottom:2px solid var(--amber)}
.sv-grip.low{border-top:2px solid var(--amber)}
.sv-grip span{position:absolute;left:0;width:70px;padding:3px 0;text-align:center;font-size:12px;line-height:18px;
  font-weight:600;color:#fffaf0;background:var(--ink)}
.sv-grip.up span{bottom:-2px;border-radius:4px 4px 0 0}
.sv-grip.low span{top:-2px;border-radius:0 0 4px 4px}
.sv-full{position:relative;z-index:1;min-height:32px;font-size:12px!important;text-decoration:underline!important;text-underline-offset:3px}
.sv-full:disabled{color:var(--soft);opacity:.55;text-decoration:none!important;cursor:default}
.sv-dock{grid-area:dock;display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:8px 12px}
.sv-set{display:flex;pointer-events:auto;background:rgb(244 238 223/.94);border:1px solid var(--ink);
  border-radius:4px;overflow:hidden}
.sv-set button{min-height:42px;padding:0 16px;white-space:nowrap}
.sv-set button+button{border-left:1px solid var(--rule)}
.sv-set button:focus-visible{outline-offset:-4px}
.sv-modes button[aria-pressed=true]{background:var(--ink);color:#fffaf0;font-weight:600}
.sv-layers{border-color:var(--rule)}
.sv-layers button::before{content:"";display:inline-block;width:9px;height:9px;margin-right:7px;
  border:1.5px solid var(--soft);border-radius:2px}
.sv-layers button[aria-pressed=true]::before{background:var(--amber);border-color:var(--amber)}
.sv-layers button[aria-pressed=false]{color:var(--soft)}
.sv-layers button:disabled{opacity:.45;cursor:default}
.sv-credit{pointer-events:auto;flex-basis:100%;margin:0;text-align:center;font-size:11.5px;line-height:1.45;color:var(--ink);
  overflow-wrap:anywhere;text-shadow:0 0 4px var(--paper),0 0 2px var(--paper)}
.sv-status{position:absolute;inset:0;display:grid;place-content:center;padding:24px;text-align:center;
  background:var(--paper);font-size:15px}
.sv-status strong{display:block;margin-bottom:6px;font:600 22px/1.4 "Hiragino Mincho ProN","Yu Mincho",serif}
@media (max-width:640px){
  .sv-ui{gap:8px;grid-template-areas:"head head" "foot ruler" "dock dock";
    padding-left:max(12px,env(safe-area-inset-left));padding-right:max(12px,env(safe-area-inset-right))}
  .sv-head h1{font-size:22px}
  .sv-facts{margin-top:2px}
  .sv-facts dl{position:absolute;z-index:1}
  .sv-ruler{height:min(100%,380px)}
  .sv-set button{padding:0 13px}
}
@media (max-height:480px){
  .sv-ui{gap:6px;padding-top:max(10px,env(safe-area-inset-top));padding-bottom:max(6px,env(safe-area-inset-bottom))}
  .sv-head h1{font-size:20px}
  .sv-note{margin-top:2px;font-size:12px}
  .sv-facts{margin-top:0}
  .sv-facts dl{position:absolute;z-index:1}
  .sv-ruler{padding-top:6px;padding-bottom:2px}
  .sv-ruler p{display:none}
  .sv-dock{gap:4px 10px}
  .sv-set button{min-height:38px;padding:0 12px}
  .sv-credit{font-size:11px}
}`;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(label, onClick) {
  const node = el("button", "", label);
  node.type = "button";
  node.addEventListener("click", onClick);
  return node;
}

const number = (value, digits = 0) =>
  value.toLocaleString("ja-JP", { minimumFractionDigits: digits, maximumFractionDigits: digits, signDisplay: "negative" })
    .replace("-", "−");
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function decode(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

/** The loader may suffix names, and splits a multi-primitive mesh into children of the named group. */
function kindOf(object) {
  for (let node = object; node; node = node.parent) {
    const match = /^(floor|wall|ceiling|fitment|door|window)/i.exec(node.name);
    if (match) return match[1].toLowerCase();
  }
  return "fitment";
}

/** Positions on their own: the GLB interleaves them with normals this viewer does not use. */
function packed({ data: { array, stride }, offset, count }) {
  const out = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const from = i * stride + offset;
    out[i * 3] = array[from];
    out[i * 3 + 1] = array[from + 1];
    out[i * 3 + 2] = array[from + 2];
  }
  return new BufferAttribute(out, 3);
}

/** Horizontal floor area per height bin. It shows where the levels are without naming them. */
function floorProfile(meshes, low, high) {
  const bins = new Float64Array(Math.max(1, Math.ceil((high - low) / BIN)));
  const a = new Vector3(), b = new Vector3(), c = new Vector3();
  for (const mesh of meshes) {
    const { index, attributes: { position } } = mesh.geometry;
    const count = index ? index.count : position.count;
    const read = (out, i) => out.fromBufferAttribute(position, index ? index.getX(i) : i).applyMatrix4(mesh.matrixWorld);
    for (let i = 0; i + 2 < count; i += 3) {
      read(a, i); read(b, i + 1); read(c, i + 2);
      const area = Math.abs((b.x - a.x) * (c.z - a.z) - (c.x - a.x) * (b.z - a.z)) / 2;
      bins[clamp(Math.floor(((a.y + b.y + c.y) / 3 - low) / BIN), 0, bins.length - 1)] += area;
    }
  }
  return bins;
}

/** Heights holding the middle 96% of the floor area, so one stray surface cannot flatten the colours. */
function rampRange(bins, low, high) {
  const total = bins.reduce((sum, area) => sum + area, 0);
  if (!total) return [low, high];
  const at = (share) => {
    let sum = 0;
    const i = bins.findIndex((area) => (sum += area) >= total * share);
    return low + (i + 0.5) * BIN;
  };
  const from = at(0.02);
  return [from, Math.max(from + 1, at(0.98))];
}

function samplePoints(meshes) {
  const total = meshes.reduce((sum, mesh) => sum + mesh.geometry.attributes.position.count, 0);
  const stride = Math.max(1, Math.floor(total / 24000));
  const points = [];
  for (const mesh of meshes) {
    const { position } = mesh.geometry.attributes;
    for (let i = 0; i < position.count; i += stride) {
      points.push(new Vector3().fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld));
    }
  }
  return points;
}

/** Angle of the station's long axis in the XZ plane. */
function longAxis(points) {
  let mx = 0, mz = 0, xx = 0, zz = 0, xz = 0;
  for (const p of points) { mx += p.x / points.length; mz += p.z / points.length; }
  for (const p of points) {
    xx += (p.x - mx) ** 2; zz += (p.z - mz) ** 2; xz += (p.x - mx) * (p.z - mz);
  }
  return Math.atan2(2 * xz, xx - zz) / 2;
}

function surfaceMaterial({ color, tint }, planes, shared) {
  // Flat shading takes the normal from the visible face, so mixed winding in the survey does not matter.
  const material = new MeshLambertMaterial({ color, side: DoubleSide, flatShading: true, clippingPlanes: planes });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared, { uTint: { value: tint } });
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying float vTp;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvTp = (modelMatrix * vec4(transformed, 1.0)).y;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>
varying float vTp;
uniform float uTint;
uniform float uCut;
uniform vec2 uRange;
uniform vec3 uRamp[3];
uniform vec3 uCutColor;`)
      .replace("#include <color_fragment>", `#include <color_fragment>
float tpT = clamp((vTp - uRange.x) / (uRange.y - uRange.x), 0.0, 1.0);
vec3 tpColor = tpT < 0.5 ? mix(uRamp[0], uRamp[1], tpT * 2.0) : mix(uRamp[1], uRamp[2], tpT * 2.0 - 1.0);
diffuseColor.rgb = mix(diffuseColor.rgb, tpColor, uTint);`)
      // Ink the rim where the upper section cuts a surface.
      .replace("#include <opaque_fragment>", `#include <opaque_fragment>
gl_FragColor.rgb = mix(gl_FragColor.rgb, uCutColor, step(uCut - min(fwidth(vTp) * 2.0, 0.4), vTp));`);
  };
  return material;
}

/**
 * Contact shading and drawn edges from the depth buffer. Raw depth is linear across a plane on screen in both
 * projections, so the second difference of opposite samples is zero on any flat surface, however steep.
 */
function inkMaterial(target) {
  return new ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tColor: { value: target.texture },
      tDepth: { value: target.depthTexture },
      uTexel: { value: new Vector2() },
      uNear: { value: 0 },
      uFar: { value: 1 },
      uOrtho: { value: true },
      uPixel: { value: 1 },
      uHaze: { value: 0 },
      uInk: { value: new Color(PETROL) },
    },
    vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
    fragmentShader: `
varying vec2 vUv;
uniform sampler2D tColor;
uniform highp sampler2D tDepth;
uniform vec2 uTexel;
uniform float uNear;
uniform float uFar;
uniform bool uOrtho;
uniform float uPixel;
uniform float uHaze;
uniform vec3 uInk;
float bend(float d, vec2 offset) {
  return 2.0 * d - texture2D(tDepth, vUv + offset * uTexel).r - texture2D(tDepth, vUv - offset * uTexel).r;
}
void main() {
  vec3 color = texture2D(tColor, vUv).rgb;
  float d = texture2D(tDepth, vUv).r;
  if (d < 1.0) {
    float z = uNear * uFar / (uFar - d * (uFar - uNear));
    float metres = uOrtho ? uFar - uNear : z * z * (uFar - uNear) / (uNear * uFar);
    float pixel = uOrtho ? uPixel : uPixel * z;
    float clear = exp(-uHaze * uHaze * z * z);
    float radius = clamp(1.8 / pixel, 3.0, 26.0);
    float turn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 0.5236;
    float shade = 0.0;
    for (int i = 0; i < 12; i++) {
      float angle = turn + float(i) * 0.5236;
      float reach = radius * (i % 2 == 0 ? 1.0 : 0.45);
      float rise = bend(d, vec2(cos(angle), sin(angle)) * reach) * metres / (reach * pixel);
      shade += smoothstep(0.1, 1.2, rise) * (1.0 - smoothstep(4.0, 10.0, rise));
    }
    color *= 1.0 - 0.6 * clear * shade / 12.0;
    float edge = max(abs(bend(d, vec2(1.0, 0.0))), abs(bend(d, vec2(0.0, 1.0)))) * metres / pixel;
    float weight = mix(0.5, 0.16, smoothstep(0.15, 1.0, pixel));
    color = mix(color, uInk, smoothstep(1.3, 3.5, edge) * weight * clear);
  }
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
}`,
  });
}

function buildInterface(station) {
  document.head.append(el("style", "", CSS));
  const root = el("main", "sv");
  const canvas = el("canvas", "sv-view");
  canvas.tabIndex = 0;
  canvas.setAttribute("aria-label", "地下空間の立体図。ドラッグで回転、二本指または右ドラッグで移動、ホイールまたはピンチで拡大縮小");
  const ui = el("div", "sv-ui");
  ui.hidden = true;
  const status = el("div", "sv-status", "地下モデルを読み込んでいます…");
  status.setAttribute("role", "status");

  const head = el("header", "sv-head");
  const facts = el("details", "sv-facts");
  facts.open = window.innerWidth > 640 && window.innerHeight > 480;
  const factList = el("dl");
  facts.append(el("summary", "", "寸法とデータ量"), factList);
  head.append(el("h1", "", station.title), el("p", "sv-note", "未検証の地下モデルです。経路案内には使えません。"), facts);

  const foot = el("div", "sv-foot");
  const dock = el("div", "sv-dock");
  const ruler = el("section", "sv-ruler");
  ui.append(head, ruler, foot, dock);
  root.append(canvas, ui, status);
  document.body.append(root);
  return { root, canvas, ui, status, head, factList, foot, dock, ruler };
}

function fail(status, message) {
  status.hidden = false;
  status.setAttribute("role", "alert");
  status.replaceChildren(el("strong", "", "図を表示できません"), document.createTextNode(message));
  document.body.dataset.error = "1";
}

/** Height ruler: two grips bound the visible section in T.P. metres. */
function buildRuler(panel, bins, range, low, high, onChange) {
  const section = { lower: low, upper: high, set };
  const percent = (value) => `${((high - value) / (high - low)) * 100}%`;

  const track = el("div", "sv-track");
  track.style.width = "30px";
  const strip = el("canvas");
  strip.width = 30;
  strip.height = bins.length;
  const context = strip.getContext("2d");
  const peak = Math.max(...bins) || 1;
  const color = new Color();
  bins.forEach((area, i) => {
    if (!area) return;
    const t = clamp((low + (i + 0.5) * BIN - range[0]) / (range[1] - range[0]), 0, 1) * 2;
    color.lerpColors(RAMP[t < 1 ? 0 : 1], RAMP[t < 1 ? 1 : 2], t < 1 ? t : t - 1);
    context.fillStyle = color.getStyle();
    context.fillRect(0, bins.length - 1 - i, Math.max(2, Math.sqrt(area / peak) * 30), 1);
  });
  const above = el("div", "sv-mask");
  above.style.top = "0";
  const below = el("div", "sv-mask");
  below.style.bottom = "0";
  track.append(strip, above, below);

  const step = [1, 2, 5, 10, 20, 50].find((size) => (high - low) / size <= 7) ?? 100;
  for (let value = Math.ceil(low / step) * step; value <= high; value += step) {
    const tick = el("span", "sv-tick", number(value));
    tick.style.top = percent(value);
    track.append(tick);
  }

  const reset = button("全高に戻す", () => set(low, high));
  reset.className = "sv-full";

  const grips = [["upper", "up", "断面の上端"], ["lower", "low", "断面の下端"]].map(([key, side, name]) => {
    const grip = el("div", `sv-grip ${side}`);
    const value = el("span");
    grip.append(value);
    grip.tabIndex = 0;
    grip.setAttribute("role", "slider");
    grip.setAttribute("aria-orientation", "vertical");
    grip.setAttribute("aria-label", name);
    const move = (next) =>
      key === "upper" ? set(section.lower, clamp(next, section.lower + MIN_SECTION, high))
        : set(clamp(next, low, section.upper - MIN_SECTION), section.upper);
    let drag = null;
    grip.addEventListener("pointerdown", (event) => {
      grip.setPointerCapture(event.pointerId);
      drag = { y: event.clientY, value: section[key] };
    });
    grip.addEventListener("pointermove", (event) => {
      if (drag) move(drag.value - ((event.clientY - drag.y) / track.clientHeight) * (high - low));
    });
    grip.addEventListener("lostpointercapture", () => { drag = null; });
    grip.addEventListener("keydown", (event) => {
      const delta = { ArrowUp: 0.5, ArrowRight: 0.5, ArrowDown: -0.5, ArrowLeft: -0.5, PageUp: 3, PageDown: -3 }[event.key];
      if (delta) move(section[key] + delta);
      else if (event.key === "Home") move(low);
      else if (event.key === "End") move(high);
      else return;
      event.preventDefault();
    });
    track.append(grip);
    return { key, grip, value };
  });

  function set(lower, upper) {
    section.lower = Math.round(lower * 10) / 10;
    section.upper = Math.round(upper * 10) / 10;
    for (const { key, grip, value } of grips) {
      const text = `${number(section[key], 1)} m`;
      grip.style.top = percent(section[key]);
      value.textContent = text;
      grip.setAttribute("aria-valuemin", String(low));
      grip.setAttribute("aria-valuemax", String(high));
      grip.setAttribute("aria-valuenow", String(section[key]));
      grip.setAttribute("aria-valuetext", `T.P. ${text}`);
    }
    above.style.height = percent(section.upper);
    below.style.height = `${((section.lower - low) / (high - low)) * 100}%`;
    reset.disabled = section.lower === low && section.upper === high;
    onChange(section);
  }

  panel.setAttribute("aria-label", "高さ断面");
  panel.append(el("h2", "", "高さ断面"), el("p", "", "T.P. m"), track, el("p", "", "色＝床の高さ"), reset);
  set(low, high);
  return section;
}

async function start(station, view) {
  const { root, canvas, ui, status, head, factList, foot, dock, ruler } = view;
  const renderer = new WebGLRenderer({ canvas, antialias: false });
  renderer.localClippingEnabled = true;

  const model = (await new GLTFLoader().parseAsync(decode(station.data), "")).scene;
  station.data = "";
  model.updateMatrixWorld(true);
  const meshes = [];
  model.traverse((object) => { if (object.isMesh) meshes.push(object); });
  if (!meshes.length) throw new Error("GLB has no meshes");

  const box = new Box3().setFromObject(model);
  const size = box.getSize(new Vector3());
  const sphere = box.getBoundingSphere(new Sphere());
  /** What the camera has to hold: the station, or its surroundings too while they are shown. */
  let { center, radius } = sphere;
  const low = Math.floor(box.min.y * 10) / 10;
  const high = Math.max(low + 1, Math.ceil(box.max.y * 10) / 10);

  const byKind = {};
  for (const mesh of meshes) (byKind[kindOf(mesh)] ??= []).push(mesh);
  const bins = floorProfile(byKind.floor ?? [], low, high);
  const range = rampRange(bins, low, high);
  const points = samplePoints(meshes);

  const planes = [new Plane(new Vector3(0, 1, 0), 0), new Plane(new Vector3(0, -1, 0), 0)];
  const shared = {
    uCut: { value: 1e6 },
    uRange: { value: new Vector2(...range) },
    uRamp: { value: RAMP },
    uCutColor: { value: new Color(PETROL) },
  };
  for (const [kind, group] of Object.entries(byKind)) {
    const material = surfaceMaterial(KINDS[kind], planes, shared);
    for (const mesh of group) {
      mesh.material = material;
      for (const name of Object.keys(mesh.geometry.attributes)) {
        if (name !== "position") mesh.geometry.deleteAttribute(name);
      }
      const { position } = mesh.geometry.attributes;
      if (position.isInterleavedBufferAttribute) mesh.geometry.setAttribute("position", packed(position));
    }
  }

  const scene = new Scene();
  scene.background = new Color(PAPER);
  const sun = new DirectionalLight("#fff3dc", 1.5);
  scene.add(model, new HemisphereLight("#ffffff", "#a9a08c", 2), sun);

  const target = new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: 4, depthTexture: new DepthTexture(1, 1) });
  const ink = inkMaterial(target);
  const sheet = new Mesh(new PlaneGeometry(2, 2), ink);
  sheet.frustumCulled = false;
  const sheetScene = new Scene();
  sheetScene.add(sheet);

  const shells = station.shells &&
    createShells((await new GLTFLoader().parseAsync(decode(station.shells.data), "")).scene, ink);
  if (shells) station.shells.data = "";

  const ortho = new OrthographicCamera();
  const perspective = new PerspectiveCamera(FOV);
  const tan = Math.tan((FOV * Math.PI) / 360);
  let camera = ortho;
  let mode = "solid";
  let orthoHeight = 1;
  let width = 1;
  let height = 1;
  /** True until the user moves the view: a resize or mode change then frames the whole station again. */
  let framed = true;
  let queued = false;
  let walk = null;
  /** The view to go back to while the surroundings are shown; null while they are away. */
  let returnTo = null;
  /** The layer of the one building the address names, drawn while the surroundings are shown. */
  let picked;

  const controls = new OrbitControls(ortho, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.12;
  controls.zoomToCursor = true;
  controls.maxPolarAngle = Math.PI / 2 - 0.02;
  controls.minDistance = 8;
  controls.maxDistance = radius * 16;
  controls.listenToKeyEvents(canvas);
  controls.addEventListener("start", () => { framed = false; });
  controls.addEventListener("change", requestRender);

  // Bottom left: north arrow and scale bar.
  const needle = el("span", "", "北");
  const compass = button("", () => {
    framed = false;
    aim(controls.target.clone(), visibleHeight(), 0, controls.getPolarAngle());
  });
  compass.className = "sv-compass";
  compass.setAttribute("aria-label", "北を上にする");
  compass.append(needle);
  const scale = el("div", "sv-scale");
  const scaleText = el("span");
  const scaleBar = el("i");
  scale.append(scaleText, scaleBar);
  foot.append(compass, scale);

  const facts = [
    ["東西", `${number(size.x)} m`],
    ["南北", `${number(size.z)} m`],
    ["高さ（T.P.）", `${number(box.min.y, 1)} 〜 ${number(box.max.y, 1)} m`],
    ["Room 要素", number(station.rooms)],
    ["三角形数", number(station.triangles)],
  ];
  for (const [name, value] of facts) factList.append(el("dt", "", name), el("dd", "", value));

  // Bottom: view, layers, reset, credit.
  const modes = el("div", "sv-set sv-modes");
  modes.setAttribute("role", "group");
  modes.setAttribute("aria-label", "表示方法");
  const modeButtons = MODES.map(({ id, label }) => {
    const node = button(label, () => setMode(id));
    modes.append(node);
    return { id, node };
  });
  const layers = el("div", "sv-set sv-layers");
  layers.setAttribute("role", "group");
  layers.setAttribute("aria-label", "表示する部位");
  for (const { id, label, on } of LAYERS) {
    const group = Object.keys(byKind).filter((kind) => KINDS[kind].layer === id).flatMap((kind) => byKind[kind]);
    if (!group.length) continue;
    const show = (visible) => {
      for (const mesh of group) mesh.visible = visible;
      node.setAttribute("aria-pressed", String(visible));
      requestRender();
    };
    const node = button(label, () => show(node.getAttribute("aria-pressed") !== "true"));
    layers.append(node);
    show(on);
  }
  const whole = el("div", "sv-set");
  whole.append(button("全体表示", fit));
  const credit = el("p", "sv-credit");
  cite(credit, station);
  dock.append(modes, layers, whole, credit);

  function cite(line, { credit, source, license }) {
    line.append(credit);
    for (const [label, url] of [["出典", source], ["利用条件", license]]) {
      const link = el("a", "", label);
      link.href = url;
      link.style.color = "inherit";
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      line.append(" · ", link);
    }
  }

  let tryFlight;
  if (station.walk) {
    const label = "一人称で歩く";
    const enter = button(label, () => startWalk());
    tryFlight = startWalk;
    function startWalk(link) {
      if (enter.disabled) return;
      enter.disabled = true;
      enter.textContent = "歩行の準備中…";
      // Let the label paint before the ground index blocks the page.
      setTimeout(() => {
        if (!walk.enter(link)) {
          enter.textContent = "安全に立てる床を確認できません";
          return;
        }
        enter.disabled = false;
        enter.textContent = label;
        controls.enabled = false;
        ui.hidden = true;
        resize();
      }, 50);
    }
    enter.className = "sv-enter";
    head.querySelector(".sv-note").after(enter);
    walk = createWalk({
      root, station, byKind,
      paint: (world, lens, haze) => paint(world, lens, 2 * Math.tan((lens.fov * Math.PI) / 360), haze),
      onExit() {
        controls.enabled = true;
        ui.hidden = false;
        resize();
        enter.focus();
      },
    });
  }

  const section = buildRuler(ruler, bins, range, low, high, ({ lower, upper }) => {
    planes[0].constant = lower === low ? 1 - low : -lower;
    planes[1].constant = upper === high ? high + 1 : upper;
    shared.uCut.value = upper === high ? 1e6 : upper;
    requestRender();
  });

  const project = station.analysis && diagnostics({
    analysis: station.analysis, head, ui, tryFlight,
    focus(a, b) {
      framed = false;
      const from = new Vector3(...a), to = new Vector3(...b);
      const span = Math.max(8, from.distanceTo(to) * 2.3) * Math.max(1, height / width);
      section.set(Math.max(low, Math.min(a[1], b[1]) - .35), Math.min(high, Math.max(a[1], b[1]) + 1.2));
      setMode("plan");
      const target = from.lerp(to, .5);
      if (width < 700) target.z -= span * .16;
      aim(target, span, 0, 1e-4);
    },
    reset() {
      section.set(low, high);
      fit();
    },
  });

  let arrive;
  if (shells) {
    const toggle = button("周辺の建物", () => surround(!returnTo));
    toggle.setAttribute("aria-pressed", "false");
    const set = el("div", "sv-set sv-layers");
    set.append(toggle);
    modes.after(set);
    const caution = el("span", "", "周辺の建物は位置の目安です。地下との接続は示しません。");
    caution.hidden = true;
    const line = el("p", "sv-credit");
    line.append(caution, "周辺の建物（未検証）：");
    station.shells.sources.forEach((entry, i) => {
      if (i) line.append("／");
      cite(line, entry);
    });
    dock.append(line);

    const label = el("p", "sv-note sv-pick");
    label.hidden = true;
    const name = el("b");
    label.append("選択中の建物（赤）：", name, el("span", "", "外観の参考です。入口・経路・店舗の位置ではありません。"));
    head.querySelector(".sv-note").after(label);

    /** Pick out the building the address names. One without a building's exact id picks none. */
    arrive = () => {
      const id = new URLSearchParams(location.hash.slice(1)).get("building");
      picked = shells.pick(id);
      name.textContent = picked ? id : "";
      if (picked && !returnTo && !toggle.disabled) return surround(true);
      label.hidden = !(picked && returnTo);
      requestRender();
    };
    window.addEventListener("hashchange", arrive);

    // Capture, so the buildings are away before the inspector aims the camera at its first finding.
    const inspector = head.querySelector(".sv-analysis");
    inspector?.addEventListener("toggle", () => {
      if (returnTo && inspector.open) surround(false);
      toggle.disabled = inspector.open;
    }, true);

    /** Show the buildings in a view that holds their full height, or put them away and go back to the view before. */
    function surround(on) {
      // Finish a flick first, or its momentum would carry over into the other view.
      controls.enableDamping = false;
      controls.update();
      controls.enableDamping = true;
      const back = returnTo;
      returnTo = on ? {
        mode, framed, aspect: width / height, at: controls.target.clone(), span: visibleHeight(),
        azimuth: controls.getAzimuthalAngle(), polar: controls.getPolarAngle(),
      } : null;
      ({ center, radius } = on ? new Box3().setFromPoints(shells.corners).union(box).getBoundingSphere(new Sphere()) : sphere);
      controls.maxDistance = radius * 16;
      toggle.setAttribute("aria-pressed", String(on));
      caution.hidden = !on;
      label.hidden = !(on && picked);
      framed = true;
      setMode(on ? mode : back.mode);
      // An automatic framing whose window has changed shape since keeps the fresh fit.
      if (on || (back.framed && back.aspect !== width / height)) return;
      aim(back.at, back.span, back.azimuth, back.polar);
      framed = back.framed;
    }
  }

  function visibleHeight() {
    return camera === ortho ? orthoHeight / ortho.zoom : 2 * tan * camera.position.distanceTo(controls.target);
  }

  function homeAngles() {
    // Landscape screens see the long side; portrait screens look down the length. Both from the south.
    const axis = longAxis(points) + (width > height ? Math.PI / 2 : 0);
    const flip = Math.sin(axis) < 0 ? Math.PI : 0;
    return { azimuth: Math.PI / 2 - axis - flip + 0.42, polar: width > height ? 0.94 : 0.82 };
  }

  function direction(azimuth, polar) {
    return new Vector3(Math.sin(polar) * Math.sin(azimuth), Math.cos(polar), Math.sin(polar) * Math.cos(azimuth));
  }

  /** Point the current mode's camera at `at`, with `span` metres visible from top to bottom. */
  function aim(at, span, azimuth, polar) {
    camera = mode === "perspective" ? perspective : ortho;
    if (camera === ortho) {
      orthoHeight = span;
      ortho.zoom = 1;
      controls.minZoom = span / (radius * 8);
      controls.maxZoom = Math.max(1, span / 6);
    }
    const distance = camera === ortho ? radius * 2 : span / (2 * tan);
    controls.object = camera;
    controls.target.copy(at);
    camera.position.copy(at).addScaledVector(direction(azimuth, polar), distance);
    const turnable = mode !== "plan";
    controls.enableRotate = turnable;
    controls.mouseButtons.LEFT = turnable ? MOUSE.ROTATE : MOUSE.PAN;
    controls.touches.ONE = turnable ? TOUCH.ROTATE : TOUCH.PAN;
    shapeCameras();
    controls.update();
    requestRender();
  }

  /** Frame the visible section inside the part of the screen the panels leave free. */
  function fit() {
    const home = homeAngles();
    const azimuth = mode === "plan" ? 0 : home.azimuth;
    const polar = mode === "plan" ? 1e-4 : home.polar;
    const back = direction(azimuth, polar);
    const right = new Vector3(Math.cos(azimuth), 0, -Math.sin(azimuth));
    const up = back.clone().cross(right);
    const inside = points.filter((p) => p.y >= section.lower && p.y <= section.upper);
    const bounds = new Box3();
    const local = new Vector3();
    const visible = (inside.length ? inside : points).concat(returnTo ? shells.corners : []);
    for (const p of visible) bounds.expandByPoint(local.set(p.dot(right), p.dot(up), p.dot(back)));
    const middle = bounds.getCenter(new Vector3());

    const topInset = head.offsetTop + head.offsetHeight + 12;
    const bottomInset = dock.offsetHeight + 28;
    const rightInset = ruler.offsetWidth + (width > 640 ? 80 : 24);
    const leftInset = 24;
    const freeWidth = Math.max(80, width - leftInset - rightInset);
    const freeHeight = Math.max(80, height - topInset - bottomInset);

    let span;
    if (mode === "perspective") {
      const tanX = (tan * freeWidth) / height;
      const tanY = (tan * freeHeight) / height;
      let distance = 0;
      for (const p of visible) {
        const x = Math.abs(p.dot(right) - middle.x) / tanX;
        const y = Math.abs(p.dot(up) - middle.y) / tanY;
        distance = Math.max(distance, p.dot(back) - middle.z + Math.max(x, y));
      }
      span = 2 * tan * distance;
    } else {
      const extent = bounds.getSize(new Vector3());
      span = Math.max(extent.x / freeWidth, extent.y / freeHeight, 0.01) * height;
    }
    const pixel = span / height;
    const at = new Vector3()
      .addScaledVector(right, middle.x + ((rightInset - leftInset) / 2) * pixel)
      .addScaledVector(up, middle.y + ((topInset - bottomInset) / 2) * pixel)
      .addScaledVector(back, middle.z);
    aim(at, span, azimuth, polar);
    framed = true;
  }

  function setMode(next) {
    const span = visibleHeight();
    const from = mode;
    mode = next;
    for (const { id, node } of modeButtons) node.setAttribute("aria-pressed", String(id === next));
    if (framed) return fit();
    const home = homeAngles();
    if (next === "plan") aim(controls.target.clone(), span, 0, 1e-4);
    else if (from === "plan") aim(controls.target.clone(), span, home.azimuth, home.polar);
    else aim(controls.target.clone(), span, controls.getAzimuthalAngle(), controls.getPolarAngle());
  }

  /** Aspect, and a depth range tight around the station so the depth buffer stays precise. */
  function shapeCameras() {
    const aspect = width / height;
    ortho.top = orthoHeight / 2;
    ortho.bottom = -ortho.top;
    ortho.right = ortho.top * aspect;
    ortho.left = -ortho.right;
    perspective.aspect = aspect;
    const depth = center.clone().sub(camera.position).dot(camera.getWorldDirection(new Vector3()));
    const reach = radius * 1.02;
    camera.near = camera === ortho ? depth - reach : Math.max(radius / 1500, depth - reach);
    camera.far = Math.max(camera.near + 1, depth + reach);
    camera.updateProjectionMatrix();
  }

  function updateMarks() {
    needle.style.transform = `rotate(${controls.getAzimuthalAngle()}rad)`;
    scale.hidden = camera !== ortho;
    if (camera !== ortho) return;
    const pixel = visibleHeight() / height;
    const limit = 120 * pixel;
    const power = 10 ** Math.floor(Math.log10(limit));
    const length = [5, 2, 1].find((n) => n * power <= limit) * power;
    scaleText.textContent = `${number(length, length < 1 ? 1 : 0)} m`;
    scaleBar.style.width = `${length / pixel}px`;
  }

  /**
   * `span` is the metres visible from top to bottom; for a perspective lens, at one metre.
   * `overlay` lays the world over what the canvas already shows, instead of the ink sheet that replaces it.
   */
  function paint(world, lens, span, haze, overlay) {
    const { uniforms } = ink;
    uniforms.uNear.value = lens.near;
    uniforms.uFar.value = lens.far;
    uniforms.uOrtho.value = lens === ortho;
    uniforms.uPixel.value = span / target.height;
    uniforms.uHaze.value = haze;
    renderer.setRenderTarget(target);
    renderer.render(world, lens);
    renderer.setRenderTarget(null);
    renderer.autoClear = !overlay;
    renderer.render(overlay ?? sheetScene, lens);
    renderer.autoClear = true;
  }

  function render() {
    shapeCameras();
    const span = camera === ortho ? visibleHeight() : 2 * tan;
    paint(scene, camera, span, 0);
    if (returnTo) {
      paint(shells.scene, camera, span, 0, shells.sheet);
      if (picked) paint(picked.scene, camera, span, 0, picked.sheet);
    }
    updateMarks();
    project?.(camera, section);
  }

  // Frames run only on request; while damping settles, controls.update() asks for the next one.
  function requestRender() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      if (walk?.active) return walk.wake();
      controls.update();
      render();
    });
  }

  function resize() {
    width = Math.max(1, root.clientWidth);
    height = Math.max(1, root.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    renderer.setSize(width, height, false);
    const pixels = renderer.getDrawingBufferSize(new Vector2());
    target.setSize(pixels.x, pixels.y);
    ink.uniforms.uTexel.value.set(1 / pixels.x, 1 / pixels.y);
    if (walk?.active) return walk.resize(width, height);
    if (framed) fit();
    render();
  }

  ui.hidden = false;
  width = root.clientWidth;
  height = root.clientHeight;
  // Light from the upper left of the opening view, as on a printed relief map.
  sun.position.copy(direction(homeAngles().azimuth - 0.9, 0.7));
  setMode("solid");
  arrive?.();
  resize();
  const layout = new ResizeObserver(resize);
  layout.observe(root);
  layout.observe(head);
  canvas.addEventListener("webglcontextrestored", requestRender);
  status.hidden = true;
  document.body.dataset.ready = "1";
}

const station = window.STATION;
const view = buildInterface(station ?? {});
// Let the loading message paint before the decode blocks the page.
setTimeout(() => {
  start(station, view).catch((error) => {
    console.error(error);
    fail(view.status, "立体図の読み込みか描画に失敗しました。WebGL が使える別のブラウザーで開き直してください。");
  });
}, 50);
