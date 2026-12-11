// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import {
  getStationCameoCats, HERO_CAT_ROSTER, resolveSelectedCatId,
  type CatCameoSpot, type HeroCatId, type HeroCatProfile,
} from "./cat-roster.js";

type Bilingual = Readonly<Record<"ja" | "en", string>>;
type WorldPosition = Readonly<{ x: number; y: number; z: number }>;
type Hangout = { anchor: WorldPosition; label: Bilingual; greeting: Bilingual };

const FRIENDS_KEY = "gteki.befriendedCats";
const COOLDOWN_MS = 2500;

// Three world coordinates (east, up, south) beside routed concourse nodes.
const HANGOUTS: Readonly<Partial<Record<string, Record<CatCameoSpot["spotId"], Hangout>>>> = {
  shinjuku: {
    "bench-side": {
      anchor: { x: -64.26, y: -7.8, z: -182.25 },
      label: { ja: "新宿西口 改札1のそば", en: "Shinjuku-nishiguchi Gate 1 concourse" },
      greeting: { ja: "にゃっ♪ ♥", en: "Meow~ ♥" },
    },
    "quiet-corner": {
      anchor: { x: -30, y: -7.8, z: -189.48 },
      label: { ja: "新宿西口 改札2のそば", en: "Shinjuku-nishiguchi Gate 2 concourse" },
      greeting: { ja: "にゃ〜ん ♥", en: "Mrrrow! ♥" },
    },
  },
  ikebukuro: {
    "bench-side": {
      anchor: { x: -60, y: 27.91, z: -82 },
      label: { ja: "池袋 中央通路の西側", en: "Ikebukuro Central Passage west end" },
      greeting: { ja: "にゃっ♪ ♥", en: "Meow~ ♥" },
    },
    "quiet-corner": {
      // Alpa B1, on the audience side of the well.
      anchor: { x: 677, y: 27.1, z: 55.54 },
      label: { ja: "サンシャインシティ 噴水広場", en: "Sunshine City Fountain Plaza" },
      greeting: { ja: "にゃ〜ん ♥", en: "Mrrrow! ♥" },
    },
  },
};

export interface StationCatCameo extends CatCameoSpot, Hangout {
  readonly cat: HeroCatProfile;
}

export class CatCameoController {
  private spots: StationCatCameo[] = [];
  private readonly friends = new Set<HeroCatId>();
  private readonly lastGreet = new Map<HeroCatId, number>();

  constructor(private readonly storage: () => Pick<Storage, "getItem" | "setItem"> | undefined =
    () => globalThis.window?.localStorage) {
    try {
      const saved: unknown = JSON.parse(this.storage()?.getItem(FRIENDS_KEY) ?? "[]");
      if (Array.isArray(saved)) {
        for (const cat of HERO_CAT_ROSTER) if (saved.includes(cat.id)) this.friends.add(cat.id);
      }
    } catch {
      // Friendship remains available for this page when storage is denied.
    }
  }

  setStation(stationId: string, params: URLSearchParams): void {
    const hangouts = HANGOUTS[stationId];
    this.spots = hangouts ? getStationCameoCats(resolveSelectedCatId(params), stationId).map((spot) => ({
      ...spot,
      ...hangouts[spot.spotId],
      cat: HERO_CAT_ROSTER.find((cat) => cat.id === spot.catId)!,
    })) : [];
  }

  get cameos(): readonly StationCatCameo[] {
    return this.spots;
  }

  nearestCameo(pos: WorldPosition, radiusM = 4): StationCatCameo | null {
    let nearest = null;
    let bestDistance = radiusM;
    for (const cameo of this.spots) {
      const { x, y, z } = cameo.anchor;
      const distance = Math.hypot(pos.x - x, pos.y - y, pos.z - z);
      if (distance > bestDistance) continue;
      nearest = cameo;
      bestDistance = distance;
    }
    return nearest;
  }

  greetCameo(catId: HeroCatId, nowMs: number) {
    const cameo = this.spots.find((spot) => spot.catId === catId);
    const last = this.lastGreet.get(catId) ?? -Infinity;
    if (!cameo || nowMs - last < COOLDOWN_MS) return null;
    this.lastGreet.set(catId, nowMs);
    if (!this.friends.has(catId)) {
      this.friends.add(catId);
      try {
        this.storage()?.setItem(FRIENDS_KEY, JSON.stringify([...this.friends]));
      } catch {
        // Keep the new friend in memory.
      }
    }
    return { name: cameo.cat.displayName, text: cameo.greeting };
  }

  befriendedCount(): number {
    return this.friends.size;
  }

  isBefriended(catId: HeroCatId): boolean {
    return this.friends.has(catId);
  }
}
