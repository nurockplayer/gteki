import type { Poi, StationBundle } from "@gteki/schema";
import { strings, type Lang } from "../i18n.ts";
import { poiLabel } from "./labels.ts";
import { railStationName } from "./railTravel.ts";
import { STATION_WALKS, type StationWalk, type WalkBook } from "./stationWalks.ts";
import "./walkJournal.css";

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text = "") => {
  const node = document.createElement(tag);
  node.className = cls;
  node.textContent = text;
  return node;
};

export function journalLabel(lang: Lang, book: WalkBook) {
  return `${lang === "ja" ? "ねこさんぽ" : "Cat walks"} · ${book.completed.size}/${STATION_WALKS.length}`;
}

function walkTicket(walk: StationWalk, lang: Lang, done: boolean, action: string) {
  const card = el("button", "walk-ticket");
  card.dataset.station = walk.station;
  const stub = el("span", "walk-stub", walk.id);
  const info = el("span", "walk-info");
  info.append(el("strong", "", walk.title[lang]), el("span", "", walk.route[lang]));
  if (done) info.append(el("em", "", walk.memory[lang]));
  card.append(stub, info, el("span", "walk-action", action));
  return card;
}

/** Share the instruction card's footprint and update only when its cue changes. */
export function walkMilestone(walk: StationWalk, lang: Lang, book: WalkBook, step: number, steps: number, arrived: boolean, open: () => void) {
  if (arrived) {
    const reward = walkTicket(walk, lang, true, `✓ ${journalLabel(lang, book)} ›`);
    reward.classList.add("walk-reward");
    reward.onclick = open;
    return reward;
  }
  const progress = el("progress", "walk-progress");
  progress.max = steps;
  progress.value = step;
  progress.title = `${walk.title[lang]} · ${step}/${steps}`;
  progress.setAttribute("aria-label", progress.title);
  return progress;
}

interface JournalOptions {
  lang: Lang;
  book: WalkBook;
  station: string;
  bundle: StationBundle;
  destination: Poi | null;
  controls: boolean;
  onClose(): void;
  onWalk(walk: StationWalk): void;
  onPlace(poi: Poi): void;
}

export function openWalkJournal(root: HTMLElement, options: JournalOptions) {
  const { lang, book, station, bundle, destination } = options;
  const ja = lang === "ja";
  const t = strings(lang);
  const dialog = el("dialog", "walk-journal");
  const heading = el("header", "journal-heading");
  const title = el("h2", "", ja ? "ねこの旅ノート" : "Cat’s travel journal");
  title.id = "journal-title";
  dialog.setAttribute("aria-labelledby", title.id);
  const close = el("button", "journal-close", "×");
  close.setAttribute("aria-label", t.close);
  close.onclick = () => dialog.close();
  heading.append(title, close);
  const tabs = el("div", "journal-tabs");
  const pages = el("div", "journal-pages");
  const status = el("small", "journal-status");
  const storageStatus = () => {
    status.textContent = book.sessionOnly ? (ja ? "保存できないため、このページでのみ記録します。" : "Storage unavailable. Progress lasts for this session.") : "";
  };
  storageStatus();
  dialog.append(heading, tabs, pages, status);
  dialog.onkeydown = e => e.stopPropagation();
  dialog.onclose = () => { dialog.remove(); options.onClose(); };

  function walks() {
    const allDone = STATION_WALKS.every(w => book.completed.has(w.id));
    pages.append(el("p", "journal-intro", allDone
      ? ja ? "全コース達成！ 東京の駅ねこ名人だにゃ。" : "All four tickets! You’re a Tokyo station cat."
      : ja ? "コースを選んで出発。到着したら思い出の切符をもらおう。" : "Choose a walk. Reach the last stop to collect a souvenir ticket."));
    const order = station === "ikebukuro" ? ["ikebukuro", "shinjuku"] as const : ["shinjuku", "ikebukuro"] as const;
    for (const key of order) {
      const routes = STATION_WALKS.filter(w => w.station === key);
      const count = routes.filter(w => book.completed.has(w.id)).length;
      const group = el("section", "journal-station");
      group.dataset.station = key;
      const label = el("h3", "", railStationName(key, lang));
      label.append(el("span", "", `${count}/${routes.length} · ${100 * count / routes.length}%`));
      group.append(label);
      for (const walk of routes) {
        const done = book.completed.has(walk.id);
        const card = walkTicket(walk, lang, done, done ? (ja ? "✓ もう一度" : "✓ Replay") : (ja ? "出発 ›" : "Start ›"));
        card.dataset.walk = walk.id;
        card.onclick = () => { dialog.close(); options.onWalk(walk); };
        group.append(card);
      }
      pages.append(group);
    }
  }

  function places() {
    pages.append(el("p", "journal-intro", ja ? "この駅の案内で着いた場所と、選択中の目的地。★で保存、名前を押すと目的地に設定します。" : "Guide stops and your current destination at this station. Star a place to keep it, or tap its name to route there."));
    const pois = bundle.pois.filter(p => p === destination || book.pinned(station, p.id) || book.visited(station, p.id));
    pois.sort((a, b) => Number(book.pinned(station, b.id)) - Number(book.pinned(station, a.id)));
    if (!pois.length) pages.append(el("p", "", ja ? "行き先を検索してみよう。" : "Search for a destination to get started."));
    for (const poi of pois) {
      const name = poiLabel(bundle, poi, lang, t);
      const row = el("div", "journal-stop");
      const place = el("button", "", name);
      if (book.visited(station, poi.id)) place.append(el("small", "", ja ? " ✓ 到着" : " ✓ Reached"));
      place.onclick = () => { dialog.close(); options.onPlace(poi); };
      const pin = el("button", "journal-pin");
      pin.setAttribute("aria-label", `${ja ? "保存" : "Save"} · ${name}`);
      const sync = () => {
        const saved = book.pinned(station, poi.id);
        pin.textContent = saved ? "★" : "☆";
        pin.setAttribute("aria-pressed", String(saved));
      };
      pin.onclick = () => { book.pin(station, poi.id); sync(); storageStatus(); };
      sync();
      row.append(place, pin);
      pages.append(row);
    }
  }

  function controls() {
    const list = el("dl", "journal-keys");
    for (const [key, text] of [
      [ja ? "タッチ" : "Touch", t.touchHint], ["WASD", t.controlsHint],
      ["E", ja ? "近くのものを調べる" : "Interact nearby"], ["/", t.searchEntry],
      ["[  ]", ja ? "前の案内・次の案内" : "Previous / next guide step"],
      ["J", title.textContent!], ["?", ja ? "操作方法" : "Controls"], ["Esc", t.close],
    ] as const) list.append(el("dt", "", key), el("dd", "", text));
    pages.append(list);
  }

  for (const [id, label, render] of [
    ["walks", journalLabel(lang, book), walks],
    ["places", ja ? "行き先" : "Places", places],
    ["controls", ja ? "操作方法" : "Controls", controls],
  ] as const) {
    const tab = el("button", `journal-${id}`, label);
    tab.onclick = () => {
      for (const item of tabs.children) item.setAttribute("aria-pressed", String(item === tab));
      pages.replaceChildren();
      render();
    };
    tabs.append(tab);
  }
  tabs.querySelector<HTMLButtonElement>(options.controls ? ".journal-controls" : ".journal-walks")!.click();
  root.append(dialog);
  dialog.showModal();
}
