/**
 * Existing EKON Brigador preview stems, 126 BPM, with one beat of wraparound padding.
 *
 * All of them count from one moment of the audio clock and repeat over whole bars, so they stay in step whatever their
 * lengths. What happens at the table only opens and closes them, on the beat:
 *
 *   layer -> gain \
 *   layer -> gain  +-> deck -> tone (low-pass) -> held (telegram) -> duck -> volume -> destination
 *   layer -> gain /
 *
 * Nothing is started while the context is suspended, and without Web Audio every call does nothing.
 */

export type BgmSceneMode = 'menu' | 'battle';
export type BgmTensionLevel = 'normal' | 'high';
/**
 * arrive: the room is still dark; think: it is the player's move; settle: the lever is down;
 * over: the match is decided and the machines stop
 */
export type BgmBattlePhase = 'arrive' | 'think' | 'settle' | 'over';
export type BgmLayer = 'air' | 'pulse' | 'drums' | 'lead';

export const BGM_TRACK_URLS: Record<BgmLayer, string> = {
  air: './assets/audio/music/brigador/air.mp3',
  pulse: './assets/audio/music/brigador/pulse.mp3',
  drums: './assets/audio/music/brigador/drums.mp3',
  lead: './assets/audio/music/brigador/lead.mp3',
};

export const BEAT = 60 / 126;
const BAR = BEAT * 4;
/** Every file begins with the last beat of its loop and ends with the first, which hides what MP3 does to the ends */
export const LOOP_PAD_SEC = BEAT;
const BARS: Record<BgmLayer, number> = { air: 24, pulse: 16, drums: 32, lead: 32 };
const LAYERS = Object.keys(BARS) as BgmLayer[];

const TONE_MENU_HZ = 820;
const TONE_HELD_HZ = 950;
const TONE_OPEN_HZ = 17000;
const HELD_GAIN = 0.55;
const HELD_TAU_SEC = 0.28;

export interface BgmEngineOptions {
  initialVolume?: number;
  initialSceneMode?: BgmSceneMode;
  initialTension?: BgmTensionLevel;
}

interface Deck {
  out: GainNode;
  /** The moment on the audio clock when bar 1 begins */
  zeroAt: number;
  layers: Map<BgmLayer, { source: AudioBufferSourceNode; gain: GainNode }>;
}

export class BgmEngine {
  private ctx: AudioContext | null = null;
  private tone: BiquadFilterNode | null = null;
  private held: GainNode | null = null;
  private ducking: GainNode | null = null;
  private volumeGain: GainNode | null = null;
  private deck: Deck | null = null;
  private buffers = new Map<BgmLayer, AudioBuffer>();
  private loading = new Set<BgmLayer>();

  private sceneMode: BgmSceneMode;
  private phase: BgmBattlePhase = 'think';
  private tension: BgmTensionLevel;
  private muffled = false;
  private volume: number;
  private wantPlaying = false;
  private fadeInSec = 1.2;
  private duckUntil = 0;
  private duckDepth = 0;

  private readonly onStateChange = () => {
    if (this.ctx?.state === 'running') this.run();
  };

  constructor(ctx: AudioContext | null, destination: AudioNode | null, options: BgmEngineOptions = {}) {
    this.volume = options.initialVolume ?? 1;
    this.sceneMode = options.initialSceneMode ?? 'menu';
    this.tension = options.initialTension ?? 'normal';
    if (ctx && destination) this.attach(ctx, destination);
  }

  public attach(ctx: AudioContext, destination: AudioNode): void {
    if (this.ctx) return;
    this.ctx = ctx;
    this.tone = ctx.createBiquadFilter();
    this.tone.type = 'lowpass';
    this.tone.Q.value = 0.6;
    this.tone.frequency.value = this.toneHz();
    this.held = ctx.createGain();
    this.held.gain.value = this.muffled ? HELD_GAIN : 1;
    this.ducking = ctx.createGain();
    this.volumeGain = ctx.createGain();
    this.volumeGain.gain.value = this.volume;
    this.tone.connect(this.held).connect(this.ducking).connect(this.volumeGain).connect(destination);
    ctx.addEventListener?.('statechange', this.onStateChange);
    this.run();
  }

