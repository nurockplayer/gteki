// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { assertPathWithinStore, ensurePrivateStore, writeJson } from './common.js';
import { LIST, readInputs, requireFields, requireOnly, TEXT, type Rule } from './floor-ocr.js';
import { MARKERS, readFileJson, requireNoFolder } from './floor-ocr-score.js';
import { pairOverlaps } from './floor-ocr-score-pairs.js';
import { entranceCandidates } from './floor-entrances.js';

type Mark = { id:string; a:number[]; b:number[] };
type Gap = { box:number[]; shopId:string; passageId:string };
const length = (p:number[],q:number[]) => Math.hypot(p[0]-q[0],p[1]-q[1]);

// The long axis through the middle of the wall, in original pixel-edge coordinates.
function axis({box:[x,y,w,h]}:Gap,i:number): Mark {
  const id = 'C'+(i+1);
  return w>h ? {id,a:[x,y+h/2],b:[x+w,y+h/2]} : {id,a:[x+w/2,y],b:[x+w/2,y+h]};
}

export function scoreOpenings(marks:Mark[], gaps:Gap[]) {
  const candidates = gaps.map(axis);
  const edges: {truth:number;reading:number;maxEndpointPx:number;centerPx:number;widthErrorPx:number}[] = [];
  for (const [truth,{a,b}] of marks.entries()) {
    const width = length(a,b);
    for (const [reading,{a:p,b:q}] of candidates.entries()) {
      const maxEndpointPx = Math.min(Math.max(length(a,p),length(b,q)),Math.max(length(a,q),length(b,p)));
      if (maxEndpointPx>16) continue;
      const along = p[0]===q[0] ? 1 : 0;
      const overlap = Math.min(q[along],Math.max(a[along],b[along]))-Math.max(p[along],Math.min(a[along],b[along]));
      const span = length(p,q);
      if (overlap<Math.max(span,width)/2 || Math.abs(a[along]-b[along])<width*Math.cos(Math.PI/12)) continue;
      const centerPx = Math.hypot(a[0]+b[0]-p[0]-q[0],a[1]+b[1]-p[1]-q[1])/2;
      edges.push({truth,reading,maxEndpointPx,centerPx,widthErrorPx:Math.abs(width-span)});
    }
  }
  // The existing maximum-cardinality solver calls its unit weight "iou".
  // Here it represents proximity, so a tie in count minimizes the total worst endpoint error.
  return [4,8,16].map(tolerancePx => {
    const eligible = edges.filter(e => e.maxEndpointPx<=tolerancePx);
    const lookup = new Map(eligible.map(e => [e.truth+':'+e.reading,e]));
    const pairs = pairOverlaps(eligible.map(({truth,reading,maxEndpointPx}) =>
      ({truth,reading,iou:1-maxEndpointPx/17}))).map(({truth,reading}) => {
      const {maxEndpointPx,centerPx,widthErrorPx} = lookup.get(truth+':'+reading)!;
      return {truth:marks[truth].id,candidate:candidates[reading].id,maxEndpointPx,centerPx,widthErrorPx};
    });
    const matched = new Set(pairs.map(p => p.truth)), used = new Set(pairs.map(p => p.candidate));
    const missed = marks.map(m => m.id).filter(id => !matched.has(id)), extra = candidates.map(c => c.id).filter(id => !used.has(id));
    const tp = pairs.length, fp = extra.length, fn = missed.length;
    const mean = (key:'centerPx'|'widthErrorPx') => tp ? pairs.reduce((sum,p)=>sum+p[key],0)/tp : null;
    return {tolerancePx,tp,fp,fn,precision:gaps.length?tp/gaps.length:null,recall:marks.length?tp/marks.length:null,
      f1:marks.length+gaps.length?2*tp/(marks.length+gaps.length):null,meanCenterPx:mean('centerPx'),
      meanWidthErrorPx:mean('widthErrorPx'),pairs,missed,extra};
  });
}

function exact(value:unknown,rules:Record<string,Rule>,name:string) {
  requireFields(value,rules,name);
  requireOnly(value as object,rules,name+'.','entrance-truth.json');
}

