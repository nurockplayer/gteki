// "Access unverified" fences from scene/access_fences.json (pipeline/build_access.py). They run along
// the outline of the routable areas, so free walking stays on floor whose access is verified. Invisible
// collision all round, plus a labelled panel where floor carries on outside. No route data. The panel is painted
// as a station barrier panel (the `?next=1` preview keeps its temporary hoarding); one texture, one draw. Runs of
// LONG_M or more show the same texture through a shader patch: light satin enamel, one dark warning plaque per P modules.
import type * as THREE_NS from "three";
import { FONT } from "./signs.ts";
import { RAIL_FACE_OFFSET } from "./kit.ts";

export interface AccessFences {
  label: { ja: string; en: string };
  /** Collision panels: ends in ENU x, y (m), bottom and top in ENU z (m). */
  fences: { a: number[]; b: number[]; z0: number; z1: number }[];
  /** Labelled stretches where floor carries on outside: ends in ENU x, y, floor height z (m). */
  marks: { a: number[]; b: number[]; z: number }[];
}

const TILE_W = 1.2; // m of fence per panel module (one label each)
const PANEL_H = 0.6; // visible panel height (m), under the cat camera's 0.7 m eye line (#854); the collider is full height
const W = 512, H = 256; // canvas px for one module, TILE_W x PANEL_H: ~427 px/m both ways, ~1 texel per px at 2.2 m
// The label block of the barrier panel is at most LABEL_MAX_PX wide, centred between the module's expansion seams.
// With clearance it spans LABEL_SPAN <= 0.5 of a module, which is what lets span() always find a layout that
// cuts no label in two (a run laid out about a label or about a seam: one of the two always clears both ends).
const LABEL_MAX_PX = 232;
const LABEL_SPAN = (LABEL_MAX_PX + 2 * 8) / W;
// Long runs: P modules per cycle, the first keeping the panel's own dark field and lettering as a plaque (texels at full
// resolution, a 2 px stainless frame round them). From LONG_M a face shows at least two whole plaques.
const P = 4, LONG_M = 2 * P * TILE_W;
const PLAQUE = { x: W / 2 - 134, y: 28, w: 268, h: 196 }; // px in the module; holds the label block (26..226 px high)
const PLAQUE_SPAN = (PLAQUE.w + 2 * 8) / W;

// Default look: a manufactured station barrier panel, not tape. Satin aluminium cap and kick plate, a restrained
// painted infill the lettering reads against (contrast ~11:1), amber edge lines, expansion seams at the module ends,
// countersunk fasteners and painted contact occlusion under the cap and at the floor. Opaque: nothing shows through.
const PANEL = {
  infill: "#2f3438",
  ink: "#f4f2ec",
  amber: "#d39a24",
  aluHi: "#d6d9da",
  alu: "#adb2b5",
  aluLo: "#7b8184",
  seam: "#141719",
  bevel: "#4b5157",
  shade: ["#1c2023", "#23272b", "#292e32"], // under the cap, darkest first
  contact: "#16191b",
} as const;

/** One label split at the space nearest its middle (「通行可否 未確認」 -> 通行可否 / 未確認), so it fits half a module. */
function splitLabel(text: string): string[] {
  const t = text.trim();
  let best = -1, bestLen = 0;
  for (const m of t.matchAll(/\s+/g)) {
    const d = Math.abs(m.index! + m[0].length / 2 - t.length / 2);
    if (best < 0 || d < Math.abs(best + bestLen / 2 - t.length / 2)) {
      best = m.index!;
      bestLen = m[0].length;
    }
  }
  return best < 0 ? [t] : [t.slice(0, best), t.slice(best + bestLen)];
}

/** Lines at `base` px, scaled down uniformly (never squashed) only if one is wider than the label block. */
function fitLines(g: CanvasRenderingContext2D, text: string, weight: number, base: number) {
  const lines = splitLabel(text);
  const width = (s: string) => {
    g.font = `${weight} ${base}px ${FONT}`;
    const m = g.measureText(s) as TextMetrics | undefined;
    return m?.width ?? [...s].reduce((w, ch) => w + (ch.charCodeAt(0) > 0x2e7f ? 1 : ch === " " ? 0.3 : 0.62), 0) * base;
  };
  const widest = Math.max(...lines.map(width));
  const size = widest > LABEL_MAX_PX ? Math.floor((base * LABEL_MAX_PX) / widest) : base;
  return { lines, size, font: `${weight} ${size}px ${FONT}` };
}

