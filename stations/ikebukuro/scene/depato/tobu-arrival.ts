import type { DepatoInput, PlanPoint } from "./layout.ts";

// Tobu 1F arrival (2026-12-17 JST). Only the grouping is sourced: each listing's directory zone_text, and the official
// 1F guide (https://www.tobu-dept.jp/ikebukuro/floormap/detail/1F, printed 2026-05-13 JST, read 2026-12-17 JST) puts
// 1–5番地 in one accessories wing and 9–11番地 in a separate boutique/sports group, with サンリオショップ(1)/ティファニー(2)
// flanking the 1/2 boundary and サロモン(9) beside デサント(10). Aisle sides, order and coordinates are NOT sourced: every
// slot-order row stays GAP and the bays below are the existing authored preview bays, walked in a schematic serpentine.
type Tenant = DepatoInput["store"]["floors"][number]["tenants"][number];
const WING = 5, CLUSTER = 9;
const flanks = [["サンリオショップ", "ティファニー"], ["サロモン", "デサント"]] as const;
// "n番地" ranks n; a range "a～b番地" sits just before its last zone, between the zones it spans.
const zoneRank = (zone = "") => {
  const m = zone.match(/^(\d+)(?:～(\d+))?番地$/u);
  if (!m) throw new Error(`Tobu 1F listing without a 番地 zone: ${zone || "(none)"}`);
  return m[2] ? Number(m[2]) - 0.5 : Number(m[1]);
};
const flankRank = (ja: string) => flanks.some(([, b]) => b === ja) ? -1 : flanks.some(([a]) => a === ja) ? 1 : 0;

// Authored preview bays (unchanged): two back-to-back islands either side of the x=-104 turn, split by the z=-20
// cross-aisle, and a three-bay row east of them. Face = one row of bays facing one aisle.
const south = [-37.2, -32.8, -28.4, -24], north = [-16, -11.6, -7.2, -2.8];
const face = (x: number, facing: number, zs: number[]) => zs.map(z => ({ point: [x, z] as PlanPoint, facing, face: `${x}` }));
const wingBays = [
  ...face(-113, -1, [...south, ...north]), ...face(-109.75, 1, [...south, ...north].reverse()),
  ...face(-99.5, -1, [-41.6, ...south, ...north]), ...face(-96.25, 1, [...south, ...north].reverse()),
];
// The 9–11 group faces the east aisle; its last bay is across that aisle, apart from the row.
const clusterBays = [...face(-86.5, -1, [-15.6, -20, -24.4]), ...face(-96.25, 1, [-41.6])];
const jewelry = ["#dcd8d0", "#c8a867", "#efe8dc"] as const;

/** Bays for the 1F listings, grouped by 番地 in the schematic walk; throws if the directory no longer fits. */
export function tobuArrivalBays(tenants: Tenant[]) {
  const ordered = tenants.map((tenant, listing) => ({ tenant, listing, rank: zoneRank(tenant.zone_text) }))
    .sort((a, b) => a.rank - b.rank || flankRank(a.tenant.ja) - flankRank(b.tenant.ja) || a.listing - b.listing);
  const wing = ordered.filter(row => row.rank <= WING), cluster = ordered.filter(row => row.rank >= CLUSTER);
  if (wing.length !== wingBays.length || cluster.length !== clusterBays.length || wing.length + cluster.length !== tenants.length)
    throw new Error(`Tobu 1F zones no longer fit the authored bays: ${wing.length}/${wingBays.length} wing, ${cluster.length}/${clusterBays.length} 9–11`);
  return [...wing.map((row, i) => ({ ...row, ...wingBays[i]! })), ...cluster.map((row, i) => ({ ...row, ...clusterBays[i]! }))];
}

export const tobuArrivalTreatment = (store: DepatoInput["store"]) => {
  const floor = store.floors.find(floor => floor.level === "1F")!;
  return {
    "1F": {
      palette: { accent: "#7a2e3a", band: "#e9d5c9", floor: "warm-grey" },
      display: "categories", finish: "retail-tile", replaceStock: true,
      features: tobuArrivalBays(floor.tenants).map(({ point, facing, listing, tenant: { category = "" } }) => ({
        point, facing, listing, display: /婦人服|紳士服/u.test(category) ? "fashion" as const : "accessories" as const,
        ...(/アクセサリー/u.test(category) ? { goods: jewelry } : {}),
      })),
    },
  } satisfies DepatoInput["floorTreatments"];
};

/** One ceiling plaque per zone per face, over the aisle at the middle of that zone's bays, reading zone_text verbatim. */
export function tobuZonePlaques(tenants: Tenant[]) {
  const runs = new Map<string, ReturnType<typeof tobuArrivalBays>>();
  for (const bay of tobuArrivalBays(tenants)) {
    const key = `${bay.face}|${bay.facing}|${bay.tenant.zone_text}`;
    runs.set(key, [...runs.get(key) ?? [], bay]);
  }
  return [...runs.values()].map(run => {
    const zone = run[0]!.tenant.zone_text!, zs = run.map(bay => bay.point[1]);
    return {
      ja: zone, en: `Directory zone${zone.includes("～") ? "s" : ""} ${zone.replace("～", "–").replace("番地", "")}`,
      x: run[0]!.point[0] + run[0]!.facing * 0.9, z: (Math.min(...zs) + Math.max(...zs)) / 2, facing: run[0]!.facing,
    };
  });
}
