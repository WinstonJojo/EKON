"""
The `dealer` set of build_props.py: an automatic card dealer, made out of whatever the works had lying about. A ratchet
ring on a cast base, a yoke, and in it a feeder that tips: hopper with the deck, two rubber rollers, a tongue.

Pivots follow CardDealer3D.tsx: the head turns round the upright through the base, the feeder tips round AXIS_Y, rollers
and flywheel spin round their own shafts. +z is the way the cards come out.
"""
import math

TAU = 2 * math.pi
RING_Y, AXIS_Y = 0.165, 0.590
LEAN = math.radians(36)
# The deck: cards at two thirds of their size on the table
CARD_W, CARD_L, DECK = 0.726, 1.089, 0.200
MOUTH_Z, MOUTH_Y, ROLLER = 0.405, 0.020, 0.046


def base(k):
    k.node('dealer_base')
    k.lathe([(0.600, 0.0), (0.600, 0.028), (0.586, 0.041), (0.522, 0.047), (0.504, 0.058), (0.500, 0.064)], 0, 0, 0, 'iron', 44)
    k.lathe([(0.500, 0.064), (0.500, 0.116)], 0, 0, 0, 'hazard', 44)
    k.lathe([(0.500, 0.116), (0.512, 0.120), (0.512, 0.130), (0.500, 0.135), (0.0, 0.135)], 0, 0, 0, 'steel', 44)
    for i in range(8):
        a = TAU * (i + 0.5) / 8
        k.bolt(0.556 * math.cos(a), 0.043, 0.556 * math.sin(a), 0.025, mat='steel')
    # The ratchet it turns on
    k.lathe([(0.448, 0.130), (0.448, 0.164), (0.0, 0.164)], 0, 0, 0, 'iron', 40)
    for i in range(48):
        a = TAU * i / 48
        k.box(0.030, 0.030, 0.026, 0.455 * math.cos(a), 0.149, 0.455 * math.sin(a), 'steel', 0.0, turn=-a + 0.32)
    # Bracket of the pawl, a switch box and where the current comes in
    k.box(0.110, 0.050, 0.070, -0.452, 0.160, 0.190, 'black', 0.006, turn=0.40)
    k.box(0.170, 0.090, 0.110, 0.420, 0.092, 0.420, 'grey', 0.008, turn=-0.78)
    with k.frame(0.460, 0.100, 0.460, turn=0.78):
        k.cyl((-0.034, 0.0, 0.0), (-0.034, 0.0, 0.020), 0.021, 'steel', 14)
        k.cyl((-0.034, 0.0, 0.016), (-0.034, 0.0, 0.034), 0.016, 'red', 14, 0.013)
        k.cyl((0.034, 0.0, 0.0), (0.034, 0.0, 0.012), 0.018, 'bright', 6)
        k.cyl((0.034, 0.0, 0.010), (0.034, -0.014, 0.046), 0.0055, 'bright', 8, 0.0085)
    k.cyl((0.0, 0.078, -0.500), (0.0, 0.078, -0.585), 0.040, 'black', 16, 0.030)
    k.wire([(0.0, 0.078, -0.560), (0.010, 0.066, -0.640), (0.024, 0.030, -0.690), (0.034, -0.060, -0.712), (0.034, -0.320, -0.716)], 0.024, 'rubber', 8, 22)


def pawl(k):
    k.node('dealer_pawl', (-0.452, 0.190, 0.190))
    with k.frame(-0.452, 0.190, 0.190, turn=0.40):
        k.cyl((0, -0.010, 0), (0, 0.030, 0), 0.022, 'brass', 12)
        k.box(0.128, 0.016, 0.026, 0.046, 0.004, 0.006, 'bright', 0.003, turn=-0.28)


