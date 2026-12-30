// SPDX-License-Identifier: Apache-2.0
// East concourse dressing, P1 stretch s≈70–120 m (x 45–89). JRE Media IMG_1493/1494/1496/1498 and
// otoku-info100 ikebukuro-35-exit, viewed 2026-12-31 JST: blue column bases, framed displays, lit boards.
// Art and finishes are illustrative originals.
import * as THREE from "three";

type ThreeNS = typeof THREE;
type Vec = { x: number; y: number; z: number };

const RAD = Math.PI / 180;

/** Square columns col_260–263: blue base skirt and steel cap rail, plus an east-concourse direction board
 * and three new poster designs. Owns its geometry, material and texture. */
export function buildEastConcourse(THREE: ThreeNS, toRenderer: (x: number, y: number, z: number) => Vec) {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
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
  rect("#3a4a4c", 0, 0, 1024, 640);
  // Direction board, 512 x 256 region: B1 east concourse, 34/35 exits ahead, stairs at the far end.
  rect("#eceae2", 0, 0, 512, 256);
  rect("#1f4a66", 0, 0, 512, 62);
  text("B1 東口コンコース", 220, 28, 26, "#ffffff", 400);
  text("EAST CONCOURSE", 220, 51, 15, "#ffffff", 400);
  rect("#1f4a66", 462, 12, 38, 38);
  text("→", 481, 42, 30, "#ffffff", 40);
  rect("#a9bcb8", 46, 118, 330, 22);
  rect("#a9bcb8", 258, 118, 22, 78);
  rect("#e4bd57", 220, 176, 60, 32);
  text("34", 250, 200, 20, "#292e32", 56);
  rect("#e4bd57", 400, 112, 60, 32);
  text("35", 430, 136, 20, "#292e32", 56);
  rect("#aa4741", 88, 170, 16, 16);
  text("現在地  •  You are here", 170, 214, 14, "#244b61", 190);
  text("出口 34・35 はこの先", 120, 234, 13, "#244b61", 200);
  text("44", 120, 108, 13, "#5b6666");
  text("EAST HALL", 430, 168, 12, "#5b6666", 120);
  // Three new poster designs, 256 x 320 cells.
  const cell = (slot: number, draw: (x: number) => void) => {
    const x = 512 + slot * 256;
    g.save();
    g.translate(x, 0);
    draw(0);
    g.restore();
  };
  cell(0, () => {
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
  cell(1, () => {
    rect("#f0e3c6", 0, 0, 256, 320);
    rect("#8a5a3b", 28, 34, 200, 156);
    for (let i = 0; i < 4; i++)
      for (let j = 0; j < 3; j++)
        rect((i + j) % 2 ? "#e7c98e" : "#c96f4f", 40 + i * 47, 48 + j * 46, 36, 34);
    rect("#2f6b5e", 28, 208, 200, 26);
    text("手しごと市", 128, 268, 34, "#58361f");
    text("HANDS & CRAFTS", 128, 295, 15, "#58361f");
  });
  cell(2, () => {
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
  const mount = (left: number, top: number, w: number, h: number, x: number, y: number, z: number, yaw: number, width: number, height: number, depth: number) => {
    const origin = toRenderer(x, y, z);
    const angle = yaw * RAD;
    const add = (geometry: THREE.BufferGeometry, offset: number, u0: number, v0: number, uw: number, vh: number) => {
      const uv = geometry.getAttribute("uv");
      for (let i = 0; i < uv.count; i++) {
        uv.setXY(i, (u0 + uw * uv.getX(i)) / canvas.width, 1 - (v0 + vh * (1 - uv.getY(i))) / canvas.height);
      }
      geometry.translate(0, 0, offset).rotateY(angle).translate(origin.x, origin.y, origin.z);
      const plain = geometry.index ? geometry.toNonIndexed() : geometry;
      if (plain !== geometry) geometry.dispose();
      parts.push(plain);
    };
    add(new THREE.BoxGeometry(width, height, depth), depth / 2, left + 14, top + 14, w - 28, h - 28);
    add(new THREE.PlaneGeometry(width - 0.05, height - 0.05), depth + 0.002, left + 1, top + 1, w - 2, h - 2);
  };
  // Oblique west-facing wall x≈81.3, north 38.8: wide direction board seen from the stretch.
  mount(0, 0, 512, 256, 81.35, 38.82, 29.88, -112, 2.6, 1.3, 0.06);
  // New designs on the return-facing (south-east) faces of col_262, col_261, col_260.
  mount(512, 0, 256, 320, 59.253, 36.391, 29.90, 66.7, 0.66, 0.84, 0.03);
  mount(768, 0, 256, 320, 54.122, 38.597, 29.90, 66.7, 0.66, 0.84, 0.03);
  mount(512, 320, 256, 320, 48.965, 40.817, 29.90, 66.7, 0.66, 0.84, 0.03);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.MeshBasicMaterial({ map: texture, toneMapped: false });
  const board = new THREE.Mesh(merge(THREE, parts), material);
  board.name = "ikebukuro_east_concourse_board";
  for (const part of parts.splice(0)) part.dispose();

  // Blue base skirts with a steel cap rail on the four square columns the sleeve kit cannot scale to.
  const skirtParts: THREE.BufferGeometry[] = [];
  const painted = (indexed: THREE.BufferGeometry, colour: THREE.Color, x: number, y: number, z: number, angle: number) => {
    const geometry = indexed.toNonIndexed();
    indexed.dispose();
    const count = geometry.getAttribute("position").count;
    const colours = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) colour.toArray(colours, i * 3);
    geometry.setAttribute("color", new THREE.BufferAttribute(colours, 3));
    const origin = toRenderer(x, y, z);
    geometry.rotateY(angle * RAD).translate(origin.x, origin.y, origin.z);
    skirtParts.push(geometry);
  };
  const navy = new THREE.Color("#1b4a7a");
  const steel = new THREE.Color("#b9c2c7");
  for (const [x, y, rotation, width, depth] of [
    [48.406, 41.058, 66.75, 1.345, 1.218],
    [53.563, 38.838, 66.71, 1.346, 1.218],
    [58.694, 36.632, 66.75, 1.345, 1.218],
    [63.799, 34.435, 66.70, 1.345, 1.218],
  ] as const) {
    painted(new THREE.BoxGeometry(width + 0.06, 0.70, depth + 0.06), navy, x, 28.84, y, rotation);
    painted(new THREE.BoxGeometry(width + 0.075, 0.045, depth + 0.075), steel, x, 29.2125, y, rotation);
  }
  const skirts = new THREE.Mesh(merge(THREE, skirtParts), new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }));
  skirts.name = "ikebukuro_east_concourse_column_bases";
  const skirtMaterial = skirts.material as THREE.MeshBasicMaterial;
  for (const part of skirtParts.splice(0)) part.dispose();
  const group = new THREE.Group();
  group.name = "ikebukuro_east_concourse";
  group.add(board, skirts);
  return { group, dispose: () => {
    board.geometry.dispose();
    material.dispose();
    texture.dispose();
    skirts.geometry.dispose();
    skirtMaterial.dispose();
  } };
}

function merge(THREE: ThreeNS, parts: THREE.BufferGeometry[]) {
  // Inline merge of non-indexed geometries that share position/normal/uv(/color).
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