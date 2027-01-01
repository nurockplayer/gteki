import * as THREE from "three";
import type { CatStair } from "@gteki/scene-api";
import type { AvatarRig } from "./avatar.ts";
import { angleDelta } from "./walker.ts";

/** A jump longer than this between frames is a teleport (spawn, station switch), not walking. */
const TELEPORT_M = 2;
/** How fast the body turns toward where it is going (1/s). */
const TURN_RATE = 10;

/**
 * Body heading and ground speed from the walker's motion: the character faces where it actually goes
 * (strafing turns the body, the camera keeps its own yaw), turns smoothly, and stands still facing the
 * camera after a teleport instead of sprinting for one frame.
 */
export function avatarMotion(prev: { x: number; z: number }, cur: { x: number; z: number }, dt: number, bodyYaw: number, cameraYaw: number, turnRate = TURN_RATE): { yaw: number; speed: number } {
  const dx = cur.x - prev.x, dz = cur.z - prev.z;
  const d = Math.hypot(dx, dz);
  if (d > TELEPORT_M) return { yaw: cameraYaw, speed: 0 };
  if (dt <= 0 || d < 1e-4) return { yaw: bodyYaw, speed: 0 };
  const heading = Math.atan2(-dx, -dz);
  return { yaw: bodyYaw + angleDelta(bodyYaw, heading) * Math.min(1, dt * turnRate), speed: d / dt };
}

/** The cat's body turns slower than the human's; its head leads the turn (see setTurnLead). */
export const CAT_TURN_RATE = 5;

/** Cat body pitch: nose up on a climb (radians, positive = up), eased, level when not travelling. */
export const CAT_BODY_PITCH = { max: 0.52, settle: 0.18, minSpeed: 0.2 } as const;
export function stepCatBodyPitch(prev: number, verticalSpeed: number, horizontalSpeed: number, dt: number): number {
  if (!(dt > 0)) return prev;
  const target = horizontalSpeed > CAT_BODY_PITCH.minSpeed
    ? Math.max(-CAT_BODY_PITCH.max, Math.min(CAT_BODY_PITCH.max, Math.atan2(verticalSpeed, horizontalSpeed)))
    : 0;
  return prev + (target - prev) * (1 - Math.exp(-dt / CAT_BODY_PITCH.settle));
}

/** Least a folded foreleg stays open in the ordinary uphill walk, metres. */
const FOLD_MIN = 0.015;
function aimJoint(bone: THREE.Object3D, child: THREE.Object3D, goal: THREE.Vector3): void {
  const parent = bone.parent!;
  const from = parent.worldToLocal(child.getWorldPosition(new THREE.Vector3())).sub(bone.position).normalize();
  const to = parent.worldToLocal(goal).sub(bone.position).normalize();
  bone.quaternion.premultiply(new THREE.Quaternion().setFromUnitVectors(from, to));
}

/** Two-link IK for stair placement. Keep bone lengths and the clip’s bend plane. `turnBend` turns the bend with the leg, so
 * a knee ahead of the leg stays above it when the paw reaches far forward. */
function reachPaw(upper: THREE.Object3D, lower: THREE.Object3D, paw: THREE.Object3D, goal: THREE.Vector3, weight: number, turnBend = false, side: THREE.Vector3 | null = null): void {
  const shoulder = upper.getWorldPosition(new THREE.Vector3());
  const elbow = lower.getWorldPosition(new THREE.Vector3());
  const wrist = paw.getWorldPosition(new THREE.Vector3());
  const upperLength = shoulder.distanceTo(elbow), lowerLength = elbow.distanceTo(wrist);
  const reach = wrist.clone().lerp(goal, weight).sub(shoulder);
  if (side) {
    // A paw nearer the shoulder than the leg can fold would throw the upper joint out sideways. Move it off along the body.
    const nearest = Math.abs(upperLength - lowerLength) + FOLD_MIN, out = reach.dot(side);
    if (reach.length() < nearest) {
      reach.addScaledVector(side, -out).setLength(Math.sqrt(Math.max(0, nearest ** 2 - out ** 2))).addScaledVector(side, out);
    }
  }
  const length = Math.min(reach.length(), upperLength + lowerLength - 0.001);
  const direction = reach.normalize();
  const along = (upperLength ** 2 + length ** 2 - lowerLength ** 2) / (2 * length);
  const bend = elbow.sub(shoulder);
  if (turnBend) {
    const from = wrist.sub(shoulder).normalize();
    bend.addScaledVector(from, -bend.dot(from)).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(from, direction));
  }
  bend.addScaledVector(direction, -bend.dot(direction));
  // What is left of the bend when the paw moves on to its line points any way. Fold along the body.
  if (side) bend.addScaledVector(side, -bend.dot(side)).addScaledVector(direction, -bend.dot(direction));
  bend.normalize();
  const elbowGoal = shoulder.clone().addScaledVector(direction, along)
    .addScaledVector(bend, Math.sqrt(Math.max(0, upperLength ** 2 - along ** 2)));
  aimJoint(upper, lower, elbowGoal);
  aimJoint(lower, paw, shoulder.addScaledVector(direction, length));
}

const swivelFrom = new THREE.Vector3(), swivelAxis = new THREE.Vector3();
const swivelTurn = new THREE.Quaternion(), swivelParent = new THREE.Quaternion();
/** Swing the knee or elbow about the line from hip or shoulder to paw. The paw stays where it is. */
function swivelLeg({ shoulder, paw, orientation }: ReturnType<typeof stairLegs>[number], angle: number): void {
  shoulder.getWorldPosition(swivelFrom);
  swivelTurn.setFromAxisAngle(paw.getWorldPosition(swivelAxis).sub(swivelFrom).normalize(), angle);
  shoulder.parent!.getWorldQuaternion(swivelParent);
  shoulder.quaternion.premultiply(swivelParent).premultiply(swivelTurn).premultiply(swivelParent.invert());
  paw.quaternion.copy(paw.parent!.getWorldQuaternion(worldRotation).invert()).multiply(orientation);
}

const bendAxis = new THREE.Vector3(), bendNow = new THREE.Vector3(), bendLast = new THREE.Vector3();
/** How far to swing an elbow about the line from shoulder to paw to bring it back to `last`, its last drawn offset from the shoulder. */
function swingBack({ shoulder, elbow, paw }: ReturnType<typeof stairLegs>[number], last: THREE.Vector3): number {
  shoulder.getWorldPosition(swivelFrom);
  paw.getWorldPosition(bendAxis).sub(swivelFrom).normalize();
  elbow.getWorldPosition(bendNow).sub(swivelFrom).projectOnPlane(bendAxis);
  bendLast.copy(last).projectOnPlane(bendAxis);
  return Math.atan2(swivelAxis.crossVectors(bendNow, bendLast).dot(bendAxis), bendNow.dot(bendLast));
}

