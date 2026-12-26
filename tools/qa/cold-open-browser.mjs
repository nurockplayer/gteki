// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
// Loaded by cold-open-posters.mjs inside the ego-browser Node runtime.
const { mkdir, writeFile } = await import("node:fs/promises");
const { out, profiles, mode, cdpPort } = settings;
const task = await taskSpace(`GTEki cold-open ${mode}`);
const receipts = [];
const selected = mode === "art" ? profiles : profiles.filter(({ night }) => night);

// Every art profile, transition recording and transition still gets its own page, so a heavy
// WebGL scene is never retained across loads. Callers close the page in a finally block.
async function openPage({ device, width, height }) {
  const page = await task.newPage();
  try {
    const mobile = device === "phone";
    await page.cdp("Network.enable");
    await page.cdp("Network.setCacheDisabled", { cacheDisabled: true });
    await page.cdp("Emulation.setDeviceMetricsOverride", {
      width, height, screenWidth: width, screenHeight: height, deviceScaleFactor: 2, mobile,
    });
    await page.cdp("Emulation.setTouchEmulationEnabled", { enabled: mobile });
    if (mode === "art") {
      await page.cdp("Page.addScriptToEvaluateOnNewDocument", { source: `(${() => {
        new MutationObserver((_, observer) => {
          if (!document.querySelector("#cold-open-poster.lifting")) return;
          observer.disconnect();
          // Copy the WebGL canvas right after the app draws it: the first frame from the lift, and the one 500 ms on.
          const { explorer } = window.__gteki.scanProbe();
          const { render } = explorer;
          const lift = performance.getEntriesByName("boot-lift")[0].startTime;
          const shots = [];
          explorer.render = function (...args) {
            render.apply(this, args);
            const ms = performance.now() - lift;
            if (ms < [0, 500][shots.length]) return;
            const source = this.renderer.domElement;
            const canvas = document.createElement("canvas");
            canvas.width = innerWidth * devicePixelRatio;
            canvas.height = innerHeight * devicePixelRatio;
            const context = canvas.getContext("2d");
            context.imageSmoothingQuality = "high";
            context.drawImage(source, 0, 0, canvas.width, canvas.height);
            shots.push({ ms, canvas, source: [source.width, source.height], frame: window.__gteki.openingFrame() });
            if (shots.length < 2) return;
            delete explorer.render;
            window.__posterShots = shots;
          };
        }).observe(document, { subtree: true, attributes: true, attributeFilter: ["class"] });
      }})()` });
    }
    return page;
  } catch (error) {
    await page.close().catch(() => {});
    throw error;
  }
}

async function withPage(profile, run) {
  const page = await openPage(profile);
  try {
    return await run(page);
  } finally {
    await page.close().catch((error) => console.error(`${profile.name}: page close failed: ${error}`));
  }
}

// Incremental progress for long runs; the canonical ${mode}.json is only written on full success.
async function saveProgress() {
  const time = new Date().toLocaleString("sv-SE", { timeZone: "Asia/Tokyo" }) + " JST";
  await writeFile(`${out}/${mode}.progress.json`, JSON.stringify({
    time, mode, completed: receipts.length, expected: selected.length, receipts,
  }, null, 2) + "\n");
}

