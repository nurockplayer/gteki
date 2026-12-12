import type * as THREE from "three";
import type { SceneContext, StationScene } from "@gteki/scene-api";
import type { StationBundle } from "@gteki/schema";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import type { buildCrowd } from "../../ikebukuro/scene/crowd.ts";
import { buildCommuter, propCorners, type buildOpeningCommuter } from "./episode-commuter.ts";
import type { Run, XYZ } from "../scene/layout.ts";

type VisitUpperBody = Parameters<NonNullable<StationScene["forEachCommuterUpperBody"]>>[0];
type CommuterParts = Parameters<typeof buildCommuter>[1];
type StageCommuter = ReturnType<typeof buildCrowd>["setStagedCommuter"];

function b4Recognition(T: typeof THREE, { rig, mat }: ReturnType<typeof buildOpeningCommuter>, stageCommuter?: StageCommuter) {
  // Signed guide turn n:453ea111 on B4, then the concourse leg toward n:180ce956.
  const turn = new T.Vector3(-55.84, -23.74, -160.09);
  const pause = turn.clone().add(new T.Vector3(0.28, 0, 0.42));
  // Reserve the sightline back along the incoming guide leg for both pats.
  const cameraFeet = new T.Vector3(-52.7, turn.y, -162.45);
  const pauseSeconds = 1.75;
  const beatSeconds = pauseSeconds + 2.3;
  const onward = new T.Vector3(-53.79, turn.y, -155.80);
  const facing = 2.16;
  const onwardYaw = Math.atan2(onward.x - pause.x, onward.z - pause.z);
  const { root, chest, limbs } = rig;
  const hips = chest.parent!;
  const hipHeight = hips.position.y;
  const chestPitch = chest.rotation.x;
  const { shoulder } = limbs[0]!;
  const patPitch = shoulder.rotation.x;
  const patRoll = shoulder.rotation.z;
  const foldPitch = mat.rotation.x;
  const legs = limbs.map(({ ankle }) => {
    const knee = ankle.parent!, thigh = knee.parent!;
    return { ankle, knee, thigh, footPitch: ankle.rotation.x, kneePitch: knee.rotation.x, thighPose: thigh.rotation.clone() };
  });
  const { smoothstep, lerp } = T.MathUtils;
  let elapsed: number | undefined;
  let clearBeatZone: (() => void) | undefined;

  return {
    approach(position: THREE.Vector3) {
      if (elapsed !== undefined || position.distanceToSquared(turn) > 2.85 ** 2) return;
      elapsed = 0;
      root.position.copy(pause);
      root.rotation.y = facing;
      clearBeatZone = stageCommuter?.(pause, cameraFeet);
    },
    update(dt: number, audio?: SceneContext["audio"]) {
      if (elapsed === undefined || elapsed >= beatSeconds) return;
      const previous = elapsed;
      elapsed = Math.min(elapsed + dt, beatSeconds);
      let pat = 0;
      for (const contact of [0.28, 0.91]) {
        pat += smoothstep(elapsed, contact - 0.15, contact) * (1 - smoothstep(elapsed, contact, contact + 0.12));
        if (audio && previous < contact && elapsed >= contact) playClothTap(audio);
      }
      shoulder.rotation.x = patPitch - 0.22 * pat;
      shoulder.rotation.z = patRoll + 0.28 * pat;
      mat.rotation.x = foldPitch - 0.09 * pat;
      if (elapsed <= pauseSeconds) return;
      if (previous <= pauseSeconds) {
        clearBeatZone?.();
        clearBeatZone = undefined;
      }

      const walk = elapsed - pauseSeconds;
      const stand = smoothstep(walk, 0, 0.42);
      const stride = stand * (1 - smoothstep(walk, 1.95, 2.3));
      const progress = T.MathUtils.clamp((walk - 0.22) / 2.08, 0, 1);
      root.position.lerpVectors(pause, onward, progress);
      root.rotation.y = lerp(facing, onwardYaw, stand);
      hips.position.y = hipHeight + 0.25 * stand;
      chest.rotation.x = lerp(chestPitch, 0.20, stand);
      for (const [i, { ankle, knee, thigh, footPitch, kneePitch, thighPose }] of legs.entries()) {
        const swing = Math.sin(walk * 10 + i * Math.PI);
        const thighPitch = 0.32 * stride * swing;
        const shinPitch = 0.43 * stride * Math.max(0, -swing);
        thigh.rotation.set(lerp(thighPose.x, thighPitch, stand), thighPose.y * (1 - stand), 0);
        knee.rotation.x = lerp(kneePitch, shinPitch - thighPitch, stand);
        ankle.rotation.x = lerp(footPitch, -shinPitch, stand);
      }
    },
    finish() {
      clearBeatZone?.();
      clearBeatZone = undefined;
      if (elapsed !== undefined) {
        hips.position.y = hipHeight;
        chest.rotation.x = chestPitch;
        shoulder.rotation.x = patPitch;
        shoulder.rotation.z = patRoll;
        mat.rotation.x = foldPitch;
        for (const { ankle, knee, thigh, footPitch, kneePitch, thighPose } of legs) {
          ankle.rotation.x = footPitch;
          knee.rotation.x = kneePitch;
          thigh.rotation.copy(thighPose);
        }
      }
      elapsed = beatSeconds;
    },
  };
}

