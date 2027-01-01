import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { IK56 } from "../../../../stations/shared/yamanote/graphics.ts";
import { buildPlatform } from "../../../../stations/shared/yamanote/platform.ts";
import { collectIdentityBoards, identityBoardObjects, identityFront, identityNameCentre, identityNameCorners, identityRegionRect, intersectsRect, parseIdentityBoard, protectIdentityChip } from "./identityBoards.ts";

const mesh = () => new THREE.Mesh(new THREE.BoxGeometry(4, 2, 0.2), new THREE.MeshBasicMaterial());
describe("identity tags", () => {
  it("ignores untagged sign faces outside the name region and includes overlapping faces, including proxy boards", () => {
    const parent = new THREE.Group();
    const board = new THREE.Group();
    board.userData.gteki_identity = { regions: [{ kind: "name", min: [-1, -0.5, 0], max: [1, 0.5, 0] }] };
    const face = new THREE.Mesh(new THREE.BoxGeometry(2, 1, 0.001), new THREE.MeshBasicMaterial());
    face.position.z = 0.01; face.userData.gteki_role = "sign";
    const elsewhere = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 0.01), new THREE.MeshBasicMaterial());
    elsewhere.position.x = 5; elsewhere.userData.gteki_role = "sign";
    const mergedBatch = new THREE.Mesh(new THREE.BoxGeometry(14, 1, 0.01), new THREE.MeshBasicMaterial());
    mergedBatch.position.set(0, 0, -1); mergedBatch.userData.gteki_role = "sign";
    parent.add(board, face, elsewhere, mergedBatch); parent.updateMatrixWorld(true);
    const taggedBoard = parseIdentityBoard(board)!;
    expect(identityBoardObjects(taggedBoard, [taggedBoard])).toContain(face);
    expect(identityBoardObjects(taggedBoard, [taggedBoard])).not.toContain(elsewhere);
    expect(identityBoardObjects(taggedBoard, [taggedBoard])).not.toContain(mergedBatch);

    const proxyParent = new THREE.Group();
    const proxy = new THREE.Object3D();
    proxy.userData.gteki_identity = { regions: [{ kind: "name", min: [-1, -0.5, 0], max: [1, 0.5, 0] }] };
    const proxyFace = new THREE.Mesh(new THREE.BoxGeometry(2, 1, 0.01), new THREE.MeshBasicMaterial());
    proxyFace.position.z = 0.005; proxyFace.userData.gteki_role = "sign";
    proxyParent.add(proxy, proxyFace); proxyParent.updateMatrixWorld(true);
    const proxyBoard = parseIdentityBoard(proxy)!;
    expect(identityBoardObjects(proxyBoard, [proxyBoard])).toContain(proxyFace);
  });
  it("defaults to +Z and whole mesh bounds, independently of sign role", () => {
    const o = mesh();
    o.userData.gteki_identity = {};
    const b = parseIdentityBoard(o)!;
    expect(b.front.toArray()).toEqual([0, 0, 1]);
    expect(b.regions[0]!.kind).toBe("name");
    expect(b.regions[0]!.box.getSize(new THREE.Vector3()).toArray()).toEqual([4, 2, expect.closeTo(0.2)]);
    o.userData.gteki_role = "sign";
    expect(collectIdentityBoards(o)).toHaveLength(1);
  });
  it("uses group-local descendant bounds and transforms normal/name centre to world", () => {
    const group = new THREE.Group();
    group.position.set(10, 5, 0);
    group.rotation.y = Math.PI / 2;
    group.scale.set(2, 1, 3);
    const child = mesh();
    child.position.set(3, 0, 0);
    group.add(child);
    group.userData.gteki_identity = {};
    const b = parseIdentityBoard(group)!;
    expect(b.regions[0]!.box.getCenter(new THREE.Vector3()).distanceTo(new THREE.Vector3(3, 0, 0))).toBeLessThan(1e-6);
    expect(identityNameCentre(b).distanceTo(new THREE.Vector3(10, 5, -6))).toBeLessThan(1e-6);
    expect(identityFront(b).distanceTo(new THREE.Vector3(1, 0, 0))).toBeLessThan(1e-6);
  });
  it("transforms all name-box corners without including arrow regions", () => {
    const o = mesh(); o.position.set(10, 5, -2); o.rotation.y = Math.PI / 3; o.scale.set(2, 3, 1);
    o.userData.gteki_identity = { regions: [
      { kind: "name", min: [-1, -0.5, -0.1], max: [1, 0.5, 0.1] },
      { kind: "arrow", min: [20, 20, 20], max: [30, 30, 30] },
    ] };
    o.updateMatrixWorld(true);
    const b = parseIdentityBoard(o)!;
    const corners = identityNameCorners(b);
    expect(corners).toHaveLength(8);
    const inverse = o.matrixWorld.clone().invert();
    const local = new THREE.Box3().setFromPoints(corners.map((p) => p.clone().applyMatrix4(inverse)));
    expect(local.min.distanceTo(b.regions[0]!.box.min)).toBeLessThan(1e-8);
    expect(local.max.distanceTo(b.regions[0]!.box.max)).toBeLessThan(1e-8);
  });
  it("accepts explicit name/arrow regions without including the rest of the board", () => {
    const o = mesh();
    o.userData.gteki_identity = { front: [0, 0, 2], regions: [{ kind: "name", min: [-1, 0, 0], max: [1, 1, 0] }, { kind: "arrow", min: [1, 0, 0], max: [2, 1, 0] }] };
    expect(parseIdentityBoard(o)!.regions).toHaveLength(2);
    expect(identityNameCentre(parseIdentityBoard(o)!).y).toBe(0.5);
  });
  it.each([undefined, null, true, [], "yes", { front: [0, 0, 0] }, { front: [NaN, 0, 1] }, { front: [0, 1] }, { regions: [] }, { regions: [null] }, { regions: [{ kind: "arrow", min: [0, 0, 0], max: [1, 1, 1] }] }, { regions: [{ kind: "name", min: [1, 0, 0], max: [0, 1, 1] }] }, { regions: [{ kind: "name", min: [0, 0, 0], max: [Infinity, 1, 1] }] }])("ignores malformed tag %j", (tag) => {
    const o = mesh(); o.userData.gteki_identity = tag;
    expect(parseIdentityBoard(o)).toBeNull();
  });
  it("ignores an empty group with no explicit regions", () => {
    const o = new THREE.Group(); o.userData.gteki_identity = {};
    expect(parseIdentityBoard(o)).toBeNull();
  });
});

