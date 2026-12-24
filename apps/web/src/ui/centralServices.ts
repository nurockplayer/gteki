// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import type { Poi, StationBundle } from "@gteki/schema";
import { HOURS_STALE_DAYS, hoursStale, printedHours } from "../hours.ts";
import { strings, type Lang } from "../i18n.ts";
import { foldTrain } from "./centralTrainFind.ts";
import "./centralServices.css";

// A text directory of facilities that operators list without a mapped position.
// Nothing here may supply a route endpoint, a coordinate or a live status.
type Label = { ja: string; en: string };
/** English wording, then any printed text that stays in Japanese. `to` joins the next piece as the far end. */
type Piece = { en: string; ja?: string; to?: boolean };
type Facility = {
  poi: Poi; type: Type; name: string; kind: Label; context: Label; area: string; clue: Piece[];
  gate: Label | null; words: string[]; text: string;
};
type Type = { id: Poi["category"]; label: Label; find: string };

const types: Type[] = [
  { id: "toilet", label: { ja: "トイレ", en: "Toilets" }, find: "toilet restroom bathroom washroom lavatory wc お手洗い 化粧室" },
  { id: "elevator", label: { ja: "エレベーター", en: "Elevators" }, find: "elevator lift" },
  { id: "escalator", label: { ja: "エスカレーター", en: "Escalators" }, find: "escalator" },
  { id: "locker", label: { ja: "ロッカー", en: "Lockers" }, find: "locker luggage baggage bag storage 荷物" },
  { id: "atm", label: { ja: "ATM", en: "ATMs" }, find: "atm cash machine money 現金" },
  { id: "service", label: { ja: "サービス", en: "Services" }, find: "service" },
];

// Printed names, most specific first: Japanese, English wording, search words only.
const kinds: [string, string, string][] = [
  ["車いす対応トイレ", "Wheelchair-accessible toilet", "車椅子"],
  ["多目的トイレ", "Multipurpose toilet", ""],
  ["バリアフリートイレ", "Barrier-free toilet", "accessible"],
  ["トイレ(女子)", "Women’s toilet", "ladies female 女性"],
  ["トイレ", "Toilet", ""],
  ["エレベーター", "Elevator", ""],
  ["エスカレーター", "Escalator", ""],
  ["東京メトロッカー+", "Tokyo Metlocker PLUS", "coin コインロッカー"],
  ["コインロッカー(有料)", "Coin lockers (paid)", ""],
  ["コインロッカー", "Coin lockers", ""],
  ["ATM・セブン銀行", "ATM · Seven Bank", ""],
  ["ATM・みずほ銀行", "ATM · Mizuho Bank", ""],
  ["ATM・三井住友銀行", "ATM · Sumitomo Mitsui Banking Corporation", "smbc bank"],
  ["ATM・三菱UFJ銀行", "ATM · MUFG Bank", "mitsubishi"],
  ["ATM・ゆうちょ銀行", "ATM · Japan Post Bank", "yucho jp 郵便局"],
  ["ATM・千葉銀行", "ATM · Chiba Bank", ""],
  ["証明写真", "ID photos", "photo booth passport picture"],
  ["外貨自動両替機", "Currency exchange machine", "foreign money cash 外国"],
  ["モバイルバッテリーレンタル機", "Portable battery rental", "powerbank batteries charger charging phone 充電"],
  ["インフォメーション", "Information", "help desk 案内所"],
  ["店内案内所", "Store information desk", "help インフォメーション"],
  ["授乳室", "Nursing room", "breastfeeding baby 赤ちゃん"],
  ["ベビー休憩室", "Baby care room", "赤ちゃん"],
  ["AED", "AED (defibrillator)", "emergency"],
  ["お忘れ物取扱所", "Lost and found", "property items 落とし物 忘れもの"],
];

const places: Label[] = [
  { ja: "東京メトロ 池袋駅", en: "Tokyo Metro Ikebukuro Station" },
  { ja: "西武鉄道 池袋駅", en: "Seibu Railway Ikebukuro Station" },
  { ja: "東武百貨店 池袋店", en: "Tobu Department Store Ikebukuro" },
  { ja: "ルミネ池袋", en: "LUMINE Ikebukuro" },
  { ja: "エソラ池袋", en: "Esola Ikebukuro" },
];

