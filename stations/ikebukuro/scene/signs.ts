// Overhead wayfinding signs built from scene/signage.json (derived from the
// verified graph by pipeline/build_signage.py). GTEki's own sign style:
// charcoal panel, white type, exit numbers on yellow badges (the common
// Japanese exit colour convention). No operator logos or typefaces.
import type * as THREE_NS from "three";
import type { IdentityBoardTag } from "@gteki/scene-api";
import { cutRuns, faceSpans, leadCut, leadSlotKey, packShelves, runCanvasPx, sharePaddedRuns, splitSpan, type Run, type Slot, type Span } from "./sign-atlas.ts";

/** "none": a confirmation plate, the exit number on yellow with no direction (Ikebukuro Exit 35 fork, #2676). */
type Arrow = "up" | "left" | "right" | "none";

interface SignContent {
  /** Direction to take at the junction for everything in this block (default straight on). */
  arrow?: Arrow;
  /** `distanceM`: walking distance still to go from this sign (graph lengths, rounded; repeater signs only). */
  exits: { id: string; label: string; ja: string | null; en: string | null; distanceM?: number }[];
  gates: { id: string; ja: string | null; en: string | null; distanceM?: number }[];
  /** Named areas ahead (POIs of category "other": the area names as printed on the reference map), on place boards; one exit sign names a store its operator prints with the exit. */
  places?: { id: string; ja: string | null; en: string | null; distanceM?: number }[];
}

export interface IdentityBoard {
  id: string;
  anchor: { nodeId?: string; edgeId?: string };
  kind: "station-name" | "meeting-point";
  text: { ja: string; kana?: string; en: string; transfer?: string; location?: string; locationEn?: string; status?: string };
  sourceIds: string[];
  textVerification: "VERIFIED" | "APPROXIMATE";
  placement: "GTEki-authored, not a surveyed sign location";
  position: { x: number; y: number; z: number };
  facing: { x: number; y: number };
  widthM: number;
  heightM: number;
  ceilingZ: number;
  mount?: "ceiling" | "wall";
}

/** Conservative cap-height proxy (0.7 em), not measured glyph ink or a recognition study. */
export const IDENTITY_TYPE = { jaEm: 0.56, enEm: 0.40, cap: 0.7 } as const;
const IDENTITY_ART = { widthM: 3.4, heightM: 0.54 } as const;
/** Compact boards fit the same 3.4 m artwork by width, so a fixed 1.12 name filled only ~58% of the
 *  board width. The compact canvas is taller (0.82 m) so the enlarged name keeps the 1.12 layout's top
 *  margin; the extra height is empty panel, never a vertical stretch. */
const IDENTITY_ART_COMPACT = { widthM: 3.4, heightM: 0.82 } as const;

/** The artwork frame a board paints into: one 3.4 x 0.54 m face for wide/meeting boards, the same width
 *  with the taller name canvas for compact ones. */
export function identityArt(board: Pick<IdentityBoard, "kind" | "widthM">) {
  return board.kind === "meeting-point" || board.widthM > 2 ? IDENTITY_ART : IDENTITY_ART_COMPACT;
}

/** Largest name scale on a compact board: the name block fills 0.92 of the artwork width, and the kana
 *  em box keeps the top margin the 1.12 layout leaves on the 0.54 m artwork (0.0149 m). 1.7638 today,
 *  never below 1.12. One compact artwork is shared, so this is its scale on every compact board. */
export const COMPACT_NAME_SCALE = (() => {
  const h = IDENTITY_ART.heightM;
  const block = 2*h*IDENTITY_TYPE.jaEm + 9*0.56*h*IDENTITY_TYPE.enEm + 0.08; // jp + en + gap at scale 1
  const widthCap = 0.92*IDENTITY_ART.widthM/block;
  // Stack top above the artwork middle: shift (0.03) + kana centre (0.32 s) + half its em (0.15/2 s).
  const stackTop = (s: number) => (0.03 + (0.32 + 0.15/2)*s)*h;
  const margin = h/2 - stackTop(1.12);
  const heightCap = (IDENTITY_ART_COMPACT.heightM/2 - margin - 0.03*h) / ((0.32 + 0.15/2)*h);
  return Math.max(1.12, Math.min(widthCap, heightCap));
})();

export function identityTypography(board: IdentityBoard, nameScale = board.widthM > 2 ? 0.8 : COMPACT_NAME_SCALE, artHeightM = identityArt(board).heightM) {
  const artScale = Math.min(board.widthM / IDENTITY_ART.widthM, board.heightM / artHeightM);
  const jaM = IDENTITY_ART.heightM * IDENTITY_TYPE.jaEm * artScale * nameScale;
  const enM = IDENTITY_ART.heightM * IDENTITY_TYPE.enEm * artScale * nameScale;
  const kanaM = IDENTITY_ART.heightM * 0.15 * artScale * nameScale;
  const jpWidth = 2*jaM, enWidth = 9*0.56*enM, gap = 0.08*artScale*nameScale;
  const jaX = 0.5-(jpWidth+enWidth+gap)/2/board.widthM;
  const enX = jaX+(jpWidth+gap)/board.widthM;
  const y = (fraction: number) => 0.5+((fraction-0.5)*nameScale-(nameScale > 1 ? 0.03 : 0))*IDENTITY_ART.heightM*artScale/board.heightM;
  return { jaM, enM, kanaM, artScale, jaX, enX, jaY: y(0.43), enY: y(0.50), kanaY: y(0.18) };
}

export interface SignSpec extends SignContent {
  identity?: IdentityBoard;
  id: string;
  position: { x: number; y: number; z: number };
  facing: { x: number; y: number };
  /** Surveyed ceiling above the sign (ENU m), for presentation-only suspension. */
  ceilingZ?: number;
  /** Read when walking toward the junction: one block per turn taken there (left, straight on, right). */
  back?: SignContent[];
  /** Clear passage width at the sign (m); content is trimmed to fit. */
  maxWidthM?: number;
  /** Panel scale (< 1 only where a low ceiling leaves less than the full panel height). */
  scale?: number;
  /** "repeat": a repeater along a long passage (not at a junction); draws like any other sign.
   *  "place": a place-name board along a long passage (areas ahead and behind, with distances); drawn on a blue panel. */
  kind?: "repeat" | "place";
  /** Where the content comes from (graph edge, POIs, access fact); data only. */
  basis?: string[];
}

