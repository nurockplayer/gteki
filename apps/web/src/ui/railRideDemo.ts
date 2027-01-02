/**
 * Visually playable cross-station ride cutscene. Explicitly DEMO: no verified JR
 * boarding platform exists in either currently rendered station scene.
 * No physics or pedestrian-graph links are invented.
 */
import * as THREE from "three";
import { PMREMGenerator, type RenderTarget } from "three/webgpu";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { createNativeRenderer, type NativeRenderer } from "../explorer/nativeGpu.ts";
import type { RailAlight, RailBoarding, RailDemoLink, RailStationKey } from "./railTravel.ts";
import { railArrivalClip, railStationName } from "./railTravel.ts";
import { swallowBackgroundWalkKey } from "./railKeyGuard.ts";
import { buildRailRideScene, DOOR_SECONDS, frameRideCamera, RIDE_CABIN, RIDE_DISTANCE, RIDE_EYE, RIDE_SECONDS, rideMotion, TOP_SPEED } from "./railRideScene.ts";
import { createVoicePlayer, type VoicePlayer } from "../../../../stations/shared/voice.ts";

/** Existing unlocked Explorer audio context; the ride never creates its own context. */
export interface RailRideAudio {
  context: AudioContext;
  destination: AudioNode;
  isMuted?: () => boolean;
}

