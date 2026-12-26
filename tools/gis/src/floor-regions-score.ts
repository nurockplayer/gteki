// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { assertPathWithinStore, ensurePrivateStore, writeJson } from './common.js';
import { LIST, readInputs, requireFields, requireOnly, TEXT, type Rule } from './floor-ocr.js';
import { MARKERS, readFileJson, requireNoFolder } from './floor-ocr-score.js';
import { pairOverlaps, type Pair } from './floor-ocr-score-pairs.js';
import { classifyRegions } from './floor-regions-classify.js';
import { regionCandidates } from './floor-regions.js';
import { visitRegion, type Ring } from './floor-regions-shapes.js';

type Region = { id: string; outer: Ring; holes: Ring[] };
type Point = Ring[number];

function exact(value: unknown, rules: Record<string, Rule>, name: string) {
  requireFields(value, rules, name);
  requireOnly(value as object, rules, name + '.', 'region-truth.json');
}

function validate({ outer, holes, id }: Region, width: number, height: number) {
  const fail = () => { throw new Error('Invalid outline or hole in ' + id); };
  const turn = ([x,y]: Point, [u,v]: Point, [a,b]: Point) => (u-x)*(b-y) - (v-y)*(a-x);
  const intersects = (a: Point, b: Point, c: Point, d: Point) =>
    [0,1].every(i => Math.max(a[i],b[i]) >= Math.min(c[i],d[i]) && Math.max(c[i],d[i]) >= Math.min(a[i],b[i])) &&
    turn(a,b,c)*turn(a,b,d) <= 0 && turn(c,d,a)*turn(c,d,b) <= 0;
  const inside = ([x,y]: Point, ring: Ring) => {
    let odd = false;
    ring.forEach(([a,b], i) => {
      const [u,v] = ring[(i+1)%ring.length];
      if ((b>y) !== (v>y) && x < a + (y-b)*(u-a)/(v-b)) odd = !odd;
    });
    return odd;
  };
  const rings = [outer, ...holes];
  for (const [k, ring] of rings.entries()) {
    if (!Array.isArray(ring) || ring.length < 3 || ring.some(p => !Array.isArray(p) || p.length !== 2 ||
      !p.every(Number.isInteger) || p[0]<0 || p[1]<0 || p[0]>width || p[1]>height)) fail();
    for (const [i,a] of ring.entries()) {
      const b = ring[(i+1)%ring.length], c = ring[(i+2)%ring.length];
      if (a[0]===b[0] && a[1]===b[1] || !turn(a,b,c) && (b[0]-a[0])*(c[0]-b[0])+(b[1]-a[1])*(c[1]-b[1]) < 0) fail();
      for (let j=i+2; j<ring.length; j++) {
        if ((i || j+1<ring.length) && intersects(a,b,ring[j],ring[(j+1)%ring.length])) fail();
      }
      for (let j=0; j<k; j++) {
        const other = rings[j];
        if (other.some((p,n) => intersects(a,b,p,other[(n+1)%other.length]))) fail();
      }
    }
    if (k && !inside(ring[0],outer)) fail();
    for (let j=1; j<k; j++) if (inside(ring[0],rings[j]) || inside(rings[j][0],ring)) fail();
  }
}

type Classes = ReturnType<typeof classifyRegions>;
export function measure(marks: Region[], regions: Region[], width: number, height: number, classes?: Classes) {
  const map = new Uint32Array(width*height);
  const ids = new Set<string>();
  const areas = marks.map((mark, index) => {
    exact(mark, {id:TEXT, outer:LIST, holes:LIST}, 'regions['+index+']');
    if (ids.has(mark.id)) throw new Error('Duplicate truth id');
    ids.add(mark.id);
    validate(mark, width, height);
    return visitRegion(mark, width, offset => {
      if (map[offset]) throw new Error('Overlapping truth regions at ' + mark.id);
      map[offset] = index+1;
    });
  });
  const edges: Pair[] = [];
  regions.forEach((region, reading) => {
    const counts = new Map<number,number>();
    const area = visitRegion(region, width, offset => {
      const i = map[offset]-1;
      if (i>=0) counts.set(i, (counts.get(i) ?? 0)+1);
    });
    for (const [truth, shared] of counts) edges.push({truth, reading, iou:shared/(areas[truth]+area-shared)});
  });
  edges.sort((a,b) => a.truth-b.truth || a.reading-b.reading);
  const identify = ({truth, reading, iou}: Pair) => ({truth:marks[truth].id, candidate:regions[reading].id, iou});
  // Re-solve each subset from all overlaps, including edges displaced in the baseline assignment.
  const match = (included: Set<string>) => [.5,.75,.9].map(threshold => {
    const pairs = pairOverlaps(edges.filter(edge => edge.iou >= threshold && included.has(regions[edge.reading].id))).map(identify);
    const t = new Set(pairs.map(p => p.truth)), r = new Set(pairs.map(p => p.candidate));
    const missed = marks.map(m => m.id).filter(id => !t.has(id)), extra = [...included].filter(id => !r.has(id));
    const tp = pairs.length, fp = extra.length, fn = missed.length;
    return {threshold, tp, fp, fn, precision:included.size ? tp/included.size : null, recall:marks.length ? tp/marks.length : null,
      f1:marks.length+included.size ? 2*tp/(marks.length+included.size) : null,
      meanIoU:tp ? pairs.reduce((sum,p) => sum+p.iou,0)/tp : null, pairs, missed, extra};
  });
  const scores = match(new Set(regions.map(r => r.id))), overlaps = edges.map(identify);
  if (!classes) return { scores, overlaps };
  const eligible = (includeReview: boolean) => new Set(classes.regions.filter(({classification:{kind}}) =>
    kind === 'shop' || includeReview && kind === 'review').map(r => r.id));
  return { scores, overlaps, classified: { retained:match(eligible(true)), shopsOnly:match(eligible(false)) } };
}

