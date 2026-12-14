import * as T from "three";
import { Kit, release, type Platform } from "../../../../stations/shared/yamanote/kit.ts";
import { ink } from "../../../../stations/shared/yamanote/graphics.ts";
import { contactShadow } from "../explorer/contactShadow.ts";
import { arrivalSquare, type Square } from "./arrivalSquare.ts";
import { backBay, drawNameplate, nameplateAt } from "./metro.ts";
import { nakanoSakaue, nishiShinjuku } from "./oedoSquares.ts";
import { wing, wingHeight } from "./passage.ts";
import { corridor, gateBank, gateDepth, gateLanes, levels, square } from "./remote.ts";
import { metroLines, type MetroStop } from "./service.ts";
import { edogawabashi, gokokuji } from "./yurakuchoSquares.ts";

// One away station below its square: the Metro flight from the platform,
// a fare line, the ticket hall and the exit flight to the street. The
// walkable footprint is the one in remote.ts. Built in B1-relative heights
// with depth along -Z, as a child of the Metro platform so it moves with it.
// The same footprint serves every stop; tiles, posters, murals and a local
// feature tell them apart.
const { lane, outer, crossing, split, readers, start, flight, landing, end, rise } = wing;
const stone = 0xd9d5ca,
  wall = 0xe9e6dc,
  ceiling = 0xc8ced0,
  steel = 0xb4bec3,
  dark = 0x21313b,
  exitYellow = "#ffce44";
const slope = Math.atan2(rise, flight),
  diagonal = Math.hypot(rise, flight);
const b2 = levels.b2;

type Art = "tram" | "skyline" | "pagoda" | "river" | "lanterns" | "falls" | "clock";
type Poster = readonly [ja: string, en: string, sub: string, light: string, deep: string, art: Art];
// A stop's local feature; it may return a per-frame animation.
type Feature = (b: Kit, root: T.Group, low: boolean) => ((dt: number) => void) | undefined;
type Look = {
  tile: number;
  grout: number;
  warm: number;
  sky: readonly [string, string];
  hero: Art | "towers";
  posters: readonly [Poster, Poster];
  feature?: Feature;
};

// Square content per stop. Y10 and E28 use the defaults in arrivalSquare.ts.
const squares: Partial<Record<string, (s: Square) => void>> = {
  Y11: gokokuji,
  Y12: edogawabashi,
  E29: nishiShinjuku,
  E30: nakanoSakaue,
};

// Y11: a vermilion gate frames the exit corridor; backlit lattice screens
// and paper lanterns flank the ticket machines.
const templeGate: Feature = (b) => {
  const lacquer = 0xc8402c,
    wood = 0x3a2a22;
  for (const e of [-1, 1]) {
    const x = -lane + e * (corridor + 0.1);
    b.box(x, 1.6, -(split + 0.02), 0.32, 3.2, 0.32, lacquer, "paint", 0, 0, true);
    b.box(x, 0.06, -(split + 0.02), 0.46, 0.12, 0.46, 0x2a2622, "paint", 0, 0, true);
  }
  b.box(-lane, 3.12, -(split - 0.06), corridor * 2 + 0.8, 0.1, 0.22, lacquer);
  b.box(-lane, 3.23, -(split - 0.06), corridor * 2 + 1.3, 0.1, 0.3, wood);
  // Screens stand proud of the wall band; the hall lies toward -Z.
  for (const s of [-1, 1]) {
    const x = s * 7.2;
    b.box(x, 2.05, -(crossing + 0.05), 3.4, 1.3, 0.02, 0xfff1d6, "lit");
    for (const y of [1.4, 2.7]) b.box(x, y, -(crossing + 0.1), 3.5, 0.08, 0.08, wood);
    for (const e of [-1, 1]) b.box(x + e * 1.71, 2.05, -(crossing + 0.1), 0.08, 1.38, 0.08, wood);
    for (let i = 1; i < 24; i++) b.box(x - 1.7 + (i * 3.4) / 24, 2.05, -(crossing + 0.08), 0.03, 1.3, 0.04, wood);
    for (const y of [1.83, 2.27]) b.box(x, y, -(crossing + 0.08), 3.4, 0.03, 0.04, wood);
    // Paper lanterns beside the machines.
    const lx = s * 3.75,
      lz = -(crossing + 0.45);
    b.rod(lx, 3.1, lz, 0.008, 0.4, 0x222222);
    b.box(lx, 2.55, lz, 0.5, 0.7, 0.5, 0xfff0d0, "lit", 0, 0, true);
    for (const y of [2.18, 2.92]) b.box(lx, y, lz, 0.34, 0.07, 0.34, 0x2a1d18, "paint", 0, 0, true);
    b.box(lx, 2.55, lz - 0.255, 0.12, 0.42, 0.01, 0xb22a1c);
  }
  return undefined;
};

// Y12: a wave frieze along the end wall, a cherry-blossom banner over the
// machines and a timber bridge rail under the station name.
const riverside: Feature = (b) => {
  for (let i = 0; i < 8; i++)
    b.face(-outer + 1.42 + i * 2.84, 2.96, -(crossing + 0.03), 2.84, 0.3, Math.PI, "waves", (g) => {
      g.fillStyle = "#24507a";
      g.fillRect(0, 0, 1000, 106);
      g.lineWidth = 6;
      for (let row = 0; row < 3; row++)
        for (let k = -1; k < 11; k++) {
          const cx = k * 100 + (row % 2) * 50,
            cy = 30 + row * 38;
          for (const r of [46, 32, 18]) {
            g.strokeStyle = r === 46 ? "#dff0ff" : "#8fc0e6";
            g.beginPath();
            g.arc(cx, cy, r, Math.PI, 2 * Math.PI);
            g.stroke();
          }
        }
    }, 512);
  b.face(0, 2.17, -(crossing + 0.03), 6.6, 0.56, Math.PI, "sakura", (g) => {
    const sky = g.createLinearGradient(0, 0, 1000, 0);
    sky.addColorStop(0, "#ffd9e4");
    sky.addColorStop(1, "#f7b6c8");
    g.fillStyle = sky;
    g.fillRect(0, 0, 1000, 85);
    g.fillStyle = "#ffffffcc";
    for (let i = 0; i < 40; i++) {
      g.beginPath();
      g.arc((i * 263) % 1000, 10 + ((i * 47) % 70), 4 + (i % 3) * 2, 0, Math.PI * 2);
      g.fill();
    }
    ink(g, "神田川 桜並木", 500, 34, 34, "#6b2a40", "center");
    ink(g, "Kanda River cherry walk · 江户川桥", 500, 66, 18, "#6b2a40", "center");
  }, 1024);
  const timber = 0x7a4a2c;
  const z = -(split - 0.12);
  b.box(0, 1.0, z, 10.8, 0.07, 0.1, timber);
  b.box(0, 0.55, z, 10.8, 0.05, 0.06, timber);
  for (let i = 0; i <= 9; i++) {
    const x = -5.4 + i * 1.2;
    b.box(x, 0.52, z, 0.1, 1.04, 0.1, timber);
    if (i % 3 === 0) {
      b.box(x, 1.1, z, 0.12, 0.12, 0.12, 0xb08a42, "alloy", 0, 0, true);
      b.box(x, 1.2, z, 0.05, 0.08, 0.05, 0xb08a42, "alloy", 0, 0, true);
    }
  }
  return undefined;
};