const elbowTurn = new THREE.Quaternion(), elbowShoulder = new THREE.Vector3(), elbowPoint = new THREE.Vector3(), boundAxis = new THREE.Vector3();
const tiltAxis = new THREE.Vector3(), tiltGoal = new THREE.Vector3(), tiltTurn = new THREE.Quaternion(), tiltParent = new THREE.Quaternion();
/** Turn a shoulder a little about a level axis that brings its upper joint in from the side, then put the paw back on its tread. */
function tiltShoulder(leg: ReturnType<typeof stairLegs>[number], side: THREE.Vector3, step: number): void {
  const { shoulder, elbow, paw } = leg;
  shoulder.getWorldPosition(swivelFrom);
  elbow.getWorldPosition(tiltAxis).sub(swivelFrom);
  paw.getWorldPosition(tiltGoal);
  const lateral = tiltAxis.dot(side);
  tiltAxis.cross(side);
  if (tiltAxis.lengthSq() < 1e-12) return;
  tiltTurn.setFromAxisAngle(tiltAxis.normalize(), lateral >= 0 ? -step : step);
  shoulder.parent!.getWorldQuaternion(tiltParent);
  shoulder.quaternion.premultiply(tiltParent).premultiply(tiltTurn).premultiply(tiltParent.invert());
  shoulder.updateMatrixWorld(true);
  reachPaw(shoulder, elbow, paw, tiltGoal, 1, false, side);
  paw.quaternion.copy(paw.parent!.getWorldQuaternion(worldRotation).invert()).multiply(leg.orientation);
}
/** How far an elbow stands out sideways from its shoulder along `side`. */
function elbowSide(shoulder: THREE.Object3D, elbow: THREE.Object3D, side: THREE.Vector3): number {
  shoulder.getWorldPosition(elbowShoulder);
  elbow.getWorldPosition(elbowPoint);
  return Math.abs(elbowPoint.sub(elbowShoulder).dot(side));
}

function stairLegs(root: THREE.Object3D) {
  return ["forepaw_L", "forepaw_R", "hindpaw_L", "hindpaw_R"].map(name => {
    const paw = root.getObjectByName(name)!;
    // The wrist and ankle retain their animated angle. Bend the shoulder/hip and elbow/knee.
    const elbow = paw.parent!.parent!, shoulder = elbow.parent!;
    return { paw, elbow, shoulder, front: name.startsWith("fore"), target: new THREE.Vector3(), orientation: new THREE.Quaternion(),
      /** How far the paw is drawn up out of its stride this frame of the ordinary climb, metres. */
      tuck: 0,
      saved: [shoulder, elbow, paw].map(bone => ({ bone, rotation: new THREE.Quaternion() })),
      lifted: [shoulder, elbow, paw].map(() => new THREE.Quaternion()) };
  });
}
const supports = new WeakMap<THREE.Object3D, { legs: ReturnType<typeof stairLegs>; fitted: boolean }>();
const worldRotation = new THREE.Quaternion();

/** An idle mixer can omit an unchanged track. Undo IK even on the first frame off the stairs. */
function restoreTreadPose(root: THREE.Object3D) {
  const state = supports.get(root);
  if (!state?.fitted) return;
  for (const leg of state.legs) for (const { bone, rotation } of leg.saved) bone.quaternion.copy(rotation);
  root.position.z = 0;
  state.fitted = false;
}

/** Longer than the rig's 0.4 s stop clip and shorter than its 4 s wait before sitting. */
const STAIR_STOP_SECONDS = 0.5;
/** Seconds to ease a cat standing across the slope off the lip, then down onto one tread. */
const SIDE_REST_SECONDS = 0.6;
/** Seconds to let go of the last drawn pose once the paws have turned out of a sideways rest. */
const HAND_BACK_SECONDS = 0.2;
/** How fast a knee or elbow swings aside from a lip (rad/s), and how far (rad). */
const SWIVEL = { rate: 10, max: Math.PI / 3 };
/** How far a leg still caught on a lip draws up its paw at a time, and at most in the ordinary climb, metres. */
const TUCK = { step: 0.02, max: 0.06 };
/** Furthest a front elbow may stand out sideways from its shoulder in the ordinary uphill walk, metres. */
const ELBOW_SIDE_MAX = 0.025;
/** Distance between the two hind-foot transfers as the body passes a riser, metres. */
const HIND_STAGGER = 0.045;
/** Half width and half length of the cat below the height of a riser, metres. */
const LOW_BODY = { width: 0.065, length: 0.14 };
interface StairStop {
  stopped: number; at: THREE.Vector3;
  /** Last supported height on the ordinary uphill walk, in world space. */
  supportedY?: number; dt: number;
  /** Progress of a sideways rest in seconds. It rises while `settling` and runs out after. */
  rest: number; settling: boolean;
  /** Left that rest up or down the flight. The paws take the treads until the cat faces the slope or is back at rest. */
  stepping: boolean;
  /** Seconds since `stepping` ended uphill or downhill. Infinite once the ordinary walk has the legs again. */
  turned: number;
  /** Swing of each knee and elbow out of its stride, radians, and how much it may change this frame. */
  swivels: number[]; swivel: number;
  /** Shoulder to elbow at the last support solve in the ordinary climb, else zero. While `held` it turns at the swivel rate only. */
  elbows: THREE.Vector3[]; held: boolean[];
  /** Previous foreleg pitches in the plane of travel on a descent, in radians. */
  descent?: number[];
  /** A paw is drawn up out of its stride this frame. */
  tucked: boolean;
  /** Seconds into going back to a sideways rest, and the slide it started from. */
  back: number; from: THREE.Vector3;
  /** Share of the way from the last drawn pose to this frame's while stepping and handing back. */
  follow: number;
  /** World slide of the drawn cat at rest, and its height over the player before it settled. */
  slide: THREE.Vector3; y: number;
  /** Last drawn slide, height over the player and tilt. */
  drawn: THREE.Vector3; drawnY: number; tilt: THREE.Euler;
}
const stairStops = new WeakMap<THREE.Object3D, StairStop>();

/**
 * One ordinary rig frame around `fitCatToTreads`: call it every frame in place of `rig.update`, with a null
 * stair off the flight. It first undoes the last fit. The automatic sit folds all four paws onto one plane, so
 * a cat stopped on a slope stands instead, unless the player or an interaction has `posed` it.
 */
