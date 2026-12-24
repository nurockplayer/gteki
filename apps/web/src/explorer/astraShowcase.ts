// Jewel and watch showcases (2026-12-17 JST). The shared builder (stations/ikebukuro/scene/depato/frontage-display.ts)
// fills a jewellery bay's low vitrine (Tobu 1F accessories wing, Lumine 1 HIROB) and a watch/jewellery island (Keio 1F)
// with raw boxes: a gray frame, dark pads and pale cubes. dressDepato (astraDepato.ts) hands each such case here; the
// case keeps its builder body, envelope and position, and its interior is re-dressed as authored decorative finishes:
// a velvet deck, velvet plinths, a necklace bust with a gold chain and pendant, ring rolls with set stones, watch
// pillows with round dials, a champagne frame and a warm glass-edge light line. Only listings whose own directory
// category names jewellery, accessories or watches are touched; nothing here is surveyed or a brand's own display.
// Every piece is an instance of the floor's existing display twin (one draw, no textures, no transparency), and the
// phone tier never adds more instances than it removes.
import * as THREE from "three";

/** Velvet: a deck tone and a lifted plinth tone per family (midnight, bordeaux, greige, forest). */
export const VELVET_DECK = [0x141c38, 0x46182a, 0x4f463f, 0x152f26] as const;
export const VELVET_RAISE = [0x2a3550, 0x63313f, 0x6c6157, 0x355748] as const;
/** Polished gold (chains, ring bands, hairline edges); champagne frame metal stays the dresser's CHAMPAGNE. */
export const GOLD = 0xbf9450;
/** Cut stones: diamond, pearl, sapphire. */
export const DIAMOND = 0xe2ebf0, PEARL = 0xecdfcc, SAPPHIRE = 0x2c3f7a;
/** Watch heads (a round dial on its strap): ivory dial in gold on leather, navy dial in steel on a bracelet. */
export const DIAL_IVORY = 0xd6ccb6, DIAL_NAVY = 0x1e2d66;
export const SHOWCASE_CODES = [...VELVET_DECK, ...VELVET_RAISE, GOLD, DIAMOND, PEARL, SAPPHIRE, DIAL_IVORY, DIAL_NAVY];
/** The case's glass-edge light: a soft warm white above 1, drawn as a lamp by the counter finish. */
const EDGE_LIT = new THREE.Color(0xfff4e6).multiplyScalar(1.3);
const STRAP_LEATHER = 0x2b1d16, STRAP_STEEL = 0x8b8e92;

/** Listings this dresser may touch, by their own directory category. */
const JEWEL = /アクセサリー|ジュエリー|宝飾|時計|jewel|watch|accessor/i, NOT_JEWEL = /テック|スマホ|phone/i;
export const showcaseKind = (category: string | null | undefined): "jewel" | "watch" | null => {
  if (!category || !JEWEL.test(category) || NOT_JEWEL.test(category)) return null;
  return /時計|watch/i.test(category) && !/宝飾|ジュエリー|アクセサリー|jewel|accessor/i.test(category) ? "watch" : "jewel";
};

export type Put = (matrix: THREE.Matrix4, color: THREE.Color) => void;
export interface Showcase { listing: number; kind: "jewel" | "watch"; form: "vitrine" | "island"; x: number; z: number; facing: number; length: number }

const near = (a: number, b: number, e = 0.004) => Math.abs(a - b) < e;
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0);
/** A stone's cut: turned 45° about the view axis and partly about the vertical, so its facets meet the light at varied angles. */
const cut = (facing: number, spin = 0.35) => new THREE.Quaternion().setFromAxisAngle(Y, facing * spin).multiply(new THREE.Quaternion().setFromAxisAngle(X, Math.PI / 4));

/**
 * One case's pieces in its own frame: u out toward the customer from the case centre, v along it, y0 from the floor.
 * A piece stands on y0 (its foot), w along u, d along v.
 */
function caseFrame(o: { x: number; y: number; z: number; facing: number }, put: Put) {
  const m = new THREE.Matrix4(), s = new THREE.Vector3(), at = new THREE.Vector3();
  return (u: number, y0: number, v: number, w: number, h: number, d: number, color: number | THREE.Color, q?: THREE.Quaternion) => {
    at.set(o.x + o.facing * u, o.y + y0 + h / 2, o.z + v);
    m.compose(at, q ?? new THREE.Quaternion(), s.set(w, h, d));
    put(m.clone(), color instanceof THREE.Color ? color.clone() : new THREE.Color(color));
  };
}

