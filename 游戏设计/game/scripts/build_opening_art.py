"""
Pictures used by build_opening_film.py: the relief of the coin, invented banknotes, newspaper pages and a telegram form.
The photographs on the pages are the game's own card paintings.

    python scripts/build_opening_art.py <out dir>            (needs numpy and Pillow)
"""
import math
import os
import random
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageOps

OUT = sys.argv[1]
ART = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'assets', 'art')
rng = random.Random(1946)
nrng = np.random.default_rng(1946)
SERIF = '/System/Library/Fonts/Supplemental/Times New Roman Bold.ttf'
TYPE = '/System/Library/Fonts/Supplemental/Courier New Bold.ttf'


def font(path, size):
    return ImageFont.truetype(path, size)


def blur(a, sigma):
    """Separable gaussian on a float array, edges held."""
    r = max(1, int(sigma * 3))
    k = np.exp(-0.5 * (np.arange(-r, r + 1) / sigma) ** 2)
    k /= k.sum()
    for axis in (0, 1):
        pad = [(r, r) if i == axis else (0, 0) for i in range(2)]
        b = np.pad(a, pad, mode='edge')
        out = np.zeros_like(a)
        for i, w in enumerate(k):
            out += w * (b[i:i + a.shape[0], :] if axis == 0 else b[:, i:i + a.shape[1]])
        a = out
    return a


