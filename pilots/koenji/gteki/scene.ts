// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { sceneFromGlbRoles, type OpeningPose, type SceneContext, type StationBoarding, type StationScene } from "../../../packages/scene-api/src/index.ts";
import { catalogPart, disposePlacement } from "../../../stations/shared/catalog-placement.ts";
import { placeEquipmentBank } from "../../../stations/shared/equipment-bank.ts";
import { loadCityBackdrop } from "../../../stations/shared/plateau-city/city.ts";
import { Blocks, Signs, SignSheet, text } from "../../../stations/shared/plateau-city/parts.ts";
import { buildShopkeepers } from "../../../stations/ikebukuro/scene/crowd.ts";
import { stationKit } from "../scene/kit.ts";
import { passage } from "../scene/route.ts";
import { hall } from "../scene/hall.ts";
import { cutSouthShells } from "../scene/look-south.ts";
import { railway } from "../scene/railway.ts";
import { rapidLine } from "../scene/rapid-line.ts";
import { rapidCarWalk } from "../scene/rapid-car.ts";

const hallEquipment = {
  high: [
    new URL("../../../assets/library/reserved-kiosk/full/reserved.glb", import.meta.url),
    new URL("../../../assets/library/local-ticket/full/local-ticket.glb", import.meta.url),
    new URL("../../../assets/library/local-ticket/full/charge/local-ticket.glb", import.meta.url),
    new URL("../../../assets/library/local-ticket/full/black/local-ticket.glb", import.meta.url),
    new URL("../../../assets/library/fare-gate/full/fare-gate.glb", import.meta.url),
    new URL("../../../assets/library/fare-gate/full/ic/fare-gate.glb", import.meta.url),
    new URL("../../../assets/library/drink-bank/full/drink-bank.glb", import.meta.url),
    new URL("../../../assets/library/drink-bank/full/sunset/drink-bank.glb", import.meta.url),
    new URL("../../../assets/library/coin-locker/full/coin-locker.glb", import.meta.url),
    new URL("../../../assets/library/fare-adjustment/full/fare-adjustment.glb", import.meta.url),
    new URL("../../../assets/library/staff-window/full/staff-window.glb", import.meta.url),
  ],
  low: [
    new URL("../../../assets/library/reserved-kiosk/mobile/reserved.glb", import.meta.url),
    new URL("../../../assets/library/local-ticket/mobile/local-ticket.glb", import.meta.url),
    new URL("../../../assets/library/local-ticket/mobile/charge/local-ticket.glb", import.meta.url),
    new URL("../../../assets/library/local-ticket/mobile/black/local-ticket.glb", import.meta.url),
    new URL("../../../assets/library/fare-gate/mobile/fare-gate.glb", import.meta.url),
    new URL("../../../assets/library/fare-gate/mobile/ic/fare-gate.glb", import.meta.url),
    new URL("../../../assets/library/drink-bank/mobile/drink-bank.glb", import.meta.url),
    new URL("../../../assets/library/drink-bank/mobile/sunset/drink-bank.glb", import.meta.url),
    new URL("../../../assets/library/coin-locker/mobile/coin-locker.glb", import.meta.url),
    new URL("../../../assets/library/fare-adjustment/mobile/fare-adjustment.glb", import.meta.url),
    new URL("../../../assets/library/staff-window/mobile/staff-window.glb", import.meta.url),
  ],
};

const cityBicycle = {
  high: new URL("../../../assets/library/city-bicycle/full/glb/gteki_city_bicycle.glb", import.meta.url),
  low: new URL("../../../assets/library/city-bicycle/mobile/glb/gteki_city_bicycle.glb", import.meta.url),
};

const vintageRack = {
  high: new URL("../../../assets/library/vintage-rack/full/glb/gteki_vintage_rack.glb", import.meta.url),
  low: new URL("../../../assets/library/vintage-rack/mobile/glb/gteki_vintage_rack.glb", import.meta.url),
};

