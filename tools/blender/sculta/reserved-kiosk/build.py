import bpy as b, math, json, subprocess, sys
from pathlib import Path
from mathutils import Vector
from math import sin,cos,atan2,pi
root=Path(__file__).resolve().parent
tier=sys.argv[-1]
full=tier=='full'
out=root.parents[3]/'assets/library/reserved-kiosk'/tier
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
# Tactile accents and a separate stainless service panel.
nickel=mat('satin nickel',(.32,.36,.40),.81,.25)
top=panel(0,249,0,0)
top(0,912,4,719,235,9,steel,3)
top(0,912,9,706,222,0,(0,0,1536,464))
top(0,729,12,719,130,25,rub,6)
top(0,737,25,680,71,4,steel,2)
top(0,737,28,669,61,0,(0,464,1536,104))
top(0,681,24,164,12,3,steel)
top(0,681,27,82,5,3,mint)
face=panel(0,324,485,atan2(150,330))
face(0,0,4,718,360,10,blue,4)
face(0,0,11,540,346,12,rub,5)
face(0,0,17,519,332,2,nickel,1)
face(0,0,18.5,512,326,2,rub,1)
face(0,0,20,507,321,0,(0,568,1100,720))
for side in (-1,1):
    face(313*side,0,10,2,338,2,steel,0)
    face(295*side,138,11,35,12,4,mint)
    if full:
        for k in range(9):face(side*294,109-6*k,10,25,2.5,1,rub,0)
face(-293,-110,12,29,31,8,amber,3)
face(-293,-110,17,19,19,4,rub,2)
# Cancel key and side-mounted printed guidance.
face(-295,-66,11,52,30,0,(1024,1288+124,512,124))
face(293,-68,11,35,124,0,(1100,1144,144,144))
desk=panel(0,483,253,atan2(168,134))
desk(0,0,4,716,213,9,steel,3)
def label(i): return (i%3*512,1288+i//3*124,512,124)
for x,w,i in [(-244,148,0),(-34,208,1)]:
    desk(x,61,10,w,36,0,label(i))
    desk(x,-7,14,w+14,65,19,rub,6)
    desk(x,-12,25,w,12,5,steel)
    desk(x,-10,28,w-10,8,3,rub)
    desk(x,19,25,w-5,5,4,amber)
    desk(x,-36,30,w+6,7,37,rub,2)
    desk(x,-64,11,35,6,4,mint)
    for side in (-1,1):
        desk(x+side*(w/2+4),-8,32,6,57,19,nickel,2)
    if full:
        for k in range(-3,4):desk(x+k*10,-30,46,4,6,6,steel,1)
desk(139,-3,11,105,147,6,nickel,2)
for u in (86,192):desk(u,-4,21,4,142,25,rub,1)
for j in range(4):
    for i in range(3):
        u,v=109+i*31,46-j*32
        desk(u,v,18,29,29,11,rub,3)
        desk(u,v,24,24,24,0,(1100+i*144,568+j*144,144,144))
desk(265,70,10,108,27,0,label(2))
# Elliptical coin funnel with a rolled lip, gold witness line and dark throat.
a=atan2(168,134)
verts=[];faces=[]
N=48 if full else 24
for k,(rx,ry,h) in enumerate([(75,63,9),(76,64,30),(75,63,33),(73,58,33),(71,56,31),(41,26,13),(4,3,12)]):
    for i in range(N):
        u=rx*cos(2*pi*i/N);v=ry*sin(2*pi*i/N)-12
        verts.append(pos(271+u,483-v*sin(a)+h*cos(a),253+v*cos(a)+h*sin(a)))
        if k:
            q=(k-1)*N+i;l=(k-1)*N+(i+1)%N
            faces.append((q,l,l+N,q+N))
faces.append(tuple(range(6*N,7*N)))
mesh=b.data.meshes.new('coin');mesh.from_pydata(verts,[],faces)
o=b.data.objects.new('coin',mesh);b.context.collection.objects.link(o)
for m in [rub,amber,steel]:mesh.materials.append(m)
for f in mesh.polygons:f.material_index=[0,2,1,0,0,0,0][f.index//N];f.use_smooth=True
bottom=panel(0,567,0,0)
# Separate ticket chute and cash outlet. Positive offset faces passenger.
for x,w,i in [(-218,226,3),(12,196,4)]:
    bottom(x,163,1,w*.70,34,0,label(i))
    bottom(x,95,-67,w-2,90,46,rub,4)
    bottom(x,121,-24,w-12,36,44,rub,3)
    bottom(x,103,-13,w-24,4,28,nickel)
    bottom(x,142,3,w-4,6,6,amber)
    bottom(x,95,-38,w-30,5,18,steel)
    lip=44 if i==3 else 25
    bottom(x,53,(lip-42)/2,w-4,7,lip+42,steel,2)
    bottom(x,60,lip,w-4,15,6,nickel,2)
    for side in (-1,1):
        bottom(x+side*(w/2-6),73,lip/2,7,39,lip+3,steel,2)
    if full:
        for j in range(-6,7):bottom(x+j*13,57,lip/2,3,2,lip-4,rub,0)
    bottom(x-w*.42,162,3,17,7,4,mint)
# Right service hatch with a recessed return cup and a contactless pad.
bottom(237,99,1,221,167,2,rub,1)
bottom(237,99,3,217,163,3,steel,1)
bottom(196,108,7,99,126,8,nickel,3)
bottom(196,115,12,87,93,6,rub,3)
bottom(196,92,20,78,38,14,rub,4)
bottom(196,75,24,85,7,38,steel,2)
bottom(196,122,17,72,4,4,amber)
bottom(297,113,8,77,115,9,rub,3)
bottom(297,115,14,68,98,0,(1244,1144,144,144))
bottom(297,53,10,33,5,6,mint)
bottom(0,22,2,703,8,3,nickel)
bottom(0,11,2,705,9,4,steel)
for x in (-344,-96,119,351):bottom(x,104,1,2,154,2,nickel,0)
if full:
    for x in (-337,-98,120,345):
        for z in (38,176):
            b.ops.mesh.primitive_cylinder_add(vertices=10,radius=.0035,depth=.002,location=pos(x,569,z),rotation=(pi/2,0,0))
            b.context.object.data.materials.append(nickel)
for s in [-1,1]:
    box('reveal',s*361,230,513,5,1025,42,rub,0)
    box('foot',s*440,557,16,151,25,4,rub)
    if full:
        for k in range(11):box('vent',s*441,250,548+k*6,83,2.1,2,rub,0)
b.ops.object.select_all(action='SELECT')
b.context.view_layer.objects.active=b.data.objects['console']
if full:
    tex.image.pack()
    b.ops.wm.save_as_mainfile(filepath=str(root/'master.blend'))
b.ops.object.convert(target='MESH')
b.ops.object.join()
o=b.context.object
o.name='reserved-seat'
b.context.scene.cursor.location=(0,0,0)
b.ops.object.origin_set(type='ORIGIN_CURSOR')

file=out/'reserved.glb'
b.ops.export_scene.gltf(filepath=str(file),export_format='GLB',export_yup=True,export_image_format='AUTO')
o.data.calc_loop_triangles()
info=dict(tier=tier,file=file.name,bytes=file.stat().st_size,triangles=len(o.data.loop_triangles),dimensions_mm=[round(o.dimensions[k]*1000) for k in (0,2,1)],front='+Z',anchor='back bottom centre',materials=len(o.data.materials))
(out/'manifest.json').write_text(json.dumps(info,indent=2)+'\n')
print(info)
