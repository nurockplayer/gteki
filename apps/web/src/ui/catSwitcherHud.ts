// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { HERO_CAT_ROSTER, persistSelectedCatId, resolveSelectedCatId, type HeroCatProfile } from "../../../../stations/shared/cat-roster.ts";
import type { Lang } from "../i18n.ts";

export function catSwitcherEnabled(params?: URLSearchParams): boolean {
  return params?.get("next") === "1";
}

export function withCatQueryParam(search: string, alias: HeroCatProfile["queryAlias"]): string {
  const params = new URLSearchParams(search);
  params.set("cat", alias);
  return `?${params.toString()}`;
}

export function formatCatSwitchToast(profile: HeroCatProfile, lang: Lang): string {
  return lang === "ja" ? `「${profile.displayName.ja}」に切り替えました` : `Switched to ${profile.displayName.en}`;
}

export function catProfilesForLang(lang: Lang) {
  return HERO_CAT_ROSTER.map((profile) => ({ ...profile, name: profile.displayName[lang] }));
}

export function createCatSwitcherHud(params: URLSearchParams, lang: Lang, onSelect: (profile: HeroCatProfile) => void) {
  let selectedId = resolveSelectedCatId(params);
  const el = document.createElement("div");
  el.className = "cat-switcher";
  const trigger = document.createElement("button");
  trigger.type = "button";
  trigger.className = "cat-switcher-trigger";
  trigger.setAttribute("aria-controls", "cat-switcher-options");
  const portrait = document.createElement("span");
  portrait.className = "cat-switcher-portrait";
  portrait.setAttribute("aria-hidden", "true");
  const name = document.createElement("span");
  name.className = "cat-switcher-name";
  trigger.append(portrait, name);
  const popover = document.createElement("div");
  popover.className = "cat-switcher-popover";
  popover.id = "cat-switcher-options";
  el.append(trigger, popover);

  const setOpen = (open: boolean) => {
    popover.hidden = !open;
    trigger.setAttribute("aria-expanded", String(open));
  };
  setOpen(false);
  trigger.addEventListener("click", () => setOpen(popover.hidden === true));
  el.addEventListener("focusout", (event) => {
    if (!el.contains(event.relatedTarget as Node | null)) setOpen(false);
  });
  el.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || popover.hidden) return;
    event.stopPropagation();
    trigger.focus();
    setOpen(false);
  });

  const render = () => {
    popover.replaceChildren();
    for (const profile of catProfilesForLang(lang)) {
      const active = profile.id === selectedId;
      const option = document.createElement("button");
      option.type = "button";
      option.className = "cat-switcher-option";
      option.setAttribute("aria-pressed", String(active));
      for (const color of [profile.palette.coat, profile.palette.collar]) {
        const dot = document.createElement("span");
        dot.className = "cat-switcher-dot";
        dot.style.backgroundColor = color;
        option.append(dot);
      }
      option.append(profile.name);
      if (active) {
        const check = document.createElement("span");
        check.className = "cat-switcher-check";
        check.setAttribute("aria-hidden", "true");
        check.textContent = "✓";
        option.append(check);
        portrait.style.setProperty("--cat-coat", profile.palette.coat);
        name.textContent = profile.name;
        trigger.title = profile.name;
      }
      option.addEventListener("click", () => {
        selectedId = profile.id;
        persistSelectedCatId(selectedId);
        trigger.focus();
        setOpen(false);
        render();
        onSelect(profile);
      });
      popover.append(option);
    }
  };
  render();
  return {
    el,
    setLang(nextLang: Lang) {
      lang = nextLang;
      render();
    },
  };
}
