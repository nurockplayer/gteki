// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
// The same walks and the same station changes on one or more commits, timed as a player gets them.
// How to use it and what the numbers mean: docs/qa/perf-replay.md.
// usage: node tools/qa/perf-replay.mjs <list.json> <out dir> [--trial] [--headed]
// --headed opens a visible browser window; the default is headless, with no window.
// exit: 0 every scenario ran on every commit, 1 something is missing, 2 refused before any work.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build, checkRenderer, exitCode, jst, log, openPage, parseCommits, parseDevices, prepare, release, serve, settle, sleep, stopGroups, TRIAL, withBrowser, withWork } from "./commit-run.mjs";

export { checkRenderer, exitCode, parts, recorder };

const SCENARIOS = { movement, "movement-ikebukuro": movementIkebukuro, "station-menu": (run) => stations(run, "menu"), "station-link": (run) => stations(run, "link") };
/** A trial only shows that every step works, and a software frame takes seconds: a few steps, few pixels, the low tier. */
const FULL = { standMs: 5000, walkM: 10, stopMs: 3000, guideM: 60, stepMs: 60_000, loadMs: 120_000 };
const SHORT = { standMs: 3000, walkM: 0.3, stopMs: 2000, guideM: 0.5, stepMs: 150_000, loadMs: 240_000 };
const TRIAL_DEVICE = { deviceScaleFactor: 0.25, screen: { width: 690, height: 690 }, quality: "low" };
/** As in tests/e2e/specs/32-gpu-fps.spec.ts: a phone's processor is about four times slower than the Mac's. */
const CPU_THROTTLE = { "phone-low": 4 };
const UNAVAILABLE = "unavailable";

// ---- the list ------------------------------------------------------------------------

export function parseList(list) {
  const commits = parseCommits(list, 1), devices = parseDevices(list.devices ?? ["desktop"]);
  const scenarios = list.scenarios ?? Object.keys(SCENARIOS), repeats = list.repeats ?? 5;
  for (const s of scenarios) if (!Object.hasOwn(SCENARIOS, s)) throw new Error(`unknown scenario "${s}"; known: ${Object.keys(SCENARIOS).join(", ")}`);
  if (!scenarios.length) throw new Error("the list has no scenarios");
  if (!Number.isInteger(repeats) || repeats < 1) throw new Error(`repeats must be a whole number from 1, not ${JSON.stringify(repeats)}`);
  return { commits, devices, scenarios, repeats };
}

// ---- numbers -------------------------------------------------------------------------

const round = (n, step = 0.1) => Math.round(n / step) / Math.round(1 / step);
const middle = (sorted) => (sorted[(sorted.length - 1) >> 1] + sorted[sorted.length >> 1]) / 2;
const ascending = (values) => [...values].sort((a, b) => a - b);

/** Metrics of one part of a run. `times` are the moments a frame began, in ms; null is a value the browser did not give. */
function metricsOf({ times, calls, triangles, longTasks, heapBytes }) {
  const gaps = ascending(times.slice(1).map((t, i) => t - times[i])), at = (p) => gaps.length ? round(gaps[Math.ceil(gaps.length * p) - 1]) : null;
  const typical = (values) => { const v = ascending(values.filter(Number.isFinite)); return v.length ? middle(v) : null; };
  return {
    p50: at(0.5), p95: at(0.95), p99: at(0.99), max: at(1), over50: gaps.length ? gaps.filter((g) => g > 50).length : null,
    longTasks: longTasks?.length ?? null, longTaskMs: longTasks ? Math.round(longTasks.reduce((sum, [, ms]) => sum + ms, 0)) : null,
    drawCalls: typical(calls), triangles: typical(triangles), heapMB: heapBytes === null ? null : round(heapBytes / 1e6),
  };
}

