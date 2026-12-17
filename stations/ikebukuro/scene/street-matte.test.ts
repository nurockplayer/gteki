// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import * as THREE from "three";
import { expect, it } from "vitest";
import { loadBundle } from "../../../packages/godot/src/load-bundle.ts";
import { loadScene } from "../../../packages/godot/src/route-clip-audit.ts";
import { stairwellWells } from "../../../apps/web/src/explorer/stairwellCut.ts";
import { X18_MOUTH } from "./exit18_mouth.ts";
import { EXIT_KIOSKS } from "./exitKiosks.ts";
import { X25_MOUTH } from "./exit25_mouth.ts";
import { X32_MOUTH } from "./exit32_mouth.ts";

// Pixel centres in the 1024 × 624 forward views, from the last segment of the actual stair.
const samples = {
  x27: [[35,420,"gap"], [114,380,"gap"], [220,363,"gap"], [525,387,"ctx_road_t01_01"], [140,332,"ctx_bldg_t01_00"]],
  x34: [[73,293,"gap"], [325,290,"gap"], [369,284,"gap"], [450,276,"gap"], [511,390,"ctx_road_t01_01"]],
  // The large grey foreground and ceiling are real building geometry. Only the distant slit misses.
  x37: [[512,370,"ctx_bldg_t01_00"], [512,97,"ctx_bldg_t01_00"], [773,277,"gap"]],
  x39: [[640,302,"gap"], [690,299,"gap"], [733,296,"gap"], [620,417,"ctx_road_t01_00"], [881,320,"ctx_bldg_t01_00"]],
} as const;

it.each(["low","high"] as const)("backs missing street pixels and preserves the surveyed context and stair wells (%s)", async quality => {
  const bundle = await loadBundle("stations/ikebukuro"), scene = await loadScene("ikebukuro", bundle, quality);
  const host = new THREE.Scene(); host.fog = new THREE.Fog(0,25,180); host.add(scene.root);
  const camera = new THREE.PerspectiveCamera(68,1024/624,.025,900), ray = new THREE.Raycaster();
  let disposed = 0;
  try {
    camera.position.y = 34;
    scene.update?.(0,0,camera); host.updateMatrixWorld(true);
    const ctx = scene.root.getObjectByName("street-context")!;
    const matte = ctx.getObjectByName("ikebukuro-street-matte") as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
    expect(matte.userData).toMatchObject({ gteki_role: "context", visual_only: true, navigation_use: "NOT_FOR_ROUTING" });
    expect(matte.material).toMatchObject({ transparent: true, side: THREE.FrontSide, depthFunc: THREE.EqualDepth, depthTest: true, depthWrite: false });
    expect(matte.material.vertexShader).toContain(".xyww");
    expect(matte.material.fragmentShader).toContain("gl_FragDepth = 1.0;");
    expect(matte.renderOrder).toBeGreaterThan(-10); // StreetBackdrop sky first
    expect(matte.geometry.getAttribute("position").count / 3).toBeLessThan(4096);
    expect([...scene.walkable,...(scene.colliders??[]),...(scene.cameraBlockers??[])].some(o=>o===matte)).toBe(false);
    for (const resource of [matte.geometry, matte.material]) resource.addEventListener("dispose", () => disposed++);
    const original: THREE.Mesh[] = [];
    ctx.traverseVisible(m => { if (m instanceof THREE.Mesh && /^ctx_(road|bldg)_t/.test(m.name)) original.push(m); });
    expect(original).toHaveLength(8);
    // A test-only copy allows geometry checks without enabling selection on the real object.
    const proxy = new THREE.Mesh(matte.geometry,matte.material);
    proxy.matrixWorld.copy(matte.matrixWorld);
    for (const [id,pixels] of Object.entries(samples)) {
      const line = bundle.edges.find(e => e.to===id)!.geometry!;
      const top = line.at(-1)!, last = line.at(-2)!;
      camera.position.set(top.x,top.z!+1.62,-top.y);
      const forward = new THREE.Vector3(top.x-last.x,0,last.y-top.y).normalize().setY(-.1);
      camera.lookAt(camera.position.clone().add(forward)); camera.updateMatrixWorld();
      for (const [x,y,source] of pixels) {
        ray.setFromCamera(new THREE.Vector2((x+.5)/512-1,1-(y+.5)/312),camera);
        const key = id+" pixel "+x+", "+y;
        expect(ray.intersectObjects(original,false)[0]?.object.name??"gap",key).toBe(source);
        if (source==="gap") {
          expect(ray.intersectObject(matte),key).toHaveLength(0);
          expect(ray.intersectObject(proxy)[0]?.point.y,key).toBeCloseTo(31,4);
        }
      }
    }
    // Look down into the graph wells, measured apertures and off-axis lower switchback.
    const open = (x:number,z:number) => {
      ray.set(new THREE.Vector3(x,35,z),new THREE.Vector3(0,-1,0));
      expect(ray.intersectObject(proxy),x+", "+z).toHaveLength(0);
    };
    const exits = new Set(bundle.nodes.filter(n=>n.kind==="exit" && n.floorId==="street").map(n=>n.id));
    const wells = stairwellWells(bundle,e=>!e.closed && (exits.has(e.from)||exits.has(e.to)));
    expect(wells).toHaveLength(22);
    for (const well of wells) {
      // At x18 the surveyed vestibule, not the offset graph, determines the mouth.
      if (well.edgeId==="w_n__x18") continue;
      for (const {center} of well.rects) open(center.x,center.z);
    }
    for (const aperture of [X18_MOUTH.closure,X25_MOUTH.inner,X32_MOUTH.inner,...EXIT_KIOSKS.map(k => k.inner)]) {
      const cx = aperture.reduce((v,p)=>v+p[0]/aperture.length,0), cn = aperture.reduce((v,p)=>v+p[1]/aperture.length,0);
      for (const [x,n] of aperture) open(.95*x+.05*cx,-.95*n-.05*cn);
    }
    open(172.83,178.51); open(175.9,182.1);
    camera.position.y = 30;
    scene.update?.(0,0,camera);
    expect(scene.root.getObjectByName(matte.name)).toBeUndefined();
    camera.position.y = 34; host.fog = null;
    scene.update?.(0,0,camera);
    expect(scene.root.getObjectByName(matte.name)).toBeUndefined();
  } finally { scene.dispose?.(); }
  expect(disposed).toBe(2);
},60_000);
