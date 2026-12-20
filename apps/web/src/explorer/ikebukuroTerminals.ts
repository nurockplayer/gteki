// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import * as THREE from "three";

// Local 1F study only. No station transforms, public approaches, graph or ticket simulation.
// See stations/ikebukuro/data/rail/{tobu,seibu}.json and the corresponding *-plan.md.
// X increases with platform number. Tracks are 4 m presentation gaps and run towards -Z.
type Code = "TJ01" | "SI01";
type Deck = { center: number; width: number; faces: (number | null)[] };
const layouts: Record<Code, { decks: Deck[]; tracks: number[]; half: number; ja: string; en: string }> = {
  TJ01: {
    half: 16, ja: "東武東上線", en: "Tobu Tojo Line",
    tracks: [-14, -2, 10], // 1, 2/3, 4/5. Tobu widths are per face.
    decks: [
      { center: -8, width: 8, faces: [1, 2] },
      { center: 4, width: 8, faces: [3, 4] },
      { center: 14, width: 4, faces: [5] },
    ],
  },
  SI01: {
    half: 25, ja: "西武池袋線", en: "Seibu Ikebukuro Line",
    tracks: [-18, -6, 6, 18], // 1/2, 3/4, 5/6, 7/Laview (last pairing inferred in the plan).
    decks: [
      { center: -22.5, width: 5, faces: [1] },
      { center: -12, width: 8, faces: [2, 3] },
      { center: 0, width: 8, faces: [4, 5] },
      { center: 12, width: 8, faces: [6, 7] },
      { center: 22.5, width: 5, faces: [null] },
    ],
  },
};
const sides = [-1, 1] as const;
const hall = 12, depth = 200, ticketLine = -5.5, margin = 0.55;

type Block = { left: number; right: number; back: number; front: number };

// Intersect the entire stride with expanded footprints, then sweep its tangent.
// An open interval allows walking away from contact or along the head railing.
function movement(blocks: Block[]) {
  return (x: number, z: number, dx: number, dz: number) => {
    for (let pass = 0; pass < 2; pass++) {
      let fraction = 1;
      let stopX: number | undefined, stopZ: number | undefined;
      for (const b of blocks) {
        if (dx === 0 && (x <= b.left || x >= b.right)) continue;
        if (dz === 0 && (z <= b.back || z >= b.front)) continue;
        const nearX = dx > 0 ? b.left : b.right, farX = dx > 0 ? b.right : b.left;
        const nearZ = dz > 0 ? b.back : b.front, farZ = dz > 0 ? b.front : b.back;
        const tx = dx ? (nearX - x) / dx : -Infinity;
        const tz = dz ? (nearZ - z) / dz : -Infinity;
        const enter = Math.max(tx, tz);
        const exit = Math.min(dx ? (farX - x) / dx : Infinity, dz ? (farZ - z) / dz : Infinity);
        if (enter < 0 || enter >= exit || enter > fraction) continue;
        if (enter < fraction) stopX = stopZ = undefined;
        fraction = enter;
        if (tx === enter) stopX = nearX;
        if (tz === enter) stopZ = nearZ;
      }
      x = stopX ?? x + dx * fraction;
      z = stopZ ?? z + dz * fraction;
      if (fraction === 1) break;
      dx = stopX === undefined ? dx * (1 - fraction) : 0;
      dz = stopZ === undefined ? dz * (1 - fraction) : 0;
    }
    return { x, z };
  };
}

type Brush = CanvasRenderingContext2D;
function paint(w: number, h: number, draw: (g: Brush) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext("2d")!);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 4;
  return map;
}

function glow(g: Brush, x: number, y: number, radius: number, color: string) {
  const gradient = g.createRadialGradient(x, y, 0, x, y, radius);
  gradient.addColorStop(0, color);
  gradient.addColorStop(1, color.slice(0, 7) + "00");
  g.fillStyle = gradient;
  g.fillRect(x - radius, y - radius, radius * 2, radius * 2);
}

