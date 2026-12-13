import { contactShadow } from "../explorer/contactShadow.ts";
import { stationSky } from "../../../../stations/shared/yamanote/city.ts";
import * as T from "three";
import { Kit, type Platform, pavement } from "../../../../stations/shared/yamanote/kit.ts";
import { ink, poster } from "../../../../stations/shared/yamanote/graphics.ts";
import { wing, hallLength, wingHeight } from "./passage.ts";

const steel = 0xb4bec3,
  dark = 0x21313b,
  lamp = 0xffebc4,
  gold = 0xe9ad36;
const { inner, outer, lane, shop, shopHalf, crossing, split, start, flight, landing, steps, rise, end, limit } = wing;
const stripe = (b: Kit) => (b.day ? 0xcc9f54 : 0xd12266);
const line = (b: Kit) =>
  b.day ? (["有楽町線", "Yurakucho Line", "Y09"] as const) : (["大江戸線", "Oedo Line", "E27"] as const);

function sign(b: Kit, x: number, y: number, z: number, index: number, back = false) {
  const exit = index === 8,
    metro = index === 9;
  const [ja, en, code] = exit
    ? ["西口", "West Exit", "1F"]
    : metro
      ? line(b)
      : [b.day ? "食の小径" : "夜の小径", "Food Hall", "JR"];
  const dir = back ? -1 : 1;
  b.box(x, y, z, 3.88, 0.79, 0.16, dark, "alloy");
  for (const side of [-1, 1]) b.rod(x + side * 1.31, y + 0.54, z, 0.02, 0.4, steel);
  b.face(x, y, z + dir * 0.084, 3.8, 0.72, back ? Math.PI : 0, "connection" + index, (g) => {
    const bg = exit ? "#ffcb30" : "#14202a",
      fg = exit ? "#151c1d" : "#ffffff";
    g.fillStyle = bg;
    g.fillRect(0, 0, 1000, 192);
    ink(g, "↑", 91, 87, 132, fg, "center");
    ink(g, ja, 197, 67, 85, fg);
    ink(g, en, 200, 149, 45, fg);
    g.fillStyle = exit ? "#16202a" : metro ? (b.day ? "#b8914d" : "#be1b5c") : "#33774c";
    g.fillRect(758, 0, 242, 192);
    ink(g, code, 879, 93, 81, "white", "center");
  }).userData.destination = index;
}

// A passage right through a shop links the two main walks. Spines, sleeves
// and labels are instanced. A single painted jacket is shared by each edition.
function shopfront(b: Kit) {
  const title = b.day ? "旅 の 書 店" : "夜 の レ コ ー ド",
    latin = b.day ? "TRAVEL  BOOKS" : "NIGHT  RECORDS";
  const palette = [0x314f5d, 0xeabc53, 0xe38059, 0x327976, 0xceccc1, 0xb44735, 0x3d4255];
  const wood = b.day ? 0x865031 : 0x553736;
  const wall = shop + shopHalf;
  for (const s of [-1, 1]) {
    const z = -shop - s * shopHalf;
    b.box(0, 1.55, z - s * 0.35, inner * 2, 3.1, 0.7, wood);
    for (let i = -4; i <= 4; i++) {
      const x = i * 1.25;
      b.box(x - 0.62, 1.18, z - s * 0.17, 0.056, 2.36, 0.44, wood);
      for (let j = 0; j < 5; j++) {
        const y = 0.19 + j * 0.417;
        b.box(x, y, z - s * 0.18, 1.24, 0.045, 0.47, 0xc68e59);
        b.box(x, y - 0.034, z - s * 0.033, 1.2, 0.014, 0.035, lamp, "lit");
        if (j === 3 || (!b.day && j === 2)) {
          for (let k = -1; k <= 1; k++) {
            const n = ((i + 5) * 7 + j * 11 + (k + 2) * 5) % 9;
            const jacket = b.face(
              x + k * 0.37,
              y + 0.201,
              z + s * 0.014,
              b.day ? 0.237 : 0.342,
              0.344,
              s > 0 ? 0 : Math.PI,
              "cover" + n,
              (g) => {
                if (b.day) {
                  poster(g, n % 3);
                  if (n >= 3) {
                    g.fillStyle = n > 5 ? "#192e49" : "#fcf1d7";
                    g.fillRect(0, 0, 1000, 435);
                    ink(
                      g,
                      ["瀬戸内", "京都散歩", "東 京", "冬の旅", "北 海 道", "星の森"][n - 3]!,
                      500,
                      236,
                      187,
                      n > 5 ? "white" : "#162936",
                      "center",
                      930,
                    );
                  }
                } else {
                  if (n >= 3) {
                    const tone = ["#ecd1a6", "#313556", "#d18462", "#386481", "#f5e9db", "#26241f"][n - 3]!;
                    const fg = n % 2 === 0 ? "#ffca94" : "#101826";
                    g.fillStyle = tone;
                    g.fillRect(0, 0, 1000, 1010);
                    for (let i = 0; i < 9; i++) {
                      g.fillStyle = i % 3 === 0 ? "#ea6953" : fg;
                      g.fillRect(40 + i * 103, 495 - 345 * Math.sin(i * 0.37 + n), 77, 313);
                    }
                    ink(g, ["ECHO", "SLOW", "BLUE", "MONO", "SKY", "TOKYO"][n - 3]!, 46, 138, 160, fg);
                    return;
                  }
                  g.fillStyle = ["#b83c36", "#2c626a", "#faad41"][n]!;
                  g.fillRect(0, 0, 1000, 1010);
                  for (let r = 400; r > 10; r -= 10) {
                    g.fillStyle = r < 128 ? "#eac48a" : r % 40 === 0 ? "#333542" : "#1a1b22";
                    g.beginPath();
                    g.arc(580, 443, r, 0, Math.PI * 2);
                    g.fill();
                  }
                  ink(g, ["BLUE HOUR", "NEON", "CAFÉ JAZZ"][n]!, 30, 910, 113, "white");
                }
              },
              192,
            );
            jacket.userData.destination = 6;
          }
        } else {
          for (let k = 0; k < 16; k++) {
            const c = (i + 8) * 13 + j * 3 + k * 11 + ((i * j + k * k) % 11);
            const h = b.day ? 0.232 + 0.019 * (c % 7) : 0.327;
            b.box(
              x + (k - 7.5) * 0.073,
              y + 0.023 + h / 2,
              z - s * 0.152,
              0.068,
              h,
              0.305,
              palette[(c + k * 5 + j * j) % 7]!,
            );
            if (k % 3 === 0) b.box(x + (k - 7.5) * 0.073, y + 0.11, z + s * 0.004, 0.061, 0.031, 0.014, 0xeee4ce);
          }
        }
      }
    }
    for (const x of [-4.6, -2.3, 2.3, 4.6]) {
      b.face(
        x,
        1.46,
        z + s * 0.061,
        0.58,
        0.122,
        s > 0 ? 0 : Math.PI,
        "shelfTag" + Math.abs(x),
        (g) => {
          g.fillStyle = "#f7dcab";
          g.fillRect(0, 0, 1000, 212);
          const labels = b.day ? ["旅 行  /  TRAVEL", "新 刊  /  NEW"] : ["新 譜  /  NEW", "洋 楽  /  ROCK"];
          ink(g, labels[Math.abs(x) > 3 ? 0 : 1]!, 500, 111, 129, "#322318", "center", 936);
        },
        160,
      );
    }
    b.box(0, 2.63, z - s * 0.1, inner * 2, 0.66, 0.32, dark);
    b.face(0, 2.63, z + s * 0.066, 3.21, 0.48, s > 0 ? 0 : Math.PI, "brand", (g) => {
      g.fillStyle = "#17282f";
      g.fillRect(0, 0, 1000, 152);
      ink(g, title, 300, 74, 73, "#ffe3af", "center", 530);
      ink(g, latin, 793, 74, 36, "#fbd497", "center", 395);
    }).userData.destination = 6;
    b.box(s * inner, 2.75, -shop, 0.16, 0.68, 2 * shopHalf, dark);
    b.face(s * (inner + 0.086), 2.75, -shop, 3.6, 0.58, (s * Math.PI) / 2, "shop", (g) => {
      g.fillStyle = "#17282f";
      g.fillRect(0, 0, 1000, 162);
      ink(g, title, 500, 83, 87, "#ffe3af", "center");
    }).userData.destination = 6;
  }
  for (let i = -9; i <= 9; i++) {
    b.box(0.61 * i, 0.009, -shop, 0.606, 0.018, 2 * shopHalf, i % 3 ? 0x9b693d : 0x8d5a34);
    if (i % 2 === 0) {
      b.box(i * 0.61, 3, -shop, 0.07, 0.2, 2 * shopHalf, wood);
      for (const s of [-1, 1]) b.rod(i * 0.61, 2.84, -wall + shopHalf + s * 1.52, 0.106, 0.19, 0xf0b861);
    }
  }
}

