// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import type { SceneContext } from "@gteki/scene-api";
import type { BufferGeometry, Mesh } from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

// Sunshine Aquarium access, 2026-12-22 JST. The operator specifies the 1F
// aquarium lift to the rooftop (10F). The dark panel joints, illuminated
// ceiling and information screen take cues from its hall photograph.
// https://sunshinecity.jp/aquarium/access/
// https://sunshinecity.jp/file/aquarium/resource/access/images/img_access_01.jpg
// The layout, counter and graphic treatment are illustrative. The existing
// World Import Mart plan owns the two landing positions and the door collider.
type Kit = SceneContext["THREE"];
type Tile = readonly [x: number, y: number, w: number, h: number];
const up: Tile = [4, 4, 1528, 240], down: Tile = [4, 260, 1528, 240];
const directory: Tile = [1540, 4, 504, 1016], steel: Tile = [4, 516, 504, 504];
const glass: Tile = [516, 516, 504, 504], monitor: Tile = [1028, 516, 504, 504];
const stone: Tile = [4, 1028, 1016, 1016], wash: Tile = [1028, 1028, 1016, 504];
const white: Tile = [1800, 1800, 64, 64];

function lobbyAtlas(T: Kit, low: boolean) {
  const canvas = typeof document !== "undefined" && document.createElement("canvas");
  const size = low ? 1024 : 2048;
  if (canvas) canvas.width = canvas.height = size;
  const c = canvas && canvas.getContext("2d");
  if (!canvas || !c) {
    const t = new T.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    t.needsUpdate = true;
    return t;
  }
  c.scale(size / 2048, size / 2048);
  const fill = (x: number, y: number, w: number, h: number, color: string | CanvasGradient) => {
    c.fillStyle = color;
    c.fillRect(x, y, w, h);
  };
  const ramp = (w: number, h: number, ...tones: string[]) => {
    const g = c.createLinearGradient(0, 0, w, h);
    tones.forEach((tone, i) => g.addColorStop(i / (tones.length - 1), tone));
    return g;
  };
  const draw = ([x, y, w, h]: Tile, paint: (w: number, h: number) => void) => {
    c.save();
    c.translate(x, y);
    c.beginPath(); c.rect(0, 0, w, h); c.clip();
    paint(w, h);
    c.restore();
  };
  const text = (s: string, x: number, y: number, px: number, max: number, color = "#fff") => {
    c.fillStyle = color;
    c.font = "600 " + px + "px 'GTEki Sign JP', sans-serif";
    c.textBaseline = "middle";
    c.fillText(s, x, y, max);
  };
  fill(0, 0, 2048, 2048, "#25262b");
  fill(...white, "#fff");
  [up, down].forEach((tile, i) => draw(tile, (w, h) => {
    fill(0, 0, w, h, ramp(0, h, "#2e3030", "#17191b", "#101316"));
    fill(0, h - 6, w, 6, "#80e2f7");
    text(i ? "1F" : "RF", 32, 115, 154, 218, "#a0eeff");
    fill(269, 28, 3, 176, "#c7d3da");
    text(i ? "1F 行きエレベーター" : "水族館行きエレベーター", 313, 76, 106, 1175);
    text(i ? "Return to 1F · World Import Mart" : "Aquarium lift · RF (10F)", 316, 181, 72, 1175, "#e8f7ff");
  }));
  draw(directory, (w, h) => {
    fill(0, 0, w, h, ramp(w, h, "#181d24", "#363b40", "#17191b"));
    text("RF", 32, 115, 144, 200);
    text("10F", 274, 124, 74, 186, "#80e2f7");
    text("サンシャイン水族館", 33, 255, 53, 439);
    text("Sunshine Aquarium", 35, 327, 46, 432, "#c7e9fa");
    fill(32, 470, 438, 3, "#b2bdc5");
    text("1F", 32, 603, 144, 256);
    text("ワールドインポートマートビル", 33, 744, 43, 439);
    text("World Import Mart", 35, 815, 45, 433, "#c7e9fa");
  });
  // Brushed door leaves and the reflected light wells on the black glass.
  draw(steel, (w, h) => {
    fill(0, 0, w, h, ramp(w, 0, "#35373a", "#8e9297", "#5a5e61", "#616466", "#b7b4b0", "#404349"));
    for (let x = 0; x < w; x += 2) fill(x, 0, 1, h, x % 7 ? "#ffffff0b" : "#0000001a");
    fill(0, 0, w, h, ramp(0, h, "#ffffff66", "#24313a00", "#0b142599", "#fff5da52", "#1218278c"));
  });
  draw(glass, (w, h) => {
    fill(0, 0, w, h, ramp(w, h, "#23272b", "#0b0e14", "#282d30", "#161a21"));
    fill(0, 0, w, h, ramp(0, h, "#fff9e633", "#ffffff04", "#05091065", "#e2f0f920", "#05091188"));
    for (const u of [0, 168, 336]) {
      fill(u + 5, 25, 156, 47, "#fdf7db15");
      fill(u + 5, 84, 156, 15, "#fdf7db0e");
      fill(u, 100, 2, 377, "#edf9ff16");
    }
  });
  draw(monitor, (w, h) => {
    fill(0, 0, w, h, ramp(0, h, "#036890", "#043765", "#04203b"));
    for (let i = 0; i < 8; i++) {
      c.fillStyle = "#b9ffff12";
      c.beginPath(); c.moveTo(i * 79, 0); c.lineTo(i * 79 + 35, 0);
      c.lineTo(i * 79 - 168, h); c.lineTo(i * 79 - 187, h); c.fill();
    }
    for (let i = 0; i < 14; i++) {
      const x = (i * 73) % w, y = 67 + 46 * Math.sin(i / 3), r = 6 + i % 4;
      c.fillStyle = "#baf7ffbd";
      c.beginPath(); c.ellipse(x, y, r, r * 0.45, -0.1, 0, Math.PI * 2);
      c.moveTo(x - r * 0.8, y); c.lineTo(x - r * 1.6, y - 5); c.lineTo(x - r * 1.6, y + 5); c.fill();
    }
    text("サンシャイン水族館", 32, 202, 53, 440);
    text("Sunshine Aquarium", 32, 270, 41, 440);
    text("1F  →  RF (10F)", 32, 391, 56, 440, "#9cefff");
  });
  draw(stone, (w, h) => {
    fill(0, 0, w, h, ramp(0, h, "#afa895", "#ece6d8", "#d9d4c8", "#ebe8e1"));
    for (let i = 0; i < 5; i++) {
      const u = i * w / 5;
      fill(u + 11, 0, w / 5 - 22, h, ramp(0, h, "#fffdec00", "#fffdec66", "#fffdec00"));
    }
    for (let i = 0; i <= 8; i++) {
      fill(0, i * h / 8, w, 1.8, "#68665d77");
      fill(i * w / 8, 0, 1.8, h, "#68665d77");
    }
  });
  draw(wash, (w, h) => fill(0, 0, w, h, ramp(0, h, "#303944", "#71838d", "#4e616a", "#222b33")));
  const t = new T.CanvasTexture(canvas);
  t.colorSpace = T.SRGBColorSpace;
  t.anisotropy = low ? 2 : 4;
  return t;
}

