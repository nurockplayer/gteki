// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import * as THREE from "three";
import { metroScale, railCentre, railHead } from "./ikebukuroMetroScale.ts";

// Only the display facts and representative island sizes from data/rail/metro-*.json.
// Local -X / +X are presentation slots. Neither the centreline nor the doors are surveyed.
const islands = {
  M25: {
    ja: "丸ノ内線", en: "Marunouchi Line", floor: "B2", length: 120, band: "#ed3442", steel: 0x5a6470,
    faces: [[1, "荻窪方面", "Ogikubo"], [2, "荻窪方面", "Ogikubo"]],
  },
  Y09: {
    ja: "有楽町線", en: "Yurakucho Line", floor: "B2", length: 210, band: "#c1a470", steel: 0x506860,
    faces: [[3, "新木場方面", "Shin-kiba"], [4, "和光市方面", "Wakoshi"]],
  },
  F09: {
    ja: "副都心線", en: "Fukutoshin Line", floor: "B4", length: 210, band: "#a35832", steel: 0x455164,
    faces: [[5, "渋谷方面", "Shibuya"], [6, "和光市方面", "Wakoshi"]],
  },
} as const;

type Code = keyof typeof islands;
const sides = [-1, 1] as const;
const bay = 15;
const baseHalf = 0.35;
const clearance = baseHalf + 0.28;

// Sweep a padded square against the plinths. After the first hit only the tangent
// remains, so one more sweep suffices even for a stride longer than the island.
function walker(end: number, posts: number[]) {
  const side = 3.4, stop = end - 0.48;
  return (x: number, z: number, dx: number, dz: number) => {
    x = THREE.MathUtils.clamp(x, -side, side);
    z = THREE.MathUtils.clamp(z, -stop, stop);
    for (const p of posts) {
      if (Math.abs(x) < clearance && z > p - clearance && z < p + clearance) {
        x = x < 0 ? -clearance : clearance;
      }
    }
    for (let pass = 0; pass < 2; pass++) {
      let t = 1, hitX: number | undefined, hitZ: number | undefined;
      const limit = (time: number, alongX: boolean, contact: number) => {
        if (time < 0 || time > t) return;
        if (time < t) hitX = hitZ = undefined;
        t = time;
        if (alongX) hitX = contact;
        else hitZ = contact;
      };
      if (dx) limit((Math.sign(dx) * side - x) / dx, true, Math.sign(dx) * side);
      if (dz) limit((Math.sign(dz) * stop - z) / dz, false, Math.sign(dz) * stop);
      for (const p of posts) {
        // A parallel stride on a boundary slides freely along that face.
        if (!dx && Math.abs(x) >= clearance) continue;
        if (!dz && (z <= p - clearance || z >= p + clearance)) continue;
        const nearX = -Math.sign(dx) * clearance, nearZ = p - Math.sign(dz) * clearance;
        const enterX = dx ? (nearX - x) / dx : -Infinity;
        const enterZ = dz ? (nearZ - z) / dz : -Infinity;
        const leaveX = dx ? (-nearX - x) / dx : Infinity;
        const leaveZ = dz ? (p + Math.sign(dz) * clearance - z) / dz : Infinity;
        if (Math.max(enterX, enterZ) >= Math.min(leaveX, leaveZ)) continue;
        if (enterX >= enterZ) limit(enterX, true, nearX);
        if (enterZ >= enterX) limit(enterZ, false, nearZ);
      }
      x = hitX ?? x + dx * t;
      z = hitZ ?? z + dz * t;
      if (t === 1) break;
      dx = hitX === undefined ? dx * (1 - t) : 0;
      dz = hitZ === undefined ? dz * (1 - t) : 0;
    }
    return { x, z };
  };
}

function paint(width: number, height: number, draw: (g: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext("2d")!);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return map;
}

type Panel = readonly [x: number, y: number, w: number, h: number];
const direction = [[8, 8, 1120, 304], [8, 328, 1120, 304]] as const;
const station = [8, 648, 1456, 368] as const;
const pillar = [1496, 8, 320, 960] as const;

