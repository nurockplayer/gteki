// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/** The street the station stands in: paving, roads, the Kōshū-kaidō deck and street furniture. Grand draws all of it, the Explorer's areas a part. */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import polygonClipping from "polygon-clipping";
import surface from "../../../../stations/shinjuku/data/surface.json";
import east from "./east-district.json";
import { Kit, lamp, material, text } from "./kit.ts";
import { inside, type Frame, type P2 } from "./nav.ts";
import { CORRIDOR, DECK, EXITS, EXIT_W, GROUND, HALL, S, WORKS, deckEdge, inCorridor, type Block, type Door } from "./plan.ts";

/** A clipping failure names its source road and cause; tests fail on it, production reports it and skips only that road. */
function reportClipError(id: string, cause: unknown): void {
  const why = cause instanceof Error ? cause.message : String(cause);
  if (import.meta.env?.MODE === "test") throw new Error(`street clipping failed for road ${id}: ${why}`, { cause });
  console.error(`street clipping failed for road ${id}: ${why}`);
}

interface Region { x0: number; z0: number; W: number; H: number }
/** The square metres around a ring. */
function region(ring: readonly P2[]): Region {
  const xs = ring.map(p => p[0]), zs = ring.map(p => p[1]), x0 = Math.floor(Math.min(...xs)), z0 = Math.floor(Math.min(...zs));
  return { x0, z0, W: Math.ceil(Math.max(...xs)) - x0, H: Math.ceil(Math.max(...zs)) - z0 };
}
/** Metres from each square metre of ground to the nearest painted shape. */
function gaps(map: Region, paint: (g: CanvasRenderingContext2D, line: (r: readonly P2[]) => void) => void, smooth: number): Float32Array {
  const { x0, z0, W, H } = map, cv = document.createElement("canvas"); cv.width = W; cv.height = H; const g = cv.getContext("2d", { willReadFrequently: true })!;
  paint(g, r => { g.beginPath(); r.forEach((p, i) => i ? g.lineTo(p[0] - x0, p[1] - z0) : g.moveTo(p[0] - x0, p[1] - z0)); g.closePath(); });
  const px = g.getImageData(0, 0, W, H).data, d = new Float32Array(W * H); for (let i = 0; i < d.length; i++) d[i] = px[i * 4 + 3]! > 127 ? 0 : 99;
  const near = (i: number, j: number, c: number) => { if (d[j]! + c < d[i]!) d[i] = d[j]! + c; };
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; near(i, i - 1, 1); near(i, i - W, 1); near(i, i - W - 1, 1.414); near(i, i - W + 1, 1.414); }
  for (let y = H - 2; y > 0; y--) for (let x = W - 2; x > 0; x--) { const i = y * W + x; near(i, i + 1, 1); near(i, i + W, 1); near(i, i + W + 1, 1.414); near(i, i + W - 1, 1.414); }
  for (let n = 0; n < smooth; n++) { const s = d.slice(); for (let y = 2; y < H - 2; y++) for (let x = 2; x < W - 2; x++) { let v = 0; for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) v += s[(y + j) * W + x + i]!; d[y * W + x] = v / 25; } }
  return d;
}
interface Mark { x: number; z: number; ry: number; half: number }
/** Points about nine metres apart down the middle of every carriageway, where the gap field has its ridge. */
function centreLines(map: Region, d: Float32Array, lo: number, hi: number, kerb: number): Mark[] {
  const { x0, z0, W, H } = map, on = new Uint8Array(W * H), out: Mark[] = [], R = 7;
  for (let y = 3; y < H - 3; y++) for (let x = 3; x < W - 3; x++) { const i = y * W + x, v = d[i]!; if (v > lo && v < hi && Math.hypot(d[i + 2]! - d[i - 2]!, d[i + 2 * W]! - d[i - 2 * W]!) < 2.2) on[i] = 1; }
  for (let y = R; y < H - R; y++) for (let x = R; x < W - R; x++) {
    if (!on[y * W + x] || out.some(m => Math.hypot(m.x - x - x0, m.z - y - z0) < 9)) continue;
    let n = 0, sx = 0, sy = 0, xx = 0, yy = 0, xy = 0; for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) if (on[(y + j) * W + x + i]) { n++; sx += i; sy += j; xx += i * i; yy += j * j; xy += i * j; }
    sx /= n; sy /= n; xx = xx / n - sx * sx; yy = yy / n - sy * sy; xy = xy / n - sx * sy; const mid = (xx + yy) / 2, far = Math.hypot((xx - yy) / 2, xy);
    if (n < 9 || mid - far > (mid + far) * 0.13) continue; // a junction or a forecourt, not a street
    const a = Math.atan2(xy, mid + far - yy), m = { x: x + sx + x0, z: y + sy + z0, ry: Math.atan2(Math.cos(a), Math.sin(a)), half: d[y * W + x]! - kerb }; if (!out.some(q => Math.hypot(q.x - m.x, q.z - m.z) < 8)) out.push(m);
  }
  return out;
}
/**
 * Road polygons stop near the station. East of it the carriageway is inferred: open ground more than a pavement's
 * width from any building, and not so wide that it must be a square or a park.
 */
