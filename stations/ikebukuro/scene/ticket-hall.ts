// SPDX-License-Identifier: Apache-2.0
// Central 2 ticket-sales hall, P2 (station scene loop 2026-12-31 JST): a three-machine ticket bank and one
// adjoining information face against the diagonal solid wall E -27.2..-24.0, N 85.198..83.822 (yaw -23.3 deg),
// plus a physical orientation-cue panel attached to the public face of sign-c_g2-g_jr_c2__c_g2-r.
// Machines reuse the library piece gteki_ticket_kiosk (GTEki contributors, CC BY 4.0) through the station kit;
// the header, screens, panels, info face and cue are original GTEki art (illustrative, non-directional
// placement; no ticket, fare or route promise). Visual only: no collider, not in walkable, not in the walk graph.
import type * as Three from "three";
import { markAstraShell, type SceneContext } from "@gteki/scene-api";
import { FONT, type SignLayout } from "./signs.ts";
import { mergeByMaterial, pieceUri, visibleParts, type KitManifest } from "./kit.ts";
import kitManifest from "./kit/kit.json";

type ThreeNS = typeof Three;
const RAD = Math.PI / 180;
const KIOSK = "gteki_ticket_kiosk";
const TARGET_SIGN = "sign-c_g2-g_jr_c2__c_g2-r";
// Front face content of TARGET_SIGN is 1.7533 m wide (526 px at 300 px/m), centred on the sign; the housing
// from signs.layouts is 5.4333 m wide, so the blank right strip runs from +0.8767 m to +2.7167 m.
const FRONT_HALF_W = 0.8767;
// Wall face line along the bank: N = 85.112 - 0.43 (E + 27); the bank centre sits at E = -25.6.
const BANK_E = -25.6;
const WALL_SLOPE = -0.43;
// Perpendicular unit normal of the wall pointing south-west (toward the walkway): E = cos, N = sin.
const WALL_N_E = -0.3951, WALL_N_N = -0.9188;
const BANK_YAW = -23.27 * RAD; // local +X along the wall eastward, local +Z out of the wall (south-west)
const CANVAS_W = 2048, CANVAS_H = 1024;
// Cue panel 0.66 x 0.34 m at scale 1, flush against the front face's right edge so the whole cue sits in the
// phone's visible strip (x 255-380, y 103-155 at 390x844); its atlas slot keeps the same aspect.
const CUE_W = 0.66, CUE_H = 0.34;
const SLOTS = {
  header: [0, 0, 1536, 224],
  screens: [[0, 240, 400, 296], [400, 240, 400, 296], [800, 240, 400, 296]],
  panels: [[0, 552, 360, 200], [360, 552, 360, 200], [720, 552, 360, 200]],
  info: [1560, 0, 340, 440],
  cue: [0, 764, 466, 240],
} as const;

const LAMP_NAME = /(?<![a-z0-9])(led|strip|lamp|light|lit|diffuser|emit)/;
const ALLOY_NAME = /steel|rail|trim|alloy|metal|chrome|stainless|handrail|housing/;

/** Diffuse lift for the imported kiosk's non-emissive finishes (the station hemisphere is dim). */
function liftDiffuse(m: Three.MeshStandardMaterial): void {
  if (m.emissive.getHex() !== 0) return;
  m.emissive.copy(m.color);
  m.emissiveIntensity = 0.69;
  const name = m.name.toLowerCase();
  if (LAMP_NAME.test(name) && !/housing|fixture|frame|case/.test(name)) return;
  markAstraShell(m, { finish: m.metalness > 0.5 || ALLOY_NAME.test(name) ? "alloy" : "paint" });
}

