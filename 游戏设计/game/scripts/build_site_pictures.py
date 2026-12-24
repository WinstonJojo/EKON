"""
Pictures behind the pages outside a match: the back room with its sign and its owner, and one thing on the table for each way
to play. Path-traced once here, so those pages need no 3D at all.

    blender -b --factory-startup -P scripts/build_site_pictures.py -- --shot room --out DIR [--width 2880 --samples 256]
    python scripts/cut_site_pictures.py DIR public/assets/site

Every light is rendered on its own and mixed afterwards, so that a page can switch the lamp on. For a quick look while somebody
works at the computer: --cpu 4 --width 960 --samples 16 --passes sign,main

Coordinates are the game's (x right, y up, z towards the camera), the tabletop lies at y = 0. He sits as he does in the game:
banker_seated.npz holds his hands and sleeves as posed there.
"""
import math
import os
import random
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import build_back_room as room  # noqa: E402
import prop_kit as kit  # noqa: E402
import props_dealer  # noqa: E402
import props_desk as desk  # noqa: E402
from build_back_room import P, arg  # noqa: E402

TAU, UP = 2 * math.pi, math.pi / 2
ASSETS = os.path.join(HERE, '..', 'public', 'assets')
rng = random.Random(1914)

# Where the player sits: a little higher than in the game, so that the things on the table show their faces
EYE, AT, FOV = (0.0, 3.70, 9.40), (0.0, 1.62, -2.20), 43.0
PLATE_HIGH = 0.62
PITCH = math.atan2(EYE[1] - AT[1], EYE[2] - AT[2])
SHAPE = 2.4


# ------------------------------------------------------------------------------------------------- materials
def boards():
    """The tabletop: planks that have been dragged over, spilled on and leaned on for half a century."""
    n = kit.Nodes('boards')
    shift = n.t.nodes.new('ShaderNodeCombineXYZ')
    for i, k in enumerate((37.0, 91.0, 13.0)):
        n.link(n.mul(n.geo.outputs['Random Per Island'], k), shift.inputs[i])
    own = n.t.nodes.new('ShaderNodeVectorMath')
    own.operation = 'ADD'
    table = n.pos
    n.t.links.new(n.pos, own.inputs[0])
    n.t.links.new(shift.outputs[0], own.inputs[1])
    n.pos = own.outputs[0]
    grain, fine = n.noise(1.2, 8, 0.62, n.scaled(0.16, 2.6, 2.6), 0.5), n.noise(7.0, 6, 0.68, n.scaled(0.10, 3.2, 3.2))
    col = n.mix(n.step(n.add(n.mul(grain, 0.66), n.mul(fine, 0.34)), 0.32, 0.68), (0.020, 0.0115, 0.0072), (0.088, 0.050, 0.030))
    col = n.mix(n.mul(n.geo.outputs['Random Per Island'], 0.45), col, (0.030, 0.018, 0.012))
    n.pos = table
    # Varnish survives in patches; bare wood has gone grey with ash and ink
    bare = n.step(n.add(n.noise(0.30, 7, 0.62), n.mul(fine, 0.16)), 0.58, 0.66)
    col = n.mix(n.mul(bare, 0.55), col, (0.090, 0.066, 0.048))
    cut = n.top(n.noise(1.0, 2, 0.5, n.scaled(0.5, 13.0, 13.0)), n.noise(1.0, 2, 0.5, n.scaled(9.0, 0.7, 9.0)))
    cut = n.mul(n.step(cut, 0.700, 0.722), n.step(n.noise(0.35, 4), 0.44, 0.58))
    col = n.mix(n.mul(cut, 0.55), col, (0.150, 0.112, 0.080))
    spill = n.step(n.noise(0.42, 6, 0.60, n.warped(0.8, 0.5)), 0.60, 0.64)
    col = n.mix(n.mul(spill, 0.62), col, (0.010, 0.007, 0.005))
    dirt = n.math('MINIMUM', n.add(n.mul(n.crevice(1.1), 1.2), n.mul(n.step(n.noise(0.5, 5), 0.48, 0.76), 0.35)), 0.94)
    col = n.mix(dirt, col, room.SOOT)
    rough = n.lerp(bare, n.add(0.34, n.mul(fine, 0.26)), 0.86)
    rough = n.lerp(n.mul(dirt, 0.7), rough, 0.92)
    height = n.add(n.add(n.mul(grain, 0.7), n.mul(fine, 0.6)), n.mul(cut, -0.8))
    return n.surface(col, rough, 0.0, n.bump(height, 0.55, 0.035, n.rounded(0.05)), 0.45)


def picture(name, file, rough=0.6, grey=0.0, dirt=0.5, spec=0.35):
    """Something printed: a texture with its share of handling."""
    n = kit.Nodes(name)
    img = n.t.nodes.new('ShaderNodeTexImage')
    img.image = bpy.data.images.load(file)
    uv = n.t.nodes.new('ShaderNodeUVMap')
    uv.uv_map = 'whole'
    n.t.links.new(uv.outputs[0], img.inputs[0])
    col = img.outputs[0]
    if grey:
        bw = n.t.nodes.new('ShaderNodeHueSaturation')
        bw.inputs['Saturation'].default_value = 1.0 - grey
        n.t.links.new(col, bw.inputs['Color'])
        col = bw.outputs[0]
    fine = n.noise(3.0, 6, 0.66)
    col = n.mix(n.mul(n.step(fine, 0.50, 0.74), dirt), col, (0.060, 0.044, 0.030))
    return n.surface(col, n.add(rough, n.mul(fine, 0.2)), 0.0, n.bump(n.noise(1.6, 5, 0.6), 0.3, 0.03), spec)


def enamel(name, color, chip=0.5, shine=0.16):
    """Vitreous enamel: thick, glossy, broken off in shells down to black iron."""
    n = kit.Nodes(name)
    mid, fine = n.noise(1.5, 7, 0.62), n.noise(9.0, 6, 0.66)
    edge = n.mul(n.edges(0.10), n.step(n.noise(2.4, 5, 0.66), 0.60 - 0.28 * chip, 0.63 - 0.28 * chip))
    gone = n.top(edge, n.step(n.add(n.mul(mid, 0.8), n.mul(fine, 0.2)), 0.735 - 0.10 * chip, 0.745 - 0.10 * chip))
    halo = n.step(n.add(n.mul(mid, 0.8), n.mul(fine, 0.2)), 0.690 - 0.10 * chip, 0.745 - 0.10 * chip)
    col = n.mix(n.step(n.noise(0.7, 5), 0.32, 0.72), color, tuple(c * 0.70 for c in color))
    runs = n.step(n.noise(1.0, 6, 0.62, n.scaled(3.6, 3.6, 0.22)), 0.55, 0.74)
    col = n.mix(n.mul(runs, 0.55), col, (0.120, 0.052, 0.022))
    col = n.mix(n.mul(halo, 0.6), col, (0.110, 0.046, 0.018))
    col = n.mix(gone, col, n.mix(n.step(fine, 0.38, 0.66), (0.016, 0.011, 0.009), (0.070, 0.030, 0.014)))
    dirt = n.math('MINIMUM', n.add(n.mul(n.crevice(0.7), 1.0), n.mul(n.step(mid, 0.5, 0.8), 0.35)), 0.9)
    col = n.mix(dirt, col, room.SOOT)
    rough = n.lerp(gone, n.lerp(dirt, shine, 0.8), 0.85)
    return n.surface(col, rough, 0.0, n.bump(n.mul(gone, -1.0), 0.8, 0.05, n.rounded(0.05)), 0.55)


