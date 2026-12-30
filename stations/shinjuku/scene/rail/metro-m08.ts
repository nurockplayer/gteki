import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { SceneContext, StationScene } from "@gteki/scene-api";
import type { RailLane } from "@gteki/scene-api/rail-registry";
import { GATE_CABINET_PARTS, gateCabinetTemplate, placeGateCabinet } from "../gate-cabinet.ts";
import { Blocks, Signs, SignSheet, text } from "../../../shared/plateau-city/parts.ts";
import { BANKS, LANES, LINK, PILLARS } from "../areas/m08-platform-east.ts";
import { stableHypot } from "../stable-hypot.ts";
import { SIGN_FONT_STACK, signTexture, tactileTexture, tileTextures } from "../textures.ts";

/**
 * Marunouchi Line East gate (M08), public and paid sides. Illustrative: only the gate centre and floor height
 * (positions.ts, through the lane) and the 8.16 m opening (evidence/underground.json limits, bdry_7e5c8373) are
 * measured. Nothing here enters navigation, and the platform area owns all walking surfaces and collision through the public hall.
 *
 * Facing, inferred: the surveyed floor 979911ab has a slit along ENU x through the gate centre, so the gate line
 * runs east–west. The only level change beside it (to −8.75 m, toward the platform) lies north-west of that slit,
 * so the paid side is taken as north (ENU +y) and the public hall as south. A second slit 7.15 m north and the
 * photos (a second gate line seen straight through the paid area) place the rear bank. Hall size, walls,
 * column positions, ceiling height and sign positions are guesses from the photos in metro-m08-plan.md.
 *
 * Local frame (m): origin on the gate centre at floor height, +X east, +Y up, +Z south (public side).
 */
const OPENING = 8.16, HALF = OPENING / 2;
/** The ceiling sits just above the header boards, as in the photos: a proportion, not a measurement. */
const BOARD = 0.36, BOARD_Y = 2.13, H = BOARD_Y + BOARD / 2 + 0.04, PUBLIC_DEPTH = 14.4, PAID_DEPTH = 9.6, HALL_HALF = 8, PAID_HALF = 6, WALL = 0.2;
const MARUNOUCHI_RED = "#f62e36";
/** Cabinet centres along the line: four west of the marked column (the pink wide lane is the last one), three east. */
const [WEST_BANK, EAST_BANK] = BANKS[0]!.rows, COLUMN_X = 0.75;
const HEADER = { x0: -3.05, west: 0.35, east: 1.15, x1: 3.55 };
const REAR_BANK = { north: -BANKS[1]!.z, x: BANKS[1]!.rows[0]! };

