// Shuttered bay kit (digital-twin standard §3, 2026-12-16 JST, lead-decision #2255): a shop slot with a real
// footprint but no verified tenant at that bay shows a closed roller shutter in the wall colour, a plain bay number
// plate and nothing else: no name, poster or notice, no lit interior, no counter or goods behind it. One look for both
// stations: the Explorer shop kit (stations/ikebukuro/scene/kit_shops.ts) and the 60-dori street frontage
// (stations/ikebukuro/scene/sunshine.ts) paint their shutters and plates with these two functions.

/** One slat of the shutter curtain (m); the painters take a slat count, the callers derive it from this. */
export const SHUTTER_SLAT_M = 0.1;
/** The shutter box (hood) along the top, as a fraction of the shutter's height. */
export const SHUTTER_HOOD = 0.085;
/** The bay number plate (m): a small plain plate on the shutter box. */
export const BAY_PLATE_M = { width: 0.3, height: 0.11 } as const;
/** Plain sign font (the station sign system), no brand lettering. */
const PLATE_FONT = '"GTEki Sign JP","Hiragino Sans","Noto Sans JP",system-ui,sans-serif';

const shade = (wall: string, k: number) => {
  const m = /^#([0-9a-f]{6})$/i.exec(wall);
  const rgb = m ? [0, 2, 4].map((i) => parseInt(m[1]!.slice(i, i + 2), 16)) : [255, 255, 255];
  return `#${rgb.map((c) => Math.max(0, Math.min(255, Math.round(c * k))).toString(16).padStart(2, "0")).join("")}`;
};

/** The shutter's tones: all derived from the wall colour, so the closed bay reads as part of the wall. */
export function shutterTones(wall: string) {
  return {
    face: shade(wall, 1), groove: shade(wall, 0.74), highlight: shade(wall, 1.07), hood: shade(wall, 0.94),
    hoodShadow: shade(wall, 0.62), rail: shade(wall, 0.7), bar: shade(wall, 0.56),
  };
}

/**
 * Paint a closed roller shutter into the rect (canvas px): guide rails at both sides, the shutter box (hood) along
 * the top, `slats` horizontal slats down to the bottom bar. No handle sign, notice or lettering.
 */
export function paintShutter(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, wall: string, slats: number) {
  const t = shutterTones(wall);
  const rect = (rx: number, ry: number, rw: number, rh: number, fill: string) => { g.fillStyle = fill; g.fillRect(rx, ry, rw, rh); };
  const rail = Math.max(1, w * 0.025), hood = h * SHUTTER_HOOD, bar = Math.max(1, h * 0.03);
  rect(x, y, w, h, t.face);
  const top = y + hood, bottom = y + h - bar, pitch = (bottom - top) / Math.max(1, slats);
  for (let i = 0; i < slats; i++) {
    const s = top + i * pitch;
    rect(x + rail, s + pitch * 0.84, w - 2 * rail, pitch * 0.16, t.groove);
    rect(x + rail, s, w - 2 * rail, Math.max(1, pitch * 0.1), t.highlight);
  }
  rect(x, y, w, hood, t.hood);
  rect(x, top - Math.max(1, hood * 0.12), w, Math.max(1, hood * 0.12), t.hoodShadow);
  rect(x, y + h - bar, w, bar, t.bar);
  rect(x, y, rail, h, t.rail);
  rect(x + w - rail, y, rail, h, t.rail);
}

/** Paint the bay number plate into the rect (canvas px): a plain light plate with the number in the sign font. */
export function paintBayPlate(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, label: string) {
  g.fillStyle = "#8d8a83";
  g.fillRect(x, y, w, h);
  const edge = Math.max(1, h * 0.07);
  g.fillStyle = "#ecebe6";
  g.fillRect(x + edge, y + edge, w - 2 * edge, h - 2 * edge);
  g.fillStyle = "#2b2d2f";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.font = `700 ${h * 0.6}px ${PLATE_FONT}`;
  g.fillText(label, x + w / 2, y + h * 0.54, w * 0.84);
}

/** Two-digit plate labels for `count` bays in a row, in the row's own order. */
export const bayPlateLabels = (count: number) => Array.from({ length: count }, (_, i) => String(i + 1).padStart(2, "0"));
