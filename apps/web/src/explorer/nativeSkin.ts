import * as THREE from "three";
import { MeshBasicNodeMaterial, StandardNodeLibrary, type NodeMaterial } from "three/webgpu";
import { cameraPosition, diffuseColor, normalWorld, output, positionWorld, uniform, vec4, wgslFn } from "three/tsl";
import { astraFinishFor } from "./astraSkin.ts";

// Retain the station's textures, instance colours, alpha test and physically lit output.
// The film expects the Astra daylight/night palette and a soft shoulder on lit props.
const shade = wgslFn<Record<string, import("three/webgpu").Node>>(`
fn stationFinish(base: vec4f, lit: vec4f, p: vec3f, normal: vec3f, eye: vec3f, params: vec4f) -> vec4f {
  let day = params.x;
  let street = p.y - params.y;
  let finish = params.z;
  let indoor = 1.0 - smoothstep(-1.2, -0.6, street);
  let v = normalize(eye - p);
  let n = faceForward(normal, -v, normal);
  let fresnel = pow(max(0.0, 1.0 - abs(dot(v, n))), 3.0);
  let ambient = mix(vec3f(.25,.35,.58), vec3f(.48,.50,.59), day);
  let fill = mix(vec3f(.75,.91,1.), vec3f(.88,.79,.68), day);
  let white = mix(vec3f(.83,.93,1.08), vec3f(1.04,1.,.91), day);
  let light = (.56+.27*cos(1.047198*p.z))*(.45+.55*smoothstep(-.06,.45,street));
  let sun = max(0., dot(n, normalize(vec3f(1.,.36,-1.42)))) * day;
  let outdoor = base.rgb * (ambient*(.4+.25*n.y)+fill*light*(.29+.22*n.y+.14*abs(n.z))+vec3f(3.35,1.89,.89)*.55*sun);
  let roll = .74+.1*cos(p.z*1.570796)+.16*pow(max(0.,cos(p.x*1.81)),12.);
  let bounced = mix(white,vec3f(1.42,.91,.55),.12);
  let ivory = base.rgb*min(1., .6/max(dot(base.rgb, vec3f(.299,.587,.114)),.001));
  let inside = ivory*(.28+roll*(.76+.27*max(0.,n.y)+.11*abs(n.z)))*bounced;
  let tx = max(lit.rgb*.8,vec3f(0.));
  let tone = clamp(tx*(2.51*tx+.03)/(tx*(2.43*tx+.59)+.14),vec3f(0.),vec3f(1.));
  var c = mix(mix(outdoor,inside,indoor),tone,.28);
  var alpha = base.a;
  let strip = exp(-abs(abs(reflect(-v,n).y)-.58)*18.);
  if (finish == 1.) { c += fill*(.014+.18*strip+.175*fresnel); }
  if (finish == 2.) { c = max(lit.rgb,base.rgb*mix(2.2-.7*day,2.02,indoor)); }
  if (finish == 3.) {
    c = mix(mix(base.rgb,fill,.12+strip*.29+fresnel*.44),white*(.27+.36*fresnel)+.16*base.rgb,indoor);
    alpha *= .21+fresnel*.43;
  }
  let haze = mix(mix(vec3f(.048,.084,.15),vec3f(1.1,.77,.52),day),white*.26,indoor);
  let d = distance(eye,p);
  return vec4f(mix(c,haze,mix(smoothstep(6.,79.,d)*.91,smoothstep(5.,48.,d)*.33,indoor)),alpha);
}`);

export class NativeSkin {
  private readonly library = new StandardNodeLibrary();
  private readonly originals = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
  private readonly twins = new Map<THREE.Material, NodeMaterial>();
  constructor(private readonly frame: { day: boolean; streetY: number; floors: number[] }) {}

  private material(source: THREE.Material): THREE.Material {
    const cached = this.twins.get(source);
    if (cached) return cached;
    const jr = source instanceof THREE.ShaderMaterial && source.userData.jrFinish;
    const finish: ReturnType<typeof astraFinishFor> = jr === "asphalt" ? "paint" : jr || astraFinishFor(source);
    if (!finish) return source;
    const twin = jr ? new MeshBasicNodeMaterial() : this.library.fromMaterial(source);
    const kind = { paint: 0, alloy: 1, lit: 2, glass: 3 }[finish];
    const params = uniform(new THREE.Vector4(Number(this.frame.day), this.frame.streetY, kind, 0));
    twin.outputNode = vec4(shade({ base: diffuseColor, lit: output, p: positionWorld, normal: normalWorld, eye: cameraPosition, params }) as import("three/webgpu").Node<"vec4">);
    if (finish === "glass") {
      twin.transparent = true;
      twin.depthWrite = false;
      twin.side = THREE.DoubleSide;
    }
    twin.userData = { ...source.userData, astraSource: source };
    this.twins.set(source, twin);
    return twin;
  }

  apply(root: THREE.Object3D): void {
    root.traverse(mesh => {
      if (!(mesh instanceof THREE.Mesh) || mesh instanceof THREE.SkinnedMesh || this.originals.has(mesh)
        || mesh.geometry.morphAttributes.position) return;
      const source = mesh.material;
      // JR keeps its original per-instance palette, including the shared paving batch.
      if (mesh.userData.astraSkin === false && !(source instanceof THREE.ShaderMaterial && source.userData.jrFinish)) return;
      const next = Array.isArray(source) ? source.map(m => this.material(m)) : this.material(source);
      if (source === next) return;
      this.originals.set(mesh, source);
      mesh.material = next;
    });
  }

  restore(): void {
    for (const [mesh, material] of this.originals) mesh.material = material;
    for (const material of this.twins.values()) material.dispose();
    this.twins.clear();
    this.originals.clear();
  }
}