const recordSign = {
  high: new URL("../../../assets/library/record-sign/full/glb/gteki_record_sign.glb", import.meta.url),
  low: new URL("../../../assets/library/record-sign/mobile/glb/gteki_record_sign.glb", import.meta.url),
};
const recordCase = {
  high: new URL("../../../assets/library/record-case/full/glb/gteki_record_case.glb", import.meta.url),
  low: new URL("../../../assets/library/record-case/mobile/glb/gteki_record_case.glb", import.meta.url),
};
const pubNoren = {
  high: new URL("../../../assets/library/pub-noren/full/glb/gteki_pub_noren.glb", import.meta.url),
  low: new URL("../../../assets/library/pub-noren/mobile/glb/gteki_pub_noren.glb", import.meta.url),
};

export const openingPose: OpeningPose = {
  position: { x: 0, y: -passage[0]!.z, z: 0 },
  desktop: { heading: 0, distance: 2.3, height: 1.35, pitch: 1, fov: 61, shoulder: 0.22 },
  phone: { heading: 0, distance: 2.6, height: 1.35, pitch: 1, fov: 67, shoulder: 0 },
};

function drawing(ctx: SceneContext) {
  const { THREE: T, quality } = ctx, kit = stationKit(ctx), { root } = kit;
  const sheet = new SignSheet(T, quality === "low" ? 1024 : 2048, 4);
  const hidden = new T.MeshBasicMaterial({ side: T.DoubleSide }), cube = new T.BoxGeometry();
  function volume(role: string, x: number, y: number, z: number, w: number, h: number, d: number) {
    const m = new T.Mesh(cube, hidden);
    m.userData.gteki_role = role;
    m.visible = false;
    m.position.set(x, y, z);
    m.scale.set(w, h, d);
    root.add(m);
    return m;
  }
  function wall(x: number, y: number, z: number, w: number, h: number, d: number) {
    return volume("collider", x, y, z, w, h, d);
  }
  function floor(x: number, y: number, z: number, w: number, d: number) {
    volume("floor", x, y - 0.1, z, w + 0.01, 0.2, d + 0.01);
  }
  function section(name: string) {
    const b = new Blocks(T, name), signs = new Signs(sheet, b, true);
    const box = b.box.bind(b);
    function board(x: number, y: number, z: number, yaw: number, w: number, h: number,
      badge: string, ja: string, en: string, color = 0x178445, face = "#19272f") {
      b.at(x, y, z, yaw, () => {
        box(0, 0, 0, w + 0.05, h + 0.05, 0.092, 0x454f55, "metal");
        if (typeof document === "undefined") return;
        signs.add([ja, en, badge, color, face].join("|"), w, h, 0, 0, 0.049, 0, quality === "low" ? 144 : 216, (g, W, H) => {
          const stripe = "#" + color.toString(16).padStart(6, "0"), dark = "#15212b";
          const fg = face === "#19272f" || face === "#087039" ? "#fff" : dark;
          g.fillStyle = face; g.fillRect(0, 0, W, H);
          g.fillStyle = stripe; g.fillRect(0, H * 0.91, W, H * 0.09);
          g.fillRect(0, 0, H * 1.06, H);
          text(g, badge, H * 0.53, H * 0.51, H * (badge.length > 2 ? 0.37 : 0.62), color === 0xffcf24 ? dark : "#fff", "center", H * 0.95, 850);
          text(g, ja, H * 1.22, H * 0.32, H * 0.455, fg, "left", W - H * 1.36, 800);
          text(g, en, H * 1.23, H * 0.71, H * 0.231, fg, "left", W - H * 1.37, 550);
        });
      });
    }
    function hang(x: number, y: number, z: number, width: number, top: number, yaw = 0) {
      b.at(x, y, z, yaw, () => {
        for (const s of [-1, 1]) b.rod(s * width * 0.36, (top - y) / 2, 0, 0.023, top - y, 0x586066);
      });
    }
    function finish() {
      root.add(b.build(), signs.build());
      return b.root;
    }
    return { b, signs, board, hang, box, finish };
  }
  return { T, quality, ...kit, wall, floor, volume, section };
}
export type Drawing = ReturnType<typeof drawing>;

