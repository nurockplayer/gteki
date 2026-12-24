/**
 * GTEki overhead identification lightbox above the real Toei Oedo Shinjuku (E27) B1 gate 1 passage.
 *
 * Original GTEki design, not a replica of on-site signage and without operator logos: charcoal casing, a slim warm
 * bottom diffuser, a thin GTEki Oedo magenta line (not an official colour, OD-29), an outlined E 27 badge and the
 * station, line and gate words only. Anchored to the source gate line (`layout.gates`, never a POI average) and
 * facing the verified unpaid approach (the gate POI connector). Its exact pose is a visual approximation, not
 * surveyed. Render only: two draws in the B1 level group; no collider, camera blocker, graph, POI or routing input.
 * Not mounted when no candidate clears the head band, roof, walls, boards, built fittings and the hero sightline.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { StationBundle } from "@gteki/schema";
import { WALKER_BODY } from "@gteki/scene-api";
import type { BuiltStation } from "./build.ts";
import { IDENTITY_SIZE } from "./identity.ts";
import { pointInRings, soffitHeight, type XY, type XYZ } from "./layout.ts";
import { OEDO_MAGENTA } from "./palette.ts";
import { SIGN_FONT_STACK } from "./textures.ts";
import { stableHypot } from "./stable-hypot.ts";

export const GATE_LINTEL_EDGE = "e:80b372f586204d5cbe5769beffcfbf56";
/** First-person hero view on the unpaid side: ENU floor point and compass heading. */
export const GATE_LINTEL_HERO = { x: -45.93, y: 178.07, z: -7.8, headingDeg: 106 } as const;
export const GATE_LINTEL_SIZE = { height: 0.5, depth: 0.12, minClearM: 2.12, roofGapM: 0.06, maxRodM: 1.2 } as const;
export const GATE_LINTEL_TEXT = { ja: "新宿駅", sub: "大江戸線 改札", en: "Shinjuku / Oedo Line · Ticket Gates", letter: "E", number: "27" } as const;
const GENERATED = "GTEki gate identification lightbox (original design, not operator signage; placement is a visual approximation)";
// Widest that clears first (≤ 2.5 m). Along the facing: negative is past the gate line, within the ~1.5 m machine run.
const WIDTHS = [2.4, 2.2, 2.0, 1.8, 1.6, 1.4, 1.2], ALONG = [-0.75, -0.6, -0.9, -0.45], BOTTOMS = [2.3, 2.2, 2.4];
const H2 = GATE_LINTEL_SIZE.height / 2, FACE_TOP = H2 - 0.02, ROD = 0.36;
const RING_EDGES = [[0, 1], [1, 2], [2, 3], [3, 0], [0, 2], [1, 3]] as const;

export interface GateLintelPlacement {
  floorId: string; floorZ: number; center: XYZ; facing: XY; across: XY; width: number; bottomZ: number; topZ: number;
  rods: { offset: number; topZ: number }[]; hero: { distanceM: number; bearingDeg: number; topElevationDeg: number };
}

const dot = (a: XY, b: XY) => a.x * b.x + a.y * b.y;
/** Parameter on p→q where it crosses a→b, else -1. */
function cross(p: XY, q: XY, a: XY, b: XY) {
  const rx = q.x - p.x, ry = q.y - p.y, sx = b.x - a.x, sy = b.y - a.y, den = rx * sy - ry * sx;
  if (Math.abs(den) < 1e-9) return -1;
  const t = ((a.x - p.x) * sy - (a.y - p.y) * sx) / den, u = ((a.x - p.x) * ry - (a.y - p.y) * rx) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : -1;
}
function pointSeg(p: XY, a: XY, b: XY) {
  const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
  return stableHypot(p.x - a.x - dx * t, p.y - a.y - dy * t);
}
const segDist = (a: XY, b: XY, c: XY, d: XY) => cross(a, b, c, d) >= 0 ? 0 : Math.min(pointSeg(a, c, d), pointSeg(b, c, d), pointSeg(c, a, b), pointSeg(d, a, b));

