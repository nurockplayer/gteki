"""Isolated PAL rack study. Run from Blender with factory startup."""
import json
from math import cos, sin, pi, radians
from pathlib import Path
import struct
import subprocess
import sys

import bmesh
import bpy
from mathutils import Vector

HERE = Path(__file__).resolve().parent
OUT = HERE.parents[3] / '.qa' / 'pal-k2'
assert OUT.resolve() == OUT
OUT.mkdir(parents=True, exist_ok=True)
sys.dont_write_bytecode = True
sys.path.insert(0, str(HERE))
from hardware import frame
from cloth import CUTS, garment

scene = bpy.context.scene


def srgb(hex_code):
    return tuple(v/255 for v in bytes.fromhex(hex_code)) + (1.,)


def finish(name, metal, rough):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    tree = mat.node_tree
    shader = tree.nodes.get('Principled BSDF')
    shader.inputs['Metallic'].default_value = metal
    shader.inputs['Roughness'].default_value = rough
    colour = tree.nodes.new('ShaderNodeVertexColor')
    colour.layer_name = 'Palette'
    tree.links.new(colour.outputs['Color'], shader.inputs['Base Color'])
    return mat


class Model:
    def __init__(self):
        self.verts, self.faces, self.colours, self.surfaces = [], [], [], []

    def add(self, verts, faces, colour, material='cloth', smooth=False):
        offset = len(self.verts)
        self.verts.extend(verts)
        self.faces.extend([[offset+i for i in f] for f in faces])
        self.surfaces.extend([(material, smooth)]*len(faces))
        if isinstance(colour, str):
            self.colours.extend([srgb(colour)]*len(verts))
        else:
            self.colours.extend(colour)

    def make(self, name):
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(self.verts, [], self.faces)
        assert not mesh.validate(verbose=True)
        materials = {'chrome': (.87,.22), 'satin': (0,.44), 'cloth': (0,.86)}
        for key in dict.fromkeys(k for k,_ in self.surfaces):
            mesh.materials.append(finish(key, *materials[key]))
        indexes = {k:i for i,k in enumerate(dict.fromkeys(k for k,_ in self.surfaces))}
        for f, (key, smooth) in zip(mesh.polygons, self.surfaces):
            f.material_index = indexes[key]
            f.use_smooth = smooth
        bm = bmesh.new()
        bm.from_mesh(mesh)
        bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
        assert all(e.is_manifold and e.is_contiguous for e in bm.edges)
        for edge in bm.edges:
            edge.smooth = edge.calc_face_angle() < radians(58)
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


def export(obj, name):
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    path = OUT / (name+'.glb')
    bpy.ops.export_scene.gltf(filepath=str(path), use_selection=True, export_format='GLB',
                              export_animations=False, export_cameras=False, export_lights=False)
    with path.open('rb') as f:
        f.seek(12)
        length, kind = struct.unpack('<I4s', f.read(8))
        doc = json.loads(f.read(length))
    prims = doc['meshes'][0]['primitives']
    assert len(doc['meshes']) == 1 and all('COLOR_0' in p['attributes'] for p in prims)
    tris = sum(doc['accessors'][p['indices']]['count'] for p in prims)//3
    assert tris == len(obj.data.loop_triangles)
    bounds = [doc['accessors'][p['attributes']['POSITION']] for p in prims]
    size = [round(max(b['max'][i] for b in bounds)-min(b['min'][i] for b in bounds),6)
            for i in (0,2,1)]
    return dict(bytes=path.stat().st_size, triangles=tris, materials=len(doc['materials']),
                primitives=len(prims), length_depth_height_m=size, nonmanifold_edges=0,
                degenerate_triangles=0)


