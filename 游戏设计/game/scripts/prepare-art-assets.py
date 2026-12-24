#!/usr/bin/env python3
"""
2D Art & Card Frame Asset Pipeline for Argentina Macroeconomic Policy Card Game.

Responsibilities:
1. Extracts the 3 user-approved blank card bases (A4_1 policy, A4_2 unit, A4_3 regime)
   from wooden tabletop photos, crops out the desk cleanly, normalizes to 512x768 RGBA,
   and punches out the interior 4:3 art window to true alpha=0 with a 2px soft inner bevel
   while preserving overlapping wax seals and ribbon banners intact.
2. Generates the 3 A8 faction variants (enemy_unit_blank, enemy_crisis_blank, curse_blank)
   with 100% identical pixel coordinates and alpha windows.
3. Converts raw generated artwork in game/public/assets/art/raw/ to optimized WebP assets:
   - map_argentina_parchment.webp (1280x720, 16:9 flat top-down)
   - art_*.webp (512x384, 4:3 KARDS oil-painting card illustrations)
4. Emits game/public/assets/art/manifest.json with exact dimensions, file sizes, and
   normalized frame layout coordinates.

Run with: /usr/bin/python3 game/scripts/prepare-art-assets.py
"""

from __future__ import annotations

import argparse
import json
import math
import os
from collections import deque
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

REPO_ROOT = Path(__file__).resolve().parents[2]
GAME_ROOT = Path(__file__).resolve().parents[1]
ROUND2_DIR = REPO_ROOT / "游戏性设计" / "视觉审核稿_Round2"
LEGACY_VIZ_DIR = REPO_ROOT / "游戏性设计" / "视觉效果图"

FRAMES_OUT_DIR = GAME_ROOT / "public" / "assets" / "frames"
ART_RAW_DIR = GAME_ROOT / "public" / "assets" / "art" / "raw"
ART_OUT_DIR = GAME_ROOT / "public" / "assets" / "art"

TARGET_W = 512
TARGET_H = 768

# Calibrated crop boxes on source 832x1248 A4 photographs (verified via grid overlay)
SOURCE_FRAMES = {
    "policy": {
        "file": "A4_1_即时政策卡_空白底座.jpg",
        "crop": (103, 144, 728, 1103),
        "corner_radius": 13,
        "corner_fill": (222, 207, 178),
        "artBox": {"x": 57, "y": 143, "w": 398, "h": 291},
        "costBox": {"x": 32, "y": 54, "w": 184, "h": 62},
        "costSlots": [
            {"x": 34, "y": 56, "w": 82, "h": 58},
            {"x": 130, "y": 56, "w": 82, "h": 58},
        ],
        "sealCenter": {"x": 428, "y": 90, "r": 74},
        "titleBox": {"x": 32, "y": 464, "w": 448, "h": 50},
        "bodyBox": {"x": 54, "y": 540, "w": 404, "h": 178},
        "leftStatBox": None,
        "rightStatBox": None,
        "sealZone": (338, 140, 460, 184),
        "ribbonZone": None,
    },
    "unit": {
        "file": "A4_2_随从机构卡_空白底座.jpg",
        "crop": (124, 205, 706, 1043),
        "corner_radius": 12,
        "corner_fill": (132, 111, 74),
        "artBox": {"x": 63, "y": 134, "w": 387, "h": 289},
        "costBox": {"x": 60, "y": 44, "w": 136, "h": 48},
        "costSlots": [
            {"x": 64, "y": 46, "w": 56, "h": 44},
            {"x": 136, "y": 46, "w": 56, "h": 44},
        ],
        "sealCenter": {"x": 414, "y": 100, "r": 72},
        "titleBox": {"x": 58, "y": 460, "w": 396, "h": 46},
        "bodyBox": {"x": 70, "y": 536, "w": 372, "h": 112},
        "leftStatBox": {"x": 40, "y": 660, "w": 68, "h": 68},
        "rightStatBox": {"x": 412, "y": 652, "w": 68, "h": 76},
        "sealZone": (336, 130, 456, 190),
        "ribbonZone": None,
    },
    "regime": {
        "file": "A4_3_长期效果体制卡_空白底座.jpg",
        "crop": (105, 163, 727, 1089),
        "corner_radius": 12,
        "corner_fill": (130, 110, 72),
        "artBox": {"x": 67, "y": 152, "w": 378, "h": 301},
        "costBox": {"x": 78, "y": 76, "w": 212, "h": 40},
        "costSlots": [
            {"x": 80, "y": 78, "w": 98, "h": 36},
            {"x": 192, "y": 78, "w": 96, "h": 36},
        ],
        "sealCenter": {"x": 402, "y": 114, "r": 72},
        "titleBox": {"x": 96, "y": 454, "w": 320, "h": 48},
        "bodyBox": {"x": 72, "y": 540, "w": 368, "h": 152},
        "leftStatBox": None,
        "rightStatBox": None,
        "sealZone": (320, 148, 452, 206),
        "ribbonZone": (67, 428, 445, 453),
    },
}


