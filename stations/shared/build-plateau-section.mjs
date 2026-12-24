// Offline converter: pinned PLATEAU ubld GML -> gteki.plateau.section/1 (custom preview geometry only), shared by stations.
// floor = FloorSurface, wall = InteriorWallSurface (Door/Window opening polygons detached), fitment = installation polygons.
// Surfaces: Shinjuku from the building shell, Ikebukuro from its bldg:Room boundedBy (its shell is exterior only).
// door / window (optional, appended after fitment): the measured bldg:Door / bldg:Window faces of the same source, as
// triangle indices into the same xyz; new vertices only extend xyz, so xyz/floor/wall/fitment stay byte-identical to the
// legacy output (legacySha256 in the report). Openings are faces, not entrances, access or graph data. An opening polygon
// whose vertex set equals a floor/wall/fitment polygon, or an opening triangle equal to one of theirs, is dropped as
// face-on-face (counted); exact repeats inside one array are dropped; door/window shared triangles are kept and counted.
// No POIs, labels, routes or adjacency. Draw it DoubleSide.
// xyz: shared integer-mm vertices in the station's ENU (E, N, orthometric TP); not aligned to any synthetic frame.
// Run from the repo root (`three` resolves from stations/shared; PYTHON defaults to python3):
//   node stations/shared/build-plateau-section.mjs <ikebukuro|shinjuku> <ubld.gml> <out.json> [envelope.json]
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ShapeUtils, Vector2 } from 'three';

// Pinned sources; ORIGIN = JGD2011 lat, lon, height 0 = TP. EXPECT: source polygon counts (wallWithOpenings = kept + detached).
const STATIONS = {
  shinjuku: { sha: '013e81b5798027387a2fdd4d4cac4d7cd25f9d0816afde2a40710c4bb7b6f977', bytes: 43830765, origin: [35.687, 139.6994, 0], mode: 'shell',
    expect: { floor: 1911, wallWithOpenings: 6232, fitment: 7266, openingIdDupsDropped: 0,
      doorFeatures: 1364, windowFeatures: 62, door: 1364, window: 62, openingsIgnored: 0, openingIdDrops: 0 } },
  ikebukuro: { sha: '38f17964f0f6e2a41534aad8f6f5c83a3b083bc1d035946442fb52b1c901ac09', bytes: 35427963, origin: [35.7297, 139.7114, 0], mode: 'rooms',
    expect: { rooms: 3, floor: 3391, wall: 12492, wallOpenings: 329, fitment: 17351, fitmentParts: '1692+15531+128',
      doorFeatures: 3, windowFeatures: 1, door: 93, window: 236, openingsIgnored: 0, openingIdDrops: 0 } },
};
const fail = (m) => { console.error(`plateau-section: ${m}`); process.exit(1); };
const [id, gml, out, cover] = process.argv.slice(2);
if (!id || !gml || !out) fail('usage: build-plateau-section.mjs <ikebukuro|shinjuku> <ubld.gml> <out.json> [envelope.json]');
const S = Object.hasOwn(STATIONS, id) ? STATIONS[id] : fail(`station ${id} not in ${Object.keys(STATIONS)}`), ORIGIN = S.origin;
const buf = readFileSync(gml), sha = createHash('sha256').update(buf).digest('hex');
if (sha !== S.sha || buf.length !== S.bytes) fail(`${id} source sha256 ${sha} / ${buf.length} B != pinned ${S.sha} / ${S.bytes} B`);
const st = JSON.parse(readFileSync(`stations/${id}/gteki/station.json`, 'utf8')).station, so = st.origin;
if (st.id !== id) fail(`stations/${id}/gteki/station.json id ${st.id} != ${id}`);
if (so.lat !== ORIGIN[0] || so.lon !== ORIGIN[1] || (so.hM ?? 0) !== ORIGIN[2]) fail(`${id} station.json origin ${so.lat},${so.lon},${so.hM} != ${ORIGIN}`);
const py = spawnSync(process.env.PYTHON || 'python3', ['-I', join(dirname(fileURLToPath(import.meta.url)), 'plateau-section-extract.py'),
  resolve('stations/ikebukuro/pipeline'), resolve(gml), S.sha, String(ORIGIN[0]), String(ORIGIN[1]), S.mode, ...(cover ? ['--envelope'] : [])],
  { encoding: 'utf8', maxBuffer: 2 ** 30, stdio: ['ignore', 'pipe', 'inherit'] });
if (py.status !== 0) fail(`extractor failed: ${py.error?.message ?? `exit ${py.status}`}`);
const src = JSON.parse(py.stdout), c = src.counts, fo = src.provenance.frame.origin;
if (fo.join() !== ORIGIN.join()) fail(`extractor frame origin ${fo} != ${ORIGIN}`);
const got = { rooms: c.roomsRead, floor: src.floor.length, wall: src.wall.length, wallOpenings: c.wallOpenings, wallWithOpenings: src.wall.length + c.wallOpenings,
  fitment: src.fitment.length, fitmentParts: [c.fitment.building, ...Object.values(c.fitment.rooms)].join('+'), openingIdDupsDropped: c.openingIdDupsDropped,
  doorFeatures: c.openings.door.features, windowFeatures: c.openings.window.features, door: src.door.length, window: src.window.length,
  openingsIgnored: c.openings.ignored.polygons, openingIdDrops: c.openings.ids.inSurfaceDropped + c.openings.ids.repeatDropped };