def noise(h, w, cells, octaves=4):
    out = np.zeros((h, w), np.float32)
    amp = 1.0
    for o in range(octaves):
        n = max(2, int(cells * 2 ** o))
        small = Image.fromarray((nrng.random((max(2, n * h // w), n)) * 255).astype(np.uint8))
        out += amp * np.asarray(small.resize((w, h), Image.BICUBIC), np.float32) / 255
        amp *= 0.5
    return (out - out.min()) / (out.max() - out.min())


# ------------------------------------------------------------------------------------------------ coin
N = 2048


def ring_text(d, text, radius, size, top=True):
    f = font(SERIF, size)
    widths = [f.getlength(c) + size * 0.16 for c in text]
    total = sum(widths)
    a = (-math.pi / 2 if top else math.pi / 2) - (total / radius / 2 if top else -total / radius / 2)
    for c, w in zip(text, widths):
        mid = a + (w / radius / 2 if top else -w / radius / 2)
        tile = Image.new('L', (size * 2, size * 2), 0)
        ImageDraw.Draw(tile).text((size, size), c, font=f, fill=255, anchor='mm')
        deg = -math.degrees(mid) - 90 if top else -math.degrees(mid) + 90
        tile = tile.rotate(deg, resample=Image.BICUBIC)
        x, y = N / 2 + radius * math.cos(mid), N / 2 + radius * math.sin(mid)
        d.paste(255, (int(x - size), int(y - size)), tile)
        a += w / radius if top else -w / radius


def relief(img):
    m = np.asarray(img, np.float32) / 255
    return 0.42 * blur(m, 2.2) + 0.33 * blur(m, 7) + 0.25 * blur(m, 20)


def coin(face):
    img = Image.new('L', (N, N), 0)
    d = ImageDraw.Draw(img)
    c, u = N / 2, N / 2

    def circle(r, width=None, fill=255):
        box = (c - r * u, c - r * u, c + r * u, c + r * u)
        d.ellipse(box, fill=fill) if width is None else d.ellipse(box, outline=fill, width=int(width * u))
    circle(0.985, 0.075)
    for i in range(72):
        a = 2 * math.pi * i / 72
        x, y = c + 0.872 * u * math.cos(a), c + 0.872 * u * math.sin(a)
        d.ellipse((x - 17, y - 17, x + 17, y + 17), fill=230)
    if face == 'a':
        ring_text(img, 'ECONOMIC KINETICS OF NATIONS', 0.735 * u, 132)
        ring_text(img, '·  E K O N  ·', 0.735 * u, 132, top=False)
        circle(0.60, 0.012, 200)
        # A bank: steps, six columns, pediment
        w, base = 0.40 * u, c + 0.27 * u
        for k in range(4):
            d.rectangle((c - w - 26 * k, base + 26 * k, c + w + 26 * k, base + 26 * k + 21), fill=215)
        d.rectangle((c - w, base - 0.44 * u, c + w, base - 0.375 * u), fill=225)
        d.polygon([(c - w - 26, base - 0.455 * u), (c + w + 26, base - 0.455 * u), (c, base - 0.70 * u)], fill=235)
        d.polygon([(c - w + 80, base - 0.482 * u), (c + w - 80, base - 0.482 * u), (c, base - 0.645 * u)], fill=60)
        d.ellipse((c - 34, base - 0.575 * u, c + 34, base - 0.575 * u + 68), fill=235)
        for k in range(6):
            x = c + (k - 2.5) * w * 0.34
            d.rectangle((x - 24, base - 0.36 * u, x + 24, base - 6), fill=235)
            d.rectangle((x - 34, base - 0.375 * u, x + 34, base - 0.355 * u), fill=235)
            d.rectangle((x - 34, base - 18, x + 34, base - 2), fill=235)
            for g in (-9, 5):
                d.rectangle((x + g, base - 0.345 * u, x + g + 5, base - 26), fill=130)
    else:
        # The same figure as the wheel on the vault door, so that one can turn into the other
        circle(0.76, 0.05, 230)
        for i in range(24):
            a = 2 * math.pi * (i + 0.5) / 24
            x, y = c + 0.655 * u * math.cos(a), c + 0.655 * u * math.sin(a)
            d.ellipse((x - 30, y - 30, x + 30, y + 30), fill=235)
        circle(0.545, 0.075, 245)
        for i in range(6):
            a = 2 * math.pi * i / 6 + math.pi / 2
            p = [(c + r * u * math.cos(a) + s * t * math.cos(a + math.pi / 2), c + r * u * math.sin(a) + s * t * math.sin(a + math.pi / 2))
                 for r, s, t in ((0.12, -1, 58), (0.50, -1, 40), (0.50, 1, 40), (0.12, 1, 58))]
            d.polygon(p, fill=235)
        circle(0.17, None, 250)
        circle(0.095, None, 120)
        circle(0.055, None, 240)
    h = relief(img)
    h += 0.018 * (noise(N, N, 60, 4) - 0.5) + 0.05 * (noise(N, N, 5, 4) - 0.5)
    # Dents and scratches of a long life in pockets
    scratch = Image.new('L', (N, N), 0)
    s = ImageDraw.Draw(scratch)
    for _ in range(150):
        x, y, a, l = rng.random() * N, rng.random() * N, rng.random() * 6.3, 40 + rng.random() ** 3 * 700
        s.line((x, y, x + l * math.cos(a), y + l * math.sin(a)), fill=int(60 + 150 * rng.random()), width=rng.choice((2, 2, 3, 4)))
    h -= 0.05 * blur(np.asarray(scratch, np.float32) / 255, 1.0)
    h = np.clip((h + 0.08) / 1.16, 0, 1)
    Image.fromarray((h * 65535).astype(np.uint16)).save(f'{OUT}/coin_{face}.png')


# ------------------------------------------------------------------------------------------------ paper
def aged(w, h, tone, dirt=0.35):
    base = np.ones((h, w, 3), np.float32) * np.array(tone, np.float32)
    big, fine = noise(h, w, 4, 5), noise(h, w, 90, 3)
    fibre = np.asarray(Image.fromarray((nrng.random((h // 2, w // 26)) * 255).astype(np.uint8)).resize((w, h), Image.BICUBIC), np.float32) / 255
    base *= (1 - dirt * np.clip(big - 0.42, 0, 1) * 1.6)[..., None]
    base *= (0.93 + 0.09 * fine + 0.04 * fibre)[..., None]
    y, x = np.mgrid[0:h, 0:w]
    edge = np.minimum(np.minimum(x, w - 1 - x), np.minimum(y, h - 1 - y)) / min(w, h)
    base *= (0.70 + 0.30 * np.clip((edge + 0.05 * (big - 0.5)) / 0.10, 0, 1))[..., None]
    for t in (0.33, 0.67):
        base *= (1 - 0.10 * np.exp(-((y - t * h) / 5) ** 2))[..., None]
    return np.clip(base, 0, 1)


def ink(base, mask, colour, strength=0.9):
    m = (np.asarray(mask, np.float32) / 255 * strength)[..., None]
    grain = 0.82 + 0.18 * nrng.random(m.shape)
    return base * (1 - m * grain) + np.array(colour, np.float32) * m * grain


def save(a, name):
    Image.fromarray((np.clip(a, 0, 1) * 255).astype(np.uint8)).save(f'{OUT}/{name}.png')


def note(name, value, colour, seed):
    """An invented banknote: guilloche, a bank, and too many zeros."""
    w, h = 1536, 672
    r = random.Random(seed)
    img = Image.new('L', (w * 2, h * 2), 0)
    d = ImageDraw.Draw(img)
    W, H = w * 2, h * 2
    d.rectangle((44, 44, W - 44, H - 44), outline=255, width=16)
    d.rectangle((78, 78, W - 78, H - 78), outline=200, width=5)
    for cx, cy, R, k, m in ((W * 0.235, H * 0.52, 430, 17, 5), (W * 0.81, H * 0.52, 300, 13, 4)):
        for ph in range(9):
            pts = []
            for i in range(1441):
                a = i / 1440 * 2 * math.pi
                q = R * (0.72 + 0.17 * math.sin(k * a + ph * 0.7) + 0.09 * math.sin(m * a * 3 - ph * 0.5))
                pts.append((cx + q * math.cos(a), cy + q * math.sin(a) * 0.96))
            d.line(pts, fill=165, width=3)
    for band in (0.17, 0.86):
        for ph in range(12):
            pts = [(120 + i * (W - 240) / 900, H * band + 54 * math.sin(i * 0.081 + ph * 0.52) * math.cos(i * 0.017 + ph)) for i in range(901)]
            d.line(pts, fill=135, width=3)
    text = Image.new('L', (W, H), 0)
    t = ImageDraw.Draw(text)
    size = 330 if len(value) < 8 else 236 if len(value) < 11 else 176
    t.text((W * 0.545, H * 0.53), value, font=font(SERIF, size), fill=255, anchor='mm')
    t.text((W * 0.50, H * 0.30), 'E K O N', font=font(SERIF, 104), fill=235, anchor='mm')
    t.text((W * 0.55, H * 0.73), 'PAYABLE TO THE BEARER ON DEMAND', font=font(SERIF, 62), fill=215, anchor='mm')
    for x, y in ((0.075, 0.13), (0.925, 0.13), (0.075, 0.885), (0.925, 0.885)):
        t.text((W * x, H * y), value.split(' ')[0], font=font(SERIF, 96), fill=255, anchor='mm')
    halo = np.asarray(text.resize((w, h), Image.LANCZOS), np.float32) / 255
    lines = np.asarray(img.resize((w, h), Image.LANCZOS), np.float32)
    lines *= 1 - 0.9 * np.clip(blur(halo, 7) * 3, 0, 1)
    base = aged(w, h, (0.80, 0.76, 0.62), 0.45)
    base = ink(base, lines, colour, 0.62)
    base = ink(base, halo * 255, tuple(c * 0.55 for c in colour), 0.94)
    serial = Image.new('L', (w, h), 0)
    ImageDraw.Draw(serial).text((w * 0.70, h * 0.20), f'{r.choice("ABCDEFG")} {r.randrange(10**7, 10**8)}', font=font(TYPE, 44), fill=255, anchor='mm')
    base = ink(base, serial, (0.62, 0.08, 0.05), 0.9)
    save(base, name)


def greek(d, x0, y0, x1, y1, size, fill=205):
    """Columns of type too small to read"""
    y = y0
    while y < y1:
        x = x0
        end = x1 if rng.random() > 0.14 else x0 + (x1 - x0) * rng.uniform(0.3, 0.8)
        while x < end:
            l = rng.uniform(1.2, 5.2) * size
            d.rectangle((x, y, min(x + l, end), y + size * 0.52), fill=fill - rng.randrange(50))
            x += l + size * 0.55
        y += size * 1.35


def page(name, art, headline, crop=None):
    w, h = 1080, 1440
    base = aged(w, h, (0.77, 0.72, 0.60), 0.40)
    m = Image.new('L', (w, h), 0)
    d = ImageDraw.Draw(m)
    d.text((w / 2, 74), 'THE  DAILY  LEDGER', font=font(SERIF, 74), fill=235, anchor='mm')
    d.line((50, 128, w - 50, 128), fill=235, width=5)
    d.line((50, 138, w - 50, 138), fill=235, width=2)
    lines = headline.split('\n')
    y = 212
    for line in lines:
        size = 178
        while font(SERIF, size).getlength(line) > w - 110:
            size -= 4
        d.text((w / 2, y), line, font=font(SERIF, size), fill=250, anchor='mm')
        y += int(size * 0.98)
    top = y - 40
    photo = Image.open(os.path.join(ART, f'art_{art}.webp') if not art.startswith('super') else os.path.join(ART, f'{art}.webp')).convert('L')
    if crop:
        photo = photo.crop([int(v * s) for v, s in zip(crop, (photo.width, photo.height) * 2)])
    pw, ph = w - 110, int((w - 110) * 0.62)
    photo = ImageOps.fit(photo, (pw, ph), Image.LANCZOS, centering=(0.5, 0.45))
    photo = ImageOps.autocontrast(photo, cutoff=2)
    p = np.asarray(photo, np.float32) / 255
    yy, xx = np.mgrid[0:ph, 0:pw]
    a = math.radians(45)
    u, v = xx * math.cos(a) + yy * math.sin(a), -xx * math.sin(a) + yy * math.cos(a)
    dots = 0.5 + 0.25 * (np.cos(u * 2 * math.pi / 5.4) + np.cos(v * 2 * math.pi / 5.4))
    tone = np.clip((1 - p ** 0.85) * 1.05, 0, 1)
    screen = np.clip((tone - dots) * 3.2 + 0.5, 0, 1) * 0.72 + tone * 0.28
    m.paste(Image.fromarray((screen * 255).astype(np.uint8)), (55, top))
    col = (w - 110 - 2 * 26) / 3
    for k in range(3):
        x = 55 + k * (col + 26)
        greek(d, x, top + ph + 34, x + col, h - 70, 13)
    save(ink(base, m, (0.075, 0.060, 0.050), 0.93), name)


def telegram():
    """The last thing the film shows lies on the table afterwards: the photograph of the game's own sheet (`wire` in
    build_held_things.py), printed with the word that the film ends on by src/components/telegramFace.ts."""
    Image.open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'opening_telegram.webp')).save(os.path.join(OUT, 'telegram.png'))


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    coin('a')
    coin('b')
    note('note_1', '1 000', (0.10, 0.24, 0.17), 3)
    note('note_2', '500 000', (0.30, 0.11, 0.10), 5)
    note('note_3', '100 000 000', (0.13, 0.17, 0.29), 8)
    page('page_1', 'enemy_bank_run', 'BANK DOORS\nSHUT')
    page('page_2', 'fiscal_monetization', 'THE PRESSES\nNEVER STOP')
    page('page_3', 'gl_capital_control', 'GATES CLOSED\nAT MIDNIGHT', (0, 0.18, 1, 0.92))
    page('page_4', 'price_control', 'PRICES FIXED\nBY DECREE')
    page('page_5', 'em_panic_selloff', 'PANIC ON\nTHE FLOOR', (0, 0.1, 1, 0.95))
    page('page_6', 'super_event_argentina', 'WHERE IS\nOUR MONEY?')
    telegram()
    print('done', sorted(os.listdir(OUT)))
