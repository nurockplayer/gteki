// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { NpcLibrary } from '../../../../stations/shared/npc/actor.ts';

export function studio(viewer, url) {
  const library = new NpcLibrary(url);
  const renderer = new T.WebGLRenderer({ alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.domElement.setAttribute('aria-label', '拖曳旋轉人物，滾輪縮放');
  viewer.append(renderer.domElement);
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(31, 1, .02, 55);
  const orbit = new OrbitControls(camera, renderer.domElement);
  orbit.enablePan = false;
  orbit.minDistance = .45;
  orbit.maxDistance = 24;
  orbit.maxPolarAngle = Math.PI * .54;
  const sky = new T.HemisphereLight(0xfffaf0, 0xc1cbd0, 1.65);
  const key = new T.DirectionalLight(0xfff3e8, 2.2);
  key.position.set(-3, 4, 3);
  const rim = new T.DirectionalLight(0xd7edff, 2.0);
  rim.position.set(2, 2, -3);
  scene.add(sky, key, rim);
  const shadow = document.createElement('canvas');
  shadow.width = shadow.height = 128;
  const ctx = shadow.getContext('2d');
  const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  gradient.addColorStop(0, '#12242766');
  gradient.addColorStop(1, '#12242700');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 128, 128);
  const shade = new T.MeshBasicMaterial({ map: new T.CanvasTexture(shadow), transparent: true, depthWrite: false });
  const floor = new T.PlaneGeometry(1.1, .82);
  let actors = [], scope = 'body', generation = 0, height = 1.7;
  let playing = true, walk = true, time = .42, last = 0;

  function frame() {
    const face = scope === 'face', group = scope === 'group';
    const y = face ? height - .165 : height * .49;
    const span = group ? (actors.length - 1) * .83 + 1.15 : face ? .47 : 1;
    const d = Math.max(face ? .59 : 2.65, span / camera.aspect) / (2 * Math.tan(camera.fov * Math.PI / 360));
    camera.position.set(0, y + (face ? .02 : .38), d);
    orbit.target.set(0, y, 0);
    orbit.update();
  }
  const resize = new ResizeObserver(() => {
    camera.aspect = viewer.clientWidth / viewer.clientHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(viewer.clientWidth, viewer.clientHeight, false);
    frame();
  });
  resize.observe(viewer);
  renderer.setAnimationLoop(now => {
    if (playing) time += Math.min(.08, (now - last) / 1000);
    last = now;
    actors.forEach((a, i) => a.pose(time / 1.2 + i * .39, time + i * .73, walk ? 1 : 0));
    renderer.render(scene, camera);
  });
  return {
    async display(selection, tier, view) {
      const revision = ++generation;
      const loaded = [];
      // An obsolete selection must never win a race against a fast second click.
      try {
        await Promise.all(selection.map(async ({ model, bag }, i) => {
          const a = await library.actor(model, tier, bag);
          if (!a) return;
          if (revision !== generation) a.dispose();
          else loaded[i] = a;
        }));
      } catch (error) {
        if (revision !== generation) return;
        generation++;
        loaded.forEach(a => a.dispose());
        throw error;
      }
      if (revision !== generation) {
        loaded.forEach(a => a.dispose());
        return false;
      }
      actors.forEach(a => a.dispose());
      actors = loaded;
      scope = view;
      height = Math.max(...selection.map(item => item.model.height));
      actors.forEach((a, i) => {
        const oval = new T.Mesh(floor, shade);
        oval.rotation.x = -Math.PI / 2;
        a.root.position.x = (i - (actors.length - 1) / 2) * .83;
        if (view === 'group') {
          a.root.position.z = i % 2 ? .18 : -.18;
          a.root.rotation.y = .15 * Math.sin(i * 5);
        }
        a.root.add(oval);
        scene.add(a.root);
      });
      frame();
      return true;
    },
    frame,
    motion(value) { walk = value === 'walk'; },
    toggle() { playing = !playing; return playing; },
    dispose() {
      generation++;
      resize.disconnect();
      renderer.setAnimationLoop(null);
      actors.forEach(a => a.dispose());
      library.dispose();
      orbit.dispose();
      floor.dispose();
      shade.map.dispose();
      shade.dispose();
      renderer.dispose();
    },
  };
}
