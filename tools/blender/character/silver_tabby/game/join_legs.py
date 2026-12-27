"""Let the haunch and the shoulder follow the thigh and the upper foreleg, so a leg swings from inside the body."""
# without this the trunk is a rigid barrel and the legs hinge under it
import os,sys,numpy as np; import bones as B; from bones import G
S=B.S; P=B.P; idx=B.idx; C=np.load(S+"cat.npz"); V=G(C["v"]); F=C["f"].astype(int); E=np.r_[F[:,[0,1]],F[:,[1,2]],F[:,[2,0]]]; E=np.r_[E,E[:,::-1]]; deg=np.bincount(E[:,0],minlength=len(V))
def even(a,n=6):      # spread a per-point value over its neighbours, so no edge has a sharp step in it
    for _ in range(n): a=(a+np.bincount(E[:,0],a[E[:,1]],len(V))/np.maximum(deg,1))/2
    return a
f=S+"cat-weights.npz"; W=np.load(f)["w"].astype(float)
REACH=dict(hindleg_hip_=(45,120,.5,1,45),foreleg_shoulder_=(38,100,.45,-1,5))      # full within, none beyond (mm), most the leg may take; the leg's end of the trunk and where its hold stops (z), so the two never pull on one edge
def seg(p,a,b): t=np.clip(((p-a)@(b-a))/((b-a)@(b-a)),0,1); return np.linalg.norm(p-(a+t[:,None]*(b-a)),axis=1)
trunk=[idx[n] for n in("root","spine_01","spine_02","spine_03")]
for name,(r0,r1,most,way,stop) in REACH.items():
    for s,sg in(("L",-1),("R",1)):
        j=idx[name+s]; k=[i for i in range(30) if B.par[i]==j][0]; d=seg(V,P[j],P[k]); u=np.clip((r1-d)/(r1-r0),0,1); u=u*u*(3-2*u)
        side=np.clip((sg*V[:,0]-4)/22,0,1)*np.clip(way*(V[:,2]-stop)/45,0,1)*np.clip((V[:,1]-128)/24,0,1)*np.clip((236-V[:,1])/24,0,1); want=even(u*side*most); have=W[:,trunk].sum(1); add=np.minimum(np.maximum(want-W[:,j],0),have)
        W[:,trunk]*=np.where(have>0,(have-add)/np.maximum(have,1e-9),1)[:,None]; W[:,j]+=add; print(name+s,"points moved",int((add>.02).sum()),"mean share",round(float(add[add>.02].mean()),2))
CALM=(150,195,.7)      # the rump from this height to this one (mm) goes back to the pelvis, by up to this share: only the thigh under it swings
for s in "LR":
    j=idx["hindleg_hip_"+s]; give=W[:,j]*CALM[2]*even(np.clip((V[:,1]-CALM[0])/(CALM[1]-CALM[0]),0,1)*(V[:,2]>60)); W[:,j]-=give; W[:,idx["spine_01"]]+=give; print("hindleg_hip_"+s,"rump points handed back",int((give>.02).sum()))
assert np.allclose(W.sum(1),1,atol=1e-6); np.savez_compressed(f,w=W.astype(np.float32))
