import { Kit } from "../../../../stations/shared/yamanote/kit.ts";
import { ink } from "../../../../stations/shared/yamanote/graphics.ts";
import { hallHalf, hallLength, courtHalf, wing, shopRows, shopIndex } from "./passage.ts";

type Ctx = CanvasRenderingContext2D;
function circle(g: Ctx, x: number, y: number, r: number, colour: string) {
  g.fillStyle = colour;
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fill();
}
function polygon(g: Ctx, points: number[], colour: string) {
  g.fillStyle = colour;
  g.beginPath();
  for (let i = 0; i < points.length; i += 2) g.lineTo(points[i]!, points[i + 1]!);
  g.closePath();
  g.fill();
}

// An original enamel mural at the end of each arcade. Printed as one long
// panel with shadows from the physical frame, reveals and brass dividers.
function mural(g: Ctx, day: boolean) {
  const sky = g.createLinearGradient(0, 0, 0, 294);
  sky.addColorStop(0, day ? "#e3bc85" : "#15243e");
  sky.addColorStop(1, day ? "#ffeed2" : "#a297ba");
  g.fillStyle = sky;
  g.fillRect(0, 0, 1000, 300);
  circle(g, day ? 773 : 193, 111, 81, day ? "#f36b46" : "#f9d59d");
  for (let k = 0; k < 4; k++) {
    const points = [0, 300];
    for (let i = 0; i <= 31; i++)
      points.push(i * 34, 150 + 22 * k + Math.cos(i * 0.41 + k) * 31 + Math.sin(i * 1.62 - k * 4) * 9);
    polygon(
      g,
      [...points, 1000, 300],
      (day ? ["#d29d71", "#90a488", "#307679", "#174350"] : ["#6e789a", "#445475", "#2b3c56", "#13283c"])[k]!,
    );
  }
  for (let i = 0; i < 48; i++) {
    const x = i * 22,
      y = 250 - 55 * (0.5 + 0.5 * Math.sin(i * 17.59));
    g.fillStyle = day ? "#164854" : "#15253a";
    g.fillRect(x, y, 19, 97);
    for (let j = 0; j < 6; j++)
      for (let k = 0; k < 3; k++) {
        g.fillStyle = Math.sin(j * 22 + i * 15 + k) > 0 ? "#ffc574" : "#426175";
        g.fillRect(x + 2 + k * 6, y + 3 + j * 7, 3.1, 3.6);
      }
  }
  if (day) {
    // Owl medallion, a meeting point inside the arcade.
    circle(g, 231, 121, 89, "#16505a");
    for (const s of [-1, 1]) {
      const x = 231 + s * 33;
      polygon(g, [x - 30, 95, x + 24 * s, 52, x + 30, 95], "#ffecc1");
      circle(g, x, 112, 34, "#ffecc1");
      circle(g, x, 110, 21, "#b75832");
      circle(g, x, 110, 13, "#142f39");
      circle(g, x - 4, 105, 4, "white");
    }
    polygon(g, [220, 138, 242, 138, 231, 155], "#efaa54");
    for (let j = 0; j < 5; j++) circle(g, 191 + j * 20, 168 + Math.sin(j * 0.78) * 9, 5, "#d09a57");
  } else {
    for (const s of [-1, 1]) {
      const x = 764 + s * 32;
      g.fillStyle = "#142637";
      g.fillRect(x - 25, 52, 50, 189);
      g.fillRect(x - 17, 41, 34, 11);
      for (let i = 0; i < 5; i++)
        for (let j = 0; j < 21; j++) {
          g.fillStyle = Math.sin(i * 9 + j * 13 + s * 4) > 0.2 ? "#f6ca84" : "#507088";
          g.fillRect(x - 20 + i * 9, 58 + j * 8, 4.5, 4.3);
        }
    }
    polygon(g, [655, 237, 672, 95, 697, 53, 713, 234], "#27394d");
  }
  g.fillStyle = day ? "#143743" : "#142236";
  g.fillRect(327, 57, 346, 111);
  ink(g, day ? "池　袋" : "新　宿", 500, 99, 56, "#fff5d9", "center");
  ink(g, day ? "I K E B U K U R O" : "S H I N J U K U", 500, 146, 19, "#ffd295", "center");
}

const brands = [
  ["灯 珈琲", "AKARI   COFFEE", "#1b3c36"],
  ["麦とバター", "MUGI   BAKERY", "#a1492f"],
  ["花 日 和", "HANA   BIYORI", "#314f67"],
  ["栞 書 店", "SHIORI   BOOKS", "#332c39"],
  ["山 手 茶 寮", "YAMANOTE   TEA", "#416546"],
  ["おむすび 八", "HACHI   RICE", "#8a343b"],
  ["旅の道具", "TRAVEL   STORE", "#173e54"],
  ["青 瓶 堂", "AO   SODA", "#167479"],
] as const;

