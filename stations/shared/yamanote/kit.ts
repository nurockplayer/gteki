import * as T from "three";
import { Reflector } from "three/examples/jsm/objects/Reflector.js";

export type Finish = "paint" | "alloy" | "lit" | "glass" | "asphalt";
export type Place = "shinjuku" | "ikebukuro";
export interface Platform {
  station: Place;
  width: number;
  length: number;
  number: number;
}

const noise = `
float hash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * .1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float noise(vec2 p) {
  vec2 i=floor(p), f=fract(p);
  f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
}
`;

// Light field in platform coordinates. The upper bands catch the fluorescent strips,
// and the brushed sheet metal picks up a different highlight at every viewing angle.
function finishMaterial(finish: Finish, day: boolean, half: number) {
  const glass = finish === "glass",
    lit = finish === "lit";
  return new T.ShaderMaterial({
    transparent: glass,
    depthWrite: !glass,
    side: glass ? T.DoubleSide : T.FrontSide,
    uniforms: { day: { value: day ? 1 : 0 }, edge: { value: half } },
    vertexShader: `
      varying vec3 col, n, p, world;
      void main(){
        vec4 local = instanceMatrix*vec4(position,1.);
        vec4 wp = modelMatrix*local;
        col=instanceColor; p=local.xyz; world=wp.xyz;
        n=normalize(mat3(modelMatrix)*mat3(instanceMatrix)*normal);
        gl_Position=projectionMatrix*viewMatrix*wp;
      }`,
    fragmentShader: `
      varying vec3 col,n,p,world;
      uniform float day,edge;
      ${noise}
      void main(){
        vec3 N=normalize(n), V=normalize(cameraPosition-world);
        float dist=distance(world,cameraPosition);
        vec3 R=reflect(-V,N);
        float f=pow(1.-abs(dot(V,N)),3.);
        float bay=cos(1.047198*p.z);
        float shade=.45+.55*smoothstep(-.06,.45,p.y);
        float edgeGlow=exp(-abs(abs(p.x)-edge+1.1)*.78);
        float light=(.56+.27*bay+.51*edgeGlow)*shade;
        float sun=max(0.,dot(N,normalize(vec3(-1.,.45,-.45))));
        float stripe=smoothstep(.1,.19,abs(fract((p.z-.44*p.x+.25*p.y)/6.+.5)-.5));
        vec3 ambient=mix(vec3(.31,.42,.62),vec3(.68,.68,.72),day);
        vec3 fill=mix(vec3(.78,.91,1.),vec3(1.,.89,.67),day);
        vec3 c=col*(ambient*(.47+.26*N.y)+fill*light*(.36+.29*N.y+.21*abs(N.z))+
          day*sun*vec3(1.22,.56,.17)*(.34+.66*stripe));
        c*=.916+.121*noise((p.xz+p.y)*4.)+.040*hash(floor((p.xz+p.y)*240.));
        float strip=exp(-abs(abs(R.y)-.58)*18.);
        ${
          finish === "alloy"
            ? `
          float brushed=.92+.13*hash(vec2(floor(p.y*510.),floor(p.z*.9)));
          c=c*brushed*(.79+.27*cos(10.*R.y))+fill*(.025+.26*strip+.21*f);
        `
            : ""
        }
        ${
          finish === "asphalt"
            ? `
          c*=.52+.57*hash(floor(p.xz*89.))+.35*noise(p.xz*9.);
        `
            : ""
        }
        ${lit ? "c=col*1.85;" : ""}
        ${glass ? "c=mix(col,fill,.12+strip*.29+f*.44);" : ""}
        c=mix(c,mix(vec3(.048,.084,.15),vec3(.84,.49,.31),day),smoothstep(9.,98.,dist)*.84);
        gl_FragColor=vec4(c,${glass ? ".21+f*.43" : "1."});
        #include <colorspace_fragment>
      }`,
  });
}

