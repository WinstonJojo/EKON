#!/usr/bin/env python3
"""
Offline KARDS-Style Thematic Audio Synthesizer (100% Pure Python Stdlib).

Generates 7 rich, layered, vintage-archival short .wav clips (16000 Hz, 16-bit mono,
0.9-1.5s each, total < 350 KB) into game/public/assets/audio/:
  - theme_atm_freeze.wav     (1.1s) ATM rejection beep + rolling shutter clatter & slam
  - theme_crowd_protest.wav  (1.4s) Cacerolazo pot-banging + street crowd chant swell
  - theme_radio_speech.wav   (1.4s) 1980s/90s AM radio crackle + formant oratorical cadence
  - theme_printing_press.wav (1.3s) Heavy rotary printing press chug + crisp banknote flutter
  - theme_vault_lock.wav     (1.0s) Combination tumbler clicks + hydraulic vault bolt slam
  - theme_bell_default.wav   (1.2s) Solemn brass stock-exchange bell + iron chain rattle
  - theme_mist_whisper.wav   (1.0s) Ominous sub-wind whoosh + swirling burnt paper scraps

Zero external dependencies: uses only wave, math, struct, random, pathlib.
"""

from __future__ import annotations

import math
import random
import struct
import wave
from pathlib import Path

SR = 16000
GAME_ROOT = Path(__file__).resolve().parents[1]
AUDIO_OUT_DIR = GAME_ROOT / "public" / "assets" / "audio"


# ---------------------------------------------------------------------------
# Pure-Python DSP Primitives (Biquad Filters, Room Reverb, Envelope, Mastering)
# ---------------------------------------------------------------------------


def biquad_filter(samples: list[float], mode: str, freq: float, q: float = 0.707) -> list[float]:
    """2nd-order RBJ biquad filter: 'lowpass', 'highpass', 'bandpass'."""
    freq = max(20.0, min(SR * 0.46, freq))
    w0 = 2.0 * math.pi * freq / SR
    cw = math.cos(w0)
    sw = math.sin(w0)
    alpha = sw / (2.0 * max(0.1, q))

    if mode == "lowpass":
        b0 = (1.0 - cw) * 0.5
        b1 = 1.0 - cw
        b2 = (1.0 - cw) * 0.5
    elif mode == "highpass":
        b0 = (1.0 + cw) * 0.5
        b1 = -(1.0 + cw)
        b2 = (1.0 + cw) * 0.5
    elif mode == "bandpass":
        b0 = alpha
        b1 = 0.0
        b2 = -alpha
    else:
        raise ValueError(f"Unknown biquad mode: {mode}")

    a0 = 1.0 + alpha
    a1 = -2.0 * cw
    a2 = 1.0 - alpha

    nb0, nb1, nb2 = b0 / a0, b1 / a0, b2 / a0
    na1, na2 = a1 / a0, a2 / a0

    out = [0.0] * len(samples)
    x1 = x2 = y1 = y2 = 0.0
    for i, x0 in enumerate(samples):
        y0 = nb0 * x0 + nb1 * x1 + nb2 * x2 - na1 * y1 - na2 * y2
        out[i] = y0
        x2, x1 = x1, x0
        y2, y1 = y1, y0
    return out


def simple_reverb(samples: list[float], wet: float = 0.24, decay: float = 0.42) -> list[float]:
    """Compact 3-comb Schroeder room/hall reverb."""
    n = len(samples)
    delays = (int(SR * 0.0297), int(SR * 0.0371), int(SR * 0.0437))
    acc = [0.0] * n
    for idx, d in enumerate(delays):
        g = decay * (0.96 - 0.06 * idx)
        buf = [0.0] * n
        lp = 0.0
        for i in range(n):
            prev = buf[i - d] if i >= d else 0.0
            lp = 0.65 * prev + 0.35 * lp
            val = samples[i] + g * lp
            buf[i] = val
            acc[i] += val
    inv = 1.0 / len(delays)
    return [(1.0 - wet) * samples[i] + wet * acc[i] * inv for i in range(n)]


