"""Sculta solids for gteki_city_bicycle. Metres, Z up; front toward -Y.

Frame colour is carried by the 'frame' material, not vertex colours, so a
copy can be recoloured without another file. Everything else is vertex
coloured under the single 'parts' material.
"""
from math import cos, sin, pi, acos, atan2, hypot
import subprocess

YA_F, YA_R, ZA = -0.55, 0.55, 0.33   # axles: wheelbase 1.10 m, wheel r 0.33
GRIP_X = 0.272

PAL = dict(
    tyre='1d1f21', rim='a4abb0', hub='6d7479', flange='969da2', axle='5c6367',
    spoke='a9b0b4', frame='ffffff', bar='868d92', grip='222426', lever='7b8287',
    bracket='4a4e52', basket='979ea3', saddle='2b2d30', rail='72797e',
    carrier='91989d', rackwire='878e93', stand='82898e', foot='26282a',
    pedal='2f3235', crank='91989d', lamp='8b9297', lens='f4f0dc',
    bell='a8afb3', bellbase='7b8287', reflector='c4221c', fender='ffffff',
    chain='ffffff', boss='ffffff',
)

SPEC = {}   # part name -> (colour, material, smooth)


def n(v):
    s = f'{v:.5f}'.rstrip('0').rstrip('.')
    return s if s not in ('', '-0') else '0'


def pts_lit(pts):
    return '[' + ','.join('(' + ','.join(n(c) for c in p) + ')' for p in pts) + ']'


def quad(p0, p1, p2, steps=8):
    out = []
    for i in range(steps):
        t = i / (steps - 1)
        out.append(tuple((1-t)**2*a + 2*(1-t)*t*b + t*t*c
                         for a, b, c in zip(p0, p1, p2)))
    return out


def capsule(a, ra, b, rb, na, nb):
    """Closed 2D outline around two circles of radii ra, rb."""
    dy, dz = b[0]-a[0], b[1]-a[1]
    length = hypot(dy, dz)
    phi = atan2(dz, dy)
    th = acos((ra - rb) / length)
    out = []
    for i in range(na):
        ang = phi + th + (2*pi - 2*th) * i / (na - 1)
        out.append((a[0] + ra*cos(ang), a[1] + ra*sin(ang)))
    for i in range(nb):
        ang = phi - th - (2*pi - 2*th) * i / (nb - 1)
        out.append((b[0] + rb*cos(ang), b[1] + rb*sin(ang)))
    return out


def bar_point(x):
    t = abs(x) / GRIP_X
    return (x, -0.46 + 0.235*t*t, 1.015 + 0.022*t*t)


def handlebar_path(mobile=False):
    if mobile:
        xs = [-GRIP_X, -0.130, 0.130, GRIP_X]
    else:
        xs = [-GRIP_X, -0.258, -0.220, -0.162, -0.085, 0.0,
              0.085, 0.162, 0.220, 0.258, GRIP_X]
    return [bar_point(x) for x in xs]


def saddle_sections(mobile=False):
    if mobile:
        secs = [(0.000, .022, .016, .020), (0.090, .050, .028, .034),
                (0.210, .104, .033, .034)]
        sides = 6
    else:
        secs = [(0.000, .022, .016, .020), (0.035, .030, .022, .028),
                (0.090, .048, .028, .034), (0.150, .078, .034, .038),
                (0.210, .100, .034, .036), (0.270, .108, .030, .032)]
        sides = 10
    rows = []
    for t, w, top, bot in secs:
        loop = []
        for k in range(sides):
            a = 2*pi*k/sides
            ca, sa = cos(a), sin(a)
            x = w * (1 if ca >= 0 else -1) * abs(ca)**0.75
            zr = top*sa if sa >= 0 else bot*sa  # bottom uses -bot*|sa|
            loop.append((x, -zr))
        rows.append((t, loop))
    return rows


