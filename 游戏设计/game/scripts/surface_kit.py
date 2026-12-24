"""
What the things you hold are made of, close enough to count the fibres: paper, felt, book cloth, board, wood.

Every surface is drawn here as a picture (colour, and the height of its relief) and wrapped round a model by
build_held_things.py. Sizes are millimetres. Needs numpy and Pillow; nothing here is a photograph.

    python scripts/surface_kit.py DIR [names]
"""
import json
import math
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFont

F = np.float32


def rng(seed):
    return np.random.default_rng(seed)


# ------------------------------------------------------------------------------------------------- noise
def noise(h, w, seed, small, large, slope=1.0):
    """Mean 0, deviation 1, with features between `small` and `large` pixels across. It repeats at the edges."""
    r = rng(seed)
    fy = np.fft.fftfreq(h).astype(F)[:, None]
    fx = np.fft.rfftfreq(w).astype(F)[None]
    f = np.hypot(fy, fx)
    f[0, 0] = 1.0
    band = 1 / (1 + (1 / (large * f)) ** 6) / (1 + (small * f) ** 6)
    amp = band * f ** (-slope)
    amp[0, 0] = 0.0
    spec = amp * np.exp(2j * np.pi * r.random(amp.shape, dtype=F))
    n = np.fft.irfft2(spec, s=(h, w)).astype(F)
    return n / (n.std() + 1e-9)


def blur(a, radius):
    """Gaussian, wrapping round"""
    if radius <= 0:
        return a
    h, w = a.shape[:2]
    fy = np.fft.fftfreq(h).astype(F)[:, None]
    fx = np.fft.rfftfreq(w).astype(F)[None]
    k = np.exp(-2 * (math.pi * radius) ** 2 * (fy * fy + fx * fx)).astype(F)
    if a.ndim == 2:
        return np.fft.irfft2(np.fft.rfft2(a) * k, s=(h, w)).astype(F)
    return np.stack([blur(a[..., c], radius) for c in range(a.shape[2])], -1)


def ramp(v, lo, hi):
    t = np.clip((v - lo) / (hi - lo), 0, 1)
    return (t * t * (3 - 2 * t)).astype(F)


def splat(h, w, x, y, v):
    """Adds values at places between the pixels, wrapping round"""
    x0, y0 = np.floor(x).astype(np.int64), np.floor(y).astype(np.int64)
    fx, fy = (x - x0).astype(F), (y - y0).astype(F)
    out = np.zeros(h * w, np.float64)
    for dx, dy, k in ((0, 0, (1 - fx) * (1 - fy)), (1, 0, fx * (1 - fy)), (0, 1, (1 - fx) * fy), (1, 1, fx * fy)):
        out += np.bincount((((y0 + dy) % h) * w + (x0 + dx) % w).ravel(), (k * v).ravel(), h * w)
    return out.reshape(h, w).astype(F)


def fibres(h, w, count, length, seed, bend=0.9, along=None, spread=0.25, signed=True):
    """Hairs lying about: `length` in pixels, each a little bent, thinner towards its ends. `along` is their common direction."""
    r = rng(seed)
    total = np.zeros((h, w), F)
    batch = 60000
    for start in range(0, count, batch):
        n = min(batch, count - start)
        L = length * (0.35 + 1.3 * r.random(n))
        a = r.random(n) * 2 * np.pi if along is None else along + r.normal(0, spread, n)
        steps = int(max(6, length * 1.7))
        t = np.linspace(-0.5, 0.5, steps)[None]
        s = t * L[:, None]
        k = r.normal(0, bend, n)[:, None] / L[:, None]
        side = 0.5 * k * s * s
        x = r.random(n)[:, None] * w + np.cos(a)[:, None] * s - np.sin(a)[:, None] * side
        y = r.random(n)[:, None] * h + np.sin(a)[:, None] * s + np.cos(a)[:, None] * side
        v = (r.normal(0, 1, n) if signed else 0.3 + 0.7 * r.random(n))[:, None] * (1 - (2 * t) ** 4) * (L[:, None] / steps)
        total += splat(h, w, x, y, v)
    return total


def nearest(h, w, points):
    """Squared distance to the nearest of `points` (x, y in pixels) for every pixel"""
    out = np.full((h, w), 1e12, F)
    yy, xx = np.arange(h, dtype=F)[:, None], np.arange(w, dtype=F)[None]
    for px, py in points:
        np.minimum(out, (xx - px) ** 2 + (yy - py) ** 2, out=out)
    return out


def crumple(h, w, seed, cell):
    """
    Paper that was crushed and smoothed: flat facets that meet in straight creases. The squared distances to two sets of
    points differ by planes only, so their difference is exactly such a surface. Height in pixels for a slope of about 1.
    """
    r = rng(seed)
    pad = 1.5 * cell
    count = max(4, int((h + 2 * pad) * (w + 2 * pad) / cell ** 2))
    sets = []
    for _ in range(2):
        p = np.stack([r.random(count) * (w + 2 * pad) - pad, r.random(count) * (h + 2 * pad) - pad], -1)
        sets.append(nearest(h, w, p))
    return (sets[0] - sets[1]) / (2.6 * cell)


def resized(a, h, w):
    return np.asarray(Image.fromarray(np.ascontiguousarray(a, F)).resize((w, h), Image.BICUBIC), F)


# ------------------------------------------------------------------------------------------------- files
def to_srgb(lin):
    lin = np.clip(lin, 0, 1)
    return np.where(lin <= 0.0031308, lin * 12.92, 1.055 * lin ** (1 / 2.4) - 0.055)


def save_color(path, lin):
    Image.fromarray((to_srgb(lin) * 255 + 0.5).astype(np.uint8)).save(path, compress_level=1)


def save_height(path, a):
    """16 bit, 0.5 is the middle; returns how many millimetres the full range stands for"""
    span = float(np.abs(a).max()) * 2 + 1e-9
    Image.fromarray(((a / span + 0.5) * 65535).clip(0, 65535).astype(np.uint16)).save(path, compress_level=1)
    return span


def tint(base, amount, color):
    """Mixes `color` over `base` where `amount` says so"""
    return base + (np.asarray(color, F) - base) * np.clip(amount, 0, 1)[..., None]


# ------------------------------------------------------------------------------------------------- paper
def edge_distance(h, w, ppm):
    """Millimetres to the nearest edge"""
    y, x = np.arange(h, dtype=F)[:, None], np.arange(w, dtype=F)[None]
    return np.minimum(np.minimum(x, w - 1 - x), np.minimum(y, h - 1 - y)) / ppm


