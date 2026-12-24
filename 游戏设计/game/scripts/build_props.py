"""
Everything that stands on the table, as if it had been carried in from the back room: chipped sheet steel, scrap tin,
tallow, coal and rust.

    blender -b --factory-startup --python-exit-code 1 -P scripts/build_props.py -- --set statues --preview /tmp/p [--only vault,factory]
    blender -b --factory-startup --python-exit-code 1 -P scripts/build_props.py -- --set statues --bake public/assets/models
    blender -b --factory-startup --python-exit-code 1 -P scripts/build_props.py -- --shade public/assets/models/props_desk_shade.webp

`statues` are the three gauges on the left (props_statues.*), `dealer` is the machine that deals the cards (props_dealer.*),
`desk` is all the rest (props_desk.*). Parts are named after what the game does with them; sizes and pivots match what
VitalPedestals, CardDealer3D, CrisisFlipBar3D, BankersLamp and DeskEnvironment expect.
"""
import math
import os
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import prop_kit as kit  # noqa: E402
import props_console as switch  # noqa: E402
import props_dealer as feeder  # noqa: E402
import props_desk as desk  # noqa: E402
import props_shredder as shredder  # noqa: E402
from build_back_room import P, arg  # noqa: E402
from prop_kit import curve, rng  # noqa: E402

TAU = 2 * math.pi


def wave(a, *terms):
    """Sum of sines around a circle: (count, size, phase)."""
    return sum(s * math.sin(n * a + p) for n, s, p in terms)


def lerp(a, b, t):
    return a + (b - a) * t


def smooth(t):
    t = max(0.0, min(1.0, t))
    return t * t * (3 - 2 * t)


# ------------------------------------------------------------------------------------------------- statues
def meter_box(k):
    """The case each gauge stands on: a field instrument with a sloping face."""
    k.node('box_body')
    for z in (-0.50, 0.50):
        k.box(1.94, 0.052, 0.17, 0, 0.052, z, 'steel', 0.010)
        for x in (-0.84, 0.84):
            k.lathe([(0.0, 0.0), (0.075, 0.0), (0.082, 0.012), (0.070, 0.030), (0.0, 0.030)], x, 0, z, 'rubber', 10)
            k.bolt(x, 0.078, z, 0.024)
    k.extrude([(-0.60, 0.075), (0.615, 0.075), (0.622, 0.110), (0.6035, 0.185), (0.478, 0.655), (0.430, 0.704), (-0.565, 0.704), (-0.600, 0.668)],
              -0.850, 0.850, 'olive', 0.016)
    # Folded end plates standing a little proud, like the halves of a tin
    for s in (-1, 1):
        k.extrude([(-0.622, 0.070), (0.640, 0.070), (0.648, 0.112), (0.628, 0.190), (0.500, 0.668), (0.442, 0.722), (-0.575, 0.722), (-0.622, 0.676)],
                  s * 0.846, s * 0.876, 'olive', 0.008)
        for z, y in ((-0.56, 0.13), (-0.56, 0.62), (0.52, 0.13), (0.38, 0.64)):
            k.screw(s * 0.876, y, z, 0.021, 'x') if s > 0 else None
    k.box(1.62, 0.016, 0.88, 0, 0.710, -0.06, 'rubber', 0.006)
    for x in (-0.79, 0.79):
        for z in (-0.52, 0.41):
            k.bolt(x, 0.704, z, 0.020)
    # The face: everything below lies in the plane of the dial (u right, v up the slope, n out of it)
    lean = math.atan2(0.093, 0.348)
    with k.frame(0, 0.406, 0.5565, tilt=-lean):
        k.box(1.640, 0.440, 0.020, 0, -0.002, -0.014, 'black', 0.007)
        for x in (-0.795, 0.448, 0.795):
            for y in (-0.196, 0.192):
                k.screw(x, y, -0.004, 0.017)
        for y in (-0.196, 0.196):
            k.box(1.214, 0.030, 0.040, -0.155, y, 0.010, 'steel', 0.009)
        for x in (-0.748, 0.438):
            k.box(0.030, 0.372, 0.040, x, 0, 0.010, 'steel', 0.009)
        # Warning lamp in its cage
        with k.frame(0.622, 0.072, 0):
            k.cyl((0, 0, -0.006), (0, 0, 0.016), 0.104, 'steel', 20)
            k.torus(0, 0, 0.018, 0.094, 0.010, 'steel', 20, 6, 'z')
            for a in (0.4, 0.4 + math.pi / 2):
                k.sweep([(0.092 * math.cos(a) * math.cos(b), 0.092 * math.sin(a) * math.cos(b), 0.016 + 0.112 * math.sin(b))
                         for b in (math.pi * i / 10 for i in range(11))], 0.0062, 'steel', 5)
            k.torus(0, 0, 0.082, 0.074, 0.0056, 'steel', 18, 5, 'z')
        # A toggle between two guards, and a strip of label tape
        with k.frame(0.560, -0.122, 0):
            k.cyl((0, 0, -0.004), (0, 0, 0.018), 0.031, 'bright', 6)
            k.cyl((0, 0, 0.014), (0.004, 0.036, 0.074), 0.009, 'bright', 8, 0.013)
            for x in (-0.048, 0.048):
                k.box(0.010, 0.082, 0.058, x, 0, 0.022, 'red', 0.004)
        k.box(0.158, 0.040, 0.004, 0.698, -0.122, -0.002, 'dymo', 0.0)
        k.text('ALARM', 0.032, 0.698, -0.122, 0.0004, 'letters', 0.0014)
    # Right-hand side: louvres, a data plate, a bail handle and a loop of cable between two glands
    for i in range(6):
        y = 0.330 + i * 0.049
        k.box(0.006, 0.030, 0.400, 0.876, y, -0.220, 'black', 0.0)
        k.box(0.030, 0.007, 0.400, 0.888, y + 0.013, -0.220, 'olive', 0.0, lean=0.75)
    k.box(0.006, 0.120, 0.215, 0.879, 0.560, 0.180, 'brass', 0.0)
    k.text('No 1946', 0.040, 0.8825, 0.580, 0.180, 'black', 0.0012, turn=math.pi / 2)
    k.text('220 V  50 Hz', 0.026, 0.8825, 0.536, 0.180, 'black', 0.0012, turn=math.pi / 2)
    for z in (0.02, 0.34):
        k.box(0.040, 0.046, 0.052, 0.890, 0.330, z, 'steel', 0.008)
    k.sweep(curve([(0.906, 0.330, 0.02), (0.945, 0.300, 0.03), (0.952, 0.262, 0.08), (0.952, 0.256, 0.18), (0.952, 0.262, 0.28), (0.945, 0.300, 0.33),
                   (0.906, 0.330, 0.34)], 18), 0.013, 'steel', 7)
    for z in (-0.44, -0.10):
        k.cyl((0.874, 0.190, z), (0.918, 0.190, z), 0.032, 'black', 10)
    k.wire([(0.905, 0.190, -0.44), (0.975, 0.180, -0.44), (0.985, 0.110, -0.36), (0.970, 0.092, -0.27), (0.985, 0.112, -0.18), (0.975, 0.182, -0.10),
            (0.905, 0.190, -0.10)], 0.017, 'rubber', 7, 26)
    k.node('box_screen', live=True)
    c, s = math.cos(lean), math.sin(lean)
    k.screen([(x, 0.406 + v * c + 0.004 * s, 0.5565 - v * s + 0.004 * c) for x, v in ((-0.735, -0.184), (0.425, -0.184), (0.425, 0.184), (-0.735, 0.184))])
    k.node('box_bulb', live=True)
    with k.frame(0.622, 0.406 + 0.072 * c, 0.5565 - 0.072 * s, tilt=math.pi / 2 - lean):
        k.lathe([(0.066, 0.004), (0.066, 0.034), (0.060, 0.060), (0.044, 0.081), (0.022, 0.092), (0.0004, 0.095)], 0, 0, 0, 'live_red', 16)


