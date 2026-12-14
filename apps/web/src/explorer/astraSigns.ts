// Astra parity (2026-12-14 JST, #2204): station signs in the Yamanote rally's sign hardware. The sign faces,
// their atlas canvases and `userData.faces` stay exactly as the station drew them; around them each sign gets
// the rally's dark alloy case (a 4 cm bezel round the face and a top cap), thin steel drop rods and ceiling
// cleats (stations/shared/yamanote/graphics.ts overhead(), platform.ts hangingSigns()), and the faces light
// like the rally's lightboxes (unlit, toneMapped off: kit.ts face()). Look only.
//
// Shinjuku: every `sign:<node>` board of build.ts in one hardware draw (the old `sign-cases` and rod batches
// are hidden), and the `?next=1` B1 Oedo board (exit-look.ts buildB1Wayfinding) in one more. Ikebukuro:
// materials only — housings, mounts and the nine-slice frame kit in rally alloy; its faces already are lightboxes.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { rallyFinish } from "./astraKit.ts";

/** Rally sign hardware colours: case and cap alloy, steel rods, dark cleats (graphics.ts, platform.ts). */
const CASE = 0x263238, CAP = 0x151d25, STEEL = 0x788080, CLEAT = 0x272e37;
const BEZEL = 0.04, CAP_H = 0.022, ROD_R = 0.015;
/** Ceilings a Shinjuku sign rod may hang from (as build.ts mountWayfindingSigns). */
const SUPPORTS = ["mat.ceiling", "mat.escTruss", "mat.stair"];

type Housing = { center: THREE.Vector3; right: THREE.Vector3; up: THREE.Vector3; normal: THREE.Vector3; w: number; h: number; depth: number;
  /** Rod positions along `right` from the centre, and the ceiling height each one meets. */
  rods: Array<{ along: number; top: number }> };

const tinted = (geometry: THREE.BufferGeometry, hex: number) => {
  const c = new THREE.Color(hex), n = geometry.getAttribute("position").count;
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(Array.from({ length: n * 3 }, (_, i) => [c.r, c.g, c.b][i % 3]!), 3));
  return geometry;
};

/** Top of the cap, where the rods start, at `along` across the face. */
const capTop = (s: Housing, along: number) =>
  s.center.clone().addScaledVector(s.up, s.h / 2 + BEZEL + CAP_H).addScaledVector(s.right, along);

/** Case, cap, rods and cleats of every housing in one vertex-coloured geometry. */
function hardwareGeometry(housings: Housing[]): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const basis = new THREE.Matrix4();
  for (const s of housings) {
    basis.makeBasis(s.right, s.up, s.normal).setPosition(s.center);
    parts.push(tinted(new THREE.BoxGeometry(s.w + 2 * BEZEL, s.h + 2 * BEZEL, s.depth).applyMatrix4(basis), CASE));
    parts.push(tinted(new THREE.BoxGeometry(s.w + 2 * BEZEL + 0.03, CAP_H, s.depth + 0.03)
      .translate(0, s.h / 2 + BEZEL + CAP_H / 2, 0).applyMatrix4(basis), CAP));
    for (const { along, top } of s.rods) {
      const bottom = capTop(s, along);
      const length = top - bottom.y;
      if (length <= 0.01) continue;
      parts.push(tinted(new THREE.CylinderGeometry(ROD_R, ROD_R, length, 6, 1, true).translate(bottom.x, bottom.y + length / 2, bottom.z), STEEL));
      basis.makeBasis(s.right, s.up, s.normal).setPosition(bottom.x, top - 0.02, bottom.z);
      parts.push(tinted(new THREE.BoxGeometry(0.12, 0.04, 0.12).applyMatrix4(basis), CLEAT));
    }
  }
  const geometry = mergeGeometries(parts)!;
  parts.forEach((g) => g.dispose());
  return geometry;
}

function hardwareMesh(housings: Housing[], name: string): THREE.Mesh {
  const mesh = new THREE.Mesh(hardwareGeometry(housings), rallyFinish("alloy", 0xffffff, { vertexColors: true, name }));
  mesh.name = name;
  // A sign, not an occluder: labels behind it hide as behind a face. With `faces` (none of its own, so label tests
  // and the minimap never read it) the portal cut treats it like a board and leaves it out of the baked recipe.
  mesh.userData = { gteki_role: "sign", faces: [], generated: "Astra sign hardware (look only)" };
  return mesh;
}

