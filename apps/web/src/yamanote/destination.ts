import * as T from "three";
import { Kit, release, type Platform } from "../../../../stations/shared/yamanote/kit.ts";
import { ink } from "../../../../stations/shared/yamanote/graphics.ts";
import { contactShadow } from "../explorer/contactShadow.ts";
import { arrivalSquare, type Square } from "./arrivalSquare.ts";
import { iidabashi, ushigomeKagurazaka, ushigomeYanagicho } from "./canalSquares.ts";
import { backBay, drawNameplate, nameplateAt } from "./metro.ts";
import { junctionAt, lines, type LineId, type MetroStop } from "./network.ts";
import { higashiShinjuku, shinjukuNishiguchi, wakamatsuKawada } from "./northSquares.ts";
import { nakanoSakaue, nishiShinjuku } from "./oedoSquares.ts";
import { wing, wingHeight } from "./passage.ts";
import { corridor, gateBank, gateDepth, gateLanes, levels, square, transferSpot } from "./remote.ts";
import { platformX, queueDepth } from "./service.ts";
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

type Art =
  | "tram"
  | "skyline"
  | "pagoda"
  | "river"
  | "lanterns"
  | "falls"
  | "clock"
  | "canal"
  | "steps"
  | "willow"
  | "greenhouse"
  | "roses"
  | "neon"
  | "railway";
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

// Square content per stop. Y10 and E28 use the defaults in arrivalSquare.ts,
// chosen by the stop's own line (day for Yurakucho, night for Oedo).
// Iidabashi's two stations share one square.
const squares: Partial<Record<string, (s: Square) => void>> = {
  Y11: gokokuji,
  Y12: edogawabashi,
  Y13: iidabashi,
  E06: iidabashi,
  E05: ushigomeKagurazaka,
  E04: ushigomeYanagicho,
  E03: wakamatsuKawada,
  E02: higashiShinjuku,
  E01: shinjukuNishiguchi,
  E29: nishiShinjuku,
  E30: nakanoSakaue,
};

// The scene settings a stop is built with: its own line's hour, except that
// Iidabashi's two stations share the game's, so the walk between them keeps
// one square and one light (golden water by day, blue hour by night).
export function stopSpec(spec: Platform, line: LineId, code: string): Platform {
  if (code === "Y13" || code === "E06") return spec;
  return { ...spec, station: lines[line].letter === "Y" ? "ikebukuro" : "shinjuku" };
}

// A wide lit banner over the ticket machines, in the stop's colours, with a
// small repeating motif: each new hall gets its own.
const banner =
  (ja: string, en: string, from: string, to: string, ink0: string, motif: (g: CanvasRenderingContext2D, x: number) => void): Feature =>
  (b) => {
    b.face(0, 2.17, -(crossing + 0.03), 6.6, 0.56, Math.PI, "banner", (g) => {
      const sky = g.createLinearGradient(0, 0, 1000, 0);
      sky.addColorStop(0, from);
      sky.addColorStop(1, to);
      g.fillStyle = sky;
      g.fillRect(0, 0, 1000, 85);
      for (const x of [60, 940]) motif(g, x);
      ink(g, ja, 500, 34, 34, ink0, "center", 700);
      ink(g, en, 500, 66, 18, ink0, "center", 700);
    }, 1024);
    return undefined;
  };
