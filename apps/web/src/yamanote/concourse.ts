import { jyDirection } from "../../../../stations/shared/yamanote/service.ts";
import * as T from "three";
import { Kit, pavement, type Platform } from "../../../../stations/shared/yamanote/kit.ts";
import { ink, poster } from "../../../../stations/shared/yamanote/graphics.ts";
import { arcade } from "./arcade.ts";
import { buildConnections } from "./connections.ts";
import { buildCourt } from "./court.ts";
import {
  type Passage,
  counters,
  gateAt,
  hallHalf,
  courtHalf,
  courtStart,
  monumentAt,
  marketAt,
  wing,
  lanes,
  pierRows,
  throat,
} from "./passage.ts";

const steel = 0xc0c8c8,
  inkBlue = 0x202c33,
  yellow = 0xffcb32,
  ivory = 0xd9d4c6;

function sign(b: Kit, z: number, y: number, back: boolean, kind: "gate" | "rail" | "shops") {
  const w = 3.84,
    h = 0.69;
  const direction = back ? -1 : 1;
  b.box(0, y, z, w + 0.1, h + 0.08, 0.167, inkBlue, "alloy");
  for (const x of [-1.38, 1.38]) b.rod(x, y + 0.51, z, 0.022, 0.56, steel);
  b.face(
    0,
    y,
    z + direction * 0.087,
    w,
    h,
    back ? Math.PI : 0,
    "way" + kind,
    (g) => {
      const rail = kind === "rail",
        street = kind === "shops";
      g.fillStyle = rail ? "#141e20" : "#ffcc26";
      g.fillRect(0, 0, 1000, 184);
      const color = rail ? "white" : "#111820";
      ink(g, "↑", 72, 83, 120, color, "center");
      ink(g, rail ? "山手線" : street ? "地下街" : b.day ? "中央1改札" : "西改札", 156, 68, 71, color, "left", 430);
      ink(
        g,
        rail ? "Yamanote Line" : street ? "Shopping Arcade" : b.day ? "Central Gate 1" : "West Gate",
        159,
        143,
        41,
        color,
        "left",
        449,
        550,
      );
      g.fillStyle = rail ? "#80c544" : "#171f23";
      g.fillRect(617, 0, 383, 183);
      ink(
        g,
        rail ? String(b.spec.number) : street ? "B1" : "出口",
        805,
        71,
        rail ? 103 : 77,
        rail ? "#122018" : "#ffffff",
        "center",
      );
      ink(
        g,
        rail ? "番線   Track" : street ? (b.day ? "IKEBUKURO" : "SHINJUKU") : "Exit",
        805,
        147,
        31,
        rail ? "#122018" : "#ffce35",
        "center",
      );
    },
    1024,
  );
}

