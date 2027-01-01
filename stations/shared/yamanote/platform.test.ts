import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { IK56, departures, ik56Panels } from "./graphics.ts";
import { Kit } from "./kit.ts";
import { buildPlatform, ik56Guide, kitGuide } from "./platform.ts";

const FAKE = /\d{1,2}:\d{2}|\d\s*分|\d\s*両|まいります|先発|次発|DEPARTURES/;

it.each([
  ["shinjuku", "新宿", "Shinjuku", "JY17"],
  ["ikebukuro", "池袋", "Ikebukuro", "JY13"],
  ["tokyo", "東京", "Tokyo", "JY01"],
  ["shibuya", "渋谷", "Shibuya", "JY20"],
] as const)("kitGuide names %s", (station, ja, en, code) => {
  const guide = kitGuide({ station, width: 10, length: 60, number: 1 });
  expect(guide.station).toEqual({ ja, en });
  expect(guide.rows[0]!.code).toBe(code);
  expect(guide.rows).toHaveLength(1);
});

it("ik56Guide lists both faces of the Ikebukuro 5/6 island and no schedule", () => {
  const spec = { station: "ikebukuro" as const, width: 14, length: 68, number: 6 };
  const guide = ik56Guide(spec);
  expect(guide.station).toEqual({ ja: "池袋", en: "Ikebukuro" });
  const direction = { ja: "内回り・新宿方面", en: "Inner loop toward Shinjuku" };
  expect(guide.rows.map((r) => [r.number, r.line.ja, r.line.en, r.code, r.direction])).toEqual([
    ["5", "山手線", "Yamanote Line", "JY13", direction],
    ["6", "山手線", "Yamanote Line", "JY13", direction],
  ]);
  const text = guide.rows.flatMap((r) => [r.number, r.code ?? "", r.line.ja, r.line.en, r.direction?.ja ?? "", r.direction?.en ?? ""]).join(" ");
  expect(text).not.toMatch(FAKE);
});

it("ik56Panels reads 5 left / 6 right forward and 6 / 5 in reverse, numerals on the track side", () => {
  expect(ik56Panels(1)).toEqual([
    { number: "5", cx: -0.605, numeralLeft: true },
    { number: "6", cx: 1.095, numeralLeft: false },
  ]);
  expect(ik56Panels(-1)).toEqual([
    { number: "6", cx: 1.095, numeralLeft: true },
    { number: "5", cx: -0.605, numeralLeft: false },
  ]);
  // Each screen sits inside its case and just proud of the housing on both faces.
  expect(IK56.screenW).toBeLessThan(IK56.caseW);
  expect(IK56.screenH).toBeLessThan(IK56.caseH);
  expect(IK56.caseD / 2).toBeLessThan(0.109);
});

it("hangs the B guide as two separate dark cases per side, with no lineGuide tag for astra to swap", () => {
  const printed: string[] = [];
  const g = new Proxy({}, { get: (_, key) => key === "fillText" ? (t: string) => { printed.push(String(t)); } : () => undefined, set: () => true });
  const boxes: unknown[][] = [], rods: unknown[][] = [], meshes: Array<{ userData: Record<string, unknown> }> = [];
  const kit = {
    day: true,
    spec: { station: "ikebukuro", number: 6 },
    box: (...a: unknown[]) => boxes.push(a),
    rod: (...a: unknown[]) => rods.push(a),
    face: (...a: unknown[]) => {
      const mesh = { userData: {} as Record<string, unknown> };
      (a[7] as (c: CanvasRenderingContext2D) => void)(g as CanvasRenderingContext2D);
      meshes.push(mesh);
      return mesh;
    },
  };
  departures(kit as unknown as Kit, 0, 0, 3.82, ik56Guide({ station: "ikebukuro", width: 14, length: 68, number: 6 }));
  expect(boxes.filter((b) => b[3] !== IK56.caseW)).toEqual([]);
  expect(boxes.map((b) => [b[0], b[4], b[5]])).toEqual([
    [-0.605, IK56.caseH, IK56.caseD],
    [1.095, IK56.caseH, IK56.caseD],
  ]);
  expect(rods.map((r) => r[0])).toEqual([
    -0.605 - IK56.hanger, -0.605 + IK56.hanger, 1.095 - IK56.hanger, 1.095 + IK56.hanger,
  ]);
  expect(meshes).toHaveLength(4);
  for (const m of meshes) {
    expect(m.userData.lineGuide).toBeUndefined();
    expect(m.userData.gteki_identity).toMatchObject({ protectOnly: true, front: [0, 0, 1] });
  }
  expect(printed).toEqual(expect.arrayContaining(["5", "6", "山手線", "Yamanote Line  JY13", "内回り・新宿方面", "Inner loop toward Shinjuku"]));
  expect(printed.filter((t) => FAKE.test(t))).toEqual([]);
});