export function shopName(idx: number, english: boolean) {
  const [ja, en] = brands[idx]!;
  return english ? en.replace(/ +/g, " ") : ja.replaceAll(" ", "");
}

function display(b: Kit, side: number, z: number, idx: number) {
  const [ja, en, paint] = brands[idx]!,
    c = parseInt(paint.slice(1), 16);
  const x = hallHalf * side,
    rot = (-side * Math.PI) / 2;
  const box = (
    u: number,
    y: number,
    d: number,
    w: number,
    h: number,
    deep: number,
    col: number,
    finish: Parameters<Kit["box"]>[7] = "paint",
  ) => b.box(x + side * d, y, z + u * side, deep, h, w, col, finish);
  const sign = (
    u: number,
    y: number,
    depth: number,
    w: number,
    h: number,
    key: string,
    draw: (g: Ctx) => void,
    res = 512,
  ) => b.face(x + side * depth, y, z + u * side, w, h, rot, key, draw, res);
  box(0, 1.54, 3.86, 5.87, 3.08, 0.16, 0x785641);
  for (let i = 0; i < 22; i++) {
    box(0, 0.001, 0.087 + i * 0.175, 5.95, 0.022, 0.173, i % 3 ? 0xa37451 : 0x966648);
  }
  box(-2.086, 0.015, 0, 1.26, 0.026, 0.088, 0xcba166, "alloy");
  box(0, 2.62, 1.93, 5.95, 0.06, 3.86, 0xc99763);
  for (const s of [-1, 1]) {
    box(s * 2.947, 1.5, 1.88, 0.125, 3, 3.89, 0x382f2b);
    for (let i = 0; i < 20; i++) box(s * 2.868, 1.35, 0.17 + i * 0.184, 0.048, 2.57, 0.147, 0x7e5137);
    box(s * 2.812, 1.44, 1.973, 0.083, 1.76, 2.34, 0xc98c49, "alloy");
    box(s * 2.81, 2.405, 1.973, 0.174, 0.044, 2.305, 0xffc47a, "lit");
    b.face(
      x + side * 1.973,
      1.44,
      z + s * side * 2.767,
      2.25,
      1.665,
      s * side === 1 ? Math.PI : 0,
      "interior" + idx,
      (g) => {
        g.fillStyle = paint;
        g.fillRect(0, 0, 1000, 740);
        // Foil print and a fan of enamel petals on the end walls.
        g.strokeStyle = "#deb176";
        g.lineWidth = 3;
        for (const pad of [17, 27]) g.strokeRect(pad, pad, 1000 - pad * 2, 740 - pad * 2);
        for (let j = 0; j < 2; j++) {
          g.save();
          g.translate(j ? 966 : 34, j ? 714 : 26);
          for (let i = 0; i < 12; i++) {
            g.rotate(Math.PI / 6);
            g.beginPath();
            g.ellipse(93, 0, 86, 18, 0, 0, Math.PI * 2);
            g.stroke();
          }
          g.restore();
        }
        g.save();
        g.translate(500, 241);
        for (let i = 0; i < 8; i++) {
          g.rotate(Math.PI / 4);
          g.fillStyle = i % 2 ? "#e7a260" : "#fae0a7";
          g.beginPath();
          g.ellipse(0, 76, 29, 62, 0, 0, Math.PI * 2);
          g.fill();
        }
        g.restore();
        circle(g, 500, 241, 38, paint);
        circle(g, 500, 241, 24, "#fff2bc");
        ink(g, ja, 500, 476, 102, "#fff0c7", "center", 810);
        ink(g, en, 500, 597, 43, "#edb679", "center", 773, 500);
      },
      512,
    );
    box(s * 2.85, 1.43, 0.018, 0.18, 2.98, 0.226, 0x59443b, "alloy");
    box(s * 2.79, 1.43, -0.097, 0.026, 2.96, 0.027, 0xc89b61, "alloy");
  }
  box(0, 2.72, 0, 5.7, 0.57, 0.32, c);
  box(0, 2.417, -0.08, 5.62, 0.028, 0.19, 0xffdaa0, "lit");
  // Both sides of the projecting lightbox and the fascia belong to
  // this doorway, even where a ray would project into the next shop.
  const entrance = { side, z };
  const fascia = sign(
    0,
    2.735,
    -0.166,
    5.46,
    0.515,
    "shop" + idx,
    (g) => {
      g.fillStyle = paint;
      g.fillRect(0, 0, 1000, 100);
      for (const y of [4, 90]) {
        g.fillStyle = "#e8bd7c";
        g.fillRect(12, y, 976, 1.7);
      }
      ink(g, ja, 484, 46, 56, "#fff6dd", "right", 445);
      ink(g, en, 532, 50, 31, "#fdd9a8", "left", 418, 500);
    },
    1024,
  );
  fascia.userData.shopEntrance = entrance;
  const bx = x - side * 0.54;
  b.box(bx, 2.365, z - 2.24, 0.91, 0.86, 0.148, c);
  b.box(bx, 2.88, z - 2.24, 0.042, 0.45, 0.057, 0x383836, "alloy");
  for (const s of [-1, 1]) {
    const blade = b.face(
      bx,
      2.365,
      z - 2.24 + s * 0.077,
      0.84,
      0.778,
      s === 1 ? 0 : Math.PI,
      "blade" + idx,
      (g) => {
        g.fillStyle = paint;
        g.fillRect(0, 0, 1000, 930);
        g.strokeStyle = "#e9c38a";
        g.lineWidth = 16;
        g.strokeRect(34, 34, 932, 856);
        ink(g, ["珈", "麦", "花", "栞", "茶", "八", "旅", "瓶"][idx]!, 500, 408, 535, "#fff6da", "center");
        ink(g, en.split("   ").at(-1)!, 500, 790, 108, "#ffdbab", "center", 825);
      },
      256,
    );
    blade.userData.shopEntrance = entrance;
  }
  for (const u of [-1.92, 0, 1.92]) {
    box(u, 2.44, 1.97, 0.024, 0.25, 0.024, 0x302a27);
    box(u, 2.279, 1.97, 0.31, 0.183, 0.31, 0xc77c40, "alloy");
    box(u, 2.18, 1.97, 0.26, 0.036, 0.26, 0xffcc72, "lit");
  }
  const palette = [0xc2864a, 0xf3deb2, 0xe39b47, 0xad4e39, 0x6d966b, 0xc1b390, 0x353e57, 0x86a4a2];
  // Deep shelves with separate stock, shelf lips and task lights.
  for (let row = 0; row < 4; row++) {
    const y = 0.33 + 0.51 * row;
    box(0, y, 3.52, 5.65, 0.08, 0.58, 0x422f26);
    box(0, y - 0.035, 3.26, 5.5, 0.016, 0.09, 0xffbe6e, "lit");
    for (let i = 0; i < 18; i++) {
      const u = (i - 8.5) * 0.303,
        ht = 0.202 + 0.135 * Math.abs(Math.sin(i * 59 + row * 8 + idx));
      const tint = palette[(i + row * 11 + idx * 7) % 8]!;
      if (idx === 2) {
        const at = x + side * 3.468,
          v = z + side * u;
        b.rod(at, y + 0.114, v, 0.112, 0.158, 0xd9a074);
        for (let k = -1; k <= 1; k++) {
          const stem = v + k * 0.072,
            top = y + 0.291 + 0.07 * Math.cos(i + k + row);
          b.rod(at, y + 0.214, stem, 0.014, 0.182, 0x408545);
          b.rod(
            at,
            top,
            stem,
            0.062,
            0.102,
            [0xce4350, 0xffbb82, 0xfde2b4, 0xe66c8b, 0xa2bb65][(i + row + k + 1) % 5]!,
          );
          b.rod(at, top + 0.046, stem, 0.033, 0.026, 0xffdb74);
        }
      } else if (idx === 3) {
        for (let k = -1; k <= 1; k++) {
          const v = u + k * 0.097,
            height = ht + 0.034 * k;
          box(v, y + 0.035 + height / 2, 3.445, 0.089, height, 0.24, palette[(i + row + k + 1) % 8]!);
          box(v, y + 0.091, 3.319, 0.064, 0.014, 0.009, 0xffdd7e);
          box(v, y + 0.027 + height * 0.7, 3.319, 0.033, 0.089, 0.009, 0xffebbe);
        }
      } else if (idx === 0 || idx === 4 || idx === 7) {
        const at = x + side * 3.453,
          v = z + side * u;
        b.rod(at, y + 0.157, v, 0.111, 0.242, tint);
        b.rod(at, y + 0.284, v, 0.115, 0.034, 0xe6c681);
        b.rod(at, y + 0.159, v, 0.115, 0.103, 0xfff0ce);
        box(u, y + 0.161, 3.334, 0.048, 0.064, 0.009, c);
      } else {
        box(u, y + 0.035 + ht / 2, 3.445, 0.255, ht, 0.24, tint);
        box(u, y + 0.035 + ht / 2, 3.318, 0.063, ht, 0.008, 0xfce5c1);
        box(u, y + 0.124, 3.307, 0.14, 0.054, 0.009, 0xe5ac69);
      }
    }
  }
  box(0.61, 0.434, 0.424, 4.064, 0.87, 0.64, 0x76523b);
  for (let i = 0; i < 32; i++) box(-1.34 + i * 0.126, 0.45, 0.083, 0.101, 0.75, 0.057, i % 3 ? 0xb38552 : 0x916c42);
  box(0.61, 0.86, 0.362, 4.214, 0.087, 0.752, 0xe1c7a4);
  box(0.61, 0.78, 0.048, 4.105, 0.026, 0.056, 0xffc371, "lit");
  for (let i = 0; i < 10; i++) {
    const u = -1.13 + i * 0.38;
    const tint = palette[(i + idx) % 8]!;
    if (idx === 2) {
      box(u, 1.025, 0.31, 0.26, 0.225, 0.26, 0x806044);
      for (let j = 0; j < 4; j++) {
        const x0 = x + side * (0.28 + (j % 2) * 0.09),
          z0 = z + side * (u + (j - 2) * 0.062);
        b.rod(x0, 1.26, z0, 0.018, 0.29, 0x438046);
        b.rod(x0, 1.39 + (j % 2) * 0.096, z0, 0.078, 0.118, [0xd34a69, 0xfce3c9, 0xfee465, 0xf6a591][i % 4]!);
      }
    } else if (idx === 0 || idx === 4 || idx === 7) {
      b.rod(x + side * 0.313, 1.041, z + side * u, 0.112, 0.274, tint);
      b.rod(x + side * 0.313, 1.185, z + side * u, 0.121, 0.038, 0xf9e2c0);
      b.rod(x + side * 0.313, 1.05, z + side * u, 0.116, 0.08, 0xf5e8d3);
    } else {
      for (let j = 0; j < 2 + (i % 3); j++)
        box(u, 0.95 + j * 0.088, 0.36, 0.315, 0.08, 0.327, palette[(i + j + idx) % 8]!);
    }
    if (i % 2 === 0) box(u, 0.947, 0.055, 0.135, 0.079, 0.012, 0xfff6cc);
  }
  for (const u of [-2.73, -1.46, 0.012, 1.41, 2.65]) box(u, 1.245, 0.004, 0.057, 2.415, 0.076, 0x2f302c, "alloy");
  box(0.6, 1.238, 0.025, 4.12, 2.367, 0.022, 0x9cbecc, "glass");
  // Split shop curtains leave an open, traversable entrance.
  for (let i = 0; i < 4; i++) {
    const u = -2.558 + i * 0.309;
    box(u, 2.202, 0, 0.303, 0.406, 0.035, c);
    box(u, 2.052, -0.02, 0.293, 0.016, 0.006, 0xffd487);
  }
  sign(
    -2.095,
    2.24,
    -0.024,
    1.13,
    0.25,
    "noren" + idx,
    (g) => {
      g.fillStyle = paint;
      g.fillRect(0, 0, 1000, 225);
      ink(g, ja, 500, 108, 158, "#fffce9", "center", 914);
    },
    384,
  );
  sign(
    -0.79,
    1.6,
    -0.034,
    0.69,
    0.72,
    "menu" + idx,
    (g) => {
      g.fillStyle = "#eee6cf";
      g.fillRect(0, 0, 1000, 1050);
      g.fillStyle = paint;
      g.fillRect(38, 38, 924, 964);
      ink(g, en, 500, 198, 81, "#ffe3ad", "center", 855);
      ink(
        g,
        ["珈琲", "焼きたて", "季節の花", "新刊", "抹茶", "手づくり", "限定", "ラムネ"][idx]!,
        500,
        467,
        187,
        "#fff",
        "center",
        832,
      );
      ink(g, "¥ " + [420, 260, 880, 680, 510, 240, 980, 250][idx], 500, 782, 157, "#ffe3ad", "center");
    },
    256,
  );
}