function stairs(b: Kit, p: Passage) {
  const accent = b.day ? 0x158375 : 0x3b6794;
  for (let flight = 0; flight < p.flights; flight++) {
    const offset = flight * (p.flight + p.landing),
      base = flight * p.steps * p.rise;
    for (let i = 0; i < p.steps; i++) {
      const y = base + (i + 0.5) * p.rise,
        z = offset + (i + 0.5) * p.tread;
      b.box(0, y - 0.115, z, 4.43, 0.23, p.tread + 0.004, i % 2 ? 0x99988c : 0xa9a89f);
      b.box(0, y + 0.005, z - p.tread * 0.41, 4.36, 0.011, 0.048, i === 0 || i === p.steps - 1 ? yellow : inkBlue);
      b.box(0, y - 0.043, z - p.tread * 0.5, 4.34, 0.019, 0.01, 0xe0d6ba);
      for (const side of [-1, 1]) {
        b.box(side * 2.248, y + 1.72, z, 0.163, 3.95, p.tread + 0.002, ivory);
        b.box(side * 2.153, y + 0.095, z, 0.04, 0.31, p.tread + 0.003, 0x41494b);
        if (i % 4 === 0) b.box(side * 2.143, y + 0.29, z, 0.03, 0.064, 0.138, 0xffeda6, "lit");
      }
    }
    const dz = p.flight,
      dy = p.rise * p.steps,
      len = Math.hypot(dy, dz),
      angle = -Math.atan2(dy, dz);
    const slope = (x: number, y: number, w: number, h: number, color: number, lit = false) =>
      b.box(x, base + dy / 2 + y, offset + dz / 2, w, h, len + 0.065, color, lit ? "lit" : "alloy", 0, 0, false, angle);
    slope(0, 3.34, 4.7, 0.192, 0x5a6568);
    for (let i = -5; i <= 5; i++) slope(i * 0.383, 3.222, 0.04, 0.05, 0x394143);
    for (const s of [-1, 1]) {
      slope(s * 2.155, 1.48, 0.041, 0.217, accent);
      slope(s * 2.134, 1.323, 0.038, 0.046, 0xeab35c);
      slope(s * 1.964, 0.873, 0.079, 0.079, 0xb47c41);
      slope(s * 1.964, 0.702, 0.047, 0.045, steel);
      slope(s * 1.39, 3.135, 0.167, 0.045, 0xffedc9, true);
      for (let i = 0; i < p.steps; i += 3) {
        const center = (i + 0.5) * p.tread;
        b.box(s * 2.065, base + (i + 0.5) * p.rise + 0.837, offset + center, 0.193, 0.052, 0.036, inkBlue, "alloy");
        b.box(s * 2.16, base + (i + 0.5) * p.rise + 1.82, offset + center, 0.015, 3.12, 0.012, 0x646864);
      }
    }
    if (flight === p.flights - 1) continue;
    const z = offset + dz + p.landing / 2,
      y = base + dy;
    b.box(0, y - 0.114, z, 4.47, 0.228, p.landing, 0xa5a298);
    b.box(0, y + 3.26, z, 4.63, 0.157, p.landing + 0.085, 0x586366);
    for (const s of [-1, 1]) {
      b.box(2.244 * s, y + 1.64, z, 0.152, 3.39, p.landing + 0.07, ivory);
      b.box(2.153 * s, y + 1.48, z, 0.04, 0.215, p.landing, accent);
      b.box(1.964 * s, y + 0.873, z, 0.08, 0.08, p.landing, 0xb47c41, "alloy");
      b.box(1.39 * s, y + 3.135, z, 0.166, 0.044, p.landing, 0xffedcc, "lit");
      b.face(
        2.145 * s,
        y + 1.818,
        z,
        1.33,
        0.44,
        (-s * Math.PI) / 2,
        "levels",
        (g) => {
          g.fillStyle = "#202e37";
          g.fillRect(0, 0, 1000, 335);
          ink(g, "B1   改札口", 500, 120, 149, "#ffcc32", "center");
          ink(g, "Ticket Gates", 500, 258, 69, "white", "center");
        },
        384,
      );
    }
    for (let j = -6; j <= 6; j++) b.box(j * 0.31, y + 0.009, z, 0.288, 0.019, 0.32, yellow);
  }
  sign(b, p.run - 0.085, p.drop + 2.663, false, "gate");
  sign(b, 0.182, 2.68, true, "rail");
  for (const s of [-1, 1]) {
    const width = b.half - throat;
    b.box(s * (throat + width / 2), p.drop + 0.48, p.run + 0.083, width, 0.954, 0.084, 0x879597, "alloy");
    b.box(s * (throat + width / 2), p.drop + 0.951, p.run + 0.083, width, 0.056, 0.11, yellow);
    b.box(s * 2.21, p.drop + 1.49, p.run + 0.012, 0.21, 3.28, 0.29, 0x285459, "alloy");
    b.box(s * 2.21, p.drop + 1.76, p.run + 0.167, 0.16, 1.24, 0.018, 0xffce56, "lit");
  }
}

