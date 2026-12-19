// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
// Survey rail plan (2026-12-17 JST): optional MLIT N02-2025 railway and station ribbons for the 2D location
// map of both stations. Context only, never routing: no names, codes, track level, z or connections are read
// or shown, only each ribbon's kind and its true horizontal footprint. Each station has one pinned GLB (byte
// length + SHA-256 + exact layout); anything else yields null and never touches the other station or layers.
// Fetched only when loadSurveyRailPlan() is called; the bytes are dropped after projection.

export const N02_CREDIT = "出典：国土交通省国土数値情報ダウンロードサイト（https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N02-2025.html）を加工して作成";

type Station = "shinjuku" | "ikebukuro";
type Kind = "railway" | "station";
export type SurveyRailPlan = {
  readonly station: Station;
  /** Extent in local metres (x east, y north). */
  readonly box: { readonly x0: number; readonly y0: number; readonly x1: number; readonly y1: number };
  /** Railway first, then station: counter-clockwise triangles as flat (E, N) metre pairs, 6 numbers each. */
  readonly layers: readonly { readonly kind: Kind; readonly tris: Float32Array }[];
};

// Receipts docs/gis/context/overlay-shinjuku-r700-origin-only-station-railway-3634f797c63e8c721bcf.json and
// overlay-ikebukuro-r700-ikebukuro-station-enu-v0-station-railway-70f286365793c8e9acf3.json: [features, triangles, feature hash list sha256].
const PIN = {
  shinjuku: {
    bytes: 30924, sha: "948ccf74fac3db372209d8694b6493d91f6513772dc22dc8b9c8337a4d45c69b", frame: "origin-only", z: 0,
    railway: [45, 360, "4bc67e8eb4525934b307dc806245caddbb690d02a8f21d4f00e8da76a074e46f"],
    station: [20, 64, "c3f71e33dd1145f8e6fd412bc656ba4c5ed20a93e99abbf2578eb20bdfd28417"],
  },
  ikebukuro: {
    bytes: 16728, sha: "28ae48bc9ea9798587d57a9a6649b3ea0a23119ae1705db7530cd4c0b1bf94ec", frame: "ikebukuro-station-enu-v0", z: 32.5,
    railway: [22, 170, "4542d84983227eb23193284e22b707751909fb60dea2b7ad3f5dd8f48f4ee87e"],
    station: [8, 16, "1f2f14f62cdb3471d61c748ec40b124063c70682888c5a921a4d947aa6ff5d4d"],
  },
} as const;
const KINDS = ["railway", "station"] as const, NODES = ["ctx_rail_all", "ctx_station_all"] as const;
const WIDTH_M = { railway: 1.5, station: 3 }, CLIP_M = 700;
// Opaque, so overlaps never double up. Dusty blues sit under the teal floors and well away from amber/magenta.
const INK = { railway: { color: "#566f88", minPx: 1.3 }, station: { color: "#9db3c9", minPx: 3 } };
const TOP = "accessors,asset,bufferViews,buffers,materials,meshes,nodes,scenes";

// Static literals so the bundler emits each GLB as its own hashed file; nothing is fetched at import time.
const source = (station: Station) => station === "shinjuku"
  ? new URL("../../../../stations/shinjuku/gteki/context/ksj_n02_2025_r700.glb", import.meta.url)
  : new URL("../../../../stations/ikebukuro/gteki/context/ksj_n02_2025_r700.glb", import.meta.url);

const known = (station: unknown): station is Station => typeof station === "string" && Object.hasOwn(PIN, station);
const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b), x => x.toString(16).padStart(2, "0")).join("");

/** Never rejects: null for an unknown station, abort, HTTP or network failure, or any byte that is not the pinned file. */
export async function loadSurveyRailPlan(station: Station, signal: AbortSignal): Promise<SurveyRailPlan | null> {
  if (!known(station) || signal.aborted) return null;
  try {
    const res = await fetch(source(station), { signal, credentials: "same-origin" });
    if (!res.ok) { void res.body?.cancel().catch(() => {}); return null; }
    const buf = await res.arrayBuffer();
    if (signal.aborted || buf.byteLength !== PIN[station].bytes) return null;
    const sum = hex(await crypto.subtle.digest("SHA-256", buf));
    return signal.aborted || sum !== PIN[station].sha ? null : readSurveyRailGlb(buf, station);
  } catch {
    return null;
  }
}

