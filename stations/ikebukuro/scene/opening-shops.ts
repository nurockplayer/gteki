import type { Opening, Shop } from "./kit_shops.ts";

// ISP South Hall stalls 2–7, in floor-guide order from the Metro entrance.
const tenants = [
  ["パールレディ茶バル", "PEARL LADIE TEA BAR", "#285b49", "cafe"],
  ["新宿さぽてん", "SHINJUKU SAPOTEN", "#923c29", "deli"],
  ["二代目 魚日出屋", "NIDAIME UOHIDE-YA", "#24546a", "deli"],
  ["鶏むら亭", "TORIMURA-TEI", "#92551f", "deli"],
  ["昇竜園", "SHORYUEN DELI", "#543861", "deli"],
  ["フロ・プレステージョ", "FLO PRESTEGIO", "#842f4e", "sweets"],
] as const;

export function openingShops(shops: readonly Shop[], openings: readonly Opening[]) {
  const original = shops.find((entry) => entry.id === "ph-ikb-b1e-09")!;
  const bay = openings.find((opening) => opening.polygon_ids[0] === original.openings[0])!;
  const normal = bay.normal_deg * Math.PI / 180;
  const width = bay.width / tenants.length;
  const row = tenants.map(([ja, en, accent, display], index) => {
    const id = `${original.id}-isp-${index}`;
    const offset = (index - (tenants.length - 1) / 2) * width;
    const [x, y, z] = bay.centre;
    const opening: Opening = {
      ...bay,
      opening_id: id,
      polygon_ids: [id],
      centre: [
        x + Math.sin(normal) * offset + Math.cos(normal) * 0.16,
        y - Math.cos(normal) * offset + Math.sin(normal) * 0.16,
        z,
      ],
      height: 1.98, // Keep the fascia below the existing ceiling trim.
      width: width - 0.025,
    };
    const tenant: Shop = {
      id,
      kind: "placeholder",
      openings: [id],
      front: "glazing",
      sign: { ja, en },
      accent,
      display,
      openingStall: index,
    };
    return { opening, tenant };
  });
  return {
    shops: [
      ...shops.filter((shop) => shop !== original).map((shop) => shop.id === "ph-ikb-b1e-08" ? {
        ...shop, sign: { ja: "元町ポンパドール", en: "MOTOMACHI PONPADOR" }, display: "bakery",
      } : shop),
      ...row.map(({ tenant }) => tenant),
    ],
    openings: [...openings, ...row.map(({ opening }) => opening)],
  };
}