function ticketBay(b: Kit, s: number) {
  const angle = (-s * Math.PI) / 2;
  b.box(s * 6.524, 1.31, -12.5, 1.04, 2.62, 3.46, 0x414b54, "alloy");
  b.face(s * 5.99, 2.287, -12.5, 3.29, 0.495, angle, "tickets", (g) => {
    g.fillStyle = "#172224";
    g.fillRect(0, 0, 1000, 154);
    ink(g, "きっぷ ・ チャージ", 26, 74, 62, "white");
    ink(g, "Tickets", 941, 76, 51, "#b4ed89", "right");
  });
  for (let i = -1; i <= 1; i++) {
    const z = -12.5 + i * 1.077;
    b.box(6.013 * s, 1.002, z, 0.044, 1.96, 1.034, i ? 0x73b867 : 0x925486);
    b.box(5.981 * s, 1.369, z, 0.09, 0.81, 0.95, inkBlue);
    b.face(
      s * 5.932,
      1.416,
      z,
      0.777,
      0.546,
      angle,
      "ticketScreen",
      (g) => {
        g.fillStyle = "#efefea";
        g.fillRect(0, 0, 1000, 706);
        g.fillStyle = "#104632";
        g.fillRect(0, 0, 1000, 176);
        ink(g, "きっぷを買う", 53, 89, 78, "white");
        for (let k = 0; k < 6; k++) {
          const x = 41 + (k % 3) * 314,
            y = 217 + Math.floor(k / 3) * 228;
          g.fillStyle = k % 2 ? "#b4cec9" : "#cfdf99";
          g.fillRect(x, y, 292, 197);
          ink(g, "¥" + [160, 190, 230, 260, 310, 340][k], x + 144, y + 98, 73, "#243129", "center");
        }
      },
      256,
    );
    for (const h of [0.59, 0.96]) {
      b.box(5.923 * s, h, z, 0.145, 0.13, 0.56, 0x203334, "alloy");
      b.box(5.847 * s, h + 0.033, z, 0.012, 0.024, 0.28, 0xc3fe62, "lit");
    }
  }
}

function fareLine(b: Kit) {
  for (const s of [-1, 1]) {
    const w = hallHalf - 3.5;
    const x = s * (3.5 + w / 2);
    b.box(x, 0.55, -gateAt, w, 1.1, 1.85, 0x49565a, "alloy");
    for (const y of [1.12, 2.36]) b.box(x, y, -gateAt, w, 0.073, 1.882, steel, "alloy");
    b.box(x, 1.75, -gateAt, w, 1.22, 1.79, 0x91abb8, "glass");
    for (const offset of [-1.53, 0, 1.53]) b.box(x + offset, 1.71, -gateAt, 0.07, 1.44, 1.78, inkBlue);
    for (const face of [-1, 1])
      b.face(x, 1.735, -gateAt + 0.916 * face, 1.85, 0.311, face > 0 ? 0 : Math.PI, "window", (g) => {
        g.fillStyle = "#173b37";
        g.fillRect(0, 0, 1000, 170);
        ink(g, "案内所　Information", 500, 85, 82, "white", "center", 927);
      });
    ticketBay(b, s);
  }
  readers(b, counters, gateAt, 0x53b455);
  sign(b, -gateAt + 0.848, 2.57, false, "gate");
  sign(b, -gateAt - 0.848, 2.57, true, "rail");
  b.box(0, 2.742, -gateAt, 13.68, 0.75, 1.49, 0x343c3b, "alloy");
  b.box(0, 2.354, -gateAt, 13.68, 0.032, 1.534, 0xe2f6f8, "lit");
}

function readers(b: Kit, bank: number[], at: number, color: number) {
  for (const x of bank) {
    b.box(x, 0.48, -at, 0.407, 0.932, 2.028, 0xb6bfc5, "alloy");
    b.box(x, 0.129, -at, 0.418, 0.255, 2.03, 0x31393b);
    b.box(x, 0.918, -at, 0.426, 0.188, 2.072, 0x29373d, "alloy");
    for (const side of [-1, 1]) {
      const z = -at + side * 1.042;
      b.box(x, 0.752, z, 0.39, 0.439, 0.035, 0x142325, "alloy");
      b.box(x, 0.511, z, 0.394, 0.078, 0.047, 0x54ac5d);
      b.box(x + side * 0.205, 0.79, -at, 0.014, 0.074, 1.892, color);
      b.box(x, 0.999, -at + side * 0.742, 0.382, 0.102, 0.44, 0x29435a, "alloy", 0, 0, false, -side * 0.174);
      b.rod(x, 1.078, -at + side * 0.754, 0.135, 0.022, 0x58e3ff);
      b.box(x, 1.082, -at + side * 0.723, 0.174, 0.019, 0.067, 0xa9f9ff, "lit");
      b.face(
        x,
        0.743,
        z + side * 0.022,
        0.309,
        0.337,
        side === 1 ? 0 : Math.PI,
        "ic",
        (g) => {
          g.fillStyle = "#10212c";
          g.fillRect(0, 0, 1000, 1092);
          ink(g, "↑", 500, 352, 705, "#8dff97", "center");
          ink(g, "IC", 500, 899, 288, "#adf4ff", "center");
        },
        128,
      );
    }
  }
}

