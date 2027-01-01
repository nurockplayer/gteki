"""Reservation pick-up display variant for the small B2 reserved-seat kiosk.

Reads ../full.png, repaints only the header/status strip (y 0..567) and the
screen (x 0..1099, y 568..1287), and writes pickup/full.png (1536) plus
pickup/mobile.png (768) with the same UV layout. All other pixels of the base
atlas are preserved exactly.
"""
from PIL import Image, ImageDraw, ImageFont
from glob import glob
from pathlib import Path

HERE = Path(__file__).resolve().parent
W = H = 1536
JP_FONT = glob('/System/Library/Fonts/*角* W6.ttc')[0]
EN_FONT = '/System/Library/Fonts/Supplemental/Arial Bold.ttf'

INK = '#053a36'
DARK = '#031b1f'
MINT = '#2fd6b2'
MINT_HI = '#8bf4de'

orig = Image.open(HERE / '..' / 'full.png').convert('RGB')
img = orig.copy()
d = ImageDraw.Draw(img, 'RGBA')


def rgb(h):
    h = h.lstrip('#')
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def rgba(h, a=255):
    return rgb(h) + (a,)


def grad_at(top, bottom, t):
    tc, bc = rgb(top), rgb(bottom)
    return tuple(round(tc[k] + (bc[k] - tc[k]) * t) for k in range(3))


def vgrad(x, y, w, h, top, bottom, r=0):
    tc, bc = rgb(top), rgb(bottom)
    g = Image.new('RGB', (w, h))
    gd = ImageDraw.Draw(g)
    for i in range(h):
        t = i / max(h - 1, 1)
        gd.line((0, i, w, i), fill=tuple(round(tc[k] + (bc[k] - tc[k]) * t) for k in range(3)))
    if r:
        m = Image.new('L', (w, h), 0)
        ImageDraw.Draw(m).rounded_rectangle((0, 0, w - 1, h - 1), r, fill=255)
        img.paste(g, (x, y), m)
    else:
        img.paste(g, (x, y))


def font(size, jp=True):
    return ImageFont.truetype(JP_FONT if jp else EN_FONT, size)


def tx(x, y, t, size, c, a='mm', jp=None):
    if jp is None:
        jp = any(ord(ch) > 255 for ch in t)
    d.text((x, y), t, font=font(size, jp), fill=rgba(c), anchor=a)


# ---------------------------------------------------------------- header (0..567)
vgrad(0, 0, W, 464, '#041f24', '#0b4448')
d.rectangle((0, 0, W - 1, 11), fill=rgba(MINT))
d.rectangle((0, 12, W - 1, 14), fill=rgba('#1fac8e'))

# status strip
vgrad(0, 464, W, 104, '#42e2c0', '#21c2a1')
d.rectangle((0, 464, W - 1, 466), fill=rgba('#8df5dd'))

# soft mint arc motif (kept clear of text)
for r in (190, 255, 320, 385):
    d.arc((W - r, -r, W + r, r), 90, 180, fill=rgba(MINT_HI, 24), width=6)
for r in (110, 170, 230):
    d.arc((-r, 440 - r, r, 440 + r), 270, 360, fill=rgba(MINT_HI, 22), width=6)

# large title 予約きっぷ受取, split for a mint accent on きっぷ
title = [('予約', '#ffffff'), ('きっぷ', '#8ff5dd'), ('受取', '#ffffff')]
tfont = font(140)
total = sum(tfont.getlength(seg) for seg, _ in title)
cx = W / 2 - total / 2
for seg, col in title:
    adv = tfont.getlength(seg)
    d.text((cx + adv / 2, 156), seg, font=tfont, fill=rgba(col), anchor='mm')
    cx += adv