/** Fitted face dimensions in world metres, shared with the kit without measuring text again. */
export interface SignLayout {
  id: string;
  position: SignSpec["position"];
  facing: SignSpec["facing"];
  ceilingZ?: number;
  scale: number;
  widthM: number;
  heightM: number;
}

export const FONT = '"GTEki Sign JP","Hiragino Sans","Hiragino Kaku Gothic ProN","Noto Sans JP","Noto Sans CJK JP","Yu Gothic",system-ui,sans-serif';
const PX_PER_M = 300;
const H = 0.42;
const ATLAS_W = 4096; // atlas page side (px), lowered to the GPU's MAX_TEXTURE_SIZE where that is smaller
/** Phone tier ("low") paints faces at this fraction of full size (PX_PER_M x this, px/m). At 0.5 the English
 *  line and the "~N m" distance stopped reading at mid range, so it is back above 0.54 (0.56 read as well as 0.6 on an
 *  iPhone 15-size low-tier shoot at 6-10 m, GPU slot 2026-10-23: the render resolution, not the atlas, limits it); the faces can
 *  spill past one 4096 x 2048 page into a small overflow page (LOW_PAGE_HEIGHTS; scene/signage.test.ts holds the budget). */
export const LOW_TEXEL_SCALE = 0.56;
/** Phone tier page heights (px, pages 4096 wide): the first page, then an overflow page made only when the faces
 *  do not fit the first, as short as the rest allows. The phone tier never gets a 4096 x 4096 page. */
const LOW_PAGE_HEIGHTS = [2048, 1024];
/** Em (fraction of the face height) of the small lines: an exit's distance, a gate's or hall's English name and
 *  its distance. The Japanese name stays larger (gates 0.24, halls 0.3). */
export const SMALL_EM = 0.21;
/** Em of the 出口 / Exit caption before an exit's badges (were 0.2 / 0.15): 出口 stays larger than Exit. Centred at
 *  0.36 and 0.68 of the face height, 出口 spans about 0.23-0.49 and Exit 0.58-0.78, so they never touch. */
export const EXIT_JA_EM = 0.26;
export const EXIT_EN_EM = 0.2;
const GUTTER = 8; // px between faces; the gutter is panel colour so mip filtering never bleeds a foreign colour
/** Operator chips before gate names, keyed by POI id prefix: plain lettering on a line-colour square
 *  (GTEki style, no operator logo). Only operators with routable gates need an entry. */
const GATE_CHIPS: { prefix: string; text: string; bg: string }[] = [{ prefix: "jr-", text: "JR", bg: "#2e9e4f" }];

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

function drawArrow(g: CanvasRenderingContext2D, cx: number, cy: number, s: number, arrow: Arrow) {
  g.save();
  g.translate(cx, cy);
  g.rotate(arrow === "left" ? -Math.PI / 2 : arrow === "right" ? Math.PI / 2 : 0);
  g.fillStyle = "#ffffff";
  g.beginPath();
  g.moveTo(0, -s * 0.5);
  g.lineTo(s * 0.42, 0);
  g.lineTo(s * 0.14, 0);
  g.lineTo(s * 0.14, s * 0.5);
  g.lineTo(-s * 0.14, s * 0.5);
  g.lineTo(-s * 0.14, 0);
  g.lineTo(-s * 0.42, 0);
  g.closePath();
  g.fill();
  g.restore();
}

type Part = { w: number; draw: (g: CanvasRenderingContext2D, x: number) => void };

/** Panel colours. Direction signs are charcoal; place boards are a deeper blue so that the two kinds
 *  never read alike down a long passage. The atlas page background stays the charcoal gutter colour. */
type Theme = { panel: string; rule: string; divider: string };
const THEME_DIRECTION: Theme = { panel: "#1c222b", rule: "#2b3340", divider: "#4a5361" };
const THEME_PLACE: Theme = { panel: "#124a68", rule: "#2f7fa6", divider: "#5b93b3" };
/** The yellow of the exit badges, as a whole plate. */
const THEME_PLATE: Theme = { panel: "#ffd200", rule: "#ffd200", divider: "#151515" };

/** Original GTEki layout: two name columns above plain JR and Metro transfer rows.
 *  No operator colour, ring, badge, pictogram or copied sign composition. */