// A two-column lightbox sheet. No departure times or inferred service assignments.
const stationPanel = 8, ticketPanel = 9, linePanel = 10, postPanel = 11;
function signAtlas(code: Code) {
  const si = code === "SI01", line = layouts[code];
  const blue = si ? "#005aa6" : "#1b3878", accent = si ? "#ffce39" : "#6ed1ff";
  return paint(2048, 1680, g => {
    const panel = (slot: number, badge: string, title: string, ja: string, en: string,
      fill = blue, stripe = accent, lettering = "#ffffff") => {
      const x = (slot % 2) * 1024, y = Math.floor(slot / 2) * 280;
      const rect = (u: number, v: number, w: number, h: number, color: string) => {
        g.fillStyle = color;
        g.fillRect(x + u, y + v, w, h);
      };
      const label = (text: string, u: number, v: number, size: number, max: number, color: string) => {
        g.font = '700 ' + size + 'px "Hiragino Sans","Yu Gothic","Noto Sans CJK JP",sans-serif';
        g.textBaseline = "middle";
        g.textAlign = "center";
        g.fillStyle = color;
        g.fillText(text, x + u, y + v, max);
      };
      rect(0, 0, 1024, 280, "#0a1826");
      rect(8, 8, 222, 264, fill);
      rect(230, 8, 786, 66, "#20374c");
      rect(8, 258, 1008, 14, stripe);
      label(badge, 119, 119, badge.length === 1 ? 192 : 87, 192, lettering);
      label(slot < 8 && badge !== "特急" ? "番線  PLATFORM" : "池袋  1F", 119, 228, 26, 200, lettering);
      label(title, 622, 42, 40, 744, "#eaf6ff");
      label(ja, 622, 134, 81, 737, "#fffdf6");
      label(en, 622, 218, 48, 738, stripe);
    };
    const lineName = line.ja + "   " + line.en;
    for (const deck of line.decks) {
      for (const n of deck.faces) {
        if (n === null) {
          panel(7, "特急", "特急ホーム   Limited Express platform", "ラビュー　ちちぶ・むさし",
            "Laview  Chichibu / Musashi", "#ffcb3d", "#ffda72", "#142232");
        } else if (si && (n === 1 || n === 4 || n === 6)) {
          panel(n - 1, String(n), lineName, "降車専用", "Alighting only", "#ac3527", "#ffb59d");
        } else if (si) {
          panel(n - 1, String(n), lineName, "所沢・飯能・西武秩父方面", "for Tokorozawa, Hanno & Seibu-Chichibu");
        } else if (n === 5) {
          panel(4, "5", lineName, "降車・TJライナー指定席", "Alighting / TJ Liner reserved seats", "#81304a", "#ffce80");
        } else if (n <= 2) {
          panel(n - 1, String(n), lineName, "川越方面", "for Kawagoe");
        } else {
          panel(n - 1, String(n), "池袋  Ikebukuro   /   " + code, line.ja, line.en);
        }
      }
    }
    panel(stationPanel, code, lineName, "池　袋", "Ikebukuro");
    panel(ticketPanel, si ? "特急" : "TJ", si ? "ラビュー  Laview" : "TJライナー  TJ Liner",
      si ? "乗車には特急券が必要です" : "乗車には座席指定券が必要です",
      si ? "Limited express ticket required" : "Seat reservation required", "#ac3527", "#ffcf76");
    panel(linePanel, code, "池袋    Ikebukuro    /    1F", line.ja, line.en);
    // A narrow enamel station blade in the last atlas cell.
    g.fillStyle = "#f7f4e9";
    g.fillRect(1024, 1400, 108, 280);
    g.fillStyle = blue;
    g.fillRect(1024, 1400, 108, 58);
    g.fillStyle = "#ffffff";
    g.font = '700 33px sans-serif';
    g.fillText(code, 1078, 1430, 94);
    g.fillStyle = "#102638";
    g.font = '700 72px "Hiragino Sans","Yu Gothic",sans-serif';
    g.fillText("池", 1078, 1509, 91);
    g.fillText("袋", 1078, 1588, 91);
    g.font = '700 20px sans-serif';
    g.fillText("Ikebukuro", 1078, 1652, 96);
  });
}

