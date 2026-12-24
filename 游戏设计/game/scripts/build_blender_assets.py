"""
Blender 5.1.1 Reproducible PBR 3D Asset Pipeline (V3.4 — Colossal 5x Enemy, Ornate Architectural Plinths,
Unmistakable Iconic Statues & Museum Close-Up Trinity)
Argentina Macroeconomic Policy Card Game (AP Macro Unit 4)

Generates all 12 sculpted/beveled .glb models with packed procedural PBR textures
(Albedo + Normal + Roughness) directly into:
  game/public/assets/models/*.glb

Run:
  /Applications/Blender.app/Contents/MacOS/Blender --background --python game/scripts/build_blender_assets.py
"""

import math
import os
import sys
import time
import bpy
import bmesh
import numpy as np
from mathutils import Vector, Matrix, Euler

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
GAME_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, ".."))
OUTPUT_DIR = os.path.join(GAME_ROOT, "public", "assets", "models")
os.makedirs(OUTPUT_DIR, exist_ok=True)


# =============================================================================
# Coordinate Conversion: glTF (+X right, +Y up, +Z front) <-> Blender (+X, -Z, +Y)
# Blender's glTF exporter with export_yup=True maps Blender (bx, by, bz) -> glTF (bx, bz, -by)
# Therefore a glTF point (gx, gy, gz) lives at Blender (gx, -gz, gy)!
# =============================================================================

def gvec(gx, gy, gz):
    return Vector((float(gx), float(-gz), float(gy)))


def gmat_translate(gx, gy, gz):
    return Matrix.Translation(gvec(gx, gy, gz))


def gmat_rot_x(rad):
    # Rotation around +X preserves glTF/Blender right-hand rule identically!
    return Matrix.Rotation(rad, 4, 'X')


def gmat_rot_y(rad):
    # glTF +Y is Blender +Z!
    return Matrix.Rotation(rad, 4, 'Z')


def gmat_rot_z(rad):
    # glTF +Z is Blender -Y, so CCW around glTF +Z is CW around Blender +Y (-rad)!
    return Matrix.Rotation(-rad, 4, 'Y')


def gmat_trs(pos=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1)):
    """Compose TRS matrix in glTF axes (X right, Y up, Z front) -> Blender transform."""
    t = gmat_translate(*pos)
    rx = gmat_rot_x(rot[0])
    ry = gmat_rot_y(rot[1])
    rz = gmat_rot_z(rot[2])
    # Scale axes: glTF (sx, sy, sz) -> Blender (sx, sz, sy)
    s = Matrix.Diagonal((float(scale[0]), float(scale[2]), float(scale[1]), 1.0))
    return t @ rz @ ry @ rx @ s


# =============================================================================
# Fast Vectorized Procedural PBR Texture Synthesis (NumPy -> Packed Blender Images)
# =============================================================================

def tileable_value_noise(h, w, freq_y, freq_x, seed=0):
    rng = np.random.default_rng(seed)
    grid = rng.random((freq_y, freq_x), dtype=np.float32)
    ys = np.linspace(0, freq_y, h, endpoint=False, dtype=np.float32)
    xs = np.linspace(0, freq_x, w, endpoint=False, dtype=np.float32)
    yi = np.floor(ys).astype(np.int32)
    xi = np.floor(xs).astype(np.int32)
    yf = ys - yi
    xf = xs - xi
    # Smoothstep
    u = xf * xf * (3.0 - 2.0 * xf)
    v = yf * yf * (3.0 - 2.0 * yf)
    y0 = yi % freq_y
    y1 = (yi + 1) % freq_y
    x0 = xi % freq_x
    x1 = (xi + 1) % freq_x
    a = grid[np.ix_(y0, x0)]
    b = grid[np.ix_(y0, x1)]
    c = grid[np.ix_(y1, x0)]
    d = grid[np.ix_(y1, x1)]
    top = a + (b - a) * u[None, :]
    bot = c + (d - c) * u[None, :]
    return top + (bot - top) * v[:, None]


def tileable_fbm(h, w, base_fy, base_fx, octaves=4, seed=0, persistence=0.5):
    acc = np.zeros((h, w), dtype=np.float32)
    amp = 1.0
    total_amp = 0.0
    for o in range(octaves):
        fy = max(2, int(base_fy * (2 ** o)))
        fx = max(2, int(base_fx * (2 ** o)))
        acc += amp * tileable_value_noise(h, w, min(fy, h), min(fx, w), seed=seed + o * 97)
        total_amp += amp
        amp *= persistence
    return acc / max(total_amp, 1e-6)


def height_to_normal(height, strength=2.5):
    # Central finite differences with wrap-around tiling
    dx = (np.roll(height, -1, axis=1) - np.roll(height, 1, axis=1)) * 0.5 * strength
    dy = (np.roll(height, -1, axis=0) - np.roll(height, 1, axis=0)) * 0.5 * strength
    nx = -dx
    ny = -dy
    nz = np.ones_like(height, dtype=np.float32)
    norm = np.sqrt(nx * nx + ny * ny + nz * nz) + 1e-6
    rgba = np.ones((height.shape[0], height.shape[1], 4), dtype=np.float32)
    rgba[..., 0] = np.clip(0.5 * (nx / norm) + 0.5, 0.0, 1.0)
    rgba[..., 1] = np.clip(0.5 * (ny / norm) + 0.5, 0.0, 1.0)
    rgba[..., 2] = np.clip(0.5 * (nz / norm) + 0.5, 0.0, 1.0)
    return rgba


def gray_to_rgba(gray):
    g = np.clip(gray, 0.0, 1.0).astype(np.float32)
    rgba = np.ones((g.shape[0], g.shape[1], 4), dtype=np.float32)
    rgba[..., 0] = g
    rgba[..., 1] = g
    rgba[..., 2] = g
    return rgba


def mix_rgb(c0, c1, t):
    tt = np.clip(t, 0.0, 1.0)[..., None]
    out = np.ones((t.shape[0], t.shape[1], 4), dtype=np.float32)
    out[..., :3] = np.array(c0, dtype=np.float32) * (1.0 - tt) + np.array(c1, dtype=np.float32) * tt
    return out


def gen_walnut_textures(size=512, planks=6, dark=False, reddish=False, seed=11):
    """Rich antique walnut/mahogany woodgrain Albedo + Normal + Roughness."""
    h = w = size
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    u = xx / w
    v = yy / h

    # Plank seams along V
    plank_idx = np.floor(v * planks) if planks > 1 else np.zeros_like(v)
    plank_local_v = (v * planks) % 1.0 if planks > 1 else v
    rng = np.random.default_rng(seed + 500)
    plank_tone = rng.uniform(-0.08, 0.08, size=max(1, planks)).astype(np.float32)
    plank_shift = rng.uniform(0.0, 1.0, size=max(1, planks)).astype(np.float32)
    p_tone = plank_tone[plank_idx.astype(np.int32) % max(1, planks)]
    p_shift = plank_shift[plank_idx.astype(np.int32) % max(1, planks)]

    # Sweeping wood grain rings + fine longitudinal pores
    warp = tileable_fbm(h, w, 4, 2, octaves=4, seed=seed) * 0.22
    fine = tileable_fbm(h, w, 32, 6, octaves=3, seed=seed + 31)
    pores = tileable_fbm(h, w, 64, 16, octaves=2, seed=seed + 77)

    rings_arg = ((v + p_shift) * 14.0 + warp * 9.5 + np.sin(u * math.pi * 2.0) * 0.45) * math.pi
    rings = 0.5 + 0.5 * np.sin(rings_arg)
    rings = np.power(rings, 0.72)

    grain = np.clip(rings * 0.62 + fine * 0.28 + pores * 0.10 + p_tone, 0.0, 1.0)

    if reddish:
        # Lacquered Mahogany
        c_dark = (0.20, 0.075, 0.045)
        c_light = (0.48, 0.185, 0.105)
        r_min, r_max = 0.22, 0.36
    elif dark:
        # Dark archival walnut (pedestals / wainscot)
        c_dark = (0.14, 0.085, 0.052)
        c_light = (0.31, 0.195, 0.120)
        r_min, r_max = 0.38, 0.56
    else:
        # Rich executive banker-desk walnut (warm, luminous under lamp!)
        c_dark = (0.18, 0.11, 0.066)
        c_light = (0.40, 0.255, 0.155)
        r_min, r_max = 0.34, 0.54

    albedo = mix_rgb(c_dark, c_light, grain)

    # Darken & indent beveled plank seams if planks > 1
    height = grain * 0.6 + pores * 0.4
    if planks > 1:
        seam = np.minimum(plank_local_v, 1.0 - plank_local_v)
        seam_mask = np.clip(seam / 0.022, 0.0, 1.0)
        albedo[..., :3] *= (0.42 + 0.58 * seam_mask[..., None])
        height = height * seam_mask

    # Subtle dark pore streaks
    pore_dip = np.clip((pores - 0.65) * 2.4, 0.0, 1.0)
    albedo[..., :3] *= (1.0 - 0.18 * pore_dip[..., None])
    height -= pore_dip * 0.28

    rough = r_min + (1.0 - grain) * (r_max - r_min) + pore_dip * 0.14
    normal = height_to_normal(height, strength=2.6 if not reddish else 1.8)
    return albedo, normal, gray_to_rgba(rough)


def gen_brass_textures(size=256, hammered=False, bright=False, seed=21):
    """Directional brushed or hand-hammered aged brass Albedo + Normal + Roughness."""
    h = w = size
    # Fine horizontal directional brush streaks
    brush = tileable_fbm(h, w, 48, 4, octaves=3, seed=seed)
    patina = tileable_fbm(h, w, 6, 6, octaves=4, seed=seed + 19)
    micro = tileable_fbm(h, w, 24, 24, octaves=3, seed=seed + 53)

    if hammered:
        # Soft cellular dimpled hammer marks
        dimples = tileable_fbm(h, w, 14, 14, octaves=2, seed=seed + 83)
        height = np.power(dimples, 1.4) * 0.72 + brush * 0.18 + micro * 0.10
        norm_strength = 3.2
    else:
        height = brush * 0.55 + micro * 0.30 + patina * 0.15
        norm_strength = 1.9

    if bright:
        c_tarnish = (0.58, 0.44, 0.18)
        c_shine = (0.90, 0.76, 0.38)
        r_min, r_max = 0.18, 0.34
    else:
        c_tarnish = (0.42, 0.31, 0.13)
        c_shine = (0.82, 0.65, 0.29)
        r_min, r_max = 0.24, 0.48

    t = np.clip(patina * 0.65 + brush * 0.25 + height * 0.15, 0.0, 1.0)
    albedo = mix_rgb(c_tarnish, c_shine, t)
    rough = r_min + (1.0 - t) * (r_max - r_min) + (1.0 - brush) * 0.06
    normal = height_to_normal(height, strength=norm_strength)
    return albedo, normal, gray_to_rgba(rough)


def gen_cast_iron_textures(size=256, seed=31):
    """Sand-cast dark gunmetal iron with micro-pitted grain & edge sheen."""
    h = w = size
    pits = tileable_fbm(h, w, 20, 20, octaves=4, seed=seed)
    mottle = tileable_fbm(h, w, 6, 6, octaves=3, seed=seed + 13)
    albedo = mix_rgb((0.10, 0.11, 0.13), (0.24, 0.26, 0.30), pits * 0.5 + mottle * 0.5)
    rough = 0.44 + (1.0 - mottle) * 0.22 + (1.0 - pits) * 0.08
    normal = height_to_normal(pits * 0.7 + mottle * 0.3, strength=3.0)
    return albedo, normal, gray_to_rgba(rough)


def gen_wool_felt_textures(size=512, burgundy=False, seed=41):
    """Finely textured brushed wool-felt micro-fiber PBR (with subtle vintage wear/nap)
    or ribbed burgundy grosgrain ribbon."""
    h = w = size
    if burgundy:
        yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
        ribs = 0.5 + 0.5 * np.sin((yy / h) * 72.0 * math.pi * 2.0)
        weave = tileable_fbm(h, w, 16, 48, octaves=2, seed=seed)
        height = ribs * 0.72 + weave * 0.28
        albedo = mix_rgb((0.22, 0.045, 0.06), (0.38, 0.095, 0.12), height * 0.7 + 0.15)
        rough = 0.62 + (1.0 - ribs) * 0.16
        normal = height_to_normal(height, strength=2.4)
        return albedo, normal, gray_to_rgba(rough)

    # Fine brushed dark charcoal wool-felt micro-fiber nap + subtle antique dust/crease patina!
    nap_dir = tileable_fbm(h, w, 24, 96, octaves=4, seed=seed)
    micro_fuzz = tileable_fbm(h, w, 128, 128, octaves=3, seed=seed + 29)
    wear_mottle = tileable_fbm(h, w, 8, 8, octaves=4, seed=seed + 61)
    brush_sheen = tileable_fbm(h, w, 16, 48, octaves=3, seed=seed + 97)

    height = nap_dir * 0.42 + micro_fuzz * 0.36 + brush_sheen * 0.14 + wear_mottle * 0.08
    # Deep rich dark charcoal-obsidian felt (#0B0C0F -> #1C1E24) with fine brushed fiber & subtle vintage wear!
    tone = np.clip(height * 0.62 + wear_mottle * 0.38, 0.0, 1.0)
    albedo = mix_rgb((0.014, 0.015, 0.018), (0.040, 0.042, 0.048), tone)
    # Subtle vintage dust/handling wear along fiber peaks & creases
    dust = np.clip((wear_mottle - 0.60) * 2.2, 0.0, 1.0) * 0.22
    albedo[..., :3] = albedo[..., :3] * (1.0 - dust[..., None]) + np.array([0.082, 0.077, 0.070]) * dust[..., None]
    rough = np.clip(0.88 + (1.0 - nap_dir) * 0.07 + (1.0 - micro_fuzz) * 0.04, 0.86, 0.99)
    normal = height_to_normal(height, strength=3.8)
    return albedo, normal, gray_to_rgba(rough)


def gen_red_brick_textures(size=512, seed=51):
    """Multi-course 20th-century industrial running-bond red brick masonry PBR."""
    h = w = size
    rows = 16
    cols = 8
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    v = yy / h
    u = xx / w

    row_id = np.floor(v * rows).astype(np.int32)
    v_in = (v * rows) % 1.0
    u_shifted = (u * cols + (row_id % 2) * 0.5) % cols
    col_id = np.floor(u_shifted).astype(np.int32)
    u_in = u_shifted % 1.0

    # Mortar mask (recessed joints)
    mortar_v = 0.11
    mortar_u = 0.065
    is_brick = (
        (v_in > mortar_v * 0.5)
        & (v_in < 1.0 - mortar_v * 0.5)
        & (u_in > mortar_u * 0.5)
        & (u_in < 1.0 - mortar_u * 0.5)
    )

    # Smooth beveled brick edge falloff for lush mortar normal map
    dv = np.minimum(v_in, 1.0 - v_in) / (mortar_v * 0.95)
    du = np.minimum(u_in, 1.0 - u_in) / (mortar_u * 0.95)
    brick_edge = np.clip(np.minimum(dv, du), 0.0, 1.0)
    brick_profile = np.power(brick_edge, 0.55)

    # Per-brick kiln color & soot variation
    rng = np.random.default_rng(seed)
    brick_var = rng.uniform(0.0, 1.0, size=(rows, cols)).astype(np.float32)
    bv = brick_var[row_id % rows, col_id % cols]
    grit = tileable_fbm(h, w, 24, 24, octaves=4, seed=seed + 17)
    soot = tileable_fbm(h, w, 5, 5, octaves=3, seed=seed + 43)

    brick_col = mix_rgb((0.58, 0.21, 0.13), (0.86, 0.36, 0.22), np.clip(bv * 0.65 + grit * 0.35, 0, 1))
    # Subtle warm industrial kiln variation (keeps terracotta red crisp under moody chiaroscuro!)
    brick_col[..., :3] *= (0.84 + 0.20 * soot[..., None])

    mortar_col = mix_rgb((0.60, 0.56, 0.49), (0.74, 0.70, 0.62), grit)

    blend = np.clip((brick_profile - 0.35) / 0.35, 0.0, 1.0)[..., None]
    albedo = mortar_col * (1.0 - blend) + brick_col * blend
    albedo[..., 3] = 1.0

    height = brick_profile * 0.80 + grit * 0.20
    rough = 0.74 + (1.0 - grit) * 0.14 + (1.0 - brick_profile) * 0.08
    normal = height_to_normal(height, strength=4.6)
    return albedo, normal, gray_to_rgba(rough)


def gen_corrugated_slate_textures(size=256, seed=61):
    """Corrugated dark industrial zinc/slate factory roof PBR."""
    h = w = size
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    u = xx / w
    ribs = 0.5 + 0.5 * np.sin(u * 24.0 * math.pi * 2.0)
    weather = tileable_fbm(h, w, 8, 8, octaves=4, seed=seed)
    streaks = tileable_fbm(h, w, 4, 24, octaves=3, seed=seed + 23)
    albedo = mix_rgb((0.17, 0.19, 0.22), (0.31, 0.33, 0.37), ribs * 0.35 + weather * 0.45 + streaks * 0.2)
    height = ribs * 0.75 + weather * 0.25
    rough = 0.60 + (1.0 - weather) * 0.24
    normal = height_to_normal(height, strength=3.6)
    return albedo, normal, gray_to_rgba(rough)


def gen_limestone_textures(size=256, seed=71):
    """Weathered travertine / limestone masonry plinth PBR."""
    h = w = size
    stone = tileable_fbm(h, w, 12, 12, octaves=4, seed=seed)
    speck = tileable_fbm(h, w, 40, 40, octaves=2, seed=seed + 19)
    albedo = mix_rgb((0.50, 0.47, 0.42), (0.68, 0.64, 0.57), stone * 0.65 + speck * 0.35)
    rough = 0.78 + (1.0 - speck) * 0.15
    normal = height_to_normal(stone * 0.55 + speck * 0.45, strength=2.4)
    return albedo, normal, gray_to_rgba(rough)


def gen_crimson_wax_textures(size=256, seed=81):
    """Vivid poured scarlet-crimson cathedral candle wax with molten ripples & warm sheen."""
    h = w = size
    flow = tileable_fbm(h, w, 8, 12, octaves=4, seed=seed)
    fine = tileable_fbm(h, w, 24, 24, octaves=2, seed=seed + 11)
    albedo = mix_rgb((0.68, 0.12, 0.085), (0.94, 0.26, 0.17), flow * 0.70 + fine * 0.30)
    rough = 0.22 + (1.0 - flow) * 0.15
    normal = height_to_normal(flow * 0.7 + fine * 0.3, strength=1.9)
    return albedo, normal, gray_to_rgba(rough)


def gen_hazard_steel_textures(size=256, seed=91):
    """Weathered diagonal crimson & charcoal painted steel vault backplate PBR."""
    h = w = size
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    u = xx / w
    v = yy / h
    diag = (u - v) * 6.0
    stripe = (np.floor(diag) % 2 == 0).astype(np.float32)
    scuff = tileable_fbm(h, w, 10, 10, octaves=4, seed=seed)
    scratch = tileable_fbm(h, w, 32, 6, octaves=3, seed=seed + 27)

    red = mix_rgb((0.46, 0.08, 0.07), (0.64, 0.13, 0.11), scuff)
    dark = mix_rgb((0.08, 0.09, 0.11), (0.16, 0.17, 0.20), scuff)
    albedo = dark * (1.0 - stripe[..., None]) + red * stripe[..., None]
    # Subtle metallic edge scratches
    wear = np.clip((scratch - 0.72) * 3.2, 0.0, 1.0)[..., None]
    albedo[..., :3] = albedo[..., :3] * (1.0 - wear * 0.45) + np.array([0.45, 0.43, 0.40]) * (wear * 0.45)
    albedo[..., 3] = 1.0

    height = scuff * 0.45 + scratch * 0.35 + stripe * 0.20
    rough = 0.48 + (1.0 - scuff) * 0.24 - wear[..., 0] * 0.2
    normal = height_to_normal(height, strength=1.8)
    return albedo, normal, gray_to_rgba(rough)


def gen_bullion_gold_textures(size=256, seed=101):
    """Luminous brushed central-bank 24K cast gold bullion with crisp metallic specular sheen."""
    h = w = size
    brush = tileable_fbm(h, w, 40, 6, octaves=3, seed=seed)
    micro = tileable_fbm(h, w, 16, 16, octaves=3, seed=seed + 17)
    albedo = mix_rgb((0.88, 0.68, 0.20), (1.00, 0.90, 0.48), brush * 0.52 + micro * 0.48)
    rough = 0.15 + (1.0 - brush) * 0.13
    normal = height_to_normal(brush * 0.55 + micro * 0.45, strength=1.6)
    return albedo, normal, gray_to_rgba(rough)


def gen_brass_ruler_textures(w=128, h=512, seed=111):
    """Etched antique brass 0-100 vertical graduation ruler texture."""
    brush = tileable_fbm(h, w, 8, 40, octaves=3, seed=seed)
    patina = tileable_fbm(h, w, 10, 4, octaves=3, seed=seed + 19)
    albedo = mix_rgb((0.48, 0.36, 0.15), (0.82, 0.66, 0.31), brush * 0.55 + patina * 0.45)
    height = brush * 0.35 + 0.65

    # Etch 0..100 horizontal scale ticks from v=0.20 (0) to v=0.95 (100)
    # Note: in Blender image pixels, row 0 = bottom (v=0), row h-1 = top (v=1)
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    u = xx / w
    v = yy / h

    etch_mask = np.zeros((h, w), dtype=np.float32)
    for step in range(0, 101, 5):
        tv = 0.21 + (step / 100.0) * 0.74
        is_major = (step % 25 == 0)
        is_mid = (step % 10 == 0)
        thickness = 0.0055 if is_major else (0.0035 if is_mid else 0.0022)
        u_end = 0.76 if is_major else (0.56 if is_mid else 0.38)
        m = (np.abs(v - tv) < thickness) & (u >= 0.06) & (u <= u_end)
        etch_mask = np.maximum(etch_mask, m.astype(np.float32))

    # Border frame bevel lines
    border = (u < 0.05) | (u > 0.95) | (v < 0.02) | (v > 0.98)
    etch_mask = np.maximum(etch_mask, border.astype(np.float32) * 0.55)

    albedo[..., :3] = albedo[..., :3] * (1.0 - etch_mask[..., None] * 0.72) + np.array([0.11, 0.08, 0.04]) * (etch_mask[..., None] * 0.72)
    height -= etch_mask * 0.55
    rough = 0.28 + (1.0 - brush) * 0.16 + etch_mask * 0.38
    normal = height_to_normal(height, strength=2.6)
    return albedo, normal, gray_to_rgba(rough)


def gen_card_back_textures(w=256, h=384, seed=121):
    """Vintage crimson-leather archival card back with gold-leaf frame & emblem."""
    leather = tileable_fbm(h, w, 28, 20, octaves=4, seed=seed)
    mottle = tileable_fbm(h, w, 6, 4, octaves=3, seed=seed + 13)
    albedo = mix_rgb((0.20, 0.06, 0.058), (0.36, 0.115, 0.105), leather * 0.65 + mottle * 0.35)
    height = leather * 0.6 + 0.4

    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    u = xx / w
    v = yy / h

    # Double gold archival border + central compass medallion
    du = np.minimum(u, 1.0 - u)
    dv = np.minimum(v, 1.0 - v)
    d_edge = np.minimum(du * 1.0, dv * 1.5)
    gold_outer = (np.abs(d_edge - 0.065) < 0.011).astype(np.float32)
    gold_inner = (np.abs(d_edge - 0.10) < 0.006).astype(np.float32)

    cx = (u - 0.5) * 1.0
    cy = (v - 0.5) * 1.5
    rad = np.sqrt(cx * cx + cy * cy)
    ang = np.arctan2(cy, cx)
    ring1 = (np.abs(rad - 0.24) < 0.014).astype(np.float32)
    ring2 = (np.abs(rad - 0.18) < 0.008).astype(np.float32)
    star = ((rad < 0.18) & (np.abs(np.sin(ang * 4.0)) < 0.16)).astype(np.float32)
    gold = np.clip(gold_outer + gold_inner + ring1 + ring2 + star, 0.0, 1.0)

    albedo[..., :3] = albedo[..., :3] * (1.0 - gold[..., None]) + np.array([0.78, 0.61, 0.27]) * gold[..., None]
    height += gold * 0.32
    rough = 0.56 + (1.0 - leather) * 0.18 - gold * 0.28
    normal = height_to_normal(height, strength=2.4)
    return albedo, normal, gray_to_rgba(rough)


def gen_pocket_watch_dial(size=256):
    """Ivory enamel antique pocket-watch dial with minute ticks & blued-steel hands."""
    h = w = size
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    x = (xx / w) * 2.0 - 1.0
    y = (yy / h) * 2.0 - 1.0
    r = np.sqrt(x * x + y * y)
    a = np.arctan2(y, x)

    # Warm aged ivory porcelain with subtle radial vignette
    albedo = mix_rgb((0.92, 0.87, 0.76), (0.76, 0.69, 0.56), np.clip(r * 0.9, 0, 1))
    ink = np.zeros((h, w), dtype=np.float32)

    # Outer minute track ring
    ink = np.maximum(ink, (np.abs(r - 0.86) < 0.018).astype(np.float32))
    ink = np.maximum(ink, (np.abs(r - 0.78) < 0.010).astype(np.float32))
    # 12 hour markers
    for k in range(12):
        ta = (k / 12.0) * math.pi * 2.0
        da = np.abs(np.arctan2(np.sin(a - ta), np.cos(a - ta)))
        m = (da < 0.045) & (r > 0.60) & (r < 0.78)
        ink = np.maximum(ink, m.astype(np.float32))

    # Sub-seconds circle at bottom (y = -0.34)
    rs = np.sqrt(x * x + (y + 0.34) ** 2)
    ink = np.maximum(ink, (np.abs(rs - 0.19) < 0.012).astype(np.float32))

    # Elegant blued-steel clock hands (10:10)
    for hand_ang, hand_len, hand_w in [(2.45, 0.44, 0.028), (0.55, 0.66, 0.020)]:
        hx, hy = math.cos(hand_ang), math.sin(hand_ang)
        proj = x * hx + y * hy
        perp = np.abs(-x * hy + y * hx)
        hm = (proj > -0.08) & (proj < hand_len) & (perp < hand_w * (1.0 - 0.45 * np.clip(proj / hand_len, 0, 1)))
        ink = np.maximum(ink, hm.astype(np.float32))
    ink = np.maximum(ink, (r < 0.055).astype(np.float32))

    albedo[..., :3] = albedo[..., :3] * (1.0 - ink[..., None]) + np.array([0.08, 0.10, 0.14]) * ink[..., None]
    rough = np.full((h, w), 0.22, dtype=np.float32)
    normal = height_to_normal(1.0 - ink * 0.2, strength=0.8)
    return albedo, normal, gray_to_rgba(rough)


def gen_carved_mask_textures(size=1024, seed=131):
    """High-res 1024x1024 UV-registered Hand-Carved Aged Dark Walnut / Bog-Oak Hollow Wooden Mask PBR.
    Mapped cleanly across the front-only hollow wooden mask shell (u=0 left rim, u=0.5 nose center, u=1 right rim;
    v=0 chin rim, v=1 upper forehead brow rim) for 2x effective texture density!
    Bakes unmistakable open-grain walnut wood rings, overlapping carving gouge/chisel facets,
    branching hairline desiccation age cracks, worn raw-oak rim patina, and deep carved elderly features.
    """
    h = w = size
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    u = xx / w
    v = yy / h

    # 1. Authentic Flowing Aged Walnut / Oak Woodgrain + Open Longitudinal Pores
    warp_macro = tileable_fbm(h, w, 5, 4, octaves=4, seed=seed) * 0.28
    warp_knot = np.exp(-((((u - 0.22) / 0.11) ** 2) + (((v - 0.34) / 0.14) ** 2))) * 0.32
    grain_coord = (u * 26.0 + warp_macro * 11.5 + warp_knot * 4.5 + np.sin(v * math.pi * 2.0) * 0.35) * math.pi
    rings = np.power(0.5 + 0.5 * np.sin(grain_coord), 0.78)
    long_fibers = tileable_fbm(h, w, 10, 128, octaves=4, seed=seed + 19)
    open_pores = tileable_fbm(h, w, 24, 192, octaves=3, seed=seed + 37)
    pore_grooves = np.clip((open_pores - 0.62) * 3.1, 0.0, 1.0)

    # 2. Visible Hand-Carving Gouge / Chisel Scallop Facets (overlapping curved adze/knife strokes!)
    chisel_a = tileable_fbm(h, w, 26, 18, octaves=3, seed=seed + 53)
    chisel_b = tileable_fbm(h, w, 48, 32, octaves=2, seed=seed + 79)
    # Quantized faceted scoop ridges characteristic of real hand-carved wooden masks
    gouge_wave = np.abs(np.sin((u * 18.0 + chisel_a * 4.5) * math.pi) * np.sin((v * 22.0 + chisel_b * 3.8) * math.pi))
    gouge_facets = np.power(gouge_wave, 0.65)

    wood_patina = np.clip(rings * 0.42 + long_fibers * 0.34 + gouge_facets * 0.24 - pore_grooves * 0.20, 0.0, 1.0)

    # Unmistakable Rich Aged Dark Walnut / Weathered Carved Oak Palette (NOT pale ivory or plastic!)
    c_crevice = (0.042, 0.026, 0.015)
    c_dark_walnut = (0.145, 0.092, 0.052)
    c_aged_oak = (0.345, 0.232, 0.136)
    c_worn_ridge = (0.545, 0.395, 0.245)

    albedo = mix_rgb(c_dark_walnut, c_aged_oak, np.power(wood_patina, 0.88))
    albedo[..., :3] *= (1.0 - pore_grooves[..., None] * 0.34)
    height = wood_patina * 0.44 + gouge_facets * 0.26 - pore_grooves * 0.22 + 0.42

    du = np.abs(u - 0.5)

    # 3. Sculpted Elderly Financial Oligarch Facial Crevice AO (matching front-only hollow mask UV!)
    #    Eyes sit around du = 0.175, v = 0.655!
    eye_d = np.sqrt(((du - 0.175) / 0.115) ** 2 + ((v - 0.655) / 0.068) ** 2)
    eye_rim_shadow = np.clip(1.0 - eye_d, 0.0, 1.0) ** 1.15

    # Glabella vertical "11" frown cuts + horizontal carved forehead wrinkles
    frown_11 = np.exp(-(((du - 0.042) / 0.018) ** 2)) * np.exp(-(((v - 0.745) / 0.060) ** 2))
    frown_mid = np.exp(-((du / 0.014) ** 2)) * np.exp(-(((v - 0.728) / 0.045) ** 2)) * 0.75
    brow_under = np.exp(-(((v - 0.702) / 0.020) ** 2)) * np.exp(-((du / 0.30) ** 2)) * 0.82
    forehead_lines = np.zeros_like(u)
    for fv, amp in [(0.818, 0.85), (0.868, 0.72), (0.915, 0.55)]:
        arch_v = fv - 0.014 * np.cos(du * 9.0)
        line = np.exp(-(((v - arch_v) / 0.0085) ** 2)) * np.exp(-((du / 0.34) ** 2))
        forehead_lines = np.maximum(forehead_lines, line * amp)

    # Radial crow's-feet gouges at outer eye corners
    cf_du = du - 0.275
    cf_dv = v - 0.655
    crows_feet = (
        np.exp(-((cf_du / 0.095) ** 2)) *
        np.exp(-((cf_dv / 0.042) ** 2)) *
        (0.5 + 0.5 * np.sin((cf_dv / (np.abs(cf_du) + 0.032)) * 5.2)) *
        (du > 0.245).astype(np.float32) * 0.72
    )

    # Deep diagonal carved nasolabial folds sweeping past grim mouth
    nl_u = 0.082 + np.clip((0.49 - v) / 0.30, 0.0, 1.2) * 0.165
    nl_mask = (
        np.exp(-(((du - nl_u) / 0.024) ** 2)) *
        np.clip((v - 0.14) / 0.06, 0.0, 1.0) *
        np.clip((0.51 - v) / 0.05, 0.0, 1.0)
    )

    # Hollowed angular sub-cheekbone carved facets
    cheek_hollow = (
        np.exp(-(((du - 0.345) / 0.115) ** 2)) *
        np.exp(-(((v - 0.365) / 0.115) ** 2)) * 0.78
    )

    # Stern grimly downturned carved mouth slit + under-nose & chin crease
    mouth_v = 0.248 - 0.032 * np.clip(du / 0.20, 0.0, 1.15) ** 1.8
    mouth_slit = np.exp(-(((v - mouth_v) / 0.0095) ** 2)) * np.exp(-((du / 0.21) ** 4))
    chin_crease = np.exp(-(((v - 0.162) / 0.012) ** 2)) * np.exp(-((du / 0.145) ** 2)) * 0.70
    under_nose = np.exp(-(((v - 0.415) / 0.014) ** 2)) * np.exp(-((du / 0.105) ** 2)) * 0.80
    nose_sides = (
        np.exp(-(((du - 0.076) / 0.024) ** 2)) *
        np.clip((v - 0.43) / 0.05, 0.0, 1.0) *
        np.clip((0.70 - v) / 0.05, 0.0, 1.0) * 0.62
    )

    # 4. Branching Hairline Wood-Splitting Age Cracks (unmistakable aged hand-carved hardwood!)
    crack_jitter = (tileable_fbm(h, w, 16, 16, octaves=3, seed=seed + 111) - 0.5) * 0.026
    # Crack A: Deep vertical desiccation split descending from upper-left forehead rim toward left brow!
    c1_u = 0.345 + (0.98 - v) * 0.065 + crack_jitter * 0.9
    crack1 = np.exp(-(((u - c1_u) / 0.0042) ** 2)) * np.clip((v - 0.70) / 0.05, 0.0, 1.0)
    # Fork branch off Crack A
    c1b_u = 0.352 + (0.86 - v) * (-0.18) + crack_jitter * 0.7
    crack1b = np.exp(-(((u - c1b_u) / 0.0030) ** 2)) * np.clip((v - 0.76) / 0.03, 0.0, 1.0) * np.clip((0.89 - v) / 0.03, 0.0, 1.0) * 0.75
    # Crack B: Diagonal check-split along right cheekbone rim!
    c2_v = 0.565 - (u - 0.76) * 0.24 + crack_jitter * 0.8
    crack2 = np.exp(-(((v - c2_v) / 0.0038) ** 2)) * np.clip((u - 0.74) / 0.04, 0.0, 1.0) * np.clip((0.97 - u) / 0.03, 0.0, 1.0)
    # Crack C: Fine vertical wood-grain split along left lower cheek
    c3_u = 0.165 + crack_jitter * 0.65
    crack3 = np.exp(-(((u - c3_u) / 0.0032) ** 2)) * np.clip((v - 0.22) / 0.05, 0.0, 1.0) * np.clip((0.49 - v) / 0.05, 0.0, 1.0) * 0.85
    # Crack D: Short age split rising from bottom chin edge
    c4_u = 0.575 + (v - 0.02) * 0.09 + crack_jitter * 0.55
    crack4 = np.exp(-(((u - c4_u) / 0.0034) ** 2)) * np.clip((0.155 - v) / 0.04, 0.0, 1.0) * 0.85
    cracks = np.clip(crack1 + crack1b + crack2 + crack3 + crack4, 0.0, 1.0)

    # 5. Burnished Worn Carved-Oak Highlight Ridges + Raw Beveled Rim Edge Patina!
    nose_ridge = np.exp(-((du / 0.042) ** 2)) * np.clip((v - 0.43) / 0.05, 0.0, 1.0) * np.clip((0.71 - v) / 0.05, 0.0, 1.0)
    cheek_ridge = np.exp(-(((du - 0.305) / 0.095) ** 2)) * np.exp(-(((v - 0.535) / 0.042) ** 2))
    brow_ridge = np.exp(-(((v - 0.735) / 0.026) ** 2)) * np.exp(-(((du - 0.205) / 0.155) ** 2))
    chin_ridge = np.exp(-(((v - 0.105) / 0.046) ** 2)) * np.exp(-((du / 0.165) ** 2))
    # Subtle lighter worn wood along the very outer perimeter & carved bevel edges so rim volume POPS!
    edge_band = np.clip(1.0 - np.minimum(np.minimum(u, 1.0 - u), np.minimum(v, 1.0 - v)) / 0.055, 0.0, 1.0)
    ridge_hi = np.clip(nose_ridge * 0.88 + cheek_ridge * 0.82 + brow_ridge * 0.78 + chin_ridge * 0.65 + edge_band * 0.72, 0.0, 1.0)

    crevice_ao = np.clip(
        eye_rim_shadow * 0.88
        + brow_under * 0.82
        + frown_11 * 0.98
        + frown_mid * 0.70
        + forehead_lines * 0.82
        + crows_feet * 0.68
        + nl_mask * 0.96
        + cheek_hollow * 0.68
        + mouth_slit * 1.05
        + chin_crease * 0.68
        + under_nose * 0.80
        + nose_sides
        + cracks * 1.15,
        0.0,
        1.0,
    )

    albedo = mix_rgb(albedo[..., :3], c_worn_ridge, ridge_hi * 0.42)
    albedo[..., :3] = (
        albedo[..., :3] * (1.0 - crevice_ao[..., None] * 0.86)
        + np.array(c_crevice, dtype=np.float32) * (crevice_ao[..., None] * 0.86)
    )
    albedo[..., :3] = np.clip(albedo[..., :3], 0.0, 1.0)
    albedo[..., 3] = 1.0

    height = height + ridge_hi * 0.24 - crevice_ao * 0.78 - cracks * 0.92
    # Hand-rubbed dry ancient carved hardwood (matte walnut/oak, ZERO plastic/varnish glare!)
    rough = np.clip(0.66 + crevice_ao * 0.28 + cracks * 0.18 - ridge_hi * 0.12 + (1.0 - wood_patina) * 0.10, 0.54, 0.97)
    normal = height_to_normal(height, strength=5.8)
    return albedo, normal, gray_to_rgba(rough)


def gen_trenchcoat_wool_textures(size=512, seed=141):
    """Heavy tailored dark charcoal-obsidian gabardine/wool herringbone twill PBR."""
    h = w = size
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    u = xx / w
    v = yy / h

    # Fine diagonal gabardine twill weave
    twill = 0.5 + 0.5 * np.sin((u * 96.0 + v * 96.0) * math.pi * 2.0)
    cross = 0.5 + 0.5 * np.sin((u * 96.0 - v * 96.0) * math.pi * 2.0)
    weave = twill * 0.68 + cross * 0.32
    nap = tileable_fbm(h, w, 24, 24, octaves=4, seed=seed)
    mottle = tileable_fbm(h, w, 6, 6, octaves=3, seed=seed + 23)

    height = weave * 0.36 + nap * 0.46 + mottle * 0.18
    albedo = mix_rgb((0.042, 0.046, 0.055), (0.108, 0.115, 0.132), height * 0.65 + mottle * 0.35)
    rough = np.clip(0.87 + (1.0 - nap) * 0.10, 0.84, 0.98)
    normal = height_to_normal(height, strength=2.4)
    return albedo, normal, gray_to_rgba(rough)


