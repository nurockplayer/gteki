import type { Lang } from "../i18n.ts";
import { KEIO_NEW_LINE, OEDO_PLATFORM } from "./firstDirection.ts";

/** Everything the card for a destination at another station says. Never a route: no journey between stations is mapped. */
export interface OnwardTrip { title: string; from: string; to: string; fareConflict: string | null; steps: readonly string[]; limit: string }

/**
 * The JR part of the way to Ikebukuro, after the Keio New Line gates. Checked 2026-12-27 JST against the operators' own pages:
 * https://media.jreast.co.jp/articles/5644 (JR South Gate) and https://www.jreast.co.jp/estation/stations/866.html (platform 15)
 */
const TO_IKEBUKURO: Record<Lang, readonly string[]> = {
  ja: [KEIO_NEW_LINE.ja,
    "改札を出て「南口方面・JR線」の表示に従って上へ。JR南改札に入り、山手線外回り「15番線」池袋・上野方面の表示を確認します。",
    "池袋で降ります。"],
  en: [KEIO_NEW_LINE.en,
    "Leave through the gates and follow 南口方面・JR線 (South Exit / JR Lines) signs up. Enter JR South Gate, then look for the Yamanote Line (outer loop) on platform 15 towards Ikebukuro and Ueno.",
    "Get off at Ikebukuro."],
};

export function onwardTrip(
  from: { station: string; stationName: string; originId: string | null; name: string },
  to: { station: string; stationName: string; name: string },
  lang: Lang,
  /** Why the fare option refuses this departure: said instead of the signs. */
  fareConflict: string | null,
): OnwardTrip {
  const signed = !fareConflict && from.station === "shinjuku" && from.originId === OEDO_PLATFORM && to.station === "ikebukuro";
  const ja = lang === "ja";
  return {
    title: ja ? `目的地は${to.stationName}側です` : `Your destination is at ${to.stationName}`,
    from: ja ? `出発：${from.name}（${from.stationName}）` : `From: ${from.name} (${from.stationName})`,
    to: ja ? `目的地：${to.name}（${to.stationName}）` : `To: ${to.name} (${to.stationName})`,
    fareConflict,
    steps: signed ? TO_IKEBUKURO[lang] : [],
    limit: signed
      ? ja ? `現地の表示による案内で、確認済みの道順ではありません。案内は${to.stationName}で降りるところまでです。段差の有無と運行状況は未確認です。`
        : `These are signs to follow, not a verified route. They end when you get off at ${to.stationName}. Step-free access and train service are unconfirmed.`
      : ja ? `${from.stationName}から${to.stationName}までの確認済みの道順はありません。`
        : `No verified route from ${from.stationName} to ${to.stationName} is available.`,
  };
}