/** One row for every scenario, device and commit of the list. A row with a missing repeat is missing: it cannot be compared. */
export function resultRows(plan, runs) {
  return plan.scenarios.flatMap((scenario) => plan.devices.flatMap((device) => plan.commits.map((commit) => {
    const mine = runs.filter((r) => r.scenario === scenario && r.device === device.name && r.commit === commit.label);
    const failed = mine.find((r) => r.reason), good = mine.filter((r) => !r.reason);
    const row = { status: "ok", scenario, device: device.name, commit: commit.label, sha: commit.sha ?? "", reason: "", segments: {} };
    if (good.length < plan.repeats) return { ...row, status: "missing", reason: failed ? `run ${failed.repeat}: ${failed.reason}` : `${good.length} of ${plan.repeats} runs` };
    for (const { name } of good[0].segments) {
      const parts = good.map((r) => r.segments.find((s) => s.name === name).metrics);
      row.segments[name] = Object.fromEntries(Object.keys(parts[0]).map((key) => {
        const v = parts.map((m) => m[key] ?? null);
        if (v.includes(null)) return [key, UNAVAILABLE];
        const sorted = ascending(v);
        return [key, { mid: round(middle(sorted)), min: sorted[0], max: sorted.at(-1), runs: v.length }];
      }));
    }
    return row;
  })));
}

/** What `other` is against `base`. Every metric here is better when it is lower. */
export function compare(base, other) {
  if (base === UNAVAILABLE || other === UNAVAILABLE) return UNAVAILABLE;
  if (Math.min(base.runs, other.runs) < 3) return "too few runs";
  const change = other.mid - base.mid;
  // The spread, and never less than 1 %: 16.7 ms against 16.6 ms is the clock, not the game.
  if (Math.abs(change) <= Math.max(base.max - base.min, other.max - other.min, Math.abs(base.mid) * 0.01)) return "no clear difference";
  return change < 0 ? "better" : "worse";
}

const NAMES = {
  canMoveMs: "until the visitor can move, ms", freezeMs: "longest freeze, ms", p50: "frame p50, ms", p95: "frame p95, ms", p99: "frame p99, ms", max: "frame max, ms",
  over50: "frames over 50 ms", longTasks: "long tasks", longTaskMs: "long tasks, ms in all", drawCalls: "draw calls", triangles: "triangles", heapMB: "JS heap, MB",
};
const nameOf = (key) => NAMES[key] ?? key.replace(/^app\./, "app phase ") + ", ms";
const show = (m) => m === UNAVAILABLE ? m : `${m.mid} (${m.min}–${m.max})`;

/** The first commit of the list against each other one, as Markdown. One commit alone: its numbers without a verdict. */
export function comparison(plan, rows, info) {
  const text = [
    `# Performance replay${info.trial ? ` (${TRIAL})` : ""}`, "",
    `${info.finished}. ${info.browser}, ${info.renderer}. ${plan.repeats} run(s) each, on ${info.machine}.`,
    `Middle value (lowest–highest). Lower is better everywhere.${plan.commits.length > 1 ? " A change inside the spread reads as no clear difference." : ""}`,
  ];
  const [base, ...others] = plan.commits;
  for (const scenario of plan.scenarios) for (const device of plan.devices) {
    const of = (commit) => rows.find((r) => r.scenario === scenario && r.device === device.name && r.commit === commit.label), first = of(base);
    text.push("", `## ${scenario}, ${device.name}`, "");
    const missing = plan.commits.map(of).filter((r) => r.status === "missing");
    for (const r of missing) text.push(`- **MISSING** ${r.commit}: ${r.reason}`);
    const shown = plan.commits.map(of).find((r) => r.status === "ok");
    if (!shown) continue;
    if (missing.length) text.push("");
    for (const [name, metrics] of Object.entries(shown.segments)) {
      const cells = (row, key) => row.status === "missing" ? "missing" : show(row.segments[name]?.[key] ?? UNAVAILABLE);
      const verdict = (row, key) => first.status === "missing" || row.status === "missing" ? "missing" : compare(first.segments[name][key], row.segments[name]?.[key] ?? UNAVAILABLE);
      text.push(`### ${name}`, "", `| | ${[base.label, ...others.flatMap((c) => [c.label, `against ${base.label}`])].join(" | ")} |`, `|---|---:|${"---:|---|".repeat(others.length)}`);
      for (const key of Object.keys(metrics)) text.push(`| ${nameOf(key)} | ${[cells(first, key), ...others.flatMap((c) => [cells(of(c), key), verdict(of(c), key)])].join(" | ")} |`);
      text.push("");
    }
  }
  return text.join("\n").trimEnd() + "\n";
}