function paintPanel(g: CanvasRenderingContext2D, label: { ja: string; en: string }) {
  const band = (style: string, y: number, h: number, x = 0, w = W) => {
    g.fillStyle = style;
    g.fillRect(x, y, w, h);
  };
  band(PANEL.infill, 0, H);
  // Satin aluminium top cap with its rolled highlight, and the shadow it throws on the infill.
  band(PANEL.aluLo, 0, 2);
  band(PANEL.aluHi, 2, 3);
  band(PANEL.alu, 5, 7);
  band(PANEL.aluLo, 12, 2);
  PANEL.shade.forEach((s, i) => band(s, 14 + i * 2, 2));
  // Amber edge marking along the top and the foot of the infill: the boundary reads without hatching.
  band(PANEL.amber, 22, 4);
  band(PANEL.amber, 226, 4);
  // Kick plate, with the floor's contact occlusion under it.
  band(PANEL.shade[0], 230, 2);
  band(PANEL.aluHi, 232, 2);
  band(PANEL.alu, 234, 12);
  band(PANEL.aluLo, 246, 4);
  band(PANEL.contact, 250, 6);
  // Expansion seam at the module ends (the texture wraps, so each edge carries half of it), with a bevel on the infill.
  band(PANEL.seam, 0, H, 0, 3);
  band(PANEL.seam, 0, H, W - 3, 3);
  band(PANEL.bevel, 26, 200, 3, 1);
  band(PANEL.bevel, 26, 200, W - 4, 1);
  // Countersunk fasteners holding the infill either side of each seam, clear of the label block.
  for (const x of [16, W - 16]) {
    for (const y of [38, 214]) {
      g.fillStyle = PANEL.aluLo;
      g.beginPath();
      g.arc(x, y, 4.5, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = PANEL.alu;
      g.beginPath();
      g.arc(x - 0.5, y - 0.5, 3, 0, Math.PI * 2);
      g.fill();
    }
  }
  // Both languages, stacked in the middle of the infill (between the amber lines), centred on the module.
  const ja = fitLines(g, label.ja, 700, 46);
  const en = fitLines(g, label.en, 600, 34);
  const rows = [
    ...ja.lines.map((text) => ({ text, font: ja.font, h: ja.size * 1.04 })),
    ...en.lines.map((text) => ({ text, font: en.font, h: en.size * 1.08 })),
  ];
  const gap = ja.size * 0.33;
  let y = 126 - (rows.reduce((s, r) => s + r.h, 0) + gap) / 2;
  g.fillStyle = PANEL.ink;
  g.textAlign = "center";
  g.textBaseline = "middle";
  rows.forEach((r, i) => {
    if (i === ja.lines.length) y += gap;
    g.font = r.font;
    g.fillText(r.text, W / 2, y + r.h / 2);
    y += r.h;
  });
}

/** The `?next=1` preview's temporary hoarding, unchanged: grey field, a thin hatched top band, one line per language. */
function paintHoarding(g: CanvasRenderingContext2D, label: { ja: string; en: string }) {
  g.fillStyle = "#62676c";
  g.fillRect(0, 0, W, H);
  const bandHeight = 14;
  g.fillStyle = "#38352d";
  g.fillRect(0, 0, W, bandHeight);
  // A thin top band marks the preview hoarding as temporary.
  g.save();
  g.beginPath();
  g.rect(0, 0, W, bandHeight);
  g.clip();
  for (let x = -64; x < W + 64; x += 64) {
    g.fillStyle = "#ba9d55";
    g.beginPath();
    g.moveTo(x, bandHeight);
    g.lineTo(x + 32, 0);
    g.lineTo(x + 64, 0);
    g.lineTo(x + 32, bandHeight);
    g.fill();
  }
  g.restore();
  g.fillStyle = "#ffffff";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.font = `700 58px ${FONT}`;
  g.fillText(label.ja, W / 2, 106);
  g.font = `700 42px ${FONT}`;
  g.fillText(label.en, W / 2, 166);
}

function paintLabel(label: { ja: string; en: string }, hoarding: boolean): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d", { willReadFrequently: true })!;
  if (hoarding) paintHoarding(g, label);
  else paintPanel(g, label);
  return c;
}

/**
 * Texture u (modules) at the start and end of a barrier-panel face `len` m long, with marks `half` wide each side at
 * u = k * period + 0.5 (labels: period 1, seams on whole u; plaques: period P). The run is laid out symmetric about its
 * middle, centred on a mark or midway between two, whichever cuts no mark at either end (the mark-centred one when both
 * do and it shows at least as many). u always spans len / TILE_W, so the lettering keeps its size and proportions; a
 * stretch shorter than the label block shows the plain panel.
 */
