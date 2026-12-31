import * as T from "three";
import { daytime, Kit, pavement, release, type Platform } from "./kit.ts";
import { departures, ink, kiosk, nameOf, nameplate, overhead, poster, type LineGuide } from "./graphics.ts";
import { train } from "./train.ts";

const steel = 0x536578,
  trim = 0xc2ccd1;
const PI = Math.PI;
export type Block = { x: number; z: number; w: number; d: number };
export const stampZ = -5.4;
export const stampX = (width: number) => width / 2 - 3.76;
const moduleZ = [-30, -24, -18, -12, -6, 0, 6, 12, 18, 24, 30];

export function trackbed(b: Kit, x: number) {
  const span = b.spec.length + 100;
  b.box(x, -0.925, 0, 3.92, 0.3, span, 0x38393f, "asphalt");
  for (let i = -span / 2; i < span / 2; i += 0.66) b.box(x, -0.748, i, 2.58, 0.136, 0.218, 0x655f59);
  for (const side of [-1, 1]) {
    const rx = x + side * 0.553;
    b.box(rx, -0.634, 0, 0.081, 0.156, span, 0x62524a);
    b.box(rx, -0.537, 0, 0.108, 0.059, span, 0xa7a6a3, "alloy");
    for (let i = -span / 2; i < span / 2; i += 0.66) b.box(rx, -0.677, i, 0.31, 0.058, 0.137, 0x454342);
    b.box(x + side * 1.41, -0.552, 0, 0.076, 0.14, span, 0x292e34);
  }
}

