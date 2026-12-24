// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

// One self-contained page in Traditional Chinese for a score of floor-ocr-score.ts. It has no script and loads nothing.

import type { Box } from './floor-ocr-regions.js';
import type { Score } from './floor-ocr-score.js';

/** Markup that is safe to insert. Every other value in an html`` template is escaped, the texts of a plan above all. */
class Markup { constructor(readonly text: string) {} }
const render = (value: unknown): string => value instanceof Markup ? value.text : Array.isArray(value) ? value.map(render).join('')
  : String(value).replace(/[&<>"']/g, character => `&#${character.charCodeAt(0)};`);
const html = (strings: TemplateStringsArray, ...values: unknown[]) => new Markup(strings.reduce((text, part, i) => text + render(values[i - 1]) + part));

const SHOP = {
  correct: '正確', false: '錯誤建議', 'one-of-several': '只建議了多筆可接受紀錄中的一筆', 'candidates-same': '候選和標註相同',
  'candidates-partial': '候選只有部分符合', 'candidates-wrong': '候選全錯', missed: '沒有建議',
};
const STYLE = `
:root{color-scheme:light;font:15px/1.6 system-ui,sans-serif;color:#191919;background:#fff}
body{margin:0 auto;max-width:1200px;padding:16px 20px;overflow-wrap:anywhere}
h1{font-size:22px;margin:0 0 4px}h2{font-size:18px;margin:28px 0 6px}p{margin:4px 0}ul{margin:4px 0;padding-left:20px}.quiet,caption{color:#666}
dl{display:grid;grid-template-columns:auto 1fr;gap:2px 16px;margin:8px 0}dt{color:#666}dd{margin:0}
.scroll{overflow-x:auto}table{border-collapse:collapse;width:100%}caption{text-align:left}
th,td{text-align:left;vertical-align:top;padding:4px 12px 4px 0;border-bottom:1px solid #e7e7e7}.number{white-space:nowrap;font-variant-numeric:tabular-nums}`;

const percent = ({ count, of, rate }: { count: number; of: number; rate: number | null }) => `${rate === null ? '無法計算' : (100 * rate).toFixed(1) + '%'}（${count} / ${of}）`;
const numbers = (box: Box | undefined) => html`<td class="number">${box?.join(', ') ?? '—'}</td>`;
const words = (line: { id: string; text: string } | undefined) => html`<td>${line ? html`<bdi lang="ja">${line.text}</bdi><br/><span class="quiet">${line.id}</span>` : '—'}</td>`;

export function scoreHtml(score: Score): string {
  const { floorId, plan, directory, edition, area, engine, inputs, method, lines, characters, shops, pairs, missed, extra } = score;
  const troubled = pairs.filter(({ text, shop }) => text === 'different' || shop !== null && shop !== 'correct' && shop !== 'candidates-same');
  const rows = [
    ...troubled.map(pair => ({ ...pair, kind: pair.text === 'different' ? '讀錯' : '店名不符' })),
    ...missed.map(row => ({ ...row, kind: '漏讀', reading: undefined, iou: undefined })), ...extra.map(row => ({ ...row, kind: '多讀', truth: undefined, iou: undefined })),
  ];
  const place = directory && [directory.station, directory.store, directory.buildingId ?? '未記錄建築', directory.floor_label].join('・');
  return '<!DOCTYPE html>\n' + html`<html lang="zh-Hant"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"/><title>${floorId} 文字辨識評分 · GTEki</title><style>${new Markup(STYLE)}</style></head>
<body><header><h1>${floorId} 文字辨識評分</h1>
<p class="quiet">${score.navigation_use} · ${score.geometry_status} · routable: ${score.routable}</p>
<p>這一頁只比較一張圖上人工標註的文字和辨識結果。它不證明店家、位置或路線，也不代表其他圖面會有一樣的結果。</p></header>
<h2>範圍</h2><dl>
<dt>圖面版本</dt><dd>${edition}</dd>
<dt>評分區域</dt><dd>[${area.join(', ')}]，原圖 ${plan.width} × ${plan.height} 像素</dd>
<dt>名錄範圍</dt><dd>${place ?? '沒有使用名錄'}</dd>
<dt>辨識引擎</dt><dd>${engine.name}，版本 ${engine.revision}，${engine.languages.join('、')}</dd>
<dt>標註者聲明</dt><dd>標註時沒看過辨識結果，並標完區域內所有看得清楚的文字。這是標註者自己的聲明，程式沒有驗證。</dd>
<dt>出處</dt><dd>${plan.source}；${plan.credit}；${plan.license}</dd></dl>
<h2>文字</h2><dl>
<dt>標註／讀到</dt><dd>${lines.references} 行／${lines.predictions} 行</dd>
<dt>配對／漏讀／多讀</dt><dd>${lines.matched}／${lines.missed}／${lines.extra}</dd>
<dt>找到位置的精確率</dt><dd>${percent(lines.precision)}</dd><dt>找到位置的召回率</dt><dd>${percent(lines.recall)}</dd><dt>找到位置的 F1</dt><dd>${percent(lines.f1)}</dd>
<dt>整行正確，占全部標註</dt><dd>${percent(lines.exactOfAll)}</dd><dt>整行正確，只看已配對</dt><dd>${percent(lines.exactOfMatched)}</dd>
<dt>一字不差</dt><dd>${lines.exactRaw} 行（全半形、大小寫和空白也相同）</dd>
<dt>字元錯誤率</dt><dd>${percent(characters.errorRate)}：讀錯 ${characters.inPairs}、漏讀 ${characters.missed}、多讀 ${characters.extra}。多讀很多時會超過 100%。</dd>
<dt>不計分</dt><dd>區域外 ${lines.outside} 行，跨過區域邊界 ${lines.crossing} 行</dd></dl>
<h2>店名</h2><dl>
<dt>標註的店名</dt><dd>對應一筆紀錄 ${shops.references.unique}，可接受多筆 ${shops.references.ambiguous}，名錄沒有 ${shops.references.unlisted}</dd>
<dt>單一建議的精確率</dt><dd>${percent(shops.precision)}</dd><dt>單一建議的召回率</dt><dd>${percent(shops.recall)}</dd>
<dt>錯誤建議</dt><dd>${shops.falseSuggestions}</dd><dt>只建議多筆之一</dt><dd>${shops.suggestedForAmbiguous}（不算正確，也不算錯誤）</dd>
<dt>多筆候選</dt><dd>${shops.candidateSets.total}：和標註相同 ${shops.candidateSets.same}、部分符合 ${shops.candidateSets.partial}、全錯 ${shops.candidateSets.wrong}</dd>
<dt>沒提到正確紀錄的店名</dt><dd>對應一筆的 ${shops.missed.unique}，可接受多筆的 ${shops.missed.ambiguous}</dd></dl>
<h2>錯誤明細</h2>${rows.length ? html`<div class="scroll"><table><caption>方框是原圖像素 [左, 上, 寬, 高]。「紀錄」是 directory.json 的 records 編號，從 0 開始。完整的逐行結果在 score.json。</caption>
<thead><tr><th>類型</th><th>應為</th><th>讀成</th><th>標註方框</th><th>讀到的方框</th><th>IoU</th><th>錯字數</th><th>店名</th></tr></thead>
<tbody>${rows.map(({ kind, truth, reading, iou, characterErrors, shop }) => html`<tr><td>${kind}</td>${words(truth)}${words(reading)}${numbers(truth?.box)}${numbers(reading?.box)}<td class="number">${iou?.toFixed(3) ?? '—'}</td><td class="number">${characterErrors}</td>
<td>${shop ? html`${SHOP[shop]}<br/><span class="quiet">應為紀錄 ${truth?.records?.join(', ') || '無'}，建議 ${reading?.records.join(', ') || '無'}</span>` : '—'}</td></tr>`)}</tbody></table></div>` : html`<p>沒有錯誤。</p>`}
<h2>怎麼讀這些數字</h2><ul>
<li>配對只看方框位置：一對一，IoU 至少 ${method.minIou}，先求最多對，再求總重疊最大。文字、信心和店名都不影響配對。</li>
<li>「找到位置」不表示讀對。讀錯的字仍算找到位置，但整行不正確。</li>
<li>比對文字時不計全半形、大小寫和空白的差別。</li>
<li>每個印刷行分開計分。店名印成兩行時，兩行各算一行，不會合起來比對。</li>
<li>分母是 0 的比率寫「無法計算」。這裡沒有總分。</li></ul>
<h2>輸入檔的 SHA-256</h2><dl><dt>ocr.json</dt><dd>${inputs.manifestSha256}</dd><dt>truth.json</dt><dd>${inputs.truthSha256}</dd><dt>ocr-report.json</dt><dd>${inputs.reportSha256}</dd>
<dt>圖面</dt><dd>${inputs.planSha256}</dd><dt>directory.json</dt><dd>${inputs.directorySha256 ?? '沒有使用'}</dd></dl></body></html>`.text + '\n';
}
