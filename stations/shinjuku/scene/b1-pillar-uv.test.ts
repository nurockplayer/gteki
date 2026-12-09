import { expect, it } from "vitest";
import { loadShinjukuBundle } from "../data/bundle.ts";
import planJson from "../data/plan.json" with { type: "json" };
import { cladWallGeometry } from "./build.ts";
import { buildLayout, type Plan } from "./layout.ts";

it("keeps the magenta stripe level on the B1 stair-opening pillar faces", () => {
  const { bundle } = loadShinjukuBundle();
  const layout = buildLayout(bundle, planJson as unknown as Plan);
  const level = layout.levels.find(({ label }) => label === "B1")!;
  const stripeY = level.z + 2.305;
  const walls = [...level.walls, ...layout.cornerFills.filter((wall) => wall.level === level.label)];
  for (const [minY, maxY] of [[178.35, 179.45], [185.1, 186.1]] as const) {
    const faces = walls.filter((wall) => wall.finish === "shaft" && wall.zMin < stripeY && wall.zMax > stripeY &&
      [wall.a, wall.b].every(({ x, y }) => x > -17 && x < -11 && y > minY && y < maxY));
    expect(faces.length).toBeGreaterThan(0);
    for (const wall of faces) {
      const geometry = cladWallGeometry([wall], level)!;
      const position = geometry.getAttribute("position"), uv = geometry.getAttribute("uv");
      for (let i = 0; i < position.count; i++) {
        expect(uv.getY(i)).toBeCloseTo((position.getY(i) - level.z) / 3.2, 6);
      }
      geometry.dispose();
    }
  }

  for (const [cornerX, cornerY] of [[-12.902, 178.381], [-11.123, 185.151], [-16.821, 179.411], [-15.043, 186.181]] as const) {
    const atCorner = (x: number, y: number) => Math.hypot(x - cornerX, y - cornerY) < 1e-5;
    const adjoining = walls.filter((wall) => wall.finish === "shaft" &&
      [wall.a, wall.b].some(({ x, y }) => atCorner(x, y)));
    expect(adjoining).toHaveLength(2);
    for (const wall of adjoining) {
      const geometry = cladWallGeometry([wall], level)!;
      const position = geometry.getAttribute("position"), uv = geometry.getAttribute("uv");
      const datums = [];
      for (let i = 0; i < position.count; i++) {
        if (atCorner(position.getX(i), -position.getZ(i))) datums.push(position.getY(i) - 3.2 * uv.getY(i));
      }
      geometry.dispose();
      expect(datums).toHaveLength(2);
      for (const datum of datums) expect(datum).toBeCloseTo(level.z, 5);
    }
  }

  // The paid-concourse camera sees the tip of this landing return behind the pillar.
  const landingReturn = walls.find((wall) => wall.finish === "shaft" && wall.a.x === -10.964 && wall.a.y === 183.248 &&
    Math.hypot(wall.b.x + 11.58047, wall.b.y - 183.41009) < 1e-5)!;
  const geometry = cladWallGeometry([landingReturn], level)!;
  const position = geometry.getAttribute("position"), uv = geometry.getAttribute("uv");
  const datum = position.getY(0) - 3.2 * uv.getY(0);
  geometry.dispose();
  expect(datum).toBeCloseTo(level.z, 5);
}, 30_000);
