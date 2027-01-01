from PIL import Image, ImageDraw, ImageFont
from glob import glob
from pathlib import Path
import math

root = Path(__file__).resolve().parent
base = Image.open(root.parent / 'full.png').convert('RGB')
im = base.copy()
d = ImageDraw.Draw(im)

w6_path = glob('/System/Library/Fonts/*角* W6.ttc')[0]
w9_path = glob('/System/Library/Fonts/*角* W9.ttc')[0]


def tx(x, y, t, size, c, anchor='mm', bold=False):
    f = ImageFont.truetype(w9_path if bold else w6_path, size)
    d.text((x, y), t, font=f, anchor=anchor, fill=c)


# ---------------- vermilion sunset door graphic ----------------
POLY = [(0, 935), (735, 1080), (501, 1535), (0, 1535)]
door = Image.new('RGB', im.size, '#d92f1d')
dd = ImageDraw.Draw(door)


def lerp(a, b, t):
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))


top = (0xd9, 0x2f, 0x1d)
mid = (0xef, 0x4a, 0x26)
horizon_c = (0xff, 0x6b, 0x35)
for y in range(935, 1536):
    if y < 1340:
        c = lerp(top, mid, (y - 935) / (1340 - 935))
    else:
        c = lerp(mid, horizon_c, min(1.0, (y - 1340) / 40))
    dd.line([(0, y), (735, y)], fill=c)

# sun disc
SUN = (566, 1150, 80)
dd.ellipse((SUN[0] - SUN[2], SUN[1] - SUN[2], SUN[0] + SUN[2], SUN[1] + SUN[2]), '#ffe2a0')
dd.ellipse((SUN[0] - 62, SUN[1] - 62, SUN[0] + 62, SUN[1] + 62), '#ffd076')

# sea
SEA_TOP = 1352
dd.rectangle((0, SEA_TOP, 800, 1535), '#c22c1c')
for x in range(0, 800, 8):
    yw = SEA_TOP + 9 * math.sin(x / 46.0)
    dd.rectangle((x, round(yw), x + 8, 1535), '#c22c1c')
# wave bands with curled crests (original simple waves)
for k, (base_y, amp, color) in enumerate([(1392, 11, '#ab2418'), (1458, 10, '#932016'), (1518, 9, '#7c1a12')]):
    for x in range(0, 800, 8):
        yw = base_y + amp * math.sin(x / 42.0 + k * 1.1)
        dd.rectangle((x, round(yw), x + 8, 1535), color)
    for x0 in range(-36 + k * 28, 760, 84):
        dd.arc((x0, base_y - 26, x0 + 84, base_y + 26), 188, 352,
               fill='white' if k == 0 else '#ffe6c8', width=6)

# name and small English line
dd.text((258, 1160), '夕凪', font=ImageFont.truetype(w9_path, 158), anchor='mm', fill='white')
# tracked small SUNSET
f_small = ImageFont.truetype(w6_path, 42)
letters = 'SUNSET'
gap = 10
widths = [f_small.getlength(ch) for ch in letters]
total = sum(widths) + gap * (len(letters) - 1)
sx = 258 - total / 2
for ch, wch in zip(letters, widths):
    dd.text((sx + wch / 2, 1284), ch, font=f_small, anchor='mm', fill='white')
    sx += wch + gap

mask = Image.new('L', im.size, 0)
ImageDraw.Draw(mask).polygon(POLY, fill=255)
ImageDraw.Draw(mask).rectangle((0, 1535, 1536, 1536), fill=0)
im.paste(door, (0, 0), mask)
d = ImageDraw.Draw(im)


# ---------------- bottom row: 10 warm fruit products ----------------
def fruit_apple(c, cx, cy):
    c.ellipse((cx - 21, cy - 14, cx + 21, cy + 25), fill='#e23a2d', outline='#8a1a13', width=2)
    c.line([(cx, cy - 12), (cx + 3, cy - 25)], fill='#6b3a1c', width=4)
    c.polygon([(cx + 3, cy - 21), (cx + 12, cy - 30), (cx + 23, cy - 27), (cx + 15, cy - 18)],
              fill='#3f8f3a', outline='#256023')
    c.line([(cx + 6, cy - 21), (cx + 18, cy - 26)], fill='#256023', width=1)
    c.ellipse((cx - 14, cy - 8, cx - 5, cy + 2), fill='#ffb3a6')


