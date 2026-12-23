// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

// One self-contained Japanese page for the sections of station-sections.ts. It has no script and loads nothing: a link in
// the list selects a break, and the drawings are inline SVG.

import type { Vec } from './station-ground.js';
import type { Cut, Finding, SectionsDocument, Walk } from './station-sections.js';

/** Markup that is safe to insert. Every other value in an html`` template is escaped, source strings above all. */
class Markup { constructor(readonly text: string) {} }
const render = (value: unknown): string => value instanceof Markup ? value.text : Array.isArray(value) ? value.map(render).join('')
  : String(value).replace(/[&<>"']/g, character => `&#${character.charCodeAt(0)};`);
const html = (strings: TemplateStringsArray, ...values: unknown[]) => new Markup(strings.reduce((text, part, i) => text + render(values[i - 1]) + part));

const CATEGORY = { floor: '床', wall: '壁', ceiling: '天井', door: '扉', window: '窓', fitment: '設備' };
const KIND = { obstacle: '', steep: '急な床', step: '段差', gap: '床面なし', seam: '細い継ぎ目', unresolved: '理由不明' };
const SCALE = 110; // pixels per metre, the same in every drawing
const LEFT = 58, TOP = 12, BOTTOM = 34;

const fixed = (value: number, digits = 2) => value.toFixed(digits);
const signed = (value: number) => (value < 0 ? '−' : '+') + fixed(Math.abs(value));
const place = ([x, y, z]: Vec) => `東 ${fixed(x)}・北 ${fixed(-z)}・T.P. ${fixed(y)} m`;
const nameOf = (finding: Finding) => finding.kind === 'obstacle' ? CATEGORY[finding.category!] : KIND[finding.kind];
/** 1, 2, 3, 7 as 1–3, 7. */
function ranges(numbers: Iterable<number>) {
  const runs: [number, number][] = [];
  for (const n of [...new Set(numbers)].sort((a, b) => a - b)) {
    if (runs.length && runs.at(-1)![1] === n - 1) runs.at(-1)![1] = n;
    else runs.push([n, n]);
  }
  return runs.map(([from, to]) => from === to ? from : `${from}–${to}`).join(', ');
}

function explain(finding: Finding, { body }: SectionsDocument) {
  const size = (value: number | null | undefined) => typeof value === 'number' ? fixed(value) + ' m' : '周辺に端なし';
  switch (finding.kind) {
    case 'obstacle': return `面が身体の空間に入る。中心軸からの水平距離 ${fixed(finding.distance!)} m（身体の半径 ${body.radius} m）。`;
    case 'steep': return finding.grade == null ? '床に分類された面が垂直に立っている。'
      : `床の勾配が ${fixed(finding.grade)}。この判定で歩ける上限は ${body.grade}。`;
    case 'step': return `床の高さが ${signed(finding.rise!)} m 変わる。`;
    case 'gap': return `足元の一部に、床に分類された面がモデルにない。進む向きに ${size(finding.along)}、横向きに ${size(finding.across)}。`;
    case 'seam': return `床面の間に ${fixed(1000 * Math.min(finding.along ?? Infinity, finding.across ?? Infinity), 1)} mm のすき間。モデルの継ぎ目の可能性があり、実際のすき間とは言えない。`;
    case 'unresolved': return `理由は特定できない。確実に身体に入ると言える面も、${1000 * body.seam} mm を超える床の切れ目や段差も見つからない。`;
  }
}

/** One drawing at SCALE. `project` gives the horizontal coordinate, and heights stay those of the model. */
function drawing({ title, span: [from, to], heights: [low, high], project, unit, cut, evidence, inner, owner }: {
  title: string; span: [number, number]; heights: [number, number]; project: (p: Vec) => number; unit: string;
  cut: Cut; evidence: Finding[]; inner: (x: (h: number) => string, y: (v: number) => string) => Markup[]; owner: (feature: number | null) => string;
}) {
  const x = (h: number) => fixed(LEFT + (h - from) * SCALE, 1), y = (v: number) => fixed(TOP + (high - v) * SCALE, 1);
  const path = (points: Vec[]) => 'M' + points.map(p => x(project(p)) + ' ' + y(p[1])).join('L') + (points.length > 2 ? 'Z' : '');
  const ticks = (a: number, b: number) => Array.from({ length: Math.floor(2 * b) - Math.ceil(2 * a) + 1 }, (_, i) => (Math.ceil(2 * a) + i) / 2);
  const groups = new Map<string, { category: keyof typeof CATEGORY; feature: number | null; triangles: number[]; d: string }>();
  for (const { category, triangle, feature, points } of cut.lines) {
    const key = category + ' ' + feature, group = groups.get(key) ?? { category, feature, triangles: [], d: '' };
    group.triangles.push(triangle);
    group.d += path(points);
    groups.set(key, group);
  }
  const width = LEFT + (to - from) * SCALE + 12, height = TOP + (high - low) * SCALE + BOTTOM;
  return html`<svg class="drawing" role="img" width="${fixed(width, 0)}" height="${fixed(height, 0)}" viewBox="0 0 ${fixed(width, 0)} ${fixed(height, 0)}"><title>${title}</title>
<path class="grid" d="${ticks(from, to).map(h => `M${x(h)} ${y(high)}V${y(low)}`).join('')}${ticks(low, high).map(v => `M${x(from)} ${y(v)}H${x(to)}`).join('')}"/>
${ticks(from, to).map(h => html`<text class="tick middle" x="${x(h)}" y="${fixed(height - 18, 1)}">${h}</text>`)}${ticks(low, high).map(v => html`<text class="tick end" x="${LEFT - 6}" y="${fixed(Number(y(v)) + 4, 1)}">${fixed(v, 1)}</text>`)}
<text class="tick middle" x="${fixed((LEFT + width) / 2, 1)}" y="${fixed(height - 4, 1)}">${unit}</text><text class="tick" x="2" y="10">T.P. m</text>
${[...groups.values()].map(({ category, feature, triangles, d }) => html`<path class="cut ${category}" d="${d}"><title>${CATEGORY[category]} ${owner(feature)} / 三角形 ${ranges(triangles)}</title></path>`)}
${evidence.filter(({ parts }) => parts).map(finding => html`<path class="hit" d="${finding.parts!.map(path).join('')}"><title>${nameOf(finding)}</title></path>`)}
${inner(x, y)}</svg>`;
}

function article(section: SectionsDocument['sections'][number], document: SectionsDocument) {
  const { a, b, walks, between } = section, { radius, height } = document.body;
  const length = Math.hypot(b[0] - a[0], b[2] - a[2]), ux = (b[0] - a[0]) / length, uz = (b[2] - a[2]) / length;
  const along = (p: Vec) => (p[0] - a[0]) * ux + (p[2] - a[2]) * uz, aside = (p: Vec) => (p[2] - a[2]) * ux - (p[0] - a[0]) * uz;
  const heights: [number, number] = [Math.min(a[1], b[1]) - 0.6, Math.max(a[1], b[1]) + 2.6];
  const objects = new Map(document.objects.map(object => [object.feature, object]));
  const owner = (feature: number | null) => {
    const object = feature === null ? undefined : objects.get(feature);
    return object ? `${object.type} ${object.id ?? '（gml:id なし）'}` : '（所有オブジェクトなし）';
  };
  const ends = [{ name: 'A', other: 'B', key: 'a', walk: walks[0], goal: b }, { name: 'B', other: 'A', key: 'b', walk: walks[1], goal: a }] as const;
  const bodyAt = (centre: number, foot: number, kind: string, x: (h: number) => string, y: (v: number) => string) =>
    html`<rect class="body ${kind}" x="${x(centre - radius)}" y="${y(foot + height)}" width="${fixed(2 * radius * SCALE, 1)}" height="${fixed(height * SCALE, 1)}"/>`;
  const evidence = [...between, ...walks.flatMap(({ stopped }) => stopped?.findings ?? [])];

  const story = ({ name, other, walk, goal }: { name: string; other: string; walk: Walk; goal: Vec }) => {
    const { foot, stopped } = walk, start = name === 'A' ? a : b, gone = Math.hypot(foot[0] - start[0], foot[2] - start[2]);
    if (!stopped) return html`<h3>${name} から</h3><p>小刻みに進めると ${other} の位置まで届く。一度に掃く判定だけが通らない。${
      Math.abs(foot[1] - goal[1]) > 0.01 ? `ただし着いた床の高さは ${other} と ${signed(foot[1] - goal[1])} m 違う。` : ''}</p>`;
    return html`<h3>${name} から ${fixed(gone)} m 進み、次の中心で止まる</h3>
<ul>${stopped.findings.map(finding => html`<li><strong>${nameOf(finding)}</strong> ${explain(finding, document)}</li>`)}</ul>${
  stopped.omitted ? html`<p>身体に入る三角形のうち、遠い ${stopped.omitted} 枚は省略した。</p>` : ''}`;
  };
  const measures = ({ name, walk: { foot, stopped } }: { name: string; walk: Walk }) => {
    if (!stopped) return '';
    const { centre, support, clearance } = stopped;
    return html`<dl><dt>${name} から立てない最初の中心</dt><dd>${place(centre)}</dd>
<dt>直前の足元</dt><dd>${place(foot)}、床の勾配 ${fixed(support.grade, 3)}（${owner(support.feature)}、三角形 ${support.triangle}）</dd>
<dt>床以外で最も近い面</dt><dd>${clearance ? `${CATEGORY[clearance.category]} ${fixed(clearance.distance)} m、${clearance.distance > radius ? '身体に触れない' : '身体に入る'}（${owner(clearance.feature)}、三角形 ${clearance.triangle}）` : '周辺になし'}</dd></dl>`;
  };

  // Every triangle named on this page, by the object that owns it.
  const rows = new Map<string, { category: keyof typeof CATEGORY; feature: number | null; triangles: Set<number>; hit: Set<number> }>();
  const note = (category: keyof typeof CATEGORY, feature: number | null, triangles: number[], hit: boolean) => {
    const key = category + ' ' + feature, row = rows.get(key) ?? { category, feature, triangles: new Set(), hit: new Set() };
    for (const triangle of triangles) { row.triangles.add(triangle); if (hit) row.hit.add(triangle); }
    rows.set(key, row);
  };
  for (const { category, feature, triangles } of evidence) if (category) note(category, feature ?? null, triangles!, true);
  const cuts = [section.longitudinal, ...section.transverse];
  for (const { category, feature, triangle } of cuts.flatMap(({ lines }) => lines)) note(category, feature, [triangle], false);
  const left = cuts.reduce((sum, { total, lines }) => sum + total - lines.length, 0);

  return html`<article id="break-${section.break}"><h2>#${section.break}　${label(section)}</h2>
<p>A ${place(a)}　B ${place(b)}　水平距離 ${fixed(length)} m、高低差 ${signed(b[1] - a[1])} m</p>
${between.length ? html`<h3>A と B の間で身体の空間に入る面</h3><p>両端を結ぶ歩ける床がどの高さにあっても、直線上で必ず身体と重なる面。</p>
<ul>${between.map(finding => html`<li><strong>${nameOf(finding)}</strong> ${owner(finding.feature!)}、三角形 ${ranges(finding.triangles!)}。直線からの水平距離 ${fixed(finding.distance!)} m</li>`)}</ul>` : ''}
<div class="walks">${ends.map(end => html`<div>${story(end)}</div>`)}</div>
<div class="drawings"><figure>${drawing({
  title: `縦断面 #${section.break}`, span: [-1.2, length + 1.2], heights, project: along, unit: 'A からの距離 m', cut: section.longitudinal, evidence, owner,
  inner: (x, y) => [
    ...ends.flatMap(({ walk, key }) => walk.stopped ? [bodyAt(along(walk.foot), walk.foot[1], 'last', x, y), bodyAt(along(walk.stopped.centre), walk.stopped.centre[1], 'stopped', x, y)] : []),
    ...ends.map(({ name, walk, key }) => {
      const start = key === 'a' ? a : b;
      return html`<path class="way" d="M${x(along(start))} ${y(start[1])}L${x(along(walk.foot))} ${y(walk.foot[1])}"/><circle class="end" cx="${x(along(start))}" cy="${y(start[1])}" r="5"/><text class="name middle" x="${x(along(start))}" y="${fixed(Number(y(start[1])) + 22, 1)}">${name}</text>`;
    }),
  ],
})}<figcaption>縦断面。A と B を通る鉛直面</figcaption></figure>
${section.transverse.map(cut => html`<figure>${drawing({
  title: `横断面 #${section.break}`, span: [-1.2, 1.2], heights, project: aside, unit: '中心からの距離 m（右が ＋）', cut, owner,
  evidence: [...cut.of.includes('between') ? between : [], ...ends.flatMap(({ key, walk }) => cut.of.includes(key) ? walk.stopped!.findings : [])],
  inner: (x, y) => [bodyAt(0, cut.origin[1], 'stopped', x, y)],
})}<figcaption>横断面。A から ${fixed(along(cut.origin))} m、B を向いて見る（${cut.of.map(of => ({ a: 'A から止まる所', b: 'B から止まる所', between: '間にある面' })[of]).join('・')}）</figcaption></figure>`)}</div>
<div class="walks">${ends.map(measures)}</div>
<table><caption>断面に出る面と、その面を持つ元データのオブジェクト${left ? `（遠い ${left} 本は省略）` : ''}。三角形の番号は、この station.glb の種別ごとの順（0 から）で、元データの番号ではない。gml:id は面を持つオブジェクトのもので、ポリゴン自身の ID ではない。複数のオブジェクトが同じ三角形を持つ場合は、最初のものだけを示す。</caption>
<thead><tr><th>種別</th><th>クラスと gml:id</th><th>features.json の行</th><th>止まる理由の三角形</th><th>断面の三角形</th></tr></thead>
<tbody>${[...rows.values()].map(({ category, feature, triangles, hit }) => html`<tr><td><span class="key ${category}"></span>${CATEGORY[category]}</td><td>${owner(feature)}</td><td>${feature ?? '—'}</td><td>${ranges(hit) || '—'}</td><td>${ranges(triangles)}</td></tr>`)}</tbody></table></article>`;
}