def paper(size, ppm, seed, tone=(0.70, 0.615, 0.455), coarse=0.0, age=0.5, fox=0.5, hands=0.5, tide=None, across=(), down=(), crush=0.0, cell=22.0, ghost=None):
    """
    Colour and relief of one sheet. `coarse` 0 is good book paper, 1 is newsprint with its splinters. `across` and `down` are
    folds, in millimetres from the top and the left. `crush` is how steep the facets of a crumpled sheet still stand.
    `ghost` is print that shines through from the back, 0..1. Returns linear colour, height in mm.
    """
    w, h = (int(round(v * ppm)) for v in size)
    r = rng(seed)
    base = np.asarray(tone, F)
    brown = base * (0.72, 0.52, 0.33)
    # How evenly the pulp lay down on the wire: seen as faint clouds a few millimetres across
    cloud = noise(h, w, seed + 1, 0.9 * ppm, 7 * ppm, 0.6)
    broad = noise(h, w, seed + 2, 24 * ppm, 160 * ppm, 1.2)
    col = np.broadcast_to(base, (h, w, 3)).copy()
    col *= (1 + (0.014 + 0.022 * coarse) * cloud + 0.020 * broad)[..., None]
    # Fibres, light and dark; and in cheap paper the brown splinters of the wood it was ground from
    fine = fibres(h, w, int(size[0] * size[1] * (2.4 + 2.0 * coarse)), 1.1 * ppm, seed + 3)
    fine /= fine.std() + 1e-9
    col *= (1 + (0.011 + 0.026 * coarse) * np.clip(fine, -3.5, 3.5))[..., None]
    if coarse:
        shive = fibres(h, w, int(size[0] * size[1] * 0.055 * coarse), 0.95 * ppm, seed + 4, 0.35, signed=False)
        col = tint(col, 0.42 * np.clip(shive * 1.1, 0, 1), base * (0.42, 0.31, 0.22))
        specks = (r.random((h, w)) > 1 - 0.00022 * coarse * (10 / ppm) ** 2).astype(F)
        col = tint(col, np.clip(blur(specks, 0.055 * ppm + 0.35) * 9, 0, 0.55), base * (0.25, 0.20, 0.16))
    # Air and light brown it from the edges inwards, not evenly
    d = edge_distance(h, w, ppm)
    ragged = noise(h, w, seed + 5, 3 * ppm, 60 * ppm, 1.1)
    toned = np.exp(-np.clip(d + 1.6 * ragged, 0, None) / 5.5) * 0.46 + np.exp(-np.clip(d + 5 * ragged, 0, None) / 24) * 0.30
    col = tint(col, age * toned, brown)
    # Foxing: rust coloured freckles, thicker towards the edges
    if fox:
        spots = np.zeros((h, w), F)
        n = int(size[0] * size[1] / 520 * fox)
        px, py = r.random(n) * w, r.random(n) * h
        near = np.minimum(np.minimum(px, w - px), np.minimum(py, h - py)) / ppm
        keep = r.random(n) < 0.30 + 0.70 * np.exp(-near / 16)
        for x, y in zip(px[keep], py[keep]):
            rad = ppm * (0.14 + 0.55 * r.random() ** 3.0)
            m = int(rad * 4 + 3)
            x0, x1, y0, y1 = max(0, int(x) - m), min(w, int(x) + m), max(0, int(y) - m), min(h, int(y) + m)
            yy, xx = np.mgrid[y0:y1, x0:x1]
            q = np.hypot(xx - x, yy - y) / rad
            spots[y0:y1, x0:x1] = np.maximum(spots[y0:y1, x0:x1], (0.16 + 0.42 * r.random() ** 2) * (0.62 * ramp(q, 1.25, 0.55) + 0.38 * np.exp(-(q / 1.9) ** 2)))
        col = tint(col, spots * (1 + 0.2 * np.clip(cloud, -2, 2)), base * (0.52, 0.29, 0.13))
    # Something was spilt: it dried from the inside out and left its dirt along the shore
    height = np.zeros((h, w), F)
    if tide:
        cx, cy, radius, strength = tide
        yy, xx = np.mgrid[0:h, 0:w].astype(F)
        q = np.hypot(xx / ppm - cx, yy / ppm - cy) + 4.5 * noise(h, w, seed + 6, 7 * ppm, 90 * ppm, 1.4) + 0.8 * noise(h, w, seed + 7, 1.2 * ppm, 9 * ppm, 1.0)
        shore = q - radius
        col = tint(col, strength * (0.17 * ramp(shore, 0.3, -0.9) + 0.42 * np.exp(-np.clip(-shore, 0, None) / 0.55) * (shore < 0.15) + 0.15 * np.exp(-np.abs(shore + 5.5) / 1.1)), brown * (0.86, 0.80, 0.72))
        height += 0.035 * ramp(shore, 2.0, -8.0) * noise(h, w, seed + 8, 9 * ppm, 40 * ppm, 0.8)
    # Print on the other side of the sheet
    if ghost is not None:
        col *= (1 - 0.045 * ghost)[..., None]
    # Thumbs: the lower corners, and wherever one takes hold
    if hands:
        yy, xx = np.mgrid[0:h, 0:w].astype(F)
        grease = np.zeros((h, w), F)
        for cx, cy, rad in ((0.03, 0.93, 26), (0.97, 0.94, 30), (0.98, 0.45, 18), (0.45, 0.99, 22)):
            q = np.hypot((xx - cx * w) / 1.0, (yy - cy * h) / 1.5) / (rad * ppm)
            grease += np.exp(-(q * 1.5) ** 2) * (0.6 + 0.4 * r.random())
        grease *= ramp(noise(h, w, seed + 9, 0.8 * ppm, 26 * ppm, 1.0), -1.4, 1.2)
        col = tint(col, 0.20 * hands * grease, base * (0.44, 0.38, 0.31))
    # Relief
    height += (0.0009 + 0.0010 * coarse) * fine + 0.0030 * cloud
    if crush:
        k = max(1, int(ppm / 4))
        ph, pw = h // k + 1, w // k + 1
        q = ppm / k
        big = crumple(ph, pw, seed + 11, cell * q) / q
        small = crumple(ph, pw, seed + 12, cell * 0.36 * q) / q
        calm = ramp(noise(ph, pw, seed + 13, 20 * q, 120 * q, 1.0), -1.1, 0.9)
        folded = crush * (big * (0.45 + 0.55 * calm) + 0.55 * small * calm)
        # Paper does not break to a knife's edge
        folded = blur(np.pad(folded, 24, mode='edge'), 0.22 * q)[24:-24, 24:-24]
        full = resized(folded, h, w)
        height += full
        bend = np.abs(np.gradient(np.gradient(folded, axis=0), axis=0) + np.gradient(np.gradient(folded, axis=1), axis=1)) * q
        lines = resized(np.clip(bend / (np.percentile(bend, 98.5) + 1e-9), 0, 1.6), h, w)
        broken = ramp(noise(h, w, seed + 14, 0.25 * ppm, 5 * ppm, 0.7), -0.9, 0.8)
        col = tint(col, 0.20 * min(1.0, crush * 9) * np.clip(lines, 0, 1) * broken, brown * 0.62)
    for along, places in ((0, across), (1, down)):
        pos = (np.arange(h if along == 0 else w, dtype=F) / ppm)
        for at in places:
            wander = 0.10 * noise(h, w, seed + 20 + int(at), 9 * ppm, 60 * ppm, 1.2)
            off = (pos[:, None] if along == 0 else pos[None]) - at + wander
            broken = ramp(noise(h, w, seed + 40 + int(at), 0.18 * ppm, 3.2 * ppm, 0.7), -0.7, 0.9)
            # Rubbed: the surface is gone and lighter pulp shows, with a dirty bank on both sides
            col = tint(col, 0.26 * np.exp(-(off / 1.5) ** 2) * broken, brown * 0.60)
            col = tint(col, 0.70 * ramp(np.abs(off), 0.34, 0.10) * broken, np.minimum(base * 1.16, 0.93))
            height -= 0.045 * np.exp(-(off / 0.32) ** 2)
    return np.clip(col, 0.004, 0.95), height


