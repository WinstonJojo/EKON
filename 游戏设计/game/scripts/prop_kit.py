"""
Tools behind build_props.py: worn materials at tabletop size, a modelling kit with named parts, preview and texture bake.

The room (build_back_room.py) bakes its light. These things stand under the game's live lamps, so only their surface is
baked: colour, occlusion / roughness / metal, and normals.
"""
import math
import os
import random
import sys
from contextlib import contextmanager

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_back_room as room  # noqa: E402
from build_back_room import P, RUST_DARK, RUST_HOT, RUST_MID, SOOT, arg  # noqa: E402

rng = random.Random(77)
CHANNELS = {}


# ------------------------------------------------------------------------------------------------ materials
class Nodes(room.Nodes):
    """The room's nodes, shrunk: the same rust and scratches on something the size of a shoebox."""

    K = 6.0

    def __init__(self, name):
        super().__init__(name)
        n = self.t.nodes.new('ShaderNodeVectorMath')
        n.operation = 'SCALE'
        self.t.links.new(self.pos, n.inputs[0])
        n.inputs['Scale'].default_value = self.K
        self.raw = self.pos
        self.pos = n.outputs[0]

    def crevice(self, dist):
        return super().crevice(dist / self.K)

    def rounded(self, radius):
        return super().rounded(radius / self.K)

    def bump(self, height, strength, dist, normal=None):
        return super().bump(height, strength, dist / self.K, normal)

    def surface(self, color, rough, metal=0.0, normal=None, spec=0.4):
        CHANNELS[self.mat.name] = (color, rough, metal)
        return super().surface(color, rough, metal, normal, spec)


def painted(name, paint, wear=0.55, rust=0.5, gloss=0.42, grime=0.6, radius=0.05, stripes=None):
    """Paint over steel, chipped along its edges down to primer and rust. `stripes` is a second colour in diagonal bands."""
    n = Nodes(name)
    broad, mid, fine = n.noise(0.8, 5, 0.6), n.noise(2.6, 8, 0.65), n.noise(19.0, 6, 0.68)
    grit = n.noise(60.0, 3, 0.6)
    steel = n.mix(n.step(mid, 0.3, 0.72), (0.110, 0.104, 0.094), (0.260, 0.248, 0.222))
    rusty = n.mix(n.step(fine, 0.34, 0.68), RUST_DARK, RUST_MID)
    rusty = n.mix(n.mul(n.step(mid, 0.54, 0.72), 0.7), rusty, RUST_HOT)
    rust_at = n.step(n.add(mid, n.mul(fine, 0.25)), 0.82 - 0.30 * rust, 0.90 - 0.30 * rust)
    bare = n.mix(rust_at, steel, rusty)
    edge = n.step(n.edges(radius * 2.0), 0.10, 0.42)
    chip = n.mul(edge, n.step(n.noise(5.0, 6, 0.7), 0.64 - 0.30 * wear, 0.70 - 0.30 * wear))
    chip = n.top(chip, n.step(n.add(n.mul(mid, 0.8), n.mul(fine, 0.3)), 0.86 - 0.24 * wear, 0.872 - 0.24 * wear))
    cut = n.top(n.noise(1.0, 2, 0.5, n.scaled(1.1, 1.1, 30.0)), n.noise(1.0, 2, 0.5, n.scaled(26.0, 26.0, 1.6)))
    cut = n.mul(n.step(cut, 0.715, 0.735), n.step(n.noise(0.9, 4), 0.48, 0.60))
    chip = n.top(chip, n.mul(cut, 0.85 * wear))
    # A rim of dark primer shows around every chip
    near = n.top(n.mul(edge, n.step(n.noise(5.0, 6, 0.7), 0.56 - 0.30 * wear, 0.64 - 0.30 * wear)),
                 n.step(n.add(n.mul(mid, 0.8), n.mul(fine, 0.3)), 0.838 - 0.24 * wear, 0.86 - 0.24 * wear))
    light = tuple(min(1.0, c * 1.12) for c in paint)
    dark = tuple(c * 0.56 for c in paint)
    coat = n.mix(n.step(broad, 0.28, 0.72), dark, light)
    if stripes:
        lane = n.math('FRACT', n.mul(n.add(n.axis('x'), n.axis('z')), stripes[1]))
        coat = n.mix(n.step(lane, 0.49, 0.51), coat, stripes[0])
    coat = n.mix(n.mul(n.step(grit, 0.42, 0.72), 0.13), coat, SOOT)
    color = n.mix(n.mul(near, 0.8), coat, (0.022, 0.015, 0.011))
    color = n.mix(chip, color, bare)
    drip = n.step(n.noise(1.2, 6, 0.62, n.scaled(4.6, 4.6, 0.24)), 0.56, 0.72)
    color = n.mix(n.mul(drip, 0.34 * rust), color, RUST_MID)
    metallic = n.mul(chip, n.lerp(rust_at, 0.85, 0.05))
    rough = n.lerp(chip, n.add(gloss, n.mul(n.math('SUBTRACT', mid, 0.5), 0.5)), n.lerp(rust_at, 0.40, 0.92))
    dirt = n.add(n.mul(n.crevice(0.62), 0.92 * grime), n.mul(n.step(broad, 0.45, 0.75), 0.22 * grime))
    dirt = n.math('MINIMUM', dirt, 0.94)
    color = n.mix(dirt, color, SOOT)
    rough = n.lerp(n.mul(dirt, 0.75), rough, 0.90)
    metallic = n.mul(metallic, n.math('SUBTRACT', 1.0, dirt))
    height = n.add(n.add(n.mul(chip, -0.9), n.mul(fine, 0.10)), n.mul(n.noise(1.0, 2, 0.4), 3.2 * wear))
    return n.surface(color, rough, metallic, n.bump(height, 0.7, 0.026, n.rounded(radius)), 0.45)