/** A necklace bust on a plinth with a gold V chain and pendant (u at the bust's centre). */
function necklace(piece: ReturnType<typeof caseFrame>, u: number, y0: number, v: number, raise: number, plinth: number, facing: number, hq: boolean) {
  const base = y0 + plinth, front = u + 0.055;
  if (plinth) piece(u + 0.02, y0, v, 0.3, plinth, 0.62, raise);
  if (hq && plinth) piece(u + 0.166, y0 + plinth - 0.008, v, 0.008, 0.008, 0.62, GOLD);
  piece(u, base, v, 0.11, 0.17, 0.26, raise);
  piece(u - 0.01, base + 0.17, v, 0.07, 0.07, 0.075, raise);
  // Two 7 mm chain runs from the shoulders (±75 mm) meet 85 mm lower at the pendant, just proud of the bust's face.
  const dv = 0.075, dy = 0.085, len = Math.hypot(dv, dy), tilt = Math.atan2(dv, dy);
  for (const side of [-1, 1]) {
    piece(front + 0.007, base + 0.165 - dy / 2 - len / 2, v + side * dv / 2, 0.007, len, 0.007, GOLD,
      new THREE.Quaternion().setFromAxisAngle(X, side * tilt));
  }
  piece(front + 0.008, base + 0.165 - dy - 0.03, v, 0.012, 0.024, 0.024, DIAMOND, cut(facing, 0));
}

/** A ring roll: a velvet roll on a plinth with stones set on gold bands (u at the roll's centre). */
function ringRoll(piece: ReturnType<typeof caseFrame>, u: number, y0: number, v: number, deck: number, raise: number,
  stones: number[], facing: number, hq: boolean) {
  piece(u, y0, v, 0.4, 0.07, 0.66, raise);
  if (hq) piece(u + 0.196, y0 + 0.062, v, 0.008, 0.008, 0.66, GOLD);
  const top = y0 + 0.07;
  piece(u, top, v, 0.14, 0.045, 0.54, deck);
  stones.forEach((stone, k) => {
    const dv = (k - (stones.length - 1) / 2) * 0.16;
    piece(u, top + 0.033, v + dv, 0.024, 0.018, 0.005, GOLD);
    piece(u, top + 0.047, v + dv, 0.013, 0.013, 0.013, stone, cut(facing));
  });
}

/** Watches on velvet pillows: a pillow, the head on its front face and (off the phone budget) the strap round the pillow. */
function watches(piece: ReturnType<typeof caseFrame>, u: number, y0: number, v: number, raise: number, offsets: number[], hq: boolean, k0: number) {
  offsets.forEach((dv, k) => {
    const navy = (k + k0) % 2 === 1;
    piece(u, y0, v + dv, 0.09, 0.075, 0.1, raise);
    if (hq) piece(u, y0 - 0.003, v + dv, 0.096, 0.081, 0.022, navy ? STRAP_STEEL : STRAP_LEATHER);
    piece(u + 0.051, y0, v + dv, 0.012, 0.075, 0.042, navy ? DIAL_NAVY : DIAL_IVORY);
  });
}

/** The builder's tenant plates (every sign page of the floor), as plan centres with their listing. */
function plates(store: THREE.Object3D, level: string) {
  const out: Array<{ x: number; z: number; listing: number }> = [];
  store.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || o.name !== `retail-tenant-signs-${level}` || !Array.isArray(o.userData.listings)) return;
    const pos = o.geometry.getAttribute("position"), c = new THREE.Vector3(), v = new THREE.Vector3();
    (o.userData.listings as number[]).forEach((listing, k) => {
      c.set(0, 0, 0);
      for (let j = 0; j < 6; j++) c.add(v.fromBufferAttribute(pos, k * 6 + j));
      c.divideScalar(6).applyMatrix4(o.matrixWorld);
      out.push({ x: c.x, z: c.z, listing });
    });
  });
  return out;
}

/**
 * Finds the floor's stock jewel and watch cases in the builder's display batch and returns the instances to drop
 * (each case's frame and contents, never its body) and the authored pieces to add in their place.
 */
