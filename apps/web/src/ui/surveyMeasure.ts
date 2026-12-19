// Two-point ruler for the detached survey view (2026-12-17 JST). Straight-line plan distance and
// signed TP change between two picked surface points; never a walking distance or a route.
import { BufferAttribute, BufferGeometry, Color, LineSegments, Points, ShaderMaterial, Vector2, type Object3D, type WebGLRenderer } from "three";
import { StationFrame } from "@gteki/geo";
import type { Lang } from "../i18n.ts";

/** JGD2011 latitude, longitude (degrees) and the height the survey's TP values are relative to. */
export type Origin = readonly [number, number, number];
type P = { x: number; y: number; z: number };

export const words = {
  ja: { measure: "計測", tip: "2点間の水平距離と高低差を計測", start: "2点をタップ: A → B", next: "Bをタップ", plan: "水平", rise: "高低差", clear: "タップで解除" },
  en: { measure: "Measure", tip: "Measure plan distance and height change between two points", start: "Tap two points: A then B", next: "Tap B", plan: "Plan", rise: "Rise", clear: "tap to clear" },
};

/** Renderer (x, y, z) = (E, TP, -N) metres. */
export const enu = (p: P) => ({ e: p.x, n: -p.z, tp: p.y });

/** Horizontal (plan) metres and signed TP change from a to b. */
export function measure(a: P, b: P) {
  return { plan: Math.hypot(b.x - a.x, b.z - a.z), rise: b.y - a.y };
}

/** Third tap clears; otherwise the hit becomes the next pin. */
export const pick = <T>(sel: readonly T[], hit: T): T[] => (sel.length >= 2 ? [] : [...sel, hit]);

/** A pin outside the displayed band can no longer be seen or re-picked. */
export const stale = (sel: readonly P[], low: number, high: number) => sel.some((p) => p.y < low || p.y > high);

export const frameOf = (o: Origin | null | undefined) =>
  o && o.every(Number.isFinite) ? new StationFrame({ lat: o[0], lon: o[1], h: o[2] }) : null;

export function latLon(frame: StationFrame, p: P) {
  const { e, n, tp } = enu(p);
  const g = frame.toGeodetic({ x: e, y: n, z: tp - frame.origin.h });
  return [g.lat, g.lon] as const;
}

const signed = (v: number) => {
  const s = Math.abs(v).toFixed(2);
  return Number(s) === 0 ? `±${s}` : `${v > 0 ? "+" : "−"}${s}`;
};

/** Default tap: local E/N/TP, plus JGD2011 lat/lon when the model carries its geometry origin. */
export function where(p: P, frame: StationFrame | null) {
  const { e, n, tp } = enu(p);
  const local = `E ${e.toFixed(1)}  N ${n.toFixed(1)}  TP ${tp.toFixed(1)} m`;
  if (!frame) return local;
  const [lat, lon] = latLon(frame, p);
  return `${local}\nJGD2011 ${lat.toFixed(6)}, ${lon.toFixed(6)}`;
}

export function ruler(sel: readonly P[], lang: Lang) {
  const t = words[lang];
  const [a, b] = sel;
  if (!a) return t.start;
  if (!b) return `A  ${where(a, null)}\n${t.next}`;
  const m = measure(a, b);
  return `${t.plan} ${m.plan.toFixed(2)} m · ${t.rise} ${signed(m.rise)} m\nA TP ${a.y.toFixed(2)} → B TP ${b.y.toFixed(2)} m · ${t.clear}`;
}