// ---- in the page ---------------------------------------------------------------------

/**
 * Watches the frames the game draws by itself: it notes the time, the draw counters and the walker, and starts nothing.
 * Times are on one clock across page loads (timeOrigin + performance time).
 */
function recorder() {
  if (!location.protocol.startsWith("http")) return;
  const query = new URLSearchParams(location.search);
  if (!query.has("qaTimeBand")) { // the header's links drop it, and the light would follow the time of day
    query.set("qaTimeBand", "morning");
    history.replaceState(history.state, "", `?${query}${location.hash}`);
  }
  const WIDTH = 5, rows = new Float64Array(100_000 * WIDTH), tasks = [], phases = [], origin = performance.timeOrigin;
  let used = 0, info = null, hidden = false, climb = null;
  const frame = (t) => {
    const g = window.__gteki;
    if (g && !info) {
      info = g.scanProbe?.().explorer?.renderer?.info ?? {};
      info.autoReset = false; // count all passes of a frame, not only the last one
    }
    const at = g?.avatar?.(), phase = g?.phase?.();
    rows.set([origin + t, info?.render?.calls ?? NaN, info?.render?.triangles ?? NaN, at?.x ?? NaN, at?.y ?? NaN], used * WIDTH);
    used++;
    info?.reset?.();
    if (phase && phase !== phases.at(-1)?.[0]) phases.push([phase, origin + t]);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  document.addEventListener("visibilitychange", () => { hidden ||= document.hidden; });
  const timed = PerformanceObserver.supportedEntryTypes?.includes("longtask");
  const observer = timed && new PerformanceObserver((list) => { for (const e of list.getEntries()) tasks.push([origin + e.startTime, e.duration]); });
  if (timed) observer.observe({ type: "longtask", buffered: true });
  // The moment the visitor chose a station; it outlives the page load that a header link causes.
  const chose = (e) => { if (e.target.closest?.(".station-select, .station-switch-link")) sessionStorage.setItem("perf-replay.chosen", String(origin + e.timeStamp)); };
  document.addEventListener("change", chose, true);
  document.addEventListener("click", chose, true);
  window.__replay = {
    now: () => origin + performance.now(),
    /** When the frame on the screen began. */
    frame: () => rows[(used - 1) * WIDTH],
    chosen: () => Number(sessionStorage.getItem("perf-replay.chosen")),
    walker: () => { const { x, y } = window.__gteki.avatar(); return [x, y]; },
    walked: ([x, y], metres) => { const at = window.__gteki.avatar(); return Math.hypot(at.x - x, at.y - y) >= metres; },
    /** The first frame that begins after one with the walker away from where it stood was drawn; null before that. */
    movedAt([x, y], from) {
      for (let i = 0; i < used; i++) if (rows[i * WIDTH] > from && Math.hypot(rows[i * WIDTH + 3] - x, rows[i * WIDTH + 4] - y) > 0.05) return rows[i * WIDTH];
      return null;
    },
    drawn(from) { let n = 0; for (let i = used - 1; i >= 0 && rows[i * WIDTH] > from; i--) n++; return n; },
    cut(from, to) {
      if (hidden) throw new Error("the page was hidden, so its frames are not natural");
      const inside = (t) => t > from && t <= to, frames = [];
      for (let i = 0; i < used; i++) if (inside(rows[i * WIDTH])) frames.push(Array.from(rows.subarray(i * WIDTH, (i + 1) * WIDTH)));
      return { frames, longTasks: timed ? tasks.filter(([t]) => inside(t)) : null, phases: phases.filter(([, t]) => inside(t)) };
    },
    /** The path the guide follows, or null when it follows none. Ikebukuro's walk to Exit 35 is not in `__gteki.route()`. */
    guide() {
      const g = window.__gteki.scanProbe().explorer.guide;
      if (!g) return null;
      const speed = window.__gteki.guideControls().speed, last = g.steps.at(-1), first = g.steps.indexOf(last);
      if (!climb) {
        // The last step includes a level approach. Watch the live guide from the foot of its climb.
        const foot = Math.min(...g.pts.slice(first).map((p) => p.y));
        const footAt = g.cum[g.pts.findLastIndex((p, i) => i >= first && p.y < foot + 0.05)];
        // The init-script recorder can run before the game. Register this observer once the guide
        // is running so it reads the updated position, with the same frame timestamp as the recorder.
        climb = { from: null };
        let previous = rows[(used - 1) * WIDTH];
        const afterGame = (t) => {
          if (g.s >= footAt) { climb.from = previous; return; }
          previous = origin + t;
          requestAnimationFrame(afterGame);
        };
        requestAnimationFrame(afterGame);
      }
      let seconds = 0;
      for (let i = 1; i < g.cum.length; i++) {
        const middle = (g.cum[i - 1] + g.cum[i]) / 2;
        seconds += (g.cum[i] - g.cum[i - 1]) / Math.min(speed, ...g.spans.filter((s) => s.fromS <= middle && middle < s.toS).map((s) => s.maxMps));
      }
      return {
        at: g.s, metres: g.cum.at(-1), seconds, nodes: g.routeNodes.join(" "),
        climbFrom: climb.from,
      };
    },
    /** A point of the bare 3D view at this fraction of the width. */
    bare(fraction) {
      for (const height of [0.45, 0.35, 0.55, 0.25, 0.65]) {
        const x = innerWidth * fraction, y = innerHeight * height;
        if (document.elementFromPoint(x, y)?.matches(".gteki-canvas, .gteki-labels")) return { x, y };
      }
      throw new Error("something covers the 3D view where the visitor would touch it");
    },
    environment() {
      const e = window.__gteki.scanProbe().explorer, gl = e.renderer.getContext();
      return {
        renderer: window.__capture.renderer(gl), quality: window.__gteki.quality(), viewport: [innerWidth, innerHeight], deviceScaleFactor: devicePixelRatio,
        drawingBuffer: [gl.drawingBufferWidth, gl.drawingBufferHeight], touch: matchMedia("(pointer: coarse)").matches,
      };
    },
  };
}

// ---- the visitor's hands -------------------------------------------------------------

/** Keys and mouse on a desktop, fingers on a touch screen: the browser gets real input events. */
function hands(page, cdp, touch) {
  const bare = (fraction) => page.evaluate((f) => window.__replay.bare(f), fraction);
  const finger = (type, ...points) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points });
  let stick;
  return {
    async walk(on) {
      if (!touch) return page.keyboard[on ? "down" : "up"]("KeyW");
      if (!on) return finger("touchEnd");
      stick = await bare(0.2);
      await finger("touchStart", stick);
      await finger("touchMove", { x: stick.x, y: stick.y - 44 }); // 48 px is the full stick, and running
    },
    /** A clicked button keeps the focus and takes the walk keys, so a visitor with a keyboard has to click the 3D view first. */
    async leaveButton() {
      if (touch) return;
      const { x, y } = await bare(0.75);
      await page.mouse.click(x, y);
    },
    /** Four sweeps of a second each, about 45 degrees a sweep. */
    async turn() {
      const from = await bare(0.75);
      for (let sweep = 0; sweep < 4; sweep++) {
        if (touch) await finger("touchStart", from); else { await page.mouse.move(from.x, from.y); await page.mouse.down(); }
        const moves = []; // sent on time, whether or not the page keeps up: a slow commit must not get a longer turn
        for (let i = 1; i <= 30; i++) {
          const x = from.x - i * 6.2;
          moves.push(touch ? finger("touchMove", { x, y: from.y }) : page.mouse.move(x, from.y));
          await sleep(33);
        }
        await Promise.all(moves);
        if (touch) await finger("touchEnd"); else await page.mouse.up();
      }
    },
  };
}