function roof(b: Kit, blocks: Block[], inMap: boolean, supports?: { x: number; zs: number[] }, guide?: LineGuide) {
  const { half: h, day } = b,
    length = b.spec.length;
  const paint = day ? 0x337570 : 0x485b70,
    cap = day ? 0xc2d4c2 : 0x9fb6c7;
  const end = length / 2,
    span = h + 0.4,
    top = day ? 4.88 : 4.29;
  const postX = supports?.x ?? (day ? -2 : -0.98);
  const slope = day ? 0.159 : -0.082;
  for (const side of [-1, 1]) {
    b.box(side * span * 0.5, top, 0, span + 0.1, 0.087, length, day ? 0xa4998d : 0x404a58, "paint", side * slope);
    for (let j = 0; j <= span * 3; j++) {
      const x = j * 0.333;
      b.box(x * side, top + (x - span * 0.5) * slope - 0.066, 0, 0.047, 0.095, length, day ? 0xaba08a : 0x53606c, "alloy");
    }
    b.box(span * side, top + span * 0.5 * slope - 0.16, 0, 0.087, 0.391, length, paint, "alloy");
    for (const x of [h * 0.43, h - 0.15]) {
      b.box(x * side, top + (x - span * 0.5) * slope - 0.21, 0, 0.16, 0.291, length, paint, "alloy");
      b.box(x * side, top + (x - span * 0.5) * slope - 0.376, 0, 0.33, 0.049, length, cap, "alloy");
    }
    for (let i = 0; i < 4; i++) {
      const x = (h - 0.89 + 0.092 * i) * side;
      b.box(x, 3.693, 0, 0.05, 0.054, length, i === 2 ? 0xa06434 : 0x303435, "paint");
    }
    for (let z = -end + 1.5; z < end; z += 3) {
      const x = (h - 1.12) * side;
      b.box(x, 3.485, z, 0.35, 0.122, 2.91, 0x505662, "alloy");
      b.box(x, 3.409, z, 0.307, 0.039, 2.85, 0xf9f1da, "lit");
      b.box(x, 3.38, z, 0.016, 0.02, 2.91, 0x838482);
      for (const dz of [-0.98, 0.98]) b.rod(x, 3.72, z + dz, 0.016, 0.48, 0x626e7a);
      if (!inMap) b.glow(x, 3.34, z, 1.85, 0.74, day ? 0xffce87 : 0xb0dcff, 0.102);
    }
    if (day) {
      for (let i = 0; i < 13; i++) b.box(side * (0.25 + i * 0.16), 4.057, 0, 0.105, 0.21, length, 0xb07843, "paint");
    }
    b.box(0.39 * side, 3.755, 0, 0.28, 0.074, length, 0x242c35);
    b.box(0.38 * side, 3.83, 0, 0.085, 0.081, length, 0x151c22);
  }
  const columns = supports?.zs ?? (day ? moduleZ.filter((z) => Math.abs(z) < end - 1) : [-15, -9, -3, 3, 9, 15]);
  for (const z of columns) {
    for (const x of day && !inMap ? [postX, 1.75] : [postX]) {
      for (const side of [-1, 1]) {
        if (x === postX)
          b.box((side * span) / 2, 3.84 + (day ? 0.22 : 0), z, span + 0.05, 0.205, 0.117, paint, "alloy", side * slope);
        if (x === postX)
          b.box((side * span) / 2, 3.751 + (day ? 0.22 : 0), z, span + 0.05, 0.06, 0.23, cap, "alloy", side * slope);
        b.box(x + 0.616 * side, 3.166, z, 1.91, 0.118, 0.17, paint, "alloy", side * 0.745);
        b.box(x + side * 0.146, 1.895, z, 0.043, 3.79, 0.31, paint, "alloy");
        b.box(x, 1.821, z + side * 0.172, 0.319, 3.64, 0.042, paint, "alloy");
      }
      b.box(x, 1.85, z, 0.22, 3.7, 0.16, paint);
      b.box(x, 0.27, z, 0.42, 0.54, 0.48, 0x3c494e, "alloy");
      for (const side of [-1, 1]) {
        for (const y of [0.09, 0.429, 2.516, 2.611, 3.28]) {
          b.box(x + side * 0.13, y, z + 0.203, 0.034, 0.034, 0.042, 0xc3c6bb, "alloy");
        }
        b.box(x, 2.62, z + side * 0.196, 0.34, 0.29, 0.021, 0x253d43, "alloy");
        b.box(x, 2.62, z + side * 0.21, 0.28, 0.19, 0.019, 0xaab2a7);
        for (let i = 0; i < 3; i++) b.box(x, 2.675 - i * 0.05, z + side * 0.224, 0.194, 0.013, 0.018, 0x23313a);
      }
      b.box(x, 0.04, z, 0.595, 0.078, 0.649, 0x384048);
      b.box(x, 1.515, z, 0.344, 1.632, 0.38, 0xe8e9dc);
      b.box(x, 2.276, z, 0.354, 0.14, 0.397, day ? 0x007d69 : 0x80c23d);
      b.rod(x - 0.243, 1.9, z, 0.038, 3.8, 0x788997);
      for (const s of [-1, 1]) {
        b.face(
          x,
          1.54,
          z + s * 0.194,
          0.296,
          1.276,
          s > 0 ? 0 : PI,
          "column",
          (g) => {
            const [ja, , , num] = nameOf(b);
            g.fillStyle = "#edece3";
            g.fillRect(0, 0, 1000, 4311);
            g.fillStyle = "#6db837";
            g.fillRect(90, 120, 820, 830);
            ink(g, "JY", 500, 361, 303, "#112c17", "center");
            ink(g, num, 500, 746, 421, "#112c17", "center");
            [...ja.replace(" ", "")].forEach((c, i) => ink(g, c, 503, 1762 + 1000 * i, 756, "#14212b", "center"));
            ink(g, `${[...ja.replace(" ", "")].join(" ")} 駅`, 500, 3821, 243, "#22503c", "center");
          },
          192,
        );
      }
      for (const s of [-1, 1]) {
        b.face(
          x,
          2.824,
          z + s * 0.208,
          0.342,
          0.143,
          s > 0 ? 0 : PI,
          "stripe",
          (g) => {
            g.fillStyle = "#f1efe0";
            g.fillRect(0, 0, 1000, 420);
            g.fillStyle = "#b73935";
            for (let i = -2; i < 6; i++) {
              const u = i * 230;
              g.beginPath();
              g.moveTo(u, 420);
              g.lineTo(u + 110, 420);
              g.lineTo(u + 425, 0);
              g.lineTo(u + 315, 0);
              g.fill();
            }
          },
          192,
        );
      }
      blocks.push({ x, z, w: 0.56, d: 0.58 });
    }
  }
  const middle = h - 2.04;
  // The Explorer's in-map Ikebukuro 5/6 island: the two-case boards only, one set across the platform by the clock
  // and sets out to both ends where the older green boards hung; the exit signs hang on the west side clear of them.
  const ik56 = inMap && b.spec.station === "ikebukuro" && (b.spec.number === 5 || b.spec.number === 6);
  if (!ik56) {
    for (const z of [-11.7, 6.3, ...(day ? [24.3, -29.7] : [])]) overhead(b, middle, z, 3.8, false);
    departures(b, middle, -0.4, 3.82, guide);
  }
  const clockX = middle - 1.836;
  b.box(clockX, 2.791, -0.4, 0.81, 0.84, 0.228, 0x222731, "alloy");
  b.rod(clockX, 3.513, -0.4, 0.031, 0.66, steel);
  for (const s of [-1, 1]) {
    b.face(
      clockX,
      2.791,
      -0.4 + s * 0.116,
      0.772,
      0.772,
      s > 0 ? 0 : PI,
      "clock",
      (g) => {
        g.fillStyle = "#182625";
        g.fillRect(0, 0, 1000, 1000);
        g.translate(500, 500);
        g.beginPath();
        g.arc(0, 0, 470, 0, PI * 2);
        g.fillStyle = "#cef4d4";
        g.fill();
        g.fillStyle = "#1d332b";
        for (let j = 0; j < 60; j++) {
          g.fillRect(j % 5 ? -4 : -12, -450, j % 5 ? 8 : 24, j % 5 ? 34 : 73);
          g.rotate(PI / 30);
        }
        ink(g, "GTEKI", 0, -175, 51, "#245842", "center");
        g.save();
        g.rotate(((day ? 5.38 : 9.38) * PI) / 6);
        g.fillRect(-19, -238, 38, 293);
        g.restore();
        g.rotate((24 * PI) / 30);
        g.fillRect(-11, -355, 22, 419);
        g.fillStyle = "#a42d21";
        g.beginPath();
        g.arc(0, 0, 22, 0, PI * 2);
        g.fill();
      },
      384,
    );
  }
  overhead(b, ik56 ? -h + 1.95 : day ? 0.16 : -1.87, day ? 11.2 : 4.8, 3.86, true);
  if (day) {
    for (const z of [-19, 0, 16]) overhead(b, -h + 1.95, z, 3.79, true);
    for (const z of ik56 ? [-29.7, -20.26, -1.26, 14.74, 24.3] : [-20.26, -1.26, 14.74]) departures(b, 0.37, z, 3.9, guide);
  }
}

