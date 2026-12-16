// Access-fence panels (scene/fences.ts): the barrier-panel paint, its module layout on every stretch (no cut-off label,
// no stretched lettering, both faces alike), the long-run satin cadence on the same 512 x 256 texture (one plaque per
// P modules, symmetric, never cut, drawn by a shader patch), the unchanged faces and collider, the preview hoarding,
// and disposal.
import * as THREE from "three";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import accessFences from "./access_fences.json";
import graphJson from "../gteki/graph.json";
import { type AccessFences, buildAccessFences, buildFenceCollider } from "./fences.ts";
import { RAIL_FACE_OFFSET, gateSites, railPlacements, type KitGraph } from "./kit.ts";
import { FONT } from "./signs.ts";

const fences = accessFences as AccessFences;
const toRenderer = (x: number, y: number, z: number) => new THREE.Vector3(x, z, -y); // the shared ENU -> renderer frame
const TILE_W = 1.2, PANEL_H = 0.6, W = 512, H = 256;
const PX_PER_M = H / PANEL_H;
const LABEL_MAX_PX = 232;
const P = 4, LONG_M = 9.6; // long runs: a plaque per 4 modules from two cycles; no real run lies within 0.25 m of it
const railed = new Set(railPlacements(fences.marks, 2.4).map((p) => p.mark));
const len = (m: { a: number[]; b: number[] }) => Math.hypot(m.b[0]! - m.a[0]!, m.b[1]! - m.a[1]!);

/** A canvas stand-in that records each call with the fill style and font current at that moment. */
interface Op { op: string; args: unknown[]; fillStyle: string; font: string }
const px = (font: string) => Number(/(\d+(?:\.\d+)?)px/.exec(font)?.[1] ?? 10);
const measure = (s: string, font: string) => [...s].reduce((w, ch) => w + (ch.charCodeAt(0) > 0x2e7f ? 1 : ch === " " ? 0.3 : 0.62), 0) * px(font);
let canvases: Op[][] = [];
let sizes: { width: number; height: number }[] = [];
const realDocument = (globalThis as { document?: unknown }).document;
beforeAll(() => {
  (globalThis as { document?: unknown }).document = {
    createElement: () => {
      const ops: Op[] = [];
      canvases.push(ops);
      const state: Record<string, unknown> = { fillStyle: "#000000", font: "10px sans-serif" };
      const ctx = new Proxy(state, {
        get: (t, key: string) => key === "measureText" ? (s: string) => ({ width: measure(s, String(t.font)) })
          : key in t ? t[key]
          : (...args: unknown[]) => void ops.push({ op: key, args, fillStyle: String(t.fillStyle), font: String(t.font) }),
        set: (t, key: string, v) => ((t[key] = v), true),
      });
      const el = { width: 0, height: 0, getContext: () => ctx };
      sizes.push(el);
      return el;
    },
  };
});
afterAll(() => {
  (globalThis as { document?: unknown }).document = realDocument;
});

function build(data: AccessFences, rails?: ReadonlySet<number>, hoarding = false) {
  canvases = [];
  sizes = [];
  const built = buildAccessFences(THREE, data, toRenderer, rails, hoarding);
  expect(canvases.length).toBe(1); // one texture for every stretch
  expect({ ...sizes[0]! }).toMatchObject({ width: W, height: H }); // the original 512 x 256, long runs or not
  return { built, ops: canvases[0]! };
}
const positions = (mesh: THREE.Mesh) => Array.from(mesh.geometry.getAttribute("position").array as Float32Array);
/** u at the start and end of face f (0: a -> b, 1: b -> a) of mark i, and its v at the bottom and top. */
function faceUv(mesh: THREE.Mesh, i: number, f: number) {
  const uv = mesh.geometry.getAttribute("uv").array as Float32Array;
  const o = (i * 2 + f) * 12; // 6 vertices (0 1 2 0 2 3) x 2
  return { u0: uv[o]!, u1: uv[o + 2]!, v0: uv[o + 1]!, v1: uv[o + 5]! };
}
/** Marks centred at u = k * period + 0.5, `half` wide each side: how many lie whole inside [u0, u1] (their centres)
 * and how many are cut. */
