import type { CardId, StatKey } from '../engine/types';
import type { CardFlightStyle } from '../sequencer/types';
import {
  BgmEngine,
  LOOP_PAD_SEC,
  type BgmBattlePhase,
  type BgmSceneMode,
  type BgmTensionLevel,
} from './BgmEngine';

export type AudioMode = 'FULL' | 'TABLETOP' | 'MUTE';
export type AudioSceneMode = BgmSceneMode;
export type AudioBattleTension = BgmTensionLevel;
export type AudioBattlePhase = BgmBattlePhase;

/** How much of the room answers: right under the lamp, across the table, elsewhere in the building */
type Room = 'near' | 'mid' | 'far';

/**
 * Every sound of the table: how many takes there are to choose from, and how much room it gets.
 * The files are `assets/audio/fx/<name>.flac`, or `<name>_1.flac` and up. `scripts/build_sfx.py` makes them, each already
 * as loud as it should be next to the others and starting with its contact, so it can be fired on the frame that shows it.
 */
const CUES = {
  card_touch: [5, 'near'],
  card_lift: [3, 'near'],
  card_place: [4, 'near'],
  card_slam: [3, 'mid'],
  card_riffle: [2, 'near'],
  paper_tear: [2, 'near'],
  paper_lift: [1, 'near'],
  paper_land: [1, 'near'],
  paper_crush: [1, 'near'],
  stamp: [2, 'mid'],
  lever_loose: [2, 'near'],
  lever_strain: [2, 'near'],
  lever_back: [1, 'near'],
  lever_slam: [1, 'mid'],
  lever_up: [1, 'mid'],
  switch: [4, 'near'],
  switch_touch: [3, 'near'],
  relay: [3, 'near'],
  locked: [2, 'near'],
  flap: [5, 'mid'],
  flap_lock: [2, 'mid'],
  tube_on: [1, 'mid'],
  ratchet: [5, 'near'],
  gauge_stop: [2, 'mid'],
  gauge_drop: [2, 'mid'],
  gauge_tap: [3, 'near'],
  candle: [1, 'near'],
  bars: [1, 'near'],
  works: [1, 'near'],
  dealer_motor: [1, 'mid'],
  dealer_shot: [3, 'mid'],
  dealer_tick: [4, 'mid'],
  card_turned: [3, 'mid'],
  finger_tap: [4, 'mid'],
  hit: [3, 'mid'],
  kill: [3, 'mid'],
  shield: [2, 'mid'],
  chain: [1, 'mid'],
  gold: [3, 'near'],
  boom: [1, 'far'],
  burn: [1, 'near'],
  blow_away: [1, 'near'],
  threat: [1, 'far'],
  threat_guard: [1, 'far'],
  pressure: [1, 'mid'],
  shatter: [1, 'far'],
  rebuilt: [1, 'mid'],
  victory: [1, 'far'],
  defeat: [1, 'far'],
  type_key: [6, 'near'],
  type_return: [1, 'near'],
  about_decree: [1, 'mid'],
  about_vault: [1, 'mid'],
  about_press: [1, 'mid'],
  about_freeze: [1, 'mid'],
  about_bell: [1, 'far'],
  about_crowd: [1, 'far'],
  about_wind: [1, 'far'],
  about_radio: [1, 'mid'],
  far: [4, 'far'],
} as const satisfies Record<string, readonly [takes: number, room: Room]>;

export type AudioSfxKey = keyof typeof CUES;

const FX = './assets/audio/fx/';
const filesOf = (name: AudioSfxKey): string[] => {
  const takes = CUES[name][0];
  return takes === 1 ? [`${FX}${name}.flac`] : Array.from({ length: takes }, (_, i) => `${FX}${name}_${i + 1}.flac`);
};

/** What the menus need; the rest is fetched when a match begins */
const MENU_CUES: AudioSfxKey[] = [
  'switch', 'switch_touch', 'relay', 'tube_on', 'boom', 'card_touch', 'card_riffle', 'dealer_tick', 'dealer_shot', 'paper_lift', 'paper_land', 'lever_slam', 'locked', 'type_key',
];
/** The first thing anybody hears: the lamp over the table */
const HOUSE_LIGHTS: AudioSfxKey[] = ['relay', 'tube_on', 'boom'];
/** Later than this after the light, its sound would only be odd */
const HOUSE_LIGHTS_LATE_MS = 300;

export type AudioThemeKey =
  | 'atm_freeze'
  | 'crowd_protest'
  | 'radio_speech'
  | 'printing_press'
  | 'vault_lock'
  | 'bell_default'
  | 'mist_whisper'
  | 'policy_decree';

/** One breath of what a card is about, under the sound of the card itself */
const THEME_CUES: Record<AudioThemeKey, AudioSfxKey> = {
  atm_freeze: 'about_freeze',
  crowd_protest: 'about_crowd',
  radio_speech: 'about_radio',
  printing_press: 'about_press',
  vault_lock: 'about_vault',
  bell_default: 'about_bell',
  mist_whisper: 'about_wind',
  policy_decree: 'about_decree',
};

export interface PlayThemeOptions {
  /** Optional relative cue gain multiplier (e.g. `0.78` for softer enemy/crisis triggers). */
  gainScale?: number;
}

