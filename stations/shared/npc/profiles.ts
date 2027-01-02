// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/** Shared by the local asset viewer, its import command and both station scenes. */
export const styles = ["formal", "smart", "casual"] as const;
export const areas = ["concourse", "gate", "street"] as const;
export const bands = ["morning", "midday", "evening"] as const;
export type Area = typeof areas[number];
export type Band = typeof bands[number];
export type Tier = "full" | "mobile";
export interface Detail { full: number; mobile: number; limit: number }
export interface Commuter {
  id: string;
  name: string;
  enabled: boolean;
  style: typeof styles[number];
  accessory: string;
}
export interface Profile {
  station: string;
  area: Area | "*";
  band: Band | "*";
  /** Percentages in styles order. */
  weights: number[];
}
export interface Settings {
  version: 1;
  people: Commuter[];
  lod: { desktop: Detail; phone: Detail };
  profiles: Profile[];
}

export function checkSettings(value: unknown, ids: string[], accessories: string[]): Settings {
  const s = value as Settings;
  if (s?.version !== 1 || !Array.isArray(s.people) || !Array.isArray(s.profiles))
    throw new Error("Expected NPC settings v1");
  const remaining = new Set(ids);
  for (const p of s.people) {
    if (!remaining.delete(p.id) || typeof p.enabled !== "boolean" || typeof p.name !== "string" || !p.name.trim()
      || !styles.includes(p.style) || !(p.accessory === "none" || accessories.includes(p.accessory)))
      throw new Error("Invalid person or accessory: " + p.id);
  }
  if (remaining.size) throw new Error("Missing people: " + [...remaining].join(", "));
  for (const d of [s.lod?.desktop, s.lod?.phone]) {
    if (!d || !Number.isFinite(d.full) || !Number.isFinite(d.mobile) || d.full < 0 || d.mobile <= d.full
      || !Number.isInteger(d.limit) || d.limit < 1)
      throw new Error("Expected 0 ≤ full < mobile and a positive rig limit");
  }
  const keys = new Set<string>();
  for (const p of s.profiles) {
    const key = [p.station, p.area, p.band].join("/");
    if (keys.has(key) || typeof p.station !== "string" || !/^(\*|[a-z0-9-]+)$/.test(p.station)
      || !(p.area === "*" || areas.includes(p.area)) || !(p.band === "*" || bands.includes(p.band)))
      throw new Error("Invalid or duplicate profile: " + key);
    keys.add(key);
    if (!Array.isArray(p.weights) || p.weights.length !== styles.length
      || p.weights.some(w => !Number.isInteger(w) || w < 0) || p.weights.reduce((a, b) => a + b, 0) !== 100)
      throw new Error("Expected three percentages totalling 100: " + key);
    styles.forEach((style, i) => {
      if (p.weights[i] && !s.people.some(c => c.enabled && c.style === style))
        throw new Error("No enabled " + style + " commuters for " + key);
    });
  }
  if (!keys.has("*/*/*")) throw new Error("Missing default crowd profile");
  return s;
}

/** A station override wins. Within the station prefer an area, then time of day. */
export function profileFor(profiles: Profile[], station: string, area: Area, band: Band) {
  let best = -1;
  let match: Profile | undefined;
  for (const p of profiles) {
    if ((p.station !== "*" && p.station !== station) || (p.area !== "*" && p.area !== area)
      || (p.band !== "*" && p.band !== band)) continue;
    const specificity = +(p.station === station) * 4 + +(p.area === area) * 2 + +(p.band === band);
    if (specificity > best) { best = specificity; match = p; }
  }
  return match!;
}

/** Randomness here is independent of paths and queue simulation. */
export function assign(s: Settings, station: string, area: Area, band: Band, seed: number,
                       present?: ReadonlySet<string>): Commuter {
  const p = profileFor(s.profiles, station, area, band);
  let hash = Math.imul(seed ^ (seed >>> 16), 0x7feb352d);
  hash = Math.imul(hash ^ (hash >>> 15), 0x846ca68b);
  const bits = (hash ^ (hash >>> 16)) >>> 0;
  let pick = (bits & 65535) * 100 / 65536;
  const style = styles[p.weights.findIndex(weight => (pick -= weight) < 0)];
  const pool = s.people.filter(person => person.enabled && person.style === style);
  // Keep the selected outfit class. Cycle through the other looks before repeating a neighbour.
  const first = (bits >>> 16) % pool.length;
  if (present) for (let offset = 0; offset < pool.length; offset++) {
    const person = pool[(first + offset) % pool.length]!;
    if (!present.has(person.id)) return person;
  }
  // Station callers order the cast by distance. In the Workbench line-up the first
  // person added is also furthest from the next free position.
  if (present) for (const id of present) {
    const repeat = pool.find(person => person.id === id);
    if (repeat) return repeat;
  }
  return pool[first]!;
}

export function chooseTier(d: Detail, distance: number, previous?: Tier): Tier | null {
  if (d.full > 0 && distance < d.full + (previous === "full" ? 0.7 : 0)) return "full";
  return distance < d.mobile + (previous ? 0.7 : 0) ? "mobile" : null;
}
