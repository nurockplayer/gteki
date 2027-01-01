// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
// Produce one portable review copy. All local edits are exchanged through crowd.json.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { modelDir } from './npc-settings.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const library = process.env.GTEKI_LIBRARY_DIR || path.resolve(root, '../../../assets/library');
const out = process.argv[2];
if (!out) throw new Error('Usage: node scripts/npc-export.mjs <output.html>');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const catalog = JSON.parse(fs.readFileSync(path.join(library, 'npc/catalog.json'), 'utf8'));
const resources = {};
function add(file, type) {
  const data = fs.readFileSync(file.startsWith('glb/') ? path.join(modelDir(library), file.slice(4)) : path.join(library, 'npc', file));
  resources[file] = [type, data.toString('base64')];
}
for (const name of ['catalog.json', 'crowd.json']) add(name, 'application/json');
for (const p of catalog.people) {
  add('portraits/' + p.id + '.jpg', 'image/jpeg');
  for (const tier of ['full', 'mobile']) add('glb/' + p[tier].file, 'model/gltf-binary');
}
for (const item of [...catalog.motions, ...catalog.accessories]) add('glb/' + item.file, 'model/gltf-binary');
const result = await build({
  configFile: false, root, resolve: { dedupe: ['three'] }, logLevel: 'warn',
  build: {
    target: 'esnext', write: false,
    rollupOptions: { input: path.join(root, 'src/npc.js'), output: { format: 'iife', inlineDynamicImports: true } },
  },
});
const script = result.output.find(entry => entry.type === 'chunk').code;
const embedded = `
  const files = ${JSON.stringify(resources)};
  const urls = new Map();
  window.npcFile = file => {
    if (!urls.has(file)) {
      const [type, data] = files[file];
      const bytes = Uint8Array.from(atob(data), ch => ch.charCodeAt(0));
      urls.set(file, URL.createObjectURL(new Blob([bytes], { type })));
      delete files[file];
    }
    return urls.get(file);
  };
  ${script}
`;
const licences = read('node_modules/three/LICENSE') + '\n' +
  fs.readFileSync(path.join(modelDir(library), 'LICENSES.txt'), 'utf8') +
  '\nBags by GTEki contributors, CC BY 4.0 https://creativecommons.org/licenses/by/4.0/\n' +
  'GTEki Workbench by GTEki contributors, Apache-2.0\n' + read('../../../LICENSES/Apache-2.0.txt');
const page = read('npc.html')
  .replace('<link rel="stylesheet" href="./src/npc.css">', () => '<style>' + read('src/npc.css') + '</style>')
  .replace('href="./index.html" aria-label="返回資產庫"', 'title="離線預覽"')
  .replace('資產庫 <span>／</span> 人物與人群', '離線版 <span>／</span> 匯出 JSON 保留修改')
  .replace('<script type="module" src="./src/npc.js"></script>',
    () => '<!--\n' + licences + '\n-->\n<script>' + embedded.replaceAll('</script', '<\\/script') + '</script>');
fs.writeFileSync(out, page);
console.log('Wrote', out, Object.keys(resources).length, 'embedded assets');
