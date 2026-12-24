"""
The `desk` set of build_props.py: the case of the enemy's clock, the player's lamp, plate and stamp, and whatever else has
been left lying on the table. Sizes and pivots follow CrisisFlipBar3D, BankersLamp, DeskEnvironment and EnactedStamp3D.
"""
import math

from prop_kit import curve, rng

TAU = 2 * math.pi
UP = math.pi / 2


def louvres(k, side, x, y, z, count, step, length, mat='grey'):
    """Pressed slots in a side wall; `side` is the way they face along x."""
    for i in range(count):
        k.box(0.004, step * 0.62, length, x, y + i * step, z, 'black', 0.0)
        k.box(0.020, 0.005, length, x + side * 0.009, y + i * step + step * 0.28, z, mat, 0.0, lean=side * 0.75)


# --------------------------------------------------------------------------------------------- the enemy's clock
LEFT, RIGHT, COLUMN = -0.4325, 0.565, 0.120     # centres of the pressure bay, the stage bay and the post between them
SIGN_Y, LED_Y, LEDS = 0.342, 0.242, (-0.576, -0.4325, -0.289)
ROOF, AXLE_Y, AXLE_Z = 0.978, 0.695, 0.045
BAYS = ((0.360, 0.124), (0.565, 0.074), (0.770, 0.128))     # behind the three tubes: centre, half width