function canopy(b: Kit) {
  b.box(0, 3.294, -19.2, 19.7, 0.209, 38.46, b.day ? 0x977f67 : 0x707879);
  for (let i = -17; i <= 17; i++) b.box(i * 0.402, 3.172, -19.2, 0.044, 0.086, 38.4, b.day ? 0x4b382c : 0x282f3c);
  for (let i = 0; i <= 9; i++) {
    const z = -2 - i * 4;
    for (const x of [-5.38, -1.8, 1.8, 5.38]) {
      b.box(x, 3.141, z, 0.294, 0.113, 3.796, 0x3a4248, "alloy");
      b.box(x, 3.074, z, 0.227, 0.03, 3.71, b.day ? 0xffe7be : 0xe3f5ff, "lit");
      b.box(x, 3.05, z, 0.014, 0.018, 3.72, steel);
    }
    b.box(0, 3.103, z + 1.936, 13.69, 0.129, 0.107, 0x4d504c);
    for (const s of [-1, 1]) {
      b.box(s * 6.46, 3.025, z, 0.76, 0.287, 3.986, 0x50473b);
      b.box(s * 6.058, 3.005, z, 0.036, 0.062, 3.979, 0xffdb98, "lit");
    }
  }
  for (const s of [-1, 1]) {
    const x = s * 3.7;
    for (const z of pierRows) {
      const accent = b.day ? 0x146c66 : 0x2a5182;
      b.box(x, 1.551, -z, 0.744, 3.11, 0.764, ivory);
      b.box(x, 0.203, -z, 0.775, 0.409, 0.799, 0x425159, "alloy");
      b.box(x, 2.259, -z, 0.762, 0.344, 0.775, accent);
      b.box(x, 2.034, -z, 0.763, 0.045, 0.776, 0xe3ad49);
      for (const dir of [-1, 1]) {
        b.box(x + dir * 0.366, 1.54, -z, 0.049, 3.11, 0.789, steel, "alloy");
        b.face(
          x,
          2.26,
          -z + dir * 0.39,
          0.662,
          0.305,
          dir > 0 ? 0 : Math.PI,
          "columnB1",
          (g) => {
            g.fillStyle = b.day ? "#146c66" : "#2a5182";
            g.fillRect(0, 0, 1000, 468);
            ink(g, "B1", 500, 221, 350, "white", "center");
          },
          192,
        );
      }
      b.face(x - s * 0.379, 1.19, -z, 0.62, 1.02, (-s * Math.PI) / 2, "ad" + z, (g) => poster(g, z % 3), 256);
    }
    b.box(s * 4.55, 1.595, 0.039, 4.84, 3.25, 0.118, ivory);
    b.box(s * 4.56, 0.152, -0.05, 4.83, 0.312, 0.081, 0x3e4b54, "alloy");
    b.box(s * 4.56, 2.651, -0.05, 4.83, 0.337, 0.082, b.day ? 0x196959 : 0x28446b);
    for (let j = 0; j < 8; j++) b.box(s * (2.38 + j * 0.583), 1.44, -0.023, 0.013, 2.18, 0.015, 0x74726a);
    b.box(s * 4.49, 1.413, -0.083, 3.09, 1.418, 0.138, 0x223033, "alloy");
    b.face(s * 4.49, 1.413, -0.159, 2.975, 1.31, Math.PI, "departures" + s, (g) => {
      g.fillStyle = "#182320";
      g.fillRect(0, 0, 1000, 441);
      g.fillStyle = "#83c650";
      g.fillRect(0, 0, 24, 441);
      ink(g, b.day ? "池袋駅" : "新宿駅", 73, 71, 69, "#fbf8e7");
      ink(g, "山手線　Yamanote Line", 930, 74, 43, "#a9dc74", "right");
      g.fillStyle = "#66756e";
      g.fillRect(66, 136, 860, 3);
      ink(g, String(b.spec.number), 172, 265, 152, "#ffbe5d", "center");
      ink(g, jyDirection(b.spec).ja + "方面", 320, 236, 69, "#ffc568", "left", 622);
      ink(g, "for " + jyDirection(b.spec).en, 326, 334, 41, "#fff9e6", "left", 576);
    });
    b.box(s * 6.95, 1.542, -7.166, 0.226, 3.31, 14.41, ivory);
    for (const y of [0.19, 2.291]) {
      b.box(s * 6.813, y, -7.166, 0.066, 0.173, 14.38, y === 0.19 ? 0x343b40 : b.day ? 0x146c66 : 0x2a5182);
    }
    for (const z of [1.81, 4.927, 7.201]) {
      b.box(s * 6.79, 1.371, -z, 0.141, 1.47, 1.958, inkBlue, "alloy");
      b.face(s * 6.711, 1.368, -z, 1.861, 1.37, (-s * Math.PI) / 2, "exhibit" + z, (g) => {
        g.fillStyle = "#f4e9cc";
        g.fillRect(0, 0, 1000, 740);
        g.save();
        g.translate(0, 169);
        muralStrip(g, z < 3);
        g.restore();
        ink(g, z < 3 ? "池 袋" : "新 宿", 65, 101, 100, "#193644");
        ink(g, "YAMANOTE  /  東京散歩", 940, 639, 60, "#19555b", "right");
      });
    }
  }
  for (const z of [-15.08, -29.83]) {
    sign(b, z, 2.625, false, "shops");
    sign(b, z - 0.25, 2.625, true, "rail");
  }
}

