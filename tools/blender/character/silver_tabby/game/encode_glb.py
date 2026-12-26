"""Encode the GLB small enough for the first-load limit."""
# shrink the finished cat: same mesh, texture size and motion, cheaper encoding. usage: slim.py SRC DST TEX_PNG WEBP_QUALITY TOL
import json,struct,io,sys,gzip,numpy as np
from PIL import Image
QS=int(sys.argv[6]) if len(sys.argv)>6 else 1
src,dst,tex,q,tol=sys.argv[1],sys.argv[2],sys.argv[3],int(sys.argv[4]),float(sys.argv[5])
d=open(src,"rb").read(); n=struct.unpack("<I",d[12:16])[0]; j=json.loads(d[20:20+n]); b=d[28+n:]
CT={5126:"<f4",5123:"<u2",5121:"u1",5122:"<i2",5125:"<u4"}; NC=dict(SCALAR=1,VEC2=2,VEC3=3,VEC4=4,MAT4=16)
def acc(i):
    a=j["accessors"][i]; v=j["bufferViews"][a["bufferView"]]; o=v.get("byteOffset",0)+a.get("byteOffset",0); assert "byteStride" not in v
    return np.frombuffer(b,CT[a["componentType"]],a["count"]*NC[a["type"]],o).reshape(a["count"],-1).copy()
groups={}; accs=[]; seen={}
short=lambda y:[float(str(np.float32(t))) for t in y]
def view(raw,g):
    B=groups.setdefault(g,bytearray())
    while len(B)%4: B.append(0)
    o=len(B); B.extend(raw); return o
def add(x,ct,ty,norm=False,mm=False,g="m"):
    raw=x.astype(CT[ct]).tobytes(); key=(raw,ct,ty)
    if key in seen: return seen[key]
    o=view(raw,g); a=dict(bufferView=g,componentType=ct,count=len(x),type=ty)
    if o: a["byteOffset"]=o
    if norm: a["normalized"]=True
    if mm: y=x.astype(CT[ct]).reshape(len(x),-1); a["min"]=short(y.min(0)); a["max"]=short(y.max(0))
    accs.append(a); seen[key]=len(accs)-1; return seen[key]
def slerp(a,c,t):
    dd=(a*c).sum(-1,keepdims=True); c=np.where(dd<0,-c,c); dd=np.clip(np.abs(dd),-1,1); th=np.arccos(dd); s=np.sin(th); t=t[:,None]
    return np.where(s<1e-5,a*(1-t)+c*t,(np.sin((1-t)*th)*a+np.sin(t*th)*c)/np.where(s<1e-5,1,s))
def err(T,X,i,k,rot):
    if k-i<2: return 0.
    t=(T[i+1:k]-T[i])/(T[k]-T[i]); m=X[i+1:k]
    if rot: p=slerp(np.repeat(X[i:i+1],len(t),0),np.repeat(X[k:k+1],len(t),0),t); return float(2*np.arccos(np.clip(np.abs((p*m).sum(1)),0,1)).max())
    return float(np.linalg.norm(X[i]*(1-t[:,None])+X[k]*t[:,None]-m,axis=1).max())
def thin(T,X,rot,tl):
    keep=[0]; i=0; N=len(T)
    while i<N-1:
        k=i+1
        while k+1<N and err(T,X,i,k+1,rot)<=tl: k+=1
        keep.append(k); i=k
    return np.array(keep)
# --- mesh: triangles in a local order, points numbered by first use
pr=j["meshes"][0]["primitives"][0]; A={k:acc(i) for k,i in pr["attributes"].items()}; F=acc(pr["indices"]).reshape(-1,3).astype(int); nv=len(A["POSITION"])
adj=[[] for _ in range(nv)]
for t,f in enumerate(F):
    for v in f: adj[v].append(t)
done=np.zeros(len(F),bool); order=[]; cache=[]
for s in range(len(F)):
    if done[s]: continue
    cur=s
    while cur is not None:
        done[cur]=True; order.append(cur)
        for v in F[cur]:
            if v in cache: cache.remove(v)
            cache.append(v)
        cache=cache[-24:]; best=None; bs=-1
        for v in cache[::-1]:
            for t in adj[v]:
                if not done[t]:
                    sc=sum(3+cache.index(w)/24 for w in F[t] if w in cache)+1/(1+sum(not done[x] for x in adj[v]))
                    if sc>bs: bs,best=sc,t
        cur=best
