import * as T from "three";
import type { Kit } from "../../../../stations/shared/yamanote/kit.ts";
import { ink } from "../../../../stations/shared/yamanote/graphics.ts";
import { courtHalf, courtStart, hallLength } from "./passage.ts";

const plum = 0x902c22,
  coal = 0x232224,
  cedar = 0x82472d,
  paper = 0xffce88;
const counters = [
  ["手打ち蕎麦", "SOBA", "天ぷらそば", "月見そば", "きつねそば", "#283d4a", "780", "620", "580"],
  ["炭火やきとり", "YAKITORI", "ねぎま", "つくね", "もも串", "#902c22", "220", "200", "190"],
  ["揚げたて", "TEMPURA", "海老天", "野菜天", "天丼", "#764224", "390", "180", "980"],
  ["甘味処 こよみ", "KANMI", "みたらし", "三色団子", "抹茶団子", "#386450", "180", "210", "240"],
] as const;

function stall(b: Kit, s: number, z: number, id: number) {
  const [ja, en, , , , color] = counters[id]!;
  const paint = parseInt(color.slice(1), 16);
  // Local U runs along the shopfront, D is measured out from the kitchen.
  const box = (
    u: number,
    y: number,
    d: number,
    w: number,
    h: number,
    depth: number,
    c: number,
    f: Parameters<Kit["box"]>[7] = "paint",
  ) => b.box(s * d, y, z - s * u, depth, h, w, c, f);
  const panel = (
    u: number,
    y: number,
    d: number,
    w: number,
    h: number,
    key: string,
    draw: (g: CanvasRenderingContext2D) => void,
    res = 512,
  ) => b.face(s * d, y, z - s * u, w, h, (s * Math.PI) / 2, key, draw, res);
  box(0, 1.46, 0.42, 4.58, 2.92, 0.84, 0x3e3029);
  box(0, 1.46, 0.864, 4.38, 2.77, 0.062, 0xac9479);
  for (let j = 0; j < 8; j++) box(0, 0.103 + 0.294 * j, 0.899, 4.45, 0.009, 0.012, coal);
  for (const h of [0.88, 1.45, 2.016]) {
    box(0, h, 1.08, 4.44, 0.068, 0.42, 0x423126);
    box(0, h - 0.046, 1.21, 4.12, 0.016, 0.042, paper, "lit");
    for (let k = -8; k <= 8; k++) {
      const u = k * 0.244,
        x = s * 1.116,
        v = z - s * u;
      if (k % 4 === 0 || id === 3) {
        for (let i = 0; i < 4; i++) b.rod(x, h + 0.093 + i * 0.039, v, 0.108, 0.061, i % 2 ? 0xeee3c8 : 0x94b1ae);
      } else {
        b.rod(x, h + 0.177, v, 0.071, 0.248, k % 3 ? 0x404b2f : 0x613322);
        b.rod(x, h + 0.345, v, 0.033, 0.138, 0x493427);
        b.rod(x, h + 0.406, v, 0.037, 0.024, brass);
        b.rod(x, h + 0.181, v, 0.074, 0.125, 0xffe2a7);
        box(u, h + 0.18, 1.192, 0.03, 0.079, 0.011, plum);
      }
    }
  }
  box(0, 0.455, 2.798, 4.46, 0.909, 0.694, coal);
  for (let i = -20; i <= 20; i++) box(i * 0.108, 0.449, 3.154, 0.083, 0.749, 0.049, i % 3 ? cedar : 0xb07745);
  box(0, 0.918, 2.774, 4.475, 0.087, 0.954, 0xce9b66);
  box(0, 0.862, 3.198, 4.452, 0.024, 0.061, paper, "lit");
  box(0, 0.069, 3.158, 4.49, 0.043, 0.08, brass, "alloy");
  for (const u of [-2.15, 2.15]) {
    box(u, 1.525, 2.96, 0.142, 3.05, 0.167, 0x40281e);
    box(u, 1.533, 3.058, 0.034, 3.03, 0.039, brass, "alloy");
  }
  box(0, 2.812, 2.869, 4.586, 0.635, 0.636, coal);
  panel(
    0,
    2.812,
    3.194,
    4.37,
    0.534,
    "stand" + id,
    (g) => {
      g.fillStyle = color;
      g.fillRect(0, 0, 1000, 124);
      ink(g, ja, 365, 62, 78, "#fff1cc", "center", 646);
      ink(g, en, 830, 65, 39, "#ffc679", "center", 298);
      g.fillStyle = "#e7ae71";
      g.fillRect(698, 17, 2, 87);
    },
    1024,
  );
  box(0, 2.496, 2.995, 4.396, 0.026, 0.362, 0xffc779, "lit");
  // Printed cotton hangs from a brass rail. Alpha gaps split the hem,
  // while a shallow pleat and air from the counter move the cloth below it.
  box(0, 2.458, 2.925, 3.36, 0.027, 0.027, brass, "alloy");
  const curtain = panel(
    0,
    2.191,
    2.924,
    3.134,
    0.559,
    "curtain" + id,
    (g) => {
      const width = 1000 / 7;
      const text = ["手打そば", "炭火串焼", "天ぷら", "甘味処"][id]!;
      for (let i = 0; i < 7; i++) {
        const x = i * width;
        g.fillStyle = color;
        g.fillRect(x + 1.8, 0, width - 3.6, 178);
        g.fillStyle = "#ffd691";
        for (const y of [12, 156, 163]) g.fillRect(x + 2, y, width - 4, y === 156 ? 3.7 : 1.5);
        const stamp = i === 0 || i === 6;
        if (stamp) {
          g.strokeStyle = "#ffd893";
          g.lineWidth = 3;
          for (const r of [44, 51]) {
            g.beginPath();
            g.arc(x + width / 2, 85, r, 0, Math.PI * 2);
            g.stroke();
          }
          ink(g, b.day ? "池" : "新", x + width / 2, 85, 53, "#ffdfa6", "center");
        } else {
          const letters = text.length === 4 ? text.slice(0, 2) + " " + text.slice(2) : " " + text + " ";
          ink(g, letters[i - 1]!, x + width / 2, 87, 97, "#fff3d5", "center");
        }
        const fold = g.createLinearGradient(x, 0, x + width, 0);
        for (let j = 0; j <= 12; j++) {
          const val = Math.sin(j * 1.46 + 0.7 * i);
          fold.addColorStop(
            j / 12,
            val < 0 ? "rgba(16,6,4," + -val * 0.31 + ")" : "rgba(255,198,129," + val * 0.19 + ")",
          );
        }
        g.fillStyle = fold;
        g.fillRect(x + 2, 0, width - 4, 178);
      }
    },
    1024,
  );
  curtain.geometry = new T.PlaneGeometry(1, 1, 84, 4);
  const cloth = curtain.geometry.getAttribute("position");
  const breeze = (time: number) => {
    for (let i = 0; i <= 84; i++) {
      const t = time * 1.77 + id * 3.3 + i * 0.134;
      const bow = 0.022 + 0.043 * Math.sin(t) + 0.021 * Math.sin(1.59 * t + i * 0.08);
      for (let j = 0; j <= 4; j++) {
        const k = i + j * 85,
          fall = j * 0.25;
        cloth.setZ(k, 0.016 * Math.sin(i * 1.51) + bow * fall * fall);
        cloth.setY(k, 0.5 - fall + (0.013 * Math.cos((i * Math.PI) / 6) + bow * bow * 1.68) * fall);
      }
    }
    cloth.needsUpdate = true;
  };
  for (const u of [-1.821, 1.821]) {
    const v = z - u * s,
      x = 2.877 * s;
    for (let j = -5; j <= 5; j++) {
      const r = 0.186 * Math.sqrt(1 - (j / 6) ** 2);
      b.box(x, 1.996 + 0.061 * j, v, 2 * r, 0.06, 2 * r, id === 3 ? 0xffaf50 : 0xde411c, "lit", 0, 0, true);
      b.rod(x, 1.969 + 0.061 * j, v, r + 0.002, 0.008, 0x903615);
    }
    for (const h of [1.656, 2.343]) b.rod(x, h, v, 0.108, 0.052, coal);
    b.rod(x, 2.423, v, 0.013, 0.156, coal);
    b.glow(x, 1.986, v, 0.97, 1.34, 0xff7c36, 0.21);
  }
  panel(
    1.07,
    1.48,
    2.652,
    0.956,
    0.856,
    "menuBoard" + id,
    (g) => {
      g.fillStyle = "#ffe4ba";
      g.fillRect(0, 0, 1000, 901);
      g.fillStyle = color;
      g.fillRect(41, 40, 918, 216);
      ink(g, "お品書き", 500, 150, 121, "white", "center");
      for (let i = 0; i < 3; i++) {
        const y = 363 + i * 187;
        ink(g, counters[id]![2 + i]!, 79, y, 93, "#382a25", "left", 570);
        ink(g, "¥" + counters[id]![6 + i], 927, y, 91, "#ae3f28", "right");
        g.fillStyle = "#845433";
        g.fillRect(72, y + 76, 856, 3);
      }
    },
    384,
  );
  for (let j = 0; j < 3; j++) {
    const u = -1.51 + j * 0.535,
      v = z - s * u,
      x = s * 2.932;
    box(u, 0.982, 2.912, 0.468, 0.031, 0.507, 0x422522);
    if (id === 0) {
      for (let i = 0; i < 4; i++) b.rod(x, 1.017 + i * 0.032, v, 0.13 + i * 0.023, 0.04, i === 2 ? 0x384155 : 0xfff0d8);
      b.rod(x, 1.135, v, 0.187, 0.014, 0x995126);
      b.rod(x, 1.151, v, 0.068, 0.026, 0xfff6dc);
      b.rod(x, 1.168, v, 0.033, 0.013, 0xe58a14);
      for (let k = 0; k < 6; k++) b.rod(x + 0.086 * Math.sin(k), 1.163, v + 0.13 * Math.cos(k), 0.024, 0.032, 0x779633);
    } else {
      b.rod(x, 1.033, v, 0.201, 0.041, 0xc7ddd4);
      for (let i = -1; i <= 1; i++) {
        box(u + i * 0.106, 1.076, 2.979, 0.016, 0.018, 0.46, 0xeac289);
        for (let k = 0; k < 3; k++) {
          const c = id === 3 ? [0x91a85a, 0xffefcd, 0xef9e99][k]! : k % 2 ? 0xe2ad54 : 0xb26032;
          b.box((2.802 + k * 0.111) * s, 1.112, v + i * 0.107, 0.099, 0.096, 0.098, c, "paint", 0, 0, true);
        }
      }
    }
    // A lacquered price stand with a paper insert in front of each tray.
    box(u, 1.026, 3.196, 0.251, 0.129, 0.037, coal);
    panel(
      u,
      1.026,
      3.219,
      0.232,
      0.11,
      "price" + id + j,
      (g) => {
        g.fillStyle = "#fff3d6";
        g.fillRect(0, 0, 1000, 475);
        ink(g, counters[id]![j + 2]!, 500, 130, 176, "#412c1f", "center", 924);
        ink(g, "¥" + counters[id]![j + 6], 500, 344, 214, color, "center");
      },
      128,
    );
  }
  // Stack of tea cups, a chopstick holder and an order pad beside the till.
  for (let j = 0; j < 5; j++) {
    b.rod(s * 2.873, 1.011 + j * 0.027, z - s * 1.76, 0.078, 0.088, 0xf6e6c7);
    b.rod(s * 2.873, 1.042 + j * 0.027, z - s * 1.76, 0.079, 0.011, paint);
  }
  box(1.42, 1.053, 2.976, 0.147, 0.185, 0.149, coal);
  for (let j = 0; j < 12; j++)
    box(
      1.37 + (j % 4) * 0.031,
      1.199 + 0.015 * Math.cos(j * 5),
      2.934 + Math.floor(j / 4) * 0.034,
      0.014,
      0.168,
      0.014,
      0xe1b276,
    );
  box(0.82, 0.986, 3.046, 0.289, 0.033, 0.209, paint);
  box(0.82, 1.006, 3.046, 0.261, 0.014, 0.186, 0xfff4d3);
  for (let j = 0; j < 3; j++) {
    const v = z - 0.25 * s;
    b.rod(s * (2.67 + j * 0.179), 1.058, v, 0.059, 0.194, j ? 0xb03922 : 0x453125);
    b.rod(s * (2.67 + j * 0.179), 1.171, v, 0.061, 0.037, coal);
  }
  return breeze;
}
const brass = 0xc19b64;

