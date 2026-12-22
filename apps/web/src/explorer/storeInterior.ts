// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/**
 * Eye-level inspection of one modeled department-store floor, in its own canvas and renderer.
 *
 * The floor is the station's own preview interior (`buildShinjukuInterior`, `buildDepatoInterior` or `buildTobuInterior`) built
 * from the station's exact layout provider (`ikebukuroDepatoLayouts`, Shinjuku `layouts`) against a private clone
 * of the station bundle with the preview store nodes composed in. Nothing here touches the live explorer: not its
 * bundle, scene, avatar, renderer or route. Dressing reuses the explorer's Astra kit (`dressDepato`, `AstraSkin`,
 * the film pass) so the room reads like the shipped stores (2026-12-16 JST: plaster ceiling, limestone floor with
 * per-floor contact occlusion, lacquer counters with undercase glow, framed joinery backs; all in astraDepato.ts,
 * look only); small product vignettes and contact shadows are added
 * only on bare counter tops found in the floor's own geometry (storeInteriorGoods.ts). Viewpoints come from the
 * plan and are validated by rays against the floor's collision, framed from each counter's shopper side as its
 * display boards show it (storeInteriorViews.ts).
 *
 * Renders on demand: a frame only for a gesture, a camera move, a resize or a context restore. The one exception is a
 * visible `ikebukuro_crowd` (active instances > 0): it keeps drawing at a capped rate (storeInteriorMotion.ts), and stops
 * when hidden, detached, context-lost, reduced-motion or disposed.
 * QA: the canvas carries `data-store`, `data-level`, `data-viewpoint`, `data-frames`, `data-draw-calls`,
 * `data-triangles`, `data-goods`, `data-counters` and `data-viewpoints` after the first frame, and `data-exhibit`
 * for a preview exhibit hall (2026-12-17 JST): a level the ordinary layout lacks, renderable only when storeAtlas's
 * `loadExhibitPlan` accepts it over the given preview bundle; it is one standalone room with no door, flight or route.
 */
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { enuToRenderer } from "@gteki/geo";
import type { SceneContext } from "@gteki/scene-api";
import type { StationBundle } from "@gteki/schema";
import { AstraSkin, astraStationFrame, createAstraFilm, toneKeptMaterials } from "./astraSkin.ts";
import { AMBIENT_FPS, activeCrowd, createFrameLoop, findCrowd, type CrowdNode, type MotionMode } from "./storeInteriorMotion.ts";
import { EYE_HEIGHT, planViewpoints, yawOf, type CounterBox, type FlightBox, type PieceBox, type ViewPose, type ViewProbe, type ViewpointId, type Vec3 } from "./storeInteriorViews.ts";
import { buildContactShadows, buildGoods, goodsFor, planGoods, scanCounterTops } from "./storeInteriorGoods.ts";
import { GALLERY_STORES, planGalleryViews } from "./storeGalleryViews.ts";

export type InteriorViewpoint = ViewpointId;
export interface StoreInteriorHandle {
  viewpoints: InteriorViewpoint[];
  look(id: InteriorViewpoint): void;
  dispose(): void;
}

/** The parts of a preview layout this module reads (`DepatoLayout` satisfies it). */
interface LayoutLike {
  input: {
    store: { id: string; name: { ja: string; en: string } };
    entrances: { level: string; point: readonly [number, number]; outsideNode: string; inward?: readonly [number, number] }[];
  };
  floors: readonly { level: string; category?: string; label: { ja: string; en: string }; tenants: readonly { ja: string; en: string }[] }[];
  height(level: string): number;
  contains(point: [number, number]): boolean;
  bank(level: string): { x: number };
  plate(level: string): { footprint: readonly (readonly [number, number])[]; contains(point: [number, number]): boolean };
}
/** What `buildDepatoInterior` and `buildTobuInterior` return that this module uses. */
interface InteriorBuild {
  root: THREE.Group; connectorRoot: THREE.Group;
  walkable: THREE.Mesh[]; colliders: THREE.Mesh[]; cameraBlockers: THREE.Mesh[];
  setAvatar(p: { x: number; y: number; z: number } | null): void;
  update(camera: THREE.Camera, dt?: number, elapsed?: number, active?: boolean): void;
  dispose(): void;
}
interface StationSource {
  layouts: readonly LayoutLike[];
  preview(bundle: StationBundle): StationBundle;
  build(ctx: SceneContext, layout: LayoutLike, envMap: THREE.Texture): InteriorBuild;
  day: boolean;
}

async function stationSource(stationKey: string): Promise<StationSource | null> {
  if (stationKey === "ikebukuro") {
    const [pilot, interior, tobu] = await Promise.all([
      import("../../../../stations/ikebukuro/scene/depato/pilot.ts"),
      import("../../../../stations/ikebukuro/scene/depato/interior.ts"),
      import("../../../../stations/ikebukuro/scene/depato/tobu-interior.ts"),
    ]);
    type Plan = Parameters<typeof interior.buildDepatoInterior>[1];
    return {
      layouts: pilot.ikebukuroDepatoLayouts(),
      preview: pilot.previewBundle,
      build: (ctx, layout, env) => (layout.input.store.id === "tobu-ikebukuro"
        ? tobu.buildTobuInterior(ctx, layout as Plan, env) : interior.buildDepatoInterior(ctx, layout as Plan, env)) as InteriorBuild,
      day: true,
    };
  }
  if (stationKey === "shinjuku") {
    const depato = await import("../../../../stations/shinjuku/scene/depato.ts");
    type Plan = Parameters<typeof depato.buildShinjukuInterior>[1];
    return {
      layouts: depato.layouts,
      preview: depato.depatoPreviewBundle,
      build: (ctx, layout, env) => depato.buildShinjukuInterior(ctx, layout as Plan, env) as InteriorBuild,
      day: false,
    };
  }
  return null;
}