function signSheet(code: Code) {
  const line = islands[code];
  const paper = "#fffdf3", dark = "#101e29", sub = "#d2e2e9";
  const onBand = code === "Y09" ? dark : "#ffffff";
  return paint(1832, 1024, g => {
    const rect = (x: number, y: number, w: number, h: number, color: string) => {
      g.fillStyle = color;
      g.fillRect(x, y, w, h);
    };
    const type = (text: string, x: number, y: number, w: number, size: number, color: string) => {
      g.fillStyle = color;
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.font = `700 ${size}px "Hiragino Sans","Noto Sans JP","Yu Gothic",sans-serif`;
      g.fillText(text, x, y, w);
    };
    rect(0, 0, 1832, 1024, dark);
    line.faces.forEach(([number, ja, en], i) => {
      const [x, y, w, h] = direction[i]!;
      rect(x, y, w, 14, line.band);
      rect(x, y, 235, h, line.band);
      type(String(number), x + 117, y + 127, 205, 221, onBand);
      type("番線  TRACK", x + 117, y + 263, 201, 35, onBand);
      type(line.ja + "   " + line.en, x + 568, y + 56, 588, 44, sub);
      type(ja, x + 568, y + 152, 595, 109, paper);
      type("for " + en, x + 568, y + 251, 592, 66, paper);
      rect(x + 891, y + 37, 3, 238, "#596975");
      type(code, x + 1005, y + 97, 186, 77, paper);
      rect(x + 919, y + 158, 174, 115, paper);
      type(line.floor, x + 1005, y + 220, 160, 91, dark);
    });
    const [x, y, w, h] = station;
    rect(x, y, w, h, paper);
    rect(x, y, w, 41, line.band);
    rect(x, y, 310, h, line.band);
    type(code, x + 155, y + 119, 274, 125, onBand);
    type(line.floor, x + 155, y + 267, 251, 105, onBand);
    type("池 袋", x + 590, y + 151, 484, 176, dark);
    type("Ikebukuro", x + 590, y + 287, 470, 83, dark);
    rect(x + 865, y + 89, 4, 219, "#b1b7b8");
    type(line.ja, x + 1162, y + 151, 533, 113, dark);
    type(line.en, x + 1162, y + 273, 525, 66, dark);
    const [px, py, pw, ph] = pillar;
    rect(px, py, pw, ph, paper);
    rect(px, py, pw, 190, line.band);
    type(code, px + 160, py + 106, 290, 130, onBand);
    type("池", px + 160, py + 326, 266, 226, dark);
    type("袋", px + 160, py + 566, 266, 226, dark);
    type("Ikebukuro", px + 160, py + 741, 296, 61, dark);
    rect(px, py + 803, pw, 157, dark);
    type(line.floor, px + 160, py + 891, 252, 129, paper);
  });
}

// Bake light pools, joints and contact into one repeating bay. No shadow pass,
// per-fixture lights or individual meshes for the studs on the edge tiles.
function pool(g: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, tint: string) {
  g.save();
  g.translate(x, y);
  g.scale(rx, ry);
  const fade = g.createRadialGradient(0, 0, 0, 0, 0, 1);
  fade.addColorStop(0, tint);
  fade.addColorStop(1, tint.slice(0, 7) + "00");
  g.fillStyle = fade;
  g.fillRect(-1, -1, 2, 2);
  g.restore();
}

function paving(code: Code) {
  return paint(1024, 1920, g => {
    const tones = code === "F09" ? ["#a19e99", "#a6a3a0", "#aba69f", "#a8a299"]
      : ["#bcb8ae", "#b6b1a7", "#b8b6b0", "#bdbbb3"];
    g.fillStyle = "#676866";
    g.fillRect(0, 0, 1024, 1920);
    let seed = 74;
    const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    for (let u = 0; u < 16; u++) {
      for (let v = 0; v < 30; v++) {
        g.fillStyle = "#d4d2c9";
        g.fillRect(64 * u, 64 * v, 63, 63);
        g.fillStyle = tones[Math.floor(random() * 4)]!;
        g.fillRect(64 * u + 1, 64 * v + 1, 62, 62);
      }
    }
    for (let i = 0; i < 12500; i++) {
      g.fillStyle = i % 2 ? "#34373938" : "#fffff966";
      g.fillRect(random() * 1024, random() * 1920, 1 + random() * 2, 1.5);
    }
    // The lamp reflections pick up a little of each ceiling's own tone.
    const warm = { M25: "#fff8e695", Y09: "#ffe7b095", F09: "#ffd8a88c" }[code];
    for (const s of sides) {
      const x = 512 + 225 * s;
      for (const y of [320, 960, 1600]) {
        pool(g, x, y, 285, 318, warm);
        pool(g, x + 4 * s, y, 42, 240, "#fffef960");
        pool(g, 512 + 386 * s, y, 100, 300, "#c4ecff76");
      }
      pool(g, 512 + s * 50, 960, 188, 170, "#232b3970");
      const shadow = g.createLinearGradient(512 + s * 350, 0, 512 + s * 490, 0);
      shadow.addColorStop(0, "transparent");
      shadow.addColorStop(1, "#0b182bcb");
      g.fillStyle = shadow;
      g.fillRect(s < 0 ? 0 : 862, 0, 162, 1920);
    }
    pool(g, 512, 960, 114, 114, "#111b28ee");
  });
}

