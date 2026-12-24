"""
What is read or decided in this game lies on a table: a book, a newspaper, forms, a clipboard. Each is modelled in Blender,
in centimetres, wrapped in the surfaces of surface_kit.py and photographed from where somebody at the table would look at it.

    python scripts/surface_kit.py DIR/tex                    (numpy, Pillow; once)
    blender -b --factory-startup -P scripts/build_held_things.py -- --work DIR --only book [--wide 2880 --samples 192 --cpu 5]
    python scripts/cut_held_things.py DIR public/assets/site

A page stands for 100 units of height, as in the page's stylesheet. Words are not part of the pictures: the page prints them on
the paper, so for every surface with words DIR/held.json says how it lies in the picture, and how it bends.
"""
import json
import math
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import build_site_pictures as site  # noqa: E402
import prop_kit as kit  # noqa: E402
import props_desk as desk  # noqa: E402
ARGV = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []


def arg(name, default=None):
    return ARGV[ARGV.index(name) + 1] if name in ARGV else default


WORK = arg('--work', '/tmp/held')
UP, TAU = math.pi / 2, 2 * math.pi
# A unit of the page in the measures of prop_kit.py
U = 0.044
TEX = os.path.join(WORK, 'tex')

# The camera: how far away the eye is, in units, and how steeply it looks down. What hangs is seen straight on.
FOCAL = 50 / math.tan(math.radians(14))
TABLE = 64.0
rad = math.radians
sinp, cosp = 1.0, 0.0


def look(pitch):
    global sinp, cosp
    sinp, cosp = math.sin(rad(pitch)), math.cos(rad(pitch))


look(TABLE)


def rounded(w, d, r, n=5):
    """Outline with round corners, (x, z)"""
    out = []
    for cx, cz, a0 in ((w / 2 - r, d / 2 - r, 0), (-w / 2 + r, d / 2 - r, 1), (-w / 2 + r, -d / 2 + r, 2), (w / 2 - r, -d / 2 + r, 3)):
        for i in range(n + 1):
            a = UP * (a0 + i / n)
            out.append((cx + r * math.cos(a), cz + r * math.sin(a)))
    return out


# --------------------------------------------------------------------------------------------- materials
class Mat:
    """A principled surface out of pictures"""

    def __init__(self, name):
        self.mat = bpy.data.materials.new(name)
        self.mat.use_nodes = True
        self.t = self.mat.node_tree
        self.t.nodes.clear()
        self.out = self.t.nodes.new('ShaderNodeOutputMaterial')
        self.bsdf = self.t.nodes.new('ShaderNodeBsdfPrincipled')
        self.t.links.new(self.bsdf.outputs[0], self.out.inputs[0])

    def node(self, kind, **props):
        n = self.t.nodes.new(kind)
        for k, v in props.items():
            setattr(n, k, v)
        return n

    def link(self, a, b):
        self.t.links.new(a, b)

    def image(self, path, data=False, uv='UVMap', scale=(1.0, 1.0)):
        im = bpy.data.images.load(path, check_existing=True)
        im.colorspace_settings.name = 'Non-Color' if data else 'sRGB'
        t = self.node('ShaderNodeTexImage', image=im, interpolation='Cubic')
        where = self.node('ShaderNodeUVMap', uv_map=uv)
        m = self.node('ShaderNodeMapping')
        m.inputs['Scale'].default_value = (*scale, 1.0)
        self.link(where.outputs[0], m.inputs[0])
        self.link(m.outputs[0], t.inputs[0])
        return t.outputs[0]

    def set(self, **values):
        for k, v in values.items():
            self.bsdf.inputs[k.replace('_', ' ')].default_value = v
        return self


def surface(name, picture, rough=0.9, spec=0.25, bump=1.0, scale=(1.0, 1.0), through=0.0, sheen=0.0, gain=1.0, shine=None, holes=False):
    """
    `picture` is one of surface_kit's: its colour, its relief, and how many centimetres that is from top to bottom. With `holes`
    there is only paper where the picture says so.
    """
    m = Mat(name)
    path = os.path.join(TEX, picture)
    color = m.image(path + '.png', scale=scale)
    if holes:
        m.link(color.node.outputs['Alpha'], m.bsdf.inputs['Alpha'])
    if gain != 1.0:
        g = m.node('ShaderNodeVectorMath', operation='SCALE')
        m.link(color, g.inputs[0])
        g.inputs['Scale'].default_value = gain
        color = g.outputs[0]
    m.link(color, m.bsdf.inputs['Base Color'])
    m.set(Roughness=rough)
    m.bsdf.inputs['Specular IOR Level'].default_value = spec
    if sheen:
        m.bsdf.inputs['Sheen Weight'].default_value = sheen
        m.bsdf.inputs['Sheen Roughness'].default_value = 0.45
    height = path + '_height.png'
    if os.path.exists(height) and bump:
        with open(path + '.json') as f:
            span = json.load(f)['span'] / 10
        b = m.node('ShaderNodeBump')
        b.inputs['Strength'].default_value = 1.0
        b.inputs['Distance'].default_value = span * bump
        m.link(m.image(height, True, scale=scale), b.inputs['Height'])
        m.link(b.outputs[0], m.bsdf.inputs['Normal'])
        m.normal = b.outputs[0]
    if shine:
        # Worn smooth where the picture is dark
        ramp = m.node('ShaderNodeMapRange')
        m.link(color, ramp.inputs[0])
        ramp.inputs['From Max'].default_value = shine[0]
        ramp.inputs['To Min'].default_value, ramp.inputs['To Max'].default_value = shine[1], shine[2]
        m.link(ramp.outputs[0], m.bsdf.inputs['Roughness'])
    if through:
        # Thin paper: some of the light comes out on the other side
        mix, t = m.node('ShaderNodeMixShader'), m.node('ShaderNodeBsdfTranslucent')
        m.link(color, t.inputs['Color'])
        mix.inputs[0].default_value = through
        m.link(m.bsdf.outputs[0], mix.inputs[1])
        m.link(t.outputs[0], mix.inputs[2])
        if holes:
            # Ensure cut-out regions (Alpha = 0) are 100% transparent with zero translucent haze
            cut, trans = m.node('ShaderNodeMixShader'), m.node('ShaderNodeBsdfTransparent')
            m.link(color.node.outputs['Alpha'], cut.inputs[0])
            m.link(trans.outputs[0], cut.inputs[1])
            m.link(mix.outputs[0], cut.inputs[2])
            m.link(cut.outputs[0], m.out.inputs[0])
        else:
            m.link(mix.outputs[0], m.out.inputs[0])
    return m.mat


def flat(name, color, rough=0.5, metal=0.0, spec=0.5, sheen=0.0, coat=0.0):
    m = Mat(name)
    m.bsdf.inputs['Base Color'].default_value = (*color, 1.0)
    m.set(Roughness=rough, Metallic=metal)
    m.bsdf.inputs['Specular IOR Level'].default_value = spec
    m.bsdf.inputs['Sheen Weight'].default_value = sheen
    m.bsdf.inputs['Coat Weight'].default_value = coat
    return m.mat


# ---------------------------------------------------------------------------------------------- geometry
def add(name, verts, faces, uvs, mat, smooth=True):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], [tuple(f) for f in faces])
    if uvs is not None:
        layer = me.uv_layers.new(name='UVMap')
        layer.data.foreach_set('uv', np.asarray(uvs, np.float32)[np.asarray(faces).ravel()].ravel())
    if smooth:
        me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    me.update()
    o = bpy.data.objects.new(name, me)
    if mat:
        me.materials.append(mat)
    bpy.context.scene.collection.objects.link(o)
    return o


def grid(name, pos, mat, uv=None, hole=None, flip=False):
    """`pos` is rows x columns x 3, the first row being the far one. `hole` leaves out squares."""
    nv, nu = pos.shape[:2]
    if uv is None:
        u, v = np.meshgrid(np.linspace(0, 1, nu), np.linspace(1, 0, nv))
        uv = np.stack([u, v], -1)
    i = (np.arange(nv - 1)[:, None] * nu + np.arange(nu - 1)[None]).ravel()
    if hole is not None:
        i = i[~hole.ravel()]
    f = np.stack([i, i + nu, i + nu + 1, i + 1], -1)
    if flip:
        f = f[:, ::-1]
    return add(name, pos.reshape(-1, 3), f, uv.reshape(-1, 2), mat)


