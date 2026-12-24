// North-up plan locator for the detached survey camera. It only draws measured triangles of the
// borrowed section and envelope near the foot: no route, name, graph, DOM beyond the canvas or access claim.
import type { BufferGeometry, Mesh, Vector3 } from "three";

const PX = 360, H = PX / 2, SPAN = 64, K = PX / SPAN; // 2x canvas of a 180 CSS px square, 5.625 px/m
const REACH = 40, BASE = Math.ceil(2 * REACH * K); // cached cut covers +-40 m, view needs +-32 m
const SHIFT = 6, LIFT = 0.3, TURN = 0.002; // recut after 6 m or 0.3 m TP; redraw after 0.11 deg
const BAND = 0.5, WAIST = 1, CELL = 8, CONE = 0.6, SIGHT = 22 * K;
// Section groups: 0 FloorSurface, 1 InteriorWall (incl. pillars), 2 installation, 3 Door, 4 Window.
// Envelope groups: 0 ceiling (overhead, never drawn), 1 ClosureSurface (survey limit) -> kind 5.
const KINDS = [[0, 1, 2, 3, 4], [-1, 5]];
const key = (i: number, j: number) => (i + 32768) * 65536 + j + 32768;

/** Plan cut in world x/z metres. floor: closed polygons (one winding); lines[kind]: x0,z0,x1,z1 runs. */
export type PlanCut = { floor: number[][]; lines: number[][] };

function clip(p: number[], at: number, s: number) {
  const out: number[] = [];
  for (let i = 0, n = p.length; i < n; i += 3) {
    const j = (i + 3) % n, d0 = s * (p[i + 1]! - at), d1 = s * (p[j + 1]! - at);
    if (d0 >= 0) out.push(p[i]!, p[i + 1]!, p[i + 2]!);
    if ((d0 < 0) !== (d1 < 0)) {
      const f = d0 / (d0 - d1);
      out.push(p[i]! + f * (p[j]! - p[i]!), at, p[i + 2]! + f * (p[j + 2]! - p[i + 2]!));
    }
  }
  return out;
}

