import { jyDirection } from "./service.ts";
import type { Kit } from "./kit.ts";

type Ink = CanvasRenderingContext2D;
export const ink = (
  g: Ink,
  s: string,
  x: number,
  y: number,
  size: number,
  color: string,
  align: CanvasTextAlign = "left",
  width = 1000,
  weight = 700,
) => {
  g.fillStyle = color;
  g.font = `${weight} ${size}px "Hiragino Sans","Yu Gothic","Noto Sans JP",sans-serif`;
  g.textBaseline = "middle";
  g.textAlign = align;
  g.fillText(s, x, y, width);
};
const rect = (g: Ink, x: number, y: number, w: number, h: number, c: string) => {
  g.fillStyle = c;
  g.fillRect(x, y, w, h);
};
const white = "#f6fcff",
  green = "#82c737",
  dark = "#101723";
export const nameOf = (k: Pick<Kit, "day" | "spec">) =>
  k.spec.station === "tokyo"
    ? (["東 京", "とうきょう", "Tokyo", "01", jyDirection(k.spec).previous, jyDirection(k.spec).next] as const)
    : k.spec.station === "shibuya"
    ? (["渋 谷", "しぶや", "Shibuya", "20", jyDirection(k.spec).previous, jyDirection(k.spec).next] as const)
    : k.day
    ? (["池 袋", "いけぶくろ", "Ikebukuro", "13", "大塚", "目白"] as const)
    : (["新 宿", "しんじゅく", "Shinjuku", "17", jyDirection(k.spec).previous, jyDirection(k.spec).next] as const);

const exitGate = (k: Kit) =>
  k.spec.station === "tokyo" ? (["中央通路", "Central Passage"] as const)
    : k.spec.station === "shibuya" ? (["ハチ公改札", "Hachiko Gate"] as const)
    : k.day ? (["中央改札", "Central Gate"] as const) : (["西改札", "West Gate"] as const);

export function nameplate(k: Kit, x: number, y: number, z: number, rot = 0, w = 2.42) {
  const [ja, kana, en, num, last, next] = nameOf(k);
  const h = w * 0.376;
  k.box(x, y, z, w + 0.086, h + 0.086, 0.115, 0x263238, "alloy", 0, rot);
  for (const r of [rot, rot + Math.PI]) {
    k.face(
      x + 0.061 * Math.sin(r),
      y,
      z + 0.061 * Math.cos(r),
      w,
      h,
      r,
      "name",
      (g) => {
        rect(g, 0, 0, 1000, 376, "#f1f2e9");
        rect(g, 26, 23, 134, 134, green);
        rect(g, 35, 32, 116, 116, white);
        ink(g, "JY", 93, 61, 48, dark, "center");
        ink(g, num, 93, 113, 64, dark, "center");
        ink(g, ja, 500, 76, 112, dark, "center", 540, 800);
        ink(g, kana, 500, 162, 44, dark, "center");
        rect(g, 0, 202, 1000, 82, "#23744b");
        rect(g, 0, 209, 932, 68, green);
        g.fillStyle = green;
        g.beginPath();
        g.moveTo(930, 204);
        g.lineTo(992, 243);
        g.lineTo(930, 282);
        g.fill();
        ink(g, en, 500, 246, 58, "#102718", "center");
        ink(g, last, 26, 333, 44, dark);
        ink(g, next, 974, 333, 44, dark, "right");
        ink(g, "山手線   •   YAMANOTE LINE", 500, 333, 25, "#58635a", "center");
      },
      1024,
    );
  }
}

