// Ambient people on the shop side of the pavement outside Ikebukuro Exit 35 (2026-12-21 JST). Illustrative, look only:
// records for buildCrowd's `dressing`, with no route, collider or geometry of their own.
import type { Vector3 } from "three";

/**
 * Plan frame from the stair top, renderer (154, -18.5): `o` outbound (.792, .611), `l` lateral (.611, -.792), metres.
 * Two concentric oblong tracks share this centre and straight, so they stay 1 m apart whatever the time: outbound on
 * the window side, back on the road side, inside o 9.5...43.5 and l 3.6...7.7. The walk strip ends at l 2.8 there.
 */
const CENTRE_O = 26.5, CENTRE_L = 5.65, STRAIGHT = 29.9;
/** Seconds to reach walking pace or stop, and to turn to or from a window; the turn (radians) towards it. */
const RAMP_S = 1.4, TURN_S = 1.4, WINDOW_TURN = 0.95;

const OUTER_S = 76, INNER_S = 55;
/**
 * Turn radius, lap time, share of a lap ahead of the first, window stop (m along the window straight, seconds), coat.
 * Everyone on a track has the same lap time, and a stop is made up by a brisker walk, so paces differ but the gaps
 * between people only ever close by the length of a stop.
 */
const WALKERS: ReadonlyArray<readonly [radius: number, lapS: number, share: number, stopM: number, holdS: number, coat: number]> = [
  [1.95, OUTER_S, 0, 5, 9, 0x6d839e],
  [1.88, OUTER_S, 0.23, 0, 0, 0xcdab83],
  [1.98, OUTER_S, 0.5, 26, 6.5, 0xa4565b],
  [1.91, OUTER_S, 0.76, 14.5, 8, 0x508887],
  [0.85, INNER_S, 0.1, 0, 0, 0x668456],
  [0.8, INNER_S, 0.42, 0, 0, 0x8f719a],
  [0.89, INNER_S, 0.77, 0, 0, 0xd1a54f],
];
/** People standing at the windows: o, l, turn from outbound towards the window (radians), coat. */
const VIEWERS: ReadonlyArray<readonly [o: number, l: number, turn: number, coat: number]> = [
  [20.3, 8.72, 1.3, 0x557da7],
  [21.2, 8.7, 1.95, 0xad7892],
  [33.6, 8.74, 1.62, 0x599994],
];

const worldX = (o: number, l: number) => 154 + 0.792 * o + 0.611 * l;
const worldZ = (o: number, l: number) => -18.5 + 0.611 * o - 0.792 * l;
const ease = (t: number) => { const c = Math.min(1, Math.max(0, t)); return c * c * (3 - 2 * c); };

// Beyond the first block, two pairs of long loops follow the bend. People
// turn on the paving, outside the guided line, clear of the lamp and shop rows.
export function sun60Walkers(grade: number, eye: Vector3) {
  const coats = [0x283d55, 0x904948, 0xd9c9aa, 0x59605f, 0x4a746e, 0xb88a60, 0x52516a, 0xa7b4b7];
  const stretches = [[290, 346, 351, -11, -7/24, 9], [357, 465, 470, -53, -42/119, 17]] as const;
  return stretches.flatMap(([start, end, x, z, slope, count], i) => [-1, 1].flatMap(side => {
    const c = 1 / Math.hypot(1, slope), s = slope * c;
    const radius = 1.23, straight = (end - start) / c, half = straight + Math.PI * radius;
    const speed = 1.19 + .09 * side + .05 * i;
    return Array.from({ length: count }, (_, k) => {
      // Uneven spacing, including a few pairs. A common speed on each loop
      // keeps their separation constant through every turn.
      const offset = (k + (k % 5 === 2 ? -.83 : k % 5 === 1 ? .05 : .12 * Math.sin(7 * k)) + .31 * side + .48) * (2 * half / count);
      return { coat: coats[(k * 3 + i + 3 * side + coats.length) % coats.length]!, speed, contactY: grade,
        sample(t: number, p: Vector3, dir: Vector3) {
          const phase = (offset + t * speed) % (2 * half), sign = phase < half ? 1 : -1;
          const d = phase % half, angle = Math.max(0, d - straight) / radius;
          const u = ((start + end) / 2 - x) / c + sign * (Math.min(straight, d) - straight / 2 + radius * Math.sin(angle));
          const v = side * (3.4 + sign * radius * Math.cos(angle));
          p.set(x + c * u - s * v, grade, z + s * u + c * v);
          const a = Math.cos(angle) * sign, b = -side * Math.sin(angle) * sign;
          dir.set(c * a - s * b, 0, s * a + c * b);
          return p.distanceToSquared(eye) < 78 ** 2;
        } };
    });
  }));
}

// The two PLATEAU road tiers agree here. Fit the shallow grade within this strip only,
// including the slight change of slope beside the first shop. See the real-mesh ray test.
const ground = (o: number, l: number) => 31.258 - .00144 * o + .0012 * l + .00029 * Math.max(15 - o, 0);

