"""Hanging cuts in the hanger's frame. Front is -X, hem height is local Z."""
from math import cos, sin, pi, floor
from mathutils import Vector
from hardware import pose

# hem, waist half-width, hem half-width, sleeve drop, textile
CUTS = [
    (.635, .211, .220, .640, '284663'),  # work coat
    (.730, .193, .204, .535, 'ddc59e'),
    (.405, .188, .228, .608, '374057'),
    (.785, .193, .208, .278, '78745f'),
    (.304, .156, .249, .398, '47655f'),
    (.647, .207, .218, .574, 'b69c7c'),
    (.720, .200, .186, .535, '475268'),
    (.548, .199, .220, .630, '756852'),
    (.808, .185, .199, .245, 'e1d7c3'),
    (.365, .161, .245, .515, '69464a'),
    (.674, .205, .217, .573, '3f5053'),
]


def tint(colour, light):
    return tuple(min(1, c*light/255) for c in bytes.fromhex(colour)) + (1,)


def grid(width, height):
    return [(a,a+1,a+1+width,a+width) for j in range(height-1)
            for a in range(j*width,(j+1)*width-1)]


def rim(n, rows):
    return [(j*n+i, j*n+(i+1)%n, (j+1)*n+(i+1)%n, (j+1)*n+i)
            for j in range(rows-1) for i in range(n)]


