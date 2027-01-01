import bpy as b, math, json, subprocess, sys
from pathlib import Path
from mathutils import Vector
from math import sin,cos,atan2,pi
root=Path(__file__).resolve().parent
tier=sys.argv[-1]
full=tier=='full'
out=root.parents[3]/'assets/library/local-ticket'/tier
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
p.inputs['Emission Strength'].default_value=.14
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
def label(i):return (1024,i*240,512,240)
top=panel(0,95,0,0)
top(0,819,3,466,356,6,steel,3)
top(0,819,7,457,348,0,(0,0,1024,768))
top(0,662,10,132,36,8,rub,3)
top(0,662,15,112,31,0,label(5))
face=panel(0,235,465,atan2(280,326))
face(0,0,6,406,358,15,steel,6)
face(0,0,15,390,342,12,rub,5)
face(0,0,22,365,298,0,(0,768,1024,768))
for s in [-1,1]:
    face(s*227,0,1,2,412,2,steel,0)
    if full:
        for j in range(8):face(s*211,j*6,2,15,2,2,rub,0)
a=atan2(178,132)
desk=panel(0,464,236,a)
desk(-154,42,8,139,60,18,steel,4)
desk(-133,42,18,82,41,0,label(4))
desk(-201,42,19,30,30,9,mat('stop',(.76,.035,.012)),6)
desk(-151,-68,2,101,41,0,label(0))
desk(4,36,13,152,81,30,rub,6)
desk(4,34,29,131,13,4,steel)
desk(4,44,30,105,5,4,mint)
desk(4,-35,3,86,38,0,label(2))
desk(161,-68,3,93,42,0,label(3))
verts=[];faces=[]
N=48 if full else 24
for k,(rx,ry,h) in enumerate([(75,63,9),(76,64,30),(75,63,33),(73,58,33),(71,56,31),(41,26,13),(4,3,12)]):
    for i in range(N):
        u=rx*cos(2*pi*i/N);v=ry*sin(2*pi*i/N)+26
        verts.append(pos(161+u*.91,464-v*sin(a)+h*cos(a),236+v*cos(a)+h*sin(a)))
        if k:
            q=(k-1)*N+i;l=(k-1)*N+(i+1)%N
            faces.append((q,l,l+N,q+N))
faces.append(tuple(range(6*N,7*N)))
mesh=b.data.meshes.new('coin');mesh.from_pydata(verts,[],faces)
o=b.data.objects.new('coin',mesh);b.context.collection.objects.link(o)
for m in [rub,amber,steel]:mesh.materials.append(m)
for f in mesh.polygons:f.material_index=[0,2,1,0,0,0,0][f.index//N];f.use_smooth=True
front=panel(0,553,0,0)
for x,z,w,h,trim in [(-153,113,133,55,amber),(6,81,138,79,steel)]:
    front(x,z,-68,w,h,9,rub,0)
    for s in [-1,1]:
        front(x+s*(w/2+4),z,4,9,h+16,11,trim,2)
        front(x,z+s*(h/2+4),4,w,9,11,trim,2)
    front(x,z-h/2+2,-30,w,4,65,steel,0)
front(6,145,2,78,33,0,label(1))
front(-69,17,24,321,25,47,steel,5)
front(-69,32,47,322,24,6,steel,2)
for x in [-227,89]:front(x,32,24,6,23,47,steel)
front(164,86,2,134,139,5,steel,3)
front(164,86,6,116,121,6,rub,3)
for i in range(12):front(164+(i%3-1)*34,125-i//3*26,11,29,20,8,steel if i!=11 else mint,2)
b.ops.object.select_all(action='SELECT')
b.context.view_layer.objects.active=b.data.objects['console']
if full:
    tex.image.pack()
    b.ops.wm.save_as_mainfile(filepath=str(root/'master.blend'))
b.ops.object.convert(target='MESH')
b.ops.object.join()
o=b.context.object
o.name='local-ticket'
b.context.scene.cursor.location=(0,0,0)
b.ops.object.origin_set(type='ORIGIN_CURSOR')

file=out/'local-ticket.glb'
b.ops.export_scene.gltf(filepath=str(file),export_format='GLB',export_yup=True,export_image_format='AUTO')
o.data.calc_loop_triangles()
info=dict(tier=tier,file=file.name,bytes=file.stat().st_size,triangles=len(o.data.loop_triangles),dimensions_mm=[round(o.dimensions[k]*1000) for k in (0,2,1)],front='+Z',anchor='back bottom centre',materials=len(o.data.materials))
(out/'manifest.json').write_text(json.dumps(info,indent=2)+'\n')
print(info)
