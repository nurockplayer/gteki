import type { AtlasStore } from "../explorer/storeAtlas.ts";

export type SeibuWing = "annex" | "books";
export const annexGuide = "https://www.sogo-seibu.jp/ikebukuro/floor-guide/annex-bookstore";
export const bookNotice = "https://ikebukuro.books-sanseido.co.jp/news/7510";

// These are separate previews. Never match a main building plate by floor number.
const levels = {
  annex: ["B2", "B1", "1F", "2F", "3F", "4F", "5F", "6F", "8F", "9F", "RF"],
  books: ["B1", "1F"],
};
export function seibuLevels(store: AtlasStore, wing: SeibuWing) {
  if (store.id !== "seibu-ikebukuro") return [];
  const rows = store.directoryFloors?.filter(f => f.source === annexGuide && /^別館/u.test(f.label.ja)) ?? [];
  return levels[wing].flatMap(level => {
    const matches = rows.filter(f => f.level === level);
    return matches.length === 1 ? matches : [];
  });
}

export function wingCaption(wing: SeibuWing, level: string, lang: "ja" | "en") {
  const ja = lang === "ja";
  if (wing === "books") return ja ? "2026年10月4日閉鎖 · 当時のイメージ" : "Archive · closed 4 Oct 2026 · illustration";
  const labels: Record<string, [string, string]> = {
    B1: ["三省堂書店 2026年12月31日営業終了", "Sanseido · final day 31 Dec 2026"],
    "1F": ["無印良品・衣料品", "MUJI · Apparel"],
    "2F": ["無印良品・生活雑貨", "MUJI · Homeware"],
    "8F": ["コミュニティ・カレッジ", "Community College"],
    "9F": ["テニス受付", "Tennis reception"],
    RF: ["屋上テニスコート", "Rooftop courts"],
  };
  const label = labels[level] ?? ["駐車場", "Parking"];
  return ja ? label[0] + " · イメージ" : label[1] + " · illustration";
}
