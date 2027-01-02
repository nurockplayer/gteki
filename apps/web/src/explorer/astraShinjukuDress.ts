// Astra parity (2026-12-14 JST, #2204): Shinjuku underground furniture and signage at the rally's density.
// The rally's spaces are lived in (stations/shared/yamanote/platform.ts furnishings(), graphics.ts kiosk()
// and poster(), apps/web/src/yamanote/market.ts services()): benches, recycling bins, vending machines,
// backlit posters, a station clock and boarding marks. This dresser places the same pieces on the walk
// below the street, look only. Props are not colliders, so they stand only where nobody walks: flush to
// a wall or on the platform's centre strip, clear of every walk edge and baked guide path, of stairs,
// escalators, lifts and gates, and only on the level's own floor. Everything is instanced or merged per
// level (a handful of draws); the canvas faces share one atlas.
import * as THREE from "three";
import { dotMatrix, ink, kiosk, poster } from "../../../../stations/shared/yamanote/graphics.ts";
import type { Kit } from "../../../../stations/shared/yamanote/kit.ts";
import { ceilingIndex, drawnBox, drawnMatrix, levelMeshes, rallyFinish, type RallyFinish } from "./astraKit.ts";

const OEDO = 0xb0186f;
/** Rally steel and trim (platform.ts). */
const STEEL = 0xc0c8c8, TRIM = 0x8a9496;
/** A prop keeps this much plan distance from any walk edge or guide path (metres). */
const PATH_CLEARANCE = 1.05;
/** ...and this much from the ends of stairs, escalators, lifts, gates and exits. */
const NODE_CLEARANCE = 3.2;
const SPECIAL_NODES = new Set(["stair_end", "escalator_end", "elevator", "ticket_gate", "exit", "ramp_end"]);

// ---------------------------------------------------------------------------------------------------------
// Walk data: the station graph and the baked guide paths, in renderer coordinates (x = east, z = −north).

interface WalkSeg { ax: number; az: number; bx: number; bz: number; y: number }
interface WalkNode { x: number; z: number; y: number; kind: string }
interface Walk { segs: WalkSeg[]; nodes: WalkNode[] }
interface GraphJson {
  nodes: Array<{ id: string; kind: string; position: { x: number; y: number }; renderZ?: number | null }>;
  edges: Array<{ id: string; from: string; to: string; geometry?: Array<{ x: number; y: number }> | null }>;
}
interface NavJson { edges: Record<string, { forward?: number[][]; reverse?: number[][] }> }

let walk: Walk | null = null;
let walkState: "idle" | "loading" | "ready" | "failed" = "idle";

/** The same modules the station loader imports (one chunk); resolved once per session. */
function loadWalk(root: THREE.Object3D, holdLift?: (piece: Promise<unknown>) => void) {
  if (walkState !== "idle") return;
  walkState = "loading";
  const piece = Promise.all([import("../../../../stations/shinjuku/gteki/graph.json"), import("../../../../stations/shinjuku/navmesh-paths.json")])
    .then(([graph, nav]) => {
      walk = walkOf(graph.default as unknown as GraphJson, nav.default as unknown as NavJson);
      walkState = "ready";
      // Skin passes run only when the scene gains a child: add an empty marker so the next pass dresses.
      const marker = new THREE.Group();
      marker.name = "astra-dress-ready";
      root.add(marker);
    })
    .catch(() => { walkState = "failed"; });
  holdLift?.(piece);
}

function walkOf(graph: GraphJson, nav: NavJson): Walk {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const segs: WalkSeg[] = [];
  const nodes: WalkNode[] = graph.nodes.map((n) => ({ x: n.position.x, z: -n.position.y, y: n.renderZ ?? 0, kind: n.kind }));
  for (const e of graph.edges) {
    const a = byId.get(e.from), b = byId.get(e.to);
    if (!a || !b) continue;
    const pts = e.geometry?.length ? e.geometry : [a.position, b.position];
    const ya = a.renderZ ?? 0, yb = b.renderZ ?? 0;
    for (let i = 0; i + 1 < pts.length; i++) {
      const t = (i + 0.5) / Math.max(1, pts.length - 1);
      segs.push({ ax: pts[i]!.x, az: -pts[i]!.y, bx: pts[i + 1]!.x, bz: -pts[i + 1]!.y, y: ya + (yb - ya) * Math.min(1, t) });
    }
    for (const path of [nav.edges[e.id]?.forward, nav.edges[e.id]?.reverse]) {
      if (!path) continue;
      for (let i = 0; i + 1 < path.length; i++) {
        const p = path[i]!, q = path[i + 1]!;
        segs.push({ ax: p[0]!, az: -p[1]!, bx: q[0]!, bz: -q[1]!, y: (p[2]! + q[2]!) / 2 });
      }
    }
  }
  return { segs, nodes };
}

// ---------------------------------------------------------------------------------------------------------
// Plan geometry.

/** An oriented plan rectangle: centre, unit `along` axis, half sizes along and across; its front is (−az, ax). */
export interface Footprint { x: number; z: number; ax: number; az: number; hw: number; hd: number }

/** Distance from segment (ax,az)-(bx,bz) to a footprint; 0 when they touch. */
export function segmentToFootprint(f: Footprint, ax: number, az: number, bx: number, bz: number): number {
  // Into the footprint's frame: u along, v across.
  const lu = (x: number, z: number) => (x - f.x) * f.ax + (z - f.z) * f.az;
  const lv = (x: number, z: number) => -(x - f.x) * f.az + (z - f.z) * f.ax;
  const p = { u: lu(ax, az), v: lv(ax, az) }, q = { u: lu(bx, bz), v: lv(bx, bz) };
  const box = (u: number, v: number) => Math.hypot(Math.max(0, Math.abs(u) - f.hw), Math.max(0, Math.abs(v) - f.hd));
  // Clip the segment against the box (Liang–Barsky): any overlap means distance 0.
  let t0 = 0, t1 = 1;
  const du = q.u - p.u, dv = q.v - p.v;
  const clip = (d: number, n: number) => {
    if (Math.abs(d) < 1e-12) return n >= 0;
    const t = n / d;
    if (d < 0) { if (t > t1) return false; if (t > t0) t0 = t; } else { if (t < t0) return false; if (t < t1) t1 = t; }
    return true;
  };
  if (clip(-du, p.u + f.hw) && clip(du, f.hw - p.u) && clip(-dv, p.v + f.hd) && clip(dv, f.hd - p.v) && t0 <= t1) return 0;
  let best = Math.min(box(p.u, p.v), box(q.u, q.v));
  const len2 = du * du + dv * dv || 1;
  for (const [cu, cv] of [[f.hw, f.hd], [-f.hw, f.hd], [f.hw, -f.hd], [-f.hw, -f.hd]] as const) {
    const t = THREE.MathUtils.clamp(((cu - p.u) * du + (cv - p.v) * dv) / len2, 0, 1);
    best = Math.min(best, Math.hypot(p.u + du * t - cu, p.v + dv * t - cv));
  }
  return best;
}

interface WallFace { px: number; pz: number; qx: number; qz: number; pier: boolean }
interface WallRun { ax: number; az: number; nx: number; nz: number; c: number; t0: number; t1: number }

