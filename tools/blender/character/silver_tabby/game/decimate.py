"""Collapse edges without moving the painted picture."""
# move triangles from flat places to the paws. Points are only ever removed onto a neighbour, so the painted picture stays where it is.
import numpy as np, heapq
class M_:
    def __init__(s,V,F,U,W,part,lock,scale=None):
        s.V=V.copy(); s.F=[tuple(f) for f in F]; s.U=[u.copy() for u in U]; s.W=W.copy(); s.part=list(part); s.lock=lock.copy(); s.alive=[True]*len(F); s.sc=np.ones(len(V)) if scale is None else scale
        s.vt=[set() for _ in V]
        for i,f in enumerate(s.F):
            for a in f: s.vt[a].add(i)
        s.Q=np.zeros((len(V),4,4))
        for i,f in enumerate(s.F):
            q=s.q(f)
            for a in f: s.Q[a]+=q
    def q(s,f):
        a,b,c=s.V[list(f)]; n=np.cross(b-a,c-a); l=np.linalg.norm(n); 
        if l<1e-12: return np.zeros((4,4))
        n/=l; p=np.r_[n,-n@a]; return np.outer(p,p)*l/2
    def nb(s,v): return {a for t in s.vt[v] for a in s.F[t]}-{v}
    def uvmap(s,v,u):
        m=[]
        for t in s.vt[v]:
            f=s.F[t]
            if u in f: m.append((s.U[t][f.index(v)],s.U[t][f.index(u)]))
        out={}
        for t in s.vt[v]:
            f=s.F[t]
            if u in f: continue
            a=s.U[t][f.index(v)]; h=[y for x,y in m if np.abs(x-a).max()<1e-6]
            if not h: return None
            out[t]=h[0]
        return out
    def cost(s,v,u):
        if s.lock[v]: return None
        n1,n2=s.nb(v),s.nb(u); com=n1&n2; sh=[t for t in s.vt[v] if u in s.F[t]]
        if len(sh)!=2 or len(com)!=2 or len({s.part[t] for t in s.vt[v]})>1: return None
        m=s.uvmap(v,u)
        if m is None: return None
        for t in m:
            f=s.F[t]; P=s.V[list(f)]; n=np.cross(P[1]-P[0],P[2]-P[0]); P2=P.copy(); P2[f.index(v)]=s.V[u]; k=np.cross(P2[1]-P2[0],P2[2]-P2[0]); a,b=np.linalg.norm(n),np.linalg.norm(k)
            if b<1e-9 or n@k<.5*a*b: return None
            e=[np.linalg.norm(P2[i]-P2[i-1]) for i in range(3)]
            if b/max(e)**2<.1: return None
        h=np.r_[s.V[u],1.]; d=np.linalg.norm(s.V[u]-s.V[v]); A=np.trace(s.Q[v][:3,:3])
        return (h@(s.Q[v]+s.Q[u])@h)*s.sc[v]+1e-3*d*d+.4*d*np.abs(s.W[v]-s.W[u]).sum()
    def collapse(s,v,u):
        m=s.uvmap(v,u)
        for t in list(s.vt[v]):
            f=s.F[t]
            if u in f:
                s.alive[t]=False
                for a in f: s.vt[a].discard(t)
            else:
                i=f.index(v); s.U[t][i]=m[t]; g=list(f); g[i]=u; s.F[t]=tuple(g); s.vt[v].discard(t); s.vt[u].add(t)
        s.Q[u]+=s.Q[v]; s.lock[v]=True
    def run(s,n,region=None):
        H=[]; ver=np.zeros(len(s.V),int)
        def push(v):
            if region is not None and not region[v]: return
            b=[(c,u) for u in s.nb(v) if (c:=s.cost(v,u)) is not None]
            if b: c,u=min(b); heapq.heappush(H,(c,v,u,ver[v]))
        for v in range(len(s.V)):
            if s.vt[v]: push(v)
        done=0; last=0; gone=[]
        while done<n and H:
            c,v,u,k=heapq.heappop(H)
            if k!=ver[v] or not s.vt[v]: continue
            nb=s.nb(v); s.collapse(v,u); gone.append(v); done+=2; last=c
            for a in nb|{u}: ver[a]+=1; push(a)
        return done,last,gone
    def split(s,test,maxlen):
        """cut the longest edges in half where test(points) is true"""
        H=[]
        def edges(ts):
            for t in ts:
                f=s.F[t]
                for i in range(3):
                    a,b=sorted((f[i],f[i-1])); l=np.linalg.norm(s.V[a]-s.V[b])
                    if l>maxlen and test((s.V[a]+s.V[b])/2): heapq.heappush(H,(-l,a,b))
        edges([i for i in range(len(s.F)) if s.alive[i]])
        while H:
            l,a,b=heapq.heappop(H); ts=[t for t in s.vt[a]&s.vt[b]]
            if len(ts)!=2: continue
            n=len(s.V); s.V=np.vstack([s.V,(s.V[a]+s.V[b])/2]); s.W=np.vstack([s.W,(s.W[a]+s.W[b])/2]); s.lock=np.r_[s.lock,False]; s.sc=np.r_[s.sc,1.]; s.Q=np.concatenate([s.Q,np.zeros((1,4,4))]); s.vt.append(set()); new=[]
            for t in ts:
                f=s.F[t]; ia,ib=f.index(a),f.index(b); um=(s.U[t][ia]+s.U[t][ib])/2; f1,f2=list(f),list(f); f1[ib]=n; f2[ia]=n; u1,u2=s.U[t].copy(),s.U[t].copy(); u1[ib]=um; u2[ia]=um
                for x in f: s.vt[x].discard(t)
                s.alive[t]=False
                for g,uu in((f1,u1),(f2,u2)):
                    k=len(s.F); s.F.append(tuple(g)); s.U.append(uu); s.part.append(s.part[t]); s.alive.append(True); new.append(k)
                    for x in g: s.vt[x].add(k)
            edges(new)
    def out(s):
        k=[i for i in range(len(s.F)) if s.alive[i]]; F=np.array([s.F[i] for i in k]); U=np.array([s.U[i] for i in k]); p=np.array([s.part[i] for i in k]); used=np.unique(F); mp=-np.ones(len(s.V),int); mp[used]=np.arange(len(used)); return s.V[used],mp[F],U,s.W[used],p,used
