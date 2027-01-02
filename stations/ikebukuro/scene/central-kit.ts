import type * as Three from "three";
import { markAstraShell, type SceneContext } from "@gteki/scene-api";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { fetchGlb } from "../../../apps/web/src/explorer/fetchGlb.ts";
import { cutRegions, disposePortalCuts, type CutRegion, type PortalCutResources } from "../../../apps/web/src/explorer/portalCut.ts";
import { prepareRayTrees, raycastObject } from "../../../apps/web/src/explorer/meshBvh.ts";
import { lightboxFaces, pieceUrl, washMaterial } from "../../../apps/web/src/kit-sheet/pieces.ts";
import { mergeByMaterial, visibleParts } from "./kit.ts";
import columnsFile from "./columns.json";
import openingsFile from "./shop_openings.json";
import signage from "./signage.json";
import { buildTactile } from "./central-tactile.ts";
import placements from "./central-kit-placements.json";

const zones = Object.entries(placements.zones);
const columns = new Set(zones.flatMap(([, zone]) => zone.columns));
const signs = new Set(zones.flatMap(([, zone]) => Object.keys(zone.signs)));
const signSpecs = signage.signs.filter(sign => signs.has(sign.id));
const signFaces = signSpecs.flatMap(sign => {
  const westOnLeft = sign.facing.x < 0;
  return [{ blocks: [sign], westOnLeft, back: false },
    { blocks: sign.back, westOnLeft: !westOnLeft, back: true }];
});
const opening = openingsFile.openings.find(o => o.polygon_ids.includes(placements.portal))!;
const sourceColumn = columnsFile.columns.find(c => c.id === "col_035")!;
const roundColumn = columnsFile.columns.find(c => c.id === "col_244")!;
const names = ["column", "column-round", "cove", "lightbox", "shopfront"] as const;
const deg = Math.PI / 180;

/** A fitted lightbox can retain the centre and normal of its ceiling reservation when a
 * graph split changes the approach tangent. The c_mid values are the pre-split K2 mount
 * also reserved by central-look.ts. Keep the current sign's content and width limit. */
export function centralBandMount(sign: (typeof signSpecs)[number], entry: readonly number[]) {
  const [floor, ceiling, x = sign.position.x, y = sign.position.y, nx = sign.facing.x, ny = sign.facing.y] = entry;
  // Angle the bands slightly so their lateral arrows have a clear projection along the concourse.
  return { floor: floor!, ceiling: ceiling!, x, y, angle: Math.atan2(nx, -ny) + 12 * deg };
}

const LAMP_NAME = /(?<![a-z0-9])(led|strip|lamp|light|lit|diffuser|emit)/;
const ALLOY_NAME = /steel|rail|trim|alloy|metal|chrome|stainless|handrail|housing/;

/**
 * Give a non-emissive opaque finish its own diffuse lift (default lighting is dim). The lift is a stand-in for
 * light, so the Astra skin must not read it as a lamp: mark the finish as paint or alloy explicitly. Lamp-named
 * materials keep the skin's own guess.
 */
export function liftDiffuse(m: Three.MeshStandardMaterial): void {
  if (m.emissive.getHex() !== 0) return;
  m.emissive.copy(m.color);
  m.emissiveIntensity = .69;
  const name = m.name.toLowerCase();
  if (LAMP_NAME.test(name) && !/housing|fixture|frame|case/.test(name)) return;
  markAstraShell(m, { finish: m.metalness > .5 || ALLOY_NAME.test(name) ? "alloy" : "paint" });
}

