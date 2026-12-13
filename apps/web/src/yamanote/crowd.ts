import * as T from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { contactShadow } from "../explorer/contactShadow.ts";
import { footTraffic } from "./footTraffic.ts";
import { courtStart, marketAt, monumentAt, type Passage } from "./passage.ts";

type Role = "walk" | "luggage" | "phone" | "talk" | "machine" | "sit";
const { smoothstep } = T.MathUtils;

// The commuter GLBs use rigid pieces with joint-local origins. Bake their
// palette into vertices and give each piece one bone. A dressed traveller
// then takes one draw per pass, including their hands, face and belongings.
function outfit(source: T.Group, role: Role, tint: number) {
  const joints = ["body", "head"];
  for (const s of ["l", "r"])
    for (const part of ["thigh", "shin", "foot", "upper_arm", "forearm"]) joints.push(part + "_" + s);
  const origins = joints.map((name) => source.getObjectByName("VIS_" + name)!.position);
  const pieces: T.BufferGeometry[] = [];
  function add(joint: number, geo: T.BufferGeometry, color: T.Color) {
    const n = geo.getAttribute("position").count;
    const colors = new Float32Array(3 * n),
      indices = new Uint16Array(4 * n),
      weights = new Float32Array(4 * n);
    for (let i = 0; i < n; i++) {
      color.toArray(colors, 3 * i);
      indices[i * 4] = joint;
      weights[i * 4] = 1;
    }
    geo.deleteAttribute("uv");
    geo.setAttribute("color", new T.BufferAttribute(colors, 3));
    geo.setAttribute("skinWeight", new T.BufferAttribute(weights, 4));
    geo.setAttribute("skinIndex", new T.BufferAttribute(indices, 4));
    pieces.push(geo);
  }
  joints.forEach((name, index) => {
    source.getObjectByName("VIS_" + name)!.traverse((node) => {
      if (!(node instanceof T.Mesh)) return;
      const mat = node.material as T.MeshStandardMaterial;
      if ((role === "sit" || role === "luggage") && mat.name.endsWith("_carry")) return;
      const geometry = node.geometry.clone() as T.BufferGeometry;
      geometry.translate(...origins[index]!.toArray());
      add(index, geometry, tint && mat.name.endsWith("_outer") ? new T.Color(tint) : mat.color);
    });
  });
  function box(
    joint: number,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    color: number,
    pitch = 0,
  ) {
    const origin = origins[joint]!;
    const part = new T.BoxGeometry(w, h, d).rotateX(pitch).translate(x + origin.x, y + origin.y, z + origin.z);
    add(joint, part, new T.Color(color));
  }
  const scale = origins[1]!.y / 1.437;
  for (const side of [-1, 1]) {
    box(1, side * 0.033 * scale, 0.135 * scale, -0.084 * scale, 0.016, 0.009, 0.009, 0x392b28);
    box(1, side * 0.034 * scale, 0.156 * scale, -0.082 * scale, 0.034, 0.005, 0.01, 0x58392e);
  }
  box(1, 0, 0.113 * scale, -0.089 * scale, 0.018, 0.022, 0.015, 0xd39976);
  box(1, 0, 0.088 * scale, -0.08 * scale, 0.031, 0.005, 0.009, 0x965f53);

  if (role === "phone" || role === "sit") {
    const hand = joints.indexOf("forearm_r");
    box(hand, 0.025, -0.3 * scale, -0.054, 0.079, 0.155, 0.013, 0x20232e, -2.65);
    box(hand, 0.025, -0.296 * scale, -0.061, 0.068, 0.133, 0.005, 0xbce9fe, -2.65);
  }
  if (role === "luggage") {
    // The wheels stay on the tile while the traveller's hips move.
    joints.push("case");
    origins.push(new T.Vector3());
    const k = joints.length - 1;
    box(k, -0.255, 0.324, 0.397, 0.34, 0.531, 0.227, tint || 0x2f6571, -0.17);
    for (const s of [-1, 1]) {
      box(k, -0.255 + s * 0.062, 0.66, 0.214, 0.015, 0.432, 0.017, 0xc0bcb1, -0.38);
      for (const end of [-1, 1]) box(k, -0.255 + s * 0.135, 0.044, 0.437 + end * 0.065, 0.053, 0.083, 0.062, 0x202123);
    }
    box(k, -0.255, 0.858, 0.135, 0.164, 0.027, 0.028, 0x24252c);
    for (let i = -2; i <= 2; i++) box(k, -0.255 + i * 0.063, 0.341, 0.508, 0.018, 0.435, 0.015, 0x90a39e, -0.17);
    box(k, -0.154, 0.495, 0.494, 0.076, 0.059, 0.012, 0xf2b63b, -0.17);
  }
  const geometry = mergeGeometries(pieces)!;
  return () => {
    const mesh = new T.SkinnedMesh(geometry, new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.84 }));
    const bones = joints.map((name, i) => {
      const bone = new T.Bone();
      bone.name = name;
      bone.position.copy(origins[i]!);
      mesh.add(bone);
      return bone;
    });
    const part = (name: string) => bones[joints.indexOf(name)]!;
    const limbs = ["l", "r"].map((side) => {
      const thigh = part("thigh_" + side),
        shin = part("shin_" + side),
        foot = part("foot_" + side);
      const arm = part("upper_arm_" + side),
        elbow = part("forearm_" + side);
      thigh.attach(shin);
      shin.attach(foot);
      arm.attach(elbow);
      return { thigh, shin, foot, arm, elbow };
    });
    mesh.bind(new T.Skeleton(bones));
    mesh.boundingSphere = new T.Sphere(new T.Vector3(0, 0.88, 0), 1.25);
    return { mesh, limbs, head: part("head"), roller: role === "luggage" ? part("case") : null };
  };
}

