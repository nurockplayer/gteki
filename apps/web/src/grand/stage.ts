// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/** Renderer, dusk sky, per-zone light and post. */
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { GTAOPass } from "three/examples/jsm/postprocessing/GTAOPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";

export type Mood = "street" | "platform" | "hall" | "b1" | "floor" | "roof" | "train";
interface Rig { sky: number; ground: number; hemi: number; key: number; power: number; /** Height of the lamp plane over the feet, or 0 for the sun. */ under: number; env: "out" | "in"; envPower: number; exposure: number; fog: number }
const RIGS: Record<Mood, Rig> = {
  street: { sky: 0xbfc6da, ground: 0x8a7565, hemi: 1.2, key: 0xffb57e, power: 3.4, under: 0, env: "out", envPower: 0.7, exposure: 1, fog: 1100 },
  platform: { sky: 0xc3cde0, ground: 0x8d8278, hemi: 1.25, key: 0xffb57e, power: 2.6, under: 0, env: "out", envPower: 0.55, exposure: 1, fog: 1100 },
  hall: { sky: 0xfff3e2, ground: 0x9a8c7b, hemi: 0.92, key: 0xfff0da, power: 1.05, under: 4, env: "in", envPower: 0.55, exposure: 1, fog: 1100 },
  b1: { sky: 0xfff5e8, ground: 0xbdb2a2, hemi: 0.95, key: 0xfff2df, power: 1.15, under: 3.3, env: "in", envPower: 0.5, exposure: 1, fog: 700 },
  floor: { sky: 0xfff3e0, ground: 0xd9ccb9, hemi: 0.85, key: 0xffefd8, power: 1.3, under: 3.3, env: "in", envPower: 0.6, exposure: 1, fog: 600 },
  roof: { sky: 0xa9bbdc, ground: 0x7d6a5e, hemi: 1.1, key: 0xffb57e, power: 3, under: 0, env: "out", envPower: 0.7, exposure: 1, fog: 900 },
  train: { sky: 0xe9e6e2, ground: 0x978a7e, hemi: 1.35, key: 0xffb57e, power: 2.8, under: 0, env: "out", envPower: 0.6, exposure: 1, fog: 520 },
};
const SUN = new THREE.Vector3(-0.72, 0.36, 0.42).normalize();

function skyDome(): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.SphereGeometry(1500, 32, 20), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { sun: { value: SUN } }, vertexShader: "varying vec3 d;void main(){d=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
    fragmentShader: `varying vec3 d;uniform vec3 sun;float h(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+1.),f.x),f.y);}
      void main(){vec3 v=normalize(d);float y=max(v.y,0.);float s=max(dot(v,normalize(vec3(sun.x,.06,sun.z))),0.);
      vec3 c=mix(vec3(.62,.46,.42),vec3(.27,.38,.58),smoothstep(0.,.3,y));c=mix(c,vec3(.1,.17,.34),smoothstep(.22,.95,y));c+=vec3(1.,.5,.2)*pow(s,5.)*.75*exp(-y*4.5);c+=vec3(1.,.75,.45)*pow(s,90.)*1.4;
      vec2 p=v.xz/(v.y+.16)*1.5;float k=n(p)*.5+n(p*2.1+4.)*.28+n(p*4.7)*.15+n(p*9.)*.07;k=smoothstep(.5,.78,k)*smoothstep(.02,.2,v.y);c=mix(c,mix(vec3(.4,.38,.46),vec3(1.,.62,.42),pow(s,1.6)*.85+.12),k*.72);gl_FragColor=vec4(c,1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      }` }));
  m.name = "sky"; m.frustumCulled = false; m.renderOrder = -1; return m;
}
function lampRoom(): THREE.Scene {
  const s = new THREE.Scene(), box = new THREE.Mesh(new THREE.BoxGeometry(30, 6, 30), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.42, 0.39, 0.35), side: THREE.BackSide })); s.add(box);
  for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) { const l = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.05, 0.7), new THREE.MeshBasicMaterial({ color: new THREE.Color(7, 6.5, 5.6) })); l.position.set(i * 5.6, 2.9, j * 5.6); s.add(l); }
  for (let i = 0; i < 4; i++) { const w = new THREE.Mesh(new THREE.BoxGeometry(6, 2, 0.1), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 1.3, 1) })); w.position.set(Math.sin(i * 1.571) * 14, -0.5, Math.cos(i * 1.571) * 14); w.rotation.y = i * 1.571; s.add(w); }
  const f = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.32, 0.28, 0.24) })); f.rotation.x = -Math.PI / 2; f.position.y = -2.95; s.add(f); return s;
}

/** The pass redraws the scene with one plain material, so glass and anything posed in a shader must sit it out. */
function skipForOcclusion(ao: GTAOPass, scene: THREE.Scene) {
  const pass = ao as unknown as { _overrideVisibility(): void; _visibilityCache: THREE.Object3D[] };
  pass._overrideVisibility = () => scene.traverse(o => { if (o.visible && o instanceof THREE.Mesh && (o.userData.noAO || o.name === "sky" || [o.material].flat().some((m: THREE.Material) => m.transparent))) { o.visible = false; pass._visibilityCache.push(o); } });
}