def cloth_cover():
    """Book cloth, faded where the sun and many thumbs got at it."""
    n = kit.Nodes('book')
    weave = n.top(n.noise(1.0, 2, 0.5, n.scaled(34.0, 5.0, 5.0)), n.noise(1.0, 2, 0.5, n.scaled(5.0, 34.0, 34.0)))
    mid = n.noise(1.1, 7, 0.64)
    col = n.mix(n.step(mid, 0.34, 0.70), (0.082, 0.018, 0.013), (0.150, 0.036, 0.024))
    worn = n.mul(n.edges(0.20), n.step(n.noise(3.0, 6, 0.7), 0.42, 0.62))
    col = n.mix(n.mul(worn, 0.85), col, (0.205, 0.128, 0.080))
    stain = n.step(n.noise(0.62, 6, 0.6, n.warped(1.4, 0.3)), 0.58, 0.63)
    col = n.mix(n.mul(stain, 0.5), col, (0.030, 0.010, 0.008))
    col = n.mix(n.math('MINIMUM', n.mul(n.crevice(0.6), 1.2), 0.93), col, room.SOOT)
    return n.surface(col, 0.86, 0.0, n.bump(n.add(weave, n.mul(mid, 0.4)), 0.35, 0.02, n.rounded(0.06)), 0.25)


def glass(name, color=(0.02, 0.014, 0.010)):
    n = kit.Nodes(name)
    return n.surface(color, 0.12, 0.0, None, 0.8)


def filament(name):
    """A bulb: hot in the middle, amber where the glass turns away."""
    n = kit.Nodes(name)
    face = n.t.nodes.new('ShaderNodeVectorMath')
    face.operation = 'DOT_PRODUCT'
    n.t.links.new(n.geo.outputs['Normal'], face.inputs[0])
    n.t.links.new(n.geo.outputs['Incoming'], face.inputs[1])
    core = n.math('POWER', n.math('MAXIMUM', face.outputs['Value'], 0.0), 7.0)
    return n.glow(n.mix(core, (0.110, 0.034, 0.006), (1.0, 0.64, 0.27)), 1.0)


def site_materials():
    m = kit.make_materials()
    m.update({
        'boards': boards(),
        'baize': kit.plain('baize', (0.024, 0.034, 0.022), (0.050, 0.062, 0.038), 0.96, 5.0, 0.08, grime=0.5, relief=0.7, spots=(0.022, 0.026, 0.018)),
        'chalk': kit.plain('chalk', (0.130, 0.128, 0.110), (0.330, 0.320, 0.280), 0.98, 7.0, 0.05, grime=0.3, relief=0.4, spots=(0.050, 0.058, 0.040)),
        'letter': enamel('letter', (0.300, 0.060, 0.034), 0.7),
        'letter_in': enamel('letter_in', (0.400, 0.330, 0.220), 0.4, 0.55),
        'plate': enamel('plate', (0.430, 0.372, 0.262), 0.32),
        'book': cloth_cover(),
        'bulb': filament('bulb'),
        'bulb_dead': glass('bulb_dead'),
        'flame': kit.glow('flame', (1.0, 0.44, 0.10), 1.0),
        'beacon': kit.glow('beacon', (1.0, 0.07, 0.03), 1.0),
        'lamp_glow': kit.glow('lamp_glow', (1.0, 0.62, 0.28), 1.0),
        'eyes': kit.glow('eyes', (1.0, 0.66, 0.26), 1.0),
        'photo': picture('photo', os.path.join(ASSETS, 'art', 'art_corralito_2001.webp'), 0.38, 1.0, 0.45, 0.5),
        'photo_b': picture('photo_b', os.path.join(ASSETS, 'art', 'art_currency_board_1991.webp'), 0.38, 1.0, 0.45, 0.5),
        'manila': kit.paper('manila', (0.330, 0.215, 0.098), (0.170, 0.098, 0.040)),
        'manila_b': kit.paper('manila_b', (0.265, 0.160, 0.070), (0.120, 0.066, 0.027)),
        'print': kit.paper('print', (0.520, 0.460, 0.330), (0.300, 0.235, 0.140)),
    })
    return m


# ---------------------------------------------------------------------------------------------------- the sign
def ellipse(cx, cy, rx, ry, n):
    return [(cx + rx * math.cos(TAU * i / n), cy + ry * math.sin(TAU * i / n)) for i in range(n)]


def along(points, step, closed=False):
    """Places at even steps along a line, its ends included."""
    pts = points + points[:1] if closed else points
    lengths = [math.dist(a, b) for a, b in zip(pts, pts[1:])]
    total = sum(lengths)
    count = max(1, round(total / step))
    out = []
    for i in range(count if closed else count + 1):
        d = total * i / count
        for a, b, length in zip(pts, pts[1:], lengths):
            if d <= length + 1e-9:
                out.append((a[0] + (b[0] - a[0]) * d / length, a[1] + (b[1] - a[1]) * d / length))
                break
            d -= length
    return out


S = 0.22
LETTERS = {
    # width, outlines counter-clockwise (the second one is a hole), lines of bulbs
    'E': (0.74, [[(0, 0), (0.74, 0), (0.74, S), (S, S), (S, 0.39), (0.62, 0.39), (0.62, 0.61), (S, 0.61), (S, 1 - S), (0.74, 1 - S), (0.74, 1), (0, 1)]],
          [([(0.11, 0.11), (0.11, 0.89)], False), ([(0.235, 0.11), (0.645, 0.11)], False), ([(0.235, 0.50), (0.53, 0.50)], False), ([(0.235, 0.89), (0.645, 0.89)], False)]),
    'K': (0.80, [[(0, 0), (S, 0), (S, 0.24), (0.335, 0.393), (0.53, 0), (0.80, 0), (0.495, 0.607), (0.79, 1), (0.52, 1), (S, 0.60), (S, 1), (0, 1)]],
          [([(0.11, 0.11), (0.11, 0.89)], False), ([(0.27, 0.47), (0.605, 0.90)], False), ([(0.455, 0.385), (0.625, 0.09)], False)]),
    'O': (0.90, [ellipse(0.45, 0.5, 0.45, 0.5, 44), ellipse(0.45, 0.5, 0.235, 0.285, 44)], [(ellipse(0.45, 0.5, 0.342, 0.392, 60), True)]),
    'N': (0.82, [[(0, 0), (S, 0), (S, 0.62), (0.60, 0), (0.82, 0), (0.82, 1), (0.60, 1), (0.60, 0.38), (S, 1), (0, 1)]],
          [([(0.11, 0.09), (0.11, 0.90)], False), ([(0.71, 0.10), (0.71, 0.91)], False), ([(0.215, 0.78), (0.605, 0.215)], False)]),
}
SIGN = dict(high=2.16, gap=0.40, low=4.22, back=-6.12, deep=0.34)
# Burnt out: letter and number of the bulb
DEAD = {('E', 9), ('K', 2), ('K', 13), ('O', 7), ('N', 11), ('N', 16)}


