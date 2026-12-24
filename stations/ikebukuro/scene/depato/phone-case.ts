// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/**
 * 2026-12-23 JST. One dressed bay at a time for the phone tier's detached store preview: the Seibu B1 sweets case or
 * the Tobu 1F jewellery bay a visitor picked, from the same builders and filters the high tier uses for its whole
 * floor. Nothing is built until a bay is shown, and only the shown bay is held: two draws.
 *
 * A Seibu case's plain blocks (case-food.ts) are flattened in place while its sweets show. Only those instances are
 * saved, written and uploaded, and they go back bit for bit.
 */
import type * as T from "three";
import { buildSeibuPatisserie, patisserieSet, type PatisserieBay } from "./seibu-patisserie.ts";
import { buildTobuJewels, tobuJewelCategory, type TobuJewelBay } from "./tobu-jewels.ts";

/** With `seibu` the floor is Seibu B1 (its guide rows and counter width), otherwise Tobu 1F. The caller owns `display` and `env`. */
export function phoneCase(
  THREE: typeof T, display: T.InstancedMesh, tenants: readonly { ja: string; category?: string | null }[], y: number,
  counters: readonly (TobuJewelBay & PatisserieBay)[], env: T.Texture | null,
  seibu?: { rows: readonly { name: string; run: string }[]; width: number },
) {
  // The bays patisserieBatch and tobuJewelBatch would dress, without building them.
  const cases = counters.filter(bay => {
    const tenant = bay.listing === undefined ? undefined : tenants[bay.listing];
    return seibu ? bay.dressed && !bay.kind && patisserieSet(tenant, seibu.rows)
      : bay.kind === "accessories" && bay.showcaseWidth === 4 && tenant && tobuJewelCategory(tenant.category);
  });
  let shown: number | null = null;
  let meshes: readonly T.Mesh<T.BufferGeometry, T.Material>[] = [];
  let blocks: { at: number; matrix: Float32Array }[] = [];

  const upload = () => {
    for (const { at } of blocks) display.instanceMatrix.addUpdateRange(at, 16);
    if (blocks.length) display.instanceMatrix.needsUpdate = true;
  };
  /** Flatten the case's plain blocks to points: the same boxes clearCaseBlocks (seibu-patisserie.ts) removes. */
  const hide = (bay: PatisserieBay, span: number) => {
    const e = display.instanceMatrix.array as Float32Array;
    for (let at = 0; at < display.count * 16; at += 16) {
      const h = e[at + 13]! - y;
      if (h > 0.575 && h < 0.86 && Math.abs(e[at + 12]! - bay.x) < 0.5
        && Math.abs(e[at + 14]! - bay.z) + Math.abs(e[at + 10]!) / 2 < span / 2 - 0.095) {
        blocks.push({ at, matrix: e.slice(at, at + 16) });
        e.fill(0, at, at + 12);
      }
    }
    upload();
  };
  const clear = () => {
    for (const mesh of meshes) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    for (const { at, matrix } of blocks) display.instanceMatrix.array.set(matrix, at);
    upload();
    meshes = [];
    blocks = [];
  };
  const show = (listing: number | null) => {
    if (listing === shown) return;
    clear();
    shown = listing;
    const bay = cases.find(c => c.listing === listing);
    if (!bay) return;
    if (seibu) {
      const sweets = buildSeibuPatisserie(THREE, "B1", tenants, seibu.rows, y, seibu.width, [bay], env)!;
      meshes = sweets.meshes;
      hide(bay, sweets.bays[0]!.span);
    } else meshes = buildTobuJewels(THREE, "1F", tenants, y, [bay], env);
    display.parent!.add(...meshes);
  };
  return {
    bays: cases.map(({ x, z, facing, listing }) => ({ x, z, facing: facing < 0 ? -1 : 1, listing: listing! })),
    show,
    dispose: () => show(null),
  };
}
