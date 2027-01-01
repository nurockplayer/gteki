// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkSettings } from '../../../../stations/shared/npc/profiles.ts';

// The shipped character files have a single app-owned publication path. A staged
// library includes its own candidate GLBs so previews cannot mix two builds.
export function modelDir(library) {
  const original = path.resolve(fileURLToPath(new URL('../../../../assets/library/', import.meta.url)));
  if (path.resolve(library) !== original) return path.resolve(library, 'npc/glb');
  return fileURLToPath(new URL('../../../../apps/web/public/avatars/jp01', import.meta.url));
}

export function update(npc, draft, before) {
  const catalog = JSON.parse(fs.readFileSync(path.join(npc, 'catalog.json'), 'utf8'));
  const data = checkSettings(draft, catalog.people.map(p => p.id), catalog.accessories.map(a => a.id));
  const target = path.join(npc, 'crowd.json');
  if (before && JSON.stringify(before) !== JSON.stringify(JSON.parse(fs.readFileSync(target, 'utf8'))))
    throw new Error('資產庫已由其他編輯器更新，請先匯出本次編輯，再重新載入。');
  const staged = target + '.' + process.pid + '.tmp';
  fs.writeFileSync(staged, JSON.stringify(data, null, 2) + '\n', { flag: 'wx' });
  fs.renameSync(staged, target);
}

export function saveSettings(library) {
  return async (req, res) => {
    const { host, origin } = req.headers;
    // Only the local viewer can replace this one configuration, never a request-supplied path.
    if (req.method !== 'POST' || !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host)
      || origin !== 'http://' + host || req.headers['content-type'] !== 'application/json') {
      res.writeHead(403).end('Local Workbench only');
      return;
    }
    try {
      let text = '';
      req.setEncoding('utf8');
      for await (const chunk of req) {
        text += chunk;
        if (text.length > 262144) throw new Error('Settings too large');
      }
      const { before, draft } = JSON.parse(text);
      if (!before) throw new Error('Missing current settings');
      update(path.join(library, 'npc'), draft, before);
      res.writeHead(204).end();
    } catch (error) {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' }).end(error.message);
    }
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const library = process.env.GTEKI_LIBRARY_DIR || fileURLToPath(new URL('../../../../assets/library/', import.meta.url));
  const npc = path.resolve(library, 'npc');
  const [verb, file] = process.argv.slice(2);
  if (verb === 'apply' && file) update(npc, JSON.parse(fs.readFileSync(file, 'utf8')));
  else if (verb !== 'show') throw new Error('Usage: npc-settings.mjs show | apply <crowd.json>');
  process.stdout.write(fs.readFileSync(path.join(npc, 'crowd.json')));
}
