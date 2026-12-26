// Astra parity (2026-12-14 JST, #2204): the Shinjuku walk below the B1 hall in the Yamanote rally's look.
// Concourses B2–B5 take the B1 treatment per hall (timber soffit with cased luminaires on each hall's
// own axis, ivory cladding on a dark skirt, honed floor with sheen only: AD #2204 round 2, a floor mirror's
// luminaire streaks read as chalk lines here, as in the Ikebukuro halls).
// Stair and escalator shafts take the rally stair finishes (slate soffit, ivory walls, alloy nosings and
// rails). The Oedo platform takes the rally Metro language (metro.ts metro(): cream walls with
// line-colour bands, grey ceiling with lit cross strips, alloy-and-glass platform doors) in the real
// Oedo magenta. Station fittings shared by every level (treads, rails, gates, tactile) take the rally's
// indoor finish. Look only: walk, collision, routes, signs and the B6/B7 identity boards are untouched.
import * as THREE from "three";
import { makeE27DoorFinish } from "./e27DoorFinish.ts";
import { dressE27Piers } from "./e27Piers.ts";
import { dressE27Lining } from "./e27TrackLining.ts";
import { dressE27Terrazzo } from "./e27Terrazzo.ts";
import {
  axisField, ceilingIndex, claddingTwin, drawnBox, levelMeshes, luminaireGrid, luminaires,
  markPiers, rallyFinish, soffitMaterial, stripsUnder, HOUSING_LENGTH, type RallyFinish,
} from "./astraKit.ts";

/** Ceilings this far above a concourse floor belong to its halls (metres). */
const CEILING_BAND: [number, number] = [2.2, 7];
/** The real Oedo line colour (stations/shinjuku/scene/palette.ts OEDO_MAGENTA). */
const OEDO = 0xb0186f;

/** Rally finish per Shinjuku fitting material (build.ts `mat.*`, exit-look.ts GLB names). */
const FITTINGS: Record<string, [RallyFinish, number]> = {
  "mat.stair": ["paint", 0xa5a298],
  "mat.riser": ["paint", 0x9b998e],
  "mat.nosing": ["alloy", 0x202c33],
  "mat.steel": ["alloy", 0xc0c8c8],
  "mat.darkSteel": ["alloy", 0x343c3b],
  "mat.escTruss": ["alloy", 0x425159],
  "mat.escStep": ["alloy", 0x8d9597],
  "mat.rubber": ["paint", 0x16191b],
  "mat.glass": ["glass", 0x91abb8],
  "mat.tactile": ["paint", 0xfff1c8],
  "mat.gateBody": ["alloy", 0xb6bfc5],
  "mat.gateTop": ["alloy", 0x29373d],
  "mat.gateIc": ["lit", 0x58e3ff],
  "mat.gateOk": ["lit", 0x54ac5d],
  "mat.flap": ["paint", 0x147e72],
  "mat.lightHousing": ["alloy", 0x3a4248],
  "mat.wallRoom": ["paint", 0xd9d4c6],
  "mat.psd": ["alloy", 0xced8d7],
  "mat.psdLeaf": ["glass", 0x8bacb8],
  "mat.accent": ["paint", OEDO],
  "mat.trackBed": ["paint", 0x1e2931],
  "mat.rail": ["alloy", 0x8d8f92],
  "mat.tunnel": ["paint", 0x2a3034],
  // Escalator shaft kit (exit-look.ts loadShaftLook).
  "gteki_escalator_glass": ["glass", 0x91abb8],
  "gteki_escalator_rubber": ["paint", 0x16191b],
  "gteki_escalator_frame": ["alloy", 0x425159],
  "gteki_escalator_skirt": ["alloy", 0x9ba4a6],
  "gteki_escalator_newel": ["alloy", 0x3a4143],
  "gteki_escalator_cool_led": ["lit", 0xfff3de],
  "gteki_escalator_warm_led": ["lit", 0xffe9c4],
  // Platform doors (exit-look.ts loadArrivalDoors): rally Metro screens, alloy body, glass, dark rail,
  // the line-colour accent kept in the Oedo magenta.
  "gteki_platform_plinth": ["alloy", 0x49565a],
};

function fittingFor(material: THREE.Material): [RallyFinish, number] | null {
  const name = material.name;
  if (FITTINGS[name]) return FITTINGS[name]!;
  const door = /^gteki_platform_(fixed|leaf)_(\w+)$/.exec(name)?.[2];
  if (door === "glass") return ["glass", 0x8bacb8];
  if (door === "accent") return ["paint", 0xb21b50];
  if (door === "frame") return ["alloy", 0xaeb5b0];
  if (door === "enamel") return ["paint", 0xf4f1e8];
  return null;
}

/**
 * Dress Shinjuku below B1 in the rally's look (fittings: dressShinjukuFittings). Returns a disposer that restores
 * every swapped material and fixture and removes what it added.
 */
