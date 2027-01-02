import { platformBay, gateReader, queueMark } from "../../../stations/shared/plateau-city/platform-finish.ts";
import { buildWallVentGrilles, buildOverheadConduitRun } from "../../../stations/shared/station-wear-kit.ts";
import { buildShopkeepers } from "../../../stations/ikebukuro/scene/crowd.ts";
import { sceneFromGlbRoles, type OpeningPose, type SceneContext, type StationScene } from "../../../packages/scene-api/src/index.ts";
import { disposePlacement } from "../../../stations/shared/catalog-placement.ts";
import { Blocks, Signs, SignSheet, text, shopfront, tree, rng, type Draw } from "../../../stations/shared/plateau-city/parts.ts";
import { loadCityBackdrop } from "../../../stations/shared/plateau-city/city.ts";
import { platformTwo } from "../scene/platform-two.ts";
import { stationKit } from "../scene/kit.ts";
import { route } from "../scene/route.ts";
import { DOORS, TRACK, bend, heardAt, lampLit, passAt, type Lamp } from "../scene/train.ts";
import { createTrainSound } from "../../../stations/shinjuku/gteki/train-sound.ts";
import { createStationSound } from "../../../stations/ikebukuro/scene/station-sound.ts";

const start = route[0]!;
export const openingPose: OpeningPose = {
  position: { x: start.x, y: -start.z, z: start.y },
  desktop: { heading: 0, distance: 2.3, height: 1.35, pitch: -2, fov: 58, shoulder: 0.22 },
  phone: { heading: 0, distance: 2.6, height: 1.35, pitch: 0, fov: 66, shoulder: 0 },
};