type Host = Pick<BuiltStation, "layout" | "world" | "levelGroups" | "signs" | "identityBoards">;

/** First clear pose above the source gate line, or null. `extra` are built fittings not yet in the level group. */
export function gateLintelPlacement(host: Host, bundle: StationBundle, extra: (THREE.Object3D | null | undefined)[] = []): GateLintelPlacement | null {
  const { layout, world } = host;
  const gate = layout.gates.find((g) => g.edgeId === GATE_LINTEL_EDGE), edge = bundle.edges.find((e) => e.id === GATE_LINTEL_EDGE);
  const level = gate && layout.levels.find((lv) => lv.label === "B1" && Math.abs(lv.z - gate.center.z) < 0.3);
  const group = level && host.levelGroups.get(level.floorId);
  if (!gate || !edge || edge.mode !== "gate" || !level || !group) return null;
  // Unpaid side: the endpoint that is a ticket-gate POI connector (the verified approach), cross-checked with fare slabs.
  const connectors = new Set(bundle.pois.filter((p) => p.category === "ticket_gate").flatMap((p) => p.connectorNodeIds));
  const unpaid = [edge.from, edge.to].filter((id) => connectors.has(id));
  const node = unpaid.length === 1 ? bundle.nodes.find((n) => n.id === unpaid[0]) : undefined;
  if (!node) return null;
  const side = Math.sign(dot({ x: node.position.x - gate.center.x, y: node.position.y - gate.center.y }, gate.dir));
  const fareAt = (s: number) => level.slabs.find((slab) => slab.fare && pointInRings({ x: gate.center.x + gate.dir.x * s, y: gate.center.y + gate.dir.y * s }, slab.rings))?.fare;
  if (!side || (fareAt(1.5 * side) === "paid" && fareAt(-1.5 * side) === "free")) return null;
  const facing = { x: gate.dir.x * side, y: gate.dir.y * side }, across = { x: -facing.y, y: facing.x };
  const floorZ = level.z, { height, depth } = GATE_LINTEL_SIZE;

  const near = (p: XY, r: number) => Math.abs(p.x - gate.center.x) < r && Math.abs(p.y - gate.center.y) < r;
  const roofs = [...level.ceilings, ...layout.soffits, ...layout.shaftFinishes].filter((r) => {
    const xs = r.rings[0]?.map((p) => p.x) ?? [], ys = r.rings[0]?.map((p) => p.y) ?? [];
    return xs.length > 0 && Math.min(...xs) < gate.center.x + 8 && Math.max(...xs) > gate.center.x - 8 && Math.min(...ys) < gate.center.y + 8 && Math.max(...ys) > gate.center.y - 8;
  });
  const roofsAt = (p: XY) => roofs.flatMap((r) => pointInRings(p, r.rings) ? [soffitHeight(r, p)] : []).filter((h) => h > floorZ + 1.8 && h < floorZ + 8);
  const extraWalls = [...layout.cornerFills, ...layout.shaftFascias.map((f) => f.wall)].filter((w) => near(w.a, 30) || near(w.b, 30));
  const wallHit = (a: XY, b: XY, z: number) => world.firstWallHit(a, b, z) < 1 || extraWalls.some((w) => z >= w.zMin && z <= w.zMax && cross(a, b, w.a, w.b) >= 0);

  // Other boards (wayfinding and identity) as plan segments from their bottom up to the ceiling (drop rods).
  const v = new THREE.Vector3();
  const boards = [...host.signs.flatMap((s) => {
    const { signHalfWidthX: hx, signHalfWidthZ: hz, signHalfHeight: hh } = s.userData as Record<string, unknown>;
    if (typeof hx !== "number" || typeof hz !== "number" || typeof hh !== "number") return [];
    s.updateWorldMatrix(true, false); s.getWorldPosition(v);
    return [{ a: { x: v.x - hx, y: -v.z + hz }, b: { x: v.x + hx, y: -v.z - hz }, zMin: v.y - hh - 0.05 }];
  }), ...host.identityBoards.map((b) => {
    b.updateWorldMatrix(true, false);
    const ends = [-1, 1].map((s) => b.localToWorld(new THREE.Vector3(s * (IDENTITY_SIZE.width / 2 + 0.02), 0, 0)));
    return { a: { x: ends[0]!.x, y: -ends[0]!.z }, b: { x: ends[1]!.x, y: -ends[1]!.z }, zMin: b.getWorldPosition(v).y - IDENTITY_SIZE.height / 2 - 0.02 };
  })];
  // Identity plates (centre and corners) whose view from the hero eye must stay open.
  const plates = host.identityBoards.flatMap((b) => [[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sy]) => {
    const p = b.localToWorld(new THREE.Vector3(sx! * IDENTITY_SIZE.width * 0.45, sy! * IDENTITY_SIZE.height * 0.45, 0));
    return { x: p.x, y: -p.z, z: p.y };
  })).filter((p) => near(p, 16));
  // Vertices of visible built fittings in the air around the gate (ENU).
  const region = new THREE.Box3(new THREE.Vector3(gate.center.x - 4, floorZ + 1.9, -gate.center.y - 4), new THREE.Vector3(gate.center.x + 4, level.ceilingZ + 0.3, -gate.center.y + 4));
  const fittings: XYZ[] = [], m = new THREE.Matrix4(), im = new THREE.Matrix4(), box = new THREE.Box3();
  for (const object of [group, ...extra]) object?.updateWorldMatrix(true, true);
  for (const object of [group, ...extra]) object?.traverse((o) => {
    const mesh = o as THREE.Mesh, inst = (o as THREE.InstancedMesh).isInstancedMesh ? o as THREE.InstancedMesh : null;
    if (!mesh.isMesh || [mesh.material].flat().every((mt) => !mt.visible) || !mesh.geometry.getAttribute("position")) return;
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    const pos = mesh.geometry.getAttribute("position");
    for (let i = 0; i < (inst ? inst.count : 1); i++) {
      m.copy(mesh.matrixWorld);
      if (inst) { inst.getMatrixAt(i, im); m.multiply(im); }
      if (!box.copy(mesh.geometry.boundingBox!).applyMatrix4(m).intersectsBox(region)) continue;
      for (let k = 0; k < pos.count; k++) if (region.containsPoint(v.fromBufferAttribute(pos, k).applyMatrix4(m))) fittings.push({ x: v.x, y: -v.z, z: v.y });
    }
  });

  const eye = { x: GATE_LINTEL_HERO.x, y: GATE_LINTEL_HERO.y, z: GATE_LINTEL_HERO.z + WALKER_BODY.eyeM };
  const heading = { x: Math.sin(GATE_LINTEL_HERO.headingDeg * Math.PI / 180), y: Math.cos(GATE_LINTEL_HERO.headingDeg * Math.PI / 180) };
  for (const width of WIDTHS) for (const along of ALONG) for (const bottom of BOTTOMS) {
    const bottomZ = floorZ + bottom, topZ = bottomZ + height;
    if (bottom <= GATE_LINTEL_SIZE.minClearM || topZ + GATE_LINTEL_SIZE.roofGapM > level.ceilingZ) continue;
    const c = { x: gate.center.x + facing.x * along, y: gate.center.y + facing.y * along, z: bottomZ + H2 };
    const at = (u: number, w: number): XY => ({ x: c.x + across.x * u + facing.x * w, y: c.y + across.y * u + facing.y * w });
    // Hero: the face centre ahead of the eye, inside a level 60 degree frame, facing it, with a clear line to it.
    const face = { ...at(0, depth / 2), z: c.z }, d = { x: face.x - eye.x, y: face.y - eye.y }, distanceM = stableHypot(d.x, d.y);
    const bearingDeg = Math.acos(Math.max(-1, Math.min(1, dot(d, heading) / distanceM))) * 180 / Math.PI;
    const topElevationDeg = Math.atan2(c.z + FACE_TOP - eye.z, distanceM) * 180 / Math.PI;
    if (distanceM < 1.5 || bearingDeg > 25 || topElevationDeg > 29 || -dot(d, facing) / distanceM < 0.5) continue;
    // Casing footprint (+3 cm) and the rod zone against physical and render-only walls.
    const ring = [at(-width / 2 - 0.03, -depth / 2 - 0.03), at(width / 2 + 0.03, -depth / 2 - 0.03), at(width / 2 + 0.03, depth / 2 + 0.03), at(-width / 2 - 0.03, depth / 2 + 0.03)];
    const rodTops = [-1, 1].map((s) => Math.min(Infinity, ...roofsAt(at(s * width * ROD, 0)).filter((h) => h >= topZ + GATE_LINTEL_SIZE.roofGapM)));
    if (rodTops.some((h) => !Number.isFinite(h) || h - topZ > GATE_LINTEL_SIZE.maxRodM)) continue;
    const zs = [bottomZ - 0.02, c.z, topZ + 0.02, (topZ + Math.max(...rodTops)) / 2];
    if (zs.some((z) => RING_EDGES.some(([i, j]) => wallHit(ring[i]!, ring[j]!, z)))) continue;
    // No roof, soffit or sheet lower than the top plus the cleat gap anywhere over the casing.
    let roofClear = true;
    for (let i = 0; i <= 12 && roofClear; i++) for (const w of [-depth / 2, depth / 2]) roofClear &&= roofsAt(at((i / 12 - 0.5) * (width + 0.06), w)).every((h) => h >= topZ + GATE_LINTEL_SIZE.roofGapM);
    if (!roofClear) continue;
    const ends = [at(-width / 2, 0), at(width / 2, 0)] as const;
    if (boards.some((b) => b.zMin < topZ + 0.1 && segDist(ends[0], ends[1], b.a, b.b) < depth / 2 + 0.35)) continue;
    if (fittings.some((p) => {
      const q = { x: p.x - c.x, y: p.y - c.y }, u = dot(q, across), w = Math.abs(dot(q, facing)), h = p.z - c.z;
      return (w <= depth / 2 + 0.05 && Math.abs(u) <= width / 2 + 0.05 && Math.abs(h) <= H2 + 0.05) ||
        [-1, 1].some((s, k) => Math.abs(u - s * width * ROD) <= 0.05 && w <= 0.05 && h > H2 && p.z < rodTops[k]! - 0.03);
    })) continue;
    // Sightline to the face (centre and both ends) clear of walls and boards; identity plates stay visible past the box.
    const blocked = [0, -0.4, 0.4].some((u) => {
      const t = { ...at(u * width, depth / 2), z: c.z };
      for (let i = 0; i < 12; i++) {
        const s0 = i / 12 * 0.97, s1 = (i + 1) / 12 * 0.97, z = eye.z + (t.z - eye.z) * (s0 + s1) / 2;
        const p = { x: eye.x + (t.x - eye.x) * s0, y: eye.y + (t.y - eye.y) * s0 }, q = { x: eye.x + (t.x - eye.x) * s1, y: eye.y + (t.y - eye.y) * s1 };
        if (wallHit(p, q, z)) return true;
      }
      return boards.some((b) => { const k = cross(eye, t, b.a, b.b); return k >= 0 && eye.z + (t.z - eye.z) * k >= b.zMin; });
    });
    // Identity plates beyond stay in view: no eye→plate line crosses the casing's mid-plane inside its outline (+3 cm).
    const e = { x: eye.x - c.x, y: eye.y - c.y }, se = dot(e, facing);
    if (blocked || plates.some((p) => {
      const q = { x: p.x - c.x, y: p.y - c.y }, sp = dot(q, facing), t = se / (se - sp);
      const u = dot(e, across) + (dot(q, across) - dot(e, across)) * t, h = eye.z + (p.z - eye.z) * t - c.z;
      return se * sp < 0 && Math.abs(u) <= width / 2 + 0.03 && Math.abs(h) <= H2 + 0.03;
    })) continue;
    return { floorId: level.floorId, floorZ, center: c, facing, across, width, bottomZ, topZ,
      rods: rodTops.map((top, k) => ({ offset: (k ? 1 : -1) * width * ROD, topZ: top })), hero: { distanceM, bearingDeg, topElevationDeg } };
  }
  return null;
}

