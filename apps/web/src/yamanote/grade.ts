import * as T from "three";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";

// Short-range screen-space occlusion grounds the carriage, people and fixtures.
// Use the actual perspective depth, so the halo falls off in metres.
export function createFilm(renderer: T.WebGLRenderer, camera: T.PerspectiveCamera, day: boolean) {
  const depth = new T.DepthTexture(1, 1, T.UnsignedIntType);
  const view = new T.WebGLRenderTarget(1, 1, { depthTexture: depth, type: T.HalfFloatType, samples: 2 });
  const pixel = new T.Vector2();
  const quad = new FullScreenQuad(
    new T.ShaderMaterial({
      uniforms: {
        frame: { value: view.texture },
        depth: { value: depth },
        pixel: { value: pixel },
        near: { value: camera.near },
        far: { value: camera.far },
      },
      vertexShader: `varying vec2 v;
      void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}`,
      fragmentShader: `
      varying vec2 v;
      uniform sampler2D frame, depth;
      uniform float near, far;
      uniform vec2 pixel;
      float metres(vec2 uv){
        float d=texture2D(depth,uv).r;
        return near*far/(far-d*(far-near));
      }
      void main(){
        vec3 c=texture2D(frame,v).rgb;
        float here=metres(v);
        float rad=clamp(.23/(here*pixel.y),3.,45.);
        float ao=0.;
        vec3 bloom=vec3(0.);
        vec2 rotation=vec2(.7071,.7071);
        for(int i=0;i<6;i++){
          vec2 p=rotation*pixel;
          float r=rad*(.14+.152*float(i));
          float a=here-metres(v+p*r),b=here-metres(v-p*r);
          float slope=here*r*pixel.y;
          float concave=smoothstep(.004+slope*.3,.025+slope*2.,a+b);
          ao+=concave*(1.-smoothstep(.1,.6,max(abs(a),abs(b))));
          vec2 offset=p*(2.8+float(i)*3.);
          bloom+=max(vec3(0.),texture2D(frame,v+offset).rgb-.73);
          bloom+=max(vec3(0.),texture2D(frame,v-offset).rgb-.73);
          rotation=mat2(.866,.5,-.5,.866)*rotation;
        }
        c*=1.-ao*.094;
        c+=bloom*.027;
        c*=mix(1.045,.89,smoothstep(.28,.68,length(v-.5)));
        c=pow(max(c,vec3(0.)),vec3(1.103))*${day ? "vec3(1.13,1.043,.98)" : "vec3(.96,1.027,1.085)"};
        c=c*(1.+c*.19)/(.93+c*.37);
        gl_FragColor=vec4(c,1.);
        #include <colorspace_fragment>
      }`,
      depthTest: false,
      depthWrite: false,
    }),
  );
  return (scene: T.Scene) => {
    const { width, height } = renderer.domElement;
    view.setSize(width, height);
    pixel.set(1 / width, 1 / height);
    renderer.setRenderTarget(view);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    quad.render(renderer);
  };
}
