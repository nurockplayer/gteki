import bpy as b, math, json, subprocess, sys
from pathlib import Path
from mathutils import Vector
from math import sin,cos,atan2,pi
root=Path(__file__).resolve().parent
ic='ic' in sys.argv
tier=sys.argv[-1]
full=tier=='full'
out=root.parents[3]/'assets/library/fare-gate'/tier
if ic:out=out/'ic'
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
tex.image=b.data.images.load(str((root/'ic' if ic else root)/(tier+'.png')))
p=n.nodes.get('Principled BSDF')
for key in ['Base Color','Emission Color']: n.links.new(tex.outputs[0],p.inputs[key])
p.inputs['Emission Strength'].default_value=.72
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
box('plinth',0,0,31,300,62,1090,rub,6)
leaf=mat('folded wing',(.016,.34,.091),.18,.3)
for side in [-1,1]:
    x=side*169
    for z,h in [(239,315),(554,307),(790,155)]:
        box('brushed cover',x,0,z,6,h,1164,steel,2)
    box('seam',x+side*4,0,395,2,4,1160,rub,0)
    box('wing gasket',x+side*4,side*393,553,4,313,349,rub,2)
    box('retracted wing',x+side*6,side*393,553,4,289,326,leaf,2)
    if full:
        for k in range(9):box('intake',x+side*4,-side*397,155+k*9,2,4,175,rub,0)
# Paired readers use the same art at either end.
for sign in [1,-1]:
    old=set(b.context.scene.objects)
    front=panel(-34,650,0,0)
    front(0,597,2,217,240,6,rub,3)
    front(0,597,6,193,208,0,(0,0,768,768))
    front(0,332,2,142,142,0,(768,0,768,768))
    front(0,183,3,108,8,4,steel,1)
    for radius,height,m in [(113,974,steel),(107,977,rub)]:
        b.ops.mesh.primitive_cylinder_add(vertices=48 if full else 24,radius=radius*.001,depth=.006,location=pos(-34,358,height))
        b.context.object.data.materials.append(m)
        finish(b.context.object,1)
    panel(-34,358,981,pi/2)(0,0,0,193,193,0,(0,768,768,768))
    if not ic:
        ticket=panel(-34,559,951,atan2(47,29))
        ticket(0,0,6,197,62,15,amber,5)
        ticket(0,0,15,168,30,7,rub,2)
        ticket(0,3,19,143,5,2,steel,0)
    if sign<0:
        from mathutils import Matrix
        b.context.view_layer.update()
        for obj in set(b.context.scene.objects)-old:
            obj.matrix_world=Matrix.Rotation(pi,4,'Z') @ obj.matrix_world
if ic:
    sys.path.insert(0,str(root/'ic'))
    import finish as skin
    skin.apply(b)
b.ops.object.select_all(action='SELECT')
b.context.view_layer.objects.active=b.data.objects['console']
if full and not ic:
    tex.image.pack()
    b.ops.wm.save_as_mainfile(filepath=str(root/'master.blend'))
b.ops.object.convert(target='MESH')
b.ops.object.join()
o=b.context.object
o.name='fare-gate'
b.context.scene.cursor.location=(0,0,0)
b.ops.object.origin_set(type='ORIGIN_CURSOR')

file=out/'fare-gate.glb'
b.ops.export_scene.gltf(filepath=str(file),export_format='GLB',export_yup=True,export_image_format='AUTO')
o.data.calc_loop_triangles()
info=dict(tier=tier,file=file.name,bytes=file.stat().st_size,triangles=len(o.data.loop_triangles),dimensions_mm=[round(o.dimensions[k]*1000) for k in (0,2,1)],front='+Z',anchor='bottom centre',materials=len(o.data.materials))
(out/'manifest.json').write_text(json.dumps(info,indent=2)+'\n')
print(info)