const O = c.openings;
if (O.source !== S.mode) fail(`${id} opening source ${O.source} != ${S.mode}`);
if (O.detachedPolygons !== O.featurePolygons || O.featurePolygons !== O.door.polygons + O.window.polygons || O.emptyOpenings)
  fail(`${id} opening polygons: detached ${O.detachedPolygons}, in Door/Window ${O.featurePolygons}, read ${O.door.polygons}+${O.window.polygons}, empty ${O.emptyOpenings}`);
if (src.door.length + src.window.length + got.openingIdDrops !== O.door.polygons + O.window.polygons) fail(`${id} opening id accounting`);
for (const k in S.expect) if (got[k] !== S.expect[k]) fail(`${id} ${k}: got ${got[k]}, expected ${S.expect[k]} (counts ${JSON.stringify(got)})`);
if (got.fitment !== c.fitment.building + Object.values(c.fitment.rooms).reduce((a, b) => a + b, 0)) fail(`${id} fitment double-count: ${got.fitment} != ${got.fitmentParts}`);

const xyz = [], vix = new Map();
const vid = (p) => { const k = p.join(); let i = vix.get(k); if (i === undefined) { vix.set(k, (i = xyz.length / 3)); xyz.push(...p); } return i; };
const uniq = (r) => r.filter((p, i) => p.join() !== r[(i || r.length) - 1].join()); // cyclic repeats after mm rounding
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const shoelace = (q) => Math.abs(q.reduce((s, p, i) => { const n = q[(i + 1) % q.length]; return s + p.x * n.y - n.x * p.y; }, 0)) / 2;

// Diagnostics only (log.ids keeps ≤5 samples per reason); geometry is identical to the proven Shinjuku converter.
function bake(polys) {
  const tris = [], log = { source: polys.length, kept: 0, triangles: 0, skipped: {}, holesDropped: 0, degenerateTriangles: 0, areaOff1pct: 0,
    ringsDeduped: 0, verticesDeduped: 0, keptAreaM2: 0, ids: {} };
  const note = (why, id) => { (log.ids[why] ??= []).length < 5 && log.ids[why].push(id); };
  const skip = (why, id) => { log.skipped[why] = (log.skipped[why] ?? 0) + 1; note(why, id); };
  const dedup = (r) => { const q = uniq(r); if (q.length < r.length) { log.ringsDeduped++; log.verticesDeduped += r.length - q.length; } return q; };
  for (const [id, outer0, holes0] of polys) {
    const outer = dedup(outer0);
    if (outer.length < 3) { skip('under3Vertices', `${id}:${outer0.length}->${outer.length}`); continue; }
    const c = outer[0], n = [0, 0, 0]; // Newell normal about the first vertex; |n| = 2 × area (mm²)
    for (let i = 0; i < outer.length; i++) cross(sub(outer[i], c), sub(outer[(i + 1) % outer.length], c)).forEach((v, k) => (n[k] += v));
    if (Math.hypot(...n) < 2) { skip('zeroArea', `${id}:${outer.length}v`); continue; }
    const an = n.map(Math.abs), k = an.indexOf(Math.max(...an)), [u, v] = [[1, 2], [2, 0], [0, 1]][k]; // drop dominant axis
    const holes = [];
    for (const h of holes0.map(dedup)) h.length < 3 ? (log.holesDropped++, note('holesDropped', `${id}:${h.length}v`)) : holes.push(h);
    const pts = [outer, ...holes].flat();
    let j = 0;
    const ring = (r) => r.map((p) => Object.assign(new Vector2(p[u] - c[u], p[v] - c[v]), { i: j++ }));
    const contour = ring(outer), hs = holes.map(ring);
    const faces = ShapeUtils.triangulateShape(contour, hs), flat = [contour, ...hs].flat(); // indices follow its de-duplicated rings
    let kept = 0, area = 0;
    for (const f of faces) {
      let [a, b, d] = f.map((q) => flat[q].i);
      const t = cross(sub(pts[b], pts[a]), sub(pts[d], pts[a]));
      if (a === b || b === d || a === d || (!t[0] && !t[1] && !t[2])) { log.degenerateTriangles++; continue; }
      if (t[0] * n[0] + t[1] * n[1] + t[2] * n[2] < 0) [b, d] = [d, b]; // wind with the source ring normal
      tris.push(vid(pts[a]), vid(pts[b]), vid(pts[d]));
      area += Math.abs(t[k]) / 2;
      kept++;
    }
    if (!kept) { skip('noTriangles', `${id}:${outer.length}v/${holes.length}h/${faces.length}f`); continue; }
    log.kept++; log.triangles += kept; log.keptAreaM2 += Math.hypot(...n) / 2e6;
    const want = shoelace(contour) - hs.reduce((s, h) => s + shoelace(h), 0);
    if (Math.abs(area - want) > 0.01 * want + 1) { log.areaOff1pct++; note('areaOff1pct', `${id}:${(area / 1e6).toFixed(3)}/${(want / 1e6).toFixed(3)}m2`); } // kept, flagged: self-intersection or hole overlap
  }
  log.keptAreaM2 = Math.round(log.keptAreaM2 * 10) / 10;
  return [tris, log];
}

