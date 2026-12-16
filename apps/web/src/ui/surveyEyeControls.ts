// Camera input for the detached survey only. Deltas never reach OrbitControls,
// Explorer's walk input or the route planner.
import type { Lang } from "../i18n.ts";
import "./surveyEyeControls.css";

const copy = {
  ja: {
    model: "2023 測量モデル", note: "経路案内ではありません", back: "断面へ", exit: "断面へ戻る",
    keys: "WASD で視点移動 · ドラッグか矢印キーで見回す", touch: "左パッドで視点移動 · ドラッグで見回す",
    blocked: "この方向には視点を移動できません", bearing: "方位",
    figures: "スケール用の人物", figuresNote: "イメージです。実際の混雑や案内ではありません", figuresOff: "ここでは人物を表示できません",
    plan: "平面図", description: "北を上にした実測平面図。中央の点は視点、扇形は視線の向きです。",
  },
  en: {
    model: "2023 survey model", note: "Not for navigation", back: "Section", exit: "Back to section",
    keys: "WASD to move the view · Drag or use arrow keys to look", touch: "Pad to move the view · Drag to look",
    blocked: "The view cannot move farther in this direction", bearing: "Bearing",
    figures: "Figures for scale", figuresNote: "Illustration only, not live crowds or guidance", figuresOff: "Figures are unavailable here",
    plan: "Floor plan", description: "Measured floor plan, north up. The dot marks the camera and the fan shows its direction.",
  },
};
const keys = new Set(["KeyW", "KeyA", "KeyS", "KeyD", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"]);

export function surveyEyeControls(host: HTMLElement, lang: Lang, leave: () => void, canvas?: HTMLCanvasElement, figures?: (enable: boolean) => Promise<boolean>) {
  const previous = document.activeElement;
  let t = copy[lang];
  const root = document.createElement("div");
  root.className = "survey-eye";
  root.tabIndex = 0;
  root.setAttribute("role", "group");
  root.setAttribute("aria-keyshortcuts", "W A S D ArrowLeft ArrowRight ArrowUp ArrowDown");
  root.innerHTML = `
    <div class="survey-eye-bar">
      <button type="button" aria-keyshortcuts="Escape"><span aria-hidden="true">←</span> <span></span></button>
      <span class="survey-eye-note"><span></span></span>
      <span class="survey-eye-tp"></span>
      <span class="survey-eye-compass" role="img"><span aria-hidden="true">N</span></span>
    </div>
    <div class="survey-eye-boundary" role="status"></div>
    <div class="survey-eye-stick" aria-hidden="true"><span></span></div>
    <div class="survey-eye-tip" aria-hidden="true"><span></span><span></span></div>`;
  // The section's source link belongs to its now folded tool panel. Keep it accessible.
  const credit = host.closest(".app")?.querySelector<HTMLAnchorElement>(".survey-tools > a");
  const source = credit?.cloneNode(true);
  if (source) root.append(source);
  const note = root.querySelector(".survey-eye-note")!, tip = root.querySelector(".survey-eye-tip")!;
  const model = document.createTextNode("");
  note.prepend(model);
  const back = root.querySelector("button")!, pad = root.querySelector<HTMLElement>(".survey-eye-stick")!;
  const knob = pad.firstElementChild as HTMLElement;
  const compass = root.querySelector<HTMLElement>(".survey-eye-compass")!;
  const elevation = root.querySelector(".survey-eye-tp")!, boundary = root.querySelector(".survey-eye-boundary")!;
  const controller = new AbortController(), { signal } = controller;
  let toggle: HTMLButtonElement | undefined;
  if (canvas) {
    const plot = document.createElement("div");
    plot.className = "survey-eye-plot";
    const button = document.createElement("button");
    button.type = "button";
    button.innerHTML = '<svg aria-hidden="true" viewBox="0 0 18 18"><path d="m2 4 5-2 4 2 5-2v12l-5 2-4-2-5 2zM7 2v12m4-10v12"/></svg><span></span>';
    toggle = button;
    // Retain the renderer’s backing resolution, size only the CSS box.
    canvas.style.removeProperty("width");
    canvas.style.removeProperty("height");
    canvas.setAttribute("role", "img");
    plot.append(button, canvas);
    boundary.before(plot);
    const compact = window.matchMedia?.("(orientation: landscape) and (max-height: 375px)");
    let choice: boolean | undefined;
    const sync = () => {
      const visible = choice ?? !compact?.matches;
      canvas.hidden = !visible;
      button.setAttribute("aria-pressed", String(visible));
    };
    compact?.addEventListener("change", sync, { signal });
    button.addEventListener("click", () => {
      choice = !!canvas.hidden;
      sync();
    }, { signal });
    sync();
  }
  // Optional, illustrative human-scale switch. Off until the caller confirms the figures are ready.
  let figuresLabel: HTMLElement | undefined, figuresNote: HTMLElement | undefined, figuresStatus: HTMLElement | undefined, failed = false;
  if (figures) {
    const wrap = document.createElement("div");
    wrap.className = "survey-eye-figures";
    wrap.innerHTML = '<button type="button" aria-pressed="false" aria-describedby="survey-eye-figures-note"><svg aria-hidden="true" viewBox="0 0 18 18"><circle cx="9" cy="4" r="2"/><path d="M5 16v-5a4 4 0 0 1 8 0v5M9 9v7"/></svg><span></span><i aria-hidden="true"></i></button>' +
      '<span class="survey-eye-figures-note" id="survey-eye-figures-note"></span><span class="survey-eye-figures-status" role="status"></span>';
    const sw = wrap.querySelector("button")!;
    figuresLabel = sw.querySelector("span")!;
    figuresNote = wrap.querySelector<HTMLElement>(".survey-eye-figures-note")!;
    figuresStatus = wrap.querySelector<HTMLElement>(".survey-eye-figures-status")!;
    boundary.before(wrap);
    let on = false, busy = false;
    const show = (v: boolean) => { on = v; sw.setAttribute("aria-pressed", String(v)); };
    const unavailable = (v: boolean) => { failed = v; figuresStatus!.textContent = v ? t.figuresOff : ""; };
    sw.addEventListener("click", () => {
      if (busy || signal.aborted) return;
      unavailable(false);
      if (on) {
        show(false);
        new Promise<unknown>(r => r(figures(false))).catch(() => {});
        return;
      }
      busy = true;
      sw.setAttribute("aria-busy", "true");
      new Promise<boolean>(r => r(figures(true))).then(ok => ok === true, () => false).then(ok => {
        if (signal.aborted) return;
        busy = false;
        sw.removeAttribute("aria-busy");
        show(ok);
        if (!ok) unavailable(true);
      });
    }, { signal });
  }
  const held = new Set<string>();
  let stick: { id: number; x: number; y: number; radius: number } | undefined;
  let drag: { id: number; x: number; y: number; sensitivity: number } | undefined;
  let forward = 0, right = 0, yaw = 0, pitch = 0;
  let leaving = false;

  function end(id: number) {
    if (stick?.id === id) {
      stick = undefined;
      forward = right = 0;
      knob.style.transform = "";
    } else if (drag?.id === id) {
      drag = undefined;
    } else return;
    if (root.hasPointerCapture?.(id)) root.releasePointerCapture(id);
  }
  function stop() {
    held.clear();
    if (stick) end(stick.id);
    if (drag) end(drag.id);
    yaw = pitch = 0;
  }
  function exit() {
    if (leaving) return;
    leaving = true;
    stop();
    leave();
  }
  function key(e: KeyboardEvent) {
    // Do not intercept keyboard input in another part of the shell or a modal dialog.
    if (!root.contains(document.activeElement)) return;
    e.stopImmediatePropagation();
    const code = e.code || (/^[wasd]$/i.test(e.key) ? "Key" + e.key.toUpperCase() : e.key);
    if (e.type === "keyup") { held.delete(code); return; }
    if (leaving || document.hidden || e.isComposing || e.keyCode === 229 || e.ctrlKey || e.metaKey || e.altKey) return;
    if (code === "Escape") { e.preventDefault(); if (!e.repeat) exit(); return; }
    if (!keys.has(code)) return;
    e.preventDefault();
    if (!e.repeat) held.add(code);
    root.classList.add("engaged");
  }
  window.addEventListener("keydown", key, { capture: true, signal });
  window.addEventListener("keyup", key, { capture: true, signal });
  window.addEventListener("blur", stop, { signal });
  window.addEventListener("pagehide", stop, { signal });
  document.addEventListener("visibilitychange", stop, { signal });
  root.addEventListener("focusout", e => { if (!(e.relatedTarget instanceof Node && root.contains(e.relatedTarget))) stop(); }, { signal });
  back.addEventListener("click", e => { e.stopPropagation(); exit(); }, { signal });

  function steer(x: number, y: number) {
    if (!stick) return;
    const dx = (x - stick.x) / stick.radius, dy = (stick.y - y) / stick.radius;
    const d = Math.hypot(dx, dy), scale = d <= .1 ? 0 : Math.min(1, (d - .1) / .9) / d;
    right = dx * scale;
    forward = dy * scale;
    knob.style.transform = `translate(${right * stick.radius}px,${-forward * stick.radius}px)`;
  }
  root.addEventListener("pointerdown", e => {
    e.stopPropagation();
    if (leaving || e.button !== 0 || (e.target as Element).closest("button,a")) return;
    e.preventDefault();
    root.focus({ preventScroll: true });
    const id = e.pointerId;
    if (pad.contains(e.target as Node)) {
      if (stick) return;
      const b = pad.getBoundingClientRect();
      stick = { id, x: b.left + b.width / 2, y: b.top + b.height / 2, radius: Math.max(1, b.width * .34) };
      steer(e.clientX, e.clientY);
    } else {
      if (drag) return;
      drag = { id, x: e.clientX, y: e.clientY, sensitivity: Math.PI / Math.max(420, Math.min(800, host.clientWidth)) };
    }
    root.classList.add("engaged");
    root.setPointerCapture?.(id);
  }, { signal });
  root.addEventListener("pointermove", e => {
    e.stopPropagation();
    if (stick?.id === e.pointerId) steer(e.clientX, e.clientY);
    if (drag?.id === e.pointerId) {
      yaw += (e.clientX - drag.x) * drag.sensitivity;
      pitch += (drag.y - e.clientY) * drag.sensitivity;
      drag.x = e.clientX; drag.y = e.clientY;
    }
  }, { signal });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"] as const) {
    root.addEventListener(type, e => {
      e.stopPropagation();
      if (type === "lostpointercapture" && e.target !== root) return;
      if (type !== "pointerup" && drag?.id === e.pointerId) yaw = pitch = 0;
      end(e.pointerId);
    }, { signal });
  }
  root.addEventListener("wheel", e => { e.stopPropagation(); if (!e.ctrlKey) e.preventDefault(); }, { passive: false, signal });
  root.addEventListener("click", e => e.stopPropagation(), { signal });

  // Update the existing controls in place. A language switch can come from the
  // shell above this view, so neither focus nor any active camera input belongs here.
  let lastBearing: number | undefined;
  function relabel(next: Lang) {
    t = copy[next];
    root.lang = next;
    root.setAttribute("aria-label", [t.model, t.note, t.keys, t.touch].join(". "));
    back.setAttribute("aria-label", t.exit);
    back.lastElementChild!.textContent = t.back;
    if (canvas && toggle) {
      toggle.lastElementChild!.textContent = t.plan;
      canvas.setAttribute("aria-label", t.description);
    }
    if (figuresLabel) {
      figuresLabel.textContent = t.figures;
      figuresNote!.textContent = t.figuresNote;
      if (failed) figuresStatus!.textContent = t.figuresOff;
    }
    model.data = t.model;
    note.lastElementChild!.textContent = t.note;
    tip.firstElementChild!.textContent = t.keys;
    tip.lastElementChild!.textContent = t.touch;
    compass.setAttribute("aria-label", lastBearing === undefined ? t.bearing : `${t.bearing} ${lastBearing}°`);
    if (boundary.textContent) boundary.textContent = t.blocked;
    if (credit && source) source.textContent = credit.textContent;
  }
  relabel(lang);
  host.append(root);
  root.focus({ preventScroll: true });
  const axis = (plus: string, minus: string) => Number(held.has(plus)) - Number(held.has(minus));
  return {
    relabel,
    step(dt: number) {
      if (document.hidden || root.hidden || !root.isConnected) stop();
      const f = forward + axis("KeyW", "KeyS"), r = right + axis("KeyD", "KeyA");
      const scale = Math.max(1, Math.hypot(f, r));
      const turn = Math.PI / 2 * dt;
      const delta = {
        forward: f / scale, right: r / scale,
        yaw: yaw + turn * axis("ArrowRight", "ArrowLeft"),
        pitch: pitch + turn * axis("ArrowUp", "ArrowDown"),
      };
      yaw = pitch = 0;
      return delta;
    },
    status(bearingDeg: number, tp: number, blocked: boolean) {
      const bearing = Math.round((bearingDeg % 360 + 360) % 360) % 360;
      if (bearing !== lastBearing) {
        lastBearing = bearing;
        compass.style.setProperty("--north", -bearing + "deg");
        compass.setAttribute("aria-label", `${t.bearing} ${bearing}°`);
      }
      const label = "TP " + tp.toFixed(1) + " m";
      if (elevation.textContent !== label) elevation.textContent = label;
      const message = blocked ? t.blocked : "";
      if (boundary.textContent !== message) boundary.textContent = message;
    },
    dispose() {
      if (signal.aborted) return;
      const restore = root.contains(document.activeElement);
      leaving = true;
      stop();
      controller.abort();
      root.remove();
      if (restore && previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true });
    },
  };
}
