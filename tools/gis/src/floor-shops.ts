// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { assertPathWithinStore, ensurePrivateStore, writeJson } from './common.js';
import { entranceCandidates } from './floor-entrances.js';
import { digest, readInputs, requireFields, requireOnly, TEXT, type Rule } from './floor-ocr.js';
import { MARKERS, readFileJson, requireNoFolder } from './floor-ocr-score.js';
import type { Ring } from './floor-regions-shapes.js';
import { hullOf, place, readRegistration } from './floor-register.js';
import { stationMesh } from './station-mesh.js';
import type { Point } from './station-types.js';

type Plan = Awaited<ReturnType<typeof entranceCandidates>>;
type Region = Plan['regions'][number];
type Pixel = Ring[number];
type Settings = {
  floorId: string; planSha256: string; baseM: number; wallHeightM: number; openingHeightM: number; source: string;
} & ({scaleMPerPx: number} | {stationDir: string; registrationManifest: string});

async function placement(path: string, { floorId, plan }: Plan) {
  const { value, sha256 } = await readFileJson(path, 'space.json');
  const positive: Rule = ['positive metres', v => typeof v === 'number' && Number.isFinite(v) && v > 0];
  const common = { floorId: TEXT, planSha256: TEXT, baseM: ['finite metres', Number.isFinite] as Rule,
    wallHeightM: positive, openingHeightM: positive, source: TEXT };
  requireFields(value, common, 'space.json');
  const spec = value as Settings;
  const fields: Record<string, Rule> = 'scaleMPerPx' in spec ? { scaleMPerPx: positive } : { stationDir: TEXT, registrationManifest: TEXT };
  requireFields(spec, fields, 'space.json');
  requireOnly(spec, { ...common, ...fields }, 'space.', 'space.json');
  const { baseM, wallHeightM, openingHeightM, source } = spec;
  requireNoFolder(source, 'space.source');
  if (floorId !== spec.floorId || plan.sha256 !== spec.planSha256) throw new Error('space.json must match the OCR floor and plan');
  if (openingHeightM >= wallHeightM) throw new Error('openingHeightM must be below wallHeightM');
  const registration = 'stationDir' in spec
    ? await readRegistration(resolve(dirname(path), spec.stationDir), resolve(dirname(path), spec.registrationManifest)) : null;
  if (registration && registration.status !== 'accepted') throw new Error('Registration rejected: ' + registration.reasons.join(', '));
  if (registration && (registration.floorId !== floorId || registration.plan.sha256 !== plan.sha256)) {
    throw new Error('Registration must match the OCR floor and plan');
  }
  const scaleMPerPx = 'scaleMPerPx' in spec ? spec.scaleMPerPx : registration!.scaleMPerPx;
  const transform = registration?.transform ?? { a: scaleMPerPx, b: 0, tx: 0, ty: 0 };
  // Same metric reach as the registration control points. Keep a model representable in float32.
  if (Math.max(plan.width, plan.height) * scaleMPerPx > 10000 || Math.max(Math.abs(baseM), Math.abs(baseM + wallHeightM)) > 10000)
    throw new Error('Check dimensions and scale. The plan exceeds 10 km');
  return { mode: registration ? 'station' : 'local', registration, transform, scaleMPerPx,
    baseM, wallHeightM, openingHeightM, source, spaceSha256: sha256 };
}

