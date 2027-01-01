"""gteki_city_bicycle full build: parked Japanese city bicycle (mamachari).

Run from Blender with factory startup:
  blender -b --factory-startup -t 2 --python-exit-code 1 -P build.py
Writes .qa/bicycle/full.glb, mobile.glb, audit.json, panel renders and sheet*.jpg.
"""
import json
import os
from math import cos, sin, pi, radians, sqrt
from pathlib import Path
import struct
import subprocess
import sys

import bmesh
import bpy
from mathutils import Vector

HERE = Path(__file__).resolve().parent
OUT = HERE.parents[3] / '.qa' / 'bicycle'
assert OUT.resolve() == OUT
OUT.mkdir(parents=True, exist_ok=True)
sys.dont_write_bytecode = True
sys.path.insert(0, str(HERE))

import hardware  # noqa: E402
from hardware import PAL, YA_F, YA_R, GRIP_X  # noqa: E402
import wires  # noqa: E402

scene = bpy.context.scene
PREVIEW = bool(os.environ.get('BICYCLE_PREVIEW'))
FRAME_SILVER = '8d9499'
ROW_COLOURS = ['8d9499', '1b1c1e', '1f3a5f', 'a8231d', '8d9499', '1f3a5f']
ROW_YAW = [-7, 5, -4, 8, -6, 3]
ROW_DY = [0.05, -0.03, 0.06, -0.02, 0.04, -0.05]
ROW_PITCH = 0.78


def srgb(hex_code):
    return tuple(v/255 for v in bytes.fromhex(hex_code)) + (1.,)