def lines_of_type(size, ppm, seed, box, pitch, x_height, columns=1, gap=5.0, mirrored=True):
    """
    Rows of something printed, too faint to read: what shines through from the other side. `box` is left, top, right, bottom
    in millimetres.
    """
    w, h = (int(round(v * ppm)) for v in size)
    r = rng(seed)
    out = np.zeros((h, w), F)
    x0, y0, x1, y1 = box
    wide = (x1 - x0 - gap * (columns - 1)) / columns
    stroke = noise(h, w, seed + 1, 0.10 * ppm + 1, 0.9 * ppm, 0.2)
    for c in range(columns):
        left = x0 + c * (wide + gap)
        y = y0
        while y + x_height < y1:
            last = r.random() < 0.13
            end = left + wide * (r.uniform(0.25, 0.8) if last else 1.0)
            a, b, t, u = (int(round(v * ppm)) for v in (left, end, y, y + x_height))
            row = ramp(stroke[t:u, a:b], -0.35, 0.35)
            # Words
            x = 0
            while x < b - a:
                step = int(r.uniform(1.6, 7.0) * ppm * x_height / 1.6)
                row[:, x + step:x + step + max(1, int(0.55 * ppm * x_height / 1.6))] = 0
                x += step + max(1, int(0.55 * ppm * x_height / 1.6))
            out[t:u, a:b] = row
            y += pitch * (1.9 if last else 1.0)
    out = blur(out, 0.16 * ppm)
    return out[:, ::-1] if mirrored else out


# ------------------------------------------------------------------------------------------ what it lies on
def felt(size, ppm, seed, dark=(0.012, 0.024, 0.017), light=(0.036, 0.060, 0.043)):
    """Baize: short hairs pressed every way, thin where sleeves have rubbed, with lint in it. Repeats at the edges."""
    w, h = (int(round(v * ppm)) for v in size)
    hair = fibres(h, w, int(size[0] * size[1] * 14), 1.5 * ppm, seed, 1.6)
    hair /= hair.std() + 1e-9
    under = fibres(h, w, int(size[0] * size[1] * 9), 2.6 * ppm, seed + 1, 2.0)
    under /= under.std() + 1e-9
    clump = noise(h, w, seed + 2, 1.2 * ppm, 9 * ppm, 0.6)
    broad = noise(h, w, seed + 3, 25 * ppm, 200 * ppm, 1.3)
    v = 0.46 + 0.20 * np.clip(hair, -2.6, 2.6) + 0.10 * np.clip(under, -2.6, 2.6) + 0.09 * clump + 0.10 * broad
    col = tint(np.broadcast_to(np.asarray(dark, F), (h, w, 3)).copy(), np.clip(v, 0, 1.25), light)
    # The weave shows where the nap has gone
    yy, xx = np.mgrid[0:h, 0:w].astype(F)
    weave = 0.5 + 0.5 * np.sin(2 * np.pi * np.round(size[0] / 0.62) * xx / w) * np.sin(2 * np.pi * np.round(size[1] / 0.62) * yy / h)
    bald = ramp(noise(h, w, seed + 4, 60 * ppm, 260 * ppm, 1.4) + 0.22 * noise(h, w, seed + 7, 0.8 * ppm, 7 * ppm, 0.7), 0.2, 3.0)
    col = tint(col, 0.50 * bald * weave, np.asarray(light, F) * (1.7, 1.45, 1.35))
    lint = fibres(h, w, int(size[0] * size[1] * 0.012), 3.4 * ppm, seed + 5, 3.2, signed=False)
    col = tint(col, 0.55 * np.clip(blur(lint, 0.45) * 1.3, 0, 1), (0.20, 0.19, 0.165))
    dust = (rng(seed + 6).random((h, w)) > 1 - 0.0005 * (8 / ppm) ** 2).astype(F)
    col = tint(col, np.clip(blur(dust, 0.05 * ppm + 0.3) * 6, 0, 0.7), (0.24, 0.23, 0.20))
    height = 0.030 * hair + 0.026 * under + 0.022 * clump - 0.10 * bald
    return np.clip(col, 0.002, 0.9), height.astype(F)