function furnishings(b: Kit, blocks: Block[], inMap: boolean) {
  const h = b.half,
    end = b.spec.length / 2;
  const railX = b.day ? -2 : -0.98;
  for (const z of b.day ? [-21, -9, 9, 21] : [-12, 1]) {
    const x = railX - 0.1;
    if (!inMap) {
      kiosk(b, x, z, z < 0);
      blocks.push({ x, z, w: 1.1, d: 1.45 });
      b.box(x - 0.47, 1.28, z, 0.14, 2.56, 1.52, 0x27323d, "alloy");
      b.face(x - 0.544, 1.34, z, 1.43, 2.09, -PI / 2, "art" + Math.abs(z % 3), (g) => poster(g, Math.abs(z % 3)), 512);
    }
  }
  if (!inMap) {
    const x = b.day ? 1.74 : -1.08,
      z = b.day ? 9.63 : 1;
    if (b.day) {
      kiosk(b, x, z, true);
      kiosk(b, x, z - 1.456, false);
      blocks.push({ x, z: z - 0.728, w: 1.08, d: 2.92 });
    }
    const binZ = z + 1.137;
    b.box(x, 0.52, binZ, 0.592, 1.04, 0.731, 0x38474a, "alloy");
    b.box(x, 0.118, binZ, 0.607, 0.236, 0.745, 0x162729);
    b.box(x, 1.035, binZ, 0.638, 0.056, 0.756, 0x1e292b, "alloy");
    b.face(
      x + 0.304,
      0.813,
      binZ,
      0.719,
      0.408,
      PI / 2,
      "recycle",
      (g) => {
        g.fillStyle = "#243337";
        g.fillRect(0, 0, 1000, 568);
        for (const u of [252, 748]) {
          g.fillStyle = "#bcbcb5";
          g.beginPath();
          g.arc(u, 211, 162, 0, PI * 2);
          g.fill();
          g.fillStyle = "#090c10";
          g.beginPath();
          g.arc(u, 211, 130, 0, PI * 2);
          g.fill();
          ink(g, u < 500 ? "びん・缶" : "ペットボトル", u, 459, 57, "#def5da", "center");
        }
      },
      384,
    );
    b.face(
      x,
      0.57,
      binZ + 0.369,
      0.421,
      0.38,
      0,
      "trash",
      (g) => {
        g.fillStyle = "#1e4f39";
        g.fillRect(0, 0, 1000, 904);
        ink(g, "♻", 500, 346, 564, "white", "center");
        ink(g, "リサイクル", 500, 762, 117, "white", "center");
      },
      192,
    );
    blocks.push({ x, z: binZ, w: 0.66, d: 0.76 });
  }
  // Leave the through stairways and escalators in the full Ikebukuro map clear.
  if (b.day && inMap) return hangingSigns(b);
  for (const z of b.day ? [-15.7, 3.2, 15.3, 26.5] : [-6.1, 6.2]) {
    const x = b.day ? 1.907 : railX - 0.79;
    const face = b.day ? 1 : -1;
    for (let j = 0; j < 4; j++) {
      const at = z + (j - 1.5) * 0.59;
      const color = b.day ? (j === 3 ? 0xd59043 : 0xd58433) : j % 2 ? 0x4a758d : 0x3e586c;
      b.box(x, 0.452, at, 0.418, 0.052, 0.519, color, "alloy");
      b.box(x + face * 0.214, 0.431, at, 0.104, 0.067, 0.516, color, "alloy", -face * 0.29);
      for (let step = 0; step <= 6; step++) {
        const r = (step * PI) / 12;
        b.box(
          x - face * (0.143 + 0.116 * Math.sin(r)),
          0.567 - 0.116 * Math.cos(r),
          at,
          0.044,
          0.048,
          0.52,
          color,
          "alloy",
          face * (r - PI / 2),
        );
      }
      b.box(x - face * 0.289, 0.738, at, 0.062, 0.358, 0.521, color, "alloy", face * 0.177);
      b.box(x - face * 0.318, 0.913, at, 0.073, 0.079, 0.511, color, "alloy", face * 0.177);
      b.box(x, 0.372, at + 0.268, 0.457, 0.043, 0.044, trim, "alloy");
      b.rod(x, 0.215, at, 0.041, 0.39, steel);
      if (j === 0 || j === 3) b.box(x, 0.046, at, 0.479, 0.08, 0.18, 0x343639, "alloy");
    }
    b.box(x, 0.348, z, 0.18, 0.132, 2.33, steel, "alloy");
    blocks.push({ x, z, w: 0.72, d: 2.35 });
  }
  for (const s of [-1, 1]) {
    for (const z of [-end + 2.5, end - 2.5]) {
      const x = s * (h - 1.1);
      if (s === 1) continue;
      nameplate(b, x, 1.951, z, PI / 2, 2.46);
      for (const dz of [-0.94, 0.94]) b.rod(x, 1, z + dz, 0.041, 2.07, trim);
      blocks.push({ x, z, w: 0.18, d: 2.55 });
    }
  }
  hangingSigns(b);
}

