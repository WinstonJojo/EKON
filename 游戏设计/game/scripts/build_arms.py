"""
The banker's arms: a heavy black overcoat sleeve with a turned-back cuff and two buttons, a finger's width of old shirt
cuff under it, and a brass link.

    blender -b --factory-startup -P scripts/build_arms.py -- --preview /tmp/arm [--views top,side,cuff]

The sleeve is a cloth simulation: a tube a little too long for the arm inside it. It is lit and written out together with the
coat it belongs to, by scripts/build_banker.py: `banker_arm.glb` is the RIGHT arm laid out straight in the units of
BlackMistBoss.tsx's scaled group (shoulder at the origin, hand towards -y, back of the hand +x, thumb -z) with the joints
`upper`, `bend`, `fore` and `cuff`. The game mirrors it for the left and bends both to reach the gloves.
"""
import json
import math
import os
import struct
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import build_back_room as room  # noqa: E402
from build_back_room import P, Nodes, arg  # noqa: E402
from build_gloves import blender_mesh, fbm, link, new_scene, ramp, read, unturned, vertex_normals  # noqa: E402

# Group units per metre of hand, and the two bones in group units
SCALE = 2.58
UPPER, FORE = 0.60, 0.62
LENGTH = UPPER + FORE
# The coat stops here, the shirt a little further down
COAT_END, SHIRT_END = LENGTH - 0.040, LENGTH - 0.006
RINGS, SEGMENTS = 132, 72


def around(t, a, half):
    return math.cos(a) * half[0], math.sin(a) * half[1]


def body(y):
    """Half sizes of the arm itself at distance y from the shoulder: flat at the wrist, round further up."""
    t = np.clip((LENGTH - y) / FORE, 0, 1)
    return 0.052 + 0.042 * t, 0.076 + 0.022 * t


def cut(y):
    """Half sizes of the sleeve as it was cut."""
    t = np.clip((LENGTH - y) / FORE, 0, 1)
    u = np.clip((UPPER - y) / UPPER, 0, 1)
    return 0.083 + 0.024 * t + 0.010 * u, 0.103 + 0.010 * t + 0.008 * u


