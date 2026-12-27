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
import { printedFloor, tenantCheckedDate } from "./ui/tenantDisplay.ts";

const TEXT = {
  ja: {
    title: "駅の施設・店舗検索", station: "駅", query: "店舗・改札・出口を検索", placeholder: "例：トイレ、中央改札、35番出口",
    open3d: "3Dの駅を開く", other: "English", start: "店名、改札名、出口番号を入力してください。",
    note: "名称と階だけの一覧です。道順は案内しません。", inStore: (store: string) => `${store}内`,
    more: (n: number) => `この施設の他${n}件も一致`, failed: "この駅のデータを読み込めませんでした。", retry: "再読み込み",
  },
  en: {
    title: "Station directory", station: "Station", query: "Search shops, gates and exits", placeholder: "e.g. restroom, central gate, exit 35",
    open3d: "Open the 3D station", other: "日本語", start: "Type a shop, gate or exit number.",
    note: "Names and floors only. This page gives no directions.", inStore: (store: string) => `in ${store}`,
    more: (n: number) => `${n} more match${n === 1 ? "" : "es"} in this place`, failed: "This station's data could not be loaded.", retry: "Reload",
  },
};

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = ""): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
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

function resultRow(bundle: StationBundle, hit: SearchHit, lang: Lang): HTMLLIElement {
  const t = strings(lang);
  const place = poiLabel(bundle, hit.poi, lang, t);
  const row = el("li");
  row.dataset.poi = hit.poi.id;
  const name = el("span", "directory-name", hit.tenant?.name ?? place);
  const facts: string[] = [];
  if (hit.tenant) {
    // The brand's own printed floor, never the store's station floor.
    facts.push(TEXT[lang].inStore(place), printedFloor(hit.tenant.floorLabel, lang, t));
    if (hit.moreTenants) facts.push(TEXT[lang].more(hit.moreTenants));
    const checked = tenantCheckedDate(bundle.tenants, hit.tenant.id);
    if (checked) facts.push(t.tenantAsOf(checked));
  } else {
    facts.push(t.categoryNames[hit.poi.category] ?? hit.poi.category, floorLabel(bundle, hit.poi, lang));
    if (hit.matched && hit.matched !== place) facts.push(`“${hit.matched}”`);
  }
  row.append(name, el("span", "directory-facts", facts.join(" · ")));
  return row;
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
  header.append(title, language);
  const main = el("main", "directory");
  main.append(header, open3d, stationLabel, station, queryLabel, query, note, status, error, results, credits);

  const render = () => {
    const t = TEXT[lang];
    const q = query.value.trim();
    const hits = loaded && q ? loaded.index.search(q, { limit: 30, lang }) : [];
    results.replaceChildren(...hits.map((hit) => resultRow(loaded!.bundle, hit, lang)));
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
    // A link-only station is listed only for the duration of that visit.
    if (!entry.trial) station.querySelector("option[data-trial]")?.remove();
    remember();
    void load();
  });
  language.addEventListener("click", () => {
    lang = lang === "ja" ? "en" : "ja";
    remember();
  });
  query.addEventListener("input", render);
  renderText();
  root.replaceChildren(main);
  void load();
}
