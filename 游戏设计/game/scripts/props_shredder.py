"""
The `shredder` set of build_props.py: an irreversible desktop card shredder (V6.1) that replaces the old adding machine
on the player's right wing (`ANCHOR_POSITIONS.shredder` in src/scene/spatialAnchors.ts).

Matches the exact battered mid-century central-bank apparatus language of the three gauges (`props_statues.*`), the auto
card dealer (`props_dealer.*`), the enemy clock (`props_desk.*`) and the settle console (`props_console.*`):
  - Heavy cast-iron base skid with weathered yellow-black hazard stripes on 4 rubber feet
  - Welded steel wire-mesh catch basket (echoing the FS gold vault cage) packed with curled shredded card strips
  - Folded chipped olive-drab sheet-steel upper cutter head with sloped top deck & clean bolted end cheeks
  - Top-left caged crimson warning beacon, top-center slanted brushed-steel card-feed hopper (`KEEP HANDS CLEAR`)
    housing twin counter-rotating serrated steel rotary cutter shafts
  - Recessed inward-facing coaxial electric drive motor embedded inside the right upper frame, directly driving the
    cutter shaft along -X, with a flush circular ventilated cast-iron end-bell & rear rubber power cord on the right cheek
  - Clean low-profile bolted cast-iron shaft bearing cap + louvers + brass `No 46` serial plate on the left cheek
  - Recessed matte-black front instrument bezel with riveted raw-metal `SHREDDER` nameplate and live `hand / limit`
    mechanical rolling-drum counter window (`shredder_counter`)

Pivots follow Shredder3D.tsx:
  - `shredder_roller_front` / `shredder_roller_back` rotate around X on their own shaft axes
  - `shredder_lamp` glows and pulses inside the top-left wire cage
  - `shredder_counter` renders the live `XX / 10` mechanical drum readout
  - `shredder_scraps` sits inside the wire-mesh basket and rises/jostles slightly as cards are shredded
"""
import math
import random

from prop_kit import curve

TAU = 2 * math.pi
UP = math.pi / 2

# Key shared layout coordinates (also mirrored in src/scene/Shredder3D.tsx)
# Width ~1.25 (-0.625..+0.625), Depth ~0.92 (-0.46..+0.46), Height ~1.03 (beacon top)
BODY_HALF_X = 0.605
CHEEK_OUT_X = 0.628
Z_BACK = -0.440
Z_FRONT = 0.440
Z_SLOPE = -0.020
Y_HEAD_BOT = 0.485
Y_ROOF_BACK = 0.875
Y_ROOF_FRONT = 0.755

# Twin counter-rotating cutter shafts (inside center throat x in [-0.30, +0.30], z in [-0.12, +0.20])
ROLLER_Y = 0.778
ROLLER_FRONT_Z = 0.088
ROLLER_BACK_Z = -0.008
MOTOR_Y = 0.695
MOTOR_Z = 0.030

# Top-left caged warning beacon
BEACON_X = -0.468
BEACON_Y = 0.842
BEACON_Z = 0.285


def roof_y(z):
    """Height of the sloped top deck at a given z."""
    if z <= Z_SLOPE:
        return Y_ROOF_BACK
    t = (z - Z_SLOPE) / (Z_FRONT - Z_SLOPE)
    return Y_ROOF_BACK + (Y_ROOF_FRONT - Y_ROOF_BACK) * t


def louvres(k, side, x, y, z, count, step, length, mat='olive'):
    """Pressed cooling slots in a side wall; `side` (+1 / -1) is the outward normal along x."""
    for i in range(count):
        k.box(0.004, step * 0.56, length, x, y + i * step, z, 'black', 0.0)
        k.box(0.018, 0.005, length, x + side * 0.008, y + i * step + step * 0.25, z, mat, 0.0, lean=side * 0.72)


def _side_profile(inset=0.0):
    """(z, y) counter-clockwise outline of the upper cutter head viewed from +x."""
    zb = Z_BACK + inset
    zf = Z_FRONT - inset
    yb = Y_HEAD_BOT + inset * 0.5
    yt = Y_ROOF_BACK - inset
    yf = Y_ROOF_FRONT - inset
    return [
        (zb, yb),
        (zf, yb),
        (zf, yf),
        (zf - 0.025, yf + 0.012),
        (Z_SLOPE, yt),
        (zb + 0.028, yt),
        (zb, yt - 0.028),
    ]