// Acceptance on the built platform: the kit's own box, rod and face calls are recorded so every check reads the
// geometry the player gets, not a formula copied from platform.ts.
type BoxCall = { x: number; y: number; z: number; w: number; h: number; d: number; rz: number; ry: number };
type RodCall = { x: number; y: number; z: number; r: number; h: number };
type FaceCall = { x: number; y: number; z: number; w: number; h: number; key: string };
type Bounds = { x0: number; x1: number; y0: number; y1: number; z0: number; z1: number };
type BoardSet = { style: "ik56" | "guide" | "green"; x: number; z: number; bounds: Bounds };
type ExitSign = { x: number; z: number; bounds: Bounds };
type Recorded = { boxes: BoxCall[]; rods: RodCall[]; faces: FaceCall[]; printed: string[]; byFace: Record<string, string[]> };

const IK56_ISLAND = { station: "ikebukuro" as const, number: 6, width: 14, length: 68 };
const near = (a: number, b: number, eps = 0.005) => Math.abs(a - b) <= eps;
const round3 = (n: number) => Math.round(n * 1000) / 1000;
const BOARD_KEYS = (k: string) => k === "service" || k === "dep" || k.startsWith("guide:") || k.startsWith("ik56:");

let recorded: Recorded = { boxes: [], rods: [], faces: [], printed: [], byFace: {} };
let drawing: string | undefined;
const ink = new Proxy({}, {
  get: (_, key) => key === "measureText" ? () => ({ width: 10 })
    : key === "createRadialGradient" || key === "createLinearGradient" ? () => ({ addColorStop() {} })
    : key === "fillText" ? (text: string) => {
      const s = String(text);
      recorded.printed.push(s);
      if (drawing) (recorded.byFace[drawing] ??= []).push(s);
    }
    : () => undefined,
  set: () => true,
});

function buildRecorded(spec: Parameters<typeof buildPlatform>[0], inMap: boolean): Recorded {
  recorded = { boxes: [], rods: [], faces: [], printed: [], byFace: {} };
  const platform = buildPlatform(spec, inMap, false);
  const out = {
    boxes: [...recorded.boxes], rods: [...recorded.rods], faces: [...recorded.faces], printed: [...recorded.printed],
    byFace: Object.fromEntries(Object.entries(recorded.byFace).map(([k, v]) => [k, [...v]])),
  };
  platform.dispose();
  return out;
}

/** Text drawn on the platform's number-board faces only (the kit's train has its own destination displays). */
function boardText(r: Recorded): string[] {
  return Object.entries(r.byFace).filter(([k]) => BOARD_KEYS(k)).flatMap(([, v]) => v);
}

