// Stair-kiosk lining (2026-12-17 JST). Inside an intact PLATEAU stair hut the first-person camera sees the backs of the
// facade's stylized windows. This GLSL, spliced after the facade's last contribution in createContextMaterial (facade
// branch only), relines only those back faces: enamel tile, dado, a quiet blue-green band, brushed aluminium and a warm
// soffit rim. It needs the facade scope (ctxN, ctxV, ctxEdge, ctxDetail, ctxHash, vCtxPos, vCtxN). Display only: no
// discard, alpha, vertex, uniform, texture or draw; no mark, text, door or view. Every exterior and street face is unchanged.
import { EXIT_KIOSKS } from "./exitKiosks.ts";
import { X25_MOUTH } from "./exit25_mouth.ts";
import type { EnuXY } from "./exit32_mouth.ts";

export type KioskEnvelope = {
  id: string; quad: readonly EnuXY[]; grow: number; band: number; top: number; h: number;
  y0: number; y1: number; cam: readonly [number, number]; dir: EnuXY; corners: boolean;
};
/** Lining only on walls this close to the camera (m along the wall normal): full to 1.0, none past 1.6. */
export const KIOSK_NEAR = [1.0, 1.6] as const;

const area = (q: readonly EnuXY[]) => q.reduce((s, [x, y], i) => { const [u, v] = q[(i + 1) % q.length]!; return s + x * v - u * y; }, 0) / 2;
const unit = ([x, y]: EnuXY): EnuXY => { const l = Math.hypot(x, y); return [x / l, y / l]; };
const convex = (q: readonly EnuXY[]) => q.every(([x, y], i) => {
  const [u, v] = q[(i + 1) % 4]!, [s, t] = q[(i + 2) % 4]!;
  return Math.sign((u - x) * (t - v) - (v - y) * (s - u)) === Math.sign(area(q));
});

/**
 * The five verified envelopes, CCW. x25: the street GLB's surveyed hut walls (X25_MOUTH.kiosk, roof 35.2), 0.15 m slack.
 * x11/x15/x17/x26: the PLATEAU outer ring, grown 0.75 m for LOD walls, lining height capped at 3.0 m (no roof survey).
 * dir: soft daylight lean toward the top step (x25: lower end → top step; others: the measured outward).
 */
export function kioskEnvelopes(): KioskEnvelope[] {
  const [a, b, c, d] = X25_MOUTH.inner as [EnuXY, EnuXY, EnuXY, EnuXY];
  const { top, lowerCeiling: low, kioskRoof: roof } = X25_MOUTH;
  const raw = [
    { id: "x25", quad: X25_MOUTH.kiosk, grow: 0.15, band: 0.25, top, low, h: roof - top, y1: roof + 0.05,
      dir: [c[0] + d[0] - a[0] - b[0], c[1] + d[1] - a[1] - b[1]] as EnuXY, corners: true },
    ...EXIT_KIOSKS.map(k => ({ id: k.id as string, quad: k.outer, grow: 0.75, band: 0.3, top: k.top, low: k.lowerCeiling, h: 3.0,
      y1: k.top + 3.6, dir: k.outward, corners: false })),
  ];
  return raw.filter(k => k.quad.length === 4 && [...k.quad.flat(), k.top, k.low, ...k.dir].every(Number.isFinite)
    && Math.abs(area(k.quad)) > 2 && Math.abs(area(k.quad)) < 40 && convex(k.quad) && k.low < k.top && k.top - k.low < 2
    && Math.hypot(...k.dir) > 0.5)
    .map(({ low, quad, ...k }) => ({ ...k, quad: area(quad) > 0 ? quad : [...quad].reverse(), y0: k.top - 0.25,
      cam: [low - 1.5, k.top + k.h] as const, dir: unit(k.dir) }));
}

const n = (x: number) => x.toFixed(4);
const v2 = ([x, y]: EnuXY) => `vec2( ${n(x)}, ${n(y)} )`;
const max4 = (s: string) => `max( max( ${s}.x, ${s}.y ), max( ${s}.z, ${s}.w ) )`;

