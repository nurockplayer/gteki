// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { railStationName, type RailDemoLink } from "./railTravel.ts";
import styles from "./ridePicker.css?inline";

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text = "") => {
  const e = document.createElement(tag);
  e.className = cls;
  e.textContent = text;
  return e;
};

/** Where to? One card per destination. Closes itself, then hands over the chosen ride. */
export function openRidePicker(root: HTMLElement, rides: readonly RailDemoLink[], lang: "ja" | "en", choose: (ride: RailDemoLink) => void): HTMLDialogElement {
  const ja = lang === "ja", dialog = el("dialog", "ride-picker"), title = el("h2", "", ja ? "どこへ行く？" : "Where to?");
  title.id = "ride-picker-title";
  dialog.setAttribute("aria-labelledby", title.id);
  const close = el("button", "ride-picker-close", "×"), list = el("div", "ride-picker-list");
  close.type = "button";
  close.setAttribute("aria-label", ja ? "閉じる" : "Close");
  close.onclick = () => dialog.close();
  for (const ride of rides) {
    const card = el("button", "ride-card");
    card.type = "button";
    card.dataset.line = ride.lineId;
    card.dataset.to = ride.to;
    const via = ride.via?.map(s => s[lang]).join(ja ? "・" : ", ");
    card.append(el("span", "ride-card-line"), el("strong", "ride-card-to", railStationName(ride.to, lang)), el("span", "ride-card-name", ja ? ride.lineJa : ride.lineEn),
      el("span", "ride-card-via", via ? (ja ? `${via} 経由${ride.abridged ? "（途中駅は一部省略）" : ""}` : `via ${via}${ride.abridged ? " (some stops left out)" : ""}`) : (ja ? "直通" : "Direct")));
    card.onclick = () => { dialog.close(); choose(ride); };
    list.append(card);
  }
  dialog.append(el("style", "", styles), title, close, list, el("p", "ride-picker-note", ja ? "乗車体験です。所要時間と時刻は再現していません。" : "A ride preview. Journey times and timetables are not modelled."));
  dialog.onclick = e => { if (e.target === dialog) dialog.close(); };
  dialog.onclose = () => dialog.remove();
  // The walk listener sits on window: typing here must not move the walker behind the dialog.
  dialog.addEventListener("keydown", e => e.stopPropagation());
  root.append(dialog);
  dialog.showModal();
  return dialog;
}
