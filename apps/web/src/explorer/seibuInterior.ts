// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
// Detached, on-demand illustrations. No coordinates, entrances or movements in station space.
import * as THREE from "three";
import type { MountInterior, Viewpoint } from "../ui/storeInteriorDialog.ts";
import type { SeibuWing } from "../ui/seibuAnnex.ts";
import { bindStoreLook } from "./storeLook.ts";
import type { NativeRenderer } from "./nativeGpu.ts";

export async function buildSeibuRoom(wing: SeibuWing, level: string, low: boolean, signal: AbortSignal) {
  if (wing === "books" || level === "B1") {
    if (level !== "B1" && level !== "1F") throw new Error("Unknown Book Wing floor");
    const { seibuBooks } = await import("./seibuBooks.ts");
    signal.throwIfAborted();
    return seibuBooks(wing === "annex" ? "annex" : level === "B1" ? "bookB1" : "book1", low);
  }
  if (level === "1F" || level === "2F") {
    const { seibuLiving } = await import("./seibuLiving.ts");
    signal.throwIfAborted();
    return seibuLiving(level, low);
  }
  if (level === "8F" || level === "9F" || level === "RF") {
    const { seibuCollege } = await import("./seibuCollege.ts");
    signal.throwIfAborted();
    return seibuCollege(level, low);
  }
  if (level === "B2" || level === "3F" || level === "4F" || level === "5F" || level === "6F") {
    const { seibuGarage } = await import("./seibuGarage.ts");
    signal.throwIfAborted();
    return seibuGarage(level, low);
  }
  throw new Error("Unknown annex floor");
}

export function disposeSeibuRoom(group: THREE.Group) {
  const resources = new Set<{ dispose(): void }>();
  group.traverse(obj => {
    if (obj instanceof THREE.InstancedMesh) resources.add(obj);
    if (!(obj instanceof THREE.Mesh || obj instanceof THREE.Line || obj instanceof THREE.Points)) return;
    resources.add(obj.geometry);
    for (const mat of Array.isArray(obj.material) ? obj.material : [obj.material]) {
      if (resources.has(mat)) continue;
      resources.add(mat);
      for (const value of Object.values(mat)) if (value instanceof THREE.Texture) resources.add(value);
    }
  });
  group.removeFromParent();
  resources.forEach(resource => resource.dispose());
}

export function seibuRenderer(wing: SeibuWing): MountInterior {
  return async (host, station, _bundle, store, level, signal) => {
    if (station !== "ikebukuro" || store !== "seibu-ikebukuro") throw new Error("Unknown building");
    const low = Math.min(host.clientWidth, host.clientHeight) < 600;
    const room = await buildSeibuRoom(wing, level, low, signal);
    let renderer: NativeRenderer | undefined, observer: ResizeObserver | undefined;
    let frame = 0, disposed = false, ready = false, lost = false, unbind: (() => void) | undefined;
    const dispose = () => {
      if (disposed) return;
      disposed = true;
      cancelAnimationFrame(frame);
      observer?.disconnect();
      unbind?.();
      disposeSeibuRoom(room.group);
      renderer?.domElement.remove();
      if (ready) void renderer?.dispose();
    };
    try {
      signal.throwIfAborted();
      const scene = new THREE.Scene();
      scene.background = new THREE.Color(level === "RF" ? 0xcfe4f2 : 0xe3ddd2);
      const light = new THREE.DirectionalLight(0xfff2df, 1.6);
      light.position.set(4, 8, 3);
      scene.add(room.group, new THREE.HemisphereLight(0xfff5e4, 0xc9c4ba, 1.95), light);
      const camera = new THREE.PerspectiveCamera(58, 1, .045, 180);
      camera.rotation.order = "YXZ";
      const { createNativeRenderer } = await import("./nativeGpu.ts");
      signal.throwIfAborted();
      const gl = renderer = createNativeRenderer({ antialias: !low });
      gl.onDeviceLost = () => { lost = true; };
      gl.setPixelRatio(Math.min(devicePixelRatio, low ? 1.5 : 2));
      const canvas = gl.domElement;
      canvas.tabIndex = 0;
      Object.assign(canvas.style, { width: "100%", height: "100%", display: "block", touchAction: "none" });
      Object.assign(canvas.dataset, { store, level, wing, viewpoints: "aisle,display" });
      host.append(canvas);
      await gl.init();
      ready = true;
      signal.throwIfAborted();
      let current: "aisle" | "display" = "aisle", zoom = 1, frames = 0;
      const draw = () => {
        frame = 0;
        const { clientWidth: w, clientHeight: h } = host;
        if (!w || !h || disposed || lost) return;
        if (gl.getSize(size).x !== w || size.y !== h) gl.setSize(w, h, false);
        camera.aspect = w / h;
        camera.fov = (w < h ? 75 : 58) * zoom;
        camera.updateProjectionMatrix();
        gl.info.reset();
        gl.render(scene, camera);
        Object.assign(canvas.dataset, { frames: ++frames, drawCalls: gl.info.render.drawCalls,
          triangles: gl.info.render.triangles, viewpoint: current });
      };
      const size = new THREE.Vector2();
      const invalidate = () => { if (!frame && !disposed) frame = requestAnimationFrame(draw); };
      const look = (id: Viewpoint) => {
        if (disposed || (id !== "aisle" && id !== "display")) return;
        current = id;
        zoom = 1;
        camera.position.fromArray(room[id].eye);
        camera.lookAt(new THREE.Vector3().fromArray(room[id].target));
        invalidate();
      };
      const turn = (dx: number, dy: number) => {
        const rad = THREE.MathUtils.degToRad(camera.fov) / Math.max(1, host.clientHeight);
        camera.rotation.y += dx * rad;
        camera.rotation.x = THREE.MathUtils.clamp(camera.rotation.x + dy * rad, -1.25, 1.25);
        invalidate();
      };
      unbind = bindStoreLook(canvas, turn, factor => {
        zoom = THREE.MathUtils.clamp(zoom * factor, .42, 1.2);
        invalidate();
      }, invalidate, () => look(current), () => 4 * host.clientHeight / camera.fov);
      observer = new ResizeObserver(invalidate);
      observer.observe(host);
      look("aisle");
      cancelAnimationFrame(frame);
      draw();
      return { viewpoints: ["aisle", "display"], look, dispose };
    } catch (error) {
      dispose();
      throw error;
    }
  };
}
