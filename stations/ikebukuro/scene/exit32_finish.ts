// Ikebukuro Exit 32 (2026-12-17 JST). Only the opening and slab heights are survey data.
// The stone parapets, exposed canopy frame and number plates are illustrative finishes.
// No floor over the staircase, no pavement beyond it, no collision or access claims.
import type * as THREE_NS from "three";
import { X32_MOUTH } from "./exit32_mouth.ts";

type Three = typeof THREE_NS;
type Point = THREE_NS.Vector3;
type ToRenderer = (e: number, n: number, tp: number) => Point;

export function buildExit32Finish(THREE: Three, toRenderer: ToRenderer) {
  const { inner, outer, top, lowerCeiling, roof, headroom } = X32_MOUTH;
  const a = inner[0]!, b = inner[1]!, d = inner[3]!;
  // Metres across the mouth towards the east and along it towards the top tread at the north end.
  const width = Math.hypot(b[0] - a[0], b[1] - a[1]), length = Math.hypot(d[0] - a[0], d[1] - a[1]);
  const at = (w: number, s: number, h: number) => toRenderer(
    a[0] + (b[0] - a[0]) * w / width + (d[0] - a[0]) * s / length,
    a[1] + (b[1] - a[1]) * w / width + (d[1] - a[1]) * s / length, top + h);

  const positions: number[] = [], colors: number[] = [], color = new THREE.Color();
  function vertex(p: Point, hex: number, gain: number) {
    color.setHex(hex).multiplyScalar(gain);
    positions.push(p.x, p.y, p.z);
    colors.push(color.r, color.g, color.b);
  }
  function quad(p: Point, q: Point, r: Point, t: Point, hex: number, low = 1, high = low) {
    vertex(p, hex, low); vertex(q, hex, low); vertex(r, hex, high);
    vertex(p, hex, low); vertex(r, hex, high); vertex(t, hex, high);
  }
  // One baked vertex-colour batch. The dark foot, lighter top and cooler cut ends give the stone its relief.
  function block(w0: number, w1: number, s0: number, s1: number, y0: number, y1: number, hex: number, foot = 0.78) {
    const row = (y: number) => [at(w0, s0, y), at(w1, s0, y), at(w1, s1, y), at(w0, s1, y)] as const;
    const lo = row(y0), hi = row(y1);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4, light = i === 0 ? 0.93 : i === 1 ? 1 : i === 2 ? 0.72 : 0.88;
      quad(lo[i]!, lo[j]!, hi[j]!, hi[i]!, hex, light * foot, light);
    }
    quad(...lo, hex, 0.59); quad(...hi, hex, 1.13);
  }

  // Match the surveyed corners exactly. Inner starts at SW, outer starts at NW. The fourth
  // side of the trim at the top of the flight is a flush sill, never a raised crosspiece.
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4, p = outer[j]!, q = outer[(j + 1) % 4]!;
    quad(toRenderer(...inner[i]!, top), toRenderer(...inner[j]!, top), toRenderer(...q, top), toRenderer(...p, top),
      i === 2 ? 0xaba69b : 0xb7b4ac, 0.90, 1);
    quad(toRenderer(...p, lowerCeiling), toRenderer(...q, lowerCeiling), toRenderer(...q, top), toRenderer(...p, top),
      0x9e9990, 0.48, 0.85);
  }

  const dark = 0x303a3e, metal = 0x808b8e, lip = 0xd0d5d2, gold = 0xf9bf37;
  const beam = headroom - top, cap = roof - top - 0.004;
  const ribs = [0.065, length * 0.32, length * 0.63, length - 0.36];
  const end = length - 0.06;
  for (const side of [-1, 1]) {
    const w = (depth: number) => side < 0 ? -depth : width + depth;
    // The narrowest ring is 99 mm. Keep even the folded cap and the number plate off the stair side.
    block(w(0.023), w(0.081), 0, end, 0, 0.906, 0x484d4e);
    for (let i = 0; i < 8; i++) {
      const s0 = end * i / 8, s1 = end * (i + 1) / 8;
      block(w(0.017), w(0.087), s0 + 0.005, s1 - 0.005, 0.08, 0.881, i % 3 === 0 ? 0xb4ac9f : 0xaea89d, 0.64);
    }
    block(w(0.011), w(0.092), 0, end, 0.906, 0.949, metal);
    block(w(0.010), w(0.093), 0, end, 0.949, 0.958, lip);
    // Slim powder-coated columns, brushed edge and a shadow reveal beneath the existing roof.
    for (const [i, s] of ribs.entries()) {
      const pier = i === ribs.length - 1 && side < 0;
      const from = pier ? length - 0.93 : s - 0.055, to = pier ? length - 0.10 : s + 0.055;
      block(w(0.031), w(0.089), from, to, 0.958, beam, dark);
      for (const t of [from + 0.005, to - 0.021]) block(w(0.024), w(0.031), t, t + 0.016, 0.958, beam, metal);
      if (pier) {
        // Fine vertical reveals on the back of the number panel, away from the open north end.
        for (let k = 1; k < 12; k++) {
          const t = from + k * (to - from) / 12;
          block(w(0.027), w(0.031), t, t + 0.008, 0.958, beam, 0x515c5f);
        }
      }
    }
    block(w(0.012), w(0.090), 0, end, beam, cap, dark);
    block(w(0.008), w(0.012), 0, end, beam + 0.03, beam + 0.05, lip);
  }
  // Back of the well, above the street slab. The real ascending flight continues underneath it.
  block(-0.086, width + 0.086, -0.087, -0.020, 0, 0.906, 0xafa99e, 0.60);
  block(-0.090, width + 0.090, -0.091, -0.012, 0.906, 0.958, metal);
  // Open framework only. Nothing over the aperture below TP 34.90, no fabricated ceiling or walkway.
  for (const s of ribs) {
    block(-0.012, width + 0.012, s - 0.060, s + 0.060, beam + 0.016, cap, 0x465052);
    block(-0.012, width + 0.012, s - 0.061, s + 0.061, beam + 0.002, beam + 0.016, metal);
    block(0.245, width - 0.245, s - 0.018, s + 0.018, beam, beam + 0.002, 0xfff7dc);
  }

  // Two faces of the same exit marker. Vector numerals stay crisp on the phone and need no font or texture.
  const three = new THREE.Shape();
  three.moveTo(0, 0.12).quadraticCurveTo(0.11, 0, 0.34, 0).quadraticCurveTo(0.68, 0, 0.68, 0.265)
    .quadraticCurveTo(0.68, 0.415, 0.52, 0.474).quadraticCurveTo(0.71, 0.52, 0.71, 0.702)
    .quadraticCurveTo(0.71, 1, 0.33, 1).quadraticCurveTo(0.11, 1, 0, 0.865).lineTo(0.105, 0.733)
    .quadraticCurveTo(0.20, 0.823, 0.325, 0.823).quadraticCurveTo(0.493, 0.823, 0.493, 0.70)
    .quadraticCurveTo(0.493, 0.575, 0.30, 0.575).lineTo(0.20, 0.575).lineTo(0.20, 0.404)
    .lineTo(0.295, 0.404).quadraticCurveTo(0.466, 0.404, 0.466, 0.278)
    .quadraticCurveTo(0.466, 0.172, 0.322, 0.172).quadraticCurveTo(0.20, 0.172, 0.10, 0.253).closePath();
  const two = new THREE.Shape();
  two.moveTo(0.01, 0.155).quadraticCurveTo(0.13, 0, 0.36, 0).quadraticCurveTo(0.69, 0, 0.69, 0.282)
    .quadraticCurveTo(0.69, 0.475, 0.48, 0.65).lineTo(0.29, 0.804).lineTo(0.70, 0.804)
    .lineTo(0.70, 0.985).lineTo(0.01, 0.985).lineTo(0.01, 0.825).lineTo(0.34, 0.523)
    .quadraticCurveTo(0.48, 0.397, 0.48, 0.29).quadraticCurveTo(0.48, 0.18, 0.34, 0.18)
    .quadraticCurveTo(0.20, 0.18, 0.12, 0.287).closePath();
  const mark = (point: (x: number, y: number, depth: number) => Point, size: number) => {
    const face = (halfW: number, halfH: number, depth: number, hue: number) =>
      quad(point(-halfW, -halfH, depth), point(halfW, -halfH, depth), point(halfW, halfH, depth), point(-halfW, halfH, depth), hue);
    face(size * 1.20, size * 0.72, 0, 0x1d2425);
    face(size * 1.15, size * 0.67, 0.003, gold);
    for (const [i, shape] of [three, two].entries()) {
      const path = shape.getPoints(5);
      for (const tri of THREE.ShapeUtils.triangulateShape(path, [])) for (const index of tri) {
        const p = path[index]!;
        vertex(point((p.x + i * 0.795 - 0.75) * size, (0.5 - p.y) * size, 0.006), 0x161d1f, 1);
      }
    }
  };
  mark((x, y, dep) => at(-0.022 + dep, length - 0.515 + x, 1.46 + y), 0.286);
  mark((x, y, dep) => at(width * 0.34 + x, ribs[3]! - 0.064 - dep, (beam + cap) * 0.5 + y), 0.128);

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  const material = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(geometry, material);
  const twin = new THREE.MeshNormalMaterial({ side: THREE.DoubleSide, blending: THREE.NoBlending, transparent: true, opacity: 0 });
  twin.allowOverride = false;
  mesh.name = "ikebukuro-x32-finish";
  mesh.userData = { gteki_role: "stairs_ramps", gteki_source: "procedural", gteki_gtao_twin: twin };
  mesh.updateMatrixWorld(true);
  mesh.matrixAutoUpdate = false;
  return { mesh, dispose() { geometry.dispose(); material.dispose(); twin.dispose(); } };
}