async function install(
  ctx: SceneContext, root: Three.Group, roles: ReadonlyMap<string, Three.Mesh[]>, walkable: Three.Object3D[], env: Three.Texture,
) {
  const { THREE, quality } = ctx;
  const loader = new GLTFLoader();
  const at = (x: number, y: number, z: number) => new THREE.Vector3(...ctx.enuToRenderer({ x, y, z }));
  const up = new THREE.Vector3(0, 1, 0);
  const yaw = (angle: number) => new THREE.Quaternion().setFromAxisAngle(up, angle);
  const pose = (position: Three.Vector3, rotation = yaw(0), sx = 1, sy = 1, sz = 1) =>
    new THREE.Matrix4().compose(position, rotation, new THREE.Vector3(sx, sy, sz));
  const translate = (x: number, y: number, z: number) => new THREE.Matrix4().makeTranslation(x, y, z);
  const pieceSrc = (name: (typeof names)[number]) => {
    const url = pieceUrl(quality, name);
    return (import.meta as { env?: { PROD?: boolean } }).env?.PROD && url.endsWith(".glb") ? `${url}.gz` : url;
  };
  const [assets, faces] = await Promise.all([
    Promise.all(names.map(name => fetchGlb(loader, pieceSrc(name)))),
    lightboxFaces(THREE, signFaces),
  ]);
  const owned = new Set<{ dispose(): void }>([faces.material, faces.texture]);
  const floorWash = washMaterial(THREE, 0xffc78a, quality === "high" ? .76 : .24);
  const wallWash = washMaterial(THREE, 0xffcf91, .49);
  const ceilingWash = washMaterial(THREE, 0xffeed5, .25);
  for (const m of [floorWash, wallWash, ceilingWash]) {
    owned.add(m);
    owned.add(m.map!);
  }
  // The high-tier normal override would otherwise draw additive light and glass as opaque AO casters.
  const transparentDepth = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
  transparentDepth.allowOverride = false;
  owned.add(transparentDepth);

  const models = new Map(names.map((name, i) => [name, visibleParts(THREE, assets[i]!)]));
  // Station base lighting is baked onto surveyed surfaces. These new opaque parts carry their own diffuse lift.
  for (const parts of models.values()) for (const { material, geometry } of parts) {
    const m = material as Three.MeshStandardMaterial;
    owned.add(geometry);
    owned.add(m);
    for (const map of [m.map, m.aoMap, m.emissiveMap, m.normalMap, m.roughnessMap, m.metalnessMap]) {
      if (map) owned.add(map);
    }
    if (m.name === "gteki_central_plinth") {
      // The station hemisphere is deliberately dim because the surveyed surfaces carry a lightmap.
      // Light the new finish from the station's fixture environment and keep the GLB's baked AO.
      m.envMap = env;
      m.envMapIntensity = 4;
      continue;
    }
    m.roughness = Math.max(m.roughness, .56);
    m.envMapIntensity = 0;
    if (m.transparent) continue;
    if (m.map && m.name.startsWith("gteki_palette")) {
      // Lift the phone palette's non-emissive swatches without losing its baked lightmap swatches.
      m.onBeforeCompile = shader => {
        shader.fragmentShader = shader.fragmentShader.replace("#include <emissivemap_fragment>",
          "#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * 0.58;");
      };
    } else {
      liftDiffuse(m);
    }
  }

  const cuts: CutRegion[] = [];
  const resources: PortalCutResources = { geometries: [], materials: [], portalMeshes: new Map(), originals: new Map(), clippedMeshes: [], instances: [] };
  const cut = (matrix: Three.Matrix4, min: Three.Vector3, max: Three.Vector3, include: string[]) => {
    const bounds = new THREE.Box3(min.clone(), max.clone()).applyMatrix4(matrix);
    const inverse = matrix.clone().invert();
    const local = new THREE.Vector3();
    cuts.push({
      key: bounds, bounds, clip: null, accepts: () => true,
      rejectsMesh: mesh => !include.includes(mesh.name),
      planes: (["x", "y", "z"] as const).flatMap(axis => [
        p => local.copy(p).applyMatrix4(inverse)[axis] - min[axis],
        p => max[axis] - local.copy(p).applyMatrix4(inverse)[axis],
      ]),
    });
  };

  root.updateMatrixWorld(true);
  const groundRay = new THREE.Raycaster();
  // Thousands of tactile corners probe the walk tiles: test them through the explorer's triangle trees,
  // which return three's own hits (#2165).
  prepareRayTrees(walkable);
  const groundHits: Three.Intersection[] = [];
  const ground = (x: number, y: number, z: number) => {
    groundRay.set(at(x, y, z + .52), new THREE.Vector3(0, -1, 0));
    groundRay.far = 1.03;
    groundHits.length = 0;
    for (const mesh of walkable) if (mesh.layers.test(groundRay.layers)) raycastObject(mesh, groundRay, groundHits);
    return groundHits.sort((a, b) => a.distance - b.distance)[0]?.point.y ?? z;
  };
  const kit = new THREE.Group();
  kit.name = "ikebukuro-central-kit";
  const exitPositions = ["x13f", "x36f"].map(id => {
    const { x, y, z } = ctx.bundle.nodes.find(node => node.id === id)!.position;
    return at(x, y, z ?? 0);
  });
  const tactile = buildTactile(THREE, (x, y, z) => at(x, y, ground(x, y, z) + .009));
  owned.add(tactile.material);
  owned.add(tactile.exit35Material);
  owned.add(tactile.map);
  const groupStats: Record<string, { triangles: number; draws: number }> = {};
  for (const [key, zone] of zones) {
    const parts: ReturnType<typeof visibleParts> = [];
    const place = (name: typeof names[number], matrix: Three.Matrix4) => {
      for (const p of models.get(name)!) parts.push({ ...p, matrix: matrix.clone().multiply(p.matrix) });
    };
    const add = (mesh: Three.Mesh<Three.BufferGeometry, Three.Material>, matrix: Three.Matrix4) => {
      parts.push({ geometry: mesh.geometry, material: mesh.material, matrix });
      owned.add(mesh.geometry);
    };
    for (const id of zone.columns) {
      const c = columnsFile.columns.find(c => c.id === id)!;
      const round = c.shape === "round";
      const source = round ? roundColumn : sourceColumn;
      place(round ? "column-round" : "column", pose(at(c.centre[0]!, c.centre[1]!, c.base_z), yaw(c.rotation_deg * deg),
        (c.width + .04) / (source.width + .04), c.height / source.height,
        (c.depth + .04) / (source.depth + .04)));
    }
    const beam = -20 * deg;
    for (const [i, j, top] of zone.fixtures as [number, number, number][]) {
      const point = at(i * 2.4 * Math.cos(beam) - j * 3 * Math.sin(beam),
        i * 2.4 * Math.sin(beam) + j * 3 * Math.cos(beam), top);
      const mount = pose(point, yaw(beam));
      place("cove", mount.clone().multiply(translate(0, -sourceColumn.height, 0)));
      cut(mount, new THREE.Vector3(-.72, -.09, -.273), new THREE.Vector3(.72, .035, .273), ["ceiling", "light_fixtures"]);
      const wash = new THREE.PlaneGeometry(3.25, 1.6).rotateX(Math.PI / 2).translate(0, -.007, 0);
      add(new THREE.Mesh(wash, ceilingWash), mount);
    }
    for (const [id, entry] of Object.entries(zone.signs)) {
      const index = signSpecs.findIndex(s => s.id === id);
      const sign = signSpecs[index]!;
      const { floor, ceiling, x, y, angle } = centralBandMount(sign, entry);
      const signHeight = (ceiling - floor - 1.90) / (sourceColumn.height - 1.91);
      const base = at(x, y, floor + 1.90 - 1.91 * signHeight);
      const matrix = pose(base, yaw(angle), sign.maxWidthM / 1.92, signHeight);
      place("lightbox", matrix);
      for (const row of [2 * index, 2 * index + 1]) {
        const face = faces.face(row);
        const vertices = face.geometry.getAttribute("position");
        const right = new THREE.Vector3().fromBufferAttribute(vertices, 1)
          .sub(new THREE.Vector3().fromBufferAttribute(vertices, 0)).transformDirection(matrix);
        const { westOnLeft, back } = signFaces[row]!;
        for (const [i, exit] of exitPositions.entries()) {
          const direction = (i === 0) === westOnLeft ? -1 : 1;
          if (exit.clone().sub(base).dot(right) * direction <= 0) {
            throw new Error(`Central band ${id} ${back ? "back" : "front"} points away from the ${i === 0 ? "West" : "East"} Exit`);
          }
        }
        add(face, matrix);
      }
    }
    add(new THREE.Mesh(tactile.zones.get(key)!, tactile.material), new THREE.Matrix4());
    if (key === "central") {
      const [x, y] = opening.centre as [number, number, number];
      const angle = opening.normal_deg * deg;
      const mount = pose(at(x, y, opening.base_z), yaw(angle + Math.PI / 2));
      place("shopfront", mount.clone().scale(new THREE.Vector3(opening.width / 2.134, .923, 1)));
      cut(mount, new THREE.Vector3(-opening.width / 2 - .012, -.01, -.045),
        new THREE.Vector3(opening.width / 2 + .012, opening.height + .012, .045), ["doors"]);
      const finish = new THREE.MeshBasicMaterial({ color: 0x837f75 });
      owned.add(finish);
      for (const id of [...placements.portalWindows, ...placements.closedOpenings]) {
        const bay = openingsFile.openings.find(o => o.polygon_ids.includes(id))!;
        const [bx, by] = bay.centre as [number, number, number];
        const bayMount = pose(at(bx, by, bay.base_z), yaw(bay.normal_deg * deg + Math.PI / 2));
        const halfWidth = bay.width / 2 + .012;
        cut(bayMount, new THREE.Vector3(-halfWidth, -.01, -.055),
          new THREE.Vector3(halfWidth, bay.height + .012, .055), [bay.type === "Door" ? "doors" : "windows"]);
        if (placements.closedOpenings.includes(id)) {
          const infill = new THREE.PlaneGeometry(bay.width + .024, bay.height + .024)
            .translate(0, bay.height / 2, .028);
          add(new THREE.Mesh(infill, finish), bayMount);
        } else {
          // Meet the recessed display soffit at the top of each surveyed window.
          const header = new THREE.PlaneGeometry(bay.width + .024, .14)
            .translate(0, bay.height - .058, .028);
          add(new THREE.Mesh(header, finish), bayMount);
        }
      }
      const spill = new THREE.PlaneGeometry(quality === "high" ? 9.2 : 7.2, 6.8, 12, 12)
        .rotateX(-Math.PI / 2).translate(0, 0, 3.38);
      const points = spill.attributes.position!;
      const origin = at(x, y, opening.base_z);
      for (let i = 0; i < points.count; i++) {
        const point = new THREE.Vector3().fromBufferAttribute(points, i).applyMatrix4(mount);
        points.setY(i, ground(x + point.x - origin.x, y - point.z + origin.z, opening.base_z) - origin.y + .012);
      }
      add(new THREE.Mesh(spill, floorWash), mount);
      if (quality === "high") {
        const shopWash = washMaterial(THREE, 0xffcf91, .38, true);
        owned.add(shopWash);
        owned.add(shopWash.map!);
        for (const side of [-1, 1]) {
          const wash = new THREE.PlaneGeometry(3.65, 2.57).translate(side * 3.83, 1.285, .068);
          add(new THREE.Mesh(wash, shopWash), mount);
        }
      }
    }
    if (key === "east") {
      add(new THREE.Mesh(tactile.zones.get("exit35")!, tactile.exit35Material), new THREE.Matrix4());
      const { x, y, z, normalDeg } = placements.eastWall;
      const mount = pose(at(x, y, z), yaw((normalDeg + 90) * deg));
      const wash = new THREE.PlaneGeometry(7.2, 2.45).translate(0, 0, .012);
      add(new THREE.Mesh(wash, wallWash), mount);
    }

    const group = new THREE.Group();
    group.name = `central-kit:${key}`;
    const batches = mergeByMaterial(THREE, parts);
    let triangles = 0;
    for (const { geometry, material } of batches) {
      owned.add(geometry);
      triangles += geometry.index!.count / 3;
      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = material.name || group.name;
      if (material.transparent) mesh.userData.gteki_gtao_twin = transparentDepth;
      group.add(mesh);
    }
    groupStats[key] = { triangles, draws: batches.length };
    kit.add(group);
  }

  // Cut render meshes only. The walker and camera keep the original surveyed collision tiles.
  cutRegions(["ceiling", "light_fixtures", "doors", "windows"].flatMap(role => roles.get(role) ?? []),
    cuts, resources, new Set(), false);
  kit.userData.zones = groupStats;
  root.add(kit);
  return () => {
    root.remove(kit);
    disposePortalCuts(resources);
    for (const resource of owned) resource.dispose();
  };
}

export default { columns, signs, install };
