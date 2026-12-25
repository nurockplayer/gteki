"""Write the idle and sitting clips; prints how far paws slide and how well the clips join."""
from sit_clips import *
K=dict(np.load(S+"clips-gaits.npz")); sk=np.unique(F[part==0]); full={}
for n in CL:
    M,t,sh=make(n,60); full[n]=(M,t); c=packT(M,t); 
    for k,v in c.items(): K[n+"|"+k]=v
    d=[]; 
    for s in("forepaw_L","forepaw_R","hindpaw_L","hindpaw_R"):
        p=M[:,idx[s],:3,3]; v=np.abs(np.diff(p[:,[0,2]],axis=0)).max(1); on=(p[1:,1]<P[idx[s],1]+1.)&(p[:-1,1]<P[idx[s],1]+1.); run=0; m=0
        for a,b in zip(on,v): run=run+b if a else 0; m=max(m,run)
        d.append(round(float(m),1))
    q=pack(M,1.)["q"]; w=np.stack([(Ro.from_quat(q[:-1,i]).inv()*Ro.from_quat(q[1:,i])).as_rotvec() for i in range(30)],1)*180/np.pi; a=np.linalg.norm(np.diff(w,axis=0),axis=-1); s_=np.linalg.norm(w,axis=-1); i,j=np.unravel_index(s_.argmax(),s_.shape); k,l=np.unravel_index(a.argmax(),a.shape)
    lo=min(((skin(m)[sk][:,1].min()),round(float(x),2)) for m,x in list(zip(M,t))[::3]); print(n,"keys",len(t),"->",len(c["t"]),"| paw moves while down mm",d,"| lowest",round(float(lo[0]),1),lo[1],"| fastest",names[j],round(float(s_[i,j]),1),"deg/frame at",round(float(t[i]),2),"| jump",names[l],round(float(a[k,l]),1),round(float(t[k]),2))
np.savez(S+"clips.npz",**K)
for a,b in(("sit_down","sit"),("sit","sit"),("idle","idle")): print("join",a,"->",b,"mm",np.abs(skin(full[a][0][-1])-skin(full[b][0][0])).max().round(2))
print("sit -> stand_up",np.abs(skin(full["sit"][0][0])-skin(full["stand_up"][0][0])).max().round(2),"stand_up -> idle",np.abs(skin(full["stand_up"][0][-1])-skin(full["idle"][0][0])).max().round(2),"idle -> sit_down",np.abs(skin(full["idle"][0][0])-skin(full["sit_down"][0][0])).max().round(2))