def linear(hex_code):
    out = []
    for v in bytes.fromhex(hex_code):
        c = v / 255
        out.append(c/12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return tuple(out) + (1.,)


def finish(name, metal, rough, vcol=True, base='ffffff'):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get('Principled BSDF')
    shader.inputs['Metallic'].default_value = metal
    shader.inputs['Roughness'].default_value = rough
    shader.inputs['Base Color'].default_value = linear(base)
    if vcol:
        node = mat.node_tree.nodes.new('ShaderNodeVertexColor')
        node.layer_name = 'Palette'
        mat.node_tree.links.new(node.outputs['Color'], shader.inputs['Base Color'])
    mat.use_backface_culling = True
    return mat


MATS = {'bike_frame': (0.35, 0.30, False, FRAME_SILVER),
        'bike_parts': (0.35, 0.42, True, 'ffffff')}


class Model:
    def __init__(self):
        self.verts, self.faces, self.colours = [], [], []
        self.surfaces = []   # (material, smooth, kind)

    def add(self, verts, faces, colour, material='bike_parts', kind='curved'):
        offset = len(self.verts)
        self.verts.extend(verts)
        self.faces.extend([[offset+i for i in f] for f in faces])
        self.surfaces.extend([(material, kind != 'flat', kind)]*len(faces))
        if isinstance(colour, str):
            self.colours.extend([srgb(colour)]*len(verts))
        else:
            self.colours.extend(colour)

    def make(self, name):
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(self.verts, [], self.faces)
        assert not mesh.validate(verbose=True)
        order = list(dict.fromkeys(k for k, _, _ in self.surfaces))
        for key in order:
            mat = bpy.data.materials.get(key)
            if mat is None:
                mat = finish(key, *MATS[key])
            mesh.materials.append(mat)
        indexes = {k: i for i, k in enumerate(order)}
        for f, (key, smooth, _) in zip(mesh.polygons, self.surfaces):
            f.material_index = indexes[key]
            f.use_smooth = smooth
        bm = bmesh.new()
        bm.from_mesh(mesh)
        bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
        assert all(e.is_manifold and e.is_contiguous for e in bm.edges)
        bm.faces.ensure_lookup_table()
        for edge in bm.edges:
            kinds = [self.surfaces[f.index][2] for f in edge.link_faces]
            if 'flat' in kinds:
                edge.smooth = False
            elif all(k == 'wire' for k in kinds):
                edge.smooth = True
            else:
                edge.smooth = edge.calc_face_angle() < radians(66)
        bm.to_mesh(mesh)
        bm.free()
        col = mesh.color_attributes.new(name='Palette', type='BYTE_COLOR', domain='POINT')
        for entry, rgba in zip(col.data, self.colours):
            entry.color_srgb = rgba
        mesh.update()
        mesh.calc_loop_triangles()
        assert min(t.area for t in mesh.loop_triangles) > 1e-11
        obj = bpy.data.objects.new(name, mesh)
        scene.collection.objects.link(obj)
        return obj


def read_glb(path):
    data = path.read_bytes()
    assert data[:4] == b'glTF'
    off, chunks = 12, {}
    while off < len(data):
        length, kind = struct.unpack_from('<I4s', data, off)
        chunks[kind] = data[off+8:off+8+length]
        off += 8 + length
    doc = json.loads(chunks[b'JSON'])
    return doc, chunks[b'BIN\x00']


def write_glb(path, doc, bin_chunk):
    junk = json.dumps(doc, separators=(',', ':')).encode()
    junk += b' ' * (-len(junk) % 4)
    bin_chunk = bytes(bin_chunk)
    bin_chunk += b'\x00' * (-len(bin_chunk) % 4)
    doc['buffers'][0]['byteLength'] = len(bin_chunk)
    junk = json.dumps(doc, separators=(',', ':')).encode()
    junk += b' ' * (-len(junk) % 4)
    total = 12 + 8 + len(junk) + 8 + len(bin_chunk)
    with path.open('wb') as f:
        f.write(struct.pack('<4sII', b'glTF', 2, total))
        f.write(struct.pack('<I4s', len(junk), b'JSON'))
        f.write(junk)
        f.write(struct.pack('<I4s', len(bin_chunk), b'BIN\x00'))
        f.write(bin_chunk)


def finalise_glb(path):
    """Patch the frame base colour and compress COLOR_0 to normalised u8."""
    doc, bin_data = read_glb(path)
    prims = doc['meshes'][0]['primitives']
    frame_mat = next(m for m in doc['materials'] if m['name'] == 'bike_frame')
    frame_mat.setdefault('pbrMetallicRoughness', {})['baseColorFactor'] = list(linear(FRAME_SILVER))
    accessors, views = doc['accessors'], doc['bufferViews']
    # compress float COLOR_0 to normalised u8, NORMAL to normalised i8
    replaced = {}
    for prim in prims:
        for key in ('COLOR_0', 'NORMAL'):
            ci = prim['attributes'].get(key)
            if ci is None:
                continue
            acc = accessors[ci]
            assert acc['componentType'] == 5126 and acc['type'] == 'VEC3', acc
            view = acc['bufferView']
            users = [a for a in accessors if a.get('bufferView') == view]
            assert len(users) == 1, f'{key} shares its bufferView'
            bv = views[view]
            n = acc['count']
            off = bv.get('byteOffset', 0) + acc.get('byteOffset', 0)
            stride = bv.get('byteStride', 12)
            if key == 'COLOR_0':
                out = bytearray(n*4)
                for i in range(n):
                    r, g, b = struct.unpack_from('<3f', bin_data, off + i*stride)
                    for j, v in enumerate((r, g, b, 1.0)):
                        out[i*4+j] = max(0, min(255, int(round(v*255))))
                acc.update(componentType=5121, type='VEC4')
            else:
                out = bytearray(n*3)
                for i in range(n):
                    x, y, z = struct.unpack_from('<3f', bin_data, off + i*stride)
                    for j, v in enumerate((x, y, z)):
                        out[i*3+j] = struct.pack('<b', max(-127, min(127, int(round(v*127)))))[0]
                acc.update(componentType=5120, type='VEC3')
            acc['normalized'] = True
            acc.pop('byteOffset', None)
            acc.pop('min', None)
            acc.pop('max', None)
            bv.pop('byteStride', None)
            replaced[view] = bytes(out)
    new_bin = bytearray()
    for i, bv in enumerate(views):
        if i in replaced:
            chunk = replaced[i]
        else:
            o = bv.get('byteOffset', 0)
            chunk = bin_data[o:o+bv['byteLength']]
        pad = -len(new_bin) % 4
        new_bin.extend(b'\x00' * pad)
        bv['byteOffset'] = len(new_bin)
        bv['byteLength'] = len(chunk)
        new_bin.extend(chunk)
    write_glb(path, doc, new_bin)


def export(obj, name):
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    path = OUT / (name + '.glb')
    bpy.ops.export_scene.gltf(filepath=str(path), use_selection=True, export_format='GLB',
                              export_animations=False, export_cameras=False, export_lights=False)
    finalise_glb(path)
    doc, _ = read_glb(path)
    prims = doc['meshes'][0]['primitives']
    mats = {m['name']: m for m in doc['materials']}
    assert len(doc['meshes']) == 1 and len(mats) == 2 and len(prims) == 2, list(mats)
    assert all('COLOR_0' in p['attributes'] for p in prims), prims
    assert all(doc['accessors'][p['attributes'][k]]['componentType'] == c
               for p in prims for k, c in (('COLOR_0', 5121), ('NORMAL', 5120))), prims
    tris = sum(doc['accessors'][p['indices']]['count'] for p in prims)//3
    assert tris == len(obj.data.loop_triangles)
    bounds = [doc['accessors'][p['attributes']['POSITION']] for p in prims]
    lo = [min(b['min'][i] for b in bounds) for i in range(3)]
    hi = [max(b['max'][i] for b in bounds) for i in range(3)]
    return dict(
        bytes=path.stat().st_size, triangles=tris, verts=sum(
            doc['accessors'][p['attributes']['POSITION']]['count'] for p in prims),
        materials=len(mats), primitives=len(prims),
        bounds_min=lo, bounds_max=hi,
        width_x_m=round(hi[0]-lo[0], 4), length_z_m=round(hi[2]-lo[2], 4),
        height_y_m=round(hi[1]-lo[1], 4),
        color0_component=doc['accessors'][prims[0]['attributes']['COLOR_0']]['componentType'],
        normal_component=doc['accessors'][prims[0]['attributes']['NORMAL']]['componentType'],
    )


def build_model(mobile=False):
    model = Model()
    parts, specs = hardware.solids(OUT, mobile=mobile)
    for name, (verts, faces) in parts.items():
        colour, material, kind = specs[name]
        model.add(verts, faces, colour, 'bike_frame' if material == 'frame' else 'bike_parts', kind)
    for colour, material, kind, verts, faces in wires.wire_parts(mobile=mobile):
        model.add(verts, faces, colour, 'bike_frame' if material == 'frame' else 'bike_parts', kind)
    return model


def studio():
    for o in list(scene.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = 6 if PREVIEW else 16
    scene.cycles.max_bounces = 4
    scene.cycles.use_denoising = True
    scene.cycles.denoiser = 'OPENIMAGEDENOISE'
    scene.cycles.denoising_use_gpu = False
    scene.render.resolution_percentage = 50 if PREVIEW else 100
    scene.render.image_settings.file_format = 'PNG'
    scene.render.film_transparent = False
    scene.view_settings.look = 'AgX - Medium High Contrast'
    scene.view_settings.exposure = -0.5
    world = bpy.data.worlds.new('Grey studio')
    world.use_nodes = True
    world.node_tree.nodes.get('Background').inputs[0].default_value = (.38, .38, .38, 1)
    world.node_tree.nodes.get('Background').inputs[1].default_value = 0.9
    scene.world = world
    bpy.ops.mesh.primitive_plane_add(size=60)
    ground = bpy.context.object
    mat = bpy.data.materials.new('Grey ground')
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get('Principled BSDF')
    shader.inputs['Base Color'].default_value = (.28, .28, .28, 1)
    shader.inputs['Roughness'].default_value = 0.9
    ground.data.materials.append(mat)
    lights = []
    for name, loc, power, size, colour in [
            ('key', (-2.4, -2.6, 4.4), 520, 3.0, (1, .95, .90)),
            ('fill', (2.4, -0.6, 3.2), 340, 2.5, (.90, .95, 1)),
            ('rim', (1.2, 2.8, 2.8), 260, 2.0, (1, .97, .92))]:
        bpy.ops.object.light_add(type='AREA', location=loc)
        light = bpy.context.object
        light.name = name
        light.data.energy, light.data.size, light.data.color = power, size, colour
        light.rotation_euler = (Vector((0, 0, .6))-light.location).to_track_quat('-Z', 'Y').to_euler()
        lights.append(light)
    bpy.ops.object.camera_add()
    scene.camera = bpy.context.object
    scene.camera.data.sensor_fit = 'AUTO'
    return lights


def set_lights(lights, row=False):
    if not row:
        setups = [(-2.4, -2.6, 4.4, 520, 3.0), (2.4, -0.6, 3.2, 340, 2.5), (1.2, 2.8, 2.8, 260, 2.0)]
    else:
        setups = [(-4.5, -5.0, 5.5, 1900, 5.0), (4.5, -1.5, 4.5, 1200, 5.0), (-1.0, 3.0, 3.0, 500, 3.0)]
    for light, (x, y, z, power, size) in zip(lights, setups):
        light.location = (x, y, z)
        light.data.energy, light.data.size = power, size
        light.rotation_euler = (Vector((0, 0, .6))-light.location).to_track_quat('-Z', 'Y').to_euler()


def render_panel(name, loc, target, span, res):
    cam = scene.camera
    cam.location = loc
    cam.rotation_euler = (Vector(target)-Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    dist = (Vector(target)-Vector(loc)).length
    w, h = res
    cam.data.lens = 18 * dist / (span / 2)
    scene.render.resolution_x, scene.render.resolution_y = w, h
    scene.render.filepath = str(OUT / f'{name}.png')
    bpy.ops.render.render(write_still=True)
    return OUT / f'{name}.png'


def row_copies(obj):
    copies = []
    slot = next(i for i, s in enumerate(obj.material_slots) if s.material.name == 'bike_frame')
    for i, (colour, yaw, dy) in enumerate(zip(ROW_COLOURS, ROW_YAW, ROW_DY)):
        copy = obj.copy()
        scene.collection.objects.link(copy)
        mat = finish(f'bike_frame_row_{i}', 0.35, 0.30, vcol=False, base=colour)
        copy.material_slots[slot].link = 'OBJECT'
        copy.material_slots[slot].material = mat
        copy.location = ((i - 2.5) * ROW_PITCH, dy, 0)
        copy.rotation_euler = (0, 0, radians(yaw))
        copies.append(copy)
    return copies


def compose(rows, out_name, cleanup=True):
    run = lambda *a: subprocess.run(['magick', *map(str, a)], check=True)
    files = []
    for i, row in enumerate(rows):
        p = OUT / f'_{out_name}_{i}.png'
        run(*row, '+append', p)
        files.append(p)
    run(*files, '-append', '-background', '#808080', '-alpha', 'remove',
        '-quality', '88', OUT / out_name)
    for p in files:
        p.unlink()
    if cleanup:
        for row in rows:
            for p in row:
                p.unlink()


def sheet(panels):
    rows = [[panels['side'], panels['front_quarter'], panels['rear_quarter']],
            [panels['closeup'], panels['row']]]
    compose(rows, 'sheet.jpg')


def sheet2(panels):
    rows = [[panels['f_side_near'], panels['f_front_near'],
             panels['m_side_near'], panels['m_front_near']],
            [panels['f_side_far'], panels['f_front_far'],
             panels['m_side_far'], panels['m_front_far']],
            [panels['f_row'], panels['m_row']]]
    compose(rows, 'sheet2.jpg', cleanup=False)


def sheet3(panels):
    rows = [[panels['f_side_near'], panels['m_side_near'],
             panels['f_front_near'], panels['m_front_near']],
            [panels['f_row'], panels['m_row']]]
    compose(rows, 'sheet3.jpg', cleanup=False)
    for p in panels.values():
        p.unlink()


def check_metrics(metrics, model, tri_cap, byte_cap):
    zs = [v[2] for v in model.verts]
    metrics['min_z_m'] = round(min(zs), 6)
    metrics['max_z_m'] = round(max(zs), 6)
    assert min(zs) > -1e-6 and abs(min(zs)) < 1e-6, min(zs)
    assert metrics['triangles'] <= tri_cap, metrics
    assert metrics['bytes'] <= byte_cap, metrics
    metrics['tri_budget'] = tri_cap
    metrics['byte_budget'] = byte_cap
    metrics['frame_colour_default'] = FRAME_SILVER
    metrics['row_colours'] = ROW_COLOURS


def build():
    nor = bool(os.environ.get('BICYCLE_NORENDER'))
    lights = studio()
    audit = dict(
        blender=bpy.app.version_string,
        sculta=subprocess.check_output(['sculta', '--version'], text=True).strip(),
        origin='ground under the wheelbase middle; front toward glTF +Z; Y up',
        ground='Z=0 in Blender (tyres and stand feet touch)',
        preview=PREVIEW,
    )
    tiers = []
    for profile, tri_cap, byte_cap in (('full', 6000, 122880), ('mobile', 2800, 65536)):
        model = build_model(mobile=(profile == 'mobile'))
        obj = model.make('gteki_city_bicycle' if profile == 'full' else 'gteki_city_bicycle_mobile')
        metrics = export(obj, profile)
        check_metrics(metrics, model, tri_cap, byte_cap)
        audit[profile] = metrics
        tiers.append(obj)
    full_obj, mobj = tiers
    for key in ('width_x_m', 'length_z_m', 'height_y_m'):
        a, b = audit['full'][key], audit['mobile'][key]
        assert abs(a - b) <= 0.02, (key, a, b)
    (OUT / 'audit.json').write_text(json.dumps(audit, indent=2)+'\n')
    if nor:
        print(json.dumps(audit))
        return

    def show(obj, other):
        obj.hide_render = False
        other.hide_render = True

    # full single-bike sheet.jpg panels at the cat's camera height
    panels = {}
    show(full_obj, mobj)
    set_lights(lights)
    panels['side'] = render_panel('side', (-2.9, 0.016, 0.95), (0.0, 0.016, 0.52), 2.27, (700, 740))
    panels['front_quarter'] = render_panel('front_quarter', (-1.20, -1.05, 0.95),
                                           (0.0, -0.35, 0.55), 2.50, (620, 740))
    panels['rear_quarter'] = render_panel('rear_quarter', (1.25, 1.25, 0.95),
                                          (0.0, 0.20, 0.52), 2.68, (580, 740))
    panels['closeup'] = render_panel('closeup', (-1.25, -0.95, 0.95),
                                     (0.0, -0.58, 0.62), 1.12, (640, 700))
    copies = row_copies(full_obj)
    full_obj.hide_render = True
    set_lights(lights, row=True)
    panels['row'] = render_panel('row', (-1.4, -4.2, 1.40), (0.0, 0.0, 0.52), 6.15, (1260, 700))
    full_obj.hide_render = False
    for c in copies:
        bpy.data.objects.remove(c, do_unlink=True)
    sheet(panels)

    # sheet2: full and mobile beside each other, near (1.5 m) and far (6 m)
    p2 = {}
    for prefix, obj, other in (('f', full_obj, mobj), ('m', mobj, full_obj)):
        show(obj, other)
        set_lights(lights)
        p2[f'{prefix}_side_near'] = render_panel(
            f'{prefix}_side_near', (-1.5, 0.016, 0.95), (0.0, 0.016, 0.52), 2.27, (475, 420))
        p2[f'{prefix}_side_far'] = render_panel(
            f'{prefix}_side_far', (-6.0, 0.016, 0.95), (0.0, 0.016, 0.52), 2.27, (475, 420))
        p2[f'{prefix}_front_near'] = render_panel(
            f'{prefix}_front_near', (-1.20, -1.05, 0.95), (0.0, -0.35, 0.55), 2.50, (475, 420))
        p2[f'{prefix}_front_far'] = render_panel(
            f'{prefix}_front_far', (-5.17, -3.36, 0.95), (0.0, -0.35, 0.55), 2.50, (475, 420))
    for prefix, obj, other in (('f', full_obj, mobj), ('m', mobj, full_obj)):
        show(obj, other)
        copies = row_copies(obj)
        obj.hide_render = True
        set_lights(lights, row=True)
        p2[f'{prefix}_row'] = render_panel(
            f'{prefix}_row', (-1.4, -4.2, 1.40), (0.0, 0.0, 0.52), 6.15, (950, 470))
        obj.hide_render = False
        for c in copies:
            bpy.data.objects.remove(c, do_unlink=True)
    sheet2(p2)
    sheet3(p2)
    print(json.dumps(audit))


if __name__ == '__main__':
    build()
