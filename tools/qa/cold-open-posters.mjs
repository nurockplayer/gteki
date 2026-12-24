// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, readFileSync, statSync, writeFileSync, copyFileSync } from "node:fs";
import { resolve } from "node:path";

// Usage: node tools/qa/cold-open-posters.mjs [out] [--evidence-only] [--built]
// --built serves the existing apps/web/dist instead of running `pnpm build` (build it first through tachi-run).
const args = process.argv.slice(2);
const out = resolve(args.find((arg) => !arg.startsWith("--")) ?? "/private/tmp/gteki-1772");
const evidenceOnly = args.includes("--evidence-only");
const built = args.includes("--built");
const unknown = args.filter((arg) => arg.startsWith("--") && !["--evidence-only", "--built"].includes(arg));
if (unknown.length) throw new Error(`Unknown option ${unknown.join(" ")}`);
const assets = resolve("apps/web/public/cold-open");
const dist = resolve("apps/web/dist/cold-open");
const origin = "http://127.0.0.1:5288";
const serverName = `gteki-posters-${process.pid}`;
// Each actual cold landing (the URLs the Explorer links to) and the gate its opening shot must stand at:
// Shinjuku's B1 Toei Oedo gate 1 (COLD_OPEN_PAIRS), Ikebukuro's JR Central 2 Gate. A frame anywhere else is rejected.
const landings = [
  { station: "shinjuku", prefix: "poster-", root: "shinjuku-e27", query: { station: "shinjuku" },
    gate: { poiIds: ["poi:gate:1"], floorId: "toei-nwd-m1" } },
  { station: "ikebukuro", prefix: "poster-ikebukuro-", root: "ikebukuro", query: { station: "ikebukuro", jump: "central" },
    gate: { poiIds: ["jr-central-gate-2"], floorId: "b1" } },
];
const profiles = [];
for (const { station, prefix, root, query: landing, gate } of landings) {
  for (const [device, width, height, cap] of [["desktop", 1440, 900, 49096], ["phone", 412, 839, 36620]]) {
    for (const next of [false, true]) {
      for (const night of [false, true]) {
        const name = `${prefix}${device}${next ? "-next" : ""}${night ? "-night" : ""}`;
        const query = new URLSearchParams(landing);
        if (next) query.set("next", "1");
        query.set("qaTimeBand", night ? "evening" : "midday");
        profiles.push({ name, station, root, gate, device, width, height, cap, next, night, url: `${origin}/?${query}` });
      }
    }
  }
}
const run = (program, args) => execFileSync(program, args, { stdio: "inherit" });
mkdirSync(out, { recursive: true });
if (built) {
  // Fail closed on a missing or stale build: the served shell must already pick the Ikebukuro posters.
  const shell = readFileSync(resolve("apps/web/dist/index.html"), "utf8");
  if (!shell.includes("poster-ikebukuro-")) throw new Error("apps/web/dist is stale: rebuild before --built");
} else {
  run("pnpm", ["build"]);
}
const server = spawn("pnpm", ["--dir", "apps/web", "exec", "vite", "preview", "--host", "127.0.0.1", "--port", "5288", "--strictPort"], {
  detached: true, stdio: ["ignore", "pipe", "inherit"],
});
const ego = spawn("/Applications/ego lite.app/Contents/MacOS/ego lite", [
  "--headless", "--enable-gpu", "--ignore-gpu-blocklist", "--use-angle=metal",
  `--ego-server-name=${serverName}`, `--user-data-dir=${out}/${serverName}`, "--remote-debugging-port=0",
], { stdio: ["ignore", "ignore", "pipe"] });

