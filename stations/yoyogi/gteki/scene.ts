// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { sceneFromGlbRoles, type OpeningPose, type SceneContext, type StationScene } from "../../../packages/scene-api/src/index.ts";
import { disposePlacement } from "../../shared/catalog-placement.ts";
import { Blocks, Signs, SignSheet, text } from "../../shared/plateau-city/parts.ts";
import { gateReader, platformBay } from "../../shared/plateau-city/platform-finish.ts";
import { stationSky } from "../../shared/yamanote/city.ts";
import { library } from "../scene/library.ts";
import { railway } from "../scene/railway.ts";
import { west } from "../scene/west.ts";

function drawing(ctx: SceneContext) {
  const { THREE: T, quality } = ctx, kit = library(ctx);
  const b = new Blocks(T, "代々木 · 西口"), box = b.box.bind(b);
  const signs = new Signs(new SignSheet(T, quality === "low" ? 1024 : 2048, 4), b, true);
  function board(x: number, y: number, z: number, yaw: number, w: number, h: number,
    ja: string, en: string, kind: "name" | "exit" | "line" = "line") {
    b.at(x, y, z, yaw, () => {
      box(0, 0, 0, w + 0.06, h + 0.06, 0.1, 0x404947, "metal");
      signs.add(ja + en, w, h, 0, 0, 0.053, 0, quality === "low" ? 148 : 230, (g, W, H) => {
        const ink = kind === "line" ? "#ffffff" : "#15221c";
        g.fillStyle = kind === "name" ? "#fffdf2" : kind === "exit" ? "#ffda32" : "#19282c";
        g.fillRect(0, 0, W, H);
        if (kind !== "exit") {
          g.fillStyle = "#7cbe32";
          g.fillRect(0, 0.9 * H, W, 0.1 * H);
        }
        text(g, ja, W / 2, H * 0.325, H * 0.47, ink, "center", W * 0.94, 800);
        text(g, en, W / 2, H * 0.73, H * 0.235, ink, "center", W * 0.95, 600);
      });
    });
  }
  const cube = new T.BoxGeometry(), hidden = new T.MeshBasicMaterial({ side: T.DoubleSide });
  function wall(x: number, y: number, z: number, w: number, h: number, d: number, role = "collider") {
    const volume = new T.Mesh(cube, hidden);
    volume.userData.gteki_role = role;
    volume.visible = false;
    volume.scale.set(w, h, d);
    volume.position.set(x, y, z);
    kit.root.add(volume);
  }
  function floor(left: number, right: number, north: number, south: number, y: number, color = 0xaca99e) {
    const x = (left + right) / 2, z = (north + south) / 2, w = right - left, d = south - north;
    box(x, y - 0.13, z, w, 0.26, d, color, "paving");
    wall(x, y - 0.13, z, w + 0.002, 0.26, d + 0.002, "floor");
  }
  return { ...kit, T, b, box, signs, board, wall, floor };
}
export type Drawing = ReturnType<typeof drawing>;