def body(k):
    """Static frame, hazard skid, wire-mesh basket, cutter head, recessed inward right motor & front panel."""
    k.node('shredder_body')

    # ------------------------------------------------------------------ 1. Rubber feet & hazard base skid (y: 0..0.145)
    for x in (-0.545, 0.545):
        for z in (-0.370, 0.370):
            k.lathe(
                [(0.0, 0.0), (0.066, 0.0), (0.072, 0.010), (0.062, 0.032), (0.056, 0.038), (0.0, 0.038)],
                x, 0.0, z, 'rubber', 14,
            )
    # Lower cast-iron skid plate + flange bolts
    k.box(1.300, 0.030, 0.950, 0.0, 0.051, 0.0, 'iron', 0.007)
    for sx in (-1, 1):
        for sz in (-1, 1):
            k.bolt(sx * 0.608, 0.066, sz * 0.432, 0.016, 'y', 'steel')
    # Recessed weathered yellow-and-black diagonal hazard stripe band (front/back use procedural `hazard`;
    # left/right cheeks get matching yellow base + angled dark hazard bars so every view has crisp diagonal stripes!)
    k.box(1.246, 0.062, 0.896, 0.0, 0.095, 0.0, 'hazard', 0.004)
    for sx in (-1, 1):
        k.box(0.004, 0.058, 0.888, sx * 0.624, 0.095, 0.0, 'marking', 0.0)
        for i in range(7):
            zc = -0.375 + i * 0.125
            # Clipped parallelogram stripe in (z, y) extruded cleanly on the side skirt
            stripe = [
                (max(-0.440, zc - 0.032), 0.066),
                (min(0.440, zc + 0.028), 0.066),
                (min(0.440, zc + 0.072), 0.124),
                (max(-0.440, zc + 0.012), 0.124),
            ]
            k.extrude(stripe, sx * 0.625, sx * 0.6275, 'black')
    # Upper cast-iron / steel collar rim of the skid
    k.box(1.278, 0.024, 0.928, 0.0, 0.135, 0.0, 'iron', 0.005)
    for x in (-0.42, 0.0, 0.42):
        k.screw(x, 0.135, 0.464, 0.0095, 'z')

    # ------------------------------------------------------------------ 2. Lower cage frame & wire-mesh catch bin (y: 0.145..0.485)
    # Dark steel floor tray & solid rear wall
    k.box(1.200, 0.018, 0.850, 0.0, 0.154, 0.0, 'iron', 0.003)
    k.box(1.190, 0.335, 0.020, 0.0, 0.318, -0.432, 'iron', 0.003)

    # Four sturdy corner angle-iron posts with rivets
    for sx in (-1, 1):
        for sz in (-1, 1):
            px, pz = sx * 0.592, sz * 0.428
            k.box(0.066, 0.342, 0.020, px - sx * 0.022, 0.316, pz, 'olive', 0.003)
            k.box(0.020, 0.342, 0.066, px, 0.316, pz - sz * 0.022, 'olive', 0.003)
            for y in (0.182, 0.448):
                k.bolt(px - sx * 0.024, y, pz + sz * 0.010, 0.011, 'z' if sz > 0 else '-z', washer=False)
                k.bolt(px + sx * 0.010, y, pz - sz * 0.024, 0.011, 'x' if sx > 0 else '-x', washer=False)

    # Removable welded steel wire-mesh catch basket (matching FS gold bullion cage!)
    bx, bz, by0, by1 = 0.535, 0.398, 0.168, 0.466
    for y, h in ((by0, 0.024), (by1, 0.020)):
        k.box(2 * bx + 0.018, h, 0.018, 0.0, y, bz, 'steel', 0.003)
        for sx in (-1, 1):
            k.box(0.018, h, 2 * bz, sx * bx, y, 0.0, 'steel', 0.003)
    for sx in (-1, 1):
        for sz in (-1, 1):
            k.box(0.018, by1 - by0, 0.018, sx * bx, (by0 + by1) / 2, sz * bz, 'steel', 0.003)

    # Welded steel wire mesh: front, left, right
    wr = 0.0058
    with k.scaled_texel(0.45):
        for i in range(1, 17):
            x = -bx + 2 * bx * i / 17
            k.cyl((x, by0 + 0.010, bz), (x, by1 - 0.008, bz), wr, 'steel', 4, caps=False)
        for i in range(1, 11):
            z = -bz + 2 * bz * i / 11
            for sx in (-1, 1):
                k.cyl((sx * bx, by0 + 0.010, z), (sx * bx, by1 - 0.008, z), wr, 'steel', 4, caps=False)
        for i in range(1, 6):
            y = by0 + (by1 - by0) * i / 6
            k.cyl((-bx, y, bz + 0.006), (bx, y, bz + 0.006), wr, 'steel', 4, caps=False)
            for sx in (-1, 1):
                k.cyl((sx * (bx + 0.006), y, -bz), (sx * (bx + 0.006), y, bz), wr, 'steel', 4, caps=False)

    # Horizontal U-shaped raw-steel pull handle centered on the front of the wire basket
    hy = 0.308
    for sx in (-1, 1):
        k.box(0.036, 0.050, 0.016, sx * 0.145, hy, bz + 0.012, 'steel', 0.003)
        k.screw(sx * 0.145, hy + 0.014, bz + 0.020, 0.006, 'z')
        k.screw(sx * 0.145, hy - 0.014, bz + 0.020, 0.006, 'z')
    k.sweep(
        curve([
            (-0.145, hy, bz + 0.016),
            (-0.145, hy, bz + 0.088),
            (-0.125, hy, bz + 0.106),
            (0.125, hy, bz + 0.106),
            (0.145, hy, bz + 0.088),
            (0.145, hy, bz + 0.016),
        ], 20),
        0.013, 'bright', 8,
    )

    # ------------------------------------------------------------------ 3. Upper olive sheet-steel cutter head (y: 0.485..0.875)
    # 3a. Front fascia wall (z: +0.205..+0.440, full width)
    front_prof = [
        (0.205, Y_HEAD_BOT),
        (Z_FRONT, Y_HEAD_BOT),
        (Z_FRONT, Y_ROOF_FRONT),
        (Z_FRONT - 0.024, Y_ROOF_FRONT + 0.012),
        (0.205, roof_y(0.205)),
    ]
    k.extrude(front_prof, -BODY_HALF_X, BODY_HALF_X, 'olive', 0.010)

    # 3b. Rear housing block (z: -0.440..-0.125, full width)
    rear_prof = [
        (Z_BACK, Y_HEAD_BOT),
        (-0.125, Y_HEAD_BOT),
        (-0.125, Y_ROOF_BACK),
        (Z_BACK + 0.026, Y_ROOF_BACK),
        (Z_BACK, Y_ROOF_BACK - 0.026),
    ]
    k.extrude(rear_prof, -BODY_HALF_X, BODY_HALF_X, 'olive', 0.010)

    # 3c. Left wing body flanking the cutter throat (x: -0.605..-0.315, z: -0.130..+0.210)
    mid_prof = [
        (-0.130, Y_HEAD_BOT),
        (0.210, Y_HEAD_BOT),
        (0.210, roof_y(0.210)),
        (Z_SLOPE, Y_ROOF_BACK),
        (-0.130, Y_ROOF_BACK),
    ]
    k.extrude(mid_prof, -BODY_HALF_X, -0.315, 'olive', 0.008)

    # 3d. Internal bulkhead between cutter throat and right inward motor bay (x: +0.315..+0.352)
    k.extrude(mid_prof, 0.315, 0.352, 'olive', 0.006)
    # Dark cast-iron cradle bed beneath the recessed motor bay
    k.box(0.255, 0.092, 0.345, 0.480, Y_HEAD_BOT + 0.046, 0.040, 'iron', 0.004)
    # Dark interior chute lining inside the cutter throat (leaves open drop slit straight into the catch basket)
    k.box(0.012, 0.285, 0.320, -0.310, 0.640, 0.040, 'coal', 0.0)
    k.box(0.012, 0.285, 0.320, 0.310, 0.640, 0.040, 'coal', 0.0)
    k.box(0.620, 0.240, 0.012, 0.0, 0.650, -0.118, 'coal', 0.0)
    k.box(0.620, 0.240, 0.012, 0.0, 0.630, 0.198, 'coal', 0.0)
    # Lower steel discharge baffle plates narrowing down to the paper slit above the hanging ribbons
    k.box(0.620, 0.022, 0.115, 0.0, 0.502, -0.085, 'iron', 0.002, tilt=-0.30)
    k.box(0.620, 0.022, 0.115, 0.0, 0.502, 0.165, 'iron', 0.002, tilt=0.30)

    # 3e. Proud folded olive end cheeks (left & right outer skins with perimeter bolts)
    cheek_prof = _side_profile(-0.006)
    k.extrude(cheek_prof, -CHEEK_OUT_X, -BODY_HALF_X + 0.004, 'olive', 0.006)
    k.extrude(cheek_prof, BODY_HALF_X - 0.004, CHEEK_OUT_X, 'olive', 0.006)
    for sx in (-1, 1):
        for y in (0.515, 0.728):
            k.bolt(sx * 0.578, y, Z_FRONT + 0.004, 0.012, 'z', 'steel', washer=False)
        for z, y in ((-0.405, 0.512), (-0.405, 0.840), (0.405, 0.512), (0.405, 0.725)):
            k.bolt(sx * CHEEK_OUT_X, y, z, 0.011, 'x' if sx > 0 else '-x', 'steel', washer=False)
    # Bottom collar rim of upper cutter head
    k.box(1.268, 0.026, 0.904, 0.0, Y_HEAD_BOT + 0.006, 0.0, 'olive', 0.005)
    for x in (-0.54, -0.18, 0.18, 0.54):
        k.screw(x, Y_HEAD_BOT + 0.006, 0.453, 0.009, 'z')

    # ------------------------------------------------------------------ 4. Recessed inward-facing direct-drive motor (Right Bay)
    # Embedded cleanly inside the right frame (x: +0.352..+0.600), coaxial along X driving the cutter shaft straight inward!
    for x in (0.475, 0.565):
        k.box(0.020, 0.048, 0.195, x, 0.592, MOTOR_Z, 'iron', 0.003)
    # Main cylindrical motor stator body (coaxial along X, pointing inward -X, neatly below top roofline!)
    k.cyl((0.455, MOTOR_Y, MOTOR_Z), (0.598, MOTOR_Y, MOTOR_Z), 0.094, 'iron', 24)
    # 12 radial axial cooling fins around the motor stator (clearly visible in TOP view!)
    for i in range(12):
        a = TAU * i / 12
        cy = MOTOR_Y + 0.097 * math.sin(a)
        cz = MOTOR_Z + 0.097 * math.cos(a)
        with k.frame(0.526, cy, cz, tilt=-a):
            k.box(0.128, 0.007, 0.016, 0.0, 0.0, 0.0, 'steel', 0.001)
    # Inward-facing motor front end bell & coaxial drive shaft + brass-bolted coupling straight into cutter bulkhead!
    k.cyl((0.432, MOTOR_Y, MOTOR_Z), (0.458, MOTOR_Y, MOTOR_Z), 0.090, 'steel', 22, 0.072)
    k.cyl((0.350, MOTOR_Y, MOTOR_Z), (0.438, MOTOR_Y, MOTOR_Z), 0.034, 'bright', 18)
    k.cyl((0.378, MOTOR_Y, MOTOR_Z), (0.412, MOTOR_Y, MOTOR_Z), 0.050, 'steel', 18)
    for i in range(4):
        a = TAU * (i + 0.5) / 4
        k.cyl((0.395, MOTOR_Y + 0.044 * math.sin(a), MOTOR_Z + 0.044 * math.cos(a)),
              (0.395, MOTOR_Y + 0.058 * math.sin(a), MOTOR_Z + 0.058 * math.cos(a)), 0.007, 'brass', 6)
    # Protective steel trim lip framing the recessed top-right motor bay
    for z in (-0.132, 0.212):
        k.box(0.254, 0.014, 0.018, 0.478, roof_y(z) + 0.002, z, 'steel', 0.003)

    # Flush/slightly proud circular ventilated cast-iron motor rear end-bell on RIGHT outer cheek (+X, 100% inside cheek!)
    with k.frame(CHEEK_OUT_X, MOTOR_Y, MOTOR_Z, lean=UP):
        k.lathe(
            [
                (0.126, 0.0), (0.126, 0.013), (0.118, 0.020),
                (0.104, 0.022), (0.095, 0.036), (0.078, 0.042),
                (0.036, 0.044), (0.030, 0.050), (0.0, 0.050),
            ],
            0.0, 0.0, 0.0, 'iron', 30,
        )
        k.torus(0.0, 0.014, 0.0, 0.116, 0.0055, 'steel', 28, 5)
        for i in range(6):
            a = TAU * i / 6
            k.bolt(0.112 * math.cos(a), 0.014, 0.112 * math.sin(a), 0.0085, 'y', 'steel', washer=False)
        for i in range(12):
            a = TAU * i / 12
            k.box(0.036, 0.005, 0.009, 0.062 * math.cos(a), 0.042, 0.062 * math.sin(a), 'coal', 0.0, turn=-a)
        k.cyl((0.0, 0.048, 0.0), (0.0, 0.056, 0.0), 0.014, 'steel', 12)

    # Cable gland on rear edge of motor end-bell + heavy black rubber power cord curving cleanly back onto desk
    k.cyl((CHEEK_OUT_X + 0.014, MOTOR_Y - 0.008, MOTOR_Z - 0.102),
          (CHEEK_OUT_X + 0.014, MOTOR_Y - 0.008, MOTOR_Z - 0.165), 0.025, 'steel', 12, 0.020)
    k.cyl((CHEEK_OUT_X + 0.014, MOTOR_Y - 0.008, MOTOR_Z - 0.160),
          (CHEEK_OUT_X + 0.014, MOTOR_Y - 0.008, MOTOR_Z - 0.194), 0.018, 'black', 10)
    k.wire([
        (CHEEK_OUT_X + 0.014, MOTOR_Y - 0.008, MOTOR_Z - 0.184),
        (CHEEK_OUT_X + 0.026, MOTOR_Y - 0.022, -0.320),
        (CHEEK_OUT_X + 0.040, 0.520, -0.475),
        (CHEEK_OUT_X + 0.032, 0.220, -0.545),
        (CHEEK_OUT_X - 0.012, 0.024, -0.625),
        (0.460, 0.020, -0.820),
    ], 0.018, 'rubber', 7, 26)

    # Right cheek forward cooling louvers & red-bordered white `!` warning triangle (lower-rear corner)
    louvres(k, 1, CHEEK_OUT_X, 0.568, 0.270, 5, 0.028, 0.195, 'olive')
    tri_red = [(-0.315, 0.625), (-0.370, 0.530), (-0.260, 0.530)]
    tri_wht = [(-0.315, 0.608), (-0.354, 0.540), (-0.276, 0.540)]
    k.extrude(tri_red, CHEEK_OUT_X, CHEEK_OUT_X + 0.005, 'red')
    k.extrude(tri_wht, CHEEK_OUT_X + 0.004, CHEEK_OUT_X + 0.007, 'white')
    k.box(0.003, 0.034, 0.010, CHEEK_OUT_X + 0.008, 0.578, -0.315, 'red', 0.0)
    k.box(0.003, 0.010, 0.010, CHEEK_OUT_X + 0.008, 0.550, -0.315, 'red', 0.0)

    # ------------------------------------------------------------------ 5. Clean LEFT cheek (-X, zero external gears!)
    # Compact bolted circular cast-iron shaft bearing cap + brass center oil plug (100% inside cheek!)
    with k.frame(-CHEEK_OUT_X, MOTOR_Y, MOTOR_Z, lean=-UP):
        k.lathe(
            [
                (0.104, 0.0), (0.104, 0.013), (0.090, 0.020),
                (0.058, 0.024), (0.056, 0.034), (0.0, 0.034),
            ],
            0.0, 0.0, 0.0, 'iron', 26,
        )
        k.lathe([(0.038, 0.032), (0.038, 0.044), (0.028, 0.049), (0.0, 0.049)], 0.0, 0.0, 0.0, 'brass', 20)
        for i in range(4):
            a = TAU * (i + 0.5) / 4
            k.bolt(0.080 * math.cos(a), 0.014, 0.080 * math.sin(a), 0.0085, 'y', 'steel', washer=False)
    louvres(k, -1, -CHEEK_OUT_X, 0.630, -0.255, 5, 0.030, 0.220, 'olive')
    k.box(0.006, 0.072, 0.190, -CHEEK_OUT_X - 0.003, 0.562, 0.250, 'brass', 0.001)
    k.text('No 46', 0.042, -CHEEK_OUT_X - 0.0065, 0.562, 0.250, 'black', 0.0012, turn=-UP)
    for z in (0.170, 0.330):
        k.screw(-CHEEK_OUT_X - 0.006, 0.562, z, 0.006, 'x')

    # ------------------------------------------------------------------ 6. Top-left caged crimson warning beacon
    k.lathe(
        [
            (0.094, 0.745), (0.094, 0.816), (0.088, 0.828),
            (0.080, 0.834), (0.076, 0.846), (0.0, 0.846),
        ],
        BEACON_X, 0.0, BEACON_Z, 'steel', 24,
    )
    k.torus(BEACON_X, 0.836, BEACON_Z, 0.082, 0.0085, 'iron', 24, 6)
    for i in range(4):
        a = TAU * (i + 0.5) / 4
        c, s = math.cos(a), math.sin(a)
        k.sweep([
            (BEACON_X + 0.076 * c, 0.838, BEACON_Z + 0.076 * s),
            (BEACON_X + 0.080 * c, 0.922, BEACON_Z + 0.080 * s),
            (BEACON_X + 0.056 * c, 0.992, BEACON_Z + 0.056 * s),
            (BEACON_X + 0.016 * c, 1.022, BEACON_Z + 0.016 * s),
            (BEACON_X, 1.028, BEACON_Z),
        ], 0.0065, 'steel', 6)
    k.torus(BEACON_X, 0.916, BEACON_Z, 0.079, 0.0055, 'steel', 22, 5)
    k.torus(BEACON_X, 0.985, BEACON_Z, 0.058, 0.0050, 'steel', 20, 5)

    # ------------------------------------------------------------------ 7. Top-center slanted brushed-steel card-feed hopper
    # Riveted yellow-ochre warning collar plate (`KEEP HANDS CLEAR`)
    cy_back, cy_front = roof_y(-0.145), roof_y(0.275)
    collar_tilt = math.atan2(cy_back - cy_front, 0.420)
    with k.frame(0.0, (cy_back + cy_front) / 2 + 0.010, 0.065, tilt=collar_tilt):
        k.box(0.760, 0.016, 0.090, 0.0, 0.0, 0.190, 'marking', 0.003)
        k.box(0.760, 0.016, 0.052, 0.0, 0.0, -0.195, 'marking', 0.003)
        for sx in (-1, 1):
            k.box(0.062, 0.016, 0.430, sx * 0.349, 0.0, 0.0, 'marking', 0.003)
            for sz in (-0.185, 0.205):
                k.screw(sx * 0.348, 0.009, sz, 0.008, 'y')
        k.text('KEEP HANDS CLEAR', 0.044, 0.0, 0.010, 0.195, 'black', 0.0014, tilt=-UP)

    # Seamless joined brushed-steel feed chute: low front lip (so gleaming serrated teeth show from FRONT & HERO!),
    # tall flared rear backstop wall & perfectly mitered left/right cheeks with ZERO corner gap!
    # Rear wall profile in (z, y): from (-0.130, 0.810) tilting back-up to (-0.172, 1.015)
    rear_chute = [
        (-0.130, 0.810), (-0.110, 0.810), (-0.152, 1.015), (-0.172, 1.015),
    ]
    k.extrude(rear_chute, -0.328, 0.328, 'steel', 0.003)
    # Low front threshold lip (lets serrated rollers gleam cleanly above the `KEEP HANDS CLEAR` collar!)
    front_lip = [
        (0.182, 0.788), (0.204, 0.788), (0.214, 0.834), (0.192, 0.834),
    ]
    k.extrude(front_lip, -0.328, 0.328, 'steel', 0.002)
    # Thin brass anti-wear sill right along the inner throat lip
    k.box(0.616, 0.010, 0.022, 0.0, 0.832, 0.198, 'brass', 0.002)
    # Side funnel cheeks sharing exact rear/front coordinates so all seams close watertight!
    cheek_chute = [
        (-0.130, 0.810), (0.204, 0.788), (0.214, 0.834), (0.226, 0.908), (-0.172, 1.015),
    ]
    for sx in (-1, 1):
        k.extrude(cheek_chute, sx * 0.308, sx * 0.328, 'steel', 0.003)
        k.cyl((sx * 0.318, 0.908, 0.224), (sx * 0.318, 1.014, -0.168), 0.0085, 'bright', 8)
    # Horizontal brushed-steel anti-finger guard rail spanning across the open front mouth
    k.cyl((-0.318, 0.904, 0.220), (0.318, 0.904, 0.220), 0.011, 'bright', 12)
    for sx in (-1, 1):
        k.cyl((sx * 0.318, 0.834, 0.206), (sx * 0.318, 0.906, 0.220), 0.009, 'steel', 8)

    # Top-rear deck vents & corner bolts
    for x in (-0.110, 0.110):
        for i in range(4):
            z = -0.375 + i * 0.044
            k.box(0.165, 0.005, 0.018, x, Y_ROOF_BACK + 0.001, z, 'coal', 0.0)
            k.box(0.165, 0.005, 0.016, x, Y_ROOF_BACK + 0.005, z + 0.008, 'olive', 0.0, tilt=0.55)
    for x in (-0.545, 0.545):
        for z in (-0.395, -0.180):
            k.bolt(x, Y_ROOF_BACK, z, 0.013, 'y', 'steel', washer=False)

    # ------------------------------------------------------------------ 8. Front matte-black instrument panel (z = +0.440)
    k.box(1.100, 0.214, 0.018, 0.0, 0.620, Z_FRONT + 0.004, 'black', 0.004)
    for y in (0.514, 0.726):
        k.box(1.116, 0.014, 0.022, 0.0, y, Z_FRONT + 0.007, 'steel', 0.003)
    for sx in (-1, 1):
        k.box(0.014, 0.224, 0.022, sx * 0.552, 0.620, Z_FRONT + 0.007, 'steel', 0.003)
        for y in (0.532, 0.708):
            k.screw(sx * 0.525, y, Z_FRONT + 0.014, 0.009, 'z')

    # 8a. Left half: Brushed raw metal nameplate reading ONLY `SHREDDER` with 4 corner rivets (User Edit #1!)
    k.box(0.438, 0.140, 0.014, -0.275, 0.620, Z_FRONT + 0.016, 'steel', 0.004)
    k.box(0.418, 0.120, 0.005, -0.275, 0.620, Z_FRONT + 0.023, 'bright', 0.002)
    for dx in (-0.195, 0.195):
        for dy in (-0.048, 0.048):
            k.screw(-0.275 + dx, 0.620 + dy, Z_FRONT + 0.025, 0.0075, 'z', 'iron')
    k.text('SHREDDER', 0.068, -0.275, 0.620, Z_FRONT + 0.0265, 'coal', 0.0022)

    # 8b. Right half: Machined-steel bezel housing the live `06 / 10` hand-count/limit rolling drum readout (User Edit #4!)
    cx, cy, cw, ch = 0.270, 0.620, 0.430, 0.144
    k.box(cw, 0.020, 0.022, cx, cy + ch / 2 - 0.010, Z_FRONT + 0.018, 'steel', 0.003)
    k.box(cw, 0.020, 0.022, cx, cy - ch / 2 + 0.010, Z_FRONT + 0.018, 'steel', 0.003)
    for sx in (-1, 1):
        k.box(0.026, ch, 0.022, cx + sx * (cw / 2 - 0.013), cy, Z_FRONT + 0.018, 'steel', 0.003)
        for sy in (-1, 1):
            k.screw(cx + sx * (cw / 2 - 0.013), cy + sy * (ch / 2 - 0.015), Z_FRONT + 0.029, 0.0065, 'z')
    k.box(cw - 0.044, ch - 0.036, 0.006, cx, cy, Z_FRONT + 0.012, 'coal', 0.0)