// ---- scenarios -----------------------------------------------------------------------

const rounded = ({ frames, ...rest }, from) => ({ ...rest, frames: frames.map(([t, calls, triangles, x, y]) => [round(t - from), calls, triangles, round(x, 0.01), round(y, 0.01)]) });

/** The frames of one part of the run. `chosen`: the wait for the first frame counts too. `joined`: `from` is a frame, the last one of the part before. */
async function segment(run, name, from, to, heapBytes, chosen = false, joined = false) {
  const cut = await run.page.evaluate(([a, b]) => window.__replay.cut(a, b), [from, to]);
  const times = cut.frames.map((f) => f[0]);
  if (times.length < 2) throw new Error(`${name}: the browser drew no frames`);
  // Most frames of a station change show a loading page, so its draw counters are those of the frame the visitor moves in.
  const drawn = chosen ? cut.frames.slice(-1) : cut.frames;
  const metrics = metricsOf({ times: chosen || joined ? [from, ...times] : times, calls: drawn.map((f) => f[1]), triangles: drawn.map((f) => f[2]), longTasks: cut.longTasks, heapBytes });
  return { name, ms: round(to - from), metrics, raw: rounded(cut, from) };
}

const now = (run) => run.page.evaluate(() => window.__replay.now());
const walker = (run) => run.page.evaluate(() => window.__replay.walker());
const heap = (run) => run.cdp.send("Runtime.getHeapUsage").then((h) => h.usedSize, () => null);
const until = (run, what, check, arg, timeout = run.size.stepMs) => run.page.waitForFunction(check, arg, { timeout, polling: 50 }).catch((e) => { throw new Error(e.name === "TimeoutError" ? `${what}: not within ${round(timeout / 1000)} s` : e.message); });
const walked = (run, from, metres) => until(run, `the walker gets ${metres} m away`, ([p, m]) => window.__replay.walked(p, m), [from, metres]).catch(async (e) => {
  const at = await walker(run);
  throw new Error(`${e.message}; it got ${Math.hypot(at[0] - from[0], at[1] - from[1]).toFixed(2)} m`);
});
const landing = (run, key) => until(run, `the ${key} landing opens`, (k) => {
  const card = document.querySelector(`.cold-open[data-station="${k}"]`);
  return card && !card.hidden && window.__gteki?.phase?.() === "ready";
}, key, run.size.loadMs);

