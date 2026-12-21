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
    if (text[i - 1] === "b" && /^\d+f/.test(q)) continue;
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

function says(label: TrainLine["name"], q: string): boolean {
  // JR prints "Central 2", Tobu "Central Gate 2". Keep the number attached
  // even when the traveller puts "gate" after the number.
  const gate = /^central(?:gate)?(\d+)(?:gate)?$/.exec(q);
  if (gate) return fromWord(label.en, "central" + gate[1]) || fromWord(label.en, "centralgate" + gate[1]);
  return inside(foldTrain(label.ja), q) || fromWord(label.en, q);
}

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
  if (q === "jr") return { ...none, whole: line.approaches.some(a => a.poiId.startsWith("jr-")) };
  if (foldTrain(line.name.en).startsWith(q) || foldTrain(line.name.ja).startsWith(q)) return { ...none, whole: true };
  return {
    line, whole: code || says(line.name, q),
    faces: line.faces.filter(f => says(f.label, q)),
    signs: line.signs.filter(s => says(s, q)),
    approaches: line.approaches.filter(a => says(a.label, q)),
  };
}

const found = (m: TrainMatch) => m.whole || m.faces.length + m.signs.length + m.approaches.length > 0;

// Consume line and operator names in either order. In particular
// "Shonan Shinjuku" qualifies a line, but "Shinjuku" alone selects a direction.
function withoutLine(line: TrainLine, words: string[]) {
  const en = foldTrain(line.name.en), ja = foldTrain(line.name.ja), code = foldTrain(line.code);
  const operator = line.code === "TJ01" || line.code === "SI01" ? ja.slice(0, 2) : "";
  const jr = line.approaches.some(a => a.poiId.startsWith("jr-"));
  // A Japanese sign need not have spaces around the line name. Use the
  // longest form first so that the line suffix does not get left behind.
  const name = ja.slice(operator.length);
  const names = [ja, name, ja.replace(/(線|らいん)$/, ""), name.replace(/(線|らいん)$/, "")];
  // Resolve compound names before stripping any of their components. The
  // second half of 湘南 新宿 would otherwise become a direction selector.
  const compounds = new Set([en, en.replace(/line$/, ""), code, ...names]);
  const tokens = words.map(word => jr ? word.replace(/^jr(?=[^a-z])/, "") : word);
  for (let i = 0; i < tokens.length; i++) {
    for (let end = Math.min(tokens.length, i + 3); end > i + 1; end--) {
      const part = tokens.slice(i, end).join("");
      // Join only a known split name (湘南 新宿3番線). Preserve the space
      // between independent constraints such as 7番線 and 上野.
      const splitName = end === i + 2 && names.some(n => n.length > tokens[i]!.length && part.startsWith(n));
      if (compounds.has(part) || splitName) {
        tokens.splice(i, end - i, part);
        break;
      }
    }
  }
  const rest = tokens.map(word => {
    if (word.startsWith(code) && !digit(word[code.length])) word = word.slice(code.length);
    const label = names.find(n => word.includes(n));
    if (label) word = word.replace(label, "");
    // Keep the operator when it is part of the destination (西武秩父).
    if (operator && word.startsWith(operator) && !line.faces.some(f => inside(foldTrain(f.label.ja), word))) {
      word = word.slice(operator.length);
    }
    return word;
  }).filter(Boolean);
  // Reuse the single-term matcher for abbreviations and station codes.
  // A token that also selects platforms remains a direction constraint.
  return rest.filter(word => {
    const m = term(line, word, false);
    return !m.whole || m.faces.length > 0;
  });
}

/**
 * Lines matching a line name, station code, direction, gate name or platform number, in
 * listing order. Null for an empty query. After a line qualifier, keep gate names
 * intact and require any separate direction and number to refer to the same face.
 */
export function findTrains(lines: readonly TrainLine[], query: string): TrainMatch[] | null {
  if (!foldTrain(query)) return null;
  // Ikebukuro is common to all eight lines. Only keep the station name as
  // a qualifier when it explicitly names the Ikebukuro Line (池袋線).
  const input = plain(query);
  const local = input.replace(/\bikebukuro(?:\s+station)?\b(?!\s+line\b)|池袋(?!\s*線)駅?/gu, " ");
  const q = foldTrain(local);
  const words = local.trim().split(/\s+/).map(foldTrain).filter(w => w && !filler.has(w));
  if (!words.length && local !== input) return lines.map(line => term(line, foldTrain(line.code)));
  const direct = lines.map(line => term(line, q)).filter(found);
  if (direct.length || !words.length) return direct;
  return lines.flatMap(line => {
    const rest = withoutLine(line, words);
    if (!rest.length) return [term(line, foldTrain(line.code))];
    const phrase = term(line, rest.join(""), false);
    if (found(phrase)) return [phrase];
    if (rest.length < 2) return [];
    const parts = rest.map(w => term(line, w, false));
    const faces = line.faces.filter(f => parts.every(p => p.faces.includes(f)));
    return faces.length ? [{ line, whole: false, faces, signs: [], approaches: [] }] : [];
  });
}
