"""PAL K3 upstairs record shop: floor lightbox and two-sided hanging sign.

Run from Blender with factory startup. Metres, Z up, wall plane Y=0,
street toward -Y, lightbox centre on X=0.
"""
import hashlib
import json
from math import radians
from pathlib import Path
import struct
import subprocess

import bmesh
import bpy
import numpy as np
from mathutils import Vector

HERE = Path(__file__).resolve().parent
OUT = HERE.parents[3] / '.qa' / 'pal-k3-sign'
OUT.mkdir(parents=True, exist_ok=True)
scene = bpy.context.scene

NAME = 'NEKOMIZO'  # coined for this asset, not a shop
CHARCOAL, INK, VINYL, TEAL, STEEL, CREAM = '22262a', '16212b', '0a0a0c', '2f8f8a', '3a4046', 'fff0cf'
GLOW = (1., .86, .62)
YF = -.2125        # lightbox face
XF = .038          # hanging face, each side
DOOR_X = .75       # preview only


def solids(mobile):
    """Sculta script and the palette of each named solid."""
    seg = 16 if mobile else 40
    script, look = [], {}

    def part(name, expr, colour, glow=False):
        script.append(f'{name} = {expr}')
        look[name] = (colour, 'glow' if glow else 'body')

    def disc(name, r, t, at, axis, colour, glow=False, inner=0):
        shape = f'pipe({r},{inner},{t},segs={seg})' if inner else f'cyl({r},{t},segs={seg})'
        turn = '90,0,0' if axis == 'y' else '0,90,0'
        part(name, f'{shape} | rot({turn}) | move{at}', colour, glow)

    def box(name, size, at, colour, glow=False, bevel=0):
        edge = f' | bevel(vertical,{bevel},segs=2)' if bevel and not mobile else ''
        part(name, f'box{size}{edge} | move{at}', colour, glow)

    # Floor lightbox, 0.50 x 0.30 m footprint, 1.37 m high.
    for i, (x, y) in enumerate([(-.21, -.27), (.21, -.27), (-.21, -.05), (.21, -.05)]):
        part(f'foot{i}', f'cyl(.02,.018,segs={seg//2},z0=0) | move({x},{y},0)', STEEL)
    box('base', (.50, .30, .012), (0, -.16, .024), STEEL)
    box('plinth', (.36, .13, .035), (0, -.13, .0465), VINYL)
    box('cabinet', (.42, .16, 1.30), (0, -.13, .71), CHARCOAL, bevel=.012)
    box('cap', (.44, .18, .02), (0, -.13, 1.36), STEEL)
    box('face', (.38, .004, 1.26), (0, YF+.002, .71), INK)
    # Square sleeve with a record half out of its top edge.
    box('sleeve', (.28, .005, .28), (-.03, YF-.0015, .96), CREAM, True)
    box('band', (.28, .006, .05), (-.03, YF-.002, .875), TEAL)
    disc('sun', .055, .006, (-.09, YF-.002, 1.02), 'y', INK)
    disc('dot', .028, .006, (.04, YF-.002, 1.035), 'y', TEAL)
    centre = (.04, YF-.0005, 1.10)
    disc('record', .13, .003, centre, 'y', VINYL)
    for i, r in enumerate((.118, .072) if mobile else (.118, .095, .072)):
        disc(f'groove{i}', r, .004, (.04, YF-.001, 1.10), 'y', CREAM, True, r-.004)
    disc('label', .045, .004, (.04, YF-.001, 1.10), 'y', TEAL)
    disc('spindle', .006, .005, (.04, YF-.0015, 1.10), 'y', CREAM, True)
    for i, (word, h, z) in enumerate([(NAME[:4], .085, .66), (NAME[4:], .085, .55), ('RECORDS', .04, .42)]):
        part(f'word{i}', f'text3d("{word}",height={h},depth=.004) | rot(90,0,0) | move(0,{YF+.001},{z})',
             CREAM, True)
    box('rule', (.30, .004, .008), (0, YF-.001, .485), TEAL)
    for i in range(3 if mobile else 5):
        box(f'vent{i}', (.20, .004, .008), (0, YF-.001, .14+.03*i), VINYL)
    # Anti-tip stay from the cabinet back to the wall.
    box('stay', (.03, .052, .006), (0, -.029, 1.20), STEEL)
    box('stayplate', (.10, .006, .06), (0, -.003, 1.20), STEEL)

    # Hanging sign, 0.46 m square, underside 2.27 m above the floor.
    box('wallplate', (.09, .008, .34), (0, -.004, 2.70), STEEL)
    box('arm', (.03, .662, .03), (0, -.337, 2.80), STEEL)
    part('brace', f'tube([(0,-.006,2.57),(0,-.40,2.79)],r=.009,segs={seg//4})', STEEL)
    for i, y in enumerate((-.20, -.56)):
        box(f'strap{i}', (.02, .006, .07), (0, y, 2.76), STEEL)
    box('panel', (.07, .46, .46), (0, -.38, 2.50), CHARCOAL)
    if not mobile:
        for i, x in enumerate((-.035, .035)):
            disc(f'staybolt{i}', .006, .004, (x, -.008, 1.20), 'y', VINYL)
        for i, z in enumerate((2.57, 2.83)):
            disc(f'wallbolt{i}', .007, .004, (0, -.010, z), 'y', VINYL)
    for k, s in enumerate((-1, 1)):
        box(f'side{k}', (.004, .42, .42), (s*(XF-.002), -.38, 2.50), INK)
        at = lambda d: (s*(XF+d), -.38, 2.545)
        disc(f'halo{k}', .155, .002, at(0), 'x', CREAM, True)
        disc(f'disc{k}', .14, .003, at(.001), 'x', VINYL)
        for i, r in enumerate((.125, .075) if mobile else (.125, .10, .075)):
            disc(f'ring{k}{i}', r, .004, at(.0015), 'x', CREAM, True, r-.004)
        disc(f'tag{k}', .048, .004, at(.0015), 'x', TEAL)
        disc(f'pin{k}', .006, .005, at(.002), 'x', CREAM, True)
        part(f'name{k}', f'text3d("{NAME}",height=.04,depth=.004) | rot(90,0,0) | move(0,.001,0)'
             f' | rot(0,0,{s*90}) | move({s*XF},-.38,2.335)', CREAM, True)
    return script, look


