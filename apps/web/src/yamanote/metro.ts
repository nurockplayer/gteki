import * as T from "three";
import { Kit, pavement, type Platform } from "../../../../stations/shared/yamanote/kit.ts";
import { ink, poster } from "../../../../stations/shared/yamanote/graphics.ts";
import { wing } from "./passage.ts";
import { hubs, junctionAt, lines } from "./network.ts";
import { cabinDepth, MetroService, metroLines, platformX as cx, type MetroLine } from "./service.ts";

const dark = 0x21313b,
  steel = 0xb4bec3,
  gold = 0xe9ad36;
const { outer, end, limit } = wing;
// The rear wall bay left of the stair opening, where each stop hangs its mural.
export const backBay = { left: 0.15, right: wing.lane - 2.2 };
export const nameplateAt = { x: cx, y: 2.58, z: -113.634, width: 4.46, height: 0.757 };

// A panel whose canvas is redrawn only when its content key changes.
function screen(w: number, h: number, px: number) {
  const canvas = document.createElement("canvas");
  const tall = Math.round((1000 * h) / w);
  canvas.width = px;
  canvas.height = Math.round((px * h) / w);
  const g = canvas.getContext("2d")!;
  g.scale(px / 1000, canvas.height / tall);
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  const mesh = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ map, toneMapped: false }));
  let shown = "";
  return {
    mesh,
    show(key: string, draw: (g: CanvasRenderingContext2D, tall: number) => void) {
      if (key === shown) return;
      shown = key;
      g.clearRect(0, 0, 1000, tall);
      draw(g, tall);
      map.needsUpdate = true;
    },
  };
}

// The transfer a platform end offers instead of a neighbour: JR at a hub,
// the other line on foot at Iidabashi, the other platform at Tochomae.
function endTransfer(line: MetroLine, i: number): [string, string, string] | undefined {
  const stop = line.stops[i]!;
  if (hubs[stop.code]) return ["JY 山手線", "乗換 Transfer", "#2a7a2e"];
  const j = junctionAt({ line: line.id, index: i });
  if (!j) return undefined;
  const other = lines[j.to.line];
  const there = other.stops[j.to.index]!;
  if (j.kind === "walk") return [other.letter + " " + other.ja, "徒歩乗換 " + there.code + " walk", other.band];
  const ends = [other.stops[j.to.index - 1], other.stops[j.to.index + 1]].filter((s) => s !== undefined);
  return [other.ja + " " + ends.map((s) => s.code).join("・"), "のりかえ Change platform", other.band];
}

// Platform name board: this stop in the middle, the previous stop to the
// left and the next to the right. A line end shows its transfer instead.
export function drawNameplate(g: CanvasRenderingContext2D, line: MetroLine, i: number, accent: string) {
  const stop = line.stops[i]!,
    prev = line.stops[i - 1],
    next = line.stops[i + 1];
  g.fillStyle = "#f4f4ed";
  g.fillRect(0, 0, 1000, 171);
  g.fillStyle = accent;
  g.fillRect(0, 147, 1000, 24);
  g.beginPath();
  g.arc(292, 73, 52, 0, Math.PI * 2);
  g.fill();
  ink(g, stop.code, 292, 73, 42, "white", "center");
  ink(g, stop.ja, 585, 50, 64, "#14232d", "center", 330);
  ink(g, stop.kana + " · " + stop.en, 585, 112, 28, "#253b41", "center", 360);
  const transfer = endTransfer(line, i);
  if (prev) {
    ink(g, "← " + prev.ja, 22, 52, 40, "#11222d", "left", 200);
    ink(g, prev.code + " " + prev.en, 22, 110, 24, "#253b41", "left", 200);
  } else if (transfer) {
    ink(g, transfer[0], 22, 52, 34, transfer[2], "left", 200);
    ink(g, transfer[1], 22, 110, 24, "#253b41", "left", 200);
  }
  if (next) {
    ink(g, next.ja + " →", 978, 52, 40, "#11222d", "right", 200);
    ink(g, next.code + " " + next.en, 978, 110, 24, "#253b41", "right", 200);
  } else if (transfer) {
    ink(g, transfer[0] + " →", 978, 52, 34, transfer[2], "right", 200);
    ink(g, transfer[1], 978, 110, 24, "#253b41", "right", 200);
  }
}

