import * as T from "three";
import { Kit, type Platform } from "../../../../stations/shared/yamanote/kit.ts";
import { ink } from "../../../../stations/shared/yamanote/graphics.ts";
import { contactShadow } from "../explorer/contactShadow.ts";
import { arrivalSquare } from "./arrivalSquare.ts";
import { wing, wingHeight } from "./passage.ts";
import { corridor, gateBank, gateDepth, gateLanes, levels, square } from "./remote.ts";
import { metroStops } from "./service.ts";

// The away station below its square: the Metro flight from the platform,
// a fare line, the ticket hall and the exit flight to the street. The
// walkable footprint is the one in remote.ts. Built in B1-relative heights
// with depth along -Z, as a child of the Metro platform so it moves with it.
const { lane, outer, crossing, split, readers, start, flight, landing, end, rise } = wing;
const stone = 0xd9d5ca,
  wall = 0xe9e6dc,
  ceiling = 0xc8ced0,
  steel = 0xb4bec3,
  dark = 0x21313b,
  exitYellow = "#ffce44";
const slope = Math.atan2(rise, flight),
  diagonal = Math.hypot(rise, flight);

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

export function destination(spec: Platform, low: boolean) {
  const b = new Kit(spec, true);
  const day = b.day;
  const color = day ? 0xcc9f54 : 0xd12266;
  const band = day ? "#c1a470" : "#b6007a";
  const [home, here] = metroStops[spec.station];
  const line = day ? (["有楽町線", "Yurakucho Line", "有乐町线"] as const) : (["大江戸線", "Oedo Line", "大江户线"] as const);
  const root = b.root;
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
    b.box(s * (from + outer + 0.3) / 2, 1.65, -(split + 0.15), outer + 0.3 - from, 3.5, 0.3, wall);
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
    const bottomY = s > 0 ? levels.b2 : levels.b1 - 0.1;
    const top = s > 0 ? 3.4 : levels.street - 0.02;
    for (const e of [-1, 1]) {
      const x = s * lane + e * (corridor + 0.27);
      b.box(x, (bottomY + top) / 2, -(split + end) / 2, 0.54, top - bottomY, end - split, wall);
      b.box(x - e * 0.28, (s > 0 ? levels.b2 : 0) + 0.08, -(split + end) / 2, 0.02, 0.16, end - split, dark);
    }
    b.box(s * lane, 3.36, -(split + start) / 2, corridor * 2 + 0.6, 0.12, start - split + 0.3, ceiling);
    b.box(s * lane, 3.27, -(split + start) / 2, 0.16, 0.04, start - split - 0.6, 0xfff4dc, "lit");
  }
  stairwell(b, 1, color, levels.b2);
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
  const metroLines: Line[] = [
    [line[0] + "  " + home.ja + " 方面", 58, "#14232d"],
    [line[1] + " for " + home.en + " · " + line[2], 40, "#253b41"],
  ];
  const hang = (key: string, x: number, y: number, z: number, angle: number, front: boolean, arrow: string, backArrow: string) => {
    const dz = -Math.cos(angle);
    b.box(x, y, z + dz * 0.05, 3.3, 0.66, 0.08, dark, "alloy", 0, angle);
    for (const h of [-0.345, 0.345]) b.box(x, y + h, z + dz * 0.05, 3.36, 0.03, 0.12, steel, "alloy", 0, angle);
    for (const w of [-1.665, 1.665]) b.box(x + w * Math.cos(angle), y, z + dz * 0.05, 0.03, 0.72, 0.12, steel, "alloy", 0, angle);
    const m = front
      ? plate(b, x, y, z, 3.2, 0.58, angle, key, "#1d1d1f", exitYellow, exitLines, arrow)
      : plate(b, x, y, z, 3.2, 0.58, angle, key, "#f4f4ed", band, metroLines, arrow);
    if (front) m.userData.awayStop = 0;
    else m.userData.toMetro = true;
    // The reverse face: Metro service on the back of exit plates and vice versa.
    if (front) plate(b, x, y, z + dz * 0.1, 3.2, 0.58, angle + Math.PI, key + "-back", "#f4f4ed", band, metroLines, backArrow);
    else plate(b, x, y, z + dz * 0.1, 3.2, 0.58, angle + Math.PI, key + "-back", "#1d1d1f", exitYellow, exitLines, backArrow);
    return m;
  };
  hang("exit-hall", -lane, 2.75, -(split - 0.35), 0, true, "↑", "←");
  hang("metro-hall", lane, 2.75, -(split - 0.35), 0, false, "↓", "→");
  hang("exit-gates", lane, 2.6, -(readers + 1.4), Math.PI, true, "↑", "↓");
  hang("exit-landing", lane, levels.b2 + rise + 2.5, -(end - flight - landing / 2) + 0.7, Math.PI, true, "↑", "↓");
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
    ink(g, here.en + " · " + (day ? "东池袋" : "都厅前"), 560, 140, 42, "#253b41", "center", 680);
  }, 1024);
  name.userData.awayStop = 0;

  // Tiled wainscot, a granite floor border and recessed footlights along
  // the hall walls: warm terracotta at Y10, cool blue-grey at E28.
  const tile = day ? 0xc99a6e : 0x6f8ea6,
    grout = day ? 0x9c7552 : 0x4f6a80,
    warm = day ? 0xffd39a : 0xcfe6ff,
    border = 0x55585c;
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
  const posters = day
    ? ([
        ["都電荒川線", "Toden Arakawa Line", "東池袋四丁目", "#f2b8c6", "#7c2a3f"],
        ["雑司ヶ谷 鬼子母神", "Zoshigaya Kishimojin", "けやき並木", "#e9c98b", "#5a3b1f"],
      ] as const)
    : ([
        ["都庁展望室", "Observatories · 45F", "東京都庁", "#9fc4ff", "#142546"],
        ["新宿中央公園", "Shinjuku Central Park", "ナイアガラの滝", "#9fe0c4", "#123a33"],
      ] as const);
  for (const [i, [ja, en, sub, light, deep]] of posters.entries()) {
    const s = i ? 1 : -1;
    const x = s * (outer - 0.045),
      z = hallMid - 1.2;
    b.box(x, 1.75, z, 0.07, 1.72, 0.92, dark, "alloy");
    for (const h of [0.88, -0.88]) b.box(x - s * 0.02, 1.75 + h, z, 0.04, 0.025, 0.9, warm, "lit");
    b.face(x - s * 0.04, 1.75, z, 0.82, 1.6, -s * (Math.PI / 2), "poster" + i, (g) => {
      const tall = 1951;
      const sky = g.createLinearGradient(0, 0, 0, tall);
      sky.addColorStop(0, light!);
      sky.addColorStop(1, deep!);
      g.fillStyle = sky;
      g.fillRect(0, 0, 1000, tall);
      g.fillStyle = deep!;
      if (day && i === 0) {
        g.fillRect(150, 1000, 700, 260);
        g.fillStyle = "#f6efe4";
        for (let w = 0; w < 4; w++) g.fillRect(200 + w * 160, 1040, 110, 90);
        g.fillStyle = "#e45d7c";
        for (let r = 0; r < 14; r++) {
          g.beginPath();
          g.arc(80 + r * 66, 1330 + 30 * Math.sin(r), 34, 0, Math.PI * 2);
          g.fill();
        }
      } else
        for (let t = 0; t < 7; t++) {
          const h = 300 + ((t * 173) % 420);
          g.fillRect(90 + t * 125, 1350 - h, 96, h);
        }
      ink(g, ja, 500, 300, 118, "#ffffff", "center", 880);
      ink(g, en, 500, 450, 62, "#ffffff", "center", 880, 600);
      ink(g, sub, 500, 1620, 70, "#ffffff", "center", 880);
      ink(g, here.code + "  " + here.ja, 500, 1800, 54, "#ffffffcc", "center");
    }, 384);
  }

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
  const surface = arrivalSquare(spec, low);
  surface.root.position.set(square.x, levels.street, -square.depth);
  surface.root.rotation.y = Math.PI;
  root.add(surface.root);
  return {
    root,
    update(dt: number, x: number, depth: number, y: number) {
      surface.update(dt);
      for (const [i, lx] of gateLanes.entries()) {
        const near = Math.abs(y) < 0.5 && Math.abs(depth - readers) < 2.05 && Math.abs(x - lx) < 0.8;
        open[i] = T.MathUtils.damp(open[i]!, near ? 1 : 0, 15, dt);
        for (const [j, leaf] of flaps[i]!.entries()) {
          leaf.scale.x = 1 - 0.98 * open[i]!;
          leaf.position.x = lx + (j ? 1 : -1) * (0.49 - 0.245 * leaf.scale.x);
        }
      }
    },
  };
}