function paving(si: boolean) {
  return paint(640, 1600, g => {
    let seed = 793;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    g.fillStyle = si ? "#70787c" : "#756f66";
    g.fillRect(0, 0, 640, 1600);
    for (let x = 0; x < 640; x += 40) {
      for (let y = 0; y < 1600; y += 40) {
        const tone = Math.round(158 + random() * 15);
        g.fillStyle = "#d5d3ca";
        g.fillRect(x, y, 39, 39);
        g.fillStyle = si ? 'rgb(' + tone + ',' + (tone + 6) + ',' + (tone + 7) + ')'
          : 'rgb(' + (tone + 9) + ',' + (tone + 4) + ',' + (tone - 4) + ')';
        g.fillRect(x + 1, y + 1, 38, 38);
      }
    }
    for (let i = 0; i < 11900; i++) {
      g.fillStyle = i % 3 ? "#f5f2df48" : "#38343058";
      g.fillRect(random() * 640, random() * 1600, 1.6, 1.2);
    }
    for (const x of [158, 482]) {
      for (let y = 200; y < 1600; y += 400) {
        glow(g, x, y, 201, si ? "#e8faffac" : "#fff5d9bd");
        const sheen = g.createLinearGradient(x - 27, 0, x + 27, 0);
        sheen.addColorStop(0, "#ffffff00");
        sheen.addColorStop(0.5, "#ffffff57");
        sheen.addColorStop(1, "#ffffff00");
        g.fillStyle = sheen;
        g.fillRect(x - 27, y - 105, 54, 210);
      }
    }
  });
}

function ballast() {
  return paint(384, 768, g => {
    g.fillStyle = "#322f31";
    g.fillRect(0, 0, 384, 768);
    let seed = 59;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 18500; i++) {
      g.fillStyle = ["#544f48", "#655e57", "#2a2c2d", "#42413f", "#777069"][i % 5]!;
      g.fillRect(random() * 384, random() * 768, 3 + random() * 6, 2 + random() * 5);
    }
    for (let y = 32; y < 768; y += 64) {
      g.fillStyle = "#151419";
      g.fillRect(77, y - 13, 230, 30);
      g.fillStyle = "#827b71";
      g.fillRect(78, y - 13, 228, 23);
      g.fillStyle = "#56524e";
      g.fillRect(78, y - 10, 228, 19);
      for (const x of [141, 243]) {
        g.fillStyle = "#261d19";
        g.fillRect(x - 17, y - 15, 34, 29);
        g.fillStyle = "#a3815d";
        for (const d of sides) g.fillRect(x + 11 * d - 3, y - 7, 6, 13);
      }
    }
    const shade = g.createLinearGradient(0, 0, 384, 0);
    shade.addColorStop(0, "#090d17fa");
    shade.addColorStop(0.38, "#14182133");
    shade.addColorStop(0.62, "#14182133");
    shade.addColorStop(1, "#090d17fa");
    g.fillStyle = shade;
    g.fillRect(0, 0, 384, 768);
  });
}

function tactile() {
  return paint(160, 160, g => {
    g.fillStyle = "#a56b22";
    g.fillRect(0, 0, 160, 160);
    g.fillStyle = "#ffc42f";
    g.fillRect(1, 1, 157, 157);
    for (let x = 16; x < 160; x += 32) {
      for (let y = 16; y < 160; y += 32) {
        glow(g, x + 1, y + 3, 13, "#693909ff");
        const cap = g.createLinearGradient(0, y - 7, 0, y + 7);
        cap.addColorStop(0, "#fff4b3");
        cap.addColorStop(0.45, "#ffd13e");
        cap.addColorStop(1, "#cf8611");
        g.fillStyle = cap;
        g.beginPath();
        g.arc(x, y, 7, 0, Math.PI * 2);
        g.fill();
      }
    }
  });
}

