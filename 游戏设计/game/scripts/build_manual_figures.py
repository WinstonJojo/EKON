"""
The three gauges on the table as wood engravings, for the operating manual.

    blender -b --factory-startup --python-exit-code 1 -P scripts/build_manual_figures.py -- --out /tmp/figures
    python3 scripts/build_manual_figures.py --engrave /tmp/figures public/assets/site

Blender takes a photograph of each on a white cloth, and a second one in which every edge can be told from its surroundings. The
second command (Pillow, numpy) cuts them into lines: the darker, the thicker, and across the shadows a second set.
"""
import math
import os
import sys

FIGURES = {
    # name: (model, eye, looking at, angle of view)
    'ct': ('candle', (2.35, 2.05, 4.30), (0.05, 0.86, 0.0), 28.5),
    'fs': ('vault', (2.55, 1.95, 4.10), (0.0, 0.46, 0.0), 24),
    'ro': ('factory', (2.20, 1.75, 4.40), (0.04, 0.72, 0.0), 26),
}
WIDE, HIGH = 900, 840


def solid(name, points, faces, tone):
    import bpy
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(points, [], faces)
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    shader = m.node_tree.nodes['Principled BSDF']
    shader.inputs['Base Color'].default_value = (tone, tone, tone, 1)
    shader.inputs['Roughness'].default_value = 0.6
    mesh.materials.append(m)
    bpy.context.scene.collection.objects.link(bpy.data.objects.new(name, mesh))