# -------------------------------------------------------------------------------------------------------- cloth
def simulate(path):
    """Drops the sleeve over the arm, then pushes it down from the shoulder until it folds. Positions in metres of hand."""
    if path and os.path.exists(path):
        return np.load(path)
    scene = bpy.context.scene

    def tube(name, rings, segments, shape):
        verts = [P(*(np.array(shape(r / (rings - 1), 2 * math.pi * k / segments)) / SCALE)) for r in range(rings) for k in range(segments)]
        faces = [(r * segments + k, r * segments + (k + 1) % segments, (r + 1) * segments + (k + 1) % segments, (r + 1) * segments + k)
                 for r in range(rings - 1) for k in range(segments)]
        me = bpy.data.meshes.new(name)
        me.from_pydata(verts, [], faces)
        return link(me)

    def limb(t, a):
        y = -0.05 + (LENGTH + 0.10) * t
        x, z = around(t, a, body(y))
        return x - 0.004, -y, z

    arm = tube('arm', 40, 40, limb)
    arm.modifiers.new('solid', 'COLLISION')
    arm.collision.thickness_outer = 0.0010
    arm.collision.cloth_friction = 9

    slack, twist = float(arg('--slack', 0.20)), float(arg('--twist', 0.9))

    def sleeve(t, a, push=0.0):
        y = COAT_END * t - slack * (1 - t) * (1 - push)
        a += twist * push * (1 - t)
        x, z = around(t, a, cut(COAT_END * t))
        wob = 1 + 0.012 * math.sin(3 * a + 11 * t) + 0.010 * math.sin(2 * a - 17 * t + 1)
        return x * wob, -y, z * wob

    cloth = tube('sleeve', RINGS, SEGMENTS, sleeve)
    cloth.shape_key_add(name='Basis')
    pushed = cloth.shape_key_add(name='pushed')
    for r in range(RINGS):
        for k in range(SEGMENTS):
            pushed.data[r * SEGMENTS + k].co = P(*(np.array(sleeve(r / (RINGS - 1), 2 * math.pi * k / SEGMENTS, 1.0)) / SCALE))
    held = cloth.vertex_groups.new(name='held')
    held.add([k for k in range(SEGMENTS)], 1.0, 'REPLACE')
    held.add([(RINGS - 1) * SEGMENTS + k for k in range(SEGMENTS)], 1.0, 'REPLACE')
    held.add([(RINGS - 2) * SEGMENTS + k for k in range(SEGMENTS)], 0.8, 'REPLACE')
    frames = 46
    pushed.value = 0.0
    pushed.keyframe_insert('value', frame=4)
    pushed.value = 1.0
    pushed.keyframe_insert('value', frame=34)
    c = cloth.modifiers.new('cloth', 'CLOTH')
    c.settings.quality = 6
    c.settings.mass = 0.30
    c.settings.tension_stiffness = c.settings.compression_stiffness = 26
    c.settings.shear_stiffness = 12
    c.settings.bending_stiffness = float(arg('--bend', 0.3))
    c.settings.air_damping = 2.0
    c.settings.vertex_group_mass = 'held'
    # Lined and padded: it keeps its roundness
    c.settings.use_pressure = True
    c.settings.uniform_pressure_force = float(arg('--pressure', 0.1))
    c.collision_settings.distance_min = 0.0012
    c.collision_settings.use_self_collision = True
    c.collision_settings.self_distance_min = 0.0016
    c.collision_settings.collision_quality = 2
    c.point_cache.frame_end = frames
    scene.gravity = P(float(arg('--sag', -0.6)), 0, 0)
    for f in range(1, frames + 1):
        scene.frame_set(f)
    me = bpy.data.meshes.new_from_object(cloth.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    out = unturned(read(me.vertices, 'co', 3)).reshape(RINGS, SEGMENTS, 3) * SCALE
    bpy.data.objects.remove(cloth)
    bpy.data.objects.remove(arm)
    if path:
        np.save(path, out)
    return out


# ------------------------------------------------------------------------------------------------------ the parts
def smooth(grid, passes):
    for _ in range(passes):
        across = (np.roll(grid, 1, 1) + np.roll(grid, -1, 1)) / 2
        g = grid * 0.5 + across * 0.5
        along = g.copy()
        along[1:-1] = g[1:-1] * 0.5 + (g[:-2] + g[2:]) * 0.25
        grid = along
    return grid


def deepen(grid, k):
    """The same folds, k times as deep. The ends stay where they are sewn."""
    form = smooth(grid, 90)
    ends = np.clip(np.minimum(np.arange(len(grid)), len(grid) - 1 - np.arange(len(grid))) / 9.0, 0, 1)[:, None, None]
    axis = np.array([1.0, 0.35, 1.0])
    out = form + (grid - form) * (1 + (k - 1) * ends * axis)
    # Never inside the arm it hangs on
    y = -out[..., 1]
    hx, hz = body(y)
    r = np.sqrt((out[..., 0] / (hx * 0.97)) ** 2 + (out[..., 2] / (hz * 0.97)) ** 2)
    push = np.maximum(1.0, 1.0 / np.maximum(r, 1e-6))
    out[..., 0] *= push
    out[..., 2] *= push
    return out


def resample(grid, rings, segments):
    """The same tube with other numbers of rings and segments; the seam column is stored twice, once per side of the UVs."""
    r = np.linspace(0, grid.shape[0] - 1, rings)
    k = np.linspace(0, grid.shape[1], segments + 1)
    r0 = np.minimum(r.astype(int), grid.shape[0] - 2)
    k0 = np.minimum(k.astype(int), grid.shape[1] - 1)
    fr, fk = (r - r0)[:, None, None], (k - k0)[None, :, None]
    a, b = grid[:, k0], grid[:, (k0 + 1) % grid.shape[1]]
    row = a * (1 - fk) + b * fk
    return row[r0] * (1 - fr) + row[r0 + 1] * fr


def band(profile, segments, squeeze=1.0, wobble=0.0, seed=0.0):
    """A ring swept round the wrist. `profile` is a list of (y, extra half size); the ellipse is the cut of the sleeve."""
    out = np.empty((len(profile), segments + 1, 3))
    a = np.linspace(0, 2 * math.pi, segments + 1)
    for i, (y, extra) in enumerate(profile):
        hx, hz = cut(COAT_END)
        w = wobble * (np.sin(2 * a + seed) + 0.6 * np.sin(3 * a + 2.1 * seed + 40 * y))
        out[i] = np.column_stack([np.cos(a) * (hx * squeeze + extra + w), np.full(len(a), -y), np.sin(a) * (hz * squeeze + extra + w)])
    return out


def fine_line(points, n):
    """More points along a profile, evenly spread between the given ones."""
    p = np.array(points, float)
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))])
    t = np.unique(np.concatenate([np.linspace(0, s[-1], n), s]))
    return np.column_stack([np.interp(t, s, p[:, 0]), np.interp(t, s, p[:, 1])])