def gen_black_leather_textures(size=512, seed=151):
    """Supple fine-grained black calfskin dress-glove leather PBR with subtle specular grain."""
    h = w = size
    pebble = tileable_fbm(h, w, 40, 40, octaves=4, seed=seed)
    creases = tileable_fbm(h, w, 10, 18, octaves=3, seed=seed + 31)
    sheen = tileable_fbm(h, w, 5, 5, octaves=2, seed=seed + 71)

    # Sharp leather micro-pebble grain + soft fold ripples
    grain_cells = np.power(pebble, 1.35)
    height = grain_cells * 0.58 + creases * 0.32 + sheen * 0.10
    albedo = mix_rgb((0.032, 0.035, 0.042), (0.098, 0.104, 0.118), height * 0.65 + sheen * 0.35)
    # Supple satin leather sheen catches banker-lamp highlights cleanly on knuckles!
    rough = np.clip(0.28 + (1.0 - grain_cells) * 0.22 + (1.0 - sheen) * 0.08, 0.24, 0.56)
    normal = height_to_normal(height, strength=2.8)
    return albedo, normal, gray_to_rgba(rough)


def gen_obsidian_ribbon_textures(size=512, seed=161):
    """Aged subtly frayed dark charcoal-obsidian ribbed grosgrain silk hatband PBR."""
    h = w = size
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    u = xx / w
    v = yy / h
    ribs = 0.5 + 0.5 * np.sin(v * 92.0 * math.pi * 2.0)
    weave = tileable_fbm(h, w, 24, 64, octaves=3, seed=seed)
    age_fade = tileable_fbm(h, w, 6, 12, octaves=3, seed=seed + 37)
    # Subtle vintage edge-fraying along top & bottom ribbon hems
    edge_dist = np.minimum(v, 1.0 - v)
    fray_noise = tileable_fbm(h, w, 12, 96, octaves=3, seed=seed + 71)
    fray_mask = np.clip((0.085 - edge_dist) / 0.085, 0.0, 1.0) * np.clip((fray_noise - 0.35) * 1.9, 0.0, 1.0)

    height = ribs * 0.68 + weave * 0.24 + fray_mask * 0.14
    albedo = mix_rgb((0.008, 0.009, 0.012), (0.028, 0.030, 0.035), height * 0.65 + age_fade * 0.35)
    # Subtle dusty worn silk highlight on frayed borders
    albedo[..., :3] = albedo[..., :3] * (1.0 - fray_mask[..., None] * 0.38) + np.array([0.068, 0.064, 0.058]) * (fray_mask[..., None] * 0.38)
    rough = np.clip(0.48 + (1.0 - ribs) * 0.22 + fray_mask * 0.26, 0.44, 0.96)
    normal = height_to_normal(height, strength=2.8)
    return albedo, normal, gray_to_rgba(rough)


def gen_desk_leather_textures(size=512, seed=171):
    """Deep executive espresso-obsidian stitched banker's desk leather inlay PBR with gold-tooled border."""
    h = w = size
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    u = xx / w
    v = yy / h

    pebble = tileable_fbm(h, w, 72, 72, octaves=4, seed=seed)
    mottle = tileable_fbm(h, w, 6, 6, octaves=3, seed=seed + 23)
    wear = tileable_fbm(h, w, 12, 12, octaves=3, seed=seed + 61)
    grain = np.power(pebble, 1.30)

    # Rich antique espresso-charcoal executive leather (warm dark patina catching lamp glow!)
    albedo = mix_rgb((0.068, 0.048, 0.036), (0.142, 0.102, 0.075), grain * 0.45 + mottle * 0.40 + wear * 0.15)
    # Keep normal map crisp fine leather pebble + stitch/tooling (no low-freq wavy blotches on flat desktop!)
    height = grain * 0.72 + 0.28

    # Recessed stitched edge seam + subtle antique-bronze blind-tooled double border around desk pad
    du = np.minimum(u, 1.0 - u)
    dv = np.minimum(v, 1.0 - v)
    d_edge = np.minimum(du * 1.65, dv)

    # Fine dashed stitch line near outer pad edge (d_edge ~ 0.026)
    stitch_band = (np.abs(d_edge - 0.026) < 0.0045).astype(np.float32)
    dash_u = (np.sin(u * 140.0 * math.pi * 2.0) > 0.15).astype(np.float32)
    dash_v = (np.sin(v * 86.0 * math.pi * 2.0) > 0.15).astype(np.float32)
    stitch = stitch_band * np.where(du * 1.65 < dv, dash_v, dash_u)

    # Subtle recessed blind-tooled antique-bronze hairline rule (d_edge ~ 0.048 and 0.060)
    tooled = np.clip(
        (np.abs(d_edge - 0.048) < 0.0030).astype(np.float32)
        + (np.abs(d_edge - 0.060) < 0.0018).astype(np.float32) * 0.7,
        0.0,
        1.0,
    )

    # Subtle darkened vignette toward corners
    rad_v = np.sqrt(((u - 0.5) * 1.15) ** 2 + ((v - 0.5) * 1.15) ** 2)
    vig = np.clip(1.0 - rad_v * 0.48, 0.55, 1.0)
    albedo[..., :3] *= vig[..., None]
    albedo[..., :3] = albedo[..., :3] * (1.0 - stitch[..., None] * 0.55) + np.array([0.28, 0.21, 0.14]) * (stitch[..., None] * 0.55)
    albedo[..., :3] = albedo[..., :3] * (1.0 - tooled[..., None] * 0.60) + np.array([0.48, 0.36, 0.17]) * (tooled[..., None] * 0.60)
    albedo[..., 3] = 1.0

    height = height + stitch * 0.28 - tooled * 0.34
    rough = np.clip(0.68 + (1.0 - grain) * 0.18 + (1.0 - wear) * 0.06 - tooled * 0.30, 0.30, 0.92)
    normal = height_to_normal(height, strength=2.2)
    return albedo, normal, gray_to_rgba(rough)


def gen_obsidian_stele_textures(size=256, seed=181):
    """Hand-honed dark slate-obsidian stone with subtle mineral grain for Trinity stele."""
    h = w = size
    vein = tileable_fbm(h, w, 10, 10, octaves=4, seed=seed)
    speck = tileable_fbm(h, w, 36, 36, octaves=3, seed=seed + 29)
    albedo = mix_rgb((0.055, 0.060, 0.072), (0.145, 0.155, 0.175), vein * 0.60 + speck * 0.40)
    rough = np.clip(0.36 + (1.0 - speck) * 0.24 + (1.0 - vein) * 0.12, 0.32, 0.74)
    normal = height_to_normal(vein * 0.55 + speck * 0.45, strength=2.4)
    return albedo, normal, gray_to_rgba(rough)


def gen_ebony_wall_textures(size=256, seed=191):
    """Rich dark executive mahogany/walnut architectural wall paneling PBR."""
    h = w = size
    grain = tileable_fbm(h, w, 24, 6, octaves=4, seed=seed)
    mottle = tileable_fbm(h, w, 6, 6, octaves=3, seed=seed + 23)
    albedo = mix_rgb((0.052, 0.034, 0.024), (0.135, 0.088, 0.056), grain * 0.65 + mottle * 0.35)
    rough = np.clip(0.62 + (1.0 - grain) * 0.22, 0.55, 0.88)
    normal = height_to_normal(grain * 0.7 + mottle * 0.3, strength=2.2)
    return albedo, normal, gray_to_rgba(rough)


def gen_window_twilight_textures(w=1024, h=512, seed=201):
    """Panoramic Progressive Edge-Brightening ('越往两边越亮') Executive Bank Office Window Glass PBR.
    u=0.5 is dead-center directly behind the Enemy's head (pitch-dark obsidian night so the wooden mask
    silhouette dominates cleanly); moving outward toward BOTH left (u->0) & right (u->1) progressively
    brightens into misty cool Buenos Aires evening twilight / moonlight with subtle frosted glass rain
    streaks & distant neoclassical skyline haze near the sill!
    """
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    u = xx / w
    v = yy / h  # v=0 bottom sill, v=1 upper arched fanlight

    du = np.abs(u - 0.5)  # 0 at center, 0.5 at left/right far edges
    # Smooth S-curve edge-brightening: pitch-dark behind enemy (du < 0.10) -> glowing luminous outer bays!
    edge_t = np.clip((du - 0.095) / 0.385, 0.0, 1.0)
    edge_lum = edge_t * edge_t * (3.0 - 2.0 * edge_t)
    # Extra luminous boost near the far outer left & right bays (du > 0.28)
    outer_boost = np.clip((du - 0.26) / 0.24, 0.0, 1.0) ** 1.35 * 0.42
    horiz_power = np.clip(edge_lum * 0.85 + outer_boost, 0.0, 1.25)

    # Atmospheric mist clouds + delicate vertical evening rain/glass patina
    clouds = tileable_fbm(h, w, 6, 12, octaves=4, seed=seed)
    mist = tileable_fbm(h, w, 12, 24, octaves=3, seed=seed + 31)
    rain_streaks = tileable_fbm(h, w, 6, 96, octaves=2, seed=seed + 67)

    # Vertical twilight ramp: warm misty horizon glow low (v~0.18), cool luminous moonlit silver-blue high (v~0.75)
    sky_top = np.array([0.26, 0.39, 0.56], dtype=np.float32)
    sky_mid = np.array([0.44, 0.58, 0.74], dtype=np.float32)
    sky_low = np.array([0.52, 0.56, 0.62], dtype=np.float32)

    t_low = np.clip(v / 0.45, 0.0, 1.0)[..., None]
    t_hi = np.clip((v - 0.45) / 0.55, 0.0, 1.0)[..., None]
    sky_col = sky_low * (1.0 - t_low) + sky_mid * t_low
    sky_col = sky_col * (1.0 - t_hi) + sky_top * t_hi

    # Soft moonlit cloud glow & subtle silver haze near outer arched upper windows
    cloud_glow = (0.78 + 0.34 * clouds + 0.14 * mist)
    # Soft atmospheric evening mist veil low near the sill (no harsh wavy cutout!)
    sill_haze = 0.72 + 0.28 * np.clip((v - 0.06) / 0.22, 0.0, 1.0)
    # Subtle warm amber distant Buenos Aires streetlamp mist glow right along the outer lower panes!
    city_glow = np.exp(-(((v - 0.14) / 0.12) ** 2)) * np.clip((du - 0.16) / 0.30, 0.0, 1.0)

    rgb = sky_col * cloud_glow[..., None] * sill_haze[..., None] * horiz_power[..., None]
    rgb += np.array([0.42, 0.32, 0.18], dtype=np.float32) * (city_glow * 0.28)[..., None]
    # Pitch-dark obsidian night in center bay directly behind Enemy mask/hat!
    center_base = np.array([0.002, 0.003, 0.005], dtype=np.float32)
    rgb = np.maximum(rgb, center_base)

    # Subtle frosted window glass texture
    rgb *= (0.94 + 0.08 * rain_streaks[..., None])
    albedo = np.ones((h, w, 4), dtype=np.float32)
    albedo[..., :3] = np.clip(rgb, 0.0, 1.0)

    # Keep center window bay ultra-matte (0.95) so head rim lights NEVER cause gray glare behind Enemy!
    center_matte = np.clip(1.0 - (du - 0.08) / 0.10, 0.0, 1.0)
    rough = np.clip(0.24 + (1.0 - rain_streaks) * 0.14 + center_matte * 0.72, 0.18, 0.97)
    normal = height_to_normal(rain_streaks * 0.65 + mist * 0.35, strength=0.65)
    return albedo, normal, gray_to_rgba(rough)


def gen_office_bookshelf_textures(size=512, seed=211):
    """Archival Central-Bank leather-bound ledger & folio spine rows PBR for flanking bookshelves."""
    h = w = size
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    u = xx / w
    v = yy / h

    n_books = 18
    book_id = np.floor(u * n_books).astype(np.int32)
    u_in = (u * n_books) % 1.0

    rng = np.random.default_rng(seed)
    palette = np.array([
        [0.24, 0.075, 0.068],  # Crimson ledger leather
        [0.08, 0.145, 0.125],  # Central-bank emerald
        [0.085, 0.115, 0.195], # Prussian navy folio
        [0.28, 0.195, 0.115],  # Aged calfskin brown
        [0.16, 0.135, 0.110],  # Dark walnut binding
        [0.36, 0.285, 0.185],  # Vellum archive
    ], dtype=np.float32)
    b_cols = palette[rng.integers(0, len(palette), size=n_books)]
    b_var = rng.uniform(0.84, 1.16, size=n_books).astype(np.float32)

    leather = tileable_fbm(h, w, 32, 32, octaves=3, seed=seed + 17)
    albedo = np.ones((h, w, 4), dtype=np.float32)
    albedo[..., :3] = b_cols[book_id % n_books] * b_var[book_id % n_books][..., None] * (0.82 + 0.32 * leather[..., None])

    # Rounded vertical book spine shading & dark crevices between volumes
    spine_round = np.sin(np.clip(u_in, 0.0, 1.0) * math.pi)
    seam = np.clip(np.minimum(u_in, 1.0 - u_in) / 0.08, 0.0, 1.0)
    albedo[..., :3] *= (0.36 + 0.64 * spine_round[..., None]) * (0.28 + 0.72 * seam[..., None])

    # Antique gold-leaf horizontal spine hub ribs & title patches
    gold_ribs = np.zeros((h, w), dtype=np.float32)
    for rv in (0.14, 0.24, 0.74, 0.84):
        gold_ribs = np.maximum(gold_ribs, (np.abs(v - rv) < 0.014).astype(np.float32))
    gold_mask = gold_ribs * seam
    albedo[..., :3] = albedo[..., :3] * (1.0 - gold_mask[..., None] * 0.78) + np.array([0.76, 0.59, 0.26]) * (gold_mask[..., None] * 0.78)
    albedo[..., :3] = np.clip(albedo[..., :3], 0.0, 1.0)

    height = spine_round * 0.68 + gold_mask * 0.22 + leather * 0.10
    rough = np.clip(0.58 + (1.0 - leather) * 0.22 - gold_mask * 0.30, 0.24, 0.88)
    normal = height_to_normal(height, strength=3.0)
    return albedo, normal, gray_to_rgba(rough)


def gen_office_drape_textures(size=256, seed=221):
    """Heavy woven executive Prussian-emerald velvet curtain drapery PBR."""
    h = w = size
    weave = tileable_fbm(h, w, 48, 24, octaves=3, seed=seed)
    nap = tileable_fbm(h, w, 12, 12, octaves=3, seed=seed + 19)
    albedo = mix_rgb((0.048, 0.082, 0.074), (0.118, 0.185, 0.162), weave * 0.55 + nap * 0.45)
    rough = np.clip(0.76 + (1.0 - nap) * 0.18, 0.72, 0.96)
    normal = height_to_normal(weave * 0.65 + nap * 0.35, strength=2.2)
    return albedo, normal, gray_to_rgba(rough)


# Precompute shared PBR texture arrays ONCE in RAM (super fast across all 12 scenes!)
print("Synthesizing procedural PBR texture maps (Albedo + Normal + Roughness)...")
_t0 = time.time()
TEX_CACHE = {
    "walnut_desk": gen_walnut_textures(512, planks=8, dark=False, seed=11),
    "walnut_panel": gen_walnut_textures(256, planks=1, dark=True, seed=15),
    "mahogany": gen_walnut_textures(256, planks=1, dark=False, reddish=True, seed=19),
    "desk_leather": gen_desk_leather_textures(512, seed=171),
    "obsidian_stele": gen_obsidian_stele_textures(256, seed=181),
    "ebony_wall": gen_ebony_wall_textures(256, seed=191),
    "window_twilight": gen_window_twilight_textures(1024, 512, seed=201),
    "office_books": gen_office_bookshelf_textures(512, seed=211),
    "office_drape": gen_office_drape_textures(256, seed=221),
    "brushed_brass": gen_brass_textures(256, hammered=False, bright=False, seed=21),
    "bright_brass": gen_brass_textures(256, hammered=False, bright=True, seed=25),
    "hammered_brass": gen_brass_textures(256, hammered=True, bright=False, seed=29),
    "cast_iron": gen_cast_iron_textures(256, seed=31),
    "wool_felt": gen_wool_felt_textures(512, burgundy=False, seed=41),
    "grosgrain": gen_wool_felt_textures(256, burgundy=True, seed=45),
    "obsidian_ribbon": gen_obsidian_ribbon_textures(512, seed=161),
    "carved_mask": gen_carved_mask_textures(1024, seed=131),
    "trenchcoat_wool": gen_trenchcoat_wool_textures(512, seed=141),
    "black_leather": gen_black_leather_textures(512, seed=151),
    "red_brick": gen_red_brick_textures(512, seed=51),
    "corrugated_slate": gen_corrugated_slate_textures(256, seed=61),
    "limestone": gen_limestone_textures(256, seed=71),
    "crimson_wax": gen_crimson_wax_textures(256, seed=81),
    "hazard_steel": gen_hazard_steel_textures(256, seed=91),
    "bullion_gold": gen_bullion_gold_textures(256, seed=101),
    "brass_ruler": gen_brass_ruler_textures(128, 512, seed=111),
    "card_back": gen_card_back_textures(256, 384, seed=121),
    "watch_dial": gen_pocket_watch_dial(256),
}
print(f"Synthesized {len(TEX_CACHE)} PBR texture sets in {time.time() - _t0:.2f}s.")


# =============================================================================
# Blender Scene / Material / Mesh Utilities
# =============================================================================

def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    # Remove any lingering data blocks
    for block in (bpy.data.meshes, bpy.data.materials, bpy.data.images, bpy.data.objects):
        for item in list(block):
            block.remove(item)


def pack_image(name, rgba, colorspace="sRGB"):
    h, w, _ = rgba.shape
    img = bpy.data.images.new(name=name, width=w, height=h, alpha=True)
    img.colorspace_settings.name = colorspace
    img.pixels.foreach_set(np.ascontiguousarray(rgba, dtype=np.float32).ravel())
    img.pack()
    return img


def make_pbr_mat(
    name,
    tex_key=None,
    base_color=None,
    metallic=0.0,
    roughness=0.5,
    normal_strength=0.9,
    emission=None,
    emission_strength=0.0,
    emissive_from_albedo=False,
    alpha=1.0,
    double_sided=False,
    coat_weight=0.0,
    specular_ior=None,
):
    mat = bpy.data.materials.new(name=name)
    if mat.node_tree is None:
        mat.use_nodes = True
    mat.use_backface_culling = not double_sided
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Metallic"].default_value = float(metallic)
    bsdf.inputs["Roughness"].default_value = float(roughness)
    bsdf.inputs["Alpha"].default_value = float(alpha)
    if "Coat Weight" in bsdf.inputs and coat_weight > 0:
        bsdf.inputs["Coat Weight"].default_value = float(coat_weight)
    if specular_ior is not None and "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = float(specular_ior)

    if base_color is not None:
        # Convert sRGB hex/tuple into linear RGB for Blender BSDF scalar input
        def s2l(c):
            return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4

        bsdf.inputs["Base Color"].default_value = (s2l(base_color[0]), s2l(base_color[1]), s2l(base_color[2]), 1.0)

    if emission is not None and emission_strength > 0:
        def s2l(c):
            return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4

        bsdf.inputs["Emission Color"].default_value = (s2l(emission[0]), s2l(emission[1]), s2l(emission[2]), 1.0)
        bsdf.inputs["Emission Strength"].default_value = float(emission_strength)

    if tex_key is not None:
        albedo_arr, normal_arr, rough_arr = TEX_CACHE[tex_key]
        img_bc = pack_image(f"{name}_bc", albedo_arr, "sRGB")
        img_nm = pack_image(f"{name}_nm", normal_arr, "Non-Color")
        img_rg = pack_image(f"{name}_rg", rough_arr, "Non-Color")

        t_bc = nt.nodes.new("ShaderNodeTexImage")
        t_bc.image = img_bc
        nt.links.new(t_bc.outputs["Color"], bsdf.inputs["Base Color"])
        if emissive_from_albedo and emission_strength > 0:
            nt.links.new(t_bc.outputs["Color"], bsdf.inputs["Emission Color"])
            bsdf.inputs["Emission Strength"].default_value = float(emission_strength)

        t_rg = nt.nodes.new("ShaderNodeTexImage")
        t_rg.image = img_rg
        nt.links.new(t_rg.outputs["Color"], bsdf.inputs["Roughness"])

        t_nm = nt.nodes.new("ShaderNodeTexImage")
        t_nm.image = img_nm
        nmap = nt.nodes.new("ShaderNodeNormalMap")
        nmap.inputs["Strength"].default_value = float(normal_strength)
        nt.links.new(t_nm.outputs["Color"], nmap.inputs["Color"])
        nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])

    return mat


def apply_box_uv(bm, scale=1.0):
    """Triplanar box-projection UV unwrap directly in bmesh for seamless PBR wrapping."""
    uv_layer = bm.loops.layers.uv.verify()
    for f in bm.faces:
        n = f.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for loop in f.loops:
            co = loop.vert.co
            if az >= ax and az >= ay:
                u, v = co.x * scale, co.y * scale
            elif ax >= ay and ax >= az:
                u, v = co.y * scale, co.z * scale
            else:
                u, v = co.x * scale, co.z * scale
            loop[uv_layer].uv = (u, v)


def set_smooth(bm, smooth=True):
    for f in bm.faces:
        f.smooth = smooth


def finalize_bm(
    bm,
    name,
    mat=None,
    parent=None,
    loc=(0, 0, 0),
    rot=(0, 0, 0),
    uv_scale=1.0,
    auto_uv=True,
    smooth=False,
    subsurf=0,
    recalc_normals=True,
    desired_normal_gltf=None,
):
    if desired_normal_gltf is not None:
        bm.normal_update()
        target = gvec(*desired_normal_gltf).normalized()
        for f in bm.faces:
            if f.normal.dot(target) < 0.0:
                f.normal_flip()
        bm.normal_update()
    elif recalc_normals:
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if auto_uv:
        apply_box_uv(bm, scale=uv_scale)
    if smooth:
        set_smooth(bm, True)
    mesh = bpy.data.meshes.new(name + "_mesh")
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    if mat is not None:
        obj.data.materials.append(mat)
    if parent is not None:
        obj.parent = parent
    obj.location = gvec(*loc)
    # Apply glTF-convention Euler rotation cleanly
    if rot != (0, 0, 0):
        m = gmat_rot_z(rot[2]) @ gmat_rot_y(rot[1]) @ gmat_rot_x(rot[0])
        obj.rotation_euler = m.to_euler('XYZ')
    if subsurf > 0:
        mod = obj.modifiers.new("Subsurf", "SUBSURF")
        mod.levels = subsurf
        mod.render_levels = subsurf
    return obj


def make_empty(name, parent=None, loc=(0, 0, 0), rot=(0, 0, 0)):
    obj = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(obj)
    if parent is not None:
        obj.parent = parent
    obj.location = gvec(*loc)
    if rot != (0, 0, 0):
        m = gmat_rot_z(rot[2]) @ gmat_rot_y(rot[1]) @ gmat_rot_x(rot[0])
        obj.rotation_euler = m.to_euler('XYZ')
    return obj


# --- bmesh primitive builders in glTF coordinate space! ---

def bm_add_box(bm, w, h, d, pos=(0, 0, 0), rot=(0, 0, 0), bevel=0.0, bevel_segs=1):
    """Add a box of size (w=X, h=Y_up, d=Z_front) in glTF coords, optionally beveled."""
    prev_verts = set(bm.verts)
    res = bmesh.ops.create_cube(bm, size=1.0)
    verts = res["verts"]
    # Scale in Blender space: (w, d, h)
    s_mat = Matrix.Diagonal((float(w), float(d), float(h), 1.0))
    bmesh.ops.transform(bm, matrix=s_mat, verts=verts)
    if bevel > 0.0:
        vset = set(verts)
        edges = [e for e in bm.edges if e.verts[0] in vset and e.verts[1] in vset]
        bmesh.ops.bevel(bm, geom=edges, offset=bevel, segments=bevel_segs, affect='EDGES', clamp_overlap=True)
    new_verts = [v for v in bm.verts if v not in prev_verts and v.is_valid]
    m = gmat_trs(pos=pos, rot=rot)
    bmesh.ops.transform(bm, matrix=m, verts=new_verts)
    return new_verts


def bm_add_cyl(bm, r_top, r_bot, h, segs=16, pos=(0, 0, 0), rot=(0, 0, 0), cap=True):
    """Add cylinder with axis along glTF +Y (Blender +Z)."""
    res = bmesh.ops.create_cone(
        bm,
        cap_ends=cap,
        cap_tris=False,
        segments=segs,
        radius1=float(r_bot),
        radius2=float(r_top),
        depth=float(h),
    )
    verts = res["verts"]
    m = gmat_trs(pos=pos, rot=rot)
    bmesh.ops.transform(bm, matrix=m, verts=verts)
    return verts


def bm_add_sphere(bm, r, segs=14, rings=8, pos=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1)):
    res = bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=rings, radius=float(r))
    verts = res["verts"]
    m = gmat_trs(pos=pos, rot=rot, scale=scale)
    bmesh.ops.transform(bm, matrix=m, verts=verts)
    return verts


def bm_add_rivet(bm, r, pos=(0, 0, 0), rot=(0, 0, 0)):
    """Compact domed rivet hemisphere pointing along glTF +Y (rotated by rot)."""
    return bm_add_sphere(bm, r, segs=8, rings=5, pos=pos, rot=rot, scale=(1.0, 0.55, 1.0))


def bm_add_torus(bm, major_r, minor_r, maj_segs=24, min_segs=8, pos=(0, 0, 0), rot=(0, 0, 0), arc=math.pi * 2.0):
    """Torus lying flat in glTF XZ plane (axis along glTF +Y)."""
    closed = abs(arc - math.pi * 2.0) < 1e-4
    ring_count = maj_segs if closed else maj_segs + 1
    rings = []
    for i in range(ring_count):
        theta = (i / maj_segs) * arc
        ct, st = math.cos(theta), math.sin(theta)
        ring = []
        for j in range(min_segs):
            phi = (j / min_segs) * math.pi * 2.0
            cp, sp = math.cos(phi), math.sin(phi)
            rr = major_r + minor_r * cp
            gx = rr * ct
            gy = minor_r * sp
            gz = rr * st
            ring.append(bm.verts.new(gvec(gx, gy, gz)))
        rings.append(ring)

    new_verts = [v for r in rings for v in r]
    steps = maj_segs if closed else maj_segs
    for i in range(steps):
        r0 = rings[i]
        r1 = rings[(i + 1) % len(rings)]
        for j in range(min_segs):
            j1 = (j + 1) % min_segs
            bm.faces.new((r0[j], r1[j], r1[j1], r0[j1]))
    if not closed:
        bm.faces.new(list(reversed(rings[0])))
        bm.faces.new(rings[-1])

    m = gmat_trs(pos=pos, rot=rot)
    bmesh.ops.transform(bm, matrix=m, verts=new_verts)
    return new_verts


def bm_add_lathe(bm, profile_ry, segs=28, pos=(0, 0, 0), rot=(0, 0, 0), set_v_uv=False):
    """Lathe a list of (radius, y_gltf) around glTF +Y axis."""
    rings = []
    for idx, (rad, gy) in enumerate(profile_ry):
        if rad <= 1e-5:
            v = bm.verts.new(gvec(0.0, gy, 0.0))
            rings.append([v])
        else:
            ring = []
            for s in range(segs):
                a = (s / segs) * math.pi * 2.0
                ring.append(bm.verts.new(gvec(math.cos(a) * rad, gy, math.sin(a) * rad)))
            rings.append(ring)

    all_verts = []
    for r in rings:
        all_verts.extend(r)

    uv_layer = bm.loops.layers.uv.verify() if set_v_uv else None
    y_min = min(p[1] for p in profile_ry)
    y_max = max(p[1] for p in profile_ry)
    y_span = max(y_max - y_min, 1e-5)

    for i in range(len(rings) - 1):
        r0, r1 = rings[i], rings[i + 1]
        v0 = (profile_ry[i][1] - y_min) / y_span
        v1 = (profile_ry[i + 1][1] - y_min) / y_span
        if len(r0) == 1 and len(r1) == 1:
            continue
        elif len(r0) == 1:
            for s in range(segs):
                s1 = (s + 1) % segs
                f = bm.faces.new((r0[0], r1[s1], r1[s]))
                if uv_layer:
                    u0, u1 = s / segs, (s + 1) / segs
                    f.loops[0][uv_layer].uv = ((u0 + u1) * 0.5, v0)
                    f.loops[1][uv_layer].uv = (u1, v1)
                    f.loops[2][uv_layer].uv = (u0, v1)
        elif len(r1) == 1:
            for s in range(segs):
                s1 = (s + 1) % segs
                f = bm.faces.new((r0[s], r0[s1], r1[0]))
                if uv_layer:
                    u0, u1 = s / segs, (s + 1) / segs
                    f.loops[0][uv_layer].uv = (u0, v0)
                    f.loops[1][uv_layer].uv = (u1, v0)
                    f.loops[2][uv_layer].uv = ((u0 + u1) * 0.5, v1)
        else:
            for s in range(segs):
                s1 = (s + 1) % segs
                f = bm.faces.new((r0[s], r0[s1], r1[s1], r1[s]))
                if uv_layer:
                    u0, u1 = s / segs, (s + 1) / segs
                    f.loops[0][uv_layer].uv = (u0, v0)
                    f.loops[1][uv_layer].uv = (u1, v0)
                    f.loops[2][uv_layer].uv = (u1, v1)
                    f.loops[3][uv_layer].uv = (u0, v1)

    m = gmat_trs(pos=pos, rot=rot)
    bmesh.ops.transform(bm, matrix=m, verts=all_verts)
    return all_verts


def bm_add_tube(bm, pts_gltf, radius=0.03, radial_segs=10, closed=False):
    """Sweep a circular cross-section along 3D glTF control points."""
    pts = [gvec(*p) for p in pts_gltf]
    n = len(pts)
    rings = []
    for i in range(n):
        if closed:
            tangent = (pts[(i + 1) % n] - pts[(i - 1) % n]).normalized()
        elif i == 0:
            tangent = (pts[1] - pts[0]).normalized()
        elif i == n - 1:
            tangent = (pts[-1] - pts[-2]).normalized()
        else:
            tangent = (pts[i + 1] - pts[i - 1]).normalized()
        up = Vector((0, 0, 1)) if abs(tangent.z) < 0.92 else Vector((1, 0, 0))
        side1 = tangent.cross(up).normalized()
        side2 = tangent.cross(side1).normalized()
        ring = []
        for s in range(radial_segs):
            a = (s / radial_segs) * math.pi * 2.0
            offset = (side1 * math.cos(a) + side2 * math.sin(a)) * radius
            ring.append(bm.verts.new(pts[i] + offset))
        rings.append(ring)

    steps = n if closed else n - 1
    for i in range(steps):
        r0 = rings[i]
        r1 = rings[(i + 1) % n]
        for s in range(radial_segs):
            s1 = (s + 1) % radial_segs
            bm.faces.new((r0[s], r0[s1], r1[s1], r1[s]))
    if not closed:
        bm.faces.new(list(reversed(rings[0])))
        bm.faces.new(rings[-1])


def bm_add_extruded_poly_x(bm, pts_zy, x_min, x_max):
    """Extrude 2D polygon in glTF (Z, Y) along glTF X from x_min to x_max."""
    front_v = [bm.verts.new(gvec(x_max, gy, gz)) for (gz, gy) in pts_zy]
    back_v = [bm.verts.new(gvec(x_min, gy, gz)) for (gz, gy) in pts_zy]
    n = len(pts_zy)
    bm.faces.new(front_v)
    bm.faces.new(list(reversed(back_v)))
    for i in range(n):
        i1 = (i + 1) % n
        bm.faces.new((back_v[i], back_v[i1], front_v[i1], front_v[i]))
    return front_v + back_v


def bm_add_extruded_poly_z(bm, pts_xy, z_min, z_max):
    """Extrude 2D polygon in glTF (X, Y) along glTF Z from z_min to z_max."""
    front_v = [bm.verts.new(gvec(gx, gy, z_max)) for (gx, gy) in pts_xy]
    back_v = [bm.verts.new(gvec(gx, gy, z_min)) for (gx, gy) in pts_xy]
    n = len(pts_xy)
    bm.faces.new(front_v)
    bm.faces.new(list(reversed(back_v)))
    for i in range(n):
        i1 = (i + 1) % n
        bm.faces.new((back_v[i], back_v[i1], front_v[i1], front_v[i]))
    return front_v + back_v


def make_uv_quad_obj(name, w, h, mat, pos=(0, 0, 0), rot=(0, 0, 0), parent=None):
    """Clean planar quad facing glTF +Z with exact [0, 1] upright UVs."""
    bm = bmesh.new()
    hw, hh = w * 0.5, h * 0.5
    v0 = bm.verts.new(gvec(-hw, -hh, 0.0))
    v1 = bm.verts.new(gvec(hw, -hh, 0.0))
    v2 = bm.verts.new(gvec(hw, hh, 0.0))
    v3 = bm.verts.new(gvec(-hw, hh, 0.0))
    f = bm.faces.new((v0, v1, v2, v3))
    uv = bm.loops.layers.uv.verify()
    f.loops[0][uv].uv = (0.0, 0.0)
    f.loops[1][uv].uv = (1.0, 0.0)
    f.loops[2][uv].uv = (1.0, 1.0)
    f.loops[3][uv].uv = (0.0, 1.0)
    return finalize_bm(bm, name, mat=mat, parent=parent, loc=pos, rot=rot, auto_uv=False, desired_normal_gltf=(0, 0, 1))


def make_uv_circle_obj(name, radius, segs, mat, pos=(0, 0, 0), rot=(0, 0, 0), parent=None):
    """Circular disk facing glTF +Z with exact [0, 1] centered UVs."""
    bm = bmesh.new()
    vc = bm.verts.new(gvec(0.0, 0.0, 0.0))
    ring = []
    for i in range(segs):
        a = (i / segs) * math.pi * 2.0
        ring.append(bm.verts.new(gvec(math.cos(a) * radius, math.sin(a) * radius, 0.0)))
    uv = bm.loops.layers.uv.verify()
    for i in range(segs):
        i1 = (i + 1) % segs
        a0 = (i / segs) * math.pi * 2.0
        a1 = ((i + 1) / segs) * math.pi * 2.0
        f = bm.faces.new((vc, ring[i], ring[i1]))
        f.loops[0][uv].uv = (0.5, 0.5)
        f.loops[1][uv].uv = (0.5 + 0.5 * math.cos(a0), 0.5 + 0.5 * math.sin(a0))
        f.loops[2][uv].uv = (0.5 + 0.5 * math.cos(a1), 0.5 + 0.5 * math.sin(a1))
    return finalize_bm(bm, name, mat=mat, parent=parent, loc=pos, rot=rot, auto_uv=False, desired_normal_gltf=(0, 0, 1))


def rounded_rect_pts(w, h, r, segs_per_corner=5):
    hw, hh = w * 0.5, h * 0.5
    cr = min(r, hw * 0.85, hh * 0.85)
    corners = [
        (hw - cr, -hh + cr, -math.pi * 0.5, 0.0),
        (hw - cr, hh - cr, 0.0, math.pi * 0.5),
        (-hw + cr, hh - cr, math.pi * 0.5, math.pi),
        (-hw + cr, -hh + cr, math.pi, math.pi * 1.5),
    ]
    pts = []
    for cx, cy, a0, a1 in corners:
        for i in range(segs_per_corner + 1):
            a = a0 + (a1 - a0) * (i / segs_per_corner)
            pts.append((cx + math.cos(a) * cr, cy + math.sin(a) * cr))
    return pts


def export_glb(filename):
    filepath = os.path.join(OUTPUT_DIR, filename)
    bpy.ops.export_scene.gltf(
        filepath=filepath,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_normals=True,
        export_materials="EXPORT",
        export_image_format="JPEG",
        export_image_quality=84,
        export_extras=False,
    )
    kb = os.path.getsize(filepath) / 1024.0
    print(f"  [BLENDER GLB] {filename:<28} {kb:6.1f} KB")
    return filepath


# =============================================================================
# 1. enemy_black_mist_hat.glb (V3.4 Colossal 5x Scale Smoothness — High-Res Sculpted Leshy Mask,
#    Fine Gold Pince-Nez, Silky-Smooth Charcoal Homburg, Pitch-Black Upper Trenchcoat Void,
#    Anatomical Multi-Knuckle Detached Gloved Hands)
# =============================================================================

def _bm_add_loft_tube(bm, spine_pts_rx_ry, radial_segs=16, cap_start=True, cap_end=True, smooth_tip=True):
    """Loft a smooth elliptical cross-section along a list of (pos_gltf, rx, ry) stations."""
    pts = [gvec(*s[0]) for s in spine_pts_rx_ry]
    n = len(pts)
    rings = []
    frames = []
    prev_up = Vector((0.0, 0.0, 1.0))  # Blender +Z = glTF +Y (dorsal up!)

    for i in range(n):
        if i == 0:
            tangent = (pts[1] - pts[0]).normalized()
        elif i == n - 1:
            tangent = (pts[-1] - pts[-2]).normalized()
        else:
            tangent = (pts[i + 1] - pts[i - 1]).normalized()

        # Parallel-transport frame anchored to glTF +Y (Blender +Z) so dorsal/palmar axes stay crisp
        ref_up = Vector((0.0, 0.0, 1.0))
        if abs(tangent.dot(ref_up)) > 0.92:
            ref_up = Vector((0.0, -1.0, 0.0))
        side_x = tangent.cross(ref_up).normalized()
        up_y = side_x.cross(tangent).normalized()
        if up_y.dot(prev_up) < 0.0:
            up_y = -up_y
            side_x = -side_x
        prev_up = up_y
        frames.append((tangent, side_x, up_y))

        _, rx, ry = spine_pts_rx_ry[i]
        ring = []
        for s in range(radial_segs):
            a = (s / radial_segs) * math.pi * 2.0
            ca, sa = math.cos(a), math.sin(a)
            # Subtle palmar flatness on underside (sa < 0) for realistic anatomical fingers/palm
            ry_eff = ry * (0.86 if sa < 0 else 1.0)
            offset = side_x * (ca * rx) + up_y * (sa * ry_eff)
            ring.append(bm.verts.new(pts[i] + offset))
        rings.append(ring)

    # Optional smooth hemispherical multi-ring fingertip dome (zero pointy cone at 5x scale!)
    if cap_end and smooth_tip:
        end_tan, end_sx, end_uy = frames[-1]
        _, erx, ery = spine_pts_rx_ry[-1]
        tip_len = min(erx, ery) * 1.05
        for frac, rad_k in ((0.45, 0.80), (0.82, 0.46)):
            c_pt = pts[-1] + end_tan * (tip_len * frac)
            dome_ring = []
            for s in range(radial_segs):
                a = (s / radial_segs) * math.pi * 2.0
                ca, sa = math.cos(a), math.sin(a)
                ry_eff = ery * (0.86 if sa < 0 else 1.0)
                offset = end_sx * (ca * erx * rad_k) + end_uy * (sa * ry_eff * rad_k)
                dome_ring.append(bm.verts.new(c_pt + offset))
            rings.append(dome_ring)

    for i in range(len(rings) - 1):
        r0, r1 = rings[i], rings[i + 1]
        for s in range(radial_segs):
            s1 = (s + 1) % radial_segs
            bm.faces.new((r0[s], r0[s1], r1[s1], r1[s]))

    if cap_start:
        v_s = bm.verts.new(pts[0])
        for s in range(radial_segs):
            s1 = (s + 1) % radial_segs
            bm.faces.new((v_s, rings[0][s1], rings[0][s]))
    if cap_end:
        end_tan = frames[-1][0]
        tip_rad = min(spine_pts_rx_ry[-1][1], spine_pts_rx_ry[-1][2])
        apex_dist = tip_rad * (1.06 if smooth_tip else 0.72)
        v_e = bm.verts.new(pts[-1] + end_tan * apex_dist)
        for s in range(radial_segs):
            s1 = (s + 1) % radial_segs
            bm.faces.new((rings[-1][s], rings[-1][s1], v_e))