def clean_outer_corners(rgb: np.ndarray, radius: int, fill_rgb: tuple[int, int, int]) -> np.ndarray:
    """Replace stray dark walnut wood pixels outside the card's rounded corners."""
    out = rgb.copy()
    h, w, _ = out.shape
    yy, xx = np.mgrid[0:h, 0:w]
    # Distance outside rounded rectangle of size (w, h) with corner radius
    r = float(radius)
    dx = np.maximum(0.0, np.maximum(r - xx, xx - (w - 1 - r)))
    dy = np.maximum(0.0, np.maximum(r - yy, yy - (h - 1 - r)))
    dist = np.sqrt(dx * dx + dy * dy)
    outside = dist > r
    # Only replace pixels that look like dark wood outside the rounded edge
    luma = out.mean(axis=2)
    wood_like = outside & (luma < 120)
    out[wood_like] = np.array(fill_rgb, dtype=np.uint8)
    # Soft 1.5px transition right at corner rim
    rim = (dist > r - 1.5) & (dist <= r) & (luma < 90)
    out[rim] = np.array(fill_rgb, dtype=np.uint8)
    return out


def compute_window_mask(rgb: np.ndarray, key: str, cfg: dict[str, Any]) -> np.ndarray:
    """
    Compute exact boolean mask of interior linen canvas to punch to alpha=0.
    Uses exact rectangular bounds on clean edges, material-aware wax seal masking
    (eliminating beige cast-shadow halos on linen!), and column-scan ribbon arch
    tracing so overlapping wax seals and ribbons sit cleanly above the card art.
    """
    h, w, _ = rgb.shape
    box = cfg["artBox"]
    x0, y0 = box["x"], box["y"]
    x1, y1 = x0 + box["w"], y0 + box["h"]

    cand = np.zeros((h, w), dtype=bool)
    cand[y0:y1, x0:x1] = True

    arr_f = rgb.astype(np.float32)
    r, g, b = arr_f[:, :, 0], arr_f[:, :, 1], arr_f[:, :, 2]
    luma = 0.299 * r + 0.587 * g + 0.114 * b

    # 1) Seal overlap zone (top-right corner): keep ONLY the actual embossed wax seal opaque,
    #    punching out the pale neutral-beige cast shadow on linen underneath it!
    if cfg["sealZone"] is not None:
        sx0, sy0, sx1, sy1 = cfg["sealZone"]
        sx0, sy0 = max(x0, sx0), max(y0, sy0)
        sx1, sy1 = min(x1, sx1), min(y1, sy1)
        sr = r[sy0:sy1, sx0:sx1]
        sg = g[sy0:sy1, sx0:sx1]
        sb = b[sy0:sy1, sx0:sx1]
        sl = luma[sy0:sy1, sx0:sx1]

        if key == "policy":
            # Crimson wax seal: distinctly red (r - g > 20 and r - b > 34) or very dark red rim
            is_wax = ((sr - sg) > 20.0) & ((sr - sb) > 34.0)
            is_wax |= (sl < 92.0) & ((sr - sb) > 16.0)
        elif key == "unit":
            # Navy blue wax seal: cool blue/slate (b >= r - 6) or dark blue-gray rim (luma < 118)
            is_wax = ((sb >= sr - 6.0) & (sl < 175.0)) | ((sl < 105.0) & ((sr - sb) < 12.0))
        else:
            # Regime gold wax seal: rich amber-gold chroma (r - b > 46) or dark bronze rim
            is_wax = ((sr - sb) > 46.0) & (sl < 205.0)
            is_wax |= (sl < 112.0) & ((sr - sb) > 22.0)

        # Clean up wax mask smoothly (close tiny specular pinholes, keep solid wax silhouette)
        wax_img = Image.fromarray((is_wax.astype(np.uint8) * 255))
        wax_img = wax_img.filter(ImageFilter.MaxFilter(3)).filter(ImageFilter.MinFilter(3))
        is_wax_clean = np.array(wax_img) > 127
        cand[sy0:sy1, sx0:sx1] = ~is_wax_clean

    # 2) Ribbon banner overlap zone (regime bottom arch): trace exact per-column top ink edge
    if cfg["ribbonZone"] is not None:
        rx0, ry0, rx1, ry1 = cfg["ribbonZone"]
        rx0, ry0 = max(x0, rx0), max(y0, ry0)
        rx1, ry1 = min(x1, rx1), min(y1, ry1)
        for col_x in range(rx0, rx1):
            col_luma = luma[ry0:ry1, col_x]
            dark_hits = np.where(col_luma < 152.0)[0]
            if len(dark_hits) > 0:
                cut_y = ry0 + int(dark_hits[0])
                cand[cut_y:y1, col_x] = False

    # BFS flood-fill from unobstructed window center so no isolated specks ever get punched
    seed_x = x0 + box["w"] // 2
    seed_y = y0 + box["h"] // 2
    visited = np.zeros((h, w), dtype=bool)
    if cand[seed_y, seed_x]:
        q: deque[tuple[int, int]] = deque([(seed_y, seed_x)])
        visited[seed_y, seed_x] = True
        while q:
            cy, cx = q.popleft()
            for ny, nx in ((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1)):
                if y0 <= ny < y1 and x0 <= nx < x1 and cand[ny, nx] and not visited[ny, nx]:
                    visited[ny, nx] = True
                    q.append((ny, nx))

    mask_img = Image.fromarray((visited.astype(np.uint8) * 255))
    mask_img = mask_img.filter(ImageFilter.MaxFilter(3)).filter(ImageFilter.MinFilter(3))
    clean = np.array(mask_img) > 127

    final_mask = np.zeros((h, w), dtype=bool)
    final_mask[y0:y1, x0:x1] = clean[y0:y1, x0:x1]
    return final_mask