def mix_into(dst: list[float], src: list[float], start_sec: float, gain: float = 1.0) -> None:
    offset = int(start_sec * SR)
    n_dst = len(dst)
    for i, v in enumerate(src):
        idx = offset + i
        if 0 <= idx < n_dst:
            dst[idx] += v * gain


def exp_env(t: float, attack: float, decay_tau: float) -> float:
    if t < 0.0:
        return 0.0
    if attack > 0.0 and t < attack:
        return t / attack
    return math.exp(-(t - attack) / max(1e-4, decay_tau))


def master_and_write_wav(path: Path, samples: list[float], peak_db: float = -1.5) -> int:
    """DC-block, band-limit, gentle vintage saturation, fade edges, peak-normalize, save 16-bit mono WAV."""
    n = len(samples)
    # Remove DC offset + band-limit to clean archival bandwidth (60 Hz - 6800 Hz)
    s = biquad_filter(samples, "highpass", 60.0, 0.707)
    s = biquad_filter(s, "lowpass", 6800.0, 0.707)

    # Gentle soft-clipping for warm analog cohesion
    peak_pre = max((abs(v) for v in s), default=1e-6)
    if peak_pre > 1e-6:
        scale_pre = 1.18 / peak_pre
        s = [math.tanh(v * scale_pre) for v in s]

    # Smooth fade-in (10ms) and fade-out (35ms) to guarantee zero clicks
    fi = min(int(SR * 0.010), n // 4)
    fo = min(int(SR * 0.035), n // 3)
    for i in range(fi):
        s[i] *= i / max(1, fi)
    for i in range(fo):
        s[n - 1 - i] *= i / max(1, fo)

    peak = max((abs(v) for v in s), default=1e-6)
    target = 10.0 ** (peak_db / 20.0)
    norm = target / max(peak, 1e-6)

    pcm = bytearray(n * 2)
    for i, v in enumerate(s):
        iv = max(-32767, min(32767, int(round(v * norm * 32767.0))))
        struct.pack_into("<h", pcm, i * 2, iv)

    path.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes(bytes(pcm))
    return path.stat().st_size


# ---------------------------------------------------------------------------
# 1. theme_atm_freeze.wav (1.1s): ATM rejection beep -> rolling shutter slam
# ---------------------------------------------------------------------------


def gen_atm_freeze() -> list[float]:
    rng = random.Random(200101)
    dur = 1.10
    n = int(SR * dur)
    out = [0.0] * n

    # Dual electronic ATM rejection beep: 1850Hz (0.02..0.13) -> 920Hz (0.16..0.30)
    for start, length, f0 in ((0.02, 0.105, 1850.0), (0.155, 0.140, 920.0)):
        seg_n = int(SR * length)
        seg = [0.0] * seg_n
        for i in range(seg_n):
            t = i / SR
            # Crisp electronic buzzer (fundamental + mild 3rd/5th harmonics)
            w = 2.0 * math.pi * f0 * t
            val = 0.72 * math.sin(w) + 0.18 * math.sin(3 * w) + 0.06 * math.sin(5 * w)
            env = min(1.0, t / 0.004) * min(1.0, (length - t) / 0.008)
            seg[i] = val * env
        mix_into(out, seg, start, 0.58)

    # Corrugated steel rolling-shutter descending rattle (0.28..0.82)
    t_slat = 0.28
    dt = 0.052
    slat_idx = 0
    while t_slat < 0.81:
        slat_n = int(SR * 0.055)
        raw = [rng.uniform(-1.0, 1.0) * exp_env(i / SR, 0.001, 0.014) for i in range(slat_n)]
        metal = biquad_filter(raw, "bandpass", 1450.0 + (slat_idx % 3) * 320.0, 3.2)
        for i in range(slat_n):
            ti = i / SR
            metal[i] += 0.32 * math.sin(2.0 * math.pi * (290.0 + (slat_idx % 4) * 35.0) * ti) * math.exp(-ti / 0.018)
        mix_into(out, metal, t_slat, 0.52 + 0.03 * slat_idx)
        t_slat += dt
        dt = max(0.028, dt * 0.94)
        slat_idx += 1

    # Heavy steel shutter bottom SLAM + concrete echo (0.82..1.10)
    slam_n = int(SR * 0.28)
    slam_noise = [rng.uniform(-1.0, 1.0) * exp_env(i / SR, 0.001, 0.045) for i in range(slam_n)]
    slam_band = biquad_filter(slam_noise, "bandpass", 780.0, 1.4)
    slam = [0.0] * slam_n
    for i in range(slam_n):
        ti = i / SR
        sub_f = 108.0 * math.exp(-ti * 14.0) + 42.0
        sub = math.sin(2.0 * math.pi * sub_f * ti) * math.exp(-ti / 0.085)
        clang = (
            math.sin(2.0 * math.pi * 246.0 * ti) * 0.45
            + math.sin(2.0 * math.pi * 538.0 * ti) * 0.28
            + math.sin(2.0 * math.pi * 1190.0 * ti) * 0.16
        ) * math.exp(-ti / 0.065)
        slam[i] = 1.05 * sub + 0.55 * clang + 0.65 * slam_band[i]
    mix_into(out, slam, 0.82, 1.0)

    return simple_reverb(out, wet=0.22, decay=0.40)


# ---------------------------------------------------------------------------
# 2. theme_crowd_protest.wav (1.4s): Cacerolazo pot-banging + street crowd chant
# ---------------------------------------------------------------------------


def gen_crowd_protest() -> list[float]:
    rng = random.Random(200112)
    dur = 1.40
    n = int(SR * dur)
    out = [0.0] * n

    # Distant street crowd chant bed (multi-formant filtered noise with rhythmic chant swells)
    noise_bed = [rng.uniform(-1.0, 1.0) for _ in range(n)]
    f1 = biquad_filter(noise_bed, "bandpass", 410.0, 4.2)
    f2 = biquad_filter(noise_bed, "bandpass", 820.0, 4.8)
    f3 = biquad_filter(noise_bed, "bandpass", 1520.0, 5.0)
    # Add layered low collective voice buzz (multiple detuned crowd voices)
    for i in range(n):
        t = i / SR
        swell = math.sin(math.pi * t / dur) ** 0.75
        chant_pulse = 0.68 + 0.32 * math.sin(2.0 * math.pi * 2.15 * t - 0.4)
        voices = (
            0.22 * math.sin(2.0 * math.pi * (148.0 + 4.0 * math.sin(5.1 * t)) * t)
            + 0.18 * math.sin(2.0 * math.pi * (173.0 + 5.0 * math.sin(3.7 * t)) * t)
            + 0.14 * math.sin(2.0 * math.pi * (211.0 + 6.0 * math.sin(4.3 * t)) * t)
        )
        out[i] += swell * chant_pulse * (0.90 * f1[i] + 0.72 * f2[i] + 0.38 * f3[i] + 0.20 * voices)

    # Syncopated metallic pot-banging ("cacerolazo") strikes!
    strikes = [
        (0.07, 1.00, 1.00),
        (0.26, 0.82, 1.12),
        (0.42, 0.95, 0.94),
        (0.64, 1.05, 1.04),
        (0.83, 0.88, 1.15),
        (0.99, 0.96, 0.97),
        (1.17, 0.78, 1.08),
    ]
    modes = [(620.0, 1.0, 0.085), (1145.0, 0.72, 0.068), (1880.0, 0.55, 0.052), (2840.0, 0.36, 0.036), (4020.0, 0.22, 0.022)]
    for t0, amp, pitch_mul in strikes:
        seg_n = int(SR * 0.22)
        hit = [0.0] * seg_n
        click = [rng.uniform(-1.0, 1.0) * math.exp(-(i / SR) / 0.005) for i in range(seg_n)]
        click_bp = biquad_filter(click, "bandpass", 2500.0 * pitch_mul, 1.8)
        for i in range(seg_n):
            ti = i / SR
            v = 0.55 * click_bp[i]
            for mf, mg, mtau in modes:
                v += mg * math.sin(2.0 * math.pi * mf * pitch_mul * ti) * math.exp(-ti / mtau)
            hit[i] = v
        mix_into(out, hit, t0, 0.42 * amp)

    return simple_reverb(out, wet=0.30, decay=0.46)


# ---------------------------------------------------------------------------
# 3. theme_radio_speech.wav (1.4s): 1980s/90s AM radio crackle + speech cadence
# ---------------------------------------------------------------------------


def gen_radio_speech() -> list[float]:
    rng = random.Random(198506)
    dur = 1.40
    n = int(SR * dur)

    # 1) Glottal oratorical voice source across 5 emphatic syllables
    syllables = [
        # (start, end, f0_start, f0_end, F1, F2, F3)
        (0.08, 0.24, 142.0, 178.0, 680.0, 1220.0, 2550.0),  # "A-"
        (0.27, 0.41, 168.0, 148.0, 480.0, 1880.0, 2650.0),  # "-e"
        (0.44, 0.64, 155.0, 194.0, 720.0, 1340.0, 2600.0),  # "-DA!"
        (0.76, 0.96, 174.0, 152.0, 520.0, 1080.0, 2480.0),  # "O-"
        (0.99, 1.24, 162.0, 118.0, 640.0, 1480.0, 2580.0),  # "-RA!"
    ]

    speech = [0.0] * n
    for s0, s1, f0a, f0b, fm1, fm2, fm3 in syllables:
        seg_n = int((s1 - s0) * SR)
        exc = [0.0] * seg_n
        phase = 0.0
        for i in range(seg_n):
            u = i / max(1, seg_n - 1)
            f0 = f0a + (f0b - f0a) * u + 3.0 * math.sin(2.0 * math.pi * 6.0 * (i / SR))
            phase += f0 / SR
            if phase >= 1.0:
                phase -= 1.0
            # Sawtooth-like rich glottal harmonic pulse
            glottal = (2.0 * phase - 1.0) * 0.7 + 0.3 * math.sin(2.0 * math.pi * phase)
            # Crisp syllabic attack & decay envelope
            env = math.sin(math.pi * u) ** 0.55
            # Add tiny consonant breath at onset
            breath = rng.uniform(-0.22, 0.22) * math.exp(-u * 10.0)
            exc[i] = (glottal + breath) * env

        b1 = biquad_filter(exc, "bandpass", fm1, 6.5)
        b2 = biquad_filter(exc, "bandpass", fm2, 8.0)
        b3 = biquad_filter(exc, "bandpass", fm3, 9.0)
        seg = [1.2 * b1[i] + 0.85 * b2[i] + 0.40 * b3[i] for i in range(seg_n)]
        mix_into(speech, seg, s0, 1.15)

    # Subtle hall reverb on the speech before AM broadcast transmission
    speech = simple_reverb(speech, wet=0.28, decay=0.45)

    # 2) AM radio crackle, static hiss, brief tuning whistle, and 50Hz Argentine mains hum
    radio = [0.0] * n
    hiss = biquad_filter([rng.uniform(-1.0, 1.0) for _ in range(n)], "bandpass", 1900.0, 1.1)
    for i in range(n):
        t = i / SR
        crackle = rng.uniform(-0.85, 0.85) if rng.random() < 0.0085 else 0.0
        hum = 0.025 * math.sin(2.0 * math.pi * 50.0 * t) + 0.015 * math.sin(2.0 * math.pi * 150.0 * t)
        # Brief initial AM carrier chirp (0.00..0.09s)
        chirp = 0.0
        if t < 0.09:
            chirp = 0.14 * math.sin(2.0 * math.pi * (1150.0 + 480.0 * (1.0 - t / 0.09)) * t) * (1.0 - t / 0.09)
        radio[i] = speech[i] + 0.11 * hiss[i] + 0.22 * crackle + hum + chirp

    # Authentic narrow AM radio passband (380 Hz - 3100 Hz)
    radio = biquad_filter(radio, "highpass", 380.0, 0.85)
    radio = biquad_filter(radio, "lowpass", 3100.0, 0.85)
    return radio


# ---------------------------------------------------------------------------
# 4. theme_printing_press.wav (1.3s): Rotary press chug + paper-sheet flutter
# ---------------------------------------------------------------------------


def gen_printing_press() -> list[float]:
    rng = random.Random(198907)
    dur = 1.30
    n = int(SR * dur)
    out = [0.0] * n

    # 5 heavy rotary cylinder press cycles (industrial mechanical chug-CLACK-hiss)
    cycle_times = [0.04, 0.29, 0.54, 0.79, 1.04]
    for idx, t0 in enumerate(cycle_times):
        seg_n = int(SR * 0.24)
        raw_n = [rng.uniform(-1.0, 1.0) for _ in range(seg_n)]
        steam = biquad_filter(raw_n, "bandpass", 1750.0, 2.2)
        clack = biquad_filter(raw_n, "bandpass", 920.0, 3.0)
        seg = [0.0] * seg_n
        for i in range(seg_n):
            ti = i / SR
            # Low heavy iron roller thump
            thump = math.sin(2.0 * math.pi * (88.0 + 25.0 * math.exp(-ti * 18.0)) * ti) * exp_env(ti, 0.004, 0.065)
            # Mechanical cam ratchet clack at +0.07s
            ratchet = clack[i] * exp_env(ti - 0.068, 0.002, 0.018)
            # Pneumatic ink roller sweep across cycle
            roller = steam[i] * math.sin(math.pi * min(1.0, ti / 0.21)) * 0.34
            seg[i] = 0.85 * thump + 0.65 * ratchet + roller
        mix_into(out, seg, t0, 0.86 if idx < 4 else 0.72)

    # Rapid crisp banknote paper-sheet flutter layered throughout (16 sheets!)
    for k in range(16):
        t0 = 0.10 + k * 0.071 + rng.uniform(-0.008, 0.008)
        seg_n = int(SR * 0.045)
        raw = [rng.uniform(-1.0, 1.0) * exp_env(i / SR, 0.003, 0.011) for i in range(seg_n)]
        paper = biquad_filter(raw, "bandpass", 3100.0 + (k % 4) * 420.0, 1.8)
        mix_into(out, paper, t0, 0.46)

    return simple_reverb(out, wet=0.18, decay=0.35)


# ---------------------------------------------------------------------------
# 5. theme_vault_lock.wav (1.0s): Tumbler clicks -> hydraulic bolt slam
# ---------------------------------------------------------------------------


def gen_vault_lock() -> list[float]:
    rng = random.Random(199104)
    dur = 1.00
    n = int(SR * dur)
    out = [0.0] * n

    # 5 crisp precision brass/steel combination tumbler clicks (0.04..0.34s)
    for k, t0 in enumerate((0.04, 0.11, 0.185, 0.265, 0.345)):
        seg_n = int(SR * 0.040)
        raw = [rng.uniform(-1.0, 1.0) * math.exp(-(i / SR) / 0.0045) for i in range(seg_n)]
        c1 = biquad_filter(raw, "bandpass", 2550.0 + k * 140.0, 6.0)
        c2 = biquad_filter(raw, "bandpass", 4400.0 - k * 110.0, 5.5)
        seg = [0.75 * c1[i] + 0.45 * c2[i] for i in range(seg_n)]
        mix_into(out, seg, t0, 0.72 + 0.05 * k)

    # Hydraulic steel bolt slide (0.39..0.55s)
    slide_n = int(SR * 0.17)
    slide_raw = [rng.uniform(-1.0, 1.0) * math.sin(math.pi * i / slide_n) for i in range(slide_n)]
    slide = biquad_filter(slide_raw, "bandpass", 620.0, 2.5)
    mix_into(out, slide, 0.39, 0.42)

    # Massive steel vault bolt SLAM & bank-vault metallic ring (0.54..1.00s)
    slam_n = int(SR * 0.46)
    slam_raw = [rng.uniform(-1.0, 1.0) * exp_env(i / SR, 0.001, 0.028) for i in range(slam_n)]
    slam_metal = biquad_filter(slam_raw, "bandpass", 1350.0, 2.0)
    slam = [0.0] * slam_n
    ring_modes = [(298.0, 0.45, 0.19), (664.0, 0.34, 0.15), (1120.0, 0.24, 0.11), (1845.0, 0.16, 0.075)]
    for i in range(slam_n):
        ti = i / SR
        sub = math.sin(2.0 * math.pi * (84.0 * math.exp(-ti * 10.0) + 46.0) * ti) * math.exp(-ti / 0.12)
        ring = sum(g * math.sin(2.0 * math.pi * f * ti) * math.exp(-ti / tau) for f, g, tau in ring_modes)
        slam[i] = 1.15 * sub + 0.62 * ring + 0.55 * slam_metal[i]
    mix_into(out, slam, 0.54, 1.0)

    return simple_reverb(out, wet=0.28, decay=0.50)


# ---------------------------------------------------------------------------
# 6. theme_bell_default.wav (1.2s): Solemn stock-exchange bell + iron chains
# ---------------------------------------------------------------------------


def gen_bell_default() -> list[float]:
    rng = random.Random(200123)
    dur = 1.20
    n = int(SR * dur)
    out = [0.0] * n

    # Solemn brass bell strike at t=0.02s (classic minor-third bell partial structure!)
    f0 = 392.0  # G4 solemn bronze exchange bell
    partials = [
        (0.50, 0.48, 0.92),  # Hum tone (octave below)
        (1.00, 1.00, 0.72),  # Prime
        (1.19, 0.65, 0.56),  # Minor third (solemn gravity!)
        (1.50, 0.42, 0.44),  # Fifth
        (2.00, 0.54, 0.38),  # Nominal octave
        (2.51, 0.28, 0.25),  # Super-partial
        (3.01, 0.22, 0.19),  # Twelfth
        (4.18, 0.14, 0.12),  # Shimmer rim
    ]
    bell_n = int(SR * 1.16)
    clapper = biquad_filter(
        [rng.uniform(-1.0, 1.0) * math.exp(-(i / SR) / 0.006) for i in range(bell_n)],
        "bandpass",
        2200.0,
        2.4,
    )
    bell = [0.0] * bell_n
    for i in range(bell_n):
        ti = i / SR
        v = 0.65 * clapper[i]
        for ratio, amp, tau in partials:
            # Tiny 1.4Hz bronze beating on prime/nominal
            beat = 1.0 + 0.08 * math.sin(2.0 * math.pi * 1.7 * ti)
            v += amp * beat * math.sin(2.0 * math.pi * f0 * ratio * ti) * math.exp(-ti / tau)
        bell[i] = v
    mix_into(out, bell, 0.02, 0.72)

    # Heavy iron chain rattle cascading across congress gates (0.16..0.96s)
    chain_times = [0.18, 0.25, 0.31, 0.39, 0.45, 0.52, 0.58, 0.67, 0.74, 0.83, 0.91]
    for idx, t0 in enumerate(chain_times):
        seg_n = int(SR * 0.075)
        raw = [rng.uniform(-1.0, 1.0) * exp_env(i / SR, 0.001, 0.015) for i in range(seg_n)]
        link = biquad_filter(raw, "bandpass", 1900.0 + (idx % 4) * 520.0, 4.5)
        for i in range(seg_n):
            ti = i / SR
            link[i] += 0.25 * math.sin(2.0 * math.pi * (1420.0 + (idx % 3) * 310.0) * ti) * math.exp(-ti / 0.022)
        mix_into(out, link, t0, 0.40 * (0.75 + 0.25 * math.sin(idx)))

    return simple_reverb(out, wet=0.32, decay=0.52)


# ---------------------------------------------------------------------------
# 7. theme_mist_whisper.wav (1.0s): Ominous sub-wind whoosh + fluttering paper
# ---------------------------------------------------------------------------


def gen_mist_whisper() -> list[float]:
    rng = random.Random(197600)
    dur = 1.00
    n = int(SR * dur)
    out = [0.0] * n

    # Ominous swirling dark wind whoosh (layered band-passed sweeps + dark minor-second sub drone)
    raw_wind = [rng.uniform(-1.0, 1.0) for _ in range(n)]
    low_wind = biquad_filter(raw_wind, "bandpass", 240.0, 2.6)
    mid_wind = biquad_filter(raw_wind, "bandpass", 620.0, 3.2)
    air_whisper = biquad_filter(raw_wind, "bandpass", 1680.0, 4.5)

    for i in range(n):
        t = i / SR
        u = t / dur
        # Rising then sweeping dark crescendo
        arch = math.sin(math.pi * u) ** 1.15
        sweep = math.sin(math.pi * max(0.0, min(1.0, (u - 0.12) / 0.72))) ** 1.4
        # Dark minor-second bowed mist undertone (92Hz + 97.5Hz -> sinister slow beating)
        drone = 0.28 * (math.sin(2.0 * math.pi * 92.0 * t) + math.sin(2.0 * math.pi * 97.5 * t)) * arch
        out[i] += drone + 0.92 * arch * low_wind[i] + 0.76 * sweep * mid_wind[i] + 0.40 * sweep * air_whisper[i]

    # Swirling torn/burnt paper banknote scraps fluttering past (9 light airy bursts)
    for k in range(9):
        t0 = 0.14 + k * 0.078 + rng.uniform(-0.015, 0.015)
        seg_n = int(SR * 0.060)
        raw = [rng.uniform(-1.0, 1.0) * math.sin(math.pi * i / seg_n) ** 1.5 for i in range(seg_n)]
        scrap = biquad_filter(raw, "bandpass", 2400.0 + (k % 3) * 700.0, 2.6)
        mix_into(out, scrap, t0, 0.36)

    return simple_reverb(out, wet=0.34, decay=0.52)


def main() -> None:
    clips = [
        ("theme_atm_freeze.wav", gen_atm_freeze),
        ("theme_crowd_protest.wav", gen_crowd_protest),
        ("theme_radio_speech.wav", gen_radio_speech),
        ("theme_printing_press.wav", gen_printing_press),
        ("theme_vault_lock.wav", gen_vault_lock),
        ("theme_bell_default.wav", gen_bell_default),
        ("theme_mist_whisper.wav", gen_mist_whisper),
    ]

    total_bytes = 0
    for filename, fn in clips:
        samples = fn()
        out_path = AUDIO_OUT_DIR / filename
        size = master_and_write_wav(out_path, samples)
        total_bytes += size
        print(f"[audio] {filename:26s} {len(samples)/SR:4.2f}s  {size/1024:6.1f} KB")

    print(f"[done] Generated {len(clips)} WAV clips -> {AUDIO_OUT_DIR} (total {total_bytes/1024:.1f} KB)")
    if total_bytes > 350 * 1024:
        raise RuntimeError(f"Audio bundle exceeded 350 KB limit: {total_bytes} bytes")


if __name__ == "__main__":
    main()