def _build_detached_gloved_hand(side_prefix, side_sign, pivot_pos, mat_wool, mat_leather, mat_buckle, mat_void):
    """Build one cleanly pivoted high-res detached belted trenchcoat cuff + slender black-leather gloved hand.
    Upgraded for V3.4 colossal 5x scale smoothness: 48-seg tailored cuff, beveled roller buckle,
    28-seg anatomical palm + MCP knuckle domes, 16-seg 10-station articulated fingers & opposable thumb.
    Local origin (0, 0, 0) = exact wrist joint; cuff extends along -Z, gloved fingers extend along +Z.
    """
    hand_root = make_empty(f"{side_prefix}_hand_root", loc=pivot_pos)

    # 1. Tailored Belted Trenchcoat Cuff (z in [-0.25, +0.015], smooth 48-seg heavy wool sleeve)
    bm_cuff = bmesh.new()
    c_segs = 48
    cuff_stations = [
        (-0.245, 0.098, 0.074, 0.012),
        (-0.210, 0.095, 0.071, 0.012),
        (-0.170, 0.091, 0.067, 0.012),
        (-0.128, 0.086, 0.063, 0.012),
        (-0.082, 0.082, 0.060, 0.012),
        (-0.040, 0.079, 0.057, 0.011),
        (-0.006, 0.076, 0.055, 0.011),
        (0.012, 0.075, 0.054, 0.010),
    ]
    outer_rings = []
    inner_rings = []
    for gz, rx, ry, thick in cuff_stations:
        ro, ri = [], []
        for s in range(c_segs):
            a = (s / c_segs) * math.pi * 2.0
            ca, sa = math.cos(a), math.sin(a)
            fold = 1.0 + 0.020 * math.sin(a * 4.0 + gz * 8.0) + 0.008 * math.cos(a * 7.0 - gz * 5.0)
            ro.append(bm_cuff.verts.new(gvec(ca * rx * fold, sa * ry * fold, gz)))
            ri.append(bm_cuff.verts.new(gvec(ca * (rx - thick), sa * (ry - thick), gz)))
        outer_rings.append(ro)
        inner_rings.append(ri)

    for i in range(len(cuff_stations) - 1):
        for s in range(c_segs):
            s1 = (s + 1) % c_segs
            bm_cuff.faces.new((outer_rings[i][s], outer_rings[i][s1], outer_rings[i + 1][s1], outer_rings[i + 1][s]))
            bm_cuff.faces.new((inner_rings[i][s1], inner_rings[i][s], inner_rings[i + 1][s], inner_rings[i + 1][s1]))
    for s in range(c_segs):
        s1 = (s + 1) % c_segs
        bm_cuff.faces.new((outer_rings[-1][s], outer_rings[-1][s1], inner_rings[-1][s1], inner_rings[-1][s]))
        bm_cuff.faces.new((inner_rings[0][s], inner_rings[0][s1], outer_rings[0][s1], outer_rings[0][s]))

    # Smooth double-stitched cuff hem trim bead near wrist opening (z = -0.012)
    hem_pts = []
    for s in range(c_segs):
        a = (s / c_segs) * math.pi * 2.0
        hem_pts.append((math.cos(a) * 0.077, math.sin(a) * 0.056, -0.014))
    bm_add_tube(bm_cuff, hem_pts, radius=0.0026, radial_segs=8, closed=True)

    # Wrapped tailored fabric wrist belt strap circling the cuff at z = -0.104 (48 segs, beveled lip)
    strap_stations = [
        (-0.130, 0.086, 0.063),
        (-0.126, 0.095, 0.072),
        (-0.082, 0.095, 0.072),
        (-0.078, 0.086, 0.063),
    ]
    st_rings = []
    for gz, rx, ry in strap_stations:
        ring = []
        for s in range(c_segs):
            a = (s / c_segs) * math.pi * 2.0
            ring.append(bm_cuff.verts.new(gvec(math.cos(a) * rx, math.sin(a) * ry, gz)))
        st_rings.append(ring)
    for i in range(len(st_rings) - 1):
        for s in range(c_segs):
            s1 = (s + 1) % c_segs
            bm_cuff.faces.new((st_rings[i][s], st_rings[i][s1], st_rings[i + 1][s1], st_rings[i + 1][s]))
    # Tailored strap keeper loop + overlapping strap tab
    bm_add_box(
        bm_cuff,
        0.024,
        0.027,
        0.058,
        pos=(side_sign * 0.044, 0.067, -0.104),
        rot=(0.0, 0.0, -side_sign * 0.42),
        bevel=0.004,
        bevel_segs=2,
    )
    finalize_bm(bm_cuff, f"{side_prefix}_cuff_mesh", mat=mat_wool, parent=hand_root, uv_scale=3.8, smooth=True)

    # 2. Sculpted Antique Gunmetal-Brass Cuff Belt Roller Buckle (bevel_segs=2 for 5x crisp highlights!)
    bm_bk = bmesh.new()
    bk_pos = (side_sign * 0.072, 0.052, -0.104)
    bk_rot = (0.0, 0.0, -side_sign * 0.72)
    bm_add_box(bm_bk, 0.050, 0.011, 0.010, pos=(0, 0, -0.025), bevel=0.0025, bevel_segs=2)
    bm_add_box(bm_bk, 0.050, 0.011, 0.010, pos=(0, 0, 0.025), bevel=0.0025, bevel_segs=2)
    bm_add_box(bm_bk, 0.010, 0.011, 0.058, pos=(-0.021, 0, 0), bevel=0.0025, bevel_segs=2)
    # Cylindrical brass roller bar on outer edge + beveled center tongue prong
    bm_add_cyl(bm_bk, 0.0068, 0.0068, 0.056, segs=14, pos=(0.021, 0, 0), rot=(math.pi * 0.5, 0, 0))
    bm_add_box(bm_bk, 0.038, 0.007, 0.007, pos=(0.002, 0.002, 0), bevel=0.002, bevel_segs=2)
    bmesh.ops.transform(bm_bk, matrix=gmat_trs(pos=bk_pos, rot=bk_rot), verts=bm_bk.verts)
    # Two miniature brass belt-hole grommets on dorsal strap
    for g_ang in (1.35, 1.15):
        ga = math.pi * 0.5 - side_sign * (math.pi * 0.5 - g_ang)
        gx, gy = math.cos(ga) * 0.096, math.sin(ga) * 0.073
        bm_add_torus(bm_bk, 0.0052, 0.0018, maj_segs=14, min_segs=6, pos=(gx, gy, -0.104), rot=(0, 0, -side_sign * 0.25))
    finalize_bm(bm_bk, f"{side_prefix}_cuff_buckle", mat=mat_buckle, parent=hand_root, uv_scale=6.0, smooth=True)

    # 3. Inner Deep Shadow Void Cap inside the rear cuff opening
    bm_cv = bmesh.new()
    bm_add_cyl(bm_cv, 0.084, 0.078, 0.055, segs=24, pos=(0, 0, -0.205), rot=(math.pi * 0.5, 0, 0))
    bmesh.ops.transform(bm_cv, matrix=Matrix.Diagonal((1.0, 1.0, 0.74, 1.0)), verts=bm_cv.verts)
    finalize_bm(bm_cv, f"{side_prefix}_cuff_void", mat=mat_void, parent=hand_root, smooth=True)

    # 4. High-Res Slender Sculpted Black-Leather Gloved Hand (28-seg palm, MCP knuckles, 16-seg 10-station fingers)
    bm_gl = bmesh.new()

    # (a) Sculpted wrist & arched metacarpal palm loft (10 smooth anatomical stations)
    palm_stations = [
        ((0.0, 0.000, -0.036), 0.050, 0.034),
        ((0.0, 0.001, -0.014), 0.047, 0.031),
        ((0.0, 0.003, 0.008), 0.049, 0.031),
        ((-side_sign * 0.003, 0.006, 0.034), 0.055, 0.032),
        ((-side_sign * 0.004, 0.009, 0.062), 0.061, 0.031),
        ((-side_sign * 0.002, 0.011, 0.090), 0.065, 0.030),
        ((0.0, 0.011, 0.116), 0.067, 0.028),
        ((0.0, 0.009, 0.138), 0.065, 0.025),
        ((0.0, 0.005, 0.151), 0.060, 0.021),
        ((0.0, -0.001, 0.160), 0.048, 0.016),
    ]
    _bm_add_loft_tube(bm_gl, palm_stations, radial_segs=28, cap_start=True, cap_end=True, smooth_tip=False)

    # Subtle anatomical MCP knuckle mounds across the dorsal glove ridge (catch warm rim specular at 5x!)
    for kx, kz, kr in [
        (-side_sign * 0.042, 0.145, 0.0165),
        (-side_sign * 0.013, 0.151, 0.0175),
        (side_sign * 0.016, 0.146, 0.0160),
        (side_sign * 0.043, 0.133, 0.0142),
    ]:
        bm_add_sphere(bm_gl, kr, segs=14, rings=10, pos=(kx, 0.013, kz), scale=(1.05, 0.72, 1.12))

    # Crisp supple leather wrist fold rings + 3 refined stitched dorsal glove ribs ("pointing" seams)
    for cz, cr in ((-0.006, 0.0034), (0.007, 0.0036), (0.021, 0.0032)):
        bm_add_torus(bm_gl, 0.048, cr, maj_segs=32, min_segs=8, pos=(0, 0.002, cz), rot=(math.pi * 0.5, 0, 0))
    for rx_off, spread in [(-0.022, -0.011), (0.0, 0.0), (0.022, 0.011)]:
        rib_pts = [
            (rx_off * 0.50, 0.030, 0.026),
            (rx_off * 0.70, 0.035, 0.056),
            (rx_off * 0.90, 0.037, 0.088),
            (rx_off + spread * 0.45, 0.036, 0.116),
            (rx_off + spread * 0.80, 0.032, 0.136),
            (rx_off + spread, 0.026, 0.148),
        ]
        bm_add_tube(bm_gl, rib_pts, radius=0.0038, radial_segs=10)

    # (b) 4 High-Res Articulated Gloved Fingers (16 radial segs, 10 stations + rounded fingertip dome!)
    finger_specs = [
        # (x_base, z_base, splay_x, len_p1, len_p2, len_p3, base_r, arch_drop)
        (-side_sign * 0.042, 0.146, -side_sign * 0.012, 0.056, 0.042, 0.034, 0.0138, 1.00),  # Index
        (-side_sign * 0.013, 0.152, -side_sign * 0.002, 0.062, 0.047, 0.036, 0.0144, 1.04),  # Middle
        (side_sign * 0.016, 0.147, side_sign * 0.008, 0.056, 0.043, 0.034, 0.0134, 1.08),    # Ring
        (side_sign * 0.043, 0.134, side_sign * 0.018, 0.044, 0.033, 0.028, 0.0114, 1.12),    # Pinky
    ]
    for fx0, fz0, splay, l1, l2, l3, br, drop_k in finger_specs:
        a1 = 0.24 * drop_k
        a2 = 0.62 * drop_k
        a3 = 0.96 * drop_k

        p0 = (fx0, 0.006, fz0 - 0.008)
        p1_a = (fx0 + splay * 0.16, 0.006 - math.sin(a1) * l1 * 0.34, fz0 + math.cos(a1) * l1 * 0.34)
        p1_b = (fx0 + splay * 0.32, 0.006 - math.sin(a1) * l1 * 0.72, fz0 + math.cos(a1) * l1 * 0.72)
        p1 = (fx0 + splay * 0.45, 0.006 - math.sin(a1) * l1, fz0 + math.cos(a1) * l1)

        p2_a = (p1[0] + splay * 0.12, p1[1] - math.sin(a2) * l2 * 0.38, p1[2] + math.cos(a2) * l2 * 0.38)
        p2_b = (p1[0] + splay * 0.25, p1[1] - math.sin(a2) * l2 * 0.76, p1[2] + math.cos(a2) * l2 * 0.76)
        p2 = (p1[0] + splay * 0.35, p1[1] - math.sin(a2) * l2, p1[2] + math.cos(a2) * l2)

        p3_a = (p2[0] + splay * 0.09, p2[1] - math.sin(a3) * l3 * 0.45, p2[2] + math.cos(a3) * l3 * 0.45)
        p3_b = (p2[0] + splay * 0.16, p2[1] - math.sin(a3) * l3 * 0.82, p2[2] + math.cos(a3) * l3 * 0.82)
        p3 = (p2[0] + splay * 0.20, p2[1] - math.sin(a3) * l3, p2[2] + math.cos(a3) * l3)

        f_stations = [
            (p0, br * 1.14, br * 1.08),      # MCP knuckle base
            (p1_a, br * 0.96, br * 0.92),
            (p1_b, br * 0.92, br * 0.88),
            (p1, br * 1.00, br * 0.96),      # Sculpted PIP knuckle swell
            (p2_a, br * 0.86, br * 0.82),
            (p2_b, br * 0.83, br * 0.79),
            (p2, br * 0.89, br * 0.85),      # Sculpted DIP knuckle swell
            (p3_a, br * 0.78, br * 0.72),
            (p3_b, br * 0.69, br * 0.62),
            (p3, br * 0.56, br * 0.50),      # Smooth hemispherical gloved fingertip cap follows!
        ]
        _bm_add_loft_tube(bm_gl, f_stations, radial_segs=16, cap_start=True, cap_end=True, smooth_tip=True)

    # (c) High-Res Sculpted Opposable Gloved Thumb (16 radial segs, 9 smooth anatomical stations)
    ms = -side_sign
    thumb_stations = [
        ((ms * 0.032, -0.004, 0.026), 0.027, 0.024),
        ((ms * 0.046, -0.008, 0.046), 0.023, 0.021),
        ((ms * 0.060, -0.014, 0.068), 0.0195, 0.0180),
        ((ms * 0.074, -0.020, 0.094), 0.0172, 0.0162),  # Thumb MCP knuckle
        ((ms * 0.082, -0.027, 0.114), 0.0150, 0.0140),
        ((ms * 0.088, -0.036, 0.134), 0.0144, 0.0134),
        ((ms * 0.091, -0.048, 0.154), 0.0142, 0.0130),  # Thumb IP joint swell
        ((ms * 0.090, -0.058, 0.168), 0.0124, 0.0112),
        ((ms * 0.088, -0.065, 0.177), 0.0102, 0.0092),
    ]
    _bm_add_loft_tube(bm_gl, thumb_stations, radial_segs=16, cap_start=True, cap_end=True, smooth_tip=True)

    finalize_bm(bm_gl, f"{side_prefix}_glove_mesh", mat=mat_leather, parent=hand_root, uv_scale=4.2, smooth=True)
    return hand_root