describe("identity screen regions and chip protection", () => {
  const region = { x0: 100, y0: 100, x1: 250, y1: 150 };
  const chip = { x0: 125, y0: 120, x1: 225, y1: 146 };
  const viewportHeight = 845;
  it("hides an intersecting unselected chip when the nearest clear side is past the max nudge", () => {
    expect(protectIdentityChip(chip, false, [region], viewportHeight)).toEqual({ hidden: true, offsetY: 0 });
  });
  it("nudges an unselected chip to the nearest clear side within the max nudge", () => {
    // 2 px overlap at the top of the region: the clear position above is 24 px up, the cap itself.
    const edge = { ...chip, y0: 96, y1: 122 };
    const result = protectIdentityChip(edge, false, [region], viewportHeight);
    expect(result).toEqual({ hidden: false, offsetY: -24 });
    expect(intersectsRect({ ...edge, y0: edge.y0 + result.offsetY, y1: edge.y1 + result.offsetY }, region)).toBe(false);
  });
  it("leaves non-overlapping chips untouched, including selected chips", () => {
    for (const selected of [false, true]) expect(protectIdentityChip({ ...chip, x0: 300, x1: 400 }, selected, [region], viewportHeight)).toEqual({ hidden: false, offsetY: 0 });
  });
  it.each([region, { ...region, y0: 0 }])("offsets selected chips above if room, else below", (r) => {
    const result = protectIdentityChip(chip, true, [r], viewportHeight);
    expect(result.hidden).toBe(false);
    expect(result.offsetY < 0).toBe(r.y0 > 0);
    expect(intersectsRect({ ...chip, y0: chip.y0 + result.offsetY, y1: chip.y1 + result.offsetY }, r)).toBe(false);
  });
  it("clears all horizontally overlapping name/arrow regions without accumulating offsets", () => {
    const regions = [{ ...region, y0: 75, y1: 95 }, region, { ...region, y0: 155, y1: 180 }];
    const result = protectIdentityChip(chip, true, regions, viewportHeight);
    for (const r of regions) expect(intersectsRect({ ...chip, y0: chip.y0 + result.offsetY, y1: chip.y1 + result.offsetY }, r)).toBe(false);
    expect(protectIdentityChip(chip, true, regions, viewportHeight)).toEqual(result);
  });
  it("uses available space between disjoint boards instead of moving an endpoint off screen", () => {
    const regions = [{ ...region, y0: 0, y1: 10 }, region, { ...region, y0: 800, y1: 840 }];
    const result = protectIdentityChip(chip, true, regions, viewportHeight);
    expect(chip.y0 + result.offsetY).toBeGreaterThanOrEqual(0);
    expect(chip.y1 + result.offsetY).toBeLessThanOrEqual(region.y0);
    for (const r of regions) expect(intersectsRect({ ...chip, y0: chip.y0 + result.offsetY, y1: chip.y1 + result.offsetY }, r)).toBe(false);
  });
  it("clamps a selected chip to the bottom edge when the boards leave no room below", () => {
    // A region reaching the bottom of a short viewport: the only clear side would be past the edge.
    const result = protectIdentityChip(chip, true, [{ ...region, y0: 0, y1: 300 }], 300);
    const y0 = chip.y0 + result.offsetY, y1 = chip.y1 + result.offsetY;
    expect(y0).toBeGreaterThanOrEqual(0);
    expect(y1).toBe(300);
  });
  it("projects transformed regions in CSS pixels and rejects boxes behind or outside the frustum", () => {
    const camera = new THREE.PerspectiveCamera(50, 1, 0.05, 100);
    camera.position.z = 10; camera.updateMatrixWorld(true);
    const o = mesh(); o.updateMatrixWorld(true);
    const box = new THREE.Box3(new THREE.Vector3(-1, -1, 0), new THREE.Vector3(1, 1, 0));
    const rect = identityRegionRect(box, o, camera, 400, 400)!;
    expect(rect.x0).toBeLessThan(200); expect(rect.x1).toBeGreaterThan(200);
    expect(rect.y0).toBeLessThan(200); expect(rect.y1).toBeGreaterThan(200);
    o.position.z = 11; o.updateMatrixWorld(true);
    expect(identityRegionRect(box, o, camera, 400, 400)).toBeNull();
    o.position.set(100, 0, 0); o.updateMatrixWorld(true);
    expect(identityRegionRect(box, o, camera, 400, 400)).toBeNull();
  });
  it("clips a region crossing the near plane without non-finite rectangles", () => {
    const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100); camera.updateMatrixWorld(true);
    const o = mesh(); o.updateMatrixWorld(true);
    const box = new THREE.Box3(new THREE.Vector3(-1, -1, -1), new THREE.Vector3(1, 1, 1));
    const rect = identityRegionRect(box, o, camera, 400, 400)!;
    expect(Object.values(rect).every(Number.isFinite)).toBe(true);
    expect(rect.x0).toBeLessThan(0); expect(rect.x1).toBeGreaterThan(400);
  });
});

