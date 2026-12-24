# EKON Audio Asset Attribution & Audition Manifest (Hi-Fi 44.1 kHz Master)

The game plays the files in `fx/`, the files in `music/` and the soundtrack inside `../film/opening.*`. All three are made by the scripts below, out of original synthesis and short pieces cut from the recordings credited further down. The files directly in this folder are those recordings and the sounds of earlier versions; the game does not load them any more.

## 0. What the Game Plays

| Files | Made by | Contents |
|---|---|---|
| `fx/*.flac` (123 files, 44.1 kHz) | `scripts/build_sfx.py`, `scripts/sound_kit.py` | Every sound at the table: cards, levers, switches, gauges, the dealing machine, hits, the opponent's hands, the short sounds that say what a card is about, and `room.flac`, the reverberation of the back room |
| `music/brigador/*.mp3` | `bgm_brigador_preview/stems/*.wav` | EKON preview mix at 126 BPM. Air, pulse, drums and lead loop for 24, 16, 32 and 32 bars with a beat of padding on each end. The older score in `music/` is unused. |
| `music/room.mp3` | `scripts/build_music.py` | The room itself: mains hum, a generator, pipes |
| Soundtrack of `../film/opening.mp4`, `opening.webm` | `scripts/build_film_sound.py` | Original soundtrack of the opening film |

Pieces are cut from these files, so they must stay here for the scripts to run:

| Source file | License of what it contains |
|---|---|
| `sfx_cardFan1.wav`, `sfx_cardPlace2.wav`, `sfx_cardPlace3.wav`, `sfx_cardShove1.wav`, `sfx_cardSlide1.wav`, `sfx_cardSlide4.wav`, `sfx_card_deploy.wav`, `sfx_stamp_slam.wav` | CC0 1.0 (section 2) |
| `sfx_pen_write.wav` | CC0 1.0 and public domain (section 2A) |
| `theme_atm_freeze.wav`, `theme_bell_default.wav`, `theme_crowd_protest.wav`, `theme_mist_whisper.wav`, `theme_policy_decree.wav`, `theme_vault_lock.wav` | CC0 1.0 (section 3) |
| `theme_printing_press.wav` | **CC BY 4.0**: *WWS_Heidelbergplatenpress*, Work with Sounds / Technisches Museum Wien, <https://creativecommons.org/licenses/by/4.0/>. Cut, slowed down, filtered and mixed with other sounds; heard in `fx/`, in `music/` and in the film. The rest of the file is CC0 1.0. |
| `theme_radio_speech.wav` | CC0 1.0 and public domain (section 3) |

## Source and Earlier Files

They consist of four groups:
1. **Original EKON BGM (`bgm_*.mp3`, 3 tracks)**: Original Baroque/Archival soundtrack tracks (`bgm_baroque_salon.mp3`, `bgm_baroque_study.mp3`, `bgm_dossier.mp3`).
2. **Recorded CC0 / Public Domain / CC BY 4.0 Mastered Assets** (`ambient_warroom.wav`, 7 tabletop Foley WAVs, and 8 policy/enemy theme WAVs) mastered via `game/scripts/prepare-audio-assets.py`.
3. **Training & Card Slide Foley (6 WAVs)**: Converted from CC0 1.0 **Kenney.nl Casino Audio**.
4. **Procedurally Synthesized Crisp Tactile & Miniature Prop Foley (20 WAVs)**: Mastered directly from original project synthesis code in `game/scripts/build-tactile-sfx.py` (zero third-party recording dependencies).

The method names in sections 1 to 3 are those of the version each file was made for.

---

## 1. Whisper-Quiet Ambient Room Tone (`ambientGain = 0.032` FULL / `0` TABLETOP "Effects Only")

| Output File | Format / Dur / Size | Metrics (Peak / RMS) | Usage / Bus | Source Material & License |
|---|---:|---|---|---|
| `ambient_warroom.wav` | 22050 Hz 2ch · 24.00 s · 2067.2 KB | `-9.0 / -22.9 dB` | Ultra-quiet 680 Hz LP dark oak study room warmth in `FULL` mode (muted/stopped in `TABLETOP` Effects Only & `MUTE`). | **Internet Archive — USC Red Library** (CC0 1.0): `R10-03-Noisy Room Tone.mp3` (`Red_Library_Ambience_2`), `R23-33-Raining from Inside.mp3` (`Red_Library_Nature_Rain`). |