function gallery(b: Kit) {
  const mid = (hallLength + split) / 2;
  b.box(0, 3.21, -mid, 2 * outer + 0.24, 0.22, split - hallLength, 0xb7b8b4);
  for (const [a, d] of [
    [hallLength, shop - shopHalf],
    [shop + shopHalf, crossing],
    [split, end],
  ] as const) {
    b.box(0, 1.55, -(a + d) / 2, 2 * inner, 3.1, d - a, 0x5c4840);
    for (const s of [-1, 1]) {
      for (const y of [0.18, 1.12, 2.34]) b.box(s * inner, y, -(a + d) / 2, 0.043, 0.074, d - a, 0xdfb77c, "alloy");
      if (a >= split) continue;
      for (let j = 0; j < 18; j++)
        b.box(s * inner, 1.54, -a - ((d - a) * (j + 0.5)) / 18, 0.065, 3.07, 0.075, 0x97613d);
    }
  }
  for (const s of [-1, 1]) {
    const x = s * lane;
    b.box(s * (outer + 0.11), 1.6, -mid, 0.22, 3.2, split - hallLength, 0xcbcbc4);
    b.box(s * outer, 0.18, -mid, 0.05, 0.36, split - hallLength, dark, "alloy");
    b.box(s * outer, 2.32, -mid, 0.06, 0.19, split - hallLength, s > 0 ? stripe(b) : gold);
    for (let j = 0; j < 15; j++) {
      const z = -hallLength - (j + 0.5) * 1.8;
      b.box(s * outer, 1.32, z, 0.065, 2.08, 0.028, steel, "alloy");
      b.box(x, 3.053, z, outer - inner, 0.092, 0.044, steel, "alloy");
      if (j % 3 === 1) {
        for (let k = -1; k <= 1; k++) {
          const n = ((j / 3) | 0) + k + 2;
          b.box(s * outer, 1.31, z + k * 1.11, 0.15, 1.55, 1.085, dark, "alloy");
          b.face(
            s * (outer - 0.082),
            1.31,
            z + k * 1.11,
            1,
            1.46,
            (-s * Math.PI) / 2,
            "travel" + (n % 3),
            (g) => poster(g, n % 3),
            320,
          );
        }
      }
    }
    for (const dx of [-1.86, 1.86]) {
      b.box(x + dx, 3.046, -mid, 0.39, 0.13, split - hallLength, dark);
      b.box(x + dx, 2.974, -mid, 0.19, 0.023, split - hallLength, s < 0 ? lamp : 0xd4faff, "lit");
    }
    for (let i = -5; i <= 5; i++) b.box(x + i * 0.264, 3.04, -mid, 0.059, 0.12, split - hallLength, 0x63574f);
    for (const depth of [hallLength + 0.24, split - 0.37]) {
      sign(b, x, 2.57, -depth, s < 0 ? 8 : 9);
      sign(b, x, 2.57, -depth - 0.24, 3, true);
    }
    b.box(x, 0.006, -(start + hallLength - 0.85) / 2, 0.32, 0.012, start - hallLength + 0.85, gold);
    for (const i of [-1, 0, 1])
      b.box(x + i * 0.1, 0.016, -(start + hallLength - 0.85) / 2, 0.034, 0.01, start - hallLength + 0.85, 0xffcc55);
    b.box(s * 5.76, 0.008, -62.57, 0.32, 0.016, 2.74, gold);
    b.box(s * 7.2, 0.008, -63.91, 3.19, 0.016, 0.32, gold);
  }
  b.box(0, 0.008, -87.3, 2 * lane, 0.016, 0.32, gold);
  for (const s of [-1, 1]) for (const z of [-87.3, -63.91, -95.6]) b.box(s * lane, 0.017, z, 0.64, 0.02, 0.6, 0xffcb43);
  for (let j = -5; j <= 5; j++) {
    b.box(j, 3, -87.3, 0.1, 0.24, 9, 0x623d2a);
    b.box(j, 2.873, -87.3, 0.028, 0.023, 8.8, lamp, "lit");
  }
}