def sign(k):
    """Channel letters from a dance hall that went under: sheet iron, enamel, and a bulb wherever one still fits."""
    h, deep, z0 = SIGN['high'], SIGN['deep'], SIGN['back']
    total = sum(LETTERS[c][0] for c in 'EKON') * h + 3 * SIGN['gap']
    left = -total / 2 - 0.05
    sag = {'E': 0.012, 'K': -0.010, 'O': 0.006, 'N': -0.022}
    for c in 'EKON':
        width, outlines, lines = LETTERS[c]
        with k.frame(left + width * h / 2, SIGN['low'] + h / 2, z0, lean=sag[c]):
            def at(p, z=0.0):
                return (p[0] - width / 2) * h, (p[1] - 0.5) * h, z
            k.node('letter_' + c)
            # Back plate: the hole of the O is simply left out
            if len(outlines) == 1:
                with k.frame(0, 0, 0, tilt=UP):
                    k.slab([(at(p)[0], -at(p)[1]) for p in outlines[0]][::-1], -0.02, 0.0, 'letter_in')
            else:
                a, b = outlines
                k.sheet(len(a), 1, lambda u, v: at(tuple(q + (w - q) * v for q, w in zip(b[round(u * len(a)) % len(a)], a[round(u * len(a)) % len(a)])), 0.0), 'letter_in', False)
            for outline in outlines:
                n = len(outline)
                turn = 1 if outline is outlines[0] else -1
                for i in range(n):
                    p, q = at(outline[i]), at(outline[(i + 1) % n])
                    d = math.dist(p, q)
                    nx, ny = (q[1] - p[1]) / d * turn, -(q[0] - p[0]) / d * turn
                    smooth = n > 20
                    for off, mat in ((0.0, 'letter'), (-0.024, 'letter_in')):
                        e = [(p[0] + nx * off, p[1] + ny * off), (q[0] + nx * off, q[1] + ny * off)]
                        face = [(*e[0], -0.02), (*e[1], -0.02), (*e[1], deep), (*e[0], deep)]
                        k.quad(face if (turn > 0) == (off == 0.0) else face[::-1], mat)
                    if not smooth and i % 2 == 0:
                        for t in (0.25, 0.75):
                            k.bolt(p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, 0.10, 0.017, 'x' if abs(nx) > 0.7 and nx > 0 else '-x' if abs(nx) > 0.7 else 'y' if ny > 0 else '-y')
                k.sweep([(at(p)[0], at(p)[1], deep) for p in outline], 0.026, 'letter', 6, True)
            i = 0
            for line, closed in lines:
                for p in along(line, 0.112, closed):
                    x, y, _ = at(p)
                    k.cyl((x, y, 0.0), (x, y, 0.070), 0.044, 'black', 10)
                    k.cyl((x, y, 0.066), (x, y, 0.106), 0.030, 'brass', 10)
                    dead = (c, i) in DEAD
                    if not dead or c != 'K':
                        # A pear-shaped glass, its axis towards the hall
                        with k.frame(x, y, 0.104, tilt=UP):
                            k.lathe([(0.026, 0.0), (0.036, 0.020), (0.058, 0.054), (0.066, 0.086), (0.058, 0.118), (0.034, 0.140), (0.0004, 0.148)], 0, 0, 0,
                                    'bulb_dead' if dead else 'bulb', 12)
                    i += 1
        left += width * h + SIGN['gap']
    k.node('sign_rails')
    # Two angle irons behind, clamps, and what is left of the wiring
    for y in (SIGN['low'] + 0.40, SIGN['low'] + 1.74):
        k.box(9.4, 0.12, 0.030, -0.05, y, z0 - 0.050, 'rust', 0.004)
        k.box(9.4, 0.030, 0.10, -0.05, y + 0.050, z0 - 0.095, 'rust', 0.004)
        for x in (-4.55, -2.42, -0.17, 2.18, 4.45):
            k.bolt(x, y, z0 - 0.034, 0.034, 'z')
    for x in (-4.60, 4.50):
        chain(k, (x, SIGN['low'] + 1.80, z0 - 0.09), (x + 0.02, 6.60, z0 - 0.50))
        k.box(0.08, 1.60, 0.030, x, SIGN['low'] + 1.07, z0 - 0.075, 'rust', 0.004)
    ends = [(-4.45, 4.70), (-2.20, 4.42), (-0.10, 4.50), (2.10, 4.40), (4.40, 4.86)]
    for a, b in zip(ends, ends[1:]):
        k.wire([(a[0], a[1], z0 - 0.03), (a[0] + 0.4, a[1] - 0.36, z0 + 0.06), ((a[0] + b[0]) / 2, min(a[1], b[1]) - 0.52, z0 + 0.10), (b[0] - 0.4, b[1] - 0.34, z0 + 0.05), (b[0], b[1], z0 - 0.03)],
               0.022, 'rubber', 6, 22)
    k.box(0.52, 0.40, 0.20, 4.92, 5.02, z0 - 0.02, 'grey', 0.02)
    k.cyl((4.92, 5.02, z0 + 0.08), (4.92, 5.02, z0 + 0.12), 0.05, 'red', 12)
    k.wire([(4.92, 4.82, z0), (5.02, 4.40, z0 + 0.02), (5.60, 4.02, z0 - 0.1), (6.40, 4.10, z0 - 0.4), (6.92, 4.60, z0 - 0.7)], 0.034, 'rubber', 7, 26)


def chain(k, a, b, r=0.020, link=0.150):
    n = max(2, round(math.dist(a, b) / (link * 0.72)))
    for i in range(n):
        t = (i + 0.5) / n
        c = [p + (q - p) * t for p, q in zip(a, b)]
        pts = []
        for j in range(12):
            w = TAU * j / 12
            u, v = 0.036 * math.cos(w), (link / 2 - 0.036) * (1 if math.sin(w) > 0 else -1) + 0.036 * math.sin(w)
            pts.append((c[0] + u, c[1] + v, c[2]) if i % 2 else (c[0], c[1] + v, c[2] + u))
        k.sweep(pts, r * 0.72, 'steel', 5, True)


# --------------------------------------------------------------------------------------- the table and what is on it
MAT = (-4.10, 3.90, -2.76, 2.30)