export function jewelShowcases(display: THREE.InstancedMesh, store: THREE.Object3D, level: { level: string; y: number; categories: Array<string | null> }, hq: boolean) {
  const n = display.count, m = new THREE.Matrix4(), q = new THREE.Quaternion();
  const P: THREE.Vector3[] = [], S: THREE.Vector3[] = [], C: THREE.Color[] = [];
  for (let i = 0; i < n; i++) {
    display.getMatrixAt(i, m);
    const p = new THREE.Vector3(), s = new THREE.Vector3();
    m.decompose(p, q, s);
    const c = new THREE.Color();
    display.getColorAt(i, c);
    P.push(p); S.push(s); C.push(c);
  }
  const y = level.y, signs = plates(store, level.level);
  const listingAt = (x: number, z: number, reach: number) => {
    let best = reach, listing: number | undefined;
    for (const s of signs) { const d = Math.hypot(s.x - x, s.z - z); if (d < best) { best = d; listing = s.listing; } }
    return listing;
  };
  const skip = new Set<number>(), pieces: Array<[THREE.Matrix4, THREE.Color]> = [], cases: Showcase[] = [];
  const put: Put = (matrix, color) => { pieces.push([matrix, color]); };
  // Instance colours are Float32 linear values, never bit-equal to a double THREE.Color: match the tray's sRGB code.
  const TRAY = 0x382f38;
  for (let i = 0; i < n; i++) {
    const p = P[i]!, s = S[i]!, lift = p.y - y;
    // A bay's low vitrine (frontage-display.ts accessories case): body 1.18 × 0.54 m, front rail 0.59 m out at 0.94 m.
    if (near(lift, 0.27) && near(s.x, 1.18) && near(s.y, 0.54) && s.z > 1) {
      const rail = P.findIndex((r, k) => near(r.y - y, 0.94) && near(S[k]!.x, 0.032) && near(S[k]!.y, 0.026) &&
        near(S[k]!.z, s.z, 0.01) && near(r.z, p.z, 0.01) && near(Math.abs(r.x - p.x), 0.59, 0.01));
      if (rail < 0) continue;
      const facing = Math.sign(P[rail]!.x - p.x), listing = listingAt(p.x + facing * 0.924, p.z, 0.6);
      const kind = listing === undefined ? null : showcaseKind(level.categories[listing]);
      if (!kind) continue;
      const L = s.z;
      for (let k = 0; k < n; k++) {
        const r = P[k]!, h = r.y - y;
        if (k !== i && Math.abs(r.x - p.x) <= 0.62 && Math.abs(r.z - p.z) <= L / 2 + 0.03 && h >= 0.52 && h <= 0.97) skip.add(k);
      }
      cases.push({ listing: listing!, kind, form: "vitrine", x: p.x, z: p.z, facing, length: L });
      vitrine(caseFrame({ x: p.x, y, z: p.z, facing }, put), L, kind, listing!, facing, hq);
      continue;
    }
    // A watch/jewellery island's dark tray (frontage-display.ts islands): 0.94 × 0.08 m at 0.92 m.
    if (near(lift, 0.92) && near(s.x, 0.94) && near(s.y, 0.08) && C[i]!.getHex() === TRAY) {
      const post = P.findIndex((r, k) => near(S[k]!.x, 0.055) && near(S[k]!.z, 0.055) && near(Math.abs(r.x - p.x), 0.34, 0.01) &&
        Math.abs(r.z - p.z) < s.z / 2 + 0.1);
      if (post < 0) continue;
      const facing = Math.sign(P[post]!.x - p.x), listing = listingAt(p.x + facing * 0.424, p.z, 0.6);
      const kind = listing === undefined ? null : showcaseKind(level.categories[listing]);
      if (!kind) continue;
      // Its three slot sets (0.95–1.2 m over the tray); the end rails (24 mm square) stay.
      for (let k = 0; k < n; k++) {
        const r = P[k]!, h = r.y - y;
        if (Math.abs(r.x - p.x) <= 0.5 && Math.abs(r.z - p.z) <= s.z / 2 && h > 0.95 && h < 1.2 && !(near(S[k]!.y, 0.024) && near(S[k]!.z, 0.024))) skip.add(k);
      }
      skip.add(i);
      cases.push({ listing: listing!, kind, form: "island", x: p.x, z: p.z, facing, length: s.z + 0.08 });
      island(caseFrame({ x: p.x, y, z: p.z, facing }, put), s, kind, listing!, facing, hq);
    }
  }
  return { skip, pieces, cases };
}

