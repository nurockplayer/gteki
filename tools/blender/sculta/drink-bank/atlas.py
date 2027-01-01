from PIL import Image, ImageDraw, ImageFont
from pathlib import Path
root=Path(__file__).resolve().parent
im=Image.new('RGB',(1536,1536),'#f5f7f7')
d=ImageDraw.Draw(im)
def text(x,y,t,size,c):
    f=ImageFont.truetype('/System/Library/Fonts/ヒラギノ角ゴシック W6.ttc',size)
    d.text((x,y),t,font=f,anchor='mm',fill=c)
names='煎茶 深蒸し ほうじ茶 玄米茶 抹茶 麦茶 紅茶 香茶 和紅茶 ゆず BLACK 微糖 ラテ モカ 珈琲 ミルク 深煎り カフェ 豆乳 抹茶 りんご みかん ぶどう もも 野菜 レモン ソーダ ラムネ 天然水 炭酸水'.split()
colors='497523 155c30 914821 a88e3e 6c9f19 c59049 b66324 5f3b20 a32617 ffab09 131321 bc8133 d8b37a 7c4c31 452616 b98559 272329 6c3920 e3be77 70a32f c8271b ff8011 652579 f26b80 d24517 efac0d 169ac5 14bace 1672c6 1e3f89'.split()
for i,name in enumerate(names):
    x=i%10*150;y=i//10*300;c='#'+colors[i];coffee=10<=i<20
    d.rectangle((x,y,x+149,y+299),c)
    ink='white' if coffee else '#182235'
    if not coffee:d.rounded_rectangle((x+7,y+12,x+143,y+166),23,'#fff9e3')
    if i<10:
        for j,a in enumerate(name):text(x+75,y+84+(j-(len(name)-1)/2)*36,a,36,ink)
        for u,v in [(26,145),(106,30)]:d.ellipse((x+u,y+v,x+u+16,y+v+32),c)
    else:
        text(x+75,y+61,name,29 if len(name)<4 else 23,ink)
        text(x+75,y+105,'ROAST' if coffee else 'FRESH',17,ink)
        d.ellipse((x+36,y+134,x+114,y+211),'#f7cf84' if coffee else c,outline='white',width=4)
        d.arc((x+46,y+146,x+100,y+194),123,246,'white',5)
    text(x+75,y+222,'駅 の 雫' if not coffee else 'COFFEE',15,'white')
    hot=i in (2,7,9,11,12,13,14,16,18)
    d.rectangle((x,y+244,x+149,y+299),'#d82212' if hot else '#064bbb')
    text(x+75,y+271,str(130+i%5*10)+'円',34,'white')
d.polygon([(0,935),(735,1080),(501,1535),(0,1535)],'#009cbb')
text(293,1120,'しずく',105,'white')
text(298,1230,'STATION  DRINKS',44,'white')
d.rectangle((980,920,1519,1179),'#273542')
text(1250,1050,'取出口    ↓',76,'white')
d.rectangle((980,1200,1519,1529),'#1058ae')
text(1250,1360,'IC',204,'white')
im.save(root/'full.png')
im.resize((768,768),Image.Resampling.LANCZOS).save(root/'mobile.png')
