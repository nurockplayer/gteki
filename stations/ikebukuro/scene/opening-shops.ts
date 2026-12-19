import type { Opening, Shop } from "./kit_shops.ts";
import { bayPlateLabels } from "../../shared/shuttered-bay.ts";

// ISP South Hall, `?next=1`: the b1e-09 opening split into six stall bays, plus the b1e-08 bay east of them. No tenant
// at any of these bays is verified in gteki/pois.json, so all seven are shuttered (digital-twin standard §3,
// lead-decision #2255, 2026-12-16 JST): no name, display, poster or lit interior, only the shared shutter and its bay
// number plate, numbered west to east. Tenants listed for the hall stay in search and the directory only.
const STALLS = 6;
/** The B1 wall colour the shutters take. */
export const ISP_WALL = "#cfc9bd";

export function openingShops(shops: readonly Shop[], openings: readonly Opening[]) {
  const original = shops.find((entry) => entry.id === "ph-ikb-b1e-09")!;
  const bay = openings.find((opening) => opening.polygon_ids[0] === original.openings[0])!;
  const normal = bay.normal_deg * Math.PI / 180;
  const width = bay.width / STALLS;
  const plates = bayPlateLabels(STALLS + 1);
  const shuttered = (shop: Shop, plate: string): Shop => ({
    ...shop, sign: { ja: "", en: "" }, accent: ISP_WALL, display: "none", shutter: { plate, wall: ISP_WALL },
  });
  const row = Array.from({ length: STALLS }, (_, index) => {
    const id = `${original.id}-isp-${index}`;
    const offset = (index - (STALLS - 1) / 2) * width;
    const [x, y, z] = bay.centre;
    const opening: Opening = {
      ...bay,
      opening_id: id,
      polygon_ids: [id],
      centre: [
        x + Math.sin(normal) * offset + Math.cos(normal) * 0.16,
        y - Math.cos(normal) * offset + Math.sin(normal) * 0.16,
        z,
      ],
      height: 1.98, // Keep the fascia below the existing ceiling trim.
      width: width - 0.025,
    };
    const tenant = shuttered({ id, kind: "placeholder", openings: [id], front: "glazing", sign: { ja: "", en: "" }, accent: ISP_WALL, display: "none" }, plates[index]!);
    return { opening, tenant };
  });
  return {
    shops: [
      ...shops.filter((shop) => shop !== original).map((shop) => shop.id === "ph-ikb-b1e-08" ? shuttered(shop, plates[STALLS]!) : shop),
      ...row.map(({ tenant }) => tenant),
    ],
    openings: [...openings, ...row.map(({ opening }) => opening)],
  };
}
