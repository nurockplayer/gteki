import type { Lang } from "../i18n.ts";

export interface StationWalk {
  id: string;
  station: "shinjuku" | "ikebukuro";
  from: string;
  to: string;
  title: Record<Lang, string>;
  route: Record<Lang, string>;
  memory: Record<Lang, string>;
  compactArrivalName?: Partial<Record<Lang, string>>;
}

export const STATION_WALKS: StationWalk[] = [
  {
    id: "S1", station: "shinjuku", from: "poi:exit:1", to: "poi:platform:oedo",
    title: { ja: "地底の電車を追って", en: "Down to the rumble" },
    route: { ja: "北側の地上出口 → 大江戸線ホーム", en: "North street exit → Oedo platform" },
    memory: { ja: "ホームに着いたら、ひげまで震えた。", en: "Even my whiskers felt the train." },
    compactArrivalName: { en: "Oedo Line platform" },
  },
  {
    id: "S2", station: "shinjuku", from: "poi:exit:5", to: "poi:exit:2",
    title: { ja: "北西の地上へ、ひげをたよりに", en: "Whiskers point northwest" },
    route: { ja: "地下1階 北側出口 → 北西側の地上出口", en: "B1 north exit → northwest street exit" },
    memory: { ja: "階段をのぼったら、街の風がひげに来た。", en: "Up the stairs, and the street wind found my whiskers." },
  },
  {
    id: "I1", station: "ikebukuro", from: "west-exit-b1", to: "east-exit-b1",
    title: { ja: "雨の日の地下さんぽ", en: "Rainy-day crossing" },
    route: { ja: "地下1階 西口 → 東口", en: "B1 west exit → east exit" },
    memory: { ja: "西から東まで、肉球はさらさら。", en: "Across the station. Four dry paws." },
  },
  {
    id: "I2", station: "ikebukuro", from: "east-exit-b1", to: "exit-35",
    title: { ja: "サンシャイン方面へ", en: "Towards Sunshine City" },
    route: { ja: "地下の東口 → 35番出口まで", en: "B1 east exit → Exit 35" },
    memory: { ja: "35番出口で、ひなたぼっこ。", en: "A patch of sun at Exit 35. Mine." },
  },
];

export function matchingWalk(station: string, from: string | undefined, to: string) {
  return STATION_WALKS.find(w => w.station === station && w.from === from && w.to === to);
}

const KEY = "gteki.walkBook.v1";

export class WalkBook {
  readonly completed = new Set<string>();
  private readonly stops = new Set<string>();
  private readonly pins = new Set<string>();
  sessionOnly = false;

  constructor(private readonly storage: Pick<Storage, "getItem" | "setItem"> | null) {
    this.sessionOnly = !storage;
    try {
      const data = JSON.parse(storage?.getItem(KEY) ?? "{}");
      for (const [key, set] of [["completed", this.completed], ["stops", this.stops], ["pins", this.pins]] as const) {
        if (Array.isArray(data[key])) for (const id of data[key]) if (typeof id === "string") set.add(id);
      }
    } catch { this.sessionOnly = true; }
  }

  private save() {
    if (this.sessionOnly) return;
    try {
      this.storage!.setItem(KEY, JSON.stringify({ completed: [...this.completed], stops: [...this.stops], pins: [...this.pins] }));
    } catch { this.sessionOnly = true; }
  }

  arrive(station: string, from: string | undefined, to: string) {
    const walk = matchingWalk(station, from, to);
    if (this.visited(station, to) && (!walk || this.completed.has(walk.id))) return;
    this.stops.add(`${station}/${to}`);
    if (walk) this.completed.add(walk.id);
    this.save();
  }

  visited(station: string, id: string) { return this.stops.has(`${station}/${id}`); }
  pinned(station: string, id: string) { return this.pins.has(`${station}/${id}`); }

  pin(station: string, id: string) {
    const key = `${station}/${id}`;
    if (!this.pins.delete(key)) this.pins.add(key);
    this.save();
  }
}
