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
# 0..463 fare card
rect(0,0,1536,464,'#756ba4')
rect(0,0,1536,14,'#71689e')
tx(768,91,'指定席券売機',110)
tx(768,190,'Reserved Seat Ticket Machine',51)
tx(768,269,'新幹線・特急　　指定席・自由席　　定期券',44)
rect(0,324,1536,140,'#fcfbf4')
rect(47,348,112,92,'#217851',18)
d.ellipse((84,358,114,388),'white')
d.line([(68,370),(83,409),(126,409),(141,429)],'white',10)
tx(196,393,'きっぷの購入・お受取り',55,ink,'lm')
tx(1484,394,'Tickets & Pick-up',44,'#236049','rm')
# 464..567 status strip
rect(0,464,1536,104,'#008faf')
tx(768,513,'●　こちらの券売機をご利用いただけます　　Available',48)
# screen left 1100 x 720 at y=568
rect(0,568,1100,720,'#192d46')
rect(0,568,1100,107,'#174e78')
tx(38,618,'ご希望のメニューをお選びください',38,'white','lm')
rect(840,590,226,62,'#f4f6f5',10)
tx(953,621,'English',32,ink)
for i,(j,e,c) in enumerate([('新幹線','Shinkansen','#00776a'),('特急列車','Limited Express','#286092'),('指定席','Reserved Seat','#315482'),('自由席','Non-Reserved','#316288'),('予約の受取','Pick up tickets','#873d66'),('定期券','Commuter Pass','#6a5592')]):
    x=30+i%2*526
    y=699+i//2*158
    rect(x,y,512,141,'#91afbf',15)
    rect(x+2,y+2,508,137,c,14)
    tx(x+245,y+48,j,47)
    tx(x+245,y+102,e,28,'#e2f0f7')
    tx(x+477,y+71,'›',49)
tx(37,1210,'お支払い　現金・クレジットカード',30,'#c5d5dd','lm')
rect(837,1177,229,71,'#e8ba46',11)
tx(952,1213,'案内  Help',29,ink)
for i,(j,e) in enumerate([('カード','CARD'),('紙幣','BANKNOTES'),('硬貨','COINS'),('きっぷ','TICKETS'),('おつり','CHANGE'),('取消','CANCEL')]):
    x=i%3*512
    y=1288+i//3*124
    rect(x,y,512,124,'#e8e8de')
    tx(x+256,y+37,j,53,ink)
    tx(x+256,y+95,e,29,ink)
for i,t in enumerate('123456789*0#'):
    x=1100+i%3*144
    y=568+i//3*144
    rect(x,y,144,144,'#303e49')
    tx(x+72,y+72,t,84)
# Independent laminated service label and contactless reader.
rect(1100,1144,144,144,'#f8f7e9')
for i,c in enumerate('お問合せ'):tx(1172,1164+i*34,c,30,ink)
rect(1244,1144,144,144,'#203650')
for r in [18,30,42]:d.arc((1294-r,1198-r,1294+r,1198+r),310,410,'#acf5e9',5)
tx(1316,1255,'IC',33)
for i,n in enumerate(['full','mobile']):
    img.resize((1536>>i,1536>>i),Image.Resampling.LANCZOS).save(n+'.png',optimize=True)