def bare(name, dark, light, rust=0.4, rough=0.42, metal=0.9, grime=0.7, radius=0.03, pits=0.4, grain=None):
    """Metal that never had paint, or lost all of it."""
    n = Nodes(name)
    vec = n.scaled(*grain) if grain else None
    mid, fine = n.noise(2.6, 8, 0.65), n.noise(17.0, 6, 0.68, vec)
    base = n.mix(n.step(n.add(n.mul(mid, 0.6), n.mul(fine, 0.4)), 0.30, 0.70), dark, light)
    base = n.mix(n.mul(n.edges(radius * 2.0), 0.55), base, tuple(min(1.0, c * 1.7) for c in light))
    rusty = n.mix(n.step(fine, 0.34, 0.68), RUST_DARK, RUST_MID)
    rusty = n.mix(n.mul(n.step(mid, 0.54, 0.72), 0.75), rusty, RUST_HOT)
    drip = n.mul(n.step(n.noise(1.2, 6, 0.62, n.scaled(4.6, 4.6, 0.24)), 0.54, 0.72), 0.48 * rust)
    at = n.top(n.step(n.add(mid, n.mul(fine, 0.25)), 0.84 - 0.32 * rust, 0.94 - 0.32 * rust), drip)
    color = n.mix(at, base, rusty)
    dirt = n.math('MINIMUM', n.add(n.mul(n.crevice(0.55), 0.96 * grime), n.mul(n.step(n.noise(0.8, 5), 0.45, 0.75), 0.21 * grime)), 0.94)
    color = n.mix(dirt, color, SOOT)
    r = n.lerp(at, n.add(rough, n.mul(n.math('SUBTRACT', fine, 0.5), 0.35)), 0.92)
    r = n.lerp(n.mul(dirt, 0.8), r, 0.9)
    m = n.mul(n.lerp(at, metal, 0.05), n.math('SUBTRACT', 1.0, n.mul(dirt, 0.8)))
    height = n.add(n.mul(at, 0.5), n.mul(fine, pits))
    return n.surface(color, r, m, n.bump(height, 0.7, 0.022, n.rounded(radius)), 0.45)


def plain(name, dark, light, rough=0.8, scale=3.0, spec=0.35, grime=0.7, grain=None, relief=0.5, radius=0.04, spots=None):
    """Wood, rubber, cloth, wax: anything that is not metal."""
    n = Nodes(name)
    vec = n.scaled(*grain) if grain else None
    tex, fine = n.noise(scale, 8, 0.62, vec), n.noise(scale * 8, 5, 0.65, vec)
    color = n.mix(n.step(n.add(n.mul(tex, 0.72), n.mul(fine, 0.28)), 0.30, 0.70), dark, light)
    if spots:
        color = n.mix(n.mul(n.step(n.noise(1.7, 6, 0.6), 0.56, 0.64), 0.52), color, spots)
    dirt = n.top(n.math('MINIMUM', n.mul(n.crevice(0.6), 0.92 * grime), 0.93), n.mul(n.step(n.noise(0.9, 5), 0.48, 0.75), 0.29 * grime))
    color = n.mix(dirt, color, SOOT)
    r = n.add(rough, n.mul(n.math('SUBTRACT', fine, 0.5), 0.3))
    return n.surface(color, r, 0.0, n.bump(n.add(tex, n.mul(fine, 0.5)), relief, 0.03, n.rounded(radius)), spec)