def fruit_strawberry(c, cx, cy):
    body = [(cx - 17, cy - 11), (cx - 19, cy - 1), (cx - 15, cy + 11), (cx - 8, cy + 21),
            (cx, cy + 27), (cx + 8, cy + 21), (cx + 15, cy + 11), (cx + 19, cy - 1),
            (cx + 17, cy - 11), (cx + 10, cy - 18), (cx, cy - 15), (cx - 10, cy - 18)]
    c.polygon(body, fill='#e5354b', outline='#8a1524')
    for dx, dy in [(-9, -4), (-2, -7), (6, -4), (-12, 5), (-4, 3), (5, 3), (12, 6),
                   (-6, 13), (2, 14), (8, 14), (0, 21)]:
        c.ellipse((cx + dx - 1, cy + dy - 2, cx + dx + 2, cy + dy + 1), fill='#ffe08a')
    calyx = [(cx, cy - 15), (cx - 6, cy - 25), (cx - 16, cy - 27), (cx - 10, cy - 19),
             (cx - 22, cy - 18), (cx - 12, cy - 12), (cx - 17, cy - 8), (cx - 6, cy - 12),
             (cx + 6, cy - 12), (cx + 17, cy - 8), (cx + 12, cy - 12), (cx + 22, cy - 18),
             (cx + 10, cy - 19), (cx + 16, cy - 27), (cx + 6, cy - 25)]
    c.polygon(calyx, fill='#3f8f3a', outline='#256023')
    c.line([(cx, cy - 18), (cx, cy - 27)], fill='#256023', width=3)
    c.ellipse((cx - 13, cy - 2, cx - 6, cy + 6), fill='#ff9aa8')


def fruit_mandarin(c, cx, cy):
    c.ellipse((cx - 21, cy - 13, cx + 21, cy + 24), fill='#ff9a1f', outline='#b65a0a', width=2)
    c.line([(cx, cy - 13), (cx + 2, cy - 22)], fill='#6b3a1c', width=3)
    c.polygon([(cx + 2, cy - 15), (cx + 10, cy - 27), (cx + 23, cy - 25), (cx + 14, cy - 14)],
              fill='#3f8f3a', outline='#256023')
    c.line([(cx + 5, cy - 16), (cx + 19, cy - 23)], fill='#256023', width=1)
    c.ellipse((cx - 14, cy - 5, cx - 6, cy + 4), fill='#ffd28a')


def fruit_persimmon(c, cx, cy):
    c.ellipse((cx - 22, cy - 11, cx + 22, cy + 24), fill='#f27c1e', outline='#9c3f0c', width=2)
    cal = [(cx, cy - 13), (cx - 19, cy - 17), (cx - 15, cy - 9), (cx - 25, cy - 4),
           (cx - 7, cy - 7), (cx - 4, cy - 18), (cx, cy - 12), (cx + 4, cy - 18),
           (cx + 7, cy - 7), (cx + 25, cy - 4), (cx + 15, cy - 9), (cx + 19, cy - 17)]
    c.polygon(cal, fill='#6f7a2a', outline='#444d16')
    c.ellipse((cx - 3, cy - 15, cx + 3, cy - 9), fill='#4a3620')
    c.ellipse((cx - 13, cy - 3, cx - 4, cy + 6), fill='#ffc38a')


def fruit_apricot(c, cx, cy):
    c.ellipse((cx - 18, cy - 15, cx + 18, cy + 24), fill='#ffc04d', outline='#b37312', width=2)
    c.line([(cx, cy - 15), (cx - 3, cy - 2), (cx - 1, cy + 10), (cx, cy + 24)],
           fill='#b37312', width=2)
    c.line([(cx + 1, cy - 15), (cx + 3, cy - 25)], fill='#6b3a1c', width=3)
    c.polygon([(cx + 3, cy - 17), (cx + 11, cy - 28), (cx + 23, cy - 26), (cx + 14, cy - 16)],
              fill='#4f8a2e', outline='#2c5a1a')
    c.ellipse((cx - 12, cy - 7, cx - 5, cy + 2), fill='#ffe3a6')


def fruit_yuzu(c, cx, cy):
    c.ellipse((cx - 21, cy - 13, cx + 21, cy + 24), fill='#f5d62c', outline='#9c860c', width=2)
    c.ellipse((cx - 5, cy - 19, cx + 5, cy - 11), fill='#e6c21f', outline='#9c860c', width=2)
    c.line([(cx + 5, cy - 16), (cx + 14, cy - 27), (cx + 24, cy - 24), (cx + 14, cy - 14)],
           fill='#4f8a2e')
    c.line([(cx + 5, cy - 16), (cx + 23, cy - 24)], fill='#2c5a1a', width=1)
    for dx, dy in [(-10, 12), (8, 14), (14, 0), (-14, 0), (0, 16)]:
        c.ellipse((cx + dx - 2, cy + dy - 2, cx + dx + 2, cy + dy + 2), fill='#d9b51a')
    c.ellipse((cx - 14, cy - 6, cx - 6, cy + 3), fill='#fff3b0')