export default function buildMetroM08(ctx: SceneContext, lane: RailLane): StationScene {
  const T = ctx.THREE, high = ctx.quality === "high";
  const [gx, gy, gz] = lane.gates.find(gate => gate.id === "metro-m08-east-public")!.position!;
  const root = new T.Group();
  root.name = "rail:metro-m08";
  root.userData.illustrative = true;
  root.position.set(...ctx.enuToRenderer({ x: gx, y: gy, z: gz }));
  const owned: { dispose(): void }[] = [];
  const keep = <R extends { dispose(): void }>(resource: R) => { owned.push(resource); return resource; };

  const unit = keep(new T.BoxGeometry());
  const matrix = new T.Matrix4();
  /** Boxes as [x, y, z, width, height, depth], one draw per material. */
  const boxes = (material: import("three").Material, list: number[][], geometry: import("three").BufferGeometry = unit) => {
    const mesh = new T.InstancedMesh(geometry, keep(material), list.length);
    list.forEach(([x, y, z, w, h, d], i) => mesh.setMatrixAt(i, matrix.makeScale(w!, h!, d!).setPosition(x!, y!, z!)));
    root.add(mesh);
    owned.push(mesh);
    return mesh;
  };
  const plane = (material: import("three").Material, w: number, h: number, x: number, y: number, z: number, turn = 0) => {
    const mesh = new T.Mesh(keep(new T.PlaneGeometry(w, h)), keep(material));
    mesh.position.set(x, y, z);
    mesh.rotation.y = turn;
    root.add(mesh);
    return mesh;
  };

  // Trace the public room, paid room and approach as one continuous tiled surface.
  const outline = [[-8, 0], [-8, PUBLIC_DEPTH], [8, PUBLIC_DEPTH], [8, 0], [6, 0], [6, -PAID_DEPTH],
    [-6, -PAID_DEPTH], LINK[2]!, LINK[1]!, LINK[0]!, LINK[5]!, LINK[4]!, LINK[3]!, [-6, 0]];
  const surface = keep(new T.ShapeGeometry(new T.Shape(outline.map(([x, z]) => new T.Vector2(x, -z!)))));
  surface.rotateX(-Math.PI / 2);
  const tiles = tileTextures({ base: "#d6ccb6", grout: "#a79d88", n: 4, seed: 808, speckle: 0.16 });
  for (const map of Object.values(tiles)) { keep(map); map.repeat.set(1 / 1.8, 1 / 1.8); }
  tileJoints(tiles.map.image as HTMLCanvasElement, 4);
  // The station skin repaints lit lane materials in its own cool stone and drops their maps, so the two finishes
  // that carry this gate's colour are unlit and kept off the skin (the lane's documented opt-out).
  const floor = new T.Mesh(surface, keep(new T.MeshBasicMaterial({ map: tiles.map })));
  floor.userData.astraSkin = false;
  root.add(floor);

  // Ceiling: brown slats running along the gate line, 0.15 m pitch.
  const slats = keep(new T.CanvasTexture(slatCanvas()));
  slats.wrapS = slats.wrapT = T.RepeatWrapping;
  slats.colorSpace = T.SRGBColorSpace;
  slats.anisotropy = high ? 8 : 2;
  slats.repeat.set(1 / 1.2, 1 / 1.2);
  const ceiling = new T.Mesh(floor.geometry, keep(new T.MeshBasicMaterial({ map: slats, side: T.BackSide })));
  ceiling.userData.astraSkin = false;
  ceiling.position.y = H;
  root.add(ceiling);
  boxes(new T.MeshBasicMaterial({ color: 0xfff6e2 }), [
    [-2.6, H - 0.02, 7.2, 0.16, 0.04, 12.4], [2.6, H - 0.02, 7.2, 0.16, 0.04, 12.4],
    [0, H - 0.02, 1.1, 7.4, 0.04, 0.16], [0, H - 0.02, -3.6, 10, 0.04, 0.16], [0, H - 0.02, -8.4, 10, 0.04, 0.16],
  ]);

  // Public walls and the wings of the original 8.16 m opening stay in place.
  const wing = HALL_HALF - HALF;
  /** End panels stop under the header boards; the soffit above them carries the boards. */
  const PANEL = BOARD_Y - BOARD / 2 - 0.02, beam = H - PANEL;
  /** Wall faces as [centre x, centre z, length, turn about Y, shade]. */
  const faces: number[][] = [
    [0, PUBLIC_DEPTH, 2 * HALL_HALF, Math.PI, 1], [-HALL_HALF, PUBLIC_DEPTH / 2, PUBLIC_DEPTH, Math.PI / 2, 0.94],
    [HALL_HALF, PUBLIC_DEPTH / 2, PUBLIC_DEPTH, -Math.PI / 2, 0.94],
    [-HALF - wing / 2, WALL / 2, wing, 0, 1], [HALF + wing / 2, WALL / 2, wing, 0, 1],
    [0, -PAID_DEPTH, 2 * PAID_HALF, 0, 0.97], [-PAID_HALF, -7.9, 3.4, Math.PI / 2, 0.92],
    [-PAID_HALF, -0.675, 1.35, Math.PI / 2, 0.92],
    [-5.04, -WALL / 2, 1.92, Math.PI, 0.96], [5.04, -WALL / 2, 1.92, Math.PI, 0.96],
    [PAID_HALF, -PAID_DEPTH / 2, PAID_DEPTH, -Math.PI / 2, 0.92],
  ];
  for (const i of [0, 1, 3, 4]) {
    const [x, z] = LINK[i]!, [x1, z1] = LINK[i + 1]!;
    faces.push([(x + x1) / 2, (z + z1) / 2, stableHypot(x1 - x, z1 - z), Math.atan2(z - z1, x1 - x), 0.96]);
  }
  const sheets = faces.map(([x, z, length, turn, shade]) => {
    const face = new T.PlaneGeometry(length!, H);
    const uv = face.getAttribute("uv");
    for (let k = 0; k < uv.count; k++) uv.setX(k, uv.getX(k) * Math.round(length! / 0.9));
    face.setAttribute("color", new T.Float32BufferAttribute(Array(12).fill(shade), 3));
    return face.rotateY(turn!).translate(x!, H / 2, z!);
  });
  const panels = keep(new T.CanvasTexture(panelCanvas()));
  panels.wrapS = T.RepeatWrapping;
  panels.colorSpace = T.SRGBColorSpace;
  panels.anisotropy = high ? 8 : 4;
  const wallSheet = new T.Mesh(keep(mergeGeometries(sheets)), keep(new T.MeshBasicMaterial({ map: panels, vertexColors: true })));
  wallSheet.userData.astraSkin = false;
  root.add(wallSheet);
  for (const face of sheets) face.dispose();
  // Close the unused width up to the end cabinets of each bank.
  boxes(new T.MeshStandardMaterial({ color: 0x2c5a8e, roughness: 0.55 }), [
    [-3.54, PANEL / 2, 0, 1.08, PANEL, 0.5], [3.79, PANEL / 2, 0, 0.58, PANEL, 0.5],
    [-3.95, PANEL / 2, -REAR_BANK.north, 4.1, PANEL, 0.5], [4.15, PANEL / 2, -REAR_BANK.north, 3.7, PANEL, 0.5],
    [COLUMN_X, 0.5, 0, 1.21, 1, 0.22],
  ]);

  // Gate cabinets (the station's own close-range cabinet), merged to one draw per part.
  const placed = [
    ...[...WEST_BANK!, ...EAST_BANK!].map((x, i) => ({ dir: { x: 0, y: 1 }, c: { x, y: 0 }, aisle: i === 3 || i === 6 ? -1 as const : 1 as const })),
    ...REAR_BANK.x.map((x, i) => ({ dir: { x: 0, y: -1 }, c: { x, y: REAR_BANK.north }, aisle: i === 0 ? -1 as const : 1 as const })),
  ];
  const templates = { 1: gateCabinetTemplate(1), [-1]: gateCabinetTemplate(-1) };
  const cabinets = placed.map(({ dir, c, aisle }) => placeGateCabinet(templates[aisle], { center: { x: 0, y: 0, z: 0 }, dir }, c));
  const finish = {
    body: new T.MeshStandardMaterial({ color: 0xc4c8cc, metalness: 0.55, roughness: 0.42 }),
    top: new T.MeshStandardMaterial({ color: 0x3b3e44, roughness: 0.5 }),
    ic: new T.MeshBasicMaterial({ color: 0x3f9bff }),
    ok: new T.MeshBasicMaterial({ color: 0x35d06a }),
  };
  for (const part of GATE_CABINET_PARTS) {
    const parts = cabinets.map(cabinet => cabinet[part]);
    root.add(new T.Mesh(keep(mergeGeometries(parts)), keep(finish[part])));
    for (const geometry of [...parts, templates[1][part], templates[-1][part]]) geometry.dispose();
  }

  // Round columns with metal-grey kick plates; the one between the banks carries the station mark.
  const round = keep(new T.CylinderGeometry(1, 1, 1, high ? 24 : 12, 1, true));
  const columns = PILLARS;
  boxes(new T.MeshStandardMaterial({ color: 0xd9d2c2, roughness: 0.6 }),
    columns.map(([x, z], i) => { const r = i === 5 ? 0.38 : 0.42; return [x, H / 2, z, r, H, r]; }), round);
  boxes(new T.MeshBasicMaterial({ color: 0x8b8f93 }), columns.map(([x, z], i) => { const r = i === 5 ? 0.385 : 0.425; return [x!, 0.06, z!, r, 0.12, r]; }), round);

  // Contact shadows: a soft dark patch on the floor under every cabinet, column and end panel.
  const soft = keep(new T.CanvasTexture(shadowCanvas()));
  const shade = keep(new T.PlaneGeometry().rotateX(-Math.PI / 2));
  const shadows = boxes(new T.MeshBasicMaterial({ map: soft, transparent: true, depthWrite: false }), [
    ...placed.map(({ dir, c }) => [c.x, 0.006, -c.y, dir.x ? 1.9 : 0.62, 1, dir.x ? 0.62 : 1.9]),
    ...columns.map(([x, z]) => [x!, 0.006, z!, 1.5, 1, 1.5]),
    [-3.35, 0.006, 0, 1.9, 1, 0.95], [3.615, 0.006, 0, 1.35, 1, 0.95], [-3.29, 0.006, -REAR_BANK.north, 2, 1, 0.95],
  ], shade);
  shadows.userData.astraSkin = false;
  shadows.renderOrder = 1;
  // The wide lane's pink side panels, on the two cabinets that face it.
  boxes(new T.MeshBasicMaterial({ color: 0xe0669c }), [WEST_BANK![2]! + 0.113, WEST_BANK![3]! - 0.113].map(x => [x, 0.5, 0, 0.012, 0.56, 1.05]));

  // Tactile line to the east bank.
  const tactile = keep(tactileTexture());
  tactile.repeat.set(1, 13.2 / 0.3);
  const guide = plane(new T.MeshStandardMaterial({ map: tactile, roughness: 0.8 }), 0.3, 13.2, 2.915, 0.004, 7.5);
  guide.rotation.x = -Math.PI / 2;

  // Signs: generic lettering and the line colour only.
  const board = (canvas: HTMLCanvasElement) => {
    const map = keep(new T.CanvasTexture(canvas));
    map.colorSpace = T.SRGBColorSpace;
    map.anisotropy = high ? 8 : 4;
    return new T.MeshBasicMaterial({ map });
  };
  // Header boards end inside the banks and the column plate hangs below them, so no sign covers another.
  plane(board(headerCanvas()), HEADER.x1 - HEADER.x0, BOARD, (HEADER.x0 + HEADER.x1) / 2, BOARD_Y, 0.16);
  plane(board(pillarCanvas()), 0.44, 1.1, COLUMN_X, 1.37, 0.21);
  const exits = [
    { x: 4.6, rows: [{ arrow: "right", ja: "B9〜B12", en: "Exits B9–B12" }, { arrow: "right", ja: "A8・A9", en: "Exits A8 / A9" }] },
    { x: -4.6, rows: [{ arrow: "left", ja: "B13", en: "Exit B13" }] },
  ] as const;
  const backs: number[][] = [];
  for (const { x, rows } of exits) {
    const sign = signTexture(rows.map(row => ({ ...row, icon: "exit" as const, tone: "exit" as const })));
    keep(sign.texture);
    const w = 1.8, h = w / sign.aspect, y = H - 0.06 - h / 2;
    plane(new T.MeshBasicMaterial({ map: sign.texture }), w, h, x, y, 5);
    backs.push([x, y, 4.97, w + 0.04, h + 0.04, 0.05], [x - 0.7, H - 0.03, 4.97, 0.03, 0.06, 0.03], [x + 0.7, H - 0.03, 4.97, 0.03, 0.06, 0.03]);
  }
  // A dark screen on the west panel, as in the photos.
  backs.push([-3.54, 1.45, 0.255, 0.95, 0.56, 0.02]);
  // The dark soffit the header boards hang on, across the opening.
  backs.push([0, H - beam / 2, 0, OPENING, beam, 0.3]);
  boxes(new T.MeshStandardMaterial({ color: 0x24272b, roughness: 0.6 }), backs);
  // The area is marked illustrative beside the gate and on the closing wall.
  const notice = signTexture([{ icon: "nomap", ja: "イメージ（未実測）", en: "Illustrative, not surveyed", tone: "warn" }]);
  keep(notice.texture);
  const noticeMaterial = new T.MeshBasicMaterial({ map: notice.texture });
  plane(noticeMaterial, 2, 2 / notice.aspect, -HALF - wing / 2, 1.5, WALL / 2 + 0.008);
  plane(noticeMaterial, 2, 2 / notice.aspect, 0, 1.5, PUBLIC_DEPTH - 0.008, Math.PI);

  // Inbound and outbound faces share one atlas with the paid-side wayfinding.
  const details = new Blocks(T, "m08-paid"), atlas = keep(new SignSheet(T, 1024, high ? 8 : 4));
  const signs = new Signs(atlas, details);
  for (const { left, right, z, dir } of LANES) for (const side of [-1, 1]) {
    const pass = side === -dir;
    signs.add(pass ? "go" : "stop", 0.19, 0.23, side > 0 ? right : left, 0.71, z + side * 0.77,
      side > 0 ? 0 : Math.PI, 360, (g, w, h) => {
        g.fillStyle = "#131821"; g.fillRect(0, 0, w, h);
        if (pass) text(g, "↑", w / 2, h / 2, h, "#49ff95", "center", w, 900);
        else {
          g.fillStyle = "#fa284c"; g.beginPath(); g.arc(w / 2, h / 2, w * 0.45, 0, 2 * Math.PI); g.fill();
          g.fillStyle = "#fff"; g.fillRect(w * 0.18, h * 0.43, w * 0.64, h * 0.14);
        }
      });
  }
  for (const [x, z, yaw, label] of [[-5.4, -3.65, -Math.PI / 2, "→"], [-1.55, -0.17, Math.PI, "↑"]] as const) {
    signs.add("jr" + label, 3.3, 0.34, x, 2.13, z, yaw, 220, (g, w, h) => {
      g.fillStyle = "#ffda32"; g.fillRect(0, 0, w, h);
      text(g, label + "  JR線・東口    A9", w * 0.04, h * 0.33, h * 0.55, "#15191b");
      text(g, "JR Lines / East Exit", w * 0.14, h * 0.78, h * 0.32, "#15191b");
    });
  }
  // Flush, closed lift directly ahead of the approach.
  details.box(5.98, 1.08, -3.65, 0.035, 2.16, 2.2, 0x414346);
  for (const s of [-1, 1]) {
    details.box(5.95, 1, -3.65 + s * 0.405, 0.04, 2, 0.79, 0x85858a);
    details.box(5.92, 1.38, -3.65 + s * 0.405, 0.04, 0.85, 0.32, 0x28363b);
  }
  signs.add("lift", 1.58, 0.3, 5.9, 2.13, -3.65, -Math.PI / 2, 220, (g, w, h) => {
    g.fillStyle = "#141a24"; g.fillRect(0, 0, w, h);
    text(g, "↕  エレベーター 休止中", w / 2, h / 2, h * 0.54, "#fff", "center", w * 0.96);
  });
  const [ax, az] = LINK[1]!, [bx, bz] = LINK[4]!;
  const x = (ax + bx) / 2, z = (az + bz) / 2;
  const guideRun = (a: number, b: number, c: number, d: number) => {
    const len = stableHypot(c - a, d - b), angle = Math.atan2(b - d, c - a);
    details.at((a + c) / 2, 0, (b + d) / 2, angle, () => {
      for (const t of [-0.1, 0, 0.1]) details.box(0, 0.009, t, len, 0.012, 0.09, 0xf3c427);
      for (const t of [-1, 1]) details.box(0, H - 0.035, t, len * 0.86, 0.04, 0.15, 0xfffcf0, "lit");
    });
  };
  guideRun(LINK[0]![0] + 0.16, (LINK[0]![1] + LINK[5]![1]) / 2 + 0.6, x, z + 0.6);
  guideRun(x, z + 0.6, -6, -3.65);
  guideRun(-6, -3.65, 5.6, -3.65);
  for (const u of [2.915, 5.55]) details.box(u, 0.019, -3.65, 0.5, 0.012, 0.5, 0xf5bf13);
  details.box(2.915, 0.009, -2.25, 0.3, 0.012, 2.8, 0xf3c427);
  const extra = details.build(), lettering = signs.build();
  extra.traverse(o => { if (o instanceof T.InstancedMesh) { keep(o); keep(o.geometry); keep(o.material); } });
  lettering.traverse(o => { if (o instanceof T.Mesh) keep(o.geometry); });
  root.add(extra, lettering);
  return {
    root, walkable: [],
    dispose() { for (const resource of owned) resource.dispose(); },
  };
}

