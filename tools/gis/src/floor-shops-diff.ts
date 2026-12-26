// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

import type { ShopScore } from './floor-shops-score.js';

type Metric = 'missedShop' | 'extraShop' | 'areaPercent' | 'wallM' | 'extrapolated' |
  'missedOpening' | 'extraOpening' | 'missingFace' | 'centerM' | 'widthM' | 'falseOpen' | 'falseBlocked';
type Check = {metric:Metric; id:string; direction?:'forward'|'reverse'; value:number|null; limit:number};

// Matched measurements follow the annotation, never a detector's candidate number.
// An unmatched candidate has no truth id. Track its actual pixel footprint instead.
function checks(s:ShopScore) {
  const result = new Map<string,Check>();
  function put(metric:Metric,id:string,value:number|null,limit=0,direction?:Check['direction'],key:unknown=id) {
    result.set(JSON.stringify([metric,key,direction]),{metric,id,direction,value,limit});
  }
  for (const id of s.shops.missed) put('missedShop',id,1);
  for (const p of s.shops.pairs) {
    put('missedShop',p.truth,0);
    put('areaPercent',p.truth,p.areaErrorPercent,s.limits.areaPercent);
    put('wallM',p.truth,p.wall.maxM,s.limits.wallM);
    put('extrapolated',p.truth,Number(!!p.extrapolated));
  }
  const extraShops = new Set(s.shops.extra);
  for (const p of s.shapes) if (extraShops.has(p.id)) put('extraShop',p.id,1,0,undefined,[p.outer,p.holes]);
  for (const id of s.openings.missed) put('missedOpening',id,1);
  for (const p of s.openings.pairs) {
    put('missedOpening',p.truth,0);
    put('missingFace',p.truth,Number(p.centerM==null));
    if (p.centerM!=null && p.widthErrorM!=null) {
      put('centerM',p.truth,p.centerM,s.limits.centerM);
      put('widthM',p.truth,p.widthErrorM,s.limits.widthM);
    }
  }
  const extraOpenings = new Set(s.openings.extra);
  for (const p of s.gaps) if (extraOpenings.has(p.id)) put('extraOpening',p.id,1,0,undefined,p.box);
  s.access.tests.forEach((p,i) => put(p.expect==='blocked'?'falseOpen':'falseBlocked',p.id,
    p.observed==null ? null : Number(p.observed!==p.expect),0,i%2?'reverse':'forward'));
  return result;
}

export function compareFloors(before:ShopScore,after:ShopScore) {
  const old = checks(before), current = checks(after);
  const changes = [];
  let regressed = false;
  for (const key of new Set([...old.keys(),...current.keys()])) {
    const a = old.get(key), b = current.get(key);
    const {metric,id,direction,limit} = (b ?? a)!;
    const extra = metric==='extraShop' || metric==='extraOpening';
    // A dropped measurement is not a correction. Its missing shop, opening or guard
    // is already a separate check. Only unmatched extras use absence as zero.
    if (!b && !extra) continue;
    const from = a ? a.value : extra ? 0 : null;
    const to = b ? b.value : 0;
    if (from===to) continue;
    const bad = from!=null && from>limit;
    const change = to==null ? 'lost' :
      to>limit ? !bad ? 'new' : to>from ? 'worse' : 'reduced' :
      bad ? 'fixed' : a && from==null ? 'restored' : null;
    if (!change) continue;
    if (change==='new' || change==='worse' || change==='lost') regressed=true;
    changes.push({metric,id,direction,change,before:from,after:to,limit});
  }
  const change = regressed ? 'regressed' : changes.length ? 'improved' : 'unchanged';
  return {change,changes} as const;
}
