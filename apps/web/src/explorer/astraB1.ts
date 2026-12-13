// Astra parity slice (2026-12-13 JST, #2204): the Shinjuku B1 hall in the Yamanote rally's finish.
// Look only: the rally's warm timber soffit with dark battens, rows of long cased luminaires on a
// regular grid along the hall, and a mirror-sheen floor (apps/web/src/yamanote/concourse.ts canopy(),
// stations/shared/yamanote/kit.ts pavement()). Walk, collision, routes and POIs are untouched.
// `?floor=sheen` leaves out the floor reflection (AD rule "soft sheen, never mirror" is still open);
// phones (quality low) never get it, like the rally.
import * as THREE from "three";
import { Reflector } from "three/examples/jsm/objects/Reflector.js";
import { astraNoiseGLSL } from "./astraSkin.ts";

/** Ceilings this far above the B1 floor belong to the hall (metres). */
const CEILING_BAND: [number, number] = [2.4, 4.6];
const ROW_PITCH = 3.6, FIXTURE_PITCH = 4, HOUSING_LENGTH = 3.8, LAMP_LENGTH = 3.7;

type Tri = { a: THREE.Vector3; b: THREE.Vector3; c: THREE.Vector3 };

/**
 * World matrix of what a level mesh actually draws. Level meshes are single-instance batches
 * (build.ts installTightCulling); a portal cut zeros that instance and draws a child copy instead.
 */
function drawnMatrix(mesh: THREE.Mesh): THREE.Matrix4 | null {
  mesh.updateWorldMatrix(true, false);
  if (!(mesh instanceof THREE.InstancedMesh)) return mesh.matrixWorld;
  if (!mesh.userData.tightCulling) return null;
  const instance = new THREE.Matrix4();
  mesh.getMatrixAt(0, instance);
  return Math.abs(instance.determinant()) < 1e-9 ? null : instance.premultiply(mesh.matrixWorld);
}

/** Down-facing ceiling triangles in the band, bucketed on a 2 m grid for point lookups. */
function ceilingIndex(meshes: THREE.Mesh[], low: number, high: number) {
  const cell = 2, buckets = new Map<string, Tri[]>();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  for (const mesh of meshes) {
    const world = drawnMatrix(mesh);
    if (!world) continue;
    const pos = mesh.geometry.attributes.position as THREE.BufferAttribute, index = mesh.geometry.index;
    const count = index ? index.count : pos.count;
    for (let i = 0; i < count; i += 3) {
      const [i0, i1, i2] = index ? [index.getX(i), index.getX(i + 1), index.getX(i + 2)] : [i, i + 1, i + 2];
      a.fromBufferAttribute(pos, i0).applyMatrix4(world);
      b.fromBufferAttribute(pos, i1).applyMatrix4(world);
      c.fromBufferAttribute(pos, i2).applyMatrix4(world);
      const y = (a.y + b.y + c.y) / 3;
      if (y < low || y > high) continue;
      n.subVectors(b, a).cross(c.clone().sub(a));
      // A level ceiling within ~3°: its winding may face either way, so test the plane, not the side.
      if (Math.abs(n.y) < 0.998 * n.length()) continue;
      const tri = { a: a.clone(), b: b.clone(), c: c.clone() };
      const x0 = Math.floor(Math.min(a.x, b.x, c.x) / cell), x1 = Math.floor(Math.max(a.x, b.x, c.x) / cell);
      const z0 = Math.floor(Math.min(a.z, b.z, c.z) / cell), z1 = Math.floor(Math.max(a.z, b.z, c.z) / cell);
      for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) {
        const key = `${x},${z}`;
        (buckets.get(key) ?? buckets.set(key, []).get(key)!).push(tri);
      }
    }
  }
  /** Ceiling height over (x, z), or null where the hall has no level ceiling. */
  return (x: number, z: number): number | null => {
    for (const { a, b, c } of buckets.get(`${Math.floor(x / cell)},${Math.floor(z / cell)}`) ?? []) {
      const d = (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z);
      if (Math.abs(d) < 1e-9) continue;
      const u = ((b.z - c.z) * (x - c.x) + (c.x - b.x) * (z - c.z)) / d;
      const v = ((c.z - a.z) * (x - c.x) + (a.x - c.x) * (z - c.z)) / d;
      if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
      return u * a.y + v * b.y + (1 - u - v) * c.y;
    }
    return null;
  };
}

