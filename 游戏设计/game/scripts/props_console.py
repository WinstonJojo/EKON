"""
The `console` set of build_props.py: the knife switch that settles a turn, and the enamel tag that hangs on the clock.

Pivots follow SettleConsole3D.tsx. The lever is built closed, lying down the slope; the game stands it up.
"""
import math

TAU = 2 * math.pi
UP = math.pi / 2
# The sloping face: its middle, and how far it leans back from upright
FACE_Y, FACE_Z = 0.330, 0.140
LEAN = math.radians(63.43)
SWITCH_X = 0.230
HINGE, CONTACT, LIFT = 0.215, -0.150, 0.062


def body(k):
    k.node('console_body')
    k.box(1.420, 0.030, 0.960, 0, 0.022, 0.010, 'iron', 0.006)
    for x in (-0.640, 0.640):
        for z in (-0.400, 0.420):
            k.bolt(x, 0.036, z, 0.026, mat='steel')
    # Case: folded sheet, end plates standing proud
    k.extrude([(-0.430, 0.036), (0.440, 0.036), (0.440, 0.180), (-0.160, 0.480), (-0.430, 0.480)], -0.630, 0.630, 'olive', 0.010)
    for s in (-1, 1):
        k.extrude([(-0.446, 0.032), (0.456, 0.032), (0.456, 0.190), (-0.156, 0.498), (-0.446, 0.498)], s * 0.628, s * 0.650, 'olive', 0.006)
    for z in (-0.340, -0.200):
        for x in (-0.560, 0.560):
            k.bolt(x, 0.481, z, 0.018)
    # Lip towards the player: hazard paint
    k.box(1.240, 0.104, 0.006, 0, 0.108, 0.443, 'hazard', 0.0)
    for x in (-0.590, 0.590):
        k.screw(x, 0.108, 0.4455, 0.016)
    with k.frame(0, FACE_Y, FACE_Z, tilt=-LEAN):
        # Left: a plate for the four lamps
        k.box(0.560, 0.560, 0.016, -0.330, 0.0, 0.008, 'black', 0.005)
        for x in (-0.585, -0.075):
            for y in (-0.254, 0.254):
                k.screw(x, y, 0.016, 0.014)
        for x, y in ((-0.500, 0.120), (-0.500, -0.090), (-0.330, -0.090), (-0.160, -0.090)):
            k.torus(x, y, 0.022, 0.070, 0.014, 'steel', 22, 6, 'z')
            k.cyl((x, y, 0.010), (x, y, 0.022), 0.066, 'coal', 18)
        # Right: slate for the switch in a frame of worn hazard paint
        k.box(0.530, 0.590, 0.014, SWITCH_X + 0.004, 0.0, 0.007, 'hazard', 0.004)
        k.box(0.440, 0.500, 0.026, SWITCH_X + 0.004, 0.0, 0.014, 'bakelite', 0.006)
        for s in (-1, 1):
            x = SWITCH_X + s * 0.120
            # Hinge jaws above, spring contacts below, bus bars to the terminals
            for d in (-0.022, 0.022):
                k.box(0.009, 0.078, 0.094, x + d, HINGE, 0.070, 'brass', 0.002)
                k.box(0.009, 0.090, 0.078, x + d, CONTACT, 0.062, 'brass', 0.002, turn=0)
            k.box(0.066, 0.100, 0.014, x, HINGE, 0.032, 'brass', 0.003)
            k.box(0.066, 0.112, 0.014, x, CONTACT, 0.032, 'brass', 0.003)
            k.cyl((x - 0.040, HINGE, LIFT), (x + 0.040, HINGE, LIFT), 0.013, 'bright', 10)
            k.bolt(x, HINGE + 0.058, 0.028, 0.017, 'z', 'bright')
            k.bolt(x, CONTACT - 0.066, 0.028, 0.017, 'z', 'bright')
        # Warning lamp, top right
        k.torus(0.560, 0.200, 0.020, 0.052, 0.012, 'steel', 20, 6, 'z')
        k.cyl((0.560, 0.200, 0.0), (0.560, 0.200, 0.020), 0.048, 'coal', 16)
        k.box(0.094, 0.150, 0.004, 0.562, -0.040, 0.002, 'cream', 0.0)
        k.text('500', 0.044, 0.562, -0.012, 0.0045, 'black', 0.0006)
        k.text('VOLT', 0.028, 0.562, -0.064, 0.0045, 'black', 0.0006)
        for y in (0.020, -0.100):
            k.screw(0.562, y, 0.004, 0.0065)
    # Sign behind the lamps, on two posts
    for x in (-0.560, -0.120):
        k.box(0.026, 0.300, 0.014, x, 0.560, -0.300, 'steel', 0.002)
        k.bolt(x, 0.500, -0.292, 0.012, 'z')
        k.bolt(x, 0.690, -0.292, 0.012, 'z')
    with k.frame(-0.340, 0.655, -0.284, tilt=-0.16):
        k.box(0.620, 0.270, 0.014, 0, 0, 0, 'cream', 0.005)
    # Cable out of the back
    k.cyl((0.420, 0.170, -0.440), (0.420, 0.170, -0.520), 0.046, 'black', 14, 0.036)
    k.wire([(0.420, 0.170, -0.500), (0.440, 0.120, -0.600), (0.560, 0.040, -0.680), (0.800, 0.030, -0.700), (1.200, 0.030, -0.560), (1.700, 0.030, -0.600), (2.600, 0.030, -0.900),
            (3.420, 0.034, -1.330), (3.560, 0.010, -1.390), (3.590, -0.300, -1.400)], 0.027, 'rubber', 8, 48)


