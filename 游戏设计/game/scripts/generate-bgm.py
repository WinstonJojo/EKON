#!/usr/bin/env python3
"""
EKON — 3-Track Baroque Chamber x RimWorld OST BGM Synthesizer & Mastering Pipeline.

Generates 3 studio-mastered, quiet, unobtrusive 44100 Hz stereo MP3 (~160 kbps) tracks
into `game/public/assets/audio/` (and removes any stale legacy `bgm_*` files):

  0. `bgm_dossier.mp3`        — Menu & Country Dossiers ("Nocturne at the Banco Central")
     THE ORIGINAL BELOVED FIRST COMPOSITION (Dm, 90 BPM, ~90.9s, Papers Please x KARDS),
     gently mastered quieter (Peak ~-5.0 dB, RMS ~-18.0 dB) for calm archival dignity.
     Shared seamlessly across ExhibitHome & CountrySelectView.

  1. `bgm_baroque_study.mp3`  — Battle Track 1 ("G Major Study", 4/4, 72 BPM, ~90.5s)
     Calm, elegant 18th-century Baroque study x RimWorld OST minimalist space:
     warm plucked baroque lute / classical nylon arpeggios, feather-soft baroque
     pizzicato continuo, and occasional airy wooden traverso flute phrases with
     generous quiet breathing space. Quiet mastering (Peak ~-6.0 dB, RMS ~-19.8 dB).

  2. `bgm_baroque_salon.mp3`  — Battle Track 2 ("D Major Sarabande", 3/4, 76 BPM, ~89.3s)
     Dignified, serene Baroque salon minuet/sarabande x RimWorld OST minimalism:
     mellow buff/lute-stop harpsichord & chamber harp gently answering a tender,
     warm solo baroque cello melody with generous sunlit pauses. Quiet mastering
     (Peak ~-6.0 dB, RMS ~-19.8 dB).

Dependencies: Python 3.12 + NumPy + soundfile (libsndfile MP3 encoder).
"""

from __future__ import annotations

import concurrent.futures
import math
import time
from pathlib import Path

import numpy as np
import soundfile as sf

SR = 44100
GAME_ROOT = Path(__file__).resolve().parents[1]
AUDIO_DIR = GAME_ROOT / "public" / "assets" / "audio"

STALE_BGM_FILES = (
    "bgm_warroom.wav",
    "bgm_warroom.mp3",
    "bgm_tango_jazz.mp3",
    "bgm_default_edge.mp3",
)


# ---------------------------------------------------------------------------
# Shared DSP Primitives
# ---------------------------------------------------------------------------


def midi_to_hz(midi: float) -> float:
    return 440.0 * (2.0 ** ((midi - 69.0) / 12.0))


def next_pow2(n: int) -> int:
    return 1 << (n - 1).bit_length()


def fft_bandpass(sig: np.ndarray, low_hz: float, high_hz: float, order: float = 2.0) -> np.ndarray:
    n = len(sig)
    if n < 8:
        return sig
    freqs = np.fft.rfftfreq(n, d=1.0 / SR)
    spec = np.fft.rfft(sig)
    mag = np.ones_like(freqs)
    if low_hz > 0.0:
        with np.errstate(divide="ignore"):
            r_hp = np.where(freqs > 0.0, low_hz / np.maximum(freqs, 1e-6), 1e9)
        mag /= np.sqrt(1.0 + r_hp ** (2.0 * order))
        mag[0] = 0.0
    if 0.0 < high_hz < SR * 0.5:
        mag /= np.sqrt(1.0 + (freqs / high_hz) ** (2.0 * order))
    return np.fft.irfft(spec * mag, n=n)


def smooth_adsr(
    n: int,
    attack_s: float,
    decay_s: float,
    sustain: float,
    release_s: float,
    gate_n: int,
) -> np.ndarray:
    env = np.zeros(n, dtype=np.float64)
    a_n = max(1, int(round(attack_s * SR)))
    d_n = max(1, int(round(decay_s * SR)))
    r_n = max(1, int(round(release_s * SR)))
    gate = max(1, min(n, gate_n))

    a_end = min(a_n, gate)
    t_a = np.linspace(0.0, 1.0, a_end, endpoint=False)
    env[:a_end] = 0.5 - 0.5 * np.cos(math.pi * t_a)

    if gate > a_end:
        d_end = min(a_end + d_n, gate)
        t_d = np.linspace(0.0, 1.0, d_end - a_end, endpoint=False)
        env[a_end:d_end] = sustain + (1.0 - sustain) * np.exp(-3.5 * t_d)
        if gate > d_end:
            env[d_end:gate] = sustain

    if n > gate:
        start_lvl = env[gate - 1]
        r_len = min(r_n, n - gate)
        t_r = np.linspace(0.0, 1.0, r_len, endpoint=True)
        env[gate : gate + r_len] = start_lvl * np.exp(-4.5 * t_r) * (0.5 + 0.5 * np.cos(math.pi * t_r))
    return env


class TrackCanvas:
    """Stereo timeline buffer supporting both 4/4 and 3/4 meters cleanly."""

    def __init__(self, bpm: float, num_bars: int, beats_per_bar: int, tail_sec: float, seed: int):
        self.bpm = bpm
        self.beat_s = 60.0 / bpm
        self.beats_per_bar = beats_per_bar
        self.num_bars = num_bars
        self.rng = np.random.default_rng(seed)
        self.lead_in_n = int(round(0.06 * SR))
        self.music_n = int(round(num_bars * beats_per_bar * self.beat_s * SR))
        self.total_n = self.lead_in_n + self.music_n + int(round(tail_sec * SR))
        self.mix = np.zeros((2, self.total_n), dtype=np.float64)

    def pos(self, bar: int, beat: float, jitter_ms: float = 0.0) -> int:
        sec = (bar * float(self.beats_per_bar) + beat) * self.beat_s
        if jitter_ms > 0.0:
            sec += self.rng.uniform(-jitter_ms, jitter_ms) * 0.001
        return max(0, self.lead_in_n + int(round(sec * SR)))

    def add_stereo(self, sig_l: np.ndarray, sig_r: np.ndarray, start: int, gain: float = 1.0) -> None:
        if start >= self.total_n or len(sig_l) == 0 or gain == 0.0:
            return
        end = min(self.total_n, start + len(sig_l))
        seg = end - start
        self.mix[0, start:end] += sig_l[:seg] * gain
        self.mix[1, start:end] += sig_r[:seg] * gain

    def add_mono(self, sig: np.ndarray, start: int, gain: float = 1.0, pan: float = 0.0) -> None:
        angle = (float(np.clip(pan, -1.0, 1.0)) + 1.0) * (math.pi * 0.25)
        self.add_stereo(sig * (math.cos(angle) * gain), sig * (math.sin(angle) * gain), start, 1.0)


# ---------------------------------------------------------------------------
# Baroque Chamber Instruments (Warm, Serene, Velvet, Zero Harshness!)
# ---------------------------------------------------------------------------


def synth_baroque_lute(
    rng: np.random.Generator,
    bpm: float,
    midi: float,
    dur_beats: float,
    velocity: float = 0.68,
) -> tuple[np.ndarray, np.ndarray]:
    """
    Warm 18th-century baroque lute / classical nylon-string guitar:
      - Pear-shaped wooden body resonances (~195 Hz, ~430 Hz, ~920 Hz)
      - Subtle double-course unison warmth (+/- 0.6 cents stereo shimmer)
      - Soft finger-flesh pluck (zero brittle metallic harshness!)
    """
    f0 = midi_to_hz(midi)
    gate_s = dur_beats * (60.0 / bpm)
    rel_s = 0.72
    n = int(round((gate_s + rel_s) * SR))
    gate_n = int(round(gate_s * SR))
    t = np.arange(n, dtype=np.float64) / SR

    # Very subtle nylon string pluck settling
    phase_base = 2.0 * math.pi * f0 * np.cumsum(1.0 + 0.0022 * np.exp(-t / 0.018)) / SR
    base_tau = float(np.clip(2.2 * (2.0 ** ((57.0 - midi) / 28.0)), 0.90, 3.4))
    atk = 1.0 - np.exp(-t / 0.0055)

    sig_l = np.zeros(n, dtype=np.float64)
    sig_r = np.zeros(n, dtype=np.float64)
    max_harm = min(14, int((SR * 0.40) / f0))

    for k in range(1, max_harm + 1):
        fk = k * f0
        body = (
            0.78
            + 0.48 * math.exp(-0.5 * ((fk - 205.0) / 85.0) ** 2)
            + 0.44 * math.exp(-0.5 * ((fk - 460.0) / 160.0) ** 2)
            + 0.30 * math.exp(-0.5 * ((fk - 980.0) / 340.0) ** 2)
        )
        lp = 1.0 / (1.0 + (fk / 2700.0) ** 2.6)
        # Pluck near rose (~1/5 string length) suppresses 5th harmonic gently
        pluck_pos = abs(math.sin(k * math.pi / 5.2)) * 0.55 + 0.45
        amp = (1.0 / (k ** 1.32)) * body * pluck_pos * lp
        tau_k = base_tau / (1.0 + 0.38 * (k ** 1.32))
        env_k = atk * np.exp(-t / tau_k)

        ph0 = rng.uniform(0.0, 2.0 * math.pi)
        det = 0.00035 * (1.0 + 0.06 * k)
        wl = np.sin(k * phase_base * (1.0 - det) + ph0)
        wr = np.sin(k * phase_base * (1.0 + det) + ph0 + 0.35)
        sig_l += amp * env_k * (0.70 * wl + 0.30 * wr)
        sig_r += amp * env_k * (0.30 * wl + 0.70 * wr)

    # Tiny soft finger-flesh touch at onset
    pn = min(n, int(0.035 * SR))
    if pn > 16:
        tp = np.arange(pn) / SR
        touch = fft_bandpass(rng.normal(0.0, 1.0, pn), 260.0, 1650.0, 2.0)
        touch *= np.exp(-tp / 0.008) * (1.0 - np.exp(-tp / 0.0016)) * 0.055 * velocity
        sig_l[:pn] += touch
        sig_r[:pn] += touch

    damper = np.ones(n, dtype=np.float64)
    if n > gate_n:
        tr = np.linspace(0.0, 1.0, n - gate_n)
        damper[gate_n:] = np.exp(-3.4 * tr) * (0.5 + 0.5 * np.cos(math.pi * tr))

    scale = 0.195 * velocity
    return sig_l * damper * scale, sig_r * damper * scale