/** One envelope: signed distance of fragment (klD) and camera (klE) to the outward edge planes, then the gates. */
function envelope(k: KioskEnvelope): string {
  const e = k.quad.map(([x, y], i) => { const [u, v] = k.quad[(i + 1) % 4]!, l = Math.hypot(u - x, v - y); return [(v - y) / l, (x - u) / l, ((v - y) * x + (x - u) * y) / l]; });
  const col = (j: number) => `vec4( ${e.map(r => n(r[j]!)).join(", ")} )`;
  const cor = k.corners ? `min( min( distance( klP, ${v2(k.quad[0]!)} ), distance( klP, ${v2(k.quad[1]!)} ) ), min( distance( klP, ${v2(k.quad[2]!)} ), distance( klP, ${v2(k.quad[3]!)} ) ) )` : "9.0";
  return `// ${k.id}
klD = klP.x * ${col(0)} + klP.y * ${col(1)} - ${col(2)};
klE = klQ.x * ${col(0)} + klQ.y * ${col(1)} - ${col(2)};
if ( klHit < 0.5 && ${max4("klD")} < ${n(k.grow)} && ${max4("klD")} > ${n(-k.band)} && ${max4("klE")} < ${n(k.grow)}
  && vCtxPos.y > ${n(k.y0)} && vCtxPos.y < ${n(k.y1)} && cameraPosition.y > ${n(k.cam[0])} && cameraPosition.y < ${n(k.cam[1])} ) {
  klHit = 1.0; klTop = ${n(k.top)}; klH = ${n(k.h)}; klO = ${v2(k.quad.reduce<EnuXY>((s, p) => [s[0] + p[0] / 4, s[1] + p[1] / 4], [0, 0]))}; klDir = ${v2(k.dir)}; klCor = ${cor};
}`;
}

