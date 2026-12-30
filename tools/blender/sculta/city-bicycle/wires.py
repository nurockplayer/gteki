"""Low-poly wires, spokes, basket and mudguards for gteki_city_bicycle.

Sculta clamps tubes to 6 sides, which is too heavy for thin wires and
spokes; these closed 3- or 4-sided prisms are generated directly.
Metres, Z up, front toward -Y.
"""
from math import cos, sin, pi, radians, sqrt

from hardware import PAL, YA_F, YA_R, ZA, GRIP_X, bar_point

Z = (0.0, 0.0, 1.0)


def sub(a, b): return (a[0]-b[0], a[1]-b[1], a[2]-b[2])
def add(a, b): return (a[0]+b[0], a[1]+b[1], a[2]+b[2])
def mul(a, k): return (a[0]*k, a[1]*k, a[2]*k)
def cross(a, b): return (a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0])
def dot(a, b): return a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
def unit(a):
    l = sqrt(dot(a, a))
    return (a[0]/l, a[1]/l, a[2]/l) if l > 1e-12 else (1.0, 0.0, 0.0)


def ring(center, axis, r, sides, ref=Z, phase=0.0):
    t = unit(axis)
    n1 = cross(t, ref)
    if dot(n1, n1) < 1e-8:
        n1 = cross(t, (1.0, 0.0, 0.0))
    n1 = unit(n1)
    n2 = unit(cross(t, n1))
    out = []
    for k in range(sides):
        a = phase + 2*pi*k/sides
        out.append(add(center, add(mul(n1, r*cos(a)), mul(n2, r*sin(a)))))
    return out


def rod(p0, p1, r, sides=3):
    """Closed prism from p0 to p1. Returns (verts, faces)."""
    ax = sub(p1, p0)
    a = ring(p0, ax, r, sides)
    b = ring(p1, ax, r, sides)
    n = sides
    verts = a + b
    faces = []
    for k in range(n):
        k2 = (k+1) % n
        faces.append([k, k2, n+k2, n+k])
    faces.append(list(range(n))[::-1])
    faces.append(list(range(n, 2*n)))
    return verts, faces


def loop_tube(pts, r, sides=3, closed=True, ref=Z):
    """Tube around a closed loop of points (horizontal rings)."""
    m = len(pts)
    verts, faces = [], []
    for i in range(m):
        prev = pts[i-1] if (closed or i > 0) else pts[i]
        nxt = pts[(i+1) % m] if (closed or i < m-1) else pts[i]
        t = unit(sub(nxt, prev))
        ringi = ring(pts[i], t, r, sides, ref)
        verts.extend(ringi)
    lim = m if closed else m-1
    for i in range(lim):
        j = (i+1) % m
        for k in range(sides):
            k2 = (k+1) % sides
            faces.append([i*sides+k, i*sides+k2, j*sides+k2, j*sides+k])
    if not closed:
        faces.append(list(range(sides))[::-1])
        faces.append([(m-1)*sides+k for k in range(sides)])
    return verts, faces


def sweep(profile, centers, radii, closed_profile=True):
    """Sweep a closed (w, t) profile along arc centers.

    radii gives the outward unit vector in YZ at each center; the profile
    width w runs along X, thickness t along that radial vector.
    """
    m = len(centers)
    n = len(profile)
    verts = []
    for c, rad in zip(centers, radii):
        for w, t in profile:
            verts.append((c[0] + w, c[1] + rad[1]*t, c[2] + rad[2]*t))
    faces = []
    for i in range(m-1):
        for k in range(n):
            k2 = (k+1) % n
            faces.append([i*n+k, i*n+k2, (i+1)*n+k2, (i+1)*n+k])
    faces.append(list(range(n))[::-1])
    faces.append([(m-1)*n+k for k in range(n)])
    return verts, faces


def rrect(hx, hy, r):
    """16-point rounded rectangle loop in the XY plane, CCW from +X."""
    out = [(hx, 0.0)]
    corner = [(hx-r, hy-r, 0), (-(hx-r), hy-r, 90),
              (-(hx-r), -(hy-r), 180), (hx-r, -(hy-r), 270)]
    mids = [(0.0, hy), (-hx, 0.0), (0.0, -hy)]
    for i, (cx, cy, a0) in enumerate(corner):
        for da in (0, 45, 90):
            a = radians(a0 + da)
            out.append((cx + r*cos(a), cy + r*sin(a)))
        if i < 3:
            out.append(mids[i])
    return out