---

## 2. Hi-Fi 44.1 kHz Tabletop Foley SFX (`HP 45 Hz -> sfxGain = 0.34`, ZERO LP muffling)

### 2A. Recorded CC0 / Public Domain Foley (7 WAVs, `game/scripts/prepare-audio-assets.py`)

| Output File | Format / Dur / Size | Metrics (Peak / RMS) | Method & Gameplay Trigger | Source Material & License |
|---|---:|---|---|---|
| `sfx_card_deploy.wav` | 44100 Hz 1ch · 0.34 s · 29.3 KB | `-2.5 / -26.5 dB` | `playCardDeploy()` — Snappy card placement onto walnut desk (`gain × 0.72`). | **Kenney.nl Casino Audio** (CC0 1.0): `card-place-2.ogg`, `card-shove-1.ogg` + **Kenney.nl RPG Audio** (CC0 1.0): `book_place_1.ogg`. |
| `sfx_stamp_slam.wav` | 44100 Hz 1ch · 0.72 s · 62.1 KB | `-1.8 / -20.7 dB` | `playStampSlam()` / `playOverkillSlam()` / `playBossShatter()` — Authoritative walnut/rubber official desk stamp (`gain × 0.88`, weighted sub-slam on shocks, overkill splash, and Boss shatter). | **Kenney.nl Impact Sounds** (CC0 1.0): `impact_wood_heavy_001.ogg` + **Kenney.nl RPG Audio** (CC0 1.0): `book_close.ogg`, `metal_click.ogg` + **USC Red Library** (CC0 1.0): `R28-55-Thumps on Large Hollow Wooden Surface.mp3`, `R15-04-Newspaper Being Opened.mp3`. |
| `sfx_flip_click.wav` | 44100 Hz 1ch · 0.24 s · 20.7 KB | `-3.2 / -19.9 dB` | `playFlipClick()` / `playInterfaceClick()` / `playDialTick()` — Precision brass latch & ledger click (`gain × 0.64`). | **Kenney.nl RPG Audio** (CC0 1.0): `metal_latch.ogg`, `book_flip_1.ogg` + **Kenney.nl Interface Sounds** (CC0 1.0): `switch_002.wav`. |
| `sfx_pen_write.wav` | 44100 Hz 1ch · 1.72 s · 148.2 KB | `-4.9 / -24.0 dB` | `playPenWrite()` — Soft, silky cursive pen/graphite brush on cotton ledger paper (`gain × 0.22`, non-stacking `80 ms` fade-out, `160 ms` cooldown). | **Wikimedia Commons** (Public Domain): `Writing_with_feltpen.ogg` + **USC Red Library** (CC0 1.0): `R18-36-Scrub with Stiff Brush.mp3` (`Red_Library_Foley_Props_2`), `R04-33-Wrapping Paper.mp3` (`Red_Library_Foley_Props_1`). |
| `sfx_danger_pulse.wav` | 44100 Hz 1ch · 2.15 s · 185.2 KB | `-2.2 / -18.3 dB` | `playDangerPulse()` — Taut, punchy bronze gong & heavy studio warning impact (`gain × 0.76`). | **Kenney.nl Impact/RPG** (CC0 1.0): `impact_bell_heavy_000.ogg`, `door_close_3.ogg` + **Wikimedia Commons** (CC0 1.0): `Bell-ring.flac` + **USC Red Library** (CC0 1.0): `R05-02-Gong Hit.mp3`. |
| `sfx_victory.wav` | 44100 Hz 1ch · 3.75 s · 323.0 KB | `-2.0 / -17.8 dB` | `playVictory()` — Radiant acoustic French-horn triad & crystalline bronze chimes (`gain × 0.86`, ducks BGM). | **Wikimedia Commons** (CC0 1.0): `Pararira_v1_-_Horn_1_No_Mute_(D).wav`, `Pararira_v1_-_Horn_2_No_Mute_(G).wav`, `Bell-ring.flac` + **Kenney.nl Interface** (CC0 1.0): `confirmation_002.wav` + **USC Red Library** (CC0 1.0): `R04-40-Department Store Chimes.mp3`. |
| `sfx_defeat.wav` | 44100 Hz 1ch · 4.10 s · 353.2 KB | `-2.0 / -17.7 dB` | `playDefeat()` — Commanding cathedral bell, solemn bronze shimmer, heavy seal & minor horns (`gain × 0.86`, ducks BGM). | **USC Red Library** (CC0 1.0): `R04-41-Clock Tower Bells.mp3` + **Kenney.nl RPG** (CC0 1.0): `door_close_3.ogg` + **Wikimedia Commons** (CC0 1.0): `Bell-ring.flac`, `Pararira_v1_-_Horn_3_No_Mute_(F-).wav`, `Pararira_v1_-_Horn_1_No_Mute_(D).wav`. |