def clock_case(k):
    """A timer off some press or furnace, on a skid. Drums, gears, tubes and signs are the game's."""
    k.node('clock_case')
    for x in (-0.86, 0.86):
        for z in (-0.30, 0.30):
            k.cyl((x, 0, z), (x, 0.044, z), 0.068, 'rubber', 14, 0.058)
    for s in (-1, 1):
        k.extrude([(s * z, y) for z, y in ((0.300, 0.042), (0.404, 0.042), (0.404, 0.055), (0.330, 0.055), (0.330, 0.109), (0.404, 0.109),
                                           (0.404, 0.122), (0.300, 0.122))][::s], -0.995, 0.995, 'steel', 0.003)
        for x in (-0.90, -0.45, 0.0, 0.45, 0.90):
            k.bolt(x, 0.082, s * 0.330, 0.016, 'z' if s > 0 else '-z')
        k.box(0.050, 0.080, 0.600, s * 0.968, 0.082, 0, 'steel', 0.004)
    k.box(1.950, 0.050, 0.770, 0, 0.147, 0, 'hazard', 0.008)

    # Console: two instrument panels let into one sheet
    k.box(1.890, 0.236, 0.650, 0.010, 0.289, 0, 'grey', 0.010)
    for cx, w in ((LEFT, 0.900), (RIGHT, 0.700)):
        k.box(w, 0.210, 0.014, cx, 0.291, 0.330, 'black', 0.004)
        for y in (0.194, 0.388):
            k.box(w + 0.018, 0.014, 0.020, cx, y, 0.336, 'steel', 0.004)
        for s in (-1, 1):
            k.box(0.014, 0.196, 0.020, cx + s * (w / 2 + 0.002), 0.291, 0.336, 'steel', 0.004)
            for y in (0.206, 0.376):
                k.screw(cx + s * (w / 2 - 0.022), y, 0.337, 0.0085)
        k.box(w - 0.030, 0.006, 0.012, cx, 0.293, 0.338, 'steel', 0.002)
    for cx, w in ((LEFT, 0.600), (RIGHT, 0.398)):
        k.box(w, 0.064, 0.012, cx, SIGN_Y, 0.342, 'steel', 0.003)
    for x in LEDS:
        with k.frame(x, LED_Y, 0.337, tilt=UP):
            k.lathe([(0.0365, 0.0), (0.0365, 0.006), (0.031, 0.013), (0.0265, 0.021), (0.0215, 0.022), (0.0200, 0.012), (0.0, 0.010)], 0, 0, 0, 'steel', 20)
    # Fuse holders on the left, a key switch and a toggle on the right
    for x in (-0.815, -0.745, -0.675):
        with k.frame(x, LED_Y, 0.337, tilt=UP):
            k.lathe([(0.023, 0.0), (0.023, 0.006), (0.0175, 0.008), (0.0165, 0.026), (0.0135, 0.029), (0.0, 0.029)], 0, 0, 0, 'black', 14)
            k.box(0.020, 0.002, 0.004, 0, 0.0295, 0, 'steel', 0.0, turn=x * 40)
    with k.frame(-0.175, LED_Y, 0.337, tilt=UP):
        k.lathe([(0.026, 0.0), (0.026, 0.008), (0.021, 0.012), (0.0, 0.012)], 0, 0, 0, 'bright', 18)
        k.box(0.005, 0.004, 0.022, 0, 0.012, 0, 'coal', 0.0)
    with k.frame(-0.095, LED_Y, 0.337, tilt=UP):
        k.cyl((0, 0, 0), (0, 0.012, 0), 0.017, 'bright', 6)
        k.cyl((0, 0.010, 0), (0, 0.044, -0.016), 0.0055, 'bright', 8, 0.0080)
    # Slots over the stage panel's transformer, and its rating
    for i in range(9):
        k.box(0.011, 0.040, 0.006, 0.292 + i * 0.030, LED_Y, 0.338, 'coal', 0.0, lean=0.35)
    k.box(0.180, 0.044, 0.004, 0.735, LED_Y, 0.339, 'dymo', 0.0)
    k.text('170 V', 0.036, 0.735, LED_Y, 0.3415, 'letters', 0.0010)
    # Console ends
    for s in (-1, 1):
        x = 0.010 + s * 0.945
        for z in (-0.285, 0.285):
            for y in (0.200, 0.380):
                k.screw(x, y, z, 0.011, 'x') if s > 0 else k.bolt(x, y, z, 0.010, '-x', washer=False)
        louvres(k, s, x, 0.232, -0.050, 5, 0.026, 0.300)
    k.box(0.004, 0.070, 0.130, 0.957, 0.290, 0.190, 'brass', 0.0)
    k.text('No 7', 0.040, 0.9595, 0.290, 0.190, 'black', 0.0008, turn=UP)

    # Post between the bays, carrying the feed up to the tubes
    k.box(0.150, 0.800, 0.662, COLUMN, 0.576, 0.002, 'grey', 0.008)
    k.box(0.090, 0.770, 0.010, COLUMN, 0.580, 0.335, 'black', 0.003)
    for s in (-1, 1):
        for i in range(6):
            k.screw(COLUMN + s * 0.060, 0.215 + i * 0.147, 0.333, 0.0085)
    rows = []
    for i in range(44):
        y = 0.196 + i * 0.0072
        rows += [(0.0135, y), (0.0165, y + 0.0036)]
    k.lathe(rows, COLUMN, 0, 0.356, 'steel', 9)
    k.box(0.052, 0.024, 0.032, COLUMN, 0.514, 0.350, 'iron', 0.004)
    k.box(0.052, 0.020, 0.032, COLUMN, 0.196, 0.350, 'iron', 0.004)
    k.box(0.092, 0.150, 0.006, COLUMN, 0.672, 0.342, 'white', 0.003)
    with k.frame(COLUMN, 0.690, 0.3445, tilt=UP):
        k.slab([(0.010, -0.044), (-0.022, 0.006), (-0.003, 0.004), (-0.012, 0.046), (0.022, -0.008), (0.003, -0.006)], 0.0, 0.0016, 'red')
    for y in (0.606, 0.738):
        k.screw(COLUMN, y, 0.345, 0.0060)
    k.box(0.172, 0.018, 0.700, COLUMN, 0.985, 0.004, 'steel', 0.004)
    for z in (-0.300, 0.300):
        k.bolt(COLUMN, 0.993, z, 0.018)

    # Pressure bay: an open frame round the drums, so that they are read from the front and from above
    k.box(0.024, 0.560, 0.612, -0.927, 0.694, -0.006, 'grey', 0.006)
    k.box(0.024, 0.560, 0.612, 0.034, 0.694, -0.006, 'grey', 0.006)
    k.box(0.950, 0.560, 0.020, -0.440, 0.694, -0.310, 'black', 0.004)
    k.box(0.950, 0.014, 0.600, -0.440, 0.421, 0.0, 'black', 0.0)
    for x in (-0.700, -0.440, -0.180):
        k.box(0.030, 0.540, 0.010, x, 0.694, -0.297, 'steel', 0.002)
    for z0, z1 in ((0.262, 0.302), (-0.322, -0.300)):
        k.box(0.990, 0.030, z1 - z0, -0.446, ROOF - 0.012, (z0 + z1) / 2, 'steel', 0.004)
    k.box(0.990, 0.006, 0.050, -0.446, ROOF + 0.001, 0.278, 'steel', 0.0)
    k.box(0.950, 0.026, 0.036, -0.440, 0.436, 0.276, 'steel', 0.004)
    for x, s in ((-0.920, 1), (0.028, -1)):
        k.box(0.036, 0.560, 0.040, x, 0.694, 0.286, 'steel', 0.004)
        k.box(0.036, 0.018, 0.600, x, ROOF - 0.006, -0.010, 'steel', 0.004)
        for y in (0.460, 0.560, 0.830, 0.930):
            k.screw(x, y, 0.306, 0.0080)
        # Gussets in the upper corners
        with k.frame(x + s * 0.016, ROOF - 0.026, 0.298, tilt=UP):
            k.slab([(0.0, 0.0), (s * 0.070, 0.0), (0.0, 0.070)], 0.0, 0.006, 'steel')
    k.box(0.230, 0.026, 0.004, -0.430, ROOF - 0.013, 0.3045, 'dymo', 0.0)
    k.text('PRESSURE', 0.025, -0.430, ROOF - 0.013, 0.3068, 'letters', 0.0008)
    # Outside: the axle's flange, slots above and below it
    louvres(k, -1, -0.939, 0.810, -0.006, 5, 0.028, 0.380)
    louvres(k, -1, -0.939, 0.466, -0.006, 4, 0.028, 0.380)
    with k.frame(-0.939, AXLE_Y, AXLE_Z, lean=-UP):
        k.lathe([(0.092, 0.0), (0.092, 0.010), (0.080, 0.014), (0.052, 0.016), (0.052, 0.040), (0.040, 0.048), (0.0, 0.050)], 0, 0, 0, 'iron', 26)
        for i in range(6):
            a = TAU * i / 6
            k.bolt(0.071 * math.cos(a), 0.013, 0.071 * math.sin(a), 0.0095, washer=False)
        k.lathe([(0.012, 0.048), (0.012, 0.062), (0.0, 0.064)], 0, 0, 0, 'brass', 10)
    for z in (-0.270, 0.262):
        for y in (0.440, 0.600, 0.790, 0.950):
            k.bolt(-0.939, y, z, 0.010, '-x', washer=False)

    # Stage bay: the tubes stand on the deck in front of three hollows
    k.box(0.768, 0.560, 0.290, 0.568, 0.698, -0.180, 'grey', 0.010)
    k.box(0.768, 0.040, 0.130, 0.568, ROOF - 0.020, 0.024, 'grey', 0.006)
    for x, w in ((0.211, 0.050), (0.925, 0.052)):
        k.box(w, 0.520, 0.130, x, 0.678, 0.024, 'grey', 0.004)
    for cx, half in BAYS:
        def hollow(u, v, cx=cx, half=half):
            a = (u - 0.5) * 2 * 1.40
            return cx + half * math.sin(a) / math.sin(1.40), 0.420 + 0.512 * v, 0.076 - 0.100 * (math.cos(a) - math.cos(1.40)) / (1 - math.cos(1.40))
        k.sheet(9, 1, hollow, 'black')
    for x in (0.4875, 0.6405):
        k.box(0.012, 0.512, 0.100, x, 0.676, 0.040, 'black', 0.0)
        k.box(0.014, 0.512, 0.010, x, 0.676, 0.092, 'steel', 0.002)
    k.box(0.768, 0.032, 0.016, 0.568, ROOF - 0.018, 0.094, 'steel', 0.004)
    for x in (0.200, 0.936):
        k.box(0.030, 0.530, 0.016, x, 0.694, 0.094, 'steel', 0.004)
        for y in (0.470, 0.700, 0.930):
            k.screw(x, y, 0.101, 0.0078)
    k.box(0.772, 0.014, 0.372, 0.568, 0.411, 0.160, 'steel', 0.003)
    for x in (0.206, 0.930):
        k.bolt(x, 0.418, 0.322, 0.013)
    # A rail to keep sleeves off the glass
    bar = [(0.206, 0.900, 0.100), (0.206, 0.900, 0.270), (0.212, 0.900, 0.302), (0.244, 0.900, 0.318), (0.892, 0.900, 0.318), (0.924, 0.900, 0.302),
           (0.930, 0.900, 0.270), (0.930, 0.900, 0.100)]
    k.sweep(bar, 0.0085, 'bright', 7)
    k.sweep([(x, 0.468, z) for x, _, z in bar], 0.0070, 'bright', 6)
    for x in (0.222, 0.914):
        k.cyl((x, 0.416, 0.308), (x, 0.902, 0.308), 0.0075, 'bright', 7)
    # Roof: slots, a grab handle, and the leads crossing over from the post
    for i in range(7):
        k.box(0.300, 0.006, 0.016, 0.735, ROOF + 0.0005, -0.270 + i * 0.034, 'coal', 0.0)
        k.box(0.300, 0.005, 0.014, 0.735, ROOF + 0.005, -0.263 + i * 0.034, 'grey', 0.0, tilt=0.6)
    for z in (-0.225, -0.035):
        k.box(0.036, 0.018, 0.036, 0.430, ROOF + 0.008, z, 'steel', 0.004)
    k.sweep(curve([(0.430, 0.985, -0.225), (0.430, 1.032, -0.225), (0.430, 1.052, -0.200), (0.430, 1.052, -0.060), (0.430, 1.032, -0.035), (0.430, 0.985, -0.035)], 20),
            0.0105, 'steel', 7)
    for i, (mat, z) in enumerate((('red', -0.120), ('rubber', -0.165))):
        k.cyl((0.280, ROOF, z), (0.280, ROOF + 0.026, z), 0.014, 'iron', 10)
        k.wire([(COLUMN + 0.02, 0.985, z + 0.05), (COLUMN + 0.05, 1.030 + 0.012 * i, z + 0.05), (0.235, 1.044 + 0.014 * i, z + 0.02), (0.278, 1.020, z),
                (0.280, 1.000, z)], 0.0085, mat, 6, 14)
    # Right wall
    louvres(k, 1, 0.952, 0.600, -0.150, 9, 0.030, 0.220)
    k.box(0.004, 0.110, 0.120, 0.9535, 0.520, 0.010, 'white', 0.0)
    k.text('!', 0.090, 0.956, 0.520, 0.010, 'red', 0.0008, turn=UP)
    for z in (-0.290, 0.066):
        for y in (0.445, 0.700, 0.950):
            k.bolt(0.952, y, z, 0.010, 'x', washer=False)
    # Where the mains come in
    k.cyl((0.520, 0.240, -0.320), (0.520, 0.240, -0.372), 0.044, 'iron', 12)
    k.cyl((0.700, 0.240, -0.320), (0.700, 0.240, -0.365), 0.036, 'iron', 12)


