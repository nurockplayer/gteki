// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/** In a running Explorer QA tab. Uses the actual free-walk controller at 60 Hz.
 * Only the start of a journey or independent obstacle probe may place the body. */
export function replayWalk(game, route, blocked) {
  const e = game.scanProbe().explorer;
  const original = e.input.move;
  const place = ({ x, y, z }) => {
    if (!e.walkFrom({ x, y: -z, z: y }) || Math.abs(e.pos.y - y) > 0.25 || Math.hypot(e.pos.x - x, e.pos.z - z) > 0.1)
      throw Error("No clear start at " + [x, y, z]);
  };
  function toward({ x, y, z }) {
    let still = 0;
    for (let frame = 0; frame < 2400; frame++) {
      const p = e.pos.clone();
      if (Math.hypot(p.x - x, p.z - z) < 0.04) return Math.abs(p.y - y) < 0.25 ? "arrived" : "wrong level";
      e.yaw = Math.atan2(p.x - x, p.z - z);
      e.stepWalk(1 / 60);
      if (e.pos.distanceTo(p) > 0.35 || e.groundAt(e.pos.x, e.pos.y + 0.35, e.pos.z, 0.8) === null) return "lost ground";
      still = Math.hypot(e.pos.x - p.x, e.pos.z - p.z) < 0.0001 ? still + 1 : 0;
      if (still > 12) return "stopped";
    }
    return "timed out";
  }
  const trip = path => {
    place(path[0]);
    for (const point of path.slice(1)) {
      const status = toward(point);
      if (status !== "arrived") return { status, target: point.id, at: e.pos.toArray() };
    }
    return { status: "arrived", count: path.length, at: e.pos.toArray() };
  };
  try {
    e.input.move = () => ({ x: 0, y: 1, run: false });
    const trips = [trip(route), trip([...route].reverse())];
    const probes = blocked.map(({ from: [x, y, z], to: [a, b, c] }) => {
      place({ x, y, z });
      const status = toward({ x: a, y: b, z: c });
      return { status, at: e.pos.toArray(), remaining: Math.hypot(a - e.pos.x, c - e.pos.z) };
    });
    return { quality: game.quality(), trips, probes,
      ok: trips.every(t => t.status === "arrived") && probes.length > 0 && probes.every(p => p.status === "stopped" && p.remaining > 0.15) };
  } finally {
    e.input.move = original;
    place(route[0]);
  }
}
