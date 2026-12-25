// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

import { mkdir, mkdtemp } from 'node:fs/promises';
import { join } from 'node:path';
import { assertPathWithinStore, ensurePrivateStore, writeJson } from './common.js';
import { readInputs, type Pixels } from './floor-ocr.js';
import { fold } from './floor-ocr-regions.js';
import { regionCandidates } from './floor-regions.js';
import { visitRegion, type Ring } from './floor-regions-shapes.js';

type Candidates = Awaited<ReturnType<typeof regionCandidates>>;
type Region = Candidates['regions'][number];
type Kind = 'shop' | 'non-shop' | 'review';
interface Decision { kind: Kind; reason: string; explanation: string; parentId?: string }

// Whole labels only. In particular, 出口珈琲 and a shop with "WC" in its name are not directions.
const labels = new Map<string, string>();
for (const [reason, names] of Object.entries({
  passage: ['通路','連絡通路','自由通路','地下通路','連絡口','コンコース','走道','通道','corridor','passage','walkway','concourse'],
  courtyard: ['中庭','吹抜','吹抜け','吹き抜け','アトリウム','courtyard','atrium'],
  facility: ['トイレ','お手洗い','化粧室','多目的トイレ','廁所','WC','toilet','toilets','restroom','階段','エレベーター',
    'エスカレーター','電梯','手扶梯','樓梯','stairs','elevator','escalator','改札口','改札','coin lockers','コインロッカー'],
  sign: ['凡例','案内板','フロアガイド','現在地','圖例','指示牌','legend','you are here','floor guide'],
  access: ['入口','出口','出入口','非常口','東口','西口','南口','北口','入口専用','出口専用',
    'exit','entrance','emergency exit','east exit','west exit','north exit','south exit'],
})) for (const name of names) labels.set(fold(name), reason);

// The two boundaries are walked in opposite directions and can start at different corners.
function outlineKey(ring: Ring) {
  const start = ring.reduce((best, [x,y], i) => y < ring[best][1] || y === ring[best][1] && x < ring[best][0] ? i : best, 0);
  const ordered = [...ring.slice(start), ...ring.slice(0,start)];
  if (ordered[1][0] === ordered[0][0]) return [ordered[0], ...ordered.slice(1).reverse()].join(';');
  return ordered.join(';');
}

/** Require a consistent light paper colour on all four sides and across the putative void, excluding its islands. */
function paperTest({ data, width, height }: Pixels, outlines: Set<string>) {
  const edges: number[][] = [[],[],[],[]];
  for (let i = 0; i < 64; i++) {
    const x = Math.floor(i * width / 64), y = Math.floor(i * height / 64);
    edges[0].push(x);
    edges[1].push((height-1)*width+x);
    edges[2].push(y*width);
    edges[3].push(y*width+width-1);
  }
  const samples = edges.flat();
  const paper = [0,1,2].map(c => samples.map(i => data[4*i+c]).sort((a,b) => a-b)[128]);
  const likePaper = (i: number) => paper.every((v,c) => Math.abs(v - data[4*i+c]) <= 8);
  const consistent = Math.min(...paper) >= 220 && edges.every(edge => edge.filter(likePaper).length >= 52);
  return (region: Region) => {
    if (!consistent) return false;
    let blank = 0;
    // Only skip an island if it has its own candidate. Unrecognized logo strokes also leave
    // holes in a white cell. They are evidence against blank paper, even if OCR missed them.
    const holes = region.holes.filter(hole => outlines.has(outlineKey(hole)));
    const area = visitRegion({ ...region, holes }, width, i => { if (likePaper(i)) blank++; });
    return blank >= .98 * area;
  };
}