# ---------------------------------------------------------------------------------------------------- the lamp
SHADE = dict(y=1.40, z=0.52, tilt=-0.42)


def work_lamp(k):
    """A machinist's lamp: cast foot, gooseneck, chipped enamel. The chain switches it."""
    k.node('lamp')
    k.lathe([(0.0, 0.0), (0.392, 0.0), (0.410, 0.012), (0.410, 0.046), (0.394, 0.060), (0.330, 0.070), (0.190, 0.084), (0.120, 0.106), (0.088, 0.142),
             (0.074, 0.152), (0.0, 0.152)], 0, 0, 0, 'iron', 40)
    for i in range(5):
        a = TAU * (i + 0.25) / 5
        k.bolt(0.330 * math.cos(a), 0.066, 0.330 * math.sin(a), 0.028)
    k.cyl((0, 0.150, 0), (0, 0.900, 0), 0.034, 'steel', 14)
    for y, r, h in ((0.146, 0.052, 0.040), (0.560, 0.050, 0.070), (0.880, 0.047, 0.056)):
        k.cyl((0, y, 0), (0, y + h, 0), r, 'iron', 14)
    k.cyl((0.046, 0.595, 0), (0.105, 0.595, 0), 0.010, 'bright', 8)
    k.box(0.012, 0.066, 0.024, 0.108, 0.595, 0, 'bright', 0.004, tilt=0.6)
    with k.frame(0, 0.092, 0.225, tilt=0.18):
        k.cyl((0, 0, 0), (0, 0.030, 0), 0.044, 'black', 16, 0.038)
        k.box(0.010, 0.012, 0.050, 0, 0.034, 0, 'letters', 0.002, turn=0.5)
    # Gooseneck: a coil that has been bent once too often
    path = curve([(0, 0.920, 0), (0, 1.180, -0.018), (0, 1.480, -0.050), (0, 1.740, -0.034), (0, 1.900, 0.070), (0, 1.915, 0.215), (0, 1.830, 0.322)], 160)
    coils = 40

    def neck(t, a):
        i = min(len(path) - 2, int(t * (len(path) - 1)))
        f = t * (len(path) - 1) - i
        p, q = path[i], path[i + 1]
        dy, dz = q[1] - p[1], q[2] - p[2]
        n = math.hypot(dy, dz)
        r = 0.0300 + 0.0042 * math.sin(TAU * coils * t)
        u, v = r * math.cos(a), r * math.sin(a)
        return u, p[1] + dy * f - v * dz / n, p[2] + dz * f + v * dy / n
    k.wrap(coils * 4 + 1, 10, neck, 'steel')
    with k.frame(0, **SHADE):
        k.lathe([(0.4760, 0.000), (0.4720, 0.020), (0.4440, 0.082), (0.3820, 0.160), (0.2900, 0.228), (0.2000, 0.272), (0.1500, 0.298), (0.1300, 0.326),
                 (0.1220, 0.372), (0.1040, 0.394), (0.0620, 0.404), (0.0, 0.404)], 0, 0, 0, 'green', 44)
        k.torus(0, 0.0, 0, 0.4700, 0.0110, 'green', 44, 6)
        k.lathe([(0.066, 0.398), (0.066, 0.430), (0.052, 0.440), (0.0, 0.440)], 0, 0, 0, 'iron', 14)
        for i in range(8):
            a = TAU * i / 8
            k.box(0.006, 0.030, 0.012, 0.1235 * math.cos(a), 0.350, 0.1235 * math.sin(a), 'coal', 0.0, turn=-a)
        k.cyl((0, 0.170, 0), (0, 0.330, 0), 0.044, 'black', 14)
        # Guard
        for r, h in ((0.330, -0.052), (0.165, -0.082)):
            k.torus(0, h, 0, r, 0.0048, 'steel', 28, 5)
        for i in range(6):
            a = TAU * (i + 0.5) / 6
            k.sweep([(r * math.cos(a), h, r * math.sin(a)) for r, h in ((0.468, 0.0), (0.440, -0.022), (0.330, -0.056), (0.165, -0.086), (0.020, -0.094))],
                    0.0050, 'steel', 5)
    k.node('lamp_lining', live=True)
    with k.frame(0, **SHADE):
        k.lathe([(0.0004, 0.300), (0.1400, 0.284), (0.1960, 0.258), (0.2840, 0.216), (0.3740, 0.150), (0.4360, 0.074), (0.4640, 0.016), (0.4680, 0.000)],
                0, 0, 0, 'live_warm', 40)
    k.node('lamp_bulb', live=True)
    with k.frame(0, **SHADE):
        k.lathe([(0.0004, 0.010), (0.034, 0.016), (0.064, 0.040), (0.076, 0.078), (0.066, 0.122), (0.046, 0.158), (0.040, 0.182)], 0, 0, 0, 'live_warm', 20)
    # Hangs from its upper end
    k.node('lamp_chain', (0.346, 1.48, 0.48))
    k.cyl((0.346, 0.950, 0.48), (0.346, 1.480, 0.48), 0.0042, 'steel', 6)
    for i in range(17):
        y = 1.470 - i * 0.030
        k.lathe([(0.0004, y - 0.0105), (0.0090, y - 0.0055), (0.0105, y), (0.0090, y + 0.0055), (0.0004, y + 0.0105)], 0.346, 0, 0.48, 'bright', 7)
    k.lathe([(0.0004, 0.872), (0.020, 0.876), (0.034, 0.896), (0.036, 0.918), (0.026, 0.942), (0.014, 0.956), (0.011, 0.968), (0.0004, 0.970)], 0.346, 0, 0.48,
            'white', 16)


