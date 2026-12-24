import * as T from "three";
import { gateAt, marketAt, shopRows, spacing, wingHeight, wing } from "./passage.ts";

const { damp, smoothstep, euclideanModulo: wrap } = T.MathUtils;
type Waypoint = [x: number, depth: number, stop?: boolean];

// Both directions share a continuous path on each side. The two straight
// sections through the readers leave the tactile strip in the middle free.
const through: Waypoint[] = [
  [spacing, 2.8],
  [spacing, gateAt - 2],
  [spacing, gateAt + 2],
  [1.25, 16],
  [1.63, 22],
  [1.12, 28],
  [1.36, 35.8],
  [2.36, 40.2],
  [3.42, 45.6],
  [4.14, 49.3],
  [3.89, marketAt - 2.28, true],
  [3.89, marketAt + 2.28, true],
  [4.06, 60.3],
  [4.96, 61.7],
  [6.03, 61.1],
  [6.21, 58.6],
  [5.48, 53.1],
  [5.74, 46.3],
  [4.8, 41.1],
  [2.81, 37.9],
  [2.69, 35.9],
  [2.61, 29.4],
  [2.79, 23.6],
  [2.48, 17],
  [2 * spacing, gateAt + 2],
  [2 * spacing, gateAt - 2],
  [2 * spacing, 2.8],
  [2.1, 1.99],
];
const windows: Waypoint[] = [
  [5.51, 15.2],
  ...shopRows.map((d): Waypoint => [5.98, d, true]),
  [5.54, 37.2],
  [4.67, 36.4],
  [4.83, 31.1],
  [4.61, 25.4],
  [4.82, 19],
  [4.59, 16.4],
];

function path(points: Waypoint[]) {
  const curve = new T.CatmullRomCurve3(
    points.map(([x, depth]) => new T.Vector3(x, 0, -depth)),
    true,
  );
  // Locate every stop on the same arc-length table used for walking. A slow
  // frame must never jump a scheduled visit or wrap the stride at a seam.
  curve.arcLengthDivisions = points.length * 40;
  const lengths = curve.getLengths();
  const visits = points.flatMap(([, , stop], i) => (stop ? [lengths[i * 40]!] : []));
  return { curve, length: curve.getLength(), visits };
}

// Two continuous counterflows pass the mural on either side of its pillars.
// The straight sections line up with the flanking Metro gates and both flights.
const link = path([
  [7.37, 60],
  [7.35, 63.4],
  [7.49, 68],
  [7.55, 74],
  [7.22, 81],
  [7.24, 88],
  [7.24, 91.5],
  [7.24, 96],
  [7.24, 104],
  [7.24, 107],
  [5.51, 109.4],
  [4.83, 111.2],
  [6.12, 112.7],
  [8.56, 112.4],
  [9.98, 110],
  [10.04, 106],
  [10.04, 96],
  [10.04, 91.5],
  [9.91, 87],
  [9.73, 82],
  [9.85, 74],
  [9.81, 68],
  [9.99, 62.3],
  [9.84, 59.7],
  [8.48, 58.6],
]);

const main = path(through),
  shop = path(windows);

// Commuters face local -Z. Project the vector from the traveller to the
// cat onto the rotated forward and left axes before turning the head.
export function catBearing(person: T.Vector3, yaw: number, cat: T.Vector3, bottom: number) {
  const toCatX = cat.x - person.x;
  const toCatZ = cat.z - (bottom + person.z);
  const sin = Math.sin(yaw),
    cos = Math.cos(yaw);
  const forward = -sin * toCatX - cos * toCatZ;
  const left = -cos * toCatX + sin * toCatZ;
  return Math.atan2(left, forward);
}