def roller(k, name, z, offset_x=0.0):
    """One hardened-steel serrated rotary cutter shaft; spins around X at its own origin."""
    k.node(name, (0.0, ROLLER_Y, z))
    with k.frame(0.0, ROLLER_Y, z):
        k.cyl((-0.312, 0.0, 0.0), (0.312, 0.0, 0.0), 0.020, 'steel', 12)
        count = 13
        for i in range(count):
            x = -0.258 + i * 0.043 + offset_x
            if abs(x) > 0.288:
                continue
            k.cyl((x - 0.011, 0.0, 0.0), (x + 0.011, 0.0, 0.0), 0.049, 'bright', 14)
            for t in range(6):
                a = TAU * (t + (i % 2) * 0.5) / 6
                with k.frame(x, 0.049 * math.sin(a), 0.049 * math.cos(a), tilt=-a):
                    k.box(0.016, 0.012, 0.016, 0.0, 0.0, 0.0, 'steel', 0.0)


def scraps(k):
    """Dense heap of curled shredded archival card strips packed behind the wire mesh + freshly cut hanging ribbons."""
    k.node('shredder_scraps', (0.0, 0.168, 0.0))
    r = random.Random(1989)
    # Compact dark-shadowed core well inside the basket so individual ribbons dominate every view through the wire mesh
    k.wrap(
        6, 18,
        lambda t, a: (
            (0.415 - 0.04 * t) * (1.0 - 0.85 * t * t) * math.cos(a),
            0.172 + 0.078 * (1.0 - (1.0 - t) ** 2) + 0.012 * math.sin(5 * a + 4 * t),
            (0.285 - 0.03 * t) * (1.0 - 0.85 * t * t) * math.sin(a),
        ),
        'folder', top=True,
    )
    # 112 narrow curled/twisted shredded paper & burgundy card-back ribbons tightly contained inside the wire basket
    mats = ('paper', 'typed', 'till', 'paper', 'typed', 'red', 'folder', 'till', 'paper', 'typed')
    with k.scaled_texel(0.60):
        for i in range(112):
            px = r.uniform(-0.40, 0.40)
            pz = r.uniform(-0.27, 0.28)
            if i < 64:
                # Pack rich outer layers right behind front, left, and right wire faces without poking outside!
                band = i % 4
                if band in (0, 1):
                    pz = r.uniform(0.18, 0.285)
                    px = r.uniform(-0.42, 0.42)
                elif band == 2:
                    px = -r.uniform(0.32, 0.425)
                    pz = r.uniform(-0.28, 0.28)
                else:
                    px = r.uniform(0.32, 0.425)
                    pz = r.uniform(-0.28, 0.28)
            py = 0.182 + r.uniform(0.0, 0.135) * (1.0 - 0.22 * (px / 0.5) ** 2)
            length = r.uniform(0.11, 0.19)
            width = r.uniform(0.015, 0.024)
            curl = r.uniform(0.016, 0.040)
            yaw = r.uniform(0, TAU)
            tilt = r.uniform(-0.36, 0.36)
            lean = r.uniform(-0.32, 0.32)
            mat = mats[i % len(mats)]
            with k.frame(px, py, pz, turn=yaw, tilt=tilt, lean=lean):
                k.sheet(
                    4, 1,
                    lambda u, v, L=length, W=width, C=curl: (
                        (u - 0.5) * L,
                        C * math.sin(u * math.pi) + (v - 0.5) * 0.008,
                        (v - 0.5) * W + 0.014 * math.sin(u * TAU),
                    ),
                    mat,
                )
        # 22 freshly sliced hanging strips dangling down from the cutter underside into the wire basket
        for i in range(22):
            hx = -0.290 + i * 0.0275 + r.uniform(-0.004, 0.004)
            hz = r.uniform(-0.020, 0.095)
            drop = r.uniform(0.115, 0.215)
            w = r.uniform(0.015, 0.022)
            sway = r.uniform(-0.028, 0.028)
            mat = ('paper', 'typed', 'till', 'paper', 'red')[i % 5]
            k.sheet(
                1, 4,
                lambda u, v, hx=hx, hz=hz, drop=drop, w=w, sway=sway: (
                    hx + (u - 0.5) * w + sway * (1.0 - v) ** 2,
                    0.486 - drop * (1.0 - v),
                    hz + 0.020 * math.sin((1.0 - v) * math.pi),
                ),
                mat,
            )


