// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { isRedrawn, type Block } from "./plan.ts";
import { ringOf } from "./frontages.ts";

export interface Outline { id: string; rings: number[][][]; height: number }
/** Every building once, less those this scene draws itself. */
export function blocksFrom(...lists: readonly (readonly Outline[])[]): Block[] {
  const seen = new Set<string>(), out: Block[] = [];
  for (const b of lists.flat()) {
    if (seen.has(b.id) || isRedrawn(b.id)) continue;
    seen.add(b.id); out.push({ id: b.id, ring: ringOf(b), h: b.height });
  }
  return out;
}