def brick(name='brick'):
    """Model bricks, a few times too big for the building, as model makers do."""
    n = Nodes(name)
    v = n.t.nodes.new('ShaderNodeCombineXYZ')
    n.link(n.add(n.axis('x'), n.axis('y')), v.inputs[0])
    n.link(n.axis('z'), v.inputs[1])
    t = n.t.nodes.new('ShaderNodeTexBrick')
    n.link(v.outputs[0], t.inputs['Vector'])
    for key, value in {'Scale': 1.0, 'Mortar Size': 0.012, 'Mortar Smooth': 0.3, 'Bias': -0.1, 'Brick Width': 0.29, 'Row Height': 0.115}.items():
        t.inputs[key].default_value = value
    t.inputs['Color1'].default_value = (0, 0, 0, 1)
    t.inputs['Color2'].default_value = (1, 1, 1, 1)
    gap, mid, fine = t.outputs['Fac'], n.noise(1.6, 7, 0.65), n.noise(24, 5, 0.7)
    col = n.mix(t.outputs['Color'], (0.066, 0.026, 0.017), (0.205, 0.078, 0.046))
    col = n.mix(n.step(fine, 0.45, 0.8, 0.0, 0.6), col, (0.030, 0.018, 0.014))
    col = n.mix(gap, col, (0.092, 0.078, 0.064))
    runs = n.mul(n.step(n.noise(1.0, 7, 0.62, n.scaled(3.0, 3.0, 0.24)), 0.48, 0.66), 0.48)
    col = n.mix(runs, col, (0.016, 0.011, 0.009))
    dirt = n.math('MINIMUM', n.add(n.mul(n.crevice(0.55), 0.78), n.mul(n.step(mid, 0.45, 0.72), 0.26)), 0.93)
    col = n.mix(dirt, col, SOOT)
    height = n.add(n.mul(gap, -1.0), n.add(n.mul(mid, 0.3), n.mul(fine, 0.35)))
    return n.surface(col, n.lerp(runs, 0.92, 0.55), 0.0, n.bump(height, 0.9, 0.05))


def paper(name, light, dark, rows=0.0, hanging=False):
    n = Nodes(name)
    stain = n.noise(1.5, 7, 0.65)
    color = n.mix(n.step(stain, 0.35, 0.68, 0.0, 0.65), light, dark)
    if rows:
        # Unreadable lines of typing, running along x; on paper that hangs they follow the drop as well
        along = n.add(n.axis('y'), n.axis('z')) if hanging else n.axis('y')
        line = n.step(n.math('FRACT', n.mul(along, rows)), 0.52, 0.60)
        ink = n.mul(line, n.step(n.noise(1.0, 3, 0.7, n.scaled(9.0, rows, rows if hanging else 9.0)), 0.46, 0.52))
        color = n.mix(n.mul(ink, 0.7), color, (0.022, 0.018, 0.014))
    color = n.mix(n.math('MINIMUM', n.mul(n.crevice(0.35), 0.66), 0.9), color, SOOT)
    return n.surface(color, 0.92, 0.0, n.bump(n.noise(2.4, 6, 0.6), 0.7, 0.05), 0.2)


def glow(name, color, strength=1.0):
    return room.Nodes(name).glow(color, strength)