export function updateCatRig(rig: AvatarRig, dt: number, speed: number, stair: CatStair | null, position: THREE.Vector3, yaw: number, posed = false): void {
  const { root } = rig;
  restoreTreadPose(root);
  // The flight's own landings are level: the cat may sit there.
  const grade = stair?.grade(position.x, position.z, yaw) ?? 0, side = stair?.grade(position.x, position.z, yaw - Math.PI / 2) ?? 0;
  let stand = false;
  if (grade || side) {
    let stop = stairStops.get(root);
    if (!stop) {
      stop = { stopped: Infinity, dt, at: new THREE.Vector3(Infinity), rest: 0, settling: false, stepping: false, turned: Infinity, swivels: [0, 0, 0, 0], swivel: 0, elbows: [new THREE.Vector3(), new THREE.Vector3()], held: [false, false], tucked: false, back: 0,
        from: new THREE.Vector3(), follow: 1, slide: new THREE.Vector3(), y: 0, drawn: new THREE.Vector3(), drawnY: 0, tilt: new THREE.Euler() };
      stairStops.set(root, stop);
    }
    stop.stopped = speed > 0.05 ? 0 : stop.stopped + dt;
    const still = speed <= 0.05 && stop.at.equals(position), sideways = Math.abs(grade) <= Math.abs(side);
    stop.settling = still && sideways && !stop.stepping && (stop.settling || stop.rest === 0);
    stop.stepping ||= !stop.settling && stop.rest > 0 && stop.at.y !== position.y;
    if (stop.stepping && still && sideways) {
      if (!stop.back) stop.from.copy(stop.drawn);
      stop.back += dt;
      if (stop.back >= SIDE_REST_SECONDS / 2) {
        stop.stepping = false;
        stop.settling = true;
        stop.back = 0;
        stop.rest = SIDE_REST_SECONDS;
      }
    } else {
      if (stop.back) {
        // Off again before it got there: ease out the slide it had reached.
        stop.slide.copy(stop.drawn);
        stop.rest = SIDE_REST_SECONDS / 2;
        stop.back = 0;
      }
      stop.rest = THREE.MathUtils.clamp(stop.rest + (stop.settling ? dt : -4 * dt), 0, SIDE_REST_SECONDS);
      stop.turned += dt;
      if (stop.stepping && !stop.rest && !sideways) {
        stop.stepping = false;
        stop.turned = 0;
      }
    }
    if (stop.settling) {
      stop.turned = Infinity;
      stop.swivels.fill(0);
    }
    stop.dt = dt;
    stop.swivel = SWIVEL.rate * dt;
    // A resting body belongs to its tread, not to the player: take up the player's rise only as the rest runs out.
    if (stop.stepping) stop.drawnY -= (position.y - stop.at.y) * THREE.MathUtils.smoothstep(stop.rest, 0, SIDE_REST_SECONDS / 2);
    // Let go of the drawn pose ever faster after the turn, not all at once.
    const held = stop.stepping ? 1 : Math.max(0, 1 - stop.turned / HAND_BACK_SECONDS);
    stop.follow = held ? 1 - Math.exp(-21 * dt / held) : 1;
    stop.at.copy(position);
    stand = !posed && stop.stopped >= STAIR_STOP_SECONDS;
  } else if (stairStops.delete(root)) root.position.x = root.position.z = 0;
  // A sniff at its first instant is the rig's plain standing pose. Hold it for this update only.
  if (stand) rig.setCatPose?.("sniff", 0);
  rig.update(dt, speed);
  if (stand) rig.setCatPose?.(null, 0);
}

/** How far up the slope (negative: down) the low body must move to stand on the tread under `position`. */
function treadSlide(stair: CatStair, { x, z }: THREE.Vector3, upX: number, upZ: number, half: number): number {
  const tread = stair.height(x, z);
  const clear = (sign: number) => {
    let d = 0;
    // Half a riser tells the next tread from the lip strip.
    while (d < half && Math.abs(stair.height(x + upX * sign * (d + 0.004), z + upZ * sign * (d + 0.004)) - tread) < 0.08) d += 0.004;
    return Math.min(d, half);
  };
  const above = clear(1), below = clear(-1);
  return above < half && below < half ? (above - below) / 2 : above - below;
}
const point = new THREE.Vector3();
const drawnAt = new THREE.Vector3();
const bind = new THREE.Vector3(), part = new THREE.Vector3();
function skinSamples(skin: THREE.SkinnedMesh) {
  const bones = skin.skeleton.bones;
  const paws = ["forepaw_L", "forepaw_R", "hindpaw_L", "hindpaw_R"];
  const owner = bones.map(b => paws.indexOf(b.name));
  const index = skin.geometry.getAttribute("skinIndex"), weight = skin.geometry.getAttribute("skinWeight");
  const foot = new Int8Array(index.count);
  /** The leg that moves a vertex above its paw most, or -1. The skin between the hips follows both legs. */
  const limb = new Int8Array(index.count);
  for (let i = 0; i < index.count; i++) {
    let main = 0;
    for (let j = 1; j < 4; j++) if (weight.getComponent(i, j) > weight.getComponent(i, main)) main = j;
    foot[i] = owner[index.getComponent(i, main)]!;
    const { name } = bones[index.getComponent(i, main)]!;
    limb[i] = /^(fore|hind)leg/.test(name) ? paws.indexOf(name.replace(/leg_.*(?=_[LR]$)/, "paw")) : -1;
  }
  // Each leg from the hip or shoulder down, and every vertex it moves.
  const legs = paws.map(name => {
    const chain: number[] = [];
    for (let bone: THREE.Object3D = bones.find(b => b.name === name)!; chain.length < 4; bone = bone.parent!) chain.push(bones.indexOf(bone as THREE.Bone));
    const vertices: number[] = [];
    for (let i = 0; i < index.count; i++) {
      if ([0, 1, 2, 3].some(j => weight.getComponent(i, j) && chain.includes(index.getComponent(i, j)))) vertices.push(i);
    }
    return { chain, vertices };
  });
  return { matrices: bones.map(() => new THREE.Matrix4()), foot, limb, legs,
    contacts: paws.map(() => ({ point: new THREE.Vector3(), gap: Infinity })) };
}
const samples = new WeakMap<THREE.SkinnedMesh, ReturnType<typeof skinSamples>>();

/** World position of a drawn vertex, in `point`. */
function skinPoint(skin: THREE.SkinnedMesh, matrices: THREE.Matrix4[], i: number): THREE.Vector3 {
  const index = skin.geometry.getAttribute("skinIndex"), weight = skin.geometry.getAttribute("skinWeight");
  THREE.Mesh.prototype.getVertexPosition.call(skin, i, bind).applyMatrix4(skin.bindMatrix);
  point.set(0, 0, 0);
  for (let j = 0; j < 4; j++) {
    const w = weight.getComponent(i, j);
    if (w) point.addScaledVector(part.copy(bind).applyMatrix4(matrices[index.getComponent(i, j)]!), w);
  }
  return point;
}

/**
 * Swing the knee or elbow of a leg that meets a step higher than `support`, the depth of the trunk and paws, to
 * the side that clears it, and back into the stride once that is clear. A leg still caught draws up its paw: once in the
 * turn out of a sideways rest, as long as that helps in the ordinary climb. Coming on to a flight (`entering`) the body
 * is still low, and a forepaw going over the lip turns its elbow down into the step: carry the elbow over where it was,
 * then ease it back. Returns whether a leg moved.
 */