const DWELL = DOOR_SECONDS + 1;
/** Seconds the doors stay open at an intermediate stop of a ride boarded on foot, before it goes on. */
const AUTO_DWELL = 4.5;
/** Seconds of visible step-in through the open door before a walked boarding departs. */
const STEP_IN = 0.6;
const WALK_SPEED = 1.6;
const WALK_KEYS = new Set(["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]);
/** Where each arrival puts you, in the station that is modelled. */
const EXITS: Record<RailStationKey, { ja: string; en: string }> = {
  yoyogi: { ja: "代々木駅の2番線から歩けます（イメージ）。", en: "Explore from Yoyogi Station platform 2 (illustrative)." },
  shinjuku: { ja: "下車後は都営大江戸線の地下1階から探索します。JRからの連絡経路は未再現です。", en: "Explore from Toei Oedo B1. The transfer from JR is not modeled." },
  ikebukuro: { ja: "下車後は地下1階の中央通路から探索します。", en: "Explore from Central Passage on B1." },
  tokyo: { ja: "下車後は東京駅の中から探索します。駅構内の配置は未測量のイメージです。", en: "Explore from inside Tokyo Station. Its layout is illustrative, not surveyed." },
  shibuya: { ja: "下車後は山手線ホームから探索します。駅構内の配置は未測量のイメージです。", en: "Explore from the Yamanote platform. Its layout is illustrative, not surveyed." },
  koenji: { ja: "高円寺駅への乗車はまだありません。", en: "Rides to Koenji are not available yet." },
};
type Stage = "boarding" | "moving" | "stopped" | "loading" | "arrived" | "error" | "failed";

export class RailRideDemo {
  private readonly root = document.createElement("section");
  private readonly renderer: NativeRenderer = createNativeRenderer({ antialias: true, powerPreference: "low-power" });
  private readonly ride: ReturnType<typeof buildRailRideScene>;
  private readonly camera = new THREE.PerspectiveCamera(60, 1, 0.1, 500);
  private readonly stageTitle = document.createElement("p");
  private readonly stageMessage = document.createElement("p");
  private readonly action = document.createElement("button");
  private readonly alight = document.createElement("button");
  private readonly route = document.createElement("p");
  private requested: RailAlight | undefined;
  private readonly cancelButton = document.createElement("button");
  private readonly progress = document.createElement("div");
  private environment: RenderTarget | null = null;
  /** Resolves once WebGPU initialization (or its visible failure) has settled. */
  readonly ready: Promise<void>;
  private gpuReady = false;
  /** 0 closed, 1 open. The car waits at the platform with its doors open. */
  private doors = 1;
  private frameId = 0;
  private lastTime = 0;
  private needsPaint = true;
  private rideTime = 0;
  private leg = 0;
  private stopped = false;
  private closed = false;
  private stage: Stage = "boarding";
  private readonly previousInert = new Map<HTMLElement, boolean>();
  private readonly focusBefore: HTMLElement | null = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  private readonly motionQuery = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null;
  private reduceMotion = this.motionQuery?.matches ?? false;
  /** Walking inside the car: eye position on the cabin floor (m), keys, touch stick, and held entry input. */
  private walkX = RIDE_EYE.x;
  private walkZ = RIDE_EYE.z;
  private readonly keys = new Set<string>();
  private stick: { id: number; ox: number; oy: number; x: number; y: number } | null = null;
  /** Touches still on the ride canvas, so another finger can take the stick when the first lifts. */
  private readonly touches = new Map<number, { x: number; y: number; left: boolean }>();
  private entryLatch = false;
  /** The doors have already been seen fully open at an exitable stop or on arrival. */
  private exitReady = false;
  private stepIn = 0;
  private exitDoor = false;
  private voice: VoicePlayer | null = null;
  private announcedLeg = -1;

  constructor(
    private readonly host: HTMLElement,
    private readonly link: RailDemoLink,
    private readonly lang: "ja" | "en",
    private readonly onArrival: (to: RailStationKey, arrivalNode: string | undefined, boarded?: RailBoarding) => Promise<boolean>,
    private readonly onClose: () => void,
    low = false,
    private readonly canAlight?: (to: RailStationKey, arrivalNode: string) => boolean,
/** The door the ride started from, carried to the arrival step for placing the rider. */
    private readonly boarded?: RailBoarding,
    /** The rider is already aboard a moving train: start under way with doors closed and no boarding press. */
    private readonly underWay = false,
    private readonly autoBoard = false,
    /** Shared unlocked audio for the in-car arrival announcement; omitted in headless tests. */
    audio: RailRideAudio | null = null,
  ) {
    this.entryLatch = autoBoard;
    this.ride = buildRailRideScene(link, low);
    const ja = lang === "ja";
    this.root.className = "rail-ride";
    this.root.setAttribute("role", "dialog");
    this.root.setAttribute("aria-modal", "true");
    this.root.setAttribute("aria-label", ja ? link.lineJa + " 乗車体験" : link.lineEn + " ride preview");
    this.root.tabIndex = -1;
    this.camera.position.copy(RIDE_EYE);
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, low ? 1 : 1.5));
    this.renderer.setSize(800, 500);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    // The city and the car are drawn as two passes over one frame.
    this.renderer.autoClear = false;
    this.renderer.domElement.className = "rail-ride-canvas";

    const banner = document.createElement("div");
    banner.className = "rail-ride-banner";
    const title = document.createElement("h2");
    title.textContent = ja ? link.lineJa : link.lineEn;
    this.route.className = "rail-ride-route";
    const hint = document.createElement("p");
    hint.className = "rail-ride-demo-note";
    const onPlatform = link.arrivalNode?.startsWith("platform") || link.arrivalNode === "jr-island-7-8";
    hint.textContent = ja
      ? `乗車体験 · ホーム・車窓は未測量のイメージです。下車後は${onPlatform ? "到着ホーム" : "駅の探索開始地点"}から歩けます。`
      : `Preview · Platforms and scenery are unsurveyed. ${onPlatform ? "Get off and walk from the arrival platform." : "Exit at the station’s exploration start."}`;
    if (link.abridged) hint.textContent += ja ? " 途中駅は一部だけを再現しています。" : " Only some of the stops on the way are shown.";
    banner.append(title, this.route, hint);

    const sheet = document.createElement("div");
    sheet.className = "rail-ride-sheet";
    this.stageTitle.className = "rail-ride-stage";
    this.stageTitle.setAttribute("role", "status");
    this.stageMessage.className = "rail-ride-message";
    this.progress.className = "rail-ride-progress";
    const track = document.createElement("div");
    track.className = "rail-ride-progress-track";
    track.append(this.progress);
    this.action.className = "primary rail-ride-action";
    this.action.type = "button";
    this.action.addEventListener("click", () => {
      if (this.stage === "boarding" || this.stage === "stopped") this.beginRide();
      else if (this.stage === "error") void this.arrive(this.requested);
      else if (this.stage === "arrived" || this.stage === "failed") this.dismiss();
    });
    this.cancelButton.className = "ghost rail-ride-cancel";
    this.cancelButton.type = "button";
    this.cancelButton.textContent = ja ? "終了 ✕" : "Exit ✕";
    this.cancelButton.addEventListener("click", () => { if (this.stage !== "loading") this.dismiss(); });
    this.alight.type = "button";
    this.alight.className = "ghost rail-ride-alight";
    this.alight.addEventListener("click", () => {
      if (this.stage === "stopped") {
        void this.arrive(link.via![this.leg]!.alight);
      } else if (this.stage === "boarding" || this.stage === "moving") {
        this.requested = this.requested ? undefined : link.via?.[this.leg]?.alight;
        this.setStage(this.stage);
      }
    });
    const stopChoice = document.createElement("div");
    stopChoice.append(this.alight);
    sheet.append(this.stageTitle, this.stageMessage, track, this.action, stopChoice);
    this.root.append(this.renderer.domElement, banner, this.cancelButton, sheet);
    this.host.append(this.root);
    // A real modal: background controls and WebGL input must not remain interactive.
    for (const child of Array.from(this.host.children)) {
      if (child === this.root || !(child instanceof HTMLElement)) continue;
      this.previousInert.set(child, child.inert);
      child.inert = true;
    }
    if (audio) this.voice = createVoicePlayer({ ...audio, inCar: true });
    if (underWay) { this.doors = 0; this.lastTime = performance.now(); }
    this.setStage(underWay ? "moving" : "boarding");
    window.addEventListener("resize", this.resize);
    document.addEventListener("visibilitychange", this.onVisibilityChange);
    window.addEventListener("keydown", this.onKeyDown, true);
    window.addEventListener("keyup", this.onKeyUp, true);
    window.addEventListener("blur", this.onBlur);
    const surface = this.renderer.domElement;
    surface.addEventListener("pointerdown", this.onPointerDown);
    surface.addEventListener("pointermove", this.onPointerMove);
    surface.addEventListener("pointerup", this.onPointerEnd);
    surface.addEventListener("pointercancel", this.onPointerEnd);
    this.motionQuery?.addEventListener("change", this.onMotionChange);
    this.resize();
    if (underWay) this.root.focus();
    else this.action.focus();
    this.ready = this.initialize();
    this.frameId = requestAnimationFrame(this.animate);
  }

  private async initialize(): Promise<void> {
    let room: RoomEnvironment | null = null;
    let pmrem: PMREMGenerator | null = null;
    try {
      await this.renderer.init();
      if (this.closed) return;
      // Soft reflections for the poles, racks and glass, once the WebGPU backend exists.
      pmrem = new PMREMGenerator(this.renderer);
      room = new RoomEnvironment();
      const environment = pmrem.fromScene(room, 0.04);
      this.environment = environment;
      this.ride.cabin.environment = environment.texture;
      this.ride.cabin.environmentIntensity = 0.45;
      this.gpuReady = true;
      this.needsPaint = true;
    } catch (error) {
      if (this.closed) return;
      console.warn("[gteki] rail ride WebGPU initialization failed", error);
      this.setStage("failed");
    } finally {
      room?.dispose();
      pmrem?.dispose();
    }
  }

  private setStage(stage: Stage): void {
    this.needsPaint = true;
    this.stage = stage;
    this.root.dataset.stage = stage;
    const ja = this.lang === "ja";
    const destination = this.requested ?? this.link;
    const to = railStationName(destination.to, this.lang);
    this.route.textContent = railStationName(this.link.from, this.lang) + "  →  " + to;
    const stop = this.link.via?.[this.leg]?.alight;
    this.alight.hidden = !((stage === "boarding" || stage === "moving" || stage === "stopped") && stop && this.canAlight?.(stop.to, stop.arrivalNode));
    this.alight.disabled = this.alight.hidden || (this.stopped && stage === "moving");
    if (this.alight.hidden && document.activeElement === this.alight) this.cancelButton.focus();
    if (stop && !this.alight.hidden) {
      const undo = this.requested && !this.stopped;
      const name = railStationName(undo ? this.link.to : stop.to, this.lang);
      this.alight.textContent = undo
        ? ja ? name + "まで乗る" : "Stay aboard for " + name
        : ja ? name + "で降りる" : "Get off at " + name;
    }
    const next = this.link.via?.[this.leg]?.[this.lang] ?? to;
    const terminus = railStationName(this.link.to, this.lang);
    const exit = destination.arrivalNode === "platform-15"
      ? ja ? "新宿駅の15番線から歩けます（イメージ）。" : "Explore from Shinjuku Station platform 15 (illustrative)."
      : destination.arrivalNode === "jr-island-7-8"
      ? ja ? "池袋駅の7・8番線ホームから歩けます（イメージ）。" : "Explore from the shared platform for tracks 7 and 8 (illustrative)."
      : destination.arrivalNode === "platform-4"
        ? ja ? "東京駅の4番線から歩けます（イメージ）。" : "Explore from Tokyo Station platform 4 (illustrative)."
        : destination.arrivalNode === "platform-8"
          ? ja ? "新宿駅の8番線から歩けます（イメージ）。" : "Explore from Shinjuku Station platform 8 (illustrative)."
          : EXITS[destination.to][this.lang];
    const copy: Record<Stage, [string, string, string]> = {
      boarding: ja
        ? ["まもなく発車します", this.link.platformJa + "｜乗車して出発", "乗車する"]
        : ["Ready to board", this.link.platformEn, "Board train"],
      moving: ja
        ? [this.stopped ? next + " に停車中" : "次は " + next, this.stopped ? "そのままご乗車ください" : "走行中 · 窓の外をご覧ください", to + "まで乗車中"]
        : [this.stopped ? "At " + next : "Next stop: " + next, this.stopped ? "Stay aboard for " + to : "Train in motion · Enjoy the journey", "Riding to " + to],
      stopped: ja
        ? [next + " に停車中 · ドアが開いています", "ここで降りますか？", terminus + "まで乗る"]
        : ["At " + next + " · Doors open", "Get off here or stay on this train?", "Stay aboard for " + terminus],
      loading: ja
        ? ["まもなく " + to, "到着駅の3Dシーンを読み込み中", "到着待ち…"]
        : ["Approaching " + to, "Loading destination 3D station", "Arriving…"],
      arrived: ja
        ? [to + " に到着しました", exit, "下車して探索"]
        : ["Arrived at " + to, exit, "Exit train"],
      error: ja
        ? ["到着駅を開けませんでした", "もう一度試すか、終了して駅に戻ってください。", "もう一度試す"]
        : ["Could not open destination", "Try again or exit to return to the station.", "Retry arrival"],
      failed: ja
        ? ["乗車体験を表示できません", "この端末ではWebGPUを開始できません。終了して駅に戻ってください。", "終了"]
        : ["Could not start the ride view", "WebGPU could not start on this device. Exit to return to the station.", "Exit ride"],
    };
    // At the walked-on terminus, once the doors have opened: walk out, not stay aboard or ride on.
    const walkOutCopy: [string, string, string] | null = this.walkOutAtTerminus && stage === "moving" && this.stopped &&
      this.leg === (this.link.via?.length ?? 0) && this.exitReady
      ? ja
        ? [next + " に停車中", "開いたドアから降りてください。", "開いたドアから降りる"]
        : ["At " + next, "Walk out through the open door to get off.", "Walk out the open door"]
      : null;
    const [title, message, button] = walkOutCopy ?? copy[stage];
    this.stageTitle.textContent = title;
    this.stageMessage.textContent = message;
    this.action.textContent = button;
    this.action.disabled = stage === "moving" || stage === "loading";
    // Keep one modal focus target in the tab order even while destination loads.
    this.cancelButton.disabled = false;
    this.cancelButton.setAttribute("aria-disabled", String(stage === "loading"));
    if (stage === "loading") this.cancelButton.focus();
  }

  private beginRide(): void {
    if (this.stage === "stopped") {
      this.requested = undefined;
      this.advanceLeg();
    }
    this.rideTime = 0;
    this.lastTime = performance.now();
    this.setStage("moving");
  }

  private advanceLeg(): void {
    this.voice?.cancelPa(); // A late download must not announce the previous stop.
    this.leg++;
    this.stopped = false;
  }

  private announceApproach(): void {
    if (!this.voice || this.announcedLeg === this.leg || this.rideTime < RIDE_SECONDS - 4.6) return;
    this.announcedLeg = this.leg;
    // Speak before the doors open. A boarding choice does not change which station the
    // train reaches. Only the terminus and actual alighting stops have announcements.
    const via = this.link.via?.[this.leg];
    if (!via) this.voice.play(railArrivalClip(this.link.to));
    else if (via.alight && this.canAlight?.(via.alight.to, via.alight.arrivalNode)) {
      this.voice.play(railArrivalClip(via.alight.to));
    }
  }

  private async arrive(stop?: RailAlight): Promise<void> {
    if (this.closed || (this.stage !== "moving" && this.stage !== "stopped" && this.stage !== "error")) return;
    this.requested = stop;
    this.setStage("loading");
    try {
      const destination = stop ?? this.link;
const ok = this.boarded
        ? await this.onArrival(destination.to, destination.arrivalNode, this.boarded)
        : await this.onArrival(destination.to, destination.arrivalNode);
      if (!this.closed) {
        // Stepping out through the doors lands on the platform itself: no second click.
        if (ok && this.exitDoor) { this.exitDoor = false; this.dismiss(); return; }
        this.exitDoor = false;
        this.setStage(ok ? "arrived" : "error");
      }
    } catch (error) {
      if (this.closed) return;
      console.warn("[gteki] rail onArrival threw", error);
      this.setStage("error");
    }
  }

  // Resume from the visibility change even if the browser suspended all callbacks.
  private readonly onVisibilityChange = (): void => {
    this.lastTime = performance.now();
  };

  private readonly animate = (now: number): void => {
    if (this.closed) return;
    const delta = this.lastTime && !document.hidden ? Math.max(0, now - this.lastTime) / 1000 : 0;
    this.lastTime = now;
    if (this.stage === "boarding" && this.autoBoard) {
      if (this.reduceMotion) this.beginRide();
      else {
        this.stepIn = Math.min(1, this.stepIn + delta / STEP_IN);
        if (this.stepIn >= 1) this.beginRide();
        else this.needsPaint = true;
      }
    }
    this.walk(delta);
    if (this.stage === "moving") {
      this.rideTime += delta;
      const via = this.link.via?.length ?? 0;
      const duration = RIDE_SECONDS + (this.autoBoard ? AUTO_DWELL : DWELL);
      this.progress.style.width = Math.min(100, (this.leg * duration + this.rideTime) / (via * duration + RIDE_SECONDS) * 100) + "%";
      this.announceApproach();
      if (this.rideTime >= RIDE_SECONDS && this.leg === via) {
        if (this.walkOutAtTerminus) {
          if (!this.stopped) {
            this.stopped = true;
            this.setStage("moving");
          }
        } else void this.arrive();
      } else if (this.stopped && this.doors === 1 && this.rideTime >= duration) {
        // A long frame must still show the stop and open doors before departure.
        this.advanceLeg();
        this.rideTime -= duration;
        this.setStage("moving");
      } else if (this.rideTime >= RIDE_SECONDS && !this.stopped) {
        this.stopped = true;
        this.setStage("moving");
      }
    }
    // Both passes are static at boarding and while the destination loads.
    // In reduced motion only a stage change or resize needs a fresh image.
    const moving = this.stage === "moving" || (this.stage === "arrived" && this.doors < 1);
    if (this.needsPaint || (moving && !this.reduceMotion)) {
      this.needsPaint = false;
      this.pose(delta, now);
      // Pause the leg clock on the first fully open frame, even after a stall.
      if (this.stage === "moving" && this.stopped && this.doors === 1 && !this.alight.hidden && !this.autoBoard) {
        this.setStage("stopped");
      }
      if (this.gpuReady) {
        this.renderer.clear();
        this.renderer.render(this.ride.world, this.camera);
        this.renderer.clearDepth();
        this.renderer.render(this.ride.cabin, this.camera);
      }
    }
    this.noteDoors();
    this.frameId = requestAnimationFrame(this.animate);
  };

  /** Places the city, doors, straps and eye for this frame. Reduced motion shows one still view per stage. */
  private pose(delta: number, now: number): void {
    const open = this.stopped || this.stage === "boarding" || this.stage === "arrived" ? 1 : 0;
    // A ride boarded on foot starts just outside the open door and steps in before the train leaves.
    const stepIn = this.stage === "boarding" && this.autoBoard && !this.reduceMotion ? 1 - this.stepIn : 0;
    const px = this.walkX + stepIn * (-(RIDE_CABIN.wall + 1) - RIDE_EYE.x);
    const pz = this.walkZ + stepIn * (RIDE_CABIN.doors[1]! - RIDE_EYE.z);
    if (this.reduceMotion) {
      this.doors = open;
      this.camera.position.set(px, RIDE_EYE.y, pz);
      const distance = this.stage === "boarding" ? 0 : this.stage === "moving" && !this.stopped ? RIDE_DISTANCE / 2 : RIDE_DISTANCE;
      this.ride.update({ distance, doors: open, lean: 0, roll: 0 });
      return;
    }
    const step = delta / DOOR_SECONDS;
    this.doors += Math.max(-step, Math.min(step, open - this.doors));
    const { distance, speed, accel } = rideMotion(this.rideTime);
    const pace = speed / TOP_SPEED;
    this.camera.position.set(px, RIDE_EYE.y + Math.sin(now * 0.017) * 0.004 * pace, pz);
    this.ride.update({ distance: this.leg * RIDE_DISTANCE + distance, doors: this.doors, lean: accel * 0.02, roll: Math.sin(now * 0.0023) * 0.05 * pace });
  }

  private readonly resize = (): void => {
    if (this.closed) return;
    const w = Math.max(200, this.root.clientWidth);
    const h = Math.max(200, this.root.clientHeight);
    frameRideCamera(this.camera, w / h);
    this.renderer.setSize(w, h);
    this.needsPaint = true;
  };

  private readonly onMotionChange = (e: MediaQueryListEvent): void => {
    this.reduceMotion = e.matches;
    this.needsPaint = true;
  };

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    // `inert` does not stop the explorer's window-level walk listener; swallow walk keys here (capture).
    swallowBackgroundWalkKey(e);
    if (WALK_KEYS.has(e.code)) this.keys.add(e.code);
    // Repeats of a held key are not fresh presses (and must not re-fire Tab or Escape either).
    if (e.repeat) return;
    if (e.key === "Tab") {
      // Follow DOM order, including the optional stop and disabled-button loading.
      const targets = [this.cancelButton, this.action, this.alight].filter(button => !button.disabled && !button.hidden);
      const first = targets[0];
      const last = targets[targets.length - 1];
      if (!first || !last) { e.preventDefault(); this.root.focus(); return; }
      const current = document.activeElement;
      if (!targets.includes(current as HTMLButtonElement)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      } else if (e.shiftKey && current === first) {
        e.preventDefault(); last.focus();
      } else if (!e.shiftKey && current === last) {
        e.preventDefault(); first.focus();
      }
      return;
    }
    if (e.key === "Escape" && this.stage !== "loading") {
      e.preventDefault();
      this.dismiss();
    }
  };

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private readonly onBlur = (): void => {
    this.keys.clear();
    this.stick = null;
    this.touches.clear();
  };

  /** Touch joystick on the left of the car view, as on the station walk. */
  private readonly onPointerDown = (e: PointerEvent): void => {
    if (e.pointerType !== "touch") return;
    const rect = this.renderer.domElement.getBoundingClientRect();
    const left = e.clientX - rect.left < rect.width * 0.45;
    this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY, left });
    if (!left || this.stick) return;
    this.stick = { id: e.pointerId, ox: e.clientX, oy: e.clientY, x: e.clientX, y: e.clientY };
    this.renderer.domElement.setPointerCapture?.(e.pointerId);
  };

  private readonly onPointerMove = (e: PointerEvent): void => {
    const touch = this.touches.get(e.pointerId);
    if (touch) { touch.x = e.clientX; touch.y = e.clientY; }
    if (this.stick?.id === e.pointerId) { this.stick.x = e.clientX; this.stick.y = e.clientY; }
  };

  private readonly onPointerEnd = (e: PointerEvent): void => {
    this.touches.delete(e.pointerId);
    if (this.stick?.id !== e.pointerId) return;
    this.stick = null;
    // A second finger still on the stick side takes over from where it rests.
    for (const [id, touch] of this.touches) {
      if (!touch.left) continue;
      this.stick = { id, ox: touch.x, oy: touch.y, x: touch.x, y: touch.y };
      this.renderer.domElement.setPointerCapture?.(id);
      break;
    }
  };

  private moveInput(): { x: number; y: number } {
    const k = this.keys;
    let x = (k.has("KeyD") || k.has("ArrowRight") ? 1 : 0) - (k.has("KeyA") || k.has("ArrowLeft") ? 1 : 0);
    let y = (k.has("KeyW") || k.has("ArrowUp") ? 1 : 0) - (k.has("KeyS") || k.has("ArrowDown") ? 1 : 0);
    const s = this.stick;
    if (s) {
      const dx = (s.x - s.ox) / 48, dy = (s.oy - s.y) / 48, m = Math.hypot(dx, dy);
      if (m >= 0.12) { x = m > 1 ? dx / m : dx; y = m > 1 ? dy / m : dy; }
    }
    const m = Math.hypot(x, y);
    return m > 1 ? { x: x / m, y: y / m } : { x, y };
  }

  /** The stop a walker may step out to right now, if this ride offers one where the train stands. */
  private exitStop(): RailAlight | null {
    const stop = this.link.via?.[this.leg]?.alight;
    const standing = this.stage === "stopped" || (this.stage === "moving" && this.stopped);
    return standing && stop && this.canAlight?.(stop.to, stop.arrivalNode) ? stop : null;
  }

  /** A ride boarded on foot already under way waits at its terminus inside the car until the player walks out. */
  private get walkOutAtTerminus(): boolean {
    return this.autoBoard && this.underWay;
  }

  /** Only a fully open door on the −x side at an exitable stop, or after arrival, may be walked through. */
  private exitOpen(): boolean {
    if (this.doors < 0.95) return false;
    const terminus = this.walkOutAtTerminus && this.stopped && this.leg === (this.link.via?.length ?? 0);
    return this.stage === "arrived" || this.exitStop() !== null || terminus;
  }

  /** Records the moment the doors finish opening; input already held then is not a fresh walk out. */
  private noteDoors(): void {
    const open = this.exitOpen();
    if (open && !this.exitReady) {
      this.exitReady = true;
      const mv = this.moveInput();
      if (mv.x !== 0 || mv.y !== 0) this.entryLatch = true;
      // The walked-on terminus card changes to the open door once the doors have opened.
      if (this.stage === "moving" && this.walkOutAtTerminus && this.stopped && this.leg === (this.link.via?.length ?? 0)) {
        this.setStage("moving");
      }
    } else if (!open) this.exitReady = false;
  }

  /** Whether a walker's centre may stand here: inside the car, or through an open −x door to the platform side. */
  private canStand(x: number, z: number): boolean {
    const { wall, end, doors, doorHalf } = RIDE_CABIN;
    if (Math.abs(z) > end - 0.3) return false;
    // The +x wall is closed at every height: no doorway there.
    if (x > wall - 0.3) return false;
    if (x >= -wall + 0.3) return true;
    if (x < -(wall + 1.1)) return false;
    return this.exitOpen() && doors.some(d => Math.abs(z - d) <= doorHalf - 0.3);
  }

  /** Ordinary walk input inside the car, through an open door at a supported stop only. */
  private walk(delta: number): void {
    // If the doors close (or a stop offers no exit) while the walker is in the doorway, keep them inside.
    if (this.walkX < -RIDE_CABIN.wall + 0.3 && !this.exitOpen()) {
      this.walkX = -RIDE_CABIN.wall + 0.3;
      this.needsPaint = true;
    }
    const mv = this.moveInput();
    if (mv.x === 0 && mv.y === 0) { this.entryLatch = false; return; }
    if (this.entryLatch || this.stage === "loading" || this.stage === "error" || this.stage === "boarding") return;
    const yaw = this.camera.rotation.y;
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
    const sp = WALK_SPEED * delta;
    const nx = this.walkX + (fx * mv.y + rx * mv.x) * sp, nz = this.walkZ + (fz * mv.y + rz * mv.x) * sp;
    let moved = false;
    if (this.canStand(nx, this.walkZ)) { this.walkX = nx; moved = true; }
    if (this.canStand(this.walkX, nz)) { this.walkZ = nz; moved = true; }
    if (moved) this.needsPaint = true;
    if (this.walkX <= -(RIDE_CABIN.wall + 0.35)) this.walkOut();
  }

  private walkOut(): void {
    if (this.stage === "arrived") { this.dismiss(); return; }
    if (this.exitDoor) return;
    const stop = this.exitStop();
    if (!stop && !this.walkOutAtTerminus) return;
    this.exitDoor = true;
    void this.arrive(stop ?? undefined);
  }

  private dismiss(): void {
    this.dispose();
    this.onClose();
  }

  dispose(): void {
    if (this.closed) return;
    this.closed = true;
    this.gpuReady = false;
    cancelAnimationFrame(this.frameId);
    window.removeEventListener("resize", this.resize);
    document.removeEventListener("visibilitychange", this.onVisibilityChange);
    window.removeEventListener("keydown", this.onKeyDown, true);
    window.removeEventListener("keyup", this.onKeyUp, true);
    window.removeEventListener("blur", this.onBlur);
    const surface = this.renderer?.domElement;
    surface?.removeEventListener("pointerdown", this.onPointerDown);
    surface?.removeEventListener("pointermove", this.onPointerMove);
    surface?.removeEventListener("pointerup", this.onPointerEnd);
    surface?.removeEventListener("pointercancel", this.onPointerEnd);
    this.keys?.clear();
    this.voice?.dispose();
    this.voice = null;
    this.motionQuery?.removeEventListener("change", this.onMotionChange);
    for (const [node, wasInert] of this.previousInert) node.inert = wasInert;
    this.previousInert.clear();
    this.ride.dispose();
    this.environment?.dispose();
    // Renderer.dispose() itself starts initialization when called too early.
    void this.ready.then(() => { if (this.renderer.initialized) return this.renderer.dispose(); });
    this.root.remove();
    // Restoring the ride button on arrival would send the next walking keys to that button.
    if (this.stage !== "arrived" && this.focusBefore?.isConnected && !this.focusBefore.inert) this.focusBefore.focus();
  }
}