/** A vitrine's champagne frame, velvet deck, glass-edge light and its three sets (u from the body's centre, 1.18 m deep). */
function vitrine(piece: ReturnType<typeof caseFrame>, L: number, kind: "jewel" | "watch", listing: number, facing: number, hq: boolean) {
  const family = listing % VELVET_DECK.length, deck = VELVET_DECK[family]!, raise = VELVET_RAISE[family]!;
  const champagne = new THREE.Color(0xb39b76);
  piece(0, 0.5275, 0, 1.18, 0.025, L, champagne);
  piece(0.59, 0.927, 0, 0.032, 0.026, L, champagne);
  for (const side of [-1, 1]) {
    piece(0, 0.927, side * (L / 2 - 0.02), 1.18, 0.026, 0.036, champagne);
    piece(0.59, 0.55, side * (L / 2 - 0.02), 0.036, 0.377, 0.036, champagne);
  }
  const y0 = 0.5645;
  piece(0, 0.5525, 0, 1.12, 0.012, L - 0.06, deck);
  // Warm light caught along the glass's front top edge, tucked under the rail.
  piece(0.565, 0.912, 0, 0.01, 0.008, L - 0.08, EDGE_LIT);
  if (hq) piece(0.552, y0, 0, 0.008, 0.006, L - 0.08, GOLD);
  for (let j = 0; j < 3; j++) {
    const v = (j - 1) * 0.97;
    if (kind === "watch") { watches(piece, -0.2, hq ? y0 + 0.05 : y0, v, raise, [-0.23, 0, 0.23], hq, j); if (hq) piece(-0.2, y0, v, 0.52, 0.05, 0.74, 0x3a261c); continue; }
    if (j === 1) {
      necklace(piece, -0.32, y0, v, raise, 0.06, facing, hq);
      piece(0.25, y0, v, 0.3, 0.025, 0.56, raise);
      const studs = hq ? [-0.21, -0.07, 0.07, 0.21] : [-0.14, 0.14];
      studs.forEach((dv, k) => piece(0.25, y0 + 0.025, v + dv, 0.016, 0.016, 0.016, k % 2 ? PEARL : DIAMOND, cut(facing)));
    } else {
      ringRoll(piece, -0.25, y0, v, deck, raise, [DIAMOND, j === 0 ? SAPPHIRE : PEARL, DIAMOND], facing, hq);
      if (hq) {
        piece(0.25, y0, v, 0.22, 0.02, 0.3, raise);
        piece(0.25, y0 + 0.02, v, 0.06, 0.012, 0.16, GOLD);
      }
    }
  }
}

/** An island's velvet tray and three sets over it (u from the island's centre). */
function island(piece: ReturnType<typeof caseFrame>, s: THREE.Vector3, kind: "jewel" | "watch", listing: number, facing: number, hq: boolean) {
  const family = listing % VELVET_DECK.length, deck = VELVET_DECK[family]!, raise = VELVET_RAISE[family]!, span = s.z + 0.08;
  piece(0, 0.88, 0, s.x, s.y, s.z, deck);
  const y0 = 0.96;
  for (let j = 0; j < 3; j++) {
    const v = (j - 1) * span * 0.3;
    if (kind === "watch") {
      watches(piece, 0.05, y0, v, raise, hq ? [-0.08, 0.08] : [0], hq, j);
      continue;
    }
    piece(-0.11, y0, v, 0.22, 0.08, 0.26, raise);
    piece(0.2, y0, v, 0.12, 0.04, 0.18, raise);
    piece(0.2, y0 + 0.047, v, 0.013, 0.013, 0.013, DIAMOND, cut(facing));
    if (hq) {
      piece(-0.12, y0 + 0.08, v, 0.05, 0.13, 0.06, raise);
      piece(-0.087, y0 + 0.13, v, 0.012, 0.024, 0.024, DIAMOND, cut(facing, 0));
      piece(0.2, y0 + 0.047, v + 0.06, 0.013, 0.013, 0.013, PEARL, cut(facing));
    }
  }
}