def garment(model, i, mobile):
    hem, waist, flare, drop, dye = CUTS[i]
    hero = i == 0
    exposed = i in (1, 2, 3, len(CUTS)-1)
    # Paired front and back panels, joined along the shoulder, sides and hem.
    # Sampling the actual front again keeps the pockets following the folds.
    n = (12 if mobile else 22) if hero else (4 if mobile else 8)
    rows = [0,.06,.14,.29,.47,.65,.84,.96,1]
    if hero and not mobile:
        rows = [0,.04,.09,.14,.23,.32,.42,.51,.60,.69,.79,.89,.96,.99,1]
    elif mobile and not hero:
        rows = [0,.14,.45,.8,1]
    verts, colours = [], []
    for t in rows:
        w = .216 + (waist-.216)*min(t/.42,1) + (flare-waist)*max(0,(t-.42)/.58)
        for side in (-1,1):
            for j in range(n+1):
                s = 2*j/n - 1
                y = s*w + .004*sin(7*t+i)*t
                neck = max(0,1-abs(s)*2.65)
                shoulder = 1.404-.075*abs(s)-(.085 if side < 0 else .035)*neck
                z = 1.383-(1.383-hem)*t + (shoulder-1.383)*max(0,1-t/.14)
                z += (.011*sin(s*5+1.6*i)+.006*cos(10*s+i))*t**4
                pleat = sin(s*12 + .9*sin(t*5+i)+i) + .45*sin(22*s-t*4+i)
                depth = (.039 if hero else .029) - .014*abs(s)**5
                fold = (.006 if hero else .005)*pleat*(.4+t) + .003*sin(25*t+s*4)
                # The extra layers at the lower pockets stiffen the coat front.
                depth += fold * (.45 if hero and side < 0 and .42 <= t <= .9 else 1)
                x = side*depth + .005*t*sin(i+t*6)
                verts.append(Vector((x,y,z)))
                wash = .99 + .058*pleat + .035*sin(t*18+i+s*3) - .11*abs(s)**6
                if t in (0,.96,.99):
                    wash += .14
                if t == 1:
                    wash -= .13
                if i == 6 and t in (.29,.47,.84):
                    wash *= 1.33
                if hero:
                    # Indigo wears off the raised folds, but stays dark under
                    # the turned collar and below the two rows of pockets.
                    wash += .12*pleat + .08*sin(8*s+25*t)
                    if side < 0 and t < .15:
                        wash -= .32*neck
                    if side < 0 and .16 < abs(s) < .88 and (.41<t<.49 or .87<t<.91):
                        wash *= .70
                    if t in (.96,.99) or abs(s) == 1:
                        wash += .28
                elif exposed and abs(s) == 1:
                    wash *= .62
                colours.append(tint(dye,wash))
    k = n+1
    faces = []
    for j in range(len(rows)-1):
        a = 2*k*j
        for start in (a,a+k):
            faces.extend((b,b+1,b+1+2*k,b+2*k) for b in range(start,start+n))
        faces.extend((b,b+k,b+3*k,b+2*k) for b in (a,a+n))
    for start in (0,len(verts)-2*k):
        faces.extend((b,b+1,b+k+1,b+k) for b in range(start,start+n))
    model.add([pose(i,p) for p in verts], faces, colours, smooth=True)

    # The sleeve head sinks into the shoulder. Elbow ridges turn diagonally
    # into a narrower turned cuff with a light worn upper edge.
    count = (10 if hero else 6) if mobile else (16 if hero else 9)
    levels = [0,.10,.27,.46,.58,.64,.71,.87,.90,.98,1]
    if hero and mobile:
        levels = [0,.15,.44,.53,.58,.64,.71,.89,1]
    elif not hero:
        levels = [0,.15,.49,.68,.89,1]
    for sign in (-1,1):
        pts, shades = [], []
        for t in levels:
            reach = .211 + (.047 if hero else .038)*sin(t*pi*.71) + .01*t
            radius = (.046 if hero else .040) + .011*sin(pi*t) - .007*t
            if t == 0:
                radius = .024
            for j in range(count):
                a = 2*pi*j/count
                crease = sin(3*a+1.2*i+t*6) + .55*cos(5*a-8*t)
                elbow = sin(39*t+2*cos(a)+i)*sin(t*pi)**2
                r = radius + .004*crease + .005*elbow
                if hero:
                    r += -.009 if t == .58 else .003 if t in (.53,.64) else 0
                y = sign*(reach+r*cos(a))
                x = r*sin(a)*(.89 if hero else .72) - (.025 if hero else .012)*t**2
                if hero:
                    x += .026*sin(pi*t)
                    y -= sign*.013*max(0,(t-.58)/.42)
                z = 1.335 - drop*t - .013*cos(a+sign*.35) + .006*elbow
                pts.append(pose(i,(x,y,z)))
                wash = 1+.072*crease+.086*elbow-.08*cos(a)
                if hero:
                    wash += .14*crease + .10*elbow + (.28 if t == .64 else -.24 if t == .58 else 0)
                elif exposed:
                    wash += .16*crease - .35*max(0,-cos(a))
                if t >= .89:
                    wash = 1.22 if t <= .90 else .87 if t == 1 else 1.05
                shades.append(tint(dye,wash))
        sides = rim(count,len(levels)) + [list(range(count)),list(range(len(pts)-count,len(pts)))]
        model.add(pts,sides,shades,smooth=True)

    # Small closed applied panels. The back is inset along the viewing axis.
    def panel(samples, width, shade, thickness=.004, smooth=False):
        height = len(samples)//width
        top = grid(width,height)
        bottom = [tuple(a+len(samples) for a in f) for f in top]
        border = [*range(width), *range(width*2-1,len(samples),width),
                  *range(len(samples)-2,len(samples)-width-1,-1),
                  *range(len(samples)-2*width,0,-width)]
        edges = [(a,b,b+len(samples),a+len(samples)) for a,b in zip(border,border[1:]+border[:1])]
        mesh = [pose(i,(x+dx,y,z)) for dx in (0,thickness) for x,y,z in samples]
        model.add(mesh,top+bottom+edges,shade if isinstance(shade,str) else shade*2,smooth=smooth)

    for sign in (-1,1):
        collar = [(-.012,.078,1.395),(-.040,.042,1.382),(-.050,.003,1.333),
                  (-.035,.099,1.348),(-.054,.065,1.325),(-.060,.012,1.311),
                  (-.052,.106,1.283),(-.060,.058,1.289),(-.061,.016,1.303)]
        panel([(x,sign*y,z) for x,y,z in collar],3,
              [tint(dye,v) for v in (1.28,1.1,.7,1.02,.93,.84,1.42,1.24,1.13)],.009,True)
    if not (hero or exposed):
        return

    def front(y,t,lift):
        row = next(r for r in range(len(rows)-1) if rows[r+1] >= t)
        v = (t-rows[row])/(rows[row+1]-rows[row])
        def line(r):
            a = 2*k*r
            u = n*(y-verts[a].y)/(verts[a+n].y-verts[a].y)
            b = a+floor(u)
            return verts[b].lerp(verts[b+1],u-floor(u))
        return line(row).lerp(line(row+1),v) - Vector((lift,0,0))

    if exposed:
        # A folded front, with a narrow shadow where the plackets overlap.
        opening = [.14,.45,.8,.96]
        panel([front(y,t,.007) for t in opening for y in (-.015,.008,.015)],3,
              [tint(dye,v) for _ in opening for v in (1.24,.92,.54)],.010)
        return

    # Lapped centre band, five aged brass snaps and four distinct sewn pockets.
    band = [t for t in rows if t >= .14]
    band = [.06]+band
    panel([front(y,t,.006) for t in band for y in (-.019,-.0175,-.0155,.015,.017,.018)],6,
          [tint(c,1+.06*sin(t*40)) for t in band for c in
           ('1b3046','587792','354e68','2c435e','607f99','23374d')],.010,True)
    for t in (.153,.327,.502,.678,.856):
        x,y,z = front(0,t,.005)
        count = 6 if mobile else 10
        button = [pose(i,(x-dx,y+r*cos(2*pi*j/count),z+r*sin(2*pi*j/count)))
                  for dx,r in ((0,.010),(.006,.010),(.008,.0075)) for j in range(count)]
        model.add(button,rim(count,3)+[list(range(count)),list(range(2*count,3*count))],
                  [tint('bb914d',v) for v in (.6,1.25,.9) for _ in range(count)],'chrome')

    for sign in (-1,1):
        for chest in (True,False):
            start,end = (.233,.412) if chest else (.545,.876)
            low,high = (.046,.177) if chest else (.022,.210)
            ps,cs = [],[]
            for t in (0,.038,.046,.055,.095,.54,.938,.964,.976,1):
                for u in (0,.031,.039,.050,.32,.61,.950,.961,.969,1):
                    y = low+(high-low)*u+(.013*(1-2*u) if t == 1 else 0)
                    v = start+t*(end-start)+.009*sin(u*pi)
                    ps.append(front(y*sign,v,.009+.004*sin(pi*u)+.004*(t<.09)))
                    stitch = t in (.046,.964) or u in (.039,.961)
                    edge = t in (0,1) or u in (0,1)
                    colour = '192f47' if edge else '6286a4' if stitch else '375673'
                    cs.append(tint(colour,.98+.11*sin(11*u+4*t)+.08*cos(18*t)))
            panel(ps,10,cs,.014,True)

    # Mended lower pocket. A slight skew, faded selvedge and individual
    # running stitches distinguish the orange cloth from a printed badge.
    def patch(u,v,lift):
        return front(-.029-.174*u-.003*v,.582+.268*v+.008*u+.003*sin(pi*u),lift)
    ps,cs = [],[]
    for v in (0,.04,.26,.53,.78,.96,1):
        for u in (0,.04,.25,.49,.76,.96,1):
            ps.append(patch(u,v,.021))
            worn = .79 if u in (0,1) or v in (0,1) else 1+.055*sin(11*u+v*6)
            cs.append(tint('ee792e',worn))
    panel(ps,7,cs,.011,True)
    for edge in range(4):
        steps = (8 if mobile else 12) + edge%2*2
        for j in range(steps):
            u = .046+.91*(j+.5)/steps
            v = (.049 if edge < 2 else .951)+.004*sin(7*j+edge)
            stitch = []
            for dv in (-.007,.007):
                for du in (-.27/steps,.27/steps):
                    a,b = u+du,v+dv
                    stitch.append(patch(a,b,.025) if edge%2 == 0 else patch(b,a,.025))
            panel(stitch,2,'ffe2a0',.007)
    return max(p.z for p in verts[:2*k]) - min(p.z for p in verts[-2*k:])
