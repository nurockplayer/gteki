import { expect, it } from "vitest";
import { BoxGeometry, Mesh, MeshStandardMaterial, Texture } from "three";
import { NativeSkin } from "./nativeSkin.ts";

it("reuses native station finishes and restores the original materials on release", () => {
  const source = new MeshStandardMaterial({ map: new Texture(), vertexColors: true, metalness: 0.9 });
  const mesh = new Mesh(new BoxGeometry(), [source, source]);
  const skin = new NativeSkin({ day: true, streetY: 1, floors: [-5, 1] });
  skin.apply(mesh);
  const twin = mesh.material[0]!;
  expect(twin).toMatchObject({ isNodeMaterial: true, map: source.map, vertexColors: true });
  expect(mesh.material[1]).toBe(twin);
  skin.apply(mesh);
  expect(mesh.material[0]).toBe(twin);
  skin.restore();
  expect(mesh.material[0]).toBe(source);
});