// Swap one line's livery for another's on built Kit meshes, in place. Only
// the direct instanced children of each group, so stops mounted below keep theirs.
const sameColor = (a: T.Color, b: T.Color) =>
  Math.abs(a.r - b.r) + Math.abs(a.g - b.g) + Math.abs(a.b - b.b) < 1e-3;
function recolor(groups: T.Object3D[], pairs: [number, number][]) {
  const c = new T.Color();
  const swaps = pairs.filter(([a, b]) => a !== b).map(([a, b]) => [new T.Color(a), new T.Color(b)] as const);
  if (!swaps.length) return;
  for (const group of groups)
    for (const o of group.children) {
      if (!(o instanceof T.InstancedMesh) || !o.instanceColor) continue;
      let changed = false;
      for (let i = 0; i < o.count; i++) {
        o.getColorAt(i, c);
        const swap = swaps.find(([a]) => sameColor(a, c));
        if (!swap) continue;
        o.setColorAt(i, swap[1]);
        changed = true;
      }
      if (changed) o.instanceColor.needsUpdate = true;
    }
}

function carriage(spec: Platform, line: MetroLine) {
  const b = new Kit(spec, true);
  const color = line.color;
  const enamel = 0xe6e6db,
    upholstery = line.upholstery;
  // The main door has a clear 1.6 m throat. Window and seat bays sit
  // between adjacent doors, with the handholds at actual standing height.
  b.box(0, -0.08, 0, 30, 0.16, 3, 0x839096);
  b.box(0, 2.49, 0, 30, 0.17, 3.04, enamel);
  for (const side of [-1, 1]) {
    const z = side * 1.46;
    b.box(0, 2.32, z, 30, 0.41, 0.12, steel, "alloy");
    b.box(0, 2.24, side * 1.535, 30, 0.095, 0.042, color);
    b.box(0, 2.37, side * 0.79, 29.86, 0.062, 0.21, 0xebfbff, "lit");
    b.box(0, 2.34, side * 1.05, 29.86, 0.09, 0.057, steel, "alloy");
    b.box(0, 2.05, side * 0.85, 29.86, 0.043, 0.043, steel, "alloy");
    b.box(0, 2.01, side * 1.19, 29.86, 0.04, 0.34, steel, "alloy");
    b.box(0, 0.007, side * 0.64, 29.86, 0.012, 0.037, 0x47585a);
    for (let j = -3; j <= 3; j++) {
      const x = j * 4.9;
      if (j !== 0 || side < 0) {
        for (const s of [-1, 1]) {
          const dx = x + 0.403 * s;
          b.box(dx, 1.07, z, 0.796, 2.14, 0.111, steel, "alloy");
          b.box(dx, 1.41, z, 0.57, 0.91, 0.13, dark);
          b.box(dx, 1.41, z, 0.5, 0.84, 0.136, 0x2d454e, "glass");
          b.box(dx, 0.24, z, 0.72, 0.033, 0.13, gold);
        }
      }
      b.box(x, 0.012, side * 1.22, 1.61, 0.023, 0.46, 0xf0bf55);
      if (j === 3) continue;
      const u = x + 2.45;
      b.box(u, 0.5, z, 3.29, 1, 0.108, steel, "alloy");
      b.box(u, 0.65, side * 1.526, 3.29, 0.21, 0.036, color);
      b.box(u, 1.99, z, 3.29, 0.29, 0.118, enamel);
      b.box(u, 1.43, z, 3.21, 0.89, 0.027, 0x9ebfc9, "glass");
      b.box(u, 0.267, side * 1.15, 2.65, 0.47, 0.51, dark);
      b.box(u, 0.79, side * 1.32, 2.82, 0.61, 0.14, upholstery);
      for (let i = -2; i <= 2; i++) {
        const dx = u + i * 0.548;
        b.box(dx, 0.46, side * 1.104, 0.537, 0.13, 0.55, upholstery);
        b.box(dx, 0.47, side * 0.824, 0.532, 0.035, 0.02, 0xf1b167);
        if (Math.abs(j) > 1 && j !== -2) continue;
        b.box(dx, 1.94, side * 0.85, 0.034, 0.23, 0.032, 0xece8d6);
        for (const s of [-1, 1])
          b.box(dx + s * 0.048, 1.77, side * 0.85, 0.024, 0.139, 0.035, 0xfaf8ea, "paint", s * 0.65);
        b.box(dx, 1.716, side * 0.85, 0.175, 0.026, 0.038, 0xfaf8ea);
      }
      for (const s of [-1, 1]) {
        b.box(u + s * 1.484, 1.409, z, 0.323, 0.94, 0.139, enamel);
        b.rod(u + s * 1.396, 1.22, side * 0.84, 0.025, 2.4, steel);
        b.box(u + s * 1.4, 0.69, side * 1.12, 0.061, 0.76, 0.55, enamel);
        b.box(u + s * 1.4, 1.26, side * 1.12, 0.041, 0.38, 0.51, 0x91a1bb, "glass");
      }
      b.box(u, 1.42, z, 0.043, 0.92, 0.061, dark);
    }
    const x = side * 9.31;
    b.box(x, 1.21, 0, 0.16, 2.42, 2.9, enamel);
    b.box(x - side * 0.093, 1.03, 0, 0.046, 2.06, 1.04, steel, "alloy");
    b.box(x - side * 0.127, 1.31, 0, 0.046, 1.24, 0.84, 0x283744);
    for (const s of [-1, 1])
      b.face(
        x - side * 0.1,
        1.38,
        s * 0.93,
        0.54,
        0.79,
        (-side * Math.PI) / 2,
        "cabAd" + s,
        (g) => poster(g, s > 0 ? 0 : 2),
        196,
      );
  }
  for (let j = -10; j <= 10; j++) {
    b.box(j * 0.84, 2.39, 0, 0.058, 0.034, 0.53, 0x404d5a);
    b.box(j * 0.84, 0.003, 0, 0.008, 0.006, 2.9, 0x626764);
  }
  // Over the door: where the train is bound, then the next stop or, with
  // the train standing in a station, the stop it is at.
  const display = screen(1.96, 0.32, 512);
  display.mesh.position.set(0, 2.233, -1.387);
  b.root.add(display.mesh);
  const doors = [-1, 1].map((side) => {
    const d = new Kit(spec, true);
    d.box(0, 1.06, 0, 0.804, 2.12, 0.086, steel, "alloy");
    d.box(0, 1.406, 0, 0.609, 0.971, 0.097, dark);
    d.box(0, 1.41, 0, 0.54, 0.901, 0.106, 0x375464, "glass");
    d.box(0, 0.65, 0.049, 0.795, 0.209, 0.019, color);
    d.box(-side * 0.376, 1.06, 0, 0.041, 2.12, 0.11, 0x303739);
    d.box(-side * 0.334, 1.06, 0, 0.035, 2.11, 0.113, 0xf2c648);
    const leaf = d.build();
    b.root.add(leaf);
    leaf.position.z = 1.6;
    return { side, leaf };
  });
  const root = b.build();
  root.position.z = -cabinDepth;
  return {
    root,
    // The car body and both door leaves, for a change of livery.
    parts: [root, ...doors.map((d) => d.leaf)],
    update(s: MetroService) {
      root.position.x = cx + s.carX;
      for (const { side, leaf } of doors) leaf.position.x = side * (0.402 + 0.85 * s.doors);
      const standing = s.phase === "stopped" || s.phase === "arrived" || s.phase === "alighting";
      const shown = standing ? s.here : s.riding ? s.next : s.waiting ? s.at + Math.sign(s.target - s.at) : s.onward;
      const stops = s.line.stops;
      const stop = stops[shown]!,
        end = stops[s.terminus]!;
      display.show(`${s.line.id}|${standing}|${shown}|${s.terminus}`, (g, tall) => {
        g.fillStyle = "#10202a";
        g.fillRect(0, 0, 1000, tall);
        g.fillStyle = "#1c3340";
        g.fillRect(0, 0, 246, tall);
        ink(g, end.ja + " 行", 22, 58, 40, "#fff", "left", 210);
        ink(g, "for " + end.en, 22, 116, 24, "#c8d4da", "left", 210);
        ink(g, standing ? "ただいま" : "次は", 270, 58, 40, "#fcda80", "left", 150);
        ink(g, standing ? "NOW AT" : "NEXT", 270, 116, 26, "#fcda80", "left", 150);
        ink(g, stop.ja, 630, 66, 84, "#fff", "center", 320);
        ink(g, stop.en, 630, 134, 26, "#c8d4da", "center", 320);
        ink(g, stop.code, 970, 84, 76, "#a2f9d3", "right");
      });
    },
  };
}

