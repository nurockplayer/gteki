import type { Lang } from "../i18n.ts";

/** What to do on leaving the platform, then which signs to check. Never a route: nothing here is a mapped passage. */
export interface FirstDirection { title: string; first: string; next: string; limit: string }

export const OEDO_PLATFORM = "poi:platform:oedo";

/** Up from the platform to the Keio New Line gates, the start shared by everywhere outside them except Exit A1. */
export const KEIO_NEW_LINE: Record<Lang, string> = {
  ja: "「京王新線・都営新宿線」の表示に従い、ホームからB4の連絡階へ。続いてB1の「京王新線口」へ進みます。",
  en: "Follow 京王新線・都営新宿線 (Keio New Line / Toei Shinjuku Line) signs up from the platform to the B4 transfer level, then to the Keio New Line Gate (京王新線口) on B1.",
};

/**
 * Keyed by exact id, so similar places get nothing. Checked 2026-12-27 JST against the operators' own pages:
 * https://www.kotsu.metro.tokyo.jp/subway/kanren/inspection/pdf/inspection202606_04.pdf#page=2 (E27 lift stops)
 * https://www.keio.co.jp/train/station/station_map/pdf/ko01_newline_shinjuku_floor_map.pdf (B4, B1 and gate signs)
 * https://www.kotsu.metro.tokyo.jp/other/kanren/stores/shinjuku.html (lockers and ATM)
 * https://media.jreast.co.jp/articles/5644 and https://www.jreast.co.jp/estation/stations/866.html (JR South Gate, platform 14)
 * https://www.tokyometro.jp/station/shinjuku/index.html (B12b)
 */
const DIRECTIONS: Record<string, Record<Lang, readonly [first: string, next: string]>> = {
  "toei-sjk-locker-a1": {
    ja: ["ホームから「A1」「マインズタワー口」の改札方面の表示に従って上へ。改札は出ません。", "改札内で駅務室を探し、その横のロッカー表示を確認。施設案内はB2、エレベーターの改札階はB3と表記され、階の対応は未確認です。"],
    en: ["Follow signs up from the platform towards the A1 / Maynds Tower (マインズタワー口) gates. Stay inside the gates.", "Find the station office inside the gates, then look for the locker sign beside it. The facility list says B2 and the lift says B3 for the gates. How they match is unconfirmed."],
  },
  "toei-sjk-atm-exit4": {
    ja: [KEIO_NEW_LINE.ja, "改札を出て「4出口」の表示へ。ATMはB1の改札外、4出口付近です。みずほ銀行の表示を確認し、地上には出ません。A4出口とは別です。"],
    en: [KEIO_NEW_LINE.en, "Leave through the gates and follow signs for Exit 4, not A4. The ATM is on B1, outside the gates near Exit 4. Look for the Mizuho sign before going up to the street."],
  },
  "poi:jreast-gate:7": {
    ja: [KEIO_NEW_LINE.ja, "改札を出て「南口方面・JR線」の表示に従って上へ。2FのJR「南改札」の外で待ち合わせます。新南改札・ミライナタワー改札とは別です。"],
    en: [KEIO_NEW_LINE.en, "Leave through the gates and follow 南口方面・JR線 (South Exit / JR Lines) signs up. Meet outside JR South Gate (南改札) on 2F, not the New South or Miraina Tower gates."],
  },
  "poi:jreast-platform:14": {
    ja: [KEIO_NEW_LINE.ja, "改札を出て「南口方面・JR線」の表示に従って上へ。JR南改札に入り、山手線「14番線」渋谷・品川方面の表示を確認。15番線は池袋方面です。"],
    en: [KEIO_NEW_LINE.en, "Leave through the gates and follow 南口方面・JR線 (South Exit / JR Lines) signs up. Enter JR South Gate, then look for Yamanote Line platform 14 towards Shibuya and Shinagawa. Platform 15 goes towards Ikebukuro."],
  },
  "poi:tokyometro-exit:b12b": {
    ja: [KEIO_NEW_LINE.ja, "改札を出て、京王モールの丸ノ内線方面の表示へ。続いて東京メトロの出口番号「B12b」を確認。B12bまでの通路のつながりは未確認です。B12aとは別です。"],
    en: [KEIO_NEW_LINE.en, "Leave through the gates and follow signs through Keio Mall towards the Marunouchi Line. Then look for Tokyo Metro exit number B12b, not B12a. The passages to B12b are not confirmed."],
  },
};

const FRAME: Record<Lang, { title: string; limit: string }> = {
  ja: { title: "最初の案内（道順は未確認）", limit: "目的地までの確認済みの道順はありません。段差の有無も未確認です。現地の表示をご確認ください。" },
  en: { title: "First directions only", limit: "No verified turn-by-turn route is available. Step-free access is unconfirmed. Follow signs on site." },
};

export function firstDirection(station: string | undefined, originId: string | undefined, destinationId: string | undefined, lang: Lang): FirstDirection | null {
  if (station !== "shinjuku" || originId !== OEDO_PLATFORM || !destinationId || !Object.hasOwn(DIRECTIONS, destinationId)) return null;
  const [first, next] = DIRECTIONS[destinationId]![lang];
  return { ...FRAME[lang], first, next };
}