// Recessed service walls leave an uninterrupted lane behind the colonnade.
function services(b: Kit, s: number) {
  const x = courtHalf * s,
    z = -(hallLength + courtStart) / 2,
    rot = (-s * Math.PI) / 2;
  b.box(x, 1.74, z, 0.193, 3.49, hallLength - courtStart, 0xb5afa3);
  for (let i = 0; i < 44; i++) b.box(x - s * 0.11, 1.545, -courtStart - 0.3 - i * 0.6, 0.024, 3.11, 0.015, 0x69635c);
  b.box(x - s * 0.169, 0.139, z, 0.16, 0.277, hallLength - courtStart, coal);
  const machines = s === -1 ? -44.4 : -59.6,
    lockers = s === -1 ? -59.6 : -44.4;
  b.box(x - s * 0.39, 1.141, lockers, 0.625, 2.283, 5.182, 0x2f3942);
  b.face(x - s * 0.712, 2.061, lockers, 4.946, 0.337, rot, "lockers", (g) => {
    g.fillStyle = "#1b2634";
    g.fillRect(0, 0, 1000, 69);
    ink(g, "コインロッカー", 19, 34, 45, "#fff6d8");
    ink(g, "Coin Lockers   /   IC", 969, 34, 36, "#baddf2", "right");
  });
  for (let i = -5; i <= 5; i++)
    for (let j = 0; j < 3; j++) {
      const v = lockers + i * 0.456,
        y = 0.384 + j * 0.593;
      b.box(x - s * 0.72, y, v, 0.054, 0.571, 0.441, i % 3 ? 0xa5b7ba : 0x7596a1, "alloy");
      b.box(x - s * 0.76, y + 0.06, v + 0.119, 0.033, 0.305, 0.104, coal);
      b.box(x - s * 0.789, y + 0.136, v + 0.119, 0.037, 0.036, 0.072, (j + 2 * i) % 4 ? 0x91d748 : 0xe13916, "lit");
      b.box(x - s * 0.79, y + 0.007, v + 0.119, 0.047, 0.112, 0.042, 0xcad2ce, "alloy");
    }
  for (let i = -1; i <= 1; i++) {
    const v = machines + i * 1.358;
    b.box(x - s * 0.444, 0.978, v, 0.742, 1.956, 1.336, i ? 0xefeae0 : 0xa3211d);
    b.box(x - s * 0.819, 1.381, v, 0.018, 0.928, 1.236, 0xfff1d6, "lit");
    b.box(x - s * 0.823, 0.305, v, 0.029, 0.262, 0.932, coal);
    b.box(x - s * 0.838, 0.266, v, 0.026, 0.054, 0.887, 0x777479, "alloy");
    b.box(x - s * 0.825, 0.701, v + 0.409, 0.023, 0.296, 0.249, 0x202527);
    b.box(x - s * 0.842, 0.763, v + 0.409, 0.022, 0.069, 0.17, 0x7be597, "lit");
    for (let j = 0; j < 3; j++) {
      const y = 0.955 + 0.291 * j;
      b.box(x - s * 0.853, y, v, 0.072, 0.054, 1.205, 0x253c53);
      for (let k = -5; k <= 5; k++) {
        const h = 0.176 + 0.036 * Math.sin(k * 21 + i),
          u = v + k * 0.106;
        const color = [0xffd354, 0xcf2828, 0x356d99, 0x84ad52, 0xee9341, 0x67352c][(k + 5 + j * 3) % 6]!;
        b.rod(x - s * 0.863, y + h / 2 + 0.035, u, 0.04, h, color);
        b.rod(x - s * 0.863, y + h + 0.041, u, 0.033, 0.018, 0xf6eed9);
        b.box(x - s * 0.904, y + 0.124, u, 0.017, 0.037, 0.063, 0xffefdf);
        b.box(x - s * 0.901, y, u, 0.018, 0.021, 0.068, k % 3 ? 0x50beff : 0xff542a, "lit");
      }
    }
  }
  // Ticket-size backlit prints above the waiting benches.
  for (const v of [-49.96, -54.06]) {
    b.box(x - s * 0.457, 0.217, v, 0.687, 0.426, 3.88, coal);
    for (let i = 0; i < 5; i++) b.box(x - s * (0.238 + i * 0.141), 0.441, v, 0.125, 0.052, 3.88, 0xae704d);
    b.box(x - s * 0.243, 1.838, v, 0.203, 1.931, 3.72, coal);
    b.face(x - s * 0.349, 1.838, v, 3.6, 1.81, rot, "print" + v, (g) => {
      const warm = v === -49.96;
      g.fillStyle = warm ? "#d5864a" : "#28636c";
      g.fillRect(0, 0, 1000, 508);
      g.fillStyle = "#ffdc9a";
      g.beginPath();
      g.arc(700, 217, 140, 0, Math.PI * 2);
      g.fill();
      for (let j = 0; j < 4; j++) {
        g.fillStyle = ["#994e3c", "#38505b", "#243648", "#162237"][j]!;
        for (let i = 0; i < 100; i++)
          g.fillRect(i * 10, 283 + 42 * j + Math.sin(i / 11 + j * 2) * 54 + 20 * Math.sin(i / 4), 11, 304);
      }
      ink(g, warm ? "旅の朝" : "夜行散歩", 51, 101, 77, "#fff6d6");
      ink(g, warm ? "MORNING LIGHT" : "AFTER DARK", 53, 179, 35, "#ffedc8");
      ink(g, "東京　山手線", 947, 444, 37, "#fff6d6", "right");
    });
  }
}

