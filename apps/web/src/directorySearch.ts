// The station directory (`?directory=1`): search shops, gates and exits as text. It never imports the App, three or a
// station's scene, so it works while the 3D view is loading and where WebGL is missing.
import "./directorySearch.css";
import type { Poi, StationBundle } from "@gteki/schema";
import { createSearchIndex, type SearchHit, type SearchIndex } from "@gteki/search";
import { floorDisplayName } from "@gteki/navigation";
import { creditEntries, creditLineFor } from "./creditLine.ts";
import { factsOnlyCredit, sourceCredit } from "./credits.ts";
import { initialLang, strings, type Lang } from "./i18n.ts";
import { nextRequested } from "./next.ts";
import { listStations, type StationEntry } from "./registry.ts";
import { poiLabel } from "./ui/labels.ts";
import { stationHref, type SwitchStation } from "./ui/stationLinks.ts";
import { hudIcon } from "./ui/hudIcons.ts";
import { tokyoAccess } from "./tokyoDirectory.ts";
import { printedFloor, tenantCheckedDate } from "./ui/tenantDisplay.ts";

const TEXT = {
  ja: {
    title: "駅の施設・店舗検索", station: "駅", query: "店舗・改札・出口を検索", placeholder: "例：トイレ、中央改札、35番出口",
    open3d: "3Dの駅を開く", other: "English", start: "店名、改札名、出口番号を入力してください。",
    note: "名称と階だけの一覧です。道順は案内しません。", inStore: (store: string) => `${store}内`,
    origin: "現在地", origins: ["わからない", "JR 在来線の改札内", "JR 改札外", "丸ノ内線東京駅", "東海道新幹線の改札内"],
    outside: "JR 改札外", guide: "施設への行き方", close: "閉じる", ask: "駅係員に見せる", sources: "公式案内と注意点",
    access: "施設へのアクセス", shop: "店舗・フロア情報", caution: "施設の案内です。最短経路ではありません。乗り換えの方は出場前にご確認ください。",
    more: (n: number) => `この施設の他${n}件も一致`, failed: "この駅のデータを読み込めませんでした。", retry: "再読み込み",
  },
  en: {
    title: "Station directory", station: "Station", query: "Search shops, gates and exits", placeholder: "e.g. restroom, central gate, exit 35",
    open3d: "Open the 3D station", other: "日本語", start: "Type a shop, gate or exit number.",
    note: "Names and floors only. This page gives no directions.", inStore: (store: string) => `in ${store}`,
    origin: "Starting point", origins: ["Not sure", "Inside JR local gates", "Outside JR gates", "Metro Marunouchi", "Tokaido Shinkansen"],
    outside: "Outside JR gates", guide: "Mall access", close: "Close", ask: "Show staff in Japanese", sources: "Official sources and limits",
    access: "Getting to the mall", shop: "Shop and floor guide", caution: "Mall guidance only, not a shortest route. If transferring, check before leaving the gates.",
    more: (n: number) => `${n} more match${n === 1 ? "" : "es"} in this place`, failed: "This station's data could not be loaded.", retry: "Reload",
  },
};

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = ""): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