def box(name, x0, x1, y0, y1, z0, z1, mat, r=0.0, seg=3):
    bpy.ops.mesh.primitive_cube_add(size=1)
    o = bpy.context.active_object
    o.name = name
    o.scale = (x1 - x0, y1 - y0, z1 - z0)
    o.location = ((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)
    bpy.ops.object.transform_apply(scale=True)
    if r:
        b = o.modifiers.new('round', 'BEVEL')
        b.width, b.segments = r, seg
        bpy.ops.object.shade_smooth()
    o.data.materials.append(mat)
    return o


def tube(name, points, r, mat, seg=12, closed=False, flat_=None):
    """A round cord along points; `flat_` makes a ribbon of that width out of it"""
    cu = bpy.data.curves.new(name, 'CURVE')
    cu.dimensions = '3D'
    s = cu.splines.new('NURBS')
    s.points.add(len(points) - 1)
    for p, q in zip(s.points, points):
        p.co = (*q, 1.0)
    s.use_endpoint_u, s.order_u, s.use_cyclic_u = True, 4, closed
    s.resolution_u = 12
    if flat_:
        cu.extrude = flat_ / 2
    else:
        cu.bevel_depth, cu.bevel_resolution, cu.use_fill_caps = r, seg // 4, True
    o = bpy.data.objects.new(name, cu)
    cu.materials.append(mat)
    bpy.context.scene.collection.objects.link(o)
    return o


def waves(u, v, seed, much):
    """How a sheet that is not quite flat lies: long soft swells"""
    r = np.random.default_rng(seed)
    h = np.zeros_like(u)
    for k in range(5):
        a, f, p = r.uniform(0, 2 * np.pi), r.uniform(2.2, 6.5), r.uniform(0, 2 * np.pi)
        h += np.sin((np.cos(a) * u + np.sin(a) * v) * f + p) / (k + 1.6)
    return much * h


# ------------------------------------------------------------------------------------------ where words go
PRINTS = {}


def lies(name, pos, size, unit):
    """
    Remembers a surface with words: the plane it nearly is, and where on it each place of the sheet comes to lie. `size` is the
    sheet's in units. The page turns a flat box into that plane, and bends it by the difference.
    """
    PRINTS[name] = dict(pos=np.asarray(pos, float) / unit, size=size)


def seen(p):
    """Units in the picture, from its middle, y down; and the depth towards the eye"""
    x, y, z = p[..., 0], p[..., 1], p[..., 2]
    up, near = y * sinp + z * cosp, z * sinp - y * cosp
    k = FOCAL / (FOCAL - near)
    return np.stack([x * k, -up * k], -1)


def to_page(q, shift):
    """World to the page's own 3D space: x right, y down, z to the eye"""
    x, y, z = q[..., 0], q[..., 1] - shift, q[..., 2]
    return np.stack([x, -(y * sinp + z * cosp), z * sinp - y * cosp], -1)


def fit(name, shift):
    """
    The plane as rotations and a move, and the map of what the page has to shift by. A pixel of the flat box at p has to show
    what is printed at p + d(p).
    """
    pos, (w, h) = PRINTS[name]['pos'], PRINTS[name]['size']
    nv, nu = pos.shape[:2]
    q = to_page(pos, shift)
    u, v = np.meshgrid((np.linspace(0, 1, nu) - 0.5) * w, (np.linspace(0, 1, nv) - 0.5) * h)
    # Best rigid fit of the flat sheet to where its points are
    A, B = np.stack([u, v, 0 * u], -1).reshape(-1, 3), q.reshape(-1, 3)
    ca, cb = A.mean(0), B.mean(0)
    U, _, Vt = np.linalg.svd((A - ca).T @ (B - cb))
    d = np.sign(np.linalg.det(Vt.T @ U.T))
    R = Vt.T @ np.diag([1, 1, d]) @ U.T
    T = cb - R @ ca
    # R = Rx(a) Ry(b) Rz(c), as in rotateX() rotateY() rotateZ()
    b = math.asin(max(-1.0, min(1.0, R[0, 2])))
    a = math.atan2(-R[1, 2], R[2, 2])
    c = math.atan2(-R[0, 1], R[0, 0])
    # Where each point is seen, taken back into the flat box
    k = FOCAL / (FOCAL - q[..., 2])
    sx, sy = q[..., 0] * k, q[..., 1] * k
    H = np.array([[R[0, 0], R[0, 1], T[0]], [R[1, 0], R[1, 1], T[1]], [-R[2, 0] / FOCAL, -R[2, 1] / FOCAL, 1 - T[2] / FOCAL]])
    inv = np.linalg.inv(H)
    p = np.stack([sx, sy, np.ones_like(sx)], -1) @ inv.T
    p = p[..., :2] / p[..., 2:]
    gw, gh = 129, 129
    du, dv, have = np.zeros((gh, gw)), np.zeros((gh, gw)), np.zeros((gh, gw), bool)
    tu, tv = (np.linspace(0, 1, gw) - 0.5) * w, (np.linspace(0, 1, gh) - 0.5) * h
    P0 = p.reshape(-1, 2)
    S0 = np.stack([u, v], -1).reshape(-1, 2)
    i = (np.arange(nv - 1)[:, None] * nu + np.arange(nu - 1)[None]).ravel()
    for tri in (np.stack([i, i + nu, i + nu + 1], -1), np.stack([i, i + nu + 1, i + 1], -1)):
        for t in tri:
            a_, b_, c_ = P0[t]
            lo, hi = np.minimum(np.minimum(a_, b_), c_), np.maximum(np.maximum(a_, b_), c_)
            x0, x1 = np.searchsorted(tu, lo[0] - 1e-6), np.searchsorted(tu, hi[0] + 1e-6)
            y0, y1 = np.searchsorted(tv, lo[1] - 1e-6), np.searchsorted(tv, hi[1] + 1e-6)
            if x1 <= x0 or y1 <= y0:
                continue
            X, Y = np.meshgrid(tu[x0:x1], tv[y0:y1])
            det = (b_[1] - c_[1]) * (a_[0] - c_[0]) + (c_[0] - b_[0]) * (a_[1] - c_[1])
            if abs(det) < 1e-12:
                continue
            l0 = ((b_[1] - c_[1]) * (X - c_[0]) + (c_[0] - b_[0]) * (Y - c_[1])) / det
            l1 = ((c_[1] - a_[1]) * (X - c_[0]) + (a_[0] - c_[0]) * (Y - c_[1])) / det
            l2 = 1 - l0 - l1
            ok = (l0 > -1e-4) & (l1 > -1e-4) & (l2 > -1e-4)
            s = l0[..., None] * S0[t[0]] + l1[..., None] * S0[t[1]] + l2[..., None] * S0[t[2]]
            du[y0:y1, x0:x1][ok] = (s[..., 0] - X)[ok]
            dv[y0:y1, x0:x1][ok] = (s[..., 1] - Y)[ok]
            have[y0:y1, x0:x1][ok] = True
    # Beyond the sheet: what is next to it
    for _ in range(140):
        if have.all():
            break
        near = np.zeros_like(du), np.zeros_like(du), np.zeros_like(du)
        for ax, st in ((0, 1), (0, -1), (1, 1), (1, -1)):
            m = np.roll(have, st, ax).astype(float)
            if ax == 0:
                m[0 if st == 1 else -1] = 0
            else:
                m[:, 0 if st == 1 else -1] = 0
            near[0][:] += m * np.roll(du, st, ax)
            near[1][:] += m * np.roll(dv, st, ax)
            near[2][:] += m
        new = ~have & (near[2] > 0)
        du[new], dv[new] = near[0][new] / near[2][new], near[1][new] / near[2][new]
        have |= new
    return dict(size=[w, h], move=[round(float(t), 4) for t in T], turn=[round(math.degrees(t), 4) for t in (a, b, c)]), du, dv


# -------------------------------------------------------------------------------------------------- table
def table(unit, seed=0):
    """Baize with the players' chalk line, and the wooden edge of the table in front of it. Heights: the baize is 0."""
    near = -62.0 * unit
    w, d = 160 * unit, 130 * unit
    m = surface('felt', 'felt', 0.96, 0.10, 1.0, (w * 2 / 16.0, d / 16.0), sheen=0.25)
    pos = np.zeros((2, 2, 3))
    pos[0, :, 1], pos[1, :, 1] = near + d, near
    pos[:, 0, 0], pos[:, 1, 0] = -w, w
    grid('felt', pos, m)
    # Its hem is folded under
    n = 9
    hem = np.zeros((n, 2, 3))
    a = np.linspace(0, math.pi / 2, n)
    hem[..., 1] = (near - 0.22 * np.sin(a))[:, None]
    hem[..., 2] = (-0.22 * (1 - np.cos(a)))[:, None]
    hem[:, 0, 0], hem[:, 1, 0] = -w, w
    u, v = np.meshgrid([0, 1], np.linspace(0, -0.35 / d, n))
    grid('hem', hem, m, np.stack([u, v], -1))
    boards = surface('boards', 'boards', 0.42, 0.45, 1.0, (w * 2 / 60.0, 1.0), shine=(0.10, 0.34, 0.62))
    pos = np.zeros((2, 2, 3))
    pos[0, :, 1], pos[1, :, 1] = near + 1.0, near + 1.0 - 36.0
    pos[:, 0, 0], pos[:, 1, 0] = -w, w
    pos[..., 2] = -0.24
    grid('boards', pos, boards)
    chalk = surface('chalk', 'chalk', 0.98, 0.1, 1.0, (w * 2 / 24.0, 1.0))
    line = np.zeros((2, 2, 3))
    y = near + 1.05
    line[0, :, 1], line[1, :, 1] = y + 0.16, y - 0.16
    line[:, 0, 0], line[:, 1, 0] = -w, w
    line[..., 2] = 0.004
    grid('chalk', line, chalk)


def ground(unit):
    """The table itself takes words too, in chalk"""
    x, y = np.meshgrid(np.linspace(-85, 85, 3), np.linspace(56, -56, 3))
    lies('table', np.stack([x * unit, y * unit, 0 * x], -1), (170, 112), unit)


class Things:
    """Metal, wood and china, modelled with the kit of the game's own props; one of its units is `scale` centimetres here."""

    def __init__(self, scale):
        self.scale = scale
        kit.Nodes.K = 6.0 / scale
        self.materials = stuff()
        self.k = kit.Kit(self.materials)

    def __enter__(self):
        return self.k

    def __exit__(self, *_):
        me = bpy.data.meshes.new('things')
        bmesh.ops.triangulate(self.k.bm, faces=[f for f in self.k.bm.faces if len(f.verts) > 4])
        bmesh.ops.scale(self.k.bm, vec=(self.scale,) * 3, verts=self.k.bm.verts)
        self.k.bm.to_mesh(me)
        self.k.bm.free()
        for m in self.materials.values():
            me.materials.append(m)
        o = bpy.data.objects.new('things', me)
        bpy.context.scene.collection.objects.link(o)


def key_top(name, light, dark, glow=0.0):
    """Old ivory, or the same with a lamp behind it"""
    m = kit.plain(name, dark, light, 0.40, 1.6, 0.5, grime=0.75, relief=0.08)
    if glow:
        for node in m.node_tree.nodes:
            if node.type == 'BSDF_PRINCIPLED':
                node.inputs['Emission Color'].default_value = (1.0, 0.50, 0.13, 1.0)
                node.inputs['Emission Strength'].default_value = glow
    return m


def glass():
    """Clear, and shining where it mirrors the lamp"""
    m = bpy.data.materials.new('lens')
    m.use_nodes = True
    t = m.node_tree
    t.nodes.clear()
    clear, gloss, mix, how, out = (t.nodes.new(k) for k in ('ShaderNodeBsdfTransparent', 'ShaderNodeBsdfGlossy', 'ShaderNodeMixShader', 'ShaderNodeFresnel', 'ShaderNodeOutputMaterial'))
    clear.inputs[0].default_value = (0.86, 0.90, 0.86, 1)
    gloss.inputs['Roughness'].default_value = 0.05
    how.inputs[0].default_value = 1.6
    t.links.new(how.outputs[0], mix.inputs[0])
    t.links.new(clear.outputs[0], mix.inputs[1])
    t.links.new(gloss.outputs[0], mix.inputs[2])
    t.links.new(mix.outputs[0], out.inputs[0])
    return m


def stuff():
    m = kit.make_materials()
    m['lens'] = glass()
    m.update({
        'plate': site.enamel('plate', (0.560, 0.490, 0.350), 0.42, 0.24),
        'dull_plate': site.enamel('dull_plate', (0.470, 0.405, 0.285), 0.34, 0.46),
        'push': site.enamel('push', (0.420, 0.026, 0.016), 0.22, 0.12),
        'housing': kit.painted('housing', (0.074, 0.077, 0.066), wear=0.60, rust=0.56, gloss=0.52),
        'engraved': kit.plain('engraved', (0.012, 0.011, 0.010), (0.026, 0.023, 0.020), 0.62, 2.0, 0.35, grime=0.5, relief=0.12),
        'key': key_top('key', (0.400, 0.325, 0.210), (0.300, 0.235, 0.145)),
        'key_lit': key_top('key_lit', (0.520, 0.380, 0.190), (0.420, 0.290, 0.130), 0.26),
        'beacon': kit.plain('beacon', (0.110, 0.006, 0.004), (0.230, 0.014, 0.009), 0.12, 2.0, 0.6, grime=0.3, relief=0.05),
        'glazed': kit.plain('glazed', (0.330, 0.300, 0.235), (0.520, 0.480, 0.385), 0.20, 1.2, 0.5, grime=0.5, relief=0.05),
        'lacquer': kit.plain('lacquer', (0.024, 0.008, 0.005), (0.070, 0.022, 0.012), 0.22, 1.4, 0.5, grime=0.5, grain=(0.4, 3.0, 3.0), relief=0.15),
    })
    return m


class Pile:
    """How high things lie by now, so that the next sheet comes to rest on them and nothing goes through anything"""
    CELL, HALF = 0.25, (70.0, 45.0)

    def __init__(self):
        self.z = np.full((int(2 * self.HALF[1] / self.CELL), int(2 * self.HALF[0] / self.CELL)), -1.0)

    def cells(self, x, y):
        h, w = self.z.shape
        return np.clip(((y + self.HALF[1]) / self.CELL).astype(int), 0, h - 1), np.clip(((x + self.HALF[0]) / self.CELL).astype(int), 0, w - 1)

    @staticmethod
    def most(z, times):
        for _ in range(times):
            p = np.pad(z, 1, mode='edge')
            z = np.max([p[1:-1, 1:-1], p[:-2, 1:-1], p[2:, 1:-1], p[1:-1, :-2], p[1:-1, 2:]], 0)
        return z

    def rest(self, x, y, z, gap=0.012):
        """Lift `z` where something is under it, then remember it"""
        under = self.most(self.z, 5)
        for _ in range(3):
            p = np.pad(under, 1, mode='edge')
            under = (p[1:-1, 1:-1] * 2 + p[:-2, 1:-1] + p[2:, 1:-1] + p[1:-1, :-2] + p[1:-1, 2:]) / 6
        j, i = self.cells(x, y)
        fx, fy = (x + self.HALF[0]) / self.CELL - 0.5, (y + self.HALF[1]) / self.CELL - 0.5
        i0, j0 = np.clip(np.floor(fx).astype(int), 0, under.shape[1] - 2), np.clip(np.floor(fy).astype(int), 0, under.shape[0] - 2)
        tx, ty = np.clip(fx - i0, 0, 1), np.clip(fy - j0, 0, 1)
        low = (under[j0, i0] * (1 - tx) + under[j0, i0 + 1] * tx) * (1 - ty) + (under[j0 + 1, i0] * (1 - tx) + under[j0 + 1, i0 + 1] * tx) * ty
        # A soft maximum: paper does not know kinks
        d = z - (low + gap)
        z = low + gap + 0.5 * (d + np.sqrt(d * d + 0.0016))
        new = np.full_like(self.z, -1.0)
        np.maximum.at(new, (j, i), z)
        self.z = np.maximum(self.z, self.most(new, 1))
        return z


PILE = Pile()


def sheet(name, size, at, turn, mat, unit, z=0.02, swell=0.05, seed=0, corners=(0, 0, 0, 0), reach=5.0, folds=(), n=(120, 150), words=None, thick=0.0, under=None, r=0.0, alone=False):
    """
    A loose sheet on the table. `corners` is how far each of them stands up (far left, far right, near left, near right).
    `folds` are (axis, where, how high the crease stands, how far the paper takes to come down again).
    """
    w, h = size[0] * unit, size[1] * unit
    nu, nv = n
    u, v = np.meshgrid(np.linspace(0, 1, nu), np.linspace(0, 1, nv))
    x, y = (u - 0.5) * w, (0.5 - v) * h
    if r:
        # Round corners: what is beyond the arc is drawn back to it
        for sx in (-1, 1):
            for sy in (-1, 1):
                cx, cy = sx * (w / 2 - r), sy * (h / 2 - r)
                dx, dy = (x - cx) * sx, (y - cy) * sy
                far = np.maximum(np.hypot(dx, dy), 1e-9)
                k = np.where((dx > 0) & (dy > 0) & (far > r), r / far, 1.0)
                x, y = np.where(k < 1, cx + sx * dx * k, x), np.where(k < 1, cy + sy * dy * k, y)
    wave = waves(u * w / 18, v * h / 18, seed + 1, 1.0)
    up = z + swell * (wave - wave.min())
    for k, (cu, cv) in zip(corners, ((0, 0), (1, 0), (0, 1), (1, 1))):
        if k:
            d = np.hypot((u - cu) * w, (v - cv) * h)
            up = up + k * np.clip(1 - d / reach, 0, 1) ** 1.9
    for axis, where, high, far in folds:
        d = np.abs((x if axis == 'x' else y) - where * unit)
        up = up + high * np.exp(-d / far)
    c, s = math.cos(turn), math.sin(turn)
    px, py = c * x - s * y + at[0] * unit, s * x + c * y + at[1] * unit
    if not alone:
        up = PILE.rest(px, py, up)
    pos = np.stack([px, py, up], -1)
    o = grid(name, pos, mat)
    if thick:
        m = o.modifiers.new('thick', 'SOLIDIFY')
        m.thickness, m.offset = thick, -1
        if under:
            o.data.materials.append(under)
            m.material_offset_rim = 1
    if words:
        lies(words, pos, size, unit)
    return o


def slab(name, outline, z0, z1, mat, tile=(1.0, 1.0), r=0.0, along='x', shift=(0.0, 0.0)):
    """A flat piece cut to `outline` (centimetres). The picture on it repeats every `tile` centimetres, its grain running along `along`."""
    bm = bmesh.new()
    a = [bm.verts.new((x, y, z0)) for x, y in outline]
    b = [bm.verts.new((x, y, z1)) for x, y in outline]
    k = len(outline)
    bm.faces.new(a[::-1])
    bm.faces.new(b)
    for i in range(k):
        bm.faces.new((a[i], a[(i + 1) % k], b[(i + 1) % k], b[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if r:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=r, segments=3, affect='EDGES', profile=0.5)
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
    layer = bm.loops.layers.uv.new('UVMap')
    bm.normal_update()
    for f in bm.faces:
        n_ = [abs(q) for q in f.normal]
        for loop in f.loops:
            p = loop.vert.co
            if n_[2] >= max(n_[0], n_[1]):
                q = (p.x, p.y)
            elif n_[1] >= n_[0]:
                q = (p.x, p.z + p.y)
            else:
                q = (p.z + p.x, p.y)
            if along == 'y':
                q = (q[1], -q[0])
            loop[layer].uv = (q[0] / tile[0] + shift[0], q[1] / tile[1] + shift[1])
        f.smooth = bool(r)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(mat)
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    if r:
        o.modifiers.new('soft', 'WEIGHTED_NORMAL').keep_sharp = True
    return o


def square(x0, x1, y0, y1):
    return [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]


def soft(w, h, r, at=(0.0, 0.0), n=8):
    """A rectangle with round corners"""
    return [(x + at[0], -z + at[1]) for x, z in rounded(w, h, r, n)][::-1]


def clip(at, turn, unit, long_=3.2, wide=0.8, z=0.12):
    """A paper clip, pushed over the edge of a sheet"""
    m = flat('wire', (0.46, 0.45, 0.42), 0.28, 1.0)
    w, l_ = wide / 2, long_ / 2
    pts = [(w * 0.62, -l_ * 0.10, 0.02)]
    pts += [(w * 0.62, l_ * 0.62, 0.05)] + [(0.62 * w * math.cos(t), l_ * 0.62 + 0.62 * w * math.sin(t), 0.06) for t in np.linspace(0.3, math.pi - 0.3, 6)]
    pts += [(-w * 0.62, l_ * 0.62, 0.05), (-w * 0.62, -l_ * 0.55, 0.02)] + [(-0.62 * w * math.cos(t) + 0.19 * w * (1 - math.cos(t)), -l_ * 0.55 - 0.80 * w * math.sin(t), 0.02) for t in np.linspace(0.3, math.pi - 0.3, 6)]
    pts += [(w, -l_ * 0.55, 0.03), (w, l_ * 0.80, 0.05)] + [(w * math.cos(t), l_ * 0.80 + w * math.sin(t), 0.04) for t in np.linspace(0.3, math.pi - 0.3, 6)]
    pts += [(-w, l_ * 0.80, -0.02), (-w, -l_ * 0.05, -0.06)]
    c, s = math.cos(turn), math.sin(turn)
    line = [(at[0] * unit + c * x - s * y, at[1] * unit + s * x + c * y, z + q) for x, y, q in pts]
    return tube('clip', line, 0.045, m, 12)


def behind(k, cx, d):
    """The cable of the push button, off the near side of the table"""
    k.sweep(kit.curve([(cx - 0.1, 0.13, -d / 2 + 0.02), (cx - 0.1, 0.12, -d / 2 - 0.10), (cx + 0.05, 0.035, -d / 2 - 0.26), (cx + 0.42, 0.026, -d / 2 - 0.30), (cx + 0.95, 0.026, -d / 2 - 0.10), (cx + 1.9, 0.026, d / 2)], 50), 0.024, 'rubber', 10)
    k.cyl((cx - 0.1, 0.13, -d / 2 + 0.03), (cx - 0.1, 0.13, -d / 2 - 0.05), 0.045, 'bakelite', 14, 0.036)


def push_button(unit, at, down, aside=False):
    """A box with an enamel plate and a red mushroom that wants a palm. The plate takes the word. Its cable leaves behind it, or `aside`."""
    w, d = 33 * U, 13 * U
    with Things(unit / U) as k, k.frame(at[0] * U, 0.0, -at[1] * U):
        for x in (-1, 1):
            for z in (-1, 1):
                k.cyl((x * (w / 2 - 0.10), 0, z * (d / 2 - 0.10)), (x * (w / 2 - 0.10), 0.03, z * (d / 2 - 0.10)), 0.05, 'rubber', 14)
        k.slab(rounded(w, d, 0.050), 0.025, 0.260, 'grey', 0.014)
        k.slab(rounded(w - 0.050, d - 0.050, 0.034), 0.255, 0.268, 'grey', 0.005)
        for x in (-w / 2 + 0.050, w / 2 - 0.050):
            for z in (-d / 2 + 0.050, d / 2 - 0.050):
                k.screw(x, 0.268, z, 0.016, 'y')
        pw = w * 0.64
        with k.frame(-w / 2 + 0.062 + pw / 2, 0.268, 0):
            k.slab(rounded(pw, d - 0.130, 0.018), 0.0, 0.010, 'plate', 0.004)
            for z in (-1, 1):
                k.box(pw - 0.060, 0.0008, 0.0065, 0, 0.0102, z * (d / 2 - 0.095), 'dymo', 0.0)
            for x in (-1, 1):
                k.box(0.0065, 0.0008, d - 0.183, x * (pw / 2 - 0.030), 0.0102, 0, 'dymo', 0.0)
        cx = w / 2 - 0.232
        k.lathe([(0.190, 0.0), (0.200, 0.010), (0.200, 0.040), (0.186, 0.052), (0.156, 0.052), (0.151, 0.012)], cx, 0.268, 0, 'bright', 56)
        y = 0.268 + (0.004 if down else 0.072)
        k.lathe([(0.0820, -0.06), (0.0820, 0.030), (0.120, 0.034), (0.142, 0.044), (0.150, 0.060), (0.148, 0.076), (0.136, 0.092), (0.112, 0.106), (0.076, 0.117), (0.036, 0.123), (0.0004, 0.125)], cx, y, 0, 'push', 56)
        if aside:
            k.cyl((w / 2 - 0.03, 0.13, 0.02), (w / 2 + 0.07, 0.13, 0.02), 0.045, 'bakelite', 14, 0.036)
            k.sweep(kit.curve([(w / 2 - 0.02, 0.13, 0.02), (w / 2 + 0.12, 0.126, 0.02), (w / 2 + 0.26, 0.050, 0.0), (w / 2 + 0.42, 0.026, -0.05), (w / 2 + 0.80, 0.026, -0.02), (w / 2 + 1.5, 0.026, 0.22)], 50), 0.024, 'rubber', 10)
        else:
            behind(k, cx, d)
    x0 = at[0] + (-w / 2 + 0.062) / U
    high = 0.278 / U
    a, b = np.meshgrid([x0 + 0.9, x0 + pw_u() - 0.9], [at[1] + 4.6, at[1] - 4.6])
    lies('button', np.stack([a * unit, b * unit, 0 * a + high * unit], -1), (pw_u() - 1.8, 9.2), unit)


def pw_u():
    return 33 * 0.64


BUTTON_CUT = 5.0


def button_region(at):
    """The part of the picture that changes when the button goes down"""
    p = np.array([[at[0] + 9.0, at[1] + 9.5, 0], [at[0] + 25.0, at[1] - 9.0, 0], [at[0] + 9.0, at[1] + 9.5, 12], [at[0] + 25.0, at[1] - 9.0, 12]], float)
    q = seen(p)
    return [math.floor(q[:, 0].min()), math.floor(q[:, 1].min()), math.ceil(q[:, 0].max()), min(50, math.ceil(q[:, 1].max()))]


def about(unit, what):
    """What stands about at the edges of the table, half in the dark: real sizes, 20 cm to a unit of the kit"""
    with Things(20.0) as k:
        for name, x, y, *more in what:
            X, Z = x * unit / 20, -y * unit / 20
            with k.frame(X, 0, Z, turn=more[0] if more else 0.0):
                if name == 'mug':
                    k.lathe([(0.0, 0.004), (0.150, 0.0), (0.176, 0.006), (0.190, 0.026), (0.196, 0.060), (0.200, 0.386), (0.2045, 0.398), (0.202, 0.408), (0.195, 0.408), (0.190, 0.398), (0.186, 0.080), (0.170, 0.030), (0.0, 0.026)], 0, 0, 0, 'glazed', 72)
                    k.cyl((0, 0.300, 0), (0, 0.302, 0), 0.187, 'coffee', 56)
                    k.sweep(kit.curve([(0.190, 0.320, 0), (0.285, 0.334, 0), (0.332, 0.240, 0), (0.298, 0.130, 0), (0.192, 0.098, 0)], 40), 0.0220, 'glazed', 14)
                elif name == 'pencil':
                    desk.pencil(k, (-0.44, 0.019, 0), (0.44, 0.017, 0), 0.0190, 'lacquer')
                elif name == 'coin':
                    desk.coin(k, 0, 0, 0.001, 0.068, 'brass')
                elif name == 'coins':
                    for i, (a, b) in enumerate(((0, 0), (0.012, 0.006), (-0.006, 0.010), (0.004, -0.008))):
                        desk.coin(k, a, b, 0.001 + i * 0.0116, 0.068, 'brass')
                    desk.coin(k, 0.19, 0.06, 0.001, 0.068, 'brass')
                elif name == 'stamp':
                    k.box(0.300, 0.036, 0.120, 0, 0.018, 0, 'rubber', 0.004)
                    k.box(0.312, 0.050, 0.132, 0, 0.060, 0, 'handle', 0.010)
                    k.lathe([(0.030, 0.080), (0.026, 0.120), (0.036, 0.180), (0.056, 0.250), (0.064, 0.300), (0.058, 0.350), (0.036, 0.384), (0.0004, 0.394)], 0, 0, 0, 'lacquer', 36)
                elif name == 'pad':
                    k.box(0.560, 0.012, 0.380, 0, 0.006, 0, 'tin', 0.0)
                    for s in (-1, 1):
                        k.box(0.560, 0.060, 0.010, 0, 0.030, s * 0.186, 'tin', 0.003)
                        k.box(0.010, 0.060, 0.380, s * 0.276, 0.030, 0, 'tin', 0.003)
                    k.box(0.520, 0.030, 0.340, 0, 0.026, 0, 'ink', 0.008)
                elif name == 'glasses':
                    for s in (-1, 1):
                        k.torus(s * 0.155, 0.030, 0, 0.112, 0.0060, 'brass', 48, 8)
                        k.cyl((s * 0.155, 0.029, 0), (s * 0.155, 0.031, 0), 0.110, 'lens', 40)
                        k.box(0.018, 0.012, 0.020, s * 0.274, 0.030, 0, 'brass', 0.003)
                    k.sweep(kit.curve([(-0.045, 0.030, -0.02), (0, 0.040, -0.045), (0.045, 0.030, -0.02)], 14), 0.0060, 'brass', 8)
                    for s, y in ((-1, 0.012), (1, 0.019)):
                        k.sweep(kit.curve([(s * 0.278, 0.026, 0.0), (s * 0.270, y, -0.030), (s * 0.05, y, -0.034 + s * 0.012), (-s * 0.17, y, -0.020 + s * 0.030), (-s * 0.245, y, 0.030 + s * 0.030), (-s * 0.262, y, 0.085 + s * 0.030)], 40), 0.0048, 'brass', 8)


# --------------------------------------------------------------------------------------------------- book
EAR = 1.9


def leaf_curve(k, side, page, low, top, n=220):
    """
    Section through leaf `k` of one half of an open book, 0 the lowest and 1 the page that is read: out of the fold, over the
    swell, down to the fore-edge. Points at equal steps along the paper.
    """
    fold, crest, edge, reach = top
    x = np.linspace(0, 1, 900) ** 1.8 * page * 1.02
    up = fold + (crest - fold) * (1 - np.exp(-x / reach)) - (crest - edge) * np.clip(x / page, 0, 1.2) ** 1.5
    down = low + 0.10 * np.exp(-x / 1.4)
    z = down + (up - down) * k
    s = np.concatenate([[0], np.cumsum(np.hypot(np.diff(x), np.diff(z)))])
    at = np.linspace(0, page, n)
    return side * np.interp(at, s, x), np.interp(at, s, z)


def book(unit, at=(0.0, 0.0), turn=0.0, only=None):
    """
    The operator's manual, open near its beginning: cloth over boards, a sewn block that swells out of the fold, its cut edges,
    the leaf that was turned down once, the ribbon.
    """
    page, tall = 68 * unit, 80 * unit
    paper = {s: surface(f'page_{s}', f'book_{s}', 0.88, 0.22, 1.0, through=0.10) for s in ('left', 'right')}
    under = surface('page_under', 'book_under', 0.9, 0.2, 1.0, through=0.10)
    edges = surface('edges', 'book_edges', 0.92, 0.15, 1.0)
    cover = surface('cover', 'cloth', 0.80, 0.25, 1.0, sheen=0.15)
    low = 0.34
    halves = {-1: ('left', 0.98, (0.92, 1.62, 1.08, 0.62)), 1: ('right', 1.70, (0.92, 2.30, 1.78, 0.72))}
    made = []
    for side, (name, thick, top) in halves.items():
        nu, nv = 150, 110
        v = np.linspace(0, 1, nv)[:, None]
        s = np.linspace(0, 1, nu)[None]
        U = np.repeat(s, nv, 0)
        V = np.repeat(v, nu, 1)
        # The uppermost leaves one by one, the last of them is read
        count = 9
        for i in range(count):
            last = i == count - 1
            k = 1 - (count - 1 - i) * 0.018 / max(0.3, thick - low) * 1.0
            x, z = leaf_curve(k, side, page - (0 if last else 0.02 + 0.03 * ((i * 7) % 5) / 4), low, top, nu)
            pos = np.zeros((nv, nu, 3))
            pos[..., 0] = x[None]
            pos[..., 1] = (0.5 - v) * (tall - (0 if last else 0.05 * ((i * 5) % 7) / 6))
            pos[..., 2] = z[None]
            free = np.clip((U - 0.12) / 0.88, 0, 1)
            pos[..., 2] += waves(U * 1.0, V * 1.2, 11 + i // 3 + (side > 0) * 40, 0.030) * free
            cockle = np.exp(-(1 - U) * page / 2.6) * np.sin(V * 17 + i * 0.35 + side) + np.exp(-(1 - V) * tall / 2.2) * np.sin(U * 15 + i * 0.3 + 1.0) * free
            pos[..., 2] += 0.020 * (1 + cockle)
            # The corner that is always taken hold of
            lift = np.clip(1 - np.hypot((1 - U) * page, (1 - V) * tall) / 4.2, 0, 1) ** 2
            pos[..., 2] += lift * (0.06 + 0.075 * i) * (1.0 if side > 0 else 0.5)
            uv_u = U if side > 0 else 1 - U
            uv = np.stack([uv_u, 1 - V], -1)
            shown = pos
            if last and side > 0:
                # A dog's ear at the upper corner: up to the fold there is no paper any more
                short = np.clip(EAR - (1 - U) * page - V * tall, 0, None)
                shown = pos.copy()
                shown[..., 0] -= short / 2
                shown[..., 1] -= short / 2
            o = grid(f'leaf_{name}_{i}', shown, paper[name] if last else under, uv, flip=side < 0)
            made.append(o)
            if last:
                read = pos if side > 0 else pos[:, ::-1]
                lies(name, read, (68, 80), unit)
                if side > 0:
                    ear(pos, page, tall, EAR, under, made)
        # The block below them: its foot and its fore-edge
        kk = np.linspace(0, 1 - count * 0.018 / max(0.3, thick - low), 26)
        r = np.random.default_rng(5 + side)
        foot = np.zeros((len(kk), nu, 3))
        for j, k in enumerate(kk):
            x, z = leaf_curve(k, side, page, low, top, nu)
            foot[len(kk) - 1 - j, :, 0], foot[len(kk) - 1 - j, :, 2] = x, z
            foot[len(kk) - 1 - j, :, 1] = -tall / 2 + 0.012 * r.normal()
        uu, vv = np.meshgrid(np.linspace(0, 1, nu), np.linspace(1, 0, len(kk)))
        made.append(grid(f'foot_{name}', foot, edges, np.stack([uu, vv * 0.9], -1), flip=side < 0))
        fore = np.zeros((nv, len(kk), 3))
        for j, k in enumerate(kk):
            x, z = leaf_curve(k, side, page - 0.012 * abs(r.normal()), low, top, nu)
            fore[:, j, 0], fore[:, j, 2] = x[-1], z[-1]
            fore[:, j, 1] = (0.5 - v[:, 0]) * tall
        uu, vv = np.meshgrid(np.linspace(0, 0.9, len(kk)), np.linspace(0, 1, nv))
        made.append(grid(f'fore_{name}', fore, edges, np.stack([vv, uu], -1), flip=side > 0))
        # Board under it
        made.append(board_(f'cover_{name}', side * 1.15, side * (page + 0.42), -tall / 2 - 0.36, tall / 2 + 0.36, 0.0, 0.30, cover))
    # The back: a gutter of cloth between the boards
    n = 24
    x = np.linspace(-1.5, 1.5, n)
    spine = np.zeros((2, n, 3))
    spine[..., 0] = x
    spine[..., 2] = 0.05 + 0.20 * (x / 1.5) ** 2
    spine[0, :, 1], spine[1, :, 1] = tall / 2 + 0.34, -tall / 2 - 0.34
    uu, vv = np.meshgrid(np.linspace(0.42, 0.58, n), [1, 0])
    made.append(grid('spine', spine, cover, np.stack([uu, vv], -1)))
    headband(tall, made)
    ribbon(tall, made)
    for o in made:
        o.location.x += at[0] * unit
        o.location.y += at[1] * unit
    move(made, at, turn, unit)
    for name in ('left', 'right'):
        turned(name, at, turn)
    return made


def move(objects, at, turn, unit):
    c, s = math.cos(turn), math.sin(turn)
    for o in objects:
        o.location = (at[0] * unit, at[1] * unit, 0)
        o.rotation_euler = (0, 0, turn)


def turned(name, at, turn):
    p = PRINTS[name]['pos']
    c, s = math.cos(turn), math.sin(turn)
    x, y = p[..., 0].copy(), p[..., 1].copy()
    p[..., 0], p[..., 1] = c * x - s * y + at[0], s * x + c * y + at[1]


def ear(pos, page, tall, size, mat, made):
    """The corner that was turned down: the triangle beyond the fold, laid back over the page"""
    nv, nu = pos.shape[:2]
    n = 26
    a, b = np.meshgrid(np.linspace(0, 1, n), np.linspace(0, 1, n))
    tri = np.zeros((n, n, 3))
    # From the corner (a = 0) to the fold (a = 1), mirrored in that line
    dx, dy = size * a * (1 - b), size * a * b
    mx, my = size - dy, size - dx
    u = 1 - mx / page
    v = my / tall
    iu, iv = np.clip(u * (nu - 1), 0, nu - 1.001), np.clip(v * (nv - 1), 0, nv - 1.001)
    i0, j0 = iu.astype(int), iv.astype(int)
    fu, fv = (iu - i0)[..., None], (iv - j0)[..., None]
    p = (pos[j0, i0] * (1 - fu) + pos[j0, i0 + 1] * fu) * (1 - fv) + (pos[j0 + 1, i0] * (1 - fu) + pos[j0 + 1, i0 + 1] * fu) * fv
    tri[:] = p
    away = 1 - a
    tri[..., 2] += 0.030 * np.sqrt(np.clip(away / 0.08, 0, 1)) + 0.26 * away ** 1.5
    uv = np.stack([0.3 + a * 0.1, 0.5 + b * 0.1], -1)
    made.append(grid('ear', tri, mat, uv))


def board_(name, x0, x1, y0, y1, z0, z1, mat, r=0.09):
    """A board with cloth drawn over its edges"""
    a, b = min(x0, x1), max(x0, x1)

    def over(lo, hi, n):
        q = np.linspace(0, math.pi / 2, 7)
        fall = z1 - z0 - r
        left = [(lo, fall)] + [(lo + r - r * math.cos(t), r - r * math.sin(t)) for t in q]
        mid = [(v, 0.0) for v in np.linspace(lo + r, hi - r, n)[1:-1]]
        right = [(hi - r + r * math.cos(t), r - r * math.sin(t)) for t in q[::-1]] + [(hi, fall)]
        p = np.array(left + mid + right)
        p[0, 1] = p[-1, 1] = z1 - z0
        s = np.concatenate([[0], np.cumsum(np.hypot(np.diff(p[:, 0]), np.diff(p[:, 1])))])
        return p[:, 0], p[:, 1], s / s[-1]
    x, dx, su = over(a, b, 30)
    y, dy, sv = over(y0, y1, 30)
    pos = np.zeros((len(y), len(x), 3))
    pos[..., 0], pos[..., 1] = x[None], y[::-1][:, None]
    pos[..., 2] = z1 - np.maximum(dx[None], dy[::-1][:, None])
    uu, vv = np.meshgrid(su, sv[::-1])
    return grid(name, pos, mat, np.stack([uu, vv], -1))


def headband(tall, made):
    """Red and white silk, sewn over the ends of the sections"""
    red, white = flat('silk_red', (0.150, 0.014, 0.010), 0.55, 0, 0.4, 0.3), flat('silk_white', (0.420, 0.360, 0.250), 0.6, 0, 0.4, 0.3)
    n = 34
    for i in range(n):
        t = (i + 0.5) / n * 2 - 1
        x = t * 0.95
        z = 0.92 + 0.55 * (1 - math.exp(-abs(x) / 0.60)) * (1.0 if x > 0 else 0.62) - 0.05
        o = tube(f'band{i}', [(x, -tall / 2 - 0.02, z - 0.16), (x, -tall / 2 - 0.10, z - 0.04), (x, -tall / 2 - 0.07, z + 0.07), (x, -tall / 2 + 0.06, z + 0.10)], 0.030, red if i % 2 else white, 8)
        made.append(o)


def ribbon(tall, made):
    """A marker of silk, laid down the fold and out at the foot"""
    m = flat('ribbon', (0.200, 0.016, 0.012), 0.42, 0, 0.5, 0.5)
    y0 = -tall / 2
    path = [(0.95, y0 + 0.9, 0.98), (0.97, y0 + 0.4, 0.98), (1.00, y0 + 0.05, 0.96), (1.04, y0 - 0.22, 0.80), (1.10, y0 - 0.42, 0.52), (1.20, y0 - 0.66, 0.36), (1.36, y0 - 0.98, 0.13),
            (1.62, y0 - 1.5, 0.05), (1.92, y0 - 2.2, 0.11), (2.02, y0 - 2.9, 0.05), (1.86, y0 - 3.6, 0.045)]
    wide = 0.46
    pts = np.array(path)
    t = np.linspace(0, 1, 160)
    s = np.linspace(0, 1, len(pts))
    # Smooth through the points
    k = 0.055
    w = np.exp(-0.5 * ((t[:, None] - s[None]) / k) ** 2)
    w /= w.sum(1, keepdims=True)
    line = w @ pts
    d = np.gradient(line, axis=0)
    side = np.stack([-d[:, 1], d[:, 0], 0 * d[:, 0]], -1)
    side /= np.linalg.norm(side, axis=1, keepdims=True) + 1e-9
    side = np.where(side[:, :1] < 0, -side, side)
    n = 7
    pos = np.zeros((len(t), n, 3))
    for j in range(n):
        q = j / (n - 1) - 0.5
        pos[:, j] = line + side * wide * q
        pos[:, j, 2] += 0.05 * (0.25 - q * q) 
    # Cut like a swallow's tail
    for j in range(n):
        q = abs(j / (n - 1) - 0.5) * 2
        pos[-1, j, 1] += 0.42 * (1 - q)
        pos[-2, j, 1] += 0.20 * (1 - q)
    made.append(grid('ribbon', pos, m))


# -------------------------------------------------------------------------------------------------- newspaper
def newspaper(unit, at, turn, size=(120, 90)):
    """
    Four leaves folded across the middle, the upper half of the front page up; once it was folded the other way as well, and that
    crease still stands. The cut edge is a saw's, and no leaf ends quite where the next one does.
    """
    w, h = size[0] * unit, size[1] * unit
    front = surface('news', 'news', 0.95, 0.12, 1.0, through=0.12)
    under = surface('news_under', 'news_under', 0.95, 0.12, 1.0)
    made = []
    r = np.random.default_rng(21)
    count = 7
    for i in range(count):
        top = i == count - 1
        nu, nv, na = (260, 170, 12) if top else (130, 90, 8)
        u, v = np.meshgrid(np.linspace(0, 1, nu), np.linspace(0, 1, nv))
        dx, dy = (0.0, 0.0) if top else (r.uniform(-0.10, 0.34), r.uniform(-0.05, 0.30))
        x, y = (u - 0.5) * w + dx, h / 2 - v * h + dy * (1 - v)
        # Teeth of the cutter
        teeth = (np.arange(nu) % 2) * 0.045
        y = y - teeth[None] * np.clip(1 - v * nv / 2, 0, 1)
        k = i / (count - 1)
        wave = waves(u * 1.9, v * 1.5, 31 + i // 3, 1.0)
        z = 0.03 + 0.030 * i + (0.02 + 0.05 * k) * (wave - wave.min())
        # The crease down the middle, and the spring of the fold at the foot
        z += (0.10 + 0.30 * k) * np.exp(-np.abs(x - 0.1) / 3.6) + (0.05 + 0.42 * k) * np.exp(-(1 - v) * h / 2.6)
        # The outer corner has been turned over and over
        d = np.hypot((1 - u) * w, v * h)
        z += (0.15 + 0.75 * k) * np.clip(1 - d / 7.0, 0, 1) ** 1.8 + 0.22 * k * np.clip(1 - np.hypot(u * w, v * h) / 6.0, 0, 1) ** 2
        z = PILE.rest(x, y, z, 0.016)
        pos = np.stack([x, y, z], -1)
        uv = np.stack([u, 1 - v], -1)
        if top:
            read = pos
        # Round the fold and under
        rad_ = z[-1] / 2 - 0.004
        a = np.linspace(0, math.pi * 0.92, na + 1)[1:, None]
        bend = np.stack([np.repeat(x[-1:], na, 0), y[-1:] - rad_ * np.sin(a) * 1.25, z[-1:] - rad_ * (1 - np.cos(a))], -1)
        pos = np.concatenate([pos, bend])
        uv = np.concatenate([uv, np.stack([np.repeat(u[-1:], na, 0), np.repeat(np.linspace(0.02, 0.10, na)[:, None], nu, 1)], -1)])
        made.append(grid(f'leaf{i}', pos, front if top else under, uv))
    move(made, at, turn, unit)
    lies('front', read, size, unit)
    turned('front', at, turn)


# ------------------------------------------------------------------------------------------- the other things
def clipboard(unit, at):
    """Hardboard, a few sheets of squared paper, and the jaw that holds them"""
    w, h = 146 * unit, 97 * unit
    board = surface('hardboard', 'hardboard', 0.52, 0.40, 1.0, shine=(0.20, 0.36, 0.66))
    slab('board', soft(w, h, 1.3, (at[0] * unit, at[1] * unit)), 0.05, 0.40, board, (w, h), 0.05, shift=(0.5, 0.5))
    paper_, spare = surface('graph', 'graph', 0.9, 0.2, 1.0, through=0.06), surface('spare', 'graph', 0.9, 0.2, 1.0, gain=0.86)
    PILE.z[:] = 0.40
    for i, turn in enumerate((0.010, -0.006, 0.0)):
        last = i == 2
        sheet(f'graph{i}', (138, 85), (at[0] + (0.2, -0.35, 0)[i], at[1] - 3.6), turn, paper_ if last else spare, unit, 0.42, 0.035, 60 + i,
              (0, 0, 0.25 * (i + 1) / 3, 0.75 * (i + 1) / 3), 6.5, (('x', 0.0, 0.10, 3.0),) if last else (), (200, 130), 'sheet' if last else None)
    with Things(unit / U) as k, k.frame(at[0] * U, 0.0, -(at[1] + 41.8) * U):
        o = 0.40 / unit * U
        with k.frame(0, o, 0):
            # Bed plate, riveted on
            k.slab([(-0.90, -0.20), (0.90, -0.20), (0.84, 0.03), (-0.84, 0.03)][::-1], 0.0, 0.020, 'steel', 0.006)
            for s in (-1, 1):
                k.lathe([(0.0, 0.046), (0.020, 0.043), (0.036, 0.034), (0.042, 0.020)][::-1], s * 0.70, 0, -0.11, 'bright', 22)
            # The jaw: a pressed plate with a rolled lip, sprung round a rod
            prof = [(-0.115, 0.036), (-0.085, 0.092), (-0.030, 0.118), (0.040, 0.112), (0.105, 0.080), (0.150, 0.046), (0.150, 0.032), (0.100, 0.062), (0.038, 0.094), (-0.028, 0.100), (-0.072, 0.078), (-0.098, 0.034)]
            k.extrude(prof, -0.56, 0.56, 'bright', 0.004)
            k.cyl((-0.575, 0.040, 0.150), (0.575, 0.040, 0.150), 0.021, 'bright', 20)
            k.cyl((-0.66, 0.060, -0.080), (0.66, 0.060, -0.080), 0.017, 'steel', 14)
            for s in (-1, 1):
                k.sweep([(s * (0.585 + 0.0009 * i), 0.060 + 0.030 * math.sin(i * 0.52), -0.080 + 0.030 * math.cos(i * 0.52)) for i in range(72)], 0.0062, 'steel', 7)
                k.cyl((s * 0.66, 0.060, -0.080), (s * 0.675, 0.060, -0.080), 0.026, 'steel', 14)
            # Its lever
            k.extrude([(-0.120, 0.050), (-0.150, 0.100), (-0.235, 0.150), (-0.262, 0.150), (-0.262, 0.138), (-0.225, 0.134), (-0.135, 0.088), (-0.105, 0.050)][::-1], -0.27, 0.27, 'bright', 0.004)


def drawer(unit, at):
    """
    A drawer out of a card catalogue: oak, brass holders on its front, on the left the register, on the right six dividers with
    their tabs and the sheet of whichever card was taken out.
    """
    oak = surface('oak', 'oak', 0.45, 0.45, 1.0, shine=(0.20, 0.34, 0.62))
    lining = surface('lining', 'hardboard', 0.85, 0.2, 1.0, gain=0.40)
    manila, spare = surface('manila', 'manila', 0.88, 0.25, 1.0), surface('manila_b', 'manila', 0.88, 0.25, 1.0, gain=0.80)
    X0, X1, Y0, Y1 = (v * unit for v in (at[0] - 77, at[0] + 77, at[1] - 47, at[1] + 47))
    bar, front, high = 2.3 * unit, 8.6 * unit, 4.2 * unit
    tile = (60.0, 36.0)
    slab('floor', square(X0 + 0.1, X1 - 0.1, Y0 + 0.1, Y1 - 0.1), 0.05, 0.25, lining, (52.0, 35.0))
    slab('west', square(X0, X0 + bar, Y0 + bar, Y1 - front), 0.05, high, oak, tile, 0.09, 'y', (0.1, 0.3))
    slab('east', square(X1 - bar, X1, Y0 + bar, Y1 - front), 0.05, high, oak, tile, 0.09, 'y', (0.4, 0.75))
    slab('near', square(X0, X1, Y0, Y0 + bar), 0.05, high, oak, tile, 0.09, 'x', (0.2, 0.55))
    slab('front', square(X0, X1, Y1 - front, Y1), 0.05, high + 0.35, oak, tile, 0.12, 'x', (0.0, 0.18))
    post = at[0] - 36.4
    slab('post', square((post - 0.7) * unit, (post + 0.7) * unit, Y0 + bar, Y1 - front), 0.05, high * 0.72, oak, tile, 0.06, 'y', (0.7, 0.4))
    # The register: a long strip of paper
    sheet('strip', (36.2, 81), (at[0] - 56.0, at[1] - 3.2), 0.0, surface('strip', 'strip', 0.9, 0.2, 1.0), unit, 0.62, 0.03, 81, (0.0, 0.15, 0.25, 0.1), 4.0, (), (70, 130), 'list')
    # Dividers, the last tab at the back
    for i in range(6)[::-1]:
        z = 0.42 + (5 - i) * 0.075
        cx, top, half = at[0] - 26.9 + i * 17.9, at[1] + 29.5 + 0.10 * i, 8.4
        tab = [(cx + half, top), (cx + half - 0.5, top + 5.6), (cx + half - 1.2, top + 6.7), (cx + half - 2.4, top + 7.1), (cx - half + 2.4, top + 7.1), (cx - half + 1.2, top + 6.7), (cx - half + 0.5, top + 5.6), (cx - half, top)]
        left, right, low = at[0] - 35.0, at[0] + 73.6, at[1] - 44.0
        shape = [(right, low), (right, top)] + [p for p in tab if left < p[0] < right] + [(left, top), (left, low)]
        slab(f'divider{i}', [(x * unit, y * unit) for x, y in shape], z, z + 0.055, spare if i % 2 else manila, (40.0, 28.0), 0.012, 'x', (0.13 * i, 0.21 * i))
    a, b = np.meshgrid([at[0] - 35.3, at[0] + 72.1], [at[1] + 37.0, at[1] + 29.5])
    lies('tabs', np.stack([a * unit, b * unit, 0 * a + 0.72], -1), (107.4, 7.5), unit)
    sheet('record', (107, 72.6), (at[0] + 19.2, at[1] - 7.2), 0.0015, surface('record', 'record', 0.9, 0.2, 1.0, through=0.05), unit, 0.90, 0.035, 85, (0.05, 0.22, 0.10, 0.40), 6.0,
          (('x', 0.0, 0.07, 3.0),), (180, 120), 'record')
    # Two holders of folded brass, a card pushed into each
    slip_ = surface('slip_card', 'slip_card', 0.85, 0.25, 1.0)
    for name, x, wide in (('name', -47.6, 47.0), ('find', 12.0, 47.0), ('shut', 57.6, 27.0)):
        y, z = at[1] + 47 - 4.3, high + 0.35
        cx = at[0] + x
        sheet(name, (wide, 5.6), (cx, y), 0.0, slip_, unit, z + 0.03, 0.006, 90, n=(40, 10), words=name)
        with Things(unit / U) as k, k.frame(cx * U, z / unit * U, -y * U):
            o, t = 0.7 * U, 0.026
            for s in (-1, 1):
                k.box(wide * U + 2 * o, t, o, 0, t / 2, s * (2.8 * U + o * 0.1), 'brass', 0.006)
                k.box(o, t, 5.6 * U, s * (wide / 2 * U + o * 0.3), t / 2, 0, 'brass', 0.006)
                k.slab([(s * (wide / 2 + a) * U, b * U) for a, b in ((0.6, -1.5), (2.6, -0.5), (2.6, 0.5), (0.6, 1.5))][::s], 0.0, 0.012, 'brass', 0.003)
                k.screw(s * (wide / 2 + 1.7) * U, 0.012, 0, 0.012, 'y', 'brass')


# The switch panel, from its middle: five rows of keys, how many in each. SettingsModal.tsx has the same numbers.
ROWS = [(26.6, 3), (15.2, 3), (3.8, 3), (-7.6, 2), (-19.0, 2)]
BANK = (-19.0, 47.5)
KEY_GAP, KEY_HIGH = 0.9, 8.0


def keys(count):
    """Middle and width of each key of a row"""
    wide = (BANK[1] - BANK[0] - KEY_GAP * (count + 1)) / count
    return [(BANK[0] + KEY_GAP + wide / 2 + i * (wide + KEY_GAP), wide) for i in range(count)]


KEY_UP, KEY_DOWN = 0.150, 0.052


def panel(unit, at, state):
    """An iron box with a bank of keys for each setting. One key of a bank is always down, and lit."""
    w, d, top = 104 * U, 90 * U, 0.360
    down = state == 'keys'
    cuts = {}
    with Things(unit / U) as k, k.frame(at[0] * U, 0.0, -at[1] * U):
        k.slab(rounded(w, d, 2.4 * U), 0.0, top, 'housing', 0.016)
        for s in (-1, 1):
            k.box(w - 4.0 * U, 0.034, 1.6 * U, 0, top + 0.017, s * (d / 2 - 1.75 * U), 'housing', 0.010)
            k.box(1.6 * U, 0.034, d - 4.0 * U, s * (w / 2 - 1.75 * U), top + 0.017, 0, 'housing', 0.010)
        for x in (-w / 2 + 1.75 * U, 0.0, w / 2 - 1.75 * U):
            for z in (-d / 2 + 1.75 * U, d / 2 - 1.75 * U):
                k.bolt(x, top + 0.034, z, 0.032, 'y', 'steel')
        # Head: an enamel plate, a grille, a pilot lamp
        with k.frame(-16.2 * U, top, -37.7 * U):
            pw, pd = 60.0 * U, 7.8 * U
            k.slab(rounded(pw, pd, 0.6 * U), 0.0, 0.016, 'dull_plate', 0.006)
            for s in (-1, 1):
                k.box(pw - 1.5 * U, 0.0008, 0.16 * U, 0, 0.0163, s * (pd / 2 - 0.75 * U), 'dymo', 0.0)
                k.box(0.16 * U, 0.0008, pd - 1.5 * U, s * (pw / 2 - 0.75 * U), 0.0163, 0, 'dymo', 0.0)
                k.screw(s * (pw / 2 - 1.9 * U), 0.016, 0, 0.018, 'y')
        for i in range(6):
            k.box(20.0 * U, 0.006, 0.62 * U, 27.5 * U, top + 0.001, (-40.9 + i * 1.28) * U, 'rubber', 0.0)
            k.box(20.0 * U, 0.018, 0.24 * U, 27.5 * U, top + 0.007, (-40.9 + i * 1.28 + 0.52) * U, 'housing', 0.002)
        k.lathe([(0.088, 0.0), (0.092, 0.012), (0.088, 0.030), (0.066, 0.034), (0.062, 0.010)], 44.0 * U, top, -37.7 * U, 'bright', 40)
        k.lathe([(0.060, 0.004), (0.060, 0.034), (0.052, 0.052), (0.036, 0.066), (0.018, 0.073), (0.0004, 0.075)], 44.0 * U, top, -37.7 * U, 'beacon', 36)
        r = np.random.default_rng(3)
        for row, (y, count) in enumerate(ROWS):
            with k.frame(-34.0 * U, top, -y * U, turn=r.uniform(-0.006, 0.006)):
                k.slab(rounded(24.6 * U, 6.6 * U, 0.5 * U), 0.0, 0.014, 'engraved', 0.005)
                for s in (-1, 1):
                    k.screw(s * 11.2 * U, 0.014, 0, 0.012, 'y')
            # A well for the bank, with a raised rim
            x0, x1 = BANK[0] * U, BANK[1] * U
            k.box(x1 - x0 + 1.9 * U, 0.020, KEY_HIGH * U + 2.2 * U, (x0 + x1) / 2, top + 0.010, -y * U, 'black', 0.008)
            k.box(x1 - x0 + 0.2 * U, 0.003, KEY_HIGH * U + 0.7 * U, (x0 + x1) / 2, top + 0.0208, -y * U, 'rubber', 0.0)
            for i, (x, wide) in enumerate(keys(count)):
                high = KEY_DOWN if down else KEY_UP + r.uniform(-0.003, 0.003)
                with k.frame(x * U, top + 0.012, -y * U, tilt=0.0 if down else -0.022):
                    k.slab(rounded(wide * U, KEY_HIGH * U, 0.9 * U, 7), 0.0, high, 'key_lit' if down else 'key', 0.011)
                box_ = [(x + a * (wide / 2 + 0.42), y + b * (KEY_HIGH / 2 + 0.42), z) for a in (-1, 1) for b in (-1, 1) for z in ((top + 0.02) / U, (top + KEY_UP + 0.012) / U)]
                cuts[f'{row}{i}'] = hull(seen(np.array(box_) + (at[0], at[1], 0)))
        with k.frame(-18.6 * U, top, 34.6 * U):
            cw, cd, o = 54.4 * U, 10.6 * U, 1.0 * U
            for s in (-1, 1):
                k.box(cw + 2 * o, 0.022, o, 0, 0.011, s * (cd + o) / 2, 'steel', 0.005)
                k.box(o, 0.022, cd, s * (cw + o) / 2, 0.011, 0, 'steel', 0.005)
                k.screw(s * (cw + o) / 2, 0.022, 0, 0.012, 'y')
    sheet('note', (55.0, 11.2), (at[0] - 18.6, at[1] - 34.6), 0.0, surface('note', 'note', 0.88, 0.25, 1.0), unit, (top + 0.004) / U * unit, 0.008, 5, n=(60, 16), words='note')

    def plane(name, box__, high):
        x0, x1, y0, y1 = box__
        a, b = np.meshgrid([at[0] + x0, at[0] + x1], [at[1] + y1, at[1] + y0])
        lies(name, np.stack([a * unit, b * unit, 0 * a + high / U * unit], -1), (x1 - x0, y1 - y0), unit)
    plane('face', (-52, 52, -45, 45), top + 0.014)
    plane('title', (-46.2, 13.8, 33.8, 41.6), top + 0.016)
    plane('up', (-52, 52, -45, 45), top + 0.012 + KEY_UP)
    plane('down', (-52, 52, -45, 45), top + 0.012 + KEY_DOWN)
    return cuts


def hull(points):
    """Outline round points of the picture, clockwise from the left"""
    p = sorted({(round(float(x), 2), round(float(y), 2)) for x, y in points})

    def half(q):
        out = []
        for a in q:
            while len(out) > 1 and (out[-1][0] - out[-2][0]) * (a[1] - out[-2][1]) - (out[-1][1] - out[-2][1]) * (a[0] - out[-2][0]) <= 0:
                out.pop()
            out.append(a)
        return out[:-1]
    return half(p) + half(p[::-1])


def hanging(unit, size, name, seed, wide, words='page', behind=()):
    """
    A sheet with a bulldog clip in its head, on a cord. It hangs, so its foot comes a little towards you. `behind` are more
    of them in the same clip, by how many degrees they are turned.
    """
    w, h = size[0] * unit, size[1] * unit
    pack = []
    for k, turn in enumerate((0.0, *behind)):
        a = rad(turn)
        paper = surface(f'{name}_{k}', name, 0.9, 0.22, 1.0, through=0.10, gain=1.0 - 0.05 * k)
        o = sheet(f'{name}_{k}', size, (size[1] / 2 * math.sin(a), size[1] / 2 * (1 - math.cos(a))), a, paper, unit, 0.0, 0.10, seed + 40 * k, (0.0, 0.0, 0.9, 1.5), 7.5, n=(160, 180), words=None if k else words, alone=bool(behind))
        # Gravity pulls it straight at the top; below it bends as it was kept
        me = o.data
        v = np.empty(len(me.vertices) * 3, np.float32)
        me.vertices.foreach_get('co', v)
        v = v.reshape(-1, 3)
        t = 0.5 - v[:, 1] / h
        v[:, 2] = v[:, 2] * np.clip(t * 3.0, 0, 1) * 0.6 ** k + 0.55 * t ** 2 + 0.35 * np.exp(-np.abs(v[:, 1] - (0.02 * h)) / 2.6) * np.clip(t * 3, 0, 1) - k * (0.02 + 0.20 * np.clip(t * 4, 0, 1))
        me.vertices.foreach_set('co', v.ravel())
        me.update()
        if words and not k:
            PRINTS[words]['pos'] = v.reshape(180, 160, 3).astype(float) / unit
        pack.append(o)
    with Things(unit / U) as k:
        z = -size[1] / 2 * U + 1.4 * U
        half = wide / 2 * U
        prof = [(-0.105, 0.030), (-0.050, 0.092), (0.050, 0.050), (0.082, 0.022), (0.082, 0.010), (0.044, 0.034), (-0.048, 0.074), (-0.094, 0.026)]
        with k.frame(0, 0, z):
            k.extrude(prof, -half, half, 'black', 0.003)
            k.extrude([(a, 0.02 - b) for a, b in prof][::-1], -half, half, 'black', 0.003)
            k.cyl((-half * 1.01, 0.014, 0.084), (half * 1.01, 0.014, 0.084), 0.014, 'black', 16)
            k.cyl((-half * 1.03, 0.012, -0.098), (half * 1.03, 0.012, -0.098), 0.020, 'steel', 18)
            loop = [(-1.5, 0.3), (-1.75, -2.4), (-1.1, -4.6), (0.0, -5.2), (1.1, -4.6), (1.75, -2.4), (1.5, 0.3)]
            k.wire([(x * U, 0.040, -0.098 + y * U) for x, y in loop], 0.0115, 'steel', 12, 60)
        top = z - 0.098 - 5.0 * U
        for turn in (0.0, TAU / 3, 2 * TAU / 3):
            pts = []
            for i in range(420):
                t = i / 419
                a = turn + t * 60 * TAU / 2
                pts.append((0.0085 * math.cos(a) + 0.008 * math.sin(t * 5), 0.050 + 0.0085 * math.sin(a), top - t * 56 * U))
            k.sweep(pts, 0.0088, 'string', 8)
        k.wire([(x * U, 0.054, top + y * U) for x, y in ((0, 0.1), (-0.5, 1.0), (-0.2, 2.2), (0.35, 1.8), (0.5, 0.9), (0, 0.1))], 0.0110, 'string', 10, 40)
        for y in (0.0, 0.42, 0.84):
            k.torus(0, 0.052, top + y * U, 0.016, 0.0100, 'string', 20, 8, 'z')
        k.wire([(0.0, 0.052, top), (0.9 * U, 0.044, top + 1.2 * U), (1.2 * U, 0.040, top + 2.6 * U)], 0.0080, 'string', 8, 18)
    return pack, bpy.data.objects['things']


# --------------------------------------------------------------------------------------------------- light
def light(kind, at, to, color, power, **more):
    d = bpy.data.lights.new(kind, more.pop('type', 'SPOT'))
    d.color, d.energy = color, power
    for k, v in more.items():
        setattr(d, k, v)
    o = bpy.data.objects.new(kind, d)
    o.location = at
    from mathutils import Vector
    o.rotation_euler = (Vector(to) - Vector(at)).to_track_quat('-Z', 'Y').to_euler()
    bpy.context.scene.collection.objects.link(o)
    return o


def lamp(unit, shift=0.0, right=False, over=False):
    """A desk lamp low on the left, behind the thing; hardly anything from the rest of the room."""
    s = unit / 0.25
    y = shift * unit
    if over:
        # The archive's lamp stands behind the files and reaches over them to what is being read
        light('key', (-22.5 * s, 17.5 * s, 20.5 * s), (5.0 * s, -1.2 * s, 0), (1.0, 0.790, 0.545), 41000 * s * s, spot_size=rad(92), spot_blend=1.0, shadow_soft_size=1.6 * s)
        light('room', (30 * s, -22 * s, 40 * s), (0, 0, 0), (0.72, 0.84, 1.0), 1500 * s * s, type='AREA', shape='DISK', size=34 * s)
        return
    if right:
        # The big lamp over the middle of the game's table, seen from its near left corner
        light('key', (30 * s, y + 22 * s, 38 * s), (0.5 * s, y + 0.5 * s, 0), (1.0, 0.800, 0.560), 60000 * s * s, spot_size=rad(96), spot_blend=1.0, shadow_soft_size=1.9 * s)
        light('room', (-34 * s, y - 18 * s, 40 * s), (0, y, 0), (0.86, 0.90, 1.0), 3600 * s * s, type='AREA', shape='DISK', size=34 * s)
        return
    light('key', (-30 * s, y - 13 * s, 26 * s), (0.5 * s, y + 0.5 * s, 0), (1.0, 0.785, 0.535), 41000 * s * s, spot_size=rad(78), spot_blend=0.9, shadow_soft_size=1.7 * s)
    light('room', (34 * s, y - 18 * s, 40 * s), (0, y, 0), (0.72, 0.84, 1.0), 1500 * s * s, type='AREA', shape='DISK', size=34 * s)
    light('back', (6 * s, y + 46 * s, 22 * s), (0, y, 0), (1.0, 0.62, 0.40), 1500 * s * s, type='AREA', shape='DISK', size=16 * s)


# ------------------------------------------------------------------------------------------------- scenes
# The leaf of charts beside the table, and the tab on it
LEAF, TAB = (64, 83), (7.4, 15)
BUTTONS = {'file': (57.5, -43.2), 'book': (52.5, -45.5), 'news': (57.5, -45.5), 'report': (52.5, -45.5), 'panel': (31.5, -34.6)}


def scene_book(state):
    unit = 0.25
    table(unit)
    book(unit, at=(0.0, 5.5), turn=rad(-0.7))
    push_button(unit, BUTTONS['book'], state == 'push')
    about(unit, [('pencil', -83.0, 6.0, 1.25)])
    return unit


def scene_news(state):
    unit = 0.32
    table(unit)
    newspaper(unit, (-1.0, 13.0), rad(-1.1))
    push_button(unit, BUTTONS['news'], state == 'push')
    about(unit, [('mug', 82.0, 41.0, 0.9), ('glasses', -79.0, 6.0, -1.0), ('coins', -82.0, -30.0)])
    return unit


def scene_forms(state):
    unit = 0.36
    table(unit)
    under, carbon = surface('under_form', 'under_form', 0.9, 0.2, 1.0), surface('carbon', 'carbon', 0.7, 0.3, 1.0)
    for name, x, y, turn, seed in (('a', -31.0, 3.0, 0.8, 7), ('b', 31.0, 3.4, -0.7, 9)):
        sheet('under_' + name, (58, 80), (x + (1.5 if name == 'a' else -1.6), y + 1.0), rad(turn * -1.6), under, unit, 0.02, 0.03, seed + 20, (0, 0, 0.1, 0.3), n=(60, 80))
        sheet('carbon_' + name, (58, 80), (x + 0.5, y - 0.9), rad(turn * 1.7), carbon, unit, 0.07, 0.05, seed + 10, (0, 0, 0.3, 0.5), n=(80, 100))
        sheet('form_' + name, (58, 80), (x, y), rad(turn), surface('form_' + name, 'form_' + name, 0.9, 0.2, 1.0, through=0.06), unit, 0.14, 0.06, seed, (0.1, 0.4, 0.4, 1.0 if name == 'b' else 0.55), 6.5,
              (('y', 13.3, 0.22, 2.4), ('y', -13.4, 0.18, 2.4)), (120, 170), name)
        clip((x - 21.5, y + 36.0), rad(turn + 3), unit, z=0.38)
    about(unit, [('stamp', 76.5, 14.0, 0.35), ('pad', 82.5, 34.0, -0.12), ('pencil', -75.0, -22.0, 1.35)])
    return unit


def scene_report(state):
    unit = 0.36
    table(unit)
    sheet('under', (60, 84), (1.6, 13.6), rad(-1.9), surface('under_form', 'under_form', 0.9, 0.2, 1.0), unit, 0.02, 0.03, 31, (0, 0, 0.1, 0.3), n=(60, 80))
    sheet('carbon', (60, 84), (0.6, 12.2), rad(1.4), surface('carbon', 'carbon', 0.7, 0.3, 1.0), unit, 0.07, 0.05, 32, (0, 0, 0.3, 0.5), n=(80, 100))
    sheet('report', (60, 84), (0, 13.0), rad(0.5), surface('report', 'report', 0.9, 0.2, 1.0, through=0.06), unit, 0.14, 0.06, 33, (0.1, 0.5, 0.5, 0.9), 7.0, (('x', 0.0, 0.26, 2.6),), (130, 170), 'a')
    clip((-22.0, 51.0), rad(4), unit, z=0.38)
    push_button(unit, BUTTONS['report'], state == 'push')
    about(unit, [('stamp', 52.0, 22.0, 0.35), ('pad', 60.0, 41.0, -0.12), ('pencil', -50.0, 4.0, 1.30), ('mug', -72.0, 38.0, 2.4)])
    return unit


def scene_clipboard(state):
    unit = 0.36
    table(unit)
    clipboard(unit, (0.0, 3.0))
    return unit


def scene_drawer(state):
    unit = 0.36
    table(unit)
    drawer(unit, (0.0, 0.0))
    return unit


def scene_panel(state):
    unit = 0.30
    table(unit)
    at = (0.0, -1.5)
    cuts = panel(unit, at, state)
    b = BUTTONS['panel']
    # The button is let into the panel, so it stands as high as the panel's face
    before = set(bpy.data.objects)
    push_button(unit, (at[0] + b[0], at[1] + b[1]), state == 'push')
    lift = (0.360 - 0.030) / U * unit
    for o in set(bpy.data.objects) - before:
        o.location.z += lift
    PRINTS['button']['pos'][..., 2] += lift / unit
    about(unit, [('pencil', 74.0, 8.0, 1.85), ('mug', -76.0, 32.0, 2.6)])
    return unit, cuts


CARD, STEP = (23.0, 34.5), 25.4
CARDS = [(-66.8, 1.4)] + [(-34.8 + i * STEP, -a) for i, a in enumerate((0.9, -0.7, 0.4, -1.1, 0.8))]


def scene_cards(state):
    unit = 0.27
    table(unit)
    if state != 'bare':
        white, edge = surface('card', 'card', 0.55, 0.40, 0.7), flat('card_edge', (0.50, 0.44, 0.33), 0.9)
        for i, (x, a) in enumerate(CARDS):
            sheet(f'card{i}', CARD, (x, 1.0), rad(a), white, unit, 0.075, 0.012, 100 + i, (0.05, 0.08, 0.10, 0.14), 3.0, n=(60, 90), words=f'c{i}', thick=0.045, under=edge, r=0.32)
    about(unit, [('coins', 78.0, 42.0), ('pencil', -70.0, 44.0, 0.2)])
    return unit


# The telegram. Rows of tape: left, middle, right end, height, from the middle of the sheet, y down (Telegram3D.tsx sets the words)
WIRE = (104, 78)
TAPES = [(-46.5, -14.4, 46.5, 7.6)] + [(-46.5, -6.6 + 5.85 * i, 46.5, 5.1) for i in range(6)]
# Where it lies on the game's mat, how the mat runs under it (ANCHOR_POSITIONS.telegram and TURN in src/scene), and how many
# units one of the table's own is
SPOT, FIELD, TABLE_UNIT = (-2.92, 2.07), 4.8, 104.0


def mat_corner(unit):
    """The near left corner of the playing mat with its rolled edge, and the table it lies on"""
    c, s = math.cos(rad(FIELD)), math.sin(rad(FIELD))

    def at(x, z, up=0.0):
        a, b = (np.asarray(x, float) - SPOT[0]) * TABLE_UNIT * unit, (SPOT[1] - np.asarray(z, float)) * TABLE_UNIT * unit
        return np.stack(np.broadcast_arrays(a * c - b * s, a * s + b * c, up), -1)
    cloth = surface('mat', 'mat', 0.97, 0.12, 1.0, sheen=0.22)
    left, near, right, far = -3.8, 2.6, -1.75, 0.95
    x, z = np.meshgrid(np.linspace(left, right, 90), np.linspace(far, near, 72))
    # It has been rolled up for years: its edges do not lie down any more
    curl = 0.55 * np.clip(1 - (x - left) / 0.30, 0, 1) ** 2 + 0.22 * np.clip(1 - (near - z) / 0.22, 0, 1) ** 2
    pos = at(x, z, curl)
    uv = np.stack([(x - left) / (right - left), (near - z) / (near - far)], -1)
    o = grid('mat', pos, cloth, uv)
    thick = o.modifiers.new('thick', 'SOLIDIFY')
    thick.thickness, thick.offset = 0.16, -1
    boards = surface('boards', 'boards', 0.42, 0.45, 1.0, (100.0 / 60.0, 1.0), shine=(0.10, 0.34, 0.62))
    pos = np.zeros((2, 2, 3))
    pos[0, :, 1], pos[1, :, 1] = 18.0, -18.0
    pos[:, 0, 0], pos[:, 1, 0] = -50.0, 50.0
    pos[..., 2] = -0.20
    grid('boards', pos, boards)


def tapes(unit, pos, rows):
    """Strips of printed tape, stuck on by hand: every one a little out of true, wavy where the glue was wet, loose at its end"""
    m = surface('tape', 'tape', 0.72, 0.30, 1.0)
    nv, nu = pos.shape[:2]
    r = np.random.default_rng(77)
    for i, (x0, y, x1, high) in enumerate(TAPES):
        n, k = 420, 13
        s, t = np.meshgrid(np.linspace(0, 1, n), np.linspace(0, 1, k))
        lean, shift = r.uniform(-0.32, 0.32), r.uniform(-0.4, 0.4)
        along = x0 + shift + s * (x1 - x0)
        down = y + (t - 0.5) * high + math.tan(rad(lean)) * along
        # On the sheet, wherever that is lying
        fu, fv = (along / WIRE[0] + 0.5) * (nu - 1), (down / WIRE[1] + 0.5) * (nv - 1)
        a, b = np.clip(fu.astype(int), 0, nu - 2), np.clip(fv.astype(int), 0, nv - 2)
        p, q = (fu - a)[..., None], (fv - b)[..., None]
        on = (pos[b, a] * (1 - p) + pos[b, a + 1] * p) * (1 - q) + (pos[b + 1, a] * (1 - p) + pos[b + 1, a + 1] * p) * q
        wet = waves(s * 30, t * 1.4, 300 + i, 1.0)
        lift = 0.016 + 0.007 * (wet - wet.min())
        # The glue stops short of the ends
        lift += 0.075 * np.clip(1 - s * (x1 - x0) / 3.4, 0, 1) ** 2 * (0.5 + 0.7 * t) * r.uniform(0.5, 1.3)
        lift += 0.090 * np.clip(1 - (1 - s) * (x1 - x0) / 4.4, 0, 1) ** 2 * (1.2 - 0.6 * t) * r.uniform(0.5, 1.3)
        # Along its edges it sits tight or not, in turns
        edge = np.clip(np.abs(t - 0.5) * 2 - 0.55, 0, 1) / 0.45
        lift += 0.010 * edge ** 2 * np.clip(np.sin(s * r.uniform(9, 17) + r.uniform(0, 6)), 0, 1)
        on = on + np.stack([0 * lift, 0 * lift, lift], -1)
        # Torn off against the edge of the machine: not quite square
        bite = 0.05 * unit * r.normal(0, 1, k)
        on[:, 0, 0] += bite
        on[:, -1, 0] -= np.roll(bite, 3)
        v0 = i / len(TAPES)
        uv = np.stack([0.02 + 0.96 * s, 1 - (v0 + t * high * unit / 9.2)], -1)
        o = grid(f'tape{i}', on, m, uv)
        thick = o.modifiers.new('thick', 'SOLIDIFY')
        thick.thickness, thick.offset = 0.010, -1
        # What the page has to know: the row as it lies, and in the picture the middle of the gap above it and below it
        steps = np.linspace(x0 - 2.2, x1 + 3.4, 25)
        gap = 0.40
        edges = []
        for side in (-1, 1):
            q = y + side * (high / 2 + gap) + math.tan(rad(lean)) * steps
            a, b = (steps / WIRE[0] + 0.5) * (nu - 1), (q / WIRE[1] + 0.5) * (nv - 1)
            i0, j0 = np.clip(a.astype(int), 0, nu - 2), np.clip(b.astype(int), 0, nv - 2)
            p, k_ = (a - i0)[:, None], (b - j0)[:, None]
            w = (pos[j0, i0] * (1 - p) + pos[j0, i0 + 1] * p) * (1 - k_) + (pos[j0 + 1, i0] * (1 - p) + pos[j0 + 1, i0 + 1] * p) * k_
            edges.append([[round(float(u_), 2), round(float(v_), 2)] for u_, v_ in seen(w / unit)])
        rows.append(dict(box=[round(x0 + shift, 2), y, round(x1 + shift, 2), high], lean=round(lean, 3), steps=[round(float(steps[0]), 3), round(float(steps[1] - steps[0]), 4)], above=edges[0], below=edges[1]))


def scene_wire(state):
    unit = 0.20
    mat_corner(unit)
    paper = surface('wire', 'wire', 0.88, 0.22, 1.0, through=0.07)
    sheet('wire', WIRE, (0.0, 0.0), rad(-1.4), paper, unit, 0.03, 0.050, 951, (0.55, 0.20, 0.80, 0.34), 5.0, (('x', 0.0, 0.20, 2.0), ('y', 0.5, 0.17, 1.8)), (260, 200), 'page', thick=0.012)
    rows = []
    if state != 'bare':
        tapes(unit, PRINTS['page']['pos'] * unit, rows)
    return unit, rows


def scene_page(state):
    hanging(0.40, (52, 62), 'hung_page', 201, 21)
    return 0.40


def scene_slip(state):
    hanging(0.40, (43, 23), 'hung_slip', 211, 15)
    return 0.40


# The archive's table: three closed files in a pile, the far edge of each; the file that is open, from its middle; what lies in it
CASES = {'ar': 44.0, 'de': 14.5, 'zw': -15.0}
CASE, CASE_X = (45.0, 61.0), -54.0
LABEL, LABEL_AT = (37.5, 18.5), (1.6, -14.9)
FOLDER, FOLDER_AT = (105.0, 85.0), (23.5, 5.6)
PHOTO, SLIP, FORM, STAGE, INDEX = (48.0, 39.0), (46.0, 33.0), (50.0, 78.5), (22.5, 10.0), (52.0, 59.0)
FORM_VTAB, FORM_VTAB_AT, FORM_V_BODY, VSTAGE = (53.1, 78.5), (51.55, 5.05), (47.5, 78.5), (5.6, 17.6)
FORM_AT, INDEX_AT = (50.0, 5.05), (-3.6, 7.0)
PARTS, BOXES = {}, {}


class Part:
    """Everything made while it is open belongs to one of the things that are photographed by themselves"""

    def __init__(self, name):
        self.name = name

    def __enter__(self):
        self.before = set(bpy.data.objects)

    def __exit__(self, *_):
        PARTS[self.name] = set(bpy.data.objects) - self.before


def heights(o, nu, nv, w, h):
    """How high a sheet made by `sheet` stands at a place of it, counted from its middle"""
    v = np.empty(len(o.data.vertices) * 3, np.float32)
    o.data.vertices.foreach_get('co', v)
    z = v.reshape(nv, nu, 3)[..., 2].astype(float)

    def at(x, y):
        a, b = np.clip((x / w + 0.5) * (nu - 1), 0, nu - 1.001), np.clip((0.5 - y / h) * (nv - 1), 0, nv - 1.001)
        i, j = a.astype(int), b.astype(int)
        p, q = a - i, b - j
        return (z[j, i] * (1 - p) + z[j, i + 1] * p) * (1 - q) + (z[j + 1, i] * (1 - p) + z[j + 1, i + 1] * p) * q
    return at


def case_file(unit, name, far, slope, up, seed):
    """
    A closed file as it comes off the shelf: two boards with a fold on the left, a finger of papers that have crept out of them, a
    tab with its letters, a cotton tape and a label pasted on. It is made lying flat, its far edge at 0, and then put on the pile.
    """
    w, h = CASE[0] * unit, CASE[1] * unit
    thick, board_z, r = 0.62, 0.085, np.random.default_rng(seed)
    before = set(bpy.data.objects)
    cover = surface(f'cover_{name}', f'cover_{name}', 0.86, 0.24, 1.0, sheen=0.10)
    core = flat(f'core_{name}', {'ar': (0.500, 0.350, 0.175), 'de': (0.235, 0.235, 0.165), 'zw': (0.330, 0.165, 0.105)}[name], 0.95, 0, 0.1)
    # The back board with its tab
    slab('back', soft(w, h, 0.55, (0.0, -h / 2)), 0.0, board_z, cover, (w, h), 0.022, shift=(0.5, 1.0))
    tx, tw, th = {'ar': -11.0, 'de': 1.0, 'zw': 12.5}[name] * unit, 13.0 * unit, 4.3 * unit
    tab = [(tx + tw / 2 + 0.75, -0.7), (tx + tw / 2 + 0.55, 0.10), (tx + tw / 2 + 0.16, th - 0.34), (tx + tw / 2 - 0.12, th - 0.06), (tx + tw / 2 - 0.42, th)]
    tab = tab + [(2 * tx - x, y) for x, y in tab[::-1]]
    slab('tab', tab, 0.004, board_z + 0.004, cover, (w, h), 0.022, shift=(0.5, 0.9))
    sheet('tag', (8.4, 3.0), (tx / unit, {'ar': 2.72, 'de': 2.45, 'zw': 2.35}[name]), r.uniform(-0.03, 0.03), surface(f'tag_{name}', f'tag_{name}', 0.9, 0.2, 1.0), unit, board_z + 0.012, 0.006, seed + 2, (0.02, 0.05, 0.0, 0.03), 0.8, n=(40, 18), alone=True)
    # What is in it
    n = 11
    step = (thick - board_z) / n
    for i in range(n):
        tone = r.uniform(0.62, 1.0)
        leaf = flat(f'leaf_{name}{i}', (0.560 * tone, 0.475 * tone, 0.325 * tone * r.uniform(0.85, 1.05)), 0.95, 0, 0.1)
        x1, y1 = w / 2 - r.uniform(-0.42, 0.55), -h + r.uniform(0.1, 0.9)
        o = slab('leaf', square(-w / 2 + 0.7, x1, y1, -r.uniform(0.25, 0.7)), board_z + i * step, board_z + (i + 0.86) * step, leaf, (20.0, 20.0))
        o.rotation_euler = (0, 0, r.uniform(-0.007, 0.007))
    # The front board: it stands off a little where it is always opened
    nu, nv = 110, 150
    front = sheet('front', CASE, (0.0, -CASE[1] / 2), 0.0, cover, unit, thick + 0.05, 0.055, seed, (0.02, 0.34, 0.0, 0.42), 9.0, (), (nu, nv), thick=board_z, under=core, r=0.55, alone=True)
    front.location = (0, 0, 0)
    z_at = heights(front, nu, nv, w, h)
    # The fold
    n = 18
    a = np.linspace(-math.pi / 2, math.pi / 2, n)
    ys = np.linspace(-0.40, -h + 0.40, 60)
    top = z_at(np.full(60, -w / 2 + 0.02), ys + h / 2)
    fold = np.zeros((60, n, 3))
    mid, half = top / 2, top / 2
    fold[..., 0] = -w / 2 + 0.10 - (0.10 + 0.30 * np.cos(a))[None]
    fold[..., 1] = ys[:, None]
    fold[..., 2] = mid[:, None] + half[:, None] * np.sin(a)[None]
    uu, vv = np.meshgrid(np.linspace(0.06, 0.0, n), np.linspace(1, 0, 60))
    grid('fold', fold, cover, np.stack([uu, vv], -1), flip=True)
    # Cotton tape, once round it
    tied = flat(f'cotton_{name}', (0.170, 0.014, 0.011), 0.90, 0, 0.12, 0.45)
    k, wide = 9, 0.46
    ys = np.concatenate([np.full(8, 0.030), np.linspace(0.028, -h, 150)])
    x0 = (-CASE[0] / 2 + 2.5) * unit
    tape = np.zeros((len(ys), k, 3))
    q = np.linspace(-0.5, 0.5, k)
    sway = 0.05 * np.sin(np.linspace(0, 7, len(ys)))
    tape[..., 0] = x0 + q[None] * wide + sway[:, None]
    tape[..., 1] = ys[:, None]
    tape[..., 2] = z_at(tape[..., 0], np.minimum(ys, -0.02)[:, None] + h / 2) + 0.012 + 0.014 * (1 - (2 * q[None]) ** 4)
    tape[:8, :, 2] = np.linspace(0.02, 1, 8)[:, None] * tape[8, :, 2][None]
    grid('tape', tape, tied)
    # The label: pasted on, not quite smoothly, and one corner of it is dry
    lw, lh = LABEL[0] * unit, LABEL[1] * unit
    turn = r.uniform(-0.016, 0.016)
    u, v = np.meshgrid(np.linspace(0, 1, 120), np.linspace(0, 1, 70))
    x, y = (u - 0.5) * lw, (0.5 - v) * lh
    px, py = LABEL_AT[0] * unit + math.cos(turn) * x - math.sin(turn) * y, LABEL_AT[1] * unit + math.sin(turn) * x + math.cos(turn) * y
    glue = waves(u * 5, v * 3, seed + 6, 1.0)
    z = z_at(px, py + h / 2) + 0.014 + 0.006 * (glue - glue.min())
    cu, cv = ((1, 0), (0, 1), (1, 1))[seed % 3]
    z += 0.16 * np.clip(1 - np.hypot((u - cu) * lw, (v - cv) * lh) / 2.3, 0, 1) ** 1.9
    pos = np.stack([px, py, z], -1)
    grid('label', pos, surface(f'label_{name}', f'label_{name}', 0.86, 0.25, 1.0, holes=True))
    # On to the pile
    c, s = math.cos(slope), math.sin(slope)
    at = np.array((CASE_X * unit, far * unit, up))
    for o in set(bpy.data.objects) - before:
        x, y, z = o.location
        o.rotation_euler = (slope, 0, o.rotation_euler.z)
        o.location = (x + at[0], c * y - s * z + at[1], s * y + c * z + at[2])
    lies('case_' + name, np.stack([pos[..., 0], c * pos[..., 1] - s * pos[..., 2], s * pos[..., 1] + c * pos[..., 2]], -1) + at, LABEL, unit)


def scene_file(state):
    unit = 0.40
    PARTS.clear()
    table(unit)
    with Part('base'):
        for o in list(bpy.data.objects):
            PARTS.setdefault('table', set()).add(o)
        # Open for so long that the boards have forgotten the fold
        inside = surface('inside', 'file_inside', 0.88, 0.22, 1.0, sheen=0.08)
        core = flat('core', (0.520, 0.370, 0.190), 0.95, 0, 0.1)
        sheet('folder', FOLDER, FOLDER_AT, rad(0.25), inside, unit, 0.13, 0.10, 401, (0.34, 0.26, 0.42, 0.18), 13.0, (('x', 0.0, -0.10, 2.6),), (260, 200), thick=0.08, under=core, r=0.9)
        spare, letter = surface('spare', 'under_form', 0.9, 0.2, 1.0), surface('letter', 'under_form', 0.9, 0.2, 1.0, gain=0.84)
        sheet('letter', (48.5, 77.0), (-2.6, 6.0), rad(1.7), letter, unit, 0.12, 0.05, 411, (0.15, 0.1, 0.35, 0.2), 6.0, n=(90, 130))
        sheet('spare_a', (50.0, 78.0), (50.6, 4.6), rad(-1.5), spare, unit, 0.12, 0.04, 412, (0, 0.1, 0.2, 0.35), 6.0, n=(80, 120))
        sheet('spare_b', (49.0, 77.0), (49.2, 4.9), rad(1.1), letter, unit, 0.14, 0.04, 413, (0, 0.1, 0.2, 0.3), 6.0, n=(80, 120))
        push_button(unit, BUTTONS['file'], state == 'push', True)
        about(unit, [('pencil', 5.0, -43.6, 0.045), ('mug', 94.0, 31.0, 0.9), ('coins', 83.6, 3.0, 2.3)])
    # The pile leans, each file on the edge of the one below it
    thick = 0.74
    slope = math.asin(thick / (29.5 * unit))
    with Part('case_ar'):
        case_file(unit, 'ar', CASES['ar'], 0.0, 0.02, 421)
    far = 0.02 + CASE[1] * unit * math.sin(slope)
    with Part('case_de'):
        case_file(unit, 'de', CASES['de'], slope, far, 425)
    with Part('case_zw'):
        case_file(unit, 'zw', CASES['zw'], slope, far, 429)
    bare = PILE.z.copy()
    full = bare.copy()
    for i, name in enumerate(('ar', 'de', 'zw')):
        PILE.z[:] = bare
        with Part('photo_' + name):
            gloss = surface('photo_' + name, 'photo_' + name, 0.24, 0.45, 1.0)
            sheet('photo', PHOTO, (-3.2, 25.0), rad(1.6), gloss, unit, 0.13, 0.05, 431 + i, ((0.10, 0.55, 0.42, 0.20), (0.50, 0.12, 0.20, 0.50), (0.16, 0.60, 0.50, 0.16))[i], 7.5, (('y', 0.0, 0.10, 6.0),), (150, 120), 'photo' if not i else None, thick=0.022)
            clip((-20.5, 44.2), rad(3), unit, z=0.30)
        full = np.maximum(full, PILE.z)
    with Part('slip'):
        sheet('slip', SLIP, (-2.0, -16.8), rad(-1.5), surface('cutting', 'cutting', 0.95, 0.12, 1.0, through=0.08), unit, 0.13, 0.07, 441, (0.05, 0.42, 0.50, 0.16), 6.0, (('y', -1.1, 0.16, 1.8),), (160, 120), 'slip')
        # A strip of old adhesive tape holds it
        sheet('strip', (10.5, 3.3), (-3.4, -0.35), rad(3.5), flat('strip', (0.400, 0.255, 0.085), 0.34, 0, 0.5), unit, 0.035, 0.012, 443, (0, 0.10, 0, 0.03), 1.4, n=(70, 24))
        full = np.maximum(full, PILE.z)
    for i, x in enumerate((-12.9, 12.6)):
        PILE.z[:] = bare
        with Part(f'sheet_{i + 1}'):
            turn = rad((-0.45, 0.55)[i])
            tab = surface(f'stage_{i}', f'stage_tab_{i + 1}', 0.84, 0.25, 1.0)
            y = FORM[1] / 2 + 5.4 - STAGE[1] / 2
            c, s = math.cos(turn), math.sin(turn)
            sheet('stage', STAGE, (FORM_AT[0] + c * x - s * y, FORM_AT[1] + s * x + c * y), turn, tab, unit, 0.15, 0.02, 451 + i, (0.03, 0.08, 0, 0), 2.6, n=(70, 34), words=f'stage_{i + 1}', thick=0.03, r=0.42)
            sheet('form', FORM, FORM_AT, turn, surface(f'dossier_{i}', f'dossier_{i + 1}', 0.90, 0.20, 1.0, through=0.05, holes=True), unit, 0.16, 0.055, 461 + i,
                  ((0.10, 0.12, 0.30, 0.75), (0.08, 0.30, 0.55, 0.40))[i], 6.5, (('y', 13.2, 0.17, 2.3), ('y', -13.4, 0.15, 2.3)), (130, 190), f'sheet_{i + 1}')
        full = np.maximum(full, PILE.z)
    # Four seamless one-piece die-cut vertical-tab sheets for 3-4 stage campaigns (e.g. Argentina)
    # Each sheet is a SINGLE continuous paper mesh whose right edge die-cuts into its own unique stage tab.
    for i, y_off in enumerate((28.2, 9.4, -9.4, -28.2)):
        PILE.z[:] = bare
        with Part(f'sheet_v{i + 1}'):
            turn = rad((-0.38, 0.28, -0.22, 0.40)[i])
            o = sheet(
                'form', FORM_VTAB, FORM_VTAB_AT, turn,
                surface(f'dossier_v{i}', f'dossier_v{i + 1}', 0.90, 0.20, 1.0, through=0.05, holes=True),
                unit, 0.16, 0.055, 491 + i,
                ((0.10, 0.14, 0.28, 0.58), (0.08, 0.22, 0.48, 0.34), (0.11, 0.15, 0.34, 0.52), (0.09, 0.20, 0.42, 0.40))[i],
                6.5, (('y', 13.2, 0.17, 2.3), ('y', -13.4, 0.15, 2.3)), (150, 190), None,
            )
            # Fit both the body print plane (sheet_v{i+1}) and the merged tab print plane (vstage_{i+1}) on this single mesh!
            v_arr = np.empty(len(o.data.vertices) * 3, np.float32)
            o.data.vertices.foreach_get('co', v_arr)
            grid_pos = v_arr.reshape(190, 150, 3).astype(float)
            def sample_subgrid(u0, u1, v0, v1, su=40, sv=40):
                us = np.linspace(u0, u1, su) * (150 - 1)
                vs = np.linspace(v0, v1, sv) * (190 - 1)
                uu, vv = np.meshgrid(us, vs)
                i0, j0 = np.minimum(uu.astype(int), 148), np.minimum(vv.astype(int), 188)
                p, q = (uu - i0)[..., None], (vv - j0)[..., None]
                return ((grid_pos[j0, i0] * (1 - p) + grid_pos[j0, i0 + 1] * p) * (1 - q) +
                        (grid_pos[j0 + 1, i0] * (1 - p) + grid_pos[j0 + 1, i0 + 1] * p) * q)
            u_split = FORM_V_BODY[0] / FORM_VTAB[0]
            lies(f'sheet_v{i + 1}', sample_subgrid(0.0, u_split, 0.0, 1.0, 120, 180), FORM_V_BODY, unit)
            v_top = (FORM_VTAB[1] / 2 - (y_off + VSTAGE[1] / 2)) / FORM_VTAB[1]
            v_bot = (FORM_VTAB[1] / 2 - (y_off - VSTAGE[1] / 2)) / FORM_VTAB[1]
            lies(f'vstage_{i + 1}', sample_subgrid(u_split, 1.0, v_top, v_bot, 28, 60), VSTAGE, unit)
    PILE.z[:] = full
    with Part('index'):
        sheet('index', INDEX, INDEX_AT, rad(-1.7), surface('index_card', 'index_card', 0.72, 0.30, 1.0), unit, 0.30, 0.05, 471, (0.10, 0.24, 0.34, 0.15), 8.0, (), (130, 140), 'index', thick=0.034, r=0.3)
    BOXES.clear()
    bpy.context.view_layer.update()
    for name in LOOSE:
        p = np.concatenate([np.array([o.matrix_world @ v.co for v in o.data.vertices]) for o in PARTS[name] if o.type == 'MESH']) / unit
        q = seen(p)
        (x0, y0), (x1, y1) = q.min(0), q.max(0)
        # Room for its shadow, and whole pixels
        BOXES[name] = [math.floor((x0 - 2.5) / 1.25) * 1.25, max(-50.0, math.floor((y0 - 2.5) / 1.25) * 1.25), math.ceil((x1 + 5.0) / 1.25) * 1.25, min(50.0, math.ceil((y1 + 3.0) / 1.25) * 1.25)]
    # Only one thing at a time; what it can throw its shadow on is there without being seen
    below = {'case_ar': (), 'case_de': ('case_ar',), 'case_zw': ('case_ar', 'case_de'), 'index': ('photo_ar', 'slip', 'sheet_1')}
    ground_ = PARTS['table'] | PARTS['base']
    for name in LOOSE:
        for o in PARTS[name]:
            o.hide_render = state != name and name not in below.get(state, ())
            o.is_shadow_catcher = state != name
    if state in LOOSE:
        for o in ground_:
            o.is_shadow_catcher = True
    # Several of them together, for a look at the light: --show case_ar,photo_ar
    if arg('--show'):
        for o in set().union(*(PARTS[name] for name in arg('--show').split(','))):
            o.hide_render = o.is_shadow_catcher = False
    return unit


LOOSE = ('case_ar', 'case_de', 'case_zw', 'photo_ar', 'photo_de', 'photo_zw', 'slip', 'sheet_1', 'sheet_2', 'sheet_v1', 'sheet_v2', 'sheet_v3', 'sheet_v4', 'index')


def scene_leaf(state):
    """The charts beside the table. The game puts the pack together itself, so each part is a picture of its own."""
    unit = 0.40
    if state == 'tab':
        o = sheet('tab', TAB, (0, 0), 0.0, surface('tab', 'tab', 0.80, 0.30, 1.0), unit, 0.0, 0.02, 231, n=(60, 120), thick=0.05, r=0.62)
        # Folded over at its outer edge
        for v in o.data.vertices:
            v.co.z -= 0.34 * max(0.0, v.co.x / (TAB[0] / 2 * unit)) ** 7
        o.data.update()
        return unit
    pack, holder = hanging(unit, LEAF, 'leaf', 221, 17, None, (-0.95, 1.15))
    # All of it, or only the leaf in front, which is changed for another; and what goes over that
    holder.visible_camera = state != 'front'
    for k, o in enumerate(pack):
        o.visible_camera = not state or (state == 'front' and not k)
    return unit


# What is in each picture, from its middle (left, top, right, bottom); which other states there are, and which part they change
WHOLE = (-100, -50, 100, 50)
SCENES = {
    'book': dict(make=scene_book, states=('push',)),
    'news': dict(make=scene_news, states=('push',)),
    'forms': dict(make=scene_forms),
    'report': dict(make=scene_report, states=('push',)),
    'clipboard': dict(make=scene_clipboard),
    'drawer': dict(make=scene_drawer),
    'panel': dict(make=scene_panel, states=('push', 'keys')),
    'cards': dict(make=scene_cards, states=('bare',)),
    'wire': dict(make=scene_wire, states=('bare',)),
    'file': dict(make=scene_file, pitch=70.0, states=('push', *LOOSE)),
    'page': dict(make=scene_page, hangs=True, box=(-28, -57, 28, 33)),
    'slip': dict(make=scene_slip, hangs=True, box=(-23.5, -57, 23.5, 13.5)),
    'leaf': dict(make=scene_leaf, hangs=True, box=(-35, -61, 35, 46), states=('front', 'clip', 'tab')),
}


def region(name, state):
    if arg('--crop'):
        return [float(v) for v in arg('--crop').split(',')]
    if name == 'file' and state in BOXES:
        return BOXES[state]
    if name == 'wire' and state:
        return [-57, -22, 57, 30]
    if name == 'leaf' and state:
        return {'front': [-35, -44, 35, 46], 'clip': [-11, -61, 11, -36], 'tab': [-4.5, -8.5, 4.5, 8.5]}[state]
    if state == 'push':
        b = BUTTONS[name]
        q = button_region((b[0], b[1] - 1.5) if name == 'panel' else b)
        if name == 'panel':
            q[1] -= 9
        return q
    return SCENES[name].get('box', WHOLE)


def render(name, state=None):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    PRINTS.clear()
    PILE.z[:] = -1.0
    plan = SCENES[name]
    hangs = plan.get('hangs', False)
    look(90.0 if hangs else plan.get('pitch', TABLE))
    # One of the things that lie on others: photographed without them, with the shadow it throws
    loose = name == 'file' and state in LOOSE
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    made = plan['make'](state)
    unit, cuts = made if isinstance(made, tuple) else (made, None)
    if hangs:
        s = unit / 0.25
        light('key', (-30 * s, 24 * s, 30 * s), (0, 0, 0), (1.0, 0.80, 0.56), 34000 * s * s, spot_size=rad(70), spot_blend=0.9, shadow_soft_size=2.2 * s)
        light('room', (30 * s, -10 * s, 44 * s), (0, 0, 0), (0.72, 0.84, 1.0), 2600 * s * s, type='AREA', shape='DISK', size=34 * s)
    else:
        ground(unit)
        lamp(unit, 0.0, name == 'wire', name == 'file')
    # The picture is cut out of a taller one if the thing needs it
    tall = 100.0 if not hangs else 124.0
    cam = bpy.data.cameras.new('eye')
    cam.sensor_fit = 'VERTICAL'
    cam.angle = 2 * math.atan(tall / 2 / FOCAL)
    d = FOCAL * unit
    cam.dof.use_dof = not hangs
    cam.dof.focus_distance = d
    cam.clip_end = 5000
    o = bpy.data.objects.new('eye', cam)
    o.location = (0, -d * cosp, d * sinp)
    o.rotation_euler = (math.pi / 2 - math.asin(sinp), 0, 0)
    scene.collection.objects.link(o)
    scene.camera = o
    # Aperture: a radius of a millimetre at the size of a book
    cam.dof.aperture_fstop = cam.lens * 1e-3 / (2 * 0.11 * unit / 0.25)
    world = bpy.data.worlds.new('dark')
    scene.world = world
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs[0].default_value = (0.75, 0.86, 1.0, 1)
    world.node_tree.nodes['Background'].inputs[1].default_value = 0.010 if not hangs else 0.03
    cpu = arg('--cpu')
    if cpu:
        scene.cycles.device = 'CPU'
        scene.render.threads_mode, scene.render.threads = 'FIXED', int(cpu)
    else:
        import build_back_room as room
        room.use_gpu(scene)
    c = scene.cycles
    c.max_bounces, c.diffuse_bounces, c.glossy_bounces, c.transmission_bounces = 6, 4, 3, 4
    c.sample_clamp_indirect = 6.0
    c.samples = int(arg('--samples', 128))
    c.use_adaptive_sampling, c.adaptive_threshold = True, float(arg('--noise', 0.012))
    c.use_denoising, c.denoiser = True, 'OPENIMAGEDENOISE'
    c.denoising_input_passes = 'RGB_ALBEDO_NORMAL'
    scene.view_settings.view_transform = 'Raw'
    s = scene.render
    s.film_transparent = hangs or loose
    # Pixels for one unit
    fine = float(arg('--fine', 6))
    s.resolution_x, s.resolution_y = round(200 * fine), round(tall * fine)
    x0, y0, x1, y1 = region(name, state)
    if (x0, y0, x1, y1) != WHOLE:
        s.use_border, s.use_crop_to_border = True, True
        s.border_min_x, s.border_max_x = (x0 + 100) / 200, (x1 + 100) / 200
        s.border_min_y, s.border_max_y = (tall / 2 - y1) / tall, (tall / 2 - y0) / tall
    s.image_settings.file_format, s.image_settings.color_depth, s.image_settings.color_mode = 'OPEN_EXR', '16', 'RGBA' if hangs or loose else 'RGB'
    out = os.path.join(WORK, 'out')
    os.makedirs(out, exist_ok=True)
    whole = (name if not state else f'{name}_{state}') + arg('--as', '')
    s.filepath = os.path.join(out, whole + '.exr')
    def dump_npy(exr_path):
        im = bpy.data.images.load(exr_path, check_existing=False)
        im.colorspace_settings.name = 'Non-Color'
        w, h = im.size
        buf = np.empty(w * h * 4, np.float32)
        im.pixels.foreach_get(buf)
        np.save(exr_path + '.npy', buf.reshape(h, w, 4)[::-1].copy())
        bpy.data.images.remove(im)

    if '--no-render' not in ARGV:
        bpy.ops.render.render(write_still=True)
        if '--dump-npy' in ARGV:
            dump_npy(s.filepath)
        if loose:
            # Which part of that is the thing itself, and which its shadow
            for o in bpy.data.objects:
                o.hide_render = o.type != 'LIGHT' and o not in PARTS[state] and o is not scene.camera
            c.samples, c.use_denoising, c.use_adaptive_sampling = 32, False, False
            s.filepath = os.path.join(out, whole + '_mask.exr')
            bpy.ops.render.render(write_still=True)
            if '--dump-npy' in ARGV:
                dump_npy(s.filepath)
    if state is None and not arg('--crop'):
        places = {}
        for p in PRINTS:
            places[p], du, dv = fit(p, 0.0)
            most = max(float(np.abs(du).max()), float(np.abs(dv).max()))
            np.savez(os.path.join(out, f'{name}_{p}.npz'), du=du, dv=dv)
            print('PRINT', name, p, places[p], 'bends by', round(most, 2), flush=True)
        known = dict(focal=round(FOCAL, 3), box=list(region(name, None)), clear=hangs, prints=places, states={t: list(region(name, t)) for t in plan.get('states', ())})
        if cuts:
            known['rows' if isinstance(cuts, list) else 'cuts'] = cuts
        if name == 'file':
            known['loose'] = LOOSE
        with open(os.path.join(out, name + '.json'), 'w') as f:
            json.dump(known, f)
    print('DONE', whole, flush=True)


if __name__ == '__main__':
    for name in arg('--only', ','.join(SCENES)).split(','):
        # news, or one of its states: news:push
        name, _, one = name.partition(':')
        for state in ((one,) if one else (None, *SCENES[name].get('states', ())) if '--states' in ARGV else (None,)):
            render(name, state)