function streets(map: Region, mat: THREE.MeshStandardMaterial, blocks: readonly Block[]): Mark[] {
  const d = gaps(map, (g, line) => { g.fillStyle = "#fff"; for (const b of blocks) { line(b.ring); g.fill(); } }, 4), { x0, z0, W, H } = map;
  const plaza = S.to(150, -52), out = new Uint8Array(W * H), far = d.slice(); for (let i = 0; i < d.length; i++) { const x = (i % W) + x0, z = Math.floor(i / W) + z0, keep = Math.min(1, Math.max(0, (Math.hypot(x - plaza[0], z - plaza[1]) - 62) / 12)) * Math.min(1, Math.max(0, (x - 150) / 12)); if (keep < 1) far[i] = 0; out[i] = Math.min(255, d[i]! * 8) * (d[i]! > 4 && keep < 1 ? Math.min(1, 0.4 * keep + 0.2) : 1); }
  const field = new THREE.DataTexture(out, W, H, THREE.RedFormat); field.minFilter = field.magFilter = THREE.LinearFilter; field.unpackAlignment = 1; field.needsUpdate = true;
  const before = mat.onBeforeCompile; mat.onBeforeCompile = (s, r) => { before.call(mat, s, r); s.uniforms.uGap = { value: field }; s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nuniform sampler2D uGap;").replace("#include <roughnessmap_fragment>", `{float gap=texture2D(uGap,vec2((gW.x-(${x0.toFixed(1)}))/${W.toFixed(1)},(gW.z-(${z0.toFixed(1)}))/${H.toFixed(1)})).r*31.9;float px=max(fwidth(gap),.02);float road=smoothstep(4.2-px,4.2+px,gap)*(1.-smoothstep(17.,17.+px*2.,gap));float kerb=smoothstep(4.-px,4.,gap)*(1.-smoothstep(4.2,4.2+px,gap));float line=smoothstep(4.75-px,4.75,gap)*(1.-smoothstep(4.9,4.9+px,gap));
      vec3 tar=vec3(.2,.197,.19)*(.78+.34*h21(floor(gW.xz*60.))*(1.-smoothstep(.2,1.,fwidth(gW.x*60.)))+.3*vn(gW.xz*.22));tar*=1.-.3*smoothstep(.72,.8,vn(gW.xz*.09+7.))*smoothstep(.3,.6,vn(gW.xz*.6));tar=mix(tar,vec3(.7,.69,.66),line*.8);diffuseColor.rgb=mix(diffuseColor.rgb,tar,road);diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.42,.41,.39),kerb);}
      #include <roughnessmap_fragment>`); }; const key = mat.customProgramCacheKey() + "-gap"; mat.customProgramCacheKey = () => key;
  return centreLines(map, far, 6.4, 16, 4.2);
}

