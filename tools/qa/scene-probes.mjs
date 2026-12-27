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
    // E27 is a separate lightbox, not the similarly named identity board behind
    // the camera. The text plane has varying UVs, the underside uses one texel.
    const lintel = meshes.find(o => o.name === "gate-lintel:face");
    const direct = id === "gate-lintel:face";
    let point, frontFacing;
    if (direct) {
      if (!lintel) return null;
      const { position, normal, uv } = lintel.geometry.attributes;
      const corner = i => camera.position.clone().fromBufferAttribute(position, i).applyMatrix4(lintel.matrixWorld);
      const surface = Array.from({ length: position.count }, (_, i) => i)
        .filter(i => uv.getX(i) === 0 || uv.getX(i) === 1);
      if (surface.length !== 4) throw new Error("unexpected E27 text plane");
      const corners = surface.map(corner);
      const centre = corners.reduce((v, p) => v.add(p), camera.position.clone().setScalar(0)).multiplyScalar(.25);
      const n = camera.position.clone().fromBufferAttribute(normal, surface[0]).transformDirection(lintel.matrixWorld);
      frontFacing = n.dot(camera.position.clone().sub(centre)) > 0;
      point = (i, inset) => i === 0 ? centre.clone() : corners[i-1].clone().lerp(centre, inset);
    } else {
      if (!layout || !face) return null;
      const { position: p, facing: d } = layout;
      frontFacing = (camera.position.x - p.x) * d.x + (-camera.position.z - p.y) * d.y > 0;
      point = (i, inset) => {
        const [u, v] = [[0,0], [-1,-1], [-1,1], [1,-1], [1,1]][i];
        const offset = u * (face.widthM * face.scale / 2 - inset);
        return camera.position.clone().set(p.x - d.y * offset, p.z + v * (face.heightM * face.scale / 2 - inset), -p.y - d.x * offset);
      };
    }
    const ray = new explorer.ray.constructor();
    const samples = [0, 1, 2, 3, 4].map(i => {
      const edge = point(i, 0).project(camera);
      const inFrame = [edge.x, edge.y, edge.z].every(n => Math.abs(n) < 1);
      const target = point(i, .04);
      ray.setFromCamera(target.clone().project(camera), camera);
      ray.near = camera.near;
      ray.far = camera.position.distanceTo(target) + 0.07;
      const hit = inFrame ? castAll(ray, meshes).find(({ object, face }) => {
        const mat = Array.isArray(object.material) ? object.material[face.materialIndex] : object.material;
        return mat.visible && (!mat.transparent || mat.depthWrite);
      }) : null;
      return { x: canvas.left + (1 + edge.x) * canvas.width / 2, y: canvas.top + (1 - edge.y) * canvas.height / 2,
        inFrame, surface: hit?.object.name, drawn: (direct ? hit?.object === lintel : /^sign-faces-\d+$/.test(hit?.object.name)) && hit.point.distanceTo(target) < 0.07 };
    });
    const xs = samples.map(s => s.x), ys = samples.map(s => s.y);
    const blocked = samples.find(s => s.inFrame && !s.drawn);
    return { id, samples, inFrame: samples.every(s => s.inFrame),
      frontFacing,
      nameRect: { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) },
      occluded: blocked ? blocked.surface || "face not drawn" : "none" };
  }
  const sign = gateFace();
  const controls = [];
  for (const el of document.querySelectorAll("button, .topbar a, .minimap, .badge, .chip, .poi-label, .disclaimer")) {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    controls.push({ name: (el.innerText || "").trim().slice(0, 60) || el.className || el.tagName,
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
