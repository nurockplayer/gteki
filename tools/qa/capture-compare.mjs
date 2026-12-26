// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
// The same views of two or more commits, as frames that can be compared. How to use it: docs/qa/capture-compare.md.
// usage: node tools/qa/capture-compare.mjs <list.json> <out dir> [--trial]
// exit: 0 every view of every commit was captured, 1 something is missing, 2 refused before any work.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build, checkNames, checkRenderer, exitCode, jst, log, openPage, parseCommits, parseDevices, prepare, release, ROOT, serve, settle, slug, TRIAL, withBrowser, withWork } from "./commit-run.mjs";

export { checkRenderer, exitCode };

/** Without these a frame depends on the time of day and on who walks by. */
const STILL = { qaCrowd: "off", qaTimeBand: "morning", qaEscalatorPhase: "0" };
const HIDE = ".scene-inspector, .minimap, .panel, .cold-open, .boot-card { visibility: hidden !important; }";

// ---- the list ------------------------------------------------------------------------

/** Under frames/, so that no view name can be the manifest or a sheet; `--` because `phone` and `phone-low` are both devices. */
export const frameFile = (view, device, commit) => path.join("frames", slug(view), `${device}--${commit}.jpg`);

/** Camera forward of a three.js quaternion. */
const forward = ([x, y, z, w]) => [-2 * (x * z + w * y), -2 * (y * z - w * x), -(1 - 2 * (x * x + y * y))];

/** The camera in an inspector link's `view` (written by reproductionUrl in sceneInspector.ts), or null without one. */
function linkPose(params) {
  const [mode, ...parts] = (params.get("view") ?? "").split(",");
  const v = parts.map(Number);
  if (!v.every(Number.isFinite)) return null;
  const position = v.slice(0, 3);
  if (mode === "overview" && (v.length === 9 || v.length === 10)) {
    const d = v.slice(3, 6).map((n, i) => n - position[i]), length = Math.hypot(...d);
    return { position, forward: d.map((n) => n / length), fov: v[6] };
  }
  return (mode === "walk" || mode === "first") && v.length === 15 ? { position, forward: forward(v.slice(3, 7)), fov: v[7] } : null;
}

/** Checks the list and gives every view its page query and pose. Throws with the name of the entry at fault. */
export function parseList(list, golden) {
  const commits = parseCommits(list), devices = parseDevices(list.devices ?? ["desktop", "phone"]);
  if (!list.views?.length) throw new Error("the list has no views");
  const views = list.views.map(({ name, golden: id, link }) => {
    const query = new URLSearchParams(STILL);
    if (link === undefined) {
      const camera = golden.cameras.find((c) => c.id === id);
      if (!camera) throw new Error(`view "${name ?? id}": there is no golden camera "${id}" in tests/e2e/golden-cameras.json`);
      for (const [k, v] of Object.entries({ open: "search", station: camera.station, lang: "en" })) query.set(k, v);
      return { name: name ?? id, query, camera };
    }
    if (!name) throw new Error(`a view with a link needs a name: ${link}`);
    const params = new URL(link).searchParams, pose = linkPose(params);
    if (params.get("inspect") !== "1" || !params.has("station") || !pose) throw new Error(`view "${name}": the link has no camera pose; copy it with the inspector's Copy button`);
    query.set("lang", "en");
    for (const [k, v] of params) query.set(k, v);
    query.delete("pick"); // the selected shape would be outlined
    return { name, query, pose };
  });
  checkNames(views.map((v) => v.name), "view");
  return { commits, devices, views };
}

// ---- what counts ---------------------------------------------------------------------

/** Why `actual` is not the pose of `wanted`, or null when it is: 1 cm, about 0.1 degree. */
function poseDifference(wanted, actual) {
  const metres = Math.hypot(...wanted.position.map((n, i) => n - actual.position[i]));
  const turn = Math.hypot(...wanted.forward.map((n, i) => n - actual.forward[i]));
  return metres <= 0.01 && turn <= 0.002 && Math.abs(wanted.fov - actual.fov) <= 0.05 ? null
    : `the camera is ${metres.toFixed(3)} m and ${(turn * 180 / Math.PI).toFixed(2)} degrees away, field of view ${actual.fov.toFixed(1)} for ${wanted.fov.toFixed(1)}`;
}