# The turned-back cuff: over the edge, up the arm, and the rolled top edge that stands off a little
COAT_CUFF = [(COAT_END - 0.012, -0.012), (COAT_END + 0.004, -0.009), (COAT_END + 0.0085, 0.000), (COAT_END + 0.005, 0.0070), (COAT_END - 0.010, 0.0090),
             (COAT_END - 0.075, 0.0105), (COAT_END - 0.138, 0.0135), (COAT_END - 0.1435, 0.0110), (COAT_END - 0.1400, 0.0050), (COAT_END - 0.125, -0.0040)]
SHIRT = [(COAT_END - 0.030, 0.000), (SHIRT_END - 0.006, 0.0005), (SHIRT_END, -0.0012), (SHIRT_END + 0.001, -0.0050), (SHIRT_END - 0.004, -0.0085), (SHIRT_END - 0.040, -0.0095)]
SHIRT_FIT = 0.775

# Where each part lives in the atlas: u0, v0, u1, v1
BOXES = {'sleeve': (0.014, 0.010, 0.596, 0.990), 'cuff': (0.614, 0.562, 0.986, 0.990), 'shirt': (0.614, 0.330, 0.986, 0.542),
         'button': (0.612, 0.180, 0.750, 0.318), 'link': (0.762, 0.180, 0.900, 0.318)}


def disc(at, out, along, r, h, box, n=14, dish=0.25, rings=3):
    """A button: a low dome on a rim, standing on the cloth."""
    out = out / np.linalg.norm(out)
    along = along - out * along.dot(out)
    along = along / np.linalg.norm(along)
    side = np.cross(out, along)
    u0, v0, u1, v1 = BOXES[box]
    co, uv, tris = [], [], []
    levels = [(1.0, -0.2), (1.0, 0.75), (0.90, 1.0), (0.62, 1.0 - dish), (0.0, 1.0 - dish * (1.0 if dish > 0 else 1.4))][: rings + 2]
    spread = [1.0, 0.86, 0.78, 0.52, 0.0]
    for (k, lift), s in zip(levels, spread):
        for j in range(n):
            a = 2 * math.pi * j / n
            co.append(at + (along * math.cos(a) + side * math.sin(a)) * r * k + out * h * lift)
            uv.append(((u0 + u1) / 2 + math.cos(a) * s * (u1 - u0) / 2, (v0 + v1) / 2 + math.sin(a) * s * (v1 - v0) / 2))
    for i in range(len(levels) - 1):
        for j in range(n):
            p, q = i * n + j, i * n + (j + 1) % n
            tris += [(p, q, q + n), (p, q + n, p + n)]
    return np.array(co), np.array(uv), np.array(tris)


def sheet(grid, box, flip=False):
    """Triangles and UVs of a tube given as a grid with the seam column twice."""
    rings, columns = grid.shape[:2]
    u0, v0, u1, v1 = BOXES[box]
    u, v = np.meshgrid(np.linspace(u0, u1, columns), np.linspace(v0, v1, rings))
    index = np.arange(rings * columns).reshape(rings, columns)
    a, b, c, d = index[:-1, :-1], index[:-1, 1:], index[1:, 1:], index[1:, :-1]
    tris = np.concatenate([np.stack([a, b, c], -1).reshape(-1, 3), np.stack([a, c, d], -1).reshape(-1, 3)])
    return grid.reshape(-1, 3), np.column_stack([u.ravel(), v.ravel()]), tris[:, ::-1] if flip else tris


def surface(co, tris):
    """Smooth normals, shared across the UV seams."""
    key = np.round(co * 20000).astype(np.int64)
    _, first, index = np.unique(key, axis=0, return_index=True, return_inverse=True)
    index = index.ravel()
    n = vertex_normals(co[first], index[tris])
    return n[index]