/** A Shinjuku `sign:<node>` board's housing from its two back-to-back face corner sets (build.ts buildSigns). */
function boardHousing(faces: Array<{ corners: number[][] }>): Housing {
  // PlaneGeometry corner order: top-left, top-right, bottom-left, bottom-right.
  const [a, b] = faces.map((f) => f.corners.map((c) => new THREE.Vector3().fromArray(c)));
  const center = new THREE.Vector3();
  for (const p of [...a!, ...b!]) center.addScaledVector(p, 1 / 8);
  const right = a![1]!.clone().sub(a![0]!), up = a![0]!.clone().sub(a![2]!);
  const w = right.length(), h = up.length();
  right.normalize(); up.normalize();
  const mid = (q: THREE.Vector3[]) => q.reduce((s, p) => s.addScaledVector(p, 0.25), new THREE.Vector3());
  // The faces stand 4 cm either side of the board's middle; the case stays 5 mm behind each.
  const depth = mid(a!).distanceTo(mid(b!)) - 0.01;
  return { center, right, up, normal: new THREE.Vector3().crossVectors(right, up), w, h, depth, rods: [-0.37 * w, 0.37 * w].map((along) => ({ along, top: NaN })) };
}

const isOldRods = (o: THREE.Object3D): o is THREE.Mesh => o instanceof THREE.Mesh && o.name === "" && o.material instanceof THREE.MeshStandardMaterial &&
  o.material.color.getHex() === 0x888888 && o.material.metalness === 0.8 && o.material.roughness === 0.4;

/**
 * Once per station load: every sign and the board are built with the station. The stub rod batch hidden here is
 * the last one in the Astra skin (mountWayfindingSigns finds no batch once the skin has swapped its material).
 */
function dressShinjuku(root: THREE.Object3D): (() => void) | null {
  if (root.userData.astraSigns) return null;
  const hardware: THREE.Mesh[] = [], hidden = new Map<THREE.Object3D, boolean>();
  const swappedFaces = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>(), lightboxes: THREE.Material[] = [];
  const hide = (o: THREE.Object3D) => { hidden.set(o, o.visible); o.visible = false; };

  const boards: Array<{ faces: Array<{ corners: number[][] }>; y: number }> = [];
  const faceMeshes: THREE.Mesh[] = [];
  const found: { cases?: THREE.Object3D; rods?: THREE.Mesh; oedo?: THREE.Object3D } = {};
  root.traverse((o) => {
    const faces = o.userData.faces as Array<{ corners?: number[][] }> | undefined;
    if (o.name.startsWith("sign:") && o.userData.gteki_role === "sign" && faces?.length === 2 && faces.every((f) => f.corners?.length === 4)) {
      boards.push({ faces: faces as Array<{ corners: number[][] }>, y: o.position.y });
    } else if (o instanceof THREE.Mesh && o.name.startsWith("sign-faces:") && o.material instanceof THREE.MeshStandardMaterial && o.material.map) faceMeshes.push(o);
    else if (o.name === "sign-cases") found.cases = o;
    else if (o.name === "B1-Ōedo-wayfinding") found.oedo = o;
    else if (!found.rods && o.parent === root && isOldRods(o)) found.rods = o;
  });
  const { cases, rods, oedo } = found;
  if (!boards.length && !oedo) return null;

  if (boards.length) {
    // Rods drop to the first ceiling, truss or stair soffit above (build.ts mountWayfindingSigns); the level's
    // authored ceiling, 0.55 m over the board's middle, where none is found.
    const supports: THREE.Object3D[] = [];
    root.updateMatrixWorld(true);
    root.traverseVisible((o) => {
      if (o instanceof THREE.Mesh && !Array.isArray(o.material) && o.material.visible && SUPPORTS.includes(o.material.name)) supports.push(o);
    });
    const ray = new THREE.Raycaster();
    const ceilingAt = (local: THREE.Vector3) => {
      ray.set(root.localToWorld(local.clone()), new THREE.Vector3(0, 1, 0));
      ray.far = 3;
      const hit = ray.intersectObjects(supports, false).find((h) => h.face && h.face.normal.y < 0);
      return hit ? root.worldToLocal(hit.point).y : undefined;
    };
    const housings = boards.map(({ faces, y }) => {
      const s = boardHousing(faces);
      for (const rod of s.rods) rod.top = ceilingAt(capTop(s, rod.along)) ?? ceilingAt(capTop(s, rod.along / 2)) ?? y + 0.55;
      return s;
    });
    const mesh = hardwareMesh(housings, "astra-sign-hardware");
    root.add(mesh);
    hardware.push(mesh);
    if (cases) hide(cases);
    if (rods) hide(rods);
  }

  // Faces: the same atlas pages, drawn as the rally's lightboxes on every tier and look.
  const lightbox = new Map<THREE.Material, THREE.MeshBasicMaterial>();
  for (const mesh of faceMeshes) {
    const old = mesh.material as THREE.MeshStandardMaterial;
    let twin = lightbox.get(old);
    if (!twin) {
      twin = new THREE.MeshBasicMaterial({ map: old.map, toneMapped: false, name: "astra-sign-lightbox" });
      lightbox.set(old, twin);
      lightboxes.push(twin);
    }
    swappedFaces.set(mesh, mesh.material);
    mesh.material = twin;
  }

  if (oedo) {
    // The B1 Oedo board: its faces are lightboxes already; the case and hangers become rally hardware.
    const board = oedo;
    const panels = board.children.filter((o): o is THREE.Mesh<THREE.PlaneGeometry> => o instanceof THREE.Mesh && o.geometry instanceof THREE.PlaneGeometry);
    const boxes = board.children.filter((o): o is THREE.Mesh<THREE.BoxGeometry> => o instanceof THREE.Mesh && o.geometry instanceof THREE.BoxGeometry);
    const housing = boxes.sort((p, q) => q.geometry.parameters.width - p.geometry.parameters.width)[0];
    if (panels.length === 2 && housing) {
      const center = panels[0]!.position.clone().add(panels[1]!.position).multiplyScalar(0.5);
      const { width: w, height: h } = panels[0]!.geometry.parameters;
      const rods = boxes.slice(1).map((m) => ({ along: m.position.x - center.x, top: m.position.y + m.geometry.parameters.height / 2 }));
      const mesh = hardwareMesh([{ center, right: new THREE.Vector3(1, 0, 0), up: new THREE.Vector3(0, 1, 0), normal: new THREE.Vector3(0, 0, 1), w, h,
        depth: panels[0]!.position.distanceTo(panels[1]!.position) - 0.008, rods }], "astra-sign-hardware-oedo");
      board.add(mesh);
      hardware.push(mesh);
      for (const m of boxes) hide(m);
    }
  }
  root.userData.astraSigns = { boards: boards.length, faceMeshes: faceMeshes.length, oedo: !!oedo, hidden: hidden.size };

  return () => {
    for (const mesh of hardware) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    }
    for (const [o, visible] of hidden) o.visible = visible;
    for (const [mesh, material] of swappedFaces) mesh.material = material;
    for (const m of lightboxes) m.dispose();
    delete root.userData.astraSigns;
  };
}