def make_materials():
    return {
        'olive': painted('olive', (0.108, 0.112, 0.070), wear=0.62, rust=0.55),
        'grey': painted('grey', (0.150, 0.150, 0.134), wear=0.60, rust=0.60, gloss=0.46),
        'black': painted('black', (0.021, 0.020, 0.019), wear=0.46, rust=0.30, gloss=0.50),
        'red': painted('red', (0.270, 0.030, 0.018), wear=0.56, rust=0.45, gloss=0.36),
        'cream': painted('cream', (0.420, 0.370, 0.250), wear=0.52, rust=0.50, gloss=0.34),
        'hazard': painted('hazard', (0.420, 0.250, 0.030), wear=0.66, rust=0.45, gloss=0.45, stripes=((0.018, 0.016, 0.014), 0.98)),
        'green': painted('green', (0.016, 0.082, 0.040), wear=0.46, rust=0.45, gloss=0.17, grime=0.45, radius=0.03),
        'white': painted('white', (0.560, 0.510, 0.400), wear=0.44, rust=0.50, gloss=0.18, grime=0.55, radius=0.03),
        'steel': bare('steel', (0.150, 0.142, 0.128), (0.360, 0.345, 0.310), rust=0.42),
        'bright': bare('bright', (0.300, 0.290, 0.265), (0.560, 0.545, 0.500), rust=0.22, rough=0.30, grime=0.5),
        'iron': bare('iron', (0.040, 0.037, 0.034), (0.105, 0.098, 0.088), rust=0.45, rough=0.62, metal=0.55, pits=1.2),
        'rust': bare('rust', (0.085, 0.060, 0.044), (0.200, 0.150, 0.110), rust=0.95, rough=0.66, metal=0.5, pits=0.9),
        'tin': bare('tin', (0.120, 0.116, 0.108), (0.300, 0.290, 0.268), rust=0.62, rough=0.50, metal=0.6),
        'brass': bare('brass', (0.150, 0.086, 0.026), (0.430, 0.270, 0.090), rust=0.16, rough=0.38, grime=0.85),
        'wood': plain('wood', (0.042, 0.027, 0.016), (0.158, 0.106, 0.064), 0.78, 1.5, 0.3, grain=(0.35, 3.2, 3.2), relief=0.8),
        'handle': plain('handle', (0.036, 0.016, 0.008), (0.115, 0.052, 0.024), 0.42, 1.8, 0.5, grain=(3.2, 3.2, 0.4)),
        'rubber': plain('rubber', (0.010, 0.010, 0.010), (0.026, 0.025, 0.023), 0.66, 5.0, 0.4, grime=0.4),
        'mat': plain('mat', (0.024, 0.025, 0.020), (0.043, 0.044, 0.035), 0.78, 0.55, 0.3, grime=0.35, relief=0.3),
        'concrete': plain('concrete', (0.060, 0.056, 0.049), (0.170, 0.160, 0.140), 0.90, 2.4, 0.25, relief=0.7),
        'brick': brick(),
        'coal': plain('coal', (0.006, 0.006, 0.006), (0.020, 0.019, 0.018), 0.55, 9.0, 0.5, relief=1.0),
        'wax': plain('wax', (0.315, 0.012, 0.016), (0.635, 0.044, 0.032), 0.40, 0.9, 0.5, grime=0.55, relief=0.10, spots=(0.245, 0.009, 0.012)),
        'ash': plain('ash', (0.090, 0.085, 0.080), (0.300, 0.290, 0.270), 0.95, 8.0, 0.1, relief=0.9),
        'cigar': plain('cigar', (0.032, 0.015, 0.007), (0.100, 0.052, 0.025), 0.85, 4.0, 0.2, grain=(0.6, 3.0, 3.0)),
        'coffee': plain('coffee', (0.006, 0.003, 0.002), (0.012, 0.006, 0.003), 0.10, 2.0, 0.6, grime=0.0, relief=0.0),
        'string': plain('string', (0.100, 0.070, 0.038), (0.260, 0.195, 0.115), 0.95, 9.0, 0.1),
        'tape': plain('tape', (0.028, 0.026, 0.022), (0.072, 0.067, 0.056), 0.72, 2.0, 0.3, relief=0.6),
        'dymo': plain('dymo', (0.130, 0.012, 0.009), (0.215, 0.020, 0.014), 0.34, 2.0, 0.5, grime=0.5, relief=0.1),
        'marking': plain('marking', (0.150, 0.092, 0.012), (0.390, 0.260, 0.045), 0.78, 2.2, 0.25, grime=0.9, relief=0.5, spots=(0.060, 0.046, 0.022)),
        'ink': plain('ink', (0.090, 0.006, 0.005), (0.210, 0.014, 0.010), 0.36, 2.6, 0.5, grime=0.7, relief=0.3),
        'ivory': plain('ivory', (0.400, 0.330, 0.205), (0.600, 0.530, 0.380), 0.40, 2.0, 0.5, grime=0.9, relief=0.1),
        'bakelite': plain('bakelite', (0.012, 0.010, 0.009), (0.034, 0.028, 0.024), 0.34, 2.0, 0.5, grime=0.6, relief=0.1),
        'letters': plain('letters', (0.420, 0.385, 0.310), (0.620, 0.580, 0.480), 0.60, 4.0, 0.3, grime=0.4, relief=0.1),
        'paper': paper('paper', (0.420, 0.350, 0.215), (0.190, 0.130, 0.062)),
        'typed': paper('typed', (0.460, 0.390, 0.250), (0.240, 0.175, 0.090), 6.0),
        'till': paper('till', (0.500, 0.440, 0.300), (0.330, 0.260, 0.150), 3.4, hanging=True),
        'folder': paper('folder', (0.215, 0.140, 0.066), (0.090, 0.050, 0.021)),
        'blueprint': paper('blueprint', (0.040, 0.064, 0.100), (0.016, 0.024, 0.038)),
        'notes': paper('notes', (0.150, 0.180, 0.112), (0.078, 0.092, 0.050)),
        'engraving': plain('engraving', (0.024, 0.040, 0.020), (0.050, 0.074, 0.038), 0.85, 6.0, 0.2, grime=0.3, relief=0.1),
        # Lit or animated by the game, never baked
        'live': glow('live', (0.62, 0.55, 0.38), 0.25),
        'live_red': glow('live_red', (1.0, 0.10, 0.04), 1.6),
        'live_warm': glow('live_warm', (1.0, 0.52, 0.16), 2.2),
        'live_dark': glow('live_dark', (0.02, 0.02, 0.02), 1.0),
    }


# ------------------------------------------------------------------------------------------------- geometry
def curve(points, count=24, closed=False):
    """Catmull-Rom through game-space points."""
    pts = [Vector(p) for p in points]
    n = len(pts)
    out = []
    for i in range(count + (0 if closed else 1)):
        t = i / count * (n if closed else n - 1)
        k = min(int(t), n - 1 if closed else n - 2)
        f = t - k
        a, b, c, d = ((pts[(k + j) % n] if closed else pts[max(0, min(n - 1, k + j))]) for j in (-1, 0, 1, 2))
        out.append(tuple(0.5 * (2 * b + (c - a) * f + (2 * a - 5 * b + 4 * c - d) * f * f + (3 * b - a - 3 * c + d) * f ** 3)))
    return out