def apply_window_alpha_and_bevel(rgb: np.ndarray, window_mask: np.ndarray) -> np.ndarray:
    """
    Build RGBA image with alpha=0 inside window_mask and a subtle 2px soft inner bevel
    along the boundary so card illustrations sit recessed underneath the frame seamlessly.
    """
    h, w, _ = rgb.shape
    rgba = np.zeros((h, w, 4), dtype=np.uint8)
    rgba[:, :, :3] = rgb
    rgba[:, :, 3] = 255

    # Compute inner distance rings (1px, 2px, 3px inside window_mask) via fast 3x3 erosion
    m0 = window_mask
    # 8-connected erosion via min of shifted copies
    def erode_1px(m: np.ndarray) -> np.ndarray:
        p = np.pad(m, 1, mode="constant", constant_values=False)
        return (
            p[0:-2, 0:-2] & p[0:-2, 1:-1] & p[0:-2, 2:]
            & p[1:-1, 0:-2] & p[1:-1, 1:-1] & p[1:-1, 2:]
            & p[2:, 0:-2] & p[2:, 1:-1] & p[2:, 2:]
        )

    m1 = erode_1px(m0)  # distance >= 2
    m2 = erode_1px(m1)  # distance >= 3 (strict interior -> true alpha=0)

    ring1 = m0 & ~m1  # 1px inner lip
    ring2 = m1 & ~m2  # 2px inner soft bevel

    # True alpha=0 everywhere strictly inside the art window
    rgba[m2, 3] = 0
    rgba[m2, :3] = 0

    # Subtle 2px dark recessed bevel lip casting gentle depth onto the painting below
    rgba[ring1, :3] = (rgba[ring1, :3].astype(np.float32) * 0.42).astype(np.uint8)
    rgba[ring1, 3] = 175

    rgba[ring2, :3] = (rgba[ring2, :3].astype(np.float32) * 0.28).astype(np.uint8)
    rgba[ring2, 3] = 72

    return rgba


def make_noise_field(h: int, w: int, seed: int) -> np.ndarray:
    """Deterministic multi-octave smooth value noise in [0, 1] for organic rust/scorch patina."""
    rng = np.random.default_rng(seed)
    acc = np.zeros((h, w), dtype=np.float32)
    weight_sum = 0.0
    for grid_h, grid_w, weight in ((12, 8, 0.50), (24, 16, 0.30), (64, 42, 0.20)):
        coarse = rng.random((grid_h, grid_w), dtype=np.float32)
        img = Image.fromarray((coarse * 255).astype(np.uint8)).resize(
            (w, h), Image.Resampling.BICUBIC
        )
        acc += (np.array(img, dtype=np.float32) / 255.0) * weight
        weight_sum += weight
    return acc / weight_sum


