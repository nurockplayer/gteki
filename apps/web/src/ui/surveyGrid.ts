// ENU reference grid under the independent PLATEAU model. No ray target, depth
// writes, world geometry or connection to the navigation scene.
import { Mesh, PlaneGeometry, ShaderMaterial } from "three";

export function surveyGrid() {
  const ground = new Mesh(new PlaneGeometry(10000, 10000), new ShaderMaterial({
    depthWrite: false,
    toneMapped: false,
    vertexShader: `
      varying vec2 en;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        en = vec2(world.x, -world.z);
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: `
      varying vec2 en;
      float lines(vec2 q) {
        vec2 fw = max(fwidth(q), vec2(1.e-6));
        vec2 d = abs(fract(q + .5) - .5) / fw;
        vec2 coverage = (1.0 - smoothstep(vec2(.0), vec2(.95), d))
                      * (1.0 - smoothstep(vec2(.06), vec2(.21), fw));
        return max(coverage.x, coverage.y);
      }
      void main() {
        float ink = .022 * lines(en) + .052 * lines(en / 10.0) + .089 * lines(en / 50.0);
        vec3 c = mix(vec3(.008, .018, .026), vec3(.15, .29, .32), ink);
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  }));
  ground.rotation.x = -Math.PI / 2;
  ground.renderOrder = -100;
  ground.name = "survey-grid";
  return ground;
}