/** One row for every view, device and commit of the list, whether or not there is a frame. */
export function manifestRows(plan, frames) {
  return plan.views.flatMap((view) => plan.devices.flatMap((device) => plan.commits.map((commit) => {
    const frame = frames.find((f) => f.view === view.name && f.device === device.name && f.commit === commit.label);
    return {
      status: frame?.file ? "ok" : "missing", view: view.name, commit: commit.label, sha: commit.sha ?? "", device: device.name,
      viewport: `${device.viewport.width}x${device.viewport.height}`, file: "", reason: frame ? "" : "not captured", ...frame,
    };
  })));
}

const COLUMNS = ["status", "view", "commit", "sha", "device", "viewport", "file", "camera_enu", "heading_deg", "pitch_rad", "fov", "walker_enu", "quality", "renderer", "use", "captured", "reason"];
function writeManifest(out, rows) {
  const line = (r) => COLUMNS.map((c) => String(r[c] ?? "").replace(/\s+/g, " ")).join("\t");
  fs.writeFileSync(path.join(out, "manifest.tsv"), [COLUMNS.join("\t"), ...rows.map(line)].join("\n") + "\n");
}

// ---- in the page ---------------------------------------------------------------------

async function capture(browser, base, view, device, trial, file) {
  const { context, page, inflight } = await openPage(browser, device, trial);
  try {
    await page.goto(`${base}/?${view.query}`);
    await page.waitForFunction(() => window.__gteki?.phase?.() === "ready", null, { timeout: trial ? 300_000 : 120_000, polling: 250 });
    if (view.pose) {
      if (!(await page.evaluate(() => window.__capture.hasInspector()))) throw new Error("this commit has no scene inspector (#2331), so it cannot open an inspector link");
      await page.locator(".scene-inspector").waitFor({ state: "attached" });
    } else if (view.camera.kind === "node") {
      await settle(page, inflight, trial);
      if (!(await page.evaluate((c) => window.__capture.place(c), view.camera))) throw new Error("the golden camera's node or walkable ground is not in this commit");
    } else if (await page.evaluate(() => window.__gteki.mode()) !== "overview") {
      await page.locator(".hud").getByRole("button", { name: "Overview", exact: true }).click();
    }
    await settle(page, inflight, trial);
    await page.evaluate((banner) => window.__capture.hold(banner), trial ? TRIAL.toUpperCase() : "");
    const s = await page.evaluate(() => window.__capture.state());
    const use = checkRenderer(s.renderer, trial);
    if (s.quality !== device.quality) throw new Error(`the quality tier is ${s.quality}, not ${device.quality}`);
    const off = view.pose && poseDifference(view.pose, s);
    if (off) throw new Error(`pose of the link not reached: ${off}`);
    const jpeg = await page.screenshot({ type: "jpeg", quality: 92, timeout: trial ? 300_000 : 60_000, style: HIDE, animations: "disabled" });
    const round = (n) => Math.round(n * 1000) / 1000, [x, y, z] = s.position, [fx, fy, fz] = s.forward;
    return {
      jpeg, pose: s, file, use, quality: s.quality, renderer: s.renderer, captured: jst(), fov: round(s.fov),
      camera_enu: [x, -z, y].map(round).join(","), walker_enu: s.walker.map(round).join(","),
      heading_deg: round((Math.atan2(fx, -fz) * 180 / Math.PI + 360) % 360), pitch_rad: round(Math.asin(fy)),
    };
  } finally { await context.close(); }
}

// ---- one commit ----------------------------------------------------------------------

