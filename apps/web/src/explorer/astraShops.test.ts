import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { FASCIA_BAND_M, SHOP_BACK_OFFSET_M, SIGN_OFFSET_M, shopPlacements, type Opening, type Shop } from "../../../../stations/ikebukuro/scene/kit_shops.ts";
import { dressShops, VITRINE, type ShopData } from "./astraShops.ts";

const DEG = Math.PI / 180;
const toRenderer = (x: number, y: number, z: number) => new THREE.Vector3(x, z, -y);

const opening = (id: string, type: Opening["type"], x: number, y: number, width: number, height: number, normal = 90): Opening => ({
  type, opening_id: id, polygon_ids: [id], base_z: -7.8, height, width, centre: [x, y, -7.8], normal_deg: normal, nearest_edge: null, edge_distance_m: 5,
});
const shop = (id: string, kind: Shop["kind"], front: Shop["front"], display: string, accent: string, extra: Partial<Shop> = {}): Shop => ({
  id, kind, openings: [id], front, sign: { ja: "店", en: "SHOP" }, accent, display, ...extra,
});

const data: ShopData = {
  pieces: {
    door: { use: "shopfront_door", bay_m: 2, height_m: 2.8, glass_top_m: 2.2 },
    glazing: { use: "shopfront_glazing", bay_m: 2.4, height_m: 2.8, glass_top_m: 2.2 },
  },
  openings: [
    opening("a", "Door", 0, 0, 2, 2.2),
    opening("b", "Window", 6, 0, 4.8, 2.3),
    opening("c", "Door", 12, 0, 2, 2.2),
    opening("d", "Window", 20, 4, 2.4, 1.98, 180),
  ],
  shops: [
    shop("a", "placeholder", "open", "bakery", "#8c4620", { openingWindow: true, accentFascia: true }),
    shop("b", "placeholder", "glazing", "books", "#47647c"),
    shop("c", "real", "door_glazing", "department", "#2e4a6d"),
    shop("d", "placeholder", "glazing", "deli", "#543861", { openingStall: 0 }),
  ],
};

/** The scene the two shop builders leave: a kit group publishing its bays, and a strip mesh in a gated group. */
function scene() {
  const root = new THREE.Group();
  const group = new THREE.Group();
  group.name = "ikebukuro_kit_shops";
  const bays = shopPlacements(data.shops, data.openings, data.pieces);
  group.userData = {
    gteki_role: "kit_shop",
    shopBays: [...bays, { ...bays[0]!, x: 40 }].map((p) => {
      const spec = data.pieces[p.piece]!, hw = spec.bay_m * p.sx / 2;
      return {
        box: new THREE.Box3(new THREE.Vector3(-hw, 0, 0), new THREE.Vector3(hw, (spec.glass_top_m + FASCIA_BAND_M) * p.sy, SIGN_OFFSET_M - SHOP_BACK_OFFSET_M)),
        matrixWorld: new THREE.Matrix4().makeRotationY(p.yawDeg * DEG).setPosition(toRenderer(p.x, p.y, p.z)),
      };
    }),
  };
  const interiors = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial());
  interiors.name = "kit_shop_interiors";
  group.add(interiors);
  root.add(group);

  // A strip of one 3 m counter whose fascia plane stands at z = 0.184 in the strip frame.
  const stripMatrix = new THREE.Matrix4().makeRotationY(30 * DEG).setPosition(50, -7.8, -10);
  const local = [[0.012, 1.745], [2.988, 1.745], [2.988, 2.175], [0.012, 2.175]].map(([x, y]) => new THREE.Vector3(x, y, 0.184));
  local.push(new THREE.Vector3(1, 0.5, 0.6), new THREE.Vector3(1.5, 1.6, 0.3));
  const geometry = new THREE.BufferGeometry().setFromPoints(local.map((v) => v.applyMatrix4(stripMatrix)));
  const strip = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
  strip.name = "kit_shop_strip";
  strip.userData = { gteki_role: "kit_shop", shopBays: [{ box: new THREE.Box3(new THREE.Vector3(0.012, 0, -0.02), new THREE.Vector3(2.988, 2.2, 0.87)), matrixWorld: stripMatrix }] };
  const gated = new THREE.Group();
  gated.visible = false;
  gated.add(strip);
  root.add(gated);

  const wall = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  wall.name = "level-B1-wall";
  root.add(wall);
  return { root, group, interiors, strip, gated, wall };
}