/** Vertical wall faces of a level that stand on its floor, as plan segments; pier faces flagged (markPiers). */
function wallFaces(walls: THREE.Mesh[], floorY: number): WallFace[] {
  const out: WallFace[] = [];
  const seen = new Set<string>();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), e = new THREE.Vector3();
  for (const mesh of walls) {
    const world = drawnMatrix(mesh);
    if (!world) continue;
    const pos = mesh.geometry.attributes.position as THREE.BufferAttribute, index = mesh.geometry.index;
    const pier = mesh.geometry.getAttribute("astraPier") as THREE.BufferAttribute | undefined;
    const count = index ? index.count : pos.count;
    for (let i = 0; i < count; i += 3) {
      const [i0, i1, i2] = index ? [index.getX(i), index.getX(i + 1), index.getX(i + 2)] : [i, i + 1, i + 2];
      a.fromBufferAttribute(pos, i0).applyMatrix4(world);
      b.fromBufferAttribute(pos, i1).applyMatrix4(world);
      c.fromBufferAttribute(pos, i2).applyMatrix4(world);
      n.subVectors(b, a).cross(e.subVectors(c, a));
      if (n.lengthSq() < 1e-12 || Math.abs(n.y) > 0.1 * n.length()) continue;
      const y0 = Math.min(a.y, b.y, c.y), y1 = Math.max(a.y, b.y, c.y);
      // The band props stand in: low on this level's walls, not a shaft below or a bulkhead above.
      if (y0 > floorY + 1.0 || y1 < floorY + 0.15 || y0 < floorY - 0.6) continue;
      const pts = [a, b, c].map((v) => ({ v, t: -v.x * n.z + v.z * n.x })).sort((u, w) => u.t - w.t);
      const p = pts[0]!.v, q = pts[2]!.v;
      if (Math.hypot(q.x - p.x, q.z - p.z) < 0.05) continue;
      const key = [p.x, p.z, q.x, q.z].map((v) => Math.round(v * 20)).join(",");
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ px: p.x, pz: p.z, qx: q.x, qz: q.z, pier: !!pier && pier.getX(i0) > 0.5 });
    }
  }
  return out;
}

/** Collinear, touching faces joined into runs (direction within ~0.6°, line within 4 cm, gaps under 8 cm). */
function wallRuns(faces: WallFace[]): WallRun[] {
  const lines: Array<WallRun & { spans: Array<[number, number]> }> = [];
  for (const f of faces) {
    if (f.pier) continue;
    let ax = f.qx - f.px, az = f.qz - f.pz;
    const len = Math.hypot(ax, az);
    ax /= len; az /= len;
    if (ax < -1e-6 || (Math.abs(ax) < 1e-6 && az < 0)) { ax = -ax; az = -az; }
    const c = -f.px * az + f.pz * ax;
    let line = lines.find((l) => l.ax * ax + l.az * az > 0.99995 && Math.abs(l.c - c) < 0.04);
    if (!line) lines.push(line = { ax, az, nx: -az, nz: ax, c, t0: 0, t1: 0, spans: [] });
    const t0 = f.px * line.ax + f.pz * line.az, t1 = f.qx * line.ax + f.qz * line.az;
    line.spans.push([Math.min(t0, t1), Math.max(t0, t1)]);
  }
  const runs: WallRun[] = [];
  for (const line of lines) {
    line.spans.sort((p, q) => p[0] - q[0]);
    let cur: [number, number] | null = null;
    for (const s of line.spans) {
      if (cur && s[0] <= cur[1] + 0.08) cur[1] = Math.max(cur[1], s[1]);
      else { if (cur) runs.push({ ...line, t0: cur[0], t1: cur[1] }); cur = [s[0], s[1]]; }
    }
    if (cur) runs.push({ ...line, t0: cur[0], t1: cur[1] });
  }
  return runs.filter((r) => r.t1 - r.t0 > 1.2);
}

/** Pier faces grouped by column (faces that share corners). */
function pierColumns(faces: WallFace[]): WallFace[][] {
  const piers = faces.filter((f) => f.pier);
  const group: number[] = piers.map((_, i) => i);
  const find = (i: number): number => (group[i] === i ? i : (group[i] = find(group[i]!)));
  const near = (x: number, z: number, u: number, w: number) => Math.hypot(x - u, z - w) < 0.06;
  for (let i = 0; i < piers.length; i++) for (let j = i + 1; j < piers.length; j++) {
    const p = piers[i]!, q = piers[j]!;
    if (near(p.px, p.pz, q.px, q.pz) || near(p.px, p.pz, q.qx, q.qz) || near(p.qx, p.qz, q.px, q.pz) || near(p.qx, p.qz, q.qx, q.qz)) group[find(i)] = find(j);
  }
  const out = new Map<number, WallFace[]>();
  piers.forEach((f, i) => (out.get(find(i)) ?? out.set(find(i), []).get(find(i))!).push(f));
  return [...out.values()];
}

// ---------------------------------------------------------------------------------------------------------
// A Kit-shaped builder (kit.ts box/rod/face/glow) that works in a placed frame: rally props are authored
// with +x out of the wall (their front), +z along it and y up from the floor; `at()` sets the frame.

type Draw = (g: CanvasRenderingContext2D) => void;
interface FaceSlot { w: number; h: number; draw: Draw; x: number; y: number }
interface Quad { m: THREE.Matrix4; key: string; glow?: { color: THREE.Color; opacity: number } }

/** Canvas atlas shared by every level's faces (posters, vending wraps, bin labels, clock dials). */
class FaceAtlas {
  slots = new Map<string, FaceSlot>();
  texture: THREE.CanvasTexture | null = null;
  add(key: string, w: number, h: number, res: number, draw: Draw) {
    if (this.slots.has(key)) return;
    this.slots.set(key, { w: res, h: Math.max(4, Math.round((res * h) / w)), draw, x: 0, y: 0 });
  }
  /** Shelf-pack every slot (1 px gutters) and paint them; returns the texture. */
  build(): THREE.CanvasTexture {
    const size = 2048, slots = [...this.slots.values()].sort((a, b) => b.h - a.h);
    let x = 0, y = 0, row = 0;
    for (const s of slots) {
      if (x + s.w + 2 > size) { x = 0; y += row + 2; row = 0; }
      s.x = x + 1; s.y = y + 1; x += s.w + 2; row = Math.max(row, s.h);
    }
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = THREE.MathUtils.ceilPowerOfTwo(Math.max(64, y + row + 2));
    const g = canvas.getContext("2d")!;
    for (const s of slots) {
      g.save();
      g.beginPath(); g.rect(s.x, s.y, s.w, s.h); g.clip();
      g.translate(s.x, s.y);
      // kit.ts face(): drawings are authored 1000 units wide.
      g.scale(s.w / 1000, s.h / Math.round((1000 * s.h) / s.w));
      s.draw(g);
      g.restore();
    }
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 4;
    map.flipY = false;
    this.texture = map;
    return map;
  }
  uv(key: string, size: { width: number; height: number }) {
    const s = this.slots.get(key)!;
    return [s.x / size.width, s.y / size.height, (s.x + s.w) / size.width, (s.y + s.h) / size.height] as const;
  }
}