def tabletop(k):
    k.node('tabletop')
    z = -3.86
    while z < 4.6:
        w = 0.98 + rng.uniform(-0.07, 0.07)
        k.box(14.5, 0.20, w - 0.014, -0.1 + rng.uniform(-0.03, 0.03), -0.10 + rng.uniform(-0.004, 0.004), z + w / 2, 'boards', 0.012)
        z += w
    k.box(14.7, 0.34, 0.05, -0.1, -0.16, -3.90, 'iron', 0.008)
    # Baize with the players' chalk lines, as in the game
    x0, x1, z0, z1 = MAT
    k.slab([(x0, z0), (x1, z0), (x1, z1), (x0, z1)][::-1], 0.0, 0.022, 'baize', 0.006)
    for z in (-0.86, 0.94):
        for x in (-2.48, -1.29, -0.10, 1.09, 2.28):
            for s in (-1, 1):
                k.box(1.09, 0.0012, 0.020, x, 0.0228, z + s * 0.80, 'chalk', 0.0, turn=rng.uniform(-0.006, 0.006))
                k.box(0.020, 0.0012, 1.60, x + s * 0.535, 0.0228, z, 'chalk', 0.0, turn=rng.uniform(-0.006, 0.006))
    for x in (x0 + 0.09, x1 - 0.09):
        for z in (z0 + 0.09, z1 - 0.09):
            k.cyl((x, 0.020, z), (x, 0.030, z), 0.070, 'steel', 18)
            k.bolt(x, 0.029, z, 0.036, mat='iron', washer=False, h=0.028)


def manual(k):
    """The book that explains the trade, leaning on a brick of notes so that it can be read from across the table."""
    k.node('manual')
    w, h, d = 1.66, 2.20, 0.250
    with k.frame(0, 0.030, 0, tilt=-1.02):
        # Covers, spine, block of pages with a dished front edge
        k.box(w, h, 0.034, 0, h / 2, d / 2 + 0.017, 'book', 0.010)
        k.box(w, h, 0.034, 0, h / 2, -d / 2 - 0.017, 'book', 0.010)
        k.wrap(2, 14, lambda t, a: (-w / 2 + 0.010 - 0.050 * max(0.0, math.cos(a)), h * t, (d / 2 + 0.030) * math.sin(a)) if math.cos(a) > 0 else (-w / 2 + 0.045, h * t, (d / 2 + 0.030) * math.sin(a)), 'book')
        for i in range(12):
            z = -d / 2 + d * (i + 0.5) / 12
            k.box(w - 0.090 - 0.010 * math.sin(i * 1.9), h - 0.075, d / 12 * 0.90, 0.020 - 0.012 * ((i / 5.5 - 1) ** 2), h / 2 + 0.004 * math.sin(i * 2.3), z, 'paper', 0.0)
        z = d / 2 + 0.0345
        # Corners of brass, a pasted label, blind-stamped rules
        for x, y, s in ((w / 2, 0.0, 1), (w / 2, h, 1)):
            t = 1 if y else -1
            k.slab([(0, 0), (-0.20, 0), (0, 0.20)], 0, 0.001, 'brass') if False else None
            k.box(0.215, 0.215, 0.010, x - 0.100, y - t * 0.100, z, 'brass', 0.003)
        k.box(1.120, 0.780, 0.006, -0.020, h * 0.665, z, 'print', 0.0)
        for y in (h * 0.665 - 0.360, h * 0.665 + 0.360):
            k.box(1.040, 0.010, 0.002, -0.020, y, z + 0.004, 'coal', 0.0)
        k.text("OPERATOR'S", 0.150, -0.020, h * 0.665 + 0.215, z + 0.0035, 'coal', 0.0010)
        k.text('MANUAL', 0.250, -0.020, h * 0.665 + 0.020, z + 0.0035, 'dymo', 0.0010)
        k.text('ECONOMIC  KINETICS  OF  NATIONS', 0.052, -0.020, h * 0.665 - 0.180, z + 0.0035, 'coal', 0.0008)
        k.text('No 1  ·  1914', 0.066, -0.020, h * 0.665 - 0.275, z + 0.0035, 'coal', 0.0008)
        # The wheel that is on the coins, the cards and the vault door
        cx, cy, r = -0.020, h * 0.235, 0.300
        k.torus(cx, cy, z, r, 0.020, 'brass', 40, 6, 'z')
        k.torus(cx, cy, z, r * 0.40, 0.014, 'brass', 28, 6, 'z')
        for i in range(6):
            a = TAU * i / 6 + UP
            k.box(r * 0.62, 0.040, 0.016, cx + r * 0.70 * math.cos(a), cy + r * 0.70 * math.sin(a), z + 0.002, 'brass', 0.004, lean=-a)
        k.cyl((cx, cy, z), (cx, cy, z + 0.020), 0.050, 'brass', 18)
        # Slips somebody has left between the pages
        for x, y, mat, a in ((0.88, 1.72, 'dymo', 0.05), (0.90, 1.30, 'notes', -0.04), (0.885, 0.86, 'typed', 0.03)):
            k.box(0.300, 0.150, 0.004, x, y, -0.02 + 0.06 * a, mat, 0.0, lean=a)
        k.sweep([(0.10, h - 0.02, 0.02), (0.11, h + 0.05, 0.03), (0.16, h + 0.10, 0.10), (0.20, h + 0.02, 0.19)], 0.012, 'dymo', 5)
    for i in range(4):
        desk.note_brick(k, 0.10 + 0.03 * math.sin(i * 2.0), 0.024 + i * 0.108, -1.52, 0.08 * math.sin(i * 3.1), 0.106)


def folder(k, tag, w, h, thick, tab, mat):
    """One case: two leaves of board, papers between them, a tab with its letters."""
    k.box(w, h, 0.016, 0, h / 2, thick / 2, mat, 0.004)
    k.box(w, h + 0.05, 0.016, 0, (h + 0.05) / 2, -thick / 2, mat, 0.004)
    k.box(0.62, 0.20, 0.016, tab, h + 0.130, -thick / 2, mat, 0.006)
    k.box(0.50, 0.125, 0.004, tab, h + 0.132, -thick / 2 + 0.0095, 'print', 0.0)
    k.text(tag, 0.118, tab, h + 0.130, -thick / 2 + 0.0125, 'dymo', 0.0008)
    for i in range(6):
        z = -thick / 2 + 0.014 + (thick - 0.028) * i / 5
        k.box(w - 0.07 - 0.04 * abs(math.sin(i * 1.7)), h - 0.02, 0.004, 0.012 * math.sin(i * 2.7), h / 2 + 0.014 + 0.026 * abs(math.sin(i * 2.1)), z, 'typed' if i % 2 else 'paper', 0.0, lean=0.010 * math.sin(i * 4.1))