// Split at gap and neighbour endpoints before projecting. One wall can border two shops
// even if their traced sides only partly overlap. Hole rings get the same treatment.
function partitions(shops: Region[], entrances: Plan['entrances']) {
  type Event = { t: number; id: string; start: boolean; held: boolean };
  const lines = new Map<string, { vertical: boolean; fixed: number; events: Event[] }>();
  for (const { id, outer, holes } of shops) {
    const gaps = entrances.filter(e => e.shopId === id);
    for (const ring of [outer, ...holes]) ring.forEach(([x, y], i) => {
      const [u, v] = ring[(i+1) % ring.length], vertical = x === u, fixed = vertical ? x : y;
      const lo = Math.min(vertical ? y : x, vertical ? v : u), hi = Math.max(vertical ? y : x, vertical ? v : u);
      const key = (vertical ? 'x' : 'y') + fixed;
      if (!lines.has(key)) lines.set(key, { vertical, fixed, events: [] });
      const { events } = lines.get(key)!;
      const intervals: [number, number][] = [];
      for (const { box: [a, b, w, h] } of gaps) {
        const [s, t, depth, length] = vertical ? [a,b,w,h] : [b,a,h,w];
        // Either fill may reach into the ink band. Retain the two short jambs.
        if (fixed < s || fixed > s + depth || (depth > length && (fixed === s || fixed === s + depth))) continue;
        if (t < hi && t + length > lo) intervals.push([Math.max(t, lo), Math.min(t + length, hi)]);
      }
      const add = (from: number, to: number, held: boolean) => {
        if (to > from) events.push({ t: from, id, start: true, held }, { t: to, id, start: false, held });
      };
      let cursor = lo;
      for (const [a, b] of intervals.sort((a,b) => a[0]-b[0])) {
        add(cursor, a, false);
        add(Math.max(cursor, a), b, true);
        cursor = Math.max(cursor, b);
      }
      add(cursor, hi, false);
    });
  }
  const result: { a: Pixel; b: Pixel; owners: string[]; held: boolean }[] = [];
  for (const { vertical, fixed, events } of lines.values()) {
    const point = (t: number): Pixel => vertical ? [fixed,t] : [t,fixed];
    const active = new Map<string, boolean>();
    let previous = 0;
    for (const { t, id, start, held } of events.sort((a,b) => a.t-b.t || Number(a.start)-Number(b.start))) {
      if (t > previous && active.size) result.push({ a: point(previous), b: point(t), owners: [...active.keys()],
        held: active.size === 1 && active.values().next().value === true });
      if (start) active.set(id, held);
      else active.delete(id);
      previous = t;
    }
  }
  return result;
}

async function reconstruct(data: Plan, settings: Awaited<ReturnType<typeof placement>>, names: Map<number, string>) {
  const { registration, transform, scaleMPerPx, baseM, wallHeightM, openingHeightM } = settings;
  const inside = registration && hullOf(registration.residuals.filter(r => r.role === 'fit').map(r => r.pixel));
  const shops = data.regions.filter(r => r.classification.kind === 'shop');
  const lines = new Map(data.lines.map(line => [line.id, line]));
  const spaces = shops.map(({ id, lineIds, outer, area }) => {
    const { recordIndex } = lineIds.flatMap(key => lines.get(key)!.matches)[0];
    return { id, name: names.get(recordIndex)!, recordIndex, lineIds, areaM2: area * scaleMPerPx ** 2,
      extrapolated: inside ? !outer.every(inside) : null,
      entrances: data.entrances.filter(e => e.shopId === id).map(e => ({ ...e, widthM: e.widthPx * scaleMPerPx })) };
  });
  const collisions: { role: 'wall' | 'held' | 'lintel'; owners: string[]; a: {x:number;y:number}; b: {x:number;y:number};
    zMin: number; zMax: number }[] = [];
  if (!spaces.length) return { spaces, collisions, model: null };
  const { floorId, plan, directory, manifestSha256, reportSha256 } = data;
  const mesh = stationMesh({ ...MARKERS, floorId, plan, directory, manifestSha256, reportSha256, ...settings,
    door: 'Unverified opening candidates. Keep all door faces as blockers.' });
  const feature = (id: string, name: string | null, type: string) => ({ id, name, type, parent: null });
  const byId = new Map(spaces.map(s => [s.id, feature(s.id, s.name, 'shop')]));
  const xyz = (p: Pixel, z: number): Point => [...place(transform, p), z];
  for (const region of data.regions) {
    const { id, outer, holes, classification } = region;
    if (!byId.has(id) && classification.reason !== 'passage') continue;
    const rings = [outer, ...holes].map(r => [...r, r[0]].reverse().map(p => xyz(p, baseM)));
    mesh.add({ kind: 'floor', rings, feature: byId.get(id) ?? feature(id, null, 'passage') });
  }
  for (const { a, b, owners, held } of partitions(shops, data.entrances)) {
    const [x,y] = place(transform,a), [u,v] = place(transform,b);
    const panel = (role: 'wall' | 'held' | 'lintel', zMin: number, zMax: number) => {
      collisions.push({ role, owners, a: {x,y}, b: {x:u,y:v}, zMin, zMax });
      mesh.add({ kind: role === 'held' ? 'door' : 'wall', feature: byId.get(owners[0]),
        rings: [[[x,y,zMin],[u,v,zMin],[u,v,zMax],[x,y,zMax],[x,y,zMin]]] });
    };
    if (held) {
      panel('held', baseM, baseM + openingHeightM);
      panel('lintel', baseM + openingHeightM, baseM + wallHeightM);
    } else panel('wall', baseM, baseM + wallHeightM);
  }
  const { glb, stats, spans, features } = await mesh.finish();
  if (stats.rejected || stats.degenerate || stats.duplicates || !stats.floor || !stats.wall)
    throw new Error('Cannot preserve shop faces at this scale: ' + JSON.stringify(stats));
  const bytes = Buffer.from(glb);
  return { spaces, collisions, stats, spans, features, bytes, model: {file:'shops.glb', sha256:digest(bytes), bytes:bytes.length} };
}

