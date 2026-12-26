import type { StationBundle } from "@gteki/schema";
import { fasciaWall, type Layout, type Plan, type SlabPoly, type WallSeg } from "./layout.ts";
import type { deriveEscalatorShell } from "./build.ts";
import type { FareProtection } from "./fare-fence.ts";
import restricted from "./fare-restricted.generated.json" with { type: "json" };
import { contentKey } from "./content-key.ts";
import { decodeLayoutSnapshot } from "./layout-codec.ts";
import source from "../data/layout-bake-key.json" with { type: "json" };

export type LayoutSnapshot = { layout: Layout; protection: FareProtection; roomFill: SlabPoly[]; escalatorShell?: ReturnType<typeof deriveEscalatorShell> };
export interface LayoutBake { inputKey: string; sourceKey: string; verified: boolean; snapshot: string }

export function layoutInputKey(bundle: StationBundle, plan: Plan, pitchedCeilings = true): string {
  return contentKey("layout-bake-v2", bundle, plan, pitchedCeilings, restricted);
}

type Fascia = Layout["shaftFascias"][number];
type Bands = Pick<WallSeg, "zMin" | "zMax">;
const profileBands = ({ bottomA, bottomB, topA, topB }: NonNullable<WallSeg["profile"]>): Bands =>
  ({ zMin: Math.min(bottomA, bottomB), zMax: Math.max(topA, topB) });

/** The snapshot as baked: without the fascia values that `restoreFascias` recomputes bit for bit (#2421). */
export function trimFascias(snapshot: LayoutSnapshot): unknown {
  const { layout } = snapshot, preview = layout.shaftCeilingPreview!;
  const trimWall = (f: Fascia) => {
    const { zMin, zMax, ...wall } = f.wall, bands = wall.profile && profileBands(wall.profile);
    return bands && Object.is(bands.zMin, zMin) && Object.is(bands.zMax, zMax) ? { ...f, wall } : f;
  };
  return { ...snapshot, layout: { ...layout, shaftFascias: layout.shaftFascias.map(({ wall: _wall, ...f }) => f),
    shaftCeilingPreview: { ...preview, fascias: preview.fascias.map(trimWall) } } };
}

/** Puts them back in their original property positions. */
function restoreFascias(snapshot: LayoutSnapshot): LayoutSnapshot {
  const { layout } = snapshot, preview = layout.shaftCeilingPreview!;
  layout.shaftFascias = layout.shaftFascias.map(({ floorId, polygon }) => ({ floorId, wall: fasciaWall(polygon!), polygon: polygon! }));
  for (const f of preview.fascias) {
    if ("zMin" in f.wall) continue;
    const { a, b, side, kind, ...rest } = f.wall as WallSeg;
    f.wall = { a, b, side, kind, ...profileBands(rest.profile!), ...rest };
  }
  return snapshot;
}

/** Header keys are checked before the large snapshot string is decoded. Neither text nor decoded data is retained here. */
export function readLayoutBake(text: string | null | undefined, inputKey: string, verify: boolean): LayoutSnapshot | null {
  if (!text) return null;
  try {
    const baked = JSON.parse(text) as LayoutBake;
    if (baked.inputKey !== inputKey || baked.sourceKey !== source.sourceKey || (verify && !baked.verified)) return null;
    return restoreFascias(decodeLayoutSnapshot<LayoutSnapshot>(baked.snapshot));
  } catch { return null; }
}

/** Fetch a committed gzip asset, as for the explorer's precompressed GLBs. Start alongside the kit loads. */
export async function fetchLayoutBake(): Promise<string | null> {
  try {
    const response = await fetch(new URL("../data/layout-baked.bin", import.meta.url));
    if (!response.ok || !response.body) return null;
    const body = response.headers.get("Content-Encoding") === "gzip"
      ? response.body : response.body.pipeThrough(new DecompressionStream("gzip"));
    return await new Response(body).text();
  } catch { return null; }
}