/**
 * The counter finish's showcase branch (counterMaterial in astraDepato.ts): velvet with a grazing nap sheen and a
 * softly lifted top, polished gold under the case's warm key light, stones with two smooth facet glints that fade
 * with distance (so a far or low-resolution view keeps a steady sparkle instead of flicker), and round watch dials
 * with a bezel, crystal glint and two hands that drop out once they fall under a pixel. `code` tests an exact
 * instance colour; it runs inside the finish where N, V, R, f, strip, roll, up, bounced, white, dist, rise, tall,
 * across, wide and face are defined.
 */
export function showcaseGLSL(code: (hex: number) => string) {
  const any = (list: readonly number[]) => list.map(code).join(" || ");
  return /* glsl */ `
        vec3 Lv = (.28+roll*up)*bounced;
        vec3 keyL = normalize(vec3(.25,1.,.35));
        float keyS = max(dot(R, keyL), 0.);
        if (tall > 0. && (${any([...VELVET_DECK, ...VELVET_RAISE])})) {
          float nv = abs(dot(N, V)), lift = max(N.y, 0.);
          c = albedo*Lv*(.62+.5*lift)+mix(albedo, vec3(.92,.8,.64), .45)*pow(1.-nv, 2.5)*.5;
        }
        if (tall > 0. && ${code(GOLD)}) {
          c = vec3(.42,.3,.12)*Lv*(.6+.4*max(N.y, 0.))+vec3(1.,.8,.46)*(.1+.85*pow(keyS, 20.)+.4*f+.18*strip);
        }
        float gem = ${code(DIAMOND)} ? 1. : ${code(PEARL)} ? 2. : ${code(SAPPHIRE)} ? 3. : 0.;
        if (tall > 0. && gem > .5) {
          float gemNear = mix(.35, 1., 1.-smoothstep(4., 12., dist));
          float g1 = pow(keyS, 18.)*gemNear, g2 = pow(max(dot(R, normalize(vec3(-.6,.7,-.3))), 0.), 10.)*gemNear;
          if (gem < 1.5) c = albedo*.32*Lv+vec3(1.,.9,.74)*g1*2.2+vec3(.8,.9,1.)*g2*.8+white*(.18+.5*f);
          else if (gem < 2.5) c = albedo*Lv*(.78+.22*max(N.y, 0.))+vec3(1.,.95,.88)*(.3*f+.35*pow(keyS, 6.));
          else c = albedo*Lv*.8+vec3(.75,.85,1.)*g1*1.4+white*(.06+.3*f);
        }
        float dialT = ${code(DIAL_IVORY)} ? 1. : ${code(DIAL_NAVY)} ? 2. : 0.;
        if (tall > 0. && dialT > .5) {
          bool ivoryDial = dialT < 1.5;
          vec3 strapC = ivoryDial ? vec3(.05,.032,.022) : vec3(.3,.31,.32)*(.7+.5*pow(keyS, 8.));
          vec3 dc = strapC*Lv;
          if (face > .5) {
            vec2 q = vec2(across*wide, rise-tall*.5);
            float r = wide*.5, d = length(q), a = max(fwidth(d), .0005);
            float inC = 1.-smoothstep(r-a, r+a, d), inF = 1.-smoothstep(r*.8-a, r*.8+a, d);
            vec3 bez = (ivoryDial ? vec3(.62,.46,.22) : vec3(.55,.56,.58))*Lv+vec3(1.,.86,.62)*(.3*f+.55*pow(keyS, 16.));
            vec3 fc = (ivoryDial ? vec3(.78,.74,.64) : vec3(.035,.05,.1))*Lv;
            // Hour hand toward ten, minute hand toward two; gone once a hand is narrower than a pixel.
            vec2 h1 = vec2(-.5,.866)*r*.45, h2 = vec2(.64,.77)*r*.7;
            float s1 = length(q-h1*clamp(dot(q,h1)/dot(h1,h1), 0., 1.)), s2 = length(q-h2*clamp(dot(q,h2)/dot(h2,h2), 0., 1.));
            float hands = (1.-smoothstep(.0012, .0012+a, min(s1, s2)))*(1.-smoothstep(.0015, .004, a));
            fc = mix(fc, ivoryDial ? vec3(.06,.05,.04) : vec3(.75,.72,.65)*Lv, hands);
            dc = mix(dc, bez, inC);
            dc = mix(dc, fc+white*(.06*f+.5*pow(keyS, 30.)), inF);
          }
          c = dc;
        }`;
}