const abortError = () => new DOMException("Store interior aborted", "AbortError");

function cloneBundle(bundle: StationBundle): StationBundle {
  try { return structuredClone(bundle); } catch { return JSON.parse(JSON.stringify(bundle)) as StationBundle; }
}

/** The tier the explorer would pick: phones and small coarse-pointer screens run low. */
function lowTier() {
  if (typeof matchMedia !== "function") return false;
  return matchMedia("(max-width: 720px), (pointer: coarse) and (max-height: 720px)").matches;
}

const visibleChain = (o: THREE.Object3D) => { for (let p: THREE.Object3D | null = o; p; p = p.parent) if (!p.visible) return false; return true; };

export async function mountStoreInterior(
  host: HTMLElement, stationKey: string, bundle: StationBundle, storeId: string, level: string, signal: AbortSignal,
): Promise<StoreInteriorHandle> {
  if (signal.aborted) throw abortError();
  const cleanups: (() => void)[] = [];
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const fn of cleanups.splice(0).reverse()) {
      try { fn(); } catch (error) { console.error("store interior cleanup failed", error); }
    }
  };
  const checkpoint = () => { if (signal.aborted) { dispose(); throw abortError(); } };
  try {
    const source = await stationSource(stationKey);
    checkpoint();
    if (!source) throw new Error(`No modeled store interiors for ${stationKey}`);
    const ordinary = source.layouts.find(l => l.input.store.id === storeId);
    if (!ordinary) throw new Error(`No modeled interior for ${storeId}`);
    // A level the ordinary preview does not model opens only as the atlas's validated exhibit hall: one standalone room
    // from `upper-gallery.ts`, accepted only over this same preview bundle (storeAtlas `loadExhibitPlan`), else refused.
    const exhibit = !ordinary.floors.some(f => f.level === level);
    const gallery = exhibit
      ? await import("./storeAtlas.ts").then(m => m.loadExhibitPlan(stationKey, bundle, storeId, level)) : null;
    const layout: LayoutLike | null = exhibit ? gallery : ordinary;
    const parco = storeId === "ikebukuro-parco" || storeId === "ikebukuro-pparco"
      ? gallery?.input.floorTreatments?.[level] : undefined;
    const seibu = storeId === "seibu-ikebukuro" ? gallery?.input.floorTreatments?.[level] : undefined;
    checkpoint();
    if (!layout) throw new Error(`No modeled ${level} in ${storeId}`);
    const y = layout.height(level);
    if (!Number.isFinite(y)) throw new Error(`No elevation for ${storeId} ${level}`);

    // A private copy of the bundle, with the store's preview nodes composed in only for this render context.
    const base = cloneBundle(bundle);
    const known = new Set(base.nodes.map(n => n.id));
    const previewed = layout.input.entrances.every(e => known.has(e.outsideNode)) ? base : source.preview(cloneBundle(bundle));
    const nodes = new Map(previewed.nodes.map(n => [n.id, n]));
    if (!layout.input.entrances.every(e => nodes.has(e.outsideNode))) throw new Error(`Preview nodes missing for ${storeId}`);

    // Sign atlases measure text in the sign face; load the glyphs the build will draw.
    const fonts = typeof document !== "undefined" ? document.fonts : undefined;
    if (fonts?.load) {
      const text = [layout.input.store.name.ja, layout.input.store.name.en,
        ...layout.floors.flatMap(f => [f.label.ja, f.label.en, ...f.tenants.flatMap(t => [t.ja, t.en])])].join("");
      try { await fonts.load('600 32px "GTEki Sign JP"', text); } catch { /* fall back to the system face */ }
      checkpoint();
    }

    // Renderer: one per mount, capped pixel ratio, its own canvas filling the host.
    const low = lowTier();
    const renderer = new THREE.WebGLRenderer({ antialias: !low, powerPreference: "high-performance", alpha: false, stencil: false });
    cleanups.push(() => { renderer.dispose(); renderer.forceContextLoss(); renderer.domElement.remove(); });
    renderer.setPixelRatio(Math.min(typeof devicePixelRatio === "number" ? devicePixelRatio : 1, low ? 1.25 : 1.75));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    // The Astra finishes carry their own tone; lit materials get the soft shoulder from toneKeptMaterials.
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.info.autoReset = false;
    const canvas = renderer.domElement;
    Object.assign(canvas.style, { display: "block", width: "100%", height: "100%", touchAction: "none", outline: "none", cursor: "grab" });
    canvas.tabIndex = 0;
    canvas.dataset.store = storeId;
    canvas.dataset.level = level;
    if (exhibit) canvas.dataset.exhibit = "true";
    host.append(canvas);

    const scene = new THREE.Scene();
    // Beyond the room (well openings, unbuilt plate edges): a deep warm neutral close to the plaster ceiling's
    // shaded tone, so gaps read as shadow rather than a coloured void.
    scene.background = new THREE.Color(source.day ? 0x2a241f : 0x1d1b1c);
    const camera = new THREE.PerspectiveCamera(60, 1, 0.08, 260);
    camera.rotation.order = "YXZ";

    const pmrem = new THREE.PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    const envTarget = pmrem.fromScene(room, 0.04);
    pmrem.dispose();
    (room as { dispose?: () => void }).dispose?.();
    cleanups.push(() => envTarget.dispose());
    scene.environment = envTarget.texture;
    scene.environmentIntensity = 0.55;

    const ctx: SceneContext = {
      THREE, bundle: previewed, baseBundle: base, previewNext: true, quality: low ? "low" : "high", renderer,
      enuToRenderer: p => enuToRenderer(p),
      assetUrl: () => null,
      loadGlb: () => Promise.reject(new Error("store interior: no station assets")),
      loadTexture: () => Promise.reject(new Error("store interior: no station assets")),
      mountChunk: () => {},
    };
    // The kit calls its glazed jewellery vitrine "Jewelry". Select that prop for
    // 5F's boutique displays on a render copy only. Keep the guide, names and
    // service counters intact. Individual brands' inventories are unknown.
    const renderLayout = seibu && gallery && level === "5F" ? { ...gallery,
      floors: gallery.floors.map(f => ({ ...f, tenants: f.tenants.map((t, i) =>
        seibu.features[i]?.display === "accessories" ? { ...t, category: "Jewelry" } : t) })),
    } : layout;
    const interior = source.build(ctx, renderLayout, envTarget.texture);
    cleanups.push(() => interior.dispose());
    const holder = new THREE.Group();
    holder.name = "store-interior";
    holder.add(interior.root, interior.connectorRoot);
    scene.add(holder);
    cleanups.push(() => { holder.removeFromParent(); });

    // Load the floor: the builder keys loading and the visible floor on the avatar it is given.
    const plate = layout.plate(level);
    const bank = layout.bank(level);
    const plateXs = plate.footprint.map(p => p[0]), plateZs = plate.footprint.map(p => p[1]);
    const zLo = Math.min(...plateZs), zHi = Math.max(...plateZs);
    const centre: [number, number] = [(Math.min(...plateXs) + Math.max(...plateXs)) / 2, (zLo + zHi) / 2];
    const seeds: [number, number][] = [centre, ...Array.from({ length: 9 }, (_, i) => [bank.x, zLo + (zHi - zLo) * (i + 0.5) / 9] as [number, number])];
    const seed = seeds.find(p => layout.contains(p) && plate.contains(p))
      ?? seeds.find(p => layout.contains(p))
      ?? layout.input.entrances.find(e => e.level === level)?.point;
    if (!seed) throw new Error(`No standing point on ${storeId} ${level}`);
    interior.setAvatar({ x: seed[0], y, z: seed[1] });
    camera.position.set(seed[0], y + 1.6, seed[1]);
    interior.update(camera, 0, 0, true);
    if (!interior.root.children.length) throw new Error(`Interior failed to load: ${storeId}`);
    // The kit's straight cove would run through the ends of the diagonal hall.
    // Keep the ceiling and its plate-clipped downlights, omit the straight ribs and strip.
    if (parco && storeId === "ikebukuro-parco" && level === "8F") {
      for (const part of ["bays", "lit"]) {
        const mesh = interior.root.getObjectByName(`retail-${part}-${level}`);
        if (mesh) mesh.visible = false;
      }
    }
    holder.updateMatrixWorld(true);

    // The explorer's department-store dressing; its registry is per root, so this pass is independent of the live one.
    try {
      const { dressDepato } = await import("./astraDepato.ts");
      checkpoint();
      const undo = dressDepato(holder, !low);
      if (undo) cleanups.push(undo);
    } catch (error) {
      if (signal.aborted) throw error;
      console.warn("store interior: depato dressing unavailable", error);
    }
    const skin = new AstraSkin({ day: source.day, ...astraStationFrame(previewed) });
    skin.apply(holder);
    cleanups.push(() => skin.restore());
    holder.updateMatrixWorld(true);

    // This floor's collision, for viewpoint rays.
    const levelInfo = (interior.root.userData.astraDepato as { levels?: { level: string; clear: number }[] } | undefined)?.levels?.find(l => l.level === level);
    const clear = levelInfo?.clear ?? 4;
    const boxOf = (mesh: THREE.Mesh) => {
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      return mesh.geometry.boundingBox!.clone().applyMatrix4(mesh.matrixWorld);
    };
    const inBand = (b: THREE.Box3) => b.max.y > y + 0.05 && b.min.y < y + clear - 0.05;
    const blockers = [...interior.colliders, ...interior.cameraBlockers].filter(m => inBand(boxOf(m)));
    const walk = interior.walkable.filter(m => { const b = boxOf(m); return b.max.y > y - 0.5 && b.min.y < y + 0.5; });
    const counters: CounterBox[] = [];
    for (const mesh of interior.colliders) {
      const b = boxOf(mesh), w = b.max.x - b.min.x, d = b.max.z - b.min.z, h = b.max.y - b.min.y;
      if (Math.abs(b.min.y - y) > 0.08 || h < 0.85 || h > 1.2) continue;
      if (Math.min(w, d) < 0.7 || Math.min(w, d) > 2.4 || Math.max(w, d) < 0.8 || Math.max(w, d) > 8) continue;
      counters.push({ x: (b.min.x + b.max.x) / 2, z: (b.min.z + b.max.z) / 2, w, d, top: b.max.y });
    }
    // An exhibit hall has no flight or door, so it never offers a landing or entrance view.
    const flights: FlightBox[] = exhibit ? [] : interior.connectorRoot.children.flatMap(o => {
      if (!(o instanceof THREE.Mesh)) return [];
      const b = boxOf(o);
      return [{ x: (b.min.x + b.max.x) / 2, zMin: b.min.z, zMax: b.max.z, yMin: b.min.y, yMax: b.max.y }];
    });
    const entrances = layout.input.entrances.filter(e => !exhibit && e.level === level).flatMap(e => {
      let [nx, nz] = (e.inward ?? [0, 0]) as readonly [number, number];
      if (!e.inward) {
        const n = nodes.get(e.outsideNode)!;
        const [ox, , oz] = enuToRenderer({ ...n.position, z: n.position.z ?? 0 });
        nx = e.point[0] - ox; nz = e.point[1] - oz;
      }
      const len = Math.hypot(nx, nz);
      return len > 1e-6 ? [{ point: e.point, inward: [nx / len, nz / len] as const }] : [];
    });
    // The floor's frontage kit (one instanced batch of boxes per floor, kept by the builder even when the Astra
    // dresser shows a twin): fascias and back panels tell each counter's shopper side and block sight lines.
    const pieces: PieceBox[] = [];
    const display = interior.root.getObjectByName(`retail-display-${level}`);
    if (display instanceof THREE.InstancedMesh) {
      if (!display.geometry.boundingBox) display.geometry.computeBoundingBox();
      const unit = display.geometry.boundingBox!, m = new THREE.Matrix4(), box = new THREE.Box3();
      for (let i = 0; i < display.count; i++) {
        display.getMatrixAt(i, m);
        box.copy(unit).applyMatrix4(m.premultiply(display.matrixWorld));
        if (box.max.y < y + 0.02 || box.min.y > y + clear) continue;
        pieces.push({ min: [box.min.x, box.min.y, box.min.z], max: [box.max.x, box.max.y, box.max.z] });
      }
    }
    const ray = new THREE.Raycaster();
    const o = new THREE.Vector3(), dir = new THREE.Vector3(), DOWN = new THREE.Vector3(0, -1, 0);
    // A boutique has a back and two returns, no waist-high counter collider. Frame its
    // actual 2.08 m deep portal too, even on all-boutique floors. Never stock its void.
    const upper = GALLERY_STORES.has(storeId) ? gallery?.input.floorTreatments?.[level] : undefined;
    const fronts = (upper ?? seibu)?.features.map(({ point: [x, z], facing, display }): CounterBox => {
      const portal = display === "fashion" || display === "accessories";
      return { x: portal ? x - facing! * 0.53 : x, z, w: portal ? 2.08 : 1.1, d: 4,
        top: y + (portal ? 2.34 : display === "beauty" ? 1.1 : 0.95), front: [facing!, 0] };
    }) ?? counters;
    const probe: ViewProbe = {
      floorAt(x, z, at) {
        ray.set(o.set(x, at + 1, z), DOWN); ray.near = 0; ray.far = 1.4;
        for (const hit of ray.intersectObjects(walk, false)) if (Math.abs(hit.point.y - at) < 0.35) return hit.point.y;
        return null;
      },
      distance(origin, d, max) {
        ray.set(o.set(...origin), dir.set(...d)); ray.near = 0; ray.far = max;
        return ray.intersectObjects(blockers, false)[0]?.distance ?? max;
      },
    };
    const poses = planViewpoints({ y, clear, footprint: plate.footprint, aisleX: bank.x, counters: fronts, flights, entrances, pieces }, probe);
    // A single oblique counter view cannot show the labels in all three aisles.
    // Each Seibu frontage reserves a 2.4 m clear strip. Inspect its sign straight
    // on, including the tall portals the counter-top planner omits.
    const closeups = seibu ? fronts.map(({ x, z, w, front }): ViewPose => {
      const facing = front![0], ex = x + facing * (w / 2 + 2.4);
      const eye: Vec3 = [ex, y + EYE_HEIGHT, z];
      if (probe.floorAt(ex, z, y) === null || probe.distance(eye, [-facing, 0, 0], 2.4) < 2.39) {
        throw new Error(`Blocked Seibu display on ${level}`);
      }
      return { id: "display", eye, target: [x, y + 1.42, z], fov: 55, score: 0 };
    }) : [];
    // Only frame a showcase that the room actually built. The directory includes
    // service desks, blank slots and annex rows that have no such camera.
    const floor = layout.floors.find(f => f.level === level)!;
    const displayRows = seibu?.features.map(f => f.listing) ?? [];
    const visibleDisplay = interior.root.getObjectByName(`astra-depato-display-${level}`) ?? display;
    const jewels = interior.root.getObjectByName(`tobu-jewels-${level}`)?.userData.tobuJewels;
    const sweets = interior.root.getObjectByName(`seibu-patisserie-${level}`)?.userData.seibuPatisserie;
    // Only the separate phone inspector loads a single detailed case. The
    // station keeps its original low-tier batches and pays no per-frame cost.
    const cases = display?.userData.phoneCases;
    let selectedCase: ReturnType<typeof import("../../../../stations/ikebukuro/scene/depato/phone-case.ts").phoneCase> | undefined;
    if (low && !exhibit && cases && visibleDisplay instanceof THREE.InstancedMesh) {
      const { phoneCase } = await import("../../../../stations/ikebukuro/scene/depato/phone-case.ts");
      checkpoint();
      selectedCase = phoneCase(THREE, visibleDisplay, floor.tenants, y, cases.counters, envTarget.texture, cases.seibu);
      cleanups.push(selectedCase.dispose);
    }
    // PARCO, P'PARCO, LUMINE and Esola upper galleries: one checked pose per frontage, named by its own listing index.
    for (const { listing, pose } of upper ? planGalleryViews({ y, aisleX: bank.x, features: upper.features, pieces }, probe) : []) {
      const tenant = floor.tenants[listing];
      if (!tenant) continue;
      closeups.push(pose);
      displayRows.push(listing);
    }
    const stockViews = jewels ?? sweets ?? selectedCase;
    if (!exhibit && stockViews) {
      const jewelry = storeId === "tobu-ikebukuro";
      const bays: { x: number; z: number; facing: number; listing: number }[] = stockViews.bays;
      for (const { x, z, facing, listing } of bays) {
        const tenant = floor.tenants[listing];
        if (!tenant) continue;
        // Stand outside the case on the shopper side. Reject a void, another
        // fixture in front or a viewpoint backed into a parallel counter.
        for (const distance of [1.95, 1.65, 1.35]) {
          const ex = x + facing * distance;
          const eye: Vec3 = [ex, y + EYE_HEIGHT, z];
          if (probe.floorAt(ex, z, y) === null ||
              probe.distance(eye, [-facing, 0, 0], distance) < distance - .6 ||
              probe.distance([ex, y + .6, z], [facing, 0, 0], .35) < .35) continue;
          closeups.push({ id: "display", eye, target: [x, y + (jewelry ? 1.32 : .76), z], fov: jewelry ? 46 : 38, score: 0 });
          displayRows.push(listing);
          break;
        }
      }
    }
    if (closeups.length) {
      const index = poses.findIndex(p => p.id === "display");
      if (index < 0) poses.push(closeups[0]!);
      else poses[index] = closeups[0]!;
    }
    if (!poses.length) throw new Error(`No clear viewpoint on ${storeId} ${level}`);
    const byId = new Map(poses.map(p => [p.id, p] as const));

    // Goods on bare counter tops near what the viewpoints show, and soft pools under the counters.
    const category = floor.category ?? "";
    const rendered: THREE.Mesh[] = [];
    interior.root.traverse(obj => { if (obj instanceof THREE.Mesh && !(obj instanceof THREE.SkinnedMesh) && visibleChain(obj)) rendered.push(obj); });
    const focus: Vec3[] = poses.flatMap(p => [p.eye, p.target]);
    // A floor can mix a clinic, a cafe and a shop. Only supplement a bare
    // counter if its individual listing supports those goods.
    const listings = gallery?.floors[0]?.tenants;
    // Decorative backdrops and reception desks live only in the detached room.
    // Never load their geometry on a station visit, or pair stock by menu order.
    const diningHall = storeId === "ikebukuro-parco" && level === "8F";
    const services = storeId === "lumine-ikebukuro" && level === "10F";
    if (upper && listings && (diningHall || services)) {
      const bays = upper.features.flatMap(({ listing, facing, display, point: [x, z] }) => {
        const category = listings[listing]?.category;
        return facing && category && display === (diningHall ? "dining" : "neutral")
          ? [{ x, z, facing, category }] : [];
      });
      if (bays.length) {
        const make = diningHall
          ? (await import("../../../../stations/ikebukuro/scene/depato/gallery-screen.ts")).galleryScreen
          : (await import("../../../../stations/ikebukuro/scene/depato/gallery-reception.ts")).galleryReception;
        checkpoint();
        const detail = make(THREE, y, bays);
        holder.add(detail);
        canvas.dataset.detail = detail.name;
        canvas.dataset.detailBays = String(bays.length);
        cleanups.push(() => { detail.removeFromParent(); detail.geometry.dispose(); detail.material.dispose(); });
      }
    }
    const stock = seibu ? fronts.filter((_, i) => seibu.features[i]!.display === "dining") : parco ? fronts.filter((_, i) => {
      const f = parco.features[i]!;
      if (diningHall) return false;
      return f.display === "dining" || /Interior|Daily necessities/u.test(listings![f.listing]!.category ?? "");
    }) : upper ? fronts.filter((_, i) => upper.features[i]!.display === "dining") : counters;
    const assortment = parco ? (parco.features.some(f => f.display === "dining") ? "restaurants" : "living") : category;
    const placements = planGoods(stock, seibu || (upper && !parco) ? ["teatray", "menucard"] : goodsFor(assortment), focus, {
      maxCounters: low ? 12 : 30, maxItems: low ? 120 : 420,
      accept: queries => scanCounterTops(rendered, queries),
    });
    const single = parco && listings?.length === 1 ? listings[0]!.category : undefined;
    const goods = single === "Music／CD／DVD" || single === "Musical instrument"
      ? musicDisplay(fronts[0]!, single === "Musical instrument") : buildGoods(placements, !low, envTarget.texture);
    holder.add(goods.group);
    cleanups.push(() => goods.dispose());
    const pools = buildContactShadows(counters, y);
    if (pools) { holder.add(pools.mesh); cleanups.push(() => pools.dispose()); }
    // As the explorer does for kept lit materials (shoppers, goods): a soft shoulder instead of clipping.
    toneKeptMaterials(holder);

    // Warm diffuse store light for the lit materials (shoppers, goods); the Astra finishes carry their own pools.
    // The key matches the dresser's neutral warm store lamps (about 3500 K); the ground bounce is the limestone's.
    const hemi = new THREE.HemisphereLight(0xfff1dc, 0x5e4c3c, 1.35);
    const key = new THREE.DirectionalLight(0xffe6c8, 1.3);
    const fill = new THREE.DirectionalLight(0xdfe8ff, 0.35);
    scene.add(hemi, key, key.target, fill, fill.target);
    const aimLights = (eye: Vec3) => {
      key.position.set(eye[0] + 2, y + clear + 6, eye[2] + 4); key.target.position.set(eye[0], y, eye[2] - 3);
      fill.position.set(eye[0] - 6, y + 3, eye[2] - 6); fill.target.position.set(eye[0], y + 1, eye[2]);
    };

    const film = createAstraFilm(renderer, camera, source.day, low);

    // Camera state: position, yaw, pitch and a zoom factor over the viewpoint's lens.
    const motionQuery = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null;
    let reduced = !!motionQuery?.matches;
    const state = { eye: new THREE.Vector3(), yaw: 0, pitch: 0, zoom: 1, fov: 60 };
    const poseView = (p: ViewPose) => {
      const dx = p.target[0] - p.eye[0], dy = p.target[1] - p.eye[1], dz = p.target[2] - p.eye[2];
      return { eye: new THREE.Vector3(...p.eye), yaw: yawOf(dx, dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)), fov: p.fov };
    };
    let tween: { from: typeof state & { eye: THREE.Vector3 }; to: ReturnType<typeof poseView>; start: number; ms: number } | null = null;
    let current: ViewPose = poses[0]!;
    const applyPose = (v: ReturnType<typeof poseView>) => { state.eye.copy(v.eye); state.yaw = v.yaw; state.pitch = v.pitch; state.fov = v.fov; state.zoom = 1; };
    applyPose(poseView(current));
    aimLights(current.eye);

    let width = 0, height = 0;
    const lens = () => {
      // The viewpoint's vertical lens is for 16:9; keep its horizontal reach on narrower screens.
      const aspect = width && height ? width / height : 16 / 9;
      const t = Math.tan(THREE.MathUtils.degToRad(state.fov) / 2);
      const keep = aspect < 16 / 9 ? t * (16 / 9) / aspect : t;
      // Allow the whole 4 m fascia to fit in portrait for the straight-on close-ups.
      const limit = closeups.length && current.id === "display" ? 128 : 84;
      return THREE.MathUtils.radToDeg(2 * Math.atan(Math.min(keep, Math.tan(THREE.MathUtils.degToRad(limit) / 2)) * state.zoom));
    };

    let frames = 0, elapsed = 0, lost = false, dragging = false;
    const ease = (t: number) => t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
    // The shoppers' floor crowd, found again whenever the scene can have changed (never per frame).
    let crowd: CrowdNode | null = null;
    const findCrowdNow = () => { crowd = findCrowd(scene); };
    // Shoppers pace the lanes where the gallery close-ups stand, so they step out of the room for those views only.
    const shoppers = upper && closeups.length ? interior.root.getObjectByName("ikebukuro_crowd") : undefined;
    const shoppersShown = shoppers?.visible ?? false;
    const settleShoppers = () => {
      if (shoppers) shoppers.visible = shoppersShown && current.id !== "display";
      findCrowdNow();
    };
    settleShoppers();
    // One frame owner. Still scene: demand only. Gesture or tween: native rate. Visible crowd: capped ambient rate.
    const mode = (): MotionMode => {
      if (disposed || lost || !width || !height || !host.isConnected || (typeof document !== "undefined" && document.visibilityState === "hidden")) return "off";
      if (tween || dragging) return "native";
      return !reduced && activeCrowd(crowd, scene) > 0 ? "ambient" : "idle";
    };
    const loop = createFrameLoop({
      raf: cb => requestAnimationFrame(cb), caf: id => cancelAnimationFrame(id), mode,
      fps: () => (low || (navigator as { connection?: { saveData?: boolean } }).connection?.saveData ? AMBIENT_FPS.low : AMBIENT_FPS.desktop),
      draw: (now, dt) => render(now, dt),
    });
    const render = (now: number, dt: number) => {
      if (disposed || lost || !width || !height) return;
      // Reduced motion: the crowd holds its pose (dt 0, clock stopped); the camera still follows gestures.
      const step = reduced ? 0 : dt;
      elapsed += step;
      if (tween) {
        const t = Math.min(1, (now - tween.start) / tween.ms), k = ease(t);
        state.eye.lerpVectors(tween.from.eye, tween.to.eye, k);
        state.yaw = tween.from.yaw + angleBetween(tween.from.yaw, tween.to.yaw) * k;
        state.pitch = THREE.MathUtils.lerp(tween.from.pitch, tween.to.pitch, k);
        state.fov = THREE.MathUtils.lerp(tween.from.fov, tween.to.fov, k);
        state.zoom = THREE.MathUtils.lerp(tween.from.zoom, 1, k);
        if (t >= 1) tween = null;
      }
      camera.position.copy(state.eye);
      camera.rotation.set(state.pitch, state.yaw, 0);
      camera.fov = lens();
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      interior.update(camera, step, elapsed, true);
      // Floor groups are toggled by update(): look for the visible floor's crowd once, after the first update has settled them.
      if (!frames) findCrowdNow();
      renderer.info.reset();
      if (film) film(scene); else renderer.render(scene, camera);
      frames++;
      if (frames === 1 || frames % 15 === 0 || mode() === "idle") {
        canvas.dataset.frames = String(frames);
        canvas.dataset.drawCalls = String(renderer.info.render.calls);
        canvas.dataset.triangles = String(renderer.info.render.triangles);
      }
    };
    const invalidate = () => loop.kick();
    cleanups.push(() => { loop.stop(); crowd = null; });
    // Live reduced-motion: settle any tween on the spot, then redraw once (idle) or resume the crowd (not reduced).
    const onMotion = (e: MediaQueryListEvent) => {
      reduced = e.matches;
      if (reduced && tween) { applyPose(tween.to); tween = null; }
      invalidate();
    };
    motionQuery?.addEventListener?.("change", onMotion);
    cleanups.push(() => motionQuery?.removeEventListener?.("change", onMotion));
    // A hidden tab drops its frame and clock (no catch-up step on return); showing it draws again.
    const onVisibility = () => { if (document.visibilityState === "hidden") loop.cancel(); else invalidate(); };
    document.addEventListener("visibilitychange", onVisibility);
    cleanups.push(() => document.removeEventListener("visibilitychange", onVisibility));

    const resize = () => {
      const w = host.clientWidth, h = host.clientHeight;
      if (w === width && h === height) return;
      width = w; height = h;
      if (w && h) renderer.setSize(w, h, false);
      findCrowdNow();
      invalidate();
    };
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(resize) : null;
    observer?.observe(host);
    cleanups.push(() => observer?.disconnect());

    // Look around: drag (mouse, pen, one finger), pinch or wheel to zoom, arrow keys and +/- when focused.
    const pointers = new Map<number, { x: number; y: number }>();
    let pinch = 0;
    const PITCH = THREE.MathUtils.degToRad(58);
    const turn = (dx: number, dy: number) => {
      const perPixel = THREE.MathUtils.degToRad(camera.fov) / Math.max(1, height);
      state.yaw += dx * perPixel;
      state.pitch = THREE.MathUtils.clamp(state.pitch + dy * perPixel, -PITCH, THREE.MathUtils.degToRad(40));
      tween = null;
      invalidate();
    };
    const zoomBy = (factor: number) => { state.zoom = THREE.MathUtils.clamp(state.zoom * factor, 0.42, 1.2); tween = null; invalidate(); };
    const spread = () => { const [a, b] = [...pointers.values()]; return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0; };
    const onDown = (e: PointerEvent) => {
      if (e.button !== 0 && e.pointerType === "mouse") return;
      canvas.setPointerCapture?.(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      dragging = true; pinch = spread();
      canvas.style.cursor = "grabbing";
      invalidate();
    };
    const onMove = (e: PointerEvent) => {
      const prev = pointers.get(e.pointerId);
      if (!prev) return;
      const dx = e.clientX - prev.x, dy = e.clientY - prev.y;
      prev.x = e.clientX; prev.y = e.clientY;
      if (pointers.size >= 2) {
        const s = spread();
        if (pinch > 0 && s > 0) zoomBy(pinch / s);
        pinch = s;
        return;
      }
      turn(dx, dy);
    };
    const onUp = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
      canvas.releasePointerCapture?.(e.pointerId);
      pinch = spread();
      if (!pointers.size) { dragging = false; canvas.style.cursor = "grab"; invalidate(); }
    };
    const onWheel = (e: WheelEvent) => { e.preventDefault(); zoomBy(Math.exp(e.deltaY * (e.deltaMode === 1 ? 0.04 : 0.0012))); };
    const STEP = THREE.MathUtils.degToRad(4);
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      const perPixel = THREE.MathUtils.degToRad(camera.fov) / Math.max(1, height);
      const px = STEP / perPixel;
      switch (e.key) {
        case "ArrowLeft": turn(px, 0); break;
        case "ArrowRight": turn(-px, 0); break;
        case "ArrowUp": turn(0, px); break;
        case "ArrowDown": turn(0, -px); break;
        case "+": case "=": zoomBy(0.88); break;
        case "-": case "_": zoomBy(1 / 0.88); break;
        case "Home": look(current.id); break;
        default: return;
      }
      e.preventDefault();
    };
    const onLost = (e: Event) => { e.preventDefault(); lost = true; loop.cancel(); };
    const onRestored = () => { lost = false; findCrowdNow(); invalidate(); };
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("pointercancel", onUp);
    canvas.addEventListener("wheel", onWheel, { passive: false });
    canvas.addEventListener("keydown", onKey);
    canvas.addEventListener("webglcontextlost", onLost);
    canvas.addEventListener("webglcontextrestored", onRestored);
    cleanups.push(() => {
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointercancel", onUp);
      canvas.removeEventListener("wheel", onWheel);
      canvas.removeEventListener("keydown", onKey);
      canvas.removeEventListener("webglcontextlost", onLost);
      canvas.removeEventListener("webglcontextrestored", onRestored);
    });

    // A close-up replaces only its own stock. The slot index may differ
    // from the directory index when a camera has been ruled out.
    const beautyBays = (upper ?? seibu)?.features.filter(f => f.display === "beauty");
    const beauty = beautyBays?.length ? await import("../../../../stations/ikebukuro/scene/depato/gallery-beauty.ts") : null;
    checkpoint();
    let vignette: { dispose(): void } | null = null;
    cleanups.push(() => vignette?.dispose());
    function stockDisplay(index: number) {
      const listing = displayRows[index] ?? null;
      selectedCase?.show(listing);
      vignette?.dispose();
      vignette = null;
      const bay = beautyBays?.find(f => f.listing === listing);
      if (beauty && bay?.facing && visibleDisplay instanceof THREE.InstancedMesh) {
        const [x, z] = bay.point;
        vignette = beauty.buildGalleryBeauty(THREE, visibleDisplay, y, { x, z, facing: bay.facing }, bay.listing, envTarget.texture);
      }
      // These two meshes were added after the room's first tone pass. Apply
      // its highlight roll-off to new materials only, once on selection.
      if ((vignette || selectedCase && listing !== null) && visibleDisplay?.parent) toneKeptMaterials(visibleDisplay.parent);
      canvas.toggleAttribute("data-beauty", !!vignette);
    }

    // The Display button reveals the directory entries paired with these poses.
    // The select keeps the published text legible even on a narrow screen.
    const selector = closeups.length ? document.createElement("select") : null;
    if (selector) {
      selector.setAttribute("aria-label", `${level} · ${floor.label.ja} / ${floor.label.en}`);
      Object.assign(selector.style, {
        position: "absolute", left: "50%", transform: "translateX(-50%)", bottom: "calc(96px + env(safe-area-inset-bottom))",
        maxWidth: "calc(100% - 24px)", padding: "8px 12px", fontSize: "16px", color: "var(--ai-ink)",
        background: "#161e23f2", colorScheme: "dark", border: "1px solid var(--ai-line)", borderRadius: "10px", cursor: "pointer",
      });
      for (const row of displayRows) {
        const t = floor.tenants[row]!;
        selector.add(new Option(t.ja === t.en ? t.ja : `${t.ja} · ${t.en}`));
      }
      selector.hidden = current.id !== "display";
      selector.onchange = () => look("display");
      if (!selector.hidden) stockDisplay(0);
      host.append(selector);
      cleanups.push(() => selector.remove());
    }

    function look(id: InteriorViewpoint) {
      const pose = selector && id === "display" ? closeups[selector.selectedIndex] : byId.get(id);
      if (!pose || disposed) return;
      if (selector) selector.hidden = id !== "display";
      if (selector) stockDisplay(id === "display" ? selector.selectedIndex : -1);
      current = pose;
      if (shoppers) settleShoppers();
      canvas.dataset.viewpoint = id;
      aimLights(pose.eye);
      const to = poseView(pose);
      // Cut between separate aisles without flying through the intervening walls.
      if (reduced || selector) { applyPose(to); tween = null; }
      else {
        const travel = state.eye.distanceTo(to.eye);
        tween = { from: { ...state, eye: state.eye.clone() }, to, start: performance.now(), ms: THREE.MathUtils.clamp(500 + travel * 45, 600, 1400) };
      }
      invalidate();
    }

    canvas.dataset.viewpoint = current.id;
    canvas.dataset.viewpoints = poses.map(p => p.id).join(" ");
    canvas.dataset.goods = String(goods.count);
    canvas.dataset.counters = String(seibu ? fronts.length : counters.length);

    // Compile before the first frame so the reveal does not hitch, then draw it.
    camera.position.copy(state.eye);
    camera.rotation.set(state.pitch, state.yaw, 0);
    try { await renderer.compileAsync(scene, camera); } catch { /* compile on first render instead */ }
    checkpoint();
    width = 0; height = 0;
    resize();
    loop.cancel();
    if (width && height) { render(performance.now(), 0); loop.poke(); }
    else await new Promise<void>(resolve => {
      // Hidden host: wait for a size (the observer schedules the first frame), or abort.
      const poll = () => { if (signal.aborted || disposed || lost || frames > 0) resolve(); else requestAnimationFrame(poll); };
      requestAnimationFrame(poll);
    });
    checkpoint();

    const onAbort = () => dispose();
    signal.addEventListener("abort", onAbort, { once: true });
    cleanups.push(() => signal.removeEventListener("abort", onAbort));

    return { viewpoints: poses.map(p => p.id), look, dispose };
  } catch (error) {
    dispose();
    if (signal.aborted) throw abortError();
    throw error;
  }
}