def dossiers(k):
    """Three countries in a steel tray, the nearest one half pulled out."""
    k.node('dossiers')
    w, d = 2.44, 1.10
    k.box(w, 0.036, d, 0, 0.046, 0, 'olive', 0.006)
    for s in (-1, 1):
        k.extrude([(d / 2, 0.03), (d / 2, 0.34), (0.10, 0.46), (-d / 2, 0.92), (-d / 2, 0.03)][::-1], s * w / 2 - 0.016, s * w / 2 + 0.016, 'olive', 0.006)
        k.box(0.10, 0.030, 0.26, s * (w / 2 + 0.030), 0.30, 0.10, 'steel', 0.006)
        for z in (0.0, 0.20):
            k.bolt(s * (w / 2 + 0.016), 0.30, z, 0.018, 'x' if s > 0 else '-x')
    k.box(w, 0.90, 0.032, 0, 0.47, -d / 2, 'olive', 0.006)
    k.box(w, 0.31, 0.032, 0, 0.185, d / 2, 'olive', 0.006)
    k.box(0.62, 0.150, 0.010, -0.62, 0.190, d / 2 + 0.020, 'steel', 0.004)
    k.box(0.54, 0.096, 0.004, -0.62, 0.190, d / 2 + 0.0265, 'print', 0.0)
    k.text('CASES', 0.074, -0.62, 0.190, d / 2 + 0.0290, 'coal', 0.0008)
    k.cyl((0.45, 0.150, d / 2 + 0.05), (0.95, 0.150, d / 2 + 0.05), 0.016, 'bright', 8)
    for x in (0.45, 0.95):
        k.cyl((x, 0.150, d / 2), (x, 0.150, d / 2 + 0.055), 0.016, 'bright', 8)
    for z in (-0.44, 0.44):
        for s in (-1, 1):
            k.cyl((s * 1.08, 0.0, z), (s * 1.08, 0.034, z), 0.050, 'rubber', 10)
    with k.frame(0.02, 0.07, -0.40, tilt=-0.13, lean=0.012):
        folder(k, 'ZW', 2.24, 1.62, 0.150, 0.72, 'manila_b')
    with k.frame(-0.02, 0.07, -0.10, tilt=-0.17, lean=-0.016):
        folder(k, 'DE', 2.22, 1.42, 0.140, -0.02, 'folder')
    with k.frame(0.03, 0.07, 0.235, tilt=-0.25, lean=0.020):
        folder(k, 'AR', 2.24, 1.22, 0.170, -0.76, 'manila')
        z = 0.085 + 0.009
        # Printed form, a photograph under its clip, and the only colour on it
        k.box(1.02, 0.62, 0.003, -0.46, 0.78, z, 'print', 0.0, lean=0.015)
        k.text('CENTRAL BANK', 0.092, -0.46, 0.985, z + 0.003, 'coal', 0.0007, lean=0.015)
        for i in range(3):
            k.box(0.86 - 0.12 * (i % 2), 0.008, 0.001, -0.46 - 0.06 * (i % 2), 0.890 - i * 0.062, z + 0.0025, 'coal', 0.0, lean=0.015)
        k.text('SECRET', 0.150, -0.42, 0.605, z + 0.0045, 'ink', 0.0007, lean=0.10)
        for off in (-0.092, 0.092):
            k.box(0.70, 0.013, 0.0012, -0.42 + off * math.sin(0.10), 0.605 + off * math.cos(0.10), z + 0.0045, 'ink', 0.0, lean=0.10)
        with k.frame(0.56, 0.800, z + 0.012, lean=-0.085, tilt=0.02):
            k.box(0.900, 0.700, 0.004, 0, 0, 0, 'letters', 0.0)
            k.screen([(-0.405, -0.305, 0.0030), (0.405, -0.305, 0.0030), (0.405, 0.305, 0.0030), (-0.405, 0.305, 0.0030)], 'photo')
            clip(k, -0.250, 0.330, 0.006)
        with k.frame(0.62, 0.700, z + 0.004, lean=0.13):
            k.box(0.820, 0.640, 0.004, 0, 0, 0, 'letters', 0.0)
            k.screen([(-0.365, -0.275, 0.0026), (0.365, -0.275, 0.0026), (0.365, 0.275, 0.0026), (-0.365, 0.275, 0.0026)], 'photo_b')
        string = 0.0085
        k.sweep([(1.135, 0.36, -0.10), (1.140, 0.36, z), (0.30, 0.350, z + 0.018), (-0.40, 0.362, z + 0.014), (-1.135, 0.352, z), (-1.135, 0.352, -0.10)], string, 'string', 5)


def clip(k, x, y, z, s=1.0):
    pts = [(-0.030, -0.110), (-0.030, 0.060), (0.0, 0.092), (0.030, 0.060), (0.030, -0.140), (0.0, -0.170), (-0.052, -0.140), (-0.052, 0.080)]
    k.sweep(kit.curve([(x + a * s, y + b * s, z) for a, b in pts], 26), 0.0075, 'bright', 6)


def plate(k, x, z, wide, high=PLATE_HIGH):
    """Enamel sign on two pegs; what it says is printed by the page. It leans back so that it squarely faces the player."""
    with k.frame(x, 0.030, z, tilt=-PITCH):
        k.box(wide, high, 0.026, 0, 0.13 + high / 2, 0, 'plate', 0.012)
        k.box(wide - 0.10, 0.012, 0.003, 0, 0.13 + 0.050, 0.0140, 'dymo', 0.0)
        k.box(wide - 0.10, 0.012, 0.003, 0, 0.13 + high - 0.050, 0.0140, 'dymo', 0.0)
        for s in (-1, 1):
            k.box(0.012, high - 0.10, 0.003, s * (wide / 2 - 0.050), 0.13 + high / 2, 0.0140, 'dymo', 0.0)
            k.screw(s * (wide / 2 - 0.095), 0.13 + high / 2, 0.013, 0.022)
            k.box(0.050, 0.30, 0.018, s * wide * 0.30, 0.13, -0.022, 'steel', 0.004)
            k.box(0.150, 0.022, 0.34, s * wide * 0.30, 0.0, -0.02, 'steel', 0.004, tilt=PITCH)


# One thing for each way to play: name, place, turn, scale, and the place of its plate
THINGS = {'manual': ((-3.62, 0.022, 0.86), 0.17, 1.08), 'dossiers': ((-0.02, 0.022, 0.30), 0.0, 1.04), 'dealer': ((3.62, 0.022, 0.30), -0.36, 1.46)}
PLATES = {'manual': (-3.32, 2.62, 2.06), 'dossiers': (0.0, 2.62, 2.06), 'dealer': (3.32, 2.62, 2.06)}


def backs(k):
    """Cards the machine has already thrown."""
    for x, z, turn, y in ((2.30, 1.30, 0.62, 0.030), (2.62, 1.62, 0.20, 0.036), (3.02, 1.52, -0.22, 0.044)):
        with k.frame(x, y, z, turn=turn):
            k.box(0.72, 0.007, 1.08, 0, 0, 0, 'letters', 0.0)
            k.screen([(-0.36, 0.0042, 0.54), (0.36, 0.0042, 0.54), (0.36, 0.0042, -0.54), (-0.36, 0.0042, -0.54)], 'card_back')


def things(k):
    (x, y, z), turn, s = THINGS['manual']
    with k.frame(x, y, z, turn=turn, scale=s):
        manual(k)
    (x, y, z), turn, s = THINGS['dossiers']
    with k.frame(x, y, z, turn=turn, scale=s):
        dossiers(k)
    (x, y, z), turn, s = THINGS['dealer']
    with k.frame(x, y, z, turn=turn, scale=s):
        props_dealer.dealer(k)
    k.node('plates')
    for x, z, wide in PLATES.values():
        plate(k, x, z, wide)
    k.node('backs')
    backs(k)


