// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import type { StationBundle } from "@gteki/schema";
import type { Lang } from "../i18n.ts";
import type { CentralStop } from "./centralWalk.ts";
import { ikebukuroTrips } from "./ikebukuroTrips.ts";
import { atlasText, atlasZone, findTenants, foldQuery, rowTitle, type TenantHit } from "./storeAtlasPanel.ts";
import "./centralPicker.css";

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text = "") => {
  const e = document.createElement(tag);
  e.className = cls;
  e.textContent = text;
  return e;
};

export async function centralPicker(root: HTMLElement, base: StationBundle, live: StationBundle, lang: Lang,
  current: () => boolean, take: (stop: CentralStop) => boolean, directory: (id: string, hit?: TenantHit) => void) {
  const { lines, stores } = await ikebukuroTrips(base, live);
  if (!current()) return;
  const t = (ja: string, en: string) => lang === "ja" ? ja : en;
  const modal = el("dialog", "central-picker");
  const title = el("h2", "", t("池袋駅", "Ikebukuro"));
  title.id = "central-picker-title";
  modal.setAttribute("aria-labelledby", title.id);
  const top = el("header", "cp-top");
  const close = el("button", "cp-close", "×");
  close.setAttribute("aria-label", t("閉じる", "Close"));
  close.onclick = () => modal.close();
  top.append(title, close);
  const tabs = el("div", "cp-tabs"), list = el("div", "cp-list");
  const status = el("p", "cp-status");
  status.setAttribute("role", "status");
  const train = el("button", "", t("電車", "Trains")), shop = el("button", "", t("百貨店・商業施設", "Shopping"));
  tabs.append(train, shop);
  const search = el("input", "cp-find");
  search.type = "search";
  search.autocomplete = "off";
  search.spellcheck = false;
  search.placeholder = t("全館から店名・ブランドを探す", "Search all buildings for a shop or brand");
  search.setAttribute("aria-label", search.placeholder);
  const count = el("p", "cp-count");
  count.setAttribute("role", "status");
  modal.append(top, el("p", "cp-sub", t("出発　B1 JR 中央2改札外", "From B1 · Outside JR Central 2")), tabs, search, count, list, status);
  const walk = (to: CentralStop, paid = false) => {
    const b = el("button", "cp-go", to.label[lang] + "  →");
    b.dataset.stop = to.poiId;
    if (paid) b.dataset.ticket = "true";
    b.onclick = () => {
      if (!current()) { modal.close(); return; }
      if (take(to)) modal.close();
      else status.textContent = t("現在の条件では案内できません。", "No route with the current settings.");
    };
    return b;
  };
  const row = (name: string, sub: string, code?: string) => {
    const d = el("details", "cp-row"), label = el("summary", "");
    d.name = "ikb-destination";
    if (code) {
      d.dataset.line = code;
      label.append(el("span", "cp-code", code));
    }
    label.append(el("strong", "", name), el("small", "", sub));
    d.append(label);
    list.append(d);
    d.ontoggle = () => {
      if (d.open) {
        status.textContent = "";
        list.scrollTop += d.getBoundingClientRect().top - list.getBoundingClientRect().top;
      }
    };
    return d;
  };
  const show = (retail: boolean) => {
    train.setAttribute("aria-pressed", String(!retail));
    shop.setAttribute("aria-pressed", String(retail));
    list.replaceChildren();
    list.scrollTop = 0;
    status.textContent = "";
    search.hidden = !retail;
    count.textContent = "";
    if (retail && foldQuery(search.value)) {
      const matches = stores.flatMap(({ atlas }) => findTenants(atlas, search.value).map(hit => ({ atlas, hit })));
      const n = matches.length;
      count.textContent = n
        ? t(`${n}件 · 掲載階を表示`, `${n} ${n === 1 ? "listing" : "listings"} · Select to see the floor guide`)
        : t("該当する掲載がありません。", "No matching listings in these guides.");
      let shown = 0;
      const more = el("button", "cp-more", t("さらに表示", "Show more"));
      const page = () => {
        const first = shown, end = Math.min(n, first + 20);
        for (; shown < end; shown++) {
          const { atlas, hit } = matches[shown]!;
          const button = el("button", "cp-hit");
          const floor = rowTitle(atlas, hit.row, lang);
          const paid = hit.tenant.paid ? t(" · 改札内", " · Inside gates") : "";
          const zone = hit.tenant.zone ? atlasZone(hit.tenant.zone, lang) : null;
          button.append(el("strong", "", atlasText(hit.tenant, lang)));
          if (lang === "en" && hit.tenant.ja && hit.tenant.en && foldQuery(hit.tenant.ja) !== foldQuery(hit.tenant.en)) {
            const sign = el("span", "cp-ja", hit.tenant.ja);
            sign.lang = "ja";
            button.append(sign);
          }
          const detail = el("small", "", atlasText(atlas.name, lang) + " · " + floor + (zone ? " · " + zone.text : "") + paid);
          if (zone) detail.title = zone.title;
          button.append(detail);
          button.onclick = () => { modal.close(); if (current()) directory(atlas.id, hit); };
          list.append(button);
        }
        if (shown < n) list.append(more);
        if (first) (list.children[first] as HTMLElement).focus();
      };
      more.onclick = () => { more.remove(); page(); };
      page();
      return;
    }
    if (retail) {
      for (const { name, id, approaches, levels } of stores) {
        const d = row(name[lang], levels.length + t("フロア", " floors"));
        d.dataset.store = id;
        const open = el("button", "cp-atlas", t("フロアガイド・館内を見る", "Floor guide & interiors"));
        open.onclick = () => { modal.close(); if (current()) directory(id); };
        d.append(open, el("p", "", approaches.length
          ? t("案内は出口・改札まで。店舗入口ではありません。", "Guidance ends at the exit or gate. Follow signs to the store.")
          : t("店舗までの経路は未確認です。", "Store access has not been verified.")));
        for (const a of approaches) d.append(walk({ ...a, store: { name, id } }));
      }
    } else {
      for (const { code, name, faces, approaches, signs } of lines) {
        const paid = faces.some(f => f.poiId);
        const d = row(name[lang], paid ? t("改札内", "Ticketed") : t("案内図", "Guide"), code);
        if (paid) d.append(el("p", "", t("要乗車券 · 改札内は参考配置です。", "Ticket required · Illustrative layout inside JR gates.")));
        else d.append(el("p", "", t("ホームまでの経路は未確認です。", "Routes to these platforms are unverified.")));
        if (code === "M25" || code === "Y09" || code === "F09" || code === "SI01" || code === "TJ01") {
          const visit = el("button", "cp-atlas", t("ホームの3D参考模型を歩く", "Explore platform model"));
          visit.onclick = async () => {
            visit.disabled = true;
            try {
              const { platformRoom } = await import("./platformRoom.ts");
              if (current() && modal.open && d.isConnected) platformRoom(modal, code, name[lang], lang);
            } catch (error) {
              console.warn("Platform model unavailable", error);
              status.textContent = t("模型を開けませんでした。", "Could not open the model.");
            } finally { visit.disabled = false; }
          };
          d.append(visit);
        }
        for (const f of faces) d.append(f.poiId ? walk({ poiId: f.poiId, label: f.label }, true) : el("div", "cp-face", f.label[lang]));
        if (approaches.length) d.append(el("p", "", t("改札外の経路", "Outside the gates")));
        for (const a of approaches) d.append(walk(a));
        if (signs.length) {
          const group = el("ul", "cp-signs");
          d.append(el("p", "", t("改札名の照合用 · 経路未確認", "Match the gate signs · No route verified")), group);
          for (const sign of signs) {
            const item = el("li", ""), ja = el("span", "", sign.ja);
            ja.lang = "ja";
            item.append(ja);
            if (lang === "en" && sign.en) item.append(el("small", "", sign.en));
            group.append(item);
          }
        }
      }
    }
  };
  train.onclick = () => show(false);
  shop.onclick = () => show(true);
  search.oninput = () => { if (!search.hidden) show(true); };
  search.onkeydown = e => {
    if (e.key === "Escape" && search.value && !e.isComposing) {
      e.preventDefault();
      search.value = "";
      show(true);
    }
  };
  show(false);
  modal.addEventListener("keydown", e => e.stopPropagation());
  modal.onclose = () => modal.remove();
  root.append(modal);
  modal.showModal();
}
