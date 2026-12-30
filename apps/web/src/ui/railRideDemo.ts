/**
 * Visually playable cross-station ride cutscene. Explicitly DEMO: no verified JR
 * boarding platform exists in either currently rendered station scene.
 * No physics or pedestrian-graph links are invented.
 */
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import type { RailAlight, RailBoarding, RailDemoLink, RailStationKey } from "./railTravel.ts";
import { railStationName } from "./railTravel.ts";
import { swallowBackgroundWalkKey } from "./railKeyGuard.ts";
import { buildRailRideScene, DOOR_SECONDS, frameRideCamera, RIDE_DISTANCE, RIDE_EYE, RIDE_SECONDS, rideMotion, TOP_SPEED } from "./railRideScene.ts";

const DWELL = DOOR_SECONDS + 1;
/** Where each arrival puts you, in the station that is modelled. */
const EXITS: Record<RailStationKey, { ja: string; en: string }> = {
  yoyogi: { ja: "代々木駅の2番線から歩けます（イメージ）。", en: "Explore from Yoyogi Station platform 2 (illustrative)." },
  shinjuku: { ja: "下車後は都営大江戸線の地下1階から探索します。JRからの連絡経路は未再現です。", en: "Explore from Toei Oedo B1. The transfer from JR is not modeled." },
  ikebukuro: { ja: "下車後は地下1階の中央通路から探索します。", en: "Explore from Central Passage on B1." },
  tokyo: { ja: "下車後は東京駅の中から探索します。駅構内の配置は未測量のイメージです。", en: "Explore from inside Tokyo Station. Its layout is illustrative, not surveyed." },
  shibuya: { ja: "下車後は山手線ホームから探索します。駅構内の配置は未測量のイメージです。", en: "Explore from the Yamanote platform. Its layout is illustrative, not surveyed." },
  koenji: { ja: "高円寺駅への乗車はまだありません。", en: "Rides to Koenji are not available yet." },
};
type Stage = "boarding" | "moving" | "stopped" | "loading" | "arrived" | "error";

export class RailRideDemo {
  private readonly root = document.createElement("section");
  private readonly renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "low-power" });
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
  private environment: THREE.WebGLRenderTarget | null = null;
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
  ) {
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
    // Soft reflections for the poles, racks and glass.
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const room = new RoomEnvironment();
    this.environment = pmrem.fromScene(room, 0.04);
    room.dispose();
    pmrem.dispose();
    this.ride.cabin.environment = this.environment.texture;
    this.ride.cabin.environmentIntensity = 0.45;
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
      else if (this.stage === "arrived") this.dismiss();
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
    if (underWay) { this.doors = 0; this.lastTime = performance.now(); }
    this.setStage(underWay ? "moving" : "boarding");
    window.addEventListener("resize", this.resize);
    document.addEventListener("visibilitychange", this.onVisibilityChange);
    window.addEventListener("keydown", this.onKeyDown, true);
    this.motionQuery?.addEventListener("change", this.onMotionChange);
    this.resize();
    if (underWay) this.root.focus();
    else this.action.focus();
    this.frameId = requestAnimationFrame(this.animate);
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
    };
    const [title, message, button] = copy[stage];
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
      this.leg++;
      this.stopped = false;
    }
    this.rideTime = 0;
    this.lastTime = performance.now();
    this.setStage("moving");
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
      if (!this.closed) this.setStage(ok ? "arrived" : "error");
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
    if (this.stage === "moving") {
      this.rideTime += delta;
      const via = this.link.via?.length ?? 0;
      const duration = RIDE_SECONDS + DWELL;
      this.progress.style.width = Math.min(100, (this.leg * duration + this.rideTime) / (via * duration + RIDE_SECONDS) * 100) + "%";
      if (this.rideTime >= RIDE_SECONDS && this.leg === via) {
        void this.arrive();
      } else if (this.stopped && this.doors === 1 && this.rideTime >= duration) {
        // A long frame must still show the stop and open doors before departure.
        this.leg++;
        this.rideTime -= duration;
        this.stopped = false;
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
      if (this.stage === "moving" && this.stopped && this.doors === 1 && !this.alight.hidden) {
        this.setStage("stopped");
      }
      this.renderer.clear();
      this.renderer.render(this.ride.world, this.camera);
      this.renderer.clearDepth();
      this.renderer.render(this.ride.cabin, this.camera);
    }
    this.frameId = requestAnimationFrame(this.animate);
  };

  /** Places the city, doors, straps and eye for this frame. Reduced motion shows one still view per stage. */
  private pose(delta: number, now: number): void {
    const open = this.stopped || this.stage === "boarding" || this.stage === "arrived" ? 1 : 0;
    if (this.reduceMotion) {
      this.doors = open;
      this.camera.position.y = RIDE_EYE.y;
      const distance = this.stage === "boarding" ? 0 : this.stage === "moving" && !this.stopped ? RIDE_DISTANCE / 2 : RIDE_DISTANCE;
      this.ride.update({ distance, doors: open, lean: 0, roll: 0 });
      return;
    }
    const step = delta / DOOR_SECONDS;
    this.doors += Math.max(-step, Math.min(step, open - this.doors));
    const { distance, speed, accel } = rideMotion(this.rideTime);
    const pace = speed / TOP_SPEED;
    this.camera.position.y = RIDE_EYE.y + Math.sin(now * 0.017) * 0.004 * pace;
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

  private dismiss(): void {
    this.dispose();
    this.onClose();
  }

  dispose(): void {
    if (this.closed) return;
    this.closed = true;
    cancelAnimationFrame(this.frameId);
    window.removeEventListener("resize", this.resize);
    document.removeEventListener("visibilitychange", this.onVisibilityChange);
    window.removeEventListener("keydown", this.onKeyDown, true);
    this.motionQuery?.removeEventListener("change", this.onMotionChange);
    for (const [node, wasInert] of this.previousInert) node.inert = wasInert;
    this.previousInert.clear();
    this.ride.dispose();
    this.environment?.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.root.remove();
    // Restoring the ride button on arrival would send the next walking keys to that button.
    if (this.stage !== "arrived" && this.focusBefore?.isConnected && !this.focusBefore.inert) this.focusBefore.focus();
  }
}