def octagon(hx, hy):
    """8-point rounded rectangle loop in the XY plane, CCW from +X."""
    k = 0.58
    return [(hx, -hy*k), (hx, hy*k), (hx*k, hy), (-hx*k, hy),
            (-hx, hy*k), (-hx, -hy*k), (-hx*k, -hy), (hx*k, -hy)]


# ---- mudguards ----

FENDER_PROFILE = [(-.030, .000), (-.020, .006), (0.0, .009), (.020, .006),
                  (.030, .000), (.022, -.004), (0.0, -.005), (-.022, -.004)]
FENDER_PROFILE_MOBILE = [(-.030, .000), (0.0, .009), (.030, .000)]


def mudguard(ya, a0, a1, segs, radius=0.350, profile=FENDER_PROFILE):
    centers, radii = [], []
    for i in range(segs+1):
        a = radians(a0 + (a1-a0)*i/segs)
        rad = (0.0, -cos(a), sin(a))
        centers.append((0.0, ya + radius*rad[1], ZA + radius*rad[2]))
        radii.append(rad)
    return sweep(profile, centers, radii)


def fender_stays(mobile=False):
    """Wires from each axle to the mudguard edge."""
    out = []
    for ya, a0, a1 in ((YA_F, -35, 95), (YA_R, 52, 188)):
        for side in (-1, 1):
            for a in ((a1,) if mobile else (a0, a1)):
                ar = radians(a)
                p1 = (side*0.030, ya - 0.350*cos(ar), ZA + 0.350*sin(ar))
                p0 = (side*0.060, ya, ZA + 0.005)
                out.append(rod(p0, p1, .0040 if mobile else .0025, 3))
    return out


# ---- wheels ----

def spokes(ya, n=28, r_hub=0.031, r_rim=0.270, r_spoke=0.0016):
    out = []
    for i in range(n):
        a = 2*pi*i/n
        side = 1 if i % 2 == 0 else -1
        ah = a + 0.33*side
        p0 = (side*0.034, ya + r_hub*cos(ah), ZA + r_hub*sin(ah))
        p1 = (side*0.006, ya + r_rim*cos(a), ZA + r_rim*sin(a))
        out.append(rod(p0, p1, r_spoke, 3))
    return out


# ---- front basket ----

BASKET_CY = -0.775
TOP = (0.175, 0.160, 0.028, 0.965)
BOT = (0.143, 0.130, 0.024, 0.715)


def basket(mobile=False):
    out = []
    if mobile:
        top2 = [(x, y) for x, y in octagon(TOP[0], TOP[1])]
        bot2 = [(x, y) for x, y in octagon(BOT[0], BOT[1])]
    else:
        top2 = [(x, y) for x, y in rrect(TOP[0], TOP[1], TOP[2])]
        bot2 = [(x, y) for x, y in rrect(BOT[0], BOT[1], BOT[2])]
    top = [(x, BASKET_CY + y, TOP[3]) for x, y in top2]
    bot = [(x, BASKET_CY + y, BOT[3]) for x, y in bot2]
    # vertical wires
    for t, b in zip(top, bot):
        out.append(rod(b, t, .0036 if mobile else .0022, 3))
    # top rim
    out.append(loop_tube(top, .0055, 3) if mobile else loop_tube(top, .0045, 4))
    # horizontal rings
    if not mobile:
        for z in (0.715, 0.800, 0.885):
            s = (z - BOT[3]) / (TOP[3] - BOT[3])
            pts = []
            for (bx, by), (tx, ty) in zip(bot2, top2):
                pts.append((bx + (tx-bx)*s, BASKET_CY + by + (ty-by)*s, z))
            out.append(loop_tube(pts, .0022, 3))
    # bottom grid
    zb = BOT[3] - 0.002
    if mobile:
        out.append(rod((-BOT[0]+0.004, BASKET_CY, zb), (BOT[0]-0.004, BASKET_CY, zb), .0036, 3))
        out.append(rod((0.0, BASKET_CY-BOT[1]+0.004, zb), (0.0, BASKET_CY+BOT[1]-0.004, zb), .0036, 3))
    else:
        for i in range(1, 4):
            y = BASKET_CY - BOT[1] + 2*BOT[1]*i/4
            out.append(rod((-BOT[0]+0.004, y, zb), (BOT[0]-0.004, y, zb), .0022, 3))
        for fx in (-0.06, 0.02, 0.09):
            out.append(rod((fx, BASKET_CY-BOT[1]+0.004, zb), (fx, BASKET_CY+BOT[1]-0.004, zb), .0022, 3))
    # brackets: bottom rear corners to fork crown, top rear to stem clamp
    br = .0042 if mobile else .0032
    for side in (-1, 1):
        p = (side*0.130, BASKET_CY + BOT[1] - 0.02, BOT[3] + 0.015)
        out.append(rod(p, (side*0.075, -0.640, 0.690), br, 3))
        if not mobile:
            out.append(rod((side*0.075, -0.640, 0.690), (side*0.040, -0.520, 0.678), br, 3))
        q = (side*0.160, BASKET_CY + TOP[1] - 0.025, TOP[3] - 0.005)
        out.append(rod(q, (side*0.018, -0.464, 1.012), br, 3))
    return out