F=F[order]; new=np.full(nv,-1); c=0
for v in F.ravel():
    if new[v]<0: new[v]=c; c+=1
for v in range(nv):
    if new[v]<0: new[v]=c; c+=1
old=np.argsort(new); F=new[F]; A={k:v[old] for k,v in A.items()}
at={}
at["POSITION"]=add(np.round(A["POSITION"].astype(float)*16384)/16384,5126,"VEC3",mm=True,g="vPOSITION")       # 0.008 mm
nn=np.round(A["NORMAL"].astype(float)*64)/64; at["NORMAL"]=add(nn/1.0,5126,"VEC3",g="vNORMAL")
U=A["TEXCOORD_0"].astype(float); assert U.min()>=0 and U.max()<=1; at["TEXCOORD_0"]=add(np.round(np.round(U*8192)/8192*65535),5123,"VEC2",norm=True,g="vTEXCOORD_0")
at["JOINTS_0"]=add(A["JOINTS_0"],j["accessors"][pr["attributes"]["JOINTS_0"]]["componentType"],"VEC4",g="vJOINTS_0")
wa=j["accessors"][pr["attributes"]["WEIGHTS_0"]]; at["WEIGHTS_0"]=add(A["WEIGHTS_0"],wa["componentType"],"VEC4",norm=wa.get("normalized",False),g="vWEIGHTS_0")
assert set(at)==set(A); pr["attributes"]=at; pr["indices"]=add(F.reshape(-1,1),5123,"SCALAR",g="idx")
for tg in pr.get("targets",[]):                                     # the meow jaw: one sparse accessor
    assert set(tg)=={"POSITION"}; a=json.loads(json.dumps(j["accessors"][tg["POSITION"]])); sp=a["sparse"]; k=sp["count"]
    def raw(o,ct,m): v=j["bufferViews"][o["bufferView"]]; return np.frombuffer(b,ct,k*m,v.get("byteOffset",0)+o.get("byteOffset",0))
    I=raw(sp["indices"],CT[sp["indices"]["componentType"]],1).astype(int); V=raw(sp["values"],"<f4",3).reshape(-1,3).copy(); I=new[I]; o=np.argsort(I); I=I[o]; V=V[o]
    a["sparse"]=dict(count=k,indices=dict(bufferView=("mi",view(I.astype("<u2").tobytes(),"mi"))[0],componentType=5123),values=dict(bufferView=("mv",view(V.astype("<f4").tobytes(),"mv"))[0])); assert "bufferView" not in a
    accs.append(a); tg["POSITION"]=len(accs)-1
sk=j["skins"][0]; ib=acc(sk["inverseBindMatrices"]); sk["inverseBindMatrices"]=add(ib,5126,"MAT4")
# --- motion
rest=lambda nd,p: np.array(j["nodes"][nd].get(p,dict(rotation=[0,0,0,1],translation=[0,0,0],scale=[1,1,1])[p]),float)
# how far each joint reaches (metres): a small turn of a paw moves less than the same turn of the spine
bp=np.linalg.inv(ib.reshape(-1,4,4).transpose(0,2,1).astype(float))[:,:3,3]; JJ=sk["joints"]; kids={k:[JJ.index(c) for c in j["nodes"][n_].get("children",[]) if c in JJ] for k,n_ in enumerate(JJ)}
def sub(k): return [k]+[x for c in kids[k] for x in sub(c)]
WW=A["WEIGHTS_0"].astype(float); WW/=WW.sum(1,keepdims=True); PP=A["POSITION"].astype(float); reach={}
for k,n_ in enumerate(JJ):
    has=((np.isin(A["JOINTS_0"],sub(k)))*WW).sum(1)>.05; reach[n_]=float(np.linalg.norm(PP[has]-bp[k],axis=1).max()) if has.any() else .03