/**
 * Structural reader for the pinned layout only (the loader checks the hash first). Keeps kind and the
 * horizontal ribbon triangles; the symbolic constant z is checked, then dropped. null on any mismatch.
 */
export function readSurveyRailGlb(buf: ArrayBuffer, station: Station): SurveyRailPlan | null {
  if (!known(station)) return null;
  const pin = PIN[station], n = buf.byteLength, dv = new DataView(buf);
  try {
    if (n !== pin.bytes || dv.getUint32(0, true) !== 0x46546c67 || dv.getUint32(4, true) !== 2 || dv.getUint32(8, true) !== n) return null;
    const jl = dv.getUint32(12, true), b0 = 28 + jl;
    if (dv.getUint32(16, true) !== 0x4e4f534a || jl % 4 || b0 > n || dv.getUint32(24 + jl, true) !== 0x004e4942) return null;
    const bl = dv.getUint32(20 + jl, true);
    if (b0 + bl !== n) return null;
    const j: any = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(new Uint8Array(buf, 20, jl)));
    if (Object.keys(j).sort().join() !== TOP || j.asset?.version !== "2.0" || j.asset.copyright !== N02_CREDIT) return null;
    if (j.buffers.length !== 1 || j.buffers[0].uri !== undefined || j.buffers[0].byteLength !== bl || j.nodes.length !== 2) return null;
    if (j.scenes.length !== 1 || j.scenes[0].nodes?.join() !== "0,1") return null;
    const acc = (i: unknown, type: string, ct: number, size: number) => {
      const a = Number.isInteger(i) ? j.accessors[i as number] : undefined;
      if (!a || a.type !== type || a.componentType !== ct || a.normalized || a.sparse || !Number.isInteger(a.count) || a.count < 1) throw 0;
      const v = Number.isInteger(a.bufferView) ? j.bufferViews[a.bufferView] : undefined;
      if (!v || v.buffer !== 0) throw 0;
      const vo = v.byteOffset ?? 0, stride = v.byteStride ?? size, start = vo + (a.byteOffset ?? 0);
      if (stride < size || stride % 4 || start % 4 || start + stride * (a.count - 1) + size > vo + v.byteLength || vo + v.byteLength > bl) throw 0;
      return { count: a.count as number, at: (k: number, c = 0) => b0 + start + k * stride + c * 4 };
    };
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const layers = KINDS.map((kind, i) => {
      const node = j.nodes[i], mesh = Number.isInteger(node?.mesh) ? j.meshes[node.mesh] : undefined, ex = mesh?.extras ?? {};
      const [features, triangles, hashes] = pin[kind], p = mesh?.primitives?.length === 1 ? mesh.primitives[0] : undefined;
      if (Object.keys(node).sort().join() !== "extras,mesh,name" || node.name !== NODES[i] || node.extras?.kind !== kind) throw 0;
      if (!p || (p.mode ?? 4) !== 4 || p.targets || ex.kind !== kind || ex.station_id !== station || ex.frame !== pin.frame) throw 0;
      if (ex.navigation_use !== "NOT_FOR_ROUTING" || ex.visual_only !== true || ex.credit !== N02_CREDIT || ex.z_m !== pin.z) throw 0;
      if (ex.ribbon_width_m !== WIDTH_M[kind] || ex.feature_count !== features || ex.feature_hashes_sha256 !== hashes) throw 0;
      const P = acc(p.attributes?.POSITION, "VEC3", 5126, 12), I = acc(p.indices, "SCALAR", 5125, 4);
      if (I.count !== triangles * 3) throw 0;
      // Renderer (x, y, z) = (E, symbolic z, -N); y must equal the receipt constant and is not kept.
      const xy = new Float64Array(P.count * 2), r = CLIP_M + WIDTH_M[kind] * 2;
      for (let k = 0; k < P.count; k++) {
        const e = dv.getFloat32(P.at(k), true), y = dv.getFloat32(P.at(k, 1), true), nn = -dv.getFloat32(P.at(k, 2), true);
        if (!Number.isFinite(e) || !Number.isFinite(nn) || y !== pin.z || Math.hypot(e, nn) > r) throw 0;
        xy[2 * k] = e; xy[2 * k + 1] = nn;
        x0 = Math.min(x0, e); x1 = Math.max(x1, e); y0 = Math.min(y0, nn); y1 = Math.max(y1, nn);
      }
      const tris = new Float32Array(I.count * 2);
      let m = 0;
      for (let t = 0; t < I.count; t += 3) {
        const v = [0, 1, 2].map(c => dv.getUint32(I.at(t + c), true));
        if (v.some(q => q >= P.count)) throw 0;
        const [a, b, c] = v as [number, number, number];
        const ax = xy[2 * a]!, ay = xy[2 * a + 1]!, cr = (xy[2 * b]! - ax) * (xy[2 * c + 1]! - ay) - (xy[2 * b + 1]! - ay) * (xy[2 * c]! - ax);
        if (!cr) continue; // zero area adds nothing
        for (const q of cr > 0 ? [a, b, c] : [a, c, b]) { tris[m++] = xy[2 * q]!; tris[m++] = xy[2 * q + 1]!; } // one winding: union fill
      }
      if (!m) throw 0;
      return Object.freeze({ kind, tris: tris.slice(0, m) });
    });
    return Object.freeze({ station, box: Object.freeze({ x0, y0, x1, y1 }), layers: Object.freeze(layers) });
  } catch {
    return null;
  }
}

