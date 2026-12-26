// JR East boarding guides, checked 2026-12-19 JST. The rally shows the
// departure face for the ride back. The separate Shinjuku 14 preview stays inbound.
// https://www.jreast.co.jp/estation/stations/866.html
// https://www.jreast.co.jp/estation/stations/108.html
import type { Platform } from "./kit.ts";

export function jyDirection({ station, number }: Pick<Platform, "station" | "number">) {
  if (station === "ikebukuro") return { loop: "内回り", ja: "新宿・渋谷", en: "Shinjuku & Shibuya", previous: "大塚", next: "目白" };
  // Tokyo: track 4 inner loop, track 5 outer loop (JR East timetable headings, checked 2026-12-25 JST).
  // https://timetables.jreast.co.jp/2611/timetable/tt1039/1039120.html
  if (station === "tokyo") return number === 4
    ? { loop: "内回り", ja: "上野・池袋", en: "Ueno & Ikebukuro", previous: "有楽町", next: "神田" }
    : { loop: "外回り", ja: "品川・渋谷", en: "Shinagawa & Shibuya", previous: "神田", next: "有楽町" };
  if (station === "shibuya") return number === 2
    ? { loop: "内回り", ja: "品川・東京", en: "Shinagawa & Tokyo", previous: "原宿", next: "恵比寿" }
    : { loop: "外回り", ja: "新宿・池袋", en: "Shinjuku & Ikebukuro", previous: "恵比寿", next: "原宿" };
  if (number === 15) return { loop: "外回り", ja: "池袋・上野", en: "Ikebukuro & Ueno", previous: "代々木", next: "新大久保" };
  return { loop: "内回り", ja: "渋谷・品川", en: "Shibuya & Shinagawa", previous: "新大久保", next: "代々木" };
}