class Props {
  private parts = new Map<string, Array<{ m: THREE.Matrix4; c: THREE.Color }>>();
  private quads: Quad[] = [];
  private frame = new THREE.Matrix4();
  private local = new THREE.Object3D();
  constructor(readonly atlas: FaceAtlas) {}
  /** Rally kits read these; the dresser is always Shinjuku at night. */
  readonly day = false;
  /** Place the next props: origin on the floor at (x, y, z), local +x along `front` (unit, plan). */
  at(x: number, y: number, z: number, fx: number, fz: number) {
    // Basis: +x = front, +y = up, +z = front × up (right-handed).
    this.frame.makeBasis(new THREE.Vector3(fx, 0, fz), new THREE.Vector3(0, 1, 0), new THREE.Vector3(-fz, 0, fx)).setPosition(x, y, z);
    return this;
  }
  box(x: number, y: number, z: number, w: number, h: number, d: number, color: number, finish: RallyFinish | "asphalt" = "paint", rz = 0, ry = 0, round = false, rx = 0) {
    const t = this.local;
    t.position.set(x, y, z);
    t.scale.set(w, h, d);
    t.rotation.set(rx, ry, rz, "YXZ");
    t.updateMatrix();
    // Two draws for every piece: lit parts ride the paint batch at the lit finish's brightness, rods are
    // square (at these sizes the rally's round rods read the same).
    void round;
    // Bottle caps, buttons and other crumbs vanish at walking distance: leave them out (triangles × mirror passes).
    if (Math.max(w, h, d) < 0.05) return;
    const key = finish === "alloy" || finish === "glass" ? finish : "paint";
    const c = new THREE.Color(color);
    if (finish === "lit") c.multiplyScalar(1.85);
    (this.parts.get(key) ?? this.parts.set(key, []).get(key)!).push({ m: this.frame.clone().multiply(t.matrix), c });
  }
  rod(x: number, y: number, z: number, r: number, h: number, color: number, rz = 0) {
    if (h < 0.04) return;
    this.box(x, y, z, r * 2, h, r * 2, color, "alloy", rz, 0, true);
  }
  face(x: number, y: number, z: number, w: number, h: number, angle: number, key: string, draw: Draw, res = 768) {
    this.atlas.add(key, w, h, res, draw);
    const t = this.local;
    t.position.set(x, y, z);
    t.rotation.set(0, angle, 0);
    t.scale.set(w, h, 1);
    t.updateMatrix();
    this.quads.push({ m: this.frame.clone().multiply(t.matrix), key });
  }
  glow(x: number, y: number, z: number, width: number, height: number, color: number, opacity: number) {
    // The rally's additive halo sprite, as a flat card facing out of the prop.
    this.atlas.add("soft", 1, 1, 96, (g) => {
      const grad = g.createRadialGradient(500, 500, 0, 500, 500, 500);
      grad.addColorStop(0, "white");
      grad.addColorStop(0.23, "#ffffff65");
      grad.addColorStop(1, "#ffffff00");
      g.fillStyle = grad;
      g.fillRect(0, 0, 1000, 1000);
    });
    const t = this.local;
    t.position.set(x, y, z);
    t.rotation.set(0, Math.PI / 2, 0);
    t.scale.set(width, height, 1);
    t.updateMatrix();
    this.quads.push({ m: this.frame.clone().multiply(t.matrix), key: "soft", glow: { color: new THREE.Color(color), opacity } });
  }
  get empty() { return !this.parts.size && !this.quads.length; }

  /** One instanced draw per finish, one merged draw for the faces and one for the halos. */
  build(name: string, texture: THREE.Texture): THREE.Group {
    const group = new THREE.Group();
    group.name = name;
    for (const [key, parts] of this.parts) {
      const finish = key as RallyFinish;
      const geometry = new THREE.BoxGeometry();
      const mesh = new THREE.InstancedMesh(geometry, rallyFinish(finish, 0xffffff, { name: `${name}-${key}` }), parts.length);
      parts.forEach(({ m, c }, i) => { mesh.setMatrixAt(i, m); mesh.setColorAt(i, c); });
      mesh.name = `${name}:${key}`;
      mesh.computeBoundingSphere();
      group.add(mesh);
    }
    const size = texture.image as { width: number; height: number };
    for (const glow of [false, true]) {
      const quads = this.quads.filter((q) => !!q.glow === glow);
      if (!quads.length) continue;
      const pos: number[] = [], uv: number[] = [], col: number[] = [], index: number[] = [];
      const v = new THREE.Vector3();
      for (const q of quads) {
        const [u0, v0, u1, v1] = this.atlas.uv(q.key, size);
        const base = pos.length / 3;
        for (const [cx, cy, uu, vv] of [[-0.5, -0.5, u0, v1], [0.5, -0.5, u1, v1], [0.5, 0.5, u1, v0], [-0.5, 0.5, u0, v0]] as const) {
          v.set(cx, cy, 0).applyMatrix4(q.m);
          pos.push(v.x, v.y, v.z);
          uv.push(uu, vv);
          const c = q.glow ? q.glow.color.clone().multiplyScalar(q.glow.opacity) : new THREE.Color(1, 1, 1);
          col.push(c.r, c.g, c.b);
        }
        index.push(base, base + 1, base + 2, base, base + 2, base + 3);
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
      geometry.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
      geometry.setIndex(index);
      geometry.computeVertexNormals();
      geometry.computeBoundingSphere();
      const material = glow
        ? new THREE.MeshBasicMaterial({ map: texture, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false, name: `${name}-glow` })
        : new THREE.MeshBasicMaterial({ map: texture, toneMapped: false, alphaTest: 0.45, name: `${name}-faces` });
      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = `${name}:${glow ? "glow" : "faces"}`;
      if (glow) mesh.renderOrder = 2;
      group.add(mesh);
    }
    group.traverse((o) => { o.userData.astraSkin = false; });
    return group;
  }
}

// ---------------------------------------------------------------------------------------------------------
// The pieces, in the rally kit's own frame (+x out of the wall, +z along it), ported from the rally.

/** Fictional campaign posters: the rally's three (graphics.ts poster()) and three more in its style. */
function advert(g: CanvasRenderingContext2D, variant: number) {
  if (variant < 3) return poster(g, variant);
  const [deep, sky, sun, red, title, sub] = ([
    ["#13253b", "#2f7f8f", "#ffe2a8", "#d9475a", "地下の灯", "LIGHTS BELOW"],
    ["#3a1d12", "#b8693a", "#ffe9c4", "#2c6f7a", "雨の美術館", "MUSEUM IN THE RAIN"],
    ["#0f2f2a", "#5fae8f", "#f5f1c8", "#e0703f", "夜の植物園", "NIGHT GARDEN"],
  ] as const)[variant - 3]!;
  const h = 1460;
  const grad = g.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, deep); grad.addColorStop(0.62, sky); grad.addColorStop(1, sun);
  g.fillStyle = grad;
  g.fillRect(0, 0, 1000, h);
  g.fillStyle = sun;
  g.beginPath(); g.arc(300 + variant * 90, 620, 210, 0, Math.PI * 2); g.fill();
  for (let j = 0; j < 3; j++) {
    g.fillStyle = [red, deep, "#0d1626"][j]!;
    g.beginPath(); g.moveTo(0, h);
    for (let i = 0; i <= 100; i++) g.lineTo(i * 10, 930 + 110 * j + Math.sin(i * 0.09 + j * 2 + variant) * 70);
    g.lineTo(1000, h); g.fill();
  }
  ink(g, title, 61, 165, 150, "#f6fcff", "left", 875, 800);
  ink(g, sub, 73, 296, 46, "#f6fcff");
  ink(g, "東京散歩", 64, 1290, 83, "#f6fcff");
  ink(g, "TOKYO    /    0" + (variant + 1), 66, 1387, 41, "#b3cddb");
}