def make_enemy_unit_variant(unit_rgba: np.ndarray, cfg: dict[str, Any]) -> np.ndarray:
    """
    A8 Variant: enemy_unit_blank.png
    Rusted crimson-iron border tint (#4A1916 / tarnished bronze) + dark crimson wax seal shift.
    Preserves 100% identical alpha mask and coordinates.
    """
    out = unit_rgba.copy()
    rgb = out[:, :, :3].astype(np.float32)
    h, w, _ = rgb.shape
    r, g, b = rgb[:, :, 0], rgb[:, :, 1], rgb[:, :, 2]
    luma = 0.299 * r + 0.587 * g + 0.114 * b

    yy, xx = np.mgrid[0:h, 0:w]
    sc = cfg["sealCenter"]
    seal_dist = np.sqrt((xx - sc["x"]) ** 2 + (yy - sc["y"]) ** 2)
    in_seal = seal_dist < (sc["r"] + 16)

    # Identify parchment body region (light warm paper inside bodyBox frame)
    body = cfg["bodyBox"]
    in_body_rect = (
        (xx >= body["x"] - 8)
        & (xx <= body["x"] + body["w"] + 8)
        & (yy >= body["y"] - 8)
        & (yy <= body["y"] + 166)
    )
    is_parchment = in_body_rect & (luma > 155.0) & ((r - b) > 10.0)

    # Identify blue-slate metal frame vs brass trim
    is_blue_steel = ((b >= r - 6.0) | ((b > g - 4.0) & (luma < 145.0))) & ~is_parchment
    is_brass = ~is_blue_steel & ~is_parchment & ~in_seal

    rust_noise = make_noise_field(h, w, seed=1989)

    # 1) Blue-slate steel -> rusted crimson-iron (#4A1916 base with warm iron rust highlights)
    # Preserve normalized luminance & micro-scratches!
    steel_norm = np.clip(luma / 115.0, 0.0, 1.8)
    rust_shift = 0.85 + 0.35 * rust_noise
    new_r = np.clip(steel_norm * (94.0 * rust_shift), 16, 205)
    new_g = np.clip(steel_norm * (35.0 * (0.9 + 0.2 * rust_noise)), 8, 125)
    new_b = np.clip(steel_norm * 30.0, 8, 108)

    out_rgb = rgb.copy()
    out_rgb[is_blue_steel, 0] = new_r[is_blue_steel]
    out_rgb[is_blue_steel, 1] = new_g[is_blue_steel]
    out_rgb[is_blue_steel, 2] = new_b[is_blue_steel]

    # 2) Brass brackets/rivets/sockets -> darker tarnished antique bronze
    out_rgb[is_brass, 0] = np.clip(r[is_brass] * 0.92 + 6.0, 0, 255)
    out_rgb[is_brass, 1] = np.clip(g[is_brass] * 0.75, 0, 255)
    out_rgb[is_brass, 2] = np.clip(b[is_brass] * 0.58, 0, 255)

    # 3) Navy wax seal -> deep dark crimson wax seal (preserving embossed temple speculars!)
    seal_blue = in_seal & ((b > r - 8.0) | (luma < 130.0))
    seal_norm = np.clip(luma / 95.0, 0.0, 2.0)
    # Smooth blend near outer seal radius so rim transitions cleanly
    seal_blend = np.clip((sc["r"] + 16 - seal_dist) / 14.0, 0.0, 1.0)
    sr = np.clip(seal_norm * 138.0, 18, 228)
    sg = np.clip(seal_norm * 26.0, 6, 92)
    sb = np.clip(seal_norm * 24.0, 6, 86)
    mask_s = seal_blue & (seal_blend > 0.0)
    sb_w = seal_blend[mask_s]
    out_rgb[mask_s, 0] = out_rgb[mask_s, 0] * (1 - sb_w) + sr[mask_s] * sb_w
    out_rgb[mask_s, 1] = out_rgb[mask_s, 1] * (1 - sb_w) + sg[mask_s] * sb_w
    out_rgb[mask_s, 2] = out_rgb[mask_s, 2] * (1 - sb_w) + sb[mask_s] * sb_w

    # 4) Parchment body -> slight warm smoke/aged tint (stays bright & ultra-legible for dark ink)
    out_rgb[is_parchment, 0] = np.clip(r[is_parchment] * 0.96, 0, 255)
    out_rgb[is_parchment, 1] = np.clip(g[is_parchment] * 0.91, 0, 255)
    out_rgb[is_parchment, 2] = np.clip(b[is_parchment] * 0.85, 0, 255)

    out[:, :, :3] = np.clip(out_rgb, 0, 255).astype(np.uint8)
    return out


