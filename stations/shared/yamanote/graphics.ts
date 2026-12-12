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
export const nameOf = (k: Kit) =>
  k.day
    ? (["池 袋", "いけぶくろ", "Ikebukuro", "13", "大塚", "目白"] as const)
    : (["新 宿", "しんじゅく", "Shinjuku", "17", "新大久保", "代々木"] as const);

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
        ink(g, k.day ? "中央改札" : "西改札", 735, 86, 77, dark, "center");
        ink(g, k.day ? "Central Gate" : "West Gate", 735, 181, 44, dark, "center");
      } else {
        rect(g, 0, 0, 1000, 254, "#0c1722");
        rect(g, 0, 0, 208, 254, green);
        ink(g, String(k.spec.number), 104, 133, 162, "#101921", "center", 195, 800);
        ink(g, "山手線", 239, 64, 77, white);
        ink(g, "内回り", 560, 61, 43, green);
        ink(g, k.day ? "新宿・渋谷方面" : "渋谷・品川方面", 238, 150, 55, white);
        ink(
          g,
          k.day ? "Yamanote Line   for Shinjuku & Shibuya" : "Yamanote Line   for Shibuya & Shinagawa",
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
export function departures(k: Kit, x: number, z: number, roof: number) {
  k.box(x, 2.79, z, 2.76, 0.84, 0.19, 0x171e26, "alloy");
  for (const s of [-1, 1]) {
    k.rod(x + s, (roof + 3.17) / 2, z, 0.02, roof - 3.17, 0x66727b);
    k.face(
      x,
      2.79,
      z + s * 0.098,
      2.68,
      0.758,
      s > 0 ? 0 : Math.PI,
      "dep",
      (g) => {
        rect(g, 0, 0, 1000, 283, "#080f16");
        rect(g, 0, 0, 1000, 54, "#21313b");
        ink(g, "発車ご案内    DEPARTURES", 18, 28, 31, white);
        ink(g, "山手線    JY", 978, 28, 30, green, "right");
        for (let i = 0; i < 2; i++) {
          const y = 107 + i * 85;
          ink(g, i ? "次発" : "先発", 18, y, 52, "#ff8e40");
          ink(g, (k.day ? "17" : "21") + (i ? ":29" : ":25"), 169, y, 62, "#ffce62");
          ink(g, k.day ? "新宿・渋谷" : "渋谷・品川", 394, y, 55, "#70ff95");
          ink(g, "11 両", 971, y, 43, "#ff9f48", "right");
        }
        ink(g, "LOCAL     •     YAMANOTE LINE                              列車がまいります", 21, 258, 24, "#f7a953");
        for (let j = 54; j < 283; j += 5) rect(g, 0, j, 1000, 1, "#0008");
        for (let j = 0; j < 1000; j += 5) rect(g, j, 54, 1, 229, "#0006");
      },
      1024,
    );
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
export function kiosk(k: Kit, x: number, z: number, side: number) {
  const inkBlue = k.day ? 0x11635d : 0xb93638,
    a = (side * Math.PI) / 2;
  k.box(x, 0.97, z, 0.77, 1.94, 1.42, inkBlue);
  k.box(x, 0.11, z, 0.8, 0.22, 1.45, 0x1a2430, "alloy");
  k.box(x + side * 0.4, 1.35, z, 0.035, 1.02, 1.31, 0xeafaff, "lit");
  k.face(
    x + side * 0.42,
    1.35,
    z,
    1.26,
    0.96,
    a,
    "drinks",
    (g) => {
      rect(g, 0, 0, 1000, 762, "#e8f9ff");
      ink(g, "天然水     /     TOKYO  DRINKS", 45, 50, 51, "#155e92");
      for (let row = 0; row < 3; row++) {
        const y = 96 + row * 218;
        for (let col = 0; col < 11; col++) {
          const x = 32 + col * 87;
          const c = ["#1c77b4", "#b1ce3e", "#e05b41", "#2a4132", "#ef9836", "#467bd3"][(col + row * 3) % 6]!;
          rect(g, x + 12, y, 30, 17, c);
          rect(g, x + 6, y + 12, 42, 31, "#bcc9cc");
          rect(g, x, y + 36, 55, 100, c);
          rect(g, x + 4, y + 49, 47, 37, "#fff9db");
          ink(g, ["水", "茶", "桃", "珈", "温", "氷"][(col + row * 3) % 6]!, x + 27, y + 68, 26, c, "center");
          rect(g, x + 6, y + 38, 6, 92, "#ffffff66");
          rect(g, x, y + 140, 55, 5, "#758487");
          rect(g, x, y + 182, 57, 16, row === 2 ? "#d44437" : "#226cba");
        }
        rect(g, 0, y + 151, 1000, 17, "#627279");
      }
    },
    768,
  );
  k.box(x + side * 0.417, 0.63, z - 0.35, 0.055, 0.32, 0.33, 0x1d3038);
  k.box(x + side * 0.45, 0.69, z - 0.35, 0.02, 0.065, 0.2, 0x52deff, "lit");
  k.box(x + side * 0.4, 0.32, z, 0.06, 0.2, 0.83, 0x15222d);
  k.face(
    x + side * 0.421,
    0.616,
    z + 0.28,
    0.65,
    0.2,
    a,
    "coffee",
    (g) => {
      rect(g, 0, 0, 1000, 308, "#192d40");
      ink(g, "珈琲  24H", 500, 155, 168, white, "center");
    },
    256,
  );
  k.glow(x + side * 0.5, 1.43, z, 2.05, 1.8, 0x9ee9ff, 0.15);
}
