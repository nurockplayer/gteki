"""Fill the back of the thigh and the outside of the haunch, so rump, thigh and hock join in one curve."""
# the sculpt has a hollow behind the thigh under the rump and a thigh no wider than the hock; a cat's thigh is the widest, fullest part of its hind leg
import numpy as np; import bones as B; from bones import G
f=B.S+"cat.npz"; C=dict(np.load(f)); V=G(C["v"]).astype(float); N=G(C["n"]).astype(float); F=C["f"].astype(int); W=np.load(B.S+"cat-weights.npz")["w"]; idx=B.idx
tail=W[:,[i for n,i in idx.items() if n[:4]=="tail"]].sum(1); body=1-np.clip(tail/.25,0,1); x,y,z=V.T; s=lambda a,b,v:(lambda t:t*t*(3-2*t))(np.clip((v-a)/(b-a),0,1))
REAR=((60,0),(95,5),(125,13),(150,11),(180,6),(205,0))      # height, how far the back of the thigh moves back (mm)
SIDE=((70,0),(100,4),(135,7),(170,4),(200,0))               # height, how far the outside of the thigh moves out (mm)
back=np.interp(y,*zip(*REAR))*s(105,150,z)*s(6,22,abs(x))*body
out=np.interp(y,*zip(*SIDE))*s(60,105,z)*(1-s(150,185,z)*.5)*s(18,40,abs(x))*body
V2=V+np.c_[np.sign(x)*out,0*y,back]; moved=np.linalg.norm(V2-V,axis=1)>.05
fn=np.cross(V2[F[:,1]]-V2[F[:,0]],V2[F[:,2]]-V2[F[:,0]]); key=np.unique(np.round(V2,3),axis=0,return_inverse=True)[1].ravel(); acc=np.zeros((key.max()+1,3))      # new normals for the moved points, shared by points in one place
for k in range(3): np.add.at(acc,key[F[:,k]],fn)
n2=acc[key]; n2/=np.linalg.norm(n2,axis=1)[:,None]+1e-12; N[moved]=n2[moved]
C["v"]=G(V2).astype(C["v"].dtype); C["n"]=G(N).astype(C["n"].dtype); np.savez_compressed(f,**C); print("points moved",int(moved.sum()),"furthest back",round(float(back.max()),1),"mm, out",round(float(out.max()),1),"mm")