def make_enemy_crisis_variant(policy_rgba: np.ndarray, cfg: dict[str, Any]) -> np.ndarray:
    """
    A8 Variant: enemy_crisis_blank.png
    Deep blood-iron urgent tint derived from policy_blank.png with identical coordinates.
    """
    out = policy_rgba.copy()
    rgb = out[:, :, :3].astype(np.float32)
    h, w, _ = rgb.shape
    r, g, b = rgb[:, :, 0], rgb[:, :, 1], rgb[:, :, 2]
    luma = 0.299 * r + 0.587 * g + 0.114 * b

    yy, xx = np.mgrid[0:h, 0:w]
    sc = cfg["sealCenter"]
    seal_dist = np.sqrt((xx - sc["x"]) ** 2 + (yy - sc["y"]) ** 2)
    in_seal = seal_dist < (sc["r"] + 12)

    # Distance from nearest card outer edge (for urgent blood-iron border frame gradient)
    edge_dist = np.minimum(np.minimum(xx, w - 1 - xx), np.minimum(yy, h - 1 - yy)).astype(np.float32)
    noise = make_noise_field(h, w, seed=2001)

    # Outer frame border zone (outer 48px margin) -> deep blood-iron stain
    border_mask = np.clip((48.0 - edge_dist) / 34.0, 0.0, 1.0)
    out_rgb = rgb.copy()

    # Keep interior parchment readable warm-tinted cream, stain outer frame deep oxblood-iron
    out_rgb[:, :, 0] = np.clip(r * 0.95 + 4.0, 0, 255)
    out_rgb[:, :, 1] = np.clip(g * 0.84, 0, 255)
    out_rgb[:, :, 2] = np.clip(b * 0.77, 0, 255)

    # Identify actual red wax seal pixels cleanly (zero circular halo on surrounding paper!)
    is_red_wax = in_seal & (((r - g) > 20.0) & ((r - b) > 32.0))
    wax_soft = np.array(
        Image.fromarray((is_red_wax.astype(np.uint8) * 255)).filter(ImageFilter.GaussianBlur(1.5)),
        dtype=np.float32,
    ) / 255.0

    iron_w = np.clip(border_mask * (0.72 + 0.22 * noise), 0.0, 0.86)
    cbox = cfg["costBox"]
    in_cost_interior = (
        (xx >= cbox["x"])
        & (xx <= cbox["x"] + cbox["w"])
        & (yy >= cbox["y"])
        & (yy <= cbox["y"] + cbox["h"])
    )
    iron_w[in_cost_interior] *= 0.18
    iron_w *= (1.0 - wax_soft)

    luma_norm = np.clip(luma / 210.0, 0.1, 1.2)
    iron_r = luma_norm * 104.0
    iron_g = luma_norm * 30.0
    iron_b = luma_norm * 26.0

    out_rgb[:, :, 0] = out_rgb[:, :, 0] * (1.0 - iron_w) + iron_r * iron_w
    out_rgb[:, :, 1] = out_rgb[:, :, 1] * (1.0 - iron_w) + iron_g * iron_w
    out_rgb[:, :, 2] = out_rgb[:, :, 2] * (1.0 - iron_w) + iron_b * iron_w

    # Deepen actual red wax seal to dark arterial crimson (preserving embossed highlights)
    seal_r = np.clip(r * 0.78, 0, 255)
    seal_g = np.clip(g * 0.44, 0, 255)
    seal_b = np.clip(b * 0.44, 0, 255)
    out_rgb[:, :, 0] = out_rgb[:, :, 0] * (1.0 - wax_soft) + seal_r * wax_soft
    out_rgb[:, :, 1] = out_rgb[:, :, 1] * (1.0 - wax_soft) + seal_g * wax_soft
    out_rgb[:, :, 2] = out_rgb[:, :, 2] * (1.0 - wax_soft) + seal_b * wax_soft

    # Oxidize brass cost plaque outside cost slots
    in_plaque = (xx <= 248) & (yy >= 40) & (yy <= 130) & ~in_cost_interior & (luma < 185)
    out_rgb[in_plaque, 0] = np.clip(r[in_plaque] * 0.76, 0, 255)
    out_rgb[in_plaque, 1] = np.clip(g[in_plaque] * 0.56, 0, 255)
    out_rgb[in_plaque, 2] = np.clip(b[in_plaque] * 0.44, 0, 255)

    out[:, :, :3] = np.clip(out_rgb, 0, 255).astype(np.uint8)
    return out


