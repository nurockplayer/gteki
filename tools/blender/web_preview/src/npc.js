// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { assign, checkSettings, chooseTier, profileFor } from '../../../../stations/shared/npc/profiles.ts';
import { studio } from './npc-stage.js';

const el = id => document.getElementById(id);
const assetUrl = window.npcFile ?? (file => '/library/npc/' + file);
const styles = { formal: '商務正裝', smart: '辦公便服', casual: '日常休閒' };
const bags = { none: '不攜帶', briefcase: '深藍公事包', tote: '帆布托特包', backpack: '通勤雙肩包' };
const stations = { '*': '所有車站', ikebukuro: '池袋', shinjuku: '新宿' };
const areas = { '*': '所有區域', gate: '改札口', concourse: '站內通道', street: '站外街道' };
const bands = { '*': '全時段', morning: '早晨', midday: '白天', evening: '晚間' };
const number = value => value.toLocaleString('en');
function options(id, values) {
  for (const [key, text] of Object.entries(values)) el(id).add(new Option(text, key));
}
function status(text, error = false) {
  el('status').classList.toggle('error', error);
  el('status').textContent = text;
}
function message(error) { status(error.message, true); }
function press(id, value) {
  for (const button of el(id).children) button.setAttribute('aria-pressed', button.dataset.value === value);
}
function buttons(id, fn) {
  el(id).onclick = event => {
    const value = event.target.dataset.value;
    if (value) { press(id, value); fn(value); }
  };
}
async function read(file) {
  const response = await fetch(assetUrl(file), { cache: 'no-store' });
  if (!response.ok) throw new Error(file + ' · HTTP ' + response.status);
  return response.json();
}