# ----------------------------------------------------------------------------------------- the bank and its stamp
def bank_plate(k):
    """The player's own headquarters: a hatch in a cast plate. Glass and ring are lit by the game."""
    k.node('hq_plate')

    def cut(x, z, c, dz=-0.03):
        return [(-x, dz - z + c), (-x + c, dz - z), (x - c, dz - z), (x, dz - z + c), (x, dz + z - c), (x - c, dz + z), (-x + c, dz + z), (-x, dz + z - c)]
    k.slab(cut(1.250, 0.352, 0.130), 0.0, 0.050, 'iron', 0.010)
    k.slab(cut(1.205, 0.310, 0.120), 0.048, 0.070, 'black', 0.005)
    for s in (-1, 1):
        k.box(1.990, 0.014, 0.036, 0, 0.076, -0.03 + s * 0.270, 'steel', 0.004)
        for i in range(7):
            k.bolt(-0.930 + i * 0.310, 0.083, -0.03 + s * 0.270, 0.014)
        k.box(0.036, 0.014, 0.350, s * 1.160, 0.076, -0.03, 'steel', 0.004)
        for z in (-0.150, 0.090):
            k.bolt(s * 1.160, 0.083, z, 0.014)
    k.text('CENTRAL', 0.134, -0.846, 0.076, -0.055, 'letters', 0.006, tilt=-UP)
    k.text('BANK', 0.134, 0.810, 0.076, -0.055, 'letters', 0.006, tilt=-UP)
    for x, t in ((-0.846, 'OF  LAST  RESORT'), (0.810, 'VAULT  No 1')):
        k.text(t, 0.050, x, 0.074, 0.075, 'brass', 0.004, tilt=-UP)
    # Hatch
    k.lathe([(0.462, 0.060), (0.462, 0.092), (0.448, 0.104), (0.422, 0.104), (0.418, 0.092), (0.372, 0.092), (0.368, 0.108), (0.352, 0.116), (0.250, 0.116),
             (0.240, 0.124), (0.226, 0.124), (0.222, 0.098), (0.0, 0.098)], 0, 0, -0.04, 'iron', 56)
    for i in range(12):
        a = TAU * (i + 0.5) / 12
        k.bolt(0.306 * math.cos(a), 0.114, -0.04 + 0.306 * math.sin(a), 0.0185, mat='steel')
    for z in (-0.130, 0.050):
        k.cyl((-0.505, 0.094, z - 0.034), (-0.505, 0.094, z + 0.034), 0.026, 'steel', 12)
        k.box(0.090, 0.020, 0.052, -0.452, 0.106, z, 'steel', 0.004)
    # Facade in front of the glass, its top away from the player
    with k.frame(0, 0.1235, -0.030):
        k.slab([(-0.166, -0.052), (0.0, -0.150), (0.166, -0.052)], 0.0, 0.020, 'iron', 0.002)
        k.box(0.312, 0.018, 0.020, 0, 0.009, -0.036, 'iron', 0.002)
        for x in (-0.120, -0.040, 0.040, 0.120):
            k.box(0.030, 0.016, 0.104, x, 0.008, 0.026, 'iron', 0.003)
        k.box(0.300, 0.018, 0.020, 0, 0.009, 0.086, 'iron', 0.002)
        k.box(0.344, 0.016, 0.018, 0, 0.008, 0.108, 'iron', 0.002)
    # Where the cable from the gauges comes in
    k.cyl((-1.190, 0.064, -0.040), (-1.290, 0.064, -0.040), 0.036, 'steel', 12)
    k.cyl((-1.270, 0.064, -0.040), (-1.320, 0.064, -0.040), 0.028, 'rubber', 12)
    k.node('hq_hit_ring', (0.0, 0.100, -0.04), live=True)
    k.torus(0, 0.100, -0.04, 0.395, 0.0175, 'live_red', 56, 8)
    k.node('hq_emblem_core', (0.0, 0.110, -0.04), live=True)
    k.lathe([(0.224, 0.100), (0.224, 0.112), (0.180, 0.119), (0.0004, 0.122)], 0, 0, -0.04, 'live_warm', 40)


def stamp(k):
    """ENACTED. The game slams it on whatever has just been played."""
    k.node('stamp')
    k.box(0.700, 0.036, 0.320, 0, 0.018, 0, 'ink', 0.003)
    k.box(0.752, 0.036, 0.372, 0, 0.052, 0, 'steel', 0.006)
    k.box(0.690, 0.082, 0.310, 0, 0.110, 0, 'iron', 0.014)
    k.text('ENACTED', 0.066, 0, 0.110, 0.1555, 'letters', 0.0028)
    for s in (-1, 1):
        k.box(0.012, 0.074, 0.110, s * 0.380, 0.070, 0, 'steel', 0.003)
        k.bolt(s * 0.386, 0.080, 0, 0.016, 'x' if s > 0 else '-x')
        k.bolt(s * 0.275, 0.150, 0.0, 0.026)
        with k.frame(0, 0.150, 0, tilt=UP):
            k.slab([(s * 0.050, 0.0), (s * 0.215, 0.0), (s * 0.050, -0.115)][::s], -0.016, 0.016, 'iron', 0.003)
    k.lathe([(0.112, 0.150), (0.104, 0.166), (0.070, 0.190), (0.058, 0.236), (0.076, 0.250), (0.080, 0.262), (0.080, 0.292), (0.074, 0.304), (0.0, 0.306)],
            0, 0, 0, 'iron', 24)
    k.lathe([(0.066, 0.300), (0.072, 0.330), (0.060, 0.372), (0.060, 0.440), (0.082, 0.545), (0.110, 0.668), (0.126, 0.780), (0.122, 0.872), (0.098, 0.952),
             (0.056, 1.002), (0.0004, 1.020)], 0, 0, 0, 'handle', 28)
    k.torus(0, 0.330, 0, 0.0715, 0.0085, 'brass', 24, 6)
    for y, r in ((0.560, 0.0850), (0.590, 0.0925)):
        k.torus(0, y, 0, r, 0.0030, 'coal', 24, 4)


# ------------------------------------------------------------------------------------------------- odds and ends
MAT_TOP = 0.0150


def coin(k, x, z, y=MAT_TOP, r=0.070, mat='brass', tilt=0.0):
    with k.frame(x, y, z, turn=rng.uniform(0, 6), tilt=tilt):
        h = r * 0.17
        k.lathe([(r * 0.96, 0.0), (r, h * 0.25), (r, h * 0.75), (r * 0.96, h), (r * 0.86, h), (r * 0.82, h * 0.72), (0.0, h * 0.72)], 0, 0, 0, mat, 22)


def pencil(k, a, b, r=0.019, mat='red'):
    """From the butt `a` to the point `b`."""
    d = [q - p for p, q in zip(a, b)]
    n = math.sqrt(sum(v * v for v in d))

    def on(t):
        return tuple(p + v * t / n for p, v in zip(a, d))
    k.cyl(a, on(n - 0.085), r, mat, 6)
    k.cyl(on(n - 0.085), on(n - 0.022), r, 'wood', 6, r * 0.32)
    k.cyl(on(n - 0.022), on(n), r * 0.32, 'coal', 6, r * 0.05)