// Small line drawings from the directory prototype. No map, texture or scene requests.
function directoryIcon(kind: "train" | "gate" | "chat" | "west" | "east") {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("aria-hidden", "true");
  const wide = kind === "west" || kind === "east";
  svg.setAttribute("viewBox", wide ? "0 0 420 104" : "0 0 24 24");
  const path = document.createElementNS(ns, "path");
  const windows = (x: number, y: number, count: number) =>
    Array.from({ length: count }, (_, i) => `M${x + i * 10} ${y}h4v10h-4Z`).join("");
  const dome = (x: number) =>
    `M${x - 28} 99V48l5-7q0-22 23-27 23 5 23 27l5 7v51M${x} 14V4m-4 5h8M${x - 23} 41h46m-51 9h56M${x - 28} 74h56M${x - 9} 99V84a9 9 0 0 1 18 0v15`
    + windows(x - 22, 57, 5);
  switch (kind) {
    case "train": path.setAttribute("d", "M5 16V6Q5 2 9 2H15Q19 2 19 6V16Q19 19 16 19H8Q5 19 5 16ZM5 11H19M12 2V11M9 19L5 23M15 19L19 23M9 15h.4M15 15h.4"); break;
    case "chat": path.setAttribute("d", "M3 4H21V17H10L4 21V17H3ZM7 9H17M7 13H14"); break;
    case "gate": path.setAttribute("d", "M2 21V5l4-2h2v18H2ZM16 21V3h2l4 2v16h-6ZM2 9h6M16 9h6M12 16V6m-2 2 2-2 2 2"); break;
    case "west":
      path.setAttribute("d", "M4 99H416M73 51H174M246 51H347M73 76H174M246 76H347M174 99V47L210 28l36 19v52M174 52h72M174 75h72M210 39a4 4 0 1 0 .1 0"
        + dome(45) + dome(375) + windows(82, 59, 9) + windows(82, 82, 9) + windows(183, 59, 6)
        + windows(183, 82, 6) + windows(254, 59, 9) + windows(254, 82, 9));
      break;
    case "east":
      path.setAttribute("d", "M4 99H416M25 64V23h64v37M31 23v-5h52v5M330 37V8h70v21M338 8V4h53v4M12 66Q176 55 410 29L384 50Q221 67 12 71ZM72 70v28M342 54v44M31 72v26m353-48v48M65 81h286M132 67v32m25-34v34m105-39v39m25-41v41"
        + windows(84, 85, 25) + Array.from({ length: 4 }, (_, i) => `M30 ${31 + 7 * i}h54M335 ${13 + 5 * i}h60`).join(""));
  }
  svg.append(path);
  return svg;
}

function floorLabel(bundle: StationBundle, poi: Poi, lang: Lang): string {
  const t = strings(lang);
  // These listings give the mall floor and entrance caveat together, not a station floor.
  if (bundle.station.id === "shinjuku" && poi.id.startsWith("shop-sjk-lumineest-")) {
    const listing = poi.notes?.find((note) => note.lang === lang)?.text;
    if (listing) return listing;
  }
  if (!poi.floorId) return t.floorUnknown;
  const label = floorDisplayName(bundle.floors.find((f) => f.id === poi.floorId), lang);
  return poi.approximatePosition ? t.floorUnverified(label) : label;
}

type Access = NonNullable<ReturnType<typeof tokyoAccess>>;

function resultRow(bundle: StationBundle, hit: SearchHit, lang: Lang, access: Access | null): HTMLLIElement {
  const t = strings(lang);
  const place = poiLabel(bundle, hit.poi, lang, t);
  const row = el("li");
  row.dataset.poi = hit.poi.id;
  const name = el("span", "directory-name", hit.tenant?.name ?? place);
  const facts: string[] = [];
  if (hit.tenant) {
    // The brand's own printed floor, never the store's station floor.
    if (!access) facts.push(TEXT[lang].inStore(place), printedFloor(hit.tenant.floorLabel, lang, t));
    if (hit.moreTenants) facts.push(TEXT[lang].more(hit.moreTenants));
    const checked = tenantCheckedDate(bundle.tenants, hit.tenant.id);
    if (checked) facts.push(t.tenantAsOf(checked));
  } else {
    facts.push(t.categoryNames[hit.poi.category] ?? hit.poi.category, floorLabel(bundle, hit.poi, lang));
    if (hit.matched && hit.matched !== place) facts.push(`“${hit.matched}”`);
  }
  if (access && hit.tenant) {
    const card = el("button", "directory-card");
    card.type = "button";
    card.dataset.side = access.side;
    const meta = el("span", "directory-meta");
    meta.append(el("b", "", access.area), el("span", "directory-paid", TEXT[lang].outside),
      el("strong", "directory-floor", hit.tenant.floorLabel));
    const sign = el("b", "", access.sign);
    sign.lang = "ja";
    const landmark = el("span", "directory-landmark");
    landmark.append(directoryIcon("gate"), el("span", "", access.label), sign);
    if (lang === "en") name.textContent = "Starbucks · " + hit.tenant.name;
    card.append(meta, name, el("span", "directory-venue", access.venue), landmark,
      el("span", "directory-facts", facts.join(" · ")));
    row.append(card);
  } else {
    row.append(name, el("span", "directory-facts", facts.join(" · ")));
  }
  return row;
}

