"""The seated body, the paws' steps and everything between standing and sitting."""
# standing about, sitting down, sitting, getting up: the paws stay where they stand, or step
import sys; import bones; from motion import *; from sit_pose import sit
from scipy.spatial.transform import Slerp
SZ=-28.; Ms,_=sit(); Ms=Ms.copy(); Ms[:,2,3]+=SZ; TS=[Ms[idx[f"tail_0{i}"]][:3,:3]@R0[idx[f"tail_0{i}"]].T for i in range(1,7)]
s3=lambda x:(lambda q:q*q*(3-2*q))(np.clip(x,0,1)); ramp=lambda t,a,b:s3((t-a)/(b-a))
def hold(keys):      # stay, then glide to the next value: (time, value), a move takes the time between two different neighbours
    p,v=zip(*keys); f=PchipInterpolator(p,v); return lambda t:float(f(np.clip(t,p[0],p[-1])))
STAND=dict(tip=0,s2=0,s3=0,nk=0,hd=0,y=205.,z=90.); SIT=dict(tip=67,s2=-17,s3=-25,nk=-22,hd=-5,y=87.,z=47+24.+12)
FS={}; HF=[0,-11,-5]; HP=[.45,.6]; HG=[6,4,0]; HK=[.25,-.01]; DZ=24.
for s,q in(("L",-1),("R",1)):
    a_=P[idx["forepaw_"+s]]; FS["fore"+s]=(a_.copy(),np.array([a_[0]*.85,a_[1],a_[2]+DZ])); FS["hind"+s]=(P[idx["hindpaw_"+s]].copy(),np.array([q*36,12.5,-33+DZ+12]))
def leg2(M,a,b,c,d,goal,low,paw,pole,kp,glide=0.,ka=1.,kb=1.):
    a,b,c,d=[idx[x] for x in(a,b,c,d)]; p=par[a]; h=M[p][:3,3]+M[p][:3,:3]@R0[p].T@(P[a]-P[p])+glide; g=goal-low@(P[d]-P[c]); l1=ka*np.linalg.norm(P[b]-P[a]); l2=kb*np.linalg.norm(P[c]-P[b]); v=g-h; L=np.linalg.norm(v); c_=(l1+l2)*.999; e_=(l1+l2)*.03; L_=L if L<=c_-e_ else c_-e_*np.exp(-(L-c_+e_)/e_); u=v/L
    ax=(P[c]-P[a])/np.linalg.norm(P[c]-P[a]); k=P[b]-P[a]; k=k-ax*(k@ax); e=tn(ax,u)@k; e-=u*(e@u); e/=np.linalg.norm(e)
    if kp>0: o=np.array(pole,float); o-=u*(o@u); o/=np.linalg.norm(o); e=e*(1-kp)+o*kp; e-=u*(e@u); e/=np.linalg.norm(e)
    x=(l1*l1+L_*L_-l2*l2)/(2*L_); kn=h+u*x+e*np.sqrt(max(0,l1*l1-x*x)); wr=h+u*L_; D=M[p][:3,:3]@R0[p].T; q1=tn(D@(P[b]-P[a]),kn-h)@D; q2=tn(q1@(P[c]-P[b]),wr-kn)@q1
    for j,Q,X_ in((a,q1*ka,h),(b,q2*kb,kn),(c,low,wr),(d,paw,wr+low@(P[d]-P[c]))): M[j]=np.eye(4); M[j][:3,:3]=Q@R0[j]; M[j][:3,3]=X_
    return max(0.,L-L_)