def make_curse_variant(policy_rgba: np.ndarray, cfg: dict[str, Any]) -> np.ndarray:
    """
    A8 Variant: curse_blank.png
    Charred dark-slate scorched paper (#1E1B1A) + scorched edge vignette + black tar wax seal shift.
    Preserves 100% identical alpha mask and coordinates.
    """
    out = policy_rgba.copy()
    rgb = out[:, :, :3].astype(np.float32)
    h, w, _ = rgb.shape
    r, g, b = rgb[:, :, 0], rgb[:, :, 1], rgb[:, :, 2]
    luma = 0.299 * r + 0.587 * g + 0.114 * b

    yy, xx = np.mgrid[0:h, 0:w]
    sc = cfg["sealCenter"]
    seal_dist = np.sqrt((xx - sc["x"]) ** 2 + (yy - sc["y"]) ** 2)
    in_seal = seal_dist < (sc["r"] + 16)
    in_plaque_box = (xx <= 250) & (yy >= 40) & (yy <= 132)

    noise = make_noise_field(h, w, seed=1975)
    noise_fine = make_noise_field(h, w, seed=2002)

    # Edge distance for organic charred/scorched border vignette
    edge_dist = np.minimum(np.minimum(xx, w - 1 - xx), np.minimum(yy, h - 1 - yy)).astype(np.float32)
    scorch_reach = 56.0 + 44.0 * noise
    scorch = np.clip((scorch_reach - edge_dist) / scorch_reach, 0.0, 1.0) ** 1.45

    # Convert bright paper into charred dark-slate parchment (#36312E interior -> #1A1716 charred edge)
    luma_norm = np.clip(luma / 225.0, 0.0, 1.15)
    slate_r = luma_norm * (62.0 + 14.0 * noise_fine)
    slate_g = luma_norm * (56.0 + 12.0 * noise_fine)
    slate_b = luma_norm * (53.0 + 11.0 * noise_fine)

    char_factor = 1.0 - 0.52 * scorch
    out_rgb = np.stack([slate_r * char_factor, slate_g * char_factor, slate_b * char_factor], axis=2)

    # Give ONLY the fine decorative red pinstripes a subtle smoldering ember crimson accent
    is_red_line = ((r - g) > 36.0) & ((r - b) > 42.0) & ~in_seal & ~in_plaque_box
    out_rgb[is_red_line, 0] = np.clip(r[is_red_line] * 0.72, 48, 168)
    out_rgb[is_red_line, 1] = np.clip(g[is_red_line] * 0.30, 16, 54)
    out_rgb[is_red_line, 2] = np.clip(b[is_red_line] * 0.28, 14, 48)

    # Top-left cost slot interiors -> clean uniform dark charcoal slate
    cbox = cfg["costBox"]
    in_cost_interior = (
        (xx >= cbox["x"])
        & (xx <= cbox["x"] + cbox["w"])
        & (yy >= cbox["y"])
        & (yy <= cbox["y"] + cbox["h"])
        & (luma > 165)
    )
    out_rgb[in_cost_interior, 0] = 44.0
    out_rgb[in_cost_interior, 1] = 39.0
    out_rgb[in_cost_interior, 2] = 37.0

    # Top-right crimson wax seal ONLY (never border stripes or bounce-lit paper!) -> glossy black tar wax
    is_wax_seal = in_seal & ((r - g) > 32.0) & ((r - b) > 50.0) & (luma < 168.0)
    wax_closed = Image.fromarray((is_wax_seal.astype(np.uint8) * 255)).filter(ImageFilter.MaxFilter(3)).filter(ImageFilter.MinFilter(3))
    wax_soft = np.array(wax_closed.filter(ImageFilter.GaussianBlur(1.0)), dtype=np.float32) / 255.0
    seal_luma = np.clip(luma / 145.0, 0.0, 1.6)
    tar_val = np.clip((seal_luma ** 1.35) * 66.0 + 12.0, 10, 118)
    out_rgb[:, :, 0] = out_rgb[:, :, 0] * (1.0 - wax_soft) + (tar_val * 1.02) * wax_soft
    out_rgb[:, :, 1] = out_rgb[:, :, 1] * (1.0 - wax_soft) + (tar_val * 0.98) * wax_soft
    out_rgb[:, :, 2] = out_rgb[:, :, 2] * (1.0 - wax_soft) + (tar_val * 1.00) * wax_soft

    out[:, :, :3] = np.clip(out_rgb, 0, 255).astype(np.uint8)
    return out