async function start() {
  const [catalog, saved] = await Promise.all([read('catalog.json'), read('crowd.json')]);
  const models = new Map(catalog.people.map(m => [m.id, m]));
  const motions = new Map(catalog.motions.map(m => [m.id, m]));
  const props = new Map(catalog.accessories.map(m => [m.id, m]));
  const validate = value => checkSettings(value, [...models.keys()], [...props.keys()]);
  let current = validate(saved), draft = structuredClone(current);
  let selected = draft.people[0].id, tier = 'full', view = 'body', device = 'desktop', tab = 'person';
  const person = () => draft.people.find(p => p.id === selected);
  const stage = studio(el('viewer'), file => assetUrl('glb/' + file));
  window.addEventListener('pagehide', () => stage.dispose(), { once: true });
  options('style', styles);
  options('accessory', bags);
  options('station', stations);
  options('area', areas);
  options('band', bands);
  el('station').value = 'ikebukuro';
  el('area').value = 'gate';
  el('band').value = 'morning';
  el('save').hidden = !import.meta.env.DEV;
  const scope = () => ['station', 'area', 'band'].map(id => el(id).value);
  const profile = () => profileFor(draft.profiles, ...scope());
  function changed() {
    const dirty = JSON.stringify(current) !== JSON.stringify(draft);
    el('revert').disabled = !dirty;
    try {
      validate(draft);
      el('save').disabled = !dirty;
      el('export').disabled = false;
      status('');
      return true;
    } catch (error) {
      message(error);
      el('save').disabled = el('export').disabled = true;
      return false;
    }
  }

  function roster() {
    const target = el('roster'), query = el('filter').value.trim().toLowerCase();
    el('total').textContent = draft.people.filter(p => p.enabled).length + ' / ' + draft.people.length;
    target.replaceChildren();
    for (const p of draft.people) {
      const model = models.get(p.id);
      if (![p.name, p.id, model.avatar, model.wardrobe, model.head, model.outfit, styles[p.style], bags[p.accessory]]
        .some(v => v.toLowerCase().includes(query))) continue;
      const row = document.createElement('button');
      row.setAttribute('aria-pressed', selected === p.id);
      const img = document.createElement('img');
      img.src = assetUrl('portraits/' + p.id + '.jpg');
      img.alt = '';
      const label = document.createElement('span'), name = document.createElement('b');
      name.textContent = p.name;
      const detail = document.createElement('small');
      detail.textContent = model.outfit;
      label.append(name, detail);
      const dot = document.createElement('i');
      dot.classList.toggle('off', !p.enabled);
      dot.title = p.enabled ? '使用中' : '已停用';
      row.append(img, label, dot);
      row.onclick = () => {
        selected = p.id;
        if (view === 'group') view = 'body';
        if (tab === 'mix') showTab('person');
        refresh();
      };
      target.append(row);
    }
    if (!target.children.length) target.textContent = '沒有符合的通勤者';
  }

  function inspector() {
    const p = person(), model = models.get(p.id);
    el('name').value = p.name;
    el('style').value = p.style;
    el('accessory').value = p.accessory;
    el('enabled').checked = p.enabled;
    const spec = el('specs');
    spec.replaceChildren();
    for (const [label, value] of [
      ['身高', Math.round(model.height * 100) + ' cm'], ['穿搭', model.outfit],
      ['精細面數', number(model.full.triangles)], ['輕量面數', number(model.mobile.triangles)],
      ['服裝來源', model.wardrobe], ['頭部來源', model.head], ['眼鏡', model.eyewear ? '全框眼鏡' : '無'], ['骨架', 'Rocketbox · 80 關節'],
      ['動作組', model.motion + ' · Walk / Idle'],
    ]) {
      const k = document.createElement('dt'), v = document.createElement('dd');
      k.textContent = label;
      v.textContent = value;
      spec.append(k, v);
    }
  }

  async function preview() {
    if (view === 'group' && !changed()) return;
    const present = new Set();
    const items = view === 'group' ? Array.from({ length: 6 }, (_, i) => {
      const pick = assign(draft, ...scope(), i + 73, present);
      present.add(pick.id);
      return pick;
    }) : [person()];
    const selection = items.map(p => ({ model: models.get(p.id), bag: props.get(p.accessory)?.file }));
    press('views', view);
    press('tier', tier);
    const [station, area, band] = scope();
    el('title').textContent = view === 'group' ? stations[station] + ' · ' + areas[area] : person().name;
    el('code').textContent = view === 'group' ? bands[band] + '  /  06' : 'JP  /  ' + selected.toUpperCase();
    el('metrics').textContent = '載入中…';
    try {
      if (await stage.display(selection, tier, view)) {
        const triangles = items.reduce((n, p) => n + models.get(p.id)[tier].triangles + (props.get(p.accessory)?.triangles ?? 0), 0);
        const files = new Set(items.flatMap(p => [models.get(p.id)[tier], props.get(p.accessory), motions.get(models.get(p.id).motion)]));
        const bytes = [...files].reduce((n, f) => n + (f?.bytes ?? 0), 0);
        el('metrics').textContent = number(triangles) + ' tris  ·  ' + (bytes / 1048576).toFixed(2) + ' MiB';
      }
    } catch (e) { el('metrics').textContent = '模型載入失敗'; message(e); }
  }

  function mix() {
    const p = profile();
    const exact = scope().join('/') === [p.station, p.area, p.band].join('/');
    el('inherit').disabled = !exact || scope().join('/') === '*/*/*';
    el('origin').textContent = (exact ? '套用' : '繼承') + '　' + [stations[p.station], areas[p.area], bands[p.band]].join(' · ');
    p.weights.forEach((w, i) => {
      el('w' + i).value = w;
      el('pct' + i).textContent = w + '%';
      el('bar').children[i].style.width = w + '%';
    });
  }
  Object.values(styles).forEach((text, i) => {
    const label = document.createElement('label'), bar = document.createElement('i');
    label.innerHTML = text + '<b id="pct' + i + '"></b><input type="range" id="w' + i + '" min="0" max="100">';
    el('weights').append(label);
    el('bar').append(bar);
    el('w' + i).oninput = event => {
      let p = profile();
      if (scope().join('/') !== [p.station, p.area, p.band].join('/')) {
        const [station, area, band] = scope();
        p = { station, area, band, weights: [...p.weights] };
        draft.profiles.push(p);
      }
      const w = p.weights, a = (i + 1) % 3, b = (i + 2) % 3;
      w[i] = event.target.valueAsNumber;
      w[a] = Math.round((100 - w[i]) * (w[a] + w[b] ? w[a] / (w[a] + w[b]) : .5));
      w[b] = 100 - w[i] - w[a];
      mix();
      changed();
    };
    el('w' + i).onchange = preview;
  });
  el('inherit').onclick = () => {
    const row = profile();
    draft.profiles = draft.profiles.filter(p => p !== row);
    mix(); changed(); preview();
  };
  for (const id of ['station', 'area', 'band']) el(id).onchange = () => { mix(); preview(); };

  function distance() {
    const metres = el('distance').valueAsNumber;
    const detail = chooseTier(draft.lod[device], metres);
    el('result').textContent = metres + ' m　' + (detail === 'full' ? '精細模型' : detail ? '輕量模型' : '車站遠景人群');
    if (detail && detail !== tier) { tier = detail; preview(); }
  }
  function lod() {
    for (const key of ['full', 'mobile', 'limit']) {
      el(key).value = draft.lod[device][key];
      el(key).oninput = () => {
        draft.lod[device][key] = el(key).valueAsNumber;
        if (changed()) distance();
      };
    }
    if (tab === 'lod') distance();
  }
  el('distance').oninput = distance;
  buttons('device', key => { device = key; lod(); });
  function showTab(value) {
    tab = value;
    press('tabs', tab);
    for (const panel of ['person', 'mix', 'lod']) el(panel).hidden = panel !== tab;
    if (tab === 'mix') { view = 'group'; mix(); }
    else if (view === 'group') view = 'body';
    if (tab === 'lod') lod();
  }
  buttons('tabs', value => { showTab(value); preview(); });
  buttons('views', value => { view = value; preview(); });
  buttons('tier', value => { tier = value; preview(); });
  buttons('motion', stage.motion);
  el('reset').onclick = stage.frame;
  el('play').onclick = () => {
    const playing = stage.toggle();
    el('play').textContent = playing ? 'Ⅱ' : '▶';
    el('play').setAttribute('aria-label', playing ? '暫停' : '播放');
  };
  el('filter').oninput = roster;
  el('name').oninput = () => {
    person().name = el('name').value;
    if (view !== 'group') el('title').textContent = person().name;
    roster(); changed();
  };
  for (const id of ['style', 'accessory', 'enabled']) el(id).onchange = () => {
    person()[id] = id === 'enabled' ? el(id).checked : el(id).value;
    roster();
    if (changed()) preview();
  };
  function refresh() { roster(); inspector(); mix(); lod(); changed(); preview(); }
  el('revert').onclick = () => { draft = structuredClone(current); refresh(); };
  el('import').onclick = () => el('file').click();
  el('file').onchange = async () => {
    try {
      draft = validate(JSON.parse(await el('file').files[0].text()));
      refresh();
    } catch (error) { message(error); }
    finally { el('file').value = ''; }
  };
  el('export').onclick = () => {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([JSON.stringify(validate(draft), null, 2) + '\n'], { type: 'application/json' }));
    link.download = 'crowd.json';
    link.click();
    URL.revokeObjectURL(link.href);
  };
  el('save').onclick = async () => {
    const snapshot = structuredClone(validate(draft));
    el('save').disabled = true;
    try {
      const res = await fetch('/__npc/save', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ before: current, draft: snapshot }) });
      if (!res.ok) throw new Error(await res.text());
      current = snapshot;
      changed();
      status('已儲存至 assets/library/npc/crowd.json');
    } catch (error) { changed(); message(error); }
  };
  refresh();
}
start().catch(message);