function signs(b: Kit) {
  // A hub's name board, drawn for whichever hub the platform stands at.
  // Each other stop hangs its own in destination.ts.
  const hub = screen(nameplateAt.width, nameplateAt.height, 1024);
  const plate = hub.mesh;
  plate.position.set(nameplateAt.x, nameplateAt.y, nameplateAt.z);
  b.root.add(plate);
  plate.userData.board = true;
  // Away from the hub the rear wall closes around the stair opening, now
  // leading up to the exit. Each stop adds its mural and exit sign.
  const back = new Kit(b.spec, true);
  const bay = backBay.right - backBay.left,
    bayX = (backBay.left + backBay.right) / 2;
  back.box(bayX, 1.7, -end, bay, 3.46, 0.32, dark);
  back.box((wing.lane + 2.2 + outer + 0.17) / 2, 1.7, -end, outer + 0.17 - wing.lane - 2.2, 3.46, 0.32, dark);
  back.box(wing.lane, 3.04, -end, 4.4, 0.84, 0.32, dark);
  for (const h of [0.22, 2.68]) back.box(bayX, h, -end - 0.21, bay - 0.5, 0.035, 0.09, 0xffebc4, "lit");
  const wall = back.build();
  b.root.add(wall);
  return (line: MetroLine, shown: number) => {
    const atHub = hubs[line.stops[shown]!.code] !== undefined;
    plate.visible = atHub;
    wall.visible = !atHub;
    if (atHub) hub.show(line.id + shown, (g) => drawNameplate(g, line, shown, line.accent));
  };
}