def card_cabinet(k):
    """Under the candle: four steel drawers of index cards."""
    k.node('riser_ct')
    k.box(1.34, 0.05, 1.00, 0, 0.025, 0, 'black', 0.0)
    k.box(1.44, 0.545, 1.08, 0, 0.3175, 0, 'grey', 0.018)
    k.box(1.52, 0.034, 1.15, 0, 0.603, 0, 'grey', 0.010)
    for x in (-0.352, 0.352):
        for y in (0.182, 0.446):
            with k.frame(x + rng.uniform(-0.006, 0.006), y, 0.548 + (0.026 if x > 0 and y < 0.3 else 0.0)):
                k.box(0.660, 0.236, 0.034, 0, 0, 0, 'grey', 0.010)
                k.box(0.250, 0.096, 0.010, 0, 0.042, 0.020, 'steel', 0.004)
                k.box(0.214, 0.066, 0.004, 0.004, 0.042, 0.0265, 'typed', 0.0)
                k.cyl((-0.066, -0.052, 0.014), (-0.066, -0.052, 0.050), 0.010, 'steel', 6)
                k.cyl((0.066, -0.052, 0.014), (0.066, -0.052, 0.050), 0.010, 'steel', 6)
                k.box(0.166, 0.020, 0.012, 0, -0.052, 0.052, 'steel', 0.005)
    # Seen from the table: a dented side with a torn sticker and rivets
    for z in (-0.47, 0.47):
        for y in (0.10, 0.32, 0.54):
            k.screw(0.720, y, z, 0.017, 'x')
    k.box(0.004, 0.150, 0.230, 0.7215, 0.392, 0.150, 'paper', 0.0, tilt=0.06)
    k.box(0.004, 0.030, 0.360, 0.7215, 0.170, -0.120, 'dymo', 0.0)


def crate(k):
    """Under the strongbox: a low shipping crate in steel straps."""
    k.node('riser_fs')
    for z in (-0.44, 0.0, 0.44):
        k.box(1.36, 0.050, 0.110, 0, 0.026, z, 'wood', 0.006)
    for i, y in enumerate((0.104, 0.216)):
        k.box(1.46, 0.100, 0.034, rng.uniform(-0.01, 0.01), y, 0.545, 'wood', 0.007)
        k.box(0.034, 0.100, 1.060, 0.722, y, 0, 'wood', 0.007)
        k.box(0.034, 0.100, 1.060, -0.722, y, 0, 'wood', 0.007)
        k.box(1.46, 0.100, 0.034, 0, y, -0.545, 'wood', 0.007)
    k.box(1.40, 0.20, 1.05, 0, 0.160, 0, 'coal', 0.0)
    for i in range(5):
        k.box(1.480 + rng.uniform(-0.03, 0.03), 0.034, 0.214, rng.uniform(-0.01, 0.01), 0.300, -0.452 + i * 0.226, 'wood', 0.007)
    for x in (-0.60, 0.60):
        k.box(0.110, 0.200, 0.024, x, 0.158, 0.572, 'wood', 0.006)
        k.box(0.052, 0.006, 1.150, x * 0.62, 0.3195, 0, 'steel', 0.0)
        k.box(0.052, 0.250, 0.006, x * 0.62, 0.196, 0.5665, 'steel', 0.0)
        for y in (0.09, 0.23):
            k.screw(x, y, 0.584, 0.012)
    for z in (-0.44, 0.44):
        k.box(0.024, 0.200, 0.110, 0.748, 0.158, z, 'wood', 0.006)
    k.text('RESERVA 46', 0.120, 0.0, 0.158, 0.5625, 'black', 0.0010)
    k.wire([(0.742, 0.20, -0.17), (0.800, 0.185, -0.15), (0.815, 0.120, -0.06), (0.815, 0.112, 0.05), (0.800, 0.180, 0.15), (0.742, 0.20, 0.17)], 0.018, 'string', 7, 20)


# Runs of wax down the candle: angle, half width, how far they stand out, where they end (0 at the bottom)
RUNS = [(0.12, 0.17, 0.030, 0.42), (0.52, 0.13, 0.022, 0.74), (0.86, 0.20, 0.038, 0.08), (1.30, 0.12, 0.020, 0.60), (1.62, 0.16, 0.034, 0.27),
        (2.02, 0.12, 0.022, 0.80), (2.40, 0.19, 0.034, 0.00), (2.90, 0.14, 0.024, 0.52), (3.35, 0.18, 0.034, 0.16), (3.90, 0.13, 0.022, 0.66),
        (4.40, 0.18, 0.036, 0.04), (4.92, 0.13, 0.024, 0.48), (5.35, 0.17, 0.032, 0.22), (5.86, 0.12, 0.020, 0.70)]