function labelsOn(u0: number, u1: number, half: number, period = 1) {
  let whole = 0, cut = 0;
  const centres: number[] = [];
  for (let k = Math.floor((u0 - 0.5) / period) - 1; k <= Math.ceil((u1 - 0.5) / period) + 1; k++) {
    const c = k * period + 0.5, lo = c - half, hi = c + half;
    if (hi <= u0 + 1e-4 || lo >= u1 - 1e-4) continue;
    if (lo >= u0 - 1e-4 && hi <= u1 + 1e-4) {
      whole++;
      centres.push(c);
    } else cut++;
  }
  return { whole, cut, centres };
}
/** The fenceLong flag of face f of mark i, the same on its 6 vertices. */
function faceLong(mesh: THREE.Mesh, i: number, f: number) {
  const a = Array.from(mesh.geometry.getAttribute("fenceLong").array).slice((i * 2 + f) * 6, (i * 2 + f) * 6 + 6);
  expect(new Set(a).size).toBe(1);
  return a[0] === 1;
}
/** The material's shader after its onBeforeCompile, from three's basic shader. */
function compile(mat: THREE.MeshBasicMaterial) {
  const src = THREE.ShaderLib.basic;
  const shader = { vertexShader: src.vertexShader, fragmentShader: src.fragmentShader } as THREE.WebGLProgramParametersWithUniforms;
  mat.onBeforeCompile(shader, null as never);
  return shader;
}
/** The plaque as the shader draws it (module px): centre, half size, and its cycle. */
function plaqueOf(frag: string) {
  const [cx, cy] = /abs\( p - vec2\( ([\d.]+), ([\d.]+) \) \)/.exec(frag)!.slice(1).map(Number);
  const [period, hx, hy] = /mod\( floor\( vMapUv\.x \), ([\d.]+) \) < 0\.5 && q\.x < ([\d.]+) && q\.y < ([\d.]+)/.exec(frag)!.slice(1).map(Number);
  return { cx: cx!, cy: cy!, hx: hx!, hy: hy!, period: period!, half: (hx! + 8) / W }; // half in u, with 8 px clearance
}
const texts = (ops: Op[]) => ops.filter((o) => o.op === "fillText");
/** Half the widest lettering line, in module units (u). */
const labelHalf = (ops: Op[]) => Math.max(...texts(ops).map((t) => measure(String(t.args[0]), t.font))) / W / 2;
const luminance = (hex: string) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};

/**
 * Every face shows whole modules at one scale, both faces alike, and no label cut at an end. Long runs (fenceLong 1
 * from LONG_M): plaques every P modules, none cut, at least two per face, the same gap at both ends, less than a cycle.
 */
function expectModules(mesh: THREE.Mesh, marks: AccessFences["marks"], half: number, indices = marks.map((_m, i) => i)) {
  const plaque = plaqueOf(compile(mesh.material as THREE.MeshBasicMaterial).fragmentShader);
  let shown = 0;
  for (const i of indices) {
    const L = len(marks[i]!), long = L >= LONG_M;
    const f0 = faceUv(mesh, i, 0), f1 = faceUv(mesh, i, 1);
    expect(f1, `mark ${i} faces alike`).toEqual(f0);
    expect([faceLong(mesh, i, 0), faceLong(mesh, i, 1)], `mark ${i} long`).toEqual([long, long]);
    expect(f0.u1 - f0.u0, `mark ${i} scale`).toBeCloseTo(L / TILE_W, 4); // never stretched: W / TILE_W texels per metre
    expect([f0.v0, f0.v1]).toEqual([0, 1]);
    const period = long ? plaque.period : 1, h = long ? plaque.half : half;
    const mid = ((((f0.u0 + f0.u1) / 2 - 0.5) % period) + period) % period; // from a mark centre
    expect(Math.min(mid, Math.abs(mid - period / 2), period - mid), `mark ${i} symmetric`).toBeLessThan(1e-4);
    const { whole, cut, centres } = labelsOn(f0.u0, f0.u1, h, period);
    expect(cut, `mark ${i} (${L.toFixed(2)} m) cut labels`).toBe(0);
    if (L >= 0.6) expect(whole, `mark ${i} (${L.toFixed(2)} m) whole labels`).toBeGreaterThanOrEqual(long ? 2 : 1);
    if (long) {
      const gap0 = centres[0]! - f0.u0, gap1 = f0.u1 - centres.at(-1)!;
      expect(gap0 - gap1, `mark ${i} symmetric ends`).toBeCloseTo(0, 4);
      expect(gap0, `mark ${i} plaque within a cycle of each end`).toBeLessThan(period);
      centres.slice(1).forEach((c, k) => expect(c - centres[k]!).toBe(period)); // one per P modules, not one per module
    }
    shown += whole;
  }
  return shown;
}

