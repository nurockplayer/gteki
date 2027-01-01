import bpy as b, math, json, subprocess, sys
from pathlib import Path
from mathutils import Vector
from math import sin,cos,atan2,pi
root=Path(__file__).resolve().parent
tier=sys.argv[-1]
full=tier=='full'
out=root.parents[3]/'assets/library/drink-bank'/tier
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
p.inputs['Emission Strength'].default_value=.38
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
cyan=mat('shelf',(.004,.35,.49),.08)
box('foot',0,350,27,946,54,676,rub,3)
box('lightbox',-35,611,1308,852,930,10,cyan)
front=panel(0,0,0,0)
def product(i,x,z):
    # Revolved silhouettes with a continuous printed front half.
    can=10<=i<20
    rings=[(0,32),(6,35),(13,34),(161,34),(168,32),(172,34)] if can else [(0,29),(8,34),(166,34),(179,32),(204,15),(211,15),(212,17),(232,17)]
    N=12 if full else 8
    verts=[pos(x+r*sin(2*pi*j/N-pi),669+r*cos(2*pi*j/N-pi),z+h) for h,r in rings for j in range(N)]
    faces=[];coords=[]
    for k in range(len(rings)-1):
        for j in range(N):
            a=k*N+j; q=k*N+(j+1)%N
            faces.append((a,q,q+N,a+N))
            for u,v in [(j,k),(j+1,k),(j+1,k+1),(j,k+1)]:
                U=min(1,max(0,2*u/N-.5));V=min(1,rings[v][0]/(161 if can else 166))
                coords.append(((i%10*150+4+142*U)/1536,1-(i//10*300+239-235*V)/1536))
    faces.append(tuple(range(len(verts)-N,len(verts))))
    me=b.data.meshes.new('wrap')
    me.from_pydata(verts,[],faces)
    uv=me.uv_layers.new()
    for idx,c in enumerate(coords):uv.data[idx].uv=c
    me.materials.append(art);me.materials.append(steel if can else b.data.materials['enamel'])
    for f in me.polygons:
        f.use_smooth=f.index<len(faces)-1
        if f.index>=(len(rings)-2)*N:f.material_index=1
    b.context.collection.objects.link(b.data.objects.new(f'sample {i}',me))
for row,z in enumerate([1467,1198,902]):
    box('rail',-35,672,z-30,854,60,118,b.data.materials['enamel'],3)
    box('light',-35,679,z+240 if row!=1 else z+193,847,9,55,steel,1)
    for j in range(10):
        i=row*10+j;x=-413+84*j
        product(i,x,z)
        front(x,z-14,733,71,26,0,(j*150,row*300+244,150,56))
        box('button',x,737,z-43,55,21,15,rub,7 if full else 3)
        box('lamp',x,745,z-43,13,6,2,mint,0)
front(-219,658,733,472,300,0,(0,915,800,620))
box('payment',100,746,671,112,185,28,rub,8)
front(100,705,761,96,61,0,(980,1200,540,330))
box('pad',100,762,625,72,65,9,blue,4)
box('LED',100,741,792,112,37,18,rub,3)
box('coin',332,744,731,194,94,24,rub,10)
box('lever',292,761,724,68,15,16,amber,4,.12)
box('slot',383,760,733,48,62,14,steel,6)
box('slit',383,769,733,5,42,4,rub)
box('pocket',-35,645,396,652,182,43,rub,7)
box('flap',-35,691,407,632,143,19,steel,6,.18)
front(-35,405,719,180,81,0,(980,920,540,260))
box('lip',-35,704,312,631,15,44,rub,3)
for i in range(36):box('vent',-262+15*i,733,91,8,41,2,rub,0)
b.ops.object.select_all(action='SELECT')
b.context.view_layer.objects.active=b.data.objects['console']
if full:
    tex.image.pack()
    b.ops.wm.save_as_mainfile(filepath=str(root/'master.blend'))
b.ops.object.convert(target='MESH')
b.ops.object.join()
o=b.context.object
o.name='drink-bank'
b.context.scene.cursor.location=(0,0,0)
b.ops.object.origin_set(type='ORIGIN_CURSOR')

file=out/'drink-bank.glb'
b.ops.export_scene.gltf(filepath=str(file),export_format='GLB',export_yup=True,export_image_format='AUTO')
o.data.calc_loop_triangles()
info=dict(tier=tier,file=file.name,bytes=file.stat().st_size,triangles=len(o.data.loop_triangles),dimensions_mm=[round(o.dimensions[k]*1000) for k in (0,2,1)],front='+Z',anchor='bottom back',materials=len(o.data.materials))
(out/'manifest.json').write_text(json.dumps(info,indent=2)+'\n')
print(info)