def build_enemy_black_mist_hat():
    reset_scene()

    # T14: UV-registered Hand-Carved Dark Walnut / Aged Oak Elder Buffett Wooden Mask PBR (1024x1024)
    # Synthesized strictly inside build_enemy_black_mist_hat() to keep all other assets untouched.
    # Enforces roughness strictly in [0.85, 0.92] and metalness = 0.0 with contour-following walnut woodgrain
    # and planar hand-carving chisel facets matching the sculpted Buffett facial relief pixel-for-vertex.
    def _gen_buffett_wood_mask_textures(size=1024, seed=143):
        h = w = size
        yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
        u = xx / w
        v = yy / h
        du = np.abs(u - 0.5)

        # 1. Macro facial relief map in UV space (subtle organic topographic grain deflection!)
        eye_d = np.sqrt(((du - 0.175) / 0.118) ** 2 + ((v - 0.655) / 0.068) ** 2)
        eye_rim_shadow = np.clip(1.0 - eye_d, 0.0, 1.0) ** 1.25

        # Wise gently arched elder brow + broad forehead + 3 crisp horizontal chisel lines right below hat brim!
        brow_arch_v = 0.718 + 0.016 * np.exp(-(((du - 0.195) / 0.115) ** 2))
        brow_ridge = np.exp(-(((v - brow_arch_v) / 0.024) ** 2)) * np.exp(-(((du - 0.188) / 0.165) ** 2))
        forehead_dome = np.exp(-(((v - 0.82) / 0.10) ** 2)) * np.exp(-((du / 0.34) ** 2))
        forehead_lines = np.zeros_like(u)
        for fv, amp in [(0.756, 0.88), (0.794, 0.82), (0.832, 0.72)]:
            arch_v = fv + 0.008 * np.exp(-(((du - 0.18) / 0.14) ** 2)) - 0.006 * (du ** 1.6)
            line = np.exp(-(((v - arch_v) / 0.0068) ** 2)) * np.exp(-((du / 0.31) ** 2))
            forehead_lines = np.maximum(forehead_lines, line * amp)
        glabella_soft = np.exp(-((du / 0.020) ** 2)) * np.exp(-(((v - 0.725) / 0.028) ** 2)) * 0.42

        # Elder lower-eyelid pouch crease + subtle warm crow's-feet smile crinkles at outer eye corners
        eye_bag_ridge = np.exp(-(((v - 0.594) / 0.017) ** 2)) * np.exp(-(((du - 0.175) / 0.102) ** 2))
        eye_bag_crease = np.exp(-(((v - 0.569) / 0.010) ** 2)) * np.exp(-(((du - 0.185) / 0.110) ** 2)) * 0.74
        cf_du = du - 0.272
        cf_dv = v - 0.648
        crows_feet = (
            np.exp(-((cf_du / 0.088) ** 2))
            * np.exp(-((cf_dv / 0.036) ** 2))
            * (0.5 + 0.5 * np.sin((cf_dv / (np.abs(cf_du) + 0.028)) * 5.0))
            * (du > 0.248).astype(np.float32)
            * 0.64
        )

        # Characteristic Buffett nose: sculptural straight bridge + full rounded elder tip + flared alae + nostril undersides
        nose_v_env = np.clip((v - 0.415) / 0.045, 0.0, 1.0) * np.clip((0.715 - v) / 0.055, 0.0, 1.0)
        nose_bridge = np.exp(-((du / 0.046) ** 2)) * nose_v_env
        nose_tip = np.exp(-((du / 0.068) ** 2)) * np.exp(-(((v - 0.474) / 0.042) ** 2))
        nostril_wing = np.exp(-(((du - 0.082) / 0.028) ** 2)) * np.exp(-(((v - 0.448) / 0.023) ** 2))
        nose_sides = np.exp(-(((du - 0.084) / 0.021) ** 2)) * np.clip((v - 0.435) / 0.04, 0.0, 1.0) * np.clip((0.695 - v) / 0.05, 0.0, 1.0) * 0.66
        alar_crease = np.exp(-(((du - 0.102) / 0.017) ** 2)) * np.exp(-(((v - 0.448) / 0.021) ** 2)) * 0.84
        nostril_under = np.exp(-(((du - 0.054) / 0.020) ** 2)) * np.exp(-(((v - 0.422) / 0.012) ** 2)) * 0.88
        under_nose = np.exp(-(((v - 0.406) / 0.013) ** 2)) * np.exp(-((du / 0.105) ** 2)) * 0.82

        # Iconic full gentle rounded cheekbones + deep sweeping curved nasolabial / smile folds
        cheek_pad = np.exp(-(((du - 0.270) / 0.112) ** 2)) * np.exp(-(((v - 0.488) / 0.078) ** 2))
        t_nl = np.clip((0.460 - v) / 0.285, 0.0, 1.0)
        nl_u = 0.092 + 0.132 * np.power(t_nl, 0.74)
        nl_env = np.clip((v - 0.172) / 0.052, 0.0, 1.0) * np.clip((0.470 - v) / 0.040, 0.0, 1.0)
        nl_cush_env = np.clip((v - 0.265) / 0.115, 0.0, 1.0) * np.clip((0.475 - v) / 0.040, 0.0, 1.0)
        nl_mask = np.exp(-(((du - nl_u) / 0.020) ** 2)) * nl_env
        nl_cushion = np.exp(-(((du - (nl_u + 0.048)) / 0.048) ** 2)) * nl_cush_env

        # Composed, dignified, subtly knowing elder mouth + steady broad rounded-square chin
        philtrum = np.exp(-((du / 0.024) ** 2)) * np.exp(-(((v - 0.354) / 0.034) ** 2)) * 0.48
        mouth_lift = 0.018 * np.power(np.clip((du - 0.075) / 0.125, 0.0, 1.0), 1.60)
        mouth_bow = 0.004 * np.exp(-(((du - 0.038) / 0.026) ** 2)) - 0.0025 * np.exp(-((du / 0.018) ** 2))
        mouth_v = 0.268 + mouth_lift
        mouth_slit = np.exp(-(((v - (mouth_v + mouth_bow * 0.5)) / 0.0078) ** 2)) * np.exp(-((du / 0.198) ** 4))
        mouth_dimple = np.exp(-(((du - 0.198) / 0.022) ** 2)) * np.exp(-(((v - 0.286) / 0.024) ** 2)) * 0.80
        lower_lip_hi = np.exp(-(((v - (mouth_v - 0.022)) / 0.015) ** 2)) * np.exp(-((du / 0.155) ** 2))
        chin_crease = np.exp(-(((v - 0.186) / 0.011) ** 2)) * np.exp(-((du / 0.145) ** 2)) * 0.76
        chin_ridge = np.exp(-(((v - 0.105) / 0.050) ** 2)) * np.exp(-((du / 0.182) ** 2))

        macro_relief = np.clip(
            nose_bridge * 0.42
            + nose_tip * 0.48
            + cheek_pad * 0.38
            + nl_cushion * 0.22
            + brow_ridge * 0.28
            + forehead_dome * 0.20
            + chin_ridge * 0.32
            + lower_lip_hi * 0.14
            - eye_rim_shadow * 0.36,
            -0.5,
            1.1,
        )

        # 2. Flowing Crisp Dark Walnut / Aged Oak Woodgrain + Fine Open Longitudinal Pores
        warp_macro = tileable_fbm(h, w, 5, 4, octaves=4, seed=seed) * 0.28
        warp_knot = np.exp(-((((u - 0.14) / 0.085) ** 2) + (((v - 0.26) / 0.115) ** 2))) * 0.28
        grain_coord = (u * 24.0 + warp_macro * 9.8 + warp_knot * 4.0 + macro_relief * 3.1 + np.sin(v * math.pi * 1.6) * 0.26) * math.pi
        rings = np.power(0.5 + 0.5 * np.sin(grain_coord), 0.72)
        fine_fibers = tileable_fbm(h, w, 10, 192, octaves=4, seed=seed + 19)
        micro_fibers = tileable_fbm(h, w, 20, 256, octaves=3, seed=seed + 29)
        open_pores = tileable_fbm(h, w, 22, 240, octaves=3, seed=seed + 37)
        pore_grooves = np.clip((open_pores - 0.60) * 3.2, 0.0, 1.0)

        # 3. Authentic Sculptural Hand-Carved Gouge / Chisel Scoop Facets (sharp carved ridge crests between smooth scoops!)
        chisel_n = tileable_fbm(h, w, 18, 14, octaves=3, seed=seed + 53)
        chisel_n2 = tileable_fbm(h, w, 32, 22, octaves=2, seed=seed + 71)
        forehead_w = np.clip((v - 0.70) / 0.07, 0.0, 1.0)
        # Concave gouge scoops: (1 - |sin|^0.55) produces tactile carved wood facets & crisp tool ridges!
        scoop_h = 1.0 - np.power(np.abs(np.sin((v * 30.0 + chisel_n * 2.2) * math.pi)), 0.58) * 0.65 - np.power(np.abs(np.sin((u * 13.0 + chisel_n2 * 1.6) * math.pi)), 0.65) * 0.35
        # Cheek/jaw diagonal sweeping chisel strokes following left/right symmetry of a master hand-carver!
        u_sym = du * 2.0
        scoop_d = 1.0 - np.power(np.abs(np.sin(((u_sym * 16.0 + v * 14.0) + chisel_n * 2.1) * math.pi)), 0.58) * 0.62 - np.power(np.abs(np.sin(((u_sym * 10.0 - v * 18.0) + chisel_n2 * 1.7) * math.pi)), 0.65) * 0.38
        gouge_facets = np.clip(scoop_h * forehead_w + scoop_d * (1.0 - forehead_w), 0.0, 1.0)

        wood_patina = np.clip(rings * 0.44 + fine_fibers * 0.26 + micro_fibers * 0.14 + gouge_facets * 0.22 - pore_grooves * 0.22, 0.0, 1.0)

        # Rich, dignified Dark Walnut & Aged Oak wood palette (solemn Inscryption craftsmanship)
        c_crevice = (0.036, 0.022, 0.012)
        c_dark_walnut = (0.132, 0.082, 0.046)
        c_aged_oak = (0.345, 0.230, 0.134)
        c_worn_ridge = (0.525, 0.375, 0.228)

        albedo = mix_rgb(c_dark_walnut, c_aged_oak, np.power(wood_patina, 0.85))
        albedo[..., :3] *= (1.0 - pore_grooves[..., None] * 0.34)
        # Subtle brightening along chisel facet crest edges so carving planes catch key light crisply
        chisel_crest = np.clip((gouge_facets - 0.72) * 3.2, 0.0, 1.0)
        albedo[..., :3] *= (1.0 + chisel_crest[..., None] * 0.12)

        # 4. Restrained Antique Wood Seasoning Hairline Checks (strictly on outer margins — dignified!)
        crack_jitter = (tileable_fbm(h, w, 16, 16, octaves=3, seed=seed + 111) - 0.5) * 0.018
        c1_u = 0.200 + (0.98 - v) * 0.042 + crack_jitter * 0.75
        crack1 = np.exp(-(((u - c1_u) / 0.0030) ** 2)) * np.clip((v - 0.75) / 0.05, 0.0, 1.0) * 0.85
        c2_u = 0.848 - (v - 0.04) * 0.055 + crack_jitter * 0.65
        crack2 = np.exp(-(((u - c2_u) / 0.0028) ** 2)) * np.clip((0.23 - v) / 0.04, 0.0, 1.0) * 0.78
        cracks = np.clip(crack1 + crack2, 0.0, 1.0)

        # 5. Burnished Worn-Oak Carving Highlights + Crevice AO
        edge_band = np.clip(1.0 - np.minimum(np.minimum(u, 1.0 - u), np.minimum(v, 1.0 - v)) / 0.055, 0.0, 1.0)
        ridge_hi = np.clip(
            nose_bridge * 0.78
            + nose_tip * 0.84
            + nostril_wing * 0.50
            + cheek_pad * 0.76
            + nl_cushion * 0.52
            + eye_bag_ridge * 0.48
            + brow_ridge * 0.68
            + forehead_dome * 0.44
            + lower_lip_hi * 0.52
            + chin_ridge * 0.70
            + edge_band * 0.68,
            0.0,
            1.0,
        )

        crevice_ao = np.clip(
            eye_rim_shadow * 0.86
            + eye_bag_crease * 0.68
            + glabella_soft
            + forehead_lines * 0.82
            + crows_feet * 0.64
            + nl_mask * 0.96
            + alar_crease
            + nostril_under
            + nose_sides
            + under_nose
            + philtrum
            + mouth_slit * 1.02
            + mouth_dimple
            + chin_crease
            + cracks * 0.98,
            0.0,
            1.0,
        )

        albedo = mix_rgb(albedo[..., :3], c_worn_ridge, ridge_hi * 0.38)
        albedo[..., :3] = (
            albedo[..., :3] * (1.0 - crevice_ao[..., None] * 0.82)
            + np.array(c_crevice, dtype=np.float32) * (crevice_ao[..., None] * 0.82)
        )
        albedo[..., :3] = np.clip(albedo[..., :3], 0.0, 1.0)
        albedo[..., 3] = 1.0

        # Tactile sculptural wood-carving height field (crisp fibers + planar gouge facets + deep anatomical cuts!)
        height = (
            rings * 0.24
            + fine_fibers * 0.16
            + micro_fibers * 0.08
            + gouge_facets * 0.30
            - pore_grooves * 0.24
            + ridge_hi * 0.22
            - crevice_ao * 0.68
            - cracks * 0.78
            + 0.45
        )
        # Strictly within [0.85, 0.92] dry hand-rubbed walnut/aged-oak roughness redline!
        rough = np.clip(0.862 + crevice_ao * 0.048 + pore_grooves * 0.022 - ridge_hi * 0.014, 0.85, 0.92)
        normal = height_to_normal(height, strength=4.7)
        return albedo, normal, gray_to_rgba(rough)

    TEX_CACHE["carved_mask"] = _gen_buffett_wood_mask_textures(1024, seed=143)

    mat_felt = make_pbr_mat("mat_charcoal_felt", tex_key="wool_felt", metallic=0.0, roughness=0.92, normal_strength=1.15)
    mat_ribbon = make_pbr_mat("mat_obsidian_ribbon", tex_key="obsidian_ribbon", metallic=0.04, roughness=0.58, normal_strength=1.0)
    # T14: Hand-carved aged dark walnut/oak hollow wooden mask (roughness 0.85-0.92, metalness 0.0, ZERO clearcoat!)
    mat_mask = make_pbr_mat("mat_carved_elderly_mask", tex_key="carved_mask", metallic=0.0, roughness=0.89, normal_strength=1.42, coat_weight=0.0)
    # V3.3/V3.4 Inscryption concealment: upper_trenchcoat is ultra-matte pitch-black obsidian (#010102, ~0 specular)
    # so ONLY the hollow carved wooden mask, worn Homburg hat, classic double-rimmed glasses, and detached gloved hands emerge!
    mat_coat_void = make_pbr_mat(
        "mat_trenchcoat_void",
        base_color=(0.005, 0.005, 0.008),
        metallic=0.0,
        roughness=0.99,
        specular_ior=0.02,
    )
    mat_cuff_wool = make_pbr_mat("mat_cuff_wool", tex_key="trenchcoat_wool", metallic=0.0, roughness=0.92, normal_strength=0.95)
    mat_leather = make_pbr_mat("mat_black_leather_glove", tex_key="black_leather", metallic=0.06, roughness=0.34, normal_strength=1.05, coat_weight=0.28)
    mat_gold_wire = make_pbr_mat("mat_spectacles_gold", tex_key="brushed_brass", metallic=0.88, roughness=0.28, normal_strength=0.42, coat_weight=0.0)
    mat_buckle = make_pbr_mat("mat_cuff_buckle", tex_key="brushed_brass", metallic=0.86, roughness=0.34, normal_strength=0.75)
    # Crystal-clear lightweight low-glare transparent vintage glass lenses (ZERO Clearcoat / MeshPhysicalMaterial!)
    mat_lens = make_pbr_mat("mat_spectacles_lens", base_color=(0.14, 0.17, 0.21), metallic=0.02, roughness=0.10, alpha=0.065, double_sided=True, coat_weight=0.0)
    mat_void = make_pbr_mat("mat_void_black", base_color=(0.004, 0.004, 0.006), metallic=0.0, roughness=1.0, specular_ior=0.01)
    # Recessed pale-amber pinpoint eyes floating slightly behind the hollow wooden eye cutouts!
    mat_eye_l = make_pbr_mat("mat_eye_left", base_color=(1.0, 0.96, 0.80), emission=(1.0, 0.84, 0.46), emission_strength=5.2, roughness=0.1)
    mat_eye_r = make_pbr_mat("mat_eye_right", base_color=(1.0, 0.96, 0.80), emission=(1.0, 0.84, 0.46), emission_strength=5.2, roughness=0.1)

    # =========================================================================
    # A. HEAD / WORN HAT / BUFFETT HOLLOW WOODEN MASK / DOUBLE-RIMMED GLASSES / EYES
    #    Pivoted cleanly at eye-height Y=1.04!
    # =========================================================================
    hat_root = make_empty("hat_root", loc=(0.0, 1.04, 0.0))

    # A1. TRUE HOLLOW HAND-CARVED AGED WALNUT/OAK ELDER BUFFETT WOODEN MASK (`mask_mesh`)
    #     - Dignified, restrained elder financial-culture wooden mask (broad forehead with horizontal chisel lines,
    #       full gentle rounded cheekbones, iconic deep curved nasolabial/smile folds, characteristic sturdy nose
    #       bridge & rounded elder tip, steady broad lower jaw & solid chin, hollow carved wooden back shell)
    #     - Genuinely CUT-OUT hollow almond eye apertures aligned cleanly to eye_left, eye_right, eye_socket_void!
    bm_m = bmesh.new()
    u_segs = 88
    v_segs = 72
    outer_pts = [[None] * (u_segs + 1) for _ in range(v_segs + 1)]

    for iv in range(v_segs + 1):
        v = iv / v_segs  # 0.0 = chin rim (y=-0.240), 0.655 = eye line (y=-0.0055), 1.0 = upper forehead rim (y=+0.118)
        y_base = -0.240 + v * 0.358

        # Dignified elder Buffett mask angular half-span: steady broad jaw -> full rounded cheeks -> broad temples!
        if v < 0.16:
            t0 = v / 0.16
            theta_half = math.pi * (0.210 + 0.155 * (t0 ** 0.72))
        elif v < 0.54:
            t1 = (v - 0.16) / 0.38
            theta_half = math.pi * (0.365 + 0.060 * (t1 ** 0.88))
        elif v < 0.88:
            t2 = (v - 0.54) / 0.34
            theta_half = math.pi * (0.425 + 0.010 * math.sin(t2 * math.pi))
        else:
            t3 = (v - 0.88) / 0.12
            theta_half = math.pi * (0.425 - 0.105 * (t3 ** 1.35))

        for iu in range(u_segs + 1):
            u = iu / u_segs  # 0.0 = left wood rim, 0.5 = nose center, 1.0 = right wood rim
            s_u = (u - 0.5) * 2.0  # in [-1, +1]
            du = abs(u - 0.5)
            side_edge = abs(s_u)

            # Very subtle hand-whittled natural wood rim irregularity (restrained, dignified)
            whittle_rim = (math.sin(v * 23.0 + s_u * 3.0) * 0.004) * (side_edge ** 3)
            theta_eff = s_u * max(0.14, theta_half + whittle_rim)

            sin_t = math.sin(theta_eff)
            cos_t = math.cos(theta_eff)
            abs_t = abs(theta_eff)

            # Smooth continuous elder Buffett silhouette: steady broad jaw -> full gentle cheeks -> broad wise brow
            if v < 0.14:
                tb = v / 0.14
                base_rx = 0.102 + 0.028 * (tb ** 0.72)
                base_rz = 0.116 + 0.024 * (tb ** 0.74)
            elif v < 0.54:
                tb = (v - 0.14) / 0.40
                base_rx = 0.130 + 0.023 * (tb ** 0.80)
                base_rz = 0.140 + 0.016 * (tb ** 0.82)
            else:
                tb = (v - 0.54) / 0.46
                base_rx = 0.153 - 0.008 * (tb ** 1.35)
                base_rz = 0.156 - 0.012 * (tb ** 1.45)

            # Smooth vertical contour arch at top forehead rim & grounded broad rounded chin rim
            top_arch = -0.015 * (side_edge ** 2.2) * max(0.0, (v - 0.76) / 0.24)
            bot_arch = 0.015 * (side_edge ** 2.1) * max(0.0, (0.20 - v) / 0.20)
            y = y_base + top_arch + bot_arch

            # --- Sculpted Elder Buffett Carved Wood Relief (Matches 1024x1024 UV pixel-for-vertex!) ---
            dr = 0.0
            dz = 0.0
            env_edge = min(1.0, (1.0 - side_edge) / 0.10) * min(1.0, v / 0.06) * min(1.0, (1.0 - v) / 0.06)

            # 1. Broad steady lower jaw & solid rounded-square chin (smooth 3/4 contour — zero lower-cheek lumps!)
            chin_proj = math.exp(-((abs_t / 0.50) ** 2.2)) * math.exp(-(((v - 0.102) / 0.080) ** 2))
            dz += chin_proj * 0.023
            jaw_flare = math.exp(-(((abs_t - 0.76) / 0.34) ** 2)) * math.exp(-(((v - 0.215) / 0.125) ** 2))
            dr += jaw_flare * 0.0075
            dz += jaw_flare * 0.0040
            jowl_soft = math.exp(-(((abs_t - 0.56) / 0.32) ** 2)) * math.exp(-(((v - 0.295) / 0.120) ** 2))
            dr += jowl_soft * 0.0045
            dz += jowl_soft * 0.0045

            # 2. Broad wise forehead + calmly arched elder brow + 3 crisp horizontal chisel lines below brim!
            forehead_dome = math.exp(-((abs_t / 0.85) ** 2)) * math.exp(-(((v - 0.82) / 0.11) ** 2))
            dz += forehead_dome * 0.012
            brow_arch_v = 0.718 + 0.016 * math.exp(-(((du - 0.195) / 0.115) ** 2))
            brow_ridge = math.exp(-(((v - brow_arch_v) / 0.026) ** 2)) * math.exp(-((abs_t / 0.82) ** 2))
            dz += brow_ridge * 0.020
            glabella_dip = math.exp(-((du / 0.022) ** 2)) * math.exp(-(((v - 0.725) / 0.030) ** 2))
            dz -= glabella_dip * 0.0042
            for fv_line, depth in [(0.756, 0.0058), (0.794, 0.0052), (0.832, 0.0044)]:
                arch_v = fv_line + 0.008 * math.exp(-(((du - 0.18) / 0.14) ** 2)) - 0.006 * (du ** 1.6)
                fl = math.exp(-(((v - arch_v) / 0.0082) ** 2)) * math.exp(-((du / 0.31) ** 2))
                dz -= fl * depth

            # 3. Deep beveled orbital recess + slight upper-lid hood + iconic elder lower-lid pouch
            eye_dep = math.hypot((du - 0.175) / 0.120, (v - 0.655) / 0.066)
            if eye_dep < 1.35:
                cup = max(0.0, 1.0 - (eye_dep / 1.35) ** 2)
                dz -= (cup ** 1.25) * 0.024
                upper_hood = math.exp(-(((v - 0.700) / 0.014) ** 2)) * math.exp(-(((du - 0.178) / 0.095) ** 2))
                dz += upper_hood * 0.0065
                lid_pouch = math.exp(-(((v - 0.594) / 0.017) ** 2)) * math.exp(-(((du - 0.175) / 0.102) ** 2))
                dz += lid_pouch * 0.0095
                pouch_crease = math.exp(-(((v - 0.569) / 0.011) ** 2)) * math.exp(-(((du - 0.185) / 0.108) ** 2))
                dz -= pouch_crease * 0.0048

            # 4. Characteristic Elder Buffett Nose (sculpted straight bridge + full rounded tip + flared nostril wings)
            nose_v_mask = min(1.0, max(0.0, (v - 0.414) / 0.046)) * min(1.0, max(0.0, (0.716 - v) / 0.060))
            nose_bridge = math.exp(-((abs_t / 0.160) ** 2.3)) * nose_v_mask * (0.60 + 0.18 * math.exp(-(((v - 0.59) / 0.085) ** 2)))
            nose_tip = math.exp(-((abs_t / 0.195) ** 2.1)) * math.exp(-(((v - 0.474) / 0.045) ** 2))
            dz += nose_bridge * 0.041 + nose_tip * 0.027
            nostril_wing = math.exp(-(((abs_t - 0.168) / 0.062) ** 2)) * math.exp(-(((v - 0.448) / 0.024) ** 2))
            dz += nostril_wing * 0.0165
            alar_cut = math.exp(-(((abs_t - 0.222) / 0.034) ** 2)) * math.exp(-(((v - 0.448) / 0.022) ** 2))
            dz -= alar_cut * 0.0065
            nostril_under = math.exp(-(((abs_t - 0.110) / 0.040) ** 2)) * math.exp(-(((v - 0.422) / 0.012) ** 2))
            dz -= nostril_under * 0.0080
            under_nose = math.exp(-((abs_t / 0.21) ** 2)) * math.exp(-(((v - 0.406) / 0.015) ** 2))
            dz -= under_nose * 0.013

            # 5. Full Gentle Rounded Cheekbones (soft unified apple-cheek fullness — smooth in ALL 3/4 angles!)
            malar_cheek = math.exp(-(((abs_t - 0.50) / 0.31) ** 2)) * math.exp(-(((v - 0.488) / 0.088) ** 2))
            dr += malar_cheek * 0.0135
            dz += malar_cheek * 0.0195

            # 6. Iconic Deep Sweeping Curved Nasolabial / Smile Folds + Tapered Upper-Cheek Cushion (ZERO lower lump!)
            t_nl = min(1.0, max(0.0, (0.460 - v) / 0.285))
            nl_u = 0.092 + 0.132 * (t_nl ** 0.74)
            nl_env = min(1.0, max(0.0, (v - 0.172) / 0.052)) * min(1.0, max(0.0, (0.470 - v) / 0.040))
            nl_cush_env = min(1.0, max(0.0, (v - 0.265) / 0.115)) * min(1.0, max(0.0, (0.475 - v) / 0.040))
            nl_groove = math.exp(-(((du - nl_u) / 0.022) ** 2)) * nl_env
            nl_cushion = math.exp(-(((du - (nl_u + 0.048)) / 0.050) ** 2)) * nl_cush_env
            dz -= nl_groove * 0.0135
            dz += nl_cushion * 0.0095

            # 7. Restrained, Composed, Subtly Knowing Elder Mouth + Cupid's Bow + Mental Chin Fold
            philtrum = math.exp(-((du / 0.025) ** 2)) * math.exp(-(((v - 0.354) / 0.034) ** 2))
            dz -= philtrum * 0.0046
            mouth_lift = 0.018 * (min(1.0, max(0.0, (du - 0.075) / 0.125)) ** 1.60)
            mouth_bow = 0.004 * math.exp(-(((du - 0.038) / 0.026) ** 2)) - 0.0025 * math.exp(-((du / 0.018) ** 2))
            mouth_v = 0.268 + mouth_lift
            mouth_w = math.exp(-((du / 0.198) ** 4))
            lip_upper = math.exp(-(((v - (mouth_v + 0.017 + mouth_bow)) / 0.012) ** 2)) * mouth_w
            lip_lower = math.exp(-(((v - (mouth_v - 0.021)) / 0.014) ** 2)) * mouth_w
            mouth_cut = math.exp(-(((v - (mouth_v + mouth_bow * 0.5)) / 0.0085) ** 2)) * mouth_w
            mouth_dimple = math.exp(-(((du - 0.198) / 0.022) ** 2)) * math.exp(-(((v - 0.286) / 0.024) ** 2))
            dz += (lip_upper * 0.011 + lip_lower * 0.0145) - mouth_cut * 0.0135 - mouth_dimple * 0.0068
            mentolabial = math.exp(-(((v - 0.186) / 0.014) ** 2)) * math.exp(-((du / 0.150) ** 2))
            dz -= mentolabial * 0.0110

            # 8. Subtle Physical Hand-Carving Chisel Facet Relief (clean planar woodworking character)
            chisel_micro = (math.sin(du * 46.0 + v * 9.0) * math.cos(v * 20.0 - du * 12.0)) * 0.0014 * env_edge
            dz += chisel_micro

            rx_eff = max(0.01, base_rx + dr)
            rz_eff = max(0.01, base_rz + dr)
            gx = sin_t * rx_eff
            gz = cos_t * rz_eff + dz * (0.42 + 0.58 * max(0.0, cos_t))
            outer_pts[iv][iu] = Vector((gx, y, gz))

    # 1. Identify genuinely CUT-OUT hollow almond eye aperture cells directly in 3D, AND smoothly snap
    #    boundary vertices onto the exact continuous almond curve so eye holes are razor-smooth (zero stairs!)
    def eye_almond_sdf(gx, gy):
        ax = abs(gx)
        ex = (ax - 0.064) / 0.0276
        # Calm shrewd elder almond tilt
        ey_center = -0.004 + (ax - 0.064) * 0.042
        ey = (gy - ey_center) / 0.0150
        almond_pinch = max(0.38, 1.0 - 0.36 * ex * ex)
        return ex * ex + (ey / almond_pinch) ** 2

    active = [[True] * u_segs for _ in range(v_segs)]
    for iv in range(v_segs):
        for iu in range(u_segs):
            c = (outer_pts[iv][iu] + outer_pts[iv][iu + 1] + outer_pts[iv + 1][iu + 1] + outer_pts[iv + 1][iu]) * 0.25
            if eye_almond_sdf(c.x, c.y) < 1.0:
                active[iv][iu] = False

    # Smoothly project every eye-aperture boundary vertex onto the exact almond contour (zero staircase jaggies!)
    for iv in range(1, v_segs):
        for iu in range(1, u_segs):
            adj = (
                active[iv - 1][iu - 1],
                active[iv - 1][iu],
                active[iv][iu - 1],
                active[iv][iu],
            )
            if any(adj) and not all(adj):
                p = outer_pts[iv][iu]
                sx = 1.0 if p.x >= 0.0 else -1.0
                cx_e, cy_e = sx * 0.064, -0.004
                dx, dy = p.x - cx_e, p.y - cy_e
                if math.hypot(dx, dy) > 1e-5:
                    lo, hi = 0.25, 2.2
                    for _ in range(14):
                        mid = (lo + hi) * 0.5
                        if eye_almond_sdf(cx_e + dx * mid, cy_e + dy * mid) < 1.0:
                            lo = mid
                        else:
                            hi = mid
                    scale_r = (lo + hi) * 0.5
                    outer_pts[iv][iu] = Vector((cx_e + dx * scale_r, cy_e + dy * scale_r, p.z))

    # 2. Compute smooth inward offset strictly behind outer_pts (clamped vertical offset -> ZERO chin spikes!)
    out_v = [[None] * (u_segs + 1) for _ in range(v_segs + 1)]
    in_v = [[None] * (u_segs + 1) for _ in range(v_segs + 1)]
    norm_grid = [[None] * (u_segs + 1) for _ in range(v_segs + 1)]

    for iv in range(v_segs + 1):
        v = iv / v_segs
        for iu in range(u_segs + 1):
            u = iu / u_segs
            p = outer_pts[iv][iu]
            pu0 = outer_pts[iv][max(0, iu - 1)]
            pu1 = outer_pts[iv][min(u_segs, iu + 1)]
            pv0 = outer_pts[max(0, iv - 1)][iu]
            pv1 = outer_pts[min(v_segs, iv + 1)][iu]
            tu = pu1 - pu0
            tv = pv1 - pv0
            n_out = tu.cross(tv)
            radial_xz = Vector((p.x, 0.0, max(0.05, p.z))).normalized()
            if n_out.length < 1e-6:
                n_out = radial_xz.copy()
            else:
                n_out.normalize()
                if n_out.z < -0.15:
                    n_out = -n_out
            n_safe = (n_out * 0.55 + radial_xz * 0.45)
            n_safe.y = max(-0.18, min(0.18, n_safe.y))
            n_safe.normalize()
            norm_grid[iv][iu] = n_safe

            rim_prox = max(abs(u - 0.5) * 2.0, abs(v - 0.5) * 2.0)
            t_wall = 0.0185 + 0.0050 * (rim_prox ** 2)
            p_in = p - n_safe * t_wall
            if iv <= 2:
                p_in.y = max(p.y + 0.003 * (1.0 - iv * 0.3), p_in.y)
            elif iv >= v_segs - 2:
                p_in.y = min(p.y - 0.003 * (1.0 - (v_segs - iv) * 0.3), p_in.y)
            out_v[iv][iu] = bm_m.verts.new(gvec(p.x, p.y, p.z))
            in_v[iv][iu] = bm_m.verts.new(gvec(p_in.x, p_in.y, p_in.z))

    uv_m = bm_m.loops.layers.uv.verify()

    def make_uv_quad(v0, v1, v2, v3, uv0, uv1, uv2, uv3):
        f = bm_m.faces.new((v0, v1, v2, v3))
        f.loops[0][uv_m].uv = uv0
        f.loops[1][uv_m].uv = uv1
        f.loops[2][uv_m].uv = uv2
        f.loops[3][uv_m].uv = uv3
        return f

    # Build front carved mask shell & concave inner wooden shell (skipping open eye cutouts!)
    for iv in range(v_segs):
        v0, v1 = iv / v_segs, (iv + 1) / v_segs
        for iu in range(u_segs):
            if not active[iv][iu]:
                continue
            u0, u1 = iu / u_segs, (iu + 1) / u_segs
            make_uv_quad(
                out_v[iv][iu], out_v[iv][iu + 1], out_v[iv + 1][iu + 1], out_v[iv + 1][iu],
                (u0, v0), (u1, v0), (u1, v1), (u0, v1),
            )
            make_uv_quad(
                in_v[iv][iu], in_v[iv + 1][iu], in_v[iv + 1][iu + 1], in_v[iv][iu + 1],
                (u0, v0), (u0, v1), (u1, v1), (u1, v0),
            )

    # Stitch crisp carved 2cm inner wooden bevel walls around BOTH cut-out hollow eye apertures!
    for iv in range(v_segs):
        for iu in range(u_segs):
            if not active[iv][iu]:
                continue
            if iv > 0 and not active[iv - 1][iu]:
                make_uv_quad(
                    out_v[iv][iu], in_v[iv][iu], in_v[iv][iu + 1], out_v[iv][iu + 1],
                    (0.02, 0.50), (0.04, 0.50), (0.04, 0.52), (0.02, 0.52),
                )
            if iv < v_segs - 1 and not active[iv + 1][iu]:
                make_uv_quad(
                    out_v[iv + 1][iu + 1], in_v[iv + 1][iu + 1], in_v[iv + 1][iu], out_v[iv + 1][iu],
                    (0.02, 0.50), (0.04, 0.50), (0.04, 0.52), (0.02, 0.52),
                )
            if iu > 0 and not active[iv][iu - 1]:
                make_uv_quad(
                    out_v[iv + 1][iu], in_v[iv + 1][iu], in_v[iv][iu], out_v[iv][iu],
                    (0.02, 0.50), (0.04, 0.50), (0.04, 0.52), (0.02, 0.52),
                )
            if iu < u_segs - 1 and not active[iv][iu + 1]:
                make_uv_quad(
                    out_v[iv][iu + 1], in_v[iv][iu + 1], in_v[iv + 1][iu + 1], out_v[iv + 1][iu + 1],
                    (0.02, 0.50), (0.04, 0.50), (0.04, 0.52), (0.02, 0.52),
                )

    # Stitch crisp 2-step chamfered beveled wooden perimeter rim around ALL 4 outer edges of the hollow mask!
    def bridge_perimeter_bevel(pairs_out_in, outward_push_dir):
        mid_verts = []
        for v_o, v_i, p_o, n_o, tf in pairs_out_in:
            p_i_b = v_i.co
            p_i = Vector((p_i_b.x, p_i_b.z, -p_i_b.y))
            p_mid = (p_o + p_i) * 0.5 + outward_push_dir(p_o) * 0.0045
            mid_verts.append(bm_m.verts.new(gvec(p_mid.x, p_mid.y, p_mid.z)))
        for k in range(len(pairs_out_in) - 1):
            vo0, vi0, _, _, t0 = pairs_out_in[k]
            vo1, vi1, _, _, t1 = pairs_out_in[k + 1]
            vm0, vm1 = mid_verts[k], mid_verts[k + 1]
            make_uv_quad(vo0, vm0, vm1, vo1, (0.012, t0), (0.024, t0), (0.024, t1), (0.012, t1))
            make_uv_quad(vm0, vi0, vi1, vm1, (0.024, t0), (0.036, t0), (0.036, t1), (0.024, t1))

    bridge_perimeter_bevel(
        [(out_v[iv][0], in_v[iv][0], outer_pts[iv][0], norm_grid[iv][0], iv / v_segs) for iv in range(v_segs, -1, -1)],
        lambda p: Vector((-1.0, 0.0, 0.0)),
    )
    bridge_perimeter_bevel(
        [(out_v[iv][u_segs], in_v[iv][u_segs], outer_pts[iv][u_segs], norm_grid[iv][u_segs], iv / v_segs) for iv in range(v_segs + 1)],
        lambda p: Vector((1.0, 0.0, 0.0)),
    )
    bridge_perimeter_bevel(
        [(out_v[0][iu], in_v[0][iu], outer_pts[0][iu], norm_grid[0][iu], iu / u_segs) for iu in range(u_segs + 1)],
        lambda p: Vector((0.0, -1.0, 0.0)),
    )
    bridge_perimeter_bevel(
        [(out_v[v_segs][iu], in_v[v_segs][iu], outer_pts[v_segs][iu], norm_grid[v_segs][iu], iu / u_segs) for iu in range(u_segs, -1, -1)],
        lambda p: Vector((0.0, 1.0, 0.0)),
    )

    finalize_bm(bm_m, "mask_mesh", mat=mat_mask, parent=hat_root, auto_uv=False, smooth=True)

    # A2. Recessed Pitch-Black Hollow Cavity Backing behind open eye cutouts (strictly narrower than mask!)
    bm_soc = bmesh.new()
    for ex in (-0.064, 0.064):
        bm_add_sphere(bm_soc, 0.032, segs=16, rings=10, pos=(ex, -0.004, 0.072), scale=(1.25, 0.78, 0.35))
    finalize_bm(bm_soc, "eye_socket_void", mat=mat_void, parent=hat_root, smooth=True)

    # Tiny menacing pale-amber pinpoint eyes floating slightly BEHIND the carved wooden eye apertures (z=+0.104)!
    for ename, ex, emat in [("eye_left", -0.064, mat_eye_l), ("eye_right", 0.064, mat_eye_r)]:
        bm_e = bmesh.new()
        bm_add_sphere(bm_e, 0.0076, segs=18, rings=12)
        finalize_bm(bm_e, ename, mat=emat, parent=hat_root, loc=(ex, -0.003, 0.104), smooth=True)

    # A3. WARREN BUFFETT SIGNATURE VINTAGE THIN-RIMMED DOUBLE-FRAME GLASSES (`spectacles_mesh` + `spectacles_lenses`)
    #     Jewelry-smooth high-resolution thin brushed-gold executive navigator frames with dual brow/nose bridge bars,
    #     delicate nose-pad supports resting cleanly on the wooden bridge, and slender temple arms tucking
    #     discreetly past the hollow mask edge — 100% clear of the glowing eye apertures and ZERO Clearcoat!
    bm_sp = bmesh.new()
    bm_ln = bmesh.new()

    lens_cx_abs = 0.0680
    lens_cy = -0.0082
    lens_cz = 0.172
    lens_hw = 0.0448
    lens_hh = 0.0320
    frame_yaw_abs = 0.155   # Gentle panoramic wrap hugging mask curvature
    frame_pitch = 0.052     # Subtle authentic pantoscopic tilt

    def _buffett_lens_local(side_sign, ang):
        """Parametric classic Buffett vintage soft-navigator executive rim outline in local lens plane."""
        ca = math.cos(ang)
        sa = math.sin(ang)
        p_exp = 2.48
        sx = math.copysign(abs(ca) ** (2.0 / p_exp), ca)
        sy = math.copysign(abs(sa) ** (2.0 / p_exp), sa)
        lx = sx * lens_hw
        ly = sy * lens_hh
        if sy > 0.0:
            ly += 0.0018 * (sy ** 1.5) * (0.45 + 0.55 * (side_sign * sx))
        else:
            ly -= 0.0030 * ((-sy) ** 1.4) * (0.55 + 0.45 * (side_sign * sx))
            if side_sign * sx < 0.0:
                lx += side_sign * 0.0058 * ((-sy) ** 1.3) * ((-side_sign * sx) ** 1.1)
        return lx, ly

    def _lens_to_gltf(side_sign, lx, ly, dz_local=0.0):
        """Map local lens point (lx, ly, dz_local) into hat_root glTF coords."""
        cp, sp = math.cos(frame_pitch), math.sin(frame_pitch)
        y1 = ly * cp - dz_local * sp
        z1 = ly * sp + dz_local * cp
        yaw = side_sign * frame_yaw_abs
        cy, sy = math.cos(yaw), math.sin(yaw)
        gx = side_sign * lens_cx_abs + lx * cy + z1 * sy
        gy = lens_cy + y1
        gz = lens_cz - lx * sy + z1 * cy
        return Vector((gx, gy, gz))

    def _add_flat_wire_loop(bm, pts_gltf, half_w=0.00185, half_d=0.0029, center_gltf=None):
        """Sweep a jewelry-smooth 10-point chamfered rectangular-oval vintage eyeglass wire cross-section."""
        prof = [
            ( 1.00,  0.34), ( 0.78,  0.80), ( 0.34,  1.00), (-0.34,  1.00), (-0.78,  0.80),
            (-1.00,  0.34), (-1.00, -0.34), (-0.78, -0.80), (-0.34, -1.00), ( 0.34, -1.00),
            ( 0.78, -0.80), ( 1.00, -0.34),
        ]
        n = len(pts_gltf)
        rings = []
        for i in range(n):
            p_prev = pts_gltf[(i - 1) % n]
            p_cur = pts_gltf[i]
            p_next = pts_gltf[(i + 1) % n]
            tan = (p_next - p_prev).normalized()
            rad_out = (p_cur - center_gltf) if center_gltf is not None else Vector((p_cur.x, p_cur.y, 0.0))
            rad_out = (rad_out - tan * rad_out.dot(tan)).normalized()
            depth_dir = tan.cross(rad_out).normalized()
            if depth_dir.z < 0.0:
                depth_dir = -depth_dir
            ring = []
            for u_r, u_d in prof:
                pt = p_cur + rad_out * (u_r * half_w) + depth_dir * (u_d * half_d)
                ring.append(bm.verts.new(gvec(pt.x, pt.y, pt.z)))
            rings.append(ring)
        m_p = len(prof)
        for i in range(n):
            r0 = rings[i]
            r1 = rings[(i + 1) % n]
            for j in range(m_p):
                j1 = (j + 1) % m_p
                bm.faces.new((r0[j], r1[j], r1[j1], r0[j1]))

    rim_segs = 72
    for side_sign in (-1.0, 1.0):
        center_g = _lens_to_gltf(side_sign, 0.0, 0.0, 0.0)
        rim_pts = []
        for k in range(rim_segs):
            a = (k / rim_segs) * math.pi * 2.0
            lx, ly = _buffett_lens_local(side_sign, a)
            rim_pts.append(_lens_to_gltf(side_sign, lx, ly, 0.0))
        _add_flat_wire_loop(bm_sp, rim_pts, half_w=0.00185, half_d=0.0029, center_gltf=center_g)

        # Lightweight gently-convex meniscus glass lens filling the exact navigator contour (`spectacles_lenses`)
        l_segs = 44
        c_front = bm_ln.verts.new(gvec(*_lens_to_gltf(side_sign, 0.0, 0.0, 0.0032)))
        c_back = bm_ln.verts.new(gvec(*_lens_to_gltf(side_sign, 0.0, 0.0, 0.0014)))
        ring_mid_f, ring_out_f = [], []
        ring_mid_b, ring_out_b = [], []
        for k in range(l_segs):
            a = (k / l_segs) * math.pi * 2.0
            lx, ly = _buffett_lens_local(side_sign, a)
            lx_o, ly_o = lx * 0.976, ly * 0.976
            lx_m, ly_m = lx * 0.56, ly * 0.56
            ring_mid_f.append(bm_ln.verts.new(gvec(*_lens_to_gltf(side_sign, lx_m, ly_m, 0.0024))))
            ring_out_f.append(bm_ln.verts.new(gvec(*_lens_to_gltf(side_sign, lx_o, ly_o, 0.0005))))
            ring_mid_b.append(bm_ln.verts.new(gvec(*_lens_to_gltf(side_sign, lx_m, ly_m, 0.0007))))
            ring_out_b.append(bm_ln.verts.new(gvec(*_lens_to_gltf(side_sign, lx_o, ly_o, -0.0009))))
        for k in range(l_segs):
            k1 = (k + 1) % l_segs
            bm_ln.faces.new((c_front, ring_mid_f[k], ring_mid_f[k1]))
            bm_ln.faces.new((ring_mid_f[k], ring_out_f[k], ring_out_f[k1], ring_mid_f[k1]))
            bm_ln.faces.new((c_back, ring_mid_b[k1], ring_mid_b[k]))
            bm_ln.faces.new((ring_mid_b[k1], ring_out_b[k1], ring_out_b[k], ring_mid_b[k]))

        # Outer upper-corner vintage hinge end-piece + sleek temple arm hugging past hollow mask temple rim
        ang_out = math.radians(18.0) if side_sign > 0 else math.radians(162.0)
        ox_l, oy_l = _buffett_lens_local(side_sign, ang_out)
        p_lug_in = _lens_to_gltf(side_sign, ox_l, oy_l, 0.0)
        p_lug_out = p_lug_in + Vector((side_sign * 0.0090, 0.0004, -0.0042))
        bm_add_tube(bm_sp, [(p_lug_in.x, p_lug_in.y, p_lug_in.z), (p_lug_out.x, p_lug_out.y, p_lug_out.z)], radius=0.0024, radial_segs=10)
        temple_pts = [
            (p_lug_out.x, p_lug_out.y, p_lug_out.z),
            (side_sign * 0.132, p_lug_out.y + 0.002, p_lug_out.z - 0.026),
            (side_sign * 0.144, p_lug_out.y + 0.004, p_lug_out.z - 0.066),
            (side_sign * 0.148, p_lug_out.y + 0.003, p_lug_out.z - 0.106),
        ]
        bm_add_tube(bm_sp, temple_pts, radius=0.0017, radial_segs=10)

        # Delicate curved nose-pad arm + compact oval pad resting naturally on wooden nose bridge flank
        ang_pad = math.radians(166.0) if side_sign > 0 else math.radians(14.0)
        px_l, py_l = _buffett_lens_local(side_sign, ang_pad)
        p_pad_root = _lens_to_gltf(side_sign, px_l, py_l, -0.001)
        p_pad_mid = Vector((side_sign * 0.023, p_pad_root.y - 0.003, p_pad_root.z - 0.007))
        p_pad_tip = Vector((side_sign * 0.0175, p_pad_root.y - 0.008, p_pad_root.z - 0.011))
        bm_add_tube(bm_sp, [(p_pad_root.x, p_pad_root.y, p_pad_root.z), (p_pad_mid.x, p_pad_mid.y, p_pad_mid.z), (p_pad_tip.x, p_pad_tip.y, p_pad_tip.z)], radius=0.00105, radial_segs=8)
        bm_add_sphere(bm_sp, 0.0040, segs=12, rings=8, pos=(p_pad_tip.x, p_pad_tip.y, p_pad_tip.z), rot=(0.0, side_sign * 0.35, 0.0), scale=(0.45, 1.35, 0.85))

    # Classic Buffett Double-Bridge Bars:
    # (1) Upper thin straight-arched brow bar spanning inner-top shoulders of both rims
    p_top_l = _lens_to_gltf(-1.0, *_buffett_lens_local(-1.0, math.radians(52.0)), 0.0)
    p_top_r = _lens_to_gltf( 1.0, *_buffett_lens_local( 1.0, math.radians(128.0)), 0.0)
    brow_bar_pts = []
    for k in range(17):
        t = k / 16.0
        s_arc = math.sin(t * math.pi)
        bx = p_top_l.x + (p_top_r.x - p_top_l.x) * t
        by = p_top_l.y + 0.0018 * s_arc
        bz = p_top_l.z + 0.0075 * s_arc
        brow_bar_pts.append((bx, by, bz))
    bm_add_tube(bm_sp, brow_bar_pts, radius=0.00165, radial_segs=10)

    # (2) Lower arched saddle nose bridge resting gracefully across the carved wooden nose bridge
    p_br_l = _lens_to_gltf(-1.0, *_buffett_lens_local(-1.0, math.radians(18.0)), 0.0)
    p_br_r = _lens_to_gltf( 1.0, *_buffett_lens_local( 1.0, math.radians(162.0)), 0.0)
    nose_bridge_pts = []
    for k in range(17):
        t = k / 16.0
        s_arc = math.sin(t * math.pi)
        bx = p_br_l.x + (p_br_r.x - p_br_l.x) * t
        by = p_br_l.y + 0.0068 * s_arc
        bz = p_br_l.z + 0.0092 * s_arc
        nose_bridge_pts.append((bx, by, bz))
    bm_add_tube(bm_sp, nose_bridge_pts, radius=0.00185, radial_segs=10)

    finalize_bm(bm_sp, "spectacles_mesh", mat=mat_gold_wire, parent=hat_root, uv_scale=8.0, smooth=True)
    finalize_bm(bm_ln, "spectacles_lenses", mat=mat_lens, parent=hat_root, smooth=True)

    # A4. Finely Textured, Slightly Worn 1930s Charcoal Wool-Felt Homburg (`fedora_felt_body`)
    #     Includes natural pinched-crown creases & subtle worn/frayed brim edge nicks!
    bm_hat = bmesh.new()
    rad_segs = 56
    ring_segs = 22
    grid = []
    for iy in range(ring_segs + 1):
        v = iy / ring_segs
        row = []
        for ix in range(rad_segs):
            u = ix / rad_segs
            theta = u * math.pi * 2.0
            cos_t, sin_t = math.cos(theta), math.sin(theta)

            rx = 0.178 * (1.0 - 0.18 * (v ** 1.35))
            rz = 0.214 * (1.0 - 0.15 * (v ** 1.35))

            # Natural slightly asymmetric hand-pinched front crown dents + soft worn felt creases!
            front_mask = max(0.0, sin_t - 0.08) * (abs(cos_t) ** 0.72)
            pinch_band = math.sin(min(1.0, max(0.0, (v - 0.20) / 0.70)) * math.pi)
            asym_pinch = 1.0 + 0.10 * (1.0 if cos_t > 0 else -0.6)
            rx -= front_mask * pinch_band * 0.046 * asym_pinch
            # Soft diagonal handling wrinkles in the crown waist felt
            wear_crease = (
                math.sin(theta * 3.0 + v * 9.5) * 0.0038
                + math.cos(theta * 5.0 - v * 7.0) * 0.0022
            ) * math.sin(v * math.pi)
            rx += wear_crease
            rz += wear_crease * 0.85

            radial_scale = 1.0
            y = 0.064 + v * 0.275
            if v > 0.68:
                tv = (v - 0.68) / 0.32
                radial_scale = math.cos(tv * math.pi * 0.5)
                y = 0.064 + 0.68 * 0.275 + math.sin(tv * math.pi * 0.5) * 0.102
                center_prox = math.exp(-((cos_t * radial_scale * 2.9) ** 2))
                ridge = math.exp(-(((abs(cos_t) - 0.60) * 3.0) ** 2)) * 0.028 * math.sin(tv * math.pi)
                trench = 0.068 * center_prox * math.sin(min(1.0, tv * 1.15) * math.pi * 0.85)
                y += ridge - trench

            if iy == ring_segs:
                row.append(bm_hat.verts.new(gvec(0.0, y, 0.0)))
                break
            row.append(bm_hat.verts.new(gvec(cos_t * rx * radial_scale, y, sin_t * rz * radial_scale)))
        grid.append(row)

    for iy in range(ring_segs):
        r0, r1 = grid[iy], grid[iy + 1]
        if len(r1) == 1:
            for ix in range(rad_segs):
                ix1 = (ix + 1) % rad_segs
                bm_hat.faces.new((r0[ix], r0[ix1], r1[0]))
        else:
            for ix in range(rad_segs):
                ix1 = (ix + 1) % rad_segs
                bm_hat.faces.new((r0[ix], r0[ix1], r1[ix1], r1[ix]))

    crown_bot = bm_hat.verts.new(gvec(0.0, 0.064, 0.0))
    for ix in range(rad_segs):
        ix1 = (ix + 1) % rad_segs
        bm_hat.faces.new((crown_bot, grid[0][ix1], grid[0][ix]))

    # Helper for subtle lived-in brim edge wear & tiny vintage nicks (shared between felt brim & piping!)
    def brim_wear_offsets(theta, t_out):
        edge_w = max(0.0, (t_out - 0.62) / 0.38) ** 1.4
        # 3 subtle worn edge nicks along front-left, right-side, and rear-right brim rim
        def ang_bump(center_a, width_a):
            da = math.atan2(math.sin(theta - center_a), math.cos(theta - center_a))
            return math.exp(-((da / width_a) ** 2))
        nick = (
            ang_bump(2.15, 0.085) * 0.014
            + ang_bump(0.32, 0.095) * 0.011
            + ang_bump(4.65, 0.110) * 0.009
        ) * edge_w
        # Gentle organic hand-handled felt brim wave
        wave_y = (math.sin(theta * 3.0 + 0.4) * 0.0055 + math.cos(theta * 5.0 - 0.8) * 0.0032) * edge_w
        return -nick, wave_y

    brim_profile = [
        (0.00, 0.014), (0.18, 0.010), (0.40, 0.005), (0.64, 0.004), (0.82, 0.012),
        (0.94, 0.024), (1.00, 0.031), (1.028, 0.025), (1.022, 0.014), (0.99, 0.005),
        (0.84, -0.007), (0.60, -0.009), (0.30, -0.007), (0.00, -0.006),
    ]
    brim_rings = []
    b_segs = 64
    for t_out, ly in brim_profile:
        ring = []
        for ix in range(b_segs):
            theta = (ix / b_segs) * math.pi * 2.0
            cos_t, sin_t = math.cos(theta), math.sin(theta)
            dr_w, dy_w = brim_wear_offsets(theta, t_out)
            rx = 0.174 + t_out * 0.155 + dr_w
            rz = 0.210 + t_out * 0.170 + dr_w
            side_curl = (abs(cos_t) ** 1.55) * 0.044 * t_out
            front_dip = max(0.0, sin_t) * -0.040 * (t_out ** 1.2)
            back_lift = max(0.0, -sin_t) * 0.020 * t_out
            ring.append(bm_hat.verts.new(gvec(cos_t * rx, 0.066 + ly + side_curl + front_dip + back_lift + dy_w, sin_t * rz)))
        brim_rings.append(ring)

    n_bp = len(brim_rings)
    for ip in range(n_bp):
        r0, r1 = brim_rings[ip], brim_rings[(ip + 1) % n_bp]
        for ix in range(b_segs):
            ix1 = (ix + 1) % b_segs
            bm_hat.faces.new((r0[ix], r1[ix], r1[ix1], r0[ix1]))

    finalize_bm(bm_hat, "fedora_felt_body", mat=mat_felt, parent=hat_root, uv_scale=3.8, smooth=True, subsurf=1)

    # High-Res 64-seg Aged Subtly Frayed Grosgrain Hatband (derived directly from crown surface +4.5mm -> ZERO clipping!)
    bm_r = bmesh.new()
    r_rings = []
    for k_row in range(6):
        vr = 0.025 + (k_row / 5.0) * 0.265
        gy = 0.064 + vr * 0.275
        ring = []
        for ix in range(64):
            a = (ix / 64) * math.pi * 2.0
            ca, sa = math.cos(a), math.sin(a)
            # Exact crown waist radius + pinch + crease + constant 4.5mm ribbon thickness!
            rx_c = 0.178 * (1.0 - 0.18 * (vr ** 1.35))
            rz_c = 0.214 * (1.0 - 0.15 * (vr ** 1.35))
            front_m = max(0.0, sa - 0.08) * (abs(ca) ** 0.72)
            pinch_b = math.sin(min(1.0, max(0.0, (vr - 0.20) / 0.70)) * math.pi)
            asym_p = 1.0 + 0.10 * (1.0 if ca > 0 else -0.6)
            rx_c -= front_m * pinch_b * 0.046 * asym_p
            wear_c = (
                math.sin(a * 3.0 + vr * 9.5) * 0.0038
                + math.cos(a * 5.0 - vr * 7.0) * 0.0022
            ) * math.sin(vr * math.pi)
            rx_c += wear_c
            rz_c += wear_c * 0.85
            # Slight lip tuck at top/bottom edges of grosgrain band
            edge_tuck = 0.0038 if (k_row == 0 or k_row == 5) else 0.0052
            ring.append(bm_r.verts.new(gvec(ca * (rx_c + edge_tuck), gy, sa * (rz_c + edge_tuck))))
        r_rings.append(ring)
    for ir in range(len(r_rings) - 1):
        for ix in range(64):
            ix1 = (ix + 1) % 64
            bm_r.faces.new((r_rings[ir][ix], r_rings[ir][ix1], r_rings[ir + 1][ix1], r_rings[ir + 1][ix]))
    piping_pts = []
    for ix in range(64):
        theta = (ix / 64) * math.pi * 2.0
        cos_t, sin_t = math.cos(theta), math.sin(theta)
        dr_w, dy_w = brim_wear_offsets(theta, 1.022)
        rx = 0.174 + 1.022 * 0.155 + dr_w
        rz = 0.210 + 1.022 * 0.170 + dr_w
        side_curl = (abs(cos_t) ** 1.55) * 0.044 * 1.022
        front_dip = max(0.0, sin_t) * -0.040 * (1.022 ** 1.2)
        back_lift = max(0.0, -sin_t) * 0.020 * 1.022
        piping_pts.append((cos_t * rx, 0.066 + 0.022 + side_curl + front_dip + back_lift + dy_w, sin_t * rz))
    bm_add_tube(bm_r, piping_pts, radius=0.0066, radial_segs=8, closed=True)
    bm_add_box(bm_r, 0.022, 0.068, 0.024, pos=(-0.174, 0.110, -0.052), rot=(0, 0.30, 0), bevel=0.006, bevel_segs=2)
    bm_add_box(bm_r, 0.017, 0.058, 0.058, pos=(-0.178, 0.110, -0.014), rot=(0, 0.12, 0), bevel=0.006, bevel_segs=2)
    bm_add_box(bm_r, 0.017, 0.058, 0.058, pos=(-0.165, 0.110, -0.090), rot=(0, 0.48, 0), bevel=0.006, bevel_segs=2)
    finalize_bm(bm_r, "fedora_ribbon", mat=mat_ribbon, parent=hat_root, uv_scale=6.0, smooth=True)

    # Tucked high inside hat crown so hollow void behind the wooden mask stays unmistakably empty!
    bm_v = bmesh.new()
    bm_add_cyl(bm_v, 0.156, 0.140, 0.030, segs=20, pos=(0, 0.092, 0))
    bmesh.ops.transform(bm_v, matrix=Matrix.Diagonal((1.0, 1.15, 1.0, 1.0)), verts=bm_v.verts)
    finalize_bm(bm_v, "hat_inner_void", mat=mat_void, parent=hat_root, smooth=True)

    # =========================================================================
    # B. UPPER TRENCHCOAT ONLY (Structured Broad Shoulders, Collar, Sharp Lapels,
    #    Flush Epaulets & Upper Shoulder Storm-Cape — ZERO solid torso or sleeves!)
    # =========================================================================
    upper_trenchcoat = make_empty("upper_trenchcoat", loc=(0.0, 0.78, 0.0))

    bm_coat = bmesh.new()

    # B1. Thick Watertight Structured-Shoulder Storm-Cape / Mantle
    #     Broad horizontal tailored shoulder shelf (fv 0..0.42 -> rx 0.15..0.44) then steep draped cape (fv 0.42..1.0)!
    cape_u = 36
    cape_v = 14
    t_start = 0.24 * math.pi   # +X/+Z front-right open V-edge
    t_end = 1.76 * math.pi     # -X/+Z front-left open V-edge
    cape_out = []
    cape_in = []
    coat_thick = 0.016

    for iv in range(cape_v + 1):
        fv = iv / cape_v
        # Structured aristocratic shoulder profile: horizontal tailored shoulder deck, then smooth cape drape!
        if fv <= 0.40:
            s = fv / 0.40
            rx_base = 0.152 + 0.295 * (s ** 0.85)
            rz_base = 0.148 + 0.108 * (s ** 0.90)
            gy_base = 0.068 - 0.082 * (s ** 1.25)
        else:
            s = (fv - 0.40) / 0.60
            rx_base = 0.447 + 0.195 * (s ** 0.88)
            rz_base = 0.256 + 0.078 * (s ** 0.90)
            gy_base = -0.014 - 0.305 * (s ** 1.08)

        ro, ri = [], []
        for iu in range(cape_u + 1):
            fu = iu / cape_u
            theta = t_start + fu * (t_end - t_start)
            sx, cz = math.sin(theta), math.cos(theta)

            fold_amp = 0.022 * max(0.0, (fv - 0.30) / 0.70) ** 1.3
            drape_wave = math.cos(theta * 6.0) * fold_amp + math.sin(theta * 10.0) * (fold_amp * 0.32)

            gx = sx * (rx_base + drape_wave)
            gz = cz * (rz_base + drape_wave * 0.65)
            gy = gy_base - max(0.0, -cz) * 0.024 * fv + math.cos(theta * 4.0) * 0.008 * (fv ** 1.6)

            nx_in = -sx * coat_thick
            nz_in = -cz * coat_thick
            ny_in = -coat_thick * (0.85 if fv < 0.40 else 0.25)

            ro.append(bm_coat.verts.new(gvec(gx, gy, gz)))
            ri.append(bm_coat.verts.new(gvec(gx + nx_in, gy + ny_in, gz + nz_in)))
        cape_out.append(ro)
        cape_in.append(ri)

    for iv in range(cape_v):
        for iu in range(cape_u):
            bm_coat.faces.new((cape_out[iv][iu], cape_out[iv][iu + 1], cape_out[iv + 1][iu + 1], cape_out[iv + 1][iu]))
            bm_coat.faces.new((cape_in[iv][iu + 1], cape_in[iv][iu], cape_in[iv + 1][iu], cape_in[iv + 1][iu + 1]))
    for iu in range(cape_u):
        bm_coat.faces.new((cape_out[0][iu], cape_in[0][iu], cape_in[0][iu + 1], cape_out[0][iu + 1]))
        bm_coat.faces.new((cape_out[-1][iu + 1], cape_in[-1][iu + 1], cape_in[-1][iu], cape_out[-1][iu]))
    for iv in range(cape_v):
        bm_coat.faces.new((cape_out[iv][0], cape_out[iv + 1][0], cape_in[iv + 1][0], cape_in[iv][0]))
        bm_coat.faces.new((cape_in[iv][-1], cape_in[iv + 1][-1], cape_out[iv + 1][-1], cape_out[iv][-1]))

    # B2. High Dramatic Popped Upturned Trenchcoat Collar (snugly framing jaw & ears, flaring crisply!)
    col_u = 24
    col_v = 6
    col_t0, col_t1 = 0.22 * math.pi, 1.78 * math.pi
    col_out, col_in = [], []
    for iv in range(col_v + 1):
        fv = iv / col_v
        ro, ri = [], []
        for iu in range(col_u + 1):
            fu = iu / col_u
            theta = col_t0 + fu * (col_t1 - col_t0)
            sx, cz = math.sin(theta), math.cos(theta)
            side_taper = math.sin(min(1.0, max(0.0, fu)) * math.pi) ** 0.38
            h_col = 0.125 + 0.068 * side_taper
            flare = (fv ** 1.25) * (0.044 + 0.020 * abs(sx))
            rx = 0.150 + flare
            rz = 0.146 + flare * 0.85
            gy = 0.056 + fv * h_col
            ro.append(bm_coat.verts.new(gvec(sx * rx, gy, cz * rz)))
            ri.append(bm_coat.verts.new(gvec(sx * (rx - 0.015), gy - 0.003, cz * (rz - 0.015))))
        col_out.append(ro)
        col_in.append(ri)

    for iv in range(col_v):
        for iu in range(col_u):
            bm_coat.faces.new((col_out[iv][iu], col_out[iv][iu + 1], col_out[iv + 1][iu + 1], col_out[iv + 1][iu]))
            bm_coat.faces.new((col_in[iv][iu + 1], col_in[iv][iu], col_in[iv + 1][iu], col_in[iv + 1][iu + 1]))
    for iu in range(col_u):
        bm_coat.faces.new((col_out[-1][iu], col_out[-1][iu + 1], col_in[-1][iu + 1], col_in[-1][iu]))
        bm_coat.faces.new((col_in[0][iu], col_in[0][iu + 1], col_out[0][iu + 1], col_out[0][iu]))
    for iv in range(col_v):
        bm_coat.faces.new((col_out[iv][0], col_out[iv + 1][0], col_in[iv + 1][0], col_in[iv][0]))
        bm_coat.faces.new((col_in[iv][-1], col_in[iv + 1][-1], col_out[iv + 1][-1], col_out[iv][-1]))

    # B3. Sharp Tailored Notched Front Lapels seated FLUSH along the cape's front opening!
    for sx in (-1.0, 1.0):
        lapel_pts = [
            (sx * 0.108, 0.095),   # Inner neck break
            (sx * 0.258, 0.062),   # Crisp outer collar point
            (sx * 0.205, 0.016),   # Tailored lapel notch cutout
            (sx * 0.300, -0.025),  # Sharp wide lapel peak
            (sx * 0.228, -0.225),  # Outer sweep hugging front cape edge
            (sx * 0.132, -0.315),  # Lower dissolving V-hem tip
            (sx * 0.118, -0.055),  # Inner V-opening edge
        ]
        if sx < 0:
            lapel_pts = list(reversed(lapel_pts))
        lv = bm_add_extruded_poly_z(bm_coat, lapel_pts, -0.011, 0.011)
        # Hug front cape curvature tightly (zero forward gap in side view!)
        m_lap = gmat_trs(pos=(sx * 0.010, -0.012, 0.138), rot=(-0.24, sx * 0.38, -sx * 0.05))
        bmesh.ops.transform(bm_coat, matrix=m_lap, verts=lv)

        # B4. Tailored Shoulder Epaulet Straps seated FLUSH onto the structured shoulder shelf!
        #     At x=0.22..0.44, shoulder shelf drops from y=+0.052 to y=-0.010 -> midpoint y=+0.024, tilt -0.28 rad!
        bm_add_box(
            bm_coat,
            0.235,
            0.015,
            0.068,
            pos=(sx * 0.318, 0.024, 0.002),
            rot=(0.02, 0.0, -sx * 0.28),
            bevel=0.004,
        )

    finalize_bm(bm_coat, "trenchcoat_cape_mesh", mat=mat_coat_void, parent=upper_trenchcoat, uv_scale=2.8, smooth=True)

    # B5. Epaulet Concealed Obsidian Buttons (blends into shadow void — zero distracting shoulder highlights!)
    bm_ep_btn = bmesh.new()
    for sx in (-1.0, 1.0):
        bm_add_cyl(
            bm_ep_btn,
            0.016,
            0.018,
            0.010,
            segs=14,
            pos=(sx * 0.225, 0.054, 0.002),
            rot=(0.02, 0.0, -sx * 0.28),
        )
    finalize_bm(bm_ep_btn, "trenchcoat_epaulet_buttons", mat=mat_coat_void, parent=upper_trenchcoat, uv_scale=6.0, smooth=True)

    # B6. Pitch-Black Velvet Inner Throat Shadow Backing — strictly BELOW chin (world y <= 0.81, ZERO cheek clipping!)
    bm_cv2 = bmesh.new()
    throat_prof = [
        (0.0, -0.24),
        (0.105, -0.23),
        (0.112, -0.08),
        (0.108, 0.025),
        (0.0, 0.030),
    ]
    bm_add_lathe(bm_cv2, throat_prof, segs=22, pos=(0.0, 0.0, -0.022))
    finalize_bm(bm_cv2, "trenchcoat_inner_void", mat=mat_void, parent=upper_trenchcoat, smooth=True)

    # =========================================================================
    # C. DETACHED TAILORED BELTED CUFFS & SLENDER BLACK-LEATHER GLOVED HANDS
    #    Completely disconnected from upper_trenchcoat for independent card slams,
    #    desk rests, and curse flings!
    # =========================================================================
    _build_detached_gloved_hand(
        side_prefix="left",
        side_sign=-1.0,
        pivot_pos=(-0.44, 0.16, 0.52),
        mat_wool=mat_cuff_wool,
        mat_leather=mat_leather,
        mat_buckle=mat_buckle,
        mat_void=mat_void,
    )
    _build_detached_gloved_hand(
        side_prefix="right",
        side_sign=1.0,
        pivot_pos=(0.44, 0.16, 0.52),
        mat_wool=mat_cuff_wool,
        mat_leather=mat_leather,
        mat_buckle=mat_buckle,
        mat_void=mat_void,
    )

    return export_glb("enemy_black_mist_hat.glb")


