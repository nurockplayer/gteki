// Detached, preview-only survey viewer. The source has TP levels, not named floors;
// a cut is an elevation range, never a navigation layer or an inferred connection.
import { Box3, Color, Raycaster, Scene, Vector2, Vector3 } from "three";
import type { StationSceneModule } from "@gteki/scene-api";
import type { Explorer } from "../explorer/explorer.ts";
import type { Lang } from "../i18n.ts";
import { createMarker, frameOf, pick, ruler, stale, where, words } from "./surveyMeasure.ts";
import type { StationBundle } from "@gteki/schema";
import { surveyAnchors } from "./surveyAnchors.ts";
import { surveyPick } from "./surveyPinPlan.ts";
import { mountSurveyLabels } from "./surveyLabels.ts";
import "./surveySection.css";
import { sectionAt } from "./surveyColumn.ts";
import { surveyFootprint } from "./surveyFootprint.ts";
import { surveyGrid } from "./surveyGrid.ts";
import { mountSurveyCity } from "./surveyCityLayer.ts";

type Model = Awaited<ReturnType<NonNullable<StationSceneModule["surveySection"]>>>;
const copy = {
  ja: { shinjuku: "新宿駅周辺の地下空間", ikebukuro: "池袋駅周辺の地下空間", empty: "この標高帯に測量面はありません", all: "全体", back: "構内図に戻る", cut: "断面の標高", guide: "図をタップして拡大・計測", reset: "全域を表示", note: "2023年測量 · 経路案内対象外", src: "PLATEAU 加工", locate: "位置関係", unavailable: "位置関係を表示できませんでした" },
  en: { shinjuku: "Underground Shinjuku", ikebukuro: "Underground Ikebukuro", empty: "No surfaces in this elevation range", all: "All", back: "Station map", cut: "Section elevation", guide: "Tap the model to zoom and measure", reset: "Fit to view", note: "2023 survey · No routing", src: "Adapted from PLATEAU", locate: "Area map", unavailable: "Area map unavailable" },
};
// The survey class describes the face at the pin, not a usable entrance.
const faceNames = {
  ja: ["床面", "内壁", "設備", "扉面", "窓面"],
  en: ["Floor", "Wall", "Fitment", "Door panel", "Window"],
} as const;
function button(parent: HTMLElement, click: () => void) {
  const b = document.createElement("button");
  b.type = "button";
  b.addEventListener("click", click);
  parent.append(b);
  return b;
}