export function readEntranceTruth({floorId,plan,manifestSha256}: Awaited<ReturnType<typeof readInputs>>, value: unknown) {
  const truth = value as {status:string;edition:string;entrances:Mark[]};
  const same = (v:unknown):Rule => ['the expected binding or declaration', x => isDeepStrictEqual(v,x)];
  exact(value,{format:same('floor-entrances-truth/1'),floorId:same(floorId),planSha256:same(plan.sha256),manifestSha256:same(manifestSha256),
    status:['final or control',v => v==='final'||v==='control'],edition:TEXT,entrances:LIST,
    attested:same({blind:truth?.status==='final',complete:true}),geometry_status:same(MARKERS.geometry_status),
    navigation_use:same(MARKERS.navigation_use),routable:same(false)},'entrance-truth.json');
  const marks = truth.entrances, ids = new Set(), segments = new Set();
  const point:Rule = ['integer pixel coordinates within the plan',p => Array.isArray(p) && p.length===2 &&
    p.every(Number.isInteger) && p[0]>=0 && p[0]<=plan.width && p[1]>=0 && p[1]<=plan.height];
  for (const mark of marks) {
    exact(mark,{id:TEXT,a:point,b:point},'entrance');
    const key = [mark.a.join(','),mark.b.join(',')].sort().join('/');
    if (ids.has(mark.id) || segments.has(key) || !length(mark.a,mark.b)) throw Error('Duplicate or empty entrance');
    ids.add(mark.id);
    segments.add(key);
  }
  requireNoFolder([truth.edition,marks,plan.credit,plan.source,plan.license],'Truth or credits');
  return truth;
}

export async function floorEntrancesScore(manifest:string,truthPath:string,reportPath:string,savedPath?:string) {
  const inputs = await readInputs(manifest), {floorId,plan,manifestSha256} = inputs;
  const {value,sha256:truthSha256} = await readFileJson(truthPath,'entrance-truth.json');
  const truth = readEntranceTruth(inputs,value);
  const marks = truth.entrances;
  const run = await entranceCandidates(inputs,reportPath);
  const saved = savedPath ? await readFileJson(savedPath,'entrances.json') : null;
  if (saved && !isDeepStrictEqual(saved.value,run)) throw Error('entrances.json differs from this run');
  const scores = scoreOpenings(marks,run.entrances);
  const score = {format:'floor-entrances-score/1',...MARKERS,floorId,plan,manifestSha256,truthSha256,reportSha256:run.reportSha256,
    candidatesSha256:saved?.sha256??null,status:truth.status,edition:truth.edition,blindDeclared:truth.status==='final',
    marks,candidates:run.entrances.map((g,i)=>({...g,...axis(g,i)})),scores};
  const store = ensurePrivateStore(), parent = join(store,'out','floor-entrances-score');
  await mkdir(parent,{recursive:true});
  await assertPathWithinStore(store,parent);
  const output = await mkdtemp(join(parent,'plan-'));
  await writeJson(join(output,'score.json'),score);
  await writeFile(join(output,'score.html'),html(score,run.regions));
  return {output,floorId,status:score.status,scores:scores.map(({pairs,missed,extra,...summary})=>summary)};
}