async function ready(child, stream, expected) {
  const timer = setTimeout(() => child.kill(), 30_000);
  try {
    await Promise.race([
      new Promise((done) => stream.on("data", (chunk) => {
        process.stderr.write(chunk);
        if (chunk.toString().includes(expected)) done();
      })),
      once(child, "exit").then(([code, signal]) => { throw new Error(`Startup for ${expected} exited ${code ?? signal}`); }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function browser(mode) {
  const cdpPort = Number(readFileSync(`${out}/${serverName}/DevToolsActivePort`, "utf8").split("\n")[0]);
  const child = spawn("ego-browser", [`--ego-server-name=${serverName}`, "nodejs"], {
    stdio: ["pipe", "inherit", "inherit"],
  });
  child.stdin.end(`const settings = ${JSON.stringify({ out, profiles, mode, cdpPort })};\n${readFileSync(new URL("./cold-open-browser.mjs", import.meta.url), "utf8")}`);
  const [code, signal] = await once(child, "exit");
  if (code !== 0) throw new Error(`ego-browser ${mode} exited ${code ?? signal}`);
}

try {
  await Promise.all([
    ready(server, server.stdout, origin),
    ready(ego, ego.stderr, "DevTools listening"),
  ]);
  if (!evidenceOnly) {
    await browser("art");

    const files = {};
    for (const { name, cap, station, url } of profiles) {
      const source = `${out}/${name}.png`;
      const encoded = `${out}/${name}.webp`;
      let bytes;
      for (let target = cap; target > 0; target -= 1000) {
        run("cwebp", ["-quiet", "-m", "6", "-pass", "10", "-size", String(target), source, "-o", encoded]);
        bytes = statSync(encoded).size;
        if (bytes <= cap) break;
      }
      if (bytes > cap) throw new Error(`${name}: ${bytes} bytes exceeds ${cap}`);
      copyFileSync(encoded, `${dist}/${name}.webp`);
      files[`${name}.webp`] = { station, source: `${name}.png`, url: url.slice(origin.length), bytes };
    }

    const encodedAt = new Date().toLocaleString("sv-SE", { timeZone: "Asia/Tokyo" }) + " JST";
    const sourceCommit = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    // Uncommitted changes or a prebuilt dist mean HEAD alone does not reproduce these frames.
    const sourceDirty = execFileSync("git", ["status", "--porcelain"], { encoding: "utf8" }).trim() !== "";
    for (const name of Object.keys(files)) copyFileSync(`${out}/${name}`, `${assets}/${name}`);
    writeFileSync(`${assets}/provenance.json`, JSON.stringify({
      what: "Live GPU opening frames at boot-lift, without UI: Shinjuku B1 Toei Oedo gate (poster-*), Ikebukuro JR Central 2 Gate (poster-ikebukuro-*)",
      sourceCommit, sourceDirty, build: built ? "existing apps/web/dist (--built)" : "pnpm build", encodedAt,
      how: "tools/qa/cold-open-posters.mjs (ego-lite GPU, DPR 2, station/gate/cat pose checks, cwebp per-device byte cap)",
      budget: "Desktop at most 49,096 bytes, phone at most 36,620 bytes per response (J2: 6 MB to ready)",
      files,
    }, null, 2) + "\n");
    console.log(encodedAt, JSON.stringify(files));
  }

  await browser("transition");
  for (const { name, width, height } of profiles.filter(({ night }) => night)) {
    const dir = `${out}/${name}-transition`;
    for (const ms of [0, 250, 500, 1000]) {
      const size = execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries",
        "stream=width,height", "-of", "csv=p=0:s=x", `${dir}/${ms}ms.jpg`], { encoding: "utf8" }).trim();
      if (size !== `${width * 2}x${height * 2}`) throw new Error(`${name} ${ms}ms: unexpected capture size ${size}`);
    }
    run("ffmpeg", ["-loglevel", "error", "-y", "-threads", "1", "-framerate", "24", "-i", `${dir}/frame-%d.jpg`,
      "-vf", "pad=ceil(iw/2)*2:ceil(ih/2)*2", "-c:v", "libx264", "-threads", "1", "-pix_fmt", "yuv420p", `${dir}/lift.mp4`]);
  }
} finally {
  for (const child of [server, ego]) {
    if (child.exitCode !== null || child.signalCode !== null || !child.pid) continue;
    if (child === server) process.kill(-child.pid, "SIGTERM");
    else child.kill();
  }
}