const label = ({ between, walks }: SectionsDocument['sections'][number]) =>
  [...new Set([...between, ...walks.flatMap(({ stopped }) => stopped?.findings ?? [])].map(nameOf))].join('・') || '小刻みなら届く';

const STYLE = `
:root{color-scheme:light;font:15px/1.6 system-ui,sans-serif;color:#191919;background:#fff}
body{margin:0 auto;max-width:1500px;padding:16px 20px;overflow-wrap:anywhere}
h1{font-size:22px;margin:0 0 4px}h2{font-size:19px;margin:0 0 6px}h3{font-size:15px;margin:14px 0 2px}
p{margin:4px 0}ul{margin:4px 0;padding-left:20px}.tags,figcaption,caption,dt{color:#666}
main{display:grid;grid-template-columns:230px minmax(0,1fr);gap:24px;margin-top:16px;border-top:1px solid #e7e7e7;padding-top:16px}
nav{max-height:80vh;overflow:auto}nav ol{list-style:none;margin:0;padding:0}
nav a{display:block;padding:4px 8px;color:inherit;border-radius:4px}nav a:hover,nav a:focus-visible{background:#e7e7e7}
article{display:none}article:target{display:block}main:not(:has(article:target)) article:first-of-type{display:block}
.walks{display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:0 28px}
dl{display:grid;grid-template-columns:auto 1fr;gap:2px 12px;margin:4px 0}dd{margin:0;overflow-wrap:anywhere}
.drawings{display:flex;flex-wrap:wrap;gap:16px;margin:16px 0}figure{margin:0;max-width:100%;overflow-x:auto}
table{border-collapse:collapse;width:100%}caption{text-align:left}th,td{text-align:left;vertical-align:top;padding:4px 10px 4px 0;border-bottom:1px solid #e7e7e7;overflow-wrap:anywhere}
.legend{display:flex;flex-wrap:wrap;gap:4px 18px;list-style:none;padding:0}
.key{display:inline-block;width:22px;height:0;border-top:3px solid;margin-right:6px;vertical-align:middle}
.key.zone{height:12px;border:2px solid;box-sizing:border-box}
.floor,.wall{color:#191919}.ceiling{color:#666}.door{color:#257de0}.window{color:#00b894}.fitment{color:#f47230}.hit,.key.hit{color:#dc3c3d}
.key.ceiling{border-top-style:dashed}.key.wall{border-top-width:1.5px}.key.last{border-color:#666}.key.stopped{border-color:#dc3c3d;border-style:dashed}
.cut{stroke:currentColor;stroke-width:2;fill:currentColor;fill-opacity:.06;stroke-linejoin:round;stroke-linecap:round}
.cut.floor{stroke-width:3.5}.cut.wall{stroke-width:1.5}.cut.ceiling{stroke-dasharray:7 4}.cut.door,.cut.fitment,.cut.window{stroke-width:3}
.cut:hover{stroke-width:5}.hit{stroke:currentColor;stroke-width:3;fill:currentColor;fill-opacity:.28;pointer-events:none}
.grid{stroke:#e7e7e7;fill:none}.tick{font-size:11px;fill:#666}.name{font-size:14px;font-weight:700}.middle{text-anchor:middle}.end{text-anchor:end}
.body{fill:none;stroke:#666;stroke-width:1.5}.body.stopped{stroke:#dc3c3d;stroke-width:2;stroke-dasharray:6 4}
.way{stroke:#191919;stroke-width:1.5;stroke-dasharray:2 3;fill:none}circle.end{fill:#191919;stroke:#fff;stroke-width:2}
@media (max-width:900px){main{grid-template-columns:minmax(0,1fr)}nav{max-height:30vh}}`;