function wallSkin(si: boolean) {
  return paint(768, 512, g => {
    g.fillStyle = "#29323d";
    g.fillRect(0, 0, 768, 512);
    const window = g.createLinearGradient(0, 50, 0, 228);
    window.addColorStop(0, "#546877");
    window.addColorStop(0.5, si ? "#d8f6ff" : "#e3ded1");
    window.addColorStop(1, "#7991a2");
    for (let x = 0; x < 768; x += 96) {
      g.fillStyle = window;
      g.fillRect(x + 3, 54, 90, 165);
      g.fillStyle = "#e5f6ff75";
      g.fillRect(x + 4, 55, 4, 163);
      g.fillStyle = "#25384b";
      g.fillRect(x, 124, 96, 5);
      g.fillStyle = si ? "#bdcbd0" : "#d4cfc4";
      g.fillRect(x, 235, 94, 229);
      g.fillStyle = "#f4ede4";
      g.fillRect(x, 235, 2, 229);
    }
    g.fillStyle = si ? "#0a659f" : "#283f70";
    g.fillRect(0, 346, 768, 32);
    g.fillStyle = si ? "#ffcf42" : "#69b5dd";
    g.fillRect(0, 382, 768, 7);
    for (let y = 8; y < 45; y += 7) {
      g.fillStyle = "#73808b";
      g.fillRect(0, y, 768, 2);
    }
    const shade = g.createLinearGradient(0, 0, 0, 512);
    shade.addColorStop(0, "#101623ae");
    shade.addColorStop(0.25, "#10162300");
    shade.addColorStop(0.45, "#1016237a");
    shade.addColorStop(0.63, "#10162300");
    shade.addColorStop(1, "#101623d9");
    g.fillStyle = shade;
    g.fillRect(0, 0, 768, 512);
  });
}

// One draw per finish, irrespective of platform length. All resources are model-local.
function solids(root: THREE.Group, name: string, material: THREE.Material) {
  const transforms: THREE.Matrix4[] = [], colors: THREE.Color[] = [];
  const put = (x: number, y: number, z: number, w: number, h: number, d: number,
    color: number, roll = 0, pitch = 0) => {
    const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(pitch, 0, roll));
    m.scale(new THREE.Vector3(w, h, d)).setPosition(x, y, z);
    transforms.push(m);
    colors.push(new THREE.Color(color));
  };
  const finish = () => {
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), material, transforms.length);
    mesh.name = name;
    for (const [index, m] of transforms.entries()) {
      mesh.setMatrixAt(index, m);
      mesh.setColorAt(index, colors[index]!);
    }
    root.add(mesh);
  };
  return { put, finish };
}

// Vertical panels have an explicit outward normal so reverse faces read left to right.
// With no normal the same quad lies flat on the deck.
function panels(root: THREE.Group, name: string, material: THREE.Material) {
  const points: number[] = [], coords: number[] = [], indices: number[] = [];
  const put = (x: number, y: number, z: number, w: number, h: number, u = 1, v = 1,
    nx = 0, nz = 0, u0 = 0, v0 = 0) => {
    const start = points.length / 3;
    for (const sy of sides) {
      for (const sx of sides) {
        if (nx || nz) points.push(x + nz * sx * w / 2, y + sy * h / 2, z - nx * sx * w / 2);
        else points.push(x + sx * w / 2, y, z - sy * h / 2);
        coords.push(u0 + (sx > 0 ? u : 0), v0 + (sy > 0 ? v : 0));
      }
    }
    indices.push(start, start + 1, start + 2, start + 2, start + 1, start + 3);
  };
  const finish = () => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(points, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(coords, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, material);
    mesh.name = name;
    root.add(mesh);
  };
  return { put, finish };
}

