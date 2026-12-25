/**
 * Owner 2026-12-25 JST: a cat on a moving escalator stands on one tread. The guide advances along the incline, between
 * two treads as often as on one, so this places the avatar: it walks onto the nearest tread ahead as it boards, stands
 * there level for the whole ride, and walks off at the landing. While its front and hind paws are on different steps, the
 * body tilts to reach both.
 */
import * as THREE from "three";
import type { MovingStep } from "@gteki/scene-api";
import type { PaceSpan } from "./guidePace.ts";
import { samplePolyline } from "./walker.ts";

/** Metres of path over which the rider settles onto its tread, and over which it falls back to the guide afterwards. */
export const SETTLE = { boardM: 0.8, leaveM: 0.4, landingM: 2 } as const;
/** Front and hind paws, metres ahead of and behind the cat's origin (idle clip of avatars/cat.glb). */
export const PAWS = { foreM: 0.196, hindM: 0.093 } as const;
/** The soles are centred this far ahead of the origin. */
export const PAWS_AHEAD_M = 0.042;
/** Seconds the body takes to follow a paw onto another step. */
const FOLLOW_S = 0.16;

export interface RiderStance {
  position: THREE.Vector3;
  /** Metres the avatar stands ahead of the guide along the path. */
  aheadM: number;
  /** Body pitch between the steps under the front and hind paws (radians, nose up positive). */
  pitch: number;
  /** On the incline and going down, so the tread behind is higher than the one underfoot. */
  descending: boolean;
}

interface Path { pts: readonly THREE.Vector3[]; cum: readonly number[]; spans: readonly PaceSpan[] }

/** The whole ride at `s`, or the one that ended up to `pastM` before it; a ride may arrive split into several spans. */
export function rideAround(s: number, spans: readonly PaceSpan[], pastM = 0): { fromS: number; toS: number } | null {
  const rides: { fromS: number; toS: number }[] = [];
  for (const { fromS, toS } of spans.filter((sp) => sp.mode === "escalator").sort((a, b) => a.fromS - b.fromS)) {
    const last = rides.at(-1);
    if (last && fromS - last.toS < 1e-6) last.toS = Math.max(last.toS, toS);
    else rides.push({ fromS, toS });
  }
  return rides.findLast((ride) => s >= ride.fromS && s < ride.toS + pastM) ?? null;
}

/** Half the clear width of a step, and how far above or below it a walker still counts as standing on it (m). */
const STEP_HALF_WIDTH_M = 0.6, STEP_REACH_M = 0.45;

/** The moving step under a walker at `at`, or null when it is beside, past the end of, or well above the band. */
export function stepUnder(at: THREE.Vector3, stepNear: (near: THREE.Vector3) => MovingStep | null): MovingStep | null {
  const step = stepNear(at);
  if (!step || step.velocity.lengthSq() === 0) return null;
  const off = at.clone().sub(step.top), along = off.dot(step.velocity.clone().normalize());
  const across = Math.sqrt(Math.max(0, off.x * off.x + off.z * off.z - along * along));
  return Math.abs(along) <= 0.21 && across <= STEP_HALF_WIDTH_M && Math.abs(off.y) <= STEP_REACH_M ? step : null;
}

/** Whether a moving step stands between the camera and a point on a walker riding it. */
export function stepsHide(camera: THREE.Vector3, point: THREE.Vector3, stepNear: (near: THREE.Vector3) => MovingStep | null): boolean {
  const back = camera.clone().sub(point), length = back.length(), at = new THREE.Vector3();
  back.divideScalar(length);
  for (let d = 0.05; d < Math.min(length, 2.4); d += 0.05) {
    const step = stepNear(at.copy(point).addScaledVector(back, d));
    // The margin covers a step edge passing between two samples.
    if (step && step.top.y + 0.04 > at.y && Math.hypot(step.top.x - at.x, step.top.z - at.z) <= STEP_HALF_WIDTH_M) return true;
  }
  return false;
}

/**
 * A free-walking cat on moving steps: the height its body rests at above the walker's smooth incline, and its pitch
 * between the steps under its front and hind paws. A cat walking keeps the incline's own pitch (`null`), since every
 * step would nod it otherwise.
 */
export class StepWalker {
  /** How far the cat now stands above the smooth incline (m). */
  lift = 0;
  private pitch = 0;