/** Which of them each card is about */
export const CARD_AUDIO_THEME_MAP: Record<CardId, AudioThemeKey> = {
  // Global (16) — zero human speech on generic policy cards
  gl_deficit_print: 'printing_press',
  gl_rate_hike: 'policy_decree',
  gl_fiscal_austerity: 'policy_decree',
  gl_fx_intervene: 'bell_default',
  gl_price_control: 'policy_decree',
  gl_reserve_pool: 'vault_lock',
  gl_ela_window: 'vault_lock',
  gl_tax_bureau: 'policy_decree',
  gl_capital_control: 'atm_freeze',
  gl_debt_restructure: 'bell_default',
  gl_policy_committee: 'policy_decree',
  gl_clearing_house: 'vault_lock',
  gl_forward_guidance: 'policy_decree',
  gl_reserve_release: 'vault_lock',
  gl_emergency_decree: 'policy_decree',
  gl_zero_deficit_anchor: 'bell_default',

  // Argentina Stage 1 (6)
  ar1_bcra_nationalize: 'radio_speech', // Iconic historic Argentine broadcast #1
  ar1_rodrigazo_adjust: 'crowd_protest',
  ar1_austral_plan: 'radio_speech', // Iconic historic Argentine broadcast #2
  ar1_price_commission: 'policy_decree',
  ar1_plan_bonex: 'atm_freeze',
  ar1_indep_charter_draft: 'policy_decree',

  // Argentina Stage 2 (6 + 1 token)
  ar2_currency_board: 'vault_lock',
  ar2_imf_blindaje: 'radio_speech', // Iconic historic Argentine broadcast #3
  ar2_patacones: 'printing_press',
  ar2_corralito: 'atm_freeze',
  ar2_sovereign_default: 'bell_default',
  ar2_pesification_shock: 'crowd_protest',
  ar2_corralito_gate: 'atm_freeze',

  // Cross-Country Comparators (9)
  intl_chile_float: 'policy_decree',
  intl_chile_copper_fund: 'vault_lock',
  intl_sweden_securum: 'vault_lock',
  intl_brazil_urv: 'policy_decree',
  intl_germany_rentenmark: 'policy_decree',
  intl_germany_kfw: 'vault_lock',
  intl_germany_dm_reform: 'policy_decree',
  intl_swiss_ela: 'vault_lock',
  intl_swiss_swap_line: 'vault_lock',

  // Enemy Minions (20: 18 main + 2 spawned tokens)
  em_fiscal_deficit: 'printing_press',
  em_wage_price_spiral: 'crowd_protest',
  em_parallel_dollar: 'crowd_protest',
  em_sovereign_debt: 'bell_default',
  em_bank_run_mob: 'crowd_protest',
  em_speculative_attack: 'mist_whisper',
  em_flight_wave: 'mist_whisper',
  em_credit_downgrade: 'bell_default',
  em_panic_rumor: 'crowd_protest',
  em_vulture_fund: 'vault_lock',
  em_contagion_core: 'crowd_protest',
  em_shadow_mint: 'printing_press',
  em_panic_selloff: 'crowd_protest',
  em_rogue_scrip: 'printing_press',
  em_supply_bottleneck: 'atm_freeze',
  em_capital_strike: 'atm_freeze',
  em_margin_call: 'bell_default',
  em_policy_gridlock: 'crowd_protest',
  em_credit_crunch: 'atm_freeze',
  em_debt_spiral_core: 'bell_default',

  // Enemy Ongoing Regimes (2)
  em_regime_stagflation: 'crowd_protest',
  em_regime_dollar_squeeze: 'atm_freeze',

  // Curses (3)
  curse_patacon: 'printing_press',
  curse_black_fx: 'mist_whisper',
  curse_capital_flight: 'mist_whisper',
};

// Bumped to v2 so any stale 'MUTE' persisted in Round 1 testing never silences real users.
const STORAGE_KEY = 'ar_macro_game_audio_mode_v2';

const MASTER_GAIN = 0.92;
const MUSIC_GAIN = 0.42;
const SFX_GAIN = 1.25;
const ROOM_TONE_GAIN = 0.8;
const ROOM_TONE_URL = './assets/audio/music/room.mp3';
const ROOM_TONE_SEC = 24;
/** Sends into the echo; its own return is set so that 1 makes it as loud as the sound itself */
const ROOM_SEND: Record<Room, number> = { near: 0.17, mid: 0.3, far: 0.6 };
const ECHO_RETURN = 0.1;
/** Browsers lift what goes through a compressor by a fixed amount (1.19 with these settings); this takes it back */
const LIMITER_TRIM = 0.84;

/** The film and the training entrance bring their own silence */
export const COVER_FADE_OUT_SEC = 0.22;
export const COVER_FADE_IN_SEC = 0.6;

/** The table is about this wide on either side of its middle, and is heard a little narrower than it looks */
const TABLE_HALF = 7.3;
const STAGE_WIDTH = 0.62;
const GAUGES_X = -4.4;
const DEALER_X = -3.5;
const LEVER_X = 3.72;
const SHREDDER_X = 5.56;

const HOVER_COOLDOWN_MS = 38;
/** Short enough for five cards swept in one stroke to overlap into a continuous riffle. */
const CARD_HOVER_COOLDOWN_MS = 29;
/** Strokes closer together than this belong to one sweep and are played slightly softer. */
const CARD_HOVER_SWEEP_MS = 150;
const FORBIDDEN_COOLDOWN_MS = 170;
/** Text may appear faster than a hand can type; the keys are heard at the speed of a hand */
const TYPE_KEY_COOLDOWN_MS = 58;
/** Blows closer together than this belong to one chain; each lands harder than the one before */
const CHAIN_DECAY_MS = 4500;
const CHAIN_LENGTH = 5;

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const nowMs = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
const slotToX = (slotNorm?: number) => (Number.isFinite(slotNorm) ? clamp(slotNorm!, -1, 1) * 3.4 : 0);

interface PlayOptions {
  /** Speed: 1 as recorded, lower is bigger and heavier */
  rate?: number;
  level?: number;
  /** Where it happens, in table units from left to right */
  x?: number;
  /** A certain take instead of any */
  take?: number;
  /** Seconds from now */
  after?: number;
  /** How far the music steps back, and for how long */
  duck?: [depth: number, seconds: number];
}

interface Voice {
  source: AudioBufferSourceNode;
  gain: GainNode;
}

type AudioModeListener = (mode: AudioMode) => void;

function detectQueryMute(): boolean {
  try {
    if (typeof window !== 'undefined' && window.location && typeof window.location.search === 'string') {
      const params = new URLSearchParams(window.location.search);
      const val = params.get('mute');
      return val === '1' || val === 'true';
    }
  } catch {
    // Ignore non-browser environments
  }
  return false;
}

function readPersistedMode(): AudioMode {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved === 'FULL' || saved === 'TABLETOP' || saved === 'MUTE') {
        return saved;
      }
    }
  } catch {
    // Ignore storage restriction in sandboxed/headless environments
  }
  return 'FULL';
}

function writePersistedMode(mode: AudioMode): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(STORAGE_KEY, mode);
    }
  } catch {
    // Ignore storage errors
  }
}

