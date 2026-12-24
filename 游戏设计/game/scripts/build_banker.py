"""
The opponent: the banker in the black hat. An old man's face carved out of walnut, split and held together with
staples, gold glasses, a trench coat with its collar up, and nothing at all inside.

    blender -b --factory-startup -P scripts/build_banker.py -- --preview /tmp/banker [--closeup | --above] [--cpu 4]
    blender -b --factory-startup -P scripts/build_banker.py -- --bake public/assets/models [--samples 192] [--only arms]

Keeps the look and proportions of the first model (enemy_black_mist_hat.glb, which also lends its glasses); face, hat
and coat are sculpted anew from signed distance fields. Path-traced under the back room's lamp. The sleeves are a cloth
simulation (build_arms.py, `--cloth` keeps it), bent here the way he rests (banker_rest.json) and lit together with the coat.
Coordinates are the game's (x right, y up, z towards the player), in the units of BlackMistBoss.tsx's scaled group.
"""
import math
import os
import random
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import build_arms as arms  # noqa: E402
import build_back_room as room  # noqa: E402
from build_back_room import P, Nodes, arg  # noqa: E402

SOURCE = os.path.join(HERE, '..', 'public', 'assets', 'models', 'enemy_black_mist_hat.glb')
HEAD_POS, HEAD_SCALE = (0.0, 1.24, 0.0), 1.38
COAT_POS, COAT_SCALE = (0.0, 0.85, 0.0), 1.42
FACE_TRIS, HAT_TRIS, BAND_TRIS, COAT_TRIS = 11000, 4200, 700, 9000
REST = arms.rest_pose()
LAMP = (0.26, 1.88, 2.00)
ATLAS = int(arg('--atlas', 2048))
CAMERA = (0.025, 1.34, 3.875)
# From where the player looks down on the table while the round is settled
ABOVE = (-0.054, 1.825, 2.226)
rng = random.Random(1929)

# How strongly the game mixes each baked light: the red one surges when he attacks, the last one is his own eyes
TINTS = {'main': 1.0, 'red': 0.30, 'eyes': 0.55}


# --------------------------------------------------------------------------------------------- distance fields
def smin(a, b, k):
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1)
    return b * (1 - h) + a * h - k * h * (1 - h)


def smax(a, b, k):
    return -smin(-a, -b, k)


def bump(v, w):
    return np.exp(-(v / w) ** 2)


def ramp(v, lo, hi):
    t = np.clip((v - lo) / (hi - lo), 0, 1)
    return t * t * (3 - 2 * t)


class Field:
    def __init__(self, lo, hi, step):
        self.lo, self.step = np.array(lo, np.float32), step
        n = [int(round((h - l) / step)) + 1 for l, h in zip(lo, hi)]
        axes = [l + np.arange(c, dtype=np.float32) * step for l, c in zip(lo, n)]
        self.x, self.y, self.z = np.meshgrid(*axes, indexing='ij', sparse=True)

    @classmethod
    def at(cls, points):
        o = cls.__new__(cls)
        o.x, o.y, o.z = points[:, 0], points[:, 2], -points[:, 1]
        return o

    def both(self):
        """The same field folded over, so that a shape on the right is on the left as well."""
        o = Field.__new__(Field)
        o.x, o.y, o.z = np.abs(self.x), self.y, self.z
        return o

    def ball(self, c, r):
        px, py, pz = (self.x - c[0]) / r[0], (self.y - c[1]) / r[1], (self.z - c[2]) / r[2]
        k0 = np.sqrt(px * px + py * py + pz * pz)
        k1 = np.sqrt((px / r[0]) ** 2 + (py / r[1]) ** 2 + (pz / r[2]) ** 2) + 1e-6
        return k0 * (k0 - 1) / k1

    def along(self, a, b):
        a, b = np.array(a, np.float32), np.array(b, np.float32)
        d = b - a
        return np.clip(((self.x - a[0]) * d[0] + (self.y - a[1]) * d[1] + (self.z - a[2]) * d[2]) / d.dot(d), 0, 1)

    def rod(self, a, b, ra, rb=None):
        rb = ra if rb is None else rb
        t = self.along(a, b)
        d = [q - p for p, q in zip(a, b)]
        r = ra + (rb - ra) * t
        return np.sqrt((self.x - a[0] - t * d[0]) ** 2 + (self.y - a[1] - t * d[1]) ** 2 + (self.z - a[2] - t * d[2]) ** 2) - r

    def mesh(self, d, name):
        import openvdb

        grid = openvdb.FloatGrid(1.0)
        grid.copyFromArray(np.broadcast_to(d, np.broadcast_shapes(self.x.shape, self.y.shape, self.z.shape)).astype(np.float32), tolerance=0.0)
        points, quads = grid.convertToQuads(isovalue=0.0)
        points = points * self.step + self.lo
        me = bpy.data.meshes.new(name)
        me.from_pydata([P(*p) for p in points.tolist()], [], quads.tolist())
        bm = bmesh.new()
        bm.from_mesh(me)
        # Keep the outer shell only
        bm.verts.ensure_lookup_table()
        seen, best = set(), []
        for v in bm.verts:
            if v.index in seen:
                continue
            stack, part = [v], []
            seen.add(v.index)
            while stack:
                cur = stack.pop()
                part.append(cur)
                for e in cur.link_edges:
                    o = e.other_vert(cur)
                    if o.index not in seen:
                        seen.add(o.index)
                        stack.append(o)
            if len(part) > len(best):
                best = part
        keep = {v.index for v in best}
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.index not in keep], context='VERTS')
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(me)
        bm.free()
        return me


def curve(points, n=6):
    """A smooth line through the points."""
    p = [np.array(q, float) for q in (points[0], *points, points[-1])]
    out = []
    for i in range(1, len(p) - 2):
        for t in np.linspace(0, 1, n, endpoint=False):
            out.append(0.5 * (2 * p[i] + (p[i + 1] - p[i - 1]) * t + (2 * p[i - 1] - 5 * p[i] + 4 * p[i + 1] - p[i + 2]) * t ** 2
                              + (3 * p[i] - p[i - 1] - 3 * p[i + 1] + p[i + 2]) * t ** 3))
    return [tuple(q) for q in out] + [tuple(p[-1])]


def trail(x, y, points):
    """Distance from a line drawn on the front of the face, how far along it, and on which side."""
    best, where, side = np.full(np.broadcast_shapes(x.shape, y.shape), 9.0, np.float32), 0.0, 0.0
    for i, (p, q) in enumerate(zip(points, points[1:])):
        dx, dy = q[0] - p[0], q[1] - p[1]
        t = np.clip(((x - p[0]) * dx + (y - p[1]) * dy) / (dx * dx + dy * dy), 0, 1)
        d = np.sqrt((x - p[0] - t * dx) ** 2 + (y - p[1] - t * dy) ** 2)
        near = d < best
        where = np.where(near, (i + t) / (len(points) - 1), where)
        side = np.where(near, np.sign((x - p[0]) * dy - (y - p[1]) * dx), side)
        best = np.where(near, d, best)
    return best, where, side


def inside(x, y, points):
    """Signed distance to a polygon drawn on the front, negative inside it."""
    d, wind = np.full(np.broadcast_shapes(x.shape, y.shape), 9.0, np.float32), False
    for p, q in zip(points, points[1:] + points[:1]):
        dx, dy = q[0] - p[0], q[1] - p[1]
        t = np.clip(((x - p[0]) * dx + (y - p[1]) * dy) / (dx * dx + dy * dy), 0, 1)
        d = np.minimum(d, np.sqrt((x - p[0] - t * dx) ** 2 + (y - p[1] - t * dy) ** 2))
        if dy:
            wind = np.logical_xor(wind, ((p[1] > y) != (q[1] > y)) & (x < dx * (y - p[1]) / dy + p[0]))
    return np.where(wind, -d, d)


