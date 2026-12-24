#!/usr/bin/env python3
"""
EKON Real-World CC0 / Public Domain Audio Asset Pipeline (Round 2 Hi-Fi 44.1 kHz Master)
========================================================================================
Downloads (or uses cached) genuine CC0 / Public Domain / CC-BY real-world recordings
from Internet Archive (USC Red Library CC0), Kenney.nl CC0 packs, and Wikimedia Commons,
verifies audio integrity, and masters 19 studio-grade 16-bit PCM WAV files into:

  game/public/assets/audio/

Hi-Fi Mastering Principles (#51):
  - ALL 10 Tabletop Foley SFX (`sfx_*.wav`) and ALL 7 non-speech Policy/Enemy Themes
    (`theme_policy_decree`, `theme_printing_press`, `theme_vault_lock`, `theme_atm_freeze`,
    `theme_bell_default`, `theme_crowd_protest`, `theme_mist_whisper`) are mastered at
    full CD-quality **44100 Hz** 16-bit PCM with ZERO blanket low-pass muffling:
    clean sub-mud HP (50-65 Hz), tight dry-first studio punch, full natural 3-14 kHz
    transient clarity (`hi3k` healthy 12-45%), and smooth raised-cosine fade-out tails to digital zero.
  - Vintage radio band-limiting (240-3400 Hz) is applied ONLY to `theme_radio_speech.wav`
    (strictly reserved for the 3 iconic historical Argentine broadcast cards).
  - `ambient_warroom.wav` remains whisper-quiet 680 Hz LP dark oak room tone (22050 Hz stereo
    seamless loop, `hi1k = 0.0%`, `loop_seam = 0.000000`).

Full provenance and licenses are documented in game/public/assets/audio/ATTRIBUTION.md.
"""

from __future__ import annotations

import argparse
import io
import math
import os
import struct
import tempfile
import time
import urllib.parse
import wave
from pathlib import Path
from typing import Dict, Tuple

import numpy as np
import requests
import soundfile as sf
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

HIFI_SR = 44100
AMBIENT_SR = 22050
GAME_ROOT = Path(__file__).resolve().parents[1]
AUDIO_OUT_DIR = GAME_ROOT / "public" / "assets" / "audio"
DEFAULT_CACHE_DIR = Path(
    os.environ.get("EKON_RAW_AUDIO_DIR", str(Path(tempfile.gettempdir()) / "ekon_raw_audio"))
)


def ia_url(pack: str, filename: str) -> str:
    return f"https://archive.org/download/{pack}/{urllib.parse.quote(filename)}"


def gh_url(repo: str, branch: str, path: str) -> str:
    parts = "/".join(urllib.parse.quote(p) for p in path.split("/"))
    return f"https://raw.githubusercontent.com/{repo}/{branch}/{parts}"


SOURCE_CATALOG: Dict[str, str] = {
    # Ultra-soft dark room tone ambient (Internet Archive USC Red Library - CC0 1.0)
    "room_tone_r10.mp3": ia_url("Red_Library_Ambience_2", "R10-03-Noisy Room Tone.mp3"),
    "rain_inside.mp3": ia_url("Red_Library_Nature_Rain", "R23-33-Raining from Inside.mp3"),
    # Kenney CC0 Casino / RPG / Impact / Interface packs
    "card_slide_3.ogg": gh_url("latent-spaces/brag", "main", "skills/brag/assets/sfx/casino/card-slide-3.ogg"),
    "card_place_2.ogg": gh_url("latent-spaces/brag", "main", "skills/brag/assets/sfx/casino/card-place-2.ogg"),
    "card_shove_1.ogg": gh_url("latent-spaces/brag", "main", "skills/brag/assets/sfx/casino/card-shove-1.ogg"),
    "book_place_1.ogg": gh_url("Boyquotes/kenney-rpg-audio-for-godot", "main", "addons/kenney rpg audio/book_place_1.ogg"),
    "book_close.ogg": gh_url("Boyquotes/kenney-rpg-audio-for-godot", "main", "addons/kenney rpg audio/book_close.ogg"),
    "book_flip_1.ogg": gh_url("Boyquotes/kenney-rpg-audio-for-godot", "main", "addons/kenney rpg audio/book_flip_1.ogg"),
    "handle_coins.ogg": gh_url("Boyquotes/kenney-rpg-audio-for-godot", "main", "addons/kenney rpg audio/handle_coins.ogg"),
    "metal_latch.ogg": gh_url("Boyquotes/kenney-rpg-audio-for-godot", "main", "addons/kenney rpg audio/metal_latch.ogg"),
    "metal_click.ogg": gh_url("Boyquotes/kenney-rpg-audio-for-godot", "main", "addons/kenney rpg audio/metal_click.ogg"),
    "impact_wood_heavy_1.ogg": gh_url("Boyquotes/kenney-impact-sounds-for-godot", "main", "addons/kenney impact sounds/impact_wood_heavy_001.ogg"),
    "impact_soft_heavy_1.ogg": gh_url("Boyquotes/kenney-impact-sounds-for-godot", "main", "addons/kenney impact sounds/impact_soft_heavy_001.ogg"),
    "impact_metal_heavy_1.ogg": gh_url("Boyquotes/kenney-impact-sounds-for-godot", "main", "addons/kenney impact sounds/impact_metal_heavy_001.ogg"),
    "impact_bell_0.ogg": gh_url("Boyquotes/kenney-impact-sounds-for-godot", "main", "addons/kenney impact sounds/impact_bell_heavy_000.ogg"),
    "door_close_1.ogg": gh_url("Boyquotes/kenney-rpg-audio-for-godot", "main", "addons/kenney rpg audio/door_close_1.ogg"),
    "door_close_3.ogg": gh_url("Boyquotes/kenney-rpg-audio-for-godot", "main", "addons/kenney rpg audio/door_close_3.ogg"),
    "draw_knife_1.ogg": gh_url("Boyquotes/kenney-rpg-audio-for-godot", "main", "addons/kenney rpg audio/draw_knife_1.ogg"),
    "switch_002.wav": gh_url("Calinou/kenney-interface-sounds", "master", "addons/kenney_interface_sounds/switch_002.wav"),
    "confirm_002.wav": gh_url("Calinou/kenney-interface-sounds", "master", "addons/kenney_interface_sounds/confirmation_002.wav"),
    "keypress_001.wav": gh_url("latent-spaces/brag", "main", "skills/brag/assets/sfx/keyboard/keypress-001.wav"),
    "keypress_003.wav": gh_url("latent-spaces/brag", "main", "skills/brag/assets/sfx/keyboard/keypress-003.wav"),
    "keypress_005.wav": gh_url("latent-spaces/brag", "main", "skills/brag/assets/sfx/keyboard/keypress-005.wav"),
    # Red Library CC0 Foley, Vaults, Bells, Crowds, Communications, Wind
    "wood_thump.mp3": ia_url("Red_Library_Impacts", "R28-55-Thumps on Large Hollow Wooden Surface.mp3"),
    "wood_table_put.mp3": ia_url("Red_Library_Foley_Props_2", "R19-09-Putting Objects onto Wooden Table.mp3"),
    "wood_drawer_slide.mp3": ia_url("Red_Library_Foley_Props_3", "R22-37-Wooden Drawer Slide and Close.mp3"),
    "plucked_bow_wood.mp3": ia_url("Red_Library_Foley_Props_3", "R25-12-Large Plucked Bow on Wood.mp3"),
    "wooden_case_latch.mp3": ia_url("Red_Library_Machines_2", "R18-26-Open and Close Latches on Wooden Case.mp3"),
    "sticks_break.mp3": ia_url("Red_Library_Foley_Props_4", "R04-32-Wood Sticks Break.mp3"),
    "paper_rips.mp3": ia_url("Red_Library_Foley_Props_4", "R20-12-Paper Rips.mp3"),
    "paper_rattle.mp3": ia_url("Red_Library_Foley_Props_2", "R17-42-Paper Rattling.mp3"),
    "paper_open.mp3": ia_url("Red_Library_Foley_Props_1", "R15-04-Newspaper Being Opened.mp3"),
    "paper_wrap_red.mp3": ia_url("Red_Library_Foley_Props_1", "R04-33-Wrapping Paper.mp3"),
    "brush_scrub_red.mp3": ia_url("Red_Library_Foley_Props_2", "R18-36-Scrub with Stiff Brush.mp3"),
    "pen_scratches_red.mp3": ia_url("Red_Library_Foley_Props_1", "R09-64-Pen or Tape Scratches.mp3"),
    "coins_red.mp3": ia_url("Red_Library_Foley_Props_1", "R15-81-Metal Clanking Coins.mp3"),
    "gong_hit.mp3": ia_url("Red_Library_Music", "R05-02-Gong Hit.mp3"),
    "brass_bell.mp3": ia_url("Red_Library_Bells_Horns_Whistles", "R04-35-Brass Bell.mp3"),
    "clock_tower_bells.mp3": ia_url("Red_Library_Bells_Horns_Whistles", "R04-41-Clock Tower Bells.mp3"),
    "deep_bell.mp3": ia_url("Red_Library_Bells_Horns_Whistles", "R04-42-Deep Bell.mp3"),
    "chimes_bell.mp3": ia_url("Red_Library_Bells_Horns_Whistles", "R04-40-Department Store Chimes.mp3"),
    "typewriter_office.mp3": ia_url("Red_Library_Communications", "R20-01-Manual Typewriter in Office.mp3"),
    "typewriter_paper.mp3": ia_url("Red_Library_Communications", "R17-47-Typewriter and Paper.mp3"),
    "typewriter_pull.mp3": ia_url("Red_Library_Communications", "R20-03-Pull Paper Out of Typewriter.mp3"),
    "teletype_print.mp3": ia_url("Red_Library_Communications", "R19-50-Teletype Machine Printing.mp3"),
    "metal_door_slam.mp3": ia_url("Red_Library_Doors", "R09-01-Metal Door Slam.mp3"),
    "sliding_metal_door.mp3": ia_url("Red_Library_Doors", "R18-37-Sliding Metal Door Closes.mp3"),
    "lock_door.mp3": ia_url("Red_Library_Doors", "R09-41-Opening Shutting and Locking Door.mp3"),
    "metal_clank_ring.mp3": ia_url("Red_Library_Metal", "R16-31-Metal Clank and Ring.mp3"),
    "crowd_low_murmurs.mp3": ia_url("Red_Library_Crowds_Indoor_2", "R07-45-Low Murmurs.mp3"),
    "crowd_rumble.mp3": ia_url("Red_Library_Crowds_Indoor_1", "R05-16-Large Crowd Rumble.mp3"),
    "wind_burst.mp3": ia_url("Red_Library_Nature_Wind", "R22-19-Burst of Whistling Wind.mp3"),
    # Wikimedia Commons (CC0 / Public Domain / CC BY 4.0)
    "bell_ring_wm.flac": "https://upload.wikimedia.org/wikipedia/commons/b/b2/Bell-ring.flac",
    "gong_wm.ogg": "https://upload.wikimedia.org/wikipedia/commons/4/42/Gong_or_bell_vibrant_%28short%29.ogg",
    "horn_D.wav": "https://upload.wikimedia.org/wikipedia/commons/c/c7/Pararira_v1_-_Horn_1_No_Mute_%28D%29.wav",
    "horn_G.wav": "https://upload.wikimedia.org/wikipedia/commons/2/2c/Pararira_v1_-_Horn_2_No_Mute_%28G%29.wav",
    "horn_F.wav": "https://upload.wikimedia.org/wikipedia/commons/e/ef/Pararira_v1_-_Horn_3_No_Mute_%28F-%29.wav",
    "heidelberg_press.ogg": "https://upload.wikimedia.org/wikipedia/commons/5/55/WWS_Heidelbergplatenpress.ogg",
    "fdr_radio_pd.ogg": "https://upload.wikimedia.org/wikipedia/commons/4/46/1941_Roosevelt_speech_pearlharbor_p1.ogg",
    "feltpen_wm.ogg": "https://upload.wikimedia.org/wikipedia/commons/a/a4/Writing_with_feltpen.ogg",
}


