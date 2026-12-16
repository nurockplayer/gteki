// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import type * as T from "three";
import type { TobuJrReservation } from "./tobu-jr-reservation.ts";

type Well = ReturnType<TobuJrReservation["stairwell"]>;

// Illustrative cladding on the existing 1F retail faces of the Metropolitan stair enclosure.
// Four boxes meet at the corners. Their coplanar end caps must use the same full-wall coordinates,
// not independently stretched box UVs. No cladding polygons, texture, lights or extra pass.
export function finishTobuCore(THREE: typeof T, mesh: T.Mesh<T.BufferGeometry, T.MeshBasicMaterial>, well: Well) {
  const { geometry, material } = mesh;
  // The visual geometry lives across unload/reload, the material belongs to one visit.
  if (!geometry.hasAttribute("tobuPanel")) {
    geometry.computeBoundingBox();
    const { min, max } = geometry.boundingBox!;
    const p = geometry.getAttribute("position"), n = geometry.getAttribute("normal");
    const panel = new THREE.BufferAttribute(new Float32Array(p.count * 4), 4);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i), nx = n.getX(i), nz = n.getZ(i);
      const alongZ = Math.abs(nx) > 0.99 && (nx > 0 ? x > well.box.x1 : x < well.box.x0);
      const alongX = Math.abs(nz) > 0.99 && (nz > 0 ? z > well.box.z1 : z < well.box.z0);
      // Zero span leaves the JR faces, soffit, lid and horizontal wall returns on their original colours.
      if (!alongZ && !alongX) continue;
      panel.setXYZW(i, alongZ ? z - min.z : x - min.x, p.getY(i) - well.endBottom,
        alongZ ? max.z - min.z : max.x - min.x, alongZ ? 0.84 : 1);
    }
    geometry.setAttribute("tobuPanel", panel);
  }
  material.customProgramCacheKey = () => "gteki-tobu-core-1";
  material.onBeforeCompile = shader => {
    const vertex = "#include <begin_vertex>", color = "#include <color_fragment>";
    if (!shader.vertexShader.includes(vertex) || !shader.fragmentShader.includes(color)) return;
    shader.uniforms.tobuClear = { value: well.lid.y - well.endBottom };
    shader.vertexShader = "attribute vec4 tobuPanel;\nvarying vec4 vTobuPanel;\n" +
      shader.vertexShader.replace(vertex, vertex + "\n vTobuPanel = tobuPanel;");
    shader.fragmentShader = finish + shader.fragmentShader.replace(color, color + /* glsl */ `
      vec2 tobuPixel = max(fwidth(vTobuPanel.xy), vec2(.001));
      if (gl_FrontFacing && vTobuPanel.z > 0. && vTobuPanel.y >= 0. && vTobuPanel.y <= tobuClear) {
        diffuseColor.rgb = tobuCladding(vTobuPanel, tobuPixel);
      }`);
  };
}

const finish = /* glsl */ `
  varying vec4 vTobuPanel;
  uniform float tobuClear;

  // Screen-space coverage of a thin strip. Smooth both edges, even when a seam is sub-pixel.
  float tobuStrip(float d, float r, float aa) {
    return smoothstep(-r-aa, -r+aa, d) - smoothstep(r-aa, r+aa, d);
  }
  vec3 tobuCladding(vec4 panel, vec2 pixel) {
    float u = panel.x, h = panel.y, span = panel.z, drop = tobuClear-h;
    vec2 aa = pixel*.6;
    float pitch = span/max(1.,floor(span/1.16+.5));
    float seam = (fract(u/pitch+.5)-.5)*pitch;
    float edge = min(u, span-u);
    float detail = 1.-smoothstep(.035,.22,pixel.x);
    float wash = .5-.5*cos(6.283185*u/pitch);
    float grain = fract(52.982*fract(dot(floor(panel.xy*145.),vec2(.06711,.00584))));
    float fleck = (grain-.5)*.032*(1.-smoothstep(.002,.009,max(pixel.x,pixel.y)));

    // Honed ivory panels and a darker stone dado. Cove light falls away below the lip.
    vec3 stone = mix(vec3(.415,.328,.246),vec3(.665,.586,.477),smoothstep(.915-aa.y,.915+aa.y,h));
    stone *= panel.w*(.945+.07*wash*detail+fleck)*(.7+.3*smoothstep(.07,.48,h));
    stone += vec3(.355,.261,.147)*exp(-3.45*max(drop-.195,0.))*(.74+.26*wash*detail);
    stone *= 1.-detail*(.58*tobuStrip(seam,.008,aa.x)+.105*tobuStrip(seam-.013,.021,aa.x));
    stone += vec3(.135,.116,.085)*detail*tobuStrip(seam+.015,.006,aa.x);

    // A recessed foot, brushed brass belt and corner guards. Broad highlights survive on the phone tier.
    vec3 brass = vec3(.43,.28,.133)*panel.w;
    vec3 glint = vec3(.49,.404,.266);
    vec3 shadow = vec3(.071,.047,.034);
    stone = mix(shadow,stone,smoothstep(.128-aa.y,.128+aa.y,h));
    stone = mix(stone,brass,tobuStrip(h-.143,.014,aa.y));
    stone *= 1.-.47*tobuStrip(h-.89,.032,aa.y);
    stone = mix(stone,brass,tobuStrip(h-.921,.029,aa.y));
    stone += glint*tobuStrip(h-.938,.009,aa.y);
    stone *= 1.-.43*tobuStrip(edge-.084,.014,aa.x);
    stone = mix(stone,brass*.79,1.-smoothstep(.071-aa.x,.071+aa.x,edge));
    stone += glint*tobuStrip(edge-.042,.012,aa.x);

    // Shadow return and flush diffuser at the ceiling. Never spill onto the JR channel above.
    stone = mix(shadow,stone,smoothstep(.164-aa.y,.164+aa.y,drop));
    stone = mix(stone,brass,tobuStrip(drop-.074,.018,aa.y));
    return mix(stone,vec3(1.68,1.37,.94),tobuStrip(drop-.17,.026,aa.y));
  }
`;