function hangingSigns(b: Kit) {
  for (let i = 0; i < 2; i++) {
    const x = b.day ? 2.32 : -0.82,
      z = i ? -14.7 : 9.45;
    nameplate(b, x, 2.754, z, 0, b.day ? 2.74 : 2.06);
    for (const side of [-1, 1]) b.rod(x + side * 0.735, 3.43, z, 0.018, 0.7, steel);
  }
}

function edges(b: Kit) {
  const end = b.spec.length / 2;
  for (const s of [-1, 1]) {
    const x = s * (b.half - 0.773);
    b.box(x, 0.009, 0, 0.336, 0.014, b.spec.length, 0xf7bd39);
    b.box(x + s * 0.34, 0.011, 0, 0.104, 0.02, b.spec.length, 0xedf0eb);
    b.box(x + s * 0.596, 0.009, 0, 0.29, 0.015, b.spec.length, 0x666974, "asphalt");
    for (let z = -end + 0.125; z < end; z += 0.25) {
      for (const dz of [-0.071, 0, 0.071])
        for (const dx of [-0.108, -0.036, 0.036, 0.108])
          b.box(x + dx, 0.019, z + dz, 0.034, 0.014, 0.034, 0xffcd4c, "paint", 0, 0, true);
      b.box(x, 0.016, z + 0.124, 0.336, 0.002, 0.006, 0xbd8629);
    }
    for (let z = -end + 0.6; z < end; z += 1.2) {
      b.box(x + s * 0.542, 0.02, z, 0.098, 0.015, 0.7, 0x252c32);
      if (s === 1 || b.spec.twin) continue;
      const edge = -b.half + 0.104;
      b.box(edge, 0.574, z, 0.103, 1.164, 0.103, 0x69757c, "alloy");
      b.box(edge, 0.58, z, 0.069, 1.022, 1.17, 0x798694, "glass");
      b.box(edge, 1.151, z, 0.152, 0.075, 1.2, 0x97a6a9, "alloy");
      b.box(edge, 0.678, z, 0.09, 0.083, 1.2, 0x9dcc47);
    }
  }
}