function paintIdentity(board: IdentityBoard, pxPerM: number, nameScale: number, transfers: boolean) {
  const c = document.createElement("canvas");
  c.width = Math.round(board.widthM * pxPerM);
  const fullHeight = Math.round(board.heightM * pxPerM);
  c.height = fullHeight;
  const g = c.getContext("2d", { willReadFrequently: true })!;
  // Paint in physical units, so pixel rounding never changes glyph aspect or metadata bounds.
  const w = board.widthM, h = board.heightM;
  g.setTransform(c.width/w, 0, 0, fullHeight/h, 0, 0);
  const type = identityTypography(board, nameScale);
  const bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  g.fillStyle = board.kind === "meeting-point" ? THEME_PLACE.panel : "#263d48";
  g.fillRect(0, 0, w, h);
  g.fillStyle = "#ffffff";
  g.textAlign = "left";
  g.textBaseline = "middle";
  const line = (text: string, x: number, y: number, em: number, weight = 500, name = false) => {
    let fontPx = h * em;
    g.font = `${weight} ${fontPx}px ${FONT}`;
    // Fit transfer/location rows by reducing both axes equally, never fillText's horizontal squeeze.
    if (!name) {
      fontPx *= Math.min(1, (1-x-0.04)*w / Math.max(1e-6, g.measureText(text).width));
      g.font = `${weight} ${fontPx}px ${FONT}`;
    }
    g.fillText(text, x * w, y * h);
    if (name) {
      const m = g.measureText(text);
      bounds.minX = Math.min(bounds.minX, x*w - (m.actualBoundingBoxLeft ?? 0));
      bounds.maxX = Math.max(bounds.maxX, x*w + (m.actualBoundingBoxRight ?? m.width));
      bounds.minY = Math.min(bounds.minY, y*h - (m.actualBoundingBoxAscent ?? fontPx/2));
      bounds.maxY = Math.max(bounds.maxY, y*h + (m.actualBoundingBoxDescent ?? fontPx/2));
    }
    return fontPx/h*board.heightM*IDENTITY_TYPE.cap;
  };
  const transferCapM: number[] = [];
  if (board.kind === "station-name") {
    line(board.text.ja, type.jaX, type.jaY, type.jaM/board.heightM, 700, true);
    line(board.text.kana!, type.enX, type.kanaY, type.kanaM/board.heightM, 500, true);
    line(board.text.en, type.enX, type.enY, type.enM/board.heightM, 600, true);
    if (transfers) {
      const rows = board.text.transfer!.split(" · ");
      // Keep the 1.12 layout's transfer rows in their 0.54 m frame: 0.13 em, 0.0027 m bottom margin,
      // 0.081 m interline. On the taller compact canvas they sit below the enlarged name instead.
      const em = 0.13*IDENTITY_ART.heightM/h;
      const lower = (h - 0.0027 - 0.13*IDENTITY_ART.heightM/2)/h;
      const upper = lower - 0.081/h;
      transferCapM.push(line(rows.slice(0, 3).join(" · "), 0.04, upper, em));
      transferCapM.push(line(rows.slice(3).join(" · "), 0.04, lower, em));
    }
  } else {
    line(board.text.ja, 0.04, 0.22, 0.25, 700, true);
    line(board.text.en, 0.38, 0.23, 0.16, 500, true);
    line(board.text.location!, 0.04, 0.49, 0.13);
    line(board.text.locationEn!, 0.04, 0.68, 0.105);
    line(board.text.status!, 0.04, 0.89, 0.10);
  }
  let canvas = c;
  if (!transfers && board.kind === "station-name") {
    canvas = document.createElement("canvas");
    canvas.width = c.width;
    // Retain every measured name glyph plus one texel; crop only the unused transfer band.
    canvas.height = Math.min(fullHeight, Math.max(Math.ceil(fullHeight*0.72), Math.ceil(bounds.maxY/h*fullHeight)+1));
    canvas.getContext("2d", { willReadFrequently: true })!.drawImage(c, 0, 0);
  }
  const croppedH = h*canvas.height/fullHeight;
  return { canvas, widthM: board.widthM, h: croppedH, centerY: (h-croppedH)/2, transferCapM, bg: board.kind === "meeting-point" ? THEME_PLACE.panel : "#263d48",
    nameRegion: { min: [(bounds.minX/w-0.5)*board.widthM, (0.5-bounds.maxY/h)*board.heightM],
      max: [(bounds.maxX/w-0.5)*board.widthM, (0.5-bounds.minY/h)*board.heightM] } };
}

/** "~140 m": the distance still to go, small type under an exit badge / after a gate's English name. */
const distLabel = (m: number) => `~${m} m`;

const FACE_H = Math.round(H * PX_PER_M), FACE_PAD = 22;
/** E5 fork (#2665): this board faces walkers from Central 2 before they turn, and a pillar hides its middle.
 *  Its front shows the right turn to Exit 35 first, from the board's left end, then Exit 34 straight on. */
const E5_APPROACH_SIGN = "sign-e_low-e_low__x34";
type FaceRun = Run & { lead: number; parts: Part[]; theme: Theme; head: { key: string; s: number } };

/** Lay out one sign face (one or more arrow blocks) without painting it: its runs (sign-atlas.ts), its width in
 *  whole px (clipped to a page less its gutters, as one canvas per face was) and its physical width in metres. */
function layoutFace(blocks: SignContent[], theme: Theme): { runs: FaceRun[]; px: number; widthM: number } {
  const h = FACE_H, pad = FACE_PAD;
  const perBlock = blocks.map((b, i) => [
    ...(i > 0 ? [{ w: 34, draw: (g: CanvasRenderingContext2D, x: number) => { g.fillStyle = theme.divider; g.fillRect(x + 15, 18, 4, h - 36); } }] : []),
    ...(b.arrow === "none" ? plateParts(b, h) : blockParts(b, h, pad)),
  ]);
  const px = Math.min(ATLAS_W - 2 * GUTTER, Math.ceil(perBlock.flat().reduce((s, p) => s + p.w, 0) + pad * 2));
  // The key is everything a run paints (what blockParts reads, after fitting), its theme and its place (edge pad or
  // divider); a front block is the whole SignSpec, so its id and position must stay out of the key.
  const key = (b: SignContent) => JSON.stringify([theme.panel, b.arrow ?? "up", b.exits, b.gates, b.places ?? []]);
  const runs = cutRuns(perBlock.map((parts, i) => ({ key: key(blocks[i]!), w: parts.reduce((s, p) => s + p.w, 0) })), pad)
    .map((r, i) => {
      // The head (pad or divider, arrow, 出口 / Exit caption) paints the same pixels on every run that starts this way.
      const b = blocks[i]!, lead = i ? 0 : pad, caption = b.exits.length > 0;
      // A plate has no head to share, so it is never cut.
      const s = b.arrow === "none" ? Infinity : leadCut(lead + perBlock[i]!.slice(0, (i ? 2 : 1) + (caption ? 1 : 0)).reduce((sum, p) => sum + p.w, 0), caption);
      return { ...r, lead, parts: perBlock[i]!, theme, head: { key: leadSlotKey(JSON.stringify([theme, lead, b.arrow ?? "up", caption, s]), r.w), s } };
    });
  return { runs, px, widthM: px / PX_PER_M };
}

