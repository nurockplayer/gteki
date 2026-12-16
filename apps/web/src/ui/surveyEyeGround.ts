// Geometry guard for a detached survey camera. No graph, stairs, avatar, snapping to nearby areas or floor guesses.
import { Box3, Ray, Triangle, Vector3, type BufferGeometry, type Mesh } from "three";

const CELL = 4, STEP = 0.125, RADIUS = 0.20, HEAD = 1.58 + 0.12, PICK = 0.002;
const GRADE = 0.25; // maximum rise/run for viewing a continuous FloorSurface
// Unrouted human-scale clear patch: level tolerance, plan margin past each endpoint, headroom, longest sweep.
const LEVEL = 0.002, REACH = 0.68, ROOM = 2.06, SPAN = 12;
type Face = { tri: Triangle; edges?: Edge[] };
type Edge = { a: Vector3; b: Vector3; first: Face; other?: Face | null };
const key = (i: number, j: number) => i + "," + j;
const finite = (v: Vector3) => Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);

// Separating axes for a projected edge and the entire swept footprint, including its corners.
function touches({ a, b }: Edge, { min, max }: Box3) {
  if (Math.max(a.x, b.x) < min.x || Math.min(a.x, b.x) > max.x ||
      Math.max(a.z, b.z) < min.z || Math.min(a.z, b.z) > max.z) return false;
  const dx = b.x - a.x, dz = b.z - a.z;
  return Math.abs(dx * (min.z + max.z - 2 * a.z) - dz * (min.x + max.x - 2 * a.x))
    <= Math.abs(dx) * (max.z - min.z) + Math.abs(dz) * (max.x - min.x);
}

