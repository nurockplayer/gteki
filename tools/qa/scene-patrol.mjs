// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { jst, ROOT } from "./commit-run.mjs";
import sceneQuality from "./scene-quality.mjs";
import { report } from "./scene-quality-report.mjs";

// Unknown and unavailable checks retain their baseline. A later genuine pass
// clears a defect so a recurrence can be announced again.
export function changes(previous, rows) {
  const active = { ...previous }, added = [];
  for (const { id, status, problems } of rows) {
    if (status !== "pass" && status !== "fail") continue;
    const now = [...new Set(problems)];
    if (Object.hasOwn(previous, id)) {
      for (const issue of now) if (!previous[id].includes(issue)) added.push(id + " · " + issue);
    }
    active[id] = now;
  }
  return { active, added };
}

export function patrol(dir, command = spawnSync, time = jst()) {
  const day = path.join(dir, time.slice(0, 10));
  fs.mkdirSync(dir, { recursive: true });
  const state = path.join(dir, "active.json");
  const previous = fs.existsSync(state) ? JSON.parse(fs.readFileSync(state, "utf8")) : {};
  // launchd can deliver a missed calendar event on wake.
  if (fs.existsSync(path.join(day, "index.html"))) return;
  fs.mkdirSync(day, { recursive: true });
  const run = { time, url: "https://gteki.pages.dev/", rows: [] };
  for (const [id, profile] of [["all", "desktop"], ...["shinjuku", "ikebukuro", "20a", "return", "exit35", "escalator", "store"].map(id => [id, "phone-low"])]) {
    const name = id + "-" + profile;
    const out = fs.mkdtempSync(path.join(day, name + "-"));
    const folder = path.join(out, "capture");
    const result = command("tachi-run", ["--host", "--cpu", "--memory", "3g", "--", "node",
      path.join(ROOT, "tools/qa/scene-quality.mjs"), folder, id, profile], { stdio: "inherit" });
    const file = path.join(folder, "results.json");
    const incomplete = { id: name, title: name, status: "error", problems: [result.error?.message || "incomplete run: " + path.basename(out)] };
    if (![0, 1, 2].includes(result.status) || !fs.existsSync(file)) {
      run.rows.push(incomplete);
      continue;
    }
    let batch;
    try {
      batch = JSON.parse(fs.readFileSync(file, "utf8"));
    } catch (error) {
      if (result.status !== 2 || !(error instanceof SyntaxError)) throw error;
      run.rows.push(incomplete);
      continue;
    }
    // A deployment change can invalidate even the completed rows in this batch.
    const rows = result.status === 2 ? batch.rows.filter(row => row.status === "error") : batch.rows;
    if (result.status === 2 && !rows.length) run.rows.push(incomplete);
    for (const row of rows) run.rows.push({ ...row, revision: batch.revision, time: batch.time,
      image: row.image && path.relative(day, path.join(folder, row.image)) });
  }
  run.revision = [...new Set(run.rows.map(r => r.revision).filter(Boolean))].join(" / ") || "unknown";
  const { active, added } = changes(previous, run.rows);
  run.added = added;
  fs.writeFileSync(path.join(day, "results.json"), JSON.stringify(run, null, 2));
  if (added.length) {
    const notification = command("/usr/bin/osascript", ["-e", "on run argv", "-e",
      'display notification (item 1 of argv) with title "GTEki · 場景巡檢"', "-e", "end run",
      added.length + " 項新問題 · " + added[0] + " · " + path.basename(day)], { stdio: "inherit" });
    if (notification.status !== 0) throw new Error("notification failed");
  }
  fs.writeFileSync(state + ".tmp", JSON.stringify(active, null, 2));
  fs.renameSync(state + ".tmp", state);
  fs.writeFileSync(path.join(day, "index.html"), report({ ...run, rows: run.rows.map(sceneQuality.displayRow) }));
  const latest = path.join(dir, "latest");
  fs.symlinkSync(path.basename(day), latest + ".tmp", "dir");
  fs.renameSync(latest + ".tmp", latest);
  console.log(jst(), "new findings", added.length, "report", day);
  return run.rows.some(r => r.status === "error") ? 2 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = patrol(path.resolve(process.argv[2]));