export function mountSurveySection(panel: HTMLElement, viewer: Explorer, model: Model, station: string, lang: Lang, back: () => void, base?: StationBundle) {
  const { root, bounds } = model;
  // The levels session supplies its public base, not the station's expanded preview.
  const owner = panel.closest<HTMLElement>(".app");
  const plan = viewer.previewNext && owner && model.origin && base?.station?.origin
    ? surveyFootprint(root, model.origin, station, base) : null;
  const scene = new Scene();
  scene.background = new Color(0x16242c);
  const grid = surveyGrid();
  scene.add(root, grid);
  const tools = document.createElement("div");
  tools.className = "survey-tools";
  const title = document.createElement("strong");
  const note = document.createElement("small");
  const tabs = document.createElement("div");
  const elevation = document.createElement("output");
  const slider = document.createElement("input");
  const point = document.createElement("output");
  const row = document.createElement("div");
  const credit = document.createElement("a");
  const ikebukuro = station === "ikebukuro";
  const district = ikebukuro ? "13116-toshima-ku" : "13104-shinjuku-ku";
  credit.href = `https://www.geospatial.jp/ckan/dataset/plateau-${district}-2025`;
  credit.target = "_blank";
  credit.rel = "noopener noreferrer";
  // Measuring is its own mode: taps pin A then B and never zoom; leaving the mode drops the pins.
  const measure = button(row, () => {
    measuring = !measuring;
    measure.setAttribute("aria-pressed", String(measuring));
    sel = [];
    pin = null;
    show();
  });
  measure.className = "survey-measure";
  measure.setAttribute("aria-pressed", "false");
  measure.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 10.5 10.5 2.5l3 3-8 8zM4.5 8.5 6 10m.5-3.5 1 1m1-3L10 6"/></svg><span></span>';
  const reset = button(row, fit);
  const leave = button(row, back);
  tools.append(title, note, tabs, elevation, slider, point, row, credit);
  const city = viewer.surveyCity && mountSurveyCity(tools, scene, lang, viewer.surveyCity, ikebukuro ? null : viewer.renderer.domElement.parentElement);
  panel.append(tools);
  panel.classList.add("survey-open");
  slider.type = "range";
  slider.min = String(Math.floor(bounds.min.y));
  slider.max = String(Math.ceil(bounds.max.y));
  slider.step = "0.1";
  slider.value = ikebukuro ? "28" : "30";
  let low = bounds.min.y, high = bounds.max.y;
  let framing: Box3 | null = bounds;
  let measuring = false, sel: Vector3[] = [], pin: Vector3 | null = null;
  let panelIndex = -1;
  const geo = frameOf(model.origin), marker = createMarker();
  scene.add(...marker.parts);
  const anchors = ikebukuro && base?.station?.origin && city ? surveyAnchors(base) : [];
  const host = viewer.renderer.domElement.parentElement;
  const places = host && anchors.length ? mountSurveyLabels(tools, host, scene, anchors, lang, p => {
    if (!p) { fit(); return; }
    if (p.y < low || p.y > high) slice(null, true);
    pin = null;
    show();
    viewer.frameAll(new Box3().setFromCenterAndSize(p, new Vector3(48, 10, 48)));
  }) : undefined;
  // A close inspection borrows this renderer only. It owns neither the orbit camera
  // nor the route. The cutaway (including its height band and pin) stays intact.
  type Lens = ReturnType<typeof import("./surveyEye.ts").surveyLens>;
  let lens: Lens | undefined, view: ReturnType<Lens["open"]> = null;
  let locator: ReturnType<typeof import("./surveyLocator.ts").openSurveyLocator> | undefined;
  let loading = 0, mapFailed = false;
  const views = document.createElement("div");
  views.className = "survey-views";
  const inspect = button(views, () => void lookInside());
  inspect.className = "survey-inspect";
  if (!model.loadEnvelope) inspect.remove();
  const locate = button(views, () => void areaMap());
  locate.className = "survey-locate";
  locate.setAttribute("aria-haspopup", "dialog");
  if (!plan) locate.remove();
  const message = document.createElement("small");
  message.setAttribute("role", "status");
  message.hidden = true;
  if (views.childElementCount) row.before(views, message);
  function syncViews() {
    inspect.disabled = measuring || !!locator || locate.hasAttribute("aria-busy");
    locate.disabled = !!view || inspect.hasAttribute("aria-busy");
    locate.setAttribute("aria-expanded", String(!!locator));
  }
  function backToSection(restore = true) {
    ++loading;
    const opener = view ? inspect : locator || locate.hasAttribute("aria-busy") ? locate : null;
    inspect.removeAttribute("aria-busy");
    locate.removeAttribute("aria-busy");
    locator?.dispose();
    locator = undefined;
    if (view) {
      view.dispose();
      view = null;
      viewer.setSurveyScene(scene);
    }
    syncViews();
    if (restore && opener?.isConnected) opener.focus({ preventScroll: true });
  }
  // The modal consumes Escape when open. During the import, keep it from closing the whole levels panel.
  tools.addEventListener("keydown", e => {
    if (e.key !== "Escape" || e.isComposing || e.keyCode === 229 || !locate.hasAttribute("aria-busy")) return;
    e.preventDefault();
    e.stopPropagation();
    backToSection();
  });
  async function areaMap() {
    if (!owner || !plan || !base || !locate.isConnected || locate.disabled || locator || locate.hasAttribute("aria-busy")) return;
    const request = ++loading;
    mapFailed = false;
    message.hidden = true;
    locate.setAttribute("aria-busy", "true");
    syncViews();
    try {
      const { openSurveyLocator } = await import("./surveyLocator.ts");
      if (request !== loading || !locate.isConnected || !owner.contains(locate)) return;
      locator = openSurveyLocator(owner, plan, lang, () => {
        if (request === loading) backToSection();
      }, {
        base, city: viewer.surveyCity, pick: surveyPick(measuring, sel, pin),
        // The ruler's map stays read-only. A floor choice changes only the detached survey camera.
        ...(!measuring && plan.heights && {
          sectionAt: (e: number, n: number) => sectionAt(plan, e, n),
          onSection(e: number, n: number, tp: number) {
            if (request !== loading || !locator || !sectionAt(plan, e, n).includes(tp)) return;
            backToSection();
            slider.value = tp.toFixed(1);
            slice(slider.valueAsNumber);
            focusSurface(new Vector3(e, tp, -n), 0);
          },
        }),
      });
    } catch {
      if (request !== loading) return;
      mapFailed = true;
      message.textContent = copy[lang].unavailable;
      message.hidden = false;
    } finally {
      if (request === loading) {
        locate.removeAttribute("aria-busy");
        syncViews();
      }
    }
  }
  async function lookInside() {
    if (!model.loadEnvelope || !host || inspect.disabled || view || inspect.hasAttribute("aria-busy")) return;
    mapFailed = false;
    const request = ++loading;
    const floorHint = () => lang === "ja" ? "広く平らな床面を選んでください" : "Pick a clear, level floor area";
    const report = (text: string) => { message.hidden = false; message.textContent = text; };
    if (pin ? panelIndex !== 0 : low > bounds.min.y || high < bounds.max.y) return report(floorHint());
    const selected = pin;
    message.hidden = true;
    inspect.setAttribute("aria-busy", "true");
    syncViews();
    try {
      if (!lens) {
        const { surveyLens } = await import("./surveyEye.ts");
        if (loading !== request) return;
        const envelope = await model.loadEnvelope();
        if (loading !== request) { envelope.dispose(); return; }
        try { lens = surveyLens(root, envelope); }
        catch (error) { envelope.dispose(); throw error; }
      }
      view = lens.open(host, lang, ikebukuro, selected, backToSection);
      if (!view) return report(floorHint());
      viewer.setSurveyScene(view.scene, view.frame);
    } catch {
      if (loading === request) {
        backToSection();
        report(lang === "ja" ? "内部モデルを開けませんでした" : "Interior view unavailable");
      }
    } finally {
      if (loading === request) {
        inspect.removeAttribute("aria-busy");
        syncViews();
      }
    }
  }
  function show(languageChange = false) {
    if (languageChange) {
      view?.relabel(lang);
      locator?.relabel(lang);
    } else {
      backToSection(false);
      mapFailed = false;
    }
    locate.textContent = copy[lang].locate;
    inspect.textContent = lang === "ja" ? (pin ? "選択した床から見る" : "地下空間を観察") : (pin ? "Inspect selected floor" : "Look inside");
    message.hidden = !mapFailed;
    if (mapFailed) message.textContent = copy[lang].unavailable;
    places?.sync(low, high, measuring);
    const face = pin && faceNames[lang][panelIndex];
    note.textContent = face ? `${face} · ${copy[lang].note}` : copy[lang].note;
    marker.show(measuring ? sel : pin ? [pin] : [], measuring);
    point.value = !framing ? copy[lang].empty : measuring ? ruler(sel, lang) : pin ? where(pin, geo) : copy[lang].guide;
  }
  const bands = ikebukuro ? [null, 26, 28, 30, 32] : [null, 16, 25, 30, 33];
  const keys = bands.map(h => button(tabs, () => {
    if (h !== null) slider.value = String(h);
    slice(h);
    fit();
  }));
  function slice(h: number | null, keepPlace = false) {
    low = h === null ? bounds.min.y : h - 0.8;
    high = h === null ? bounds.max.y : h + 1.6;
    grid.position.y = low - 0.35;
    model.slice(low, high);
    framing = h === null ? bounds : model.bandBounds(low, high);
    elevation.value = `T.P. ${low.toFixed(1)} – ${high.toFixed(1)} m`;
    keys.forEach((b, i) => b.setAttribute("aria-pressed", String(bands[i] === h)));
    reset.disabled = !framing;
    places?.sync(low, high, measuring, !keepPlace);
    pin = null;
    if (stale(sel, low, high)) sel = [];
    show();
  }
  slider.addEventListener("input", () => slice(slider.valueAsNumber));
  // Do not move the camera on every input while scrubbing.
  slider.addEventListener("change", fit);
  slider.addEventListener("keydown", e => {
    if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown"].includes(e.key)) e.stopPropagation();
  });
  function fit() {
    if (!framing) return;
    places?.sync(low, high, measuring, true);
    pin = null;
    show();
    const outline = model.bandOutline?.(low, high);
    if (outline?.length) viewer.frameAll(framing, { levelPoints: outline });
    else viewer.frameAll(framing);
  }
  function relabel(next: Lang) {
    lang = next;
    city?.relabel(lang);
    places?.relabel(lang);
    const t = copy[lang];
    title.textContent = ikebukuro ? t.ikebukuro : t.shinjuku;
    slider.setAttribute("aria-label", t.cut);
    keys.forEach((b, i) => b.textContent = bands[i] === null ? t.all : String(bands[i]));
    reset.textContent = t.reset;
    leave.textContent = t.back;
    credit.textContent = t.src;
    measure.lastElementChild!.textContent = words[lang].measure;
    measure.title = words[lang].tip;
    show(true);
  }

  // Use actual triangles (including the section cut), not a pick on the base station's floor.
  const canvas = viewer.renderer.domElement;
  let press: { x: number; y: number } | null = null;
  function down(e: PointerEvent) { press = e.isPrimary ? { x: e.clientX, y: e.clientY } : null; }
  function cancel() { press = null; }
  function tap(e: MouseEvent) {
    const start = press;
    press = null;
    if (!start || Math.hypot(start.x - e.clientX, start.y - e.clientY) > 5) return;
    const r = canvas.getBoundingClientRect();
    const ray = new Raycaster();
    ray.setFromCamera(new Vector2((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2), viewer.camera);
    const hit = ray.intersectObject(root, true).find(h =>
      h.object.type === "Mesh" && h.point.y >= low - 0.0005 && h.point.y <= high + 0.0005);
    if (!hit) return;
    const p = hit.point.clone();
    if (measuring) { sel = pick(sel, p); return show(); }
    focusSurface(p, hit.face?.materialIndex ?? -1);
  }
  function focusSurface(p: Vector3, face: number) {
    panelIndex = face;
    pin = p;
    show();
    viewer.frameAll(new Box3().setFromCenterAndSize(p, new Vector3(32, 6, 32)));
  }
  // The caller owns the loaded model until this mount succeeds. Release everything
  // attached here even if the first cut or camera fit fails, without disposing the model twice.
  function detach() {
    backToSection(false);
    lens?.dispose();
    lens = undefined;
    canvas.removeEventListener("pointerdown", down);
    canvas.removeEventListener("pointercancel", cancel);
    canvas.removeEventListener("click", tap);
    panel.classList.remove("survey-open");
    tools.remove();
    scene.remove(root, grid);
    grid.geometry.dispose();
    grid.material.dispose();
    places?.dispose();
    city?.dispose();
    marker.dispose();
  }
  try {
    viewer.setSurveyScene(scene);
    slice(null);
    relabel(lang);
    fit();
    keys[0]!.focus({ preventScroll: true });
    canvas.addEventListener("pointerdown", down);
    canvas.addEventListener("pointercancel", cancel);
    canvas.addEventListener("click", tap);
  } catch (error) {
    detach();
    throw error;
  }
  return {
    bounds, relabel,
    dispose() {
      detach();
      viewer.setSurveyScene(null);
      model.dispose();
    },
  };
}