export function overhead(k: Kit, x: number, z: number, roof: number, exit: boolean) {
  const y = 2.87,
    w = exit ? 2.32 : 2.88,
    h = exit ? 0.55 : 0.73;
  k.box(x, y, z, w + 0.08, h + 0.08, 0.16, 0x151d25, "alloy");
  for (const s of [-1, 1]) {
    k.rod(x + s * w * 0.39, (roof + y) / 2, z, 0.021, roof - y, 0x788080);
    k.box(x + s * w * 0.39, roof - 0.03, z, 0.16, 0.085, 0.16, 0x272e37);
    k.face(x, y, z + s * 0.083, w, h, s > 0 ? 0 : Math.PI, exit ? "exit" : "service", (g) => {
      if (exit) {
        rect(g, 0, 0, 1000, 237, "#ffd338");
        ink(g, "↑", 86, 122, 151, dark, "center");
        ink(g, "出口", 205, 86, 96, dark);
        ink(g, "Exit", 210, 183, 49, dark);
        rect(g, 480, 14, 3, 209, "#53461c");
        ink(g, exitGate(k)[0], 735, 86, 77, dark, "center");
        ink(g, exitGate(k)[1], 735, 181, 44, dark, "center");
      } else {
        rect(g, 0, 0, 1000, 254, "#0c1722");
        rect(g, 0, 0, 208, 254, green);
        // Shibuya's face numbers have no source yet, so its boards show the loop only.
        ink(g, k.spec.station === "shibuya" ? "JY" : String(k.spec.number), 104, 133, 162, "#101921", "center", 195, 800);
        ink(g, "山手線", 239, 64, 77, white);
        ink(g, jyDirection(k.spec).loop, 560, 61, 43, green);
        ink(g, jyDirection(k.spec).ja + "方面", 238, 150, 55, white);
        ink(
          g,
          "Yamanote Line   for " + jyDirection(k.spec).en,
          241,
          218,
          28,
          "#c3d1df",
          "left",
          739,
        );
        rect(g, 803, 0, 197, 103, green);
        ink(g, "JY", 901, 55, 69, dark, "center");
      }
    });
  }
}
/**
 * One platform face on an honest line guide: only what the station data says. No clock times, car counts or
 * arrival calls; a direction appears only where the data names one.
 */
export interface GuideRow {
  /** Platform (track) number as printed on the station's own signs. */
  number: string;
  line: { ja: string; en: string };
  /** Line or station code (JY, JY13, E27) when the data has one. */
  code?: string;
  /** Line colour for the number tile. */
  color: string;
  direction?: { ja: string; en?: string } | null;
}
export interface LineGuide {
  station: { ja: string; en: string };
  rows: GuideRow[];
}

/** LED dot pitch over a drawn board: dark rows and columns every `pitch` units leave square dots (rally mask). */
export function dotMatrix(g: Ink, top: number, h: number, pitch = 5) {
  for (let j = top; j < h; j += pitch) rect(g, 0, j, 1000, 1, "#0008");
  for (let j = 0; j < 1000; j += pitch) rect(g, j, top, 1, h - top, "#0006");
}

/**
 * Draw a line guide face, 1000 × h units. With two rows (an island) the first row is on the viewer's left; pass
 * the rows in the order the viewer sees the platforms. Arrows point outward to each platform's side. A header strip
 * with the station's name runs across the top when the face is tall enough (h ≥ 250).
 */
export function drawLineGuide(g: Ink, guide: LineGuide, h: number) {
  rect(g, 0, 0, 1000, h, "#060c12");
  const header = h >= 250 ? 54 : 0;
  if (header) {
    rect(g, 0, 0, 1000, header, "#1b2933");
    ink(g, `${guide.station.ja}  ${guide.station.en}`, 18, 28, 30, white, "left", 560);
    ink(g, "のりば案内    PLATFORM GUIDE", 982, 28, 26, "#c9d6df", "right", 400);
  }
  const rows = guide.rows, n = Math.max(1, rows.length);
  const cell = 1000 / n, body = h - header;
  rows.forEach((row, i) => {
    const x0 = i * cell, arrow = n > 1 ? (i === 0 ? "◀" : "▶") : "";
    const tile = Math.min(body - 22, 150), tx = x0 + (arrow && i === 0 ? 52 : 14), ty = header + (body - tile) / 2;
    if (i > 0) rect(g, x0, header + 10, 3, body - 20, "#2b3a44");
    rect(g, tx, ty, tile, tile, row.color);
    ink(g, row.number, tx + tile / 2, ty + tile * 0.47, tile * 0.78, "#0d1418", "center", tile * 0.92, 800);
    if (arrow) ink(g, arrow, i === 0 ? x0 + 24 : x0 + cell - 24, header + body / 2, 40, "#ffb347", "center");
    const left = tx + tile + 18, room = x0 + cell - left - (arrow && i > 0 ? 52 : 14);
    const lines: Array<[string, number, string, number]> = [[row.line.ja, 0.25, "#ffb347", 700]];
    lines.push([row.code ? `${row.line.en}  ${row.code}` : row.line.en, 0.15, "#d8e6ee", 600]);
    if (row.direction?.ja) lines.push([row.direction.ja, 0.22, "#7dff9e", 700]);
    if (row.direction?.en) lines.push([row.direction.en, 0.14, "#b9f5c8", 600]);
    const total = lines.reduce((a, [, f]) => a + f, 0) * 1.12;
    let y = header + body * (1 - total) / 2;
    for (const [text, f, color, weight] of lines) {
      ink(g, text, left, y + body * f * 0.56, body * f, color, "left", room, weight);
      y += body * f * 1.12;
    }
  });
  dotMatrix(g, header, h);
}