function readBuilt(r: Recorded) {
  const { boxes, rods, faces } = r;
  const flat = (q: BoxCall) => q.rz === 0 && q.ry === 0;
  const boxB = (q: BoxCall): Bounds => ({ x0: q.x - q.w / 2, x1: q.x + q.w / 2, y0: q.y - q.h / 2, y1: q.y + q.h / 2, z0: q.z - q.d / 2, z1: q.z + q.d / 2 });
  const faceB = (f: FaceCall): Bounds => ({ x0: f.x - f.w / 2, x1: f.x + f.w / 2, y0: f.y - f.h / 2, y1: f.y + f.h / 2, z0: f.z - 0.006, z1: f.z + 0.006 });
  const rodB = (d: RodCall): Bounds => ({ x0: d.x - d.r, x1: d.x + d.r, y0: d.y - d.h / 2, y1: d.y + d.h / 2, z0: d.z - d.r, z1: d.z + d.r });
  const cover = (a: Bounds, b: Bounds): Bounds => ({
    x0: Math.min(a.x0, b.x0), x1: Math.max(a.x1, b.x1),
    y0: Math.min(a.y0, b.y0), y1: Math.max(a.y1, b.y1),
    z0: Math.min(a.z0, b.z0), z1: Math.max(a.z1, b.z1),
  });
  // One sign's bounds: its box(es), the hangers at its own z, the overhead cap boxes and its faces.
  function withParts(core: Bounds, z: number, key: (k: string) => boolean, rodR: number): Bounds {
    let b = core;
    for (const d of rods) if (near(d.z, z, 1e-6) && near(d.r, rodR, 0.0005)) b = cover(b, rodB(d));
    for (const q of boxes) if (flat(q) && near(q.z, z, 1e-6) && near(q.w, 0.16) && near(q.h, 0.085) && near(q.d, 0.16)) b = cover(b, boxB(q));
    for (const f of faces) if (key(f.key) && near(f.z, z, 0.13) && f.x > b.x0 - 0.05 && f.x < b.x1 + 0.05) b = cover(b, faceB(f));
    return b;
  }
  const sets: BoardSet[] = [];
  const cases = boxes.filter(q => flat(q) && near(q.w, IK56.caseW) && near(q.h, IK56.caseH) && near(q.d, IK56.caseD) && near(q.y, 2.79));
  for (let i = 0; i + 1 < cases.length; i += 2) {
    const [west, east] = [cases[i]!, cases[i + 1]!];
    const core = cover(boxB(west), boxB(east));
    sets.push({ style: "ik56", x: west.x - IK56.centres[0], z: west.z, bounds: withParts(core, west.z, k => k.startsWith("ik56:"), 0.02) });
  }
  const overhead = boxes.filter(q => flat(q) && near(q.d, 0.16) && near(q.y, 2.87));
  for (const q of overhead.filter(q => near(q.w, 2.96) && near(q.h, 0.81)))
    sets.push({ style: "green", x: q.x, z: q.z, bounds: withParts(boxB(q), q.z, k => k === "service", 0.021) });
  for (const q of boxes.filter(q => flat(q) && near(q.w, 2.76) && near(q.h, 0.84) && near(q.d, 0.19) && near(q.y, 2.79)))
    sets.push({ style: "guide", x: q.x, z: q.z, bounds: withParts(boxB(q), q.z, k => k === "dep" || k.startsWith("guide:"), 0.02) });
  const exits: ExitSign[] = overhead.filter(q => near(q.w, 2.4) && near(q.h, 0.63))
    .map(q => ({ x: q.x, z: q.z, bounds: withParts(boxB(q), q.z, k => k === "exit", 0.021) }));
  const clocks = boxes.filter(q => flat(q) && near(q.w, 0.81) && near(q.h, 0.84) && near(q.d, 0.228) && near(q.y, 2.791));
  return { sets, exits, clocks, faceKeys: [...new Set(faces.map(f => f.key))], printed: r.printed, byFace: r.byFace };
}