const added = (o: THREE.Object3D) => o.children.filter((c): c is THREE.InstancedMesh => c instanceof THREE.InstancedMesh);

describe("dressShops", () => {
  it("keeps separate shopfronts when a PLATEAU room reuses its opening id", () => {
    const { root, group } = scene();
    const shared = data.openings.map(o => ({ ...o, opening_id: "room1_Door" }));
    const shops = data.shops.map(s => s.id === "d" ? { ...s, shutter: { plate: "04", wall: "#d9d4c6" } } : s);
    dressShops(root, { ...data, openings: shared, shops });
    expect(root.userData.astraShops).toMatchObject({ rows: 3, signs: 3, counters: 3, reveals: 2 });
    const m = new THREE.Matrix4();
    for (const mesh of added(group)) for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, m);
      // No dressing over the shutter at x=20, nor floating between the three shops.
      const x = m.elements[12];
      expect(Math.abs(x) <= 1.1 || Math.abs(x - 6) <= 2.5 || Math.abs(x - 12) <= 1.1).toBe(true);
    }
  });

  it("does not span a shop cut away for a department store with a floating case or sign", () => {
    const { root, group } = scene();
    group.userData.cutShopBays = new Set([group.userData.shopBays[2]]);
    dressShops(root, data);
    expect(root.userData.astraShops).toMatchObject({ rows: 3, signs: 3, counters: 1, reveals: 0 });
  });

  it("dresses every matched shop row and strip fascia, and leaves other meshes alone", () => {
    const { root, group, interiors, gated, wall } = scene();
    const wallMaterial = wall.material;
    const restore = dressShops(root, data);
    expect(restore).toBeTypeOf("function");
    // Four rows with signs; counters on the placeholder bays only (a: 1, b: 2), not the real shop or the stall.
    // A vitrine on every counter; inset reveals on the glazed bays (b's two), not the stall's (d) nor doors (a, c).
    expect(root.userData.astraShops).toMatchObject({ rows: 4, signs: 4, counters: 3, vitrines: 3, reveals: 2, noren: 1, strips: 1, fascias: 1 });
    // One instanced draw per shape and finish: at most six for the row group (box and rod paint, alloy, lit, glass,
    // pools), two for the strip batch.
    expect(added(group).length).toBeGreaterThan(0);
    expect(added(group).length).toBeLessThanOrEqual(6);
    expect(added(group).map((m) => m.name)).toEqual(expect.arrayContaining(["astra-shops:pane:glass", "astra-shops:glow:lit"]));
    expect(added(gated).map((m) => m.name).sort()).toEqual(["astra-shop-strips:box:lit", "astra-shop-strips:box:paint"]);
    expect(interiors.material).toBeInstanceOf(THREE.MeshBasicMaterial);
    expect(wall.material).toBe(wallMaterial);
    expect(wall.children).toHaveLength(0);
  });

  it("keeps every added part within 0.4 m of its shopfront, and hangs the bakery's curtain off the poster's far side", () => {
    const { root, group } = scene();
    dressShops(root, data);
    const bays = group.userData.shopBays as Array<{ matrixWorld: THREE.Matrix4 }>;
    const m = new THREE.Matrix4(), corner = new THREE.Vector3(), local = new THREE.Vector3();
    const accent = new THREE.Color("#8c4620"), colour = new THREE.Color();
    const inverse = bays.map((b) => b.matrixWorld.clone().invert());
    let deepest = 0, curtains = 0;
    for (const mesh of added(group)) {
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, m);
        const centre = new THREE.Vector3().setFromMatrixPosition(m);
        // The bay this part stands at: nearest bay origin in plan.
        const near = inverse.map((inv, k) => [centre.clone().applyMatrix4(inv), k] as const)
          .sort((a, b) => Math.hypot(a[0].x, a[0].z) - Math.hypot(b[0].x, b[0].z))[0]!;
        for (const sx of [-0.5, 0.5]) for (const sy of [-0.5, 0.5]) for (const sz of [-0.5, 0.5]) {
          local.copy(corner.set(sx, sy, sz).applyMatrix4(m)).applyMatrix4(inverse[near[1]]!);
          deepest = Math.max(deepest, local.z);
        }
        mesh.getColorAt(i, colour);
        // Instance colours are stored as float32.
        if (mesh.name.endsWith("box:paint") && Math.abs(colour.r - accent.r) + Math.abs(colour.g - accent.g) + Math.abs(colour.b - accent.b) < 1e-4) {
          curtains++;
          // The kit pins shop a's window poster at x = -0.68 on its first bay; the counter takes the other half.
          expect(near[0].x).toBeLessThan(0);
        }
      }
    }
    expect(deepest).toBeGreaterThan(0.3);
    expect(deepest).toBeLessThanOrEqual(0.4);
    expect(curtains).toBe(3);
  });

  it("builds each vitrine in depth: panes at the front, goods on two lines behind them, reveals behind the counter", () => {
    const { root, group } = scene();
    dressShops(root, data);
    const bays = group.userData.shopBays as Array<{ matrixWorld: THREE.Matrix4 }>;
    const inverse = bays.map((b) => b.matrixWorld.clone().invert());
    const m = new THREE.Matrix4();
    /** Each instance's centre and size in its nearest bay's frame. */
    const local = (mesh: THREE.InstancedMesh) => Array.from({ length: mesh.count }, (_, i) => {
      mesh.getMatrixAt(i, m);
      const c = new THREE.Vector3().setFromMatrixPosition(m);
      const inv = inverse.map((x) => x).sort((a, b) => Math.hypot(c.clone().applyMatrix4(a).x, c.clone().applyMatrix4(a).z) - Math.hypot(c.clone().applyMatrix4(b).x, c.clone().applyMatrix4(b).z))[0]!;
      return { c: c.applyMatrix4(inv), s: new THREE.Vector3().setFromMatrixScale(m) };
    });
    const byName = (suffix: string) => local(added(group).find((x) => x.name.endsWith(suffix))!);
    const panes = byName("pane:glass");
    expect(panes.length).toBeGreaterThanOrEqual(3 * 4);
    expect(Math.max(...panes.map((p) => p.c.z + p.s.z / 2))).toBeLessThanOrEqual(VITRINE.front + 1e-6);
    // Goods inside the case stand on two depth lines at least 10 cm apart (deck in front, shelf behind and higher).
    const H = 0.86, inside = [...byName("rod:paint"), ...byName("box:paint")].filter((p) => p.c.y > H + 0.008 && p.c.y < H + VITRINE.height - 0.03 && p.s.x < 0.25);
    const deck = inside.filter((p) => p.c.z > 0.25), shelf = inside.filter((p) => p.c.z < 0.2 && p.c.y > H + VITRINE.shelf);
    expect(deck.length).toBeGreaterThan(10);
    expect(shelf.length).toBeGreaterThan(10);
    // Pools and contact shades lie flat on the deck and shelf, inside the case.
    const pools = byName("glow:lit");
    expect(pools.length).toBe(3 * 4);
    expect(pools.every((p) => p.c.z > VITRINE.back && p.c.z < VITRINE.front)).toBe(true);
    // The reveals sit between the kit glass (z ≤ 0.05) and the counter's back (z 0.104).
    const reveals = byName("box:alloy").filter((p) => p.c.z + p.s.z / 2 <= 0.1 && p.c.y < 2.4);
    expect(reveals.length).toBeGreaterThanOrEqual(2 * 5);
    expect(reveals.every((p) => p.c.z - p.s.z / 2 >= 0.05)).toBe(true);
  });

  it("is idempotent across passes and its restore puts the scene back", () => {
    const { root, group, strip, gated } = scene();
    const before = [...group.children], beforeGated = [...gated.children];
    const materials = [...group.children, strip].map((o) => (o as THREE.Mesh).material);
    const restore = dressShops(root, data)!;
    const dressed = [...group.children];
    expect(dressShops(root, data)).toBeNull();
    expect(group.children).toEqual(dressed);
    restore();
    expect(group.children).toEqual(before);
    expect(gated.children).toEqual(beforeGated);
    expect([...group.children, strip].map((o) => (o as THREE.Mesh).material)).toEqual(materials);
    expect(group.userData.astraShops).toBeUndefined();
    expect(strip.userData.astraShops).toBeUndefined();
    expect(root.userData.astraShops).toBeUndefined();
    // Restored, the next pass dresses again.
    expect(dressShops(root, data)).toBeTypeOf("function");
  });

  it("does nothing without shop records or published bays", () => {
    const { root, group } = scene();
    expect(dressShops(root, undefined)).toBeNull();
    delete group.userData.shopBays;
    root.remove(root.children[1]!);
    expect(dressShops(root, data)).toBeNull();
  });
});