/** Opens a station's landing and waits until nothing loads any more, so that every run starts from the same place and state. */
async function openStation(run, key) {
  await run.page.goto(`${run.base}/?station=${key}&lang=en&qaTimeBand=morning`);
  await landing(run, key);
  await settle(run.page, run.inflight, run.trial);
}

/**
 * The parts of a walk: each lasts until the next one begins. `joined`: a part begins at the last frame of the one before,
 * so a freeze across the two counts in the later one. Without it that one gap is in neither, as in all Shinjuku results.
 */
function parts(run, joined = false) {
  const marks = [];
  return {
    async begin(name, from) {
      // A frame time needs two frames; only a very slow part has fewer by now.
      if (marks.length) await until(run, `three frames of "${marks.at(-1).name}"`, (from) => window.__replay.drawn(from) >= 3, marks.at(-1).from);
      marks.push({ name, from: from ?? (joined ? await run.page.evaluate(() => window.__replay.frame()) : await now(run)), heapBytes: await heap(run) });
    },
    async segments() {
      const segments = [];
      for (const [i, { name, from }] of marks.slice(0, -1).entries()) segments.push(await segment(run, name, from, marks[i + 1].from, marks[i + 1].heapBytes, false, joined));
      return segments;
    },
  };
}

/** Stand, walk by hand, turn, stop. Returns where the walk by hand began and ended. */
async function byHand(run, part) {
  const { hand, size } = run, start = await walker(run);
  await part.begin("stand");
  await sleep(size.standMs);
  await part.begin("walk by hand");
  await hand.walk(true);
  try { await walked(run, start, size.walkM); } finally { await hand.walk(false); }
  const end = await walker(run);
  await part.begin("turn");
  await hand.turn();
  await part.begin("stop");
  await sleep(size.stopMs);
  return { start, end };
}