/** No ground truth is available here. Keep the source geometry, all assignments and all review cases. */
export function classifyRegions(data: Candidates, pixels: Pixels) {
  const byId = new Map(data.lines.map(line => [line.id, line]));
  const linesOf = (region: Region) => region.lineIds.map(id => byId.get(id)!);
  const surrounds = new Map<string, Region>();
  for (const region of data.regions) for (const hole of region.holes) surrounds.set(outlineKey(hole), region);
  const blank = paperTest(pixels, new Set(data.regions.map(r => outlineKey(r.outer))));
  const review = (reason: string, explanation: string): Decision => ({ kind: 'review', reason, explanation });

  function decide(region: Region): Decision {
    const lines = linesOf(region);
    if (!lines.length) {
      const parent = surrounds.size ? surrounds.get(outlineKey(region.outer)) : undefined;
      // A room around a paper-coloured hole and a shop *inside* that hole are distinct candidates.
      // Small voids, coloured booths and white cells without a labelled surround stay in review.
      // An island inside the void can make the enclosing region ambiguous. Use its ink only to
      // establish the surround, never as evidence for the island or a resolved shop identity.
      const outerLines = parent ? linesOf(parent) : [];
      if (parent && region.area >= parent.area * .1 && region.area <= parent.area &&
        outerLines.some(l => l.confidence >= .5 && /\p{L}/u.test(l.text)) &&
        outerLines.every(l => l.regions.length === 1 && l.regions[0].coverage >= .8 && !labels.has(fold(l.text))) &&
        blank(region)) {
        return { kind:'non-shop', reason:'courtyard', parentId:parent.id, explanation:'完整吻合有字區域的內孔，且與圖紙同色，可能是中庭留白。' };
      }
      return review('unlabelled','沒有可靠印字，可能是無字攤位。');
    }
    if (lines.some(l => l.assignment !== 'candidate')) return review('ambiguous','文字跨界、同名或邊界有疑義。');
    const publicLines = lines.filter(l => labels.has(fold(l.text)));
    const shops = lines.filter(l => l.matches.length);
    if (publicLines.length && (shops.length || publicLines.length !== lines.length)) {
      return review('conflict','公共標示與店名或其他文字並存。');
    }
    if ([...publicLines,...shops].some(l => l.confidence < .8)) return review('weak','關鍵文字的 OCR 信心值低於 80%。');
    if (publicLines.length) {
      const reasons = new Set(publicLines.map(l => labels.get(fold(l.text))!));
      const reason = reasons.size === 1 ? [...reasons][0] : 'public';
      const names: Record<string, string> = { passage:'通道', courtyard:'中庭或挑空', facility:'公共設施',
        sign:'圖例或指示牌', access:'出入口', public:'多種公共標示' };
      return { kind:'non-shop', reason, explanation:'完整印字對應' + names[reason] + '，無名錄店名衝突。' };
    }
    if (!shops.length) return review('unlisted','一般印字，沒有本樓層的唯一店名佐證。');
    if (shops.some(l => l.box[2] * l.box[3] >= region.area * .6)) {
      return review('plate','文字幾乎佔滿區域，可能只是店名牌。');
    }
    return { kind:'shop', reason:'directory', explanation:'店名與本樓層名錄唯一相符，文字框落在此區域內。' };
  }

  return { ...data, format:'floor-regions-classes/1',
    regions:data.regions.map(region => ({ ...region, classification:decide(region) })) };
}

export async function floorRegionsClassify(manifestPath: string, reportPath: string) {
  const inputs = await readInputs(manifestPath);
  const classified = classifyRegions(await regionCandidates(inputs, reportPath), inputs.pixels);
  const store = ensurePrivateStore(), parent = join(store, 'out', 'floor-regions-classify');
  await mkdir(parent, { recursive: true });
  await assertPathWithinStore(store, parent);
  const output = await mkdtemp(join(parent, 'plan-'));
  await writeJson(join(output, 'region-classes.json'), classified);
  const count = (kind: Kind) => classified.regions.filter(r => r.classification.kind === kind).length;
  return { output, floorId:classified.floorId, shop:count('shop'), nonShop:count('non-shop'), review:count('review') };
}