/** Ikebukuro 5/6 B guide: two individually hung dark cases, each screen carrying its numeral on the track side. */
export const IK56 = {
  caseW: 1.561,
  caseH: 0.62,
  caseD: 0.209,
  screenW: 1.443,
  screenH: 0.502,
  /** Case centres from the board's x: platform 5 west, platform 6 east. */
  centres: [-0.605, 1.095] as const,
  hanger: 0.543,
  top: 3.1,
  colour: 0x494f59,
};
export interface Ik56Panel {
  number: "5" | "6";
  cx: number;
  numeralLeft: boolean;
}
/**
 * The two panels of one face in the viewer's left-to-right order: s > 0 faces south (+z), s < 0 north. Platform 5
 * stays west and 6 east on both faces, so the reverse view reads 6 then 5; each numeral sits on the outer (track) edge.
 */
export function ik56Panels(s: number): Ik56Panel[] {
  const westFirst: Ik56Panel[] = ["5", "6"].map((number, i) => ({
    number: number as "5" | "6",
    cx: IK56.centres[i]!,
    numeralLeft: (s > 0) === (i === 0),
  }));
  return s > 0 ? westFirst : westFirst.reverse();
}
const isIk56 = (k: Kit, guide?: LineGuide) =>
  !!guide &&
  k.spec.station === "ikebukuro" &&
  guide.rows.length === 2 &&
  /池袋|Ikebukuro/.test(guide.station.ja + guide.station.en) &&
  ["5", "6"].every((n) => guide.rows.some((r) => r.number === n && r.line.ja === "山手線" && (r.code ?? "").includes("JY13")));
/** One B case face, 1000 × 348 units: the row's own line and direction only, no times, cars or arrival calls. */
export function drawIk56Panel(g: Ink, row: GuideRow, numeralLeft: boolean) {
  rect(g, 0, 0, 1000, 348, "#0b1117");
  const nx = numeralLeft ? 115 : 885,
    tx = numeralLeft ? 240 : 16;
  rect(g, nx - 105, 7, 210, 335, "#1a222d");
  ink(g, row.number, nx, 183, 264, "#f6fcfa", "center", 190, 500);
  rect(g, tx, 16, 745, 86, "#193652");
  rect(g, tx, 16, 13, 86, "#83c536");
  ink(g, row.line.ja, tx + 30, 59, 55, "#fbfffa", "left", 185, 700);
  ink(g, row.code ? `${row.line.en}  ${row.code}` : row.line.en, tx + 225, 59, 44, "#dcecfb", "left", 492, 600);
  if (row.direction?.ja) ink(g, row.direction.ja, tx + 16, 181, 104, "#c8ffb1", "left", 708, 700);
  if (row.direction?.en) ink(g, row.direction.en, tx + 20, 293, 54, "#e7f5ff", "left", 697, 500);
}

/**
 * The rally's departures board. With a guide it is an honest line guide instead (Explorer platforms built from
 * station data); without one it keeps the rally game's own board. The Ikebukuro 5/6 guide hangs as two separate
 * dark cases per board (B) from the kit alone, so its faces carry no `lineGuide` tag; they carry a protect-only
 * `gteki_identity` tag so floating labels stay clear of their printed numbers and directions. Other guide faces
 * are tagged `userData.lineGuide` (±1, the side they face) so a dresser can find them.
 */
