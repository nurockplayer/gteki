// Astra parity slice (2026-12-13 JST, #2204): the Shinjuku B1 hall in the Yamanote rally's finish.
// Look only: the rally's warm timber soffit with dark battens, rows of long cased luminaires on a
// regular grid along the hall, and a mirror-sheen floor (apps/web/src/yamanote/concourse.ts canopy(),
// stations/shared/yamanote/kit.ts pavement()). Walk, collision, routes and POIs are untouched.
// `?floor=sheen` leaves out the floor reflection (AD rule "soft sheen, never mirror" is still open);
// phones (quality low) never get it, like the rally. The shared pieces live in astraKit.ts.
import * as THREE from "three";
import { Reflector } from "three/examples/jsm/objects/Reflector.js";
import { ceilingIndex, claddingTwin, drawnBox, eyeLevelMirror, levelMeshes, luminaireGrid, luminaires, markPiers, mirrorFloor, soffitMaterial, FIXTURE_PITCH, HOUSING_LENGTH, ROW_PITCH } from "./astraKit.ts";
import { bindHallLights } from "./astraSkin.ts";

/** Ceilings this far above the B1 floor belong to the hall (metres). */
const CEILING_BAND: [number, number] = [2.4, 4.6];

/** A plan rectangle in world x,z: centre, unit axis, half extents along and across the axis. */
export interface CeilingCut { x: number; z: number; ax: number; az: number; along: number; across: number }
const cuts = new WeakMap<THREE.Object3D, (cut: CeilingCut | null) => void>();
/**
 * Open the dressed B1 soffit over one rectangle and lift the luminaires that reach into it; `null` closes it.
 * Does nothing for a root that is not dressed (any more). Pass the same object while the cut stays open.
 */
export function cutAstraB1(root: THREE.Object3D, cut: CeilingCut | null): void { cuts.get(root)?.(cut); }

/**
 * Dress the Shinjuku B1 hall in the rally's look. Returns a disposer that restores the old
 * ceiling, the old fixtures and removes everything added.
 */
