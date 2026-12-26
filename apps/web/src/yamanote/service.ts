import { MathUtils } from "three";
import type { HubPlace } from "../../../../stations/shared/yamanote/kit.ts";
import { town, wing } from "./passage.ts";
import { lines, type LineId, type MetroLine } from "./network.ts";

export const platformX = (wing.outer + 0.32) / 2;
export const queueDepth = wing.limit - 2.1;
export const cabinDepth = wing.limit + 1.86;

export type { MetroLine, MetroStop, LineId } from "./network.ts";
// Each game's own line, from its JR hub. The whole network is in network.ts.
export const metroLines: Record<HubPlace, MetroLine> = { ikebukuro: lines.Y, shinjuku: lines.E };

// The two cabs stop short of the stripes on opposing lanes. Hold the
// pedestrian phase until even a player who stopped on the road is clear.
export function crosswalk() {
  let time = 0;
  return {
    get green() {
      return time < 6;
    },
    get wait() {
      return this.green ? 0 : Math.ceil(16 - time);
    },
    get cab() {
      const u = Math.max(0, time - 6);
      const travel = u < 2 ? 1.9 * u ** 2 : u < 8 ? 7.6 * (u - 1) : 60.8 - 1.9 * (10 - u) ** 2;
      return (travel > 37.2 ? travel - 60.8 : travel) - 6.8;
    },
    blocked(depth: number) {
      return !this.green && depth > wing.limit - 0.08 && depth < town.curb + 0.08;
    },
    advance(dt: number, depth: number) {
      if (this.green && depth > wing.limit - 0.1 && depth < town.curb + 0.1) time = Math.min(5.99, time + dt);
      else time = (time + dt) % 16;
    },
  };
}

const { smoothstep } = MathUtils;
// Ride timeline in seconds from boarding: doors shut, then each leg runs for
// `duration` and, except the last, halts with the doors open for `halt`.
const shut = 2.48,
  depart = 3.6,
  duration = 11,
  halt = 6.4,
  span = duration + halt,
  alight = 1.45,
  clear = 3.95;
const cycle = 20,
  dwell = 7;

export type MetroPhase = "platform" | "waiting" | "boarding" | "running" | "stopped" | "arrived" | "alighting";