/** Paint one run: the face's panel and top rule, then its parts from its lead (the edge pad on a first run). */
function paintRun(run: FaceRun) {
  const c = document.createElement("canvas");
  c.width = runCanvasPx(run.w);
  c.height = FACE_H;
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.fillStyle = run.theme.panel;
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = run.theme.rule;
  g.fillRect(0, 0, c.width, 6);
  let x = run.lead;
  for (const p of run.parts) {
    p.draw(g, x);
    x += p.w;
  }
  return c;
}

/** Fit a face by dropping English names before destinations from the fullest block. */
export function fitSignBlocks(blocks: SignContent[], widthOf: (blocks: SignContent[]) => number, maxW: number): SignContent[] {
  let b = blocks.map((x) => ({ ...x, exits: [...x.exits], gates: [...x.gates], ...(x.places ? { places: [...x.places] } : {}) }));
  const n = (x: SignContent) => x.exits.length + x.gates.length + (x.places?.length ?? 0);
  for (;;) {
    const width = widthOf(b);
    const fullest = [...b].sort((p, q) => n(q) - n(p))[0]!;
    if (width <= maxW || n(fullest) <= 1) return b;
    const named = [...fullest.gates].reverse().find((x) => x.en != null)
      ?? [...(fullest.places ?? [])].reverse().find((x) => x.en != null);
    if (named) {
      if (fullest.gates.includes(named)) fullest.gates[fullest.gates.indexOf(named)] = { ...named, en: null };
      else fullest.places![fullest.places!.indexOf(named)] = { ...named, en: null };
      continue;
    }
    if ((fullest.places?.length ?? 0) > 1) fullest.places!.pop();
    else if (fullest.gates.length > 1 || !fullest.exits.length) fullest.gates.pop();
    else if (fullest.exits.length > 1 || !fullest.gates.length) fullest.exits.pop();
    else fullest.gates.pop();
    b = b.filter((x) => n(x) > 0);
  }
}

function layoutFitted(blocks: SignContent[], maxW: number, theme: Theme = THEME_DIRECTION) {
  let result: ReturnType<typeof layoutFace>;
  fitSignBlocks(blocks, (b) => (result = layoutFace(b, theme)).widthM, maxW);
  return result!;
}

/** A confirmation plate: the exit numbers alone, dark on the yellow panel, without an arrow or a caption. */
function plateParts(spec: SignContent, h: number): Part[] {
  const measure = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
  const font = `700 ${Math.round(h * 0.66)}px ${FONT}`;
  measure.font = font;
  return spec.exits.map((e) => ({
    w: measure.measureText(e.label).width,
    draw: (g, x) => {
      g.fillStyle = "#151515";
      g.font = font;
      g.textAlign = "left";
      g.textBaseline = "middle";
      g.fillText(e.label, x, h / 2 + 3);
    },
  }));
}

function blockParts(spec: SignContent, h: number, pad: number): Part[] {
  const measure = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
  const badge = h - 2 * pad - 34;
  const parts: Part[] = [];
  const arrow = spec.arrow ?? "up";
  parts.push({ w: h * 0.62, draw: (g, x) => drawArrow(g, x + h * 0.31, h / 2, h * 0.58, arrow) });
  if (spec.exits.length) {
    measure.font = `600 ${Math.round(h * EXIT_JA_EM)}px ${FONT}`;
    const jaW = measure.measureText("出口").width;
    measure.font = `500 ${Math.round(h * EXIT_EN_EM)}px ${FONT}`;
    const lw = Math.max(jaW, measure.measureText("Exit").width + 4) + 18;
    parts.push({
      w: lw,
      draw: (g, x) => {
        g.fillStyle = "#ffffff";
        g.font = `600 ${Math.round(h * EXIT_JA_EM)}px ${FONT}`;
        g.textBaseline = "middle";
        g.fillText("出口", x, h * 0.36);
        g.font = `500 ${Math.round(h * EXIT_EN_EM)}px ${FONT}`;
        g.fillText("Exit", x + 4, h * 0.68);
      },
    });
    for (const e of spec.exits) {
      const bw = Math.max(badge, 30 + e.label.length * badge * 0.42);
      const dText = e.distanceM != null ? distLabel(e.distanceM) : null;
      let pw = bw;
      if (dText) {
        measure.font = `600 ${Math.round(h * SMALL_EM)}px ${FONT}`;
        pw = Math.max(bw, measure.measureText(dText).width + 8);
      }
      parts.push({
        w: pw + 12,
        draw: (g, x) => {
          const bx = x + (pw - bw) / 2;
          g.fillStyle = "#ffd200";
          roundRect(g, bx, (h - badge) / 2, bw, badge, 10);
          g.fill();
          g.fillStyle = "#151515";
          g.font = `700 ${Math.round(badge * 0.62)}px ${FONT}`;
          g.textAlign = "center";
          g.textBaseline = "middle";
          g.fillText(e.label, bx + bw / 2, h / 2 + 3);
          if (dText) {
            g.fillStyle = "#d6dde6";
            g.font = `600 ${Math.round(h * SMALL_EM)}px ${FONT}`;
            g.fillText(dText, x + pw / 2, h - 18);
          }
          g.textAlign = "left";
        },
      });
    }
  }
  for (const place of spec.places ?? []) {
    const ja = place.ja ?? "";
    const en = place.en ?? "";
    const dText = place.distanceM != null ? distLabel(place.distanceM) : null;
    measure.font = `700 ${Math.round(h * 0.3)}px ${FONT}`;
    const jaW = measure.measureText(ja).width;
    measure.font = `500 ${Math.round(h * SMALL_EM)}px ${FONT}`;
    const enW = measure.measureText(en).width;
    const dW = dText ? measure.measureText(dText).width : 0;
    const tw = Math.max(jaW, enW + (dText ? 16 + dW : 0)) + 36;
    parts.push({
      w: tw,
      draw: (g, x) => {
        g.textAlign = "left";
        g.textBaseline = "middle";
        g.fillStyle = "#ffffff";
        g.font = `700 ${Math.round(h * 0.3)}px ${FONT}`;
        g.fillText(ja, x + 14, h * 0.36);
        g.fillStyle = "#d6e8f2";
        g.font = `500 ${Math.round(h * SMALL_EM)}px ${FONT}`;
        g.fillText(en, x + 16, h * 0.73);
        if (dText) {
          g.fillStyle = "#ffd200";
          g.font = `600 ${Math.round(h * SMALL_EM)}px ${FONT}`;
          g.fillText(dText, x + 16 + enW + 16, h * 0.73);
        }
      },
    });
  }
  for (const gate of spec.gates) {
    const chip = GATE_CHIPS.find((c) => gate.id.startsWith(c.prefix));
    // The chip carries the operator, so the name drops a leading "JR " that would repeat it.
    const strip = (t: string) => (chip && t.startsWith(chip.text + " ") ? t.slice(chip.text.length + 1) : t);
    measure.font = `600 ${Math.round(h * 0.24)}px ${FONT}`;
    const ja = strip(gate.ja ?? "");
    const en = strip(gate.en ?? "");
    const cw = chip ? badge * 1.15 : 0;
    const off = chip ? cw + 12 : 0;
    const dText = gate.distanceM != null ? distLabel(gate.distanceM) : null;
    const enW = (measure.measureText(en).width * SMALL_EM) / 0.24;
    const dW = dText ? (measure.measureText(dText).width * SMALL_EM) / 0.24 : 0;
    const tw = Math.max(measure.measureText(ja).width, enW + (dText ? 14 + dW : 0)) + 30 + off;
    parts.push({
      w: tw,
      draw: (g, x) => {
        if (chip) {
          g.fillStyle = chip.bg;
          roundRect(g, x + 14, (h - badge) / 2, cw, badge, 10);
          g.fill();
          g.fillStyle = "#ffffff";
          g.font = `800 ${Math.round(badge * 0.5)}px ${FONT}`;
          g.textAlign = "center";
          g.textBaseline = "middle";
          g.fillText(chip.text, x + 14 + cw / 2, h / 2 + 2);
          g.textAlign = "left";
        }
        g.fillStyle = "#ffffff";
        g.textBaseline = "middle";
        g.font = `600 ${Math.round(h * 0.24)}px ${FONT}`;
        g.fillText(ja, x + 14 + off, h * 0.38);
        g.font = `500 ${Math.round(h * SMALL_EM)}px ${FONT}`;
        g.fillStyle = "#d6dde6";
        g.fillText(en, x + 16 + off, h * 0.72);
        if (dText) {
          g.fillStyle = "#ffd200";
          g.font = `600 ${Math.round(h * SMALL_EM)}px ${FONT}`;
          g.fillText(dText, x + 16 + off + enW + 14, h * 0.72);
        }
      },
    });
  }
  return parts;
}

