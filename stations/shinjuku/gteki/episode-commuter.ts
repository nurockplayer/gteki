import type * as THREE from "three";
import type { StationScene } from "@gteki/scene-api";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import type { buildCrowd } from "../../ikebukuro/scene/crowd.ts";

type CommuterParts = ReturnType<typeof buildCrowd>["commuterParts"];
type VisitUpperBody = Parameters<NonNullable<StationScene["forEachCommuterUpperBody"]>>[0];

export function propCorners(T: typeof THREE, prop: THREE.Group) {
  const bounds = new T.Box3();
  for (const child of prop.children as THREE.Mesh[]) {
    child.geometry.computeBoundingBox();
    child.updateMatrix();
    bounds.union(child.geometry.boundingBox!.clone().applyMatrix4(child.matrix));
  }
  const { min, max } = bounds;
  return [min.x, max.x].flatMap(x => [min.y, max.y].flatMap(y => [min.z, max.z].map(z => new T.Vector3(x, y, z))));
}

export function buildCommuter(T: typeof THREE, parts: CommuterParts, envMap: THREE.Texture, jacket: number, trousers: number, holdingMat = false) {
  const { geo, THIGH_X, THIGH_DY, L_THIGH, L_SHIN, ANKLE_H, CHEST_DY, SHOULDER_X, SHOULDER_DY,
    L_UPPER_ARM, L_FOREARM, HEAD_PIVOT_DY, HEAD_SCALE } = parts;
  const material = (color: number) => new T.MeshStandardMaterial({ color, envMap, envMapIntensity: 0.7, roughness: 0.88, vertexColors: true });
  const coat = material(jacket), legs = material(trousers), skin = material(0xc69374), hair = material(0x282425), shoes = material(0x393833);
  const root = new T.Group();
  root.userData.gteki_role = "character";
  const pivot = (parent: THREE.Group, name: string, x: number, y: number, z = 0) => {
    const joint = new T.Group();
    joint.name = name;
    joint.position.set(x, y, z);
    parent.add(joint);
    return joint;
  };
  const part = (joint: THREE.Group, geometry: THREE.BufferGeometry, mat: THREE.Material) => joint.add(new T.Mesh(geometry, mat));

  const rearThighPitch = 0.32;
  const hipY = holdingMat
    ? 0.058 - THIGH_DY + L_THIGH * Math.cos(rearThighPitch)
    : ANKLE_H - THIGH_DY + (L_THIGH + L_SHIN) * Math.cos(0.32);
  const hips = pivot(root, "hips", 0, hipY);
  const chest = pivot(hips, "chest", 0, CHEST_DY);
  chest.rotation.order = "YXZ";
  chest.rotation.x = holdingMat ? 0.58 : 0;
  part(chest, geo.torso, coat);
  const head = pivot(chest, "head", 0, HEAD_PIVOT_DY);
  head.rotation.set(holdingMat ? 0.04 : 0.15, holdingMat ? -0.18 : 0, 0);
  head.scale.setScalar(HEAD_SCALE);
  part(head, geo.head, skin);
  part(head, geo.hair0, hair);
  const limbs = ([-1, 1] as const).map(side => {
    // Support the pose on the rear knee and toes and the forward flat sole.
    const rear = holdingMat && side < 0;
    const thighPitch = holdingMat ? (rear ? rearThighPitch : -1.584) : -0.32;
    const shinPitch = holdingMat ? (rear ? 1.87 : 0) : 0.32;
    const hip = pivot(hips, "thigh", side * THIGH_X, THIGH_DY);
    hip.rotation.set(thighPitch, rear ? 0.55 : 0, 0, "YXZ");
    part(hip, geo.thigh, legs);
    const knee = pivot(hip, "knee", 0, -L_THIGH);
    knee.rotation.x = shinPitch - thighPitch;
    part(knee, geo.shin, legs);
    const ankle = pivot(knee, "shoe", 0, -L_SHIN);
    ankle.rotation.x = (rear ? 0.88 : 0) - shinPitch;
    part(ankle, geo.shoe, shoes);

    const shoulder = pivot(chest, "shoulder", side * SHOULDER_X, SHOULDER_DY);
    shoulder.rotation.x = holdingMat ? (rear ? -1.04 : -0.97) : (side < 0 ? -0.48 : -0.06);
    shoulder.rotation.z = holdingMat ? side * 0.12 : 0;
    part(shoulder, geo.upperArm, coat);
    const elbow = pivot(shoulder, "elbow", 0, -L_UPPER_ARM);
    elbow.rotation.x = holdingMat ? (rear ? -0.62 : -0.71) : (side < 0 ? -0.07 : -0.19);
    part(elbow, geo.foreArm, coat);
    const hand = pivot(elbow, "hand", 0, -L_FOREARM);
    if (holdingMat) hand.rotation.x = -0.25 - chest.rotation.x - shoulder.rotation.x - elbow.rotation.x;
    part(hand, geo.hand, skin);
    return { hand, ankle, shoulder, elbow };
  });
  const vertices = (geometry: THREE.BufferGeometry) => {
    const position = geometry.getAttribute("position");
    return Array.from({ length: position.count }, (_, i) => new T.Vector3().fromBufferAttribute(position, i));
  };
  const torsoVertices = vertices(geo.torso);
  const headVertices = [...vertices(geo.head), ...vertices(geo.hair0)];
  return {
    root, chest, head, limbs,
    visitUpperBody(visit: VisitUpperBody, instance: number) {
      if (!root.visible) return;
      visit(torsoVertices, chest.matrixWorld, instance);
      visit(headVertices, head.matrixWorld, instance);
    },
    dispose: () => [coat, legs, skin, hair, shoes].forEach(mat => mat.dispose()),
  };
}