async function shootArt(profile) {
  const { name, device, width, height, url } = profile;
  return withPage(profile, async (page) => {
      await page.goto(url, { timeout: 30_000 });
      await page.waitForFunction(() => window.__posterShots, undefined, { timeout: 120_000 });
      const state = await page.evaluate(({ device, gate }) => {
        const g = window.__gteki;
        const e = g.scanProbe().explorer;
        const gl = e.renderer.getContext();
        const info = gl.getExtension("WEBGL_debug_renderer_info");
        const bundle = e.station?.bundle;
        const cat = g.avatar();
        // Nearest connector of an expected gate, on the gate's floor. Heights follow nodeDisplayZ
        // (packages/navigation/src/present.ts), the same rule walkFromNode places the cat with.
        const nearest = (bundle?.pois ?? [])
          .filter((poi) => gate.poiIds.includes(poi.id) && poi.category === "ticket_gate" && poi.floorId === gate.floorId)
          .flatMap((poi) => poi.connectorNodeIds.map((id) => ({ poi: poi.id, node: bundle.nodes.find((n) => n.id === id) })))
          .filter(({ node }) => node)
          .map(({ poi, node }) => {
            const z = node.position.z ?? node.renderZ ?? bundle.floors.find((f) => f.id === node.floorId)?.renderElevationM ?? 0;
            return { poi, x: node.position.x, y: node.position.y, z,
              horizontalM: Math.hypot(node.position.x - cat.x, node.position.y - cat.y), verticalM: Math.abs(z - cat.z) };
          })
          .sort((a, b) => a.horizontalM - b.horizontalM)[0] ?? null;
        // Gate body about 1 m above its floor node, projected in canvas CSS pixels.
        const onScreen = nearest && g.projectEnu([{ x: nearest.x, y: nearest.y, z: nearest.z + 1 }])[0];
        const canvas = e.renderer.domElement;
        const visible = (o) => { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; };
        return {
          renderer: info && gl.getParameter(info.UNMASKED_RENDERER_WEBGL),
          station: e.station?.key, root: e.stationScene?.root?.name, previewNext: e.previewNext,
          coldStation: document.documentElement.dataset.coldStation ?? null,
          poster: document.documentElement.style.getPropertyValue(`--boot-${device}`),
          phase: g.phase(), mode: g.mode(), quality: g.quality(),
          frame: window.__posterShots[0].frame, shots: window.__posterShots.map(({ ms, source, frame }) => ({ ms, source, frame })),
          look: e.look ?? null, viewport: [innerWidth, innerHeight, devicePixelRatio],
          cat: { enu: cat, isCat: e.catAvatar === true, visible: visible(e.avatarRig?.root ?? e.avatar) },
          gate: nearest && { poi: nearest.poi, horizontalM: nearest.horizontalM, verticalM: nearest.verticalM,
            screen: onScreen, canvas: [canvas.clientWidth, canvas.clientHeight] },
        };
      }, { device, gate: profile.gate });
      const { frame, gate } = state;
      const inside = (v) => v >= 0 && v <= 1;
      const failures = [
        state.station !== profile.station && "station",
        state.root !== profile.root && "scene root",
        state.coldStation !== profile.station && "html landing",
        !state.poster.includes(`/cold-open/${name}.webp`) && "html poster choice",
        state.previewNext !== profile.next && "preview layer",
        state.station === "shinjuku" && !profile.next && state.look !== (profile.night ? "night" : "day") && "look",
        state.phase !== "ready" && "phase",
        !frame.shot && "opening shot",
        !/ANGLE.*Metal/i.test(state.renderer) && "GPU renderer",
        String(state.viewport) !== String([width, height, 2]) && "viewport",
        !(state.cat.isCat && state.cat.visible) && "cat avatar",
        !(inside(frame.cat.x0) && inside(frame.cat.x1) && inside(frame.cat.y0) && inside(frame.cat.y1) && frame.cat.x1 > frame.cat.x0) && "cat in frame",
        !gate && "expected gate data",
        gate && !(gate.horizontalM <= 15 && gate.verticalM <= 3) && "pose at gate",
        gate && !(!gate.screen.behind && gate.screen.x >= 0 && gate.screen.x <= gate.canvas[0] &&
          gate.screen.y >= 0 && gate.screen.y <= gate.canvas[1]) && "gate in frame",
      ].filter(Boolean);
      if (failures.length) throw new Error(`${name}: ${failures.join(", ")}: ${JSON.stringify(state)}`);
      for (const [i, file] of [`${name}.png`, `${name}-500ms.png`].entries()) {
        const { result } = await page.cdp("Runtime.evaluate", {
          expression: `window.__posterShots[${i}].canvas.toDataURL("image/png").split(",")[1]`, returnByValue: true,
        });
        const image = Buffer.from(result.value, "base64");
        if (image.readUInt32BE(16) !== width * 2 || image.readUInt32BE(20) !== height * 2) {
          throw new Error(`${file}: incorrect canvas copy dimensions`);
        }
        await writeFile(`${out}/${file}`, image);
      }
      return { name, ...state };
  });
}