def sculpt(tier):
    script, look = solids(tier == 'mobile')
    obj = OUT / f'solids-{tier}.obj'
    result = subprocess.run(['sculta', 'eval', '--strict', '--scene', '--out', str(obj), '-'],
                            input='\n'.join(script), text=True, capture_output=True)
    if result.returncode:
        raise RuntimeError(result.stderr + result.stdout)
    (OUT / f'solids-{tier}.txt').write_text(result.stdout)
    assert result.stdout.count('WT=ok NM=0 B=0') == len(script)
    parts, total = {}, 0
    for line in obj.read_text().splitlines():
        row = line.split()
        if not row:
            continue
        if row[0] == 'o':
            offset = total + 1
            verts, faces = parts[row[1]] = ([], [])
        elif row[0] == 'v':
            verts.append(tuple(map(float, row[1:])))
            total += 1
        elif row[0] == 'f':
            faces.append([int(a.split('/')[0])-offset for a in row[1:]])
    assert parts.keys() == look.keys()
    return parts, look


def srgb(code):
    return tuple(v/255 for v in bytes.fromhex(code)) + (1.,)


def finish(name):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    tree = mat.node_tree
    shader = tree.nodes.get('Principled BSDF')
    shader.inputs['Roughness'].default_value = .5
    colour = tree.nodes.new('ShaderNodeVertexColor')
    colour.layer_name = 'Palette'
    tree.links.new(colour.outputs['Color'], shader.inputs['Base Color'])
    if name == 'glow':
        shader.inputs['Emission Color'].default_value = GLOW + (1.,)
        shader.inputs['Emission Strength'].default_value = 1.
    return mat


def bounds(verts):
    return [[round(f(v[i] for v in verts), 4) for i in range(3)] for f in (min, max)]