function stampDesk(b: Kit, blocks: Block[]) {
  const x = stampX(b.spec.width),
    z = stampZ;
  blocks.push({ x, z, w: 0.82, d: 0.78 });
  b.box(x, 0.505, z, 0.732, 1.01, 0.59, 0x9c3b2c);
  b.box(x, 0.088, z, 0.79, 0.173, 0.68, 0x362c28, "alloy");
  b.box(x, 1.012, z, 0.883, 0.081, 0.782, 0xeac795, "alloy");
  b.box(x, 1.53, z - 0.255, 0.781, 1.028, 0.133, 0x802a22);
  b.face(
    x,
    1.566,
    z - 0.185,
    0.707,
    0.852,
    0,
    "stamp",
    (g) => {
      g.fillStyle = "#fff0cd";
      g.fillRect(0, 0, 1000, 1205);
      ink(g, "駅スタンプ", 500, 157, 163, "#9e2f29", "center", 930);
      g.strokeStyle = "#bd3524";
      g.lineWidth = 19;
      g.beginPath();
      g.arc(500, 618, 329, 0, 2 * PI);
      g.stroke();
      ink(g, nameOf(b)[0].replace(" ", ""), 500, 565, 229, "#a43328", "center");
      ink(g, "JY " + nameOf(b)[3], 500, 778, 109, "#a43328", "center");
      ink(g, "STATION   STAMP", 500, 1080, 81, "#761f17", "center");
    },
    512,
  );
  b.box(x, 1.067, z + 0.141, 0.366, 0.042, 0.302, 0x25232c);
  b.rod(x, 1.154, z + 0.141, 0.071, 0.141, 0xae4828);
  b.box(x, 2.042, z - 0.114, 0.826, 0.065, 0.384, 0xffddb2, "lit");
  b.glow(x, 2.01, z, 1.39, 0.674, 0xffa364, 0.22);
}

