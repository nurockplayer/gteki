import * as T from "three";
import { Kit, type Platform } from "../../../../stations/shared/yamanote/kit.ts";
import { ink } from "../../../../stations/shared/yamanote/graphics.ts";
import { courtPiers, courtHalf, courtStart, hallHalf, hallLength, monumentAt, marketAt } from "./passage.ts";
import { foodStreet } from "./market.ts";

const brass = 0xc49351,
  iron = 0x27343d,
  glow = 0xffce84;
const span = hallLength - courtStart;
const axis = -(courtStart + span / 2);
const tau = Math.PI * 2;

// Cast bronze layered over a single core. All feathers share a draw call.
function owl(root: T.Group) {
  const parts = new T.InstancedMesh(
    new T.SphereGeometry(1, 20, 14),
    new T.MeshStandardMaterial({ metalness: 0.23, roughness: 0.48 }),
    128,
  );
  const pose = new T.Object3D();
  let count = 0;
  function form(x: number, y: number, z: number, w: number, h: number, d: number, color: number, a = 0) {
    pose.position.set(x, y, z);
    pose.scale.set(w, h, d);
    pose.rotation.z = a;
    pose.updateMatrix();
    parts.setMatrixAt(count, pose.matrix);
    parts.setColorAt(count++, new T.Color(color));
  }
  const green = 0x36605b,
    patina = 0x578573,
    gold = 0xeab363;
  form(0, 0.96, 0, 0.87, 0.99, 0.72, green);
  form(0, 1.68, 0, 0.98, 0.79, 0.76, green);
  for (let j = 0; j < 5; j++) {
    const y = 0.42 + j * 0.176;
    for (let i = -3; i <= 3; i++) {
      const x = (i + (j % 2) * 0.5) * 0.175;
      const z = 0.72 * Math.sqrt(Math.max(0, 1 - (x / 0.87) ** 2 - ((y - 0.96) / 0.99) ** 2));
      form(x, y, z, 0.134, 0.174, 0.076, (i + j) % 2 ? 0x9e955f : 0xc7ac71, -x * 0.6);
    }
  }
  for (const s of [-1, 1]) {
    form(0.736 * s, 2.112, -0.08, 0.214, 0.496, 0.25, green, -0.48 * s);
    form(s * 0.786, 0.947, 0.028, 0.286, 0.831, 0.53, green, 0.16 * s);
    for (let i = 0; i < 6; i++)
      form(s * (0.774 + i * 0.032), 0.842, 0.39 - i * 0.113, 0.131, 0.572, 0.152, i % 2 ? patina : green, s * 0.16);
    for (let i = -1; i <= 1; i++) form(s * 0.35 + i * 0.117, 0.09, 0.312, 0.072, 0.115, 0.196, brass);
    const x = s * 0.4;
    form(x, 1.736, 0.551, 0.494, 0.524, 0.198, patina, -s * 0.26);
    form(x, 1.755, 0.701, 0.361, 0.367, 0.135, 0x203935);
    form(x, 1.755, 0.769, 0.298, 0.301, 0.117, gold);
    form(x, 1.755, 0.812, 0.222, 0.226, 0.136, 0x111b1c);
    form(x - 0.071, 1.834, 0.936, 0.037, 0.037, 0.023, 0xffeabd);
    form(s * 0.42, 2.169, 0.526, 0.555, 0.074, 0.152, 0x8a9e77, s * 0.31);
  }
  form(0, 1.462, 0.74, 0.106, 0.224, 0.137, gold);
  parts.count = count;
  parts.position.set(0, 0.96, -monumentAt);
  root.add(parts);
}