# =============================================================================
# 2. pedestal_quantized.glb (V3.4 Ornate Neoclassical Central-Bank Instrument Plinth
#    with Flared Tiered Base Skirt, Fluted Bronze Corner Pilasters & Recessed Side Medallions)
# =============================================================================

def build_pedestal_quantized():
    reset_scene()
    mat_walnut = make_pbr_mat("mat_pedestal_walnut", tex_key="walnut_panel", metallic=0.04, roughness=0.44, normal_strength=1.05, coat_weight=0.22)
    mat_mahog = make_pbr_mat("mat_pedestal_mahogany", tex_key="mahogany", metallic=0.05, roughness=0.38, normal_strength=0.95, coat_weight=0.30)
    mat_brass = make_pbr_mat("mat_pedestal_brass", tex_key="brushed_brass", metallic=0.88, roughness=0.30, normal_strength=0.90)
    mat_bright = make_pbr_mat("mat_pedestal_bright_brass", tex_key="bright_brass", metallic=0.90, roughness=0.24, normal_strength=0.75)
    mat_screen = make_pbr_mat("mat_panel_screen", base_color=(0.85, 0.79, 0.66), metallic=0.06, roughness=0.42)
    mat_bulb = make_pbr_mat("mat_alarm_bulb", base_color=(0.82, 0.13, 0.13), emission=(0.48, 0.04, 0.04), emission_strength=0.65, metallic=0.08, roughness=0.14, coat_weight=0.8)

    W = 1.76
    H = 0.72
    Z_BACK = -0.60
    Z_FRONT_BOT = 0.62
    TILT_RAD = math.radians(15.0)
    Z_FRONT_TOP = Z_FRONT_BOT - (H - 0.07) * math.tan(TILT_RAD)

    # 1. Stepped architectural walnut chassis core + flared mahogany base skirt + carved side panels
    bm_w = bmesh.new()
    core_zy = [
        (Z_BACK, 0.06),
        (Z_FRONT_BOT, 0.06),
        (Z_FRONT_BOT, 0.095),
        (Z_FRONT_TOP, H - 0.015),
        (Z_BACK, H - 0.015),
    ]
    bm_add_extruded_poly_x(bm_w, core_zy, -(W - 0.07) * 0.5, (W - 0.07) * 0.5)
    bmesh.ops.bevel(bm_w, geom=bm_w.edges[:], offset=0.016, segments=2, affect='EDGES', clamp_overlap=True)
    # Recessed beveled architectural side wainscot panels (prominent in diagonal statue echelon!)
    for sx in (-1, 1):
        bm_add_box(bm_w, 0.028, 0.34, 0.74, pos=(sx * (W * 0.5 - 0.025), 0.39, -0.04), bevel=0.008, bevel_segs=2)
    # Recessed top deck walnut inlay flush at Y = 0.72
    bm_add_box(bm_w, W - 0.14, 0.024, Z_FRONT_TOP - Z_BACK - 0.10, pos=(0, H - 0.012, (Z_BACK + Z_FRONT_TOP) * 0.5))
    finalize_bm(bm_w, "pedestal_walnut_core", mat=mat_walnut, uv_scale=1.15)

    # 1B. Flared Neoclassical Lacquered-Mahogany Architectural Base Plinth Skirt & Bracket Feet
    #     Eliminates any raw "stacked block" silhouette, grounding every pedestal like museum furniture!
    bm_sk = bmesh.new()
    base_cz = (Z_BACK + Z_FRONT_BOT) * 0.5
    base_d = Z_FRONT_BOT - Z_BACK
    # Flared lower mahogany plinth step + beveled ogee waist skirt
    bm_add_box(bm_sk, W + 0.19, 0.036, base_d + 0.19, pos=(0, 0.018, base_cz), bevel=0.012, bevel_segs=2)
    bm_add_box(bm_sk, W + 0.11, 0.038, base_d + 0.11, pos=(0, 0.052, base_cz), bevel=0.010, bevel_segs=2)
    # 4 Ornate projecting neoclassical corner bracket foot blocks (visible in diagonal & close-up views!)
    for sx in (-1, 1):
        for sz in (-1, 1):
            fx = sx * (W * 0.5 + 0.055)
            fz = (Z_FRONT_BOT + 0.055) if sz > 0 else (Z_BACK - 0.055)
            bm_add_box(bm_sk, 0.24, 0.056, 0.24, pos=(fx, 0.028, fz), bevel=0.010, bevel_segs=2)
            bm_add_box(bm_sk, 0.18, 0.044, 0.18, pos=(fx - sx * 0.02, 0.070, fz - sz * 0.02), bevel=0.008, bevel_segs=2)
    for v in bm_sk.verts:
        if v.co.z < 0.0:
            v.co.z = 0.0
    finalize_bm(bm_sk, "pedestal_mahogany_skirt", mat=mat_mahog, uv_scale=1.25)

    # 2. Ornate Patinated-Bronze Architectural Hardware: Fluted Corner Columns, Stepped Cornice,
    #    Side Rosettes, Beveled Watchmaker Hood & Knurled Calibration Screws
    bm_b = bmesh.new()
    # Stepped patinated-bronze molding bands framing the flared mahogany skirt
    bm_add_box(bm_b, W + 0.21, 0.014, base_d + 0.21, pos=(0, 0.038, base_cz), bevel=0.004)
    bm_add_box(bm_b, W + 0.055, 0.026, base_d + 0.055, pos=(0, 0.082, base_cz), bevel=0.006, bevel_segs=2)

    # Top tray double-stepped architectural cornice & dentil gallery lip framing top deck at y = 0.72
    top_d = Z_FRONT_TOP - Z_BACK
    top_cz = (Z_BACK + Z_FRONT_TOP) * 0.5
    rim_h, rim_t = 0.050, 0.068
    bm_add_box(bm_b, W + 0.095, 0.024, top_d + 0.095, pos=(0, H - 0.036, top_cz), bevel=0.007, bevel_segs=2)
    bm_add_box(bm_b, W + 0.045, rim_h, rim_t, pos=(0, H - 0.007, Z_FRONT_TOP - rim_t * 0.35), bevel=0.007, bevel_segs=2)
    bm_add_box(bm_b, W + 0.045, rim_h, rim_t, pos=(0, H - 0.007, Z_BACK + rim_t * 0.35), bevel=0.007, bevel_segs=2)
    bm_add_box(bm_b, rim_t, rim_h, top_d + 0.035, pos=(-W * 0.5 + rim_t * 0.35, H - 0.007, top_cz), bevel=0.007, bevel_segs=2)
    bm_add_box(bm_b, rim_t, rim_h, top_d + 0.035, pos=(W * 0.5 - rim_t * 0.35, H - 0.007, top_cz), bevel=0.007, bevel_segs=2)

    # 4 Top brass corner gussets + turned acorn gallery finials
    for sx in (-1, 1):
        for sz in (-1, 1):
            cx = sx * (W * 0.5 - 0.048)
            cz = (Z_FRONT_TOP - 0.048) if sz > 0 else (Z_BACK + 0.048)
            bm_add_box(bm_b, 0.165, 0.018, 0.165, pos=(cx, H + 0.020, cz), bevel=0.004)
            bm_add_rivet(bm_b, 0.015, pos=(cx - sx * 0.048, H + 0.028, cz + sz * 0.048))
            bm_add_rivet(bm_b, 0.015, pos=(cx + sx * 0.048, H + 0.028, cz - sz * 0.048))
            # Subtle turned classical finial stud on each outer top corner
            fin_x = sx * (W * 0.5 - 0.015)
            fin_z = (Z_FRONT_TOP - 0.015) if sz > 0 else (Z_BACK + 0.015)
            bm_add_cyl(bm_b, 0.024, 0.032, 0.024, segs=14, pos=(fin_x, H + 0.036, fin_z))
            bm_add_sphere(bm_b, 0.024, segs=12, rings=8, pos=(fin_x, H + 0.056, fin_z), scale=(1.0, 1.15, 1.0))

    # 4 Fluted Neoclassical Patinated-Bronze Corner Columns (Pilasters) + Side Framed Medallions!
    slope_len = math.hypot(H - 0.08, Z_FRONT_BOT - Z_FRONT_TOP)
    slope_my = (0.08 + H) * 0.5
    slope_mz = (Z_FRONT_BOT + Z_FRONT_TOP) * 0.5
    for sx in (-1, 1):
        xp = sx * (W * 0.5 - 0.002)
        # Front sloped fluted cylindrical column + turned torus base & capital collars
        bm_add_cyl(bm_b, 0.042, 0.046, slope_len - 0.04, segs=12, pos=(xp, slope_my, slope_mz), rot=(-TILT_RAD, 0, 0))
        bm_add_torus(bm_b, 0.050, 0.014, maj_segs=16, min_segs=6, pos=(xp, 0.112, Z_FRONT_BOT - 0.012), rot=(-TILT_RAD, 0, 0))
        bm_add_torus(bm_b, 0.048, 0.014, maj_segs=16, min_segs=6, pos=(xp, H - 0.052, Z_FRONT_TOP + 0.008), rot=(-TILT_RAD, 0, 0))
        # Rear vertical fluted column + base & capital collars
        bm_add_cyl(bm_b, 0.042, 0.046, H - 0.09, segs=12, pos=(xp, H * 0.5, Z_BACK + 0.012))
        bm_add_torus(bm_b, 0.050, 0.014, maj_segs=16, min_segs=6, pos=(xp, 0.112, Z_BACK + 0.012))
        bm_add_torus(bm_b, 0.048, 0.014, maj_segs=16, min_segs=6, pos=(xp, H - 0.052, Z_BACK + 0.012))

        # Mitered bronze side picture-frame moldings + central embossed circular rosette medallion on BOTH sides!
        side_x = sx * (W * 0.5 - 0.006)
        bm_add_box(bm_b, 0.022, 0.024, 0.78, pos=(side_x, 0.568, -0.04), bevel=0.004)
        bm_add_box(bm_b, 0.022, 0.024, 0.78, pos=(side_x, 0.212, -0.04), bevel=0.004)
        bm_add_box(bm_b, 0.022, 0.36, 0.024, pos=(side_x, 0.390, 0.34), bevel=0.004)
        bm_add_box(bm_b, 0.022, 0.36, 0.024, pos=(side_x, 0.390, -0.42), bevel=0.004)
        rz = -math.pi * 0.5 if sx > 0 else math.pi * 0.5
        # Central turned patinated-bronze medallion rosette on each side panel
        bm_add_cyl(bm_b, 0.102, 0.114, 0.022, segs=24, pos=(sx * (W * 0.5 + 0.002), 0.39, -0.04), rot=(0, 0, rz))
        bm_add_torus(bm_b, 0.088, 0.012, maj_segs=24, min_segs=6, pos=(sx * (W * 0.5 + 0.012), 0.39, -0.04), rot=(0, 0, rz))
        bm_add_sphere(bm_b, 0.036, segs=12, rings=8, pos=(sx * (W * 0.5 + 0.014), 0.39, -0.04), scale=(0.45, 1.0, 1.0))
        for ry, rzp in [(0.24, 0.30), (0.24, -0.38), (0.54, 0.30), (0.54, -0.38)]:
            bm_add_rivet(bm_b, 0.014, pos=(sx * (W * 0.5 + 0.010), ry, rzp), rot=(0, 0, rz))

    # Front 15°-tilted hooded watchmaker brass bezel escutcheon + recessed display fillet + calibration thumbscrews
    ny, nz = math.sin(TILT_RAD), math.cos(TILT_RAD)
    uy, uz = math.cos(TILT_RAD), -math.sin(TILT_RAD)

    def on_slope(lx, ly, lz):
        return (lx, slope_my + ly * uy + lz * ny, slope_mz + ly * uz + lz * nz)

    esc_w, esc_h, bar_t, bar_d = 1.56, 0.48, 0.044, 0.044
    bm_add_box(bm_b, esc_w, bar_t, bar_d + 0.034, pos=on_slope(0, esc_h * 0.5 - bar_t * 0.5, 0.033), rot=(-TILT_RAD, 0, 0), bevel=0.008, bevel_segs=2)
    bm_add_box(bm_b, esc_w, bar_t, bar_d + 0.010, pos=on_slope(0, -esc_h * 0.5 + bar_t * 0.5, 0.023), rot=(-TILT_RAD, 0, 0), bevel=0.007, bevel_segs=2)
    bm_add_box(bm_b, bar_t, esc_h, bar_d + 0.010, pos=on_slope(-esc_w * 0.5 + bar_t * 0.5, 0, 0.023), rot=(-TILT_RAD, 0, 0), bevel=0.007, bevel_segs=2)
    bm_add_box(bm_b, bar_t, esc_h, bar_d + 0.010, pos=on_slope(esc_w * 0.5 - bar_t * 0.5, 0, 0.023), rot=(-TILT_RAD, 0, 0), bevel=0.007, bevel_segs=2)
    bm_add_box(bm_b, 0.036, esc_h - bar_t, bar_d + 0.008, pos=on_slope(0.445, 0, 0.022), rot=(-TILT_RAD, 0, 0), bevel=0.006, bevel_segs=2)
    bm_add_box(bm_b, esc_w - 0.02, esc_h - 0.02, 0.02, pos=on_slope(0, 0, 0.004), rot=(-TILT_RAD, 0, 0))
    bm_add_box(bm_b, 1.186, 0.016, 0.018, pos=on_slope(-0.155, 0.188, 0.028), rot=(-TILT_RAD, 0, 0), bevel=0.003)
    bm_add_box(bm_b, 1.186, 0.016, 0.018, pos=on_slope(-0.155, -0.188, 0.028), rot=(-TILT_RAD, 0, 0), bevel=0.003)

    for rx in (-esc_w * 0.5 + 0.024, 0.445, esc_w * 0.5 - 0.024):
        for ry in (-esc_h * 0.5 + 0.024, esc_h * 0.5 - 0.024):
            bm_add_rivet(bm_b, 0.013, pos=on_slope(rx, ry, 0.046), rot=(math.pi * 0.5 - TILT_RAD, 0, 0))

    for kx in (-0.54, -0.155, 0.22):
        bm_add_cyl(bm_b, 0.021, 0.023, 0.018, segs=14, pos=on_slope(kx, -esc_h * 0.5 + 0.022, 0.047), rot=(math.pi * 0.5 - TILT_RAD, 0, 0))

    # 6-Prong Crown Collar around rightmost alarm_bulb
    bulb_x = 0.605
    bm_add_cyl(bm_b, 0.118, 0.146, 0.052, segs=28, pos=on_slope(bulb_x, 0, 0.030), rot=(math.pi * 0.5 - TILT_RAD, 0, 0))
    bm_add_torus(bm_b, 0.114, 0.017, maj_segs=28, min_segs=8, pos=on_slope(bulb_x, 0, 0.054), rot=(math.pi * 0.5 - TILT_RAD, 0, 0))
    for k in range(6):
        pa = (k / 6.0) * math.pi * 2.0 + math.pi / 6.0
        bm_add_rivet(bm_b, 0.012, pos=on_slope(bulb_x + math.cos(pa) * 0.118, math.sin(pa) * 0.118, 0.062), rot=(math.pi * 0.5 - TILT_RAD, 0, 0))
    finalize_bm(bm_b, "pedestal_brass_hardware", mat=mat_brass, uv_scale=1.8, smooth=True)

    # Subtle bright-brass accent fillet along lower skirt edge & top deck rim (catches warm rim light!)
    bm_acc = bmesh.new()
    bm_add_box(bm_acc, W + 0.135, 0.010, 0.016, pos=(0, 0.070, Z_FRONT_BOT + 0.062), bevel=0.002)
    bm_add_box(bm_acc, 0.016, 0.010, base_d + 0.135, pos=(W * 0.5 + 0.062, 0.070, base_cz), bevel=0.002)
    bm_add_box(bm_acc, 0.016, 0.010, base_d + 0.135, pos=(-W * 0.5 - 0.062, 0.070, base_cz), bevel=0.002)
    finalize_bm(bm_acc, "pedestal_brass_fillets", mat=mat_bright, uv_scale=2.2)

    # Required Node 1: panel_screen (exact 512x160 3.2:1 [0,1] UV planar quad — 100% unobstructed!)
    make_uv_quad_obj("panel_screen", 1.152, 0.36, mat_screen, pos=on_slope(-0.155, 0, 0.024), rot=(-TILT_RAD, 0, 0))

    # Required Node 2: alarm_bulb (faceted ruby jewel glass dome)
    bm_bulb = bmesh.new()
    bm_add_sphere(bm_bulb, 0.098, segs=16, rings=8, scale=(1.0, 0.85, 1.0))
    finalize_bm(bm_bulb, "alarm_bulb", mat=mat_bulb, loc=on_slope(bulb_x, 0, 0.048), rot=(math.pi * 0.5 - TILT_RAD, 0, 0), smooth=False)

    return export_glb("pedestal_quantized.glb")


# =============================================================================
# 3. vital_ct_candle.glb (V3.4 Bold Unmistakable Burning Crimson Pillar Candle
#    + Dramatic Wax Cascades + Gleaming Brass Sconce + Prominent Blazing Flame)
# =============================================================================

def build_vital_ct_candle():
    reset_scene()
    mat_brass = make_pbr_mat("mat_candlestick_brass", tex_key="bright_brass", metallic=0.88, roughness=0.25, normal_strength=0.90)
    mat_ruler = make_pbr_mat("mat_brass_ruler", tex_key="brass_ruler", metallic=0.84, roughness=0.32, normal_strength=0.95)
    # Vivid scarlet-crimson cathedral wax with warm subsurface-like subtle glow so red candle POPS in moody lighting!
    mat_wax = make_pbr_mat(
        "mat_crimson_wax",
        tex_key="crimson_wax",
        metallic=0.02,
        roughness=0.28,
        normal_strength=0.95,
        emission=(0.56, 0.09, 0.05),
        emission_strength=0.14,
        coat_weight=0.38,
    )
    mat_wick = make_pbr_mat("mat_wick_char", base_color=(0.09, 0.08, 0.07), metallic=0.0, roughness=0.95)
    mat_flame = make_pbr_mat("mat_candle_flame_fallback", base_color=(1.0, 0.94, 0.68), emission=(1.0, 0.62, 0.18), emission_strength=2.8, roughness=0.2, alpha=0.92, double_sided=True)
    mat_ring = make_pbr_mat("mat_cut_preview_ring", base_color=(1.0, 0.22, 0.18), emission=(1.0, 0.16, 0.12), emission_strength=2.2, roughness=0.25)

    # 1. Gleaming Hand-Turned Brass Saucer Candlestick + Wide Scalloped Bobeche + Scroll Handle
    bm_s = bmesh.new()
    saucer_prof = [
        (0.0, 0.0), (0.37, 0.0), (0.42, 0.024), (0.51, 0.076), (0.558, 0.122),
        (0.574, 0.146), (0.532, 0.154), (0.486, 0.114), (0.34, 0.062), (0.215, 0.072),
        (0.175, 0.118), (0.148, 0.165), (0.205, 0.224), (0.222, 0.295), (0.305, 0.348),
        (0.312, 0.378), (0.265, 0.384), (0.226, 0.354), (0.218, 0.325), (0.0, 0.325),
    ]
    bm_add_lathe(bm_s, saucer_prof, segs=44)

    # 16 Sculpted Vertical Fluted Brass Ribs around the baluster stem + 24 embossed rim gallery beads!
    for k in range(16):
        a = (k / 16.0) * math.pi * 2.0
        bm_add_cyl(bm_s, 0.015, 0.018, 0.165, segs=8, pos=(math.cos(a) * 0.184, 0.228, math.sin(a) * 0.184))
    for k in range(24):
        a = (k / 24.0) * math.pi * 2.0
        bm_add_sphere(bm_s, 0.014, segs=10, rings=6, pos=(math.cos(a) * 0.556, 0.150, math.sin(a) * 0.556))
    # Prominent gleaming beaded bobeche collar ring framing the bold crimson pillar!
    bm_add_torus(bm_s, 0.302, 0.016, maj_segs=36, min_segs=10, pos=(0, 0.370, 0))

    # Graceful C-scroll finger ring handle on +X side with scrolled thumb-rest
    handle_pts = [
        (0.49, 0.095, 0.0), (0.59, 0.115, 0.0), (0.68, 0.165, 0.0), (0.728, 0.245, 0.0),
        (0.708, 0.328, 0.0), (0.635, 0.372, 0.0), (0.555, 0.355, 0.0), (0.508, 0.285, 0.0),
        (0.495, 0.190, 0.0), (0.480, 0.140, 0.0),
    ]
    bm_add_tube(bm_s, handle_pts, radius=0.023, radial_segs=12)
    bm_add_sphere(bm_s, 0.032, segs=12, rings=8, pos=(0.728, 0.340, 0.0), scale=(1.3, 0.85, 0.85))
    bm_add_sphere(bm_s, 0.020, segs=10, rings=6, pos=(0.755, 0.356, 0.0))

    # Slimmer refined scale-ruler mounting bracket & spire finial (clear of bold candle pillar!)
    bm_add_box(bm_s, 0.110, 0.044, 0.064, pos=(0.465, 0.022, -0.05), bevel=0.005)
    bm_add_box(bm_s, 0.092, 0.026, 0.028, pos=(0.465, 1.472, -0.05), bevel=0.004)
    bm_add_cyl(bm_s, 0.004, 0.022, 0.064, segs=12, pos=(0.465, 1.515, -0.05))
    finalize_bm(bm_s, "candlestick_holder", mat=mat_brass, uv_scale=2.2, smooth=True)

    # 2. Refined Slimmer Etched Brass 0-100 Vertical Scale Ruler (accents without competing with candle!)
    bm_r = bmesh.new()
    rw, rh, rd = 0.078, 1.42, 0.018
    rx0, ry0, rz0 = 0.465, 0.75, -0.05
    bm_add_box(bm_r, rw, rh, rd, pos=(rx0, ry0, rz0), bevel=0.003)
    uv_layer = bm_r.loops.layers.uv.verify()
    for f in bm_r.faces:
        for loop in f.loops:
            u = (loop.vert.co.x - (rx0 - rw * 0.5)) / rw
            v = (loop.vert.co.z - (ry0 - rh * 0.5)) / rh
            loop[uv_layer].uv = (max(0.0, min(1.0, u)), max(0.0, min(1.0, v)))
    finalize_bm(bm_r, "ruler_ticks", mat=mat_ruler, auto_uv=False)

    # 3. Required Node: candle_body (EMPTY pivot at exact glTF y=0.34, bold wax pillar local y in [0, 1.10])
    CANDLE_BASE_Y = 0.34
    CANDLE_FULL_H = 1.10
    candle_body = make_empty("candle_body", loc=(0.0, CANDLE_BASE_Y, 0.0))

    bm_w = bmesh.new()
    # 1.45x thicker bold crimson cathedral candle pillar with deep molten top dish!
    wax_prof = [
        (0.0, 0.0), (0.222, 0.0), (0.214, 0.09), (0.212, 0.28), (0.208, 0.60), (0.212, 0.88),
        (0.224, 1.032), (0.210, 1.096), (0.170, 1.098), (0.105, 1.040), (0.038, 1.024), (0.0, 1.022),
    ]
    bm_add_lathe(bm_w, wax_prof, segs=36)
    for v in bm_w.verts:
        gy = v.co.z
        if gy > 0.82:
            ang = math.atan2(-v.co.y, v.co.x)
            t = (gy - 0.82) / 0.28
            wave = (math.sin(ang * 3.0 + 0.5) * 0.032 + math.cos(ang * 5.0 - 0.9) * 0.018) * t
            v.co.z += wave

    # 15 Dramatic Sculpted Cascading Wax Rivulets & Thick Bulging Teardrops!
    drips = [
        (0.18, 0.56, 0.032), (0.62, 0.28, 0.024), (1.02, 0.46, 0.028), (1.46, 0.68, 0.034),
        (1.88, 0.34, 0.025), (2.30, 0.52, 0.030), (2.74, 0.42, 0.027), (3.18, 0.64, 0.033),
        (3.62, 0.30, 0.024), (4.04, 0.50, 0.029), (4.48, 0.72, 0.034), (4.92, 0.36, 0.025),
        (5.36, 0.58, 0.031), (5.76, 0.26, 0.023), (6.08, 0.44, 0.028),
    ]
    for ang, length, rad in drips:
        dx = math.cos(ang) * 0.212
        dz = math.sin(ang) * 0.212
        top_y = CANDLE_FULL_H - 0.024
        bot_y = max(0.06, top_y - length)
        d_pts = [
            (dx * 0.95, top_y, dz * 0.95),
            (dx * 1.06, top_y - length * 0.28, dz * 1.06),
            (dx * 1.03, top_y - length * 0.64, dz * 1.03),
            (dx * 1.08, bot_y, dz * 1.08),
        ]
        bm_add_tube(bm_w, d_pts, radius=rad * 0.84, radial_segs=10)
        bm_add_sphere(bm_w, rad * 1.28, segs=12, rings=8, pos=(dx * 1.08, bot_y, dz * 1.08), scale=(0.95, 1.50, 0.95))

    # Lush pooled molten wax apron overflowing around the candle base collar!
    for pa, pr in [(0.3, 0.044), (1.1, 0.052), (2.0, 0.040), (3.0, 0.050), (4.1, 0.046), (5.2, 0.048)]:
        bm_add_sphere(bm_w, pr, segs=12, rings=8, pos=(math.cos(pa) * 0.228, 0.028, math.sin(pa) * 0.228), scale=(1.22, 0.56, 1.22))

    finalize_bm(bm_w, "candle_wax_mesh", mat=mat_wax, parent=candle_body, uv_scale=2.6, smooth=True, subsurf=1)

    # Bold braided twisted charred wick (two intertwined helical strands!)
    bm_wk = bmesh.new()
    for phase in (0.0, math.pi):
        w_pts = []
        for s in range(7):
            ft = s / 6.0
            a = phase + ft * math.pi * 2.5
            w_pts.append((ft * 0.012 + math.cos(a) * 0.0046, 1.020 + ft * 0.132, ft * 0.006 + math.sin(a) * 0.0046))
        bm_add_tube(bm_wk, w_pts, radius=0.0064, radial_segs=8)
    finalize_bm(bm_wk, "candle_wick", mat=mat_wick, parent=candle_body, smooth=True)

    # 4. Required Node: candle_flame (LARGER unmistakable blazing teardrop with exact v in [0,1] UVs!)
    bm_f = bmesh.new()
    FLAME_H = 0.45
    f_prof = []
    for i in range(15):
        t = i / 14.0
        r = math.sin((t ** 0.65) * math.pi) * 0.116 * (1.0 - 0.22 * t)
        f_prof.append((max(0.0, r) if 0 < i < 14 else 0.0, t * FLAME_H))
    bm_add_lathe(bm_f, f_prof, segs=24, set_v_uv=True)
    finalize_bm(bm_f, "candle_flame", mat=mat_flame, loc=(0.01, CANDLE_BASE_Y + CANDLE_FULL_H + 0.025, 0.005), auto_uv=False, smooth=True)

    # 5. Required Node: cut_preview_ring (widened to r=0.285 to cleanly encircle bold candle pillar!)
    bm_c = bmesh.new()
    dash_n = 14
    arc_len = (math.pi * 2.0 / dash_n) * 0.56
    for i in range(dash_n):
        start_a = (i / dash_n) * math.pi * 2.0
        bm_add_torus(bm_c, 0.285, 0.018, maj_segs=6, min_segs=6, rot=(0, start_a, 0), arc=arc_len)
    finalize_bm(bm_c, "cut_preview_ring", mat=mat_ring, loc=(0, CANDLE_BASE_Y + CANDLE_FULL_H * 0.72, 0), smooth=True)

    return export_glb("vital_ct_candle.glb")


# =============================================================================
# 4. vital_fs_vaultbox.glb (V3.4 Panoramic Crystal-Glass Gold Bullion Chest
#    with Ultra-Clear Glass, Gleaming 24K Bullion Ingots & Ornate Lockplate)
# =============================================================================

def build_vital_fs_vaultbox():
    reset_scene()
    mat_brass = make_pbr_mat("mat_vault_brass", tex_key="brushed_brass", metallic=0.88, roughness=0.28, normal_strength=0.95)
    mat_bright = make_pbr_mat("mat_vault_bright_brass", tex_key="bright_brass", metallic=0.90, roughness=0.20, normal_strength=0.75)
    # Ultra-clear museum display glass (alpha=0.05, roughness=0.02) so gold bullion gleams unmistakably inside!
    mat_glass = make_pbr_mat("mat_vault_glass", base_color=(0.95, 0.98, 1.0), metallic=0.02, roughness=0.02, alpha=0.05, double_sided=True, coat_weight=1.0)
    mat_hazard = make_pbr_mat("mat_hazard_backplate", tex_key="hazard_steel", metallic=0.22, roughness=0.52, normal_strength=0.9)
    # Luminous 24K cast gold bullion with warm internal-vitrine luster so bars gleam even under low ambient chiaroscuro!
    mat_gold = make_pbr_mat(
        "mat_gold_bullion",
        tex_key="bullion_gold",
        metallic=0.86,
        roughness=0.18,
        normal_strength=0.95,
        emission=(0.88, 0.68, 0.22),
        emission_strength=0.32,
        coat_weight=0.25,
    )

    W, D, H, LID_Y, POST = 1.24, 0.86, 1.06, 0.86, 0.058

    bm_b = bmesh.new()
    # Heavy double-stepped beveled brass floor base + ornate corner feet
    bm_add_box(bm_b, W + 0.065, 0.042, D + 0.065, pos=(0, 0.021, 0), bevel=0.009, bevel_segs=2)
    bm_add_box(bm_b, W, 0.056, D, pos=(0, 0.060, 0), bevel=0.007, bevel_segs=2)

    # 4 slimmer corner columns (maximizing panoramic bullion view!) + riveted corner strap gussets
    for sx in (-1, 1):
        for sz in (-1, 1):
            cx = sx * (W * 0.5 - POST * 0.5)
            cz = sz * (D * 0.5 - POST * 0.5)
            bm_add_box(bm_b, POST, H - 0.08, POST, pos=(cx, 0.08 + (H - 0.08) * 0.5, cz), bevel=0.006, bevel_segs=2)
            for gy in (0.132, H - 0.060):
                bh = 0.115
                bm_add_box(bm_b, 0.145, bh, 0.024, pos=(sx * (W * 0.5 - 0.072), gy, sz * (D * 0.5 + 0.006)), bevel=0.004)
                bm_add_box(bm_b, 0.024, bh, 0.145, pos=(sx * (W * 0.5 + 0.006), gy, sz * (D * 0.5 - 0.072)), bevel=0.004)

            rx = math.pi * 0.5 if sz > 0 else -math.pi * 0.5
            rz = -math.pi * 0.5 if sx > 0 else math.pi * 0.5
            for gy in (0.132, 0.480, H - 0.058):
                bm_add_rivet(bm_b, 0.014, pos=(sx * (W * 0.5 - 0.036), gy, sz * (D * 0.5 + 0.018)), rot=(rx, 0, 0))
                bm_add_rivet(bm_b, 0.014, pos=(sx * (W * 0.5 + 0.018), gy, sz * (D * 0.5 - 0.036)), rot=(0, 0, rz))
            bm_add_rivet(bm_b, 0.014, pos=(sx * (W * 0.5 - 0.036), H + 0.006, sz * (D * 0.5 - 0.036)))

    # Mid-seam lid rim & top perimeter cornice frame
    for ry, t_rail in [(LID_Y, 0.056), (H - 0.032, 0.066)]:
        bm_add_box(bm_b, W + 0.026, t_rail, t_rail, pos=(0, ry, D * 0.5 - t_rail * 0.42), bevel=0.006, bevel_segs=2)
        bm_add_box(bm_b, W + 0.026, t_rail, t_rail, pos=(0, ry, -D * 0.5 + t_rail * 0.42), bevel=0.006, bevel_segs=2)
        bm_add_box(bm_b, t_rail, t_rail, D + 0.026, pos=(-W * 0.5 + t_rail * 0.42, ry, 0), bevel=0.006, bevel_segs=2)
        bm_add_box(bm_b, t_rail, t_rail, D + 0.026, pos=(W * 0.5 - t_rail * 0.42, ry, 0), bevel=0.006, bevel_segs=2)

    # Heavy Ornate Front Central-Bank Lockplate Escutcheon, Hinged Hasp & Mini Vault-Dial Medallion!
    bm_add_box(bm_b, 0.25, 0.165, 0.044, pos=(0, LID_Y + 0.040, D * 0.5 + 0.018), bevel=0.007, bevel_segs=2)
    bm_add_box(bm_b, 0.165, 0.235, 0.048, pos=(0, LID_Y - 0.056, D * 0.5 + 0.026), bevel=0.007, bevel_segs=2)
    bm_add_cyl(bm_b, 0.028, 0.028, 0.21, segs=14, pos=(0, LID_Y + 0.012, D * 0.5 + 0.046), rot=(0, 0, math.pi * 0.5))
    # Sculpted circular miniature bank-vault wheel dial on the front clasp
    bm_add_torus(bm_b, 0.046, 0.011, maj_segs=18, min_segs=8, pos=(0, LID_Y - 0.088, D * 0.5 + 0.056), rot=(math.pi * 0.5, 0, 0))
    bm_add_cyl(bm_b, 0.018, 0.020, 0.018, segs=12, pos=(0, LID_Y - 0.088, D * 0.5 + 0.054), rot=(math.pi * 0.5, 0, 0))
    for sa in (0.0, math.pi * 0.5):
        bm_add_box(bm_b, 0.088, 0.011, 0.011, pos=(0, LID_Y - 0.088, D * 0.5 + 0.056), rot=(0, 0, sa))
    for rx in (-0.088, 0.088):
        bm_add_rivet(bm_b, 0.014, pos=(rx, LID_Y + 0.082, D * 0.5 + 0.042), rot=(math.pi * 0.5, 0, 0))
        bm_add_rivet(bm_b, 0.013, pos=(rx * 0.62, LID_Y - 0.145, D * 0.5 + 0.052), rot=(math.pi * 0.5, 0, 0))

    # Sculpted Side Heavy Brass Bail Carrying Handles with circular mount rosettes
    for sx in (-1, 1):
        hx = sx * (W * 0.5 + 0.018)
        rz = -math.pi * 0.5 if sx > 0 else math.pi * 0.5
        bm_add_box(bm_b, 0.028, 0.095, 0.30, pos=(hx, 0.52, 0), bevel=0.006)
        bm_add_cyl(bm_b, 0.046, 0.052, 0.024, segs=16, pos=(hx + sx * 0.008, 0.52, 0), rot=(0, 0, rz))
        bail_pts = [
            (hx + sx * 0.012, 0.53, -0.112),
            (hx + sx * 0.052, 0.45, -0.100),
            (hx + sx * 0.060, 0.37, -0.058),
            (hx + sx * 0.060, 0.37, 0.058),
            (hx + sx * 0.052, 0.45, 0.100),
            (hx + sx * 0.012, 0.53, 0.112),
        ]
        bm_add_tube(bm_b, bail_pts, radius=0.018, radial_segs=10)

    # Rear barrel hinges + solid rear outer backing plate
    for hx in (-0.33, 0.33):
        bm_add_box(bm_b, 0.14, 0.135, 0.032, pos=(hx, LID_Y, -D * 0.5 - 0.012), bevel=0.005)
        bm_add_cyl(bm_b, 0.025, 0.025, 0.16, segs=12, pos=(hx, LID_Y, -D * 0.5 - 0.034), rot=(0, 0, math.pi * 0.5))
    bm_add_box(bm_b, W - 0.12, H - 0.14, 0.03, pos=(0, 0.08 + (H - 0.14) * 0.5, -D * 0.5 + 0.025))
    finalize_bm(bm_b, "vault_brass_cage", mat=mat_brass, uv_scale=2.0, smooth=True)

    # Reflective Polished Gold Interior Floor Tray + Subtle Front Accent Bullion Rail (frames 4x5 gold stack!)
    bm_tr = bmesh.new()
    bm_add_box(bm_tr, W - 0.14, 0.014, D - 0.14, pos=(0, 0.084, 0.0), bevel=0.003)
    bm_add_box(bm_tr, W - 0.18, 0.022, 0.036, pos=(0, 0.098, D * 0.5 - 0.11), bevel=0.004)
    finalize_bm(bm_tr, "vault_interior_gold_tray", mat=mat_bright, uv_scale=2.5)

    # Required Node 1: glass_case (ultra-clear thin panoramic museum crystal panes!)
    bm_g = bmesh.new()
    bm_add_box(bm_g, W - 0.12, LID_Y - 0.11, 0.012, pos=(0, (0.09 + LID_Y - 0.028) * 0.5, D * 0.5 - 0.032))
    bm_add_box(bm_g, W - 0.12, H - LID_Y - 0.09, 0.012, pos=(0, (LID_Y + 0.028 + H - 0.064) * 0.5, D * 0.5 - 0.032))
    for sx in (-1, 1):
        bm_add_box(bm_g, 0.012, LID_Y - 0.11, D - 0.12, pos=(sx * (W * 0.5 - 0.032), (0.09 + LID_Y - 0.028) * 0.5, 0))
        bm_add_box(bm_g, 0.012, H - LID_Y - 0.09, D - 0.12, pos=(sx * (W * 0.5 - 0.032), (LID_Y + 0.028 + H - 0.064) * 0.5, 0))
    bm_add_box(bm_g, W - 0.12, 0.012, D - 0.12, pos=(0, H - 0.034, 0))
    finalize_bm(bm_g, "glass_case", mat=mat_glass, uv_scale=1.0)

    # Required Node 2: hazard_backplate
    hb_w, hb_h = W - 0.14, LID_Y - 0.10
    make_uv_quad_obj("hazard_backplate", hb_w, hb_h, mat_hazard, pos=(0, 0.09 + hb_h * 0.5, -D * 0.5 + 0.052))

    # Required Node 3 & 4: ingot_anchor + high-specular faceted Central Bank Good-Delivery 24K bullion bar!
    ingot_anchor = make_empty("ingot_anchor", loc=(0.0, 0.088, 0.02))
    bm_i = bmesh.new()
    iw, ih, id_ = 0.178, 0.144, 0.258
    bw, tw = iw * 0.5, iw * 0.345
    bm_add_extruded_poly_z(bm_i, [(-bw, 0.0), (bw, 0.0), (tw, ih), (-tw, ih)], -id_ * 0.5, id_ * 0.5)
    # Wide 3-segment specular bevel catches highlights from every camera angle!
    bmesh.ops.bevel(bm_i, geom=bm_i.edges[:], offset=0.016, segments=3, affect='EDGES', clamp_overlap=True)
    # Stamped raised cartouche frame + 3 assay relief bars on top face of every bullion ingot
    bm_add_box(bm_i, iw * 0.48, 0.009, 0.018, pos=(0, ih, -id_ * 0.29), bevel=0.0025)
    bm_add_box(bm_i, iw * 0.48, 0.009, 0.018, pos=(0, ih, id_ * 0.29), bevel=0.0025)
    for az in (-0.038, 0.0, 0.038):
        bm_add_box(bm_i, iw * 0.36, 0.010, 0.013, pos=(0, ih + 0.001, az), bevel=0.002)
    min_z = min(v.co.z for v in bm_i.verts)
    bmesh.ops.transform(bm_i, matrix=Matrix.Translation((0, 0, -min_z)), verts=bm_i.verts)
    finalize_bm(bm_i, "ingot_prototype", mat=mat_gold, parent=ingot_anchor, uv_scale=4.0, smooth=True)

    return export_glb("vital_fs_vaultbox.glb")


