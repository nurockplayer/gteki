// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { Vector3 } from "three";

// Review observations one at a time. Project the actual surveyed positions, including
// both sides of a failed crossing. Never draw a route across an unproven connection.
export function diagnostics({ analysis, head, ui, focus, reset, tryFlight }) {
  const { flights, links, rejected, reach } = analysis;
  const origin = (i, count) => i < count ? "起点側" : "別区画";
  const fmt = n => n.toLocaleString("ja-JP");
  const categories = [
    ["両端を確認した階段", links.map((link, i) => ({
      a: link.low, b: link.high, link,
      reached: reach.links[i].reachable,
      reason: reach.links[i].reachable ? "起点から到達" : "起点からの接続未確認",
    })).sort((a, b) => Number(b.reached) - Number(a.reached))],
    ["未接続の階段候補", rejected.map(({ flight, reason }) => {
      const { treads } = flights[flight];
      const issue = reason.includes("lower end") ? "下端に立てる床なし"
        : reason.includes("upper end") ? "上端に立てる床なし"
        : reason.startsWith("blocked") ? "通行空間に障害物"
        : reason.startsWith("unsupported") ? "足元の支持不足" : "段の並びが不規則";
      return { a: treads[0], b: treads.at(-1), reason: issue };
    })],
    ["通路の切れ目候補", reach.breaks.map(({a, b, target, targetSamples}, i) => {
      const area = origin(i, reach.fromStart.breaks);
      const detail = target === null ? "同じ区画内に迂回路あり"
        : target ? `B は未接続区画 #${target}（${fmt(targetSamples)} 点）` : "";
      return { a, b, reason: [area, detail].filter(Boolean).join(" · ") };
    }), reach.totals.breaks],
    ["行き止まり候補", reach.deadEnds.map((a, i) => ({ a, reason: origin(i, reach.fromStart.deadEnds) })), reach.totals.deadEnds],
    ["起点と未接続の区画", reach.isolated.map(a => ({ a })), reach.totals.isolated],
  ];
  const details = document.createElement("details");
  details.className = "sv-analysis";
  details.innerHTML = `
    <summary>接続を調べる</summary>
    <section>
      <strong>起点からの到達サンプル</strong>
      <p></p>
      <select aria-label="確認する箇所"></select>
      <div><button type="button" aria-label="前の箇所">←</button>
        <output></output><button type="button" aria-label="次の箇所">→</button></div>
      <small></small>
      <button type="button" hidden>階段下から試す</button>
      <small>モデルの推定です。未接続は通行止めを意味しません。</small>
    </section>`;
  const select = details.querySelector("select");
  const [prev, next, preview] = details.querySelectorAll("button");
  const count = details.querySelector("output");
  const note = details.querySelector("small");
  details.querySelector("p").textContent = `${fmt(reach.reachable)} / ${fmt(reach.samples)} 点　·　${fmt(reach.components)} 区画`;
  categories.forEach(([title, rows, total = rows.length], i) => {
    const option = new Option(`${title}　${fmt(total)}${total > rows.length ? "（一部）" : ""}`, String(i));
    option.disabled = !rows.length;
    select.add(option);
  });
  select.selectedIndex = categories.findIndex(([, rows]) => rows.length);
  select.disabled = select.selectedIndex < 0;
  let index = 0, selected;
  const pins = ["A", "B"].map(label => {
    const pin = document.createElement("b");
    pin.className = "sv-pin";
    pin.textContent = label;
    pin.hidden = true;
    ui.prepend(pin);
    return pin;
  });
  function show(delta) {
    const rows = categories[select.selectedIndex]?.[1] ?? [];
    index = rows.length ? (index + delta + rows.length) % rows.length : 0;
    selected = rows[index];
    prev.disabled = next.disabled = rows.length < 2;
    count.textContent = rows.length ? `${index + 1} / ${rows.length}` : "候補なし";
    preview.hidden = !selected?.link || !tryFlight;
    if (!selected) return;
    const { a, b, reason } = selected;
    note.textContent = "T.P. " + [a, b].filter(Boolean).map(p => p[1].toFixed(2) + " m").join(" ／ ") +
      (reason ? " · " + reason : "");
    focus(a, b ?? a);
  }
  select.onchange = () => { index = 0; show(0); };
  prev.onclick = () => show(-1);
  next.onclick = () => show(1);
  preview.onclick = () => tryFlight(selected.link);
  const facts = head.querySelector(".sv-facts");
  details.ontoggle = () => {
    if (details.open) {
      facts.open = false;
      show(0);
    } else {
      selected = null;
      reset();
    }
  };
  facts.addEventListener("toggle", () => { if (facts.open) details.open = false; });
  facts.before(details);
  const p = new Vector3();
  return (camera, section) => {
    pins.forEach((pin, i) => {
      const point = i ? selected?.b : selected?.a;
      pin.hidden = !point || point[1] < section.lower || point[1] > section.upper;
      if (pin.hidden) return;
      p.fromArray(point).project(camera);
      pin.hidden = Math.abs(p.z) > 1;
      pin.style.left = (1 + p.x) * 50 + "%";
      pin.style.top = (1 - p.y) * 50 + "%";
    });
  };
}