def script_lines(mobile=False):
    lines, meta = [], []

    def part(name, expr, colour, material='parts', smooth='curved'):
        lines.append(f'{name} = {expr}')
        meta.append((name, PAL[colour] if colour in PAL else colour, material, smooth))

    def tube(name, path, r, segs, colour, material='parts', smooth='curved'):
        part(name, f'tube({pts_lit(path)},r={n(r)},segs={segs})', colour, material, smooth)

    # ---- wheels ----
    tyre_segs, rim_segs = (14, 12) if mobile else (48, 36)
    tyre_rings, hub_segs = (4, 6) if mobile else (6, 10)
    for tag, ya in (('f', YA_F), ('r', YA_R)):
        part(f'tyre_{tag}',
             f'torus(.306,.024,segs={tyre_segs},rings={tyre_rings}) | rot(0,90,0) | move(0,{n(ya)},.33)',
             'tyre')
        part(f'rim_{tag}',
             'revolve([(.262,-.011),(.287,-.011),(.287,.011),(.262,.011),(.262,-.011)],'
             f'segs={rim_segs}) | rot(0,90,0) | move(0,{n(ya)},.33)', 'rim')
        part(f'hub_{tag}', f'cyl(.020,.100,segs={hub_segs}) | rot(0,90,0) | move(0,{n(ya)},.33)', 'hub')
        if not mobile:
            part(f'flange_l_{tag}', f'cyl(.034,.006,segs=10) | rot(0,90,0) | move(-.034,{n(ya)},.33)', 'flange')
            part(f'flange_r_{tag}', f'cyl(.034,.006,segs=10) | rot(0,90,0) | move(.034,{n(ya)},.33)', 'flange')
            part(f'axle_{tag}', f'cyl(.005,.128,segs=8) | rot(0,90,0) | move(0,{n(ya)},.33)', 'axle')

    # ---- frame ----
    tube_segs = 6 if mobile else 8
    steps = 3 if mobile else 8
    tube('head_tube', [(0, -.515, .665), (0, -.431, .874)], .019, tube_segs, 'frame', 'frame')
    tube('frame_top', quad((0, -.460, .795), (0, -.28, .40), (0, .168, .395), steps),
         .017, tube_segs, 'frame', 'frame')
    tube('frame_low', quad((0, -.500, .715), (0, -.32, .32), (0, .155, .290), steps),
         .017, tube_segs, 'frame', 'frame')
    tube('seat_tube', [(0, .155, .285), (0, .218, .80)], .016, tube_segs, 'frame', 'frame')
    tube('seat_post', [(0, .214, .79), (0, .226, .885)], .011, tube_segs, 'rail')
    for side, s in (('l', -1), ('r', 1)):
        tube(f'seat_stay_{side}', [(s*.020, .205, .71), (s*.056, YA_R, .33)], .008, 6, 'rail')
        if not mobile:
            tube(f'chain_stay_{side}', [(s*.026, .16, .285), (s*.058, YA_R, .33)], .009, 6, 'rail')
        if mobile:
            blade = [(s*.042, -.515, .66), (s*.052, YA_F, .33)]
        else:
            blade = [(s*.042, -.515, .66), (s*.047, -.535, .555),
                     (s*.051, -.548, .44), (s*.052, YA_F, .33)]
        tube(f'fork_blade_{side}', blade, .011, 6, 'frame', 'frame')
    if mobile:
        tube('steer_stem', [(0, -.441, .855), (0, -.387, .995), (0, -.46, 1.015)],
             .013, 6, 'rail')
    else:
        part('fork_crown', 'cyl(.017,.105,segs=8) | rot(0,90,0) | move(0,-.515,.665)', 'frame', 'frame')
        tube('steerer', [(0, -.441, .855), (0, -.387, .995)], .014, 8, 'rail')
        tube('stem_arm', [(0, -.387, .995), (0, -.46, 1.015)], .011, 8, 'rail')
        part('stem_clamp', 'cyl(.016,.046,segs=8) | rot(0,90,0) | move(0,-.46,1.015)', 'hub')

    # ---- handlebar, grips ----
    bar_segs = 6 if mobile else 8
    tube('handlebar', handlebar_path(mobile), .011, bar_segs, 'bar')
    for side, s in (('l', -1), ('r', 1)):
        inner = bar_point(s * GRIP_X * .60)
        outer = bar_point(s * GRIP_X)
        tube(f'grip_{side}', [inner, outer], .017, bar_segs, 'grip')

    # ---- saddle ----
    rows = saddle_sections(mobile)
    loft = '[' + ','.join(f'({n(t)},[{",".join(f"({n(x)},{n(y)})" for x, y in loop)}])'
                          for t, loop in rows) + ']'
    part('saddle', f'loft({loft}) | rot(-90,0,0) | move(0,0.10,0.90)', 'saddle')

    # ---- chain cover and cranks ----
    na, nb = (4, 3) if mobile else (10, 7)
    cover = capsule((.155, .285), .112, (YA_R, .33), .060, na, nb)
    part('chain_cover', f'extrude2d({pts_lit(cover)},.030,.054,plane="yz")', 'chain', 'frame', 'flat')
    if not mobile:
        part('chain_boss', 'cyl(.050,.014,segs=12) | rot(0,90,0) | move(.060,.155,.285)', 'boss', 'frame')
    na, nb = (3, 3) if mobile else (8, 5)
    crank_r = capsule((.155, .285), .022, (.020, .190), .013, na, nb)
    crank_l = capsule((.155, .285), .022, (.290, .380), .013, na, nb)
    part('crank_r', f'extrude2d({pts_lit(crank_r)},.058,.072,plane="yz")', 'crank', 'parts', 'flat')
    part('crank_l', f'extrude2d({pts_lit(crank_l)},-.072,-.058,plane="yz")', 'crank', 'parts', 'flat')
    part('pedal_r', 'box(.095,.070,.018) | move(.108,.020,.190)', 'pedal', 'parts', 'flat')
    part('pedal_l', 'box(.095,.070,.018) | move(-.108,.290,.380)', 'pedal', 'parts', 'flat')
    if not mobile:
        part('pedal_axle_r', 'cyl(.005,.055,segs=6) | rot(0,90,0) | move(.092,.020,.190)', 'axle')
        part('pedal_axle_l', 'cyl(.005,.055,segs=6) | rot(0,90,0) | move(-.092,.290,.380)', 'axle')

    # ---- lamp, bell, reflector ----
    segs = 6 if mobile else 10
    part('lamp', f'cone(.024,.036,.062,segs={segs}) | rot(90,0,0) | move(0,-.888,.732)', 'lamp')
    part('lamp_lens', f'cyl(.031,.006,segs={segs}) | rot(90,0,0) | move(0,-.922,.732)', 'lens')
    if not mobile:
        part('lamp_arm', 'box(.014,.060,.014) | move(0,-.880,.738)', 'lamp')
    if mobile:
        part('bell', 'sphere(.024,segs=6,rings=3) | scale(1,1,.55) | move(-.135,-.405,1.030)', 'bell')
    else:
        part('bell', 'sphere(.024,segs=10,rings=4) | scale(1,1,.55) | move(-.135,-.405,1.030)', 'bell')
        part('bell_base', 'cyl(.014,.024,segs=8) | rot(0,90,0) | move(-.135,-.410,1.020)', 'bellbase')
    part('reflector', 'box(.048,.014,.036) | rot(25,0,0) | move(0,.884,.486)', 'reflector', 'parts', 'flat')

    # ---- rear carrier tubes ----
    for side, s in (('l', -1), ('r', 1)) if not mobile else ():
        tube(f'carrier_rail_{side}', [(s*.070, .40, .725), (s*.070, .80, .725)], .006, 6, 'carrier')
        if True:
            tube(f'carrier_stay_f_{side}', [(s*.068, .44, .720), (s*.056, YA_R, .335)], .005, 6, 'carrier')
            tube(f'carrier_stay_r_{side}', [(s*.068, .76, .720), (s*.056, YA_R, .335)], .005, 6, 'carrier')
    if not mobile:
        tube('carrier_front', [(-.070, .40, .725), (.070, .40, .725)], .006, 6, 'carrier')
        tube('carrier_rear', [(-.070, .80, .725), (.070, .80, .725)], .006, 6, 'carrier')

    # ---- two-legged stand ----
    if not mobile:
        tube('stand_pivot', [(-.038, .47, .285), (.038, .47, .285)], .010, 6, 'hub')
    for side, s in (('l', -1), ('r', 1)):
        if mobile:
            leg = [(s*.030, .472, .282), (s*.155, .398, .012)]
        else:
            leg = [(s*.030, .472, .282), (s*.085, .452, .18),
                   (s*.135, .415, .06), (s*.155, .398, .012)]
        tube(f'stand_leg_{side}', leg, .008 if not mobile else .010, 6, 'stand')
        if mobile:
            part(f'stand_foot_{side}', f'box(.026,.026,.010) | move({n(s*.155)},.398,.005)', 'foot', 'parts', 'flat')
        else:
            part(f'stand_foot_{side}', f'cyl(.014,.010,segs=8,z0=0) | move({n(s*.155)},.398,0)', 'foot')
    return lines, meta


def solids(out, mobile=False):
    lines, meta = script_lines(mobile)
    stem = 'solids_mobile' if mobile else 'solids'
    obj = out / (stem + '.obj')
    result = subprocess.run(['sculta', 'eval', '--strict', '--scene', '--out', str(obj), '-'],
                            input='\n'.join(lines), text=True, capture_output=True)
    if result.returncode:
        raise RuntimeError(result.stderr + result.stdout)
    (out / (stem + '.txt')).write_text(result.stdout)
    parts, total = {}, 0
    for line in obj.read_text().splitlines():
        row = line.split()
        if row[0] == 'o':
            offset = total + 1
            verts, faces = parts[row[1]] = ([], [])
        elif row[0] == 'v':
            verts.append(tuple(map(float, row[1:])))
            total += 1
        elif row[0] == 'f':
            faces.append([int(a.split('/')[0]) - offset for a in row[1:]])
    assert result.stdout.count('WT=ok NM=0 B=0') == len(parts) == len(meta), result.stdout
    return parts, dict((p, (c, m, s)) for p, c, m, s in meta)
