import * as THREE from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Explorer } from "./explorer.ts";
import { FLOOR_BAND_M, OCCLUDED_FADE_MAX_M, OcclusionSweep, labelState, onFocusFloor, type LabelOcclusion } from "./labelVisibility.ts";

describe("label visibility", () => {
  it("keeps every floor in focus in overview and only the walker's floor otherwise", () => {
    expect(onFocusFloor(-12, null)).toBe(true);
    expect(onFocusFloor(-6.2, -6)).toBe(true);
    expect(onFocusFloor(-6 + FLOOR_BAND_M, -6)).toBe(true);
    expect(onFocusFloor(-12, -6)).toBe(false);
    expect(onFocusFloor(0, -6)).toBe(false);
  });

  const at = (occluded: LabelOcclusion, distance: number, rest: { onFocusFloor?: boolean; selected?: boolean; overview?: boolean } = {}) =>
    labelState({ occluded, distance, onFocusFloor: true, selected: false, overview: false, ...rest });

  it("separates the JR deck from nearby street exits without losing a selected destination", () => {
    const deck = new Set(["jr-1f"]), streetLevels = new Set(["street", "depato-tobu-ikebukuro-1F-floor"]);
    const street = onFocusFloor(32.5, 32.21, "street", deck);
    expect(street).toBe(false);
    expect(at("none", 10, { onFocusFloor: street })).toBe("hidden");
    expect(at("none", 10, { onFocusFloor: street, selected: true })).toBe("faded");
    expect(onFocusFloor(32.21, 32.5, "jr-1f", streetLevels)).toBe(false);
    expect(onFocusFloor(32.41, 33.168, "depato-tobu-ikebukuro-1F-floor", streetLevels)).toBe(true);
    expect(onFocusFloor(32.21, 32.21, "jr-1f", deck)).toBe(true);
    expect(onFocusFloor(32.5, 32.21, "street", null)).toBe(true);
    expect(onFocusFloor(32.5, null, "street", deck)).toBe(true);
  });

  it("shows unoccluded labels at any distance and fades geometry-occluded ones near the camera", () => {
    expect(at("none", 5)).toBe("shown");
    expect(at("none", OCCLUDED_FADE_MAX_M * 3)).toBe("shown");
    expect(at("geometry", 5)).toBe("faded");
    expect(at("geometry", OCCLUDED_FADE_MAX_M)).toBe("faded");
  });

  it("hides labels behind a sign, near or far: the sign carries its own text", () => {
    expect(at("sign", 1)).toBe("hidden");
    expect(at("sign", 6)).toBe("hidden");
    expect(at("sign", OCCLUDED_FADE_MAX_M * 3)).toBe("hidden");
  });

  it("hides geometry-occluded labels farther than OCCLUDED_FADE_MAX_M", () => {
    expect(at("geometry", OCCLUDED_FADE_MAX_M + 0.1)).toBe("hidden");
    expect(at("geometry", 95)).toBe("hidden");
  });

  it("fades distant geometry-occluded labels in overview but still hides labels behind signs", () => {
    expect(at("geometry", 95, { overview: true })).toBe("faded");
    expect(at("sign", 95, { overview: true })).toBe("hidden");
  });

  it("hides unselected labels on other floors whatever blocks them", () => {
    for (const o of ["none", "geometry", "sign"] as const) expect(at(o, 5, { onFocusFloor: false })).toBe("hidden");
  });

  it("keeps the selected origin and destination readable through geometry and signs, faded on other floors", () => {
    for (const o of ["none", "geometry", "sign"] as const) {
      for (const distance of [5, OCCLUDED_FADE_MAX_M * 3]) {
        expect(at(o, distance, { selected: true })).toBe("shown");
        expect(at(o, distance, { selected: true, onFocusFloor: false })).toBe("faded");
      }
    }
  });
});

