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
# Each panel uses its own inset UV rectangle.
green='#146832'
rect(0,0,1024,768,green)
tx(350,200,'きっぷ',178)
tx(350,392,'Tickets',107)
tx(350,536,'乗車券',68,'#dbf2cc')
rect(686,65,4,530,'#bfddc4')
for i,t in enumerate(['近距離','短距離票','Tickets']):
    tx(854,164+i*148,t,56)
rect(0,635,1024,5,'#cce4c6')
tx(512,701,'自動券売機    Ticket Machine',49)
rect(0,768,1024,768,'#172c3f')
rect(22,786,980,118,'#115b48',12)
tx(512,842,'きっぷの種類をお選びください',53)
tx(512,953,'Select ticket type',44,'#d6f2ff')
for i,(ja,en) in enumerate([('乗車券','Tickets'),('こども','Child'),('入場券','Platform'),('その他','Other')]):
    x=42+i%2*480;y=1013+i//2*195
    rect(x,y,458,175,'#ebf4ed' if i else '#ffdc78',15)
    tx(x+229,y+56,ja,60,ink)
    tx(x+229,y+132,en,40,ink)
tx(512,1470,'日本語   |   English   |   中文',40)
for i,(ja,en) in enumerate([('きっぷ','Tickets'),('おつり','Change'),('紙幣','Bills'),('硬貨','Coins'),('とりけし','Cancel'),('ただいま発売中','In service')]):
    y=i*240
    rect(1024,y,512,240,'#eeeade' if i!=5 else '#101b22')
    c=ink if i!=5 else '#9cfad4'
    tx(1280,y+80,ja,68,c)
    tx(1280,y+173,en,53,c)
root=Path(__file__).resolve().parent
img.save(root/'full.png')
img.resize((768,768),Image.Resampling.LANCZOS).save(root/'mobile.png')