def extra(model, shift, P):
    """What the game itself adds to the models: a flame, and the gold in the cage"""
    def on(x, y, z):
        return P(x + shift[0], y + shift[1], z + shift[2])
    if model == 'candle':
        rings, round_ = [(0.0, 0.012), (0.03, 0.034), (0.08, 0.050), (0.14, 0.046), (0.21, 0.027), (0.27, 0.010), (0.31, 0.0008)], 20
        points = [on(0.022 + r * math.cos(a) + h * 0.05, 1.52 + h, 0.005 + r * math.sin(a)) for h, r in rings for a in (math.tau * i / round_ for i in range(round_))]
        solid('flame', points, [(k * round_ + i, k * round_ + (i + 1) % round_, (k + 1) * round_ + (i + 1) % round_, (k + 1) * round_ + i) for k in range(len(rings) - 1) for i in range(round_)], 0.97)
    if model == 'vault':
        long, wide, high = 0.300, 0.125, 0.072
        n = 0
        for layer in range(6):
            along = layer % 2 == 0
            columns, rows = (3, 5) if along else (7, 2)
            for i in range(columns):
                for k in range(rows):
                    # The top of the pile has been taken from
                    if layer == 5 and i + k * 2 > 3:
                        continue
                    x = (i - (columns - 1) / 2) * ((long if along else wide) + 0.022)
                    z = (k - (rows - 1) / 2) * ((wide if along else long) + 0.016)
                    a, b = (long / 2, wide / 2) if along else (wide / 2, long / 2)
                    y = 0.112 + layer * (high + 0.002)
                    foot = [on(x + sx * a, y, z + sz * b) for sx, sz in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
                    top = [on(x + sx * (a - 0.018), y + high, z + sz * (b - 0.018)) for sx, sz in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
                    solid(f'bar{n}', foot + top, [(4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], 0.74)
                    n += 1


def photograph(out):
    import bpy
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import prop_kit as kit
    from build_back_room import P
    from build_props import STATUES

    for name, (model, eye, at, angle) in FIGURES.items():
        scene = kit.new_scene()
        obj, _, spots = kit.assemble(STATUES, [model])
        shift = spots[model]
        extra(model, shift, P)

        def on(p):
            return P(*(a + b for a, b in zip(p, shift)))
        # An engraver draws the shape and not the dirt: every material a shade of plaster, by its own brightness
        for slot in obj.material_slots:
            old = slot.material
            kind = old.name.split('.')[0]
            m = bpy.data.materials.new(f'plaster_{kind}')
            m.use_nodes = True
            shader = m.node_tree.nodes['Principled BSDF']
            tone = {'black': 0.05, 'rubber': 0.07, 'coal': 0.06, 'steel': 0.36, 'bright': 0.62, 'brass': 0.60, 'gold': 0.78, 'brick': 0.40, 'tallow': 0.86, 'wax': 0.86}.get(kind, 0.42)
            shader.inputs['Base Color'].default_value = (tone, tone, tone, 1)
            shader.inputs['Roughness'].default_value = 0.42 if kind in ('gold', 'brass', 'bright', 'steel') else 0.75
            shader.inputs['Metallic'].default_value = 0.0
            slot.material = m
        cloth = bpy.data.meshes.new('cloth')
        cloth.from_pydata([on(p) for p in ((-900, 0, 900), (900, 0, 900), (900, 0, -900), (-900, 0, -900))], [], [(0, 1, 2, 3)])
        white = bpy.data.materials.new('cloth')
        white.use_nodes = True
        white.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.9, 0.9, 0.9, 1)
        cloth.materials.append(white)
        scene.collection.objects.link(bpy.data.objects.new('cloth', cloth))
        scene.world.node_tree.nodes['Background'].inputs[0].default_value = (0.62, 0.62, 0.62, 1)
        sun = bpy.data.lights.new('sun', 'SUN')
        sun.energy, sun.angle = 4.6, math.radians(4)
        sun_obj = bpy.data.objects.new('sun', sun)
        sun_obj.rotation_euler = (on((0, 0, 0)) - on((-2.6, 3.4, 2.2))).to_track_quat('-Z', 'Y').to_euler()
        scene.collection.objects.link(sun_obj)
        cam = bpy.data.cameras.new('cam')
        cam.angle, cam.clip_end = math.radians(angle), 5000
        cam_obj = bpy.data.objects.new('cam', cam)
        cam_obj.location = on(eye)
        cam_obj.rotation_euler = (on(at) - on(eye)).to_track_quat('-Z', 'Y').to_euler()
        scene.collection.objects.link(cam_obj)
        scene.camera = cam_obj
        render = scene.render
        render.resolution_x, render.resolution_y = WIDE, HIGH
        scene.cycles.samples = 48
        scene.cycles.use_denoising = True
        scene.view_settings.view_transform = 'Standard'
        layer = scene.view_layers[0]
        layer.use_pass_normal = layer.use_pass_z = layer.use_pass_position = True
        render.image_settings.media_type = 'MULTI_LAYER_IMAGE'
        render.image_settings.file_format = 'OPEN_EXR_MULTILAYER'
        render.filepath = os.path.join(out, f'{name}.exr')
        bpy.ops.render.render(write_still=True)
        # Handed on as plain arrays: Pillow cannot read these files
        import numpy as np
        import OpenImageIO as oiio
        file, planes, part = oiio.ImageInput.open(render.filepath), {}, 0
        while file.seek_subimage(part, 0):
            spec = file.spec()
            data = np.asarray(file.read_image(part, 0, 0, spec.nchannels, 'float')).reshape(HIGH, WIDE, -1)
            planes.update({n.lower(): data[..., i] for i, n in enumerate(spec.channelnames)})
            part += 1

        def plane(*ends):
            return next(v for n, v in planes.items() if n.endswith(tuple(e.lower() for e in ends)))
        np.savez(os.path.join(out, f'{name}.npz'), light=plane('Combined.R'), nx=plane('Normal.X'), ny=plane('Normal.Y'), nz=plane('Normal.Z'), far=plane('Depth.Z', 'Depth.V', 'Depth'), height=plane('Position.Z'))


def engrave(source, target):
    import numpy as np
    from PIL import Image, ImageFilter
    fine = 3

    def blur(a, r):
        """Pillow blurs no floating-point pictures"""
        reach = max(1, math.ceil(r * 3))
        weights = np.exp(-0.5 * (np.arange(-reach, reach + 1) / r) ** 2)
        weights /= weights.sum()
        for axis in (0, 1):
            padded = np.pad(a, [(reach, reach) if i == axis else (0, 0) for i in (0, 1)], 'edge')
            a = sum(w * np.take(padded, np.arange(i, i + a.shape[axis]), axis) for i, w in enumerate(weights))
        return a

    def large(a, how=Image.BICUBIC):
        return np.asarray(Image.fromarray(a.astype(np.float32)).resize((a.shape[1] * fine, a.shape[0] * fine), how))

    def step(a):
        return np.maximum(np.abs(np.diff(a, axis=0, prepend=a[:1])), np.abs(np.diff(a, axis=1, prepend=a[:, :1])))

    def cuts(across, pitch, share):
        """Parallel lines that take this share of the space between two of them"""
        return np.abs((across / pitch) % 1 - 0.5) * 2 < share

    for name in FIGURES:
        d = np.load(os.path.join(source, f'{name}.npz'))
        normal = np.stack([d['nx'], d['ny'], d['nz']], -1)
        away = d['far'] > 30
        far = np.minimum(d['far'], 30)
        cloth = (d['height'] < 0.004) | away
        bright = np.where(away, 1, np.clip(d['light'], 0, 1) ** (1 / 2.2))
        # Everything between black and white, and nothing lost in one flat grey
        low, high = np.percentile(bright[~cloth], (2, 96))
        tone = np.clip((bright - low) / (high - low), 0, 1)
        tone = large(np.clip(tone + 0.5 * (tone - blur(tone, 12)), 0, 1))
        ys, xs = np.mgrid[0:tone.shape[0], 0:tone.shape[1]].astype(np.float32) / fine
        wander = blur(np.random.default_rng(3).normal(0, 1, cloth.shape), 22)
        wander = large(wander / wander.std()) * 0.7
        # The cuts follow the way each face looks
        level = large(np.abs(normal[..., 2]) > 0.75, Image.NEAREST) > 0.5
        face = large(blur(normal[..., 0] * 0.8 - normal[..., 1] * 0.5, 1.0)) * 2.4
        pitch = 6.4
        ink = cuts(np.where(level, xs * 0.10 + ys * 0.995, xs * 0.42 + ys * 0.908) + wander + face, pitch, np.clip((0.88 - tone) * 1.05, 0, 0.92))
        ink |= cuts(xs * 0.86 - ys * 0.51 + wander, pitch * 1.05, np.clip((0.36 - tone) * 1.8, 0, 0.7))
        ink &= tone < 0.86
        # On the cloth only the shadow, thinner towards its edge
        shade = large(np.clip((0.88 - blur(bright, 1.6)) * 1.9, 0, 0.66))
        ink = np.where(large(cloth, Image.NEAREST) > 0.5, cuts(xs * 0.06 + ys * 0.998 + wander, pitch, shade), ink).astype(np.float32)
        # Contours, where the thing ends, and lighter ones where a face turns
        ends = (step(np.log(far)) > 0.012) | (step(cloth.astype(np.float32)) > 0)
        turns = sum(step(normal[..., i]) for i in range(3)) > 0.6
        ink = np.maximum(ink, np.clip(large(np.maximum(blur(ends * 1.0, 1.2) * 3.2, blur(turns * 1.0, 0.8) * 1.4)) * 1.7 - 0.5, 0, 1))
        plate = Image.fromarray((ink * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.1)).resize((560, round(560 * HIGH / WIDE)), Image.LANCZOS)
        rows, cols = np.where(np.asarray(plate) > 40)
        print(name, 'ink from', cols.min(), rows.min(), 'to', cols.max(), rows.max(), 'of', plate.size)
        picture = Image.merge('RGBA', [Image.new('L', plate.size, v) for v in (27, 19, 12)] + [plate])
        picture.save(os.path.join(target, f'manual_{name}.webp'), quality=70, alpha_quality=72, method=6)


if __name__ == '__main__':
    if '--engrave' in sys.argv:
        engrave(*sys.argv[sys.argv.index('--engrave') + 1:][:2])
    else:
        photograph(sys.argv[sys.argv.index('--out') + 1])