# =============================================================================
# 5. vital_ro_factory.glb (V3.4 Bold Terracotta-Red Brick + Tall Twin Smokestacks
#    + High-Contrast Lit Arched Windows & Sawtooth Skylights)
# =============================================================================

def build_vital_ro_factory():
    reset_scene()
    mat_stone = make_pbr_mat("mat_stone_plinth", tex_key="limestone", metallic=0.02, roughness=0.78, normal_strength=0.95)
    # Bolder terracotta red brick with subtle warm ambient lift so brick never disappears into shadow!
    mat_brick = make_pbr_mat(
        "mat_red_brick",
        tex_key="red_brick",
        metallic=0.03,
        roughness=0.80,
        normal_strength=1.20,
        emission=(0.24, 0.075, 0.042),
        emission_strength=0.07,
    )
    mat_brick_trim = make_pbr_mat(
        "mat_dark_brick",
        tex_key="red_brick",
        metallic=0.04,
        roughness=0.84,
        normal_strength=1.10,
        emission=(0.18, 0.055, 0.030),
        emission_strength=0.05,
    )
    mat_roof = make_pbr_mat("mat_slate_roof", tex_key="corrugated_slate", metallic=0.20, roughness=0.66, normal_strength=1.10)
    mat_iron = make_pbr_mat("mat_factory_iron", tex_key="cast_iron", metallic=0.76, roughness=0.48, normal_strength=0.95)
    mat_skylight = make_pbr_mat(
        "mat_factory_skylight",
        base_color=(1.0, 0.85, 0.48),
        emission=(1.0, 0.72, 0.26),
        emission_strength=1.40,
        metallic=0.08,
        roughness=0.22,
    )

    PLINTH_H = 0.092

    # 1. Stepped beveled pale-limestone plinth + window stone sills/lintels/arches
    bm_st = bmesh.new()
    bm_add_box(bm_st, 1.52, 0.056, 1.00, pos=(0, 0.028, 0), bevel=0.008, bevel_segs=2)
    bm_add_box(bm_st, 1.44, 0.040, 0.92, pos=(0, 0.072, 0), bevel=0.006, bevel_segs=2)

    # 2. Main 3-Story Gabled Red-Brick Hall + Left Annex + Right 4-Bay Sawtooth Workshop + 2 Tall Smokestacks
    bm_br = bmesh.new()
    bm_tr = bmesh.new()
    bm_rf = bmesh.new()
    bm_ir = bmesh.new()
    bm_sk = bmesh.new()

    hall_w, hall_d, hall_x, hall_z = 0.56, 0.56, -0.20, 0.03
    wall_h, gable_peak = 0.72, 0.90

    hall_pts = [
        (hall_x - hall_w * 0.5, PLINTH_H),
        (hall_x + hall_w * 0.5, PLINTH_H),
        (hall_x + hall_w * 0.5, PLINTH_H + wall_h),
        (hall_x, PLINTH_H + gable_peak),
        (hall_x - hall_w * 0.5, PLINTH_H + wall_h),
    ]
    bm_add_extruded_poly_z(bm_br, hall_pts, hall_z - hall_d * 0.5, hall_z + hall_d * 0.5)

    # Projecting brick pilasters, pale limestone floor string courses & gable cornice
    for px in (-0.465, -0.290, -0.110, 0.065):
        bm_add_box(bm_tr, 0.036, wall_h, 0.028, pos=(px, PLINTH_H + wall_h * 0.5, hall_z + hall_d * 0.5 + 0.008), bevel=0.003)
    for dy_c in (wall_h - 0.018, wall_h - 0.046):
        bm_add_box(bm_tr, hall_w + 0.045, 0.022, hall_d + 0.045, pos=(hall_x, PLINTH_H + dy_c, hall_z), bevel=0.003)
    bm_add_box(bm_st, hall_w + 0.036, 0.026, hall_d + 0.036, pos=(hall_x, PLINTH_H + 0.268, hall_z), bevel=0.003)
    bm_add_box(bm_st, hall_w + 0.036, 0.026, hall_d + 0.036, pos=(hall_x, PLINTH_H + 0.498, hall_z), bevel=0.003)

    # Prominent Gable Oculus Factory Window (warm-lit circular bullseye framed in pale limestone!)
    oc_y = PLINTH_H + wall_h + 0.068
    oc_z = hall_z + hall_d * 0.5 + 0.010
    bm_add_torus(bm_st, 0.056, 0.014, maj_segs=20, min_segs=6, pos=(hall_x, oc_y, oc_z), rot=(math.pi * 0.5, 0, 0))
    bm_add_cyl(bm_sk, 0.048, 0.048, 0.010, segs=18, pos=(hall_x, oc_y, oc_z + 0.002), rot=(math.pi * 0.5, 0, 0))
    bm_add_box(bm_ir, 0.009, 0.096, 0.012, pos=(hall_x, oc_y, oc_z + 0.006))
    bm_add_box(bm_ir, 0.096, 0.009, 0.012, pos=(hall_x, oc_y, oc_z + 0.006))

    # Gable slate roof slopes + ridge monitor cupola + cast-iron exhaust ventilator
    g_ang = math.atan2(gable_peak - wall_h, hall_w * 0.5)
    s_len = math.hypot(hall_w * 0.5 + 0.045, gable_peak - wall_h + 0.016)
    bm_add_box(bm_rf, s_len, 0.030, hall_d + 0.06, pos=(hall_x - hall_w * 0.25, PLINTH_H + (wall_h + gable_peak) * 0.5 + 0.015, hall_z), rot=(0, 0, g_ang), bevel=0.004)
    bm_add_box(bm_rf, s_len, 0.030, hall_d + 0.06, pos=(hall_x + hall_w * 0.25, PLINTH_H + (wall_h + gable_peak) * 0.5 + 0.015, hall_z), rot=(0, 0, -g_ang), bevel=0.004)
    # Tight ridge cap sealing the gable roof apex seamlessly
    bm_add_box(bm_rf, 0.074, 0.042, hall_d + 0.064, pos=(hall_x, PLINTH_H + gable_peak + 0.008, hall_z), bevel=0.004)
    bm_add_box(bm_rf, 0.072, 0.058, hall_d * 0.65, pos=(hall_x, PLINTH_H + gable_peak + 0.026, hall_z), bevel=0.005)
    bm_add_cyl(bm_ir, 0.025, 0.030, 0.058, segs=14, pos=(hall_x, PLINTH_H + gable_peak + 0.074, hall_z + 0.05))
    bm_add_cyl(bm_ir, 0.004, 0.048, 0.034, segs=14, pos=(hall_x, PLINTH_H + gable_peak + 0.118, hall_z + 0.05))
    bm_add_box(bm_tr, 0.064, 0.12, 0.064, pos=(hall_x + 0.16, PLINTH_H + gable_peak - 0.01, hall_z - 0.14), bevel=0.004)

    # Left lean-to boiler annex + iron pipe elbow
    annex_pts = [(-0.65, PLINTH_H), (-0.47, PLINTH_H), (-0.47, PLINTH_H + 0.36), (-0.65, PLINTH_H + 0.24)]
    bm_add_extruded_poly_z(bm_br, annex_pts, -0.20, 0.26)
    bm_add_box(bm_rf, 0.24, 0.025, 0.50, pos=(-0.56, PLINTH_H + 0.31, 0.03), rot=(0, 0, 0.56), bevel=0.003)
    bm_add_tube(bm_ir, [(-0.56, PLINTH_H + 0.30, -0.08), (-0.56, PLINTH_H + 0.45, -0.08), (-0.47, PLINTH_H + 0.45, -0.08)], radius=0.015, radial_segs=8)

    # Right 4-Bay High-Crest Sawtooth-Roof Workshop Wing + Warm-Lit Clerestory Skylights!
    wing_x0, wing_w, wing_d, wing_z, wing_h = 0.08, 0.60, 0.52, 0.01, 0.38
    bay_n = 4
    bay_w = wing_w / bay_n
    tooth_h = 0.235
    bm_add_box(bm_br, wing_w, wing_h, wing_d, pos=(wing_x0 + wing_w * 0.5, PLINTH_H + wing_h * 0.5, wing_z))
    bm_add_box(bm_st, wing_w + 0.028, 0.024, wing_d + 0.030, pos=(wing_x0 + wing_w * 0.5, PLINTH_H + wing_h - 0.012, wing_z), bevel=0.003)
    for b in range(bay_n):
        bx0 = wing_x0 + b * bay_w
        tooth_pts = [(bx0, PLINTH_H + wing_h), (bx0 + bay_w, PLINTH_H + wing_h), (bx0 + bay_w * 0.20, PLINTH_H + wing_h + tooth_h)]
        bm_add_extruded_poly_z(bm_br, tooth_pts, wing_z - (wing_d - 0.02) * 0.5, wing_z + (wing_d - 0.02) * 0.5)

        l_len = math.hypot(bay_w * 0.80, tooth_h) + 0.024
        l_ang = math.atan2(tooth_h, bay_w * 0.80)
        bm_add_box(bm_rf, l_len, 0.024, wing_d + 0.036, pos=(bx0 + bay_w * 0.60, PLINTH_H + wing_h + tooth_h * 0.51, wing_z), rot=(0, 0, -l_ang), bevel=0.003)

        st_len = math.hypot(bay_w * 0.20, tooth_h) + 0.012
        st_ang = math.atan2(tooth_h, bay_w * 0.20)
        # Warm backlit clerestory skylight strip mounted proud of iron glazing frame so it glows cleanly!
        bm_add_box(bm_ir, st_len, 0.020, wing_d + 0.008, pos=(bx0 + bay_w * 0.105, PLINTH_H + wing_h + tooth_h * 0.50, wing_z), rot=(0, 0, st_ang))
        bm_add_box(bm_sk, st_len * 0.78, 0.022, wing_d - 0.07, pos=(bx0 + bay_w * 0.088, PLINTH_H + wing_h + tooth_h * 0.515, wing_z), rot=(0, 0, st_ang))
        bm_add_box(bm_tr, 0.026, wing_h + 0.015, 0.024, pos=(bx0 + bay_w, PLINTH_H + wing_h * 0.5, wing_z + wing_d * 0.5 + 0.007), bevel=0.002)

    bm_add_cyl(bm_ir, 0.018, 0.022, 0.28, segs=12, pos=(wing_x0 + wing_w - 0.04, PLINTH_H + wing_h + 0.22, wing_z - 0.14))

    # TALLER ICONIC TWIN TAPERED RED-BRICK SMOKESTACKS (STACK_TOP_Y = 1.66, +20% taller & bolder!)
    # High-contrast pale-limestone triple-corbel chimney crowns + 5 iron tension hoops + ladder!
    stacks = [("chimney_smoke_a", -0.37, -0.24), ("chimney_smoke_b", -0.17, -0.24)]
    STACK_TOP_Y = 1.66
    for idx_s, (sname, sx, sz) in enumerate(stacks):
        bm_add_box(bm_tr, 0.190, 0.36, 0.190, pos=(sx, PLINTH_H + 0.18, sz), bevel=0.007, bevel_segs=2)
        bm_add_box(bm_st, 0.215, 0.036, 0.215, pos=(sx, PLINTH_H + 0.36, sz), bevel=0.005)
        shaft_h = STACK_TOP_Y - (PLINTH_H + 0.34)
        bm_add_cyl(bm_br, 0.058, 0.088, shaft_h, segs=24, pos=(sx, PLINTH_H + 0.34 + shaft_h * 0.5, sz))
        # High-contrast pale-limestone triple-stepped corbeled chimney crown (reads instantly in dark room!)
        bm_add_cyl(bm_st, 0.080, 0.066, 0.044, segs=24, pos=(sx, STACK_TOP_Y - 0.026, sz))
        bm_add_cyl(bm_tr, 0.068, 0.062, 0.032, segs=24, pos=(sx, STACK_TOP_Y - 0.064, sz))
        bm_add_cyl(bm_st, 0.072, 0.064, 0.024, segs=24, pos=(sx, STACK_TOP_Y - 0.092, sz))
        bm_add_cyl(bm_ir, 0.068, 0.074, 0.022, segs=24, pos=(sx, STACK_TOP_Y + 0.005, sz))
        for frac in (0.18, 0.36, 0.54, 0.72, 0.88):
            by = PLINTH_H + 0.34 + shaft_h * frac
            br = 0.088 - (0.088 - 0.058) * frac + 0.006
            bm_add_cyl(bm_ir, br, br, 0.024, segs=24, pos=(sx, by, sz))
        if idx_s == 0:
            for r_step in range(9):
                ry_l = PLINTH_H + 0.44 + r_step * 0.125
                bm_add_box(bm_ir, 0.042, 0.009, 0.014, pos=(sx - 0.076, ry_l, sz), bevel=0.001)

    # Central Arched Factory Loading Doors + stone surround + corrugated loading canopy
    bm_add_box(bm_st, 0.182, 0.026, 0.038, pos=(hall_x, PLINTH_H + 0.013, hall_z + hall_d * 0.5 + 0.014))
    bm_add_box(bm_ir, 0.140, 0.195, 0.022, pos=(hall_x, PLINTH_H + 0.100, hall_z + hall_d * 0.5 + 0.008))
    bm_add_box(bm_rf, 0.188, 0.016, 0.082, pos=(hall_x, PLINTH_H + 0.212, hall_z + hall_d * 0.5 + 0.038), rot=(0.24, 0, 0), bevel=0.002)

    # 3. 12 Larger High-Contrast Warm-Lit Arched Window Panes (window_group_01..12) + Limestone Archivolts!
    windows = [
        ("01", -0.375, PLINTH_H + 0.530, hall_z + hall_d * 0.5 + 0.015, 0.104, 0.155),
        ("02", -0.200, PLINTH_H + 0.540, hall_z + hall_d * 0.5 + 0.015, 0.108, 0.165),
        ("03", -0.025, PLINTH_H + 0.530, hall_z + hall_d * 0.5 + 0.015, 0.104, 0.155),
        ("04", -0.375, PLINTH_H + 0.305, hall_z + hall_d * 0.5 + 0.015, 0.104, 0.155),
        ("05", -0.200, PLINTH_H + 0.305, hall_z + hall_d * 0.5 + 0.015, 0.108, 0.155),
        ("06", -0.025, PLINTH_H + 0.305, hall_z + hall_d * 0.5 + 0.015, 0.104, 0.155),
        ("07", -0.375, PLINTH_H + 0.055, hall_z + hall_d * 0.5 + 0.015, 0.104, 0.165),
        ("08", -0.025, PLINTH_H + 0.055, hall_z + hall_d * 0.5 + 0.015, 0.104, 0.165),
        ("09", wing_x0 + bay_w * 0.5, PLINTH_H + 0.075, wing_z + wing_d * 0.5 + 0.015, 0.112, 0.228),
        ("10", wing_x0 + bay_w * 1.5, PLINTH_H + 0.075, wing_z + wing_d * 0.5 + 0.015, 0.112, 0.228),
        ("11", wing_x0 + bay_w * 2.5, PLINTH_H + 0.075, wing_z + wing_d * 0.5 + 0.015, 0.112, 0.228),
        ("12", wing_x0 + bay_w * 3.5, PLINTH_H + 0.075, wing_z + wing_d * 0.5 + 0.015, 0.112, 0.228),
    ]

    for wid, wx, wy, wz, ww, wh in windows:
        # Contrasting pale-limestone projecting sill + arched crown hood + 2x3 dark-iron muntin grid!
        bm_add_box(bm_st, ww + 0.038, 0.024, 0.040, pos=(wx, wy - 0.010, wz - 0.002), bevel=0.003)
        bm_add_box(bm_st, ww + 0.026, 0.022, 0.028, pos=(wx, wy + wh + 0.006, wz - 0.004), bevel=0.003)
        bm_add_box(bm_ir, 0.010, wh * 0.92, 0.010, pos=(wx, wy + wh * 0.46, wz + 0.005))
        bm_add_box(bm_ir, ww * 0.94, 0.010, 0.010, pos=(wx, wy + wh * 0.34, wz + 0.005))
        bm_add_box(bm_ir, ww * 0.94, 0.010, 0.010, pos=(wx, wy + wh * 0.64, wz + 0.005))

        # Distinct arched window glass mesh with its OWN unshared material & bright warm-amber default glow!
        wmat = make_pbr_mat(f"mat_window_{wid}", base_color=(1.0, 0.86, 0.48), emission=(1.0, 0.72, 0.26), emission_strength=1.65, metallic=0.08, roughness=0.22)
        bm_win = bmesh.new()
        hw = ww * 0.5
        rect_h = max(0.01, wh - hw)
        pts = [(-hw, 0.0), (hw, 0.0), (hw, rect_h)]
        for k in range(1, 9):
            a = (k / 8.0) * math.pi
            pts.append((math.cos(a) * hw, rect_h + math.sin(a) * hw))
        verts = [bm_win.verts.new(gvec(px, py, 0.0)) for px, py in pts]
        bm_win.faces.new(verts)
        finalize_bm(bm_win, f"window_group_{wid}", mat=wmat, loc=(wx, wy, wz), uv_scale=4.0, desired_normal_gltf=(0, 0, 1))

    finalize_bm(bm_st, "factory_stone_plinth", mat=mat_stone, uv_scale=1.6)
    finalize_bm(bm_br, "factory_brick_walls", mat=mat_brick, uv_scale=2.2)
    finalize_bm(bm_tr, "factory_brick_trim", mat=mat_brick_trim, uv_scale=2.4)
    finalize_bm(bm_rf, "factory_roofs", mat=mat_roof, uv_scale=2.5)
    finalize_bm(bm_ir, "factory_iron_details", mat=mat_iron, uv_scale=2.5)
    finalize_bm(bm_sk, "factory_skylight_glass", mat=mat_skylight, uv_scale=3.0)

    for sname, sx, sz in stacks:
        make_empty(sname, loc=(sx, STACK_TOP_Y + 0.02, sz))

    return export_glb("vital_ro_factory.glb")


# =============================================================================
# 6. banker_lamp.glb (Weighted Brass/Walnut Base + Emerald Glass Shade + Chain)
# =============================================================================

def build_banker_lamp():
    reset_scene()
    mat_walnut = make_pbr_mat("mat_lamp_walnut", tex_key="walnut_panel", metallic=0.04, roughness=0.45, normal_strength=0.9)
    mat_brass = make_pbr_mat("mat_lamp_brass", tex_key="brushed_brass", metallic=0.88, roughness=0.28, normal_strength=0.85)
    mat_bright = make_pbr_mat("mat_lamp_chain_brass", tex_key="bright_brass", metallic=0.92, roughness=0.22, normal_strength=0.6)
    mat_emerald = make_pbr_mat("mat_emerald_glass", base_color=(0.11, 0.44, 0.26), emission=(0.05, 0.24, 0.13), emission_strength=0.75, metallic=0.06, roughness=0.12, coat_weight=0.95)
    mat_bulb = make_pbr_mat("mat_lamp_inner_bulb", base_color=(1.0, 0.96, 0.85), emission=(1.0, 0.88, 0.62), emission_strength=2.8, roughness=0.2)

    bm_w = bmesh.new()
    bm_add_cyl(bm_w, 0.50, 0.54, 0.078, segs=28, pos=(0, 0.095, 0))
    finalize_bm(bm_w, "lamp_walnut_base_inlay", mat=mat_walnut, uv_scale=1.6, smooth=True)

    bm_b = bmesh.new()
    base_prof = [
        (0.0, 0.0), (0.595, 0.0), (0.595, 0.044), (0.545, 0.068), (0.495, 0.132),
        (0.445, 0.162), (0.315, 0.204), (0.215, 0.254), (0.148, 0.290), (0.168, 0.348),
        (0.105, 0.408), (0.084, 0.448), (0.0, 0.448),
    ]
    bm_add_lathe(bm_b, base_prof, segs=36)
    # 16 classical fluted brass ribs up the lower pedestal & rotary dimmer switch key on front plinth!
    for k in range(16):
        a = (k / 16.0) * math.pi * 2.0
        bm_add_cyl(bm_b, 0.010, 0.012, 0.135, segs=8, pos=(math.cos(a) * 0.112, 0.355, math.sin(a) * 0.112))
    bm_add_torus(bm_b, 0.568, 0.014, maj_segs=32, min_segs=8, pos=(0, 0.050, 0))
    # Winged vintage rotary dimmer knob at front base
    bm_add_cyl(bm_b, 0.032, 0.036, 0.042, segs=12, pos=(0, 0.175, 0.39), rot=(0.45, 0, 0))
    bm_add_box(bm_b, 0.088, 0.022, 0.016, pos=(0, 0.202, 0.405), rot=(0.45, 0, 0), bevel=0.003)

    neck_pts = [
        (0, 0.42, 0.0), (0, 0.68, -0.04), (0, 0.98, -0.08), (0, 1.28, -0.05),
        (0, 1.50, 0.04), (0, 1.65, 0.18), (0, 1.64, 0.36),
    ]
    bm_add_tube(bm_b, neck_pts, radius=0.048, radial_segs=14)
    # Decorative turned brass collar rings along gooseneck column
    for cy_r, cz_r in [(0.62, -0.032), (1.06, -0.072), (1.42, 0.004)]:
        bm_add_torus(bm_b, 0.054, 0.012, maj_segs=18, min_segs=6, pos=(0, cy_r, cz_r))

    shade_center = (0.0, 1.56, 0.48)
    shade_pitch = 0.28
    bm_add_cyl(bm_b, 0.084, 0.072, 0.115, segs=16, pos=(0, 1.62, 0.36), rot=(math.pi * 0.5, 0, 0))
    bm_add_box(bm_b, 1.20, 0.042, 0.042, pos=(0, 1.64, 0.38), bevel=0.006)
    for sx in (-1, 1):
        bm_add_box(bm_b, 0.042, 0.042, 0.22, pos=(sx * 0.59, 1.60, 0.45), rot=(shade_pitch, 0, 0), bevel=0.006)
        bm_add_cyl(bm_b, 0.062, 0.062, 0.058, segs=18, pos=(sx * 0.618, 1.555, 0.48), rot=(0, 0, math.pi * 0.5))
        bm_add_torus(bm_b, 0.044, 0.012, maj_segs=16, min_segs=6, pos=(sx * 0.665, 1.555, 0.48), rot=(0, 0, math.pi * 0.5))
        bm_add_cyl(bm_b, 0.032, 0.032, 0.095, segs=12, pos=(sx * 0.652, 1.555, 0.48), rot=(0, 0, math.pi * 0.5))
    bm_add_cyl(bm_b, 0.068, 0.068, 0.145, segs=14, pos=(0, 1.56, 0.43), rot=(shade_pitch, 0, math.pi * 0.5))
    finalize_bm(bm_b, "lamp_brass_stand", mat=mat_brass, uv_scale=2.0, smooth=True)

    # Warm glowing inner bulb
    bm_lb = bmesh.new()
    bm_add_sphere(bm_lb, 0.09, segs=14, rings=10, pos=(0, 1.52, 0.47), scale=(1.35, 0.92, 0.92))
    finalize_bm(bm_lb, "lamp_inner_bulb", mat=mat_bulb, smooth=True)

    # Required Node 1: lamp_shade (curved cased emerald glass trough with refined scalloped lip & end cheeks)
    bm_sh = bmesh.new()
    shade_w = 1.14
    arch_segs = 22
    r_out, r_in = 0.305, 0.278
    pts_zy = []
    for i in range(arch_segs + 1):
        a = -0.20 + (i / arch_segs) * (math.pi + 0.40)
        pts_zy.append((math.cos(a) * r_out, math.sin(a) * r_out * 0.88 - 0.06))
    for i in range(arch_segs, -1, -1):
        a = -0.20 + (i / arch_segs) * (math.pi + 0.40)
        pts_zy.append((math.cos(a) * r_in, math.sin(a) * r_in * 0.88 - 0.06))
    bm_add_extruded_poly_x(bm_sh, pts_zy, -shade_w * 0.5, shade_w * 0.5)

    cheek_zy = [(math.cos(-0.20 + (i / arch_segs) * (math.pi + 0.40)) * r_out,
                 math.sin(-0.20 + (i / arch_segs) * (math.pi + 0.40)) * r_out * 0.88 - 0.06)
                for i in range(arch_segs + 1)]
    bm_add_extruded_poly_x(bm_sh, cheek_zy, -shade_w * 0.5 - 0.014, -shade_w * 0.5 + 0.014)
    bm_add_extruded_poly_x(bm_sh, cheek_zy, shade_w * 0.5 - 0.014, shade_w * 0.5 + 0.014)
    finalize_bm(bm_sh, "lamp_shade", mat=mat_emerald, loc=shade_center, rot=(shade_pitch, 0, 0), uv_scale=1.6, smooth=True)

    # Required Node 2: pull_chain (pivot at socket underside [0.24, 1.46, 0.42] + turned acorn finial)
    bm_ch = bmesh.new()
    for i in range(13):
        bm_add_sphere(bm_ch, 0.0135, segs=8, rings=6, pos=(0, -i * 0.036, 0))
    finial_prof = [
        (0.0, -0.595), (0.016, -0.578), (0.030, -0.542), (0.036, -0.506),
        (0.028, -0.494), (0.034, -0.484), (0.022, -0.466), (0.0, -0.454),
    ]
    bm_add_lathe(bm_ch, finial_prof, segs=16)
    finalize_bm(bm_ch, "pull_chain", mat=mat_bright, loc=(0.24, 1.46, 0.42), smooth=True)

    return export_glb("banker_lamp.glb")


# =============================================================================
# 7. enacted_stamp.glb (Turned Lacquered Mahogany Handle + Brass Ferrule)
# =============================================================================

def build_enacted_stamp():
    reset_scene()
    mat_mahog = make_pbr_mat("mat_stamp_mahogany", tex_key="mahogany", metallic=0.05, roughness=0.28, normal_strength=0.85, coat_weight=0.65)
    mat_brass = make_pbr_mat("mat_stamp_brass", tex_key="brushed_brass", metallic=0.88, roughness=0.30, normal_strength=0.85)
    mat_rubber = make_pbr_mat("mat_stamp_rubber", base_color=(0.35, 0.095, 0.085), metallic=0.02, roughness=0.86)

    stamp_root = make_empty("stamp_root")

    # 1. Crimson-inked rubber die pad resting flush at y = 0
    bm_r = bmesh.new()
    bm_add_box(bm_r, 0.70, 0.028, 0.32, pos=(0, 0.020, 0), bevel=0.004)
    bm_add_box(bm_r, 0.68, 0.008, 0.022, pos=(0, 0.004, 0.14))
    bm_add_box(bm_r, 0.68, 0.008, 0.022, pos=(0, 0.004, -0.14))
    bm_add_box(bm_r, 0.022, 0.008, 0.28, pos=(-0.33, 0.004, 0))
    bm_add_box(bm_r, 0.022, 0.008, 0.28, pos=(0.33, 0.004, 0))
    finalize_bm(bm_r, "stamp_rubber_pad", mat=mat_rubber, parent=stamp_root)

    # 2. Stepped beveled mahogany block + ergonomic turned Subsurf handle
    bm_m = bmesh.new()
    bm_add_box(bm_m, 0.75, 0.102, 0.37, pos=(0, 0.085, 0), bevel=0.018, bevel_segs=2)
    bm_add_box(bm_m, 0.65, 0.068, 0.29, pos=(0, 0.164, 0), bevel=0.016, bevel_segs=2)
    handle_prof = [
        (0.0, 0.28), (0.096, 0.28), (0.080, 0.35), (0.068, 0.44), (0.078, 0.54),
        (0.120, 0.65), (0.168, 0.76), (0.184, 0.85), (0.168, 0.935), (0.118, 0.992),
        (0.055, 1.018), (0.0, 1.024),
    ]
    bm_add_lathe(bm_m, handle_prof, segs=28)
    finalize_bm(bm_m, "stamp_mahogany_body", mat=mat_mahog, parent=stamp_root, uv_scale=2.2, smooth=True)

    # 3. Fluted aged-brass ferrule collar + front riveted index plate + apex pin
    bm_b = bmesh.new()
    ferrule_prof = [
        (0.0, 0.188), (0.148, 0.188), (0.148, 0.218), (0.126, 0.232),
        (0.126, 0.262), (0.108, 0.278), (0.106, 0.308), (0.088, 0.314), (0.0, 0.314),
    ]
    bm_add_lathe(bm_b, ferrule_prof, segs=26)
    bm_add_box(bm_b, 0.37, 0.058, 0.018, pos=(0, 0.095, 0.188), bevel=0.004)
    bm_add_rivet(bm_b, 0.012, pos=(-0.155, 0.095, 0.197), rot=(math.pi * 0.5, 0, 0))
    bm_add_rivet(bm_b, 0.012, pos=(0.155, 0.095, 0.197), rot=(math.pi * 0.5, 0, 0))
    bm_add_sphere(bm_b, 0.028, segs=12, rings=8, pos=(0, 1.026, 0), scale=(1.0, 0.55, 1.0))
    finalize_bm(bm_b, "stamp_brass_ferrule", mat=mat_brass, parent=stamp_root, uv_scale=3.0, smooth=True)

    return export_glb("enacted_stamp.glb")


# =============================================================================
# 8. trinity_plaque.glb (V3.4 Close-Up Museum Obsidian & Cast-Bronze Stele for Req #16)
# =============================================================================