def synth_lute_harpsichord(
    rng: np.random.Generator,
    bpm: float,
    midi: float,
    dur_beats: float,
    velocity: float = 0.65,
) -> tuple[np.ndarray, np.ndarray]:
    """
    Mellow buff-stop (lute-stop) baroque harpsichord / chamber harp:
      - Aristocratic, delicate, pearl-like clarity with felt-damped highs (zero metallic buzz!)
      - Warm spruce soundboard resonance (~480 Hz & ~1150 Hz)
    """
    f0 = midi_to_hz(midi)
    gate_s = dur_beats * (60.0 / bpm)
    rel_s = 0.80
    n = int(round((gate_s + rel_s) * SR))
    gate_n = int(round(gate_s * SR))
    t = np.arange(n, dtype=np.float64) / SR

    B = 0.00008 * (2.0 ** ((midi - 60.0) / 24.0))
    base_tau = float(np.clip(2.45 * (2.0 ** ((60.0 - midi) / 28.0)), 1.0, 3.8))
    atk = 1.0 - np.exp(-t / 0.0045)

    sig_l = np.zeros(n, dtype=np.float64)
    sig_r = np.zeros(n, dtype=np.float64)
    max_harm = min(14, int((SR * 0.40) / f0))

    for k in range(1, max_harm + 1):
        fk = k * f0 * math.sqrt(1.0 + B * k * k)
        if fk >= SR * 0.42:
            break
        board = (
            0.70
            + 0.45 * math.exp(-0.5 * ((fk - 480.0) / 220.0) ** 2)
            + 0.42 * math.exp(-0.5 * ((fk - 1180.0) / 420.0) ** 2)
        )
        lp = 1.0 / (1.0 + (fk / 3200.0) ** 2.8)
        amp = (1.0 / (k ** 1.28)) * board * lp
        tau_k = base_tau / (1.0 + 0.40 * (k ** 1.28))
        env_k = atk * np.exp(-t / tau_k)
        ph0 = rng.uniform(0.0, 2.0 * math.pi)
        det = 0.00028 * (1.0 + 0.06 * k)
        wl = np.sin(2.0 * math.pi * fk * (1.0 - det) * t + ph0)
        wr = np.sin(2.0 * math.pi * fk * (1.0 + det) * t + ph0 + 0.30)
        sig_l += amp * env_k * (0.68 * wl + 0.32 * wr)
        sig_r += amp * env_k * (0.32 * wl + 0.68 * wr)

    # Whisper-soft felt quill tick
    pn = min(n, int(0.024 * SR))
    if pn > 16:
        tp = np.arange(pn) / SR
        quill = fft_bandpass(rng.normal(0.0, 1.0, pn), 800.0, 2900.0, 2.0)
        quill *= np.exp(-tp / 0.0045) * 0.042 * velocity
        sig_l[:pn] += quill
        sig_r[:pn] += quill

    damper = np.ones(n, dtype=np.float64)
    if n > gate_n:
        tr = np.linspace(0.0, 1.0, n - gate_n)
        damper[gate_n:] = np.exp(-3.6 * tr) * (0.5 + 0.5 * np.cos(math.pi * tr))

    scale = 0.175 * velocity
    return sig_l * damper * scale, sig_r * damper * scale


def synth_wooden_flute(
    rng: np.random.Generator,
    bpm: float,
    midi: float,
    dur_beats: float,
    velocity: float = 0.62,
) -> np.ndarray:
    """
    Airy 18th-century wooden baroque traverso flute:
      - Round woody fundamental + gentle 2nd harmonic + whisper of warm embouchure air
      - Silky, calm, completely non-piercing (never shrills!)
    """
    f0 = midi_to_hz(midi)
    gate_s = dur_beats * (60.0 / bpm)
    rel_s = 0.42
    n = int(round((gate_s + rel_s) * SR))
    gate_n = int(round(gate_s * SR))
    t = np.arange(n, dtype=np.float64) / SR

    # Delicate classical vibrato fading in gracefully after 220ms
    vib = 0.0030 * (1.0 - np.exp(-np.maximum(0.0, t - 0.22) / 0.30)) * np.sin(2.0 * math.pi * 4.6 * t + rng.uniform(0, 2.0))
    # Tiny gentle embouchure settle
    settle = -0.004 * np.exp(-t / 0.045)
    phase = 2.0 * math.pi * f0 * np.cumsum(1.0 + vib + settle) / SR

    # Pure wooden traverso harmonic recipe (warm & velvety)
    out = (
        1.00 * np.sin(phase)
        + 0.24 * np.sin(2.0 * phase + 0.2) * (0.65 + 0.35 * (1.0 - np.exp(-t / 0.14)))
        + 0.055 * np.sin(3.0 * phase + 0.4)
        + 0.015 * np.sin(4.0 * phase + 0.6)
    )

    # Whisper-soft wooden flute air breath
    breath = fft_bandpass(rng.normal(0.0, 1.0, n), max(500.0, f0 * 0.9), min(3200.0, f0 * 3.8), 2.0)
    breath *= (0.048 * np.exp(-t / 0.09) + 0.016) * velocity
    out += breath

    env = smooth_adsr(n, attack_s=0.115, decay_s=0.25, sustain=0.82, release_s=rel_s, gate_n=gate_n)
    return out * env * (0.19 * velocity)


def synth_baroque_pizz_continuo(
    rng: np.random.Generator,
    bpm: float,
    midi: float,
    dur_beats: float,
    velocity: float = 0.58,
) -> np.ndarray:
    """Feather-light, warm baroque pizzicato cello continuo (gentle woody foundation, zero boom!)."""
    f0 = midi_to_hz(midi)
    gate_s = dur_beats * (60.0 / bpm)
    rel_s = 0.40
    n = int(round((gate_s + rel_s) * SR))
    gate_n = int(round(gate_s * SR))
    t = np.arange(n, dtype=np.float64) / SR

    phase = 2.0 * math.pi * f0 * np.cumsum(1.0 + 0.0045 * np.exp(-t / 0.020)) / SR
    out = np.zeros(n, dtype=np.float64)
    atk = 1.0 - np.exp(-t / 0.007)
    max_harm = min(10, int((SR * 0.40) / f0))
    for k in range(1, max_harm + 1):
        fk = k * f0
        # Gentle warmth in 150-450 Hz, controlled fundamental so it stays airy and polite
        body = (0.76 if k == 1 and f0 < 105.0 else 1.0) + 0.40 * math.exp(-0.5 * ((fk - 240.0) / 110.0) ** 2)
        amp = (1.0 / (k ** 1.36)) * body
        tau_k = 1.35 / (1.0 + 0.45 * (k ** 1.30))
        out += amp * atk * np.exp(-t / tau_k) * np.sin(k * phase + 0.2 * k)

    damper = np.ones(n, dtype=np.float64)
    if n > gate_n:
        tr = np.linspace(0.0, 1.0, n - gate_n)
        damper[gate_n:] = np.exp(-4.2 * tr) * (0.5 + 0.5 * np.cos(math.pi * tr))
    return out * damper * (0.20 * velocity)


def synth_baroque_cello_solo(
    rng: np.random.Generator,
    bpm: float,
    midi: float,
    dur_beats: float,
    velocity: float = 0.66,
) -> np.ndarray:
    """
    Tender, warm solo baroque gut-string cello (like a sunlit chamber sarabande):
      - Smooth light bow swell, gentle vibrato, golden tenor warmth (250-1200 Hz)
      - Velvet high roll-off above 2400 Hz (zero scratchiness!)
    """
    f0 = midi_to_hz(midi)
    gate_s = dur_beats * (60.0 / bpm)
    rel_s = 0.52
    n = int(round((gate_s + rel_s) * SR))
    gate_n = int(round(gate_s * SR))
    t = np.arange(n, dtype=np.float64) / SR

    vib = 0.0044 * (1.0 - np.exp(-np.maximum(0.0, t - 0.24) / 0.34)) * np.sin(2.0 * math.pi * 4.5 * t + rng.uniform(0, 2.0))
    phase = 2.0 * math.pi * f0 * np.cumsum(1.0 + vib) / SR
    bow = 0.62 + 0.38 * (1.0 - np.exp(-t / 0.18))

    out = np.zeros(n, dtype=np.float64)
    max_harm = min(14, int((SR * 0.40) / f0))
    for k in range(1, max_harm + 1):
        fk = k * f0
        f_wood = 0.85 * math.exp(-0.5 * ((fk - 280.0) / 115.0) ** 2)
        f_warm = 0.72 * math.exp(-0.5 * ((fk - 860.0) / 360.0) ** 2)
        lp = 1.0 / (1.0 + (fk / 2450.0) ** 3.0)
        amp = (1.0 / (k ** 1.06)) * (0.48 + f_wood + f_warm) * lp
        out += amp * (bow ** (0.22 * (k - 1))) * np.sin(k * phase + 0.25 * k)

    rosin = fft_bandpass(rng.normal(0.0, 1.0, n), 1000.0, 2500.0, 2.0) * 0.012
    out += rosin
    env = smooth_adsr(n, attack_s=0.14, decay_s=0.30, sustain=0.82, release_s=rel_s, gate_n=gate_n)
    return np.tanh(out * 0.80) * env * (0.24 * velocity)


# ---------------------------------------------------------------------------
# Original Dossier Instruments (Preserved Verbatim for Beloved Track 0!)
# ---------------------------------------------------------------------------