  // --- playing -------------------------------------------------------------------------------------------------------

  public start(fadeSec = 1.2): void {
    this.wantPlaying = true;
    this.fadeInSec = fadeSec;
    this.run();
  }

  public stop(fadeSec = 0.6): void {
    this.wantPlaying = false;
    this.close(fadeSec);
  }

  /** Bar 1 begins in `seconds`: the film ends on a downbeat, and the score takes over from it */
  public restart(seconds: number): void {
    if (!this.deck) return;
    this.close(0.03);
    this.fadeInSec = 0.01;
    this.run(seconds);
  }

  public isPlaying(): boolean {
    return this.deck !== null && this.deck.layers.size > 0;
  }

  public isWantPlaying(): boolean {
    return this.wantPlaying;
  }

  private run(delaySec = 0.01): void {
    const { ctx, tone } = this;
    if (!ctx || !tone || !this.wantPlaying || ctx.state !== 'running') return;
    if (!this.deck) {
      const now = ctx.currentTime;
      const out = ctx.createGain();
      out.gain.setValueAtTime(0, now);
      out.gain.linearRampToValueAtTime(1, now + Math.max(0.01, this.fadeInSec));
      out.connect(tone);
      this.deck = { out, zeroAt: now + delaySec, layers: new Map() };
    }
    for (const layer of LAYERS) {
      // Load only the stems relevant to the active scene
      if (this.sceneMode === 'menu' && layer !== 'air' && layer !== 'pulse') continue;
      if (this.buffers.has(layer)) this.join(layer);
      else void this.load(layer);
    }
  }

  private async load(layer: BgmLayer): Promise<void> {
    if (this.loading.has(layer) || !this.ctx || typeof fetch !== 'function') return;
    this.loading.add(layer);
    try {
      const res = await fetch(BGM_TRACK_URLS[layer]);
      if (!res.ok) return;
      this.buffers.set(layer, await this.ctx.decodeAudioData(await res.arrayBuffer()));
      this.run();
    } catch {
      // Without this layer the others still play
    } finally {
      this.loading.delete(layer);
    }
  }

  /** A layer may be ready later than the others: it falls in where they are */
  private join(layer: BgmLayer): void {
    const { ctx, deck } = this;
    const buffer = this.buffers.get(layer);
    if (!ctx || !deck || !buffer || deck.layers.has(layer)) return;
    const length = BARS[layer] * BAR;
    const at = Math.max(deck.zeroAt, ctx.currentTime + 0.02);
    const gain = ctx.createGain();
    const late = at - deck.zeroAt > 0.5;
    gain.gain.setValueAtTime(late ? 0 : this.openness(layer), ctx.currentTime);
    if (late) gain.gain.setTargetAtTime(this.openness(layer), at, 0.25);
    gain.connect(deck.out);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.loopStart = LOOP_PAD_SEC;
    source.loopEnd = LOOP_PAD_SEC + length;
    source.connect(gain);
    source.start(at, LOOP_PAD_SEC + ((at - deck.zeroAt) % length));
    deck.layers.set(layer, { source, gain });
  }

  private close(fadeSec: number): void {
    const { ctx, deck } = this;
    this.deck = null;
    if (!ctx || !deck) return;
    const now = ctx.currentTime;
    const sec = Math.max(0.02, fadeSec);
    deck.out.gain.cancelScheduledValues(now);
    deck.out.gain.setTargetAtTime(0, now, sec / 4);
    for (const { source } of deck.layers.values()) source.stop(now + sec + 0.05);
    window.setTimeout(() => deck.out.disconnect(), (sec + 0.2) * 1000);
  }

  // --- what is open --------------------------------------------------------------------------------------------------