function wallTiles() {
  return paint(1536, 512, g => {
    g.fillStyle = "#41505d";
    g.fillRect(0, 0, 1536, 512);
    for (let u = 0; u < 24; u++) {
      for (let v = 0; v < 16; v++) {
        g.fillStyle = v >= 10 ? "#495767" : (u + v) % 3 ? "#82929a" : "#809199";
        g.fillRect(u * 64, v * 32, 62, 30);
        g.fillStyle = "#e2efff44";
        g.fillRect(u * 64, v * 32, 62, 1);
      }
    }
    for (const x of [256, 768, 1280]) pool(g, x, 130, 242, 210, "#e0f5ffb8");
    const shade = g.createLinearGradient(0, 0, 0, 512);
    shade.addColorStop(0, "#0c1321df");
    shade.addColorStop(0.29, "transparent");
    shade.addColorStop(0.56, "#1019282a");
    shade.addColorStop(1, "#0a111bf0");
    g.fillStyle = shade;
    g.fillRect(0, 0, 1536, 512);
  });
}

function warningTiles() {
  return paint(256, 256, g => {
    g.fillStyle = "#ac6913";
    g.fillRect(0, 0, 256, 256);
    g.fillStyle = "#ffe389";
    g.fillRect(2, 2, 252, 252);
    g.fillStyle = "#ffc22f";
    g.fillRect(5, 5, 249, 248);
    for (let u = 16; u < 256; u += 32) {
      for (let v = 16; v < 256; v += 32) {
        pool(g, u + 1, v + 4, 14, 12, "#8b4307e8");
        const cap = g.createLinearGradient(u - 4, v - 9, u + 4, v + 9);
        cap.addColorStop(0, "#fff6a1");
        cap.addColorStop(0.52, "#ffcf33");
        cap.addColorStop(1, "#c78414");
        g.fillStyle = cap;
        g.beginPath();
        g.arc(u, v, 8, 0, Math.PI * 2);
        g.fill();
      }
    }
  });
}

// Store only transforms and linear colours for repeated solids, grouped by finish.
function batch(root: THREE.Group, name: string, material: THREE.Material, pipe = false) {
  const items: { matrix: THREE.Matrix4; color: THREE.Color }[] = [];
  const put = (x: number, y: number, z: number, w: number, h: number, d: number, color: THREE.ColorRepresentation, tilt = 0) => {
    const matrix = pipe ? new THREE.Matrix4().makeRotationX(Math.PI / 2) : new THREE.Matrix4().makeRotationZ(tilt);
    matrix.scale(new THREE.Vector3(w, h, d)).setPosition(x, y, z);
    items.push({ matrix, color: new THREE.Color(color) });
  };
  const finish = () => {
    const shape = pipe ? new THREE.CylinderGeometry(1, 1, 1, 10, 1, true) : new THREE.BoxGeometry();
    const mesh = new THREE.InstancedMesh(shape, material, items.length);
    mesh.name = name;
    items.forEach(({ matrix, color }, i) => {
      mesh.setMatrixAt(i, matrix);
      mesh.setColorAt(i, color);
    });
    root.add(mesh);
  };
  return { put, finish };
}

// All writing shares one front-facing, unlit atlas. A separate quad on each
// side of a suspended board reverses its local right vector, never its lettering.
function lettering(root: THREE.Group, map: THREE.CanvasTexture) {
  const positions: number[] = [], uv: number[] = [], indices: number[] = [];
  const put = (panel: Panel, x: number, y: number, z: number, w: number, h: number, nx: number, nz: number) => {
    const [u, v, width, height] = panel;
    const start = positions.length / 3;
    for (const sy of sides) {
      for (const sx of sides) {
        positions.push(x + sx * nz * w / 2, y + sy * h / 2, z - sx * nx * w / 2);
        uv.push((u + (sx > 0 ? width : 0)) / map.image.width, 1 - (v + (sy < 0 ? height : 0)) / map.image.height);
      }
    }
    indices.push(start, start + 1, start + 2, start + 2, start + 1, start + 3);
  };
  const finish = () => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    geometry.setIndex(indices);
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ map, toneMapped: false }));
    mesh.name = "metro-lettering";
    root.add(mesh);
  };
  return { put, finish };
}

// Half a ceiling section, from the centreline out to the springing at x = 2.54.
// Tones are baked reflected light, so the ceiling needs no extra lamps or passes.
type Section = { x: number; y: number; color: THREE.Color }[];

function section(points: readonly (readonly [x: number, y: number])[], stops: readonly number[]): Section {
  return points.map(([x, y], i) => {
    const t = i / (points.length - 1) * (stops.length - 1), k = Math.min(Math.floor(t), stops.length - 2);
    return { x, y, color: new THREE.Color(stops[k]!).lerp(new THREE.Color(stops[k + 1]!), t - k) };
  });
}

