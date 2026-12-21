// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

import type { ikebukuroTrips } from "./ikebukuroTrips.ts";

// Narrow the existing directory. Only the original rows carry route permissions.
type TrainLine = Awaited<ReturnType<typeof ikebukuroTrips>>["lines"][number];
/** `whole`: the line itself matched by name or code. Empty `faces` means no platform was singled out. */
export type TrainMatch = Pick<TrainLine, "faces" | "signs" | "approaches"> & {
  line: TrainLine; whole: boolean;
};

const plain = (text: string) => text.normalize("NFKC").toLowerCase()
  .normalize("NFD").replace(/[\u0300-\u036f]/g, "").normalize("NFC");

/** Width, case, macrons, katakana and separators are ignored: `ＪＹ－１３` → `jy13`, `Ōmiya` → `omiya`. */
export function foldTrain(text: string): string {
  return plain(text).replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60))
    .replace(/[^\p{L}\p{N}]/gu, "");
}

const digit = (c: string | undefined) => c !== undefined && c >= "0" && c <= "9";

// A number in the query stands for the whole number on the sign: `中央1` is not `中央12`.
function inside(text: string, q: string): boolean {
  for (let i = text.indexOf(q); i >= 0; i = text.indexOf(q, i + 1)) {
    if (!(digit(q[0]) && digit(text[i - 1])) && !(digit(q.at(-1)) && digit(text[i + q.length]))) return true;
  }
  return false;
}

const filler = new Set(["toward", "and", "only", "the", "to", "of"]);

// English matches from the start of a word, so `ine` does not find every "Line".
function fromWord(en: string, q: string): boolean {
  const words = plain(en).split(/[^a-z0-9]+/).filter(Boolean);
  return words.some((word, i) => {
    if (filler.has(word)) return false;
    const rest = words.slice(i).join("");
    return rest.startsWith(q) && !(digit(q.at(-1)) && digit(rest[q.length]));
  });
}

const says = (label: TrainLine["name"], q: string) => inside(foldTrain(label.ja), q) || fromWord(label.en, q);

const numbered = /^(?:platforms?|tracks?|ほーむ|のりば|乗り場)?(\d+)(?:番線|番ほーむ|番のりば|番|号線)?$/u;

function term(line: TrainLine, q: string, alone = true): TrainMatch {
  const none: TrainMatch = { line, whole: false, faces: [], signs: [], approaches: [] };
  const n = numbered.exec(q);
  if (n) {
    // Digits alone are a platform number or the number of a station code, in full:
    // `1` is platform 1, never JY13, SI01, "Central 1" or "1F". Beside other words
    // they are a platform only, so `Platform 13` is not JY13.
    return {
      ...none, faces: line.faces.filter(f => f.number?.toString() === n[1]),
      whole: alone && n[0] === n[1] && line.code.replace(/\D/g, "") === n[1],
    };
  }
  const code = foldTrain(line.code).startsWith(q);
  if (/^[a-z]$/.test(q)) return { ...none, whole: code };
  return {
    line, whole: code || says(line.name, q),
    faces: line.faces.filter(f => says(f.label, q)),
    signs: line.signs.filter(s => says(s, q)),
    approaches: line.approaches.filter(a => says(a.label, q)),
  };
}

const found = (m: TrainMatch) => m.whole || m.faces.length + m.signs.length + m.approaches.length > 0;

/**
 * Lines matching a line name, station code, direction, gate name or platform number, in
 * listing order. Null for an empty query. The whole query is tried first. Several words
 * that match nothing together must then each match the same line (`Yamanote Ueno`).
 */
export function findTrains(lines: readonly TrainLine[], query: string): TrainMatch[] | null {
  const q = foldTrain(query);
  if (!q) return null;
  const direct = lines.map(line => term(line, q)).filter(found);
  const words = plain(query).trim().split(/\s+/).map(foldTrain).filter(Boolean);
  if (direct.length || words.length < 2) return direct;
  return lines.flatMap(line => {
    const parts = words.map(w => term(line, w, false));
    if (!parts.every(found)) return [];
    // "Shinjuku" is also part of a line name. Never use that coincidence
    // to suggest the opposite direction for a requested platform.
    const selectors = parts.filter(p => p.faces.length);
    const faces = selectors.length ? line.faces.filter(f => selectors.every(p => p.faces.includes(f))) : [];
    if (selectors.length && !faces.length) return [];
    return [{
      line, whole: parts.some(p => p.whole), faces,
      signs: [...new Set(parts.flatMap(p => p.signs))], approaches: [...new Set(parts.flatMap(p => p.approaches))],
    }];
  });
}