export function buildOpeningCommuter(T: typeof THREE, parts: CommuterParts, envMap: THREE.Texture, feet: THREE.Vector3, yaw: number) {
  const commuter = buildCommuter(T, parts, envMap, 0x66533d, 0x333d43, true);
  commuter.root.name = "episode-commuter";
  const { hand: left } = commuter.limbs[0]!, { hand: right } = commuter.limbs[1]!;
  const mat = new T.Group();
  mat.name = "episode-navy-mat";
  const navy = new T.MeshStandardMaterial({ color: 0x283d74, roughness: 1, side: T.DoubleSide });
  const white = new T.MeshBasicMaterial({ color: 0xf7f5ed });
  const fold = [[0.07, -0.06], [0.015, -0.062], [-0.19, -0.044], [-0.215, -0.017],
    [-0.20, 0.02], [-0.10, 0.025], [0.02, 0.053], [0.047, 0.032]] as const;
  const layer = new T.PlaneGeometry(0.43, 1, 12, fold.length - 1);
  const cloth = layer.attributes.position!;
  for (let i = 0; i < cloth.count; i++) {
    const x = cloth.getX(i);
    const [y, z] = fold[Math.floor(i / 13)]!;
    cloth.setXYZ(i, x, y - 0.067 * (1 - (x / 0.215) ** 2) + 0.025 * x / 0.215,
      z + 0.015 * Math.cos(18 * x + y * 5));
  }
  layer.computeVertexNormals();
  const stitch = new RoundedBoxGeometry(0.025, 0.012, 0.009, 1, 0.004);
  mat.add(new T.Mesh(layer, navy));
  for (let i = 0; i < 3; i++) {
    const thread = new T.Mesh(stitch, white);
    thread.name = "mat-stitch";
    const x = 0.036 + i * 0.047;
    const y = -0.146;
    thread.position.set(x, y - 0.067 * (1 - (x / 0.215) ** 2) + 0.025 * x / 0.215,
      0.028 + 0.015 * Math.cos(18 * x + y * 5));
    thread.rotation.z = -Math.PI / 3;
    mat.add(thread);
  }
  mat.position.copy(left.getWorldPosition(new T.Vector3())).lerp(right.getWorldPosition(new T.Vector3()), 0.5);
  mat.position.z += 0.064;
  mat.rotation.x = -0.12;
  mat.scale.set(1.28, 1.04, 1);
  const matCorners = propCorners(T, mat);
  right.attach(mat);
  commuter.root.position.copy(feet);
  commuter.root.rotation.y = yaw;
  return {
    root: commuter.root,
    rig: commuter,
    mat,
    forEachCommuterUpperBody(visit: VisitUpperBody) {
      commuter.visitUpperBody(visit, -2);
      visit(matCorners, mat.matrixWorld, -2);
    },
    dispose() {
      commuter.root.removeFromParent();
      commuter.dispose();
      layer.dispose();
      stitch.dispose();
      navy.dispose();
      white.dispose();
    },
  };
}