function swingLegs(legs: ReturnType<typeof stairLegs>, skin: THREE.SkinnedMesh, stair: CatStair, stop: StairStop, support: number, entering: boolean, side: THREE.Vector3 | null): boolean {
  const { matrices, limb, legs: skins } = samples.get(skin)!;
  const { bones, boneInverses } = skin.skeleton;
  // A cat standing on the climb keeps its paws down.
  const highest = stop.stepping || stop.turned < Infinity ? TUCK.step : stop.stopped ? 0 : TUCK.max;
  let moved = false;
  stop.tucked = false;
  for (const [k, leg] of legs.entries()) {
    const { chain, vertices } = skins[k]!;
    const depth = () => {
      leg.shoulder.updateMatrixWorld(true);
      for (const i of chain) matrices[i]!.multiplyMatrices(bones[i]!.matrixWorld, boneInverses[i]!);
      let deep = 0;
      for (const i of vertices) if (limb[i] === k) {
        skinPoint(skin, matrices, i);
        deep = Math.max(deep, stair.height(point.x, point.z) - point.y);
      }
      return deep;
    };
    const from = stop.swivels[k]!;
    leg.tuck = 0;
    const carriedRaw = leg.front && stop.elbows[k]!.lengthSq() && (entering || stop.held[k]) ? from + swingBack(leg, stop.elbows[k]!) : null;
    const carried = carriedRaw === null || !side || !leg.front ? carriedRaw : Math.atan2(Math.sin(carriedRaw), Math.cos(carriedRaw));
    let at = from, best = from, deep = depth();
    const swing = (angle: number) => {
      swivelLeg(leg, angle - at);
      at = angle;
      return depth();
    };
    // Ordinary uphill forelegs: keep the bend inside the sideways bound, with the paw tuck as the last resort.
    if (side && leg.front) {
      const limit = ELBOW_SIDE_MAX + 1e-4, clear = support + 0.002, step = stop.swivel;
      const offFrom = elbowSide(leg.shoulder, leg.elbow, side);
      const test = (angle: number) => ({ angle, d: swing(angle), off: elbowSide(leg.shoulder, leg.elbow, side) });
      // Keep the original bend whenever it clears the lip within the bound.
      const zero = test(0);
      if (zero.off <= limit && zero.d <= clear) {
        best = 0;
        stop.held[k] = false;
      } else {
        const candidates: { angle: number; d: number; off: number }[] = [], seen: number[] = [];
        const tryAngle = (angle: number | null, capped: boolean) => {
          if (angle === null || (capped && Math.abs(angle) > SWIVEL.max)) return;
          if (seen.some(a => Math.abs(a - angle) < 1e-6)) return;
          seen.push(angle);
          candidates.push(test(angle));
        };
        tryAngle(carried, false);
        tryAngle(from + step, true);
        tryAngle(from - step, true);
        if (stop.held[k] && carried !== null) tryAngle(Math.sign(carried) * Math.max(0, Math.abs(carried) - step), false);
        const valid = candidates.filter(c => c.off <= limit);
        const clearing = valid.filter(c => c.d <= clear);
        const nearest = (list: typeof valid) => list.reduce((a, b) => Math.abs(b.angle) < Math.abs(a.angle) - 1e-9 ? b : a);
        if (clearing.length) {
          const pick = nearest(clearing);
          best = pick.angle;
          stop.held[k] = pick.angle !== 0 && pick.angle === carried;
        } else if (valid.length) {
          const lowest = Math.min(...valid.map(c => c.d));
          if (lowest < deep - 0.001 || offFrom > limit) {
            const pick = nearest(valid.filter(c => c.d <= lowest + 1e-9));
            best = pick.angle;
            stop.held[k] = pick.angle !== 0 && pick.angle === carried;
          }
        } else if (offFrom > limit && candidates.length) {
          const least = candidates.reduce((a, b) => b.off < a.off - 1e-9 || (Math.abs(b.off - a.off) <= 1e-9 && Math.abs(b.angle) < Math.abs(a.angle)) ? b : a);
          if (least.off < offFrom) {
            best = least.angle;
            stop.held[k] = false;
          }
        }
      }
      // Measure the pose that stays, so the next leg does not meet this one's last trial.
      if (at !== best) deep = swing(best);
      stop.swivels[k] = best;
      moved ||= best !== from;
      let off = elbowSide(leg.shoulder, leg.elbow, side);
      // Draw the paw up when that helps.
      if (deep > clear || off > limit) {
        const { shoulder, elbow, paw, orientation, saved, lifted } = leg;
        const goal = paw.getWorldPosition(new THREE.Vector3());
        for (let up = TUCK.step; up <= highest && (deep > clear || off > limit); up += TUCK.step) {
          for (const [j, { bone }] of saved.entries()) lifted[j]!.copy(bone.quaternion);
          goal.y += TUCK.step;
          reachPaw(shoulder, elbow, paw, goal, 1, false, side);
          paw.quaternion.copy(paw.parent!.getWorldQuaternion(worldRotation).invert()).multiply(orientation);
          const d = depth(), o = elbowSide(shoulder, elbow, side);
          if (!((o <= limit && d < deep - 0.001) || (d <= clear && o < off - 1e-7) || (off > limit && o < off - 1e-7 && d <= deep))) {
            for (const [j, { bone }] of saved.entries()) bone.quaternion.copy(lifted[j]!);
            depth();
            break;
          }
          deep = d;
          off = o;
          if (highest === TUCK.max) leg.tuck = up;
          moved = stop.tucked = true;
        }
      }
      // When the shoulder joint lies on the line to its paw a swivel cannot turn it aside; tilt it a little instead.
      if (off > limit) {
        const { saved, lifted } = leg;
        for (const [j, { bone }] of saved.entries()) lifted[j]!.copy(bone.quaternion);
        for (let n = 0; n < 150 && off > limit; n++) {
          tiltShoulder(leg, side, 0.15);
          const d = depth(), o = elbowSide(leg.shoulder, leg.elbow, side);
          if (o < off - 1e-7 && d <= Math.max(deep, 0.003)) {
            off = o;
            deep = d;
            moved = true;
          } else {
            for (const [j, { bone }] of saved.entries()) bone.quaternion.copy(lifted[j]!);
            depth();
            break;
          }
        }
      }
      continue;
    }
    const caught = deep > support + 0.002;
    if (caught) {
      for (const angle of [carried, from + stop.swivel, from - stop.swivel]) {
        if (angle === null || (angle !== carried && Math.abs(angle) > SWIVEL.max)) continue;
        const d = swing(angle);
        if (d < deep - 0.001) {
          deep = d;
          best = angle;
          stop.held[k] = angle === carried;
        }
      }
    } else if (stop.held[k] && carried !== null) {
      for (const angle of [carried, Math.sign(carried) * Math.max(0, Math.abs(carried) - stop.swivel)]) {
        if (swing(angle) <= support + 0.002) best = angle;
      }
      stop.held[k] = best !== 0;
    } else if (from) {
      const angle = Math.sign(from) * Math.max(0, Math.abs(from) - stop.swivel);
      if (swing(angle) <= support + 0.002) best = angle;
    }
    // Measure the pose that stays, so the next leg does not meet this one's last trial.
    if (at !== best) deep = swing(best);
    stop.swivels[k] = best;
    moved ||= best !== from;
    if (!caught) continue;
    const { shoulder, elbow, paw, orientation, saved, lifted } = leg;
    const goal = paw.getWorldPosition(new THREE.Vector3());
    for (let up = TUCK.step; up <= highest && deep > support + 0.002; up += TUCK.step) {
      for (const [j, { bone }] of saved.entries()) lifted[j]!.copy(bone.quaternion);
      goal.y += TUCK.step;
      reachPaw(shoulder, elbow, paw, goal, 1);
      paw.quaternion.copy(paw.parent!.getWorldQuaternion(worldRotation).invert()).multiply(orientation);
      const d = depth();
      if (d >= deep - 0.001) {
        for (const [j, { bone }] of saved.entries()) bone.quaternion.copy(lifted[j]!);
        depth();
        break;
      }
      deep = d;
      if (highest === TUCK.max) leg.tuck = up;
      moved = stop.tucked = true;
    }
  }
  return moved;
}