### 2B. Procedurally Mastered Tactile Mechanical & Miniature Prop Foley (20 WAVs, `game/scripts/build-tactile-sfx.py`)

Generated purely via deterministic physical modal synthesis & band-shaped micro-impulses in `game/scripts/build-tactile-sfx.py` (original project code, zero external audio samples). Five cues (`sfx_hover.wav`, `sfx_gold_clink.wav`, `sfx_wax_crack.wav`, `sfx_paper_burn.wav`, `sfx_ash_wind.wav`) procedurally replaced earlier recorded mixes on Dec 22 for razor-dry `< 3 ms` transient response; five cues (`sfx_card_dissolve.wav`, `sfx_stat_deduct.wav`, `sfx_statue_ct.wav`, `sfx_statue_fs.wav`, `sfx_statue_ro.wav`) were newly added on Dec 22.

| Output File | Format / Dur / Size | Metrics (Peak / RMS) | Origin | Method & Gameplay Trigger |
|---|---:|---|---|---|
| `sfx_hover.wav` | 44100 Hz 1ch · 0.10 s · 8.2 KB | `-6.0 / -20.3 dB` | Procedurally regenerated (`build-tactile-sfx.py`) | `playHover()` — Soft interface hover tick. |
| `sfx_gold_clink.wav` | 44100 Hz 1ch · 0.40 s · 34.5 KB | `-2.2 / -18.6 dB` | Procedurally regenerated (`build-tactile-sfx.py`) | `playGoldClink()` / `playDialLatch()` / `playProjectComplete()` / `playDamageRecovery()` — Two-stage steel-brass shield clasp lock + crystalline fifth resonance (`gain × 0.82`). |
| `sfx_wax_crack.wav` | 44100 Hz 1ch · 0.28 s · 24.2 KB | `-2.2 / -25.3 dB` | Procedurally regenerated (`build-tactile-sfx.py`) | `playWaxCrack()` / `playIncapacitateImpact()` / `playChainBreak()` — Instant (`< 2 ms`) dry brittle wax-seal fracture & micro-splinters (`gain × 0.76`). |
| `sfx_paper_burn.wav` | 44100 Hz 1ch · 0.38 s · 32.8 KB | `-2.2 / -24.7 dB` | Procedurally regenerated (`build-tactile-sfx.py`) | `playCurseExit(false)` — Dry parchment fracture + 7 discrete micro-ember pops + restrained bronze resolve (`gain × 0.72`). |
| `sfx_ash_wind.wav` | 44100 Hz 1ch · 0.36 s · 31.1 KB | `-2.4 / -19.0 dB` | Procedurally regenerated (`build-tactile-sfx.py`) | `playCurseExit(true)` — Crisp brass unlatch + 5 ascending crystalline micro-ratchet chimes for cleansed curses (`gain × 0.72`). |
| `sfx_card_dissolve.wav` | 44100 Hz 1ch · 0.44 s · 37.9 KB | `-2.0 / -21.6 dB` | New Dec 22 (`build-tactile-sfx.py`) | `playKillImpact(sweepStep)` / `playInstitutionStrike()` — Mechanical brass cancellation clamp slam + 6 staggered paper-strip shear snaps + liquidation brass chime (`gain × 0.90`, semitone pitch escalation across multi-kill sweeps). |
| `sfx_stat_deduct.wav` | 44100 Hz 1ch · 0.30 s · 25.9 KB | `-2.0 / -19.5 dB` | New Dec 22 (`build-tactile-sfx.py`) | `playStatueTouch(..., true)` / `playPropAir(..., true)` / `playDialLatch()` / `playIncapacitateImpact()` — Reverse-ratchet pawl slip + cast-iron detent dead-stop (`gain × 0.78`). |
| `sfx_statue_ct.wav` | 44100 Hz 1ch · 0.68 s · 58.6 KB | `-2.4 / -19.3 dB` | New Dec 22 (`build-tactile-sfx.py`) | `playStatueStory('CT')` — Miniature CT Candle inspection: dry match-strike ignition puff + antique brass ruler harmonic ping (`gain × 0.78`). |
| `sfx_statue_fs.wav` | 44100 Hz 1ch · 0.72 s · 62.1 KB | `-2.2 / -18.9 dB` | New Dec 22 (`build-tactile-sfx.py`) | `playStatueStory('FS')` — Miniature FS Vault inspection: 3 brass combination-tumbler ratchet clicks + solid 999.9 bullion clink (`gain × 0.80`). |
| `sfx_statue_ro.wav` | 44100 Hz 1ch · 0.74 s · 63.8 KB | `-2.2 / -24.4 dB` | New Dec 22 (`build-tactile-sfx.py`) | `playStatueStory('RO')` — Miniature RO Factory inspection: 4 brass flywheel wind-up clicks + miniature brass steam-valve chirp (`gain × 0.78`). |
| `sfx_card_hover.wav` | 44100 Hz 1ch · 0.14 s · 11.7 KB | `-7.0 / -21.1 dB` | Procedurally regenerated (`build-tactile-sfx.py`) | Hand-card hover (29 ms cooldown, 150 ms sweep window). |
| `sfx_ui_click_soft.wav` | 44100 Hz 1ch · 0.10 s · 8.2 KB | `-4.5 / -17.8 dB` | New (`build-tactile-sfx.py`) | `playInterfaceClick(false)` — Interface button press. |
| `sfx_ui_toggle_soft.wav` | 44100 Hz 1ch · 0.11 s · 9.1 KB | `-4.5 / -16.8 dB` | New (`build-tactile-sfx.py`) | `playInterfaceClick(true)` — Interface toggle. |
| `sfx_forbidden_buzz.wav` | 44100 Hz 1ch · 0.19 s · 16.4 KB | `-3.0 / -13.1 dB` | New (`build-tactile-sfx.py`) | `playForbiddenBuzz()` — Action not allowed (170 ms cooldown). |
| `sfx_land_heavy.wav` | 44100 Hz 1ch · 0.34 s · 29.3 KB | `-2.4 / -17.0 dB` | New (`build-tactile-sfx.py`) | `playCardLanding('unit' / 'regime')` — Heavy card landing. |
| `sfx_paper_settle.wav` | 44100 Hz 1ch · 0.20 s · 17.3 KB | `-5.0 / -23.9 dB` | New (`build-tactile-sfx.py`) | `playCardLanding('instant')` — Paper settling. |
| `sfx_dealer_motor.wav` | 44100 Hz 1ch · 2.10 s · 180.9 KB | `-7.0 / -19.6 dB` | New (`build-tactile-sfx.py`) | `startDealerMotor()` / `stopDealerMotor()` — The dealing machine's motor runs up, then hums (loops from 0.60 s). |
| `sfx_dealer_shot.wav` | 44100 Hz 1ch · 0.30 s · 25.9 KB | `-3.4 / -20.4 dB` | New (`build-tactile-sfx.py`) | `playDealerShot()` — The dealing machine throws a card. |
| `sfx_dealer_tick.wav` | 44100 Hz 1ch · 0.08 s · 7.4 KB | `-5.0 / -19.3 dB` | New (`build-tactile-sfx.py`) | `playDealerTick()` — Its head turns by one tooth. |
| `sfx_palm_slam.wav` | 44100 Hz 1ch · 0.42 s · 36.2 KB | `-2.4 / -18.0 dB` | New (`build-tactile-sfx.py`) | `playPalmSlam()` — The opponent's gloved hand comes down on a dealt card. |