def build_frames() -> dict[str, Any]:
    FRAMES_OUT_DIR.mkdir(parents=True, exist_ok=True)
    frame_info: dict[str, Any] = {}
    base_rgba: dict[str, np.ndarray] = {}

    for key, cfg in SOURCE_FRAMES.items():
        src_path = ROUND2_DIR / cfg["file"]
        if not src_path.exists():
            raise FileNotFoundError(f"Missing approved A4 frame source: {src_path}")

        im = Image.open(src_path).convert("RGB")
        cropped = im.crop(cfg["crop"]).resize((TARGET_W, TARGET_H), Image.Resampling.LANCZOS)
        rgb = clean_outer_corners(
            np.array(cropped, dtype=np.uint8),
            radius=cfg["corner_radius"],
            fill_rgb=cfg["corner_fill"],
        )
        window_mask = compute_window_mask(rgb, key, cfg)
        rgba = apply_window_alpha_and_bevel(rgb, window_mask)
        base_rgba[key] = rgba

        out_name = f"{key}_blank.png"
        out_path = FRAMES_OUT_DIR / out_name
        Image.fromarray(rgba).save(out_path, optimize=True)

        alpha_zero_px = int((rgba[:, :, 3] == 0).sum())
        frame_info[key] = {
            "file": f"./assets/frames/{out_name}",
            "width": TARGET_W,
            "height": TARGET_H,
            "bytes": out_path.stat().st_size,
            "transparentWindowPixels": alpha_zero_px,
            "artBox": cfg["artBox"],
            "costBox": cfg["costBox"],
            "costSlots": cfg["costSlots"],
            "sealCenter": cfg["sealCenter"],
            "titleBox": cfg["titleBox"],
            "bodyBox": cfg["bodyBox"],
            "leftStatBox": cfg["leftStatBox"],
            "rightStatBox": cfg["rightStatBox"],
        }
        print(f"[frame] {out_name}: {out_path.stat().st_size // 1024} KB, alpha=0 px={alpha_zero_px}")

    # Generate A8 faction variants with 100% identical coordinates & alpha windows
    variants = [
        ("enemy_unit", "unit", make_enemy_unit_variant),
        ("enemy_crisis", "policy", make_enemy_crisis_variant),
        ("curse", "policy", make_curse_variant),
    ]
    for vkey, base_key, fn in variants:
        v_rgba = fn(base_rgba[base_key], SOURCE_FRAMES[base_key])
        out_name = f"{vkey}_blank.png"
        out_path = FRAMES_OUT_DIR / out_name
        Image.fromarray(v_rgba).save(out_path, optimize=True)
        alpha_zero_px = int((v_rgba[:, :, 3] == 0).sum())
        base_meta = frame_info[base_key]
        frame_info[vkey] = {
            **base_meta,
            "file": f"./assets/frames/{out_name}",
            "bytes": out_path.stat().st_size,
            "transparentWindowPixels": alpha_zero_px,
        }
        print(f"[frame] {out_name}: {out_path.stat().st_size // 1024} KB, alpha=0 px={alpha_zero_px}")

    return frame_info


def center_crop_aspect(im: Image.Image, target_ratio: float) -> Image.Image:
    """Center-crop PIL image cleanly to target_ratio (w / h) without stretching."""
    w, h = im.size
    cur_ratio = w / h
    if abs(cur_ratio - target_ratio) < 0.01:
        return im
    if cur_ratio > target_ratio:
        new_w = int(round(h * target_ratio))
        left = (w - new_w) // 2
        return im.crop((left, 0, left + new_w, h))
    else:
        new_h = int(round(w / target_ratio))
        top = (h - new_h) // 2
        return im.crop((0, top, w, top + new_h))


def assert_source_aspect(im: Image.Image, src_name: str, target_ratio: float, tolerance: float = 0.02) -> None:
    """Enforce strict aspect-ratio gate so non-4:3 card artwork never silently ships."""
    w, h = im.size
    if h <= 0 or w <= 0:
        raise ValueError(f"[art-gate] Invalid image dimensions for {src_name}: {w}x{h}")
    cur_ratio = w / h
    if abs(cur_ratio - target_ratio) >= tolerance:
        raise ValueError(
            f"[art-gate] Aspect ratio mismatch on {src_name}: got {w}x{h} ({cur_ratio:.3f}), "
            f"expected {target_ratio:.3f} +/- {tolerance:.3f}."
        )


def audit_output_card_webps(allow_pending: bool = False) -> None:
    """Verify every exported card artwork WebP in ART_OUT_DIR satisfies 4:3 (512x384)."""
    if not ART_OUT_DIR.exists():
        return
    violations: list[str] = []
    for p in sorted(ART_OUT_DIR.glob("art_*.webp")):
        with Image.open(p) as im:
            w, h = im.size
        ratio = w / h if h else 0.0
        # Landscape map illustration art_enemy_hyperinflation.webp? Wait: check ratio if it's a card art too.
        if abs(ratio - (4.0 / 3.0)) >= 0.02 or (w, h) != (512, 384):
            violations.append(f"{p.name}: {w}x{h} (ratio {ratio:.3f})")
    if violations:
        msg = "[art-gate] Non-4:3 card artwork WebPs detected:\n  - " + "\n  - ".join(violations)
        if allow_pending:
            print(msg)
        else:
            raise SystemExit(msg)


