import "./play.css";
import { createFilm, platformSun } from "./grade.ts";
import * as T from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import shinjuku from "../../../../stations/shinjuku/data/rail/jr-yamanote.json";
import ikebukuro from "../../../../stations/ikebukuro/data/rail/jr.json";
import { city } from "../../../../stations/shared/yamanote/city.ts";
import { buildPlatform, stampX, stampZ, type Block } from "../../../../stations/shared/yamanote/platform.ts";
import { boardingZ } from "../../../../stations/shared/yamanote/train.ts";
import { type Platform } from "../../../../stations/shared/yamanote/kit.ts";
import { loadGlbAvatar } from "../explorer/avatarGlb.ts";
import { CAT_AVATAR_HEIGHT_M, GINGER_CAT_GLB_URL } from "../explorer/avatarSelection.ts";
import { contactShadow } from "../explorer/contactShadow.ts";
import { fetchGlb } from "../explorer/fetchGlb.ts";
import { variants } from "../../../../tools/blender/character/commuter-variants.provenance.json";

const el = (id: string) => document.getElementById(id)!;
const day = new URLSearchParams(location.search).get("station") === "ikebukuro";
const station = day ? "ikebukuro" : "shinjuku";
const face = day ? ikebukuro.platforms.find((p) => p.number === 6)! : shinjuku.platforms[0]!;
// The Ikebukuro lane describes each half of a two-face island separately.
const spec: Platform = { station, width: face.width_m * (day ? 2 : 1), length: face.length_m, number: face.number };
const low = matchMedia("(max-width:720px), (pointer:coarse)").matches;
const h = spec.width / 2,
  end = spec.length / 2;
const number = day ? "13" : "17";
el("code").textContent = number;
el("ja").textContent = day ? "池袋" : "新宿";
el("en").textContent = day ? "Ikebukuro" : "Shinjuku";
el("track").textContent = spec.number + " 番線　山手線";
const from = day ? "jr-central-gate-1" : shinjuku.gates[0]!.poiId!;
const to = day ? face.id : shinjuku.platforms[0]!.poiId;
(el("route") as HTMLAnchorElement).href = "./?" + new URLSearchParams({ station, from, to, next: "1", open: "search" });

let messageTimer = 0;
function toast(text: string) {
  el("toast").textContent = text;
  clearTimeout(messageTimer);
  messageTimer = window.setTimeout(() => (el("toast").textContent = ""), 2800);
}

function soundscape() {
  let ctx: AudioContext | undefined, rumble: GainNode, filter: BiquadFilterNode;
  function toggle() {
    if (!ctx) {
      ctx = new AudioContext();
      const buf = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate),
        samples = buf.getChannelData(0);
      for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
      const noise = ctx.createBufferSource();
      noise.buffer = buf;
      noise.loop = true;
      filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      rumble = ctx.createGain();
      rumble.gain.value = 0.025;
      noise.connect(filter).connect(rumble).connect(ctx.destination);
      noise.start();
    } else if (ctx.state === "running") {
      void ctx.suspend();
    } else {
      void ctx.resume();
    }
    ctx.onstatechange = () => el("sound").setAttribute("aria-pressed", String(ctx?.state === "running"));
    el("sound").setAttribute("aria-pressed", String(ctx.state === "running"));
  }
  function melody(notes: number[]) {
    if (!ctx || ctx.state !== "running") return;
    const ac = ctx;
    notes.forEach((freq, i) => {
      const at = ac.currentTime + 0.134 * i,
        osc = ac.createOscillator(),
        gain = ac.createGain();
      osc.frequency.value = freq;
      osc.type = "sine";
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.045, at + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.65);
      osc.connect(gain).connect(ac.destination);
      osc.start(at);
      osc.stop(at + 0.67);
    });
  }
  return {
    toggle,
    melody,
    update(speed: number) {
      if (ctx?.state === "running") {
        filter.frequency.value = 253 + speed * 860;
        rumble.gain.value = 0.035 + 0.17 * speed;
      }
    },
  };
}