export function departures(k: Kit, x: number, z: number, roof: number, guide?: LineGuide) {
  if (guide && isIk56(k, guide)) {
    const rows = (n: string) => guide.rows.find((r) => r.number === n)!;
    for (let i = 0; i < 2; i++) {
      const cx = x + IK56.centres[i]!;
      k.box(cx, 2.79, z, IK56.caseW, IK56.caseH, IK56.caseD, IK56.colour, "paint");
      for (const h of [-1, 1]) k.rod(cx + h * IK56.hanger, (roof + IK56.top) / 2, z, 0.02, roof - IK56.top, 0x66727b);
    }
    for (const s of [-1, 1]) {
      for (const p of ik56Panels(s)) {
        const row = rows(p.number);
        const face = k.face(x + p.cx, 2.79, z + s * 0.109, IK56.screenW, IK56.screenH, s > 0 ? 0 : Math.PI,
          `ik56:${row.number}:${p.numeralLeft ? "l" : "r"}`, (g) => drawIk56Panel(g, row, p.numeralLeft), 768);
        // Kit faces use the unit plane scaled to the screen, so the tag's region is the unit face in local space.
        face.userData.gteki_identity = { front: [0, 0, 1], protectOnly: true, regions: [{ kind: "name", min: [-0.5, -0.5, 0], max: [0.5, 0.5, 0] }] };
      }
    }
    return;
  }
  k.box(x, 2.79, z, 2.76, 0.84, 0.19, 0x171e26, "alloy");
  const key = guide ? "guide:" + guide.rows.map((r) => `${r.number}/${r.line.ja}/${r.direction?.ja ?? ""}`).join("|") : "dep";
  for (const s of [-1, 1]) {
    k.rod(x + s, (roof + 3.17) / 2, z, 0.02, roof - 3.17, 0x66727b);
    const face = k.face(
      x,
      2.79,
      z + s * 0.098,
      2.68,
      0.758,
      s > 0 ? 0 : Math.PI,
      key,
      (g) => {
        if (guide) {
          drawLineGuide(g, guide, 283);
          return;
        }
        rect(g, 0, 0, 1000, 283, "#080f16");
        rect(g, 0, 0, 1000, 54, "#21313b");
        ink(g, "発車ご案内    DEPARTURES", 18, 28, 31, white);
        ink(g, "山手線    JY", 978, 28, 30, green, "right");
        for (let i = 0; i < 2; i++) {
          const y = 107 + i * 85;
          ink(g, i ? "次発" : "先発", 18, y, 52, "#ff8e40");
          ink(g, (k.day ? "17" : "21") + (i ? ":29" : ":25"), 169, y, 62, "#ffce62");
          ink(g, jyDirection(k.spec).ja, 394, y, 55, "#70ff95");
          ink(g, "11 両", 971, y, 43, "#ff9f48", "right");
        }
        ink(g, "LOCAL     •     YAMANOTE LINE                              列車がまいります", 21, 258, 24, "#f7a953");
        for (let j = 54; j < 283; j += 5) rect(g, 0, j, 1000, 1, "#0008");
        for (let j = 0; j < 1000; j += 5) rect(g, j, 54, 1, 229, "#0006");
      },
      1024,
    );
    face.userData.lineGuide = s;
  }
}

