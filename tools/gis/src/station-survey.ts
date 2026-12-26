// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

import { parse } from 'csv-parse/sync';

type Target = {id:string; floorId:string; x:number; y:number; edges:string[]};
type Station = {id:string; graphSha256:string};
const fields=['實測高度 m','高程基準','測量誤差 m','來源文件與定位','來源授權','測量日期及時區'];

export function surveySheet(station:Station, targets:Target[]) {
  const rows=[
    ['車站 ID','路網 SHA256','節點','樓層 ID','東 m','北 m','連接 ID',...fields],
    ...targets.map(p=>[station.id,station.graphSha256,p.id,p.floorId,p.x,p.y,p.edges.join(' / '),...fields.map(()=>'')]),
  ];
  return '\uFEFF'+rows.map(row=>row.map(v=>'"'+String(v).replaceAll('"','""')+'"').join(',')).join('\r\n')+'\r\n';
}

function metres(s:string, row:number) {
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(s) || !Number.isFinite(Number(s))) {
    throw new Error('Invalid metres on survey row '+row);
  }
  return Number(s);
}

// The original E27 worksheet has no digest. Check its node, coordinates and incident edges too.
export function surveyReadings(station:Station, targets:Target[], csv:Buffer) {
  const [header,...rows]:string[][]=parse(csv,{bom:true,skip_empty_lines:true,trim:true});
  if (!header || new Set(header).size!==header.length ||
    !['節點','東 m','北 m',...fields].every(k=>header.includes(k))) throw new Error('Invalid survey CSV header');
  return rows.flatMap((cells,i)=>{
    const row=i+2, get=(key:string)=>cells[header.indexOf(key)]?.trim();
    const id=get('節點'), x=metres(get('東 m'),row), y=metres(get('北 m'),row);
    const matches=targets.filter(p=>(!id || id===p.id) && Math.hypot(x-p.x,y-p.y)<=0.01 &&
      (get('樓層 ID')===undefined || get('樓層 ID')===p.floorId));
    const p=matches[0];
    if (matches.length!==1 || (get('車站 ID')!==undefined && get('車站 ID')!==station.id) ||
        (get('路網 SHA256')!==undefined && get('路網 SHA256')!==station.graphSha256) ||
        (get('連接 ID')!==undefined && get('連接 ID').split(' / ').sort().join(' / ')!==[...p.edges].sort().join(' / '))) {
      throw new Error('Unmatched, ambiguous or stale landing on survey row '+row);
    }
    const values=fields.map(get);
    if (values.every(v=>!v)) return [];
    const [height,datum,bound,source,license,measuredAt]=values;
    if (values.some(v=>!v) || !/^(?:EPSG:6697|LOCAL:[^\s]+)$/.test(datum) ||
        !/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)$/.test(measuredAt) ||
        !Number.isFinite(Date.parse(measuredAt)) || metres(bound,row)<0) throw new Error('Invalid survey reading on row '+row);
    return [{id:p.id,row,x,y,heightM:metres(height,row),datum,errorM:metres(bound,row),source,license,measuredAt}];
  });
}