class Kit(room.Builder):
    """The room's builder with named parts, nested frames, profiles, grids and lettering."""

    def __init__(self, materials):
        super().__init__(materials)
        self.parts = {}

    def node(self, name, origin=(0.0, 0.0, 0.0), live=False):
        self.parts[name] = dict(tag=len(self.parts), origin=origin, live=live, shift=(0.0, 0.0, 0.0))
        self.tag = self.parts[name]['tag']

    @contextmanager
    def frame(self, x=0.0, y=0.0, z=0.0, turn=0.0, tilt=0.0, lean=0.0, scale=1.0, matrix=None):
        before = set(self.bm.verts)
        yield self
        m = matrix or (Matrix.Translation(P(x, y, z)) @ Matrix.Rotation(turn, 4, 'Z') @ Matrix.Rotation(lean, 4, 'Y')
                       @ Matrix.Rotation(tilt, 4, 'X') @ Matrix.Scale(scale, 4))
        for v in self.bm.verts:
            if v not in before:
                v.co = m @ v.co

    @contextmanager
    def scaled_texel(self, factor):
        keep = self.texel
        self.texel = keep * factor
        yield self
        self.texel = keep

    def bevelled(self, verts, bevel):
        if bevel:
            edges = list({e for v in verts for e in v.link_edges})
            bmesh.ops.bevel(self.bm, geom=edges, offset=bevel, segments=1, affect='EDGES', profile=0.5)

    def extrude(self, profile, x0, x1, mat, bevel=0.0):
        """(z, y) outline, counter-clockwise seen from +x, drawn out along x."""
        before = set(self.bm.faces)
        a = [self.bm.verts.new(P(x0, y, z)) for z, y in profile]
        b = [self.bm.verts.new(P(x1, y, z)) for z, y in profile]
        n = len(profile)
        faces = [self.bm.faces.new(a), self.bm.faces.new(b)]
        faces += [self.bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i])) for i in range(n)]
        bmesh.ops.recalc_face_normals(self.bm, faces=faces)
        self.bevelled(a + b, bevel)
        self._finish(self._new_faces(before), mat)

    def slab(self, outline, y0, y1, mat, bevel=0.0):
        """(x, z) outline drawn up from y0 to y1."""
        before = set(self.bm.faces)
        a = [self.bm.verts.new(P(x, y0, z)) for x, z in outline]
        b = [self.bm.verts.new(P(x, y1, z)) for x, z in outline]
        n = len(outline)
        faces = [self.bm.faces.new(a), self.bm.faces.new(b)]
        faces += [self.bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i])) for i in range(n)]
        bmesh.ops.recalc_face_normals(self.bm, faces=faces)
        self.bevelled(a + b, bevel)
        self._finish(self._new_faces(before), mat)

    def wrap(self, rows, seg, fn, mat, top=False, bottom=False):
        """Closed tube: fn(t, angle) gives a point, t running from bottom to top."""
        before = set(self.bm.faces)
        rings = [[self.bm.verts.new(P(*fn(r / (rows - 1), 2 * math.pi * k / seg))) for k in range(seg)] for r in range(rows)]
        for r0, r1 in zip(rings, rings[1:]):
            for k in range(seg):
                self.bm.faces.new((r0[k], r1[k], r1[(k + 1) % seg], r0[(k + 1) % seg]))
        if top:
            self.bm.faces.new(rings[-1][::-1])
        if bottom:
            self.bm.faces.new(rings[0])
        self._finish(self._new_faces(before), mat, True)

    def sheet(self, nu, nv, fn, mat, smooth=True):
        """Open grid: fn(u, v) with both in 0..1. Seen from the side where u runs right and v runs up."""
        before = set(self.bm.faces)
        g = [[self.bm.verts.new(P(*fn(i / nu, j / nv))) for i in range(nu + 1)] for j in range(nv + 1)]
        for j in range(nv):
            for i in range(nu):
                self.bm.faces.new((g[j][i], g[j][i + 1], g[j + 1][i + 1], g[j + 1][i]))
        self._finish(self._new_faces(before), mat, smooth)

    def wire(self, points, r, mat, seg=6, count=None, closed=False):
        self.sweep(curve(points, count or 6 * len(points), closed), r, mat, seg, closed)

    def bolt(self, x, y, z, r=0.022, axis='y', mat='steel', h=None, washer=True):
        """Hex head, its shaft along `axis` ('-x' and so on face the other way)."""
        d = {'x': (1, 0, 0), 'y': (0, 1, 0), 'z': (0, 0, 1)}[axis[-1]]
        s = -1 if axis[0] == '-' else 1
        h = h or r * 0.7

        def on(k):
            return (x + s * d[0] * k, y + s * d[1] * k, z + s * d[2] * k)
        if washer:
            self.cyl(on(0), on(h * 0.25), r * 1.45, mat, 10)
        self.cyl(on(h * 0.2), on(h), r, mat, 6, r * 0.92)

    def screw(self, x, y, z, r=0.018, axis='z', mat='steel'):
        d = {'x': (1, 0, 0), 'y': (0, 1, 0), 'z': (0, 0, 1)}[axis]
        self.cyl((x, y, z), tuple(p + q * r * 0.42 for p, q in zip((x, y, z), d)), r, mat, 8, r * 0.78)

    def torus(self, x, y, z, radius, r, mat, count=24, seg=6, axis='y'):
        pts = []
        for i in range(count):
            a = 2 * math.pi * i / count
            u, v = radius * math.cos(a), radius * math.sin(a)
            pts.append({'y': (x + u, y, z + v), 'z': (x + u, y + v, z), 'x': (x, y + u, z + v)}[axis])
        self.sweep(pts, r, mat, seg, True)

    def text(self, body, size, x, y, z, mat, depth=0.004, tilt=0.0, turn=0.0, align='CENTER', lean=0.0):
        """Raised lettering facing +z before `tilt` and `turn`."""
        cu = bpy.data.curves.new('text', 'FONT')
        cu.body, cu.size, cu.extrude, cu.align_x, cu.align_y, cu.resolution_u = body, size, depth, align, 'CENTER', 2
        o = bpy.data.objects.new('text', cu)
        bpy.context.scene.collection.objects.link(o)
        me = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get()))
        before = set(self.bm.faces)
        old = set(self.bm.verts)
        self.bm.from_mesh(me)
        m = Matrix.Translation(P(x, y, z)) @ Matrix.Rotation(turn, 4, 'Z') @ Matrix.Rotation(lean, 4, 'Y') @ Matrix.Rotation(tilt + math.pi / 2, 4, 'X')
        for v in self.bm.verts:
            if v not in old:
                v.co = m @ v.co
        new = self._new_faces(before)
        # Nobody sees the backs of letters
        bm_back = [f for f in new if all(v not in old for v in f.verts)]
        inv = m.to_3x3().inverted()
        self.bm.normal_update()
        gone = [f for f in bm_back if (inv @ f.normal).z < -0.9]
        bmesh.ops.delete(self.bm, geom=gone, context='FACES')
        self._finish(self._new_faces(before), mat)
        bpy.data.objects.remove(o)

    def screen(self, corners, mat='live'):
        """A quad carrying a whole texture, corners from bottom left round to top left."""
        before = set(self.bm.faces)
        layer = self.bm.loops.layers.uv.get('whole') or self.bm.loops.layers.uv.new('whole')
        f = self.bm.faces.new([self.bm.verts.new(P(*c)) for c in corners])
        for loop, uv in zip(f.loops, ((0, 0), (1, 0), (1, 1), (0, 1))):
            loop[layer].uv = uv
        self._finish(self._new_faces(before), mat)


