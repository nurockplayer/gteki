// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import type { AtlasStore } from "../explorer/storeAtlas.ts";
import { annexView } from "../explorer/annexView.ts";
import { retail } from "../explorer/annexRide.ts";
import { seibuLevels, wingCaption } from "./seibuAnnex.ts";
import "./annexVisit.css";

export function openAnnexVisit(root: HTMLElement, store: AtlasStore, initial: string, lang: "en" | "ja", done: () => void) {
  const levels = seibuLevels(store, "annex").map(f => f.level);
  if (!levels.includes(initial) || !retail.every(f => levels.includes(f))) throw new Error("Missing Annex floor");
  const ja = lang === "ja", ctrl = new AbortController();
  const dialog = document.createElement("dialog");
  dialog.className = "annex-visit";
  dialog.lang = lang;
  dialog.setAttribute("aria-label", ja ? "西武別館の各階・参考再現" : "Seibu Annex · Floor simulation");
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, parent: HTMLElement, value = "") => {
    const e = document.createElement(tag);
    e.textContent = value;
    parent.append(e);
    return e;
  };
  const button = (parent: HTMLElement, value: string, click: () => void) => {
    const b = make("button", parent, value);
    b.type = "button";
    b.onclick = click;
    return b;
  };
  const head = make("header", dialog);
  const badge = make("strong", head, initial);
  const text = make("div", head);
  const title = make("b", text, ja ? "西武別館" : "Seibu Annex");
  title.setAttribute("role", "status");
  make("small", text, ja ? "2026年12月の模型 · 配置・停止階は未確認" : "Dec 2026 model · Layout and lift stops unverified");
  const close = button(head, "×", () => finish(true));
  close.setAttribute("aria-label", ja ? "体験を終了" : "Close floor simulation");
  const dock = make("footer", dialog);
  const info = make("span", dock, ja ? "読み込み中…" : "Loading…");
  const actions = make("div", dock);
  const panel = make("section", dialog);
  panel.hidden = true;
  const panelTitle = make("b", panel, ja ? "エレベーター体験" : "Simulated lift");
  make("small", panel, ja ? "実際の運行・経路は館内でご確認ください" : "Check the posted stops in the building");
  const choices = make("div", panel);
  const dismiss = button(panel, ja ? "戻る" : "Back", () => show(false));
  const faster = ja ? "早送り" : "Speed";
  let view: ReturnType<typeof annexView> | undefined, lift: HTMLButtonElement | undefined;
  let speed = 1, ready = false;

  function show(open: boolean) {
    panel.hidden = !open;
    dock.hidden = open;
    lift?.setAttribute("aria-expanded", String(open));
    if (open) (choices.querySelector("button:enabled") as HTMLButtonElement | null ?? dismiss).focus();
    else lift?.focus();
    view?.walk(0);
  }

  function move(direction: number, label: string) {
    const b = button(actions, direction === 1 ? "▲" : "▼", () => {});
    b.ariaLabel = b.title = label;
    b.className = "annex-hold";
    b.onpointerdown = e => {
      b.setPointerCapture(e.pointerId);
      view?.walk(direction);
    };
    b.onlostpointercapture = b.onpointerup = b.onpointercancel = () => view?.walk(0);
    b.onkeydown = e => { if (e.key === " " || e.key === "Enter") view?.walk(direction); };
    b.onblur = b.onkeyup = () => view?.walk(0);
  }

  const change: Parameters<typeof annexView>[4] = (level, next, state) => {
    if (ctrl.signal.aborted) return;
    const refocus = actions.contains(document.activeElement) || panel.contains(document.activeElement);
    Object.assign(dialog.dataset, { state, level, next });
    badge.textContent = level;
    ready = state === "ready";
    const name = ja ? "西武別館" : "Seibu Annex";
    title.textContent = name + " · " + wingCaption("annex", level, lang).replace(/ · (illustration|イメージ)$/, "");
    if (level === "B1") title.textContent = ja ? "西武別館 · 三省堂書店" : "Seibu Annex · Sanseido";
    actions.replaceChildren();
    panel.hidden = true;
    dock.hidden = false;
    if (state === "error") {
      info.textContent = ja ? "読み込めませんでした。閉じて再度お試しください" : "Floor unavailable · Close and try again";
      close.focus();
      return;
    }
    if (!ready) {
      const mode = state === "ride" ? (ja ? "エスカレーター" : "Escalator")
        : state === "preview" ? (ja ? "フロア切替" : "Change view") : (ja ? "エレベーター体験" : "Simulated lift");
      info.textContent = mode + "  " + level + " → " + next;
      let paused = false;
      const pause = button(actions, ja ? "一時停止" : "Pause", () => {
        paused = !paused;
        view?.pause(paused);
        pause.textContent = paused ? (ja ? "再開" : "Resume") : (ja ? "一時停止" : "Pause");
      });
      const rate = button(actions, faster + " " + speed + "×", () => {
        speed = speed === 1 ? 2 : speed === 2 ? 4 : 1;
        view?.speed(speed);
        rate.textContent = faster + " " + speed + "×";
      });
    } else {
      const i = retail.findIndex(f => f === level);
      info.textContent = i < 0 ? (ja ? "ドラッグして見回す" : "Drag to look around")
        : (ja ? "長押しで歩く · ドラッグで見回す" : "Hold ▲ ▼ or W S to walk · Drag to look");
      if (level === "B1") info.textContent += ja ? " · 12/31書店営業終了" : " · Bookshop closes Dec 31";
      if (i >= 0) {
        move(-1, ja ? "後退" : "Walk backwards");
        move(1, ja ? "前進" : "Walk forwards");
        for (const sign of [1, -1]) {
          const to = retail[i + sign];
          if (!to) continue;
          const b = button(actions, (sign > 0 ? "↗ " : "↘ ") + to, () => view?.go(to, true));
          b.dataset.flight = to;
          b.ariaLabel = (ja ? "エスカレーター " : "Escalator to ") + to;
        }
      } else {
        let detail = false;
        const toggle = button(actions, ja ? "近景" : "Detail", () => {
          view?.detail();
          detail = !detail;
          toggle.textContent = detail ? (ja ? "全景" : "Overview") : (ja ? "近景" : "Detail");
        });
      }
      if (level === "RF" || level === "9F") {
        const to = level === "RF" ? "9F" : "RF";
        if (levels.includes(to)) button(actions, (ja ? "表示 " : "View ") + to, () => view?.go(to, false));
      }
      if (level !== "RF") {
        lift = button(actions, ja ? "エレベーター" : "Lift", () => show(true));
        lift.className = "annex-lift";
        lift.setAttribute("aria-expanded", "false");
        choices.replaceChildren();
        for (const to of levels) {
          if (to === "RF") continue;
          const b = button(choices, to, () => view?.go(to, false));
          b.dataset.floor = to;
          b.disabled = level === to;
          b.title = wingCaption("annex", to, lang);
        }
        panelTitle.textContent = (ja ? "エレベーター体験" : "Simulated lift") + " · " + level;
      }
    }
    if (refocus) actions.querySelector("button")?.focus();
  };

  function finish(user: boolean) {
    if (ctrl.signal.aborted) return;
    ctrl.abort();
    dialog.close();
    dialog.remove();
    if (user) done();
  }
  dialog.oncancel = e => { e.preventDefault(); if (!panel.hidden) show(false); else finish(true); };
  dialog.onkeydown = e => {
    e.stopPropagation();
    if (!e.altKey && !e.metaKey && !e.ctrlKey && ready && panel.hidden && (e.code === "KeyW" || e.code === "KeyS"))
      view?.walk(e.code === "KeyW" ? 1 : -1);
  };
  dialog.onkeyup = e => { if (e.code === "KeyW" || e.code === "KeyS") view?.walk(0); };
  window.addEventListener("blur", () => view?.walk(0), { signal: ctrl.signal });
  root.append(dialog);
  dialog.showModal();
  close.focus();
  try { view = annexView(dialog, initial, levels, ctrl.signal, change); }
  catch (error) { finish(false); throw error; }
  return { close: () => finish(false) };
}