async function play() {
  const renderer = new T.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(devicePixelRatio, low ? 1.35 : 1.6));
  el("world").prepend(renderer.domElement);
  const camera = new T.PerspectiveCamera(61, 1, 0.037, 245);
  const scene = new T.Scene();
  scene.background = new T.Color(day ? 0xffce95 : 0x192947);
  scene.fog = new T.FogExp2(day ? 0xffddb0 : 0x30455f, 0.014);
  const resize = () => {
    camera.aspect = innerWidth / innerHeight;
    camera.fov = camera.aspect < 1 ? 74 : 61;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight, false);
  };
  resize();
  window.addEventListener("resize", resize);
  const ambient = new T.HemisphereLight(day ? 0xfff4de : 0xe6f2ff, day ? 0xffc8a0 : 0xa6a1c5, day ? 1.63 : 1.37);
  const sun = new T.DirectionalLight(day ? 0xffcf95 : 0xffebcd, day ? 2.03 : 1.69);
  sun.position.set(day ? 10 : -8, day ? 3.6 : 8, day ? -14.2 : -6);
  const rim = new T.DirectionalLight(0x83d5ff, 0.78);
  rim.position.set(4, 3, 5);
  scene.add(ambient, sun, rim);
  const hdr = !low && renderer.extensions.has("EXT_color_buffer_float");
  const film = hdr ? createFilm(renderer, camera, day) : null;
  const platform = buildPlatform(spec, false, hdr);
  scene.add(city(spec), platform.root);
  const quality = low ? "low" : "high";
  const cat = await loadGlbAvatar(GINGER_CAT_GLB_URL, {
    quality,
    cat: true,
    previewNext: true,
    heightM: CAT_AVATAR_HEIGHT_M,
  });
  const body = cat.root,
    shadow = contactShadow(0.39, 0.73);
  body.add(shadow);
  shadow.scale.set(0.8, 1, 1.18);
  body.position.set(h - 2.18, 0, 13.22);
  scene.add(body);
  for (const b of platform.blocks) {
    const foot = contactShadow(1, 0.84);
    foot.position.set(b.x, 0.004, b.z);
    foot.scale.set(b.w * 0.82 + 0.27, 1, b.d * 0.82 + 0.29);
    scene.add(foot);
  }
  const loader = new GLTFLoader();
  const commuters = await Promise.all(
    variants.map(async ({ id, palette }, i) => {
      const glb = await fetchGlb(loader, `./commuter-variants/${quality}/${id}.glb${import.meta.env.PROD ? ".gz" : ""}`);
      const model = glb.scene;
      model.traverse((o) => {
        if (!(o instanceof T.Mesh)) return;
        const mat = o.material as T.MeshStandardMaterial;
        const key = mat.name.slice("gteki_commuter_".length) as keyof typeof palette;
        mat.color.set(palette[key]);
      });
      const positions = [
        [h - 1.26, -1.15],
        [h - 1.32, -7.65],
        [h - 1.43, -10.76],
        [-h + 1.32, -2.4],
        [-h + 1.32, 4.9],
        [h - 1.16, 6.74],
      ];
      const [x, z] = positions[i]!;
      model.position.set(x!, 0, z!);
      platform.blocks.push({ x: x!, z: z!, w: 0.37, d: 0.32 });
      model.rotation.y = i === 3 || i === 4 ? 1.15 : -1.29 + i * 0.035;
      model.add(contactShadow(0.52, 0.67));
      scene.add(model);
      return model;
    }),
  );
  const shadowPass = day ? platformSun(renderer, scene, platform.root, low) : null;
  if (day) {
    for (const subject of [body, ...commuters])
      subject.traverse((o) => {
        if (o instanceof T.Mesh && !o.material.transparent) o.layers.enable(2);
      });
  }
  const audio = soundscape();
  const keys = new Set<string>();
  const stick = new T.Vector2(),
    joy = el("joy"),
    map = el("map") as HTMLDialogElement;
  const held = { x: 0, y: 0, id: -1 };
  let yaw = 0,
    pitch = 0.036,
    first = false,
    auto = false,
    transfer = false;
  let seconds = 2.35,
    previous = performance.now(),
    near = false,
    opened = false;
  const stamps = new Set((localStorage.getItem("gteki.jy.stamps") ?? "").split(",").filter((n) => n === "13" || n === "17"));
  const goal = new T.Vector3();
  const updateStamps = () => {
    for (const n of stamps) el("s" + n).classList.add("collected");
    el("count").textContent = stamps.size + " / 2";
    el("again").hidden = stamps.size !== 2;
    const ride = stamps.has(number);
    goal.set(ride ? h - 1.07 : stampX(spec.width) + 0.48, 0, ride ? boardingZ : stampZ + 0.82);
  };
  updateStamps();
  el("again").onclick = () => {
    stamps.clear();
    localStorage.setItem("gteki.jy.stamps", "");
    for (const badge of document.querySelectorAll(".collected")) badge.classList.remove("collected");
    updateStamps();
    map.close();
    toast("新的集章之旅開始了");
  };
  function changeView() {
    first = !first;
    body.visible = !first;
    pitch = first ? -0.05 : 0.036;
    toast(first ? "第一人稱" : "貓咪視角");
  }
  // Walk to the visible corners of the platform furniture before taking the
  // final straight approach. This also works after a detour behind a kiosk.
  const path: T.Vector3[] = [];
  function guide() {
    const start = body.position.clone();
    const points = [start, goal.clone()];
    for (const b of platform.blocks)
      for (const sx of [-1, 1])
        for (const sz of [-1, 1]) {
          const x = b.x + sx * (b.w / 2 + 0.26),
            z = b.z + sz * (b.d / 2 + 0.26);
          if (Math.abs(x) < h - 0.41 && Math.abs(z) < end - 0.43 && !platform.blocks.some((o) => wall(x, z, o)))
            points.push(new T.Vector3(x, 0, z));
        }
    const costs = points.map(() => Infinity),
      parent: number[] = [];
    const pending = new Set(points.keys());
    costs[0] = 0;
    const barriers = platform.blocks.map(
      (b) =>
        new T.Box3(
          new T.Vector3(b.x - b.w / 2 - 0.196, -1, b.z - b.d / 2 - 0.196),
          new T.Vector3(b.x + b.w / 2 + 0.196, 1, b.z + b.d / 2 + 0.196),
        ),
    );
    const ray = new T.Ray(),
      hit = new T.Vector3();
    while (pending.size) {
      let i = -1;
      for (const k of pending) if (costs[k]! < (i < 0 ? Infinity : costs[i]!)) i = k;
      if (i < 0) break;
      pending.delete(i);
      if (i === 1) break;
      ray.origin.copy(points[i]!);
      for (const j of pending) {
        const d = points[i]!.distanceTo(points[j]!);
        if (costs[j]! <= costs[i]! + d) continue;
        ray.direction.subVectors(points[j]!, ray.origin).normalize();
        if (barriers.some((b) => ray.intersectBox(b, hit) && ray.origin.distanceToSquared(hit) < d * d)) continue;
        costs[j] = costs[i]! + d;
        parent[j] = i;
      }
    }
    path.length = 0;
    if (costs[1] === Infinity) {
      toast("請移動到通道後再試");
      return;
    }
    for (let i = 1; i !== 0; i = parent[i]!) path.push(points[i]!);
    auto = true;
  }
  function action() {
    if (transfer) return;
    if (!near) {
      if (auto) auto = false;
      else guide();
      return;
    }
    auto = false;
    if (!stamps.has(number)) {
      stamps.add(number);
      localStorage.setItem("gteki.jy.stamps", [...stamps].join(","));
      updateStamps();
      near = false;
      audio.melody([523, 659, 784, 1046]);
      toast(stamps.size === 2 ? "兩站集章完成！　山手線巡遊達成" : (day ? "池袋" : "新宿") + " 紀念章入手！");
      cat.meow?.();
    } else if (opened) {
      transfer = true;
      audio.melody([880, 659, 784]);
      el("curtain").querySelector("div")!.textContent = day ? "新宿" : "池袋";
      el("curtain").querySelector("span")!.textContent = "切換站景　/　STATION SELECT";
      el("curtain").classList.remove("ready");
      window.setTimeout(() => location.assign("./play.html?station=" + (day ? "shinjuku" : "ikebukuro")), 1000);
    } else toast("列車停穩開門後即可切換站景");
  }
  // Both walks stay in the playable corridor. The camera and player share
  // the same position so taking control never teleports the player.
  const walk = new T.CatmullRomCurve3(
    (day
      ? [
          [4.52, 15.2],
          [4.16, 13.3],
          [3.83, 11.36],
          [3.56, 9.89],
          [3.56, 8.84],
          [3.92, 7.41],
          [4.41, 5.51],
          [4.96, 3.52],
          [5.97, 2.6],
        ]
      : [
          [1.38, 14.44],
          [1.18, 12.42],
          [1.03, 10.24],
          [0.86, 7.87],
          [0.62, 5.61],
          [0.63, 3.4],
          [0.64, 1.37],
          [1.19, 1.13],
          [2.41, 2.6],
        ]
    ).map(([x, z]) => new T.Vector3(x!, 0, z!)),
    false,
    "catmullrom",
  );
  const look = new T.CatmullRomCurve3(
    (day
      ? [
          [-0.015, 0.016],
          [-0.47, 0.063],
          [-0.055, 0.016],
          [1.24, -0.213],
          [0.54, -0.105],
          [-0.153, 0.02],
          [-0.04, 0.154],
          [-0.61, 0.029],
          [-1.56, -0.095],
        ]
      : [
          [0.006, -0.08],
          [0.31, 0.032],
          [0.038, 0.024],
          [-0.25, -0.033],
          [-0.49, -0.06],
          [0.6, -0.208],
          [1.19, -0.224],
          [-0.19, 0.012],
          [-1.55, -0.045],
        ]
    ).map(([a, b]) => new T.Vector3(a!, b!, 0)),
    false,
    "catmullrom",
    0.38,
  );
  let strolling = false,
    walkTime = 0;
  const angles = new T.Vector3();
  function stroll() {
    map.close();
    auto = false;
    keys.clear();
    first = true;
    body.visible = false;
    strolling = true;
    walkTime = 0;
    seconds = day ? 36.64 : 39.4;
    el("world").classList.add("strolling");
    el("takeover").hidden = false;
  }
  function takeOver() {
    if (!strolling) return;
    near = goal.distanceTo(body.position) < 1.11;
    strolling = false;
    el("world").classList.remove("strolling");
    el("takeover").hidden = true;
  }
  el("stroll").onclick = stroll;
  el("takeover").onclick = takeOver;
  if (new URLSearchParams(location.search).get("tour") === "1") stroll();
  el("action").onclick = action;
  el("camera").onclick = changeView;
  el("sound").onclick = audio.toggle;
  el("menu").onclick = () => {
    map.showModal();
    keys.clear();
    auto = false;
  };
  el("close").onclick = () => map.close();
  window.addEventListener("keydown", (e) => {
    if (map.open || e.metaKey || e.altKey || e.ctrlKey) return;
    if (e.code === "Space" && e.target instanceof HTMLButtonElement) e.preventDefault();
    if (e.repeat) return;
    takeOver();
    if (e.code === "KeyC") changeView();
    if (e.code === "KeyM") audio.toggle();
    if (e.code === "KeyE") action();
    if (e.code === "Space") {
      cat.meow?.();
      audio.melody([655, 784, 640]);
    }
    if (["KeyW", "KeyS", "KeyA", "KeyD", "ArrowLeft", "ArrowRight", "ArrowDown", "ArrowUp"].includes(e.code)) auto = false;
    keys.add(e.code);
  });
  window.addEventListener("keyup", (e) => keys.delete(e.code));
  window.addEventListener("blur", () => {
    keys.clear();
    stick.set(0, 0);
    held.id = -1;
  });
  const canvas = renderer.domElement;
  canvas.onpointerdown = (e) => {
    takeOver();
    canvas.setPointerCapture(e.pointerId);
    held.id = e.pointerId;
    held.x = e.clientX;
    held.y = e.clientY;
  };
  canvas.onpointermove = (e) => {
    if (held.id !== e.pointerId) return;
    yaw -= (e.clientX - held.x) * 0.0044;
    pitch = T.MathUtils.clamp(pitch - (e.clientY - held.y) * 0.0037, -1.06, 0.95);
    held.x = e.clientX;
    held.y = e.clientY;
  };
  canvas.onlostpointercapture = () => (held.id = -1);
  const drag = (e: PointerEvent) => {
    if (!joy.hasPointerCapture(e.pointerId)) return;
    const r = joy.getBoundingClientRect();
    stick.set((e.clientX - r.left - 50) / 34, (e.clientY - r.top - 50) / 34).clampLength(0, 1);
    joy.firstElementChild!.setAttribute("style", `transform:translate(${stick.x * 31}px,${stick.y * 31}px)`);
  };
  joy.onpointerdown = (e) => {
    auto = false;
    joy.setPointerCapture(e.pointerId);
    drag(e);
  };
  joy.onpointermove = drag;
  joy.onlostpointercapture = () => {
    stick.set(0, 0);
    joy.firstElementChild!.removeAttribute("style");
  };
  const v = new T.Vector3(),
    forward = new T.Vector3(),
    pin = new T.Vector3();
  const key = (a: string, b: string) => Number(keys.has(a) || keys.has(b));
  function wall(x: number, z: number, b: Block, r = 0.196) {
    return Math.abs(x - b.x) < b.w * 0.5 + r && Math.abs(z - b.z) < b.d * 0.5 + r;
  }
  function move(dt: number) {
    const pos = body.position;
    const speed = keys.has("ShiftLeft") ? 4.38 : 2.69;
    v.set(
      stick.x + key("KeyD", "ArrowRight") - key("KeyA", "ArrowLeft"),
      0,
      stick.y + key("KeyS", "ArrowDown") - key("KeyW", "ArrowUp"),
    );
    if (auto) {
      const next = path.at(-1)!;
      v.subVectors(next, pos);
      if (v.length() <= speed * dt && path.length > 1) path.pop();
      const wanted = Math.atan2(-v.x, -v.z);
      yaw += Math.atan2(Math.sin(wanted - yaw), Math.cos(wanted - yaw)) * (1 - Math.exp(-dt * 5));
      pitch += ((first ? -0.05 : 0.036) - pitch) * (1 - Math.exp(-dt * 5));
      v.multiplyScalar(1 / Math.max(v.length(), speed * dt));
    } else v.applyAxisAngle(T.Object3D.DEFAULT_UP, yaw).clampLength(0, 1);
    if (map.open || transfer) v.setScalar(0);
    const ox = pos.x,
      oz = pos.z;
    const x = T.MathUtils.clamp(ox + v.x * speed * dt, -h + 0.41, h - 0.41);
    const z = T.MathUtils.clamp(oz + v.z * speed * dt, -end + 0.43, end - 0.43);
    if (!platform.blocks.some((b) => wall(x, z, b))) pos.set(x, 0, z);
    else if (!platform.blocks.some((b) => wall(x, oz, b))) pos.x = x;
    else if (!platform.blocks.some((b) => wall(ox, z, b))) pos.z = z;
    const dist = Math.hypot(pos.x - ox, pos.z - oz);
    if (dist > 0.00001) {
      const heading = Math.atan2(ox - pos.x, oz - pos.z);
      body.rotation.y +=
        Math.atan2(Math.sin(heading - body.rotation.y), Math.cos(heading - body.rotation.y)) * (1 - Math.exp(-dt * 15));
    }
    cat.update(dt, dist / dt);
    const range = goal.distanceTo(pos);
    near = range < 1.11;
    if (near) auto = false;
    forward.set(-Math.sin(yaw), 0, -Math.cos(yaw));
    let boom = first ? 0 : camera.aspect < 1 ? 2.35 : 1.89;
    if (!first) {
      for (let t = 0.05; t < boom; t += 0.07) {
        const x = pos.x - forward.x * t,
          z = pos.z - forward.z * t;
        if (Math.abs(x) > h - 0.24 || Math.abs(z) > end - 0.2 || platform.blocks.some((b) => wall(x, z, b, 0.077))) {
          boom = t - 0.055;
          break;
        }
      }
      body.visible = boom > 0.54;
    }
    camera.position.copy(pos).addScaledVector(forward, -boom);
    camera.position.y = first ? 1.58 : 0.45 + boom * (0.215 - Math.sin(pitch) * 0.69);
    camera.rotation.set(pitch, yaw, 0, "YXZ");
    camera.updateMatrixWorld();
    const ride = stamps.has(number);
    pin.set(ride ? h - 0.12 : stampX(spec.width), ride ? 1.63 : 2.33, ride ? boardingZ : stampZ).project(camera);
    const target = el("target");
    target.hidden = near || pin.z > 1 || pin.z < -1 || Math.abs(pin.x) > 0.96 || Math.abs(pin.y) > 0.92;
    target.style.transform = `translate(${((pin.x + 1) * innerWidth) / 2}px,${((1 - pin.y) * innerHeight) / 2}px) translate(-50%,-100%)`;
    target.querySelector("b")!.textContent = Math.ceil(range) + " m";
  }
  let last = "";
  function step(now: number) {
    const dt = T.MathUtils.clamp((now - previous) / 1000, 0.001, 0.064);
    previous = now;
    seconds += dt;
    const state = platform.update(seconds);
    if (opened !== state.open) audio.melody(state.open ? [659, 784, 988] : [784, 660]);
    opened = state.open;
    audio.update(state.speed);
    for (const [i, passenger] of commuters.entries()) passenger.rotation.z = 0.012 * Math.sin(seconds * 1.13 + i * 3);
    if (strolling) {
      walkTime = Math.min(20, walkTime + dt);
      const progress = walkTime / 20;
      walk.getPoint(progress, body.position);
      look.getPoint(progress, angles);
      yaw = angles.x;
      pitch = angles.y;
      camera.position.copy(body.position);
      camera.position.y = 1.58 + 0.012 * Math.sin(walkTime * 10.5);
      camera.rotation.set(pitch, yaw, 0, "YXZ");
      if (walkTime >= 20) takeOver();
    }
    if (!strolling) move(dt);
    const ride = stamps.has(number);
    const hint = ride
      ? near
        ? opened
          ? "車門已開啟"
          : `等候開門　${Math.ceil(state.remaining)} s`
        : "前往月台乘車處"
      : "尋找紅色集章台";
    const title = near ? (ride ? (opened ? (day ? "去新宿" : "去池袋") : "候車中") : "蓋章") : auto ? "停止帶路" : "帶路";
    if (last !== hint + title) {
      el("hint").textContent = hint;
      el("action").textContent = title;
      last = hint + title;
    }
    shadowPass?.();
    if (film) film(scene);
    else renderer.render(scene, camera);
  }
  step(previous);
  renderer.setAnimationLoop(step);
  el("curtain").classList.add("ready");
}
void play().catch((err) => {
  el("curtain").textContent = "場景載入失敗　" + String(err);
  console.error(err);
});
