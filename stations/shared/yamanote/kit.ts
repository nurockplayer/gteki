import * as T from "three";
import { Reflector } from "three/examples/jsm/objects/Reflector.js";

export type Finish = "paint" | "alloy" | "lit" | "glass" | "asphalt";
export type Place = "shinjuku" | "ikebukuro" | "tokyo" | "shibuya";
/** The stations the rally game is played in. */
export type HubPlace = "shinjuku" | "ikebukuro";
/** Stations drawn in the kit's warm daylight. Shinjuku keeps its evening look. */
export const daytime = (station: Place) => station !== "shinjuku";
export interface Platform {
  station: Place;
  width: number;
  length: number;
  number: number;
  /** Cars in the train; the default is the short set the rally uses. */
  cars?: number;
  /** Trains on both edges: the caller adds the second one with its own gates, so the fixed glass is left out. */
  twin?: boolean;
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

// Only the playable evening scene binds a light-space depth map. The guide
// preview renders the same meshes without an extra pass.
const sunlight = `
#ifdef PLATFORM_SUN
uniform highp sampler2DShadow sunDepth;
uniform mat4 sunMatrix;
float visibility(vec3 at, vec3 normal) {
  vec3 uv = (sunMatrix*vec4(at+normal*.019,1.)).xyz*.5+.5;
  uv.z-=.00009;
  vec2 dx = .68/vec2(textureSize(sunDepth,0));
  float value = texture(sunDepth,uv+vec3(dx,0.))+texture(sunDepth,uv-vec3(dx,0.))
    +texture(sunDepth,uv+vec3(dx.x,-dx.y,0.))+texture(sunDepth,uv+vec3(-dx.x,dx.y,0.));
  return .25*value;
}
#else
float visibility(vec3 at, vec3 normal){return .55;}
#endif
`;

// Light field in platform coordinates. The upper bands catch the fluorescent strips,
// and the brushed sheet metal picks up a different highlight at every viewing angle.
function finishMaterial(finish: Finish, day: boolean, half: number, indoor: boolean) {
  const glass = finish === "glass",
    lit = finish === "lit";
  return new T.ShaderMaterial({
    userData: { jrFinish: finish },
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
      ${sunlight}
      void main(){
        vec3 N=normalize(n), V=normalize(cameraPosition-world);
        float dist=distance(world,cameraPosition);
        vec3 R=reflect(-V,N);
        float f=pow(max(0.,1.-abs(dot(V,N))),3.);
        float bay=cos(1.047198*p.z);
        float shade=.45+.55*smoothstep(-.06,.45,p.y);
        float edgeGlow=exp(-abs(abs(p.x)-edge+1.1)*.78);
        float light=(.56+.27*bay+.51*edgeGlow)*shade;
        vec3 L=normalize(vec3(1.,.36,-1.42));
        float sun=day*visibility(world,N);
        vec3 ambient=mix(vec3(.25,.35,.58),vec3(.48,.50,.59),day);
        vec3 fill=mix(vec3(.75,.91,1.),vec3(.88,.79,.68),day);
        vec3 direct=vec3(3.35,1.89,.89)*sun;
        vec3 c=col*(ambient*(.40+.25*N.y)+fill*light*(.29+.22*N.y+.14*abs(N.z))+
          direct*max(0.,dot(N,L)));
        vec2 st=vec2(p.x+p.z,p.y+.28*p.x);
        float wear=noise(st*3.7)*.10+noise(st*33.)*.05+.05*hash(floor(st*290.));
        c*=.88+wear;
        c+=vec3(.045,.084,.15)*(1.-day)*f;
        c+=vec3(1.,.47,.20)*(1.-day)*exp(-abs(p.z-1.)*.65-abs(p.x+1.)*.75)*.11;
        float strip=exp(-abs(abs(R.y)-.58)*18.);
        ${
          finish === "alloy"
            ? `
          float brushed=.92+.13*hash(vec2(floor(p.y*510.),floor(p.z*.9)));
          c=c*brushed*(.83+.21*cos(10.*R.y))+fill*(.014+.18*strip+.175*f);
          c+=direct*(.075*f+.82*pow(max(dot(R,L),0.),65.));
          c+=vec3(.32,.51,.63)*(1.-day)*pow(max(0.,cos(R.z*7.+p.z*.48)),8.)*.18;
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
        ${lit ? "c=col*(2.2-.7*day);" : ""}
        ${glass ? "c=mix(col,fill,.12+strip*.29+f*.44);" : ""}
        ${
          indoor
            ? `
          // Local light pools repeat with the ceiling bays. The glass picks up
          // long cool glints while the displays wash the walls in amber.
          float bayLight=.5+.5*cos(p.z*1.570796);
          float shop=smoothstep(3.,6.9,abs(p.x))*smoothstep(9.,15.,-p.z);
          float wash=pow(max(0.,cos(p.x*1.81)),12.);
          float roll=.78+.22*bayLight+.19*wash;
          vec3 white=mix(vec3(.83,.93,1.08),vec3(1.04,1.0,.91),day);
          vec3 bounced=mix(white,vec3(1.42,.91,.55),.78*shop);
          float up=.76+.27*max(0.,N.y)+.11*abs(N.z);
          c=col*(.28+roll*up)*bounced*(.93+wear);
          // Grain follows the long axis of stained timber, including fascia boards.
          float wood=smoothstep(.047,.14,col.r-col.g)*(1.-smoothstep(.42,.65,col.r));
          float timber=noise(vec2((p.x+p.z)*52.,p.y*2.4)+1.75*noise(st*1.45));
          c*=1.+wood*(timber-.52)*.44;
          c*=.62+.38*smoothstep(0.,.36,p.y);
          c*=1.-.13*exp(-abs(p.y-3.09)*6.);
          float bar=pow(abs(cos(R.x*9.+R.z*5.+p.z*.11)),24.);
          ${finish === "alloy" ? "c=c*(.6+.34*bar+.16*hash(vec2(floor(p.y*720.),floor(p.z))))+white*(.06+.24*strip+.21*f+.11*bar);" : ""}
          ${lit ? "c=col*2.02;" : ""}
          ${glass ? "c=white*(.27+.48*bar+.36*f)+.16*col;" : ""}
          c=mix(c,white*.26,smoothstep(5.,48.,dist)*.33);
        `
            : "c=mix(c,mix(vec3(.048,.084,.15),vec3(1.10,.77,.52),day),smoothstep(6.,79.,dist)*.91);"
        }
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
  constructor(
    readonly spec: Platform,
    readonly indoor = false,
  ) {}
  get day() {
    return daytime(this.spec.station);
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
    rx = 0,
  ) {
    const t = this.matrix;
    t.position.set(x, y, z);
    t.scale.set(w, h, d);
    t.rotation.set(rx, ry, rz, "YXZ");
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
      material = new T.MeshBasicMaterial({ map, toneMapped: false, alphaTest: 0.45 });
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
    return light;
  }
  build() {
    for (const [key, parts] of this.batches) {
      const geometry = key.endsWith("-round") ? new T.CylinderGeometry(0.5, 0.5, 1, 12) : new T.BoxGeometry();
      const material = finishMaterial(key.split("-")[0] as Finish, this.day, this.half, this.indoor);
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
export function pavement(
  spec: Platform,
  reflect: boolean,
  indoor?: { courtStart: number; monumentAt: number; marketAt: number },
) {
  const shader = {
    uniforms: {
      color: { value: null },
      textureMatrix: { value: new T.Matrix4() },
      tDiffuse: { value: null },
      edge: { value: spec.width / 2 },
      day: { value: daytime(spec.station) ? 1 : 0 },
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
      ${sunlight}
      void main() {
        vec2 p=uvM;
        vec2 grid=p/vec2(.60,.9);
        vec2 d=abs(fract(grid+.5)-.5)/max(fwidth(grid),vec2(.0001));
        float line=1.-smoothstep(.23,1.15,min(d.x,d.y));
        float grain=mix(hash(floor(p*390.)),.5,smoothstep(.002,.014,length(fwidth(p))));
        float mottling=noise(p*3.)*.3+noise(p*19.)*.24+noise(p*84.)*.46;
        float wet=smoothstep(.38,.75,noise(p*1.5)+noise(p*4.)*.26);
        float pool=exp(-abs(abs(p.x)-edge+1.14)*.91)*(.66+.29*cos(p.y*1.047));
        float ao=1.-.45*exp(-abs(abs(p.x)-edge+.16)*5.);
        vec3 base=mix(vec3(.122,.147,.193),vec3(.35,.30,.254),day)
          *(.49+.43*mottling+.18*grain+.18*hash(floor(grid))-.29*line)*ao;
        base*=.75+pool*.95;
        float sun=day*visibility(world,vec3(0.,1.,0.));
        float chips=mix(hash(floor(p*128.)),.5,smoothstep(.004,.022,length(fwidth(p))));
        float dirt=noise(p*1.6)+.38*noise(p*13.);
        float asphalt=.62+.32*dirt+.43*chips-.29*smoothstep(.93,1.,chips);
        float seams=1.-.32*(1.-smoothstep(.002,.009,abs(fract(.25*p.y)-.5)));
        vec3 evening=vec3(.27,.235,.22)*asphalt*seams*ao;
        base=mix(base,evening*(vec3(.31,.345,.39)+pool*.09+vec3(2.12,1.27,.59)*sun),day);
        vec2 wetStone=vec2(p.x*1.4,p.y*.83);
        float pools=smoothstep(.55,.60,noise(wetStone*.63)+.20*noise(wetStone*4.)+.052*mottling);
        base*=1.-(1.-day)*.25*pools;
        base+=vec3(.05,.026,.016)*(1.-day)*exp(-.52*length(p-vec2(-1.,-1.)));
        ${
          indoor
            ? `
          vec2 tile=vec2(.72,.72);
          vec2 gv=p/tile;
          vec2 edgeDist=abs(fract(gv)-.5);
          vec2 px=(.5-edgeDist)/max(fwidth(gv),vec2(.0001));
          float grout=1.-smoothstep(.18,.84,min(px.x,px.y));
          float tone=.75+.16*grain+.15*mottling+.075*hash(floor(gv))-.155*grout;
          float lane=abs(p.x);
          float border=step(4.32,lane)-step(5.04,lane);
          vec3 tileCol=mix(vec3(.245,.276,.302),vec3(.334,.31,.277),day);
          base=mix(tileCol,vec3(.113,.14,.149),border)*tone;
          float along=p.y+${(spec.length * 0.5).toFixed(3)};
          base*=.83+.095*cos(along*1.570796)+.1*cos(p.x*1.81);
          base+=vec3(.20,.116,.044)*exp(-abs(lane-6.55)*.9);
          base*=1.-.4*smoothstep(6.27,6.93,lane);

          // The floor changes from granite to bordered terrazzo in the square.
          // Analytic contact and lamp pools also work without a mirror on phones.
          float plaza=smoothstep(${indoor.courtStart.toFixed(3)}-.1,${indoor.courtStart.toFixed(3)}+.1,along);
          vec2 monument=vec2(lane,along-${indoor.monumentAt.toFixed(3)});
          vec2 kitchen=vec2(lane,along-${indoor.marketAt.toFixed(3)});
          float plinth=length(max(abs(monument)-1.64,0.));
          float stall=length(max(abs(kitchen)-vec2(3.23,4.61),0.));
          float trim=abs(length(monument)-2.86);
          float medallion=1.-smoothstep(.26,.274,trim);
          float metal=1.-smoothstep(.014,.03,abs(trim-.214));
          float aisle=1.-smoothstep(.305,.327,abs(lane-8.64));
          vec3 marble=mix(vec3(.132,.165,.213),vec3(.32,.282,.22),day);
          marble=mix(marble,vec3(.047,.065,.074),max(medallion,aisle));
          marble=mix(marble,vec3(.68,.42,.16),metal);
          float ribs=cos((along-.45)*1.904);
          vec3 court=marble*tone*(.91+.136*ribs+.09*cos(lane*2.7));
          court+=mix(vec3(.025,.086,.138),vec3(.176,.09,.032),day)*exp(-lane*.22);
          court+=vec3(.28,.104,.033)*exp(-stall*1.2)*(.8+.2*cos(kitchen.y*3.));
          court+=vec3(.21,.119,.057)*exp(-abs(lane-10.62)*1.57);
          base=mix(base,court,plaza);
          float contact=min(min(plinth,stall),edge-lane-.78);
          float occlusion=1.-.68*exp(-max(0.,contact)*4.7);
          base*=occlusion;
          wet=.67+.14*mottling;
        `
            : ""
        }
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
          float f=(.046+fres*.23+wet*.057+pools*.18)*(1.-.86*day);
          ${indoor ? "f=(.115+.36*fres)*occlusion; base=mix(base,r,f)+max(r-.6,0.)*.115*occlusion;" : "base=mix(base,r,f)+max(r-.50,0.)*(.17-.14*day);"}
        `
            : indoor
              ? `
              // Broad streaks from the overhead strips in the non-reflecting tier.
              vec2 ceiling=p+(world-cameraPosition).xz*vec2(1.,-1.)*3.1/max(.15,cameraPosition.y-world.y);
              float luminance=exp(-abs(abs(mod(ceiling.x,3.6)-1.8)-.08)*2.8);
              float wash=pow(max(0.,cos(ceiling.y*1.904)),8.);
              vec3 cove=mix(vec3(.86,.94,1.),vec3(1.,.82,.51),day);
              base+=cove*mix(luminance,.42*luminance+.48*wash,plaza)*(.034+.142*fres)*occlusion;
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
    if (o instanceof T.Mesh || o instanceof T.Sprite || o instanceof T.Points) {
      if (!(o instanceof T.Sprite)) geometries.add(o.geometry);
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
