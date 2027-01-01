// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
// Shared by capture-compare.mjs and perf-replay.mjs: the commits of a list, each built in a temporary worktree of its own
// and served one at a time to one browser, and nothing left behind afterwards.
// The browser has no visible window unless a caller passes the headed option, which opens one; only an explicit CLI opt-in asks for it.
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { browserExecutable } from "../browser.ts";

export const ROOT = path.resolve(import.meta.dirname, "../..");
// The explorer picks its tier from touch and the screen size: a 700 px screen without touch keeps the phone viewport on
// the high tier. ego-lite and bundled Chromium report the screen size given here.
export const DEVICES = {
  desktop: { quality: "high", viewport: { width: 1280, height: 800 }, screen: { width: 1280, height: 800 }, deviceScaleFactor: 1 },
  phone: { quality: "high", viewport: { width: 390, height: 844 }, screen: { width: 1280, height: 900 }, deviceScaleFactor: 2 },
  "phone-low": { quality: "low", viewport: { width: 390, height: 844 }, screen: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true },
};
export const TRIAL = "trial: not for judging";

// ---- the list ------------------------------------------------------------------------

export const slug = (text) => text.replace(/[^\w.-]+/g, "-");

/** Names become files and folders, and macOS ignores case in those. */
export function checkNames(names, what) {
  const files = names.map((n) => slug(n).toLowerCase());
  names.forEach((name, i) => {
    if (["", ".", ".."].includes(files[i])) throw new Error(`${what} "${name}": the name cannot be used for a file`);
    if (files.indexOf(files[i]) !== i) throw new Error(`two ${what}s have the same file name: "${names[files.indexOf(files[i])]}" and "${name}"`);
  });
}

/** The list's commits as refs with a label. Throws when there are fewer than `least`. */
export function parseCommits(list, least = 2) {
  const commits = (list.commits ?? []).map((c) => typeof c === "string" ? { ref: c, label: slug(c) } : { ref: c.ref, label: slug(c.label ?? c.ref) });
  if (commits.length < least) throw new Error(`the list needs ${least === 1 ? "one" : "two"} or more commits`);
  checkNames(commits.map((c) => c.label), "commit");
  return commits;
}

export function parseDevices(names) {
  if (!names.length) throw new Error("the list has no devices");
  return names.map((name) => {
    if (!Object.hasOwn(DEVICES, name)) throw new Error(`unknown device "${name}"; known: ${Object.keys(DEVICES).join(", ")}`);
    return { name, ...DEVICES[name] };
  });
}

// ---- what counts ---------------------------------------------------------------------

/** What output from this renderer may be used for. Throws on a software renderer unless it is a trial. */
export function checkRenderer(renderer, trial) {
  if (trial) return TRIAL;
  if (!renderer || /swiftshader|llvmpipe|software/i.test(renderer)) throw new Error(`refused: software renderer (${renderer || "no WebGL"}). Results for judging need the GPU; --trial tries the tool out without one`);
  return "gpu";
}

export const exitCode = (rows) => rows.every((r) => r.status === "ok") ? 0 : 1;

// ---- processes -----------------------------------------------------------------------

export const jst = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 19).replace("T", " ") + " JST";
export const log = (...a) => console.log(`[${jst()}]`, ...a);
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const git = (...a) => execFileSync("git", ["-C", ROOT, ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

let work = "", stopping = false;
const trees = new Set();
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
/** Stops the server, and whatever else was started. */
export async function stopGroups() {
  for (const pid of groups) signal(pid, "SIGTERM");
  for (let i = 0; groups.size && i < 20; i++) await sleep(100);
  for (const pid of groups) signal(pid, "SIGKILL");
}
function removeTrees() {
  for (const tree of trees) {
    try { git("worktree", "remove", "--force", tree); } catch { fs.rmSync(tree, { recursive: true, force: true }); git("worktree", "prune"); }
  }
  trees.clear();
}
for (const name of ["SIGTERM", "SIGINT", "SIGHUP"]) process.on(name, () => {
  if (stopping) return;
  stopping = true;
  log("stopped by", name);
  for (const pid of groups) signal(pid, "SIGKILL");
  // tachi-run kills a stopped GPU job after two seconds, and a worktree can take longer: a process of its own removes them.
  if (work) spawn("sh", ["-c", 'root=$1 work=$2; shift 2; sleep 1; for t; do git -C "$root" worktree remove --force "$t"; done; rm -rf "$work"', "sh", ROOT, work, ...trees], { detached: true, stdio: "ignore" }).unref();
  process.exit(143); // Playwright kills its browser on exit
});

/** One browser for `use`. `headed` opens a visible browser window for natural frame timing; it is off by default, and only an explicit CLI opt-in (perf-replay --headed, or Playwright --headed on tests/e2e/playwright.gpu-fps.config.ts) asks for it. */
export async function withBrowser(trial, use, headed = false) {
  const { chromium } = createRequire(path.join(ROOT, "tests/e2e/package.json"))("@playwright/test");
  const browser = await chromium.launch({
    executablePath: browserExecutable(),
    headless: trial || !headed,
    args: trial ? ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] : ["--enable-gpu", "--ignore-gpu-blocklist", "--use-angle=metal", ...(headed ? [] : ["--enable-unsafe-webgpu"])],
    handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false,
  });
  try { return await use(browser); } finally { await browser.close(); }
}

// ---- in the page ---------------------------------------------------------------------

export function pageHelpers() {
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
export async function settle(page, inflight, trial) {
  const start = Date.now(), limit = trial ? 420_000 : 60_000;
  let snapshot, timer;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => reject(Object.assign(new Error("the scene did not settle"), { snapshot })), limit);
  });
  try {
    let key = "", since = 0, from = 0, resetReason;
    while (Date.now() - start < limit) {
      const s = await Promise.race([page.evaluate(() => window.__capture.loading()), deadline]);
      const now = Date.now();
      if (s.key !== key || s.fonts !== "loaded" || inflight.size) {
        resetReason = s.key !== key ? "key" : s.fonts !== "loaded" ? "fonts" : "requests";
        key = s.key;
        since = now;
        from = s.frames;
      } else if (now - since >= 2000 && s.frames - from >= 3) return;
      snapshot = { key, fonts: s.fonts, framesSinceReset: s.frames - from, openRequests: inflight.size,
        resetReason, resetMs: since - start };
      await Promise.race([sleep(250), deadline]);
    }
    throw Object.assign(new Error("the scene did not settle"), { snapshot });
  } finally { clearTimeout(timer); }
}

