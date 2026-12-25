"""Bring the painted cat to 4,990 triangles; the paws, face and tail tip keep more."""
# back under 5,000 triangles: take them from the flattest places; face, paws, whiskers and collar stay as they are
import sys,numpy as np; from decimate import M_; from bones import G; from scipy.spatial import cKDTree; import bones as B
S=B.S; idx=B.idx; HEEL=.52; goal=int(sys.argv[1]) if len(sys.argv)>1 else 4990; kf=float(sys.argv[2]) if len(sys.argv)>2 else 1.
d=np.load(__import__("os").environ["CAT_SRC"]+"/mesh.npz"); v=G(d["v"]).astype(float); n=G(d["n"]); f=d["f"].astype(np.int64); w=np.load(__import__("os").environ["CAT_SRC"]+"/mesh-weights.npz")["w"]; part=d["part"]
# round the end of the tail: split its few large faces once, new points on the curve the normals describe
def rounder(v,n,f,uv,w,part):
    tl=w[:,idx["tail_06"]]>.35; ky=np.unique(np.round(v,2),axis=0,return_inverse=True)[1].ravel(); N=np.zeros((ky.max()+1,3)); fn=np.cross(v[f[:,1]]-v[f[:,0]],v[f[:,2]]-v[f[:,0]])
    for k in range(3): np.add.at(N,ky[f[:,k]],fn)
    N=(N/(np.linalg.norm(N,axis=1)[:,None]+1e-9))[ky]; s_=np.sign((N*n).sum(1)); N*=np.where(s_==0,1,s_)[:,None]
    V_,N_,W_=[list(x) for x in(v,n,w)]; mid={}; out=[]; pt=[]; ou=[]
    def m(a,b):
        e=(min(a,b),max(a,b))
        if e not in mid:
            a,b=e; d_=v[b]-v[a]; p=(v[a]+v[b])/2-((d_@N[a])*N[a]-(d_@N[b])*N[b])/8; q=N[a]+N[b]; mid[e]=len(V_); V_.append(p); N_.append(q/np.linalg.norm(q)); W_.append((w[a]+w[b])/2)
        return mid[e]
    for t,p,u in zip(f.tolist(),part.tolist(),uv):
        S_=[tl[t[i]] and tl[t[(i+1)%3]] for i in range(3)]; c=sum(S_)
        if c==0: new=[t]
        elif c==3: x,y,z=m(t[0],t[1]),m(t[1],t[2]),m(t[2],t[0]); new=[[t[0],x,z],[x,t[1],y],[z,y,t[2]],[x,y,z]]
        else:
            i=S_.index(True) if c==1 else (S_.index(False)+1)%3; a,b,c_=t[i],t[(i+1)%3],t[(i+2)%3]
            if c==1: x=m(a,b); new=[[a,x,c_],[x,b,c_]]
            else: x,y=m(a,b),m(b,c_); new=[[x,b,y],[a,x,y],[a,y,c_]]
        at={t[0]:u[0],t[1]:u[1],t[2]:u[2]}; at.update({mid[(min(t[i],t[(i+1)%3]),max(t[i],t[(i+1)%3]))]:(u[i]+u[(i+1)%3])/2 for i in range(3) if S_[i]}); ou+=[[at[q] for q in g_] for g_ in new]
        out+=new; pt+=[p]*len(new)
    print("tail end split: tris",len(f),"->",len(out)); return np.array(V_),np.array(N_),np.array(out,np.int64),np.array(ou),np.array(W_),np.array(pt)