export function readRegionTruth({floorId,plan,manifestSha256}: Awaited<ReturnType<typeof readInputs>>, value: unknown) {
  const truth = value as {edition:string; regions:Region[]; status:string};
  const same = (v: unknown): Rule => ['the expected binding or declaration', x => isDeepStrictEqual(x,v)];
  exact(value, {
    format:same('floor-regions-truth/1'), status:['final or control, never draft', v => v==='final' || v==='control'],
    floorId:same(floorId), manifestSha256:same(manifestSha256), planSha256:same(plan.sha256),
    edition:TEXT, regions:LIST, attested:same({blind:truth?.status==='final',complete:true}),
    geometry_status:same(MARKERS.geometry_status), navigation_use:same(MARKERS.navigation_use), routable:same(false),
  }, 'region-truth.json');
  requireNoFolder([truth.edition,truth.regions,plan.source,plan.credit,plan.license], 'Truth or credits');
  return truth;
}

export async function floorRegionsScore(manifest: string, truthPath: string, reportPath: string, savedPath?: string) {
  const inputs = await readInputs(manifest), {floorId, plan, manifestSha256} = inputs;
  const {value, sha256:truthSha256} = await readFileJson(truthPath,'region-truth.json');
  const truth = readRegionTruth(inputs,value);
  const detected = await regionCandidates(inputs, reportPath);
  const saved = savedPath ? await readFileJson(savedPath,'region-candidates.json') : null;
  let classes: Classes | undefined;
  if (saved && (saved.value as {format?:string} | null)?.format === 'floor-regions-classes/1') {
    classes = classifyRegions(detected, inputs.pixels);
    if (!isDeepStrictEqual(saved.value, classes)) throw new Error('region-classes.json differs from this run');
  } else if (saved && !isDeepStrictEqual(saved.value, detected)) throw new Error('region-candidates.json differs from this run');
  const {width,height} = plan, {regions} = detected;
  const { scores, overlaps, classified } = measure(truth.regions,regions,width,height,classes);
  const score = {format:'floor-regions-score/1', ...MARKERS, floorId, plan, manifestSha256, truthSha256, reportSha256:detected.reportSha256,
    candidatesSha256:classes ? null : saved?.sha256 ?? null, status:truth.status, edition:truth.edition, truthCount:truth.regions.length,
    candidateCount:regions.length, scores, overlaps,
    ...(classified && saved ? {classified:{ sha256:saved.sha256, ...classified }} : {})};
  const store = ensurePrivateStore(), parent = join(store,'out','floor-regions-score');
  await mkdir(parent,{recursive:true});
  await assertPathWithinStore(store,parent);
  const output = await mkdtemp(join(parent,'plan-'));
  await writeJson(join(output,'score.json'),score);
  await writeFile(join(output,'score.html'),html(score,truth.regions,regions));
  return {output, floorId, status:score.status, scores:score.scores.map(({threshold,tp,fp,fn,f1}) => ({threshold,tp,fp,fn,f1}))};
}