async function captureCommit(plan, commit, out, trial, frames) {
  const base = await serve(await build(commit));
  await withBrowser(trial, async (browser) => {
    for (const view of plan.views) for (const device of plan.devices) {
      const row = { view: view.name, device: device.name, commit: commit.label };
      const file = frameFile(view.name, device.name, commit.label);
      try {
        const { jpeg, ...frame } = await capture(browser, base, view, device, trial, file);
        // A golden camera follows the walker, so the ground and walls of the commit can move it.
        const first = frames.find((f) => f.file && f.view === view.name && f.device === device.name);
        const off = first && poseDifference(first.pose, frame.pose);
        if (off) throw new Error(`not the pose of ${first.commit}: ${off}`);
        fs.mkdirSync(path.dirname(path.join(out, file)), { recursive: true });
        fs.writeFileSync(path.join(out, file), jpeg);
        frames.push({ ...row, ...frame });
        log("frame", file);
      } catch (e) {
        frames.push({ ...row, reason: e.message.split("\n")[0] });
        log("MISSING", file, e.message);
      }
      writeManifest(out, manifestRows(plan, frames));
    }
  });
}

// ---- contact sheets ------------------------------------------------------------------

async function sheets(plan, rows, out, trial, work) {
  const text = (s) => s.replace(/[&<]/g, (c) => c === "&" ? "&amp;" : "&lt;");
  await withBrowser(trial, async (browser) => {
    const page = await browser.newPage({ viewport: { width: 40 + 780 * plan.commits.length, height: 1000 } });
    for (const view of plan.views) {
      const cell = (r, width) => `<figure style="width:${width}px"><figcaption>${text(`${r.commit} · ${r.sha.slice(0, 9)} · ${r.device}`)}</figcaption>${r.file
        ? `<img src="${pathToFileURL(path.join(out, r.file))}" width="${width}">` : `<div>MISSING: ${text(r.reason)}</div>`}</figure>`;
      const body = plan.devices.map((d) => `<section>${rows.filter((r) => r.view === view.name && r.device === d.name).map((r) => cell(r, d.viewport.width > 700 ? 760 : 380)).join("")}</section>`).join("");
      const html = path.join(work, "sheet.html");
      fs.writeFileSync(html, `<meta charset="utf-8"><style>body{font:16px sans-serif;margin:12px}section{display:flex;gap:12px;margin-bottom:16px}figure{margin:0}figure div{padding:40px 12px;background:#ddd}</style><h1>${text(view.name)}${trial ? ` (${TRIAL})` : ""}</h1>${body}`);
      await page.goto(pathToFileURL(html).href, { waitUntil: "load" });
      await page.screenshot({ path: path.join(out, `sheet-${slug(view.name)}.jpg`), type: "jpeg", quality: 88, fullPage: true });
    }
  });
}

// ---- main ----------------------------------------------------------------------------

async function main(args) {
  const trial = args.includes("--trial"), [listFile, outDir] = args.filter((a) => a !== "--trial");
  let plan, out;
  try {
    if (!listFile || !outDir) throw new Error("usage: node tools/qa/capture-compare.mjs <list.json> <out dir> [--trial]");
    plan = parseList(JSON.parse(fs.readFileSync(listFile, "utf8")), JSON.parse(fs.readFileSync(path.join(ROOT, "tests/e2e/golden-cameras.json"), "utf8")));
    out = await prepare(plan, outDir, trial);
  } catch (e) { console.error(e.message); return 2; }

  const frames = [];
  return withWork(async (work) => {
    for (const commit of plan.commits) {
      try { await captureCommit(plan, commit, out, trial, frames); }
      catch (e) {
        log("FAILED", commit.label, e.stack);
        for (const v of plan.views) for (const d of plan.devices) {
          if (!frames.some((f) => f.view === v.name && f.device === d.name && f.commit === commit.label)) frames.push({ view: v.name, device: d.name, commit: commit.label, reason: e.message.split("\n")[0] });
        }
      } finally { await release(); }
      writeManifest(out, manifestRows(plan, frames));
    }
    const rows = manifestRows(plan, frames);
    await sheets(plan, rows, out, trial, work);
    for (const r of rows.filter((r) => r.status === "missing")) log("MISSING", r.view, r.device, r.commit, r.reason);
    log(`${rows.filter((r) => r.file).length} of ${rows.length} frames in ${out}`);
    return exitCode(rows);
  });
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
