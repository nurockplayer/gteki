import { expect, it } from "vitest";
import { IK56, departures, ik56Panels } from "./graphics.ts";
import type { Kit } from "./kit.ts";
import { ik56Guide, kitGuide } from "./platform.ts";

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
  expect(meshes.every((m) => m.userData.lineGuide === undefined)).toBe(true);
  expect(printed).toEqual(expect.arrayContaining(["5", "6", "山手線", "Yamanote Line  JY13", "内回り・新宿方面", "Inner loop toward Shinjuku"]));
  expect(printed.filter((t) => FAKE.test(t))).toEqual([]);
});