v,n,f,UV_,w,part=rounder(v,n,f,d["uv"].astype(float),w,part)
pw_=w[:,[idx[a] for a in("forepaw_L","forepaw_R","hindpaw_L","hindpaw_R")]].max(1)>.5; head=(w[:,idx["head"]]+w[:,idx["ear_L"]]+w[:,idx["ear_R"]])>.6; sk=np.isin(np.arange(len(v)),np.unique(f[part==0])); lock=~sk|(v[:,1]<26)|(head&((v[:,2]<-92)|(v[:,1]>300))); sc=np.ones(len(v)); sc[head]=25.; arm=(v[:,1]>27)&(v[:,1]<205)&(v[:,2]<2)&~head; sc[arm]=kf
tl=w[:,[idx["tail_05"],idx["tail_06"]]].sum(1)>.5; sc[tl]=8.; sc[w[:,idx['tail_06']]>.35]=60.; print("tail end points",int(tl.sum()),"tris",int(tl[f].all(1).sum()))
m=M_(v,f,UV_,w,part,lock,sc); print(m.run(len(f)-goal)[:2]); v2,f2,uv2,w2,p2,used=m.out(); n2=n[used]
# how far the skin moved: dense points to the nearest triangle of the new skin
c=v2[f2]; t=cKDTree(c.mean(1)); q=np.where(sk)[0]; _,i=t.query(v[q],k=24)
def pt(p,T):
    a,b,c=T[...,0,:],T[...,1,:],T[...,2,:]; ab,ac,ap=b-a,c-a,p[:,None]-a; D=lambda x,y:(x*y).sum(-1); d1,d2=D(ab,ap),D(ac,ap); a11,a12,a22=D(ab,ab),D(ab,ac),D(ac,ac); de=a11*a22-a12**2+1e-12; s=(a22*d1-a12*d2)/de; r=(a11*d2-a12*d1)/de; ok=(s>=0)&(r>=0)&(s+r<=1); best=np.where(ok,np.linalg.norm(ap-s[...,None]*ab-r[...,None]*ac,axis=-1),1e9)
    for x,y in((a,b),(b,c),(c,a)): e=y-x; k=np.clip(D(p[:,None]-x,e)/(D(e,e)+1e-12),0,1); best=np.minimum(best,np.linalg.norm(p[:,None]-x-k[...,None]*e,axis=-1))
    return best.min(1)
e=pt(v[q],c[i]); A=arm[q]; H=head[q]
for a,b in(("front legs+chest",A),("head",H),("rest",~A&~H)): print(a,"mean mm",e[b].mean().round(2),"95%",np.percentile(e[b],95).round(2),"max",e[b].max().round(2))
cc=c.mean(1); print("tail end tris",int(tl[used][f2].all(1).sum())); print("tris",len(f2),"front legs+chest",int(((cc[:,1]>27)&(cc[:,1]<205)&(cc[:,2]<2)&(p2==0)).sum()),"head",int((head[used][f2].all(1)&(p2==0)).sum()))
# below the forearm: a long soft change-over at the wrist, and toes that hinge where the pad ends, so nothing sticks out behind when the paw hangs
ss=lambda a,b,x:(lambda t:t*t*(3-2*t))(np.clip((x-a)/(b-a),0,1)); w2=w2.copy(); s2=np.isin(np.arange(len(v2)),np.unique(f2[p2==0]))
for sd,q in(("L",-1),("R",1)):
    a,b,k=idx["forepaw_"+sd],idx["foreleg_lower_"+sd],idx["foreleg_upper_"+sd]; y,z=v2[:,1],v2[:,2]; m=s2&(v2[:,0]*q>0)&(z>-115)&(z<-20)&(y<66); jy,jz=B.P[a][1:]
    s=((jz-z)-(y-jy))/2**.5; p=ss(-9,9,s); p=np.where((z<-78)&(y<20)|(y<4)&(z<-50),1.,p); r=ss(20,56,y)*(1-p*ss(40,20,y)); r=np.where(y>56,1.,r)
    keep=ss(56,66,y)[:,None]; n_=np.zeros_like(w2); n_[:,a]=p*(1-r); n_[:,b]=(1-p)*(1-r); n_[:,k]=r; w2[m]=(w2*keep+n_*(1-keep))[m]
w2[w2<.004]=0; w2/=w2.sum(1)[:,None]
# the rim of the front pads goes into the sole, so no light shows between them
from scipy.sparse import coo_matrix; from scipy.sparse.csgraph import connected_components
ky=np.unique(np.round(v2,2),axis=0,return_inverse=True)[1].ravel(); gf=ky[f2]; nn=ky.max()+1; cc_=connected_components(coo_matrix((np.ones(len(f2)*2),(np.r_[gf[:,0],gf[:,1]],np.r_[gf[:,1],gf[:,2]])),shape=(nn,nn)),directed=False)[1][ky]; v2=v2.copy()
for k in np.unique(cc_[(v2[:,2]<-50)&(v2[:,2]>-90)&(v2[:,1]<3)]):
    m=cc_==k
    if v2[m,1].max()<2.6 and v2[m,2].max()<-55: r_=m&(v2[:,1]>1.); v2[r_,1]+=1.4; print("pad",int(m.sum()),"rim points",int(r_.sum()))
g=lambda a:np.c_[-a[:,0],a[:,2],a[:,1]]; np.savez(S+"cat.npz",v=g(v2),f=f2,n=g(n2),uv=uv2,part=p2); np.savez(S+"cat-weights.npz",w=w2)
