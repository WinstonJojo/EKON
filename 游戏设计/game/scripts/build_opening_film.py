"""
The opening film, three shots that turn into one another:
  coin   a tossed coin, whose last face is a wheel ...
  vault  ... which is the wheel on a vault door; it opens, and the camera runs in towards a turning drum ...
  press  ... which belongs to a printing press; its notes fill the air until one sheet covers the lens.
The game takes over from that sheet (src/components/OpeningFilm.tsx).

    python scripts/build_opening_art.py <tex>
    blender -b -P scripts/build_opening_film.py -- --tex <tex> --out <frames> --shot coin [--frames 1-96] [--step 1] [--samples 48] [--percent 100]
    python scripts/cut_opening_film.py <frames> <out.mp4>

The note press standing still is also a photograph in the German case file (surface_kit.py, the set `file`):
    blender -b -P scripts/build_opening_film.py -- --tex <tex> --photograph DIR/tex/press.png
"""
import math
import os
import random
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Euler, Matrix, Quaternion, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import prop_kit  # noqa: E402
from prop_kit import P, arg, room  # noqa: E402

FPS = 30
LENGTH = {'coin': 162, 'vault': 204, 'press': 199}
TEX = arg('--tex')
TAU = 2 * math.pi
# Half the diagonal of the picture, per unit of distance
SPAN = math.tan(math.radians(15)) * math.hypot(1, 16 / 9)
# How far past the corner a wheel reaches at the moment two of them swap
FILL = 1 / 1.125
WHEEL_SPEED = -1.9
# When the wheel of the vault is brought up short
WHEEL_STOP = 1.75
NOTE_SPEED = 7.0
# The press is filmed in slow motion
SLOW = 0.6
DRUM = 1.35


# ------------------------------------------------------------------------------------------------ plumbing
def stick_to_objects():
    """Rust and scratches must travel with whatever moves."""
    first = room.Nodes.__init__

    def init(self, name):
        first(self, name)
        self.pos = self.t.nodes.new('ShaderNodeTexCoord').outputs['Object']
    room.Nodes.__init__ = init


def smooth(t, a, b):
    t = min(1.0, max(0.0, (t - a) / (b - a)))
    return t * t * (3 - 2 * t)


def lerp(a, b, t):
    return a + (b - a) * t


def put(mesh, name, materials=(), parent=None):
    o = bpy.data.objects.new(name, mesh)
    for m in materials:
        mesh.materials.append(m)
    bpy.context.scene.collection.objects.link(o)
    o.rotation_mode = 'QUATERNION'
    if parent:
        o.parent = parent
    return o


class Stage:
    def __init__(self):
        self.scene = prop_kit.new_scene()
        self.materials = prop_kit.make_materials()

    def build(self, name, make, parent=None):
        kit = prop_kit.Kit(self.materials)
        make(kit)
        mesh = bpy.data.meshes.new(name)
        kit.bm.to_mesh(mesh)
        kit.bm.free()
        return put(mesh, name, self.materials.values(), parent)

    def light(self, at, look, size, color, watts, name='light', spread=None, spare=()):
        l = bpy.data.lights.new(name, 'AREA')
        l.shape, l.size, l.size_y = 'RECTANGLE', *size
        l.color, l.energy = color, watts
        if spread:
            l.spread = math.radians(spread)
        o = bpy.data.objects.new(name, l)
        self.scene.collection.objects.link(o)
        o.location = P(*at)
        o.rotation_euler = (P(*look) - P(*at)).to_track_quat('-Z', 'Y').to_euler()
        if spare:
            # Lights everything but these
            o.light_linking.receiver_collection = group = bpy.data.collections.new(name)
            for thing in spare:
                group.objects.link(thing)
            for link in group.collection_objects:
                link.light_linking.link_state = 'EXCLUDE'
        return o

    def haze(self, size, at, density, tint=(1, 1, 1)):
        m = bpy.data.materials.new('haze')
        m.use_nodes = True
        t = m.node_tree
        t.nodes.clear()
        v = t.nodes.new('ShaderNodeVolumeScatter')
        v.inputs['Color'].default_value = (*tint, 1)
        v.inputs['Density'].default_value = density
        v.inputs['Anisotropy'].default_value = 0.45
        t.links.new(v.outputs[0], t.nodes.new('ShaderNodeOutputMaterial').inputs['Volume'])
        bpy.ops.mesh.primitive_cube_add(size=1, location=P(*at))
        o = bpy.context.object
        o.scale = (size[0], size[2], size[1])
        o.data.materials.append(m)
        return o

    def camera(self, path, frames, focus=None, fstop=0.0, shake=1.0):
        cam = bpy.data.cameras.new('cam')
        cam.sensor_fit, cam.angle = 'VERTICAL', math.radians(30)
        cam.clip_start = 0.01
        o = bpy.data.objects.new('cam', cam)
        o.rotation_mode = 'QUATERNION'
        self.scene.collection.objects.link(o)
        self.scene.camera = o
        if fstop:
            cam.dof.use_dof = True
            cam.dof.aperture_fstop = fstop
        last = None
        for f in range(0, frames + 2):
            t = (f - 1) / FPS
            eye, at, roll = path(t)
            q = (P(*at) - P(*eye)).to_track_quat('-Z', 'Y')
            hand = 0.0042 * (shake(t) if callable(shake) else shake)
            sway = Euler((hand * (math.sin(t * 4.1) + 0.6 * math.sin(t * 7.3 + 1)), hand * (math.sin(t * 3.3 + 2) + 0.6 * math.sin(t * 8.9)), roll))
            q = q @ sway.to_quaternion()
            if last and last.dot(q) < 0:
                q.negate()
            last = q
            o.location, o.rotation_quaternion = P(*eye), q
            o.keyframe_insert('location', frame=f)
            o.keyframe_insert('rotation_quaternion', frame=f)
            if focus:
                cam.dof.focus_distance = focus(t, eye, at)
                cam.dof.keyframe_insert('focus_distance', frame=f)
        return o


