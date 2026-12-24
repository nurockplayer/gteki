// Ikebukuro preview (?next=1) shop strips: counters with painted display bays and shopkeeper slots along the Central,
// West Hall, South Passage and ALPA frontages. Split from kit_shops.ts so only the Ikebukuro scene bundles it; Shinjuku
// imports loadShopKit from kit_shops.ts and its cold open no longer carries this code.
import type * as THREE_NS from "three";
import type { StationScene } from "@gteki/scene-api";
import type { ShopkeeperPlacement } from "./crowd.ts";
import { mergeByMaterial } from "./kit.ts";
import { paintColouredFascia, type SignSlot } from "./kit_shops.ts";
import { FONT } from "./signs.ts";
type ThreeNS = typeof THREE_NS;

const DEG = Math.PI / 180;

const STRIP_BACKDROPS = {
  bakery: ["#ae8963", "#ffdfa5"],
  takeaway: ["#a49a81", "#fff0c9"],
  sweets: ["#b6857d", "#ffdfbc"],
  coffee: ["#9c886c", "#ffebba"],
  cookies: ["#ab8a6e", "#ffe5bd"],
  repair: ["#8d9287", "#fff0ce"],
  shoeKeys: ["#8d9287", "#fff0ce"],
  keysSeals: ["#959281", "#ffe9bd"],
  idPhoto: ["#9d8795", "#fff0d7"],
  flowers: ["#8a9a76", "#fff0c7"],
  cosmetics: ["#b68b9d", "#fff0dc"],
  books: ["#a18c78", "#ffebc9"],
  lottery: ["#ab766d", "#ffe8c0"],
  homeware: ["#9b9376", "#fff0ce"],
  legwear: ["#978598", "#ffebd7"],
  hairwear: ["#a49080", "#fff0d7"],
  eyewear: ["#829494", "#fff0cf"],
  jewelry: ["#9f7e6c", "#ffebba"],
  tea: ["#858f68", "#fff0bd"],
  onigiri: ["#a88970", "#fff1ce"],
  phone: ["#7e8999", "#fff3d9"],
  drugstore: ["#899b8b", "#fff5d8"],
  souvenirs: ["#ae856f", "#ffebc5"],
  bags: ["#a18d7d", "#ffeac0"],
  steamedBuns: ["#b18766", "#fff0cc"],
  coldDrinks: ["#8b9d91", "#fff2d3"],
  sandwiches: ["#a7946e", "#fff1c1"],
  stationery: ["#968d9c", "#fff0d8"],
  convenience: ["#a7946e", "#fff1c1"],
  apparel: ["#a49080", "#fff0d7"],
  pets: ["#9b9376", "#fff0ce"],
} as const;

interface ShopStrip {
  /** ENU position of the first bay's left edge, at floor height. */
  start: readonly [number, number, number];
  /** Y rotation of the frontage in renderer space, where the shop faces local +Z. */
  yawDeg: number;
  fascia?: readonly [bottom: number, top: number];
  endMenu?: boolean;
  counters: readonly { width: number; ja: string; en: string; accent: string; display: keyof typeof STRIP_BACKDROPS; keeper?: 0 | 1 }[];
}

// Paint into the existing rear panel. The two halves of each counter have
// different stock, behind the free-standing goods and the attendant.
function shopWall(g: CanvasRenderingContext2D, display: keyof typeof STRIP_BACKDROPS, variant: number, staffed: boolean) {
  const [shadow, light] = STRIP_BACKDROPS[display];
  const box = (x: number, y: number, w: number, h: number, colour: string | CanvasGradient) => {
    g.fillStyle = colour;
    g.fillRect(x,y,w,h);
  };
  const wash = g.createLinearGradient(0,0,0,320);
  wash.addColorStop(0, "#fff0ca"); wash.addColorStop(.22, light);
  wash.addColorStop(.72, shadow); wash.addColorStop(1, "#604839");
  box(0,0,256,320,wash);
  const flowers = display === "flowers", books = display === "books", beauty = display === "cosmetics";
  const cafe = display === "coffee", sweets = display === "sweets" || display === "cookies";
  const grocer = ["convenience", "takeaway", "sandwiches", "coldDrinks", "onigiri", "tea"].includes(display);
  const wood = flowers ? "#355448" : beauty ? "#97635c" : cafe ? "#382d29" : "#674332";
  const finish = flowers ? "#dde6bd" : beauty ? "#f9c9bf" : "#eac592";
  for (let x = 0; x < 256; x += 16) {
    box(x,0,1,320,"#3a20142d"); box(x+1,0,2,320,"#ffffff29");
  }
  for (const x of [0,244]) {
    box(x,0,12,320,wood); box(x+5,0,2,320,finish);
  }
  if (flowers) {
    // Trailing foliage behind the bouquets, with asymmetrical trails and a painted trellis.
    box(12,12,232,300,"#355543c9");
    for (let x=20;x<249;x+=17) box(x,10,3,300,"#f2cc8f55");
    for (const y of [34,125,216]) box(12,y,232,3,"#1b3025");
    for (let k=0;k<9;k++) {
      const h=44+((k*91+variant*37)%139);
      for (let y=10;y<h;y+=9) {
        const a=k*4.3+y*.059, x=21+k*26+7*Math.sin(a);
        box(x,y,1,12,"#bac276");
        g.fillStyle=["#789447","#35633d","#c6cb78","#528147"][(k+y)%4]!;
        g.beginPath();g.ellipse(x+(y%2 ? -5:5),y,5,10,y%2 ? .73:-.73,0,Math.PI*2);g.fill();
      }
    }
  } else if (books || cafe || grocer || beauty || sweets) {
    // Leave room for the actual menu plaques. Deep side rails bracket the niche.
    const top = books || beauty ? 15 : 101;
    const rows = books ? 4 : beauty ? 3 : 2;
    const pitch = books ? 62 : beauty ? 77 : 64;
    const palette = books ? ["#30485e","#e9c77c","#a74b31","#f4e9d3","#436859","#7c4c50"]
      : beauty || sweets ? ["#c97783","#f7e8c8","#95718a","#dcad72","#e4a293"]
      : ["#76523b","#a3472b","#f5da9d","#3e665a","#b88d55"];
    for (let row=0;row<rows;row++) {
      const y = top+row*pitch, base = y+pitch-6;
      const shelf = g.createLinearGradient(0,y,0,base);
      shelf.addColorStop(0,finish); shelf.addColorStop(.25,beauty ? "#d89276" : wood);
      shelf.addColorStop(1, beauty ? "#ad6863" : "#30231f");
      box(12,y,232,pitch,shelf);
      box(16,y,224,3,"#fff6d6");
      const n=books ? 22 : sweets ? 6 : 8;
      for (let j=0;j<n;j++) {
        const key=j*31+row*13+variant*17;
        const w=220/n, x=18+j*w;
        const h=(books ? 32 : sweets ? 16 : 21)+key%(beauty ? 25 : 16);
        const colour=palette[(books ? key : Math.floor(j/2)+variant+row)%palette.length]!;
        const inset=books ? .7 : 3;
        box(x+inset,base-h,w-inset*2,h,colour);
        box(x+inset,base-h,2,h,"#fffdeb61");
        box(x+w-inset-2,base-h,2,h,"#20170f60");
        box(x+inset+1,base-h+4,w-inset*2-2,books ? 2 : 6,"#fff3d4");
        box(x+inset+1,base-6,w-inset*2-2,2,"#5d342e8a");
        if (beauty || grocer || cafe) box(x+w*.31,base-h-5,w*.38,5,beauty ? "#ffe6a6" : "#3f312a");
        if (sweets) box(x+w*.47,base-h,3,h,"#fff1cd");
      }
      box(12,base,232,6,wood); box(12,base,232,2,finish);
      for (const x of [54,171]) box(x,base,17,5,"#fff6d9");
    }
  }
  if (staffed) {
    const shade=g.createLinearGradient(0,0,256,0);
    shade.addColorStop(0,"#24150700");shade.addColorStop(.5,"#241507aa");shade.addColorStop(1,"#24150700");
    box(0,0,256,320,shade);
  }
  const glow=g.createRadialGradient(128,-20,5,128,-20,160);
  glow.addColorStop(0,"#fff8cfba");glow.addColorStop(1,"#ffe4aa00");
  box(0,0,256,160,glow);
}

