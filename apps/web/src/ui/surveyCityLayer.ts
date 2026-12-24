import { type BufferGeometry, DoubleSide, EqualDepth, Group, Mesh, type Scene, ShaderMaterial } from "three";
import type { Lang } from "../i18n.ts";
import { mountRoofLabels, readLandmarks } from "./roofLabels.ts";

// One translucent surface per pixel. Without a depth pass a long sightline through
// a block of towers becomes an opaque blue wall over the underground survey.
const vertexShader = `
  varying vec3 point;
  void main() {
    point = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
  }`;
const fragmentShader = `
  varying vec3 point;
  void main() {
    vec3 n = normalize(cross(dFdx(point), dFdy(point)));
    float roof = smoothstep(.55, .94, abs(n.y));
    float light = clamp(.48 + dot(n.xz, vec2(-.38, .26)), 0., 1.);
    float haze = smoothstep(23., 128., point.y);
    vec3 wall = mix(vec3(.028,.070,.093), vec3(.15,.29,.34), light);
    vec3 ink = mix(wall, vec3(.29,.48,.51), .74 * roof);
    gl_FragColor = vec4(ink, .27 + .08 * haze + .04 * roof);
    #include <colorspace_fragment>
  }`;

function buildings(geometry: BufferGeometry) {
  const layer = new Group();
  layer.name = "survey-city";
  const front = new ShaderMaterial({
    vertexShader, fragmentShader: "void main() { gl_FragColor = vec4(0.); }",
    side: DoubleSide, colorWrite: false, depthWrite: true, transparent: true,
  });
  const shell = new ShaderMaterial({
    vertexShader, fragmentShader, side: DoubleSide, depthWrite: false, depthFunc: EqualDepth,
    transparent: true, toneMapped: false,
  });
  front.forceSinglePass = shell.forceSinglePass = true;
  const depth = new Mesh(geometry, front), colour = new Mesh(geometry, shell);
  depth.renderOrder = 0;
  colour.renderOrder = 1;
  layer.add(depth, colour);
  return { layer, dispose() { geometry.dispose(); front.dispose(); shell.dispose(); } };
}

const text = {
  ja: { title: "地上建物", loading: "読込中…", partial: "一部の外形のみ・計測対象外", retry: "建物を再読込", names: "建物名は出入口ではありません" },
  en: { title: "Buildings", loading: "Loading…", partial: "Partial coverage · Excluded from measurements", retry: "Retry buildings", names: "Building names are not entrances" },
};

// The layer is a sibling of the survey mesh. It never participates in picking, floor cuts,
// camera fitting or routing. Changing station can dispose this view while a chunk is loading.
export function mountSurveyCity(tools: HTMLElement, scene: Scene, lang: Lang, load: () => Promise<BufferGeometry | null>, viewport?: HTMLElement | null) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "survey-buildings";
  const detail = document.createElement("small");
  detail.className = "survey-city-note";
  const row = document.createElement("div");
  row.className = "survey-city-row";
  row.append(button, detail);
  tools.append(row);
  let live = true, pending = false, failed = false;
  let built: ReturnType<typeof buildings> | undefined, roofs: ReturnType<typeof mountRoofLabels> | undefined;
  function relabel(next: Lang) {
    lang = next;
    const t = text[lang], on = !!built?.layer.visible;
    button.textContent = pending ? t.loading : failed ? t.retry : t.title;
    button.disabled = pending;
    button.setAttribute("aria-pressed", String(on));
    button.setAttribute("aria-busy", String(pending));
    button.title = t.partial;
    detail.hidden = !on;
    detail.textContent = roofs ? `${t.partial} · ${t.names}` : t.partial;
    roofs?.show(on);
    roofs?.relabel(lang);
  }
  button.addEventListener("click", async () => {
    if (!live || pending) return;
    if (built) { built.layer.visible = !built.layer.visible; relabel(lang); return; }
    pending = true;
    relabel(lang);
    try {
      const geometry = await load();
      if (!live) { geometry?.dispose(); return; }
      failed = geometry === null;
      if (geometry) {
        built = buildings(geometry);
        scene.add(built.layer);
        const marks = viewport ? readLandmarks(geometry) : [];
        if (viewport && marks.length) roofs = mountRoofLabels(viewport, scene, marks, lang);
      }
    } catch { failed = true; }
    finally { pending = false; if (live) relabel(lang); }
  });
  relabel(lang);
  return {
    relabel,
    dispose() {
      live = false;
      row.remove();
      roofs?.dispose(); roofs = undefined;
      if (built) { scene.remove(built.layer); built.dispose(); built = undefined; }
    },
  };
}