// ---------------------------------------------------------------- face artwork (canvas px; the bottom band is the diffuser)

export type LintelMeasure = (text: string, font: string, px: number) => number;
/** Conservative advance for canvases that cannot measure: CJK 1 em, Latin capitals 0.72 em. */
export const estimateTextWidth = (text: string, px: number) => [...text].reduce((em, ch) =>
  em + ((ch.codePointAt(0) ?? 0) >= 0x2e80 ? 1 : ch === " " ? 0.32 : /[A-Z]/.test(ch) ? 0.72 : /[a-z0-9]/.test(ch) ? 0.6 : 0.42), 0) * px;
const font = (weight: number, px: number) => `${weight} ${px.toFixed(1)}px ${SIGN_FONT_STACK}`;

/** Badge, the two text rows and the line fitted to W x H with one common scale (no truncation). */
export function lintelFaceLayout(W: number, H: number, measure: LintelMeasure = (t, _f, px) => estimateTextWidth(t, px)) {
  const pad = 0.12 * H, top = 0.09 * H, bottom = 0.8 * H, contentH = bottom - top;
  const size = Math.min(0.6 * H, contentH), badge = { x: pad, y: top + (contentH - size) / 2, size, stroke: Math.max(2, 0.055 * size) };
  const textLeft = pad + size + 0.15 * H, textRight = W - pad;
  const rows = (k: number) => {
    const px = { ja: 0.36 * H * k, sub: 0.25 * H * k, en: 0.14 * H * k }, f = { ja: font(700, px.ja), sub: font(600, px.sub), en: font(500, px.en) };
    const w = { ja: measure(GATE_LINTEL_TEXT.ja, f.ja, px.ja), sub: measure(GATE_LINTEL_TEXT.sub, f.sub, px.sub), en: measure(GATE_LINTEL_TEXT.en, f.en, px.en) };
    const gap = 0.14 * H * k, blockH = px.ja + 0.1 * H * k + px.en, base = top + (contentH - blockH) / 2 + 0.88 * px.ja;
    return { needW: Math.max(w.ja + gap + w.sub, w.en), blockH, list: [
      { text: GATE_LINTEL_TEXT.ja, font: f.ja, px: px.ja, x: textLeft, y: base, width: w.ja, color: "#f6f4ef" },
      { text: GATE_LINTEL_TEXT.sub, font: f.sub, px: px.sub, x: textLeft + w.ja + gap, y: base, width: w.sub, color: "#f6f4ef" },
      { text: GATE_LINTEL_TEXT.en, font: f.en, px: px.en, x: textLeft, y: base + 0.12 * px.ja + 0.1 * H * k + 0.76 * px.en, width: w.en, color: "#c9cdd3" }] };
  };
  const one = rows(1), scale = Math.min(1, 0.98 * (textRight - textLeft) / one.needW, 0.98 * contentH / one.blockH), r = rows(scale);
  const numPx = 0.4 * size, letterPx = 0.28 * size, cx = badge.x + size / 2;
  const badgeText = [
    { text: GATE_LINTEL_TEXT.letter, font: font(700, letterPx), px: letterPx, x: cx, y: badge.y + 0.4 * size, width: measure(GATE_LINTEL_TEXT.letter, font(700, letterPx), letterPx), color: "#f6f4ef" },
    { text: GATE_LINTEL_TEXT.number, font: font(700, numPx), px: numPx, x: cx, y: badge.y + 0.82 * size, width: measure(GATE_LINTEL_TEXT.number, font(700, numPx), numPx), color: "#f6f4ef" }];
  const fits = r.needW <= textRight - textLeft + 0.5 && r.blockH <= contentH + 0.5 && badgeText[1]!.width <= size - 2 * badge.stroke;
  return { W, H, scale, fits, textLeft, textRight, badge, rows: r.list, badgeText, line: { y: 0.855 * H, h: Math.max(2, 0.026 * H) }, diffuserY: 0.925 * H };
}

