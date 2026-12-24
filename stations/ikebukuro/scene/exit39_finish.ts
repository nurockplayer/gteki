// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import type * as T from "three";

// Illustrative finishes, not survey data. The turn at 39 currently shares one shell draw
// with exit 35. Keep its positions, colour fallback, camera mesh and depth twin intact.
// Only the original enclosure faces, one level sill and the existing rails receive paint.
export function finishExit39(
  THREE: typeof T, shell: T.Mesh<T.BufferGeometry, T.MeshBasicMaterial>, rails: T.MeshBasicMaterial,
  start: number, end: number, sill: number,
) {
  const normal = shell.geometry.getAttribute("normal");
  const part = new Uint8Array(normal.count);
  for (let i = start; i < end; i++) {
    part[i] = Math.abs(normal.getY(i)) > .99 ? 3 : Math.abs(normal.getX(i)) > .99 ? 2 : 1;
  }
  part.fill(4, sill, sill + 6);
  shell.geometry.setAttribute("x39Part", new THREE.BufferAttribute(part, 1));
  const vertex = "#include <begin_vertex>", color = "#include <color_fragment>";
  shell.material.customProgramCacheKey = () => "gteki-ikebukuro-39-ceramic-2";
  shell.material.onBeforeCompile = shader => {
    if (!shader.vertexShader.includes(vertex) || !shader.fragmentShader.includes(color)) return;
    shader.vertexShader = "attribute float x39Part;\nvarying vec4 vX39;\n" +
      shader.vertexShader.replace(vertex, vertex + "\n vX39 = vec4(position, x39Part);");
    shader.fragmentShader = ceramic + shader.fragmentShader.replace(color, color + /* glsl */ `
      vec3 x39Pixel = max(fwidth(vX39.xyz), vec3(.0005));
      if (vX39.w > .5) diffuseColor.rgb = x39Finish(vX39.xyz, vX39.w, x39Pixel);
      // The added parts of the lower landing continue the 600 mm paving of the surveyed floor beside them.
      else if (vX39.x > 168. && abs(vX39.y-29.84) < .002)
        diffuseColor.rgb = x39Modules(vec3(.215,.182,.153), vX39.xz, vec2(.6), x39Pixel.xz*.62, .003);
    `);
  };

  // All the cylindrical grips and posts in this batch belong to 39. The cylinder's
  // sides and flat caps have separate normals. Its only non-uniform scale is axial.
  rails.customProgramCacheKey = () => "gteki-ikebukuro-39-satin-1";
  rails.onBeforeCompile = shader => {
    if (!shader.vertexShader.includes(vertex) || !shader.fragmentShader.includes(color)) return;
    const varying = "varying vec3 vRailNormal39, vRailEye39;\n";
    shader.vertexShader = varying + shader.vertexShader.replace(vertex, vertex + /* glsl */ `
      vRailNormal39 = normalize(mat3(modelMatrix) * normal);
      vRailEye39 = cameraPosition - (modelMatrix * vec4(position, 1.)).xyz;
    `);
    shader.fragmentShader = varying + shader.fragmentShader.replace(color, color + /* glsl */ `
      vec3 railReflection39 = reflect(-normalize(vRailEye39), normalize(vRailNormal39));
      float railUp39 = smoothstep(-.42, .78, railReflection39.y);
      diffuseColor.rgb = mix(vec3(.081,.096,.105), vec3(.58,.61,.595), railUp39);
      diffuseColor.rgb += vec3(.71,.68,.60)*exp(-75.*pow(abs(railReflection39.y-.43), 2.));
    `);
  };
}