function sheet(w: number, h: number) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  return [canvas, canvas.getContext("2d")!] as const;
}

/** Thin dark joints over the kit's tile texture, and its tile-to-tile tone evened out: unlit, it read as a checkerboard. */
function tileJoints(canvas: HTMLCanvasElement, n: number) {
  const g = canvas.getContext("2d")!, size = canvas.width, cell = size / n;
  g.fillStyle = "rgba(216,206,184,0.6)";
  g.fillRect(0, 0, size, size);
  g.fillStyle = "#857b68";
  for (let i = 0; i < n; i++) {
    g.fillRect(i * cell - 3, 0, 6, size);
    g.fillRect(0, i * cell - 3, size, 6);
  }
  g.fillRect(size - 3, 0, 3, size);
  g.fillRect(0, size - 3, size, 3);
}

/** One warm white wall panel, 0.9 m wide: a vertical joint, a shaded head under the ceiling and a grey skirting. */
function panelCanvas() {
  const [canvas, g] = sheet(128, 256);
  const fade = g.createLinearGradient(0, 0, 0, 256);
  fade.addColorStop(0, "#d2cabb");
  fade.addColorStop(0.12, "#f1ece1");
  fade.addColorStop(0.8, "#ece6da");
  fade.addColorStop(1, "#ddd6c8");
  g.fillStyle = fade;
  g.fillRect(0, 0, 128, 256);
  g.fillStyle = "#b9b1a1";
  g.fillRect(0, 0, 3, 256);
  g.fillStyle = "#9a958b";
  g.fillRect(0, 244, 128, 12);
  return canvas;
}