async function recordTransition(profile) {
  const { name, width, height, url } = profile;
  const dir = `${out}/${name}-transition`;
  await mkdir(dir, { recursive: true });
  const { samples, bytes } = await withPage(profile, async (page) => {
    // The Ego wrapper reserves sessionId for routing; screencast ACK uses it as a frame number.
    const targets = await (await fetch(`http://127.0.0.1:${cdpPort}/json/list`)).json();
    const socket = new WebSocket(targets.find(({ id }) => id === page.targetId).webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      socket.addEventListener("open", resolve, { once: true });
      socket.addEventListener("error", reject, { once: true });
    });
    const frames = [];
    let id = 0;
    const send = (method, params) => socket.send(JSON.stringify({ id: ++id, method, params }));
    socket.addEventListener("message", ({ data: message }) => {
      const { method, params } = JSON.parse(message);
      if (method !== "Page.screencastFrame") return;
      const { sessionId, data, metadata } = params;
      send("Page.screencastFrameAck", { sessionId });
      const time = metadata.timestamp * 1000;
      frames.push({ time, data });
      while (frames[0].time < time - 2200) frames.shift();
    });
    let lift;
    try {
      send("Page.startScreencast", { format: "jpeg", quality: 92, maxWidth: width * 2, maxHeight: height * 2 });
      await page.goto(url, { timeout: 30_000 });
      await page.waitForFunction(() => performance.now() >= (performance.getEntriesByName("boot-lift")[0]?.startTime ?? Infinity) + 1250,
        undefined, { timeout: 120_000 });
      lift = await page.evaluate(() => performance.timeOrigin + performance.getEntriesByName("boot-lift")[0].startTime);
    } finally {
      socket.close();
    }
    if (!frames.length) throw new Error(`${name}: no screencast frames`);

    const nearest = (ms) => frames.reduce((a, b) => Math.abs(a.time - lift - ms) <= Math.abs(b.time - lift - ms) ? a : b);
    const samples = [];
    for (const ms of [0, 250, 500, 1000]) {
      const frame = nearest(ms);
      if (Math.abs(frame.time - lift - ms) > 100) throw new Error(`${name}: no frame within 100 ms of ${ms}ms`);
      samples.push({ requestedMs: ms, capturedMs: Math.round(frame.time - lift) });
    }
    for (let i = 0; i < 36; i++) {
      await writeFile(`${dir}/frame-${i}.jpg`, Buffer.from(nearest(-250 + i * 1000 / 24).data, "base64"));
    }
    const bytes = await page.evaluate(() => performance.getEntriesByType("resource")
      .filter(({ name }) => name.includes("/cold-open/poster-"))
      .map(({ name, encodedBodySize }) => ({ file: new URL(name).pathname, encodedBodySize })));
    if (bytes.length !== 1 || bytes[0].file !== `/cold-open/${name}.webp` ||
        bytes[0].encodedBodySize <= 0 || bytes[0].encodedBodySize > profile.cap) {
      throw new Error(`${name}: unexpected poster transfer ${JSON.stringify(bytes)}`);
    }
    return { samples, bytes };
  });

  // Full-resolution capture can block past the next sample deadline. Use one fresh page per still.
  const stills = [];
  for (const ms of [0, 250, 500, 1000]) {
    stills.push(await withPage(profile, async (page) => {
      await page.goto(url, { timeout: 30_000 });
      await page.waitForFunction(() => performance.getEntriesByName("boot-walk").length > 0,
        undefined, { timeout: 120_000 });
      const requestedAtMs = await page.evaluate(async (offset) => {
        const existing = performance.getEntriesByName("boot-lift")[0];
        const lift = existing ?? await new Promise((done) => {
          const observer = new PerformanceObserver((list) => {
            const mark = list.getEntriesByName("boot-lift")[0];
            if (!mark) return;
            observer.disconnect();
            done(mark);
          });
          observer.observe({ type: "mark", buffered: true });
        });
        const start = lift.startTime;
        const remaining = start + offset - performance.now();
        if (remaining > 0) await new Promise((done) => setTimeout(done, remaining));
        return Math.round(performance.now() - start);
      }, ms);
      const { data } = await page.cdp("Page.captureScreenshot", {
        format: "jpeg", quality: 95, captureBeyondViewport: false,
      });
      await writeFile(`${dir}/${ms}ms.jpg`, Buffer.from(data, "base64"));
      return { targetMs: ms, requestedAtMs };
    }));
  }
  return { name, stills, screencastSamples: samples, bytes };
}

try {
  for (const profile of selected) {
    console.log(profile.name, mode, profile.url);
    receipts.push(mode === "art" ? await shootArt(profile) : await recordTransition(profile));
    await saveProgress();
  }
  if (receipts.length !== selected.length) {
    throw new Error(`${mode}: ${receipts.length}/${selected.length} profiles completed`);
  }
  const time = new Date().toLocaleString("sv-SE", { timeZone: "Asia/Tokyo" }) + " JST";
  await writeFile(`${out}/${mode}.json`, JSON.stringify({ time, receipts }, null, 2) + "\n");
} finally {
  await task.finish({ keep: [] });
}
