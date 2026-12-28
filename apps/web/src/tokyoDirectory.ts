import type { SearchHit } from "@gteki/search";
import type { Lang } from "./i18n.ts";

// Mall access, checked 2026-12-28 JST. These signs are not computed routes or nearest gates.
// Tenant IDs end in a directory row number, so match the parent, printed shop and floor together.
export function tokyoAccess(hit: SearchHit, origin: string, lang: Lang) {
  const west = hit.poi.id === "shop-tyo-kitte-marunouchi";
  if (!west && hit.poi.id !== "shop-tyo-tokyo-ichibangai") return null;
  if (hit.tenant?.name !== "スターバックス" || hit.tenant.floorLabel !== "1F") return null;

  const t = (ja: string, en: string) => lang === "ja" ? ja : en;
  const gate = west ? "丸の内南口" : "八重洲北口";
  const mall = west ? "KITTE 丸の内" : "東京ギフトパレット";
  const office = "https://marunouchi.jp-kitte.jp";
  const avenue = "https://www.tokyoeki-1bangai.co.jp";
  let label = t("施設の目印", "Landmark outside JR gates");
  let sign = gate + "方面";
  let advice = t("今いる場所を選んでください。乗り換えの方は改札を出る前にご確認ください。",
    "Choose your starting point. If changing trains, check before leaving the paid area.");
  if (origin === "jr" || (origin === "train" && !west)) {
    label = origin === "jr" ? t("施設案内の改札", "JR gate for this mall") : t("新幹線の改札", "Shinkansen exit gate");
    sign = origin === "jr" ? gate : "新幹線八重洲北口";
    advice = west
      ? t("丸の内南口を出て KITTE 丸の内へ。丸の内地下南口とは別です。",
        "Use Marunouchi South Gate for KITTE. The underground south gate is different.")
      : t("この改札を出てすぐの東京ギフトパレットへ。",
        "Look for Tokyo Gift Palette just outside this Yaesu North gate.");
  } else if (origin === "train") {
    advice = t("丸の内南口は在来線の改札です。新幹線からの行き方は駅係員にご確認ください。",
      "Marunouchi South is a local-line gate. Ask staff which Shinkansen exit to use.");
  } else if (origin === "metro" && west) {
    label = t("地下道で直結", "Direct underground access");
    sign = "KITTE・JPタワー";
    advice = t("丸ノ内線東京駅から地下道で KITTE へ。JR の改札を通る必要はありません。",
      "Use the underground connection from Tokyo Metro to KITTE. Stay outside the JR gates.");
  } else if (origin === "metro") {
    label = t("JR 改札外・B1", "Outside JR gates · B1");
    sign = "北地下自由通路";
    advice = t("B1の丸の内地下北口付近から北地下自由通路で八重洲側へ。いちばんプラザ前のH階段かエスカレーターで1Fへ。",
      "On B1, follow 北地下自由通路 near 丸の内地下北口 toward Yaesu. Take stairs H or the escalator by いちばんプラザ up to 1F.");
  } else if (origin === "outside") {
    label = t("JR 改札外の目印", "Stay outside JR gates");
    advice = west
      ? t("JR の改札を通らず、丸の内南口方面から KITTE 丸の内へ。",
        "Look for KITTE near Marunouchi South. Stay outside the JR gates.")
      : t("丸の内側の1Fからは、丸の内北口の北自由通路で八重洲側へ。JR 改札の外です。",
        "From the Marunouchi side on 1F, take 北自由通路 by Marunouchi North to Yaesu without entering JR.");
  }
  return {
    side: west ? "west" as const : "east" as const,
    area: west ? t("丸の内側", "Marunouchi") : t("八重洲側", "Yaesu"),
    venue: west ? t("KITTE 丸の内", "KITTE Marunouchi") : t("東京駅一番街 · 東京ギフトパレット", "First Avenue Tokyo Station · Tokyo Gift Palette"),
    sign, label, advice,
    detail: west
      ? t("館内の1Fでスターバックスをお探しください。", "Look for Starbucks on 1F inside KITTE.")
      : t("1Fはテイクアウト専用カウンターです。客席は2Fにあります。", "The 1F counter is takeaway only. Seating is on 2F."),
    accessUrl: west ? office + (origin === "metro" ? "/guide/access.jsp" : "/guide/") : avenue + "/tokyogiftpalette/index.html",
    shopUrl: west ? office + "/shop/floor/floor-1f.jsp" : avenue + "/shop/detail/index_cd-000162.html",
    question: `すみません。${mall}のスターバックスへは、どう行けばいいですか？`
      + (origin === "train" ? "乗り換えの予定です。このきっぷで一度改札を出て、また入れますか？" : ""),
  };
}
