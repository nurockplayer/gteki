// SPDX-FileCopyrightText: GTEki contributors
// SPDX-License-Identifier: Apache-2.0
uniform vec3 origin, across, lightsAt[COUNT];
uniform sampler2D mask;
uniform bool cut;
varying vec3 p,n;
varying vec2 tag;

float hash(vec2 q) {
  vec3 v=fract(q.xyx*vec3(.1031,.1030,.0973));
  v+=dot(v,v.yzx+33.33);
  return fract((v.x+v.y)*v.z);
}
// Filter the joints in screen space so the floor doesn't shimmer in motion.
float joint(float u,float width) {
  float aa=max(fwidth(u),.0001);
  return (1.-smoothstep(width-aa*.5,width+aa*.5,abs(fract(u+.5)-.5)))
    *min(1.,width*2./aa);
}
float band(float u,float h,float width) {
  return 1.-smoothstep(width,width+max(.001,fwidth(u)),abs(u-h));
}
float waves(vec2 uv) {
  vec2 v=uv*vec2(3.2,5.72);
  float a=length(vec2(fract(v.x)-.5,fract(v.y)*.56));
  float b=length(vec2(fract(v.x+.5)-.5,fract(v.y+.5)*.56));
  return max(joint(a*5.,.052),joint(b*5.,.052));
}
void main() {
  int k=int(tag.x+.5), room=int(tag.y+.5);
  vec3 N=normalize(n)*(gl_FrontFacing ? 1. : -1.);
  vec3 V=normalize(cameraPosition-p);
  vec3 R=reflect(-V,N);
  vec2 uv=vec2(dot(p-origin,across),dot(p-origin,cross(across,vec3(0.,1.,0.))));
  float x=uv.x,s=uv.y;
  bool stair=abs(x)<2.04 && s>-.03 && s<7.21 && room!=2;
  float ground=room==0 ? 4.047 : .28;
  if(room==2) ground-=clamp((p.z-5.5)*.073,0.,.49);
  if(stair) ground=4.047-1.776*clamp(s/3.10,0.,1.)-1.941*clamp((s-3.74)/3.46,0.,1.);
  float y=p.y-ground;
  if(cut && (k==2 || y>.55 || (room==0 && p.y>4.6))) discard;
  // Literal sRGB, identical to the HUD swatch. Bypass lighting and ACES.
  if(k==13) {
    gl_FragColor=vec4(161.,138.,200.,255.)/255.;
    return;
  }
  float warm=smoothstep(1.2,5.1,p.y);
  vec3 tint=mix(vec3(.83,.955,1.09),vec3(1.12,1.,.83),warm);
  vec3 light=vec3(.36+.097*N.y)*tint;
  float shine=0., pool=0.;
  // Analytic local diffuse pools and elongated highlights. No shadow maps
  // or per-fixture render passes on mobile.
  for(int i=0;i<COUNT;i++){
    vec3 L=lightsAt[i]-p;
    float d=dot(L,L);
    float w=max(0.,1.-d*.045);
    if (w<=0.) continue;
    vec3 D=L*inversesqrt(.001+d);
    float fall=w*w/(1.+.49*d);
    pool+=fall*(.34+.66*max(0.,dot(N,D)));
    float r=max(0.,dot(D,R));
    r*=r; r*=r; r*=r;
    shine+=r*r*fall;
  }
  light+=tint*pool*1.62;
  vec2 tc=(p.xz+vec2(12.,18.))/32.;
  vec4 ao=texture2D(mask,tc);
  float wash=2.*ao.g;
  if (room==0 && !stair) {
    light*=.69+.15*dot(N,across);
    light+=vec3(1.,.91,.77)*wash*(.24+.18*N.y);
  }
  float fres=pow(1.-clamp(dot(N,V),0.,1.),4.);
  float contact=room==0 ? ao.r : ao.b;
  float edge=abs(abs(x)-(s>6.06 && x>0.?1.82:2.008));
  if(stair) contact=exp(-edge*6.);
  if(cut && k==0) {
    vec3 paper=room==0 ? vec3(.64,.50,.335) : room==1 ? vec3(.71,.57,.32) : vec3(.26,.42,.49);
    gl_FragColor=vec4(paper*(1.-.54*contact),1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    return;
  }
  vec2 wall=vec2(abs(dot(N,across))>.7 ? s : x,p.y);
  vec2 plane=abs(N.y)>.7 ? uv : wall;
  float grain=(hash(floor(plane*310.))-.5)*(1.-smoothstep(.002,.007,length(fwidth(plane))));
  vec3 c=vec3(.52);
  float spec=.095;
  if(k==0 || k==5) {
    bool tread=k==5 && N.y>.6;
    vec2 grid=uv/vec2(.61,.61);
    if(tread) grid.y=.5;
    float tile=hash(floor(grid));
    c=mix(vec3(.245,.255,.26),vec3(.32,.315,.30),tile*.52+warm*.28);
    if(k==5 && !tread) c=vec3(.16,.18,.19);
    c*=1.-.38*max(joint(grid.x,.004),joint(grid.y,.004));
    c+=grain*.047;
    if(room==2) {
      c*=1.-.14*max(joint(grid.x/3.,.004),joint(grid.y/3.,.004));
      c+=.029*(hash(floor(uv*62.))-.5)*(1.-smoothstep(.006,.02,length(fwidth(uv))));
    }
    if (room==0) {
      vec2 bay=uv/2.44;
      c*=1.-.19*max(joint(bay.x,.004),joint(bay.y,.004));
      c+=.036*(hash(floor(uv*42.))-.5)*(1.-smoothstep(.006,.034,length(fwidth(uv))));
      // Broad, low-contrast sheen from the same ceiling footprint.
      vec2 reflected=tc+R.xz*(5./32.)/max(.08,R.y);
      float sheen=texture2D(mask,reflected).g;
      c+=vec3(.22,.21,.18)*sheen*(.65+.35*tile);
      c+=vec3(.044,.04,.035)*fres;
    }
    c*=1.-.62*contact;
    if(room==0) c*=.88+.12*smoothstep(0.,.65,wash);
    if (room==2) {
      // A soft, cool sheen at grazing incidence, broken at each tile.
      c+=vec3(.065,.082,.094)*fres*(.35+tile);
    }
    spec=.22;
    if(tread) {
      float lip=room==1 ? abs(x) : 3.;
      c*=.86+.14*smoothstep(.0,.8,2.-lip);
    }
  } else if(k==1 || k==4) {
    bool pier=k==4;
    vec2 grid=wall/vec2(1.04,.56);
    float seams=max(joint(grid.x,.002),joint(grid.y,.004));
    c=mix(vec3(.57,.595,.60),vec3(.76,.69,.56),warm);
    if(room==0) {
      c*=.89+.11*smoothstep(.18,1.15,y);
      c+=.045*hash(floor(wall*vec2(1.,11.)));
    }
    if(pier) {
      c=mix(vec3(.36,.43,.45),vec3(.58,.54,.46),warm);
      seams=joint(y/.84,.005);
      c*=.91+.09*dot(N,across);
    }
    if(y<.96) c=mix(c,vec3(.28,.33,.34),.5);
    c*=1.-.44*seams+.038*hash(floor(grid));
    c+=.025*grain;
    if(y<.17) c=vec3(.092,.114,.12);
    c*=1.-.45*band(y,.176,.009);
    if(room==0) {
      c*=1.-.23*band(y,3.18,.024)-.12*band(y,3.235,.008);
      if(pier) c=mix(c,vec3(.11,.20,.20)+.045*waves(wall),band(y,.83,.112));
    }
    if(room==2 && !pier) {
      c*=.88+.12*smoothstep(.0,.35,abs(p.y-2.43));
      c=mix(c,vec3(.12,.22,.24)+.056*waves(wall),band(y,.83,.12));
      c=mix(c,vec3(.52,.28,.095),band(y,.70,.007));
    }
    c=mix(c,vec3(.47,.26,.092),band(y,.97,.013));
    c=mix(c,vec3(.11,.19,.21),band(y,1.012,.018));
    c*=.64+.36*smoothstep(.04,.46,y);
    if(stair && abs(x)<2. && s>4.65 && p.y>4.) {
      // A narrow, embossed wave frieze on the existing cross wall.
      c=mix(c,vec3(.077,.158,.17)+.074*waves(wall),band(p.y,4.92,.72));
    }
    if(stair && abs(x)>1.79) {
      c*=1.-.23*band(y,.71,.056);
      c*=.69+.31*smoothstep(0.,.45,min(abs(s-4.71),abs(s-6.03)));
    }
  } else if(k==2) {
    c=vec3(.66,.665,.65)*(1.-.2*joint(s/1.2,.003)-.18*joint(x/1.2,.003));
    if(room==0) {
      c*=1.-.37*max(joint(s/2.4,.012),joint(x/2.4,.012));
      c*=1.-.12*joint(x/.30,.018);
    }
    c*=1.-.36*contact;
    light+=vec3(.12);
  } else if(k==3 || k==6 || k==14) {
    float high=smoothstep(-.12,.23,R.y);
    float glint=band(R.y,.39,.045)+.57*band(R.y,-.36,.065);
    vec3 env=mix(vec3(.07,.09,.10),vec3(.59,.65,.68),high)+glint*.88;
    env+=.25*band(R.y,.65,.1);
    c=env*(.84+.16*grain);
    spec=.64;
    // Opaque blue-grey leaves and bright brushed hardware in the shaded hall.
    if(k==3) {
      c=vec3(.048,.102,.13)+env*(.16+.44*fres);
      // Subtle frosted wave at the foot of each leaf, including wide
      // doors whose centre joint may be outside the field of view.
      float frost=1.-smoothstep(.16,.68,y);
      c+=vec3(.05,.072,.075)*frost*(.64+.36*waves(wall));
      c+=.045*smoothstep(.3,1.85,y);
      vec2 glass=p.xz+R.xz*(max(0.,(room==0?8.9:2.8)-p.y)/max(.08,R.y));
      float reflection=dot(glass-origin.xz,across.xz);
      c+=.085*joint(reflection/2.4,.046)*smoothstep(.1,.38,R.y);
      c*=.75+.25*smoothstep(.08,.4,y);
    }
    if(k==14) c=vec3(.43,.46,.48)+.62*c;
  } else if(k==7) {
    c=vec3(.043,.049,.05)+.022*grain;
    spec=.028;
  } else if(k==8) c=vec3(.57,.29,.097);
  else if(k==9) { c=tint*3.2; light=vec3(1.); }
  else if(k==10) c=vec3(.98,.52,.032);
  else if(k==11) {
    // Quiet hatched infill on virtual closures, with no jamb or bright edge.
    c=vec3(.55,.54,.51)*(1.-.075*joint((x+s+y)/.175,.19));
    light=vec3(.31,.31,.3)*(.75+.25*smoothstep(0.,1.2,y));
    spec=0.;
  } else if(k==15) {
    // Brushed stair lip: no reflection bands crossing the riser in motion.
    c=vec3(.42,.45,.46)*(1.-.16*joint(p.y/.009,.23));
    spec=.018;
  } else if(k==16) {
    c=vec3(.25,.27,.27);
    spec=.18;
  } else c=vec3(.13,.15,.16);
  vec3 color=max(c,.002)*light+spec*(shine+.31*fres);
  gl_FragColor=vec4(color,1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