const lines: Record<string, { en: string; find: string }> = {
  丸ノ内線: { en: "Marunouchi Line", find: "m25 まるのうちせん" },
  有楽町線: { en: "Yurakucho Line", find: "y09 ゆうらくちょうせん" },
  副都心線: { en: "Fukutoshin Line", find: "f09 ふくとしんせん" },
  東武東上線: { en: "Tobu Tojo Line", find: "tj01 とうぶとうじょうせん" },
};
const LINE = Object.keys(lines).join("|");
const lineNames = (text: string) => [...text.matchAll(new RegExp(LINE, "g"))].map(m => lines[m[0]]!.en).join(" / ");

const compass: Record<string, string> = { 中央: "Central", 東: "East", 西: "West", 南: "South", 北: "North" };
const ends: Record<string, string> = {
  中央: "center", 終端寄り: "terminus end", 荻窪寄り: "Ogikubo end", 新木場寄り: "Shin-kiba end",
  和光市寄り: "Wakoshi end", 渋谷寄り: "Shibuya end",
};

const nfkc = (text: string) => text.normalize("NFKC").replace(/〜/g, "~").replace(/\s+/g, " ").trim();

// Plain wording for the generic parts of a printed area. Passage gates use the same
// English as the Trains tab. A name with no established English stays as printed.
const rules: [RegExp, (m: RegExpExecArray) => Piece | null][] = [
  [/改札[内外](?!広場|中二階)/y, () => null], // shown as the gate label instead
  [/(中央|[東西南北])通路(中央|[東西南北])改札(下|外広場|内中二階広場)?/y, m => {
    const gate = `${compass[m[1]!]} Passage ${compass[m[2]!]} Gate`;
    const where: Record<string, string> = { 下: "Below ", 外広場: "Plaza outside ", 内中二階広場: "Mezzanine plaza inside " };
    return { en: (where[m[3] ?? ""] ?? "") + gate };
  }],
  [/(B?\d+F)改札口(付近)?/y, m => ({ en: `${m[2] ? "Near " : ""}${m[1]} Gate` })],
  [new RegExp(`(${LINE})乗降階連絡通路`, "y"), m => ({ en: `Passage to ${lineNames(m[1]!)} boarding level` })],
  [new RegExp(`((?:(?:${LINE})・?)+)連絡(通路|階)`, "y"),
    m => ({ en: `${lineNames(m[1]!)} connecting ${m[2] === "階" ? "level" : "passage"}` })],
  [new RegExp(`(${LINE})(?:池袋駅)?`, "y"), m => ({ en: lineNames(m[1]!) })],
  [/ホーム(?:\(([^)]*)\))?/y, m => {
    const at = m[1]?.split("・") ?? [];
    if (at.some(a => !ends[a])) return { en: "Platform ", ja: m[1]! };
    return { en: ["Platform", at.map(a => ends[a]).join(" / ")].filter(Boolean).join(", ") };
  }],
  [/([A-C]?\d+[ab]?)番?出入口(付近)?(\(エソラ\))?/iy,
    m => ({ en: `${m[2] ? "Near " : ""}Exit ${m[1]}${m[3] ? " (Esola)" : ""}` })],
  [/(C\d+[ab]?)付近/iy, m => ({ en: `Near ${m[1]}` })],
  [/(\d+)番地/y, m => ({ en: "Section ", ja: m[0] })],
  [/B?\d+(?:~\d+)?F|B\d+/y, m => ({ en: m[0].replace("~", "–") })],
  [/(西武南|南東|南西|中央|東|西)口/y, m => {
    const side: Record<string, string> = { 西武南: "Seibu South", 南東: "Southeast", 南西: "Southwest", 中央: "Central", 東: "East", 西: "West" };
    return { en: side[m[1]!] + " Exit ", ja: m[0] };
  }],
  [/駅事務所付近/y, () => ({ en: "Near the station office" })],
  [/駅事務室前/y, () => ({ en: "In front of the station office" })],
  [/きっぷ(?:うりば|売場)(横)?/y, m => ({ en: m[1] ? "Beside the ticket sales area" : "Ticket sales area" })],
  [/券売機横/y, () => ({ en: "Beside the ticket machines" })],
  [/中二階/y, () => ({ en: "Mezzanine" })],
  [/階段前/y, () => ({ en: "In front of the stairs" })],
  [/お入口/y, () => ({ en: "Entrance" })],
  [/([A-Za-z][A-Za-z’' ]*)内/y, m => ({ en: `Inside ${m[1]}` })],
  [/\d+$/y, m => ({ en: `No. ${m[0]}` })],
];

function describe(area: string): Piece[] {
  const text = nfkc(area), out: Piece[] = [];
  let raw = "";
  const flush = () => {
    if (raw) out.push(/[^\x20-\x7e’]/.test(raw) ? { en: "", ja: raw } : { en: raw });
    raw = "";
  };
  scan: for (let i = 0; i < text.length;) {
    for (const [rule, say] of rules) {
      rule.lastIndex = i;
      const m = rule.exec(text);
      if (!m) continue;
      flush();
      const piece = say(m);
      if (piece) out.push(piece);
      i += m[0].length;
      continue scan;
    }
    const c = text[i++]!;
    if (/[ ()・、,]/.test(c)) flush();
    else if (c === "~") {
      flush();
      const from = out.at(-1);
      if (from) from.to = true;
    } else raw += c;
  }
  flush();
  return out;
}

const clueText = (clue: Piece[]) => clue.map(p => p.en + (p.ja ?? "")).join(" ");

const plain = (text: string) => nfkc(text).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").normalize("NFC")
  .replace(/['’]/g, "");
const latin = (text: string): string[] => plain(text).match(/[a-z]+\d*[a-z]?|\d+[a-z]*/g) ?? [];
const digit = (c: string | undefined) => c !== undefined && /\d/.test(c);

function facility(poi: Poi, type: Type, base: StationBundle): Facility {
  const jaOf = (texts: { lang: string; text: string }[] | undefined) => texts?.find(n => n.lang === "ja")?.text.trim() ?? "";
  const name = jaOf(poi.names) || poi.names?.[0]?.text.trim() || type.label.ja;
  const note = jaOf(poi.notes);
  const line = new RegExp(`^(${LINE})`).exec(name)?.[1];
  // Two record shapes: an area note, or a line inventory whose name carries both ends.
  const printed = /^(.*?)。未確認・案内ルートなし/u.exec(note)?.[1] ?? "";
  const place = places.find(p => printed.startsWith(p.ja));
  const area = place ? printed.slice(place.ja.length).trim() : printed
    || (line ? /(?:エレベーター|エスカレーター)(?:[（(][^）)]*[）)])?[ 　]*(.*)$/u.exec(name)?.[1]?.trim() ?? "" : "");
  const publisher = base.sources?.find(s => poi.evidence?.sourceIds?.includes(s.id))?.publisher;
  const context = line ? { ja: line, en: lines[line]!.en }
    : place ?? { ja: publisher ?? "事業者の記載なし", en: publisher ?? "Operator not recorded" };
  const entry = kinds.find(([ja]) => nfkc(name).includes(ja));
  const kind = entry ? { ja: entry[0], en: entry[1] } : { ja: name, en: type.label.en.replace(/s$/, "") };
  const clue = describe(area);
  if (type.id === "escalator") {
    const way = /[（(](上り・下り|上り|下り)[）)]/u.exec(name)?.[1];
    if (way) clue.unshift({ en: way === "上り" ? "Up" : way === "下り" ? "Down" : "Up / Down" });
  }
  const gateText = name + " " + note;
  const inside = /改札内(?!外)/u.test(gateText), outside = gateText.includes("改札外");
  const gate = inside === outside ? null
    : inside ? { ja: "改札内", en: "Inside the fare gates" } : { ja: "改札外", en: "Outside the fare gates" };

  const extra = [type.find, entry?.[2] ?? ""];
  for (const [ja, l] of Object.entries(lines)) if ((name + area).includes(ja)) extra.push(l.en, l.find);
  for (const m of nfkc(name + " " + area).matchAll(/([A-C]?\d+[ab]?)番?(?:出入口|付近)/gi)) {
    extra.push(`exit${m[1]} ${m[1]}番出口 ${m[1]}出口 出口${m[1]}`);
  }
  const span = /(\d+)~(\d+)F/.exec(nfkc(area));
  if (span) for (let f = Number(span[1]); f <= Number(span[2]) && f < 100; f++) extra.push(`${f}F`);
  if (/^B\d+$/.test(nfkc(area))) extra.push(nfkc(area) + "F");
  const all = [name, area, kind.ja, kind.en, context.ja, context.en, clueText(clue), gate?.ja ?? "", gate?.en ?? "",
    type.label.ja, type.label.en, ...(poi.aliases ?? []).map(a => a.text), ...extra.flatMap(e => e.split(" "))];
  return { poi, type, name, kind, context, area, clue, gate, words: all.flatMap(latin), text: all.map(foldTrain).join(" ") };
}

const filler = new Set(["the", "a", "an", "to", "of", "in", "at", "for", "near", "and", "where", "is", "ikebukuro", "station"]);

/** Every word must match. English matches from the start of a word; a number is never part of a longer one. */
function matcher(query: string): ((f: Facility) => boolean) | null {
  if (!foldTrain(query)) return null;
  const spaced = plain(query).replace(/power bank/g, "powerbank").replace(/\bexit (?=[a-c]?\d)/g, "exit")
    .replace(/池袋駅?|はどこ(?:ですか)?/gu, " ")
    .replace(new RegExp(`${LINE}|トイレ|エレベーター|エスカレーター|ロッカー`, "g"), " $& ");
  const tests = spaced.split(/[^\p{L}\p{N}]+/u).filter(Boolean).flatMap((chunk): ((f: Facility) => boolean)[] => {
    if (/^[a-z0-9]+$/.test(chunk)) {
      return latin(chunk).filter(w => !filler.has(w)).map(w => {
        const forms = w.length > 3 && w.endsWith("s") ? [w, w.slice(0, -1)] : [w];
        return (f: Facility) => forms.some(q => f.words.some(x => x.startsWith(q) && !(digit(q.at(-1)) && digit(x[q.length]))));
      });
    }
    const q = foldTrain(chunk);
    return [(f: Facility) => {
      for (let i = f.text.indexOf(q); i >= 0; i = f.text.indexOf(q, i + 1)) {
        if (!(/[a-z0-9]/.test(q[0]!) && /[a-z0-9]/.test(f.text[i - 1] ?? ""))
          && !(digit(q.at(-1)) && digit(f.text[i + q.length]))) return true;
      }
      return false;
    }];
  });
  return f => tests.every(test => test(f));
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text = "") => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.textContent = text;
  return e;
};
const ja = (tag: "span" | "p" | "strong", cls: string, text: string) => {
  const e = el(tag, cls, text);
  e.lang = "ja";
  return e;
};
let serial = 0;

export function centralServices(base: StationBundle, lang: Lang): HTMLElement {
  const t = (jaText: string, en: string) => lang === "ja" ? jaText : en;
  const all = types.flatMap(type => (base.pois ?? [])
    .filter(p => p.category === type.id && p.displayPosition == null && p.approximatePosition == null && !p.connectorNodeIds?.length)
    .map(p => facility(p, type, base)));

  const root = el("section", "cs");
  const title = el("h3", "cs-title", t("駅・店舗の設備", "Station & store facilities"));
  title.id = `central-services-${++serial}`;
  root.setAttribute("aria-labelledby", title.id);
  root.append(title);
  if (!all.length) {
    root.append(el("p", "cs-note", t("掲載できる設備情報がありません。", "No facility listings available.")));
    return root;
  }
  root.append(el("p", "cs-note", t("事業者の公表情報です。正確な位置と現在の利用可否は不明のため、道案内はありません。",
    "Listed by the operators. Exact locations and current status are unknown, so there are no directions.")));

  const box = el("div", "cs-search"), input = el("input", "cs-input"), clear = el("button", "cs-clear", "×");
  input.type = "search";
  input.maxLength = 100;
  input.autocomplete = "off";
  input.spellcheck = false;
  input.enterKeyHint = "search";
  input.placeholder = t("設備・路線・出口　例 両替、C4", "Try currency, Exit C4 or トイレ");
  input.setAttribute("aria-label", t("設備名・路線・出口・階で設備を探す", "Find a facility by name, line, exit or floor, in English or Japanese"));
  clear.type = "button";
  clear.setAttribute("aria-label", t("設備の検索を消す", "Clear facility search"));
  box.append(input, clear);
  const tiles = el("div", "cs-types"), count = el("p", "cs-count"), results = el("div", "cs-results");
  tiles.setAttribute("role", "group");
  tiles.setAttribute("aria-label", t("設備の種類", "Facility type"));
  count.setAttribute("role", "status");
  let chosen: Type | null = null;

  const buttons = types.map(type => {
    const button = el("button", "cs-type"), number = el("span", "cs-number");
    button.type = "button";
    button.dataset.type = type.id;
    button.append(el("span", "", type.label[lang]), number);
    button.onclick = () => { chosen = chosen === type ? null : type; show(); };
    tiles.append(button);
    return { type, button, number };
  });

  const clueLine = (f: Facility, context: boolean) => {
    const line = el("span", "cs-clue");
    if (context) line.append(f.context[lang]);
    if (lang === "ja") {
      if (f.area) line.append(ja("span", "", (context ? " · " : "") + f.area));
    } else {
      let join = context ? " · " : "";
      for (const piece of f.clue) {
        line.append(join + piece.en);
        if (piece.ja) line.append(ja("span", "", piece.ja));
        join = piece.to ? " – " : " · ";
      }
    }
    if (!f.area) line.append((context ? " · " : "") + t("場所の記載なし", "No area stated"));
    return line;
  };

  const hours = (f: Facility) => {
    const own = f.poi.hours?.status === "OK" ? f.poi.hours : undefined;
    // Escalator times sit in a note, with the day the page was read.
    const noted = (f.poi.notes ?? []).map(n => /^出典に記載の時刻[:：]\s*(.+?)（(\d{4})年(\d{1,2})月(\d{1,2})日/u.exec(n.text)).find(Boolean);
    const reading = own ?? (noted && {
      text: noted[1]!, status: "OK" as const,
      retrievedAt: `${noted[2]}-${noted[3]!.padStart(2, "0")}-${noted[4]!.padStart(2, "0")}`,
    });
    const now = new Date();
    const text = printedHours(reading, now);
    if (!reading || !text) return null;
    const read = reading.retrievedAt;
    const p = el("p", "cs-hours", t("記載時間　", "Printed hours: "));
    const en = text === "ご利用時間は営業時間に準ずる" ? "Follows store opening hours" : text.replace("始発", "First train");
    if (lang === "en" && en !== text) p.append(en + " · ");
    p.append(ja("span", "", text));
    p.append(t(`（${read} JST 閲覧）`, ` (read ${read} JST)`));
    if (hoursStale(reading, now)) p.append(document.createElement("br"), strings(lang).hoursStale(HOURS_STALE_DAYS));
    return p;
  };

  const provenance = (f: Facility) => {
    const p = el("p", "cs-source", t("出典　", "Source: "));
    const sources = (f.poi.evidence?.sourceIds ?? []).flatMap(id => base.sources?.find(s => s.id === id) ?? []);
    sources.forEach((source, i) => {
      if (i) p.append(" / ");
      p.append(`${source.publisher} · `);
      if (/^https?:\/\//.test(source.url)) {
        const a = el("a", "", source.title);
        a.href = source.url;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        p.append(a);
      } else p.append(source.title);
    });
    if (!sources.length) p.append(t("記録なし", "not recorded"));
    const date = f.poi.evidence?.checkedDate;
    p.append(el("span", "cs-date", date ? t(`確認日 ${date} JST`, `Checked ${date} JST`) : t("確認日の記録なし", "Check date not recorded")));
    return p;
  };

  const item = (f: Facility, context: boolean) => {
    const d = el("details", "cs-item"), head = el("summary", ""), copy = el("span", "cs-copy");
    d.dataset.facility = f.poi.id;
    copy.append(lang === "ja" ? ja("strong", "", f.name) : el("strong", "", f.kind.en));
    if (lang === "en") copy.append(ja("span", "cs-ja", f.name));
    copy.append(clueLine(f, context));
    if (f.gate) copy.append(el("span", "cs-gate", f.gate[lang]));
    head.append(copy);
    const staff = el("div", "cs-staff");
    staff.append(el("p", "cs-staff-label", t("掲載どおりの表記", "Show this to staff")));
    if (lang === "en") staff.append(ja("p", "", "この設備を探しています。"));
    staff.append(ja("p", "cs-staff-name", f.name));
    // A line inventory already has the line and the area in its name.
    const where = [f.name.startsWith(f.context.ja) ? "" : f.context.ja, f.name.includes(f.area) ? "" : f.area].filter(Boolean).join(" ");
    if (where) staff.append(ja("p", "", where));
    d.append(head, staff);
    // Let the Japanese card fit on a small display without scrolling the page.
    d.ontoggle = () => {
      const list = d.closest(".cp-list");
      if (d.open && list && staff.getBoundingClientRect().bottom > list.getBoundingClientRect().bottom)
        list.scrollTop += d.getBoundingClientRect().top - list.getBoundingClientRect().top;
    };
    const time = hours(f);
    if (time) d.append(time);
    if (!f.area) d.append(el("p", "cs-limit", t("設備の掲載のみです。台数・階・改札内外は記載されていません。",
      "The source only lists this facility. It does not state how many, the floor or the side of the gates.")));
    d.append(provenance(f));
    return d;
  };

  const show = () => {
    const match = matcher(input.value);
    const found = match ? all.filter(match) : all;
    for (const { type, button, number } of buttons) {
      const n = found.filter(f => f.type === type).length;
      if (!n && chosen === type) chosen = null;
      number.textContent = String(n);
      button.disabled = !n;
      button.setAttribute("aria-label", t(`${type.label.ja} ${n}件`, `${type.label.en}, ${n}`));
      button.setAttribute("aria-pressed", String(chosen === type));
    }
    clear.hidden = !input.value;
    results.replaceChildren();
    const type = chosen;
    if (!match && !type) {
      count.textContent = t("種類を選ぶか、検索してください。", "Choose a type or search.");
      return;
    }
    const shown = type ? found.filter(f => f.type === type) : found;
    const n = shown.length;
    count.textContent = n ? t(`${n}件の掲載`, `${n} ${n === 1 ? "listing" : "listings"}`)
      : t("一致する設備がありません。トイレ、両替、C4 などでお試しください。", "No matches. Try toilet, currency or Exit C4.");
    const byKind = type?.id === "service" || type?.id === "atm";
    const groups = new Map<string, { label: Label; items: Facility[] }>();
    for (const f of shown) {
      const label = !type ? f.type.label : byKind ? f.kind : f.context;
      const group = groups.get(label.ja) ?? { label, items: [] };
      group.items.push(f);
      groups.set(label.ja, group);
    }
    for (const { label, items } of groups.values()) {
      const d = el("details", "cs-group"), head = el("summary", "");
      const heading = el("span", "cs-copy");
      heading.append(el("strong", "", label[lang]));
      // An unnamed kind keeps its printed name visible before the group is opened.
      if (lang === "en" && label.en !== label.ja) heading.append(ja("span", "cs-ja", label.ja));
      head.append(heading, el("span", "cs-number", String(items.length)));
      d.append(head, ...items.map(f => item(f, !type || byKind)));
      d.open = groups.size === 1 || n <= 5;
      results.append(d);
    }
  };

  // A new search looks through every type, so an earlier choice cannot hide a match.
  const search = () => { chosen = null; show(); };
  input.oninput = search;
  input.onkeydown = e => {
    if (e.isComposing) return;
    if (e.key === "Enter") {
      e.preventDefault();
      results.querySelector<HTMLElement>("summary")?.focus();
    }
    if (e.key === "Escape" && input.value) {
      e.preventDefault();
      input.value = "";
      search();
    }
  };
  clear.onclick = () => { input.value = ""; search(); input.focus(); };
  root.append(box, tiles, count, results);
  show();
  return root;
}
