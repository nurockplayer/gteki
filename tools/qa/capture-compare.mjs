// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
// The same views of two or more commits, as frames that can be compared. How to use it: docs/qa/capture-compare.md.
// usage: node tools/qa/capture-compare.mjs <list.json> <out dir> [--trial]
// exit: 0 every view of every commit was captured, 1 something is missing, 2 refused before any work.
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(import.meta.dirname, "../..");
const BRAVE = "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser";
// The explorer picks its tier from touch and the screen size: a 700 px screen without touch keeps the phone viewport on
// the high tier. Brave reports its own screen size, so only touch gives the low tier there.
const DEVICES = {
  desktop: { quality: "high", viewport: { width: 1280, height: 800 }, screen: { width: 1280, height: 800 }, deviceScaleFactor: 1 },
  phone: { quality: "high", viewport: { width: 390, height: 844 }, screen: { width: 1280, height: 900 }, deviceScaleFactor: 2 },
  "phone-low": { quality: "low", viewport: { width: 390, height: 844 }, screen: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true },
};
/** Without these a frame depends on the time of day and on who walks by. */
const STILL = { qaCrowd: "off", qaTimeBand: "morning", qaEscalatorPhase: "0" };
const HIDE = ".scene-inspector, .minimap, .panel, .cold-open, .boot-card { visibility: hidden !important; }";
const TRIAL = "trial: not for judging";

// ---- the list ------------------------------------------------------------------------

const slug = (text) => text.replace(/[^\w.-]+/g, "-");

/** Under frames/, so that no view name can be the manifest or a sheet; `--` because `phone` and `phone-low` are both devices. */
export const frameFile = (view, device, commit) => path.join("frames", slug(view), `${device}--${commit}.jpg`);

/** Names become files and folders, and macOS ignores case in those. */
function checkNames(names, what) {
  const files = names.map((n) => slug(n).toLowerCase());
  names.forEach((name, i) => {
    if (["", ".", ".."].includes(files[i])) throw new Error(`${what} "${name}": the name cannot be used for a file`);
    if (files.indexOf(files[i]) !== i) throw new Error(`two ${what}s have the same file name: "${names[files.indexOf(files[i])]}" and "${name}"`);
  });
}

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
  const commits = (list.commits ?? []).map((c) => typeof c === "string" ? { ref: c, label: slug(c) } : { ref: c.ref, label: slug(c.label ?? c.ref) });
  if (commits.length < 2) throw new Error("the list needs two or more commits");
  checkNames(commits.map((c) => c.label), "commit");
  const devices = (list.devices ?? ["desktop", "phone"]).map((name) => {
    if (!Object.hasOwn(DEVICES, name)) throw new Error(`unknown device "${name}"; known: ${Object.keys(DEVICES).join(", ")}`);
    return { name, ...DEVICES[name] };
  });
  if (!devices.length) throw new Error("the list has no devices");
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

/** What a frame from this renderer may be used for. Throws on a software renderer unless it is a trial. */
export function checkRenderer(renderer, trial) {
  if (trial) return TRIAL;
  if (!renderer || /swiftshader|llvmpipe|software/i.test(renderer)) throw new Error(`refused: software renderer (${renderer || "no WebGL"}). Frames for judging need the GPU; --trial tries the tool out without one`);
  return "gpu";
}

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

export const exitCode = (rows) => rows.every((r) => r.status === "ok") ? 0 : 1;

const COLUMNS = ["status", "view", "commit", "sha", "device", "viewport", "file", "camera_enu", "heading_deg", "pitch_rad", "fov", "walker_enu", "quality", "renderer", "use", "captured", "reason"];
function writeManifest(out, rows) {
  const line = (r) => COLUMNS.map((c) => String(r[c] ?? "").replace(/\s+/g, " ")).join("\t");
  fs.writeFileSync(path.join(out, "manifest.tsv"), [COLUMNS.join("\t"), ...rows.map(line)].join("\n") + "\n");
}

// ---- processes -----------------------------------------------------------------------

