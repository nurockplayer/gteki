/**
 * Owner 2026-12-25 JST: a cat on a moving escalator stands on one tread. The guide advances along the incline, between
 * two treads as often as on one, so this places the avatar: it walks onto the nearest tread ahead as it boards, stands
 * there level for the whole ride, and walks off at the landing.
 */
import * as THREE from "three";
import type { PaceSpan } from "./guidePace.ts";
import { samplePolyline } from "./walker.ts";

/** Metres of path over which the rider settles onto its tread, and over which it falls back to the guide afterwards. */
export const SETTLE = { boardM: 0.8, leaveM: 0.4, landingM: 2 } as const;
/** The cat's paws are centred this far ahead of its origin (idle clip of avatars/cat.glb). */
export const PAWS_AHEAD_M = 0.042;

export interface RiderStance {
  position: THREE.Vector3;
  /** Metres the avatar stands ahead of the guide along the path. */
  aheadM: number;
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

export class EscalatorRider {
  /** Path metres from the guide to the chosen tread; constant while guide and treads run at the same speed. */
  private treadAhead: number | null = null;
  /** From the smooth route line to where the rider stands on that tread. */
  private readonly offLine = new THREE.Vector3();

  /** `treadNear` gives the centre of the moving tread nearest a point, or null away from a moving escalator. */
  place({ pts, cum, spans }: Path, s: number, treadNear: (near: THREE.Vector3) => THREE.Vector3 | null): RiderStance | null {
    const ride = rideAround(s, spans, SETTLE.landingM);
    if (!ride) { this.treadAhead = null; return null; }
    const point = (d: number) => {
      const p = samplePolyline(pts, cum, d);
      return { at: new THREE.Vector3(p.x, p.y, p.z), tx: p.tx, tz: p.tz };
    };
    const onRide = s < ride.toS;
    if (!onRide) {
      if (this.treadAhead === null) return null;
      const aheadM = this.treadAhead * (1 - (s - ride.toS) / SETTLE.landingM);
      return { position: point(s + aheadM).at, aheadM, descending: false };
    }
    // Half a step ahead: a boarding cat always steps forward, never back. The last tread slides under the landing
    // before the guide gets there, so near the end the rider keeps the stance it has.
    const nearS = s + (this.treadAhead ?? 0.2);
    const tread = this.treadAhead === null || nearS < ride.toS - 0.2 ? treadNear(point(nearS).at) : null;
    if (tread) {
      const from = point(ride.fromS).at, along = point(ride.toS).at.sub(from).normalize();
      this.treadAhead = tread.clone().sub(from).dot(along) - (s - ride.fromS);
      const line = point(s + this.treadAhead);
      this.offLine.copy(tread).sub(line.at);
      this.offLine.x -= line.tx * PAWS_AHEAD_M;
      this.offLine.z -= line.tz * PAWS_AHEAD_M;
    }
    if (this.treadAhead === null) return null;
    const settled = THREE.MathUtils.smoothstep(s - ride.fromS, 0, SETTLE.boardM);
    const aheadM = this.treadAhead * settled;
    const position = point(s + aheadM).at
      .addScaledVector(this.offLine, settled * THREE.MathUtils.smoothstep(ride.toS - s - aheadM, 0, SETTLE.leaveM));
    return { position, aheadM, descending: point(ride.toS).at.y < point(ride.fromS).at.y };
  }
}