function soffitMaterial(axis: THREE.Vector2, rowOffset: number) {
  return new THREE.ShaderMaterial({
    name: "astra-b1-soffit",
    uniforms: { axis: { value: axis }, rowOffset: { value: rowOffset } },
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying vec3 world, n;
      void main(){
        vec4 wp = modelMatrix*vec4(position,1.);
        world = wp.xyz;
        n = normalize(mat3(modelMatrix)*normal);
        gl_Position = projectionMatrix*viewMatrix*wp;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 world, n;
      uniform vec2 axis;
      uniform float rowOffset;
      ${astraNoiseGLSL}
      void main(){
        vec3 N = normalize(n);
        if (!gl_FrontFacing) N = -N;
        vec2 p = world.xz;
        float along = dot(p, axis), across = dot(p, vec2(-axis.y, axis.x));
        // Rally canopy: warm timber boards with thin dark battens every .402 m along the hall.
        float w = fwidth(across);
        float d = abs(fract(across/.402)-.5)*.402;
        float batten = 1.-smoothstep(.022-w, .022+w, d);
        float grain = noise(vec2(along*1.3, across*23.))*.2+noise(vec2(along*9., across*61.))*.08;
        float board = .9+.12*noise(vec2(floor(across/.402)*7.1, floor(along/2.4)));
        vec3 wood = vec3(.307,.212,.133)*(.78+grain)*board;
        vec3 c = mix(wood, vec3(.07,.04,.025), batten*.9);
        // Light falls off between the luminaire rows; the sides of drops and fascias stay in shade.
        float row = abs(mod(across-rowOffset+${(ROW_PITCH / 2).toFixed(2)}, ${ROW_PITCH.toFixed(2)})-${(ROW_PITCH / 2).toFixed(2)});
        float lit = .5+.75*exp(-row*1.25);
        float soffit = smoothstep(.82,.95,abs(N.y));
        c = mix(vec3(.085,.068,.052)*(.85+grain), c*lit, soffit);
        float dist = distance(world, cameraPosition);
        c = mix(c, vec3(.26,.256,.247), smoothstep(5.,48.,dist)*.33);
        gl_FragColor = vec4(c, 1.);
        #include <colorspace_fragment>
      }`,
  });
}

/** Cased luminaires (rally canopy fixture: dark alloy housing, warm diffuser, steel lip), one draw. */
function luminaires(spots: THREE.Matrix4[]) {
  const housing = new THREE.BoxGeometry(0.294, 0.113, HOUSING_LENGTH).translate(0, -0.0565, 0);
  const lamp = new THREE.BoxGeometry(0.227, 0.03, LAMP_LENGTH).translate(0, -0.128, 0);
  const lip = new THREE.BoxGeometry(0.31, 0.018, HOUSING_LENGTH + 0.02).translate(0, -0.11, 0);
  const paint = (geo: THREE.BufferGeometry, color: THREE.Color) => {
    const colors = new Float32Array(geo.attributes.position!.count * 3);
    for (let i = 0; i < colors.length; i += 3) colors.set([color.r, color.g, color.b], i);
    geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    return geo;
  };
  const merged = [paint(housing, new THREE.Color(0x3a4248).multiplyScalar(0.6)),
    paint(lip, new THREE.Color(0xc0c8c8).multiplyScalar(0.35)),
    paint(lamp, new THREE.Color(0xffe7be).multiplyScalar(2.3))];
  const geometry = new THREE.BufferGeometry();
  const parts = merged.map((g) => g.toNonIndexed());
  const count = parts.reduce((sum, g) => sum + g.attributes.position!.count, 0);
  for (const name of ["position", "normal", "color"] as const) {
    const out = new Float32Array(count * 3);
    let at = 0;
    for (const g of parts) { out.set(g.attributes[name]!.array as Float32Array, at); at += g.attributes[name]!.array.length; }
    geometry.setAttribute(name, new THREE.BufferAttribute(out, 3));
  }
  for (const g of [...merged, ...parts]) g.dispose();
  const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshBasicMaterial({ vertexColors: true, name: "astra-b1-luminaire" }), spots.length);
  spots.forEach((m, i) => mesh.setMatrixAt(i, m));
  mesh.name = "astra-b1-luminaires";
  mesh.computeBoundingSphere();
  return mesh;
}

/** The rally's indoor mirror: a blurred, fresnel-weighted reflection blended over the existing floor. */
function mirrorFloor(floors: THREE.Mesh[], floorY: number) {
  const positions: number[] = [];
  const tri = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (const mesh of floors) {
    const world = drawnMatrix(mesh);
    if (!world) continue;
    const geo = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry;
    const pos = geo.attributes.position as THREE.BufferAttribute;
    // Only the walking surface at the B1 datum: slab undersides and edges would stack the blend.
    // Local plane z = 0 with +z up after the -90° turn: world (x, z) → local (x, -z).
    for (let i = 0; i + 2 < pos.count; i += 3) {
      tri.forEach((v, k) => v.fromBufferAttribute(pos, i + k).applyMatrix4(world));
      if (tri.some((v) => Math.abs(v.y - floorY) > 0.02)) continue;
      for (const v of tri) positions.push(v.x, -v.z, 0);
    }
    if (geo !== mesh.geometry) geo.dispose();
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  const shader = {
    uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: new THREE.Matrix4() }, strength: { value: 1 } },
    vertexShader: /* glsl */ `
      uniform mat4 textureMatrix;
      varying vec4 vMirror;
      varying vec3 world;
      void main(){
        world = (modelMatrix*vec4(position,1.)).xyz;
        vMirror = textureMatrix*vec4(position,1.);
        gl_Position = projectionMatrix*viewMatrix*vec4(world,1.);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse;
      uniform float strength;
      varying vec4 vMirror;
      varying vec3 world;
      ${astraNoiseGLSL}
      void main(){
        vec2 p = world.xz;
        vec3 V = normalize(cameraPosition-world);
        float fres = pow(1.-abs(V.y),3.);
        float mottling = noise(p*3.)*.3+noise(p*19.)*.24+noise(p*84.)*.46;
        vec2 uv = vMirror.xy/vMirror.w;
        uv += (vec2(noise(p*62.),noise(p*37.))-.5)*.011;
        // Honed stone, not a wet mirror: a wide vertical smear and a little sideways spread.
        vec3 r = vec3(0.);
        for (int i=-3;i<=3;i++) for (int j=-1;j<=1;j++)
          r += texture2D(tDiffuse, uv+vec2(float(j)*.0035, float(i)*.0055)).rgb/21.;
        float f = (.09+.3*fres)*(.8+.4*mottling)*strength;
        // Blend: floor*alpha + rgb. The old stone sits a stop lower, like the rally's indoor tile,
        // then takes the blurred mirror plus the rally's highlight lift on bright lamps.
        float keep = mix(1., .7*(.92+.16*mottling), strength);
        vec3 hi = max(r-.8, 0.)*.06*strength;
        gl_FragColor = vec4(r*f+hi, keep*(1.-f));
      }`,
  };
  const mirror = new Reflector(geometry, { textureWidth: 768, textureHeight: 512, multisample: 0, shader });
  const material = mirror.material as THREE.ShaderMaterial;
  // result = reflection + floor * alpha (the shader premultiplies; alpha also darkens the stone).
  // Slab winding follows the station frame, so the overlay draws both faces of its single plane.
  Object.assign(material, { side: THREE.DoubleSide, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.SrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
  mirror.name = "astra-b1-mirror";
  mirror.rotation.x = -Math.PI / 2;
  mirror.position.y = floorY + 0.003;
  mirror.renderOrder = 1;
  return mirror;
}

/**
 * Dress the Shinjuku B1 hall in the rally's look. Returns a disposer that restores the old
 * ceiling, the old fixtures and removes everything added.
 */
export function dressAstraB1(root: THREE.Object3D, camera: THREE.Camera, search: string, mirror: boolean): () => void {
  const level = root.getObjectByName("level-B1");
  if (!level) return () => {};
  const floors: THREE.Mesh[] = [], ceilings: THREE.Mesh[] = [], walls: THREE.Mesh[] = [];
  level.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || (o instanceof THREE.InstancedMesh && !o.userData.tightCulling)) return;
    const name = [o.material].flat()[0]?.name ?? "";
    if (name === "mat.ceiling") ceilings.push(o);
    else if (name.startsWith("mat.floor")) floors.push(o);
    else if (name === "mat.wall") walls.push(o);
  });
  if (!floors.length || !ceilings.length) return () => {};
  const box = new THREE.Box3();
  for (const f of floors) {
    const world = drawnMatrix(f);
    if (!world) continue;
    f.geometry.computeBoundingBox();
    box.union(f.geometry.boundingBox!.clone().applyMatrix4(world));
  }
  const floorY = box.min.y;
  const ceilingAt = ceilingIndex(ceilings, floorY + CEILING_BAND[0], floorY + CEILING_BAND[1]);

  // Hall axis: the length-weighted mean direction of the old B1 strips (doubled angles, so ±dir agree).
  const strips = root.getObjectByName("linear-light:underground") as THREE.InstancedMesh | undefined;
  const hidden: Array<[number, THREE.Matrix4]> = [];
  let sx = 0, sz = 0;
  const m = new THREE.Matrix4(), pos = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3(), dir = new THREE.Vector3();
  if (strips) {
    strips.updateWorldMatrix(true, false);
    for (let i = 0; i < strips.count; i++) {
      strips.getMatrixAt(i, m);
      m.premultiply(strips.matrixWorld).decompose(pos, q, s);
      dir.set(0, 0, 1).applyQuaternion(q);
      const height = ceilingAt(pos.x, pos.z);
      if (Math.abs(dir.y) > 0.05 || height === null || Math.abs(height - pos.y) > 0.25) continue;
      const angle = 2 * Math.atan2(dir.z, dir.x);
      sx += Math.cos(angle) * s.z; sz += Math.sin(angle) * s.z;
      strips.getMatrixAt(i, m);
      hidden.push([i, m.clone()]);
    }
  }
  const theta = hidden.length ? Math.atan2(sz, sx) / 2 : 0;
  const axis = new THREE.Vector2(Math.cos(theta), Math.sin(theta));
  const cross = new THREE.Vector2(-axis.y, axis.x);

  // Luminaire grid: rows every 3.6 m across, 4 m pitch along; keep fixtures fully under one level ceiling.
  const corners = [box.min, box.max].flatMap((c) => [new THREE.Vector2(c.x, c.z)]);
  corners.push(new THREE.Vector2(box.min.x, box.max.z), new THREE.Vector2(box.max.x, box.min.z));
  const alongs = corners.map((c) => c.dot(axis)), acrosses = corners.map((c) => c.dot(cross));
  const rowOffset = 0;
  const spots: THREE.Matrix4[] = [];
  const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(axis.x, 0, axis.y));
  for (let r = Math.ceil(Math.min(...acrosses) / ROW_PITCH); r * ROW_PITCH <= Math.max(...acrosses); r++) {
    for (let k = Math.ceil(Math.min(...alongs) / FIXTURE_PITCH); k * FIXTURE_PITCH <= Math.max(...alongs); k++) {
      const u = k * FIXTURE_PITCH, v = r * ROW_PITCH + rowOffset;
      const heights: number[] = [];
      for (const t of [-0.5, -0.25, 0, 0.25, 0.5]) for (const side of [-0.16, 0.16]) {
        const x = axis.x * (u + t * HOUSING_LENGTH) + cross.x * (v + side), z = axis.y * (u + t * HOUSING_LENGTH) + cross.y * (v + side);
        const h = ceilingAt(x, z);
        if (h === null) break;
        heights.push(h);
      }
      if (heights.length < 10 || Math.max(...heights) - Math.min(...heights) > 0.03) continue;
      const center = new THREE.Vector3(axis.x * u + cross.x * v, Math.min(...heights) - 0.004, axis.y * u + cross.y * v);
      spots.push(new THREE.Matrix4().compose(center, turn, new THREE.Vector3(1, 1, 1)));
    }
  }

  const added: THREE.Object3D[] = [];
  const fixtures = luminaires(spots);
  level.attach(fixtures);
  added.push(fixtures);
  if (strips) {
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (const [i] of hidden) strips.setMatrixAt(i, zero);
    strips.instanceMatrix.needsUpdate = true;
  }

  const soffit = soffitMaterial(axis, rowOffset);
  const swapped = ceilings.map((mesh) => [mesh, mesh.material] as const);
  for (const [mesh] of swapped) mesh.material = soffit;

  // The rally's ivory cladding: the near-white panels sit lower so lamps, signs and the magenta band read.
  // The clone keeps the original shader hooks (lightmap, crease, sheen) and their shared uniforms.
  const repainted = walls.map((mesh) => [mesh, mesh.material as THREE.MeshStandardMaterial] as const);
  const ivoryWalls = new Map<THREE.Material, THREE.MeshStandardMaterial>();
  for (const [mesh, material] of repainted) {
    let twin = ivoryWalls.get(material);
    if (!twin) {
      twin = material.clone();
      const compile = material.onBeforeCompile.bind(material), key = material.customProgramCacheKey.bind(material);
      // Rally piers stand on a dark alloy skirt; the B1 cladding gets the same base.
      twin.onBeforeCompile = (shader, renderer) => {
        compile(shader, renderer);
        shader.vertexShader = shader.vertexShader.replace("#include <project_vertex>", `#include <project_vertex>
          vec4 astraLocal = vec4(transformed, 1.);
          #ifdef USE_INSTANCING
            astraLocal = instanceMatrix*astraLocal;
          #endif
          astraY = (modelMatrix*astraLocal).y;`).replace("void main() {", "varying float astraY;\nvoid main() {");
        shader.fragmentShader = shader.fragmentShader.replace("#include <map_fragment>", `#include <map_fragment>
          float astraSkirt = 1.-smoothstep(${(floorY + 0.3).toFixed(3)}, ${(floorY + 0.312).toFixed(3)}, astraY);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.056,.075,.088), astraSkirt);
          float astraLip = smoothstep(${(floorY + 0.3).toFixed(3)}, ${(floorY + 0.306).toFixed(3)}, astraY)*(1.-smoothstep(${(floorY + 0.33).toFixed(3)}, ${(floorY + 0.336).toFixed(3)}, astraY));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.52,.56,.56), astraLip);`).replace("void main() {", "varying float astraY;\nvoid main() {");
      };
      twin.customProgramCacheKey = () => key() + "|astra-b1-wall";
      twin.color.multiply(new THREE.Color(0xd9d4c6));
      twin.name = "astra-b1-wall";
      ivoryWalls.set(material, twin);
    }
    mesh.material = twin;
  }

  if (mirror && new URLSearchParams(search).get("floor") !== "sheen") {
    const mirror = mirrorFloor(floors, floorY);
    const draw = mirror.onBeforeRender;
    const strength = (mirror.material as THREE.ShaderMaterial).uniforms.strength!;
    // Reflect only while the eye is on B1, like the rally's current-floor mirror.
    mirror.onBeforeRender = function (renderer, scene, eye, geometry, material, group) {
      const on = eye === camera && eye.position.y > floorY - 0.5 && eye.position.y < floorY + CEILING_BAND[1];
      strength.value = on ? 1 : 0;
      if (on) draw.call(this, renderer, scene, eye, geometry, material, group);
    };
    level.attach(mirror);
    added.push(mirror);
  }
  root.userData.astraB1 = { floors: floors.length, mirrorVerts: (level.getObjectByName("astra-b1-mirror") as THREE.Mesh | undefined)?.geometry.attributes.position!.count ?? 0, fixtures: spots.length, hiddenStrips: hidden.length, axisDeg: +(theta * 180 / Math.PI).toFixed(1), floorY };

  return () => {
    for (const o of added) {
      o.removeFromParent();
      if (o instanceof Reflector) o.dispose();
      if (o instanceof THREE.Mesh) { o.geometry.dispose(); [o.material].flat().forEach((x) => x.dispose()); }
    }
    for (const [mesh, material] of swapped) mesh.material = material;
    for (const [mesh, material] of repainted) mesh.material = material;
    for (const twin of ivoryWalls.values()) twin.dispose();
    soffit.dispose();
    if (strips) {
      for (const [i, matrix] of hidden) strips.setMatrixAt(i, matrix);
      strips.instanceMatrix.needsUpdate = true;
    }
    delete root.userData.astraB1;
  };
}