def run_at(a, t):
    """How far the runs stand out here. They thicken downwards and end in a drop."""
    total = 0.0
    for at, width, size, end in RUNS:
        d = (a - at - 0.05 * math.sin(6 * t + at) + math.pi) % TAU - math.pi
        over = t - end
        drop = math.exp(-((over - 0.030) / 0.034) ** 2)
        w = width * (0.72 + 0.28 * (1 - t) + 0.34 * drop)
        body = size * (0.62 + 0.38 * (1 - t)) * smooth(over / 0.055 + 0.40) * (1 + 0.60 * drop)
        total = max(total, body * math.exp(-((d / w) ** 2) ** 1.25))
    return total


def tallow_candle(k):
    """CT. The shaft shrinks with trust; the molten crown rides on top of it."""
    k.node('candle_holder')
    # A pipe flange in a tin lid, drowned in old wax
    k.lathe([(0.0, 0.0), (0.545, 0.0), (0.560, 0.012), (0.566, 0.052), (0.556, 0.060), (0.543, 0.052), (0.530, 0.024), (0.0, 0.020)], 0, 0, 0, 'tin', 34)
    k.lathe([(0.375, 0.018), (0.392, 0.030), (0.392, 0.078), (0.378, 0.090), (0.205, 0.094), (0.198, 0.108), (0.198, 0.160), (0.0, 0.160)],
            0, 0, 0, 'iron', 26)
    for i in range(6):
        a = TAU * (i + 0.3) / 6
        k.bolt(0.325 * math.cos(a), 0.090, 0.325 * math.sin(a), 0.030, h=0.030)

    def under(r):
        return lerp(0.091, 0.021, smooth((r - 0.384) / 0.022))

    def pool(t, a):
        # A mound that hugs the shaft and spills over the flange here and there
        inner = 0.203 + wave(a, (2, 0.005, 0.3), (5, 0.002, 1.0)) + run_at(a, 0.0)
        rim = 0.362 + wave(a, (3, 0.058, 0.4), (5, 0.036, 2.0), (8, 0.014, 1.0))
        r = inner + (rim - inner) * (1 - t) ** 2.1
        return r * math.cos(a), max(0.094 + 0.262 * t ** 1.5, under(r) + 0.020 * min(1.0, t * 7)) if t else under(r), r * math.sin(a)
    k.wrap(20, 72, pool, 'wax')
    for x, z, r in ((0.43, 0.14, 0.045), (-0.30, 0.38, 0.034), (0.15, 0.46, 0.040), (0.47, -0.05, 0.024), (-0.46, 0.05, 0.036)):
        k.lathe([(r, 0.018), (r * 0.94, 0.030), (r * 0.6, 0.038), (0.0004, 0.040)], x, 0, z, 'wax', 10)
    # Steel rule in a clamp: trust, measured in what is left to burn
    k.box(0.112, 1.460, 0.008, 0.470, 0.745, -0.060, 'bright', 0.002)
    for i in range(21):
        long = i % 5 == 0
        k.box(0.046 if long else 0.026, 0.0042 if long else 0.003, 0.0015, 0.5235 - (0.023 if long else 0.013), 0.340 + 0.056 * i, -0.0553, 'black', 0.0)
        if long:
            k.text(str(i * 5), 0.030 if i == 20 else 0.036, 0.4470, 0.340 + 0.056 * i - (0.010 if i == 20 else 0), -0.0553, 'black', 0.0007)
    k.box(0.120, 0.070, 0.046, 0.470, 0.092, -0.060, 'iron', 0.008)
    k.cyl((0.470, 0.092, -0.040), (0.470, 0.092, 0.040), 0.012, 'steel', 8)
    k.box(0.074, 0.012, 0.010, 0.470, 0.092, 0.042, 'steel', 0.003, lean=0.5)
    # Two dead matches
    for x, z, t in ((-0.22, 0.44, 0.5), (0.30, 0.40, -0.9)):
        with k.frame(x, 0.034, z, turn=t):
            k.box(0.150, 0.009, 0.009, 0, 0, 0, 'wood', 0.0)
            k.box(0.026, 0.013, 0.013, 0.080, 0, 0, 'coal', 0.0)

    k.node('candle_body', (0.0, 0.34, 0.0))

    def shaft(t, a):
        r = lerp(0.200, 0.184, t) + wave(a + t * 0.8, (2, 0.005, 0.3), (5, 0.002, 1.0)) + run_at(a, t)
        return r * math.cos(a), 0.34 + 1.12 * t, r * math.sin(a)
    k.wrap(26, 72, shaft, 'wax')

    # Origin on the shaft's upper edge
    k.node('candle_top', (0.0, 1.46, 0.0))

    def crown(t, a):
        # The hem slips in under the runs, whatever is left of the shaft
        side = 0.184 + wave(a + 0.8, (2, 0.005, 0.3), (5, 0.002, 1.0)) + run_at(a, 0.97)
        hang = 0.055 + 0.030 * math.sin(3 * a + 0.6) + 0.018 * math.sin(7 * a)
        if t < 0.55:
            u = t / 0.55
            r = side - 0.006 + 0.022 * math.sin(math.pi * u * 0.72) + 0.006 * u
            return r * math.cos(a), 1.46 - hang * (1 - u) + 0.026 * u, r * math.sin(a)
        u = (t - 0.55) / 0.45
        rim = side + 0.014
        lip = 1.486 - 0.030 * smooth((math.cos(a - 0.5) - 0.55) / 0.4) + 0.006 * math.sin(4 * a)
        r = rim * (1 - u) + 0.02 * u
        # A rounded lip, then the hollow with its melted pool
        y = lip + 0.010 * math.sin(math.pi * min(1.0, u * 4)) - 0.046 * smooth((u - 0.10) / 0.34)
        return r * math.cos(a), y, r * math.sin(a)
    k.wrap(18, 72, crown, 'wax', top=True)
    k.wire([(0, 1.440, 0), (0.002, 1.480, 0.001), (0.012, 1.512, 0.004), (0.024, 1.530, 0.006)], 0.0115, 'coal', 6, 7)

    # The next price of a card, as a mark on the rule
    k.node('cut_preview_ring', (0.0, 1.46, 0.0))
    k.torus(0, 1.46, 0, 0.268, 0.0105, 'red', 34, 6)
    k.box(0.170, 0.020, 0.012, 0.350, 1.46, -0.046, 'red', 0.003, turn=0.17)