// Vertices: [pin A, badge A, pin B, badge B]. Badges sit at a fixed screen offset (leader) and draw on top.
const VERT = /* glsl */ `
uniform vec2 uPx;
uniform float uDpr, uLetters;
attribute float aLift, aKind;
varying float vKind, vLift;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  mv.xyz *= 0.996; // depth bias: 0.4 % of the view distance toward the eye, so it holds at every map scale
  gl_Position = projectionMatrix * mv;
  gl_Position.xy += aLift * vec2(10.0, 28.0) * uDpr * uPx * gl_Position.w;
  if (aLift > 0.5) gl_Position.z = -0.999 * gl_Position.w;
  gl_PointSize = (aLift > 0.5 ? 19.0 : 11.0) * uDpr;
  vKind = aKind * uLetters;
  vLift = aLift;
}`;
const DOT = /* glsl */ `
uniform vec3 uInk, uA, uB;
varying float vKind, vLift;
float seg(vec2 p, vec2 a, vec2 b) { vec2 q = p - a, d = b - a; return length(q - d * clamp(dot(q, d) / dot(d, d), 0.0, 1.0)); }
float bowl(vec2 p, vec2 c) { return p.x < c.x ? 1.0 : abs(length(p - c) - 0.12); }
void main() {
  vec2 p = gl_PointCoord - 0.5;
  p.y = -p.y;
  float r = length(p), w = fwidth(r), a = 1.0 - smoothstep(0.5 - w, 0.5, r);
  if (a <= 0.0) discard;
  vec3 tone = vKind > 1.5 ? uB : uA, c;
  if (vLift < 0.5) {
    c = mix(uInk, vec3(1.0), smoothstep(0.38, 0.38 - w, r));
    c = mix(c, tone, smoothstep(0.2, 0.2 - w, r));
  } else {
    float d = vKind > 1.5
      ? min(min(seg(p, vec2(-0.15, -0.24), vec2(-0.15, 0.24)), min(seg(p, vec2(-0.15, 0.24), vec2(0.03, 0.24)), seg(p, vec2(-0.15, 0.0), vec2(0.05, 0.0)))),
            min(seg(p, vec2(-0.15, -0.24), vec2(0.05, -0.24)), min(bowl(p, vec2(0.03, 0.12)), bowl(p, vec2(0.05, -0.12)))))
      : min(min(seg(p, vec2(-0.17, -0.24), vec2(0.0, 0.25)), seg(p, vec2(0.0, 0.25), vec2(0.17, -0.24))), seg(p, vec2(-0.1, -0.06), vec2(0.1, -0.06)));
    float s = fwidth(d);
    c = mix(tone, uInk, smoothstep(0.06 + s, 0.06 - s, d));
    c = mix(c, uInk, smoothstep(0.43, 0.43 + w, r));
  }
  gl_FragColor = vec4(c, a);
#include <colorspace_fragment>
}`;
const LINE = /* glsl */ `
uniform vec3 uLine;
void main() {
  gl_FragColor = vec4(uLine, 1.0);
#include <colorspace_fragment>
}`;

/** One crisp pin (default tap) or A/B pins with leaders and the A–B line, in the viewer-local survey scene. */
export function createMarker() {
  const position = new BufferAttribute(new Float32Array(12), 3);
  const geo = (index?: number[]) => {
    const g = new BufferGeometry();
    g.setAttribute("position", position);
    g.setAttribute("aLift", new BufferAttribute(new Float32Array([0, 1, 0, 1]), 1));
    g.setAttribute("aKind", new BufferAttribute(new Float32Array([1, 1, 2, 2]), 1));
    if (index) g.setIndex(index);
    return g;
  };
  const u = {
    uPx: { value: new Vector2(1, 1) }, uDpr: { value: 1 }, uLetters: { value: 0 },
    uInk: { value: new Color(0x10272c) }, uA: { value: new Color(0x3fc1b0) }, uB: { value: new Color(0xf0a830) }, uLine: { value: new Color(0xf05a28) },
  };
  const mat = (fragmentShader: string, depthTest: boolean) =>
    new ShaderMaterial({ uniforms: u, vertexShader: VERT, fragmentShader, transparent: true, depthTest, depthWrite: false, toneMapped: false, fog: false });
  const dots = new Points(geo(), mat(DOT, true));
  const lines = mat(LINE, false);
  const leaders = new LineSegments(geo([0, 1, 2, 3]), lines), line = new LineSegments(geo([0, 2]), lines);
  const size = new Vector2();
  const sync = (r: WebGLRenderer) => {
    r.getDrawingBufferSize(size);
    u.uPx.value.set(2 / Math.max(size.x, 1), 2 / Math.max(size.y, 1));
    u.uDpr.value = r.getPixelRatio();
  };
  const parts: Object3D[] = [line, leaders, dots];
  parts.forEach((o, i) => { o.name = `survey-ruler-${["line", "leaders", "pins"][i]}`; o.renderOrder = 2 + i; o.frustumCulled = false; o.onBeforeRender = sync; o.visible = false; });
  return {
    parts,
    /** One point = plain pin; `letters` = measuring A/B. Empty hides everything. */
    show(pts: readonly P[], letters: boolean) {
      pts.slice(0, 2).forEach((p, i) => { position.setXYZ(2 * i, p.x, p.y, p.z); position.setXYZ(2 * i + 1, p.x, p.y, p.z); });
      position.needsUpdate = true;
      const n = Math.min(pts.length, 2);
      u.uLetters.value = letters ? 1 : 0;
      dots.visible = n > 0;
      dots.geometry.setDrawRange(0, letters ? 2 * n : 1);
      leaders.visible = letters && n > 0;
      leaders.geometry.setDrawRange(0, 2 * n);
      line.visible = letters && n === 2;
    },
    dispose() {
      for (const o of [dots, leaders, line]) { o.removeFromParent(); o.geometry.dispose(); }
      dots.material.dispose();
      lines.dispose();
    },
  };
}