type Part = { matrix: T.Matrix4; color: T.Color };
export class Kit {
  root = new T.Group();
  private batches = new Map<string, Part[]>();
  private faceMaterials = new Map<string, T.MeshBasicMaterial>();
  private plane = new T.PlaneGeometry();
  private matrix = new T.Object3D();
  constructor(readonly spec: Platform) {}
  get day() {
    return this.spec.station === "ikebukuro";
  }
  get half() {
    return this.spec.width / 2;
  }

  box(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    color: number,
    finish: Finish = "paint",
    rz = 0,
    ry = 0,
    round = false,
  ) {
    const t = this.matrix;
    t.position.set(x, y, z);
    t.scale.set(w, h, d);
    t.rotation.set(0, ry, rz, "YXZ");
    t.updateMatrix();
    const key = finish + (round ? "-round" : "");
    let parts = this.batches.get(key);
    if (!parts) this.batches.set(key, (parts = []));
    parts.push({ matrix: t.matrix.clone(), color: new T.Color(color) });
  }
  rod(x: number, y: number, z: number, r: number, h: number, color: number, rz = 0) {
    this.box(x, y, z, r * 2, h, r * 2, color, "alloy", rz, 0, true);
  }
  // Finished panels share texture and geometry, including repeated name plates.
  face(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    angle: number,
    key: string,
    draw: (ctx: CanvasRenderingContext2D) => void,
    res = 768,
  ) {
    let material = this.faceMaterials.get(key);
    if (!material) {
      const canvas = document.createElement("canvas");
      canvas.width = res;
      canvas.height = Math.round((res * h) / w);
      const g = canvas.getContext("2d")!;
      g.scale(res / 1000, canvas.height / Math.round((1000 * h) / w));
      draw(g);
      const map = new T.CanvasTexture(canvas);
      map.colorSpace = T.SRGBColorSpace;
      map.anisotropy = 4;
      material = new T.MeshBasicMaterial({ map, toneMapped: false });
      this.faceMaterials.set(key, material);
    }
    const mesh = new T.Mesh(this.plane, material);
    mesh.position.set(x, y, z);
    mesh.rotation.y = angle;
    mesh.scale.set(w, h, 1);
    this.root.add(mesh);
    return mesh;
  }
  glow(x: number, y: number, z: number, width: number, height: number, color: number, opacity: number) {
    const texKey = "soft";
    if (!this.faceMaterials.has(texKey)) {
      const c = document.createElement("canvas");
      c.width = c.height = 96;
      const ctx = c.getContext("2d")!,
        g = ctx.createRadialGradient(48, 48, 0, 48, 48, 48);
      g.addColorStop(0, "white");
      g.addColorStop(0.23, "#ffffff65");
      g.addColorStop(1, "#ffffff00");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 96, 96);
      this.faceMaterials.set(texKey, new T.MeshBasicMaterial({ map: new T.CanvasTexture(c) }));
    }
    const light = new T.Sprite(
      new T.SpriteMaterial({
        map: this.faceMaterials.get(texKey)!.map,
        color,
        transparent: true,
        depthWrite: false,
        opacity,
        blending: T.AdditiveBlending,
      }),
    );
    light.scale.set(width, height, 1);
    light.position.set(x, y, z);
    this.root.add(light);
  }
  build() {
    for (const [key, parts] of this.batches) {
      const geometry = key.endsWith("-round") ? new T.CylinderGeometry(0.5, 0.5, 1, 12) : new T.BoxGeometry();
      const material = finishMaterial(key.split("-")[0] as Finish, this.day, this.half);
      const mesh = new T.InstancedMesh(geometry, material, parts.length);
      parts.forEach(({ matrix, color }, i) => {
        mesh.setMatrixAt(i, matrix);
        mesh.setColorAt(i, color);
      });
      mesh.name = "JR · " + key;
      this.root.add(mesh);
    }
    this.batches.clear();
    return this.root;
  }
}