/** Snapshot world triangles once (after the host updates matrixWorld); each call cuts only nearby cells. */
export function surveyPlotCutter(section: Mesh<BufferGeometry>, envelope: Mesh<BufferGeometry>) {
  const meshes = [section, envelope], counts = meshes.map(m => m.geometry.getAttribute("position")?.count ?? 0);
  const v = new Float32Array(3 * (counts[0]! + counts[1]!)), tri: number[] = [], kind: number[] = [];
  const cells = new Map<number, number[]>();
  meshes.forEach((m, n) => {
    const g = m.geometry, p = g.getAttribute("position"), ix = g.index, e = m.matrixWorld.elements;
    if (!p) return;
    const base = n ? counts[0]! : 0, total = ix ? ix.count : p.count;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), o = 3 * (base + i);
      v[o] = e[0]! * x + e[4]! * y + e[8]! * z + e[12]!;
      v[o + 1] = e[1]! * x + e[5]! * y + e[9]! * z + e[13]!;
      v[o + 2] = e[2]! * x + e[6]! * y + e[10]! * z + e[14]!;
    }
    for (const { start, count, materialIndex = -1 } of g.groups) {
      const k = KINDS[n]![materialIndex] ?? -1;
      if (k < 0) continue;
      for (let i = start; i + 2 < Math.min(start + count, total); i += 3) {
        const t = kind.length, a = [0, 1, 2].map(j => 3 * (base + (ix ? ix.getX(i + j) : i + j)));
        tri.push(...a);
        kind.push(k);
        const xs = a.map(o => v[o]!), zs = a.map(o => v[o + 2]!);
        for (let c = Math.floor(Math.min(...xs) / CELL); c <= Math.floor(Math.max(...xs) / CELL); c++) {
          for (let r = Math.floor(Math.min(...zs) / CELL); r <= Math.floor(Math.max(...zs) / CELL); r++) {
            const list = cells.get(key(c, r));
            if (list) list.push(t); else cells.set(key(c, r), [t]);
          }
        }
      }
    }
  });
  const seen = new Uint32Array(kind.length);
  let pass = 0;
  return (cx: number, cy: number, cz: number): PlanCut => {
    pass++;
    const floor: number[][] = [], lines: number[][] = [[], [], [], [], [], []];
    const lo = cy - BAND, hi = cy + BAND, h = cy + WAIST;
    for (let c = Math.floor((cx - REACH) / CELL); c <= Math.floor((cx + REACH) / CELL); c++) {
      for (let r = Math.floor((cz - REACH) / CELL); r <= Math.floor((cz + REACH) / CELL); r++) {
        for (const t of cells.get(key(c, r)) ?? []) {
          if (seen[t] === pass) continue;
          seen[t] = pass;
          const a = tri[3 * t]!, b = tri[3 * t + 1]!, d = tri[3 * t + 2]!, k = kind[t]!;
          if (k === 0) {
            // Measured deck at the foot's own level only, clipped to +-0.5 m: decks above/below and risers stay out.
            if (Math.min(v[a + 1]!, v[b + 1]!, v[d + 1]!) > hi || Math.max(v[a + 1]!, v[b + 1]!, v[d + 1]!) < lo) continue;
            const ux = v[b]! - v[a]!, uy = v[b + 1]! - v[a + 1]!, uz = v[b + 2]! - v[a + 2]!;
            const wx = v[d]! - v[a]!, wy = v[d + 1]! - v[a + 1]!, wz = v[d + 2]! - v[a + 2]!;
            const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
            if (ny * ny < 0.25 * (nx * nx + ny * ny + nz * nz)) continue;
            const p = clip(clip([a, b, d].flatMap(o => [v[o]!, v[o + 1]!, v[o + 2]!]), lo, 1), hi, -1);
            const xz: number[] = [];
            let area = 0;
            for (let i = 0; i < p.length; i += 3) {
              const j = (i + 3) % p.length;
              area += p[i]! * p[j + 2]! - p[j]! * p[i + 2]!;
              xz.push(p[i]!, p[i + 2]!);
            }
            if (Math.abs(area) < 1e-6) continue;
            if (area < 0) for (let i = 0, j = xz.length - 2; i < j; i += 2, j -= 2) {
              [xz[i], xz[j], xz[i + 1], xz[j + 1]] = [xz[j]!, xz[i]!, xz[j + 1]!, xz[i + 1]!];
            }
            floor.push(xz);
          } else {
            // Horizontal section through walls, pillars, installations, doors, windows and closures.
            const out = lines[k]!, o = [a, b, d];
            for (let i = 0; i < 3; i++) {
              const p = o[i]!, q = o[(i + 1) % 3]!, sp = v[p + 1]! - h, sq = v[q + 1]! - h;
              if ((sp < 0) === (sq < 0)) continue;
              const f = sp / (sp - sq);
              out.push(v[p]! + f * (v[q]! - v[p]!), v[p + 2]! + f * (v[q + 2]! - v[p + 2]!));
            }
          }
        }
      }
    }
    return { floor, lines };
  };
}

type Ctx = CanvasRenderingContext2D;
function frame(c: Ctx, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}
const context = (canvas: HTMLCanvasElement) => { try { return canvas.getContext("2d"); } catch { return null; } };