/**
 * Everything that can be heard:
 *
 *   effects -> pan ---------------> effects bus \
 *                 \-> near/mid/far -> one echo -/ \
 *   score (BgmEngine) \                            +-> limiter -> master
 *   room tone ---------+-> cover ------------------/
 *
 * FULL plays all of it, TABLETOP only the effects, MUTE nothing.
 */
export class AudioDirector {
  private mode: AudioMode;
  private sceneMode: AudioSceneMode = 'menu';
  private coverSilent = false;
  private backgroundPaused = false;
  private wasRunning = false;

  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private effects: GainNode | null = null;
  private sends: Record<Room, GainNode> | null = null;
  /** 0 while something else is meant to be heard alone; the score and the room tone go through it */
  private cover: GainNode | null = null;
  private music: GainNode | null = null;
  private roomTone: GainNode | null = null;
  private roomToneSource: AudioBufferSourceNode | null = null;
  private readonly bgm = new BgmEngine(null, null);

  private buffers = new Map<AudioSfxKey, AudioBuffer[]>();
  private loading = new Map<AudioSfxKey, Promise<void>>();
  private lastTake = new Map<AudioSfxKey, number>();
  private warmed = false;
  private listeners = new Set<AudioModeListener>();
  private farTimer: ReturnType<typeof setTimeout> | null = null;

  private lastHoverAt = -Infinity;
  private lastCardHoverAt = -Infinity;
  private lastForbiddenAt = -Infinity;
  private lastRatchetAt = -Infinity;
  private lastKeyAt = -Infinity;
  private chain = 0;
  private lastChainAt = -Infinity;

  constructor(initialMode?: AudioMode) {
    const mutedByQuery = initialMode === undefined && detectQueryMute();
    this.mode = initialMode ?? (mutedByQuery ? 'MUTE' : readPersistedMode());
    // Keep Web Audio and music decoding off the critical path until an actual gesture.
    this.bindGestureUnlock();
  }

  // --- what is on ----------------------------------------------------------------------------------------------------

  public getMode(): AudioMode {
    return this.mode;
  }

  public setMode(next: AudioMode): void {
    if (this.mode === next) return;
    this.mode = next;
    writePersistedMode(next);
    this.stopStatueStory();
    if (next !== 'FULL') {
      this.bgm.stop(0.4);
      this.stopRoomTone(0.35);
    }
    if (this.ctx && this.master) this.master.gain.setTargetAtTime(next === 'MUTE' ? 0 : MASTER_GAIN, this.ctx.currentTime, 0.04);
    if (next !== 'MUTE') this.wake(0.9);
    for (const fn of this.listeners) {
      try {
        fn(next);
      } catch {
        // Ignore subscriber error
      }
    }
  }

  public cycleMode(): AudioMode {
    const order: AudioMode[] = ['FULL', 'TABLETOP', 'MUTE'];
    const next = order[(order.indexOf(this.mode) + 1) % order.length];
    this.setMode(next);
    return next;
  }