describe("Ikebukuro 5/6 platform panels protect labels", () => {
  const ink = new Proxy({}, {
    get: (_, key) => key === "measureText" ? () => ({ width: 10 })
      : key === "createRadialGradient" || key === "createLinearGradient" ? () => ({ addColorStop() {} })
      : () => undefined,
    set: () => true,
  });
  const built56 = () => {
    vi.stubGlobal("document", { createElement: () => ({ width: 0, height: 0, getContext: () => ink }) });
    const built = buildPlatform({ station: "ikebukuro", number: 6, width: 14, length: 68 }, true, false);
    built.root.updateMatrixWorld(true);
    return built;
  };

  it("collects every built 5/6 panel as a protect-only board of its own screen area", () => {
    const built = built56();
    try {
      const boards = collectIdentityBoards(built.root);
      // Five sets of two cases, each with a front and a back: 20 readable panel faces.
      expect(boards).toHaveLength(20);
      expect(boards.every((b) => b.protectOnly)).toBe(true);
      for (const board of boards) {
        expect(board.regions).toHaveLength(1);
        const size = new THREE.Box3().setFromPoints(identityNameCorners(board)).getSize(new THREE.Vector3());
        expect(size.x).toBeCloseTo(IK56.screenW, 4);
        expect(size.y).toBeCloseTo(IK56.screenH, 4);
      }
      expect(boards.filter((b) => !b.protectOnly)).toEqual([]);
    } finally {
      built.dispose();
      vi.unstubAllGlobals();
    }
  });

  it("moves a selected label clear of the panel and clears an unselected one, restoring both once clear", () => {
    const built = built56();
    try {
      const boards = collectIdentityBoards(built.root);
      const camera = new THREE.PerspectiveCamera(50, 390 / 845, 0.05, 100);
      camera.position.set(0.37 + IK56.centres[0]!, 2.79, 5);
      camera.lookAt(0.37 + IK56.centres[0]!, 2.79, -1.26);
      camera.updateMatrixWorld(true);
      camera.updateProjectionMatrix();
      const readable = boards.filter((b) => identityFront(b).dot(camera.position.clone().sub(identityNameCentre(b))) > 0);
      expect(readable.length).toBeGreaterThan(0);
      const board = readable.reduce((a, b) => identityNameCentre(b).distanceToSquared(camera.position) < identityNameCentre(a).distanceToSquared(camera.position) ? b : a);
      const rects = board.regions.map((r) => identityRegionRect(r.box, board.object, camera, 390, 845)).filter((r) => r !== null);
      expect(rects).toHaveLength(1);
      const region = rects[0]!;
      const cx = (region.x0 + region.x1) / 2, cy = (region.y0 + region.y1) / 2;
      const chip = { x0: cx - 50, x1: cx + 50, y0: cy - 13, y1: cy + 13 };
      expect(intersectsRect(chip, region)).toBe(true);

      // The selected destination stays on screen, identifiable and clear of the printed text.
      const selected = protectIdentityChip(chip, true, [region], 845);
      expect(selected.hidden).toBe(false);
      const moved = { ...chip, y0: chip.y0 + selected.offsetY, y1: chip.y1 + selected.offsetY };
      expect(intersectsRect(moved, region)).toBe(false);
      expect(moved.y0).toBeGreaterThanOrEqual(0);
      expect(moved.y1).toBeLessThanOrEqual(845);

      // An unselected label over the board is cleared (nudged off or hidden), never left over it.
      const ordinary = protectIdentityChip(chip, false, [region], 845);
      if (ordinary.hidden) expect(ordinary.offsetY).toBe(0);
      else expect(intersectsRect({ ...chip, y0: chip.y0 + ordinary.offsetY, y1: chip.y1 + ordinary.offsetY }, region)).toBe(false);

      // Once clear of the board both are restored to their anchor.
      const clear = { ...chip, x0: 1000, x1: 1080 };
      expect(protectIdentityChip(clear, true, [region], 845)).toEqual({ hidden: false, offsetY: 0 });
      expect(protectIdentityChip(clear, false, [region], 845)).toEqual({ hidden: false, offsetY: 0 });
    } finally {
      built.dispose();
      vi.unstubAllGlobals();
    }
  });

  it("marks protect-only panels separately from station identity boards", () => {
    const o = mesh();
    o.userData.gteki_identity = { protectOnly: true, regions: [{ kind: "name", min: [-0.5, -0.5, 0], max: [0.5, 0.5, 0] }] };
    expect(parseIdentityBoard(o)!.protectOnly).toBe(true);
    o.userData.gteki_identity = {};
    expect(parseIdentityBoard(o)!.protectOnly).toBe(false);
  });
});
