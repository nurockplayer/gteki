// Only the detached 2023 model can instantiate this lens. It borrows the section mesh;
// the avatar, navigation graph, station camera and section's cut planes never move.
import { Color, Mesh, PerspectiveCamera, Scene, Vector3, type BufferGeometry, type Material, type Object3D } from "three";
import type { Lang } from "../i18n.ts";
import { surveyEyeControls } from "./surveyEyeControls.ts";
import { inspectionFinishes } from "./surveyEyeFinish.ts";
import { surveyEyeOcclusion } from "./surveyEyeOcclusion.ts";
import { surveyEyeGround } from "./surveyEyeGround.ts";
import { surveyEyePlot } from "./surveyEyePlot.ts";
import { surveyEyeReveal } from "./surveyEyeReveal.ts";

export function surveyLens(root: Object3D, envelope: BufferGeometry) {
  const section = root.children.find((o): o is Mesh<BufferGeometry> => o instanceof Mesh);
  if (!section) throw new Error("Survey surface missing");
  section.updateWorldMatrix(true, false);
  const ceiling = new Mesh<BufferGeometry, Material[]>(envelope, []);
  const ground = surveyEyeGround(section, ceiling);
  const shadows = surveyEyeOcclusion(section);
  // Door and Window panels fitted once per lens. When none fit, the section draws them as before.
  const reveal = surveyEyeReveal(section);
  const openings = reveal && new Mesh<BufferGeometry, Material[]>(reveal.geometry, []);
  const field = new Scene();
  field.background = new Color(0x697983);
  const surface = new Mesh<BufferGeometry, Material[]>(section.geometry, []);
  surface.matrixAutoUpdate = false;
  surface.matrix.copy(section.matrixWorld);
  field.add(surface, ceiling);
  if (openings) {
    openings.matrixAutoUpdate = false;
    openings.matrix.copy(section.matrixWorld);
    field.add(openings);
  }
  return {
    dispose() {
      shadows.dispose();
      reveal?.dispose();
      field.clear();
      envelope.dispose();
    },
    open(host: HTMLElement, lang: Lang, ikebukuro: boolean, selection: Vector3 | null, leave: () => void) {
      // Survey-only views chosen on continuous FloorSurface in the source datum,
      // in [east, TP, -north]. Never seek another floor if the requested spot is blocked.
      const start = ikebukuro ? new Vector3(-161, 27.91, -129) : new Vector3(71, 33.333, -486);
      const first = ground.stand(selection ?? start);
      if (!first) return null;
      const camera = new PerspectiveCamera(69, 1, .045, 94);
      let foot = first, yaw = (ikebukuro ? 120 : 90) * Math.PI / 180, pitch = -.063;
      shadows.update(first);
      const paint = inspectionFinishes(first.y, yaw, ikebukuro, shadows.uniforms, !!openings);
      // Missing slots skip their group, so fitted openings replace the Door and Window draws one for one.
      surface.material = openings ? paint.floor.slice(0, 3) : paint.floor;
      if (openings) openings.material = paint.openings;
      ceiling.material = paint.overhead;
      // The inset reads the same measured surfaces and safe foot as the lens.
      // Keep its canvas and cached cut local to this open view.
      const canvas = document.createElement("canvas");
      const plot = surveyEyePlot(section, ceiling, canvas, ikebukuro);
      // People illustrate scale only. They never enter a station graph or the floor-plan overlay.
      // Bind the decorations to this inspection, not the lens shared by future visits.
      type Figures = ReturnType<typeof import("./surveyFigures.ts").surveyFigures>;
      const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)");
      let figures: Figures | undefined, revision = 0, closed = false;
      function clearFigures() {
        ++revision;
        if (figures) {
          field.remove(figures.group);
          figures.dispose();
          figures = undefined;
        }
      }
      async function setFigures(enable: boolean) {
        if (closed) return false;
        clearFigures();
        if (!enable) return false;
        const token = revision;
        const [{ surveyScaleSpans }, { surveyFigures }] = await Promise.all([
          import("./surveyScaleSpans.ts"), import("./surveyFigures.ts"),
        ]);
        if (token !== revision) return false;
        const low = !!window.matchMedia?.("(max-width: 720px), (pointer: coarse) and (max-height: 720px)")?.matches;
        const spans = surveyScaleSpans(ground, foot, low ? 16 : 24).slice(0, low ? 8 : 16);
        if (!spans.length) return false;
        figures = surveyFigures(spans, low, ground.seat);
        field.add(figures.group);
        return true;
      }
      const controls = surveyEyeControls(host, lang, leave, plot.available ? canvas : undefined, setFigures);
      let plotFoot: Vector3 | undefined, plotYaw = NaN;
      const v = new Vector3();
      return {
        scene: field,
        relabel: (next: Lang) => controls.relabel(next),
        frame(dt: number) {
          const aspect = host.clientWidth / Math.max(1, host.clientHeight);
          if (aspect > 0 && aspect !== camera.aspect) {
            camera.fov = aspect < .85 ? 82 : aspect > 1.8 ? 60 : 69;
            camera.aspect = aspect;
            camera.updateProjectionMatrix();
          }
          const time = Math.min(.05, Math.max(0, dt));
          const input = controls.step(time);
          yaw += input.yaw;
          pitch = Math.min(1.32, Math.max(-1.38, pitch + input.pitch));
          const f = input.forward, r = input.right, s = Math.sin(yaw), c = Math.cos(yaw);
          v.set(s * f + c * r, 0, -c * f + s * r).multiplyScalar(time * 2.05);
          let blocked = false;
          if (v.lengthSq() > 1e-10) {
            const next = ground.move(foot, v);
            blocked = next.distanceToSquared(foot) < 1e-12;
            foot = next;
            shadows.update(foot);
          }
          camera.rotation.set(pitch, -yaw, 0, "YXZ");
          camera.position.copy(foot);
          camera.position.y += 1.58;
          figures?.update(reduced?.matches ? 0 : time, camera.position);
          controls.status(yaw * 180 / Math.PI, foot.y, blocked);
          if (plot.available && !canvas.hidden && (plotYaw !== yaw || !plotFoot?.equals(foot))) {
            plot.update(foot, yaw);
            plotFoot = foot;
            plotYaw = yaw;
          }
          return camera;
        },
        dispose() {
          closed = true;
          clearFigures();
          controls.dispose();
          plot.dispose();
          canvas.width = canvas.height = 0;
          paint.dispose();
          surface.material = ceiling.material = [];
          if (openings) openings.material = [];
        },
      };
    },
  };
}
