#!/usr/bin/env python3
"""
EKON Crisp Mechanical-Ratchet & Miniature Physical Foley SFX Master (44.1 kHz, 16-bit PCM)
==========================================================================================
Rebuilds muffled / sandpaper-noisy SFX into ultra-crisp, dry (< 3 ms attack transient),
Balatro x Inscryption-grade tactile mechanical clockwork + antique brass harmonic feedback,
plus bespoke miniature physical Foley for CT Candle, FS Vault, and RO Factory inspection.

Outputs into game/public/assets/audio/:
  - sfx_hover.wav          (0.095s) Vintage walnut fingertip touch + felt-lined card breath (320-2100 Hz, soft 3-6ms attack)
  - sfx_card_hover.wav     (0.135s) Real recorded card-slide friction, reshaped into a warm "sha-sha" hand-switch rustle
  - sfx_ui_click_soft.wav  (0.095s) Warm wooden key press for ordinary buttons
  - sfx_ui_toggle_soft.wav (0.105s) Same key with a second, slightly brighter detent for tabs / switches
  - sfx_forbidden_buzz.wav (0.19s)  Short low damped double-pulse "not allowed" buzz (95-240 Hz, no square-wave edge)
  - sfx_land_heavy.wav     (0.34s)  Building-weight tabletop thud + low rubble dust (institutions / regimes)
  - sfx_paper_settle.wav   (0.20s)  Light policy sheet flexing and settling onto the ledger
  - sfx_gold_clink.wav     (0.42s)  Two-stage brass-steel shield clasp lock + crystalline fifth resonance
  - sfx_card_dissolve.wav  (0.46s)  Mechanical cancellation clamp + cascading crisp paper-strip shear + brass chime
  - sfx_paper_burn.wav     (0.40s)  Dry crisp parchment fracture + discrete micro-spark pops + clean harmonic tail
  - sfx_ash_wind.wav       (0.36s)  Crisp brass latch release + ascending crystalline micro-clicks + bright chime
  - sfx_stat_deduct.wav    (0.32s)  Reverse-ratchet tooth slip + weighty cast-iron detent dead-stop + minor drop
  - sfx_wax_crack.wav      (0.28s)  Instant (<2ms) dry brittle wax-seal snap + crisp micro-splinters
  - sfx_statue_ct.wav      (0.68s)  CT Candle inspection: match-strike ignition puff + brass ruler harmonic ping
  - sfx_statue_fs.wav      (0.72s)  FS Vault inspection: 3 brass tumbler ratchet clicks + solid 999.9 bullion clink
  - sfx_statue_ro.wav      (0.74s)  RO Factory inspection: 4 flywheel wind-up clicks + crisp brass steam valve chirp
  - sfx_dealer_motor.wav   (2.10s)  Automatic dealer: relay, geared motor running up, then an even hum that loops from 0.60 to 2.10 s
  - sfx_dealer_shot.wav    (0.30s)  Automatic dealer: solenoid, rubber rollers grabbing a card, the card leaving
  - sfx_dealer_tick.wav    (0.085s) Automatic dealer: heavy pawl dropping onto the next tooth as the head turns
  - sfx_palm_slam.wav      (0.42s)  Gloved palm coming down on a card: table thud, leather slap, loose things rattling
"""

from __future__ import annotations

import argparse
import math
import wave
from pathlib import Path
from typing import Iterable, Tuple

import numpy as np

SR = 44100
OUT_DIR = Path(__file__).resolve().parents[1] / "public" / "assets" / "audio"


def spectral_filter(
    x: np.ndarray,
    hp_hz: float | None = None,
    lp_hz: float | None = None,
    bp_hz: float | None = None,
    bp_q: float = 1.5,
    order: int = 4,
) -> np.ndarray:
    n = len(x)
    if n == 0:
        return x
    n_fft = 1 << int(math.ceil(math.log2(max(64, n + 1024))))
    spec = np.fft.rfft(x.astype(np.float64), n=n_fft)
    freqs = np.fft.rfftfreq(n_fft, d=1.0 / SR)
    H = np.ones_like(freqs)

    if hp_hz is not None and hp_hz > 0:
        f_safe = np.maximum(freqs, 1e-3)
        H *= 1.0 / np.sqrt(1.0 + (hp_hz / f_safe) ** (order * 2))
        H[0] = 0.0
    if lp_hz is not None and lp_hz > 0:
        H *= 1.0 / np.sqrt(1.0 + (freqs / lp_hz) ** (order * 2))
    if bp_hz is not None and bp_hz > 0:
        bw = bp_hz / max(0.3, bp_q)
        H *= np.exp(-0.5 * ((freqs - bp_hz) / max(15.0, bw)) ** 2)

    return np.fft.irfft(spec * H, n=n_fft)[:n]


def mix_at(dst: np.ndarray, src: np.ndarray, start_s: float, gain: float = 1.0) -> None:
    i0 = int(round(start_s * SR))
    if i0 >= len(dst) or len(src) == 0:
        return
    if i0 < 0:
        src = src[-i0:]
        i0 = 0
    n = min(len(src), len(dst) - i0)
    if n > 0:
        dst[i0 : i0 + n] += src[:n] * gain


def modal_ring(
    dur_s: float,
    modes: Iterable[Tuple[float, float, float]],
    attack_s: float = 0.0008,
    pitch_drop: float = 0.0,
    drop_tau_s: float = 0.015,
) -> np.ndarray:
    """Physically modeled struck metal/wood/brass modal resonator with razor-fast transient attack."""
    n = max(1, int(round(dur_s * SR)))
    t = np.arange(n, dtype=np.float64) / SR
    out = np.zeros(n, dtype=np.float64)
    att = np.minimum(1.0, t / max(1e-5, attack_s))
    for freq, amp, tau in modes:
        if abs(pitch_drop) > 1e-4:
            # Instantaneous phase integral of f(t) = freq * (1 + pitch_drop * exp(-t / drop_tau))
            phase = 2.0 * math.pi * freq * (t + pitch_drop * drop_tau_s * (1.0 - np.exp(-t / drop_tau_s)))
        else:
            phase = 2.0 * math.pi * freq * t
        out += amp * np.sin(phase) * np.exp(-t / max(1e-4, tau))
    return out * att


def crisp_impulse(
    dur_s: float,
    rng: np.random.Generator,
    bp_hz: float,
    bp_q: float = 1.6,
    decay_s: float = 0.004,
    attack_s: float = 0.0004,
) -> np.ndarray:
    """Ultra-dry, razor-short mechanical pawl/cardstock contact burst (zero continuous hiss)."""
    n = max(1, int(round(dur_s * SR)))
    t = np.arange(n, dtype=np.float64) / SR
    env = np.minimum(1.0, t / max(1e-5, attack_s)) * np.exp(-t / max(1e-4, decay_s))
    raw = rng.standard_normal(n) * env
    filtered = spectral_filter(raw, bp_hz=bp_hz, bp_q=bp_q)
    pk = float(np.max(np.abs(filtered))) + 1e-12
    return filtered / pk


def ratchet_click(
    rng: np.random.Generator,
    pitch_mul: float = 1.0,
    weight: float = 1.0,
    metal_tail: float = 0.25,
) -> np.ndarray:
    """Precision Swiss brass-and-steel escapement ratchet click (<1.5ms attack, bright crisp sheen)."""
    dur = 0.065
    canvas = np.zeros(int(SR * dur), dtype=np.float64)
    # Hard steel tooth contact click + crystalline high-frequency mechanical edge
    snap = crisp_impulse(0.022, rng, bp_hz=3800.0 * pitch_mul, bp_q=1.7, decay_s=0.0024, attack_s=0.00025)
    hi_edge = crisp_impulse(0.016, rng, bp_hz=8600.0 * min(1.3, pitch_mul), bp_q=1.8, decay_s=0.0016, attack_s=0.0002)
    # Compact machined brass housing modes (lean low-end, crisp upper-mid/treble steel bite)
    body = modal_ring(
        dur,
        [
            (320.0 * pitch_mul, 0.22 * weight, 0.007),
            (1420.0 * pitch_mul, 0.26, 0.010),
            (3180.0 * pitch_mul, 0.56, 0.008),
            (5640.0 * min(1.35, pitch_mul), 0.48, 0.005),
            (8920.0 * min(1.25, pitch_mul), 0.26, 0.003),
            (2349.0 * pitch_mul, 0.18 * metal_tail, 0.028),
        ],
        attack_s=0.0003,
        pitch_drop=0.09,
        drop_tau_s=0.0035,
    )
    mix_at(canvas, snap, 0.0, 0.78)
    mix_at(canvas, hi_edge, 0.0, 0.52)
    mix_at(canvas, body, 0.0, 0.72)
    return spectral_filter(canvas, hp_hz=110.0, lp_hz=17500.0)


