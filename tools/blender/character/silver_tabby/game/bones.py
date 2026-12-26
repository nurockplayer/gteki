"""The 30 joints of the game cat: places, bind frames and far ends. Axes in mm: x left -, y up, z back."""
# the 30 joints of the new cat, same names and parents as the cat in the game (glTF mm: x, y up, z back; left = -x)
import numpy as np
S=__import__("os").environ["CAT_WORK"]+"/"
tc=np.array([(168,206),(188,207.5),(203,214),(216,225),(226,240),(232,257),(232,274),(227,290),(217,301),(199,306)],float); L=np.r_[0,np.cumsum(np.linalg.norm(np.diff(tc,axis=0),axis=1))]
tail=[np.array([0,np.interp(a,L,tc[:,1]),np.interp(a,L,tc[:,0])]) for a in np.linspace(0,L[-1],7)]
pos=dict(root=(0,0,0),spine_01=(0,205,90),spine_02=(0,203,34),spine_03=(0,203,-20),neck=(0,206,-56),head=(0,272,-76),ear_L=(-32,311,-105))
pos.update(foreleg_shoulder_L=(-31,168,-92),foreleg_upper_L=(-28,112,-42),foreleg_lower_L=(-23,37,-59),forepaw_L=(-24,11,-58))
import os,json
if os.environ.get("FJ"): pos.update({k:tuple(v) for k,v in json.loads(os.environ["FJ"]).items()})      # try other joint places
pos.update(hindleg_hip_L=(-27,178,114),hindleg_upper_L=(-30,108,104),hindleg_lower_L=(-29.5,57,145),hindpaw_L=(-28,13,134))
for k in list(pos):
    if k.endswith("_L"): x,y,z=pos[k]; pos[k[:-1]+"R"]=(-x,y,z)
for i in range(6): pos[f"tail_0{i+1}"]=tail[i]
end=dict(forepaw_L=(-25,8,-92),hindpaw_L=(-27,8,101),tail_06=tail[6],head=(0,285,-140),ear_L=(-39,343,-111)); end.update({k[:-1]+"R":(-v[0],v[1],v[2]) for k,v in list(end.items()) if k.endswith("_L")})
o=np.load(__import__("os").environ["CAT_SRC"]+"/skeleton.npz"); names=[str(n) for n in o["names"]]; par=o["par"].tolist(); P=np.array([pos[n] for n in names],float); idx={n:i for i,n in enumerate(names)}
follow=dict(root=None,spine_01="spine_02",spine_02="spine_03",spine_03="neck",neck="head"); 
for s in "LR": follow.update({f"foreleg_shoulder_{s}":f"foreleg_upper_{s}",f"foreleg_upper_{s}":f"foreleg_lower_{s}",f"foreleg_lower_{s}":f"forepaw_{s}",f"hindleg_hip_{s}":f"hindleg_upper_{s}",f"hindleg_upper_{s}":f"hindleg_lower_{s}",f"hindleg_lower_{s}":f"hindpaw_{s}"})
for i in range(1,6): follow[f"tail_0{i}"]=f"tail_0{i+1}"
E_=np.array([P[idx[follow[n]]] if follow.get(n) else np.array(end.get(n,(0,0,-30)),float) for n in names])     # far end of each bone
def turn(a,b):
    a=a/np.linalg.norm(a); b=b/np.linalg.norm(b); v=np.cross(a,b); c=a@b; K=np.array([[0,-v[2],v[1]],[v[2],0,-v[0]],[-v[1],v[0],0]]); return np.eye(3)+K+K@K/(1+c)
# bind frames: the old cat's own frames, turned the shortest way so that Y runs along the new bone (paws, ears and root keep theirs)
R=[]
for i,n in enumerate(names):
    r=o["bind"][i][:3,:3]; r=r/np.linalg.norm(r,axis=0)
    if n!="root" and "paw" not in n and "ear" not in n: r=turn(r[:,1],E_[i]-P[i])@r
    R.append(r)
R=np.array(R); M_=np.diag([-1.,1,1])
for i,n in enumerate(names):       # exactly mirrored: right = mirror of left, middle bones turn only in the side plane
    if n.endswith("_R"): R[i]=M_@R[idx[n[:-1]+"L"]]@M_
    elif not n.endswith("_L"):
        A=R[i]+M_@R[i]@M_; u,_,w=np.linalg.svd(A); R[i]=u@w
    assert abs(np.linalg.det(R[i])-1)<1e-6,n
def G(v): return np.c_[-v[:,0],v[:,2],v[:,1]]   # sculpt axes to game axes