const jst = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 19).replace("T", " ") + " JST";
const log = (...a) => console.log(`[${jst()}]`, ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const git = (...a) => execFileSync("git", ["-C", ROOT, ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

let work = "", tree = "", stopping = false;
const groups = new Set();
const signal = (pid, name) => { try { process.kill(-pid, name); } catch { /* already gone */ } };
function start(cmd, args, cwd) {
  const child = spawn(cmd, args, { cwd, detached: true, stdio: ["ignore", "inherit", "inherit"] });
  groups.add(child.pid);
  child.on("exit", () => { signal(child.pid, "SIGKILL"); groups.delete(child.pid); });
  return child;
}
const run = (cmd, args, cwd) => new Promise((resolve, reject) => {
  log("run", cmd, args.join(" "));
  start(cmd, args, cwd).on("error", reject).on("exit", (code) => code === 0 ? resolve() : reject(new Error(`${cmd} ${args.join(" ")} exited ${code}`)));
});
async function stopGroups() {
  for (const pid of groups) signal(pid, "SIGTERM");
  for (let i = 0; groups.size && i < 20; i++) await sleep(100);
  for (const pid of groups) signal(pid, "SIGKILL");
}
function removeTree() {
  if (!tree) return;
  try { git("worktree", "remove", "--force", tree); } catch { fs.rmSync(tree, { recursive: true, force: true }); git("worktree", "prune"); }
  tree = "";
}
for (const name of ["SIGTERM", "SIGINT", "SIGHUP"]) process.on(name, async () => {
  if (stopping) return;
  stopping = true;
  log("stopped by", name);
  await stopGroups();
  removeTree();
  if (work) fs.rmSync(work, { recursive: true, force: true });
  process.exit(143); // Playwright kills its browser on exit
});

async function withBrowser(trial, use) {
  const { chromium } = createRequire(path.join(ROOT, "tests/e2e/package.json"))("@playwright/test");
  const browser = await chromium.launch({
    executablePath: process.env.GTEKI_BROWSER || (fs.existsSync(BRAVE) ? BRAVE : undefined),
    args: trial ? ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] : ["--enable-gpu", "--ignore-gpu-blocklist", "--use-angle=metal", "--enable-unsafe-webgpu"],
    handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false,
  });
  try { return await use(browser); } finally { await browser.close(); }
}

// ---- in the page ---------------------------------------------------------------------

function pageHelpers() {
  try { localStorage.setItem("gteki.firstRunDone", "1"); } catch { /* storage is off */ }
  let frames = 0;
  const count = () => { frames++; requestAnimationFrame(count); };
  requestAnimationFrame(count);
  const q = () => window.__gteki, explorer = () => q().scanProbe().explorer;
  window.__capture = {
    renderer(gl = document.createElement("canvas").getContext("webgl2")) {
      const info = gl?.getExtension("WEBGL_debug_renderer_info");
      return gl ? gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) : null;
    },
    loading() {
      const { memory, programs } = explorer().renderer.info;
      return { key: [memory.textures, memory.geometries, programs?.length, document.fonts.status].join("/"), fonts: document.fonts.status, frames };
    },
    hasInspector: () => typeof explorer().inspectorHost === "function",
    place({ node, position, headingDeg, pitch }) {
      q().setCamera({ pitch: pitch ?? 0, yaw: -headingDeg * Math.PI / 180 });
      return position ? explorer().walkFrom(position, headingDeg) : q().setView({ node, headingDeg }).placed;
    },
    hold(banner) {
      q().holdFrames(true);
      q().goldenFrame();
      if (!banner) return;
      const el = document.createElement("div");
      el.textContent = banner;
      el.style.cssText = "position:fixed;z-index:99999;left:0;right:0;top:45%;padding:6px;text-align:center;font:bold 18px sans-serif;color:#fff;background:#c00c";
      document.body.append(el);
    },
    state() {
      const { camera, renderer } = explorer(), e = camera.matrixWorld.elements;
      return {
        position: [e[12], e[13], e[14]], forward: [-e[8], -e[9], -e[10]], fov: camera.fov,
        walker: Object.values(q().avatar()), quality: q().quality(), renderer: this.renderer(renderer.getContext()),
      };
    },
  };
}

/** Until nothing loads, no texture, geometry or shader is added and frames are drawn, all for two seconds. */
async function settle(page, inflight, trial) {
  const end = Date.now() + (trial ? 420_000 : 60_000);
  for (let key = "", since = 0, from = 0; Date.now() < end; await sleep(250)) {
    const s = await page.evaluate(() => window.__capture.loading());
    if (s.key !== key || s.fonts !== "loaded" || inflight.size) { key = s.key; since = Date.now(); from = s.frames; }
    else if (Date.now() - since >= 2000 && s.frames - from >= 3) return;
  }
  throw new Error("the scene did not settle");
}

async function capture(browser, base, view, device, trial, file) {
  const { name: _, quality, ...options } = device;
  const context = await browser.newContext({ ...options, locale: "en-US" });
  try {
    const page = await context.newPage(), inflight = new Set();
    page.setDefaultTimeout(trial ? 300_000 : 60_000);
    page.on("request", (r) => { if (/^https?:/.test(r.url())) inflight.add(r); });
    for (const e of ["requestfinished", "requestfailed"]) page.on(e, (r) => inflight.delete(r));
    await page.addInitScript(pageHelpers);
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
    if (s.quality !== quality) throw new Error(`the quality tier is ${s.quality}, not ${quality}`);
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

const freePort = () => new Promise((resolve, reject) => {
  const server = net.createServer().on("error", reject).listen(0, "127.0.0.1", () => { const { port } = server.address(); server.close(() => resolve(port)); });
});

async function captureCommit(plan, commit, out, trial, frames) {
  log("commit", commit.label, commit.sha);
  tree = path.join(work, "tree"); // never from the list: removeTree deletes it
  git("worktree", "add", "--detach", tree, commit.sha);
  await run("pnpm", ["install", "--frozen-lockfile"], tree);
  await run("pnpm", ["build"], tree);
  const port = await freePort(), base = `http://127.0.0.1:${port}`, web = path.join(tree, "apps/web");
  const server = start(path.join(web, "node_modules/.bin/vite"), ["preview", "--port", String(port), "--strictPort", "--host", "127.0.0.1"], web);
  for (let i = 0; !(await fetch(base).then((r) => r.ok, () => false)); i++) {
    if (server.exitCode !== null || i > 60) throw new Error("vite preview did not answer");
    await sleep(500);
  }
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

async function sheets(plan, rows, out, trial) {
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
    for (const c of plan.commits) {
      try { c.sha = git("rev-parse", "--verify", `${c.ref}^{commit}`); } catch { throw new Error(`commit "${c.ref}" is not in this clone; fetch it first`); }
    }
    out = path.resolve(outDir);
    if (fs.existsSync(out) && fs.readdirSync(out).length) throw new Error(`${out} is not empty; give each run its own directory`);
    const e2e = path.join(ROOT, "tests/e2e");
    if (!fs.existsSync(path.join(e2e, "node_modules"))) await run("pnpm", ["install", "--ignore-workspace", "--frozen-lockfile"], e2e);
    // Before the builds: a run without a GPU should not cost two of them.
    const renderer = await withBrowser(trial, async (browser) => {
      const page = await browser.newPage();
      await page.addInitScript(pageHelpers);
      await page.goto("data:text/html,");
      return page.evaluate(() => window.__capture.renderer());
    });
    log("renderer:", renderer);
    checkRenderer(renderer, trial);
  } catch (e) { console.error(e.message); return 2; }

  fs.mkdirSync(out, { recursive: true });
  work = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "gteki-capture-"));
  const frames = [];
  try {
    for (const commit of plan.commits) {
      try { await captureCommit(plan, commit, out, trial, frames); }
      catch (e) {
        log("FAILED", commit.label, e.stack);
        for (const v of plan.views) for (const d of plan.devices) {
          if (!frames.some((f) => f.view === v.name && f.device === d.name && f.commit === commit.label)) frames.push({ view: v.name, device: d.name, commit: commit.label, reason: e.message.split("\n")[0] });
        }
      } finally {
        if (stopping) await new Promise(() => {}); // the signal handler cleans up and exits
        await stopGroups();
        removeTree();
      }
      writeManifest(out, manifestRows(plan, frames));
    }
    const rows = manifestRows(plan, frames);
    await sheets(plan, rows, out, trial);
    for (const r of rows.filter((r) => r.status === "missing")) log("MISSING", r.view, r.device, r.commit, r.reason);
    log(`${rows.filter((r) => r.file).length} of ${rows.length} frames in ${out}`);
    return exitCode(rows);
  } finally { fs.rmSync(work, { recursive: true, force: true }); }
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
