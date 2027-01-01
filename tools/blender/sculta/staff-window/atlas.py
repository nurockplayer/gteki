from PIL import Image,ImageDraw,ImageFont
from pathlib import Path
root=Path(__file__).resolve().parent
im=Image.new('RGB',(1536,1536),'#faf8ee')
d=ImageDraw.Draw(im)
def label(x,y,s,size,c):
    d.text((x,y),s,font=ImageFont.truetype('/System/Library/Fonts/ヒラギノ角ゴシック W6.ttc',size),fill=c,anchor='mm')
ink='#142638'

d.rectangle((0,0,1535,599),'#18342f')
d.rectangle((0,0,285,304),'#0b8650')
label(140,144,'i',198,'white')
label(897,95,'駅員窓口',140,'white')
label(897,240,'Information',82,'#f8f9f6')
d.rectangle((0,620,680,1500),'#ffdb55')
d.rectangle((27,649,653,1468),outline=ink,width=9)
label(340,799,'ご案内',121,ink)
for i,t in enumerate(['きっぷの変更','運賃の精算','お忘れ物']):
    label(340,1012+i*140,t,83,ink)
d.rectangle((712,620,1200,1500),'#144584')
label(957,795,'係員呼出',99,'white')
label(957,1360,'CALL',94,'white')
im.save(root/'full.png')
im.resize((768,768),Image.Resampling.LANCZOS).save(root/'mobile.png')