export async function buildShops(inputs: Awaited<ReturnType<typeof readInputs>>, report: string, spec: string) {
  const data = await entranceCandidates(inputs, report);
  const settings = await placement(spec, data);
  const names = new Map(inputs.shops.map(({recordIndex, shop}) => [recordIndex, shop.name_ja]));
  const { bytes, ...built } = await reconstruct(data, settings, names);
  const result = { ...data, format:'floor-shops/1', ...settings, ...built };
  return { result, bytes };
}

export async function floorShops(manifest: string, report: string, spec: string, viewer = false) {
  const inputs = await readInputs(manifest);
  const { result, bytes } = await buildShops(inputs, report, spec);
  const store = ensurePrivateStore(), parent = join(store, 'out', 'floor-shops');
  await mkdir(parent, { recursive: true });
  await assertPathWithinStore(store, parent);
  const output = await mkdtemp(join(parent, 'plan-'));
  await writeJson(join(output, 'shops.json'), result);
  if (bytes) {
    await writeFile(join(output, 'shops.glb'), bytes);
    if (viewer) await writeFile(join(output, 'index.html'), await inspectionPage(result, bytes));
  }
  return { output, floorId:result.floorId, mode:result.mode, shops:result.spaces.length, entrances:result.entrances.length,
    review:result.regions.filter(r => r.classification.kind === 'review').length, model:result.model, viewer:!!bytes && viewer, ...MARKERS };
}

async function inspectionPage(result: object, bytes: Buffer) {
  const { build } = await import('esbuild');
  const dir = import.meta.dirname;
  const bundle = await build({ entryPoints:[join(dir,'floor-shops-view.js')], bundle:true, write:false,
    minify:true, platform:'browser', format:'iife', legalComments:'inline' });
  const template = await readFile(join(dir,'floor-shops-view.html'),'utf8');
  const license = await readFile(join(dir,'../node_modules/three/LICENSE'),'utf8');
  const payload = JSON.stringify({ report:result, model:bytes.toString('base64') }).replaceAll('<','\\u003c');
  return template.replace('<!--viewer-->', () => '<!--' + license + '--><script>window.shopData=' + payload + ';\n' +
    bundle.outputFiles[0].text.replace(/<\/script/gi,'<\\/script') + '</script>');
}