def animate(o, frames, pose, lead=2):
    """pose(t) -> location, quaternion, both already in Blender's axes"""
    last = None
    for f in range(1 - lead, frames + lead + 1):
        loc, q = pose((f - 1) / FPS)
        if loc is not None:
            o.location = loc
            o.keyframe_insert('location', frame=f)
        if q is not None:
            if last and last.dot(q) < 0:
                q = -q
            last = q.copy()
            o.rotation_quaternion = q
            o.keyframe_insert('rotation_quaternion', frame=f)


def dust(stage, count, box, at, frames, size=(0.003, 0.010), drift=(0.05, 0.04, 0.05), seed=3):
    """Motes hanging in the light, as one mesh that drifts as a whole; three layers for parallax"""
    r = random.Random(seed)
    glow = room.Nodes('mote').surface((0.8, 0.72, 0.6), 0.9)
    for layer in range(3):
        bm = bmesh.new()
        for _ in range(count // 3):
            c = P(*(a + (r.random() - 0.5) * s for a, s in zip(at, box)))
            bmesh.ops.create_icosphere(bm, subdivisions=1, radius=r.uniform(*size), matrix=Matrix.Translation(c))
        mesh = bpy.data.meshes.new('motes')
        bm.to_mesh(mesh)
        bm.free()
        o = put(mesh, 'motes', [glow])
        v = [r.uniform(-1, 1) * d for d in drift]
        animate(o, frames, lambda t, v=v: (P(v[0] * t, v[1] * t + 0.03 * t, v[2] * t), None))


def backdrop(at, size, color, strength, seed=0.0):
    """Lit smoke far behind everything: a dim, uneven glow"""
    n = room.Nodes('smoke')
    d = n.t.nodes.new('ShaderNodeVectorMath')
    d.operation = 'LENGTH'
    s = n.t.nodes.new('ShaderNodeVectorMath')
    s.operation = 'MULTIPLY'
    n.link(n.pos, s.inputs[0])
    s.inputs[1].default_value = (2 / size[0], 0, 2 / size[1])
    n.link(s.outputs[0], d.inputs[0])
    fall = n.step(d.outputs['Value'], 0.05, 1.0, 1.0, 0.0)
    off = n.t.nodes.new('ShaderNodeVectorMath')
    n.link(n.pos, off.inputs[0])
    off.inputs[1].default_value = (seed, seed * 2, seed)
    puff = n.step(n.noise(0.55, 6, 0.6, off.outputs[0], 0.4), 0.34, 0.72)
    mat = n.glow(color, n.mul(n.mul(fall, puff), strength))
    w, h = size[0] / 2, size[1] / 2
    mesh = bpy.data.meshes.new('smoke')
    mesh.from_pydata([(-w, 0, -h), (w, 0, -h), (w, 0, h), (-w, 0, h)], [], [(0, 1, 2, 3)])
    o = put(mesh, 'smoke', [mat])
    o.location = P(*at)
    return o


# ------------------------------------------------------------------------------------------------ things
def coin_mesh():
    """Both faces struck for real: a polar grid pushed out by the relief, with a reeded edge."""
    R, thick, depth = 1.0, 0.055, 0.034
    rows, seg = 380, 1200
    verts, faces = [], []

    def height(name):
        img = bpy.data.images.load(os.path.join(TEX, f'coin_{name}.png'))
        img.colorspace_settings.name = 'Non-Color'
        w, h = img.size
        px = np.empty(w * h * 4, np.float32)
        img.pixels.foreach_get(px)
        return px.reshape(h, w, 4)[..., 0]
    r = np.concatenate([[0.004], np.linspace(0.02, 0.985, rows - 1)])
    a = np.linspace(0, TAU, seg, endpoint=False)
    rr, aa = np.meshgrid(r, a, indexing='ij')
    x, y = rr * np.cos(aa), rr * np.sin(aa)
    tone = []
    for face, side in (('b', 1), ('a', -1)):
        h = height(face)
        n = h.shape[0]
        u = np.clip(((x if side == 1 else x) * 0.5 + 0.5) * (n - 1), 0, n - 2)
        v = np.clip(((y if side == 1 else -y) * 0.5 + 0.5) * (n - 1), 0, n - 2)
        ui, vi = u.astype(int), v.astype(int)
        fu, fv = u - ui, v - vi
        z = (h[vi, ui] * (1 - fu) * (1 - fv) + h[vi, ui + 1] * fu * (1 - fv) + h[vi + 1, ui] * (1 - fu) * fv + h[vi + 1, ui + 1] * fu * fv)
        start = len(verts)
        verts += [tuple(p) for p in np.stack([x, y, side * (thick + depth * z)], -1).reshape(-1, 3)]
        tone += list(z.reshape(-1))
        for i in range(rows - 1):
            for k in range(seg):
                q = (start + i * seg + k, start + (i + 1) * seg + k, start + (i + 1) * seg + (k + 1) % seg, start + i * seg + (k + 1) % seg)
                faces.append(q if side == 1 else q[::-1])
        faces.append(tuple(start + k for k in range(seg)) if side == 1 else tuple(start + k for k in range(seg))[::-1])
    rim_top, rim_low = (rows - 1) * seg, len(verts) // 2 + (rows - 1) * seg
    start = len(verts)
    for zz in (0.075, -0.075):
        for k in range(seg):
            q = R * (1.0 - 0.010 * (0.5 + 0.5 * math.cos(k * TAU / 8)))
            verts.append((q * math.cos(a[k]), q * math.sin(a[k]), zz))
            tone.append(0.8)
    for k in range(seg):
        j = (k + 1) % seg
        faces += [(rim_top + k, start + k, start + j, rim_top + j), (start + k, start + seg + k, start + seg + j, start + j),
                  (start + seg + k, rim_low + k, rim_low + j, start + seg + j)]
    mesh = bpy.data.meshes.new('coin')
    mesh.from_pydata(verts, [], faces)
    mesh.shade_smooth()
    layer = mesh.attributes.new('tone', 'FLOAT', 'POINT')
    layer.data.foreach_set('value', np.array(tone, np.float32))
    return mesh


def coin_metal():
    n = room.Nodes('coin')
    t = n.t.nodes.new('ShaderNodeAttribute')
    t.attribute_name = 'tone'
    h = t.outputs['Fac']
    wear = n.noise(9.0, 6, 0.65)
    high = n.step(n.add(h, n.mul(n.math('SUBTRACT', wear, 0.5), 0.35)), 0.12, 0.62)
    color = n.mix(high, (0.040, 0.026, 0.018), n.mix(wear, (0.46, 0.36, 0.23), (0.74, 0.63, 0.46)))
    rough = n.lerp(high, 0.62, n.add(0.20, n.mul(n.noise(40.0, 4, 0.6), 0.22)))
    return n.surface(color, rough, n.lerp(high, 0.55, 1.0), n.bump(n.noise(70.0, 4, 0.7), 0.25, 0.004))


def wheel(k, R, r, hub, spokes=6, mat='iron', rim='steel', knob=None, z=0.0):
    """A handwheel facing +z, its first spoke pointing up"""
    k.torus(0, 0, z, R, r, rim, 96, 12, 'z')
    for i in range(spokes):
        a = TAU * i / spokes + math.pi / 2
        c, s = math.cos(a), math.sin(a)
        k.cyl((c * hub * 0.6, s * hub * 0.6, z), (c * R, s * R, z), r * 1.05, mat, 14, r * 0.72)
        if knob:
            k.cyl((c * R, s * R, z), (c * (R + knob), s * (R + knob), z), r * 0.9, 'brass', 14, r * 0.7)
    with k.frame(0, 0, z, tilt=math.pi / 2):
        k.lathe([(0.0, -0.16), (hub, -0.16), (hub, 0.06), (hub * 0.86, 0.11), (hub * 0.62, 0.12), (hub * 0.60, 0.07), (hub * 0.36, 0.07),
                 (hub * 0.34, 0.15), (0.0, 0.16)], 0, 0, 0, mat, 48)


def drum_end(k):
    """End of a press cylinder: rim, six spokes, hub. Also the last thing seen in the vault."""
    with k.frame(tilt=math.pi / 2):
        k.lathe([(DRUM * 0.86, -0.30), (DRUM * 0.86, 0.04), (DRUM * 0.90, 0.07), (DRUM * 0.985, 0.07), (DRUM, 0.04), (DRUM, -0.30)], 0, 0, 0, 'steel', 128)
    wheel(k, DRUM * 0.80, 0.075, DRUM * 0.24, mat='iron', rim='iron', z=-0.06)
    for i in range(24):
        a = TAU * (i + 0.5) / 24
        k.bolt(DRUM * 0.935 * math.cos(a), DRUM * 0.935 * math.sin(a), 0.07, 0.032, 'z', 'bright')


# ------------------------------------------------------------------------------------------------ coin
def shot_coin(stage):
    n = LENGTH['coin']
    end = (n - 1) / FPS
    coin = put(coin_mesh(), 'coin', [coin_metal()])
    face = Matrix.Rotation(math.pi / 2, 4, 'X').to_quaternion()  # its upper side towards the camera

    def pose(t):
        u = min(1.0, max(-0.05, t / end))
        tumble = -4.62 * math.pi * (1 - u) ** 1.9 if u < 1 else 0.0
        yaw = 0.42 * math.sin(u * 5.0 + 0.6) * (1 - u) ** 1.2
        roll = WHEEL_SPEED * (t - end) * smooth(u, 0.35, 0.95)
        lift = -1.5 * (1 - u) ** 2.4
        q = Quaternion((0, 0, 1), yaw) @ Quaternion((1, 0, 0), tumble) @ face @ Quaternion((0, 0, 1), roll)
        return P(0.35 * (1 - u) ** 2, lift, 0), q
    animate(coin, n, pose)

    near = FILL / SPAN

    def path(t):
        u = min(1.0, max(0.0, t / end))
        d = lerp(6.4, near, 0.35 * u + 0.65 * u ** 3.2)
        off = (1 - u) ** 1.6
        return (0.95 * off, -0.75 * off, d), (0.18 * off, -0.9 * (1 - u) ** 2.4, 0), 0.05 * off
    stage.camera(path, n, lambda t, eye, at: max(1.2, math.dist(eye, at)), 1.6)
    stage.light((-3.4, 3.2, -2.6), (0, 0, 0), (2.2, 2.2), (1.0, 0.86, 0.68), 900, 'back')
    stage.light((3.6, -1.6, -1.6), (0, 0, 0), (0.7, 3.4), (1.0, 0.10, 0.05), 380, 'red')
    stage.light((2.4, 3.0, 3.6), (0, 0, 0), (0.5, 2.6), (1.0, 0.88, 0.72), 330, 'strip')
    stage.light((-3.2, 0.4, 4.4), (0, 0, 0), (0.35, 3.0), (0.86, 0.92, 1.0), 170, 'edge')
    backdrop((0, -0.4, -9), (20, 12), (0.42, 0.045, 0.028), 0.20)
    dust(stage, 75, (5.0, 3.4, 5.4), (0, 0, 1.4), n, (0.0015, 0.005))


# ------------------------------------------------------------------------------------------------ vault
def shot_vault(stage):
    n = LENGTH['vault']
    end = (n - 1) / FPS
    HINGE = (-1.72, 0, -0.30)
    root = bpy.data.objects.new('hinge', None)
    stage.scene.collection.objects.link(root)
    root.rotation_mode = 'QUATERNION'
    root.location = P(*HINGE)
    shift = tuple(-v for v in HINGE)

    def door(k):
        with k.frame(*shift):
            with k.frame(tilt=math.pi / 2):
                k.lathe([(0.0, -0.52), (1.40, -0.52), (1.44, -0.46), (1.44, -0.16), (1.575, -0.12), (1.592, -0.08), (1.592, 0.07), (1.565, 0.11), (1.47, 0.12),
                         (1.45, 0.05), (1.31, 0.05), (1.29, 0.12), (1.255, 0.16), (1.18, 0.16), (1.145, 0.12), (1.13, 0.02), (0.0, 0.02)], 0, 0, 0, 'grey', 160)
                k.lathe([(0.62, 0.02), (0.62, 0.09), (0.60, 0.11), (0.0, 0.11)], 0, 0, 0, 'black', 96)
            for i in range(24):
                a = TAU * (i + 0.5) / 24
                k.bolt(1.045 * math.cos(a), 1.045 * math.sin(a), 0.02, 0.048, 'z', 'bright', 0.05)
            for i in range(72):
                a = TAU * i / 72
                k.cyl((1.385 * math.cos(a), 1.385 * math.sin(a), 0.04), (1.385 * math.cos(a), 1.385 * math.sin(a), 0.075), 0.017, 'steel', 8, 0.011)
            for i in range(6):
                a = TAU * (i + 0.5) / 6 + math.pi / 2
                with k.frame(matrix=Matrix.Rotation(-a, 4, 'Y')):
                    k.box(0.34, 0.05, 0.07, 0.80, 0, 0.05, 'iron', 0.012)
            k.box(0.34, 0.09, 0.012, 0, -0.40, 0.118, 'brass', 0.004)
            k.text('EKON', 0.075, 0, -0.40, 0.125, 'bakelite', 0.004)
    stage.build('door', door, root)
    hand = stage.build('hand', lambda k: wheel(k, 0.862, 0.062, 0.27, mat='steel', rim='bright', z=0), root)
    seat = P(shift[0], shift[1], shift[2] + 0.34)

    def turn(t):
        # Runs on from the coin, stops hard, slips back a little
        T = WHEEL_STOP
        a = WHEEL_SPEED * (t - t ** 3 / (3 * T * T)) if t < T else WHEEL_SPEED * T * 2 / 3
        if t >= T:
            a += 0.08 * math.exp(-5 * (t - T)) * math.sin(19 * (t - T))
        return a
    animate(hand, n, lambda t: (seat, Quaternion((0, 1, 0), -turn(t))))
    # Locking bolts between door and frame: they draw in one after another, round the door
    for i in range(24):
        a = TAU * i / 24
        b = stage.build(f'lock{i}', lambda k: k.cyl((0, 0, 0), (0.30, 0, 0), 0.050, 'bright', 20), root)
        spin = Quaternion((0, 1, 0), -a)

        def slide(t, a=a, spin=spin, since=WHEEL_STOP + 0.10 + 0.50 * i / 24):
            r = 1.40 - 0.24 * smooth(t, since, since + 0.12)
            return P(shift[0] + r * math.cos(a), shift[1] + r * math.sin(a), shift[2] - 0.30), spin
        animate(b, n, slide)

    def swing(t):
        u = smooth(t, 2.55, 5.30)
        return P(*HINGE), Quaternion((0, 0, 1), math.radians(106) * u ** 0.9)
    animate(root, n, swing)

    def wall(k):
        before = set(k.bm.faces)
        seg, S = 144, 5.2

        def sq(a):
            c, s = math.cos(a), math.sin(a)
            m = S / max(abs(c), abs(s))
            return c * m, s * m
        rings = []
        for u in range(3):
            ring = []
            for i in range(seg):
                a = TAU * i / seg
                x, y = sq(a)
                r = (1.98, 2.0, None)[u]
                p = (r * math.cos(a), r * math.sin(a)) if r else (x, y)
                ring.append(k.bm.verts.new(P(p[0], p[1], (0.0, 0.0, 0.0)[u])))
            rings.append(ring)
        for r0, r1 in zip(rings, rings[1:]):
            for i in range(seg):
                k.bm.faces.new((r0[i], r1[i], r1[(i + 1) % seg], r0[(i + 1) % seg]))
        k._finish(k._new_faces(before), 'olive')
        for x in (-3.0, 2.47):
            k.box(0.30, 10, 0.05, x, 0, 0.02, 'iron', 0.01)
            for y in np.arange(-4.8, 4.9, 0.27):
                for dx in (-0.10, 0.10):
                    k.cyl((x + dx, y, 0.04), (x + dx, y, 0.068), 0.021, 'steel', 8, 0.013)
        for y in (-2.45, 2.45):
            k.box(10, 0.10, 0.07, 0, y, 0.03, 'iron', 0.01)
        for x in np.arange(-4.8, 4.9, 0.4):
            for y in (-2.62, -2.28, 2.28, 2.62):
                k.cyl((x, y, 0), (x, y, 0.03), 0.022, 'steel', 8, 0.014)
    plate = stage.build('wall', wall)

    def frame(k):
        with k.frame(tilt=math.pi / 2):
            k.lathe([(1.605, -1.05), (1.605, 0.02), (1.63, 0.06), (1.70, 0.075), (1.93, 0.075), (1.99, 0.05), (2.02, -0.02)], 0, 0, 0, 'steel', 160)
        for i in range(24):
            a = TAU * (i + 0.5) / 24
            k.bolt(1.82 * math.cos(a), 1.82 * math.sin(a), 0.075, 0.045, 'z', 'iron')
        # Hinges, thick as an arm
        for y in (-0.72, 0.72):
            k.cyl((-1.83, y - 0.24, 0.16), (-1.83, y + 0.24, 0.16), 0.13, 'steel', 32)
            k.box(0.62, 0.30, 0.10, -2.12, y, 0.10, 'steel', 0.02)
    stage.build('frame', frame)

    def hall(k):
        L = 11.0
        for x, turn in ((-2.75, 1), (2.75, -1)):
            k.box(0.1, 4.4, L, x, 0, -L / 2 - 1.0, 'grey')
            for z in np.arange(-1.6, -L, -1.9):
                k.box(0.12, 4.4, 0.14, x - 0.10 * turn * -1, 0, z, 'iron', 0.02)
            for y in (-1.15, -0.35, 0.45, 1.25):
                k.box(0.62, 0.05, L - 1.4, x + 0.36 * turn, y, -L / 2 - 1.2, 'steel', 0.01)
        k.box(5.6, 0.1, L, 0, -1.9, -L / 2 - 1.0, 'iron')
        k.box(5.6, 0.1, L, 0, 2.05, -L / 2 - 1.0, 'black')
        for z in np.arange(-1.4, -L, -0.62):
            k.box(1.3, 0.02, 0.03, 0, -1.84, z, 'steel')
        for x in (-0.62, 0.62):
            k.box(0.06, 0.05, L, x, -1.83, -L / 2 - 1.0, 'bright', 0.01)
        for z in np.arange(-2.2, -L, -2.4):
            k.box(1.5, 0.06, 0.16, 0, 1.97, z, 'live')
    stage.build('hall', hall)
    gold = prop_kit.bare('gold', (0.42, 0.22, 0.045), (0.86, 0.52, 0.13), rust=0.02, rough=0.26, metal=1.0, grime=0.35)
    r = random.Random(5)
    bar = bpy.data.meshes.new('bar')
    bm = bmesh.new()
    res = bmesh.ops.create_cube(bm, size=1.0)
    for v in res['verts']:
        s = 0.82 if v.co.z > 0 else 1.0
        v.co = Vector((v.co.x * 0.50 * (0.93 if v.co.z > 0 else 1), v.co.y * 0.20 * s, v.co.z * 0.13))
    bmesh.ops.bevel(bm, geom=bm.edges[:], offset=0.012, segments=2, affect='EDGES', profile=0.5)
    bm.to_mesh(bar)
    bm.free()
    bar.materials.append(gold)
    for side in (-1, 1):
        for y in (-1.12, -0.32, 0.48):
            for z in np.arange(-1.7, -10.6, -0.27):
                high = r.choice((2, 3, 3, 4))
                for lay in range(high):
                    o = put(bar, 'bar')
                    o.location = P(side * 2.36 + r.uniform(-0.02, 0.02), y + 0.075 + lay * 0.132, z + r.uniform(-0.015, 0.015))
                    o.rotation_quaternion = Quaternion((0, 0, 1), r.uniform(-0.03, 0.03))
    def far_drum(k):
        drum_end(k)
        k.cyl((0, 0, -0.30), (0, 0, -0.9), DRUM * 0.985, 'steel', 128)
    drum = stage.build('drum', far_drum)
    speed = NOTE_SPEED * SLOW / DRUM
    animate(drum, n, lambda t: (P(0, 0, -9.5), Quaternion((0, 1, 0), speed * (t - end))))

    stop = -9.5 + DRUM * FILL / SPAN

    def path(t):
        # Back until the whole door is in the picture; in again only when its edge has gone past the lens
        first = 1.592 * FILL / SPAN
        z = lerp(first, 5.3, smooth(t, 0.35, 3.30))
        rush = max(0.0, (t - 3.55) / (end - 3.55))
        z = lerp(z, stop, rush ** 1.85)
        late = t - WHEEL_STOP
        knock = 0.05 * math.exp(-7 * late) * math.sin(48 * late) if late > 0 else 0
        return (0.0, 0.05 * smooth(t, 2.6, 4.6) + knock * 0.4, z), (0, 0, z - 4), knock * 0.10
    stage.camera(path, n, lambda t, eye, at: lerp(eye[2] - 0.15, eye[2] + 9.5, smooth(t, 3.4, 5.0)), 3.2)
    stage.light((-2.6, 3.4, 3.4), (0, 0, 0), (0.6, 2.4), (1.0, 0.88, 0.72), 420, 'strip')
    stage.light((3.6, 0.6, 2.6), (0, 0, 0), (0.4, 3.0), (0.84, 0.92, 1.0), 130, 'edge', spare=[plate])
    stage.light((2.6, -2.6, 2.2), (0, 0, 0), (2.4, 0.5), (1.0, 0.12, 0.06), 120, 'red', spare=[plate])
    stage.light((4.4, -2.2, 1.6), (2.4, 0, 0), (0.4, 2.0), (1.0, 0.16, 0.08), 16, 'low')
    for i, z in enumerate((-2.2, -4.6, -7.0, -9.2)):
        stage.light((0, 1.86, z), (0, -1, z), (1.4, 0.3), (1.0, 0.78, 0.50), 46 if i else 70, 'hall')
    stage.light((-2.2, 1.2, -5.2), (0, 0, -9.5), (0.5, 2.4), (1.0, 0.86, 0.70), 120, 'strip')
    stage.light((2.2, -1.5, -7.6), (0, 0, -9.5), (1.6, 0.4), (1.0, 0.13, 0.06), 26, 'red')
    stage.haze((5.4, 3.9, 13.5), (0, 0.05, -4.9), 0.012, (1.0, 0.92, 0.82))
    dust(stage, 150, (3.0, 2.6, 9.0), (0, 0, -2.6), n, (0.002, 0.006))


# ------------------------------------------------------------------------------------------------ press
def belt(circles, start, exit_angle, lead, tail):
    """Path of the paper over and under the drums: list of (x, y) points a fixed step apart, with headings"""
    pts = []
    heads = []
    step = 0.02
    angles = [start]
    for (c1, r1, s1), (c2, r2, s2) in zip(circles, circles[1:]):
        dx, dy = c2[0] - c1[0], c2[1] - c1[1]
        angles.append(math.atan2(dy, dx) - math.asin((s1 * r1 - s2 * r2) / math.hypot(dx, dy)))
    angles.append(exit_angle)

    def on(circle, a):
        c, r, s = circle
        return c[0] - s * r * math.sin(a), c[1] + s * r * math.cos(a)
    x, y = on(circles[0], start)
    for i in range(int(lead / step), 0, -1):
        pts.append((x - i * step * math.cos(start), y - i * step * math.sin(start)))
        heads.append(start)
    for i, circle in enumerate(circles):
        a, b = angles[i], angles[i + 1]
        count = max(1, int(abs(b - a) * circle[1] / step))
        for k in range(count):
            t = lerp(a, b, k / count)
            pts.append(on(circle, t))
            heads.append(t)
        here = on(circle, b)
        if i + 1 < len(circles):
            there = on(circles[i + 1], b)
            span = math.dist(here, there)
        else:
            there, span = (here[0] + tail * math.cos(b), here[1] + tail * math.sin(b)), tail
        for k in range(int(span / step)):
            f = k * step / span
            pts.append((lerp(here[0], there[0], f), lerp(here[1], there[1], f)))
            heads.append(b)
    return pts, heads, step


def printed(name, file, glow=0.25):
    """Thin paper: lit from the front, and showing light from behind"""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    t = m.node_tree
    t.nodes.clear()
    img = t.nodes.new('ShaderNodeTexImage')
    img.image = bpy.data.images.load(os.path.join(TEX, file))
    d = t.nodes.new('ShaderNodeBsdfPrincipled')
    d.inputs['Roughness'].default_value = 0.85
    d.inputs['Specular IOR Level'].default_value = 0.2
    tr = t.nodes.new('ShaderNodeBsdfTranslucent')
    mix = t.nodes.new('ShaderNodeMixShader')
    mix.inputs[0].default_value = glow
    t.links.new(img.outputs[0], d.inputs['Base Color'])
    t.links.new(img.outputs[0], tr.inputs[0])
    t.links.new(d.outputs[0], mix.inputs[1])
    t.links.new(tr.outputs[0], mix.inputs[2])
    t.links.new(mix.outputs[0], t.nodes.new('ShaderNodeOutputMaterial').inputs[0])
    return m


def leaf(name, w, h, mat, curl=0.0, wave=0.0, seed=0, nu=14, nv=14):
    """A sheet in Blender's XY plane, w along X; bent so that it catches the light"""
    r = random.Random(seed)
    p = [r.uniform(0, 6) for _ in range(3)]
    verts, uvs, faces = [], [], []
    for j in range(nv + 1):
        for i in range(nu + 1):
            u, v = i / nu, j / nv
            z = curl * (2 * v - 1) ** 2 * h + wave * w * (math.sin(u * 5 + p[0]) * math.cos(v * 4 + p[1]) + 0.5 * math.sin(u * 9 + v * 7 + p[2]))
            verts.append(((u - 0.5) * w, (v - 0.5) * h, z))
            uvs.append((u, v))
    for j in range(nv):
        for i in range(nu):
            a = j * (nu + 1) + i
            faces.append((a, a + 1, a + nu + 2, a + nu + 1))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    layer = mesh.uv_layers.new(name='uv')
    for loop in mesh.loops:
        layer.data[loop.index].uv = uvs[loop.vertex_index]
    mesh.shade_smooth()
    mesh.materials.append(mat)
    return mesh


def gear(k, x, y, z, r, teeth, mat='iron', d=0.22):
    out = []
    for i in range(teeth * 4):
        a = TAU * i / (teeth * 4)
        q = r * (1.07 if i % 4 in (1, 2) else 0.94)
        out.append((q * math.cos(a), q * math.sin(a)))
    with k.frame(x, y, z, tilt=math.pi / 2):
        k.slab(out, -d / 2, d / 2, mat, 0.008)
        k.lathe([(0.0, d / 2 + 0.10), (r * 0.18, d / 2 + 0.10), (r * 0.22, d / 2), (r * 0.72, d / 2), (r * 0.76, d / 2 + 0.03), (r * 0.86, d / 2 + 0.03)], 0, 0, 0, mat, 48)


def shot_press(stage):
    n = LENGTH['press']
    end = (n - 1) / FPS
    A, B, C = ((0.0, 0.0), DRUM, 1), ((2.75, -1.05), 0.92, -1), ((5.35, 0.15), 1.12, 1)
    pts, heads, step = belt([A, B, C], math.radians(-24), math.radians(9), 7.0, 0.30)
    total = len(pts) * step
    wide = 3.3
    for name, (c, r, s) in (('a', A), ('b', B), ('c', C)):
        def drum(k, r=r, first=name == 'a'):
            k.cyl((0, 0, -0.30), (0, 0, -wide), r * 0.985, 'steel', 128)
            for z in (-0.42, -1.27, -2.2, -3.12):
                k.torus(0, 0, z, r * 0.985, 0.012, 'iron', 96, 6, 'z')
            if first:
                drum_end(k)
            else:
                wheel(k, r * 0.74, 0.07, r * 0.26, mat='iron', rim='iron', z=-0.10)
                with k.frame(tilt=math.pi / 2):
                    k.lathe([(r * 0.82, -0.30), (r * 0.82, 0.0), (r * 0.98, 0.03), (r, 0.0), (r, -0.30)], 0, 0, 0, 'steel', 128)
        o = stage.build(f'drum_{name}', drum)
        spin = s * NOTE_SPEED * SLOW / r
        animate(o, n, lambda t, c=c, spin=spin: (P(c[0], c[1], 0), Quaternion((0, 1, 0), spin * t)))
    for x, y, r, teeth, s in ((1.86, 1.16, 0.74, 26, -1), (4.10, -2.0, 0.98, 34, 1), (6.95, -0.75, 0.62, 22, -1), (-1.72, -1.30, 0.80, 28, -1)):
        g = stage.build('gear', lambda k, r=r, teeth=teeth: gear(k, 0, 0, 0, r, teeth))
        animate(g, n, lambda t, x=x, y=y, s=s, r=r: (P(x, y, -0.02), Quaternion((0, 1, 0), s * NOTE_SPEED * SLOW / r * t)))

    def stand(k):
        for z in (0.32, -wide - 0.32):
            for x0, x1 in ((-2.6, -1.9), (1.05, 1.50), (3.75, 4.2), (6.9, 7.5)):
                k.box(x1 - x0, 7.2, 0.18, (x0 + x1) / 2, -0.9, z - (0.62 if z > 0 else 0), 'olive', 0.03)
            k.box(11.5, 0.42, 0.20, 2.4, -2.55, z - (0.62 if z > 0 else 0), 'olive', 0.03)
            k.box(11.5, 0.36, 0.20, 2.4, 2.35, z - (0.62 if z > 0 else 0), 'olive', 0.03)
        k.box(60, 0.1, 40, 0, -4.5, 0, 'concrete')
        k.box(60, 24, 0.3, 0, 5, -16, 'black')
        k.box(0.3, 24, 60, -19, 5, 0, 'black')
        for x in np.arange(-24, 26, 6.0):
            k.box(0.9, 24, 1.4, x, 5, -15.2, 'iron', 0.05)
        for z in np.arange(-15, 16, 6.0):
            k.box(1.4, 24, 0.9, -18.2, 5, z, 'iron', 0.05)
        for i in range(7):
            k.sweep([(-14 + i * 0.4, 6 - i * 0.3, -5 - i), (0, 5.0 - i * 0.24, -5.4 - i), (15, 6.6 - i * 0.3, -5 - i)], 0.06, 'rubber', 8)
    stage.build('stand', stand)
    # Tall factory windows, the only daylight in the hall
    pane = room.Nodes('pane')
    dirt = pane.step(pane.noise(1.3, 6, 0.65), 0.30, 0.75)
    glass = pane.glow((1.0, 0.86, 0.66), pane.lerp(dirt, 0.35, 1.5))
    bm = bmesh.new()

    def panes(at, along):
        for col in range(4):
            for row in range(7):
                c = P(at[0] + along[0] * (col - 1.5) * 0.92, 0.4 + row * 1.12, at[1] + along[1] * (col - 1.5) * 0.92)
                u, v = Vector((along[0], -along[1], 0)) * 0.42, Vector((0, 0, 0.52))
                bm.faces.new([bm.verts.new(c - u - v), bm.verts.new(c + u - v), bm.verts.new(c + u + v), bm.verts.new(c - u + v)])
    for x in np.arange(-21, 24, 6.0):
        panes((x, -15.8), (1, 0))
    for z in np.arange(-12, 13, 6.0):
        panes((-18.8, z), (0, 1))
    mesh = bpy.data.meshes.new('panes')
    bm.to_mesh(mesh)
    bm.free()
    put(mesh, 'panes', [glass])

    papers = [printed(f'note{i}', f'note_{i}.png') for i in (1, 2, 3)]
    pages = [printed(f'page{i}', f'page_{i}.png') for i in range(1, 7)]
    gap = 0.47
    rows = int(total / gap) + 1
    flat = [leaf(f'flat{i}', 0.96, 0.42, papers[i], 0.0, 0.002, i, 10, 4) for i in range(3)]
    r = random.Random(12)
    side = Matrix(((0, 1, 0), (-1, 0, 0), (0, 0, 1))).to_quaternion()

    def on_belt(s, z):
        i = min(len(pts) - 1, max(0, int(s / step)))
        x, y = pts[i]
        a = heads[i]
        # Long side across the web, printed side out
        m = Matrix(((0, math.cos(a), -math.sin(a)), (-1, 0, 0), (0, math.sin(a), math.cos(a))))
        lift = 0.022
        return P(x - lift * math.sin(a), y + lift * math.cos(a), z), m.to_quaternion()
    last = P(pts[-1][0], pts[-1][1], 0)
    out_dir = Vector((math.cos(heads[-1]), 0, math.sin(heads[-1])))
    flying = int(NOTE_SPEED * SLOW * end / gap) + 3
    for lane, z in enumerate((-0.86, -1.84, -2.82)):
        for k in range(-flying, rows):
            s0 = k * gap + r.uniform(-0.01, 0.01)
            o = put(flat[(k + lane) % 3], 'note')
            axis = Vector((r.uniform(-1, 1), r.uniform(-1, 1), r.uniform(-1, 1))).normalized()
            rate, rise = r.uniform(2.0, 8.5), r.uniform(-0.5, 2.2)
            drift = Vector((r.uniform(-1.6, 1.0), r.uniform(-1.5, 1.5), 0))
            wob = r.uniform(0, 6)

            def fly(t, s0=s0, z=z, axis=axis, rate=rate, rise=rise, drift=drift, wob=wob):
                s = s0 + NOTE_SPEED * t
                if s < total:
                    return on_belt(s, z)
                tau = (s - total) / NOTE_SPEED
                p0, q0 = on_belt(total - 0.03, z)
                p = p0 + out_dir * NOTE_SPEED * tau * (1 - 0.10 * tau)
                p += Vector((drift.x, -drift.y, 0)) * tau * min(1.0, tau * 2)
                p.z += rise * tau - 0.9 * tau * tau + 0.12 * math.sin(tau * 7 + wob)
                return p, Quaternion(axis, rate * tau * min(1.0, tau * 3)) @ q0
            animate(o, n, lambda t, fly=fly: fly(t * SLOW), 1)
    # Loose pages adrift around the camera's way
    for k in range(34):
        size = r.uniform(0.75, 1.05)
        mesh = leaf(f'loose{k}', size * 0.75, size, pages[k % 6], r.uniform(-0.10, 0.10), 0.022, k)
        o = put(mesh, 'page')
        u = r.random()
        base = Vector((lerp(0.5, 10.8, u), r.uniform(-1.4, 3.0), r.uniform(-3.6, 3.0)))
        axis = Vector((r.uniform(-1, 1), r.uniform(-1, 1), r.uniform(-0.4, 0.4))).normalized()
        rate, start = r.uniform(0.8, 2.6), Quaternion((r.random() - 0.5, r.random() - 0.5, r.random() - 0.5, r.random() - 0.5)).normalized()
        vel = Vector((r.uniform(0.6, 2.4), r.uniform(-0.2, 0.9), r.uniform(-0.5, 0.5)))
        animate(o, n, lambda t, base=base, axis=axis, rate=rate, start=start, vel=vel:
                (P(base.x + vel.x * t * SLOW, base.y + vel.y * t * SLOW, base.z + vel.z * t * SLOW), Quaternion(axis, rate * t * SLOW) @ start), 1)

    knots = [(-0.9, (0, 0, DRUM * FILL / SPAN + 1.4), (0, 0, -3)), (0.0, (0, 0, DRUM * FILL / SPAN), (0, 0, -3)),
             (1.15, (0.95, 0.42, 3.05), (0.75, 0.05, -2.2)), (2.40, (4.3, 1.45, 3.55), (2.1, 0.0, -1.6)), (3.75, (8.5, 1.75, 2.15), (3.4, 0.2, -1.7)),
             (5.10, (10.6, 1.35, -0.45), (4.6, 0.55, -1.8)), (6.60, (11.2, 1.15, -1.55), (5.4, 0.9, -1.85)), (7.8, (11.4, 1.1, -1.7), (5.6, 0.95, -1.85))]

    def path(t):
        i = max(1, min(len(knots) - 3, next((j for j in range(1, len(knots) - 1) if knots[j + 1][0] >= t), len(knots) - 3)))
        k = [knots[j] for j in (i - 1, i, i + 1, i + 2)]
        h = k[2][0] - k[1][0]
        f = (t - k[1][0]) / h
        out = []
        for part in (1, 2):
            v = []
            for d in range(3):
                p0, p1, p2, p3 = (q[part][d] for q in k)
                m1 = (p2 - p0) / (k[2][0] - k[0][0]) * h
                m2 = (p3 - p1) / (k[3][0] - k[1][0]) * h
                v.append((2 * f ** 3 - 3 * f * f + 1) * p1 + (f ** 3 - 2 * f * f + f) * m1 + (-2 * f ** 3 + 3 * f * f) * p2 + (f ** 3 - f * f) * m2)
            out.append(tuple(v))
        bank = -0.13 * smooth(t, 0.4, 2.3) * (1 - smooth(t, 3.0, 5.4))
        return out[0], out[1], bank
    stage.camera(path, n, lambda t, eye, at: lerp(math.dist(eye, at) * 0.72, 0.40, smooth(t, end - 1.7, end - 0.5)), 4.0,
                 # Still by the time the sheet lies on the lens: the photograph of the same sheet takes over from this picture
                 lambda t: 1.4 * (1 - smooth(t, end - 1.5, end - 0.45)))

    # The last sheet: out of the storm and into the lens, with the word on its head in the middle. It ends at the angle at which
    # it lies in the photograph that follows (`wire` in build_held_things.py; NEAR in src/components/OpeningFilm.tsx).
    telegram = printed('telegram', 'telegram.png', 0.42)
    o = put(leaf('last', 1.28, 0.96, telegram, 0.05, 0.010, 4, 24, 18), 'last')

    head = Vector((-12, 26, 0)) * (1.28 / 104)
    lying = Quaternion((0, 0, 1), 0.05) @ Quaternion((1, 0, 0), math.radians(-26.3)) @ Quaternion((0, 0, 1), math.radians(-1.4))

    def slap(t):
        eye, at, _ = path(t)
        view = (P(*at) - P(*eye)).normalized()
        q = view.to_track_quat('-Z', 'Y')
        # It lies on the lens before the shot ends, and stays
        u = min(1.0, max(0.0, (t - 4.35) / (end - 0.45 - 4.35)))
        d = lerp(6.8, 0.46, 1 - (1 - u) ** 1.7 if u < 1 else 1)
        left = 1 - u
        off = q @ Vector((-1.15 * left ** 1.3, 0.75 * left ** 1.2 * math.cos(left * 4), 0))
        down = smooth(u, 0.3, 1.0)
        turn = q @ Quaternion().slerp(lying, down) @ Euler((5.6 * left ** 1.35, 2.3 * left ** 1.2, 1.55 * left)).to_quaternion()
        return P(*eye) + view * d + off - turn @ (head * down), turn
    animate(o, n, slap, 2)
    stage.light((-3.0, 7.0, -9.0), (4, 0, -1.6), (3.0, 2.0), (1.0, 0.86, 0.66), 3600, 'window')
    stage.light((9.0, 7.5, -10.0), (6, 0, -1.6), (3.0, 2.0), (1.0, 0.86, 0.66), 3000, 'window')
    stage.light((-5.0, 1.0, 5.0), (0, 0, -1), (0.8, 4.0), (1.0, 0.86, 0.70), 620, 'strip')
    stage.light((13.5, 4.6, 3.5), (8, 0.6, -1.6), (3.0, 1.6), (1.0, 0.90, 0.78), 420, 'front')
    stage.light((3.0, -4.0, -6.0), (3, 0, -1.6), (8.0, 1.0), (1.0, 0.13, 0.06), 420, 'red')
    stage.haze((44, 13, 34), (-3, 2, -1.5), 0.0055, (1.0, 0.90, 0.78))


# ------------------------------------------------------------------------------------------------ main
def photograph(stage, path):
    """Somebody stood beside the press with a camera"""
    scene = stage.scene
    scene.frame_set(108)
    for o in bpy.data.objects:
        if o.name.startswith(('page', 'last')):
            o.hide_render = True
    eye, at = P(6.6, 2.9, 4.2), P(2.2, -0.5, -1.7)
    lens = bpy.data.cameras.new('photograph')
    lens.sensor_fit, lens.angle, lens.clip_end = 'HORIZONTAL', math.radians(42), 200
    lens.dof.use_dof, lens.dof.focus_distance, lens.dof.aperture_fstop = True, (at - eye).length * 0.93, 5.6
    scene.camera = bpy.data.objects.new('photograph', lens)
    scene.camera.location, scene.camera.rotation_euler = eye, (at - eye).to_track_quat('-Z', 'Y').to_euler()
    scene.collection.objects.link(scene.camera)
    scene.render.resolution_x, scene.render.resolution_y = 1433, 1000
    scene.render.motion_blur_shutter = 0.16
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)


