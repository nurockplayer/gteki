// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { expect, it } from "vitest";
import { surveyEnvelope, type SectionData } from "./undergroundSection.ts";
import sj from "../shinjuku/data/plateau-envelope.json" with { type: "json" };
import ik from "../ikebukuro/data/plateau-envelope.json" with { type: "json" };
import sjBase from "../shinjuku/data/plateau-section.json" with { type: "json" };
import ikBase from "../ikebukuro/data/plateau-section.json" with { type: "json" };

for (const [id, file, base, vertices, ceiling, closure] of [
  ["shinjuku", sj, sjBase, 13425, 18269, 890],
  ["ikebukuro", ik, ikBase, 7859, 7042, 700],
] as const) {
  it(`keeps ${id} ceiling and closure separate in the cutaway's ENU reference frame`, () => {
    const d = file as unknown as Parameters<typeof surveyEnvelope>[0], model = base as unknown as SectionData;
    const g = surveyEnvelope(d, model, id);
    expect(g.groups).toEqual([{ start: 0, count: ceiling * 3, materialIndex: 0 },
      { start: ceiling * 3, count: closure * 3, materialIndex: 1 }]);
    expect(g.index?.count).toBe((ceiling + closure) * 3);
    const pos = g.getAttribute("position");
    expect(pos.count).toBe(vertices);
    let maxError = 0;
    for (let i = 0; i < pos.count; i++) {
      maxError = Math.max(maxError, Math.abs(pos.getX(i) * 1000 - d.xyz[3 * i]!),
        Math.abs(pos.getY(i) * 1000 - d.xyz[3 * i + 2]!), Math.abs(-pos.getZ(i) * 1000 - d.xyz[3 * i + 1]!));
    }
    expect(maxError).toBeLessThan(.05); // mm
    g.dispose();
    expect(() => surveyEnvelope({ ...d, sourceSha256: "0".repeat(64) }, model, id)).toThrow();
    expect(() => surveyEnvelope({ ...d, origin: [0, 0, 0] }, model, id)).toThrow();
    expect(() => surveyEnvelope({ ...d, closure: [0, 1, vertices] }, model, id)).toThrow();
  });
}