type Piece = { c: HTMLCanvasElement; sx: number; sw: number; bg: string };
/** Pack pieces of run canvases (columns sx..sx+sw, all the same height) into as few atlas pages of side `side` px as
 *  fit (packShelves), drawn at `scale` (< 1 on low quality: same layout, fewer texels). A piece wider than a page is
 *  drawn narrower (fewer texels across, same size in the scene). Slots carry the drawn size for the UVs. `heights`
 *  caps each page's height in turn (the last cap repeats); without it every page may be `side` tall. */
function packAtlas(runs: Piece[], scale: number, side: number, heights?: number[]) {
  const dims = runs.map(({ c, sw }) => ({ w: Math.min(side - 2 * GUTTER, Math.ceil(sw * scale)), h: Math.round(c.height * scale) }));
  const { slots, pages: sizes, rowsUsed, rowsPerPage, rowH } = packShelves(dims, side, GUTTER, heights);
  const pages = sizes.map(({ w, h }) => {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const g = c.getContext("2d", { willReadFrequently: true })!;
    g.fillStyle = "#1c222b";
    g.fillRect(0, 0, c.width, c.height);
    g.imageSmoothingQuality = "high";
    return c;
  });
  runs.forEach(({ c, sx, sw, bg }, i) => {
    const s = slots[i]!;
    const g = pages[s.page]!.getContext("2d", { willReadFrequently: true })!;
    // Half the gutter around a run takes its own panel colour, so mip filtering never pulls a neighbour's in.
    g.fillStyle = bg;
    g.fillRect(s.x - GUTTER / 2, s.y - GUTTER / 2, s.w + GUTTER, s.h + GUTTER);
    g.drawImage(c, sx, 0, sw, c.height, s.x, s.y, s.w, s.h);
    // Pieces meet inside a face: repeat each piece's edge columns (panel and top rule) into its side gutters, so
    // filtering at a seam reads the piece's own edge and the rule stays unbroken.
    g.drawImage(c, sx, 0, 1, c.height, s.x - GUTTER / 2, s.y, GUTTER / 2, s.h);
    g.drawImage(c, sx + sw - 1, 0, 1, c.height, s.x + s.w, s.y, GUTTER / 2, s.h);
  });
  return { pages, slots, rowsPerPage, rowsUsed, rowH };
}

/** Separate, tightly cropped shelves. WebGL2 supports mipmaps on these non-power-of-two canvases. */
function packIdentity(art: ReturnType<typeof paintIdentity>[]) {
  if (!art.length) return { pages: [], slots: [] };
  const slots: { page: number; x: number; y: number; w: number; h: number }[] = [];
  let y = GUTTER;
  for (const a of art) {
    slots.push({ page: 0, x: GUTTER, y, w: a.canvas.width, h: a.canvas.height });
    y += a.canvas.height + GUTTER;
  }
  const page = document.createElement("canvas");
  page.width = Math.max(...art.map((a) => a.canvas.width)) + 2*GUTTER;
  page.height = y;
  const g = page.getContext("2d", { willReadFrequently: true })!;
  art.forEach((a, i) => {
    const s = slots[i]!;
    g.fillStyle = a.bg;
    g.fillRect(0, s.y-GUTTER/2, page.width, s.h+GUTTER);
    g.drawImage(a.canvas, s.x, s.y);
  });
  return { pages: [page], slots };
}

