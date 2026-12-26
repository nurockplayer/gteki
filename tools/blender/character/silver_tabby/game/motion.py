"""Curves, limb solving and clip packing shared by every motion."""
# the new cat's own walk, trot and gallop, built from Muybridge's cat plate (1887): paths of the four paws, a back that bends, shoulder blades that glide. mm, y up, forward = -z
import numpy as np, sys; from rig import *; from scipy.spatial.transform import Rotation as Ro; from scipy.interpolate import PchipInterpolator, CubicSpline
P=B.P; R0=B.R; tn=B.turn; rx=lambda g:rot(X,g); PV={idx[a+s]:V[W[:,idx[a+s]]>.6]-P[idx[a+s]] for a in("forepaw_","hindpaw_") for s in "LR"}
def per(keys):      # smooth loop through (phase, value) pairs
    k=sorted((p%1,v) for p,v in keys); p=np.array([a for a,_ in k]); v=np.array([b for _,b in k]); f=CubicSpline(np.r_[p,p[0]+1],np.r_[v,v[0]],bc_type="periodic"); return lambda x:float(f((x-p[0])%1+p[0]))
def crv(keys): p,v=zip(*keys); f=PchipInterpolator(p,v); return lambda x:float(f(np.clip(x,p[0],p[-1])))
wave=lambda mean,amp,peak,n=1:(lambda x:mean+amp*np.cos(2*np.pi*n*(x-peak)))
SHORT={}; SOFT=.05
def two(h,goal,k1,r2,k0):      # two-link leg: directions of the upper and lower part, bending the way it bends at rest
    l1,l2=np.linalg.norm(k1),np.linalg.norm(r2); v=goal-h; L=np.linalg.norm(v); m=(l1+l2)*.998; c=(l1+l2)*.996; d=(l1+l2)*SOFT; L_=max(L if L<=c-d else c-d*np.exp(-(L-c+d)/d),abs(l1-l2)*1.02); m=L_; u=v/L; ax=k1+r2; ax=ax/np.linalg.norm(ax); e=k0-ax*(k0@ax); e=tn(ax,u)@e; e-=u*(e@u); e/=np.linalg.norm(e); x=(l1*l1+L_*L_-l2*l2)/(2*L_); kn=h+u*x+e*np.sqrt(max(0,l1*l1-x*x)); return kn,h+u*L_,max(0.,L-m)
def step(u,g):      # where the ball of the paw is: u = phase since touch-down. returns z (from under the joint), height, stance?, swing phase w
    d=g["duty"]; a,b=g["td"],g["lo"]
    if u<d: return a+(b-a)*u/d,0.,True,u/d
    w=(u-d)/(1-d); v=(b-a)/d*(1-d); lg=g.get("lag",0.); w0=w; w=w-lg*w*w*(1-w); m0,m1=v*g.get("m0",.75),v*g.get("m1",1.)/(1+lg); z=(2*w**3-3*w**2+1)*b+(w**3-2*w**2+w)*m0+(-2*w**3+3*w**2)*a+(w**3-w**2)*m1
    return z,g["lift"]*g["shape"](w0),False,w0
