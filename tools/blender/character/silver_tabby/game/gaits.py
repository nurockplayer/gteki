"""walk, trot and gallop as functions of the stride."""
# the gaits themselves: numbers read off the plate (stride, contact times, reach) and fitted to this cat's leg length
from motion import *
def stride(G): return (G["fore"]["lo"]-G["fore"]["td"])/G["fore"]["duty"]
def walk(T=.62,rf=88,rb=104,hf=90,hb=102,low=11):
    d=.63
    G=dict(T=T,td_hindL=0.,td_foreL=.22,td_hindR=.5,td_foreR=.72,hip=wave(205-low,3,.25,2),chest=wave(203-low+1,2.6,.47,2),flex=wave(2,1.8,.1,2),yaw=wave(0,5,.05),roll=wave(0,4,.30),roll_c=wave(0,3.5,.05),sway=wave(0,-3,.42),neck=wave(-44,2.5,.52,2),head=wave(2,1.5,.5,2),tail=[-24,-10,-2,6,8,8],tail_y=wave(0,7,.1),ear=0,
     fore=dict(duty=d,td=-rf,lo=rb,lift=30,shape=lift(.42),**{"in":.85},glide=per([(0,-13),(.3,0),(.62,13),(.8,2)]),rise=per([(0,-3),(.3,7),(.62,0),(.8,-4)]),paw_st=crv([(0,3),(.1,0),(.72,0),(1,-34)]),paw_sw=crv([(0,-34),(.25,-60),(.6,-25),(1,3)]),wrist_st=crv([(0,-6),(.4,-9),(.8,-6),(1,10)]),wrist_sw=crv([(0,10),(.32,64),(.6,42),(.88,4),(1,-6)]),hang=crv([(0,0),(.2,.9),(.6,.7),(.9,.1),(1,0)])),
     hind=dict(duty=d,td=-hf,lo=hb,lift=20,shape=lift(.4),**{"in":.95},paw_st=crv([(0,2),(.1,0),(.68,0),(1,-36)]),paw_sw=crv([(0,-36),(.3,-46),(.7,-10),(1,2)]),shank_st=crv([(0,18),(.35,8),(.7,-10),(1,-42)]),shank_sw=crv([(0,-44),(.3,-38),(.65,2),(1,18)])))
    return G
def trot(T=.31,rf=92,rb=106,hf=98,hb=100,low=12,bob=10):
    d=.44
    G=dict(T=T,td_hindL=0.,td_foreR=.0,td_hindR=.5,td_foreL=.5,hip=wave(205-low,bob,.52,2),chest=wave(203-low,bob-.2,.52,2),flex=wave(1,3.6,.05,2),yaw=wave(0,7.2,.03),roll=wave(0,5.4,.3),roll_c=wave(0,4.5,.3),neck=wave(-60,3,.55,2),head=wave(2,1.5,.5,2),tail=[-24,-10,-2,6,8,8],tail_y=wave(0,7,.1),ear=-3,
     fore=dict(duty=d,td=-rf,lo=rb,lift=30,shape=lift(.4),**{"in":.95},glide=per([(0,-13),(.22,0),(.44,13),(.7,2)]),rise=per([(0,-3),(.22,6),(.44,0),(.75,-4)]),paw_st=crv([(0,4),(.12,0),(.66,0),(1,-42)]),paw_sw=crv([(0,-42),(.25,-70),(.6,-28),(1,4)]),wrist_st=crv([(0,-6),(.45,-12),(.8,-6),(1,14)]),wrist_sw=crv([(0,14),(.32,56),(.58,40),(.86,6),(1,-6)]),hang=crv([(0,0),(.2,.9),(.6,.7),(.9,.1),(1,0)])),
     hind=dict(duty=d,td=-hf,lo=hb,lift=30,shape=lift(.42),**{"in":1.},paw_st=crv([(0,6),(.12,0),(.62,0),(1,-44)]),paw_sw=crv([(0,-44),(.3,-54),(.7,-13),(1,6)]),shank_st=crv([(0,22),(.4,14),(.7,-12),(1,-50)]),shank_sw=crv([(0,-50),(.3,-46),(.65,0),(1,22)])))
    return G
def gallop(T=.26,stride_=670,low=12,off=.045,dh=.30,df=.25,flx=1.):
    """phase 0 = first hind paw lands (plate frame 18), .32 both push off (21), .47 first fore paw lands (22), .70 second (24)"""
    H=stride_*dh; Fo=stride_*df
    fl=per([(p,v*flx) for p,v in((.90,20),(.02,18),(.17,3),(.34,-16),(.50,-14),(.70,4))])
    fore=dict(duty=df,td=-Fo*.45,lo=Fo*.55,lift=46,shape=crv([(0,0),(.1,.36),(.36,1),(.66,.95),(.88,.62),(.95,.32),(1,0)]),**{"in":.85},glide=per([(0,-16),(.13,0),(.27,15),(.55,4),(.85,-14)]),rise=per([(0,-2),(.14,5),(.27,1),(.7,-4)]),paw_st=crv([(0,10),(.14,0),(.62,0),(1,-48)]),paw_sw=crv([(0,-48),(.2,-84),(.5,-52),(.8,-12),(1,10)]),wrist_st=crv([(0,-4),(.45,-16),(.8,-8),(1,20)]),wrist_sw=crv([(0,20),(.25,92),(.48,78),(.72,18),(.9,0),(1,-4)]),hang=crv([(0,0),(.15,.9),(.5,.7),(.8,.15),(1,0)]))
    hind=dict(duty=dh,td=-H*.56,lo=H*.44+12,lift=44,shape=crv([(0,0),(.1,.45),(.42,1),(.7,.78),(.88,.46),(.95,.26),(1,0)]),m0=.35,m1=1.,lag=1.7,**{"in":1.},paw_st=crv([(0,3),(.15,0),(.55,0),(1,-52)]),paw_sw=crv([(0,-52),(.25,-74),(.6,-30),(1,3)]),shank_st=crv([(0,36),(.4,22),(.72,-8),(1,-50)]),shank_sw=crv([(0,-50),(.25,-58),(.55,-10),(.8,30),(1,36)]))
    hind["lo"]=hind["td"]+H
    return dict(T=T,td_hindL=0.,td_hindR=off,td_foreR=.47,td_foreL=.70,hip=per([(0,186),(.13,187),(.28,198),(.42,208),(.60,212),(.80,202)]),chest=per([(0,193),(.17,199),(.33,200),(.47,192),(.66,187),(.84,188)]),flex=fl,surge=per([(0,-3),(.3,4),(.6,3),(.85,-4)]),yaw=wave(0,3.5,.1),roll=wave(0,5,.5),roll_c=wave(0,3,.7),tail_y=wave(0,7,.3),neck=lambda x:-56-.3*fl(x),head=lambda x:0,tail=[per([(0,-34),(.35,-20),(.6,-24),(.85,-36)]),per([(.1,-10),(.45,0),(.8,-8)]),-2,4,6,6],ear=-12,fore=fore,hind=hind)