async function movement(run) {
  const { page, size } = run, part = parts(run);
  await openStation(run, "shinjuku");
  const route = await page.evaluate(() => { const r = window.__gteki.route(); return r?.ok ? r.steps.map((s) => s.edgeId).join(" ") : null; });
  if (!route) throw new Error("the landing has no route to guide");
  const way = await byHand(run, part);
  await part.begin("guided walk");
  await page.locator(".cold-open .primary").click();
  await until(run, `the guide gets ${size.guideM} m along the route`, (m) => window.__gteki.mode() === "guide" && window.__gteki.guideControls().distanceM >= m, size.guideM, size.stepMs * 2);
  await part.begin("end");
  return { segments: await part.segments(), path: { ...way, route } };
}

/** The guide's clock gains at most 0.05 s a frame (Explorer.frame): below 20 frames a second it falls behind. This leaves room for 5. */
const GUIDE_SLACK = 4;

/** JR Central 2 Gate to Exit 35. The first step by hand replaces the landing with the card of this walk, whose button then starts the guide. */
async function movementIkebukuro(run) {
  const { page, size, trial } = run, part = parts(run, true);
  await openStation(run, "ikebukuro");
  const way = await byHand(run, part);
  await part.begin(trial ? "guided walk, first steps only" : "guided walk, B1 passage");
  await page.locator(".exit35-action").click();
  await until(run, "the guide starts", () => window.__gteki.mode() === "guide" && window.__replay.guide() !== null);
  const guide = () => page.evaluate(() => window.__replay.guide());
  const { metres, seconds, nodes } = await guide();
  if (nodes.split(" ").at(-1) !== "x35") throw new Error(`the guide does not lead to Exit 35 but along ${nodes}`);
  const deadline = Date.now() + seconds * 1000 * GUIDE_SLACK, left = () => Math.max(1, deadline - Date.now());
  const reach = async (what, check, arg, ms) => {
    try { await until(run, what, check, arg, ms); } catch (e) {
      const g = await guide();
      throw new Error(`Exit 35 not reached: ${e.message}; ${g ? `the guide got ${round(g.at)} of ${round(metres)} m` : "the guide stopped"}, the walker is at ${(await walker(run)).map((v) => round(v)).join(", ")}`);
    }
  };
  const along = (m) => window.__replay.guide()?.at >= m;
  if (trial) await reach(`the guide gets ${size.guideM} m along the route`, along, size.guideM, size.stepMs * 2);
  else {
    await reach("the guide gets to the stairs", () => window.__replay.guide()?.climbFrom != null, null, left());
    await part.begin("guided walk, stairs to the street", (await guide()).climbFrom);
    // The card offers the next destination only while the walker stands at the end of its path.
    await reach("the walk arrives", () => document.querySelector(".exit35-more")?.hidden === false, null, left());
    const arrived = await now(run);
    await until(run, "three frames at Exit 35", (from) => window.__replay.drawn(from) >= 3, arrived);
  }
  await part.begin("end");
  return { segments: await part.segments(), path: { ...way, route: nodes, ...(!trial && { arrived: await walker(run) }), guideM: round(metres), guideS: round(seconds) } };
}

const LABEL = { shinjuku: "Shinjuku", ikebukuro: "Ikebukuro" };