/**
 * The honest board an in-map (Explorer) platform gets when its caller passes no guide: the kit's own station, line
 * and platform number, nothing it cannot know (no times, cars, arrivals or direction).
 */
export function kitGuide(spec: Platform): LineGuide {
  const [ja, , en, code] = nameOf({ day: daytime(spec.station), spec });
  return {
    station: { ja: ja.replace(/\s+/g, ""), en },
    rows: [{ number: String(spec.number), line: { ja: "山手線", en: "Yamanote Line" }, code: `JY${code}`, color: "#82c737" }],
  };
}

/**
 * The Explorer's Ikebukuro 5/6 same-island guide: both faces of the Yamanote island, as the station's track data
 * gives them (stations/ikebukuro/data/rail/jr.json platforms 5 and 6: inner loop toward Shinjuku). Track 5 is an
 * origin/terminus track and no dated per-track timetable source is connected, so it keeps the honest guide only:
 * line, platform numbers and direction, no times, cars or arrival calls. Checked 2026-12-31 JST.
 */
export function ik56Guide(spec: Platform): LineGuide {
  const direction = { ja: "内回り・新宿方面", en: "Inner loop toward Shinjuku" };
  return {
    station: kitGuide(spec).station,
    rows: [5, 6].map((number) => ({ ...kitGuide({ ...spec, number }).rows[0]!, direction })),
  };
}

/**
 * `guide` swaps the rally's sample departures (clock times, car count, arrival call) for an honest line guide; an
 * in-map build without one gets `kitGuide`, or `ik56Guide` on Ikebukuro's 5/6 island. The game's own platform (not
 * in-map, no guide) keeps its board.
 */
export function buildPlatform(spec: Platform, inMap = false, reflect = true, supports?: { x: number; zs: number[] }, guide?: LineGuide) {
  const b = new Kit(spec),
    blocks: Block[] = [];
  const stock = train(spec);
  const inMapGuide = spec.station === "ikebukuro" && (spec.number === 5 || spec.number === 6) ? ik56Guide(spec) : kitGuide(spec);
  roof(b, blocks, inMap, supports, guide ?? (inMap ? inMapGuide : undefined));
  furnishings(b, blocks, inMap);
  edges(b);
  const root = b.root;
  if (inMap && !b.day) {
    const tile = pavement(spec, false);
    tile.position.y = 0.003;
    root.add(tile);
  }
  if (!inMap) {
    stampDesk(b, blocks);
    root.add(pavement(spec, reflect));
    b.box(0, -0.286, 0, spec.width, 0.56, spec.length, 0x535560, "asphalt");
    for (const s of [-1, 1]) {
      trackbed(b, s * (b.half + 1.77));
      const z = s * (spec.length / 2 - 0.12);
      // The centre of the outbound end is the walkable concourse stair.
      if (s < 0) continue;
      b.box(0, 0.995, z, spec.width, 0.059, 0.076, 0xa9b2bc, "alloy");
      for (let x = -b.half + 0.12; x < b.half; x += 0.416) b.box(x, 0.51, z, 0.04, 1.01, 0.032, steel);
      b.box(0, 0.48, z, spec.width, 0.116, 0.056, 0xedbb41);
    }
  }
  b.build();
  root.add(stock.root, stock.gates);
  root.name = "Yamanote • " + spec.station;
  return { root, blocks, update: stock.update, dispose: () => release(root) };
}
