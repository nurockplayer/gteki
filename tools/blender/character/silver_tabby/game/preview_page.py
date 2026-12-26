"""Build the standalone motion preview page."""
import sys,io,base64,json; from preview_poses import *; import preview_poses as pw; from scipy.spatial.transform import Rotation as Ro
OUT=sys.argv[1]; g=np.load(S+"glb.npz"); K=np.load(S+"clips.npz"); off=g["off"]; ex_=json.load(open(S+"speeds.json")); ex=ex_["calib"]; ex["run"]=ex_["variants"]["run_a"]["calib_mps"]; GAME={"run":"run_a"};   # the game plays run_a for the run
b64=lambda a:base64.b64encode(np.ascontiguousarray(a).tobytes()).decode(); f4=lambda a:b64(np.asarray(a).astype("<f4"))
b_=io.BytesIO(); Image.open(__import__("os").environ["CAT_SRC"]+"/coat.png").convert("RGB").resize((1024,1024),Image.LANCZOS).save(b_,"WEBP",quality=88,method=6); open(OUT+"/cat-texture-1024.webp","wb").write(b_.getvalue())
GL=[idx[x] for x in('foreleg_shoulder_L','foreleg_shoulder_R','hindleg_hip_L','hindleg_hip_R')]
ZL=[idx[x+s_] for x in('hindleg_hip_','hindleg_upper_','hindleg_lower_') for s_ in 'LR']; G3=lambda m:np.cbrt(np.linalg.det(m[:3,:3])); uni=lambda M:np.array([np.r_[np.c_[m[:3,:3]/G3(m),m[:3,3]],m[3:4]] for m in M]); zl=lambda M:np.array([G3(M[i])/G3(M[par[i]]) for i in ZL])
gl=lambda M:np.array([M[par[i]][:3,:3].T@(M[i][:3,3]-M[par[i]][:3,3]) for i in GL]).ravel()
def full(s): return s if s.shape[1]==4 else np.concatenate([s,np.tile(LOC[GL[2:],:3,3],(len(s),1,1))],1)
def loc(M): return np.array([Ro.from_matrix(M[i][:3,:3] if par[i]<0 else M[par[i]][:3,:3].T@M[i][:3,:3]).as_quat() for i in range(30)]).ravel()
bd=bind.copy(); bd[:,:3,3]+=off; ib=np.linalg.inv(bd); H=[0,215,-50]; pz={}
def P(k,n,t=None,M=None,mid=(0,160,20),say=""): M=pose(t) if M is None else M; pz[k]=dict(n=n,q=f4(loc(uni(M))),s=f4(gl(uni(M))),z=f4(zl(M)),r=(M[0][:3,3]+off).tolist(),mid=list(mid),say=say)
P("stand","站好",{}); P("sit","坐下",M=pw.SITM(),mid=(0,150,20)); P("up","抬頭",T_["up"]); P("nod","低頭",T_["nod"]); P("turn","轉頭",T_["turn"]); P("tilt","歪頭",T_["tilt"]); P("ears","耳朵往後",T_["ears"])
P("paw","舉前腳",M=pw.lift(),mid=(0,160,0)); P("sitpaw","坐著舉手",M=pw.sit_paw(),mid=(0,150,10)); P("reach","伸前腳",M=pw.stretch(),mid=(0,160,-15)); P("hind","抬後腳",dict(hindleg_hip_L=[(X,38)],hindleg_upper_L=[(X,-42)],hindleg_lower_L=[(X,12)],hindpaw_L=[(X,-20)])); P("bend","側彎",dict(spine_02=[(Y,18)],spine_03=[(Y,18)],neck=[(Y,14)],head=[(Y,16)],tail_01=[(Y,-12)],tail_02=[(Y,-12)])); P("tail","甩尾",T_["tail"])
say={k:"" for k in("idle","cycle","sit","walk","trot","run","turn_l")}; cl={}
K=dict(K); K.update({c+"|z":np.ones((len(K[c+"|t"]),6)) for c in ("idle","sit","sit_down","stand_up") if c+"|z" not in K}); J=[("sit_down",0,9),("sit",0,3.6),("stand_up",0,9),("idle",0,1.6)]; T0=0.; parts={x:[] for x in "tqrsz"}
for c_,a_,end_ in J:
    t_=K[c_+"|t"]; i_=t_<=end_; [parts[x].append(K[c_+"|"+x][i_]) for x in "qrsz"]; parts["t"].append(t_[i_]+T0); T0=parts["t"][-1][-1]+.0001
for x in "tqrsz": K["cycle|"+x]=np.concatenate(parts[x])
for i_ in range(1,len(K["cycle|q"])): K["cycle|q"][i_]*=np.where((K["cycle|q"][i_]*K["cycle|q"][i_-1]).sum(-1,keepdims=True)<0,-1,1)
for k,n in(("idle","待機"),("cycle","坐下再起身"),("sit","坐著"),("walk","走路"),("trot","小跑"),("run","快跑"),("turn_l","轉身")): c=GAME.get(k,k); cl[k]=dict(n=n,t=f4(K[c+"|t"]),q=f4(K[c+"|q"]),r=f4(K[c+"|r"]+off),v=ex.get(k,0) if k!="turn_l" else 0,say=say[k],**({"s":f4(full(K[c+"|s"]))} if c+"|s" in K else {}),**({"z":f4(K[c+"|z"])} if c+"|z" in K else {}))
pv=part[None]; nh=int((part!=4).sum())*3; tri=g["i"].reshape(-1,3)[np.argsort(part==4,kind="stable")];   # two-sided whiskers last, after nh
D=dict(p=f4(g["p"]),nn=f4(g["n"]),u=f4(g["uv"]),i=b64(tri.astype("<u2")),o=b64(g["o"].astype("u1")),w=b64(g["q"].astype("u1")),nh=nh,par=[int(x) for x in par],sh=[int(x) for x in GL],zl=[int(x) for x in ZL],order=[int(x) for x in order],ib=f4(ib[:,:3,:]),lt=f4(LOC[:,:3,3]),off=off.tolist(),poses=pz,clips=cl,tex="data:image/webp;base64,"+base64.b64encode(b_.getvalue()).decode())
H_=open(__import__("os").path.dirname(__file__)+"/preview.html").read().replace("/*DATA*/null",json.dumps(D)); open(OUT+"/cat-motion-preview.html","w").write(H_); print("page",round(len(H_)/1e6,2),"MB, texture",len(b_.getvalue())//1000,"KB")