export const sum = (r: readonly P2[]) => r.reduce((a, p, i) => { const q = r[(i + 1) % r.length]!; return a + p[0] * q[1] - q[0] * p[1]; }, 0);
/** Outlines ordered so walls face out. */
export const outward = (r: readonly P2[]) => (sum(r) > 0 ? [...r].reverse() : [...r]);
export function flat(ring: readonly P2[], holes: readonly P2[][], y: number | ((x: number, z: number) => number)): THREE.BufferGeometry {
  const v = (r: readonly P2[]) => r.map(p => new THREE.Vector2(p[0], -p[1]));
  const a = v(ring), b = holes.map(v), shape = new THREE.Shape(a); shape.holes = b.map(h => new THREE.Path(h));
  const g = new THREE.ShapeGeometry(shape); g.rotateX(-Math.PI / 2); g.deleteAttribute("uv");
  const p = g.getAttribute("position"); for (let i = 0; i < p.count; i++) p.setY(i, typeof y === "number" ? y : y(p.getX(i), p.getZ(i)));
  return g.index ? g.toNonIndexed() : g;
}

export const mixP = (a: P2, b: P2, t: number): P2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
export const streetMaterials = () => ({ stone: material("granite", { rough: 0.6 }), paint: material("plain", { rough: 0.5 }), steel: material("metal", { metal: 0.8, rough: 0.35 }), rough: material("plain", { rough: 0.95 }), wood: material("wood", { rough: 0.55 }), marble: material("marble", { rough: 0.2 }), leaf: material("grass", { rough: 0.95 }) });

/** Openings in the street ground: the cutting, the Kōshū-kaidō deck and both exits. */
export function groundHoles(): P2[][] {
  const { north, south } = deckEdge;
  return [CORRIDOR, [...north, ...[...south].reverse()], ...EXITS.map(e => S.rect(e.u0, e.u1, EXIT_W.hole[0], EXIT_W.hole[1]))];
}
/** The stone ground at street level, with the openings cut out. */
export function groundGeometry(): THREE.BufferGeometry {
  // The openings overlap (the deck crosses the cutting), so merge them before cutting; ShapeGeometry holes cannot overlap.
  type Poly = [number, number][][];
  const cut = groundHoles().map(h => [h.map(p => [p[0], p[1]] as [number, number])] as Poly);
  const parts = polygonClipping.difference([GROUND.map(p => [p[0], p[1]] as [number, number])] as Poly, ...cut)
    .map(poly => flat(poly[0]!.slice(0, -1), poly.slice(1).map(h => h.slice(0, -1)), 0));
  return mergeGeometries(parts)!;
}

