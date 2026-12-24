// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import type { Lang } from "../i18n.ts";
import type { CentralStop } from "./centralWalk.ts";
import { transferSigns } from "./centralTransfer.ts";
import "./westSheet.css";

type Label = { ja: string; en: string };

// What a stop is for, by the id the caller supplies. A note names a direction or
// where guidance ends. None of them places a door, a shop entrance or a gate.
const notes: Record<string, Label> = {
  c_g2: { ja: "JR方面へ戻る", en: "Back to JR" },
  "b1:c_w": { ja: "改札外の分岐", en: "Public junction" },
  "west-exit-b1": { ja: "ホープセンター方面・西口（地下）まで", en: "Toward Hope Center · hall only" },
};
const foot: Label = { ja: "分岐の先・B1階段下まで", en: "Side branch · B1 stair foot only" };

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text = "", lang?: Lang) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  if (lang) e.lang = lang;
  return e;
}

/**
 * The B1 west stops as one list, in the caller's order, with the caller's distances from
 * `current`. It is a list, not a map: nothing is to scale. `go` starts a walk and returns
 * false when it cannot; the sheet then stays open for another choice. Closing by any means
 * removes the sheet and returns focus to `trigger`.
 */
export function openWestSheet(root: HTMLElement, lang: Lang, current: CentralStop,
  options: readonly { stop: CentralStop; meters: number | null }[], go: (stop: CentralStop) => boolean,
  trigger: HTMLButtonElement): void {
  const t = (l: Label) => l[lang];
  const other: Lang = lang === "ja" ? "en" : "ja";
  const modal = el("dialog", "west-sheet");
  const title = el("h2", "", t({ ja: "B1 西側を歩く", en: "Explore B1 west" }));
  title.id = "west-sheet-title";
  modal.setAttribute("aria-labelledby", title.id);
  const close = el("button", "ws-close", "×");
  close.type = "button";
  close.setAttribute("aria-label", t({ ja: "閉じる", en: "Close" }));
  close.onclick = () => modal.close();
  const top = el("header", "ws-top");
  top.append(title, close);
  const status = el("p", "ws-status");
  status.setAttribute("role", "status");
  const body = el("div", "ws-body");

  // Neither gate opening is located. The sign and the sentence for staff are all the sheet offers.
  const transfer = current.transfer;
  if (transfer) {
    const sign = transferSigns[transfer];
    const box = el("section", "ws-sign");
    box.dataset.transfer = transfer;
    const look = el("div", "ws-look");
    look.append(el("p", "ws-label", t({ ja: "この改札名を探してください", en: "Look for this gate name" })),
      el("p", "ws-gate", sign.gate.ja, "ja"));
    if (lang === "en") look.append(el("p", "ws-en", sign.gate.en));
    look.append(el("p", "ws-near", t(sign.near) + t({ ja: "路線名を確かめてください。", en: " Check the line name on the sign." })));
    const staff = el("div", "ws-staff");
    staff.append(el("p", "ws-label", t({ ja: "駅係員に見せる", en: "Show this to staff" })), el("p", "ws-ask", sign.ask.ja, "ja"));
    if (lang === "en") staff.append(el("p", "ws-en", sign.ask.en));
    box.append(look, staff, el("p", "ws-limit", t({
      ja: "改札口の位置は未確認です。案内は改札外の通路までです。",
      en: "The gate's position is not verified. Guidance ends on the passage, outside the gates.",
    })));
    body.append(box);
  }

  const cols = el("div", "ws-cols");
  const area = el("h3", "", t({ ja: "B1・改札外", en: "B1 · outside the ticket gates" }));
  area.id = "west-sheet-area";
  cols.append(area, el("span", "", t({ ja: "ここから", en: "from here" })));
  const list = el("ol", "ws-list");
  list.setAttribute("role", "list");
  list.setAttribute("aria-labelledby", area.id);
  for (const { stop, meters } of options) {
    const here = stop.poiId === current.poiId;
    const m = !here && meters != null && Number.isFinite(meters) ? Math.round(meters) : null;
    const row = el(m == null ? "div" : "button", "ws-stop" + (here ? " ws-here" : m == null ? " ws-none" : ""));
    row.dataset.stop = stop.poiId;
    const exit = stop.exit ? /^exit-(\w+)$/.exec(stop.poiId)?.[1] : undefined;
    row.dataset.kind = stop.poiId === "c_g2" ? "jr" : exit ? "exit" : "b1";
    const code = el("span", "ws-code", row.dataset.kind === "jr" ? "JR" : exit ?? "B1");
    code.setAttribute("aria-hidden", "true");
    const name = el("span", "ws-name");
    name.append(el("strong", "", stop.label[lang]), el("small", "", stop.label[other], other));
    const note = stop.exit === "foot" ? foot : here && row.dataset.kind === "jr" ? null : notes[stop.poiId];
    if (note) name.append(el("small", "ws-note", t(note)));
    const end = el("span", "ws-meters", here ? t({ ja: "現在地", en: "You are here" })
      : m == null ? t({ ja: "経路なし", en: "No route" }) : m + " m");
    row.append(code, name, end);
    if (here) row.setAttribute("aria-current", "location");
    if (row instanceof HTMLButtonElement) {
      row.type = "button";
      const arrow = el("span", "", "\u00a0→");
      arrow.setAttribute("aria-hidden", "true");
      end.append(arrow);
      row.onclick = () => {
        status.textContent = "";
        if (go(stop)) modal.close();
        else status.textContent = lang === "ja"
          ? `「${stop.label.ja}」への案内を開始できませんでした。別の地点を選んでください。`
          : `Couldn't start the walk to ${stop.label.en}. Choose another stop.`;
      };
    }
    const item = el("li", stop.exit ? "ws-branch" : "");
    item.append(row);
    list.append(item);
  }
  body.append(cols, list, el("p", "ws-foot", t({
    ja: "JR中央2改札側から順に表示しています。距離は現在地からの道のりです。",
    en: "Stops are listed from JR Central 2. Distances follow the walking route.",
  })));

  modal.append(top, status, body);
  // Keys typed in the sheet must not reach the station's walk controls.
  modal.addEventListener("keydown", e => e.stopPropagation());
  modal.onclose = () => {
    modal.remove();
    if (trigger.isConnected) trigger.focus();
  };
  root.append(modal);
  modal.showModal();
}