def assemble(cloth, high):
    """All parts as one list of (name, positions, UVs, triangles), coarse for the game or fine for the bake."""
    parts = []
    sleeve = smooth(deepen(cloth, float(arg('--deepen', 1.9))), 1 if high else 5)
    grid = resample(sleeve, 700 if high else 62, 480 if high else 24)
    if not high:
        # The coarse tube cuts corners between its rings: hand back what the smoothing took
        parts.append(('sleeve', *sheet(grid, 'sleeve')))
    else:
        co, uv, tris = sheet(grid, 'sleeve')
        n = surface(co, tris)
        around_ = np.tile(np.linspace(0, 2 * math.pi, grid.shape[1]), grid.shape[0])
        # The seam up the underside, and the wool's own unevenness
        seam = np.abs(np.angle(np.exp(1j * (around_ - 2.75)))) * 0.105
        h = 0.0016 * (np.exp(-((seam - 0.0045) / 0.0030) ** 2) - 0.9 * np.exp(-(seam / 0.0016) ** 2))
        h += 0.0011 * fbm(co * 26, 3)
        parts.append(('sleeve', co + n * h[:, None], uv, tris))
    seg = 260 if high else 26
    cuff = band(fine_line(COAT_CUFF, 90) if high else COAT_CUFF, seg, 1.0, 0.0036, 1.3)
    shirt = band(fine_line(SHIRT, 60) if high else SHIRT, seg, SHIRT_FIT, 0.0016, 4.0)
    # Its profile runs up the arm, so it is wound the other way round
    co, uv, tris = sheet(cuff, 'cuff', True)
    if high:
        # Two rows of stitching round the turned-back edge
        n = surface(co, tris)
        y = -co[:, 1]
        a = np.arctan2(co[:, 2], co[:, 0])
        h = 0.0012 * fbm(co * 30 + 7, 3)
        for row in (COAT_END - 0.130, COAT_END - 0.004):
            stitch = 0.5 + 0.5 * np.sin(a * 118)
            h -= 0.0014 * np.exp(-((y - row) / 0.0018) ** 2) * (0.55 + 0.45 * stitch)
        co = co + n * h[:, None]
    parts.append(('cuff', co, uv, tris))
    co, uv, tris = sheet(shirt, 'shirt')
    if high:
        n = surface(co, tris)
        y = -co[:, 1]
        h = 0.0009 * fbm(co * 34 + 3, 3) - 0.0009 * np.exp(-((y - (SHIRT_END - 0.0095)) / 0.0011) ** 2)
        co = co + n * h[:, None]
    parts.append(('shirt', co, uv, tris))

    hx, hz = cut(COAT_END)
    along = np.array([0.0, -1.0, 0.0])
    n = 40 if high else 12
    for i, y in enumerate((COAT_END - 0.036, COAT_END - 0.092)):
        a = 0.98
        out = np.array([math.cos(a) / hx, 0, math.sin(a) / hz])
        at = np.array([math.cos(a) * (hx + 0.0105 + i * 0.0015), -y, math.sin(a) * (hz + 0.0105 + i * 0.0015)])
        parts.append(('button', *disc(at, out, along, 0.0165, 0.0075, 'button', n, 0.42)))
    a = 1.22
    out = np.array([math.cos(a) / hx, 0, math.sin(a) / hz])
    at = np.array([math.cos(a) * (hx * SHIRT_FIT + 0.0006), -(SHIRT_END - 0.0165), math.sin(a) * (hz * SHIRT_FIT + 0.0006)])
    parts.append(('link', *disc(at, out, along, 0.0105, 0.0070, 'link', n, -0.25)))
    return parts


def merge(parts):
    co, uv, tris, kind, base = [], [], [], [], 0
    for name, c, u, t in parts:
        co.append(c)
        uv.append(u)
        tris.append(t + base)
        kind.append(np.full(len(t), list(BOXES).index(name)))
        base += len(c)
    return np.concatenate(co), np.concatenate(uv), np.concatenate(tris), np.concatenate(kind)


# ------------------------------------------------------------------------------------------------------ materials
class Stuff(Nodes):
    def uv(self):
        return self.n('ShaderNodeUVMap').outputs[0]


