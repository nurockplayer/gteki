// Survey inspection only. Contact darkening from exact low horizontal cross-sections of the measured
// section mesh: groups 1 wall, 2 fitment, 3 door, 4 window. Floors (group 0), the envelope (ceiling,
// ClosureSurface), hanging equipment and scenery never contribute. Nothing here is a wall, path or guard.
import {
  ClampToEdgeWrapping, DataTexture, LinearFilter, RedFormat, UnsignedByteType, Vector3, Vector4,
  type BufferGeometry, type Mesh,
} from "three";

const SIZE = 96, RES = 768, CELL = SIZE / RES; // 0.125 m texels, 589,824 bytes
const MOVE = 24, LEVEL = 0.25, EDGE = 8; // recentre distance, datum change (m), border fade (m)
const CONTACT = 0.1, SOFT = 1.3;
// Cut heights above the datum and a distance handicap: a face that only reaches a higher cut casts less.
// A face that starts above the highest cut (signs, hanging equipment, the floor above) is never cut.
const CUTS = [[0.04, 0], [0.18, 0.12], [0.34, 0.3]] as const;
const STEEP = 0.7; // |n.y| beyond this is floor-like: never cut, so a wide flat face cannot fill a band

/** Snapshot after the host updates matrixWorld. One R8 texture; sample with the frame uniform. */
export function surveyEyeOcclusion(section: Mesh<BufferGeometry>) {
  const { geometry, matrixWorld } = section, attr = geometry.getAttribute("position"), index = geometry.index;
  const p = new Float64Array(attr.count * 3), v = new Vector3();
  for (let i = 0; i < attr.count; i++) v.fromBufferAttribute(attr, i).applyMatrix4(matrixWorld).toArray(p, 3 * i);
  const tri: number[] = [], u = new Vector3(), w = new Vector3();
  for (const { start, count, materialIndex = 0 } of geometry.groups) {
    if (materialIndex < 1 || materialIndex > 4) continue;
    for (let i = start; i + 2 < start + count; i += 3) {
      const a = index ? index.getX(i) : i, b = index ? index.getX(i + 1) : i + 1, c = index ? index.getX(i + 2) : i + 2;
      u.fromArray(p, 3 * b).sub(v.fromArray(p, 3 * a));
      w.fromArray(p, 3 * c).sub(v).cross(u);
      const len = w.length();
      if (len > 0 && Math.abs(w.y) <= STEEP * len) tri.push(3 * a, 3 * b, 3 * c);
    }
  }
  const data = new Uint8Array(RES * RES), dist = new Float32Array(RES * RES);
  const texture = new DataTexture(data, RES, RES, RedFormat, UnsignedByteType);
  texture.name = "survey-eye-contact";
  texture.wrapS = texture.wrapT = ClampToEdgeWrapping;
  texture.minFilter = texture.magFilter = LinearFilter;
  texture.generateMipmaps = false;
  texture.unpackAlignment = 1;
  // x0, z0 (world metres), 1 / size, datum. A far datum keeps the shader at zero before the first build.
  const frame = new Vector4(0, 0, 0, 1e9);
  let cx = NaN, cz = NaN, live = true;

  // Distance field of one cut segment in texel units; keeps the smallest handicapped distance in metres.
  function stroke(ax: number, az: number, bx: number, bz: number, off: number) {
    const r = (SOFT - off) / CELL, dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
    for (let j = Math.max(0, Math.ceil(Math.min(az, bz) - r)), j1 = Math.min(RES - 1, Math.floor(Math.max(az, bz) + r)); j <= j1; j++) {
      let t0 = 0, t1 = 1;
      if (dz) { t0 = (j - r - az) / dz; t1 = (j + r - az) / dz; if (t0 > t1) [t0, t1] = [t1, t0]; t0 = Math.max(0, t0); t1 = Math.min(1, t1); }
      const xa = ax + t0 * dx, xb = ax + t1 * dx;
      for (let i = Math.max(0, Math.ceil(Math.min(xa, xb) - r)), i1 = Math.min(RES - 1, Math.floor(Math.max(xa, xb) + r)); i <= i1; i++) {
        const t = l2 ? Math.min(1, Math.max(0, ((i - ax) * dx + (j - az) * dz) / l2)) : 0;
        const ex = ax + t * dx - i, ez = az + t * dz - j, k = j * RES + i, best = dist[k]! - off;
        const d2 = (ex * ex + ez * ez) * CELL * CELL;
        if (best > 0 && d2 < best * best) dist[k] = Math.sqrt(d2) + off;
      }
    }
  }

  /** Call on lens entry and after every accepted foot move. Rebuilds only on a >24 m or level change. */
  function update(foot: Vector3): boolean {
    if (!live || Math.hypot(foot.x - cx, foot.z - cz) <= MOVE && Math.abs(foot.y - frame.w) <= LEVEL) return false;
    cx = Math.round(foot.x / CELL) * CELL; cz = Math.round(foot.z / CELL) * CELL;
    const y0 = foot.y, x0 = cx - SIZE / 2, z0 = cz - SIZE / 2, lo = y0 + CUTS[0][0], hi = y0 + CUTS[2][0];
    dist.fill(SOFT);
    for (let t = 0; t < tri.length; t += 3) {
      const a = tri[t]!, b = tri[t + 1]!, c = tri[t + 2]!, ya = p[a + 1]!, yb = p[b + 1]!, yc = p[c + 1]!;
      if (Math.max(ya, yb, yc) < lo || Math.min(ya, yb, yc) >= hi) continue;
      if (Math.max(p[a]!, p[b]!, p[c]!) < x0 - SOFT || Math.min(p[a]!, p[b]!, p[c]!) > x0 + SIZE + SOFT ||
          Math.max(p[a + 2]!, p[b + 2]!, p[c + 2]!) < z0 - SOFT || Math.min(p[a + 2]!, p[b + 2]!, p[c + 2]!) > z0 + SIZE + SOFT) continue;
      for (const [h, off] of CUTS) {
        const y = y0 + h, s: number[] = [];
        // Half-open sides: exactly two crossings or none, also for a vertex lying on the cut.
        for (const [m, n] of [[a, b], [b, c], [c, a]] as const) {
          const ym = p[m + 1]!, yn = p[n + 1]!;
          if ((ym >= y) === (yn >= y)) continue;
          const f = (y - ym) / (yn - ym);
          s.push((p[m]! + f * (p[n]! - p[m]!) - x0) / CELL - 0.5, (p[m + 2]! + f * (p[n + 2]! - p[m + 2]!) - z0) / CELL - 0.5);
        }
        if (s.length === 4) stroke(s[0]!, s[1]!, s[2]!, s[3]!, off);
      }
    }
    for (let j = 0; j < RES; j++) for (let i = 0; i < RES; i++) {
      const k = j * RES + i, d = dist[k]!, fade = Math.min(1, Math.min(i, j, RES - 1 - i, RES - 1 - j) * CELL / EDGE);
      if (d >= SOFT || !fade) { data[k] = 0; continue; }
      const q = Math.min(1, d / CONTACT), r = 1 - d / SOFT;
      data[k] = Math.round(255 * fade * (0.55 * (1 - q * q * (3 - 2 * q)) + 0.45 * r * r));
    }
    frame.set(x0, z0, 1 / SIZE, y0);
    texture.needsUpdate = true;
    return true;
  }

  return {
    uniforms: { surveyOcc: { value: texture }, surveyOccFrame: { value: frame } },
    update,
    dispose() { live = false; texture.dispose(); },
  };
}