def head(k):
    """Turntable, yoke and the motor between its cheeks."""
    k.node('dealer_head', (0.0, RING_Y, 0.0))
    k.lathe([(0.420, 0.166), (0.420, 0.194), (0.408, 0.204), (0.0, 0.204)], 0, 0, 0, 'steel', 40)
    k.box(1.120, 0.034, 0.520, 0, 0.220, 0, 'olive', 0.007)
    cheek = [(-0.250, 0.236), (0.250, 0.236), (0.205, 0.410), (0.112, 0.640), (0.066, 0.684), (-0.066, 0.684), (-0.112, 0.640), (-0.205, 0.410)]
    for s in (-1, 1):
        k.extrude(cheek, s * 0.5450 - 0.0175, s * 0.5450 + 0.0175, 'olive', 0.006)
        x = s * 0.5635
        # Flanged edge, a lightening hole, the trunnion's bearing
        k.cyl((x - s * 0.002, 0.385, 0), (x + s * 0.003, 0.385, 0), 0.090, 'steel', 24)
        k.cyl((x, 0.385, 0), (x + s * 0.0045, 0.385, 0), 0.074, 'coal', 24)
        k.cyl((x - s * 0.030, AXIS_Y, 0), (x + s * 0.026, AXIS_Y, 0), 0.066, 'steel', 22)
        k.cyl((x + s * 0.020, AXIS_Y, 0), (x + s * 0.040, AXIS_Y, 0), 0.032, 'brass', 6)
        for i in range(4):
            a = TAU * (i + 0.5) / 4
            k.bolt(x, AXIS_Y + 0.088 * math.sin(a) * 0.7, 0.088 * math.cos(a) * 0.86, 0.0085, 'x' if s > 0 else '-x')
        for z in (-0.180, 0.180):
            k.box(0.070, 0.090, 0.012, s * 0.500, 0.276, z, 'steel', 0.003)
            k.bolt(s * 0.490, 0.300, z + 0.006, 0.011, 'z')
            k.bolt(s * 0.490, 0.258, z + 0.006, 0.011, 'z')
    # Drive motor across the yoke: ribbed can, end bells, terminal box
    my, mz = 0.345, -0.030
    k.cyl((-0.250, my, mz), (0.250, my, mz), 0.094, 'black', 26)
    for i in range(9):
        x = -0.176 + i * 0.044
        k.cyl((x - 0.006, my, mz), (x + 0.006, my, mz), 0.106, 'iron', 26)
    for s in (-1, 1):
        k.cyl((s * 0.244, my, mz), (s * 0.296, my, mz), 0.100, 'steel', 26, 0.074)
        k.cyl((s * 0.290, my, mz), (s * 0.420, my, mz), 0.016, 'bright', 10)
    k.box(0.170, 0.050, 0.090, 0.050, my + 0.112, mz + 0.030, 'grey', 0.006, tilt=0.35)
    k.box(0.220, 0.070, 0.004, -0.040, my - 0.004, mz + 0.1075, 'brass', 0.0)
    k.text('0.5 HP  60 C/MIN', 0.022, -0.040, my - 0.003, mz + 0.1100, 'black', 0.0006)
    # Pulley and belt up to the feeder
    k.cyl((0.392, my, mz), (0.424, my, mz), 0.050, 'steel', 20)
    # On the edge that faces the players
    k.box(0.900, 0.070, 0.008, 0, 0.222, 0.262, 'marking', 0.002)
    k.text('KEEP HANDS CLEAR', 0.052, 0, 0.222, 0.2665, 'black', 0.0010)
    for s in (-1, 1):
        k.screw(s * 0.430, 0.222, 0.2660, 0.010)
    # Beacon on the right cheek, in its cage
    bx, by = 0.545, 0.684
    k.cyl((bx, by, 0), (bx, by + 0.026, 0), 0.052, 'black', 18, 0.048)
    for i in range(4):
        a = TAU * (i + 0.5) / 4
        c, s = math.cos(a), math.sin(a)
        k.sweep([(bx + 0.050 * c, by + 0.020, 0.050 * s), (bx + 0.052 * c, by + 0.080, 0.052 * s), (bx + 0.034 * c, by + 0.122, 0.034 * s), (bx, by + 0.136, 0)], 0.0042, 'steel', 5)
    k.torus(bx, by + 0.070, 0, 0.0525, 0.0040, 'steel', 18, 5)


def lamp(k):
    k.node('dealer_lamp', (0.545, 0.710, 0.0), live=True)
    k.lathe([(0.0380, 0.708), (0.0380, 0.760), (0.0320, 0.786), (0.0180, 0.802), (0.0, 0.806)], 0.545, 0, 0, 'live_red', 16)


def wheel(k):
    """Flywheel on the far end of the trunnion."""
    x = -0.640
    k.node('dealer_wheel', (x, AXIS_Y, 0.0))
    k.torus(x, AXIS_Y, 0, 0.178, 0.019, 'iron', 34, 8, axis='x')
    k.cyl((x - 0.030, AXIS_Y, 0), (x + 0.050, AXIS_Y, 0), 0.040, 'steel', 16)
    k.cyl((x - 0.042, AXIS_Y, 0), (x - 0.028, AXIS_Y, 0), 0.019, 'brass', 6)
    for i in range(5):
        a = TAU * i / 5
        k.sweep([(x, AXIS_Y + 0.030 * math.cos(a), 0.030 * math.sin(a)), (x, AXIS_Y + 0.170 * math.cos(a + 0.22), 0.170 * math.sin(a + 0.22))], 0.0125, 'iron', 7)
    k.cyl((x - 0.020, AXIS_Y + 0.178, 0), (x - 0.098, AXIS_Y + 0.178, 0), 0.015, 'handle', 12, 0.020)