def build_trinity_plaque():
    reset_scene()
    mat_obsidian = make_pbr_mat("mat_trinity_obsidian", tex_key="obsidian_stele", metallic=0.14, roughness=0.40, normal_strength=0.95, coat_weight=0.42)
    mat_bronze = make_pbr_mat("mat_trinity_bronze", tex_key="hammered_brass", metallic=0.84, roughness=0.38, normal_strength=1.0)
    mat_brass = make_pbr_mat("mat_trinity_filigree", tex_key="bright_brass", metallic=0.90, roughness=0.24, normal_strength=0.85)
    mat_iron = make_pbr_mat("mat_trinity_medallion", tex_key="cast_iron", metallic=0.78, roughness=0.44, normal_strength=0.95)

    R = 0.74
    v_top = (0.0, -R)
    v_bl = (-R * math.sin(math.pi / 3.0), R * 0.5)
    v_br = (R * math.sin(math.pi / 3.0), R * 0.5)
    verts = [v_top, v_bl, v_br]

    # 1. Sculpted Chamfered Dark-Obsidian Triangular Stele Plinth (bevel_segs=3 for crisp Req #16 close-up!)
    bm_ob = bmesh.new()
    R_stele = 0.96
    stele_pts = []
    for k in range(3):
        a_mid = -math.pi * 0.5 + (k / 3.0) * math.pi * 2.0
        for da in (-0.20, 0.20):
            a = a_mid + da
            stele_pts.append((math.cos(a) * R_stele, math.sin(a) * R_stele))
    st_top = [bm_ob.verts.new(gvec(px, 0.048, pz)) for (px, pz) in stele_pts]
    st_bot = [bm_ob.verts.new(gvec(px * 1.06, 0.000, pz * 1.06)) for (px, pz) in stele_pts]
    bm_ob.faces.new(list(reversed(st_top)))
    bm_ob.faces.new(st_bot)
    ns = len(stele_pts)
    for i in range(ns):
        i1 = (i + 1) % ns
        bm_ob.faces.new((st_bot[i], st_bot[i1], st_top[i1], st_top[i]))
    bmesh.ops.bevel(bm_ob, geom=bm_ob.edges[:], offset=0.012, segments=3, affect='EDGES', clamp_overlap=True)
    for v in bm_ob.verts:
        if v.co.z < 0.0:
            v.co.z = 0.0
    finalize_bm(bm_ob, "trinity_obsidian_stele", mat=mat_obsidian, uv_scale=1.4, smooth=True)

    bm_br = bmesh.new()
    bm_fi = bmesh.new()

    for i in range(3):
        a, b = verts[i], verts[(i + 1) % 3]
        mx, mz = (a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5
        length = math.hypot(b[0] - a[0], b[1] - a[1])
        ang = math.atan2(b[0] - a[0], b[1] - a[1])
        bm_add_box(bm_br, 0.168, 0.054, length, pos=(mx, 0.058, mz), rot=(0, ang, 0), bevel=0.010, bevel_segs=2)
        bm_add_box(bm_fi, 0.054, 0.022, length * 0.86, pos=(mx, 0.090, mz), rot=(0, ang, 0), bevel=0.005, bevel_segs=2)
        spoke_ang = math.atan2(a[0], a[1])
        bm_add_box(bm_br, 0.088, 0.046, R * 0.88, pos=(a[0] * 0.5, 0.054, a[1] * 0.5), rot=(0, spoke_ang, 0), bevel=0.007, bevel_segs=2)
        bm_add_box(bm_fi, 0.028, 0.019, R * 0.72, pos=(a[0] * 0.5, 0.080, a[1] * 0.5), rot=(0, spoke_ang, 0), bevel=0.004)

    # High-res 48-seg central sculpted equilibrium medallion housing + engraved compass rings + 12 studs
    bm_add_cyl(bm_br, 0.300, 0.336, 0.070, segs=48, pos=(0, 0.058, 0))
    bm_add_torus(bm_fi, 0.276, 0.026, maj_segs=48, min_segs=10, pos=(0, 0.096, 0))
    bm_add_torus(bm_fi, 0.198, 0.013, maj_segs=36, min_segs=8, pos=(0, 0.094, 0))
    bm_add_cyl(bm_fi, 0.098, 0.132, 0.038, segs=3, pos=(0, 0.100, 0), rot=(0, math.pi, 0))
    for k in range(12):
        a = (k / 12.0) * math.pi * 2.0
        bm_add_rivet(bm_fi, 0.013, pos=(math.cos(a) * 0.238, 0.097, math.sin(a) * 0.238))

    # High-res 36-seg corner socket cups + 8-claw filigree bezel rivets!
    for vx, vz in verts:
        bm_add_cyl(bm_br, 0.266, 0.302, 0.074, segs=36, pos=(vx, 0.060, vz))
        bm_add_torus(bm_fi, 0.264, 0.012, maj_segs=36, min_segs=8, pos=(vx, 0.096, vz))
        for k in range(8):
            a = (k / 8.0) * math.pi * 2.0
            bm_add_rivet(bm_fi, 0.014, pos=(vx + math.cos(a) * 0.238, 0.100, vz + math.sin(a) * 0.238))

    finalize_bm(bm_br, "trinity_bronze_frame", mat=mat_bronze, uv_scale=1.8, smooth=True)
    finalize_bm(bm_fi, "trinity_brass_filigree", mat=mat_brass, uv_scale=2.4, smooth=True)

    bm_c = bmesh.new()
    bm_add_cyl(bm_c, 0.244, 0.244, 0.024, segs=40, pos=(0, 0.086, 0))
    finalize_bm(bm_c, "trinity_center_medallion", mat=mat_iron, uv_scale=2.4, smooth=True)

    # Required Nodes: node_fixed_fx, node_free_capital, node_indep_monetary (museum faceted cabochon medallions!)
    node_specs = [
        ("node_fixed_fx", (v_top[0], 0.092, v_top[1]), "mat_trinity_fixed_fx"),
        ("node_free_capital", (v_bl[0], 0.092, v_bl[1]), "mat_trinity_free_capital"),
        ("node_indep_monetary", (v_br[0], 0.092, v_br[1]), "mat_trinity_indep_monetary"),
    ]
    for nname, npos, mname in node_specs:
        nmat = make_pbr_mat(mname, tex_key="bright_brass", metallic=0.86, roughness=0.24, normal_strength=0.75, emission=(0.30, 0.20, 0.05), emission_strength=0.45)
        bm_n = bmesh.new()
        bm_add_cyl(bm_n, 0.192, 0.216, 0.046, segs=32, pos=(0, 0.023, 0))
        bm_add_torus(bm_n, 0.214, 0.024, maj_segs=32, min_segs=10, pos=(0, 0.038, 0))
        bm_add_cyl(bm_n, 0.136, 0.156, 0.026, segs=12, pos=(0, 0.056, 0))
        bm_add_sphere(bm_n, 0.088, segs=16, rings=8, pos=(0, 0.070, 0), scale=(1.0, 0.48, 1.0))
        finalize_bm(bm_n, nname, mat=nmat, loc=npos, uv_scale=3.2, smooth=False)

    return export_glb("trinity_plaque.glb")


# =============================================================================
# 9. crisis_flip_bar.glb (Riveted Cast-Iron & Brushed-Brass Split-Flap Bar)
# =============================================================================

def build_crisis_flip_bar():
    reset_scene()
    mat_iron = make_pbr_mat("mat_crisis_iron", tex_key="cast_iron", metallic=0.76, roughness=0.50, normal_strength=0.95)
    mat_brass = make_pbr_mat("mat_crisis_brass", tex_key="brushed_brass", metallic=0.88, roughness=0.32, normal_strength=0.85)
    mat_ft = make_pbr_mat("mat_flip_tens", base_color=(0.92, 0.88, 0.78), metallic=0.06, roughness=0.42, double_sided=True)
    mat_fo = make_pbr_mat("mat_flip_ones", base_color=(0.92, 0.88, 0.78), metallic=0.06, roughness=0.42, double_sided=True)
    mat_td = make_pbr_mat("mat_turn_dial", base_color=(0.90, 0.85, 0.73), metallic=0.14, roughness=0.38)

    BAR_W, BAR_H, BAR_D = 2.30, 0.58, 0.44
    TILT_RAD = math.radians(18.0)
    center_y = 0.33
    ny, nz = math.sin(TILT_RAD), math.cos(TILT_RAD)
    uy, uz = math.cos(TILT_RAD), -math.sin(TILT_RAD)

    def on_face(lx, ly, lz):
        return (lx, center_y + ly * uy + lz * ny, ly * uz + lz * nz)

    bm_ir = bmesh.new()
    bm_br = bmesh.new()

    bm_add_box(bm_ir, BAR_W, 0.06, BAR_D, pos=(0, 0.03, 0), bevel=0.008)
    for fx in (-BAR_W * 0.5 + 0.14, BAR_W * 0.5 - 0.14):
        bm_add_box(bm_br, 0.24, 0.078, BAR_D + 0.06, pos=(fx, 0.039, 0), bevel=0.008)

    bm_add_box(bm_ir, BAR_W - 0.08, BAR_H - 0.06, 0.24, pos=on_face(0, 0, -0.02), rot=(-TILT_RAD, 0, 0), bevel=0.01)

    rail_t = 0.050
    bm_add_box(bm_br, BAR_W, rail_t, 0.28, pos=on_face(0, BAR_H * 0.5 - rail_t * 0.5, 0.012), rot=(-TILT_RAD, 0, 0), bevel=0.007)
    bm_add_box(bm_br, BAR_W, rail_t, 0.28, pos=on_face(0, -BAR_H * 0.5 + rail_t * 0.5, 0.012), rot=(-TILT_RAD, 0, 0), bevel=0.007)
    bm_add_box(bm_br, rail_t, BAR_H, 0.28, pos=on_face(-BAR_W * 0.5 + rail_t * 0.5, 0, 0.012), rot=(-TILT_RAD, 0, 0), bevel=0.007)
    bm_add_box(bm_br, rail_t, BAR_H, 0.28, pos=on_face(BAR_W * 0.5 - rail_t * 0.5, 0, 0.012), rot=(-TILT_RAD, 0, 0), bevel=0.007)

    bm_add_box(bm_br, 0.038, BAR_H - rail_t, 0.125, pos=on_face(-0.26, 0, 0.082), rot=(-TILT_RAD, 0, 0), bevel=0.005)
    bm_add_box(bm_br, 0.026, BAR_H - rail_t, 0.125, pos=on_face(0.095, 0, 0.082), rot=(-TILT_RAD, 0, 0), bevel=0.004)
    bm_add_box(bm_br, 0.038, BAR_H - rail_t, 0.125, pos=on_face(0.45, 0, 0.082), rot=(-TILT_RAD, 0, 0), bevel=0.005)

    # Left engraved-style brass nameplate housing + speed ribs
    bm_add_box(bm_br, 0.76, 0.36, 0.034, pos=on_face(-0.69, 0, 0.115), rot=(-TILT_RAD, 0, 0), bevel=0.005)
    bm_add_box(bm_ir, 0.68, 0.26, 0.024, pos=on_face(-0.69, 0, 0.128), rot=(-TILT_RAD, 0, 0), bevel=0.003)
    for ry in (-0.072, 0.0, 0.072):
        bm_add_box(bm_br, 0.085, 0.022, 0.022, pos=on_face(-1.01, ry, 0.132), rot=(-TILT_RAD, 0, 0), bevel=0.003)

    # Mechanical split-flap horizontal axle rod
    bm_add_cyl(bm_ir, 0.015, 0.015, 0.72, segs=10, pos=on_face(0.095, 0, 0.126), rot=(0, 0, math.pi * 0.5))

    # Front rail dome rivets
    for rx in (-1.06, -0.68, -0.26, 0.095, 0.45, 1.06):
        bm_add_rivet(bm_br, 0.015, pos=on_face(rx, BAR_H * 0.5 - 0.025, 0.155), rot=(math.pi * 0.5 - TILT_RAD, 0, 0))
        bm_add_rivet(bm_br, 0.015, pos=on_face(rx, -BAR_H * 0.5 + 0.025, 0.155), rot=(math.pi * 0.5 - TILT_RAD, 0, 0))

    # Knurled circular brass bezel for turn_dial
    dial_x = 0.79
    bm_add_cyl(bm_br, 0.268, 0.298, 0.086, segs=26, pos=on_face(dial_x, 0, 0.115), rot=(math.pi * 0.5 - TILT_RAD, 0, 0))
    bm_add_torus(bm_br, 0.258, 0.024, maj_segs=26, min_segs=8, pos=on_face(dial_x, 0, 0.158), rot=(math.pi * 0.5 - TILT_RAD, 0, 0))
    for k in range(4):
        a = (k / 4.0) * math.pi * 2.0 + math.pi * 0.25
        bm_add_rivet(bm_br, 0.013, pos=on_face(dial_x + math.cos(a) * 0.256, math.sin(a) * 0.256, 0.175), rot=(math.pi * 0.5 - TILT_RAD, 0, 0))

    finalize_bm(bm_ir, "crisis_bar_iron_housing", mat=mat_iron, uv_scale=1.6)
    finalize_bm(bm_br, "crisis_bar_brass_frame", mat=mat_brass, uv_scale=1.8)

    # Required Nodes: flip_tens, flip_ones, turn_dial
    make_uv_quad_obj("flip_tens", 0.28, 0.38, mat_ft, pos=on_face(-0.082, 0, 0.146), rot=(-TILT_RAD, 0, 0))
    make_uv_quad_obj("flip_ones", 0.28, 0.38, mat_fo, pos=on_face(0.272, 0, 0.146), rot=(-TILT_RAD, 0, 0))
    make_uv_circle_obj("turn_dial", 0.238, 28, mat_td, pos=on_face(dial_x, 0, 0.156), rot=(-TILT_RAD, 0, 0))

    return export_glb("crisis_flip_bar.glb")


# =============================================================================
# 10. card_entity_3d.glb (V3.2 Ultra-Thin Borderless Full-Bleed 2:3 Card + Hideable Wax/Chains)
# =============================================================================

def build_card_entity_3d():
    reset_scene()
    # Matte dark archival cardstock edge (zero bulky metallic lip occluding V3.2 borderless cards!)
    mat_edge = make_pbr_mat("mat_card_edge", base_color=(0.24, 0.19, 0.13), metallic=0.06, roughness=0.72)
    mat_front = make_pbr_mat("mat_card_front_face", base_color=(1.0, 1.0, 1.0), metallic=0.02, roughness=0.46)
    mat_back = make_pbr_mat("mat_card_back", tex_key="card_back", metallic=0.14, roughness=0.52, normal_strength=0.85)
    mat_wax = make_pbr_mat("mat_card_wax_seal", tex_key="crimson_wax", metallic=0.06, roughness=0.32, normal_strength=0.95, coat_weight=0.35)
    mat_chain = make_pbr_mat("mat_lock_chains", tex_key="cast_iron", metallic=0.80, roughness=0.44, normal_strength=0.95)
    mat_lock = make_pbr_mat("mat_lock_center_seal", tex_key="crimson_wax", metallic=0.12, roughness=0.34, normal_strength=0.85, emission=(0.24, 0.03, 0.03), emission_strength=0.35)

    # Exact 2:3 aspect ratio with ultra-thin cardstock profile (T=0.012, fine corner radius CR=0.036)
    W, H, T, CR = 1.22, 1.83, 0.012, 0.036

    # 1. Required Node: edge_trim (ultra-thin archival cardstock substrate, slightly recessed under front/back faces)
    bm_e = bmesh.new()
    pts = rounded_rect_pts(W - 0.002, H - 0.002, CR, segs_per_corner=4)
    bm_add_extruded_poly_z(bm_e, pts, -T * 0.5, T * 0.5)
    bmesh.ops.bevel(bm_e, geom=bm_e.edges[:], offset=0.0014, segments=1, affect='EDGES', clamp_overlap=True)
    finalize_bm(bm_e, "edge_trim", mat=mat_edge, uv_scale=2.0)

    # 2. Required Node: front_face (+Z normal, 100% edge-to-edge full-bleed [0,1] glTF top-left UVs!)
    #    In Blender UV space: top (+H/2) = v 1.0, bottom (-H/2) = v 0.0 -> glTF exporter writes
    #    top = v 0.0, bottom = v 1.0, which matches Three.js CanvasTexture(flipY=false) 100% upright!
    def make_card_face(name, z_off, flip_back, mat):
        bm = bmesh.new()
        fpts = rounded_rect_pts(W, H, CR, segs_per_corner=4)
        if flip_back:
            fpts = list(reversed(fpts))
        v_center = bm.verts.new(gvec(0.0, 0.0, z_off))
        ring = [bm.verts.new(gvec(px, py, z_off)) for px, py in fpts]
        uv = bm.loops.layers.uv.verify()
        n_ring = len(ring)
        for i in range(n_ring):
            v0 = ring[i]
            v1 = ring[(i + 1) % n_ring]
            f = bm.faces.new((v_center, v0, v1))
            for loop in f.loops:
                gx = loop.vert.co.x
                gy = loop.vert.co.z
                u = max(0.0, min(1.0, (gx + W * 0.5) / W))
                v = max(0.0, min(1.0, (gy + H * 0.5) / H))
                loop[uv].uv = (1.0 - u if flip_back else u, v)
        return finalize_bm(bm, name, mat=mat, auto_uv=False, desired_normal_gltf=(0, 0, -1 if flip_back else 1))

    make_card_face("front_face", T * 0.5 + 0.0006, False, mat_front)
    make_card_face("back_face", -(T * 0.5 + 0.0006), True, mat_back)

    # 3. Required Node: wax_seal_mesh (preserved intact; hideable by Card3D.tsx for V3.2 borderless cards)
    bm_s = bmesh.new()
    seal_pts = []
    for i in range(28):
        a = (i / 28.0) * math.pi * 2.0
        wob = 1.0 + math.sin(a * 5.0 + 0.4) * 0.095 + math.cos(a * 3.0 - 0.7) * 0.06 + math.sin(a * 7.0) * 0.03
        r = 0.124 * wob
        seal_pts.append((math.cos(a) * r, math.sin(a) * r))
    bm_add_extruded_poly_z(bm_s, seal_pts, 0.0, 0.014)
    bmesh.ops.bevel(bm_s, geom=bm_s.edges[:], offset=0.004, segments=2, affect='EDGES', clamp_overlap=True)
    bm_add_torus(bm_s, 0.094, 0.014, maj_segs=22, min_segs=8, pos=(0, 0, 0.016), rot=(math.pi * 0.5, 0, 0))
    bm_add_cyl(bm_s, 0.080, 0.084, 0.012, segs=18, pos=(0, 0, 0.012), rot=(math.pi * 0.5, 0, 0))
    bm_add_box(bm_s, 0.062, 0.062, 0.010, pos=(0, 0, 0.020), rot=(0, 0, math.pi * 0.25), bevel=0.003)
    finalize_bm(bm_s, "wax_seal_mesh", mat=mat_wax, loc=(0.409, 0.686, T * 0.5 + 0.0008), uv_scale=5.0, smooth=True)

    # 4. Required Node: lock_chain_overlay (forged dark-iron interlocking X-chains + center lock seal)
    lock_overlay = make_empty("lock_chain_overlay")

    bm_ch = bmesh.new()
    diagonals = [
        ((-W * 0.48, -H * 0.47, 0.020), (W * 0.48, H * 0.47, 0.020)),
        ((-W * 0.48, H * 0.47, 0.028), (W * 0.48, -H * 0.47, 0.028)),
    ]
    for p0, p1 in diagonals:
        dx, dy = p1[0] - p0[0], p1[1] - p0[1]
        ang_z = math.atan2(dy, dx)
        n_links = 14
        for i in range(n_links):
            t = (i + 0.5) / n_links
            lx = p0[0] + dx * t
            ly = p0[1] + dy * t
            lz = p0[2] + math.sin(t * math.pi) * 0.014
            twist = 0.28 if (i % 2 == 0) else (math.pi * 0.5 - 0.22)
            link_pts = []
            for k in range(10):
                ka = (k / 10.0) * math.pi * 2.0
                ox = math.cos(ka) * 0.072
                oy = math.sin(ka) * 0.036
                ry = oy * math.cos(twist)
                rz = oy * math.sin(twist)
                wx = ox * math.cos(ang_z) - ry * math.sin(ang_z)
                wy = ox * math.sin(ang_z) + ry * math.cos(ang_z)
                link_pts.append((lx + wx, ly + wy, lz + rz))
            bm_add_tube(bm_ch, link_pts, radius=0.013, radial_segs=6, closed=True)
        for ep in (p0, p1):
            bm_add_box(bm_ch, 0.084, 0.084, 0.036, pos=(ep[0], ep[1], 0.004), rot=(0, 0, ang_z), bevel=0.005)
    finalize_bm(bm_ch, "lock_chains_iron", mat=mat_chain, parent=lock_overlay, uv_scale=4.0, smooth=True)

    bm_lk = bmesh.new()
    bm_add_cyl(bm_lk, 0.172, 0.194, 0.034, segs=22, pos=(0, 0, 0.048), rot=(math.pi * 0.5, 0, 0))
    bm_add_torus(bm_lk, 0.152, 0.020, maj_segs=22, min_segs=8, pos=(0, 0, 0.064), rot=(math.pi * 0.5, 0, 0))
    finalize_bm(bm_lk, "lock_center_seal", mat=mat_lock, parent=lock_overlay, uv_scale=4.0, smooth=True)

    return export_glb("card_entity_3d.glb")


# =============================================================================
# 10B. player_hq_crest.glb (V3 Central Bank Antique-Brass & Cast-Iron Player HQ Crest)
# =============================================================================

def build_player_hq_crest():
    """Sculptural Central Bank of the Argentine Republic (BCRA) antique-brass & dark-iron
    Player HQ plaque/crest positioned at bottom center of Argentina map [-0.10, 0.0, +2.85].
    Nodes:
      - hq_crest_root (root empty at 0,0,0; footprint X in [-1.24,+1.24], Y in [0, 0.22], Z in [-0.36, +0.26])
        - hq_plinth_iron (heavy chamfered dark cast-iron neoclassical baseplate + left conduit housing)
        - hq_brass_frame (sculpted brushed-brass stepped Art-Deco wings, corner rivets, fluted rails)
        - hq_center_medallion (raised antique-brass Central Bank colonnade & radiant sun emblem)
        - hq_emblem_core (dedicated emissive heart disc for gold/crimson pulse reactions)
        - hq_conduit_anchor (empty at [-1.18, 0.11, 0.0] anchoring HQ -> Left Statues causality conduit!)
      - hq_hit_ring (centered at [0, 0.135, -0.02], dedicated glowing impact shock ring mesh!)
    """
    reset_scene()
    mat_iron = make_pbr_mat("mat_hq_iron", tex_key="cast_iron", metallic=0.78, roughness=0.46, normal_strength=0.95)
    mat_brass = make_pbr_mat("mat_hq_brass", tex_key="brushed_brass", metallic=0.88, roughness=0.30, normal_strength=0.85)
    mat_gold = make_pbr_mat("mat_hq_medallion_gold", tex_key="bright_brass", metallic=0.92, roughness=0.24, normal_strength=0.8)
    mat_core = make_pbr_mat(
        "mat_hq_emblem_core",
        base_color=(0.94, 0.78, 0.36),
        emission=(0.86, 0.62, 0.18),
        emission_strength=1.2,
        metallic=0.45,
        roughness=0.22,
    )
    mat_ring = make_pbr_mat(
        "mat_hq_hit_ring",
        tex_key="bright_brass",
        base_color=(0.88, 0.68, 0.26),
        emission=(0.84, 0.56, 0.14),
        emission_strength=0.65,
        metallic=0.84,
        roughness=0.26,
        normal_strength=0.6,
    )

    hq_root = make_empty("hq_crest_root", loc=(0.0, 0.0, 0.0))

    # 1. Heavy Beveled Stepped Cast-Iron Neoclassical Plinth (leaves Z > +0.26 clear for front quota lamps!)
    bm_ir = bmesh.new()
    # Lower stepped octagonal-chamfered iron plinth resting cleanly on desk Y=0
    plinth_pts = [
        (-1.22, -0.24), (-1.10, -0.35), (1.10, -0.35), (1.22, -0.24),
        (1.22, 0.15), (1.10, 0.25), (-1.10, 0.25), (-1.22, 0.15),
    ]
    # Extrude horizontal polygon in XZ along Y (using helper transform)
    top_v = [bm_ir.verts.new(gvec(px, 0.056, pz)) for (px, pz) in plinth_pts]
    bot_v = [bm_ir.verts.new(gvec(px, 0.000, pz)) for (px, pz) in plinth_pts]
    bm_ir.faces.new(list(reversed(top_v)))
    bm_ir.faces.new(bot_v)
    n_p = len(plinth_pts)
    for i in range(n_p):
        i1 = (i + 1) % n_p
        bm_ir.faces.new((bot_v[i], bot_v[i1], top_v[i1], top_v[i]))
    bmesh.ops.bevel(bm_ir, geom=bm_ir.edges[:], offset=0.008, segments=2, affect='EDGES', clamp_overlap=True)

    # Recessed upper dark-iron command deck + central medallion cradle
    bm_add_box(bm_ir, 2.24, 0.044, 0.48, pos=(0.0, 0.078, -0.05), bevel=0.008)
    bm_add_cyl(bm_ir, 0.36, 0.39, 0.058, segs=32, pos=(0.0, 0.095, -0.04))
    # Left causality conduit terminal socket housing (faces -X toward left statues!)
    bm_add_cyl(bm_ir, 0.088, 0.096, 0.14, segs=18, pos=(-1.18, 0.092, -0.04), rot=(0.0, 0.0, math.pi * 0.5))
    # Clamp plinth bottom flush to glTF Y >= 0.0 (Blender Z >= 0.0)
    for v in bm_ir.verts:
        if v.co.z < 0.0:
            v.co.z = 0.0
    finalize_bm(bm_ir, "hq_plinth_iron", mat=mat_iron, parent=hq_root, uv_scale=1.6)

    # 2. Sculpted Antique-Brass Art-Deco Perimeter Frame, Fluted Wing Bars, Corner Rivets & Conduit Collar
    bm_br = bmesh.new()
    # Stepped brass top rails framing the iron deck
    bm_add_box(bm_br, 2.28, 0.026, 0.046, pos=(0.0, 0.106, -0.275), bevel=0.005)
    bm_add_box(bm_br, 2.28, 0.026, 0.046, pos=(0.0, 0.106, 0.175), bevel=0.005)
    bm_add_box(bm_br, 0.052, 0.026, 0.495, pos=(-1.115, 0.106, -0.05), bevel=0.005)
    bm_add_box(bm_br, 0.052, 0.026, 0.495, pos=(1.115, 0.106, -0.05), bevel=0.005)

    # Left & Right Sculpted Art-Deco Central-Bank Wing Ribs (3 tapered horizontal brass speed-bars + fluted pilasters)
    for sx in (-1.0, 1.0):
        for idx, (rz, rw, rh) in enumerate([(-0.15, 0.62, 0.036), (-0.04, 0.68, 0.044), (0.07, 0.56, 0.036)]):
            bm_add_box(bm_br, rw, 0.028, rh, pos=(sx * (0.69 + (0.68 - rw) * 0.15), 0.112, rz), bevel=0.005)
        # Fluted neoclassical end pilasters + corner rivet plates
        bm_add_box(bm_br, 0.088, 0.054, 0.38, pos=(sx * 1.045, 0.115, -0.05), bevel=0.006)
        for fl_z in (-0.15, -0.05, 0.05):
            bm_add_box(bm_br, 0.020, 0.014, 0.058, pos=(sx * 1.045, 0.145, fl_z), bevel=0.003)
        for rz in (-0.21, 0.11):
            bm_add_rivet(bm_br, 0.017, pos=(sx * 1.045, 0.144, rz))
            bm_add_rivet(bm_br, 0.013, pos=(sx * 1.115, 0.122, rz * 1.15))

    # Left-side brass causality conduit nozzle collar & insulator rings (anchors beam to left 3 statues!)
    bm_add_cyl(bm_br, 0.068, 0.078, 0.095, segs=18, pos=(-1.23, 0.092, -0.04), rot=(0.0, 0.0, math.pi * 0.5))
    bm_add_torus(bm_br, 0.072, 0.014, maj_segs=18, min_segs=8, pos=(-1.255, 0.092, -0.04), rot=(0.0, 0.0, math.pi * 0.5))
    finalize_bm(bm_br, "hq_brass_frame", mat=mat_brass, parent=hq_root, uv_scale=2.0)

    # 3. Sculpted Central Bank Medallion Crest (BCRA Sol de Mayo Rays + Neoclassical 4-Pillar Portico Relief!)
    bm_md = bmesh.new()
    # Raised outer molded laurel ring & inner medallion platform
    bm_add_cyl(bm_md, 0.315, 0.340, 0.036, segs=32, pos=(0.0, 0.132, -0.04))
    bm_add_torus(bm_md, 0.305, 0.024, maj_segs=32, min_segs=10, pos=(0.0, 0.154, -0.04))
    bm_add_torus(bm_md, 0.232, 0.014, maj_segs=28, min_segs=8, pos=(0.0, 0.156, -0.04))

    # 12 radiant antique-gold Sol rays around the medallion perimeter
    for k in range(12):
        a = (k / 12.0) * math.pi * 2.0
        bm_add_box(
            bm_md,
            0.022,
            0.014,
            0.072,
            pos=(math.sin(a) * 0.268, 0.154, -0.04 + math.cos(a) * 0.268),
            rot=(0.0, a, 0.0),
            bevel=0.003,
        )

    # Miniature relief of the 4-column Central Bank pediment facade in the crest center!
    # Stylobate base steps
    bm_add_box(bm_md, 0.24, 0.022, 0.032, pos=(0.0, 0.162, 0.055), bevel=0.003)
    # 4 tiny vertical columns lying in relief along Z
    for cx in (-0.084, -0.028, 0.028, 0.084):
        bm_add_cyl(bm_md, 0.013, 0.015, 0.118, segs=10, pos=(cx, 0.164, -0.015), rot=(math.pi * 0.5, 0.0, 0.0))
    # Classical triangular pediment roof pointing North (-Z)
    ped_pts = [(-0.132, -0.078), (0.132, -0.078), (0.0, -0.155)]
    pv_top = [bm_md.verts.new(gvec(px, 0.178, pz)) for (px, pz) in ped_pts]
    pv_bot = [bm_md.verts.new(gvec(px, 0.150, pz)) for (px, pz) in ped_pts]
    bm_md.faces.new(list(reversed(pv_top)))
    bm_md.faces.new(pv_bot)
    for i in range(3):
        i1 = (i + 1) % 3
        bm_md.faces.new((pv_bot[i], pv_bot[i1], pv_top[i1], pv_top[i]))

    finalize_bm(bm_md, "hq_center_medallion", mat=mat_gold, parent=hq_root, uv_scale=3.2, smooth=True)

    # 4. Dedicated Emissive Heart Disc inside Medallion (`hq_emblem_core`)
    bm_co = bmesh.new()
    bm_add_cyl(bm_co, 0.215, 0.215, 0.012, segs=28, pos=(0.0, 0.150, -0.04))
    finalize_bm(bm_co, "hq_emblem_core", mat=mat_core, parent=hq_root, smooth=True)

    # 5. Causality Conduit Anchor Empty (left brass terminal port pointing toward CT/FS/RO statues!)
    make_empty("hq_conduit_anchor", parent=hq_root, loc=(-1.28, 0.092, -0.04))

    # 6. Required Node: hq_hit_ring (independently scalable/emissive impact shockwave torus centered on medallion!)
    bm_hr = bmesh.new()
    bm_add_torus(bm_hr, 0.365, 0.022, maj_segs=36, min_segs=10, pos=(0.0, 0.0, 0.0))
    bm_add_torus(bm_hr, 0.415, 0.010, maj_segs=36, min_segs=8, pos=(0.0, 0.008, 0.0))
    finalize_bm(bm_hr, "hq_hit_ring", mat=mat_ring, parent=hq_root, loc=(0.0, 0.145, -0.04), smooth=True)

    return export_glb("player_hq_crest.glb")


# =============================================================================
# 11. desk_environment.glb (V3.3 Compact Intimate Inscryption War-Room Desk!)
#     Finite mahogany tabletop X in [-7.20, +7.00], Z in [-3.70, +4.15]
#     (overhanging beveled bullnose far edge at Z=-3.82 separating desk from pitch-black abyss!)
#     + Stitched executive leather desktop inlay, mitered riveted brass corner plates,
#       recessed mahogany apron & 4 turned baluster legs, distant dark abyss wall Z=-13.5!
# =============================================================================

def build_desk_environment():
    reset_scene()
    mat_desk = make_pbr_mat("mat_walnut_table", tex_key="walnut_desk", metallic=0.04, roughness=0.40, normal_strength=1.05, coat_weight=0.28)
    mat_mahog_rim = make_pbr_mat("mat_mahogany_rim", tex_key="mahogany", metallic=0.05, roughness=0.34, normal_strength=1.0, coat_weight=0.36)
    mat_leather_pad = make_pbr_mat("mat_desk_leather_inlay", tex_key="desk_leather", metallic=0.03, roughness=0.64, normal_strength=1.05, coat_weight=0.10)
    mat_wainscot = make_pbr_mat("mat_wainscot_wall", tex_key="ebony_wall", metallic=0.03, roughness=0.72, normal_strength=0.90, specular_ior=0.16)
    mat_office_stone = make_pbr_mat("mat_office_limestone", tex_key="limestone", metallic=0.02, roughness=0.74, normal_strength=0.85)
    mat_window_twilight = make_pbr_mat(
        "mat_window_twilight",
        tex_key="window_twilight",
        metallic=0.05,
        roughness=0.22,
        normal_strength=0.45,
        emission_strength=1.45,
        emissive_from_albedo=True,
    )
    mat_books = make_pbr_mat("mat_office_books", tex_key="office_books", metallic=0.08, roughness=0.58, normal_strength=1.05)
    mat_drapes = make_pbr_mat("mat_office_drapes", tex_key="office_drape", metallic=0.02, roughness=0.86, normal_strength=0.95, double_sided=True)
    mat_sconce_globe = make_pbr_mat(
        "mat_sconce_globe",
        base_color=(1.0, 0.90, 0.66),
        emission=(1.0, 0.76, 0.36),
        emission_strength=2.35,
        metallic=0.02,
        roughness=0.26,
    )
    mat_apron = make_pbr_mat("mat_desk_apron", tex_key="walnut_panel", metallic=0.04, roughness=0.48, normal_strength=0.95)
    mat_brass = make_pbr_mat("mat_desk_brass", tex_key="brushed_brass", metallic=0.88, roughness=0.28, normal_strength=0.90)
    mat_bright = make_pbr_mat("mat_desk_brass_bright", tex_key="bright_brass", metallic=0.92, roughness=0.22, normal_strength=0.75)
    mat_bronze = make_pbr_mat("mat_desk_bronze", tex_key="hammered_brass", metallic=0.80, roughness=0.40, normal_strength=0.95)
    mat_iron = make_pbr_mat("mat_desk_iron", tex_key="cast_iron", metallic=0.75, roughness=0.48, normal_strength=0.85)
    mat_ebonite = make_pbr_mat("mat_pen_ebonite", base_color=(0.08, 0.08, 0.10), metallic=0.08, roughness=0.18, coat_weight=0.8)
    mat_glass = make_pbr_mat("mat_inkwell_glass", base_color=(0.76, 0.84, 0.88), metallic=0.04, roughness=0.05, alpha=0.22, double_sided=True, coat_weight=0.85)
    mat_ink = make_pbr_mat("mat_ink_fluid", base_color=(0.04, 0.06, 0.14), metallic=0.02, roughness=0.12)
    mat_wax = make_pbr_mat("mat_desk_wax", tex_key="crimson_wax", metallic=0.04, roughness=0.34, normal_strength=0.85)
    mat_watch_dial = make_pbr_mat("mat_pocket_watch_dial", tex_key="watch_dial", metallic=0.05, roughness=0.24, normal_strength=0.4)
    mat_parchment = make_pbr_mat("mat_argentina_map", base_color=(0.94, 0.90, 0.82), metallic=0.02, roughness=0.86)
    mat_clip_paper = make_pbr_mat("mat_clip_paper", base_color=(0.93, 0.89, 0.80), metallic=0.02, roughness=0.88)

    # Compact Intimate Inscryption Table Bounds (centered horizontally at X=-0.10 to match map & HQs!)
    DESK_CX = -0.10
    DESK_X0, DESK_X1 = -7.20, 7.00      # Total tabletop width = 14.20 (bullnose rim to [-7.32, +7.12])
    DESK_Z0, DESK_Z1 = -3.70, 4.15      # Far edge Z=-3.70 (bullnose -3.82), Near edge Z=+4.15 (bullnose +4.27)
    DESK_W = DESK_X1 - DESK_X0          # 14.20
    DESK_D = DESK_Z1 - DESK_Z0          # 7.85
    DESK_CZ = (DESK_Z0 + DESK_Z1) * 0.5 # +0.225
    DESK_T = 0.26

    # 1. Compact Multi-Plank Mahogany/Walnut War-Room Tabletop + Stepped Bullnose Overhanging Rim Molding!
    #    Top surface flush at Y = 0.0! Crisp unmistakable far edge at Z = -3.82!
    bm_desk = bmesh.new()
    # Core planked mahogany deck (8 individually chamfered boards spanning Z in [-3.70, +4.15])
    n_planks = 8
    plank_d = DESK_D / n_planks
    for i in range(n_planks):
        pz = DESK_Z0 + (i + 0.5) * plank_d
        bm_add_box(bm_desk, DESK_W, DESK_T, plank_d - 0.006, pos=(DESK_CX, -DESK_T * 0.5, pz), bevel=0.008)

    # Thick stepped overhanging beveled mahogany bullnose perimeter moldings (creates unmistakable table edge!)
    rim_w = 0.24
    # Upper overhanging bullnose rim (protrudes +0.12 past deck on all 4 sides, Y in [-0.14, +0.012])
    bm_add_box(bm_desk, DESK_W + 0.24, 0.145, rim_w, pos=(DESK_CX, -0.062, DESK_Z0 - 0.01), bevel=0.022, bevel_segs=2)
    bm_add_box(bm_desk, DESK_W + 0.24, 0.145, rim_w, pos=(DESK_CX, -0.062, DESK_Z1 + 0.01), bevel=0.022, bevel_segs=2)
    bm_add_box(bm_desk, rim_w, 0.145, DESK_D + 0.24, pos=(DESK_X0 - 0.01, -0.062, DESK_CZ), bevel=0.022, bevel_segs=2)
    bm_add_box(bm_desk, rim_w, 0.145, DESK_D + 0.24, pos=(DESK_X1 + 0.01, -0.062, DESK_CZ), bevel=0.022, bevel_segs=2)
    # Recessed lower cove molding step directly under bullnose (Y in [-0.26, -0.14])
    bm_add_box(bm_desk, DESK_W + 0.08, 0.12, DESK_D + 0.08, pos=(DESK_CX, -0.20, DESK_CZ), bevel=0.016)
    finalize_bm(bm_desk, "walnut_tabletop", mat=mat_desk, uv_scale=0.32)

    # 1B. Recessed Executive Stitched Dark Leather Writing Pad Inlay (`desk_leather_inlay`)
    #     Exact [0,1] UV planar beveled pad spanning X in [-6.70, +6.50], Z in [-3.28, +3.72], Y=+0.003!
    PAD_W, PAD_D = 13.20, 7.00
    PAD_CX, PAD_CZ = DESK_CX, DESK_CZ
    bm_pad = bmesh.new()
    hw_p, hd_p = PAD_W * 0.5, PAD_D * 0.5
    p_top = [
        bm_pad.verts.new(gvec(PAD_CX - hw_p, 0.004, PAD_CZ - hd_p)),
        bm_pad.verts.new(gvec(PAD_CX - hw_p, 0.004, PAD_CZ + hd_p)),
        bm_pad.verts.new(gvec(PAD_CX + hw_p, 0.004, PAD_CZ + hd_p)),
        bm_pad.verts.new(gvec(PAD_CX + hw_p, 0.004, PAD_CZ - hd_p)),
    ]
    p_bot = [
        bm_pad.verts.new(gvec(PAD_CX - hw_p - 0.018, -0.002, PAD_CZ - hd_p - 0.018)),
        bm_pad.verts.new(gvec(PAD_CX - hw_p - 0.018, -0.002, PAD_CZ + hd_p + 0.018)),
        bm_pad.verts.new(gvec(PAD_CX + hw_p + 0.018, -0.002, PAD_CZ + hd_p + 0.018)),
        bm_pad.verts.new(gvec(PAD_CX + hw_p + 0.018, -0.002, PAD_CZ - hd_p - 0.018)),
    ]
    f_top = bm_pad.faces.new(p_top)
    for i in range(4):
        i1 = (i + 1) % 4
        bm_pad.faces.new((p_bot[i], p_bot[i1], p_top[i1], p_top[i]))
    uv_p = bm_pad.loops.layers.uv.verify()
    for f in bm_pad.faces:
        for lp in f.loops:
            gx = lp.vert.co.x
            gz = -lp.vert.co.y
            lp[uv_p].uv = (
                max(0.0, min(1.0, (gx - (PAD_CX - hw_p)) / PAD_W)),
                max(0.0, min(1.0, (gz - (PAD_CZ - hd_p)) / PAD_D)),
            )
    finalize_bm(bm_pad, "desk_leather_inlay", mat=mat_leather_pad, auto_uv=False, desired_normal_gltf=(0, 1, 0))

    # 1C. Recessed Paneled Mahogany Apron Skirt + 4 Sculpted Turned Victorian Baluster Legs (`desk_apron_and_legs`)
    bm_ap = bmesh.new()
    ap_w, ap_d, ap_h = DESK_W - 0.65, DESK_D - 0.65, 0.52
    bm_add_box(bm_ap, ap_w, ap_h, ap_d, pos=(DESK_CX, -0.26 - ap_h * 0.5, DESK_CZ), bevel=0.015)
    # Recessed decorative drawer-front panels + brass pull escutcheons along front & far apron
    for dz_sign in (-1.0, 1.0):
        az = DESK_CZ + dz_sign * (ap_d * 0.5 + 0.014)
        for dx_off in (-3.6, 0.0, 3.6):
            bm_add_box(bm_ap, 2.85, 0.30, 0.036, pos=(DESK_CX + dx_off, -0.52, az), bevel=0.008)
    # 4 Sculpted Turned Victorian Baluster Table Legs descending from Y=-0.26 down to floor Y=-3.20!
    leg_prof = [
        (0.0, -3.20), (0.13, -3.20), (0.14, -3.05), (0.10, -2.92), (0.12, -2.55),
        (0.16, -2.10), (0.12, -1.78), (0.19, -1.42), (0.14, -1.12), (0.21, -0.88),
        (0.18, -0.74), (0.22, -0.26), (0.0, -0.26),
    ]
    for sx in (-1.0, 1.0):
        for sz in (-1.0, 1.0):
            lx = DESK_CX + sx * (ap_w * 0.5 - 0.24)
            lz = DESK_CZ + sz * (ap_d * 0.5 - 0.24)
            bm_add_lathe(bm_ap, leg_prof, segs=18, pos=(lx, 0.0, lz))
            # Square capital block at top of each turned leg
            bm_add_box(bm_ap, 0.44, 0.58, 0.44, pos=(lx, -0.55, lz), bevel=0.012)
    finalize_bm(bm_ap, "desk_apron_and_legs", mat=mat_apron, uv_scale=0.55, smooth=True)

    # 1D. Mitered Riveted Aged-Brass Corner Guard Plates + Apron Brass Drawer Pulls (`desk_brass_corner_plates`)
    bm_cp = bmesh.new()
    for sx in (-1.0, 1.0):
        for sz in (-1.0, 1.0):
            cx_edge = DESK_X1 + 0.11 if sx > 0 else DESK_X0 - 0.11
            cz_edge = DESK_Z1 + 0.11 if sz > 0 else DESK_Z0 - 0.11
            # L-shaped mitered brass top corner protector straps + overhanging corner wrap
            bm_add_box(bm_cp, 0.68, 0.016, 0.24, pos=(cx_edge - sx * 0.34, 0.014, cz_edge - sz * 0.12), bevel=0.004)
            bm_add_box(bm_cp, 0.24, 0.016, 0.68, pos=(cx_edge - sx * 0.12, 0.014, cz_edge - sz * 0.34), bevel=0.004)
            # Side vertical wrap around bullnose rim
            bm_add_box(bm_cp, 0.68, 0.145, 0.018, pos=(cx_edge - sx * 0.34, -0.056, cz_edge + sz * 0.008), bevel=0.004)
            bm_add_box(bm_cp, 0.018, 0.145, 0.68, pos=(cx_edge + sx * 0.008, -0.056, cz_edge - sz * 0.34), bevel=0.004)
            # 6 Domed brass rivets per corner plate!
            for r_off in (0.14, 0.38, 0.56):
                bm_add_rivet(bm_cp, 0.016, pos=(cx_edge - sx * r_off, 0.023, cz_edge - sz * 0.12))
                bm_add_rivet(bm_cp, 0.016, pos=(cx_edge - sx * 0.12, 0.023, cz_edge - sz * r_off))
            # Brass sabot foot collar at bottom of each turned leg
            lx = DESK_CX + sx * (ap_w * 0.5 - 0.24)
            lz = DESK_CZ + sz * (ap_d * 0.5 - 0.24)
            bm_add_cyl(bm_cp, 0.135, 0.148, 0.18, segs=16, pos=(lx, -3.11, lz))
    # Brass drawer bail pulls on front/back apron
    for dz_sign in (-1.0, 1.0):
        az = DESK_CZ + dz_sign * (ap_d * 0.5 + 0.042)
        for dx_off in (-3.6, 0.0, 3.6):
            bm_add_box(bm_cp, 0.32, 0.085, 0.018, pos=(DESK_CX + dx_off, -0.52, az), bevel=0.004)
            bm_add_torus(bm_cp, 0.068, 0.012, maj_segs=14, min_segs=6, pos=(DESK_CX + dx_off, -0.54, az + dz_sign * 0.024), rot=(math.pi * 0.5, 0, 0))
    finalize_bm(bm_cp, "desk_brass_corner_plates", mat=mat_brass, uv_scale=2.2, smooth=True)

    # =========================================================================
    # 2. GRAND BANK PRESIDENT'S EXECUTIVE OFFICE ARCHED MULLION WINDOW BACKDROP
    #    Rear wall plane Z = -12.50, recessed twilight glass Z = -13.18, X in [-19.5, +19.3], Y up to +11.2!
    #    5 monumental arched multi-pane mullion windows ('大窗格') with progressive edge-brightening
    #    ('越往两边越亮': pitch-dark center behind Enemy -> luminous moonlit outer bays!) +
    #    fluted classical pilasters, carved wainscoting, flanking library bookshelves packed with
    #    leather-bound ledgers, heavy draped side curtains & antique brass wall sconces!
    # =========================================================================
    WALL_Z = -12.50
    GLASS_Z = -13.18
    REVEAL_D = 0.66
    WIN_W = 3.55
    WIN_R = WIN_W * 0.5          # 1.775 arch radius
    WIN_Y0 = 0.65                # Wainscot sill line
    WIN_SPRING = 5.15            # Semicircular arch springline
    WIN_TOP = WIN_SPRING + WIN_R # 6.925 arch crown!
    ENTAB_Y = 7.35               # Lower entablature / cornice line
    WIN_CENTERS_REL = (-10.0, -5.0, 0.0, 5.0, 10.0)
    PIER_CENTERS_REL = (-12.5, -7.5, -2.5, 2.5, 7.5, 12.5)

    # 2A. Structural Mahogany Rear Enclosure (`back_wainscot_wall` preserved for DeskEnvironment.tsx!)
    bm_wall = bmesh.new()
    # Continuous lower executive mahogany wainscoting (Y in [-3.20, +0.65]) & dado rail
    bm_add_box(bm_wall, 39.0, 3.85, REVEAL_D, pos=(DESK_CX, -1.275, WALL_Z - REVEAL_D * 0.5))
    bm_add_box(bm_wall, 39.0, 0.16, 0.24, pos=(DESK_CX, WIN_Y0 - 0.06, WALL_Z + 0.05), bevel=0.025)
    # Recessed carved lower wainscot wall panels across full span
    for wx_rel in range(-17, 18, 2):
        bm_add_box(bm_wall, 1.55, 1.45, 0.08, pos=(DESK_CX + wx_rel, -0.35, WALL_Z + 0.03), bevel=0.02)

    # 4 Inner Architectural Piers between windows (width 1.45) + 2 Wide Outer Library Walls (|X_rel| in [11.775, 19.5])
    for px_rel in (-7.5, -2.5, 2.5, 7.5):
        bm_add_box(bm_wall, 1.45, ENTAB_Y - WIN_Y0, REVEAL_D, pos=(DESK_CX + px_rel, (WIN_Y0 + ENTAB_Y) * 0.5, WALL_Z - REVEAL_D * 0.5))
    for sx in (-1.0, 1.0):
        outer_w = 7.75
        outer_cx = DESK_CX + sx * (11.775 + outer_w * 0.5)
        bm_add_box(bm_wall, outer_w, ENTAB_Y - WIN_Y0, REVEAL_D, pos=(outer_cx, (WIN_Y0 + ENTAB_Y) * 0.5, WALL_Z - REVEAL_D * 0.5))

    # Sculpted Arched Spandrel Walls above each of the 5 semicircular windows (genuine arched masonry openings!)
    arch_segs = 16
    for wx_rel in WIN_CENTERS_REL:
        wcx = DESK_CX + wx_rel
        # Left & right spandrel triangles bridging from arch curve up to ENTAB_Y
        for side_s in (-1.0, 1.0):
            sp_pts = [
                (wcx + side_s * WIN_R, ENTAB_Y),
                (wcx, ENTAB_Y),
            ]
            # Trace quarter-arch from top crown (90°) down to springline (0° or 180°)
            for k in range(arch_segs // 2 + 1):
                a = math.pi * 0.5 - side_s * (k / (arch_segs // 2)) * (math.pi * 0.5)
                sp_pts.append((wcx + math.cos(a) * WIN_R, WIN_SPRING + math.sin(a) * WIN_R))
            if side_s < 0:
                sp_pts = list(reversed(sp_pts))
            bm_add_extruded_poly_z(bm_wall, sp_pts, WALL_Z - REVEAL_D, WALL_Z)

    # Sweeping Upper Entablature & Frieze above all 5 arched windows (Y in [7.35, 11.4]) + Dark Floor (Y = -3.26)
    bm_add_box(bm_wall, 39.0, 4.10, REVEAL_D + 0.10, pos=(DESK_CX, 9.40, WALL_Z - REVEAL_D * 0.5 + 0.04))
    bm_add_box(bm_wall, 39.0, 0.34, 0.42, pos=(DESK_CX, ENTAB_Y + 0.14, WALL_Z + 0.16), bevel=0.04)
    # Dark mahogany side return walls far left & right (X = DESK_CX +- 19.2) to enclose the grand executive suite
    for sx in (-1.0, 1.0):
        bm_add_box(bm_wall, 0.50, 15.0, 20.0, pos=(DESK_CX + sx * 19.2, 4.2, -3.5))
    # Dark obsidian/mahogany executive suite floor far below desk legs
    bm_add_box(bm_wall, 42.0, 0.12, 32.0, pos=(DESK_CX, -3.26, -2.0))
    finalize_bm(bm_wall, "back_wainscot_wall", mat=mat_wainscot, uv_scale=0.26)

    # 2B. Panoramic Progressive Edge-Brightening Twilight Window Glass (`office_window_panes`)
    #     Exact [0,1] UV quad behind all 5 arched openings so center (u=0.5) stays pitch-dark behind Enemy
    #     while outer bays (u->0 & u->1) progressively brighten into luminous moonlit silver-blue!
    make_uv_quad_obj(
        "office_window_panes",
        24.4,
        6.60,
        mat_window_twilight,
        pos=(DESK_CX, WIN_Y0 + 3.25, GLASS_Z),
    )

    # 2C. Crisp Dark Mahogany & Patinated-Bronze Multi-Pane Window Mullions, Transoms & Arched Fanlights!
    bm_mul = bmesh.new()
    bm_arch = bmesh.new()
    mul_z = WALL_Z - 0.38
    for wx_rel in WIN_CENTERS_REL:
        wcx = DESK_CX + wx_rel
        # Heavy outer perimeter jambs & sill frame inside each window reveal
        bm_add_box(bm_mul, 0.13, WIN_SPRING - WIN_Y0, 0.18, pos=(wcx - WIN_R + 0.06, (WIN_Y0 + WIN_SPRING) * 0.5, mul_z))
        bm_add_box(bm_mul, 0.13, WIN_SPRING - WIN_Y0, 0.18, pos=(wcx + WIN_R - 0.06, (WIN_Y0 + WIN_SPRING) * 0.5, mul_z))
        bm_add_box(bm_mul, WIN_W, 0.14, 0.22, pos=(wcx, WIN_Y0 + 0.06, mul_z))

        # 2 Tall Vertical Main Mullions dividing each window into 3 classic grand vertical panes ('大窗格')
        for mx_off in (-WIN_W / 6.0, WIN_W / 6.0):
            bm_add_box(bm_mul, 0.085, WIN_SPRING - WIN_Y0, 0.14, pos=(wcx + mx_off, (WIN_Y0 + WIN_SPRING) * 0.5, mul_z), bevel=0.012)

        # 4 Horizontal Transom Bars + Heavy Main Springline Transom Architrave (Y = 5.15)!
        for ty in (1.78, 2.90, 4.02):
            bm_add_box(bm_mul, WIN_W - 0.10, 0.075, 0.12, pos=(wcx, ty, mul_z), bevel=0.010)
        bm_add_box(bm_mul, WIN_W + 0.06, 0.18, 0.22, pos=(wcx, WIN_SPRING, mul_z + 0.04), bevel=0.02)

        # Arched Sunburst Fanlight Mullions (outer arch frame, inner concentric semi-ring & 5 radiating spokes!)
        for rad_ring, tube_r in [(WIN_R - 0.05, 0.060), (WIN_R * 0.52, 0.038)]:
            ring_pts = []
            for k in range(17):
                a = (k / 16.0) * math.pi
                ring_pts.append((wcx + math.cos(a) * rad_ring, WIN_SPRING + math.sin(a) * rad_ring, mul_z))
            bm_add_tube(bm_mul, ring_pts, radius=tube_r, radial_segs=8)
        for deg in (30.0, 60.0, 90.0, 120.0, 150.0):
            a = math.radians(deg)
            p0 = (wcx + math.cos(a) * 0.18, WIN_SPRING + math.sin(a) * 0.18, mul_z)
            p1 = (wcx + math.cos(a) * (WIN_R - 0.05), WIN_SPRING + math.sin(a) * (WIN_R - 0.05), mul_z)
            bm_add_tube(bm_mul, [p0, p1], radius=0.032, radial_segs=6)
        # Central fanlight boss medallion
        bm_add_cyl(bm_mul, 0.19, 0.21, 0.14, segs=16, pos=(wcx, WIN_SPRING + 0.04, mul_z), rot=(math.pi * 0.5, 0, 0))

        # Projecting Pale-Limestone Beveled Window Sill + Sculpted Arched Archivolt Molding & Bold Keystone!
        bm_add_box(bm_arch, WIN_W + 0.34, 0.14, 0.34, pos=(wcx, WIN_Y0 - 0.02, WALL_Z + 0.06), bevel=0.024)
        arch_pts = []
        for k in range(19):
            a = (k / 18.0) * math.pi
            arch_pts.append((wcx + math.cos(a) * (WIN_R + 0.10), WIN_SPRING + math.sin(a) * (WIN_R + 0.10), WALL_Z + 0.06))
        bm_add_tube(bm_arch, arch_pts, radius=0.115, radial_segs=10)
        # Classical projecting keystone crowning each arch apex
        bm_add_box(bm_arch, 0.34, 0.44, 0.26, pos=(wcx, WIN_TOP + 0.12, WALL_Z + 0.12), bevel=0.03)

    finalize_bm(bm_mul, "office_mullions_and_arch", mat=mat_apron, uv_scale=0.8)
    finalize_bm(bm_arch, "office_window_stone_trim", mat=mat_office_stone, uv_scale=0.6, smooth=True)

    # 2D. 6 Monumental Fluted Classical Pilasters + Dentil Crown Cornice (`office_fluted_pilasters`)
    bm_pil = bmesh.new()
    for px_rel in PIER_CENTERS_REL:
        px = DESK_CX + px_rel
        pz = WALL_Z + 0.14
        # Stepped classical pilaster plinth base (Y=0.65..1.18)
        bm_add_box(bm_pil, 0.92, 0.26, 0.36, pos=(px, 0.78, pz), bevel=0.025)
        bm_add_box(bm_pil, 0.80, 0.28, 0.30, pos=(px, 1.04, pz), bevel=0.02)
        # Main vertical pilaster body (Y=1.18..6.75) + 5 projecting classical vertical flutes!
        bm_add_box(bm_pil, 0.72, 5.58, 0.24, pos=(px, 3.97, pz - 0.02), bevel=0.02)
        for fi in range(-2, 3):
            bm_add_cyl(bm_pil, 0.042, 0.044, 5.38, segs=8, pos=(px + fi * 0.135, 3.97, pz + 0.10))
        # Stepped classical Ionic/Corinthian capital & abacus (Y=6.75..7.35)
        bm_add_box(bm_pil, 0.82, 0.18, 0.32, pos=(px, 6.84, pz + 0.02), bevel=0.02)
        bm_add_box(bm_pil, 0.96, 0.22, 0.40, pos=(px, 7.06, pz + 0.05), bevel=0.025)
        bm_add_box(bm_pil, 1.06, 0.18, 0.46, pos=(px, 7.26, pz + 0.08), bevel=0.025)
    # Continuous dentil cornice tooth blocks along the grand upper entablature (Y=7.30)
    for dx_d in range(-17, 18):
        bm_add_box(bm_pil, 0.36, 0.18, 0.22, pos=(DESK_CX + dx_d * 1.0, ENTAB_Y + 0.02, WALL_Z + 0.24), bevel=0.02)
    finalize_bm(bm_pil, "office_fluted_pilasters", mat=mat_apron, uv_scale=0.55)

    # 2E. Tall Flanking Executive Library Bookshelves Packed with Leather-Bound Ledgers (BOTH Left & Right!)
    #     Spans X_rel in [-16.9, -13.1] on LEFT and [+13.1, +16.9] on RIGHT — framing Overview edges richly!
    bm_bsw = bmesh.new()
    bm_bks = bmesh.new()
    uv_bk = bm_bks.loops.layers.uv.verify()
    for sx in (-1.0, 1.0):
        bc_x = DESK_CX + sx * 15.05
        bc_w = 3.70
        bc_z = WALL_Z + 0.24
        # Outer mahogany bookcase stiles, backing, top pediment cornice & 6 horizontal oak shelves
        bm_add_box(bm_bsw, 0.22, 6.45, 0.56, pos=(bc_x - bc_w * 0.5, 3.88, bc_z), bevel=0.02)
        bm_add_box(bm_bsw, 0.22, 6.45, 0.56, pos=(bc_x + bc_w * 0.5, 3.88, bc_z), bevel=0.02)
        bm_add_box(bm_bsw, 0.16, 6.35, 0.48, pos=(bc_x, 3.88, bc_z), bevel=0.015)  # Center divider stile
        bm_add_box(bm_bsw, bc_w + 0.36, 0.28, 0.68, pos=(bc_x, 7.12, bc_z + 0.06), bevel=0.03)
        shelf_ys = (0.72, 1.72, 2.72, 3.72, 4.72, 5.72, 6.72)
        for sy in shelf_ys:
            bm_add_box(bm_bsw, bc_w + 0.04, 0.11, 0.52, pos=(bc_x, sy, bc_z), bevel=0.015)

        # Pack all 6 shelf tiers (left & right half bays) with varied-height leather-bound ledger blocks!
        for ti in range(len(shelf_ys) - 1):
            y_bot = shelf_ys[ti] + 0.055
            for half_s in (-1.0, 1.0):
                bx_c = bc_x + half_s * (bc_w * 0.25)
                bw_seg = bc_w * 0.44
                bh = 0.72 + 0.10 * ((ti + (1 if half_s > 0 else 0)) % 3)
                prev_v = set(bm_bks.verts)
                bm_add_box(bm_bks, bw_seg, bh, 0.36, pos=(bx_c, y_bot + bh * 0.5, bc_z - 0.02), bevel=0.015)
                new_v = set(bm_bks.verts) - prev_v
                u_shift = (ti * 0.27 + (0.41 if sx > 0 else 0.0)) % 1.0
                for f in bm_bks.faces:
                    if all(v in new_v for v in f.verts):
                        for lp in f.loops:
                            lx = (lp.vert.co.x - (bx_c - bw_seg * 0.5)) / max(bw_seg, 0.01)
                            ly = (lp.vert.co.z - y_bot) / max(bh, 0.01)
                            lp[uv_bk].uv = (lx + u_shift, max(0.0, min(1.0, ly)))
    finalize_bm(bm_bsw, "office_bookshelves_wood", mat=mat_mahog_rim, uv_scale=0.65)
    finalize_bm(bm_bks, "office_ledger_books", mat=mat_books, auto_uv=False)

    # 2F. Heavy Sculpted Executive Draped Side Curtains framing outer left & right arched windows (`office_side_drapes`)
    bm_dr = bmesh.new()
    drape_specs = [
        # (x_rel, inward_gather_sign) — positioned proudly in front of stone archivolts (Z = WALL_Z + 0.30, zero clip!)
        (-11.82, -1.0), (-8.18, 1.0), (8.18, -1.0), (11.82, 1.0),
    ]
    for dx_rel, g_sign in drape_specs:
        dcx = DESK_CX + dx_rel
        u_d, v_d = 14, 18
        d_grid = []
        for iv in range(v_d + 1):
            fv = iv / v_d
            gy = 0.68 + fv * 6.38
            pinch = math.exp(-(((fv - 0.33) / 0.17) ** 2))
            width_cur = 0.68 * (1.0 - 0.42 * pinch)
            x_pull = g_sign * 0.24 * pinch
            row = []
            for iu in range(u_d + 1):
                fu = iu / u_d
                lx = (fu - 0.5) * width_cur + x_pull
                fold_z = math.sin(fu * 5.0 * math.pi) * (0.13 - 0.05 * pinch)
                row.append(bm_dr.verts.new(gvec(dcx + lx, gy, WALL_Z + 0.30 + fold_z)))
            d_grid.append(row)
        for iv in range(v_d):
            for iu in range(u_d):
                bm_dr.faces.new((d_grid[iv][iu], d_grid[iv][iu + 1], d_grid[iv + 1][iu + 1], d_grid[iv + 1][iu]))
    finalize_bm(bm_dr, "office_side_drapes", mat=mat_drapes, uv_scale=0.85, smooth=True, desired_normal_gltf=(0, 0, 1))

    # 2G. 4 Ornate Antique-Brass Wall Sconces + Warm Frosted-Glass Tulip Shades on Outer Flanking Pilasters!
    #     (Strictly on X_rel = +-7.5 & +-12.5 — NEVER on center +-2.5 piers behind Enemy!)
    bm_sc = bmesh.new()
    bm_sg = bmesh.new()
    for sx_rel in (-12.5, -7.5, 7.5, 12.5):
        sx = DESK_CX + sx_rel
        sy = 4.15
        sz = WALL_Z + 0.28
        # Sculpted neoclassical oval brass backplate escutcheon + finial
        bm_add_cyl(bm_sc, 0.16, 0.19, 0.06, segs=18, pos=(sx, sy, sz), rot=(math.pi * 0.5, 0, 0))
        bm_add_sphere(bm_sc, 0.075, segs=12, rings=8, pos=(sx, sy - 0.24, sz + 0.02), scale=(0.8, 1.5, 0.8))
        # Twin graceful S-curved antique brass sconce arms + bobeche cups + glowing warm tulip glass globes!
        for arm_s in (-1.0, 1.0):
            arm_pts = [
                (sx, sy - 0.05, sz + 0.04),
                (sx + arm_s * 0.14, sy - 0.16, sz + 0.18),
                (sx + arm_s * 0.28, sy - 0.10, sz + 0.28),
                (sx + arm_s * 0.30, sy + 0.08, sz + 0.28),
            ]
            bm_add_tube(bm_sc, arm_pts, radius=0.024, radial_segs=8)
            bm_add_cyl(bm_sc, 0.095, 0.052, 0.055, segs=16, pos=(sx + arm_s * 0.30, sy + 0.10, sz + 0.28))
            # Warm glowing frosted glass tulip globe shade
            bm_add_cyl(bm_sg, 0.115, 0.078, 0.24, segs=16, pos=(sx + arm_s * 0.30, sy + 0.24, sz + 0.28))
            bm_add_sphere(bm_sg, 0.115, segs=16, rings=8, pos=(sx + arm_s * 0.30, sy + 0.35, sz + 0.28), scale=(1.0, 0.55, 1.0))
        # Antique gold brass tie-back tassel band on outer curtains at Y=2.78
    for dx_rel, g_sign in drape_specs:
        bm_add_torus(bm_sc, 0.22, 0.034, maj_segs=20, min_segs=8, pos=(DESK_CX + dx_rel + g_sign * 0.24, 2.78, WALL_Z + 0.30))
    finalize_bm(bm_sc, "office_wall_sconces", mat=mat_brass, uv_scale=2.2, smooth=True)
    finalize_bm(bm_sg, "office_sconce_globes", mat=mat_sconce_globe, smooth=True)

    # 3. Recessed Brass Perimeter Fillet Framing the Stitched Leather Desktop Pad (`desk_plank_inlays`)
    bm_inlay = bmesh.new()
    in_x0, in_x1 = PAD_CX - hw_p - 0.032, PAD_CX + hw_p + 0.032
    in_z0, in_z1 = PAD_CZ - hd_p - 0.032, PAD_CZ + hd_p + 0.032
    bm_add_box(bm_inlay, PAD_W + 0.11, 0.010, 0.044, pos=(PAD_CX, 0.005, in_z0), bevel=0.002)
    bm_add_box(bm_inlay, PAD_W + 0.11, 0.010, 0.044, pos=(PAD_CX, 0.005, in_z1), bevel=0.002)
    bm_add_box(bm_inlay, 0.044, 0.010, PAD_D + 0.11, pos=(in_x0, 0.005, PAD_CZ), bevel=0.002)
    bm_add_box(bm_inlay, 0.044, 0.010, PAD_D + 0.11, pos=(in_x1, 0.005, PAD_CZ), bevel=0.002)
    finalize_bm(bm_inlay, "desk_plank_inlays", mat=mat_brass, uv_scale=1.2)

    # 4. Required Node: argentina_map_mesh (exact X:[-3.8,+3.6], Z:[-2.8,+2.6], Y=0.015, exact [0,1] UVs North=-Z!)
    MAP_X0, MAP_X1 = -3.8, 3.6
    MAP_Z0, MAP_Z1 = -2.8, 2.6
    MAP_W, MAP_D = MAP_X1 - MAP_X0, MAP_Z1 - MAP_Z0
    MAP_CX, MAP_CZ = (MAP_X0 + MAP_X1) * 0.5, (MAP_Z0 + MAP_Z1) * 0.5
    MAP_Y = 0.015

    bm_map = bmesh.new()
    nx_segs, nz_segs = 22, 16
    mgrid = []
    for iz in range(nz_segs + 1):
        vz = iz / nz_segs
        lz = -MAP_D * 0.5 + vz * MAP_D
        row = []
        for ix in range(nx_segs + 1):
            ux = ix / nx_segs
            lx = -MAP_W * 0.5 + ux * MAP_W
            ax = abs(lx) / (MAP_W * 0.5)
            az = abs(lz) / (MAP_D * 0.5)
            ex = max(0.0, (ax - 0.84) / 0.16)
            ez = max(0.0, (az - 0.82) / 0.18)
            curl = ((ex * ez) ** 1.35) * 0.045
            ripple = ((ex ** 2.2) + (ez ** 2.2)) * (0.011 + 0.006 * math.sin(lx * 2.1 + lz * 1.7))
            row.append(bm_map.verts.new(gvec(lx, MAP_Y + curl + ripple, lz)))
        mgrid.append(row)

    uv_m = bm_map.loops.layers.uv.verify()
    for iz in range(nz_segs):
        for ix in range(nx_segs):
            v00 = mgrid[iz][ix]
            v10 = mgrid[iz][ix + 1]
            v11 = mgrid[iz + 1][ix + 1]
            v01 = mgrid[iz + 1][ix]
            f = bm_map.faces.new((v00, v01, v11, v10))
            u0, u1 = ix / nx_segs, (ix + 1) / nx_segs
            vv0, vv1 = 1.0 - (iz / nz_segs), 1.0 - ((iz + 1) / nz_segs)
            f.loops[0][uv_m].uv = (u0, vv0)
            f.loops[1][uv_m].uv = (u0, vv1)
            f.loops[2][uv_m].uv = (u1, vv1)
            f.loops[3][uv_m].uv = (u1, vv0)

    finalize_bm(bm_map, "argentina_map_mesh", mat=mat_parchment, loc=(MAP_CX, 0.0, MAP_CZ), auto_uv=False, smooth=True, desired_normal_gltf=(0, 1, 0))

    # 5. Required Node: clipboard_stand (preserved cleanly hidden by DeskEnvironment.tsx)
    clip_stand = make_empty("clipboard_stand", loc=(5.45, 0.0, 0.35), rot=(0.0, -0.14, 0.0))
    bm_cw = bmesh.new()
    bm_add_box(bm_cw, 2.25, 0.085, 3.15, pos=(0, 0.16, 0), rot=(0.085, 0, 0), bevel=0.012)
    finalize_bm(bm_cw, "clipboard_wood_board", mat=mat_apron, parent=clip_stand, uv_scale=0.8)
    bm_cp = bmesh.new()
    bm_add_box(bm_cp, 1.98, 0.022, 2.80, pos=(0, 0.228, 0.03), rot=(0.085, 0, 0))
    finalize_bm(bm_cp, "clipboard_paper_stack", mat=mat_clip_paper, parent=clip_stand)

    # 6. 4 Jewel-Lensed Brass Action Quota Indicator Lamps (centered at X=-0.10, Z=3.24 right ahead of Player HQ Crest!)
    QUOTA_CX = -0.10
    QUOTA_Z = 3.24
    bm_qh = bmesh.new()
    bm_add_box(bm_qh, 1.88, 0.082, 0.28, pos=(QUOTA_CX, 0.041, QUOTA_Z), bevel=0.009)
    bm_add_box(bm_qh, 1.96, 0.030, 0.34, pos=(QUOTA_CX, 0.015, QUOTA_Z), bevel=0.006)
    finalize_bm(bm_qh, "quota_lamp_console", mat=mat_apron, uv_scale=1.5)

    bm_qb = bmesh.new()
    bm_add_box(bm_qb, 1.82, 0.016, 0.24, pos=(QUOTA_CX, 0.088, QUOTA_Z), bevel=0.004)
    bm_add_box(bm_qb, 0.028, 0.028, 0.20, pos=(QUOTA_CX - 0.34, 0.102, QUOTA_Z), bevel=0.004)
    for rx in (QUOTA_CX - 0.86, QUOTA_CX + 0.86):
        for rz in (QUOTA_Z - 0.09, QUOTA_Z + 0.09):
            bm_add_rivet(bm_qb, 0.014, pos=(rx, 0.098, rz))

    quota_specs = [
        ("quota_lamp_minion", QUOTA_CX - 0.60, (0.24, 0.56, 1.0), (0.12, 0.42, 1.0)),
        ("quota_lamp_policy_1", QUOTA_CX - 0.10, (0.92, 0.28, 0.22), (0.80, 0.14, 0.10)),
        ("quota_lamp_policy_2", QUOTA_CX + 0.25, (0.92, 0.28, 0.22), (0.80, 0.14, 0.10)),
        ("quota_lamp_policy_3", QUOTA_CX + 0.60, (0.92, 0.28, 0.22), (0.80, 0.14, 0.10)),
    ]
    for qname, qx, qcol, qemi in quota_specs:
        bm_add_cyl(bm_qb, 0.088, 0.102, 0.044, segs=8, pos=(qx, 0.112, QUOTA_Z))
        bm_add_torus(bm_qb, 0.082, 0.013, maj_segs=16, min_segs=6, pos=(qx, 0.133, QUOTA_Z))
        qmat = make_pbr_mat(f"mat_{qname}", base_color=qcol, emission=qemi, emission_strength=1.5, metallic=0.08, roughness=0.14, coat_weight=0.9)
        bm_l = bmesh.new()
        bm_add_sphere(bm_l, 0.070, segs=10, rings=6, scale=(1.0, 0.78, 1.0))
        finalize_bm(bm_l, qname, mat=qmat, loc=(qx, 0.130, QUOTA_Z), smooth=False)

    # 7. Required Node: desk_pins (4 turned-brass thumbtacks pinning the 4 corners of the Argentina map!)
    bm_pins = bmesh.new()
    pin_locs = [
        (-3.66, 0.036, -2.66, 0.08, -0.06),
        (-3.66, 0.036, 2.46, -0.07, 0.09),
        (3.46, 0.036, -2.66, 0.09, 0.11),
        (3.46, 0.036, 2.46, -0.08, -0.09),
    ]
    for px, py, pz, prx, prz in pin_locs:
        bm_add_cyl(bm_pins, 0.012, 0.008, 0.095, segs=8, pos=(px, py + 0.045, pz), rot=(prx, 0, prz))
        bm_add_cyl(bm_pins, 0.048, 0.034, 0.038, segs=14, pos=(px, py + 0.098, pz), rot=(prx, 0, prz))
        bm_add_sphere(bm_pins, 0.072, segs=14, rings=8, pos=(px, py + 0.112, pz), rot=(prx, 0, prz), scale=(1.0, 0.48, 1.0))
    finalize_bm(bm_pins, "desk_pins", mat=mat_bright, uv_scale=4.0, smooth=True)

    # =========================================================================
    # 8. WATCHMAKER DESKTOP TRIMMINGS (Nestled cleanly on outer right margin X in [+5.35, +6.45],
    #    leaving ENTIRE left wing X in [-6.8, -4.0] 100% open for staggered statues + front-left Trinity!)
    # =========================================================================

    # (A) Cut-Crystal Octagonal Inkwell + Stepped Brass Saucer & Hinged Lid ([5.82, 0, -2.25])
    iw_pos = (5.82, 0.0, -2.25)
    bm_ig = bmesh.new()
    bm_add_cyl(bm_ig, 0.21, 0.25, 0.26, segs=8, pos=(iw_pos[0], 0.148, iw_pos[2]))
    bm_add_cyl(bm_ig, 0.135, 0.195, 0.075, segs=8, pos=(iw_pos[0], 0.315, iw_pos[2]))
    finalize_bm(bm_ig, "prop_inkwell_glass", mat=mat_glass, smooth=False)

    bm_if = bmesh.new()
    bm_add_cyl(bm_if, 0.180, 0.200, 0.175, segs=8, pos=(iw_pos[0], 0.118, iw_pos[2]))
    finalize_bm(bm_if, "prop_inkwell_fluid", mat=mat_ink)

    bm_add_cyl(bm_qb, 0.31, 0.35, 0.028, segs=24, pos=(iw_pos[0], 0.018, iw_pos[2]))
    bm_add_torus(bm_qb, 0.33, 0.014, maj_segs=24, min_segs=6, pos=(iw_pos[0], 0.032, iw_pos[2]))
    bm_add_cyl(bm_qb, 0.142, 0.152, 0.068, segs=18, pos=(iw_pos[0], 0.365, iw_pos[2]))
    bm_add_cyl(bm_qb, 0.132, 0.138, 0.048, segs=18, pos=(iw_pos[0], 0.478, iw_pos[2] - 0.125), rot=(-1.12, 0, 0))

    # (B) Ebonite & Engraved Gold-Nib Fountain Pen with Brass Clip ([5.65, 0.056, -1.25])
    pen_yaw = 0.38
    pen_origin = (5.65, 0.056, -1.25)
    bm_pen = bmesh.new()
    pen_prof = [
        (0.0, -0.56), (0.040, -0.50), (0.052, -0.28), (0.054, 0.08),
        (0.048, 0.24), (0.040, 0.36), (0.032, 0.42), (0.0, 0.42),
    ]
    bm_add_lathe(bm_pen, pen_prof, segs=16, rot=(0, 0, -math.pi * 0.5))
    bmesh.ops.transform(bm_pen, matrix=gmat_trs(pos=pen_origin, rot=(0, pen_yaw, 0)), verts=bm_pen.verts)
    finalize_bm(bm_pen, "prop_fountain_pen", mat=mat_ebonite, smooth=True)

    pen_trim_v = []
    pen_trim_v += bm_add_cyl(bm_qb, 0.056, 0.056, 0.044, segs=16, pos=(0.06, 0, 0), rot=(0, 0, -math.pi * 0.5))
    pen_trim_v += bm_add_cyl(bm_qb, 0.055, 0.055, 0.016, segs=16, pos=(-0.44, 0, 0), rot=(0, 0, -math.pi * 0.5))
    pen_trim_v += bm_add_box(bm_qb, 0.26, 0.012, 0.018, pos=(-0.30, 0.056, 0), bevel=0.002)
    pen_trim_v += bm_add_cyl(bm_qb, 0.005, 0.030, 0.145, segs=8, pos=(0.48, 0, 0), rot=(0, 0, -math.pi * 0.5))
    bmesh.ops.transform(bm_qb, matrix=gmat_trs(pos=pen_origin, rot=(0, pen_yaw, 0)), verts=pen_trim_v)

    # (C) Engraved Open Brass Pocket Watch + Ivory Roman Dial + Fob Chain ([5.82, 0, -3.05], inside compact desk!)
    pw_x, pw_z = 5.82, -3.05
    bm_add_cyl(bm_qb, 0.33, 0.31, 0.090, segs=28, pos=(pw_x, 0.048, pw_z))
    bm_add_torus(bm_qb, 0.325, 0.025, maj_segs=28, min_segs=8, pos=(pw_x, 0.098, pw_z))
    bm_add_cyl(bm_qb, 0.054, 0.048, 0.082, segs=12, pos=(pw_x, 0.064, pw_z - 0.35), rot=(math.pi * 0.5, 0, 0))
    bm_add_torus(bm_qb, 0.088, 0.016, maj_segs=16, min_segs=6, pos=(pw_x, 0.064, pw_z - 0.43))
    bm_add_cyl(bm_qb, 0.31, 0.31, 0.022, segs=26, pos=(pw_x - 0.43, 0.24, pw_z), rot=(0, 0, 1.05))
    chain_pts = [
        (pw_x, 0.048, pw_z - 0.48), (pw_x + 0.24, 0.022, pw_z - 0.45), (pw_x + 0.52, 0.020, pw_z - 0.22),
        (pw_x + 0.62, 0.020, pw_z + 0.14), (pw_x + 0.56, 0.020, pw_z + 0.48),
    ]
    bm_add_tube(bm_qb, chain_pts, radius=0.017, radial_segs=8)
    make_uv_circle_obj("prop_pocket_watch_dial", 0.295, 28, mat_watch_dial, pos=(pw_x, 0.100, pw_z), rot=(-math.pi * 0.5, 0, 0.25))

    # (D) Vintage Brass Cartographer's Compass / Dividers (outer right-front margin [5.85, 0, 1.48], 100% clear of left wing!)
    cx, cz = 5.85, 1.48
    bm_comp = bmesh.new()
    bm_add_cyl(bm_comp, 0.084, 0.084, 0.050, segs=18, pos=(cx, 0.042, cz - 0.54))
    bm_add_cyl(bm_comp, 0.030, 0.030, 0.13, segs=10, pos=(cx, 0.042, cz - 0.65), rot=(math.pi * 0.5, 0, 0))
    bm_add_box(bm_comp, 0.048, 0.032, 1.10, pos=(cx - 0.22, 0.032, cz), rot=(0, -0.35, 0), bevel=0.006)
    bm_add_box(bm_comp, 0.048, 0.032, 1.10, pos=(cx + 0.20, 0.032, cz), rot=(0, 0.33, 0), bevel=0.006)
    bm_add_torus(bm_comp, 0.44, 0.014, maj_segs=16, min_segs=6, pos=(cx, 0.036, cz - 0.52), rot=(0, 1.15, 0), arc=0.82)
    finalize_bm(bm_comp, "prop_compass_dividers", mat=mat_bronze, uv_scale=2.2)

    # (E) Stacked Milled-Edge Sovereign Gold/Brass Coin Towers (outer right margin [5.82, 0.12] & [6.18, 0.42])
    coin_stacks = [
        (5.82, 0.12, 6), (6.18, 0.40, 4), (5.62, 0.52, 2),
    ]
    for sx, sz, count in coin_stacks:
        for k in range(count):
            ox = math.sin(k * 2.1 + sx) * 0.015
            oz = math.cos(k * 1.7 + sz) * 0.015
            bm_add_cyl(bm_qb, 0.168, 0.172, 0.040, segs=24, pos=(sx + ox, 0.024 + k * 0.041, sz + oz))
            bm_add_torus(bm_qb, 0.154, 0.008, maj_segs=24, min_segs=6, pos=(sx + ox, 0.044 + k * 0.041, sz + oz))

    finalize_bm(bm_qb, "desk_brass_trim", mat=mat_brass, uv_scale=1.6, smooth=True)

    # (F) Braided Cloth Power Cable snaking from back-left Banker Lamp [-5.95, -2.95] OVER far mahogany edge (Z=-3.82) into abyss!
    bm_cab = bmesh.new()
    cable_pts = [
        (-5.95, 0.032, -3.05),
        (-6.22, 0.026, -3.45),
        (-6.34, 0.026, -3.72),
        (-6.38, -0.020, -3.86),
        (-6.38, -0.22, -3.88),
        (-6.35, -0.85, -3.76),
    ]
    bm_add_tube(bm_cab, cable_pts, radius=0.025, radial_segs=8)
    finalize_bm(bm_cab, "prop_lamp_cable", mat=mat_iron, smooth=True)

    # (G) Loose Stamped Crimson Wax Seal Discs at right front margin ([5.65, 0, 2.75])
    bm_wx = bmesh.new()
    for wx, wz, wr in [(5.65, 2.75, 0.16), (5.96, 2.98, 0.13)]:
        bm_add_cyl(bm_wx, wr, wr * 1.06, 0.032, segs=20, pos=(wx, 0.018, wz))
        bm_add_torus(bm_wx, wr * 0.72, 0.016, maj_segs=20, min_segs=6, pos=(wx, 0.034, wz))
    finalize_bm(bm_wx, "prop_wax_seals", mat=mat_wax, uv_scale=4.0, smooth=True)

    return export_glb("desk_environment.glb")


# =============================================================================
# Main Execution
# =============================================================================

BUILDERS = [
    ("enemy_black_mist_hat.glb", build_enemy_black_mist_hat),
    ("player_hq_crest.glb", build_player_hq_crest),
    ("pedestal_quantized.glb", build_pedestal_quantized),
    ("vital_ct_candle.glb", build_vital_ct_candle),
    ("vital_fs_vaultbox.glb", build_vital_fs_vaultbox),
    ("vital_ro_factory.glb", build_vital_ro_factory),
    ("banker_lamp.glb", build_banker_lamp),
    ("enacted_stamp.glb", build_enacted_stamp),
    ("trinity_plaque.glb", build_trinity_plaque),
    ("crisis_flip_bar.glb", build_crisis_flip_bar),
    ("card_entity_3d.glb", build_card_entity_3d),
    ("desk_environment.glb", build_desk_environment),
]

if __name__ == "__main__":
    t_start = time.time()
    print(f"\nBuilding all {len(BUILDERS)} Blender 5.1.1 PBR .glb models into {OUTPUT_DIR}...\n")
    total_bytes = 0
    for fname, fn in BUILDERS:
        out_path = fn()
        total_bytes += os.path.getsize(out_path)
    total_mb = total_bytes / (1024.0 * 1024.0)
    print(f"\n------------------------------------------------------------------------")
    print(f"BLENDER BUILD COMPLETE: {len(BUILDERS)} .glb files | {total_mb:.3f} MB (budget <= 16.00 MB) | {time.time() - t_start:.1f}s")
    print(f"------------------------------------------------------------------------")
    if total_mb > 16.0:
        raise RuntimeError(f"Total .glb size {total_mb:.3f} MB exceeds 16.0 MB budget!")