  private openness(layer: BgmLayer): number {
    if (layer === 'air') return 1;
    if (this.sceneMode === 'menu') return layer === 'pulse' ? 0.7 : 0;
    if (this.phase === 'over') return 0;
    if (layer === 'pulse') return this.phase === 'arrive' ? 0.75 : 1;
    if (this.phase === 'arrive') return 0;
    const high = this.tension === 'high';
    if (layer === 'drums') return high || this.phase === 'settle' ? 0.85 : 0.45;
    return high ? 1 : 0;
  }

  private toneHz(): number {
    return this.sceneMode === 'menu' ? TONE_MENU_HZ : this.muffled ? TONE_HELD_HZ : TONE_OPEN_HZ;
  }

  /** From the next beat or bar on, reaching the new balance in about three times `tau` */
  private balance(unit: number, tau: number): void {
    const { ctx, deck } = this;
    if (!ctx || !deck) return;
    const now = ctx.currentTime;
    const at = unit > 0 ? Math.max(now, deck.zeroAt + Math.ceil((now + 0.01 - deck.zeroAt) / unit) * unit) : now;
    for (const [layer, { gain }] of deck.layers) {
      gain.gain.cancelScheduledValues(now);
      gain.gain.setTargetAtTime(this.openness(layer), at, tau);
    }
  }

  private retune(tau: number): void {
    if (!this.ctx || !this.tone || !this.held) return;
    const now = this.ctx.currentTime;
    this.tone.frequency.cancelScheduledValues(now);
    this.tone.frequency.setTargetAtTime(this.toneHz(), now, tau);
    this.held.gain.cancelScheduledValues(now);
    this.held.gain.setTargetAtTime(this.muffled ? HELD_GAIN : 1, now, tau);
  }

  public setSceneMode(mode: BgmSceneMode): void {
    if (this.sceneMode === mode) return;
    this.sceneMode = mode;
    this.phase = 'think';
    this.retune(0.4);
    this.run();
    this.balance(0, 0.3);
  }

  public setBattlePhase(phase: BgmBattlePhase): void {
    if (this.phase === phase) return;
    this.phase = phase;
    if (phase === 'settle') this.balance(BEAT, 0.015);
    else if (phase === 'think') this.balance(BAR, 0.45);
    else this.balance(0, 0.04);
  }

  public setBattleTension(level: BgmTensionLevel): void {
    if (this.tension === level) return;
    this.tension = level;
    this.balance(BAR, 0.5);
  }

  public setBriefingMuffled(active: boolean): void {
    if (this.muffled === active) return;
    this.muffled = active;
    this.retune(HELD_TAU_SEC);
  }

  /** Makes room for a blow; a deeper or longer one that is still going on wins */
  public duck(amount = 0.45, durationSec = 2): void {
    if (!this.ctx || !this.ducking) return;
    const now = this.ctx.currentTime;
    this.duckDepth = now < this.duckUntil ? Math.max(this.duckDepth, amount) : amount;
    this.duckUntil = Math.max(this.duckUntil, now + durationSec);
    const { gain } = this.ducking;
    gain.cancelScheduledValues(now);
    gain.setTargetAtTime(1 - Math.min(1, this.duckDepth), now, 0.02);
    gain.setTargetAtTime(1, this.duckUntil, 0.16);
  }

  public setVolume(v: number): void {
    this.volume = Math.min(1, Math.max(0, v));
    if (this.ctx && this.volumeGain) this.volumeGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.05);
  }

  public getVolume(): number {
    return this.volume;
  }

  public getSceneMode(): BgmSceneMode {
    return this.sceneMode;
  }

  public getBriefingMuffled(): boolean {
    return this.muffled;
  }

  public getBattleTension(): BgmTensionLevel {
    return this.tension;
  }

  public getBattlePhase(): BgmBattlePhase {
    return this.phase;
  }

  public dispose(): void {
    this.stop(0);
    this.ctx?.removeEventListener?.('statechange', this.onStateChange);
    this.volumeGain?.disconnect();
    this.ctx = null;
    this.buffers.clear();
  }
}

export default BgmEngine;