describe("occlusion sweep", () => {
  const drain = (sweep: OcclusionSweep, count: number, max = Infinity) => {
    const out: number[] = [];
    while (sweep.pending && out.length < max) out.push(sweep.take(count));
    return out;
  };

  it("has nothing to do until invalidated and stops after one full sweep", () => {
    const sweep = new OcclusionSweep();
    expect(sweep.pending).toBe(false);
    sweep.invalidate(10);
    expect(drain(sweep, 10, 4)).toEqual([0, 1, 2, 3]); // a frame's budget
    expect(drain(sweep, 10, 4)).toEqual([4, 5, 6, 7]);
    expect(drain(sweep, 10, 4)).toEqual([8, 9]);
    expect(sweep.pending).toBe(false);
  });

  it("continues round-robin from where it stopped when the view changes again", () => {
    const sweep = new OcclusionSweep();
    sweep.invalidate(5);
    drain(sweep, 5, 3);
    sweep.invalidate(5);
    expect(drain(sweep, 5)).toEqual([3, 4, 0, 1, 2]);
  });

  it("wraps a cursor left beyond a smaller, rebuilt label set", () => {
    const sweep = new OcclusionSweep();
    sweep.invalidate(10);
    drain(sweep, 10, 7);
    sweep.invalidate(3);
    expect(drain(sweep, 3)).toEqual([1, 2, 0]);
    sweep.invalidate(0);
    expect(drain(sweep, 0)).toEqual([]);
  });
});

describe("goldenFrame label sweep", () => {
  afterEach(() => { vi.restoreAllMocks(); });

  /** Ten labels last checked from another camera, with the earlier sweep finished just now or still under way. */
  const stand = (held: boolean, earlier: "finished" | "under way") => {
    let clock = 1000;
    vi.spyOn(performance, "now").mockImplementation(() => clock);
    const labelSweep = new OcclusionSweep();
    labelSweep.invalidate(10);
    for (let i = 0; i < (earlier === "finished" ? 10 : 7); i++) labelSweep.take(10);
    const camera = new THREE.PerspectiveCamera();
    camera.position.set(0, 0, 10);
    const poiLabels = Array.from({ length: 10 }, () => ({
      obj: { matrixWorld: new THREE.Matrix4(), visible: true, element: { textContent: "", classList: { toggle: () => {} } } },
      groundY: 0, floorId: null, occluded: "none", state: "shown", selected: false, decluttered: false,
      size: { w: 10, h: 10 }, identityHidden: false, identityOffsetY: 0, reshownUntil: 0,
    }));
    const seenByDeclutter: string[][] = [];
    const frame = vi.fn(() => explorer.updateLabels(1 / 60));
    const rays = vi.fn(() => { clock += 1; return "geometry"; }); // each ray alone overruns the frame budget
    const explorer = Object.assign(Object.create(Explorer.prototype), {
      framesHeld: held, mode: "walk", labelMode: "walk", quality: "low", camera, poiLabels, labelSweep, labelSweepDoneAt: clock,
      labelCamPos: new THREE.Vector3(), labelCamQuat: new THREE.Quaternion(), labelAt: new THREE.Vector3(),
      pos: new THREE.Vector3(), viewSize: { w: 100, h: 100 }, goldenRenderState: () => null, frame,
      refreshOccluders: () => {}, updateIdentityLabels: () => {}, labelOccluded: rays,
      updateDeclutter: () => { seenByDeclutter.push(poiLabels.map((l) => l.state)); },
    });
    return { explorer, frame, rays, seenByDeclutter };
  };

  it.each(["finished", "under way"] as const)("rechecks every label before declutter in one held frame, with the earlier sweep %s", (earlier) => {
    const { explorer, frame, rays, seenByDeclutter } = stand(true, earlier);
    explorer.goldenFrame();
    expect(frame).toHaveBeenCalledOnce();
    expect(rays).toHaveBeenCalledTimes(10);
    expect(seenByDeclutter).toEqual([Array(10).fill("faded")]);
  });

  it("keeps the frame budget when frames are not held, and after a held frame", () => {
    const running = stand(false, "under way");
    running.explorer.goldenFrame();
    expect(running.rays).toHaveBeenCalledTimes(1);
    const held = stand(true, "finished");
    held.explorer.goldenFrame();
    held.explorer.updateLabels(1 / 60);
    expect(held.rays).toHaveBeenCalledTimes(10);
  });
});