def reduce(me, tris):
    obj = bpy.data.objects.new(me.name, me)
    bpy.context.scene.collection.objects.link(obj)
    count = sum(len(p.vertices) - 2 for p in me.polygons)
    mod = obj.modifiers.new('reduce', 'DECIMATE')
    mod.ratio = min(1.0, tris / count)
    mod.use_collapse_triangulate = True
    out = bpy.data.meshes.new_from_object(obj.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    bpy.data.objects.remove(obj)
    for p in out.polygons:
        p.use_smooth = True
    print('REDUCED', me.name, count, '->', len(out.polygons), flush=True)
    return out


# -------------------------------------------------------------------------------------------------------- face
EYE = (0.064, -0.006, 0.0270, 0.0098)          # x, y, half width, half height of the holes
SPLIT = curve([(-0.050, 0.098), (-0.056, 0.060), (-0.052, 0.026), (-0.066, -0.004), (-0.072, -0.040), (-0.066, -0.082),
               (-0.076, -0.128), (-0.070, -0.176), (-0.078, -0.226)])


def eye_gap(m, y):
    u = (m - EYE[0]) / EYE[2]
    arch = np.clip(1 - u * u, 0, 1)
    return np.abs(y - EYE[1] + 0.0050 * u + 0.0016 * arch) - EYE[3] * np.sqrt(arch) + 0.012 * np.clip(np.abs(u) - 1, 0, 4)


def mouth_y(x):
    return -0.1290 - 2.9 * x * x + 0.0016 * np.sin(x * 46 + 0.8)


def face_field():
    f = Field((-0.180, -0.268, -0.010), (0.180, 0.150, 0.236), 0.0019)
    # Cut by hand, by eye
    x0, y0, z0 = f.x, f.y, f.z
    f.x, f.y = x0 + 0.0034 * np.sin(y0 * 13 + 0.6), y0 + 0.0030 * np.sin(x0 * 14 + 0.5)
    x, y, z, s = f.x, f.y, f.z, f.both()
    m = s.x
    front = ramp(z, 0.03, 0.08)

    d = f.ball((0, 0.040, 0.008), (0.146, 0.150, 0.140))
    d = smin(d, f.ball((0, -0.062, 0.026), (0.130, 0.120, 0.124)), 0.060)
    d = smin(d, f.ball((0, -0.156, 0.046), (0.098, 0.084, 0.090)), 0.060)
    d = smin(d, f.ball((0, -0.207, 0.110), (0.042, 0.031, 0.042)), 0.034)                                # chin
    d = smin(d, s.rod((0.060, -0.050, 0.130), (0.120, -0.026, 0.078), 0.021, 0.026), 0.028)              # cheekbones
    d = smax(d, -s.ball((0.126, -0.124, 0.130), (0.044, 0.050, 0.058)), 0.046)                           # nothing under them
    d = smin(d, s.ball((0.074, -0.182, 0.076), (0.024, 0.030, 0.034)), 0.044)                            # jowls
    d = smin(d, s.rod((0.015, 0.024, 0.150), (0.100, 0.042, 0.110), 0.0165, 0.0115), 0.020)              # brow, frowning
    d = smax(d, -s.ball((0.064, -0.004, 0.176), (0.042, 0.026, 0.045)), 0.016)                           # sockets

    # A long nose that has been broken once
    d = smin(d, f.rod((0.001, 0.020, 0.150), (0.0030, -0.052, 0.190), 0.0122, 0.0140), 0.018)
    d = smin(d, f.ball((0.0015, -0.012, 0.174), (0.0118, 0.0160, 0.0140)), 0.010)
    d = smin(d, f.ball((0.0025, -0.070, 0.196), (0.0180, 0.0165, 0.0200)), 0.012)
    d = smin(d, s.ball((0.0205, -0.075, 0.174), (0.0122, 0.0122, 0.0180)), 0.006)
    d = smax(d, -s.ball((0.0106, -0.0885, 0.182), (0.0054, 0.0062, 0.0130)), 0.003)

    # A hood of skin that has come down over the eye, and the bag under it
    gap, u = eye_gap(m, y), (m - EYE[0]) / EYE[2]
    line = y - EYE[1] + 0.0050 * u
    above, below = ramp(line, -0.002, 0.004), 1 - ramp(line, -0.004, 0.002)
    d = d - 0.0088 * bump(line - 0.0165 + 0.0050 * u + 0.0030 * u * u, 0.0072) * bump(u - 0.15, 1.35) * above * front
    d = d + 0.0062 * bump(line - 0.0290 + 0.0060 * u, 0.0034) * bump(u, 1.15) * front
    d = d - 0.0034 * bump(gap - 0.0030, 0.0028) * below * bump(u, 1.1) * front
    d = d - 0.0062 * bump(line + 0.0225 + 0.0040 * u * u, 0.0076) * bump(u - 0.05, 0.95) * front
    d = d + 0.0068 * bump(line + 0.0345 - 0.0085 * u * u + 0.003 * u, 0.0034) * bump(u + 0.1, 1.05) * front
    d = d + 0.0030 * bump(line + 0.0160 - 0.0050 * u * u, 0.0020) * bump(u + 0.25, 0.75) * front
    d = smax(d, -np.maximum(gap, 0.062 - z), 0.0016)
    cx, cy = m - 0.093, y - EYE[1] + 0.006
    r, turn = np.sqrt(cx * cx + cy * cy), np.arctan2(cy, cx)
    for a in (-0.75, -0.30, 0.12, 0.55):
        d = d + 0.0030 * bump(r * (turn - a), 0.0022) * ramp(r, 0.003, 0.010) * (1 - ramp(r, 0.020, 0.038)) * front

    # Mouth: one cut, thin lips, corners down
    line = y - mouth_y(x)
    wide = 1 - ramp(m, 0.038, 0.051)
    d = d - 0.0036 * bump(line - 0.0068, 0.0042) * (1 - ramp(m, 0.024, 0.044)) * front
    d = d - 0.0052 * bump(line + 0.0080, 0.0056) * (1 - ramp(m, 0.022, 0.042)) * front
    d = d + 0.0115 * bump(line, 0.0021) * wide * front
    d = d + 0.0066 * bump(y + 0.1575, 0.0085) * bump(x, 0.034) * front
    purse = np.cos(x * 390 + 2 * np.sin(x * 60)) * (bump(line - 0.0175, 0.0085) + 0.7 * bump(line + 0.0190, 0.0070))
    d = d + 0.0013 * purse * (1 - ramp(m, 0.034, 0.048)) * front
    d = d - 0.0016 * bump(m - 0.0068, 0.0030) * ramp(line, 0.010, 0.016) * (1 - ramp(line, 0.034, 0.042)) * front

    # The folds that a lifetime of that mouth leaves
    fold, t, side = trail(m, y, curve([(0.031, -0.062), (0.046, -0.082), (0.0610, -0.104), (0.0725, -0.130), (0.0770, -0.156)]))
    d = d + (0.0074 * bump(fold, 0.0042) - 0.0056 * bump(fold - 0.0120, 0.0085) * (side > 0)) * (1 - 0.9 * ramp(t, 0.55, 1.0)) * front
    fold, t, side = trail(m, y, curve([(0.0480, -0.140), (0.0545, -0.157), (0.0560, -0.180), (0.0530, -0.202)]))
    d = d + (0.0044 * bump(fold, 0.0030) - 0.0022 * bump(fold - 0.0080, 0.0050) * (side > 0)) * (1 - ramp(t, 0.6, 1.0)) * front
    fold, t, _ = trail(m, y, curve([(0.082, -0.060), (0.092, -0.100), (0.088, -0.142), (0.078, -0.172)]))
    d = d + 0.0040 * bump(fold, 0.0034) * np.sin(np.pi * np.clip(t, 0, 1)) * front
    fold, t, _ = trail(m, y, curve([(0.0095, 0.014), (0.0088, 0.032), (0.0125, 0.052)]))
    d = d + 0.0056 * bump(fold, 0.0028) * (1 - ramp(t, 0.7, 1.0)) * front
    for i, at in enumerate((0.060, 0.076, 0.094)):
        d = d + 0.0044 * bump(y - at - 0.0040 * np.sin(x * 26 + i * 1.9) + 0.5 * x * x, 0.0030) * front * (1 - ramp(m, 0.080, 0.118))
    d = d + 0.0036 * bump(x - 0.002, 0.0040) * bump(y + 0.208, 0.014) * front
    # Hair of the brows, a stroke at a time
    fold, t, _ = trail(m, y, curve([(0.020, 0.026), (0.060, 0.037), (0.104, 0.040)]))
    d = d - (0.0030 + 0.0022 * np.cos((m * 0.75 + y * 0.66) * 520)) * bump(fold, 0.0075) * front

    # Facets the gouge left
    gouge = np.abs(np.sin((0.55 * x + y) * 165 + 2.6 * np.sin(x * 27) + 1.8 * np.sin(y * 33 + z * 20)))
    d = d + 0.0015 * (1 - gouge) * front * ramp(gap, 0.022, 0.034)
    d = d + 0.0012 * np.sin(x * 44 + 2 * np.sin(y * 36)) * np.sin(y * 49 + z * 38)
    # Split with the grain
    fold, t, _ = trail(x, y, SPLIT)
    d = d + 0.0125 * bump(fold, 0.0009 + 0.0012 * np.sin(np.pi * np.clip(t * 0.9 + 0.08, 0, 1))) * front

    d = smax(d, 0.016 - z, 0.004)
    f.x, f.y, f.z = x0, y0, z0
    return f, d


def face_masks(co):
    x, y, z = co[:, 0], co[:, 2], -co[:, 1]
    hole = (1 - ramp(eye_gap(np.abs(x), y), -0.0004, 0.0016)) * (1 - ramp(z, 0.112, 0.128))
    lips = bump(y - mouth_y(x), 0.0034) * (1 - ramp(np.abs(x), 0.044, 0.054)) * ramp(z, 0.08, 0.11)
    return {'void': np.maximum(hole, 1 - ramp(z, 0.018, 0.030)), 'dirt': lips}


# --------------------------------------------------------------------------------------------------------- hat
def crown_side(f):
    t = np.clip((f.y - 0.05) / 0.28, 0, 1.2) ** 1.5
    rx, rz = 0.181 - 0.026 * t, 0.216 - 0.036 * t
    k0 = np.sqrt((f.x / rx) ** 2 + (f.z / rz) ** 2) + 1e-6
    return k0 * (k0 - 1) / (np.sqrt((f.x / rx ** 2) ** 2 + (f.z / rz ** 2) ** 2) + 1e-6)


def hat_field():
    """Black felt, thirty years old: the crease is still there, everything else has gone soft."""
    f = Field((-0.352, -0.012, -0.400), (0.352, 0.366, 0.400), 0.0040)
    x, y, z = f.x, f.y, f.z
    m = np.abs(x)
    crease = 0.050 * bump(x - 0.004, 0.036 + 0.026 * ramp(-z, -0.10, 0.16)) * ramp(z, -0.215, -0.060)
    d = smax(crown_side(f), y - (0.343 - 0.75 * (z - 0.015) ** 2 - 0.55 * np.clip(m - 0.06, 0, 1) ** 2 - crease), 0.046)
    d = d + 0.024 * bump(m - 0.112, 0.046) * bump(y - 0.250, 0.058) * bump(z - 0.120, 0.070)
    d = d + 0.0034 * np.sin(x * 25 + 2.0 * np.sin(y * 19) + 0.4) * np.sin(y * 24 + z * 17 + 1.1)
    d = d + 0.0050 * bump((y - 0.205) - 0.35 * (x + 0.06), 0.012) * bump(x + 0.07, 0.085) * ramp(z, 0.0, 0.1)
    d = np.maximum(d, 0.040 - y)
    out, a = np.sqrt((x / 0.331) ** 2 + (z / 0.378) ** 2), np.arctan2(x, z)
    out = out + 0.006 * np.sin(a * 5 + 1.0) + 0.018 * bump(a + 0.62, 0.030) + 0.010 * bump(a - 1.05, 0.045)
    tired = 0.0062 * np.sin(a * 3 + 0.7) + 0.0036 * np.sin(a * 7 + 2.1) + 0.0020 * np.sin(a * 12)
    lie = 0.050 + 0.76 * x * x - 0.24 * np.clip(z - 0.12, 0, 1) ** 2 + 0.12 * np.clip(-z - 0.12, 0, 1) ** 2 + tired * ramp(out, 0.55, 1.0)
    brim = np.maximum(np.abs(y - lie) * 0.92 - 0.0058, (out - 1) * 0.345)
    bound = np.sqrt(((out - 0.982) * 0.345) ** 2 + ((y - lie) * 0.95) ** 2) - 0.0084
    return f, smin(d, smin(brim, bound, 0.0025), 0.014)


def band_field():
    f = Field((-0.215, 0.040, -0.240), (0.200, 0.170, 0.240), 0.0036)
    x, y, z = f.x, f.y, f.z
    d = smax(crown_side(f) - 0.0062, np.abs(y - 0.099 - 0.42 * x * x) - 0.0340, 0.0030)
    flat = np.maximum(np.maximum(np.abs(x + 0.183) - 0.0115, np.abs(y - 0.112) - 0.0290 + 0.10 * np.abs(z - 0.030)), np.abs(z - 0.030) - 0.058)
    knot = np.maximum(np.maximum(np.abs(x + 0.186) - 0.0145, np.abs(y - 0.112) - 0.0300), np.abs(z - 0.030) - 0.0120)
    return f, smin(d, smin(flat, knot, 0.004), 0.004)


# -------------------------------------------------------------------------------------------------------- coat
LAPEL = [(0.128, 0.930), (0.196, 0.900), (0.214, 0.852), (0.186, 0.838), (0.262, 0.812), (0.236, 0.735), (0.118, 0.600), (0.010, 0.520), (0.010, 0.545)]


def upper_arm(side):
    """Shoulder joint and direction of his upper arm at rest."""
    top, elbow = (np.array(REST[side][k]) for k in ('shoulder', 'elbow'))
    return top, (elbow - top) / np.linalg.norm(elbow - top)


def coat_field():
    """The body of the coat with a short cape over the shoulders. The sleeves that hang out from under it are build_arms.py's."""
    f = Field((-0.80, 0.350, -0.330), (0.80, 1.262, 0.300), 0.0060)
    x, y, z, s = f.x, f.y, f.z, f.both()
    m = s.x
    front = ramp(z, -0.03, 0.05)
    d = f.ball((0, 0.545, -0.035), (0.385, 0.430, 0.195))
    d = smin(d, s.rod((0.050, 0.888, -0.050), (0.405, 0.806, -0.035), 0.090, 0.104), 0.090)
    # Pulled out of the armpits and off the shoulders
    ax, ay = m - 0.330, y - 0.640
    r, turn = np.sqrt(ax * ax + ay * ay), np.arctan2(ay, ax)
    d = d - 0.0120 * np.sin(turn * 6.5 + 1.4 * np.sin(r * 13) + 0.4) * bump(r - 0.150, 0.095) * front
    drape = np.sin((y - 0.52 * m) * 34 + 1.8 * np.sin(m * 11 + 0.7) + 0.6 * np.sin(y * 40))
    d = d - 0.0062 * drape * bump(m - 0.17, 0.16) * bump(y - 0.60, 0.16) * front
    d = d - 0.0030 * np.sin(x * 21 + 2 * np.sin(y * 17)) * np.sin(y * 23 + z * 19)

    # Open at the front, and hollow
    vee = m - 0.140 * np.clip((y - 0.530) / 0.390, 0, 1.2)
    hollow = np.maximum(vee, 0.010 - z)
    d = smax(d, -hollow, 0.006)
    lapel = np.maximum(d - 0.0190 - 0.010 * bump(m - 0.10, 0.06), np.maximum(inside(m, y, LAPEL), -z))
    d = smin(d, lapel, 0.0035)

    # The cape: hung from the collar, falling in folds that deepen towards the hem. On each side it lies round the top of the sleeve,
    # and the game swings it along with that arm (coat_follow)
    body = smin(f.ball((0, 0.560, -0.045), (0.392, 0.420, 0.200)), s.rod((0.040, 0.892, -0.050), (0.415, 0.812, -0.038), 0.092, 0.106), 0.110)
    dx, dy = m - 0.170, 1.060 - y
    far, fan = np.sqrt(dx * dx + dy * dy), np.arctan2(dx, dy)
    fall = np.sin(fan * 22 + 1.6 * np.sin(fan * 7.0 + 0.6) + 0.8 * np.sin(far * 8 + x))
    folds = 0.024 * ramp(far, 0.20, 0.52) * (np.sign(fall) * np.abs(fall) ** 0.75) * (0.75 + 0.25 * np.sin(fan * 11 + 2))
    capes, recess, hull = [], [], []
    for side in (-1, 1):
        top, way = upper_arm(side)
        t = (x - top[0]) * way[0] + (y - top[1]) * way[1] + (z - top[2]) * way[2]
        tube = f.rod(top - way * 0.03, top + way * 0.34, 0.131, 0.182)
        over = smin(body, tube, 0.075) - 0.022
        over = over - folds - 0.0035 * np.sin(x * 24 + 2 * np.sin(y * 19)) * np.sin(y * 27 + z * 21)
        hem = np.maximum(t - 0.170 - 0.016 * np.sin(fan * 22 + 1.0), far - 0.560 - 0.016 * np.sin(fan * 22 + 1.0))
        open_ = 0.235 + 0.56 * np.clip(0.905 - y, -0.2, 1) + 0.010 * np.sin(y * 24 + 1.0) - m
        capes.append(smax(over, np.maximum(hem, np.where(z > -0.05, open_, -1.0)), 0.007))
        recess.append(np.maximum(f.rod(top, top + way * 0.5, 0.1320), 0.075 - t))
        hull.append(over)
    pick = lambda pair: np.where(x < 0, pair[0], pair[1])
    d = smin(d, smax(pick(capes), -pick(recess), 0.004), 0.0030)
    skin = pick(hull)
    strap = np.maximum(np.maximum(skin - 0.0230, -skin), np.maximum(np.maximum(np.abs(z + 0.040) - 0.036, 0.205 - m), np.maximum(m - 0.445, 0.80 - y)))
    d = smin(d, strap, 0.003)

    # The collar, turned up
    zc = -0.050
    rho, a = np.sqrt(x * x + (z - zc) ** 2), np.arctan2(m, z - zc)
    up = np.clip((y - 0.860) / 0.340, -0.2, 1.2)
    radius = 0.166 + 0.124 * up + 0.010 * np.sin(a * 4.2 + 0.8 + x * 6) * up + 0.010 * up ** 4
    wall = np.abs(rho - radius) - (0.0100 - 0.0016 * up)
    edge = ((0.62 + 0.66 * up) - a) * rho * 0.9
    rim = y - (1.208 + 0.012 * np.sin(x * 17 + 0.5) - 0.050 * ramp(a, 1.5, 3.0))
    d = smin(d, smax(smax(wall, edge, 0.005), np.maximum(rim, 0.800 - y), 0.006), 0.012)
    return f, d


def along_arm(co):
    """For points of the coat: which side they are on, how far down the upper arm, and how far off its middle."""
    p = np.column_stack([co[:, 0], co[:, 2], -co[:, 1]])
    t, r = np.zeros(len(p)), np.zeros(len(p))
    for side in (-1, 1):
        top, way = upper_arm(side)
        here = (p[:, 0] < 0) == (side < 0)
        v = p[here] - top
        t[here] = v @ way
        r[here] = np.linalg.norm(v - np.outer(t[here], way), axis=1)
    return p, t, r


def coat_masks(co):
    p, t, r = along_arm(co)
    x, y, z = np.abs(p[:, 0]), p[:, 1], p[:, 2]
    vee = x - 0.140 * np.clip((y - 0.530) / 0.390, 0, 1.2)
    rho = np.sqrt(x * x + (z + 0.050) ** 2)
    neck = (1 - ramp(rho, 0.138, 0.160)) * ramp(y, 0.84, 0.88)
    sleeve = ramp(t, 0.060, 0.080) * (1 - ramp(r, 0.133, 0.139))
    # The shoulder stays, the hem goes all the way with the arm; the body under it does not move at all
    follow = ramp(t, -0.120, 0.120) * (1 - ramp(r, 0.185, 0.235)) * ramp(x, 0.30, 0.40)
    return {'void': np.maximum(np.maximum((1 - ramp(vee, -0.012, -0.002)) * (1 - ramp(z, 0.012, 0.030)) * ramp(y, 0.5, 0.54), neck), sleeve),
            'fade': 1 - ramp(y, 0.44, 0.60), '_follow': np.where(p[:, 0] < 0, -follow, follow)}


# --------------------------------------------------------------------------------------------------- materials
SOOT, DUST = (0.0060, 0.0050, 0.0042), (0.060, 0.052, 0.042)


class Stuff(Nodes):
    def mask(self, name):
        n = self.t.nodes.new('ShaderNodeAttribute')
        n.attribute_name = name
        return n.outputs['Fac']

    def rings(self, axis, spacing, wobble):
        """Growth rings: the carving cuts through them, so they run round every bump like lines on a map."""
        n = self.t.nodes.new('ShaderNodeVectorMath')
        n.operation = 'SUBTRACT'
        self.link(self.scaled(1, 1, 0.10), n.inputs[0])
        n.inputs[1].default_value = axis
        length = self.t.nodes.new('ShaderNodeVectorMath')
        length.operation = 'LENGTH'
        self.link(n.outputs[0], length.inputs[0])
        far = self.add(length.outputs['Value'], self.mul(self.math('SUBTRACT', self.noise(2.6, 4), 0.5), wobble))
        return self.math('FRACT', self.mul(far, 1 / spacing))

    def upward(self, lo, hi):
        n = self.t.nodes.new('ShaderNodeSeparateXYZ')
        self.link(self.geo.outputs['Normal'], n.inputs[0])
        return self.step(n.outputs[2], lo, hi)

    def cloth(self, color, rough, normal, sheen):
        mat = self.surface(color, rough, 0.0, normal, 0.25)
        for node in self.t.nodes:
            if node.type == 'BSDF_PRINCIPLED':
                node.inputs['Sheen Weight'].default_value = sheen
                node.inputs['Sheen Roughness'].default_value = 0.45
        return mat


def walnut():
    n = Stuff('walnut')
    ring = n.rings((0.23, 0.42, 0.0), 0.0235, 0.075)
    fibre = n.noise(1.0, 7, 0.65, n.scaled(190, 190, 9))
    late = n.math('POWER', ring, 2.2)
    col = n.mix(late, (0.215, 0.100, 0.042), (0.070, 0.028, 0.011))
    col = n.mix(n.step(fibre, 0.44, 0.70, 0.0, 0.55), col, (0.046, 0.019, 0.009))
    col = n.mix(n.mul(n.step(n.noise(5.5, 6), 0.46, 0.70), 0.62), col, (0.052, 0.024, 0.013))
    # Handled for a century: bright where hands reach, black where they do not
    worn = n.step(n.geo.outputs['Pointiness'], 0.508, 0.560)
    col = n.mix(n.mul(worn, 0.55), col, (0.330, 0.176, 0.080))
    deep = n.step(n.crevice(0.020), 0.20, 0.72)
    col = n.mix(n.mul(deep, 0.68), col, SOOT)
    col = n.mix(n.mul(n.mask('dirt'), 0.80), col, SOOT)
    streak = n.math('ABSOLUTE', n.math('SUBTRACT', n.noise(1.0, 3, 0.55, n.scaled(52, 52, 2.8)), 0.5))
    open_ = n.mul(n.step(streak, 0.0105, 0.0035), n.step(n.noise(8, 3), 0.50, 0.62))
    col = n.mix(n.mul(open_, 0.85), col, SOOT)
    col = n.mix(n.mask('void'), col, (0.0, 0.0, 0.0))
    varnish = n.mul(n.step(n.noise(9, 5), 0.40, 0.62), 0.9)
    rough = n.top(n.lerp(varnish, 0.62, 0.36), n.mul(deep, 0.95))
    height = n.add(n.mul(fibre, 0.35), n.add(n.mul(late, 0.25), n.mul(n.math('SUBTRACT', 1.0, open_), 1.0)))
    return n.surface(col, rough, 0.0, n.bump(height, 0.55, 0.0045), 0.5)


def felt():
    n = Stuff('felt')
    fuzz, patch = n.noise(150, 6, 0.7), n.noise(7, 7, 0.62)
    col = n.mix(n.step(patch, 0.36, 0.70), (0.0078, 0.0070, 0.0072), (0.0170, 0.0148, 0.0135))
    col = n.mix(n.mul(n.step(n.geo.outputs['Pointiness'], 0.512, 0.575), 0.40), col, (0.046, 0.039, 0.032))
    lint = n.mul(n.step(n.add(patch, n.mul(fuzz, 0.25)), 0.56, 0.72), n.upward(0.05, 0.75))
    col = n.mix(n.mul(lint, 0.28), col, DUST)
    ring = n.step(n.noise(3.2, 6), 0.48, 0.53)
    col = n.mix(n.mul(ring, 0.19), col, (0.0060, 0.0052, 0.0050))
    return n.cloth(col, 0.95, n.bump(n.add(fuzz, n.mul(patch, 1.6)), 0.50, 0.0040), 0.05)


def ribbon():
    n = Stuff('ribbon')
    ribs = n.t.nodes.new('ShaderNodeTexWave')
    ribs.bands_direction = 'Z'
    n.link(n.pos, ribs.inputs['Vector'])
    ribs.inputs['Scale'].default_value = 62
    ribs.inputs['Distortion'].default_value = 0.6
    stain = n.noise(9, 7, 0.65)
    col = n.mix(n.step(stain, 0.44, 0.66), (0.0085, 0.0072, 0.0080), (0.0230, 0.0175, 0.0135))
    col = n.mix(n.mul(n.crevice(0.03), 0.60), col, SOOT)
    return n.cloth(col, n.lerp(n.step(stain, 0.4, 0.7), 0.44, 0.80), n.bump(ribs.outputs['Fac'], 0.30, 0.0016), 0.03)


def gabardine():
    n = Stuff('gabardine')
    twill = n.noise(1.0, 3, 0.5, n.scaled(420, 420, 120))
    patch = n.noise(3.4, 8, 0.62)
    col = n.mix(n.step(patch, 0.36, 0.68), (0.0095, 0.0088, 0.0090), (0.0205, 0.0182, 0.0168))
    col = n.mix(n.mul(n.step(n.geo.outputs['Pointiness'], 0.512, 0.580), 0.40), col, (0.046, 0.040, 0.034))
    fall = n.mul(n.step(n.add(patch, n.mul(twill, 0.2)), 0.50, 0.74), n.upward(0.30, 0.90))
    col = n.mix(n.mul(fall, 0.21), col, DUST)
    runs = n.step(n.noise(1.0, 6, 0.6, n.scaled(9, 9, 1.1)), 0.55, 0.68)
    col = n.mix(n.mul(runs, 0.26), col, (0.0060, 0.0052, 0.0050))
    col = n.mix(n.mul(n.crevice(0.05), 0.58), col, SOOT)
    col = n.mix(n.math('MAXIMUM', n.mask('void'), n.mask('fade')), col, (0.0, 0.0, 0.0))
    return n.cloth(col, 0.84, n.bump(n.add(twill, n.mul(patch, 1.2)), 0.45, 0.0040), 0.04)


def metal(name, dark, light, dirt):
    n = Stuff(name)
    worn = n.step(n.noise(34, 6, 0.6), 0.34, 0.64)
    col = n.mix(worn, dark, light)
    grime = n.step(n.crevice(0.014), 0.16, 0.66)
    col = n.mix(n.mul(grime, 0.76 * dirt), col, SOOT)
    return n.surface(col, n.lerp(worn, 0.52, 0.26), n.lerp(grime, 0.92, 0.1), n.bump(n.noise(110, 4), 0.35, 0.0014), 0.5)


# ------------------------------------------------------------------------------------------------------- parts
MASKS = ('void', 'dirt', 'fade', '_follow')
FACE, HAT, COAT = 0, 1, 2
DETAIL = {'walnut': 1.45, 'gold': 1.2, 'brass': 1.0, 'felt': 0.78, 'ribbon': 0.85, 'gabardine': 0.62, 'black': 0.05}


class Parts:
    """Collects everything in one mesh; `place` puts a part's own units into the figure."""

    def __init__(self, materials):
        self.bm = bmesh.new()
        self.part = self.bm.faces.layers.int.new('part')
        self.names = list(materials)
        self.masks = {m: self.bm.verts.layers.float.new(m) for m in MASKS}
        self.head = Matrix.Translation(P(*HEAD_POS)) @ Matrix.Scale(HEAD_SCALE, 4)

    def add(self, verts, faces, mat, tag, place, masks=None, smooth=True):
        made = [self.bm.verts.new(place @ Vector(v)) for v in verts]
        for name, values in (masks or {}).items():
            for v, value in zip(made, values):
                v[self.masks[name]] = float(value)
        for face in faces:
            try:
                f = self.bm.faces.new([made[i] for i in face])
            except ValueError:
                continue
            f.material_index = self.names.index(mat)
            f.smooth = smooth
            f[self.part] = tag

    def mesh(self, me, mat, tag, place, masks=None):
        co = np.empty(len(me.vertices) * 3, np.float32)
        me.vertices.foreach_get('co', co)
        co = co.reshape(-1, 3)
        self.add(co.tolist(), [tuple(p.vertices) for p in me.polygons], mat, tag, place, masks(co) if masks else None)

    def ball(self, c, r, mat, tag, place, rings=12, sides=18):
        verts, faces = [], []
        for i in range(rings + 1):
            a = math.pi * i / rings
            for j in range(sides):
                b = 2 * math.pi * j / sides
                verts.append(P(c[0] + r[0] * math.sin(a) * math.cos(b), c[1] + r[1] * math.cos(a), c[2] + r[2] * math.sin(a) * math.sin(b)))
        for i in range(rings):
            for j in range(sides):
                k = (j + 1) % sides
                faces.append((i * sides + j, i * sides + k, (i + 1) * sides + k, (i + 1) * sides + j))
        self.add(verts, faces, mat, tag, place)

    def button(self, at, normal, r, mat, tag, place):
        """Four holes, a rim, thread long gone."""
        axis = normal.normalized()
        side = axis.orthogonal().normalized()
        up = axis.cross(side)
        k, rows = 20, ((0.0, 0.10), (0.42, 0.10), (0.62, 0.12), (0.80, 0.34), (0.94, 0.34), (1.0, 0.16), (1.0, -0.30))
        verts = [at + (side * math.cos(2 * math.pi * q / k) + up * math.sin(2 * math.pi * q / k)) * r * w + axis * r * h for w, h in rows for q in range(k)]
        self.add(verts, [(j * k + q, j * k + (q + 1) % k, (j + 1) * k + (q + 1) % k, (j + 1) * k + q) for j in range(len(rows) - 1) for q in range(k)], mat, tag, place)


def first_model():
    """The original figure, for its glasses, in the head's own units."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.normpath(SOURCE))
    new = [o for o in bpy.data.objects if o not in before]
    out = {o.name.split('.')[0]: o.data.copy() for o in new if o.type == 'MESH'}
    for o in new:
        bpy.data.objects.remove(o)
    return out


def add_staples(b, tree):
    """Bent brass, driven across the split."""
    n = len(SPLIT) - 1
    for t in (0.10, 0.53, 0.67, 0.82):
        i = int(t * n)
        at, along = np.array(SPLIT[i]), np.array(SPLIT[min(i + 1, n)]) - np.array(SPLIT[i])
        across = np.array([-along[1], along[0]]) / np.hypot(*along)
        spin = rng.uniform(-0.30, 0.30)
        across = np.array([across[0] * math.cos(spin) - across[1] * math.sin(spin), across[0] * math.sin(spin) + across[1] * math.cos(spin)])
        line = []
        for u in (-1.0, -0.98, -0.55, 0.0, 0.55, 0.98, 1.0):
            x, y = at + across * u * 0.0125
            hit = tree.ray_cast(Vector((x, -0.5, y)), Vector((0, 1, 0)))[0]
            if hit is None:
                break
            line.append([x, hit.y, y])
        if len(line) < 7:
            continue
        lift = min(p[1] for p in line) - 0.0022
        line = [(x, z + 0.004 if q in (0, 6) else 0.35 * (z - 0.0022) + 0.65 * lift, y) for q, (x, z, y) in enumerate(line)]
        ring, verts = 6, []
        for q, c in enumerate(line):
            axis = (Vector(line[min(6, q + 1)]) - Vector(line[max(0, q - 1)])).normalized()
            side = Vector((across[1] * -1, 0, across[0])).normalized()
            up = side.cross(axis)
            verts += [tuple(Vector(c) + (side * math.cos(w) * 1.35 + up * math.sin(w) * 0.8) * 0.0021) for w in (2 * math.pi * e / ring for e in range(ring))]
        faces = [(q * ring + e, q * ring + (e + 1) % ring, (q + 1) * ring + (e + 1) % ring, (q + 1) * ring + e) for q in range(6) for e in range(ring)]
        b.add(verts, faces, 'brass', FACE, b.head)


def build():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    old = first_model()
    black = Stuff('black')
    materials = {
        'walnut': walnut(), 'felt': felt(), 'ribbon': ribbon(), 'gabardine': gabardine(),
        'gold': metal('gold', (0.300, 0.180, 0.050), (0.900, 0.580, 0.180), 0.55),
        'brass': metal('brass', (0.090, 0.054, 0.018), (0.420, 0.260, 0.085), 0.90),
        'black': black.surface((0.0, 0.0, 0.0), 1.0, 0.0, None, 0.0),
    }
    b = Parts(materials)
    f, d = face_field()
    face = reduce(f.mesh(d, 'face'), FACE_TRIS)
    b.mesh(face, 'walnut', FACE, b.head, face_masks)
    add_staples(b, BVHTree.FromPolygons([v.co for v in face.vertices], [tuple(p.vertices) for p in face.polygons]))
    f, d = hat_field()
    b.mesh(reduce(f.mesh(d, 'hat'), HAT_TRIS), 'felt', HAT, b.head)
    f, d = band_field()
    band = reduce(f.mesh(d, 'band'), BAND_TRIS)
    bm = bmesh.new()
    bm.from_mesh(band)
    mid = np.array([f.calc_center_median() for f in bm.faces])
    hidden = crown_side(Field.at(mid)) < 0.0035
    bmesh.ops.delete(bm, geom=[f for f, h in zip(bm.faces, hidden) if h], context='FACES')
    bm.to_mesh(band)
    bm.free()
    b.mesh(band, 'ribbon', HAT, b.head)
    # Thicker wire than the old pair, or it is lost across the table
    bm = bmesh.new()
    bm.from_mesh(old['spectacles_mesh'])
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bm.normal_update()
    for v in bm.verts:
        v.co += v.normal * 0.0015
    bm.to_mesh(old['spectacles_mesh'])
    bm.free()
    b.mesh(old['spectacles_mesh'], 'gold', FACE, b.head)
    # Nobody behind the mask
    b.ball((0, 0.030, -0.030), (0.134, 0.120, 0.052), 'black', HAT, b.head)

    f, d = coat_field()
    coat = reduce(f.mesh(d, 'coat'), COAT_TRIS)
    here = Matrix.Identity(4)
    b.mesh(coat, 'gabardine', COAT, here, coat_masks)
    b.ball((0, 0.90, -0.060), (0.136, 0.30, 0.110), 'black', COAT, here)
    tree = BVHTree.FromPolygons([v.co for v in coat.vertices], [tuple(p.vertices) for p in coat.polygons])
    for x, y in ((-0.196, 0.690), (0.196, 0.690), (-0.176, 0.585), (0.176, 0.585)):
        hit, normal, *_ = tree.ray_cast(Vector((x, -2, y)), Vector((0, 1, 0)))
        if hit is not None:
            b.button(hit, normal, 0.0175, 'brass', COAT, here)
    for x in (-0.236, 0.236):
        hit, normal, *_ = tree.ray_cast(Vector((x, 0.040, 2)), Vector((0, 0, -1)))
        if hit is not None:
            b.button(hit, normal, 0.0150, 'brass', COAT, here)
    # The sleeves, in the cloth of the coat
    cloth = arms.simulate(arg('--cloth'))
    extra = {**{k: m for k, m in zip(arms.BOXES, (materials['gabardine'], materials['gabardine'], arms.linen().mat, arms.horn().mat, arms.brass().mat))}}
    sleeves = [arms.build(arms.assemble(cloth, True), f'sleeve{side}', list(extra.values()), REST[side])[0] for side in (-1, 1)]

    me = bpy.data.meshes.new('banker')
    b.bm.to_mesh(me)
    b.bm.free()
    for m in materials.values():
        me.materials.append(m)
    obj = bpy.data.objects.new('banker', me)
    scene.collection.objects.link(obj)

    def light(name, kind, at, to, color, **kw):
        data = bpy.data.lights.new(name, kind)
        data.color = color
        for k, v in kw.items():
            setattr(data, k, v)
        o = bpy.data.objects.new(name, data)
        o.location = P(*at)
        o.rotation_euler = (P(*to) - P(*at)).to_track_quat('-Z', 'Y').to_euler()
        scene.collection.objects.link(o)

    # The room's pendant, the lit paper below, a trace of the dying tube behind; and the club's red
    light('pendant', 'SPOT', LAMP, (0, 1.02, 0.0), (1.0, 0.72, 0.42), spot_size=math.radians(74), spot_blend=0.6, shadow_soft_size=0.10)
    light('paper', 'AREA', (0.0, 0.47, 1.25), (0.0, 1.20, 0.05), (1.0, 0.80, 0.50), shape='RECTANGLE', size=1.7, size_y=0.9)
    light('lamp', 'AREA', (1.05, 1.02, 1.05), (0.0, 1.16, 0.05), (1.0, 0.76, 0.44), shape='RECTANGLE', size=0.35, size_y=0.25)
    light('tube', 'AREA', (1.25, 1.75, -0.70), (0, 1.15, 0), (0.62, 0.95, 0.70), shape='RECTANGLE', size=0.7, size_y=0.12)
    light('door', 'AREA', (-1.30, 1.55, -0.45), (0, 1.15, 0.05), (1.0, 0.07, 0.03), shape='RECTANGLE', size=0.4, size_y=0.5)
    light('ember', 'AREA', (0.0, 0.50, 0.75), (0, 1.2, 0.0), (1.0, 0.09, 0.03), shape='RECTANGLE', size=0.8, size_y=0.3)

    for side in (-1, 1):
        data = bpy.data.lights.new('eye', 'POINT')
        data.shadow_soft_size = 0.006
        o = bpy.data.objects.new('eye', data)
        o.location = b.head @ P(side * EYE[0], EYE[1], 0.1215)
        scene.collection.objects.link(o)

    close, above, side = ('--' + k in room.ARGV for k in ('closeup', 'above', 'side'))
    cam = bpy.data.cameras.new('player')
    cam.sensor_fit = 'VERTICAL'
    cam.angle = math.radians(9.5 if close else 30 if above else 19)
    o = bpy.data.objects.new('player', cam)
    o.location = P(*(ABOVE if above else (-2.6, 1.30, 1.7) if side else CAMERA))
    o.rotation_euler = (P(0, 1.16 if close else 0.72 if above else 0.94, 0.20 if above else 0) - o.location).to_track_quat('-Z', 'Y').to_euler()
    scene.collection.objects.link(o)
    scene.camera = o

    scene.world = bpy.data.worlds.new('dark')
    scene.world.use_nodes = True
    scene.world.node_tree.nodes['Background'].inputs[1].default_value = 0.0
    scene.render.engine = 'CYCLES'
    room.use_gpu(scene)
    scene.cycles.max_bounces = 6
    scene.cycles.transparent_max_bounces = 8
    scene.cycles.sample_clamp_indirect = 4.0
    scene.view_settings.view_transform = 'Raw'
    return scene, obj, old, (sleeves, cloth)


PASSES = {'main': {'pendant': 112.0, 'paper': 5.0, 'lamp': 2.2, 'tube': 5.0}, 'red': {'door': 14.0, 'ember': 3.4}, 'eyes': {'eye': 0.075}}
SIZES = {'main': ATLAS, 'red': ATLAS // 2, 'eyes': ATLAS // 2}
# The two sleeves lie next to each other: his right one on the left half. His eyes do not reach them.
ARM_SIZES = {'main': (ATLAS, ATLAS // 2), 'red': (ATLAS // 2, ATLAS // 4)}


def set_pass(name):
    for light in bpy.data.lights:
        light.energy = PASSES[name].get(light.name.split('.')[0], 0.0)


def preview(scene, out):
    scene.render.resolution_x, scene.render.resolution_y = int(arg('--width', 900)), int(arg('--height', 900))
    scene.cycles.samples = int(arg('--samples', 64))
    scene.cycles.use_denoising = True
    scene.render.image_settings.file_format = 'OPEN_EXR'
    scene.render.image_settings.color_depth = '16'
    wanted = arg('--passes', ','.join(PASSES)).split(',')
    for name in wanted:
        set_pass(name)
        scene.render.filepath = f'{out}_{name}.exr'
        bpy.ops.render.render(write_still=True)
    room.TINTS = {k: TINTS[k] for k in wanted}
    room.compose(out)


def unwrap(obj):
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    me = obj.data
    me.uv_layers.new(name='bake')
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(62), island_margin=0.0, scale_to_bounds=False)
    bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.average_islands_scale()
    bpy.ops.object.mode_set(mode='OBJECT')
    from bpy_extras import mesh_utils

    uv, eye = me.uv_layers['bake'].data, P(*CAMERA)
    for island in mesh_utils.mesh_linked_uv_islands(me):
        look = max((eye - me.polygons[i].center).normalized().dot(me.polygons[i].normal) for i in island)
        scale = (0.22 if look < -0.15 else 1.0) * DETAIL[me.materials[me.polygons[island[0]].material_index].name]
        loops = [l for i in island for l in me.polygons[i].loop_indices]
        c = sum((uv[l].uv for l in loops), Vector((0, 0))) / len(loops)
        for l in loops:
            uv[l].uv = c + (uv[l].uv - c) * scale
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.pack_islands(rotate=True, scale=True, margin_method='FRACTION', margin=0.0018, shape_method='CONCAVE')
    bpy.ops.object.mode_set(mode='OBJECT')


def lamp_light(at, normal):
    """What a point of a sleeve gets from the pendant, plus some from all around. The game's sleeves work it out the same way."""
    to = np.array(LAMP) - at
    far = np.linalg.norm(to, axis=1)
    return (0.3 + 0.7 * np.maximum(0, (normal * to).sum(1) / far)) / far ** 2


def pixels(img):
    px = np.empty(img.size[0] * img.size[1] * 4, np.float32)
    img.pixels.foreach_get(px)
    return px.reshape(img.size[1], img.size[0], 4)[..., :3].copy()


def repaint(img, light):
    img.pixels.foreach_set(np.dstack([light, np.ones(light.shape[:2], np.float32)]).astype(np.float32).ravel())


def soften(light, box, keep=0.62):
    """Wool lets some light into its folds: evens out the small shadows of the sleeve and leaves the large ones alone."""
    height, width = light.shape[:2]
    v0, v1 = (round(box[k] * height) for k in (1, 3))
    for half in range(2):
        u0, u1 = (round((box[k] + half) / 2 * width) for k in (0, 2))
        part = light[v0:v1, u0:u1]
        reach = height // 28
        kernel = np.exp(-0.5 * (np.arange(-2 * reach, 2 * reach + 1) / reach) ** 2)
        kernel /= kernel.sum()
        blur = np.pad(part, ((2 * reach,) * 2, (0, 0), (0, 0)), 'edge')
        blur = np.pad(blur, ((0, 0), (2 * reach,) * 2, (0, 0)), 'wrap')
        for axis in (0, 1):
            blur = np.apply_along_axis(np.convolve, axis, blur, kernel, 'valid')
        light[v0:v1, u0:u1] = np.maximum(blur, 1e-6) ** (1 - keep) * np.maximum(part, 1e-6) ** keep
    return light


def bake_arms(scene, obj, sleeves, work, out_dir):
    high, cloth = sleeves
    parts = arms.assemble(cloth, False)
    plain = bpy.data.materials.new('sleeve_low')
    plain.use_nodes = True
    node = plain.node_tree.nodes.new('ShaderNodeTexImage')
    plain.node_tree.nodes.active = node
    # Both arms twice: as he rests, and with the elbow opened (without the coat, which would be in the way)
    pairs = []
    for turn, pose in enumerate((lambda a: a, lambda a: arms.opened(a, math.radians(50)))):
        for k, side in enumerate((-1, 1)):
            fine = high[k] if turn == 0 else arms.build(arms.assemble(cloth, True), f'open{side}', [s.material for s in high[k].material_slots], pose(REST[side]))[0]
            o = arms.build(parts, f'low{turn}{side}', [plain], pose(REST[side]))[0]
            for loop in o.data.uv_layers[0].data:
                loop.uv.x = (loop.uv.x + k) / 2
            o.hide_render = fine.hide_render = True
            pairs.append((o, fine))
    scene.cycles.use_denoising = False
    b = scene.render.bake
    b.view_from = 'ACTIVE_CAMERA'
    b.use_selected_to_active, b.cage_extrusion, b.max_ray_distance = True, 0.0120, 0.0320
    b.margin, b.margin_type = 6, 'EXTEND'
    samples = int(arg('--samples', 192))
    for name, size in ARM_SIZES.items():
        img = bpy.data.images.new(f'arm_{name}', *size, float_buffer=True, alpha=False)
        img.colorspace_settings.name = 'Non-Color'
        node.image = img
        set_pass(name)
        scene.cycles.samples = samples if name == 'main' else max(16, samples // 2)
        shots = []
        for turn in range(2):
            obj.hide_render = turn == 1
            for k in range(2):
                low, fine = pairs[turn * 2 + k]
                bpy.ops.object.select_all(action='DESELECT')
                low.hide_render = False
                for other in range(2):
                    pairs[turn * 2 + other][1].hide_render = False
                fine.select_set(True)
                low.select_set(True)
                bpy.context.view_layer.objects.active = low
                b.use_clear = k == 0
                bpy.ops.object.bake(type='COMBINED')
                for part in (*pairs[turn * 2], *pairs[turn * 2 + 1]):
                    part.hide_render = True
            shots.append(pixels(img))
        obj.hide_render = False
        # Whatever coat and elbow keep dark at rest comes out into the light when he reaches across the table
        both = soften(np.maximum(shots[0], 0.65 * shots[1]), arms.BOXES['sleeve'])
        repaint(img, both)
        raw = os.path.join(work, f'raw_arm_{name}.exr')
        img.filepath_raw = raw
        img.file_format = 'OPEN_EXR'
        img.save()
        room.denoise(raw, os.path.join(work, f'bake_arm_{name}.exr'), size)
        room.encode(scene, os.path.join(work, f'bake_arm_{name}.exr'), os.path.join(out_dir, f'banker_arm_{name}.webp'))
        print('BAKED sleeves', name, flush=True)
    b.use_selected_to_active, b.use_clear = False, True
    for o in high:
        o.hide_render = False
    arms.write_model(os.path.join(out_dir, 'banker_arm.glb'), parts, lamp_light)


def bake(scene, obj, old, sleeves, out_dir):
    work = arg('--work', out_dir)
    os.makedirs(work, exist_ok=True)
    os.makedirs(out_dir, exist_ok=True)
    only = arg('--only', 'body,arms').split(',')
    if 'arms' in only:
        bake_arms(scene, obj, sleeves, work, out_dir)
    if 'body' not in only:
        return
    bpy.ops.object.select_all(action='DESELECT')
    unwrap(obj)
    me = obj.data
    me.uv_layers['bake'].active_render = True
    samples = int(arg('--samples', 192))
    scene.cycles.use_denoising = False
    scene.render.bake.view_from = 'ACTIVE_CAMERA'
    scene.render.bake.margin = 6
    for name in PASSES:
        size = SIZES[name]
        img = bpy.data.images.new(f'bake_{name}', size, size, float_buffer=True, alpha=False)
        img.colorspace_settings.name = 'Non-Color'
        for m in me.materials:
            node = m.node_tree.nodes.get('BAKE') or m.node_tree.nodes.new('ShaderNodeTexImage')
            node.name = 'BAKE'
            node.image = img
            m.node_tree.nodes.active = node
        set_pass(name)
        scene.cycles.samples = samples if name == 'main' else max(16, samples // 2)
        bpy.ops.object.bake(type='COMBINED')
        if name != 'eyes':
            # Once more without the sleeves: where they lie on the coat it must not turn black when they move away
            with_arms = pixels(img)
            for o in sleeves[0]:
                o.hide_render = True
            scene.cycles.samples //= 2
            bpy.ops.object.bake(type='COMBINED')
            for o in sleeves[0]:
                o.hide_render = False
            repaint(img, np.maximum(with_arms, 0.55 * pixels(img)))
        raw = os.path.join(work, f'raw_{name}.exr')
        img.filepath_raw = raw
        img.file_format = 'OPEN_EXR'
        img.save()
        room.denoise(raw, os.path.join(work, f'bake_{name}.exr'), size)
        room.encode(scene, os.path.join(work, f'bake_{name}.exr'), os.path.join(out_dir, f'banker_{name}.webp'))
        print('BAKED', name, flush=True)

    plain = bpy.data.materials.new('banker_baked')
    made = []

    def export(name, source, parent):
        source.materials.clear()
        source.materials.append(plain)
        o = bpy.data.objects.new(name, source)
        o.parent = parent
        scene.collection.objects.link(o)
        made.append(o)
        print('TRIS', name, sum(len(p.vertices) - 2 for p in source.polygons), flush=True)

    for parent, pos, scale, parts in (('hat_root', HEAD_POS, HEAD_SCALE, (('banker_face', FACE), ('banker_hat', HAT))), ('upper_trenchcoat', COAT_POS, COAT_SCALE, (('banker_coat', COAT),))):
        root = bpy.data.objects.new(parent, None)
        root.location, root.scale = P(*pos), (scale,) * 3
        scene.collection.objects.link(root)
        made.append(root)
        for name, tag in parts:
            bm = bmesh.new()
            bm.from_mesh(me)
            layer = bm.faces.layers.int['part']
            bmesh.ops.delete(bm, geom=[f for f in bm.faces if f[layer] != tag], context='FACES')
            for f in bm.faces:
                f.material_index = 0
            bmesh.ops.transform(bm, matrix=(Matrix.Translation(P(*pos)) @ Matrix.Scale(scale, 4)).inverted(), verts=bm.verts)
            out = bpy.data.meshes.new(name)
            bm.to_mesh(out)
            bm.free()
            for a in [a.name for a in out.attributes if a.name in ('part', *MASKS) and (a.name, tag) != ('_follow', COAT)]:
                out.attributes.remove(out.attributes[a])
            export(name, out, root)
        if parent == 'hat_root':
            export('banker_lenses', old['spectacles_lenses'], root)
    bpy.ops.object.select_all(action='DESELECT')
    for x in made:
        x.select_set(True)
    bpy.ops.export_scene.gltf(filepath=os.path.join(out_dir, 'enemy_banker.glb'), export_format='GLB', use_selection=True,
                              export_normals=False, export_materials='NONE', export_attributes=True, export_yup=True)


if __name__ == '__main__':
    scene, obj, old, sleeves = build()
    print('TRIS total', sum(len(p.vertices) - 2 for p in obj.data.polygons), flush=True)
    if '--preview' in room.ARGV:
        preview(scene, arg('--preview'))
    if '--bake' in room.ARGV:
        bake(scene, obj, old, sleeves, arg('--bake'))