function playClothTap({ context, destination }: NonNullable<SceneContext["audio"]>) {
  const buffer = context.createBuffer(1, Math.ceil(0.075 * context.sampleRate), context.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = 0.28 * (Math.random() * 2 - 1) * (1 - i / samples.length) ** 4;
  const tap = context.createBufferSource(), muffler = context.createBiquadFilter();
  tap.buffer = buffer;
  muffler.type = "lowpass";
  muffler.frequency.value = 820;
  tap.connect(muffler).connect(destination);
  tap.start();
}

function openingLead(T: typeof THREE, parts: CommuterParts, { rig, mat }: ReturnType<typeof buildOpeningCommuter>) {
  const { root, chest, head, limbs } = rig;
  const hips = chest.parent!;
  const y = root.position.y;
  // The guided spur ends with the cat's nose at the stitched corner. The commuter then walks around the cat's west side
  // and leads along the guide's B1 polyline to the B1–B4 boarding spot (station metres).
  const path = ([[-55.96, 210.32], [-56.55, 209.0], [-55.9, 205.8], [-55.1, 204.6], [-55.1, 192.8], [-57.65, 189.56],
    [-43.12, 194.92], [-33.3, 198.54], [-30.0, 189.48], [-28.87, 186.59], [-26.83, 184.93], [-25.06, 179.99],
    [-21.74, 181.07], [-17.61, 182.42], [-18.95, 176.55]] as const).map(([x, ny]) => new T.Vector3(x, y, -ny));
  const join = 3;
  const cum = path.map((_, i) => i ? path[i]!.distanceTo(path[i - 1]!) : 0);
  for (let i = 1; i < cum.length; i++) cum[i]! += cum[i - 1]!;
  const corner = mat.getWorldPosition(new T.Vector3());
  const legs = limbs.map(({ ankle }) => ({ ankle, knee: ankle.parent!, thigh: ankle.parent!.parent! }));
  const joints = [chest, head, ...limbs.flatMap(({ shoulder, elbow, hand }) => [shoulder, elbow, hand]),
    ...legs.flatMap(({ ankle, knee, thigh }) => [thigh, knee, ankle])];
  const rest = {
    hipY: hips.position.y, yaw: root.rotation.y, position: root.position.clone(), rotations: joints.map(joint => joint.quaternion.clone()),
    matParent: mat.parent!, matPosition: mat.position.clone(), matRotation: mat.quaternion.clone(), matScale: mat.scale.clone(),
  };
  // Standing with the mat tucked under the right arm, stitched face out and back toward the follower.
  const euler = (x: number, y = 0, z = 0) => new T.Quaternion().setFromEuler(new T.Euler(x, y, z, "YXZ"));
  const stood = [euler(0.06), euler(0.08), euler(-0.05), euler(-0.15), euler(0), euler(-0.2, 0, 0.3), euler(-1.0), euler(0.1),
    ...legs.flatMap(() => [euler(0), euler(0), euler(0)])];
  const standHip = parts.ANKLE_H - parts.THIGH_DY + (parts.L_THIGH + parts.L_SHIN) * Math.cos(0.08);
  const tuckPosition = new T.Vector3(parts.SHOULDER_X + 0.07, parts.SHOULDER_DY - 0.34, -0.04);
  const tuckRotation = euler(0, Math.PI / 2 + 0.5, 0);
  const tuckScale = new T.Vector3(rest.matScale.x * 0.75, rest.matScale.y * 0.8, rest.matScale.z);
  const fromPosition = new T.Vector3(), fromRotation = new T.Quaternion(), fromScale = new T.Vector3();
  const { shoulder: patArm } = limbs[0]!;
  const cat = new T.Vector3(), point = new T.Vector3(), line = new T.Line3();
  const { smoothstep: smooth, clamp, lerp } = T.MathUtils;
  let elapsed: number | undefined, released = false, cameFromAway = false, s = 0, speed = 0, stride = 0;
  const along = (at: number) => {
    let i = 1;
    while (i < cum.length - 1 && cum[i]! < at) i++;
    return point.lerpVectors(path[i - 1]!, path[i]!, clamp((at - cum[i - 1]!) / (cum[i]! - cum[i - 1]! || 1), 0, 1));
  };
  const catAlong = () => {
    let best = Infinity, at = cum[join]!;
    for (let i = join + 1; i < path.length; i++) {
      line.set(path[i - 1]!, path[i]!);
      const t = line.closestPointToPointParameter(cat, true);
      const gap = line.at(t, point).distanceToSquared(cat);
      if (gap < best) { best = gap; at = cum[i - 1]! + t * (cum[i]! - cum[i - 1]!); }
    }
    return at;
  };
  return {
    approach(position: THREE.Vector3) {
      cat.copy(position);
      // Start as the cat walks in to the corner from its spawn; leave B1 and the shaft beats own the rig.
      if (position.y < y - 1) this.release();
      const near = Math.abs(position.y - y) < 0.5 && Math.hypot(position.x - corner.x, position.z - corner.z) < 1.2;
      if (elapsed === undefined && !released && near && cameFromAway) elapsed = 0;
      cameFromAway = !near;
    },
    update(dt: number, audio?: SceneContext["audio"]) {
      if (elapsed === undefined || released) return;
      const previous = elapsed;
      elapsed += dt;
      // Two pats on the folded corner while the cat noses in.
      let pat = 0;
      for (const contact of [0.28, 0.91]) {
        pat += smooth(elapsed, contact - 0.15, contact) * (1 - smooth(elapsed, contact, contact + 0.12));
        if (audio && previous < contact && elapsed >= contact) playClothTap(audio);
      }
      if (elapsed < 3.6) {
        patArm.quaternion.copy(rest.rotations[2]!).multiply(euler(-0.22 * pat, 0, 0.28 * pat));
        return;
      }
      // Once the cat has its nose to the corner: fold it up, tuck the mat under the arm and stand.
      if (mat.parent !== chest) {
        chest.attach(mat);
        fromPosition.copy(mat.position);
        fromRotation.copy(mat.quaternion);
        fromScale.copy(mat.scale);
      }
      const tuck = smooth(elapsed, 3.6, 4.4), stand = smooth(elapsed, 3.8, 4.6);
      mat.position.lerpVectors(fromPosition, tuckPosition, tuck);
      mat.quaternion.slerpQuaternions(fromRotation, tuckRotation, tuck);
      mat.scale.lerpVectors(fromScale, tuckScale, tuck);
      hips.position.y = lerp(rest.hipY, standHip, stand);
      joints.forEach((joint, i) => joint.quaternion.slerpQuaternions(rest.rotations[i]!, stood[i]!, stand));
      if (elapsed < 4.3) return;

      // Lead: walk the first metres, then keep three to four metres ahead and wait when the cat stops.
      const lead = s - catAlong();
      const wanted = s < cum[join]! ? 1.7 : lead >= 9 || s >= cum.at(-1)! ? 0 : clamp(1.8 + 2.5 * (4 - lead), 1.2, 3.8);
      speed += (wanted - speed) * Math.min(1, dt * 3);
      s = Math.min(cum.at(-1)!, s + speed * dt);
      root.position.copy(along(s));
      const ahead = along(Math.min(cum.at(-1)!, s + 0.5)).clone().sub(root.position);
      const facing = speed > 0.3 && ahead.lengthSq() > 1e-4 ? Math.atan2(ahead.x, ahead.z) : Math.atan2(cat.x - root.position.x, cat.z - root.position.z);
      const turn = Math.atan2(Math.sin(facing - root.rotation.y), Math.cos(facing - root.rotation.y));
      root.rotation.y += turn * Math.min(1, dt * 5);
      stride += speed * dt * Math.PI / 0.75;
      const swing = Math.sin(stride), step = Math.min(1, speed / 1.2);
      for (const [i, { ankle, knee, thigh }] of legs.entries()) {
        const leg = i ? swing : -swing;
        const thighPitch = 0.34 * step * leg, shinPitch = 0.45 * step * Math.max(0, -leg);
        thigh.rotation.set(-thighPitch, 0, 0);
        knee.rotation.x = shinPitch + thighPitch;
        ankle.rotation.x = -shinPitch;
      }
      patArm.rotation.x = -0.05 + 0.3 * step * swing;
    },
    /** Hand the rig back in its opening pose before the shaft and platform beats take over. */
    release() {
      if (released) return;
      released = true;
      if (elapsed === undefined) return;
      hips.position.y = rest.hipY;
      root.rotation.y = rest.yaw;
      root.position.copy(rest.position);
      joints.forEach((joint, i) => joint.quaternion.copy(rest.rotations[i]!));
      rest.matParent.add(mat);
      mat.position.copy(rest.matPosition);
      mat.quaternion.copy(rest.matRotation);
      mat.scale.copy(rest.matScale);
    },
  };
}

function platformPayoff(T: typeof THREE, { rig, mat }: ReturnType<typeof buildOpeningCommuter>) {
  // Oedo platform guide endpoint. Open the mat under the cat's stop.
  const arrival = new T.Vector3(-20.23, -42.87, -114.87);
  const cloth = (mat.children[0] as THREE.Mesh<THREE.PlaneGeometry>).geometry;
  const vertices = cloth.attributes.position!;
  const folded = vertices.clone();
  const columns = cloth.parameters.widthSegments + 1;
  const stitches = mat.children.slice(1).map(thread => ({ thread, folded: thread.position.clone() }));
  const floorPosition = new T.Vector3();
  const kneelYaw = -2.15;
  // Keep the mat's accepted world heading when the commuter turns beside it.
  const floorRotation = new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), -2.74 - kneelYaw)
    .multiply(new T.Quaternion().setFromEuler(new T.Euler(-Math.PI / 2, 0, Math.PI)));
  const releasePosition = new T.Vector3(), releaseRotation = new T.Quaternion();
  const { smoothstep, lerp } = T.MathUtils;
  const hips = rig.chest.parent!;
  const openingHip = hips.position.y;
  const openingChest = rig.chest.rotation.clone(), openingHead = rig.head.rotation.clone();
  const arms = rig.limbs.map(limb => ({
    limb, shoulder: limb.shoulder.rotation.x, roll: limb.shoulder.rotation.z, elbow: limb.elbow.rotation.x, wrist: limb.hand.rotation.x,
  }));
  const legs = rig.limbs.map(({ ankle }) => {
    const knee = ankle.parent!, thigh = knee.parent!;
    return { ankle, knee, thigh, footPitch: ankle.rotation.x, kneePitch: knee.rotation.x, thighPose: thigh.rotation.clone() };
  });
  // Keep the opening's rear knee and forward sole grounded, sinking into the kneel to reach the cloth.
  const laidLegs = [{ pitch: 1.106, yaw: -0.697, shin: 1.87, foot: 0.88 }, { pitch: -1.528, yaw: -0.465, shin: 1.158, foot: 0 }];
  const laidArms = [
    { shoulder: -0.48, roll: -0.11, elbow: -1.32, wrist: 0.80 },
    { shoulder: -0.619, roll: -0.384, elbow: -0.043, wrist: 0.18 },
  ];
  let elapsed: number | undefined;

  return {
    approach(position: THREE.Vector3) {
      if (elapsed !== undefined || position.distanceToSquared(arrival) > 1.2 ** 2) return;
      elapsed = 0;
      rig.root.position.set(arrival.x + 0.502, arrival.y, arrival.z + 0.392);
      rig.root.rotation.y = kneelYaw;
      floorPosition.copy(rig.root.worldToLocal(arrival.clone().add(new T.Vector3(0, 0.012, 0))));
      return true;
    },
    update(dt: number) {
      if (elapsed === undefined || elapsed >= 1.8) return;
      elapsed = Math.min(elapsed + dt, 1.8);
      const settle = smoothstep(elapsed, 0, 1.8);
      hips.position.y = lerp(openingHip, 0.293, settle);
      rig.chest.rotation.x = lerp(openingChest.x, 0.516, settle);
      rig.chest.rotation.z = lerp(openingChest.z, 0.049, settle);
      rig.head.rotation.x = lerp(openingHead.x, -0.356, settle);
      rig.head.rotation.y = lerp(openingHead.y, -0.084, settle);
      for (const [i, { ankle, knee, thigh, footPitch, kneePitch, thighPose }] of legs.entries()) {
        const laid = laidLegs[i]!;
        thigh.rotation.x = lerp(thighPose.x, laid.pitch, settle);
        thigh.rotation.y = lerp(thighPose.y, laid.yaw, settle);
        knee.rotation.x = lerp(kneePitch, laid.shin - laid.pitch, settle);
        ankle.rotation.x = lerp(footPitch, laid.foot - laid.shin, settle);
      }
      for (const [i, { limb, shoulder, roll, elbow, wrist }] of arms.entries()) {
        const laid = laidArms[i]!;
        limb.shoulder.rotation.x = lerp(shoulder, laid.shoulder, settle);
        limb.shoulder.rotation.z = lerp(roll, laid.roll, settle);
        limb.elbow.rotation.x = lerp(elbow, laid.elbow, settle);
        limb.hand.rotation.x = lerp(wrist, laid.wrist, settle);
      }
      if (elapsed < 0.65) return;
      if (mat.parent !== rig.root) {
        rig.root.attach(mat);
        releasePosition.copy(mat.position);
        releaseRotation.copy(mat.quaternion);
      }
      const unfold = smoothstep(elapsed, 0.65, 1.12);
      mat.position.lerpVectors(releasePosition, floorPosition, unfold);
      mat.quaternion.slerpQuaternions(releaseRotation, floorRotation, unfold);
      for (let i = 0; i < vertices.count; i++) {
        const row = Math.floor(i / columns) / cloth.parameters.heightSegments;
        vertices.setXYZ(i, folded.getX(i), lerp(folded.getY(i), 0.33 - 0.66 * row, unfold), lerp(folded.getZ(i), 0, unfold));
      }
      for (const { thread, folded } of stitches) {
        thread.position.set(folded.x, lerp(folded.y, -0.245, unfold), lerp(folded.z, 0.007, unfold));
      }
      vertices.needsUpdate = true;
      cloth.computeVertexNormals();
      cloth.computeBoundingBox();
      cloth.computeBoundingSphere();
    },
  };
}

