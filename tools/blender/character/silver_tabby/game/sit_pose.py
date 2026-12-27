"""First sitting pose; the sit motion starts from it."""
# sit the cat down on the new skeleton (pose only): pelvis tipped up, thighs folded, hind feet flat, forelegs straight
from rig import *; P0=B.P; tn=B.turn
def leg(M,a,b,c,d,goal,low,paw=None,pole=None,glide=None):
    """put joint d of the chain a-b-c-d on goal, with the c-d part turned by `low`"""
    a,b,c,d=[idx[x] for x in(a,b,c,d)]; M[a]=M[par[a]]@LOC[a]; M[a][:3,3]+=np.zeros(3) if glide is None else np.array(glide,float); h=M[a][:3,3]; g=np.array(goal,float)-low@(P0[d]-P0[c]); l1=np.linalg.norm(P0[b]-P0[a]); l2=np.linalg.norm(P0[c]-P0[b]); v=g-h; L=min(np.linalg.norm(v),(l1+l2)*.9995); u=v/np.linalg.norm(v); ax=(P0[c]-P0[a])/np.linalg.norm(P0[c]-P0[a]); k=P0[b]-P0[a]; k=k-ax*(k@ax); e=tn(ax,u)@k if pole is None else np.array(pole,float); e-=u*(e@u); e/=np.linalg.norm(e); x=(l1*l1+L*L-l2*l2)/(2*L); kn=h+u*x+e*np.sqrt(max(0,l1*l1-x*x)); wr=h+u*L
    D=M[a][:3,:3]@B.R[a].T; q1=tn(D@(P0[b]-P0[a]),kn-h)@D; M[a][:3,:3]=q1@B.R[a]; D2=q1; q2=tn(D2@(P0[c]-P0[b]),wr-kn)@D2; M[b]=np.eye(4); M[b][:3,:3]=q2@B.R[b]; M[b][:3,3]=kn; M[c]=np.eye(4); M[c][:3,:3]=low@B.R[c]; M[c][:3,3]=wr; M[d]=np.eye(4); M[d][:3,:3]=(np.eye(3) if paw is None else paw)@B.R[d]; M[d][:3,3]=wr+low@(P0[d]-P0[c]); return np.linalg.norm(v)-(l1+l2)
def sit(tip=51,py=83,s2=-7,s3=-14,nk=-6,hd=-24,hz=-52,hx=2,low=66,dz=14,fl=-4,hy=12.5,kx=.5,pp=5,yw=10,hg=(16,12,2),tail=((X,30),(Y,30))):
    M=pose(dict(spine_01=[(X,tip)],spine_02=[(X,s2)],spine_03=[(X,s3)],neck=[(X,nk)],head=[(X,hd)],tail_01=list(tail),tail_02=[(X,16),(Y,22)],tail_03=[(X,12),(Y,18)],tail_04=[(Y,14)],tail_05=[(Y,10)])); mv=np.array([0,py-M[idx["spine_01"]][1,3],0]); M[:,:3,3]+=mv; o=[]
    for s,q in(("L",-1),("R",1)):
        o.append(leg(M,*[n+s for n in("foreleg_shoulder_","foreleg_upper_","foreleg_lower_","forepaw_")],[P0[idx["forepaw_"+s]][0]*.85,P0[idx["forepaw_"+s]][1],(M[idx["spine_03"]]@LOC[idx["foreleg_shoulder_"+s]])[2,3]+dz],rot(X,fl)))
        h=M[idx["hindleg_hip_"+s]]; o.append(leg(M,*[n+s for n in("hindleg_hip_","hindleg_upper_","hindleg_lower_","hindpaw_")],(q*(28+hx),hy,h[2,3]+hz),rot(X,low),rot(Y,-q*yw)@rot(X,pp),(q*kx,.3,-1),(q*hg[0],hg[1],hg[2])))
    D=M[idx["spine_01"]][:3,:3]@B.R[idx["spine_01"]].T; y0=None
    for i,(ph,dy) in enumerate(((8,-5.5),(30,-4),(58,0),(88,0),(116,0),(140,1))):      # the tail lies on the floor and curls round to one side
        j=idx[f"tail_0{i+1}"]; M[j]=M[par[j]]@LOC[j]; r_=B.E_[j]-B.P[j]; d_=np.array([np.sin(np.radians(ph)),dy/26,np.cos(np.radians(ph))]); D=tn(D@r_,d_)@D; M[j][:3,:3]=D@B.R[j]
    return M,o
