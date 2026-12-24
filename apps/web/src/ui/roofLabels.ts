import { Matrix4, Vector3, type BufferGeometry, type Camera, type Scene } from "three";
import type { Lang } from "../i18n.ts";

// Producer data: geometry.userData.surveyLandmarks. Names only, never entrances or routes.
export type Landmark = { id: string; e: number; n: number; tp: number; ja: string; en: string };
const name = (v: unknown) => typeof v === "string" && v.trim().length > 0 && v.length <= 40 ? v.trim() : "";

export function readLandmarks(geometry: BufferGeometry): Landmark[] {
  const raw = geometry.userData?.surveyLandmarks, seen = new Set<string>(), out: Landmark[] = [];
  if (!Array.isArray(raw)) return out;
  for (const r of raw) {
    if (out.length >= 5) break;
    if (!r || typeof r !== "object") continue;
    const { id, e, n, tp } = r as Record<string, unknown>, ja = name((r as Landmark).ja), en = name((r as Landmark).en);
    if (typeof id !== "string" || !id || seen.has(id) || !ja || !en) continue;
    if (![e, n, tp].every(v => typeof v === "number" && Number.isFinite(v))) continue;
    seen.add(id);
    out.push({ id, e: e as number, n: n as number, tp: tp as number, ja, en });
  }
  return out;
}

// Passive reference text at roof points. No events, no ray targets; DOM is touched only when the view changes.
export function mountRoofLabels(viewport: HTMLElement, scene: Scene, marks: Landmark[], lang: Lang) {
  const layer = document.createElement("div");
  layer.className = "survey-roofs";
  layer.setAttribute("aria-hidden", "true");
  layer.hidden = true;
  viewport.append(layer);
  const tags = marks.map(m => {
    const el = document.createElement("span");
    el.className = "survey-roof";
    el.hidden = true;
    layer.append(el);
    return { m, el, p: new Vector3(m.e, m.tp, -m.n), half: 0 };
  });
  let dirty = true, lastW = 0, lastH = 0, live = true;
  const matrix = new Matrix4(), last = new Matrix4(), point = new Vector3();
  function relabel(next: Lang) {
    lang = next;
    for (const t of tags) {
      t.el.textContent = t.m[lang];
      t.half = 8 + [...t.m[lang]].reduce((n, c) => n + (c.charCodeAt(0) < 128 ? 3 : 6), 0);
    }
    dirty = true;
  }
  function draw(camera: Camera) {
    if (layer.hidden) return;
    const w = viewport.clientWidth, h = viewport.clientHeight;
    matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    if (!dirty && w === lastW && h === lastH && last.equals(matrix)) return;
    lastW = w; lastH = h; last.copy(matrix); dirty = false;
    const used: { x: number; y: number; half: number }[] = [];
    for (const { p, el, half } of tags) {
      point.copy(p).applyMatrix4(matrix);
      const x = Math.round((1 + point.x) * w / 2), y = Math.round((1 - point.y) * h / 2);
      const off = !(Math.abs(point.z) <= 1) || x < half || x > w - half || y < 48 || y > h - 8
        || used.some(r => Math.abs(r.x - x) < half + r.half + 6 && Math.abs(r.y - y) < 34);
      el.hidden = off;
      if (!off) { el.style.transform = `translate(${x}px,${y}px) translate(-50%,-100%) translateY(-6px)`; used.push({ x, y, half }); }
    }
  }
  const previous = scene.onAfterRender;
  const hook: Scene["onAfterRender"] = function (this: Scene, ...args) {
    previous.apply(this, args);
    if (live) draw(args[2]);
  };
  scene.onAfterRender = hook;
  relabel(lang);
  return {
    relabel,
    show(on: boolean) { if (layer.hidden === on) { layer.hidden = !on; dirty = true; } },
    dispose() { live = false; if (scene.onAfterRender === hook) scene.onAfterRender = previous; layer.remove(); },
  };
}