// Station clock keeps Japan time independently of the player's device zone.
function clock(b: Kit) {
  const z = -monumentAt,
    y = 2.48;
  const dial = new T.Group();
  dial.position.set(0, y, z);
  b.root.add(dial);
  const metal = new T.MeshStandardMaterial({ color: 0xe4a85b, roughness: 0.27, metalness: 0.27 });
  const ring = (r: number, thick: number, a: number, tilt: number) => {
    const mesh = new T.Mesh(new T.TorusGeometry(r, thick, 10, 96), metal);
    mesh.rotation.set(tilt, a, 0);
    dial.add(mesh);
    return mesh;
  };
  ring(1.133, 0.066, 0, 0).position.z = 0.146;
  ring(1.133, 0.066, 0, 0).position.z = -0.146;
  ring(1.365, 0.033, 0.35, 0.34);
  ring(1.518, 0.037, -0.39, -0.51);
  const caseMesh = new T.Mesh(new T.CylinderGeometry(1.13, 1.13, 0.305, 64), metal);
  caseMesh.rotation.x = Math.PI / 2;
  dial.add(caseMesh);
  for (const s of [-1, 1]) {
    b.rod(s * 0.752, 1.204, z, 0.115, 1.38, brass);
    b.face(
      0,
      y,
      z + s * 0.159,
      2.192,
      2.192,
      s === 1 ? 0 : Math.PI,
      "dial",
      (g) => {
        const fill = g.createRadialGradient(500, 500, 25, 500, 500, 499);
        fill.addColorStop(0, "#284e68");
        fill.addColorStop(1, "#0e192b");
        g.fillStyle = fill;
        g.beginPath();
        g.arc(500, 500, 500, 0, tau);
        g.fill();
        for (let i = 0; i < 172; i++) {
          const a = i * 2.4,
            r = 361 * Math.sqrt(i / 172);
          g.fillStyle = i % 5 ? "#85b5c4" : "#f4c886";
          g.fillRect(500 + r * Math.cos(a), 500 + r * Math.sin(a), 2 + (i % 4), 2 + (i % 4));
        }
        for (let i = 0; i < 60; i++) {
          g.save();
          g.translate(500, 500);
          g.rotate((i * tau) / 60);
          g.fillStyle = "#ffda8e";
          g.fillRect(i % 5 ? -2 : -6, -472, i % 5 ? 4 : 12, i % 5 ? 21 : 42);
          g.restore();
        }
        for (let i = 1; i <= 12; i++) {
          const a = (i * tau) / 12;
          ink(g, String(i), 500 + 380 * Math.sin(a), 500 - 380 * Math.cos(a), 69, "#ffebba", "center");
        }
        ink(g, "新　宿", 500, 282, 38, "#ffda8e", "center");
        ink(g, "S H I N J U K U", 500, 716, 25, "#ffda8e", "center");
      },
      768,
    );
  }
  const hands = [0.57, 0.83, 0.93].map((length, i) => {
    const pair = new T.Group();
    for (const s of [-1, 1]) {
      const m = new T.Mesh(
        new T.BoxGeometry([0.063, 0.038, 0.014][i], length + 0.14, 0.013),
        new T.MeshBasicMaterial({ color: i === 2 ? 0xff6741 : 0xffedba }),
      );
      m.position.set(0, (length - 0.14) / 2, s * (0.18 + 0.021 * i));
      const pivot = new T.Group();
      pivot.add(m);
      pair.add(pivot);
    }
    dial.add(pair);
    return pair;
  });
  return () => {
    const seconds = Date.now() / 1000 + 9 * 3600;
    for (const [i, period] of [43200, 3600, 60].entries()) {
      const a = (tau * (seconds % period)) / period;
      hands[i]!.children[0]!.rotation.z = a;
      hands[i]!.children[1]!.rotation.z = -a;
    }
  };
}

function meetingPoint(b: Kit) {
  const z = -monumentAt;
  b.box(0, 0.18, z, 3.28, 0.36, 3.28, iron);
  b.box(0, 0.324, z, 3.29, 0.033, 3.29, 0xffb251, "lit");
  for (let i = -7; i <= 7; i++) b.box(0, 0.4, z + i * 0.216, 3.29, 0.097, 0.205, i % 2 ? 0x8b5435 : 0xa66848);
  b.box(0, 0.682, z, 2.19, 0.47, 2.111, 0x1c282c);
  b.box(0, 0.923, z, 2.21, 0.069, 2.159, brass, "alloy");
  for (const s of [-1, 1]) {
    b.face(
      0,
      0.681,
      z + 1.062 * s,
      1.53,
      0.328,
      s > 0 ? 0 : Math.PI,
      "plaque",
      (g) => {
        g.fillStyle = "#182628";
        g.fillRect(0, 0, 1000, 220);
        ink(g, b.day ? "ふくろう広場" : "星時計広場", 500, 75, 82, "#ffdda0", "center");
        ink(g, b.day ? "O W L    S Q U A R E" : "S T A R    C L O C K", 500, 165, 36, "#e7b769", "center");
      },
      512,
    );
  }
  if (!b.day) return clock(b);
  owl(b.root);
}

