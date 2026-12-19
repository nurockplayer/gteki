import { Matrix4, Vector3, type Camera, type Scene } from "three";
import type { Lang } from "../i18n.ts";
import type { SurveyAnchor } from "./surveyAnchors.ts";

// Labels project the public connector, not a point on the ground behind a kiosk.
// Keep the dots on the same TP band as the mesh. No events or ray targets on the map.
export function mountSurveyLabels(tools: HTMLElement, viewport: HTMLElement, scene: Scene,
  anchors: SurveyAnchor[], lang: Lang, focus: (p: Vector3 | null) => void) {
  const layer = document.createElement("div");
  layer.className = "survey-labels";
  layer.setAttribute("aria-hidden", "true");
  viewport.append(layer);
  const select = document.createElement("select");
  select.className = "survey-places";
  const row = tools.querySelector(".survey-city-row") ?? tools;
  row.prepend(select);
  const collator = new Intl.Collator("en", { numeric: true });
  const tags = [...anchors].sort((a,b) => Number(b.kind === "gate") - Number(a.kind === "gate") ||
    collator.compare(a.short.en, b.short.en)).map(a => {
      const el = document.createElement("span");
      el.className = "survey-tag " + a.kind;
      el.hidden = true;
      layer.append(el);
      return { a, el, p: new Vector3(a.east, a.tp, -a.north), half: 0 };
    });
  let low = -Infinity, high = Infinity, dirty = true, lastW = 0, lastH = 0;
  const matrix = new Matrix4(), last = new Matrix4(), point = new Vector3();
  function relabel(next: Lang) {
    lang = next;
    const saved = select.value, jp = lang === "ja";
    const title = jp ? "出口・改札" : "Exits & gates";
    select.setAttribute("aria-label", title);
    const option = (label: string, value: string) => {
      const o = document.createElement("option");
      o.textContent = label; o.value = value;
      return o;
    };
    select.replaceChildren(option(title, ""), option(jp ? "表示しない" : "Hide labels", "-"));
    for (const t of tags) {
      t.el.textContent = t.a.short[lang];
      t.half = 8 + [...t.a.short[lang]].reduce((n, c) => n + (c.charCodeAt(0) < 128 ? 4 : 6), 0);
      select.append(option(t.a.label[lang] + " · T.P. " + t.a.tp.toFixed(2) + " m", t.a.id));
    }
    select.value = saved;
    dirty = true;
  }
  function draw(camera: Camera) {
    if (layer.hidden) return;
    const w = viewport.clientWidth, h = viewport.clientHeight;
    matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    if (!dirty && w === lastW && h === lastH && last.equals(matrix)) return;
    lastW = w; lastH = h; last.copy(matrix); dirty = false;
    const used: { x: number; y: number; half: number }[] = [];
    const limit = w < 650 ? 7 : 17;
    for (const {a, p, el, half} of tags) {
      point.copy(p).applyMatrix4(matrix);
      const x = Math.round((1 + point.x) * w / 2), y = Math.round((1 - point.y) * h / 2);
      el.hidden = Math.abs(point.z) > 1 || (select.value !== "" && a.id !== select.value)
        || a.tp < low || a.tp > high || x < half || x > w - half || y < 40 || y > h - 8 || used.length >= limit
        || used.some(r => Math.abs(r.x - x) < half + r.half + 5 && Math.abs(r.y - y) < 38);
      if (!el.hidden) {
        el.style.transform = "translate(" + x + "px," + y + "px) translate(-50%, -100%) translateY(-12px)";
        used.push({ x, y, half });
      }
    }
  }
  const previous = scene.onAfterRender;
  scene.onAfterRender = function (...args) {
    previous.apply(this, args);
    draw(args[2]);
  };
  select.addEventListener("change", () => {
    dirty = true;
    if (select.value !== "-") focus(tags.find(t => t.a.id === select.value)?.p ?? null);
  });
  relabel(lang);
  return {
    relabel,
    sync(bottom: number, top: number, measuring: boolean, reset = false) {
      if (reset && select.value !== "-") select.value = "";
      if (bottom !== low || top !== high || reset || layer.hidden !== measuring) dirty = true;
      low = bottom; high = top;
      layer.hidden = select.disabled = measuring;
    },
    dispose() { scene.onAfterRender = previous; layer.remove(); select.remove(); },
  };
}