describe("access fences: the barrier panel faces", () => {
  it("keeps the faces, heights, rail offsets and collider; one mesh, one material, one texture", () => {
    for (const rails of [undefined, railed]) {
      const { built } = build(fences, rails);
      const p = positions(built.visual);
      expect(p.length).toBe(fences.marks.length * 12 * 3);
      fences.marks.forEach((m, i) => {
        for (let k = 0; k < 12; k++) {
          const y = p[(i * 12 + k) * 3 + 1]!;
          expect(Math.min(Math.abs(y - (m.z + 0.05)), Math.abs(y - (m.z + 0.05 + PANEL_H))), `mark ${i}`).toBeLessThan(1e-4);
        }
        const a = toRenderer(m.a[0]!, m.a[1]!, m.z + 0.05);
        const d = Math.hypot(p[i * 36]! - a.x, p[i * 36 + 2]! - a.z);
        expect(d, `mark ${i} offset`).toBeCloseTo(rails?.has(i) ? RAIL_FACE_OFFSET : 0, 3);
      });
      expect(positions(built.collider)).toEqual(positions(buildFenceCollider(THREE, fences.fences, toRenderer)));
      expect(built.collider.visible).toBe(false);
      const mat = built.visual.material as THREE.MeshBasicMaterial;
      expect(Array.isArray(built.visual.material)).toBe(false);
      expect(built.visual.geometry.groups).toEqual([]);
      expect(mat.map).toBeInstanceOf(THREE.CanvasTexture);
      expect(mat.map!.wrapS).toBe(THREE.RepeatWrapping);
      expect(mat.map!.anisotropy).toBe(4);
      expect(mat.map!.colorSpace).toBe(THREE.SRGBColorSpace);
      expect(built.visual.userData.gteki_role).toBe("access_fences");
      built.dispose();
    }
  });

  it("lays every stretch out in whole modules: one scale, both faces alike, no label cut at an end", () => {
    for (const rails of [undefined, railed]) {
      const { built, ops } = build(fences, rails);
      const half = labelHalf(ops);
      expect(half).toBeLessThan(0.5 - 3 / W); // a label never reaches the seams at the module ends
      expect(expectModules(built.visual, fences.marks, half)).toBeGreaterThan(fences.marks.length);
      built.dispose();
    }
  });

  it("fixes the partial repeat the old phase cut on short and odd stretches, without stretching", () => {
    const lengths = [0.3, 0.55, 0.7, 1.0, 1.3, 1.5, 1.7, 1.79, 2.0, 2.3, 2.9, 3.7, 4.95, 7.31];
    const marks = lengths.map((L) => ({ a: [0, 0], b: [L, 0], z: 0 }));
    const { built, ops } = build({ label: fences.label, fences: [], marks });
    const half = labelHalf(ops);
    expectModules(built.visual, marks, half);
    // Control: the old layout (u from 0 at `a`) cut a label on a 1.7 m stretch; the new one shows one whole.
    expect(labelsOn(0, 1.7 / TILE_W, half).cut).toBeGreaterThan(0);
    const i = lengths.indexOf(1.7);
    expect(labelsOn(faceUv(built.visual, i, 0).u0, faceUv(built.visual, i, 0).u1, half)).toMatchObject({ whole: 1, cut: 0 });
    // Shorter than the label block: the plain panel, never a fragment of the lettering.
    expect(labelsOn(faceUv(built.visual, 0, 0).u0, faceUv(built.visual, 0, 0).u1, half)).toEqual({ whole: 0, cut: 0, centres: [] });
    built.dispose();
  });

  it("shows the frontage near JR Central 1, Central 2 and South whole and unclipped from both sides", () => {
    const sites = gateSites(graphJson as unknown as KitGraph, ["g_jr_c1", "g_jr_c2", "g_jr_s"]);
    expect(sites.map((s) => s.node)).toEqual(["g_jr_c1", "g_jr_c2", "g_jr_s"]);
    const near = fences.marks.flatMap((m, i) => {
      const dx = m.b[0]! - m.a[0]!, dy = m.b[1]! - m.a[1]!;
      const L2 = dx * dx + dy * dy || 1;
      return sites.some((s) => {
        const t = Math.max(0, Math.min(1, ((s.x - m.a[0]!) * dx + (s.y - m.a[1]!) * dy) / L2));
        return Math.hypot(m.a[0]! + t * dx - s.x, m.a[1]! + t * dy - s.y) <= 20;
      }) ? [i] : [];
    });
    expect(near.length).toBeGreaterThan(0);
    for (const rails of [undefined, railed]) {
      const { built, ops } = build(fences, rails);
      expectModules(built.visual, fences.marks, labelHalf(ops), near);
      built.dispose();
    }
  });
});

