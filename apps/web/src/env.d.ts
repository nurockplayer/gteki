/// <reference types="vite/client" />

declare module "virtual:gteki-stations" {
  export interface DiscoveredStationModule {
    dir: string;
    /** Link-only: opens from its exact address, never listed or searched. */
    trial?: true;
    /** The manifest's list fields only (station names, synthetic, identity names), or null/absent: then list from `manifest()`. */
    label?: unknown;
    manifest: () => Promise<unknown>;
    graph: () => Promise<unknown>;
    pois: () => Promise<unknown>;
    /** The optional gteki/tenants.json (store brand directory, #419); null when the station has none. */
    tenants?: (() => Promise<unknown>) | null;
    privateRegions?: () => Promise<import("./explorer/privateLevels.ts").PolygonRegion[]>;
    scene: (() => Promise<unknown>) | null;
    assets: Record<string, () => Promise<string>>;
  }
  export const stations: DiscoveredStationModule[];
  export const privateBuild: boolean;
}

declare module "virtual:gteki-field-private" {
  const stations: Record<string, import("./field/route.ts").PrivateFieldData>;
  export default stations;
}
