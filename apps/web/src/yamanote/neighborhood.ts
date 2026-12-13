import * as T from "three";
import { Kit } from "../../../../stations/shared/yamanote/kit.ts";
import { ink } from "../../../../stations/shared/yamanote/graphics.ts";
import { contactShadow } from "../explorer/contactShadow.ts";
import { town, wing } from "./passage.ts";

const iron = 0x24333d,
  wood = 0x683930,
  amber = 0xffcd79;
const colors = ["#b33223", "#185660", "#875240", "#193046", "#855178", "#31544c", "#ae5024", "#502628"];
const names = ["炭火焼", "おでん", "餃子", "鮨 みなと", "花屋", "喫茶店", "パン工房", "珈琲"];
const latin = ["SUMIBI", "ODEN", "GYOZA", "MINATO", "FLEUR", "KISSA", "BAKERY", "COFFEE"];

function lantern(b: Kit, x: number, y: number, z: number, tint: number) {
  b.box(x, y, z, 0.374, 0.53, 0.374, tint, "lit", 0, 0, true);
  for (const sign of [-1, 1]) {
    b.rod(x, y + sign * 0.275, z, 0.121, 0.048, iron);
    b.rod(x, y + sign * 0.212, z, 0.191, 0.019, wood);
  }
  b.box(x, y + 0.46, z, 0.013, 0.35, 0.013, iron);
}

// One counter per frontage. The food lane has split curtains and lit menus.
// The quieter lane has flower buckets and pastry cases under canvas awnings.
function frontage(b: Kit, x: number, z: number, s: number, k: number) {
  const food = k < 4,
    a = (-s * Math.PI) / 2;
  const out = (d: number) => x - s * d;
  const shade = Number.parseInt(colors[k]!.slice(1), 16);
  b.box(x, 2.75, z, 0.36, 5.5, 4.27, food ? wood : 0x647683);
  b.box(out(0.2), 1.41, z, 0.08, 2.55, 4.09, food ? 0xe29945 : 0xffcf8a, "lit");
  b.box(out(0.3), 0.49, z, 0.24, 0.98, 4.22, food ? 0x412725 : 0x353a3e);
  for (let i = -4; i <= 4; i++) {
    b.box(out(0.29), 1.64, z + i * 0.487, 0.11, 1.41, 0.039, wood);
    b.box(out(0.436), 0.53, z + i * 0.47, 0.09, 0.83, 0.016, 0x996141);
    if (food) {
      b.box(out(0.34), 1.63, z + i * 0.421, 0.068, 0.516, 0.298, 0xf7debb);
      for (let n = 0; n < 3; n++) b.box(out(0.383), 1.76 - n * 0.11, z + i * 0.421, 0.027, 0.076, 0.084, 0x321b19);
      b.box(out(0.57), 2.16, z + i * 0.456, 0.037, 0.58 + 0.04 * Math.cos(i * 5), 0.441, shade, "paint", 0, i * 0.026);
    } else {
      for (let n = 0; n < 2; n++) {
        const y = 1.087 + n * 0.368;
        b.box(out(0.4), y, z + i * 0.42, 0.31, 0.063, 0.414, 0xcfa573);
        if (k === 4) {
          b.rod(out(0.4), y + 0.111, z + i * 0.42, 0.124, 0.183, 0x4c6258);
          for (let f = -1; f <= 1; f++)
            b.box(
              out(0.43 + f * 0.07),
              y + 0.237,
              z + i * 0.42 + f * 0.07,
              0.142,
              0.157,
              0.145,
              (i + f) % 2 ? 0xff6a6b : 0xfcde62,
              "paint",
              f * 0.4,
              0,
              true,
            );
        } else {
          b.box(
            out(0.424),
            y + 0.103,
            z + i * 0.42,
            0.226,
            0.162,
            0.31,
            i % 2 ? 0xbc6332 : 0xe6ac56,
            "paint",
            0,
            0,
            true,
          );
        }
      }
      b.box(out(0.61), 2.43, z + i * 0.461, 0.928, 0.113, 0.459, i % 2 ? shade : 0xffedcb, "paint", s * 0.32);
      b.box(out(1.03), 2.174, z + i * 0.461, 0.046, 0.247, 0.459, i % 2 ? shade : 0xffedcb);
    }
  }
  for (const edge of [-1, 1]) {
    b.box(out(0.49), 1.57, z + edge * 2.044, 0.21, 3.15, 0.16, iron);
    if (food) lantern(b, out(0.84), 1.95, z + edge * 1.62, k % 2 ? 0xffd298 : 0xff5434);
  }
  b.box(out(0.55), 0.98, z, 0.61, 0.091, 4.14, 0x915135);
  b.box(out(0.58), 2.93, z, 0.44, 0.864, 4.23, iron);
  b.face(
    out(0.813),
    2.93,
    z,
    4.1,
    0.773,
    a,
    "awning" + k,
    (g) => {
      g.fillStyle = colors[k]!;
      g.fillRect(0, 0, 1000, 190);
      ink(g, names[k]!, 364, 91, 126, "#fff8d5", "center", 606);
      ink(g, latin[k]!, 820, 95, 53, "#f5b979", "center", 259);
    },
    512,
  ).userData.destination = food ? 12 : 14;
  b.box(out(0.83), 3.437, z, 0.18, 0.064, 4.15, amber, "lit");
  b.box(out(0.2), 3.98, z, 0.09, 0.97, 3.81, 0x223949);
  for (let j = -3; j <= 3; j++)
    b.box(
      out(0.268),
      3.99,
      z + j * 0.516,
      0.067,
      0.89,
      0.467,
      (j + k) % 3 ? 0x526a77 : 0xe8aa71,
      (j + k) % 3 ? "paint" : "lit",
    );
  for (const d of [-1, 1]) {
    b.box(out(1.06), 5.08, z + d * 0.067, 1.41, 2.72, 0.14, iron);
    b.face(
      out(1.06),
      5.08,
      z + d * 0.145,
      1.29,
      2.58,
      d < 0 ? Math.PI : 0,
      "blade" + k,
      (g) => {
        g.fillStyle = colors[k]!;
        g.fillRect(0, 0, 1000, 2000);
        const word = names[k]!.replace(" ", "").slice(0, 3);
        for (const [i, c] of Array.from(word).entries())
          ink(g, c, 500, 999 + 598 * (i - (word.length - 1) / 2), 543, "#fff9db", "center");
      },
      176,
    ).userData.destination = food ? 12 : 14;
  }
}