/** A page of the device in a new context, so with an empty HTTP cache. `inflight` holds its open requests. */
export async function openPage(browser, device, trial) {
  const { name: _, quality: _tier, ...options } = device;
  const context = await browser.newContext({ ...options, locale: "en-US" });
  const page = await context.newPage(), inflight = new Set();
  page.setDefaultTimeout(trial ? 300_000 : 60_000);
  page.on("request", (r) => { if (/^https?:/.test(r.url())) inflight.add(r); });
  for (const e of ["requestfinished", "requestfailed"]) page.on(e, (r) => inflight.delete(r));
  await page.addInitScript(pageHelpers);
  return { context, page, inflight };
}

// ---- one run of a tool ---------------------------------------------------------------

/** Everything that can be refused before a build: commits, output folder and renderer. Throws; returns the output folder. `headed` opens a visible window for the renderer probe too. */
export async function prepare(plan, outDir, trial, headed = false) {
  for (const c of plan.commits) {
    try { c.sha = git("rev-parse", "--verify", `${c.ref}^{commit}`); } catch { throw new Error(`commit "${c.ref}" is not in this clone; fetch it first`); }
  }
  const out = path.resolve(outDir);
  if (fs.existsSync(out) && fs.readdirSync(out).length) throw new Error(`${out} is not empty; give each run its own directory`);
  const e2e = path.join(ROOT, "tests/e2e");
  if (!fs.existsSync(path.join(e2e, "node_modules"))) await run("pnpm", ["install", "--ignore-workspace", "--frozen-lockfile"], e2e);
  // Before the builds: a run without a GPU should not cost two of them.
  const renderer = await withBrowser(trial, async (browser) => {
    const page = await browser.newPage();
    await page.addInitScript(pageHelpers);
    await page.goto("data:text/html,");
    return page.evaluate(() => window.__capture.renderer());
  }, headed);
  log("renderer:", renderer);
  checkRenderer(renderer, trial);
  fs.mkdirSync(out, { recursive: true });
  return out;
}

/** Runs `use` with a scratch folder. Servers, worktrees and the folder are gone afterwards, also after a failure. */
export async function withWork(use) {
  work = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "gteki-capture-"));
  try { return await use(work); } finally {
    await release();
    fs.rmSync(work, { recursive: true, force: true });
  }
}

/** After a signal nothing new may start: the signal handler has cleaned up and the process is about to exit. */
const halted = async () => { if (stopping) await new Promise(() => {}); };

/** Stops the server and removes the worktrees built so far. */
export async function release() {
  await halted();
  await stopGroups();
  removeTrees();
}

const freePort = () => new Promise((resolve, reject) => {
  const server = net.createServer().on("error", reject).listen(0, "127.0.0.1", () => { const { port } = server.address(); server.close(() => resolve(port)); });
});

/** The commit's worktree, built. */
export async function build(commit) {
  await halted();
  log("commit", commit.label, commit.sha);
  const tree = path.join(work, `tree-${trees.size}`); // never from the list: removeTrees deletes it
  trees.add(tree);
  git("worktree", "add", "--detach", tree, commit.sha);
  await run("pnpm", ["install", "--frozen-lockfile"], tree);
  await run("pnpm", ["build"], tree);
  return tree;
}

/** Serves a built worktree and returns its address. stopGroups() ends it. */
export async function serve(tree) {
  await halted();
  const port = await freePort(), base = `http://127.0.0.1:${port}`, web = path.join(tree, "apps/web");
  const server = start(path.join(web, "node_modules/.bin/vite"), ["preview", "--port", String(port), "--strictPort", "--host", "127.0.0.1"], web);
  for (let i = 0; !(await fetch(base).then((r) => r.ok, () => false)); i++) {
    if (server.exitCode !== null || i > 60) throw new Error("vite preview did not answer");
    await sleep(500);
  }
  return base;
}