def bezel(k, x):
    k.lathe([(0.108, 0.0), (0.108, 0.008), (0.099, 0.022), (0.086, 0.032), (0.070, 0.032), (0.066, 0.012), (0.0, 0.010)], x, 0.086, 3.24, 'steel', 28)
    for a in (0.8, 2.37, 3.94, 5.5):
        k.screw(x + 0.118 * math.cos(a), 0.0855, 3.24 + 0.100 * math.sin(a), 0.0075, 'y')


def switch_box(k):
    """What is left to do this turn: one lamp for a unit, three for policies."""
    k.box(1.960, 0.070, 0.350, -0.1, 0.040, 3.24, 'grey', 0.012)
    k.box(1.880, 0.014, 0.286, -0.1, 0.080, 3.24, 'black', 0.004)
    for x in (-1.010, 0.810):
        for z in (3.130, 3.350):
            k.screw(x, 0.086, z, 0.013, 'y')
    for x in (-0.20, 0.15, 0.50):
        bezel(k, x)
    k.box(0.560, 0.004, 0.030, 0.15, 0.0885, 3.363, 'dymo', 0.0)
    k.text('P O L I C Y', 0.030, 0.15, 0.0905, 3.363, 'letters', 0.0008, tilt=-UP)
    for s in (-1, 1):
        k.box(0.046, 0.012, 0.120, -0.1 + s * 0.998, 0.018, 3.24, 'steel', 0.003)
        k.bolt(-0.1 + s * 1.004, 0.024, 3.24, 0.013)


def mat_and_tape(k):
    with k.scaled_texel(0.36):
        k.slab([(-6.700, -3.150), (-3.850, -3.150), (-3.850, 3.300), (-3.905, 3.372), (-3.990, 3.395), (-4.020, 3.480), (-6.640, 3.480), (-6.700, 3.420)],
               0.0104, MAT_TOP, 'mat', 0.0015)
    # Tape on the mat says where each gauge belongs
    for cx, cz, turn, w, d in ((-4.82, -1.92, 0.12, 1.66, 1.26), (-5.18, 0.0, 0.20, 1.70, 1.30), (-5.20, 1.94, 0.28, 1.62, 1.20)):
        with k.frame(cx, 0, cz, turn=turn), k.scaled_texel(0.7):
            for sx in (-1, 1):
                for sz in (-1, 1):
                    along, down = rng.uniform(0.20, 0.27), rng.uniform(0.18, 0.24)
                    k.box(along, 0.002, 0.052, sx * (w / 2 - along / 2), MAT_TOP + 0.0010, sz * (d / 2 + 0.026), 'marking', 0.0, turn=rng.uniform(-0.02, 0.02))
                    k.box(0.052, 0.002, down, sx * (w / 2 - 0.026), MAT_TOP + 0.0018, sz * (d / 2 - down / 2 + 0.052), 'marking', 0.0, turn=rng.uniform(-0.02, 0.02))
    # Flat bar screwed down along the outer edges
    k.box(2.780, 0.010, 0.060, -5.300, 0.0185, 3.440, 'steel', 0.002)
    k.box(0.060, 0.010, 6.440, -6.660, 0.0186, 0.160, 'steel', 0.002)
    for i in range(6):
        k.screw(-6.500 + i * 0.480, 0.023, 3.440, 0.019, 'y')
    for i in range(9):
        k.screw(-6.660, 0.023, -2.900 + i * 0.750, 0.019, 'y')


def bundle(k, x, z, turn, heights, w=0.86, d=0.62):
    """Case files, tied up."""
    with k.frame(x, MAT_TOP, z, turn=turn):
        y = 0.0
        for h in heights:
            with k.frame(rng.uniform(-0.014, 0.014), y, rng.uniform(-0.012, 0.012), turn=rng.uniform(-0.05, 0.05)):
                k.box(w, 0.008, d, 0, 0.004, 0, 'folder', 0.0)
                k.box(w - 0.040, h - 0.014, d - 0.030, 0.010, h / 2, 0, 'paper', 0.0)
                k.box(w - 0.030, 0.003, d - 0.040, 0.026, h - 0.0085, 0.008, 'typed', 0.0, turn=0.02)
                k.box(w, 0.007, d, 0, h - 0.0035, 0, 'folder', 0.0)
                k.box(0.200, 0.002, 0.090, -0.200, h + 0.0005, -0.150, 'typed', 0.0)
            y += h
        r = 0.0065
        for zz in (-0.110,):
            k.sweep([(-w / 2 - 0.020, 0.0, zz), (-w / 2 - 0.018, y, zz), (0.0, y + 0.006, zz), (w / 2 + 0.018, y, zz), (w / 2 + 0.020, 0.0, zz)], r, 'string', 5)
        k.sweep([(0.05, 0.0, -d / 2 - 0.018), (0.05, y, -d / 2 - 0.016), (0.05, y + 0.008, 0.0), (0.05, y, d / 2 + 0.016), (0.05, 0.0, d / 2 + 0.018)], r, 'string', 5)
        for a in (0.5, 2.3, 3.9):
            k.wire([(0.05, y + 0.008, -0.110), (0.05 + 0.06 * math.cos(a), y + 0.030, -0.110 + 0.06 * math.sin(a)),
                    (0.05 + 0.13 * math.cos(a + 0.4), y + 0.008, -0.110 + 0.13 * math.sin(a + 0.4))], r * 0.9, 'string', 5, 8)


def roll(k, x, z, turn, length, r, mat, y=MAT_TOP):
    with k.frame(x, y + r, z, turn=turn):
        k.cyl((-length / 2, 0, 0), (length / 2, 0, 0), r, mat, 20, caps=False)
        for s in (-1, 1):
            k.cyl((s * (length / 2 - 0.006), 0, 0), (s * (length / 2 - 0.004), 0, 0), r * 0.97, mat, 20)
            k.cyl((s * (length / 2 - 0.004), 0, 0), (s * (length / 2 - 0.002), 0, 0), r * 0.52, 'coal', 14)
            k.torus(s * (length / 2 - 0.002), 0, 0, r * 0.76, r * 0.045, 'coal', 18, 4, 'x')
            k.torus(s * length * 0.24, 0, 0, r * 1.03, 0.0065, 'dymo', 18, 5, 'x')
        # The loose edge follows the roll, then stands off it
        def edge(u, v, back=0.0):
            a = 1.9 - 1.55 * v
            out = r * (1.03 + 0.42 * max(0.0, v - 0.35) ** 2) - back
            return (u - 0.5) * length * 0.992 * (1 - 2 * (back > 0)), out * math.sin(a), out * math.cos(a)
        k.sheet(1, 9, edge, mat)
        k.sheet(1, 9, lambda u, v: edge(u, v, 0.002), mat)


def oil_can(k, x, z):
    with k.frame(x, MAT_TOP, z, turn=0.7):
        k.lathe([(0.138, 0.0), (0.146, 0.012), (0.146, 0.024), (0.138, 0.030), (0.138, 0.130), (0.146, 0.136), (0.146, 0.146), (0.134, 0.154), (0.064, 0.236),
                 (0.036, 0.258), (0.034, 0.290), (0.040, 0.294), (0.040, 0.312), (0.0, 0.316)], 0, 0, 0, 'red', 24)
        k.sweep(curve([(0, 0.300, 0), (0.020, 0.380, 0), (0.080, 0.520, 0), (0.170, 0.690, 0)], 12), 0.0110, 'steel', 7)
        k.sweep(curve([(-0.140, 0.110, 0), (-0.215, 0.130, 0), (-0.232, 0.210, 0), (-0.160, 0.262, 0), (-0.040, 0.262, 0)], 18), 0.0120, 'steel', 7)


