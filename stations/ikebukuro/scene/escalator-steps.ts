/**
 * Moving escalator steps for escalators generated from two landings: the JR islands and every department store,
 * Shinjuku's included. Each step is level; at both
 * ends the band runs flat and slides under the floor, and in between the steps climb. Desktop draws the steps as one
 * textured instanced mesh; the phone folds them into the escalator batch it already draws (`solidSteps`).
 *
 * Steps keep one plan pitch and one plan speed for the whole run, so a guide moving along the straight line between
 * the landings at ESCALATOR_MPS stays with its step from end to end.
 */
import type * as T from "three";
import { ESCALATOR_MPS, type MovingStep, type MovingSteps, type SceneContext } from "@gteki/scene-api";

export const STEP = {
  /** Plan depth of a step (m). */
  depthM: 0.4,
  /** Plan length of the flat run at each landing: one full step shows level before it climbs. */
  flatM: 0.4,
  /** The treads sit this far under the floor they slide beneath. */
  dropM: 0.012,
} as const;

/** `from` → `to` is the direction of travel. `free` runs have no known direction: they climb unless a guide rides down. */
export interface StepRun { from: T.Vector3; to: T.Vector3; free?: boolean }

export interface EscalatorSteps extends MovingSteps {
  update(elapsed: number): void;
  dispose(): void;
}

/** Height above the lower landing at plan distance `d` up a run of plan length `run`. */
export function stepHeight(d: number, run: number, rise: number): number {
  const flat = Math.min(STEP.flatM, run / 4);
  return rise * Math.max(0, Math.min(1, (d - flat) / (run - 2 * flat)));
}

/** Dark cleated tread with yellow side and back lines (v 0.5–1), cleated riser (v 0–0.5). */
function stepTexture(THREE: SceneContext["THREE"]): T.DataTexture {
  const W = 64, H = 128, data = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const tread = y >= H / 2, v = y - H / 2;
    const line = tread && (v < 3 || v >= H / 2 - 3 || x >= W - 6);
    const groove = (tread ? v : x) % 4 === 0;
    data.set(line ? [245, 176, 9, 255] : groove ? [30, 30, 32, 255] : [66, 68, 72, 255], (y * W + x) * 4);
  }
  const map = new THREE.DataTexture(data, W, H);
  map.colorSpace = THREE.SRGBColorSpace;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.anisotropy = 4;
  map.needsUpdate = true;
  return map;
}

/** One step facing uphill along +X: a level tread at y = 0 and a unit riser under its downhill edge. */
function stepGeometry(THREE: SceneContext["THREE"], width: number): T.BufferGeometry {
  const x = STEP.depthM / 2, z = width / 2, g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute([
    -x, 0, z, x, 0, z, x, 0, -z, -x, 0, -z,
    -x, -1, -z, -x, -1, z, -x, 0, z, -x, 0, -z,
  ], 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute([...Array(4).fill([0, 1, 0]), ...Array(4).fill([-1, 0, 0])].flat(), 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0.5, 1, 0.5, 1, 1, 0, 1, 0, 0, 1, 0, 1, 0.5, 0, 0.5], 2));
  g.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
  return g;
}

/** The step bands themselves; `draw` is given every step's top centre, heading and riser height whenever they move. */
function runSteps(THREE: SceneContext["THREE"], runs: readonly StepRun[], draw: (i: number, at: T.Vector3, turn: T.Quaternion, riser: number) => void, drawn: () => void) {
  const bands = runs.map(({ from, to, free }) => {
    const [low, high] = from.y <= to.y ? [from, to] : [to, from];
    const plan = new THREE.Vector3(high.x - low.x, 0, high.z - low.z), run = plan.length(), rise = high.y - low.y;
    plan.divideScalar(run);
    return {
      low: low.clone(), high: high.clone(), plan, run, rise, free: !!free, up: free ? true : from === low,
      count: Math.ceil(run / STEP.depthM - 1e-9), mps: ESCALATOR_MPS * run / Math.hypot(run, rise),
      turn: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(-plan.z, plan.x)),
      /** Plan distance of the first step from the lower landing, 0 … one step. */
      phase: 0,
    };
  });
  const at = new THREE.Vector3();
  type Band = (typeof bands)[number];
  const tread = (band: Band, d: number, out: T.Vector3) => out.copy(band.low).addScaledVector(band.plan, d)
    .setY(band.low.y + stepHeight(d, band.run, band.rise) - STEP.dropM);
  const write = () => {
    let i = 0;
    for (const band of bands) for (let k = 0; k < band.count; k++) {
      const d = band.phase + k * STEP.depthM;
      tread(band, d, at);
      // The riser reaches the step below; on the flat runs there is nothing to cover.
      draw(i++, at, band.turn, Math.max(0.01, at.y + STEP.dropM - band.low.y - stepHeight(d - STEP.depthM, band.run, band.rise)));
    }
    drawn();
  };
  let last: number | null = null, held = false;
  const steps: Omit<EscalatorSteps, "dispose"> = {
    update(elapsed: number) {
      const dt = last === null ? 0 : Math.max(0, elapsed - last);
      last = elapsed;
      if (held || dt === 0) return;
      for (const band of bands) {
        const next = (band.phase + (band.up ? 1 : -1) * band.mps * dt) % STEP.depthM;
        band.phase = next < 0 ? next + STEP.depthM : next;
      }
      write();
    },
    stepNear(near) {
      let best: MovingStep | null = null, bestD = 0.8 ** 2;
      for (const band of bands) {
        const d = near.clone().sub(band.low).dot(band.plan);
        const k = Math.max(0, Math.min(band.count - 1, Math.round((d - band.phase) / STEP.depthM)));
        const step = tread(band, band.phase + k * STEP.depthM, new THREE.Vector3()), distance = step.distanceToSquared(near);
        if (distance < bestD) { best = { top: step, velocity: band.plan.clone().multiplyScalar(band.up ? band.mps : -band.mps) }; bestD = distance; }
      }
      return best;
    },
    hold(on) { held = on; },
    ride(from, to) {
      for (const band of bands) {
        if (!band.free) continue;
        if (from.distanceTo(band.low) < 1 && to.distanceTo(band.high) < 1) band.up = true;
        else if (from.distanceTo(band.high) < 1 && to.distanceTo(band.low) < 1) band.up = false;
      }
    },
  };
  return { steps, write };
}