def clutter(k):
    """The rest of his evening."""
    k.node('clutter')
    with k.frame(5.75, 0, -2.90, turn=-0.78, scale=1.08):
        desk.work_lamp(k)
    k.node('clutter2')
    desk.bundle(k, -6.05, -2.50, 0.10, (0.150, 0.120, 0.090))
    desk.roll(k, -4.50, -3.05, 0.05, 1.180, 0.062, 'blueprint')
    desk.oil_can(k, -6.20, -1.05)
    desk.pencil_tin(k, -5.95, 0.55)
    desk.key_ring(k, -5.80, 2.30)
    desk.mug(k, 5.75, 0.95)
    desk.bill_spike(k, 6.35, -0.55)
    with k.frame(0.0, 0, 0.0):
        desk.money(k)
    for x, z, m in ((-1.86, 1.62, 'brass'), (-1.72, 1.40, 'steel'), (-2.02, 1.44, 'brass'), (1.70, 1.52, 'brass'), (5.15, 2.05, 'brass'), (5.32, 2.22, 'steel')):
        desk.coin(k, x, z, 0.024, mat=m)
    desk.coin(k, -1.80, 1.50, 0.036, tilt=0.12)
    desk.pencil(k, (1.45, 0.046, 1.72), (2.02, 0.046, 1.46), 0.0200, 'red')
    # Ashtray with a cigar in front of him
    with k.frame(1.42, 0.022, -1.62):
        k.lathe([(0.0, 0.0), (0.260, 0.0), (0.276, 0.014), (0.290, 0.086), (0.278, 0.098), (0.262, 0.088), (0.236, 0.030), (0.0, 0.026)], 0, 0, 0, 'brass', 30)
        k.lathe([(0.0, 0.050), (0.120, 0.044), (0.190, 0.034), (0.228, 0.030)][::-1], 0, 0, 0, 'ash', 20)
        k.cyl((0.02, 0.086, 0.02), (0.44, 0.128, 0.10), 0.036, 'cigar', 14, 0.034)
        k.cyl((0.02, 0.086, 0.02), (-0.03, 0.081, 0.011), 0.0345, 'ash', 14, 0.026)


# ------------------------------------------------------------------------------------------------------- the owner
def his_hands(k_names):
    """Gloves and sleeves in the pose they have in the game."""
    import build_arms
    import build_gloves

    data = np.load(os.path.join(HERE, 'banker_seated.npz'))
    glove = bpy.data.materials.new('glove')
    glove.use_nodes = True
    t = glove.node_tree
    b = next(x for x in t.nodes if x.type == 'BSDF_PRINCIPLED')
    b.inputs['Roughness'].default_value, b.inputs['Specular IOR Level'].default_value = 0.44, 0.5
    for file, colour in (('banker_glove.webp', True), ('banker_glove_normal.webp', False)):
        img = t.nodes.new('ShaderNodeTexImage')
        img.image = bpy.data.images.load(os.path.join(ASSETS, 'models', file))
        if colour:
            t.links.new(img.outputs[0], b.inputs['Base Color'])
        else:
            img.image.colorspace_settings.name = 'Non-Color'
            n = t.nodes.new('ShaderNodeNormalMap')
            n.inputs['Strength'].default_value = 1.2
            t.links.new(img.outputs[0], n.inputs['Color'])
            t.links.new(n.outputs[0], b.inputs['Normal'])
    sleeve = glove.copy()
    sleeve.name = 'sleeve'
    for node in sleeve.node_tree.nodes:
        if node.type == 'TEX_IMAGE':
            normal = 'normal' in node.image.name
            node.image = bpy.data.images.load(os.path.join(ASSETS, 'models', 'banker_arm_normal.webp' if normal else 'banker_arm.webp'))
            if normal:
                node.image.colorspace_settings.name = 'Non-Color'
        if node.type == 'BSDF_PRINCIPLED':
            node.inputs['Roughness'].default_value, node.inputs['Specular IOR Level'].default_value = 0.95, 0.15
    for name in ('glove_r', 'glove_l', 'arm_r', 'arm_l'):
        co, uv, tri = data[name + '_co'], data[name + '_uv'], data[name + '_tri'].reshape(-1, 3)
        me = bpy.data.meshes.new(name)
        me.from_pydata([tuple(P(*map(float, c))) for c in co], [], tri.tolist())
        layer = me.uv_layers.new(name='uv')
        arm = name.startswith('arm')
        flat = uv[tri.reshape(-1)].astype(np.float32)
        if True:
            # glTF counts v from the top
            flat = np.column_stack([flat[:, 0], 1 - flat[:, 1]]).astype(np.float32)
        layer.data.foreach_set('uv', flat.ravel())
        bm = bmesh.new()
        bm.from_mesh(me)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
        bm.to_mesh(me)
        bm.free()
        me.shade_smooth()
        me.materials.append(sleeve if arm else glove)
        o = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(o)


def his_body(path):
    """Face, hat and coat from build_banker.py, saved once as `path`: carving them takes a minute."""
    with bpy.data.libraries.load(path) as (source, target):
        target.objects = [n for n in source.objects if n == 'banker']
    o = target.objects[0]
    o.matrix_world = Matrix.Translation(P(-0.1, -1.78, -5.45)) @ Matrix.Scale(4.0, 4)
    bpy.context.scene.collection.objects.link(o)
    return o


def his_eyes(k):
    k.node('eyes')
    with k.frame(-0.1, -1.78 + 4.0 * 1.24, -5.45, scale=4.0 * 1.38):
        for s in (-1, 1):
            k.lathe([(0.0004, -0.0060), (0.0050, -0.0040), (0.0066, 0.0), (0.0050, 0.0040), (0.0004, 0.0060)], s * 0.064, -0.007, 0.101, 'eyes', 12)


def save_banker(path):
    import build_banker

    scene, obj, *_ = build_banker.build()
    for o in list(scene.objects):
        if o != obj:
            bpy.data.objects.remove(o)
    bpy.data.libraries.write(path, {obj}, compress=True)


