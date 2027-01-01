from PIL import Image,ImageDraw,ImageFont
from glob import glob
from pathlib import Path
img=Image.new('RGB',(1536,1536),'#eeeede')
d=ImageDraw.Draw(img)
ink='#17283c'
def tx(x,y,t,size,c='white',a='mm'):
    jp=any(ord(ch)>255 for ch in t)
    file=glob('/System/Library/Fonts/*角* W6.ttc')[0] if jp else '/System/Library/Fonts/Supplemental/Arial Bold.ttf'
    d.text((x,y),t,font=ImageFont.truetype(file,size),fill=c,anchor=a)
def rect(x,y,w,h,c,r=0):
    d.rounded_rectangle((x,y,x+w-1,y+h-1),r,c)
rect(0,0,1536,1536,'#081119')
# LED arrow, amber ticket emblem, contactless ring, side label.
d.polygon([(382,72),(690,377),(594,474),(463,337),(463,688),(305,688),(305,337),(174,474),(76,377)],fill='#52ff98')
for i in range(0,768,16):
    d.line((i,0,i,768),'#112822',2)
    d.line((0,i,768,i),'#112822',2)
rect(774,6,756,756,'#ffcb15',47)
rect(937,160,430,247,ink,28)
rect(980,202,344,163,'#ffcb15')
rect(980,240,344,37,ink)
tx(1152,530,'きっぷ',110,ink)
tx(1152,664,'Tickets',78,ink)
for r,c in [(380,'#08111a'),(355,'#60eaff'),(320,'#0761dc'),(270,'#114caa')]:
    d.ellipse((384-r,1152-r,384+r,1152+r),fill=c)
tx(384,1092,'IC',202)
tx(384,1274,'タッチ',72)
rect(768,768,768,768,'#148f51')
tx(1152,1070,'IC',221)
tx(1152,1284,'カード',101)
root=Path(__file__).resolve().parent
img.save(root/'full.png')
img.resize((768,768),Image.Resampling.LANCZOS).save(root/'mobile.png')
