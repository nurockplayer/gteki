// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { DEVICES, jst, openPage, settle, withBrowser } from "./commit-run.mjs";
import { readSign, readRoute } from "./scene-probes.mjs";
import { measureJourney, journeyProblems } from "./scene-journey.mjs";
import { report } from "./scene-quality-report.mjs";

export function signProblems(sign, controls) {
  if (!sign) return ["missing sign"];
  const failures = [];
  if (!sign.inFrame) failures.push("out of frame");
  if (!sign.frontFacing) failures.push("back facing");
  if (sign.occluded !== "none") failures.push("occluded: " + sign.occluded);
  if (sign.coveredByChip) failures.push("covered by label");
  const r = sign.nameRect;
  for (const c of controls) {
    if (r && c.x0 < r.x1 && c.x1 > r.x0 && c.y0 < r.y1 && c.y1 > r.y0) failures.push("covered by " + c.name);
  }
  return failures;
}

export function routeProblems(route, ids, panel) {
  const failures = [];
  if (route.from !== ids[0] || route.to !== ids[1]) failures.push("wrong route");
  if (route.panel !== panel) failures.push("expected " + panel + " search");
  for (const id of ids) {
    const label = route.labels.find(l => l.id === id);
    if (!label) failures.push(id + " missing");
    else {
      if (!label.inFrame) failures.push(id + " out of frame");
      if (label.hits !== 5) failures.push(id + " " + label.hits + "/5 hits");
    }
  }
  return failures;
}

export function exitStatus(rows) {
  if (!rows.length || rows.some(r => r.status === "error")) return 2;
  return rows.some(r => r.status === "fail") ? 1 : 0;
}

const cases = [
  { id: "exit35", title: "池袋 · 中央2改札 → 35 號出口 · 轉彎及抵達", station: "ikebukuro", journey: true },
  { id: "escalator", title: "新宿 · 大江戶線月台 · 梯級同步", station: "shinjuku", journey: true },
  { id: "store", title: "池袋 · 東武百貨 B1 · 入口與室內", station: "ikebukuro", journey: true },
  { id: "shinjuku", title: "新宿 · 大江戶線改札", station: "shinjuku", sign: "gate-lintel:face" },
  { id: "ikebukuro", title: "池袋 · JR 中央2改札", station: "ikebukuro", sign: "sign-c_g2-g_jr_c2__c_g2-r" },
  { id: "20a", title: "池袋 · 中央2改札 → 20a", station: "ikebukuro", ids: ["jr-central-gate-2", "exit-20a"] },
  { id: "return", title: "池袋 · 20a → 中央2改札", station: "ikebukuro", ids: ["exit-20a", "jr-central-gate-2"] },
];

export default { capture, displayRow };
function displayRow(row) {
  return row.captureError ? { ...row, problems: [JSON.stringify(row.captureError), ...row.problems] } : row;
}

function captureMessage(error) {
  return error.message.split("\n")[0].replace(/https?:\/\/\S+/g, "[url]");
}