def concrete_wall():
    """Authentic poured architectural concrete wall directly behind the menu desk: fine aggregate, pinholes, faint formwork joints."""
    n = kit.Nodes('concrete_wall')
    broad = n.noise(0.32, 7, 0.62)
    mid = n.noise(1.8, 6, 0.65)
    fine = n.noise(16.0, 6, 0.70)
    pits = n.t.nodes.new('ShaderNodeTexVoronoi')
    pits.feature = 'F1'
    n.link(n.pos, pits.inputs['Vector'])
    pits.inputs['Scale'].default_value = 26.0
    pinhole = n.step(pits.outputs['Distance'], 0.0, 0.14, 1.0, 0.0)

    # Poured concrete tonal range: cool mineral ash-grey, subtle trowel variation
    col = n.mix(n.step(broad, 0.25, 0.75), (0.068, 0.072, 0.076), (0.128, 0.133, 0.139))
    col = n.mix(n.mul(n.step(mid, 0.44, 0.76), 0.35), col, (0.046, 0.049, 0.052))
    col = n.mix(n.mul(n.step(fine, 0.50, 0.80), 0.22), col, (0.155, 0.160, 0.166))
    col = n.mix(n.mul(pinhole, 0.45), col, (0.025, 0.027, 0.029))

    # Faint formwork panel seams (horizontal pours + vertical joints)
    v = n.t.nodes.new('ShaderNodeCombineXYZ')
    n.link(n.axis('x'), v.inputs[0])
    n.link(n.axis('z'), v.inputs[1])
    t = n.t.nodes.new('ShaderNodeTexBrick')
    n.link(v.outputs[0], t.inputs['Vector'])
    t.offset = 0.0
    for key, value in {'Scale': 0.20, 'Mortar Size': 0.004, 'Mortar Smooth': 0.35, 'Bias': 0.0, 'Brick Width': 1.8, 'Row Height': 1.1}.items():
        t.inputs[key].default_value = value
    seam = t.outputs['Fac']
    col = n.mix(n.mul(seam, 0.75), col, (0.036, 0.038, 0.041))

    # Subtle ambient grime near corners & bottom edge behind the desk
    dirt = n.math('MINIMUM', n.mul(n.crevice(1.4), 0.65), 0.80)
    col = n.mix(dirt, col, (0.018, 0.019, 0.021))

    rough = n.lerp(n.add(n.mul(broad, 0.5), n.mul(fine, 0.5)), 0.76, 0.93)
    height = n.add(n.add(n.mul(broad, 0.25), n.mul(fine, 0.22)), n.add(n.mul(seam, -0.45), n.mul(pinhole, -0.65)))
    return n.surface(col, rough, 0.0, n.bump(height, 0.42, 0.022), 0.36)


def hall(scene):
    """Start menu enclosure: desk pushed flush against an authentic poured-concrete wall with minimal steel framing on both sides."""
    materials = room.make_materials()
    materials['concrete_wall'] = concrete_wall()
    b = room.Builder(materials)

    WALL_Z = -4.04
    SIDE_X = 14.5
    FLOOR = -4.3
    CEIL = 7.4
    FRONT = 13.0

    # Monolithic poured-concrete wall directly behind the desk (z = -4.04, desk bumper ends at -3.925)
    b.texel = 1.0
    b.quad([(-SIDE_X, FLOOR, WALL_Z), (SIDE_X, FLOOR, WALL_Z), (SIDE_X, CEIL, WALL_Z), (-SIDE_X, CEIL, WALL_Z)], 'concrete_wall')

    # Side concrete walls & slate floor / ceiling for physical light bounce
    b.quad([(-SIDE_X, FLOOR, FRONT), (SIDE_X, FLOOR, FRONT), (SIDE_X, FLOOR, WALL_Z), (-SIDE_X, FLOOR, WALL_Z)], 'floor')
    b.quad([(-SIDE_X, CEIL, WALL_Z), (SIDE_X, CEIL, WALL_Z), (SIDE_X, CEIL, FRONT), (-SIDE_X, CEIL, FRONT)][::-1], 'concrete')
    for s in (-1, 1):
        x = s * SIDE_X
        near, far = (WALL_Z, FRONT) if s > 0 else (FRONT, WALL_Z)
        b.quad([(x, FLOOR, near), (x, FLOOR, far), (x, CEIL, far), (x, CEIL, near)], 'concrete')
    # Front wall behind player camera (light bounce only)
    b.quad([(-SIDE_X, FLOOR, FRONT), (SIDE_X, FLOOR, FRONT), (SIDE_X, CEIL, FRONT), (-SIDE_X, CEIL, FRONT)], 'dark')

    # Minimal structural steel I-beam columns flanking the desk (X = ±8.55) + overhead header beam
    for s in (-1, 1):
        cx = s * 8.55
        cz = WALL_Z + 0.34
        # H-column: front flange, rear flange, central web
        b.box(0.54, CEIL - FLOOR, 0.08, cx, (CEIL + FLOOR) / 2, cz + 0.24, 'steel', 0.008)
        b.box(0.54, CEIL - FLOOR, 0.08, cx, (CEIL + FLOOR) / 2, cz - 0.24, 'steel', 0.008)
        b.box(0.08, CEIL - FLOOR, 0.44, cx, (CEIL + FLOOR) / 2, cz, 'frame', 0.004)
        # Clean bolted steel gusset brackets joining column to overhead girder
        b.box(0.92, 0.88, 0.14, cx - s * 0.46, 4.92, cz, 'frame', 0.01)
        for bx in (0.18, 0.56):
            for by in (4.65, 5.15):
                b.cyl((cx - s * bx, by, cz + 0.07), (cx - s * bx, by, cz + 0.11), 0.035, 'steel', 8)

    # Overhead structural steel girder across the top
    b.box(SIDE_X * 2, 0.46, 0.52, 0.0, 5.56, WALL_Z + 0.34, 'frame', 0.012)
    b.box(SIDE_X * 2, 0.09, 0.62, 0.0, 5.32, WALL_Z + 0.34, 'steel', 0.008)
    b.box(SIDE_X * 2, 0.09, 0.62, 0.0, 5.80, WALL_Z + 0.34, 'steel', 0.008)

    mesh = bpy.data.meshes.new('hall')
    b.bm.to_mesh(mesh)
    b.bm.free()
    for m in materials.values():
        m.name = 'room_' + m.name
        mesh.materials.append(m)
    scene.collection.objects.link(bpy.data.objects.new('hall', mesh))


def lamp(scene, name, kind, at, to, color, **kw):
    data = bpy.data.lights.new(name, kind)
    data.color, data.energy = color, 0.0
    for key, value in kw.items():
        setattr(data, key, value)
    o = bpy.data.objects.new(name, data)
    o.location = P(*at)
    o.rotation_euler = (P(*to) - P(*at)).to_track_quat('-Z', 'Y').to_euler()
    scene.collection.objects.link(o)


