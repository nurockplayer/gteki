import bpy as b, math, json, subprocess, sys
from pathlib import Path
from mathutils import Vector
from math import sin,cos,atan2,pi
root=Path(__file__).resolve().parent
tier=sys.argv[-1]
full=tier=='full'
out=root.parents[3]/'assets/library/coin-locker'/tier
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
tag=mat('key fob',(.59,.77,.32))
front=panel(0,0,0,0)
box('recessed shoe',0,262,43,1480,86,510,rub,4)
box('dark reveals',0,554,980,1494,1790,10,rub,2)
box('sign rim',0,562,1941,1494,132,30,steel,3)
front(0,1940,579,1450,119,0,(0,0,1536,164))
def cylinder(name,x,d,z,r,t,m):
    b.ops.mesh.primitive_cylinder_add(vertices=16 if full else 8,radius=r*.001,depth=t*.001,location=pos(x,d,z),rotation=(pi/2,0,0))
    o=b.context.object;o.name=name;o.data.materials.append(m)
for i in range(20):
    x=(i%4-1.5)*372;z=1692-i//4*356
    box('door %02d'%(i+1),x-22,569,z,324,352,21,door,2)
    box('lock rail',x+163,568,z,42,352,22,steel,1)
    box('lock face',x+163,583,z+20,36,212,9,rub,1)
    box('coin bezel',x+163,589,z+81,19,59,5,steel,1)
    box('coin slot',x+163,592,z+81,5,43,2,rub,0)
    box('turn',x+163,589,z+26,32,23,3,amber,0)
    box('handle mount',x+113,591,z+12,24,62,27,steel,3)
    box('paddle',x+124,605,z+12,37,72,9,steel,3)
    cylinder('barrel',x+163,593,z-33,15,13,steel)
    cylinder('keyhole',x+163,601,z-33,6,4,rub)
    if i not in (2,5,9,15):
        box('key',x+163,611,z-48,6,36,9,steel,1)
        box('fob',x+163,613,z-84,22,44,6,tag,3)
    front(x-124,z+144,581,94,32,0,(i%5*290,180+i//5*102,286,98))
    if i in (0,7):front(x-28,z+5,581,237,157,0,(0,1010,740,500))
    if i in (4,6):front(x-29,z+28,581,227,126,0,(0,600,700,390))
    if i//4==1:front(x-23,z-149,581,141,42,0,(710,600,810,205))
b.ops.object.select_all(action='SELECT')
b.context.view_layer.objects.active=b.data.objects['console']
if full:
    tex.image.pack()
    b.ops.wm.save_as_mainfile(filepath=str(root/'master.blend'))
b.ops.object.convert(target='MESH')
b.ops.object.join()
o=b.context.object
o.name='coin-locker'
b.context.scene.cursor.location=(0,0,0)
b.ops.object.origin_set(type='ORIGIN_CURSOR')

file=out/'coin-locker.glb'
b.ops.export_scene.gltf(filepath=str(file),export_format='GLB',export_yup=True,export_image_format='AUTO')
o.data.calc_loop_triangles()
info=dict(tier=tier,file=file.name,bytes=file.stat().st_size,triangles=len(o.data.loop_triangles),dimensions_mm=[round(o.dimensions[k]*1000) for k in (0,2,1)],front='+Z',anchor='bottom back',materials=len(o.data.materials))
(out/'manifest.json').write_text(json.dumps(info,indent=2)+'\n')
print(info)