/** A soft dark patch, clear at the edges. */
function shadowCanvas() {
  const [canvas, g] = sheet(64, 64);
  const fade = g.createRadialGradient(32, 32, 4, 32, 32, 32);
  fade.addColorStop(0, "rgba(30,24,16,0.55)");
  fade.addColorStop(0.55, "rgba(30,24,16,0.3)");
  fade.addColorStop(1, "rgba(30,24,16,0)");
  g.fillStyle = fade;
  g.fillRect(0, 0, 64, 64);
  return canvas;
}

/** Brown slat ceiling: eight slats with dark joints, tones varying a little from slat to slat. */
function slatCanvas() {
  const [canvas, g] = sheet(64, 256);
  ["#9c7445", "#94703f", "#a07a4a", "#987240", "#9e7647", "#916c3c", "#9a7343", "#a27c4c"].forEach((tone, i) => {
    g.fillStyle = "#4a3924";
    g.fillRect(0, i * 32, 64, 32);
    g.fillStyle = tone;
    g.fillRect(0, i * 32 + 2, 64, 28);
    g.fillStyle = "rgba(255,255,255,0.10)";
    g.fillRect(0, i * 32 + 2, 64, 5);
  });
  return canvas;
}

/** The line colour as a ring with the line letter: generic lettering, not the operator's logo. */
function ring(g: CanvasRenderingContext2D, x: number, y: number, r: number, text: string[]) {
  g.fillStyle = "#ffffff";
  g.beginPath();
  g.arc(x, y, r, 0, 2 * Math.PI);
  g.fill();
  g.strokeStyle = MARUNOUCHI_RED;
  g.lineWidth = r * 0.3;
  g.beginPath();
  g.arc(x, y, r * 0.82, 0, 2 * Math.PI);
  g.stroke();
  g.fillStyle = "#1b1d20";
  g.textAlign = "center";
  g.textBaseline = "middle";
  const size = text.length > 1 ? r * 0.62 : r * 0.95;
  g.font = `700 ${size}px ${SIGN_FONT_STACK}`;
  text.forEach((line, i) => g.fillText(line, x, y + (i - (text.length - 1) / 2) * size * 0.95 + size * 0.05));
}