function showAccess(panel: HTMLElement, access: Access, lang: Lang, ask: HTMLDialogElement) {
  const t = TEXT[lang];
  panel.dataset.side = access.side;
  const art = el("div", "directory-art", access.area);
  art.append(directoryIcon(access.side));
  const heading = el("h2", "", lang === "ja" ? "スターバックス · 1F" : "Starbucks · 1F");
  const venue = el("div", "directory-venue", access.venue + " · " + t.outside);
  const sign = el("strong", "", access.sign);
  sign.lang = "ja";
  const board = el("div", "directory-sign");
  board.append(directoryIcon("gate"), el("span", "", access.label), sign);
  const how = el("p", "directory-step", access.advice);
  const shop = el("p", "directory-step", access.detail);
  const question = el("button", "directory-ask", t.ask);
  question.prepend(directoryIcon("chat"));
  question.type = "button";
  question.onclick = () => {
    const phrase = el("p", "", access.question);
    phrase.lang = "ja";
    const close = el("button", "", t.close);
    close.onclick = () => ask.close();
    ask.setAttribute("aria-label", t.ask);
    ask.replaceChildren(phrase, el("div", "directory-venue", access.venue + " · 1F · " + t.outside), close);
    ask.showModal();
  };
  const sources = el("details");
  sources.append(el("summary", "", t.sources));
  for (const [label, url] of [[t.access, access.accessUrl], [t.shop, access.shopUrl]] as const) {
    const link = el("a", "", label + " ↗");
    link.href = url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    sources.append(link);
  }
  panel.replaceChildren(art, heading, venue, board, how, shop, el("p", "directory-note", t.caution), question, sources);
}

/** The station's attribution line, and every source behind its data with its link and licence. */
function creditNodes(bundle: StationBundle, lang: Lang, open: boolean): HTMLElement[] {
  const t = strings(lang);
  const link = (text: string, href: string | null) => {
    const node = el(href ? "a" : "span", "", text);
    if (href) (node as HTMLAnchorElement).href = href;
    return node;
  };
  const list = el("ul");
  for (const { attribution, sources } of creditEntries(bundle.sources)) {
    const item = el("li", "", attribution);
    for (const source of sources) {
      const credit = sourceCredit(source, lang);
      const line = el("div");
      line.append(link(credit.title, credit.href));
      if (credit.license) line.append(" · ", link(credit.license.name, credit.license.href));
      if (credit.modified) line.append(` · ${t.modified}`);
      const facts = factsOnlyCredit(source, t);
      if (facts) line.append(` · ${facts.text}`);
      item.append(line);
    }
    list.append(item);
  }
  const details = el("details");
  details.open = open;
  details.append(el("summary", "", t.credits), list);
  return [el("p", "", creditLineFor(bundle, lang)), details];
}