const stepCount = (runs: readonly StepRun[]) =>
  runs.reduce((n, { from, to }) => n + Math.ceil(Math.hypot(to.x - from.x, to.z - from.z) / STEP.depthM - 1e-9), 0);

/** The steps as one textured instanced draw. */
export function buildEscalatorSteps(THREE: SceneContext["THREE"], runs: readonly StepRun[], widthM: number): EscalatorSteps & { mesh: T.InstancedMesh } {
  const map = stepTexture(THREE), geometry = stepGeometry(THREE, widthM), material = new THREE.MeshBasicMaterial({ map });
  const mesh = new THREE.InstancedMesh(geometry, material, stepCount(runs));
  mesh.name = "escalator-steps";
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const scale = new THREE.Vector3(1, 1, 1), matrix = new THREE.Matrix4();
  const { steps, write } = runSteps(THREE, runs,
    (i, at, turn, riser) => { scale.y = riser; mesh.setMatrixAt(i, matrix.compose(at, turn, scale)); },
    () => { mesh.instanceMatrix.needsUpdate = true; });
  write();
  mesh.computeBoundingSphere();
  mesh.boundingSphere!.radius += 1;
  return { ...steps, mesh, dispose() { mesh.dispose(); geometry.dispose(); material.dispose(); map.dispose(); } };
}

const quad = (x0: number, x1: number, z0: number, z1: number) => [[x0, 0, z1], [x1, 0, z1], [x1, 0, z0], [x0, 0, z1], [x1, 0, z0], [x0, 0, z0]];

/**
 * The steps as plain vertex-coloured triangles for a batch the caller merges and draws anyway, so they cost no draw.
 * Merge `geometry` last, then `bind` the merged position attribute.
 */
export function solidSteps(THREE: SceneContext["THREE"], runs: readonly StepRun[], widthM: number): EscalatorSteps & { geometry: T.BufferGeometry; bind(position: T.BufferAttribute): void } {
  const x = STEP.depthM / 2, z = widthM / 2, line = 0.045;
  const parts: [number[][], string, number[]][] = [
    [quad(-x, x - line, -z + line, z - line), "#42444a", [0, 1, 0]],
    [quad(-x, x, -z, -z + line), "#f2c94c", [0, 1, 0]],
    [quad(-x, x, z - line, z), "#f2c94c", [0, 1, 0]],
    [quad(x - line, x, -z + line, z - line), "#f2c94c", [0, 1, 0]],
    [[[-x, -1, -z], [-x, -1, z], [-x, 0, z], [-x, -1, -z], [-x, 0, z], [-x, 0, -z]], "#2b2d31", [-1, 0, 0]],
  ];
  const step = parts.flatMap(([corners, hex, normal]) => corners.map((corner) => ({
    p: new THREE.Vector3(...(corner as [number, number, number])), c: new THREE.Color(hex).toArray(), n: new THREE.Vector3(...(normal as [number, number, number])),
  })));
  const count = stepCount(runs) * step.length, v = new THREE.Vector3();
  const geometry = new THREE.BufferGeometry(), normal = new Float32Array(count * 3);
  let position = new THREE.BufferAttribute(new Float32Array(count * 3), 3), offset = 0;
  const { steps, write } = runSteps(THREE, runs, (i, at, turn, riser) => {
    for (const [k, { p, n }] of step.entries()) {
      const at3 = i * step.length + k;
      v.copy(p).setY(p.y * riser).applyQuaternion(turn).add(at);
      position.setXYZ(offset + at3, v.x, v.y, v.z);
      if (offset === 0) v.copy(n).applyQuaternion(turn).toArray(normal, at3 * 3);
    }
  }, () => { position.needsUpdate = true; });
  write();
  geometry.setAttribute("position", position);
  geometry.setAttribute("normal", new THREE.BufferAttribute(normal, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(Array.from({ length: count / step.length }, () => step.map(({ c }) => c)).flat(2), 3));
  return {
    ...steps, geometry,
    bind(merged) {
      offset = merged.count - count;
      position = merged;
      merged.setUsage(THREE.DynamicDrawUsage);
      merged.addUpdateRange(offset * 3, count * 3);
    },
    dispose() { geometry.dispose(); },
  };
}