def strongbox(k):
    """FS. A cash cage with a lid and a padlock; the game fills it with bars."""
    k.node('vault_cage')
    k.box(1.380, 0.030, 0.990, 0, 0.018, 0, 'steel', 0.006)
    k.box(1.250, 0.058, 0.860, 0, 0.060, 0, 'olive', 0.010)
    k.box(1.130, 0.024, 0.740, 0, 0.097, 0, 'wood', 0.004)
    X, Z, TOP = 0.645, 0.445, 0.985
    for sx in (-1, 1):
        for sz in (-1, 1):
            k.box(0.074, TOP - 0.03, 0.012, sx * (X - 0.031), (TOP + 0.03) / 2, sz * Z, 'olive', 0.003)
            k.box(0.012, TOP - 0.03, 0.074, sx * X, (TOP + 0.03) / 2, sz * (Z - 0.031), 'olive', 0.003)
            for y in (0.11, 0.91):
                k.bolt(sx * (X - 0.034), y, sz * (Z + 0.006), 0.014, 'z' if sz > 0 else '-z', washer=False)
                k.bolt(sx * (X + 0.006), y, sz * (Z - 0.034), 0.014, 'x' if sx > 0 else '-x', washer=False)
    for y in (0.105, TOP - 0.026):
        for sz in (-1, 1):
            k.box(2 * X, 0.052, 0.012, 0, y, sz * (Z + 0.002), 'olive', 0.003)
        for sx in (-1, 1):
            k.box(0.012, 0.052, 2 * Z, sx * (X + 0.002), y, 0, 'olive', 0.003)
    # Welded mesh: front, right, left. The back is a plate.
    r = 0.0058
    with k.scaled_texel(0.45):
        for i in range(1, 11):
            x = -X + 2 * X * i / 11
            k.cyl((x, 0.13, Z - 0.010), (x, 0.935, Z - 0.010), r, 'steel', 4, caps=False)
        for i in range(1, 8):
            y = 0.13 + 0.805 * i / 8
            k.cyl((-X, y, Z - 0.019), (X, y, Z - 0.019), r, 'steel', 4, caps=False)
            for sx in (-1, 1):
                k.cyl((sx * (X - 0.019), y, -Z), (sx * (X - 0.019), y, Z), r, 'steel', 4, caps=False)
        for i in range(1, 8):
            z = -Z + 2 * Z * i / 8
            for sx in (-1, 1):
                k.cyl((sx * (X - 0.010), 0.13, z), (sx * (X - 0.010), 0.935, z), r, 'steel', 4, caps=False)
    k.box(2 * X - 0.02, 0.860, 0.010, 0, 0.530, -Z + 0.010, 'rust', 0.0)
    # The lid does not quite shut any more
    with k.frame(0, TOP + 0.012, -Z, tilt=-0.055):
        for z in (0.030, 2 * Z - 0.020):
            k.box(2 * X + 0.030, 0.016, 0.072, 0, 0, z, 'olive', 0.004)
        for sx in (-1, 1):
            k.box(0.072, 0.016, 2 * Z + 0.02, sx * (X - 0.022), 0.002, Z, 'olive', 0.004)
        with k.scaled_texel(0.45):
            for i in range(1, 11):
                x = -X + 2 * X * i / 11
                k.cyl((x, -0.004, 0.03), (x, -0.004, 2 * Z - 0.02), r, 'steel', 4, caps=False)
            for i in range(1, 8):
                z = 2 * Z * i / 8
                k.cyl((-X, 0.005, z), (X, 0.005, z), r, 'steel', 4, caps=False)
        for x in (-0.40, 0.40):
            k.cyl((x - 0.07, 0.004, -0.010), (x + 0.07, 0.004, -0.010), 0.016, 'steel', 8)
        # Hasp
        k.box(0.090, 0.010, 0.120, 0.02, 0.012, 2 * Z - 0.03, 'steel', 0.003)
        k.box(0.090, 0.150, 0.010, 0.02, -0.062, 2 * Z + 0.034, 'steel', 0.003)
    k.torus(0.02, 0.900, Z + 0.030, 0.026, 0.008, 'steel', 12, 5, 'x')
    with k.frame(0.02, 0.892, Z + 0.052, lean=0.16, turn=0.25):
        k.sweep(curve([(-0.050, -0.070, 0), (-0.050, -0.010, 0), (-0.034, 0.026, 0), (0, 0.038, 0), (0.034, 0.026, 0), (0.050, -0.010, 0), (0.050, -0.070, 0)], 14),
                0.0125, 'bright', 7)
        k.box(0.168, 0.142, 0.058, 0, -0.136, 0, 'brass', 0.014)
        k.box(0.120, 0.010, 0.062, 0, -0.112, 0, 'steel', 0.0)
        k.cyl((0, -0.150, 0.028), (0, -0.150, 0.033), 0.019, 'coal', 10)
        k.box(0.008, 0.030, 0.006, 0, -0.166, 0.030, 'coal', 0.0)
    for sx in (-1, 1):
        for z in (-0.13, 0.13):
            k.box(0.026, 0.050, 0.044, sx * (X + 0.018), 0.560, z, 'steel', 0.005)
        k.sweep(curve([(sx * (X + 0.026), 0.560, -0.13), (sx * (X + 0.062), 0.528, -0.12), (sx * (X + 0.068), 0.462, -0.06), (sx * (X + 0.068), 0.456, 0.06),
                       (sx * (X + 0.062), 0.528, 0.12), (sx * (X + 0.026), 0.560, 0.13)], 16), 0.0125, 'steel', 6)
    with k.frame(X + 0.0105, 0.300, -0.02, turn=math.pi / 2, lean=-0.07):
        k.box(0.300, 0.150, 0.004, 0, 0, 0, 'cream', 0.0)
        k.text('46', 0.115, 0, 0, 0.0025, 'black', 0.0008)


HUB = (0.402, 0.724, 0.175)

