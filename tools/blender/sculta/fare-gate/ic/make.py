from PIL import Image,ImageDraw,ImageFont
from pathlib import Path

root=Path(__file__).resolve().parent
img=Image.open(root.parent/'full.png').convert('RGB')
d=ImageDraw.Draw(img)

# Replace the upper-right paper ticket quadrant only (x >= 768, y < 768).
d.rectangle((768,0,1535,767),fill='#081119')
FIELD=(774,6,756,756)
d.rounded_rectangle((FIELD[0],FIELD[1],FIELD[0]+FIELD[2]-1,FIELD[1]+FIELD[3]-1),47,'#0a5cde')

# Contactless pictogram: centre dot with radiating arcs on both sides.
cx,cy=1152,238
d.ellipse((cx-34,cy-34,cx+34,cy+34),fill='white')
for r in (112,184):
    box=(cx-r,cy-r,cx+r,cy+r)
    d.arc(box,132,228,fill='white',width=38)
    d.arc(box,-48,48,fill='white',width=38)

# Bold white IC.
font='/System/Library/Fonts/Supplemental/Arial Bold.ttf'
d.text((cx,566),'IC',font=ImageFont.truetype(font,330),fill='white',anchor='mm')

img.save(root/'full.png')
img.resize((768,768),Image.Resampling.LANCZOS).save(root/'mobile.png')
