// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import type { StationBundle } from "@gteki/schema";
import type { Lang } from "../i18n.ts";
import { westStops } from "./centralWest.ts";
import { openWestSheet } from "./westSheet.ts";
import { centralJunctions } from "./centralJunctions.ts";
import { centralHalls, centralStart, type CentralStop } from "./centralWalk.ts";
import { ikebukuroTrips } from "./ikebukuroTrips.ts";
import { platformRide } from "./railTravel.ts";
import { findTrains, type TrainMatch } from "./centralTrainFind.ts";
import { centralTransfer, transferCard } from "./centralTransfer.ts";
import { atlasText, atlasZone, canGuideListing, findTenants, foldQuery, namedExitNote, rowTitle, type TenantHit } from "./storeAtlasPanel.ts";
import { arcadeBrowser, arcadeResults, centralArcades, findArcadeShops } from "./centralArcades.ts";
import { centralServices } from "./centralServices.ts";
import "./centralPicker.css";

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text = "") => {
  const e = document.createElement(tag);
  e.className = cls;
  e.textContent = text;
  return e;
};

export async function centralPicker(root: HTMLElement, base: StationBundle, live: StationBundle, lang: Lang,
  current: () => boolean, take: (stop: CentralStop) => boolean, directory: (id: string, hit?: TenantHit) => void,
  tripMeters: (stop: CentralStop) => number | null, origin: CentralStop = centralStart, line?: CentralStop["transfer"], seibuPreview = false) {
  const { lines, stores, exits, isp } = await ikebukuroTrips(base, live);
  if (!current()) return;
  const arcades = centralArcades(base);
  const t = (ja: string, en: string) => lang === "ja" ? ja : en;
  const modal = el("dialog", "central-picker");
  const title = el("h2", "", t("池袋駅", "Ikebukuro"));
  title.id = "central-picker-title";
  modal.setAttribute("aria-labelledby", title.id);
  const top = el("header", "cp-top");
  const close = el("button", "cp-close", "×");
  close.setAttribute("aria-label", t("閉じる", "Close"));
  close.onclick = () => modal.close();
  const facilities = el("button", "cp-facilities", t("設備", "Facilities"));
  top.append(title, facilities, close);
  const tabs = el("div", "cp-tabs"), list = el("div", "cp-list");
  const status = el("p", "cp-status");
  status.setAttribute("role", "status");
  const train = el("button", "", t("電車", "Trains")), shop = el("button", "", t("お店", "Shopping"));
  const exit = el("button", "", t("出口", "Exits"));
  const hall = el("button", "", t("B1 通路", "B1 halls"));
  const passage = el("input", "cp-find cp-passage-find");
  passage.type = "search";
  passage.autocomplete = "off";
  passage.spellcheck = false;
  passage.placeholder = t("通路名・出口番号　例 オレンジ、35", "Passage or exit number · Orange, 35");
  passage.setAttribute("aria-label", passage.placeholder);
  const junctions = centralJunctions(base, live);
  // Hope Center directs arrivals from JR, Tobu and Marunouchi toward
  // 西口. Only the station hall is placed. No tenant inherits this route.
  // https://tobuhopecenter.jp/info/access/ (2026-12-22 JST)
  const hope = arcades.find(a => a.id === "hope");
  const westHall = centralHalls(base, live).find(s => s.poiId === "west-exit-b1");
  const sections = [train, shop, hall, exit];
  tabs.append(...sections);
  const search = el("input", "cp-find");
  search.type = "search";
  search.autocomplete = "off";
  search.spellcheck = false;
  search.placeholder = t("全館・駅の店名やブランドを探す", "Search buildings and station shops");
  search.setAttribute("aria-label", search.placeholder);
  const number = el("input", "cp-find cp-exit-find");
  number.type = "search";
  number.autocomplete = "off";
  number.spellcheck = false;
  number.placeholder = t("出口番号で検索　例 35、20c、C4", "Find an exit · 35, 20c, C4");
  number.setAttribute("aria-label", number.placeholder);
  // Trains: one box for line names, station codes, directions, gate names and platform numbers.
  const rail = el("input", "cp-find");
  rail.type = "search";
  rail.maxLength = 100;
  rail.autocomplete = "off";
  rail.spellcheck = false;
  rail.enterKeyHint = "search";
  rail.placeholder = t("路線・行き先・番線　例 JY13、上野、5", "Line, place or platform · JY13, Ueno, 5");
  rail.setAttribute("aria-label", t("路線名・駅番号・行き先・改札名・番線で電車を探す",
    "Find a train by line, station code, destination, gate name or platform number"));
  const railBox = el("div", "cp-train-find"), railClear = el("button", "cp-clear", "×");
  railClear.type = "button";
  railClear.setAttribute("aria-label", t("検索を消して全路線を表示", "Clear search and show all lines"));
  railBox.append(rail, railClear);
  const count = el("p", "cp-count");
  count.setAttribute("role", "status");
  const home = origin.poiId === centralStart.poiId;
  const fromJR = origin.poiId.startsWith("jr-platform-");
  const start = home ? t("出発　B1 JR 中央2改札外", "From B1 · Outside JR Central 2")
    : t("出発　", "From ") + (fromJR ? origin.label[lang].split(" · ")[0] : origin.label[lang]) +
      (fromJR ? t(" · 要乗車券・参考配置", " · Ticket required · Illustrative") : "");
  modal.append(top, el("p", "cp-sub", start), tabs, count, list, status);
  const distances = new Map<string, number | null>();
  const distance = (to: CentralStop) => {
    if (!distances.has(to.poiId)) distances.set(to.poiId, tripMeters(to));
    return distances.get(to.poiId) ?? null;
  };
  const unavailable = (to: CentralStop) => to.poiId === origin.poiId ? t("現在地", "You are here")
    : t("往復経路なし", "No round trip available");
  const walk = (to: CentralStop, paid = false) => {
    const b = el("button", "cp-go", to.label[lang] + "\u00a0→");
    b.dataset.stop = to.poiId;
    if (paid) b.dataset.ticket = "true";
    if (distance(to) == null) {
      b.disabled = true;
      b.textContent = to.label[lang] + " · " + unavailable(to);
    }
    b.onclick = () => {
      if (!current()) { modal.close(); return; }
      if (take(to)) modal.close();
      else status.textContent = t("現在の条件では案内できません。", "No route with the current settings.");
    };
    return b;
  };
  const row = (name: string, sub: string, code?: string, why = "") => {
    const d = el("details", "cp-row"), label = el("summary", "");
    d.name = "ikb-destination";
    if (code) {
      d.dataset.line = code;
      label.append(el("span", "cp-code", code));
    }
    const title = el("strong", "", name);
    if (why) {
      const box = el("span", "cp-name");
      box.append(title, el("span", "cp-why", why));
      label.append(box, el("small", "", sub));
    } else label.append(title, el("small", "", sub));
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
  const place = (stop: CentralStop) => {
    const meters = distance(stop);
    const item = meters == null ? el("div", "") : walk(stop);
    item.className = "cp-exit cp-hall" + (meters == null ? " cp-unavailable" : "");
    const label = el("span", "", stop.label[lang]);
    label.append(el("small", "", lang === "ja" ? stop.label.en : stop.label.ja));
    if (meters == null) label.append(el("small", "", unavailable(stop)));
    item.replaceChildren(el("strong", "cp-code", "B1"), label);
    if (meters != null) item.append(el("span", "cp-distance", `${meters} m  →`));
    list.append(item);
  };
  const exitCode = (q: string) => foldQuery(q).replace(/^(?:exits?|出口)/u, "").replace(/出口$/u, "").replace(/[番号號]$/u, "");
  const show = (tab: HTMLButtonElement) => {
    for (const button of [...sections, facilities]) button.setAttribute("aria-pressed", String(tab === button));
    const retail = tab === shop;
    list.replaceChildren();
    list.scrollTop = 0;
    status.textContent = "";
    const input = tab === hall ? passage : tab === exit ? number : retail ? search : tab === train ? railBox : null;
    for (const box of [search, number, railBox, passage]) if (box !== input) box.remove();
    if (input && !input.isConnected) tabs.after(input);
    count.textContent = "";
    if (tab === facilities) {
      list.append(centralServices(base, lang));
      return;
    }
    if (tab === hall) {
      const q = foldQuery(passage.value), code = exitCode(q);
      const named = (stop: CentralStop) => [stop.label.en, stop.label.ja].some(name => foldQuery(name).includes(q));
      const halls = centralHalls(base, live).filter(named);
      const paths = junctions.filter(j => j.codes.length === 0 && named(j));
      const exits = junctions.filter(j => j.codes.length && (/^\d/.test(code) ? j.codes.some(c => c.startsWith(code)) : named(j)));
      count.textContent = halls.length + paths.length + exits.length
        ? t("改札外の地下1階で案内が終わります。", "Arrive on B1 · Outside the ticket gates")
        : t("一致する通路がありません。", "No matching B1 destinations");
      if (home && !q) {
        const west = westStops(base, live);
        if (west.length) {
          const explore = el("button", "cp-exit cp-home", t("西口地下を歩く · 13番階段下まで", "Explore B1 west · Exit 13 stair foot"));
          explore.onclick = () => {
            if (!current()) { modal.close(); return; }
            openWestSheet(root, lang, origin, west.map(stop => ({ stop, meters: distance(stop) })), stop => {
              if (!current() || !take(stop)) return false;
              modal.close();
              return true;
            }, explore);
          };
          list.append(explore);
        }
      }
      if (!home && !q) {
        const back = walk(centralStart);
        back.className = "cp-exit cp-home";
        list.append(back);
      }
      for (const stop of [...halls, ...paths]) place(stop);
      if (exits.length) {
        list.append(el("h3", "cp-section", t("出口方面の分岐 · 地上には出ません", "Exit approaches · Stop underground")));
        for (const stop of exits) place(stop);
      }
      return;
    }
    if (tab === exit) {
      const q = exitCode(number.value);
      const rows = exits.filter(e => e.code.toLowerCase().startsWith(q)).map(({ code, stop }) => {
        return { code, stop, meters: stop ? distance(stop) : null };
      });
      const ready = rows.filter(r => r.meters != null);
      count.textContent = rows.length
        ? t(`${rows.length}件中 ${ready.length}件は往復案内できます`, `${ready.length} of ${rows.length} exits with round-trip guidance`)
        : t("一致する出口番号がありません", "No matching exit numbers");
      for (const { code, stop, meters } of [...ready, ...rows.filter(r => r.meters == null)]) {
        const badge = el("strong", "cp-code", code);
        if (stop && meters != null) {
          const button = walk(stop);
          button.className = "cp-exit";
          const label = el("span", "", stop.label[lang]);
          label.append(el("small", "", stop.exit === "foot" ? t("B1 階段下まで", "B1 stair foot only") : t("階段上まで", "Top of stairs")));
          button.replaceChildren(badge, label, el("span", "cp-distance", `${meters} m  →`));
          list.append(button);
        } else {
          const item = el("div", "cp-exit cp-unavailable");
          item.append(badge, el("span", "", stop ? unavailable(stop)
            : t("番号のみ · 位置未確認", "Number only · Location unverified")));
          list.append(item);
        }
      }
      const approach = junctions.find(j => j.codes.includes(q));
      if (approach) {
        list.append(el("h3", "cp-section", t("地下で待ち合わせる", "Meet on B1 instead")));
        place(approach);
      }
      return;
    }
    const query = foldQuery(search.value);
    const showISP = retail && isp && ["ISP", "Ikebukuro Shopping Park", "池袋ショッピングパーク"].some(s => foldQuery(s).includes(query));
    if (showISP) {
      const d = row(t("池袋ショッピングパーク", "Ikebukuro Shopping Park"), "ISP");
      d.append(el("p", "", t("36番階段下まで。メトロ口の位置は未確認です。",
        "To the B1 foot of stair 36. The mall entrance has not been mapped.")), walk(isp));
    }
    const showHope = retail && hope && westHall && hope.terms.some(term => foldQuery(term).includes(query));
    if (showHope) {
      const d = row(hope.name[lang], t("西口方面", "West Exit"));
      d.dataset.approach = "hope";
      d.append(el("p", "", t("西口方面の地下通路まで。店舗入口の位置は未確認です。",
        "Follow 西口 toward the West Exit. Guidance ends in the B1 hall. Shop entrances are unmapped.")),
        walk({ ...westHall, hope: true }));
    }
    if (retail && query) {
      const matches = stores.flatMap(({ atlas, approaches, namedExit }) => findTenants(atlas, search.value).map(hit => ({ atlas, approaches, namedExit, hit })));
      const n = matches.length, unplaced = findArcadeShops(arcades, search.value), u = unplaced.length;
      count.textContent = [
        n ? t(`${n}件 · 掲載階を表示`, `${n} ${n === 1 ? "listing" : "listings"} · Select to see the floor guide`)
          : showISP || showHope ? t("駅構内の道案内", "Station directions") : "",
        u ? t(`駅の店舗一覧 ${u}件（位置未確認）`, `${u} station ${u === 1 ? "listing" : "listings"}, location unverified`) : "",
      ].filter(Boolean).join(" · ") || t("該当する掲載がありません。", "No matching listings in these guides.");
      const guides = el("div", "cp-guides"), others = u ? arcadeResults(unplaced, lang) : null;
      // The guide results can fill several screens, so offer the station listings below them from the top.
      if (others && n > 5) {
        const jump = el("button", "cp-jump", t(`駅の店舗一覧 ${u}件へ ↓`, `Go to ${u} station ${u === 1 ? "listing" : "listings"} ↓`));
        jump.onclick = () => {
          list.scrollTop += others.getBoundingClientRect().top - list.getBoundingClientRect().top;
          others.querySelector("h3")?.focus({ preventScroll: true });
        };
        list.append(jump);
      }
      list.append(guides);
      if (others) list.append(others);
      let shown = 0;
      const more = el("button", "cp-more", t("さらに表示", "Show more"));
      const page = () => {
        const first = shown, end = Math.min(n, first + 20);
        let firstHit: HTMLButtonElement | undefined;
        for (; shown < end; shown++) {
          const { atlas, approaches, namedExit, hit } = matches[shown]!;
          const button = el("button", "cp-hit");
          firstHit ??= button;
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
          const item = el("div", "cp-listing");
          item.append(button);
          if (approaches.length && canGuideListing(atlas, hit)) {
            const directions = el("details", "cp-row cp-directions");
            const summary = el("summary", "", t("駅構内の道案内", "Station directions"));
            summary.setAttribute("aria-label", summary.textContent + " · " + atlasText(hit.tenant, lang) + " · " + floor);
            directions.append(summary, el("p", "", t("出口・改札まで案内します。店舗へは現地の案内をご確認ください。",
              "Guidance ends at the exit or gate. Follow local signs to the shop.")));
            if (namedExit) directions.append(el("p", "", namedExitNote(namedExit.label[lang], lang)));
            for (const a of approaches) directions.append(walk({ ...a, store: { id: atlas.id, name: atlas.name, hit } }));
            item.append(directions);
          }
          guides.append(item);
        }
        if (shown < n) guides.append(more);
        if (first) firstHit?.focus();
      };
      more.onclick = () => { more.remove(); page(); };
      page();
      return;
    }
    if (retail) {
      for (const { name, id, approaches, namedExit, levels } of stores) {
        const d = row(name[lang], levels.length + t("フロア", " floors"));
        d.dataset.store = id;
        const open = el("button", "cp-atlas", t("フロアガイド・館内を見る", "Floor guide & interiors"));
        open.onclick = () => { modal.close(); if (current()) directory(id); };
        d.append(open);
        if (namedExit) d.append(el("p", "", namedExitNote(namedExit.label[lang], lang)));
        d.append(el("p", "", approaches.length
          ? t("案内は出口・改札まで。店舗入口ではありません。", "Guidance ends at the exit or gate. Follow signs to the store.")
          : t("店舗までの経路は未確認です。", "Store access has not been verified.")));
        if (seibuPreview && id === "seibu-ikebukuro") {
          const south = centralHalls(base, live).find(s => s.poiId === "south-passage");
          if (south) {
            const link = walk(south);
            if (!link.disabled) link.textContent = t("南通路へ · 到着後に本館〜別館を体験 →", "South Passage · then preview Seibu Annex →");
            d.append(link);
          }
        }
        for (const a of approaches) d.append(walk({ ...a, store: { name, id } }));
      }
      if (arcades.length) list.append(arcadeBrowser(arcades, lang));
    } else {
      const matches = findTrains(lines, rail.value);
      railClear.hidden = !rail.value;
      const reset = (focus: () => void) => {
        rail.value = "";
        show(train);
        focus();
      };
      railClear.onclick = () => reset(() => rail.focus());
      if (!matches && home) {
        const shinjuku = el("button", "cp-shinjuku", t("新宿までの乗車体験　→", "Ride to Shinjuku · Preview →"));
        shinjuku.onclick = () => {
          rail.value = t("新宿", "Shinjuku");
          show(train);
          const first = list.querySelector<HTMLDetailsElement>('[data-line="JA12"]');
          if (first) { first.open = true; first.querySelector("summary")?.focus(); }
        };
        list.append(shinjuku);
      }
      if (matches) {
        const n = matches.length, faces = matches.reduce((sum, m) => sum + m.faces.length, 0);
        count.textContent = !n ? t("一致する電車がありません。", "No trains match.")
          : t(`${n}路線`, `${n} ${n === 1 ? "line" : "lines"}`) + (faces ? t(` · ${faces}ホームが一致`,
            ` · ${faces} matching ${faces === 1 ? "platform" : "platforms"}`) : t("が一致", n === 1 ? " matches" : " match"));
      }
      if (matches && !matches.length) {
        const help = el("div", "cp-none");
        help.append(el("p", "", t("路線名、駅番号、行き先、改札名、番線の数字で探せます。例：",
          "Try a line name, a station code, a destination, a gate name or a platform number. For example:")));
        const tries = el("div", "cp-tries");
        for (const [ja, en] of [["JY13", "JY13"], ["新宿", "Shinjuku"], ["丸ノ内線", "Marunouchi"], ["5番線", "Platform 5"]] as const) {
          const again = el("button", "cp-try", t(ja, en));
          again.onclick = () => {
            rail.value = t(ja, en);
            show(train);
            list.querySelector<HTMLElement>("summary")?.focus();
          };
          tries.append(again);
        }
        const all = el("button", "cp-all", t(`検索を消して全${lines.length}路線を表示`, `Clear search · show all ${lines.length} lines`));
        all.onclick = () => reset(() => list.querySelector<HTMLElement>("summary")?.focus());
        help.append(tries, all);
        list.append(help);
        return;
      }
      const shown: TrainMatch[] = matches ?? lines.map(line => ({ line, whole: true, faces: [], signs: [], approaches: [] }));
      for (const m of shown) {
        const { code, name, faces, signs } = m.line;
        // An unlocated gate sign must not offer a walk toward a different gate.
        // M25 and TJ01 put their one passage walk first, in the transfer guide, and nowhere else.
        const guide = centralTransfer(m, junctions);
        const approaches = code === "TJ01" || code === "M25" ? []
          : m.signs.length || m.approaches.length ? m.approaches : m.line.approaches;
        const paid = faces.some(f => f.poiId);
        // Say what matched when it was not the line itself, in both languages for a gate sign.
        const part = m.faces.length ? m.faces : m.whole ? [] : [...m.signs, ...m.approaches];
        const why = part.slice(0, 2).map(p => "label" in p ? p.label[lang] : lang === "en" && p.en ? p.ja + " " + p.en : p.ja)
          .join(" / ") + (part.length > 2 ? ` +${part.length - 2}` : "");
        const d = row(name[lang], paid ? t("改札内", "Ticketed") : t("案内図", "Guide"), code, why);
        if (matches?.length === 1) d.open = true;
        if (guide) d.append(transferCard(guide, lang, walk({ ...guide.stop, transfer: guide.code })));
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
        const some = m.faces.length > 0 && m.faces.length < faces.length;
        for (const f of some ? m.faces : faces) {
          if (!f.poiId) { d.append(el("div", "cp-face", f.label[lang])); continue; }
          const button = walk({ poiId: f.poiId, label: f.label }, true);
          d.append(button);
          if (!button.disabled && platformRide(f.poiId))
            button.append(el("small", "cp-ride", t("到着後に新宿まで乗車体験", "Ride to Shinjuku after the walk")));
        }
        if (some) d.append(el("p", "cp-narrowed", t(`一致する${m.faces.length}ホームのみ表示（全${faces.length}ホーム）。検索を消すとすべて表示します。`,
          `Showing ${m.faces.length} of ${faces.length} platforms. Clear the search to see them all.`)));
        if (approaches.length) d.append(el("p", "", t("改札外の経路", "Outside the gates")));
        for (const a of approaches) d.append(walk(a));
        if (signs.length) {
          const group = el("ul", "cp-signs");
          d.append(el("p", "", t("改札名の照合用 · 経路未確認", "Match the gate signs · No route verified")), group);
          for (const sign of signs) {
            const item = el("li", m.signs.includes(sign) ? "cp-match" : ""), ja = el("span", "", sign.ja);
            ja.lang = "ja";
            item.append(ja);
            if (lang === "en" && sign.en) item.append(el("small", "", sign.en));
            group.append(item);
          }
        }
      }
    }
  };
  for (const button of [...sections, facilities]) button.onclick = () => show(button);
  for (const [box, tab] of [[search, shop], [number, exit], [passage, hall], [rail, train]] as const) {
    box.oninput = () => { if (box.isConnected) show(tab); };
    box.onkeydown = e => {
      // Enter moves to the first result, which also puts a phone keyboard away.
      if ((box === passage || box === rail) && e.key === "Enter" && !e.isComposing) {
        e.preventDefault();
        list.querySelector<HTMLElement>(box === rail ? "summary, .cp-try" : "button.cp-hall")?.focus();
      }
      if (e.key === "Escape" && box.value && !e.isComposing) {
        e.preventDefault();
        box.value = "";
        show(tab);
      }
    };
  }
  if (line) rail.value = line;
  show(fromJR ? exit : train);
  modal.addEventListener("keydown", e => e.stopPropagation());
  modal.onclose = () => modal.remove();
  root.append(modal);
  modal.showModal();
}