// Lit enamel route ribbons are decorative, not a network map.
function junction(b: Kit) {
  const z = -split;
  for (let i = -24; i <= 24; i++) b.box(i * 0.238, 1.54, z + 0.042, 0.146, 3.08, 0.09, 0x986644);
  b.box(0, 1.54, z + 0.1, 10.9, 2.84, 0.116, dark, "alloy");
  b.face(
    0,
    1.54,
    z + 0.163,
    10.72,
    2.69,
    0,
    "junction",
    (g) => {
      const tint = b.day ? "#edb450" : "#f04082";
      const sky = g.createLinearGradient(0, 0, 0, 250);
      sky.addColorStop(0, b.day ? "#093e47" : "#21264e");
      sky.addColorStop(1, b.day ? "#187b75" : "#453976");
      g.fillStyle = sky;
      g.fillRect(0, 0, 1000, 252);
      for (let j = 0; j < 32; j++) {
        g.strokeStyle = j % 3 ? "#a0d7cf" : "#e5c074";
        g.globalAlpha = 0.32;
        g.lineWidth = 0.7;
        g.beginPath();
        g.arc(500, 290, 106 + j * 7, Math.PI, 2 * Math.PI);
        g.stroke();
      }
      g.globalAlpha = 1;
      for (let i = 0; i < 3; i++) {
        g.strokeStyle = ["#fedd7f", tint, "#f2eee4"][i]!;
        g.lineWidth = 6;
        g.beginPath();
        g.moveTo(0, 40 + i * 13);
        g.lineTo(196, 40 + i * 13);
        g.lineTo(335, 179 + i * 13);
        g.lineTo(667, 179 + i * 13);
        g.lineTo(807, 39 + i * 13);
        g.lineTo(1000, 39 + i * 13);
        g.stroke();
        for (const x of [76, 190, 813, 919]) {
          g.beginPath();
          g.arc(x, 40 + i * 13, 4.2, 0, 2 * Math.PI);
          g.fillStyle = "white";
          g.fill();
        }
      }
      ink(g, b.day ? "池 袋" : "新 宿", 500, 88, 78, "#fffaf0", "center");
      ink(g, b.day ? "I K E B U K U R O" : "S H I N J U K U", 500, 148, 20, "#ffe0b5", "center");
      ink(g, "← 西口", 141, 139, 43, "#ffdb53", "center");
      ink(g, "West Exit", 141, 188, 24, "#fff6e3", "center");
      ink(g, line(b)[0] + " →", 850, 139, 38, "#fff", "center");
      ink(g, line(b)[1], 850, 188, 22, "#fff", "center");
    },
    1536,
  ).userData.destination = 7;
  for (const h of [0.16, 2.92]) b.box(0, h, z + 0.18, 10.9, 0.035, 0.088, lamp, "lit");
  // Reverse view, for travellers coming back from the street or Metro.
  b.box(0, 1.52, -crossing, 2 * inner, 3.08, 0.09, 0x314b52);
  sign(b, 0, 2.53, -crossing - 0.19, 3, true);
  for (let i = -3; i <= 3; i++) {
    b.box(i * 1.43, 1.16, -crossing - 0.064, 1.31, 1.86, 0.08, dark);
    b.face(
      i * 1.43,
      1.16,
      -crossing - 0.11,
      1.19,
      1.738,
      Math.PI,
      "travel" + ((i + 3) % 3),
      (g) => poster(g, (i + 3) % 3),
      320,
    );
  }
}

