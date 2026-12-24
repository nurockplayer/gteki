// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
// E27 B6. The kit's raised magenta trim is already the top line (464.5–509.5 mm).
// Add the broader line on the enamel below it. The spacing is a visual treatment,
// not a survey measurement. Leave the separate glazing, cap, stiles and trim alone.
import * as THREE from "three";

/** One cache per fittings pass, separate from the general material cache even if another level shares a kit. */
export function makeE27DoorFinish(owned: THREE.ShaderMaterial[]) {
  const twins = new Map<THREE.Material, THREE.ShaderMaterial>();
  return (mesh: THREE.Mesh, source: THREE.Material): THREE.ShaderMaterial | null => {
    if (!(mesh instanceof THREE.InstancedMesh) || mesh.parent?.name !== "level-B6") return null;
    const part = /^gteki_platform_(fixed|leaf)_enamel$/.exec(source.name)?.[1];
    if (!part) return null;
    const prior = twins.get(source);
    if (prior) return prior;
    const twin = new THREE.ShaderMaterial({
      name: `astra-paint:${source.name}`,
      side: source.side,
      uniforms: {
        base: { value: new THREE.Color(0xf4f1e8) },
        ink: { value: new THREE.Color(0xb21b50) },
        // build_exit1_look.py builds leaves about a 620 mm pivot; build.ts animates
        // their instances at that offset. Height in the part never depends on the train clock.
        pivot: { value: part === "leaf" ? .62 : 0 },
        band: { value: new THREE.Vector2(.38, .444) },
      },
      vertexShader: /* glsl */ `
        uniform float pivot;
        varying float h;
        varying vec3 world, n;
        void main() {
          h = position.y + pivot;
          mat4 m = modelMatrix;
          #ifdef USE_INSTANCING
            m = modelMatrix * instanceMatrix;
          #endif
          vec4 wp = m * vec4(position, 1.);
          world = wp.xyz;
          // The fixed bays stretch along x. Keep the pressed edge normals true.
          mat3 a = mat3(m);
          n = normalize(a * (normal / max(vec3(dot(a[0],a[0]), dot(a[1],a[1]), dot(a[2],a[2])), vec3(1e-8))));
          gl_Position = projectionMatrix * viewMatrix * wp;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 base, ink;
        uniform vec2 band;
        varying float h;
        varying vec3 world, n;
        void main() {
          // Pixel coverage of the stripe, including when it is narrower than one pixel.
          float px = max(fwidth(h), .0001);
          float coverage = clamp((min(h + .5*px, band.y) - max(h - .5*px, band.x)) / px, 0., 1.);
          vec3 enamel = mix(base, ink, coverage);
          vec3 N = normalize(n);
          if (!gl_FrontFacing) N = -N;
          vec3 V = normalize(cameraPosition - world);
          vec3 R = reflect(-V, N);
          float rim = pow(clamp(1. - abs(dot(V,N)), 0., 1.), 3.);
          float strip = exp(-abs(abs(R.y) - .58) * 16.);
          // Soft contact at the recessed kick and raised trim, with the bay wash
          // and haze of rallyFinish. The lacquer reflects less than the steel cap.
          float light = .835 + .078*cos(world.z * 1.570796) + .05*abs(N.z);
          light *= .78 + .22*smoothstep(.084, .19, h);
          light *= 1. - .17*smoothstep(.448, .465, h);
          vec3 white = vec3(1., .985, .95);
          vec3 c = enamel * light + white * (.09*rim + .085*strip);
          c = mix(c, white*.26, smoothstep(5.,48.,distance(cameraPosition,world))*.33);
          gl_FragColor = vec4(c, 1.);
          #include <colorspace_fragment>
        }`,
    });
    twins.set(source, twin);
    owned.push(twin);
    return twin;
  };
}
