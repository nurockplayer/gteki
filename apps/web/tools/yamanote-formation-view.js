// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
//
// Offline viewer for the reference trains of yamanote-formation.mjs and train-formation.mjs. The host page sets
// window.FORMATION = { receipt, data, words } with `data` the base64 GLB, whose cars are the children of "formation".
// `words` is what the page says: { label, heading, note, rows: [term, text][], captions: [whole train, car 1, ...] }.
// The Yamanote page has none. Its own words below stand in, and its build drops the choice.
import { Box3, Color, DirectionalLight, HemisphereLight, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

const PAPER = "#f4eedf";
const FOV = 30;
const DEGREE = Math.PI / 180;
const words = window.FORMATION.words;

const CSS = `
html,body{margin:0;height:100%;overflow:hidden;background:${PAPER}}
.fv{--paper:${PAPER};--ink:#123f49;--soft:#4d6a6d;--rule:#cfc5ad;--amber:#cf8420;
  position:fixed;inset:0;display:grid;grid-template-rows:auto minmax(0,1fr) auto;color:var(--ink);-webkit-text-size-adjust:100%;
  font:13px/1.55 "Hiragino Sans","Hiragino Kaku Gothic ProN","Yu Gothic UI","Noto Sans JP",sans-serif;
  font-variant-numeric:tabular-nums}
.fv *{box-sizing:border-box}
.fv [hidden]{display:none}
.fv :focus-visible{outline:2px solid var(--amber);outline-offset:2px}
.fv header,.fv footer{padding:0 max(20px,env(safe-area-inset-right)) 0 max(20px,env(safe-area-inset-left))}
.fv header{padding-top:max(16px,env(safe-area-inset-top))}
.fv footer{padding-bottom:max(12px,env(safe-area-inset-bottom))}
.fv h1{margin:0;font:600 26px/1.3 "Hiragino Mincho ProN","Yu Mincho","Noto Serif JP",serif;letter-spacing:.03em}
.fv-note{max-width:62em;margin:6px 0 0;padding-left:10px;border-left:3px solid var(--amber)}
.fv-stage{position:relative;min-height:0}
.fv canvas{position:absolute;inset:0;width:100%;height:100%;display:block;cursor:grab;touch-action:none;outline-offset:-3px}
.fv canvas:active{cursor:grabbing}
.fv-hint{position:absolute;left:0;right:0;bottom:4px;margin:0;text-align:center;font-size:11.5px;color:var(--soft);pointer-events:none}
.fv-hint .touch{display:none}
@media (pointer:coarse){.fv-hint .mouse{display:none}.fv-hint .touch{display:inline}}
.fv-caption{margin:0 0 8px;text-align:center}
.fv-caption strong{margin-right:.8em;font-size:16px}
.fv-cars{display:flex;justify-content:center;gap:3px}
.fv-cars button{flex:0 1 52px;min-width:0;height:44px;padding:0;font:inherit;font-weight:600;color:inherit;cursor:pointer;
  background:#fffaf0;border:1px solid var(--ink);border-radius:3px;-webkit-tap-highlight-color:transparent}
.fv-cars button:first-child{flex:0 0 58px;margin-right:9px}
.fv-cars button:nth-child(2){border-radius:16px 3px 3px 16px}
.fv-cars button:last-child{border-radius:3px 16px 16px 3px}
.fv-cars button[aria-pressed=true]{background:var(--ink);color:#fffaf0}
.fv-facts{margin-top:8px;text-align:center}
.fv-facts summary{display:inline-block;padding:5px 0;color:var(--soft);cursor:pointer;list-style:none;
  text-decoration:underline;text-underline-offset:4px;text-decoration-color:var(--rule)}
.fv-facts summary::-webkit-details-marker{display:none}
.fv-facts dl{display:grid;grid-template-columns:auto minmax(0,34em);justify-content:center;gap:3px 18px;max-height:34vh;overflow:auto;
  margin:2px 0 6px;padding:10px 14px;text-align:left;background:#fffaf0;border:1px solid var(--rule);border-radius:4px}
.fv-facts dt{color:var(--soft)}
.fv-facts dd{margin:0}
.fv-credit{margin:0;text-align:center;font-size:11.5px;line-height:1.45;overflow-wrap:anywhere}
.fv-credit a{color:inherit}
.fv-status{position:absolute;inset:0;margin:0;display:grid;place-content:center;padding:24px;text-align:center;font-size:15px}
@media (max-width:640px){
  .fv h1{font-size:20px}
  .fv-note{font-size:12px}
  .fv header,.fv footer{padding-left:max(12px,env(safe-area-inset-left));padding-right:max(12px,env(safe-area-inset-right))}
  .fv-caption strong{display:block;margin:0}
  .fv-cars{gap:2px}
  .fv-cars button:first-child{flex-basis:46px;margin-right:4px}
}
@media (max-height:480px){
  .fv header{padding-top:8px}
  .fv h1{font-size:18px}
  .fv-note{margin-top:2px;font-size:11.5px;line-height:1.35}
  .fv-caption{margin-bottom:4px}
  .fv-cars button{height:34px}
  .fv-facts{margin-top:2px}
}`;

function el(tag, className, ...content) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...content);
  return node;
}

