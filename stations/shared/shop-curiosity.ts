// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

const THOUGHTS = {
  bakery: { ja: "焼き立てパンの匂いだにゃ…", en: "Smells like fresh bread…" },
  ramen: { ja: "あったかい出汁の香り！", en: "Warm savory broth ahead!" },
  sweets: { ja: "甘いおやつ見つけた♪", en: "Sweet treats spotted♪" },
  cafe: { ja: "コーヒーの香り。ひと休みするにゃ？", en: "Coffee smells. Catnap time?" },
  bookstore: { ja: "本の山で丸くなりたいにゃ。", en: "A pile of books to curl up on." },
  convenience: { ja: "おやつ、まだあるかにゃ？", en: "Any late-night snacks for me?" },
  fashion: { ja: "ひげに似合うリボン、あるかにゃ？", en: "Any ribbons that match my whiskers?" },
  general: { ja: "このお店、のぞいてみたいにゃ。", en: "I want to peek inside." },
} as const;

const CATEGORY_PATTERNS = [
  ["ramen", /ラーメン|らーめん|拉麺|中華そば|\bramen\b/iu],
  ["bakery", /パン屋|食パン|ベーカリー|\b(?:bakery|bread|boulangerie)\b/iu],
  ["sweets", /お菓子|洋菓子|和菓子|製菓|スイーツ|ケーキ|ドーナツ|チョコレート|\b(?:sweets?|desserts?|cakes?|donuts?|doughnuts?|chocolate|patisserie|pâtisserie)\b/iu],
  ["bookstore", /書店|書房|本屋|\b(?:book\s?store|book\s?shop|books)\b/iu],
  ["cafe", /カフェ|珈琲|コーヒー|喫茶|スターバックス|\b(?:caf[eé]|coffee|starbucks)(?!\p{L})/iu],
  ["convenience", /コンビニ|ファミリーマート|セブン[‐・-]?イレブン|ローソン|\b(?:convenience|familymart|7-eleven|lawson)\b/iu],
  ["fashion", /百貨店|デパート|西武池袋|伊勢丹|髙島屋|高島屋|京王|小田急|ルミネ|パルコ|ファッション|[紳婦]人服|\b(?:department store|depato|fashion|apparel|clothing|parco|lumine)\b/iu],
] as const;

export function classifyShop(name: string, category: string): keyof typeof THOUGHTS {
  const text = `${name} ${category}`.normalize("NFKC");
  return CATEGORY_PATTERNS.find(([, pattern]) => pattern.test(text))?.[0] ?? "general";
}

export function shopThought(category: keyof typeof THOUGHTS): { readonly ja: string; readonly en: string } {
  return THOUGHTS[category];
}

interface Position {
  x: number;
  y: number;
  z: number | null;
}

export interface ShopCuriosityPoi {
  id: string;
  category: string;
  position: Position | null;
}

const TRIGGER_M = 4.5;
const CLEAR_M = 6;
const COOLDOWN_MS = 20_000;

function distanceSquared(a: Position & { z: number }, b: Position): number {
  if (b.z === null) return Infinity;
  return (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2;
}

export class ShopCuriosityController<T extends ShopCuriosityPoi> {
  private readonly shops: T[];
  private active: T | null = null;
  private readonly cooledUntil = new Map<string, number>();

  constructor(pois: readonly T[]) {
    this.shops = pois.filter(({ category, position }) =>
      ["shop", "food", "tenant"].includes(category) && position !== null &&
      Number.isFinite(position.x) && Number.isFinite(position.y) && Number.isFinite(position.z));
  }

  update(position: (Position & { z: number }) | null, nowMs: number): T | null {
    if (this.active) {
      if (position && distanceSquared(position, this.active.position!) <= CLEAR_M ** 2) return this.active;
      this.cooledUntil.set(this.active.id, nowMs + COOLDOWN_MS);
      this.active = null;
    }
    if (!position) return null;

    let nearest = Infinity;
    for (const shop of this.shops) {
      if ((this.cooledUntil.get(shop.id) ?? -Infinity) > nowMs) continue;
      const distance = distanceSquared(position, shop.position!);
      if (distance <= TRIGGER_M ** 2 && distance < nearest) {
        nearest = distance;
        this.active = shop;
      }
    }
    return this.active;
  }
}
