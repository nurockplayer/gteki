import type { Instruction } from "@gteki/navigation";

export interface GuideCard { line: string; detail: string | null; distance?: string }

/** A stated distance in an instruction: "~306 m", "約306m", and the zh "約306公尺" / "约306米". */
const DISTANCE = /(?:約|约|~)\s*\d+(?:\.\d+)?\s*(?:m\b|公尺|米)/;

export function guideCardText(ins: Pick<Instruction, "text">, opts: { arrived: boolean; connector: boolean; name: string; lang: "en" | "ja"; next?: boolean; keepDistance?: boolean; t: { arrived: string; arrivedAt: (name: string) => string } }): GuideCard {
  if (opts.arrived && opts.connector) return { line: ins.text, detail: null };
  if (opts.next && opts.arrived && !opts.connector) return { line: opts.name ? opts.t.arrivedAt(opts.name) : opts.t.arrived, detail: ins.text };
  if (!opts.arrived || opts.connector) {
    if (!opts.next) return { line: ins.text, detail: null };
    const clean = ins.text.replace(/GL[–-]B1 landing/g, "B1");
    const clauses = opts.lang === "ja"
      ? clean.split(/[、。…]/)
      : clean.split(/,|(?<!\d)\.|\.(?!\d)|…/);
    let clause = clauses.filter((part) => part.trim()).length === 1 && !clean.includes("…") ? clean.trim() : clauses[0]!.trim();
    const walkOnly = opts.lang === "ja"
      ? /^約\s*[\d.]+\s*m進み$/i.test(clause)
      : /^walk\s+(?:about|approximately|~)?\s*[\d.]+\s*m$/i.test(clause);
    if (walkOnly && clauses.length > 1) {
      clause = clauses[1]!.trim().replace(/^then\s+/i, "");
      if (opts.lang === "en") clause = clause.charAt(0).toUpperCase() + clause.slice(1);
    }
    const line = clause.length <= 36 ? clause : clause.slice(0, 36).replace(/\s+\S*$/, "");
    const compact = line || clause.slice(0, 36);
    if (opts.keepDistance) {
      const primary = clean.split(/[。…]|(?<!\d)\.|\.(?!\d)/, 1)[0]!.trim();
      const distance = primary.match(DISTANCE);
      if (distance) {
        const throughDistance = primary.slice(0, distance.index! + distance[0].length);
        return { line: compact.includes(distance[0]) ? compact : throughDistance, detail: ins.text, distance: distance[0] };
      }
    }
    return { line: compact, detail: ins.text };
  }
  const bases = opts.lang === "ja"
    ? ["目的地に到着", "改札外側に到着（改札内は未モデル化）"]
    : ["Arrive at destination", "Arrived at the public side of the gate (inside the gate is not modelled)"];
  return { line: opts.name ? opts.t.arrivedAt(opts.name) : opts.t.arrived, detail: bases.includes(ins.text) ? null : ins.text };
}

/**
 * The preview card's distance, counted down within its instruction. The guide's progress from the instruction's start
 * to the next one's (`span`, guide metres along the drawn route) is scaled onto the stated figure, because the stated
 * metres and the drawn route are measured differently: the card opens on exactly the stated distance, never shows more,
 * and reads ~1 m at the boundary. Rewinding counts back up. Only the figure changes ("~306 m" → "~120 m",
 * "約306m" → "約120m"); the detail keeps the instruction's full text. A card without a distance or with an empty span,
 * or whose figure would not change, is returned as it is.
 */
export function countdownCard(card: GuideCard, s: number, span: { startM: number; endM: number } | null): GuideCard {
  if (card.distance === undefined || !span || !(span.endM > span.startM)) return card;
  const figure = card.distance.match(/\d+(?:\.\d+)?/)![0];
  const left = Math.min(1, Math.max(0, (span.endM - s) / (span.endM - span.startM)));
  const m = left >= 1 ? figure : String(Math.max(1, Math.round(Number(figure) * left)));
  if (m === figure) return card;
  const distance = card.distance.replace(figure, m);
  return { ...card, line: card.line.replace(card.distance, distance), distance };
}

export function escalatorArrow(startZ: number, endZ: number): string {
  return endZ > startZ ? "↑" : "↓";
}
