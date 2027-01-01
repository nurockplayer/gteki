from PIL import Image,ImageDraw,ImageFont
from pathlib import Path
root=Path(__file__).resolve().parent
im=Image.new('RGB',(1536,1536),'#faf8ee')
d=ImageDraw.Draw(im)
def label(x,y,s,size,c):
    d.text((x,y),s,font=ImageFont.truetype('/System/Library/Fonts/ヒラギノ角ゴシック W6.ttc',size),fill=c,anchor='mm')
ink='#142638'

d.rectangle((0,0,1535,599),'#1248a3')
label(768,146,'のりこし精算機',181,'white')
label(768,335,'Fare Adjustment',106,'#d4eeff')
label(768,507,'精算・チャージ',91,'white')
d.rectangle((0,620,1023,1259),'#ecf6ff')
d.rectangle((0,620,1023,731),'#103b79')
label(512,678,'精算のご案内',66,'white')
label(512,852,'きっぷを入れてください',72,ink)
d.rounded_rectangle((195,955,829,1180),26,'#1365b5')
label(512,1064,'IC チャージ',80,'white')
for i,t in enumerate(['きっぷ','紙幣','おつり','精算券']):
    y=620+i*150
    d.rectangle((1040,y,1535,y+137),ink)
    label(1288,y+68,t,88,'white')
d.rectangle((0,1290,499,1535),'#155364')
label(250,1412,'IC',162,'white')
im.save(root/'full.png')
im.resize((768,768),Image.Resampling.LANCZOS).save(root/'mobile.png')