/** Shortest signed turn from a to b. */
function angleBetween(a: number, b: number) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

// P’PARCO's two single-tenant music floors. Free-standing CD browsers and acoustic
// guitars on the neutral 4 m counter. These props depict categories, not inventory.
function musicDisplay(counter: CounterBox, instruments: boolean) {
  const group = new THREE.Group();
  group.name = instruments ? "parco-instruments" : "parco-records";
  group.position.set(counter.x, counter.top, counter.z);
  group.rotation.y = counter.front![0] < 0 ? Math.PI : 0;
  type Part = [number, number, number, number, number, number, number];
  const boxes: Part[] = [], discs: Part[] = [];
  const inks = [0xc04c38, 0x24636e, 0xe6b44b, 0x474966, 0xefe3cb];
  const count = instruments ? 5 : 9;
  for (let i = 0; i < count; i++) {
    const z = (i - (count - 1) / 2) * (instruments ? 0.64 : 0.36);
    if (instruments) {
      const wood = [0xc27a39, 0x90422b, 0xe4b96e][i % 3]!;
      boxes.push([0, 0.02, z, 0.33, 0.04, 0.36, 0x28232a], [-0.09, 0.26, z, 0.035, 0.48, 0.05, 0x28232a]);
      discs.push([0, 0.216, z, 0.128, 0.352, 0.37, wood], [0, 0.406, z, 0.126, 0.275, 0.288, wood],
        [0.066, 0.371, z, 0.012, 0.104, 0.104, 0x34251e]);
      boxes.push([0.034, 0.669, z, 0.058, 0.47, 0.064, 0x432f26], [0.03, 0.961, z, 0.058, 0.132, 0.088, wood],
        [0.069, 0.206, z, 0.018, 0.037, 0.138, 0x493429]);
      for (const offset of [-0.018, 0, 0.018]) boxes.push([0.076, 0.55, z + offset, 0.003, 0.68, 0.003, 0xe5d9bc]);
      for (const h of [0.92, 0.96, 1]) boxes.push([0.03, h, z, 0.017, 0.016, 0.125, 0xe5d9bc]);
    } else {
      boxes.push([0, 0.05, z, 0.78, 0.10, 0.345, 0x302e37], [-0.25, 0.27, z, 0.06, 0.34, 0.33, 0x484750]);
      for (let j = 0; j < 10; j++) boxes.push([0.32 - j * 0.05, 0.20, z, 0.035, 0.20, 0.218, inks[(i + j) % inks.length]!]);
      boxes.push([-0.20, 0.366, z, 0.04, 0.29, 0.29, inks[(i + 2) % inks.length]!]);
      discs.push([-0.172, 0.386, z, 0.018, 0.218, 0.218, 0x191b24], [-0.16, 0.386, z, 0.01, 0.076, 0.076, inks[i % inks.length]!]);
    }
  }
  const material = new THREE.MeshStandardMaterial({ roughness: 0.46 });
  const batch = (shape: THREE.BufferGeometry, parts: Part[]) => {
    const mesh = new THREE.InstancedMesh(shape, material, parts.length);
    parts.forEach(([x, y, z, w, h, d, color], i) => {
      mesh.setMatrixAt(i, new THREE.Matrix4().makeScale(w, h, d).setPosition(x, y, z));
      mesh.setColorAt(i, new THREE.Color(color));
    });
    group.add(mesh);
    return mesh;
  };
  const meshes = [batch(new THREE.BoxGeometry(), boxes), batch(new THREE.CylinderGeometry(0.5, 0.5, 1, 24).rotateZ(Math.PI / 2), discs)];
  return { group, count, dispose() {
    group.removeFromParent();
    for (const mesh of meshes) { mesh.geometry.dispose(); mesh.dispose(); }
    material.dispose();
  } };
}