export function dressAstraB1(root: THREE.Object3D, camera: THREE.Camera, search: string, mirror: boolean): () => void {
  const level = root.getObjectByName("level-B1");
  if (!level) return () => {};
  const { floors, ceilings, walls } = levelMeshes(level);
  if (!floors.length || !ceilings.length) return () => {};
  const box = drawnBox(floors);
  const floorY = box.min.y;
  const ceilingAt = ceilingIndex(ceilings, floorY + CEILING_BAND[0], floorY + CEILING_BAND[1]);

  // Hall axis: the length-weighted mean direction of the old B1 strips (doubled angles, so ±dir agree).
  const strips = root.getObjectByName("linear-light:underground") as THREE.InstancedMesh | undefined;
  const hidden: Array<[number, THREE.Matrix4]> = [];
  let sx = 0, sz = 0;
  const m = new THREE.Matrix4(), pos = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3(), dir = new THREE.Vector3();
  if (strips) {
    strips.updateWorldMatrix(true, false);
    for (let i = 0; i < strips.count; i++) {
      strips.getMatrixAt(i, m);
      m.premultiply(strips.matrixWorld).decompose(pos, q, s);
      dir.set(0, 0, 1).applyQuaternion(q);
      const height = ceilingAt(pos.x, pos.z);
      if (Math.abs(dir.y) > 0.05 || height === null || Math.abs(height - pos.y) > 0.25) continue;
      const angle = 2 * Math.atan2(dir.z, dir.x);
      sx += Math.cos(angle) * s.z; sz += Math.sin(angle) * s.z;
      strips.getMatrixAt(i, m);
      hidden.push([i, m.clone()]);
    }
  }
  const theta = hidden.length ? Math.atan2(sz, sx) / 2 : 0;
  const axis = new THREE.Vector2(Math.cos(theta), Math.sin(theta));

  // Luminaire grid: rows every 3.6 m across, 4 m pitch along; keep fixtures fully under one level ceiling.
  const rowOffset = 0;
  const spots = luminaireGrid(box, axis, ceilingAt);
  const unbind = bindHallLights(floors, spots, axis, floorY, [FIXTURE_PITCH, ROW_PITCH]);

  const added: THREE.Object3D[] = [];
  const fixtures = luminaires(spots);
  level.attach(fixtures);
  added.push(fixtures);
  if (strips) {
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (const [i] of hidden) strips.setMatrixAt(i, zero);
    strips.instanceMatrix.needsUpdate = true;
  }

  const soffit = soffitMaterial(axis, rowOffset, "astra-b1-soffit", { cut: true });
  let open: CeilingCut | null = null;
  const lifted: Array<[number, THREE.Matrix4]> = [];
  cuts.set(root, (cut) => {
    if (cut === open) return;
    open = cut;
    for (const [i, matrix] of lifted) fixtures.setMatrixAt(i, matrix);
    lifted.length = 0;
    (soffit.uniforms.cutFrame!.value as THREE.Vector4).set(cut?.x ?? 0, cut?.z ?? 0, cut?.ax ?? 1, cut?.az ?? 0);
    (soffit.uniforms.cutHalf!.value as THREE.Vector2).set(cut?.along ?? 0, cut?.across ?? 0);
    if (cut) {
      fixtures.updateWorldMatrix(true, false);
      const zero = new THREE.Matrix4().makeScale(0, 0, 0);
      for (let i = 0; i < fixtures.count; i++) {
        fixtures.getMatrixAt(i, m);
        const stored = m.clone();
        m.premultiply(fixtures.matrixWorld);
        // The housing runs along local z. Sample its length.
        if (![-0.5, -0.25, 0, 0.25, 0.5].some((t) => {
          pos.set(0, 0, t * HOUSING_LENGTH).applyMatrix4(m);
          const x = pos.x - cut.x, z = pos.z - cut.z;
          return Math.abs(x * cut.ax + z * cut.az) < cut.along && Math.abs(z * cut.ax - x * cut.az) < cut.across;
        })) continue;
        lifted.push([i, stored]);
        fixtures.setMatrixAt(i, zero);
      }
    }
    fixtures.instanceMatrix.needsUpdate = true;
  });
  const swapped = ceilings.map((mesh) => [mesh, mesh.material] as const);
  for (const [mesh] of swapped) mesh.material = soffit;

  // The rally's ivory cladding: the near-white panels sit lower so lamps, signs and the magenta band read.
  // Rally piers stand on a dark alloy skirt; the B1 cladding gets the same base, the free-standing columns
  // the whole pier finish (skirt, gold line, accent band in the Oedo magenta).
  const piers = markPiers(walls);
  const repainted = walls.map((mesh) => [mesh, mesh.material as THREE.MeshStandardMaterial] as const);
  const ivoryWalls = new Map<THREE.Material, THREE.MeshStandardMaterial>();
  for (const [mesh, material] of repainted) {
    let twin = ivoryWalls.get(material);
    if (!twin) {
      twin = claddingTwin(material, { floorY, tint: 0xd9d4c6, skirt: 0.3, pierAccent: 0xb0186f, detail: true, cacheKey: "astra-b1-wall" }, "astra-b1-wall");
      ivoryWalls.set(material, twin);
    }
    mesh.material = twin;
  }

  if (mirror && new URLSearchParams(search).get("floor") !== "sheen") {
    const surface = mirrorFloor(floors, floorY, "astra-b1-mirror", { silhouettes: true, blur: .66 });
    const mirror = eyeLevelMirror(surface, camera, floorY - 0.5, floorY + CEILING_BAND[1]);
    level.attach(mirror);
    added.push(mirror);
  }
  root.userData.astraB1 = { floors: floors.length, mirrorVerts: (level.getObjectByName("astra-b1-mirror") as THREE.Mesh | undefined)?.geometry.attributes.position!.count ?? 0, fixtures: spots.length, piers: piers.piers, hiddenStrips: hidden.length, axisDeg: +(theta * 180 / Math.PI).toFixed(1), floorY };

  return () => {
    cuts.delete(root);
    unbind();
    for (const o of added) {
      o.removeFromParent();
      if (o instanceof Reflector) o.dispose();
      if (o instanceof THREE.Mesh) { o.geometry.dispose(); [o.material].flat().forEach((x) => x.dispose()); }
    }
    for (const [mesh, material] of swapped) mesh.material = material;
    for (const [mesh, material] of repainted) mesh.material = material;
    for (const twin of ivoryWalls.values()) twin.dispose();
    piers.unmark();
    soffit.dispose();
    if (strips) {
      for (const [i, matrix] of hidden) strips.setMatrixAt(i, matrix);
      strips.instanceMatrix.needsUpdate = true;
    }
    delete root.userData.astraB1;
  };
}