export function greenWalkers() {
  const walkers = WALKERS.map(([radius, lapS, share, stopM, holdS, coat]) => {
    const half = STRAIGHT + Math.PI * radius, lap = 2 * half;
    const ramp = holdS > 0 ? RAMP_S : 0, leg = lapS - holdS, speed = lap / (leg - ramp);
    const shift = (share - stopM / lap) * lapS;
    // The track point at arc `s`, in the plan frame: position and unit tangent.
    let o = 0, l = 0, to = 1, tl = 0;
    const track = (s: number) => {
      const side = s < half ? 1 : -1, u = side > 0 ? s : s - half, a = Math.max(0, u - STRAIGHT) / radius;
      o = CENTRE_O + side * (Math.min(u, STRAIGHT) - STRAIGHT / 2 + radius * Math.sin(a));
      l = CENTRE_L + side * radius * Math.cos(a);
      to = side * Math.cos(a);
      tl = -side * Math.sin(a);
    };
    /** Metres walked since the window stop, `t` seconds into the lap: a hold, then one leg with eased ends. */
    const walked = (t: number) => {
      const u = t - holdS, left = leg - u;
      if (u <= 0) return 0;
      if (u < ramp) return speed * u * u / (2 * ramp);
      if (left < ramp) return lap - speed * left * left / (2 * ramp);
      return speed * (u - ramp / 2);
    };
    let floor = ground(CENTRE_O, CENTRE_L);
    return {
      coat, speed,
      // The road falls a few centimetres along the track, so the deck under the contact shadow follows the feet.
      get contactY() { return floor; },
      sample(elapsed: number, position: Vector3, direction: Vector3) {
        const time = elapsed + shift, t = time - Math.floor(time / lapS) * lapS;
        const s = (stopM + walked(t)) % lap;
        track(s);
        floor = ground(o, l);
        position.set(worldX(o, l), floor, worldZ(o, l));
        // Turn to the window only while standing, and back before setting off.
        const turn = t < holdS ? WINDOW_TURN * ease(t / TURN_S) * ease((holdS - t) / TURN_S) : 0;
        const c = Math.cos(turn), n = Math.sin(turn), ao = to * c - tl * n, al = tl * c + to * n;
        direction.set(0.792 * ao + 0.611 * al, 0, 0.611 * ao - 0.792 * al);
        return true;
      },
      // A whole number of steps per lap (under 1 % off this person's own), so every stop has both feet planted.
      steps(time: number, step: number) {
        const at = time + shift, laps = Math.floor(at / lapS);
        return (laps + walked(at - laps * lapS) / lap) * Math.round(lap / step);
      },
    };
  });
  const viewers = VIEWERS.map(([o, l, turn, coat]) => {
    const x = worldX(o, l), z = worldZ(o, l), contactY = ground(o, l);
    const c = Math.cos(turn), n = Math.sin(turn);
    return { coat, speed: 0, contactY, sample(_elapsed: number, position: Vector3, direction: Vector3) {
      position.set(x, contactY, z);
      direction.set(0.792 * c + 0.611 * n, 0, 0.611 * c - 0.792 * n);
      return true;
    } };
  });
  return [...walkers, ...viewers];
}

/** First block and crossing, in the street dressing's local frame. */
export function fivewayWalkers(grade: number, yaw: number) {
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  const coats = [0xb46149, 0x508887, 0xd1a54f, 0x557da7, 0xad7892, 0x668456,
    0x6d839e, 0xca8c57, 0x8f719a, 0x599994, 0xcdab83, 0xa4565b];
  // The final approach runs at v = -1.8 … -1.3. Leave it clear even
  // while the visitor is stopped, and turn short of the crossing loop.
  const lanes = [-6.15, -4.35, -3.25, 1.25, 3.28, 6.2];
  const pedestrians = coats.map((coat, i) => {
    const lane = i % lanes.length;
    const offset = lanes[lane]!;
    const nearHalf = i < lanes.length;
    const start = nearHalf ? -12 - lane * 0.24 : -3 + lane * 0.64;
    const length = nearHalf ? -5 - start : 24 - lane * 0.64;
    const speed = 1.05 + (i % 4) * 0.11;
    const phase = lane * 2.9 + (i % 2 === 0 ? 3 : length);
    return { coat, speed, sample(elapsed: number, position: Vector3, direction: Vector3) {
      const t = (elapsed * speed + phase) % (2 * length);
      const forward = t < length ? 1 : -1;
      const x = start + (forward === 1 ? t : 2 * length - t);
      position.set(260 + x * cos + offset * sin, grade, 16.6 - x * sin + offset * cos);
      direction.set(forward * cos, 0, -forward * sin);
      return true;
    } };
  });
  // One continuous loop on the right of the diagonal walk. Both U-turns
  // take place beyond the kerbs, not in front of an approaching walker.
  const crossing = [0x675547, 0x687e96, 0xad5652, 0x405262, 0x477973, 0xc8a176, 0x454758].map((coat, i) => {
    const speed = 1.21, radius = .67, straight = 27, half = straight + Math.PI * radius;
    const phase = [0, 5.5, 16, 19, 33, 42, 51][i]!;
    return { coat, speed, contactY: grade, sample(t: number, p: Vector3, dir: Vector3) {
      const s = (t * speed + phase) % (2 * half);
      const way = s < half ? 1 : -1, d = s < half ? s : s - half;
      const a = Math.max(0, d - straight) / radius;
      const u = -29.5 + way * (Math.min(d, straight) - straight / 2 + radius * Math.sin(a));
      const v = 1.65 + way * radius * Math.cos(a);
      p.set(260 + u * cos + v * sin, grade, 16.6 - u * sin + v * cos);
      dir.set(way * Math.cos(yaw + a), 0, -way * Math.sin(yaw + a));
      return true;
    } };
  });
  return { pedestrians, crossing };
}