def wool():
    """Black melton, thirty winters old: lint on top of the folds, grease along the edges."""
    n = Stuff('wool')
    nap = n.noise(170, 6, 0.62)
    col = n.mix(n.step(nap, 0.32, 0.70), (0.0088, 0.0080, 0.0082), (0.0185, 0.0162, 0.0152))
    dust = n.mul(n.step(n.noise(34, 6, 0.64), 0.44, 0.70), n.edge(0.030, 0.55, 0.75) if hasattr(n, 'edge') else 0.5)
    col = n.mix(n.mul(dust, 0.32), col, (0.0410, 0.0345, 0.0285))
    lint = n.step(n.noise(420, 3, 0.7), 0.735, 0.80)
    col = n.mix(n.mul(lint, 0.35), col, (0.0700, 0.0600, 0.0500))
    deep = n.step(n.crevice(0.018), 0.20, 0.90)
    col = n.mix(n.mul(deep, 0.58), col, (0.0040, 0.0034, 0.0032))
    height = n.add(n.mul(n.noise(620, 4, 0.7), 0.7), n.mul(n.noise(150, 4, 0.6), 0.5))
    n.surface(col, 0.94, 0.0, n.bump(height, 0.55, 0.0016), 0.2)
    n.color = col
    return n


def linen():
    """The shirt was white once."""
    n = Stuff('linen')
    tide = n.noise(26, 6, 0.62)
    col = n.mix(n.step(tide, 0.36, 0.68), (0.074, 0.058, 0.037), (0.043, 0.031, 0.019))
    soot = n.step(n.add(n.noise(60, 6, 0.62), n.mul(n.crevice(0.012), 0.35)), 0.52, 0.86)
    col = n.mix(n.mul(soot, 0.48), col, (0.048, 0.034, 0.022))
    n.surface(col, 0.88, 0.0, n.bump(n.noise(700, 3, 0.6), 0.35, 0.0010), 0.3)
    n.color = col
    return n


def horn():
    n = Stuff('horn')
    col = n.mix(n.step(n.noise(60, 5, 0.6), 0.35, 0.65), (0.0100, 0.0072, 0.0056), (0.0360, 0.0225, 0.0130))
    col = n.mix(n.mul(n.step(n.crevice(0.010), 0.25, 0.85), 0.62), col, (0.0035, 0.0028, 0.0024))
    n.surface(col, 0.45, 0.0)
    n.color = col
    return n


def brass():
    n = Stuff('brass')
    col = n.mix(n.step(n.noise(90, 5, 0.6), 0.30, 0.70), (0.130, 0.080, 0.026), (0.420, 0.270, 0.090))
    col = n.mix(n.mul(n.step(n.crevice(0.006), 0.25, 0.85), 0.65), col, (0.018, 0.011, 0.005))
    n.surface(col, 0.40, 0.6)
    n.color = col
    return n


def materials():
    return {'sleeve': wool(), 'cuff': wool(), 'shirt': linen(), 'button': horn(), 'link': brass()}


def build(parts, name, mats, arm=None):
    """One mesh of all parts, laid out straight or bent like `arm`."""
    co, uv, tris, kind = merge(parts)
    place = (lambda c: bent(c, arm)) if arm else (lambda c: c)
    turned = -1 if arm and arm['side'] > 0 else 1
    me = blender_mesh(name, place(co), tris[:, ::turned], uv[tris[:, ::turned]].reshape(-1, 2))
    for m in mats:
        me.materials.append(m)
    if len(mats) > 1:
        me.polygons.foreach_set('material_index', kind.astype(np.int32))
    normal = np.empty_like(co)
    base = 0
    for _, c, _, t in parts:
        normal[base:base + len(c)] = surface(place(c), t[:, ::turned])
        base += len(c)
    me.normals_split_custom_set_from_vertices([tuple(P(*n)) for n in normal.tolist()])
    return link(me), co, normal, uv, tris


# --------------------------------------------------------------------------------------------------- bent to his pose
JOINTS = {'upper': 0.0, 'bend': UPPER, 'fore': UPPER, 'cuff': LENGTH}


def weights(y):
    """How much each joint moves the cloth at distance y from the shoulder. `bend` sits half way in the elbow and keeps it round."""
    t = ramp(y, UPPER - 0.17, UPPER + 0.17)
    cuff = ramp(y, LENGTH - 0.330, LENGTH - 0.060)
    return np.column_stack([(1 - t) ** 2, 2 * t * (1 - t), t * t * (1 - cuff), t * t * cuff])


def rest_pose():
    """Both arms as the game holds them while he waits (bankerArms.ts): joints and matrices in the units of his scaled group."""
    with open(os.path.join(HERE, 'banker_rest.json')) as f:
        return {a['side']: a for a in json.load(f)}