def planks(size, ppm, seed, dark=(0.020, 0.0105, 0.0058), light=(0.105, 0.056, 0.029), wide=118.0):
    """Old boards, their grain along x: rings, pores, a varnish that is worn through, scratches and gaps."""
    w, h = (int(round(v * ppm)) for v in size)
    r = rng(seed)
    col = np.zeros((h, w, 3), F)
    height = np.zeros((h, w), F)
    warp = noise(h, w, seed + 1, 30 * ppm, 260 * ppm, 1.4)
    long_ = resized(noise(h, max(64, w // 14), seed + 2, 0.5 * ppm, 40 * ppm, 0.9), h, w)
    fine = resized(noise(h, max(64, w // 26), seed + 3, 0.16 * ppm + 1, 4 * ppm, 0.4), h, w)
    y = 0.0
    while y < size[1]:
        b = min(size[1], y + wide * r.uniform(0.9, 1.1))
        a0, a1 = int(y * ppm), int(b * ppm)
        off = r.uniform(0, 900)
        yy = np.arange(a0, a1, dtype=F)[:, None] / ppm - y
        rings = np.sin(2 * np.pi * ((yy + off * 0.03 + 9 * warp[a0:a1]) / (7.5 + 3 * r.random()) + 0.35 * long_[a0:a1]))
        v = 0.44 + 0.17 * rings + 0.15 * long_[a0:a1] + 0.10 * fine[a0:a1] + r.uniform(-0.09, 0.09)
        col[a0:a1] = tint(np.broadcast_to(np.asarray(dark, F), (a1 - a0, w, 3)).copy(), np.clip(v, 0, 1.3), light)
        edge = np.minimum(yy, (b - y) - yy)
        gap = ramp(edge, 1.1, 0.35)
        col[a0:a1] = tint(col[a0:a1], gap * np.ones((1, w), F), (0.003, 0.002, 0.002))
        height[a0:a1] = 0.05 * rings + 0.05 * fine[a0:a1] - 1.6 * gap
        y = b
    pores = fibres(h, w, int(size[0] * size[1] * 0.30), 3.2 * ppm, seed + 4, 0.05, along=0.0, spread=0.02, signed=False)
    col = tint(col, 0.62 * np.clip(pores, 0, 1), np.asarray(dark, F) * 0.35)
    height -= 0.05 * np.clip(pores, 0, 1.5)
    worn = ramp(noise(h, w, seed + 5, 5 * ppm, 120 * ppm, 1.1) + 0.5 * fine, 0.9, 2.1)
    col = tint(col, 0.40 * worn, (0.150, 0.098, 0.060))
    cut = fibres(h, w, int(size[0] * size[1] * 0.0011), 34 * ppm, seed + 6, 0.10, signed=False)
    col = tint(col, 0.50 * np.clip(blur(cut, 0.5) * 1.6, 0, 1), (0.200, 0.140, 0.092))
    height -= 0.06 * np.clip(cut, 0, 1.4)
    grime = ramp(noise(h, w, seed + 7, 40 * ppm, 300 * ppm, 1.2), -0.4, 2.4)
    col *= (1 - 0.50 * grime)[..., None]
    return np.clip(col, 0.0015, 0.9), height


def cloth(size, ppm, seed, color=(0.235, 0.022, 0.016), worn=0.6, pitch=0.46):
    """Book cloth: two threads over and under each other, slubs in them, dye rubbed off along the edges."""
    w, h = (int(round(v * ppm)) for v in size)
    yy, xx = np.mgrid[0:h, 0:w].astype(F)
    nx, ny = size[0] / pitch, size[1] / pitch
    jitter = noise(h, w, seed, 0.8 * ppm, 14 * ppm, 0.8)
    a, b = np.pi * (nx * xx / w + 0.10 * jitter), np.pi * (ny * yy / h + 0.10 * np.roll(jitter, 999))
    over = np.sign(np.sin(a) * np.sin(b))
    warp_, weft = np.abs(np.sin(a)), np.abs(np.sin(b))
    relief = np.where(over > 0, warp_ * (0.55 + 0.45 * np.abs(np.sin(b))), weft * (0.55 + 0.45 * np.abs(np.sin(a))))
    slub = resized(noise(h, max(32, w // 24), seed + 1, 0.4 * ppm + 1, 3 * ppm, 0.3), h, w) + resized(noise(max(32, h // 24), w, seed + 2, 0.4 * ppm + 1, 3 * ppm, 0.3), h, w)
    base = np.asarray(color, F)
    broad, mid = noise(h, w, seed + 3, 16 * ppm, 160 * ppm, 1.2), noise(h, w, seed + 4, 1.2 * ppm, 26 * ppm, 0.9)
    v = 0.62 + 0.40 * relief + 0.07 * slub + 0.10 * broad + 0.05 * mid
    col = base[None, None] * v[..., None]
    d = edge_distance(h, w, ppm)
    corner = np.minimum(np.minimum(np.hypot(xx, yy), np.hypot(w - xx, yy)), np.minimum(np.hypot(xx, h - yy), np.hypot(w - xx, h - yy))) / ppm
    rub = worn * (np.exp(-d / 1.3) * ramp(mid + 0.6 * relief, -0.5, 1.1) + 1.2 * np.exp(-corner / 5.0) * ramp(mid + relief, -0.6, 0.9))
    col = tint(col, 0.75 * rub, (0.330, 0.170, 0.120))
    col = tint(col, 0.85 * worn * ramp(rub, 0.62, 0.95), (0.400, 0.330, 0.235))
    stain = ramp(noise(h, w, seed + 5, 5 * ppm, 70 * ppm, 1.2), 0.9, 1.5)
    col *= (1 - 0.36 * stain)[..., None]
    return np.clip(col, 0.002, 0.9), 0.055 * relief + 0.012 * slub


def hardboard(size, ppm, seed, tone=(0.150, 0.074, 0.034)):
    """Pressed wood fibre, oiled dark, polished by sleeves and scratched by whatever lay on the desk"""
    w, h = (int(round(v * ppm)) for v in size)
    fine = fibres(h, w, int(size[0] * size[1] * 3.0), 1.5 * ppm, seed, 1.4)
    fine /= fine.std() + 1e-9
    cloud, broad = noise(h, w, seed + 1, 1.0 * ppm, 12 * ppm, 0.7), noise(h, w, seed + 2, 20 * ppm, 200 * ppm, 1.2)
    col = np.asarray(tone, F)[None, None] * np.clip(1 + 0.13 * fine + 0.10 * cloud + 0.16 * broad, 0.2, 2.2)[..., None]
    cut = fibres(h, w, int(size[0] * size[1] * 0.0016), 30 * ppm, seed + 3, 0.2, signed=False)
    col = tint(col, 0.55 * np.clip(blur(cut, 0.4) * 1.7, 0, 1), np.asarray(tone, F) * 2.3)
    d = edge_distance(h, w, ppm)
    col = tint(col, 0.60 * np.exp(-d / 1.6) * ramp(noise(h, w, seed + 4, 0.6 * ppm, 14 * ppm, 0.8), -0.6, 1.0), np.asarray(tone, F) * 2.6)
    grime = ramp(noise(h, w, seed + 5, 34 * ppm, 260 * ppm, 1.2), -0.4, 2.6)
    col *= (1 - 0.42 * grime)[..., None]
    return np.clip(col, 0.002, 0.9), 0.018 * fine + 0.02 * cloud - 0.05 * np.clip(cut, 0, 1.4)


def ruled(col, ppm, seed, fine_mm, bold_mm, color, box, strength=0.5):
    """Squares printed on a sheet, their ink uneven"""
    h, w = col.shape[:2]
    take = 0.72 + 0.20 * noise(h, w, seed, 0.12 * ppm + 1, 2 * ppm, 0.4) + 0.12 * noise(h, w, seed + 1, 20 * ppm, 200 * ppm, 1.0)
    x0, y0, x1, y1 = box
    y, x = np.arange(h, dtype=F)[:, None] / ppm, np.arange(w, dtype=F)[None] / ppm
    line = np.zeros((h, w), F)
    for step, wide, much in ((fine_mm, 0.10, 0.55), (bold_mm, 0.20, 1.0)):
        for v, a, b in ((x, x0, x1), (y, y0, y1)):
            off = np.abs((v - a + step / 2) % step - step / 2)
            line = np.maximum(line, much * ramp(off, wide + 0.09, wide * 0.4) * np.ones((h, w), F))
    inside = ((x > x0 - 0.2) & (x < x1 + 0.2) & (y > y0 - 0.2) & (y < y1 + 0.2)).astype(F)
    return tint(col, strength * line * inside * np.clip(take, 0.1, 1), color)


def page_edges(size, ppm, seed, tone=(0.700, 0.580, 0.390)):
    """The cut side of a closed block of leaves: x runs along it, y through the leaves."""
    w, h = (int(round(v * ppm)) for v in size)
    r = rng(seed)
    rows = blur(np.repeat(r.normal(0, 1, (h, 1)).astype(F), 8, 1), 0.7)[:, :1]
    rows = rows / rows.std()
    drift = resized(noise(h, max(64, w // 30), seed + 1, 1.5, 20, 0.5), h, w)
    v = 0.92 + 0.15 * rows + 0.07 * drift
    gaps = resized(ramp(noise(h, max(64, w // 60), seed + 2, 1.2, 9, 0.2), 1.9, 2.9), h, w)
    col = np.asarray(tone, F)[None, None] * np.clip(v, 0.2, 1.3)[..., None]
    col = tint(col, 0.8 * gaps, np.asarray(tone, F) * 0.10)
    dirt = ramp(noise(h, w, seed + 3, 2 * ppm, 50 * ppm, 1.0), -0.2, 2.2)
    col = tint(col, 0.26 * dirt, np.asarray(tone, F) * (0.42, 0.33, 0.24))
    return np.clip(col, 0.004, 0.9), 0.10 * rows * np.ones((1, w), F) + 0.05 * drift - 0.20 * gaps


def chalk_line(size, ppm, seed):
    """A line drawn on felt with a ruler and a worn piece of chalk; it runs along x and ends nowhere"""
    w, h = (int(round(v * ppm)) for v in size)
    y = np.abs(np.arange(h, dtype=F)[:, None] / (h - 1) - 0.5) * 2
    grain = noise(h, w, seed, 0.10 * ppm + 1, 1.3 * ppm, 0.3)
    drift = noise(h, w, seed + 1, 6 * ppm, 90 * ppm, 1.0)
    a = ramp(0.72 - y + 0.32 * grain + 0.10 * drift, 0.0, 0.42) * (0.62 + 0.16 * drift)
    return a, grain


# --------------------------------------------------------------------------------------------- everything
def write(out, name, col, height=None, alpha=None):
    """`alpha` is where there is any paper at all: punched holes, cut corners"""
    path = os.path.join(out, name + '.png')
    if alpha is None:
        save_color(path, col)
    else:
        Image.fromarray((np.dstack([to_srgb(col), np.clip(alpha, 0, 1)]) * 255 + 0.5).astype(np.uint8)).save(path, compress_level=1)
    if height is not None:
        span = save_height(os.path.join(out, name + '_height.png'), height)
        with open(os.path.join(out, name + '.json'), 'w') as f:
            json.dump(dict(span=span), f)
    print(name, col.shape[1], 'x', col.shape[0], flush=True)


def _felt(out):
    write(out, 'felt', *felt((160, 160), 14, 41))


def _boards(out):
    write(out, 'boards', *planks((600, 360), 6, 51))


def _chalk(out):
    a, grain = chalk_line((240, 3.2), 14, 71)
    dark = np.asarray((0.020, 0.036, 0.026), F)
    write(out, 'chalk', tint(np.broadcast_to(dark, (*a.shape, 3)).copy(), a, (0.42, 0.41, 0.36)), 0.02 * a * grain)


def _ink(out):
    """How ink takes on rough paper: where it misses (alpha), and how its outline wanders (red, green)"""
    n = 1024
    grain = 0.60 * noise(n, n, 81, 1.3, 7, 0.2) + 0.55 * noise(n, n, 82, 4, 40, 0.7) + 0.40 * noise(n, n, 83, 60, 700, 1.2)
    take = np.clip(0.93 + 0.075 * grain, 0.55, 1.0)
    miss = ramp(noise(n, n, 84, 1.4, 5, 0.1) + 0.5 * noise(n, n, 85, 20, 200, 1.0), 2.45, 3.1)
    alpha = take * (1 - 0.6 * miss)
    Image.fromarray(np.dstack([np.zeros((n, n, 3), np.uint8), (alpha * 255 + 0.5).astype(np.uint8)])).save(os.path.join(out, 'ink_take.png'))
    a, b = (np.clip(0.5 + 0.19 * (noise(n, n, s, 2.0, 7, 0.4) + 0.4 * noise(n, n, s + 9, 8, 60, 0.6)), 0, 1) for s in (86, 87))
    Image.fromarray((np.dstack([a, b, np.full((n, n), 0.5)]) * 255 + 0.5).astype(np.uint8)).save(os.path.join(out, 'ink_edge.png'))


def _book(out):
    page, ppm = (170, 200), 15
    for i, side in enumerate(('left', 'right')):
        x0, x1 = (18, 150) if side == 'left' else (20, 152)
        ghost = lines_of_type(page, ppm, 300 + i, (x0, 20, x1, 178), 5.6, 2.3)
        write(out, 'book_' + side, *paper(page, ppm, 310 + 40 * i, (0.665, 0.575, 0.410), 0.12, 0.75, 0.9, 0.9, (150, 214, 40, 0.55) if i else None, ghost=ghost))
    write(out, 'book_under', *paper(page, 8, 333, (0.640, 0.545, 0.380), 0.12, 0.8, 0.5, 0.6))
    write(out, 'book_edges', *page_edges((170, 16), 15, 340))
    write(out, 'cloth', *cloth((180, 216), 14, 350, (0.215, 0.020, 0.015), 0.8))


def _news(out):
    size, ppm = (384, 288), 8.5
    ghost = lines_of_type(size, ppm, 401, (12, 40, 372, 284), 4.4, 1.7, 6, 5.0)
    big = lines_of_type(size, ppm, 402, (12, 14, 372, 32), 22, 15, 1)
    write(out, 'news', *paper(size, ppm, 410, (0.560, 0.495, 0.370), 0.9, 0.85, 0.22, 0.6, down=(192,), crush=0.010, cell=70, ghost=np.maximum(ghost, 0.8 * big)))
    col, height = paper(size, 6, 430, (0.545, 0.480, 0.355), 0.9, 0.95, 0.2, 0.3)
    print_ = lines_of_type(size, 6, 431, (10, 6, 374, 282), 4.2, 1.8, 7, 4.0, False)
    write(out, 'news_under', tint(col, 0.62 * print_, (0.05, 0.045, 0.04)), height)


def _forms(out):
    size, ppm = (209, 288), 11
    write(out, 'form_a', *paper(size, ppm, 510, (0.690, 0.610, 0.445), 0.18, 0.60, 0.6, 0.9, across=(96, 192), crush=0.006, cell=60))
    write(out, 'form_b', *paper(size, ppm, 540, (0.670, 0.585, 0.415), 0.18, 0.75, 0.8, 1.0, (38, 262, 27, 0.75), across=(97, 193), crush=0.008, cell=55))
    write(out, 'report', *paper((216, 302), ppm, 570, (0.690, 0.605, 0.435), 0.18, 0.65, 0.7, 0.9, down=(108,), crush=0.007, cell=60))
    write(out, 'carbon', *paper(size, 7, 590, (0.560, 0.330, 0.300), 0.3, 0.55, 0.2, 0.6, crush=0.016, cell=30))
    write(out, 'under_form', *paper(size, 7, 595, (0.600, 0.505, 0.335), 0.3, 0.9, 0.8, 0.5))


def _stock(out):
    write(out, 'manila', *paper((400, 280), 7, 610, (0.520, 0.365, 0.185), 0.45, 0.55, 0.5, 0.9))
    write(out, 'record', *paper((396, 264), 9, 620, (0.660, 0.575, 0.405), 0.15, 0.60, 0.8, 0.9, (352, 40, 33, 0.7), down=(198,), crush=0.006, cell=70))
    write(out, 'strip', *paper((132, 300), 8, 630, (0.625, 0.535, 0.365), 0.25, 0.65, 0.6, 0.7))
    write(out, 'slip_card', *paper((180, 26), 14, 640, (0.640, 0.560, 0.400), 0.1, 0.8, 0.8, 0.0))
    write(out, 'note', *paper((190, 40), 14, 650, (0.640, 0.560, 0.400), 0.1, 0.9, 1.6, 0.3))
    write(out, 'card', *paper((62, 93), 16, 660, (0.780, 0.735, 0.640), 0.05, 0.40, 0.3, 0.6))


def _graph(out):
    size, ppm = (497, 306), 7.5
    col, height = paper(size, ppm, 710, (0.655, 0.590, 0.440), 0.15, 0.55, 0.5, 0.9, (430, 268, 41, 0.6), down=(248,), crush=0.007, cell=80)
    write(out, 'graph', ruled(col, ppm, 720, 2.0, 10.0, (0.235, 0.330, 0.285), (12, 12, 485, 294), 0.34), height)
    write(out, 'hardboard', *hardboard((526, 354), 7, 730))


def _oak(out):
    write(out, 'oak', *planks((600, 360), 6, 811, (0.034, 0.0165, 0.0080), (0.200, 0.108, 0.052), 400.0))


def _hung(out):
    size, ppm = (208, 248), 11
    write(out, 'hung_page', *paper(size, ppm, 910, (0.690, 0.605, 0.435), 0.2, 0.70, 0.7, 0.9, (176, 226, 30, 0.6), across=(120,), crush=0.012, cell=48))
    write(out, 'hung_slip', *paper((172, 92), ppm, 930, (0.690, 0.605, 0.440), 0.2, 0.75, 0.7, 0.8, down=(98,), crush=0.014, cell=34))
    # The charts beside the table: squared paper, and the tabs that stick out of the pack
    col, height = paper((256, 332), 8, 1010, (0.665, 0.590, 0.430), 0.18, 0.62, 0.6, 0.9, (208, 296, 34, 0.55), across=(168,), crush=0.011, cell=58)
    write(out, 'leaf', ruled(col, 8, 1020, 5.0, 25.0, (0.235, 0.330, 0.285), (8, 28, 248, 323), 0.30), height)
    write(out, 'tab', *paper((30, 60), 20, 1040, (0.500, 0.345, 0.170), 0.45, 0.80, 0.7, 0.9))


def playing_mat(ppm):
    """
    The near left corner of the game's own mat, from its edges to 1.75 and 0.95 of the table's units: the same stains, burns
    and chalk lines as src/scene/CountryMap.ts paints there, on cloth that stands up to a close look. 208 mm to a unit.
    """
    mm = 208.0
    size = ((3.8 - 1.75) * mm, (2.6 - 0.95) * mm)
    hair, height = felt(size, ppm, 41)
    h, w = height.shape
    px = (np.arange(w, dtype=F)[None] + 0.5) / (mm * ppm) * 200
    py = ((np.arange(h, dtype=F)[:, None] + 0.5) / (mm * ppm) + 0.95 + 2.8) * 200
    state = 8123

    def r():
        nonlocal state
        state = (state * 1664525 + 1013904223) & 0xffffffff
        return state / 0xffffffff
    col = np.empty((h, w, 3), F)
    col[:] = np.array((127, 140, 96), F) / 255

    def over(color, alpha):
        nonlocal col
        col += (np.array(color, F) / 255 - col) * alpha[..., None]

    def blot(x, y, radius, color, alpha):
        x0, x1 = np.searchsorted(px[0], (x - radius, x + radius))
        y0, y1 = np.searchsorted(py[:, 0], (y - radius, y + radius))
        if x0 >= x1 or y0 >= y1:
            return
        d = np.hypot(px[:, x0:x1] - x, py[y0:y1] - y) / radius
        a = np.interp(d, (0.1, 0.6, 1.0), (alpha, alpha * 0.55, 0.0)).astype(F)
        col[y0:y1, x0:x1] += (np.array(color, F) / 255 - col[y0:y1, x0:x1]) * a[..., None]
    tones = ((142, 84, 96), (112, 66, 78), (158, 156, 112), (74, 92, 54), (128, 90, 92), (50, 40, 40))
    for _ in range(190):
        x, y, radius, tone, alpha = r() * 1480, r() * 1080, 30 + r() * 190, tones[int(r() * 6)], 0.12 + r() * 0.26
        blot(x, y, radius, tone, alpha)
    for _ in range(9):
        alpha, wide, start = 0.16 + r() * 0.2, 2 + r() * 5, r() * 6
        x, y, radius, end = r() * 1480, r() * 1080, 34 + r() * 18, r()
        far = np.abs(np.hypot(px - x, py - y) - radius) / (wide / 2)
        turn = (np.arctan2(py - y, px - x) - start) % (2 * np.pi)
        over((28, 18, 14), alpha * ramp(1.35 - far, 0.0, 0.5) * (turn < 2.4 + end * 3.6))
    for _ in range(26):
        x, y, radius = r() * 1480, r() * 1080, 3 + r() * 8
        blot(x, y, radius, (14, 9, 7), 0.85)
    over((16, 11, 9), 0.42 * np.clip((np.hypot(px - 740, py - 540) - 453.6) / (947.2 - 453.6), 0, 1))
    # What the speckle over it amounts to
    col = col * 0.8235 + np.array((13.2, 12.4, 10.2), F) / 255
    # In the game it lies under a yellow lamp and is drained by the grade
    lin = np.clip(col, 0, 1) ** 2.2 * np.array((2.25, 2.02, 2.75), F)
    lum = hair.mean(-1, keepdims=True)
    lin = lin * np.clip(lum / lum.mean(), 0.45, 1.7) ** 0.42

    grain = noise(h, w, 991, 0.09 * ppm + 1, 1.2 * ppm, 0.3) + 6 * height
    drift = noise(h, w, 992, 5 * ppm, 80 * ppm, 1.0)
    wander = noise(h, w, 993, 30 * ppm, 200 * ppm, 1.0)

    def chalk(x0, y0, x1, y1, wide, strength):
        """From, to and width in the mat's own pixels"""
        nonlocal lin
        dx, dy = x1 - x0, y1 - y0
        n = np.hypot(dx, dy)
        along = np.clip(((px - x0) * dx + (py - y0) * dy) / n, 0, n)
        far = np.hypot(px - x0 - along * dx / n, py - y0 - along * dy / n) + 0.35 * wander
        a = ramp(1.0 - np.abs(far) / (wide / 2) + 0.30 * grain + 0.12 * drift, 0.0, 0.5) * np.clip(strength + 0.14 * drift, 0, 1)
        lin = tint(lin, a, (0.50, 0.485, 0.42))
    chalk(30, 1050, 1490, 1050, 5.4, 0.74)
    chalk(30, 0, 30, 1056, 5.4, 0.74)
    chalk(122, 1050, 122, 958, 3.4, 0.46)
    chalk(30, 958, 122, 958, 3.4, 0.46)
    # The frame of the first card
    fx, fz = (-2.996 + 3.8) * 200, (1.748 + 2.8) * 200
    chalk(fx, fz, 1490, fz, 5.0, 0.86)
    chalk(fx, 0, fx, fz, 5.0, 0.86)
    return np.clip(lin, 0.002, 0.9), height


def _wire(out):
    """A telegram: the cheap form it is glued on, folded twice for the messenger's bag, and the tape out of the machine"""
    write(out, 'wire', *paper((208, 156), 14, 960, (0.655, 0.560, 0.365), 0.42, 0.70, 0.8, 1.0, (24, 140, 26, 0.65), across=(77,), down=(104,), crush=0.011, cell=42))
    write(out, 'tape', *paper((196, 92), 16, 980, (0.715, 0.655, 0.520), 0.34, 0.16, 0.40, 0.0, crush=0.007, cell=24))
    write(out, 'mat', *playing_mat(7))


def ink_take(h, w, ppm, seed):
    """How much of its ink a printed line leaves on the paper, place by place"""
    return np.clip(0.80 + 0.16 * noise(h, w, seed, 0.10 * ppm + 1, 1.6 * ppm, 0.4) + 0.10 * noise(h, w, seed + 1, 12 * ppm, 160 * ppm, 1.0), 0.15, 1)


def frame(h, w, ppm, inset, wide, cut=0.0):
    """A printed rule all the way round, `inset` from the edge, its corners cut off by `cut`. Millimetres."""
    y, x = np.arange(h, dtype=F)[:, None] / ppm, np.arange(w, dtype=F)[None] / ppm
    dx, dy = np.minimum(x, w / ppm - x) - inset, np.minimum(y, h / ppm - y) - inset
    d = np.minimum(np.minimum(dx, dy), (dx + dy - cut) / math.sqrt(2))
    return ramp(np.abs(d), wide / 2 + 0.06, max(0.0, wide / 2 - 0.06))


def letters(size, ppm, text, high, seed, face='/System/Library/Fonts/Supplemental/Courier New Bold.ttf'):
    """Something typed through a worn ribbon, in the middle of a slip"""
    w, h = (int(round(v * ppm)) for v in size)
    font = None
    for cand in (face, 'C:/Windows/Fonts/courbd.ttf', 'C:/Windows/Fonts/cour.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf'):
        if os.path.exists(cand):
            font = ImageFont.truetype(cand, int(high * ppm))
            break
    if font is None:
        font = ImageFont.load_default()
    im = Image.new('L', (w, h), 0)
    d = ImageDraw.Draw(im)
    x0, y0, x1, y1 = d.textbbox((0, 0), text, font=font)
    d.text(((w - x1 - x0) / 2, (h - y1 - y0) / 2), text, font=font, fill=255)
    a = blur(np.asarray(im, F) / 255, 0.05 * ppm)
    return ramp(a + 0.13 * noise(h, w, seed, 0.12 * ppm + 1, 1.2 * ppm, 0.3), 0.30, 0.62) * ink_take(h, w, ppm, seed + 5)


def photograph(size, ppm, seed, picture, crop, border, foot, curve=1.0):
    """
    A print on thick glossy paper, made in a darkroom long ago: white border, warm blacks, the grain of the film, scratches,
    a corner that was bent once. `crop` is left, top, right, bottom of `picture`, 0..1.
    """
    w, h = (int(round(v * ppm)) for v in size)
    base, _ = paper(size, ppm, seed, (0.735, 0.690, 0.580), 0.0, 0.55, 0.35, 0.7)
    im = Image.open(picture).convert('L')
    x0, y0, x1, y1 = (int(round(v * n)) for v, n in zip(crop, im.size * 2))
    a, b, c, d = (int(round(v * ppm)) for v in (border, border, size[0] - border, size[1] - foot))
    grey = np.asarray(im.crop((x0, y0, x1, y1)).resize((c - a, d - b), Image.LANCZOS), F) / 255
    lo, hi = np.percentile(grey, (1.0, 99.2))
    grey = np.clip((grey - lo) / (hi - lo), 0, 1) ** curve
    # Paper grade: soft at both ends
    grey = grey * grey * (3 - 2 * grey) * 0.55 + grey * 0.45
    grain = noise(h, w, seed + 60, 0.09 * ppm + 1, 0.55 * ppm, 0.2)[b:d, a:c]
    grey = np.clip(grey + 0.070 * grain * (0.35 + 1.3 * grey * (1 - grey) * 2), 0, 1)
    lin = 0.012 + 0.72 * grey ** 2.1
    yy, xx = np.mgrid[0:d - b, 0:c - a].astype(F)
    side = np.minimum(np.minimum(xx, c - a - xx), np.minimum(yy, d - b - yy)) / ppm
    # Silver that has come to the surface where the air got at it
    mirror = np.exp(-side / 9) * ramp(noise(h, w, seed + 61, 2 * ppm, 40 * ppm, 1.0)[b:d, a:c], -0.6, 1.6)
    lin = lin[..., None] * np.array((1.0, 0.905, 0.760), F) + (0.030 * mirror * (1 - grey))[..., None] * np.array((0.80, 0.95, 1.15), F)
    col = base.copy()
    col[b:d, a:c] = lin
    # The edge of the picture as the easel left it: not quite sharp
    soft = blur(np.pad(col, ((8, 8), (8, 8), (0, 0)), mode='edge'), 0.05 * ppm)[8:-8, 8:-8]
    y, x = np.arange(h, dtype=F)[:, None], np.arange(w, dtype=F)[None]
    rim = np.minimum(np.maximum(np.abs(x - a), 0), np.abs(x - c)) * np.ones((h, 1), F), np.minimum(np.abs(y - b), np.abs(y - d)) * np.ones((1, w), F)
    near = (np.minimum(*rim) < 0.16 * ppm)[..., None]
    col = np.where(near, soft, col)
    # Dust and scratches; where the gelatine is gone the paper shows
    cut = fibres(h, w, int(size[0] * size[1] * 0.0011), 16 * ppm, seed + 62, 0.25, signed=False)
    dust = fibres(h, w, int(size[0] * size[1] * 0.0040), 0.7 * ppm, seed + 63, 1.6, signed=False)
    col = tint(col, 0.50 * np.clip(blur(cut, 0.35) * 1.6, 0, 1) + 0.55 * np.clip(dust * 0.9, 0, 1), (0.560, 0.500, 0.395))
    height = -0.020 * np.clip(cut, 0, 1.2)
    # The bent corner: a crack through the picture
    cx, cy = (w, 0) if seed % 2 else (0, 0)
    off = (np.abs(x - cx) + 0.82 * np.abs(y - cy)) / ppm - 21 + 0.7 * noise(h, w, seed + 64, 1.4 * ppm, 30 * ppm, 1.1)
    broken = ramp(noise(h, w, seed + 65, 0.2 * ppm, 4 * ppm, 0.8), -1.0, 0.4)
    col = tint(col, 0.85 * ramp(np.abs(off), 0.30, 0.06) * broken + 0.16 * np.exp(-(off / 1.1) ** 2), (0.600, 0.530, 0.410))
    height -= 0.06 * np.exp(-(off / 0.35) ** 2)
    # Thumbs on gloss
    return np.clip(col, 0.004, 0.9), height + 0.0016 * noise(h, w, seed + 66, 2 * ppm, 26 * ppm, 0.9)


def _file(out):
    """The case file: covers, labels, photographs, a cutting, the typed forms, a card from the index"""
    here = os.path.dirname(os.path.abspath(__file__))
    art = os.path.join(here, '..', 'public', 'assets', 'art')
    write(out, 'file_inside', *paper((420, 372), 7, 1110, (0.470, 0.318, 0.150), 0.55, 0.55, 0.5, 0.9, (330, 70, 41, 0.6), down=(210,), crush=0.003, cell=90))
    for i, (name, tone, coarse) in enumerate((('ar', (0.455, 0.300, 0.135), 0.6), ('de', (0.150, 0.158, 0.104), 0.9), ('zw', (0.215, 0.078, 0.043), 1.0))):
        size, ppm = (180, 244), 9
        col, height = paper(size, ppm, 1130 + 30 * i, tone, coarse, 0.45, 0.35, 0.9, crush=0.004, cell=70)
        h, w = height.shape
        # Its edges are rubbed down to the pale core of the board
        d = edge_distance(h, w, ppm)
        rub = np.exp(-d / 1.3) * ramp(noise(h, w, 1140 + 30 * i, 0.5 * ppm, 16 * ppm, 0.8), -0.5, 1.1)
        scuffs = ramp(noise(h, w, 1145 + 30 * i, 0.4 * ppm, 34 * ppm, 0.95), 1.35, 2.7)
        pale = np.minimum(np.asarray(tone, F) * 1.35 + 0.07, 0.62)
        write(out, 'cover_' + name, tint(col, 0.75 * rub + 0.24 * scuffs, pale), height)
        # What is typed on its tab
        size, ppm = (36, 13), 22
        col, height = paper(size, ppm, 1240 + i, (0.640, 0.560, 0.400), 0.2, 0.9, 0.9, 0.4)
        write(out, 'tag_' + name, tint(col, letters(size, ppm, name.upper(), 9.5, 1250 + i), (0.030, 0.022, 0.020)), height)
    size, ppm = (150, 74), 13
    for i, name in enumerate(('ar', 'de', 'zw')):
        col, height = paper(size, ppm, 1210 + 7 * i, (0.655, 0.575, 0.415), 0.22, 0.75, 0.8, 0.5, crush=0.004, cell=40)
        h, w = height.shape
        line = np.maximum(frame(h, w, ppm, 3.2, 0.85, 5.6), 0.9 * frame(h, w, ppm, 4.9, 0.26, 5.0))
        col = tint(col, 0.86 * line * ink_take(h, w, ppm, 1215 + 7 * i), (0.150, 0.026, 0.017))
        y, x = np.arange(h, dtype=F)[:, None] / ppm, np.arange(w, dtype=F)[None] / ppm
        d = np.minimum(x, size[0] - x) + np.minimum(y, size[1] - y) - 5.0
        write(out, 'label_' + name, col, height, ramp(d, -0.06, 0.06))
    size, ppm = (192, 156), 12
    write(out, 'photo_ar', *photograph(size, ppm, 1301, os.path.join(art, 'super_event_argentina.webp'), (0.115, 0.0, 0.920, 1.0), 6.4, 24.5, 0.92))
    # The note press of the opening film: build_opening_film.py --photograph
    press = os.path.join(out, 'press.png')
    if not os.path.exists(press):
        press = os.path.join(art, 'super_event_argentina.webp')
    write(out, 'photo_de', *photograph(size, ppm, 1332, press, (0.0, 0.0, 1.0, 1.0), 6.4, 24.5, 0.9))
    write(out, 'photo_zw', *photograph(size, ppm, 1363, os.path.join(art, 'art_enemy_hyperinflation.webp'), (0.0, 0.02, 1.0, 0.952), 6.4, 24.5, 0.80))
    # Cut out of a newspaper: rules, and what is left of the columns beside it
    size, ppm = (184, 132), 12
    ghost = lines_of_type(size, ppm, 1401, (3, 6, 181, 128), 4.4, 1.7, 3, 5.0)
    col, height = paper(size, ppm, 1410, (0.560, 0.480, 0.330), 0.9, 0.95, 0.3, 0.6, across=(71,), crush=0.007, cell=52, ghost=ghost)
    h, w = height.shape
    y, x = np.arange(h, dtype=F)[:, None] / ppm, np.arange(w, dtype=F)[None] / ppm
    # The scissors went through the columns on both sides
    whole = (size[0] + 80, size[1])
    print_ = np.maximum(lines_of_type(whole, ppm, 1420, (4, 2, 46.0, 131), 4.0, 1.75, 1, 4.0, False), lines_of_type(whole, ppm, 1430, (218.4, 1, 262, 131), 4.0, 1.75, 1, 4.0, False))
    print_ = print_[:, 40 * ppm:40 * ppm + w]
    rules = np.maximum(ramp(np.abs(x - 8.0), 0.17, 0.06), ramp(np.abs(x - 176.6), 0.17, 0.06)) * np.ones((h, 1), F)
    inside = ((x > 8.0) & (x < 176.6)).astype(F)
    rules = np.maximum(rules, inside * np.maximum(ramp(np.abs(y - 5.0), 0.62, 0.46), ramp(np.abs(y - 6.7), 0.17, 0.06)))
    rules = np.maximum(rules, inside * ramp(np.abs(y - 127.0), 0.17, 0.06))
    write(out, 'cutting', tint(col, 0.74 * np.maximum(print_, rules) * ink_take(h, w, ppm, 1440), (0.045, 0.040, 0.036)), height)
    # The forms, punched for a binder that they are no longer in
    size, ppm = (200, 320), 10
    for i, name in enumerate(('1', '2')):
        col, height = paper(size, ppm, 1510 + 40 * i, ((0.690, 0.608, 0.440), (0.672, 0.588, 0.420))[i], 0.16, (0.60, 0.72)[i], 0.6, 0.9,
                            ((166, 288, 38, 0.65), None)[i], across=((107, 214), (106, 213))[i], crush=0.006, cell=62)
        h, w = height.shape
        y, x = np.arange(h, dtype=F)[:, None] / ppm, np.arange(w, dtype=F)[None] / ppm
        q = np.minimum(np.hypot(x - 9.5, y - 120), np.hypot(x - 9.5, y - 200))
        col = tint(col, 0.5 * np.exp(-np.clip(q - 2.8, 0, None) / 0.5), (0.300, 0.220, 0.130))
        write(out, 'dossier_' + name, col, height, ramp(q, 2.65, 2.80))
        write(out, 'stage_tab_' + name, *paper((90, 40), 13, 1590 + i, (0.600, 0.505, 0.330), 0.35, 0.60, 0.6, 0.9, crush=0.003, cell=30))
    # Four one-piece die-cut vertical-tab dossier sheets for 3-4 stage campaigns (e.g. Argentina)
    # Body: 190mm wide (47.5u) + merged protruding right-edge tab: 22.4mm (5.6u) => 212.4mm x 320mm
    v_size = (212.4, 320.0)
    v_tones = ((0.692, 0.610, 0.442), (0.676, 0.592, 0.424), (0.686, 0.604, 0.436), (0.668, 0.586, 0.420))
    v_stains = ((156, 286, 36, 0.58), None, (148, 54, 30, 0.46), (152, 272, 32, 0.50))
    v_across = ((107, 214), (106, 213), (108, 215), (106, 214))
    # Tab vertical centers (mm from top) corresponding to y_local = +28.2, +9.4, -9.4, -28.2 on 78.5u=320mm sheet
    v_tab_cy = (45.0, 121.7, 198.3, 275.0)
    body_w, tab_half_h, r_out, k_fillet = 190.0, 35.85, 5.5, 4.5
    for i in range(4):
        col, height = paper(v_size, ppm, 1650 + 37 * i, v_tones[i], 0.16, 0.60 + 0.05 * (i % 3), 0.6, 0.9,
                            v_stains[i], across=v_across[i], crush=0.006, cell=62)
        h, w = height.shape
        y, x = np.arange(h, dtype=F)[:, None] / ppm, np.arange(w, dtype=F)[None] / ppm
        # Binder holes on left margin
        q_hole = np.minimum(np.hypot(x - 9.5, y - 120), np.hypot(x - 9.5, y - 200))
        col = tint(col, 0.5 * np.exp(-np.clip(q_hole - 2.8, 0, None) / 0.5), (0.300, 0.220, 0.130))
        # Seamless die-cut silhouette: body rectangle (x <= 190) smooth-unioned with page i's single right-edge tab
        cy = v_tab_cy[i]
        d_body = x - body_w
        qx = np.maximum(x - (v_size[0] - r_out), 0.0)
        qy = np.maximum(np.abs(y - cy) - (tab_half_h - r_out), 0.0)
        d_tab = np.hypot(qx, qy) - r_out
        d_tab = np.maximum(d_tab, np.abs(y - cy) - tab_half_h)
        h_smin = np.clip(0.5 + 0.5 * (d_tab - d_body) / k_fillet, 0.0, 1.0)
        d_union = d_tab * (1.0 - h_smin) + d_body * h_smin - k_fillet * h_smin * (1.0 - h_smin)
        # Subtle warm paper-edge wear right along the die-cut right border & tab contour
        edge_dist = np.clip(-d_union, 0.0, 20.0)
        col = tint(col, 0.26 * np.exp(-edge_dist / 1.8), (0.360, 0.275, 0.165))
        cut_alpha = ramp(-d_union, -0.14, 0.14) * ramp(q_hole, 2.65, 2.80)
        write(out, f'dossier_v{i + 1}', col, height, cut_alpha)
    # A card for a box of cards: red rule under the heading, faint blue ones for everything else
    size, ppm = (208, 236), 10
    col, height = paper(size, ppm, 1610, (0.735, 0.665, 0.510), 0.10, 0.55, 0.6, 0.9, (30, 206, 26, 0.5), crush=0.003, cell=80)
    h, w = height.shape
    y = np.arange(h, dtype=F)[:, None] / ppm
    take = ink_take(h, w, ppm, 1620)
    blue = np.zeros((h, 1), F)
    for i in range(1, 17):
        blue = np.maximum(blue, ramp(np.abs(y - 34.0 - 12.0 * i), 0.22, 0.05))
    col = tint(col, 0.50 * blue * take, (0.170, 0.250, 0.290))
    write(out, 'index_card', tint(col, 0.80 * ramp(np.abs(y - 34.0), 0.34, 0.14) * take, (0.420, 0.050, 0.036)), height)


ALL = {'wire': _wire, 'file': _file, 'news': _news, 'forms': _forms, 'stock': _stock, 'graph': _graph, 'oak': _oak, 'hung': _hung, 'ink': _ink, 'felt': _felt, 'boards': _boards, 'chalk': _chalk, 'book': _book}

if __name__ == '__main__':
    out = sys.argv[1]
    os.makedirs(out, exist_ok=True)
    for name in sys.argv[2:] or ALL:
        ALL[name](out)