function stairs(b: Kit, s: number) {
  const x = s * lane,
    up = -s,
    tint = s < 0 ? gold : stripe(b);
  const run = flight / steps;
  b.box(x, 3.21, -(split + start) / 2, 5.5, 0.22, start - split + 0.04, 0xd7d2c9);
  for (const edge of [-1, 1]) {
    b.box(x + edge * 2.48, 1.54, -(split + start) / 2, 0.54, 3.12, start - split, 0xb8bbbd);
    b.box(x + edge * 2, 3, -(split + start) / 2, 0.16, 0.12, start - split, lamp, "lit");
  }
  // Vertical ends keep the runs flush with both landings. Sloping boxes
  // would jut beyond the last tread into the playable area.
  for (const edge of [-1, 1]) {
    b.box(x + edge * 2.37, 1.55 + up * rise, -(start + end) / 2, 0.28, 7.8, end - start, 0xcbcac0);
  }
  for (let i = 0; i < 2; i++) {
    const a = start + i * (flight + landing);
    for (let j = 0; j < steps; j++) {
      const at = a + (j + 0.5) * run;
      const y = wingHeight(x, at);
      b.box(x, y - 0.128, -at, 4.51, 0.256, run + 0.005, 0x9c9c98);
      b.box(x, y + 0.004, -at + up * (run / 2 - 0.027), 4.51, 0.02, 0.054, 0x394751, "alloy");
      for (const side of [-1, 1]) b.box(x + side * 1.88, y + 0.015, -at, 0.29, 0.016, 0.044, 0xffdb88, "lit");
    }
    const at = a + flight / 2;
    const y = wingHeight(x, at);
    const length = Math.hypot(flight, rise),
      tilt = up * Math.atan2(rise, flight);
    const section = (at: number, y: number, length: number, tilt: number) => {
      b.box(x, y + 3.38, -at, 5.12, 0.22, length + 0.16, 0x757c81, "paint", 0, 0, false, tilt);
      for (const edge of [-1, 1]) {
        const rail = x + edge * 2.1;
        for (const [offset, height, w, color] of [
          [1.41, 0.17, 0.28, tint],
          [0.85, 0.069, 0.59, steel],
          [0.64, 0.049, 0.55, steel],
          [0.13, 0.18, 0.29, dark],
        ] as const) {
          b.box(
            x + edge * 2.36,
            y + offset,
            -at,
            w,
            height,
            length + 0.018,
            color,
            height < 0.1 ? "alloy" : "paint",
            0,
            0,
            false,
            tilt,
          );
        }
        b.box(rail, y + 3.135, -at, 0.162, 0.066, length + 0.1, lamp, "lit", 0, 0, false, tilt);
      }
    };
    section(at, y, length, tilt);
    if (i === 0) {
      const mid = a + flight + landing / 2;
      section(mid, rise * up, landing, 0);
      b.box(x, rise * up - 0.13, -mid, 4.51, 0.26, landing, 0xa9a7a0);
      b.box(x, rise * up + 0.008, -mid, 4.31, 0.016, 0.32, gold);
    }
  }
  // Cap the top and bottom of the inclined soffit without blocking the view.
  b.box(x, 3.35, -start, 5, 0.54, 0.41, dark);
  b.box(x, up * 2 * rise + 3.29, -end, 5, 0.4, 0.43, dark);
}