# Twelve windows, in the order the game lights them by name: x, bottom, width, height, face
WINDOWS = [(x, y, 0.108, 0.158, 0.325) for y in (0.622, 0.397) for x in (-0.375, -0.200, -0.025)] + \
          [(x, 0.150, 0.108, 0.162, 0.325) for x in (-0.375, -0.025)] + [(x, 0.170, 0.112, 0.205, 0.285) for x in (0.155, 0.305, 0.455, 0.605)]


def works(k):
    """RO. A foundry in scrap tin and soot, with its engine out on the roof."""
    k.node('factory_body')
    k.texel = 1.35
    k.slab([(-0.76, -0.50), (0.76, -0.50), (0.76, 0.44), (0.70, 0.50), (-0.76, 0.50)], 0.0, 0.062, 'concrete', 0.008)
    k.box(1.40, 0.030, 0.92, 0, 0.070, -0.01, 'concrete', 0.006)
    # A siding with a tipper on it
    for z in (0.375, 0.440):
        k.box(1.36, 0.010, 0.010, 0.04, 0.0915, z, 'rust', 0.0)
    for i in range(15):
        k.box(0.030, 0.006, 0.105, -0.60 + i * 0.092, 0.087, 0.408, 'wood', 0.0)

    def wall(x0, x1, y0, y1, z, openings, t=0.030):
        """A front wall around its windows, so that they sit back in real reveals."""
        xs = sorted({x0, x1, *(o[0] - o[2] / 2 for o in openings), *(o[0] + o[2] / 2 for o in openings)})
        ys = sorted({y0, y1, *(o[1] for o in openings), *(o[1] + o[3] for o in openings)})
        for a, b in zip(xs, xs[1:]):
            for c, d in zip(ys, ys[1:]):
                m, n = (a + b) / 2, (c + d) / 2
                if any(abs(m - o[0]) < o[2] / 2 and 0 < n - o[1] < o[3] for o in openings):
                    continue
                k.quad([(a, c, z), (b, c, z), (b, d, z), (a, d, z)], 'brick')
        for o in openings:
            l, r, bt, tp = o[0] - o[2] / 2, o[0] + o[2] / 2, o[1], o[1] + o[3]
            k.quad([(l, bt, z), (l, bt, z - t), (r, bt, z - t), (r, bt, z)][::-1], 'concrete')
            k.quad([(l, tp, z), (l, tp, z - t), (r, tp, z - t), (r, tp, z)], 'brick')
            k.quad([(l, bt, z), (l, tp, z), (l, tp, z - t), (l, bt, z - t)], 'brick')
            k.quad([(r, bt, z), (r, bt, z - t), (r, tp, z - t), (r, tp, z)], 'brick')
            k.box(o[2] + 0.030, 0.014, 0.026, o[0], bt - 0.007, z + 0.006, 'concrete', 0.0)
            # Steel glazing bars
            for x in (l + o[2] / 3, l + 2 * o[2] / 3):
                k.box(0.0055, o[3], 0.007, x, (bt + tp) / 2, z - t + 0.010, 'iron', 0.0)
            for i in range(1, 4):
                k.box(o[2], 0.0055, 0.007, o[0], bt + o[3] * i / 4, z - t + 0.010, 'iron', 0.0)

    hall = [(-0.500, 0.100), (0.085, 0.865), (-0.300, 0.340)]
    (x0, x1), (y0, y1), (zb, zf) = hall
    door = (-0.200, 0.085, 0.140, 0.236, 0.340)
    wall(x0, x1, y0, y1, zf, [(*w[:4],) for w in WINDOWS[:8]] + [door])
    k.quad([(x1, y0, zf), (x1, y0, zb), (x1, y1, zb), (x1, y1, zf)], 'brick')
    k.quad([(x0, y0, zb), (x0, y0, zf), (x0, y1, zf), (x0, y1, zb)], 'brick')
    k.quad([(x1, y0, zb), (x0, y0, zb), (x0, y1, zb), (x1, y1, zb)], 'brick')
    k.quad([(x0, y1, zf), (x1, y1, zf), (x1, y1, zb), (x0, y1, zb)], 'iron')
    # Roller shutter stuck half way, black behind it
    k.box(0.140, 0.236, 0.006, -0.200, 0.203, 0.305, 'coal', 0.0)
    for i in range(6):
        k.box(0.136, 0.018, 0.010, -0.200, 0.312 - i * 0.0195, 0.316, 'rust', 0.004)
    k.box(0.180, 0.006, 0.070, -0.200, 0.336, 0.370, 'tin', 0.0, tilt=0.30)
    # Piers and a string course break the front up
    for x in (-0.500, -0.2875, -0.1125, 0.088):
        k.box(0.030, y1 - y0 + 0.02, 0.022, x, (y0 + y1) / 2 + 0.01, zf + 0.008, 'brick', 0.003)
    for y in (0.352, 0.590, 0.838):
        k.box(0.640, 0.018, 0.026, -0.200, y, zf + 0.008, 'concrete', 0.003)
    # Saw-tooth roof: glass to the front, patched iron behind
    for i, (za, zc) in enumerate(((0.335, 0.030), (0.020, -0.290))):
        top = y1 + 0.190
        for x in (x0, x1):
            k.box(0.012, 0.012, 0.30, x, y1 + 0.004, (za + zc) / 2, 'iron', 0.0)
        for side, x in ((-1, x0 + 0.004), (1, x1 - 0.004)):
            tri = [(x, y1, za), (x, y1, zc), (x, top, za - 0.045)]
            k.quad([*(tri if side > 0 else tri[::-1])], 'tin')

        def ribs(u, v, za=za, zc=zc, top=top):
            return lerp(x0 - 0.016, x1 + 0.016, u), lerp(y1 + 0.004, top + 0.006, v) + 0.0045 * math.sin(u * TAU * 17), lerp(zc, za - 0.040, v)
        k.sheet(68, 2, lambda u, v, f=ribs: f(1 - u, v), 'tin')
        k.box(x1 - x0 + 0.03, 0.014, 0.018, (x0 + x1) / 2, top + 0.006, za - 0.036, 'rust', 0.0)
        for j in range(7):
            x = lerp(x0, x1, j / 6)
            k.cyl((x, y1, za + 0.004), (x, top, za - 0.040), 0.0048, 'iron', 4, caps=False)
        k.box(x1 - x0, 0.006, 0.008, (x0 + x1) / 2, y1 + 0.095, za - 0.017, 'iron', 0.0)
    k.box(0.135, 0.004, 0.120, -0.115, y1 + 0.112, 0.170, 'rust', 0.0, tilt=0.63)
    # Annexe in corrugated iron, flat roof for the engine
    ax0, ax1, atop, az = 0.100, 0.690, 0.446, 0.300
    k.box(ax1 - ax0, 0.022, 0.560, (ax0 + ax1) / 2, atop - 0.004, 0.010, 'iron', 0.003)
    k.box(ax1 - ax0 + 0.024, 0.030, 0.014, (ax0 + ax1) / 2, atop + 0.006, az, 'rust', 0.002)
    k.box(0.014, 0.030, 0.590, ax1 + 0.006, atop + 0.006, 0.005, 'rust', 0.002)
    wall(ax0, ax1, 0.085, atop, az, [(*w[:4],) for w in WINDOWS[8:]], 0.026)
    k.sheet(44, 1, lambda u, v: (ax1 + 0.005 * math.sin(u * TAU * 11), lerp(0.085, atop, v), lerp(az, -0.270, u)), 'tin')
    k.sheet(2, 1, lambda u, v: (lerp(ax1, ax0, u), lerp(0.085, atop, v), -0.270), 'tin')
    k.box(0.006, 0.150, 0.170, ax1 + 0.006, 0.300, 0.050, 'rust', 0.0, tilt=0.05)
    # Two steel stacks held by wires; steam leaves them at y 1.673
    for sx, x in enumerate((-0.370, -0.170)):
        z = -0.240
        k.lathe([(0.074, y1 - 0.02), (0.074, y1 + 0.030), (0.060, y1 + 0.046), (0.056, 1.560), (0.056, 1.606), (0.066, 1.616), (0.068, 1.668), (0.052, 1.668), (0.046, 1.560)],
                x, 0, z, 'rust', 16)
        for y in (1.000, 1.180, 1.360, 1.520):
            k.torus(x, y, z, 0.0585, 0.0055, 'iron', 16, 4)
        for dx, dz in ((-0.13 if sx == 0 else -0.05, 0.36), (0.05 if sx == 0 else 0.25, 0.36)):
            k.cyl((x, 1.440, z), (x + dx, y1 + 0.10, z + dz), 0.0022, 'iron', 3, caps=False)
    for i in range(20):
        k.box(0.034, 0.0042, 0.0042, -0.170, 0.930 + i * 0.033, -0.172, 'iron', 0.0)
    for dx in (-0.017, 0.017):
        k.cyl((-0.170 + dx, 0.900, -0.172), (-0.170 + dx, 1.575, -0.172), 0.0030, 'iron', 4, caps=False)
    k.wire([(-0.370, 1.130, -0.190), (-0.370, 1.130, -0.120), (-0.300, 1.130, -0.100), (-0.240, 1.130, -0.120), (-0.225, 1.130, -0.200)], 0.020, 'tin', 7, 14)
    # Water tank on legs behind the engine
    tx, tz = 0.580, -0.150
    for dx in (-0.075, 0.075):
        for dz in (-0.075, 0.075):
            k.cyl((tx + dx * 1.15, atop, tz + dz * 1.15), (tx + dx, 0.700, tz + dz), 0.0085, 'rust', 5, caps=False)
    for y in (0.530, 0.640):
        for a, b in (((-1, 1), (1, 1)), ((1, -1), (1, 1))):
            k.cyl((tx + a[0] * 0.082, y, tz + a[1] * 0.082), (tx + b[0] * 0.082, y + 0.05, tz + b[1] * 0.082), 0.0050, 'rust', 4, caps=False)
    k.lathe([(0.0, 0.696), (0.122, 0.696), (0.126, 0.704), (0.126, 0.930), (0.132, 0.934), (0.132, 0.944), (0.060, 0.988), (0.0004, 0.996)], tx, 0, tz, 'tin', 18)
    for y in (0.770, 0.862):
        k.torus(tx, y, tz, 0.1275, 0.0050, 'rust', 18, 4)
    k.wire([(tx, 0.70, tz), (tx, 0.560, tz), (tx - 0.03, 0.480, tz), (tx - 0.20, 0.470, tz)], 0.0115, 'rust', 6, 12)
    # Pipes down the corner and along the annexe
    k.wire([(0.130, 0.780, 0.290), (0.150, 0.770, 0.300), (0.156, 0.700, 0.302), (0.156, 0.500, 0.302), (0.170, 0.468, 0.302), (0.250, 0.466, 0.302)], 0.0130, 'rust', 6, 18)
    k.cyl((0.100, 0.780, 0.290), (0.132, 0.780, 0.290), 0.017, 'iron', 8)
    k.cyl((-0.516, 0.085, 0.330), (-0.516, 0.850, 0.330), 0.0105, 'rust', 6)
    # The engine's bearings, shaft and belt
    hx, hy, hz = HUB
    k.box(0.470, 0.022, 0.440, hx, 0.464, 0.010, 'iron', 0.004)
    for z in (0.098, -0.120):
        for s in (-1, 1):
            k.box(0.034, 0.262, 0.046, hx + s * 0.056, 0.592, z, 'rust', 0.004, lean=-s * 0.40)
        k.box(0.090, 0.018, 0.050, hx, 0.560, z, 'iron', 0.003)
        k.cyl((hx, hy, z - 0.030), (hx, hy, z + 0.030), 0.038, 'iron', 14)
        k.bolt(hx, hy + 0.036, z, 0.009, washer=False)
    k.cyl((hx, hy, -0.165), (hx, hy, 0.150), 0.014, 'bright', 10)
    k.cyl((hx, hy, -0.035), (hx, hy, 0.030), 0.074, 'iron', 20)
    for s in (-1, 1):
        k.box(0.006, 0.262, 0.044, hx + s * 0.075, 0.594, -0.002, 'rubber', 0.0)
    k.cyl((hx - 0.200, 0.475, 0.130), (hx - 0.200, 0.620, 0.130), 0.0055, 'rust', 5)
    k.cyl((hx + 0.200, 0.475, 0.200), (hx + 0.200, 0.620, 0.200), 0.0055, 'rust', 5)
    # Coal, drums and crates in the yard
    k.wrap(5, 18, lambda t, a: ((0.560 + (0.150 + 0.018 * math.sin(3 * a)) * (1 - t) * math.cos(a)), 0.084 + 0.078 * smooth(t) + 0.006 * math.sin(5 * a + 9 * t),
                                (0.375 + (0.094 + 0.012 * math.sin(4 * a)) * (1 - t) * math.sin(a))), 'coal', top=True)
    for x, z, m in ((0.300, 0.356, 'red'), (0.370, 0.350, 'olive'), (0.336, 0.404, 'rust')):
        k.lathe([(0.0, 0.085), (0.031, 0.085), (0.031, 0.122), (0.0335, 0.125), (0.031, 0.128), (0.031, 0.168), (0.028, 0.170), (0.0, 0.166)], x, 0, z, m, 12)
    for x, y, z, w, t in ((-0.610, 0.118, 0.10, 0.070, 0.2), (-0.615, 0.112, 0.00, 0.058, -0.3), (-0.606, 0.182, 0.085, 0.058, 0.5)):
        k.box(w, w, w, x, y, z, 'wood', 0.004, turn=t)
    # Tipper
    with k.frame(-0.380, 0.097, 0.408):
        k.extrude([(-0.030, 0.030), (0.030, 0.030), (0.052, 0.080), (-0.052, 0.080)], -0.060, 0.060, 'rust', 0.003)
        k.box(0.108, 0.004, 0.092, 0, 0.080, 0, 'coal', 0.0)
        for x in (-0.036, 0.036):
            for z in (-0.030, 0.030):
                k.cyl((x, 0.013, z - 0.006), (x, 0.013, z + 0.006), 0.016, 'iron', 10)
    # Bare bulb over the shutter
    k.wire([(-0.200, 0.372, 0.340), (-0.200, 0.392, 0.360), (-0.200, 0.384, 0.392)], 0.0042, 'iron', 5, 8)
    k.lathe([(0.026, -0.010), (0.010, 0.008), (0.004, 0.012), (0.0004, 0.012)], -0.200, 0.378, 0.394, 'green', 10)
    k.texel = 1.0

    # Turned by the game, faster with output
    k.node('flywheel', HUB)
    with k.frame(*HUB, tilt=math.pi / 2):
        k.lathe([(0.160, -0.021), (0.194, -0.025), (0.203, -0.018), (0.203, 0.018), (0.194, 0.025), (0.160, 0.021), (0.160, -0.021)], 0, 0, 0, 'steel', 44)
        k.lathe([(0.0, -0.036), (0.040, -0.036), (0.046, -0.028), (0.046, 0.028), (0.040, 0.036), (0.022, 0.042), (0.0, 0.042)], 0, 0, 0, 'iron', 16)
        for i in range(6):
            a = TAU * i / 6
            k.sweep([(r * math.cos(a + b), 0.0, r * math.sin(a + b)) for r, b in ((0.036, 0.0), (0.075, 0.16), (0.115, 0.05), (0.166, -0.10))], 0.0105, 'iron', 6)
        k.cyl((0.112, 0.0, 0.030), (0.112, 0.052, 0.030), 0.014, 'bright', 10)
    for i, (x, y, w, h, z) in enumerate(WINDOWS):
        k.node(f'window_group_{i + 1:02d}', live=True)
        back = z - (0.013 if i < 8 else 0.009)
        k.screen([(x - w / 2, y, back), (x + w / 2, y, back), (x + w / 2, y + h, back), (x - w / 2, y + h, back)], 'live_warm' if i % 3 else 'live_dark')
    k.node('factory_skylight_glass', live=True)
    for za in (0.335, 0.020):
        k.screen([(x0, y1, za), (x1, y1, za), (x1, y1 + 0.190, za - 0.044), (x0, y1 + 0.190, za - 0.044)], 'live_dark')