function paintSheet() {
  const canvas = document.createElement("canvas");
  canvas.width = CANVAS_W;
  canvas.height = CANVAS_H;
  const g = canvas.getContext("2d")!;
  const rect = (col: string, x: number, y: number, w: number, h: number) => { g.fillStyle = col; g.fillRect(x, y, w, h); };
  const round = (col: string, x: number, y: number, w: number, h: number, r: number) => {
    g.fillStyle = col;
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
    g.fill();
  };
  const text = (s: string, x: number, y: number, size: number, col: string, align: CanvasTextAlign = "center", max = 9999, weight = "bold") => {
    g.textAlign = align;
    g.textBaseline = "alphabetic";
    g.font = `${weight} ${size}px ${FONT}`;
    g.fillStyle = col;
    g.fillText(s, x, y, max);
  };
  // Original ticket pictogram: a rounded ticket with a perforation and a notch.
  const ticket = (cx: number, cy: number, w: number, h: number, col: string, notch: string) => {
    g.save();
    g.translate(cx, cy);
    g.rotate(-10 * RAD);
    round(col, -w / 2, -h / 2, w, h, h * 0.16);
    g.fillStyle = notch;
    g.fillRect(w * 0.16, -h / 2, Math.max(2, w * 0.02), h);
    for (let i = 0; i < 3; i++) g.fillRect(-w * 0.34, -h * 0.24 + i * h * 0.24, w * 0.34, Math.max(2, h * 0.06));
    g.beginPath();
    g.arc(-w / 2, 0, h * 0.09, -Math.PI / 2, Math.PI / 2);
    g.fill();
    g.restore();
  };

  rect("#101418", 0, 0, CANVAS_W, CANVAS_H);

  // Header lightbox: ivory lit fascia, deep green type, きっぷ / Tickets.
  {
    const [x, y, w, h] = SLOTS.header;
    const grad = g.createLinearGradient(0, y, 0, y + h);
    grad.addColorStop(0, "#fbf7ec");
    grad.addColorStop(1, "#ece4d2");
    g.fillStyle = grad;
    g.fillRect(x, y, w, h);
    rect("#155c43", x, y, w, 12);
    rect("#155c43", x, y + h - 12, w, 12);
    ticket(x + 190, y + h / 2, 230, 122, "#17694a", "#fbf7ec");
    rect("#cdbf9f", x + 420, y + 30, 4, h - 60);
    text("きっぷ", x + 820, y + 150, 150, "#124a37", "center", 620);
    text("Tickets", x + 1290, y + 148, 112, "#1c222b", "center", 420);
    rect("#d08a2b", x + 440, y + 172, 1056, 10);
  }

  // Three luminous machine screens, each with its own colour and layout.
  const screen = (slot: number, bg: string, headCol: string, body: () => void) => {
    const [x, y, w, h] = SLOTS.screens[slot]!;
    g.save();
    g.beginPath();
    g.rect(x, y, w, h);
    g.clip();
    g.translate(x, y);
    rect(bg, 0, 0, w, h);
    rect(headCol, 0, 0, w, 70);
    text("きっぷ", 22, 52, 40, "#ffffff", "left", 160);
    text("Tickets", w - 20, 50, 32, "#ffffff", "right", 160, "600");
    body();
    g.restore();
  };
  // A: warm counter tiles.
  screen(0, "#102a4c", "#d98a12", () => {
    rect("#f5efe0", 18, 86, 168, 188);
    round("#1f6b4a", 30, 98, 62, 54, 8);
    round("#23508c", 30, 164, 62, 44, 8);
    round("#b4681a", 30, 220, 62, 42, 8);
    rect("#c9c2ad", 108, 102, 64, 10);
    rect("#c9c2ad", 108, 122, 46, 10);
    rect("#c9c2ad", 108, 168, 64, 10);
    rect("#c9c2ad", 108, 188, 52, 10);
    rect("#c9c2ad", 108, 224, 60, 10);
    for (let i = 0; i < 3; i++) {
      round("#ffd200", 206, 92 + i * 64, 172, 50, 10);
      text(["きっぷ", "きっぷ", "IC"][i]!, 292, 128 + i * 64, 34, "#151515", "center", 140);
    }
  });
  // B: route-bar diagram on teal.
  screen(1, "#0d3d3c", "#0b6b62", () => {
    rect("#0f4f4c", 0, 70, 400, 226);
    g.strokeStyle = "#ffffff";
    g.lineWidth = 8;
    g.beginPath();
    g.moveTo(34, 160);
    g.lineTo(366, 160);
    g.stroke();
    g.beginPath();
    g.moveTo(200, 160);
    g.lineTo(200, 250);
    g.lineTo(330, 250);
    g.stroke();
    for (const [cx, cy, c] of [[70, 160, "#ffd200"], [150, 160, "#ffffff"], [230, 160, "#ffd200"], [310, 160, "#ffffff"], [200, 250, "#ffd200"], [330, 250, "#ffffff"]] as const) {
      g.fillStyle = c;
      g.beginPath();
      g.arc(cx, cy, 15, 0, Math.PI * 2);
      g.fill();
    }
    round("#d98a12", 24, 276, 160, 46, 10);
    round("#1f6b4a", 216, 276, 160, 46, 10);
    text("きっぷ", 104, 309, 30, "#ffffff", "center", 140);
    text("Tickets", 296, 309, 28, "#ffffff", "center", 140);
  });
  // C: IC card on indigo.
  screen(2, "#1c1a4c", "#3a2f9c", () => {
    round("#f4f1e8", 60, 96, 280, 176, 18);
    round("#c9b46e", 92, 126, 62, 48, 8);
    rect("#9a9a9a", 100, 136, 46, 6);
    rect("#9a9a9a", 100, 150, 46, 6);
    rect("#2b2b3a", 60, 232, 280, 14);
    for (let i = 0; i < 4; i++) rect("#6a6aa8", 86 + i * 62, 262, 44, 10);
    round("#ffd200", 60, 314, 280, 54, 12);
    text("IC", 200, 354, 40, "#151515", "center", 120);
  });

  // Strong front panels above the counter, one colour per machine.
  const panel = (slot: number, bg: string, accent: string) => {
    const [x, y, w, h] = SLOTS.panels[slot]!;
    rect(bg, x, y, w, h);
    rect(accent, x, y, w, 16);
    ticket(x + 78, y + h / 2 + 8, 110, 62, "#ffffff", bg);
    text("きっぷ", x + 240, y + 122, 58, "#ffffff", "center", 190);
    text("Tickets", x + 240, y + 164, 34, "#eef2f0", "center", 180, "600");
  };
  panel(0, "#17694a", "#ffd200");
  panel(1, "#1b3f70", "#ffd200");
  panel(2, "#b4681a", "#fff3d0");

  // Adjoining information face: lit notice board, "i" disc and an abstract line diagram.
  {
    const [x, y, w, h] = SLOTS.info;
    rect("#0f3b59", x, y, w, h);
    rect("#ffd200", x, y, w, 14);
    g.fillStyle = "#ffffff";
    g.beginPath();
    g.arc(x + w / 2, y + 118, 74, 0, Math.PI * 2);
    g.fill();
    text("i", x + w / 2, y + 158, 132, "#0f3b59", "center", 120);
    text("ご案内", x + w / 2, y + 264, 60, "#ffffff", "center", 270);
    text("Information", x + w / 2, y + 316, 36, "#cfe1ec", "center", 270, "600");
    g.strokeStyle = "#9fc6de";
    g.lineWidth = 6;
    g.beginPath();
    g.moveTo(x + 44, y + 372);
    g.lineTo(x + w - 44, y + 372);
    g.stroke();
    for (const cx of [70, 170, 270]) {
      g.fillStyle = cx === 170 ? "#ffd200" : "#ffffff";
      g.beginPath();
      g.arc(x + cx, y + 372, 12, 0, Math.PI * 2);
      g.fill();
    }
    rect("#1a5d82", x + 44, y + 404, w - 88, 8);
  }

  // Orientation cue for the sign housing: two stacked bilingual rows, left-aligned toward Central 2 so the whole
  // cue reads in the phone's visible strip: ticket side (left), East Exit (right).
  {
    const [x, y, w, h] = SLOTS.cue;
    rect("#1c222b", x, y, w, h);
    rect("#2b3340", x, y, w, 8);
    rect("#4a5361", x, y + h / 2, w, 4);
    const row = (cy: number, side: string, ja: string, en: string) => {
      round("#ffd200", x + 14, cy - 38, 80, 76, 12);
      text(side, x + 54, cy + 22, 60, "#151515", "center", 64);
      text(ja, x + 108, cy + 22, 60, "#ffffff", "left", 190);
      text(en, x + w - 14, cy + 15, 42, "#cfd6df", "right", 165, "600");
    };
    row(y + 64, "左", "きっぷ", "Tickets");
    row(y + 182, "右", "東口", "East Exit");
  }
  return canvas;
}

