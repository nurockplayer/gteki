// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { createRequire } from "node:module";
import { it, expect, vi } from "vitest";
import { journeyProblems, measureJourney } from "./scene-journey.mjs";
import { changes } from "./scene-patrol.mjs";

const exit = { origin: "c_g2", end: "x35", gap: 0.05, arrived: true, turns: [{ at: 71.8, side: "right", seen: ["right"] }] };
it("requires an advance cue on the correct side and arrival at the surveyed exit node", () => {
  expect(journeyProblems("exit35", exit)).toEqual([]);
  expect(journeyProblems("exit35", { ...exit, gap: 3, turns: [{ at: 72, side: "right", seen: ["left"] }] }))
    .toEqual(["missing right cue at 72m", "exit 35 arrival"]);
  expect(journeyProblems("exit35", { ...exit, turns: [] })).toContain("no turns sampled");
});
it("reads south-positive turns from the walked line and rejects a cue for a distant bend", async () => {
  const { Vector3 } = createRequire(new URL("../../apps/web/package.json", import.meta.url))("three");
  const cum = [0, 72, 92.75, 95.75, 122.5, 164.25, 180];
  const pts = [new Vector3()];
  for (let i = 1; i < cum.length; i++) {
    const a = i % 2 ? 0 : Math.PI / 5;
    pts.push(pts[i-1].clone().addScaledVector(new Vector3(Math.cos(a), 0, Math.sin(a)), cum[i]-cum[i-1]));
  }
  const guide = { s: 0, pts, cum, routeNodes: ["c_g2", "x35"] };
  const explorer = { guide, timer: { getElapsed: () => 0 }, stationScene: { root: { getObjectByName: () => null } },
    step() { guide.s += .25; }, render() {} };
  const cue = { checkVisibility: () => true, get innerText() {
    if (guide.s >= 180) return "階段上";
    if (guide.s < 72) return "約20m先を斜め右へ ↗";
    return guide.s < 92.75 || (guide.s >= 95.75 && guide.s < 122.5) ? "ここを斜め左へ ↖" : "ここを斜め右へ ↗";
  } };
  vi.stubGlobal("window", { __gteki: { holdFrames() {}, scanProbe: () => ({ explorer }), avatar: () => ({ x: 154, y: 18.5, z: 31.268 }) } });
  vi.stubGlobal("document", { querySelector: () => cue });
  try {
    const data = await measureJourney({ evaluate: (fn, arg) => fn(arg), locator: () => ({ tap() {} }), waitForFunction() {} }, "exit35");
    expect(data.turns.map(t => t.side)).toEqual(["right", "left", "right", "left", "right"]);
    expect(journeyProblems("exit35", data)).toEqual(["missing right cue at 72m"]);
  } finally { vi.unstubAllGlobals(); }
});
it("requires both live escalator rides and detects drift, missing samples and a short guide", () => {
  const ride = { samples: 40, drift: .002, rates: { 60: { samples: 20 }, 30: { samples: 12 }, 15: { samples: 8 } } };
  const escalator = { arrived: true, rides: [ride, ride] };
  expect(journeyProblems("escalator", escalator)).toEqual([]);
  expect(journeyProblems("escalator", { arrived: false, rides: [{ ...ride, drift: .4 }, { samples: 0 }] }))
    .toEqual(["ride 1 tread drift", "ride 2 missing treads", "platform arrival"]);
  expect(journeyProblems("escalator", { arrived: true, rides: [ride, { ...ride, rates: { ...ride.rates, 15: undefined } }] }))
    .toEqual(["ride 2 missing 15 FPS samples"]);
  expect(journeyProblems("escalator", { arrived: true, rides: [] })).toContain("missing rides");
});
it("requires a door, its source and an operable store entrance", () => {
  expect(journeyProblems("store", { door: "B1", source: "https://example.org", entered: true })).toEqual([]);
  expect(journeyProblems("store", { door: "", source: null, entered: false })).toHaveLength(3);
});
it("alerts on new findings only, preserving other cases and failed probes across runs", () => {
  const fail = (problems) => ({ id: "exit", status: "fail", problems });
  const old = { exit: ["first"], store: ["door"] };
  expect(changes(old, [fail(["first"])]).added).toEqual([]);
  expect(changes(old, [fail(["first","turn"])]).added).toEqual(["exit · turn"]);
  expect(changes(old, [{id:"exit",status:"error",problems:["timeout"]}]).active).toEqual(old);
  const cleared = changes(old, [{id:"exit",status:"pass",problems:[]}]).active;
  expect(cleared.store).toEqual(["door"]);
  expect(changes(cleared, [fail(["first"])]).added).toEqual(["exit · first"]);
});

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { patrol } from "./scene-patrol.mjs";