describe("access fences: lettering and panel paint", () => {
  it("prints both languages in full, unsquashed, inside one module, large and high contrast", () => {
    const { built, ops } = build(fences);
    const t = texts(ops);
    expect(t.map((o) => o.args[0])).toEqual(["通行可否", "未確認", "Access", "unverified"]);
    expect(t.slice(0, 2).map((o) => o.args[0]).join(" ")).toBe(fences.label.ja);
    expect(t.slice(2).map((o) => o.args[0]).join(" ")).toBe(fences.label.en);
    for (const o of t) {
      expect(o.args.length, `${o.args[0]} has no maxWidth squash`).toBe(3);
      expect(o.args[1]).toBe(W / 2);
      expect(measure(String(o.args[0]), o.font)).toBeLessThanOrEqual(LABEL_MAX_PX);
      expect(o.font).toContain(FONT);
      // inside the amber lines (infill 26..226 px)
      expect(Number(o.args[2]) - px(o.font) / 2).toBeGreaterThanOrEqual(26);
      expect(Number(o.args[2]) + px(o.font) / 2).toBeLessThanOrEqual(226);
    }
    for (let k = 1; k < t.length; k++) {
      expect(Number(t[k]!.args[2]) - Number(t[k - 1]!.args[2])).toBeGreaterThanOrEqual((px(t[k]!.font) + px(t[k - 1]!.font)) / 2);
    }
    // Glyph heights on the panel: Japanese >= 10 cm, English >= 7.5 cm (8 m: ~0.7 and ~0.55 degrees).
    expect(px(t[0]!.font) / PX_PER_M).toBeGreaterThanOrEqual(0.1);
    expect(px(t[2]!.font) / PX_PER_M).toBeGreaterThanOrEqual(0.075);
    const field = ops[0]!;
    expect(field).toMatchObject({ op: "fillRect", args: [0, 0, W, H] });
    expect(field.fillStyle).toMatch(/^#[0-9a-f]{6}$/); // opaque painted infill, no see-through film
    for (const o of t) expect(contrast(o.fillStyle, field.fillStyle)).toBeGreaterThanOrEqual(7);
    built.dispose();
  });

  it("reads as a manufactured panel, not tape: no hatching, amber edge lines, seams at both module ends, fasteners clear of the text", () => {
    const { built, ops } = build(fences);
    expect(ops.some((o) => o.op === "lineTo" || o.op === "moveTo")).toBe(false);
    expect(ops.some((o) => o.fillStyle.startsWith("rgba"))).toBe(false);
    const amber = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
      return r! > 180 && g! > 110 && g! < 190 && b! < 90;
    };
    const amberLines = ops.filter((o) => o.op === "fillRect" && amber(o.fillStyle) && o.args[0] === 0 && o.args[2] === W);
    expect(amberLines.length).toBe(2);
    const rects = ops.filter((o) => o.op === "fillRect").map((o) => o.args);
    expect(rects).toContainEqual([0, 0, 3, H]);
    expect(rects).toContainEqual([W - 3, 0, 3, H]);
    const arcs = ops.filter((o) => o.op === "arc");
    expect(arcs.length).toBeGreaterThanOrEqual(4);
    for (const a of arcs) expect(Math.abs(Number(a.args[0]) - W / 2)).toBeGreaterThan(LABEL_MAX_PX / 2 + 8);
    built.dispose();
  });
});

