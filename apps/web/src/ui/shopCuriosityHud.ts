// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { nodeDisplayZ } from "@gteki/navigation";
import type { Poi, StationBundle } from "@gteki/schema";
import { classifyShop, shopThought, ShopCuriosityController, type ShopCuriosityPoi } from "../../../../stations/shared/shop-curiosity.ts";
import type { ExplorerPose } from "../explorer/explorer.ts";
import { pick, type Lang } from "../i18n.ts";

type Shop = ShopCuriosityPoi & { poi: Poi; thought: ReturnType<typeof shopThought> };

export class ShopCuriosityHud {
  private readonly pill = document.createElement("aside");
  private readonly name = document.createElement("strong");
  private readonly ja = document.createElement("span");
  private readonly en = document.createElement("span");
  private readonly go = document.createElement("button");
  private controller: ShopCuriosityController<Shop> | null = null;
  private shown: Shop | null = null;
  private lang: Lang | undefined;

  constructor(root: HTMLElement, onGo: (poi: Poi) => void) {
    const paw = document.createElement("span");
    const copy = document.createElement("div");
    paw.textContent = "🐾";
    paw.setAttribute("aria-hidden", "true");
    this.pill.className = "shop-curiosity";
    this.ja.lang = "ja";
    this.en.lang = "en";
    copy.className = "shop-curiosity-copy";
    copy.setAttribute("aria-live", "polite");
    copy.append(this.name, this.ja, this.en);
    this.go.type = "button";
    this.go.addEventListener("click", () => {
      if (this.shown) onGo(this.shown.poi);
    });
    this.pill.append(paw, copy, this.go);
    root.append(this.pill);
  }

  setStation(bundle: StationBundle | null): void {
    this.shown = null;
    this.pill.classList.remove("visible");
    if (!bundle) {
      this.controller = null;
      return;
    }

    const nodes = new Map(bundle.nodes.map((node) => [node.id, node]));
    const floors = new Map(bundle.floors.map((floor) => [floor.id, floor]));
    const shops: Shop[] = [];
    for (const poi of bundle.pois) {
      if (poi.category !== "shop") continue;
      const connector = nodes.get(poi.connectorNodeIds[0] ?? "");
      const point = poi.displayPosition ?? connector?.position;
      if (!point) continue;
      const floorZ = poi.floorId ? floors.get(poi.floorId)?.renderElevationM : undefined;
      const z = point.z ?? floorZ ?? (connector ? nodeDisplayZ(connector, floors.get(connector.floorId)).z : null);
      const names = [...poi.names, ...poi.aliases].map(({ text }) => text);
      // Directory entries have no position of their own. A matching entry can supply a category.
      const tenant = bundle.tenants?.find((entry) =>
        entry.poiId === poi.id && entry.names.some(({ text }) => names.includes(text)));
      const category = [poi.category, ...(tenant?.category ?? []).map(({ text }) => text)].join(" ");
      shops.push({ id: poi.id, category: poi.category, position: { ...point, z }, poi,
        thought: shopThought(classifyShop(names.join(" "), category)) });
    }
    this.controller = new ShopCuriosityController(shops);
  }

  update(pose: ExplorerPose | null, lang: Lang, nowMs: number): void {
    const position = pose?.mode === "walk" ? { x: pose.east, y: pose.north, z: pose.up } : null;
    const shop = this.controller?.update(position, nowMs) ?? null;
    if (shop === this.shown && lang === this.lang) return;
    this.shown = shop;
    this.lang = lang;
    this.pill.classList.toggle("visible", shop !== null);
    if (!shop) return;
    this.pill.lang = lang;
    this.name.textContent = pick(shop.poi.names, lang);
    this.ja.textContent = shop.thought.ja;
    this.en.textContent = shop.thought.en;
    this.go.textContent = lang === "ja" ? "案内" : "Go";
    this.go.hidden = shop.poi.connectorNodeIds.length === 0;
  }
}
