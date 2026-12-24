// Ikebukuro Exit 35 pavement (2026-12-21 JST): warm grey granite on the existing road fragments between the canopy
// and Sunshine 60-dori. Illustrative finish, not a surveyed pavement. Look only: no geometry, kerb, marking or collider.

/**
 * Statement block for asphalt() in astraIkebukuroStreet.ts, after `c` and before the clip discard. It rewrites `c` and
 * reads that shader's `world`, `V`, `fres`, `dist`, `hash`, `noise` and `duskLight`; its own names stay in its braces.
 *
 * Plan frame from the stair top (154, -18.5): `o` outbound (.792, .611), `l` lateral (.611, -.792), in metres. One frame
 * lays every block, so the derivatives have no break where the walk bends. Finish the full pavement up to the shop walls and tree
 * strip on the right. Fade at the far end of the block, before the junction. This does not widen the walkable strip.
 * Every derivative is taken before the branch. Joints are box filtered and settle on their mean cover with distance.
 */
export const exit35PavingGLSL = /* glsl */ `
        {
          float dx = world.x-154., dz = world.z+18.5;
          float o = dx*.792+dz*.611;
          float l = dx*.611-dz*.792;
          float edge = min(min(l+5.2,11.6-l),o+4.);
          float run = 1.-smoothstep(53.,76.,o);
          // Pixel footprints, in metres.
          vec2 q = vec2(o,l);
          vec2 w = max(fwidth(q),vec2(.0004));
          float we = clamp(fwidth(edge),.0004,.5);
          float cover = clamp(edge/we+.5,0.,1.)*run;
          if (cover > .001) {
            float wide = max(w.x,w.y);
            // A warm and cool square check, inset with narrower edging stones.
            vec2 size = vec2(.40);
            float row = floor(l/size.y);
            vec2 g = q/size;
            vec2 d = abs(fract(g+.5)-.5)*size;
            vec2 joint = clamp((.0045+.5*w-d)/w,vec2(0.),min(vec2(1.),.009/w));
            joint = mix(joint,.009/size,smoothstep(.3*size,.7*size,w));
            float seam = 1.-(1.-joint.x)*(1.-joint.y);
            float tone = mix(hash(vec2(floor(g.x),row)),.5,smoothstep(.10,.40,wide));
            float speck = mix(noise(q*46.),.5,smoothstep(.006,.022,wide));
            float damp = mix(smoothstep(.40,.80,noise(q*vec2(.35,.90))),.35,smoothstep(.4,1.2,wide));
            // Darker border course set in from the edge, and one 24 mm drain slot clear of the canopy mouth.
            float border = clamp((.12+.5*we-abs(edge-.24))/we,0.,min(1.,.24/we));
            float slot = clamp((.012+.5*w.y-abs(l+3.4))/w.y,0.,min(1.,.024/w.y))*smoothstep(3.9,4.1,o);
            // Contact beside the two canopy walls, which end at the mouth (o = 3.4).
            float wall = length(vec2(abs(abs(l+1.225)-2.925),max(o-3.4,0.)));
            float contact = 1.-.38*(1.-smoothstep(0.,.45,wall));
            // Albedo leans cool against duskLight's warm tint, as the asphalt does; it lands on a warm grey.
            float check = mix(mod(floor(g.x)+row,2.),.5,smoothstep(.14,.45,wide));
            vec3 stone = mix(mix(vec3(.36,.392,.408),vec3(.297,.293,.296),check),vec3(.16,.17,.18),border);
            // Tree shadows break up the wash of light across the street. Match the 11 m tree spacing.
            vec2 canopy = vec2(mod(o-6.5,11.)-5.5,l+2.3);
            float shade = (1.-smoothstep(2.1,5.8,length(canopy)+noise(q*1.8)))*smoothstep(6.,10.,o);
            contact *= .49+.51*smoothstep(.0,.65,length(vec2(canopy.x,l+4.32)*vec2(.5,1.))-.68);
            contact *= (1.-shade*(.28+.32*noise(q*4.)))*(.68+.32*smoothstep(0.,2.5,11.-l));
            stone *= (.78+.14*tone+.16*speck)*(1.-.12*damp)*(1.-.42*seam)*(1.-.70*slot)*contact;
            vec3 lit = duskLight(stone,vec3(0.,1.,0.));
            // Low sun mirrored in the damp stone (duskLight's L, normalized).
            float glint = pow(max(dot(vec3(-V.x,abs(V.y),-V.z),vec3(.5638,.2030,-.8006)),0.),36.);
            vec3 sheen = vec3(.80,.79,.78)*.05*fres+vec3(1.,.74,.50)*(.05*fres+.14*glint)*damp;
            lit += sheen*(1.-seam)*(1.-slot)*contact*(1.-smoothstep(40.,160.,dist));
            c = mix(c,lit,cover);
          }
        }`;