function shaftCues(T: typeof THREE, parts: CommuterParts, envMap: THREE.Texture, { rig, mat }: ReturnType<typeof buildOpeningCommuter>, runs: readonly Run[], releaseLead: () => void) {
  const point = ({ x, y, z }: XYZ) => new T.Vector3(x, z, -y);
  const flights = ([
    // B1→B4, about every 12 s: offer the corner at eye level, shake the mat out, the rider passes, offer again, shake again.
    ["e:e1fa653048b94a5695777d1063b34417", "e:2692fe08625f4a3f92d69a1380a58ccd", 0.57, [], [0.19, 0.76], [0.38, 0.93]],
    ["e:ac906cd95e89401b9b11858e02f20895", "e:2768d162a2d648cf9df2fc76ca89257f", 0.45, [0.03, 0.16, 0.32, 0.60, 0.75, 0.90], [], []],
  ] as const).map(([downId, upId, pass, flutter, offer, shake]) => {
    const down = runs.find(run => run.edgeId === downId)!;
    const up = runs.find(run => run.edgeId === upId)!;
    const top = point(down.a), foot = point(up.a);
    const downAxis = point(down.b).sub(top), upAxis = point(up.b).sub(foot);
    const length = downAxis.length(), upLength = upAxis.length();
    return { top, foot, downAxis, upAxis, length, upLength, passAt: length * pass, flutterAt: flutter.map(at => at * length),
      offerAt: offer.map(at => at * length), shakeAt: shake.map(at => at * length),
      upOffset: upLength * (1 - pass) - length * pass,
      yaw: Math.atan2(-downAxis.x, -downAxis.z),
      side: Math.sign(downAxis.x * (foot.z - top.z) - downAxis.z * (foot.x - top.x)) };
  });
  const rider = buildCommuter(T, parts, envMap, 0x38756c, 0x40394c);
  rider.root.name = "episode-shaft-rider";
  rider.root.visible = false;
  const stand = (actor: typeof rig, bend: number) => {
    const { ANKLE_H, THIGH_DY, L_THIGH, L_SHIN } = parts;
    actor.chest.parent!.position.y = ANKLE_H - THIGH_DY + (L_THIGH + L_SHIN) * Math.cos(bend);
    for (const { ankle } of actor.limbs) {
      const knee = ankle.parent!, thigh = knee.parent!;
      thigh.rotation.set(-bend, 0, 0);
      knee.rotation.x = bend * 2;
      ankle.rotation.x = -bend;
    }
  };
  stand(rider, 0.08);
  const hips = rig.chest.parent!;
  const matHand = rig.limbs[1]!.hand;
  const joints = [rig.chest, rig.head, ...rig.limbs.flatMap(({ ankle, shoulder, elbow, hand }) =>
    [ankle.parent!.parent!, ankle.parent!, ankle, shoulder, elbow, hand])];
  let savedPose: { hipHeight: number; rotations: THREE.Quaternion[]; matPosition: THREE.Vector3; matRotation: THREE.Quaternion } | undefined;
  let exitYaw = rig.root.rotation.y;
  const displacement = new T.Vector3();
  const smooth = T.MathUtils.smoothstep;
  const boardingApproach = new T.Vector3(-18, -7.8, -181.15);
  const boardingFeet = new T.Vector3(-18.95, -7.8, -176.55);
  const clothArm = rig.limbs[1]!;
  const restRoll = clothArm.shoulder.rotation.z;
  let boarded = false, boardingTime: number | undefined;
  let flutter = 0, wasFluttering = false, flutterTime = 0;
  let offer = 0, shake = 0, wasShaking = false;
  const matRest = { scale: mat.scale.clone(), rotation: new T.Quaternion() };
  const shakeTwist = new T.Quaternion(), shakeAxis = new T.Vector3(1, 0, 0);
  const holdMat = () => {
    releaseLead();
    savedPose = { hipHeight: hips.position.y, rotations: joints.map(joint => joint.quaternion.clone()),
      matPosition: mat.position.clone(), matRotation: mat.quaternion.clone() };
    stand(rig, 0.28);
    rig.chest.rotation.set(0.16, 0, 0);
    rig.head.rotation.set(0.12, 0, 0);
    for (const { shoulder, elbow, hand } of rig.limbs) {
      shoulder.rotation.x = -0.85;
      elbow.rotation.x = -0.30;
      hand.rotation.x = 0.19;
    }
    // Hang the stitched face between the hands and tilt it up toward the cat.
    rig.root.add(mat);
    rig.root.worldToLocal(matHand.getWorldPosition(mat.position));
    mat.position.x = 0;
    mat.position.y -= 0.04;
    mat.position.z += 0.064;
    mat.rotation.set(-0.40, 0, 0);
    matHand.attach(mat);
    matRest.rotation.copy(mat.quaternion);
  };
  return {
    rider: rider.root,
    approach(position: THREE.Vector3, riding: boolean) {
      rider.root.visible = false;
      flutter = offer = shake = 0;
      if (riding) for (const flight of flights) {
        const { top, foot, downAxis, upAxis, length, upLength, passAt, flutterAt, offerAt, shakeAt, upOffset, yaw, side } = flight;
        const along = displacement.copy(position).sub(top).dot(downAxis) / length;
        if (along < -0.3 || along > length + 0.3 || displacement.addScaledVector(downAxis, -along / length).lengthSq() > 1) continue;
        boardingTime = undefined;
        if (!savedPose) holdMat();
        rig.root.position.copy(top).addScaledVector(downAxis, Math.min(1, (along + 3.6) / length));
        rig.root.position.x -= Math.cos(yaw) * side * 0.26;
        rig.root.position.z += Math.sin(yaw) * side * 0.26;
        const passDistance = Math.abs(along - passAt);
        // Each held beat lasts about four seconds on the belt so the cat has time to watch it.
        for (const at of offerAt) offer = Math.max(offer, 1 - smooth(Math.abs(along - at), 0.6, 1.1));
        for (const at of shakeAt) shake = Math.max(shake, 1 - smooth(Math.abs(along - at), 0.6, 1.1));
        const turn = Math.max(1 - smooth(passDistance, 0.36, 1.3), offer, 0.7 * shake);
        exitYaw = yaw - side * 0.20;
        rig.root.rotation.y = yaw + side * (Math.PI * (1 - turn) - 0.20 * turn);
        // Lift the cloth out from the silhouette while the commuter faces down the shaft.
        for (const at of flutterAt) {
          flutter = Math.max(flutter, 1 - smooth(Math.abs(along - at), 0.08, 0.55));
        }

        // Both belts run at the guide's ride speed. Offset the ascending rider to meet the cat at the beat.
        const upS = upOffset + along;
        rider.root.visible = upS > 0.5 && upS < upLength - 0.5;
        rider.root.position.copy(foot).addScaledVector(upAxis, upS / upLength);
        rider.root.position.y -= 0.03;
        rider.root.rotation.y = Math.atan2(upAxis.x, upAxis.z);
        // The cat's head follows the rider, or leans a little after the offered and shaken cloth.
        return -side * 1.05 * (1 - smooth(passDistance, 0.16, 0.88)) + side * (0.14 * offer + 0.3 * shake);
      }
      if (!boarded && position.distanceToSquared(boardingApproach) < 1.4 ** 2) {
        boarded = true;
        boardingTime = 0;
        holdMat();
        rig.root.position.copy(boardingFeet);
        rig.root.rotation.y = Math.atan2(position.x - boardingFeet.x, position.z - boardingFeet.z);
        exitYaw = rig.root.rotation.y;
      }
      if (boardingTime !== undefined) {
        flutter = smooth(boardingTime, 0, 0.28) * (1 - smooth(boardingTime, 0.60, 1.2));
        if (boardingTime < 1.2) return 0;
        boardingTime = undefined;
      }
      if (savedPose) {
        const { hipHeight, rotations, matPosition, matRotation } = savedPose;
        // The landing pose keeps the mat clear of the camera as the cat walks past.
        rig.root.rotation.y = exitYaw;
        hips.position.y = hipHeight;
        joints.forEach((joint, i) => joint.quaternion.copy(rotations[i]!));
        mat.position.copy(matPosition);
        mat.quaternion.copy(matRotation);
        savedPose = undefined;
      }
      return 0;
    },
    update(dt: number, audio?: SceneContext["audio"]) {
      if (boardingTime !== undefined) boardingTime += dt;
      if (savedPose) {
        // Offer: lean toward the cat and lift both hands so the stitches come up to its eye line, keeping the cloth's tilt.
        rig.chest.rotation.x = 0.16 + 0.22 * offer;
        rig.head.rotation.x = 0.12 + 0.3 * offer;
        for (const { shoulder, hand } of rig.limbs) {
          shoulder.rotation.x = -0.85 - 1.1 * offer;
          hand.rotation.x = 0.19 + 0.88 * offer;
        }
        clothArm.shoulder.rotation.z = restRoll + 0.96 * flutter;
        clothArm.hand.rotation.x += 0.42 * flutter * Math.sin(flutterTime * 18);
        // Shake: the folded mat drops open to full length and snaps twice before it is folded again.
        mat.scale.set(matRest.scale.x, matRest.scale.y * (1 + 0.55 * shake), matRest.scale.z);
        mat.quaternion.copy(matRest.rotation).multiply(shakeTwist.setFromAxisAngle(shakeAxis, 0.22 * shake * Math.sin(flutterTime * 7)));
      }
      const fluttering = flutter > 0.45, shaking = shake > 0.45;
      if (audio && ((fluttering && !wasFluttering) || (shaking && !wasShaking))) playClothTap(audio);
      wasFluttering = fluttering;
      wasShaking = shaking;
      flutterTime = flutter > 0 || shake > 0 ? flutterTime + dt : 0;
    },
    dispose() {
      rider.root.removeFromParent();
      rider.dispose();
    },
  };
}