export function sectionsHtml(document: SectionsDocument): string {
  const { title, sections, breaks, body, model } = document;
  return '<!DOCTYPE html>\n' + html`<html lang="ja"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><title>${title} 断面 · GTEki</title><style>${new Markup(STYLE)}</style></head>
<body><header><h1>${title} 通れない直線の断面</h1>
<p class="tags">${document.navigation_use} · ${document.geometry_status} · ${document.verification} · ${document.id} · 切れ目候補 ${breaks.total} 件のうち ${breaks.inspected} 件（番号は report.json の順、0 から）</p>
<p>変換した 3D モデルの面だけを調べた図です。A と B のそれぞれから直線上を ${100 * body.step} cm 以下の刻みで進め、立てなくなった最初の中心で止めています。身体は半径 ${body.radius} m、高さ ${body.height} m、歩ける勾配は ${body.grade} まで。</p>
<ul><li>扉や壁の面が身体の空間に入ることは、モデルの形として確認できます。扉が開くか、施錠、営業時間、改札、立ち入りの可否はモデルに記録がなく、この図からは分かりません。</li>
<li>「床面なし」は、床に分類された面が変換後のモデルにないという意味です。参照だけの面、分類されない面、調査範囲の外は変換されないため、現地に床がないとは言えません。</li>
</ul>
<ul class="legend">${Object.entries(CATEGORY).map(([category, name]) => html`<li><span class="key ${category}"></span>${name}</li>`)}
<li><span class="key hit"></span>止まる理由の部分</li><li><span class="key zone last"></span>最後に立てた身体</li><li><span class="key zone stopped"></span>立てない身体</li></ul>
<p class="tags">出典：${document.credit}　${document.source}　利用条件：${document.license}　station.glb SHA-256 ${model.sha256}</p></header>
<main><nav aria-label="切れ目候補"><ol>${sections.map(section => html`<li><a href="#break-${section.break}">#${section.break} ${label(section)}</a></li>`)}</ol></nav>
<div>${sections.length ? sections.map(section => article(section, document)) : html`<p>切れ目候補はありません。</p>`}</div></main></body></html>`.text + '\n';
}
