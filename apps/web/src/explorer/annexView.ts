// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import * as T from "three";
import { seibuArrival } from "../../../../stations/ikebukuro/scene/depato/seibuArrival.ts";
import { seibuRetailWalk } from "../../../../stations/ikebukuro/scene/depato/seibuRetailWalk.ts";
import { seibuFlight } from "../../../../stations/ikebukuro/scene/depato/seibuFlight.ts";
import { seibuCab } from "../../../../stations/ikebukuro/scene/depato/seibuCab.ts";
import { aisles, ease, flightPath, retail } from "./annexRide.ts";
import { buildSeibuRoom, disposeSeibuRoom } from "./seibuInterior.ts";
import { bindStoreLook } from "./storeLook.ts";

type Pose = { x: number; y: number; z: number; pitch: number; yaw: number };
type Change = (floor: string, going: string, state: "ready" | "ride" | "lift" | "preview" | "error") => void;
const index = (level: string) => retail.findIndex(l => l === level);

// The two ends of the cutaway are deliberately solid. Add a floor mark to
// the timber screens so a returning visitor can recognise either terminus.
function endScreen(level: "B1" | "2F", low: boolean) {
  const panel = document.createElement("canvas");
  panel.width = low ? 768 : 1536;
  panel.height = low ? 512 : 1024;
  const ctx = panel.getContext("2d")!;
  ctx.scale(panel.width / 768, panel.height / 512);
  const upper = level === "2F";
  const shade = ctx.createLinearGradient(0, 0, 0, 512);
  shade.addColorStop(0, "#614732");
  shade.addColorStop(.13, "#f6dfb6");
  shade.addColorStop(.67, "#caa77f");
  shade.addColorStop(1, "#7d5a42");
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, 768, 512);
  for (let i = 0; i < 768; i += 12) {
    ctx.fillStyle = "rgba(47,26,15,.5)";
    ctx.fillRect(i, 0, 4, 512);
    ctx.fillStyle = "rgba(255,245,200,.42)";
    ctx.fillRect(i + 4, 0, 1, 512);
  }
  ctx.shadowBlur = 25;
  ctx.shadowOffsetY = 8;
  ctx.shadowColor = "#432716b0";
  ctx.fillStyle = upper ? "#414c41" : "#504032";
  ctx.fillRect(174, 95, 420, 284);
  ctx.shadowColor = "transparent";
  ctx.textAlign = "center";
  ctx.fillStyle = "#fef3d9";
  ctx.font = "500 108px system-ui";
  ctx.fillText(level, 384, 268);
  ctx.fillRect(343, 298, 82, 2);
  ctx.fillStyle = "#533925";
  ctx.fillRect(0, 492, 768, 20);
  const map = new T.CanvasTexture(panel);
  map.colorSpace = T.SRGBColorSpace;
  const screen = new T.Mesh(new T.PlaneGeometry(upper ? 4.6 : 5.2, 3.35), new T.MeshBasicMaterial({ map }));
  if (upper) screen.rotation.y = Math.PI;
  return screen;
}

async function shops(low: boolean, group: T.Group, signal: AbortSignal) {
  // Let the loading state paint, then give the browser a turn between floors.
  const frame = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
  const flights: ReturnType<typeof seibuFlight>[] = [];
  await frame();
  for (const [i, level] of retail.entries()) {
    await frame();
    signal.throwIfAborted();
    const room = level === "B1" ? seibuArrival(T, low, true) : seibuRetailWalk(T, level, low);
    room.position.set(0, i * 4.2, aisles[i]!.start);
    group.add(room);
    if (i < retail.length - 1) {
      const flight = seibuFlight(T, low);
      flights.push(flight);
      flight.group.position.set(0, i * 4.2, aisles[i]!.end);
      group.add(flight.group);
    }
  }
  // The station and the roof of the retail stack are outside this section.
  for (const [z, y] of [[0, 0], [76, 8.4]] as const) {
    const cap = endScreen(z ? "2F" : "B1", low);
    cap.position.set(0, y + 1.675, z);
    group.add(cap);
  }
  return { group, flights };
}

