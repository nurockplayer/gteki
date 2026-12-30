// SPDX-License-Identifier: Apache-2.0
// East concourse dressing, P1 stretch s≈70–120 m (x 45–92). JRE Media IMG_1493/1494/1496/1498 and
// otoku-info100 ikebukuro-35-exit, viewed 2026-12-31 JST: blue column bases, framed displays, lit frontage.
// Art and finishes are illustrative originals, non-directional.
import * as THREE from "three";

type ThreeNS = typeof THREE;

const RAD = Math.PI / 180;

/** Wide lit display motifs and three new poster designs on one sheet, plus the blue base skirts with a
 * steel cap rail for the square and sleeve-clad columns of the stretch. Owns geometry, material, texture. */
export function buildEastConcourse(THREE: ThreeNS, toRenderer: (x: number, y: number, z: number) => THREE.Vector3) {
  const canvas = document.createElement("canvas");
  canvas.width = 1536;
  canvas.height = 640;
  const g = canvas.getContext("2d")!;
  const rect = (col: string, x: number, y: number, w: number, h: number) => {
    g.fillStyle = col;
    g.fillRect(x, y, w, h);
  };
  const text = (label: string, x: number, y: number, size: number, col: string, max = 230) => {
    g.textAlign = "center";
    g.font = `bold ${size}px sans-serif`;
    g.fillStyle = col;
    g.fillText(label, x, y, max);
  };
  rect("#3a4a4c", 0, 0, 1536, 640);
  // Four 512 x 256 lit display motifs.
  const panel = (slot: number, draw: () => void) => {
    g.save();
    g.translate((slot % 3) * 512, slot < 3 ? 0 : 256);
    draw();
    g.restore();
  };
  panel(0, () => {
    // Lamp-lit arcade arches.
    rect("#173c45", 0, 0, 512, 256);
    for (let i = 0; i < 5; i++) {
      const x = 26 + i * 96;
      g.strokeStyle = "#f2d48d";
      g.lineWidth = 7;
      g.beginPath();
      g.arc(x + 42, 168, 40, Math.PI, 0);
      g.stroke();
      rect("#f2d48d", x + 2, 168, 7, 52);
      rect("#f2d48d", x + 75, 168, 7, 52);
      g.fillStyle = "#ffdc86";
      g.beginPath();
      g.arc(x + 42, 124, 10, 0, Math.PI * 2);
      g.fill();
      rect("#9c6a3f", x + 14, 220, 56, 6);
    }
    rect("#0f2c33", 0, 226, 512, 30);
    for (let i = 0; i < 8; i++) rect("#c99a55", 20 + i * 62, 234, 34, 4);
    text("灯りのアーケード", 256, 44, 26, "#f6e4b4", 420);
    text("LIGHT ARCADE", 256, 64, 13, "#cfe1dc", 240);
  });
  panel(1, () => {
    // Dusk skyline.
    const sky = g.createLinearGradient(0, 0, 0, 256);
    sky.addColorStop(0, "#2a3a6f");
    sky.addColorStop(0.55, "#a8638c");
    sky.addColorStop(1, "#f2a16d");
    g.fillStyle = sky;
    g.fillRect(0, 0, 512, 256);
    g.fillStyle = "#ffd58a";
    g.beginPath();
    g.arc(392, 74, 30, 0, Math.PI * 2);
    g.fill();
    for (let i = 0; i < 17; i++) {
      const w = 22 + ((i * 37) % 30), h = 58 + ((i * 53) % 112), x = 6 + i * 30;
      rect(i % 2 ? "#243056" : "#2f3d6a", x, 256 - h, w, h);
      for (let j = 0; j < h; j += 16)
        for (let k = 0; k < 2; k++)
          if ((i + j + k) % 3) rect("#ffd27a", x + 4 + k * 10, 256 - h + 6 + j, 6, 7);
    }
  });
  panel(2, () => {
    // Light on water.
    rect("#143a5a", 0, 0, 512, 256);
    rect("#1c4a6c", 0, 52, 512, 30);
    for (let i = 0; i < 9; i++) {
      const y = 96 + i * 17;
      rect(i % 2 ? "#2c6a8c" : "#236085", (i % 3) * 12, y, 512 - (i % 3) * 24, 8);
      for (let k = 0; k < 6; k++)
        rect("#ffe2a0", 40 + ((k * 97 + i * 41) % 430), y + 2, 16 + ((k * 13 + i * 7) % 22), 4);
    }
    rect("#10304a", 0, 228, 512, 28);
    text("水辺の光", 256, 40, 26, "#e9f1e8", 200);
  });
  panel(3, () => {
    // Window with trees.
    rect("#f0e8d6", 0, 0, 512, 256);
    for (let col = 0; col < 3; col++) {
      const x = 24 + col * 162;
      rect("#3d6b58", x, 20, 146, 200);
      rect("#274a3e", x + 66, 74, 14, 146);
      for (let k = 0; k < 4; k++) {
        g.fillStyle = k % 2 ? "#8fbf8a" : "#5f9b78";
        g.beginPath();
        g.arc(x + 20 + ((k * 53 + col * 29) % 102), 44 + ((k * 43 + col * 17) % 46), 24, 0, Math.PI * 2);
        g.fill();
      }
      rect("#c9b58b", x + 8, 164, 130, 8);
    }
    rect("#b9c2c7", 0, 216, 512, 6);
    text("窓辺の木立", 256, 248, 22, "#35543f", 300);
  });
  // Three 256 x 320 poster designs: night reading, hands & crafts, photographs & memory.
  const poster = (slot: number, draw: () => void) => {
    g.save();
    g.translate(512 + slot * 256, 256);
    draw();
    g.restore();
  };
  poster(0, () => {
    rect("#22343f", 0, 0, 256, 320);
    rect("#f3e2b3", 46, 66, 164, 168);
    rect("#22343f", 46, 66, 82, 168);
    rect("#22343f", 128, 66, 82, 168);
    for (let i = 0; i < 7; i++) {
      rect("#d8c391", 54, 78 + i * 22, 66, 3);
      rect("#d8c391", 136, 78 + i * 22, 66, 3);
    }
    g.fillStyle = "#ffe9a8";
    g.beginPath();
    g.arc(196, 52, 22, 0, Math.PI * 2);
    g.fill();
    text("夜の読書会", 128, 266, 30, "#f3e2b3");
    text("NIGHT READING", 128, 294, 16, "#f3e2b3");
  });
  poster(1, () => {
    rect("#f0e3c6", 0, 0, 256, 320);
    rect("#8a5a3b", 28, 34, 200, 156);
    for (let i = 0; i < 4; i++)
      for (let j = 0; j < 3; j++)
        rect((i + j) % 2 ? "#e7c98e" : "#c96f4f", 40 + i * 47, 48 + j * 46, 36, 34);
    rect("#2f6b5e", 28, 208, 200, 26);
    text("手しごと市", 128, 268, 34, "#58361f");
    text("HANDS & CRAFTS", 128, 295, 15, "#58361f");
  });
  poster(2, () => {
    rect("#d9d2c4", 0, 0, 256, 320);
    rect("#34475c", 0, 0, 256, 204);
    for (const [r, c] of [[86, "#34475c"], [74, "#e7dfcc"], [58, "#34475c"], [40, "#e7dfcc"], [22, "#34475c"]] as const) {
      g.fillStyle = c;
      g.beginPath();
      g.arc(128, 108, r, 0, Math.PI * 2);
      g.fill();
    }
    text("写真と記憶", 128, 252, 32, "#2c3b4c");
    text("PHOTOGRAPHS & MEMORY", 128, 281, 13, "#2c3b4c");
  });

  const parts: THREE.BufferGeometry[] = [];
  const mount = (u0: number, v0: number, uw: number, vh: number, east: number, north: number, height: number, yaw: number, width: number, h: number, depth: number) => {
    const origin = toRenderer(east, north, height);
    const angle = yaw * RAD;
    const add = (geometry: THREE.BufferGeometry, offset: number, left: number, top: number, w: number, th: number) => {
      const uv = geometry.getAttribute("uv");
      for (let i = 0; i < uv.count; i++) {
        uv.setXY(i, (left + w * uv.getX(i)) / canvas.width, 1 - (top + th * (1 - uv.getY(i))) / canvas.height);
      }
      geometry.translate(0, 0, offset).rotateY(angle).translate(origin.x, origin.y, origin.z);
      const plain = geometry.index ? geometry.toNonIndexed() : geometry;
      if (plain !== geometry) geometry.dispose();
      parts.push(plain);
    };
    add(new THREE.BoxGeometry(width, h, depth), depth / 2, u0 + 14, v0 + 14, uw - 28, vh - 28);
    add(new THREE.PlaneGeometry(width - 0.05, h - 0.05), depth + 0.002, u0 + 1, v0 + 1, uw - 2, vh - 2);
  };
  // Far west-facing wall, plane line E = 80.71 + 0.405 (N - 37.24), normal (-0.93, 0.38), yaw -112.2:
  // a row of four lit displays seen across the concourse from the stretch.
  for (const [slot, n] of [[0, 38.0], [1, 40.0], [2, 42.0], [3, 44.0]] as const)
    mount((slot % 3) * 512, slot < 3 ? 0 : 256, 512, 256, 80.71 + 0.405 * (n - 37.24), n, 29.85, -112.2, 1.9, 0.95, 0.05);
  // South corridor wall, normal (0.40, 0.92), yaw 156.5, two wall runs:
  // x 65.35–70.50 on N = 25.51 - 0.431 (x - 65.35) and x 78.27–84.00 on N = 26.75 - 0.431 (x - 78.27).
  mount(0, 0, 512, 256, 66.55, 25.51 - 0.431 * (66.55 - 65.35), 29.40, 156.5, 1.9, 0.95, 0.05);
  mount(512, 0, 512, 256, 68.75, 25.51 - 0.431 * (68.75 - 65.35), 29.40, 156.5, 1.9, 0.95, 0.05);
  mount(1024, 0, 512, 256, 79.80, 26.75 - 0.431 * (79.80 - 78.27), 29.25, 156.5, 1.9, 0.95, 0.05);
  mount(0, 256, 512, 256, 82.00, 26.75 - 0.431 * (82.00 - 78.27), 29.25, 156.5, 1.9, 0.95, 0.05);
  // New posters on the return-facing south-east faces of col_262, col_261 and col_260.
  mount(512, 256, 256, 320, 59.254, 36.392, 29.90, 66.7, 0.66, 0.84, 0.03);
  mount(768, 256, 256, 320, 54.122, 38.597, 29.90, 66.7, 0.66, 0.84, 0.03);
  mount(1024, 256, 256, 320, 48.966, 40.818, 29.90, 66.7, 0.66, 0.84, 0.03);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.MeshBasicMaterial({ map: texture, toneMapped: false });
  const displays = new THREE.Mesh(merge(THREE, parts), material);
  displays.name = "ikebukuro_east_concourse_displays";
  for (const part of parts.splice(0)) part.dispose();

  // Blue base skirts (0.70 m) with a steel cap rail on existing columns; each panel sits proud of the
  // surveyed face (0.03 m on the square columns; on the kit columns it clears the dark 0.41 m pier sleeve
  // that dressPierSleeves adds in dressed halls: that sleeve is scaled from (body_m / 2 - cornerInset) with
  // a 0.012 m box oversize, so its outside is (axis / 2 + 0.02) * 0.311 / 0.2912132; the blue face stands
  // 4 mm beyond that and the steel cap 15 mm beyond the blue).
  const skirtParts: THREE.BufferGeometry[] = [];
  const navy = new THREE.Color("#1b4a7a");
  const SUP = new THREE.Color("#b9c2c7");
  const painted = (east: number, north: number, baseZ: number, rotation: number, halfW: number, halfD: number, skip: readonly string[]) => {
    // Side panels in the column's local frame: local east runs along (cos r, sin r), local north along (-sin r, cos r).
    const r = rotation * RAD;
    const origin = toRenderer(east, north, 0);
    const slab = (colour: THREE.Color, sx: number, sh: number, thickness: number, lx: number, ly: number, zc: number) => {
      const box = new THREE.BoxGeometry(sx, sh, thickness).translate(lx, 0, -ly).rotateY(r).translate(origin.x, origin.y + zc, origin.z);
      const plain = box.index ? box.toNonIndexed() : box;
      if (plain !== box) box.dispose();
      const count = plain.getAttribute("position").count;
      const colours = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) colour.toArray(colours, i * 3);
      plain.setAttribute("color", new THREE.BufferAttribute(colours, 3));
      skirtParts.push(plain);
    };
    for (const [zc, sh, t, colour] of [[baseZ + 0.35, 0.70, 0.03, navy], [baseZ + 0.7225, 0.045, 0.045, SUP]] as const) {
      // Each pair runs to the other side's outer face, so the corners are solid at both heights.
      if (!skip.includes("+x")) slab(colour, t, sh, (halfD + t) * 2, halfW + t / 2, 0, zc);
      if (!skip.includes("-x")) slab(colour, t, sh, (halfD + t) * 2, -(halfW + t / 2), 0, zc);
      if (!skip.includes("+y")) slab(colour, (halfW + t) * 2, sh, t, 0, halfD + t / 2, zc);
      if (!skip.includes("-y")) slab(colour, (halfW + t) * 2, sh, t, 0, -(halfD + t / 2), zc);
    }
  };
  // Square columns col_260–262 (base 28.49). col_263, the turning column, keeps its original grey base on
  // all four faces: any skirt there would encroach on its protected north passage clearance.
  for (const [east, north, rotation, width, depth, skip] of [
    [48.406, 41.058, 66.75, 1.345, 1.218, []],
    [53.563, 38.838, 66.71, 1.346, 1.218, []],
    [58.694, 36.632, 66.75, 1.345, 1.218, []],
  ] as const) {
    painted(east, north, 28.49, rotation, width / 2, depth / 2, skip);
  }
  // Sleeve-clad kit columns along the stretch. painted() takes the inner half of each panel; adding its
  // 0.03 m thickness gives the blue outside, so subtract that: kitHalf(axis / 2) = outer - 0.03.
  const KIT_OUTER_SCALE = 0.311 / (0.3 - 0.03 * (1 - Math.SQRT1_2));
  const kitHalf = (axisHalf: number) => KIT_OUTER_SCALE * (axisHalf + 0.02) + 0.004 - 0.03;
  for (const [east, north, rotation, width, depth, baseZ] of [
    [88.854, 24.230, 156.75, 0.897, 0.808, 27.79],
    [91.882, 31.444, 66.09, 0.956, 0.956, 27.79],
    [73.869, 28.288, 156.74, 0.861, 0.594, 28.205],
    [75.504, 32.260, 156.71, 0.860, 0.595, 28.208],
    [80.244, 30.222, 156.72, 0.951, 0.618, 28.001],
    [82.768, 35.983, 64.40, 0.807, 0.807, 28.002],
    [87.446, 33.635, 63.57, 0.963, 0.963, 27.79],
  ] as const) {
    painted(east, north, baseZ, rotation, kitHalf(width / 2), kitHalf(depth / 2), []);
  }
  const skirtMaterial = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  const skirts = new THREE.Mesh(merge(THREE, skirtParts), skirtMaterial);
  skirts.name = "ikebukuro_east_concourse_column_bases";
  for (const part of skirtParts.splice(0)) part.dispose();
  const group = new THREE.Group();
  group.name = "ikebukuro_east_concourse";
  group.add(displays, skirts);
  return { group, dispose: () => {
    displays.geometry.dispose();
    material.dispose();
    texture.dispose();
    skirts.geometry.dispose();
    skirtMaterial.dispose();
  } };
}

function merge(THREE: ThreeNS, parts: THREE.BufferGeometry[]) {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const colours: number[] = [];
  const tinted = parts.every(p => p.getAttribute("color"));
  for (const p of parts) {
    const pos = p.getAttribute("position"), nor = p.getAttribute("normal"), uv = p.getAttribute("uv"), col = p.getAttribute("color");
    for (let i = 0; i < pos.count; i++) {
      positions.push(pos.getX(i), pos.getY(i), pos.getZ(i));
      normals.push(nor.getX(i), nor.getY(i), nor.getZ(i));
      uvs.push(uv.getX(i), uv.getY(i));
      if (tinted) colours.push(col.getX(i), col.getY(i), col.getZ(i));
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  if (tinted) geometry.setAttribute("color", new THREE.Float32BufferAttribute(colours, 3));
  return geometry;
}