def lever(k):
    """Two copper blades, a fibre bar across them, and a grip as thick as a fist."""
    c, s = math.cos(LEAN), math.sin(LEAN)

    def world(y, z):
        return FACE_Y + y * c + z * s, FACE_Z - y * s + z * c
    py, pz = world(HINGE, LIFT)
    k.node('console_lever', (SWITCH_X, py, pz))
    with k.frame(0, FACE_Y, FACE_Z, tilt=-LEAN):
        end = CONTACT - 0.080
        for d in (-1, 1):
            x = SWITCH_X + d * 0.120
            k.box(0.020, HINGE - end + 0.050, 0.046, x, (HINGE + end) / 2 + 0.010, LIFT, 'bright', 0.004)
            k.cyl((x - 0.018, HINGE, LIFT), (x + 0.018, HINGE, LIFT), 0.032, 'bright', 14)
        k.box(0.330, 0.056, 0.060, SWITCH_X, end - 0.006, LIFT, 'bakelite', 0.010)
        for d in (-1, 1):
            k.bolt(SWITCH_X + d * 0.120, end - 0.006, LIFT + 0.030, 0.013, 'z', 'brass')
        # Stem and grip carry on past the bar
        k.cyl((SWITCH_X, end - 0.020, LIFT), (SWITCH_X, end - 0.110, LIFT), 0.021, 'bright', 14)
        with k.frame(SWITCH_X, end - 0.090, LIFT, tilt=math.pi):
            k.lathe([(0.0, 0.0), (0.040, 0.0), (0.050, 0.014), (0.044, 0.040), (0.040, 0.090), (0.047, 0.150), (0.060, 0.200), (0.066, 0.238), (0.056, 0.276), (0.030, 0.300), (0.0, 0.306)],
                    0, 0, 0, 'red', 22)


def screens(k):
    """What the game writes and lights itself."""
    with k.frame(0, FACE_Y, FACE_Z, tilt=-LEAN):
        k.node('console_labels', live=True)
        k.screen([(-0.420, 0.060, 0.0172), (-0.070, 0.060, 0.0172), (-0.070, 0.180, 0.0172), (-0.420, 0.180, 0.0172)])
        k.node('console_policy', live=True)
        k.screen([(-0.580, -0.246, 0.0172), (-0.080, -0.246, 0.0172), (-0.080, -0.176, 0.0172), (-0.580, -0.176, 0.0172)])
    k.node('console_sign', live=True)
    with k.frame(-0.340, 0.655, -0.284, tilt=-0.16):
        k.screen([(-0.300, -0.125, 0.0078), (0.300, -0.125, 0.0078), (0.300, 0.125, 0.0078), (-0.300, 0.125, 0.0078)])


def console(k):
    body(k)
    lever(k)
    screens(k)


def tag(k):
    """An enamel price tag on a wire clip, its foot at the origin."""
    k.node('tag_body')
    k.box(0.400, 0.250, 0.014, 0, 0.165, 0, 'white', 0.005)
    for x in (-0.140, 0.140):
        k.sweep([(x, 0.0, 0.030), (x, 0.0, -0.030), (x, 0.030, -0.014), (x, 0.160, -0.012)], 0.0075, 'steel', 6)
    for x in (-0.175, 0.175):
        k.screw(x, 0.268, 0.007, 0.010)
    k.node('tag_face', live=True)
    k.screen([(-0.190, 0.046, 0.0076), (0.190, 0.046, 0.0076), (0.190, 0.284, 0.0076), (-0.190, 0.284, 0.0076)])


CONSOLE = {'console': console, 'tag': tag}
VIEWS = {'console': {
    'a': ((-1.2, 2.0, 3.3), (0.0, 0.34, 0.0), 26), 'b': ((1.9, 1.5, 2.6), (0.0, 0.34, 0.0), 28), 'c': ((-0.1, 1.5, 1.5), (0.0, 0.34, 0.05), 40)},
    'tag': {'a': ((0.2, 0.4, 1.4), (0.0, 0.15, 0.0), 24)}}
SIGHTS = {'': [(-0.55, 0.45, 0.80), (0.35, 0.50, 0.80), (0.0, 0.90, 0.45)]}