print("  reach mm",{j["nodes"][k]["name"]:round(v*1000) for k,v in reach.items() if not j["nodes"][k]["name"].endswith("_R")})
tot=kept=drop=0; worst=0
for an in j["animations"]:
    S=[];C=[]; end=max(float(acc(s["input"]).max()) for s in an["samplers"])
    longest=None
    for ch in an["channels"]:
        s=an["samplers"][ch["sampler"]]; assert s.get("interpolation","LINEAR")=="LINEAR"; T=acc(s["input"])[:,0].astype(float); X=acc(s["output"]).astype(float); p=ch["target"]["path"]; rot=p=="rotation"; nd=ch["target"]["node"]; tot+=len(T)
        if rot:
            X/=np.linalg.norm(X,axis=1,keepdims=True)
            for i in range(1,len(X)):
                if X[i]@X[i-1]<0: X[i]=-X[i]
        r=rest(nd,p); r=r/np.linalg.norm(r) if rot else r; tl=tol/1000/max(reach.get(nd,.3),.03) if rot else 5e-5
        dev=(2*np.arccos(np.clip(np.abs(X@r),0,1)).max() if rot else np.abs(X-r).max())
        dev0=(2*np.arccos(np.clip(np.abs(X@X[0]),0,1)).max() if rot else np.abs(X-X[0]).max())
        if dev<(2e-4 if rot else 1e-6): drop+=1; continue                          # never leaves the rest pose
        K=np.array([0]) if dev0<(1e-4 if rot else 1e-6) else thin(T,X,rot,tl)
        kept+=len(K); T2=T[K]; X2=X[K]; T2=np.r_[np.round(T2[:-1]*8192)/8192,T2[-1:]]
        o=add(np.clip(np.round(X2*32767/QS)*QS,-32767,32767),5122,"VEC4",norm=True,g="rot") if rot else add(np.round(X2*2**15)/2**15,5126,"VEC3",g="pos")
        i=add(T2.reshape(-1,1),5126,"SCALAR",mm=True,g="time"); S.append(dict(input=i,output=o)); C.append(dict(sampler=len(S)-1,target=ch["target"])); longest=max(longest or 0,float(T2[-1]))
    assert abs(longest-end)<1e-6,an["name"]; an["samplers"]=S; an["channels"]=C
im=Image.open(tex).convert("RGB"); im=im if im.size==(1024,1024) else im.resize((1024,1024),Image.LANCZOS); bio=io.BytesIO(); im.save(bio,"JPEG",quality=q,subsampling=2,optimize=True,progressive=True); wb=__import__('mozjpeg_lossless_optimization').optimize(bio.getvalue())
assert len(j["images"])==1 and j["images"][0]["mimeType"]=="image/jpeg"; view(wb,"img"); j["images"][0]["bufferView"]="img"
out=bytearray(); views=[]; num={}
for g_,B in groups.items():
    while len(out)%4: out.append(0)
    v=dict(buffer=0,byteOffset=len(out),byteLength=len(B)); v.update(dict(target=34962) if g_[0]=="v" else dict(target=34963) if g_=="idx" else {}); num[g_]=len(views); views.append(v); out.extend(B)
    print(f"  {g_}: {len(B)} gz {len(gzip.compress(bytes(B),9))}")
for a in accs:
    if "bufferView" in a: a["bufferView"]=num[a["bufferView"]]
    for o in ("indices","values"):
        if "sparse" in a: a["sparse"][o]["bufferView"]=num[a["sparse"][o]["bufferView"]]
j["images"][0]["bufferView"]=num["img"]; j["accessors"]=accs; j["bufferViews"]=views
while len(out)%4: out.append(0)
j["buffers"]=[dict(byteLength=len(out))]; J=json.dumps(j,separators=(",",":")).encode(); J+=b" "*(-len(J)%4)
g=struct.pack("<III",0x46546c67,2,28+len(J)+len(out))+struct.pack("<II",len(J),0x4e4f534a)+J+struct.pack("<II",len(out),0x4e4942)+bytes(out); open(dst,"wb").write(g)
print(f"glb {len(g)} gz {len(gzip.compress(g,9))} jpeg {len(wb)} json {len(J)} gz {len(gzip.compress(J,9))} keys {tot}->{kept} dropped channels {drop} accessors {len(accs)}")
