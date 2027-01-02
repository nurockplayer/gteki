// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
// node tools/qa/walk-clips.mjs OUT PAGES_SHA desktop,phone-low [--side]
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { checkRenderer, log, openPage, parseDevices, withBrowser } from "./commit-run.mjs";

// Label, Three-space start (m), heading (degrees), walk distance (m).
const follow = [
  ["gate", -9, -4, 24, 0, 8], ["platform", -22, -4, 8, 90, 6],
  ["stairs", -9, -0.747, 35.4, 0, 3.4], ["link", 0, -6.88, 7.9, 0, 3],
  ["stairs-up", -9, -1.6, 33.8, 180, 2.4],
];
const flights = [["down", -9, 0, 36.9, 0, 9.3], ["up", -9, -4, 27.6, 180, 9.3]];

// Only substitute the view for the scene draw. W, collision, rig and follow camera keep running.
function sideView() {
  const e = window.__gteki.scanProbe().explorer, camera = e.camera.clone();
  const render = e.renderer.render.bind(e.renderer);
  const height = camera.aspect < 1 ? 1.32 : 0.68;
  camera.fov = Math.atan(height / 2) * 360 / Math.PI;
  camera.updateProjectionMatrix();
  e.renderer.render = (scene, view) => {
    if (scene !== e.scene || view !== e.camera) return render(scene, view);
    const { x, y, z } = e.pos, mid = y + e.avatarRig.root.position.y + 0.16;
    camera.position.set(x + Math.cos(e.yaw), mid + 0.065, z - Math.sin(e.yaw));
    camera.lookAt(x, mid, z);
    render(scene, camera);
  };
}

// Everything but the scene canvas and its ancestors turns transparent; the layout and the input stay as they are.
const sceneOnly = `body *:not(canvas.gteki-canvas):not(:has(canvas.gteki-canvas)) { opacity: 0 !important; transition: none !important; }`;

/** Side view: a scene-only page, on a phone at twice the CSS size (same aspect), as the screencast ignores the DPR. */
async function sideStage(page, { viewport: { width, height } }) {
  const k = width < height ? 2 : 1, view = { width: width * k, height: height * k };
  await page.addStyleTag({ content: sceneOnly });
  await page.setViewportSize(view);
  // That sizes the window with its top bar, which cuts the bottom 81 px off the screencast. Size the contents instead.
  const c = await page.context().newCDPSession(page), { windowId } = await c.send("Browser.getWindowForTarget");
  await c.send("Browser.setContentsSize", { windowId, ...view });
  await c.detach();
  await page.waitForFunction(({ width, height }) => {
    const { renderer } = __gteki.scanProbe().explorer, c = renderer.domElement, r = renderer.getPixelRatio();
    return c.clientWidth === width && c.clientHeight === height &&
      c.width === Math.floor(width * r) && c.height === Math.floor(height * r);
  }, view, { timeout: 8000 });
}