function b1Glove(T: typeof THREE, parts: CommuterParts, envMap: THREE.Texture, bundle: StationBundle, nodeZ: ReadonlyMap<string, number>) {
  const branch = bundle.edges.find(edge => edge.id === "e:b7887b29a2754c69b88938267d6a04c8")!;
  const position = (id: string) => {
    const { x, y } = bundle.nodes.find(node => node.id === id)!.position;
    return new T.Vector3(x, nodeZ.get(id)!, -y);
  };
  const entrance = position(branch.from), end = position(branch.to);
  const along = end.clone().sub(entrance).setY(0).normalize();
  const side = new T.Vector3(-along.z, 0, along.x);
  const root = new T.Group();
  root.name = "episode-glove-detour";

  const glove = new T.Group();
  glove.name = "episode-glove";
  const wool = new T.MeshStandardMaterial({ color: 0xb51427, roughness: 1 });
  const cuff = new T.MeshStandardMaterial({ color: 0xffe8bf, emissive: 0xffe8bf, emissiveIntensity: 0.11, roughness: 1 });
  const piece = (width: number, height: number, length: number, x: number, z: number, yaw = 0, material = wool) => {
    const mesh = new T.Mesh(new RoundedBoxGeometry(width, height, length, 1, 0.014), material);
    mesh.position.set(x, 0, z);
    mesh.rotation.y = yaw;
    glove.add(mesh);
  };
  piece(0.155, 0.027, 0.123, 0, 0);
  piece(0.045, 0.024, 0.101, -0.083, 0.007, -0.78); // Thumb
  piece(0.038, 0.024, 0.107, -0.060, 0.094, -0.19);
  piece(0.038, 0.024, 0.122, -0.012, 0.103, -0.04);
  piece(0.036, 0.024, 0.108, 0.034, 0.097, 0.13);
  piece(0.034, 0.024, 0.085, 0.075, 0.081, 0.31);
  piece(0.137, 0.032, 0.060, 0, -0.076, 0, cuff);
  glove.position.copy(end).addScaledVector(along, -0.25).addScaledVector(side, -0.44);
  glove.position.y += 0.020;
  glove.rotation.y = Math.atan2(along.x, along.z) + 2.5;
  root.add(glove);
  const target = glove.position.clone();

  const owner = buildCommuter(T, parts, envMap, 0x7c594a, 0x394653);
  owner.root.name = "episode-glove-owner";
  owner.root.visible = false;
  const facing = along.clone().addScaledVector(side, 1.28).normalize();
  owner.root.rotation.y = Math.atan2(facing.x, facing.z);
  root.add(owner.root);
  const hips = owner.chest.parent!;
  const standY = hips.position.y;
  const arm = owner.limbs[0]!;
  const grip = new T.Vector3(0, -0.075, 0);
  const smooth = T.MathUtils.smoothstep;
  let elapsed = -1;
  const pose = (bend: number, stride: number, lift = 0) => {
    hips.position.y = standY - 0.57 * bend;
    owner.chest.rotation.x = 0.72 * bend;
    owner.head.rotation.x = 0.15 - 0.57 * bend;
    arm.shoulder.rotation.x = -0.06 - 0.86 * bend - 0.45 * lift;
    arm.elbow.rotation.x = -0.19 + 0.13 * bend - 0.65 * lift;
    for (const [i, { ankle, shoulder }] of owner.limbs.entries()) {
      const knee = ankle.parent!, thigh = knee.parent!;
      const swing = (i ? 1 : -1) * stride;
      thigh.rotation.x = -0.32 - 0.98 * bend + swing * 0.36;
      const shin = 0.32 + 0.86 * bend + Math.max(0, -swing) * 0.32;
      knee.rotation.x = shin - thigh.rotation.x;
      ankle.rotation.x = -shin;
      if (i) shoulder.rotation.x = -0.48 + 0.28 * swing;
    }
  };
  pose(1, 0);
  const wristOffset = arm.hand.localToWorld(grip.clone());
  const pickup = glove.localToWorld(new T.Vector3(0, 0, -0.076)).sub(wristOffset).setY(end.y);
  const approach = pickup.clone().addScaledVector(facing, -1.15);
  owner.root.position.copy(approach);
  pose(0, 0);

  return {
    root,
    entrance,
    end,
    junctionId: branch.from,
    ownerPosition: owner.root.position,
    startSniff(cat: THREE.Vector3) {
      if (elapsed >= 0 || cat.distanceToSquared(target) > 0.65 ** 2) return null;
      elapsed = 0;
      return target.clone();
    },
    update(dt: number) {
      if (elapsed < 0 || elapsed >= 2.9) return;
      elapsed = Math.min(2.9, elapsed + dt);
      owner.root.visible = elapsed >= 0.4;
      const walk = smooth(elapsed, 0.4, 1.28);
      owner.root.position.lerpVectors(approach, pickup, walk);
      const bend = smooth(elapsed, 1.18, 1.82) * (1 - smooth(elapsed, 2.17, 2.79));
      const stride = Math.sin(walk * 4 * Math.PI) * (1 - bend);
      pose(bend, stride, 0.48 * smooth(elapsed, 1.82, 2.10) + 0.52 * smooth(elapsed, 2.17, 2.9));
      if (elapsed >= 1.82 && glove.parent === root) arm.hand.attach(glove);
    },
    dispose() {
      root.removeFromParent();
      owner.dispose();
      for (const mesh of glove.children as THREE.Mesh[]) mesh.geometry.dispose();
      wool.dispose();
      cuff.dispose();
    },
  };
}