export function metro(spec: Platform) {
  const home = metroLines[spec.station === "ikebukuro" ? "ikebukuro" : "shinjuku"];
  const service = new MetroService(home),
    root = new T.Group(),
    b = new Kit(spec, true);
  const color = home.color;
  const length = limit - end,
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

  for (const x of [0.19, outer + 0.13]) {
    b.box(x, 1.71, mid, 0.26, 3.45, length, 0xcad3d1);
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

  b.box(cx, 0.014, -limit + 0.52, outer - 0.32, 0.028, 0.36, gold);
  for (let i = 0; i < 72; i++) b.box(0.4 + i * 0.154, 0.036, -limit + 0.52, 0.046, 0.015, 0.23, 0xffcf67);
  b.box(cx, 2.58, -113.73, 4.56, 0.855, 0.18, dark);
  for (const offset of [-1.84, 1.84]) b.rod(cx + offset, 3.2, -113.73, 0.027, 0.54, steel);
  const nameplates = signs(b);
  // Departure board hanging between the stairs and the boarding point.
  const boardZ = -(end + 3.4);
  b.box(cx, 2.72, boardZ - 0.05, 2.74, 0.56, 0.08, 0x151d22, "alloy");
  for (const o of [-1.1, 1.1]) b.rod(cx + o, 3.16, boardZ - 0.05, 0.015, 0.42, steel);
  const departures = screen(2.6, 0.46, 768);
  departures.mesh.position.set(cx, 2.72, boardZ);
  b.root.add(departures.mesh);
  const screens = [-1, 1].map((side) => {
    const x = cx + side * 3.18;
    b.box(x, 0.48, -limit - 0.13, 4.63, 0.93, 0.31, 0xced8d7, "alloy");
    b.box(x, 0.62, -limit + 0.038, 4.63, 0.106, 0.024, color);
    b.box(x, 1.14, -limit - 0.135, 4.63, 0.45, 0.05, 0x8bacb8, "glass");
    b.box(x, 1.37, -limit - 0.11, 4.63, 0.09, 0.136, dark, "alloy");
    b.box(cx + side * 0.948, 0.69, -limit - 0.1, 0.17, 1.41, 0.37, steel, "alloy");
    b.box(cx + side * 0.948, 1.405, -limit - 0.034, 0.106, 0.029, 0.21, 0x7afe97, "lit");
    b.box(cx + side, 0.007, -limit + 1.59, 0.072, 0.013, 1.32, color);
    const leaf = new Kit(spec, true);
    leaf.box(0, 0.48, 0, 0.87, 0.91, 0.075, steel, "alloy");
    leaf.box(0, 0.62, 0.042, 0.87, 0.11, 0.02, color);
    leaf.box(0, 1.117, 0, 0.86, 0.39, 0.038, 0xb9cfe4, "glass");
    leaf.box(0, 1.32, 0, 0.87, 0.064, 0.078, dark, "alloy");
    const shutter = leaf.build();
    shutter.position.z = -limit - 0.14;
    b.root.add(shutter);
    return { side, shutter };
  });
  for (const x of [-19, 19]) b.box(cx + x, 1.57, -114.7, 26.84, 4.2, 0.16, 0x1a252d);
  const platform = b.build(),
    car = carriage(spec, home);
  const bore = new Kit(spec, true);
  bore.box(cx, -0.14, -116.9, 78, 0.21, 4.5, 0x0e1820);
  bore.box(cx, 1.7, -119.2, 78, 5, 0.4, 0x16222b);
  bore.box(cx, 3.34, -116.9, 78, 0.26, 5.2, 0x111c23);
  {
    const z = -cabinDepth - 2.14;
    for (const y of [0.82, 1.06, 1.16, 1.98]) bore.box(cx, y, z, 70, 0.06, 0.09, 0x475264, "alloy");
    for (let i = -5; i <= 5; i++) {
      const x = cx + 6 * i;
      bore.box(x, 1.32, z, 0.29, 4.24, 0.21, 0x34434f);
      bore.box(x + 1.9, 1.6, z + 0.125, 1.96, 0.128, 0.109, 0xc8e6ff, "lit");
      bore.box(x + 0.38, 1.16, z + 0.1, 0.32, 0.59, 0.14, 0xd99231);
      bore.glow(x + 1.9, 1.6, z + 0.2, 3.1, 0.8, 0xc7efff, 0.3);
    }
  }
  const tunnel = bore.build();
  const transit = new Kit(spec, true);
  transit.box(cx, 1.81, -114.71, 45, 4.2, 0.16, 0x172836);
  for (let j = -4; j <= 4; j++) {
    transit.box(cx + j * 6, 1.85, -114.84, 0.37, 4.8, 0.22, 0x344550);
    transit.box(cx + j * 6 + 2, 1.37, -114.84, 2.14, 0.12, 0.06, 0xffda8b, "lit");
  }
  const lining = transit.build();
  root.add(platform, car.root, tunnel, lining);
  root.position.y = -wing.rise * 2;
  // The livery on the platform trim, screen doors and car follows the line
  // in service: gold for Yurakucho, magenta for Oedo.
  let livery = home;
  const liveried = [platform, ...car.parts, ...screens.map((s) => s.shutter)];
  return {
    service,
    root,
    car: car.root,
    // Each away stop mounts here so it moves with the platform.
    platform,
    update() {
      const line = service.line;
      if (line.letter !== livery.letter) {
        recolor(liveried, [
          [livery.color, line.color],
          [livery.upholstery, line.upholstery],
        ]);
        livery = line;
      }
      const accent = line.accent;
      // The platform shows the stop just left until halfway, then the next.
      const arriving = service.progress > 0.5;
      const x = service.direction * ((arriving ? 112 : 0) - service.offset);
      nameplates(line, service.shown);
      platform.position.x = x;
      platform.visible = Math.abs(x) < 25;
      lining.visible = Math.abs(x) > 13;
      lining.position.x = tunnel.position.x = -(service.direction * service.offset) % 6;
      for (const { side, shutter } of screens) shutter.position.x = cx + side * (0.435 + 0.919 * service.doors);
      car.update(service);
      // The board lists the service the rider can take from the stop shown.
      const end = line.stops[service.terminus]!;
      const toward = Math.sign(service.terminus - service.here);
      const upcoming = service.riding
        ? service.next >= 0
          ? service.next
          : toward
            ? service.here + toward
            : -1
        : service.waiting
          ? service.at + Math.sign(service.target - service.at)
          : service.onward;
      const next = line.stops[upcoming];
      departures.show(`${line.id}|${service.terminus}|${upcoming}`, (g, tall) => {
        g.fillStyle = "#0b1114";
        g.fillRect(0, 0, 1000, tall);
        g.fillStyle = accent;
        g.fillRect(0, 0, 150, tall);
        ink(g, line.letter, 75, tall / 2, 110, "#fff", "center");
        ink(g, "次発", 180, 52, 34, "#9fe6a0", "left");
        ink(g, end.ja + " 行", 300, 52, 52, "#ffb64a", "left", 330);
        ink(g, "for " + end.en, 965, 52, 32, "#ffb64a", "right", 330);
        ink(g, next ? "次は " + next.ja + "  " + next.code : "終点 Terminal", 180, 128, 38, "#e8f0f2", "left", 470);
        if (next) ink(g, "Next " + next.en, 965, 128, 30, "#e8f0f2", "right", 320);
      });
    },
  };
}
