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

import { Kit } from "../../../../stations/shared/yamanote/kit.ts";

it("renders JR platform instanced paving and glass with native materials", () => {
  const kit = new Kit({ station: "ikebukuro", number: 7, width: 9, length: 220 });
  kit.box(0, 0, 0, 1, 1, 1, 0x998877);
  kit.box(1, 0, 0, 1, 1, 1, 0x889999, "glass");
  const root = kit.build();
  root.traverse(o => { o.userData.astraSkin = false; });
  const skin = new NativeSkin({ day: true, streetY: 32, floors: [32] });
  skin.apply(root);
  expect((root.children[0] as Mesh).material).toMatchObject({ isNodeMaterial: true, transparent: false });
  expect((root.children[1] as Mesh).material).toMatchObject({ isNodeMaterial: true, transparent: true, depthWrite: false });
  skin.restore();
});