const dot = (color: string, r: number) => (g: CanvasRenderingContext2D, x: number) => {
  g.fillStyle = color;
  g.beginPath();
  g.arc(x, 42, r, 0, Math.PI * 2);
  g.fill();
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
  // Iidabashi: one hall for both stations, on the outer moat.
  Y13: {
    tile: 0x3f7f8c,
    grout: 0x2a5a66,
    warm: 0xffd8a0,
    sky: ["#28466e", "#f2b46a"],
    hero: "canal",
    posters: [
      ["外濠の船着場", "Moat boat landing", "運河カフェと花屋", "#ffd59a", "#1f3f5c", "canal"],
      ["外濠の鉄橋", "Moat rail bridge", "飯田橋 Iidabashi", "#bfe0f0", "#20304a", "railway"],
    ],
    feature: banner("外濠 船着場", "Outer moat boat landing · 飯田橋", "#bfe6ee", "#ffd59a", "#173848", dot("#2d6f86", 18)),
  },
  E05: {
    tile: 0x5a4a3c,
    grout: 0x3a2e24,
    warm: 0xffd39a,
    sky: ["#1c1a3a", "#b4586a"],
    hero: "steps",
    posters: [
      ["神社の石段", "Shrine steps", "石畳の小路", "#f2c6a0", "#3a2230", "steps"],
      ["和傘と甘味", "Parasols and sweets", "牛込神楽坂", "#ffd2dc", "#4a1f33", "lanterns"],
    ],
    feature: banner("石畳の小路", "Stone lane · 牛込神乐坂", "#3a2a3a", "#8a3a4a", "#ffe6d0", dot("#e2443a", 26)),
  },
  E04: {
    tile: 0x6b8f5a,
    grout: 0x4a6a3c,
    warm: 0xfff0c0,
    sky: ["#14283a", "#6a9a7a"],
    hero: "willow",
    posters: [
      ["柳の広場", "Willow court", "蕎麦と陶器", "#cfe8b0", "#243a20", "willow"],
      ["電車の記念館", "Tram museum", "牛込柳町", "#f2c0a0", "#4a2a1f", "tram"],
    ],
    feature: banner("柳の広場", "Willow court · 牛込柳町", "#2a4a2a", "#6a9a5a", "#f4ffe8", dot("#a8d880", 20)),
  },
  E03: {
    tile: 0xa8c8b8,
    grout: 0x6a8a7a,
    warm: 0xe8fff0,
    sky: ["#16283a", "#7ac0a0"],
    hero: "greenhouse",
    posters: [
      ["ガラスの温室", "Glasshouse", "薬草茶屋", "#c8f0dc", "#1a3a2c", "greenhouse"],
      ["バラ園", "Rose garden", "植物の本屋", "#ffc8d4", "#4a1a2c", "roses"],
    ],
    feature: banner("ガラスの温室", "Glasshouse · 若松河田", "#d8f4e4", "#ffd0dc", "#1a3a2c", dot("#e0567a", 20)),
  },
  E02: {
    tile: 0x3a2f5a,
    grout: 0x241c3c,
    warm: 0xff9adc,
    sky: ["#0e0a24", "#6a2a8a"],
    hero: "neon",
    posters: [
      ["光の庭", "Light garden", "東新宿", "#d8a0ff", "#1e0f3a", "neon"],
      ["深夜食堂", "Night diner", "音楽の店", "#ffcf8f", "#3a1a1a", "lanterns"],
    ],
    feature: banner("光の庭", "Light garden · 东新宿", "#1a0f3a", "#5a1a6a", "#ffd8ff", dot("#7af0ff", 16)),
  },
  E01: {
    tile: 0x8a8f96,
    grout: 0x5a5f66,
    warm: 0xffe2b0,
    sky: ["#101a30", "#c87a4a"],
    hero: "railway",
    posters: [
      ["大時計の広場", "Clock plaza", "新宿西口", "#ffe0a8", "#2a2030", "clock"],
      ["高架下の居酒屋", "Izakaya under the tracks", "カメラ店", "#ffb27a", "#2a1410", "railway"],
    ],
    feature: banner("新宿西口 大時計", "Clock plaza · 新宿西口", "#2a2030", "#8a4a2a", "#ffe6c0", dot("#ffcf6a", 22)),
  },
};
looks.E06 = looks.Y13!;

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
    case "canal":
      canal(g, 0, 700, 1000, 660, deep);
      return;
    case "steps":
      steps(g, 500, 1360, 1.5, deep);
      return;
    case "willow":
      willow(g, 500, 1360, 1.6, deep);
      return;
    case "greenhouse":
      greenhouse(g, 500, 1360, 1.5, deep);
      return;
    case "roses":
      roses(g, 60, 1000, 880, 360, deep);
      return;
    case "neon":
      neon(g, 80, 700, 840, 660);
      return;
    case "railway":
      railway(g, 0, 1360, 1000, deep);
      return;
  }
}