def save_wav(path: Path, samples: np.ndarray, peak_db: float = -2.4, fo_s: float = 0.025) -> None:
    x = np.asarray(samples, dtype=np.float64)
    x = x - np.mean(x)
    # Very gentle peak rounding (preserves ultra-high transient crispness!)
    pre_pk = float(np.max(np.abs(x))) + 1e-12
    x = np.tanh((x / pre_pk) * 1.03) / math.tanh(1.03)

    # Tiny 0.5ms anti-click lead-in & smooth cosine tail fade
    n = len(x)
    fi = min(int(SR * 0.0004), n // 8)
    fo = min(int(SR * fo_s), int(n * 0.45))
    if fi > 1:
        x[:fi] *= np.linspace(0.0, 1.0, fi)
    if fo > 1:
        x[n - fo :] *= 0.5 * (1.0 + np.cos(np.linspace(0.0, math.pi, fo)))
        x[-1] = 0.0

    pk = float(np.max(np.abs(x))) + 1e-12
    x = x * (10.0 ** (peak_db / 20.0) / pk)
    pcm16 = np.clip(np.round(x * 32767.0), -32767, 32767).astype("<i2")

    path.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes(pcm16.tobytes())

    # Print crispness audit metrics
    spec = np.abs(np.fft.rfft(x)) ** 2
    freqs = np.fft.rfftfreq(len(x), 1.0 / SR)
    tot = spec.sum() + 1e-12
    hi = spec[(freqs >= 2500) & (freqs < 8000)].sum() / tot * 100
    air = spec[freqs >= 8000].sum() / tot * 100
    pk_ms = float(np.argmax(np.abs(x))) / SR * 1000.0
    rms = float(np.sqrt(np.mean(x ** 2))) + 1e-12
    crest = float(np.max(np.abs(x))) / rms
    print(f"  [OK] {path.name:24s} dur={n/SR:.3f}s pk_ms={pk_ms:4.1f} crest={crest:5.1f} hi={hi:4.1f}% air={air:4.1f}%")


# ---------------------------------------------------------------------------
# 1. sfx_hover.wav — UI Hover (Vintage Walnut Touch + Felt Card Breath)
# ---------------------------------------------------------------------------
def soft_attack(n: int, attack_s: float) -> np.ndarray:
    """Raised-cosine onset: reaches 1.0 at `attack_s` with zero slope at both ends (no click)."""
    t = np.arange(n, dtype=np.float64) / SR
    u = np.minimum(1.0, t / max(1e-5, attack_s))
    return 0.5 - 0.5 * np.cos(math.pi * u)


def felt_breath(
    dur_s: float,
    rng: np.random.Generator,
    hp_hz: float,
    lp_hz: float,
    attack_s: float,
    decay_s: float,
) -> np.ndarray:
    """Band-limited noise shaped AFTER filtering, so the onset stays as soft as `attack_s` asks for."""
    n = max(1, int(round(dur_s * SR)))
    t = np.arange(n, dtype=np.float64) / SR
    noise = spectral_filter(rng.standard_normal(n), hp_hz=hp_hz, lp_hz=lp_hz, order=2)
    out = noise * soft_attack(n, attack_s) * np.exp(-np.maximum(0.0, t - attack_s) / max(1e-4, decay_s))
    return out / (float(np.max(np.abs(out))) + 1e-12)


def wood_tap(
    dur_s: float,
    modes: Iterable[Tuple[float, float, float]],
    attack_s: float,
    pitch_drop: float = 0.05,
) -> np.ndarray:
    """Damped wooden-key resonance with a cushioned fingertip onset."""
    body = modal_ring(dur_s, modes, attack_s=1e-5, pitch_drop=pitch_drop, drop_tau_s=0.010)
    out = body * soft_attack(len(body), attack_s)
    return out / (float(np.max(np.abs(out))) + 1e-12)


def build_sfx_hover() -> np.ndarray:
    rng = np.random.default_rng(1001)
    dur = 0.095
    canvas = np.zeros(int(SR * dur), dtype=np.float64)

    # Fingertip resting on oiled walnut: close, inharmonic, quickly damped modes (no octave ladder = no "ping")
    walnut = wood_tap(
        dur,
        [
            (392.0, 1.00, 0.0165),
            (638.0, 0.62, 0.0125),
            (1015.0, 0.34, 0.0090),
            (1560.0, 0.15, 0.0062),
        ],
        attack_s=0.0052,
    )
    felt = felt_breath(0.080, rng, hp_hz=520.0, lp_hz=1900.0, attack_s=0.0060, decay_s=0.0150)
    mix_at(canvas, walnut, 0.0, 0.78)
    mix_at(canvas, felt, 0.0, 0.40)
    # Two gentle second-order slopes: nothing sharp survives above 4 kHz
    return spectral_filter(canvas, hp_hz=300.0, lp_hz=2500.0, order=2)


# ---------------------------------------------------------------------------
# 1b. sfx_card_hover.wav — Hand Card Hover / Switch (Dry Crisp Cardstock Rustle)
# ---------------------------------------------------------------------------
def paper_burst(
    dur_s: float,
    rng: np.random.Generator,
    hp_hz: float,
    lp_hz: float,
    attack_s: float,
    decay_s: float,
    order: int = 2,
) -> np.ndarray:
    """Smooth zero-ring broadband dry paper friction burst (no narrow resonant peaks)."""
    n = max(1, int(round(dur_s * SR)))
    t = np.arange(n, dtype=np.float64) / SR
    att = np.where(t < attack_s, np.sin(0.5 * math.pi * t / max(1e-5, attack_s)), 1.0)
    env = att * np.exp(-np.maximum(0.0, t - attack_s * 0.35) / max(1e-4, decay_s))
    raw = rng.standard_normal(n) * env
    filtered = spectral_filter(raw, hp_hz=hp_hz, lp_hz=lp_hz, order=order)
    pk = float(np.max(np.abs(filtered))) + 1e-12
    return filtered / pk


def load_wav_segment(name: str, start_s: float, end_s: float) -> np.ndarray:
    """Read a mono float segment from a WAV that already ships in OUT_DIR (44.1 kHz, 16-bit)."""
    with wave.open(str(OUT_DIR / name), "rb") as wf:
        if wf.getframerate() != SR or wf.getsampwidth() != 2:
            raise ValueError(f"{name}: expected {SR} Hz 16-bit PCM")
        raw = np.frombuffer(wf.readframes(wf.getnframes()), dtype="<i2").astype(np.float64)
        x = raw.reshape(-1, wf.getnchannels()).mean(axis=1) / 32768.0
    return x[int(start_s * SR) : int(end_s * SR)]


def friction_bed(segment: np.ndarray, n: int, rng: np.random.Generator) -> np.ndarray:
    """Level a short recorded slide and overlap-add random grains of it into an even friction texture."""
    win = max(8, int(SR * 0.006))
    level = np.sqrt(np.convolve(segment**2, np.ones(win) / win, mode="same")) + 1e-4
    flat = segment / level
    grain = min(len(flat) - 1, int(SR * 0.024))
    hop = grain // 2
    window = np.hanning(grain)
    # One spare grain ahead of t=0: otherwise the first window's fade-in gets levelled into a hard edge
    out = np.zeros(n + 3 * grain, dtype=np.float64)
    for i0 in range(0, n + 2 * grain, hop):
        src = int(rng.integers(0, len(flat) - grain))
        out[i0 : i0 + grain] += flat[src : src + grain] * window
    out = out[grain : grain + n]
    # Second levelling pass: grain overlaps must not add accents of their own
    smooth = max(8, int(SR * 0.010))
    padded = np.pad(out**2, smooth, mode="reflect")
    out /= np.sqrt(np.convolve(padded, np.ones(smooth) / smooth, mode="same")[smooth:-smooth]) + 1e-6
    return out / (float(np.sqrt(np.mean(out**2))) + 1e-12)


def build_sfx_card_hover() -> np.ndarray:
    """Warm thick-cardstock slide ("sha-sha") cut from the recorded cardSlide1/4 friction, no edge click."""
    rng = np.random.default_rng(1055)
    dur = 0.135
    n = int(round(SR * dur))
    t = np.arange(n, dtype=np.float64) / SR

    # Only the steady sliding part of each recording is used; the landing knock on either side is left out.
    slide_a = friction_bed(load_wav_segment("sfx_cardSlide1.wav", 0.140, 0.182), n, rng)
    slide_b = friction_bed(load_wav_segment("sfx_cardSlide4.wav", 0.100, 0.142), n, rng)
    body = spectral_filter(slide_a, hp_hz=760.0, lp_hz=2500.0, order=3)
    fibre = spectral_filter(slide_b, hp_hz=1300.0, lp_hz=3700.0, order=3)
    body /= float(np.sqrt(np.mean(body**2))) + 1e-12
    fibre /= float(np.sqrt(np.mean(fibre**2))) + 1e-12

    # Two overlapping strokes give the "sha-sha" contour of one card passing over its neighbour
    def stroke(t0: float, attack_s: float, decay_s: float) -> np.ndarray:
        u = np.clip((t - t0) / attack_s, 0.0, 1.0)
        return (0.5 - 0.5 * np.cos(math.pi * u)) * np.exp(-np.maximum(0.0, t - t0 - attack_s) / decay_s)

    env = stroke(0.0, 0.015, 0.026) + 0.62 * stroke(0.048, 0.016, 0.024)

    # Slow paper-fibre unevenness (60-210 Hz) keeps it organic without adding ticks
    grain = spectral_filter(rng.standard_normal(n), hp_hz=60.0, lp_hz=210.0, order=2)
    grain /= float(np.max(np.abs(grain))) + 1e-12
    paper = 0.80 * body + 0.52 * fibre
    # Even out the narrow-band beating (6 ms window, 85%) so the audible onset is the drawn 12 ms one
    k = int(SR * 0.006)
    level = np.sqrt(np.convolve(np.pad(paper**2, k, mode="reflect"), np.ones(k) / k, mode="same")[k:-k])
    paper /= (level / float(np.mean(level)) + 1e-3) ** 0.85
    canvas = paper * env * (1.0 + 0.16 * grain)
    return spectral_filter(canvas, hp_hz=700.0, lp_hz=4000.0, order=4)


# ---------------------------------------------------------------------------
# 1c. sfx_ui_click_soft.wav / sfx_ui_toggle_soft.wav — Wooden Key Press & Detent
# ---------------------------------------------------------------------------
def build_sfx_ui_click_soft() -> np.ndarray:
    rng = np.random.default_rng(1101)
    dur = 0.095
    canvas = np.zeros(int(SR * dur), dtype=np.float64)
    press = wood_tap(
        dur,
        [(268.0, 1.00, 0.0185), (437.0, 0.84, 0.0145), (718.0, 0.46, 0.0100), (1130.0, 0.18, 0.0068)],
        attack_s=0.0030,
        pitch_drop=0.10,
    )
    pad = felt_breath(0.045, rng, hp_hz=380.0, lp_hz=1500.0, attack_s=0.0035, decay_s=0.0085)
    mix_at(canvas, press, 0.0, 0.86)
    mix_at(canvas, pad, 0.0, 0.30)
    return spectral_filter(canvas, hp_hz=130.0, lp_hz=2300.0, order=2)


def build_sfx_ui_toggle_soft() -> np.ndarray:
    rng = np.random.default_rng(1102)
    dur = 0.105
    canvas = np.zeros(int(SR * dur), dtype=np.float64)
    press = wood_tap(
        0.070,
        [(294.0, 1.00, 0.0150), (472.0, 0.72, 0.0115), (780.0, 0.38, 0.0080)],
        attack_s=0.0030,
        pitch_drop=0.08,
    )
    detent = wood_tap(
        0.066,
        [(352.0, 1.00, 0.0145), (566.0, 0.66, 0.0110), (930.0, 0.32, 0.0075)],
        attack_s=0.0032,
        pitch_drop=0.05,
    )
    pad = felt_breath(0.040, rng, hp_hz=450.0, lp_hz=1700.0, attack_s=0.0035, decay_s=0.0080)
    mix_at(canvas, press, 0.0, 0.62)
    mix_at(canvas, pad, 0.0, 0.24)
    mix_at(canvas, detent, 0.036, 0.78)
    return spectral_filter(canvas, hp_hz=150.0, lp_hz=2500.0, order=2)


# ---------------------------------------------------------------------------
# 1d. sfx_forbidden_buzz.wav — Low Damped Double-Pulse Rejection
# ---------------------------------------------------------------------------
def build_sfx_forbidden_buzz() -> np.ndarray:
    dur = 0.190
    n = int(round(SR * dur))
    t = np.arange(n, dtype=np.float64) / SR
    canvas = np.zeros(n, dtype=np.float64)
    # Summed sines only: a 27 Hz amplitude flutter supplies the "bzz" without square-wave edges
    for t0, f0, amp in ((0.0, 118.0, 1.0), (0.088, 104.0, 0.86)):
        u = np.maximum(0.0, t - t0)
        gate = np.clip(u / 0.007, 0.0, 1.0)
        env = (0.5 - 0.5 * np.cos(math.pi * gate)) * np.exp(-np.maximum(0.0, u - 0.030) / 0.017)
        flutter = 0.80 + 0.20 * np.cos(2.0 * math.pi * 27.0 * u)
        tone = (
            np.sin(2.0 * math.pi * f0 * u)
            + 0.62 * np.sin(2.0 * math.pi * f0 * 2.0 * u + 0.7)
            + 0.13 * np.sin(2.0 * math.pi * f0 * 3.0 * u + 1.9)
        )
        canvas += amp * env * flutter * tone
    return spectral_filter(canvas, hp_hz=70.0, lp_hz=420.0, order=2)


# ---------------------------------------------------------------------------
# 1e. sfx_land_heavy.wav / sfx_paper_settle.wav — Weight-Graded Card Landings
# ---------------------------------------------------------------------------
def build_sfx_land_heavy() -> np.ndarray:
    rng = np.random.default_rng(1201)
    dur = 0.340
    canvas = np.zeros(int(SR * dur), dtype=np.float64)
    thud = modal_ring(
        dur,
        [(62.0, 1.00, 0.070), (98.0, 0.86, 0.055), (157.0, 0.48, 0.036), (268.0, 0.20, 0.020)],
        attack_s=0.0022,
        pitch_drop=0.34,
        drop_tau_s=0.016,
    )
    slab = felt_breath(0.060, rng, hp_hz=140.0, lp_hz=720.0, attack_s=0.0025, decay_s=0.0140)
    rubble = felt_breath(0.260, rng, hp_hz=260.0, lp_hz=1500.0, attack_s=0.0300, decay_s=0.0620)
    mix_at(canvas, thud / (float(np.max(np.abs(thud))) + 1e-12), 0.0, 0.95)
    mix_at(canvas, slab, 0.0, 0.40)
    mix_at(canvas, rubble, 0.022, 0.13)
    # One small compaction rebound sells the weight
    mix_at(canvas, modal_ring(0.12, [(84.0, 0.8, 0.034), (142.0, 0.4, 0.022)], attack_s=0.004), 0.096, 0.17)
    return spectral_filter(canvas, hp_hz=42.0, lp_hz=2200.0, order=2)


def build_sfx_paper_settle() -> np.ndarray:
    rng = np.random.default_rng(1202)
    dur = 0.200
    n = int(round(SR * dur))
    t = np.arange(n, dtype=np.float64) / SR
    slide = friction_bed(load_wav_segment("sfx_cardSlide1.wav", 0.140, 0.182), n, rng)
    slide = spectral_filter(slide, hp_hz=620.0, lp_hz=3000.0, order=3)
    slide /= float(np.max(np.abs(slide))) + 1e-12
    u = np.clip(t / 0.014, 0.0, 1.0)
    canvas = slide * (0.5 - 0.5 * np.cos(math.pi * u)) * np.exp(-np.maximum(0.0, t - 0.014) / 0.040)
    canvas *= 0.62
    pat = wood_tap(0.090, [(188.0, 1.0, 0.020), (322.0, 0.5, 0.013)], attack_s=0.0040)
    mix_at(canvas, pat, 0.006, 0.15)
    return spectral_filter(canvas, hp_hz=120.0, lp_hz=3600.0, order=3)


# ---------------------------------------------------------------------------
# 2. sfx_gold_clink.wav — Shield Fortify / Guard Clasp Lock-In (Crisp Steel-Brass)
# ---------------------------------------------------------------------------
def build_sfx_gold_clink() -> np.ndarray:
    rng = np.random.default_rng(2002)
    dur = 0.40
    canvas = np.zeros(int(SR * dur), dtype=np.float64)

    # Stage 1: Crisp mechanical ratchet tooth arming click ("ka-")
    arm_tick = ratchet_click(rng, pitch_mul=1.18, weight=0.75, metal_tail=0.25)
    mix_at(canvas, arm_tick, 0.000, 0.88)

    # Stage 2: Authoritative steel-brass guard clasp lock-in ("-CLINK!")
    lock_hit = crisp_impulse(0.028, rng, bp_hz=4200.0, bp_q=1.6, decay_s=0.0036, attack_s=0.00025)
    lock_air = crisp_impulse(0.018, rng, bp_hz=9200.0, bp_q=1.9, decay_s=0.0020, attack_s=0.0002)
    lock_body = modal_ring(
        0.13,
        [
            (215.0, 0.34, 0.016),  # Tight brass lock thud (lean, never muddy)
            (880.0, 0.34, 0.016),
            (2650.0, 0.56, 0.014),
            (5180.0, 0.42, 0.009),
        ],
        attack_s=0.0003,
        pitch_drop=0.16,
        drop_tau_s=0.005,
    )
    # Bright, crystalline antique brass fifth + octave shield shimmer (dry, zero fog!)
    chime = modal_ring(
        0.34,
        [
            (1174.66, 0.34, 0.135),  # D6
            (1760.00, 0.44, 0.150),  # A6
            (2959.96, 0.38, 0.115),  # F#7
            (4698.64, 0.28, 0.078),  # D8
            (7040.00, 0.16, 0.042),  # A8 crisp silver-brass gleam
        ],
        attack_s=0.0005,
    )
    mix_at(canvas, lock_hit, 0.032, 0.92)
    mix_at(canvas, lock_air, 0.032, 0.54)
    mix_at(canvas, lock_body, 0.032, 0.68)
    mix_at(canvas, chime, 0.033, 0.86)

    # Stage 3: Precision detent pawl settle at +0.078s
    settle = ratchet_click(rng, pitch_mul=1.48, weight=0.40, metal_tail=0.35)
    mix_at(canvas, settle, 0.078, 0.42)

    return spectral_filter(canvas, hp_hz=110.0, lp_hz=17500.0)


# ---------------------------------------------------------------------------
# 3. sfx_card_dissolve.wav — Enemy Card Mechanical Stamp + Crisp Strip Shred
# ---------------------------------------------------------------------------
def build_sfx_card_dissolve() -> np.ndarray:
    rng = np.random.default_rng(3003)
    dur = 0.44
    canvas = np.zeros(int(SR * dur), dtype=np.float64)

    # 1) Authoritative mechanical brass cancellation clamp SLAM (0.000s, <1.5ms peak)
    clamp_snap = crisp_impulse(0.030, rng, bp_hz=3600.0, bp_q=1.4, decay_s=0.0042, attack_s=0.00025)
    clamp_air = crisp_impulse(0.018, rng, bp_hz=8800.0, bp_q=1.8, decay_s=0.0022, attack_s=0.0002)
    clamp_body = modal_ring(
        0.14,
        [
            (156.0, 0.44, 0.026),   # Lean hardwood/cast-iron strike weight
            (360.0, 0.34, 0.020),
            (1240.0, 0.38, 0.016),
            (3150.0, 0.56, 0.012),
            (5820.0, 0.38, 0.008),
        ],
        attack_s=0.0003,
        pitch_drop=0.25,
        drop_tau_s=0.008,
    )
    mix_at(canvas, clamp_snap, 0.000, 0.96)
    mix_at(canvas, clamp_air, 0.000, 0.52)
    mix_at(canvas, clamp_body, 0.000, 0.78)

    # 2) Rapid crisp mechanical shredder ratchet + dry parchment strip snaps (6 staggered impulses)
    shred_times = [0.028, 0.053, 0.080, 0.111, 0.145, 0.184]
    for idx, t0 in enumerate(shred_times):
        pm = 1.02 + idx * 0.10
        tick = ratchet_click(rng, pitch_mul=pm, weight=0.55 - idx * 0.05, metal_tail=0.28)
        tear = crisp_impulse(0.020, rng, bp_hz=4400.0 + idx * 550.0, bp_q=1.8, decay_s=0.0032, attack_s=0.00025)
        amp = 0.74 * (0.91 ** idx)
        mix_at(canvas, tick, t0, amp)
        mix_at(canvas, tear, t0 + 0.0015, amp * 0.65)

    # 3) Clean bright antique brass liquidation sparkle (D6 -> A6 -> D7)
    shimmer = modal_ring(
        0.32,
        [
            (1174.66, 0.30, 0.125),  # D6
            (1760.00, 0.36, 0.135),  # A6
            (2349.32, 0.32, 0.110),  # D7
            (3520.00, 0.22, 0.075),  # A7
        ],
        attack_s=0.0008,
    )
    mix_at(canvas, shimmer, 0.036, 0.64)

    return spectral_filter(canvas, hp_hz=85.0, lp_hz=17500.0)


# ---------------------------------------------------------------------------
# 4. sfx_paper_burn.wav — Crisp Dry Fracture & Spark Pop (Zero Foggy Fire Noise!)
# ---------------------------------------------------------------------------
def build_sfx_paper_burn() -> np.ndarray:
    rng = np.random.default_rng(4004)
    dur = 0.38
    canvas = np.zeros(int(SR * dur), dtype=np.float64)

    # Instant dry parchment-seal fracture at t=0
    crack = ratchet_click(rng, pitch_mul=1.02, weight=0.75, metal_tail=0.22)
    snap = crisp_impulse(0.024, rng, bp_hz=3800.0, bp_q=1.5, decay_s=0.0036, attack_s=0.00025)
    mix_at(canvas, crack, 0.000, 0.94)
    mix_at(canvas, snap, 0.001, 0.80)

    # 7 razor-crisp discrete ember micro-pops (zero continuous sandpaper hiss!)
    pop_times = [0.022, 0.046, 0.073, 0.106, 0.143, 0.186, 0.236]
    for idx, t0 in enumerate(pop_times):
        pop = crisp_impulse(0.016, rng, bp_hz=4200.0 + (idx % 3) * 1800.0, bp_q=2.2, decay_s=0.0020, attack_s=0.0002)
        ping = modal_ring(0.048, [(2217.0 + idx * 240.0, 0.26, 0.015)], attack_s=0.00035)
        g = 0.64 * (0.88 ** idx)
        mix_at(canvas, pop, t0, g)
        mix_at(canvas, ping, t0, g * 0.48)

    # Restrained bright bronze descending seal resolve
    tail = modal_ring(
        0.26,
        [
            (880.0, 0.24, 0.105),
            (659.25, 0.22, 0.120),
            (2637.0, 0.16, 0.062),
        ],
        attack_s=0.0008,
    )
    mix_at(canvas, tail, 0.015, 0.48)
    return spectral_filter(canvas, hp_hz=110.0, lp_hz=17500.0)


# ---------------------------------------------------------------------------
# 5. sfx_ash_wind.wav — Crisp Cleanse Release (Ascending Crystalline Detents)
# ---------------------------------------------------------------------------
def build_sfx_ash_wind() -> np.ndarray:
    rng = np.random.default_rng(5005)
    dur = 0.36
    canvas = np.zeros(int(SR * dur), dtype=np.float64)

    # Crisp unlatch + 5 bright ascending micro-ratchet chimes (zero foggy wind!)
    notes = [1174.66, 1479.98, 1760.00, 2349.32, 2959.96]  # D6 major pentatonic crystal shimmer
    times = [0.000, 0.030, 0.064, 0.102, 0.144]
    for idx, (t0, hz) in enumerate(zip(times, notes)):
        tick = ratchet_click(rng, pitch_mul=1.12 + idx * 0.10, weight=0.48 - idx * 0.06, metal_tail=0.30)
        chime = modal_ring(
            0.20,
            [(hz, 0.38, 0.090), (hz * 2.0, 0.18, 0.052)],
            attack_s=0.0005,
        )
        g = 0.78 * (0.91 ** idx)
        mix_at(canvas, tick, t0, g * 0.80)
        mix_at(canvas, chime, t0 + 0.0015, g * 0.64)

    return spectral_filter(canvas, hp_hz=160.0, lp_hz=17500.0)


# ---------------------------------------------------------------------------
# 6. sfx_stat_deduct.wav — Crisp Score Deduction (Reverse Ratchet + Iron Stop)
# ---------------------------------------------------------------------------
def build_sfx_stat_deduct() -> np.ndarray:
    rng = np.random.default_rng(6006)
    dur = 0.30
    canvas = np.zeros(int(SR * dur), dtype=np.float64)

    # 1) Reverse mechanical pawl slip double-click (razor-crisp steel teeth stepping backward!)
    slip1 = ratchet_click(rng, pitch_mul=1.15, weight=0.70, metal_tail=0.18)
    slip2 = ratchet_click(rng, pitch_mul=0.90, weight=0.80, metal_tail=0.18)
    mix_at(canvas, slip1, 0.000, 0.86)
    mix_at(canvas, slip2, 0.020, 0.96)

    # 2) Solid cast-iron detent dead-stop + crisp descending minor-third bronze drop
    stop_snap = crisp_impulse(0.026, rng, bp_hz=3100.0, bp_q=1.5, decay_s=0.0038, attack_s=0.00025)
    stop_air = crisp_impulse(0.016, rng, bp_hz=7600.0, bp_q=1.9, decay_s=0.0020, attack_s=0.0002)
    iron_stop = modal_ring(
        0.22,
        [
            (165.0, 0.42, 0.032),    # Tight lean iron detent weight (never muddy!)
            (392.00, 0.28, 0.055),   # G4
            (622.25, 0.34, 0.095),   # Eb5 crisp minor drop
            (1864.66, 0.36, 0.045),  # Bb6 crisp metallic edge
            (3420.0, 0.34, 0.016),   # Steel stop clack
        ],
        attack_s=0.00035,
        pitch_drop=0.22,
        drop_tau_s=0.008,
    )
    mix_at(canvas, stop_snap, 0.040, 0.92)
    mix_at(canvas, stop_air, 0.040, 0.48)
    mix_at(canvas, iron_stop, 0.040, 0.86)
    return spectral_filter(canvas, hp_hz=85.0, lp_hz=17500.0)


# ---------------------------------------------------------------------------
# 7. sfx_wax_crack.wav — Instant Dry Brittle Wax-Seal Snap (<2ms peak)
# ---------------------------------------------------------------------------
def build_sfx_wax_crack() -> np.ndarray:
    rng = np.random.default_rng(7007)
    dur = 0.28
    canvas = np.zeros(int(SR * dur), dtype=np.float64)

    # Immediate crisp brittle fracture at t=0.000s (fixing old 128ms lag!)
    main_snap = crisp_impulse(0.028, rng, bp_hz=3200.0, bp_q=1.4, decay_s=0.0038, attack_s=0.00025)
    wood_crack = modal_ring(
        0.12,
        [
            (240.0, 0.58, 0.016),
            (890.0, 0.44, 0.012),
            (2420.0, 0.52, 0.009),
            (4650.0, 0.34, 0.006),
        ],
        attack_s=0.0003,
        pitch_drop=0.18,
        drop_tau_s=0.005,
    )
    mix_at(canvas, main_snap, 0.000, 0.92)
    mix_at(canvas, wood_crack, 0.000, 0.84)

    # Secondary crisp wax shards splitting cleanly
    for idx, (t0, hz, g) in enumerate([(0.016, 4100.0, 0.55), (0.035, 3550.0, 0.42), (0.058, 4900.0, 0.30)]):
        shard = crisp_impulse(0.018, rng, bp_hz=hz, bp_q=2.1, decay_s=0.0024, attack_s=0.00025)
        mix_at(canvas, shard, t0, g)

    return spectral_filter(canvas, hp_hz=95.0, lp_hz=16500.0)


# ---------------------------------------------------------------------------
# 8. Statue Close-Up Inspection Foley — CT Candle / FS Vault / RO Factory
# ---------------------------------------------------------------------------
def build_sfx_statue_ct() -> np.ndarray:
    """CT Candle: crisp dry match-strike ignition flare + miniature brass ruler harmonic ping."""
    rng = np.random.default_rng(8101)
    dur = 0.68
    canvas = np.zeros(int(SR * dur), dtype=np.float64)

    # 1) Crisp dry matchstick friction snap + focused warm flame ignition puff (short, clean!)
    strike = crisp_impulse(0.030, rng, bp_hz=4200.0, bp_q=1.8, decay_s=0.004, attack_s=0.0004)
    t_f = np.arange(int(SR * 0.14), dtype=np.float64) / SR
    flare_env = np.minimum(1.0, t_f / 0.012) * np.exp(-t_f / 0.036)
    flare_raw = rng.standard_normal(len(t_f)) * flare_env
    flare = spectral_filter(flare_raw, hp_hz=480.0, lp_hz=2600.0)
    flare /= float(np.max(np.abs(flare))) + 1e-12
    warm_whoosh = modal_ring(0.14, [(210.0, 0.42, 0.032), (340.0, 0.24, 0.028)], attack_s=0.008, pitch_drop=-0.18, drop_tau_s=0.04)

    mix_at(canvas, strike, 0.000, 0.85)
    mix_at(canvas, flare, 0.010, 0.42)
    mix_at(canvas, warm_whoosh, 0.012, 0.34)

    # 2) Delicate antique brass ruler click & singing brass harmonic shimmer
    ruler_tick = ratchet_click(rng, pitch_mul=1.36, weight=0.55, metal_tail=0.40)
    ruler_ring = modal_ring(
        0.54,
        [
            (1174.66, 0.36, 0.24),   # D6 clear brass ruler fundamental
            (1760.00, 0.24, 0.19),   # A6
            (2959.96, 0.14, 0.12),   # F#7
            (4698.64, 0.07, 0.06),
        ],
        attack_s=0.0009,
    )
    mix_at(canvas, ruler_tick, 0.095, 0.56)
    mix_at(canvas, ruler_ring, 0.097, 0.64)
    return spectral_filter(canvas, hp_hz=90.0, lp_hz=16000.0)


def build_sfx_statue_fs() -> np.ndarray:
    """FS Vault: 3 crisp brass combination-tumbler ratchet clicks + solid 999.9 bullion bar clink."""
    rng = np.random.default_rng(8202)
    dur = 0.72
    canvas = np.zeros(int(SR * dur), dtype=np.float64)

    # 1) 3 precision brass combination-lock tumbler clicks
    for t0, pm, g in [(0.000, 1.00, 0.68), (0.062, 1.12, 0.74), (0.124, 1.26, 0.82)]:
        mix_at(canvas, ratchet_click(rng, pitch_mul=pm, weight=0.75, metal_tail=0.26), t0, g)

    # 2) Heavy solid gold bullion bar strike + secondary settle clink
    def bullion_clink(pitch_scale: float) -> np.ndarray:
        hit = crisp_impulse(0.025, rng, bp_hz=3800.0 * pitch_scale, bp_q=2.0, decay_s=0.003, attack_s=0.0003)
        bar = modal_ring(
            0.46,
            [
                (1318.51 * pitch_scale, 0.42, 0.19),  # E6 dense gold-bar prime
                (2489.02 * pitch_scale, 0.36, 0.14),  # Eb7 metallic overtone
                (3951.07 * pitch_scale, 0.24, 0.095),
                (5587.65 * pitch_scale, 0.12, 0.055),
                (310.0 * pitch_scale, 0.26, 0.020),   # Solid gold mass thud
            ],
            attack_s=0.0005,
        )
        out = np.zeros(len(bar), dtype=np.float64)
        mix_at(out, hit, 0.0, 0.66)
        mix_at(out, bar, 0.0, 0.84)
        return out

    mix_at(canvas, bullion_clink(1.00), 0.188, 0.92)
    mix_at(canvas, bullion_clink(1.06), 0.272, 0.48)
    return spectral_filter(canvas, hp_hz=85.0, lp_hz=16500.0)


def build_sfx_statue_ro() -> np.ndarray:
    """RO Factory: 4 crisp brass flywheel wind-up ratchet clicks + clean miniature brass steam-valve chirp."""
    rng = np.random.default_rng(8303)
    dur = 0.74
    canvas = np.zeros(int(SR * dur), dtype=np.float64)

    # 1) 4 brisk accelerating miniature clockwork flywheel clicks
    for t0, pm, g in [
        (0.000, 0.86, 0.72),
        (0.068, 0.95, 0.76),
        (0.128, 1.05, 0.82),
        (0.182, 1.16, 0.86),
    ]:
        mix_at(canvas, ratchet_click(rng, pitch_mul=pm, weight=0.95, metal_tail=0.22), t0, g)

    # 2) Clean miniature brass pressure-valve steam chirp (focused whistle + airy burst, zero harsh static!)
    v_dur = 0.175
    n_v = int(SR * v_dur)
    tv = np.arange(n_v, dtype=np.float64) / SR
    env_v = np.minimum(1.0, tv / 0.009) * np.exp(-tv / 0.062)
    # Narrow pitched steam-whistle harmonic + gentle clean airy breath
    whistle = (
        0.46 * np.sin(2.0 * math.pi * (2240.0 * tv - 360.0 * (tv ** 2)))
        + 0.22 * np.sin(2.0 * math.pi * (3360.0 * tv - 520.0 * (tv ** 2)))
    ) * env_v
    puff_raw = rng.standard_normal(n_v) * env_v
    puff = spectral_filter(puff_raw, hp_hz=1800.0, lp_hz=6200.0)
    puff /= float(np.max(np.abs(puff))) + 1e-12
    valve_sig = whistle * 0.56 + puff * 0.34
    mix_at(canvas, valve_sig, 0.232, 0.72)

    # 3) Crisp miniature brass valve shut-off detent click
    shut = ratchet_click(rng, pitch_mul=1.28, weight=0.65, metal_tail=0.36)
    brass_settle = modal_ring(0.24, [(659.25, 0.24, 0.10), (987.77, 0.18, 0.085)], attack_s=0.0007)
    mix_at(canvas, shut, 0.395, 0.74)
    mix_at(canvas, brass_settle, 0.397, 0.44)

    return spectral_filter(canvas, hp_hz=75.0, lp_hz=16000.0)


# ---------------------------------------------------------------------------
# 9. sfx_split_flap.wav — Authentic Solari Split-Flap ASMR Clack + Elastic Bounce
# ---------------------------------------------------------------------------
def build_sfx_split_flap() -> np.ndarray:
    """Real Solari di Udine split-flap card acoustics: pawl release + crisp phenolic clack + 2 elastic micro-bounces."""
    rng = np.random.default_rng(9101)
    dur = 0.22
    canvas = np.zeros(int(SR * dur), dtype=np.float64)

    # 1) Subtle top retaining-catch peel & gear-tooth advance tick (t=0.000s)
    peel = crisp_impulse(0.016, rng, bp_hz=4400.0, bp_q=2.0, decay_s=0.0020, attack_s=0.00025)
    mix_at(canvas, peel, 0.000, 0.42)

    # 2) Signature crisp Solari phenolic/slate flap slap onto lower stack (t=0.012s)
    flap_snap = crisp_impulse(0.024, rng, bp_hz=2650.0, bp_q=1.25, decay_s=0.0036, attack_s=0.00022)
    flap_crisp = crisp_impulse(0.016, rng, bp_hz=5400.0, bp_q=1.7, decay_s=0.0020, attack_s=0.0002)
    flap_body = modal_ring(
        0.105,
        [
            (235.0, 0.50, 0.018),   # Compact hollow brass-mahogany housing thump
            (485.0, 0.48, 0.014),   # Stiff phenolic split-flap plate slap body
            (1140.0, 0.44, 0.010),  # Dry card-on-card contact clack
            (2580.0, 0.62, 0.008),  # Crisp Solari ASMR transient bite
            (4620.0, 0.36, 0.0045), # High-frequency edge snap
        ],
        attack_s=0.00024,
        pitch_drop=0.16,
        drop_tau_s=0.005,
    )
    mix_at(canvas, flap_snap, 0.012, 0.96)
    mix_at(canvas, flap_crisp, 0.012, 0.46)
    mix_at(canvas, flap_body, 0.012, 0.90)

    # 3) Authentic double elastic rebound micro-flutter as card settles flat (t=0.033s & t=0.052s)
    b1_imp = crisp_impulse(0.015, rng, bp_hz=3150.0, bp_q=1.8, decay_s=0.0022, attack_s=0.00025)
    b1_ring = modal_ring(0.042, [(620.0, 0.24, 0.009), (1980.0, 0.28, 0.007)], attack_s=0.0003)
    b2_imp = crisp_impulse(0.012, rng, bp_hz=3650.0, bp_q=2.1, decay_s=0.0018, attack_s=0.00025)
    mix_at(canvas, b1_imp, 0.033, 0.44)
    mix_at(canvas, b1_ring, 0.033, 0.34)
    mix_at(canvas, b2_imp, 0.052, 0.22)

    return spectral_filter(canvas, hp_hz=95.0, lp_hz=17000.0)


# ---------------------------------------------------------------------------
# 9b. sfx_split_flap_latch.wav — Weighty Final Drum Brake & Brass Detent Lock
# ---------------------------------------------------------------------------
def build_sfx_split_flap_latch() -> np.ndarray:
    """Satisfying heavy final split-flap stop: decisive card slam + brass catch pawl lock + cabinet thud."""
    rng = np.random.default_rng(9155)
    dur = 0.36
    canvas = np.zeros(int(SR * dur), dtype=np.float64)

    # 1) Weighty final card slam with deeper cabinet resonance (t=0.000s)
    slam_imp = crisp_impulse(0.028, rng, bp_hz=2350.0, bp_q=1.2, decay_s=0.0044, attack_s=0.00025)
    slam_body = modal_ring(
        0.16,
        [
            (138.0, 0.54, 0.032),   # Solid mahogany desk & brass frame resonance
            (295.0, 0.48, 0.022),   # Heavy card-stack dead-stop
            (920.0, 0.36, 0.014),
            (2420.0, 0.56, 0.010),
        ],
        attack_s=0.00028,
        pitch_drop=0.22,
        drop_tau_s=0.007,
    )
    mix_at(canvas, slam_imp, 0.000, 0.94)
    mix_at(canvas, slam_body, 0.000, 0.92)

    # 2) Crisp brass escapement catch pawl locking home + fine antique brass overtone settle (t=0.026s)
    pawl_lock = ratchet_click(rng, pitch_mul=1.12, weight=0.92, metal_tail=0.40)
    brass_settle = modal_ring(
        0.26,
        [
            (783.99, 0.22, 0.095),  # G5 warm antique brass body
            (1567.98, 0.20, 0.075), # G6 crisp pawl sheen
            (2349.32, 0.12, 0.048), # D7 micro detent gleam
        ],
        attack_s=0.0006,
    )
    mix_at(canvas, pawl_lock, 0.026, 0.86)
    mix_at(canvas, brass_settle, 0.028, 0.44)

    return spectral_filter(canvas, hp_hz=72.0, lp_hz=17000.0)


# ---------------------------------------------------------------------------
# 10. sfx_nixie_relay.wav — Crisp Reed-Relay Step + Glass-Enclosed HV Micro-Spark
# ---------------------------------------------------------------------------
def build_sfx_nixie_relay() -> np.ndarray:
    """Ultra-crisp stepping reed-relay click + tiny neon cathode ionization spark for slot-machine sweep."""
    rng = np.random.default_rng(9201)
    dur = 0.095
    canvas = np.zeros(int(SR * dur), dtype=np.float64)

    # Razor-fast glass reed-relay contact closure
    snap = crisp_impulse(0.016, rng, bp_hz=4400.0, bp_q=2.1, decay_s=0.0019, attack_s=0.00018)
    spark = crisp_impulse(0.014, rng, bp_hz=8200.0, bp_q=2.6, decay_s=0.0016, attack_s=0.00018)
    reed = modal_ring(
        0.078,
        [
            (380.0, 0.30, 0.009),    # Miniature relay bobbin click
            (1940.0, 0.42, 0.012),   # Crisp glass-enclosed reed leaf
            (3880.0, 0.36, 0.009),   # Glass envelope micro-ping
            (5820.0, 0.20, 0.005),   # HV cathode strike glint
        ],
        attack_s=0.0002,
    )
    mix_at(canvas, snap, 0.000, 0.88)
    mix_at(canvas, spark, 0.002, 0.46)
    mix_at(canvas, reed, 0.000, 0.78)
    return spectral_filter(canvas, hp_hz=140.0, lp_hz=17500.0)


# ---------------------------------------------------------------------------
# 10b. sfx_nixie_ignite.wav — Burroughs/IN-18 HV Relay Lock + Lush Neon Plasma Bloom
# ---------------------------------------------------------------------------
def build_sfx_nixie_ignite() -> np.ndarray:
    """Authentic high-voltage Nixie ignition: solid relay lock + warm 120Hz plasma bloom + singing borosilicate glass."""
    rng = np.random.default_rng(9202)
    dur = 0.72
    canvas = np.zeros(int(SR * dur), dtype=np.float64)

    # 1) Authoritative final HV relay switch lock-in (t=0.000s)
    relay_snap = crisp_impulse(0.022, rng, bp_hz=4100.0, bp_q=1.8, decay_s=0.0028, attack_s=0.0002)
    relay_coil = modal_ring(
        0.11,
        [
            (285.0, 0.46, 0.018),   # Solid electromagnetic relay lock thump
            (1480.0, 0.36, 0.013),  # Brass contact closure
            (4250.0, 0.48, 0.007),  # Crisp metallic relay snap
        ],
        attack_s=0.00022,
        pitch_drop=0.11,
        drop_tau_s=0.0045,
    )
    mix_at(canvas, relay_snap, 0.000, 0.90)
    mix_at(canvas, relay_coil, 0.000, 0.80)

    # 2) Delicate neon gas-discharge strike crackles (t=0.016..0.064s)
    for t0, hz, g in [
        (0.016, 6400.0, 0.48),
        (0.032, 8200.0, 0.40),
        (0.052, 5600.0, 0.26),
    ]:
        arc = crisp_impulse(0.014, rng, bp_hz=hz, bp_q=2.7, decay_s=0.0018, attack_s=0.0002)
        mix_at(canvas, arc, t0, g)

    # 3) Lush warm high-voltage neon plasma & analog boost-transformer bloom (smooth attack -> resonant glow tail)
    n_hum = int(SR * 0.64)
    t = np.arange(n_hum, dtype=np.float64) / SR
    hum_env = np.minimum(1.0, t / 0.028) * np.exp(-t / 0.21)
    # Gentle warm harmonic glow with subtle 60Hz pulse shimmer
    shimmer = 1.0 + 0.08 * np.sin(2.0 * math.pi * 60.0 * t)
    hum = (
        0.34 * np.sin(2.0 * math.pi * 120.0 * t)
        + 0.28 * np.sin(2.0 * math.pi * 240.0 * t + 0.4)
        + 0.19 * np.sin(2.0 * math.pi * 360.0 * t + 1.1)
        + 0.14 * np.sin(2.0 * math.pi * 480.0 * t + 0.3)
        + 0.10 * np.sin(2.0 * math.pi * 720.0 * t + 0.7)
    ) * hum_env * shimmer

    # 4) Crystalline borosilicate glass vacuum-tube harmonic chime (A5 -> E6 -> A6 -> C#7 -> E7)
    glass_ping = modal_ring(
        0.62,
        [
            (880.00, 0.22, 0.26),   # A5 warm resonant tube body
            (1318.51, 0.26, 0.24),  # E6 singing glass fifth
            (1760.00, 0.30, 0.22),  # A6 bright borosilicate octave
            (2217.46, 0.18, 0.16),  # C#7 luminous major sparkle
            (2637.02, 0.20, 0.15),  # E7 crystalline glass rim
            (3520.00, 0.12, 0.10),  # A7 airy glow tail
        ],
        attack_s=0.004,
    )
    mix_at(canvas, hum, 0.014, 0.60)
    mix_at(canvas, glass_ping, 0.020, 0.68)

    return spectral_filter(canvas, hp_hz=80.0, lp_hz=17000.0)


# ---------------------------------------------------------------------------
# 11. sfx_dealer_*.wav / sfx_palm_slam.wav — Automatic Card Dealer & the Hand That Follows It
# ---------------------------------------------------------------------------
DEALER_LOOP = (0.60, 2.10)


def looped_noise(n: int, rng: np.random.Generator, centre_hz: float, width_hz: float) -> np.ndarray:
    """Band of noise that repeats without a seam after `n` samples."""
    freqs = np.fft.rfftfreq(n, 1.0 / SR)
    spec = np.exp(-0.5 * ((freqs - centre_hz) / width_hz) ** 2) * np.exp(2j * math.pi * rng.random(len(freqs)))
    spec[0] = 0.0
    x = np.fft.irfft(spec, n=n)
    return x / (float(np.sqrt(np.mean(x**2))) + 1e-12)


def build_sfx_dealer_motor() -> np.ndarray:
    rng = np.random.default_rng(9301)
    loop = DEALER_LOOP[1] - DEALER_LOOP[0]
    period = int(round(loop * SR))
    total = int(round(DEALER_LOOP[1] * SR))
    t = np.arange(total, dtype=np.float64) / SR
    # Speed of the shaft: comes up in half a second and is constant from there, so whole turns fit into the loop
    speed = 1.0 - np.exp(-t / 0.115)
    speed[t >= 0.52] = 1.0
    shaft = np.cumsum(speed) / SR
    shaft -= shaft[int(DEALER_LOOP[0] * SR)]

    def turns(hz: float) -> np.ndarray:
        return 2.0 * math.pi * round(hz * loop) / loop * shaft

    mains = np.sin(2 * math.pi * 100.0 * t) + 0.42 * np.sin(2 * math.pi * 200.0 * t + 0.6) + 0.16 * np.sin(2 * math.pi * 300.0 * t)
    whine = np.sin(turns(318.0) + 0.5 * np.sin(turns(12.0))) + 0.46 * np.sin(turns(636.0) + 0.9) + 0.20 * np.sin(turns(954.0))
    teeth = np.maximum(0.0, np.sin(turns(26.0))) ** 14
    whir = np.tile(looped_noise(period, rng, 820.0, 330.0), 3)[:total]
    chatter = np.tile(looped_noise(period, rng, 1750.0, 520.0), 3)[:total]

    canvas = 0.34 * mains * np.minimum(1.0, t / 0.05) + 0.30 * whine * speed**1.5
    canvas += 0.16 * whir * speed**2 * (0.72 + 0.28 * np.sin(turns(26.0)))
    canvas += 0.24 * chatter * teeth * speed
    relay = np.zeros(total, dtype=np.float64)
    mix_at(relay, modal_ring(0.10, [(142.0, 1.0, 0.020), (318.0, 0.6, 0.013), (910.0, 0.36, 0.007)], attack_s=0.0010, pitch_drop=0.14), 0.0, 1.5)
    mix_at(relay, crisp_impulse(0.018, rng, bp_hz=2100.0, bp_q=1.3, decay_s=0.0030, attack_s=0.0006), 0.0, 0.55)
    out = spectral_filter(np.concatenate([canvas, canvas[int(DEALER_LOOP[0] * SR) :][: SR // 4]]), hp_hz=70.0, lp_hz=3000.0, order=2)[:total]
    return out + spectral_filter(relay, hp_hz=80.0, lp_hz=4200.0, order=2)


def build_sfx_dealer_shot() -> np.ndarray:
    rng = np.random.default_rng(9302)
    dur = 0.300
    n = int(round(SR * dur))
    t = np.arange(n, dtype=np.float64) / SR
    canvas = np.zeros(n, dtype=np.float64)
    solenoid = modal_ring(
        0.12,
        [(118.0, 1.00, 0.026), (236.0, 0.72, 0.018), (540.0, 0.44, 0.011), (1260.0, 0.24, 0.006)],
        attack_s=0.0012,
        pitch_drop=0.20,
        drop_tau_s=0.010,
    )
    clack = crisp_impulse(0.020, rng, bp_hz=1900.0, bp_q=1.2, decay_s=0.0036, attack_s=0.0007)
    mix_at(canvas, solenoid, 0.0, 0.78)
    mix_at(canvas, clack, 0.0, 0.30)
    # Rubber takes hold of the card: friction that climbs in pitch, then lets go of it
    slide = friction_bed(load_wav_segment("sfx_cardSlide1.wav", 0.140, 0.182), n, rng)
    grab = spectral_filter(slide, hp_hz=620.0, lp_hz=2100.0, order=3)
    release = spectral_filter(slide, hp_hz=1500.0, lp_hz=4600.0, order=3)
    grab /= float(np.sqrt(np.mean(grab**2))) + 1e-12
    release /= float(np.sqrt(np.mean(release**2))) + 1e-12
    env_grab = np.clip((t - 0.014) / 0.030, 0.0, 1.0) * np.exp(-np.maximum(0.0, t - 0.060) / 0.020)
    env_release = np.clip((t - 0.050) / 0.028, 0.0, 1.0) * np.exp(-np.maximum(0.0, t - 0.086) / 0.044)
    canvas += 0.17 * grab * env_grab + 0.15 * release * env_release
    # The spring plate falls back
    mix_at(canvas, modal_ring(0.09, [(196.0, 0.8, 0.016), (430.0, 0.5, 0.011), (980.0, 0.2, 0.006)], attack_s=0.0016), 0.128, 0.26)
    return spectral_filter(canvas, hp_hz=75.0, lp_hz=5600.0, order=2)


def build_sfx_dealer_tick() -> np.ndarray:
    rng = np.random.default_rng(9303)
    dur = 0.085
    canvas = np.zeros(int(SR * dur), dtype=np.float64)
    tooth = modal_ring(
        dur,
        [(214.0, 1.00, 0.014), (468.0, 0.76, 0.010), (1120.0, 0.46, 0.0075), (2140.0, 0.20, 0.0045)],
        attack_s=0.0009,
        pitch_drop=0.10,
        drop_tau_s=0.004,
    )
    snap = crisp_impulse(0.014, rng, bp_hz=1700.0, bp_q=1.3, decay_s=0.0024, attack_s=0.0006)
    mix_at(canvas, tooth, 0.0, 0.84)
    mix_at(canvas, snap, 0.0, 0.32)
    return spectral_filter(canvas, hp_hz=120.0, lp_hz=4200.0, order=2)


def build_sfx_palm_slam() -> np.ndarray:
    rng = np.random.default_rng(9304)
    dur = 0.420
    canvas = np.zeros(int(SR * dur), dtype=np.float64)
    table = modal_ring(
        dur,
        [(58.0, 1.00, 0.085), (91.0, 0.92, 0.062), (146.0, 0.55, 0.040), (247.0, 0.26, 0.022)],
        attack_s=0.0018,
        pitch_drop=0.26,
        drop_tau_s=0.020,
    )
    # Leather and card stock flattened together: broad, short, nothing bright in it
    slap = paper_burst(0.070, rng, hp_hz=260.0, lp_hz=1500.0, attack_s=0.0011, decay_s=0.0125)
    edge = paper_burst(0.045, rng, hp_hz=1100.0, lp_hz=3400.0, attack_s=0.0009, decay_s=0.0060)
    mix_at(canvas, table, 0.0, 0.92)
    mix_at(canvas, slap, 0.0, 0.62)
    mix_at(canvas, edge, 0.0004, 0.20)
    # Everything loose on the table jumps and comes down again
    for start, freq, level in ((0.046, 1.00, 0.10), (0.078, 1.24, 0.075), (0.104, 0.86, 0.060), (0.151, 1.12, 0.036), (0.205, 0.94, 0.020)):
        rattle = modal_ring(0.09, [(830.0 * freq, 1.0, 0.012), (1560.0 * freq, 0.7, 0.009), (2710.0 * freq, 0.3, 0.006)], attack_s=0.0006)
        mix_at(canvas, rattle, start, level)
    return spectral_filter(canvas, hp_hz=42.0, lp_hz=5200.0, order=2)


def main() -> None:
    parser = argparse.ArgumentParser(description="Render EKON tactile SFX")
    parser.add_argument("--only", nargs="+", metavar="WAV", help="render only these file names")
    args = parser.parse_args()
    print(f"Mastering crisp 44.1 kHz tactile mechanical SFX -> {OUT_DIR}")
    jobs = [
        ("sfx_hover.wav", build_sfx_hover, -6.0, 0.024),
        ("sfx_card_hover.wav", build_sfx_card_hover, -7.0, 0.030),
        ("sfx_ui_click_soft.wav", build_sfx_ui_click_soft, -4.5, 0.026),
        ("sfx_ui_toggle_soft.wav", build_sfx_ui_toggle_soft, -4.5, 0.026),
        ("sfx_forbidden_buzz.wav", build_sfx_forbidden_buzz, -3.0, 0.030),
        ("sfx_land_heavy.wav", build_sfx_land_heavy, -2.4, 0.090),
        ("sfx_paper_settle.wav", build_sfx_paper_settle, -5.0, 0.050),
        ("sfx_gold_clink.wav", build_sfx_gold_clink, -2.2, 0.045),
        ("sfx_card_dissolve.wav", build_sfx_card_dissolve, -2.0, 0.055),
        ("sfx_paper_burn.wav", build_sfx_paper_burn, -2.2, 0.045),
        ("sfx_ash_wind.wav", build_sfx_ash_wind, -2.4, 0.045),
        ("sfx_stat_deduct.wav", build_sfx_stat_deduct, -2.0, 0.035),
        ("sfx_wax_crack.wav", build_sfx_wax_crack, -2.2, 0.030),
        ("sfx_statue_ct.wav", build_sfx_statue_ct, -2.4, 0.065),
        ("sfx_statue_fs.wav", build_sfx_statue_fs, -2.2, 0.065),
        ("sfx_statue_ro.wav", build_sfx_statue_ro, -2.2, 0.065),
        ("sfx_split_flap.wav", build_sfx_split_flap, -1.8, 0.030),
        ("sfx_split_flap_latch.wav", build_sfx_split_flap_latch, -1.6, 0.055),
        ("sfx_nixie_relay.wav", build_sfx_nixie_relay, -2.4, 0.018),
        ("sfx_nixie_ignite.wav", build_sfx_nixie_ignite, -1.8, 0.085),
        ("sfx_dealer_motor.wav", build_sfx_dealer_motor, -7.0, 0.0),
        ("sfx_dealer_shot.wav", build_sfx_dealer_shot, -3.4, 0.040),
        ("sfx_dealer_tick.wav", build_sfx_dealer_tick, -5.0, 0.020),
        ("sfx_palm_slam.wav", build_sfx_palm_slam, -2.4, 0.060),
    ]
    if args.only:
        unknown = set(args.only) - {job[0] for job in jobs}
        if unknown:
            parser.error(f"unknown output file(s): {', '.join(sorted(unknown))}")
        jobs = [job for job in jobs if job[0] in args.only]
    for fname, fn, peak_db, fo_s in jobs:
        save_wav(OUT_DIR / fname, fn(), peak_db=peak_db, fo_s=fo_s)
    print(f"[DONE] All {len(jobs)} crisp tactile SFX mastered.")


if __name__ == "__main__":
    main()