def body(p):
    """p: tip s2 s3 nk hd y z, x roll (weight), yaw pit tilt (head), ears, tail (0 up .. 1 on the floor), sway[6], feet"""
    g=lambda k,d=0.:p.get(k,d); M=np.zeros((30,4,4)); M[:,3,3]=1; D={}
    D["spine_01"]=rot(Z,g("roll"))@rx(p["tip"]); D["spine_02"]=rot(Z,g("roll")*.3)@rx(p["tip"]+p["s2"]+g("br")*.5); D["spine_03"]=rot(Z,-g("roll")*.4)@rx(p["tip"]+p["s2"]+p["s3"]+g("br"))
    sp=D["spine_03"]; D["neck"]=rot(Y,g("yaw")*.4)@rot(Z,g("tilt")*.3)@rx(p["tip"]+p["s2"]+p["s3"]+p["nk"]+g("pit")*.4); D["head"]=rot(Y,g("yaw"))@rot(Z,g("tilt"))@rx(p["tip"]+p["s2"]+p["s3"]+p["nk"]+p["hd"]+g("pit"))
    for s in "LR": e=g("ear"+s); D["ear_"+s]=D["head"]@rot(Y,(-1 if s=="L" else 1)*e*-.8)@rx(e*.5)
    k=g("tail"); acc=np.eye(3); sw=p.get("sway",[0]*6); up=p.get("tup",[0]*6)
    for i in range(6):
        ki=float(np.clip(k*1.6-.12*i,0,1)) if 0<k<1 else k; D_=Ro.from_rotvec(ki*Ro.from_matrix(TS[i]).as_rotvec()).as_matrix(); acc=rot(Y,sw[i])@rx(up[i])@acc; D[f"tail_0{i+1}"]=acc@D_
    for i in order:
        n=names[i]
        if n[:8] in("foreleg_","forepaw_","hindleg_","hindpaw_"): continue
        q=par[i]; M[i,:3,:3]=(D[n]@R0[i]) if n in D else R0[i]; M[i,:3,3]=P[i]+np.array([g("x"),p["y"],p["z"]])-P[idx["spine_01"]] if q<0 else M[q,:3,3]+M[q,:3,:3]@R0[q].T@(P[i]-P[q])
    sh=0.
    for s,q in(("L",-1),("R",1)):
        f=p["feet"]["fore"+s]; pr=rot(Y,f.get("yaw",0))@rx(f.get("pitch",0)); goal=f["p"]+np.array([0,max(0.,-.4-(f["p"][1]+(PV[idx["forepaw_"+s]]@pr.T)[:,1].min())),0]); sh=max(sh,leg2(M,"foreleg_shoulder_"+s,"foreleg_upper_"+s,"foreleg_lower_"+s,"forepaw_"+s,goal,rx(f.get("low",0)),pr,None,0,np.array([q*HF[0],HF[1],HF[2]])*f.get("gl",0)))
        f=p["feet"]["hind"+s]; pr=rot(Y,f.get("yaw",0))@rx(f.get("pitch",0)); goal=f["p"]+np.array([0,max(0.,-.4-(f["p"][1]+(PV[idx["hindpaw_"+s]]@pr.T)[:,1].min())),0]); sh=max(sh,leg2(M,"hindleg_hip_"+s,"hindleg_upper_"+s,"hindleg_lower_"+s,"hindpaw_"+s,goal,rx(f.get("low",0)),pr,(q*HP[0],HP[1],-1),f.get("kp",0),np.array([q*HG[0],HG[1],HG[2]])*f.get("kp",0),1+HK[0]*f.get("kp",0),1+HK[1]*f.get("kp",0)))
    return M,sh
def tailset(dy,ph=(8,30,58,88,116,140)):      # the tail on the floor: where each piece points
    D=rx(SIT["tip"]); o=[]
    for i in range(6):
        j=idx[f"tail_0{i+1}"]; d_=np.array([np.sin(np.radians(ph[i])),dy[i]/26,np.cos(np.radians(ph[i]))]); D=tn(D@(bones.E_[j]-bones.P[j]),d_)@D; o.append(D.copy())
    D0=rx(SIT["tip"]); return o
GLI=[idx[x] for x in('foreleg_shoulder_L','foreleg_shoulder_R','hindleg_hip_L','hindleg_hip_R')]; SCI=[idx[x+sd] for x in('hindleg_hip_','hindleg_upper_','hindleg_lower_') for sd in 'LR']
def packT(M,t,tol=.12,tolm=.12):
    """keep only the pictures that straight lines between neighbours cannot replace"""
    M=np.array(M); G_=np.cbrt(np.linalg.det(M[:,:,:3,:3])); N=M.copy(); N[:,:,:3,:3]/=G_[:,:,None,None]; c=pack(N,1.); q,r=c["q"],c["r"]
    s=np.stack([np.einsum("nba,nb->na",N[:,par[i],:3,:3],M[:,i,:3,3]-M[:,par[i],:3,3])/G_[:,par[i]][:,None] for i in GLI],1); z=np.stack([G_[:,i]/G_[:,par[i]] for i in SCI],1)[:,:,None]; keep=[0]; a=0; n=len(t)
    def ok(a,b):
        i=np.arange(a+1,b)[:,None,None]; f=(t[a+1:b]-t[a])/(t[b]-t[a]); Q=q[a]*(1-f)[:,None,None]+q[b]*f[:,None,None]; Q/=np.linalg.norm(Q,axis=-1,keepdims=True); d=np.abs((Q*q[a+1:b]).sum(-1)).clip(0,1)
        if np.degrees(2*np.arccos(d)).max()>tol: return False
        return all(np.abs(z[a]*(1-f).reshape(-1,*[1]*(z.ndim-1))+z[b]*f.reshape(-1,*[1]*(z.ndim-1))-z[a+1:b]).max()<tolm for z in(r,s,z*40))
    while a<n-1:
        b=a+1
        while b+1<n and b-a<40 and ok(a,b+1): b+=1
        keep.append(b); a=b
    k=np.array(keep); return dict(M=M[k],q=q[k],r=r[k],s=s[k],z=z[k,:,0],t=t[k])
def feet(k): return {n:(dict(p=v[0]*(1-k)+v[1]*k,low=62*k,pitch=5*k,kp=k,yaw=(-10 if n[-1]=="R" else 10)*k) if n[0]=="h" else dict(p=v[0]*(1-k)+v[1]*k,low=-4*k,gl=k)) for n,v in FS.items()}
SITM=lambda **k:body(dict(SIT,tail=1.,feet=feet(1.),**k))[0]
TS[:]=tailset((5,0,-1,0,0,1))