export function foodStreet(b: Kit, at: number) {
  const curtains: ReturnType<typeof stall>[] = [];
  for (const s of [-1, 1]) {
    services(b, s);
    for (const j of [0, 1]) curtains.push(stall(b, s, -at + (j ? -2.28 : 2.28), (s < 0 ? 0 : 2) + j));
    const z = -at + s * 4.53;
    b.box(0, 1.532, z, 6.12, 3.07, 0.137, coal);
    for (let i = -18; i <= 18; i++) b.box(i * 0.16, 1.5, z + s * 0.084, 0.102, 3.019, 0.085, cedar);
    b.face(0, 1.73, z + s * 0.133, 4.92, 1.727, s > 0 ? 0 : Math.PI, "kitchenEnd" + s, (g) => {
      g.fillStyle = "#2c2927";
      g.fillRect(0, 0, 1000, 356);
      g.strokeStyle = "#c59455";
      g.lineWidth = 3;
      g.strokeRect(15, 15, 970, 319);
      ink(g, "味 の 小 径", 500, 119, 90, "#fff1d5", "center");
      ink(g, s > 0 ? "←　そば・串焼き" : "←　天ぷら・甘味", 65, 254, 45, "#f5bc82");
      ink(g, s > 0 ? "天ぷら・甘味　→" : "そば・串焼き　→", 935, 254, 45, "#f5bc82", "right");
    });
    for (let x = -3; x <= 3; x++) b.rod(x, 3.371, z - s * 0.543, 0.066, 0.427, brass);
  }
  b.box(0, 3.084, -at, 6.49, 0.139, 9.265, coal);
  b.box(0, 3.164, -at, 6.482, 0.048, 9.26, paper, "lit");
  b.box(0, 3.29, -at, 6.518, 0.186, 9.292, 0x47382d);
  for (let i = -17; i <= 17; i++) b.box(i * 0.181, 3.498, -at, 0.069, 0.243, 9.261, cedar);
  // Stagger translucent wisps over the three hot bowls.
  const wisps: T.Sprite[] = [];
  for (let i = 0; i < 9; i++) {
    wisps.push(b.glow(-2.941, 1.162, -at + 0.77 + (i % 3) * 0.535, 0.225, 0.41, 0xffeddb, 0.15));
  }
  let time = 0;
  return (dt: number) => {
    time += dt;
    for (const breeze of curtains) breeze(time);
    for (const [i, w] of wisps.entries()) {
      const t = (time * 0.61 + i * 0.553) % 1;
      w.position.y = 1.144 + t * 0.696;
      w.position.x = -2.93 + 0.071 * Math.sin(i + t * 6.3);
      w.scale.x = 0.21 + t * 0.23;
      w.material.opacity = Math.sin(Math.PI * t) * 0.17;
    }
  };
}
