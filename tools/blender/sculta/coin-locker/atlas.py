from PIL import Image,ImageDraw,ImageFont
from pathlib import Path
root=Path(__file__).resolve().parent
im=Image.new('RGB',(1536,1536),'#faf8ee')
d=ImageDraw.Draw(im)
def label(x,y,s,size,c):
    d.text((x,y),s,font=ImageFont.truetype('/System/Library/Fonts/ヒラギノ角ゴシック W6.ttc',size),fill=c,anchor='mm')
ink='#142638'
d.rectangle((0,0,1535,163),ink)
d.rounded_rectangle((38,46,152,136),14,'white')
d.rounded_rectangle((74,22,116,55),8,outline='white',width=8)
for x in [64,126]:d.line((x,46,x,136),ink,8)
label(607,79,'コインロッカー',109,'#ffab36')
label(1262,83,'Lockers',91,'white')
for i in range(20):
    x=i%5*290;y=180+i//5*102
    d.rounded_rectangle((x,y,x+285,y+97),9,ink)
    label(x+143,y+48,f'A {i+1:02}',75,'white')
d.rectangle((0,600,699,989),'#ffdf42')
label(350,678,'ご利用のご案内',67,ink)
for i,t in enumerate(['① 荷物を入れる','② コインを入れる','③ 鍵を回して抜く']):label(350,778+i*78,t,51,ink)
d.rectangle((710,600,1519,804),ink)
label(1114,702,'小型   400円',131,'white')
d.rectangle((0,1010,739,1509),'#e8eff1')
label(370,1082,'ご利用方法',69,ink)
for i,t in enumerate(['荷物','硬貨','鍵']):
    x=25+i*236
    d.rounded_rectangle((x,1165,x+205,1447),20,ink)
    label(x+102,1230,str(i+1),70,'#ffc75f')
    label(x+102,1352,t,57,'white')
im.save(root/'full.png')
im.resize((768,768),Image.Resampling.LANCZOS).save(root/'mobile.png')
