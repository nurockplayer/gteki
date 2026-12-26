// Astra parity dressers: per-area modules that restyle one part of an explorer station in the Yamanote
// rally's look (soffits, luminaires, piers, platform fittings, shopfronts…) on top of the global skin.
// Each area module owns its own file and adds one entry to ASTRA_DRESSERS, so explorer.ts never changes.
import type * as THREE from "three";
import { dressAstraB1 } from "./astraB1.ts";
import { dressAstraSigns } from "./astraSigns.ts";
import type * as AstraDepato from "./astraDepato.ts";
import type * as AstraIkebukuro from "./astraIkebukuro.ts";
import type * as AstraIkebukuroRail from "./astraIkebukuroRail.ts";
import type * as AstraShops from "./astraShops.ts";
import { dressShinjukuFittings, dressShinjukuLower } from "./astraShinjukuLower.ts";
import { dressShinjukuRail } from "./astraShinjukuRail.ts";
import { dressShinjukuStreet } from "./astraShinjukuStreet.ts";
import { dressShinjukuProps } from "./astraShinjukuDress.ts";

export type AstraStation = "shinjuku" | "ikebukuro";

/** Ikebukuro's dressers, loaded with that station (loadAstraDressers) so Shinjuku's cold open never downloads them. */
let ikebukuro: typeof AstraIkebukuro | null = null;
let linkLow: typeof import("./astraIkebukuroLinkLow.ts") | null = null;
let vault: typeof import("./astraIkebukuroVault.ts") | null = null;
let ikebukuroRail: typeof AstraIkebukuroRail | null = null;
/** The shop row and strip dresser with its station's shop records, loaded where `?next=1` shops are built (same test as depato). */
let shops: typeof AstraShops | null = null;
/** The department-store dresser, loaded only where stores are built (Ikebukuro, Shinjuku's `?next=1` preview). */
let depato: typeof AstraDepato | null = null;

/**
 * Load the dresser code only some loads use. The explorer awaits it before the station's first skin pass: the
 * dressers must run before the stairwell cut, which opens their floor and soffit overlays with the slabs, and
 * before the global skin reaches a store floor. `depatoStores`: this load builds department-store interiors.
 */
export async function loadAstraDressers(station: AstraStation, depatoStores: boolean, northLink?: "high" | "low"): Promise<void> {
  await Promise.all([
    station === "ikebukuro" && northLink === "low" && !linkLow ? import("./astraIkebukuroLinkLow.ts").then(m => { linkLow = m; }) : null,
    station === "ikebukuro" && northLink === "high" && !vault ? import("./astraIkebukuroVault.ts").then(m => { vault = m; }) : null,
    station === "ikebukuro" && !ikebukuro ? import("./astraIkebukuro.ts").then((m) => { ikebukuro = m; }) : null,
    station === "ikebukuro" && !ikebukuroRail ? import("./astraIkebukuroRail.ts").then((m) => { ikebukuroRail = m; }) : null,
    (depatoStores || station === "ikebukuro") && !depato ? import("./astraDepato.ts").then((m) => { depato = m; }) : null,
    depatoStores || station === "ikebukuro" ? import("./astraShops.ts").then(async (m) => { await m.loadShopData(station); shops = m; }) : null,
  ]);
}

export interface AstraDressContext {
  /** The station scene root; approach-loaded lanes and deferred kits join it later. */
  root: THREE.Object3D;
  camera: THREE.Camera;
  station: AstraStation;
  /** location.search, for opt-outs such as `?floor=sheen`. */
  search: string;
  /** False on the low quality tier (phones): skip reflectors and other costly passes. */
  highQuality: boolean;
  previewNext?: boolean;
  /** The loading card waits for this piece (`?next=1`). */
  holdLift?: (piece: Promise<unknown>) => void;
}

/**
 * A dresser runs before the global skin on every skin pass (scene load, then whenever new meshes may
 * have joined), so it must be idempotent: mark what it has dressed and only touch new parts on later
 * passes. Replace materials with ShaderMaterials (the skin leaves those alone) or set
 * `mesh.userData.astraSkin = false` to keep the skin off a mesh. Return a restore function for the
 * work done in this pass, or null when nothing changed.
 */
export interface AstraDresser {
  id: string;
  stations: readonly AstraStation[];
  dress(ctx: AstraDressContext): (() => void) | null;
}