/** Rally platform bench (platform.ts furnishings()): four moulded seats on a steel beam; `face` ±1 is the seat side. */
function bench(p: Props, x: number, z: number, face: 1 | -1) {
  for (let j = 0; j < 4; j++) {
    const at = z + (j - 1.5) * 0.59;
    const color = j % 2 ? 0x4a758d : 0x3e586c;
    p.box(x, 0.452, at, 0.418, 0.052, 0.519, color, "alloy");
    p.box(x + face * 0.214, 0.431, at, 0.104, 0.067, 0.516, color, "alloy", -face * 0.29);
    for (let step = 0; step <= 6; step++) {
      const r = (step * Math.PI) / 12;
      p.box(x - face * (0.143 + 0.116 * Math.sin(r)), 0.567 - 0.116 * Math.cos(r), at, 0.044, 0.048, 0.52, color, "alloy", face * (r - Math.PI / 2));
    }
    p.box(x - face * 0.289, 0.738, at, 0.062, 0.358, 0.521, color, "alloy", face * 0.177);
    p.box(x - face * 0.318, 0.913, at, 0.073, 0.079, 0.511, color, "alloy", face * 0.177);
    p.box(x, 0.372, at + 0.268, 0.457, 0.043, 0.044, TRIM, "alloy");
    p.rod(x, 0.215, at, 0.041, 0.39, STEEL);
    if (j === 0 || j === 3) p.box(x, 0.046, at, 0.479, 0.08, 0.18, 0x343639, "alloy");
  }
  p.box(x, 0.348, z, 0.18, 0.132, 2.33, STEEL, "alloy");
}

/** Rally recycling bin (platform.ts): alloy body, two round mouths on the front, a label on the open side. */
function bin(p: Props, x: number, z: number, kind: 0 | 1, side: 1 | -1) {
  p.box(x, 0.52, z, 0.592, 1.04, 0.731, 0x38474a, "alloy");
  p.box(x, 0.118, z, 0.607, 0.236, 0.745, 0x162729);
  p.box(x, 1.035, z, 0.638, 0.056, 0.756, 0x1e292b, "alloy");
  const [left, right, label, sub, tint] = kind
    ? ["新聞・雑誌", "もえるごみ", "紙", "PAPER", "#5a4a24"]
    : ["びん・缶", "ペットボトル", "♻", "リサイクル", "#1e4f39"];
  p.face(x + 0.304, 0.813, z, 0.719, 0.408, Math.PI / 2, "bin" + kind, (g) => {
    g.fillStyle = "#243337";
    g.fillRect(0, 0, 1000, 568);
    for (const u of [252, 748]) {
      g.fillStyle = "#bcbcb5";
      g.beginPath(); g.arc(u, 211, 162, 0, Math.PI * 2); g.fill();
      g.fillStyle = "#090c10";
      g.beginPath(); g.arc(u, 211, 130, 0, Math.PI * 2); g.fill();
      ink(g, u < 500 ? left : right, u, 459, 57, "#def5da", "center");
    }
  }, 384);
  p.face(x, 0.57, z + side * 0.369, 0.421, 0.38, side > 0 ? 0 : Math.PI, "binside" + kind, (g) => {
    g.fillStyle = tint;
    g.fillRect(0, 0, 1000, 904);
    ink(g, label, 500, 346, kind ? 420 : 564, "white", "center");
    ink(g, sub, 500, 762, 117, "white", "center");
  }, 192);
}

/** A wall lightbox (market.ts services() prints): dark alloy case, poster, thin lit lip. */
function lightbox(p: Props, z: number, variant: number) {
  p.box(0.04, 1.5, z, 0.08, 1.64, 1.14, 0x27323d, "alloy");
  p.box(0.083, 2.296, z, 0.012, 0.022, 1.06, 0xfff1d6, "lit");
  p.face(0.084, 1.49, z, 1.02, 1.49, Math.PI / 2, "ad" + variant, (g) => advert(g, variant), 384);
}

/** Rally platform clock (platform.ts): a dark case with a dial each side, hung on a rod from the soffit. */
function clock(p: Props, y: number, rod: number) {
  p.box(0, y, 0, 0.228, 0.84, 0.81, 0x222731, "alloy");
  p.rod(0, y + 0.42 + rod / 2, 0, 0.031, rod, STEEL);
  for (const s of [-1, 1]) {
    p.face(s * 0.116, y, 0, 0.772, 0.772, s * Math.PI / 2, "clock", (g) => {
      g.fillStyle = "#182625";
      g.fillRect(0, 0, 1000, 1000);
      g.translate(500, 500);
      g.beginPath(); g.arc(0, 0, 470, 0, Math.PI * 2);
      g.fillStyle = "#f1efe6"; g.fill();
      g.fillStyle = "#1f2a30";
      for (let j = 0; j < 60; j++) { g.fillRect(j % 5 ? -4 : -12, -450, j % 5 ? 8 : 24, j % 5 ? 34 : 73); g.rotate(Math.PI / 30); }
      ink(g, "GTEKI", 0, -175, 51, "#7a1e52", "center");
      g.save(); g.rotate((9.38 * Math.PI) / 6); g.fillRect(-19, -238, 38, 293); g.restore();
      g.rotate((24 * Math.PI) / 30);
      g.fillRect(-11, -355, 22, 419);
      g.fillStyle = "#b0186f";
      g.beginPath(); g.arc(0, 0, 22, 0, Math.PI * 2); g.fill();
    }, 384);
  }
}

/**
 * What the Oedo platform's board may say, all from Shinjuku's own data: the station (`station.json`: 新宿 / Shinjuku,
 * Toei code E27), the line and the two directions named on the platform POI (`pois.json` poi:platform:oedo aliases).
 * Its evidence note says which side serves which direction is not in the source, so the board lists both
 * directions without sides, arrows or tracks, and has no times, cars or arrival calls. The Japanese labels follow
 * Toei’s E27 timetables (E27BD/BH, E27AD/AH, checked 2026-12-17 JST). English is our translation.
 */
export const OEDO_GUIDE = {
  station: { ja: "新宿", en: "Shinjuku" },
  code: "E27",
  line: { ja: "都営大江戸線", en: "Toei Oedo Line" },
  directions: [{ ja: "都庁前・光が丘方面", en: "Tochomae / Hikarigaoka" }, { ja: "六本木・大門方面", en: "Roppongi / Daimon" }],
  caption: "Oedo Line platform",
} as const;

/** The Oedo line guide face, 1000 × 283 units: a header with the line roundel and station, the two directions (ja, en below). */
export function drawOedoGuide(g: CanvasRenderingContext2D) {
  const fill = (x: number, y: number, w: number, h: number, c: string) => { g.fillStyle = c; g.fillRect(x, y, w, h); };
  const { station, code, line, directions, caption } = OEDO_GUIDE;
  fill(0, 0, 1000, 283, "#060c12");
  fill(0, 0, 1000, 62, "#1b2530");
  g.fillStyle = "#b0186f";
  g.beginPath(); g.arc(44, 31, 24, 0, Math.PI * 2); g.fill();
  ink(g, "E", 44, 32, 32, "#f6fcff", "center");
  ink(g, line.ja, 84, 31, 34, "#f6fcff", "left", 300);
  ink(g, line.en, 300, 33, 24, "#d4dde4", "left", 260, 600);
  ink(g, `${station.ja}  ${station.en}  ${code}`, 982, 32, 28, "#f6fcff", "right", 380);
  ink(g, "のりば  PLATFORM", 24, 92, 22, "#c9d6df", "left", 400, 600);
  directions.forEach((d, i) => {
    ink(g, d.ja, 24 + i * 490, 156, 54, "#ffb347", "left", 456);
    ink(g, d.en, 24 + i * 490, 206, 28, "#e9c48c", "left", 456, 600);
  });
  fill(497, 118, 3, 106, "#2b3a44");
  ink(g, `${caption}  •  ${station.en} ${code}`, 24, 252, 24, "#9fb3c0", "left", 950, 600);
  dotMatrix(g, 62, 283);
}

/** The Oedo line guide hung from the soffit, a face each side (rally departures() case, in the line's colour). */
function departuresBoard(p: Props, rod: number) {
  const y = 2.79;
  p.box(0, y, 0, 0.19, 0.84, 2.76, 0x171e26, "alloy");
  for (const s of [-1, 1]) {
    p.rod(0, y + 0.42 + rod / 2, s, 0.02, rod, 0x66727b);
    p.face(s * 0.098, y, 0, 2.68, 0.758, s * Math.PI / 2, "oedoGuide", drawOedoGuide, 1024);
  }
}

