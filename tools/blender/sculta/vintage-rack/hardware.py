"""Sculta solids in metres, Z up. Assemble copies in Blender."""
from math import cos, sin, radians, hypot
import subprocess

# First garment hangs outside the left support. Keep the wire normal to the
# tube and swivel the wooden shoulder about its ferrule.
PLACES = [(-.676, 7), (-.475, 10), (-.355, 6), (-.232, 4), (-.113, 7),
          (.010, 9), (.133, 5), (.252, 3), (.365, 8), (.486, 7), (.606, 4)]


def pose(i, p):
    x, angle = PLACES[i]
    c, s = cos(radians(angle)), sin(radians(angle))
    u, v, z = p
    return x + c*u - s*v, s*u + c*v, z


def steel(out, mobile):
    n = 8 if mobile else 16
    # One continuous bar with end stops, swaged pillars, cross brace and
    # rolling T-feet. The fork cheeks straddle a rubber tyre and share an axle.
    script = [f'rail = cyl(.016,1.52,segs={n}) | rot(0,90,0) | move(0,0,1.48)',
              f'brace = cyl(.013,1.27,segs={n}) | rot(0,90,0) | move(.055,0,.146)']
    for j, x in enumerate((-.58, .69)):
        def part(name, r, length, y, z, rotation='0,0,0', cx=x):
            script.append(f'{name}{j} = cyl({r},{length},segs={n}) | rot({rotation}) | move({cx},{y},{z})')
        # A rolled rim surrounds a flat face set 2 mm inside the tube end.
        end = [(0,0),(.016,0),(.016,.0085),(.0145,.010),
               (.013,.010),(.012,.008),(0,.008)]
        side = (-1,1)[j]
        script.append(f'stop{j} = revolve({end},segs={n}) | rot(0,{side*90},0) | move({side*.76},0,1.48)')
        part('post', .016, 1.37, 0, .795)
        part('lower', .019, .53, 0, .373)
        part('clamp', .023, .035, 0, .642)
        part('socket', .024, .059, 0, .128)
        part('tee', .021, .044, 0, 1.48, '0,90,0')
        part('foot', .019, .604, 0, .108, '90,0,0')
        for k, sign in enumerate((-1, 1)):
            y = .264 * sign
            part(f'plug{k}', .020, .012, .304*sign, .108, '90,0,0')
            part(f'swivel{k}', .018, .03, y, .083)
            part(f'tyre{k}', .036, .024, y, .036, '0,90,0')
            part(f'axle{k}', .012, .044, y, .036, '0,90,0')
            for side in (-1, 1):
                part(f'hub{k}{side+1}', .024, .002, y, .036, '0,90,0', x+side*.012)
                script.append(f'fork{k}{side+1}{j} = box(.005,.023,.047) | move({x+side*.016},{y},.054)')
    shoulder = [(0,1.405), (.033,1.402), (.09,1.382), (.195,1.341),
                (.217,1.329), (.221,1.316), (.213,1.309), (.085,1.35), (0,1.362)]
    profile = shoulder + [(-y,z) for y,z in shoulder[-2:0:-1]]
    script.append(f'wood = extrude2d({profile},-.010,.010,plane="yz")')
    step = 30 if mobile else 15
    arc = [(0, .026*cos(radians(a)), 1.4725+.026*sin(radians(a)))
           for a in range(-30, 211, step)]
    arc += [(0,-.009,1.448), (0,-.002,1.44), (0,0,1.431), (0,0,1.396)]
    script.append(f'hook = tube({arc},r=.0025,segs={4 if mobile else 8})')
    name = 'frame-mobile' if mobile else 'frame-full'
    obj = out / (name + '.obj')
    result = subprocess.run(['sculta','eval','--strict','--scene','--out',str(obj),'-'],
                            input='\n'.join(script), text=True, capture_output=True)
    if result.returncode:
        raise RuntimeError(result.stderr + result.stdout)
    (out / (name+'.txt')).write_text(result.stdout)
    parts = {}
    total = 0
    for line in obj.read_text().splitlines():
        row = line.split()
        if row[0] == 'o':
            offset = total + 1
            verts, faces = parts[row[1]] = ([], [])
        elif row[0] == 'v':
            verts.append(tuple(map(float, row[1:])))
            total += 1
        elif row[0] == 'f':
            faces.append([int(a.split('/')[0])-offset for a in row[1:]])
    assert result.stdout.count('WT=ok NM=0 B=0') == len(parts) == len(script)
    return parts


def frame(model, out, mobile):
    parts = steel(out, mobile)
    rail = parts['rail'][0]
    radius = max(z for x,y,z in rail) - 1.48
    hook, faces = parts.pop('hook')
    # Register the actual faceted inner crown against the upper rail generator.
    dz = 1.48 + radius - min(z for _,y,z in hook if abs(y) < 1e-6 and z > 1.49)
    wood, outline = parts.pop('wood')
    wheels = []
    contacts = []
    for name, (verts, polys) in parts.items():
        rubber = name.startswith(('tyre','plug','clamp'))
        if name.startswith('tyre'):
            wheels.append(min(z for x,y,z in verts))
        colour = '303436' if rubber else '717b80' if name.startswith('hub') else 'b6c4cd'
        if name.startswith('stop'):
            colour = '53616d'
        model.add(verts, polys, colour, 'satin' if rubber else 'chrome', smooth=True)
    for i, (x, _) in enumerate(PLACES):
        wire = [(x+u,v,z+dz) for u,v,z in hook]
        model.add(wire, faces, 'd4d8d6', 'chrome', smooth=True)
        model.add([pose(i,p) for p in wood], outline, ('d5a363','be804a','e3b47a')[i%3], 'satin')
        gap = min(hypot(v,z-1.48) for u,v,z in wire) - radius
        contacts.append(round(gap,6))
        assert min(p[0] for p in rail) < x < max(p[0] for p in rail)
    assert len(wheels) == 4 and max(map(abs,wheels+contacts)) < .00001
    return dict(sculta_solids=len(parts)+2, wheel_floor_m=wheels, hook_rail_m=contacts,
                rail_center_m=1.48, rail_diameter_m=round(radius*2,5))