it("daily reports deduplicate notifications, skip incomplete runs and report recurrences", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "scene-alert-"));
  let status = "pass", notifications = 0;
  const run = (cmd, args) => {
    if (cmd === "/usr/bin/osascript") { notifications++; return { status: 0 }; }
    expect(cmd).toBe("tachi-run");
    if (status === "error") return { status: 2 };
    const [out, id] = args.slice(-3);
    fs.mkdirSync(out);
    fs.writeFileSync(path.join(out, "results.json"), JSON.stringify({
      revision: "a".repeat(40), rows: [{ id, status, problems: status === "pass" ? [] : ["obstructed"] }],
    }));
    return { status: status === "pass" ? 0 : 1 };
  };
  try {
    for (const [index, sample] of ["pass", "fail", "fail", "error", "fail", "pass", "fail"].entries()) {
      status = sample;
      const time = "2026-12-0" + (index+1) + " 10:15:00 JST";
      const code = patrol(dir, run, time);
      expect(code).toBe(status === "error" ? 2 : 0);
      expect(fs.existsSync(path.join(dir, "latest/index.html"))).toBe(true);
      expect(notifications).toBe([0,1,1,1,1,1,2][index]);
      patrol(dir, run, time);
      expect(notifications).toBe([0,1,1,1,1,1,2][index]);
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

it.each([
  ["HTML write failed after measurements", JSON.stringify({
    rows: [{ id: "ikebukuro", status: "fail", problems: ["new obstruction"] }],
  })],
  ["truncated results", "{"],
])("accounts for all batches after exit 2 with %s", (_, contents) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "scene-batch-"));
  const state = path.join(dir, "active.json");
  const baseline = { ikebukuro: ["old finding"] };
  const batches = [];
  let original;
  try {
    fs.writeFileSync(state, JSON.stringify(baseline));
    const code = patrol(dir, (cmd, args) => {
      expect(cmd).toBe("tachi-run"); // No notification.
      const [out, id, profile] = args.slice(-3);
      const name = id + "-" + profile;
      batches.push(name);
      fs.mkdirSync(out);
      const file = path.join(out, "results.json");
      if (name === "ikebukuro-phone-low") {
        original = file;
        fs.writeFileSync(file, contents);
        return { status: 2 };
      }
      fs.writeFileSync(file, JSON.stringify({ rows: [{ id: name, status: "pass", problems: [] }] }));
      return { status: 0 };
    }, "2026-12-01 10:15:00 JST");
    expect(batches).toHaveLength(8);
    const daily = JSON.parse(fs.readFileSync(path.join(dir, "latest/results.json"), "utf8"));
    expect(daily.rows.map(row => row.id)).toEqual(batches);
    expect(daily.rows.filter(row => row.status === "error")).toMatchObject([{ id: "ikebukuro-phone-low" }]);
    expect(fs.readFileSync(path.join(dir, "latest/index.html"), "utf8")).toContain("ikebukuro-phone-low");
    expect(code).toBe(2);
    expect(JSON.parse(fs.readFileSync(state, "utf8")).ikebukuro).toEqual(baseline.ikebukuro);
    expect(daily.added).toEqual([]);
    expect(fs.readFileSync(original, "utf8")).toBe(contents);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