describe("access fences: long runs on the original texture", () => {
  it("lays long runs out in whole plaque cycles from 9.6 m, at every end phase, symmetric and never cut", () => {
    const lengths = [9.59, 9.6, 9.61, ...Array.from({ length: 97 }, (_v, k) => 9.65 + k * 0.05), 23.9, 37.28, 80.33];
    const marks = lengths.map((L) => ({ a: [0, 0], b: [0, L], z: 0 }));
    const { built, ops } = build({ label: fences.label, fences: [], marks });
    expectModules(built.visual, marks, labelHalf(ops));
    expect(faceLong(built.visual, 0, 0)).toBe(false); // just under the threshold keeps the labelled panel
    expect(marks.slice(1).every((_m, i) => faceLong(built.visual, i + 1, 0))).toBe(true);
    built.dispose();
  });

  it("flags every real run of 9.6 m or more, rails or not, and paints the same 512 x 256 panel as without long runs", () => {
    const long = fences.marks.flatMap((m, i) => (len(m) >= LONG_M ? [i] : []));
    expect(long.length).toBeGreaterThan(20);
    const short = { label: fences.label, fences: [], marks: fences.marks.filter((m) => len(m) < LONG_M) };
    const { built: plain, ops: plainOps } = build(short);
    for (const rails of [undefined, railed]) {
      const { built, ops } = build(fences, rails);
      expect(ops).toEqual(plainOps); // no plaque, satin or atlas paint: long runs reuse the panel's own texels
      expectModules(built.visual, fences.marks, labelHalf(ops), long);
      built.dispose();
    }
    plain.dispose();
  });

  it("keeps the warning legible on the plaque: the panel's own lettering and field inside the frame, fasteners outside", () => {
    const { built, ops } = build(fences);
    const k = plaqueOf(compile(built.visual.material as THREE.MeshBasicMaterial).fragmentShader);
    expect([k.period, k.cx]).toEqual([P, W / 2]); // one plaque per P modules, centred where span() puts the marks
    expect(k.half * 2).toBeLessThanOrEqual(1); // fits a module, clear of the seams
    for (const o of texts(ops)) {
      expect(measure(String(o.args[0]), o.font) / 2).toBeLessThanOrEqual(k.hx - 2 - 4); // inside the 2 px frame
      expect(Math.abs(Number(o.args[2]) - k.cy) + px(o.font) / 2).toBeLessThanOrEqual(k.hy - 2);
      expect(contrast(o.fillStyle, ops[0]!.fillStyle)).toBeGreaterThanOrEqual(7); // the dark field it keeps
    }
    for (const a of ops.filter((o) => o.op === "arc")) {
      const e = Math.min(Number(a.args[0]), W - Number(a.args[0])), y = Number(a.args[1]);
      const off = Math.hypot(e - 16, Math.min(Math.abs(y - 38), Math.abs(y - 214)));
      expect(off + Number(a.args[2]), "fastener inside the texels the shader keeps (r < 5 px)").toBeLessThanOrEqual(5);
      expect(Math.abs(Number(a.args[0]) - k.cx)).toBeGreaterThan(k.hx);
    }
    built.dispose();
  });

  it("patches one material with a stable cache key: flagged fragments only, light satin round a dark plaque", () => {
    const a = build(fences), b = build(fences, railed);
    const mats = [a.built, b.built].map((x) => x.visual.material as THREE.MeshBasicMaterial);
    expect(mats[0]!.customProgramCacheKey()).toBe(mats[1]!.customProgramCacheKey());
    expect(mats[0]!.customProgramCacheKey()).not.toBe(new THREE.MeshBasicMaterial().customProgramCacheKey());
    const s = compile(mats[0]!), t = compile(mats[1]!);
    expect([s.vertexShader, s.fragmentShader]).toEqual([t.vertexShader, t.fragmentShader]);
    expect(s.vertexShader).toContain("attribute float fenceLong;");
    expect(s.vertexShader).toContain("vFenceLong = fenceLong;");
    const f = s.fragmentShader, body = f.slice(f.indexOf("if ( vFenceLong > 0.5 )"));
    expect(f.indexOf("vec4 sampledDiffuseColor = texture2D( map, vMapUv );")).toBeLessThan(f.indexOf("vFenceLong > 0.5"));
    expect(f.match(/texture2D\(/g)!.length).toBe(1); // the one full-resolution sample of the original texture
    expect(f).toContain("fract( vMapUv.x )"); // module position from the unwrapped u
    const lin = (m: string) => m.split(",").map(Number);
    const lum = (c: number[]) => 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
    const satin = body.slice(body.indexOf("dot( k, k )")).split("}")[0]!.match(/vec3\(([^)]*)\)/g)!.map((m) => lin(m.slice(5, -1)));
    expect(satin.length).toBe(6); // cap shade ramp (2), kick shade, then the three infill tones
    const field = lum([...new THREE.Color("#2f3438").toArray()]);
    for (const c of satin.slice(3)) {
      expect(lum(c)).toBeGreaterThan(0.3); // light enamel, not the dark panel
      expect((lum(c) + 0.05) / (field + 0.05)).toBeGreaterThanOrEqual(4.5); // the plaque stands out
    }
    expect(body).toContain("( p.y < 22.0 || p.y >= 26.0 )"); // the top amber line (22..26 px) keeps its texels
    a.built.dispose();
    b.built.dispose();
  });
});