/** Boarding marks in front of a platform door (Toei style: two short line-colour bars with a white arrow pad). */
function boardingMark(p: Props) {
  for (const s of [-1, 1]) {
    p.box(0.45, 0.004, s * 0.62, 0.5, 0.006, 0.07, OEDO, "paint");
    // Queue lanes either side of the door, like the rally's floor lines.
    p.box(0.95, 0.003, s * 1.05, 1.7, 0.005, 0.045, 0xd9d6cc, "paint");
  }
  p.box(0.32, 0.004, 0, 0.22, 0.006, 0.5, 0xe9e6dc, "paint");
}

/** A wall-backed cluster: footprint along the wall (m), depth out of it (m) and the builder. */
interface Cluster { kind: string; width: number; depth: number; build(p: Props, i: number): void }

const CLUSTERS: Record<string, Cluster> = {
  vending: { kind: "vending", width: 3.0, depth: 0.95, build: (p) => { kiosk(p as unknown as Kit, 0.42, -0.735, true); kiosk(p as unknown as Kit, 0.42, 0.735, false); } },
  vendingBins: { kind: "vending", width: 3.15, depth: 0.95, build: (p) => { kiosk(p as unknown as Kit, 0.42, -0.79, false); bin(p, 0.33, 0.33, 0, -1); bin(p, 0.33, 1.13, 1, 1); } },
  bench: { kind: "bench", width: 2.45, depth: 0.8, build: (p) => bench(p, 0.4, 0, 1) },
  benchBins: { kind: "bench", width: 3.4, depth: 0.8, build: (p) => { bench(p, 0.4, -0.5, 1); bin(p, 0.33, 1.25, 0, 1); } },
  bins: { kind: "bins", width: 1.6, depth: 0.8, build: (p) => { bin(p, 0.33, -0.4, 0, -1); bin(p, 0.33, 0.4, 1, 1); } },
  posters: { kind: "posters", width: 3.75, depth: 0.1, build: (p, i) => { for (let k = 0; k < 3; k++) lightbox(p, (k - 1) * 1.25, (i + k) % 6); } },
  poster: { kind: "posters", width: 1.3, depth: 0.1, build: (p, i) => lightbox(p, 0, i % 6) },
};

// ---------------------------------------------------------------------------------------------------------
// Placement.

/** Level batches by role, before or after the other Astra dressers swapped their materials. */
function levelParts(level: THREE.Object3D) {
  const floors: THREE.Mesh[] = [], ceilings: THREE.Mesh[] = [], walls: THREE.Mesh[] = [];
  level.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || (o instanceof THREE.InstancedMesh && !o.userData.tightCulling)) return;
    const name = [o.material].flat()[0]?.name ?? "";
    if (name === "mat.ceiling" || /^astra-.*-soffit$/.test(name)) ceilings.push(o);
    else if (name.startsWith("mat.floor")) floors.push(o);
    else if (name === "mat.wall" || /^astra-.*-wall$/.test(name)) walls.push(o);
  });
  return { floors, ceilings, walls };
}

interface Site {
  floorY: number;
  floorAt: (x: number, z: number) => number | null;
  segs: WalkSeg[];
  nodes: WalkNode[];
  faces: WallFace[];
  placed: Footprint[];
  /** Footprints kept free for walking (door fronts). */
  keepClear: Footprint[];
  /** Plan cells where existing fittings stand in the prop band (gates, machines, signs, rails, wells). */
  occupied: Occupancy;
  /** Plan cells of fittings in the hung-sign band (2.4–3.4 m): signs, boards, ducts. */
  overhead: Occupancy;
  /** Why candidate spots were refused (QA). */
  reject: Record<string, number>;
}

/** A 0.25 m plan grid of cells taken by existing scene fittings. */
class Occupancy {
  readonly cell = 0.25;
  private cells = new Set<number>();
  private key(i: number, j: number) { return (i + 32768) * 65536 + (j + 32768); }
  mark(x: number, z: number) { this.cells.add(this.key(Math.floor(x / this.cell), Math.floor(z / this.cell))); }
  markSegment(ax: number, az: number, bx: number, bz: number) {
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / (this.cell * 0.5)));
    for (let i = 0; i <= n; i++) this.mark(ax + (bx - ax) * i / n, az + (bz - az) * i / n);
  }
  /** Every cell from the min corner's cell to the max corner's cell, each visited once (the old half-cell sweep's set). */
  markBox(x0: number, z0: number, x1: number, z1: number) {
    const c = this.cell;
    const i0 = Math.floor(x0 / c), i1 = Math.floor(x1 / c);
    const j0 = Math.floor(z0 / c), j1 = Math.floor(z1 / c);
    for (let i = i0; i <= i1; i++) {
      const row = (i + 32768) * 65536;
      for (let j = j0; j <= j1; j++) this.cells.add(row + (j + 32768));
    }
  }
  get size() { return this.cells.size; }
  /** Whether any taken cell lies within `pad` of the footprint. */
  hits(f: Footprint, pad: number): boolean {
    const r = Math.abs(f.ax) * f.hw + Math.abs(f.az) * f.hd + pad, s = Math.abs(f.az) * f.hw + Math.abs(f.ax) * f.hd + pad;
    const c = this.cell;
    for (let i = Math.floor((f.x - r) / c); i <= Math.floor((f.x + r) / c); i++) for (let j = Math.floor((f.z - s) / c); j <= Math.floor((f.z + s) / c); j++) {
      if (!this.cells.has(this.key(i, j))) continue;
      const x = (i + 0.5) * c, z = (j + 0.5) * c;
      if (segmentToFootprint(f, x, z, x, z) <= pad + c * 0.71) return true;
    }
    return false;
  }
}

/** Whether a wall stands between the prop and every part of a walk segment near it (graph lines through enclosures). */
function behindWall(site: Site, f: Footprint, s: WalkSeg): boolean {
  const n = Math.max(2, Math.ceil(Math.hypot(s.bx - s.ax, s.bz - s.az) / 0.25));
  const fx = f.x - f.az * f.hd * 0.5, fz = f.z + f.ax * f.hd * 0.5;
  for (let i = 0; i <= n; i++) {
    const x = s.ax + (s.bx - s.ax) * i / n, z = s.az + (s.bz - s.az) * i / n;
    if (segmentToFootprint(f, x, z, x, z) >= PATH_CLEARANCE) continue;
    // A sight line from the prop's front half to this point that crosses no wall face: the line is reachable.
    if (!site.faces.some((w) => crosses(fx, fz, x, z, w.px, w.pz, w.qx, w.qz))) return false;
  }
  return true;
}

function crosses(ax: number, az: number, bx: number, bz: number, cx: number, cz: number, dx: number, dz: number): boolean {
  const d = (bx - ax) * (dz - cz) - (bz - az) * (dx - cx);
  if (Math.abs(d) < 1e-12) return false;
  const t = ((cx - ax) * (dz - cz) - (cz - az) * (dx - cx)) / d, u = ((cx - ax) * (bz - az) - (cz - az) * (bx - ax)) / d;
  return t > 0.02 && t < 0.98 && u >= 0 && u <= 1;
}