def opened(arm, angle):
    """The same arm with the elbow opened to this angle between upper arm and forearm (0 is straight), to light the inside of the bend."""
    top, elbow, wrist = (np.array(arm[k]) for k in ('shoulder', 'elbow', 'wrist'))
    reach = np.linalg.norm(elbow - top)
    down, along = (elbow - top) / reach, (wrist - elbow) / np.linalg.norm(wrist - elbow)
    off = down - along * down.dot(along)
    way = along * math.cos(angle) + off / np.linalg.norm(off) * math.sin(angle)
    turn = Vector(down).rotation_difference(Vector(way)).to_matrix()
    joint = {k: Matrix(np.array(v).reshape(4, 4).T.tolist()) for k, v in arm['bones'].items()}
    upper = (turn @ joint['upper'].to_3x3()).to_4x4()
    upper.translation = elbow - way * reach
    bend = upper.to_quaternion().slerp(joint['fore'].to_quaternion(), 0.5).to_matrix().to_4x4()
    bend.translation = elbow
    joint.update(upper=upper, bend=bend)
    return {**arm, 'shoulder': tuple(elbow - way * reach), 'bones': {k: np.array(m).T.ravel().tolist() for k, m in joint.items()}}


def bent(co, arm, normal=None):
    """The straight right arm, mirrored for his left, moved by its joints the way the game does it."""
    flip = np.array([-1.0 if arm['side'] > 0 else 1.0, 1.0, 1.0])
    w = weights(-co[:, 1])
    at, n = np.zeros_like(co), np.zeros_like(co)
    for k, (name, d) in enumerate(JOINTS.items()):
        m = np.array(arm['bones'][name]).reshape(4, 4).T
        at += w[:, k:k + 1] * ((co * flip + (0, d, 0)) @ m[:3, :3].T + m[:3, 3])
        if normal is not None:
            n += w[:, k:k + 1] * ((normal * flip) @ m[:3, :3].T)
    return at if normal is None else (at, n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9))


# -------------------------------------------------------------------------------------------------------- outputs
def write_model(path, parts, light):
    """`light` tells how much of the lamp a point at a place with a normal gets: kept for both arms at rest as a second set of UVs."""
    co, uv, tris, _ = merge(parts)
    normal = np.concatenate([surface(c, t) for _, c, _, t in parts])
    rest = rest_pose()
    lit = np.column_stack([light(*bent(co, rest[side], normal)) for side in (-1, 1)])
    packed = np.floor(weights(-co[:, 1]) * 255 + 0.5).astype(int)
    packed[np.arange(len(co)), packed.argmax(1)] += 255 - packed.sum(1)
    inverse = np.array([np.array(Matrix.Translation((0, d, 0)).transposed()).ravel() for d in JOINTS.values()], np.float32)
    parts = [
        ('POSITION', co.astype(np.float32), 5126, 'VEC3', False),
        ('NORMAL', np.column_stack([np.round(normal * 127).astype(np.int8), np.zeros(len(co), np.int8)]), 5120, 'VEC3', True),
        ('TEXCOORD_0', np.round(np.clip(np.column_stack([uv[:, 0], 1 - uv[:, 1]]), 0, 1) * 65535).astype(np.uint16), 5123, 'VEC2', True),
        ('TEXCOORD_1', lit.astype(np.float32), 5126, 'VEC2', False),
        ('JOINTS_0', np.tile(np.array([0, 1, 2, 3], np.uint8), (len(co), 1)), 5121, 'VEC4', False),
        ('WEIGHTS_0', packed.astype(np.uint8), 5121, 'VEC4', True),
    ]
    data, views, accessors, attributes = b'', [], [], {}

    def add(raw, target=None, stride=None):
        nonlocal data
        data += b'\0' * (-len(data) % 4)
        view = {'buffer': 0, 'byteOffset': len(data), 'byteLength': len(raw)}
        if target:
            view['target'] = target
        if stride:
            view['byteStride'] = stride
        views.append(view)
        data += raw
        return len(views) - 1

    for name, values, kind, shape, normalized in parts:
        a = {'bufferView': add(values.tobytes(), 34962, values.shape[1] * values.itemsize), 'componentType': kind, 'count': len(values), 'type': shape}
        if normalized:
            a['normalized'] = True
        if name == 'POSITION':
            a['min'], a['max'] = values.min(0).tolist(), values.max(0).tolist()
        attributes[name] = len(accessors)
        accessors.append(a)
    accessors.append({'bufferView': add(tris.astype(np.uint16).tobytes(), 34963), 'componentType': 5123, 'count': tris.size, 'type': 'SCALAR'})
    accessors.append({'bufferView': add(inverse.tobytes()), 'componentType': 5126, 'count': len(JOINTS), 'type': 'MAT4'})
    nodes = [{'name': k, 'translation': [0, -d, 0]} for k, d in JOINTS.items()]
    nodes += [{'name': 'arm_mesh', 'mesh': 0, 'skin': 0}, {'name': 'arm', 'children': [0, 1, 2, 3, 4]}]
    out = {'asset': {'version': '2.0', 'generator': 'build_arms.py'}, 'scene': 0, 'scenes': [{'name': 'Scene', 'nodes': [5]}], 'nodes': nodes,
           'skins': [{'joints': [0, 1, 2, 3], 'inverseBindMatrices': len(accessors) - 1}],
           'meshes': [{'name': 'arm', 'primitives': [{'attributes': attributes, 'indices': len(accessors) - 2, 'mode': 4}]}],
           'accessors': accessors, 'bufferViews': views, 'buffers': [{'byteLength': len(data)}],
           'extensionsUsed': ['KHR_mesh_quantization'], 'extensionsRequired': ['KHR_mesh_quantization']}
    text = json.dumps(out, separators=(',', ':')).encode()
    text += b' ' * (-len(text) % 4)
    data += b'\0' * (-len(data) % 4)
    with open(path, 'wb') as f:
        f.write(struct.pack('<4sII', b'glTF', 2, 28 + len(text) + len(data)))
        f.write(struct.pack('<I4s', len(text), b'JSON') + text + struct.pack('<I4s', len(data), b'BIN\0') + data)
    print('MODEL', len(co), 'verts', len(tris), 'tris', os.path.getsize(path), 'bytes', flush=True)


