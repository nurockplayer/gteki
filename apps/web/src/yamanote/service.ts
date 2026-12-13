import { MathUtils } from "three";
import { town, wing } from "./passage.ts";

export const platformX = (wing.outer + 0.32) / 2;
export const queueDepth = wing.limit - 2.1;
export const cabinDepth = wing.limit + 1.86;
export const metroStops = {
  ikebukuro: [
    { code: "Y09", ja: "池袋", en: "Ikebukuro" },
    { code: "Y10", ja: "東池袋", en: "Higashi-ikebukuro" },
  ],
  shinjuku: [
    { code: "E27", ja: "新宿", en: "Shinjuku" },
    { code: "E28", ja: "都庁前", en: "Tochomae" },
  ],
} as const;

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
const shut = 2.48,
  depart = 3.6,
  duration = 11,
  arrival = depart + duration;
const cycle = 20,
  dwell = 7;

// A platform train moves relative to the platform. Once the player is
// aboard, the carriage becomes the frame of reference. Move the platforms
// and tunnel instead, so feet, camera and passengers share a stable floor.
export class MetroService {
  away = false;
  phase: "platform" | "waiting" | "boarding" | "running" | "arrived" | "alighting" = "platform";
  private clock = 0;
  private elapsed = 0;
  get riding() {
    return this.phase !== "platform" && this.phase !== "waiting";
  }
  get waiting() {
    return this.phase === "waiting";
  }
  get direction() {
    return this.away ? -1 : 1;
  }
  get progress() {
    return this.riding ? MathUtils.clamp((this.elapsed - depart) / duration, 0, 1) : 0;
  }
  get offset() {
    return 112 * smoothstep(this.progress, 0, 1);
  }
  get speed() {
    if (!this.riding) return Math.min(1, Math.abs(this.carX) ** 0.5 / 5);
    return 4 * this.progress * (1 - this.progress);
  }
  get carX() {
    if (this.riding || this.clock < dwell) return 0;
    const t = this.clock - dwell;
    return this.direction * (t < (cycle - dwell) / 2 ? 1 : -1) * 1.26 * Math.min(t, cycle - this.clock) ** 2;
  }
  get doors() {
    if (this.riding)
      return (
        1 - smoothstep(this.elapsed, shut, depart - 0.15) + smoothstep(this.elapsed, arrival + 0.15, arrival + 1.1)
      );
    return smoothstep(this.clock, 0.2, 1.15) * (1 - smoothstep(this.clock, dwell - 1.1, dwell - 0.15));
  }
  get wait() {
    return Math.ceil(this.clock > dwell - 1.1 ? cycle + 1.15 - this.clock : Math.max(0, 1.15 - this.clock));
  }
  get boarding() {
    return smoothstep(this.elapsed, 0, 2.18);
  }
  get leaving() {
    return smoothstep(this.elapsed, arrival + 1.45, arrival + 3.95);
  }
  get closing() {
    return smoothstep(this.elapsed, 1.35, shut);
  }
  get turning() {
    return smoothstep(this.elapsed, arrival - 1.7, arrival + 1.36);
  }
  request() {
    if (!this.riding) this.phase = "waiting";
  }
  cancel() {
    if (this.waiting) this.phase = "platform";
  }
  advance(dt: number) {
    if (!this.riding) {
      this.clock = (this.clock + dt) % cycle;
      if (this.waiting && this.doors === 1) {
        this.phase = "boarding";
        this.elapsed = 0;
      }
      return;
    }
    this.elapsed += dt;
    if (this.elapsed >= arrival + 3.95) {
      this.away = !this.away;
      this.phase = "platform";
      this.clock = 1.2;
    } else if (this.elapsed >= arrival + 1.45) this.phase = "alighting";
    else if (this.elapsed >= arrival) this.phase = "arrived";
    else if (this.elapsed >= depart) this.phase = "running";
  }
}
