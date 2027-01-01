from PIL import Image, ImageDraw, ImageFont
from pathlib import Path

here = Path(__file__).resolve().parent
master = Image.open(here.parent / 'full.png').convert('RGB')
assert master.size == (1536, 1536)
im = master.copy()
d = ImageDraw.Draw(im)

W8 = ImageFont.truetype('/System/Library/Fonts/ヒラギノ角ゴシック W8.ttc', 140)
W6 = ImageFont.truetype('/System/Library/Fonts/ヒラギノ角ゴシック W6.ttc', 106)

# Replace only the top 425px; y >= 425 stays exact master pixels.
d.rectangle((0, 0, 1535, 424), '#1a125c')
d.rounded_rectangle((12, 12, 1523, 412), 20, outline='#38e8ff', width=5)
d.text((768, 134), 'Fare Adjustment', font=W8, fill='#ffffff', anchor='mm')
d.text((768, 310), 'のりこし精算機', font=W6, fill='#a8f0ff', anchor='mm')

assert im.crop((0, 425, 1536, 1536)).tobytes() == master.crop((0, 425, 1536, 1536)).tobytes()

im.save(here / 'full.png')
im.resize((768, 768), Image.Resampling.LANCZOS).save(here / 'mobile.png')