// A shallow, faceted barrel vault with glazed bays, exposed ribs and two
// lower galleries. The luminous panes face down into the room.
function vault(b: Kit) {
  const bay = span / 8;
  const beam = b.day ? 0x755237 : 0x304254;
  const pane = (x: number) => 5.86 - 0.0245 * x * x;
  const dx = 1.08;
  for (let i = -8; i < 8; i++) {
    const left = i * dx,
      right = left + dx;
    const tilt = Math.atan2(pane(right) - pane(left), dx);
    const x = (left + right) / 2,
      y = (pane(left) + pane(right)) / 2;
    const w = dx / Math.cos(tilt) + 0.015;
    const glass = b.face(
      x,
      y,
      axis,
      span,
      w,
      0,
      "vault" + (Math.abs(i) % 3),
      (g) => {
        const h = (1000 * w) / span;
        const light = g.createLinearGradient(0, 0, 0, h);
        light.addColorStop(0, b.day ? "#dba161" : "#274c73");
        light.addColorStop(0.45, b.day ? "#ffedbd" : "#5c99b0");
        light.addColorStop(1, b.day ? "#ffd791" : "#244b68");
        g.fillStyle = light;
        g.fillRect(0, 0, 1000, h + 1);
        for (let j = 0; j < 8; j++) {
          const u = j * 125;
          g.lineWidth = 0.68;
          g.strokeStyle = b.day ? "#ac7a50" : "#a8d8dc";
          g.beginPath();
          g.moveTo(u, 0);
          g.lineTo(u + 62.5, h);
          g.lineTo(u + 125, 0);
          g.stroke();
          g.fillStyle = b.day ? "#91523368" : "#032e4c70";
          g.fillRect(u + 61.55, 0, 1.9, h);
          for (let k = 0; k < 78; k++) {
            g.fillStyle = b.day ? "#fff5cf5f" : "#e4fff9a9";
            g.fillRect(
              u + 62 + 60 * Math.sin(k * 23 + i * 12),
              h * (0.5 + 0.46 * Math.sin(k * 17 + i * 4)),
              0.6 + (k % 3) * 0.45,
              1.2,
            );
          }
        }
      },
      1536,
    );
    glass.rotation.set(Math.PI / 2, 0, Math.PI / 2);
    glass.rotateOnWorldAxis(new T.Vector3(0, 0, 1), tilt);
    b.box(left, pane(left) - 0.051, axis, 0.076, 0.112, span, beam, "alloy");
    for (let j = 0; j <= 8; j++) {
      const z = -courtStart - j * bay;
      b.box(x, y - 0.121, z, w + 0.026, 0.216, 0.127, beam, "paint", tilt);
      b.box(x, y - 0.239, z, w + 0.022, 0.025, 0.15, j % 2 ? brass : 0xffdfaa, j % 2 ? "alloy" : "lit", tilt);
    }
  }
  for (const s of [-1, 1]) {
    b.box(s * 10.44, 3.496, axis, 3.651, 0.23, span, iron);
    for (let i = 0; i < 16; i++) {
      b.box(
        s * (8.71 + i * 0.23),
        3.345,
        axis,
        0.123,
        0.176,
        span,
        i % 4 === 1 ? glow : beam,
        i % 4 === 1 ? "lit" : "paint",
      );
    }
    b.box(s * 8.64, 3.66, axis, 0.426, 0.812, span, beam);
    b.box(s * 8.396, 3.778, axis, 0.066, 0.079, span, glow, "lit");
    for (const row of courtPiers) {
      const x = s * 8.64;
      b.box(x, 1.675, -row, 0.78, 3.35, 0.78, 0xb3ab9b);
      for (let i = -3; i <= 3; i++) {
        b.box(x - s * 0.39, 1.617, -row + i * 0.113, 0.029, 2.81, 0.028, beam);
      }
      for (const y of [0.225, 2.98]) {
        b.box(x, y, -row, 0.807, 0.433, 0.807, iron, "alloy");
        b.box(x, y + 0.192, -row, 0.814, 0.038, 0.814, brass, "alloy");
      }
      b.box(x - s * 0.775, 3.41, -row, 2.16, 0.174, 0.28, beam, "paint", -s * 0.554);
      b.box(x - s * 0.775, 3.329, -row, 2.166, 0.032, 0.285, glow, "lit", -s * 0.554);
    }
  }
  // Clerestories cap the curved roof. The front has an arcade-sized opening.
  for (const back of [false, true]) {
    const z = back ? -hallLength : -courtStart;
    if (!back) {
      for (const s of [-1, 1])
        b.box((s * (courtHalf + hallHalf)) / 2, 1.56, z, courtHalf - hallHalf, 3.16, 0.226, iron);
      b.box(0, 4.561, z, 2 * courtHalf, 2.924, 0.222, iron);
    }
    const dir = back ? 1 : -1;
    for (let i = -44; i <= 44; i++) {
      const x = i * 0.271,
        h = Math.max(0.21, pane(x) - 3.21);
      b.box(x, 3.105 + h / 2, z + dir * 0.143, 0.114, h, 0.117, beam);
    }
    b.box(0, 3.121, z + dir * 0.21, 2 * courtHalf, 0.107, 0.122, glow, "lit");
    b.face(
      0,
      4.224,
      z + dir * 0.28,
      7.9,
      1.16,
      back ? 0 : Math.PI,
      back ? "market" : "return",
      (g) => {
        g.fillStyle = "#1d2a30";
        g.fillRect(0, 0, 1000, 151);
        if (back) {
          ink(g, b.day ? "池 袋　　食 の 小 径" : "新 宿　　夜 の 小 径", 500, 52, 61, "#ffe2aa", "center");
          ink(
            g,
            b.day ? "I K E B U K U R O    /    F O O D   H A L L" : "S H I N J U K U    /    N I G H T   M A R K E T",
            500,
            119,
            24,
            "#f8c886",
            "center",
          );
        } else {
          g.fillStyle = "#91c855";
          g.fillRect(0, 0, 217, 147);
          ink(g, "↑  JR", 104, 68, 74, "#0b1f18", "center");
          ink(g, b.day ? "中央1改札" : "西口改札", 284, 70, 71, "white");
          ink(g, b.day ? "Central Gate 1" : "West Gate", 970, 70, 41, "#ffde94", "right", 319);
        }
      },
      1024,
    );
    for (const s of [-1, 1]) {
      const x = s * 9.12;
      for (let i = -8; i <= 8; i++) b.box(x + i * 0.242, 1.53, z + dir * 0.137, 0.165, 3.066, 0.11, beam);
      b.face(
        x,
        1.61,
        z + dir * 0.203,
        3.76,
        1.834,
        back ? 0 : Math.PI,
        "wing",
        (g) => {
          g.fillStyle = b.day ? "#164e45" : "#183852";
          g.fillRect(0, 0, 1000, 490);
          g.strokeStyle = "#d4ac70";
          g.lineWidth = 3;
          for (let i = 0; i < 12; i++) {
            g.beginPath();
            g.arc(0, 0, 41 * i, 0, tau);
            g.stroke();
            g.beginPath();
            g.arc(1000, 490, 41 * i, 0, tau);
            g.stroke();
          }
          ink(g, b.day ? "池袋" : "新宿", 500, 198, 142, "#fce4c2", "center");
          ink(g, b.day ? "I K E B U K U R O" : "S H I N J U K U", 500, 341, 42, "#f1ba79", "center");
        },
        512,
      );
    }
  }
}