function decode(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

const metres = (value) => `${value.toFixed(3)} m`;

function buildInterface({ published, sources, lengths }) {
  const size = Object.fromEntries(published.map(({ id, value }) => [id, value]));
  document.head.append(el("style", "", CSS));
  const canvas = el("canvas");
  canvas.tabIndex = 0;
  canvas.setAttribute("aria-label", words ? words.label : "E235系 11両編成の立体図。ドラッグで回転、二本指または右ドラッグで移動、ホイールまたはピンチで拡大縮小");
  const status = el("p", "fv-status", "車両モデルを読み込んでいます…");
  status.setAttribute("role", "status");
  const caption = el("p", "fv-caption");
  caption.setAttribute("aria-live", "polite");
  const cars = el("div", "fv-cars");
  cars.setAttribute("role", "group");
  cars.setAttribute("aria-label", "表示する車両");

  const facts = el("dl", "");
  for (const [term, text] of words ? words.rows : [
    ["公表値", `車体長 中間車 ${metres(size.bodyLengthIntermediate)}・先頭車 ${metres(size.bodyLengthCab)}、車体幅 ${metres(size.bodyWidth)}、軌間 ${metres(size.gauge)}（レールの内側）、1両の公称長 ${size.nominalCarLength} m、${size.cars}両、ドア 片側${size.doorsPerSide}か所`],
    ["計算値", `編成の公称長 ${lengths.nominal} m、車体の端から端まで ${metres(lengths.bodyEnvelope)}`],
    ["図示用", "レール上面からの高さ、台車と車輪、両開きのドアと窓の位置と大きさ、屋根と床下の機器、先頭部、車両の間隔、線路、塗装。10号車も、ほかの中間車と同じ車体で近似しています。"],
    ["省略", "パンタグラフ（どの車両にあるかを出典で確認できないため）、車内、ロゴ・番号・表示"],
  ]) facts.append(el("dt", "", term), el("dd", "", text));

  const credit = el("p", "fv-credit", "寸法の出典：");
  sources.forEach(({ credit: name, url }, i) => {
    const link = el("a", "", name);
    link.href = url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    credit.append(i ? "／" : "", link);
  });
  const hint = el("p", "fv-hint", el("span", "mouse", "ドラッグで回転・ホイールで拡大・右ドラッグで移動"),
    el("span", "touch", "ドラッグで回転・ピンチで拡大・二本指で移動"));
  const stage = el("div", "fv-stage", canvas, hint, status);
  document.body.append(el("main", "fv",
    el("header", "", el("h1", "", words ? words.heading : "山手線 E235系0番台 11両編成"), el("p", "fv-note",
      words ? words.note : "縮尺の参考モデルです。車体の長さと幅、軌間は公表値で、高さや台車、ドアと窓の位置、屋根、先頭部は図示用です。駅での停車位置や経路案内には使えません。")),
    stage, el("footer", "", caption, cars, el("details", "fv-facts", el("summary", "", "寸法と根拠"), facts), credit)));
  return { canvas, status, caption, cars, stage };
}

async function start({ receipt, data }, { canvas, status, caption, cars, stage }) {
  const renderer = new WebGLRenderer({ canvas, antialias: true });
  const model = (await new GLTFLoader().parseAsync(decode(data), "")).scene;
  model.updateMatrixWorld(true);
  const train = model.getObjectByName("formation").children;

  const scene = new Scene();
  scene.background = new Color(PAPER);
  const sun = new DirectionalLight("#ffffff", 2.5), fill = new DirectionalLight("#dfeaf0", 0.9);
  sun.position.set(-0.7, 1, 0.8);
  fill.position.set(0.8, 0.5, -0.7);
  scene.add(model, new HemisphereLight("#ffffff", "#a6a69f", 1.8), sun, fill);

  const camera = new PerspectiveCamera(FOV, 1, 0.2, 900);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.12;
  controls.zoomToCursor = true;
  controls.minDistance = 1.5;
  controls.maxDistance = 500;
  controls.listenToKeyEvents(canvas);
  let chosen = 0, framed = true, queued = false;
  controls.addEventListener("start", () => { framed = false; });
  controls.addEventListener("change", requestRender);

  const corners = train.map((car) => {
    const { min, max } = new Box3().setFromObject(car);
    return [min.x, max.x].flatMap((x) => [min.y, max.y].flatMap((y) => [min.z, max.z].map((z) => new Vector3(x, y, z))));
  });

  /** Look along one direction from the closest spot that still holds everything on show. */
  function frame() {
    const wide = camera.aspect > 1, whole = chosen === 0;
    const tanY = Math.tan((FOV / 2) * DEGREE) * 0.92, tanX = tanY * camera.aspect;
    // The train runs from its near end at one edge of the picture to a vanishing point just past the other, so that it
    // fills any shape of screen. Car 1 is nearest and on the left, as on the buttons. A chosen cab car shows its nose,
    // so car 11 is seen from the other end.
    const turn = whole ? 90 - Math.atan(tanX) / DEGREE - (wide ? 5 : 3) : wide ? 40 : 60;
    const azimuth = (chosen === train.length ? 1 : -1) * turn * DEGREE;
    const polar = (whole ? (wide ? 78 : 66) : wide ? 76 : 70) * DEGREE;
    const back = new Vector3().setFromSphericalCoords(1, polar, azimuth);
    const right = new Vector3(Math.cos(azimuth), 0, -Math.sin(azimuth)), up = back.clone().cross(right);
    const points = whole ? corners.flat() : corners[chosen - 1];
    const spread = (axis, tan) => points.map((p) => p.dot(axis) + tan * p.dot(back));
    const depth = Math.max(...[[right, tanX], [up, tanY]].map(([axis, tan]) =>
      (Math.max(...spread(axis, tan)) - Math.min(...spread(axis, -tan))) / (2 * tan)));
    /** Where to stand along `axis` for equal margins on both sides of the picture. */
    const centre = (axis) => {
      let low = Math.min(...spread(axis, 0)), high = Math.max(...spread(axis, 0));
      for (let i = 0; i < 40; i++) {
        const at = (low + high) / 2, seen = points.map((p) => (p.dot(axis) - at) / (depth - p.dot(back)));
        if (Math.max(...seen) + Math.min(...seen) > 0) low = at;
        else high = at;
      }
      return low;
    };
    const middle = points.reduce((sum, p) => sum + p.dot(back), 0) / points.length;
    camera.position.set(0, 0, 0).addScaledVector(right, centre(right)).addScaledVector(up, centre(up)).addScaledVector(back, depth);
    controls.target.copy(camera.position).addScaledVector(back, middle - depth);
    controls.update();
    framed = true;
    requestRender();
  }

  const buttons = ["全体", ...train.map((_, i) => String(i + 1))].map((label, n) => {
    const node = el("button", "", label);
    node.type = "button";
    if (n) node.setAttribute("aria-label", `${n}号車`);
    node.addEventListener("click", () => choose(n));
    return node;
  });
  cars.append(...buttons);

  function choose(n) {
    chosen = n;
    // A flick on the last view must not carry over into this one.
    controls.enableDamping = false;
    controls.update();
    controls.enableDamping = true;
    train.forEach((car, i) => { car.visible = !n || i + 1 === n; });
    buttons.forEach((node, i) => node.setAttribute("aria-pressed", String(i === n)));
    const car = receipt.cars[n - 1];
    caption.replaceChildren(el("strong", "", car ? `${n}号車` : "編成全体"), words ? words.captions[n] : car
      ? `${car.type === "cab" ? "先頭車" : "中間車"}・車体長 ${metres(car.bodyLength)}・片側${receipt.published.find(({ id }) => id === "doorsPerSide").value}ドア`
      : `公称長 ${receipt.lengths.nominal} m・車体の端から端まで ${metres(receipt.lengths.bodyEnvelope)}`);
    frame();
  }

  // Frames run only on request; while damping settles, controls.update() asks for the next one.
  function requestRender() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      controls.update();
      renderer.render(scene, camera);
    });
  }

  function resize() {
    const width = Math.max(1, stage.clientWidth), height = Math.max(1, stage.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    if (framed) frame();
    renderer.render(scene, camera);
  }

  resize();
  choose(0);
  new ResizeObserver(resize).observe(stage);
  canvas.addEventListener("webglcontextrestored", requestRender);
  status.hidden = true;
  document.body.dataset.ready = "1";
}

const formation = window.FORMATION;
const view = buildInterface(formation.receipt);
// Let the loading message paint before the decode blocks the page.
setTimeout(() => {
  start(formation, view).catch((error) => {
    console.error(error);
    view.status.setAttribute("role", "alert");
    view.status.textContent = "図を表示できません。WebGL が使える別のブラウザーで開き直してください。";
    document.body.dataset.error = "1";
  });
}, 50);