// Original graphics for the fictional in-world ad campaign.
export function poster(g: Ink, variant: number) {
  const h = 1460;
  const palettes = [
    ["#181f51", "#536ad1", "#fca572", "#ec5766"],
    ["#00656b", "#8bd9ce", "#fff8bb", "#ef7054"],
    ["#5b1a49", "#dc6287", "#ffdfa4", "#f59343"],
  ];
  const [deep, sky, sun, red] = palettes[variant]!;
  const grad = g.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, deep!);
  grad.addColorStop(0.68, sky!);
  grad.addColorStop(1, sun!);
  g.fillStyle = grad;
  g.fillRect(0, 0, 1000, h);
  g.fillStyle = sun!;
  g.beginPath();
  g.arc(646, 585, 264, 0, Math.PI * 2);
  g.fill();
  for (let j = 0; j < 4; j++) {
    g.fillStyle = [red!, sky!, deep!, "#111b32"][j]!;
    g.beginPath();
    g.moveTo(0, h);
    for (let i = 0; i <= 100; i++)
      g.lineTo(i * 10, 850 + 85 * j + Math.sin(i * 0.065 + j * 4) * 96 + Math.cos(i * 0.16 + j) * 15);
    g.lineTo(1000, h);
    g.fill();
  }
  for (let i = 0; i < 28; i++) {
    const y = 1090 + Math.sin(i * 1.62) * 79,
      h = 42 + ((i * 71) % 163);
    rect(g, i * 38, y - h, 35, h + 115, "#111b32");
    for (let j = 0; j < 3; j++) rect(g, i * 38 + 7, y - h + 13 + j * 21, 8, 6, sun!);
  }
  ink(g, ["街の灯", "旅日和", "花の夜"][variant]!, 61, 165, 163, white, "left", 875, 800);
  ink(g, ["CITY LIGHTS", "FIND YOUR WAY", "BLOOM AT DUSK"][variant]!, 73, 302, 48, white);
  ink(g, "東京散歩", 64, 1290, 83, white);
  ink(g, "TOKYO    /    0" + (variant + 1), 66, 1387, 41, "#b3cddb");
}
export function kiosk(k: Kit, x: number, z: number, blue: boolean) {
  const a = Math.PI / 2,
    body = blue ? 0x187990 : 0x96252c;
  const key = blue ? "soda" : "roast";
  k.box(x, 0.97, z, 0.77, 1.94, 1.42, body, "alloy");
  k.box(x, 0.11, z, 0.8, 0.22, 1.45, 0x202029, "alloy");
  k.box(x + 0.394, 1.309, z, 0.036, 1.06, 1.379, 0xdadfe0);
  k.box(x + 0.415, 1.305, z, 0.02, 1.01, 1.328, 0xb0c5cd, "lit");
  k.face(
    x + 0.409,
    1.862,
    z,
    1.39,
    0.138,
    a,
    key + "top",
    (g) => {
      rect(g, 0, 0, 1000, 100, blue ? "#effdfd" : "#4a1a1d");
      ink(g, blue ? "mizu +" : "BLACK ROAST", 30, 50, 83, blue ? "#069caf" : "#f7e0aa", "left", 521, 900);
      ink(g, blue ? "駅で、ひといき。" : "深煎り珈琲", 706, 56, 38, blue ? "#364c65" : "#fffbe0", "center");
      ink(g, "24h", 946, 55, 37, blue ? "#23829c" : "white", "center");
    },
    768,
  );
  // Bottle shoulders, caps and buttons stand proud of the illuminated shelves.
  const packs = [
    "#d5eeff",
    "#47a15b",
    "#38517b",
    "#e6a325",
    "#e2dad1",
    "#b22138",
    "#22242d",
    "#7fb63e",
    "#e3b69c",
    "#507cd1",
  ];
  const names = ["天然水", "緑茶", "GRAPE", "ゆず", "LATTE", "コーラ", "BLACK", "抹茶", "ミルク", "SODA"];
  for (let row = 0; row < 3; row++) {
    const y = 1.614 - row * 0.33;
    const type = (i: number) => (i + row * 3 + (blue ? 0 : 5)) % 10;
    for (let i = 0; i < 11; i++) {
      const at = z + 0.579 - i * 0.1158,
        n = type(i),
        tall = n !== 4 && n !== 6;
      k.box(
        x + 0.47,
        y - 0.029,
        at,
        0.086,
        tall ? 0.191 : 0.158,
        0.086,
        parseInt(packs[n]!.slice(1), 16),
        "paint",
        0,
        0,
        true,
      );
      k.rod(x + 0.47, y + (tall ? 0.072 : 0.052), at, tall ? 0.035 : 0.043, 0.021, 0xe4eaed);
      if (tall) k.rod(x + 0.47, y + 0.099, at, 0.022, 0.032, n % 3 ? 0xd8ebf3 : 0x216cb3);
      k.box(x + 0.506, y - 0.191, at, 0.034, 0.032, 0.048, row == 2 ? 0xff7941 : 0x39c7ff, "lit");
    }
    k.box(x + 0.46, y - 0.159, z, 0.116, 0.069, 1.311, 0x263538, "alloy");
    k.box(x + 0.46, y + 0.129, z, 0.126, 0.013, 1.316, 0xfff7e0, "lit");
    k.face(
      x + 0.516,
      y - 0.031,
      z,
      1.272,
      0.112,
      a,
      key + "wrap" + row,
      (g) => {
        g.clearRect(0, 0, 1000, 88);
        for (let i = 0; i < 11; i++) {
          const n = type(i),
            u = ((i + 0.5) * 1000) / 11;
          const text = n === 0 || n === 4 || n === 8 ? "#232735" : "#fcf8dc";
          rect(g, u - 29, 0, 58, 89, packs[n]!);
          rect(g, u - 27, 5, 4, 77, "#ffffff55");
          rect(g, u + 19, 0, 9, 88, "#00000029");
          ink(g, names[n]!, u, 36, 24, text, "center", 54, 900);
          ink(g, blue ? "TOKYO" : "GTEKI", u, 62, 11, text, "center", 46);
        }
      },
      1024,
    );
    k.face(
      x + 0.521,
      y - 0.145,
      z,
      1.27,
      0.038,
      a,
      "price" + row,
      (g) => {
        rect(g, 0, 0, 1000, 30, row === 2 ? "#982c19" : "#005e90");
        for (let i = 0; i < 11; i++) {
          const u = ((i + 0.5) * 1000) / 11;
          rect(g, u - 25, 1, 50, 27, "#fbf6dd");
          ink(g, "¥" + (130 + ((i + row) % 4) * 10), u, 14, 20, dark, "center", 47);
        }
      },
      1024,
    );
  }
  for (const side of [-1, 1]) k.box(x + 0.445, 1.353, z + side * 0.686, 0.156, 1.156, 0.038, 0xe3e5e3, "alloy");
  k.box(x + 0.403, 0.599, z - 0.348, 0.052, 0.351, 0.491, 0x1a242b, "alloy");
  k.box(x + 0.441, 0.699, z - 0.384, 0.03, 0.071, 0.256, 0x4abfdb, "lit");
  k.box(x + 0.449, 0.58, z - 0.471, 0.025, 0.029, 0.146, 0x080d1d);
  k.box(x + 0.451, 0.56, z - 0.222, 0.033, 0.151, 0.131, 0x177b85);
  k.face(
    x + 0.465,
    0.554,
    z - 0.215,
    0.12,
    0.12,
    a,
    "card",
    (g) => {
      rect(g, 0, 0, 1000, 1000, "#137b80");
      ink(g, "IC", 500, 496, 552, white, "center");
    },
    96,
  );
  k.box(x + 0.405, 0.285, z, 0.063, 0.228, 0.84, 0x19232a);
  k.box(x + 0.443, 0.295, z, 0.01, 0.12, 0.748, 0x3a4853, "alloy");
  k.face(
    x + 0.399,
    0.599,
    z + 0.29,
    0.654,
    0.196,
    a,
    key + "brand",
    (g) => {
      rect(g, 0, 0, 1000, 300, blue ? "#166a85" : "#72121f");
      ink(g, blue ? "水と、旅を。" : "珈琲 24H", 500, 153, 151, white, "center");
    },
    384,
  );
  k.face(
    x,
    1.169,
    z + 0.713,
    0.735,
    1.386,
    0,
    key + "side",
    (g) => {
      rect(g, 0, 0, 1000, 1890, blue ? "#0c607f" : "#901825");
      ink(g, blue ? "mizu +" : "ROAST", 500, 257, 204, white, "center");
      rect(g, 248, 518, 504, 918, blue ? "#a6e1ef" : "#231821");
      rect(g, 237, 502, 526, 53, "#dbd2b6");
      rect(g, 245, 1400, 510, 44, "#dbd2b6");
      rect(g, 282, 568, 48, 791, "#ffffff30");
      ink(g, blue ? "天然水" : "BLACK", 500, 890, 106, blue ? "#155981" : "#f9e4b7", "center");
      ink(g, "TOKYO", 500, 1030, 70, blue ? "#155981" : "#f9e4b7", "center");
      ink(g, blue ? "東京の水" : "香り、ひろがる。", 500, 1700, 91, white, "center");
    },
    384,
  );
  k.glow(x + 0.55, 1.43, z, 2.05, 1.8, 0x9ee9ff, 0.11);
}