function guideStrip(b: Kit) {
  const gold = 0xe9ae3a;
  const strip = (x: number, z: number, w: number, d: number) => {
    b.box(x, 0.006, z, w, d > 1 ? 0.014 : 0.013, d, gold);
    const along = d > 1;
    for (let i = -1; i <= 1; i++)
      b.box(
        x + (along ? i * 0.094 : 0),
        0.017,
        z + (along ? 0 : i * 0.094),
        along ? 0.038 : w,
        0.008,
        along ? d : 0.038,
        0xffca44,
      );
  };
  strip(0, -38.22, 0.34, 4.52);
  for (const z of [-40.5, -61.2]) strip(0, z, 11.52, 0.34);
  for (const s of [-1, 1]) {
    strip(s * 5.76, -50.85, 0.34, 20.7);
    for (const z of [-40.5, -61.2]) {
      b.box(s * 5.76, 0.018, z, 0.61, 0.017, 0.61, gold);
      for (let i = -2; i <= 2; i++)
        for (let j = -2; j <= 2; j++) b.box(s * 5.76 + i * 0.117, 0.031, z + j * 0.117, 0.052, 0.01, 0.052, 0xffd45a);
    }
  }
}

export function buildCourt(spec: Platform) {
  const b = new Kit(spec, true);
  vault(b);
  guideStrip(b);
  const tick = meetingPoint(b);
  const steam = foodStreet(b, marketAt);
  const root = b.build();
  return {
    root,
    update(dt: number) {
      tick?.();
      steam(dt);
    },
  };
}