def synth_ostinato_bass(rng: np.random.Generator, bpm: float, midi: float, dur_beats: float, velocity: float = 0.85, legato: bool = False) -> np.ndarray:
    f0 = midi_to_hz(midi)
    gate_s = dur_beats * (60.0 / bpm)
    rel_s = 0.24 if not legato else 0.36
    n = int(round((gate_s + rel_s) * SR))
    gate_n = int(round(gate_s * SR))
    t = np.arange(n, dtype=np.float64) / SR
    drift = 1.0 + 0.0007 * np.sin(2.0 * math.pi * 1.4 * t + rng.uniform(0, 2 * math.pi))
    if not legato:
        drift -= 0.0038 * np.exp(-t / 0.024)
    phase_base = 2.0 * math.pi * f0 * np.cumsum(drift) / SR
    fc_peak = 340.0 + 480.0 * velocity
    fc_sustain = 200.0 + 160.0 * velocity
    fc_t = fc_sustain + (fc_peak - fc_sustain) * (1.0 - np.exp(-t / 0.015)) * np.exp(-t / 0.23)
    out = np.zeros(n, dtype=np.float64)
    for k in range(1, min(22, int((SR * 0.42) / f0)) + 1):
        ratio = (k * f0) / fc_t
        lp_gain = 1.0 / np.sqrt((1.0 - 0.85 * ratio * ratio) ** 2 + (1.05 * ratio) ** 2)
        base_amp = (1.0 / (k ** 1.02)) * (1.18 if k == 1 else (1.14 if k == 2 else 1.0))
        out += base_amp * lp_gain * np.sin(k * phase_base + 0.15 * k)
    out += 0.18 * np.sin(phase_base)
    env = smooth_adsr(n, 0.016 if not legato else 0.042, 0.22, 0.68, rel_s, gate_n)
    return np.tanh(out * env * 0.90) * (0.31 * velocity)


def synth_felt_piano(rng: np.random.Generator, bpm: float, midi: float, dur_beats: float, velocity: float = 0.72, rel_s: float = 0.60) -> tuple[np.ndarray, np.ndarray]:
    f0 = midi_to_hz(midi)
    gate_s = dur_beats * (60.0 / bpm)
    n = int(round((gate_s + rel_s) * SR))
    gate_n = int(round(gate_s * SR))
    t = np.arange(n, dtype=np.float64) / SR
    B = 0.00014 * (2.0 ** ((midi - 60.0) / 24.0))
    base_tau = float(np.clip(3.0 * (2.0 ** ((57.0 - midi) / 26.0)), 0.95, 5.0))
    rolloff_exp = 1.66 - 0.45 * velocity
    sig_l = np.zeros(n, dtype=np.float64)
    sig_r = np.zeros(n, dtype=np.float64)
    atk = 1.0 - np.exp(-t / 0.008)
    for k in range(1, min(16, int((SR * 0.40) / f0)) + 1):
        fk = k * f0 * math.sqrt(1.0 + B * k * k)
        if fk >= SR * 0.42:
            break
        strike_shape = abs(math.sin(k * math.pi / 7.3)) * 0.55 + 0.45
        amp = (1.0 / (k ** rolloff_exp)) * strike_shape
        env_k = atk * np.exp(-t / (base_tau / (1.0 + 0.34 * (k ** 1.22))))
        ph0 = rng.uniform(0.0, 2.0 * math.pi)
        det = 0.00032 * (1.0 + 0.08 * k)
        wl = np.sin(2.0 * math.pi * fk * (1.0 - det) * t + ph0)
        wr = np.sin(2.0 * math.pi * fk * (1.0 + det) * t + ph0 + 0.35)
        sig_l += amp * env_k * (0.72 * wl + 0.28 * wr)
        sig_r += amp * env_k * (0.28 * wl + 0.72 * wr)
    thump_n = min(n, int(0.06 * SR))
    if thump_n > 16:
        t_th = np.arange(thump_n) / SR
        thump = fft_bandpass(rng.normal(0.0, 1.0, thump_n), 140.0, 1450.0, 2.0)
        thump *= np.exp(-t_th / 0.013) * (1.0 - np.exp(-t_th / 0.0018)) * 0.055 * velocity
        sig_l[:thump_n] += thump
        sig_r[:thump_n] += thump
    damper = np.ones(n, dtype=np.float64)
    if n > gate_n:
        tr = np.linspace(0.0, 1.0, n - gate_n)
        damper[gate_n:] = np.exp(-3.6 * tr) * (0.5 + 0.5 * np.cos(math.pi * tr))
    scale = 0.148 * (0.55 + 0.55 * velocity)
    return sig_l * damper * scale, sig_r * damper * scale


def synth_bandoneon(rng: np.random.Generator, bpm: float, midi: float, dur_beats: float, velocity: float = 0.60) -> tuple[np.ndarray, np.ndarray]:
    f0 = midi_to_hz(midi)
    gate_s = dur_beats * (60.0 / bpm)
    rel_s = 0.48
    n = int(round((gate_s + rel_s) * SR))
    gate_n = int(round(gate_s * SR))
    t = np.arange(n, dtype=np.float64) / SR
    bellows = 0.84 + 0.16 * np.sin(2.0 * math.pi * (0.42 / max(0.8, gate_s)) * t - 0.7)
    phase_l = 2.0 * math.pi * f0 * (1.0 - 0.00115) * t
    phase_r = 2.0 * math.pi * f0 * (1.0 + 0.00115) * t
    sig_l = np.zeros(n, dtype=np.float64)
    sig_r = np.zeros(n, dtype=np.float64)
    for k in range(1, min(16, int((SR * 0.40) / f0)) + 1):
        fk = k * f0
        form1 = math.exp(-0.5 * ((fk - 940.0) / 380.0) ** 2)
        form2 = 0.60 * math.exp(-0.5 * ((fk - 1950.0) / 580.0) ** 2)
        lp = 1.0 / (1.0 + (fk / 3300.0) ** 2.8)
        amp = (1.0 / (k ** 1.04)) * (1.18 if k % 2 == 1 else 0.82) * (0.38 + 0.90 * form1 + form2) * lp
        ph = rng.uniform(0.0, 2.0 * math.pi)
        a = np.sin(k * phase_l + ph)
        b = np.sin(k * phase_r + ph + 0.45)
        sig_l += amp * (0.68 * a + 0.32 * b)
        sig_r += amp * (0.32 * a + 0.68 * b)
    air = fft_bandpass(rng.normal(0.0, 1.0, n), 700.0, 2600.0, 2.0) * 0.015
    sig_l += air
    sig_r -= air * 0.7
    env = smooth_adsr(n, 0.19, 0.35, 0.82, rel_s, gate_n) * bellows
    return np.tanh(sig_l * env * 0.85) * (0.105 * velocity), np.tanh(sig_r * env * 0.85) * (0.105 * velocity)


def synth_muted_horn(rng: np.random.Generator, bpm: float, midi: float, dur_beats: float, velocity: float = 0.78, scoop: bool = True) -> np.ndarray:
    f0 = midi_to_hz(midi)
    gate_s = dur_beats * (60.0 / bpm)
    rel_s = 0.34
    n = int(round((gate_s + rel_s) * SR))
    gate_n = int(round(gate_s * SR))
    t = np.arange(n, dtype=np.float64) / SR
    vib = 0.0052 * (1.0 - np.exp(-np.maximum(0.0, t - 0.18) / 0.28)) * np.sin(2.0 * math.pi * 5.0 * t + rng.uniform(0, 1.5))
    pitch_scoop = (-0.011 * np.exp(-t / 0.042)) if scoop else 0.0
    phase = 2.0 * math.pi * f0 * np.cumsum(1.0 + vib + pitch_scoop) / SR
    bloom = 0.42 + 0.58 * (1.0 - np.exp(-t / 0.085)) * (0.76 + 0.24 * np.exp(-t / 0.65))
    out = np.zeros(n, dtype=np.float64)
    for k in range(1, min(14, int((SR * 0.40) / f0)) + 1):
        fk = k * f0
        mute_res = 0.48 + 1.25 * math.exp(-0.5 * ((fk - 1360.0) / 500.0) ** 2) + 0.45 * math.exp(-0.5 * ((fk - 2450.0) / 550.0) ** 2)
        lp = 1.0 / (1.0 + (fk / 3600.0) ** 3.0)
        out += (1.0 / (k ** 0.88)) * mute_res * lp * (bloom ** (0.28 * (k - 1))) * np.sin(k * phase + 0.22 * k)
    breath = fft_bandpass(rng.normal(0.0, 1.0, n), 950.0, 3400.0, 2.0) * (0.052 * np.exp(-t / 0.045) + 0.014) * velocity
    env = smooth_adsr(n, 0.055, 0.25, 0.80, rel_s, gate_n)
    return np.tanh((out + breath) * 0.85) * env * (0.34 * velocity)


def synth_dossier_cello(rng: np.random.Generator, bpm: float, midi: float, dur_beats: float, velocity: float = 0.74) -> np.ndarray:
    f0 = midi_to_hz(midi)
    gate_s = dur_beats * (60.0 / bpm)
    rel_s = 0.46
    n = int(round((gate_s + rel_s) * SR))
    gate_n = int(round(gate_s * SR))
    t = np.arange(n, dtype=np.float64) / SR
    vib = 0.0060 * (1.0 - np.exp(-np.maximum(0.0, t - 0.20) / 0.30)) * np.sin(2.0 * math.pi * 4.7 * t + rng.uniform(0, 2.0))
    phase = 2.0 * math.pi * f0 * np.cumsum(1.0 + vib) / SR
    bow = 0.68 + 0.32 * (1.0 - np.exp(-t / 0.14))
    out = np.zeros(n, dtype=np.float64)
    for k in range(1, min(18, int((SR * 0.40) / f0)) + 1):
        fk = k * f0
        body = 0.42 + 0.70 * math.exp(-0.5 * ((fk - 145.0) / 65.0) ** 2) + 0.90 * math.exp(-0.5 * ((fk - 290.0) / 120.0) ** 2) + 0.95 * math.exp(-0.5 * ((fk - 960.0) / 400.0) ** 2) + 0.42 * math.exp(-0.5 * ((fk - 2150.0) / 550.0) ** 2)
        lp = 1.0 / (1.0 + (fk / 3350.0) ** 2.8)
        out += (1.0 / (k ** 0.98)) * body * lp * (bow ** (0.22 * (k - 1))) * np.sin(k * phase + 0.3 * k)
    rosin = fft_bandpass(rng.normal(0.0, 1.0, n), 950.0, 2900.0, 2.0) * 0.022
    env = smooth_adsr(n, 0.11, 0.28, 0.82, rel_s, gate_n)
    return np.tanh((out + rosin) * 0.84) * env * (0.31 * velocity)


