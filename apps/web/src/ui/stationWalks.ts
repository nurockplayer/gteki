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
const LISTS = ["completed", "stops", "pins"] as const;
type ListKey = typeof LISTS[number];
type WalkRecord = Record<string, unknown>;

function readRecord(storage: Pick<Storage, "getItem">): WalkRecord | null {
  try {
    const data: unknown = JSON.parse(storage.getItem(KEY) ?? "{}");
    if (typeof data !== "object" || data === null || Array.isArray(data)) return null;
    for (const key of LISTS) {
      if (Object.prototype.hasOwnProperty.call(data, key) && !Array.isArray((data as WalkRecord)[key])) return null;
    }
    return data as WalkRecord;
  } catch { return null; }
}

function ids(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((id): id is string => typeof id === "string") : [];
}

export class WalkBook {
  readonly completed = new Set<string>();
  private readonly stops = new Set<string>();
  private readonly pins = new Set<string>();
  private readonly choices = new Map<string, { pinned: boolean; version: number }>();
  private pinVersion = 0;
  sessionOnly = false;

  constructor(private readonly storage: Pick<Storage, "getItem" | "setItem"> | null) {
    this.sessionOnly = !storage;
    if (!storage) return;
    const data = readRecord(storage);
    if (!data) { this.sessionOnly = true; return; }
    for (const [key, set] of [["completed", this.completed], ["stops", this.stops], ["pins", this.pins]] as const) {
      for (const id of ids(data[key])) set.add(id);
    }
  }

  private update(apply: (state: Record<ListKey, Set<string>>, stored: Record<ListKey, Set<string>>) => boolean) {
    if (this.sessionOnly || !this.storage) return;
    const data = readRecord(this.storage);
    if (!data) { this.sessionOnly = true; return; }
    const stored: Record<ListKey, Set<string>> = {
      completed: new Set(ids(data.completed)),
      stops: new Set(ids(data.stops)),
      pins: new Set(ids(data.pins)),
    };
    const state: Record<ListKey, Set<string>> = {
      completed: new Set([...stored.completed, ...this.completed]),
      stops: new Set([...stored.stops, ...this.stops]),
      pins: new Set(stored.pins),
    };
    if (!apply(state, stored)) return;
    data.completed = [...state.completed];
    data.stops = [...state.stops];
    data.pins = [...state.pins];
    try {
      this.storage.setItem(KEY, JSON.stringify(data));
    } catch {
      this.sessionOnly = true;
      return;
    }
    this.sync(this.completed, state.completed);
    this.sync(this.stops, state.stops);
    this.sync(this.pins, state.pins);
  }

  private sync(target: Set<string>, source: Set<string>) {
    target.clear();
    for (const id of source) target.add(id);
  }

  private lock(task: () => void) {
    const locks = typeof navigator === "undefined" ? undefined : navigator.locks;
    if (!locks || typeof locks.request !== "function") return;
    try {
      void locks.request(KEY, () => { task(); }).catch(() => {});
    } catch { /* no lock */ }
  }

  arrive(station: string, from: string | undefined, to: string) {
    const walk = matchingWalk(station, from, to);
    if (this.visited(station, to) && (!walk || this.completed.has(walk.id))) return;
    const stop = `${station}/${to}`;
    const walkId = walk?.id;
    this.stops.add(stop);
    if (walkId) this.completed.add(walkId);
    this.update(state => {
      state.stops.add(stop);
      if (walkId) state.completed.add(walkId);
      return true;
    });
    if (this.sessionOnly) return;
    this.lock(() => {
      this.update((state, stored) => {
        if (stored.stops.has(stop) && (!walkId || stored.completed.has(walkId))) return false;
        state.stops.add(stop);
        if (walkId) state.completed.add(walkId);
        return true;
      });
    });
  }

  visited(station: string, id: string) { return this.stops.has(`${station}/${id}`); }
  pinned(station: string, id: string) { return this.pins.has(`${station}/${id}`); }

  pin(station: string, id: string) {
    const key = `${station}/${id}`;
    const pinned = !this.pins.has(key);
    if (pinned) this.pins.add(key); else this.pins.delete(key);
    const version = ++this.pinVersion;
    this.choices.set(key, { pinned, version });
    this.update(state => {
      if (pinned) state.pins.add(key); else state.pins.delete(key);
      return true;
    });
    if (this.sessionOnly) return;
    this.lock(() => {
      const choice = this.choices.get(key);
      if (!choice || choice.version !== version) return;
      this.update((state, stored) => {
        if (stored.pins.has(key) === pinned) return false;
        if (pinned) state.pins.add(key); else state.pins.delete(key);
        return true;
      });
    });
  }
}