export function buildAquariumLobby(T: Kit, low: boolean) {
  const root = new T.Group(), colliders: Mesh[] = [];
  root.name = "sunshine-aquarium-lobby";
  const atlas = lobbyAtlas(T, low);
  const finish = new T.MeshBasicMaterial({ map: atlas, vertexColors: true, toneMapped: false, fog: false });
  const solid = new T.MeshBasicMaterial({ side: T.DoubleSide });
  const geometries: BufferGeometry[] = [];
  const black = 0x171b20, silver = 0xa8afb4, glow = 0xfffbed;
  const pi = Math.PI;
  for (const roof of [false, true]) {
    const base = roof ? 79.6 : 31.6, label = roof ? "RF" : "1F";
    const pieces: BufferGeometry[] = [], barriers: BufferGeometry[] = [];
    const surface = (g: BufferGeometry, tone: number, tile: Tile = white) => {
      const uv = g.getAttribute("uv"), n = g.getAttribute("normal"), rgb = new T.Color(tone);
      const color = new Float32Array(n.count * 3);
      for (let i = 0; i < n.count; i++) {
        const light = tile === white && tone !== glow ? 0.86 + 0.14 * n.getY(i) - 0.08 * n.getX(i) : 1;
        color.set([rgb.r * light, rgb.g * light, rgb.b * light], 3 * i);
        uv.setXY(i, (tile[0] + 1 + uv.getX(i) * (tile[2] - 2)) / 2048,
          1 - (tile[1] + 1 + (1 - uv.getY(i)) * (tile[3] - 2)) / 2048);
      }
      g.setAttribute("color", new T.BufferAttribute(color, 3));
      pieces.push(g);
    };
    const cube = (x: number, y: number, z: number, w: number, h: number, d: number) =>
      new T.BoxGeometry(w, h, d).translate(x, y + base, z);
    const box = (x: number, y: number, z: number, w: number, h: number, d: number, tint: number, block = false) => {
      const g = cube(x, y, z, w, h, d);
      if (block) barriers.push(g.clone());
      surface(g, tint);
    };
    const face = (x: number, y: number, z: number, w: number, h: number, tile: Tile, yaw = pi) =>
      surface(new T.PlaneGeometry(w, h).rotateY(yaw).translate(x, base + y, z), 0xffffff, tile);
    // Housing surrounds the lift in the plan. Leave the physical door itself
    // to depato/interior.ts. Nothing projects into the 56 m boarding line.
    box(795, 1.67, 58.02, 4.7, 3.34, 2.2, black, true);
    for (const s of [-1, 1]) {
      box(795 + s * 1.625, 1.67, 56.86, 1.45, 3.34, 0.12, black, true);
      face(795 + s * 1.625, 1.67, 56.795, 1.435, 3.28, glass);
      face(795 + s * 2.353, 1.67, 57.96, 2.3, 3.28, roof ? wash : glass, s * pi / 2);
      for (let i = 0; i <= 3; i++) box(795 + s * 2.36, 1.67, 56.82 + i * 0.76, 0.02, 3.34, 0.018, silver);
      box(795 + s * 0.949, 1.113, 56.784, 0.098, 2.226, 0.056, silver);
      box(795 + s * 0.907, 1.11, 56.752, 0.018, 2.22, 0.015, glow);
      face(795 + s * 0.449, 1.102, 56.805, 0.886, 2.184, steel);
      box(795 + s * 0.012, 1.097, 56.8, 0.009, 2.183, 0.013, black);
      box(795 + s * 1.646, 0.069, 56.777, 1.405, 0.138, 0.035, 0x53575a);
      box(795 + s * 1.646, 0.142, 56.771, 1.405, 0.012, 0.035, silver);
    }
    face(795, 1.67, 59.124, 4.69, 3.27, roof ? wash : glass, 0);
    for (let i = -2; i <= 2; i++) box(795 + i * 0.94, 1.67, 59.13, 0.023, 3.32, 0.02, black);
    box(795, 2.772, 56.861, 1.799, 1.13, 0.12, black, true);
    box(795, 2.22, 56.773, 1.98, 0.054, 0.076, silver);
    box(795, 2.91, 56.756, 4.58, 0.76, 0.098, 0x24282d);
    face(795, 2.91, 56.7, 4.54, 0.721, roof ? down : up);
    // Door position lamp, jamb directory and stainless call strip.
    face(793.37, 1.374, 56.775, 1.035, 2.07, directory);
    box(795, 2.383, 56.762, 0.51, 0.23, 0.07, 0x080b0d);
    const direction = roof ? -1 : 1;
    for (let i = 0; i < 5; i++) box(795, 2.383 + direction * (i - 2) * 0.023, 56.719, 0.16 - 0.032 * i, 0.024, 0.01, 0x80e2ff);
    box(796.34, 1.24, 56.759, 0.214, 0.81, 0.06, silver);
    box(796.34, 1.504, 56.723, 0.163, 0.187, 0.02, 0x192734);
    for (let i = 0; i < 4; i++) box(796.34, 1.504 + direction * (i - 1.5) * 0.017, 56.705, 0.091 - i * 0.022, 0.018, 0.009, 0x9ae9ff);
    for (const [r, z, color] of [[0.072, 56.722, black], [0.059, 56.709, 0xacefff], [0.046, 56.703, 0x43484d]] as const) {
      surface(new T.CircleGeometry(r, low ? 12 : 20).rotateY(pi).translate(796.34, base + 1.179, z), color);
    }
    // Return all four sides of the canopy. On the roof the top is exposed.
    const width = roof ? 4.98 : 8.96, depth = roof ? 3.45 : 8.33;
    const cx = roof ? 795 : 797.06, cz = 59.23 - depth / 2;
    box(cx, 3.445, cz, width, 0.244, depth, black, true);
    box(cx, 3.583, cz, width - 0.048, 0.035, depth - 0.048, roof ? 0x697a82 : silver);
    box(cx, 3.407, cz - depth / 2, width, 0.035, 0.016, silver);
    if (roof) {
      box(795, 3.306, 56.31, 4.68, 0.035, 0.68, glow);
      for (const side of [-1, 1]) {
        box(795 + side * 2.29, 1.669, 56.768, 0.056, 3.29, 0.04, 0x99e4ef);
        box(795 + side * 2.368, 0.165, 57.96, 0.05, 0.33, 2.32, 0x273641);
      }
      box(795, 0.165, 59.154, 4.7, 0.33, 0.05, 0x273641);
      box(795, 2.944, 59.151, 4.46, 0.742, 0.045, black);
      face(795, 2.944, 59.18, 4.42, 0.695, down, 0);
    } else {
      // Opal ceiling panels run across the approach. The approach blade
      // faces the escalator and hangs above, clear of the walking path.
      for (let i = 0; i < 5; i++) for (let j = 0; j < 4; j++) {
        box(793.48 + 1.79 * i, 3.306, 51.67 + j * 1.45, 1.715, 0.04, 1.38, glow);
      }
      box(792.87, 2.973, 53.089, 0.101, 0.649, 3.994, black, true);
      face(792.814, 2.973, 53.089, 3.904, 0.604, up, -pi / 2);
      surface(new T.PlaneGeometry(8.76, 5.82).rotateX(-pi / 2).translate(797.056, base + 0.012, 53.864), 0xffffff, stone);
      // Dark glass return with a self-service display and low slatted counter.
      box(799.411, 1.67, 57.96, 4.122, 3.34, 2.32, black, true);
      face(799.411, 1.68, 56.795, 4.105, 3.26, glass);
      face(799.411, 1.68, 59.125, 4.105, 3.26, glass, 0);
      box(801.3, 1.67, 55.01, 0.318, 3.34, 3.58, black, true);
      face(801.137, 1.67, 55.01, 3.52, 3.28, glass, -pi / 2);
      box(799.399, 2.063, 56.713, 2.01, 1.48, 0.146, 0x0c0e12);
      face(799.399, 2.063, 56.631, 1.931, 1.404, monitor);
      box(801.096, 1.956, 55.173, 0.131, 1.397, 1.84, black);
      face(801.024, 1.956, 55.173, 1.779, 1.325, monitor, -pi / 2);
      box(799.858, 0.461, 55.064, 2.569, 0.922, 3.46, 0x342c28, true);
      box(799.797, 0.947, 55.047, 2.683, 0.095, 3.501, 0xe2daca, true);
      box(798.492, 0.874, 55.047, 0.038, 0.027, 3.5, glow);
      box(799.81, 0.874, 53.328, 2.61, 0.027, 0.025, glow);
      for (let i = 0; i < 30; i++) box(798.55, 0.485, 53.403 + i * 0.114, 0.055, 0.735, 0.066, 0xa47b59);
      for (let i = 0; i < 22; i++) box(798.628 + i * 0.114, 0.485, 53.311, 0.075, 0.735, 0.054, 0x997354);
      // A small stepped rack of guides, without fictitious prices or hours.
      box(798.92, 1.032, 55.02, 0.32, 0.077, 0.91, 0x334451);
      for (let i = 0; i < 3; i++) {
        const z = 54.742 + i * 0.278;
        box(798.88, 1.216, z, 0.07, 0.29, 0.23, [0x3a7986, 0x276590, 0x3c546b][i]!);
        box(798.839, 1.282, z, 0.012, 0.04, 0.196, glow);
      }
    }
    const mesh = new T.Mesh(mergeGeometries(pieces), finish);
    const collider = new T.Mesh(mergeGeometries(barriers), solid);
    mesh.name = "aquarium-lobby-" + label;
    mesh.userData.astraSkin = false;
    collider.name = mesh.name + "-solid";
    collider.visible = false;
    root.add(mesh, collider);
    colliders.push(collider);
    geometries.push(mesh.geometry, collider.geometry);
    for (const g of [...pieces, ...barriers]) g.dispose();
  }
  return { root, colliders, dispose() {
    root.removeFromParent();
    geometries.forEach(g => g.dispose());
    finish.dispose();
    solid.dispose();
    atlas.dispose();
  } };
}
