// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import type { Poi, StationBundle } from "@gteki/schema";
import type { Lang } from "../i18n.ts";
import { foldQuery } from "./storeAtlasPanel.ts";

// Station shops that a public directory names but nobody has placed. They are text only:
// nothing here carries a POI id, a route or a floor-guide target into the page.
type Label = { ja: string; en: string };
type Read = { publisher: string; at: string; days: number | null };
type ArcadeShop = {
  id: string; name: Label; reading: string | null; terms: string[];
  /** Hall, zone or branch exactly as the listing gives it; null when it gives none. */
  zone: Label | null; reads: Read[];
};
type Arcade = { id: string; name: Label; terms: string[]; shops: ArcadeShop[]; reads: Read[] };
type ArcadeHit = { arcade: Arcade; shop: ArcadeShop };

/** A shop joins a group only if it cites one of `sources` and its own notes open with the group's label. */
type Rule = { id: string; name: Label; sources: string[]; ja: RegExp; en: RegExp; terms: string[] };
const METRO = "tokyometro-ikebukuro-shops-2026-10";
const RULES: Rule[] = [
  {
    id: "isp", name: { ja: "池袋ショッピングパーク（ISP）", en: "Ikebukuro Shopping Park (ISP)" }, sources: ["isp-floorguide-2026-10"],
    ja: /^池袋ショッピングパーク/u, en: /^Ikebukuro Shopping Park/, terms: ["ISP", "池袋ショッピングパーク", "Ikebukuro Shopping Park"],
  },
  {
    id: "hope", name: { ja: "東武ホープセンター", en: "Tobu Hope Center" }, sources: ["tobu-hopecenter-floorguide-2026-10"],
    ja: /^東武ホープセンター/u, en: /^Tobu Hope Center/, terms: ["東武ホープセンター", "ホープセンター", "Tobu Hope Center", "Hope Center"],
  },
  {
    id: "echika", name: { ja: "エチカ池袋", en: "Echika Ikebukuro" }, sources: ["echika-ikebukuro-2026-10", METRO],
    ja: /^(?:エチカ|Echika)池袋内?/u, en: /^(?:Inside )?Echika Ikebukuro/, terms: ["エチカ池袋", "Echika池袋", "Echika Ikebukuro"],
  },
  {
    id: "emio", name: { ja: "エミオ池袋", en: "Emio Ikebukuro" }, sources: ["seibu-shop-ikebukuro-2026-10"],
    ja: /^エミオ池袋/u, en: /^Emio Ikebukuro/, terms: ["エミオ池袋", "Emio Ikebukuro", "西武", "Seibu"],
  },
  // The last three name the page or station, because their listings name no shopping centre.
  {
    id: "seibu", name: { ja: "西武の駅ナカ・駅チカ情報（池袋）", en: "Seibu station-shop page" }, sources: ["seibu-shop-ikebukuro-station-2026-10"],
    ja: /^西武の駅ナカ・駅チカ情報ページ/u, en: /^Listed on Seibu's station-shop page/, terms: ["西武", "Seibu"],
  },
  {
    id: "metro", name: { ja: "東京メトロの店舗ページ（池袋駅）", en: "Tokyo Metro station-shop page" }, sources: [METRO],
    ja: /^(?:東京メトロ池袋駅|位置・入口は未確認)/u, en: /^(?:Tokyo Metro Ikebukuro Station|Listed on Tokyo Metro's Ikebukuro shop page)/,
    terms: ["東京メトロ", "メトロ", "Tokyo Metro", "Metro"],
  },
  {
    id: "jr", name: { ja: "JR池袋駅", en: "JR Ikebukuro Station" }, sources: ["smartexchange-newdays-ikebukuro-2026-11"],
    ja: /^JR池袋駅/u, en: /^JR Ikebukuro Station/, terms: ["JR", "JR池袋駅", "JR Ikebukuro Station"],
  },
];
/** English for the one area label the bundle's English notes leave in Japanese. */
const AREA_EN = new Map([["改札外", "Outside the ticket gates"]]);

const DAY = 86_400_000, JST = 9 * 3_600_000;
/** When a directory was read, in JST. A bare date stays a bare date, since it has no time to convert. */
export function readTime(value: string, now: Date): { at: string; days: number | null } {
  const bare = /^\d{4}-\d{2}-\d{2}$/.test(value), ms = Date.parse(value);
  if (!Number.isFinite(ms)) return { at: value, days: null };
  const local = bare ? ms : ms + JST;
  const days = Math.floor((now.getTime() + JST) / DAY) - Math.floor(local / DAY);
  return {
    at: bare ? value : new Date(local).toISOString().slice(0, 16).replace("T", " ") + " JST",
    days: days >= 0 ? days : null,
  };
}

/** Unplaced shops by the centre or operator page that lists them. Shops with a floor guide or a station tie stay out. */
export function centralArcades(base: StationBundle, now = new Date()): Arcade[] {
  const sources = new Map(base.sources.map(s => [s.id, s]));
  const reads = (poi: Poi): Read[] => poi.evidence.sourceIds.flatMap(id => {
    const s = sources.get(id);
    return s ? [{ publisher: s.publisher, ...readTime(s.retrievedAt ?? poi.evidence.checkedDate, now) }] : [];
  });
  const note = (poi: Poi, lang: string) => poi.notes?.find(n => n.lang === lang)?.text ?? "";
  return RULES.flatMap(rule => {
    const shops = base.pois.flatMap((poi): ArcadeShop[] => {
      if (poi.category !== "shop" || poi.connectorNodeIds.length || poi.displayPosition || poi.approximatePosition) return [];
      if (!poi.evidence.sourceIds.some(id => rule.sources.includes(id))) return [];
      const ja = note(poi, "ja"), en = note(poi, "en"), jaLabel = rule.ja.exec(ja)?.[0], enLabel = rule.en.exec(en)?.[0];
      const printed = poi.names.find(n => n.lang === "ja")?.text ?? poi.names[0]?.text;
      if (!jaLabel || !enLabel || !printed) return [];
      const area = /^\s+([^。]+)。/u.exec(ja.slice(jaLabel.length))?.[1];
      const areaEn = /^, (.+?)\. (?:Location|Exact)/u.exec(en.slice(enLabel.length))?.[1] ?? area;
      const words = [...poi.names, ...poi.aliases];
      return [{
        id: poi.id,
        name: { ja: printed, en: words.find(n => n.lang === "en")?.text ?? printed },
        reading: poi.aliases.find(a => a.lang === "ja-Hrkt")?.text ?? null,
        // The four listings print the brand in kana only. Keep their exact
        // Japanese branch names on screen and accept a Latin search as well.
        terms: words.map(n => n.text).concat(printed.startsWith("スターバックス") ? ["Starbucks Coffee"] : []),
        zone: area && areaEn ? { ja: area, en: AREA_EN.get(areaEn) ?? areaEn } : null,
        reads: reads(poi),
      }];
    });
    if (!shops.length) return [];
    const all = new Map(shops.flatMap(s => s.reads).map(r => [r.publisher + r.at, r]));
    return [{ id: rule.id, name: rule.name, terms: rule.terms, shops, reads: [...all.values()] }];
  });
}

/** `foldQuery` plus Latin accents. Kana voicing marks are outside the range, so ガ and カ stay apart. */
const fold = (text: string) => foldQuery(text.normalize("NFD").replace(/[\u0300-\u036f]/g, ""));

/** Shops whose name matches, then shops reached by centre, zone or several words ("ISP 北館"). */
export function findArcadeShops(arcades: readonly Arcade[], query: string): ArcadeHit[] {
  const whole = fold(query), words = query.normalize("NFKC").split(/\s+/u).map(fold).filter(Boolean);
  if (!whole) return [];
  // One or two Latin letters would pull in a whole centre, so they must be its full name, such as JR.
  const long = (word: string) => word.length >= (/^[\x20-\x7e]+$/.test(word) ? 3 : 2);
  const named: ArcadeHit[] = [], placed: ArcadeHit[] = [];
  for (const arcade of arcades) {
    const centre = arcade.terms.map(fold);
    for (const shop of arcade.shops) {
      const names = shop.terms.map(fold);
      if (names.some(n => n.includes(whole))) { named.push({ arcade, shop }); continue; }
      const places = shop.zone ? [...centre, fold(shop.zone.ja), fold(shop.zone.en)] : centre;
      const at = (word: string) => places.some(p => p === word || long(word) && p.includes(word));
      if (places.some(p => p === whole || long(whole) && p.startsWith(whole)) ||
        words.length > 1 && words.every(w => at(w) || names.some(n => n.includes(w)))) placed.push({ arcade, shop });
    }
  }
  return [...named, ...placed];
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text = "") => {
  const e = document.createElement(tag);
  e.className = cls;
  e.textContent = text;
  return e;
};
const PAGE = 20;
const japanese = /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u;

function age(read: Read, lang: Lang) {
  if (read.days === null) return read.at;
  const ago = lang === "ja" ? (read.days ? `${read.days}日前` : "今日")
    : read.days ? `${read.days} ${read.days === 1 ? "day" : "days"} ago` : "today";
  return `${read.at}${lang === "ja" ? `（${ago}）` : ` (${ago})`}`;
}

/** Plain list rows, twenty at a time. `found` adds the centre and read date that a browsed list shows once at its top. */
function shopRows(hits: readonly ArcadeHit[], lang: Lang, found: boolean) {
  const t = (ja: string, en: string) => lang === "ja" ? ja : en;
  const box = el("div", "cp-arcade-rows"), rows = el("ul", "cp-tenants"), more = el("button", "cp-rest");
  more.type = "button";
  let shown = 0;
  const page = () => {
    const first = shown;
    for (const { arcade, shop } of hits.slice(first, first + PAGE)) {
      const row = el("li", "cp-tenant"), name = el("strong", "", shop.name[lang]);
      if (japanese.test(shop.name[lang])) name.lang = "ja";
      row.append(name);
      const other = [lang === "en" && shop.name.ja !== shop.name.en ? shop.name.ja : null, shop.reading].filter(s => s !== null);
      if (other.length) {
        const sign = el("span", "cp-tenant-ja", other.join(" · "));
        sign.lang = "ja";
        row.append(sign);
      }
      const area = shop.zone?.[lang] ?? t("区画の記載なし", "Area not stated");
      row.append(el("small", "", found ? arcade.name[lang] + " · " + area : area));
      const read = shop.reads[0];
      row.append(el("small", "cp-unplaced", t("掲載のみ · 位置・営業状況は未確認", "Listing only · Location and status unverified") +
        (found && read ? " · " + t(`${read.at} 取得`, `Read ${read.at}`) : "")));
      rows.append(row);
      shown++;
    }
    more.hidden = shown >= hits.length;
    more.textContent = t(`さらに表示（残り${hits.length - shown}件）`, `Show more (${hits.length - shown} left)`);
    if (first) {
      const next = rows.children[first] as HTMLElement;
      next.tabIndex = -1;
      next.focus();
    }
  };
  more.onclick = page;
  page();
  box.append(rows, more);
  return box;
}

function heading(lang: Lang) {
  const t = (ja: string, en: string) => lang === "ja" ? ja : en;
  const head = el("div", "cp-arcade-head"), title = el("h3", "", t("駅の店舗一覧", "Station shop listings"));
  title.tabIndex = -1;
  head.append(title, el("p", "", t("公式ページなどに掲載された店名です。店の位置と現在の営業状況は未確認のため、道案内はありません。",
    "Names from published listings. Shop locations and current status are unverified, so there are no directions.")));
  return head;
}

/** Search results, kept in their own section so they never read as floor-guide buttons. */
export function arcadeResults(hits: readonly ArcadeHit[], lang: Lang) {
  const section = el("section", "cp-arcades");
  section.append(heading(lang), shopRows(hits, lang, true));
  return section;
}

/** One closed drawer per centre. Its rows are built when it first opens. */
export function arcadeBrowser(arcades: readonly Arcade[], lang: Lang) {
  const t = (ja: string, en: string) => lang === "ja" ? ja : en;
  const section = el("section", "cp-arcades");
  section.append(heading(lang));
  for (const arcade of arcades) {
    const d = el("details", "cp-arcade"), label = el("summary", "");
    d.name = "ikb-destination";
    d.dataset.arcade = arcade.id;
    const n = arcade.shops.length;
    label.append(el("strong", "", arcade.name[lang]), el("small", "", t(`${n}件`, `${n} ${n === 1 ? "listing" : "listings"}`)));
    d.append(label);
    const fill = () => {
      for (const read of arcade.reads) {
        const line = el("p", "cp-arcade-read", t("掲載元：", "Source: ")), by = el("span", "", read.publisher);
        by.lang = "ja";
        line.append(by, t(` · 取得 ${age(read, lang)}`, ` · Read ${age(read, lang)}`));
        d.append(line);
      }
      const zones = [...new Map(arcade.shops.flatMap(s => s.zone ? [[s.zone.ja, s.zone] as const] : [])).values()];
      const rowsFor = (zone: Label | null) => shopRows(
        arcade.shops.filter(s => !zone || s.zone?.ja === zone.ja).map(shop => ({ arcade, shop })), lang, false);
      let rows = rowsFor(null);
      if (zones.length > 1) {
        const chips = el("div", "cp-zones");
        chips.setAttribute("role", "group");
        chips.setAttribute("aria-label", t("館・ゾーンで絞り込む", "Filter by hall or zone"));
        for (const zone of [null, ...zones]) {
          const count = zone ? arcade.shops.filter(s => s.zone?.ja === zone.ja).length : n;
          const chip = el("button", "cp-zone", `${zone ? zone[lang] : t("すべて", "All")} ${count}`);
          chip.type = "button";
          chip.setAttribute("aria-pressed", String(!zone));
          chip.onclick = () => {
            for (const c of chips.children) c.setAttribute("aria-pressed", String(c === chip));
            const next = rowsFor(zone);
            rows.replaceWith(next);
            rows = next;
          };
          chips.append(chip);
        }
        d.append(chips);
      }
      d.append(rows);
    };
    let filled = false;
    d.ontoggle = () => {
      if (!d.open) return;
      if (!filled) { filled = true; fill(); }
      const list = d.closest(".cp-list");
      if (list) list.scrollTop += d.getBoundingClientRect().top - list.getBoundingClientRect().top;
    };
    section.append(d);
  }
  return section;
}
