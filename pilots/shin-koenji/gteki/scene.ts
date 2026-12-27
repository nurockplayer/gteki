import { sceneFromGlbRoles, type OpeningPose, type SceneContext, type StationScene } from "../../../packages/scene-api/src/index.ts";
import { disposePlacement } from "../../../stations/shared/catalog-placement.ts";
import { Blocks, Signs, SignSheet, text, shopfront, tree, rng, type Draw } from "../../../stations/shared/plateau-city/parts.ts";
import { loadCityBackdrop } from "../../../stations/shared/plateau-city/city.ts";
import { stationKit } from "../scene/kit.ts";
import { route } from "../scene/route.ts";

const start = route[0]!;
export const openingPose: OpeningPose = {
  position: { x: start.x, y: -start.z, z: start.y },
  desktop: { heading: 0, distance: 2.3, height: 1.35, pitch: -2, fov: 58, shoulder: 0.22 },
  phone: { heading: 0, distance: 2.6, height: 1.35, pitch: 0, fov: 66, shoulder: 0 },
};

const pi = Math.PI, ink = 0x202e3a, steel = 0x879198, red = 0xc92940;
export async function buildScene(ctx: SceneContext): Promise<StationScene> {
  const { THREE: T } = ctx;
  const [{ root, parts }, city] = await Promise.all([stationKit(ctx), loadCityBackdrop(ctx)]);
  city.root.userData.gteki_street_surface = true;
  root.name = "M03 · 新高円寺";
  const b = new Blocks(T, "M03 architecture"), random = rng(2527);
  const sheet = new SignSheet(T, ctx.quality === "low" ? 1024 : 2048, 4);
  const signs = new Signs(sheet, b), wayfinding = new Signs(sheet, b, true);
  const box = b.box.bind(b);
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

  function panel(key: string, x: number, y: number, z: number, yaw: number, w: number, h: number, draw: Draw) {
    b.at(x, y, z, yaw, () => {
      box(0, 0, 0, w + 0.05, h + 0.05, 0.1, 0xb4babd, "metal");
      if (typeof document !== "undefined") wayfinding.add(key, w, h, 0, 0, 0.053, 0, 220, draw);
    });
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

  // Recessed grout, alternating stone and the falloff from the overhead strip lights.
  function floor(x: number, y: number, z: number, w: number, d: number) {
    // Overlap adjoining collision surfaces by 1 cm across float32 kit seams.
    volume("floor", x, y - 0.1, z, w + 0.01, 0.2, d + 0.01);
    box(x, y - 0.106, z, w, 0.2, d, 0x777873);
    const nx = Math.ceil(w / 0.75), nz = Math.ceil(d / 0.75), dx = w / nx, dz = d / nz;
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
      const X = x - w / 2 + (i + 0.5) * dx, Z = z - d / 2 + (j + 0.5) * dz;
      const rim = !i || !j || i === nx - 1 || j === nz - 1;
      const shade = 0.84 + random() * 0.09 + 0.12 * Math.cos((X + 1) * pi / 2);
      const tint = new T.Color(y === 0 ? 0xb2afa7 : rim ? 0x98999b : 0xc4c4c2).multiplyScalar(shade);
      box(X, y - 0.01, Z, dx - 0.006, 0.02, dz - 0.006, tint.getHex(), "stone");
    }
  }
  function roof(x: number, y: number, z: number, w: number, d: number, finish = 0xd4d4ca) {
    volume("camera_blocker", x, y + 0.08, z, w, 0.16, d);
    ceiling(x, y, z, w, d, finish);
  }
  function ceiling(x: number, y: number, z: number, w: number, d: number, finish = 0xd4d4ca) {
    box(x, y + 0.08, z, w, 0.16, d, finish);
    for (let i = -w / 2 + 0.2; i < w / 2; i += 0.4)
      box(x + i, y - 0.015, z, 0.02, 0.03, d, 0x838989);
    const n = Math.ceil(w / 4);
    for (let i = 0; i < n; i++) {
      const X = x - w / 2 + (i + 0.5) * w / n;
      box(X, y - 0.06, z, 0.38, 0.12, d, steel, "metal");
      for (let j = 0; j < Math.ceil(d / 3); j++) {
        const len = d / Math.ceil(d / 3);
        box(X, y - 0.13, z - d / 2 + (j + 0.5) * len, 0.26, 0.03, len - 0.14, 0xfffaeb, "lit");
      }
    }
  }
  function wall(x: number, y: number, z: number, w: number, h = 3.5, yaw = 0) {
    b.at(x, y, z, yaw, () => {
      barrier(0, h / 2, 0, w, h, 0.18);
      box(0, h / 2, 0, w, h, 0.18, 0xe0ded5);
      for (let i = 0.6; i < w; i += 0.6) box(i - w / 2, h / 2, 0, 0.009, h, 0.185, 0xabaea8);
      for (let j = 0.3; j < h; j += 0.3) box(0, j, 0, w, 0.009, 0.186, 0xabaea8);
      box(0, 0.13, 0, w, 0.26, 0.21, 0x445365, "stone");
      box(0, 1.13, 0, w, 0.15, 0.2, red);
      box(0, 0.99, 0, w, 0.045, 0.2, 0x9e2236);
      box(0, h - 0.14, 0, w, 0.28, 0.21, ink);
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
  floor(0, -8, 0, 2.9, 10);
  roof(0, -5.1, 0, 2.9, 10);
  for (const e of [-1, 1]) {
    wall(e * 1.45, -8, 0, 10, 2.9, pi / 2);
    ceramic(e * 1.334, -6.48, 0, -e * pi / 2, 10, 2.5);
    for (const y of [-5.44, -5.52]) b.rod(e * 1.3, y, 0, 0.022, 10, steel, "metal", pi / 2);
  }
  // Enclosed track trench with paired running rails and overhead cable trays.
  box(0, -4.91, 0, 56, 0.1, 8.1, 0x302f32);
  roof(0, -0.5, 0, 56, 8);
  for (const end of [-28, 28]) box(end, -2.7, 0, 0.2, 4.4, 8, 0x181e28);
  for (const side of [1, -1]) b.at(0, 0, 0, side === 1 ? 0 : pi, () => {
    const south = side === 1, num = south ? "1" : "2", other = south ? "2" : "1";
    const dest = south ? "荻窪方面" : "新宿・池袋方面", en = south ? "Ogikubo" : "Shinjuku / Ikebukuro";
    const gate = south ? "梅里方面改札" : "高円寺南方面改札";
    const gateEn = south ? "Umezato Gate" : "Koenji-minami Gate";
    const cross = south ? "新宿・池袋方面" : "荻窪方面";
    for (const z of [1.23, 2.67]) box(0, -4.68, z, 56, 0.16, 0.09, steel, "metal");
    for (let i = -27.6; i < 28; i += 0.8) box(i, -4.8, 1.95, 0.2, 0.12, 2.5, 0x56514e);
    box(0, -4.43, 4, 56, 0.87, 0.17, 0x464646);
    barrier(0, -2.8, 4.15, 56, 2.4, 0.2);
    // Longitudinal fluorescent rows and warm ceiling panels (P1/P2).
    b.at(0, 0, 9.7, pi / 2, () => roof(0, -0.5, 0, 11.4, 56, 0xd2bc97));
    for (const x of [-20, -10, 7, 17, 25]) {
      for (const direction of [-1, 1])
        board(x + direction * 0.06, -1.02, 7.45, direction * pi / 2, 2.48, 0.51, num, dest, en);
      for (const dz of [-0.94, 0.94]) box(x, -0.62, 7.45 + dz, 0.04, 0.26, 0.04, ink, "metal");
    }
    for (const e of [-1, 1]) {
      floor(e * 14.725, -4, 7.2, 26.55, 6.4);
      const edge = e < 0 ? -14 : 3;
      floor((edge + e * 1.45) / 2, -4, 12.9, Math.abs(edge) - 1.45, 5);
      wall(edge, -4, 12.9, 5, 3.5, pi / 2);
      wall(e * 28, -4, 7.2, 6.4, 3.5, pi / 2);
      if (!south && e === 1) {
        // Lift-only entrance: pale tiled surround and an illuminated header over the closed portal.
        for (const dz of [-1.66, 1.66]) ceramic(27.88, -2.6, 7.25 + dz, -pi / 2, 1.48, 2.76, true);
        panel("lift-header", 27.55, -1.02, 7.25, -pi / 2, 3.9, 0.54, liftHeader);
        board(27.62, -1.51, 7.25, -pi / 2, 1.8, 0.28, "×", "地上行き専用改札・使用不可", "Street lift unavailable", true);
      }
      else board(e * 27.82, -2.3, 7.25, -e * pi / 2, 2.2, 0.52, "×", "立入禁止", "Staff only", true);
      wall(e * 1.45, -8, 10.2, 10.4, 5.15, pi / 2);
      stairLining(e * 1.45, -5.46, 10.2, e, 5.04);
      box(e * 1.45, -2.83, 10.2, 0.22, 0.07, 10.4, steel, "metal");
      for (let i = 0; i <= 10; i++) box(e * 1.45, -3.43, 5.2 + i, 0.09, 1.15, 0.09, steel);
    }
    wall(0, -5.1, 5, 2.9, 4.6);
    box(0, -4.05, 4.5, 2.9, 0.1, 1, ink);
    barrier(0, -2.25, 4.5, 2.9, 3.5, 1);
    box(0, -2.25, 4.5, 2.9, 3.5, 0.98, 0x526171);
    board(0, -2.12, 5.18, 0, 2.35, 0.56, other, "連絡通路 ↓", "Other platform");
    for (const x of [-0.94, 0.94]) box(x, -5.25, 4.86, 0.04, 0.4, 0.04, ink, "metal");
    board(0, -5.58, 4.86, pi, 2.4, 0.52, num, dest, en);
    board(0, -5.58, 4.97, 0, 2.4, 0.52, other, cross, "Other platform");
    for (const [x, w] of [[-21, 14], [15.5, 25]] as const) {
      wall(x, -4, 10.4, w);
      ceramic(x, -2.3, 10.29, pi, w, 2.85);
      box(x, -0.86, 10.26, w, 0.22, 0.1, red);
    }
    for (const x of [-24, -18, 9, 15, 21]) {
      board(x, -2.18, 10.18, pi, 3.5, 0.8, "M03", "新高円寺", "Shin-koenji   ·   " + en);
      box(x, -3.99, 9.75, 1.95, 0.015, 0.66, 0x757471);
    }
    // Keep the shared door assembly. The beam and structure sit over the track.
    box(0, -0.87, 2.9, 56, 0.74, 1.4, 0x555354);
    for (const x of [-25, -19, -13, 6, 12, 18, 24])
      box(x, -0.94, 0, 0.96, 0.88, 1, 0x686662);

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

    // A stair lantern with glazed clerestory, louvred roof and a deep entrance fascia.
    for (const e of [-1, 1]) {
      wall(-9 + e * 1.46, -4, 32.2, 10.4, 4.95, pi / 2);
      stairLining(-9 + e * 1.46, -1.61, 32.2, e, 4.7);
      box(-9 + e * 1.46, 2.18, 32.2, 0.08, 2.47, 10.4, 0x9cbed3, "glass");
      for (let i = 0; i <= 5; i++) box(-9 + e * 1.46, 2.18, 27 + i * 2.08, 0.14, 2.5, 0.14, ink, "metal");
      box(-9 + e * 1.46, 1, 32.2, 0.23, 0.1, 10.4, steel, "metal");
      box(-9 + e * 1.51, 1.28, 37.39, 0.28, 2.56, 0.34, 0xdddcd4, "stone");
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
    box(-9, 2.52, 39.22, 2.4, 0.05, 0.07, 0xfff4dc, "lit");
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
      // E2 street photo, 2022. Massing guided by the north LAS band, not a measured facade.
      box(-9, 7.45, 32, 12, 7.9, 10, 0xbdb5a6, "stone");
      for (const x of [-12.85, -5.15]) {
        box(x, 1.76, 32, 4.3, 3.52, 10, 0x978e7c, "stone");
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
        box(x, 1.76, 32, 4.3, 3.52, 10, 0xb5a998, "stone");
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
  const at = new T.Matrix4(), tint = new T.Color();
  for (const mesh of [...b.root.children] as InstanceType<typeof T.InstancedMesh>[]) {
    const members = new Map<InstanceType<typeof T.Group>, number[]>();
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, at);
      const [x, y, z] = at.elements.slice(12) as [number, number, number];
      const stair = Math.abs(z) > 26.9 && Math.abs(z) < 39.5 && Math.abs(x + 9 * Math.sign(z)) < 2.2;
      const group = y > -0.3 && !stair ? streets[z > 0 ? 0 : 1]! : b.root;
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
  const upperLevel = some("column", "poster", "fence", "gate", "doors", "stairs");
  const sideRooms = some("lift", "dots", "kiosk");
  const hallMachines = some("drink hall-south", "drink hall-north");
  const platformEnds = some("bench", "liftGate"), link = some("stairs link", "bars link");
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
  root.updateMatrixWorld(true);
  const roles = sceneFromGlbRoles(root);
  root.add(city.root);
  return {
    root, ...roles,
    spawnPoints: [{ ...openingPose.position, headingDeg: 0, label: "新高円寺駅 出口1" }],
    environment: { lighting: "scene", envIntensity: 0.32, background: 0xbcd6e9, exposure: 1 },
    update(_dt, _elapsed, camera) {
      if (!camera) return;
      // Hide only what solid walls or floors already cover from this whole area. The limits sit clear of
      // each doorway because the camera still holds the previous frame's pose.
      const { x, y, z } = camera.position, along = Math.abs(z), high = y > 4;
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
    dispose() { city.dispose(); disposePlacement(root); },
  };
}