describe("access fences: the ?next=1 preview hoarding", () => {
  it("keeps the preview hoarding's paint, phase and faces exactly", () => {
    const { built, ops } = build(fences, railed, true);
    const fills = ops.filter((o) => o.op === "fillRect");
    expect(fills[0]).toMatchObject({ args: [0, 0, W, H], fillStyle: "#62676c" });
    expect(fills[1]).toMatchObject({ args: [0, 0, W, 14], fillStyle: "#38352d" });
    expect(ops.filter((o) => o.op === "fill" && o.fillStyle === "#ba9d55").length).toBe(10);
    expect(texts(ops).map((o) => ({ args: o.args, font: o.font, fillStyle: o.fillStyle }))).toEqual([
      { args: [fences.label.ja, W / 2, 106], font: `700 58px ${FONT}`, fillStyle: "#ffffff" },
      { args: [fences.label.en, W / 2, 166], font: `700 42px ${FONT}`, fillStyle: "#ffffff" },
    ]);
    fences.marks.forEach((m, i) => {
      for (const f of [0, 1]) {
        const uv = faceUv(built.visual, i, f);
        expect(uv.u0).toBe(0);
        expect(uv.u1).toBeCloseTo(len(m) / TILE_W, 5);
      }
    });
    const { built: panel } = build(fences, railed);
    expect(positions(built.visual)).toEqual(positions(panel.visual));
    expect(built.visual.geometry.getAttribute("fenceLong")).toBeUndefined(); // the hoarding's shader is three's own
    expect(compile(built.visual.material as THREE.MeshBasicMaterial).fragmentShader).toBe(THREE.ShaderLib.basic.fragmentShader);
    for (const mesh of [built.visual, panel.visual]) {
      expect(mesh.material).toMatchObject({ transparent: true, depthWrite: false, side: THREE.FrontSide, toneMapped: false });
    }
    built.dispose();
    panel.dispose();
  });
});

describe("access fences: disposal", () => {
  it("releases the geometry, material and texture of the panels and the collider's geometry and material", () => {
    for (const hoarding of [false, true]) {
      const { built } = build(fences, railed, hoarding);
      const seen: string[] = [];
      const mat = built.visual.material as THREE.MeshBasicMaterial;
      built.visual.geometry.addEventListener("dispose", () => seen.push("geometry"));
      mat.addEventListener("dispose", () => seen.push("material"));
      mat.map!.addEventListener("dispose", () => seen.push("texture"));
      built.collider.geometry.addEventListener("dispose", () => seen.push("collider geometry"));
      (built.collider.material as THREE.Material).addEventListener("dispose", () => seen.push("collider material"));
      built.dispose();
      expect(seen.sort()).toEqual(["collider geometry", "collider material", "geometry", "material", "texture"]);
    }
  });
});