const [floor, floorLog] = bake(src.floor), [wall, wallLog] = bake(src.wall), [fitment, fitmentLog] = bake(src.fitment);
const prefix = xyz.length / 3, head = { schema: 'gteki.plateau.section/1', sourceSha256: S.sha, origin: ORIGIN };
const legacySha256 = createHash('sha256').update(JSON.stringify({ ...head, xyz, floor, wall, fitment }) + '\n').digest('hex');

// Openings: screen face-on-face against the legacy sets (exact vertex identity only), then bake into the same xyz.
const LEG = { floor: [src.floor, floor], wall: [src.wall, wall], fitment: [src.fitment, fitment] };
const ringKey = (o, hs) => [...new Set([o, ...hs].flat().map((p) => p.join()))].sort().join(';');
const tkey = (t, i) => [t[i], t[i + 1], t[i + 2]].sort((a, b) => a - b).join();
const legRing = new Map(), legTri = new Map();
for (const [n, [ps, ts]] of Object.entries(LEG)) {
  for (const [, o, hs] of ps) { const k = ringKey(o, hs); legRing.has(k) || legRing.set(k, n); }
  for (let i = 0; i < ts.length; i += 3) { const k = tkey(ts, i); legTri.has(k) || legTri.set(k, n); }
}
function opening(name) {
  const scr = { ringDupOf: {}, triDupOf: {}, triRepeats: 0, ids: [] }, q = [];
  for (const p of src[name]) {
    const n = legRing.get(ringKey(p[1], p[2]));
    if (!n) { q.push(p); continue; }
    scr.ringDupOf[n] = (scr.ringDupOf[n] ?? 0) + 1; scr.ids.length < 5 && scr.ids.push(`${p[0]}~${n}`);
  }
  const [t, log] = bake(q), tris = [], seen = new Set();
  for (let i = 0; i < t.length; i += 3) {
    const k = tkey(t, i), n = legTri.get(k);
    if (n) { scr.triDupOf[n] = (scr.triDupOf[n] ?? 0) + 1; continue; } // its vertices already sit in the prefix: no orphans
    if (seen.has(k)) { scr.triRepeats++; continue; }
    seen.add(k); tris.push(t[i], t[i + 1], t[i + 2]);
  }
  return [tris, { ...log, trianglesOut: tris.length / 3, screened: scr }, seen];
}
const [door, doorLog, doorSet] = opening('door'), [win, windowLog, windowSet] = opening('window');
const doorWindowSharedTriangles = [...doorSet].filter((k) => windowSet.has(k)).length;
for (const [n, t] of Object.entries({ floor, wall, fitment, door, window: win })) for (const i of t) if (!(i >= 0 && i < xyz.length / 3)) fail(`${id} ${n} index ${i} out of xyz`);
const text = JSON.stringify({ ...head, xyz, floor, wall, fitment, door, window: win }) + '\n';
writeFileSync(out, text);
const bounds = [0, 1, 2].map((a) => { let lo = Infinity, hi = -Infinity; for (let i = a; i < xyz.length; i += 3) { lo = Math.min(lo, xyz[i]); hi = Math.max(hi, xyz[i]); } return [lo / 1000, hi / 1000]; });
console.log(JSON.stringify({ station: id, out, bytes: Buffer.byteLength(text), sha256: createHash('sha256').update(text).digest('hex'), provenance: src.provenance,
  legacySha256, prefixVertices: prefix, checked: got, sourceCounts: c, floor: floorLog, wall: wallLog, fitment: fitmentLog, door: doorLog, window: windowLog,
  doorWindowSharedTriangles, vertices: xyz.length / 3, boundsM: { E: bounds[0], N: bounds[1], TP: bounds[2] } }, null, 1));

// A separate, opt-in envelope for the inspection camera. A ClosureSurface marks the
// end of the survey volume, not a solid wall or an invitation to continue through it.
// Start a new vertex pool so the section and its measurement indices never change.
if (cover) {
  xyz.length = 0;
  vix.clear();
  const [ceiling, ceilingLog] = bake(src.ceiling), [closure, closureLog] = bake(src.closure);
  if (!ceiling.length) fail(`${id} missing surveyed ceiling`);
  const envelope = JSON.stringify({ ...head, schema: 'gteki.plateau.envelope/1', xyz, ceiling, closure }) + '\n';
  writeFileSync(cover, envelope);
  console.error(JSON.stringify({ id, ceiling: ceilingLog, closure: closureLog, vertices: xyz.length / 3, sha256: createHash('sha256').update(envelope).digest('hex') }));
}