  place(at: THREE.Vector3, yaw: number, speed: number, dt: number, stepNear: (near: THREE.Vector3) => MovingStep | null): { lift: number; pitch: number | null } | null {
    const under = (offsetM: number) => stepUnder(new THREE.Vector3(at.x - Math.sin(yaw) * offsetM, at.y, at.z - Math.cos(yaw) * offsetM), stepNear)?.top.y;
    const fore = under(PAWS.foreM), hind = under(-PAWS.hindM);
    const k = dt > 0 ? 1 - Math.exp(-dt / FOLLOW_S) : 1;
    if (fore === undefined && hind === undefined) {
      this.lift -= this.lift * k;
      this.pitch = 0;
      return Math.abs(this.lift) > 0.002 ? { lift: this.lift, pitch: null } : null;
    }
    const a = fore ?? at.y, b = hind ?? at.y, pitch = Math.atan2(a - b, PAWS.foreM + PAWS.hindM), walking = speed > 0.2;
    const lift = (walking ? (a + b) / 2 : b + Math.sin(pitch) * PAWS.hindM) - at.y;
    this.lift += (lift - this.lift) * k;
    this.pitch += (pitch - this.pitch) * k;
    return { lift: this.lift, pitch: walking ? null : this.pitch };
  }
}

export class EscalatorRider {
  /** Path metres from the guide to the chosen tread; constant while guide and treads run at the same speed. */
  private treadAhead: number | null = null;
  /** From the smooth route line to where the rider stands on that tread. */
  private readonly offLine = new THREE.Vector3();
  /** Eased body height above the route line, and pitch; null until the first frame of a ride. */
  private body: { lift: number; pitch: number } | null = null;

  /** `treadNear` gives the centre of the moving tread nearest a point, or null away from a moving escalator. */
  place({ pts, cum, spans }: Path, s: number, dt: number, treadNear: (near: THREE.Vector3) => THREE.Vector3 | null): RiderStance | null {
    const ride = rideAround(s, spans, SETTLE.landingM);
    if (!ride) { this.treadAhead = this.body = null; return null; }
    const point = (d: number) => {
      const p = samplePolyline(pts, cum, d);
      return { at: new THREE.Vector3(p.x, p.y, p.z), tx: p.tx, tz: p.tz };
    };
    /** Rest the body on whatever is under each pair of paws: a step, or the landing floor past either end. */
    const stand = (aheadM: number, position: THREE.Vector3, onTread: number, descending: boolean): RiderStance => {
      const slope = Math.max(0.5, Math.hypot(foot.x - head.x, foot.z - head.z) / foot.distanceTo(head));
      const under = (offsetM: number) => {
        const d = s + aheadM + (offsetM - PAWS_AHEAD_M * onTread) / slope, at = point(d).at;
        return (d > ride.fromS && d < ride.toS ? treadNear(at) : null)?.y ?? at.y;
      };
      const fore = under(PAWS.foreM), hind = under(-PAWS.hindM), line = point(s + aheadM).at.y;
      const pitch = Math.atan2(fore - hind, PAWS.foreM + PAWS.hindM);
      const lift = hind + Math.sin(pitch) * PAWS.hindM - line;
      const k = this.body && dt > 0 ? 1 - Math.exp(-dt / FOLLOW_S) : 1;
      this.body = { lift: THREE.MathUtils.lerp(this.body?.lift ?? 0, lift, k), pitch: THREE.MathUtils.lerp(this.body?.pitch ?? 0, pitch, k) };
      position.y = line + this.body.lift;
      return { position, aheadM, pitch: this.body.pitch, descending };
    };
    const head = point(ride.fromS).at, foot = point(ride.toS).at;
    if (s >= ride.toS) {
      if (this.treadAhead === null) return null;
      const aheadM = this.treadAhead * (1 - (s - ride.toS) / SETTLE.landingM);
      return stand(aheadM, point(s + aheadM).at, 0, false);
    }
    // Half a step ahead: a boarding cat always steps forward, never back. The last tread slides under the landing
    // before the guide gets there, so near the end the rider keeps the stance it has.
    const nearS = s + (this.treadAhead ?? 0.2);
    const tread = this.treadAhead === null || nearS < ride.toS - 0.2 ? treadNear(point(nearS).at) : null;
    if (tread) {
      const along = foot.clone().sub(head).normalize();
      this.treadAhead = tread.clone().sub(head).dot(along) - (s - ride.fromS);
      const line = point(s + this.treadAhead);
      this.offLine.copy(tread).sub(line.at);
      this.offLine.x -= line.tx * PAWS_AHEAD_M;
      this.offLine.z -= line.tz * PAWS_AHEAD_M;
    }
    if (this.treadAhead === null) return null;
    const settled = THREE.MathUtils.smoothstep(s - ride.fromS, 0, SETTLE.boardM);
    const aheadM = this.treadAhead * settled;
    const onTread = settled * THREE.MathUtils.smoothstep(ride.toS - s - aheadM, 0, SETTLE.leaveM);
    const position = point(s + aheadM).at.addScaledVector(this.offLine, onTread);
    return stand(aheadM, position, onTread, foot.y < head.y);
  }
}