/** Draws the street inside `ring`, less `extraHoles`. Without a ring it is the whole district, with the carriageways nobody surveyed inferred. `hallFrame` is the frame `HALL` stands in for the caller. */
export function buildStreet(root: THREE.Group, kit: Kit, blocks: readonly Block[], rnd: () => number, ring: readonly P2[] = GROUND, extraHoles: readonly P2[][] = [], hallFrame: Frame = S) {
  const whole = ring === GROUND, map = region(ring), M = streetMaterials(), L = lamp(2.4);
  const { north, south } = deckEdge, deckRing: P2[] = [...north, ...[...south].reverse()], exitRings = whole ? EXITS.map(e => S.rect(e.u0, e.u1, EXIT_W.hole[0], EXIT_W.hole[1])) : [];
  const wholeGround = whole && !extraHoles.length;
  const holes = wholeGround ? groundHoles() : [CORRIDOR, deckRing, ...exitRings, ...extraHoles];

  // Ground and roads.
  const stone = new THREE.Mesh(wholeGround ? groundGeometry() : flat(ring, holes, 0), material("granite", { rough: 0.75, angle: 0.15 })); stone.geometry.computeVertexNormals(); stone.receiveShadow = true;
  const tint = (m: THREE.Mesh, c: number) => { const n = m.geometry.getAttribute("position").count, a = new Float32Array(n * 3), k = new THREE.Color(c); for (let i = 0; i < n; i++) k.toArray(a, i * 3); m.geometry.setAttribute("color", new THREE.BufferAttribute(a, 3)); const mat = (m.material as THREE.MeshStandardMaterial).clone(); mat.onBeforeCompile = (m.material as THREE.MeshStandardMaterial).onBeforeCompile; const key = (m.material as THREE.MeshStandardMaterial).customProgramCacheKey() + "-vc"; mat.customProgramCacheKey = () => key; mat.vertexColors = true; m.material = mat; };
  tint(stone, 0xb2aea5); const marks = whole ? streets(map, stone.material as THREE.MeshStandardMaterial, blocks) : []; root.add(stone);
  type Poly = [number, number][][]; const cut = holes.map(h => [h.map(p => [p[0], p[1]] as [number, number])] as Poly), pieces: THREE.BufferGeometry[] = [], roads: P2[][] = [];
  for (const r of [...surface.roads, ...east.roads]) {
    const lane = r.rings[0]!.map(p => [p[0]!, -p[1]!] as [number, number]); roads.push(lane);
    let diff: ReturnType<typeof polygonClipping.difference>, clipped: ReturnType<typeof polygonClipping.intersection>;
    try { diff = polygonClipping.difference([lane], ...cut); }
    catch (e) { reportClipError(r.id, e); continue; }
    if (whole) clipped = diff;
    else {
      try { clipped = polygonClipping.intersection(diff, [ring.map(p => [p[0], p[1]] as [number, number])]); }
      catch (e) { reportClipError(r.id, e); continue; }
    }
    for (const poly of clipped) pieces.push(flat(poly[0]!.slice(0, -1), poly.slice(1).map(h => h.slice(0, -1)), 0.012));
  }
  const road = new THREE.Mesh(mergeGeometries(pieces)!, material("asphalt", { rough: 0.9 })); road.geometry.computeVertexNormals(); road.receiveShadow = true; tint(road, 0x85868a); root.add(road);
  const onRoad = (x: number, z: number) => roads.some(r => inside(r, x, z)), taken = (x: number, z: number) => holes.some(h => inside(h, x, z)) || inside(WORKS, x, z) || blocks.some(b => inside(b.ring, x, z)) || (!whole && !inside(ring, x, z));

  // Centre dashes, and a crossing every so often.
  const lanes = [...marks.filter(m => !onRoad(m.x, m.z)), ...centreLines(map, gaps(map, (g, line) => { g.fillStyle = "#fff"; g.fillRect(0, 0, map.W, map.H); g.globalCompositeOperation = "destination-out"; for (const r of roads) { line(r); g.fill(); g.lineWidth = 0.8; g.stroke(); } }, 2), 3, 14, 0)].filter(m => !taken(m.x, m.z)), zebra: Mark[] = [];
  for (const m of lanes) {
    if (!whole && !inside(ring, m.x, m.z)) continue;
    const c = Math.cos(m.ry), s = Math.sin(m.ry);
    if (m.half > 2.6 && m.half < 11 && !zebra.some(z => Math.hypot(z.x - m.x, z.z - m.z) < 52)) { zebra.push(m); for (let q = -m.half + 0.8; q < m.half - 0.5; q += 0.92) kit.box(M.paint, 0xd6d4cc, m.x + c * q, 0.02, m.z - s * q, 0.46, 0.012, 3.4, m.ry); for (const e of [-1, 1]) kit.box(M.paint, 0xd6d4cc, m.x + s * e * 3.6 + (c * e * m.half) / 2, 0.02, m.z + c * e * 3.6 - (s * e * m.half) / 2, m.half - 0.7, 0.012, 0.32, m.ry); }
    else kit.box(M.paint, 0xd6d4cc, m.x, 0.02, m.z, 0.14, 0.012, 4.4, m.ry);
  }

  // The deck, its parapets and lamps.
  const deckGeo: THREE.BufferGeometry[] = [], quad = (a: P2, b: P2, c: P2, d: P2, ya: number, yb: number, dy: number) => { const g = new THREE.BufferGeometry(); const v = (p: P2, y: number) => [p[0], y + dy, p[1]]; g.setAttribute("position", new THREE.Float32BufferAttribute([v(a, ya), v(d, ya), v(b, yb), v(b, yb), v(d, ya), v(c, yb)].flat(), 3)); deckGeo.push(g); };
  const walkGeo: THREE.BufferGeometry[] = [];
  for (let i = 0; i + 1 < DECK.length; i++) {
    const p = DECK[i]!, q = DECK[i + 1]!, c0: P2 = [p[0], p[1]], c1: P2 = [q[0], q[1]], e = (side: P2, c: P2, d: number): P2 => { const l = Math.hypot(side[0] - c[0], side[1] - c[1]); return mixP(c, side, d / l); };
    quad(e(north[i]!, c0, 8.6), e(north[i + 1]!, c1, 8.6), e(south[i + 1]!, c1, 8.6), e(south[i]!, c0, 8.6), p[2], q[2], 0.005);
    const keep = deckGeo.length;
    quad(north[i]!, north[i + 1]!, e(north[i + 1]!, c1, 8.6), e(north[i]!, c0, 8.6), p[2], q[2], 0.02); quad(e(south[i]!, c0, 8.6), e(south[i + 1]!, c1, 8.6), south[i + 1]!, south[i]!, p[2], q[2], 0.02);
    walkGeo.push(...deckGeo.splice(keep));
    const L2 = Math.hypot(q[0] - p[0], q[1] - p[1]), n = Math.ceil(L2 / 4);
    for (let t = 0; t < n; t++) {
      const f = (t + 0.5) / n, y = p[2] + (q[2] - p[2]) * f, c = mixP(c0, c1, f), ry = Math.atan2(q[0] - p[0], q[1] - p[1]), pitch = -Math.atan2(q[2] - p[2], L2);
      kit.box(M.paint, 0xf2efe6, c[0], y + 0.02, c[1], 0.14, 0.015, 2.2, ry, pitch);
      for (const [side, d] of [[north, 0], [south, 1]] as const) {
        const a = mixP(side[i]!, side[i + 1]!, f), dir = Math.atan2(side[i + 1]![0] - side[i]![0], side[i + 1]![1] - side[i]![1]), sl = Math.hypot(side[i + 1]![0] - side[i]![0], side[i + 1]![1] - side[i]![1]) / n;
        // The caller's hall: Grand's stands in S, the Explorer's in EXPLORER_SOUTH.
        const [u, w] = hallFrame.from(a[0], a[1]), hall = !d && u > HALL.u0 - 1.5 && u < HALL.u1 + 1.5 && w > 140;
        if (!hall) { kit.box(M.steel, 0x7b858a, a[0], y + 1.08, a[1], 0.09, 0.07, sl, dir, pitch); for (let b = 0; b < 4; b++) { const m = mixP(side[i]!, side[i + 1]!, (t + (b + 0.5) / 4) / n); kit.box(M.steel, 0x7b858a, m[0], y + 0.55, m[1], 0.04, 1.05, 0.04, dir); } }
        if (t % 5 === 2 && !hall) { const s = mixP(a, c, 0.06); streetLamp(s[0], y, s[1], Math.atan2(c[0] - a[0], c[1] - a[1])); }
      }
      if (y > 5.5) kit.box(M.rough, 0x7f8281, c[0], y - 0.75, c[1], 30, 0.7, L2 / n + 0.05, ry);
    }
  }
  for (const [list, mat, c] of [[deckGeo, material("asphalt", { rough: 0.9 }), 0x55575a], [walkGeo, material("granite", { rough: 0.7 }), 0xb3b0a8]] as const) { const m = new THREE.Mesh(mergeGeometries([...list])!, mat); m.geometry.computeVertexNormals(); m.receiveShadow = m.castShadow = true; tint(m, c); root.add(m); }

  // The deck's retaining walls: one continuous sloping prism per deck stretch and side, its top at the deck
  // height less 0.4 (meeting the ground where it rises above it), base at -0.4 and half width 0.25. Mitered at
  // the deck corners so the stretches share their corners without steps, holes or cracks.
  {
    const hw = 0.25, base = -0.4, heights = DECK.map(d => d[2]), pos: number[] = [], idx: number[] = [];
    const add = (x: number, y: number, z: number) => { pos.push(x, y, z); return pos.length / 3 - 1; };
    const tri = (a: number, b: number, c: number) => idx.push(a, b, c);
    const quad = (a: number, b: number, c: number, d: number) => { tri(a, b, c); tri(a, c, d); };
    for (const edge of [north, south]) {
      const cs: P2[] = [];
      for (let i = 0; i + 1 < edge.length; i++) {
        const dx = edge[i + 1]![0] - edge[i]![0], dz = edge[i + 1]![1] - edge[i]![1], l = Math.hypot(dx, dz);
        cs.push([-dz / l, dx / l]);
      }
      const off = edge.map((_, i): P2 => {
        const a = cs[Math.max(0, i - 1)]!, b = cs[Math.min(cs.length - 1, i)]!;
        if (a === b) return [a[0] * hw, a[1] * hw];
        const s = hw / (1 + a[0] * b[0] + a[1] * b[1]);
        return [(a[0] + b[0]) * s, (a[1] + b[1]) * s];
      });
      for (let i = 0; i + 1 < edge.length; i++) {
        const a = heights[i]! - 0.4, b = heights[i + 1]! - 0.4;
        if (a <= 0 && b <= 0) continue;
        const f0 = a <= 0 ? -a / (b - a) : 0, f1 = b <= 0 ? -a / (b - a) : 1;
        const y0 = a + (b - a) * f0, y1 = a + (b - a) * f1;
        const A = edge[i]!, B = edge[i + 1]!, oA = off[i]!, oB = off[i + 1]!;
        const across = (f: number, sgn: number): P2 => [
          A[0] + (B[0] - A[0]) * f + sgn * (oA[0] + (oB[0] - oA[0]) * f),
          A[1] + (B[1] - A[1]) * f + sgn * (oA[1] + (oB[1] - oA[1]) * f),
        ];
        const L0 = across(f0, 1), R0 = across(f0, -1), L1 = across(f1, 1), R1 = across(f1, -1);
        const L0t = add(L0[0], y0, L0[1]), R0t = add(R0[0], y0, R0[1]), L1t = add(L1[0], y1, L1[1]), R1t = add(R1[0], y1, R1[1]);
        const L0b = add(L0[0], base, L0[1]), R0b = add(R0[0], base, R0[1]), L1b = add(L1[0], base, L1[1]), R1b = add(R1[0], base, R1[1]);
        quad(L0t, L1t, R1t, R0t);
        quad(L0t, L0b, L1b, L1t);
        quad(R0t, R1t, R1b, R0b);
        tri(L0b, R0b, R1b); tri(L0b, R1b, L1b);
      }
    }
    // Non-indexed triangles give every planar face its own normal: sharing the top and underside normals with
    // the vertical sides would lean the side normals and shear the stone tile joints on the slopes.
    const p: number[] = [];
    for (const vi of idx) p.push(pos[vi * 3]!, pos[vi * 3 + 1]!, pos[vi * 3 + 2]!);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
    g.computeVertexNormals();
    const wallMat = M.stone.clone();
    wallMat.onBeforeCompile = M.stone.onBeforeCompile;
    wallMat.customProgramCacheKey = M.stone.customProgramCacheKey;
    wallMat.color.setHex(0x8f918f);
    kit.mesh(g, wallMat).name = "west-street-deck-wall";
  }

  function streetLamp(x: number, y: number, z: number, ry: number) { kit.in(x, y, z, ry, () => { kit.rod(M.steel, 0x3b4246, 0, 3.6, 0, 0.06, 7.2); kit.box(M.steel, 0x3b4246, 0, 7.15, 0.75, 0.07, 0.07, 1.5); kit.box(M.steel, 0x3b4246, 0, 7.12, 1.4, 0.26, 0.09, 0.7); kit.box(L, 0xffe9c8, 0, 7.06, 1.4, 0.2, 0.03, 0.6); }); }
  function tree(x: number, z: number, s: number, y = 0) {
    kit.rod(M.wood, 0x5b4636, x, y + 1.6 * s, z, 0.11 * s, 3.2 * s); kit.box(M.steel, 0x565b5e, x, y + 0.02, z, 1.3, 0.04, 1.3);
    const autumn = [0x7d8a35, 0xb79a2f, 0x55703a, 0xc4a336][Math.floor(rnd() * 4)]!;
    for (let i = 0; i < 7; i++) { const a = i * 2.4, r = (i ? 0.75 : 0) * s; kit.put("leaf", M.leaf, new THREE.Color(autumn).offsetHSL(0, 0, (rnd() - 0.5) * 0.09).getHex(), x + Math.cos(a) * r, y + (3.4 + (i % 3) * 0.72) * s, z + Math.sin(a) * r, 1.9 * s, 1.55 * s, 1.9 * s, a, a * 0.4); }
  }
  /** Trees and lamps along the shopfronts, nothing within reach of a door. `front` dresses a bay of the façade. Returns where people can stand. */
  function alongStores(stores: readonly Block[], doors: readonly Pick<Door, "x" | "y" | "z">[], front?: (b: Block, x: number, z: number, ry: number, width: number, i: number, k: number) => void): P2[] {
    const people: P2[] = [];
    for (const b of stores) {
      const ring = outward(b.ring);
      ring.forEach((p, i) => {
        const q = ring[(i + 1) % ring.length]!, len = Math.hypot(q[0] - p[0], q[1] - p[1]); if (len < 5) return;
        const tx = (q[0] - p[0]) / len, tz = (q[1] - p[1]) / len, nx = -tz, nz = tx, n = Math.floor(len / 5.2), ry = Math.atan2(nx, nz);
        for (let k = 0; k < n; k++) {
          const s = (k + 0.5) * (len / n), x = p[0] + tx * s, z = p[1] + tz * s, door = doors.some(d => d.y === 0 && Math.hypot(d.x - x, d.z - z) < 6.4);
          if (inCorridor(x + nx * 2, z + nz * 2) || taken(x + nx * 1.4, z + nz * 1.4)) continue;
          if (!door) front?.(b, x, z, ry, len / n, i, k);
          const ox = x + nx * 4.6, oz = z + nz * 4.6;
          if (k % 2 === 0 && !door && !onRoad(ox, oz) && !taken(ox, oz)) { if (k % 4 === 0) tree(ox, oz, 1.25 + rnd() * 0.4); else streetLamp(ox, 0, oz, ry); }
          if (!onRoad(x + nx * 2.6, z + nz * 2.6)) people.push([x + nx * 2.6, z + nz * 2.6]);
        }
      });
    }
    return people;
  }
  /** The fence round the west side works. */
  function hoarding() {
    const works = outward(WORKS);
    works.forEach((p, i) => { const q = works[(i + 1) % works.length]!, l = Math.hypot(q[0] - p[0], q[1] - p[1]), n = Math.max(1, Math.round(l / 6)); for (let k = 0; k < n; k++) { const m = mixP(p, q, (k + 0.5) / n), ry = Math.atan2(-(q[1] - p[1]), q[0] - p[0]); kit.in(m[0], 0, m[1], ry, () => { kit.box(M.paint, 0xf1f2ee, 0, 1.6, 0, l / n, 3.2, 0.12); kit.box(M.paint, 0x2d8f76, 0, 0.2, 0, l / n + 0.01, 0.4, 0.14); if (k % 2 === 0) kit.sign(0, 1.9, 0.07, 5, 0.9, 0, "works", (g, w, h) => { g.fillStyle = "#f1f2ee"; g.fillRect(0, 0, w, h); text(g, "新宿駅西口地区　工事中", 500, h * 0.4, 72, "#1c5a49", { align: "center", weight: 700 }); text(g, "Redevelopment in progress", 500, h * 0.75, 34, "#1c5a49", { align: "center" }); }, { lit: 0 }); }); } });
  }
  return { stone, road, onRoad, taken, streetLamp, tree, alongStores, hoarding };
}
