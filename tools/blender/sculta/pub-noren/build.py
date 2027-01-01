# SPDX-License-Identifier: Apache-2.0
# SPDX-FileCopyrightText: GTEki contributors
"""Original short noren and lantern, metres, floor origin at the door. Blender -Y faces the street."""
import bpy, bmesh
import json, os, math, subprocess, time, struct, hashlib
from math import pi, sin, cos, sqrt
from pathlib import Path
from mathutils import Matrix, Vector
HERE=Path(__file__).resolve().parent
OUT=Path(os.environ.get('OUT','.qa/pal-k7-noren')).resolve()
OUT.mkdir(exist_ok=True,parents=True)
LANTERN=(-1.17,-.32,2.)
SHEET=.0026

def mesh(name,verts,faces,uv,mat,smooth):
    me=bpy.data.meshes.new(name)
    me.from_pydata(verts,[],faces)
    assert not me.validate(),name
    me.update()
    ob=bpy.data.objects.new(name,me)
    bpy.context.collection.objects.link(ob)
    me.materials.append(mat)
    tex=me.uv_layers.new(name='Print')
    for poly,coords,rounded in zip(me.polygons,uv,smooth,strict=True):
        poly.use_smooth=rounded
        for i,pair in zip(poly.loop_indices,coords,strict=True):tex.data[i].uv=pair
    bm=bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.recalc_face_normals(bm,faces=bm.faces[:])
    assert all(e.is_manifold for e in bm.edges),name
    assert bm.calc_volume(signed=True)>0,name
    bm.to_mesh(me)
    bm.free()
    me.update()
    return ob

def ink(name,low):
    mat=bpy.data.materials.new('pub_'+name)
    bsdf=mat.node_tree.nodes.get('Principled BSDF')
    image=mat.node_tree.nodes.new('ShaderNodeTexImage')
    image.image=bpy.data.images.load(str(OUT/(name+('-mobile' if low else '')+'.png')))
    image.image.pack()
    mat.node_tree.links.new(image.outputs['Color'],bsdf.inputs['Base Color'])
    bsdf.inputs['Roughness'].default_value=.9 if name=='noren' else .72
    if name=='chochin':
        mat.node_tree.links.new(image.outputs['Color'],bsdf.inputs['Emission Color'])
        bsdf.inputs['Emission Strength'].default_value=.39
    return mat

def cloth(k,mat,low):
    # Four curved leaves. Closed back and edge faces allow a view from inside.
    m,n=(10,4) if low else (20,7)
    spacing=.415
    vs=[];fs=[];tex=[];smooth=[]
    def point(u,v):
        x=spacing*(k-1.5)+.403*(u-.5)
        phase=.54*k
        x+=v**2*((k-1.5)*.011+.008*(u-.5)+.003*sin(2*pi*u+phase))
        curl=.013*sin(u*4*pi+phase)+.004*sin(8*pi*u-phase)
        y=-.132 + curl*(.2+.8*v) - (.024+.010*sin(k*2))*v*v
        z=2.442-.504*v+.009*(v**3)*cos(2*pi*u+phase)+.005*sin(k*2.1)*v
        return x,y,z
    uv=[]
    for side in (-1,1):
        for j in range(n+1):
            for i in range(m+1):
                u,v=i/m,j/n
                x,y,z=point(u,v)
                vs.append((x,y+side*SHEET/2,z))
                uv.append(((k+.005+.99*u)*.25,.997-v*.994))
    size=(m+1)*(n+1)
    def face(ids,curve=True):
        fs.append(ids);tex.append([uv[t] for t in ids]);smooth.append(curve)
    for j in range(n):
        for i in range(m):
            k0=j*(m+1)+i
            f=[k0,k0+m+1,k0+m+2,k0+1]
            face(f);face([a+size for a in reversed(f)])
    edges=[*range(m),*(j*(m+1)+m for j in range(n)),*range(size-1,size-m-1,-1),*(j*(m+1) for j in range(n,0,-1))]
    for a,b in zip(edges,edges[1:]+edges[:1]):face([a,b,b+size,a+size],False)
    return mesh('indigo-panel-'+str(k+1),vs,fs,tex,mat,smooth)

def loop(x,mat,low):
    # A U-fold with two sewn ends gathering the top edge around a cedar pole.
    steps=6 if low else 10
    points=[(-.137,2.429)]+[(-.132-.024*cos(pi*i/steps),2.50+.024*sin(pi*i/steps)) for i in range(steps+1)]+[(-.127,2.429)]
    inner=[(-.134,2.429)]+[(-.132-.021*cos(pi*i/steps),2.50+.021*sin(pi*i/steps)) for i in range(steps+1)]+[(-.130,2.429)]
    shape=points+inner[::-1]
    count=len(shape)
    vs=[(xx,y,z) for xx in (x-.03,x+.03) for y,z in shape]
    fs=[]
    for j in range(count):
        b=(j+1)%count
        fs.append((j,b,b+count,j+count))
    for j in range(len(points)-1):
        for base in [0,count]:fs.append((base+j,base+j+1,base+count-2-j,base+count-1-j))
    return mesh('hanging-tab',vs,fs,[[[.039,.96]]*4 for _ in fs],mat,[j<count for j in range(len(fs))])

