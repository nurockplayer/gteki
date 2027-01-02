// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import * as THREE from "three";
import { createNativeRenderer } from "../explorer/nativeGpu.ts";
import { platformPassengers } from "./platformPassengers.ts";
import type { Lang } from "../i18n.ts";
import { buildTerminal } from "../explorer/ikebukuroTerminals.ts";
import { buildMetroIsland } from "../explorer/ikebukuroMetro.ts";
import { buildPlatformStock } from "../explorer/ikebukuroStock.ts";

type Code = Parameters<typeof buildMetroIsland>[0] | "TJ01" | "SI01";

/** Isolated illustration. The Explorer, its camera, avatar and route are never repositioned. */
export function platformRoom(parent: HTMLDialogElement, code: Code, line: string, lang: Lang) {
  const terminal = code === "SI01" || code === "TJ01";
  const t = (ja: string, en: string) => lang === "ja" ? ja : en;
  const dialog = document.createElement("dialog");
  dialog.className = "platform-room";
  dialog.setAttribute("aria-label", line);
  const stage = document.createElement("div");
  stage.className = "platform-view";
  const head = document.createElement("header");
  const title = document.createElement("strong");
  title.textContent = code + "  " + line;
  const note = document.createElement("small");
  note.textContent = t("駅・車両の参考模型 · 経路未確認・乗車不可", "Illustration · Access unverified · No boarding");
  const close = document.createElement("button");
  close.textContent = t("戻る", "Back");
  // Native close events run in a later frame. A busy GPU frame must not
  // keep the previous room attached while the picker is already interactive.
  function dismiss() {
    dialog.close();
    release();
  }
  close.onclick = dismiss;
  dialog.oncancel = e => { e.preventDefault(); dismiss(); };
  head.append(title, note, close);
  const control = document.createElement("div");
  control.className = "platform-pad";
  const hint = document.createElement("div");
  hint.className = "platform-hint";
  hint.textContent = t("ドラッグで見回す · 矢印を長押しして移動", "Drag to look · Hold arrows or WASD to walk");
  dialog.append(stage, head, hint, control);
  const renderer = createNativeRenderer({ antialias: true, powerPreference: "low-power" });
  const canvas = renderer.domElement;
  stage.append(canvas);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x344251);
  scene.fog = new THREE.Fog(0x344251, 22, 86);
  const key = new THREE.DirectionalLight(0xffebcf, 1.55);
  key.position.set(4, 7, 2);
  const fill = new THREE.DirectionalLight(0xc4e2ff, .85);
  fill.position.set(-4, 3, -4);
  scene.add(key, fill, new THREE.HemisphereLight(0xfff5e6, 0xbacbe3, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  const camera = new THREE.PerspectiveCamera(65, 1, .05, 260);
  const held = new Set<string>(), touches = new Map<number, string>();
  let model: ReturnType<typeof buildMetroIsland | typeof buildTerminal> | undefined;
  let train: ReturnType<typeof buildPlatformStock> | undefined;
  let passengers: ReturnType<typeof platformPassengers> | undefined;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const motion = document.createElement("button");
  motion.className = "platform-motion";
  let moving = !reduced.matches;
  function setMotion(on: boolean) {
    moving = on;
    motion.textContent = on ? "Ⅱ" : "▶";
    const label = on ? t("人の動きを止める", "Pause passengers") : t("人の動きを再開", "Resume passengers");
    motion.setAttribute("aria-label", label);
    motion.title = label;
    if (moving) start();
  }
  motion.onclick = () => setMotion(!moving);
  const preference = () => setMotion(!reduced.matches);
  let frame = 0, last = 0, ready = false, released = false;
  const stop = () => { held.clear(); touches.clear(); };
  const release = () => {
    if (released) return;
    released = true;
    dialog.onclose = null;
    dialog.oncancel = null;
    close.onclick = null;
    dialog.remove();
    cancelAnimationFrame(frame);
    resize.disconnect();
    window.removeEventListener("blur", stop);
    reduced.removeEventListener("change", preference);
    passengers?.dispose();
    train?.dispose();
    model?.dispose();
    if (ready) void renderer.dispose();
  };
  function draw() {
    if (!ready || released) return;
    renderer.render(scene, camera);
    canvas.dataset.rendered = code;
  }
  const resize = new ResizeObserver(() => {
    const w = stage.clientWidth, h = stage.clientHeight;
    if (!w || !h) return;
    camera.aspect = w / h;
    camera.fov = Math.max(65, THREE.MathUtils.radToDeg(2 * Math.atan((terminal ? .74 : .52) / camera.aspect)));
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
    draw();
  });
  function tick(now: number) {
    frame = 0;
    const keys = new Set([...held, ...touches.values()]);
    if (!model || (!keys.size && !moving)) return;
    // At rest, cap the ambient animation without limiting walking or panning.
    if (!keys.size && now - last < 1000 / 25) {
      frame = requestAnimationFrame(tick);
      return;
    }
    const dt = Math.min(.05, Math.max(0, (now - last) / 1000));
    last = now;
    const axis = (a: string, b: string) => Number(keys.has(a)) - Number(keys.has(b));
    const side = axis("KeyD", "KeyA"), forward = axis("KeyW", "KeyS");
    camera.rotation.y += axis("ArrowLeft", "ArrowRight") * dt * 1.8;
    const speed = dt * 1.85 / Math.max(1, Math.hypot(side, forward));
    const s = Math.sin(camera.rotation.y), c = Math.cos(camera.rotation.y);
    const p = model.move(camera.position.x, camera.position.z,
      (c * side - s * forward) * speed, (-s * side - c * forward) * speed);
    camera.position.set(p.x, 1.58, p.z);
    passengers?.update(moving ? dt : 0, camera.position);
    draw();
    frame = requestAnimationFrame(tick);
  }
  const start = () => {
    if (frame) return;
    last = performance.now() - 16;
    frame = requestAnimationFrame(tick);
  };
  const keys: Record<string, string> = { ArrowUp: "KeyW", ArrowDown: "KeyS" };
  dialog.onkeydown = e => {
    e.stopPropagation();
    if (!["KeyW", "KeyA", "KeyS", "KeyD", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.code)) return;
    e.preventDefault();
    held.add(keys[e.code] ?? e.code);
    start();
  };
  dialog.onkeyup = e => held.delete(keys[e.code] ?? e.code);
  for (const [key, arrow, label] of [
    ["KeyA", "←", t("左へ移動", "Step left")], ["KeyW", "↑", t("前進", "Forward")],
    ["KeyS", "↓", t("後退", "Backwards")], ["KeyD", "→", t("右へ移動", "Step right")],
  ] as const) {
    const b = document.createElement("button");
    b.textContent = arrow;
    b.setAttribute("aria-label", label);
    b.onpointerdown = e => {
      b.setPointerCapture(e.pointerId);
      touches.set(e.pointerId, key);
      start();
    };
    b.onlostpointercapture = b.onpointerup = b.onpointercancel = e => touches.delete(e.pointerId);
    control.append(b);
  }
  control.append(motion);
  let xx = 0, yy = 0;
  canvas.onpointerdown = e => { canvas.setPointerCapture(e.pointerId); xx = e.clientX; yy = e.clientY; };
  canvas.onpointermove = e => {
    if (!canvas.hasPointerCapture(e.pointerId)) return;
    camera.rotation.y -= (e.clientX - xx) * .005;
    camera.rotation.x = THREE.MathUtils.clamp(camera.rotation.x - (e.clientY - yy) * .005, -.95, .95);
    xx = e.clientX; yy = e.clientY;
    draw();
  };
  try {
    model = terminal ? buildTerminal(code) : buildMetroIsland(code);
    scene.add(model.root);
    const low = matchMedia("(max-width: 720px)").matches;
    train = buildPlatformStock(code, low);
    scene.add(train.root);
    camera.position.set(model.spawn.x, 1.58, model.spawn.z);
    camera.rotation.set(.035, 0, 0, "YXZ");
    passengers = platformPassengers(code, low);
    scene.add(passengers.group);
    passengers.update(0, camera.position);
    parent.append(dialog);
    dialog.showModal();
    dialog.onclose = release;
    window.addEventListener("blur", stop);
    resize.observe(stage);
    reduced.addEventListener("change", preference);
    preference();
    renderer.init().then(() => {
      if (released) { void renderer.dispose(); return; }
      ready = true;
      draw();
    }, error => {
      if (released) return;
      release();
      console.warn("Platform model unavailable", error);
    });
  } catch (e) {
    release();
    throw e;
  }
}