def main():
    stick_to_objects()
    prop_kit.Nodes.K = 2.4
    shot = 'press' if arg('--photograph') else arg('--shot')
    stage = Stage()
    {'coin': shot_coin, 'vault': shot_vault, 'press': shot_press}[shot](stage)
    scene = stage.scene
    scene.render.fps = FPS
    scene.render.resolution_x, scene.render.resolution_y = 1280, 720
    scene.render.resolution_percentage = int(arg('--percent', 100))
    scene.cycles.samples = int(arg('--samples', 48))
    scene.cycles.use_denoising = True
    scene.cycles.denoiser = 'OPENIMAGEDENOISE'
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.03
    scene.cycles.max_bounces, scene.cycles.volume_bounces = 5, 0
    scene.cycles.sample_clamp_indirect = 4.0
    scene.render.use_persistent_data = True
    scene.render.use_motion_blur = arg('--still') is None
    scene.render.motion_blur_shutter = 0.55
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.look = 'AgX - Medium High Contrast'
    scene.render.image_settings.file_format = 'PNG'
    if arg('--photograph'):
        return photograph(stage, os.path.abspath(arg('--photograph')))
    out = arg('--out')
    os.makedirs(out, exist_ok=True)
    first, last = (int(v) for v in arg('--frames', f"1-{LENGTH[shot]}").split('-'))
    for f in range(first, last + 1, int(arg('--step', 1))):
        scene.frame_set(f)
        scene.render.filepath = os.path.join(out, f'{shot}_{f:03d}.png')
        bpy.ops.render.render(write_still=True)
        print('FRAME', shot, f, flush=True)


main()