export class Stage {
  readonly renderer: THREE.WebGLRenderer; readonly camera = new THREE.PerspectiveCamera(66, 1, 0.14, 2200); readonly scene = new THREE.Scene();
  private readonly composer: EffectComposer | null = null; private readonly ao: GTAOPass | null = null;
  private readonly hemi = new THREE.HemisphereLight(); private readonly key = new THREE.DirectionalLight(); private readonly sky = skyDome(); private readonly env: Record<"out" | "in", THREE.Texture>;
  private mood: Mood = "street"; private last = new THREE.Vector3(1e9, 0, 0); private beat = 0;
  constructor(root: HTMLElement, readonly low: boolean) {
    const r = (this.renderer = new THREE.WebGLRenderer({ antialias: low, powerPreference: "high-performance" })); r.setPixelRatio(Math.min(devicePixelRatio, low ? 1.25 : 1.5)); r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.shadowMap.autoUpdate = false; r.toneMapping = THREE.ACESFilmicToneMapping; r.info.autoReset = false; root.prepend(r.domElement); /* under the controls */ r.domElement.tabIndex = 0; r.domElement.setAttribute("aria-label", "新宿駅 3D 場景");
    const pm = new THREE.PMREMGenerator(r), s = new THREE.Scene(); s.add(this.sky); const ground = new THREE.Mesh(new THREE.CircleGeometry(900, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.2, 0.18, 0.17) })); ground.position.y = -30; s.add(ground);
    this.env = { out: pm.fromScene(s, 0, 1, 3000).texture, in: pm.fromScene(lampRoom(), 0.02).texture }; pm.dispose();
    this.key.castShadow = true; const c = this.key.shadow; c.mapSize.setScalar(low ? 1024 : 2048); c.normalBias = 0.04; c.bias = -0.0004; c.radius = 3;
    this.scene.add(this.sky, this.hemi, this.key, this.key.target); this.scene.fog = new THREE.Fog(0xa08a88, 120, 1100);
    if (!low) {
      const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 }), comp = (this.composer = new EffectComposer(r, target)); comp.addPass(new RenderPass(this.scene, this.camera));
      const ao = (this.ao = new GTAOPass(this.scene, this.camera, 4, 4)); ao.updateGtaoMaterial({ radius: 0.45, distanceExponent: 1.4, thickness: 1, scale: 1.15, samples: 12 }); ao.blendIntensity = 0.95; skipForOcclusion(ao, this.scene); comp.addPass(ao); comp.addPass(new UnrealBloomPass(new THREE.Vector2(4, 4), 0.2, 0.5, 1.05)); comp.addPass(new OutputPass());
    }
    addEventListener("resize", () => this.resize()); this.resize(); this.set("street", new THREE.Vector3());
  }
  resize() { const w = innerWidth, h = innerHeight; this.renderer.setSize(w, h); this.composer?.setPixelRatio(this.renderer.getPixelRatio()); this.composer?.setSize(w, h); this.camera.aspect = w / h; this.camera.fov = w < h ? 78 : 66; this.camera.updateProjectionMatrix(); }
  set(mood: Mood, at: THREE.Vector3) {
    const r = RIGS[(this.mood = mood)], c = this.key.shadow.camera; this.hemi.color.set(r.sky); this.hemi.groundColor.set(r.ground); this.hemi.intensity = r.hemi; this.key.color.set(r.key); this.key.intensity = r.power; this.scene.environment = this.env[r.env]; this.scene.environmentIntensity = r.envPower; this.renderer.toneMappingExposure = r.exposure; (this.scene.fog as THREE.Fog).far = r.fog; (this.scene.fog as THREE.Fog).near = r.fog * 0.12;
    const half = r.under ? 26 : mood === "train" ? 34 : 75; c.left = c.bottom = -half; c.right = c.top = half; c.near = r.under ? 0 : 1; c.far = r.under ? 12 : 420; c.updateProjectionMatrix(); this.last.set(1e9, 0, 0); this.follow(at);
  }
  get now() { return this.mood; }
  /** Shadows are redrawn when the walker has moved, and at a slow beat for whatever moves nearby. */
  private follow(at: THREE.Vector3) {
    const r = RIGS[this.mood], moving = this.mood === "train" || ++this.beat % (this.low ? 8 : 3) === 0; if (!moving && this.last.distanceToSquared(at) < 4) return;
    this.last.copy(at); this.key.target.position.copy(at); if (r.under) this.key.position.set(at.x, at.y + r.under, at.z + 0.01); else this.key.position.copy(at).addScaledVector(SUN, 200); this.key.target.updateMatrixWorld(); this.key.updateMatrixWorld(); this.renderer.shadowMap.needsUpdate = true;
  }
  render(feet: THREE.Vector3) { this.follow(feet); this.sky.position.copy(this.camera.position); this.renderer.info.reset(); if (this.composer) this.composer.render(); else this.renderer.render(this.scene, this.camera); }
  get occlusion() { return this.ao; }
}