/** Dynamically import from the preview only. Eye at y=1.58, looking down -Z. */
export function buildTerminal(code: Code) {
  const root = new THREE.Group();
  root.name = "ikebukuro-terminal-" + code;
  const si = code === "SI01", { half, tracks, decks } = layouts[code];
  const roof = si ? 7.2 : 5.9;
  const blue = si ? 0x006aac : 0x25487e, accent = si ? 0xfac535 : 0x72c6e8;
  const paper = si ? 0xdbe4e6 : 0xede6d7, steel = 0xb5c3ca, dark = 0x23313e;
  const lamp = si ? 0xecfcff : 0xfff3d9;
  const blocks: Block[] = [];
  const block = (left: number, right: number, back: number, front: number) => {
    blocks.push({ left, right, back, front });
  };
  block(-Infinity, -half + margin, -Infinity, Infinity);
  block(half - margin, Infinity, -Infinity, Infinity);
  block(-Infinity, Infinity, -Infinity, -depth + margin);
  block(-Infinity, Infinity, hall - margin, Infinity);

  const structure = solids(root, "terminal-structure", new THREE.MeshStandardMaterial({ roughness: 0.82 }));
  const metal = solids(root, "terminal-hardware", new THREE.MeshStandardMaterial({ roughness: 0.36, metalness: 0.32 }));
  const lights = solids(root, "terminal-lamps", new THREE.MeshBasicMaterial({ toneMapped: false }));
  const box = structure.put, trim = metal.put, lit = lights.put;
  const floor = panels(root, "terminal-stone", new THREE.MeshStandardMaterial({ map: paving(si), roughness: 0.57 }));
  const warnings = panels(root, "terminal-tactile", new THREE.MeshStandardMaterial({ map: tactile(), roughness: 0.72 }));
  const bed = panels(root, "terminal-ballast", new THREE.MeshStandardMaterial({ map: ballast(), roughness: 0.98 }));
  const walls = panels(root, "terminal-cladding", new THREE.MeshStandardMaterial({ map: wallSkin(si), roughness: 0.67 }));
  const signs = panels(root, "terminal-signs", new THREE.MeshBasicMaterial({ map: signAtlas(code), toneMapped: false }));
  const contact = panels(root, "terminal-contact", new THREE.MeshBasicMaterial({
    map: paint(192, 192, g => {
      glow(g, 96, 96, 96, "#101829cc");
      glow(g, 96, 96, 56, "#0c1322c9");
    }),
    transparent: true, depthWrite: false, toneMapped: false,
  }));
  const glass = panels(root, "terminal-screens", new THREE.MeshBasicMaterial({
    map: paint(256, 128, g => {
      const tint = g.createLinearGradient(0, 0, 0, 128);
      tint.addColorStop(0, "#dbf8ff9a");
      tint.addColorStop(0.2, "#aad2ee4e");
      tint.addColorStop(0.8, "#558eae3e");
      tint.addColorStop(1, "#11558385");
      g.fillStyle = tint;
      g.fillRect(0, 0, 256, 128);
      g.fillStyle = "#e8fcffe6";
      g.fillRect(0, 24, 256, 3);
      g.fillRect(0, 30, 256, 1);
      g.fillRect(0, 0, 2, 128);
    }),
    side: THREE.DoubleSide, transparent: true, depthWrite: false, toneMapped: false,
  }));

  function label(slot: number, x: number, y: number, z: number, w: number, h: number, nx: number, nz: number) {
    // Leave four texels of dark gutter inside each panel.
    signs.put(x, y, z, w, h, (slot === postPanel ? 100 : 1016) / 2048, 272 / 1680, nx, nz,
      ((slot % 2) * 1024 + 4) / 2048, 1 - (Math.floor(slot / 2) * 280 + 276) / 1680);
  }

  function hang(slot: number, x: number, z: number, w: number, y = 3) {
    const h = w * 0.27;
    box(x, y, z, w + 0.11, h + 0.11, 0.16, dark);
    trim(x, y + h / 2 + 0.06, z, w + 0.13, 0.04, 0.2, steel);
    for (const s of sides) {
      const top = y + h / 2;
      trim(x + s * w * 0.36, (roof + top) / 2, z, 0.045, roof - top, 0.045, 0x536675);
      label(slot, x, y, z + s * 0.084, w, h, 0, s);
    }
  }

  // Crosswise guards at each blind end. The ticket rail is the preview's boundary,
  // not evidence of the position, opening hours or operation of a real checkpoint.
  function fence(x: number, z: number, width: number, ticket = false) {
    const count = Math.ceil(width / 1.5);
    for (let i = 0; i <= count; i++) {
      const px = x + (i / count - 0.5) * (width - 0.12);
      trim(px, 0.58, z, 0.085, 1.16, 0.085, steel);
      box(px, 0.07, z, 0.16, 0.14, 0.16, dark);
      contact.put(px, 0.009, z, 0.61, 0.58);
    }
    trim(x, 1.15, z, width, 0.07, 0.095, steel);
    box(x, 0.86, z, width, 0.1, 0.055, ticket ? 0xb23329 : blue);
    box(x, 0.14, z, width, 0.12, 0.07, dark);
    glass.put(x, 0.64, z, width, 0.93, count, 1, 0, 1);
    if (ticket) {
      box(x, 1.22, z, 2.73, 0.81, 0.1, dark);
      label(ticketPanel, x, 1.22, z + 0.056, 2.65, 0.72, 0, 1);
    }
  }

  // Common head concourse, with a single level change down to the ballast.
  floor.put(0, 0, hall / 2, half * 2, hall, half / 4, hall / 20);
  box(0, -0.68, hall / 2, half * 2, 1.34, hall, 0x585861);
  warnings.put(0, 0.005, 2, half * 2 - 1.6, 0.32, (half * 2 - 1.6) / 0.32, 1);
  walls.put(0, roof / 2, hall, half * 2, roof, half / 5, 1, 0, -1);
  for (const side of sides) {
    walls.put(side * half, roof / 2 - 0.65, (hall - depth) / 2, hall + depth, roof + 1.3,
      (hall + depth) / 10, 1, -side, 0);
    trim(side * (half - 0.09), 0.21, (hall - depth) / 2, 0.18, 0.42, hall + depth, dark);
    for (let z = 9; z > -depth; z -= 10) {
      box(side * (half - 0.09), roof / 2, z, 0.18, roof, 0.26, 0x566c79);
      lit(side * (half - 0.19), roof * 0.74, z, 0.04, 1.08, 0.1, lamp);
    }
  }
  for (const x of tracks) {
    block(x - 2 - margin, x + 2 + margin, -Infinity, margin);
    fence(x, 0.06, 4);
    bed.put(x, -1.19, -depth / 2, 4, depth, 1, depth / 8);
    for (const side of sides) {
      const rx = x + side * 0.534;
      box(rx, -1.11, -depth / 2, 0.085, 0.16, depth, 0x6c4735);
      trim(rx, -1.02, -depth / 2, 0.085, 0.055, depth, 0xc9c8bd);
      trim(rx, -0.4, -2.3, 0.16, 1.45, 0.16, 0x9c4e30);
      trim(rx, -0.41, -3.01, 0.14, 2.01, 0.15, 0x984527, 0, 0.8);
      box(rx, -0.95, -2.95, 0.22, 0.16, 1.92, 0x4a3934);
      lit(x + side * 0.8, 0.52, -2.24, 0.16, 0.12, 0.06, 0xff3727);
      box(x + side * 0.8, 0.47, -2.33, 0.24, 0.32, 0.11, dark);
    }
    box(x, 0.14, -2.3, 2.3, 0.37, 0.28, 0x322e27);
    for (let i = -3; i <= 3; i++) trim(x + i * 0.31, 0.14, -2.15, 0.15, 0.36, 0.025, 0xffbc28, -0.43);
    for (let z = -0.33; z > -9; z -= 2 / 3) box(x, -1.173, z, 2.35, 0.075, 0.23, 0x71665a);
    // A high station lightbox frames the head-on view between neighbouring face boards.
    hang(stationPanel, x, -0.68, 3.24, 4.29);
  }

  const shade = panels(root, "terminal-edge-shadow", new THREE.MeshBasicMaterial({
    map: paint(128, 8, g => {
      const fade = g.createLinearGradient(0, 0, 128, 0);
      fade.addColorStop(0, "#10182500");
      fade.addColorStop(0.75, "#10182566");
      fade.addColorStop(1, "#101825cc");
      g.fillStyle = fade;
      g.fillRect(0, 0, 128, 8);
    }),
    transparent: true, depthWrite: false, toneMapped: false,
  }));

  function platformEdge(edge: number, side: number, length: number) {
    const z = -length / 2;
    const railX = edge - side * 0.16;
    // Stone coping, white nosing and a tactile strip continuing to the concourse.
    box(railX, -0.07, z, 0.32, 0.16, length, 0xc5bdb0);
    box(edge - side * 0.37, 0.005, z, 0.07, 0.01, length, 0xfffce5);
    warnings.put(edge - side * 0.75, 0.006, z + 0.92, 0.34, length + 1.84, 1, (length + 1.84) / 0.34);
    trim(railX, 1.13, z, 0.072, 0.075, length, steel);
    trim(railX, 0.17, z, 0.085, 0.18, length, 0x627581);
    box(railX, 0.85, z, 0.06, 0.081, length, blue);
    glass.put(railX, 0.65, z, length, 0.88, length / 2, 1, -side, 0);
    for (let i = 0; i <= length; i += 4) {
      const pz = THREE.MathUtils.clamp(-i, -length + 0.09, -0.09);
      trim(railX, 0.58, pz, 0.094, 1.14, 0.098, steel);
      box(railX, 0.095, pz, 0.22, 0.19, 0.21, dark);
    }
  }

  function pillar(x: number, z: number) {
    // 0.74 m shoe plus 0.28 m of clearance on each side.
    block(x - 0.65, x + 0.65, z - 0.65, z + 0.65);
    contact.put(x, 0.008, z, 3.5, 3.5);
    box(x, roof / 2, z, 0.59, roof, 0.59, paper);
    trim(x, 0.12, z, 0.74, 0.24, 0.74, dark);
    trim(x, 0.52, z, 0.636, 0.56, 0.636, si ? steel : 0x627687);
    box(x, 2.38, z, 0.62, 0.42, 0.62, blue);
    box(x, 2.11, z, 0.62, 0.074, 0.62, accent);
    box(x, roof - 0.65, z, 0.89, 0.32, 0.9, si ? blue : dark);
    for (const s of sides) {
      trim(x + s * 0.3, 1.5, z, 0.034, 2.78, 0.621, steel);
      label(postPanel, x, 1.507, z + s * 0.304, 0.392, 1.06, 0, s);
      // Splayed truss knees at Seibu, deeper boxed brackets at Tobu.
      if (si) trim(x + s * 0.91, roof - 1.03, z, 1.59, 0.144, 0.22, 0x8498a7, s * 0.684);
      else box(x + s * 0.57, roof - 0.87, z, 0.94, 0.29, 0.55, 0x526680, s * 0.47);
    }
  }

  for (const { center, width, faces } of decks) {
    const length = faces[0] === null ? 160 : depth;
    const mid = -length / 2, left = center - width / 2, right = center + width / 2;
    floor.put(center, 0, mid, width, length, 1, length / 20);
    box(center, -0.68, mid, width, 1.34, length, 0x56565d);
    for (const side of sides) {
      const edge = center + side * width / 2;
      shade.put(edge - side * 0.64, 0.003, mid, 1.28, length, side, 1);
      if (Math.abs(edge) !== half) platformEdge(edge, side, length);
      // Continuous shadow gap and suspended linear fixtures pick up the two floor highlights.
      const lx = center + side * width / 4;
      box(lx, roof - 0.91, mid, 0.32, 0.16, length, dark);
      trim(lx + 0.15 * side, roof - 0.99, mid, 0.046, 0.076, length, steel);
      for (let z = -2.5; z > -length; z -= 5) {
        lit(lx, roof - 1.006, z, 0.19, 0.044, 3.64, lamp);
      }
    }
    for (let z = -10; z > -length; z -= 20) pillar(center, z);
    for (const [index, face] of faces.entries()) {
      const x = faces.length === 1 ? center : center + (index === 0 ? -2 : 2);
      for (let z = -1.2; z > -length; z -= 40) hang(face === null ? 7 : face - 1, x, z, 3.52);
    }
    fence(center, -length + 0.1, width);
    if (faces[0] === null || (!si && faces[0] === 5)) {
      // The whole mouth remains visible and reachable. No walk-through around either jamb.
      block(left - margin, right + margin, -Infinity, ticketLine + margin);
      fence(center, ticketLine, width, true);
      warnings.put(center, 0.007, ticketLine + 0.62, width - 1.9, 0.32, (width - 1.9) / 0.32, 1);
      if (length < depth) {
        // The short express slab ends independently of the shared rail beside 7.
        box(center, 0.35, -(depth + length) / 2, width, 3.2, depth - length, 0x515f6a);
      }
    }
    // Hall-side name boards and a narrow pool of light over the return view.
    box(center, 2.54, hall - 0.12, 3.72, 1.06, 0.16, dark);
    label(linePanel, center, 2.54, hall - 0.205, 3.61, 0.975, 0, -1);
    for (const side of sides) {
      const x = center + side * width / 4;
      box(x, roof - 0.91, hall / 2, 0.32, 0.16, hall, dark);
      for (const z of [2.5, 7.5]) lit(x, roof - 1.006, z, 0.19, 0.044, 3.64, lamp);
    }
  }

  // Dark service ceiling and exposed transverse members. The tracks read as deep
  // recesses between the pools of light on the islands, even without scene shadows.
  const span = hall + depth, centerZ = (hall - depth) / 2;
  box(0, roof + 0.12, centerZ, half * 2, 0.24, span, si ? 0x627583 : 0x4c515a);
  for (let z = 10; z >= -depth; z -= 10) {
    box(0, roof - 0.27, z, half * 2, 0.52, 0.23, si ? 0x536b80 : 0x34415a);
    trim(0, roof - 0.54, z, half * 2, 0.066, 0.44, si ? steel : 0x7c8794);
    if (z < -depth + 10) continue;
    for (const x of tracks) {
      if (si) {
        lit(x, roof - 0.045, z - 5, 2.65, 0.07, 9.36, 0xb6d9ec);
        for (let i = 1; i <= 3; i++) trim(x, roof - 0.13, z - i * 2.5, 2.85, 0.1, 0.09, 0x66798b);
      } else {
        box(x, roof - 0.12, z - 5, 3.36, 0.2, 9.38, 0x272e3c);
        lit(x, roof - 0.24, z - 5, 0.16, 0.06, 4.85, 0xdfd6c5);
      }
      if (z <= 0) {
        trim(x, roof - 0.96, z, 0.066, 0.92, 0.06, dark);
        trim(x, roof - 1.42, z, 1.5, 0.075, 0.076, dark);
      }
    }
  }
  for (const x of tracks) {
    for (const s of sides) {
      box(x + s * 1.6, roof - 0.3, centerZ, 0.15, 0.6, span, si ? 0x3d5d78 : dark);
      trim(x + s * 0.25, roof - 1.47, -depth / 2 - 2, 0.033, 0.036, depth - 4, 0x3c3738);
    }
  }
  // Backlit end beyond the far fences. No exit or onward connection.
  const daylight = panels(root, "terminal-daylight", new THREE.MeshBasicMaterial({
    map: paint(64, 256, g => {
      const sky = g.createLinearGradient(0, 0, 0, 256);
      sky.addColorStop(0, "#8eb4ce");
      sky.addColorStop(0.52, "#f2f3e8");
      sky.addColorStop(0.72, "#bad2e2");
      sky.addColorStop(1, "#515e70");
      g.fillStyle = sky;
      g.fillRect(0, 0, 64, 256);
    }),
    toneMapped: false,
  }));
  daylight.put(0, roof / 2 - 0.65, -depth, half * 2, roof + 1.3, 1, 1, 0, 1);

  for (const batch of [structure, metal, lights, floor, warnings, bed, walls, signs, glass, contact, shade, daylight]) {
    batch.finish();
  }

  return {
    root,
    spawn: { x: si ? -6 : -2, z: 8.5 },
    move: movement(blocks),
    dispose() {
      root.removeFromParent();
      // Each batch owns one geometry, one material and at most one texture.
      for (const mesh of root.children) {
        if (!(mesh instanceof THREE.Mesh)) continue;
        if (mesh instanceof THREE.InstancedMesh) mesh.dispose();
        mesh.geometry.dispose();
        const material = mesh.material as THREE.MeshBasicMaterial | THREE.MeshStandardMaterial;
        material.map?.dispose();
        material.dispose();
      }
      root.clear();
    },
  };
}