/** White header boards: the line over the west bank, the gate name over the east bank, a gap at the column. */
function headerCanvas() {
  const px = 2048 / (HEADER.x1 - HEADER.x0), h = Math.round(px * BOARD), k = h / 128;
  const [canvas, g] = sheet(2048, h);
  g.fillStyle = "#3a2a1a";
  g.fillRect(0, 0, 2048, h);
  const west = (HEADER.west - HEADER.x0) * px / k, east = (HEADER.east - HEADER.x0) * px / k, end = 2048 / k;
  g.scale(k, k);
  for (const [x0, x1, ja, en] of [[0, west, "丸ノ内線", "Marunouchi Line"], [east, end, "東改札", "East Gate"]] as const) {
    g.fillStyle = "#f7f7f4";
    g.fillRect(x0, 0, x1 - x0, 128);
    g.fillStyle = "#1d5fa8";
    g.fillRect(x0, 0, 16, 128);
    g.fillStyle = "#1b1d20";
    g.textAlign = "left";
    g.textBaseline = "alphabetic";
    g.font = `700 56px ${SIGN_FONT_STACK}`;
    g.fillText(ja, x0 + 40, 64);
    g.font = `500 28px ${SIGN_FONT_STACK}`;
    g.fillText(en, x0 + 42, 104);
    ring(g, x1 - 70, 64, 46, ["M"]);
  }
  return canvas;
}

/** The mark on the column between the banks: line, station name and number. */
function pillarCanvas() {
  const [canvas, g] = sheet(256, 640);
  g.fillStyle = "#f7f7f4";
  g.fillRect(0, 0, 256, 640);
  g.fillStyle = "#1d5fa8";
  g.fillRect(0, 0, 256, 28);
  g.fillRect(0, 560, 256, 80);
  g.fillStyle = "#1b1d20";
  g.textAlign = "center";
  g.textBaseline = "alphabetic";
  g.font = `600 34px ${SIGN_FONT_STACK}`;
  g.fillText("丸ノ内線", 128, 84);
  g.font = `700 62px ${SIGN_FONT_STACK}`;
  g.fillText("新宿駅", 128, 166);
  g.font = `500 26px ${SIGN_FONT_STACK}`;
  g.fillText("Shinjuku Sta.", 128, 208);
  g.fillStyle = MARUNOUCHI_RED;
  g.fillRect(28, 250, 200, 270);
  ring(g, 128, 385, 92, ["M", "08"]);
  return canvas;
}