def baseline():
    """Local geometry reproduction of the first rack in 3892174a3, rng(2712)."""
    m = Model()
    metal = '899599'
    def shape(x,z,w,h,d,colour,rod=False,yaw=0,along=False):
        profile = ([(cos(i*pi/8),sin(i*pi/8)) for i in range(16)] if rod else
                   [(-1,-1),(1,-1),(1,1),(-1,1)])
        points = []
        for level in (-h/2,h/2):
            for u,v in profile:
                a,b = u*w/2,v*d/2
                points.append((x+level,b,z-a) if along else
                              (x+a*cos(yaw)-b*sin(yaw),b*cos(yaw)+a*sin(yaw),z+level))
        n = len(profile)
        faces = [list(range(n)),list(range(n,n*2))]
        faces += [(i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n)]
        m.add(points, faces, colour, 'chrome' if colour == metal else 'cloth', rod)
    for x in (-.72,.72):
        shape(x,.74,.046,1.48,.046,metal,True)
        shape(x,.06,.08,.09,.58,metal)
    shape(0,1.48,.046,1.5,.046,metal,True,along=True)
    heights = [.835050,.740841,.721011,.877604,.798422,.780804,.760588,.885367,.683678,.886306,.588984]
    for j,h in enumerate(heights):
        x = (j-5)*.123
        shape(x,1.42,.02,.14,.02,metal,True)
        shape(x,1.35-h/2,.089,h,.44,['374057','ad5c43','e5c897','47655f'][j%4],yaw=.18)
    return m.make('K1 local reproduction')


def studio():
    for o in scene.objects:
        o.hide_render = True
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = 3
    scene.cycles.max_bounces = 3
    scene.cycles.use_denoising = True
    scene.cycles.denoiser = 'OPENIMAGEDENOISE'
    scene.cycles.denoising_use_gpu = False
    scene.render.resolution_x, scene.render.resolution_y = 900, 810
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = 'PNG'
    scene.view_settings.look = 'AgX - Medium High Contrast'
    scene.world.node_tree.nodes.get('Background').inputs[0].default_value = (.50,.58,.71,1)
    bpy.ops.mesh.primitive_plane_add(size=200)
    mat = bpy.data.materials.new('Warm limestone')
    mat.use_nodes = True
    mat.node_tree.nodes.get("Principled BSDF").inputs[0].default_value = (.31,.277,.24,1)
    scene.view_settings.exposure = -.55
    bpy.context.object.data.materials.append(mat)
    for xyz, power, size, colour in [((-3,-2,4.5),400,3,(1,.88,.73)),
                                     ((1.5,1.8,3.3),320,2,(.86,.92,1)),
                                     ((-2,2,2),100,1,(1,.93,.8))]:
        bpy.ops.object.light_add(type='AREA',location=xyz)
        light = bpy.context.object
        light.data.energy, light.data.size, light.data.color = power, size, colour
        light.rotation_euler = (Vector((0,0,.8))-light.location).to_track_quat('-Z','Y').to_euler()
    bpy.ops.object.camera_add()
    scene.camera = bpy.context.object
    scene.camera.data.lens = 31


def render(obj, label, views=('near','street')):
    cam = scene.camera
    for view in views:
        near = view == 'near'
        cam.location = (-1.73,-1.40,1.38) if near else (-3.93,-3.07,1.51)
        target = Vector((-.13 if near else 0,0,.756))
        cam.rotation_euler = (target-cam.location).to_track_quat('-Z','Y').to_euler()
        scene.render.filepath = str(OUT / f'{label}-{view}.png')
        bpy.ops.render.render(write_still=True)
    obj.hide_render = True


def build():
    studio()
    audit = dict(blender=bpy.app.version_string,
                 sculta=subprocess.check_output(['sculta','--version'], text=True).strip(),
                 origin='floor centre, length X, coat toward -X, glTF Y up',
                 ground='Z=0 in Blender', cameras_m=[[-1.73,-1.40,1.38],[-3.93,-3.07,1.51]],
                 k1='Local box reproduction only, south-pal.ts at 3892174a3')
    models = {}
    for tier in ('full','mobile'):
        mobile = tier == 'mobile'
        model = Model()
        metrics = frame(model, OUT, mobile)
        first_cloth = len(model.verts)
        for i in range(len(CUTS)):
            length = garment(model,i,mobile)
            if i == 0:
                metrics['coat_shoulder_to_hem_m'] = round(length,5)
        obj = model.make('Vintage rack '+tier)
        metrics.update(export(obj,tier))
        metrics['hem_min_m'] = round(min(v[2] for v in model.verts[first_cloth:]),5)
        audit[tier] = metrics
        obj.hide_render = True
        models[tier] = obj
    (OUT/'audit.json').write_text(json.dumps(audit,indent=2)+'\n')
    for tier,obj in models.items():
        obj.hide_render = False
        render(obj,tier)
    render(baseline(),'k1-local-reproduction')
    print(json.dumps(audit))


if __name__ == '__main__':
    build()