# ---- brake levers and cables ----

def brake_levers(mobile=False):
    out = []
    for side in (-1, 1):
        # bracket block at the bar, then blade sweeping forward and down
        p0 = bar_point(side*0.160)
        if mobile:
            out.append(rod(p0, (side*0.205, -0.545, p0[2] - 0.060), .0055, 3))
            out.append(rod((side*0.150, -0.470, p0[2] - 0.01),
                           (side*0.040, -0.525, 0.715), .0028, 3))
            continue
        p1 = (side*0.190, -0.500, p0[2] - 0.015)
        p2 = (side*0.205, -0.545, p0[2] - 0.060)
        out.append(rod(p0, p1, .0045, 4))
        out.append(rod(p1, p2, .0045, 4))
        # cable from lever down to the front caliper
        out.append(rod((side*0.150, -0.470, p0[2] - 0.01),
                       (side*0.040, -0.525, 0.715), .0020, 3))
        # caliper arm at the fork crown, straddling the fender edge to the rim
        out.append(rod((side*0.020, -0.512, 0.690), (side*0.044, -0.532, 0.662), .0036, 3))
        out.append(rod((side*0.044, -0.532, 0.662), (side*0.045, -0.550, 0.618), .0036, 3))
        out.append(rod((side*0.045, -0.550, 0.618), (side*0.016, -0.550, 0.618), .0040, 3))
    if not mobile:
        out.append(rod((-0.026, -0.516, 0.690), (0.026, -0.516, 0.690), .0036, 3))
    return out


# ---- rear carrier platform wires ----

def carrier_wires(mobile=False):
    out = []
    z = 0.733
    if mobile:
        for side in (-1, 1):
            out.append(rod((side*0.070, 0.40, 0.725), (side*0.070, 0.80, 0.725), .0055, 3))
            out.append(rod((side*0.068, 0.76, 0.720), (side*0.056, YA_R, 0.335), .0045, 3))
        for y in (0.50, 0.70):
            out.append(rod((-0.070, y, 0.725), (0.070, y, 0.725), .0040, 3))
        return out
    for side in (-1, 1):
        out.append(rod((side*0.050, 0.40, z), (side*0.050, 0.80, z), .0030, 3))
    for i in range(1, 6):
        y = 0.40 + 0.40*i/6
        out.append(rod((-0.070, y, z), (0.070, y, z), .0026, 3))
    return out


def wire_parts(mobile=False):
    """Returns list of (colour_hex, material, smooth, verts, faces)."""
    items = []

    def put(name_colour, material, smooth, geo):
        v, f = geo
        items.append((PAL[name_colour], material, smooth, v, f))

    if mobile:
        for ya in (YA_F, YA_R):
            for g in spokes(ya, n=6, r_spoke=0.0038):
                put('spoke', 'parts', 'wire', g)
        for ya, a0, a1, segs in ((YA_F, -35, 95, 4), (YA_R, 52, 188, 5)):
            put('fender', 'frame', 'curved', mudguard(ya, a0, a1, segs, profile=FENDER_PROFILE_MOBILE))
        for g in fender_stays(mobile=True):
            put('spoke', 'parts', 'wire', g)
        for g in basket(mobile=True):
            put('basket', 'parts', 'wire', g)
        for g in brake_levers(mobile=True):
            put('lever', 'parts', 'wire', g)
        for g in carrier_wires(mobile=True):
            put('rackwire', 'parts', 'wire', g)
        return items

    for ya in (YA_F, YA_R):
        for g in spokes(ya):
            put('spoke', 'parts', 'wire', g)
    for ya, a0, a1, segs in ((YA_F, -35, 95, 10), (YA_R, 52, 188, 11)):
        put('fender', 'frame', 'curved', mudguard(ya, a0, a1, segs))
    for g in fender_stays():
        put('spoke', 'parts', 'wire', g)
    for g in basket():
        put('basket', 'parts', 'wire', g)
    for g in brake_levers():
        put('lever', 'parts', 'wire', g)
    for g in carrier_wires():
        put('rackwire', 'parts', 'wire', g)
    return items