def paper(mat,low):
    # Refer to the existing long profile in gallery-screen.ts. Alternating rings
    # form the slipped paper over a bamboo spiral. Three prints face the approaches.
    sides,ribs=(18,16) if low else (30,24)
    rows=ribs*2
    vs=[];fs=[];tex=[];smooth=[]
    for j in range(rows+1):
        t=2*j/rows-1
        u=max(0,(abs(t)-.48)/.52)
        radius=.156*(.55+.45*sqrt(max(0,1-u*u)))-(.0026 if j%2==0 else 0)
        for i in range(sides):
            theta=2*pi*i/sides
            vs.append((LANTERN[0]+radius*sin(theta),LANTERN[1]-radius*cos(theta),2+t*.262))
    for j in range(rows):
        for i in range(sides):
            a=j*sides+i;b=j*sides+(i+1)%sides
            fs.append((a,b,b+sides,a+sides))
            tex.append([(.5+3*u/sides,.002+.996*v/rows) for u,v in ((i,j),(i+1,j),(i+1,j+1),(i,j+1))])
            smooth.append(False)
    for z0 in [0,rows*sides]:
        fs.append(tuple(range(z0,z0+sides)));tex.append([(.1,.98)]*sides);smooth.append(False)
    return mesh('ribbed-paper',vs,fs,tex,mat,smooth)

def fixtures(low):
    src=(HERE/'bracket.sculta').read_text()
    if low:src=src.split('# --- full only ---')[0].replace('N = 16','N = 10')
    glb=OUT/'hardware.glb'
    subprocess.run(['sculta','eval','--strict','--scene','--out',str(glb)],input=src,text=True,check=True,stdout=subprocess.DEVNULL)
    bpy.ops.import_scene.gltf(filepath=str(glb),merge_vertices=True)
    glb.unlink()
    bpy.context.view_layer.update()
    scene=bpy.context.scene
    parts=[ob for ob in scene.objects if ob.type=='MESH']
    for ob in parts:
        ob.data.transform(ob.matrix_world.copy())
    for ob in list(scene.objects):
        if ob.type!='MESH':bpy.data.objects.remove(ob,do_unlink=True)
    mats={}
    for ob in parts:
        ob.parent=None;ob.matrix_world=Matrix.Identity(4)
        for slot in ob.material_slots:
            key=slot.material.name.split('.')[0]
            slot.material=mats.setdefault(key,slot.material)
    return parts

def bounds(parts):
    bpy.context.view_layer.update()
    xyz=[ob.matrix_world @ Vector(c) for ob in parts for c in ob.bound_box]
    return [[round(f(v[i] for v in xyz),5) for i in range(3)] for f in [min,max]]

def run(tier):
    low=tier=='mobile'
    bpy.ops.wm.read_factory_settings(use_empty=True)
    hw=fixtures(low)
    noren=ink('noren',low)
    leaves=[cloth(i,noren,low) for i in range(4)]
    straps=[loop((i-1.5)*.415+dx,noren,low) for i in range(4) for dx in [-.128,.128]]
    light=paper(ink('chochin',low),low)
    fabric=leaves+straps
    allparts=hw+fabric+[light]
    limits=bounds(allparts)
    clear=bounds(fabric)[0][2]
    assert clear>=1.88 and -1.34<limits[0][0]<-1.30 and limits[1][1]<.0001
    assert bounds([light])[1][0]<-.97
    assert limits[1][2]<2.65 and limits[0][2]>1.64
    bpy.ops.object.select_all(action='DESELECT')
    for ob in allparts:ob.select_set(True)
    bpy.context.view_layer.objects.active=leaves[0]
    bpy.ops.object.join()
    sign=bpy.context.view_layer.objects.active
    sign.name='gteki_pub_noren'
    sign.data.name=sign.name
    bpy.context.view_layer.update()
    assert not sign.data.validate()
    # The rigid parts have no UVs. Drop the extra blank layer added by import.
    while len(sign.data.uv_layers)>1:sign.data.uv_layers.remove(sign.data.uv_layers[-1])
    glb=OUT/('gteki_pub_noren-'+tier+'.glb')
    bpy.ops.export_scene.gltf(filepath=str(glb),export_format='GLB',use_selection=True,export_yup=True,
        export_texcoords=True,export_normals=True,export_cameras=False,export_lights=False,export_extras=False)
    data=glb.read_bytes()
    doc=json.loads(data[20:20+struct.unpack_from('<I',data,12)[0]])
    assert all('bufferView' in img for img in doc['images']) and len(doc['images'])==2
    primitives=doc['meshes'][0]['primitives']
    count=sum(doc['accessors'][p['indices']]['count']//3 for p in primitives)
    result=dict(tier=tier,triangles=count,bytes=len(data),draws=len(primitives),boundsBlender=limits,
                clearHeightM=clear,sha256=hashlib.sha256(data).hexdigest(),materials=[m['name'] for m in doc['materials']])
    print('MODEL',json.dumps(result),flush=True)
    if os.getenv('BLEND'):
        bpy.ops.wm.save_as_mainfile(filepath=str(OUT/(tier+'.blend')),copy=True)
    return result

def main():
    start=time.monotonic()
    results=[run(tier) for tier in ['full','mobile']]
    (OUT/'report.json').write_text(json.dumps(results,indent=2)+'\n')
    for r in results:
        mobile=r['tier']=='mobile'
        assert r['triangles']<=(4600 if mobile else 11000) and r['bytes']<=(320000 if mobile else 650000),r
    print('RESULT',json.dumps({'ok':True,'elapsed':round(time.monotonic()-start,2)}))
if __name__=='__main__':main()
