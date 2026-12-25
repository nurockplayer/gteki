"""Load the reduced cat, pose its skeleton and skin it."""
# pose the rigged cat and draw it
import numpy as np, bones as B; from bones import G; from PIL import Image
S=B.S; C=np.load(S+"cat.npz"); V=G(C["v"]); N0=G(C["n"]); F=C["f"].astype(np.int64); U=C["uv"].astype(float); part=C["part"]; W=np.load(S+"cat-weights.npz")["w"]; names,par,idx=B.names,B.par,B.idx
bind=np.tile(np.eye(4),(30,1,1)); bind[:,:3,:3]=B.R; bind[:,:3,3]=B.P; IB=np.linalg.inv(bind); order=[]
while len(order)<30: order+=[i for i in range(30) if i not in order and (par[i]<0 or par[i] in order)]
LOC=np.array([bind[i] if par[i]<0 else IB[par[i]]@bind[i] for i in range(30)])
def rot(ax,deg): a=np.radians(deg); x=np.array(ax,float); x/=np.linalg.norm(x); K=np.array([[0,-x[2],x[1]],[x[2],0,-x[0]],[-x[1],x[0],0]]); return np.eye(3)+np.sin(a)*K+(1-np.cos(a))*K@K
X,Y,Z=(1,0,0),(0,1,0),(0,0,-1)        # nod/bend, turn, tilt - the axes the game uses
def pose(turns={},move=None):
    """turns: joint -> list of (axis, degrees) about the cat's own axes, parents first, as the game applies them"""
    M=np.zeros((30,4,4))
    for i in order:
        m=(LOC[i] if par[i]<0 else M[par[i]]@LOC[i]).copy()
        for ax,d in turns.get(names[i],[]): m[:3,:3]=rot(ax,d)@m[:3,:3]
        if i==0 and move is not None: m[:3,3]+=move
        M[i]=m
    return M
def skin(M,v=V,w=W):
    A=np.einsum("nj,jab->nab",w,M@IB); return np.einsum("nab,nb->na",A[:,:3,:3],v)+A[:,:3,3]
def normals(P,f=F):      # smooth normals, joined across the seams of the skin only
    n=np.zeros_like(P); c=np.cross(P[f[:,1]]-P[f[:,0]],P[f[:,2]]-P[f[:,0]]); 
    for k in range(3): np.add.at(n,f[:,k],c)
    return n/(np.linalg.norm(n,axis=1)[:,None]+1e-12)