export default function buildEpisode(T: typeof THREE, parts: CommuterParts, envMap: THREE.Texture, floorY: number, commuter: ReturnType<typeof buildOpeningCommuter>, runs?: readonly Run[], stageCommuter?: StageCommuter, station?: { bundle: StationBundle; nodeZ: ReadonlyMap<string, number> }) {
  const lead = openingLead(T, parts, commuter);
  const recognition = b4Recognition(T, commuter, stageCommuter);
  const payoff = platformPayoff(T, commuter);
  const shaft = runs && shaftCues(T, parts, envMap, commuter, runs, lead.release);
  const gloveDetour = station && b1Glove(T, parts, envMap, station.bundle, station.nodeZ);
  const owner = buildCommuter(T, parts, envMap, 0x38756c, 0x40394c);
  owner.root.name = "episode-fruit-owner";
  // Keep the shoes and bag clear of the B1 guide strip and the overhead sign sightline.
  owner.root.position.set(-38.40, floorY, -196.27);
  owner.root.rotation.y = -1.66;
  owner.chest.rotation.y = 0.26;
  owner.head.rotation.set(0.10, 0.68, 0, "YXZ");
  const { hand } = owner.limbs[0]!;
  const { ankle } = owner.limbs[1]!;
  const shoeRest = ankle.rotation.x;
  const bag = new T.Group();
  bag.name = "episode-bag";
  const bagMat = new T.MeshStandardMaterial({ color: 0xc8a679, roughness: 1, envMap, envMapIntensity: 0.65 });
  const peel = new T.MeshStandardMaterial({ color: 0xff8418, roughness: 0.8, envMap, envMapIntensity: 0.65 });
  const leafMat = new T.MeshStandardMaterial({ color: 0x416724, roughness: 0.9 });
  const bagParts: THREE.BufferGeometry[] = [];
  const panel = (w: number, h: number, d: number, x: number, y: number, z: number) => {
    const geometry = new RoundedBoxGeometry(w, h, d, 1, 0.008);
    bagParts.push(geometry);
    const mesh = new T.Mesh(geometry, bagMat);
    mesh.position.set(x, y, z);
    bag.add(mesh);
  };
  panel(0.29, 0.023, 0.19, 0, -0.18, 0);
  panel(0.29, 0.25, 0.018, 0, -0.055, -0.095);
  panel(0.29, 0.14, 0.018, 0, -0.108, 0.095);
  for (const side of [-1, 1]) panel(0.02, 0.2, 0.19, side * 0.137, -0.083, 0);
  panel(0.255, 0.07, 0.158, 0, -0.069, 0);
  // Hang the basket under the grip, with its low rim facing the guide.
  const kneeY = owner.root.getObjectByName("knee")!.getWorldPosition(new T.Vector3()).y;
  owner.root.add(bag);
  const gripPosition = owner.root.worldToLocal(hand.getWorldPosition(new T.Vector3()));
  const drop = gripPosition.y - (kneeY - floorY - 0.008);
  bag.position.copy(gripPosition).y -= drop;
  bag.rotation.y = Math.PI - owner.root.rotation.y;
  const handlePath = new T.CurvePath<THREE.Vector3>();
  const leftShoulder = new T.Vector3(-0.132, drop - 0.09, 0);
  const rightShoulder = new T.Vector3(0.132, drop - 0.09, 0);
  handlePath.add(new T.LineCurve3(new T.Vector3(-0.132, -0.015, 0), leftShoulder));
  handlePath.add(new T.QuadraticBezierCurve3(leftShoulder, new T.Vector3(0, drop + 0.09, 0), rightShoulder));
  handlePath.add(new T.LineCurve3(rightShoulder, new T.Vector3(0.132, -0.015, 0)));
  const handle = new T.TubeGeometry(handlePath, 24, 0.010, 5);
  bagParts.push(handle);
  bag.add(new T.Mesh(handle, bagMat));
  const bagCorners = propCorners(T, bag);

  const radius = 0.047;
  const orangeGeometry = new T.SphereGeometry(radius, 18, 12);
  const leafGeometry = new T.SphereGeometry(1, 8, 5);
  const oranges = ([[-0.064, 0.012, 0.049], [0.045, 0.004, 0.046], [-0.026, 0.003, -0.044]] as const).map(([x, y, z], i) => {
    const fruit = new T.Mesh(orangeGeometry, peel);
    fruit.position.set(x, y, z);
    fruit.scale.y = 0.84;
    const leaf = new T.Mesh(leafGeometry, leafMat);
    leaf.position.set(0.013, radius * 0.94, 0);
    leaf.scale.set(0.028, 0.006, 0.011);
    leaf.rotation.z = i === 1 ? 0.35 : -0.48;
    fruit.add(leaf);
    bag.add(fruit);
    return fruit;
  });
  const orange = oranges[0]!;
  orange.name = "episode-tangerine";

  const lip = bag.localToWorld(new T.Vector3(0.107, -0.047, 0.118));
  const start = orange.getWorldPosition(new T.Vector3());
  const spill = bag.localToWorld(new T.Vector3(-0.20, 0.085, -0.015));
  const impact = bag.localToWorld(new T.Vector3(-0.29, 0, -0.14)).setY(floorY + radius);
  const shoe = ankle.localToWorld(new T.Vector3(0, 0, 0.18));
  const end = shoe.clone().setY(floorY + radius);
  end.addScaledVector(impact.clone().sub(end).normalize(), radius + 0.015);
  const rollAxis = new T.Vector3().crossVectors(new T.Vector3(0, 1, 0), end.clone().sub(impact)).normalize()
    .applyAxisAngle(new T.Vector3(0, 1, 0), -owner.root.rotation.y);
  const smooth = T.MathUtils.smoothstep;
  let elapsed: number | undefined;
  let turn = 0;
  let audio: SceneContext["audio"];
  return {
    root: owner.root,
    rider: shaft?.rider,
    gloveDetour,
    rideCue(position: THREE.Vector3, riding: boolean) { return shaft?.approach(position, riding); },
    approach(position: THREE.Vector3) {
      lead.approach(position);
      if (payoff.approach(position)) recognition.finish();
      else recognition.approach(position);
    },
    visitUpperBody(visit: VisitUpperBody, instance: number) {
      owner.visitUpperBody(visit, instance);
      visit(bagCorners, bag.matrixWorld, instance);
    },
    swatTarget(position: THREE.Vector3) {
      const ahead = lip.x - position.x;
      if (elapsed !== undefined || Math.abs(position.y - floorY) > 0.3 || ahead < -0.025 || ahead > 0.09 || Math.abs(position.z - lip.z) > 0.14) return null;
      return lip.clone();
    },
    startSwat(position: THREE.Vector3, output?: SceneContext["audio"]) {
      elapsed = 0;
      const local = owner.root.worldToLocal(position.clone());
      turn = Math.atan2(local.x, local.z);
      audio = output;
      const strikeYaw = Math.atan2(position.x - lip.x, position.z - lip.z);
      return (avatar: THREE.Object3D, _position: THREE.Vector3, seconds: number) => {
        const turnWeight = smooth(seconds, 0, 0.18) * (1 - smooth(seconds, 0.75, 0.94));
        const heading = strikeYaw - avatar.rotation.y;
        avatar.rotation.y += Math.atan2(Math.sin(heading), Math.cos(heading)) * turnWeight;
        return smooth(seconds, 0.14, 0.40) * (1 - smooth(seconds, 0.70, 0.94));
      };
    },
    update(dt: number, stationAudio?: SceneContext["audio"]) {
      lead.update(dt, stationAudio);
      shaft?.update(dt, stationAudio);
      recognition.update(dt, stationAudio);
      payoff.update(dt);
      gloveDetour?.update(dt);
      if (elapsed === undefined || elapsed >= 3.5) return;
      const previous = elapsed;
      elapsed = Math.min(3.5, elapsed + dt);
      if (elapsed >= 0.52) {
        if (orange.parent === bag) owner.root.attach(orange);
        const fall = T.MathUtils.clamp((elapsed - 0.52) / 0.36, 0, 1);
        const travel = 1 - (1 - T.MathUtils.clamp((elapsed - 0.88) / 0.88, 0, 1)) ** 2;
        const p = fall < 0.42
          ? start.clone().lerp(spill, 1 - (1 - fall / 0.42) ** 2)
          : spill.clone().lerp(impact, (fall - 0.42) / 0.58);
        p.y = fall < 0.42 ? p.y : T.MathUtils.lerp(spill.y, impact.y, ((fall - 0.42) / 0.58) ** 2);
        p.lerp(end, travel);
        orange.position.copy(owner.root.worldToLocal(p));
        orange.quaternion.setFromAxisAngle(rollAxis, travel * impact.distanceTo(end) / radius);
      }
      if (previous < 0.88 && elapsed >= 0.88 && audio) playTileThump(audio);
      const foot = smooth(elapsed, 1.43, 1.67) * (1 - smooth(elapsed, 1.74, 1.86));
      // Lift the toe from the standing pose so the shoe never snaps when the chain starts.
      ankle.rotation.x = shoeRest - 0.10 * foot;
      const look = smooth(elapsed, 1.76, 2.90);
      owner.chest.rotation.y = T.MathUtils.lerp(0.26, turn * 0.33, look);
      owner.chest.rotation.x = 0.24 * look;
      owner.head.rotation.y = T.MathUtils.lerp(0.68, turn * 0.67, look);
      owner.head.rotation.x = T.MathUtils.lerp(0.10, 0.55, look);
      bag.position.copy(owner.root.worldToLocal(hand.getWorldPosition(gripPosition))).y -= drop;
    },
    dispose() {
      shaft?.dispose();
      gloveDetour?.dispose();
      owner.root.removeFromParent();
      owner.dispose();
      for (const geometry of bagParts) geometry.dispose();
      orangeGeometry.dispose();
      leafGeometry.dispose();
      bagMat.dispose();
      peel.dispose();
      leafMat.dispose();
    },
  };
}

function playTileThump({ context, destination }: NonNullable<SceneContext["audio"]>): void {
  const time = context.currentTime;
  const tap = context.createOscillator(), gain = context.createGain();
  tap.type = "triangle";
  tap.frequency.setValueAtTime(240, time);
  tap.frequency.exponentialRampToValueAtTime(72, time + 0.045);
  gain.gain.setValueAtTime(0.19, time);
  gain.gain.exponentialRampToValueAtTime(0.001, time + 0.085);
  tap.connect(gain).connect(destination);
  tap.start(time);
  tap.stop(time + 0.09);
}