export function annexView(host: HTMLElement, initial: string, levels: string[], signal: AbortSignal, change: Change) {
  const low = Math.min(host.clientWidth, host.clientHeight) < 600;
  const gl = new T.WebGLRenderer({ antialias: !low });
  const canvas = gl.domElement;
  canvas.tabIndex = 0;
  gl.setPixelRatio(Math.min(devicePixelRatio, low ? 1.25 : 2));
  host.prepend(canvas);
  const scene = new T.Scene(), cab = new T.Scene();
  const light = new T.DirectionalLight(0xfff2df, 1.6);
  light.position.set(4, 8, 3);
  scene.add(new T.HemisphereLight(0xfff5e4, 0xc9c4ba, 1.95), light);
  const camera = new T.PerspectiveCamera(62, 1, .035, 110);
  const cabinEye = camera.clone();
  let stack: Awaited<ReturnType<typeof shops>> | undefined, car: ReturnType<typeof seibuCab> | undefined;
  let room: Awaited<ReturnType<typeof buildSeibuRoom>> | undefined;
  let level = initial, elapsed = 0, zoom = 1, speed = 1, paused = false, frame = 0;
  let dirty = true, last = 0, busy = true, walk = 0, detail = false;
  let animate: ((dt: number) => void) | undefined;
  let eye: Pose = { x: 0, y: 1.58, z: 15, yaw: Math.PI, pitch: -.065 };
  let cabin = 0;
  function reset() {
    if (room) {
      const view = detail ? room.display : room.aisle;
      camera.position.fromArray(view.eye);
      camera.rotation.order = "YXZ";
      camera.lookAt(...view.target);
      eye = { x: camera.position.x, y: camera.position.y, z: camera.position.z,
        yaw: camera.rotation.y, pitch: camera.rotation.x };
    } else {
      const i = index(level);
      eye = { x: 0, y: 1.58 + i * 4.2, z: aisles[i]!.stop, yaw: Math.PI, pitch: -.065 };
    }
    zoom = 1;
    dirty = true;
  }
  function arrive() {
    busy = false;
    animate = undefined;
    paused = false;
    dirty = true;
    change(level, "", "ready");
  }
  function fail(error: unknown) {
    if (signal.aborted) return;
    console.warn("Annex visit failed", error);
    animate = undefined;
    busy = false;
    change(level, "", "error");
  }
  async function enter(next: string) {
    const retailFloor = index(next) >= 0;
    if (retailFloor && !stack) {
      const group = new T.Group();
      try {
        stack = await shops(low, group, signal);
        signal.throwIfAborted();
        scene.add(group);
      } catch (error) {
        disposeSeibuRoom(group);
        throw error;
      }
    }
    const fresh = retailFloor ? undefined : await buildSeibuRoom("annex", next, low, signal);
    if (signal.aborted) {
      if (fresh) disposeSeibuRoom(fresh.group);
      return;
    }
    if (room) disposeSeibuRoom(room.group);
    room = fresh;
    if (room) scene.add(room.group);
    if (stack) stack.group.visible = retailFloor;
    gl.setClearColor(next === "RF" ? 0xcfe4f2 : 0xe3ddd2);
    level = next;
    detail = false;
    reset();
  }
  function go(next: string, stairs: boolean) {
    if (busy || signal.aborted || !levels.includes(next) || next === level) return;
    const from = index(level), to = index(next);
    if (stairs && (from < 0 || to < 0 || Math.abs(to - from) !== 1)) return;
    busy = true;
    walk = 0;
    paused = false;
    zoom = 1;
    let t = 0;
    if (stairs) {
      const path = flightPath(from, to, eye.x, eye.z, eye.yaw, eye.pitch);
      change(level, next, "ride");
      animate = dt => {
        t += dt;
        eye = path.at(t);
        if (t >= path.duration) { level = next; arrive(); }
      };
      return;
    }
    // A model lift works like a cutaway. The two scenes never share coordinates.
    // Change rooms only behind fully closed doors. No evidence for a lift to RF.
    const roof = next === "RF" || level === "RF";
    if (!roof && !car) {
      car = seibuCab(T, low);
      cab.add(car.group);
    }
    change(level, next, roof ? "preview" : "lift");
    let loaded = false, loading = false;
    const start = levels.indexOf(level), finish = levels.indexOf(next);
    const duration = roof ? .85 : 4.2 + .26 * Math.abs(finish - start);
    animate = dt => {
      const mid = duration / 2;
      t = loaded ? t + dt : Math.min(mid, t + dt);
      if (t >= mid && !loading) {
        loading = true;
        enter(next).then(() => { loaded = true; }, fail);
      }
      const edge = Math.min(t, duration - t);
      if (roof) canvas.style.opacity = String(1 - ease(edge / mid));
      else {
        cabin = ease(edge / .95);
        const floor = Math.round(start + (finish - start) * ease((t - 1.65) / (duration - 3.3)));
        car!.update(1 - ease((edge - .95) / .68), levels[floor]!);
      }
      if (t >= duration) arrive();
    };
  }
  const unbind = bindStoreLook(canvas, (dx, dy) => {
    if (busy) return;
    const rad = T.MathUtils.degToRad(camera.fov) / Math.max(1, host.clientHeight);
    eye.yaw += dx * rad;
    eye.pitch = T.MathUtils.clamp(eye.pitch + dy * rad, -1.25, 1.25);
    dirty = true;
  }, k => { if (!busy) { zoom = T.MathUtils.clamp(zoom * k, .5, 1.2); dirty = true; } },
  () => {}, () => { if (!busy) reset(); }, () => 4 * host.clientHeight / camera.fov);
  const size = new T.Vector2();
  function render() {
    const w = host.clientWidth, h = host.clientHeight;
    if (!w || !h || gl.getContext().isContextLost()) return;
    if (gl.getSize(size).x !== w || size.y !== h) gl.setSize(w, h, false);
    camera.aspect = w / h;
    camera.fov = (w < h ? 79 : 62) * zoom;
    camera.updateProjectionMatrix();
    camera.position.set(eye.x, eye.y, eye.z);
    camera.rotation.set(eye.pitch, eye.yaw, 0, "YXZ");
    if (stack?.group.visible) for (const f of stack.flights) f.update(elapsed);
    gl.render(scene, camera);
    if (cabin > 0) {
      cabinEye.aspect = camera.aspect;
      cabinEye.fov = camera.fov;
      cabinEye.updateProjectionMatrix();
      cabinEye.position.set(0, 1.56, .01 + cabin * 1.64);
      gl.autoClear = false;
      gl.clearDepth();
      gl.render(cab, cabinEye);
      gl.autoClear = true;
    }
  }
  function tick(now: number) {
    if (signal.aborted) return;
    const dt = Math.min(.1, (now - (last || now)) / 1000);
    last = now;
    if (!paused) {
      const delta = animate ? dt * speed : dt;
      elapsed += delta;
      if (animate) { animate(delta); dirty = true; }
      else if (walk && !busy && !room) {
        const aisle = aisles[index(level)]!;
        eye.z = T.MathUtils.clamp(eye.z - Math.cos(eye.yaw) * dt * walk * 1.7, aisle.start + 1, aisle.end - 1);
        eye.x = T.MathUtils.clamp(eye.x - Math.sin(eye.yaw) * dt * walk * 1.7, -1.8, 1.8);
        dirty = true;
      }
    }
    if (dirty || (!room && !paused && stack)) { render(); dirty = false; }
    frame = requestAnimationFrame(tick);
  }
  const observer = new ResizeObserver(() => { dirty = true; });
  observer.observe(host);
  canvas.addEventListener("webglcontextrestored", () => { dirty = true; }, { signal });
  signal.addEventListener("abort", () => {
    cancelAnimationFrame(frame);
    observer.disconnect();
    unbind();
    if (room) disposeSeibuRoom(room.group);
    if (stack) disposeSeibuRoom(stack.group);
    if (car) disposeSeibuRoom(car.group);
    gl.dispose();
    gl.forceContextLoss();
    canvas.remove();
  }, { once: true });
  enter(initial).then(() => {
    if (signal.aborted) return;
    render();
    arrive();
    frame = requestAnimationFrame(tick);
  }).catch(fail);
  return {
    go,
    walk(dir: number) { walk = busy ? 0 : dir; },
    pause(value: boolean) { paused = value; },
    speed(value: number) { speed = value; },
    detail() { if (room && !busy) { detail = !detail; reset(); } },
  };
}