def make(tier, mats):
    parts, look = sculpt(tier)
    verts, faces, colours, slots = [], [], [], []
    for name, (v, f) in parts.items():
        colour, mat = look[name]
        faces += [[len(verts)+i for i in face] for face in f]
        slots += [mat == 'glow'] * len(f)
        verts += v
        colours += [srgb(colour)] * len(v)
    mesh = bpy.data.meshes.new('gteki_record_sign_' + tier)
    mesh.from_pydata(verts, [], faces)
    assert not mesh.validate(verbose=True)
    for mat in mats:
        mesh.materials.append(mat)
    mesh.polygons.foreach_set('material_index', slots)
    bm = bmesh.new()
    bm.from_mesh(mesh)
    assert all(e.is_manifold and e.is_contiguous for e in bm.edges)
    for edge in bm.edges:
        edge.smooth = edge.calc_face_angle() < radians(35)
    bm.to_mesh(mesh)
    bm.free()
    mesh.polygons.foreach_set('use_smooth', [True] * len(faces))
    col = mesh.color_attributes.new(name='Palette', type='BYTE_COLOR', domain='POINT')
    for entry, rgba in zip(col.data, colours):
        entry.color_srgb = rgba
    mesh.update()
    obj = bpy.data.objects.new(mesh.name, mesh)
    scene.collection.objects.link(obj)

    box = {k: bounds(v) for k, (v, _) in parts.items()}
    feet = [box[f'foot{i}'][0][2] for i in range(4)]
    wall = {k: box[k][1][1] for k in ('stayplate', 'wallplate')}
    assert max(map(abs, feet)) < 1e-6 and max(map(abs, wall.values())) < 1e-6
    # Every load path overlaps the next member: stay into the cabinet back,
    # straps into the arm and the panel, arm and brace into the wall plate.
    assert box['stay'][0][1] < box['cabinet'][1][1] and box['plinth'][0][2] < box['base'][1][2]
    assert box['strap0'][1][2] > box['arm'][0][2] and box['strap0'][0][2] < box['panel'][1][2]
    assert box['arm'][1][1] > box['wallplate'][0][1] and box['brace'][1][1] > box['wallplate'][0][1]
    low, high = bounds([v for k in ('panel', 'side0', 'side1') for v in parts[k][0]])
    metrics = dict(
        sculta_solids=len(parts),
        lightbox=dict(width_depth_height_m=[.50, .30, box['cap'][1][2]], cabinet_m=[.42, .16, 1.30],
                      face_y_m=YF, foot_floor_z_m=feet, foot_centres_xy_m=[[-.21, -.27], [.21, -.27], [-.21, -.05], [.21, -.05]],
                      wall_fixing_m=dict(centre=[0, 0, 1.20], plate=[.10, .06], plate_wall_gap=wall['stayplate'])),
        hanging=dict(panel_thickness_depth_height_m=[round(high[i]-low[i], 4) for i in range(3)],
                     underside_m=low[2], reach_from_wall_m=-box['arm'][0][1], faces='-X and +X',
                     wall_fixing_m=dict(centre=[0, 0, 2.70], plate=[.09, .34], plate_wall_gap=wall['wallplate'],
                                        brace_foot_z=2.57)))
    return obj, metrics


def export(obj, tier):
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    path = OUT / (tier + '.glb')
    bpy.ops.export_scene.gltf(filepath=str(path), use_selection=True, export_format='GLB',
                              export_animations=False, export_cameras=False, export_lights=False)
    raw = path.read_bytes()
    length, = struct.unpack('<I', raw[12:16])
    doc = json.loads(raw[20:20+length])
    prims = doc['meshes'][0]['primitives']
    assert len(doc['meshes']) == 1 and all('COLOR_0' in p['attributes'] for p in prims)
    spans = [doc['accessors'][p['attributes']['POSITION']] for p in prims]
    lo = [min(b['min'][i] for b in spans) for i in range(3)]
    hi = [max(b['max'][i] for b in spans) for i in range(3)]
    return dict(bytes=len(raw), sha256=hashlib.sha256(raw).hexdigest(),
                triangles=sum(doc['accessors'][p['indices']]['count'] for p in prims)//3,
                materials=len(doc['materials']), primitives=len(prims),
                emissive=[m.get('emissiveFactor') for m in doc['materials']],
                gltf_min_xyz_m=[round(v, 4) for v in lo], gltf_max_xyz_m=[round(v, 4) for v in hi])


def plain(name, rgb):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    mat.node_tree.nodes.get('Principled BSDF').inputs[0].default_value = rgb + (1,)
    return mat


def block(size, at, mat):
    bpy.ops.mesh.primitive_cube_add(size=1, location=at)
    bpy.context.object.scale = size
    bpy.context.object.data.materials.append(mat)


def note(body, at):
    bpy.ops.object.text_add(location=at, rotation=(radians(90), 0, 0))
    bpy.context.object.data.body = body
    bpy.context.object.data.size = .09
    bpy.context.object.data.materials.append(plain('note '+body, (.02, .02, .02)))