// Water with reflections, a boat at the landing and a girder bridge above.
function canal(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, deep: string) {
  g.fillStyle = "#4d8fb0";
  g.fillRect(x, y + h * 0.58, w, h * 0.42);
  g.strokeStyle = "#ffe2a8";
  g.lineWidth = w * 0.006;
  for (let i = 0; i < 9; i++) {
    const rx = x + ((i * 0.137) % 0.9) * w,
      ry = y + h * (0.66 + 0.035 * (i % 5));
    g.beginPath();
    g.moveTo(rx, ry);
    g.lineTo(rx + w * 0.09, ry);
    g.stroke();
  }
  g.fillStyle = deep;
  g.beginPath();
  g.moveTo(x + w * 0.18, y + h * 0.6);
  g.lineTo(x + w * 0.52, y + h * 0.6);
  g.lineTo(x + w * 0.47, y + h * 0.68);
  g.lineTo(x + w * 0.23, y + h * 0.68);
  g.closePath();
  g.fill();
  g.fillRect(x + w * 0.27, y + h * 0.53, w * 0.14, h * 0.07);
  // Girder bridge with a train on it.
  g.fillRect(x, y + h * 0.18, w, h * 0.04);
  g.fillRect(x, y + h * 0.32, w, h * 0.03);
  g.lineWidth = w * 0.008;
  g.strokeStyle = deep;
  for (let i = 0; i < 12; i++) {
    g.beginPath();
    g.moveTo(x + (i * w) / 12, y + h * 0.22);
    g.lineTo(x + ((i + 1) * w) / 12, y + h * 0.32);
    g.stroke();
  }
  for (const px of [0.1, 0.9]) g.fillRect(x + w * px - w * 0.02, y + h * 0.35, w * 0.04, h * 0.24);
  g.fillStyle = "#f2c14a";
  g.fillRect(x + w * 0.35, y + h * 0.1, w * 0.4, h * 0.075);
}

// Stone steps climbing to a small shrine roof.
function steps(g: CanvasRenderingContext2D, x: number, base: number, k: number, color: string) {
  g.fillStyle = color;
  for (let i = 0; i < 9; i++) {
    const w = (300 - i * 18) * k;
    g.fillRect(x - w / 2, base - (i + 1) * 22 * k, w, 18 * k);
  }
  const top = base - 210 * k;
  g.fillRect(x - 70 * k, top - 90 * k, 14 * k, 90 * k);
  g.fillRect(x + 56 * k, top - 90 * k, 14 * k, 90 * k);
  g.fillStyle = "#c8402c";
  g.fillRect(x - 100 * k, top - 104 * k, 200 * k, 16 * k);
  g.fillRect(x - 84 * k, top - 78 * k, 168 * k, 10 * k);
}

function willow(g: CanvasRenderingContext2D, x: number, base: number, k: number, color: string) {
  g.fillStyle = color;
  g.fillRect(x - 14 * k, base - 260 * k, 28 * k, 260 * k);
  g.strokeStyle = "#7fbf6a";
  g.lineWidth = 5 * k;
  for (let i = 0; i < 26; i++) {
    const a = (i / 25 - 0.5) * 2.4,
      sx = x + Math.sin(a) * 40 * k,
      sy = base - 270 * k;
    g.beginPath();
    g.moveTo(sx, sy);
    g.quadraticCurveTo(sx + Math.sin(a) * 160 * k, sy - 60 * k, sx + Math.sin(a) * 190 * k, sy + (110 + (i % 4) * 30) * k);
    g.stroke();
  }
}

function greenhouse(g: CanvasRenderingContext2D, x: number, base: number, k: number, color: string) {
  const w = 300 * k,
    h = 240 * k;
  g.fillStyle = "#d8fff099";
  g.beginPath();
  g.moveTo(x - w, base);
  g.lineTo(x - w, base - h * 0.6);
  g.quadraticCurveTo(x, base - h * 1.5, x + w, base - h * 0.6);
  g.lineTo(x + w, base);
  g.closePath();
  g.fill();
  g.strokeStyle = color;
  g.lineWidth = 6 * k;
  g.stroke();
  for (let i = 1; i < 6; i++) {
    const px = x - w + (i * 2 * w) / 6;
    g.beginPath();
    g.moveTo(px, base);
    g.lineTo(px, base - h * (0.6 + 0.45 * Math.sin((Math.PI * i) / 6)));
    g.stroke();
  }
  g.fillStyle = "#4a9a5a";
  for (let i = 0; i < 7; i++) {
    g.beginPath();
    g.arc(x - w * 0.8 + i * w * 0.27, base - 30 * k, 34 * k, 0, Math.PI * 2);
    g.fill();
  }
}