def live_parts(k):
    """Parts lit or dynamically drawn by Shredder3D.tsx (excluded from static texture bake)."""
    k.node('shredder_lamp', (BEACON_X, BEACON_Y, BEACON_Z), live=True)
    k.lathe(
        [
            (0.062, BEACON_Y), (0.062, BEACON_Y + 0.088),
            (0.056, BEACON_Y + 0.125), (0.040, BEACON_Y + 0.152),
            (0.018, BEACON_Y + 0.165), (0.0004, BEACON_Y + 0.168),
        ],
        BEACON_X, 0.0, BEACON_Z, 'live_red', 20,
    )
    k.node('shredder_counter', live=True)
    x0, x1 = 0.270 - 0.189, 0.270 + 0.189
    y0, y1 = 0.620 - 0.052, 0.620 + 0.052
    z = Z_FRONT + 0.022
    k.screen([(x0, y0, z), (x1, y0, z), (x1, y1, z), (x0, y1, z)])


def shredder(k):
    body(k)
    roller(k, 'shredder_roller_front', ROLLER_FRONT_Z, 0.0)
    roller(k, 'shredder_roller_back', ROLLER_BACK_Z, 0.021)
    scraps(k)
    live_parts(k)


SHREDDER = {'shredder': shredder}
VIEWS = {
    'shredder': {
        'front': ((0.0, 0.62, 3.05), (0.0, 0.50, 0.0), 30),
        'hero': ((-1.55, 1.48, 2.35), (0.0, 0.48, 0.0), 32),
        'left': ((-3.05, 0.68, 0.05), (0.0, 0.50, 0.0), 30),
        'right': ((3.05, 0.68, 0.05), (0.0, 0.50, 0.0), 30),
        'top': ((0.0, 3.25, 0.22), (0.0, 0.50, 0.0), 28),
    },
}
SIGHTS = {
    '': [(-0.55, 0.45, 0.72), (0.10, 0.35, 0.93), (0.0, 0.92, 0.38), (0.60, 0.40, 0.68)],
}