# Where each prop is looked at from, for the preview: eye, target, field of view
STATUES = {'box': meter_box, 'riser_ct': card_cabinet, 'riser_fs': crate, 'candle': tallow_candle, 'vault': strongbox, 'factory': works}
VIEWS = {
    'box': {'a': ((2.3, 1.9, 3.1), (0.05, 0.36, 0.0), 30), 'b': ((3.0, 1.3, 0.6), (0.3, 0.36, 0.0), 32)},
    'riser_ct': {'a': ((2.0, 1.6, 2.9), (0.0, 0.30, 0.0), 30)},
    'riser_fs': {'a': ((2.0, 1.6, 2.9), (0.0, 0.16, 0.0), 28)},
    'candle': {'a': ((1.6, 1.9, 2.8), (0.03, 0.78, 0.0), 34), 'b': ((0.9, 2.3, 1.7), (0.03, 1.1, 0.0), 32)},
    'vault': {'a': ((1.9, 1.9, 2.8), (0.0, 0.50, 0.0), 30)},
    'factory': {'a': ((1.7, 1.6, 2.7), (0.0, 0.72, 0.0), 36), 'b': ((0.9, 0.9, 1.6), (0.1, 0.42, 0.1), 38)},
}
# Seen from the front right and from above; barely ever from behind or from the left
SIGHTS = {'': [(0.55, 0.55, 0.75), (0.85, 0.45, 0.25), (0.45, 0.95, 0.10), (0.10, 0.30, 0.95)]}