export async function buildScene(ctx: SceneContext): Promise<StationScene> {
  const stage = drawing(ctx), { T, root } = stage;
  root.name = "高円寺 · JB06 / JC07";
  hall(stage);

  const bays = railway(stage);
  const gates = root.userData.rapidGates;
  const line = rapidLine(T);
  root.add(line.group);
  root.userData.rapidLine = line;
  const [catStairAt, city, rack, sign, records, noren, bicycle, inserts] = await Promise.all([
    stage.build(), loadCityBackdrop(ctx), catalogPart(vintageRack[ctx.quality]),
    catalogPart(recordSign[ctx.quality]), catalogPart(recordCase[ctx.quality]), catalogPart(pubNoren[ctx.quality]), catalogPart(cityBicycle[ctx.quality]),
    Promise.all(hallEquipment[ctx.quality].map(url => catalogPart(url))),
  ]);
  const [reserved, ordinary, charge, black, gate, ic, drinks, sunset, locker, fare, counter] = inserts;
  const bay = (x: number) => new T.Matrix4().makeRotationY(Math.PI / 2).setPosition(-5, 0.973, 12.05 - x);
  // Preserve gteki_gate_array_4w1 COL_cabinet dimensions and the original transverse scale.
  const cabinet = (c: number) => {
    const z = 0.005 + c * 1.5;
    stage.wall(-5, 0.46, z, 1.3, 0.92, 0.236 * 1.5);
    return new T.Matrix4().makeRotationY(Math.PI / 2).setPosition(-5, 0, z);
  };
  const machine = (z: number) => new T.Matrix4().makeRotationY(Math.PI / 2).setPosition(-4.99, 0, z);
  stage.wall(-6.28, 1.005, -4.662, 1.52, 2.01, 0.616);
  stage.wall(-5.43, 0.8625, -3.64, 0.62, 1.725, 0.63);
  placeEquipmentBank(root, [
    [reserved!, [bay(0.68), bay(1.72)]],
    [ordinary!, [bay(3.9)]], [charge!, [bay(4.52), bay(5.14)]], [black!, [bay(5.76), bay(6.38)]],
    [gate!, [-1.79, 1.79].map(cabinet)],
    [ic!, [-0.97, -0.15, 0.67].map(cabinet)],
    [drinks!, [-14, 13].map(machine)], [sunset!, [-13, 14].map(machine)],
    [locker!, [new T.Matrix4().makeTranslation(-6.28, 0, -4.97)]],
    [fare!, [new T.Matrix4().makeRotationY(-Math.PI / 2).setPosition(-5.12, 0, -3.64)]],
    [counter!, [new T.Matrix4().makeRotationY(Math.PI / 2).setPosition(-4.57, 0, 3.93)]],
  ]);
  // Feathered contact under the cabinet feet, in one transparent draw. The
  // existing gate sill is 4 mm above the tiles. No walk or collision roles.
  const positions: number[] = [], shades: number[] = [], indices: number[] = [];
  function foot(x: number, z: number, width: number, depth: number, y = 0.002) {
    const start = positions.length / 3;
    for (const [spread, opacity] of [[-0.015, 0.64], [0.055, 0.32], [0.24, 0]] as const) {
      for (const [u, v] of [[-1, -1], [-1, 1], [1, 1], [1, -1]] as const) {
        positions.push(x + u * (width / 2 + spread), y, z + v * (depth / 2 + spread));
        shades.push(0.025, 0.031, 0.042, opacity);
      }
    }
    indices.push(start, start + 1, start + 2, start, start + 2, start + 3);
    for (let i = 0; i < 8; i++) {
      const a = start + i, b = i % 4 === 3 ? a - 3 : a + 1;
      indices.push(a, a + 4, b + 4, a, b + 4, b);
    }
  }
  for (const z of [-2.68, -1.45, -0.22, 1.01, 2.69]) foot(-5, z, 1.3, 0.35, 0.006);
  foot(-5.01, 3.93, 1, 2.12);
  // Ticket counter bases flanking the ATM booth, the booth itself, one base per
  // drinks pair, the coin locker and the fare adjustment machine.
  foot(-4.71, 10.85, 0.58, 2.4);
  foot(-4.575, 9.075, 0.85, 1.15);
  foot(-4.71, 6.8, 0.58, 3.4);
  foot(-4.6045, -13.5, 0.771, 1.996);
  foot(-4.6045, 13.5, 0.771, 1.996);
  foot(-6.28, -4.662, 1.52, 0.616);
  foot(-5.43, -3.64, 0.62, 0.63);
  const contact = new T.BufferGeometry();
  contact.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  contact.setAttribute("color", new T.Float32BufferAttribute(shades, 4));
  contact.setIndex(indices);
  const shadow = new T.Mesh(contact, new T.MeshBasicMaterial({
    vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  }));
  shadow.userData.gteki_shadow = "none";
  root.add(shadow);
  // Mended coat toward the approaching player. south-pal.ts owns the collider.
  rack.position.set(-23.54, 0, 29.3);
  rack.rotation.y = -Math.PI / 2;
  // Second cue for the turn, seen from the gate on desktop: the same rack at the
  // inner corner against the 雑貨 front. south-pal.ts owns the collider.
  const corner = rack.clone();
  corner.position.set(-22.15, 0, 27.18);
  corner.rotation.y = Math.PI;
  // Inside the open west shop, the mended coat faces the back room.
  // pal-vintage.ts owns both west colliders.
  const inside = rack.clone();
  inside.position.set(-32.95, 0, 32.8);
  inside.rotation.y = 0;
  // Beside its door, seen from the street before the turn.
  const outside = rack.clone();
  outside.position.set(-28.1, 0, 33.55);
  outside.rotation.y = Math.PI;
  root.add(rack, corner, inside, outside);
  // Upstairs record shop. pal-records.ts owns the opening, stairs, room and colliders.
  sign.position.set(-23, 0, 38);
  records.position.set(-23, 0.85, 39.75);
  sign.rotation.y = records.rotation.y = -Math.PI / 2;
  root.add(sign, records);
  // Lantern and short curtain over the open pub door on LOOK. look-izakaya.ts owns the shop and its colliders.
  noren.position.set(-23.5, 0, 67.1);
  noren.rotation.y = -Math.PI / 2;
  root.add(noren);
  // Left by customers beside different shops: one or two at a place, against
  // the piers between fronts, and a pair on the corner outside the end rail.
  const parked = [
    [-24.03, 75.1, 184, 0x242529],
    [-27.95, 82.6, 6, 0xb5362e],
    [-24.02, 91.5, 355, 0xd1d5d6],
    [-27.97, 97.1, 176, 0x243c60],
    [-27.93, 99.05, 7, 0xc3c7c9],
    [-23.51, 112.46, 86, 0xc3c7c9],
    [-23.34, 113.17, 97, 0x243c60],
  ] as const;
  const transforms = parked.map(([x, z, degrees]) => {
    const yaw = degrees * Math.PI / 180;
    stage.wall(x, 0.52, z, 0.57, 1.04, 1.85).rotation.y = yaw;
    return new T.Matrix4().makeRotationY(yaw).setPosition(x, 0, z);
  });
  bicycle.traverse(node => {
    if (!(node instanceof T.Mesh)) return;
    const batch = new T.InstancedMesh(node.geometry, node.material, parked.length);
    batch.name = node.material.name;
    transforms.forEach((matrix, i) => batch.setMatrixAt(i, matrix));
    if (batch.name === "bike_frame") {
      node.material.color.set(0xffffff);
      parked.forEach(([, , , color], i) => batch.setColorAt(i, new T.Color(color)));
    }
    root.add(batch);
  });
  const staff = buildShopkeepers(T, [[{ position: new T.Vector3(-5.24, 0, 4.18), yaw: Math.PI / 2, accent: "#244550" }]]);
  root.add(...staff.meshes);
  root.add(new T.HemisphereLight(0xf2f8ff, 0xd9c6b4, 1.56));
  const sun = new T.DirectionalLight(0xfff0d9, 1.64);
  sun.position.set(-6, 14, 10);
  root.add(sun);
  for (const x of ctx.quality === "low" ? [-5] : [-5, -23.7]) {
    const lamp = new T.PointLight(x === -5 ? 0xfff4e2 : 0xffefd3, x === -5 ? 24 : 14, 8, 2);
    lamp.position.set(x === -5 ? -3.65 : x, x === -5 ? 3.28 : 6.05, 0);
    root.add(lamp);
  }
  root.updateMatrixWorld(true);
  const roles = sceneFromGlbRoles(root);
  // The platform-4 car's walkable floor and colliders: classified with the station's own, but not saved in its tree.
  const car = rapidCarWalk(T);
  roles.walkable.push(...car.walkable);
  roles.colliders.push(...car.colliders);
  // The stainless sides need an environment to reflect, on both tiers: the Explorer lights the scene with a
  // probe on low quality. Built only when the station becomes playable, before the bodies load (#2769).
  let envTarget: { texture: InstanceType<typeof T.Texture>; dispose(): void } | undefined, disposed = false;
  async function reflectEnv() {
    const { nativeRenderer } = await import("../../../stations/shared/nativeEnvironment.ts");
    const native = nativeRenderer(ctx.renderer);
    if (!native) return undefined;
    const { roomEnvironment } = await import("../../../stations/shared/plateau-city/room-env.ts");
    if (disposed) return undefined; // Left while it was loading: nothing would release the target.
    envTarget = roomEnvironment(native);
    return envTarget.texture;
  }
  const shown: Record<number, number> = { 3: -1, 4: -1 };
  city.root.userData.gteki_street_surface = true;
  root.add(city.root);
  cutSouthShells(T, city.root);
  return {
    root, ...roles, catStairAt,
    carryWalker: root.userData.rapidGates.carryWalker,
    /** The fully open door a walker can board through, in station ENU, from the rapid line's own door state. */
    boardingAt(p: { x: number; y: number; z: number }) {
      const hit = line.boardingAt({ x: p.x, y: p.z, z: -p.y });
      return hit && { track: hit.track, door: hit.door.index, car: hit.door.car, service: hit.service };
    },
    /** The door of the platform-4 train whose doors are closed around a walker inside the car, in station ENU. */
    aboardAt(p: { x: number; y: number; z: number }) {
      const hit = line.aboardAt({ x: p.x, y: p.z, z: -p.y });
      return hit && { track: hit.track, door: hit.door.index, car: hit.door.car, service: hit.service };
    },
    /** The platform deck beside a boarded door, in station ENU, facing away from the train. */
    stepOffAt(boarded: StationBoarding) {
      const door = line.doors.find(d => d.track === boarded.track && d.index === boarded.door);
      if (!door) return null;
      const s = door.stepOff;
      return { x: door.x, y: -s.z, z: s.y, headingDeg: (Math.atan2(s.facing.x, -s.facing.z) * 180 / Math.PI + 360) % 360 };
    },
    spawnPoints: [{ ...openingPose.position, headingDeg: 0, label: "高円寺駅 南口" }],
    environment: { lighting: "scene", envIntensity: 0.38, background: 0xbad9f2, exposure: 1 },
    startPlayablePresentation() {
      // Trains load after the station is shown: no train file in the first load.
      reflectEnv().catch(() => undefined).then(env => { if (!disposed) line.load(undefined, env); });
    },
    update(dt, _time, camera) {
      staff.update(dt);
      line.update(_time);
      // Platform doors stay shut until the trains are in the scene, then take their opening on this update.
      for (const t of line.trains) {
        const open = line.ready ? t.open : 0;
        if (shown[t.track] !== open) { shown[t.track] = open; gates.set(t.track, open); }
      }
      // The platform-4 car stands at the stop only while its train does; its doorways stay shut to walking unless open.
      const t4 = line.trains.find(t => t.track === 4)!;
      const standing = line.ready && t4.phase !== "approach" && t4.phase !== "leaving" && t4.phase !== "away";
      car.update(standing, standing && t4.phase === "open" && t4.open === 1);
      if (!camera) return;
      const { x, y, z } = camera.position;
      stage.relief(x, y, z);
      // Door hardware and trains below the skyline are hidden by the viaduct from the enclosed passage.
      const inside = y < 3.8 && Math.abs(z) < 13;
      line.group.visible = !inside;
      for (const bay of bays) bay.visible = !inside;
    },
    dispose() {
      disposed = true;
      car.dispose();
      line.dispose();
      envTarget?.dispose();
      city.dispose(); disposePlacement(root);
    },
  };
}