async function capture(browser, run, out, scene, device) {
  const url = new URL(run.url);
  url.search = new URLSearchParams({ station: scene.station, lang: "ja",
    ...(scene.ids && { from: scene.ids[0], to: scene.ids[1] }) });
  const options = DEVICES[device];
  const { page, context, inflight } = await openPage(browser, { ...options, deviceScaleFactor: 1 }, true);
  const errors = [];
  page.on("pageerror", error => errors.push(error.name));
  page.on("response", r => { if (r.status() >= 400) errors.push("HTTP " + r.status()); });
  let started, phase = null;
  const firstSeen = new Map();
  await page.exposeFunction("__recordPhase", value => {
    phase = value;
    if (!firstSeen.has(value)) firstSeen.set(value, Date.now() - started);
  });
  try {
    for (const state of scene.ids ? ["folded", "open"] : ["entry"]) {
      const id = [scene.id, device, state].join("-");
      const title = scene.title + ({ folded: " · 搜尋收合", open: " · 搜尋展開", entry: "" })[state];
      const row = { id, title, device, ...options.viewport, url: url.href, problems: [] };
      run.rows.push(row);
      let stage = state === "open" ? "tap" : "goto";
      try {
        if (state === "open") {
          await page.locator(".panel-entry").tap({ timeout: 30000 });
        } else {
          started = Date.now();
          const response = await page.goto(url.href);
          if (!response?.ok()) throw new Error("HTTP " + response?.status());
          stage = "ready";
          await page.waitForFunction(() => {
            const phase = window.__gteki?.phase();
            if (phase !== undefined && phase !== window.__lastCapturePhase) {
              window.__lastCapturePhase = phase;
              void window.__recordPhase(phase);
            }
            return phase === "ready";
          }, null, { polling: 250 });
        }
        stage = "settle";
        await settle(page, inflight, true);
        stage = "measure";
        row.quality = await page.evaluate(() => window.__gteki.quality());
        if (row.quality !== options.quality) throw new Error("unexpected quality tier: " + row.quality);
        if (scene.journey) {
          row.data = await measureJourney(page, scene.id);
          row.problems = journeyProblems(scene.id, row.data);
        } else if (scene.sign) {
          row.data = await page.evaluate(readSign, scene.sign);
          if (scene.id === "shinjuku") row.data.opening = await page.evaluate(() => window.__gteki.openingFrame());
          row.problems = signProblems(row.data.sign, row.data.controls);
        } else {
          row.data = await page.evaluate(readRoute, scene.ids);
          row.problems = routeProblems(row.data, scene.ids, state);
        }
        stage = "screenshot";
        await page.screenshot({ path: path.join(out, id + ".jpg"), quality: 90, scale: "css" });
        row.image = id + ".jpg";
        row.status = row.problems.length ? "fail" : "pass";
      } catch (error) {
        row.status = "error";
        const snapshot = stage === "ready"
          ? { phase, firstSeenMs: firstSeen.get(phase) ?? null, openRequests: inflight.size }
          : error.snapshot;
        row.captureError = { stage, message: captureMessage(error), snapshot, errors: errors.slice(0, 3) };
      }
      console.log(row.status, id, ...row.problems, row.captureError ?? "");
      if (row.status === "error") break;
    }
  } finally { await context.close(); }
}

async function main([out, filter, device]) {
  const scenes = cases.filter(c => !filter || filter === "all" || c.id === filter);
  if (!out || !scenes.length || (device && !["desktop", "phone-low"].includes(device)))
    throw new Error("usage: node tools/qa/scene-quality.mjs NEW_DIR [all|shinjuku|ikebukuro|20a|return|exit35|escalator|store] [desktop|phone-low]");
  if (device === "desktop" && scenes.every(c => c.ids || c.journey)) throw new Error("route cases require phone-low");
  const url = process.env.GTEKI_BASE_URL || "https://gteki.pages.dev/";
  fs.mkdirSync(out);
  const run = { time: jst(), url, revision: "unknown", rows: [] };
  try {
    await withBrowser(true, async browser => {
      const versionPage = await browser.newPage();
      await versionPage.setExtraHTTPHeaders({ "Cache-Control": "no-cache" });
      const version = async () => {
        const res = await versionPage.goto(new URL("version.txt", url).href);
        const sha = (await res.text()).trim();
        if (!res.ok() || !/^[a-f0-9]{40}$/.test(sha)) throw new Error("expected a build SHA in version.txt");
        return sha;
      };
      run.revision = await version();
      for (const scene of scenes) {
        for (const profile of device ? [device] : ["phone-low", "desktop"]) {
          if ((!scene.ids && !scene.journey) || profile === "phone-low") await capture(browser, run, out, scene, profile);
        }
      }
      if (await version() !== run.revision) throw new Error("deployment changed during capture, discard this run");
    });
  } catch (error) {
    run.rows.push({ status: "error", title: "執行中斷", problems: [], captureError: { stage: "run", message: captureMessage(error) } });
    console.error(captureMessage(error));
  }
  fs.writeFileSync(path.join(out, "results.json"), JSON.stringify(run, null, 2) + "\n");
  fs.writeFileSync(path.join(out, "index.html"), report({ ...run, rows: run.rows.map(displayRow) }));
  console.log(path.resolve(out, "index.html"));
  process.exitCode = exitStatus(run.rows);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch(error => { console.error(captureMessage(error)); process.exitCode = 2; });
}