// Every surface is a mirrored strip between two sections: a sweep when z differs,
// a rib face when only the section differs. All of them share one draw.
function canopy(root: THREE.Group) {
  const positions: number[] = [], colors: number[] = [], indices: number[] = [];
  const strip = (a: Section, za: number, b: Section, zb: number, shadeA = 1, shadeB = shadeA) => {
    for (const s of sides) {
      for (let i = 1; i < a.length; i++) {
        const start = positions.length / 3;
        for (const [p, z, shade] of [
          [a[i - 1]!, za, shadeA], [a[i]!, za, shadeA], [b[i - 1]!, zb, shadeB], [b[i]!, zb, shadeB],
        ] as const) {
          positions.push(s * p.x, p.y, z);
          colors.push(p.color.r * shade, p.color.g * shade, p.color.b * shade);
        }
        indices.push(start, start + 1, start + 2, start + 2, start + 1, start + 3);
      }
    }
  };
  const finish = () => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    geometry.setIndex(indices);
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
      vertexColors: true, toneMapped: false, side: THREE.DoubleSide,
    }));
    mesh.name = "metro-canopy";
    root.add(mesh);
  };
  return { strip, finish };
}

type Strip = ReturnType<typeof canopy>["strip"];
type Rib = { z: number; half: number };

// Glazed portal frames: twin rounded bays either side of a keel that lands on the pillars.
function ceramicArcade(strip: Strip, ribs: Rib[], end: number) {
  const inner = [[0, 3.34], [0.3, 3.34], [0.36, 3.46], [0.5, 3.58], [0.72, 3.65], [1.1, 3.68],
    [1.75, 3.68], [2.08, 3.64], [2.28, 3.54], [2.38, 3.38], [2.42, 3.13]] as const;
  const outer = [[0, 3.46], [0.2, 3.46], [0.24, 3.6], [0.38, 3.74], [0.62, 3.83], [1.05, 3.87],
    [1.8, 3.87], [2.2, 3.82], [2.42, 3.7], [2.5, 3.5], [2.52, 3.13]] as const;
  const edge = inner.map(([x, y], i) => [x + (outer[i]![0] - x) * 0.26, y + (outer[i]![1] - y) * 0.26] as const);
  const shell = section(outer, [0x99988f, 0xbbb8ad, 0xcbc6b8, 0xe6dcc4, 0xbdb8ab]);
  const root = section(outer, [0x9a988f, 0xaaa79d, 0xc2baa8]);
  const face = section(edge, [0xe7e4d9, 0xf1ede1, 0xf6efdd]);
  const glazeOuter = section(edge, [0xfffdf4, 0xfffdf4]);
  const glazeInner = section(inner, [0xf4f1e6, 0xfff8e6]);
  const under = section(inner, [0xc4c1b7, 0xcecabe, 0xdbd3c1]);
  let from = -end;
  for (const { z, half } of [...ribs, { z: end, half: 0 }]) {
    const to = z - half, span = to - from;
    if (span > 3) {
      // Three broad tiles with two quiet joints. Fine grout would only shimmer.
      const a = from + span / 3, b = to - span / 3, gap = 0.012;
      strip(shell, from, shell, a - gap, 0.7, 1);
      strip(shell, a - gap, shell, a + gap, 0.62);
      strip(shell, a + gap, shell, b - gap, 1.04);
      strip(shell, b - gap, shell, b + gap, 0.62);
      strip(shell, b + gap, shell, to, 1, 0.7);
    } else {
      const middle = (from + to) / 2;
      strip(shell, from, shell, middle, 0.7, 0.95);
      strip(shell, middle, shell, to, 0.95, 0.7);
    }
    from = z + half;
    if (!half) continue;
    for (const s of sides) {
      strip(root, z + s * half, face, z + s * half);
      strip(glazeOuter, z + s * half, glazeInner, z + s * (half - 0.05));
    }
    strip(under, z - half + 0.05, under, z + half - 0.05);
  }
}

// Long champagne blades step down towards the aisles. Each hides the glow above the next.
function louveredCoves(strip: Strip, posts: number[], end: number) {
  const louvres: Section = [];
  const add = (x: number, y: number, color: number) => louvres.push({ x, y, color: new THREE.Color(color) });
  add(0, 3.88, 0xb0935f);
  for (const [x, drop] of [[0.4, 3.62], [0.86, 3.53], [1.34, 3.44], [2.06, 3.3], [2.4, 3.12]] as const) {
    add(x, 3.88, 0xffe8ba);
    add(x + 0.035, 3.88 + (drop - 3.88) * 0.6, 0xd2b075);
    add(x + 0.1, drop, 0x8b6c40);
    add(x + 0.14, drop, 0xe8cc97);
    add(x + 0.14, 3.86, 0x4c3e2b);
  }
  const shade = (z: number) => posts.includes(z) ? 0.68 : z % 5 ? 1 : 0.86;
  for (let z = -end; z < end; z += 2.5) strip(louvres, z, louvres, z + 2.5, shade(z), shade(z + 2.5));
}