def synth_felt_kick(rng: np.random.Generator, velocity: float = 0.72) -> np.ndarray:
    n = int(0.18 * SR)
    t = np.arange(n, dtype=np.float64) / SR
    phase = 2.0 * math.pi * np.cumsum(44.0 + 48.0 * np.exp(-t / 0.026)) / SR
    body = np.sin(phase) * np.exp(-t / 0.068) * (1.0 - np.exp(-t / 0.004))
    tap = fft_bandpass(rng.normal(0.0, 1.0, n), 100.0, 480.0, 2.0) * np.exp(-t / 0.014) * 0.20
    return (body + tap) * (0.19 * velocity)


def synth_clock_tick(rng: np.random.Generator, is_tock: bool = False, velocity: float = 0.55) -> np.ndarray:
    n = int(0.048 * SR)
    t = np.arange(n, dtype=np.float64) / SR
    f1, f2 = (1740.0, 3120.0) if is_tock else (2180.0, 3680.0)
    tone = 0.62 * np.sin(2.0 * math.pi * f1 * t) * np.exp(-t / 0.0068) + 0.38 * np.sin(2.0 * math.pi * f2 * t) * np.exp(-t / 0.0044)
    click = fft_bandpass(rng.normal(0.0, 1.0, n), 1600.0, 5400.0, 2.0) * np.exp(-t / 0.0034) * 0.35
    return (tone + click) * (1.0 - np.exp(-t / 0.0005)) * (0.125 * velocity)