/** Ikebukuro nine-slice frame parts (kit_signs.ts FRAME_PARTS) in rally colours. */
const FRAME_COLOUR: Record<string, number> = { end_L: CASE, end_R: CASE, span: CASE, hanger: CLEAT, rod: STEEL, rod_canopy: CLEAT };
const ikebukuroDressed = new WeakSet<THREE.Mesh>();

function dressIkebukuro(root: THREE.Object3D): (() => void) | null {
  const targets: Array<[THREE.Mesh, number]> = [];
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || ikebukuroDressed.has(o)) return;
    if (o.parent?.name === "ikebukuro_signs" && o.material instanceof THREE.MeshBasicMaterial && !o.material.map) {
      // The grey housing box and the suspension (signs.ts buildSigns).
      targets.push([o, o.name === "ikebukuro-sign-mounts" ? STEEL : CASE]);
    } else if (o instanceof THREE.InstancedMesh && o.name.startsWith("kit_sign_frame:")) {
      const colour = FRAME_COLOUR[o.name.split(":")[1]!];
      if (colour !== undefined) targets.push([o, colour]);
    }
  });
  if (!targets.length) return null;
  const finishes = new Map<number, THREE.ShaderMaterial>();
  const swapped = targets.map(([mesh, colour]) => {
    let finish = finishes.get(colour);
    if (!finish) finishes.set(colour, finish = rallyFinish("alloy", colour, { name: "astra-sign-alloy" }));
    const old = mesh.material;
    mesh.material = finish;
    ikebukuroDressed.add(mesh);
    return [mesh, old] as const;
  });
  return () => {
    for (const [mesh, material] of swapped) { mesh.material = material; ikebukuroDressed.delete(mesh); }
    for (const m of finishes.values()) m.dispose();
  };
}

/** Dress the station's signs (idempotent: later passes only take what joined since); returns a restore or null. */
export function dressAstraSigns(root: THREE.Object3D, station: "shinjuku" | "ikebukuro"): (() => void) | null {
  return station === "shinjuku" ? dressShinjuku(root) : dressIkebukuro(root);
}