def frame(x,G,amp=1.,extra=None):
    """one instant of a gait: x = phase 0..1, amp = 0 stands, 1 full gait"""
    M=np.zeros((30,4,4)); M[:,3,3]=1; g_=lambda n,dflt=0.:(G[n](x) if callable(G.get(n)) else G.get(n,dflt)); A=lambda n,d0=0.:d0+(g_(n,d0)-d0)*amp
    hp,hc,fx=A("hip",205),A("chest",203),A("flex"); 
    c=0.
    for _ in range(12):      # the slope of the back that puts the chest at its height
        dh=(rx(c+fx)@(P[idx["spine_02"]]-P[idx["spine_01"]])+rx(c)@(P[idx["spine_03"]]-P[idx["spine_02"]]))[1]; c+=np.degrees((hc-hp-dh)/110.)
    D={n:np.eye(3) for n in names}; yw,rl=A("yaw"),A("roll"); bend=A("bend")
    D["spine_01"]=rot(Y,yw-bend)@rot(Z,rl)@rx(c+fx); D["spine_02"]=rot(Y,yw*.2)@rot(Z,rl*.2)@rx(c); D["spine_03"]=rot(Y,-yw*.7+bend)@rot(Z,-A("roll_c"))@rx(c-fx*.8)
    D["neck"]=rot(Y,bend*1.8)@rx(A("neck")); D["head"]=rot(Y,bend*2.4)@rx(A("head")); 
    for s in "LR": D["ear_"+s]=D["head"]@rx(A("ear"))
    tl=np.eye(3); 
    for i in range(6): tl=rot(Y,(G["tail_y"](x-.07*i) if "tail_y" in G else 0)*amp)@rx((G["tail"][i](x) if callable(G["tail"][i]) else G["tail"][i])*amp)@tl; D[f"tail_0{i+1}"]=tl
    M[0,:3,:3]=R0[0]; M[0,:3,3]=P[0]+[A("sway"),hp-P[idx["spine_01"]][1],A("surge")]; sl=np.zeros((2,3)); q=[]
    for i in order[1:]:
        n=names[i]; p=par[i]; 
        if n[:8] in("foreleg_","forepaw_","hindleg_","hindpaw_"): continue
        M[i,:3,:3]=D[n]@R0[i]; M[i,:3,3]=M[p,:3,3]+M[p,:3,:3]@R0[p].T@(P[i]-P[p])
    for s,sg in(("L",-1),("R",1)):
        for kind in("fore","hind"):
            a,b,c_,d=[idx[k+s] for k in(("foreleg_shoulder_","foreleg_upper_","foreleg_lower_","forepaw_") if kind=="fore" else ("hindleg_hip_","hindleg_upper_","hindleg_lower_","hindpaw_"))]; g=G[kind]; u=(x-G["td_"+kind+s])%1; z,y,st,w=step(u,g); p=par[a]; h=M[p,:3,3]+M[p,:3,:3]@R0[p].T@(P[a]-P[p])
            base=P[a][2]; ball0=np.array([0,-P[d][1],-20. if kind=="fore" else -24.]); rest_z=(P[d]+ball0)[2]; zz=rest_z+(base+z-rest_z)*amp; yy=y*amp; xx=P[d][0]*(1+(g.get("in",.75)-1)*amp)+g.get("side",0)*amp*(1-2*u/g["duty"] if st else 2*(w*w*(3-2*w))-1)*-1
            key="st" if st else "sw"; pitch=g["paw_"+key](w)*amp      # paw against the ground, heel up = negative
            if kind=="fore":
                gl=g["glide"](u)*amp; h=h+np.array([0,g.get("rise",lambda q:0)(u)*amp,gl]); fl=g["wrist_"+key](w)*amp; r2lo=P[d]-P[c_]; hang=0. if st else g["hang"](w)*amp
            else: mu=g["shank_"+key](w)*amp
            up=0.
            for it in range(4):
                if kind=="fore":
                    r=(P[c_]-P[b])+rx(-fl)@r2lo; pr=rx(pitch)
                    for _ in range(3):
                        goal=np.array([xx,yy+up,zz])-pr@ball0; kn,wr,sh=two(h,goal,P[b]-P[a],r,P[b]-P[a]); q1=tn(P[b]-P[a],kn-h); q2=tn(q1@r,wr-kn)@q1; q3=q2@rx(-fl)
                        if st or hang<=0: break
                        lo=q3@rx(-25); pr=rx(pitch)@Ro.from_rotvec(hang*Ro.from_matrix(rx(pitch).T@lo).as_rotvec()).as_matrix()
                else:
                    pr=rx(pitch); met=rx(mu); goal=np.array([xx,yy+up,zz])-pr@ball0; hock=goal-met@(P[d]-P[c_]); kn,wr,sh=two(h,hock,P[b]-P[a],P[c_]-P[b],P[b]-P[a]); q1=tn(P[b]-P[a],kn-h); q2=tn(q1@(P[c_]-P[b]),wr-kn)@q1; q3=met; wr=wr+met@(P[d]-P[c_])
                dip=-.4-(goal[1]+(PV[d]@pr.T)[:,1].min())
                if dip<=.05: break
                up+=dip
            SHORT[kind,s]=max(SHORT.get((kind,s),(0,0)),(sh,round(u,2))); hk=kn+q2@(P[c_]-P[b])
            for j,Q_,X_ in((a,q1,h),(b,q2,kn),(c_,q3,hk),(d,pr,wr if kind=="fore" else hk+met@(P[d]-P[c_]))): M[j,:3,:3]=Q_@R0[j]; M[j,:3,3]=X_
    return M
def pack(M,T):
    n=len(M); q=np.zeros((n,30,4))
    for i in range(30):
        q[:,i]=Ro.from_matrix(M[:,i,:3,:3] if par[i]<0 else np.einsum("nba,nbc->nac",M[:,par[i],:3,:3],M[:,i,:3,:3])).as_quat()
        for k in range(1,n):
            if q[k,i]@q[k-1,i]<0: q[k,i]*=-1
    sh=np.stack([np.einsum("nba,nb->na",M[:,par[i],:3,:3],M[:,i,:3,3]-M[:,par[i],:3,3]) for i in(idx["foreleg_shoulder_L"],idx["foreleg_shoulder_R"])],1)
    return dict(M=M,q=q,r=M[:,0,:3,3],s=sh,t=np.linspace(0,T,n))
def loop(G,n): return pack(np.array([frame(k/n%1,G) for k in range(n+1)]),G["T"])
lift=lambda pk:crv([(0,0),(.08,.38),(pk,1),(.8,.62),(.92,.36),(1,0)])