### 2C. Additional Training & Card Slide Foley (6 WAVs, Kenney.nl Casino Audio — CC0 1.0)

Source collection and license: Kenney, **Casino Audio**, CC0 1.0 (<https://cc0-sounds.exi.software/download/kenney_casinoaudio/>). Converted to mono 44.1 kHz PCM16 WAV with DC removal, peak gain adjustment (`-2.4 dB`), and short fades.

| Output File | Format / Dur / Size | Metrics (Peak / RMS) | Method & Gameplay Trigger | Source File |
|---|---:|---|---|---|
| `sfx_cardSlide1.wav` | 44100 Hz 1ch · 0.60 s · 51.8 KB | `-2.4 / -27.7 dB` | `playPaperSlide(true)` / `playPracticeCard('ar1_indep_charter_draft')` | `Audio/cardSlide1.ogg` |
| `sfx_cardSlide4.wav` | 44100 Hz 1ch · 0.46 s · 39.6 KB | `-2.4 / -28.6 dB` | `playPaperSlide(false)` / `playPracticeCard('gl_ela_window')` | `Audio/cardSlide4.ogg` |
| `sfx_cardPlace2.wav` | 44100 Hz 1ch · 0.46 s · 39.6 KB | `-2.4 / -32.3 dB` | `playEnemyReveal()` / `playPracticeCard('gl_price_control')` | `Audio/cardPlace2.ogg` |
| `sfx_cardPlace3.wav` | 44100 Hz 1ch · 0.88 s · 76.1 KB | `-2.4 / -34.2 dB` | `playPracticeCard('gl_reserve_pool')` | `Audio/cardPlace3.ogg` |
| `sfx_cardShove1.wav` | 44100 Hz 1ch · 0.77 s · 66.0 KB | `-2.4 / -30.2 dB` | `playHitImpact()` / `playPracticeCard('gl_rate_hike')` | `Audio/cardShove1.ogg` |
| `sfx_cardFan1.wav` | 44100 Hz 1ch · 0.72 s · 62.1 KB | `-2.4 / -22.9 dB` | `playPageFlip()` / `playPracticeCard('curse_capital_flight')` | `Audio/cardFan1.ogg` |

---

## 3. Hi-Fi 44.1 kHz Non-Speech Themes (7 WAVs, `HP 55 Hz -> clean comp -> themeGain = 0.28`, `FULL` mode) + Dedicated Vintage Speech Theme (`radio_speech`)

All 8 clips are **4.70 s – 5.10 s** with smooth natural fade-out tails and `0.85 s` overlapping cross-dissolve in `AudioDirector.ts`. `radio_speech` is routed through its own dedicated warm vintage radio branch (`HP 220 Hz -> LP 3400 Hz -> gentle tape(3)`) strictly for three Argentine historical broadcast cards (`ar1_austral_plan`, `ar2_imf_blindaje`, `ar1_bcra_nationalize`). Desk statue inspections use the dedicated miniature Foley WAVs in Section 2B (`sfx_statue_ct/fs/ro.wav`).

| Output File | Format / Dur / Size | Metrics (Peak / RMS) | Theme Key & Mapped Cards / Events | Source Material & License |
|---|---:|---|---|---|
| `theme_policy_decree.wav` | 44100 Hz 1ch · 4.85 s · 417.8 KB | `-2.2 / -18.2 dB` | `policy_decree` — `gl_rate_hike`, `gl_fiscal_austerity`, `gl_price_control`, `gl_tax_bureau`, `ar1_price_commission`, `ar1_indep_charter_draft`, `intl_chile_float`, `intl_brazil_urv`, `intl_germany_rentenmark`. | **Kenney/CC0 Keyboard** (`keypress-001/003/005.wav`) + **Kenney Impact/RPG** (`impact_wood_heavy_001.ogg`, `book_close.ogg`, `door_close_3.ogg`) + **Wikimedia** (`Bell-ring.flac`, CC0) + **USC Red Library** (`R20-03`, `R15-04`, `R04-40`, CC0). |
| `theme_printing_press.wav` | 44100 Hz 1ch · 4.80 s · 413.5 KB | `-2.2 / -21.5 dB` | `printing_press` — `gl_deficit_print`, `ar2_patacones`, `em_fiscal_deficit`, `em_shadow_mint`, `em_rogue_scrip`, `curse_patacon`. | **Wikimedia Commons** (CC BY 4.0): `WWS_Heidelbergplatenpress.ogg` (96 kHz studio recording, Work with Sounds / Technisches Museum Wien) + **USC Red Library** (CC0 1.0): `R17-42`, `R15-04`, `R20-03`. |
| `theme_vault_lock.wav` | 44100 Hz 1ch · 4.75 s · 409.2 KB | `-2.0 / -22.5 dB` | `vault_lock` — `gl_reserve_pool`, `gl_ela_window`, `ar2_currency_board`, `intl_sweden_securum`, `intl_swiss_ela`, `em_vulture_fund`. | **Kenney RPG/Impact/CC0** (`metal_latch.ogg`, `metal_click.ogg`, `keypress-005.wav`, `draw_knife_1.ogg`, `door_close_3.ogg`, `door_close_1.ogg`, `impact_metal_heavy_001.ogg`) + **Wikimedia** (`Bell-ring.flac`, CC0) + **USC Red Library** (`R18-37`, `R09-01`, CC0). |
| `theme_atm_freeze.wav` | 44100 Hz 1ch · 4.70 s · 404.9 KB | `-2.2 / -20.5 dB` | `atm_freeze` — `gl_capital_control`, `ar1_plan_bonex`, `ar2_corralito`, `ar2_corralito_gate`. | **Kenney/CC0** (`keypress-001/003/005.wav`, `draw_knife_1.ogg`, `metal_latch.ogg`, `door_close_3.ogg`, `impact_metal_heavy_001.ogg`) + **Wikimedia** (`Bell-ring.flac`, CC0) + **USC Red Library** (`R18-37`, `R09-01`, CC0). |
| `theme_bell_default.wav` | 44100 Hz 1ch · 5.10 s · 439.3 KB | `-2.2 / -18.1 dB` | `bell_default` — `gl_fx_intervene`, `gl_debt_restructure`, `ar2_sovereign_default`, `em_sovereign_debt`, `em_credit_downgrade`. | **Wikimedia Commons** (CC0 1.0): `Bell-ring.flac` + **USC Red Library** (CC0 1.0): `R04-35-Brass Bell.mp3`, `R04-41-Clock Tower Bells.mp3`. |
| `theme_crowd_protest.wav` | 44100 Hz 1ch · 4.90 s · 422.1 KB | `-2.6 / -19.9 dB` | `crowd_protest` — `ar1_rodrigazo_adjust`, `ar2_pesification_shock`, `em_wage_price_spiral`, `em_parallel_dollar`, `em_bank_run_mob`, `em_panic_rumor`, `em_contagion_core`, `em_panic_selloff`. | **USC Red Library** (CC0 1.0): `R05-16-Large Crowd Rumble.mp3`, `R07-45-Low Murmurs.mp3`, `R15-04`, `R05-02` + **Kenney RPG** (`door_close_3.ogg`, `book_close.ogg`) + **Wikimedia** (`Bell-ring.flac`, CC0). |
| `theme_mist_whisper.wav` | 44100 Hz 1ch · 4.75 s · 409.2 KB | `-2.6 / -17.1 dB` | `mist_whisper` — `em_speculative_attack`, `em_flight_wave`, `curse_black_fx`, `curse_capital_flight`, `BOSS_ATTACK`, `CURSE_INJECTED`. | **USC Red Library** (CC0 1.0): `R22-19-Burst of Whistling Wind.mp3`, `R25-12-Large Plucked Bow on Wood.mp3`, `R15-04`, `R17-42` + **Wikimedia** (`Bell-ring.flac`, `Gong_or_bell_vibrant_(short).ogg`, CC0). |
| `theme_radio_speech.wav` | 22050 Hz 1ch · 5.10 s · 219.7 KB | `-3.2 / -23.5 dB` | `radio_speech` (**3 HISTORICAL BROADCAST CARDS**) — `ar1_austral_plan`, `ar2_imf_blindaje`, `ar1_bcra_nationalize`. | **USC Red Library** (CC0 1.0): `R04-40-Department Store Chimes.mp3`, `R17-47-Typewriter and Paper.mp3` + **Wikimedia Commons** (Public Domain): `1941_Roosevelt_speech_pearlharbor_p1.ogg`. |

---

## 4. Direct Source URLs & Licenses

### A. Kenney.nl Audio Packs & CC0 Mechanical Keyboard SFX (CC0 1.0 Universal, mirrored on GitHub)
License: <https://creativecommons.org/publicdomain/zero/1.0/> (Author: Kenney Vleugels, <https://kenney.nl>)
- Casino Audio (<https://cc0-sounds.exi.software/download/kenney_casinoaudio/>):
  - `cardSlide1.ogg`, `cardSlide4.ogg`, `cardPlace2.ogg`, `cardPlace3.ogg`, `cardShove1.ogg`, `cardFan1.ogg`
  - `https://raw.githubusercontent.com/latent-spaces/brag/main/skills/brag/assets/sfx/casino/card-place-2.ogg`
  - `https://raw.githubusercontent.com/latent-spaces/brag/main/skills/brag/assets/sfx/casino/card-shove-1.ogg`
- Mechanical Keyboard SFX (CC0 1.0):
  - `https://raw.githubusercontent.com/latent-spaces/brag/main/skills/brag/assets/sfx/keyboard/keypress-001.wav`
  - `https://raw.githubusercontent.com/latent-spaces/brag/main/skills/brag/assets/sfx/keyboard/keypress-003.wav`
  - `https://raw.githubusercontent.com/latent-spaces/brag/main/skills/brag/assets/sfx/keyboard/keypress-005.wav`
- RPG Audio:
  - `https://raw.githubusercontent.com/Boyquotes/kenney-rpg-audio-for-godot/main/addons/kenney%20rpg%20audio/book_place_1.ogg`
  - `https://raw.githubusercontent.com/Boyquotes/kenney-rpg-audio-for-godot/main/addons/kenney%20rpg%20audio/book_close.ogg`
  - `https://raw.githubusercontent.com/Boyquotes/kenney-rpg-audio-for-godot/main/addons/kenney%20rpg%20audio/book_flip_1.ogg`
  - `https://raw.githubusercontent.com/Boyquotes/kenney-rpg-audio-for-godot/main/addons/kenney%20rpg%20audio/metal_latch.ogg`
  - `https://raw.githubusercontent.com/Boyquotes/kenney-rpg-audio-for-godot/main/addons/kenney%20rpg%20audio/metal_click.ogg`
  - `https://raw.githubusercontent.com/Boyquotes/kenney-rpg-audio-for-godot/main/addons/kenney%20rpg%20audio/door_close_1.ogg`
  - `https://raw.githubusercontent.com/Boyquotes/kenney-rpg-audio-for-godot/main/addons/kenney%20rpg%20audio/door_close_3.ogg`
  - `https://raw.githubusercontent.com/Boyquotes/kenney-rpg-audio-for-godot/main/addons/kenney%20rpg%20audio/draw_knife_1.ogg`
- Impact Sounds:
  - `https://raw.githubusercontent.com/Boyquotes/kenney-impact-sounds-for-godot/main/addons/kenney%20impact%20sounds/impact_wood_heavy_001.ogg`
  - `https://raw.githubusercontent.com/Boyquotes/kenney-impact-sounds-for-godot/main/addons/kenney%20impact%20sounds/impact_metal_heavy_001.ogg`
  - `https://raw.githubusercontent.com/Boyquotes/kenney-impact-sounds-for-godot/main/addons/kenney%20impact%20sounds/impact_bell_heavy_000.ogg`
- Interface Sounds:
  - `https://raw.githubusercontent.com/Calinou/kenney-interface-sounds/master/addons/kenney_interface_sounds/switch_002.wav`
  - `https://raw.githubusercontent.com/Calinou/kenney-interface-sounds/master/addons/kenney_interface_sounds/confirmation_002.wav`

### B. Wikimedia Commons (CC0 1.0 / Public Domain / CC BY 4.0)
- `https://upload.wikimedia.org/wikipedia/commons/b/b2/Bell-ring.flac` — **CC0 1.0 Universal** (96 kHz studio lossless bronze bell)
- `https://upload.wikimedia.org/wikipedia/commons/4/42/Gong_or_bell_vibrant_%28short%29.ogg` — **CC0 1.0 Universal**
- `https://upload.wikimedia.org/wikipedia/commons/c/c7/Pararira_v1_-_Horn_1_No_Mute_%28D%29.wav` — **CC0 1.0 Universal**
- `https://upload.wikimedia.org/wikipedia/commons/2/2c/Pararira_v1_-_Horn_2_No_Mute_%28G%29.wav` — **CC0 1.0 Universal**
- `https://upload.wikimedia.org/wikipedia/commons/e/ef/Pararira_v1_-_Horn_3_No_Mute_%28F-%29.wav` — **CC0 1.0 Universal**
- `https://upload.wikimedia.org/wikipedia/commons/4/46/1941_Roosevelt_speech_pearlharbor_p1.ogg` — **Public Domain** (U.S. Government / Franklin D. Roosevelt historical radio address)
- `https://upload.wikimedia.org/wikipedia/commons/a/a4/Writing_with_feltpen.ogg` — **Public Domain** (Real-world felt/fountain-pen cursive writing on paper)
- `https://upload.wikimedia.org/wikipedia/commons/5/55/WWS_Heidelbergplatenpress.ogg` — **CC BY 4.0** (96 kHz studio recording, Work with Sounds / Technisches Museum Wien, <https://creativecommons.org/licenses/by/4.0/>)

### C. Internet Archive — USC Cinema / Sunset Editorial *Red Library* (CC0 1.0 Universal)
License: <https://creativecommons.org/publicdomain/zero/1.0/>
- `https://archive.org/download/Red_Library_Ambience_2/R10-03-Noisy%20Room%20Tone.mp3`
- `https://archive.org/download/Red_Library_Nature_Rain/R23-33-Raining%20from%20Inside.mp3`
- `https://archive.org/download/Red_Library_Nature_Wind/R22-19-Burst%20of%20Whistling%20Wind.mp3`
- `https://archive.org/download/Red_Library_Impacts/R28-55-Thumps%20on%20Large%20Hollow%20Wooden%20Surface.mp3`
- `https://archive.org/download/Red_Library_Foley_Props_1/R04-33-Wrapping%20Paper.mp3`
- `https://archive.org/download/Red_Library_Foley_Props_1/R15-04-Newspaper%20Being%20Opened.mp3`
- `https://archive.org/download/Red_Library_Foley_Props_2/R17-42-Paper%20Rattling.mp3`
- `https://archive.org/download/Red_Library_Foley_Props_2/R18-36-Scrub%20with%20Stiff%20Brush.mp3`
- `https://archive.org/download/Red_Library_Foley_Props_3/R25-12-Large%20Plucked%20Bow%20on%20Wood.mp3`
- `https://archive.org/download/Red_Library_Music/R05-02-Gong%20Hit.mp3`
- `https://archive.org/download/Red_Library_Bells_Horns_Whistles/R04-35-Brass%20Bell.mp3`
- `https://archive.org/download/Red_Library_Bells_Horns_Whistles/R04-41-Clock%20Tower%20Bells.mp3`
- `https://archive.org/download/Red_Library_Bells_Horns_Whistles/R04-40-Department%20Store%20Chimes.mp3`
- `https://archive.org/download/Red_Library_Communications/R17-47-Typewriter%20and%20Paper.mp3`
- `https://archive.org/download/Red_Library_Communications/R20-03-Pull%20Paper%20Out%20of%20Typewriter.mp3`
- `https://archive.org/download/Red_Library_Doors/R09-01-Metal%20Door%20Slam.mp3`
- `https://archive.org/download/Red_Library_Doors/R18-37-Sliding%20Metal%20Door%20Closes.mp3`
- `https://archive.org/download/Red_Library_Crowds_Indoor_1/R05-16-Large%20Crowd%20Rumble.mp3`
- `https://archive.org/download/Red_Library_Crowds_Indoor_2/R07-45-Low%20Murmurs.mp3`
