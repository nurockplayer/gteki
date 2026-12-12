// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import {
  getExploreSummary, loadExploreProgress, saveExploreProgress, stepExploreDiscovery,
  type DiscoverySpot, type ExplorePosition,
} from "../../../../stations/shared/cat-explore-game.ts";
import type { Lang } from "../i18n.ts";
import "./stampHud.css";

interface StampHudOptions {
  root: HTMLElement;
  previewNext: boolean;
  station: string;
  lang: Lang;
  storage: Pick<Storage, "getItem" | "setItem"> | null;
  getPlayerPos?: () => ExplorePosition | null;
}

export interface StampHud {
  update(playerPos: ExplorePosition | null): void;
  setLanguage(lang: Lang): void;
  dispose(): void;
}

export function createStampHud(opts: StampHudOptions): StampHud | null {
  const { station } = opts;
  if (!opts.previewNext || (station !== "shinjuku" && station !== "ikebukuro")) return null;

  let lang = opts.lang;
  let state = loadExploreProgress(opts.storage, station);
  let displayed: DiscoverySpot | null = null;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const wrap = document.createElement("div");
  wrap.className = "stamp-hud";
  const pill = document.createElement("button");
  pill.className = "stamp-pill";
  pill.type = "button";
  pill.setAttribute("aria-controls", "stamp-passport");
  const passport = document.createElement("section");
  passport.id = "stamp-passport";
  passport.className = "stamp-passport";
  passport.setAttribute("aria-labelledby", "stamp-passport-heading");
  const heading = document.createElement("h2");
  heading.id = "stamp-passport-heading";
  const stampList = document.createElement("ul");
  passport.append(heading, stampList);
  const status = document.createElement("div");
  status.setAttribute("role", "status");
  const toast = document.createElement("div");
  toast.className = "stamp-toast";
  toast.hidden = true;
  const title = document.createElement("strong");
  const reaction = document.createElement("div");
  toast.append(title, reaction);
  status.append(toast);
  wrap.append(pill, passport, status);
  opts.root.append(wrap);

  function togglePassport(open: boolean) {
    passport.hidden = !open;
    pill.setAttribute("aria-expanded", String(open));
  }
  togglePassport(false);
  pill.addEventListener("click", () => togglePassport(Boolean(passport.hidden)));
  wrap.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || passport.hidden) return;
    event.stopPropagation();
    togglePassport(false);
    pill.focus();
  });

  function renderPassport() {
    const ja = lang === "ja";
    const { collected, total } = getExploreSummary(state);
    pill.textContent = ja ? `🐾 ${collected}/${total} スタンプ` : `🐾 ${collected}/${total} Stamps`;
    heading.textContent = ja ? "東京 駅スタンプ帳" : "Tokyo Eki-Stamp Passport";
    stampList.replaceChildren(...state.spots.map((spot) => {
      const row = document.createElement("li");
      const earned = state.collectedIds.includes(spot.id);
      const mark = document.createElement("span");
      mark.textContent = earned ? spot.stampIcon : "◌";
      mark.setAttribute("aria-hidden", "true");
      row.dataset.collected = String(earned);
      row.append(mark, earned ? (ja ? spot.titleJa : spot.titleEn) : (ja ? spot.hintJa : spot.hintEn));
      return row;
    }));
  }

  function renderToast() {
    if (!displayed) return;
    title.textContent = `${displayed.stampIcon} ${lang === "ja" ? displayed.titleJa : displayed.titleEn}`;
    reaction.textContent = lang === "ja" ? displayed.reactionJa : displayed.reactionEn;
  }

  function showToast(spot: DiscoverySpot) {
    clearTimeout(timeout);
    displayed = spot;
    toast.hidden = false;
    renderToast();
    timeout = setTimeout(() => {
      displayed = null;
      toast.hidden = true;
    }, 3500);
  }

  function update(playerPos: ExplorePosition | null) {
    if (!playerPos) {
      if (state.nearbyShopHint) state = { ...state, nearbyShopHint: null };
      return;
    }
    const previousShop = state.nearbyShopHint;
    const result = stepExploreDiscovery(state, playerPos);
    state = result.state;
    if (result.newlyDiscovered) {
      saveExploreProgress(opts.storage, state);
      renderPassport();
      showToast(result.newlyDiscovered);
    } else if (result.nearbyShopHint && result.nearbyShopHint !== previousShop) {
      showToast(result.nearbyShopHint);
    }
  }

  renderPassport();
  let frame = 0;
  const getPlayerPos = opts.getPlayerPos;
  if (getPlayerPos) {
    const tick = () => {
      update(getPlayerPos());
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
  }
  return {
    update,
    setLanguage(language) {
      lang = language;
      renderPassport();
      renderToast();
    },
    dispose() {
      cancelAnimationFrame(frame);
      clearTimeout(timeout);
      wrap.remove();
    },
  };
}