export function footTraffic(day: boolean, low: boolean) {
  const streams = [main, shop, link].flatMap((lane) =>
    [-1, 1].map((side) => {
      const browsing = lane === shop;
      const connecting = lane === link;
      const count = connecting ? (low ? 6 : 10) : browsing ? (low ? 3 : 5) : low ? 8 : 14;
      const { curve, length, visits } = lane;
      const people = Array.from({ length: count }, (_, i) => {
        const id = i + (side > 0 ? 17 : 0) + (browsing ? 33 : connecting ? 80 : 0);
        // Short pairs and longer gaps break up the procession. A faster
        // passenger brakes behind the next in line instead of overtaking them.
        const phase = (i + (i % 3 === 1 ? -0.65 : 0) + (day ? 0.12 : 0.39) + (side > 0 ? 0.51 : 0)) / count;
        const distance = phase * length;
        const start = curve.getPointAt(phase);
        const stop = connecting ? Infinity : visits[id % visits.length]!;
        return {
          id,
          position: start.clone().setX(start.x * side),
          yaw: 0,
          stride: id * 1.83,
          speed: 0,
          distance,
          offset: 0,
          interest: 0,
          wait: 0,
          stop: browsing || id % 3 !== 1 ? stop : Infinity,
          pace: (browsing ? 0.78 : day ? 1.1 : 1.24) + 0.085 * (id % 5),
        };
      });
      const ahead = new T.Vector3();
      function update(dt: number, catX: number, catZ: number, doors: boolean) {
        for (const [i, person] of people.entries()) {
          const p = person.position;
          const gap = wrap(people[(i + 1) % count]!.distance - person.distance, length);
          const left =
            person.wait > 0 ? 0 : person.stop === Infinity ? Infinity : wrap(person.stop - person.distance, length);
          const atGate = Math.abs(p.z + gateAt);
          const near = Math.abs(p.z - catZ);
          const yieldToCat =
            (1 - smoothstep(near, 0.42, 2.15)) * (1 - smoothstep(Math.abs(p.x - person.offset - catX), 0.16, 0.8));
          // Move towards the open aisle, never into a gate, window or pier.
          const inner = Math.abs(p.x - person.offset) < (browsing ? 5.35 : -p.z > 40 ? 4.95 : 2.12);
          const shift = browsing ? (inner ? -0.3 : -0.55) : -p.z > 40 ? 0.5 : inner ? -0.58 : 0.2;
          const room = connecting ? 0 : smoothstep(atGate, 1.5, 3.4) * smoothstep(-p.z, 3.5, 5.5);
          person.offset = damp(person.offset, side * shift * room * yieldToCat, 6, dt);
          const onStairs = connecting && -p.z > wing.start && -p.z < wing.end;
          const hurry = onStairs ? 0.76 : doors && !browsing && -p.z < 24 && !inner ? 1.16 : 1;
          const limit =
            person.pace *
            hurry *
            (1 - 0.72 * yieldToCat) *
            smoothstep(gap, 0.94, 2.26) *
            (0.33 + 0.67 * smoothstep(left, 0, 1.05));
          person.speed = damp(person.speed, person.wait > 0 ? 0 : limit, 5, dt);
          const travel = Math.min(person.speed * dt, Math.max(0, gap - 0.88), left);
          if (person.wait > 0) {
            person.wait = Math.max(0, person.wait - dt);
            if (!person.wait) person.stop = visits[(visits.indexOf(person.stop) + 1) % visits.length]!;
          } else if (travel === left) {
            person.wait = (browsing ? 2.7 : 3.9) + (person.id % 4) * 0.56;
            person.speed = 0;
          }
          person.distance = wrap(person.distance + travel, length);
          person.stride += (travel * Math.PI) / (browsing ? 0.52 : 0.64);
          curve.getPointAt(person.distance / length, p);
          curve.getPointAt(wrap(person.distance + 0.17, length) / length, ahead);
          const heading = Math.atan2(side * (p.x - ahead.x), p.z - ahead.z);
          // On the window route the cat can follow someone around a tight
          // bend. Limit the damped sidestep at the new position, keeping
          // shoulders and bags outside the 4.09 m outer face of the piers.
          if (browsing) person.offset = side * Math.max(person.offset * side, 4.48 - p.x);
          p.x = p.x * side + person.offset;
          if (connecting) p.y = wingHeight(p.x, -p.z);
          person.interest = damp(person.interest, person.wait > 0.28 ? 1 : 0, 4.5, dt);
          const face = (side * (browsing ? -1 : 1) * Math.PI) / 2;
          const delta = heading + person.interest * (face - heading) - person.yaw;
          person.yaw += Math.atan2(Math.sin(delta), Math.cos(delta)) * (dt ? 1 - Math.exp(-dt * 9) : 1);
        }
      }
      update(0, 0, 0, false);
      return { people, update };
    }),
  );
  return {
    people: streams.flatMap((s) => s.people),
    update(dt: number, catX: number, catZ: number, doors: boolean) {
      for (const stream of streams) stream.update(dt, catX, catZ, doors);
    },
  };
}
