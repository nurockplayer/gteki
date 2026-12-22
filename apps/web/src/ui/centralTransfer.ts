// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import type { Lang } from "../i18n.ts";
import type { CentralStop } from "./centralWalk.ts";
import "./centralTransfer.css";

type Label = { ja: string; en: string };
type Match = {
  line: { code: string; signs: readonly Label[]; approaches: readonly CentralStop[] };
  signs: readonly Label[];
  approaches: readonly CentralStop[];
};

// The Marunouchi Line West Gate and Tobu Central Gate 2 are printed on the public
// west part of Central Passage (stations/ikebukuro/docs/tobu-central-printed-tie.md).
// Neither gate opening is located, so each walk stops on the passage at `c_w`.
export const transferSigns = {
  M25: {
    sign: "中央通路西改札", at: "b1:c_w",
    go: { ja: "中央通路西改札方面・中央通路まで", en: "Central Passage only · toward Marunouchi West Gate" },
    gate: { ja: "丸ノ内線 中央通路西改札", en: "Marunouchi Line · Central Passage West Gate" },
    near: { ja: "東武東上線の中央2改札口が並んでいます。", en: "Tobu Central Gate 2 is beside it." },
    ask: { ja: "丸ノ内線の中央通路西改札はどこですか。", en: "Where is the Marunouchi Line Central Passage West Gate?" },
    map: { ja: "東京メトロ公式 構内図", en: "Tokyo Metro station map (official, Japanese)" },
    url: "https://www.tokyometro.jp/station/ikebukuro/yardmap/index_print.html",
  },
  TJ01: {
    sign: "中央2改札口", at: "b1:c_w",
    go: null,
    gate: { ja: "東武東上線 中央2改札口", en: "Tobu Tojo Line · Central Gate 2" },
    near: { ja: "丸ノ内線の中央通路西改札が並んでいます。", en: "The Marunouchi Line West Gate is beside it." },
    ask: { ja: "東武東上線の中央2改札口はどこですか。", en: "Where is Tobu Tojo Line Central Gate 2?" },
    map: { ja: "東武鉄道公式 池袋駅案内", en: "Tobu Ikebukuro station page (official, Japanese)" },
    url: "https://www.tobu.co.jp/railway/guide/station/info/7105.html",
  },
} as const;

type Code = keyof typeof transferSigns;
/** `stop` is the walk's endpoint. The guide's own `at` is only the id it was found by. */
export type CentralTransfer = (typeof transferSigns)[Code] & { code: Code; stop: CentralStop };

/**
 * The passage walk for one train row, or null. M25 takes only the free B1 junction
 * `b1:c_w`, TJ01 only the Central Gate 2 tie already among its approaches. A search that names any other
 * gate gets no walk, and neither row ever receives a platform.
 */
export function centralTransfer(match: Match, junctions: readonly CentralStop[]): CentralTransfer | null {
  const { code, signs, approaches } = match.line;
  if (code !== "M25" && code !== "TJ01") return null;
  const guide = transferSigns[code];
  if (!signs.some(s => s.ja === guide.sign)) return null;
  const source = code === "M25" ? junctions : approaches;
  const stop = source.find(j => j.poiId === guide.at && j.hall === true && !j.exit);
  if (!stop) return null;
  const named = match.signs.length + match.approaches.length > 0;
  if (named && !match.signs.some(s => s.ja === guide.sign) && !match.approaches.some(a => a.poiId === stop.poiId)) return null;
  return { ...guide, code, stop };
}

/** `go` is the picker's own walk button for `guide.stop`. It stays first. */
export function transferCard(guide: CentralTransfer, lang: Lang, go: HTMLButtonElement): HTMLElement {
  const t = (l: Label) => l[lang];
  const el = (tag: string, cls: string, text = "") => {
    const e = document.createElement(tag);
    e.className = cls;
    e.textContent = text;
    return e;
  };
  const ja = (tag: string, cls: string, text: string) => {
    const e = el(tag, cls, text);
    e.lang = "ja";
    return e;
  };
  const card = el("div", "ct");
  card.dataset.transfer = guide.code;
  go.classList.add("ct-go");
  if (guide.go) go.textContent = go.textContent!.replace(guide.stop.label[lang], guide.go[lang]);
  const ends = el("p", "ct-ends", t({
    ja: "案内は改札外の中央通路（西側）で終わります。改札口とホームへは案内しません。",
    en: "Guidance ends outside the gates, in the west part of Central Passage. It does not reach the gate or the platforms.",
  }));
  const sign = el("div", "ct-sign");
  sign.append(el("p", "ct-label", t({ ja: "この改札名を探してください", en: "Then look for this gate name" })),
    ja("p", "ct-name", guide.gate.ja));
  if (lang === "en") sign.append(el("p", "ct-en", guide.gate.en));
  sign.append(el("p", "ct-near", t(guide.near) + t({ ja: "路線名を確かめてください。", en: " Check the line name on the sign." })));
  const staff = el("div", "ct-staff");
  staff.append(el("p", "ct-label", t({ ja: "駅係員に見せる", en: "Show this to staff" })), ja("p", "ct-ask", guide.ask.ja));
  if (lang === "en") staff.append(el("p", "ct-en", guide.ask.en));
  const map = el("a", "ct-map", t(guide.map) + " ↗") as HTMLAnchorElement;
  map.href = guide.url;
  map.target = "_blank";
  map.rel = "noopener noreferrer";
  card.append(go, ends, sign, staff, map);
  return card;
}