def card_back():
    """The back of the game's own cards, taken out of the card model."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(ASSETS, 'models', 'card_entity_3d.glb'))
    new = [o for o in bpy.data.objects if o not in before]
    image = None
    for o in new:
        for slot in getattr(o.data, 'materials', None) or []:
            if slot and 'back' in slot.name and slot.use_nodes:
                image = next((n.image for n in slot.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image), image)
    for o in new:
        bpy.data.objects.remove(o)
    n = kit.Nodes('card_back')
    if image is None:
        return n.surface((0.09, 0.02, 0.016), 0.5)
    img = n.t.nodes.new('ShaderNodeTexImage')
    img.image = image
    uv = n.t.nodes.new('ShaderNodeUVMap')
    uv.uv_map = 'whole'
    n.t.links.new(uv.outputs[0], img.inputs[0])
    return n.surface(img.outputs[0], 0.46, 0.0, None, 0.4)


def build_room(work):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    hall(scene)
    materials = site_materials()
    materials['card_back'] = card_back()
    k = kit.Kit(materials)
    k.texel = 1.0
    tabletop(k)
    things(k)
    clutter(k)
    mesh = bpy.data.meshes.new('props')
    bmesh.ops.triangulate(k.bm, faces=[f for f in k.bm.faces if len(f.verts) > 4])
    names = k.names
    layer = k.bm.faces.layers.int['part']
    tags = {name: p['tag'] for name, p in k.parts.items()}
    # What the game would light itself gets a light of its own here
    for f in k.bm.faces:
        if f[layer] == tags['dealer_lamp']:
            f.material_index = names.index('beacon')
        elif f[layer] == tags['dealer_deck_face']:
            f.material_index = names.index('card_back')
        elif f[layer] == tags['dealer_counter']:
            f.material_index = names.index('coal')
        elif f[layer] in (tags['lamp_lining'], tags['lamp_bulb']):
            f.material_index = names.index('lamp_glow' if f[layer] == tags['lamp_bulb'] else 'white')
    k.bm.to_mesh(mesh)
    k.bm.free()
    for m in materials.values():
        mesh.materials.append(m)
    scene.collection.objects.link(bpy.data.objects.new('props', mesh))
    print('TRIS', sum(len(p.vertices) - 2 for p in mesh.polygons), flush=True)

    # Opposite end of the room: desk sits flush against the poured-concrete wall; no opponent seated across
    warm = (1.0, 0.74, 0.44)
    lamp(scene, 'pendant', 'SPOT', (-0.1, 7.6, -0.6), (-0.1, 0, -0.5), warm, spot_size=math.radians(96), spot_blend=0.82, shadow_soft_size=0.35)
    lamp(scene, 'front', 'AREA', (-3.2, 6.6, 7.6), (0.0, 0.6, 0.4), (1.0, 0.82, 0.60), shape='RECTANGLE', size=2.6, size_y=1.2)
    lamp(scene, 'desk', 'SPOT', (5.30, 1.50, -2.35), (3.9, 0.0, -0.7), (1.0, 0.70, 0.38), spot_size=math.radians(118), spot_blend=0.5, shadow_soft_size=0.10)
    # Subtle soft graze from overhead so the concrete texture & flanking steel columns stay legible in shadow
    lamp(scene, 'wall_soft', 'AREA', (0.0, 6.4, 1.8), (0.0, 2.2, -4.04), (0.72, 0.82, 0.94), shape='RECTANGLE', size=14.0, size_y=2.0)
    for side in (-1, 1):
        lamp(scene, f'gel{side}', 'AREA', (side * 6.5, 6.0, 2.5), (side * 9.0, 2.0, -3.8), (1.0, 0.14, 0.11), shape='RECTANGLE', size=2.0, size_y=4.0)
    for name, ((x, y, z), _, _) in THINGS.items():
        lamp(scene, 'spot_' + name, 'SPOT', (x * 0.62 - 0.6, 7.4, 4.6), (x, 0.75, z + 0.3), (1.0, 0.80, 0.55), spot_size=math.radians(27), spot_blend=0.75, shadow_soft_size=0.16)

    cam = bpy.data.cameras.new('player')
    cam.sensor_fit = 'VERTICAL'
    cam.angle = math.radians(FOV)
    # Gentle depth of field: items on the desk stay tack-sharp while the concrete wall directly behind gets subtle softness
    cam.dof.use_dof = True
    cam.dof.focus_distance = 9.8
    cam.dof.aperture_fstop = 2.6
    o = bpy.data.objects.new('player', cam)
    o.location = P(*EYE)
    o.rotation_euler = (P(*AT) - P(*EYE)).to_track_quat('-Z', 'Y').to_euler()
    scene.collection.objects.link(o)
    scene.camera = o
    return scene


# Each light on its own. Lamps in watts, glowing things by their brightness.
ROOM_PASSES = {
    'small': {'room_pilot': 0.8, 'room_dial': 0.2, 'beacon': 3.2, 'lamp_glow': 4.5, 'flame': 10.0},
    'main': {
        'pendant': 2400.0, 'front': 640.0, 'desk': 120.0, 'lamp_glow': 12.0,
        'wall_soft': 280.0,
    },
    'red': {'gel-1': 110.0, 'gel1': 110.0},
    'manual': {'spot_manual': 2600.0},
    'dossiers': {'spot_dossiers': 2600.0},
    'dealer': {'spot_dealer': 2600.0},
}


def set_pass(on):
    for light in bpy.data.lights:
        light.energy = on.get(light.name, 0.0)
    for m in bpy.data.materials:
        node = m.node_tree and m.node_tree.nodes.get('GLOW')
        if node:
            node.inputs[1].default_value = on.get(m.name, 0.0)


def shoot(scene, passes, out):
    cpu = arg('--cpu')
    room.use_gpu(scene)
    if cpu:
        scene.cycles.device = 'CPU'
        scene.render.threads_mode, scene.render.threads = 'FIXED', int(cpu)
    scene.world = bpy.data.worlds.new('dark')
    scene.world.use_nodes = True
    scene.world.node_tree.nodes['Background'].inputs[1].default_value = 0.0
    scene.cycles.max_bounces, scene.cycles.diffuse_bounces, scene.cycles.glossy_bounces = 6, 4, 3
    scene.cycles.sample_clamp_indirect = 4.0
    scene.cycles.samples = int(arg('--samples', 256))
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.012
    scene.cycles.use_denoising = True
    scene.render.use_persistent_data = True
    scene.view_settings.view_transform = 'Raw'
    wide = int(arg('--width', 2880))
    scene.render.resolution_x, scene.render.resolution_y = wide, round(wide / SHAPE)
    if arg('--window'):
        # Left, right, bottom, top as shares of the picture: a closer look at one corner
        s = scene.render
        s.use_border, s.use_crop_to_border = True, True
        s.border_min_x, s.border_max_x, s.border_min_y, s.border_max_y = map(float, arg('--window').split(','))
    scene.render.image_settings.file_format = 'OPEN_EXR'
    scene.render.image_settings.color_depth = '16'
    wanted = arg('--passes')
    for name, on in passes.items():
        if wanted and name not in wanted.split(','):
            continue
        set_pass(on)
        scene.render.filepath = f'{out}_{name}.exr'
        bpy.ops.render.render(write_still=True)
        print('PASS', name, flush=True)


def where(scene):
    """Prints where things ended up in the picture, in shares of its width and height, for the page's stylesheet."""
    from bpy_extras.object_utils import world_to_camera_view

    def on(*p):
        v = world_to_camera_view(scene, scene.camera, P(*p))
        return round(v.x, 4), round(1 - v.y, 4)
    c, s = math.cos(PITCH), math.sin(PITCH)
    for name, (x, z, wide) in PLATES.items():
        lo, hi = 0.13, 0.13 + PLATE_HIGH
        print('PLATE', name, on(x - wide / 2, 0.030 + hi * c, z - hi * s), on(x + wide / 2, 0.030 + lo * c, z - lo * s), flush=True)


if __name__ == '__main__':
    out = arg('--out', '/tmp/site')
    os.makedirs(out, exist_ok=True)
    if '--banker' in room.ARGV:
        save_banker(os.path.join(out, 'banker.blend'))
    if arg('--shot') == 'room':
        scene = build_room(out)
        scene.render.resolution_x, scene.render.resolution_y = 2400, 1000
        bpy.context.view_layer.update()
        where(scene)
        shoot(scene, ROOM_PASSES, os.path.join(out, arg('--name', 'room')))