// Keep the accent posters and station mural in the same illustration family.
function muralStrip(g: CanvasRenderingContext2D, day: boolean) {
  g.fillStyle = day ? "#cc9458" : "#304663";
  g.fillRect(0, 0, 1000, 351);
  g.fillStyle = "#ffdf91";
  g.beginPath();
  g.arc(day ? 690 : 266, 153, 110, 0, 2 * Math.PI);
  g.fill();
  for (let i = 0; i < 29; i++) {
    const y = 131 + Math.sin(i * 6.7) * 48 + Math.sin(i * 31.42) * 22;
    g.fillStyle = "#192c38";
    g.fillRect(i * 36, y, 34, 351 - y);
    g.fillStyle = "#d49c60";
    for (let j = 0; j < 5; j++) g.fillRect(i * 36 + 4, y + 12 + j * 31, 13, 8);
  }
}

function tactile(b: Kit) {
  for (const [start, end] of [
    [0.24, 7.72],
    [10.74, 35.98],
  ] as const) {
    b.box(0, 0.002, -(start + end) / 2, 0.347, 0.014, end - start, 0xe5a32c);
    for (let i = 0; i < Math.floor((end - start) / 0.32); i++) {
      for (const x of [-0.112, -0.04, 0.04, 0.112])
        b.box(x, 0.014, -start - 0.16 - i * 0.32, 0.032, 0.014, 0.26, 0xffce37);
    }
  }
  for (const at of [0.39, 7.63, 10.76, 19, 34]) {
    for (let i = -7; i <= 7; i++) {
      b.box(i * 0.309, 0.011, -at, 0.304, 0.019, 0.32, 0xe6a627);
      for (let j = -1; j <= 1; j++)
        for (let q = -1; q <= 1; q++) b.box(i * 0.309 + q * 0.087, 0.022, -at + j * 0.086, 0.041, 0.012, 0.043, yellow);
    }
  }
}

