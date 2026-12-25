"""Write the mesh, skin and clips as an uncompressed GLB."""
# the rigged cat as one GLB: same node names and joints as the cat in the game, texture inside, the old clips as trial motion
import sys,io,json,struct,numpy as np; from rig import *; from scipy.spatial.transform import Rotation as Ro
OUT=sys.argv[1]; K=np.load(S+"clips.npz"); off=np.array([0,-V[:,1].min(),0]); p=V[F].reshape(-1,3); n=N0[F].reshape(-1,3); n=n/np.linalg.norm(n,axis=1)[:,None]; uv=U.reshape(-1,2); uv=np.c_[uv[:,0],1-uv[:,1]]; src=F.reshape(-1)
key=np.c_[np.round(p,4),np.round(n,3),np.round(uv,5),src]; _,ix,i=np.unique(key,axis=0,return_index=True,return_inverse=True); i=i.reshape(-1); p,n,uv,src=p[ix],n[ix],uv[ix],src[ix]
o=np.argsort(-W[src],1,kind="stable")[:,:4]; w=np.take_along_axis(W[src],o,1); q=np.floor(w*255+.5).astype(int); q[:,0]+=255-q.sum(1); o=np.where(q>0,o,0); assert (q>=0).all() and (q.sum(1)==255).all()
B_=b""; bv=[]; ac=[]
def add(a,typ,ct,target=None,norm=False,mm=False):
    global B_
    a=np.ascontiguousarray(a); B_+=b"\0"*(-len(B_)%4); bv.append(dict(buffer=0,byteOffset=len(B_),byteLength=a.nbytes,**({"target":target} if target else {}))); B_+=a.tobytes(); d=dict(bufferView=len(bv)-1,componentType=ct,count=len(a),type=typ)
    if norm: d["normalized"]=True
    if mm: b=a.reshape(len(a),-1); d["min"]=[float(x) for x in b.min(0)]; d["max"]=[float(x) for x in b.max(0)]
    ac.append(d); return len(ac)-1
at=dict(POSITION=add(((p+off)/1000).astype("<f4"),"VEC3",5126,34962,mm=True),NORMAL=add(n.astype("<f4"),"VEC3",5126,34962),TEXCOORD_0=add(uv.astype("<f4"),"VEC2",5126,34962),JOINTS_0=add(o.astype("u1"),"VEC4",5121,34962),WEIGHTS_0=add(q.astype("u1"),"VEC4",5121,34962,norm=True)); ind=add(i.astype("<u2"),"SCALAR",5123,34963)
bd=bind.copy(); bd[:,:3,3]=(bd[:,:3,3]+off)/1000; ib=add(np.linalg.inv(bd).transpose(0,2,1).astype("<f4"),"MAT4",5126); im=io.BytesIO(); Image.open(__import__("os").environ["CAT_SRC"]+"/coat.png").convert("RGB").resize((1024,1024),Image.LANCZOS).save(im,"JPEG",quality=90,subsampling=0,optimize=True); B_+=b"\0"*(-len(B_)%4); bv.append(dict(buffer=0,byteOffset=len(B_),byteLength=len(im.getvalue()))); img=len(bv)-1; B_+=im.getvalue()
nodes=[]; lo=[bd[k] if par[k]<0 else np.linalg.inv(bd[par[k]])@bd[k] for k in range(30)]
for k in range(30):
    d=dict(name=names[k],translation=[float(x) for x in lo[k][:3,3]],rotation=[float(x) for x in Ro.from_matrix(lo[k][:3,:3]).as_quat()]); ch=[c for c in range(30) if par[c]==k]
    if ch: d["children"]=ch
    nodes.append(d)
ex=read_ex=json.load(open(S+"speeds.json")); nodes+=[dict(name="VIS_cat",mesh=0,skin=0),dict(name="ARM_cat",children=[0,30],extras=dict(gteki_cat=ex))]
an=[]; tt={}
for c in sorted(k[:-2] for k in K.files if k.endswith("|t")):
    t=add(K[c+"|t"].astype("<f4"),"SCALAR",5126,mm=True); sm=[];ch=[]
    for k in range(30): sm.append(dict(input=t,output=add(K[c+"|q"][:,k].astype("<f4"),"VEC4",5126),interpolation="LINEAR")); ch.append(dict(sampler=k,target=dict(node=k,path="rotation")))
    if c+"|s" in K.files:      # the shoulder blades glide along the ribs
        for j,k in enumerate(("foreleg_shoulder_L","foreleg_shoulder_R","hindleg_hip_L","hindleg_hip_R")[:K[c+"|s"].shape[1]]): sm.append(dict(input=t,output=add((K[c+"|s"][:,j]/1000).astype("<f4"),"VEC3",5126),interpolation="LINEAR")); ch.append(dict(sampler=len(sm)-1,target=dict(node=idx[k],path="translation")))
    if c+"|z" in K.files:      # the folded thigh fills out
        for j,k in enumerate(a_+s_ for a_ in("hindleg_hip_","hindleg_upper_","hindleg_lower_") for s_ in "LR"): sm.append(dict(input=t,output=add(np.repeat(K[c+"|z"][:,j:j+1],3,1).astype("<f4"),"VEC3",5126),interpolation="LINEAR")); ch.append(dict(sampler=len(sm)-1,target=dict(node=idx[k],path="scale")))
    sm.append(dict(input=t,output=add(((K[c+"|r"]+off)/1000).astype("<f4"),"VEC3",5126),interpolation="LINEAR")); ch.append(dict(sampler=len(sm)-1,target=dict(node=0,path="translation"))); an.append(dict(name=c,samplers=sm,channels=ch))
B_+=b"\0"*(-len(B_)%4)
J=dict(asset=dict(version="2.0",generator="gteki rigged cat"),scene=0,scenes=[dict(name="Scene",nodes=[31])],nodes=nodes,meshes=[dict(name="cat",primitives=[dict(attributes=at,indices=ind,material=0)])],skins=[dict(inverseBindMatrices=ib,joints=list(range(30)))],materials=[dict(name="cat_coat",doubleSided=True,pbrMetallicRoughness=dict(baseColorTexture=dict(index=0),metallicFactor=0,roughnessFactor=.85))],textures=[dict(source=0,sampler=0)],samplers=[dict(magFilter=9729,minFilter=9987,wrapS=33071,wrapT=33071)],images=[dict(bufferView=img,mimeType="image/jpeg")],animations=an,accessors=ac,bufferViews=bv,buffers=[dict(byteLength=len(B_))])
j=json.dumps(J,separators=(",",":")).encode(); j+=b" "*(-len(j)%4); g=struct.pack("<III",0x46546C67,2,28+len(j)+len(B_))+struct.pack("<II",len(j),0x4E4F534A)+j+struct.pack("<II",len(B_),0x4E4942)+B_; open(OUT,"wb").write(g); print("GLB",round(len(g)/1e3),"KB, picture",round(len(im.getvalue())/1e3),"KB, points",len(p),"triangles",len(i)//3,"joints 30, clips",len(an),"max bones per point",int((q>0).sum(1).max()))
np.savez(S+"glb.npz",p=p+off,n=n,uv=uv,i=i,o=o,q=q,off=off)