def feeder(k):
    k.node('dealer_feeder', (0.0, AXIS_Y, 0.0))
    with k.frame(0, AXIS_Y, 0):
        # Body: flat floor, blunt nose, the roof open towards the hopper
        side = [(-0.330, -0.100), (0.330, -0.100), (0.356, -0.074), (0.356, 0.092), (0.300, 0.150), (0.120, 0.170), (-0.180, 0.235), (-0.330, 0.150)]
        for s in (-1, 1):
            k.extrude(side, s * 0.4550 - 0.012, s * 0.4550 + 0.012, 'olive', 0.004)
        k.box(0.900, 0.016, 0.660, 0, -0.094, 0, 'olive', 0.003)
        k.box(0.900, 0.230, 0.014, 0, 0.022, -0.326, 'olive', 0.003)
        k.box(0.900, 0.012, 0.440, 0, 0.140, -0.100, 'coal', 0.0, tilt=0.20)
        # Nose: sheet above and below the slot, brass lips
        k.box(0.898, 0.044, 0.018, 0, -0.056, 0.350, 'black', 0.003)
        k.box(0.898, 0.092, 0.018, 0, 0.100, 0.338, 'black', 0.003, tilt=-0.42)
        k.box(0.880, 0.090, 0.004, 0, 0.018, 0.300, 'coal', 0.0)
        k.box(0.830, 0.012, 0.040, 0, -0.030, 0.362, 'brass', 0.003)
        k.box(0.830, 0.012, 0.040, 0, 0.062, 0.360, 'brass', 0.003)
        # Brackets that hold the rollers in front of the slot
        for s in (-1, 1):
            k.extrude([(0.300, -0.092), (0.420, -0.092), (0.462, -0.050), (0.462, 0.092), (0.426, 0.120), (0.300, 0.120)], s * 0.4350 - 0.008, s * 0.4350 + 0.008, 'steel', 0.002)
            for y in (MOUTH_Y - 0.055, MOUTH_Y + 0.053):
                k.cyl((s * 0.440, y, MOUTH_Z), (s * 0.462, y, MOUTH_Z), 0.024, 'brass', 12)
        # The tongue that lays the cards on the table
        k.box(0.800, 0.010, 0.150, 0, -0.082, 0.462, 'bright', 0.002, tilt=0.16)
        for s in (-1, 1):
            k.box(0.010, 0.034, 0.150, s * 0.400, -0.070, 0.462, 'bright', 0.002, tilt=0.16)
        # Gears on the right: from the belt to both rollers
        for y, z, r, n in ((0.044, 0.205, 0.088, 18), (MOUTH_Y - 0.055, MOUTH_Z, 0.050, 11), (MOUTH_Y + 0.053, MOUTH_Z, 0.050, 11)):
            gear(k, 0.486, y, z, r, n)
        k.cyl((0.480, -0.030, -0.140), (0.500, -0.030, -0.140), 0.070, 'steel', 22)
        k.torus(0.500, -0.030, -0.140, 0.074, 0.0085, 'rubber', 28, 6, axis='x')
        # Hopper: two channels leaning back, a sheet behind the deck, straps across
        with k.frame(0, 0.060, 0.155, tilt=-LEAN):
            top = CARD_L * 0.86
            for s in (-1, 1):
                x = s * (CARD_W / 2 + 0.022)
                k.box(0.016, top, DECK + 0.090, x, top / 2, -DECK / 2 - 0.018, 'grey', 0.003)
                k.box(0.056, top, 0.012, x - s * 0.018, top / 2, 0.026, 'steel', 0.003)
                for y in (0.180, 0.420, 0.660, 0.880):
                    k.screw(x - s * 0.018, y, 0.032, 0.0090)
                k.box(0.012, 0.150, DECK + 0.060, x + s * 0.012, top - 0.075, -DECK / 2 - 0.018, 'hazard', 0.002)
            k.box(CARD_W + 0.050, top + 0.040, 0.014, 0, top / 2 + 0.020, -DECK - 0.070, 'grey', 0.003)
            k.box(CARD_W + 0.066, 0.250, 0.014, 0, 0.115, 0.034, 'black', 0.004)
            k.box(CARD_W + 0.066, 0.016, 0.026, 0, 0.243, 0.036, 'steel', 0.003)
            for x in (-0.355, 0.355):
                k.bolt(x, 0.212, 0.041, 0.0125, 'z')
            # Name plate, and a window for the counter
            k.box(0.350, 0.074, 0.005, -0.150, 0.150, 0.0425, 'cream', 0.0)
            k.text('AUTO  DEALER', 0.035, -0.150, 0.163, 0.0455, 'black', 0.0007)
            k.box(0.300, 0.004, 0.002, -0.150, 0.141, 0.0455, 'black', 0.0)
            k.text('PATENT No 7', 0.017, -0.150, 0.127, 0.0455, 'black', 0.0006)
            for x in (-0.313, 0.013):
                k.screw(x, 0.150, 0.0445, 0.0065)
            k.box(0.222, 0.100, 0.012, 0.200, 0.150, 0.045, 'steel', 0.003)
            k.box(0.186, 0.066, 0.004, 0.200, 0.150, 0.0505, 'coal', 0.0)
            # Pressure plate and its spring, pushing the deck to the front
            k.box(CARD_W * 0.94, CARD_L * 0.80, 0.018, 0, CARD_L * 0.42, -DECK - 0.014, 'iron', 0.004)
            k.sweep([(0.040 * math.cos(t), 0.500 + 0.040 * math.sin(t), -DECK - 0.066 + 0.042 * t / (TAU * 4)) for t in (TAU * 4 * i / 44 for i in range(45))], 0.005, 'bright', 5)


