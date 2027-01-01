import bpy as b, math, json, subprocess, sys
from pathlib import Path
from mathutils import Vector
from math import sin,cos,atan2,pi
root=Path(__file__).resolve().parent
tier=sys.argv[-1]
full=tier=='full'
out=root.parents[3]/'assets/library/fare-adjustment'/tier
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

box('toe',0,188,67,596,134,374,rub,4)
box('service panel',0,446,426,614,580,42,door,6)
box('console',0,494,927,626,428,142,door,9)
box('lamp rim',0,444,1620,620,204,60,steel,6)
front(0,1620,475,596,178,0,(0,0,1536,425))
screen=panel(0,497,1326,.34)
screen(0,0,-47,611,412,95,blue,6)
screen(0,0,7,499,334,22,rub,9)
screen(0,0,20,470,302,0,(0,620,1024,640))
box('ledge',0,565,730,628,38,111,steel,5)
for i in range(4):
    x=-201+i%2*192
    z=1001-i//2*172
    front(x,z+56,568,152,42,0,(1040,620+i*150,496,138))
    box('yellow bezel',x,579,z,163,61,34,amber,5)
    box('opening',x,597,z,146,41,6,rub,2)
    box('feed',x,601,z-12,137,7,10,steel)
    box('status',x+67,570,z+56,12,9,6,mint)
box('reader',198,585,983,175,175,56,steel,7)
front(198,991,615,145,75,0,(0,1290,500,246))
cylinder('cancel',206,572,837,24,20,rub)
cylinder('red',206,584,837,18,8,mat('stop',(.78,.035,.021)))
for k in range(9):box('speaker',114+k*12,568,1095,6,27,5,rub)
b.ops.object.select_all(action='SELECT')
b.context.view_layer.objects.active=b.data.objects['console']
if full:
    tex.image.pack()
    b.ops.wm.save_as_mainfile(filepath=str(root/'master.blend'))
b.ops.object.convert(target='MESH')
b.ops.object.join()
o=b.context.object
o.name='fare-adjustment'
b.context.scene.cursor.location=(0,0,0)
b.ops.object.origin_set(type='ORIGIN_CURSOR')

file=out/'fare-adjustment.glb'
b.ops.export_scene.gltf(filepath=str(file),export_format='GLB',export_yup=True,export_image_format='AUTO')
o.data.calc_loop_triangles()
info=dict(tier=tier,file=file.name,bytes=file.stat().st_size,triangles=len(o.data.loop_triangles),dimensions_mm=[round(o.dimensions[k]*1000) for k in (0,2,1)],front='+Z',anchor='bottom back',materials=len(o.data.materials))
(out/'manifest.json').write_text(json.dumps(info,indent=2)+'\n')
print(info)