/** Snapshot both indexed meshes after the host updates matrixWorld. The shader cut never removes a guard. */
export function surveyEyeGround(section: Mesh<BufferGeometry>, envelope: Mesh<BufferGeometry>) {
  const cells = new Map<string, Face[]>(), seams = new Map<string, Edge>();
  const normal = new Vector3(), bounds = new Box3();
  // Weld exact survey positions, including duplicate indices. Open/T edges and folds with both faces
  // on the same side stay boundaries. Never bridge even an extremely narrow gap by sampling over it.
  function join(face: Face, a: Vector3, b: Vector3) {
    const u = a.x + "/" + a.y + "/" + a.z, v = b.x + "/" + b.y + "/" + b.z;
    const id = u < v ? u + ":" + v : v + ":" + u;
    let edge = seams.get(id);
    if (!edge) {
      edge = { a, b, first: face };
      seams.set(id, edge);
    } else edge.other = edge.other === undefined && edge.b.equals(a) ? face : null;
    face.edges!.push(edge);
  }
  function add(mesh: Mesh<BufferGeometry>, floors: boolean) {
    const { geometry, matrixWorld } = mesh, attr = geometry.getAttribute("position"), index = geometry.index!;
    const vertices = Array.from({ length: attr.count }, (_, i) =>
      new Vector3().fromBufferAttribute(attr, i).applyMatrix4(matrixWorld));
    const at = (i: number) => vertices[index.getX(i)]!;
    const pad = RADIUS + STEP; // query only the start cell, also for a diagonal sweep over a cell boundary
    for (const { start, count, materialIndex } of geometry.groups) {
      for (let i = start; i < start + count; i += 3) {
        const tri = new Triangle(at(i), at(i + 1), at(i + 2));
        tri.getNormal(normal);
        if (!normal.lengthSq()) continue;
        const face: Face = { tri };
        if (floors && materialIndex === 0 && Math.hypot(normal.x, normal.z) <= GRADE * Math.abs(normal.y)) {
          if (normal.y < 0) [tri.b, tri.c] = [tri.c, tri.b];
          face.edges = [];
          join(face, tri.a, tri.b);
          join(face, tri.b, tri.c);
          join(face, tri.c, tri.a);
        }
        bounds.setFromPoints([tri.a, tri.b, tri.c]).expandByScalar(pad);
        for (let x = Math.floor(bounds.min.x / CELL); x <= Math.floor(bounds.max.x / CELL); x++) {
          for (let z = Math.floor(bounds.min.z / CELL); z <= Math.floor(bounds.max.z / CELL); z++) {
            const id = key(x, z);
            const bucket = cells.get(id);
            if (bucket) bucket.push(face);
            else cells.set(id, [face]);
          }
        }
      }
    }
  }
  add(section, true);
  add(envelope, false);
  seams.clear();

  const patch = new Set<Face>(), ray = new Ray(new Vector3(), new Vector3(0, -1, 0)), hit = new Vector3();
  function under({ a, b, c }: Triangle) {
    return ray.intersectTriangle(a, b, c, false, hit);
  }
  function probe(p: Vector3, dx: number, dz: number): Vector3 | null {
    const near = cells.get(key(Math.floor(p.x / CELL), Math.floor(p.z / CELL)));
    if (!near) return null;
    ray.origin.set(p.x, p.y + PICK, p.z);
    const seed = near.find(f => f.edges && under(f.tri) && Math.abs(hit.y - p.y) <= PICK);
    if (!seed) return null;
    const y = hit.y, x = p.x + dx, z = p.z + dz;
    // Any intermediate rise or dip on this short segment is bounded by the grade limit.
    const rise = GRADE * Math.hypot(dx, dz) + 1e-7;
    bounds.min.set(Math.min(p.x, x) - RADIUS, y - rise, Math.min(p.z, z) - RADIUS);
    bounds.max.set(Math.max(p.x, x) + RADIUS, y + rise + HEAD, Math.max(p.z, z) + RADIUS);
    ray.origin.set(x, y + rise, z);
    patch.clear();
    patch.add(seed);
    let target: number | undefined;
    // Set iteration also visits freshly added neighbours, but only across edges inside the footprint.
    for (const f of patch) {
      for (const edge of f.edges!) {
        if (!touches(edge, bounds)) continue;
        if (!edge.other) return null;
        patch.add(edge.first === f ? edge.other : edge.first);
      }
      if (under(f.tri)) {
        if (Math.abs(hit.y - y) > rise || (target !== undefined && Math.abs(hit.y - target) > 1e-6)) return null;
        target = hit.y;
      }
    }
    if (target === undefined) return null;
    // All other geometry is solid, including unrelated floors above the observer and glass.
    for (const f of near) if (!patch.has(f) && bounds.intersectsTriangle(f.tri)) return null;
    return new Vector3(x, target, z);
  }
  function stand(p: Vector3): Vector3 | null {
    return finite(p) ? probe(p, 0, 0) : null;
  }
  /** from is a successful stand/move. Keep the last safe foot point even across a long frame. */
  function move(from: Vector3, delta: Vector3): Vector3 {
    let p = from.clone();
    const steps = Math.ceil(Math.hypot(delta.x, delta.z) / STEP);
    if (!finite(from) || !finite(delta) || steps > 128) return p;
    for (let i = 0; i < steps; i++) {
      const next = probe(p, delta.x / steps, delta.z / steps);
      if (!next) break;
      p = next;
    }
    return p;
  }
  const room = new Box3();
  // Shinjuku’s long concourse triangles vary by millimetres across many metres. For
  // scale models only, follow that measured pitch within a single welded floor.
  const DRIFT = 0.04, PITCH = 0.005;
  function floorAt(p: Vector3, tolerance = DRIFT) {
    ray.origin.set(p.x, p.y + tolerance, p.z);
    return cells.get(key(Math.floor(p.x / CELL), Math.floor(p.z / CELL)))
      ?.find(f => f.edges && under(f.tri) && Math.abs(hit.y - p.y) <= tolerance);
  }
  function seat(p: Vector3) {
    if (!floorAt(p)) return false;
    p.y = hit.y;
    return true;
  }
  /** Axis-aligned rectangle swept from a to b, REACH past both endpoints on X and Z. Needs one welded FloorSurface
   *  patch within LEVEL (DRIFT when following gentle pitch) of a.y, no open/T edge inside, and no other face up to ROOM. Returns its TP. */
  function sweep(a: Vector3, b: Vector3, follow = false): number | null {
    if (!finite(a) || !finite(b) || (a.x !== b.x && a.z !== b.z) || Math.abs(a.y - b.y) > LEVEL ||
        Math.abs(b.x - a.x) + Math.abs(b.z - a.z) > SPAN) return null;
    const tolerance = follow ? DRIFT : LEVEL;
    const seed = floorAt(a, tolerance);
    if (!seed) return null;
    const y = hit.y, level = (p: Vector3) => Math.abs(p.y - a.y) <= tolerance;
    room.min.set(Math.min(a.x, b.x) - REACH, a.y - tolerance, Math.min(a.z, b.z) - REACH);
    room.max.set(Math.max(a.x, b.x) + REACH, a.y + tolerance + ROOM, Math.max(a.z, b.z) + REACH);
    const flat = new Set([seed]);
    for (const f of flat) {
      if (follow) {
        f.tri.getNormal(normal);
        if (Math.hypot(normal.x, normal.z) > PITCH * normal.y) return null;
      }
      if (!level(f.tri.a) || !level(f.tri.b) || !level(f.tri.c)) return null; // ramp, step or transition
      for (const edge of f.edges!) {
        if (!touches(edge, room)) continue;
        if (!edge.other) return null; // opening, gap, unjoined seam or fold
        flat.add(edge.first === f ? edge.other : edge.first);
      }
    }
    for (let x = Math.floor(room.min.x / CELL); x <= Math.floor(room.max.x / CELL); x++) {
      for (let z = Math.floor(room.min.z / CELL); z <= Math.floor(room.max.z / CELL); z++) {
        for (const f of cells.get(key(x, z)) ?? []) if (!flat.has(f) && room.intersectsTriangle(f.tri)) return null;
      }
    }
    return y;
  }
  return { stand, move, sweep, seat };
}