export function arcade(b: Kit) {
  for (const side of [-1, 1]) {
    for (const [i, row] of shopRows.entries()) display(b, side, -row, shopIndex(b.day, side, i));
  }
  b.box(0, 4.45, -hallLength - 0.07, courtHalf * 2, 2.7, 0.22, 0x303b42);
  b.box(0, 1.55, -hallLength - 0.07, wing.inner * 2, 3.1, 0.22, 0x303b42);
  for (const side of [-1, 1]) {
    b.box((side * (courtHalf + wing.outer)) / 2, 1.55, -hallLength, courtHalf - wing.outer, 3.1, 0.22, 0x303b42);
  }
  b.face(0, 1.64, -hallLength + 0.075, 9.64, 2.8, 0, "mural", (g) => mural(g, b.day), 1536);
  for (const x of [-4.95, 4.95]) {
    b.box(x, 1.62, -hallLength + 0.196, 0.184, 3.15, 0.247, 0xb28857, "alloy");
    for (let i = 0; i < 6; i++)
      b.box(Math.sign(x) * (5.11 + i * 0.134), 1.59, -hallLength + 0.12, 0.083, 3.19, 0.146, 0x965f3a);
  }
  b.box(0, 3.025, -hallLength + 0.249, 9.77, 0.045, 0.124, 0xffde98, "lit");
}