// The Metro is a scenic endpoint. Platform screens stay shut as trains pass.
function metro(spec: Platform) {
  const b = new Kit(spec, true),
    train = new Kit(spec, true);
  const color = stripe(b),
    [ja, en, code] = line(b);
  const name = b.day ? "池 袋" : "新 宿";
  const cx = (outer + 0.32) / 2,
    length = limit - end,
    mid = -(end + limit) / 2;
  const floor = pavement({ ...spec, width: outer - 0.32, length }, false, {
    courtStart: 30,
    monumentAt: 40,
    marketAt: 50,
  });
  floor.position.set(cx, 0, mid);
  b.root.add(floor);
  b.box(cx, 3.49, mid - 2, outer + 0.7, 0.25, length + 4.4, 0xa4b2b3);
  b.box(3.36, 1.67, -end + 0.12, 6.18, 3.4, 0.24, 0xe6e4d8);
  b.box(11.17, 1.67, -end + 0.12, 0.66, 3.4, 0.24, 0xe6e4d8);
  sign(b, lane, 2.74, -end - 0.51, 3, true);
  for (const x of [0.19, outer + 0.13]) {
    b.box(x, 1.71, mid - 2, 0.26, 3.45, length + 4, 0xcad3d1);
    for (const h of [0.22, 2.36]) b.box(x, h, mid, 0.31, 0.21, length, color);
    for (let i = 0; i < 8; i++) b.box(x, 1.66, -end - i * 1.29, 0.33, 3.39, 0.044, dark, "alloy");
    for (const dz of [-2.61, 0, 2.61]) {
      const n = dz < 0 ? 0 : dz === 0 ? 1 : 2,
        s = Math.sign(cx - x);
      b.box(x + s * 0.18, 1.33, mid + dz, 0.11, 1.68, 1.19, dark, "alloy");
      b.face(x + s * 0.24, 1.33, mid + dz, 1.1, 1.606, (s * Math.PI) / 2, "ad" + n, (g) => poster(g, n), 320);
    }
  }
  for (let i = 0; i < 13; i++) b.box(0.66 + i * 0.84, 3.33, mid, 0.065, 0.135, length, dark, "alloy");
  for (let i = 0; i < 5; i++) {
    const z = -end - i * 1.99 - 0.46;
    b.box(cx, 3.25, z, outer, 0.17, 0.38, steel, "alloy");
    b.box(cx, 3.155, z, outer - 0.36, 0.038, 0.227, 0xd5f4ff, "lit");
  }
  b.box(cx, 1.27, -119, 46, 6, 0.24, 0x485355);
  b.box(cx, 1.25, -118.86, 46, 0.37, 0.06, color);
  for (let k = -3; k <= 3; k++) {
    b.box(cx + 4 * k, 1.46, -118.52, 0.36, 4.1, 0.66, dark);
    b.box(cx + 4 * k, 2.86, -118.16, 2.93, 0.083, 0.08, lamp, "lit");
  }
  b.box(cx, -0.16, -116.9, 42, 0.25, 4.2, 0x1e2931);
  b.box(cx, 0.014, -limit + 0.52, outer - 0.32, 0.028, 0.36, gold);
  for (let i = 0; i < 72; i++) b.box(0.4 + i * 0.154, 0.036, -limit + 0.52, 0.046, 0.015, 0.23, 0xffcf67);
  for (let i = 0; i < 4; i++) {
    const x = cx + 2.74 * (i - 1.5);
    b.box(x, 0.48, -limit - 0.13, 2.73, 0.93, 0.31, 0xced8d7, "alloy");
    b.box(x, 0.62, -limit + 0.038, 2.74, 0.106, 0.024, color);
    b.box(x, 1.14, -limit - 0.135, 2.68, 0.45, 0.05, 0x8bacb8, "glass");
    b.box(x, 1.37, -limit - 0.11, 2.74, 0.09, 0.136, dark, "alloy");
    b.box(x - 1.3, 0.69, -limit - 0.1, 0.17, 1.41, 0.37, steel, "alloy");
    b.box(x - 1.3, 1.405, -limit - 0.034, 0.106, 0.029, 0.21, 0x7afe97, "lit");
  }
  // Hanging bilingual station board and a line-coloured route lozenge.
  b.box(cx, 2.58, -113.73, 4.56, 0.855, 0.18, dark);
  for (const offset of [-1.84, 1.84]) b.rod(cx + offset, 3.2, -113.73, 0.027, 0.54, steel);
  b.face(
    cx,
    2.58,
    -113.634,
    4.46,
    0.757,
    0,
    "station",
    (g) => {
      const accent = b.day ? "#b58b44" : "#c91359";
      g.fillStyle = "#f4f4ed";
      g.fillRect(0, 0, 1000, 171);
      g.fillStyle = accent;
      g.fillRect(0, 147, 1000, 24);
      g.beginPath();
      g.arc(96, 73, 60, 0, Math.PI * 2);
      g.fill();
      ink(g, code, 96, 74, 49, "white", "center");
      ink(g, name, 380, 51, 69, "#14232d", "center");
      ink(g, b.day ? "Ikebukuro" : "Shinjuku", 380, 113, 38, "#11222d", "center");
      ink(g, ja, 782, 49, 49, "#11222d", "center");
      ink(g, en, 782, 108, 34, "#253b41", "center");
    },
    1024,
  );
  for (let j = -6; j <= 6; j++) {
    const x = j * 4.71;
    train.box(x, 1.58, -118.44, 4.7, 3.17, 0.2, 0xdde4dc);
    train.box(x, 2.44, -118.32, 4.7, 0.1, 0.05, 0xfff3de, "lit");
    train.box(x, 0.48, -115.88, 4.7, 1.02, 0.12, steel, "alloy");
    train.box(x, 2.59, -115.88, 4.7, 0.85, 0.12, steel, "alloy");
    train.box(x, 0.82, -115.8, 4.69, 0.19, 0.042, color);
    train.box(x, 2.34, -115.8, 4.69, 0.12, 0.042, color);
    train.box(x, 1.57, -115.86, 4.69, 1.24, 0.043, 0xd1ebff, "glass");
    train.box(x, 0.69, -117.84, 4.65, 0.75, 0.52, b.day ? 0x267b87 : 0xb75477);
    for (const side of [-1, 1]) {
      train.box(x + side * 1.89, 1.56, -115.86, 0.29, 1.29, 0.17, steel, "alloy");
      train.box(x + side * 0.349, 1.26, -115.79, 0.697, 2.43, 0.16, dark, "alloy");
      train.box(x + side * 0.343, 1.27, -115.69, 0.632, 2.38, 0.053, steel, "alloy");
      train.box(x + side * 0.343, 1.62, -115.65, 0.49, 0.94, 0.04, 0x233840);
      train.rod(x + side * 1.52, 1.32, -117, 0.027, 2.57, steel);
      train.box(x + side * 1.35, 2.28, -116.42, 0.036, 0.46, 0.041, 0xefeedf);
      train.box(x + side * 1.35, 2.05, -116.42, 0.187, 0.061, 0.064, gold);
    }
  }
  const cars = train.build();
  b.root.add(cars);
  const root = b.build();
  root.position.y = -rise * 2;
  return {
    root,
    update(t: number) {
      // Dwell, accelerate, clear the tunnel, then brake on the next approach.
      const f = t % 24;
      cars.position.x = cx + (f < 8 ? 0 : f < 16 ? 0.76 * (f - 8) ** 2 : -0.76 * (24 - f) ** 2);
    },
  };
}