# -------------------------------------------------------------------------------------------------- scenes
def new_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    CHANNELS.clear()
    scene.render.engine = 'CYCLES'
    room.use_gpu(scene)
    scene.cycles.max_bounces = 5
    world = bpy.data.worlds.new('dark')
    scene.world = world
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs[0].default_value = (0.010, 0.008, 0.007, 1)
    return scene


def assemble(props, only=None):
    """Builds each prop well away from the others, so that they do not shade one another."""
    materials = make_materials()
    kit = Kit(materials)
    spots = {}
    for i, (name, make) in enumerate(props.items()):
        if only and name not in only:
            continue
        shift = ((i % 4) * 14.0, 0.0, (i // 4) * 16.0)
        known = set(kit.parts)
        kit.texel = 1.0
        with kit.frame(*shift):
            make(kit)
        for part in set(kit.parts) - known:
            kit.parts[part]['shift'] = shift
        spots[name] = shift
    mesh = bpy.data.meshes.new('props')
    bmesh.ops.triangulate(kit.bm, faces=[f for f in kit.bm.faces if len(f.verts) > 4])
    kit.bm.to_mesh(mesh)
    kit.bm.free()
    for m in materials.values():
        mesh.materials.append(m)
    obj = bpy.data.objects.new('props', mesh)
    bpy.context.scene.collection.objects.link(obj)
    print('TRIS total', sum(len(p.vertices) - 2 for p in mesh.polygons), flush=True)
    return obj, kit.parts, spots


def preview(scene, obj, spots, views, out):
    """One picture per prop, lit like the table: a warm lamp overhead, red from the left, cold from the right."""
    table = bpy.data.meshes.new('table')
    table.from_pydata([(-60, -90, 0), (90, -90, 0), (90, 40, 0), (-60, 40, 0)], [], [(0, 1, 2, 3)])
    n = room.Nodes('table')
    table.materials.append(n.surface((0.030, 0.031, 0.022), 0.85))
    scene.collection.objects.link(bpy.data.objects.new('table', table))
    lamps = {}
    for name, kind, energy, color, size in (('key', 'SPOT', 1500.0, (1.0, 0.86, 0.66), 0.5), ('left', 'AREA', 60.0, (1.0, 0.22, 0.16), 2.0),
                                            ('right', 'AREA', 60.0, (0.70, 0.86, 1.0), 2.0), ('front', 'AREA', 34.0, (1.0, 0.85, 0.70), 3.0)):
        lamp = bpy.data.lights.new(name, kind)
        lamp.energy, lamp.color = energy, color
        if kind == 'SPOT':
            lamp.spot_size, lamp.spot_blend, lamp.shadow_soft_size = math.radians(70), 0.6, 0.18
        else:
            lamp.size = size
        lamps[name] = bpy.data.objects.new(name, lamp)
        scene.collection.objects.link(lamps[name])
    cam = bpy.data.cameras.new('cam')
    cam_obj = bpy.data.objects.new('cam', cam)
    scene.collection.objects.link(cam_obj)
    scene.camera = cam_obj
    scene.render.resolution_x, scene.render.resolution_y = int(arg('--width', 760)), int(arg('--height', 620))
    scene.cycles.samples = int(arg('--samples', 24))
    scene.cycles.use_denoising = True
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.exposure = float(arg('--exposure', 0.0))
    scene.render.image_settings.file_format = 'JPEG'
    for name, shift in spots.items():
        for tag, (eye, at, fov) in views[name].items():
            def on(p):
                return P(*(a + b for a, b in zip(p, shift)))

            def look(o, a, b):
                o.location = on(a)
                o.rotation_euler = (on(b) - on(a)).to_track_quat('-Z', 'Y').to_euler()
            look(cam_obj, eye, at)
            cam.angle = math.radians(fov)
            look(lamps['key'], (at[0] + 2.4, at[1] + 5.4, at[2] + 2.0), at)
            look(lamps['left'], (at[0] - 4.0, at[1] + 2.4, at[2] + 1.0), at)
            look(lamps['right'], (at[0] + 4.4, at[1] + 1.6, at[2] - 1.0), at)
            look(lamps['front'], (at[0] + 0.5, at[1] + 1.6, at[2] + 5.0), at)
            scene.render.filepath = f'{out}_{name}_{tag}.jpg'
            bpy.ops.render.render(write_still=True)


# ---------------------------------------------------------------------------------------------------- bake
def split_live(obj, parts):
    """Takes the parts the game lights itself out of the atlas."""
    live = {p['tag'] for p in parts.values() if p['live']}
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    layer = bm.faces.layers.int['part']
    rest = bm.copy()
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f[layer] in live], context='FACES')
    side = rest.faces.layers.int['part']
    bmesh.ops.delete(rest, geom=[f for f in rest.faces if f[side] not in live], context='FACES')
    bm.to_mesh(obj.data)
    bm.free()
    mesh = bpy.data.meshes.new('live')
    rest.to_mesh(mesh)
    rest.free()
    for m in obj.data.materials:
        mesh.materials.append(m)
    o = bpy.data.objects.new('live', mesh)
    bpy.context.scene.collection.objects.link(o)
    return o


