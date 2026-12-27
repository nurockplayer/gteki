// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/** The parts every station scene on a PLATEAU city shares: halls, gates, boarding stairs, street doors, people and lifecycle. */
import type * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import type { SceneContext, StationScene, WallSegment } from "../../../packages/scene-api/src/index.ts";
import { buildCrowd } from "../../ikebukuro/scene/crowd.ts";
import { shopChunks } from "./chunks.ts";
import { loadCity, stationFrame, type CityOptions } from "./city.ts";
import { Blocks, DEPTH, gateLine, guideBoard, neutral, Signs, SignSheet, stairs, text, tree } from "./parts.ts";
import type { Gate, HallBay, Rect, Side } from "./plan.ts";
import { island, type IslandSpec } from "./platforms.ts";

export interface CityData { bays: number[][]; trees: number[][]; doors: Record<string, number[]> }
export interface Store { id: string; name: { ja: string; en: string }; floors: { level: string; read: string; tenants: { ja: string }[] }[] }
const TILE = 0xe6e2d8;

export async function startStation(ctx: SceneContext, name: string, frame: { axisDeg: number; x?: number; z?: number }, cityOptions: (f: ReturnType<typeof stationFrame>) => CityOptions) {
  const T = ctx.THREE, low = ctx.quality === "low", f = stationFrame(T, frame.axisDeg, frame.x, frame.z);
  const shells = await loadCity(ctx, cityOptions(f));
  const root = new T.Group(); root.name = name; root.add(shells.root);
  const g = f.group(); g.name = `${name}-station`; root.add(g);
  const sheet = new SignSheet(T, low ? 1024 : 2048, Math.min(8, ctx.renderer.capabilities?.getMaxAnisotropy?.() ?? 1));
  const b = new Blocks(T, `${name}-structure`), signs = new Signs(sheet, b);
  // Overhead pieces: the sun of the Explorer stands in for the hall lights, so these must not shade the floor.
  const over = new Blocks(T, `${name}-overhead`); over.root.userData.gteki_shadow = "none";
  const street = new Blocks(T, `${name}-street`), streetSigns = new Signs(sheet, street);
  const walls: WallSegment[] = [], walkable: THREE.Object3D[] = [shells.meshes.ground!, shells.meshes.b1_floor!], cameraBlockers: THREE.Object3D[] = [shells.meshes.b1_ceiling!];
  const solid = neutral(new T.MeshStandardMaterial({ color: 0xe4e0d6, roughness: 0.9 }), 0.3), extras: { dispose(): void }[] = [solid];
  const lines: { update(t: number): void; dispose(): void }[] = [];
  const slab = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, label: string, material: THREE.Material = solid) => {
    const m = new T.Mesh(new T.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), material);
    m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); m.name = label; g.add(m); extras.push(m.geometry); return m;
  };
  let shops: ReturnType<typeof shopChunks> | null = null;

  return {
    T, ctx, low, f, root, g, sheet, b, over, signs, street, streetSigns, walls, walkable, cameraBlockers, extras, lines, solid, slab, shells,

    /** One tiled wall per outline side, with a dark skirting. */
    hallWalls(sides: readonly Side[], floor: number, topAt: (x: number, z: number) => { top: number; color?: number }, blockTo: number): void {
      for (const s of sides) {
        const x = (s.a[0] + s.b[0]) / 2, z = (s.a[1] + s.b[1]) / 2, len = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]), { top, color = TILE } = topAt(x, z);
        b.at(x - s.n[0] * 0.15, floor, z - s.n[1] * 0.15, Math.atan2(s.n[0], s.n[1]), () => {
          b.box(0, (top - floor) / 2, 0, len + 0.28, top - floor, 0.3, color, "stone"); b.box(0, 0.12, 0.16, len, 0.24, 0.04, 0x55585a, "stone");
        });
        walls.push(f.wall(s.a[0] + s.n[0] * 0.02, s.a[1] + s.n[1] * 0.02, s.b[0] + s.n[0] * 0.02, s.b[1] + s.n[1] * 0.02, floor - 1, blockTo));
      }
    },
    /** A hall's ceiling with rows of light lines and, in wide halls, columns where `clear` allows. */
    hallCeiling([x0, z0, x1, z1]: Rect, floor: number, ceiling: number, clear: (x: number, z: number) => boolean): void {
      cameraBlockers.push(slab(x0, ceiling, z0, x1, ceiling + 0.25, z1, "hall-ceiling"));
      const alongX = x1 - x0 > z1 - z0, L = alongX ? x1 - x0 : z1 - z0, W = alongX ? z1 - z0 : x1 - x0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, rows = Math.max(2, Math.round(W / 3.4));
      const put = (t: number, o: number): [number, number] => alongX ? [cx + t, cz + o] : [cx + o, cz + t];
      for (let i = 0; i < rows; i++) {
        const o = -W / 2 + (i + 0.5) * W / rows, m = Math.max(1, Math.floor(L / 3));
        for (let k = 0; k < m; k++) { const [x, z] = put(-L / 2 + (k + 0.5) * L / m, o); over.box(x, ceiling - 0.03, z, alongX ? 2.2 : 0.16, 0.05, alongX ? 0.16 : 2.2, 0xfff6e2, "lit"); }
        const [x, z] = put(0, o + W / rows / 2); over.box(x, ceiling - 0.05, z, alongX ? L : 0.1, 0.1, alongX ? 0.1 : L, 0xb8b4aa);
      }
      if (W > 9.5) for (let t = -L / 2 + 9; t < L / 2 - 6; t += 12) for (const e of [-1, 1]) {
        const [x, z] = put(t, e * W * 0.22); if (!clear(x, z)) continue;
        b.rod(x, (floor + ceiling) / 2, z, 0.34, ceiling - floor, 0xd8d4ca, "stone"); b.rod(x, floor + 0.5, z, 0.355, 1, 0x7d5a45, "stone"); b.rod(x, ceiling - 0.25, z, 0.42, 0.5, 0xa9845a);
        for (const [p, q] of [[1, 0], [0, 1]] as const) walls.push(f.wall(x - p * 0.3, z - q * 0.3, x + p * 0.3, z + q * 0.3, floor - 0.5, ceiling));
      }
    },
    /** Fare gates across a passage running along x. */
    gate(q: Gate, floor: number): void {
      b.at(q.x, floor, q.z, Math.PI / 2, () => {
        // In the turned frame local x runs along −z.
        for (const [x0, x1] of gateLine(b, signs, -q.half, q.half, 0, 0, q)) {
          for (const e of [-0.95, 0.95]) walls.push(f.wall(q.x + e, q.z - x0, q.x + e, q.z - x1, floor - 0.5, floor + 1.1, "gate"));
          for (const x of [x0, x1]) walls.push(f.wall(q.x - 0.95, q.z - x, q.x + 0.95, q.z - x, floor - 0.5, floor + 1.1, "gate"));
        }
      });
    },
    /** Shopfronts on authored hall bays and on surveyed underground walls: generic trades only. */
    shopfronts(hall: readonly HallBay[], floor: number, surveyed: readonly number[][]): void {
      const bays = [
        ...hall.map(q => { const [x, z] = f.world(q.x, q.z); return { x, y: floor, z, yaw: q.yaw + f.yaw, w: q.w }; }),
        ...surveyed.map(([x, y, z, yaw, w]) => ({ x: x!, y: z!, z: -y!, yaw: yaw! * Math.PI / 180, w: w! })),
      ].filter((_, i) => !low || i % 2 === 0);
      shops = shopChunks(T, bays, sheet); root.add(shops.root);
      for (const q of bays) {
        const c = Math.cos(q.yaw), s = Math.sin(q.yaw), h = q.w / 2, d = DEPTH - 0.12;
        walls.push({ a: { x: q.x - c * h + s * d, y: -(q.z + s * h + c * d) }, b: { x: q.x + c * h + s * d, y: -(q.z - s * h + c * d) }, zMin: q.y - 0.3, zMax: q.y + 2.6, role: "shop" });
      }
    },
    /** Stairs from a hall up to an island, the island with its trains, and everything that keeps the walker on both. */
    boarding(p: { x: number; width: number; stairW: number; stairZ: number; dir: 1 | -1; run: number; floor: number; deck: number; length: number }, sign: { key: string; w: number; draw: (c: CanvasRenderingContext2D, W: number, H: number) => void },
      line: Pick<IslandSpec, "station" | "number" | "turn" | "guide" | "phase" | "twin">): void {
      const { floor, deck, stairW: w0, dir } = p, head = p.stairZ + dir * p.run, far = head + dir * p.length, z0 = Math.min(head, far), z1 = Math.max(head, far), mid = (z0 + z1) / 2;
      stairs(b, p.x, w0, floor, deck, p.stairZ, dir);
      const unseen = new T.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: T.DoubleSide }), ramp = new T.Mesh(new T.PlaneGeometry(w0, Math.hypot(p.run, deck - floor)), unseen);
      ramp.rotation.x = -Math.PI / 2 - dir * Math.atan2(deck - floor, p.run); ramp.position.set(p.x, (floor + deck) / 2 + 0.03, p.stairZ + dir * p.run / 2); ramp.name = "stair-walk";
      g.add(ramp); walkable.push(ramp); extras.push(unseen, ramp.geometry);
      for (const e of [-1, 1]) {
        walls.push(f.wall(p.x + e * w0 / 2, p.stairZ, p.x + e * w0 / 2, head, floor - 0.5, deck + 1.1));
        b.box(p.x + e * (w0 / 2 + 0.2), (floor + deck) / 2, p.stairZ + dir * p.run / 2, 0.2, deck - floor, p.run, TILE, "stone");
      }
      b.at(p.x, floor + 3, p.stairZ - dir * 0.5, dir > 0 ? Math.PI : 0, () => { b.box(0, 0, 0, sign.w + 0.1, 0.66, 0.12, 0x20262b, "metal"); signs.add(sign.key, sign.w, 0.56, 0, 0, 0.07, 0, 190, sign.draw); });
      const built = island(T, { ...line, x: p.x, y: deck, z: mid, width: p.width, length: p.length, cars: low ? 3 : 5 });
      g.add(built.root); walkable.push(built.deck); lines.push(built);
      const w = p.width / 2 - 0.35, turn = line.turn ? -1 : 1;
      for (const e of [-1, 1]) walls.push(f.wall(p.x + e * w, z0, p.x + e * w, z1, deck - 0.5, deck + 2, "platform-edge"));
      for (const [z, x0, x1] of [[far, -w, w], [head, -w, -w0 / 2], [head, w0 / 2, w]] as const) {
        walls.push(f.wall(p.x + x0, z, p.x + x1, z, deck - 0.5, deck + 2, "platform-end"));
        b.box(p.x + (x0 + x1) / 2, deck + 1.05, z, x1 - x0, 0.06, 0.08, 0xaeb6bb, "metal"); b.box(p.x + (x0 + x1) / 2, deck + 0.55, z, x1 - x0, 1, 0.04, 0xc3dbe0, "glass");
      }
      for (const q of built.blocks) for (const [p1, p2] of [[[-1, -1], [1, -1]], [[1, -1], [1, 1]], [[1, 1], [-1, 1]], [[-1, 1], [-1, -1]]] as const)
        walls.push(f.wall(p.x + turn * (q.x + p1[0] * q.w / 2), mid + turn * (q.z + p1[1] * q.d / 2), p.x + turn * (q.x + p2[0] * q.w / 2), mid + turn * (q.z + p2[1] * q.d / 2), deck - 0.3, deck + 2, "furniture"));
    },
    /** A lit entrance on the building's street edge, with the floor guide where its shop list may be shown. */
    storeDoors(stores: readonly Store[], doors: Record<string, number[]>): void {
      for (const store of stores) {
        const door = doors[store.id]; if (!door) continue;
        const [x, y, z, yaw] = door as [number, number, number, number], outside = street, outSigns = streetSigns;
        outside.at(x, z, -y, yaw * Math.PI / 180, () => {
          outside.box(0, 3.75, 1.2, 9, 0.26, 2.6, 0x2f353a, "metal"); outside.box(0, 3.58, 1.2, 8.6, 0.05, 2.2, 0xfff3da, "lit");
          for (const e of [-1, 1]) outside.box(e * 4.3, 1.85, 0.3, 0.4, 3.7, 0.6, 0xc9c3b7, "stone");
          for (let i = 0; i < 4; i++) { outside.box(-2.85 + i * 1.9, 1.5, 0.12, 1.78, 2.95, 0.06, 0xbfe0e6, "glass"); outside.box(-3.8 + i * 1.9, 1.5, 0.14, 0.07, 3, 0.1, 0x9aa1a6, "metal"); }
          outside.box(0, 1.5, 0.03, 7.6, 3, 0.04, 0xf6dfae, "lit");
          outSigns.add(`store:${store.id}`, 8.4, 0.92, 0, 4.36, 2.3, 0, 110, (c, W, H) => { c.fillStyle = "#f7f4ec"; c.fillRect(0, 0, W, H); text(c, store.name.ja, W / 2, H * 0.4, H * 0.5, "#23282c", "center", W * 0.94, 800); text(c, store.name.en, W / 2, H * 0.8, H * 0.24, "#5d6468", "center", W * 0.9, 600); });
          outside.box(0, 4.36, 2.22, 8.6, 1.06, 0.12, 0x2f353a, "metal");
          if (store.floors.length) guideBoard(outside, outSigns, 6.2, 0, 2.2, 0, store.id, store.name, [...store.floors].reverse().map(q => ({ floor: q.level, names: q.tenants.map(n => n.ja) })), `店名・階は各施設の公式ページの記載（${store.floors[0]!.read}）。未検証 / Names and floors as printed by the building's own page, unverified`);
        });
      }
    },
    trees(spots: readonly number[][], r: () => number, clear: readonly number[][] = []): void {
      spots.forEach(([x, y, z], i) => { if (i % (low ? 2 : 1) === 0 && !clear.some(d => Math.hypot(d[0]! + Math.sin(d[3]! * Math.PI / 180) * 5 - x!, d[1]! - Math.cos(d[3]! * Math.PI / 180) * 5 - y!) < 9)) tree(street, x!, z!, -y!, r); });
    },
    finish(people: number): StationScene {
      root.add(street.build(), streetSigns.build()); g.add(b.build(), over.build(), signs.build());
      // People on the authored passages.
      const pmrem = typeof document === "undefined" ? null : new T.PMREMGenerator(ctx.renderer), room = pmrem && new RoomEnvironment(), env = pmrem && room ? pmrem.fromScene(room, 0.04) : null;
      room?.dispose(); pmrem?.dispose();
      const paths = ctx.bundle.edges.filter(e => e.mode === "walk" && e.geometry?.every(p => p.z !== null)).map(e => ({ id: e.id, from: e.from, to: e.to, verification: "verified", mode: e.mode, steps: false, geometry: e.geometry!.map(p => ({ x: p.x, y: p.y, z: p.z! })) }));
      const crowd = env ? buildCrowd(T, paths, (x, y, z) => new T.Vector3(...ctx.enuToRenderer({ x, y, z })), low ? Math.round(people * 0.4) : people, env.texture, {}, "midday") : null;
      if (crowd) root.add(crowd.group);
      root.updateMatrixWorld(true);
      const eye = new T.Vector3();
      return {
        root, walkable, colliders: [shells.meshes.b1_wall!, shells.meshes.b1_fitment!, shells.meshes.walls!, shells.meshes.brick_walls!].filter(Boolean), cameraBlockers, walls,
        spawnPoints: ctx.bundle.spawnNodeIds?.flatMap(id => { const n = ctx.bundle.nodes.find(q => q.id === id); return n ? [{ x: n.position.x, y: n.position.y, z: n.position.z ?? 0, headingDeg: ctx.bundle.spawnHeadings?.[id] ?? 0, nodeId: id }] : []; }) ?? [],
        environment: { background: 0xb9d5ea, fog: { color: 0xc9dcea, near: 260, far: 900 }, exposure: 1, lighting: "default" },
        // Cull whole commuters at endM in both previews so dithered legs never cover the cat.
        setCameraNearFade: (startM, endM) => crowd?.setCameraNearFade(startM, endM, true),
        setCameraFocus: (p, sign, opening, avatar) => crowd?.setCameraFocus(p?.x ?? null, p?.y, p?.z, sign, opening, avatar),
        update(dt, elapsed, camera) {
          for (const line of lines) line.update(elapsed);
          if (camera) { eye.setFromMatrixPosition(camera.matrixWorld); shops?.show(eye); crowd?.update(dt, elapsed, eye); }
        },
        dispose() {
          shops?.dispose(); sheet.dispose(); for (const line of lines) line.dispose();
          // Cloned LODs share meshes, palette maps and combined metal/roughness textures.
          const owned = new Set<{ dispose(): void }>();
          root.traverse(o => {
            const m = o as THREE.Mesh;
            if (!m.isMesh) return;
            owned.add(m.geometry);
            for (const material of Array.isArray(m.material) ? m.material : [m.material]) {
              const q = material as THREE.MeshPhysicalMaterial;
              for (const tex of [q.map, q.metalnessMap, q.roughnessMap, q.clearcoatMap, q.clearcoatRoughnessMap]) if (tex) owned.add(tex);
              owned.add(q);
            }
          });
          for (const resource of owned) resource.dispose();
          for (const e of extras) e.dispose(); env?.dispose(); shells.dispose();
        },
      };
    },
  };
}
export type StationKit = Awaited<ReturnType<typeof startStation>>;