tx(W // 2, 284, 'Ticket Pick-up', 68, '#a8f7e6')
# small identifying line
idw = font(38).getlength('指定席券売機')
id_y = 366
d.line((W / 2 - idw / 2 - 46 - 120, id_y, W / 2 - idw / 2 - 46, id_y), fill=rgba('#4fe4c6'), width=3)
d.line((W / 2 + idw / 2 + 46, id_y, W / 2 + idw / 2 + 46 + 120, id_y), fill=rgba('#4fe4c6'), width=3)
tx(W // 2, id_y, '指定席券売機', 38, '#d6f6f0')
d.ellipse((W / 2 - idw / 2 - 46 - 10, id_y - 5, W / 2 - idw / 2 - 46 - 2, id_y + 3), fill=rgba('#4fe4c6'))
d.ellipse((W / 2 + idw / 2 + 46 + 2, id_y - 5, W / 2 + idw / 2 + 46 + 10, id_y + 3), fill=rgba('#4fe4c6'))
tx(W // 2, 414, 'Reserved Seat Ticket Machine', 23, '#8ad2c9')

# status line
tx(W // 2, 516, '●　予約きっぷ受取　Ticket Pick-up　ご利用いただけます　Available', 40, INK)

# ---------------------------------------------------------------- screen (0..1099, 568..1287)
vgrad(0, 568, 1100, 720, '#0b3136', '#062327')
vgrad(0, 568, 1100, 96, '#104b4f', '#0d3c40')
d.rectangle((0, 664, 1099, 667), fill=rgba(MINT))
tx(40, 616, 'ご希望のメニューをお選びください', 36, '#e8fbf6', 'lm')
tx(1060, 618, 'Please select', 26, '#93dfd2', 'rm', jp=False)

# soft arc motif bottom-right of the screen
for r in (90, 145, 200):
    d.arc((1092 - r, 1272 - r, 1092 + r, 1272 + r), 180, 270, fill=rgba(MINT_HI, 22), width=6)

# primary reservation pick-up button
BTN_T, BTN_B = '#5aefd2', '#18b596'
d.rounded_rectangle((40, 712, 1059, 945), 30, fill=rgba('#04201f'))
vgrad(40, 704, 1020, 234, BTN_T, BTN_B, r=30)
d.rounded_rectangle((40, 704, 1059, 937), 30, outline=rgba('#a4fbe9'), width=3)

# ticket pictogram
tc_y = 821
BTN_MID = '#%02x%02x%02x' % grad_at(BTN_T, BTN_B, 0.5)
d.rounded_rectangle((88, 769, 256, 873), 16, fill=rgba(INK))
d.ellipse((73, tc_y - 15, 103, tc_y + 15), fill=rgba(BTN_MID))
d.ellipse((241, tc_y - 15, 271, tc_y + 15), fill=rgba(BTN_MID))
for yy in range(778, 866, 12):
    d.line((201, yy, 201, yy + 6), fill=rgba(MINT_HI), width=4)
d.line([(214, tc_y), (240, tc_y)], fill=rgba(MINT_HI), width=7)
d.line([(230, tc_y - 11), (241, tc_y), (230, tc_y + 11)], fill=rgba(MINT_HI), width=7, joint='curve')
d.rounded_rectangle((106, 797, 184, 804), 3, fill=rgba(MINT_HI))
d.rounded_rectangle((106, 820, 164, 827), 3, fill=rgba(MINT_HI))
d.rounded_rectangle((106, 843, 176, 850), 3, fill=rgba(MINT_HI))

# primary button text
tx(298, 794, '予約きっぷの受取', 74, INK, 'lm')
tx(300, 868, 'Pick up reserved tickets', 34, '#06423c', 'lm', jp=False)
d.ellipse((945, 777, 1033, 865), fill=rgba(INK))
d.line([(976, 802), (994, tc_y), (976, 840)], fill=rgba(MINT_HI), width=8, joint='curve')

# secondary controls: purchase + help
for x, jp, en in [(40, 'きっぷの購入', 'Buy Tickets'), (566, 'ご案内', 'Help')]:
    d.rounded_rectangle((x, 1009, x + 493, 1150), 24, fill=rgba('#04201f'))
    vgrad(x, 1002, 494, 142, '#12575b', '#0b3438', r=24)
    d.rounded_rectangle((x, 1002, x + 493, 1143), 24, outline=rgba('#3fdcbb'), width=3)
    tx(x + 247, 1048, jp, 50, '#ecfff9')
    tx(x + 247, 1106, en, 32, '#93ead9', jp=False)

# footer identity line
d.line((40, 1192, 1059, 1192), fill=rgba('#1d5a5c'), width=2)
tx(550, 1236, '指定席券売機　Reserved Seat Ticket Machine', 26, '#7cc2b8')

# ---------------------------------------------------------------- restore untouched pixels
kept = Image.new('L', (W, H), 0)
kd = ImageDraw.Draw(kept)
kd.rectangle((0, 0, W - 1, 567), fill=255)
kd.rectangle((0, 568, 1099, 1287), fill=255)
img = Image.composite(img, orig, kept)

img.save(HERE / 'full.png', optimize=True)
img.resize((768, 768), Image.Resampling.LANCZOS).save(HERE / 'mobile.png', optimize=True)