export async function install(
  ctx: SceneContext, root: Three.Group, layouts: readonly SignLayout[], env: Three.Texture,
): Promise<() => void> {
  const { THREE } = ctx;
  const low = ctx.quality === "low";
  const R = (x: number, y: number, z: number) => new THREE.Vector3(...ctx.enuToRenderer({ x, y, z }));
  const up = new THREE.Vector3(0, 1, 0);
  const uri = pieceUri(kitManifest as unknown as KitManifest, KIOSK, low);
  if (ctx.assetUrl(uri) === null) {
    console.warn(`[ikebukuro] ticket hall: ${uri} is not in the station folder; skipping`);
    return () => {};
  }
  let kioskParts: ReturnType<typeof visibleParts>;
  try {
    const gltf = await ctx.loadGlb(uri);
    kioskParts = visibleParts(THREE, gltf);
    if (!kioskParts.length) throw new Error("no visible mesh");
  } catch (err) {
    console.warn(`[ikebukuro] ticket hall: ${KIOSK}: ${err instanceof Error ? err.message : String(err)}; skipping`);
    return () => {};
  }
  const owned = new Set<{ dispose(): void }>();

  const canvas = paintSheet();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const artMaterial = new THREE.MeshBasicMaterial({ map: texture, toneMapped: false });
  owned.add(texture).add(artMaterial);

  // Bank frame: origin on the floor 0.05 m off the wall face, +X along the wall, +Z out of the wall.
  const wallN = 85.112 + WALL_SLOPE * (BANK_E + 27);
  const origin = R(BANK_E + WALL_N_E * 0.05, wallN - 0.05 + WALL_N_N * 0.05, 27.91);
  const bankM = new THREE.Matrix4().compose(origin, new THREE.Quaternion().setFromAxisAngle(up, BANK_YAW), new THREE.Vector3(1, 1, 1));
  const local = (lx: number, ly: number, lz: number) => bankM.clone().multiply(new THREE.Matrix4().makeTranslation(lx, ly, lz));

  const texParts: Three.BufferGeometry[] = [];
  const paintParts: Three.BufferGeometry[] = [];
  const quad = (w: number, h: number, matrix: Three.Matrix4, [u0, v0, uw, vh]: readonly [number, number, number, number]) => {
    const geo = new THREE.PlaneGeometry(w, h);
    const uv = geo.getAttribute("uv");
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, (u0 + uw * uv.getX(i)) / CANVAS_W, 1 - (v0 + vh * (1 - uv.getY(i))) / CANVAS_H);
    }
    geo.applyMatrix4(matrix);
    const plain = geo.index ? geo.toNonIndexed() : geo;
    if (plain !== geo) geo.dispose();
    texParts.push(plain);
  };
  const box = (colour: string, w: number, h: number, d: number, matrix: Three.Matrix4) => {
    const geo = new THREE.BoxGeometry(w, h, d);
    geo.applyMatrix4(matrix);
    const plain = geo.index ? geo.toNonIndexed() : geo;
    if (plain !== geo) geo.dispose();
    const tint = new THREE.Color(colour);
    const count = plain.getAttribute("position").count;
    const colours = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) tint.toArray(colours, i * 3);
    plain.setAttribute("color", new THREE.BufferAttribute(colours, 3));
    paintParts.push(plain);
  };
  const bay = (lx: number, ly: number, lz: number, w: number, h: number, d: number, colour: string) =>
    box(colour, w, h, d, local(lx, ly, lz));

  // Kiosk bank: three library machines at 0.72 m pitch (local x -1.08, -0.36, +0.36), backs 0.02 m off the frame.
  const kioskX = [-1.08, -0.36, 0.36] as const;
  const kioskPartsWorld = kioskX.flatMap((cx) => kioskParts.map((part) => ({ ...part, matrix: local(cx, 0, 0.02).multiply(part.matrix) })));
  const kioskBatches = mergeByMaterial(THREE, kioskPartsWorld);
  for (const { material, geometry } of kioskBatches) {
    owned.add(geometry).add(material);
    const m = material as Three.MeshStandardMaterial;
    for (const map of [m.map, m.aoMap, m.emissiveMap, m.normalMap, m.roughnessMap, m.metalnessMap]) if (map) owned.add(map);
    m.roughness = Math.max(m.roughness, 0.56);
    if (m.transparent) continue;
    liftDiffuse(m);
  }

  // Structure: back panel, end cheeks, bay dividers, header shell, counter, info-bay housing.
  bay(0, 1.14, 0.005, 3.0, 2.28, 0.03, "#1a1f25");
  bay(-1.47, 0.90, 0.38, 0.06, 1.80, 0.72, "#1d2a33");
  bay(1.47, 0.90, 0.38, 0.06, 1.80, 0.72, "#1d2a33");
  for (const dx of [-0.72, 0, 0.72]) bay(dx, 0.90, 0.70, 0.05, 1.80, 0.08, "#23282e");
  bay(0, 2.04, 0.32, 3.0, 0.48, 0.60, "#155c43");
  bay(1.08, 0.90, 0.38, 0.70, 1.80, 0.52, "#123449");
  bay(0, 0.42, 0.76, 2.9, 0.84, 0.16, "#17473a");
  bay(0, 0.86, 0.77, 2.98, 0.04, 0.24, "#b9c2c7");

  // Lit faces.
  quad(2.86, 0.40, local(0, 2.04, 0.626), SLOTS.header);
  quad(0.62, 0.80, local(1.08, 1.34, 0.645), SLOTS.info);
  kioskX.forEach((cx, i) => {
    quad(0.54, 0.40, local(cx, 1.51, 0.627), SLOTS.screens[i]!);
    quad(0.64, 0.36, local(cx, 1.10, 0.681), SLOTS.panels[i]!);
  });

  // Orientation cue physically attached to the public face of the Central 2 sign, in its blank right strip.
  const layout = layouts.find((l) => l.id === TARGET_SIGN);
  if (layout) {
    const f = R(layout.facing.x, layout.facing.y, 0).sub(R(0, 0, 0));
    const signM = new THREE.Matrix4().compose(R(layout.position.x, layout.position.y, layout.position.z),
      new THREE.Quaternion().setFromAxisAngle(up, Math.atan2(f.x, f.z)),
      new THREE.Vector3(layout.scale, layout.scale, layout.scale));
    const scale = layout.scale;
    const housingHalf = (layout.widthM / 2);
    const frontHalf = FRONT_HALF_W * scale;
    const blank = housingHalf - frontHalf;
    if (blank > CUE_W * scale + 0.06 * scale) {
      const cueW = CUE_W * scale;
      const cueH = CUE_H * scale;
      // Housing left edge flush with the front face's right edge; the 3 cm rim starts at the face edge.
      const cx = frontHalf + (cueW + 0.06 * scale) / 2;
      box("#1c222b", cueW + 0.06 * scale, cueH + 0.04 * scale, 0.03 * scale, signM.clone().multiply(new THREE.Matrix4().makeTranslation(cx, 0, 0.044 * scale)));
      quad(cueW, cueH, signM.clone().multiply(new THREE.Matrix4().makeTranslation(cx, 0, 0.0595 * scale)), SLOTS.cue);
    }
  }

  const art = new THREE.Mesh(merge(THREE, texParts, false), artMaterial);
  art.name = "ikebukuro_ticket_hall_faces";
  art.userData = { gteki_role: "dressing" };
  for (const part of texParts.splice(0)) part.dispose();
  const paintMaterial = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  const paint = new THREE.Mesh(merge(THREE, paintParts, true), paintMaterial);
  paint.name = "ikebukuro_ticket_hall_frame";
  paint.userData = { gteki_role: "dressing" };
  for (const part of paintParts.splice(0)) part.dispose();
  owned.add(art.geometry).add(paint.geometry).add(paintMaterial);

  const group = new THREE.Group();
  group.name = "ikebukuro_ticket_hall";
  group.userData = { gteki_role: "dressing", gteki_shadow: "none" };
  group.add(paint);
  for (const { geometry, material } of kioskBatches) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = `ikebukuro_ticket_kiosk_${(material as Three.Material).name || "part"}`;
    mesh.userData = { gteki_role: "dressing" };
    group.add(mesh);
  }
  group.add(art);
  root.add(group);
  void env;
  return () => {
    root.remove(group);
    for (const part of kioskParts) owned.add(part.geometry);
    for (const r of owned) r.dispose();
    owned.clear();
  };
}

function merge(THREE: ThreeNS, parts: Three.BufferGeometry[], tinted: boolean) {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const colours: number[] = [];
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