function span(len: number, period: number, half: number): [number, number] {
  const n = len / TILE_W, eps = 1e-9;
  const whole = (mid: number) => {
    const u0 = mid - n / 2, u1 = mid + n / 2;
    let count = 0;
    for (let k = Math.floor((u0 - 0.5) / period) - 1; k <= Math.ceil((u1 - 0.5) / period) + 1; k++) {
      const lo = k * period + 0.5 - half, hi = lo + 2 * half;
      if (hi <= u0 + eps || lo >= u1 - eps) continue;
      if (lo < u0 - eps || hi > u1 + eps) return -1;
      count++;
    }
    return count;
  };
  const between = (0.5 + period / 2) % period, onMark = whole(0.5);
  const mid = onMark >= 0 && onMark >= whole(between) ? 0.5 : between;
  return [mid - n / 2, mid + n / 2];
}

/**
 * Long-run look on the barrier-panel material, per fragment where the `fenceLong` attribute is 1 (short runs pass the
 * texel through). p: texel px in the module, y down, from the unwrapped u. On the cycle's first module the plaque keeps
 * the panel's texels (dark field, lettering) inside a 2 px frame; elsewhere seams, bevels and the infill (under the cap
 * to the kick plate) turn satin enamel, and the cap, the top amber line and the fasteners keep their texels. Both
 * module halves and the cycle are symmetric about a plaque centre, so span()'s layout reads alike from both faces.
 */
function satinPatch(THREE: typeof THREE_NS, mat: THREE_NS.MeshBasicMaterial) {
  const v = (hex: string) => `vec3(${new THREE.Color(hex).toArray().map((c) => c.toFixed(4)).join(", ")})`;
  const f = (x: number) => x.toFixed(1), cx = PLAQUE.x + PLAQUE.w / 2, cy = PLAQUE.y + PLAQUE.h / 2;
  const glsl = `
if ( vFenceLong > 0.5 ) {
  vec2 p = vec2( fract( vMapUv.x ) * ${f(W)}, ( 1.0 - vMapUv.y ) * ${f(H)} );
  vec2 q = abs( p - vec2( ${f(cx)}, ${f(cy)} ) );
  float e = min( p.x, ${f(W)} - p.x );
  vec2 k = vec2( e - 16.0, min( abs( p.y - 38.0 ), abs( p.y - 214.0 ) ) );
  if ( mod( floor( vMapUv.x ), ${f(P)} ) < 0.5 && q.x < ${f(PLAQUE.w / 2)} && q.y < ${f(PLAQUE.h / 2)} ) {
    if ( q.x >= ${f(PLAQUE.w / 2 - 2)} || q.y >= ${f(PLAQUE.h / 2 - 2)} ) diffuseColor.rgb = ${v(PANEL.aluLo)};
  } else if ( e < 3.0 ) diffuseColor.rgb = ${v("#7a756c")};
  else if ( e < 4.0 && p.y >= 26.0 && p.y < 226.0 ) diffuseColor.rgb = ${v("#d3cec3")};
  else if ( p.y >= 14.0 && p.y < 232.0 && ( p.y < 22.0 || p.y >= 26.0 ) && dot( k, k ) >= 25.0 ) {
    diffuseColor.rgb = p.y < 20.0 ? mix( ${v("#8f8a80")}, ${v("#aca69a")}, floor( ( p.y - 14.0 ) / 2.0 ) / 2.0 )
      : p.y >= 230.0 ? ${v("#8f8a80")} : p.y >= 30.0 && p.y < 94.0 ? ${v("#c6c0b4")}
      : p.y >= 184.0 && p.y < 226.0 ? ${v("#b5afa3")} : ${v("#bdb7ab")};
  }
}`;
  mat.customProgramCacheKey = () => "gteki-fence-satin-1";
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <uv_pars_vertex>", "#include <uv_pars_vertex>\nattribute float fenceLong;\nvarying float vFenceLong;")
      .replace("#include <uv_vertex>", "#include <uv_vertex>\nvFenceLong = fenceLong;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <uv_pars_fragment>", "#include <uv_pars_fragment>\nvarying float vFenceLong;")
      .replace("#include <map_fragment>", `#include <map_fragment>${glsl}`);
  };
}

type ToRenderer = (x: number, y: number, z: number) => THREE_NS.Vector3;