// A faceted barrel. Panels stop short of each rib so a warm reveal outlines the arch.
function ribbedVault(strip: Strip, ribs: Rib[], end: number) {
  const arc = (width: number, rise: number) => Array.from({ length: 8 }, (_, i) => {
    const a = i / 7 * Math.PI / 2;
    return [width * Math.sin(a), 3.13 + rise * Math.cos(a)] as const;
  });
  const outer = arc(2.5, 0.83), middle = arc(2.46, 0.79), inner = arc(2.38, 0.69);
  const glow = section(outer, [0xf3bd7e, 0xffd49a, 0xffe9c4]);
  const spill = section(middle, [0xb77f4d, 0xd79c62, 0xf3c48d]);
  const panel = section(middle, [0x414c5d, 0x505967, 0x7d7470, 0xd3a377]);
  const root = section(outer, [0xc6986a, 0xdcaf80, 0xf0c99c]);
  const face = section(inner, [0x8f8b87, 0xa59b8f, 0xcab49a]);
  const under = section(inner, [0x77797d, 0x928d87, 0xbcaa95]);
  let from = -end;
  for (const { z, half } of [...ribs, { z: end, half: 0 }]) {
    const to = z - half;
    strip(glow, from, spill, from + 0.1);
    strip(panel, from + 0.1, panel, from + 0.65, 1.3, 0.92);
    strip(panel, from + 0.65, panel, to - 0.65, 0.92);
    strip(panel, to - 0.65, panel, to - 0.1, 0.92, 1.3);
    strip(spill, to - 0.1, glow, to);
    from = z + half;
    if (!half) continue;
    for (const s of sides) strip(root, z + s * half, face, z + s * half);
    strip(under, z - half, under, z + half);
  }
}

// Heights where hangers meet each ceiling, and the pillar head that belongs to it.
const heads = {
  M25: { lamp: 3.7, board: 3.7, pillar: 3.654, cap: 3.3, head: 0xe9e6da, housing: 0x9da5a5 },
  Y09: { lamp: 3.885, board: 3.4415, pillar: 3.654, cap: 3.475, head: 0x9b8054, housing: 0xa58d62 },
  F09: { lamp: 3.62, board: 3.8, pillar: 3.86, cap: 3.475, head: 0x455164, housing: 0x687482 },
} as const;