export const ASTRA_DRESSERS: readonly AstraDresser[] = [
  {
    // First: sign rods find their ceilings by the station's own material names, before other dressers swap them.
    // Every pass: Shinjuku's late full-length rod batch and Ikebukuro's frame kit join after the first.
    id: "signs",
    stations: ["shinjuku", "ikebukuro"],
    dress: ({ root, station }) => dressAstraSigns(root, station),
  },
  {
    id: "shinjuku-b1",
    stations: ["shinjuku"],
    dress: ({ root, camera, search, highQuality }) => root.userData.astraB1 ? null : dressAstraB1(root, camera, search, highQuality),
  },
  {
    // After B1: its hall strips are already hidden, the lower levels take the rest.
    id: "shinjuku-lower",
    stations: ["shinjuku"],
    dress: ({ root }) => root.userData.astraLower ? null : dressShinjukuLower(root),
  },
  {
    // Every pass: escalator kits and approach lanes join after load; converted meshes are skipped.
    id: "shinjuku-fittings",
    stations: ["shinjuku"],
    dress: ({ root }) => dressShinjukuFittings(root),
  },
  {
    // Every pass: rail lanes (`?next=1`) load on approach; each lane dresses itself once through its own hook.
    id: "shinjuku-rail",
    stations: ["shinjuku"],
    dress: ({ root, camera, search, highQuality }) => dressShinjukuRail(root, camera, search, highQuality),
  },
  {
    // Central B1 (concourse and JR Central gates); kit columns join after load, so their skirts run every pass.
    id: "ikebukuro-central-b1",
    stations: ["ikebukuro"],
    dress: ({ root, camera, search, highQuality, previewNext }) => {
      if (!ikebukuro) return null;
      const { dressIkebukuroCentral, dressIkebukuroPiers } = ikebukuro;
      // Keep the stone intact if the optional finish did not load. A prior
      // high-quality visit may have cached it for a different scene.
      const lining = highQuality && previewNext ? vault : null;
      const restores = [
        root.userData.astraIkebukuro ? null : dressIkebukuroCentral(root, camera, search, highQuality, lining?.vaultCut),
        lining?.dressIkebukuroVault(root),
        previewNext && !highQuality ? linkLow?.dressLinkLow(root) : null,
        dressIkebukuroPiers(root, highQuality)]
        .filter((f): f is () => void => !!f);
      return restores.length ? () => { for (const f of restores.reverse()) f(); } : null;
    },
  },
  {
    // Every pass: the JR lane (`?next=1`) loads on approach; its islands, paid halls, stairs and lifts dress once.
    id: "ikebukuro-rail",
    stations: ["ikebukuro"],
    dress: ({ root }) => ikebukuroRail ? ikebukuroRail.dressIkebukuroRail(root) : null,
  },
  {
    // The street layer (Exit 1, kerbs, facades, sky, `?next=1` department stores) is built with the station.
    id: "shinjuku-street",
    stations: ["shinjuku"],
    dress: ({ root, camera, search, highQuality }) => root.userData.astraStreet ? null : dressShinjukuStreet(root, camera, search, highQuality),
  },
  {
    // After the shells: benches, bins, vending, posters, clocks and boarding marks off the walk lines.
    id: "shinjuku-props",
    stations: ["shinjuku"],
    dress: ({ root, holdLift }) => dressShinjukuProps(root, holdLift),
  },
  {
    // Every pass: department-store floors (`?next=1`) load on approach and unload on leaving; new floor meshes dress once.
    id: "depato",
    stations: ["shinjuku", "ikebukuro"],
    dress: ({ root, highQuality }) => depato ? depato.dressDepato(root, highQuality) : null,
  },
  {
    // After the depato twins: the East side street level (context roads, 60-dori to the expressway) once the street
    // layer is in, and relief on the ANEMO stand's counter twin whenever its floor loads.
    id: "ikebukuro-street",
    stations: ["ikebukuro"],
    dress: ({ root }) => {
      if (!ikebukuro) return null;
      const restores = [ikebukuro.dressIkebukuroStreet(root), ikebukuro.dressIkebukuroAnemo(root)].filter((f): f is () => void => !!f);
      return restores.length ? () => { for (const f of restores.reverse()) f(); } : null;
    },
  },
  {
    // Every pass: `?next=1` shop rows and counter strips (approach-gated groups join later); each dresses once.
    id: "shops",
    stations: ["shinjuku", "ikebukuro"],
    dress: ({ root, station }) => shops ? shops.dressShops(root, shops.shopData(station)) : null,
  },
];

/** Run every dresser for this station; returns the restore functions of the work done in this pass. */
export function runAstraDressers(ctx: AstraDressContext): Array<() => void> {
  const restores: Array<() => void> = [];
  for (const dresser of ASTRA_DRESSERS) {
    if (!dresser.stations.includes(ctx.station)) continue;
    const restore = dresser.dress(ctx);
    if (restore) restores.push(restore);
  }
  return restores;
}
