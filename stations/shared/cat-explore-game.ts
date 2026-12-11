// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
export type ExploreStation = "shinjuku" | "ikebukuro";

/** Station-local ENU metres: east (x), north (y), elevation (z). */
export interface ExplorePosition {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface DiscoverySpot extends ExplorePosition {
  readonly id: string;
  readonly station: ExploreStation;
  readonly radiusM: number;
  readonly titleJa: string;
  readonly titleEn: string;
  readonly reactionJa: string;
  readonly reactionEn: string;
  readonly hintJa: string;
  readonly hintEn: string;
  readonly stampIcon: string;
  readonly category: "shop" | "landmark" | "secret";
}

function spot(
  station: ExploreStation, id: string, [x, y, z]: readonly [number, number, number],
  category: DiscoverySpot["category"], stampIcon: string,
  [titleJa, titleEn]: readonly [string, string],
  [reactionJa, reactionEn]: readonly [string, string],
  [hintJa, hintEn]: readonly [string, string],
): DiscoverySpot {
  return { id, station, x, y, z, radiusM: 2.8, category, stampIcon, titleJa, titleEn, reactionJa, reactionEn, hintJa, hintEn };
}

export const DISCOVERY_SPOTS: readonly DiscoverySpot[] = [
  // Passage and landing anchors from the station walk graphs. Shop encounters are fictional.
  spot("shinjuku", "exit-one", [-59.9, 211.96, 0], "landmark", "🏙️",
    ["出口1のひさし", "Exit 1 Canopy"], ["外の風だ。ひげがふわっ！", "A street breeze! My whiskers are fluttering."],
    ["都庁側の地上、出口1の階段前", "Street level, at the Exit 1 stairs"]),
  spot("shinjuku", "opening-arcade", [-58.2, 194.72, -7.8], "landmark", "🏮",
    ["地下の商店通り", "Underground Arcade"], ["階段をおりたら、きらきら通り！", "Down the stairs and into the sparkle!"],
    ["出口1の階段をおりたところ", "At the foot of the Exit 1 stairs"]),
  spot("shinjuku", "west-gates", [-64.26, 182.25, -7.8], "landmark", "🎫",
    ["大江戸線の改札", "Ōedo Ticket Gates"], ["ピッ！しっぽも通れたにゃ。", "Beep! My tail made it through, too."],
    ["地下の通路を進んで、大江戸線の西側改札へ", "Follow the underground passage to the west Ōedo gates"]),
  spot("shinjuku", "oedo-escalator", [-68.98, 176.89, -7.8], "landmark", "↘️",
    ["大江戸線エスカレーター", "Ōedo Escalator"], ["うなる階段だ。足もと、そーっと。", "The stairs are purring. Easy on the paws."],
    ["西側改札の先、ホームへ向かう下り口", "Past the west gates, at the descent toward the platform"]),
  spot("shinjuku", "oedo-platform", [-20.23, 114.87, -42.87], "landmark", "🚇",
    ["大江戸線ホーム", "Ōedo Platform"], ["トンネルの奥から、ゴロゴロ聞こえる。", "Something's purring deep in the tunnel."],
    ["大江戸線ホームの南寄り", "Toward the south end of the Ōedo platform"]),
  spot("shinjuku", "bakery", [-57.65, 189.56, -7.8], "shop", "🥐",
    ["焼きたてパンの香り", "Bakery Aroma"], ["焼きたてパンのいい香り…にゃー♪", "Warm bakery aroma… meow♪"],
    ["出口1と西側改札の間、地下通路の折れ角", "At the passage bend between Exit 1 and the west gates"]),
  spot("shinjuku", "sweets", [-43.12, 194.92, -7.8], "shop", "🍡",
    ["おやつの小窓", "Sweets Window"], ["まるいお団子、肉球みたい。", "Those round dumplings look like toe beans."],
    ["地下通路の北側、出口1から東へ", "On the northern underground passage, east of Exit 1"]),
  spot("shinjuku", "book-nook", [-24.98, 201.61, -7.8], "shop", "📚",
    ["本屋さんの片すみ", "Bookshop Nook"], ["本のすき間に、しっぽのしおり。", "A little tail makes a fine bookmark."],
    ["地下通路の北東、階段の手前", "Northeast end of the underground passage, before the stairs"]),
  spot("ikebukuro", "central-arcade", [-25, 70, 27.91], "landmark", "🏮",
    ["中央通路の商店街", "Central Passage Arcade"], ["東へ西へ、みんな早足だにゃ。", "East and west, everyone has speedy paws."],
    ["地下1階、中央通路の西寄り", "Toward the west end of the B1 Central Passage"]),
  spot("ikebukuro", "jr-gates", [-24, 59.5, 27.91], "landmark", "🎫",
    ["JR中央1改札", "JR Central Gate 1"], ["ピッ、ピッ。改札が歌ってる！", "Beep, beep. The gates are singing!"],
    ["中央通路の南側、JR中央1改札", "JR Central Gate 1, south side of the Central Passage"]),
  spot("ikebukuro", "east-landing", [115, 30.5, 27.79], "landmark", "👣",
    ["東口通路の段差", "East Passage Steps"], ["一段ずつ、肉球でとん、とん。", "One step at a time. Tip-tap, tip-tap."],
    ["地下1階、東口通路の奥", "At the far end of the B1 East Passage"]),
  spot("ikebukuro", "bakery", [4.5, 63, 27.91], "shop", "🥐",
    ["パン屋さんの香り", "Bakery Aroma"], ["バターの香りを追いかけるにゃ。", "Follow that buttery breeze, meow."],
    ["地下1階、中央通路のまんなか", "Midway along the B1 Central Passage"]),
  spot("ikebukuro", "sweets", [29, 45, 28.073], "shop", "🍮",
    ["プリンのショーケース", "Pudding Display"], ["ぷるぷる！ひげまで揺れそう。", "It's wobbly enough to shake my whiskers!"],
    ["中央通路が東口へ曲がるあたり", "Near the Central Passage bend toward the east exit"]),
  spot("ikebukuro", "book-nook", [60, 34, 28.49], "shop", "📚",
    ["本屋さんの片すみ", "Bookshop Nook"], ["ここなら一冊ぶん、昼寝できそう。", "Quiet enough for a nap the length of a book."],
    ["中央通路の東寄り、出口へ向かう途中", "East end of the Central Passage, on the way to the exits"]),
  spot("ikebukuro", "depato", [-98.5, 156, 33.168], "shop", "🛍️",
    ["デパートの入口", "Department Store Entrance"], ["紙袋がカサカサ。入ってみたいにゃ。", "A rustly paper bag. I wonder if I'll fit."],
    ["西口の地上、18番出口のそば", "West-side street level, near Exit 18"]),
  spot("ikebukuro", "quiet-corner", [66, 113, 28.45], "secret", "🐾",
    ["北通路のひと休み", "North Passage Hideaway"], ["ここは静か。しっぽをくるん。", "It's quiet here. Time to curl up my tail."],
    ["地下1階、北通路の東寄り", "Toward the east end of the B1 North Passage"]),
];

export interface ExploreState {
  readonly station: ExploreStation;
  readonly spots: readonly DiscoverySpot[];
  readonly collectedIds: readonly string[];
  readonly nearbyShopHint: DiscoverySpot | null;
}

export function createExploreState(station: ExploreStation, savedIds: readonly string[] = []): ExploreState {
  const spots = DISCOVERY_SPOTS.filter((spot) => spot.station === station);
  return { station, spots, collectedIds: spots.filter((spot) => savedIds.includes(spot.id)).map(({ id }) => id), nearbyShopHint: null };
}

export function stepExploreDiscovery(state: ExploreState, playerPos: ExplorePosition) {
  let newlyDiscovered: DiscoverySpot | null = null;
  let nearbyShopHint: DiscoverySpot | null = null;
  let discoveryDistance = Infinity;
  let shopDistance = Infinity;
  for (const spot of state.spots) {
    const distance = Math.hypot(spot.x - playerPos.x, spot.y - playerPos.y, spot.z - playerPos.z);
    if (distance <= spot.radiusM && distance < discoveryDistance && !state.collectedIds.includes(spot.id)) {
      newlyDiscovered = spot;
      discoveryDistance = distance;
    }
    // A small exit margin keeps reactions from restarting at the edge of a shop.
    const shopRadius = spot.radiusM + (spot === state.nearbyShopHint ? 0.5 : 0);
    if (spot.category === "shop" && distance <= shopRadius && distance < shopDistance) {
      nearbyShopHint = spot;
      shopDistance = distance;
    }
  }
  const collectedIds = newlyDiscovered ? [...state.collectedIds, newlyDiscovered.id] : state.collectedIds;
  return {
    state: newlyDiscovered || nearbyShopHint !== state.nearbyShopHint ? { ...state, collectedIds, nearbyShopHint } : state,
    newlyDiscovered,
    nearbyShopHint,
  };
}

const progressKey = (station: ExploreStation) => `gteki.exploreStamps.${station}`;

export function serializeExploreProgress(state: ExploreState): string {
  return JSON.stringify(state.collectedIds);
}

export function loadExploreProgress(storage: Pick<Storage, "getItem"> | null, station: ExploreStation): ExploreState {
  try {
    const saved: unknown = JSON.parse(storage?.getItem(progressKey(station)) ?? "[]");
    return createExploreState(station, Array.isArray(saved) ? saved : []);
  } catch {
    return createExploreState(station);
  }
}

export function saveExploreProgress(storage: Pick<Storage, "setItem"> | null, state: ExploreState): void {
  try {
    storage?.setItem(progressKey(state.station), serializeExploreProgress(state));
  } catch {
    // Stamps still accumulate for this visit if storage is unavailable.
  }
}

export function getExploreSummary(state: ExploreState) {
  const collected = state.collectedIds.length;
  const total = state.spots.length;
  return { collected, total, completionPct: Math.round(100 * collected / total), allCollected: collected === total };
}