// A single reflected view, perturbed by the stone grain. Small screens use the
// same tile pattern and light pools without the second render pass.
export function pavement(spec: Platform, reflect: boolean) {
  const shader = {
    uniforms: {
      color: { value: null },
      textureMatrix: { value: new T.Matrix4() },
      tDiffuse: { value: null },
      edge: { value: spec.width / 2 },
      day: { value: spec.station === "ikebukuro" ? 1 : 0 },
    },
    vertexShader: `
      uniform mat4 textureMatrix;
      varying vec4 vMirror;
      varying vec3 world;
      varying vec2 uvM;
      void main() {
        uvM=position.xy;
        world=(modelMatrix*vec4(position,1.)).xyz;
        vMirror=textureMatrix*vec4(position,1.);
        gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
      }`,
    fragmentShader: `
      uniform sampler2D tDiffuse;
      uniform float edge,day;
      varying vec4 vMirror;
      varying vec3 world;
      varying vec2 uvM;
      ${noise}
      void main() {
        vec2 p=uvM;
        vec2 grid=p/vec2(.60,.9);
        vec2 d=abs(fract(grid+.5)-.5)/max(fwidth(grid),vec2(.0001));
        float line=1.-smoothstep(.23,1.15,min(d.x,d.y));
        float grain=hash(floor(p*390.));
        float mottling=noise(p*3.)*.3+noise(p*19.)*.24+noise(p*84.)*.46;
        float wet=smoothstep(.38,.75,noise(p*1.5)+noise(p*4.)*.26);
        float pool=exp(-abs(abs(p.x)-edge+1.14)*.91)*(.66+.29*cos(p.y*1.047));
        float ao=1.-.45*exp(-abs(abs(p.x)-edge+.16)*5.);
        vec3 base=mix(vec3(.122,.147,.193),vec3(.35,.30,.254),day)
          *(.49+.43*mottling+.18*grain+.18*hash(floor(grid))-.29*line)*ao;
        base*=.75+pool*.95;
        float sun=smoothstep(.04,.10,abs(fract((p.y+.44*p.x)/6.+.5)-.5));
        base+=day*vec3(.40,.163,.031)*sun*smoothstep(-.85,1.,sin(p.y*.18)+.3-p.x*.14);
        vec3 V=normalize(cameraPosition-world);
        float fres=pow(1.-abs(V.y),3.);
        ${
          reflect
            ? `
          vec2 uv=vMirror.xy/vMirror.w;
          vec2 warp=vec2(noise(p*62.),noise(p*37.))-.5;
          uv+=warp*mix(.021,.004,wet)+vec2(0.,(grain-.5)*.004);
          vec3 r=vec3(0.);
          for(int i=-2;i<=2;i++){
            r+=texture2D(tDiffuse,uv+vec2(0.,float(i)*(.0016+.004*(1.-wet)))).rgb*.2;
          }
          float f=(.05+fres*.20+wet*.085)*(1.-.46*day);
          base=mix(base,r,f)+max(r-.50,0.)*.16;
        `
            : "base+=pool*fres*.22;"
        }
        gl_FragColor=vec4(base,1.);
        #include <colorspace_fragment>
      }`,
  };
  const geometry = new T.PlaneGeometry(spec.width, spec.length);
  const mesh = reflect
    ? new Reflector(geometry, { textureWidth: 768, textureHeight: 512, multisample: 0, shader })
    : new T.Mesh(geometry, new T.ShaderMaterial(shader));
  mesh.rotation.x = -Math.PI / 2;
  return mesh;
}

export function release(root: T.Object3D) {
  const materials = new Set<T.Material>(),
    geometries = new Set<T.BufferGeometry>(),
    maps = new Set<T.Texture>();
  root.traverse((o) => {
    if (o instanceof T.InstancedMesh) o.dispose();
    if (o instanceof Reflector) o.dispose();
    if (o instanceof T.Mesh || o instanceof T.Sprite) {
      if (o instanceof T.Mesh) geometries.add(o.geometry);
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) materials.add(m);
    }
  });
  for (const m of materials) {
    if ("map" in m && m.map instanceof T.Texture) maps.add(m.map);
    m.dispose();
  }
  for (const g of geometries) g.dispose();
  for (const m of maps) m.dispose();
  root.removeFromParent();
}