// E29: a row of red lanterns down the hall and a lit water curtain with
// goldfish either side of the ticket machines.
const lanternAlley: Feature = (b, _root, low) => {
  for (let i = 0; i < 9; i++) {
    const x = -8 + i * 2,
      z = -(crossing + 4.5);
    b.rod(x, 3.12, z, 0.008, 0.36, 0x222222);
    b.box(x, 2.7, z, 0.36, 0.46, 0.36, 0xff4a2a, "lit", 0, 0, true);
    for (const y of [2.45, 2.95]) b.box(x, y, z, 0.24, 0.06, 0.24, 0x1a1a1a, "paint", 0, 0, true);
    if (!low) b.glow(x, 2.7, z, 1.2, 1.2, 0xff8a4a, 0.3);
  }
  // The dark panels stand proud of the wall band.
  for (const s of [-1, 1]) {
    const cx = s * 7;
    b.box(cx, 2.15, -(crossing + 0.06), 5.8, 1.8, 0.02, 0x16202c);
    for (let i = 0; i < 14; i++) {
      const x = cx - 2.6 + i * 0.4,
        top = 2.9 - 0.18 * Math.abs(Math.sin(i * 1.7));
      b.box(x, (top + 1.32) / 2, -(crossing + 0.075), 0.05, top - 1.32, 0.01, 0x9fe8ff, "lit");
    }
    b.box(cx, 1.3, -(crossing + 0.085), 5.8, 0.04, 0.02, 0xd8f8ff, "lit");
    for (let f = 0; f < 4; f++)
      b.box(cx - 2 + f * 1.3, 1.55 + 0.3 * (f % 2), -(crossing + 0.09), 0.18, 0.01, 0.09, 0xff7a2a, "lit", 0, 0, true, Math.PI / 2);
  }
  return undefined;
};

