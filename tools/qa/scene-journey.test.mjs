// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { it, expect } from "vitest";
import { journeyProblems } from "./scene-journey.mjs";
import { changes } from "./scene-patrol.mjs";

const exit = { origin: "c_g2", end: "x35", gap: 0.05, arrived: true, turns: [{ at: 71.8, side: "left", seen: ["left"] }] };
it("requires an advance cue on the correct side and arrival at the surveyed exit node", () => {
  expect(journeyProblems("exit35", exit)).toEqual([]);
  expect(journeyProblems("exit35", { ...exit, gap: 3, turns: [{ at: 72, side: "left", seen: ["right"] }] }))
    .toEqual(["missing left cue at 72m", "exit 35 arrival"]);
  expect(journeyProblems("exit35", { ...exit, turns: [] })).toContain("no turns sampled");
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