function paintFace(g: CanvasRenderingContext2D, f: ReturnType<typeof lintelFaceLayout>) {
  const { W, H, badge: b } = f, fill = (style: string | CanvasGradient, x: number, y: number, w: number, h: number) => { g.fillStyle = style; g.fillRect(x, y, w, h); };
  const shade = g.createLinearGradient(0, 0, 0, H);
  shade.addColorStop(0, "#26292e"); shade.addColorStop(1, "#191b1f");
  fill(shade, 0, 0, W, f.diffuserY);
  fill("#fff0dc", 0, f.diffuserY, W, H - f.diffuserY); // warm diffuser band (also the underside's texels)
  fill(OEDO_MAGENTA, 0.06 * H, f.line.y, W - 0.12 * H, f.line.h);
  const i = b.stroke / 2;
  g.beginPath();
  g.roundRect?.(b.x + i, b.y + i, b.size - b.stroke, b.size - b.stroke, 0.2 * b.size);
  g.lineWidth = b.stroke; g.strokeStyle = OEDO_MAGENTA; g.stroke();
  g.textBaseline = "alphabetic";
  for (const row of [...f.rows, ...f.badgeText]) {
    g.font = row.font; g.textAlign = f.badgeText.some((badge) => badge === row) ? "center" : "left"; g.fillStyle = row.color;
    g.fillText(row.text, row.x, row.y);
  }
}