/** Standalone local space, y up, deck at 0, look along -Z from (0, 1.58, 0). */
export function buildMetroIsland(code: Code) {
  const line = islands[code], length = line.length, end = length / 2;
  const { first, cars, pitch, doors } = metroScale[code], rail = railCentre(code);
  // Tokyo Metro feeds the Marunouchi Line at 600 V DC from a third rail, not from overhead:
  // https://www.tokyometro.jp/corporate/business/procurement/pdf/overview_rolling_stock_fleet_jp.pdf
  // https://www.tokyometro.jp/corporate/newsletter/metroNews20200601_l78.pdf
  const thirdRail = code === "M25";
  const root = new THREE.Group();
  root.name = "ikebukuro-metro-" + code;
  const posts: number[] = [];
  const frame = 0x25323e, nickel = 0xb6c3c9, shadow = 0x172431, porcelain = 0xe2e0d6;
  const solids = batch(root, "metro-structure", new THREE.MeshStandardMaterial({ roughness: 0.83 }));
  const trim = batch(root, "metro-metal", new THREE.MeshStandardMaterial({ roughness: 0.34, metalness: 0.32 }));
  const conduits = batch(root, "metro-conduits", new THREE.MeshStandardMaterial({ roughness: 0.42, metalness: 0.26 }), true);
  const emitters = batch(root, "metro-diffusers", new THREE.MeshBasicMaterial({ toneMapped: false }));
  const glass = batch(root, "metro-door-glass", new THREE.MeshBasicMaterial({
    color: 0x9bd9ed, transparent: true, opacity: 0.21, depthWrite: false,
  }));
  const print = lettering(root, signSheet(code));
  const ceiling = canopy(root), head = heads[code];
  const box = solids.put, metal = trim.put, lit = emitters.put;
  const surface = (name: string, map: THREE.CanvasTexture, w: number, h: number, u: number, v: number,
    xs: readonly number[], y: number, vertical = false) => {
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.repeat.set(u, v);
    const plane = new THREE.PlaneGeometry(w, h);
    const material = new THREE.MeshStandardMaterial({ map, roughness: vertical ? 0.74 : 0.55 });
    for (const x of xs) {
      const face = new THREE.Mesh(plane, material);
      face.name = name;
      face.position.set(x, y, 0);
      if (vertical) face.rotation.y = -Math.sign(x) * Math.PI / 2;
      else face.rotation.x = -Math.PI / 2;
      root.add(face);
    }
  };
  // M25 and Y09 open at the doors of their own trains and nowhere else. F09 keeps the even
  // row of a ten-car platform, which its eight cars share with longer through trains. This
  // describes the model, not which gates open at the real station. The enamel between two
  // openings, or out to a closed end panel, never runs more than 3.9 m without a post.
  const openings = code === "F09"
    ? Array.from({ length: length / 5 - 1 }, (_, i) => 5 * (i + 1) - end)
    : Array.from({ length: cars }, (_, i) => doors.map(d => first - pitch * (cars - 1 - i) + d)).flat();
  const edges = [1.1 - end, ...openings.flatMap(z => [z - 1.1, z + 1.1]), end - 1.1];
  const pockets: { z: number; w: number }[] = [];
  for (let i = 0; i < edges.length; i += 2) {
    const from = edges[i]!, run = edges[i + 1]! - from, count = Math.ceil(run / 3.95), w = run / count;
    for (let j = 0; j < count; j++) pockets.push({ z: from + w * (j + 0.5), w });
  }

  box(0, -0.53, 0, 8, 1.05, length, 0x494e54);
  surface("metro-deck", paving(code), 8, length, 1, length / bay, [0], 0);
  surface("metro-tactile", warningTiles(), 0.44, length, 1, Math.round(length / 0.44), [-3.04, 3.04], 0.032);
  surface("metro-tiled-wall", wallTiles(), length, 5, length / bay, 1, [-7.6, 7.6], 1.5, true);
  box(0, 4.08, 0, 15.4, 0.18, length, code === "F09" ? 0x424955 : 0x61666a);

  for (const s of sides) {
    // Blank end walls close the model. No continuation or inferred access.
    box(0, 1.5, s * (end - 0.045), 15.3, 5, 0.09, 0x354251);
    box(0, 1.6, s * (end - 0.102), 8, 3.2, 0.025, 0x939ca0);
    box(0, 1.6, s * (end - 0.13), 8, 0.26, 0.044, line.band);
    metal(0, 1.6, s * (end - 0.182), 3.86, 1.03, 0.08, frame);
    print.put(station, 0, 1.6, s * (end - 0.226), 3.76, 0.95, 0, -s);

    // Raised tactile paving, white border, expansion joint and edge apron.
    box(s * 3.04, 0.015, 0, 0.444, 0.03, length, 0xe8a01f);
    box(s * 2.763, 0.012, 0, 0.054, 0.024, length, 0xffc42a);
    box(s * 3.382, 0.009, 0, 0.15, 0.018, length, 0xf4f1e7);
    box(s * 3.73, 0.012, 0, 0.534, 0.024, length, frame);
    metal(s * 3.535, 0.028, 0, 0.078, 0.012, length, nickel);
    box(s * 2.61, 0.002, 0, 0.027, 0.004, length, 0x5f6264);

    // Recessed track and the running surface visible through the glazed leaves.
    box(s * 5.8, -1.01, 0, 3.6, 0.18, length, 0x2c313b);
    for (let z = -end + 0.375; z < end; z += 0.75) {
      box(s * 5.8, -0.85, z, 2.64, 0.142, 0.232, 0x676260);
    }
    for (const sign of sides) {
      const x = s * 5.8 + sign * rail;
      box(x, -0.762, 0, 0.183, 0.04, length, 0x493e3a);
      box(x, -0.687, 0, 0.065, 0.119, length, 0x865d49);
      metal(x, -0.61, 0, railHead, 0.046, length, 0xd5d9d8);
      metal(x - s * 0.043, -0.59, 0, 0.014, 0.013, length, 0xf5eee4);
    }
    if (thirdRail) {
      // An illustrative conductor rail: its side, offset, height and guard are not surveyed.
      // It stands past the running rail on the tunnel side, clear of the bogies and below the
      // body, on insulators over every fourth sleeper. Boards guard it from above and behind.
      metal(s * 7.08, -0.59, 0, 0.075, 0.14, length, 0x8f8984);
      box(s * 7.095, -0.425, 0, 0.25, 0.03, length, 0xc8bb98);
      box(s * 7.205, -0.68, 0, 0.03, 0.48, length, 0xc8bb98);
      for (let z = -end + 0.375; z < end; z += 3) box(s * 7.08, -0.7195, z, 0.08, 0.119, 0.16, porcelain);
    }
    box(s * 7.53, 1.83, 0, 0.16, 0.248, length, line.band);
    metal(s * 7.5, 1.65, 0, 0.21, 0.048, length, nickel);
    box(s * 7.475, 0.05, 0, 0.25, 0.42, length, frame);
    for (const y of [0.44, 0.55, 0.64]) conduits.put(s * 7.47, y, 0, 0.04, length, 0.04, 0x283643);
    for (let z = -end + bay; z < end; z += bay) {
      metal(s * 7.37, 1.86, z, 0.18, 1.17, 4.4, shadow);
      print.put(station, s * 7.274, 1.86, z, 4.25, 1.075, -s, 0);
    }

    // Close the central ceiling against the exposed services over the tracks.
    // The champagne section ends in its own outer blade.
    if (code !== "Y09") {
      box(s * 2.535, 3.5425, 0, 0.02, 0.885, length, code === "M25" ? 0xc9c6bb : 0x4d5868);
      metal(s * 2.44, 3.13, 0, 0.2, 0.06, length, code === "M25" ? 0xe9e6da : 0x7c6a5c);
      if (code === "M25") box(s * 2.337, 3.13, 0, 0.008, 0.028, length, line.band);
      else lit(s * 2.337, 3.13, 0, 0.008, 0.024, length, 0xffc98c);
    }
    box(s * 3.32, 3.75, 0, 0.42, 0.19, length, frame);
    metal(s * 3.32, 3.648, 0, 0.49, 0.028, length, 0x8595a3);
    for (const [x, y, r, color] of [
      [2.64, 3.72, 0.092, 0xc1cdcf], [2.87, 3.69, 0.07, 0xb87550],
      [3.81, 3.72, 0.12, 0x899ba5], [4.22, 3.74, 0.084, nickel], [4.46, 3.74, 0.07, 0x827065],
      [6.84, 3.63, 0.165, 0x687d89], [7.22, 3.55, 0.091, 0x8e9ba3],
    ] as const) conduits.put(s * x, y, 0, r, length, r, color);

    const face = direction[s < 0 ? 0 : 1];
    for (const { z, w } of pockets) {
      // Enamel door pocket, kick plate, dark reveal and brushed lid.
      box(s * 3.81, 0.643, z, 0.25, 1.22, w, porcelain);
      box(s * 3.67, 0.141, z, 0.043, 0.21, w, 0x53616d);
      metal(s * 3.673, 0.27, z, 0.032, 0.037, w, nickel);
      box(s * 3.676, 1.07, z, 0.027, 0.112, w, line.band);
      metal(s * 3.81, 1.25, z, 0.32, 0.073, w + 0.04, nickel);
      box(s * 3.67, 1.187, z, 0.05, 0.041, w + 0.01, frame);
      lit(s * 3.64, 1.187, z + w / 2 - 0.24, 0.02, 0.025, 0.24, 0xffbb5c);
      print.put(face, s * 3.678, 0.652, z, 1.94, 0.526, -s, 0);
      for (const d of sides) {
        metal(s * 3.803, 0.65, z + d * (w / 2 - 0.023), 0.295, 1.213, 0.064, 0x82919b);
      }
    }
    for (let z = -end + 2.5; z < end; z += 5) {
      // The two narrow fluorescent rows share one luminous batch. Their light
      // is also picked up by the two bands of warm and cool floor reflections.
      metal(s * 1.76, 3.27, z, 0.348, 0.125, 4.69, head.housing);
      box(s * 1.76, 3.199, z, 0.311, 0.035, 4.62, shadow);
      for (const d of sides) lit(s * 1.76 + d * 0.074, 3.166, z, 0.116, 0.041, 4.49, 0xfff5d8);
      metal(s * 3.48, 3.306, z, 0.208, 0.125, 4.77, line.steel);
      lit(s * 3.48, 3.225, z, 0.162, 0.058, 4.65, 0xd8efff);
      box(s * 7.27, 3.36, z, 0.41, 0.14, 3.38, frame);
      lit(s * 7.29, 3.267, z, 0.26, 0.065, 3.25, 0xcceeff);
    }
    for (const z of openings) {
      glass.put(s * 3.82, 0.68, z, 0.045, 0.977, 2.2, 0xffffff);
      metal(s * 3.82, 0.127, z, 0.099, 0.178, 2.2, 0x88939b);
      metal(s * 3.82, 1.153, z, 0.125, 0.073, 2.2, nickel);
      box(s * 3.82, 0.942, z, 0.057, 0.066, 2.2, line.band);
      box(s * 3.82, 0.647, z, 0.111, 1.118, 0.082, frame);
      metal(s * 3.757, 0.647, z, 0.018, 1.092, 0.02, nickel);
    }
    for (let z = -end + 7.5; z < end; z += 5) metal(s * 7.387, 1.83, z, 0.211, 3.02, 0.123, line.steel);
    for (const d of sides) box(s * 3.81, 0.64, (end - 0.55) * d, 0.25, 1.22, 1.1, line.steel);
  }

  for (let z = -end + 5; z < end; z += 5) {
    // Web, flanges and service saddles behind the lamp housings.
    // They stop at the canopy, whose hidden centre and top flange are omitted.
    for (const s of sides) {
      box(s * 5.065, 3.757, z, 5.07, 0.47, 0.13, line.steel);
      metal(s * 5.065, 3.52, z, 5.07, 0.063, 0.265, 0x83919b);
      for (const [x, top] of [[1.76, head.lamp], [3.48, 3.5145]] as const) {
        metal(x * s, (3.3015 + top) / 2, z, 0.072, top - 3.3015, 0.074, nickel);
        metal(x * s, 3.294, z, 0.148, 0.063, 0.41, frame);
      }
      if (thirdRail) continue;
      box(5.8 * s, 3.35, z, 0.085, 0.36, 0.092, 0x485663);
      metal(5.8 * s, 3.18, z, 0.79, 0.071, 0.135, 0x788996);
    }
  }
  if (!thirdRail) for (const s of sides) {
    for (const x of [5.54, 6.06]) conduits.put(s * x, 3.255, 0, 0.038, length, 0.038, 0xa88e76);
  }

  for (let z = -end + bay / 2; z < end; z += bay) {
    posts.push(z);
    box(0, 1.76, z, 0.604, 3.52, 0.604, porcelain);
    metal(0, 0.072, z, 2 * baseHalf, 0.144, 2 * baseHalf, frame);
    metal(0, 0.312, z, 0.645, 0.347, 0.645, 0x77838b);
    metal(0, 0.501, z, 0.65, 0.034, 0.65, nickel);
    box(0, 2.5, z, 0.618, 0.194, 0.618, line.band);
    metal(0, 2.641, z, 0.635, 0.047, 0.635, nickel);
    box(0, (2.664 + head.pillar) / 2, z, 0.645, head.pillar - 2.664, 0.645, head.head);
    metal(0, head.cap, z, 0.864, 0.103, 0.864, code === "Y09" ? 0xcdb27c : nickel);
    if (code === "Y09") {
      box(0, 3.603, z, 8, 0.227, 0.2, head.head);
      metal(0, 3.465, z, 8, 0.065, 0.32, 0x65543a);
    } else if (code === "M25") {
      for (const y of [2.86, 3.06]) box(0, y, z, 0.653, 0.014, 0.653, 0xa19e94);
    }
    for (const s of sides) {
      if (code !== "Y09") {
        box(s * 3.265, 3.603, z, 1.47, 0.227, 0.2, line.steel);
        metal(s * 3.265, 3.465, z, 1.47, 0.065, 0.32, frame);
      }
      // Brackets start above the sign heads and end inside their beam or rib.
      if (code === "Y09") metal(s * 0.52, 3.305, z, 0.494, 0.09, 0.143, 0xb99c66, s * 0.627);
      if (code === "F09") metal(s * 0.76, 3.46, z, 1.022, 0.09, 0.143, 0x8d8780, s * 0.534);
      metal(s * 0.305, 1.536, z, 0.026, 2.055, 0.629, 0xacb8bd);
      print.put(pillar, 0, 1.523, z + s * 0.307, 0.51, 1.53, 0, s);
      print.put(pillar, s * 0.323, 1.523, z, 0.51, 1.53, s, 0);
      // Two-sided light boxes. A passenger in either aisle sees the same
      // number on the same physical side when turning around.
      const x = 1.964 * s;
      for (const d of sides) {
        const top = d === s ? 3.4415 : head.board;
        metal(x + d * 1.202, (3.0025 + top) / 2, z, 0.044, top - 3.0025, 0.055, nickel);
      }
      metal(x, 2.574, z, 3.192, 0.928, 0.13, frame);
      metal(x, 3.048, z, 3.203, 0.038, 0.142, nickel);
      lit(x, 2.106, z, 3.05, 0.013, 0.05, 0xffefcd);
      for (const d of sides) {
        print.put(direction[s < 0 ? 0 : 1], x, 2.574, z + d * 0.07, 3.12, 0.847, 0, d);
      }
    }
  }

  if (code === "Y09") louveredCoves(ceiling.strip, posts, end);
  else {
    const [slim, broad] = code === "M25" ? [0.2, 0.36] : [0.13, 0.34];
    const ribs = posts.map(z => ({ z, half: broad }));
    for (let z = -end + 5; z < end; z += 5) ribs.push({ z, half: slim });
    ribs.sort((a, b) => a.z - b.z);
    (code === "M25" ? ceramicArcade : ribbedVault)(ceiling.strip, ribs, end);
  }

  for (const part of [solids, trim, conduits, emitters, ceiling, glass, print]) part.finish();
  const meshes = root.children as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial | THREE.MeshStandardMaterial>[];
  const geometry = new Set(meshes.map(m => m.geometry));
  const materials = new Set(meshes.map(m => m.material));
  const instances = new Set<THREE.InstancedMesh>();
  for (const mesh of meshes) if (mesh instanceof THREE.InstancedMesh) instances.add(mesh);
  return {
    root,
    spawn: { x: 0, z: 0 },
    move: walker(end, posts),
    dispose() {
      root.removeFromParent();
      root.clear();
      for (const mesh of instances) mesh.dispose();
      for (const shape of geometry) shape.dispose();
      for (const material of materials) {
        material.map?.dispose();
        material.dispose();
      }
      instances.clear();
      geometry.clear();
      materials.clear();
    },
  };
}