  public subscribe(listener: AudioModeListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public getSceneMode(): AudioSceneMode {
    return this.sceneMode;
  }

  public setSceneMode(mode: AudioSceneMode): void {
    if (this.sceneMode === mode) return;
    this.sceneMode = mode;
    this.bgm.setSceneMode(mode);
    if (mode === 'menu') this.fadeOut(this.theme, 0.22);
    if (this.ctx?.state === 'running') this.warm();
    this.scheduleFar();
  }

  /** The player's move, the settlement, or the end: the machines behind the table work accordingly */
  public setBattlePhase(phase: AudioBattlePhase): void {
    this.bgm.setBattlePhase(phase);
  }

  public getBattlePhase(): AudioBattlePhase {
    return this.bgm.getBattlePhase();
  }

  public setBattleTension(level: AudioBattleTension): void {
    this.bgm.setBattleTension(level);
  }

  public getBattleTension(): AudioBattleTension {
    return this.bgm.getBattleTension();
  }

  /** Something is held in front of the table: the score goes behind it */
  public setBriefingMuffled(active: boolean): void {
    this.bgm.setBriefingMuffled(Boolean(active));
  }

  public getBriefingMuffled(): boolean {
    return this.bgm.getBriefingMuffled();
  }

  /** No score and no room while a film or an entrance is up; interface sounds stay. */
  public setCoverSilence(silent: boolean, fadeInSec = COVER_FADE_IN_SEC): void {
    const next = Boolean(silent);
    if (this.coverSilent === next) return;
    this.coverSilent = next;
    if (next) {
      this.stopStatueStory();
      this.fadeOut(this.theme, COVER_FADE_OUT_SEC);
    }
    this.scheduleFar();
    if (!this.ctx || !this.cover) return;
    const now = this.ctx.currentTime;
    const { gain } = this.cover;
    const from = gain.value;
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(from, now);
    gain.linearRampToValueAtTime(next ? 0 : 1, now + (next ? COVER_FADE_OUT_SEC : fadeInSec));
  }

  public getCoverSilence(): boolean {
    return this.coverSilent;
  }

  public isBackgroundPaused(): boolean {
    return this.backgroundPaused;
  }

  /** The tab is out of sight: everything freezes where it is, and goes on from there */
  public setBackgroundPaused(paused: boolean): void {
    const next = Boolean(paused);
    if (this.backgroundPaused === next) return;
    this.backgroundPaused = next;
    this.scheduleFar();
    if (!this.ctx) return;
    if (next) {
      this.wasRunning = this.ctx.state === 'running';
      if (this.wasRunning) void this.ctx.suspend().catch(() => {});
    } else if (this.wasRunning && this.mode !== 'MUTE') {
      void this.ctx.resume().catch(() => {});
    }
  }

  // --- waking up -----------------------------------------------------------------------------------------------------

  private bindGestureUnlock(): void {
    if (typeof window === 'undefined') return;
    const onGesture = () => this.unlock();
    for (const ev of ['pointerdown', 'pointerup', 'mousedown', 'click', 'touchstart', 'keydown'] as const) {
      window.addEventListener(ev, onGesture, { capture: true, passive: true });
    }
  }

  public unlock(): void {
    if (this.ctx?.state === 'running' && this.warmed && (this.mode !== 'FULL' || this.bgm.isWantPlaying())) return;
    this.wake(1.2);
  }

  private wake(fadeSec: number): void {
    if (this.mode === 'MUTE' || this.backgroundPaused) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const begin = () => {
      if (ctx.state !== 'running' || this.mode === 'MUTE' || this.backgroundPaused) return;
      this.warm();
      if (this.mode !== 'FULL') return;
      if (!this.bgm.isWantPlaying()) this.bgm.start(fadeSec);
      void this.startRoomTone(fadeSec);
      this.scheduleFar();
    };
    if (ctx.state === 'running') begin();
    else void ctx.resume().then(begin).catch(() => {});
  }

  private ensureContext(): AudioContext | null {
    if (this.ctx) return this.ctx;
    if (typeof window === 'undefined') return null;
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    try {
      const ctx = new Ctor();
      const gain = (value: number, to: AudioNode) => {
        const node = ctx.createGain();
        node.gain.value = value;
        node.connect(to);
        return node;
      };
      const master = gain(this.mode === 'MUTE' ? 0 : MASTER_GAIN, ctx.destination);
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -3.5;
      limiter.knee.value = 3;
      limiter.ratio.value = 20;
      limiter.attack.value = 0.001;
      limiter.release.value = 0.09;
      limiter.connect(gain(LIMITER_TRIM, master));

      const effects = gain(SFX_GAIN, limiter);
      const echo = ctx.createConvolver();
      echo.normalize = false;
      echo.connect(gain(ECHO_RETURN, effects));
      void this.fetchBuffer(`${FX}room.flac`, ctx).then((ir) => {
        if (ir) echo.buffer = ir;
      });

      const cover = gain(this.coverSilent ? 0 : 1, limiter);
      this.sends = { near: gain(ROOM_SEND.near, echo), mid: gain(ROOM_SEND.mid, echo), far: gain(ROOM_SEND.far, echo) };
      this.music = gain(MUSIC_GAIN, cover);
      this.roomTone = gain(0, cover);
      this.ctx = ctx;
      this.master = master;
      this.effects = effects;
      this.cover = cover;
      ctx.addEventListener?.('statechange', () => {
        // Some browsers resume on their own when the device changes
        if (this.backgroundPaused && ctx.state === 'running') void ctx.suspend().catch(() => {});
      });
      this.bgm.attach(ctx, this.music);
      return ctx;
    } catch {
      return null;
    }
  }

  private readonly early = new Map<string, Promise<ArrayBuffer | null>>();

  private async fetchBuffer(url: string, ctx: AudioContext, priority?: 'low'): Promise<AudioBuffer | null> {
    try {
      const early = await this.early.get(url);
      this.early.delete(url);
      if (early) return await ctx.decodeAudioData(early);
      const res = await fetch(url, { priority } as RequestInit);
      return res.ok ? await ctx.decodeAudioData(await res.arrayBuffer()) : null;
    } catch {
      return null;
    }
  }

  private load(name: AudioSfxKey, priority?: 'low'): Promise<void> {
    const ctx = this.ctx;
    if (!ctx || typeof fetch !== 'function' || this.buffers.has(name)) return Promise.resolve();
    let request = this.loading.get(name);
    if (!request) {
      request = Promise.all(filesOf(name).map((url) => this.fetchBuffer(url, ctx, priority))).then((all) => {
        const takes = all.filter((b): b is AudioBuffer => b !== null);
        if (takes.length === all.length) this.buffers.set(name, takes);
        this.loading.delete(name);
      });
      this.loading.set(name, request);
    }
    return request;
  }

  /** The menus' sounds at once; the table's quietly, a few at a time, so they never hold up what is to be seen */
  private warm(): void {
    if (!this.warmed) {
      this.warmed = true;
      for (const name of MENU_CUES) void this.load(name);
    }
    if (this.sceneMode !== 'battle') return;
    const rest = (Object.keys(CUES) as AudioSfxKey[]).filter((name) => !this.buffers.has(name));
    const worker = async () => {
      for (let name = rest.shift(); name; name = rest.shift()) await this.load(name, 'low');
    };
    void worker();
    void worker();
    void worker();
  }

  // --- the room ------------------------------------------------------------------------------------------------------

  private async startRoomTone(fadeSec: number): Promise<void> {
    const { ctx, roomTone } = this;
    if (!ctx || !roomTone || this.roomToneSource) return;
    const source = ctx.createBufferSource();
    this.roomToneSource = source;
    const buffer = await this.fetchBuffer(ROOM_TONE_URL, ctx, 'low');
    if (!buffer || this.roomToneSource !== source) {
      if (this.roomToneSource === source) this.roomToneSource = null;
      return;
    }
    source.buffer = buffer;
    source.loop = true;
    source.loopStart = LOOP_PAD_SEC;
    source.loopEnd = LOOP_PAD_SEC + ROOM_TONE_SEC;
    source.connect(roomTone);
    source.start(0, LOOP_PAD_SEC);
    roomTone.gain.cancelScheduledValues(ctx.currentTime);
    roomTone.gain.setTargetAtTime(ROOM_TONE_GAIN, ctx.currentTime, Math.max(0.1, fadeSec / 3));
  }

  private stopRoomTone(fadeSec: number): void {
    const source = this.roomToneSource;
    this.roomToneSource = null;
    if (!source?.buffer || !this.ctx || !this.roomTone) return;
    const now = this.ctx.currentTime;
    this.roomTone.gain.cancelScheduledValues(now);
    this.roomTone.gain.setTargetAtTime(0, now, fadeSec / 4);
    source.stop(now + fadeSec);
  }

  /** Every now and then something moves elsewhere in the building */
  private scheduleFar(): void {
    if (this.farTimer !== null) clearTimeout(this.farTimer);
    this.farTimer = null;
    const audible = () => this.mode === 'FULL' && this.sceneMode === 'battle' && !this.coverSilent && !this.backgroundPaused;
    if (!audible() || this.ctx?.state !== 'running') return;
    this.farTimer = setTimeout(() => {
      if (audible()) this.play('far', { x: (Math.random() * 2 - 1) * 9, level: 0.6 + Math.random() * 0.4, rate: 0.85 + Math.random() * 0.25 });
      this.scheduleFar();
    }, 14000 + Math.random() * 21000);
  }

  // --- playing one sound ---------------------------------------------------------------------------------------------

  private play(name: AudioSfxKey, options: PlayOptions = {}): Voice | null {
    if (this.mode === 'MUTE' || this.backgroundPaused) return null;
    const ctx = this.ensureContext();
    if (!ctx || !this.effects || !this.sends) return null;
    if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
    const takes = this.buffers.get(name);
    if (!takes) {
      void this.load(name);
      return null;
    }
    let take = options.take ?? Math.floor(Math.random() * takes.length);
    if (options.take === undefined && take === this.lastTake.get(name)) take += 1;
    take %= takes.length;
    this.lastTake.set(name, take);

    const source = ctx.createBufferSource();
    source.buffer = takes[take];
    // No two are ever quite alike: a little faster or slower, a little louder or softer
    source.playbackRate.value = (options.rate ?? 1) * (0.97 + Math.random() * 0.06);
    const gain = ctx.createGain();
    gain.gain.value = (options.level ?? 1) * 10 ** ((Math.random() * 2 - 1) / 20);
    let out: AudioNode = source.connect(gain);
    if (typeof ctx.createStereoPanner === 'function') {
      const pan = ctx.createStereoPanner();
      pan.pan.value = clamp((options.x ?? 0) / TABLE_HALF, -1.2, 1.2) * STAGE_WIDTH;
      out = gain.connect(pan);
    }
    out.connect(this.effects);
    out.connect(this.sends[CUES[name][1]]);
    source.onended = () => out.disconnect();
    source.start(ctx.currentTime + (options.after ?? 0));
    if (options.duck) this.bgm.duck(...options.duck);
    return { source, gain };
  }

  private fadeOut(voice: Voice | null, sec: number): void {
    if (!voice || !this.ctx) return;
    const now = this.ctx.currentTime;
    voice.gain.gain.setTargetAtTime(0, now, sec / 4);
    try {
      voice.source.stop(now + sec);
    } catch {
      // It has ended by itself
    }
  }

  public resetComboPitch(): void {
    this.chain = 0;
    this.lastChainAt = -Infinity;
  }

  /** 0 for the first blow of a chain, 1 from the fifth on */
  private nextInChain(step?: number): number {
    const now = nowMs();
    if (now - this.lastChainAt > CHAIN_DECAY_MS) this.chain = 0;
    this.lastChainAt = now;
    const at = Math.max(this.chain, step ?? 0);
    this.chain = at + 1;
    return Math.min(1, at / (CHAIN_LENGTH - 1));
  }

  // --- interface -----------------------------------------------------------------------------------------------------

  /** Mouse motion cannot unlock audio, and a sound that is late is worse than none */
  private get awake(): boolean {
    return this.ctx?.state === 'running';
  }

  public playInterfaceClick(toggle: boolean): void {
    this.play('switch', { rate: toggle ? 1.12 : 1 });
  }

  public playHover(slotNorm?: number): void {
    if (!this.awake || nowMs() - this.lastHoverAt < HOVER_COOLDOWN_MS) return;
    this.lastHoverAt = nowMs();
    this.play('switch_touch', { x: slotToX(slotNorm) });
  }

  /** It is bolted: a rattle against the lock */
  public playForbiddenBuzz(): void {
    if (nowMs() - this.lastForbiddenAt < FORBIDDEN_COOLDOWN_MS) return;
    this.lastForbiddenAt = nowMs();
    this.play('locked');
  }

  public playFlipClick(): void {
    this.play('relay');
  }

  /** A sheet or a folder is taken up, or put back */
  public playPaperSlide(opening = true): void {
    this.play(opening ? 'paper_lift' : 'paper_land', { level: opening ? 0.9 : 0.6 });
  }

  public playPageFlip(tabIndex = 0): void {
    this.play('card_riffle', { rate: 0.96 + clamp(tabIndex, 0, 3) * 0.04, level: 0.8 });
  }

  public playPenWrite(): void {
    this.play('card_touch', { rate: 0.8 });
  }

  public playTypeKey(): void {
    if (nowMs() - this.lastKeyAt < TYPE_KEY_COOLDOWN_MS) return;
    this.lastKeyAt = nowMs();
    this.play('type_key', { x: Math.random() * 2 - 1, level: 0.8 + Math.random() * 0.2 });
  }

  /** A line whose letters fall at known times, in seconds from now. The sound clock strikes them, however busy the page is. */
  public playTypedLine(at: readonly number[]): () => void {
    const keys = at.map((after) => this.play('type_key', { x: Math.random() * 2 - 1, level: 0.8 + Math.random() * 0.2, after }));
    return () => keys.forEach((key) => this.fadeOut(key, 0.03));
  }

  /** The carriage goes back */
  public playTypeReturn(): void {
    this.play('type_return');
  }

  // --- the hand of cards ---------------------------------------------------------------------------------------------

  /** Cardstock against cardstock; swept across the fan, the strokes run into one riffle */
  public playCardHover(slotNorm?: number): void {
    const sinceLast = nowMs() - this.lastCardHoverAt;
    if (!this.awake || sinceLast < CARD_HOVER_COOLDOWN_MS) return;
    this.lastCardHoverAt = nowMs();
    this.play('card_touch', { x: slotToX(slotNorm), level: sinceLast < CARD_HOVER_SWEEP_MS ? 0.8 : 1 });
  }

  /** Dragged far enough to be played, or back again */
  public playDragReady(armed: boolean): void {
    if (armed) this.play('card_lift');
    else this.play('card_touch', { rate: 0.85 });
  }

  public playTargetLock(): void {
    this.play('relay', { rate: 1.15 });
  }

  public playDealtIntoHand(index = 0): void {
    this.play('card_place', { x: slotToX((index - 2) / 2.5), level: 0.75 });
  }

  /** A card leaves the hand */
  public playCardDeploy(style: CardFlightStyle | 'curse' | 'enemy' = 'policy'): void {
    if (style === 'curse') this.play('paper_crush');
    else if (style === 'enemy') this.play('card_slam', { rate: 0.94 });
    else this.play('card_lift', { rate: style === 'pierce' ? 1.12 : style === 'shock' ? 0.88 : 1, level: 1.3 });
  }

  /** And comes down: a building shakes the table, a standing order is slapped on it, a policy is only a sheet */
  public playCardLanding(weight: 'unit' | 'regime' | 'instant', x?: number): void {
    if (weight === 'unit') this.play('card_slam', { x, duck: [0.3, 0.3] });
    else if (weight === 'regime') this.play('card_slam', { x, rate: 1.1, level: 0.75 });
    else this.play('card_place', { x });
  }

  public playPracticeCard(_cardId: CardId): void {
    this.play('card_riffle', { level: 0.6 });
  }

  // --- the three gauges ----------------------------------------------------------------------------------------------

  /** A knuckle against wax, iron or brick */
  public playStatueTap(stat: StatKey, clickCount: number): void {
    this.play('gauge_tap', { take: stat === 'CT' ? 0 : stat === 'FS' ? 1 : 2, x: GAUGES_X, rate: clickCount > 1 ? 1.05 : 1 });
  }

  private story: Voice | null = null;

  private stopStatueStory(): void {
    this.fadeOut(this.story, 0.06);
    this.story = null;
  }

  public async playStatueStory(stat: StatKey): Promise<void> {
    this.stopStatueStory();
    this.story = this.play(stat === 'CT' ? 'candle' : stat === 'FS' ? 'bars' : 'works', { x: GAUGES_X * 0.5 });
  }

  /** Something reaches a gauge; what it does to the reading follows with the ratchet */
  public playStatueTouch(_stat: StatKey, isLoss: boolean): void {
    if (!this.awake) return;
    if (isLoss) this.play('hit', { x: GAUGES_X, rate: 1.12, level: 0.62 });
    else this.play('relay', { x: GAUGES_X, rate: 0.9, level: 1.3 });
  }

  public playPropAir(stat: StatKey, loss: boolean): void {
    this.playStatueTouch(stat, loss);
  }

  public playStatCue(stat: StatKey, loss = false): void {
    this.playStatueTouch(stat, loss);
  }

  /** One tooth of the wheel; the more it has to go, the harder it runs */
  public playDialTick(params: { stat: StatKey; stepIndex: number; totalSteps: number; direction: 1 | -1; currentValue: number }): void {
    if (!this.awake || nowMs() - this.lastRatchetAt < 22) return;
    this.lastRatchetAt = nowMs();
    const progress = clamp(params.stepIndex / Math.max(1, params.totalSteps), 0, 1);
    this.play('ratchet', { x: GAUGES_X, rate: params.direction > 0 ? 1.04 : 0.9, level: 0.7 + progress * 0.45 });
  }

  /** The wheel stops: a gain catches, a loss falls against its stop */
  public playDialLatch(params: { stat: StatKey; delta: number; finalValue: number }): void {
    const { delta, finalValue } = params;
    if (!this.awake || delta === 0) return;
    const size = clamp(Math.abs(delta) / 15, 0.35, 1);
    if (delta > 0) {
      this.play('gauge_stop', { x: GAUGES_X, level: 0.7 + size * 0.4 });
      return;
    }
    const danger = finalValue <= 25;
    this.play('gauge_drop', { x: GAUGES_X, rate: 1.08 - size * 0.16, level: 0.55 + size * 0.45, duck: danger ? [0.35, 0.5] : undefined });
    if (danger) this.play('pressure', { x: GAUGES_X, level: 0.6, after: 0.12 });
  }

  public playDangerPulse(): void {
    this.play('pressure');
  }

  // --- the enemy's clock ---------------------------------------------------------------------------------------------

  public playSplitFlapWindup(): void {
    this.play('relay', { rate: 0.8 });
  }

  public playSplitFlap(options?: { direction?: 1 | -1 | 0; stepIndex?: number; totalSteps?: number; drum?: 'ones' | 'tens'; level?: number }): void {
    const progress = clamp((options?.stepIndex ?? 0) / Math.max(1, options?.totalSteps ?? 1), 0, 1);
    this.play('flap', { rate: options?.drum === 'tens' ? 0.9 : 1, level: (options?.level ?? 0.85) * (0.85 + progress * 0.25) });
  }

  /** The drums catch: with a jolt when the pressure went up */
  public playSplitFlapLatch(delta: number): void {
    this.play('flap_lock', { rate: delta > 0 ? 0.88 : 1.04, level: delta === 0 ? 0.7 : 1 });
  }

  public playNixieRelayStep(stepIndex = 0, totalSteps = 8): void {
    this.play('relay', { level: 0.8 + 0.5 * clamp(stepIndex / Math.max(1, totalSteps), 0, 1) });
  }

  public playNixieIgnite(options?: { waveNumber?: number; surgeOnly?: boolean; shattered?: boolean }): void {
    if (options?.shattered) {
      this.play('gauge_drop', { rate: 0.8 });
      this.play('lever_strain', { rate: 1.3, after: 0.05 });
    } else {
      this.play('tube_on', { level: options?.surgeOnly ? 0.85 : 1, duck: [0.24, 0.7] });
    }
  }

  // --- blows ---------------------------------------------------------------------------------------------------------

  public playHitImpact(x?: number): void {
    const c = this.nextInChain();
    this.play('hit', { x, rate: 1.04 - c * 0.1, level: 0.85 + c * 0.2 });
  }

  /** Beaten flat, but still on the table until the settlement */
  public playIncapacitateImpact(x?: number): void {
    const c = this.nextInChain();
    this.play('hit', { x, rate: 0.84 - c * 0.06, level: 1.05 + c * 0.1, duck: [0.3, 0.35] });
    this.play('gauge_drop', { x, rate: 0.86, level: 0.7, after: 0.05 });
  }

  /** Cleared off the table */
  public playKillImpact(sweepStep?: number, x?: number): void {
    const c = this.nextInChain(sweepStep);
    this.play('kill', { x, rate: 1.04 - c * 0.12, level: 0.9 + c * 0.2, duck: [0.35, 0.5] });
    if (c >= 0.75) this.play('boom', { x, level: 0.5 });
  }

  public playOverkillSlam(overkillDmg = 4, x?: number): void {
    this.nextInChain();
    this.play('kill', { x, rate: 0.88, level: 1.1, duck: [0.6, 0.9] });
    this.play('boom', { x, level: clamp(0.6 + overkillDmg * 0.04, 0.6, 1.1) });
  }

  public playChainBreak(role: 'guard' | 'booster' | 'spawner' | 'spawned' = 'guard', stepIndex = 0, x?: number): void {
    const c = this.nextInChain(stepIndex);
    if (role === 'guard') {
      this.play('chain', { x, duck: [0.45, 0.7] });
      this.play('kill', { x, rate: 0.95, level: 0.8 });
    } else if (role === 'booster') {
      this.play('kill', { x, level: 0.95, duck: [0.35, 0.5] });
      this.play('lever_up', { x, rate: 0.8, after: 0.06 });
    } else if (role === 'spawner') {
      this.play('kill', { x, rate: 0.86, level: 1.05, duck: [0.45, 0.7] });
      this.play('boom', { x, level: 0.5 });
    } else {
      this.play('hit', { x, rate: 1.1 - c * 0.12, level: 0.8 + c * 0.2 });
      this.play('paper_crush', { x, level: 0.8 });
    }
  }

  /** The tax office strikes by itself, or a shield strikes back */
  public playInstitutionStrike(isRetaliate = false, x?: number): void {
    if (isRetaliate) this.play('shield', { x, rate: 1.1, level: 0.75 });
    this.play('hit', { x, rate: isRetaliate ? 1.08 : 1.02 });
  }

  /** Taken by a building's plate, which may give way */
  public playShieldBlock(broken = false, x?: number): void {
    const c = this.nextInChain();
    this.play('shield', { x, rate: 1.06 - c * 0.1, level: 0.85 + c * 0.15 });
    if (broken) this.play('kill', { x, rate: 1.06, level: 0.85, after: 0.03, duck: [0.35, 0.5] });
  }

  public playGoldClink(_escalate = false, x?: number): void {
    this.play('gold', { x });
  }

  /** Torn or split */
  public playWaxCrack(_escalate = false, x?: number): void {
    this.play('paper_tear', { x });
  }

  /** The player's own house is hit: the whole table feels it */
  public playHouseHit(): void {
    this.play('hit', { rate: 0.76, level: 1.15, duck: [0.6, 0.8] });
    this.play('boom', { level: 0.85 });
    this.play('lever_strain', { rate: 1.25, level: 0.9, after: 0.06 });
  }

  public playStampSlam(_escalate = false, heavy = false): void {
    this.play('stamp', { rate: heavy ? 0.88 : 1, duck: [0.4, 0.5] });
    if (heavy) this.play('boom', { level: 0.8 });
  }

  /** `gold`: the enemy's clock takes a blow and loses pressure; `tick`: a relay somewhere on the table */
  public playComboChime(kind: 'gold' | 'tick' = 'gold'): void {
    if (kind === 'tick') this.play('relay');
    else this.play('hit', { rate: 1.18, level: 0.75 });
  }

  public playDamageRecovery(): void {
    this.play('gauge_stop', { x: GAUGES_X });
  }

  /** One more of the two or three steps of a long project is signed off */
  public playProjectStep(x?: number): void {
    this.play('stamp', { x, rate: 1.1, level: 0.7 });
  }

  public playProjectComplete(): void {
    this.play('rebuilt', { duck: [0.45, 1.1] });
  }

  /** It strains for half a second before it breaks, as the head does */
  public playBossShatter(): void {
    this.setBattlePhase('over');
    this.play('shatter', { duck: [0.9, 2.8] });
  }

  public playVictory(): void {
    this.setBattlePhase('over');
    this.play('victory');
  }

  public playDefeat(): void {
    this.setBattlePhase('over');
    this.play('defeat');
  }

  // --- cards that burn, cards that come from over there --------------------------------------------------------------

  public playCurseExit(ashOnly: boolean, options?: { chainIndex?: number; somber?: boolean }): void {
    this.play(ashOnly ? 'blow_away' : 'burn', { rate: options?.somber ? 0.9 : 1, level: 1 + Math.min(4, options?.chainIndex ?? 0) * 0.05, duck: [0.25, 0.5] });
  }

  public playEnemyReveal(isTaunt = false): void {
    this.play(isTaunt ? 'threat_guard' : 'threat', { duck: [0.45, 0.9] });
  }

  /** The opponent plays a card: his fingertips come down on it, it comes up off the table, it drops face up into its place */
  public playCardTouched(x: number): void {
    this.play('finger_tap', { x, rate: 0.94 });
    this.play('card_touch', { x, rate: 0.88, level: 0.9 });
  }

  public playCardPickedUp(x: number): void {
    this.play('card_lift', { x, rate: 0.92 });
  }

  public playCardTurned(x: number): void {
    this.play('card_turned', { x });
  }

  /** He drums on the table: `finger` counts from the thumb (0) to the little finger (4) */
  public playFingerTap(finger: number): void {
    this.play('finger_tap', { x: 1.2 + finger * 0.24, level: 0.7 + 0.1 * (4 - finger), rate: 1.12 - finger * 0.03 });
  }

  // --- the dealing machine -------------------------------------------------------------------------------------------

  private motor: Voice | null = null;

  /** Runs up and keeps humming until `stopDealerMotor`: it repeats from where it has reached its speed */
  public startDealerMotor(): void {
    if (this.motor) return;
    const motor = this.play('dealer_motor', { x: DEALER_X });
    if (!motor) return;
    motor.source.loop = true;
    motor.source.loopStart = 0.6;
    motor.source.loopEnd = 2.1;
    this.motor = motor;
  }

  /** The current is off: it runs down */
  public stopDealerMotor(): void {
    const { motor, ctx } = this;
    this.motor = null;
    if (!motor || !ctx) return;
    const now = ctx.currentTime;
    motor.source.playbackRate.setTargetAtTime(0.3, now, 0.22);
    motor.gain.gain.setTargetAtTime(0, now + 0.1, 0.12);
    motor.source.stop(now + 0.7);
  }

  /** Its head drops onto the next tooth of its ring */
  public playDealerTick(): void {
    this.play('dealer_tick', { x: DEALER_X });
  }

  public playDealerShot(): void {
    this.play('dealer_shot', { x: DEALER_X });
  }

  // --- the knife switch and the telegram -----------------------------------------------------------------------------

  /** The handle comes loose, strains against the interlock, slams home, springs back */
  public playLeverPull(): void {
    this.play('lever_loose', { x: LEVER_X });
  }

  public playLeverStrain(): void {
    this.play('lever_strain', { x: LEVER_X });
  }

  public playLeverRelease(): void {
    this.play('lever_back', { x: LEVER_X });
  }

  public playLeverSlam(): void {
    this.play('lever_slam', { x: LEVER_X * 0.6, duck: [0.7, 0.7] });
  }

  public playLeverUp(): void {
    this.play('lever_up', { x: LEVER_X });
  }

  /** Toggle shredder armed state on the right wing of the desk */
  public playShredderArm(armed: boolean): void {
    this.play('relay', { x: SHREDDER_X, rate: armed ? 1.12 : 0.86, level: 0.95 });
    if (armed) this.play('switch', { x: SHREDDER_X, rate: 0.92, level: 0.75, after: 0.04 });
  }

  /** A hand card arcs into the shredder blades and is permanently torn into strips */
  public playCardShred(): void {
    this.play('card_lift', { x: 2.0, rate: 1.06, level: 0.95 });
    this.play('ratchet', { x: SHREDDER_X, rate: 0.76, level: 0.9, after: 0.19 });
    this.play('paper_tear', { x: SHREDDER_X, rate: 0.92, level: 1.08, after: 0.22 });
    this.play('paper_crush', { x: SHREDDER_X, rate: 1.06, level: 0.95, after: 0.30 });
    this.play('ratchet', { x: SHREDDER_X, rate: 0.88, level: 0.85, after: 0.32 });
    this.play('paper_tear', { x: SHREDDER_X, rate: 1.16, level: 0.88, after: 0.41 });
    this.play('gauge_stop', { x: SHREDDER_X, rate: 1.04, level: 0.65, after: 0.48 });
  }

  public playTelegramLift(): void {
    this.play('paper_lift', { x: -2 });
  }

  /** It is let go now, and touches the wood after `seconds` */
  public playTelegramLand(seconds: number): void {
    this.play('paper_land', { x: -3, after: Math.max(0, seconds) });
  }

  /** The film is over in `seconds`, after a beat of silence: the score comes in on the next one */
  public playFilmEnd(seconds: number): void {
    this.play('boom', { level: 0.7, after: seconds });
    this.bgm.restart(seconds);
    this.setCoverSilence(false, 0.02);
  }

  /** The main switch: a relay, and the lamp over the table catches (scene/houseLights.ts) */
  public playHouseLights(): void {
    const strike = () => {
      this.play('relay', { level: 1.2 });
      this.play('tube_on', { after: 0.02 });
      this.play('boom', { level: 0.4, after: 0.31 });
    };
    if (HOUSE_LIGHTS.every((name) => this.buffers.has(name))) return strike();
    const asked = nowMs();
    void Promise.all(HOUSE_LIGHTS.map((name) => this.load(name))).then(() => {
      if (nowMs() - asked < HOUSE_LIGHTS_LATE_MS) strike();
    });
  }

  /** On the cover nothing may sound yet, but what comes with the first click can be here already */
  public fetchHouseLights(): void {
    if (this.mode === 'MUTE' || typeof fetch !== 'function') return;
    for (const url of HOUSE_LIGHTS.flatMap(filesOf)) {
      if (!this.early.has(url)) this.early.set(url, fetch(url).then((res) => (res.ok ? res.arrayBuffer() : null)).catch(() => null));
    }
  }

  /** The red button beside the case files: it goes home, and the lamp goes out */
  public playStartButton(): void {
    this.play('lever_slam', { x: 5, rate: 1.22, level: 0.75 });
    this.play('relay', { x: 5, rate: 0.85, level: 1.2, after: 0.11 });
  }

  // --- what a card is about ------------------------------------------------------------------------------------------

  private theme: Voice | null = null;

  public playTheme(theme: AudioThemeKey, options: PlayThemeOptions = {}): void {
    this.fadeOut(this.theme, 0.3);
    this.theme = this.play(THEME_CUES[theme], { level: clamp(options.gainScale ?? 1, 0.1, 1.2), after: 0.05 });
  }

  public playCardTheme(cardId: CardId): void {
    const theirs = cardId.startsWith('em_') || cardId.startsWith('curse_');
    this.playTheme(CARD_AUDIO_THEME_MAP[cardId] ?? 'policy_decree', { gainScale: theirs ? 0.8 : 1 });
  }

  public playTrainingCue(cue: StatKey | 'curse' | 'draw' | 'win' | 'fail' | 'turn'): void {
    if (cue === 'win') this.playVictory();
    else if (cue === 'fail') this.playDefeat();
    else if (cue === 'turn') this.playStampSlam();
    else if (cue === 'draw') this.play('card_riffle');
    else if (cue === 'curse') this.playCardDeploy('curse');
    else this.playStatueTouch(cue, false);
  }
}

export const audioDirector = new AudioDirector();
export default audioDirector;

/** Use one delegated listener across menus, settings, dialogs, training and the in-game archive. */
export function installInterfaceAudio(): () => void {
  const control = (target: EventTarget | null) => {
    if (!(target instanceof Element)) return null;
    const el = target.closest('button, [role="button"], [role="tab"], [role="switch"], [role="radio"]');
    return el?.matches(':disabled, [aria-disabled="true"], [data-sound="off"]') ? null : el;
  };

  const hover = (event: PointerEvent) => {
    if (event.pointerType === 'touch') return;
    const el = control(event.target);
    if (!el || (event.relatedTarget instanceof Node && el.contains(event.relatedTarget))) return;
    audioDirector.playHover();
  };
  const click = (event: MouseEvent) => {
    const el = control(event.target);
    if (!el || el.getAttribute('data-sound') === 'card') return;
    const toggle = el.matches('[role="tab"], [role="switch"], [role="radio"], [aria-pressed]');
    audioDirector.playInterfaceClick(toggle);
  };

  document.addEventListener('pointerover', hover, true);
  document.addEventListener('click', click, true);
  return () => {
    document.removeEventListener('pointerover', hover, true);
    document.removeEventListener('click', click, true);
  };
}