// ---------------------------------------------------------------- meshes and lifecycle

export interface MountedGateLintel { group: THREE.Group; placement: GateLintelPlacement; dispose(): void }

/** Place and mount on the B1 level group, or return null (display only; never throws, never needs a canvas headless). */
export function mountGateLintel(host: Host, bundle: StationBundle, quality: "low" | "high", extra: (THREE.Object3D | null | undefined)[] = []): MountedGateLintel | null {
  try {
    if (typeof document === "undefined") return null;
    const placement = gateLintelPlacement(host, bundle, extra);
    const canvas = document.createElement("canvas"), g0 = placement && (canvas.getContext("2d") as CanvasRenderingContext2D | null);
    if (!placement || !g0) {
      console.warn("[shinjuku] gate 1 lightbox not mounted: no clear placement or no 2D canvas");
      return null;
    }
    const g = g0, levelGroup = host.levelGroups.get(placement.floorId)!;
    const { width: W, center: c, facing } = placement, D = GATE_LINTEL_SIZE.depth, faceW = W - 0.04, faceH = FACE_TOP + H2;
    const fullW = Math.min(1024, Math.round(256 * faceW / faceH)), k = quality === "high" ? 1 : 0.5;
    canvas.width = Math.round(fullW * k); canvas.height = Math.round(Math.min(256, fullW * faceH / faceW) * k);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = quality === "high" ? 8 : 4;

    // Local frame: +X across (left to right seen from the unpaid side), +Y up, +Z toward the unpaid side.
    const frame = new THREE.Object3D();
    frame.position.set(c.x, c.z, -c.y);
    frame.lookAt(c.x + facing.x, c.z, -(c.y + facing.y));
    frame.updateMatrix();
    levelGroup.updateWorldMatrix(true, false);
    const toGroup = levelGroup.matrixWorld.clone().invert().multiply(frame.matrix);
    const tint = (geo: THREE.BufferGeometry, hex: string) => {
      const col = new THREE.Color(hex), n = geo.getAttribute("position").count, a = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) col.toArray(a, i * 3);
      return geo.setAttribute("color", new THREE.BufferAttribute(a, 3));
    };
    const parts = [tint(new THREE.BoxGeometry(W, 2 * H2, D), "#1b1d20"), tint(new THREE.BoxGeometry(W + 0.01, 0.012, D + 0.01).translate(0, H2 - 0.006, 0), "#30333a")];
    for (const rod of placement.rods) {
      const len = rod.topZ - placement.topZ;
      parts.push(tint(new THREE.CylinderGeometry(0.009, 0.009, len, 8).translate(rod.offset, H2 + len / 2, 0), "#a6aab0"),
        tint(new THREE.BoxGeometry(0.08, 0.012, 0.05).translate(rod.offset, H2 + len - 0.006, 0), "#8d9197"),
        tint(new THREE.BoxGeometry(0.05, 0.02, 0.035).translate(rod.offset, H2 + 0.01, 0), "#8d9197"));
    }
    const under = new THREE.PlaneGeometry(W - 0.03, D - 0.02).rotateX(Math.PI / 2).translate(0, -H2 - 0.002, 0);
    under.setAttribute("uv", new THREE.Float32BufferAttribute(new Array(8).fill(0.03), 2)); // the diffuser band texels
    const faceParts = [new THREE.PlaneGeometry(faceW, faceH).translate(0, (FACE_TOP - H2) / 2, D / 2 + 0.003), under];
    const hardwareGeo = mergeGeometries(parts.map((p) => p.applyMatrix4(toGroup)), false)!;
    const faceGeo = mergeGeometries(faceParts.map((p) => p.applyMatrix4(toGroup)), false)!;
    [...parts, ...faceParts].forEach((p) => p.dispose());

    const hardwareMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.55 });
    // Unlit but held below full white: reads as a modest lightbox against the dark hall, not a lamp.
    const faceMat = new THREE.MeshBasicMaterial({ map: texture, color: new THREE.Color(0.86, 0.86, 0.86) });
    hardwareMat.name = "mat.gateLintelHardware";
    faceMat.name = "mat.gateLintelFace";
    const group = new THREE.Group();
    group.name = `gate-lintel:${GATE_LINTEL_EDGE}`;
    group.userData = { generated: GENERATED, edgeId: GATE_LINTEL_EDGE };
    group.add(Object.assign(new THREE.Mesh(hardwareGeo, hardwareMat), { name: "gate-lintel:hardware" }), Object.assign(new THREE.Mesh(faceGeo, faceMat), { name: "gate-lintel:face" }));
    levelGroup.add(group);

    const measure: LintelMeasure = (text, f, px) => { g.font = f; const w = g.measureText?.(text)?.width; return typeof w === "number" && w > 0 ? w : estimateTextWidth(text, px); };
    let disposed = false;
    const paint = () => { if (disposed) return; const f = lintelFaceLayout(canvas.width, canvas.height, measure); group.userData.faceFits = f.fits; paintFace(g, f); texture.needsUpdate = true; };
    // Repaint once the sign font the explorer already registered is ready; no fetch of its own.
    const fonts = (document as Partial<Document>).fonts;
    paint();
    fonts?.addEventListener?.("loadingdone", paint);
    void fonts?.ready?.then(paint, () => undefined);
    return { group, placement, dispose() {
      if (disposed) return;
      disposed = true;
      fonts?.removeEventListener?.("loadingdone", paint);
      group.removeFromParent();
      for (const x of [hardwareGeo, faceGeo, hardwareMat, faceMat, texture]) x.dispose();
      canvas.width = canvas.height = 0;
    } };
  } catch (error) {
    console.warn("[shinjuku] gate 1 lightbox not mounted", error);
    return null;
  }
}
