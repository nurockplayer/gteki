// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
// These functions run in the page. Keep the live camera, labels and HUD in place.
export function readSign(id) {
  const g = window.__gteki;
  const { explorer, castAll } = g.scanProbe();
  const { camera, world, avatar } = explorer;
  const canvas = explorer.renderer.domElement.getBoundingClientRect();
  function gateFace() {
    // Same face coordinates and rim allowance as the Exit 35 golden sign probe.
    const meshes = [];
    let layout, face;
    world.updateMatrixWorld(true);
    camera.updateMatrixWorld(true);
    world.traverseVisible(o => {
      if (o.isMesh && !avatar.getObjectById(o.id)) meshes.push(o);
      if (o.userData.gteki_role !== "sign") return;
      layout ??= o.userData.layouts?.find(l => l.id === id);
      face ??= o.userData.faces?.find(f => f.id === id && f.side === "front");
    });
    if (!layout || !face) return null;
    const { position: p, facing: d } = layout;
    const ray = new explorer.ray.constructor();
    const samples = [[0, 0], [-1, -1], [-1, 1], [1, -1], [1, 1]].map(([u, v]) => {
      const point = inset => {
        const offset = u * (face.widthM * face.scale / 2 - inset);
        return camera.position.clone().set(p.x - d.y * offset, p.z + v * (face.heightM * face.scale / 2 - inset), -p.y - d.x * offset);
      };
      const edge = point(0).project(camera);
      const inFrame = [edge.x, edge.y, edge.z].every(n => Math.abs(n) < 1);
      const target = point(0.04);
      ray.setFromCamera(target.clone().project(camera), camera);
      ray.near = camera.near;
      ray.far = camera.position.distanceTo(target) + 0.07;
      const hit = inFrame && castAll(ray, meshes).find(({ object, face }) => {
        const mat = Array.isArray(object.material) ? object.material[face.materialIndex] : object.material;
        return mat.visible && (!mat.transparent || mat.depthWrite);
      });
      return { x: canvas.left + (1 + edge.x) * canvas.width / 2, y: canvas.top + (1 - edge.y) * canvas.height / 2,
        inFrame, surface: hit?.object.name, drawn: /^sign-faces-\d+$/.test(hit?.object.name) && hit.point.distanceTo(target) < 0.07 };
    });
    const xs = samples.map(s => s.x), ys = samples.map(s => s.y);
    const blocked = samples.find(s => s.inFrame && !s.drawn);
    return { id, samples, inFrame: samples.every(s => s.inFrame),
      frontFacing: (camera.position.x - p.x) * d.x + (-camera.position.z - p.y) * d.y > 0,
      nameRect: { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) },
      occluded: blocked ? blocked.surface || "face not drawn" : "none" };
  }
  const sign = id.startsWith("identity:") ? g.identity().find(b => b.id === id) ?? null : gateFace();
  const controls = [];
  for (const el of document.querySelectorAll("button, .topbar a, .minimap, .badge, .chip, .poi-label, .disclaimer")) {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    controls.push({ name: el.innerText.trim().slice(0, 60) || el.className || el.tagName,
      x0: r.left, y0: r.top, x1: r.right, y1: r.bottom });
  }
  return { sign, controls };
}

export function readRoute(ids) {
  const g = window.__gteki;
  const { from, to } = g.routeEndpoints();
  const panel = document.querySelector("#search-panel").closest("[data-panel]")?.dataset.panel;
  const labels = ids.map(id => {
    const button = document.querySelector(`button[data-poi="${id}"]`);
    if (!button?.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return null;
    const rect = button.getBoundingClientRect();
    const hits = [[.5, .5], [.06, .5], [.94, .5], [.5, .15], [.5, .85]].filter(([u, v]) =>
      !button.disabled && button.contains(document.elementFromPoint(rect.left + u * rect.width, rect.top + v * rect.height))).length;
    return { id, hits, rect: rect.toJSON(), inFrame: rect.width > 0 && rect.height > 0 &&
      rect.left >= 0 && rect.right <= innerWidth && rect.top >= 0 && rect.bottom <= innerHeight };
  }).filter(Boolean);
  return { from, to, panel, labels };
}