/**
 * One leg over a lip lifts the whole cat, and a leg caught on one draws its paw up in coarse steps. Stretch each leg
 * from that clear pose back toward its own tread, as far as its skin stays out of the steps. The body keeps its height. Returns the furthest a paw went down.
 */
function lowerPaws(legs: ReturnType<typeof stairLegs>, skin: THREE.SkinnedMesh, stair: CatStair, lift: number, side: THREE.Vector3 | null): number {
  const { matrices, foot, contacts, legs: skins } = samples.get(skin)!;
  const { bones, boneInverses } = skin.skeleton;
  const wrist = new THREE.Vector3(), goal = new THREE.Vector3();
  let furthest = 0;
  for (const [k, leg] of legs.entries()) {
    const { shoulder, elbow, paw, orientation, saved, lifted, tuck, front } = leg;
    const contact = contacts[k]!, { chain, vertices } = skins[k]!;
    paw.getWorldPosition(wrist);
    // A forepaw folded up level with its shoulder would flip the elbow on the
    // following step. Use the space under that pad to let it open out.
    const folded = side && front && wrist.y > shoulder.getWorldPosition(goal).y - FOLD_MIN;
    const unsupported = side && contacts.every(c => c.gap > 0.008);
    const full = Math.min(unsupported || folded ? Math.max(0.025, lift + tuck) : lift + tuck, contact.gap);
    if (full < 0.001) continue;
    for (const [j, { bone }] of saved.entries()) lifted[j]!.copy(bone.quaternion);
    const clear = (drop: number) => {
      for (const [j, { bone }] of saved.entries()) bone.quaternion.copy(lifted[j]!);
      shoulder.updateMatrixWorld(true);
      if (drop > 0) {
        reachPaw(shoulder, elbow, paw, goal.copy(wrist).setY(wrist.y - drop), 1, false, front ? side : null);
        paw.quaternion.copy(paw.parent!.getWorldQuaternion(worldRotation).invert()).multiply(orientation);
      }
      shoulder.updateMatrixWorld(true);
      const bounded = side && front && elbowSide(shoulder, elbow, side) > ELBOW_SIDE_MAX + 0.006;
      for (const i of chain) matrices[i]!.multiplyMatrices(bones[i]!.matrixWorld, boneInverses[i]!);
      contact.gap = Infinity;
      let low = Infinity;
      for (const i of vertices) {
        skinPoint(skin, matrices, i);
        const gap = point.y - stair.height(point.x, point.z);
        low = Math.min(low, gap);
        if (foot[i] === k && gap < contact.gap) {
          contact.gap = gap;
          contact.point.copy(point);
        }
      }
      return low > -0.0005 && !bounded;
    };
    let drop = full;
    if (!clear(full)) {
      drop = 0;
      for (let step = full / 2; step > 0.001; step /= 2) if (clear(drop + step)) drop += step;
      clear(drop);
    }
    furthest = Math.max(furthest, drop);
  }
  return furthest;
}

/**
 * At a drop the wrist can be almost level with the shoulder. Solving back from
 * that wrist can flip the elbow across the chest. Follow the animated upper arm
 * in the direction of travel and lower the forearm in an arc from the lip.
 * The original fit still sets the height of the body and both hind legs.
 */
function lowerForepawsOnDescent(root: THREE.Object3D, skin: THREE.SkinnedMesh, stair: CatStair,
  stop: StairStop, forward: THREE.Vector3, landing: boolean) {
  const { matrices, contacts, foot, legs: skins } = samples.get(skin)!;
  const { bones, boneInverses } = skin.skeleton;
  const right = new THREE.Vector3(-forward.z, 0, forward.x);
  const last = stop.descent;
  const swing: number[] = [];
  stop.descent = swing;
  root.updateMatrixWorld(true);
  for (let i = 0; i < bones.length; i++) matrices[i]!.multiplyMatrices(bones[i]!.matrixWorld, boneInverses[i]!);

  // Measure the pads at the corrected height before either foreleg moves.
  const planted = 0.015;
  let needsSupport = true;
  for (let i = 0; i < foot.length; i++) if (foot[i]! >= 2) {
    skinPoint(skin, matrices, i);
    if (point.y - stair.height(point.x, point.z) < planted) { needsSupport = false; break; }
  }
  for (const [k, leg] of supports.get(root)!.legs.entries()) {
    if (!leg.front) continue;
    const { shoulder, elbow, paw, orientation, saved, lifted } = leg;
    const { chain, vertices } = skins[k]!;
    const origin = shoulder.getWorldPosition(new THREE.Vector3());
    const wrist = paw.getWorldPosition(new THREE.Vector3());
    for (const [j, { bone, rotation }] of saved.entries()) {
      lifted[j]!.copy(bone.quaternion);
      bone.quaternion.copy(rotation);
    }
    const bend = elbow.getWorldPosition(new THREE.Vector3()), upper = bend.distanceTo(origin);
    const lower = paw.getWorldPosition(new THREE.Vector3()).distanceTo(bend);
    const out = THREE.MathUtils.clamp(wrist.sub(origin).dot(right), -lower, lower);
    const length = Math.sqrt(lower * lower - out * out);
    bend.sub(origin);
    const clip = Math.atan2(-bend.y, -bend.dot(forward));
    const aimUpper = (pitch: number) => {
      bend.copy(origin).addScaledVector(forward, -upper * Math.cos(pitch));
      bend.y -= upper * Math.sin(pitch);
      shoulder.quaternion.copy(saved[0]!.rotation);
      aimJoint(shoulder, elbow, bend.clone());
    };
    const update = () => {
      shoulder.updateMatrixWorld(true);
      for (const i of chain) matrices[i]!.multiplyMatrices(bones[i]!.matrixWorld, boneInverses[i]!);
    };
    const pad = new THREE.Vector3(), goal = new THREE.Vector3();
    let nearest = Infinity;
    const clear = (angle: number) => {
      elbow.quaternion.copy(saved[1]!.rotation);
      goal.copy(bend).addScaledVector(forward, length * Math.cos(angle)).addScaledVector(right, out);
      goal.y -= length * Math.sin(angle);
      aimJoint(elbow, paw, goal);
      paw.quaternion.copy(paw.parent!.getWorldQuaternion(worldRotation).invert()).multiply(orientation);
      update();
      nearest = Infinity;
      for (const i of vertices) {
        skinPoint(skin, matrices, i);
        const gap = point.y - stair.height(point.x, point.z);
        if (gap < -0.0005) return false;
        if (foot[i] === k && gap < nearest) { nearest = gap; pad.copy(point); }
      }
      return true;
    };
    // Tuck over a drop deeper than the leg can reach. As the front paws arrive
    // on the landing, ease back into the level stride before the body gets there.
    const free = origin.y - stair.height(origin.x, origin.z) - upper - lower;
    const tuck = Math.atan2(FOLD_MIN, upper) * THREE.MathUtils.smoothstep(free, 0, upper);
    const prior = last?.[k] ?? clip, step = stop.dt * 17.4; // rad/s, just under 17° at 60 Hz
    const target = THREE.MathUtils.clamp(clip - tuck - (landing ? root.rotation.x : 0), prior - step, prior + step);
    let best = Infinity, arm = 0, forearm = 0;
    // Try the clip first, then both sides of the previous pitch within this frame's travel.
    for (let j = 0; j <= 16; j++) {
      const pitch = j === 0 ? target : prior + step * Math.ceil(j / 2) / 8 * (j % 2 ? -1 : 1);
      const deviation = Math.abs(pitch - target) * 0.03;
      if (deviation >= best) continue;
      aimUpper(pitch);
      // Seek down from the first clear angle to the edge of the tread.
      let hi = Math.PI / 2, found = clear(hi);
      if (!found) {
        for (let lo = hi - Math.PI / 12; lo >= -Math.PI / 6; lo -= Math.PI / 12) {
          if (!clear(lo)) { hi = lo; continue; }
          for (let i = 0; i < 6; i++) {
            const mid = (lo + hi) / 2;
            if (clear(mid)) lo = mid;
            else hi = mid;
          }
          hi = lo;
          found = clear(hi);
          break;
        }
      }
      if (!found) continue;
      // Prefer a supporting pad while the rear paws are airborne. Beyond 40 mm
      // the tread is out of reach, so avoid lifting the wrist above the elbow.
      const score = (needsSupport && nearest > planted ? Math.min(nearest, 0.04) : 0)
        + Math.max(0, 0.2 - hi) * lower + deviation;
      if (score < best) { best = score; arm = pitch; forearm = hi; }
      if (!score) break;
    }
    if (best === Infinity) {
      for (const [j, { bone }] of saved.entries()) bone.quaternion.copy(lifted[j]!);
      update();
      continue;
    }
    swing[k] = arm;
    if (best > 0) { aimUpper(arm); clear(forearm); }
    contacts[k]!.gap = nearest;
    contacts[k]!.point.copy(pad);
  }
}