/** Chooses a station with the visitor's own control, and holds the walk key as soon as that station lets a visitor walk. */
async function changeStation(run, control, key, visit) {
  const { page, hand, size } = run;
  if (control === "link") {
    await page.locator(`.station-switch-link[data-station="${key}"]`).click();
    await landing(run, key);
  } else {
    await page.locator(".top-more > summary").click();
    await page.locator(".station-select").selectOption(key);
    // This control ends in the overview. The shortest way to walk from there: a start, a destination, Walk freely.
    await page.locator(".chips .chip").first().click({ timeout: size.loadMs });
    await page.locator("#gteki-to").click();
    await page.locator(".field-to .results button.result").first().click();
    await page.locator(".card.route .actions button").nth(1).click();
    await until(run, "Walk freely starts a walk", () => window.__gteki.mode() === "walk");
    await hand.leaveButton();
  }
  const stood = await walker(run), pressed = await now(run);
  await hand.walk(true);
  try { await until(run, "the walker moves", ([p, t]) => window.__replay.movedAt(p, t) !== null, [stood, pressed]); } finally { await hand.walk(false); }
  const { chosen, moved, app } = await page.evaluate(([p, t]) => ({
    chosen: window.__replay.chosen(), moved: window.__replay.movedAt(p, t), app: window.__gteki.sceneInfo().loadTimings ?? {},
  }), [stood, pressed]);
  const part = await segment(run, `to ${LABEL[key]}, ${visit} visit`, chosen, moved, await heap(run), true);
  const phases = Object.entries(app).filter(([name]) => name !== "startAt").map(([name, ms]) => [`app.${name}`, ms]);
  part.metrics = { canMoveMs: Math.round(moved - chosen), freezeMs: part.metrics.max, ...part.metrics, ...Object.fromEntries(phases.length ? phases : [["app.total", null]]) };
  part.stood = stood;
  await settle(page, run.inflight, run.trial);
  return part;
}

/** There and back twice. Shinjuku was open before the first change, so only the first Ikebukuro is new to the page. */
async function stations(run, control) {
  await openStation(run, "shinjuku");
  const segments = [];
  for (const visit of ["first", "repeat"]) for (const key of ["ikebukuro", "shinjuku"]) segments.push(await changeStation(run, control, key, visit));
  return { segments, path: { stood: segments.map((s) => s.stood) } };
}

// ---- one run -------------------------------------------------------------------------

/** Why a run did not take the way of the first good run of its scenario and device, or null when it did. */
function wayDifference(first, path) {
  const apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  if (first.route !== path.route) return "the guided route is another one";
  if (first.start && apart(first.start, path.start) > 0.05) return `the walk starts ${apart(first.start, path.start).toFixed(2)} m away`;
  if (first.end && apart(first.end, path.end) > 1) return `the walk by hand ends ${apart(first.end, path.end).toFixed(2)} m away`;
  const i = (first.stood ?? []).findIndex((p, n) => apart(p, path.stood[n]) > 0.05);
  return i < 0 ? null : `station change ${i + 1} ends ${apart(first.stood[i], path.stood[i]).toFixed(2)} m away`;
}

/** A new browser for every run, so no run finds the caches of another one. */
const replay = (base, scenario, listed, trial, headed) => withBrowser(trial, async (browser) => {
  const device = { ...listed, deviceScaleFactor: 2, ...(trial && TRIAL_DEVICE) };
  const { context, page, inflight } = await openPage(browser, device, trial);
  await page.addInitScript(recorder);
  const cdp = await context.newCDPSession(page), cpuThrottle = CPU_THROTTLE[device.name] ?? 1, load = os.loadavg()[0];
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: cpuThrottle });
  const run = { base, page, inflight, cdp, trial, size: trial ? SHORT : FULL, hand: hands(page, cdp, device.hasTouch) };
  const { segments, path: way } = await SCENARIOS[scenario](run);
  const environment = { browser: `${browser.browserType().name()} ${browser.version()}`, ...await page.evaluate(() => window.__replay.environment()), cpuThrottle, loadAverage: round(load) };
  const use = checkRenderer(environment.renderer, trial);
  if (environment.quality !== device.quality) throw new Error(`the quality tier is ${environment.quality}, not ${device.quality}`);
  return { use, environment, way, segments };
}, headed);

// ---- main ----------------------------------------------------------------------------

