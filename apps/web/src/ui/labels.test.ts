import { describe, expect, it } from "vitest";
import type { Poi, StationBundle } from "@gteki/schema";
import ikebukuro from "../../../../stations/ikebukuro/gteki/pois.json";
import { strings } from "../i18n.ts";
import { nodeLabel, poiLabel } from "./labels.ts";

/** Only the fields the labels read: node kinds and the POIs reached from nodes. */
function fixture(): StationBundle {
  return {
    nodes: [
      { id: "x4f", kind: "stair_end" },
      { id: "x36f", kind: "junction" },
      { id: "c_e1", kind: "junction" },
    ],
    pois: [
      { id: "exit-4", category: "exit", names: [{ lang: "ja", text: "4番出口" }, { lang: "en", text: "Exit 4" }], connectorNodeIds: ["x4f"] },
      { id: "exit-36", category: "exit", names: [{ lang: "ja", text: "36番出口" }, { lang: "en", text: "Exit 36" }], connectorNodeIds: ["x36f"] },
    ],
  } as unknown as StationBundle;
}

describe("node and POI labels (#203 B11)", () => {
  const ja = strings("ja");
  const en = strings("en");

  it("never shows a raw graph id: an unnamed node takes a generic localized label", () => {
    expect(nodeLabel(fixture(), "c_e1", "ja", ja)).toBe("名称未登録の地点");
    expect(nodeLabel(fixture(), "c_e1", "en", en)).toBe("Unnamed point");
  });

  it("says an exit is reached at the foot of its stairs, and only when its connector is one", () => {
    const b = fixture();
    expect(nodeLabel(b, "x4f", "ja", ja)).toBe("4番出口（階段下）");
    expect(nodeLabel(b, "x4f", "en", en)).toBe("Exit 4 (stair foot)");
    expect(nodeLabel(b, "x36f", "ja", ja)).toBe("36番出口");
  });

  it("uses the POI name in the requested language for the 3D label", () => {
    const b = fixture();
    const exit4 = b.pois.find((p) => p.id === "exit-4")!;
    expect(poiLabel(b, exit4, "en", en)).toBe("Exit 4 (stair foot)");
    expect(poiLabel(b, b.pois.find((p) => p.id === "exit-36")!, "ja", ja)).toBe("36番出口");
  });

  it("labels the Tobu Tojo central gates by their corrected names; English keeps its label and the former name still maps", () => {
    const pois = (ikebukuro as unknown as { pois: Poi[] }).pois.filter((p) => p.id.startsWith("tobu-central-gate-"));
    const b = { ...fixture(), station: { names: [] }, pois } as unknown as StationBundle;
    const gate = (n: string) => pois.find((p) => p.id === `tobu-central-gate-${n}`)!;
    expect(poiLabel(b, gate("1"), "ja", ja)).toBe("東武東上線 中央改札1");
    expect(poiLabel(b, gate("2"), "ja", ja)).toBe("東武東上線 中央改札2");
    expect(poiLabel(b, gate("2"), "en", en)).toBe("Tobu Tojo Line Central Gate 2");
    expect(poiLabel(b, gate("1"), "en", en)).toBe("東武東上線 中央改札1"); // no sourced English name: Japanese fallback, as before
    const former: Poi = { ...gate("2"), names: [{ lang: "ja", text: "東武東上線 中央2改札" }] };
    expect(poiLabel(b, former, "en", en)).toBe("Tobu Tojo Line Central Gate 2");
  });

  describe("generated toilet and lift floors use the passenger numbering", () => {
    const floor = (id: string, ordinal: number, ja: string, en: string) =>
      ({ id, ordinal, displayNames: [{ lang: "ja", text: ja }, { lang: "en", text: en }] });
    const names = (text: string) => [{ lang: "ja", text }];
    const floors = () => [floor("f1", -1, "地下1階", "B1"), floor("f3", -3, "地下4階", "B4"), floor("f6", -6, "地下7階", "B7")];
    const nodes = [{ id: "n1", floorId: "f1" }, { id: "n3", floorId: "f3" }, { id: "n6", floorId: "f6" }];
    const make = (pois: unknown[], f: unknown[] = floors()) => ({ nodes, floors: f, pois }) as unknown as StationBundle;
    const lift = { id: "poi:elevator:9", category: "elevator", names: names("エレベーター（B1・B3・B6）"), floorId: null, connectorNodeIds: ["n1", "n3", "n6"] };
    const toilet = { id: "poi:toilet:9", category: "toilet", names: names("トイレ（女性）（地下3階）"), floorId: "f3", connectorNodeIds: [] };

    it("converts source ordinals to the floor's display name in Japanese and English", () => {
      const b = make([lift, toilet]);
      expect(poiLabel(b, lift as never, "ja", ja)).toBe("エレベーター（地下1階・地下4階・地下7階）");
      expect(poiLabel(b, lift as never, "en", en)).toBe("Elevator (B1, B4, B7)");
      expect(poiLabel(b, toilet as never, "ja", ja)).toBe("トイレ（女性・地下4階）");
      expect(poiLabel(b, toilet as never, "en", en)).toBe("Restroom (women, B4)");
    });

    it("reads a one-connector layer copy from the original POI", () => {
      const b = make([lift]);
      const copy = { ...lift, connectorNodeIds: ["n3"] };
      expect(poiLabel(b, copy as never, "en", en)).toBe("Elevator (B1, B4, B7)");
    });

    it("leaves explicit English names, custom POIs and ambiguous or unmapped floors alone", () => {
      const withEn = { ...toilet, names: [...names("トイレ（女性）（地下3階）"), { lang: "en", text: "Restroom B3" }] };
      expect(poiLabel(make([withEn]), withEn as never, "en", en)).toBe("Restroom B3");
      expect(poiLabel(make([withEn]), withEn as never, "ja", ja)).toBe("トイレ（女性）（地下3階）");
      const custom = { ...toilet, id: "custom:1" };
      expect(poiLabel(make([custom]), custom as never, "ja", ja)).toBe("トイレ（女性）（地下3階）");
      const twin = { ...toilet, connectorNodeIds: ["ng3"] };
      const twice = { ...make([twin], [...floors(), floor("g3", -3, "地下4階", "B4")]), nodes: [...nodes, { id: "ng3", floorId: "g3" }] } as unknown as StationBundle;
      expect(poiLabel(twice, twin as never, "ja", ja)).toBe("トイレ（女性）（地下3階）");
      const unmapped = { ...toilet, floorId: "f1" };
      expect(poiLabel(make([unmapped]), unmapped as never, "ja", ja)).toBe("トイレ（女性）（地下3階）");
    });
  });
});