def build_art_webps() -> dict[str, Any]:
    ART_OUT_DIR.mkdir(parents=True, exist_ok=True)
    art_entries: dict[str, Any] = {}

    if not ART_RAW_DIR.exists():
        print(f"[art] Raw directory does not exist yet: {ART_RAW_DIR}")
        return art_entries

    raw_files = sorted(
        p for p in ART_RAW_DIR.iterdir()
        if p.is_file() and p.suffix.lower() in {".jpg", ".jpeg", ".png", ".webp"}
    )

    for src in raw_files:
        stem = src.stem
        im = Image.open(src).convert("RGB")
        if stem == "map_argentina_parchment":
            assert_source_aspect(im, src.name, 16.0 / 9.0, tolerance=0.04)
            cropped = center_crop_aspect(im, 16.0 / 9.0)
            resized = cropped.resize((1280, 720), Image.Resampling.LANCZOS)
            out_path = ART_OUT_DIR / f"{stem}.webp"
            resized.save(out_path, format="WEBP", quality=86, method=6)
            art_entries[stem] = {
                "file": f"./assets/art/{stem}.webp",
                "width": 1280,
                "height": 720,
                "bytes": out_path.stat().st_size,
                "kind": "map",
            }
            print(f"[map]  {out_path.name}: 1280x720, {out_path.stat().st_size // 1024} KB")
        else:
            assert_source_aspect(im, src.name, 4.0 / 3.0, tolerance=0.02)
            cropped = center_crop_aspect(im, 4.0 / 3.0)
            resized = cropped.resize((512, 384), Image.Resampling.LANCZOS)
            out_path = ART_OUT_DIR / f"{stem}.webp"
            resized.save(out_path, format="WEBP", quality=84, method=6)
            art_entries[stem] = {
                "file": f"./assets/art/{stem}.webp",
                "width": 512,
                "height": 384,
                "bytes": out_path.stat().st_size,
                "kind": "card_art",
            }
            print(f"[art]  {out_path.name}: 512x384, {out_path.stat().st_size // 1024} KB")

    # Ensure art_fiscal_monetization exists (fallback cleanly from approved legacy card 09 only if raw missing)
    if "art_fiscal_monetization" not in art_entries:
        legacy_press = LEGACY_VIZ_DIR / "09_阿根廷卡牌3_财政赤字印钞.jpg"
        if legacy_press.exists():
            im = Image.open(legacy_press).convert("RGB")
            # Crop strictly interior printing press oil painting avoiding top-left circular badge & title ribbon
            w, h = im.size
            # On 832x1248 card 09: press art interior is right/center below circular badge
            crop_box = (int(w * 0.25), int(h * 0.22), int(w * 0.80), int(h * 0.56))
            cropped = center_crop_aspect(im.crop(crop_box), 4.0 / 3.0)
            resized = cropped.resize((512, 384), Image.Resampling.LANCZOS)
            out_path = ART_OUT_DIR / "art_fiscal_monetization.webp"
            resized.save(out_path, format="WEBP", quality=84, method=6)
            art_entries["art_fiscal_monetization"] = {
                "file": "./assets/art/art_fiscal_monetization.webp",
                "width": 512,
                "height": 384,
                "bytes": out_path.stat().st_size,
                "kind": "card_art",
            }
            print(f"[art]  art_fiscal_monetization.webp (from approved 09 crop): {out_path.stat().st_size // 1024} KB")

    return art_entries


def main() -> None:
    parser = argparse.ArgumentParser(description="Build 2D card frames and WebP artworks.")
    parser.add_argument("--frames-only", action="store_true")
    parser.add_argument("--art-only", action="store_true")
    parser.add_argument("--allow-pending-out", action="store_true", help="Warn instead of fail on legacy non-4:3 files in ART_OUT_DIR")
    args = parser.parse_args()

    manifest: dict[str, Any] = {}
    manifest_path = ART_OUT_DIR / "manifest.json"
    if manifest_path.exists():
        try:
            manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        except Exception:
            manifest = {}

    if not args.art_only:
        manifest["frames"] = build_frames()
    if not args.frames_only:
        manifest["art"] = build_art_webps()
        audit_output_card_webps(allow_pending=args.allow_pending_out)

    ART_OUT_DIR.mkdir(parents=True, exist_ok=True)
    manifest_path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"[done] Wrote manifest -> {manifest_path}")


if __name__ == "__main__":
    main()