function html(s:{floorId:string;edition:string;status:string;plan:{width:number;height:number};marks:Mark[];candidates:Mark[];
  scores:ReturnType<typeof scoreOpenings>},regions:{outer:number[][];holes:number[][][]}[]) {
  const esc = (v:string) => v.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  const pct = (v:number|null) => v===null?'—':(100*v).toFixed(1)+'%';
  const px = (v:number|null) => v===null?'—':v.toFixed(2);
  const row = (values:(string|number)[]) => '<tr>'+values.map(v=>'<td>'+v+'</td>').join('')+'</tr>';
  const links = (ids:string[],items:Mark[],prefix:string) => ids.map(id =>
    '<a href="#'+prefix+items.findIndex(item=>item.id===id)+'">'+esc(id)+'</a>').join('、') || '無';
  const layer = (items:Mark[],prefix:string) => items.map(({id,a,b},i) =>
    '<path id="'+prefix+i+'" d="M'+a+'L'+b+'"><title>'+esc(id)+' · '+a+' → '+b+'</title></path>').join('');
  const details = s.scores.map(r => `<details ${r.tolerancePx===8?'open':''}><summary>±${r.tolerancePx} px　·　${r.tp} 組配對</summary>
    <p>漏檢　${links(r.missed,s.marks,'t')}　　多檢　${links(r.extra,s.candidates,'c')}</p>
    <table><tr><th>標註</th><th>候選</th><th>中心偏差</th><th>寬度誤差</th><th>最大端點誤差</th></tr>
    ${r.pairs.map(p=>row([links([p.truth],s.marks,'t'),links([p.candidate],s.candidates,'c'),px(p.centerPx),px(p.widthErrorPx),px(p.maxEndpointPx)])).join('')}</table></details>`).join('');
  return `<!doctype html><html lang="zh-Hant"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline';base-uri 'none'">
<title>店舖入口評測 · GTEki</title><style>
body{max-width:1060px;margin:24px auto;padding:0 3%;background:#f1f5f7;color:#18354b;font:16px/1.6 system-ui;overflow-wrap:anywhere}
b{color:#006b61}h1{font-size:1.55rem;margin:6px 0}section,details{background:white;padding:16px;border:1px solid #cfdae1;border-radius:14px;margin:14px 0;overflow:auto}
table{width:100%;font-variant-numeric:tabular-nums;text-align:right;white-space:nowrap}th,td{padding:6px 9px;border-bottom:1px solid #dce5e9}
th{color:#446078;font-size:.9rem}small{color:#506577}svg{display:block;width:100%;max-height:50vh;margin-top:14px}
path{vector-effect:non-scaling-stroke}g path{stroke-width:6;stroke-linecap:round}g.c path{stroke-width:3;stroke-dasharray:5 5}
#truth:not(:checked)~svg .t path:not(:target),#found:not(:checked)~svg .c path:not(:target){display:none}
svg g path:target{stroke:#bb0750;stroke-width:9;stroke-dasharray:none}summary,label{cursor:pointer}a{color:#a5104a}
</style><b>GTEki　／　${s.status==='final'?'盲標評測 · 標註者聲明':'對照測試 · 非盲標'}</b>
<h1>店舖入口　${esc(s.floorId)}　${esc(s.edition)}</h1>標註 ${s.marks.length} 處　·　偵測 ${s.candidates.length} 處　·　原圖像素，禁止用於導航
<section><table><tr><th>端點容差</th><th>配對</th><th>漏檢</th><th>多檢</th><th>精確率</th><th>召回率</th><th>F1</th><th>平均中心偏差</th><th>平均寬度誤差</th></tr>
${s.scores.map(r=>row([r.tolerancePx+' px',r.tp,r.fn,r.fp,pct(r.precision),pct(r.recall),pct(r.f1),px(r.meanCenterPx),px(r.meanWidthErrorPx)])).join('')}</table>
<small>每個容差獨立一對一配對。誤差以配對成功的入口計算，單位 px。分母為零時顯示「—」。</small></section>
<section><input type="checkbox" id="truth" checked><label for="truth" style="color:#007564">標註實線</label>　
<input type="checkbox" id="found" checked><label for="found" style="color:#b84909">候選虛線</label>　<small>灰色為偵測區域。點選下方編號可標紅定位。</small>
<svg viewBox="0 0 ${s.plan.width} ${s.plan.height}" role="img" aria-label="店舖入口比對圖">
${regions.map(r=>'<path fill="#ecf1f4" fill-rule="evenodd" stroke="#a8b9c6" d="'+[r.outer,...r.holes].map(ring=>'M'+ring.join(' ')+'Z').join('')+'"/>').join('')}
<g class="t" stroke="#008574">${layer(s.marks,'t')}</g><g class="c" stroke="#fa7f19">${layer(s.candidates,'c')}</g></svg></section>
${details}<small>只評估開口幾何，未查證店舖身分與通行權限。UNVERIFIED · NOT_FOR_ROUTING · routable=false</small></html>`;
}