def unwrap(obj, parts, sights):
    """One atlas; every island is scaled by how squarely the game's cameras see it. `sights` maps a part's prefix to
    the directions it is seen from."""
    from bpy_extras import mesh_utils

    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    mesh = obj.data
    for layer in list(mesh.uv_layers):
        mesh.uv_layers.remove(layer)
    mesh.uv_layers.new(name='bake')
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(58), island_margin=0.0, scale_to_bounds=False)
    bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.average_islands_scale()
    bpy.ops.object.mode_set(mode='OBJECT')
    uv = mesh.uv_layers['bake'].data
    weight, part = mesh.attributes['weight'].data, mesh.attributes['part'].data
    by_tag = {}
    for name, p in parts.items():
        dirs = next((v for k, v in sights.items() if name.startswith(k)), sights[''])
        by_tag[p['tag']] = [P(*d).normalized() for d in dirs]
    count = 0
    for island in mesh_utils.mesh_linked_uv_islands(mesh):
        scale = 0.0
        for i in island:
            p = mesh.polygons[i]
            seen = max(d.dot(p.normal) for d in by_tag[part[i].value])
            scale = max(scale, weight[i].value * (0.10 if seen <= 0.02 else 0.35 + 0.65 * seen))
        loops = [l for i in island for l in mesh.polygons[i].loop_indices]
        c = sum((uv[l].uv for l in loops), Vector((0, 0))) / len(loops)
        for l in loops:
            uv[l].uv = c + (uv[l].uv - c) * scale
        count += 1
    print('ISLANDS', count, flush=True)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.pack_islands(rotate=True, rotate_method='CARDINAL', scale=True, margin_method='FRACTION', margin=0.0011, shape_method='AABB')
    bpy.ops.object.mode_set(mode='OBJECT')


def save_webp(scene, name, px, path, quality):
    h, w = px.shape[:2]
    img = bpy.data.images.new(name, w, h, alpha=False)
    img.colorspace_settings.name = 'Non-Color'
    img.pixels.foreach_set(np.dstack([px, np.ones((h, w))]).astype(np.float32).ravel())
    s = scene.render.image_settings
    s.file_format, s.color_mode, s.quality = 'WEBP', 'RGB', quality
    scene.view_settings.view_transform = 'Raw'
    img.save_render(path, scene=scene)


