"""Add the morph target that lowers the jaw for the meow."""
# adds one relative morph target "meow" (jaw turns down about its hinge) to the finished cat file, as a sparse accessor
import json,struct,sys,numpy as np
src,dst=sys.argv[1:3]; ang=float(sys.argv[3]) if len(sys.argv)>3 else 14.
d=open(src,"rb").read(); n=struct.unpack("<I",d[12:16])[0]; j=json.loads(d[20:20+n]); b=bytearray(d[28+n:])
p=j["meshes"][0]["primitives"][0]; a=j["accessors"][p["attributes"]["POSITION"]]; v=j["bufferViews"][a["bufferView"]]; o=v.get("byteOffset",0)+a.get("byteOffset",0)
assert not p.get("targets") and "byteStride" not in v; P=np.frombuffer(bytes(b[o:o+a["count"]*12]),"<f4").reshape(-1,3).astype(float)*1000
ss=lambda lo,hi,x:(lambda t:t*t*(3-2*t))(np.clip((x-lo)/(np.asarray(hi)-lo),0,1)); X,Y,Z=np.abs(P[:,0]),P[:,1],P[:,2]
A=np.load(__import__("os").environ["CAT_WORK"]+"/mouth.npy"); lz=np.interp(X,A[:,0],A[:,1])-2.2
U=np.interp(X,[0,2.4,5.7,8,9.3,10.4,13.5,15,17.2,22],[250.6,250.6,249.4,248.3,248.,246.9,247.,247.2,247.4,249.2])
low=1-ss(U-.1,U+.5,Y); wh=(X>14)&(Z<lz+.2)                       # whisker cards beside the chin stay
xo=19+np.clip(246-Y,0,12)*.75; side=1-ss(xo*.42,xo,X); back=1-ss(-138,-108,Z)
w=low*side*back*ss(217,233,Y)*(Z>=lz)*~wh*(Z<-106)
h=np.array([262.,-95.]); t=np.radians(ang)*w; y,z=Y-h[0],Z-h[1]; c,s=np.cos(t),np.sin(t)
D=np.zeros_like(P); D[:,1]=y*c+z*s-y; D[:,2]=z*c-y*s-z
m=w>.002; i=np.flatnonzero(m).astype("<u2"); q=(D[m]/1000).astype("<f4"); print("points moved",m.sum(),"lowest move %.1f mm, back %.1f mm"%(D[:,1].min(),D[:,2].max()))
print("range y %.1f..%.1f z %.1f..%.1f"%(Y[m].min(),Y[m].max(),Z[m].min(),Z[m].max())); assert (Y[m]>215).all() and (Z[m]<-105).all()
def bv(raw):
    while len(b)%4: b.append(0)
    j["bufferViews"].append(dict(buffer=0,byteOffset=len(b),byteLength=len(raw))); b.extend(raw); return len(j["bufferViews"])-1
f=(D/1000).astype("<f4"); j["accessors"].append(dict(componentType=5126,count=len(P),type="VEC3",min=[float(x) for x in f.min(0)],max=[float(x) for x in f.max(0)],sparse=dict(count=int(m.sum()),indices=dict(bufferView=bv(i.tobytes()),componentType=5123),values=dict(bufferView=bv(q.tobytes())))))
p["targets"]=[dict(POSITION=len(j["accessors"])-1)]; j["meshes"][0]["weights"]=[0]; j["meshes"][0].setdefault("extras",{})["targetNames"]=["meow"]
while len(b)%4: b.append(0)
j["buffers"][0]["byteLength"]=len(b); J=json.dumps(j,separators=(",",":"),ensure_ascii=False).encode(); J+=b" "*(-len(J)%4)
open(dst,"wb").write(struct.pack("<III",0x46546c67,2,28+len(J)+len(b))+struct.pack("<II",len(J),0x4e4f534a)+J+struct.pack("<II",len(b),0x4e4942)+bytes(b)); print("bytes",28+len(J)+len(b))