describe("the built Ikebukuro 5/6 island", () => {
  beforeAll(() => {
    vi.stubGlobal("document", { createElement: () => ({ width: 0, height: 0, getContext: () => ink }) });
    const box = Kit.prototype.box, rod = Kit.prototype.rod, face = Kit.prototype.face;
    vi.spyOn(Kit.prototype, "box").mockImplementation(function (this: Kit, ...a: Parameters<Kit["box"]>) {
      recorded.boxes.push({ x: a[0], y: a[1], z: a[2], w: a[3], h: a[4], d: a[5], rz: a[8] ?? 0, ry: a[9] ?? 0 });
      box.apply(this, a);
    });
    vi.spyOn(Kit.prototype, "rod").mockImplementation(function (this: Kit, ...a: Parameters<Kit["rod"]>) {
      recorded.rods.push({ x: a[0], y: a[1], z: a[2], r: a[3], h: a[4] });
      rod.apply(this, a);
    });
    vi.spyOn(Kit.prototype, "face").mockImplementation(function (this: Kit, ...a: Parameters<Kit["face"]>) {
      recorded.faces.push({ x: a[0], y: a[1], z: a[2], w: a[3], h: a[4], key: a[6] });
      const key = a[6], draw = a[7];
      const wrapped = [...a] as Parameters<Kit["face"]>;
      wrapped[7] = (g: CanvasRenderingContext2D) => {
        const before = drawing;
        drawing = key;
        try { draw(g); } finally { drawing = before; }
      };
      return face.apply(this, wrapped);
    });
  });
  afterAll(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  it("A1: stands every two number-board sets at least 8 m apart along the platform", () => {
    const { sets } = readBuilt(buildRecorded(IK56_ISLAND, true));
    expect(sets.length).toBeGreaterThan(1);
    const zs = sets.map(s => s.z).sort((a, b) => a - b);
    for (let i = 1; i < zs.length; i++) expect(zs[i]! - zs[i - 1]!).toBeGreaterThanOrEqual(8);
  });

  it("A2: uses only the new two-case boards, 5 west and 6 east, with no green-number board or 新宿・渋谷方面", () => {
    const read = readBuilt(buildRecorded(IK56_ISLAND, true));
    expect(read.sets.every(s => s.style === "ik56")).toBe(true);
    expect(read.faceKeys).not.toContain("service");
    expect(boardText(read).some(t => /新宿・渋谷/.test(t))).toBe(false);
    expect(boardText(read)).toEqual(expect.arrayContaining(["5", "6", "内回り・新宿方面", "Inner loop toward Shinjuku"]));
    for (const s of read.sets) {
      expect(s.x + IK56.centres[0]).toBeLessThan(0);
      expect(s.x + IK56.centres[1]).toBeGreaterThan(0);
    }
  });

  it("A3: shows air between every exit sign and every number-board set seen from the platform", () => {
    const read = readBuilt(buildRecorded(IK56_ISLAND, true));
    expect(read.exits.length).toBeGreaterThan(0);
    expect(read.sets.length).toBeGreaterThan(0);
    for (const set of read.sets) for (const exit of read.exits) {
      const a = exit.bounds, b = set.bounds;
      const apart3d = a.x1 < b.x0 || b.x1 < a.x0 || a.y1 < b.y0 || b.y1 < a.y0 || a.z1 < b.z0 || b.z1 < a.z0;
      expect(apart3d).toBe(true);
      // Walking the platform looks along z, so the two signs must clear each other across x or up y.
      const gap = Math.max(a.x0 - b.x1, b.x0 - a.x1, a.y0 - b.y1, b.y0 - a.y1);
      expect(gap).toBeGreaterThanOrEqual(0.15);
    }
  });

  it("A4: keeps the clock and one set by it, and covers the platform at least as well as the old boards did", () => {
    const read = readBuilt(buildRecorded(IK56_ISLAND, true));
    expect(read.clocks).toHaveLength(1);
    expect(read.faceKeys).toContain("clock");
    const along = (zs: number[]) => {
      const z = [...zs].sort((a, b) => a - b);
      const end = IK56_ISLAND.length / 2;
      let worst = Math.max(z[0]! + end, end - z[z.length - 1]!);
      for (let i = 1; i < z.length; i++) worst = Math.max(worst, (z[i]! - z[i - 1]!) / 2);
      return worst;
    };
    // Before: green and two-case sets at z = -29.7, -20.26, -11.7, -1.26, -0.4, 6.3, 14.74, 24.3; worst 9.7 m.
    const before = along([-29.7, -20.26, -11.7, -1.26, -0.4, 6.3, 14.74, 24.3]);
    expect(before).toBeCloseTo(9.7, 5);
    expect(along(read.sets.map(s => s.z))).toBeLessThanOrEqual(before);
    // Exactly one set hangs by the clock (within 5 m along the platform).
    expect(read.sets.filter(s => Math.abs(s.z - read.clocks[0]!.z) <= 5)).toHaveLength(1);
  });

  it("A5: leaves another in-map station and the rally's own Ikebukuro platform on main's boards", () => {
    const xz = (list: Array<{ x: number; z: number }>) =>
      list.map(s => [round3(s.x), round3(s.z)]).sort((a, b) => a[1]! - b[1]! || a[0]! - b[0]!);
    const boards = (r: Recorded) => {
      const read = readBuilt(r);
      return {
        green: xz(read.sets.filter(s => s.style === "green")),
        guide: xz(read.sets.filter(s => s.style === "guide")),
        ik56: xz(read.sets.filter(s => s.style === "ik56")),
        exits: xz(read.exits),
      };
    };
    const main = {
      green: [[4.96, -29.7], [4.96, -11.7], [4.96, 6.3], [4.96, 24.3]],
      guide: [[0.37, -20.26], [0.37, -1.26], [4.96, -0.4], [0.37, 14.74]],
      ik56: [],
      exits: [[-5.05, -19], [-5.05, 0], [0.16, 11.2], [-5.05, 16]],
    };
    const tokyo = buildRecorded({ station: "tokyo", number: 4, width: 14, length: 68 }, true);
    expect(boards(tokyo)).toEqual(main);
    expect(boardText(tokyo).some(t => /上野・池袋方面/.test(t))).toBe(true);
    expect(tokyo.printed.filter(t => FAKE.test(t))).toEqual([]);
    const rally = buildRecorded({ station: "ikebukuro", number: 6, width: 14, length: 68 }, false);
    expect(boards(rally)).toEqual(main);
    expect(boardText(rally)).toEqual(expect.arrayContaining(["新宿・渋谷方面", "17:25"]));
  });
});