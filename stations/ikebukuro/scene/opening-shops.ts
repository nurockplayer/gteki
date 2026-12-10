import type { Opening, Shop } from "./kit_shops.ts";

// ISP South Hall stalls 2–7, in floor-guide order from the Metro entrance.
// Two painted concessions share each existing PLATEAU window on the passage.
const frontage = [
  { shop: "ph-ikb-b1e-08", tenants: [
    ["真珠茶房", "PEARL PARLOR", "#526276", "cafe"],
    ["新宿さぼてん堂", "SABOTENDO", "#a65f44", "deli"],
  ] },
  { shop: "ph-ikb-b1e-09", tenants: [
    ["魚ひなた", "UO HINATA", "#487373", "deli"],
    ["鳥むら灯", "TORIMURA GRILL", "#9c7043", "deli"],
  ] },
  { shop: "ph-ikb-b1e-10", tenants: [
    ["昇雲園", "SHOUN DELI", "#715666", "deli"],
    ["フル・プレス", "FRUIT PRESS", "#895866", "sweets"],
  ] },
] as const;

export function openingShops(shops: readonly Shop[], openings: readonly Opening[]) {
  const row = frontage.flatMap(({ shop, tenants }) => {
    const original = shops.find((entry) => entry.id === shop)!;
    const bay = openings.find((opening) => opening.polygon_ids[0] === original.openings[0])!;
    const normal = bay.normal_deg * Math.PI / 180;
    return tenants.map(([ja, en, accent, display], index) => {
      const id = `${shop}-isp-${index}`;
      const offset = (index - 0.5) * bay.width / 2;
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
        width: bay.width / 2 - 0.04,
      };
      const tenant: Shop = {
        id: index === 0 ? shop : id,
        kind: "placeholder",
        openings: [id],
        front: "glazing",
        sign: { ja, en },
        accent,
        display,
      };
      return { opening, tenant };
    });
  });
  return {
    shops: [...shops.filter((shop) => !frontage.some((bay) => bay.shop === shop.id)), ...row.map(({ tenant }) => tenant)],
    openings: [...openings, ...row.map(({ opening }) => opening)],
  };
}