# ------------------------------------------------------------------------------------------- shade on the table
SHADE_AT, SHADE_SIZE, SHADE_PIXELS = (-0.1, 0.0185, 0.225), (14.46, 8.13375), (1536, 864)


def shade(path):
    """
    How much light the table is missing, for the game to lay over it as one picture (TABLE_SHADE in DeskEnvironment.tsx).
    The clutter casts no live shadow, so its share of the overhead lamp goes in here. What does cast one only adds the
    dimness around its foot. Red holds everything that is always there; the RO gauge (green) and the FS gauge (blue) are
    kept apart, because the first lessons leave them out.
    """
    scene = kit.new_scene()
    materials = kit.make_materials()

    def stand(*things):
        k = kit.Kit(materials)
        k.texel = 1.0
        for make, frame in things:
            with k.frame(**frame):
                make(k)
        mesh = bpy.data.meshes.new('things')
        k.bm.to_mesh(mesh)
        k.bm.free()
        dark = bpy.data.materials.new('dark')
        dark.use_nodes = True
        dark.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0, 0, 0, 1)
        dark.node_tree.nodes['Principled BSDF'].inputs['Specular IOR Level'].default_value = 0
        mesh.materials.append(dark)
        for face in mesh.polygons:
            face.material_index = 0
        obj = bpy.data.objects.new('things', mesh)
        obj.visible_camera = False
        scene.collection.objects.link(obj)
        return obj

    # Sizes and places: STATUE_LAYOUT and ANCHOR_POSITIONS in spatialAnchors.ts
    clutter = stand((desk.table, {}))
    fixed = stand((card_cabinet, dict(x=-4.82, z=-1.92, turn=0.12)), (desk.work_lamp, dict(x=5.75, z=-2.90, turn=-0.78, scale=1.08)),
                  (desk.bank_plate, dict(x=-0.10, z=2.85)), (switch.body, dict(x=3.72, z=2.92, turn=-0.28, scale=0.92)),
                  (shredder.body, dict(x=5.56, y=0.0104, z=0.18, turn=-0.26, scale=1.02)))
    ro = stand((meter_box, dict(x=-5.20, z=1.94, turn=0.28, scale=0.68)))
    fs = stand((crate, dict(x=-5.18, turn=0.20)), (meter_box, dict(x=-5.18, y=0.32, turn=0.20, scale=0.68)))

    x, y, z = SHADE_AT
    w, d = SHADE_SIZE[0] / 2, SHADE_SIZE[1] / 2
    top = bpy.data.meshes.new('top')
    top.from_pydata([P(x - w, y, z + d), P(x + w, y, z + d), P(x + w, y, z - d), P(x - w, y, z - d)], [], [(0, 1, 2, 3)])
    top = bpy.data.objects.new('top', top)
    scene.collection.objects.link(top)
    white = bpy.data.materials.new('white')
    white.use_nodes = True
    t = white.node_tree
    out, lit = t.nodes['Material Output'], t.nodes.new('ShaderNodeBsdfDiffuse')
    lit.inputs[0].default_value = (0.8, 0.8, 0.8, 1)
    ao, open_sky = t.nodes.new('ShaderNodeAmbientOcclusion'), t.nodes.new('ShaderNodeEmission')
    ao.samples = 32
    ao.inputs['Distance'].default_value = 0.62
    t.links.new(ao.outputs['AO'], open_sky.inputs[0])
    top.data.materials.append(white)

    lamp = bpy.data.lights.new('key', 'POINT')
    lamp.energy, lamp.shadow_soft_size = 900, 0.30
    lamp = bpy.data.objects.new('key', lamp)
    lamp.location = P(0, 5.9, 0.15)
    scene.collection.objects.link(lamp)
    camera = bpy.data.cameras.new('above')
    camera.type, camera.ortho_scale = 'ORTHO', SHADE_SIZE[0]
    camera = bpy.data.objects.new('above', camera)
    camera.location = P(x, 12, z)
    scene.collection.objects.link(camera)
    scene.camera = camera
    scene.world.node_tree.nodes['Background'].inputs[1].default_value = 0.0
    r = scene.render
    r.resolution_x, r.resolution_y, r.resolution_percentage = *SHADE_PIXELS, 100
    scene.cycles.use_denoising = True
    scene.cycles.samples = int(arg('--samples', 64))
    scene.view_settings.view_transform = 'Raw'

    def missing(socket, *present):
        for o in (clutter, fixed, ro, fs):
            o.hide_render = o not in present
        t.links.new(socket, out.inputs[0])
        r.image_settings.file_format, r.image_settings.color_mode, r.image_settings.color_depth = 'OPEN_EXR', 'RGB', '32'
        r.filepath = f'{path}.exr'
        bpy.ops.render.render(write_still=True)
        img = bpy.data.images.load(r.filepath)
        px = np.empty(SHADE_PIXELS[0] * SHADE_PIXELS[1] * 4, np.float32)
        img.pixels.foreach_get(px)
        bpy.data.images.remove(img)
        os.remove(r.filepath)
        return px.reshape(SHADE_PIXELS[1], SHADE_PIXELS[0], 4)[..., 0]

    def sky(*present):
        return 0.72 * (1 - np.clip(missing(open_sky.outputs[0], *present), 0, 1))

    lamplight = missing(lit.outputs[0], clutter) / np.maximum(missing(lit.outputs[0]), 1e-5)
    always = 1 - (1 - 0.80 * (1 - np.clip(lamplight, 0, 1))) * (1 - sky(clutter, fixed))
    dim = np.stack([always, sky(ro), sky(fs)], -1)
    # Nothing may hang over the edge of the table
    dim[:4], dim[-4:], dim[:, :4], dim[:, -4:] = 0, 0, 0, 0
    kit.save_webp(scene, 'shade', dim, path, 92)
    print('SHADE', dim.max((0, 1)).round(3), dim.mean((0, 1)).round(4), flush=True)


def main():
    if '--shade' in kit.room.ARGV:
        shade(arg('--shade'))
        return
    name = arg('--set', 'statues')
    props, views, sights = {'statues': (STATUES, VIEWS, SIGHTS), 'desk': (desk.DESK, desk.VIEWS, desk.SIGHTS),
                           'dealer': (feeder.DEALER, feeder.VIEWS, feeder.SIGHTS),
                           'console': (switch.CONSOLE, switch.VIEWS, switch.SIGHTS),
                           'shredder': (shredder.SHREDDER, shredder.VIEWS, shredder.SIGHTS)}[name]
    only = arg('--only')
    scene = kit.new_scene()
    obj, parts, spots = kit.assemble(props, only.split(',') if only else None)
    if '--preview' in kit.room.ARGV:
        kit.preview(scene, obj, spots, views, arg('--preview'))
    if '--bake' in kit.room.ARGV:
        live = kit.split_live(obj, parts)
        kit.unwrap(obj, parts, sights)
        kit.bake(scene, obj, live, parts, f'props_{name}', arg('--bake'), int(arg('--size', 1536 if name in ('dealer', 'console', 'shredder') else 2048)))


if __name__ == '__main__':
    main()