export async function startDirectory(root = document.getElementById("app")!): Promise<void> {
  const params = new URLSearchParams(location.search);
  let lang = initialLang();
  const entries = await listStations();
  const real = entries.filter((e) => !e.synthetic && !e.trial);
  // Same fallback as the App: an unknown station opens the first real one.
  let entry: StationEntry = entries.find((e) => e.key === (params.get("station") ?? "ikebukuro")) ?? real[0] ?? entries[0]!;
  let loaded: { bundle: StationBundle; index: SearchIndex } | null = null;
  let failed = false;
  let generation = 0;

  const title = el("h1");
  const language = el("button", "directory-lang");
  language.type = "button";
  const stationLabel = el("label");
  stationLabel.htmlFor = "directory-station";
  const station = el("select");
  station.id = "directory-station";
  for (const e of real.includes(entry) ? real : [entry, ...real]) {
    const option = el("option", "", e.label);
    option.value = e.key;
    if (e.trial) option.dataset.trial = "true";
    station.append(option);
  }
  station.value = entry.key;
  const tokyoOption = station.querySelector<HTMLOptionElement>('option[value="tokyo"]');
  const queryLabel = el("label");
  queryLabel.htmlFor = "directory-query";
  const query = el("input");
  query.id = "directory-query";
  query.type = "search";
  query.autocomplete = "off";
  const status = el("p", "directory-status");
  status.setAttribute("role", "status");
  const error = el("div", "directory-error");
  const results = el("ul", "directory-results");
  const note = el("p", "directory-note");
  const credits = el("section", "directory-credits");
  const open3d = el("a", "directory-3d");
  const header = el("header");
  const logo = el("span", "directory-brand", "GTEki");
  logo.prepend(directoryIcon("train"));
  header.append(logo, title, open3d, language);
  const stationField = el("div");
  stationField.append(stationLabel, station);
  const originField = el("div");
  const originLabel = el("label");
  originLabel.htmlFor = "directory-origin";
  const origin = el("select");
  origin.id = originLabel.htmlFor;
  for (const key of ["unknown", "jr", "outside", "metro", "train"]) {
    const option = el("option");
    option.value = key;
    origin.append(option);
  }
  originField.append(originLabel, origin);
  const fields = el("div", "directory-fields");
  fields.append(stationField, originField);
  const search = el("div", "directory-search");
  search.append(hudIcon("search"), query);
  const suggestions = el("div", "directory-suggestions");
  const browse = el("section", "directory-browse");
  browse.append(fields, queryLabel, search, suggestions, note, status, error, results, credits);
  const side = el("aside", "directory-side");
  const panel = el("div", "directory-guide");
  panel.setAttribute("aria-live", "polite");
  const sheet = el("dialog", "directory-sheet");
  const back = el("button", "directory-back");
  back.onclick = () => sheet.close();
  sheet.append(back);
  sheet.onclose = () => side.append(panel);
  const ask = el("dialog", "directory-phrase");
  const layout = el("div", "directory-layout");
  layout.append(browse, side);
  let selected = "";
  const main = el("main", "directory");
  main.append(header, layout, sheet, ask);

  const render = () => {
    const t = TEXT[lang];
    const q = query.value.trim();
    for (const example of suggestions.children) {
      example.setAttribute("aria-pressed", String(q === example.textContent));
    }
    const hits = loaded && q ? loaded.index.search(q, { limit: 30, lang }) : [];
    const tokyo = entry.key === "tokyo" && loaded?.bundle.station.id === "tokyo";
    const cards = new Map<string, { button: HTMLButtonElement; access: Access }>();
    function selectCard(id: string) {
      selected = id;
      for (const [key, card] of cards) card.button.setAttribute("aria-pressed", String(key === id));
      showAccess(panel, cards.get(id)!.access, lang, ask);
      side.scrollTop = 0;
    }
    results.replaceChildren(...hits.map((hit) => {
      const access = tokyo ? tokyoAccess(hit, origin.value, lang) : null;
      const row = resultRow(loaded!.bundle, hit, lang, access);
      if (access) {
        const button = row.querySelector("button")!;
        cards.set(hit.poi.id, { button, access });
        button.onclick = () => {
          selectCard(hit.poi.id);
          if (window.innerWidth <= 760) {
            sheet.append(panel);
            sheet.showModal();
            sheet.scrollTop = 0;
          }
        };
      }
      return row;
    }));
    // Leave room for the full fare-area choice on a phone.
    if (tokyoOption) tokyoOption.label = cards.size ? (lang === "ja" ? "東京駅" : "Tokyo") : tokyoOption.text;
    originField.hidden = !cards.size;
    note.hidden = cards.size > 0;
    side.hidden = !cards.size;
    main.classList.toggle("has-access", cards.size > 0);
    if (cards.size) {
      side.append(panel);
      selectCard(cards.has(selected) ? selected : cards.keys().next().value!);
    } else {
      selected = "";
      panel.replaceChildren();
    }
    status.textContent = failed ? "" : !loaded ? strings(lang).loading : !q ? t.start
      : hits.length ? strings(lang).searchCount(hits.length) : strings(lang).noResults;
    error.replaceChildren();
    if (failed) {
      const message = el("p", "", t.failed);
      message.setAttribute("role", "alert");
      const retry = el("button", "", t.retry);
      retry.type = "button";
      retry.addEventListener("click", () => location.reload());
      error.append(message, retry);
    }
  };
  const renderCredits = () => {
    const open = credits.querySelector("details")?.open ?? false;
    credits.setAttribute("aria-label", strings(lang).creditsLabel);
    credits.replaceChildren(...(loaded ? creditNodes(loaded.bundle, lang, open) : []));
  };
  const renderText = () => {
    const t = TEXT[lang];
    document.documentElement.lang = lang;
    document.title = `${t.title} — GTEki`;
    title.textContent = t.title;
    language.textContent = t.other;
    language.lang = lang === "ja" ? "en" : "ja";
    stationLabel.textContent = t.station;
    queryLabel.textContent = t.query;
    query.placeholder = t.placeholder;
    originLabel.textContent = t.origin;
    Array.from(origin.options).forEach((option, i) => { option.textContent = t.origins[i]!; });
    back.textContent = t.close;
    sheet.setAttribute("aria-label", t.guide);
    side.setAttribute("aria-label", t.guide);
    suggestions.hidden = entry.key !== "tokyo";
    suggestions.replaceChildren();
    if (!suggestions.hidden) {
      for (const term of ["Starbucks 1F", "HANDS", "丸の内南口"]) {
        const example = el("button", "", term);
        example.onclick = () => { query.value = term; render(); };
        suggestions.append(example);
      }
    }
    note.textContent = entry.trial ? strings(lang).trialNote + " " + t.note : t.note;
    open3d.textContent = t.open3d;
    open3d.href = stationHref(entry.key as SwitchStation, lang, nextRequested(params), location.hash);
    render();
    renderCredits();
  };
  const remember = () => {
    params.set("station", entry.key);
    params.set("lang", lang);
    history.replaceState(history.state, "", `?${params}${location.hash}`);
    renderText();
  };
  const load = async () => {
    // A later choice supersedes this one: its result or failure is then ignored.
    const current = ++generation;
    loaded = null;
    failed = false;
    render();
    renderCredits();
    try {
      const bundle = await entry.loadDirectory();
      if (current !== generation) return;
      loaded = { bundle, index: createSearchIndex(bundle) };
    } catch (err) {
      if (current !== generation) return;
      console.error(err);
      failed = true;
    }
    render();
    renderCredits();
  };

  station.addEventListener("change", () => {
    entry = entries.find((e) => e.key === station.value)!;
    origin.value = "unknown";
    // A link-only station is listed only for the duration of that visit.
    if (!entry.trial) station.querySelector("option[data-trial]")?.remove();
    remember();
    void load();
  });
  language.addEventListener("click", () => {
    lang = lang === "ja" ? "en" : "ja";
    remember();
  });
  origin.addEventListener("change", render);
  query.addEventListener("input", render);
  renderText();
  root.replaceChildren(main);
  void load();
}