def pencil_tin(k, x, z):
    with k.frame(x, MAT_TOP, z, turn=0.4):
        rim = [(0.150, 0.0), (0.154, 0.006), (0.150, 0.014)]
        rim += [(0.146 + (0.004 if i % 2 else 0.0), 0.10 + i * 0.012) for i in range(9)]
        rim += [(0.150, 0.316), (0.155, 0.322), (0.150, 0.329), (0.142, 0.324), (0.140, 0.200), (0.0, 0.198)]
        k.lathe(rim, 0, 0, 0, 'tin', 28)
        k.wrap(2, 20, lambda t, a: (0.1525 * math.cos(a), 0.112 + 0.090 * t, 0.1525 * math.sin(a)), 'paper')
        pencil(k, (0.060, 0.050, 0.030), (0.150, 0.880, 0.050), mat='hazard')
        pencil(k, (-0.050, 0.050, -0.030), (-0.130, 0.800, 0.080), mat='black')
        pencil(k, (0.000, 0.050, -0.060), (-0.020, 0.930, -0.140), mat='red')
        with k.frame(0.030, 0.480, -0.020, lean=0.10, tilt=-0.08, turn=0.5):
            k.box(0.064, 0.880, 0.005, 0, 0, 0, 'bright', 0.0)
            for i in range(12):
                k.box(0.022 if i % 4 else 0.034, 0.003, 0.001, 0.020, -0.05 + i * 0.040, 0.0030, 'black', 0.0)


def engraved(k, y):
    """The face of a banknote, 0.66 x 0.29."""
    for s in (-1, 1):
        k.box(0.616, 0.0012, 0.006, 0, y, s * 0.123, 'engraving', 0.0)
        k.box(0.006, 0.0012, 0.246, s * 0.305, y, 0, 'engraving', 0.0)
        k.text('500', 0.062, s * 0.235, y, -s * 0.078, 'engraving', 0.0010, tilt=-UP)
        k.box(0.120, 0.0012, 0.005, s * 0.215, y, s * 0.070, 'engraving', 0.0)
        k.box(0.120, 0.0012, 0.005, s * 0.215, y, s * 0.052, 'engraving', 0.0)
    ring = [(0.098 * math.cos(TAU * i / 20), 0.106 * math.sin(TAU * i / 20)) for i in range(20)]
    k.slab(ring, y - 0.0006, y + 0.0008, 'engraving')
    k.slab([(x * 0.86, z * 0.86) for x, z in ring], y, y + 0.0016, 'notes')
    k.slab([(-0.062, -0.012), (0.0, -0.054), (0.062, -0.012)], y + 0.0014, y + 0.0024, 'engraving')
    for x in (-0.045, -0.015, 0.015, 0.045):
        k.box(0.012, 0.0012, 0.048, x, y + 0.0020, 0.016, 'engraving', 0.0)
    k.box(0.124, 0.0012, 0.012, 0, y + 0.0020, 0.048, 'engraving', 0.0)


def note_brick(k, x, y, z, turn, h=0.105):
    with k.frame(x, y, z, turn=turn):
        k.box(0.660, h - 0.008, 0.290, 0, h / 2 - 0.003, 0, 'paper', 0.0)
        k.box(0.664, 0.006, 0.294, 0, h - 0.004, 0, 'notes', 0.0)
        engraved(k, h - 0.0004)
        k.box(0.074, h + 0.005, 0.300, -0.168, h / 2, 0, 'folder', 0.0)


def money(k):
    note_brick(k, -4.700, MAT_TOP, 3.040, 0.10)
    note_brick(k, -4.672, MAT_TOP + 0.106, 3.020, 0.24, 0.088)
    for x, z, t, y in ((-4.140, 2.960, -0.50, 0.0), (-4.230, 3.130, 0.36, 0.003)):
        with k.frame(x, MAT_TOP + y, z, turn=t):
            k.sheet(10, 1, lambda u, v: ((u - 0.5) * 0.660, 0.003 + 0.020 * (2 * u - 1) ** 12, (0.5 - v) * 0.290), 'notes')
            engraved(k, 0.0052)
    for x, z, m in ((-5.230, 3.120, 'brass'), (-5.370, 2.990, 'steel'), (-5.170, 2.960, 'brass'), (-3.960, 3.235, 'steel')):
        coin(k, x, z, mat=m)
    coin(k, -5.262, 3.055, MAT_TOP + 0.011, tilt=0.10)


def key(k, length, bits, mat):
    """Lies along +x, its bow round the origin."""
    k.torus(0, 0, 0, 0.056, 0.0105, mat, 16, 6)
    k.cyl((0.058, 0, 0), (0.058 + length, 0, 0), 0.0125, mat, 8)
    k.cyl((0.080, 0, 0), (0.098, 0, 0), 0.0195, mat, 10)
    for at, w, d in bits:
        k.box(w, 0.0135, d, 0.058 + length - at, 0, d / 2 + 0.006, mat, 0.002)


def key_ring(k, x, z):
    with k.frame(x, MAT_TOP, z, turn=0.3):
        k.torus(0, 0.022, 0, 0.098, 0.0070, 'steel', 28, 6)
        for a, length, bits, m, y in ((0.25, 0.330, ((0.030, 0.034, 0.080), (0.080, 0.020, 0.060)), 'iron', 0.013),
                                      (-0.55, 0.290, ((0.026, 0.026, 0.066), (0.070, 0.026, 0.066)), 'brass', 0.030),
                                      (1.15, 0.230, ((0.022, 0.044, 0.054),), 'steel', 0.018)):
            with k.frame(0.110 * math.cos(a), y, -0.110 * math.sin(a), turn=a):
                key(k, length, bits, m)
        with k.frame(-0.175, 0.016, 0.075, turn=-0.4):
            k.cyl((0, -0.004, 0), (0, 0.004, 0), 0.090, 'brass', 24)
            k.text('3', 0.110, 0, 0.0045, 0.004, 'black', 0.0010, tilt=-UP)


