"""idle, sit, sit_down and stand_up as functions of time."""
from sit_motion import *
sn=lambda t,T,ph=0.:np.sin(2*np.pi*(t/T-ph)); bump=lambda t,a,w:float(np.exp(-((t-a)/w)**2))
flick=lambda t,a:(ramp(t,a,a+.07)-ramp(t,a+.09,a+.26))      # an ear twitches and comes back
def tipflick(t,a,A):      # the end of the tail beats once to each side
    e=ramp(t,a,a+.15)*(1-ramp(t,a+.75,a+1.15)); return [0,0,0,A*.35*e*np.sin((t-a)*7.),A*.7*e*np.sin((t-a)*7.-.5),A*e*np.sin((t-a)*7.-1.)]
def bend(sw,rg,t,n):      # tail wave; the first and last moments of a loop agree because every period divides it
    return [sw[i]+n[i] for i in range(6)]
TI=10.
def idle(t):
    env=ramp(t,0,.9)*(1-ramp(t,9.1,10)); br=sn(t,2.5)*env; w=hold([(0,0),(1.6,0),(2.5,1),(5.2,1),(6.3,-.8),(8.6,-.8),(9.6,0),(10,0)])(t)      # weight from one side to the other
    yaw=hold([(0,0),(1.9,0),(2.3,27),(4.0,27),(4.4,8),(5.4,8),(5.85,-31),(7.7,-31),(8.2,0),(10,0)])(t); pit=hold([(0,0),(1.9,0),(2.35,4),(4.0,4),(4.4,-9),(5.4,-9),(5.9,6),(7.7,6),(8.2,0),(10,0)])(t); tilt=hold([(0,0),(5.9,0),(6.5,-5),(7.6,-5),(8.1,0),(10,0)])(t)
    f=feet(0.); sway=[4*env*sn(t,5,.08*i) for i in range(6)]; e=tipflick(t,4.3,16)
    st=ramp(t,8.75,8.85)*(1-ramp(t,9.15,9.27)); f["foreR"]["p"]=f["foreR"]["p"]+np.array([0,9*st,-2*st]); f["foreR"]["pitch"]=-22*st; f["foreR"]["low"]=-14*st      # shifts one paw and puts it back
    return dict(STAND,y=205+.7*br-(.8*abs(w)+1.4)*env,x=4.5*w,roll=-1.6*w,s3=0.,br=.9*br,nk=(-3+.7*sn(t,2.5,.12))*env,hd=2.5*env-.4*br,yaw=yaw,pit=pit,tilt=tilt,earR=30*flick(t,3.1)+8*(yaw<0)*0,earL=30*flick(t,6.9)+22*flick(t,7.2),sway=[a+b for a,b in zip(sway,e)],tup=[2*env*sn(t,5,.1*i+.2) for i in range(6)],feet=f)
def sitting(t):
    br=sn(t,2.5); yaw=hold([(0,0),(3.6,0),(4.05,-30),(5.9,-30),(6.4,24),(8.1,24),(8.6,0),(10,0)])(t); pit=hold([(0,0),(3.6,0),(4.1,5),(5.9,5),(6.4,-7),(8.1,-7),(8.6,0),(10,0)])(t); tilt=hold([(0,0),(4.6,0),(5.0,8),(5.7,8),(6.2,0),(10,0)])(t)
    e=tipflick(t,1.2,12); g=tipflick(t,7.0,15)
    return dict(SIT,y=SIT['y']+.3*br,s3=SIT['s3']+1.0*br,s2=SIT['s2']+.4*br,hd=SIT['hd']-1.1*br,yaw=yaw,pit=pit,tilt=tilt,tail=1.,earL=30*flick(t,2.6),earR=30*flick(t,5.3)+22*flick(t,5.6),sway=[a+b for a,b in zip(e,g)],feet=feet(1.))
def stepper(name,steps,t,lift,pitch):
    """walk one paw from the standing spot to the sitting spot in steps (start, end, share travelled); k = how far it has come"""
    k=0.; up=0.; pt=0.
    a=0.
    for t0,t1,b in steps:
        w=np.clip((t-t0)/(t1-t0),0,1); k+=(b-a)*s3(w) if w<1 else (b-a); a=b
        if 0<w<1: up=lift*np.sin(np.pi*w)**1.3; pt=pitch*np.sin(np.pi*w)**1.7
    return k,up,pt