function hall({ b, box, wall, floor, put, board }: Drawing) {
  const pi = Math.PI, green = 0x317860;
  floor(-20, 12, 5, 12, 0, 0xd8d3bf);
  box(-4, 2.89, 8.5, 32, 0.1, 7, 0xe3ddcd);
  wall(-4, 2.89, 8.5, 32, 0.1, 7, "camera_blocker");
  for (const x of [-12, 4]) b.at(x, 2.84, 8.5, 0, () => platformBay(b, 7, 16));
  // Close the paid passage except at the two 2.4 m stair mouths.
  function lining(x: number, z: number, width: number, yaw = 0) {
    b.at(x, 0, z, yaw, () => {
      box(0, 1.42, 0, width, 2.84, 0.18, 0xe8e4d8, "wallTiles");
      box(0, 0.12, 0, width, 0.24, 0.21, 0x575a53, "stone");
      box(0, 1.83, 0, width, 0.14, 0.21, green);
      for (let i = 1; i < width; i += 2) box(i - width / 2, 1.37, 0, 0.022, 2.74, 0.22, 0x929893);
    });
    wall(x, 1.42, z, yaw ? 0.2 : width, 2.84, yaw ? width : 0.2);
  }
  lining(-14.6, 5, 10.8);
  lining(0, 5, 13.6);
  lining(10.6, 5, 2.8);
  lining(-4, 12, 32);
  lining(12, 8.5, 7, pi / 2);
  for (const x of [-8, 8]) {
    box(x, 2.71, 5, 2.4, 0.27, 0.24, green);
    put("line", x, 0.003, 8.34, 0, 1, 1.3);
    for (const s of [-1, 1]) box(x + 1.31 * s, 1.37, 5.12, 0.21, 2.74, 0.22, green);
    board(x, 6.68, -4.99, 0, 3, 0.48, x < 0 ? "1　山手線 →" : "← 山手線 2　 3 総武線 →", x < 0 ? "Yamanote    Shinjuku" : "Shibuya    /    Chuo–Sobu");

  }
  for (let x = 8; x > -25; x -= 3) put("line", x, 0.005, 8.5, pi / 2);
  put("gate", -13.05, 0, 8.89, pi / 2, 1.5);
  for (const c of [-1.79, -0.97, -0.15, 0.67, 1.79]) {
    b.at(-14, 0, 8.89 - 1.5 * c, pi / 2, () => {
      gateReader(b, Math.abs(c) > 1.7);
      for (const e of [-1, 1]) box(e * 0.182, 0.6, 0, 0.018, 0.16, 1.24, green, "metal");
    });
  }
  // Green ticket window at one end and a short glazed return at the other.
  wall(-14, 1.42, 5.56, 1.94, 2.84, 1.12);
  box(-14, 0.48, 5.56, 1.94, 0.96, 1.12, green);
  box(-14, 1.61, 5.56, 1.91, 1.32, 1.08, 0x698480, "glass");
  box(-14, 2.54, 5.56, 1.94, 0.6, 1.12, green);
  for (const x of [-14.94, -14, -13.06]) box(x, 1.6, 6.08, 0.07, 1.34, 0.08, 0xb8c6bc, "metal");
  box(-14, 0.96, 5.95, 2, 0.07, 0.53, 0x383e3a);
  wall(-14, 0.61, 11.8, 0.14, 1.22, 0.4);
  box(-14, 0.61, 11.8, 0.14, 1.22, 0.4, green);
  for (const x of [-10.49, 4]) board(x, 2.47, 8.5, pi / 2, 4.2, 0.54, "↑　西口　改札", "West Exit    /    Gates", "exit");
  board(-14.9, 2.45, 8.8, -pi / 2, 5.3, 0.62, "改札口　 1・2 山手線　3 総武線", "Ticket gates    /    Yamanote    Chuo–Sobu");
  board(-10.6, 2.49, 8.5, -pi / 2, 4.8, 0.54, "← 1 新宿・池袋　 ↑ 2・3", "Shinjuku & Ikebukuro    /    Shibuya & Local");
  board(-14.79, 2.45, 8.8, pi / 2, 5.3, 0.62, "↑　西口", "West Exit", "exit");
  board(3.89, 2.47, 8.5, -pi / 2, 4.2, 0.54, "←　2・3 番線", "Yamanote    /    Chuo–Sobu");
  for (const x of [-19, -18.15, -17.3]) put("kiosk", x, 0, 5.15);
  board(-18.15, 2.12, 5.2, 0, 2.74, 0.46, "きっぷ", "Tickets");
}

export const openingPose: OpeningPose = {
  position: { x: -3.46, y: 10.68, z: 4 },
  desktop: { heading: 104, distance: 2.25, height: 1.46, pitch: 3, fov: 62, shoulder: 0.18 },
  phone: { heading: 104, distance: 2.55, height: 1.46, pitch: 3, fov: 68, shoulder: 0 },
};

export type YoyogiScene = StationScene & { yoyogi: ReturnType<typeof railway>["yoyogi"] };

export async function buildScene(ctx: SceneContext): Promise<YoyogiScene> {
  const stage = drawing(ctx), { T, root, b, signs } = stage;
  root.name = "代々木 · JY18";
  root.rotation.y = Math.PI / 4;
  root.updateMatrixWorld(true);
  const rail = railway(stage);
  hall(stage);
  west(stage);
  const catStairAt = await stage.build();
  root.add(b.build(), signs.build(), stationSky(true));
  const sun = new T.DirectionalLight(0xfff3dc, 1.55);
  sun.position.set(-12, 18, 8);
  root.add(sun, new T.HemisphereLight(0xf2f9ff, 0xe1cdb5, 1.65));
  for (const x of [-14, 2]) {
    const lamp = new T.PointLight(0xfff3d9, 13, 9);
    lamp.position.set(x, 2.68, 8.5);
    root.add(lamp);
  }
  root.updateMatrixWorld(true);
  return {
    root, ...sceneFromGlbRoles(root), catStairAt,
    spawnPoints: [{ ...openingPose.position, headingDeg: openingPose.desktop.heading, label: "代々木駅 2番線" }],
    environment: { lighting: "scene", envIntensity: 0.38, background: 0xbad9f2, exposure: 1 },
    update: rail.update, yoyogi: rail.yoyogi,
    dispose() {
      rail.dispose();
      root.traverse(o => {
        if (o instanceof T.Sprite) {
          o.material.map?.dispose();
          o.material.dispose();
        }
      });
      disposePlacement(root);
    },
  };
}