def adding_machine(k, x, z, turn):
    """What the central bank does its sums on."""
    with k.frame(x, 0.0104, z, turn=turn):
        for fx in (-0.45, 0.45):
            for fz in (-0.58, 0.60):
                k.cyl((fx, 0, fz), (fx, 0.034, fz), 0.050, 'rubber', 10)
        k.extrude([(-0.700, 0.034), (0.700, 0.034), (0.724, 0.058), (0.724, 0.160), (0.690, 0.212), (0.024, 0.466), (-0.090, 0.566), (-0.160, 0.596),
                   (-0.560, 0.596), (-0.660, 0.560), (-0.700, 0.480)], -0.540, 0.540, 'green', 0.022)
        k.box(1.030, 0.026, 1.380, 0, 0.040, 0, 'black', 0.004)
        slope = math.atan2(0.254, 0.666)
        with k.frame(-0.045, 0.339, 0.357, tilt=slope):
            k.box(0.920, 0.016, 0.640, 0, 0.004, 0, 'black', 0.004)
            for i in range(7):
                for j in range(7):
                    m = 'ivory' if (i // 3) % 2 == 0 else 'bakelite'
                    dip = -0.014 if (i, j) in ((2, 3), (5, 1)) else 0.0
                    px, pz = -0.384 + i * 0.108, -0.258 + j * 0.086
                    k.cyl((px, 0.010, pz), (px, 0.030 + dip, pz), 0.012, 'steel', 5, caps=False)
                    k.cyl((px, 0.028 + dip, pz), (px, 0.052 + dip, pz), 0.036, m, 10, 0.031)
            k.box(0.092, 0.050, 0.300, 0.386, 0.030, 0.110, 'red', 0.008)
            k.box(0.092, 0.050, 0.110, 0.386, 0.030, -0.130, 'ivory', 0.008)
            k.box(0.092, 0.050, 0.110, 0.386, 0.030, -0.262, 'ivory', 0.008)
        with k.frame(-0.045, 0.517, -0.032, tilt=math.atan2(0.100, 0.114)):
            k.box(0.840, 0.018, 0.110, 0, 0.004, 0, 'steel', 0.004)
            k.box(0.800, 0.004, 0.080, 0, 0.0135, 0, 'black', 0.0)
            for i, c in enumerate('01988000'):
                k.box(0.078, 0.002, 0.064, -0.350 + i * 0.100, 0.0160, 0, 'letters', 0.0)
                k.text(c, 0.064, -0.350 + i * 0.100, 0.0175, 0.002, 'black', 0.0006, tilt=-UP)
        # Paper: a spare roll in its cradle and the strip that has just come out
        for s in (-1, 1):
            k.box(0.016, 0.190, 0.120, -0.100 + s * 0.255, 0.680, -0.440, 'steel', 0.004)
            k.cyl((-0.100 + s * 0.255, 0.730, -0.440), (-0.100 + s * 0.340, 0.730, -0.440), 0.040, 'black', 14)
        k.cyl((-0.310, 0.730, -0.440), (0.110, 0.730, -0.440), 0.115, 'paper', 24)
        k.cyl((-0.460, 0.622, -0.225), (0.260, 0.622, -0.225), 0.040, 'rubber', 16)
        strip = curve([(0, 0.640, -0.170), (0, 0.790, -0.158), (0, 0.950, -0.110), (0, 1.060, 0.010), (0, 1.060, 0.150), (0, 0.980, 0.215), (0, 0.900, 0.190)], 20)

        def tape(u, v, back=0.0):
            f = v * 20
            i = min(19, int(f))
            p, q = strip[i], strip[i + 1]
            return -0.100 + (u - 0.5) * 0.330 * (1 - 2 * (back > 0)), p[1] + (q[1] - p[1]) * (f - i) - back, p[2] + (q[2] - p[2]) * (f - i) - back
        k.sheet(1, 20, tape, 'till')
        k.sheet(1, 20, lambda u, v: tape(u, v, 0.0015), 'paper')
        # Crank
        k.cyl((0.536, 0.420, -0.180), (0.566, 0.420, -0.180), 0.086, 'steel', 20)
        k.sweep([(0.560, 0.420, -0.180), (0.600, 0.430, -0.176), (0.606, 0.560, -0.110), (0.606, 0.740, -0.020)], 0.0175, 'bright', 8)
        k.cyl((0.598, 0.740, -0.020), (0.640, 0.740, -0.020), 0.018, 'bright', 10)
        k.cyl((0.634, 0.740, -0.020), (0.800, 0.740, -0.020), 0.036, 'handle', 14, 0.043)
        k.box(0.440, 0.060, 0.006, -0.200, 0.108, 0.7255, 'brass', 0.0)
        k.text('ADDER  No 3', 0.042, -0.200, 0.108, 0.7292, 'black', 0.0008)


def mug(k, x, z):
    with k.frame(x, 0.0104, z, turn=-0.5):
        k.lathe([(0.0, 0.004), (0.168, 0.0), (0.188, 0.012), (0.196, 0.036), (0.200, 0.386), (0.206, 0.398), (0.200, 0.408), (0.190, 0.400), (0.187, 0.300)],
                0, 0, 0, 'white', 32)
        k.torus(0, 0.400, 0, 0.1985, 0.0085, 'black', 32, 6)
        k.cyl((0, 0.300, 0), (0, 0.302, 0), 0.189, 'coffee', 28)
        k.sweep(curve([(0.190, 0.320, 0), (0.290, 0.334, 0), (0.336, 0.240, 0), (0.300, 0.130, 0), (0.192, 0.098, 0)], 16), 0.0220, 'white', 8)


def bill_spike(k, x, z):
    with k.frame(x, 0.0104, z):
        k.lathe([(0.170, 0.0), (0.178, 0.008), (0.172, 0.026), (0.060, 0.044), (0.030, 0.060), (0.0, 0.062)], 0, 0, 0, 'iron', 26)
        k.cyl((0, 0.050, 0), (0, 0.700, 0), 0.0085, 'bright', 8, 0.0030)
        for i in range(11):
            with k.frame(0, 0.072 + i * 0.024, 0, turn=rng.uniform(0, 6), tilt=rng.uniform(-0.07, 0.07), lean=rng.uniform(-0.07, 0.07)):
                k.box(rng.uniform(0.26, 0.38), 0.0025, rng.uniform(0.18, 0.24), rng.uniform(-0.04, 0.04), 0, 0, ('typed', 'paper', 'typed', 'notes')[i % 4], 0.0)


def ink_pad(k):
    """The stamp's place: see stampRest in spatialAnchors.ts."""
    with k.frame(4.60, 0.0104, -1.06, turn=-0.25):
        k.box(0.820, 0.010, 0.460, 0, 0.005, 0, 'tin', 0.0)
        for s in (-1, 1):
            k.box(0.820, 0.034, 0.012, 0, 0.018, s * 0.226, 'tin', 0.003)
            k.box(0.012, 0.034, 0.460, s * 0.406, 0.018, 0, 'tin', 0.003)
        k.box(0.770, 0.004, 0.410, 0, 0.0105, 0, 'ink', 0.0)
    with k.frame(5.420, 0.0104, 3.420, turn=0.35):
        k.box(0.850, 0.040, 0.490, 0, 0.024, 0, 'black', 0.010)
        k.box(0.560, 0.003, 0.260, 0, 0.0450, 0, 'paper', 0.0)
        k.text('INK  RED', 0.110, 0, 0.0465, 0, 'red', 0.0010, tilt=-UP)


def date_stamp(k, x, z):
    with k.frame(x, 0.0104, z, turn=0.5):
        k.box(0.260, 0.030, 0.130, 0, 0.015, 0, 'ink', 0.0)
        for s in (-1, 1):
            k.box(0.012, 0.150, 0.130, s * 0.124, 0.100, 0, 'steel', 0.003)
        for i in range(6):
            k.cyl((-0.106 + i * 0.036, 0.100, 0), (-0.078 + i * 0.036, 0.100, 0), 0.066, 'rubber', 14)
        k.box(0.262, 0.016, 0.110, 0, 0.180, 0, 'steel', 0.004)
        k.lathe([(0.030, 0.186), (0.026, 0.230), (0.040, 0.300), (0.054, 0.380), (0.050, 0.440), (0.028, 0.474), (0.0004, 0.480)], 0, 0, 0, 'black', 18)


def cables(k):
    # From the clock over the far edge, to wherever the opponent has it plugged in
    k.wire([(0.462, 0.280, -2.590), (0.470, 0.200, -2.730), (0.500, 0.050, -2.860), (0.420, 0.034, -3.080), (0.300, 0.034, -3.400), (0.360, 0.036, -3.720),
            (0.380, 0.010, -3.880), (0.380, -0.300, -3.920)], 0.0300, 'rubber', 8, 36)
    k.wire([(0.656, 0.280, -2.585), (0.690, 0.170, -2.720), (0.740, 0.040, -2.900), (0.640, 0.030, -3.160), (0.560, 0.030, -3.460), (0.600, 0.032, -3.760),
            (0.610, 0.000, -3.880), (0.610, -0.300, -3.915)], 0.0200, 'rubber', 7, 36)
    # From the gauges to the bank
    k.wire([(-1.400, 0.064, 2.810), (-1.560, 0.052, 2.820), (-1.800, 0.034, 2.930), (-2.300, 0.032, 3.060), (-2.900, 0.032, 2.960), (-3.500, 0.032, 2.830),
            (-3.900, 0.037, 2.740), (-4.200, 0.037, 2.560), (-4.330, 0.040, 2.300)], 0.0230, 'rubber', 8, 44)
    for x, z, t in ((-2.300, 3.060, 0.0), (-3.330, 2.866, -0.2)):
        k.box(0.040, 0.030, 0.120, x, 0.024, z, 'steel', 0.004, turn=t)
        for s in (-1, 1):
            k.screw(x, 0.032, z + s * 0.044, 0.011, 'y')


def table(k):
    """Everything on the table that never moves, where it stands in the game."""
    k.node('clutter')
    mat_and_tape(k)
    bundle(k, -6.080, -2.640, 0.10, (0.150, 0.120, 0.090))
    roll(k, -4.560, -2.930, 0.05, 1.180, 0.062, 'blueprint')
    roll(k, -4.480, -2.790, -0.07, 0.860, 0.046, 'paper')
    oil_can(k, -6.330, -1.360)
    pencil_tin(k, -6.380, 0.960)
    key_ring(k, -6.140, 3.040)
    money(k)
    switch_box(k)
    cables(k)
    # Nuts hold the settlement sheet down, bolts the map
    for x in (3.095, 4.025):
        for z in (-1.795, 1.835):
            with k.frame(x, 0.044, z, turn=rng.uniform(0, 1)):
                k.cyl((0, 0, 0), (0, 0.046, 0), 0.074, 'steel', 6)
                k.lathe([(0.0, 0.0465), (0.034, 0.0465), (0.038, 0.0475), (0.036, 0.0490)][::-1], 0, 0, 0, 'coal', 14)
    for x in (-3.660, 3.460):
        for z in (-2.666, 2.466):
            k.cyl((x, 0.036, z), (x, 0.044, z), 0.082, 'steel', 18)
            k.bolt(x, 0.043, z, 0.046, mat='iron', washer=False, h=0.036)
    # The player's right hand (the adding machine was replaced by props_shredder.py)
    mug(k, 6.260, -1.700)
    bill_spike(k, 6.230, 1.560)
    ink_pad(k)
    date_stamp(k, 6.020, 2.560)
    pencil(k, (5.300, 0.0300, 1.300), (5.860, 0.0300, 1.020), 0.0200, 'red')
    for x, z, y, m in ((4.720, 1.560, 0.0104, 'brass'), (4.880, 1.700, 0.0104, 'steel'), (4.735, 1.740, 0.0104, 'brass'), (4.770, 1.650, 0.0224, 'brass'),
                       (5.060, 1.520, 0.0104, 'brass')):
        coin(k, x, z, y, mat=m)
    k.node('unit_socket')
    bezel(k, -0.70)
    k.box(0.180, 0.004, 0.030, -0.70, 0.0885, 3.363, 'dymo', 0.0)
    k.text('U N I T', 0.030, -0.70, 0.0905, 3.363, 'letters', 0.0008, tilt=-UP)


DESK = {'clock': clock_case, 'lamp': work_lamp, 'plate': bank_plate, 'stamp': stamp, 'table': table}
VIEWS = {
    'clock': {'a': ((0.2, 1.5, 3.5), (0.0, 0.52, 0.0), 32), 'b': ((-2.6, 1.5, 2.0), (0.0, 0.50, 0.0), 32), 'c': ((2.5, 1.7, 2.2), (0.0, 0.50, 0.0), 32),
              'd': ((0.0, 3.9, 1.5), (0.0, 0.50, 0.0), 32)},
    'lamp': {'a': ((1.7, 1.9, 4.2), (0.0, 0.98, 0.15), 32), 'b': ((1.0, 1.0, 2.0), (0.0, 1.50, 0.35), 36)},
    'plate': {'a': ((0.0, 2.6, 2.5), (0.0, 0.05, -0.02), 40), 'b': ((-0.5, 1.0, 1.1), (-0.1, 0.05, -0.05), 40)},
    'stamp': {'a': ((-1.0, 1.2, 2.4), (0.0, 0.46, 0.0), 30)},
    'table': {'left': ((-3.0, 4.4, 6.2), (-5.2, 0.0, 1.9), 34), 'keys': ((-4.9, 1.8, 5.0), (-5.0, 0.05, 3.05), 38), 'back': ((-3.4, 2.4, 0.6), (-5.6, 0.1, -2.2), 40),
              'adder': ((4.2, 1.9, 2.9), (5.5, 0.35, 0.2), 38), 'right': ((3.6, 2.6, 5.4), (5.4, 0.1, 2.2), 38), 'box': ((-0.1, 1.6, 4.7), (-0.1, 0.05, 3.2), 36),
              'mug': ((4.6, 1.7, 0.6), (6.0, 0.1, -1.7), 34)},
}
SIGHTS = {
    '': [(0.45, 0.65, 0.60), (-0.45, 0.65, 0.60), (0.0, 1.0, 0.10), (0.0, 0.35, 0.94)],
    'clock': [(0.0, 0.25, 0.97), (-0.70, 0.35, 0.62), (0.70, 0.35, 0.62), (0.0, 0.93, 0.36)],
    'lamp': [(0.35, 0.20, 0.92), (0.10, 0.65, 0.75), (0.80, 0.30, 0.50)],
    'stamp': [(-0.30, 0.30, 0.90), (0.30, 0.30, 0.90), (-0.30, 0.90, 0.30)],
}