/** Concatenate indexed geometries (position, normal, optional uv) into one, after each one's matrix.
 *  Normals matter even with unlit materials: the GTAO post pass reads them. */
function merge(THREE: typeof THREE_NS, parts: { geo: THREE_NS.BufferGeometry; matrix: THREE_NS.Matrix4 }[], withUv: boolean) {
  const pos: number[] = [], normal: number[] = [], uv: number[] = [], index: number[] = [];
  for (const { geo, matrix } of parts) {
    geo.applyMatrix4(matrix);
    const base = pos.length / 3;
    pos.push(...(geo.getAttribute("position").array as Float32Array));
    normal.push(...(geo.getAttribute("normal").array as Float32Array));
    if (withUv) uv.push(...(geo.getAttribute("uv").array as Float32Array));
    const idx = geo.getIndex()!;
    for (let i = 0; i < idx.count; i++) index.push(base + idx.getX(i));
    geo.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute("normal", new THREE.Float32BufferAttribute(normal, 3));
  if (withUv) out.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  out.setIndex(index);
  out.computeBoundingSphere();
  return out;
}

/**
 * Build all signs as one group, positioned in the renderer frame via toRenderer.
 * Direction faces share the original atlas; identity art has one small texture and one merged face batch.
 */
export function buildSigns(
  THREE: typeof THREE_NS,
  specs: SignSpec[],
  toRenderer: (x: number, y: number, z: number) => THREE_NS.Vector3,
  anisotropy: number,
  texelScale = 1,
  maxTextureSize = ATLAS_W,
  frame?: { facePlaneM: number },
  identityBoards: IdentityBoard[] = [],
  ceilings?: THREE_NS.Mesh[],
  repairMounts = true,
) {
  const group = new THREE.Group();
  group.name = "ikebukuro_signs";
  // A direction face is drawn as its spans (one quad per run, runs shared through runByKey); an identity face is one quad of its art canvas.
  type Face = { id: string; side: "front" | "back"; scale: number; canvas?: HTMLCanvasElement; spans?: Span[]; px: { w: number; h: number };
    widthM: number; h: number; bg: string; local: THREE_NS.Matrix4; sign: THREE_NS.Matrix4; solid?: boolean };
  const runByKey = new Map<string, FaceRun>();
  const faces: Face[] = [];
  const identityFaces: Face[] = [];
  // Repeated text is painted once. Artwork is scaled uniformly inside each board's own aspect;
  // the remaining face area uses a solid-colour quad in the same batch, so no glyph is stretched.
  const artKey = (b: IdentityBoard) => b.kind === "meeting-point" ? "meeting-point" : b.widthM > 2 ? "wide" : "compact";
  const artByKey = new Map<string, ReturnType<typeof paintIdentity>>();
  for (const b of identityBoards) {
    const key = artKey(b);
    if (artByKey.has(key)) continue;
    // Compact boards magnify the same artwork less on screen; reserve density for the nearby wide panel.
    const lowDensity = key === "wide" ? 280 : key === "compact" ? 160 : 140;
    const density = Math.min(lowDensity*(texelScale < 1 ? 1 : 2), (maxTextureSize-2*GUTTER)/IDENTITY_ART.widthM);
    const art = identityArt(b);
    artByKey.set(key, paintIdentity({ ...b, widthM: art.widthM, heightM: art.heightM }, density, key === "compact" ? COMPACT_NAME_SCALE : key === "wide" ? 0.8 : 1, texelScale >= 1));
  }
  const layouts: SignLayout[] = [];
  const boxes: { geo: THREE_NS.BufferGeometry; matrix: THREE_NS.Matrix4 }[] = [];
  const mounts: typeof boxes = [];
  const missingCeiling: { id: string; side: number }[] = [];
  const ceilingRay = new THREE.Raycaster(undefined, new THREE.Vector3(0, 1, 0));
  const face = (content: SignContent[], maxW: number, theme: Theme) => {
    const fit = layoutFitted(content, maxW, theme);
    const widthM = Math.min(fit.widthM, maxW);
    const spans = faceSpans(fit.runs, fit.px);
    for (const r of fit.runs) if (!runByKey.has(r.key) && spans.some((p) => p.key === r.key)) runByKey.set(r.key, r);
    return { spans, px: { w: fit.px, h: FACE_H }, widthM, h: H * (widthM / fit.widthM), bg: theme.panel }; // last resort: scale a single item down
  };
  const allSpecs: SignSpec[] = [...specs, ...identityBoards.map((b) => ({
    id: b.id, position: b.position, facing: b.facing, ceilingZ: b.ceilingZ, exits: [], gates: [], identity: b,
  }))];
  for (const s of allSpecs) {
    const scale = s.scale ?? 1;
    const maxW = (s.maxWidthM ?? Infinity) / scale;
    const theme = s.kind === "place" ? THEME_PLACE : THEME_DIRECTION;
    const art = s.identity ? artByKey.get(artKey(s.identity))! : null;
    const artScale = s.identity ? Math.min(s.identity.widthM / IDENTITY_ART.widthM, s.identity.heightM / identityArt(s.identity).heightM) : 1;
    const identityFront = s.identity && art ? { ...art, px: { w: art.canvas.width, h: art.canvas.height }, widthM: s.identity.widthM, h: s.identity.heightM,
      nameRegion: { min: art.nameRegion.min.map((v) => v*artScale), max: art.nameRegion.max.map((v) => v*artScale) } } : null;
    const approach = s.id === E5_APPROACH_SIGN;
    // The back already names Exit 35 as a left turn; from the front the same turn is to the right.
    const turn: SignContent[] = approach ? s.back!.filter((b) => b.arrow === "left").map((b) => ({ ...b, arrow: "right" })) : [];
    const plate = s.arrow === "none";
    const front = identityFront ?? face([...turn, s], maxW, plate ? THEME_PLATE : theme);
    const backBlocks = (s.back ?? []).filter((b) => b.exits.length > 0 || b.gates.length > 0 || (b.places?.length ?? 0) > 0);
    const back = backBlocks.length ? face(backBlocks, maxW, theme) : null;
    const width = Math.max(front.widthM, back?.widthM ?? 0);
    // When the scene supplies ceiling geometry, the kit builds trim only. All suspension shares the batch below.
    if (!s.identity) layouts.push({ id: s.id, position: s.position, facing: s.facing, ceilingZ: ceilings ? undefined : s.ceilingZ, scale,
      widthM: width * scale, heightM: Math.max(front.h, back?.h ?? 0) * scale });
    // Plane faces +Z in local space; rotate so it faces the ENU 'facing' vector.
    const f = toRenderer(s.facing.x, s.facing.y, 0).sub(toRenderer(0, 0, 0));
    const yaw = Math.atan2(f.x, f.z);
    const signM = new THREE.Matrix4().compose(
      toRenderer(s.position.x, s.position.y, s.position.z),
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw),
      new THREE.Vector3(scale, scale, scale),
    );
    // A loaded kit supplies the trim. Its face plane is recessed at +-0.028 m (outer depth 0.08 m):
    // move faces 1 mm inside it and the backing another 1 mm behind, rather than covering the rim at +-0.041.
    // Offsets are world metres even for a scaled low-ceiling sign. Without a kit, keep the original box and face offsets.
    const useFrame = s.identity ? undefined : frame;
    const faceZ = useFrame ? (useFrame.facePlaneM - 0.001) / scale : 0.041;
    if (s.identity && identityFront) {
      const proxy = new THREE.Object3D();
      proxy.name = s.id;
      proxy.applyMatrix4(signM);
      // Metadata only: no Mesh/geometry, draw call, collider or walking surface.
      const tag: IdentityBoardTag = {
        front: [0, 0, 1],
        regions: [{ kind: "name",
          min: [identityFront.nameRegion.min[0]!, identityFront.nameRegion.min[1]!, faceZ - 0.002],
          max: [identityFront.nameRegion.max[0]!, identityFront.nameRegion.max[1]!, faceZ + 0.002] }],
      };
      proxy.userData = { gteki_role: "sign", gteki_identity: tag };
      group.add(proxy);
    }
    const housingH = s.identity ? front.h * (0.60 / 0.54) : useFrame ? H : H + 0.06;
    boxes.push({ geo: new THREE.BoxGeometry(useFrame ? width : width + 0.06, housingH,
      useFrame ? 2 * (faceZ - 0.001 / scale) : 0.08), matrix: signM });
    if (ceilings && s.identity?.mount !== "wall") {
      const top = (s.identity ? housingH : H + 0.06) * scale / 2;
      const surveyedY = repairMounts && s.ceilingZ != null
        ? toRenderer(s.position.x, s.position.y, s.ceilingZ).y
        : undefined;
      for (const side of [-1, 1]) {
        const anchor = new THREE.Vector3();
        let distance: number | undefined;
        // Some signs straddle a ceiling edge. Keep the support on its side of the housing.
        for (const offset of [width / 2 - 0.12, width / 6]) {
          anchor.set(side * offset, 0, 0).applyMatrix4(signM);
          ceilingRay.ray.origin.copy(anchor);
          const hit = ceilingRay.intersectObjects(ceilings, false)[0];
          // Allow local ceiling variation, but reject the floor above an opening.
          if (hit && (surveyedY === undefined || hit.point.y <= surveyedY + 0.5)) {
            distance = hit.distance;
            break;
          }
        }
        // Both rays failed. Keep the inward anchor and end the rod at the surveyed ceiling.
        if (distance === undefined && surveyedY !== undefined && surveyedY >= anchor.y + top) {
          distance = surveyedY - anchor.y;
        }
        if (distance === undefined) {
          missingCeiling.push({ id: s.id, side });
          continue;
        }
        const drop = distance - top;
        if (drop <= 0) continue; // The housing already meets the ceiling.
        const bracket = drop < 0.06;
        mounts.push({ geo: new THREE.BoxGeometry(bracket ? 0.06 : 0.03, drop, bracket ? 0.076 * scale : 0.03),
          matrix: new THREE.Matrix4().makeRotationY(yaw).setPosition(anchor.x, anchor.y + top + drop / 2, anchor.z) });
      }
    }
    const frontFace: Face = { ...front, id: s.id, side: "front", scale, local: new THREE.Matrix4().makeTranslation(approach || plate ? (front.widthM - width) / 2 : 0, 0, faceZ), sign: signM };
    if (art) {
      identityFaces.push({ ...frontFace, solid: true });
      identityFaces.push({ ...frontFace, widthM: art.widthM*artScale, h: art.h*artScale, local: new THREE.Matrix4().makeTranslation(0, art.centerY*artScale, faceZ+0.001) });
    } else faces.push(frontFace);
    if (back) faces.push({ ...back, id: s.id, side: "back", scale, local: new THREE.Matrix4().makeRotationY(Math.PI).setPosition(0, 0, -faceZ), sign: signM });
  }

  // Unlit: the station has no dynamic lights (baked lighting only).
  const housing = new THREE.MeshBasicMaterial({ color: 0x4f565f });
  group.add(new THREE.Mesh(merge(THREE, boxes, false), housing));
  if (mounts.length) {
    const suspension = new THREE.Mesh(merge(THREE, mounts, false), new THREE.MeshBasicMaterial({ color: 0x45484a }));
    suspension.name = "ikebukuro-sign-mounts";
    suspension.userData = { gteki_shadow: "none", missingCeiling };
    group.add(suspension);
  }

  // Below full resolution (the phone tier) pages are capped at LOW_PAGE_HEIGHTS; full resolution is unchanged.
  // Each distinct run is painted and packed once; every face that shows it maps its own quad onto that slot.
  const side = Math.min(ATLAS_W, maxTextureSize);
  sharePaddedRuns(runByKey, faces.flatMap(f => f.spans!), FACE_PAD, (side - 2 * GUTTER) / texelScale);
  // The phone tier also cuts each run after its head (splitSpan) and stores each distinct head once; the tail keeps
  // the run's key. Full resolution keeps whole runs, as before.
  const cut = (r: FaceRun) => (texelScale < 1 && r.head.s < runCanvasPx(r.w) ? r.head.s : 0);
  const pieces = new Map<string, Piece>();
  for (const [key, r] of runByKey) {
    const c = paintRun(r), s = cut(r), bg = r.theme.panel;
    if (s && !pieces.has(r.head.key)) pieces.set(r.head.key, { c, sx: 0, sw: s, bg });
    pieces.set(key, { c, sx: s, sw: c.width - s, bg });
  }
  const runKeys = [...pieces.keys()];
  const { pages, slots, rowsPerPage, rowsUsed, rowH } = packAtlas([...pieces.values()], texelScale, side, texelScale < 1 ? LOW_PAGE_HEIGHTS : undefined);
  const slotOf = new Map(runKeys.map((k, i) => [k, slots[i]!]));
  const packedIdentity = packIdentity([...artByKey.values()]);
  const textures: THREE_NS.Texture[] = [];
  /** x0..x1: the quad's share of its face width, left to right as painted; u: the share of the slot's width it shows. */
  type Quad = { fc: Face; slot: Slot; x0: number; x1: number; u: number };
  const addPage = (page: HTMLCanvasElement, quads: Quad[], pi: number, name: string) => {
    const tex = new THREE.CanvasTexture(page);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = anisotropy;
    textures.push(tex);
    const parts = quads.filter((q) => q.slot.page === pi).map(({ fc, slot, x0, x1, u }) => {
      const geo = new THREE.PlaneGeometry(fc.widthM, fc.h);
      // Neighbouring runs of a face share the same boundary value, so their quads meet without a crack.
      const pos = geo.getAttribute("position") as THREE_NS.BufferAttribute;
      for (let k = 0; k < pos.count; k++) pos.setX(k, (k % 2 ? x1 : x0) * fc.widthM - fc.widthM / 2);
      // Remap the plane's 0..1 UVs onto this quad's atlas rectangle (CanvasTexture flips Y).
      const u0 = (slot.x + (fc.solid ? 1 : 0)) / page.width, u1 = fc.solid ? u0 : (slot.x + slot.w * u) / page.width;
      const vTop = 1 - (slot.y + (fc.solid ? 1 : 0)) / page.height, vBot = fc.solid ? vTop : 1 - (slot.y + slot.h) / page.height;
      const uv = geo.getAttribute("uv") as THREE_NS.BufferAttribute;
      for (let k = 0; k < uv.count; k++) uv.setXY(k, u0 + uv.getX(k) * (u1 - u0), vBot + uv.getY(k) * (vTop - vBot));
      return { geo, matrix: fc.sign.clone().multiply(fc.local) };
    });
    // Internally lit sign face (unlit material, mild boost).
    const mat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
    mat.color.setScalar(1.1);
    const mesh = new THREE.Mesh(merge(THREE, parts, true), mat);
    mesh.name = name;
    group.add(mesh);
  };
  const runQuads = faces.flatMap((fc) => fc.spans!.flatMap((p) => {
    const r = runByKey.get(p.key)!;
    return splitSpan(p, cut(r), runCanvasPx(r.w), r.head.key).map((q) => ({ fc, slot: slotOf.get(q.key)!, x0: q.x0 / fc.px.w, x1: q.x1 / fc.px.w, u: q.u }));
  }));
  pages.forEach((page, pi) => addPage(page, runQuads, pi, `sign-faces-${pi}`));
  const artList = [...artByKey.values()];
  const identityQuads = identityFaces.map((fc) => ({ fc, slot: packedIdentity.slots[artList.findIndex((a) => a.canvas === fc.canvas)]!, x0: 0, x1: 1, u: 1 }));
  packedIdentity.pages.forEach((page, pi) => addPage(page, identityQuads, pi, "identity-faces"));
  // Face sizes (m, before the sign's own scale) for the QA probe's on-screen measurements; not read by the app.
  // `layouts` (one per sign) lets a look dresser place per-sign housings without splitting the merged boxes (#2204).
  group.userData = { gteki_role: "sign", layouts, faces: [...faces, ...identityFaces.filter((f) => !f.solid)].map((f) => ({ id: f.id, side: f.side, scale: f.scale, widthM: f.widthM, heightM: f.h, canvasPx: f.px })) };
  if (repairMounts) group.userData.missingCeiling = missingCeiling;

  return {
    group,
    layouts,
    /** Atlas page sizes (px), for tests and the harness: on the low tier at most one 4096 x 2048 page, plus a 4096 x <= 1024
     *  overflow page only when the runs need it. */
    pages: pages.map((p) => ({ w: p.width, h: p.height })),
    identityPages: packedIdentity.pages.map((p) => ({ w: p.width, h: p.height })),
    identityArt: artList.map((a) => ({ widthM: a.widthM, heightM: a.h, centerY: a.centerY, canvasPx: { w: a.canvas.width, h: a.canvas.height }, transferCapM: a.transferCapM })),
    /** Shelf rows used per page, rows each page holds at its cap, and the row pitch / gutter (px): how much budget is left;
     *  `runs` quads drawn from `slots` packed runs or run pieces (the reuse). */
    rows: { used: rowsUsed, perPage: rowsPerPage, rowH, gutter: GUTTER, runs: runQuads.length, slots: runKeys.length },
    dispose() {
      textures.forEach((t) => t.dispose());
      group.traverse((o) => {
        const m = o as THREE_NS.Mesh;
        if (m.isMesh) {
          m.geometry.dispose();
          (m.material as THREE_NS.Material).dispose();
        }
      });
    },
  };
}
