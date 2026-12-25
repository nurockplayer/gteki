"""Poses shown on the preview page."""
from sit_motion import *; from arm_pose import arm
def rest(): return pose({}),1,(0,120,-50)
def reach(a=(36,38,8,-42),x=4,z=87,y=204,out=2,tw=-2,hd=2,yaw=4,pit=4,gl=(0,12,-4),st=(10,-12),el=3):
    f=feet(0.); f["hindL"]["p"]=f["hindL"]["p"]+[0,0,st[0]]; f["hindR"]["p"]=f["hindR"]["p"]+[0,0,st[1]]
    M,_=body(dict(STAND,hd=hd,nk=2,yaw=yaw,pit=pit,roll=-1.5,x=x,y=y,z=z,tip=1,feet=f)); return arm(M,"L",*a,out=out,tw=tw,glide=gl,el=el)
def sitp(a,x=3.5,out=-4,tw=2,hd=-6,yaw=-6,pit=4,tilt=4,gl=(2,12,-3),fr=(3,-6),el=6):
    f=feet(1.); f["foreR"]["p"]=f["foreR"]["p"]+[fr[0],0,fr[1]]
    M,_=body(dict(SIT,hd=hd,yaw=yaw,pit=pit,tilt=tilt,roll=-1.5,x=x,tail=1.,feet=f)); return arm(M,"L",*a,out=out,tw=tw,glide=gl,el=el)
sit_paw=lambda:sitp((54,90,74,-4),gl=(0,10,-3),out=-3,el=6)
lift=lambda:reach(a=(28,54,22,-40),gl=(0,10,-2))
stretch=lambda:reach(a=(56,65,53,-14),gl=(0,11,-4),hd=5,pit=5)
POSES=dict(rest=rest,sit=lambda:(SITM(),1,(0,130,-40)),lift=lambda:(lift(),1,(0,130,-60)),reach=lambda:(stretch(),1,(0,130,-60)),sitpaw=lambda:(sit_paw(),1,(0,170,-50)))

both=lambda n,l:{n+"_L":l,n+"_R":l}
T_=dict(rest={},
 fore_fwd=dict(foreleg_shoulder_L=[(X,52)],foreleg_upper_L=[(X,-8)],foreleg_lower_L=[(X,-8)],forepaw_L=[(X,-22)],foreleg_shoulder_R=[(X,-4)],foreleg_upper_R=[(X,-14)],forepaw_R=[(X,18)]),
 elbow_wrist=dict(foreleg_shoulder_R=[(X,24)],foreleg_upper_R=[(X,42)],foreleg_lower_R=[(X,-78)],forepaw_R=[(X,-44)]),
 hind=dict(hindleg_hip_L=[(X,36)],hindleg_hip_R=[(X,-34)]),
 knee_hock=dict(hindleg_hip_L=[(X,45)],hindleg_upper_L=[(X,-60)],hindleg_lower_L=[(X,50)],hindpaw_L=[(X,-20)]),
 arch=dict(spine_01=[(X,18)],spine_02=[(X,-20)],spine_03=[(X,-22)]),
 bend=dict(spine_02=[(Y,22)],spine_03=[(Y,22)],neck=[(Y,15)]),
 nod=dict(spine_03=[(X,-4)],neck=[(X,-26)],head=[(X,-9)]), up=dict(neck=[(X,1)],head=[(X,32)]), turn=dict(neck=[(Y,14)],head=[(Y,40)]), tilt=dict(head=[(Z,32),(Y,-26)]),
 ears=dict(ear_L=[(X,42)],ear_R=[(X,42)]), tail=dict(tail_01=[(Y,20),(X,30)],tail_02=[(Y,25),(X,30)],tail_03=[(Y,25),(X,25)],tail_04=[(Y,20),(X,20)]))