/** Fit the animated underside, not the centre of the collision capsule. The rig
 * faces -Z. Its support must still work sideways, at rest and across landings. */
export function fitCatToTreads(root: THREE.Object3D, stair: CatStair,
  position: THREE.Vector3, yaw: number) {
  const skin = root.getObjectByName("VIS_cat") as THREE.SkinnedMesh | undefined;
  if (!skin) return;
  const grade = stair.grade(position.x, position.z, yaw);
  const side = stair.grade(position.x, position.z, yaw - Math.PI / 2);
  // A broadside turn or a level landing uses the existing whole-body support.
  const stop = stairStops.get(root);
  const climbing = Math.abs(grade) > Math.abs(side) || !!stop?.stepping;
  const dx = -Math.sin(yaw), dz = -Math.cos(yaw);
  // The ordinary walk up the flight, not a stand or the turn out of a sideways rest.
  const ascending = climbing && grade > 0 && !!stop && !stop.stopped && !stop.stepping && stop.turned === Infinity;
  let boundSide: THREE.Vector3 | null = null;
  const rest = stop?.rest ?? 0;
  const slide = THREE.MathUtils.smoothstep(rest, 0, SIDE_REST_SECONDS / 2);
  root.rotation.set(0, 0, -0.72 * Math.atan(side) * (1 - slide));
  root.position.set(0, 0, 0);
  // Move the drawn cat only. The player and its collision stay where they are.
  const anchor = drawnAt.copy(position);
  if (stop) {
    const sin = Math.sin(yaw), cos = Math.cos(yaw);
    if (stop.back || (stop.settling && slide)) {
      const slope = Math.hypot(grade, side), ahead = grade / slope, right = side / slope;
      const upX = cos * right - sin * ahead, upZ = -sin * right - cos * ahead;
      stop.slide.set(upX, 0, upZ).multiplyScalar(treadSlide(stair, position, upX, upZ,
        LOW_BODY.width * Math.abs(right) + LOW_BODY.length * Math.abs(ahead)));
    }
    if (stop.back) stop.drawn.lerpVectors(stop.from, stop.slide, THREE.MathUtils.smoothstep(stop.back, 0, SIDE_REST_SECONDS / 2));
    else stop.drawn.copy(stop.slide).multiplyScalar(slide);
    anchor.add(stop.drawn);
    root.position.set(cos * stop.drawn.x - sin * stop.drawn.z, 0, sin * stop.drawn.x + cos * stop.drawn.z);
  }
  root.parent?.updateWorldMatrix(true, false);
  if (climbing) {
    let state = supports.get(root);
    if (!state) {
      state = { legs: stairLegs(root), fitted: false };
      supports.set(root, state);
    }
    root.updateMatrixWorld(true);
    if (ascending) boundSide = boundAxis.set(1, 0, 0).applyQuaternion(root.getWorldQuaternion(elbowTurn));
    const uphill = Math.sign(grade);
    // Where a paw looks for the next riser. A walking stride meets it with the toe or heel, along the body.
    let along = 1, upX = uphill * dx, upZ = uphill * dz;
    if (stop && (stop.stepping || stop.stopped > 0)) {
      // Turning out of a sideways rest or standing at a slant, the side of a paw meets the lip: look up the slope.
      const slope = Math.hypot(grade, side);
      along = Math.abs(grade) / slope;
      upX = (grade * dx - side * dz) / slope;
      upZ = (grade * dz + side * dx) / slope;
    }
    for (const { paw, target, orientation, saved, front } of state.legs) {
      for (const { bone, rotation } of saved) rotation.copy(bone.quaternion);
      paw.getWorldPosition(target);
      paw.getWorldQuaternion(orientation);
      // Shorten the flat-floor stride about each ankle's neutral position on the 345 mm rig.
      const stride = dx * (target.x - anchor.x) + dz * (target.z - anchor.z) - (front ? 0.093 : -0.10);
      target.x -= dx * stride * 0.6;
      target.z -= dz * stride * 0.6;
      const swing = THREE.MathUtils.smoothstep(target.y - position.y, 0.014, 0.027);
      // Test the leading toe or heel. Land across the lip if the paw would straddle two treads.
      const edge = THREE.MathUtils.lerp(0.022, uphill > 0 ? 0.038 : front ? 0.005 : 0.020, along);
      const reach = edge + (uphill > 0 ? 0.010 : 0.030);
      const at = (distance: number, ahead = false) =>
        stair.height(target.x + upX * distance, target.z + upZ * distance, ahead);
      if (ascending && !front) {
        // Track the riser relative to the neutral hind foot. The planted foot stays on
        // the lower tread while the other lifts, then folds as the first takes weight.
        const neutral = -stride * 0.4;
        // Stay inside a single 300 mm tread and locate its edge to within 1 mm.
        let lo = neutral - 0.14, hi = neutral + 0.15;
        const base = at(lo), top = at(hi);
        if (top - base > 0.08) {
          for (let i = 0; i < 9; i++) {
            const mid = (lo + hi) / 2;
            if (at(mid) - base > 0.08) hi = mid;
            else lo = mid;
          }
          const offset = neutral - hi;
          const over = 0.010 + (paw.name === "hindpaw_R" ? 0 : HIND_STAGGER);
          const lift = THREE.MathUtils.smoothstep(offset, over - 0.098, over);
          const cross = THREE.MathUtils.smoothstep(offset, over - 0.030, over + 0.026);
          const approach = Math.min(0, hi - 0.056);
          const landing = Math.max(0, hi + 0.010);
          const shift = THREE.MathUtils.lerp(approach, landing, cross);
          const under = at(approach), upper = at(landing);
          target.x += upX * shift;
          target.z += upZ * shift;
          target.y += THREE.MathUtils.lerp(under, upper, lift) - position.y;
          continue;
        }
      }
      let floor = Math.max(at(0), at(edge), at(reach));
      if (floor - at(0) > 0.095) {
        // Going back to rest with the body still down on the tread below, stay short of the lip: a leg folded
        // a whole riser up drives its knee into the step and throws the body up.
        let step = stop?.back && floor - position.y - stop.drawnY > 0.15 ? -reach : reach + 0.008;
        if (ascending && front && grade < 0.25) {
          // As the forepaw crosses, land just beyond the lip. Advancing a full paw length
          // until the heel crosses would pull it backwards in the very next frame.
          while (step > 0.012 && at(step - 0.012) > floor - 0.08) step -= 0.004;
        }
        target.x += upX * step;
        target.z += upZ * step;
        floor = Math.max(at(0), at(edge));
      }
      target.y += floor - position.y + swing * 0.6 * Math.max(0, at(edge, true) - floor);
    }
    state.fitted = true;
    // Balance between the tread heights, pivoting at the chest rather than swinging about the feet.
    const support = (d: number) => stair.height(anchor.x + dx * d, anchor.z + dz * d, true);
    const front = support(0.10 - uphill * 0.01), heel = -0.10 - uphill * 0.01;
    // The two back paws take weight at different points along the tread. Sample
    // both, bringing the leading leg into load over the first two steps of the
    // solver. Switching straight from a standing heel to full load adds a jump.
    const lead = ascending ? (stop.supportedY === undefined ? 1 / 3 : 2 / 3) : 0;
    const rear = lead ? THREE.MathUtils.lerp(support(heel), support(heel + HIND_STAGGER), lead) : support(heel);
    root.rotation.x = THREE.MathUtils.lerp(Math.atan2(front - rear, 0.23), Math.atan(grade), 0.7);
    // Ease in the crouch at the foot of a climb instead of dropping the instant the slope is nonzero.
    const crouch = ascending ? THREE.MathUtils.smoothstep(grade, 0, 0.08) : 1;
    root.position.y = (front + rear) / 2 - position.y - 0.02 * crouch;
    if (stop && stop.follow < 1) {
      // Tilt and rise from the pose last drawn while the paws take the steps.
      const from = 1 - stop.follow;
      if (stop.back) {
        root.rotation.x = root.rotation.z = 0;
        root.position.y = stair.height(position.x, position.z) - position.y;
      }
      root.rotation.x = THREE.MathUtils.lerp(root.rotation.x, stop.tilt.x, from);
      root.rotation.z = THREE.MathUtils.lerp(root.rotation.z, stop.tilt.z, from);
      root.position.y = THREE.MathUtils.lerp(root.position.y, stop.drawnY, from);
    }
    root.position.z -= Math.sin(root.rotation.x) * 0.12;
    for (const { shoulder, elbow, paw, target, orientation, front } of state.legs) {
      reachPaw(shoulder, elbow, paw, target, 1, ascending && !front, front ? boundSide : null);
      paw.quaternion.copy(paw.parent!.getWorldQuaternion(worldRotation).invert()).multiply(orientation);
    }
    if (stop) for (const [k, leg] of state.legs.entries()) if (stop.swivels[k]) swivelLeg(leg, stop.swivels[k]!);
  } else {
    root.rotation.x = Math.atan(grade) * (1 - slide);
  }
  root.updateMatrixWorld(true);
  // The head and belly can approach the next step when crouching. Check the entire skin.
  let lift = 0, approach = 0, support = 0;
  // The attached cat's bindMatrixInverse cancels matrixWorld. Compose once per bone
  // instead of up to four times per vertex, retaining Three's morph target evaluation.
  const { bones, boneInverses } = skin.skeleton;
  let sample = samples.get(skin);
  if (!sample) {
    sample = skinSamples(skin);
    samples.set(skin, sample);
  }
  const { matrices, foot, limb, contacts } = sample;
  const measure = () => {
    lift = approach = support = 0;
    for (const c of contacts) c.gap = Infinity;
    for (let i = 0; i < bones.length; i++) matrices[i]!.multiplyMatrices(bones[i]!.matrixWorld, boneInverses[i]!);
    for (let i = 0; i < foot.length; i++) {
      skinPoint(skin, matrices, i);
      const gap = point.y - stair.height(point.x, point.z);
      lift = Math.max(lift, -gap);
      if (limb[i]! < 0) support = Math.max(support, -gap);
      const contact = contacts[foot[i]!];
      if (contact && gap < contact.gap) {
        contact.gap = gap;
        contact.point.copy(point);
      }
      if (!climbing) approach = Math.max(approach, stair.height(point.x, point.z, true) - point.y);
    }
  };
  measure();
  const x = position.x + dx * 0.25, z = position.z + dz * 0.25, ahead = stair.grade(x, z, yaw);
  // Uphill, or turning out of a sideways rest, a leg that meets a lip clears it by itself instead of lifting the cat.
  const fitting = climbing && stop && (grade > 0 || stop.stepping || stop.turned < Infinity) ? stop : null;
  if (stop && !fitting) stop.swivels.fill(0);
  if (fitting && swingLegs(supports.get(root)!.legs, skin, stair, fitting, support, ahead > grade + 0.01, boundSide)) {
    root.updateMatrixWorld(true);
    measure();
  }
  // Walking up to the first step the paws stay on the floor. The climb takes them over before the head meets the step.
  const entering = !grade && !side && ahead > Math.abs(stair.grade(x, z, yaw - Math.PI / 2));
  let correction = climbing || entering ? lift : Math.min(approach, lift + 0.042);
  if (rest && stop && !climbing) {
    // Keep the height it stopped at until the paws clear the lip, then lower them. Setting off runs it backwards.
    const drop = THREE.MathUtils.smoothstep(rest, SIDE_REST_SECONDS / 2, SIDE_REST_SECONDS);
    correction = Math.max(lift, THREE.MathUtils.lerp(stop.y, lift, drop));
  }
  // As a leg clears a lip, let the next support take the weight instead of
  // dropping the torso into the gap. Extend the legs back to the steps below.
  if (ascending && stop.supportedY !== undefined) {
    const fall = 0.18 * stop.dt;
    correction = Math.max(correction, stop.supportedY - fall - position.y - root.position.y);
  }
  root.position.y += correction;
  if (stop) {
    if (!rest) stop.y = root.position.y;
    stop.drawnY = root.position.y;
    stop.tilt.copy(root.rotation);
  }
  for (const c of contacts) { c.point.y += correction; c.gap += correction; }
  if (fitting) {
    root.updateMatrixWorld(true);
    for (let i = 0; i < bones.length; i++) matrices[i]!.multiplyMatrices(bones[i]!.matrixWorld, boneInverses[i]!);
    const lowered = lowerPaws(supports.get(root)!.legs, skin, stair, correction, boundSide);
    // Facing the slope, the turn ends on a frame that the ordinary walk would draw the same.
    if (fitting.follow === 1 && Math.abs(side) < Math.abs(grade) * 0.05 && lowered < 0.004 && !fitting.tucked && fitting.swivels.every(angle => !angle)) {
      fitting.turned = Infinity;
    }
  }
  let tightenedRight = false;
  // The lowered pose can bring a straight foreleg back to its line; turn it in from the side once more.
  if (boundSide) for (const leg of supports.get(root)!.legs) {
    if (!leg.front) continue;
    let off = elbowSide(leg.shoulder, leg.elbow, boundSide);
    if (leg.paw.name === "forepaw_R" && off > ELBOW_SIDE_MAX + 1e-4) tightenedRight = true;
    const { saved, lifted } = leg;
    for (const [j, { bone }] of saved.entries()) lifted[j]!.copy(bone.quaternion);
    for (let n = 0; n < 150 && off > ELBOW_SIDE_MAX + 1e-4; n++) {
      const before = off;
      tiltShoulder(leg, boundSide, 0.15);
      off = elbowSide(leg.shoulder, leg.elbow, boundSide);
      if (!(off < before - 1e-7)) {
        for (const [j, { bone }] of saved.entries()) bone.quaternion.copy(lifted[j]!);
        break;
      }
    }
    leg.shoulder.updateMatrixWorld(true);
  }
  measure();
  let lowest = Infinity;
  for (let i = 0; i < foot.length; i++) {
    skinPoint(skin, matrices, i);
    lowest = Math.min(lowest, point.y - stair.height(point.x, point.z));
  }
  if (ascending && lowest > 0.0001) {
    root.position.y -= lowest;
    root.updateMatrixWorld(true);
    if (stop && !rest) { stop.y -= lowest; stop.drawnY -= lowest; }
    measure();
  }
  if (stop) stop.supportedY = ascending ? position.y + root.position.y : undefined;
  if (stop) for (const [k, last] of stop.elbows.entries()) {
    if (ascending) {
      const { shoulder, elbow } = supports.get(root)!.legs[k]!;
      elbow.getWorldPosition(last).sub(shoulder.getWorldPosition(swivelFrom));
    } else {
      last.set(0, 0, 0);
      stop.held[k] = false;
    }
  }
  // Keep the load-bearing pose for the next step. Finish the near foreleg independently,
  // after the body and the other three contacts have settled.
  if (boundSide && (tightenedRight || (grade < 0.25 && ahead > grade + 0.01))) {
    const leg = supports.get(root)!.legs[1]!;
    const { shoulder, elbow, paw, orientation, saved, lifted } = leg;
    const origin = shoulder.getWorldPosition(new THREE.Vector3());
    const joint = elbow.getWorldPosition(new THREE.Vector3());
    const folded = grade < 0.25 && ahead > grade + 0.01 && joint.y > origin.y - FOLD_MIN;
    const { chain, vertices } = sample.legs[1]!;
    const clears = () => {
      shoulder.updateMatrixWorld(true);
      for (const i of chain) matrices[i]!.multiplyMatrices(bones[i]!.matrixWorld, boneInverses[i]!);
      let sole = Infinity;
      for (const i of vertices) {
        skinPoint(skin, matrices, i);
        const gap = point.y - stair.height(point.x, point.z);
        if (gap < -0.0005) return false;
        if (foot[i] === 1) sole = Math.min(sole, gap);
      }
      return sole < 0.015 || contacts[1]!.gap >= 0.015 || contacts.some((c, k) => k !== 1 && c.gap < 0.015);
    };
    const clipped = tightenedRight && !clears();
    if (folded || clipped) {
      for (const [j, { bone }] of saved.entries()) lifted[j]!.copy(bone.quaternion);
      const restore = () => {
        for (const [j, { bone }] of saved.entries()) bone.quaternion.copy(lifted[j]!);
      };
      let fitted = false;
      if (folded) {
        // A wrist at shoulder height can turn the bend almost half a turn. Put the elbow
        // down and back, then solve the forward reach at the pad's height and width.
        const wrist = paw.getWorldPosition(new THREE.Vector3());
        const forward = new THREE.Vector3(dx, 0, dz);
        const upper = origin.distanceTo(joint), lower = joint.distanceTo(wrist);
        const out = wrist.clone().sub(origin).dot(boundSide);
        const bend = origin.clone().addScaledVector(forward, -Math.sqrt(upper ** 2 - 0.03 ** 2));
        bend.y -= 0.03;
        for (let rise = 0; rise <= 0.012; rise += 0.002) {
          const vertical = wrist.y + rise - bend.y;
          const reach = lower ** 2 - vertical ** 2 - out ** 2;
          if (reach < 0) break;
          const goal = bend.clone().addScaledVector(boundSide, out).addScaledVector(forward, Math.sqrt(reach));
          goal.y += vertical;
          for (const { bone, rotation } of saved) bone.quaternion.copy(rotation);
          aimJoint(shoulder, elbow, bend.clone());
          aimJoint(elbow, paw, goal);
          paw.quaternion.copy(paw.parent!.getWorldQuaternion(worldRotation).invert()).multiply(orientation);
          if (clears()) { fitted = true; break; }
        }
      }
      if (!fitted && clipped) {
        // A final inward tilt can put the shoulder into a riser. Turn around the
        // planted paw only as far as needed to clear the whole weighted surface.
        for (let i = 1; i <= 12 && !fitted; i++) for (const sign of [-1, 1]) {
          restore();
          swivelLeg(leg, sign * i * SWIVEL.max / 12);
          if (elbowSide(shoulder, elbow, boundSide) <= ELBOW_SIDE_MAX && clears()) { fitted = true; break; }
        }
      }
      if (!fitted) restore();
      shoulder.updateMatrixWorld(true);
      measure();
    }
  }
  if (climbing && grade < 0 && stop && !stop.stopped && !fitting) {
    lowerForepawsOnDescent(root, skin, stair, stop, new THREE.Vector3(dx, 0, dz), ahead === 0);
  } else if (stop) stop.descent = undefined;
  return contacts;
}
