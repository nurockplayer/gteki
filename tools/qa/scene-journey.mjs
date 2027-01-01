// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

// In-page, held frames as in the journey specs. No seek or avatar placement.
function replay(kind) {
  const g = window.__gteki, e = g.scanProbe().explorer, q = e.guide;
  if (!q) throw new Error("guide did not start");
  const escalator = kind === "escalator";
  const total = q.cum.at(-1);
  const origin = q.routeNodes[0], end = q.routeNodes.at(-1);
  const turns = [], rides = [];
  if (!escalator) {
    // Independent of the app's cue list. Compare four metres on either side of
    // each route vertex, keeping the sharpest bend in each four-metre cluster.
    const point = s => {
      const i = Math.max(1, q.cum.findIndex(n => n >= s));
      return q.pts[i-1].clone().lerp(q.pts[i], (s-q.cum[i-1])/(q.cum[i]-q.cum[i-1] || 1));
    };
    for (const at of q.cum) {
      if (at < 4 || at > total-4) continue;
      const p = point(at), a = p.clone().sub(point(at-4)), b = point(at+4).sub(p);
      if (Math.max(Math.abs(a.y), Math.abs(b.y)) > .5) continue;
      const angle = Math.atan2(a.x*b.z-a.z*b.x, a.x*b.x+a.z*b.z)*180/Math.PI;
      if (Math.abs(angle) < 45 || Math.abs(angle) >= 150) continue;
      if (turns.length && at-turns.at(-1).at < 4) {
        if (Math.abs(angle) <= Math.abs(turns.at(-1).angle)) continue;
        turns.pop();
      }
      turns.push({ at, angle, side: angle > 0 ? "right" : "left", seen: [] });
    }
    // The pilot also checks short bends a 4 m chord can miss. Follow the
    // 3 m heading on the walked path (+Z south), including the lower hall.
    // The step around the pillar at 92-96 m takes no cue (#2640, #2738).
    for (const at of [72, 88.5, 122.5, 164.25]) {
      const a = point(at).sub(point(at-3)), b = point(at+3).sub(point(at));
      const side = a.x*b.z-a.z*b.x > 0 ? "right" : "left";
      if (!turns.some(t => t.side === side && Math.abs(t.at-at) < 2)) turns.push({ at, side, seen: [] });
    }
    turns.sort((a,b) => a.at-b.at);
  } else {
    // As in J7, inspect every tread, including the spans normally time-cut.
    q.cuts = [];
    for (const span of q.spans.filter(s => s.mode === "escalator")) {
      rides.push({ from: span.fromS, to: span.toS, samples: 0, drift: 0, rates: {} });
    }
  }
  const scene = e.stationScene;
  const steps = scene.root.getObjectByName("escalator-steps:all");
  // Low tier packs visible flights into one mesh immediately before a draw.
  // Track the same physical tread across consecutive frames by proximity.
  function tread(near) {
    if (!steps) return null;
    e.camera.updateMatrixWorld(true);
    scene.beforeRender(null, e.camera);
    try {
      let best = null, distance = .6;
      const m = steps.matrix.clone(), p = near.clone();
      for (let i = 0; i < steps.count; i++) {
        steps.getMatrixAt(i, m);
        if (m.elements[5] === 0) continue;
        p.setFromMatrixPosition(m).applyMatrix4(steps.matrixWorld);
        const d = p.distanceTo(near);
        if (d < distance) { best = p.clone(); distance = d; }
      }
      return best;
    } finally { scene.afterRender?.(); }
  }
  const cue = document.querySelector(".exit35-cue");
  let time = e.timer.getElapsed(), previous, frame = 0;
  for (; frame < 15000 && q.s < total - 1e-5 && e.guide === q; frame++) {
    if (q.holding) e.setGuidePaused(false);
    if (q.paused) break;
    const ride = rides.find(r => q.s > r.from + .5 && q.s < r.to - .5);
    const fps = !ride ? 30 : [60, 30, 15][Math.floor(3 * (q.s - ride.from) / (ride.to - ride.from))];
    // The web loop limits simulation dt to 50 ms but passes elapsed wall time.
    time += 1/fps;
    e.step(Math.min(.05, 1/fps), time);
    if (ride) {
      if (previous?.ride !== ride || previous.fps !== fps) previous = null;
      const foot = e.pos.clone(), step = tread(previous?.step ?? foot);
      if (step && previous) {
        const d = step.clone().sub(previous.step).sub(foot.clone().sub(previous.foot));
        const rate = ride.rates[fps] ??= { samples: 0, drift: 0 };
        rate.samples++;
        rate.drift = Math.max(rate.drift, previous.delta.add(d).length());
        ride.drift = Math.max(ride.drift, rate.drift);
        ride.samples++;
      }
      previous = step ? { step, foot, ride, fps, delta: previous?.delta ?? foot.clone().setScalar(0) } : null;
    }
    for (const turn of turns) if (q.s < turn.at && q.s >= turn.at-2.5 && cue?.checkVisibility({visibilityProperty:true,opacityProperty:true})) {
      // The next bend may be announced 25 m ahead while this one is missed.
      if (!cue.innerText.startsWith("ここを")) continue;
      const side = /右|→/.test(cue.innerText) ? "right" : /左|←/.test(cue.innerText) ? "left" : null;
      if (side && !turn.seen.includes(side)) turn.seen.push(side);
    }
  }
  e.render(1/60);
  const p = g.avatar();
  if (escalator) return { rides, frame, p, arrived: g.guideControls().arrived && g.routeEndpoints().to === "poi:platform:oedo" };
  const text = cue?.innerText || "";
  return { origin, end, frame, turns, p, text, gap: Math.hypot(p.x-154, p.y-18.5, p.z-31.268),
    arrived: q.s >= total - .01 && /階段上|地上|到着/.test(text) };
}