/** GLSL statements for main(), after the facade's final line. Ends on a multiply, as the material contract expects. */
export function kioskLining(): string {
  return `// Stair-kiosk lining: back faces of the surveyed hut walls, near an interior camera. ENU = ( x, -z ), TP = y.
float klPatina = 0.0;
if ( !gl_FrontFacing && cameraPosition.y > 29.0 && cameraPosition.y < 37.0 ) {
vec2 klP = vec2( vCtxPos.x, - vCtxPos.z ), klQ = vec2( cameraPosition.x, - cameraPosition.z );
vec3 klN3 = gl_FrontFacing ? ctxN : - ctxN;
vec2 klN = vec2( klN3.x, - klN3.z ) / max( length( klN3.xz ), 0.0001 );
float klHit = 0.0, klTop = 0.0, klH = 2.9, klCor = 9.0;
vec2 klO = klP, klDir = klN;
vec4 klD, klE;
${kioskEnvelopes().map(envelope).join("\n")}
float klDepth = dot( klN, klP - klQ );
float klM = klHit * step( 0.0, dot( klN, klP - klO ) ) * ( 1.0 - smoothstep( 0.2, 0.35, abs( klN3.y ) ) ) * smoothstep( 0.0, 0.05, klDepth ) * ( 1.0 - smoothstep( ${n(KIOSK_NEAR[0])}, ${n(KIOSK_NEAR[1])}, klDepth ) );
// Wall frame: along the wall and height over the top step. 0.30 x 0.15 m enamel tiles over a 0.9 m dado.
float klA = dot( klP, vec2( - klN.y, klN.x ) ), klY = vCtxPos.y - klTop;
float klFine = ctxDetail( klA * 8.0 ) * ctxDetail( klY * 8.0 ), klSoft = ctxDetail( klA * 2.0 ) * ctxDetail( klY * 2.0 );
vec2 klT = vec2( mod( klA, 0.3 ), mod( klY - 0.95, 0.15 ) );
float klJ = min( min( klT.x, 0.3 - klT.x ), min( klT.y, 0.15 - klT.y ) );
// Double glaze joint: two 1.8 mm lines 5 mm apart up close, one soft joint further off, nothing once it would alias.
float klJoint = max( ( 1.0 - ctxEdge( 0.0009, abs( klJ - 0.0026 ) ) ) * klFine, ( 1.0 - ctxEdge( 0.0045, klJ ) ) * 0.45 * max( klSoft - klFine, 0.0 ) );
float klBead = ( 1.0 - ctxEdge( 0.0011, klJ ) ) * klFine;
float klDJ = abs( mod( klA + 0.45, 0.9 ) - 0.45 );
float klSkirt = 1.0 - ctxEdge( 0.08, klY ), klDado = ctxBand( 0.08, 0.9, klY ), klRail = ctxBand( 0.9, 0.95, klY );
float klBand = ctxBand( 1.5, 1.62, klY ), klTrim = ctxBand( klH - 0.2, klH - 0.17, klY ), klCove = ctxEdge( klH - 0.17, klY );
float klTile = max( ctxBand( 0.95, klH - 0.2, klY ) - klBand, 0.0 );
float klAlu = clamp( klRail + klTrim + ( 1.0 - ctxEdge( 0.05, klCor ) ) * ( 1.0 - klCove ), 0.0, 1.0 );
float klVar = ctxHash( vec2( floor( klA / 0.3 ), floor( ( klY - 0.95 ) / 0.15 ) ) ) - 0.5;
// Frosted daylight from the top-step side, soft and directional; the glaze tilts a little tile by tile.
vec3 klI = - klN3, klL = normalize( vec3( klDir.x, 0.8, - klDir.y ) );
vec3 klR = reflect( ctxV, klI );
klR.y += 0.05 * klVar * klTile * klSoft;
float klG = clamp( 0.5 + dot( klP - klO, klDir ) / 6.0, 0.0, 1.0 );
float klDiff = ( 0.8 + 0.14 * max( dot( klI, klL ), 0.0 ) ) * ( 0.9 + 0.14 * klG ) * ( 0.88 + 0.12 * smoothstep( 0.0, klH, klY ) );
vec3 klEnv = mix( vec3( 0.50, 0.46, 0.41 ), vec3( 0.84, 0.88, 0.90 ), smoothstep( -0.3, 0.5, klR.y ) );
float klSpec = pow( max( dot( klR, klL ), 0.0 ), 6.0 );
float klFr = 0.05 + 0.3 * pow( 1.0 - clamp( dot( - ctxV, klI ), 0.0, 1.0 ), 5.0 );
vec3 klBase = mix( vec3( 0.58, 0.58, 0.55 ) * ( 1.0 + 0.05 * klVar * klSoft ), vec3( 0.27, 0.40, 0.39 ), klBand );
klBase = mix( klBase, vec3( 0.36, 0.37, 0.35 ) * ( 1.0 - 0.12 * ( 1.0 - ctxEdge( 0.002, klDJ ) ) * klSoft ), klDado );
klBase = mix( klBase, vec3( 0.24, 0.24, 0.23 ), klSkirt ) * ( 1.0 - 0.34 * klJoint * ( klTile + klBand ) );
vec3 klCol = mix( klBase * klDiff, klEnv, klFr * ( 1.0 - klSkirt ) );
klCol += vec3( 0.86, 0.90, 0.92 ) * ( 0.16 * klSpec * max( 1.0 - klDado - klSkirt, 0.0 ) + 0.08 * klBead * ( klTile + klBand ) );
// Brushed aluminium rail, trim and corner returns: lit top edge, fine streaks only where they resolve.
vec3 klAluC = vec3( 0.60, 0.62, 0.64 ) * ( 0.72 + 0.36 * smoothstep( -0.25, 0.6, klR.y ) + 0.05 * ( ctxHash( vec2( floor( klY * 300.0 ), floor( klA * 4.0 ) ) ) - 0.5 ) * ctxDetail( klY * 12.0 ) );
klAluC = klAluC * ( 1.0 - klRail * ( 0.2 - 6.0 * clamp( klY - 0.9, 0.0, 0.05 ) ) ) + vec3( 0.90, 0.92, 0.94 ) * 0.4 * pow( max( dot( klR, klL ), 0.0 ), 14.0 );
klCol = mix( klCol, klAluC, klAlu );
// Warm soffit rim: a lit cove under the roof and a faint warm wash down the upper tiles.
klCol = mix( klCol, vec3( 0.92, 0.80, 0.64 ) * ( 0.55 + 0.25 * ctxEdge( klH - 0.06, klY ) ), klCove );
klCol += vec3( 1.0, 0.84, 0.64 ) * 0.12 * smoothstep( klH - 0.7, klH - 0.2, klY ) * ( 1.0 - klAlu ) * ( 1.0 - klCove );
// Wear: scuffed dado foot by 0.9 m panel, joints a touch greyer below 2 m.
float klWear = ( 0.06 * ( 1.0 - smoothstep( 0.0, 0.45, klY ) ) * ( 0.5 + ctxHash( vec2( floor( klA / 0.9 ), floor( klTop ) ) ) ) + 0.03 * klJoint * ( 1.0 - smoothstep( 0.9, 2.0, klY ) ) ) * ( 1.0 - klAlu );
outgoingLight = mix( outgoingLight, klCol, klM );
klPatina = klM * klWear;
}
outgoingLight *= 1.0 - klPatina;`;
}