// E30: a luminous station clock over the machines and records on the wall.
const stationClock: Feature = (b, root) => {
  const z = -(crossing + 0.065);
  b.box(0, 2.72, -(crossing + 0.045), 1.16, 0.02, 1.16, 0xd8fff4, "lit", 0, 0, true, Math.PI / 2);
  b.face(0, 2.72, z, 0.98, 0.98, Math.PI, "dial", (g) => {
    g.fillStyle = "#0e2026";
    g.beginPath();
    g.arc(500, 500, 495, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#f6fff9";
    g.beginPath();
    g.arc(500, 500, 450, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#12303a";
    for (let h = 0; h < 12; h++) {
      g.save();
      g.translate(500, 500);
      g.rotate((h * Math.PI) / 6);
      g.fillRect(-9, -420, 18, h % 3 ? 50 : 90);
      g.restore();
    }
    ink(g, "中野坂上", 500, 690, 54, "#12303a", "center");
  }, 512);
  const material = new T.MeshBasicMaterial({ color: 0x12303a });
  const hand = (length: number, width: number) => {
    const geometry = new T.BoxGeometry(width, length, 0.012).translate(0, length / 2 - 0.03, 0);
    const mesh = new T.Mesh(geometry, material);
    mesh.position.set(0, 2.72, z - 0.02);
    root.add(mesh);
    return mesh;
  };
  const hour = hand(0.26, 0.04),
    minute = hand(0.38, 0.026);
  // An evening clock that keeps running from 20:47.
  let seconds = (20 * 60 + 47) * 60;
  // Three records on the right wall, clear of the poster lightbox.
  for (const [k, label] of [0xe25a3a, 0xf2c14a, 0x5ab0e2].entries()) {
    const at = outer - 0.03,
      z = -(crossing + 1.8 + k * 0.9);
    b.box(at, 1.85, z, 0.62, 0.02, 0.62, 0x15151a, "paint", Math.PI / 2, 0, true);
    b.box(at - 0.012, 1.85, z, 0.2, 0.024, 0.2, label, "paint", Math.PI / 2, 0, true);
  }
  return (dt: number) => {
    seconds += dt;
    minute.rotation.z = (2 * Math.PI * (seconds % 3600)) / 3600;
    hour.rotation.z = (2 * Math.PI * (seconds % 43200)) / 43200;
  };
};

const looks: Record<string, Look> = {
  Y10: {
    tile: 0xc99a6e,
    grout: 0x9c7552,
    warm: 0xffd39a,
    sky: ["#004262", "#4ca8b1"],
    hero: "towers",
    posters: [
      ["都電荒川線", "Toden Arakawa Line", "東池袋四丁目", "#f2b8c6", "#7c2a3f", "tram"],
      ["雑司ヶ谷 鬼子母神", "Zoshigaya Kishimojin", "けやき並木", "#e9c98b", "#5a3b1f", "skyline"],
    ],
  },
  Y11: {
    tile: 0xa4553c,
    grout: 0x6e3326,
    warm: 0xffcf8a,
    sky: ["#2f5d7c", "#f0b27a"],
    hero: "pagoda",
    posters: [
      ["護国寺 本堂", "Gokokuji Main Hall", "音羽の山門", "#f0c27a", "#5b2a1c", "pagoda"],
      ["門前の灯り", "Lanterns by the gate", "茶屋と和紙", "#f4e2c0", "#4a2a20", "lanterns"],
    ],
    feature: templeGate,
  },
  Y12: {
    tile: 0x5f8fb0,
    grout: 0x3f6a88,
    warm: 0xffe0c0,
    sky: ["#3d6f9e", "#f6c2c8"],
    hero: "river",
    posters: [
      ["神田川の桜", "Kanda River blossoms", "花見橋", "#f6c6d6", "#2d4f78", "river"],
      ["江戸川公園", "Edogawa Park", "川辺の花屋と洋菓子", "#ffe3c4", "#6b3a4a", "skyline"],
    ],
    feature: riverside,
  },
  E28: {
    tile: 0x6f8ea6,
    grout: 0x4f6a80,
    warm: 0xcfe6ff,
    sky: ["#211842", "#c6536a"],
    hero: "towers",
    posters: [
      ["都庁展望室", "Observatories · 45F", "東京都庁", "#9fc4ff", "#142546", "skyline"],
      ["新宿中央公園", "Shinjuku Central Park", "ナイアガラの滝", "#9fe0c4", "#123a33", "skyline"],
    ],
  },
  E29: {
    tile: 0x2f3b66,
    grout: 0x1f2848,
    warm: 0xffc07a,
    sky: ["#1a1236", "#b8436a"],
    hero: "falls",
    posters: [
      ["十二社 熊野神社", "Kumano Shrine, Juniso", "提灯横丁の夜", "#ffb36b", "#3a1730", "lanterns"],
      ["光の滝", "Illuminated waterfall", "金魚と夜鳴きそば", "#8fe3ff", "#0f2a44", "falls"],
    ],
    feature: lanternAlley,
  },
  E30: {
    tile: 0x2f6a6a,
    grout: 0x1f4a4a,
    warm: 0xd8fff4,
    sky: ["#10243a", "#5a7fb0"],
    hero: "clock",
    posters: [
      ["中野坂上 交差点", "Nakano-sakaue crossing", "山手通りの夜", "#9fe8e0", "#12303a", "skyline"],
      ["光の時計", "Luminous clock", "レコード店と夜景喫茶", "#ffd28f", "#2a1a3a", "clock"],
    ],
    feature: stationClock,
  },
};

// Poster illustrations, drawn between y 630 and 1360 of a 1000-wide sheet.
function posterArt(g: CanvasRenderingContext2D, art: Art, deep: string) {
  g.fillStyle = deep;
  switch (art) {
    case "tram":
      g.fillRect(150, 1000, 700, 260);
      g.fillStyle = "#f6efe4";
      for (let w = 0; w < 4; w++) g.fillRect(200 + w * 160, 1040, 110, 90);
      g.fillStyle = "#e45d7c";
      for (let r = 0; r < 14; r++) {
        g.beginPath();
        g.arc(80 + r * 66, 1330 + 30 * Math.sin(r), 34, 0, Math.PI * 2);
        g.fill();
      }
      return;
    case "skyline":
      for (let t = 0; t < 7; t++) {
        const h = 300 + ((t * 173) % 420);
        g.fillRect(90 + t * 125, 1350 - h, 96, h);
      }
      return;
    case "pagoda":
      pagoda(g, 500, 1360, 1.6, deep);
      return;
    case "river":
      bridge(g, 0, 1360, 1000, deep, "#f7b6c8");
      return;
    case "lanterns":
      lanterns(g, 60, 940, 880, 7, 90);
      g.fillStyle = deep;
      for (let t = 0; t < 9; t++) g.fillRect(40 + t * 105, 1120 + ((t * 61) % 90), 90, 260);
      return;
    case "falls":
      falls(g, 200, 760, 600, 560, deep);
      return;
    case "clock":
      dial(g, 500, 1000, 300, deep);
      return;
  }
}

function pagoda(g: CanvasRenderingContext2D, x: number, base: number, k: number, color: string) {
  g.fillStyle = color;
  for (let i = 0; i < 5; i++) {
    const y = base - (40 + i * 72) * k,
      body = (120 - i * 14) * k,
      roof = (190 - i * 20) * k;
    g.fillRect(x - body / 2, y - 40 * k, body, 40 * k);
    g.beginPath();
    g.moveTo(x - roof / 2, y - 40 * k);
    g.quadraticCurveTo(x, y - 62 * k, x + roof / 2, y - 40 * k);
    g.lineTo(x + roof / 2 - 18 * k, y - 58 * k);
    g.lineTo(x - roof / 2 + 18 * k, y - 58 * k);
    g.closePath();
    g.fill();
  }
  g.fillRect(x - 3 * k, base - 470 * k, 6 * k, 110 * k);
  for (let r = 0; r < 5; r++) g.fillRect(x - 9 * k, base - (380 + r * 16) * k, 18 * k, 4 * k);
}

function bridge(g: CanvasRenderingContext2D, x0: number, base: number, w: number, color: string, blossom: string) {
  const k = w / 1000;
  g.fillStyle = "#3d74a8";
  g.fillRect(x0, base - 160 * k, w, 160 * k);
  g.strokeStyle = "#cfe6ff";
  g.lineWidth = 4 * k;
  for (let i = 0; i < 8; i++) {
    g.beginPath();
    g.moveTo(x0 + ((i * 137) % 900) * k, base - (40 + ((i * 53) % 100)) * k);
    g.lineTo(x0 + (((i * 137) % 900) + 80) * k, base - (40 + ((i * 53) % 100)) * k);
    g.stroke();
  }
  g.strokeStyle = color;
  g.lineWidth = 34 * k;
  g.beginPath();
  g.arc(x0 + 500 * k, base + 120 * k, 360 * k, Math.PI * 1.12, Math.PI * 1.88);
  g.stroke();
  g.lineWidth = 8 * k;
  g.beginPath();
  g.arc(x0 + 500 * k, base + 120 * k, 400 * k, Math.PI * 1.12, Math.PI * 1.88);
  g.stroke();
  g.fillStyle = color;
  for (const tx of [90, 910]) g.fillRect(x0 + (tx - 8) * k, base - 520 * k, 16 * k, 360 * k);
  g.fillStyle = blossom;
  for (let i = 0; i < 46; i++) {
    const tx = i % 2 ? 910 : 90;
    g.beginPath();
    g.arc(x0 + (tx + 130 * Math.sin(i * 2.1)) * k, base - (520 + 110 * Math.cos(i * 1.3)) * k, (26 + (i % 4) * 8) * k, 0, Math.PI * 2);
    g.fill();
  }
}

function lanterns(g: CanvasRenderingContext2D, x0: number, y: number, w: number, n: number, r: number) {
  g.strokeStyle = "#2a1d18";
  g.lineWidth = r * 0.06;
  g.beginPath();
  g.moveTo(x0, y - r * 1.4);
  g.quadraticCurveTo(x0 + w / 2, y - r * 0.6, x0 + w, y - r * 1.4);
  g.stroke();
  for (let i = 0; i < n; i++) {
    const x = x0 + ((i + 0.5) * w) / n,
      dy = Math.sin((Math.PI * (i + 0.5)) / n) * r * 0.5;
    g.fillStyle = "#ffcf7a55";
    g.beginPath();
    g.arc(x, y + dy, r * 1.25, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#e8442e";
    g.beginPath();
    g.ellipse(x, y + dy, r * 0.62, r * 0.8, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#1a1210";
    g.fillRect(x - r * 0.4, y + dy - r * 0.86, r * 0.8, r * 0.14);
    g.fillRect(x - r * 0.4, y + dy + r * 0.72, r * 0.8, r * 0.14);
  }
}

function falls(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string) {
  g.fillStyle = color;
  g.fillRect(x - w * 0.15, y, w * 0.3, h * 0.8);
  g.fillRect(x + w * 0.85, y, w * 0.3, h * 0.8);
  g.strokeStyle = "#c8f4ff";
  g.lineWidth = w * 0.012;
  for (let i = 0; i < 16; i++) {
    const lx = x + w * 0.2 + (i * w * 0.6) / 15;
    g.beginPath();
    g.moveTo(lx, y + h * 0.02);
    g.lineTo(lx + w * 0.01 * Math.sin(i), y + h * (0.84 + 0.04 * Math.sin(i * 2.3)));
    g.stroke();
  }
  g.fillStyle = "#8fe3ff88";
  g.beginPath();
  g.ellipse(x + w / 2, y + h * 0.9, w * 0.55, h * 0.1, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = "#ff7a2a";
  for (let f = 0; f < 5; f++) {
    g.beginPath();
    g.ellipse(x + w * (0.1 + f * 0.2), y + h * (0.88 + 0.03 * (f % 2)), w * 0.03, w * 0.014, 0, 0, Math.PI * 2);
    g.fill();
  }
}

function dial(g: CanvasRenderingContext2D, x: number, y: number, r: number, color: string) {
  g.fillStyle = "#fff6d855";
  g.beginPath();
  g.arc(x, y, r * 1.18, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = "#fff6d8";
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = color;
  g.lineWidth = r * 0.08;
  g.stroke();
  g.fillStyle = color;
  for (let h = 0; h < 12; h++) {
    const a = (h * Math.PI) / 6;
    g.fillRect(x + Math.sin(a) * r * 0.8 - r * 0.03, y - Math.cos(a) * r * 0.8 - r * 0.03, r * 0.06, r * 0.06);
  }
  g.lineCap = "round";
  g.strokeStyle = color;
  for (const [a, len, width] of [
    [((8 + 47 / 60) * Math.PI) / 6, 0.5, 0.07],
    [(47 * Math.PI) / 30, 0.75, 0.045],
  ] as const) {
    g.lineWidth = r * width;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + Math.sin(a) * r * len, y - Math.cos(a) * r * len);
    g.stroke();
  }
}

// The platform mural left of the stair opening: the stop's skyline at its
// own hour with a local landmark, the name and the line roundel.
function mural(g: CanvasRenderingContext2D, look: Look, stop: MetroStop, accent: string, day: boolean) {
  const sky = g.createLinearGradient(0, 0, 0, 268);
  sky.addColorStop(0, look.sky[0]);
  sky.addColorStop(1, look.sky[1]);
  g.fillStyle = sky;
  g.fillRect(0, 0, 1000, 268);
  g.fillStyle = "#ffe3ab";
  if (look.hero !== "clock") {
    g.beginPath();
    g.arc(175, 100, 65, 0, Math.PI * 2);
    g.fill();
  }
  for (let i = 0; i < 110; i++) g.fillRect((i * 353) % 997, (i * i * 17) % 162, 1.8, 1.8);
  for (let i = 0; i < 36; i++) {
    const y = 187 - 33 * Math.cos(i * 23);
    g.fillStyle = "#12324a";
    g.fillRect(i * 29, y, 30, 150);
    g.fillStyle = "#ffc574";
    for (let n = 0; n < 5; n++) g.fillRect(i * 29 + 5 + (n % 2) * 10, y + 8 + n * 10, 5, 3);
  }
  switch (look.hero) {
    case "towers":
      for (const x of day ? [142] : [115, 180]) {
        g.fillStyle = "#203553";
        g.fillRect(x, 43, 52, 223);
        g.fillStyle = "#efbb84";
        for (let j = 0; j < 14; j++) g.fillRect(x + 6, 47 + j * 8, 40, 2);
      }
      break;
    case "pagoda":
      pagoda(g, 190, 268, 0.5, "#2a1f2a");
      break;
    case "river":
      bridge(g, 30, 268, 330, "#5a2f2a", "#ffc0d2");
      break;
    case "falls":
      falls(g, 80, 70, 220, 198, "#1c1830");
      lanterns(g, 20, 40, 330, 6, 16);
      break;
    case "clock":
      dial(g, 180, 112, 72, "#12303a");
      break;
  }
  ink(g, stop.ja, 511, 89, 98, "#fff", "center", 520);
  ink(g, stop.en, 507, 157, 33, "#fff", "center", 365);
  ink(g, stop.code, 847, 103, 45, "#fff", "center");
  g.lineWidth = 7;
  g.strokeStyle = accent;
  g.beginPath();
  g.arc(847, 102, 63, 0, Math.PI * 2);
  g.stroke();
}

type Line = [text: string, size: number, color: string];
function plate(
  b: Kit,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  angle: number,
  key: string,
  bg: string,
  band: string,
  lines: Line[],
  arrow = "",
) {
  const height = Math.round((1000 * h) / w);
  return b.face(
    x,
    y,
    z,
    w,
    h,
    angle,
    key,
    (g) => {
      g.fillStyle = bg;
      g.fillRect(0, 0, 1000, height);
      g.fillStyle = band;
      g.fillRect(0, 0, 24, height);
      const left = arrow ? 210 : 70;
      if (arrow) ink(g, arrow, 110, height / 2, height * 0.7, band, "center");
      const step = height / (lines.length + 0.6);
      lines.forEach(([text, size, color], i) => ink(g, text, left, step * (i + 0.8), size, color, "left", 940 - left));
    },
    768,
  );
}

// Twelve treads between two depths, with route-coloured nosings on the
// edge that faces down the flight. The foot plane follows the same ramp.
function treads(b: Kit, x: number, from: number, to: number, y0: number, y1: number, nosing: number) {
  const down = Math.sign(from - to) * Math.sign(y1 - y0);
  for (let k = 0; k < wing.steps; k++) {
    const a = from + ((to - from) * k) / wing.steps,
      c = from + ((to - from) * (k + 1)) / wing.steps;
    const top = y0 + ((y1 - y0) * (k + 0.5)) / wing.steps;
    const base = Math.min(y0, y1) - 0.25;
    b.box(x, (top + base) / 2, -(a + c) / 2, corridor * 2, top - base, Math.abs(c - a), stone);
    const edge = down > 0 ? Math.max(a, c) : Math.min(a, c);
    b.box(x, top + 0.004, -edge, corridor * 2 - 0.1, 0.012, 0.05, nosing);
  }
}

// One corridor with two flights and a landing, rising from `low` to `high` depth.
function stairwell(b: Kit, s: number, color: number, lowY: number) {
  const x = s * lane;
  const up = s > 0 ? -1 : 1; // depth direction in which the floor rises
  const bottom = s > 0 ? end : start;
  const at = (k: number) => bottom + up * k;
  treads(b, x, at(0), at(flight), lowY, lowY + rise, color);
  b.box(x, lowY + rise - 0.125, -(at(flight) + at(flight + landing)) / 2, corridor * 2, 0.25, landing, stone);
  treads(b, x, at(flight + landing), at(2 * flight + landing), lowY + rise, lowY + 2 * rise, color);
  // Sloped soffits with light strips and a flat ceiling over the landing.
  const rx = s > 0 ? -slope : slope;
  for (const [k, y] of [
    [flight / 2, lowY + rise / 2],
    [1.5 * flight + landing, lowY + 1.5 * rise],
  ] as const) {
    const z = -at(k);
    b.box(x, y + 3.05, z, corridor * 2 + 0.6, 0.12, diagonal + 0.3, ceiling, "paint", 0, 0, false, rx);
    for (const o of [-1.25, 1.25]) {
      b.box(x + o, y + 2.97, z, 0.14, 0.04, diagonal - 0.4, 0xfff4dc, "lit", 0, 0, false, rx);
      // Handrails at both walls, at the usual 0.85 m over the nosings.
      b.box(x + o * 1.72, y + 0.88, z, 0.05, 0.05, diagonal, steel, "alloy", 0, 0, false, rx);
    }
    b.box(x - corridor + 0.03, y + 0.4, z, 0.05, 0.1, diagonal, color, "paint", 0, 0, false, rx);
    b.box(x + corridor - 0.03, y + 0.4, z, 0.05, 0.1, diagonal, color, "paint", 0, 0, false, rx);
  }
  b.box(x, lowY + rise + 3.05, -at(flight + landing / 2), corridor * 2 + 0.6, 0.12, landing, ceiling);
  b.box(x, lowY + rise + 2.97, -at(flight + landing / 2), 2.6, 0.04, 0.14, 0xfff4dc, "lit");
}

export type AwayStation = ReturnType<typeof destination>;

// Stop `index` (1 or more) of the station's Metro line. The street square is
// built by open(), only once the cat is to arrive there; dispose() frees
// every GPU resource this stop created.
export function destination(spec: Platform, low: boolean, index: number) {
  const b = new Kit(spec, true);
  const day = b.day;
  const lineInfo = metroLines[spec.station];
  const stops = lineInfo.stops;
  const here = stops[index]!;
  const look = looks[here.code]!;
  const color = lineInfo.color;
  const band = lineInfo.band;
  const accent = day ? "#b68a3f" : "#c91359";
  const root = b.root;
  root.name = "away · " + here.code;
  root.position.y = 2 * rise;

  // B1 ticket hall: floor, ceiling bays, closed end wall and side walls.
  const hallDepth = split - crossing,
    hallMid = -(crossing + split) / 2;
  b.box(0, -0.06, hallMid, outer * 2 + 0.6, 0.12, hallDepth, stone);
  for (const s of [-1, 1]) b.box(s * lane, -0.06, -(split + start) / 2, corridor * 2, 0.12, start - split + 0.02, stone);
  b.box(0, 3.36, hallMid, outer * 2 + 0.6, 0.12, hallDepth + 0.3, ceiling);
  for (let i = 0; i < 4; i++) {
    const z = -(crossing + 1.2 + i * 2.2);
    b.box(0, 3.27, z, outer * 2 - 1.4, 0.05, 0.16, 0xfff4dc, "lit");
    b.box(0, 3.3, z, outer * 2 - 1.2, 0.04, 0.32, steel, "alloy");
  }
  b.box(0, 1.65, -(crossing - 0.15), outer * 2 + 0.6, 3.5, 0.3, wall);
  for (const s of [-1, 1]) b.box(s * (outer + 0.15), 1.65, hallMid, 0.3, 3.5, hallDepth, wall);
  // Skirting and a route-coloured band along all hall walls.
  b.box(0, 0.08, -(crossing + 0.02), outer * 2, 0.16, 0.04, dark);
  b.box(0, 2.55, -(crossing + 0.02), outer * 2, 0.12, 0.04, color);
  // Wall between the two corridors and the outer returns, facing the hall.
  const innerEdge = lane - corridor - 0.54;
  b.box(0, 1.65, -(split + 0.15), innerEdge * 2, 3.5, 0.3, wall);
  for (const s of [-1, 1]) {
    const from = lane + corridor;
    b.box((s * (from + outer + 0.3)) / 2, 1.65, -(split + 0.15), outer + 0.3 - from, 3.5, 0.3, wall);
  }
  // Recessed ticket machines in the end wall.
  for (let i = 0; i < 4; i++) {
    const x = -2.7 + i * 1.8;
    b.box(x, 0.85, -(crossing - 0.12), 1.1, 1.7, 0.36, 0x3b4b55, "alloy");
    b.box(x, 1.18, -(crossing - 0.32), 0.62, 0.42, 0.02, 0x9bd7ff, "lit");
    b.box(x, 1.82, -(crossing - 0.1), 1.1, 0.12, 0.4, color);
  }

  // Corridor walls run from the hall to the platform or the street.
  for (const s of [-1, 1]) {
    const bottomY = s > 0 ? b2 : levels.b1 - 0.1;
    const top = s > 0 ? 3.4 : levels.street - 0.02;
    for (const e of [-1, 1]) {
      const x = s * lane + e * (corridor + 0.27);
      b.box(x, (bottomY + top) / 2, -(split + end) / 2, 0.54, top - bottomY, end - split, wall);
      b.box(x - e * 0.28, (s > 0 ? b2 : 0) + 0.08, -(split + end) / 2, 0.02, 0.16, end - split, dark);
    }
    b.box(s * lane, 3.36, -(split + start) / 2, corridor * 2 + 0.6, 0.12, start - split + 0.3, ceiling);
    b.box(s * lane, 3.27, -(split + start) / 2, 0.16, 0.04, start - split - 0.6, 0xfff4dc, "lit");
  }
  stairwell(b, 1, color, b2);
  stairwell(b, -1, 0xffce44, levels.b1);
  // B2 lintel between the stair soffit and the platform ceiling.
  b.box(lane, -0.72, -(end - 0.2), corridor * 2 + 0.6, 0.5, 0.4, wall);

  // The exit soffit rises out of the ground as the roof of a glazed entrance
  // housing behind the square's rear opening. Paving fills the back strip.
  for (let k = 0; k < 7; k++) {
    const d = end - 0.5 - k,
      roof = wingHeight(-1, d) + 2.99;
    if (roof < levels.street + 0.25) break;
    for (const e of [-1, 1]) {
      const x = -lane + e * (corridor + 0.15);
      b.box(x, (levels.street + roof) / 2, -d, 0.06, roof - levels.street, 0.98, 0x9ebfc9, "glass");
      b.box(x, roof - 0.04, -d - 0.48, 0.12, 0.08, 0.06, steel, "alloy");
    }
  }
  const strip = 6;
  for (const [left, right] of [
    [square.x - square.halfWidth, -lane - corridor - 0.3],
    [-lane + corridor + 0.3, square.x + square.halfWidth],
  ] as const)
    b.box((left + right) / 2, levels.street - 0.06, -(end - strip / 2), right - left, 0.1, strip, 0x6a6f73);

  // IC gates: navy plinth and side insets on a darker brushed-steel body,
  // a dark deck with recessed readers, and lit lane indicators at both ends.
  const navy = 0x1c2a4a,
    brushed = 0x6f7a80,
    deck = 0x262d33,
    tactile = 0xe2b21c;
  for (const x of gateBank) {
    b.box(x, 0.09, -readers, 0.44, 0.18, gateDepth, navy);
    b.box(x, 0.55, -readers, 0.42, 0.74, gateDepth - 0.04, brushed, "alloy");
    for (const e of [-1, 1]) {
      b.box(x + e * 0.211, 0.56, -readers, 0.008, 0.46, gateDepth - 0.46, navy);
      b.box(x + e * 0.212, 0.83, -readers, 0.008, 0.03, gateDepth - 0.46, color);
    }
    b.box(x, 0.95, -readers, 0.44, 0.06, gateDepth, deck, "alloy");
    b.box(x, 0.915, -readers, 0.445, 0.02, gateDepth, color);
    for (const e of [-1, 1]) {
      const z = -(readers + e * 0.66);
      b.box(x, 0.985, z, 0.3, 0.014, 0.28, 0x0d151c);
      b.box(x, 0.993, z, 0.17, 0.006, 0.15, 0x2a86b0, "lit");
      b.box(x, 0.99, -(readers + e * 0.25), 0.1, 0.012, 0.03, 0x0a0d10);
    }
  }
  // Each end shows the lane to the walker's right: green arrow and number, or a red stop.
  const drawIndicator = (n: number) => (g: CanvasRenderingContext2D) => {
    g.fillStyle = "#0c1216";
    g.fillRect(0, 0, 1000, 1000);
    g.fillStyle = n ? "#2fd877" : "#ff4a3d";
    g.beginPath();
    g.arc(500, 360, 250, 0, Math.PI * 2);
    g.fill();
    ink(g, n ? "↑" : "×", 500, 372, 360, "#0c1216", "center");
    if (n) ink(g, String(n), 500, 820, 260, "#f4f4ed", "center");
  };
  for (const [i, x] of gateBank.entries()) {
    for (const e of [-1, 1]) {
      // From the hall (e < 0) the lane to the right is gateLanes[i]; from the platform, gateLanes[i - 1].
      const n = e < 0 ? (i < gateLanes.length ? i + 1 : 0) : i > 0 ? i : 0;
      b.face(x, 0.62, -(readers + e * (gateDepth / 2 + 0.004)), 0.3, 0.3, e < 0 ? 0 : Math.PI, "gate" + n, drawIndicator(n), 256);
    }
    const shade = contactShadow(1, 0.86);
    shade.scale.set(0.67, 1, 1.67);
    shade.position.set(x, 0.004, -readers);
    root.add(shade);
  }
  // Tactile warning fields at both ends of each lane, with approach chevrons.
  for (const x of gateLanes) {
    for (const e of [-1, 1]) {
      const d = readers + e * (gateDepth / 2 + 0.45);
      b.box(x, 0.006, -d, 0.6, 0.012, 0.6, tactile);
      for (let r = 0; r < 4; r++)
        for (let c = 0; c < 4; c++)
          b.box(x - 0.21 + c * 0.14, 0.014, -(d - 0.21 + r * 0.14), 0.05, 0.01, 0.05, 0xf4ca3a, "paint", 0, 0, true);
      // Route-coloured chevrons point into the lane from the hall side.
      if (e < 0)
        for (const s of [-1, 1])
          b.box(x + s * 0.11, 0.007, -(d - 0.75), 0.3, 0.012, 0.07, color, "paint", 0, (-s * Math.PI) / 4.5);
    }
  }
  // A tactile path into the middle lane and a warning strip at the stair head.
  b.box(lane, 0.005, -(readers - gateDepth / 2 - 2.7), 0.3, 0.012, 1, tactile);
  b.box(lane, 0.005, -(start - 0.18), corridor * 2 - 0.2, 0.012, 0.28, tactile);
  // Route-coloured floor markers lead from the middle of the hall toward the
  // Metro corridor, yellow ones toward the exit flight.
  for (let i = 0; i < 8; i++) {
    const x = 0.9 + i * 1.05;
    b.box(x, 0.008, -(crossing + 4.5), 0.5, 0.012, 0.34, color);
    b.box(-x, 0.008, -(crossing + 4.5), 0.5, 0.012, 0.34, 0xffce44);
  }
  for (const s of [-1, 1])
    for (let i = 0; i < 3; i++) b.box(s * lane, 0.008, -(crossing + 5.6 + i * 1.1), 0.34, 0.012, 0.5, s > 0 ? color : 0xffce44);

  // Wayfinding. Tappable plates carry the walk they start. Each hangs in a
  // steel frame, and its back carries service signage for the other direction.
  const exitLines: Line[] = [
    ["出口  地上 1F", 64, exitYellow],
    ["Exit to street · 往地面出口", 46, "#f4f4ed"],
  ];
  // The Metro corridor serves both directions except at the far terminus.
  const ends = [stops[0]!, ...(index < stops.length - 1 ? [stops.at(-1)!] : [])];
  const serviceLines: Line[] = [
    [lineInfo.ja + "  " + ends.map((s) => s.ja).join("・") + " 方面", 58, "#14232d"],
    [lineInfo.en + " for " + ends.map((s) => s.en).join(" / ") + " · " + lineInfo.sc, 40, "#253b41"],
  ];
  const hang = (key: string, x: number, y: number, z: number, angle: number, front: boolean, arrow: string, backArrow: string) => {
    const dz = -Math.cos(angle);
    b.box(x, y, z + dz * 0.05, 3.3, 0.66, 0.08, dark, "alloy", 0, angle);
    for (const h of [-0.345, 0.345]) b.box(x, y + h, z + dz * 0.05, 3.36, 0.03, 0.12, steel, "alloy", 0, angle);
    for (const w of [-1.665, 1.665]) b.box(x + w * Math.cos(angle), y, z + dz * 0.05, 0.03, 0.72, 0.12, steel, "alloy", 0, angle);
    const m = front
      ? plate(b, x, y, z, 3.2, 0.58, angle, key, "#1d1d1f", exitYellow, exitLines, arrow)
      : plate(b, x, y, z, 3.2, 0.58, angle, key, "#f4f4ed", band, serviceLines, arrow);
    if (front) m.userData.awayStop = 0;
    else m.userData.toMetro = true;
    // The reverse face: Metro service on the back of exit plates and vice versa.
    const back = front
      ? plate(b, x, y, z + dz * 0.1, 3.2, 0.58, angle + Math.PI, key + "-back", "#f4f4ed", band, serviceLines, backArrow)
      : plate(b, x, y, z + dz * 0.1, 3.2, 0.58, angle + Math.PI, key + "-back", "#1d1d1f", exitYellow, exitLines, backArrow);
    if (front) back.userData.toMetro = true;
    else back.userData.awayStop = 0;
    return m;
  };
  hang("exit-hall", -lane, 2.75, -(split - 0.35), 0, true, "↑", "←");
  hang("metro-hall", lane, 2.75, -(split - 0.35), 0, false, "↓", "→");
  hang("exit-gates", lane, 2.6, -(readers + 1.4), Math.PI, true, "↑", "↓");
  hang("exit-landing", lane, b2 + rise + 2.5, -(end - flight - landing / 2) + 0.7, Math.PI, true, "↑", "↓");
  for (const s of [-1, 1]) {
    for (const o of [-1.3, 1.3]) b.rod(s * lane + o, 3.13, -(split - 0.35), 0.015, 0.4, steel);
  }
  for (const o of [-1.3, 1.3]) b.rod(lane + o, 3.0, -(readers + 1.4), 0.015, 0.7, steel);
  // Fare line board over the gates and a station nameplate on the hall wall.
  plate(b, lane, 2.05, -(readers - gateDepth / 2 - 0.3), 4.2, 0.5, 0, "gates", "#14232d", band, [
    ["改札 Fare gates · 剪票口  IC", 52, "#f4f4ed"],
  ]);
  for (const o of [-1.8, 1.8]) b.rod(lane + o, 2.8, -(readers - gateDepth / 2 - 0.3), 0.015, 1.1, steel);
  const name = b.face(0, 1.85, -(split - 0.01), 5.6, 1.15, 0, "here", (g) => {
    g.fillStyle = "#f4f4ed";
    g.fillRect(0, 0, 1000, 205);
    g.fillStyle = band;
    g.fillRect(0, 178, 1000, 27);
    g.beginPath();
    g.arc(105, 88, 68, 0, Math.PI * 2);
    g.fill();
    ink(g, here.code, 105, 88, 54, "white", "center");
    ink(g, here.ja, 560, 62, 86, "#14232d", "center", 640);
    ink(g, here.en + " · " + here.sc, 560, 140, 42, "#253b41", "center", 680);
  }, 1024);
  name.userData.awayStop = 0;

  // Tiled wainscot, a granite floor border and recessed footlights along
  // the hall walls, in the stop's own colours.
  const { tile, grout, warm } = look;
  const border = 0x55585c;
  const wainscot = (x: number, z: number, length: number, ry: number) => {
    b.box(x, 0.66, z, length, 1.1, 0.02, tile, "paint", 0, ry);
    b.box(x, 1.24, z, length, 0.05, 0.04, steel, "alloy", 0, ry);
    for (const h of [0.39, 0.66, 0.93]) b.box(x, h, z, length, 0.008, 0.024, grout, "paint", 0, ry);
    const n = Math.floor(length / 0.6);
    for (let i = 1; i < n; i++) {
      const o = -length / 2 + (i * length) / n;
      b.box(x + o * Math.cos(ry), 0.66, z - o * Math.sin(ry), 0.008, 1.1, 0.024, grout, "paint", 0, ry);
    }
  };
  wainscot(0, -(crossing + 0.012), outer * 2, 0);
  for (const s of [-1, 1]) wainscot(s * (outer - 0.012), hallMid, hallDepth, Math.PI / 2);
  wainscot(0, -(split - 0.012), innerEdge * 2, 0);
  b.box(0, 0.004, -(crossing + 0.2), outer * 2, 0.008, 0.4, border);
  for (const s of [-1, 1]) b.box(s * (outer - 0.2), 0.004, hallMid, 0.4, 0.008, hallDepth, border);
  for (let i = 0; i < 9; i++) {
    const x = -outer + 1.3 + i * 2.55;
    if (Math.abs(x) < 3.6) continue;
    b.box(x, 0.12, -(crossing + 0.03), 0.32, 0.05, 0.02, warm, "lit");
  }
  for (const s of [-1, 1])
    for (let i = 0; i < 3; i++) b.box(s * (outer - 0.03), 0.12, -(crossing + 1.6 + i * 2.8), 0.02, 0.05, 0.32, warm, "lit");

  // Slim lightboxes with local culture posters on both side walls.
  for (const [i, [ja, en, sub, light, deep, art]] of look.posters.entries()) {
    const s = i ? 1 : -1;
    const x = s * (outer - 0.045),
      z = hallMid - 1.2;
    b.box(x, 1.75, z, 0.07, 1.72, 0.92, dark, "alloy");
    for (const h of [0.88, -0.88]) b.box(x - s * 0.02, 1.75 + h, z, 0.04, 0.025, 0.9, warm, "lit");
    b.face(x - s * 0.04, 1.75, z, 0.82, 1.6, -s * (Math.PI / 2), "poster" + i, (g) => {
      const tall = 1951;
      const sky = g.createLinearGradient(0, 0, 0, tall);
      sky.addColorStop(0, light);
      sky.addColorStop(1, deep);
      g.fillStyle = sky;
      g.fillRect(0, 0, 1000, tall);
      posterArt(g, art, deep);
      ink(g, ja, 500, 300, 118, "#ffffff", "center", 880);
      ink(g, en, 500, 450, 62, "#ffffff", "center", 880, 600);
      ink(g, sub, 500, 1620, 70, "#ffffff", "center", 880);
      ink(g, here.code + "  " + here.ja, 500, 1800, 54, "#ffffffcc", "center");
    }, 384);
  }
  const animate = look.feature?.(b, root, low);

  // B2, on this stop's platform: the name board with both neighbours, name
  // strips on the end walls, the mural and the exit sign over the stairs.
  const board = b.face(
    nameplateAt.x,
    nameplateAt.y + b2,
    nameplateAt.z,
    nameplateAt.width,
    nameplateAt.height,
    0,
    "station",
    (g) => drawNameplate(g, lineInfo, index, accent),
    1024,
  );
  board.userData.board = true;
  for (const [x, angle] of [
    [0.37, Math.PI / 2],
    [outer - 0.05, -Math.PI / 2],
  ] as const)
    for (const depth of [end + 2.2, end + 7.6])
      b.face(x, b2 + 2.78, -depth, 1.7, 0.3, angle, "strip", (g) => {
        g.fillStyle = "#f4f4ed";
        g.fillRect(0, 0, 1000, 176);
        g.fillStyle = accent;
        g.fillRect(0, 0, 176, 176);
        ink(g, here.code, 88, 92, 64, "#fff", "center");
        ink(g, here.ja, 210, 70, 70, "#14232d", "left", 500);
        ink(g, here.en, 210, 140, 34, "#253b41", "left", 500);
        ink(g, lineInfo.ja, 965, 90, 40, accent, "right", 260);
      }, 512);
  const bay = backBay.right - backBay.left,
    bayX = (backBay.left + backBay.right) / 2;
  const exit = b.face(lane, b2 + 2.88, -end - 0.171, 3.6, 0.52, Math.PI, "exit", (g) => {
    g.fillStyle = "#1d1d1f";
    g.fillRect(0, 0, 1000, 144);
    g.fillStyle = "#ffce44";
    g.fillRect(0, 0, 18, 144);
    ink(g, "↑", 92, 74, 104, "#ffce44", "center");
    ink(g, "出口・改札  Exit · 出口", 175, 50, 54, "#ffce44", "left", 800);
    ink(g, here.ja + " " + here.en + " · 1F", 175, 111, 34, "#f4f4ed", "left", 800);
  });
  exit.userData.awayStop = 0;
  b.face(bayX, b2 + 1.62, -end - 0.171, bay - 0.5, (bay - 0.5) * 0.268, Math.PI, "city", (g) => mural(g, look, here, accent, day), 1536);

  if (!low) {
    for (let i = 0; i < 3; i++) b.glow(-5 + i * 5, 3.0, hallMid, 7, 2.4, warm, 0.13);
    for (const s of [-1, 1]) b.glow(s * lane, 1.2 + (s > 0 ? -2 : 2), -(start + end) / 2, 4, 6, warm, 0.1);
  }
  b.build();

  // Gate flaps open for the cat, like the home fare line.
  const flapMat = new T.MeshStandardMaterial({ color: 0x147e72, roughness: 0.33, metalness: 0.25 });
  const flapGeo = new T.BoxGeometry(0.487, 0.474, 0.041);
  const flaps = gateLanes.map((x) =>
    [-1, 1].map((side) => {
      const leaf = new T.Mesh(flapGeo, flapMat);
      leaf.position.set(x + side * 0.244, 0.514, -readers);
      root.add(leaf);
      return leaf;
    }),
  );
  const open = gateLanes.map(() => 0);
  let surface: ReturnType<typeof arrivalSquare> | undefined;
  return {
    index,
    root,
    get opened() {
      return surface !== undefined;
    },
    // Build the street square on first need.
    open() {
      if (surface) return;
      surface = arrivalSquare(spec, low, squares[here.code]);
      surface.root.name = "arrival · " + here.en;
      surface.root.position.set(square.x, levels.street, -square.depth);
      surface.root.rotation.y = Math.PI;
      root.add(surface.root);
    },
    update(dt: number, x: number, depth: number, y: number) {
      surface?.update(dt);
      animate?.(dt);
      for (const [i, lx] of gateLanes.entries()) {
        const near = Math.abs(y) < 0.5 && Math.abs(depth - readers) < 2.05 && Math.abs(x - lx) < 0.8;
        open[i] = T.MathUtils.damp(open[i]!, near ? 1 : 0, 15, dt);
        for (const [j, leaf] of flaps[i]!.entries()) {
          leaf.scale.x = 1 - 0.98 * open[i]!;
          leaf.position.x = lx + (j ? 1 : -1) * (0.49 - 0.245 * leaf.scale.x);
        }
      }
    },
    // Every mesh below root was created for this stop alone.
    dispose() {
      release(root);
      surface = undefined;
    },
  };
}