export function dressShinjukuLower(root: THREE.Object3D): () => void {
  const added: THREE.Object3D[] = [];
  const swapped: Array<[THREE.Mesh, THREE.Material | THREE.Material[]]> = [];
  const owned: Array<{ dispose(): void }> = [];
  const swap = (mesh: THREE.Mesh, material: THREE.Material) => { swapped.push([mesh, mesh.material]); mesh.material = material; };
  const strips = root.getObjectByName("linear-light:underground") as THREE.InstancedMesh | undefined;
  const hidden: Array<[number, THREE.Matrix4]> = [];
  const zero = new THREE.Matrix4().makeScale(0, 0, 0);
  const stats: Record<string, unknown> = {};
  // Shafts: the escalator shell and the shaft walls keep the ivory cladding on the concourse skirt.
  const shaftWalls = new Map<THREE.Material, THREE.MeshStandardMaterial>();
  const shaftWall = (material: THREE.MeshStandardMaterial) => {
    let twin = shaftWalls.get(material);
    if (!twin) {
      twin = claddingTwin(material, { floorY: "uv", tint: 0xd9d4c6, skirt: 0.3, detail: true, cacheKey: "astra-shaft-wall" }, "astra-shaft-wall");
      shaftWalls.set(material, twin);
      owned.push(twin);
    }
    return twin;
  };

  for (const level of root.children) {
    const label = /^level-(B[2-9])$/.exec(level.name)?.[1];
    if (!label) continue;
    const platform = label === "B6";
    const { floors, ceilings, walls: levelWalls } = levelMeshes(level);
    // The platform group's shafts run up to the concourses; the platform's bands stop at its own walls.
    const walls = levelWalls.filter((mesh) => mesh.name !== "platform-shaft-walls");
    if (!floors.length) continue;
    const box = drawnBox(floors);
    const floorY = box.min.y;
    const ceilingAt = ceilingIndex(ceilings, floorY + CEILING_BAND[0], floorY + CEILING_BAND[1]);
    const under = strips ? stripsUnder(strips, ceilingAt) : [];
    const field = axisField(under, box);
    let fixtures = 0;
    if (strips) for (const s of under) {
      const m = new THREE.Matrix4();
      strips.getMatrixAt(s.index, m);
      hidden.push([s.index, m]);
      strips.setMatrixAt(s.index, zero);
    }
    if (field && !platform) {
      // Cased luminaires on each hall's rows; a fixture belongs wholly to its hall's cells.
      const spots = field.families.flatMap((fam, f) => luminaireGrid(box, fam.axis, ceilingAt, (x, z) =>
        [-0.5, 0, 0.5].every((t) => field.family(x + fam.axis.x * t * HOUSING_LENGTH, z + fam.axis.y * t * HOUSING_LENGTH) === f),
      fam.rowOffset));
      if (spots.length) {
        const mesh = luminaires(spots, `astra-${label}`);
        level.attach(mesh);
        added.push(mesh);
        fixtures = spots.length;
      }
    }
    if (field) owned.push(field.texture);
    const soffit = soffitMaterial(field?.families[0]?.axis ?? new THREE.Vector2(1, 0), field?.families[0]?.rowOffset ?? 0, `astra-${label}-soffit`,
      { ...(field ? { field } : {}), metro: platform });
    owned.push(soffit);
    for (const mesh of ceilings) swap(mesh, soffit);

    // Concourses: the B1 ivory on a dark skirt, columns as rally piers. Platform: the rally Metro's cream
    // with line-colour bands.
    const piers = platform ? null : markPiers(walls);
    if (piers) owned.push({ dispose: piers.unmark });
    const twins = new Map<THREE.Material, THREE.MeshStandardMaterial>();
    for (const mesh of walls) {
      const material = mesh.material as THREE.MeshStandardMaterial;
      let twin = twins.get(material);
      if (!twin) {
        twin = platform
          ? claddingTwin(material, { floorY: "uv", tint: 0xcad3d1, skirt: null, bands: [[0.115, 0.325, OEDO], [2.255, 2.465, OEDO]], detail: true, cacheKey: "astra-platform-wall" }, `astra-${label}-wall`)
          : claddingTwin(material, { floorY: "uv", tint: 0xd9d4c6, skirt: 0.3, pierAccent: OEDO, detail: true, cacheKey: "astra-concourse-wall" }, `astra-${label}-wall`);
        twins.set(material, twin);
        owned.push(twin);
      }
      swap(mesh, twin);
    }
    for (const mesh of levelWalls) if (!walls.includes(mesh)) swap(mesh, shaftWall(mesh.material as THREE.MeshStandardMaterial));
    const blue = platform ? dressE27Piers(walls, floorY) : null;
    if (blue) owned.push(blue);
    if (platform) {
      const floor = dressE27Terrazzo(floors, floorY);
      if (floor) owned.push({ dispose: floor });
      const lining = dressE27Lining(level, floorY);
      if (lining) owned.push({ dispose: lining });
    }
    stats[label] = { floorY: +floorY.toFixed(2), strips: under.length, families: field?.families.length ?? 0, fixtures, piers: blue?.piers ?? piers?.piers ?? 0, ...(blue ? { enamelEnds: blue.ends } : {}) };
  }
  if (strips && hidden.length) strips.instanceMatrix.needsUpdate = true;

  // Shafts: the escalator shell keeps the slate soffit.
  const shaftSoffit = soffitMaterial(new THREE.Vector2(1, 0), 0, "astra-shaft-soffit");
  owned.push(shaftSoffit);
  for (const object of root.children) {
    if (!(object instanceof THREE.Mesh) || object.userData.astraSkin === false) continue;
    const name = [object.material].flat()[0]?.name ?? "";
    if (name === "mat.ceiling") swap(object, shaftSoffit);
    else if (name === "mat.wall") swap(object, shaftWall(object.material as THREE.MeshStandardMaterial));
  }

  stats.hiddenStrips = hidden.length;
  root.userData.astraLower = stats;

  return () => {
    for (const o of added) {
      o.removeFromParent();
      if (o instanceof THREE.Mesh) { o.geometry.dispose(); [o.material].flat().forEach((x) => x.dispose()); }
    }
    for (const [mesh, material] of swapped.reverse()) mesh.material = material;
    for (const resource of owned) resource.dispose();
    if (strips) {
      for (const [i, matrix] of hidden) strips.setMatrixAt(i, matrix);
      strips.instanceMatrix.needsUpdate = true;
    }
    delete root.userData.astraLower;
  };
}

