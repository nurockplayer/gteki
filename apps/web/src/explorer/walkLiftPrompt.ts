// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/**
 * The lift car's floor buttons and floor readout (2026-12-16 JST), mounted by the Explorer in its own host. Labels are
 * the floors' station-authored names in the page language (`html[lang]`), re-read when the app switches it.
 */
import "./walkLift.css";
import type { LocalizedText } from "@gteki/schema";
import { pick, type Lang } from "../i18n.ts";

type Names = readonly LocalizedText[];
export type LiftPromptState =
  | { kind: "choose"; here: Names; floors: { names: Names; up: boolean }[] }
  | { kind: "ride"; at: Names; to: Names; up: boolean; progress: number; express?: boolean };

const TEXT = {
  ja: { title: "エレベーター", to: (floor: string) => `${floor}へ`, toward: (floor: string) => `${floor}へ移動中` },
  en: { title: "Lift", to: (floor: string) => `To ${floor}`, toward: (floor: string) => `Going to ${floor}` },
} as const;

const ICON = '<svg class="walk-lift-icon" viewBox="0 0 20 20" aria-hidden="true"><rect x="2.5" y="2.5" width="15" height="15" rx="3.5"/><path d="M10 5.6 13 9H7zM10 14.4 7 11h6z"/></svg>';

export class LiftPrompt {
  readonly el: HTMLElement;
  private state: LiftPromptState | null = null;
  private key = "";
  private at: HTMLElement | null = null;
  private bar: HTMLElement | null = null;
  private atText = "";
  private barScale = -1;
  private readonly observer: MutationObserver | null;

  constructor(host: HTMLElement, onChoose: (index: number) => void) {
    const el = this.el = document.createElement("div");
    el.className = "walk-lift";
    el.setAttribute("role", "group");
    el.hidden = true;
    el.addEventListener("click", (event) => {
      const button = event.target instanceof Element ? event.target.closest<HTMLButtonElement>("button[data-walk-lift-trip]") : null;
      if (button && el.contains(button) && !button.disabled) onChoose(Number(button.dataset.walkLiftTrip));
    });
    host.append(el);
    this.observer = typeof MutationObserver === "function" ? new MutationObserver(() => { this.key = ""; this.render(); }) : null;
    this.observer?.observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
  }

  show(state: LiftPromptState | null): void {
    this.state = state;
    this.render();
  }

  /** Keyboard: move focus to the first floor button. */
  focus(): void {
    this.el.querySelector<HTMLButtonElement>("button[data-walk-lift-trip]")?.focus();
  }

  dispose(): void {
    this.observer?.disconnect();
    this.el.remove();
  }

  private render(): void {
    const s = this.state, el = this.el;
    if (!s) {
      if (!el.hidden) { el.hidden = true; el.replaceChildren(); this.key = ""; this.at = this.bar = null; }
      return;
    }
    const lang: Lang = document.documentElement.lang === "ja" ? "ja" : "en", text = TEXT[lang];
    const name = (names: Names) => pick([...names], lang);
    const key = JSON.stringify(s.kind === "choose" ? [lang, s.kind, name(s.here), s.floors.map((f) => [name(f.names), f.up])] : [lang, s.kind, name(s.to), s.up, s.express]);
    if (key !== this.key) {
      this.key = key;
      el.dataset.state = s.kind;
      el.classList.toggle("express-cabin",s.kind === "ride" && !!s.express);
      el.lang = lang;
      el.setAttribute("aria-label", text.title);
      if (s.kind === "choose") {
        delete el.dataset.dir;
        el.innerHTML = `<div class="walk-lift-head">${ICON}<span class="walk-lift-here"></span></div><div class="walk-lift-floors"></div>`;
        el.querySelector(".walk-lift-here")!.textContent = name(s.here);
        const list = el.querySelector(".walk-lift-floors")!;
        s.floors.forEach((floor, index) => {
          const button = document.createElement("button");
          button.type = "button";
          button.className = "walk-lift-floor";
          button.dataset.walkLiftTrip = String(index);
          button.dataset.dir = floor.up ? "up" : "down";
          if (s.floors.length === 1) button.setAttribute("aria-keyshortcuts", "E");
          button.setAttribute("aria-label", text.to(name(floor.names)));
          button.innerHTML = '<span class="walk-lift-arrow" aria-hidden="true"></span><span class="walk-lift-name"></span>';
          button.lastElementChild!.textContent = name(floor.names);
          list.append(button);
        });
        this.at = this.bar = null;
      } else {
        el.dataset.dir = s.up ? "up" : "down";
        el.innerHTML = `<div class="walk-lift-head">${ICON}<span class="walk-lift-title"></span></div>` +
          '<div class="walk-lift-readout"><span class="walk-lift-arrow" aria-hidden="true"></span><span class="walk-lift-at" aria-live="polite"></span></div>' +
          '<div class="walk-lift-dest"></div><div class="walk-lift-track" aria-hidden="true"><i class="walk-lift-progress"></i></div>';
        el.querySelector(".walk-lift-title")!.textContent = text.title;
        el.querySelector(".walk-lift-dest")!.textContent = text.toward(name(s.to));
        this.at = el.querySelector(".walk-lift-at");
        this.bar = el.querySelector(".walk-lift-progress");
        this.atText = "";
        this.barScale = -1;
      }
      el.hidden = false;
    }
    if (s.kind === "ride") {
      const at = name(s.at), scale = Math.round(s.progress * 200) / 200;
      if (this.at && at !== this.atText) this.at.textContent = this.atText = at;
      if (this.bar && scale !== this.barScale) this.bar.style.transform = `scaleX(${this.barScale = scale})`;
    }
  }
}
