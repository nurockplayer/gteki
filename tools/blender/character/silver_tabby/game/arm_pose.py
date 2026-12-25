"""Place a foreleg by the turns of its joints."""
from rig import *; from sit_pose import sit; P0=B.P
def arm(M,s,a,b,c,d,out=0,tw=0,glide=(0,0,0),toe=0,el=None,fat=1.):
    "foreleg by total turns from standing: upper arm, forearm, wrist, paw (degrees forward-up); out = away from the body"
    M=M.copy(); q=-1 if s=="L" else 1; js=[idx[n+s] for n in("foreleg_shoulder_","foreleg_upper_","foreleg_lower_","forepaw_")]; h=(M[par[js[0]]]@LOC[js[0]])[:3,3]+np.array([q*glide[0],glide[1],glide[2]])
    for k,(j,g) in enumerate(zip(js,(a,b,c,d))):
        R=rot(Y,-q*(tw+(toe if k==3 else 0)))@rot((0,0,1),q*(el if k==0 and el is not None else out))@rot(X,g); M[j][:3,:3]=R@B.R[j]*(fat if k==0 else 1.); M[j][:3,3]=h
        if k<3: h=h+R@(P0[js[k+1]]-P0[j])
    return M