/** A quad over the ends a to b, from height z0 to z1. `off` (m) pushes it along its front-face normal, so a label
 * can sit just off the face of a kit rail. The front side is the one the triangles (0 1 2) wind towards. */
function pushQuad(out: number[], toRenderer: ToRenderer, a: number[], b: number[], z0: number, z1: number, off = 0) {
  const v = [toRenderer(a[0]!, a[1]!, z0), toRenderer(b[0]!, b[1]!, z0), toRenderer(b[0]!, b[1]!, z1), toRenderer(a[0]!, a[1]!, z1)];
  if (off) {
    const dx = v[1]!.x - v[0]!.x, dz = v[1]!.z - v[0]!.z;
    const len = Math.hypot(dx, dz) || 1;
    for (const p of v) {
      p.x += (-dz / len) * off;
      p.z += (dx / len) * off;
    }
  }
  for (const k of [0, 1, 2, 0, 2, 3]) out.push(v[k]!.x, v[k]!.y, v[k]!.z);
}

/** The invisible full-height collision mesh of the fence panels (no canvas): what the walker is blocked by. */
export function buildFenceCollider(THREE: typeof THREE_NS, fences: AccessFences["fences"], toRenderer: ToRenderer) {
  const col: number[] = [];
  for (const f of fences) pushQuad(col, toRenderer, f.a, f.b, f.z0, f.z1);
  const colGeo = new THREE.BufferGeometry();
  colGeo.setAttribute("position", new THREE.Float32BufferAttribute(col, 3));
  const collider = new THREE.Mesh(colGeo, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  collider.name = "access_fences_collider";
  collider.userData.gteki_role = "access_fences_collider";
  collider.userData.gteki_source = "fence";
  collider.visible = false;
  collider.updateMatrixWorld(true);
  collider.matrixAutoUpdate = false;
  return collider;
}

/**
 * `railed`: indices of `data.marks` that a kit rail (scene/kit.ts) now stands on. Their label faces sit just off the
 * rail's two faces, low on it; every other stretch keeps the free-standing board. The collider is unchanged.
 */
export function buildAccessFences(
  THREE: typeof THREE_NS,
  data: AccessFences,
  toRenderer: ToRenderer,
  railed: ReadonlySet<number> = new Set(),
  hoarding = false,
) {
  const vis: number[] = [], uv: number[] = [], longs: number[] = [];
  const quad = (out: number[], a: number[], b: number[], z0: number, z1: number, off = 0) => pushQuad(out, toRenderer, a, b, z0, z1, off);
  data.marks.forEach((m, i) => {
    const len = Math.hypot(m.b[0]! - m.a[0]!, m.b[1]! - m.a[1]!);
    // The preview hoarding keeps its phase from `a`; the barrier panel is laid out symmetric, so both faces match.
    const long = !hoarding && len >= LONG_M;
    const [u0, u1] = hoarding ? [0, len / TILE_W] : long ? span(len, P, PLAQUE_SPAN / 2) : span(len, 1, LABEL_SPAN / 2);
    const onRail = railed.has(i);
    // One single-sided face per side, each with its own UVs, so the label never reads mirrored.
    for (const [a, b] of [[m.a, m.b], [m.b, m.a]] as const) {
      quad(vis, a, b, m.z + 0.05, m.z + 0.05 + PANEL_H, onRail ? RAIL_FACE_OFFSET : 0);
      uv.push(u0, 0, u1, 0, u1, 1, u0, 0, u1, 1, u0, 1);
      for (let k = 0; k < 6; k++) longs.push(long ? 1 : 0);
    }
  });
  const tex = new THREE.CanvasTexture(paintLabel(data.label, hoarding));
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  const visGeo = new THREE.BufferGeometry();
  visGeo.setAttribute("position", new THREE.Float32BufferAttribute(vis, 3));
  visGeo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  const visMat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.FrontSide, depthWrite: false, toneMapped: false });
  if (!hoarding) {
    visGeo.setAttribute("fenceLong", new THREE.Float32BufferAttribute(longs, 1));
    satinPatch(THREE, visMat);
  }
  const visual = new THREE.Mesh(visGeo, visMat);
  visual.name = "access_fences";
  visual.userData.gteki_role = "access_fences";
  const collider = buildFenceCollider(THREE, data.fences, toRenderer);
  visual.updateMatrixWorld(true);
  visual.matrixAutoUpdate = false;
  return {
    visual,
    collider,
    dispose() {
      visGeo.dispose();
      visMat.dispose();
      tex.dispose();
      collider.geometry.dispose();
      collider.material.dispose();
    },
  };
}