/** Two shallow display bays per counter, with one atlas and one frustum-culled batch per stretch. */
export function buildShopStrip(
  THREE: ThreeNS,
  strip: ShopStrip,
  toRenderer: (x: number, y: number, z: number) => THREE_NS.Vector3,
  low: boolean,
) {
  const cell = low ? 256 : 512;
  const canvas = document.createElement("canvas");
  canvas.width = cell * strip.counters.length;
  canvas.height = cell * (strip.endMenu ? 2 : 1.5);
  const g = canvas.getContext("2d")!;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.MeshBasicMaterial({ map: texture, toneMapped: false, transparent: true });
  const parts: { geometry: THREE_NS.BufferGeometry; material: THREE_NS.Material; matrix: THREE_NS.Matrix4 }[] = [];
  const glassParts: typeof parts = [];
  const shopBays: NonNullable<StationScene["shopBays"]>[number][] = [];
  const keepers: ShopkeeperPlacement[] = [];
  const yaw = strip.yawDeg * DEG;
  const matrix = new THREE.Matrix4().makeRotationY(yaw).setPosition(toRenderer(...strip.start));
  const add = (geometry: THREE_NS.BufferGeometry, x: number, y: number, z: number, slot: SignSlot, batch = parts, cabinet = false) => {
    geometry.translate(x, y, z);
    const uv = geometry.getAttribute("uv");
    // Keep the joinery's original face coordinates through atlas packing and the world-space merge.
    // Negative U distinguishes the goods, cards and translucent panes from the cabinet base.
    const panel = new THREE.BufferAttribute(new Float32Array(uv.count * 2), 2);
    for (let i = 0; i < uv.count; i++) {
      panel.setXY(i, cabinet ? uv.getX(i) : -1, uv.getY(i));
      uv.setXY(i, (slot.x + uv.getX(i) * slot.w) / canvas.width,
        1 - (slot.y + (1 - uv.getY(i)) * slot.h) / canvas.height);
    }
    geometry.setAttribute("uv1", panel);
    batch.push({ geometry, material, matrix });
  };
  const swatches = new Map<string, SignSlot>();
  const swatch = (colour: string) => {
    const existing = swatches.get(colour);
    if (existing) return existing;
    const x = swatches.size * 8, y = Math.round(cell * 1.4);
    g.fillStyle = colour;
    g.fillRect(x, y, 8, 8);
    const slot = { x: x + 4, y: y + 4, w: 0, h: 0 };
    swatches.set(colour, slot);
    return slot;
  };
  const box = (x: number, y: number, z: number, w: number, h: number, d: number, colour: string) =>
    add(new THREE.BoxGeometry(w, h, d), x, y, z, swatch(colour));
  const oval = (x: number, y: number, z: number, w: number, h: number, d: number, colour: string) =>
    add(new THREE.SphereGeometry(1, 12, 6).scale(w / 2, h / 2, d / 2), x, y, z, swatch(colour));
  // Sample translucent glass from the same atlas so the case and goods stay in the strip batch.
  const glass = swatch("rgba(203, 240, 242, 0.15)");
  const backZ = 0.182;
  const counterOffset = 0.49;
  const front = (z: number) => z + counterOffset;

  let left = 0;
  strip.counters.forEach((counter, i) => {
    const firstPart = parts.length, firstGlass = glassParts.length;
    const x = cell * i;
    const [shadow] = STRIP_BACKDROPS[counter.display];
    const fascia = { x, y: cell + 4, w: cell, h: cell * 0.25 - 8 };
    paintColouredFascia(g, fascia, counter, counter.display === "sweets");
    const label = (text: string, variant: number, cx: number, y: number, z: number, width: number, height: number, menu = false) => {
      const slot = { x: x + variant * cell / 2 + 2, y: cell * (menu ? 1.265 : 0.75), w: cell / 2 - 4, h: cell * (menu ? 0.12 : 0.2) };
      g.fillStyle = menu ? "#665045" : "#fff2d6";
      g.fillRect(slot.x, slot.y, slot.w, slot.h);
      g.fillStyle = menu ? "#fff0d0" : "#483832";
      g.font = `700 ${cell * (menu ? 0.082 : 0.105)}px ${FONT}`;
      g.fillText(text, slot.x + slot.w / 2, slot.y + slot.h / 2, slot.w * 0.88);
      add(new THREE.PlaneGeometry(width, height), cx, y, z, slot);
    };
    const bay = counter.width / 2;
    for (const variant of [0, 1]) {
      const centre = left + bay * (variant + 0.5);
      const width = bay - 0.11;
      const staffed = counter.keeper === variant;
      const origin = x + variant * cell / 2;
      g.save();
      g.translate(origin,0); g.scale(cell / 512,cell * .72 / 320);
      g.beginPath(); g.rect(0,0,256,320); g.clip();
      shopWall(g, counter.display, variant, staffed);
      g.restore();
      const display = { x: origin + 2, y: 2, w: cell / 2 - 4, h: cell * .72 - 4 };
      const goods = counter.display === "convenience" ? (variant ? "coldDrinks" : "sandwiches") : counter.display;
      if (staffed) keepers.push({ position: new THREE.Vector3(centre, 0, 0.365).applyMatrix4(matrix), yaw, accent: counter.accent });
      box(centre, 1.1, 0.08, bay - 0.024, 2.2, 0.2, "#c9b8a3");
      add(new THREE.PlaneGeometry(bay - 0.095, 1.12), centre, 1.14, backZ, display);
      for (const side of [-1, 1]) {
        box(centre + side * (bay / 2 - 0.04), 1.14, backZ + 0.07, 0.028, 1.12, 0.14, shadow);
      }
      box(centre, 1.67, backZ + 0.064, width, 0.042, 0.13, shadow);
      box(centre, 1.642, backZ + 0.095, width - 0.08, 0.018, 0.065, "#fff0c8");

      // Leave standing room between the backdrop and the cabinet in staffed bays.
      const cabinet = (top: number, faceZ: number, colour: string) => {
        const kick = 0.085;
        const rear = staffed ? 0.61 : backZ;
        const depth = front(faceZ) - rear;
        box(centre, kick / 2, rear + (depth - 0.045) / 2, width - 0.034, kick, depth - 0.045, "#867060");
        add(new THREE.BoxGeometry(width, top - kick, depth), centre, (top + kick) / 2, rear + depth / 2, swatch(colour), parts, true);
      };

      if (counter.display === "bakery") {
        cabinet(0.92, 0.315, variant ? "#aa7242" : "#80563b");
        for (const height of variant === 0 ? [0.94, 1.33] : [0.94]) {
          const offsetZ = height > 1 ? 0 : counterOffset;
          box(centre, height, 0.28 + offsetZ, width, 0.05, 0.20, "#ba8351");
          for (const side of [-1, 1]) box(centre + side * (width / 2 - 0.018), height + 0.04, 0.28 + offsetZ, 0.036, 0.07, 0.20, "#a66d43");
          box(centre, height + 0.033, 0.377 + offsetZ, width, 0.032, 0.018, "#dfa46b");
          const rolls = height > 1 || variant === 1;
          for (const offset of rolls ? [-0.17, 0, 0.17] : [-0.14, 0.14]) {
            const breadX = centre + offset;
            oval(breadX, height + 0.112, 0.30 + offsetZ, rolls ? 0.135 : 0.245, 0.14, 0.145, rolls ? "#df9a42" : "#b96c2b");
            for (const score of rolls ? [0] : [-0.055, 0, 0.055]) {
              add(new THREE.SphereGeometry(1, 8, 4).scale(0.011, 0.034, 0.014).rotateZ(-0.5),
                breadX + score, height + 0.154, 0.356 + offsetZ, swatch("#ffe1a1"));
            }
          }
        }
        if (variant === 1) label("焼きたて", 1, centre, 1.43, backZ + 0.012, 0.42, 0.18, true);
      } else if (counter.display === "takeaway") {
        cabinet(0.835, 0.368, variant ? "#7a523d" : "#46636c");
        label(variant === 0 ? "日替わり弁当" : "焼き魚弁当", variant, centre, 1.46, backZ + 0.012, 0.47, 0.18, true);
        box(centre, 0.85, front(0.278), width, 0.035, 0.204, "#b2d7dc");
        for (const [stack, offset] of (variant === 0 ? [-0.19, 0, 0.19] : [-0.18, 0.04]).entries()) {
          for (let level = 0; level < 3 - stack % 2; level++) {
            const y = 0.897 + level * 0.060;
            box(centre + offset, y, front(0.283), 0.157, 0.049, 0.148, "#634238");
            box(centre + offset, y + 0.022, front(0.283), 0.167, 0.016, 0.153, "#e5c79a");
            box(centre + offset, y + 0.025, front(0.348), 0.065, 0.033, 0.028, variant ? "#a6c7a0" : "#edaa88");
          }
        }
        for (const side of [-1, 1]) box(centre + side * (width / 2 - 0.014), 1.003, front(0.278), 0.028, 0.30, 0.2, "#9dc6ca");
        add(new THREE.PlaneGeometry(width, 0.29), centre, 1.01, front(0.38), glass, glassParts);
        box(centre, 1.156, front(0.278), width, 0.025, 0.204, "#d7f5f4");
        label(variant === 0 ? "¥680" : "¥820", variant, centre + 0.13, 1.155, front(0.383), 0.18, 0.09);
      } else if (counter.display === "sweets") {
        cabinet(0.98, 0.371, variant ? "#99566d" : "#724b53");
        label(variant === 0 ? "苺のケーキ" : "季節のタルト", variant, centre, 1.48, backZ + 0.012, 0.45, 0.17, true);
        box(centre, 0.995, front(0.277), width + 0.018, 0.04, 0.20, "#efd5bb");
        if (variant === 1) {
          box(centre, 1.033, front(0.28), 0.45, 0.038, 0.18, "#ebcaa2");
          for (const [dx, colour] of [[-0.14, "#ce5277"], [0, "#e7a751"], [0.14, "#b95a5f"]] as const) {
            add(new THREE.CylinderGeometry(0.060, 0.047, 0.055, 12), centre + dx, 1.074, front(0.28), swatch("#ba8047"));
            oval(centre + dx, 1.11, front(0.28), 0.102, 0.037, 0.10, colour);
          }
          continue;
        }
        const radius = 0.237;
        const domeX = centre;
        oval(domeX, 1.032, front(0.286), radius * 2.08, 0.032, 0.22, "#c6e4df");
        const cake = (y: number, h: number, rx: number, colour: string) =>
          add(new THREE.CylinderGeometry(rx, rx, h, 12).scale(1, 1, 0.53), domeX, y, front(0.286), swatch(colour));
        cake(1.086, 0.075, radius * 0.69, "#a75e4a");
        cake(1.144, 0.066, radius * 0.69, "#ffe5cb");
        for (const dx of [-0.065, 0.024, 0.081]) {
          oval(domeX + dx, 1.202, front(0.32), 0.05, 0.062, 0.05, "#d35970");
        }
        const domeHeight = 0.35;
        const dome = new THREE.SphereGeometry(1, 16, 8, 0, 2 * Math.PI, 0, Math.PI / 2);
        add(dome.scale(radius, domeHeight, 0.115), domeX, 1.044, front(0.285), glass, glassParts);
        const rim = new THREE.TorusGeometry(1, 0.031, 4, 16).rotateX(-Math.PI / 2);
        add(rim.scale(radius, 0.28, 0.115), domeX, 1.047, front(0.285), swatch("#def5ef"));
        const arch = new THREE.TorusGeometry(1, 0.025, 4, 12, Math.PI);
        add(arch.scale(radius, domeHeight, 0.26), domeX, 1.044, front(0.285), swatch("#def5ef"));
        oval(domeX, 1.061 + domeHeight, front(0.285), 0.062, 0.047, 0.051, "#def5ef");
      } else if (counter.display === "coffee") {
        cabinet(0.92, 0.35, "#526247");
        label(variant === 0 ? "珈琲" : "カフェラテ", variant, centre, 1.46, backZ + 0.012, 0.43, 0.17, true);
        box(centre, 0.94, front(0.269), width, 0.04, 0.21, "#ad825a");
        if (variant === 0) {
          for (const dx of [-0.15, 0.05]) {
            add(new THREE.CylinderGeometry(0.052, 0.036, 0.13, 10), centre + dx, 1.025, front(0.293), swatch("#fff6dd"));
            add(new THREE.CylinderGeometry(.049, .044, .043, 10), centre + dx, 1.021, front(.293), swatch("#ad825a"));
            add(new THREE.CylinderGeometry(0.055, 0.054, 0.024, 10), centre + dx, 1.093, front(0.293), swatch("#543a2c"));
          }
        } else {
          box(centre, 1.13, front(0.275), 0.44, 0.34, 0.19, "#416364");
          box(centre, 1.08, front(0.373), 0.31, 0.14, 0.012, "#2f3a39");
          box(centre, 1.21, front(0.375), 0.31, 0.047, 0.012, "#e1d0b2");
          for (const dx of [-.105, -.035, .035, .105]) {
            box(centre + dx, 1.21, front(.383), .042, .024, .008, dx < 0 ? "#543a2c" : "#416364");
          }
          box(centre, 1.016, front(.411), .30, .019, .089, "#e1d0b2");
          box(centre, 1.145, front(.409), .082, .022, .075, "#e1d0b2");
          add(new THREE.CylinderGeometry(.015, .01, .022, 8), centre, 1.125, front(.416), swatch("#2f3a39"));
          add(new THREE.CylinderGeometry(.042, .034, .081, 10), centre, 1.067, front(.416), swatch("#fff6dd"));
        }
      } else if (counter.display === "cookies") {
        cabinet(0.91, 0.35, "#825c43");
        label(variant === 0 ? "焼きクッキー" : "詰め合わせ", variant, centre, 1.46, backZ + 0.012, 0.52, 0.18, true);
        box(centre, 0.93, front(0.269), width, 0.04, 0.21, "#e1bd88");
        for (const dx of (variant ? [-0.16, 0.16] : [-0.24, 0, 0.24])) {
          for (const y of (variant ? [1.012, 1.13] : [0.974, 1.027, 1.08])) {
            box(centre + dx, y, front(0.289), variant ? 0.28 : 0.18, variant ? 0.11 : 0.051, 0.15, variant === 0 ? "#daa759" : "#bd7355");
            box(centre + dx, y + 0.004, front(0.365), 0.038, 0.053, 0.006, "#fff1ca");
          }
        }
      } else if (counter.display === "flowers") {
        cabinet(0.59, 0.35, "#536758");
        box(centre, 0.61, front(0.275), width, 0.04, 0.20, "#94775b");
        if (variant === 0) box(centre, 0.88, backZ + 0.17, width, 0.05, 0.30, "#aa8e6e");
        const bouquets = variant === 0
          ? [[-0.17, 0.63, front(0.28), "#e78592"], [0.17, 0.905, backZ + 0.20, "#fff3cc"]] as const
          : [[0, 0.63, front(0.27), "#a875c8"]] as const;
        for (const [dx, y, z, colour] of bouquets) {
          const x = centre + dx;
          add(new THREE.CylinderGeometry(variant ? 0.23 : 0.135, 0.10, variant ? 0.34 : 0.22, 10),
            x, y + (variant ? 0.17 : 0.11), z, swatch(variant ? "#bc9767" : "#65827b"));
          const stems: readonly [number, number][] = variant
            ? [[-0.16, 0.51], [-0.08, 0.63], [0, 0.69], [0.09, 0.64], [0.16, 0.52]]
            : [[-0.078, 0.45], [0, 0.55], [0.080, 0.48]];
          const rim = variant ? .23 : .135;
          add(new THREE.CylinderGeometry(rim+.004,rim,.018,12),x,y+(variant ? .34 : .22),z,swatch("#e2bc81"));
          for (const [j,[stemX, height]] of stems.entries()) {
            const length=height-.12, tilt=Math.atan2(stemX*.7,length);
            add(new THREE.BoxGeometry(.009,Math.hypot(length,stemX*.7),.009).rotateZ(-tilt),
              x+stemX*.65,y+height/2+.06,z,swatch("#4c6c39"));
            for (const side of [-1,1]) {
              const leaf = new THREE.SphereGeometry(1,6,3).scale(.025,.071,.013).rotateZ(-side*.78);
              add(leaf,x+stemX*.79+side*.036,y+height-.105+(side+j%2)*.018,z+.013,swatch(side>0?"#6e943f":"#416339"));
            }
            for (let petal = 0; petal < 5; petal++) {
              const a = petal * 2 * Math.PI / 5;
              const petalGeometry = new THREE.SphereGeometry(1,7,4).scale(.041,.024,.026).rotateZ(a);
              add(petalGeometry,x+stemX+Math.cos(a)*.035,y+height+Math.sin(a)*.035,z+.013,
                swatch((j+petal)%4 ? colour : "#ffe2d1"));
            }
            oval(x + stemX, y + height, z + 0.041, 0.041, 0.039, 0.029, "#bc8042");
          }
        }
      } else if (counter.display === "cosmetics") {
        cabinet(0.79, 0.35, variant ? "#84617f" : "#b68e9c");
        box(centre, 0.811, front(0.264), width, 0.045, 0.234, "#f2dccf");
        box(centre, 1.006, backZ + 0.33, width - 0.09, 0.052, 0.22, "#ebc6bd");
        if (variant === 1) {
          box(centre, 1.31, backZ + 0.14, width - 0.12, 0.05, 0.22, "#e9c9b9");
          for (const [dx, height, colour] of [[-0.31, 0.18, "#d2849a"], [-0.11, 0.23, "#e4b77c"], [0.11, 0.15, "#90577c"], [0.31, 0.20, "#b9a0c2"]] as const) {
            for (const [y, z] of [[1.03, backZ + 0.33], [1.335, backZ + 0.14]] as const) {
              box(centre + dx, y + height / 2, z, 0.16, height, 0.11, colour);
              box(centre + dx, y + height * 0.6, z + 0.056, 0.11, 0.036, 0.002, "#fff2dd");
            }
          }
          continue;
        }
        add(new THREE.CircleGeometry(0.207, 24), centre, 1.418, backZ + 0.038, swatch("#a5866d"));
        add(new THREE.CircleGeometry(0.187, 24), centre, 1.418, backZ + 0.041, swatch("#ceecea"));
        add(new THREE.PlaneGeometry(0.026, 0.31).rotateZ(-0.38),
          centre + 0.013, 1.422, backZ + 0.043, swatch("#edf7ee"));
        for (const [dx, colour] of [[-0.23, "#ce838f"], [0, "#e1b062"], [0.23, "#9f83af"]] as const) {
          box(centre + dx, 1.113, backZ + 0.34, 0.105, 0.157, 0.085, colour);
          box(centre + dx, 1.124, backZ + 0.383, 0.063, 0.058, 0.006, "#fff2dd");
          box(centre + dx, 1.211, backZ + 0.34, 0.056, 0.043, 0.052, "#b29a76");
          add(new THREE.CylinderGeometry(0.032, 0.033, 0.09, 8),
            centre + dx, 0.879, front(0.293), swatch("#6b4053"));
          add(new THREE.CylinderGeometry(0.024, 0.025, 0.045, 8),
            centre + dx, 0.944, front(0.293), swatch(colour));
        }
      } else if (counter.display === "books") {
        cabinet(0.73, 0.35, "#6b635e");
        box(centre, 0.766, front(0.273), width, 0.073, 0.207, "#a97551");
        const shelves: [number, number][] = [[0.806, front(0.28)]];
        if (!staffed) {
          box(centre, 1.067, backZ + 0.20, width, 0.055, 0.32, "#c39468");
          shelves.push([1.101, backZ + 0.26]);
        }
        for (const [shelf, z] of shelves) {
          if (variant === 1 && shelf < 1) {
            for (const [dx, colour] of [[-0.22, "#74608f"], [0.22, "#9b5c70"]] as const) {
              for (const y of [0.83, 0.87, 0.91]) {
                box(centre + dx, y, z, 0.28, 0.031, 0.18, "#f4dfb8");
                box(centre + dx, y + 0.017, z, 0.29, 0.007, 0.19, colour);
              }
            }
            continue;
          }
          for (const [i, colour] of (variant === 0 ? ["#416782", "#b9694c", "#668854"] : ["#9b5c70", "#74608f", "#b18853"]).entries()) {
            const x = centre + (i - 1) * 0.244;
            const h = 0.244 + i * 0.025;
            const y = shelf + h / 2;
            add(new THREE.BoxGeometry(0.172, h, 0.063).rotateX(-0.29), x, y, z, swatch("#f4dfb8"));
            add(new THREE.BoxGeometry(0.184, h + 0.012, 0.019).rotateX(-0.29), x, y + 0.009, z + 0.031, swatch(colour));
            add(new THREE.PlaneGeometry(0.114, 0.035).rotateX(-0.29),
              x, y + 0.056, z + 0.031, swatch("#faeacb"));
          }
        }
      } else if (counter.display === "lottery") {
        cabinet(0.94, 0.35, "#813c3c");
        box(centre, 0.955, front(0.26), width, 0.038, 0.23, "#c58e72");
        label(variant ? "スクラッチ" : "宝くじ", variant, centre, 1.42, backZ + 0.026, width - 0.13, 0.28);
        for (const dx of (variant ? [-0.20, 0, 0.20] : [-0.13, 0.13])) {
          const w = variant ? 0.16 : 0.22;
          add(new THREE.BoxGeometry(w, 0.14, 0.034).rotateX(-0.40), centre + dx, 1.025, front(0.29),
            swatch(variant ? "#b88459" : "#eee0b8"));
          for (const dy of [-0.03, 0.02]) {
            add(new THREE.PlaneGeometry(w - 0.07, 0.016).rotateX(-0.40),
              centre + dx, 1.026 + dy, front(0.309) - 0.42 * dy, swatch(variant ? "#f1d597" : "#9a4d55"));
          }
        }
      } else if (counter.display === "homeware") {
        cabinet(0.73, 0.35, "#74775c");
        box(centre, 0.75, front(0.263), width, 0.045, 0.235, "#c39769");
        box(centre, 1.10, backZ + 0.15, width, 0.038, 0.28, "#b18c63");
        for (const [y, z] of [[0.78, front(0.27)], [1.123, backZ + 0.19]] as const) {
          if (variant === 0) {
            for (const [dx, colour] of [[-0.18, "#477f7c"], [0.16, "#d78557"]] as const) {
              add(new THREE.CylinderGeometry(0.097, 0.066, 0.14, 12, 1, true),
                centre + dx, y + 0.07, z, swatch(colour));
              add(new THREE.TorusGeometry(0.091, 0.009, 4, 12).rotateX(Math.PI / 2),
                centre + dx, y + 0.14, z, swatch("#f1dcab"));
            }
          } else {
            box(centre, y + 0.061, z, 0.42, 0.123, 0.17, "#ae8056");
            for (const dy of [0.025, 0.062, 0.10]) box(centre, y + dy, z, 0.426, 0.018, 0.178, "#d7af75");
            box(centre, y + 0.133, z, 0.435, 0.027, 0.18, "#ebc388");
          }
        }
      } else if (counter.display === "legwear") {
        cabinet(0.75, 0.35, "#65566f");
        box(centre, 0.771, front(0.263), width, 0.044, 0.235, "#a8899e");
        box(centre, 1.52, backZ + 0.08, width - 0.09, 0.021, 0.026, "#9a7566");
        for (const [i, colour] of (variant ? ["#405469", "#875666"] : ["#bd6466", "#65938f", "#c38d45"]).entries()) {
          const x = centre + (i - (variant ? 0.5 : 1)) * 0.18;
          const length = variant ? 0.37 : 0.20;
          const z = backZ + 0.09;
          box(x, 1.48, z, 0.035, 0.07, 0.02, "#e1cda9");
          box(x, 1.45 - length / 2, z, 0.076, length, 0.03, colour);
          box(x + 0.025, 1.445 - length, z, 0.127, 0.05, 0.03, colour);
          box(x, 1.42, z + 0.009, 0.078, 0.029, 0.018, "#f2d8a9");
          box(x, 0.82, front(0.27), 0.13, 0.053, 0.13, colour);
          box(x, 0.826, front(0.27), 0.033, 0.058, 0.137, "#f5e3c5");
        }
      } else if (counter.display === "hairwear") {
        cabinet(0.84, 0.35, "#6b6d83");
        box(centre, 0.858, front(0.259), width, 0.04, 0.23, "#bd9c8b");
        box(centre, 1.28, backZ + 0.036, width - 0.09, 0.48, 0.04, "#e2cbb4");
        for (const [i, colour] of (variant ? ["#718e99", "#b66760"] : ["#6f415e", "#ab7466", "#586986"]).entries()) {
          const x = centre + (i - (variant ? 0.5 : 1)) * (variant ? 0.28 : 0.19);
          for (const [y, z] of [[1.29, backZ + 0.08], [0.94, front(0.29)]] as const) {
            if (variant === 0) {
              add(new THREE.BoxGeometry(0.16, 0.046, 0.048).rotateZ(0.3), x, y, z, swatch(colour));
              for (const dx of [-0.045, 0, 0.045]) oval(x + dx, y + dx * 0.3, z + 0.027, 0.029, 0.029, 0.018, "#f5d39c");
            } else {
              for (const side of [-1, 1]) oval(x + side * 0.052, y, z, 0.11, 0.11, 0.048, colour);
              box(x, y, z + 0.013, 0.046, 0.073, 0.043, colour);
            }
          }
        }
      } else if (counter.display === "eyewear") {
        cabinet(0.77, 0.35, "#4e6668");
        box(centre, 0.795, front(0.265), width, 0.044, 0.229, "#bcbca8");
        for (const [y, z] of [[0.82, front(0.30)], [1.09, backZ + 0.21], [1.35, backZ + 0.19]] as const) {
          box(centre, y, z - 0.05, width - 0.07, 0.029, 0.16, "#d9ceb0");
          for (const dx of [-0.22, 0, 0.22]) {
            for (const side of [-1, 1]) {
              add(new THREE.TorusGeometry(0.043, 0.007, 4, 12).scale(1, 0.72, 1),
                centre + dx + side * 0.05, y + 0.053, z, swatch(variant ? "#684633" : "#384c58"));
              if (variant) add(new THREE.CircleGeometry(0.039, 12).scale(1, 0.72, 1),
                centre + dx + side * 0.05, y + 0.053, z - 0.004, swatch("#514852"));
            }
            box(centre + dx, y + 0.06, z, 0.025, 0.012, 0.013, "#ac8956");
          }
        }
      } else if (counter.display === "jewelry") {
        cabinet(0.88, 0.35, "#5b474f");
        box(centre, 0.90, front(0.265), width, 0.044, 0.23, "#c1a68d");
        if (variant === 0) {
          for (const dx of [-0.19, 0.19]) {
            add(new THREE.CylinderGeometry(0.074, 0.15, 0.32, 12).scale(1, 1, 0.43),
              centre + dx, 1.083, front(0.257), swatch("#493e45"));
            add(new THREE.TorusGeometry(0.099, 0.008, 4, 16, Math.PI).rotateZ(Math.PI).scale(1, 1.18, 1),
              centre + dx, 1.169, front(0.317), swatch("#e5bd6c"));
            oval(centre + dx, 1.051, front(0.323), 0.044, 0.055, 0.02, "#f2db9e");
          }
        } else {
          box(centre, 1.10, backZ + 0.20, width - 0.07, 0.039, 0.30, "#ae9076");
          for (const [y, z] of [[0.93, front(0.28)], [1.123, backZ + 0.25]] as const) {
            for (const dx of [-0.21, 0, 0.21]) {
              box(centre + dx, y + 0.028, z, 0.146, 0.058, 0.136, "#633c54");
              add(new THREE.TorusGeometry(0.035, 0.007, 4, 12), centre + dx, y + 0.079, z + 0.025, swatch("#eacf83"));
              oval(centre + dx, y + 0.115, z + 0.025, 0.033, 0.027, 0.024, "#f9e5bf");
            }
          }
        }
      } else if (counter.display === "tea") {
        cabinet(0.89, 0.35, "#52684c");
        label(variant ? "ほうじ茶" : "煎茶", variant, centre, 1.47, backZ + 0.012, 0.43, 0.18, true);
        const z = front(0.26);
        box(centre, 0.91, z, width, 0.04, 0.23, "#c09b69");
        for (const dx of [-0.17, 0, 0.17]) {
          if (variant) {
            add(new THREE.CylinderGeometry(0.064, 0.043, 0.095, 10), centre + dx, 0.976, z, swatch("#ccb194"));
            add(new THREE.CircleGeometry(0.051, 10).rotateX(-Math.PI / 2), centre + dx, 1.024, z, swatch("#895a36"));
          } else {
            add(new THREE.CylinderGeometry(0.058, 0.058, 0.17, 10), centre + dx, 1.017, z, swatch("#728450"));
            box(centre + dx, 1.014, z + 0.058, 0.062, 0.09, 0.007, "#fff0ce");
          }
        }
      } else if (counter.display === "onigiri") {
        cabinet(0.85, 0.37, "#7a5944");
        label(variant ? "焼きおにぎり" : "海苔おにぎり", variant, centre, 1.46, backZ + 0.012, 0.52, 0.18, true);
        for (const [y, z] of [[0.872, front(0.28)], [1.14, backZ + 0.18]] as const) {
          box(centre, y, z, width, 0.04, 0.22, "#c8a177");
          for (const dx of [-0.21, 0, 0.21]) {
            add(new THREE.CylinderGeometry(0.089, 0.089, 0.073, 3).rotateX(Math.PI / 2).rotateZ(Math.PI),
              centre + dx, y + 0.064, z, swatch(variant ? "#bd763b" : "#fff5db"));
            box(centre + dx, y + 0.053, z + 0.038, 0.045, 0.048, 0.007, variant ? "#955428" : "#314b42");
          }
        }
      } else if (counter.display === "phone") {
        cabinet(0.85, 0.35, "#475269");
        label(variant ? "充電ケーブル" : "スマホケース", variant, centre, 1.48, backZ + 0.012, 0.53, 0.18, true);
        box(centre, 1.20, backZ + 0.05, width - 0.08, 0.32, 0.043, "#cbc0ab");
        for (const [i, colour] of ["#a15e66", "#475a74", "#618581", "#c8a46c"].entries()) {
          const x = centre + (i - 1.5) * 0.155;
          const z = backZ + 0.083;
          box(x, 1.20, z, 0.113, 0.186, 0.025, variant ? "#f2ebdf" : colour);
          if (variant) {
            add(new THREE.TorusGeometry(0.034, 0.008, 4, 12), x, 1.20, z + 0.015, swatch(colour));
            box(x, 1.157, z + 0.019, 0.035, 0.026, 0.014, colour);
          } else {
            box(x - 0.026, 1.253, z + 0.015, 0.033, 0.035, 0.009, "#2e3545");
          }
        }
      } else if (counter.display === "drugstore") {
        cabinet(0.85, 0.35, "#517264");
        label(variant ? "衛生用品" : "常備薬", variant, centre, 1.48, backZ + 0.012, 0.46, 0.18, true);
        for (const [y, z] of [[0.87, front(0.26)], [1.14, backZ + 0.16]] as const) {
          box(centre, y, z, width, 0.04, 0.20, "#d9d7b6");
          for (const [i, colour] of ["#669a86", "#b66364", "#597f9d"].entries()) {
            const x = centre + (i - 1) * 0.19;
            box(x, y + 0.092, z, variant ? 0.138 : 0.10, 0.144, 0.086, "#f3efd6");
            box(x, y + 0.079, z + 0.044, variant ? 0.138 : 0.10, 0.032, 0.008, colour);
            box(x, y + 0.119, z + 0.044, 0.046, 0.01, 0.008, colour);
          }
        }
      } else if (counter.display === "souvenirs") {
        cabinet(0.88, 0.35, "#755044");
        label(variant ? "旅の小箱" : "池袋絵はがき", variant, centre, 1.47, backZ + 0.012, 0.52, 0.18, true);
        box(centre, 0.90, front(0.26), width, 0.04, 0.22, "#cea674");
        for (const [i, colour] of ["#bb6963", "#688d8a", "#c68f52"].entries()) {
          const x = centre + (i - 1) * 0.2;
          if (variant) {
            for (const y of [0.955, 1.025]) {
              box(x, y, front(0.26), 0.161, 0.07, 0.16, colour);
              box(x, y, front(0.343), 0.043, 0.071, 0.008, "#f3dfad");
            }
          } else {
            box(x, 1.04, front(0.26), 0.145, 0.24, 0.025, "#ffedc9");
            box(x, 1.06, front(0.275), 0.125, 0.15, 0.007, colour);
            box(x - 0.021, 1.049, front(0.28), 0.048, 0.093, 0.007, "#d5bc9c");
          }
        }
      } else if (counter.display === "bags") {
        cabinet(0.75, 0.35, "#655650");
        label(variant ? "帆布トート" : "革のポーチ", variant, centre, 1.48, backZ + 0.012, 0.49, 0.18, true);
        box(centre, 0.77, front(0.26), width, 0.04, 0.22, "#bd9979");
        for (const [i, colour] of (variant ? ["#627e78", "#bd9761"] : ["#815442", "#9b656b", "#526675"]).entries()) {
          const x = centre + (i - (variant ? 0.5 : 1)) * (variant ? 0.29 : 0.2);
          const z = front(0.27);
          box(x, variant ? 0.96 : 0.87, z, variant ? 0.23 : 0.165, variant ? 0.33 : 0.15, 0.10, colour);
          if (variant) {
            add(new THREE.TorusGeometry(0.064, 0.012, 4, 10, Math.PI), x, 1.12, z + 0.031, swatch("#deb48a"));
          } else {
            box(x, 0.945, z, 0.157, 0.01, 0.034, "#d9ba88");
          }
        }
      } else if (counter.display === "steamedBuns") {
        cabinet(0.84, 0.365, "#995d45");
        label(variant ? "野菜まん" : "肉まん", variant, centre, 1.47, backZ + 0.012, 0.49, 0.18, true);
        box(centre, 0.86, front(0.26), width, 0.04, 0.23, "#c79b65");
        for (const dx of (variant ? [-0.20, 0.02, 0.21] : [-0.14, 0.14])) {
          const x = centre + dx;
          const z = front(0.26);
          const radius = variant ? 0.084 : 0.117;
          add(new THREE.CylinderGeometry(radius + 0.014, radius + 0.014, 0.035, 12), x, 0.896, z, swatch("#a46d43"));
          oval(x, 0.962, z, 2 * radius, variant ? 0.119 : 0.153, 2 * radius, variant ? "#e5cd90" : "#fff2d0");
          oval(x, 1.023, z + 0.024, 0.031, 0.021, 0.034, variant ? "#64864a" : "#c98760");
        }
      } else if (goods === "coldDrinks") {
        cabinet(0.75, 0.35, "#426e65");
        label(variant ? "炭酸飲料" : "ジュース", variant, centre, 1.49, backZ + 0.012, 0.48, 0.18, true);
        for (const [y, z] of [[0.774, front(0.25)], [1.12, backZ + 0.17]] as const) {
          if (staffed && y > 1) continue; // The rear rack would cross the attendant's chest.
          box(centre, y, z, width, 0.04, 0.22, "#bcd1c7");
          for (const [i, colour] of ["#c78552", "#659c80", "#a76478", "#568fa2"].entries()) {
            const x = centre + (i - 1.5) * 0.138;
            const h = variant ? 0.11 : 0.18;
            add(new THREE.CylinderGeometry(0.044, 0.044, h, 10), x, y + 0.02 + h / 2, z, swatch(colour));
            add(new THREE.CylinderGeometry(variant ? 0.041 : 0.022, variant ? 0.041 : 0.028, 0.025, 10),
              x, y + 0.03 + h, z, swatch(variant ? "#d9e3db" : "#f7e6bd"));
            box(x, y + 0.067, z + 0.043, 0.048, 0.04, 0.006, "#f3e7c5");
          }
        }
      } else if (goods === "sandwiches") {
        cabinet(0.85, 0.35, "#886140");
        label(variant ? "ロールサンド" : "たまごサンド", variant, centre, 1.46, backZ + 0.012, 0.52, 0.18, true);
        box(centre, 0.87, front(0.26), width, 0.04, 0.22, "#d6ac7a");
        for (const dx of [-0.20, 0, 0.20]) {
          const x = centre + dx;
          const z = front(0.266);
          if (variant) {
            oval(x, 0.96, z, 0.16, 0.123, 0.19, "#dba154");
            box(x, 0.955, z + 0.07, 0.136, 0.032, 0.042, "#779049");
            box(x, 0.972, z + 0.096, 0.113, 0.03, 0.012, "#ca7451");
          } else {
            for (const [dz, depth, colour] of [[-0.04, 0.04, "#fff1c8"], [0, 0.044, "#efb94d"], [0.04, 0.04, "#fff1c8"]] as const) {
              add(new THREE.CylinderGeometry(0.11, 0.11, depth, 3).rotateX(Math.PI / 2),
                x, 0.947, z + dz, swatch(colour));
            }
          }
        }
      } else if (counter.display === "stationery") {
        cabinet(0.84, 0.35, "#5f5975");
        label(variant ? "ペン・えんぴつ" : "メモと手帳", variant, centre, 1.46, backZ + 0.012, 0.49, 0.18, true);
        box(centre, 0.86, front(0.26), width, 0.04, 0.23, "#b8a58f");
        for (const [i, colour] of ["#be7967", "#6a9290", "#bf9b56"].entries()) {
          const x = centre + (i - 1) * 0.21;
          if (variant) {
            box(x, 0.94, front(0.26), 0.125, 0.121, 0.133, "#d6c1a4");
            for (const dx of [-0.041, 0, 0.041]) box(x + dx, 1.056, front(0.268), 0.021, 0.159 + dx, 0.023, colour);
          } else {
            box(x, 0.908, front(0.26), 0.16, 0.059, 0.162, "#fff0d2");
            box(x, 0.941, front(0.26), 0.166, 0.013, 0.168, colour);
            box(x - 0.054, 0.927, front(0.348), 0.019, 0.045, 0.012, colour);
          }
        }
      } else if (counter.display === "apparel") {
        cabinet(0.75, 0.35, "#655650");
        label(variant ? "ブラウス" : "カーディガン", variant, centre, 1.52, backZ + 0.012, 0.45, 0.16, true);
        box(centre, 1.41, backZ + 0.08, width - 0.08, 0.026, 0.027, "#8f7860");
        for (const [i, colour] of ["#ac736c", "#dee2c5", "#67778a"].entries()) {
          const x = centre + (i - 1) * Math.min(0.26, width / 3);
          const z = backZ + 0.13;
          box(x, 1.365, z, 0.12, 0.023, 0.027, "#b69669");
          box(x, 1.20, z, 0.129, variant ? 0.29 : 0.26, 0.04, colour);
          for (const side of [-1, 1]) box(x + side * 0.086, 1.255, z, 0.048, variant ? 0.14 : 0.206, 0.04, colour);
        }
      } else if (counter.display === "pets") {
        cabinet(0.86, 0.35, "#6a684e");
        label(variant ? "ペット用おやつ" : "犬と猫の食器", variant, centre, 1.49, backZ + 0.012, 0.50, 0.17, true);
        const z = front(0.26);
        for (const [i, colour] of ["#bc8b60", "#5c8493", "#9c6476"].entries()) {
          const x = centre + (i - 1) * 0.23;
          if (variant) {
            box(x, 0.992, z, 0.147, 0.262, 0.087, colour);
            box(x, 0.991, z + 0.045, 0.101, 0.112, 0.004, "#f4e5cc");
          } else {
            add(new THREE.CylinderGeometry(0.091, 0.071, 0.046, 12), x, 0.883, z, swatch(colour));
            add(new THREE.TorusGeometry(0.077, 0.011, 4, 12).rotateX(-Math.PI / 2), x, 0.909, z, swatch("#f2d8b6"));
          }
        }
      } else if (counter.display === "keysSeals" && variant === 0) {
        cabinet(0.87, 0.35, "#58666b");
        label("印鑑", variant, centre - 0.17, 1.48, backZ + 0.012, 0.43, 0.18, true);
        box(centre, 1.13, backZ + 0.092, 0.76, 0.043, 0.18, "#6e4a3c");
        for (const [i, colour] of ["#b14e3a", "#eed6a7", "#4a3935", "#c28f58"].entries()) {
          const x = centre + (i - 1.5) * 0.163;
          add(new THREE.CylinderGeometry(0.04, 0.04, 0.177, 12), x, 1.243, backZ + 0.115, swatch(colour));
          add(new THREE.CylinderGeometry(0.041, 0.041, 0.019, 12), x, 1.328, backZ + 0.115, swatch("#9c3d30"));
        }
        box(centre - 0.17, 0.892, front(0.25), 0.25, 0.037, 0.16, "#423437");
        box(centre - 0.17, 0.913, front(0.258), 0.193, 0.015, 0.114, "#b4493e");
        box(centre + 0.14, 0.878, front(0.256), 0.255, 0.012, 0.165, "#fff1d6");
        add(new THREE.TorusGeometry(0.041, 0.007, 4, 16).rotateX(-Math.PI / 2),
          centre + 0.15, 0.891, front(0.25), swatch("#b4493e"));
      } else if (counter.display === "keysSeals" || (counter.display === "shoeKeys" && variant === 1)) {
        cabinet(0.87, 0.35, "#58666b");
        label("合鍵", variant, centre, 1.48, backZ + 0.012, 0.51, 0.18, true);
        box(centre, 1.20, backZ + 0.035, 0.78, 0.32, 0.054, "#7c644f");
        for (const dx of [-0.27, -0.09, 0.09, 0.27]) {
          add(new THREE.TorusGeometry(0.039, 0.011, 4, 12), centre + dx, 1.255, backZ + 0.074, swatch("#e8ba64"));
          box(centre + dx, 1.169, backZ + 0.074, 0.025, 0.109, 0.025, "#e8ba64");
          box(centre + dx + 0.023, 1.132, backZ + 0.074, 0.058, 0.025, 0.025, "#e8ba64");
        }
        box(centre, 0.995, front(0.18), 0.39, 0.25, 0.30, "#566e66");
        box(centre, 0.944, front(0.32), 0.26, 0.10, 0.11, "#393939");
      } else if (counter.display === "idPhoto") {
        cabinet(0.86, 0.35, "#645d73");
        label(variant === 0 ? "証明写真" : "プリント", variant, centre, 1.49, backZ + 0.012, 0.50, 0.18, true);
        if (variant === 0) {
          box(centre, 1.184, backZ + 0.12, 0.49, 0.35, 0.19, "#555467");
          add(new THREE.CircleGeometry(0.105, 16), centre, 1.19, backZ + 0.218, swatch("#aab8c6"));
          add(new THREE.CircleGeometry(0.071, 16), centre, 1.19, backZ + 0.22, swatch("#343443"));
          box(centre + 0.14, 1.296, backZ + 0.22, 0.11, 0.048, 0.014, "#fff4d8");
        } else {
          box(centre, 1.016, front(0.14), 0.52, 0.314, 0.29, "#c5beb5");
          box(centre, 0.994, front(0.29), 0.35, 0.045, 0.014, "#514956");
          for (const dx of [-0.26, 0, 0.26]) {
            box(centre + dx, 1.23, backZ + 0.02, 0.19, 0.23, 0.025, "#f5ebdc");
            box(centre + dx, 1.203, backZ + 0.039, 0.105, 0.063, 0.014, "#737a9a");
            add(new THREE.CircleGeometry(0.038, 12), centre + dx, 1.261, backZ + 0.047, swatch("#c39272"));
          }
        }
      } else {
        cabinet(0.87, 0.35, "#58666b");
        label(variant === 0 ? "かかと修理" : "靴みがき", variant, centre, 1.46, backZ + 0.012, 0.48, 0.18, true);
        box(centre, 0.89, front(0.269), width, 0.04, 0.21, "#b28a64");
        if (variant === 0) {
          for (const dx of [-0.18, 0.16]) {
            box(centre + dx, 0.92, front(0.274), 0.25, 0.029, 0.103, "#3b312f");
            oval(centre + dx + 0.025, 0.953, front(0.274), 0.21, 0.062, 0.099, "#4a352b");
            box(centre + dx - 0.062, 0.969, front(0.274), 0.106, 0.073, 0.093, "#4a352b");
          }
        } else {
          box(centre, 1.16, backZ + 0.11, width - 0.05, 0.047, 0.22, "#b28a64");
          for (const [dx, colour] of [[-0.24, "#974e4e"], [0, "#567773"], [0.24, "#ba8b49"]] as const) {
            add(new THREE.CylinderGeometry(0.086, 0.086, 0.091, 12), centre + dx, 1.229, backZ + 0.11, swatch(colour));
            add(new THREE.CylinderGeometry(0.091, 0.091, 0.019, 12), centre + dx, 1.283, backZ + 0.11, swatch("#ead0a1"));
          }
          box(centre, 0.943, front(0.27), 0.30, 0.083, 0.14, "#6b4e3c");
          box(centre, 0.993, front(0.27), 0.32, 0.028, 0.15, "#bb8a5b");
        }
      }
    }
    const [bottom, top] = strip.fascia ?? [1.745, 2.175];
    add(new THREE.PlaneGeometry(counter.width - 0.024, top - bottom), left + bay, (bottom + top) / 2, 0.184, fascia);
    const bounds = new THREE.Box3();
    for (const { geometry } of [...parts.slice(firstPart), ...glassParts.slice(firstGlass)]) {
      geometry.computeBoundingBox();
      bounds.union(geometry.boundingBox!);
    }
    bounds.min.y = Math.min(0, bounds.min.y);
    shopBays.push({ box: bounds, matrixWorld: matrix });
    left += counter.width;
  });
  if (strip.endMenu) {
    const slot = { x: 4, y: cell * 1.5 + 4, w: cell * 0.38, h: cell * 0.49 - 4 };
    g.fillStyle = "#8e4930";
    g.fillRect(slot.x, slot.y, slot.w, slot.h);
    g.fillStyle = "#f7e2b8";
    g.fillRect(slot.x + slot.w * 0.06, slot.y + slot.h * 0.22, slot.w * 0.88, slot.h * 0.72);
    const centre = slot.x + slot.w / 2;
    g.font = `700 ${cell * 0.073}px ${FONT}`;
    g.fillText("MENU", centre, slot.y + slot.h * 0.12);
    g.fillStyle = "#5c3928";
    g.font = `700 ${cell * 0.045}px ${FONT}`;
    for (const [index, name] of ["EGG  ¥360", "HAM  ¥420", "SET  ¥580"].entries()) {
      g.fillText(name, centre, slot.y + slot.h * (0.39 + index * 0.18));
    }
    box(0.03, 1.13, 0.44, 0.035, 0.82, 0.61, "#a65032");
    add(new THREE.PlaneGeometry(0.54, 0.74).rotateY(-Math.PI / 2), 0.01, 1.13, 0.44, slot);
  }
  // Blend the glass over the opaque goods and fixtures within the single draw.
  parts.push(...glassParts);
  const geometry = mergeByMaterial(THREE, parts)[0]!.geometry;
  for (const part of parts) part.geometry.dispose();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = "kit_shop_strip";
  mesh.userData.gteki_role = "kit_shop";
  mesh.userData.shopBays = shopBays;
  return { mesh, keepers, dispose: () => { geometry.dispose(); material.dispose(); texture.dispose(); } };
}