const paths = new WeakMap<Float32Array, Path2D>();
const trace = (p: CanvasRenderingContext2D | Path2D, t: Float32Array) => {
  for (let i = 0; i < t.length; i += 6) { p.moveTo(t[i]!, t[i + 1]!); p.lineTo(t[i + 2]!, t[i + 3]!); p.lineTo(t[i + 4]!, t[i + 5]!); p.closePath(); }
};

/**
 * Paint after the roofs and before the floors. ctx is in CSS px (DPR set by the caller); view is centre in
 * metres and CSS px per metre. Each kind fills its true ribbons; when that is thinner than INK.minPx on screen,
 * a same-colour stroke of the same triangles widens it to minPx. No text; ctx state is restored.
 */
export function drawSurveyRailPlan(ctx: CanvasRenderingContext2D, plan: SurveyRailPlan, view: { cx: number; cy: number; s: number }, width: number, height: number): void {
  const { cx, cy, s } = view, b = plan.box;
  if (!(s > 0) || !Number.isFinite(cx + cy + s) || !(width > 0 && height > 0)) return;
  const pad = 4 / s;
  if (b.x1 < cx - width / 2 / s - pad || b.x0 > cx + width / 2 / s + pad || b.y1 < cy - height / 2 / s - pad || b.y0 > cy + height / 2 / s + pad) return;
  const shared = typeof Path2D === "function";
  ctx.save();
  ctx.transform(s, 0, 0, -s, width / 2 - cx * s, height / 2 + cy * s);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  for (const { kind, tris } of plan.layers) {
    const ink = INK[kind], grow = Math.max(0, ink.minPx - WIDTH_M[kind] * s) / s;
    let p: Path2D | undefined;
    if (shared) { p = paths.get(tris); if (!p) { trace(p = new Path2D(), tris); paths.set(tris, p); } }
    else { ctx.beginPath(); trace(ctx, tris); }
    ctx.fillStyle = ink.color;
    if (p) ctx.fill(p, "nonzero"); else ctx.fill("nonzero");
    if (grow > 0) {
      ctx.strokeStyle = ink.color;
      ctx.lineWidth = grow;
      if (p) ctx.stroke(p); else ctx.stroke();
    }
  }
  ctx.restore();
}
