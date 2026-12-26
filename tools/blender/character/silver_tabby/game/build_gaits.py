"""Write the locomotion clips and their ground speeds."""
import json,sys; import motion; from gaits import *
K={}; N={}; cal={}; var={}
def put(name,c):
    for k,v in c.items(): K[name+"|"+k]=v
def speed(G): return stride(G)/G["T"]/1000
def go(name,G,n=48): motion.SHORT.clear(); put(name,loop(G,n)); N[name]=G; print(name,"stride",round(stride(G)),"mm",round(G["T"],3),"s",round(speed(G),3),"m/s short",{k[0]+k[1]:round(float(v[0]),1) for k,v in motion.SHORT.items()})
go("walk",walk(),56); go("trot",trot()); go("run",gallop(T=.25,stride_=800,dh=.29,df=.24),60)
go("trot_a",trot(T=.30,rf=96,rb=110,hf=102,hb=104)); go("trot_b",trot(T=.295,rf=90,rb=102,hf=96,hb=98,low=10,bob=5.5))
go("run_a",gallop(T=.25,stride_=870,dh=.275,df=.222,flx=1.1),60); go("run_b",gallop(T=.245,stride_=860,dh=.275,df=.222,off=.09),60)
W=N["walk"]; sm=lambda x:x*x*(3-2*x); n=36
put("start",pack(np.array([frame((1-(1-k/n)*.4/W["T"])%1,W,sm(min(1,k/n*1.15))) for k in range(n+1)]),.4)); put("stop",pack(np.array([frame((k/n*.4/W["T"])%1,W,1-sm(max(0,min(1,k/n*1.15-.1)))) for k in range(n+1)]),.4))
def turn(sg):
    G=walk(T=.533,rf=22,rb=22,hf=20,hb=20,low=5); G.update(sway=0,bend=sg*7,yaw=wave(sg*2,1.5,.05),roll=wave(-sg*2,1.5,.3),tail_y=lambda x:-sg*4)
    for k,v in(("fore",19),("hind",-28)): g=G[k]; g["side"]=sg*v; g["lift"]*=.8; g["in"]=.9; g["paw_st"]=crv([(0,0),(.75,0),(1,-16)]); g["paw_sw"]=crv([(0,-16),(.4,-30),(1,0)])
    G["fore"]["wrist_st"]=crv([(0,-2),(1,4)]); G["fore"]["wrist_sw"]=crv([(0,4),(.4,55),(.85,4),(1,-2)]); G["hind"]["shank_st"]=crv([(0,2),(1,-10)]); G["hind"]["shank_sw"]=crv([(0,-10),(.4,-18),(1,2)]); G["fore"]["glide"]=per([(0,-4),(.3,0),(.62,4),(.8,0)])
    return G
go("turn_l",turn(1)); go("turn_r",turn(-1))
np.savez(S+"clips-gaits.npz",**K); ex={}; ex["calib"]=dict(walk=speed(N["walk"]),trot=speed(N["trot"]),run=speed(N["run"]),turn=1.4726215563702156); ex["variants"]={k:dict(calib_mps=speed(N[k]),cycle_s=N[k]["T"],nominal_speed_mps=1.45 if k[0]=="t" else 3.4) for k in("run_a","trot_a","run_b","trot_b")}; json.dump(ex,open(S+"speeds.json","w"))