function html(score: ReturnType<typeof measure> & {floorId:string; edition:string; status:string; plan:{width:number;height:number}}, marks:Region[], regions:Region[]) {
  const escape = (s:string) => s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  const pct = (n:number|null) => n===null ? '—' : (100*n).toFixed(1)+'%';
  const markIds = new Map(marks.map(({id},i) => [id,'mark-'+i]));
  const regionIds = new Map(regions.map(({id},i) => [id,'region-'+i]));
  const outline = (ids: Map<string,string>) => ({id,outer,holes}: Region) =>
    '<path id="'+ids.get(id)+'" d="'+[outer,...holes].map(ring => 'M'+ring.join(' ')+'Z').join('')+'"><title>'+escape(id)+'</title></path>';
  const rows = (scores: typeof score.scores) => scores.map(s => '<tr>'+[pct(s.threshold),s.tp,s.fn,s.fp,pct(s.precision),pct(s.recall),pct(s.f1),pct(s.meanIoU)]
    .map(value => '<td>'+value+'</td>').join('')+'</tr>');
  const heading = (name:string) => '<tr><th colspan="8" style="text-align:left;background:#e5f3f2;color:#155553">'+name+'</th></tr>';
  const comparison = score.classified ? heading('排除非店舖，保留待核對') +
    rows(score.classified.retained).join('') + heading('僅店舖候選') +
    rows(score.classified.shopsOnly).join('') : '';
  const details = score.scores.map(s => {
    const names = (list:string[], ids: Map<string,string>) => list.map(id =>
      '<a href="#'+ids.get(id)+'">'+escape(id)+'</a>').join('、') || '無';
    return '<details><summary>IoU ≥ '+pct(s.threshold)+' · '+s.tp+' 組配對</summary><p>漏檢　'+names(s.missed,markIds)+
      '</p><p>多檢　'+names(s.extra,regionIds)+'</p><ol>'+s.pairs.map(p => '<li>'+escape(p.truth)+' ↔ '+escape(p.candidate)+'　'+pct(p.iou)+'</li>').join('')+'</ol></details>';
  });
  return `<!doctype html><html lang="zh-Hant"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline';base-uri 'none'">
<title>店界評測</title><style>
body{margin:4vw auto;padding:0 4vw;max-width:980px;color:#193148;background:#f2f5f7;font:16px/1.6 system-ui;overflow-wrap:anywhere}
h1{font-size:1.55rem}section,details{background:white;border:1px solid #cfd9df;border-radius:12px;margin:12px 0;padding:14px;overflow:auto}
table{width:100%;white-space:nowrap;text-align:right;font-variant-numeric:tabular-nums}td,th{padding:.5em;border-bottom:1px solid #dee4ea}
summary,label{cursor:pointer}svg{width:100%;margin-top:12px;max-height:65vh}path{vector-effect:non-scaling-stroke;stroke-width:2;fill-rule:evenodd;fill-opacity:.09}
#t:not(:checked)~svg .truth path:not(:target),#r:not(:checked)~svg .regions path:not(:target){display:none}
path:target{stroke:#a90648;stroke-width:4;stroke-dasharray:none;fill:#de1860;fill-opacity:.45}a{color:#a90648}
</style><b>GTEki　／　${score.status==='final'?'盲標評測':'對照測試 · 非盲標'}</b>
<h1>${escape(score.floorId)}　${escape(score.edition)}</h1>標註 ${marks.length} 間 · 偵測 ${regions.length} 區 · 僅限原圖像素，禁止用於導航
<section><table><thead><tr><th>門檻</th><th>配對</th><th>漏檢</th><th>多檢</th><th>精確率</th><th>召回率</th><th>F1</th><th>配對平均 IoU</th></tr></thead>
<tbody>${score.classified ? heading('全部區域') : ''}${rows(score.scores).join('')}${comparison}</tbody></table>每個門檻獨立配對。分母為零時顯示「—」。展開下方清單，點選漏檢或多檢編號可在圖上標紅。</section>
${score.classified ? '<p>下方圖面與錯誤清單保留全部原始區域。分類不會改寫標註或刪除候選。</p>' : ''}<section><input type="checkbox" id="t" checked><label for="t" style="color:#006558">標註實線</label>　
<input type="checkbox" id="r" checked><label for="r" style="color:#b33e0d">候選虛線</label>
<svg role="img" aria-label="店界重疊圖" viewBox="0 0 ${score.plan.width} ${score.plan.height}">
<g class="truth" stroke="#007b70" fill="#007b70">${marks.map(outline(markIds)).join('')}</g>
<g class="regions" stroke="#df5317" fill="#df5317" stroke-dasharray="6 4">${regions.map(outline(regionIds)).join('')}</g></svg></section>
${details.join('')}<small>UNVERIFIED · NOT_FOR_ROUTING · 僅供本機核對</small></html>`;
}