describe("Yoyogi opposite platform label", () => {
  afterEach(() => { vi.restoreAllMocks(); });

  it("hides the unselected platform label of the other side in walk mode only", () => {
    vi.spyOn(performance, "now").mockReturnValue(1000);
    const label = (poiId: string, x: number, selected = false) => ({
      poiId, obj: { matrixWorld: new THREE.Matrix4().setPosition(x, 0, 0), visible: true, element: { textContent: "", classList: { toggle: () => {} } } },
      groundY: 0, floorId: "platforms", occluded: "none", state: "shown", selected, decluttered: false,
      size: { w: 10, h: 10 }, identityHidden: false, identityOffsetY: 0, reshownUntil: 0,
    });
    const poiLabels = [label("poi-platform-1", -5), label("poi-platform-2", 5), label("poi-west-gate", 4)];
    const camera = new THREE.PerspectiveCamera();
    camera.position.set(0, 0, 10);
    const explorer = Object.assign(Object.create(Explorer.prototype), {
      station: { key: "yoyogi" }, mode: "walk", labelMode: "walk", quality: "low", camera, poiLabels, labelSweep: new OcclusionSweep(), labelSweepDoneAt: 1000,
      labelCamPos: new THREE.Vector3(), labelCamQuat: new THREE.Quaternion(), labelAt: new THREE.Vector3(),
      pos: new THREE.Vector3(-4, 0, 0), viewSize: { w: 100, h: 100 },
      refreshOccluders: () => {}, updateIdentityLabels: () => {}, labelOccluded: () => "none", updateDeclutter: () => {},
    });
    const states = () => { explorer.updateLabels(1 / 60); return poiLabels.map((l) => l.state); };
    expect(states()).toEqual(["shown", "hidden", "shown"]);
    explorer.pos.set(4, 0, 0);
    expect(states()).toEqual(["hidden", "shown", "shown"]);
    poiLabels[0]!.selected = true;
    expect(states()).toEqual(["shown", "shown", "shown"]);
    poiLabels[0]!.selected = false;
    explorer.mode = "overview";
    expect(states()).toEqual(["shown", "shown", "shown"]);
    explorer.mode = "walk";
    explorer.station = { key: "shinjuku" };
    expect(states()).toEqual(["shown", "shown", "shown"]);
  });

  it("hides selected off-floor labels only when an area's labelFloorsAt opts in (#2775)", () => {
    expect(labelState({ occluded: "none", distance: 10, onFocusFloor: false, selected: true, overview: false, hideSelectedOffFloor: true })).toBe("hidden");
    expect(labelState({ occluded: "none", distance: 10, onFocusFloor: true, selected: true, overview: false, hideSelectedOffFloor: true })).toBe("shown");
    expect(labelState({ occluded: "none", distance: 10, onFocusFloor: false, selected: true, overview: false })).toBe("faded");

    vi.spyOn(performance, "now").mockReturnValue(1000);
    const makeLabel = (poiId: string, floorId: string, groundY: number) => ({
      poiId, obj: { matrixWorld: new THREE.Matrix4().setPosition(0, groundY, 0), visible: true, element: { textContent: "", classList: { toggle: () => {} } } },
      groundY, floorId, occluded: "none" as const, state: "shown" as const, selected: true, decluttered: false,
      size: { w: 10, h: 10 }, identityHidden: false, identityOffsetY: 0, reshownUntil: 0,
    });
    const poiLabels = [makeLabel("poi:platform:oedo", "toei-nwd-m6", -42.87), makeLabel("poi:gate:1", "toei-nwd-m1", -7.8)];
    const camera = new THREE.PerspectiveCamera();
    camera.position.set(0, -10, 10);
    const m08Floors = Object.assign(new Set(["rail:metro-m08:metro-m08-b2"]), { hideSelected: true as const });
    const ikeFloors = new Set(["jr-1f"]);
    let floors: (ReadonlySet<string> & { readonly hideSelected?: boolean }) | null = m08Floors;
    const explorer = Object.assign(Object.create(Explorer.prototype), {
      station: { key: "shinjuku" }, stationScene: { labelFloorsAt: () => floors },
      mode: "walk", labelMode: "walk", quality: "low", camera, poiLabels, labelSweep: new OcclusionSweep(), labelSweepDoneAt: 1000,
      labelCamPos: new THREE.Vector3(), labelCamQuat: new THREE.Quaternion(), labelAt: new THREE.Vector3(),
      pos: new THREE.Vector3(0, -12, 0), viewSize: { w: 100, h: 100 },
      refreshOccluders: () => {}, updateIdentityLabels: () => {}, labelOccluded: () => "none", updateDeclutter: () => {},
    });
    const states = () => { explorer.updateLabels(1 / 60); return poiLabels.map((l) => l.state); };
    expect(states()).toEqual(["hidden", "hidden"]);
    floors = ikeFloors;
    expect(states()).toEqual(["faded", "faded"]);
    floors = null;
    explorer.pos.set(0, -7.8, 0);
    expect(states()).toEqual(["faded", "shown"]);
  });
});