function footprintFree(site: Site, f: Footprint, clearance: number, opts: { floorMargin?: number; front?: number; backed?: boolean } = {}): boolean {
  const no = (why: string) => { site.reject[why] = (site.reject[why] ?? 0) + 1; return false; };
  const margin = opts.floorMargin ?? 0.12, front = opts.front ?? 0.7;
  // Floor under the whole prop and the standing space in front of it, all at the level datum.
  const cross = { x: -f.az, z: f.ax };
  // Behind: just inside the back (a wall-backed piece has no floor past its wall).
  for (const u of [-1, -0.5, 0, 0.5, 1]) for (const dv of [-(f.hd - 0.05), 0, f.hd + margin, f.hd + front]) {
    const du = u * (f.hw + margin);
    const h = site.floorAt(f.x + f.ax * du + cross.x * dv, f.z + f.az * du + cross.z * dv);
    if (h === null || Math.abs(h - site.floorY) > 0.03) return no("floor");
  }
  if (clearance > 0) {
    for (const s of site.segs) if (segmentToFootprint(f, s.ax, s.az, s.bx, s.bz) < clearance && !behindWall(site, f, s)) return no("path");
    for (const n of site.nodes) if (segmentToFootprint(f, n.x, n.z, n.x, n.z) < NODE_CLEARANCE) return no("node");
  }
  // Fittings behind or inside the backing wall (escalator trusses, ducts) do not count: a floor piece tests
  // from 0.25 m out, a wall-mounted print only the thin slab in front of its face.
  const out = opts.backed ? 0.25 : 0;
  const test = clearance > 0
    ? out ? { ...f, x: f.x - f.az * out / 2, z: f.z + f.ax * out / 2, hd: f.hd - out / 2 } : f
    : { ...f, x: f.x - f.az * (f.hd + 0.06), z: f.z + f.ax * (f.hd + 0.06), hd: 0.04 };
  if (site.occupied.hits(test, clearance > 0 ? 0.2 : 0.02)) return no("fitting");
  // No other wall inside the prop (corners, returns, door reveals).
  const inner: Footprint = { ...f, hw: f.hw - 0.03, hd: f.hd - 0.03 };
  for (const w of site.faces) if (segmentToFootprint(inner, w.px, w.pz, w.qx, w.qz) < 0.005) return no("wall");
  for (const o of [...site.placed, ...site.keepClear]) {
    if (Math.hypot(o.x - f.x, o.z - f.z) < Math.hypot(o.hw, o.hd) + Math.hypot(f.hw, f.hd) + 0.25) return no("placed");
  }
  return true;
}

/** Wall clusters along every run of a level, in a repeating order with breathing room between them. */
function dressWalls(site: Site, runs: WallRun[], p: Props, order: string[], gap: number, stats: Record<string, number>) {
  let k = 0;
  // Longest runs first, so the long concourse walls get the first pick of the pattern.
  for (const run of [...runs].sort((a, b) => (b.t1 - b.t0) - (a.t1 - a.t0))) {
    for (const side of [1, -1] as const) {
      const fx = run.nx * side, fz = run.nz * side;
      let t = run.t0 + 0.5;
      while (t < run.t1 - 0.5) {
        let placed = false;
        // The next piece in the order that fits here; flush posters fit where floor pieces cannot.
        for (let j = 0; j < order.length && !placed; j++) {
          const cluster = CLUSTERS[order[(k + j) % order.length]!]!;
          if (t + cluster.width > run.t1 - 0.5) continue;
          const mid = t + cluster.width / 2;
          // A point on the wall line: along · t + normal · c.
          const wx = run.ax * mid + run.nx * run.c, wz = run.az * mid + run.nz * run.c;
          const f: Footprint = { x: wx + fx * (cluster.depth / 2 + 0.02), z: wz + fz * (cluster.depth / 2 + 0.02), ax: run.ax * side, az: run.az * side, hw: cluster.width / 2, hd: cluster.depth / 2 };
          const flush = cluster.kind === "posters";
          if (!footprintFree(site, f, flush ? 0 : PATH_CLEARANCE, flush ? { front: 0.5 } : { backed: true })) continue;
          // Kit frame: +x out of the wall, +z along it.
          p.at(wx + fx * 0.02, site.floorY, wz + fz * 0.02, fx, fz);
          cluster.build(p, k + j);
          site.placed.push(f);
          stats[cluster.kind] = (stats[cluster.kind] ?? 0) + 1;
          k += j + 1;
          t += cluster.width + (flush ? gap * 1.6 : gap);
          placed = true;
        }
        if (!placed) t += 0.5;
      }
    }
  }
}

/** One poster per pier on the face that looks onto the most open floor (concourse.ts canopy() piers). */
function dressPiers(site: Site, faces: WallFace[], p: Props, stats: Record<string, number>) {
  let i = 0;
  for (const column of pierColumns(faces)) {
    const cx = column.reduce((s, f) => s + f.px + f.qx, 0) / (2 * column.length);
    const cz = column.reduce((s, f) => s + f.pz + f.qz, 0) / (2 * column.length);
    let best: { score: number; mx: number; mz: number; nx: number; nz: number } | null = null;
    for (const f of column) {
      const len = Math.hypot(f.qx - f.px, f.qz - f.pz);
      if (len < 0.62) continue;
      const mx = (f.px + f.qx) / 2, mz = (f.pz + f.qz) / 2;
      let nx = -(f.qz - f.pz) / len, nz = (f.qx - f.px) / len;
      if (nx * (mx - cx) + nz * (mz - cz) < 0) { nx = -nx; nz = -nz; }
      let score = 0;
      for (const d of [0.8, 1.6, 2.4, 3.2]) { const h = site.floorAt(mx + nx * d, mz + nz * d); if (h !== null && Math.abs(h - site.floorY) < 0.03) score++; }
      score -= Math.min(...site.segs.map((s) => segmentToFootprint({ x: mx, z: mz, ax: 1, az: 0, hw: 0, hd: 0 }, s.ax, s.az, s.bx, s.bz))) < 0.6 ? 2 : 0;
      if (!best || score > best.score) best = { score, mx, mz, nx, nz };
    }
    if (!best || best.score < 3) continue;
    p.at(best.mx, site.floorY, best.mz, best.nx, best.nz);
    // Smaller than a wall print: the rally pier ad (0.62 × 1.02 m) under the gold line.
    p.box(0.012, 1.2, 0, 0.024, 1.1, 0.7, 0x27323d, "alloy");
    const variant = i % 6;
    p.face(0.026, 1.2, 0, 0.62, 0.905, Math.PI / 2, "ad" + variant, (g) => advert(g, variant), 384);
    i++;
    stats.pierAds = (stats.pierAds ?? 0) + 1;
  }
}

/** Scene parts that move, never draw or are the level shell: not fittings a prop must avoid. */
const NOT_FITTINGS = /crowd|commuter|walk proxies|viewer probe|^walkable|linear-light|luminaire|mirror|train-cars|surface-|^astra-dress/i;

/**
 * Mark the plan cells of every existing fitting that stands in a level's prop band (0.1–2.3 m above its
 * floor): one pass over the scene's triangles; level shells (floors, walls, soffits) are left out.
 */
/** Shell materials: walls, soffits and floors, including the portal-cut copies outside the level batches. */
const SHELL = /^(mat\.(wall|ceiling|floor.*)|astra-.*-(wall|soffit))$/;

