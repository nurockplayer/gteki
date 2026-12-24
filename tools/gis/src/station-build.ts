// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { copyFile, mkdir, mkdtemp, rename, rm, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { assertPathWithinStore, ensurePrivateStore, readJson, repoRoot, safeSourceId, writeJson } from './common.js';
import { assertAxis } from './crs.js';
import { readStation } from './station-reader.js';
import { stationMesh } from './station-mesh.js';
import { stationWalk } from './station-walk.js';
import { readZip } from './zip.js';

interface Profile {
  id: string;
  title: string;
  origin: { lat: number; lon: number };
  sha256: string;
  member: string;
  source: string;
  license: string;
  credit: string;
}

async function stageInput(input: string, file: string, profile: Profile) {
  if (/\.zip$/i.test(input)) {
    const entries = await readZip(input, {
      include: name => name === profile.member,
      maxEntryBytes: 512 * 1024 ** 2,
    });
    if (entries.length !== 1) throw new Error('Expected exactly one ' + profile.member);
    await writeFile(file, entries[0].data);
  } else {
    await copyFile(input, file);
  }
  // Read the same private snapshot the parser will consume, including for a loose .gml.
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  if (hash.digest('hex') !== profile.sha256) throw new Error('Station source SHA-256 mismatch for ' + profile.id);
}

/** Produce an isolated geometry package. It never registers a station or grants passage. */
export async function buildStation(profilePath: string, input: string, viewer = false, repairBatches?: number) {
  const p = await readJson<Profile>(profilePath);
  if (typeof p.id !== 'string' || !/^[a-f0-9]{64}$/.test(p.sha256) ||
      ![p.title, p.member, p.source, p.license, p.credit].every(v => typeof v === 'string' && v.trim())) {
    throw new Error('Incomplete station source profile');
  }
  const id = safeSourceId(p.id);
  for (const url of [p.source, p.license]) {
    if (new URL(url).protocol !== 'https:') throw new Error('Station sources and licences must use HTTPS');
  }
  const { lat, lon } = p.origin;
  assertAxis([lat, lon, 0]);
  const store = ensurePrivateStore();
  const parent = join(store, 'out', 'stations');
  await mkdir(parent, { recursive: true });
  await assertPathWithinStore(store, parent);
  const dir = await mkdtemp(join(parent, '.building-'));
  const file = join(dir, 'source.gml');
  try {
    await stageInput(input, file, p);
    const provenance = {
      source: p.source, member: p.member, sourceSha256: p.sha256, license: p.license, credit: p.credit,
      navigation_use: 'NOT_FOR_ROUTING', geometry_status: 'UNVERIFIED_RAW_CONVERSION',
      frame: { crs: 'EPSG:6697', origin: [lat, lon, 0], gltfAxes: ['east', 'height', '-north'], units: 'm' },
    };
    const mesh = stationMesh(provenance);
    const unlocated: { type: string; id: string | null; name: string | null }[] = [];
    const inventory = await readStation(file, { lat, lon }, face => mesh.add(face),
      ({ type, id: gmlId, name }) => unlocated.push({ type, id: gmlId, name }));
    await unlink(file);
    const { glb, parts, stats, spans, features } = await mesh.finish();
    if (!stats.floor) throw new Error("No usable floor geometry for " + id);
    const digest = createHash('sha256').update(glb).digest('hex');
    const report = {
      schema: 'gteki.station-build/1', id, title: p.title,
      ...provenance, inventory, stats, walk: stationWalk(parts, repairBatches),
      model: { file: 'station.glb', bytes: glb.byteLength, sha256: digest },
    };
    await writeFile(join(dir, report.model.file), glb);
    await writeJson(join(dir, 'report.json'), report);
    // Source names stay in this one private file. The CLI prints what this function returns, and the viewer embeds the report.
    await writeJson(join(dir, 'features.json'), {
      schema: 'gteki.station-features/1', id, ...provenance, verification: 'UNVERIFIED', model: report.model, spans, features, unlocated,
    });
    if (viewer) {
      await promisify(execFile)(process.execPath, [join(repoRoot, 'apps/web/tools/station-view-build.mjs'), dir]);
    }
    const output = join(parent, id + '-' + dir.slice(-6));
    await rename(dir, output);
    return { output, ...report };
  } catch (error) {
    await rm(dir, { recursive: true, force: true });
    throw error;
  }
}
