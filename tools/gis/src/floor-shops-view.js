// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { stationGround } from './station-ground.ts';

const $ = id => document.getElementById(id);
const write = (id, text) => { $(id).textContent = text; };
const pressed = (node, state) => node.setAttribute('aria-pressed', String(state));
const node = (parent, tag, text = '') => {
  const child = document.createElement(tag);
  child.textContent = text;
  parent.append(child);
  return child;
};
const { report: r, model } = window.shopData;
const palette = ['#80c8b4','#eac58f','#9bbede','#c2b2da','#e4a7a3','#c2cd8e'];
const metres = x => Number(x.toFixed(3)) + ' m';

// The inspector colours the GLB by its source triangle ranges. The walker always
// receives the unmodified triangles, including the faces across every opening.
async function inspect() {
  const canvas = document.querySelector('canvas');
  const renderer = new T.WebGLRenderer({ canvas, antialias:true, alpha:true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  const scene = new T.Scene();
  const buffer = Uint8Array.from(atob(model), c => c.charCodeAt(0)).buffer;
  const { scene: glb } = await new GLTFLoader().parseAsync(buffer,'');
  scene.add(glb);
  const parts = glb.children.map(({name, geometry}) => {
    // GLTFLoader can interleave normals with positions. Read the POSITION accessor with its stride.
    const position = geometry.attributes.position, positions = new Float32Array(position.count*3);
    const vertex = new T.Vector3();
    for (let i = 0; i < position.count; i++) vertex.fromBufferAttribute(position,i).toArray(positions,i*3);
    return { kind:name, positions, indices:geometry.index.array };
  });
  const ground = stationGround(parts);
  const bounds = new T.Box3().setFromObject(glb);
  const centre = bounds.getCenter(new T.Vector3()), radius = bounds.getSize(new T.Vector3()).length();
  const ortho = new T.OrthographicCamera(-1,1,1,-1,.001,radius*20);
  const eye = new T.PerspectiveCamera(67,1,.035,radius*6+10);
  const orbit = new OrbitControls(ortho,canvas);
  orbit.maxPolarAngle = Math.PI*.48;
  orbit.minZoom = .45;
  orbit.maxZoom = 35;
  const sunlight = new T.DirectionalLight(0xfff6e8,2.1);
  sunlight.target.position.copy(centre);
  sunlight.position.copy(centre).addScaledVector(new T.Vector3(-.6,1,.42),radius);
  sunlight.castShadow = true;
  sunlight.shadow.mapSize.set(2048,2048);
  sunlight.shadow.bias = -.0002;
  const extent = radius*.65;
  Object.assign(sunlight.shadow.camera,{left:-extent,right:extent,bottom:-extent,top:extent,near:.01,far:radius*3});
  sunlight.shadow.camera.updateProjectionMatrix();
  scene.add(new T.HemisphereLight(0xfffefa,0xd6e2ed,2.05),sunlight,sunlight.target);
  const pad = new T.Mesh(new T.PlaneGeometry(radius*4,radius*4),new T.ShadowMaterial({opacity:.15}));
  pad.rotation.x = -Math.PI/2;
  pad.receiveShadow = true;
  pad.position.set(centre.x,bounds.min.y-.035,centre.z);
  const step = 10 ** Math.floor(Math.log10(radius/20));
  const grid = new T.GridHelper(step*160,160,0x9cb5b7,0xaabfc2);
  grid.position.set(Math.round(centre.x/step)*step,bounds.min.y-.045,Math.round(centre.z/step)*step);
  grid.material.transparent = true;
  grid.material.opacity = .23;
  scene.add(grid,pad);

  const floor = glb.getObjectByName('floor'), wall = glb.getObjectByName('wall'), door = glb.getObjectByName('door');
  wall.material.color.set(0xebe9de);
  wall.castShadow = floor.receiveShadow = wall.receiveShadow = true;
  if (door) {
    const texture = document.createElement('canvas');
    texture.width = texture.height = 64;
    const ctx = texture.getContext('2d');
    ctx.fillStyle = '#ffb34b';
    ctx.fillRect(0,0,64,64);
    ctx.strokeStyle = '#a95614';
    ctx.lineWidth = 8;
    for (let i = -64; i <= 64; i += 32) {
      ctx.beginPath(); ctx.moveTo(i,64); ctx.lineTo(i+64,0); ctx.stroke();
    }
    const stripe = new T.CanvasTexture(texture);
    stripe.colorSpace = T.SRGBColorSpace;
    stripe.wrapS = stripe.wrapT = T.RepeatWrapping;
    const pos = door.geometry.attributes.position, uv = [];
    for (let i = 0; i < pos.count; i++) uv.push(pos.getX(i)+pos.getZ(i),pos.getY(i));
    door.geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
    door.material = new T.MeshBasicMaterial({ map:stripe, side:T.DoubleSide, transparent:true, opacity:.72, depthWrite:false });
  }
  const outline = (items, color, linewidth, height) => {
    const positions = items.flatMap(({a,b}) => [a.x,height,-a.y,b.x,height,-b.y]);
    const lines = new LineSegments2(new LineSegmentsGeometry().setPositions(positions),
      new LineMaterial({color,linewidth,depthTest:false,transparent:true}));
    lines.renderOrder = 2;
    scene.add(lines);
    return lines;
  };
  const edges = outline(r.collisions.filter(c => c.role !== 'held'),0x4b6467,1.4,bounds.max.y);
  const gaps = !door ? null : outline(r.collisions.filter(c => c.role === 'held'),0xe38c20,5,bounds.max.y);
  let mode = 'volume', selected = null, blocked = false, foot = null, width, height;
  const { geometry } = floor;
  geometry.clearGroups();
  floor.material = [];
  // Use an interior point, including for concave units and units with courtyards.
  const areas = new Map();
  for (const { category, first, count, feature } of r.spans) {
    if (category !== 'floor') continue;
    const { id } = r.features[feature];
    const i = r.spaces.findIndex(s => s.id === id);
    const color = i === -1 ? '#bbc8c9' : palette[i % palette.length];
    const material = new T.MeshStandardMaterial({ color, side:T.DoubleSide, roughness:1 });
    geometry.addGroup(first*3,count*3,floor.material.length);
    floor.material.push(material);
    const box = new T.Box3(), triangles = [];
    for (let k = first; k < first+count; k++) {
      const tri = new T.Triangle(...[0,1,2].map(j => new T.Vector3().fromBufferAttribute(
        geometry.attributes.position,geometry.index.getX(3*k+j))));
      triangles.push(tri);
      box.expandByPoint(tri.a).expandByPoint(tri.b).expandByPoint(tri.c);
    }
    const mid = box.getCenter(new T.Vector3());
    const points = triangles.sort((a,b) => b.getArea()-a.getArea()).map(t => t.getMidpoint(new T.Vector3()));
    if (triangles.some(t => t.containsPoint(mid))) points.unshift(mid);
    let spawn = null;
    for (const point of points) {
      spawn = ground.stand(point.toArray());
      if (spawn) break;
    }
    // In a narrow strip the centroids can lie only a third of its width from a wall.
    // Each median midpoint is halfway across and strictly inside the same triangle.
    for (const t of triangles) {
      if (spawn) break;
      const centroid = t.getMidpoint(new T.Vector3());
      for (const corner of [t.a,t.b,t.c]) {
        spawn = ground.stand(centroid.clone().lerp(corner,.25).toArray());
        if (spawn) break;
      }
    }
    box.max.y = bounds.max.y;
    areas.set(id,{id,box,material,color,spawn,anchor:points[0],shop:r.spaces[i]});
  }
  const units = r.spaces.map(({id}) => areas.get(id));
  const defaultArea = [...areas.values()].find(a => !a.shop && a.spawn) ?? units.find(a => a.spawn);
  write('floor',r.floorId);
  write('system',r.mode === 'station' ? 'STATION  /  ' + r.registration.stationId : 'LOCAL  /  METRES');
  write('frame',r.mode === 'station' ? '車站配準' : '局部座標');
  write('total',units.length);
  write('gaps',r.entrances.length);
  write('area',r.spaces.reduce((n,s) => n+s.areaM2,0).toFixed(1));
  node($('area'),'small','m²');
  const src = [r.plan.source,r.plan.credit,r.plan.license,r.source];
  if (r.registration) {
    const { stationSource, references, features, check } = r.registration;
    src.push(stationSource.source,stationSource.credit,stationSource.license,references.source,references.credit,references.license,
      '檢核最大殘差 ' + metres(check.maxM),...features.map(f => [f.id, f.paid === true ? '付費區' : '', f.restriction].filter(Boolean).join(' · ')));
  }
  write('source',src.join('\n'));
  const detail = (k,v) => { node($('dims'),'dt',k); node($('dims'),'dd',v); };
  for (const [i,area] of units.entries()) {
    const { shop } = area, number = String(i+1).padStart(2,'0');
    const button = area.button = node($('list'),'button');
    button.className = 'unit';
    const chip = node(button,'span',number);
    chip.className = 'swatch'; chip.style.background = area.color;
    const title = node(button,'span');
    node(title,'strong',shop.name);
    node(title,'small',shop.areaM2.toFixed(1)+' m² · '+(shop.entrances.length ? shop.entrances.length+' 處候選' : '無入口證據')+(shop.extrapolated ? ' · 外推' : ''));
    const tag = area.tag = node($('tags'),'button');
    tag.className = 'tag';
    node(tag,'b',number); node(tag,'span',shop.name);
    tag.onclick = button.onclick = () => select(area === selected ? null : area);
  }

  function select(area) {
    selected = area;
    for (const item of units) {
      pressed(item.tag,area === item); pressed(item.button,area === item);
      item.material.color.set(item.color);
      if (area && area !== item) item.material.color.lerp(new T.Color(0xe4eaea),.78);
    }
    $('dims').replaceChildren();
    detail('地坪標高',metres(r.baseM)); detail('牆高',metres(r.wallHeightM));
    detail('開口高度',metres(r.openingHeightM));
    detail('圖面比例',(1000*r.scaleMPerPx).toFixed(2)+' mm/px');
    detail('待複核區域',r.regions.filter(a => a.classification.kind === 'review').length+' 處');
    area?.shop.entrances.forEach((e,i) => detail('候選淨寬 '+(i+1),metres(e.widthM)));
    $('walk').disabled = !(selected ?? defaultArea)?.spawn;
    $('walk').title = $('walk').disabled ? '此區找不到可站立點' : '固定在有支撐的地板上試走';
    change(mode === 'walk' ? 'volume' : mode);
  }
  function render() {
    const walking = mode === 'walk';
    const camera = walking ? eye : ortho;
    renderer.render(scene,camera);
    const shown = [];
    for (const { anchor,tag } of units) {
      tag.hidden = true;
      if (walking) continue;
      const point = anchor.clone().project(camera);
      const x = (1+point.x)*width/2, y = (1-point.y)*height/2;
      if (x < 0 || x > width || y < 60 || y > height-40) continue;
      tag.style.left = x+'px'; tag.style.top = y+'px';
      tag.hidden = false;
      const a = tag.getBoundingClientRect();
      if (a.left < 1 || a.right > width || shown.some(b => a.left < b.right+4 && b.left < a.right+4 && a.top < b.bottom+4 && b.top < a.bottom+4)) tag.hidden = true;
      else shown.push(a);
    }
  }
  function fit() {
    const box = selected?.box ?? bounds, target = box.getCenter(new T.Vector3());
    const top = mode === 'plan';
    ortho.zoom = 1;
    ortho.position.copy(target).addScaledVector(top ? new T.Vector3(0,1,.00001) : new T.Vector3(.46,1.45,1.04),radius*2);
    orbit.target.copy(target);
    orbit.enableRotate = !top;
    orbit.mouseButtons.LEFT = top ? T.MOUSE.PAN : T.MOUSE.ROTATE;
    orbit.touches.ONE = top ? T.TOUCH.PAN : T.TOUCH.ROTATE;
    orbit.update();
    const {x,y,z} = box.getSize(new T.Vector3());
    const size = new T.Vector3(x,y,z), m = ortho.matrixWorldInverse.elements;
    const projected = i => size.dot(new T.Vector3(Math.abs(m[i]),Math.abs(m[i+4]),Math.abs(m[i+8])));
    const unitsPerPx = Math.max(projected(0)/(width*.89),projected(1)/(height*.78));
    ortho.right = width*unitsPerPx/2; ortho.left = -ortho.right;
    ortho.top = height*unitsPerPx/2; ortho.bottom = -ortho.top;
    ortho.updateProjectionMatrix();
  }
  const keys = new Set();
  function change(next) {
    mode = next;
    keys.clear();
    const walking = mode === 'walk', top = mode === 'plan';
    for (const id of ['volume','plan','walk']) pressed($(id),id === mode);
    $('stage').classList.toggle('walking',walking);
    orbit.enabled = grid.visible = pad.visible = !walking;
    $('controls').hidden = !walking;
    $('message').hidden = !walking;
    write('hint',top ? '拖曳平移　滾輪縮放' : '拖曳旋轉　滾輪縮放');
    setEdges();
    wall.visible = !top;
    if (door) door.visible = !top;
    sunlight.castShadow = !top;
    if (walking) {
      foot = (selected ?? defaultArea).spawn;
      eye.position.fromArray(foot); eye.position.y += 1.58;
      eye.rotation.set(0,0,0,'YXZ');
      write('message','拖曳轉向 · WASD 移動 · Esc 返回');
    } else fit();
    render();
  }
  const resize = () => {
    width = canvas.clientWidth; height = canvas.clientHeight;
    renderer.setSize(width,height,false);
    eye.aspect = width/height; eye.updateProjectionMatrix();
    if (mode !== 'walk') fit();
    render();
  };
  resize();
  new ResizeObserver(resize).observe(canvas);
  orbit.addEventListener('change',render);
  for (const id of ['volume','plan','walk']) $(id).onclick = () => change(id);
  $('reset').onclick = () => change(mode);
  $('all').onclick = () => select(null);
  function setEdges() {
    edges.visible = mode !== 'walk' || blocked;
    edges.material.color.set(blocked ? 0xc03935 : 0x4b6467);
    edges.material.linewidth = blocked ? 3.5 : mode === 'plan' ? 2.5 : 1.4;
    edges.material.depthTest = !blocked && mode !== 'plan';
    if (gaps) gaps.visible = mode === 'plan' || blocked;
  }
  $('blocks').onclick = () => {
    blocked = !blocked;
    pressed($('blocks'),blocked);
    setEdges();
    render();
  };
  for (const [id,factor] of [['zoomIn',1.35],['zoomOut',1/1.35]]) $(id).onclick = () => {
    ortho.zoom = T.MathUtils.clamp(ortho.zoom*factor,orbit.minZoom,orbit.maxZoom);
    ortho.updateProjectionMatrix();
    render();
  };
  select(null);
  let look = null;
  canvas.onpointerdown = e => {
    if (mode !== 'walk') return;
    look = e;
    canvas.setPointerCapture(e.pointerId);
  };
  canvas.onpointermove = e => {
    if (mode !== 'walk' || !look || e.pointerId !== look.pointerId) return;
    eye.rotation.y -= (e.clientX-look.clientX)*.006;
    eye.rotation.x = T.MathUtils.clamp(eye.rotation.x-(e.clientY-look.clientY)*.006,-1.35,1.35);
    look = e; render();
  };
  canvas.onlostpointercapture = () => { look = null; };
  let last = 0, frame = 0;
  function advance(time) {
    frame = 0;
    if (!keys.size || mode !== 'walk') return;
    const x = Number(keys.has('d'))-Number(keys.has('a')), z = Number(keys.has('s'))-Number(keys.has('w'));
    const step = Math.max(.01,Math.min(.1,(time-last)*.003))/Math.max(1,Math.hypot(x,z));
    const a = Math.cos(eye.rotation.y), b = Math.sin(eye.rotation.y);
    const next = ground.move(foot,step*(a*x+b*z),step*(a*z-b*x));
    last = time;
    if (next) {
      foot = next;
      eye.position.fromArray(foot); eye.position.y += 1.58;
      $('message').hidden = true;
      render();
    } else {
      write('message','已阻擋 · 牆面、封閉入口或地坪邊界');
      $('message').hidden = false;
    }
    frame = requestAnimationFrame(advance);
  }
  function start(key) {
    if (mode !== 'walk' || !['w','a','s','d'].includes(key)) return;
    keys.add(key);
    if (!frame) { last = performance.now(); frame = requestAnimationFrame(advance); }
  }
  window.addEventListener('keydown',e => {
    if (e.key === 'Escape' && mode === 'walk') change('volume');
    if (!e.metaKey && !e.ctrlKey && !e.altKey) start(e.key.toLowerCase());
  });
  window.addEventListener('keyup',e => keys.delete(e.key.toLowerCase()));
  window.addEventListener('blur',() => keys.clear());
  for (const button of $('controls').children) {
    button.onpointerdown = e => { button.setPointerCapture(e.pointerId); start(button.dataset.key); };
    button.onlostpointercapture = () => keys.delete(button.dataset.key);
  }
  $('loading').hidden = true;
}
inspect().catch(error => {
  write('loading','模型無法顯示。請使用支援 WebGL 2 的瀏覽器。 ' + error.message);
  console.error(error);
});