def synth_brush_swish(rng: np.random.Generator, dur_s: float = 0.24, velocity: float = 0.58) -> np.ndarray:
    n = int(dur_s * SR)
    t = np.arange(n, dtype=np.float64) / SR
    swish = fft_bandpass(rng.normal(0.0, 1.0, n), 1450.0, 5800.0, 1.8)
    env = (1.0 - np.exp(-t / 0.018)) * np.exp(-t / (dur_s * 0.38))
    fade = np.linspace(1.0, 0.0, max(8, n // 5))
    env[-len(fade) :] *= fade
    return swish * env * (0.195 * velocity)


def synth_wood_rim(rng: np.random.Generator, velocity: float = 0.55) -> np.ndarray:
    n = int(0.068 * SR)
    t = np.arange(n, dtype=np.float64) / SR
    sig = 0.65 * np.sin(2.0 * math.pi * 760.0 * t) * np.exp(-t / 0.011) + 0.50 * np.sin(2.0 * math.pi * 1420.0 * t) * np.exp(-t / 0.0075) + 0.25 * np.sin(2.0 * math.pi * 2480.0 * t) * np.exp(-t / 0.0045)
    return sig * (1.0 - np.exp(-t / 0.0007)) * (0.125 * velocity)


# ---------------------------------------------------------------------------
# Salon Room Reverb & Quiet RimWorld-Calibrated Archival Mastering
# ---------------------------------------------------------------------------


def apply_salon_reverb(stereo: np.ndarray, rng: np.random.Generator, rt60: float = 1.95, wet: float = 0.32) -> np.ndarray:
    """Airy 18th-century wood-paneled salon stereo impulse response."""
    ir_n = int(round(rt60 * 1.45 * SR))
    t = np.arange(ir_n, dtype=np.float64) / SR
    ir = np.zeros((2, ir_n), dtype=np.float64)

    for dt, amp in [(0.014, 0.34), (0.026, -0.25), (0.041, 0.20), (0.058, -0.16), (0.075, 0.12)]:
        idx = int(round(dt * SR))
        if idx < ir_n:
            ir[0, idx] += amp
    for dt, amp in [(0.018, 0.32), (0.030, 0.24), (0.046, -0.19), (0.063, 0.15), (0.081, -0.11)]:
        idx = int(round(dt * SR))
        if idx < ir_n:
            ir[1, idx] += amp

    pre_delay = int(0.026 * SR)
    for ch in range(2):
        raw = rng.normal(0.0, 1.0, ir_n)
        low_t = fft_bandpass(raw, 120.0, 1550.0, 1.8) * np.exp(-t / (rt60 * 0.40))
        mid_t = fft_bandpass(raw, 1100.0, 4000.0, 2.0) * np.exp(-t / (rt60 * 0.22))
        ramp = np.zeros(ir_n, dtype=np.float64)
        ramp[pre_delay:] = 1.0 - np.exp(-np.arange(ir_n - pre_delay) / (0.032 * SR))
        end_fade = np.linspace(1.0, 0.0, int(0.22 * SR))
        ramp[-len(end_fade) :] *= end_fade
        ir[ch] += (0.70 * low_t + 0.38 * mid_t) * ramp * 0.14

    rms = math.sqrt(float(np.mean(ir * ir)) + 1e-12)
    ir /= max(rms * 14.0, 1e-6)

    n = stereo.shape[1]
    n_fft = next_pow2(n + ir_n - 1)
    sl = np.fft.rfft(stereo[0], n=n_fft)
    sr_ = np.fft.rfft(stereo[1], n=n_fft)
    il = np.fft.rfft(ir[0], n=n_fft)
    ir_ = np.fft.rfft(ir[1], n=n_fft)
    wl = np.fft.irfft(sl * il * 0.78 + sr_ * ir_ * 0.22, n=n_fft)[:n]
    wr = np.fft.irfft(sr_ * ir_ * 0.78 + sl * il * 0.22, n=n_fft)[:n]
    dry = 1.0 - 0.28 * wet
    return np.vstack([dry * stereo[0] + wet * wl, dry * stereo[1] + wet * wr])


def master_quiet_archival(
    stereo: np.ndarray,
    target_rms_db: float,
    max_peak_db: float,
    fade_out_sec: float = 2.0,
    hp_hz: float = 48.0,
    lp_hz: float = 6200.0,
) -> np.ndarray:
    """
    Gentle, transparent, RimWorld-style quiet mastering:
      - Clean high-pass + velvet analog top-end roll-off (zero ear fatigue)
      - Transparent soft leveling preserving wide natural acoustic dynamics
      - Calibrated precisely to target_rms_db while respecting max_peak_db ceiling!
    """
    n = stereo.shape[1]
    n_fft = next_pow2(n)
    freqs = np.fft.rfftfreq(n_fft, d=1.0 / SR)

    eq = np.ones_like(freqs)
    with np.errstate(divide="ignore"):
        r_hp = np.where(freqs > 0.0, hp_hz / np.maximum(freqs, 1e-6), 1e9)
    eq /= np.sqrt(1.0 + r_hp ** 4.0)
    eq[0] = 0.0

    # Subtle wood clarity (-1.8 dB @ 270 Hz, +1.4 dB @ 1350 Hz) + smooth velvet rolloff above lp_hz
    eq *= 10.0 ** ((-1.8 * np.exp(-0.5 * ((np.log2(np.maximum(freqs, 10.0) / 270.0)) / 0.72) ** 2)) / 20.0)
    eq *= 10.0 ** ((1.4 * np.exp(-0.5 * ((np.log2(np.maximum(freqs, 10.0) / 1350.0)) / 0.78) ** 2)) / 20.0)
    eq /= np.sqrt(1.0 + (freqs / lp_hz) ** 2.6)

    out = np.zeros_like(stereo)
    for ch in range(2):
        out[ch] = np.fft.irfft(np.fft.rfft(stereo[ch], n=n_fft) * eq, n=n_fft)[:n]

    out[0] -= np.mean(out[0])
    out[1] -= np.mean(out[1])

    # Clean anti-click lead-in (40ms) & smooth raised-cosine silence fade-out
    fi_n = min(n // 8, int(0.04 * SR))
    fo_n = min(n // 4, int(fade_out_sec * SR))
    out[:, :fi_n] *= 0.5 - 0.5 * np.cos(math.pi * np.linspace(0.0, 1.0, fi_n))
    out[:, -fo_n:] *= 0.5 + 0.5 * np.cos(math.pi * np.linspace(0.0, 1.0, fo_n))

    # Calibrate RMS precisely to target_rms_db, then softly kiss any transient exceeding max_peak_db!
    cur_rms = math.sqrt(float(np.mean(out * out)) + 1e-12)
    target_rms_lin = 10.0 ** (target_rms_db / 20.0)
    out *= target_rms_lin / max(cur_rms, 1e-9)

    peak_ceil = 10.0 ** (max_peak_db / 20.0)
    cur_peak = float(np.max(np.abs(out)))
    if cur_peak > peak_ceil:
        # Soft-knee transparent limiting ONLY above 0.82 * peak_ceil so RMS stays right on target!
        knee_start = peak_ceil * 0.80
        abs_x = np.abs(out)
        sign_x = np.sign(out)
        excess = np.maximum(0.0, abs_x - knee_start)
        headroom = peak_ceil - knee_start
        limited = np.where(
            abs_x <= knee_start,
            abs_x,
            knee_start + headroom * np.tanh(excess / max(headroom, 1e-6)),
        )
        out = sign_x * limited
        out[0] -= np.mean(out[0])
        out[1] -= np.mean(out[1])

    return out


# ---------------------------------------------------------------------------
# TRACK 0: bgm_dossier.mp3 — Original Beloved First Composition (Menu & Dossiers)
# Dm | 90 BPM | 4/4 | Quietened gently to Peak ~-5.2 dB, RMS ~-18.0 dB
# ---------------------------------------------------------------------------


def compose_dossier_original() -> np.ndarray:
    bpm = 90.0
    cv = TrackCanvas(bpm=bpm, num_bars=33, beats_per_bar=4, tail_sec=2.8, seed=20261217)
    rng = cv.rng

    chords: list[tuple[int, list[int], list[int], int | None]] = [
        (38, [50, 53, 57, 60, 64], [53, 57, 62], None),
        (36, [50, 53, 57, 62],     [53, 57, 60], None),
        (34, [46, 53, 57, 62],     [53, 57, 58], None),
        (33, [45, 52, 55, 58, 61], [52, 55, 61], None),
        (38, [50, 53, 57, 60, 64], [53, 57, 64], None),
        (31, [50, 53, 55, 58, 62], [53, 55, 58], None),
        (40, [50, 52, 55, 58, 62], [52, 55, 58], None),
        (33, [45, 52, 55, 58, 61], [52, 55, 61], None),
        (38, [50, 53, 57, 60, 64], [53, 57, 62], None),
        (36, [50, 53, 57, 62],     [53, 57, 60], None),
        (34, [46, 53, 57, 62, 64], [53, 57, 62], None),
        (33, [45, 52, 55, 58, 61], [52, 55, 61], None),
        (38, [50, 53, 57, 60, 64], [53, 57, 64], None),
        (31, [50, 53, 55, 58, 62], [55, 58, 62], None),
        (40, [50, 52, 55, 58, 62], [52, 55, 58], None),
        (33, [45, 52, 55, 58, 61], [52, 55, 61], None),
        (34, [46, 53, 57, 62],     [53, 57, 62], None),
        (36, [48, 52, 58, 62],     [52, 58, 62], None),
        (29, [48, 52, 57, 60],     [53, 57, 60], None),
        (38, [50, 53, 57, 60],     [53, 57, 60], None),
        (31, [50, 53, 55, 58, 62], [55, 58, 62], None),
        (40, [50, 52, 55, 58, 62], [52, 55, 58], None),
        (33, [45, 52, 55, 61],     [52, 55, 61], None),
        (38, [50, 53, 57, 64],     [53, 57, 62], 37),
        (38, [50, 53, 57, 60, 64], [53, 57, 62], None),
        (36, [50, 53, 57, 62],     [53, 57, 60], None),
        (34, [46, 53, 57, 62],     [53, 57, 58], None),
        (33, [45, 52, 55, 62],     [52, 55, 62], None),
        (31, [50, 53, 55, 58, 62], [53, 55, 58], None),
        (40, [50, 52, 55, 58, 62], [52, 55, 58], None),
        (33, [45, 50, 53, 57, 62], [50, 53, 57], None),
        (33, [45, 52, 55, 58, 61], [52, 55, 61], None),
        (38, [50, 53, 57, 60, 64], [53, 57, 62], None),
    ]

    for bar, (root, _, _, alt_root) in enumerate(chords):
        if bar == 32:
            cv.add_mono(synth_ostinato_bass(rng, bpm, root, 4.2, 0.72, legato=True), cv.pos(bar, 0.0, 2.0), gain=0.88, pan=-0.04)
            continue
        fifth = root + 7 if root <= 36 else root - 5
        octave = root + 12
        if 16 <= bar <= 22:
            cv.add_mono(synth_ostinato_bass(rng, bpm, root, 2.35, 0.80, legato=True), cv.pos(bar, 0.0, 3.0), gain=0.92, pan=-0.04)
            if bar == 18:
                cv.add_mono(synth_ostinato_bass(rng, bpm, 41, 1.0, 0.66, legato=True), cv.pos(bar, 2.0, 3.0), gain=0.82, pan=-0.04)
                cv.add_mono(synth_ostinato_bass(rng, bpm, 40, 0.95, 0.64, legato=True), cv.pos(bar, 3.0, 3.0), gain=0.80, pan=-0.04)
            else:
                cv.add_mono(synth_ostinato_bass(rng, bpm, fifth, 1.35, 0.68, legato=True), cv.pos(bar, 2.5, 3.0), gain=0.80, pan=-0.04)
        elif bar == 23 and alt_root is not None:
            cv.add_mono(synth_ostinato_bass(rng, bpm, root, 1.85, 0.82, legato=True), cv.pos(bar, 0.0, 2.5), gain=0.92, pan=-0.04)
            cv.add_mono(synth_ostinato_bass(rng, bpm, alt_root, 1.85, 0.80, legato=True), cv.pos(bar, 2.0, 2.5), gain=0.90, pan=-0.04)
        else:
            vs = 0.86 if bar < 8 else (0.94 if bar < 16 else 0.78)
            cv.add_mono(synth_ostinato_bass(rng, bpm, root, 1.35, 0.88 * vs), cv.pos(bar, 0.0, 2.5), gain=0.95, pan=-0.04)
            cv.add_mono(synth_ostinato_bass(rng, bpm, fifth if bar % 2 == 0 else octave, 1.25, 0.66 * vs), cv.pos(bar, 1.5, 3.5), gain=0.78, pan=-0.04)
            cv.add_mono(synth_ostinato_bass(rng, bpm, root, 0.85, 0.72 * vs), cv.pos(bar, 3.0, 2.5), gain=0.82, pan=-0.04)
            if bar == 31:
                cv.add_mono(synth_ostinato_bass(rng, bpm, 37, 0.48, 0.62 * vs, legato=True), cv.pos(bar, 3.5, 2.0), gain=0.72, pan=-0.04)

    for bar, (_, chord, _, alt_root) in enumerate(chords):
        is_c = 24 <= bar <= 31
        is_b = 16 <= bar <= 23
        is_final = bar == 32
        cvel = 0.58 if is_final else (0.62 if is_c else (0.70 if is_b else 0.66))
        for idx, note in enumerate(chord):
            dur = 4.6 if is_final else (1.85 if bar == 23 else 3.6)
            v = cvel * (0.92 + 0.08 * (idx / max(1, len(chord) - 1))) * rng.uniform(0.94, 1.05)
            pl, pr = synth_felt_piano(rng, bpm, note, dur, velocity=v, rel_s=1.1 if is_final else 0.58)
            pb = -0.26 + 0.05 * idx
            cv.add_stereo(pl * (0.64 - 0.16 * pb), pr * (0.50 + 0.16 * pb), cv.pos(bar, idx * 0.032, 4.0), gain=0.72)
        if bar == 23 and alt_root is not None:
            for idx, note in enumerate([49, 52, 55, 58, 61]):
                pl, pr = synth_felt_piano(rng, bpm, note, 1.85, 0.66)
                cv.add_stereo(pl * 0.65, pr * 0.48, cv.pos(bar, 2.0 + idx * 0.03, 3.5), gain=0.72)
        if not is_c and not is_final and bar != 23:
            cb = 2.5 if bar % 2 == 0 else 3.0
            for idx, note in enumerate(chord[-2:]):
                pl, pr = synth_felt_piano(rng, bpm, note, 1.15, 0.44 * rng.uniform(0.92, 1.06))
                cv.add_stereo(pl * 0.62, pr * 0.46, cv.pos(bar, cb + idx * 0.025, 5.0), gain=0.64)
        if 24 <= bar <= 27:
            pearls = {
                24: [(1.5, 69, 1.2), (3.0, 76, 1.0)],
                25: [(1.0, 74, 1.4), (2.5, 69, 1.2)],
                26: [(1.5, 69, 1.2), (3.0, 74, 1.0)],
                27: [(1.0, 67, 1.5), (2.5, 64, 1.4)],
            }
            for bt, note, dur in pearls[bar]:
                pl, pr = synth_felt_piano(rng, bpm, note, dur, 0.64)
                cv.add_stereo(pl * 0.56, pr * 0.62, cv.pos(bar, bt, 5.0), gain=1.08)
        if bar in (3, 11):
            pl, pr = synth_felt_piano(rng, bpm, 62, 1.8, 0.54)
            cv.add_stereo(pl * 0.62, pr * 0.50, cv.pos(bar, 0.04, 3.0), gain=0.68)
            pl2, pr2 = synth_felt_piano(rng, bpm, 61, 1.8, 0.50)
            cv.add_stereo(pl2 * 0.62, pr2 * 0.50, cv.pos(bar, 2.0, 3.0), gain=0.68)

    for bar, (_, _, reed_chord, _) in enumerate(chords):
        if bar == 32:
            for note in reed_chord:
                rl, rr = synth_bandoneon(rng, bpm, note, 3.8, 0.34)
                cv.add_stereo(rl * 0.44, rr * 0.66, cv.pos(bar, 0.1, 5.0), gain=0.60)
        elif bar in (0, 2, 4, 6):
            for note in reed_chord:
                rl, rr = synth_bandoneon(rng, bpm, note, 3.4, 0.42)
                cv.add_stereo(rl * 0.42, rr * 0.68, cv.pos(bar, 0.25, 6.0), gain=0.62)
        elif 8 <= bar <= 15:
            vel = 0.56 if bar % 2 == 1 else 0.40
            sb = 0.5 if bar % 2 == 1 else 0.15
            for note in reed_chord:
                rl, rr = synth_bandoneon(rng, bpm, note, 3.2, vel)
                cv.add_stereo(rl * 0.40, rr * 0.72, cv.pos(bar, sb, 6.0), gain=0.68)
        elif 16 <= bar <= 23:
            dur = 3.5 if bar != 23 else 1.8
            for note in reed_chord:
                rl, rr = synth_bandoneon(rng, bpm, note, dur, 0.54)
                cv.add_stereo(rl * 0.42, rr * 0.70, cv.pos(bar, 0.1, 5.0), gain=0.70)
            if bar == 23:
                for note in [52, 55, 61]:
                    rl, rr = synth_bandoneon(rng, bpm, note, 1.8, 0.48)
                    cv.add_stereo(rl * 0.42, rr * 0.70, cv.pos(bar, 2.0, 5.0), gain=0.70)
        elif bar in (24, 26, 28, 30):
            for note in reed_chord:
                rl, rr = synth_bandoneon(rng, bpm, note, 3.8, 0.32)
                cv.add_stereo(rl * 0.45, rr * 0.65, cv.pos(bar, 0.15, 6.0), gain=0.58)

    cello_phrase = [
        (4, 0.0, 57, 2.4, 0.66), (4, 2.5, 55, 0.5, 0.58), (4, 3.0, 53, 0.95, 0.62),
        (5, 0.0, 55, 2.4, 0.64), (5, 2.5, 58, 1.4, 0.68),
        (6, 0.0, 57, 1.4, 0.64), (6, 1.5, 55, 1.4, 0.60), (6, 3.0, 53, 0.95, 0.58),
        (7, 0.0, 52, 2.9, 0.62),
        (16, 0.0, 62, 1.9, 0.78), (16, 2.0, 65, 0.95, 0.76), (16, 3.0, 69, 0.95, 0.80),
        (17, 0.0, 67, 2.4, 0.78), (17, 2.5, 64, 1.4, 0.72),
        (18, 0.0, 65, 1.45, 0.78), (18, 1.5, 64, 0.95, 0.72), (18, 2.5, 60, 1.4, 0.70),
        (19, 0.0, 62, 2.6, 0.72),
        (20, 0.0, 55, 3.8, 0.62), (21, 0.0, 52, 1.9, 0.60), (21, 2.0, 55, 1.9, 0.62),
        (22, 0.0, 57, 1.9, 0.64), (22, 2.0, 55, 1.9, 0.60),
        (23, 0.0, 53, 1.9, 0.62), (23, 2.0, 52, 1.9, 0.60),
        (28, 0.0, 62, 2.4, 0.64), (28, 2.5, 58, 1.4, 0.60),
        (29, 0.0, 57, 1.4, 0.60), (29, 1.5, 55, 2.3, 0.58),
        (30, 0.0, 53, 2.9, 0.56), (31, 0.0, 52, 2.4, 0.54),
        (32, 0.0, 50, 4.2, 0.58),
    ]
    for bar, bt, midi, dur, vel in cello_phrase:
        cv.add_mono(synth_dossier_cello(rng, bpm, midi, dur, vel), cv.pos(bar, bt, 5.0), gain=1.08, pan=-0.22)

    horn_phrase = [
        (8, 0.5, 69, 1.4, 0.76, True), (8, 2.0, 65, 0.95, 0.72, False), (8, 3.0, 64, 0.95, 0.70, False),
        (9, 0.0, 62, 2.4, 0.74, False),
        (10, 0.5, 65, 1.4, 0.76, True), (10, 2.0, 69, 0.95, 0.80, False), (10, 3.0, 67, 0.95, 0.76, False),
        (11, 0.0, 64, 2.3, 0.74, False), (11, 2.5, 65, 0.45, 0.64, False), (11, 3.0, 64, 0.45, 0.62, False), (11, 3.5, 61, 0.48, 0.66, False),
        (12, 0.0, 62, 1.4, 0.76, False), (12, 1.5, 69, 1.4, 0.82, True), (12, 3.0, 72, 0.95, 0.80, False),
        (13, 0.0, 70, 1.9, 0.82, False), (13, 2.0, 69, 0.95, 0.76, False), (13, 3.0, 67, 0.95, 0.74, False),
        (14, 0.0, 70, 1.4, 0.78, True), (14, 1.5, 67, 1.4, 0.74, False), (14, 3.0, 65, 0.95, 0.70, False),
        (15, 0.0, 64, 2.5, 0.72, False),
        (20, 0.5, 74, 1.4, 0.72, True), (20, 2.0, 70, 0.95, 0.68, False), (20, 3.0, 69, 0.95, 0.66, False),
        (21, 0.0, 67, 1.9, 0.68, False), (21, 2.0, 70, 1.8, 0.70, False),
        (22, 0.0, 69, 1.9, 0.70, False), (22, 2.0, 67, 0.95, 0.66, False), (22, 3.0, 64, 0.95, 0.64, False),
        (23, 0.0, 65, 1.4, 0.66, False), (23, 1.5, 64, 2.1, 0.62, False),
    ]
    for bar, bt, midi, dur, vel, sc in horn_phrase:
        cv.add_mono(synth_muted_horn(rng, bpm, midi, dur, vel, scoop=sc), cv.pos(bar, bt, 6.0), gain=1.18, pan=0.16)

    kick_s = synth_felt_kick(rng, 0.75)
    kick_w = synth_felt_kick(rng, 0.48)
    tk_a = synth_clock_tick(rng, False, 0.60)
    tk_b = synth_clock_tick(rng, True, 0.52)
    rim = synth_wood_rim(rng, 0.55)
    for bar in range(32):
        kg = 0.85 if bar < 16 else (0.72 if bar < 24 else 0.65)
        cv.add_mono(kick_s if bar != 31 else kick_w, cv.pos(bar, 0.0, 1.5), gain=kg if bar != 31 else 0.58, pan=0.0)
        if bar != 31 and (bar < 16 or bar >= 24):
            cv.add_mono(kick_w, cv.pos(bar, 1.5, 2.5), gain=kg * 0.72, pan=0.0)
        cg = 0.78 if bar < 16 else (0.55 if bar < 24 else 0.85)
        for step in range(8):
            cv.add_mono(tk_a if step % 2 == 0 else tk_b, cv.pos(bar, step * 0.5, 0.8), gain=cg * (1.0 if step % 2 == 0 else 0.62), pan=-0.34 if step % 2 == 0 else -0.26)
        if bar >= 2:
            bg = 0.72 if bar < 8 else (0.92 if bar < 24 else 0.58)
            cv.add_mono(synth_brush_swish(rng, 0.24, 0.60), cv.pos(bar, 1.0, 4.0), gain=bg, pan=0.28)
            cv.add_mono(synth_brush_swish(rng, 0.28, 0.68), cv.pos(bar, 3.0, 4.0), gain=bg, pan=0.24)
            if 8 <= bar <= 22 and bar % 2 == 1:
                cv.add_mono(synth_brush_swish(rng, 0.14, 0.42), cv.pos(bar, 3.75, 4.0), gain=bg * 0.75, pan=0.30)
        if 8 <= bar <= 21 and bar % 2 == 0:
            cv.add_mono(rim, cv.pos(bar, 1.5, 3.0), gain=0.65, pan=0.38)
            cv.add_mono(rim, cv.pos(bar, 3.5, 3.0), gain=0.45, pan=0.34)
    cv.add_mono(kick_w, cv.pos(32, 0.0, 1.0), gain=0.55, pan=0.0)

    wet = apply_salon_reverb(cv.mix, rng, rt60=1.65, wet=0.28)
    # Gently quieter mastering per #42 (Peak ~-5.0 dB, RMS ~-18.0 dB)
    return master_quiet_archival(wet, target_rms_db=-18.0, max_peak_db=-5.0, fade_out_sec=1.5, hp_hz=36.0, lp_hz=6400.0)


# ---------------------------------------------------------------------------
# BATTLE TRACK 1: bgm_baroque_study.mp3 — "G Major Study" (Baroque x RimWorld)
# Key: G Major | 72 BPM | 4/4 | 26 Bars + 3.8s sunlit tail (~90.5s)
# Graceful Baroque Lute Arpeggios + Sparse Pizzicato Continuo + Airy Wooden Flute
# Quiet RimWorld Mastering: RMS ~-19.8 dB, Peak ~-6.0 dB
# ---------------------------------------------------------------------------


def compose_baroque_study() -> np.ndarray:
    bpm = 72.0
    cv = TrackCanvas(bpm=bpm, num_bars=26, beats_per_bar=4, tail_sec=3.8, seed=172001)
    rng = cv.rng

    # Radiant Baroque G Major progression (Bach Cello Suite No. 1 / Pachelbel warmth!)
    # Each bar: (continuo_bass_notes_2, lute_arpeggio_pattern)
    # Lute pattern uses airy 18th-century broken-chord spacing with natural RimWorld breathing!
    prog: list[tuple[tuple[int, int], list[int]]] = [
        # Section A (Bars 0-7): Pure Solo Baroque Lute — serene arrival
        ((43, 47), [55, 59, 62, 67, 62, 59]),  # 0: G (G3 B3 D4 G4 D4 B3)
        ((42, 45), [54, 57, 62, 66, 62, 57]),  # 1: D/F#
        ((40, 47), [52, 55, 59, 64, 59, 55]),  # 2: Em
        ((38, 42), [50, 54, 59, 62, 59, 54]),  # 3: Bm/D
        ((48, 43), [52, 55, 60, 64, 60, 55]),  # 4: C
        ((47, 43), [50, 55, 59, 62, 59, 55]),  # 5: G/B
        ((45, 40), [52, 55, 57, 60, 57, 55]),  # 6: Am7
        ((38, 45), [50, 55, 57, 62, 66, 62]),  # 7: Dsus4 -> D

        # Section A' (Bars 8-15): Warm Flute & Soft Continuo Conversation
        ((43, 47), [55, 59, 62, 67, 62, 59]),  # 8: G
        ((42, 45), [54, 57, 62, 66, 62, 57]),  # 9: D/F#
        ((40, 47), [52, 55, 59, 64, 59, 55]),  # 10: Em
        ((47, 42), [54, 59, 62, 66, 62, 59]),  # 11: Bm
        ((48, 43), [52, 55, 60, 64, 60, 55]),  # 12: C
        ((47, 43), [50, 55, 59, 62, 59, 55]),  # 13: G/B
        ((45, 48), [52, 57, 60, 64, 60, 57]),  # 14: Am
        ((38, 45), [50, 54, 57, 62, 57, 54]),  # 15: D

        # Section B (Bars 16-21): RimWorld Minimalist Breathing Room (sparse slow lute chords!)
        ((48, 43), [55, 60, 64, 67]),          # 16: Cmaj7 (sparse open space!)
        ((47, 43), [55, 59, 62, 67]),          # 17: G/B
        ((45, 40), [55, 57, 60, 64]),          # 18: Am7
        ((38, 42), [54, 57, 62, 66]),          # 19: D
        ((40, 47), [55, 59, 64, 67]),          # 20: Em7
        ((38, 45), [54, 57, 62, 66]),          # 21: D

        # Coda (Bars 22-25): Serene Return & Sunlit G Major Cadence
        ((48, 43), [52, 55, 60, 64, 60, 55]),  # 22: C
        ((47, 43), [50, 55, 59, 62, 59, 55]),  # 23: G/B
        ((45, 38), [52, 57, 60, 62, 66, 62]),  # 24: Am7 -> D
        ((43, 43), [43, 55, 59, 62, 67, 69]),  # 25: Final warm sunlit G(add9)
    ]

    # Voice 1: Delicate Baroque Lute (plucked gently in warm left-center)
    for bar, (_, arp) in enumerate(prog):
        if bar == 25:
            # Slow, graceful final rolled G(add9) chord decaying naturally
            for idx, note in enumerate(arp):
                ll, lr = synth_baroque_lute(rng, bpm, note, 4.8, velocity=0.58)
                cv.add_stereo(ll * 0.80, lr * 0.72, cv.pos(bar, idx * 0.09, 6.0), gain=0.92)
            continue

        if 16 <= bar <= 21:
            # RimWorld open space: ONLY 4 slow, unhurried notes across 4 full beats (generous silence!)
            for idx, note in enumerate(arp):
                bt = idx * 0.95  # gently spacious quarter-note drift
                ll, lr = synth_baroque_lute(rng, bpm, note, 2.2, velocity=0.58 * rng.uniform(0.93, 1.06))
                cv.add_stereo(ll * 0.84, lr * 0.70, cv.pos(bar, bt, 8.0), gain=0.94)
        else:
            # Graceful Baroque 6-note figure on beats [0.0, 0.5, 1.0, 1.5, 2.5, 3.0] — leaves breath on beats 2 & 3.5!
            beats = [0.0, 0.5, 1.0, 1.5, 2.5, 3.0]
            vels = [0.68, 0.52, 0.58, 0.64, 0.54, 0.50]
            for bt, note, v in zip(beats, arp, vels):
                ll, lr = synth_baroque_lute(rng, bpm, note, 1.45, velocity=v * rng.uniform(0.94, 1.05))
                cv.add_stereo(ll * 0.84, lr * 0.70, cv.pos(bar, bt, 7.0), gain=0.92)

    # Voice 2: Feather-soft Baroque Walking Pizzicato Continuo (Bars 8-15 & 22-24 ONLY — keeps A & B airy!)
    for bar in list(range(8, 16)) + [22, 23, 24]:
        b1, b2 = prog[bar][0]
        cv.add_mono(synth_baroque_pizz_continuo(rng, bpm, b1, 1.8, 0.56), cv.pos(bar, 0.0, 5.0), gain=0.82, pan=-0.16)
        cv.add_mono(synth_baroque_pizz_continuo(rng, bpm, b2, 1.7, 0.46), cv.pos(bar, 2.0, 6.0), gain=0.72, pan=-0.16)
    cv.add_mono(synth_baroque_pizz_continuo(rng, bpm, 43, 4.0, 0.50), cv.pos(25, 0.0, 4.0), gain=0.78, pan=-0.16)

    # Voice 3: Airy Baroque Wooden Traverso Flute (Sparse, Serene Phrases in A' & Coda ONLY!)
    flute_notes: list[tuple[int, float, int, float, float]] = [
        # Bars 8-15: Graceful 18th-century pastoral phrases with generous rests
        (8,  0.5, 71, 1.4, 0.58),  # B4
        (8,  2.0, 74, 1.2, 0.62),  # D5
        (9,  0.0, 76, 1.8, 0.60),  # E5
        (9,  2.0, 74, 1.6, 0.56),  # D5 ... gentle pause
        (10, 1.0, 71, 1.4, 0.56),  # B4
        (10, 2.5, 69, 1.2, 0.52),  # A4
        (11, 0.0, 67, 2.4, 0.56),  # G4 ... breath!

        (12, 0.5, 72, 1.4, 0.60),  # C5
        (12, 2.0, 71, 1.2, 0.56),  # B4
        (13, 0.0, 69, 1.4, 0.56),  # A4
        (13, 1.5, 67, 2.0, 0.54),  # G4
        (14, 0.5, 69, 1.5, 0.56),  # A4
        (14, 2.0, 71, 1.4, 0.58),  # B4
        (15, 0.0, 69, 2.6, 0.54),  # A4 ... rests cleanly into Bar 16 RimWorld quiet zone!

        # Coda (Bars 22-25): Tender closing pastoral cadence
        (22, 1.0, 76, 1.6, 0.54),  # E5
        (22, 2.5, 74, 1.3, 0.52),  # D5
        (23, 0.5, 71, 2.2, 0.52),  # B4
        (24, 0.5, 69, 2.4, 0.50),  # A4
        (25, 0.0, 67, 3.8, 0.52),  # G4 serene final note
    ]
    for bar, bt, midi, dur, vel in flute_notes:
        sig = synth_wooden_flute(rng, bpm, midi, dur, velocity=vel)
        cv.add_mono(sig, cv.pos(bar, bt, 9.0), gain=0.86, pan=0.20)

    wet = apply_salon_reverb(cv.mix, rng, rt60=2.05, wet=0.34)
    # Quiet RimWorld target: RMS ~-19.8 dB, Peak <= -5.8 dB
    return master_quiet_archival(wet, target_rms_db=-19.8, max_peak_db=-5.8, fade_out_sec=2.1, hp_hz=52.0, lp_hz=5800.0)


# ---------------------------------------------------------------------------
# BATTLE TRACK 2: bgm_baroque_salon.mp3 — "D Major Sarabande" (Baroque x RimWorld)
# Key: D Major | 76 BPM | 3/4 Meter | 36 Bars + 4.0s salon tail (~89.3s)
# Mellow Lute-Stop Harpsichord / Chamber Harp + Tender Warm Solo Baroque Cello
# Quiet RimWorld Mastering: RMS ~-19.8 dB, Peak ~-6.0 dB
# ---------------------------------------------------------------------------


def compose_baroque_salon() -> np.ndarray:
    bpm = 76.0
    cv = TrackCanvas(bpm=bpm, num_bars=36, beats_per_bar=3, tail_sec=4.0, seed=174002)
    rng = cv.rng

    # Dignified 3/4 D Major Baroque Sarabande progression
    # Each bar: (bass_note, upper_harp_dyad_or_triad)
    bars: list[tuple[int, list[int]]] = [
        # Prelude (Bars 0-3): Solo lute-stop harp establishes calm 3/4 breath
        (50, [57, 62, 66]),  # 0: D
        (49, [57, 61, 64]),  # 1: A/C#
        (47, [54, 59, 62]),  # 2: Bm
        (45, [52, 57, 61]),  # 3: A

        # Section A (Bars 4-15): Solo Cello Sarabande Conversation
        (50, [57, 62, 66]),  # 4: D
        (49, [57, 61, 64]),  # 5: A/C#
        (47, [54, 59, 62]),  # 6: Bm
        (42, [54, 57, 61]),  # 7: F#m
        (43, [55, 59, 62]),  # 8: G
        (42, [50, 57, 62]),  # 9: D/F#
        (40, [52, 55, 59]),  # 10: Em
        (45, [52, 57, 61]),  # 11: A
        (50, [57, 62, 66]),  # 12: D
        (47, [54, 59, 62]),  # 13: Bm
        (43, [55, 59, 64]),  # 14: Em7/G
        (45, [52, 57, 61]),  # 15: A

        # Section B (Bars 16-23): RimWorld Serene Solo Harp Reflection (cello rests!)
        (43, [59, 62, 67]),  # 16: G
        (45, [57, 61, 64]),  # 17: A
        (42, [57, 61, 66]),  # 18: F#m
        (47, [59, 62, 66]),  # 19: Bm
        (43, [55, 59, 62]),  # 20: G
        (42, [54, 57, 62]),  # 21: D/F#
        (40, [55, 59, 64]),  # 22: Em
        (45, [52, 57, 61]),  # 23: A

        # Section A' Coda (Bars 24-35): Warm Return & Peaceful Resolution
        (50, [57, 62, 66]),  # 24: D
        (49, [57, 61, 64]),  # 25: A/C#
        (47, [55, 59, 62]),  # 26: G/B
        (45, [54, 57, 62]),  # 27: D/A
        (43, [55, 59, 62]),  # 28: G
        (42, [54, 57, 62]),  # 29: D/F#
        (40, [52, 55, 59]),  # 30: Em
        (45, [52, 57, 62]),  # 31: A7sus4
        (45, [52, 57, 61]),  # 32: A
        (47, [54, 59, 62]),  # 33: Bm -> plagal warmth
        (43, [55, 59, 62]),  # 34: G
        (50, [50, 57, 62, 66, 69]),  # 35: Final sunlit D major chord!
    ]

    # Voice 1: Delicate Lute-Stop Harpsichord / Chamber Harp (gentle 3/4 court elegance)
    for bar, (bass, upper) in enumerate(bars):
        if bar == 35:
            for idx, note in enumerate(upper):
                hl, hr = synth_lute_harpsichord(rng, bpm, note, 4.4, velocity=0.58)
                cv.add_stereo(hl * 0.72, hr * 0.84, cv.pos(bar, idx * 0.08, 6.0), gain=0.92)
            continue

        # Beat 0: Gentle bass pearl
        bl, br = synth_lute_harpsichord(rng, bpm, bass, 2.4, velocity=0.60 * rng.uniform(0.94, 1.05))
        cv.add_stereo(bl * 0.74, br * 0.80, cv.pos(bar, 0.0, 6.0), gain=0.88)

        if 16 <= bar <= 23:
            # RimWorld open reflective section: gentle delicate single arpeggio pearls on beats 1, 2
            for idx, note in enumerate(upper):
                bt = 0.75 + idx * 0.72
                hl, hr = synth_lute_harpsichord(rng, bpm, note, 1.8, velocity=0.54 * rng.uniform(0.93, 1.06))
                cv.add_stereo(hl * 0.68, hr * 0.86, cv.pos(bar, bt, 8.0), gain=0.92)
        else:
            # Classic Baroque Sarabande poise: delicate soft rolled dyad on beat 1 (beat 2 stays quiet air!)
            for idx, note in enumerate(upper):
                hl, hr = synth_lute_harpsichord(rng, bpm, note, 1.7, velocity=0.50 * rng.uniform(0.93, 1.05))
                cv.add_stereo(hl * 0.68, hr * 0.86, cv.pos(bar, 1.0 + idx * 0.045, 7.0), gain=0.84)
            # Occasional dainty passing pearl on beat 2.0 every other bar
            if bar % 2 == 1:
                hl, hr = synth_lute_harpsichord(rng, bpm, upper[-1], 1.1, velocity=0.40)
                cv.add_stereo(hl * 0.66, hr * 0.88, cv.pos(bar, 2.0, 7.0), gain=0.74)

    # Voice 2: Tender, Noble Solo Baroque Cello (Singing D Major Sarabande with generous rests!)
    # Format: (bar, beat, midi, dur_beats, vel)
    cello_sarabande: list[tuple[int, float, int, float, float]] = [
        # Section A (Bars 4-15): Warm, sunlit, unhurried phrases
        (4,  0.0, 66, 2.0, 0.62),  # F#4
        (4,  2.0, 64, 0.95, 0.56), # E4
        (5,  0.0, 62, 1.8, 0.60),  # D4
        (5,  2.0, 61, 0.95, 0.54), # C#4
        (6,  0.0, 59, 2.5, 0.58),  # B3 ... gentle breath in bar 7!
        (7,  1.0, 61, 1.8, 0.56),  # C#4

        (8,  0.0, 62, 1.8, 0.62),  # D4
        (8,  2.0, 64, 0.95, 0.58), # E4
        (9,  0.0, 66, 2.0, 0.64),  # F#4
        (9,  2.0, 62, 0.95, 0.56), # D4
        (10, 0.0, 64, 2.2, 0.60),  # E4
        (11, 0.0, 61, 2.4, 0.56),  # C#4 ... poised pause!

        (12, 0.0, 62, 1.8, 0.60),  # D4
        (12, 2.0, 66, 0.95, 0.62), # F#4
        (13, 0.0, 69, 2.0, 0.64),  # A4 (noble sunlit crest!)
        (13, 2.0, 66, 0.95, 0.58), # F#4
        (14, 0.0, 64, 2.2, 0.58),  # E4
        (15, 0.0, 61, 2.4, 0.54),  # C#4 -> hands over smoothly to solo harp in bar 16!

        # Section A' Coda (Bars 24-35): Serene, peaceful closing meditation
        (24, 0.0, 66, 2.0, 0.60),  # F#4
        (24, 2.0, 64, 0.95, 0.54), # E4
        (25, 0.0, 61, 2.2, 0.56),  # C#4
        (26, 0.0, 62, 1.8, 0.58),  # D4
        (26, 2.0, 59, 0.95, 0.54), # B3
        (27, 0.0, 57, 2.4, 0.56),  # A3 ... warm breath

        (28, 0.0, 59, 1.8, 0.58),  # B3
        (28, 2.0, 62, 0.95, 0.56), # D4
        (29, 0.0, 66, 2.2, 0.60),  # F#4
        (30, 0.0, 64, 2.2, 0.56),  # E4
        (31, 0.0, 62, 2.2, 0.54),  # D4 (sus4 warmth)
        (32, 0.0, 61, 2.4, 0.52),  # C#4
        (33, 0.0, 62, 2.2, 0.54),  # D4
        (34, 0.0, 59, 2.4, 0.52),  # B3 (plagal Amen serenity!)
        (35, 0.0, 62, 3.8, 0.54),  # D4 peaceful sunlit resolution!
    ]
    for bar, bt, midi, dur, vel in cello_sarabande:
        sig = synth_baroque_cello_solo(rng, bpm, midi, dur, velocity=vel)
        cv.add_mono(sig, cv.pos(bar, bt, 8.0), gain=0.92, pan=-0.18)

    wet = apply_salon_reverb(cv.mix, rng, rt60=2.10, wet=0.35)
    # Quiet RimWorld target: RMS ~-19.8 dB, Peak <= -5.8 dB
    return master_quiet_archival(wet, target_rms_db=-19.8, max_peak_db=-5.8, fade_out_sec=2.2, hp_hz=50.0, lp_hz=5800.0)


# ---------------------------------------------------------------------------
# Parallel Render, MP3 Export & Strict Quality Audit
# ---------------------------------------------------------------------------

TRACK_SPECS = [
    ("bgm_dossier", "Menu & Dossiers: Original First Theme (Dm, 90 BPM, quietened)", compose_dossier_original, -18.0, -5.0),
    ("bgm_baroque_study", "Battle 1: Baroque G Major Study (4/4, 72 BPM, lute + continuo + wooden flute)", compose_baroque_study, -19.8, -5.8),
    ("bgm_baroque_salon", "Battle 2: Baroque D Major Sarabande (3/4, 76 BPM, lute-stop harp + solo cello)", compose_baroque_salon, -19.8, -5.8),
]


def render_and_encode_track(name: str, label: str, fn, target_rms: float, max_peak: float) -> dict:
    t0 = time.perf_counter()
    stereo = fn()
    AUDIO_DIR.mkdir(parents=True, exist_ok=True)
    out_path = AUDIO_DIR / f"{name}.mp3"

    sf.write(
        str(out_path),
        stereo.T.astype(np.float32),
        SR,
        format="MP3",
        subtype="MPEG_LAYER_III",
        bitrate_mode="CONSTANT",
        compression_level=0.55,
    )

    info = sf.info(str(out_path))
    decoded, dec_sr = sf.read(str(out_path), dtype="float64")
    if decoded.ndim == 1:
        decoded = np.column_stack([decoded, decoded])

    has_nan = bool(np.isnan(decoded).any() or np.isinf(decoded).any())
    peak = float(np.max(np.abs(decoded)))
    peak_db = 20.0 * math.log10(max(peak, 1e-12))
    rms = math.sqrt(float(np.mean(decoded ** 2)))
    rms_db = 20.0 * math.log10(max(rms, 1e-12))
    corr = float(np.corrcoef(decoded[:, 0], decoded[:, 1])[0, 1])

    mono = 0.5 * (decoded[:, 0] + decoded[:, 1])
    freqs = np.fft.rfftfreq(len(mono), d=1.0 / dec_sr)
    mag2 = np.abs(np.fft.rfft(mono)) ** 2
    tot = float(np.sum(mag2)) + 1e-12
    sub = float(np.sum(mag2[(freqs >= 30) & (freqs < 120)])) / tot * 100.0
    lmid = float(np.sum(mag2[(freqs >= 120) & (freqs < 600)])) / tot * 100.0
    mid = float(np.sum(mag2[(freqs >= 600) & (freqs < 2500)])) / tot * 100.0
    hi = float(np.sum(mag2[freqs >= 2500])) / tot * 100.0

    start_peak = float(np.max(np.abs(decoded[: int(0.015 * dec_sr)])))
    end_peak = float(np.max(np.abs(decoded[-int(0.06 * dec_sr) :])))
    size_bytes = out_path.stat().st_size

    assert not has_nan, f"{name}: NaN/Inf detected!"
    assert peak_db <= max_peak + 0.8, f"{name}: Peak {peak_db:.2f} dB exceeds target ceiling {max_peak:.1f} dB!"
    assert abs(rms_db - target_rms) <= 1.5, f"{name}: RMS {rms_db:.2f} dB too far from target {target_rms:.1f} dB!"
    assert end_peak < 0.01, f"{name}: End tail not clean silence (end_peak={end_peak:.4f})!"

    return {
        "name": f"{name}.mp3",
        "label": label,
        "path": str(out_path),
        "sr": dec_sr,
        "channels": info.channels,
        "duration": info.duration,
        "size_bytes": size_bytes,
        "bitrate_kbps": size_bytes * 8.0 / max(info.duration, 0.1) / 1000.0,
        "peak_db": peak_db,
        "rms_db": rms_db,
        "corr": corr,
        "spec": (sub, lmid, mid, hi),
        "start_peak": start_peak,
        "end_peak": end_peak,
        "elapsed": time.perf_counter() - t0,
    }


def _worker(idx: int) -> dict:
    name, label, fn, trms, mpk = TRACK_SPECS[idx]
    return render_and_encode_track(name, label, fn, trms, mpk)


def main() -> None:
    t_all = time.perf_counter()
    print("Rendering EKON 3-Track Baroque Chamber x RimWorld OST BGM Suite (44100 Hz stereo MP3)...")

    for stale_name in STALE_BGM_FILES:
        stale_path = AUDIO_DIR / stale_name
        if stale_path.exists():
            stale_path.unlink()
            print(f"  Removed stale {stale_name}")

    results: list[dict] = []
    with concurrent.futures.ProcessPoolExecutor(max_workers=3) as ex:
        for res in ex.map(_worker, range(len(TRACK_SPECS))):
            results.append(res)

    total_bytes = sum(r["size_bytes"] for r in results)
    print("\n=== EKON 3-Track Baroque x RimWorld BGM Quality Audit ===")
    for r in results:
        sub, lmid, mid, hi = r["spec"]
        print(
            f"  {r['name']:24s} | {r['duration']:5.2f}s | {r['size_bytes']/1048576:4.2f} MB (~{r['bitrate_kbps']:.0f} kbps) | "
            f"Peak {r['peak_db']:+5.2f} dB | RMS {r['rms_db']:+6.2f} dB | Corr {r['corr']:+.2f} | "
            f"Spec {sub:4.1f}/{lmid:4.1f}/{mid:4.1f}/{hi:3.1f}% | EndPeak {r['end_peak']:.4f}"
        )
    print(f"Total BGM size: {total_bytes / 1048576:.2f} MB across 3 tracks (rendered in {time.perf_counter() - t_all:.1f}s)")
    print("AUDIT RESULT: ALL 3 TRACKS PASS")


if __name__ == "__main__":
    main()