const ceramic = /* glsl */ `
  varying vec4 vX39;
  float x39Strip(float d, float r, float aa) {
    return smoothstep(-r-aa, -r+aa, d) - smoothstep(r-aa, r+aa, d);
  }
  // Recessed, bevelled grout. Fade the joints and tile variation when a cell becomes subpixel.
  vec3 x39Modules(vec3 base, vec2 p, vec2 pitch, vec2 aa, float joint) {
    vec2 cell = p/pitch;
    vec2 d = (fract(cell+.5)-.5)*pitch;
    float fade = 1.-smoothstep(.11,.50,max(aa.x/pitch.x,aa.y/pitch.y));
    float tint = fract(52.982*fract(dot(floor(cell),vec2(.06711,.00584))));
    float seam = max(x39Strip(d.x,joint,aa.x),x39Strip(d.y,joint,aa.y));
    float edge = max(x39Strip(d.x-.006,.003,aa.x),x39Strip(d.y+.006,.003,aa.y));
    return base * (1. + fade*(.075*(tint-.5) - .56*seam + .16*edge));
  }
  vec3 x39Finish(vec3 p, float kind, vec3 pixel) {
    // West and north inner wall origins in renderer metres. TP is unchanged.
    vec2 st = p.xz - vec2(168.1,178.31);
    vec3 aa = pixel*.62;
    float mouth = smoothstep(3.4,8.25,st.x);
    float lateral = min(st.y,4.24-st.y);
    float edge = min(min(st.x,8.25-st.x),lateral);
    vec3 stainless = vec3(.24,.29,.30), shine = vec3(.55,.55,.49);
    if (kind > 3.5) {
      // Just the original one-metre sill behind stair068. No added walking surface.
      // Whole slabs from the surveyed top nosing (skewed in the survey) to the parallel free edge.
      vec2 lip = vec2(.3727,.9279), q = p.xz - vec2(172.431,178.354);
      vec2 slabs = vec2(dot(q,vec2(lip.y,-lip.x)), dot(q,lip));
      vec3 stone = x39Modules(vec3(.37,.335,.29), slabs, vec2(.4640,.5026), vec2(max(aa.x,aa.z)), .003);
      float foot = min(p.z-178.354,179.753-p.z);
      return stone * (.63+.37*smoothstep(.01,.22,foot));
    }
    if (kind > 2.5) {
      // The existing two strip lights, underneath this ceiling, stay in their original draw.
      float fixture = min(abs(st.y-.045),abs(st.y-2.895));
      float path = smoothstep(1.03,1.1,st.x)*(1.-smoothstep(5.5,5.57,st.x));
      vec3 soffit = x39Modules(vec3(.575,.557,.518),st,vec2(.825,.53),aa.xz,.004);
      soffit *= .63+.25*smoothstep(.012,.31,edge)+.12*mouth;
      soffit += vec3(.47,.425,.33)*path*exp(-4.6*fixture);
      return mix(soffit, stainless, path*x39Strip(fixture-.078,.028,aa.z));
    }

    bool endWall = kind > 1.5;
    float u = endWall ? st.y : st.x;
    float du = endWall ? aa.z : aa.x;
    float corner = min(u,(endWall ? 4.24 : 8.25)-u);
    float drop = max(0.,35.05-p.y);
    // Follow the rise between the first and last surveyed noses, not the bent graph edge.
    // These are finish datums only. No room, tread, landing or collider is reconstructed here.
    float upper = mix(31.565,32.646,clamp((p.x-171.083)/1.425,0.,1.));
    float lower = mix(31.07,30.187,clamp((p.x-171.065)/1.036,0.,1.));
    float h = p.y - mix(upper,lower,clamp(st.y/4.24,0.,1.));
    float dh = aa.y+aa.x*.86+aa.z*.59;
    float lamp = endWall ? min(abs(st.y-.045),abs(st.y-2.895)) : max(abs(st.x-3.3)-2.2,0.);
    float wash = exp(-1.65*lamp*lamp);
    float relief = .79+.13*wash+.25*mouth;
    relief *= (.56+.44*smoothstep(.0,.53,corner))*(.68+.32*smoothstep(.06,.61,h));

    // Warm glazed wall modules, blue-green dado and a satin metal trim that wraps the turn.
    vec3 tile = mix(vec3(.095,.165,.176),vec3(.637,.605,.535),smoothstep(1.18-dh,1.18+dh,h));
    vec3 wall = x39Modules(tile,vec2(u,drop),vec2(endWall ? .53 : .55,.235),vec2(du,aa.y),.0038);
    vec3 glaze = x39Modules(vec3(.038,.239,.232), vec2(u,h),vec2(.102,.063),vec2(du,dh),.0025);
    wall = mix(wall,glaze,x39Strip(h-1.23,.106,dh));
    wall = mix(wall,stainless,x39Strip(h-1.104,.029,dh));
    wall += shine*x39Strip(h-1.128,.006,dh);
    wall = mix(wall,vec3(.52,.32,.126),x39Strip(h-1.37,.011,dh));
    wall += vec3(.081,.105,.11)*exp(-7.*abs(h-1.52))*wash;
    wall *= relief;
    wall += vec3(.37,.327,.244)*(.47+.53*wash)*exp(-2.13*max(0.,drop-.135));

    // Narrow folded corner protectors and the continuous shadow reveal below the soffit.
    wall = mix(wall,stainless*.65,1.-smoothstep(.059-du,.059+du,corner));
    wall += shine*.65*x39Strip(corner-.041,.007,du);
    wall = mix(vec3(.052,.062,.064),wall,smoothstep(.116-aa.y,.116+aa.y,drop));
    wall = mix(wall,stainless,x39Strip(drop-.069,.019,aa.y));
    return mix(wall,vec3(1.36,1.205,.922),x39Strip(drop-.13,.018,aa.y));
  }
`;