def lower(t,q):      # q: timing of everything. stand (0) to sit (1)
    f={}; kk=q["fold"](t)
    for n,v in FS.items():
        k,up,pt=stepper(n,q["steps"][n],t,q["lift"][n[:4]],q["pt"][n[:4]]); h=n[0]=="h"; lo=62*kk if h else -4*k; f[n]=dict(p=v[0]*(1-k)+v[1]*k+np.array([0,up,0]),low=lo+(pt*.6 if h else pt),pitch=pt+(5*kk if h else 0),kp=kk if h else 0,yaw=((-10 if n[-1]=="R" else 10)*k) if h else 0,gl=0 if h else kk)
    b=q["drop"](t); c=q["back"](t); m=lambda n,x:STAND[n]*(1-x)+SIT[n]*x; tp=q["tip"](t)
    return dict(tip=m("tip",tp),s2=m("s2",tp)+q["round"](t),s3=m("s3",tp)-q["round"](t)*.3,nk=m("nk",tp)+q["nod"](t),hd=m("hd",tp)-q["nod"](t)*.5,y=m("y",b),z=m("z",c),x=q["side"](t),roll=-q["side"](t)*.35,yaw=q["look"](t),earL=q["ears"](t),earR=q["ears"](t),tail=q["tail"](t),sway=q["sway"](t),feet=f)
E1=lambda a,b:(lambda t:float(ramp(t,a,b)))
def settle(a,b,o=.035,c=.35):      # goes down, sinks a little too far, comes back
    return lambda t:float(ramp(t,a,b)+o*(ramp(t,b-.12,b+.02)*(1-ramp(t,b+.02,b+c))))
TD,TU=1.4,1.15
DOWN=dict(steps=dict(hindL=[(.10,.32,.52),(.54,.70,1.)],hindR=[(.29,.52,.80),(.70,.84,1.)],foreL=[(.92,1.06,1.)],foreR=[(1.04,1.18,1.)]),lift=dict(hind=16,fore=6),pt=dict(hind=-26,fore=-14),fold=E1(.34,.98),drop=settle(.30,1.0,.006),tip=settle(.28,1.02,.008),back=E1(.22,.95),round=hold([(0,0),(.12,0),(.5,-7),(1.05,0),(1.4,0)]),nod=hold([(0,0),(.45,-10),(1.1,1.5),(1.4,0)]),side=hold([(0,0),(.08,0),(.21,5),(.42,-5),(.62,3),(.8,-2),(1.,0),(1.4,0)]),look=lambda t:0.,ears=lambda t:0.,tail=E1(.42,1.36),sway=lambda t:[0]*6)
R=lambda t:TU-t
def rev(steps): return steps
UP=dict(steps=dict(hindL=[(R(.90),R(.70),.42),(R(.50),R(.30),1.)],hindR=[(R(1.06),R(.90),.30),(R(.72),R(.50),1.)],foreL=[(R(.95),R(.82),1.)],foreR=[(R(1.04),R(.92),1.)]),lift=dict(hind=15,fore=6),pt=dict(hind=-24,fore=-14),fold=E1(R(.72),R(.08)),drop=E1(R(.78),R(.06)),tip=E1(R(.72),R(.04)),back=E1(R(.86),R(.12)),round=hold([(0,0),(R(.95),0),(R(.42),-8),(R(.02),0),(TU,0)]),nod=hold([(0,0),(R(.98),0),(R(.38),-13),(TU,0)]),side=hold([(0,0),(R(1.05),1),(R(.9),-3),(R(.76),4),(R(.6),-4),(R(.4),4),(R(.2),0),(TU,0)]),look=lambda t:0.,ears=lambda t:0.,tail=E1(R(.8),R(.0)),sway=lambda t:[0]*6)
sit_down=lambda t:lower(t,DOWN); stand_up=lambda t:lower(TU-t,UP)
CL=dict(idle=(idle,TI),sit=(sitting,TI),sit_down=(sit_down,TD),stand_up=(stand_up,TU))
def make(n,fps=60): f,T=CL[n]; t=np.linspace(0,T,int(round(T*fps))+1); o=[body(f(x)) for x in t]; return np.array([a for a,_ in o]),t,np.array([b for _,b in o])
