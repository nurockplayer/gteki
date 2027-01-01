from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

# Builds the assistance-window front sign from the shared staff-window atlas.
# Only rows 0..304 (the front panel, ~5:1) change; rows >= 305 stay byte-identical.

root = Path(__file__).resolve().parent
parent = root.parent
base = Image.open(parent / 'full.png').convert('RGB')
W, SIGN_H = base.size[0], 305

FONT = '/System/Library/Fonts/ヒラギノ角ゴシック W6.ttc'
IVORY = '#faf6e6'
NAVY = '#142638'
BLUE = '#144584'

sign = Image.new('RGB', (W, SIGN_H), IVORY)
d = ImageDraw.Draw(sign)

# Blue square information icon on the left.
side = 205
icon_x = 46
icon_y = (SIGN_H - side) // 2
d.rectangle((icon_x, icon_y, icon_x + side - 1, icon_y + side - 1), BLUE)
d.text((icon_x + side / 2, icon_y + side / 2 - 6), 'i',
       font=ImageFont.truetype(FONT, 158), fill='white', anchor='mm')

# Text block optically balanced in the space right of the icon.
cx = 900
d.text((cx, 108), '駅員窓口', font=ImageFont.truetype(FONT, 106),
       fill=NAVY, anchor='mm')
d.text((cx, 224), 'Staff Assistance', font=ImageFont.truetype(FONT, 66),
       fill=NAVY, anchor='mm')

base.paste(sign, (0, 0))
base.save(root / 'full.png')
base.resize((768, 768), Image.Resampling.LANCZOS).save(root / 'mobile.png')