function roses(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string) {
  g.fillStyle = color;
  g.fillRect(x, y + h * 0.8, w, h * 0.2);
  for (let i = 0; i < 22; i++) {
    const rx = x + ((i * 0.173) % 1) * w,
      ry = y + h * (0.2 + 0.55 * (((i * 0.61) % 1) * 1));
    g.fillStyle = "#3f7a3a";
    g.beginPath();
    g.ellipse(rx + 18, ry + 14, 22, 10, 0.6, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = i % 3 ? "#e0405a" : "#ff9ab0";
    g.beginPath();
    g.arc(rx, ry, 24 + (i % 3) * 6, 0, Math.PI * 2);
    g.fill();
  }
}

function neon(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  const colors = ["#7af0ff", "#ff6adf", "#ffe46a", "#9a7aff", "#6aff9a"];
  for (let i = 0; i < 11; i++) {
    const px = x + (i * w) / 10,
      top = y + h * (0.1 + 0.3 * Math.abs(Math.sin(i * 1.9)));
    g.fillStyle = colors[i % colors.length]! + "44";
    g.fillRect(px - 16, top, 32, y + h - top);
    g.fillStyle = colors[i % colors.length]!;
    g.fillRect(px - 5, top, 10, y + h - top);
  }
}

// A brick viaduct with lit arches and a train along the top.
function railway(g: CanvasRenderingContext2D, x0: number, base: number, w: number, color: string) {
  const k = w / 1000;
  g.fillStyle = color;
  g.fillRect(x0, base - 330 * k, w, 330 * k);
  for (let i = 0; i < 5; i++) {
    const ax = x0 + (100 + i * 200) * k;
    g.fillStyle = "#ffb85a";
    g.beginPath();
    g.moveTo(ax - 70 * k, base);
    g.lineTo(ax - 70 * k, base - 160 * k);
    g.arc(ax, base - 160 * k, 70 * k, Math.PI, 0);
    g.lineTo(ax + 70 * k, base);
    g.closePath();
    g.fill();
  }
  g.fillStyle = "#e8eef0";
  g.fillRect(x0 + 120 * k, base - 420 * k, 760 * k, 80 * k);
  g.fillStyle = "#2a7a2e";
  g.fillRect(x0 + 120 * k, base - 368 * k, 760 * k, 12 * k);
  g.fillStyle = "#9fd0ff";
  for (let i = 0; i < 9; i++) g.fillRect(x0 + (140 + i * 82) * k, base - 410 * k, 56 * k, 30 * k);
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
    case "canal":
      canal(g, 20, 40, 340, 228, "#1c2a3a");
      break;
    case "steps":
      steps(g, 190, 268, 0.6, "#2a1f2a");
      break;
    case "willow":
      willow(g, 190, 268, 0.62, "#1f2a1a");
      break;
    case "greenhouse":
      greenhouse(g, 190, 268, 0.55, "#1a3a2c");
      break;
    case "roses":
      roses(g, 30, 120, 320, 148, "#2a1a20");
      break;
    case "neon":
      neon(g, 30, 40, 320, 228);
      break;
    case "railway":
      railway(g, 20, 268, 340, "#2a1a14");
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

// Interchange wayfinding at a junction. In the hall, identical from either
// platform: a two-colour path from the Metro corridor to a floor roundel
// where the change turns back, under a double-sided transfer board. On this
// platform: wall boards in the other line's colour and floor chevrons from
// the boarding point to the stairs.
function interchange(
  b: Kit,
  kind: "walk" | "platform",
  line: (typeof lines)[LineId],
  here: MetroStop,
  other: (typeof lines)[LineId],
  there: MetroStop,
) {
  const walk = kind === "walk";
  const [a, c] = walk ? [lines.Y, lines.N] : [lines.E, lines.E];
  const second = walk ? c.color : 0xf4f4ed;
  const { x, depth } = transferSpot;
  // Floor roundel at the turn.
  for (const [r, col] of [
    [1.1, a.color],
    [0.82, second],
    [0.56, 0x1d2a33],
  ] as const) {
    const disc = new T.Mesh(
      new T.CircleGeometry(r, 40),
      new T.MeshBasicMaterial({ color: col, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -1 - r }),
    );
    disc.rotation.x = -Math.PI / 2;
    disc.position.set(x, 0.01 + (1.1 - r) * 0.004, -depth);
    b.root.add(disc);
  }
  // Path from the corridor mouth to the roundel, alternating the two colours.
  const from = { x: lane, depth: split - 0.4 };
  const n = 9;
  const heading = Math.atan2(x - from.x, -(depth + 1.2 - from.depth));
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    const px = from.x + (x - from.x) * t,
      pd = from.depth + (depth + 1.2 - from.depth) * t;
    b.box(px, 0.009, -pd, 0.42, 0.012, 0.24, i % 2 ? second : a.color, "paint", 0, heading);
  }
  // The transfer board hangs just past the roundel, facing the corridor.
  const z = -(depth - 1.0);
  const lines2: [string, string] = walk
    ? ["乗換  有楽町線 Y13 ⇄ 大江戸線 E06", "Transfer · Yurakucho ⇄ Oedo · 换乘 有乐町线 ⇄ 大江户线"]
    : ["のりかえ  大江戸線  都庁前 E28", "Change platform · Shinjuku · Nakano-sakaue ⇄ Iidabashi · 换乘"];
  const board = (g: CanvasRenderingContext2D) => {
    g.fillStyle = "#14232d";
    g.fillRect(0, 0, 1000, 188);
    g.fillStyle = a.band;
    g.fillRect(0, 0, 500, 14);
    g.fillStyle = walk ? c.band : "#f4f4ed";
    g.fillRect(500, 0, 500, 14);
    ink(g, "⇄", 80, 100, 96, walk ? c.hud : a.hud, "center");
    ink(g, lines2[0], 160, 76, 54, "#f4f4ed", "left", 800);
    ink(g, lines2[1], 160, 144, 30, "#c8d4da", "left", 800);
  };
  b.box(x, 2.85, z, 3.7, 0.74, 0.08, dark, "alloy");
  for (const o of [-1.5, 1.5]) b.rod(x + o, 3.15, z, 0.015, 0.4, steel);
  b.face(x, 2.85, z - 0.05, 3.6, 0.68, Math.PI, "transfer", board, 1024);
  b.face(x, 2.85, z + 0.05, 3.6, 0.68, 0, "transfer", board, 1024);
  // B2: boards on both platform walls and chevrons to the stairs.
  const at = other.stops.indexOf(there);
  const ends = walk
    ? [there]
    : [...(at > 0 ? [other.stops[0]!] : []), ...(at < other.stops.length - 1 ? [other.stops.at(-1)!] : [])];
  const toward = ends.map((s) => s.ja).join("・");
  const towardEn = ends.map((s) => s.en).join(" · ");
  const wallBoard = (g: CanvasRenderingContext2D) => {
    g.fillStyle = "#f4f4ed";
    g.fillRect(0, 0, 1000, 192);
    g.fillStyle = other.band;
    g.fillRect(0, 0, 190, 192);
    ink(g, other.letter, 95, 100, 110, "#fff", "center");
    ink(g, (walk ? "↑ 乗換 " : "↑ のりかえ ") + other.ja + "  " + (walk ? there.code + " " + there.ja : toward + " 方面"), 220, 66, 50, "#14232d", "left", 760);
    ink(
      g,
      (walk ? "Walk to " + other.en + " " + there.code : "Change for " + towardEn) + " · " + here.code + " " + line.sc,
      220,
      146,
      30,
      "#253b41",
      "left",
      760,
    );
  };
  for (const [wx, angle] of [
    [0.46, Math.PI / 2],
    [outer - 0.14, -Math.PI / 2],
  ] as const)
    b.face(wx, b2 + 2.45, -(end + 4.9), 2.6, 0.5, angle, "to-" + other.id, wallBoard, 768);
  const start2 = { x: platformX, depth: queueDepth - 1 };
  const stop2 = { x: lane, depth: end + 0.8 };
  const turn = Math.atan2(stop2.x - start2.x, -(stop2.depth - start2.depth));
  for (let i = 0; i < 7; i++) {
    const t = (i + 0.5) / 7;
    const px = start2.x + (stop2.x - start2.x) * t,
      pd = start2.depth + (stop2.depth - start2.depth) * t;
    for (const s of [-1, 1])
      b.box(px + s * 0.1 * Math.cos(turn), b2 + 0.009, -pd + s * 0.1 * Math.sin(turn), 0.3, 0.012, 0.07, other.color, "paint", 0, turn + (s * Math.PI) / 4.5);
  }
}

export type AwayStation = ReturnType<typeof destination>;

// One platform away from the hub: stop `index` of `line`. The street square is
// built by open(), only once the cat is to arrive there; dispose() frees
// every GPU resource this stop created. At a junction both platforms build
// the same B1 hall, stairs and signs, so a change of platform swaps builds
// in the hall without a visible change; only B2 tells the lines apart.
export function destination(gameSpec: Platform, low: boolean, line: LineId, index: number) {
  const lineInfo = lines[line];
  const stops = lineInfo.stops;
  const here = stops[index]!;
  const spec = stopSpec(gameSpec, line, here.code);
  const b = new Kit(spec, true);
  const day = b.day;
  const look = looks[here.code]!;
  const junction = junctionAt({ line, index });
  const other = junction && lines[junction.to.line];
  const there = other?.stops[junction!.to.index];
  // The hall, both flights and the fare line use one colour at a junction:
  // Yurakucho gold at Iidabashi, Oedo magenta at Tochomae.
  const shared = junction?.kind === "walk" ? lines.Y : lineInfo;
  const color = shared.color;
  const band = shared.band;
  const accent = lineInfo.accent;
  const root = b.root;
  root.name = "away · " + line + " " + here.code;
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
  // The Metro corridor serves each direction this platform has. At a junction
  // it leads to both platforms, and says so the same way from either.
  const ends = [...(index > 0 ? [stops[0]!] : []), ...(index < stops.length - 1 ? [stops.at(-1)!] : [])];
  const serviceLines: Line[] =
    junction?.kind === "walk"
      ? [
          ["有楽町線 Y13 ・ 大江戸線 E06  のりば", 54, "#14232d"],
          ["Yurakucho Y13 · Oedo E06 platforms · 有乐町线・大江户线", 36, "#253b41"],
        ]
      : junction
        ? [
            ["大江戸線  新宿・中野坂上 ／ 飯田橋 方面", 54, "#14232d"],
            ["Oedo Line for Shinjuku · Nakano-sakaue / Iidabashi · 大江户线", 36, "#253b41"],
          ]
        : [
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
  // Iidabashi's hall names both stations, in the same order from either.
  const roundels: [string, string][] =
    junction?.kind === "walk" ? [["Y13", lines.Y.band], ["E06", lines.N.band]] : [[here.code, band]];
  const name = b.face(0, 1.85, -(split - 0.01), 5.6, 1.15, 0, "here", (g) => {
    g.fillStyle = "#f4f4ed";
    g.fillRect(0, 0, 1000, 205);
    g.fillStyle = band;
    g.fillRect(0, 178, 1000, 27);
    for (const [k, [code, ring]] of roundels.entries()) {
      const x = 90 + k * 130;
      g.fillStyle = ring;
      g.beginPath();
      g.arc(x, 88, 60, 0, Math.PI * 2);
      g.fill();
      ink(g, code, x, 88, 46, "white", "center");
    }
    const mid = roundels.length > 1 ? 620 : 560;
    ink(g, here.ja, mid, 62, 86, "#14232d", "center", 600);
    ink(g, here.en + " · " + here.sc, mid, 140, 42, "#253b41", "center", 620);
  }, 1024);
  name.userData.awayStop = 0;
  if (junction && other && there) interchange(b, junction.kind, lineInfo, here, other, there);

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
    line,
    code: here.code,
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
