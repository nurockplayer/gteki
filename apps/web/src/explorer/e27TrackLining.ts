// E27, Shinjuku. The lining stays on the two curved tunnel surfaces in buildPlatformEdge.
// The panel spacing and sign repeats are illustrative, with no wayfinding or collision role.
import * as THREE from "three";
import { OEDO_GUIDE } from "./astraShinjukuDress.ts";

function stationPlate() {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 128;
  const g = canvas.getContext("2d");
  if (!g) return null;
  const crimson = "#b31c5a";
  g.fillStyle = "#f6f8f5";
  g.fillRect(0, 0, 512, 128);
  g.fillStyle = crimson;
  g.fillRect(0, 100, 512, 19);
  g.beginPath();
  g.arc(67, 51, 40, 0, Math.PI * 2);
  g.lineWidth = 7;
  g.strokeStyle = crimson;
  g.stroke();
  g.fillStyle = "#14202a";
  g.textAlign = "center";
  g.textBaseline = "middle";
  const label = (text: string, x: number, y: number, size: number) => {
    g.font = '700 ' + size + 'px "GTEki Sign JP", "Hiragino Sans", sans-serif';
    g.fillText(text, x, y);
  };
  label(OEDO_GUIDE.code[0]!, 67, 35, 29);
  label(OEDO_GUIDE.code.slice(1), 67, 66, 36);
  label(OEDO_GUIDE.station.ja, 303, 34, 54);
  label(OEDO_GUIDE.station.en, 303, 80, 28);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

export function dressE27Lining(level: THREE.Object3D, floorY: number): (() => void) | null {
  const targets: [THREE.Mesh, THREE.Material][] = [];
  level.traverse(o => {
    if (o instanceof THREE.Mesh && o.material.name === "mat.tunnel") targets.push([o, o.material]);
  });
  if (!targets.length) return null;
  const plate = stationPlate();
  const material = new THREE.ShaderMaterial({
    name: "astra-B6-tunnel",
    side: THREE.DoubleSide,
    uniforms: { deck: { value: floorY }, plate: { value: plate }, signage: { value: !!plate } },
    vertexShader: /* glsl */ `
      varying vec3 world;
      void main() {
        vec4 p = vec4(position, 1.);
        #ifdef USE_INSTANCING
          p = instanceMatrix * p;
        #endif
        world = (modelMatrix * p).xyz;
        gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 world;
      uniform float deck;
      uniform bool signage;
      uniform sampler2D plate;
      void main() {
        // The chord between the B6 platform ends defines metres along the lining.
        float s = dot(world.xz, vec2(-.257, -.9664));
        float h = world.y - deck;
        vec3 normalW = normalize(cross(dFdx(world), dFdy(world)));
        float side = 1. - smoothstep(.10, .35, abs(normalW.y));
        float platform = smoothstep(69., 76., s) * (1. - smoothstep(202., 210., s));
        float field = platform * side;
        float px = max(fwidth(s), .001);
        float py = max(fwidth(h), .001);
        float u = fract(s / 1.125);
        float joint = 1. - smoothstep(.003, .006 + px, min(u, 1.-u));
        float lip = 1. - smoothstep(.002, .005 + px, abs(u - .014));
        float light = .5 + .5*cos(s * 1.39626);
        float curve = smoothstep(.35, 3.68, h);
        float wash = .58 + .32 * (1.-curve) + .07*light + .02*sin(28.1*floor(s/1.125));
        vec3 panel = vec3(.45,.465,.478)*wash;
        panel += vec3(.09,.095,.11)*exp(-abs(h-1.75)*1.8)*light;
        panel *= 1. - (.51*joint - .21*lip) * (1.-smoothstep(.02,.24,px));
        // A narrow opal strip tucked into the upper service recess.
        panel *= 1. - .74*smoothstep(3.13-py,3.16+py,h);
        float lamp = (1. - smoothstep(.027, .033 + py, abs(h - 3.19))) * (1.-.6*joint);
        panel += vec3(1.30,1.34,1.27)*lamp;
        panel *= .16 + .84 * smoothstep(-.26,.86,h);
        vec3 colour = mix(vec3(.021,.027,.032), panel, field);
        // At eye height the plate always reads left-to-right from its own side.
        vec2 q = vec2(mod(s - 5.25,22.5)-11.25,h-1.90);
        vec2 d = abs(q)-vec2(1.04,.26);
        vec2 aa = max(vec2(.001), fwidth(q));
        vec2 uv = vec2(sign(normalW.x) * q.x, q.y)/vec2(2.08,.52) + .5;
        if (signage && field > .98 && abs(q.x)<1.32 && abs(q.y)<.60) {
          float edge = max(d.x,d.y);
          float fw = max(aa.x, aa.y);
          vec3 face = textureGrad(plate, uv, vec2(aa.x/2.08,0.), vec2(0.,aa.y/.52)).rgb;
          colour *= 1. - .53 * (1.-smoothstep(.032,.10,max(d.x,abs(q.y+.055)-.26)));
          colour = mix(colour,vec3(.038,.046,.052),1.-smoothstep(.02,.035+fw,edge));
          colour = mix(colour,face * 1.18,1.-smoothstep(-fw,.0,edge));
        }
        gl_FragColor = vec4(colour,1.);
        #include <colorspace_fragment>
      }`,
  });
  for (const [mesh] of targets) mesh.material = material;
  return () => {
    for (const [mesh, source] of targets) if (mesh.material === material) mesh.material = source;
    plate?.dispose();
    material.dispose();
  };
}