export function arcadeCrowd(
  models: T.Group[],
  hall: T.Group,
  layout: Passage,
  day: boolean,
  low: boolean,
  footstep: (distance: number, pan: number, pitch: number) => void,
) {
  const flow = footTraffic(day, low);
  const shadow = contactShadow(0.54, 0.74);
  const group = new T.Group();
  let sinceMeow = Infinity;
  const service = [0, 0, 0, 0];
  const clothes = new Map<string, ReturnType<typeof outfit>>();
  const coats = [0x315965, 0x98462c, 0xdbc194, 0x384253, 0x5a3952, 0x64806a];
  function passenger(id: number, role: Role) {
    const variant = (id * 5 + (day ? 1 : 3)) % models.length;
    const dye = Math.floor(id / models.length) % 2 ? coats[(variant + 2) % coats.length]! : 0;
    const key = [variant, role, dye].join("/");
    if (!clothes.has(key)) clothes.set(key, outfit(models[variant]!, role, dye));
    const { mesh, head, limbs, roller } = clothes.get(key)!();
    const root = new T.Group();
    root.name = "B1-" + role;
    const foot = shadow.clone();
    foot.scale.set(0.81, 1, 1.18);
    root.add(mesh, foot);
    group.add(root);

    function animate(time: number, phase: number, speed: number, interest: number) {
      const beat = time + id * 1.91;
      const moving = smoothstep(speed, 0, 0.94);
      const sit = role === "sit",
        phone = sit || role === "phone";
      const gesture = id % 3 === 0 ? 0.15 : 0.55 + 0.37 * Math.sin(beat * 1.64);
      const reach = role === "machine" ? 0.58 + 0.42 * Math.sin(beat * 2.08) : interest * gesture;
      const gaze = phone ? -0.48 : -0.22 * reach;
      head.rotation.y = (phone ? 0.24 : 0) + 0.24 * Math.sin(beat * 0.87) * (phone ? 0.22 : 1);
      head.rotation.x = gaze + 0.047 * Math.sin(beat * 2.19);
      mesh.position.y = sit ? 0.535 - limbs[0]!.thigh.position.y : -0.052 * moving * Math.cos(phase) ** 2;
      if (roller) roller.position.y = -mesh.position.y;
      for (const [i, { thigh, shin, foot, arm, elbow }] of limbs.entries()) {
        const a = phase + i * Math.PI;
        const stride = Math.cos(a) * moving,
          lift = Math.max(0, -Math.sin(a)) * moving;
        thigh.rotation.x = sit ? 1.52 : 0.36 * stride + 0.23 * lift;
        shin.rotation.x = sit ? -1.64 : -0.58 * lift - 0.04 * moving;
        foot.rotation.x = -thigh.rotation.x - shin.rotation.x - 0.24 * lift;
        arm.rotation.x = -0.27 * stride + 0.039 * Math.sin(beat * 1.71 + i);
        elbow.rotation.x = 0.17 + 0.1 * moving;
        if (i === 1) {
          if (roller) {
            arm.rotation.x = -0.38;
            elbow.rotation.x = 0.075;
          } else if (phone) {
            arm.rotation.x = 0.49 + 0.07 * Math.cos(beat);
            arm.rotation.z = 0.43;
            elbow.rotation.x = 1.65;
          } else {
            arm.rotation.x += reach * 0.89;
            elbow.rotation.x += reach * 0.62 + (role === "talk" ? 0.79 + 0.52 * Math.sin(beat * 2.51) : 0);
          }
        }
      }
      // Warm spill from a shop or a kitchen falls off in the walking lane.
      const lane = Math.abs(root.position.x),
        depth = -root.position.z;
      const spill =
        depth < courtStart
          ? smoothstep(lane, 3.5, 6.5)
          : (1 - smoothstep(lane, 3.8, 6.4)) * (1 - smoothstep(Math.abs(depth - marketAt), 4, 6));
      const light = 1.18 + 0.17 * Math.cos((depth * Math.PI) / 2);
      mesh.material.color.setRGB(light + spill * 0.77, light + spill * 0.18, light - spill * 0.2);
    }
    let attention = 0;
    function frame(camera: T.Vector3, cat: T.Vector3, dt: number) {
      // A third-person camera can back into a passing commuter. Fade only
      // the people between the lens and the cat, never the shop or a pier.
      const x = camera.x - cat.x,
        z = camera.z - cat.z;
      const dx = root.position.x - cat.x,
        dz = root.position.z + layout.bottom - cat.z;
      // A meow draws glances in a small wave. Only people close enough to
      // see the cat turn, and necks stay within a comfortable range.
      const distance = Math.hypot(dx, dz);
      const bearing = Math.atan2(dx, dz) - root.rotation.y;
      const angle = Math.atan2(Math.sin(bearing), Math.cos(bearing));
      const elapsed = sinceMeow - (id % 5) * 0.082;
      const heard = elapsed > 0 && elapsed < 1.55 + 0.17 * (id % 4);
      const nearby = 1 - smoothstep(distance, 1.1, heard ? 6.8 : 2.7);
      const glance = nearby * (heard ? 1 : 0.52) * (1 - smoothstep(Math.abs(angle), 1.28, 2.14));
      attention = T.MathUtils.damp(attention, glance, 5.2, dt);
      head.rotation.y = T.MathUtils.lerp(head.rotation.y, T.MathUtils.clamp(angle, -1, 1), attention);
      head.rotation.x = T.MathUtils.lerp(head.rotation.x, -Math.atan2(1.3, Math.max(1.65, distance)), attention);
      const t = T.MathUtils.clamp((x * dx + z * dz) / Math.max(0.001, x * x + z * z), 0, 1);
      const clearance = Math.hypot(dx - x * t, dz - z * t);
      const opacity = smoothstep(clearance, 0.26, 0.78);
      if (mesh.material.transparent !== opacity < 1) {
        mesh.material.transparent = opacity < 1;
        mesh.material.needsUpdate = true;
      }
      mesh.material.opacity = opacity;
      mesh.visible = opacity > 0.05;
      foot.visible = mesh.visible;
    }
    return { root, animate, frame };
  }
  const walkers = flow.people.map((p) => passenger(p.id, p.id < 33 && p.id % 6 === 1 ? "luggage" : "walk"));
  const waiting: ReturnType<typeof passenger>[] = [];
  function place(role: Role, x: number, depth: number, angle: number) {
    const actor = passenger(60 + waiting.length, role);
    actor.root.position.set(x, 0, -depth);
    actor.root.rotation.y = angle;
    waiting.push(actor);
    layout.blocks.push({ x, z: layout.bottom - depth, w: 0.45, d: 0.44 });
  }
  for (const s of [-1, 1]) {
    place("machine", s * 5.39, 12.5 + s * 1.077, (-s * Math.PI) / 2);
    place("sit", s * 11.59, s > 0 ? 54.7 : 50.33, (s * Math.PI) / 2);
    if (!low) place("machine", s * 10.84, s < 0 ? 44.4 : 59.6, (-s * Math.PI) / 2);
  }
  const s = day ? -1 : 1;
  place("talk", s * 1.55, monumentAt - 2.95, -s * 0.86);
  place("phone", s * 2.23, monumentAt - 2.2, s * 2.32);
  const lastSteps = flow.people.map((p) => Math.floor(p.stride / Math.PI));
  return {
    travellers: flow.people.map((p) => p.position),
    service,
    meow() {
      if (group.parent) sinceMeow = 0;
    },
    update(dt: number, seconds: number, cat: T.Vector3, doors: boolean, yaw: number, camera: T.Vector3) {
      // Hidden descendants still update their world matrices in Three.
      // Keep the B1 rigs off the platform's scene graph until the stairs.
      if (cat.z >= layout.lip + 4) {
        if (group.parent) group.removeFromParent();
        return;
      }
      if (!group.parent) hall.add(group);
      flow.update(dt, cat.x, cat.z - layout.bottom, doors);
      sinceMeow += dt;
      service.fill(0);
      for (const [i, p] of flow.people.entries()) {
        const actor = walkers[i]!;
        const strike = Math.floor(p.stride / Math.PI);
        if (strike !== lastSteps[i]) {
          lastSteps[i] = strike;
          const dx = p.position.x - cat.x,
            dz = p.position.z + layout.bottom - cat.z;
          const distance = Math.hypot(dx, dz, cat.y + layout.drop);
          if (distance < 5.5)
            footstep(
              distance,
              (dx * Math.cos(yaw) - dz * Math.sin(yaw)) / Math.max(1, distance),
              0.81 + (p.id % 6) * 0.07,
            );
        }
        if (p.interest > 0.01 && Math.abs(p.position.z + marketAt) < 3) {
          const counter = (p.position.x < 0 ? 0 : 2) + (p.position.z < -marketAt ? 1 : 0);
          service[counter] = Math.max(service[counter]!, p.interest);
        }
        actor.root.position.copy(p.position);
        actor.root.rotation.y = p.yaw;
        actor.animate(seconds, p.stride, p.speed, p.interest);
        actor.frame(camera, cat, dt);
      }
      for (const actor of waiting) {
        actor.animate(seconds, 0, 0, 0);
        actor.frame(camera, cat, dt);
      }
    },
  };
}