// Only the current floor uses a reflection pass. Both stair and hall meshes
// live in the platform scene, with no second renderer or per-frame rebuild.
export function concourse(spec: Platform, p: Passage, hdr: boolean, camera: T.Camera) {
  const root = new T.Group();
  root.position.set(0, -p.drop, p.bottom);
  const stair = new Kit(spec, true),
    hall = new Kit(spec, true);
  stairs(stair, p);
  canopy(hall);
  fareLine(hall);
  arcade(hall);
  tactile(hall);
  const court = buildCourt(spec);
  hall.root.add(court.root);
  const extension = buildConnections(spec, hdr, camera);
  const { subway, signal } = extension;
  const service = subway.service;
  readers(
    hall,
    counters.filter((x) => Math.abs(x) < 3).map((x) => wing.lane + x),
    wing.readers,
    spec.station === "ikebukuro" ? 0xcc9f54 : 0xd12266,
  );
  // A single coplanar reflector covers all of B1, up to the two new flights.
  const tile = pavement({ ...spec, width: courtHalf * 2, length: wing.start }, hdr, {
    courtStart,
    monumentAt,
    marketAt,
  });
  tile.position.z = -wing.start / 2;
  const draw = tile.onBeforeRender;
  tile.onBeforeRender = function (renderer, scene, eye, geometry, material, group) {
    if (eye === camera && camera.position.y < -0.05) draw.call(this, renderer, scene, eye, geometry, material, group);
  };
  hall.root.add(tile);
  const jrStairs = stair.build();
  root.add(jrStairs, hall.build());
  const geo = new T.BoxGeometry(0.487, 0.474, 0.041);
  const flapMat = new T.MeshStandardMaterial({ color: 0x147e72, roughness: 0.33, metalness: 0.25 });
  const banks = [
    ...lanes.map((x) => ({ x, at: gateAt })),
    ...lanes.slice(1, 4).map((x) => ({ x: wing.lane + x, at: wing.readers })),
  ];
  const leaves = banks.map(({ x, at }) =>
    [-1, 1].map((side) => {
      const leaf = new T.Mesh(geo, flapMat);
      leaf.position.set(x + side * 0.244, 0.514, -at);
      hall.root.add(leaf);
      return leaf;
    }),
  );
  const openness = banks.map(() => 0);
  let paid = true,
    metroPaid = false;
  function update(dt: number, pos: T.Vector3, travellers: T.Vector3[]) {
    const onLine = service.away || service.riding;
    hall.root.visible = pos.z < p.lip + 4 && !onLine;
    // Home-only: from the away square the JR flights would float in the distance.
    jrStairs.visible = !service.away;
    if (pos.z >= p.lip + 4) {
      subway.root.removeFromParent();
      return false;
    }
    court.root.visible = !onLine && pos.z < p.bottom + 6;
    if (court.root.visible) court.update(dt);
    const depth = p.bottom - pos.z;
    if (depth > 18) {
      if (!extension.root.parent) hall.root.add(extension.root);
      extension.update(dt, depth, pos.x);
    } else extension.root.removeFromParent();
    if (depth > wing.crossing - 6 && subway.root.visible) {
      if (!subway.root.parent) root.add(subway.root);
    } else subway.root.removeFromParent();
    if (onLine) return false;
    const crossed =
      (metroPaid && depth < wing.readers - 0.18) || (!metroPaid && depth > wing.readers + 0.18 && pos.x > 0);
    if (crossed) metroPaid = !metroPaid;
    for (const [i, { x, at }] of banks.entries()) {
      const dz = Math.abs(depth - at);
      const open =
        (dz < 2.07 && Math.abs(pos.x - x) < 0.82) ||
        travellers.some((t) => Math.abs(t.z + at) < 1.78 && Math.abs(t.x - x) < 0.75);
      const amount = (openness[i] = T.MathUtils.damp(openness[i]!, open ? 1 : 0, 15, dt));
      for (const [j, leaf] of leaves[i]!.entries()) {
        leaf.scale.x = 1 - 0.98 * amount;
        leaf.position.x = x + (j ? 1 : -1) * (0.49 - 0.245 * leaf.scale.x);
      }
    }
    if ((paid && pos.z < p.gates - 0.18) || (!paid && pos.z > p.gates + 0.18)) {
      paid = !paid;
      return true;
    }
    return crossed;
  }
  return { root, hall: hall.root, court: court.root, update, subway, signal };
}