const pi = Math.PI, bed = TRACK.railTop - 0.265, ink = 0x202e3a, steel = 0x879198, red = 0xc92940;
export async function buildScene(ctx: SceneContext): Promise<StationScene> {
  const { THREE: T } = ctx;
  const [{ root, parts, updateRelief, catStairAt }, city] = await Promise.all([stationKit(ctx), loadCityBackdrop(ctx)]);
  city.root.userData.gteki_street_surface = true;
  root.name = "M03 · 新高円寺";
  const b = new Blocks(T, "M03 architecture"), random = rng(2527);
  const sheet = new SignSheet(T, ctx.quality === "low" ? 1024 : 2048, 4);
  const signs = new Signs(sheet, b), wayfinding = new Signs(sheet, b, true);
  const box = b.box.bind(b);
  const track = new Blocks(T, "M03 track");
  const invisible = new T.MeshBasicMaterial({ side: T.DoubleSide });
  function volume(role: string, x: number, y: number, z: number, w: number, h: number, d: number) {
    const m = new T.Mesh(new T.BoxGeometry(w, h, d), invisible);
    m.userData.gteki_role = role;
    m.visible = false;
    m.matrixAutoUpdate = false;
    m.matrix.copy(b.matrix()).multiply(new T.Matrix4().makeTranslation(x, y, z));
    root.add(m);
  }
  function barrier(x: number, y: number, z: number, w: number, h: number, d: number) {
    volume("collider", x, y, z, w, h, d);
  }
  function board(x: number, y: number, z: number, yaw: number, w: number, h: number,
    badge: string, ja: string, en: string, yellow = false) {
    b.at(x, y, z, yaw, () => {
      box(0, 0, 0, w + 0.07, h + 0.07, 0.1, ink, "metal");
      if (typeof document === "undefined") return;
      const faces = y > 0 || (y === -1.34 && !yellow) ? wayfinding : signs;
      faces.add([badge, ja, en, w, h].join("|"), w, h, 0, 0, 0.053, 0, 220, (g, W, H) => {
        const white = ja.endsWith("改札 ↑");
        const fg = yellow || white ? "#172331" : "#ffffff";
        g.fillStyle = yellow ? "#ffda47" : white ? "#fafaf6" : "#142536"; g.fillRect(0, 0, W, H);
        g.fillStyle = "#e83249"; g.fillRect(0, H * 0.936, W, H * 0.064);
        g.fillStyle = badge === "M03" ? "#df233e" : yellow ? "#142536" : "#f5f6f2";
        g.beginPath(); g.arc(H * 0.48, H * 0.465, H * 0.39, 0, 2 * pi); g.fill();
        text(g, badge, H * 0.48, H * 0.48, H * (badge.length > 1 ? 0.27 : 0.54),
          yellow || badge === "M03" ? "#fff" : "#182838", "center", H * 0.67);
        text(g, ja, H, H * 0.33, H * 0.42, fg, "left", W - H * 1.12);
        text(g, en, H, H * 0.733, H * 0.215, yellow || white ? fg : "#d6e6ed", "left", W - H * 1.12, 550);
      });
    });
  }

  function panel(key: string, x: number, y: number, z: number, yaw: number, w: number, h: number, draw: Draw, frame = 0.05) {
    b.at(x, y, z, yaw, () => {
      box(0, 0, 0, w + frame, h + frame, 0.1, 0xb4babd, "metal");
      if (typeof document !== "undefined") wayfinding.add(key, w, h, 0, 0, 0.053, 0, 220, draw);
    });
  }
  /** A panel plus a named marker carrying its face, so tests can check the wording and facing without a canvas. */
  function landmark(key: string, x: number, y: number, z: number, yaw: number, w: number, h: number, draw: Draw, frame = 0.05) {
    panel(key, x, y, z, yaw, w, h, draw, frame);
    const m = new T.Object3D();
    m.name = "sign " + key.replace("-", " ");
    m.userData.gteki_sign = { key, w, h, draw };
    m.matrixAutoUpdate = false;
    m.matrix.copy(b.matrix()).multiply(new T.Matrix4().makeRotationY(yaw).setPosition(x, y, z));
    root.add(m);
  }
  // Plain lettering and shapes in the station's colours, never a traced logo.
  function operatorTab(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
    g.fillStyle = "#14509a"; g.fillRect(x, y, w, h);
    text(g, "東京メトロ", x + w / 2, y + h * 0.35, Math.min(h * 0.4, w * 0.18), "#fff", "center", w * 0.9);
    text(g, "Tokyo Metro", x + w / 2, y + h * 0.75, Math.min(h * 0.27, w * 0.14), "#fff", "center", w * 0.9, 550);
  }
  function stationRing(g: CanvasRenderingContext2D, x: number, y: number, r: number) {
    g.strokeStyle = "#df233e"; g.lineWidth = r * 0.2;
    g.beginPath(); g.arc(x, y, r * 0.9, 0, 2 * pi); g.stroke();
    text(g, "M", x, y - r * 0.32, r * 0.66, "#172331", "center");
    text(g, "03", x, y + r * 0.32, r * 0.66, "#172331", "center");
  }
  const namePlaque: Draw = (g, W, H) => {
    g.fillStyle = "#fbfbf8"; g.fillRect(0, 0, W, H);
    operatorTab(g, H * 0.08, H * 0.08, H * 0.92, H * 0.3);
    stationRing(g, W - H * 0.29, H * 0.27, H * 0.21);
    text(g, "新高円寺駅", W / 2, H * 0.61, H * 0.36, "#172331", "center", W * 0.92);
    text(g, "Shin-koenji Sta.", W / 2, H * 0.88, H * 0.16, "#172331", "center", W * 0.8, 600);
  };
  // Exit 2: the station name read walking back from the street, flat on the stair lantern's white tile pillar
  // (0.135 m wide face on its outer strip). Upright and stacked: exit 2, 新高円寺駅 written upright, M 03 ring.
  const exit2Station: Draw = (g, W, H) => {
    g.fillStyle = "#fbfbf8"; g.fillRect(0, 0, W, H);
    const bh = H * 0.30;
    g.fillStyle = "#ffda47"; g.fillRect(0, 0, W, bh);
    text(g, "出口", W / 2, bh * 0.25, W * 0.42, "#172331", "center", W * 0.9, 800);
    text(g, "2", W / 2, bh * 0.66, bh * 0.52, "#172331", "center", W * 0.7, 800);
    const name = "新高円寺駅", y0 = H * 0.36, pitch = H * 0.088;
    for (let i = 0; i < name.length; i++) text(g, name[i]!, W / 2, y0 + pitch * (i + 0.5), W * 0.78, "#172331", "center", W * 0.9, 800);
    stationRing(g, W / 2, H * 0.875, W * 0.4);
  };
  // Exit 2: the LOOK street direction read walking out, on one post beside the closed rail line. Upright and
  // stacked from the top: LOOK, ルック商店街, JR 高円寺駅, 方面. Colours follow pilots/koenji. It gives a
  // direction, never says the way ahead is open.
  const exit2Look: Draw = (g, W, H) => {
    g.fillStyle = "#fff8e1"; g.fillRect(0, 0, W, H);
    const bh = H * 0.36;
    g.fillStyle = "#a83456"; g.fillRect(0, 0, W, bh);
    text(g, "LOOK", W / 2, bh * 0.40, W * 0.36, "#fff8e1", "center", W * 0.92, 800);
    text(g, "ルック商店街", W / 2, bh * 0.80, W * 0.15, "#fff8e1", "center", W * 0.94, 800);
    text(g, "JR 高円寺駅", W / 2, H * 0.52, W * 0.135, "#172331", "center", W * 0.94, 800);
    text(g, "方面", W / 2, H * 0.78, W * 0.30, "#172331", "center", W * 0.9, 800);
  };
  const trainPictogram: Draw = (g, W, H) => {
    g.fillStyle = "#1757a6"; g.fillRect(0, 0, W, H);
    g.strokeStyle = "#fff"; g.lineWidth = W * 0.025; g.strokeRect(W * 0.05, H * 0.05, W * 0.9, H * 0.9);
    g.fillStyle = "#fff";
    g.beginPath(); g.roundRect(W * 0.28, H * 0.16, W * 0.44, H * 0.5, W * 0.09); g.fill();
    g.lineWidth = W * 0.05;
    for (const e of [-1, 1]) {
      g.beginPath(); g.moveTo(W * (0.5 + e * 0.1), H * 0.68); g.lineTo(W * (0.5 + e * 0.2), H * 0.85); g.stroke();
    }
    g.fillRect(W * 0.36, H * 0.74, W * 0.28, H * 0.035);
    g.fillStyle = "#1757a6";
    g.fillRect(W * 0.34, H * 0.26, W * 0.32, H * 0.17);
    for (const e of [-1, 1]) { g.beginPath(); g.arc(W * (0.5 + e * 0.13), H * 0.55, W * 0.035, 0, 2 * pi); g.fill(); }
  };
  const liftHeader: Draw = (g, W, H) => {
    g.fillStyle = "#fbfbf8"; g.fillRect(0, 0, W, H);
    operatorTab(g, 0, 0, H * 1.1, H);
    stationRing(g, H * 1.53, H / 2, H * 0.36);
    text(g, "新高円寺駅", H * 2, H * 0.38, H * 0.3, "#172331", "left", H * 1.55);
    text(g, "Shin-koenji Sta.", H * 2, H * 0.76, H * 0.18, "#172331", "left", H * 1.55, 600);
    text(g, "2", H * 3.87, H / 2, H * 0.72, "#172331", "center");
    text(g, "番線 池袋方面", H * 4.14, H * 0.38, H * 0.3, "#172331", "left", W - H * 5.2);
    text(g, "for Ikebukuro", H * 4.14, H * 0.76, H * 0.18, "#172331", "left", W - H * 5.2, 600);
    // Lift car with up and down arrows, beside a wheelchair user.
    const x = W - H, s = H;
    g.fillStyle = "#1757a6"; g.fillRect(x, 0, s, H);
    g.fillStyle = g.strokeStyle = "#fff"; g.lineWidth = s * 0.05;
    g.strokeRect(x + s * 0.1, s * 0.12, s * 0.8, s * 0.76);
    for (const [e, cy] of [[-1, 0.34], [1, 0.66]] as const) {
      g.beginPath(); g.moveTo(x + s * 0.18, s * (cy - e * 0.07)); g.lineTo(x + s * 0.34, s * (cy - e * 0.07));
      g.lineTo(x + s * 0.26, s * (cy + e * 0.08)); g.fill();
    }
    g.beginPath(); g.arc(x + s * 0.55, s * 0.27, s * 0.055, 0, 2 * pi); g.fill();
    g.beginPath(); g.moveTo(x + s * 0.55, s * 0.36); g.lineTo(x + s * 0.55, s * 0.56); g.lineTo(x + s * 0.7, s * 0.56);
    g.lineTo(x + s * 0.77, s * 0.75); g.stroke();
    g.beginPath(); g.arc(x + s * 0.57, s * 0.62, s * 0.15, 0.1 * pi, 1.3 * pi); g.stroke();
  };

  // Filtered grout, alternating stone and the falloff from the overhead strip lights.
  function floor(x: number, y: number, z: number, w: number, d: number) {
    // Overlap adjoining collision surfaces by 1 cm across float32 kit seams.
    volume("floor", x, y - 0.1, z, w + 0.01, 0.2, d + 0.01);
    box(x, y - 0.12, z, w, 0.2, d, 0x535557);
    const nx = Math.ceil(w / 0.56), nz = Math.ceil(d / 0.56), dx = w / nx, dz = d / nz;
    const platform = y === -4 && d === 6.4;
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
      const X = x - w / 2 + (i + 0.5) * dx, Z = z - d / 2 + (j + 0.5) * dz;
      const rim = !i || !j || i === nx - 1 || j === nz - 1;
      let shade = 0.84 + random() * 0.09 + 0.065 * Math.cos((X + 1) * pi / 2);
      if (platform) {
        // Darker in front of the doors and along the walking line, and dimmer towards both ends.
        const door = Math.min(...DOORS.map(c => Math.abs(X - c)));
        shade -= 0.07 * Math.max(0, 1 - door / 1.6) * Math.max(0, 1 - Math.abs(Z - 5.8) / 1.4)
          + 0.05 * Math.max(0, 1 - Math.abs(Z - 7.4) / 0.9) + 0.16 * Math.max(0, (Math.abs(X) - 38) / 22);
        if (random() < 0.04) shade -= 0.06;
      }
      const tint = new T.Color(y === 0 ? 0xb2afa7 : rim ? 0x858689 : 0xadafb2).multiplyScalar(shade);
      box(X, y - 0.01, Z, dx, 0.02, dz, tint.getHex(), "paving");
    }
  }
  function roof(x: number, y: number, z: number, w: number, d: number, finish = 0xb9b8ae, lit = d) {
    volume("camera_blocker", x, y + 0.08, z, w, 0.16, d);
    ceiling(x, y, z, w, d, finish, lit);
  }
  function ceiling(x: number, y: number, z: number, w: number, d: number, finish = 0xb9b8ae, lit = d) {
    box(x, y + 0.08, z, w, 0.16, d, finish);
    for (let i = -w / 2 + 0.2; i < w / 2; i += 0.4)
      box(x + i, y - 0.015, z, 0.02, 0.03, d, 0x838989);
    const n = Math.ceil(w / 4);
    for (let i = 0; i < n; i++) {
      const X = x - w / 2 + (i + 0.5) * w / n;
      box(X, y - 0.06, z, 0.38, 0.12, lit, steel, "metal");
      for (let j = 0; j < Math.ceil(lit / 3); j++) {
        const len = lit / Math.ceil(lit / 3);
        box(X, y - 0.13, z - lit / 2 + (j + 0.5) * len, 0.26, 0.03, len - 0.14, 0xfffaeb, "lit");
      }
    }
  }
  function wall(x: number, y: number, z: number, w: number, h = 3.5, yaw = 0) {
    b.at(x, y, z, yaw, () => {
      barrier(0, h / 2, 0, w, h, 0.18);
      box(0, h / 2, 0, w, h, 0.18, 0xe0ded5, "wallTiles");
      box(0, 0.13, 0, w - 0.008, 0.254, 0.21, 0x445365, "stone");
      box(0, 1.13, 0, w - 0.008, 0.15, 0.2, red);
      box(0, 0.99, 0, w - 0.008, 0.045, 0.2, 0x9e2236);
      box(0, h - 0.14, 0, w - 0.008, 0.274, 0.21, ink);
    });
  }

  function ceramic(x: number, y: number, z: number, yaw: number, w: number, h: number, pale = false) {
    // Small ceramic tiles. A single atlas face per bay keeps grout out of the mesh budget.
    if (typeof document !== "undefined") signs.add("ceramic-" + w + "-" + h + pale, w, h, x, y, z, yaw, 76, (g, W, H) => {
      g.fillStyle = pale ? "#a3a49f" : "#715d54"; g.fillRect(0, 0, W, H);
      const density = pale ? 7 : 9, cols = Math.round(w * density), rows = Math.round(h * density), dx = W / cols, dy = H / rows;
      for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
        g.fillStyle = (pale ? ["#e4e3dc", "#ecebe5", "#e0dfd8"] : ["#b78e7b", "#c29b89", "#bd9584"])[(i * 17 + j * 7 + i * j) % 3]!;
        g.fillRect(i * dx, j * dy, dx - 0.75, dy - 0.75);
      }
    });
  }

  // V01 16:05 establishes the finishes at the stair mouth only. The run below is inferred.
  function stairLining(x: number, y: number, z: number, side: number, height: number) {
    ceramic(x - side * 0.116, y, z, -side * pi / 2, 10.4, height);
    const face = x - side * 0.15, top = y + height / 2;
    for (const offset of [0.16, 0.24]) b.rod(face, top - offset, z, 0.022, 10.32, steel, "metal", pi / 2);
    for (const dz of [-3.6, -1.2, 1.2, 3.6]) {
      box(face, top - 0.2, z + dz, 0.072, 0.16, 0.04, ink, "metal");
      box(face, top - 0.49, z + dz, 0.08, 0.17, 1.7, steel, "metal");
      box(face - side * 0.05, top - 0.49, z + dz, 0.04, 0.11, 1.62, 0xfff6de, "lit");
    }
  }
  // Bed, sleepers, running rails on 1.435 m gauge and a guarded third rail on the side away from the platform.
  function permanentWay(x: number, z: number, length: number) {
    for (const e of [-1, 1]) {
      track.box(x, TRACK.railTop - 0.02, z + e * 0.75, length, 0.04, 0.065, 0xaab0b4, "metal");
      track.box(x, TRACK.railTop - 0.09, z + e * 0.75, length, 0.1, 0.03, 0x4d3a30);
    }
    const n = Math.round(length / 0.8);
    for (let i = 0; i < n; i++) track.box(x + ((i + 0.5) / n - 0.5) * length, bed + 0.06, z, 0.22, 0.12, 2.3, i % 5 ? 0x58534e : 0x4b4642);
    track.box(x, TRACK.railTop + 0.03, z - 1.24, length, 0.09, 0.07, 0x6d5a4c, "metal");
    track.box(x, TRACK.railTop + 0.16, z - 1.27, length, 0.03, 0.2, 0x8f8a74);
  }
  // Twin-track box that bends away past the platform. It darkens until its end is black, so no wall closes the view.
  function tunnel() {
    const step = 4;
    for (let x = TRACK.deckHalf; x < 104; x += step) {
      const c = x + step / 2, fade = Math.max(0.12, 1 - (c - TRACK.deckHalf) / 34);
      const grey = (hex: number) => new T.Color(hex).multiplyScalar(fade).getHex();
      const turn = Math.atan2(bend(x + step) - bend(x), step), len = step + 0.35;
      track.at(c, 0, bend(c), -turn, () => {
        track.box(0, bed - 0.03, 0, len, 0.06, 8.1, grey(0x33302e));
        track.box(0, -0.8, 0, len, 0.3, 8.3, grey(0x55534e));
        for (const e of [-1, 1]) {
          track.box(0, (bed - 0.8) / 2, e * 4.15, len, -0.8 - bed, 0.2, grey(0x6b6862));
          track.box(0, -3.3, e * 4.02, len, 0.06, 0.05, grey(0x3b3e40), "metal");
          track.box(0, -3.1, e * 4.02, len, 0.06, 0.05, grey(0x3b3e40), "metal");
          for (const o of [-0.75, 0.75])
            track.box(0, TRACK.railTop - 0.07, e * TRACK.z + o, len, 0.14, 0.065, grey(0x8b8f92), "metal");
          for (let i = -2; i < 3; i++) track.box(i * 0.8, bed + 0.06, e * TRACK.z, 0.22, 0.12, 2.3, grey(0x58534e));
        }
        track.box(-1.9, (bed - 0.8) / 2, 0, 0.3, -0.8 - bed, 0.4, grey(0x77746d));
      });
    }
    track.box(104.4, -3, bend(104), 0.2, 6, 14, 0x000000, "lit");
    // Portal frame at the end of the platform: headwall above the cars and a pier behind the end wall.
    track.box(TRACK.deckHalf + 0.1, -0.75, 0, 0.3, 0.6, 8.3, 0x6f6c66);
    for (const e of [-1, 1]) track.box(TRACK.deckHalf + 0.12, (bed - 0.6) / 2, e * 4.2, 0.34, -0.6 - bed, 0.32, 0x77746d);
  }

  // Station names and numbers only, evenly spaced. Not a map, and no copy of the operator's artwork.
  const lineMap: Draw = (g, W, H) => {
    g.fillStyle = "#fbfbf8"; g.fillRect(0, 0, W, H);
    g.fillStyle = "#14509a"; g.fillRect(0, 0, W, H * 0.17);
    text(g, "丸ノ内線　駅番号", W * 0.02, H * 0.09, H * 0.1, "#fff", "left", W * 0.5);
    text(g, "模式図・経路案内不可 / Illustration only", W * 0.98, H * 0.09, H * 0.065, "#fff", "right", W * 0.45, 550);
    const names = ["荻窪", "南阿佐ケ谷", "新高円寺", "東高円寺", "新中野", "中野坂上", "西新宿", "新宿"];
    g.fillStyle = "#df233e"; g.fillRect(W * 0.07, H * 0.46, W * 0.86, H * 0.05);
    names.forEach((name, i) => {
      const x = W * (0.07 + 0.86 * i / 7), y = H * 0.485, here = i === 2, r = H * (here ? 0.15 : 0.1);
      g.fillStyle = here ? "#ffda47" : "#fff"; g.beginPath(); g.arc(x, y, r, 0, 2 * pi); g.fill();
      g.strokeStyle = "#df233e"; g.lineWidth = r * 0.24; g.stroke();
      text(g, "M0" + (i + 1), x, y, r * 0.8, "#172331", "center");
      text(g, name, x, H * 0.76, H * (here ? 0.11 : 0.085), "#172331", "center", W * 0.115);
    });
  };
  const notice = (title: string, en: string, tone: string, rows: number): Draw => (g, W, H) => {
    g.fillStyle = "#f7f6f0"; g.fillRect(0, 0, W, H);
    g.fillStyle = tone; g.fillRect(0, 0, W, H * 0.2);
    text(g, title, W / 2, H * 0.08, H * 0.085, "#fff", "center", W * 0.9);
    text(g, en, W / 2, H * 0.155, H * 0.045, "#fff", "center", W * 0.9, 550);
    for (let i = 0; i < rows; i++) {
      const y = H * (0.27 + 0.68 * i / rows), h = H * 0.68 / rows;
      g.fillStyle = tone; g.fillRect(W * 0.07, y, W * 0.05, h * 0.6);
      g.fillStyle = "#8d959b";
      for (let j = 0; j < 3; j++) g.fillRect(W * 0.17, y + j * h * 0.22, W * (j === 2 ? 0.42 : 0.74), h * 0.09);
    }
  };
  // A staffed window: lit room behind glass, with its counter kept inside the fence line. Faces local +z.
  function office(w: number) {
    box(0, 0.5, 0, w, 1, 0.24, 0x8c9297, "metal");
    box(0, 1.02, 0.03, w, 0.05, 0.32, 0xd5d7d6, "stone");
    box(0, 1.72, -0.1, w - 0.08, 1.36, 0.02, 0xf3e6c6, "lit");
    box(0, 1.24, -0.07, w - 0.1, 0.34, 0.03, 0x6d7a82);
    for (let i = 0; i < 4; i++) box(-w * 0.36 + i * 0.17, 1.52, -0.06, 0.13, 0.24 + 0.05 * (i % 2), 0.04, [0x35506e, 0xb4543f, 0x4d7a5c, 0xd7c48a][i]!);
    box(w * 0.2, 1.5, -0.05, 0.36, 0.26, 0.04, 0x1f2a33, "metal");
    box(w * 0.2, 1.5, -0.025, 0.31, 0.21, 0.01, 0x9fc7d6, "lit");
    box(0, 2.32, 0.02, w - 0.1, 0.05, 0.14, 0xfff6de, "lit");
    box(0, 1.72, 0.09, w - 0.08, 1.36, 0.015, 0xc4dade, "glass");
    for (let i = 0; i < 3; i++) box((i - 1) * (w / 2 - 0.03), 1.75, 0.1, 0.05, 1.46, 0.06, 0x4c545a, "metal");
    box(0, 2.58, 0, w, 0.36, 0.24, 0x2b3a47, "metal");
    if (typeof document !== "undefined") for (const e of [0, pi]) wayfinding.add("office" + w, w - 0.1, 0.3, 0, 2.58, e ? -0.126 : 0.126, e, 220, (g, W, H) => {
      g.fillStyle = "#f8f7f2"; g.fillRect(0, 0, W, H);
      text(g, "駅係員窓口", W / 2, H * 0.36, H * 0.46, "#172331", "center", W * 0.9);
      text(g, "Station staff · illustration", W / 2, H * 0.78, H * 0.24, "#172331", "center", W * 0.9, 550);
    });
    box(0, 1.72, -0.12, w, 1.4, 0.02, 0x7f868a, "metal");
  }
  // Both staffed edges stay inside the closed strip beside the last cabinet, or flat on a side wall.
  function gateEdge(south: boolean) {
    const x = south ? -5.42 : -7.7;
    for (const [i, centre] of [-1.79, -0.97, -0.15, 0.67, 1.79].entries()) {
      const cx = -10.722 + centre * 1.4;
      b.at(cx, -4, 21, 0, () => gateReader(b, i === 1 || i === 4));
      box(cx, -3.997, 21, 0.38, 0.006, 1.37, 0x34353a, "stone");
    }
    b.rod(x, -3.42, 21, 0.322, 1.08, 0x172f52, "paint");
    b.rod(x, -2.87, 21, 0.325, 0.045, steel);
    b.rod(x, -0.96, 21, 0.322, 0.3, 0x172f52, "paint");
    for (const z of [20.76, 21.24]) {
      box(-10.72, -0.965, z, 4.78, 0.092, 0.22, steel, "metal");
      box(-10.72, -1.016, z, 4.67, 0.02, 0.16, 0xfffdf5, "lit");
    }
    b.rod(x, -0.65, 21, 0.3, 0.3, 0xd9d9d3, "paint");
    for (const e of [0, pi]) b.at(x, -2, 21, e, () => {
      box(0, 0, 0.31, 0.46, 1.1, 0.04, 0xf7f7f2);
      if (typeof document !== "undefined") wayfinding.add("pillar" + south, 0.44, 1.06, 0, 0, 0.333, 0, 260, (g, W, H) => {
        g.fillStyle = "#f8f8f4"; g.fillRect(0, 0, W, H);
        g.fillStyle = "#df233e"; g.fillRect(0, H * 0.62, W, H * 0.38);
        [...(south ? "梅里口" : "高円寺南")].forEach((c, i) => text(g, c, W / 2, H * (0.1 + i * 0.145), H * 0.125, "#172331", "center"));
        text(g, "M", W / 2, H * 0.73, H * 0.16, "#fff", "center"); text(g, "03", W / 2, H * 0.89, H * 0.16, "#fff", "center");
      });
    });
    if (south) {
      // Umezato: free-standing notice board by the lanes, staff window and leaflets on the ticket wall.
      box(-7.05, -2.35, 21, 1.36, 1.7, 0.1, 0x27406e, "metal");
      for (const e of [-1, 1]) box(-7.05 + e * 0.64, -3.1, 21, 0.06, 1.8, 0.06, 0x27406e, "metal");
      if (typeof document !== "undefined") for (const e of [0, pi])
        wayfinding.add("umezato-notice", 1.26, 1.6, -7.05, -2.35, 21 + (e ? -0.056 : 0.056), e, 220, notice("お知らせ", "Notices · illustration", "#27406e", 4));
      b.at(-13.79, -4, 19.1, pi / 2, () => office(1.9));
      barrier(-13.8, -3, 19.1, 0.3, 2, 1.9);
      box(-13.8, -3.35, 26.05, 0.2, 1.3, 0.9, 0x767d82, "metal");
      for (let j = 0; j < 3; j++) for (let i = 0; i < 4; i++)
        box(-13.68, -3.62 + j * 0.38, 25.72 + i * 0.22, 0.05, 0.27, 0.17, [0xd9a441, 0x4d7a9c, 0xc9604f, 0x6f9a6b, 0xe6e0d0][(i + 2 * j) % 5]!);
      barrier(-13.8, -3.3, 26.05, 0.32, 1.4, 0.9);
    } else {
      // Koenji-minami: the staff window itself stands in the gate line, beside the numbered column.
      b.at(-6.2, -4, 21, 0, () => office(2.2));
      barrier(-6.2, -2.7, 21, 2.2, 2.6, 0.3);
      if (typeof document !== "undefined") b.at(-13.86, -2.2, 18.6, pi / 2, () => {
        for (const [i, tone] of ["#8a5a2b", "#2f6b57"].entries())
          wayfinding.add("minami-notice" + i, 0.8, 1.15, i - 0.5, 0, 0, 0, 220, notice(i ? "マナー" : "ご案内", i ? "Manners · illustration" : "Information · illustration", tone, 3 + i));
      });
      for (const z of [18.1, 19.1]) box(-13.89, -2.2, z, 0.04, 1.23, 0.88, 0xaab0b3, "metal");
    }
  }
  floor(0, -8, 0, 2.9, 10);
  roof(0, -5.55, 0, 2.9, 10, 0xb9b8ae, 9.2);
  for (const e of [-1, 1]) {
    wall(e * 1.45, -8, 0, 10, 2.45, pi / 2);
    ceramic(e * 1.334, -6.7, 0, -e * pi / 2, 10, 2.06);
    for (const y of [-5.7, -5.78]) b.rod(e * 1.3, y, 0, 0.022, 10, steel, "metal", pi / 2);
  }
  // The shared hanger kit spans the link and follows the high edges of the stair enclosures.
  const runs = [], vents = [];
  for (const e of [-1, 1]) {
    for (let i = 0; i < 6; i++) {
      runs.push({ x: e * 1.01, y: -5.64, z: (i - 2.5) * 1.5, yaw: pi / 2 });
      runs.push({ x: -8.04 * e, y: 3.13, z: e * (28.5 + i * 1.5), yaw: pi / 2 });
    }
    vents.push({ x: e * 1.28, y: -6.02, z: e * 2.8, yaw: -e * pi / 2 });
    panel("link-info", e * 1.25, -6.58, e * 1.3, -e * pi / 2, 0.85, 1.04,
      notice("街の掲示板", "Local arts · illustration", "#22675e", 3));
    for (const x of [-46, -34, -20, 5, 19, 36, 50])
      vents.push({ x: e * x, y: -1.41, z: e * 10.22, yaw: e > 0 ? pi : 0 });
  }
  root.add(buildWallVentGrilles(vents), buildOverheadConduitRun(runs));
  // Track bed, open from end to end. Nothing here can be reached on foot.
  const deck = 2 * TRACK.deckHalf;
  track.box(0, bed - 0.03, 0, deck, 0.06, 8.1, 0x33302e);
  volume("camera_blocker", 0, -0.42, 0, deck, 0.16, 8);
  track.box(0, -0.42, 0, deck, 0.16, 8, 0x393b40);
  // Continuous beam over one row of square supports, each widened to a haunch under it.
  track.box(0, -0.85, 0, deck, 0.7, 0.66, 0x646567);
  for (let x = -57.5; x < 60; x += 5) {
    track.box(x, (bed - 4) / 2, 0, 0.72, -4 - bed, 0.72, 0x5c5a56);
    for (const e of [-1, 1]) track.box(x + e * 0.3, -1.2, 0, 0.6, 0.6, 0.58, 0x646567, "paint", 0, 0, pi / 4);
    track.box(x, -0.51, 0, 0.83, 0.022, 8, 0x25262b);
    track.box(x, -0.826, 0, 0.34, 0.014, 8, 0x28292e);
    track.box(x, -0.66, 0, 0.34, 0.32, 8, 0x4c4a46);
  }
  for (const side of [1, -1]) b.at(0, 0, 0, side === 1 ? 0 : pi, () => {
    const south = side === 1, num = south ? "1" : "2", other = south ? "2" : "1";
    const dest = south ? "荻窪方面" : "新宿・池袋方面", en = south ? "Ogikubo" : "Shinjuku / Ikebukuro";
    const gate = south ? "梅里方面改札" : "高円寺南方面改札";
    const gateEn = south ? "Umezato Gate" : "Koenji-minami Gate";
    const cross = south ? "新宿・池袋方面" : "荻窪方面";
    track.at(0, 0, 0, south ? 0 : pi, () => {
      permanentWay(0, TRACK.z, deck);
      // Recessed under the coping, clear of a 2.78 m wide car.
      track.box(0, (bed - 4.1) / 2, 4.13, deck, -4.1 - bed, 0.16, 0x4a4946);
      for (const y of [-1.34, -1.46]) track.box(0, y, 3.72, deck, 0.06, 0.06, 0x35383a, "metal");
      track.box(0, -0.87, 2.9, deck, 0.74, 1.4, 0x36383c);
      tunnel();
    });
    if (south) barrier(0, -2.8, 4.15, deck, 2.4, 0.2);
    // The phone palette gives the whole coping one material, so its warning strip is laid on top.
    if (ctx.quality === "low") for (const x of [-46.5, 0, 46.5]) box(x, -3.99, 5.03, x ? 27 : 66, 0.012, 0.3, 0xf2c400);
    // Fixed cabinets close the platform edge beyond the first and last doors.
    for (const e of [-1, 1]) for (let i = 0; i < 3; i++) {
      const x = e * (TRACK.trainHalf + 1 + i * 2);
      box(x, -3.38, 4.15, 1.98, 1.24, 0.17, 0xc3c5c7, "metal");
      box(x, -2.73, 4.15, 2, 0.06, 0.2, 0x9aa0a4, "metal");
      box(x, -3.9, 4.15, 2, 0.2, 0.18, 0x30363b, "metal");
    }
    // Longitudinal fluorescent rows and warm ceiling panels (P1/P2).
    const warm = 0xcac2ac;
    volume("camera_blocker", 0, -0.42, 7.2, deck, 0.16, 6.4);
    box(0, -0.42, 7.2, deck, 0.16, 6.4, warm);
    for (const x of [-57, -45, -27, -9, 9, 27, 45, 57])
      b.at(x, -0.5, 7.2, 0, () => platformBay(b, 6.4, Math.abs(x) === 57 ? 6 : 18));
    b.at(-5.5, 0, 12.9, pi / 2, () => roof(0, -0.5, 0, 5, 17, warm));
    for (const c of DOORS) for (const e of [-1, 1])
      b.at(c + e * 1.48, -4, 5.41, 0, () => queueMark(b));
    for (const e of [-1, 1]) {
      box(e * 30.75, -3.997, 4.38, 58.5, 0.006, 0.55, 0x626367, "stone");
      box(e * 30.75, -3.996, 4.26, 58.5, 0.009, 0.24, 0x35373b, "stone");
    }
    for (const x of [-50, -35, -20, -10, 7, 17, 30, 45]) {
      for (const direction of [-1, 1])
        board(x + direction * 0.06, -1.02, 7.45, direction * pi / 2, 2.48, 0.51, num, dest, en);
      for (const dz of [-0.94, 0.94]) box(x, -0.62, 7.45 + dz, 0.04, 0.26, 0.04, ink, "metal");
    }
    for (const e of [-1, 1]) {
      floor(e * 30.725, -4, 7.2, 58.55, 6.4);
      box(e * 30.725, -3.997, 10.16, 58.55, 0.012, 0.09, 0x54585a, "metal");
      const edge = e < 0 ? -14 : 3;
      floor((edge + e * 1.45) / 2, -4, 12.9, Math.abs(edge) - 1.45, 5);
      wall(edge, -4, 12.9, 5, 3.5, pi / 2);
      wall(e * TRACK.deckHalf, -4, 7.2, 6.4, 3.5, pi / 2);
      if (!south && e === 1) {
        // Lift-only entrance: pale tiled surround and an illuminated header over the closed portal.
        for (const dz of [-1.66, 1.66]) ceramic(59.88, -2.6, 7.25 + dz, -pi / 2, 1.48, 2.76, true);
        panel("lift-header", 59.55, -1.02, 7.25, -pi / 2, 3.9, 0.54, liftHeader);
        board(59.62, -1.51, 7.25, -pi / 2, 1.8, 0.28, "×", "地上行き専用改札・使用不可", "Street lift unavailable", true);
      }
      else board(e * 59.82, -2.3, 7.25, -e * pi / 2, 2.2, 0.52, "×", "立入禁止", "Staff only", true);
      wall(e * 1.45, -8, 10.2, 10.4, 5.15, pi / 2);
      stairLining(e * 1.45, -5.46, 10.2, e, 5.04);
      box(e * 1.45, -2.83, 10.2, 0.22, 0.07, 10.4, steel, "metal");
      for (let i = 0; i <= 10; i++) box(e * 1.45, -3.43, 5.2 + i, 0.09, 1.15, 0.09, steel);
    }
    wall(0, -5.55, 5, 2.9, 5.05);
    box(0, -4.05, 4.5, 2.9, 0.1, 1, ink);
    barrier(0, -2.25, 4.5, 2.9, 3.5, 1);
    box(0, -2.25, 4.5, 2.88, 3.5, 0.98, 0x526171);
    board(0, -2.12, 5.18, 0, 2.35, 0.56, other, "連絡通路 ↓", "Other platform");
    // A shallow sign against the low ceiling, and the other on the lintel above the stairs.
    board(0, -5.75, 4.8, pi, 2.4, 0.32, num, dest, en);
    board(0, -5.2, 5.18, 0, 2.4, 0.52, other, cross, "Other platform");
    for (const [x, w, bays] of [[-37, 46, 4], [31.5, 57, 5]] as const) {
      wall(x, -4, 10.4, w);
      for (let i = 0; i < bays; i++) ceramic(x - w / 2 + (i + 0.5) * w / bays, -2.3, 10.29, pi, w / bays, 2.85);
      box(x, -0.86, 10.26, w, 0.22, 0.1, red);
    }
    for (const x of [-56, -41, -30.5, 10.8, 25.5, 40, 55])
      panel("arts", x, -2.24, 10.19, pi, 1.27, 1.58, notice("高円寺の音楽", "Live music · illustration", "#a33750", 3));
    panel("stair-info", -7.74, -0.61, 32.17, -pi / 2, 1.12, 1.25,
      notice("まちの便り", "Community · illustration", "#346789", 4));
    for (const x of [-28, 28]) panel("line-map", x, -2.25, 10.2, pi, 3.4, 1.05, lineMap);
    for (const x of [-52, -38, -24, -18, 9, 15, 21, 33, 48]) {
      board(x, -2.18, 10.18, pi, 3.5, 0.8, "M03", "新高円寺", "Shin-koenji   ·   " + en);
      box(x, -3.99, 9.75, 1.95, 0.015, 0.66, 0x757471);
    }

    // Paid cross aisle and unpaid ticket lobby. End partitions meet the outside cabinets.
    floor(-5.5, -4, 18.2, 17, 5.6);
    roof(-5.5, -0.5, 18.2, 17, 5.6);
    floor(-9.5, -4, 24, 9, 6);
    roof(-9.5, -0.5, 24, 9, 6);
    wall(-14, -4, 21.2, 11.6, 3.5, pi / 2);
    wall(3, -4, 18.2, 5.6, 3.5, pi / 2);
    wall(-5, -4, 24, 6, 3.5, pi / 2);
    wall(-1, -4, 21, 8);
    wall(-12.2, -4, 27, 3.6);
    wall(-6.3, -4, 27, 2.6);
    for (const [x, width] of [[-13.68, 0.64], [-6.525, 3.05]] as const) {
      barrier(x, -3.3, 21, width, 1.4, 0.24);
    }
    function hanging(x: number, z: number, w: number, yaw: number, badge: string, title: string, sub: string, exit = false) {
      board(x, -1.34, z, yaw, w, 0.64, badge, title, sub, exit);
      for (const e of [-1, 1]) box(x + e * w * 0.39 * Math.cos(yaw), -0.75,
        z - e * w * 0.39 * Math.sin(yaw), 0.035, 0.5, 0.035, ink, "metal");
    }
    hanging(-10.72, 21.08, 4.8, 0, num, gate + " ↑", gateEn + "  ·  " + en);
    hanging(-10.72, 20.92, 4.8, pi, num, "出口 " + num + " ↑　" + gate, "Exit " + num + "  ·  " + gateEn, true);
    hanging(-9, 14, 4.1, 0, num, dest + " ↑", en);
    hanging(-9, 13.84, 4.1, pi, num, "出口 " + num + " ↑", gateEn, true);
    hanging(-4, 13.8, 3.6, pi, other, "連絡階段 ↖", cross);
    hanging(0, 15.64, 2.8, 0, other, cross + " ↓", "Via underpass", true);
    hanging(-5.18, 18.3, 2.75, -pi / 2, other, "連絡階段 ↑", cross, true);
    hanging(-5.02, 18.3, 2.75, pi / 2, num, "出口 " + num + " ↑", gateEn, true);
    hanging(-9, 16.3, 3.3, 0, other, "連絡通路 →", cross, true);
    board(0, -2.17, 20.8, pi, 4.2, 0.84, num, "ホーム・出口 " + num + " →", en + "  /  Exit " + num, true);
    board(-13.8, -1.73, 24, pi / 2, 2.6, 0.45, "¥", "きっぷ・チャージ", "Tickets / Recharge");
    board(-9, -1.12, 26.95, pi, 2.75, 0.51, num, "出口 " + num + " ↑", "Street", true);
    if (south) board(-5.47, -1.09, 24, -pi / 2, 1.65, 0.36, "×", "使用不可", "Lift unavailable", true);
    else board(-5.16, -2.24, 24, -pi / 2, 3, 0.68, "2", "高円寺南方面", "Koenji-minami");
    board(-5.16, -2.4, 21.7, -pi / 2, 0.96, 0.48, "M03", "新高円寺", "Shin-koenji");

    gateEdge(south);

    // A stair lantern with glazed clerestory, louvred roof and a deep entrance fascia.
    for (const e of [-1, 1]) {
      wall(-9 + e * 1.46, -4, 32.2, 10.4, 4.95, pi / 2);
      stairLining(-9 + e * 1.46, -1.61, 32.2, e, 4.7);
      box(-9 + e * 1.46, 2.18, 32.2, 0.08, 2.47, 10.4, 0x9cbed3, "glass");
      for (let i = 0; i <= 5; i++) box(-9 + e * 1.46, 2.18, 27 + i * 2.08, 0.14, 2.5, 0.14, ink, "metal");
      box(-9 + e * 1.46, 1, 32.2, 0.23, 0.1, 10.4, steel, "metal");
      box(-9 + e * 1.51, 1.28, 37.39, 0.29, 2.56, 0.34, 0xdddcd4, "stone");
      ceramic(-9 + e * 1.51, 1.28, 37.565, 0, 0.28, 2.54, true);
    }
    wall(-9, -0.5, 27, 3, 3.9);
    board(-9, 1.25, 27.16, 0, 2.75, 0.5, num, num + "番線 " + dest + " ↓", "Platform " + num + " for " + en);
    volume("camera_blocker", -9, 3.48, 32.8, 3.9, 0.16, 11.8);
    ceiling(-9, 3.4, 32.05, 3.9, 10.3);
    box(-9, 3.39, 32.05, 4.04, 0.32, 10.48, 0x777d80, "metal");
    box(-9, 3.1, 37.42, 3.24, 0.72, 0.2, 0xa3a6a4);
    // Flat canopy at 2.55 m. The plaque stands on it, close enough to the front edge to be read from below.
    box(-9, 2.65, 38.3, 4.1, 0.2, 2.2, 0x8b9092, "metal");
    box(-9, 2.64, 39.41, 4.13, 0.23, 0.06, 0x39414b, "metal");
    for (const z of [37.92, 38.59, 39.22]) {
      box(-9, 2.524, z, 2.87, 0.055, 0.23, steel, "metal");
      box(-9, 2.49, z, 2.76, 0.018, 0.17, 0xfff7df, "lit");
    }
    for (const e of [-1, 1]) {
      const x = -9 + e * 4.32;
      box(x, 3.23, 37.63, 4.5, 0.18, 1.36, 0x414750, "metal");
      box(x, 3.12, 38.16, 4.25, 0.04, 0.11, 0xfff2cf, "lit");
      for (let i = 0; i < 10; i++)
        box(-9 + e * 7.07, 0.003, 37.88 + i * 0.96, 0.16, 0.095, 0.95, 0x909092, "stone");
      box(-9 + e * 6.48, 1.56, 37.49, 1.03, 3.12, 0.92, 0x242d36, "metal");
      for (let j = 0; j < 32; j++)
        box(-9 + e * 6.48, 0.18 + j * 0.09, 38, 0.94, 0.045, 0.14, 0x59636b, "metal", 0.3);
    }
    for (let i = 0; i < 14; i++) box(-15.5 + i, 0.004, 47.11, 0.99, 0.1, 0.22, 0x929398, "stone");
    for (const e of [-0.8, 0.8]) box(-9 + e, 2.79, 39.04, 0.06, 0.1, 0.06, steel, "metal");
    panel("name-plaque", -9, 3.2, 39.04, 0, 2.3, 0.74, namePlaque);
    // Side by side in one plane, so neither covers the other from an angle.
    board(-9.91, 2.21, 37.43, 0, 0.94, 0.4, num, "出口 " + num, "Exit " + num, true);
    board(-8.52, 2.21, 37.43, 0, 1.7, 0.4, "!", "模式図・経路案内不可", "Illustration only", true);
    // The pole stands in the planter, whose collider already keeps walkers off it.
    b.rod(-12.78, 1.6, 38.25, 0.045, 3.2, 0xb4babd);
    panel("train", -12.35, 2.75, 38.25, 0, 0.7, 0.7, trainPictogram);
    floor(-9, 0, 42.2, 14, 9.6);
    for (const e of [-1, 1]) {
      const x = -9 + e * 5.75;
      tree(b, x, 0, 39, random);
      barrier(x, 1, 39, 0.45, 2, 0.45);
    }
    // Generic frontage beyond the play boundary. Heights follow the broad
    // north/south contrast in LAS 09LD1518, never an individual property.
    for (const x of [-23, 7, 17]) {
      const h = south && x === 7 ? 32 : south ? 14 : 10;
      box(x, h / 2 - 0.05, 30, 9.95, h, 9, x === 7 ? 0xa9a5a0 : 0xcec9bf);
      for (let y = 4.1; y < h - 1; y += 3.1) {
        for (let i = -2; i <= 2; i++) {
          box(x + i * 1.85, y + 0.6, 34.54, 1.56, 1.66, 0.12, i % 2 ? 0x546471 : 0x758591, "metal");
          box(x + i * 1.85, y + 0.6, 34.615, 0.04, 1.66, 0.04, steel);
        }
        box(x, y - 0.35, 34.65, 9.95, 0.16, 0.43, 0xaaa9a6, "stone");
        const edge = x + (x < 0 ? 5 : -5);
        for (const z of [27.4, 30, 32.6]) box(edge, y + 0.6, z, 0.09, 1.65, 1.94, 0x596e79, "metal");
        box(edge, y - 0.35, 30, 0.28, 0.16, 9, 0xaaa9a6, "stone");
      }
      if (typeof document !== "undefined") for (const dx of [-2.5, 2.5]) shopfront(b, signs, {x: x + dx, y: -0.03, z: 34.52, w: 5, yaw: 0}, Math.round(x + dx + 33 + side));
    }
    // E1 has a low projecting canopy against a building, flanked by machines.
    // Storeys, bays and occupancy are illustrative. Keep this frontage off the stairs.
    if (!south) {
      // Exit 2 landmarks, upright and narrow so a phone portrait frame holds them beside the walk. The station
      // name stands flat on the stair lantern's white tile pillar between the opening and the Fashion shop,
      // on its outer strip only (x 7.35..7.50; the pillar's inner half lies in the walk volume x 7.5..10.5),
      // read walking back. The LOOK direction is one post board at the closed rail line, left edge x 10.53,
      // 0.70 m wide, read walking out. Neither adds a collider; both leave the 2.70 m opening over the rail clear.
      landmark("exit2-station", -7.4225, 1.55, 37.62, 0, 0.135, 1.3, exit2Station, 0.015);
      landmark("exit2-look", -10.88, 1.74, 46.8, pi, 0.7, 1.44, exit2Look);
      b.rod(-10.88, 1.23, 46.84, 0.045, 2.46, steel);
      // E2 street photo, 2022. Massing guided by the north LAS band, not a measured facade.
      box(-9, 7.45, 32, 12, 7.9, 10, 0xbdb5a6, "stone");
      for (const x of [-12.85, -5.15]) {
        box(x, 1.75, 32, 4.3, 3.5, 10, 0x978e7c, "stone");
        if (typeof document !== "undefined") shopfront(b, signs, {x, y: 0, z: 37.04, w: 4.25, yaw: 0}, x < -9 ? 9 : 14);
        box(x, 3.07, 37.62, 4.3, 0.15, 1.25, 0xf1e8d0, "metal");
      }
      for (const y of [5, 8.45]) {
        box(-9, y, 37.09, 11.65, 2.13, 0.16, 0x465768, "metal");
        for (let i = -6; i <= 6; i++) box(-9 + i * 0.94, y, 37.19, 0.07, 2.15, 0.12, steel);
        box(-9, y - 1.13, 37.26, 12, 0.19, 0.63, 0xdbd5c8, "stone");
      }
    } else {
      box(-9, 8.25, 32, 12, 9.5, 10, 0xd3cabb, "stone");
      for (const y of [5.35, 8.35, 11.35]) {
        for (const x of [-13, -9, -5]) {
          box(x, y, 37.09, 3.1, 1.62, 0.2, steel, "metal");
          box(x, y, 37.21, 2.91, 1.46, 0.07, 0x435465, "metal");
          for (const dx of [-0.52, 0.52]) box(x + dx, y, 37.26, 0.055, 1.46, 0.08, steel);
        }
        box(-9, y - 1.14, 37.18, 12, 0.14, 0.49, 0xc2b7a8, "stone");
      }
      for (const x of [-12.85, -5.15]) {
        box(x, 1.75, 32, 4.3, 3.5, 10, 0xb5a998, "stone");
        if (x > -9 && typeof document !== "undefined") shopfront(b, signs, {x, y: 0, z: 37.04, w: 4.25, yaw: 0}, 5);
      }
    }
    // Close the street slab along both sides of the open stair box.
    for (const e of [-1, 1]) {
      box(-9 + e * 4.2, -0.13, 32.2, 5.6, 0.2, 10.4, 0xada89b);
      box(-9 + e * 4.2, -0.023, 36.9, 5.6, 0.04, 0.32, 0xc7c4b7);
    }
    for (const x of [-25, -19, -1, 5, 12, 19, 25]) tree(b, x, -0.04, 36.9, random);
    for (const x of [-17.3, 0.4]) tree(b, x, -0.04, 32.7, random);
    box(15, -0.015, 39.8, 33, 0.018, 0.12, 0xf3eee3);
    for (let i = 0; i < 9; i++) box(0.45, -0.015, 40.4 + i * 0.8, 3.1, 0.02, 0.4, 0xe6e4da);
  });

  // Street scenery around the fenced landings. Keep the stair openings clear.
  const street = new Blocks(T, "M03 ground");
  for (const side of [-1, 1]) {
    street.box(side * 89, -0.13, 0, 142, 0.2, 320, 0x777975);
    street.box(0, -0.13, side * 104, 36, 0.2, 112, 0x777975);
    street.box(0, -0.13, side * 47.5, 36, 0.2, 1, 0xb3afa5);
    for (const [x,w] of [[-17,2],[8,20]] as const) street.box(x * side, -0.13, side * 37, w, 0.2, 20, 0xb3afa5);
  }
  street.box(0, -0.13, 0, 36, 0.2, 54, 0x666966);
  street.root.userData.gteki_street_surface = true;
  root.add(b.build(), signs.build(), wayfinding.build());
  // One station-wide mesh per finish can never leave the view, so each street gets its own.
  const streets = ["south", "north"].map(name => {
    const group = new T.Group();
    group.name = "M03 " + name;
    root.add(group);
    return group;
  });
  const staff = buildShopkeepers(T, [1, -1].map(e => [{
    position: new T.Vector3(-4.04 * e, 0, 37.86 * e), yaw: e > 0 ? -0.46 : pi + 0.4, accent: e > 0 ? "#783844" : "#244560",
  }]));
  staff.meshes.forEach((mesh, i) => streets[i]!.add(mesh));
  // Track and platform ends split east and west, so the half behind the camera is never drawn.
  track.build();
  root.add(track.root);
  const lamp: Lamp = { value: new T.Vector4() };
  for (const mesh of track.root.children as InstanceType<typeof T.InstancedMesh>[])
    if (mesh.material instanceof T.MeshStandardMaterial) lampLit(mesh.material, lamp);
  const [eastEnd, westEnd, eastTrack, westTrack] = ["platform east", "platform west", "track east", "track west"].map(name => {
    const group = new T.Group();
    group.name = "M03 " + name;
    (name.startsWith("track") ? track.root : root).add(group);
    return group;
  }) as [InstanceType<typeof T.Group>, InstanceType<typeof T.Group>, InstanceType<typeof T.Group>, InstanceType<typeof T.Group>];
  const at = new T.Matrix4(), tint = new T.Color();
  for (const mesh of [...b.root.children, ...track.root.children].filter(m => m instanceof T.InstancedMesh) as InstanceType<typeof T.InstancedMesh>[]) {
    const members = new Map<InstanceType<typeof T.Group>, number[]>();
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, at);
      const [x, y, z] = at.elements.slice(12) as [number, number, number];
      const stair = Math.abs(z) > 26.9 && Math.abs(z) < 39.5 && Math.abs(x + 9 * Math.sign(z)) < 2.2;
      const ends = Math.abs(x) > 33, own = mesh.parent === track.root;
      const group = own ? ends ? x > 0 ? eastTrack : westTrack : track.root
        : y > -0.3 && !stair ? streets[z > 0 ? 0 : 1]!
          : ends && y > -4.3 ? x > 0 ? eastEnd : westEnd : b.root;
      members.set(group, members.get(group) ?? []);
      members.get(group)!.push(i);
    }
    for (const [group, list] of members) {
      const part = new T.InstancedMesh(mesh.geometry, mesh.material, list.length);
      part.name = mesh.name;
      list.forEach((from, to) => {
        mesh.getMatrixAt(from, at); part.setMatrixAt(to, at);
        mesh.getColorAt(from, tint); part.setColorAt(to, tint);
      });
      group.add(part);
    }
    mesh.removeFromParent();
    mesh.dispose();
  }
  root.add(street.build());
  const some = (...names: string[]) => names.map(name => parts.get(name)!);
  streets.forEach((group, i) => {
    const place = i ? " north" : " south";
    group.add(...some(...["light", "planter", "rail", "dots", "bars"].map(key => key + place)));
  });
  const [shutter, machines] = some("shutter south", "drink south");
  const upperLevel = [track.root, ...some("column", "poster", "pillar", "fence", "gate", "doors", "edge", "stairs")];
  const sideRooms = some("lift", "dots", "kiosk");
  const hallMachines = some("drink hall-south", "drink hall-north");
  const platformEnds = [eastEnd, westEnd, ...some("bench", "liftGate"),
    ...["doors", "edge", "column"].flatMap(key => some(key + " east", key + " west"))], link = some("stairs link", "bars link");
  const facing = new T.Vector3();
  root.add(new T.HemisphereLight(0xf2f6ff, 0xe0c9bc, 1.68));
  const key = new T.DirectionalLight(0xfff0d8, 1.17);
  key.position.set(8, 14, 6);
  root.add(key);
  for (const s of [-1, 1]) {
    const light = new T.PointLight(0xffefd4, 11, 9, 2);
    light.position.set(-9 * s, -1, 21 * s);
    root.add(light);
  }
  let trainSound: ReturnType<typeof createTrainSound> | null = null, ears: ReturnType<typeof createStationSound> | null = null;
  let soundWait = 0;
  const startAudio: NonNullable<StationScene["startAudio"]> = audio => {
    if (trainSound) return;
    // No gate, chime or speech sites: this one only keeps the listener on the camera.
    ears = createStationSound({ ...audio, stationNameJa: "新高円寺", speech: null, sites: { gates: [], announce: [], chime: [] } });
    trainSound = createTrainSound({ ...audio, chimeAt: ears.chimeAt });
  };
  if (ctx.audio) startAudio(ctx.audio);
  root.updateMatrixWorld(true);
  const roles = sceneFromGlbRoles(root);
  const train = platformTwo(T, parts, ctx.quality === "low");
  root.add(train.root, city.root);
  roles.walkable.push(...train.walkable);
  roles.colliders.push(...train.colliders);
  return {
    root, ...roles, startAudio, catStairAt,
    startPlayablePresentation: train.start, settled: train.start,
    boardingAt: train.boardingAt, aboardAt: train.aboardAt, stepOffAt: train.stepOffAt, carryWalker: train.carryWalker,
    // On the street keep incidental labels local, so the far exit's chip never sits on this entrance.
    labelRangeAt: p => p.y > -0.65 ? 25 : null,
    spawnPoints: [{ ...openingPose.position, headingDeg: 0, label: "新高円寺駅 出口1" }],
    environment: { lighting: "scene", envIntensity: 0.32, background: 0xbcd6e9, exposure: 1 },
    update(dt, elapsed, camera) {
      train.update(elapsed);
      staff.update(dt);
      const pass = passAt(elapsed);
      if (pass) lamp.value.set(pass.x, pass.y, pass.z, pass.power);
      else lamp.value.w = 0;
      if (!camera) return;
      ears?.update(dt, camera);
      soundWait += dt;
      if (soundWait >= 0.1) {
        soundWait = 0;
        trainSound?.update([heardAt(pass, camera.position)], camera.position);
      }
      // Hide only what solid walls or floors already cover from this whole area. The limits sit clear of
      // each doorway because the camera still holds the previous frame's pose.
      const { x, y, z } = camera.position, along = Math.abs(z), high = y > 4;
      updateRelief(x, y, z);
      const passage = y < -4.3 && along < 10.5;
      const enclosed = y < -3 && along < 15 && Math.abs(x) < 1.5;
      // Each stair mouth is a 10 m tunnel, so the street shows only inside the cone through both its ends,
      // and never with the mouth behind the camera.
      camera.getWorldDirection(facing);
      const [south, north] = [1, -1].map(side => {
        const before = 27 - side * z, aside = side * x + 9;
        return y > -0.65 || before < 1 || !enclosed && Math.abs(aside) < 1.8 + before * 0.28 && before < 20 * (-0.4 - y)
          && side * (facing.z * before - facing.x * aside) > -0.5;
      }) as [boolean, boolean];
      streets[0]!.visible = south;
      streets[1]!.visible = north;
      street.root.visible = city.root.visible = south || north;
      // Exit 1's shutter faces away from exit 2. Its machines stand outside the cone seen from beyond the gates.
      shutter!.visible = south && (high || z > -20);
      machines!.visible = south && (high || z > 20);
      for (const part of upperLevel) part.visible = !passage;
      for (const part of sideRooms) part.visible = high || !passage && along < 34;
      hallMachines.forEach((part, i) => { part.visible = high || along < 34 && (i ? z < 27 : z > -27); });
      for (const part of link) part.visible = high || along < 29;
      for (const part of platformEnds) part.visible = high || !passage && along < 21.5;
    },
    dispose() { train.dispose(); trainSound?.dispose(); ears?.dispose(); city.dispose(); disposePlacement(root); },
  };
}