/** Shared by station checks. Set the start once, then measure actual keyboard travel. */
export async function walkClips({ origin, dir, sha, devices, station = "shin-koenji", side = false,
  legs = side ? flights : follow }) {
  const plan = parseDevices(devices);
  const refOf = (name, label) => [name, side && "side", label].filter(Boolean).join("-");
  const files = plan.flatMap(({ name }) => legs.flatMap(([label]) => [".jpg", ".mp4", ".json"].map(ext => refOf(name, label) + ext)));
  // Names carry no build, so a reused directory would lose the earlier clips or mix two builds.
  const checkFree = () => {
    const taken = files.map(file => path.join(dir, file)).filter(file => fs.existsSync(file));
    assert.equal(taken.length, 0, "output already exists: " + taken.join(", "));
  };
  checkFree();
  const version = async () => {
    const r = await fetch(origin + "/version.txt", { cache: "no-store" });
    assert.ok(r.ok, "version unavailable");
    assert.equal((await r.text()).trim(), sha, "wrong build");
  };
  await version();
  fs.mkdirSync(dir, { recursive: true });
  // tachi-run stops a GPU job when the Owner is back and reruns the same command: only a finished run may leave its names.
  const staging = fs.mkdtempSync(path.join(dir, ".walk-clips-"));
  process.on("exit", code => { if (code === 143) fs.rmSync(staging, { recursive: true, force: true }); });
  log("recording in", staging);
  await withBrowser(false, async browser => {
    for (const device of plan) {
      const { name } = device, { page, context } = await openPage(browser, device, false);
      const errs = [];
      page.on("pageerror", e => errs.push(e.message));
      try {
        await page.goto(origin + "/?station=" + station, { waitUntil: "domcontentloaded", timeout: 35000 });
        await page.waitForFunction(() => window.__gteki?.phase() === "ready" &&
          __gteki.scanProbe().explorer.avatarRig?.root.getObjectByName("VIS_cat"), null, { timeout: 55000 });
        // The tier is chosen at load, so the larger side view keeps it; the report below checks that.
        if (side) await sideStage(page, device);
        const report = await page.evaluate(() => [__gteki.quality(), __capture.renderer()]);
        assert.equal(report[0], device.quality);
        checkRenderer(report[1], false);
        if (side) await page.evaluate(sideView);
        const viewport = page.viewportSize();
        const canvas = await page.evaluate(() => {
          const e = __gteki.scanProbe().explorer, { width, height } = e.renderer.domElement;
          // Otherwise the first W ends the opening shot and takes over its heading.
          e.setOpeningShot(null);
          return { width, height };
        });
        const c = await context.newCDPSession(page);
        let frames;
        c.on("Page.screencastFrame", ({ data, sessionId, metadata }) => {
          frames.push([metadata.timestamp, data]);
          c.send("Page.screencastFrameAck", { sessionId }).catch(e => errs.push(e.message));
        });
        for (const [label, x, y, z, h, len] of legs) {
          const pos = await page.evaluate(async ({ x, y, z, h }) => {
            const e = __gteki.scanProbe().explorer;
            if (!e.walkFrom({ x, y: -z, z: y }, h, "platform")) throw Error("start");
            e.bodyYaw = e.yaw = -h * Math.PI / 180;
            for (let i = 0; i < 16; i++) await new Promise(requestAnimationFrame);
            return e.pos.toArray();
          }, { x, y, z, h });
          const ref = path.join(staging, refOf(name, label));
          frames = [];
          await page.screenshot({ path: ref + ".jpg", quality: 90, timeout: 8000 });
          await c.send("Page.startScreencast", { format: "jpeg", quality: 88, maxWidth: 1280, maxHeight: 1688, everyNthFrame: 1 });
          await page.keyboard.down("w");
          let result;
          try {
            result = await page.evaluate(async ({ pos, len }) => {
              const start = performance.now(), e = __gteki.scanProbe().explorer;
              let d = 0, i = 0;
              do {
                await new Promise(requestAnimationFrame);
                i++;
                d = Math.hypot(e.pos.x - pos[0], e.pos.z - pos[2]);
              } while (d < len && performance.now() - start < 11000);
              return { end: e.pos.toArray(), d, i, elapsed: performance.now() - start };
            }, { pos, len });
          } finally {
            await page.keyboard.up("w");
            await c.send("Page.stopScreencast");
          }
          log(sha, name, label, result.d, "m", frames.length, "frames");
          assert.ok(frames.length > 2);
          const t = frames.map(f => f[0]), fps = (t.length - 1) / (t.at(-1) - t[0]);
          execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "image2pipe", "-framerate", fps.toFixed(3),
            "-vcodec", "mjpeg", "-i", "pipe:0", "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2", "-c:v", "libx264",
            "-preset", "veryfast", "-crf", "16", "-pix_fmt", "yuv420p", "-movflags", "+faststart", ref + ".mp4"],
          { input: Buffer.concat(frames.map(f => Buffer.from(f[1], "base64"))), timeout: 20000 });
          const [width, height] = execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries",
            "stream=width,height", "-of", "csv=p=0", ref + ".mp4"], { encoding: "utf8" }).trim().split(",").map(Number);
          const capture = { deviceViewport: device.viewport, viewport, canvas, video: { width, height } };
          fs.writeFileSync(ref + ".json", JSON.stringify({ sha, station, name, side, label, pos, h, len, report, capture, result, t, errs }));
          if (side) assert.deepEqual(capture.video, viewport, label + " video was scaled");
          assert.ok(result.d >= len, label + " stopped short");
        }
        assert.deepEqual(errs, []);
        await c.detach();
      } finally { await context.close(); }
    }
  });
  await version();
  checkFree();
  for (const file of files) fs.renameSync(path.join(staging, file), path.join(dir, file));
  fs.rmdirSync(staging);
}

if (import.meta.main) {
  const [dir, sha, tiers, flag] = process.argv.slice(2);
  assert.ok(flag === undefined || flag === "--side");
  await walkClips({ origin: "https://gteki.pages.dev", dir, sha, devices: tiers.split(","), side: flag === "--side" });
}