def bake(scene, obj, live, parts, name, out_dir, size=2048):
    os.makedirs(out_dir, exist_ok=True)
    samples = int(arg('--samples', 24))
    used = {obj.data.materials[p.material_index].name for p in obj.data.polygons}
    ends = {}
    for m in obj.data.materials:
        if m.name not in used:
            continue
        t = m.node_tree
        color, rough, metal = CHANNELS[m.name]
        node = t.nodes.new('ShaderNodeTexImage')
        node.name = 'BAKE'
        t.nodes.active = node
        base = t.nodes.new('ShaderNodeEmission')
        if isinstance(color, tuple):
            base.inputs[0].default_value = (*color, 1)
        else:
            t.links.new(color, base.inputs[0])
        ao = t.nodes.new('ShaderNodeAmbientOcclusion')
        ao.samples = 16
        ao.inputs['Distance'].default_value = 0.30
        pack = t.nodes.new('ShaderNodeCombineColor')
        t.links.new(ao.outputs['AO'], pack.inputs[0])
        for i, v in ((1, rough), (2, metal)):
            if hasattr(v, 'is_output'):
                t.links.new(v, pack.inputs[i])
            else:
                pack.inputs[i].default_value = v
        orm = t.nodes.new('ShaderNodeEmission')
        t.links.new(pack.outputs[0], orm.inputs[0])
        out = next(x for x in t.nodes if x.type == 'OUTPUT_MATERIAL')
        ends[m.name] = dict(tree=t, out=out, lit=out.inputs[0].links[0].from_socket, base=base.outputs[0], orm=orm.outputs[0])

    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    scene.cycles.use_denoising = False
    scene.render.bake.margin = 5
    scene.render.bake.margin_type = 'EXTEND'
    scene.render.bake.use_clear = True

    def shoot(kind, link, res, count):
        img = bpy.data.images.new(f'{kind}_{link}', res, res, float_buffer=True, alpha=False)
        img.colorspace_settings.name = 'Non-Color'
        for e in ends.values():
            e['tree'].links.new(e[link], e['out'].inputs[0])
            e['tree'].nodes['BAKE'].image = img
        scene.cycles.samples = count
        bpy.ops.object.bake(type=kind)
        px = np.empty(res * res * 4, np.float32)
        img.pixels.foreach_get(px)
        return px.reshape(res, res, 4)[..., :3]

    base = np.clip(shoot('EMIT', 'base', size, samples), 0, 1)
    srgb = np.where(base <= 0.0031308, base * 12.92, 1.055 * np.power(np.maximum(base, 1e-7), 1 / 2.4) - 0.055)
    save_webp(scene, 'base', srgb, os.path.join(out_dir, f'{name}_base.webp'), 88)
    print('BAKED base', flush=True)
    orm = np.clip(shoot('EMIT', 'orm', size, samples), 0, 1)
    orm = orm.reshape(size // 2, 2, size // 2, 2, 3).mean((1, 3))
    save_webp(scene, 'orm', orm, os.path.join(out_dir, f'{name}_orm.webp'), 86)
    print('BAKED orm', flush=True)
    normal = shoot('NORMAL', 'lit', size, max(8, samples // 2)) * 2 - 1
    normal = normal / np.maximum(np.linalg.norm(normal, axis=-1, keepdims=True), 1e-6)
    save_webp(scene, 'normal', normal * 0.5 + 0.5, os.path.join(out_dir, f'{name}_normal.webp'), 90)
    print('BAKED normal', flush=True)
    write_model(scene, obj, live, parts, os.path.join(out_dir, f'{name}.glb'))


def write_model(scene, obj, live, parts, path):
    """One node per part, each around its own origin, all sharing the atlas."""
    done = []
    flat = bpy.data.materials.new('atlas')
    for name, p in parts.items():
        source = live if p['live'] else obj
        bm = bmesh.new()
        bm.from_mesh(source.data)
        layer = bm.faces.layers.int['part']
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if f[layer] != p['tag']], context='FACES')
        shift = Vector(p['shift']) + Vector(p['origin'])
        bmesh.ops.translate(bm, vec=-P(*shift), verts=bm.verts)
        for f in bm.faces:
            f.material_index = 0
        mesh = bpy.data.meshes.new(name)
        bm.to_mesh(mesh)
        bm.free()
        mesh.materials.append(flat)
        for attr in ('part', 'weight'):
            mesh.attributes.remove(mesh.attributes[attr])
        # Lettering brings a UV layer of its own
        for uv in [u for u in mesh.uv_layers if u.name != ('whole' if p['live'] else 'bake')]:
            mesh.uv_layers.remove(uv)
        o = bpy.data.objects.new(name, mesh)
        o.location = P(*p['origin'])
        scene.collection.objects.link(o)
        done.append(o)
        print('PART', name.ljust(24), sum(len(q.vertices) - 2 for q in mesh.polygons), flush=True)
    bpy.ops.object.select_all(action='DESELECT')
    for o in done:
        o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_normals=True, export_materials='NONE', export_yup=True)