function markFittings(root: THREE.Object3D, levels: Array<{ floorY: number; occupied: Occupancy; overhead: Occupancy }>, shell: Set<THREE.Object3D>) {
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), m = new THREE.Matrix4(), instance = new THREE.Matrix4();
  const visit = (object: THREE.Object3D) => {
    if (!object.visible || NOT_FITTINGS.test(object.name) || shell.has(object)) return;
    const materials = object instanceof THREE.Mesh ? [object.material].flat() : [];
    if (object instanceof THREE.Mesh && !(object instanceof THREE.SkinnedMesh) && materials.some((x) => x.visible) && !materials.every((x) => SHELL.test(x.name))) {
      // Tactile paving lies on the floor but is a walk line all the same.
      const tactile = materials.some((x) => /mat\.tactile/.test(x.name));
      const geometry = object.geometry as THREE.BufferGeometry;
      const pos = geometry.attributes.position as THREE.BufferAttribute | undefined;
      const index = geometry.index;
      const instances = object instanceof THREE.InstancedMesh ? object.count : 1;
      const count = index ? index.count : pos?.count ?? 0;
      if (pos && count && instances * count <= 3e6) {
        object.updateWorldMatrix(true, false);
        for (let k = 0; k < instances; k++) {
          m.copy(object.matrixWorld);
          if (object instanceof THREE.InstancedMesh) { object.getMatrixAt(k, instance); if (Math.abs(instance.determinant()) < 1e-12) continue; m.multiply(instance); }
          for (let i = 0; i + 2 < count; i += 3) {
            a.fromBufferAttribute(pos, index ? index.getX(i) : i).applyMatrix4(m);
            b.fromBufferAttribute(pos, index ? index.getX(i + 1) : i + 1).applyMatrix4(m);
            c.fromBufferAttribute(pos, index ? index.getX(i + 2) : i + 2).applyMatrix4(m);
            const y0 = Math.min(a.y, b.y, c.y), y1 = Math.max(a.y, b.y, c.y);
            const x0 = Math.min(a.x, b.x, c.x), x1 = Math.max(a.x, b.x, c.x), z0 = Math.min(a.z, b.z, c.z), z1 = Math.max(a.z, b.z, c.z);
            const small = Math.hypot(x1 - x0, z1 - z0) < 6;
            for (const level of levels) {
              if (!tactile && small && y1 > level.floorY + 2.4 && y0 < level.floorY + 3.4) level.overhead.markBox(x0, z0, x1, z1);
              if (tactile ? Math.abs(y0 - level.floorY) > 0.1 : y1 < level.floorY + 0.1 || y0 > level.floorY + 2.3) continue;
              if (small) level.occupied.markBox(x0, z0, x1, z1);
              else { level.occupied.markSegment(a.x, a.z, b.x, b.z); level.occupied.markSegment(b.x, b.z, c.x, c.z); level.occupied.markSegment(c.x, c.z, a.x, a.z); }
            }
          }
        }
      }
    }
    for (const child of object.children) visit(child);
  };
  visit(root);
}

/** Back-to-back benches, bins and a hung clock down the platform's free centre strip (rally island furnishings). */
function dressPlatformCentre(site: Site, p: Props, ceilingAt: (x: number, z: number) => number | null, stats: Record<string, number>) {
  const level = site.segs.filter((s) => Math.abs(s.y - site.floorY) < 0.3 && Math.hypot(s.bx - s.ax, s.bz - s.az) > 0.5);
  if (!level.length) return;
  // Platform axis: the length-weighted mean direction of its walk lines (doubled angles, so ±dir agree).
  let sx = 0, sz = 0;
  for (const s of level) { const dx = s.bx - s.ax, dz = s.bz - s.az, l = Math.hypot(dx, dz), t = 2 * Math.atan2(dz, dx); sx += Math.cos(t) * l; sz += Math.sin(t) * l; }
  const theta = Math.atan2(sz, sx) / 2, ax = Math.cos(theta), az = Math.sin(theta), cx = -az, cz = ax;
  const us = level.flatMap((s) => [s.ax * ax + s.az * az, s.bx * ax + s.bz * az]), vs = level.flatMap((s) => [s.ax * cx + s.az * cz, s.bx * cx + s.bz * cz]);
  const u0 = Math.min(...us), u1 = Math.max(...us), v0 = Math.min(...vs) - 3, v1 = Math.max(...vs) + 3;
  const pointClear = (x: number, z: number) => {
    let d = Infinity;
    for (const s of site.segs) d = Math.min(d, segmentToFootprint({ x, z, ax: 1, az: 0, hw: 0, hd: 0 }, s.ax, s.az, s.bx, s.bz));
    return d;
  };
  const order = ["pair", "pairBins"];
  let k = 0, hung = 0, nextClock = u0 + 6;
  for (let u = u0 + 4; u < u1 - 4; u += 0.5) {
    // The medial point across the platform: farthest from both walk lines, on the platform floor.
    let best: { v: number; d: number } | null = null;
    for (let v = v0; v <= v1; v += 0.25) {
      const x = ax * u + cx * v, z = az * u + cz * v, h = site.floorAt(x, z);
      if (h === null || Math.abs(h - site.floorY) > 0.03) continue;
      const d = pointClear(x, z);
      if (!best || d > best.d) best = { v, d };
    }
    if (!best) continue;
    const x = ax * u + cx * best.v, z = az * u + cz * best.v;
    // Clocks and departures boards hang over the walk (rally platform), alternating every ~11 m where the
    // soffit is high enough and no sign already hangs.
    const ceiling = ceilingAt(x, z);
    const board = hung % 2 === 1;
    const span: Footprint = { x, z, ax: cx, az: cz, hw: board ? 1.5 : 0.5, hd: 0.4 };
    if (u >= nextClock && ceiling !== null && ceiling - site.floorY > 3.3 && !site.overhead.hits(span, 0.6) && !site.occupied.hits({ x, z, ax, az, hw: 0.5, hd: 0.5 }, 0.3)) {
      p.at(x, site.floorY, z, ax, az);
      if (board) departuresBoard(p, ceiling - site.floorY - 3.21);
      else clock(p, 2.75, ceiling - site.floorY - 3.17);
      stats[board ? "boards" : "clocks"] = (stats[board ? "boards" : "clocks"] ?? 0) + 1;
      site.overhead.markBox(x - 1.5, z - 1.5, x + 1.5, z + 1.5);
      hung++;
      nextClock = u + 11;
    }
    if (best.d < 1.9) continue;
    const kind = order[k % order.length]!;
    const f: Footprint = { x, z, ax, az, hw: kind === "pair" ? 1.25 : 2.05, hd: 0.82 };
    if (!footprintFree(site, f, PATH_CLEARANCE, { front: 0.3 })) continue;
    // Frame +x across the platform, +z along it; the benches face both platform edges.
    p.at(x, site.floorY, z, cx, cz);
    bench(p, 0.4, kind === "pair" ? 0 : -0.4, 1);
    bench(p, -0.4, kind === "pair" ? 0 : -0.4, -1);
    if (kind === "pairBins") { bin(p, 0.33, 1.6, 0, 1); bin(p, -0.33, 1.6, 1, 1); }
    site.placed.push(f);
    stats.benches = (stats.benches ?? 0) + 2;
    k++;
    u += 7;
  }
}

/** Boarding marks in front of every platform door pair (the PSD leaves, exit-look.ts loadArrivalDoors). */
interface Door { x: number; z: number; ux: number; uz: number; nx: number; nz: number }