def gear(k, x, y, z, r, teeth):
    k.cyl((x - 0.012, y, z), (x + 0.012, y, z), r, 'steel', 26)
    k.cyl((x + 0.010, y, z), (x + 0.018, y, z), r * 0.42, 'brass', 12)
    for i in range(teeth):
        a = TAU * i / teeth
        with k.frame(x, y + r * 1.04 * math.sin(a), z + r * 1.04 * math.cos(a), tilt=-a):
            k.box(0.022, r * 0.17, r * 0.24, 0, 0, 0, 'steel', 0.0)


def roller(k, name, y):
    k.node(name, (0.0, AXIS_Y + y, MOUTH_Z))
    with k.frame(0, AXIS_Y + y, MOUTH_Z):
        k.cyl((-0.436, 0, 0), (0.436, 0, 0), 0.013, 'bright', 10)
        for x in (-0.270, 0.0, 0.270):
            k.cyl((x - 0.076, 0, 0), (x + 0.076, 0, 0), ROLLER, 'rubber', 18)
            # Grooves, so that one sees it turn
            for i in range(6):
                a = TAU * i / 6
                k.box(0.150, 0.010, 0.010, x, ROLLER * math.sin(a), ROLLER * math.cos(a), 'tape', 0.0, tilt=-a)
            for s in (-1, 1):
                k.cyl((x + s * 0.076, 0, 0), (x + s * 0.082, 0, 0), 0.030, 'steel', 14)


def deck(k):
    """Edges of the cards; their backs and the counter are the game's."""
    k.node('dealer_deck', (0.0, AXIS_Y, 0.0))
    with k.frame(0, AXIS_Y, 0):
        with k.frame(0, 0.060, 0.155, tilt=-LEAN):
            for i in range(11):
                z = -DECK * (i + 0.5) / 11
                k.box(CARD_W * (1 - 0.004 * ((i * 7) % 3)), CARD_L, DECK / 11 * 0.86, 0.0018 * (((i * 5) % 7) - 3), CARD_L / 2 + 0.0016 * (((i * 3) % 5) - 2), z, 'paper', 0.0)
    k.node('dealer_deck_face', (0.0, AXIS_Y, 0.0), live=True)
    with k.frame(0, AXIS_Y, 0):
        with k.frame(0, 0.060, 0.155, tilt=-LEAN):
            w = CARD_W / 2
            k.screen([(-w, 0, 0.0015), (w, 0, 0.0015), (w, CARD_L, 0.0015), (-w, CARD_L, 0.0015)])
    k.node('dealer_counter', (0.0, AXIS_Y, 0.0), live=True)
    with k.frame(0, AXIS_Y, 0):
        with k.frame(0, 0.060, 0.155, tilt=-LEAN):
            k.screen([(0.110, 0.119, 0.0532), (0.290, 0.119, 0.0532), (0.290, 0.181, 0.0532), (0.110, 0.181, 0.0532)])


def dealer(k):
    base(k)
    pawl(k)
    head(k)
    lamp(k)
    wheel(k)
    feeder(k)
    roller(k, 'dealer_roller_low', MOUTH_Y - 0.055)
    roller(k, 'dealer_roller_top', MOUTH_Y + 0.053)
    deck(k)


DEALER = {'dealer': dealer}
VIEWS = {'dealer': {
    'a': ((0.9, 1.6, 3.7), (0.0, 0.72, 0.0), 30), 'b': ((-2.6, 1.7, 2.6), (0.0, 0.70, 0.0), 30),
    'c': ((3.0, 1.5, 1.8), (0.0, 0.70, 0.0), 30), 'd': ((0.35, 1.1, 1.75), (0.0, 0.58, 0.20), 34),
}}
SIGHTS = {'': [(0.25, 0.35, 0.90), (-0.60, 0.35, 0.72), (0.65, 0.35, 0.65), (0.0, 0.85, 0.50)]}
