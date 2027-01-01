import bpy as b, math, json, subprocess, sys
from pathlib import Path
from mathutils import Vector
from math import sin,cos,atan2,pi
root=Path(__file__).resolve().parent
tier=sys.argv[-1]
full=tier=='full'
out=root.parents[3]/'assets/library/staff-window'/tier
out.mkdir(parents=True,exist_ok=True)
b.ops.wm.read_factory_settings(use_empty=True)
b.ops.import_scene.gltf(filepath=str(root/'body.glb'))
def mat(name,col,met=0,rough=.36):
    m=b.data.materials.new(name)
    m.use_nodes=True
    p=m.node_tree.nodes.get('Principled BSDF')
    p.inputs['Base Color'].default_value=(*col,1)
    p.inputs['Metallic'].default_value=met
    p.inputs['Roughness'].default_value=rough
    return m
rub=mat('graphite',(.012,.018,.025),.18,.32)
steel=mat('brushed',(.51,.55,.58),.64,.36)
blue=mat('slate',(.15,.22,.37),.32,.28)
amber=mat('edge',(1,.65,.02),.15)
mint=mat('indicator',(.04,.92,.56))
art=mat('graphics',(1,1,1),0,.44)
n=art.node_tree
tex=n.nodes.new('ShaderNodeTexImage')
tex.image=b.data.images.load(str(root/(tier+'.png')))
p=n.nodes.get('Principled BSDF')
for key in ['Base Color','Emission Color']: n.links.new(tex.outputs[0],p.inputs[key])
p.inputs['Emission Strength'].default_value=.22
def finish(o,r):
    if r:
        m=o.modifiers.new('edge','BEVEL')
        m.width=r/1000
        m.segments=2 if full and r>=2 else 1
        m.harden_normals=True
        o.modifiers.new('normals','WEIGHTED_NORMAL')
for o in b.context.scene.objects: finish(o,3)
def pos(x,d,z):return Vector((x*.001,-d*.001,z*.001))
def box(name,x,d,z,w,h,t,m,r=1,a=0):
    b.ops.mesh.primitive_cube_add(size=1,location=pos(x,d,z))
    o=b.context.object
    o.name=name
    o.dimensions=(w*.001,t*.001,h*.001)
    b.ops.object.transform_apply(location=False,rotation=False,scale=True)
    o.rotation_euler.x=-a
    o.data.materials.append(m)
    finish(o,r)
    return o
def panel(x,d,z,a):
    def put(u,v,off,w,h,t,m,r=1,name='trim'):
        D=d-v*sin(a)+off*cos(a)
        Z=z+v*cos(a)+off*sin(a)
        if isinstance(m,tuple):
            X,Y,W,H=m
            mesh=b.data.meshes.new('print')
            mesh.from_pydata([pos(x+u+i*w/2,D-j*h*sin(a)/2,Z+j*h*cos(a)/2) for i,j in [(-1,-1),(1,-1),(1,1),(-1,1)]],[],[(0,1,2,3)])
            uv=mesh.uv_layers.new()
            for k,(i,j) in enumerate([(0,1),(1,1),(1,0),(0,0)]):
                uv.data[k].uv=((X+2+i*(W-4))/1536,1-(Y+2+j*(H-4))/1536)
            o=b.data.objects.new('art',mesh)
            b.context.collection.objects.link(o)
            mesh.materials.append(art)
        else: box(name,x+u,D,Z,w,h,t,m,r,a)
    return put
door=b.data.materials['enamel']
front=panel(0,0,0,0)
def cylinder(name,x,d,z,r,t,m):
    b.ops.mesh.primitive_cylinder_add(vertices=16 if full else 8,radius=r*.001,depth=t*.001,location=pos(x,d,z),rotation=(pi/2,0,0))
    o=b.context.object;o.name=name;o.data.materials.append(m)

box('plinth',0,54,40,2080,80,60,rub)
box('counter lip',0,136,986,2110,72,256,steel,8)
box('counter inlay',0,170,1025,1980,6,175,rub)
for e in [-1,1]:
    box('jamb',e*1001,58,1605,104,1680,100,steel,5)
    box('channel',e*946,51,1613,11,1160,42,rub)
    box('glazing foot',e*598,54,1050,704,52,41,steel,3)
box('fascia',0,102,2440,2110,461,116,steel,6)
front(0,2440,162,2054,410,0,(0,0,1536,305))
box('worklight',0,75,2199,1870,18,90,mat('light',(1,.93,.73)),3)
for e in [-1,1]:
    box('aperture side',e*240,56,1109,16,167,45,steel,3)
    box('tray rim',e*212,163,1045,9,32,184,steel,2)
box('aperture top',0,56,1190,490,17,45,steel,3)
box('tray',0,164,1034,420,10,180,steel,3)
box('tray lip',0,255,1042,430,20,10,steel,2)
box('notice frame',-691,51,1371,359,463,12,steel,2)
front(-691,1371,59,350,450,0,(0,620,681,881))
box('intercom',737,75,1260,183,315,56,steel,8)
front(737,1260,105,168,300,0,(712,620,489,881))
cylinder('bell',737,112,1261,43,17,rub)
cylinder('push',737,123,1261,33,12,steel)
cylinder('ring',298,61,1485,103,41,steel)
cylinder('grille',298,84,1485,89,9,rub)
for i in range(-5,6):
    box('louvre',298,91,1485+i*14,2*(82**2-(14*i)**2)**.5,6,5,steel)
b.ops.object.select_all(action='SELECT')
b.context.view_layer.objects.active=b.data.objects['console']
if full:
    tex.image.pack()
    b.ops.wm.save_as_mainfile(filepath=str(root/'master.blend'))
b.ops.object.convert(target='MESH')
b.ops.object.join()
o=b.context.object
o.name='staff-window'
b.context.scene.cursor.location=(0,0,0)
b.ops.object.origin_set(type='ORIGIN_CURSOR')

file=out/'staff-window.glb'
b.ops.export_scene.gltf(filepath=str(file),export_format='GLB',export_yup=True,export_image_format='AUTO')
o.data.calc_loop_triangles()
info=dict(tier=tier,file=file.name,bytes=file.stat().st_size,triangles=len(o.data.loop_triangles),dimensions_mm=[round(o.dimensions[k]*1000) for k in (0,2,1)],front='+Z',anchor='bottom back',materials=len(o.data.materials))
(out/'manifest.json').write_text(json.dumps(info,indent=2)+'\n')
print(info)