# ---------------------------------------------------------------------------
# Download & Cache Loader
# ---------------------------------------------------------------------------


def make_session() -> requests.Session:
    s = requests.Session()
    retry = Retry(total=5, backoff_factor=0.6, status_forcelist=[429, 500, 502, 503, 504])
    s.mount("https://", HTTPAdapter(max_retries=retry))
    s.headers["User-Agent"] = "EKONAudioCurator/1.0 (educational AP Macro project)"
    return s


def ensure_raw_file(cache_dir: Path, fname: str, session: requests.Session) -> Path:
    cache_dir.mkdir(parents=True, exist_ok=True)
    path = cache_dir / fname
    if path.exists() and path.stat().st_size > 1000:
        return path
    url = SOURCE_CATALOG[fname]
    for attempt in range(4):
        try:
            r = session.get(url, timeout=30)
            if r.status_code != 200:
                raise RuntimeError(f"HTTP {r.status_code} for {url}")
            ctype = r.headers.get("Content-Type", "").lower()
            if "text/html" in ctype:
                raise RuntimeError(f"Unexpected HTML page returned for {url}")
            path.write_bytes(r.content)
            return path
        except Exception:
            if attempt == 3:
                raise
            time.sleep(0.8 * (attempt + 1))
    return path


# ---------------------------------------------------------------------------
# Hi-Fi Studio NumPy Audio DSP Primitives (44100 Hz Native)
# ---------------------------------------------------------------------------


