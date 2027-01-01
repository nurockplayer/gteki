from PIL import Image, ImageDraw, ImageFont
from glob import glob
from pathlib import Path

root = Path(__file__).resolve().parent
base = Image.open(root.parent / 'full.png').convert('RGB')
jp_font = glob('/System/Library/Fonts/*角* W6.ttc')[0]
en_font = '/System/Library/Fonts/Supplemental/Arial Bold.ttf'


def font(t, size):
    return ImageFont.truetype(jp_font if any(ord(ch) > 255 for ch in t) else en_font, size)


def tx(d, x, y, t, size, c='white', a='mm'):
    d.text((x, y), t, font=font(t, size), fill=c, anchor=a)


def rect(d, x, y, w, h, c, r=0):
    d.rounded_rectangle((x, y, x + w - 1, y + h - 1), r, c)


def make(name, signage, screen, draw_signage):
    img = base.copy()
    left = img.crop((0, 0, 1024, 1536))
    d = ImageDraw.Draw(left)
    draw_signage(d, signage)
    # lower 1024x768 screen area starts at y=768; status window stays at (22,786,980,118)
    rect(d, 0, 768, 1024, 768, screen['bg'])
    rect(d, 22, 786, 980, 118, screen['bar'], 12)
    tx(d, 512, 842, screen['title'], 53, screen['title_c'])
    tx(d, 512, 953, screen['sub'], 44, screen['sub_c'])
    if name == 'charge':
        for i, (amt, yen) in enumerate([('500', '500'), ('1,000', '1,000'), ('2,000', '2,000'),
                                        ('3,000', '3,000'), ('5,000', '5,000'), ('10,000', '10,000')]):
            order = [1, 2, 3, 4, 5, 6][i]
            x = 42 + (i % 3) * 318
            y = 1008 + (i // 3) * 232
            hi = i == 1
            rect(d, x, y, 300, 212, screen['hi'] if hi else screen['tile'], 15)
            tx(d, x + 150, y + 82, amt, 76, screen['hi_c'] if hi else screen['tile_c'])
            tx(d, x + 150, y + 160, '円 / yen', 34, screen['hi_c'] if hi else screen['tile_c'])
        tx(d, 512, 1492, 'ICカードをタッチしてください   |   Touch your IC card', 35, screen['foot'])
    else:
        for i, (ja, en) in enumerate([('乗車券', 'Tickets'), ('こども', 'Child'), ('入場券', 'Platform'), ('その他', 'Other')]):
            x = 42 + i % 2 * 480
            y = 1008 + i // 2 * 195
            hi = i == 0
            rect(d, x, y, 458, 175, screen['hi'] if hi else screen['tile'], 15)
            tc = screen['hi_c'] if hi else screen['tile_c']
            tx(d, x + 229, y + 56, ja, 60, tc)
            tx(d, x + 229, y + 132, en, 40, tc)
        tx(d, 512, 1470, '日本語   |   English   |   中文', 40, screen['foot'])
    img.paste(left, (0, 0))
    out = root / name
    out.mkdir(parents=True, exist_ok=True)
    img.save(out / 'full.png')
    img.resize((768, 768), Image.Resampling.LANCZOS).save(out / 'mobile.png')


def draw_ic_card(d, x, y, accent):
    # rounded IC card with chip and contactless waves
    rect(d, x, y, 300, 190, 'white', 22)
    rect(d, x + 34, y + 52, 74, 66, '#f2b705', 9)
    for k in range(3):
        r = 26 + k * 24
        box = (x + 150 - r, y + 95 - r, x + 150 + r, y + 95 + r)
        d.arc(box, -55, 55, fill=accent, width=9)
    tx(d, x + 248, y + 162, 'IC', 40, accent)


def draw_ticket(d, x, y, bg):
    # white ticket with side notches and dashed perforation
    rect(d, x, y, 300, 176, 'white', 14)
    for cx in (x, x + 300):
        d.ellipse((cx - 22, y + 88 - 22, cx + 22, y + 88 + 22), fill=bg)
    for yy in range(y + 24, y + 156, 26):
        d.rectangle((x + 144, yy, x + 156, yy + 14), fill=bg)
    for i in range(6):
        d.rectangle((x + 38 + i * 16, y + 64, x + 44 + i * 16, y + 124), fill=bg)


def signage_charge(d, s):
    rect(d, 0, 0, 1024, 768, s['bg'])
    rect(d, 0, 0, 1024, 14, s['accent'])
    draw_ic_card(d, 362, 60, s['bg'])
    tx(d, 512, 355, 'チャージ', 200, 'white')
    tx(d, 512, 545, 'Charge', 130, 'white')
    rect(d, 392, 632, 240, 5, s['rule'])
    tx(d, 512, 690, 'ICカードチャージ', 52, s['sub'])


def signage_black(d, s):
    rect(d, 0, 0, 1024, 768, s['bg'])
    rect(d, 0, 0, 1024, 14, s['accent'])
    draw_ticket(d, 362, 60, s['bg'])
    tx(d, 512, 365, 'きっぷ', 200, 'white')
    tx(d, 512, 550, 'Tickets', 130, 'white')
    rect(d, 392, 635, 240, 5, s['rule'])
    tx(d, 512, 692, '乗車券   Ticket', 52, s['sub'])


make('charge', {
    'bg': '#c2185b', 'accent': '#f7d774', 'rule': '#f48fb1', 'sub': '#ffe1ea',
}, {
    'bg': '#24101a', 'bar': '#a5134d',
    'title': 'チャージ金額をお選びください', 'title_c': 'white',
    'sub': 'Select charge amount', 'sub_c': '#ffd6e5',
    'tile': '#fff0f5', 'tile_c': '#a5134d',
    'hi': '#ff5c9a', 'hi_c': '#2b0b18',
    'foot': '#ffd6e5',
}, signage_charge)

make('black', {
    'bg': '#1e2228', 'accent': '#e9ecef', 'rule': '#8b939e', 'sub': '#c8ced6',
}, {
    'bg': '#101215', 'bar': '#2c3138',
    'title': 'きっぷの種類をお選びください', 'title_c': 'white',
    'sub': 'Select ticket type', 'sub_c': '#d6dbe1',
    'tile': '#262b32', 'tile_c': 'white',
    'hi': '#f3f4f2', 'hi_c': '#111316',
    'foot': '#d6dbe1',
}, signage_black)