def studio():
    for o in scene.objects:  # factory cube, light and camera
        o.hide_render = o.type != 'MESH' or o.name == 'Cube'
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = 12
    scene.cycles.max_bounces = 3
    scene.cycles.use_denoising = True
    scene.cycles.denoiser = 'OPENIMAGEDENOISE'
    scene.cycles.denoising_use_gpu = False
    scene.render.resolution_x, scene.render.resolution_y = 810, 1000
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = 'PNG'
    scene.view_settings.look = 'AgX - Medium High Contrast'
    scene.view_settings.exposure = -.55
    scene.world.node_tree.nodes.get('Background').inputs[0].default_value = (.50, .58, .71, 1)
    wall, frame, dark = plain('wall', (.46, .42, .36)), plain('frame', (.2, .15, .1)), plain('opening', (.03, .03, .035))
    block((200, 200, .02), (0, -100, -.01), plain('paving', (.31, .277, .24)))
    block((12, .2, 4), (0, .1, 2), wall)
    # Scale door: clear opening 0.8 x 2.0 m, and a 1.7 m figure.
    block((.8, .02, 2.0), (DOOR_X, -.004, 1.0), dark)
    for x in (-.425, .425):
        block((.05, .06, 2.05), (DOOR_X+x, -.03, 1.025), frame)
    block((.9, .06, .05), (DOOR_X, -.03, 2.025), frame)
    note('door 0.8 x 2.0 m', (DOOR_X-.36, -.07, 2.09))
    person = plain('figure', (.33, .35, .38))
    bpy.ops.mesh.primitive_cylinder_add(radius=.17, depth=1.46, location=(1.6, -.35, .73))
    bpy.context.object.data.materials.append(person)
    bpy.ops.mesh.primitive_uv_sphere_add(radius=.12, location=(1.6, -.35, 1.58))
    bpy.context.object.data.materials.append(person)
    note('figure 1.7 m', (1.3, -.02, 1.78))
    for xyz, power, size, colour in [((-3, -3, 4.5), 400, 3, (1, .88, .73)), ((2.5, -2.5, 3.6), 320, 2, (.86, .92, 1)),
                                     ((0, -3, 1.6), 60, 1, (1, .93, .8))]:
        bpy.ops.object.light_add(type='AREA', location=xyz)
        light = bpy.context.object
        light.data.energy, light.data.size, light.data.color = power, size, colour
        light.rotation_euler = (Vector((0, 0, 1.2))-light.location).to_track_quat('-Z', 'Y').to_euler()
    bpy.ops.object.camera_add()
    scene.camera = bpy.context.object


# Eye 1.5 m. Out and back are 3.0 m from the lightbox face centre, one from
# each walking direction; near is 0.8 m from the sleeve.
VIEWS = dict(out=((-2.55, -1.60, 1.5), (0, -.21, 1.45), 20),
             back=((2.55, -1.60, 1.5), (0, -.21, 1.45), 20),
             near=((-.22, -.90, 1.30), (0, -.21, .95), 20))


def render(tier):
    exposure = {}
    for view, (eye, target, lens) in VIEWS.items():
        cam = scene.camera
        cam.location, cam.data.lens = eye, lens
        cam.rotation_euler = (Vector(target)-cam.location).to_track_quat('-Z', 'Y').to_euler()
        path = OUT / f'{tier}-{view}.png'
        scene.render.filepath = str(path)
        bpy.ops.render.render(write_still=True)
        image = bpy.data.images.load(str(path))
        px = np.empty(image.size[0]*image.size[1]*4, dtype=np.float32)
        image.pixels.foreach_get(px)
        bpy.data.images.remove(image)
        rgb = px.reshape(-1, 4)[:, :3]
        clipped = float((rgb.min(axis=1) >= 250/255).mean())
        exposure[view] = dict(clipped_fraction=round(clipped, 5), peak=round(float(rgb.max()), 4))
        assert clipped < .002, (tier, view, clipped)
    return exposure


def build():
    mats = [finish('body'), finish('glow')]
    audit = dict(blender=bpy.app.version_string,
                 sculta=subprocess.check_output(['sculta', '--version'], text=True).strip(),
                 frame='Blender Z up: wall plane Y=0, street -Y, floor Z=0, lightbox centred on X=0. '
                       'glTF Y up: wall plane Z=0, lightbox front toward +Z, hanging faces toward -X and +X',
                 name=NAME + ' RECORDS (coined)',
                 preview=dict(door_clear_m=[.8, 2.0], door_centre_x_m=DOOR_X, figure_m=1.7,
                              views={k: dict(eye=v[0], target=v[1], lens_mm=v[2]) for k, v in VIEWS.items()}))
    models = {}
    for tier in ('full', 'mobile'):
        obj, metrics = make(tier, mats)
        metrics.update(export(obj, tier))
        audit[tier] = metrics
        models[tier] = obj
    studio()
    for tier, obj in models.items():
        for other in models.values():
            other.hide_render = other is not obj
        audit[tier]['exposure'] = render(tier)
    (OUT / 'audit.json').write_text(json.dumps(audit, indent=2) + '\n')
    print(json.dumps(audit))


if __name__ == '__main__':
    build()