// Taxi rank at street level. Local origin is at the head of the west stairs.
function street(spec: Platform, hdr: boolean, eye: T.Camera) {
  const b = new Kit(spec);
  const cx = -(outer + 0.32) / 2,
    w = outer - 0.32,
    depth = limit - end,
    rear = lane + cx;
  b.root.add(stationSky(b.day));
  const sidewalk = pavement({ ...spec, width: 64, length: 26 }, hdr);
  sidewalk.position.z = -13;
  const draw = sidewalk.onBeforeRender;
  sidewalk.onBeforeRender = function (renderer, scene, camera, geometry, material, group) {
    if (camera === eye) draw.call(this, renderer, scene, camera, geometry, material, group);
  };
  b.root.add(sidewalk);
  // Paving joints, curb stones and the guardrail enclose the playable terrace.
  for (let j = 0; j < 11; j++) b.box(0, 0.006, -0.04 - j * 0.96, 38, 0.012, 0.018, 0x4c5054);
  for (let j = -12; j <= 12; j++) {
    b.box(j * 1.2, 0.006, -depth / 2, 0.025, 0.012, depth, 0x484c53);
    b.box(j * 1.2, 0.062, -depth - 0.15, 1.18, 0.124, 0.31, 0x989591);
    b.box(j * 2, 0.015, -14.35, 1.08, 0.02, 0.13, 0xfdf0c6);
  }
  for (let i = 0; i < 11; i++) b.box(-7, 0.011, -10.64 - i * 0.76, 3.88, 0.017, 0.43, 0xe1deda);
  for (const side of [-1, 1]) {
    for (let i = 0; i <= 6; i++) b.rod(side * (w / 2 + 0.082), 0.49, (-depth * i) / 6, 0.059, 0.984, steel);
    for (const y of [0.29, 0.91]) {
      b.box(side * (w / 2 + 0.082), y, -depth / 2, 0.062, 0.063, depth, steel, "alloy");
      b.box(side * (w / 2 + 0.082), y, -depth / 2, 0.066, 0.018, depth, lamp, "lit");
    }
  }
  for (let j = -4; j <= 4; j++) {
    const x = j * 1.43;
    b.rod(x, 0.44, -depth - 0.036, 0.083, 0.87, dark);
    b.rod(x, 0.76, -depth - 0.036, 0.091, 0.068, gold);
    if (Math.abs(j) < 4) b.box(x, 0.45, -depth - 0.053, 1.47, 0.56, 0.025, 0x536178, "glass");
  }
  b.box(0, 0.872, -depth - 0.03, 11.65, 0.058, 0.056, steel, "alloy");
  // Entrance pavilion and back wall. The opening between the reveals matches the flight.
  for (const [left, right] of [
    [-19, -rear - 2.2],
    [-rear + 2.2, 19],
  ] as const) {
    const x = (left + right) / 2;
    b.box(x, 1.71, 0.32, right - left, 3.46, 0.64, 0x475065, "alloy");
    b.box(x, 1.65, 0.013, right - left, 2.7, 0.04, 0x1f373b);
    b.box(x, 2.98, -0.034, right - left, 0.065, 0.071, lamp, "lit");
    for (let i = left + 0.12; i < right; i += 0.27) b.box(i, 1.65, -0.022, 0.055, 2.71, 0.13, 0xb28155);
  }
  b.box(0, 3.53, 0.93, 40, 0.39, 6.32, dark, "alloy");
  b.box(0, 3.29, -2.08, 40, 0.06, 0.17, 0xffe5a2, "lit");
  for (let i = -9; i <= 9; i++) b.box(i, 3.29, -1, 0.13, 0.12, 2.04, steel, "alloy");
  sign(b, -rear, 2.71, -0.74, 3, true);
  b.box(-rear, 0.013, -2.1, 0.32, 0.019, 4.2, gold);
  b.box(0, 0.013, -4.2, w, 0.018, 0.32, gold);
  // Layered facades, light boxes and deep windows above the shop fronts.
  const brands = b.day
    ? ["喫茶 あかね", "西口書房", "LUMIÈRE", "池袋音楽堂", "百貨店"]
    : ["珈琲 夜汽車", "新宿電器", "HOTEL  SORA", "夜明け食堂", "星光ビル"];
  const palette = ["#9f3538", "#14796d", "#193957", "#c6572a", "#523774"];
  for (let i = -7; i <= 7; i++) {
    const x = i * 7.9 + 1.78,
      k = (i + 7) % 5,
      rows = 3 + (((i + 18) * 13) % 7);
    const z = i === 0 ? -49 : -22 - ((i + 11) % 3) * 1.14;
    const color = b.day ? [0x987764, 0x706b6a, 0xb3a998][k % 3]! : [0x273449, 0x18223b, 0x303c54][k % 3]!;
    b.box(x, rows * 1.55 + 1.9, z - 4.1, 7.88, rows * 3.1 + 4.4, 8.2, color);
    for (let j = 0; j < rows; j++) {
      b.box(x, 5.83 + j * 3.1, z + 0.018, 7.58, 2.14, 0.06, 0x10202d);
      for (let p = -2; p <= 2; p++) {
        const lit = Math.cos(i * 48.3 + p * 18.3 + j * 6.69) > 0.15;
        b.box(
          x + p * 1.49,
          5.83 + j * 3.1,
          z + 0.077,
          1.36,
          1.86,
          0.063,
          lit ? ((p + j) % 3 ? 0xffdeb3 : 0xbbe7ff) : 0x26334c,
          lit ? "lit" : "alloy",
        );
        b.box(x + p * 1.49, 5.79 + j * 3.1, z + 0.14, 0.034, 1.86, 0.083, dark);
      }
      b.box(x, 4.74 + j * 3.1, z + 0.14, 7.78, 0.12, 0.41, steel, "alloy");
    }
    b.box(x, rows * 3.1 + 4.61, z - 3, 4.56, 1.14, 3.31, 0x364756);
    if (Math.abs(i) > 4) continue;
    // Small displays and striped canopies distinguish the street-level shops.
    b.box(x, 1.42, z + 0.26, 7.71, 2.86, 0.44, 0xf6c883, "lit");
    for (let a = -9; a <= 9; a++) {
      b.box(
        x + a * 0.404,
        2.7,
        z + 1.1,
        0.4,
        0.09,
        1.29,
        a % 2 ? 0xf1deba : b.day ? 0x26555c : 0x943533,
        "paint",
        0,
        0,
        false,
        0.29,
      );
      b.box(x + a * 0.404, 2.41, z + 1.7, 0.401, 0.27, 0.039, a % 2 ? 0xf1deba : b.day ? 0x26555c : 0x943533);
    }
    for (let k = -6; k <= 6; k++) {
      b.box(x + k * 0.593, 1.41, z + 0.53, 0.068, 2.76, 0.13, dark);
      b.box(x + k * 0.593, 0.65, z + 0.6, 0.51, 1.17, 0.14, [0x302e2b, 0x6e3a33, 0x393e46][(k + 6) % 3]!);
    }
    for (let j = -2; j <= 2; j++) {
      b.box(x + j * 1.34, 1.67, z + 0.61, 0.88, 0.59, 0.09, (j + i) % 2 ? 0x593430 : 0xb03d36);
      for (let n = -1; n <= 1; n++) b.box(x + j * 1.34 + n * 0.239, 1.69, z + 0.68, 0.15, 0.28, 0.07, lamp, "lit");
    }
    b.box(x, 3.46, z + 0.5, 7.83, 1.49, 0.94, dark);
    b.face(
      x,
      3.46,
      z + 0.98,
      7.69,
      1.36,
      0,
      "brand" + k,
      (g) => {
        g.fillStyle = palette[k]!;
        g.fillRect(0, 0, 1000, 178);
        ink(g, brands[k]!, 500, 88, 105, "white", "center", 900);
      },
      640,
    );
    b.box(x - 3.26, 8.61, z + 0.92, 1.36, 8.13, 0.47, 0xf9dfc2, "lit");
    b.face(
      x - 3.26,
      8.61,
      z + 1.164,
      1.3,
      8,
      0,
      "neon" + k,
      (g) => {
        g.fillStyle = palette[k]!;
        g.fillRect(0, 0, 1000, 6160);
        const name = ["純喫茶", "本と音楽", "ホテル", "食堂", "駅前通り"][k]!;
        for (const [i, c] of Array.from(name).entries())
          ink(g, c, 500, 3077 + (i - (name.length - 1) / 2) * 1130, 780, "#fff9de", "center");
      },
      144,
    );
    b.glow(x - 3.26, 7, z + 1.31, 5, 14, k % 2 ? 0xffa162 : 0x84cfff, 0.16);
  }
  // Sightline through the gap opposite the stairs to the next city block.
  b.box(1.78, -0.15, -37, 40, 0.23, 24, 0x4a4e58, "asphalt");
  for (const s of [-1, 1]) {
    const x = 1.78 + s * 4.24;
    b.box(x, 7.8, -32, 0.62, 16, 16, 0x1c303b);
    for (let j = 0; j < 5; j++) {
      const z = -24.6 - j * 3.18;
      b.box(x, 5.4, z, 1.46, 5.19, 0.49, dark);
      b.face(
        x,
        5.4,
        z + 0.26,
        1.35,
        5,
        0,
        "lane" + j,
        (g) => {
          g.fillStyle = ["#cc4223", "#15384f", "#e3a247", "#4b2451", "#2d888f"][j]!;
          g.fillRect(0, 0, 1000, 3705);
          const txt = ["小料理", "珈琲", "居酒屋", "酒場", "食堂"][j]!;
          for (const [i, c] of Array.from(txt).entries())
            ink(g, c, 500, 1846 + 1100 * (i - (txt.length - 1) / 2), 762, "#fff3cc", "center");
        },
        144,
      );
      for (let i = 0; i < 4; i++) {
        b.box(x - s * 0.86, 2.06, z - i * 0.77, 0.47, 0.76, 0.47, i % 2 ? 0xffb451 : 0xff5533, "lit", 0, 0, true);
        b.box(x - s * 0.86, 2.44, z - i * 0.77, 0.31, 0.12, 0.31, dark);
      }
      b.box(x - s * 0.46, 8.72, z, 0.09, 0.13, 2.79, lamp, "lit");
    }
  }
  // A mast, signal hoods and overhead cables give scale at the taxi rank.
  b.rod(-2.94, 3.76, -18.8, 0.113, 7.52, dark);
  b.box(-1.21, 5.22, -18.8, 3.56, 0.097, 0.125, dark, "alloy");
  b.box(0.17, 5.14, -18.8, 1.58, 0.62, 0.28, dark);
  for (let i = -1; i <= 1; i++) {
    b.box(
      0.17 + i * 0.465,
      5.14,
      -18.627,
      0.37,
      0.063,
      0.37,
      i === 1 ? 0xff4733 : 0x283635,
      i === 1 ? "lit" : "paint",
      0,
      0,
      true,
      Math.PI / 2,
    );
    b.box(0.17 + i * 0.465, 5.366, -18.52, 0.437, 0.057, 0.34, 0x22292f);
  }
  b.glow(0.635, 5.14, -18.56, 1.78, 1.78, 0xff4b3e, 0.64);
  for (let i = 0; i < 3; i++) b.box(0, 6.88 + i * 0.26, -18.8, 48, 0.028, 0.028, dark, "paint", i * 0.019 - 0.014);
  b.box(-2.94, 3.78, -18.8, 2.8, 0.97, 0.2, 0x253443);
  b.face(
    -2.94,
    3.78,
    -18.69,
    2.7,
    0.9,
    0,
    "square",
    (g) => {
      g.fillStyle = "#f6f8ef";
      g.fillRect(0, 0, 1000, 334);
      ink(g, b.day ? "池袋駅西口" : "新宿駅西口", 500, 105, 146, "#175485", "center", 930);
      ink(g, b.day ? "Ikebukuro Sta. W" : "Shinjuku Sta. W", 500, 253, 83, "#175485", "center");
    },
    512,
  );
  for (const side of [-1, 1]) {
    const x = side * 6.35;
    b.rod(x, 2.56, -7.41, 0.085, 5.12, dark);
    b.box(x - side * 0.54, 5.12, -7.41, 1.34, 0.17, 0.41, dark, "alloy");
    b.box(x - side * 0.78, 5.02, -7.41, 0.79, 0.06, 0.33, lamp, "lit");
    b.glow(x - side * 0.78, 4.97, -7.4, 3, 2, lamp, 0.43);
    // Street trees in planters outside the pedestrian rail.
    for (let j = 0; j < 3; j++) {
      const px = side * (7.36 + j * 4.71),
        pz = -4.09 - j * 2.5;
      b.box(px, 0.29, pz, 2.41, 0.58, 1.17, 0x616769);
      b.rod(px, 2.2, pz, 0.126, 4.44, 0x453531);
      for (let i = 0; i < 34; i++) {
        const a = i * 2.4,
          r = 0.34 + (1.27 * ((i * 13) % 34)) / 34;
        b.box(
          px + r * Math.cos(a),
          4.66 + 0.56 * Math.sin(i * 1.61) - r * 0.27,
          pz + r * Math.sin(a),
          1.31,
          1.09,
          1.52,
          (b.day ? [0x47754d, 0x819955, 0xa2a144] : [0x173938, 0x334d38, 0x1c4035])[i % 3]!,
          "paint",
          i * 0.61,
          a,
          true,
        );
      }
    }
  }
  const taxis = [-1, 1].map((s) => {
    const car = new Kit(spec);
    const paint = s < 0 ? 0x17313b : 0xcd9136;
    car.box(0, 0.62, 0, 4.45, 0.72, 1.78, paint, "alloy");
    car.box(0.05, 0.411, 0, 4.55, 0.19, 1.796, dark, "alloy");
    car.box(0.08, 0.958, 0, 4.13, 0.155, 1.762, paint, "alloy");
    car.box(2.23, 0.65, 0, 0.1, 0.32, 1.06, dark);
    car.box(-2.238, 0.58, 0, 0.08, 0.21, 0.49, 0xefeecf);
    car.face(
      0,
      1.666,
      0.258,
      0.55,
      0.164,
      0,
      "cab",
      (g) => {
        g.fillStyle = "#ffe594";
        g.fillRect(0, 0, 1000, 310);
        ink(g, "TAXI", 500, 151, 247, "#233642", "center");
      },
      128,
    );
    for (const x of [-1.21, -0.14, 1.01]) {
      car.box(x, 1.246, 0, 0.058, 0.548, 1.764, paint);
      car.box(x, 0.643, 0, 0.015, 0.46, 1.8, dark);
    }
    for (const x of [-0.99, 0.16]) car.box(x, 0.844, 0, 0.216, 0.04, 1.835, steel, "alloy");
    car.box(-0.14, 1.18, 0, 2.61, 0.59, 1.71, 0x152c39, "alloy");
    car.box(-0.14, 1.53, 0, 2.53, 0.127, 1.72, paint, "alloy");
    car.box(0, 1.677, 0, 0.63, 0.204, 0.49, 0xffd163, "lit");
    for (const side of [-1, 1]) {
      car.box(-0.13 + side * 1.43, 1.188, 0, 0.071, 0.81, 1.68, 0x374754, "alloy", side * 0.556);
      car.box(-0.14, 1.197, side * 0.861, 0.099, 0.612, 0.045, paint);
      car.box(0, 0.75, side * 0.901, 4.39, 0.071, 0.025, 0xffdc9c);
      for (const x of [-1.41, 1.41]) {
        car.box(x, 0.354, side * 0.831, 0.69, 0.143, 0.69, 0x14191e, "paint", Math.PI / 2, Math.PI / 2, true);
        car.box(x, 0.354, side * 0.911, 0.413, 0.151, 0.413, steel, "alloy", Math.PI / 2, Math.PI / 2, true);
      }
      car.box(2.24, 0.77, side * 0.6, 0.062, 0.222, 0.47, 0xffffe9, "lit");
      car.box(-2.24, 0.772, side * 0.62, 0.05, 0.231, 0.406, 0xff4649, "lit");
      car.glow(2.28, 0.738, side * 0.66, 1.41, 0.69, 0xfff4ec, 0.58);
    }
    const shade = contactShadow(1.48, 0.86);
    shade.scale.x = 2.17;
    shade.position.y = 0.039;
    car.root.add(shade);
    const cab = car.build();
    cab.rotation.y = s < 0 ? Math.PI : 0;
    cab.position.z = s < 0 ? -12.35 : -16.24;
    b.root.add(cab);
    return cab;
  });
  const root = b.build();
  root.position.set(cx, 2 * rise, -end);
  return {
    root,
    update(t: number) {
      taxis[0]!.position.x = 29 - ((t * 5.1) % 58);
      taxis[1]!.position.x = ((t * 6.5 + 13) % 62) - 31;
    },
  };
}

export function buildConnections(spec: Platform, hdr: boolean, camera: T.Camera) {
  const b = new Kit(spec, true);
  gallery(b);
  junction(b);
  for (const side of [-1, 1]) stairs(b, side);
  // The shelf illustrations are only visible through the two shop entrances.
  const store = new Kit(spec, true);
  shopfront(store);
  const shelves = store.build();
  const plaza = street(spec, hdr, camera);
  const subway = metro(spec);
  const root = b.build();
  let seconds = 0;
  return {
    root,
    update(dt: number, depth: number, x: number) {
      seconds += dt;
      // Keep distant animated objects out of both real and reflected passes.
      if (Math.abs(depth - shop) < 28) {
        if (!shelves.parent) root.add(shelves);
      } else shelves.removeFromParent();
      const showStreet = depth > crossing - 6 && (depth < split || x < 0);
      const showMetro = depth > crossing - 6 && (depth < split || x > 0);
      if (showStreet) {
        if (!plaza.root.parent) root.add(plaza.root);
        plaza.update(seconds);
      } else plaza.root.removeFromParent();
      if (showMetro) {
        if (!subway.root.parent) root.add(subway.root);
        subway.update(seconds);
      } else subway.root.removeFromParent();
    },
  };
}