/** Paint the opening row's display, menu, poster or prop-colour cell at the atlas's 512 px authoring scale. */
export function paintOpeningDressing(g: CanvasRenderingContext2D, cell: number) {
  const rect = (x: number, y: number, w: number, h: number, fill: string | CanvasGradient) => {
    g.fillStyle = fill;
    g.fillRect(x, y, w, h);
  };
  const ellipse = (x: number, y: number, w: number, h: number, fill: string, angle = 0) => {
    g.fillStyle = fill;
    g.beginPath();
    g.ellipse(x, y, w, h, angle, 0, 2 * Math.PI);
    g.fill();
  };
  const label = (value: string, x: number, y: number, size: number, fill: string) => {
    g.fillStyle = fill;
    g.font = `bold ${size}px sans-serif`;
    g.textAlign = "center";
    g.fillText(value, x, y);
  };

  if (cell === 9) {
    rect(0, 0, 512, 512, "#ffffff");
  } else if (cell === 8) {
    rect(0, 0, 512, 512, "#635f55");
    rect(8, 8, 496, 496, "#e4d9c1");
    rect(28, 31, 456, 56, "#223e42");
    label("SOUTH HALL", 256, 69, 27, "#fff0c9");
    rect(30, 108, 220, 368, "#964635");
    label("TART", 140, 175, 44, "#fff4d9");
    label("SEASON", 140, 214, 32, "#fff4d9");
    ellipse(140, 330, 85, 85, "#f9e5b1");
    ellipse(140, 328, 61, 57, "#bc662c");
    for (const [x, y] of [[115, 313], [163, 312], [141, 352]] as const) ellipse(x, y, 18, 19, "#a93e50", 0.3);
    label("FLO PRESTEGIO", 140, 446, 17, "#fff4d9");
    rect(270, 108, 211, 164, "#275966");
    ellipse(420, 175, 32, 33, "#eec36f");
    ellipse(370, 199, 63, 15, "#a1d1c3", -0.24);
    label("MARKET DAYS", 375, 248, 21, "#e9f4e9");
    rect(270, 292, 211, 184, "#eab361");
    label("BENTO", 375, 345, 37, "#3c2930");
    rect(301, 364, 148, 62, "#4a3037");
    for (const x of [326, 375, 423]) ellipse(x, 395, 17, 20, x === 375 ? "#eddab0" : "#b86e34");
    label("SHORYUEN DELI", 375, 453, 17, "#3c2930");
  } else if (cell === 6 || cell === 7) {
    const deli = cell === 7;
    const ink = deli ? "#503052" : "#f6dead";
    rect(0, 0, 512, 512, deli ? "#593d52" : "#764124");
    rect(23, 23, 466, 466, deli ? "#f4dba6" : "#a34b32");
    label(deli ? "LUNCH" : "CRISP", 256, 151, 88, ink);
    label(deli ? "BENTO" : "CUTLETS", 256, 229, 73, ink);
    rect(135, 278, 242, 92, ink);
    for (const x of [178, 256, 334]) ellipse(x, 324, 28, 25, deli ? "#e9b66a" : "#80412a");
    label(deli ? "SHORYUEN DELI" : "SAPOTEN", 256, 436, 40, ink);
  } else {
    const wall = g.createLinearGradient(0, 23, 500, 480);
    wall.addColorStop(0, "#553329");
    wall.addColorStop(0.46, cell === 10 ? "#c99359" : ["#b89b63", "#ce9865", "#a9a180", "#c2844e", "#ba8f70", "#d9b28c"][cell]!);
    wall.addColorStop(1, "#664238");
    rect(0, 0, 512, 512, wall);
    rect(20, 25, 472, 64, "#684536");
    rect(57, 76, 398, 12, "#fff1c6");
    rect(24, 92, 8, 352, "#70452e");
    rect(480, 92, 8, 352, "#70452e");
    for (const y of [190, 290, 385]) {
      rect(32, y - 70, 448, 76, "#7f523a");
      rect(32, y - 70, 448, 5, "#ffe8b5");
      for (const [i, x] of [83, 167, 257, 345, 430].entries()) {
        const accent = ["#af5842", "#94a271", "#dca253"][((i + y) % 3)]!;
        ellipse(x, y - 8, 39, 10, "#4c332c");
        if (cell === 10) {
          ellipse(x, y - 25, 34, 17, "#d68b3f", -0.15);
          for (const dx of [-13, 0, 13]) ellipse(x + dx, y - 31, 3, 8, "#ffe0a5", 0.48);
        } else if (cell === 5) {
          ellipse(x, y - 12, 37, 9, "#eee5cf");
          rect(x - 28, y - 40, 56, 24, "#b46933");
          rect(x - 28, y - 35, 56, 7, "#f6d489");
          ellipse(x, y - 40, 28, 9, "#fff1cb");
          for (const dx of [-15, 0, 15]) ellipse(x + dx, y - 44 - (dx === 0 ? 6 : 0), 8, 9, i % 2 ? "#b84242" : "#dc912c");
        } else if (cell === 4) {
          rect(x - 34, y - 47, 68, 33, "#372d28");
          rect(x - 30, y - 49, 60, 26, "#caaa78");
          for (const dx of [-17, 0, 17]) ellipse(x + dx, y - 38, 8, 9, dx === 0 ? accent : "#eee1b5");
          rect(x - 19, y - 19, 38, 9, "#e1c795");
        } else if (cell === 3) {
          rect(x - 36, y - 12, 72, 7, "#b07c4d");
          for (const dx of [-20, 0, 20]) {
            rect(x + dx - 2, y - 58, 4, 46, "#ffe1a5");
            for (const dy of [22, 34, 46]) ellipse(x + dx, y - dy, 8, 6, dy === 34 ? "#d48b3e" : "#985126", -0.2);
          }
        } else if (cell === 2) {
          ellipse(x, y - 17, 36, 14, "#d8dacf");
          ellipse(x, y - 25, 26, 11, "#728f96", -0.2);
          ellipse(x - 13, y - 26, 11, 7, "#b7c4b9");
          ellipse(x + 21, y - 22, 11, 5, "#587681", 0.6);
        } else if (cell === 1) {
          ellipse(x, y - 16, 36, 14, "#d9cfad");
          ellipse(x, y - 25, 28, 12, "#cc8c39", -0.18);
          ellipse(x + 8, y - 28, 16, 7, "#e5b45c", -0.18);
        } else {
          rect(x - 19, y - 53, 38, 43, i % 2 ? "#d0a276" : "#d8ba80");
          rect(x - 22, y - 55, 44, 6, "#f5dfb1");
          rect(x - 18, y - 41, 36, 12, "#eee3bd");
          for (const dx of [-11, 0, 11]) ellipse(x + dx, y - 15, 4, 4, "#664233");
        }
      }
      rect(25, y, 462, 9, "#e2b878");
      rect(25, y + 9, 462, 11, "#593524");
    }
    rect(26, 405, 460, 107, "#79523a");
    for (const x of [39, 190, 342]) {
      rect(x, 420, 130, 75, "#976d49");
      rect(x + 53, 429, 24, 5, "#c1a47e");
    }
  }
}