async function main(args) {
  const trial = args.includes("--trial"), headed = args.includes("--headed"), [listFile, outDir] = args.filter((a) => a !== "--trial" && a !== "--headed");
  let plan, out;
  try {
    if (!listFile || !outDir) throw new Error("usage: node tools/qa/perf-replay.mjs <list.json> <out dir> [--trial] [--headed]");
    plan = parseList(JSON.parse(fs.readFileSync(listFile, "utf8")));
    out = await prepare(plan, outDir, trial, headed);
  } catch (e) { console.error(e.message); return 2; }

  const runs = [], started = jst(), cache = "a new browser for every run: HTTP and shader caches of the browser are empty when the first station opens; a repeat visit finds what the first one left";
  const save = () => {
    const rows = resultRows(plan, runs), seen = runs.find((r) => r.environment)?.environment;
    const info = { use: trial ? TRIAL : "gpu", trial, started, finished: jst(), machine: `${os.cpus()[0]?.model ?? "unknown"}, ${os.platform()} ${os.release()}`, browser: seen?.browser ?? UNAVAILABLE, renderer: seen?.renderer ?? UNAVAILABLE, cache, repeats: plan.repeats };
    const environments = Object.fromEntries(plan.devices.map((d) => [d.name, runs.find((r) => r.device === d.name && r.environment)?.environment ?? UNAVAILABLE]));
    const [base, ...others] = plan.commits;
    const against = (row) => {
      const first = rows.find((r) => r.scenario === row.scenario && r.device === row.device && r.commit === base.label);
      if (first.status === "missing" || row.status === "missing") return "missing";
      return Object.fromEntries(Object.entries(row.segments).map(([name, m]) => [name, Object.fromEntries(Object.keys(m).map((key) => [key, compare(first.segments[name]?.[key] ?? UNAVAILABLE, m[key])]))]));
    };
    const result = { ...info, commits: plan.commits, devices: environments, rows: rows.map((r) => others.some((c) => c.label === r.commit) ? { ...r, [`against ${base.label}`]: against(r) } : r) };
    fs.writeFileSync(path.join(out, "result.json"), JSON.stringify(result, null, 1) + "\n");
    fs.writeFileSync(path.join(out, "comparison.md"), comparison(plan, rows, info));
    return rows;
  };

  return withWork(async () => {
    fs.mkdirSync(path.join(out, "runs"));
    const trees = new Map();
    for (const commit of plan.commits) {
      try { trees.set(commit, await build(commit)); }
      catch (e) {
        log("FAILED", commit.label, e.stack);
        for (const scenario of plan.scenarios) for (const device of plan.devices) runs.push({ scenario, device: device.name, commit: commit.label, repeat: 1, reason: e.message.split("\n")[0] });
      }
    }
    for (let repeat = 1; repeat <= plan.repeats; repeat++) for (const device of plan.devices) for (const scenario of plan.scenarios) {
      for (const commit of repeat % 2 ? plan.commits : plan.commits.toReversed()) {
        const same = (r) => r.scenario === scenario && r.device === device.name, row = { scenario, device: device.name, commit: commit.label, sha: commit.sha, repeat, started: jst() };
        if (runs.some((r) => same(r) && r.commit === commit.label && r.reason)) continue; // already missing
        const name = `${scenario}--${device.name}--${commit.label}--${repeat}`;
        try {
          const result = await replay(await serve(trees.get(commit)), scenario, device, trial, headed);
          const first = runs.find((r) => same(r) && r.way), off = first && wayDifference(first.way, result.way);
          if (off) throw new Error(`not the way of ${first.commit}: ${off}`);
          fs.writeFileSync(path.join(out, "runs", `${name}.json`), JSON.stringify({ ...row, ...result, frameColumns: ["ms", "drawCalls", "triangles", "east", "north"] }) + "\n");
          runs.push({ ...row, ...result, segments: result.segments.map(({ name: part, metrics }) => ({ name: part, metrics })) });
          log("run", name);
        } catch (e) {
          runs.push({ ...row, reason: e.message.split("\n")[0] });
          log("MISSING", name, e.message);
        }
        await stopGroups();
        save();
      }
    }
    await release();
    const rows = save();
    for (const r of rows.filter((r) => r.status === "missing")) log("MISSING", r.scenario, r.device, r.commit, r.reason);
    log(`${rows.filter((r) => r.status === "ok").length} of ${rows.length} rows in ${out}`);
    return exitCode(rows);
  });
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