def resample_1d(x: np.ndarray, src_sr: int, dst_sr: int) -> np.ndarray:
    if src_sr == dst_sr or len(x) == 0:
        return x.astype(np.float64, copy=False)
    n_in = len(x)
    n_out = max(1, int(round(n_in * dst_sr / src_sr)))
    spec = np.fft.rfft(x.astype(np.float64))
    n_keep = min(len(spec), n_out // 2 + 1)
    out_spec = np.zeros(n_out // 2 + 1, dtype=np.complex128)
    out_spec[:n_keep] = spec[:n_keep]
    if dst_sr < src_sr and n_keep > 32:
        taper = max(8, int(n_keep * 0.03))
        w = 0.5 * (1.0 + np.cos(np.linspace(0.0, math.pi, taper)))
        out_spec[n_keep - taper : n_keep] *= w
    return np.fft.irfft(out_spec, n=n_out) * (n_out / n_in)


def pitch_shift_resample(x: np.ndarray, semitones: float) -> np.ndarray:
    ratio = 2.0 ** (semitones / 12.0)
    n_out = max(1, int(round(len(x) / ratio)))
    idx = np.linspace(0.0, len(x) - 1, n_out)
    return np.interp(idx, np.arange(len(x)), x).astype(np.float64)


def strip_ogg_skeleton(ogg_bytes: bytes) -> bytes:
    """Extract pure Ogg Vorbis logical stream when an Ogg file carries an Ogg Skeleton (fishead) stream."""
    pos = 0
    n = len(ogg_bytes)
    vorbis_serial = None
    out = bytearray()
    while pos + 27 <= n and ogg_bytes[pos : pos + 4] == b"OggS":
        serial = struct.unpack_from("<I", ogg_bytes, pos + 14)[0]
        nseg = ogg_bytes[pos + 26]
        body_len = sum(ogg_bytes[pos + 27 : pos + 27 + nseg])
        page_end = pos + 27 + nseg + body_len
        body = ogg_bytes[pos + 27 + nseg : page_end]
        if vorbis_serial is None and body.startswith(b"\x01vorbis"):
            vorbis_serial = serial
        if serial == vorbis_serial:
            out.extend(ogg_bytes[pos:page_end])
        pos = page_end
    return bytes(out)


def load_excerpt(
    cache_dir: Path,
    fname: str,
    session: requests.Session,
    start_s: float = 0.0,
    dur_s: float | None = None,
    mono: bool = True,
    norm_peak: float | None = 0.92,
    target_sr: int = HIFI_SR,
) -> np.ndarray:
    path = ensure_raw_file(cache_dir, fname, session)
    try:
        data, sr = sf.read(str(path), dtype="float64", always_2d=True)
    except Exception:
        pure_ogg = strip_ogg_skeleton(path.read_bytes())
        if len(pure_ogg) > 100:
            data, sr = sf.read(io.BytesIO(pure_ogg), dtype="float64", always_2d=True)
        else:
            raise
    i0 = max(0, int(round(start_s * sr)))
    seg = data[i0:] if dur_s is None else data[i0 : min(len(data), i0 + int(round(dur_s * sr)))]
    if len(seg) == 0:
        raise ValueError(f"Empty excerpt from {fname} at {start_s}s")

    if mono:
        out = resample_1d(seg.mean(axis=1), sr, target_sr)
        out = out - np.mean(out)
    else:
        if seg.shape[1] == 1:
            ch = resample_1d(seg[:, 0], sr, target_sr)
            ch = ch - np.mean(ch)
            out = np.stack([ch, ch], axis=1)
        else:
            l = resample_1d(seg[:, 0], sr, target_sr)
            r = resample_1d(seg[:, 1], sr, target_sr)
            l = l - np.mean(l)
            r = r - np.mean(r)
            out = np.stack([l, r], axis=1)

    if norm_peak is not None:
        pk = float(np.max(np.abs(out)))
        if pk > 1e-6:
            out = out * (norm_peak / pk)
    return out


def spectral_eq(
    x: np.ndarray,
    sr: int = HIFI_SR,
    hp_hz: float | None = None,
    lp_hz: float | None = None,
    lp_order: int = 6,
    low_shelf_db: float = 0.0,
    low_shelf_hz: float = 200.0,
    high_shelf_db: float = 0.0,
    high_shelf_hz: float = 4200.0,
    peak_hz: float | None = None,
    peak_db: float = 0.0,
    peak_q: float = 1.2,
) -> np.ndarray:
    if x.ndim == 2:
        return np.stack(
            [
                spectral_eq(
                    x[:, c],
                    sr,
                    hp_hz,
                    lp_hz,
                    lp_order,
                    low_shelf_db,
                    low_shelf_hz,
                    high_shelf_db,
                    high_shelf_hz,
                    peak_hz,
                    peak_db,
                    peak_q,
                )
                for c in range(x.shape[1])
            ],
            axis=1,
        )
    n = len(x)
    pad = min(n, 2048)
    xp = np.pad(x, (0, pad), mode="constant")
    n_fft = 1 << int(math.ceil(math.log2(max(64, len(xp)))))
    spec = np.fft.rfft(xp, n=n_fft)
    freqs = np.fft.rfftfreq(n_fft, d=1.0 / sr)
    H = np.ones_like(freqs)

    if hp_hz is not None and hp_hz > 0:
        f_safe = np.maximum(freqs, 1e-3)
        H *= 1.0 / np.sqrt(1.0 + (hp_hz / f_safe) ** 6)
        H[0] = 0.0
    if lp_hz is not None and lp_hz > 0:
        H *= 1.0 / np.sqrt(1.0 + (freqs / lp_hz) ** lp_order)
    if abs(low_shelf_db) > 1e-3:
        g = 10.0 ** (low_shelf_db / 20.0)
        w = 1.0 / (1.0 + (freqs / low_shelf_hz) ** 2)
        H *= 1.0 + (g - 1.0) * w
    if abs(high_shelf_db) > 1e-3:
        g = 10.0 ** (high_shelf_db / 20.0)
        w = 1.0 / (1.0 + (high_shelf_hz / np.maximum(freqs, 1.0)) ** 2)
        H *= 1.0 + (g - 1.0) * w
    if peak_hz is not None and abs(peak_db) > 1e-3:
        g = 10.0 ** (peak_db / 20.0)
        bw = peak_hz / max(0.3, peak_q)
        w = np.exp(-0.5 * ((freqs - peak_hz) / max(10.0, bw)) ** 2)
        H *= 1.0 + (g - 1.0) * w

    return np.fft.irfft(spec * H, n=n_fft)[:n]


def room_reverb(
    x: np.ndarray,
    sr: int = HIFI_SR,
    wet: float = 0.16,
    rt60: float = 0.85,
    damping_hz: float = 9000.0,
    seed: int = 42,
) -> np.ndarray:
    """Clean, transparent dry-first acoustic room convolution reverb (no muddy soup)."""
    rng = np.random.default_rng(seed)
    ir_len = int(sr * min(2.8, max(0.25, rt60 * 1.4)))
    t = np.arange(ir_len, dtype=np.float64) / sr
    ir = rng.standard_normal(ir_len) * np.exp(-6.9078 * t / max(0.12, rt60))
    predelay = int(sr * 0.016)
    ir[:predelay] *= np.linspace(0.0, 0.25, predelay)
    for tap_s, tap_g in ((0.020, 0.36), (0.036, 0.26), (0.054, 0.18)):
        idx = int(sr * tap_s)
        if idx < ir_len:
            ir[idx] += tap_g
    ir = spectral_eq(ir, sr, hp_hz=120.0, lp_hz=damping_hz)
    ir /= math.sqrt(float(np.sum(ir ** 2)) + 1e-12)

    def conv1d(sig: np.ndarray) -> np.ndarray:
        n_out = len(sig)
        n_fft = 1 << int(math.ceil(math.log2(len(sig) + len(ir))))
        return np.fft.irfft(np.fft.rfft(sig, n_fft) * np.fft.rfft(ir, n_fft), n_fft)[:n_out]

    if x.ndim == 1:
        return (1.0 - wet) * x + wet * conv1d(x)
    out = np.empty_like(x)
    for c in range(x.shape[1]):
        out[:, c] = (1.0 - wet) * x[:, c] + wet * conv1d(x[:, c])
    return out


def fade_edges(
    x: np.ndarray,
    sr: int = HIFI_SR,
    fi_s: float = 0.004,
    fo_s: float = 0.08,
    fo_power: float = 1.0,
) -> np.ndarray:
    y = x.copy()
    n = len(y)
    fi = min(int(sr * fi_s), n // 3)
    fo = min(int(sr * fo_s), int(n * 0.72))
    if fi > 1:
        w = 0.5 * (1.0 - np.cos(np.linspace(0.0, math.pi, fi)))
        if y.ndim == 2:
            y[:fi] *= w[:, None]
        else:
            y[:fi] *= w
    if fo > 1:
        w = (0.5 * (1.0 + np.cos(np.linspace(0.0, math.pi, fo)))) ** fo_power
        w[-1] = 0.0
        if y.ndim == 2:
            y[n - fo :] *= w[:, None]
        else:
            y[n - fo :] *= w
    return y


def mix_layer(canvas: np.ndarray, layer: np.ndarray, start_s: float, gain: float = 1.0, sr: int = HIFI_SR) -> None:
    i0 = int(round(start_s * sr))
    if i0 >= len(canvas):
        return
    if i0 < 0:
        layer = layer[-i0:]
        i0 = 0
    n_copy = min(len(layer), len(canvas) - i0)
    if n_copy <= 0:
        return
    canvas[i0 : i0 + n_copy] += layer[:n_copy] * gain


def make_seamless_loop(stereo: np.ndarray, loop_s: float, xfade_s: float = 3.2, sr: int = AMBIENT_SR) -> np.ndarray:
    n_loop = int(round(loop_s * sr))
    n_xf = int(round(xfade_s * sr))
    need = n_loop + n_xf
    if len(stereo) < need:
        reps = int(math.ceil(need / len(stereo))) + 1
        stereo = np.tile(stereo, (reps, 1))
    body = stereo[:n_loop].copy()
    tail = stereo[n_loop : n_loop + n_xf].copy()
    theta = np.linspace(0.0, 0.5 * math.pi, n_xf)[:, None]
    body[:n_xf] = body[:n_xf] * np.sin(theta) + tail * np.cos(theta)
    tie = 16
    w_tie = np.linspace(0.0, 1.0, tie)[:, None]
    mid = 0.5 * (body[0] + body[-1])
    body[:tie] = mid * (1.0 - w_tie) + body[:tie] * w_tie
    body[-tie:] = body[-tie:] * (1.0 - w_tie) + mid * w_tie
    return body


def master_and_save_wav(
    path: Path,
    samples: np.ndarray,
    sr: int = HIFI_SR,
    peak_db: float = -2.2,
    soft_drive: float = 1.04,
    fi_s: float = 0.004,
    fo_s: float = 0.08,
    fo_power: float = 1.0,
    is_loop: bool = False,
) -> Tuple[int, float, float, float, float]:
    """Master to clean 16-bit PCM WAV; return (bytes, dur_s, peak_db, rms_db, tail_rms_db)."""
    x = np.asarray(samples, dtype=np.float64)
    if not np.all(np.isfinite(x)):
        raise ValueError(f"Non-finite samples in {path.name}")

    if x.ndim == 2:
        x = x - np.mean(x, axis=0, keepdims=True)
    else:
        x = x - np.mean(x)

    pre_pk = float(np.max(np.abs(x)))
    if pre_pk > 1e-7 and soft_drive > 1.0:
        x = np.tanh((x / pre_pk) * soft_drive) / math.tanh(soft_drive)

    if not is_loop:
        x = fade_edges(x, sr, fi_s=fi_s, fo_s=fo_s, fo_power=fo_power)

    pk = float(np.max(np.abs(x)))
    target_lin = 10.0 ** (peak_db / 20.0)
    if pk > 1e-7:
        x = x * (target_lin / pk)

    if not is_loop:
        z = min(24, len(x))
        x[-z:] *= np.linspace(1.0, 0.0, z)[:, None] if x.ndim == 2 else np.linspace(1.0, 0.0, z)

    x = np.clip(x, -0.9999, 0.9999)
    pcm16 = np.round(x * 32767.0).astype("<i2")
    n_ch = 2 if x.ndim == 2 else 1

    path.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(n_ch)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        wf.writeframes(pcm16.tobytes())

    final_pk = float(np.max(np.abs(x)))
    final_rms = float(np.sqrt(np.mean(x ** 2)))
    tail_n = min(len(x), int(sr * 0.10))
    tail_rms = float(np.sqrt(np.mean(x[-tail_n:] ** 2)))
    return (
        path.stat().st_size,
        len(x) / sr,
        20.0 * math.log10(max(final_pk, 1e-9)),
        20.0 * math.log10(max(final_rms, 1e-9)),
        20.0 * math.log10(max(tail_rms, 1e-9)),
    )


# ---------------------------------------------------------------------------
# 1. Whisper-Quiet Dark Study Room Tone Ambient (22050 Hz Stereo Seamless)
# ---------------------------------------------------------------------------


def build_ambient_warroom(cache: Path, s: requests.Session) -> np.ndarray:
    """24.0s seamless stereo ultra-soft 680 Hz LP dark oak room warmth (zero hiss/ticks)."""
    dur_raw = 27.6
    n_raw = int(round(dur_raw * AMBIENT_SR))
    stereo = np.zeros((n_raw, 2), dtype=np.float64)

    room_raw = load_excerpt(cache, "room_tone_r10.mp3", s, start_s=0.4, dur_s=15.0, mono=False, norm_peak=0.8, target_sr=AMBIENT_SR)
    room_raw = spectral_eq(room_raw, sr=AMBIENT_SR, hp_hz=55.0, lp_hz=680.0, lp_order=8, low_shelf_db=2.0, low_shelf_hz=180.0)
    room_bed = make_seamless_loop(room_raw, loop_s=12.0, xfade_s=2.6, sr=AMBIENT_SR)
    tiled_room = np.tile(room_bed, (3, 1))[:n_raw]
    tiled_room[:, 1] = np.roll(tiled_room[:, 1], int(AMBIENT_SR * 0.023))
    stereo += tiled_room * 0.65

    rain_in = load_excerpt(cache, "rain_inside.mp3", s, start_s=0.3, dur_s=11.6, mono=False, norm_peak=0.8, target_sr=AMBIENT_SR)
    rain_in = spectral_eq(rain_in, sr=AMBIENT_SR, hp_hz=65.0, lp_hz=520.0, lp_order=8)
    rain_bed = make_seamless_loop(rain_in, loop_s=9.2, xfade_s=2.2, sr=AMBIENT_SR)
    tiled_rain = np.tile(rain_bed, (4, 1))[:n_raw]
    tiled_rain[:, 0] = np.roll(tiled_rain[:, 0], int(AMBIENT_SR * 0.017))
    stereo += tiled_rain * 0.45

    stereo = spectral_eq(stereo, sr=AMBIENT_SR, hp_hz=55.0, lp_hz=680.0, lp_order=8)
    return make_seamless_loop(stereo, loop_s=24.0, xfade_s=3.2, sr=AMBIENT_SR)


# ---------------------------------------------------------------------------
# 2. Hi-Fi 44.1 kHz Crisp, Clean, Punchy Tabletop Foley SFX (10 WAVs)
# ---------------------------------------------------------------------------


def build_sfx_hover(cache: Path, s: requests.Session) -> np.ndarray:
    """Crisp, clean cardstock brush/slide (full 44.1 kHz papery air, zero muffling)."""
    x = load_excerpt(cache, "card_slide_3.ogg", s, start_s=0.055, dur_s=0.18, mono=True, norm_peak=0.90)
    return spectral_eq(x, hp_hz=180.0, lp_hz=14500.0, high_shelf_db=1.5, high_shelf_hz=3800.0)


def build_sfx_card_deploy(cache: Path, s: requests.Session) -> np.ndarray:
    """Crisp, snappy cardstock placement onto solid walnut tabletop."""
    canvas = np.zeros(int(HIFI_SR * 0.34), dtype=np.float64)
    card = load_excerpt(cache, "card_place_2.ogg", s, start_s=0.02, dur_s=0.26, mono=True, norm_peak=0.95)
    card = spectral_eq(card, hp_hz=110.0, lp_hz=15000.0, peak_hz=3600.0, peak_db=3.0, peak_q=1.0)
    shove = load_excerpt(cache, "card_shove_1.ogg", s, start_s=0.11, dur_s=0.22, mono=True, norm_peak=0.88)
    shove = spectral_eq(shove, hp_hz=500.0, lp_hz=14000.0)
    body = load_excerpt(cache, "book_place_1.ogg", s, start_s=0.01, dur_s=0.22, mono=True, norm_peak=0.88)
    body = spectral_eq(body, hp_hz=70.0, lp_hz=5500.0)

    mix_layer(canvas, card, 0.000, 0.88)
    mix_layer(canvas, shove, 0.004, 0.30)
    mix_layer(canvas, body, 0.006, 0.32)
    canvas = spectral_eq(canvas, hp_hz=65.0, lp_hz=15000.0)
    return room_reverb(canvas, wet=0.08, rt60=0.28, damping_hz=9500.0, seed=11)


def build_sfx_stamp_slam(cache: Path, s: requests.Session) -> np.ndarray:
    """
    Crisp, authoritative, high-impact official walnut/rubber stamp slapping crisp paper:
    Full 44.1 kHz transient snap + tight solid hardwood desk knock (ZERO pillowy muffling!).
    """
    canvas = np.zeros(int(HIFI_SR * 0.72), dtype=np.float64)

    wood_hit = load_excerpt(cache, "impact_wood_heavy_1.ogg", s, start_s=0.0, dur_s=0.28, mono=True, norm_peak=0.96)
    wood_hit = spectral_eq(wood_hit, hp_hz=95.0, lp_hz=15500.0, peak_hz=3500.0, peak_db=4.5, peak_q=0.9, high_shelf_db=3.0, high_shelf_hz=3200.0)

    slap = load_excerpt(cache, "book_close.ogg", s, start_s=0.062, dur_s=0.16, mono=True, norm_peak=0.96)
    slap = spectral_eq(slap, hp_hz=240.0, lp_hz=15500.0, peak_hz=4200.0, peak_db=4.5, peak_q=1.0)

    parchment = load_excerpt(cache, "paper_open.mp3", s, start_s=0.96, dur_s=0.20, mono=True, norm_peak=0.92)
    parchment = spectral_eq(parchment, hp_hz=750.0, lp_hz=14500.0, peak_hz=4500.0, peak_db=3.5, peak_q=1.0)

    ferrule = load_excerpt(cache, "metal_click.ogg", s, start_s=0.085, dur_s=0.16, mono=True, norm_peak=0.92)
    ferrule = spectral_eq(ferrule, hp_hz=1200.0, lp_hz=15000.0)

    thump = load_excerpt(cache, "wood_thump.mp3", s, start_s=2.45, dur_s=0.30, mono=True, norm_peak=0.90)
    thump = spectral_eq(thump, hp_hz=65.0, lp_hz=6000.0, low_shelf_db=-2.0, low_shelf_hz=150.0)
    thump *= np.exp(-np.arange(len(thump)) / (HIFI_SR * 0.13))

    mix_layer(canvas, wood_hit, 0.000, 0.90)
    mix_layer(canvas, slap, 0.001, 0.80)
    mix_layer(canvas, parchment, 0.000, 0.55)
    mix_layer(canvas, thump, 0.003, 0.44)
    mix_layer(canvas, ferrule, 0.016, 0.30)

    canvas = spectral_eq(canvas, hp_hz=60.0, lp_hz=15500.0, peak_hz=3600.0, peak_db=2.5, peak_q=0.9)
    return room_reverb(canvas, wet=0.11, rt60=0.36, damping_hz=9500.0, seed=12)


def build_sfx_flip_click(cache: Path, s: requests.Session) -> np.ndarray:
    """Razor-clean brass latch & ledger click (full 44.1 kHz precision)."""
    canvas = np.zeros(int(HIFI_SR * 0.24), dtype=np.float64)
    latch = load_excerpt(cache, "metal_latch.ogg", s, start_s=0.02, dur_s=0.16, mono=True, norm_peak=0.92)
    sw = load_excerpt(cache, "switch_002.wav", s, start_s=0.0, dur_s=0.14, mono=True, norm_peak=0.92)
    flip = load_excerpt(cache, "book_flip_1.ogg", s, start_s=0.57, dur_s=0.16, mono=True, norm_peak=0.88)

    mix_layer(canvas, latch, 0.000, 0.52)
    mix_layer(canvas, sw, 0.004, 0.45)
    mix_layer(canvas, flip, 0.012, 0.36)
    canvas = spectral_eq(canvas, hp_hz=120.0, lp_hz=15500.0)
    return room_reverb(canvas, wet=0.08, rt60=0.22, damping_hz=10000.0, seed=13)


def build_sfx_wax_crack(cache: Path, s: requests.Session) -> np.ndarray:
    """Crisp dry wax-seal fracture snap & sharp parchment rip."""
    canvas = np.zeros(int(HIFI_SR * 0.50), dtype=np.float64)
    snap = load_excerpt(cache, "sticks_break.mp3", s, start_s=0.27, dur_s=0.35, mono=True, norm_peak=0.95)
    rip = load_excerpt(cache, "paper_rips.mp3", s, start_s=7.64, dur_s=0.36, mono=True, norm_peak=0.90)
    mix_layer(canvas, snap, 0.000, 0.85)
    mix_layer(canvas, rip, 0.020, 0.50)
    canvas = spectral_eq(canvas, hp_hz=120.0, lp_hz=15500.0)
    return room_reverb(canvas, wet=0.10, rt60=0.32, damping_hz=9500.0, seed=14)


def build_sfx_gold_clink(cache: Path, s: requests.Session) -> np.ndarray:
    """Bright, crystalline metallic sovereign gold/brass coin clink."""
    canvas = np.zeros(int(HIFI_SR * 0.72), dtype=np.float64)
    kenney_coins = load_excerpt(cache, "handle_coins.ogg", s, start_s=0.12, dur_s=0.48, mono=True, norm_peak=0.92)
    red_coins = load_excerpt(cache, "coins_red.mp3", s, start_s=1.35, dur_s=0.50, mono=True, norm_peak=0.92)
    mix_layer(canvas, kenney_coins, 0.000, 0.68)
    mix_layer(canvas, red_coins, 0.018, 0.56)
    canvas = spectral_eq(canvas, hp_hz=350.0, lp_hz=16000.0)
    return room_reverb(canvas, wet=0.14, rt60=0.45, damping_hz=10500.0, seed=15)


def build_sfx_pen_write(cache: Path, s: requests.Session) -> np.ndarray:
    """
    1.72s soft, silky, rhythmic cursive "shua-shua-shua-shua" pen/graphite brushing on
    heavy cotton ledger paper (#78 refinement):
    - 6 graceful flowing cursive strokes with natural pen-lift breathing valleys.
    - De-harshed completely: piercing scratch >4.5 kHz gently rolled off (hi3k ~20-23%),
      preserving cozy cotton-paper glide texture in 1.0-3.8 kHz.
    - Gentle 60ms fade-in + silky 380ms fade-out to silence, soft peak (~-5.3 dB) & RMS (~-23.5 dB).
    """
    dur = 1.72
    n = int(HIFI_SR * dur)
    t = np.arange(n, dtype=np.float64) / HIFI_SR

    def fit_len(arr: np.ndarray) -> np.ndarray:
        return arr[:n] if len(arr) >= n else np.pad(arr, (0, n - len(arr)))

    # 1. Real cursive felt/fountain-pen writing on paper (Wikimedia Commons — Public Domain)
    fp = load_excerpt(cache, "feltpen_wm.ogg", s, start_s=2.55, dur_s=dur, mono=True, norm_peak=None)
    fp = spectral_eq(fp, hp_hz=420.0, lp_hz=4600.0, lp_order=6)
    fp_rms = float(np.sqrt(np.mean(fp ** 2))) + 1e-12
    fp = np.tanh((fp / fp_rms) * 0.42)  # gently round isolated micro-clicks
    fp /= float(np.max(np.abs(fp))) + 1e-12

    # 2. Silky rhythmic back-and-forth brush glide (USC Red Library — CC0 1.0)
    br = load_excerpt(cache, "brush_scrub_red.mp3", s, start_s=25.45, dur_s=dur, mono=True, norm_peak=None)
    br = spectral_eq(br, hp_hz=500.0, lp_hz=4600.0, lp_order=6, peak_hz=2100.0, peak_db=2.0, peak_q=0.85)
    br /= float(np.max(np.abs(br))) + 1e-12

    # 3. Warm cotton-rag paper texture bed (USC Red Library — CC0 1.0)
    pw = load_excerpt(cache, "paper_wrap_red.mp3", s, start_s=3.65, dur_s=dur, mono=True, norm_peak=None)
    pw = spectral_eq(pw, hp_hz=440.0, lp_hz=4500.0, lp_order=6)
    pw /= float(np.max(np.abs(pw))) + 1e-12

    # 6 organic flowing cursive strokes ("shua-shua-shua ... shua-shua-shua")
    # with natural pen-lift breathing valleys and gentle dynamic phrasing (RMS ~-24 dB)
    strokes = [
        (0.14, 0.050, 0.68),
        (0.35, 0.054, 0.78),
        (0.57, 0.050, 0.64),
        (0.84, 0.058, 1.00),
        (1.09, 0.052, 0.74),
        (1.34, 0.062, 0.56),
    ]
    phrase = np.full(n, 0.015, dtype=np.float64)
    for center_s, width_s, amp in strokes:
        dt = t - center_s
        sigma = np.where(dt < 0.0, width_s * 0.80, width_s * 1.15)
        phrase += amp * np.exp(-0.5 * (dt / sigma) ** 2)
    phrase /= float(np.max(phrase))

    canvas = (
        fit_len(br) * 0.52 * phrase
        + fit_len(fp) * 0.36 * (0.12 + 0.88 * phrase)
        + fit_len(pw) * 0.24 * phrase
    )
    canvas = spectral_eq(canvas, hp_hz=420.0, lp_hz=4500.0, lp_order=6, peak_hz=2000.0, peak_db=1.8, peak_q=0.90)
    return room_reverb(canvas, wet=0.06, rt60=0.20, damping_hz=4600.0, seed=19)


def build_sfx_danger_pulse(cache: Path, s: requests.Session) -> np.ndarray:
    """Taut, powerful, crisp 44.1 kHz bronze gong + heavy studio metallic warning impact."""
    canvas = np.zeros(int(HIFI_SR * 2.15), dtype=np.float64)
    bell_impact = load_excerpt(cache, "impact_bell_0.ogg", s, start_s=0.0, dur_s=1.45, mono=True, norm_peak=0.95)
    door_punch = load_excerpt(cache, "door_close_3.ogg", s, start_s=0.02, dur_s=0.55, mono=True, norm_peak=0.96)
    shimmer = load_excerpt(cache, "bell_ring_wm.flac", s, start_s=0.01, dur_s=2.05, mono=True, norm_peak=0.94)
    shimmer = pitch_shift_resample(shimmer, -4.0)
    shimmer = spectral_eq(shimmer, hp_hz=450.0, lp_hz=13500.0, high_shelf_db=-1.5, high_shelf_hz=6500.0)
    gong_deep = load_excerpt(cache, "gong_hit.mp3", s, start_s=0.23, dur_s=2.05, mono=True, norm_peak=0.92)
    gong_deep = spectral_eq(gong_deep, hp_hz=55.0, lp_hz=10000.0)

    mix_layer(canvas, bell_impact, 0.000, 0.56)
    mix_layer(canvas, door_punch, 0.000, 0.58)
    mix_layer(canvas, shimmer, 0.002, 0.56)
    mix_layer(canvas, gong_deep, 0.005, 0.44)
    canvas *= np.exp(-np.arange(len(canvas)) / (HIFI_SR * 1.10))
    return room_reverb(canvas, wet=0.16, rt60=0.88, damping_hz=10500.0, seed=16)


def build_sfx_victory(cache: Path, s: requests.Session) -> np.ndarray:
    """Radiant, full-spectrum acoustic French-horn triad & crystalline 96kHz studio bronze chimes."""
    canvas = np.zeros(int(HIFI_SR * 3.75), dtype=np.float64)
    h_d = load_excerpt(cache, "horn_D.wav", s, start_s=0.22, dur_s=1.80, mono=True, norm_peak=0.90)
    h_g = load_excerpt(cache, "horn_G.wav", s, start_s=0.26, dur_s=2.00, mono=True, norm_peak=0.90)
    h_a = pitch_shift_resample(h_g, +2.0)
    h_d5 = pitch_shift_resample(h_g, +7.0)
    bell_hi = load_excerpt(cache, "bell_ring_wm.flac", s, start_s=0.01, dur_s=2.85, mono=True, norm_peak=0.95)
    bell_hi = spectral_eq(bell_hi, hp_hz=600.0, lp_hz=14500.0, high_shelf_db=-1.5, high_shelf_hz=7000.0)
    confirm = load_excerpt(cache, "confirm_002.wav", s, start_s=0.0, dur_s=0.56, mono=True, norm_peak=0.94)
    chimes = load_excerpt(cache, "chimes_bell.mp3", s, start_s=16.55, dur_s=2.60, mono=True, norm_peak=0.90)

    def shape_note(x: np.ndarray, dur_s: float) -> np.ndarray:
        n = min(len(x), int(HIFI_SR * dur_s))
        return fade_edges(x[:n], HIFI_SR, fi_s=0.04, fo_s=min(0.85, dur_s * 0.48))

    mix_layer(canvas, shape_note(h_d, 1.05), 0.00, 0.50)
    mix_layer(canvas, shape_note(h_g, 1.30), 0.30, 0.56)
    mix_layer(canvas, shape_note(h_a, 2.25), 0.62, 0.50)
    mix_layer(canvas, shape_note(h_d5, 2.40), 0.68, 0.42)
    mix_layer(canvas, confirm, 0.58, 0.42)
    mix_layer(canvas, fade_edges(chimes, HIFI_SR, fi_s=0.02, fo_s=1.10), 0.60, 0.36)
    mix_layer(canvas, fade_edges(bell_hi, HIFI_SR, fi_s=0.01, fo_s=1.65), 0.62, 0.68)

    canvas = spectral_eq(canvas, hp_hz=60.0, lp_hz=15500.0, high_shelf_db=2.0, high_shelf_hz=3200.0)
    return room_reverb(canvas, wet=0.20, rt60=1.20, damping_hz=10500.0, seed=17)


def build_sfx_defeat(cache: Path, s: requests.Session) -> np.ndarray:
    """Commanding, crystal-clear cathedral bell + solemn bronze shimmer + full acoustic minor horns."""
    canvas = np.zeros(int(HIFI_SR * 4.10), dtype=np.float64)
    bell = load_excerpt(cache, "clock_tower_bells.mp3", s, start_s=10.62, dur_s=3.50, mono=True, norm_peak=0.92)
    bell_shimmer = load_excerpt(cache, "bell_ring_wm.flac", s, start_s=0.01, dur_s=2.95, mono=True, norm_peak=0.95)
    bell_shimmer = pitch_shift_resample(bell_shimmer, -5.0)
    bell_shimmer = spectral_eq(bell_shimmer, hp_hz=420.0, lp_hz=13500.0, high_shelf_db=-1.5, high_shelf_hz=6500.0)
    seal = load_excerpt(cache, "door_close_3.ogg", s, start_s=0.01, dur_s=0.65, mono=True, norm_peak=0.96)
    h_f = load_excerpt(cache, "horn_F.wav", s, start_s=0.35, dur_s=1.45, mono=True, norm_peak=0.88)
    h_d = load_excerpt(cache, "horn_D.wav", s, start_s=0.25, dur_s=2.05, mono=True, norm_peak=0.88)
    h_a_low = pitch_shift_resample(h_d, -5.0)

    def shape_note(x: np.ndarray, dur_s: float) -> np.ndarray:
        n = min(len(x), int(HIFI_SR * dur_s))
        return fade_edges(x[:n], HIFI_SR, fi_s=0.05, fo_s=min(1.00, dur_s * 0.52))

    mix_layer(canvas, seal, 0.00, 0.58)
    mix_layer(canvas, fade_edges(bell, HIFI_SR, fi_s=0.015, fo_s=1.35), 0.00, 0.56)
    mix_layer(canvas, fade_edges(bell_shimmer, HIFI_SR, fi_s=0.01, fo_s=1.75), 0.015, 0.68)
    mix_layer(canvas, shape_note(h_f, 1.10), 0.14, 0.40)
    mix_layer(canvas, shape_note(h_d, 1.60), 0.65, 0.46)
    mix_layer(canvas, shape_note(h_a_low, 2.25), 1.18, 0.48)

    canvas = spectral_eq(canvas, hp_hz=55.0, lp_hz=15000.0, high_shelf_db=2.0, high_shelf_hz=3200.0)
    return room_reverb(canvas, wet=0.22, rt60=1.35, damping_hz=10000.0, seed=18)


# ---------------------------------------------------------------------------
# 3. Hi-Fi 44.1 kHz Clean, Powerful Non-Speech Themes (7 WAVs, 4.70s-5.10s)
#    + 1 Dedicated Vintage Archival Speech Theme (`theme_radio_speech.wav`)
# ---------------------------------------------------------------------------


def build_theme_policy_decree(cache: Path, s: requests.Session) -> np.ndarray:
    """
    4.85s Hi-Fi 44.1 kHz Ceremonial Policy Decree:
    Crisp 44.1 kHz mechanical keystrokes -> sharp parchment pull -> authoritative walnut stamp
    slap -> sparkling 96 kHz studio bronze chime decaying cleanly to digital zero.
    """
    dur = 4.85
    canvas = np.zeros(int(HIFI_SR * dur), dtype=np.float64)

    k1 = load_excerpt(cache, "keypress_001.wav", s, start_s=0.0, dur_s=0.22, mono=True, norm_peak=0.95)
    k3 = load_excerpt(cache, "keypress_003.wav", s, start_s=0.0, dur_s=0.22, mono=True, norm_peak=0.95)
    k5 = load_excerpt(cache, "keypress_005.wav", s, start_s=0.0, dur_s=0.22, mono=True, norm_peak=0.95)
    pull = load_excerpt(cache, "typewriter_pull.mp3", s, start_s=1.05, dur_s=0.68, mono=True, norm_peak=0.92)
    paper = load_excerpt(cache, "paper_open.mp3", s, start_s=0.95, dur_s=0.35, mono=True, norm_peak=0.95)
    wood_hit = load_excerpt(cache, "impact_wood_heavy_1.ogg", s, start_s=0.0, dur_s=0.28, mono=True, norm_peak=0.96)
    slap = load_excerpt(cache, "book_close.ogg", s, start_s=0.062, dur_s=0.16, mono=True, norm_peak=0.96)
    door_thud = load_excerpt(cache, "door_close_3.ogg", s, start_s=0.01, dur_s=0.60, mono=True, norm_peak=0.95)
    bell_hi = load_excerpt(cache, "bell_ring_wm.flac", s, start_s=0.01, dur_s=2.95, mono=True, norm_peak=0.95)
    bell_hi = spectral_eq(bell_hi, hp_hz=500.0, lp_hz=14000.0, high_shelf_db=-2.0, high_shelf_hz=6800.0)
    chime = load_excerpt(cache, "chimes_bell.mp3", s, start_s=16.62, dur_s=2.95, mono=True, norm_peak=0.90)

    # Crisp rhythmic decree typing cadence (0.00..0.85s)
    for t_k, ks, g in ((0.00, k1, 0.72), (0.14, k3, 0.66), (0.27, k5, 0.74), (0.42, k1, 0.70), (0.55, k3, 0.74), (0.70, k5, 0.72)):
        mix_layer(canvas, ks, t_k, g)
    mix_layer(canvas, fade_edges(pull, HIFI_SR, fi_s=0.02, fo_s=0.18), 0.88, 0.56)
    mix_layer(canvas, paper, 1.12, 0.58)
    # Authoritative wooden stamp seal at 1.38s
    mix_layer(canvas, wood_hit, 1.38, 0.84)
    mix_layer(canvas, slap, 1.382, 0.78)
    mix_layer(canvas, door_thud, 1.385, 0.56)
    # Sparkling bronze archival chime tail
    mix_layer(canvas, fade_edges(chime, HIFI_SR, fi_s=0.02, fo_s=1.90), 1.42, 0.44)
    mix_layer(canvas, fade_edges(bell_hi, HIFI_SR, fi_s=0.01, fo_s=1.85), 1.43, 0.66)

    canvas = spectral_eq(canvas, hp_hz=55.0, lp_hz=15500.0)
    return room_reverb(canvas, wet=0.16, rt60=1.20, damping_hz=10500.0, seed=28)


def build_theme_printing_press(cache: Path, s: requests.Session) -> np.ndarray:
    """
    4.80s Hi-Fi 44.1 kHz Heidelberg Mechanical Printing Press + Crisp Banknote Flutter:
    Preserves the authentic 96 kHz studio mechanical iron bite & crisp paper sheen!
    """
    dur = 4.80
    canvas = np.zeros(int(HIFI_SR * dur), dtype=np.float64)

    press = load_excerpt(cache, "heidelberg_press.ogg", s, start_s=11.6, dur_s=3.15, mono=True, norm_peak=0.94)
    press = spectral_eq(press, hp_hz=65.0, lp_hz=15000.0, peak_hz=3400.0, peak_db=2.0, peak_q=1.0)
    sheets = load_excerpt(cache, "paper_rattle.mp3", s, start_s=0.45, dur_s=2.65, mono=True, norm_peak=0.90)
    sheets = spectral_eq(sheets, hp_hz=450.0, lp_hz=14500.0)
    snap1 = load_excerpt(cache, "paper_open.mp3", s, start_s=0.94, dur_s=0.45, mono=True, norm_peak=0.92)
    snap2 = load_excerpt(cache, "typewriter_pull.mp3", s, start_s=1.10, dur_s=0.55, mono=True, norm_peak=0.90)

    mix_layer(canvas, fade_edges(press, HIFI_SR, fi_s=0.08, fo_s=1.40), 0.00, 0.82)
    mix_layer(canvas, fade_edges(sheets, HIFI_SR, fi_s=0.14, fo_s=1.15), 0.25, 0.36)
    mix_layer(canvas, snap1, 0.55, 0.42)
    mix_layer(canvas, snap2, 1.55, 0.36)

    canvas = spectral_eq(canvas, hp_hz=60.0, lp_hz=15500.0)
    return room_reverb(canvas, wet=0.16, rt60=1.15, damping_hz=9500.0, seed=21)


def build_theme_vault_lock(cache: Path, s: requests.Session) -> np.ndarray:
    """
    4.75s Hi-Fi 44.1 kHz Heavy Bank Vault Lock:
    Crisp 48 kHz steel/brass tumbler clicks -> crisp metallic slide ->
    POWERFUL, clean 48 kHz heavy vault door *CLUNK-SLAM* & bright steel resonance!
    """
    dur = 4.75
    canvas = np.zeros(int(HIFI_SR * dur), dtype=np.float64)

    latch1 = load_excerpt(cache, "metal_latch.ogg", s, start_s=0.02, dur_s=0.20, mono=True, norm_peak=0.95)
    click1 = load_excerpt(cache, "metal_click.ogg", s, start_s=0.08, dur_s=0.20, mono=True, norm_peak=0.94)
    k5 = load_excerpt(cache, "keypress_005.wav", s, start_s=0.0, dur_s=0.22, mono=True, norm_peak=0.92)
    steel_slide = load_excerpt(cache, "draw_knife_1.ogg", s, start_s=0.0, dur_s=0.38, mono=True, norm_peak=0.90)
    steel_slide = spectral_eq(steel_slide, hp_hz=600.0, lp_hz=12500.0, high_shelf_db=-3.0, high_shelf_hz=5500.0)
    slide = load_excerpt(cache, "sliding_metal_door.mp3", s, start_s=0.55, dur_s=1.20, mono=True, norm_peak=0.90)
    door_slam = load_excerpt(cache, "door_close_3.ogg", s, start_s=0.01, dur_s=0.68, mono=True, norm_peak=0.98)
    door_body = load_excerpt(cache, "door_close_1.ogg", s, start_s=0.02, dur_s=0.65, mono=True, norm_peak=0.95)
    metal_slam = load_excerpt(cache, "metal_door_slam.mp3", s, start_s=0.92, dur_s=1.60, mono=True, norm_peak=0.94)
    bolt = load_excerpt(cache, "impact_metal_heavy_1.ogg", s, start_s=0.0, dur_s=0.34, mono=True, norm_peak=0.95)
    ring = load_excerpt(cache, "bell_ring_wm.flac", s, start_s=0.02, dur_s=2.60, mono=True, norm_peak=0.90)
    ring = pitch_shift_resample(ring, -8.0)  # heavy steel vault reverberation ring
    ring = spectral_eq(ring, hp_hz=450.0, lp_hz=12500.0, high_shelf_db=-5.0, high_shelf_hz=5000.0)

    mix_layer(canvas, latch1, 0.00, 0.62)
    mix_layer(canvas, k5, 0.22, 0.56)
    mix_layer(canvas, click1, 0.42, 0.60)
    mix_layer(canvas, latch1, 0.62, 0.66)
    mix_layer(canvas, fade_edges(steel_slide, HIFI_SR, fi_s=0.02, fo_s=0.10), 0.78, 0.46)
    mix_layer(canvas, fade_edges(slide, HIFI_SR, fi_s=0.05, fo_s=0.22), 0.75, 0.40)
    # Powerful clean 48 kHz steel vault door slam at 1.38s
    mix_layer(canvas, door_slam, 1.38, 0.90)
    mix_layer(canvas, door_body, 1.385, 0.62)
    mix_layer(canvas, fade_edges(metal_slam, HIFI_SR, fi_s=0.006, fo_s=0.75), 1.39, 0.54)
    mix_layer(canvas, bolt, 1.382, 0.58)
    mix_layer(canvas, fade_edges(ring, HIFI_SR, fi_s=0.012, fo_s=1.65), 1.40, 0.30)

    canvas = spectral_eq(canvas, hp_hz=55.0, lp_hz=15500.0)
    return room_reverb(canvas, wet=0.18, rt60=1.35, damping_hz=9800.0, seed=23)


def build_theme_atm_freeze(cache: Path, s: requests.Session) -> np.ndarray:
    """
    4.70s Hi-Fi 44.1 kHz Capital Freeze / Bank Shutter Lock:
    Crisp mechanical terminal lockout clicks -> sharp iron shutter glide ->
    decisive 48 kHz heavy steel lock *CLUNK-SLAM* & bright bolt latch!
    """
    dur = 4.70
    canvas = np.zeros(int(HIFI_SR * dur), dtype=np.float64)

    k1 = load_excerpt(cache, "keypress_001.wav", s, start_s=0.0, dur_s=0.22, mono=True, norm_peak=0.92)
    k3 = load_excerpt(cache, "keypress_003.wav", s, start_s=0.0, dur_s=0.22, mono=True, norm_peak=0.92)
    k5 = load_excerpt(cache, "keypress_005.wav", s, start_s=0.0, dur_s=0.22, mono=True, norm_peak=0.92)
    steel_slide = load_excerpt(cache, "draw_knife_1.ogg", s, start_s=0.0, dur_s=0.38, mono=True, norm_peak=0.90)
    steel_slide = spectral_eq(steel_slide, hp_hz=600.0, lp_hz=12500.0, high_shelf_db=-3.0, high_shelf_hz=5500.0)
    shutter = load_excerpt(cache, "sliding_metal_door.mp3", s, start_s=0.45, dur_s=1.35, mono=True, norm_peak=0.90)
    latch = load_excerpt(cache, "metal_latch.ogg", s, start_s=0.02, dur_s=0.22, mono=True, norm_peak=0.95)
    door_slam = load_excerpt(cache, "door_close_3.ogg", s, start_s=0.01, dur_s=0.68, mono=True, norm_peak=0.98)
    metal_slam = load_excerpt(cache, "metal_door_slam.mp3", s, start_s=0.92, dur_s=1.50, mono=True, norm_peak=0.94)
    bolt = load_excerpt(cache, "impact_metal_heavy_1.ogg", s, start_s=0.0, dur_s=0.34, mono=True, norm_peak=0.95)
    ping = load_excerpt(cache, "bell_ring_wm.flac", s, start_s=0.02, dur_s=2.40, mono=True, norm_peak=0.90)
    ping = pitch_shift_resample(ping, -4.0)
    ping = spectral_eq(ping, hp_hz=500.0, lp_hz=13000.0, high_shelf_db=-5.0, high_shelf_hz=5200.0)

    for t_k, ks, g in ((0.00, k1, 0.56), (0.14, k3, 0.54), (0.28, k5, 0.58), (0.44, k1, 0.60)):
        mix_layer(canvas, ks, t_k, g)
    mix_layer(canvas, fade_edges(steel_slide, HIFI_SR, fi_s=0.02, fo_s=0.10), 0.62, 0.52)
    mix_layer(canvas, fade_edges(shutter, HIFI_SR, fi_s=0.05, fo_s=0.24), 0.60, 0.46)
    mix_layer(canvas, latch, 1.30, 0.62)
    mix_layer(canvas, door_slam, 1.48, 0.88)
    mix_layer(canvas, fade_edges(metal_slam, HIFI_SR, fi_s=0.006, fo_s=0.72), 1.49, 0.54)
    mix_layer(canvas, bolt, 1.485, 0.64)
    mix_layer(canvas, fade_edges(ping, HIFI_SR, fi_s=0.01, fo_s=1.55), 1.50, 0.28)

    canvas = spectral_eq(canvas, hp_hz=55.0, lp_hz=15500.0)
    return room_reverb(canvas, wet=0.18, rt60=1.30, damping_hz=9600.0, seed=24)


def build_theme_bell_default(cache: Path, s: requests.Session) -> np.ndarray:
    """
    5.10s Hi-Fi 44.1 kHz Exchange & Sovereign Bell:
    Crystalline 96 kHz studio bronze bell + brass stock-exchange bell + majestic clock-tower bell!
    """
    dur = 5.10
    canvas = np.zeros(int(HIFI_SR * dur), dtype=np.float64)

    bell_studio = load_excerpt(cache, "bell_ring_wm.flac", s, start_s=0.01, dur_s=2.98, mono=True, norm_peak=0.94)
    bell_studio = spectral_eq(bell_studio, hp_hz=400.0, lp_hz=14500.0, high_shelf_db=-4.5, high_shelf_hz=5500.0)
    brass = load_excerpt(cache, "brass_bell.mp3", s, start_s=3.85, dur_s=4.20, mono=True, norm_peak=0.92)
    tower = load_excerpt(cache, "clock_tower_bells.mp3", s, start_s=10.62, dur_s=4.30, mono=True, norm_peak=0.92)

    mix_layer(canvas, fade_edges(bell_studio, HIFI_SR, fi_s=0.008, fo_s=1.80), 0.00, 0.48)
    mix_layer(canvas, fade_edges(brass, HIFI_SR, fi_s=0.012, fo_s=2.00), 0.00, 0.62)
    mix_layer(canvas, fade_edges(tower, HIFI_SR, fi_s=0.015, fo_s=2.10), 0.02, 0.60)

    canvas = spectral_eq(canvas, hp_hz=60.0, lp_hz=15500.0)
    return room_reverb(canvas, wet=0.20, rt60=1.50, damping_hz=10000.0, seed=26)


def build_theme_crowd_protest(cache: Path, s: requests.Session) -> np.ndarray:
    """
    4.90s Hi-Fi 44.1 kHz Street Unrest & Dramatic Impact:
    Clean hall/street murmur punctuated by punchy 48 kHz studio heavy door/wood slams,
    crisp fluttering leaflets, and gleaming dark bronze warning resonance (ZERO muddy blur!).
    """
    dur = 4.90
    canvas = np.zeros(int(HIFI_SR * dur), dtype=np.float64)

    rumble = load_excerpt(cache, "crowd_rumble.mp3", s, start_s=3.0, dur_s=3.50, mono=True, norm_peak=0.90)
    rumble = spectral_eq(rumble, hp_hz=85.0, lp_hz=8500.0)
    murmur = load_excerpt(cache, "crowd_low_murmurs.mp3", s, start_s=2.0, dur_s=3.30, mono=True, norm_peak=0.88)
    murmur = spectral_eq(murmur, hp_hz=120.0, lp_hz=9000.0)

    slam1 = load_excerpt(cache, "door_close_3.ogg", s, start_s=0.01, dur_s=0.68, mono=True, norm_peak=0.96)
    slap = load_excerpt(cache, "book_close.ogg", s, start_s=0.062, dur_s=0.16, mono=True, norm_peak=0.96)
    leaflets = load_excerpt(cache, "paper_open.mp3", s, start_s=0.94, dur_s=0.45, mono=True, norm_peak=0.92)
    bronze = load_excerpt(cache, "bell_ring_wm.flac", s, start_s=0.01, dur_s=2.85, mono=True, norm_peak=0.95)
    bronze = pitch_shift_resample(bronze, -5.0)
    bronze = spectral_eq(bronze, hp_hz=420.0, lp_hz=13500.0, high_shelf_db=-1.5, high_shelf_hz=6500.0)
    gong = load_excerpt(cache, "gong_hit.mp3", s, start_s=0.24, dur_s=3.60, mono=True, norm_peak=0.90)

    mix_layer(canvas, fade_edges(rumble, HIFI_SR, fi_s=0.18, fo_s=1.70), 0.00, 0.40)
    mix_layer(canvas, fade_edges(murmur, HIFI_SR, fi_s=0.22, fo_s=1.60), 0.10, 0.30)
    mix_layer(canvas, slam1, 0.16, 0.84)
    mix_layer(canvas, slap, 0.162, 0.64)
    mix_layer(canvas, fade_edges(bronze, HIFI_SR, fi_s=0.01, fo_s=1.85), 0.18, 0.62)
    mix_layer(canvas, fade_edges(gong, HIFI_SR, fi_s=0.02, fo_s=2.00), 0.18, 0.36)
    mix_layer(canvas, leaflets, 0.52, 0.50)
    mix_layer(canvas, slam1, 0.92, 0.60)

    canvas = spectral_eq(canvas, hp_hz=60.0, lp_hz=15000.0)
    return room_reverb(canvas, wet=0.20, rt60=1.35, damping_hz=9500.0, seed=25)


def build_theme_mist_whisper(cache: Path, s: requests.Session) -> np.ndarray:
    """
    4.75s Hi-Fi 44.1 kHz Speculative Crisis Gust & Dark Bronze Tension Sting:
    Crisp airy wind sweep + resonant plucked/bowed wood + razor-crisp paper flutter + gleaming bronze sting.
    """
    dur = 4.75
    canvas = np.zeros(int(HIFI_SR * dur), dtype=np.float64)

    wind = load_excerpt(cache, "wind_burst.mp3", s, start_s=0.30, dur_s=3.20, mono=True, norm_peak=0.90)
    wind = spectral_eq(wind, hp_hz=65.0, lp_hz=10000.0)
    bow = load_excerpt(cache, "plucked_bow_wood.mp3", s, start_s=9.35, dur_s=2.85, mono=True, norm_peak=0.92)
    paper = load_excerpt(cache, "paper_open.mp3", s, start_s=0.94, dur_s=0.55, mono=True, norm_peak=0.92)
    rattle = load_excerpt(cache, "paper_rattle.mp3", s, start_s=5.15, dur_s=2.00, mono=True, norm_peak=0.88)
    bronze = load_excerpt(cache, "bell_ring_wm.flac", s, start_s=0.02, dur_s=2.80, mono=True, norm_peak=0.92)
    bronze = pitch_shift_resample(bronze, -5.0)
    bronze = spectral_eq(bronze, hp_hz=400.0, lp_hz=12500.0, high_shelf_db=-4.5, high_shelf_hz=5200.0)
    gong = load_excerpt(cache, "gong_wm.ogg", s, start_s=0.25, dur_s=3.80, mono=True, norm_peak=0.92)

    mix_layer(canvas, fade_edges(wind, HIFI_SR, fi_s=0.14, fo_s=1.55), 0.00, 0.50)
    mix_layer(canvas, fade_edges(bow, HIFI_SR, fi_s=0.10, fo_s=1.40), 0.08, 0.54)
    mix_layer(canvas, fade_edges(bronze, HIFI_SR, fi_s=0.02, fo_s=1.80), 0.06, 0.34)
    mix_layer(canvas, fade_edges(gong, HIFI_SR, fi_s=0.03, fo_s=2.10), 0.06, 0.54)
    mix_layer(canvas, paper, 0.28, 0.48)
    mix_layer(canvas, fade_edges(rattle, HIFI_SR, fi_s=0.14, fo_s=0.95), 0.52, 0.28)

    canvas = spectral_eq(canvas, hp_hz=55.0, lp_hz=15000.0)
    return room_reverb(canvas, wet=0.20, rt60=1.40, damping_hz=9500.0, seed=27)


def build_theme_radio_speech(cache: Path, s: requests.Session) -> np.ndarray:
    """
    5.10s Vintage Archival Broadcast Speech (ONLY for the 3 iconic historical cards:
    `ar1_austral_plan`, `ar2_imf_blindaje`, `ar1_bcra_nationalize`):
    Soft vintage chime + warm distant walnut-cabinet radio voice (240-3400 Hz) + lush decay.
    """
    dur = 5.10
    sr = AMBIENT_SR
    canvas = np.zeros(int(sr * dur), dtype=np.float64)

    chime_intro = load_excerpt(cache, "chimes_bell.mp3", s, start_s=16.65, dur_s=1.45, mono=True, norm_peak=0.84, target_sr=sr)
    chime_intro = spectral_eq(chime_intro, sr=sr, hp_hz=220.0, lp_hz=2400.0)

    speech = load_excerpt(cache, "fdr_radio_pd.ogg", s, start_s=0.62, dur_s=2.65, mono=True, norm_peak=0.90, target_sr=sr)
    speech = spectral_eq(speech, sr=sr, hp_hz=260.0, lp_hz=2400.0, lp_order=6, peak_hz=950.0, peak_db=1.8)
    speech = np.tanh(speech * 1.22) / math.tanh(1.22)

    dossier = load_excerpt(cache, "typewriter_paper.mp3", s, start_s=1.20, dur_s=1.35, mono=True, norm_peak=0.80, target_sr=sr)
    dossier = spectral_eq(dossier, sr=sr, hp_hz=280.0, lp_hz=2200.0)

    mix_layer(canvas, fade_edges(chime_intro, sr, fi_s=0.05, fo_s=0.85), 0.00, 0.36, sr=sr)
    mix_layer(canvas, fade_edges(speech, sr, fi_s=0.24, fo_s=1.15), 0.32, 0.74, sr=sr)
    mix_layer(canvas, fade_edges(dossier, sr, fi_s=0.14, fo_s=0.60), 1.45, 0.16, sr=sr)

    canvas = spectral_eq(canvas, sr=sr, hp_hz=180.0, lp_hz=3000.0)
    return room_reverb(canvas, sr=sr, wet=0.38, rt60=1.75, damping_hz=2000.0, seed=22)


# ---------------------------------------------------------------------------
# Pipeline Runner & Full Hi-Fi Spectral Audit
# ---------------------------------------------------------------------------


def main() -> None:
    parser = argparse.ArgumentParser(description="Prepare and master EKON Hi-Fi 44.1 kHz CC0/PD audio assets.")
    parser.add_argument("--cache-dir", type=Path, default=DEFAULT_CACHE_DIR, help="Raw audio cache directory.")
    parser.add_argument(
        "--only",
        nargs="+",
        default=None,
        help="Optional list of output filenames (e.g. sfx_pen_write.wav) to rebuild without touching other WAVs.",
    )
    args = parser.parse_args()

    session = make_session()
    cache = args.cache_dir

    jobs = [
        # (filename, builder, sr, peak_db, soft_drive, fi_s, fo_s, fo_power, is_loop)
        ("ambient_warroom.wav", build_ambient_warroom, AMBIENT_SR, -9.0, 1.02, 0.0, 0.0, 1.0, True),
        # 10 Crisp Hi-Fi 44100 Hz Tabletop Foley SFX
        ("sfx_hover.wav", build_sfx_hover, HIFI_SR, -4.0, 1.02, 0.003, 0.045, 1.2, False),
        ("sfx_card_deploy.wav", build_sfx_card_deploy, HIFI_SR, -2.5, 1.04, 0.002, 0.085, 1.2, False),
        ("sfx_stamp_slam.wav", build_sfx_stamp_slam, HIFI_SR, -1.8, 1.05, 0.001, 0.280, 1.3, False),
        ("sfx_flip_click.wav", build_sfx_flip_click, HIFI_SR, -3.2, 1.03, 0.001, 0.060, 1.2, False),
        ("sfx_wax_crack.wav", build_sfx_wax_crack, HIFI_SR, -2.5, 1.04, 0.002, 0.140, 1.3, False),
        ("sfx_gold_clink.wav", build_sfx_gold_clink, HIFI_SR, -2.8, 1.03, 0.002, 0.240, 1.3, False),
        ("sfx_pen_write.wav", build_sfx_pen_write, HIFI_SR, -4.9, 1.00, 0.060, 0.380, 1.4, False),
        ("sfx_danger_pulse.wav", build_sfx_danger_pulse, HIFI_SR, -2.2, 1.04, 0.008, 1.100, 1.4, False),
        ("sfx_victory.wav", build_sfx_victory, HIFI_SR, -2.0, 1.04, 0.015, 1.450, 1.4, False),
        ("sfx_defeat.wav", build_sfx_defeat, HIFI_SR, -2.0, 1.04, 0.015, 1.650, 1.4, False),
        # 7 Crisp Hi-Fi 44100 Hz Non-Speech Policy & Enemy Themes (4.70s - 5.10s, smooth natural tails)
        ("theme_policy_decree.wav", build_theme_policy_decree, HIFI_SR, -2.2, 1.04, 0.015, 2.350, 1.4, False),
        ("theme_printing_press.wav", build_theme_printing_press, HIFI_SR, -2.2, 1.04, 0.030, 2.300, 1.4, False),
        ("theme_vault_lock.wav", build_theme_vault_lock, HIFI_SR, -2.0, 1.05, 0.010, 2.300, 1.4, False),
        ("theme_atm_freeze.wav", build_theme_atm_freeze, HIFI_SR, -2.2, 1.05, 0.015, 2.250, 1.4, False),
        ("theme_bell_default.wav", build_theme_bell_default, HIFI_SR, -2.2, 1.04, 0.012, 2.650, 1.4, False),
        ("theme_crowd_protest.wav", build_theme_crowd_protest, HIFI_SR, -2.6, 1.04, 0.040, 2.400, 1.4, False),
        ("theme_mist_whisper.wav", build_theme_mist_whisper, HIFI_SR, -2.6, 1.04, 0.035, 2.350, 1.4, False),
        # 1 Vintage Archival Radio Speech Theme (ONLY for 3 historic broadcast cards)
        ("theme_radio_speech.wav", build_theme_radio_speech, AMBIENT_SR, -3.2, 1.06, 0.050, 2.400, 1.5, False),
    ]

    if args.only:
        only_set = set(args.only)
        jobs = [j for j in jobs if j[0] in only_set]
        if not jobs:
            raise SystemExit(f"No matching jobs for --only {args.only}")

    print(f"Mastering {len(jobs)} Hi-Fi 44.1 kHz CC0/PD WAV assets -> {AUDIO_OUT_DIR}")
    total_bytes = 0
    for fname, fn, sr, pk_db, drive, fi_s, fo_s, fo_pow, is_loop in jobs:
        samples = fn(cache, session)
        out_path = AUDIO_OUT_DIR / fname
        size, dur, peak_db_actual, rms_db_actual, tail_db = master_and_save_wav(
            out_path,
            samples,
            sr=sr,
            peak_db=pk_db,
            soft_drive=drive,
            fi_s=fi_s,
            fo_s=fo_s,
            fo_power=fo_pow,
            is_loop=is_loop,
        )
        total_bytes += size
        mono = samples.mean(axis=1) if samples.ndim == 2 else samples
        spec = np.abs(np.fft.rfft(mono)) ** 2
        freqs = np.fft.rfftfreq(len(mono), 1.0 / sr)
        hi3k = float(spec[freqs >= 3000].sum() / (spec.sum() + 1e-12)) * 100.0
        extra = f" | hi3k={hi3k:4.1f}% tail={tail_db:6.1f}dB"
        if is_loop:
            seam_diff = float(np.max(np.abs(samples[0] - samples[-1])))
            hi1k = float(spec[freqs >= 1000].sum() / (spec.sum() + 1e-12)) * 100.0
            extra = f" | hi1k={hi1k:3.1f}% loop_seam={seam_diff:.6f}"
        print(
            f"  [OK] {fname:26s} | {sr:5d}Hz | {dur:5.2f}s | {size/1024:6.1f} KB | pk={peak_db_actual:5.1f}dB rms={rms_db_actual:6.1f}dB{extra}"
        )

    print(f"\n[DONE] Mastered {len(jobs)} WAV files ({total_bytes / (1024 * 1024):.2f} MB total).")


if __name__ == "__main__":
    main()
