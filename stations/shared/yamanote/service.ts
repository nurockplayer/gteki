// JR East boarding guides, checked 2026-12-19 JST. The rally shows the
// departure face for the ride back. The separate Shinjuku 14 preview stays inbound.
// https://www.jreast.co.jp/estation/stations/866.html
// https://www.jreast.co.jp/estation/stations/108.html
import type { Platform } from "./kit.ts";

export function jyDirection({ station, number }: Pick<Platform, "station" | "number">) {
  if (station === "ikebukuro") return { loop: "内回り", ja: "新宿・渋谷", en: "Shinjuku & Shibuya", previous: "大塚", next: "目白" };
  if (number === 15) return { loop: "外回り", ja: "池袋・上野", en: "Ikebukuro & Ueno", previous: "代々木", next: "新大久保" };
  return { loop: "内回り", ja: "渋谷・品川", en: "Shibuya & Shinagawa", previous: "新大久保", next: "代々木" };
}