function dressDoors(site: Site, level: THREE.Object3D, p: Props, stats: Record<string, number>): Door[] {
  const doors: Door[] = [];
  const leaves: THREE.Vector3[] = [];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  level.traverse((o) => {
    if (!(o instanceof THREE.InstancedMesh) || !/gteki_platform_leaf_frame$/.test([o.material].flat()[0]?.name ?? "")) return;
    o.updateWorldMatrix(true, false);
    for (let i = 0; i < o.count; i++) {
      o.getMatrixAt(i, m);
      const v = new THREE.Vector3();
      m.premultiply(o.matrixWorld).decompose(v, q, s);
      leaves.push(v);
    }
  });
  const used = new Set<number>();
  for (let i = 0; i < leaves.length; i++) {
    if (used.has(i)) continue;
    let j = -1, best = 1.6;
    for (let k = 0; k < leaves.length; k++) {
      if (k === i || used.has(k)) continue;
      const d = Math.hypot(leaves[k]!.x - leaves[i]!.x, leaves[k]!.z - leaves[i]!.z);
      if (d < best) { best = d; j = k; }
    }
    if (j < 0) continue;
    used.add(i); used.add(j);
    const a = leaves[i]!, b = leaves[j]!;
    const mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2;
    let ux = b.x - a.x, uz = b.z - a.z;
    const len = Math.hypot(ux, uz) || 1;
    ux /= len; uz /= len;
    // Into the platform: the side of the door line with floor at the datum.
    let nx = -uz, nz = ux;
    const floorOn = (d: number) => { const h = site.floorAt(mx + nx * d, mz + nz * d); return h !== null && Math.abs(h - site.floorY) < 0.05; };
    if (!floorOn(0.9)) { nx = -nx; nz = -nz; if (!floorOn(0.9)) continue; }
    // Inboard of the tactile strip.
    p.at(mx + nx * 1.15, site.floorY, mz + nz * 1.15, nx, nz);
    boardingMark(p);
    site.keepClear.push({ x: mx + nx * 1.2, z: mz + nz * 1.2, ax: ux, az: uz, hw: 1.1, hd: 1.0 });
    doors.push({ x: mx, z: mz, ux, uz, nx, nz });
    stats.doors = (stats.doors ?? 0) + 1;
  }
  return doors;
}

/**
 * Twin poster frames on the track walls across the rails, opposite the screen-door panels between doors
 * (Tokyo subway track-wall ads; seen over and through the doors, never on the platform floor).
 */
function dressTrackWalls(site: Site, doors: Door[], p: Props, stats: Record<string, number>) {
  let i = 0;
  for (const a of doors) {
    // The next door along the same door line.
    let next: Door | null = null, gap = Infinity;
    for (const b of doors) {
      if (b === a || Math.abs(a.ux * b.ux + a.uz * b.uz) < 0.98) continue;
      const t = (b.x - a.x) * a.ux + (b.z - a.z) * a.uz, off = (b.x - a.x) * a.nx + (b.z - a.z) * a.nz;
      if (t > 2.5 && t < 9 && Math.abs(off) < 0.3 && t < gap) { gap = t; next = b; }
    }
    if (!next) continue;
    const mx = (a.x + next.x) / 2, mz = (a.z + next.z) / 2;
    // Out across the track to the first wall face parallel to the doors.
    let hit = Infinity;
    for (const w of site.faces) {
      const dx = w.qx - w.px, dz = w.qz - w.pz, len = Math.hypot(dx, dz);
      if (len < 0.3 || Math.abs((dx * a.ux + dz * a.uz) / len) < 0.95) continue;
      // M + t·(−n) = P + u·D, by Cramer's rule.
      const det = a.nx * dz - a.nz * dx, wx = w.px - mx, wz = w.pz - mz;
      if (Math.abs(det) < 1e-9) continue;
      const t = (wz * dx - wx * dz) / det, u = (a.nz * wx - a.nx * wz) / det;
      if (t > 1.5 && t < 7 && u > -0.05 && u < 1.05) hit = Math.min(hit, t);
    }
    if (!Number.isFinite(hit)) continue;
    p.at(mx - a.nx * (hit - 0.02), site.floorY, mz - a.nz * (hit - 0.02), a.nx, a.nz);
    p.box(0.035, 1.78, 0, 0.07, 1.62, 2.3, 0x27323d, "alloy");
    p.box(0.075, 2.575, 0, 0.012, 0.022, 2.2, 0xfff1d6, "lit");
    for (const s of [-1, 1]) {
      const variant = (i + (s > 0 ? 1 : 0)) % 6;
      p.face(0.076, 1.77, s * 0.54, 1.0, 1.46, Math.PI / 2, "ad" + variant, (g) => advert(g, variant), 384);
    }
    i += 2;
    stats.trackAds = (stats.trackAds ?? 0) + 1;
  }
}

/** Wall orders per space: the concourses get machines and benches between prints, the platform its own mix. */
const CONCOURSE = ["vendingBins", "posters", "benchBins", "posters", "bins", "poster", "vending", "posters", "bench", "poster"];
const PLATFORM_WALLS = ["benchBins", "posters", "vending", "poster", "bench", "posters", "bins", "poster"];

/**
 * Furnish Shinjuku below the street (B1 hall and gates, B2–B5 concourses, the Oedo platform). Waits for the
 * walk data on its first passes (null); then dresses once and returns the disposer.
 */
export function dressShinjukuProps(root: THREE.Object3D, holdLift?: (piece: Promise<unknown>) => void): (() => void) | null {
  if (root.userData.astraDress) return null;
  loadWalk(root, holdLift);
  if (!walk) return null;
  const atlas = new FaceAtlas();
  const stats: Record<string, Record<string, number>> = {};
  // One set of draws for the whole station: a few instanced batches beat per-level culling here.
  const props = new Props(atlas);
  const sites: Array<{ label: string; level: THREE.Object3D; site: Site; runs: WallRun[]; ceilingAt: (x: number, z: number) => number | null }> = [];
  const shell = new Set<THREE.Object3D>();
  for (const level of root.children) {
    const label = /^level-(B\d)$/.exec(level.name)?.[1];
    if (!label) continue;
    const { floors, walls, ceilings } = levelParts(level);
    if (!floors.length) continue;
    for (const mesh of [...floors, ...walls, ...ceilings]) shell.add(mesh);
    const floorY = drawnBox(floors).min.y;
    const faces = wallFaces(walls, floorY);
    const site: Site = {
      floorY, floorAt: ceilingIndex(floors, floorY - 0.04, floorY + 0.04), faces, placed: [], keepClear: [], occupied: new Occupancy(), overhead: new Occupancy(), reject: {},
      segs: walk.segs.filter((s) => Math.abs(s.y - floorY) < 1.0),
      nodes: walk.nodes.filter((n) => SPECIAL_NODES.has(n.kind) && Math.abs(n.y - floorY) < 1.2),
    };
    sites.push({ label, level, site, runs: wallRuns(faces), ceilingAt: ceilingIndex(ceilings, floorY + 2.2, floorY + 7) });
  }
  if (!sites.length) return null;
  markFittings(root, sites.map((s) => s.site), shell);

  for (const { label, level, site, runs, ceilingAt } of sites) {
    const s: Record<string, number> = { runs: runs.length, occupied: site.occupied.size };
    if (label === "B6") {
      dressTrackWalls(site, dressDoors(site, level, props, s), props, s);
      dressPlatformCentre(site, props, ceilingAt, s);
      dressWalls(site, runs, props, PLATFORM_WALLS, 3.5, s);
    } else {
      dressWalls(site, runs, props, CONCOURSE, 2.2, s);
      dressPiers(site, site.faces, props, s);
    }
    stats[label] = { ...s, ...Object.fromEntries(Object.entries(site.reject).map(([k, v]) => [`no-${k}`, v])) };
  }
  if (props.empty) { root.userData.astraDress = stats; return null; }
  const texture = atlas.build();
  const group = props.build("astra-dress", texture);
  root.add(group);
  // Counts and placed footprints, for capture probes (walk-to-prop distance).
  root.userData.astraDress = { ...stats, spots: Object.fromEntries(sites.map(({ label, site }) => [label, site.placed.map((f) => [f.x, f.z, f.ax, f.az, f.hw, f.hd].map((v) => +v.toFixed(2)))])) };
  return () => {
    group.removeFromParent();
    group.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); [o.material].flat().forEach((x) => x.dispose()); } });
    texture.dispose();
    delete root.userData.astraDress;
  };
}