// Two narrow streets, a transverse promenade and a square around a moving
// fountain. Coordinates are local to the west stair head.
export function neighborhood(b: Kit, origin: number) {
  const center = town.square - origin,
    left = town.west - origin,
    right = town.east - origin;
  const front = wing.end - town.front,
    rear = wing.end - town.rear,
    end = wing.end - town.end;
  const glow = b.day ? 0xffba64 : 0x63e5fe;
  const title = b.day ? "夕映え広場" : "星降る広場";
  const arch = (x: number, z: number, stop: number, ja: string, en: string, width: number) => {
    b.box(x, 3.48, z, width, 0.988, 0.284, iron);
    for (const s of [-1, 1]) {
      b.box(x, 3.48 + s * 0.48, z, width, 0.063, 0.32, glow, "lit");
      b.box(x + s * (width / 2 - 0.16), 2.72, z, 0.169, 2.37, 0.22, iron);
      b.face(
        x,
        3.48,
        z + s * 0.153,
        width - 0.17,
        0.876,
        s < 0 ? Math.PI : 0,
        "arch" + stop + "-" + s,
        (g) => {
          g.fillStyle = stop === 12 ? "#6a231d" : stop === 14 ? "#254c52" : "#142445";
          g.fillRect(0, 0, 1000, 162);
          const height = 876 / (width - 0.17);
          ink(g, ja, 500, height * 0.35, height * 0.51, "#fff1c7", "center");
          ink(g, en, 500, height * 0.8, height * 0.214, "#fae8cb", "center");
          for (const x of [87, 913]) ink(g, "✦", x, height * 0.5, 49, "#f8bf5a", "center");
        },
        768,
      ).userData.destination = stop;
    }
  };
  for (const food of [true, false]) {
    const x = (food ? town.crossing : town.side) - origin;
    arch(
      x,
      front - 0.2,
      food ? 12 : 14,
      food ? "提灯横丁" : "珈琲通り",
      food ? "LANTERN  ALLEY" : "COFFEE  STREET",
      6.2,
    );
    for (const s of [-1, 1]) {
      const edge = x + s * 3.89;
      b.box(edge + s * 1.39, 5.21, (front + rear) / 2, 2.84, 10.42, front - rear, b.day ? 0x765e58 : 0x212b46);
      for (let j = 0; j < 4; j++)
        frontage(b, edge, front - 2.125 - j * 4.25, s, (food ? 0 : 4) + ((j + (s > 0 ? 1 : 0)) % 4));
      for (let i = 0; i < 7; i++) b.box(edge, 6.64 + i * 0.435, (front + rear) / 2, 0.27, 0.049, front - rear, iron);
      for (let j = 0; j < 34; j++) {
        const z = front - 0.25 - 0.5 * j;
        b.box(x + s * 2.82, 0.014, z, 0.283, 0.023, 0.472, 0x3d4348, "alloy");
        b.box(x + s * 2.82, 0.028, z, 0.191, 0.012, 0.039, iron);
      }
    }
    for (let j = 0; j < 5; j++) {
      const z = front - 1.43 - j * 3.51;
      for (const sign of [-1, 1]) b.box(x + sign * 1.9, 4.115, z, 3.9, 0.031, 0.027, iron, "paint", sign * 0.192);
      for (let f = -3; f <= 3; f++) {
        const y = 3.38 + Math.abs(f) * 0.165;
        if (food) lantern(b, x + f * 0.843, y, z, (j + f) % 2 === 0 ? 0xff7844 : 0xffd692);
        else {
          b.box(x + f * 0.843, y + 0.21, z, 0.142, 0.182, 0.142, 0xffe7ad, "lit", 0, 0, true);
          b.box(x + f * 0.843, y + 0.368, z, 0.029, 0.246, 0.029, iron);
        }
      }
      b.glow(x, 3.21, z, 5, 2.83, food ? 0xff7844 : 0xffde99, 0.13);
    }
  }
  for (let i = -5; i <= 5; i++) {
    const x = center + i * 6.71,
      rows = 4 + (((i + 5) * 7) % 9);
    b.box(x, rows * 1.4, 6, 6.69, rows * 2.8, 5, b.day ? 0x887d73 : 0x20334c);
    for (let j = 0; j < rows; j++)
      for (let u = -2; u <= 2; u++) {
        const lit = Math.sin(i * 13 + u * 8 + j * 3) > 0.12;
        b.box(x + u * 1.22, 1 + j * 2.8, 3.46, 1.02, 1.62, 0.13, lit ? 0xffc996 : 0x28394f, lit ? "lit" : "paint");
      }
  }
  // Back of the block, the street's edge and the city silhouettes.
  b.box(center, 5.28, -35, 8.35, 10.56, 9.88, b.day ? 0x8c8477 : 0x213650);
  for (const s of [-1, 1]) {
    const x = s < 0 ? left : right;
    b.box(x + s * 1.24, 5.51, -44.73, 2.47, 11.02, 12.1, 0x314251);
    for (let j = 0; j < 6; j++) {
      b.box(x, 1.62, -40.9 - j * 1.7, 0.04, 2.86, 1.47, j % 3 ? 0x795940 : 0xffdc9a, j % 3 ? "alloy" : "lit");
      b.box(x, 3.39, -40.9 - j * 1.7, 0.08, 0.13, 1.66, glow, "lit");
    }
    // A deep theatre marquee above the shop windows. Painted layers
    // stay legible at the cat's low viewing angle across the fountain.
    const panel = x - s * 0.115;
    b.box(x, 6.77, -45.3, 0.18, 5.21, 8.65, iron);
    b.face(
      panel,
      6.77,
      -45.3,
      8.42,
      4.96,
      (-s * Math.PI) / 2,
      "marquee",
      (g) => {
        const gradient = g.createLinearGradient(0, 0, 0, 590);
        gradient.addColorStop(0, b.day ? "#174751" : "#120f34");
        gradient.addColorStop(1, b.day ? "#409e95" : "#344286");
        g.fillStyle = gradient;
        g.fillRect(0, 0, 1000, 590);
        g.fillStyle = b.day ? "#ffcb76" : "#ffe5cc";
        g.beginPath();
        g.arc(275, 270, 186, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = "#fff4cb";
        g.lineWidth = 3;
        for (let j = 0; j < 3; j++) {
          g.beginPath();
          g.arc(275, 270, 199 + j * 12, 0, Math.PI * 2);
          g.stroke();
        }
        for (let i = 0; i < 90; i++) {
          const dx = (i * 71) % 1000,
            dy = (i * i * 31) % 580;
          if (dx > 485 && dy < 385) continue;
          g.fillRect(dx, dy, 4, 4);
        }
        g.fillStyle = "#122437";
        for (let i = 0; i < 25; i++) {
          const y = 415 + 41 * Math.cos(i * 13.1);
          g.fillRect(i * 43, y, 44, 190);
          if (i % 5 === 1) g.fillRect(i * 43 + 16, y - 33, 4, 44);
        }
        if (b.day) {
          g.beginPath();
          g.moveTo(118, 189);
          g.lineTo(275, 248);
          g.lineTo(432, 189);
          g.quadraticCurveTo(420, 448, 275, 466);
          g.quadraticCurveTo(130, 448, 118, 189);
          g.fill();
          for (const dx of [207, 341]) {
            g.fillStyle = "#ffedb6";
            g.beginPath();
            g.arc(dx, 303, 59, 0, Math.PI * 2);
            g.fill();
            g.fillStyle = "#182d35";
            g.beginPath();
            g.arc(dx, 305, 28, 0, Math.PI * 2);
            g.fill();
          }
          ink(g, "◆", 275, 371, 41, "#ffc575", "center");
        } else {
          for (let i = 0; i < 2; i++) {
            const x = 178 + i * 122;
            g.fillStyle = "#27284a";
            g.fillRect(x, 201, 79, 247);
            g.fillStyle = "#d58897";
            for (let n = 0; n < 15; n++) g.fillRect(x + 6, 216 + n * 13, 67, 3);
          }
          ink(g, "✦", 274, 144, 92, "#fff", "center");
        }
        ink(g, b.day ? "梟の街" : "星の街", 730, 175, 116, "#ffefcb", "center");
        ink(g, b.day ? "IKEBUKURO" : "SHINJUKU", 728, 282, 59, "#fbfbfc", "center");
        ink(g, b.day ? "SUNSET    •    GALLERY" : "MIDNIGHT   •   CINEMA", 729, 347, 27, "#ffc47e", "center");
        for (let i = 0; i < 3; i++) {
          g.strokeStyle = ["#ee885d", "#f7c37a", "#83beae"][i]!;
          g.lineWidth = 10;
          g.beginPath();
          g.moveTo(-10, 470 + i * 16);
          g.bezierCurveTo(302, 413 + i * 16, 513, 638 + i * 16, 1002, 447 + i * 16);
          g.stroke();
        }
      },
      768,
    ).userData.destination = 13;
    for (const height of [4.11, 9.42]) b.box(panel, height, -45.3, 0.052, 0.061, 8.78, glow, "lit");
    b.box(x, 0.48, -20.7, 0.085, 0.94, 4.7, iron);
    const a = s < 0 ? left : 3.72;
    const c = s < 0 ? -0.19 : right;
    b.box((a + c) / 2, 0.74, -18.4, c - a, 0.046, 0.063, iron, "alloy");
    for (let n = a; n <= c; n += 1.14) b.rod(n, 0.37, -18.4, 0.036, 0.74, iron);
  }
  for (let i = -4; i <= 4; i++) {
    const x = center + i * 5.46,
      ht = 10 + (((i + 4) * 7) % 17);
    b.box(x, ht / 2, end - 3, 5.44, ht, 6, b.day ? 0x757581 : 0x253155);
    for (let y = 5.3; y < ht - 1; y += 2.42)
      for (let j = -1; j <= 1; j++)
        b.box(
          x + 1.54 * j,
          y,
          end + 0.044,
          1.272,
          1.43,
          0.067,
          Math.sin(j + i + y) > 0 ? 0xf4c891 : 0x354259,
          Math.sin(j + i + y) > 0 ? "lit" : "paint",
        );
    for (let j = -3; j <= 3; j++) {
      b.box(x + 0.75 * j, 1.48, end + 0.044, 0.703, 2.61, 0.11, 0x224555, "glass");
      b.box(x + 0.75 * j, 1.21, end + 0.04, 0.49, 1.93, 0.057, 0xffc07e, "lit");
    }
  }
  arch(center, end + 0.23, 13, title, b.day ? "SUNSET  SQUARE" : "STARLIGHT  SQUARE", 7.81);
  for (let i = -13; i <= 13; i++) {
    const x = center + 0.82 * i;
    b.box(x, 0.51, end + 0.114, 0.81, 1.07, 0.09, 0x264350);
    b.box(x, 1.1, end + 0.159, 0.81, 0.065, 0.13, amber, "lit");
    b.box(x, 1.82, end + 0.151, 0.68, 1.11, 0.092, i % 3 ? 0x4b3542 : 0x305363);
    for (const sign of [-1, 1]) b.box(x + sign * 0.15, 1.82, end + 0.22, 0.135, 0.65, 0.06, 0xe59d5d);
  }
  const z = wing.end - town.fountain;
  const shade = contactShadow(3.7, 0.74);
  shade.position.set(center, 0.027, z);
  b.root.add(shade);
  for (const [r, y, h, c] of [
    [2.13, 0.15, 0.3, 0x56555a],
    [2.17, 0.33, 0.09, 0xc4c0b1],
    [1.986, 0.38, 0.02, 0x196879],
    [0.54, 0.72, 0.67, 0x253e49],
  ] as const)
    b.box(center, y, z, 2 * r, h, 2 * r, c, "alloy", 0, 0, true);
  const sculpture = new T.Group();
  sculpture.position.set(center, 2.41, z);
  const gold = new T.MeshStandardMaterial({
    color: b.day ? 0xd58b34 : 0x799dc4,
    metalness: 0.5,
    roughness: 0.25,
    emissive: b.day ? 0x633318 : 0x194968,
  });
  for (let i = 0; i < 3; i++) {
    const ring = new T.Mesh(new T.TorusGeometry(1.12 + i * 0.136, 0.046, 8, 64), gold);
    ring.rotation.set(i * 0.88, i * 0.7, 0.36);
    sculpture.add(ring);
  }
  const sun = new T.Mesh(new T.IcosahedronGeometry(0.476, 1), new T.MeshBasicMaterial({ color: glow }));
  sculpture.add(sun);
  b.root.add(sculpture);
  b.glow(center, 2.41, z, 3.4, 3.4, glow, 0.67);
  // Parabolic water arcs and highlights moving with the stream.
  const water = new T.MeshBasicMaterial({ color: 0x89daed, transparent: true, opacity: 0.47 });
  const arc = new T.TubeGeometry(
    new T.CatmullRomCurve3(
      Array.from({ length: 15 }, (_, i) => {
        const q = i / 14;
        return new T.Vector3(0, 4.7 * q * (1 - q) + 0.15 * q, 1.86 - 1.35 * q);
      }),
    ),
    22,
    0.016,
    5,
    false,
  );
  const jets = new T.InstancedMesh(arc, water, 16);
  jets.position.set(center, 0.39, z);
  for (let i = 0; i < 16; i++) jets.setMatrixAt(i, new T.Matrix4().makeRotationY((i * Math.PI) / 8));
  b.root.add(jets);
  const streams = new T.InstancedMesh(
    new T.SphereGeometry(0.024, 5, 4),
    new T.MeshBasicMaterial({ color: 0x9bddea, transparent: true, opacity: 0.65 }),
    288,
  );
  streams.position.set(center, 0.39, z);
  streams.boundingSphere = new T.Sphere(new T.Vector3(), 2.6);
  b.root.add(streams);
  const matrix = new T.Matrix4();
  return (time: number) => {
    sculpture.rotation.y = time * 0.33;
    for (let j = 0; j < 288; j++) {
      const a = (Math.floor(j / 18) * Math.PI) / 8;
      const t = (time * 0.78 + j / 18) % 1;
      const rad = 1.86 - 1.35 * t;
      matrix.makeTranslation(rad * Math.sin(a), 4.7 * t * (1 - t) + 0.15 * t, rad * Math.cos(a));
      streams.setMatrixAt(j, matrix);
    }
    streams.instanceMatrix.needsUpdate = true;
  };
}