/** Plan locator in camera scene coordinates [E, TP, -N] (m); yaw is clockwise from north (-Z). */
export function surveyEyePlot(section: Mesh<BufferGeometry>, envelope: Mesh<BufferGeometry>, canvas: HTMLCanvasElement, ikebukuro: boolean) {
  canvas.width = canvas.height = PX;
  Object.assign(canvas.style, { width: PX / 2 + "px", height: PX / 2 + "px", pointerEvents: "none" });
  let c = context(canvas);
  const layer = c ? canvas.ownerDocument.createElement("canvas") : null;
  if (layer) layer.width = layer.height = BASE;
  let b = layer && context(layer);
  if (!c || !b) {
    if (layer) layer.width = layer.height = 0;
    return { available: false, update() {}, dispose() {} };
  }
  const glow = c.createRadialGradient(H, H, 5, H, H, SIGHT);
  glow.addColorStop(0, "rgba(72,196,236,.58)");
  glow.addColorStop(1, "rgba(72,196,236,0)");
  const sig = new Float64Array(40);
  let cut: ReturnType<typeof surveyPlotCutter> | null = null, ax = 0, ay = 0, az = 0;
  let px = NaN, pz = NaN, pyaw = NaN;

  function changed() {
    let i = 0, dirty = false;
    const put = (n: number) => { if (sig[i] !== n) { sig[i] = n; dirty = true; } i++; };
    for (const m of [section, envelope]) {
      const g = m.geometry;
      const position = g.getAttribute("position");
      put(g.id); put(!position ? -1 : "data" in position ? position.data.version : position.version); put(g.index?.version ?? -1); put(g.groups.length);
      for (const e of m.matrixWorld.elements) put(e);
    }
    return dirty;
  }
  function paint(d: Ctx, plan: PlanCut) {
    const ox = ax - REACH, oz = az - REACH, X = (x: number) => (x - ox) * K, Z = (z: number) => (z - oz) * K;
    d.clearRect(0, 0, BASE, BASE);
    d.beginPath();
    for (let m = Math.ceil(ox / 10) * 10; m <= ox + 2 * REACH; m += 10) { const p = Math.round(X(m)) + .5; d.moveTo(p, 0); d.lineTo(p, BASE); }
    for (let m = Math.ceil(oz / 10) * 10; m <= oz + 2 * REACH; m += 10) { const p = Math.round(Z(m)) + .5; d.moveTo(0, p); d.lineTo(BASE, p); }
    d.strokeStyle = "rgba(128,184,204,.1)"; d.lineWidth = 1; d.setLineDash([]); d.stroke();
    d.beginPath();
    for (const f of plan.floor) {
      d.moveTo(X(f[0]!), Z(f[1]!));
      for (let i = 2; i < f.length; i += 2) d.lineTo(X(f[i]!), Z(f[i + 1]!));
      d.closePath();
    }
    d.fillStyle = "#efe5cf"; d.fill();
    const run = (k: number, ...passes: [string, number, number[]?][]) => {
      const s = plan.lines[k]!;
      if (!s.length) return;
      d.beginPath();
      for (let i = 0; i < s.length; i += 4) { d.moveTo(X(s[i]!), Z(s[i + 1]!)); d.lineTo(X(s[i + 2]!), Z(s[i + 3]!)); }
      for (const [style, width, dash = []] of passes) {
        d.strokeStyle = style; d.lineWidth = width; d.setLineDash(dash); d.lineCap = dash.length ? "butt" : "round"; d.stroke();
      }
    };
    d.lineJoin = "round";
    run(5, ["#16385a", 6], ["#5fdcef", 6, [1.6, 2.8]]); // closure: survey limit, hatched
    run(2, ["#f2a43a", 2.2]); // installation cut
    run(4, ["#a6dcf2", 2]);
    run(3, ["#3fb2a4", 2.6]);
    run(1, ["rgba(248,252,252,.92)", 4.4], ["#07141a", 2.1]); // walls and curved pillars
  }
  function draw(c: Ctx, dx: number, dz: number, yaw: number) {
    const wx = (p: number) => (p - dx) / K + ax - REACH, wz = (p: number) => (p - dz) / K + az - REACH;
    c.clearRect(0, 0, PX, PX);
    c.save();
    frame(c, 1, 1, PX - 2, PX - 2, 18);
    c.fillStyle = "#0a1b23e6"; c.fill(); c.clip();
    c.drawImage(layer!, dx, dz);
    c.beginPath();
    for (let m = Math.ceil(wx(0) / 2) * 2; m <= wx(PX); m += 2) {
      const p = Math.round(dx + (m - ax + REACH) * K) + .5, l = m % 10 ? 4 : 9;
      c.moveTo(p, 0); c.lineTo(p, l); c.moveTo(p, PX); c.lineTo(p, PX - l);
    }
    for (let m = Math.ceil(wz(0) / 2) * 2; m <= wz(PX); m += 2) {
      const p = Math.round(dz + (m - az + REACH) * K) + .5, l = m % 10 ? 4 : 9;
      c.moveTo(0, p); c.lineTo(l, p); c.moveTo(PX, p); c.lineTo(PX - l, p);
    }
    c.strokeStyle = "rgba(196,226,236,.62)"; c.lineWidth = 1; c.stroke();
    const a = yaw - Math.PI / 2;
    c.beginPath(); c.moveTo(H, H); c.arc(H, H, SIGHT, a - CONE, a + CONE); c.closePath();
    c.fillStyle = glow; c.fill();
    c.beginPath(); c.arc(H, H, 7.5, 0, 2 * Math.PI); c.fillStyle = "#06121a"; c.fill();
    c.lineWidth = 2.2; c.strokeStyle = "#f4fbfd"; c.stroke();
    c.beginPath(); c.arc(H, H, 4, 0, 2 * Math.PI); c.fillStyle = ikebukuro ? "#7fd3d6" : "#e2c08e"; c.fill();
    c.fillStyle = "rgba(10,27,35,.8)";
    frame(c, 12, PX - 60, 84, 44, 9); c.fill();
    frame(c, PX - 50, 12, 38, 54, 9); c.fill();
    c.fillStyle = c.strokeStyle = "#e6f2f5"; c.font = "600 17px system-ui, sans-serif"; c.textAlign = "left"; c.textBaseline = "alphabetic";
    c.fillText("10 m", 22, PX - 34);
    c.beginPath(); c.moveTo(22, PX - 30); c.lineTo(22, PX - 24); c.lineTo(22 + 10 * K, PX - 24); c.lineTo(22 + 10 * K, PX - 30);
    c.lineWidth = 2; c.lineCap = "butt"; c.lineJoin = "miter"; c.stroke();
    c.beginPath(); c.moveTo(PX - 31, 19); c.lineTo(PX - 24, 37); c.lineTo(PX - 31, 32); c.lineTo(PX - 38, 37); c.closePath(); c.fill();
    c.font = "700 15px system-ui, sans-serif"; c.textAlign = "center"; c.fillText("N", PX - 31, 57);
    c.restore();
    frame(c, 1, 1, PX - 2, PX - 2, 18);
    c.strokeStyle = "rgba(160,206,222,.34)"; c.lineWidth = 2; c.stroke();
  }
  return {
    available: true,
    update(foot: Vector3, yaw: number) {
      if (!c || !b || !Number.isFinite(foot.x + foot.y + foot.z + yaw)) return;
      if (changed()) cut = null;
      if (!cut || Math.abs(foot.x - ax) > SHIFT || Math.abs(foot.z - az) > SHIFT || Math.abs(foot.y - ay) > LIFT) {
        cut ??= surveyPlotCutter(section, envelope);
        ax = foot.x; ay = foot.y; az = foot.z;
        paint(b, cut(ax, ay, az));
        px = NaN;
      }
      const dx = Math.round(H - (foot.x - ax + REACH) * K), dz = Math.round(H - (foot.z - az + REACH) * K);
      if (dx === px && dz === pz && Math.abs(yaw - pyaw) < TURN) return;
      px = dx; pz = dz; pyaw = yaw;
      draw(c, dx, dz, yaw);
    },
    dispose() {
      c?.clearRect(0, 0, PX, PX);
      if (layer) layer.width = layer.height = 0;
      c = b = cut = null;
    },
  };
}