export async function measureJourney(page, kind) {
  if (kind === "store") {
    const tap = selector => page.locator(selector).first().tap({ timeout: 60000 });
    await tap(".cold-open .store-atlas-open");
    const select = page.locator("select.atlas-store, .atlas-store select").first();
    await select.selectOption("tobu-ikebukuro", { timeout: 60000 });
    await tap('[data-level="B1"]');
    await tap(".atlas-access");
    const door = await page.locator(".atlas-door").first().innerText();
    await tap(".atlas-door");
    const source = await page.locator(".atlas-access-source").first().getAttribute("href");
    await tap(".atlas-access-close");
    await tap(".atlas-inside");
    const stage = page.locator('.atlas-interior[data-state="ready"] .atlas-interior-stage canvas').first();
    await stage.waitFor({state:"visible",timeout:120000});
    const box = await stage.boundingBox();
    return { door, source, entered: box && box.width > 100 && box.height > 100 && await select.inputValue() === "tobu-ikebukuro" };
  }
  await page.evaluate(() => window.__gteki.holdFrames(true));
  await page.locator(kind === "exit35" ? ".exit35-auto" : ".cold-open .primary").tap({timeout:60000});
  await page.waitForFunction(() => window.__gteki.mode() === "guide", null, {timeout:30000, polling:100});
  return page.evaluate(replay, kind);
}

export function journeyProblems(kind, data) {
  const problems = [];
  if (kind === "exit35") {
    if (!data.turns.length) problems.push("no turns sampled");
    for (const t of data.turns) {
      if (!t.seen.includes(t.side)) problems.push("missing " + t.side + " cue at " + Math.round(t.at) + "m");
    }
    if (!data.arrived || data.origin !== "c_g2" || data.end !== "x35" || !(data.gap < .4)) problems.push("exit 35 arrival");
  } else if (kind === "escalator") {
    if (data.rides.length < 2) problems.push("missing rides");
    for (const [i, r] of data.rides.entries()) {
      if (!r.samples) problems.push("ride " + (i+1) + " missing treads");
      else {
        for (const fps of [60, 30, 15]) {
          if (!r.rates[fps]?.samples) problems.push("ride " + (i+1) + " missing " + fps + " FPS samples");
        }
        if (r.drift > .05) problems.push("ride " + (i+1) + " tread drift");
      }
    }
    if (!data.arrived) problems.push("platform arrival");
  } else {
    if (!data.door) problems.push("missing entrance");
    if (!/^https?:\/\//.test(data.source)) problems.push("missing entrance source");
    if (!data.entered) problems.push("store interior unavailable");
  }
  return problems;
}
