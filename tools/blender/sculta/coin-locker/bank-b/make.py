from PIL import Image, ImageDraw, ImageFont
from pathlib import Path

root = Path(__file__).resolve().parent
parent = root.parent
im = Image.open(parent / 'full.png').convert('RGB')
d = ImageDraw.Draw(im)

w6 = '/System/Library/Fonts/ヒラギノ角ゴシック W6.ttc'
w8 = '/System/Library/Fonts/ヒラギノ角ゴシック W8.ttc'
def label(x, y, s, size, c, weight=w6):
    d.text((x, y), s, font=ImageFont.truetype(weight, size), fill=c, anchor='mm')

teal = '#0a4d59'
plate_teal = '#0c5663'
white = 'white'
yellow = '#ffb43a'

# Header strip 1536x164: deep teal, white suitcase pictogram, white コインロッカー, yellow B.
d.rectangle((0, 0, 1535, 163), teal)
d.rounded_rectangle((72, 18, 128, 60), 13, outline=white, width=10)
d.rounded_rectangle((34, 46, 166, 136), 16, white)
for x in (68, 130):
    d.rectangle((x - 7, 47, x + 7, 135), teal)
d.rounded_rectangle((50, 130, 72, 153), 8, white)
d.rounded_rectangle((128, 130, 150, 153), 8, white)
label(732, 82, 'コインロッカー', 118, white)
label(1385, 82, 'B', 134, yellow, w8)

# Twenty number plates at the original UV rects: (i%5*290, 180+i//5*102, +285, +97).
for i in range(20):
    x = i % 5 * 290
    y = 180 + i // 5 * 102
    d.rounded_rectangle((x, y, x + 285, y + 97), 9, plate_teal)
    label(x + 143, y + 48, f'B {i+1:02}', 78, white, w8)

im.save(root / 'full.png')
im.resize((768, 768), Image.Resampling.LANCZOS).save(root / 'mobile.png')