// A platform train moves relative to the platform. Once the player is
// aboard, the carriage becomes the frame of reference. Move the platforms
// and tunnel instead, so feet, camera and passengers share a stable floor.
// Stops are indexed in the active line's order. Index 0 of the home line is
// the JR hub; every other platform, including index 0 of another line, is away.
export class MetroService {
  /** The stop the cat is at; while riding, the stop it boarded at. */
  at = 0;
  /** Where the requested or current ride ends. Equals `at` when idle. */
  target = 0;
  phase: MetroPhase = "platform";
  private clock = 0;
  private elapsed = 0;
  private legs = 0;
  private arrival = 0;
  private dir = 1;
  private facing = 1;
  // The idle service turns only while a train stands at the platform.
  private heading = 1;
  constructor(
    public line: MetroLine = lines.Y,
    readonly home: LineId = line.id,
  ) {}
  get count() {
    return this.line.stops.length;
  }
  get last() {
    return this.count - 1;
  }
  get away() {
    return this.line.id !== this.home || this.at !== 0;
  }
  /** The platform the cat stands on, as a network node. */
  get node() {
    return { line: this.line.id, index: this.at };
  }
  // Change platform: on foot, so only with no ride requested or running.
  // The next train comes in on the new line's own schedule.
  switchTo(line: LineId, at: number) {
    if (this.riding || this.waiting || !lines[line].stops[at]) return false;
    this.line = lines[line];
    this.at = this.target = at;
    this.facing = at === this.last ? -1 : 1;
    this.heading = this.bound;
    this.clock = 0;
    return true;
  }
  get riding() {
    return this.phase !== "platform" && this.phase !== "waiting";
  }
  get waiting() {
    return this.phase === "waiting";
  }
  /** Direction of a single hop: +1 toward the far terminus, -1 toward the hub. */
  get bound() {
    return this.at === 0 ? 1 : this.at === this.last ? -1 : this.facing;
  }
  get onward() {
    return this.at + this.bound;
  }
  turnAround() {
    if (this.riding || this.waiting || this.at === 0 || this.at === this.last) return false;
    this.facing = -this.bound;
    return true;
  }
  get direction() {
    return this.riding ? this.dir : this.heading;
  }
  /** The line end the train is bound for. */
  get terminus() {
    const d = this.riding ? this.dir : this.waiting ? Math.sign(this.target - this.at) : this.bound;
    return d > 0 ? this.last : 0;
  }
  private stop(k: number) {
    return this.at + this.dir * k;
  }
  private start(k: number) {
    return depart + k * span;
  }
  /** Leg of the ride in progress, from 0. */
  get leg() {
    if (!this.riding) return 0;
    return MathUtils.clamp(Math.floor((this.elapsed - depart) / span), 0, this.legs - 1);
  }
  get progress() {
    return this.riding ? MathUtils.clamp((this.elapsed - this.start(this.leg)) / duration, 0, 1) : 0;
  }
  get offset() {
    return 112 * smoothstep(this.progress, 0, 1);
  }
  /** Share of the whole ride, each leg weighted equally, for the HUD. */
  get journey() {
    return this.riding ? (this.leg + smoothstep(this.progress, 0, 1)) / this.legs : 0;
  }
  get hops() {
    return this.riding ? this.legs : Math.abs(this.target - this.at);
  }
  /** The stop beside the train: the one just left until halfway, then the next. */
  get shown() {
    return this.riding ? this.stop(this.leg + (this.progress > 0.5 ? 1 : 0)) : this.at;
  }
  /** The stop the train stands at, or last left while running. */
  get here() {
    if (!this.riding) return this.at;
    return this.phase === "boarding" || this.phase === "running" ? this.stop(this.leg) : this.stop(this.leg + 1);
  }
  /** The stop the train runs to next, or -1 when it isn't going anywhere. */
  get next() {
    if (!this.riding || this.phase === "arrived" || this.phase === "alighting") return -1;
    return this.stop(this.leg + (this.phase === "stopped" ? 2 : 1));
  }
  get speed() {
    if (!this.riding) return Math.min(1, Math.abs(this.carX) ** 0.5 / 5);
    return 4 * this.progress * (1 - this.progress);
  }
  get carX() {
    if (this.riding || this.clock < dwell) return 0;
    const t = this.clock - dwell;
    return this.heading * (t < (cycle - dwell) / 2 ? 1 : -1) * 1.26 * Math.min(t, cycle - this.clock) ** 2;
  }
  get doors() {
    if (!this.riding) return smoothstep(this.clock, 0.2, 1.15) * (1 - smoothstep(this.clock, dwell - 1.1, dwell - 0.15));
    const e = this.elapsed;
    if (e < depart) return 1 - smoothstep(e, shut, depart - 0.15);
    if (e >= this.arrival) return smoothstep(e, this.arrival + 0.15, this.arrival + 1.1);
    const a = this.start(this.leg) + duration,
      d = a + halt;
    return smoothstep(e, a + 0.15, a + 1.1) * (1 - smoothstep(e, d - 1.12, d - 0.15));
  }
  get wait() {
    return Math.ceil(this.clock > dwell - 1.1 ? cycle + 1.15 - this.clock : Math.max(0, 1.15 - this.clock));
  }
  get boarding() {
    return smoothstep(this.elapsed, 0, 2.18);
  }
  get leaving() {
    return smoothstep(this.elapsed, this.arrival + alight, this.arrival + clear);
  }
  get closing() {
    return smoothstep(this.elapsed, 1.35, shut);
  }
  // Turn to the doors on arrival. Through riders also look out at each
  // intermediate stop and turn back as the train pulls away.
  get turning() {
    const e = this.elapsed;
    let turn = smoothstep(e, this.arrival - 1.7, this.arrival + 1.36);
    for (let k = 0; k < this.legs - 1; k++) {
      const a = this.start(k) + duration,
        d = a + halt;
      turn = Math.max(turn, smoothstep(e, a - 1.7, a + 1.36) * (1 - smoothstep(e, d - 1.1, d + 0.9)));
    }
    return turn;
  }
  /** Doors fully open at an intermediate stop: the rider may get off here. */
  get canAlight() {
    return this.phase === "stopped" && this.doors === 1;
  }
  request(target: number) {
    if (this.riding || target === this.at || !Number.isInteger(target) || target < 0 || target > this.last) return false;
    this.target = target;
    this.phase = "waiting";
    return true;
  }
  cancel() {
    if (!this.waiting) return;
    this.phase = "platform";
    this.target = this.at;
  }
  // End the ride at the current stop. The arrival moves no earlier than the
  // moment that keeps the walk out starting from where the rider stands.
  alight() {
    if (!this.canAlight) return false;
    const k = this.leg;
    this.legs = k + 1;
    this.target = this.stop(k + 1);
    this.arrival = Math.max(this.start(k) + duration, this.elapsed - alight);
    this.phase = this.elapsed >= this.arrival + alight ? "alighting" : "arrived";
    return true;
  }
  advance(dt: number) {
    if (!this.riding) {
      this.clock = (this.clock + dt) % cycle;
      if (this.clock < dwell) this.heading = this.waiting ? Math.sign(this.target - this.at) : this.bound;
      if (this.waiting && this.doors === 1) {
        this.phase = "boarding";
        this.elapsed = 0;
        this.dir = Math.sign(this.target - this.at);
        this.legs = Math.abs(this.target - this.at);
        this.arrival = this.start(this.legs - 1) + duration;
      }
      return;
    }
    this.elapsed += dt;
    const e = this.elapsed;
    if (e >= this.arrival + clear) {
      this.at = this.target;
      this.facing = this.dir;
      this.phase = "platform";
      this.clock = 1.2;
    } else if (e >= this.arrival + alight) this.phase = "alighting";
    else if (e >= this.arrival) this.phase = "arrived";
    else if (e < depart) this.phase = "boarding";
    else this.phase = e - this.start(this.leg) < duration ? "running" : "stopped";
  }
}