def preview(scene, cloth, out):
    stuff = materials()
    fine = '--low' not in room.ARGV
    build(assemble(cloth, fine), 'arm', [s.mat for s in stuff.values()])
    cam = bpy.data.cameras.new('eye')
    cam.angle = math.radians(24)
    o = bpy.data.objects.new('eye', cam)
    scene.collection.objects.link(o)
    scene.camera = o
    mid = np.array([0.0, -LENGTH * 0.62, 0.0])
    end = np.array([0.0, -COAT_END + 0.04, 0.02])
    views = {'top': (mid, np.array([2.4, -0.5, 0.5])), 'side': (mid, np.array([0.5, -0.4, 2.4])), 'cuff': (end, np.array([0.62, -0.62, 0.52])), 'under': (mid, np.array([-2.4, -0.3, 0.3]))}
    for name, at, power, size in (('key', (1.3, -0.2, 1.2), 46.0, 0.25), ('fill', (0.8, -2.4, -1.0), 9.0, 1.2)):
        data = bpy.data.lights.new(name, 'AREA')
        data.energy, data.size, data.color = power, size, (1.0, 0.86, 0.66)
        lamp = bpy.data.objects.new(name, data)
        lamp.location = P(*at)
        lamp.rotation_euler = (P(*mid) - lamp.location).to_track_quat('-Z', 'Y').to_euler()
        scene.collection.objects.link(lamp)
    scene.render.resolution_x, scene.render.resolution_y = int(arg('--width', 560)), int(arg('--height', 900))
    scene.cycles.samples = int(arg('--samples', 32))
    scene.cycles.use_denoising = True
    scene.view_settings.view_transform = 'Standard'
    for name in arg('--views', 'top,side,cuff').split(','):
        aim, off = views[name]
        o.location = P(*(aim + off))
        z = (o.location - P(*aim)).normalized()
        x = P(0, 1, 0).cross(z).normalized()
        o.rotation_euler = Matrix((x, z.cross(x), z)).transposed().to_euler()
        scene.render.filepath = f'{out}_{name}.png'
        scene.render.image_settings.file_format = 'PNG'
        bpy.ops.render.render(write_still=True)
        print('PREVIEW', name, flush=True)


if __name__ == '__main__':
    scene = new_scene()
    cloth = simulate(arg('--cloth'))
    if '--preview' in room.ARGV:
        preview(scene, cloth, arg('--preview'))
