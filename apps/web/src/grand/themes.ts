// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import type { Finish } from "./kit.ts";
/** Colours are this project's own reading of each store's mood; names are plain text, no logos. */
export interface Theme { ja: string; en: string; short: string; brand: string; paper: string; ink: number; stone: number; metal: number; floor: [Finish, number, number]; wall: number; wood: number; accent: number; carpet: number }
const t = (ja: string, en: string, short: string, brand: string, paper: string, ink: number, stone: number, metal: number, floor: [Finish, number, number], wall: number, wood: number, accent: number, carpet: number): Theme => ({ ja, en, short, brand, paper, ink, stone, metal, floor, wall, wood, accent, carpet });
export const THEMES: Record<string, Theme> = {
  "isetan-shinjuku-main": t("伊勢丹新宿店 本館", "ISETAN SHINJUKU", "伊勢丹", "#1d2b24", "#f3eee0", 0x26332c, 0x8d7a5b, 0xb08d4c, ["marble", 0xe9e2d3, 0.12], 0xf0eadd, 0x7a5638, 0x9c2f36, 0x6b2f33),
  "isetan-shinjuku-mens": t("伊勢丹新宿店 メンズ館", "ISETAN MEN'S", "伊勢丹メンズ", "#f0e6d2", "#1c1d1f", 0x17181a, 0x2f2b28, 0x9b7b4b, ["marble", 0x57534e, 0.14], 0x4a453f, 0x4c3423, 0xb08a4e, 0x2d2f36),
  "odakyu-shinjuku": t("小田急百貨店 新宿店", "ODAKYU SHINJUKU", "小田急", "#0b5cab", "#f7f8f6", 0xe9ebea, 0x9a9d9e, 0xa9afb3, ["tile", 0xdcdad2, 0.22], 0xf3f3ef, 0xb08d68, 0x1b66b3, 0x51627a),
  "keio-shinjuku": t("京王百貨店 新宿店", "KEIO SHINJUKU", "京王百貨店", "#c4006a", "#fbf9f6", 0xf2efe9, 0xc3bcb0, 0xa7a196, ["marble", 0xefe8dc, 0.18], 0xf7f2ea, 0xb48a5f, 0xc22a72, 0x7d6a72),
  "takashimaya-shinjuku": t("新宿髙島屋", "SHINJUKU TAKASHIMAYA", "髙島屋", "#8e1420", "#f5efe4", 0x5b1a20, 0xb59d86, 0xb7965a, ["marble", 0xeadcc6, 0.1], 0xf4ebdc, 0x8f5f3b, 0xa5283a, 0x7a3a3c),
  "takashimaya-shinjuku-south": t("タカシマヤ タイムズスクエア 南館", "TIMES SQUARE SOUTH", "南館", "#8e1420", "#f5efe4", 0x5b1a20, 0xb59d86, 0xb7965a, ["wood", 0xc39a6b, 0.4], 0xf2efe8, 0xa87a4e, 0xa5283a, 0x6d6258),
  "shinjuku-marui-main": t("新宿マルイ 本館", "SHINJUKU MARUI", "マルイ本館", "#d6001c", "#ffffff", 0xf3f3f1, 0xc9cac8, 0xb7bcbe, ["tile", 0xe9e8e3, 0.16], 0xf6f6f3, 0xc7a988, 0xd8232f, 0x8a8f94),
  "shinjuku-marui-annex": t("新宿マルイ アネックス", "MARUI ANNEX", "マルイアネックス", "#ffffff", "#d6001c", 0x2b2d31, 0x57585c, 0x92979a, ["tile", 0x9da0a2, 0.2], 0xe6e6e8, 0x7c7f86, 0xf0b81a, 0x46407a),
  "shinjuku-marui-men": t("新宿マルイ メン", "MARUI MEN", "マルイメン", "#ffffff", "#17181b", 0x17181b, 0x3b3c40, 0x8b9094, ["wood", 0x7d6a58, 0.38], 0x5a5b5e, 0x4a3a2e, 0xd6001c, 0x303238),
  "lumine-1-shinjuku": t("ルミネ新宿 ルミネ1", "LUMINE 1", "ルミネ1", "#1a1a1a", "#fdfbf5", 0xf7f4ea, 0xd2cdc0, 0xc2b27e, ["wood", 0xcaa679, 0.34], 0xf8f5ee, 0xb98f62, 0xe08a7a, 0xb8a79a),
  "lumine-2-shinjuku": t("ルミネ新宿 ルミネ2", "LUMINE 2", "ルミネ2", "#1a1a1a", "#fdfbf5", 0xf7f4ea, 0xd2cdc0, 0xc2b27e, ["tile", 0xe6dfd2, 0.18], 0xf8f5ee, 0xc09a6e, 0x6fa39a, 0xa7a79a),
  "lumine-est-shinjuku": t("ルミネエスト新宿", "LUMINE EST", "ルミネエスト", "#ffffff", "#e4487f", 0xe4487f, 0x7c5248, 0xc9b27c, ["tile", 0xf0e4e4, 0.18], 0xfaf1f0, 0xd3a689, 0xe4487f, 0xc78a9d),
  "newoman-shinjuku": t("ニュウマン新宿", "NEWoMan SHINJUKU", "ニュウマン", "#f4f1ea", "#2f3b3c", 0x2f3b3c, 0x6f7c7f, 0xa98f62, ["marble", 0xcfcac0, 0.15], 0xeae5da, 0x9a7a58, 0x55756f, 0x5d6b68),
};