/**
 * Fittings everywhere below the street (B1 included): treads, nosings, rails, gates, tactile, platform doors,
 * escalator kits. Runs on every dresser pass, since escalator kits and approach lanes join the scene after
 * load; meshes already converted hold ShaderMaterials and are skipped. Returns null when nothing changed.
 */
export function dressShinjukuFittings(root: THREE.Object3D): (() => void) | null {
  const swapped: Array<[THREE.Mesh, THREE.Material | THREE.Material[]]> = [];
  const owned: THREE.ShaderMaterial[] = [];
  const doorFinish = makeE27DoorFinish(owned);
  const finishes = new Map<THREE.Material, THREE.ShaderMaterial>();
  let fittings = 0;
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh) || object instanceof THREE.SkinnedMesh || object.userData.astraSkin === false) return;
    const original = object.material;
    let changed = false;
    const next = ([original].flat() as THREE.Material[]).map((m) => {
      // A hidden material marks a query-only mesh (the nosing copy under the walk proxies): its twin would draw it.
      if (m instanceof THREE.ShaderMaterial || !m.visible) return m;
      const door = doorFinish(object, m);
      if (door) { changed = true; return door; }
      if (!finishes.has(m)) {
        // Decorative vending machines and kiosks (scene-api wallProps): unlit vertex colours take the rally paint.
        const source = m as THREE.MeshStandardMaterial;
        // Escalator kit (kit/load.ts): one palette atlas for the whole unit, its LEDs in the emissive map. The
        // global skin would read the atlas's emissive as a lamp and paint the unit flat white, so take it here.
        const palette = /^gteki_palette(_blend)?$/.exec(m.name) && source.isMeshStandardMaterial ? /_blend$/.test(m.name) ? "glass" : "paint" : null;
        const fit: [RallyFinish, number] | null = object.name.startsWith("wall-props:") && m instanceof THREE.MeshBasicMaterial ? ["paint", 0xffffff]
          : palette ? [palette, source.color.getHex()] : fittingFor(m);
        if (!fit) return m;
        // Escalator balustrades read clear and their LED strips glow (the rally's lit strips sit well above the finish).
        const led = /_led$/.test(m.name), clear = fit[0] === "glass" && /escalator|_blend$|^mat\.glass$/.test(m.name);
        const twin = rallyFinish(fit[0], fit[1], { map: palette || m.name === "mat.tactile" || m.name === "mat.escStep" ? source.map : null,
          emissive: palette && source.emissiveMap ? { map: source.emissiveMap, color: source.emissive.clone().multiplyScalar(source.emissiveIntensity) } : null,
          vertexColors: source.vertexColors, name: `astra-${fit[0]}:${m.name}`, side: source.side, clear,
          stainless: /^mat\.(steel|darkSteel|gateBody|gateTop)$/.test(m.name),
          ...(led ? { gain: 3.6 } : palette && source.emissiveMap ? { gain: 3.2 } : {}),
          ...(m.name === "mat.riser" ? { tread: "riser" as const } : m.name === "mat.nosing" ? { tread: "nosing" as const } : {}) });
        finishes.set(m, twin);
        owned.push(twin);
      }
      changed = true;
      return finishes.get(m)!;
    });
    if (!changed) return;
    swapped.push([object, original]);
    object.material = Array.isArray(original) ? next : next[0]!;
    fittings++;
  });
  if (!fittings) return null;
  root.userData.astraFittings = (root.userData.astraFittings ?? 0) + fittings;
  return () => {
    for (const [mesh, material] of swapped.reverse()) mesh.material = material;
    for (const material of owned) material.dispose();
    root.userData.astraFittings -= fittings;
  };
}