def fruit_peach(c, cx, cy):
    c.ellipse((cx - 21, cy - 13, cx + 21, cy + 24), fill='#ffb09a', outline='#b85a48', width=2)
    c.line([(cx, cy - 13), (cx + 4, cy - 2), (cx + 2, cy + 10), (cx, cy + 24)],
           fill='#c96a58', width=2)
    c.line([(cx, cy - 13), (cx + 1, cy - 25)], fill='#6b3a1c', width=3)
    c.polygon([(cx + 1, cy - 15), (cx + 10, cy - 27), (cx + 23, cy - 25), (cx + 14, cy - 14)],
              fill='#3f8f3a', outline='#256023')
    c.line([(cx + 4, cy - 16), (cx + 19, cy - 23)], fill='#256023', width=1)
    c.ellipse((cx - 14, cy - 5, cx - 6, cy + 4), fill='#ffe0d6')


def fruit_pomegranate(c, cx, cy):
    c.ellipse((cx - 20, cy - 10, cx + 20, cy + 24), fill='#c62a3a', outline='#7a1220', width=2)
    crown = [(cx - 8, cy - 9), (cx - 10, cy - 25), (cx - 4, cy - 18), (cx, cy - 28),
             (cx + 4, cy - 18), (cx + 10, cy - 25), (cx + 8, cy - 9)]
    c.polygon(crown, fill='#b02333', outline='#7a1220')
    c.line([(cx - 12, cy - 2), (cx + 8, cy - 6)], fill='#8f1b28', width=2)
    c.ellipse((cx - 13, cy - 1, cx - 5, cy + 8), fill='#f07a86')


def fruit_grape(c, cx, cy):
    c.line([(cx - 1, cy - 17), (cx + 4, cy - 28)], fill='#6b3a1c', width=4)
    c.polygon([(cx + 3, cy - 24), (cx + 12, cy - 34), (cx + 23, cy - 30), (cx + 13, cy - 21)],
              fill='#3f8f3a', outline='#256023')
    c.line([(cx + 5, cy - 23), (cx + 19, cy - 29)], fill='#256023', width=1)
    rows = [(-16, [-6, 6]), (-7, [-15, 0, 15]), (3, [-10, 4]), (13, [-4, 9])]
    for dy, xs in rows:
        for dx in xs:
            c.ellipse((cx + dx - 8, cy + dy - 8, cx + dx + 8, cy + dy + 8),
                      fill='#9a3f8f', outline='#59215a', width=2)
            c.ellipse((cx + dx - 5, cy + dy - 5, cx + dx - 1, cy + dy - 1), fill='#d78bcc')


def fruit_chestnut(c, cx, cy):
    body = [(cx - 19, cy + 13), (cx - 14, cy - 1), (cx - 7, cy - 15), (cx, cy - 24),
            (cx + 7, cy - 15), (cx + 14, cy - 1), (cx + 19, cy + 13), (cx + 13, cy + 22),
            (cx + 5, cy + 25), (cx - 5, cy + 25), (cx - 13, cy + 22)]
    c.polygon(body, fill='#9a4f22')
    c.ellipse((cx - 12, cy + 9, cx + 12, cy + 24), fill='#e0b074')
    c.polygon(body, outline='#59280d')
    c.line([(cx, cy - 23), (cx + 3, cy - 30)], fill='#4a2a12', width=3)
    c.ellipse((cx - 12, cy - 3, cx - 7, cy + 4), fill='#c98450')


FRUITS = [
    ('りんご', '#c22a20', fruit_apple),
    ('いちご', '#d9465f', fruit_strawberry),
    ('みかん', '#ee7414', fruit_mandarin),
    ('かき', '#a8501a', fruit_persimmon),
    ('あんず', '#e0a126', fruit_apricot),
    ('ゆず', '#bf9f1c', fruit_yuzu),
    ('もも', '#f2937c', fruit_peach),
    ('ざくろ', '#8c1f30', fruit_pomegranate),
    ('ぶどう', '#742a60', fruit_grape),
    ('くり', '#7b3f1e', fruit_chestnut),
]

for i, (name, bg, draw_fruit) in enumerate(FRUITS):
    x0, y0 = i * 150, 600
    d.rectangle((x0, y0, x0 + 149, y0 + 243), bg)
    d.rounded_rectangle((x0 + 7, y0 + 12, x0 + 143, y0 + 166), 23, '#fff9e3')
    tx(x0 + 75, y0 + 61, name, 29 if len(name) < 4 else 23, '#182235')
    tx(x0 + 75, y0 + 105, 'FRESH', 17, '#182235')
    cx, cy = x0 + 75, y0 + 178
    d.ellipse((cx - 36, cy - 36, cx + 36, cy + 36), '#fff1cf', outline='white', width=4)
    draw_fruit(d, cx, cy)
    tx(x0 + 75, y0 + 224, '駅 の 雫', 14, 'white')

im.save(root / 'full.png')
im.resize((768, 768), Image.Resampling.LANCZOS).save(root / 'mobile.png')
