import type {
  APChartTab,
  CardId,
  CatalogCardId,
  EnemyRole,
  GameState,
  KillVariant,
  MinionInstance,
  StatKey,
  Stats,
  SubturnNumber,
} from '../engine/types';
import type { CameraPresetId, ManualCameraView } from '../scene/spatialAnchors';

export type { CameraPresetId, ManualCameraView };
import type { SettlementZone } from '../scene/spatialAnchors';
export type { SettlementZone };

export type SequencerSpeed = 1 | 2;
export type VitalDialMode = 'silent_quick' | 'ceremonial';

export type ChoreographyBeatKind =
  | 'BOSS_LOOM'
  | 'BOSS_SHATTER'
  | 'PLAYER_CARD_CAST'
  | 'ENEMY_CARD_DROP_IN'
  | 'ENEMY_CARD_SPOTLIGHT'
  | 'ENEMY_SETTLE_PAUSE'
  | 'MINION_CLASH'
  | 'MINION_INCAPACITATE'
  | 'ENEMY_DEATH'
  | 'INSTITUTION_STRIKE'
  | 'INSTITUTION_RETALIATE'
  | 'DAMAGE_RECLAIM'
  | 'PROJECT_DETONATE'
  | 'POLICY_REFUND'
  | 'SHIELD_INTERCEPT'
  | 'SHIELD_FORTIFY'
  | 'HQ_IMPACT'
  | 'STATUE_FEEDBACK'
  | 'STATUE_SETTLE_CONS'
  | 'STATUE_SETTLE_GAINS'
  | 'STATUE_SETTLE_ENEMY'
  | 'ENEMY_HQ_FLAP_SETTLE'
  | 'ENEMY_HQ_NIXIE_ADVANCE'
  | 'CARD_TO_CARD_LINK'
  | 'ONGOING_PULSE'
  | 'STAGED_POLICY_SETTLE'
  | 'PLAYED_CARD_SETTLE'
  | 'STAGED_POLICY_VANISH'
  | 'PROJECT_VANISH'
  | 'CURSE_DROP'
  | 'CURSE_EXILE'
  | 'OUTCOME_REVEAL';

export interface StampTrigger {
  nonce: number;
  targetPos: [number, number, number];
  /** Sequencer-computed scaled beat duration in ms (locks 1x/2x audio-visual sync!) */
  durationMs?: number;
  /** Ratio [0..1] when stamp slams down onto target */
  impactRatio?: number;
  speed?: number;
  /** True for International comparator cards (Prussian-blue stamp ink accent) */
  isIntl?: boolean;
}

export type CardFlightStyle = 'policy' | 'pierce' | 'unit' | 'regime' | 'shock';

export interface CardFlightTrigger {
  nonce: number;
  cardId: CardId;
  fromPos: [number, number, number];
  toPos: [number, number, number];
  dwellMs?: number;
  /** Sequencer-computed scaled beat duration in ms */
  durationMs?: number;
  /** Ratio [0..1] when card lands / impacts tabletop */
  impactRatio?: number;
  speed?: number;
  /** KARDS x Inscryption physical motion grammar */
  flightStyle?: CardFlightStyle;
  /** International comparator Prussian-blue accent */
  isIntl?: boolean;
  /** Landing physics: building-weight slam, statute press, or a sheet of paper that flexes */
  landing?: CardLandingKind;
}

export type DustBurstMode = 'paper_dust' | 'crimson_ink' | 'dark_ink' | 'ash' | 'prussian_ink';

export interface DustBurstTrigger {
  nonce: number;
  pos: [number, number, number];
  color?: string;
  dark?: boolean;
  mode?: DustBurstMode;
  /** Expanding shockwave ink ring (used for Shock Policies & heavy slams) */
  inkWave?: boolean;
  /** Dust weight when this burst is a card landing (defaults to 'medium') */
  landing?: 'heavy' | 'medium' | 'light';
}

/** One-shot particle burst. Several can fire on the same frame (e.g. a policy that hits every enemy). */
export interface ParticleBurst {
  id: string;
  kind: 'hit' | 'shield' | 'shield_break' | 'recover' | 'hologram';
  pos: [number, number, number];
  color?: string;
  intensity?: number;
}

/** Card kinds that land differently on the desk. */
export type CardLandingKind = 'unit' | 'regime' | 'instant';

export interface PaperShatterTrigger {
  nonce: number;
  pos: [number, number, number];
  burning?: boolean;
  metallic?: boolean;
}

export type CardExitMode =
  | 'wax_fracture'
  | 'orderly_retract'
  | 'violent_unchain';

export interface CardExitTrigger {
  nonce: number;
  pos: [number, number, number];
  cardId?: CardId;
  mode: CardExitMode;
  isIntl?: boolean;
}

export type ConduitStyle =
  | 'hq_conduit'
  | 'golden_surge'
  | 'card_link'
  | 'lightning'
  | 'attack_beam';

export interface ConduitArcTrigger {
  id: string;
  nonce: number;
  from: [number, number, number];
  to: [number, number, number];
  colorA: string;
  colorB: string;
  durationMs: number;
  style: ConduitStyle;
}

export interface ShieldRippleTrigger {
  nonce: number;
  pos: [number, number, number];
  broken?: boolean;
  blockedAmount?: number;
}

export interface ShieldFortifyTrigger {
  nonce: number;
  pos: [number, number, number];
  amount: number;
}

export interface PlayerHqHitTrigger {
  nonce: number;
  amount: number;
  stat: StatKey;
}

export interface StatuePulseTrigger {
  nonce: number;
  stat: StatKey;
  delta: number;
  afterValue: number;
}

export interface SingleStatuePulse {
  nonce: number;
  delta: number;
  afterValue: number;
}

export type StatuePulsesMap = Record<StatKey, SingleStatuePulse>;

export function createZeroStats(): Stats {
  return { CT: 0, FS: 0, RO: 0 };
}

export function createInitialStatuePulses(): StatuePulsesMap {
  return {
    CT: { nonce: 0, delta: 0, afterValue: 0 },
    FS: { nonce: 0, delta: 0, afterValue: 0 },
    RO: { nonce: 0, delta: 0, afterValue: 0 },
  };
}

export interface BossHandSlamTrigger {
  nonce: number;
  cardId: CardId;
  targetPos: [number, number, number];
  slotIndex: number;
  durationMs?: number;
  impactRatio?: number;
}

export interface BossHandSlamWaveItem {
  cardId: CardId;
  instanceId?: string;
  /** What will lie there, for its face */
  minion?: MinionInstance;
  targetPos: [number, number, number];
  slotIndex: number;
  /** When the machine throws it and when it lies there face up, in ms from the start of the wave (speed-scaled by sequencer) */
  delayMs: number;
  openMs: number;
  /** How long he takes to turn it over, from reaching for it (speed-scaled by sequencer) */
  turnMs: number;
  /** The hand that turns this card over, as seen by the player */
  useLeftHand?: boolean;
}

export interface BossHandSlamWaveTrigger {
  nonce: number;
  items: BossHandSlamWaveItem[];
}

export interface EnemySpotlightTrigger {
  nonce: number;
  cardId: CardId;
  instanceId?: string;
  slotIndex: number;
  hp?: number;
  tauntBoss?: boolean;
  bossPowerSurge?: number;
  yearLabel?: string;
  source: 'turn_start';
  /** 1-based position in the dropped wave (e.g. 1..3) */
  index?: number;
  /** Total dropped enemy cards in this wave (e.g. 3) */
  total?: number;
}

export interface BossCurseFlingTrigger {
  nonce: number;
  cardId: CardId;
  targetPos: [number, number, number];
  dest: 'hand' | 'draw_top' | 'discard';
  durationMs?: number;
}

export interface MinionLungeTrigger {
  nonce: number;
  instanceId: string;
  side: 'player' | 'enemy';
  targetPos: [number, number, number];
}

export interface MinionHitTrigger {
  nonce: number;
  instanceId: string;
  damage: number;
}

export interface MinionIncapacitateTrigger {
  nonce: number;
  instanceId: string;
}

export interface OngoingPulseTrigger {
  nonce: number;
  instanceId: string;
  isIntl?: boolean;
}

export type CardActivationTone = 'gold' | 'emerald' | 'prussian' | 'ivory' | 'crimson';

export type CardActivationZone = 'player_minion' | 'player_ongoing' | 'staged_policy';

export interface CardActivationTrigger {
  id: string;
  nonce: number;
  zone: CardActivationZone;
  /** `instanceId` for 5-slot playerMinions / playerOngoing, or `playId` for stagedPolicyCards */
  targetId: string;
  pos: [number, number, number];
  tone: CardActivationTone;
  /** True for right-wing slim waiting-area strip cards so tabletop ripple stays compact */
  compact?: boolean;
  /** Visual amplitude scalar (default 1.0; e.g. 1.38 for 2/2 project completion) */
  intensity?: number;
  /** Speed-scaled duration in ms for synchronized tabletop ripple & motes */
  durationMs?: number;
}

export type StagedPolicyVanishReason = 'turn_end' | 'undo' | 'shatter';

export interface StagedPolicyVanishItem {
  id: string;
  playId: string;
  cardId: CatalogCardId;
  pos: [number, number, number];
  scale: number;
  tiltZ: number;
  isIntl: boolean;
  reason: StagedPolicyVanishReason;
  /** Staggered start offset in ms (speed-scaled) */
  delayMs: number;
  /** Per-card vanish dissolve duration in ms (speed-scaled) */
  durationMs: number;
}

export interface StagedPolicyVanishTrigger {
  nonce: number;
  reason: StagedPolicyVanishReason;
  items: StagedPolicyVanishItem[];
}

export interface OngoingVanishTrigger {
  nonce: number;
  instanceId: string;
  cardId: CatalogCardId;
  slotIndex: number;
  isIntl: boolean;
  durationMs: number;
}

export type FloatingNumberTone =
  | 'damage'
  | 'shield'
  | 'boss_down'
  | 'boss_up'
  | 'stat_loss'
  | 'stat_gain'
  | 'intl';

export interface FloatingNumberTrigger {
  id: string;
  pos: [number, number, number];
  text: string;
  tone: FloatingNumberTone;
  createdAt: number;
}

export interface CameraShakeTrigger {
  nonce: number;
  amp: number;
  durationMs: number;
  fovPunchDeg?: number;
  /** 'vertical' only bumps the desk up and down (heavy card landings) */
  axis?: 'vertical';
}

export interface EnemyHqFlapTrigger {
  nonce: number;
  fromPower: number;
  toPower: number;
  durationMs: number;
  /** True when net delta === 0 so the split-flap still performs a crisp mechanical check-clack */
  checkPulseOnly?: boolean;
  /** Which half of the two-part settlement this is: enemy cards push P up, then the player's total pulls it down */
  direction?: 'up' | 'down';
}

/** The gold pending total accelerating down into the clock, right before the second flap leg. */
export interface HologramDropTrigger {
  nonce: number;
  durationMs: number;
}

/** Entry close-up for a curse the enemy has just put into the player's hand. */
export interface CurseEntry {
  nonce: number;
  cardId: CardId;
  /** Hand (including the curse) as it will look once the card settles */
  hand: CardId[];
  slot: number;
  durationMs: number;
  /** Normalized end of the fly-in and start of the drop; the card is held still in between */
  holdStartRatio: number;
  holdEndRatio: number;
}

export interface EnemyHqNixieTrigger {
  nonce: number;
  fromSubturn: SubturnNumber;
  toSubturn: SubturnNumber;
  stageChanged?: boolean;
  /** True when the wave stays on the stage's last turn (verdict) or in a training lesson — runs plasma lock-in surge */
  surgeOnly?: boolean;
  durationMs: number;
}

/**
 * Unified V3.4 3D Scene Choreography & Tactile Physical Grammar State driven by useActionSequencer.
 */
export interface CurseExit {
  nonce: number;
  cardId: CardId;
  action: 'play' | 'retain' | 'cleanse';
  durationMs: number;
  /** Normalized [0..1] moment the crisp <=400ms vertical-strip incineration / ash front begins */
  burnStartRatio?: number;
  hand: CardId[];
  slot: number;
  cost: string;
}

export interface EnemyExit {
  /** Monotonic per-beat unique nonce so consecutive/same-slot EnemyExit3D mounts never reuse stale React/Three state */
  nonce?: number;
  instanceId: string;
  cardId: CardId;
  origin: [number, number, number];
  durationMs: number;
  /** Main 3D destruction VFX duration before the trailing post-death close-up hold */
  animDurationMs?: number;
  /** Trailing post-death close-up reaction hold duration in ms (500ms at 1x) */
  holdMs?: number;
  /** Normalized [0..1] detonation contact frame synced with beat.impactRatio */
  impactRatio?: number;
  /** 5-Variant End-of-Turn Liquidation Symphony classification */
  killVariant?: KillVariant;
  /** Role of the liquidated enemy (drives Guard chain break / Booster sever / Spawner collapse VFX) */
  killedRole?: EnemyRole;
  /** Excess lethal damage splashed into Boss Crisis Pressure P */
  overkillDamage?: number;
  /** 0-based index in a multi-kill sweep (drives progressive intensity) */
  sweepIndex?: number;
}

export interface SceneChoreographyState {
  refundLamp: number | null;
  enemyExit: EnemyExit | null;
  curseExit: CurseExit | null;
  curseEntry?: CurseEntry | null;
  /** Areas of the desk the current settlement beat touches; drives the panorama / focus framing */
  affectedZones?: SettlementZone[] | null;
  /**
   * Player-side Crisis Pressure change waiting to be settled (negative lowers P).
   * `null` outside settlement: the scene then derives it live from the previewed boss power.
   */
  pendingHqDelta?: number | null;
  enemyHqHologramDrop?: HologramDropTrigger | null;
  particleBursts?: ParticleBurst[];
  shakeTrigger: CameraShakeTrigger | null;
  shockDimNonce: number;
  bossAttackNonce: number;
  bossCurseNonce: number;
  bossDamageNonce: number;
  bossLoomNonce: number;
  enemyHqFlap: EnemyHqFlapTrigger | null;
  enemyHqNixie: EnemyHqNixieTrigger | null;
  /** Turn-start Crisis Pressure baseline so CrisisFlipBar3D holds start-of-turn value mid-turn and plays ONE overall start->end Solari transition at turn-end */
  enemyHqTurnStartPower?: number;
  bossHandSlam: BossHandSlamTrigger | null;
  bossHandSlamWave: BossHandSlamWaveTrigger | null;
  enemySpotlight: EnemySpotlightTrigger | null;
  bossCurseFling: BossCurseFlingTrigger | null;
  stampTrigger: StampTrigger | null;
  cardFlight: CardFlightTrigger | null;
  cardExit: CardExitTrigger | null;
  dustBurst: DustBurstTrigger | null;
  paperShatter: PaperShatterTrigger | null;
  conduitArcs: ConduitArcTrigger[];
  shieldRipple: ShieldRippleTrigger | null;
  shieldFortify: ShieldFortifyTrigger | null;
  playerHqHit: PlayerHqHitTrigger | null;
  statuePulse: StatuePulseTrigger | null;
  statuePulses: StatuePulsesMap;
  dialMode: VitalDialMode;
  dialSnapNonce: number;
  minionLunge: MinionLungeTrigger | null;
  minionHit: MinionHitTrigger | null;
  minionIncapacitate: MinionIncapacitateTrigger | null;
  ongoingPulse: OngoingPulseTrigger | null;
  cardActivations: CardActivationTrigger[];
  stagedPolicyVanish: StagedPolicyVanishTrigger | null;
  ongoingVanish: OngoingVanishTrigger | null;
  floatingNumbers: FloatingNumberTrigger[];
  hitstopNonce: number;
  hitstopDurationMs: number;
}

export function createInitialChoreographyState(): SceneChoreographyState {
  return {
    refundLamp: null,
    enemyExit: null,
    curseExit: null,
    curseEntry: null,
    affectedZones: null,
    pendingHqDelta: null,
    enemyHqHologramDrop: null,
    particleBursts: [],
    shakeTrigger: null,
    shockDimNonce: 0,
    bossAttackNonce: 0,
    bossCurseNonce: 0,
    bossDamageNonce: 0,
    bossLoomNonce: 0,
    enemyHqFlap: null,
    enemyHqNixie: null,
    enemyHqTurnStartPower: undefined,
    bossHandSlam: null,
    bossHandSlamWave: null,
    enemySpotlight: null,
    bossCurseFling: null,
    stampTrigger: null,
    cardFlight: null,
    cardExit: null,
    dustBurst: null,
    paperShatter: null,
    conduitArcs: [],
    shieldRipple: null,
    shieldFortify: null,
    playerHqHit: null,
    statuePulse: null,
    statuePulses: createInitialStatuePulses(),
    dialMode: 'silent_quick',
    dialSnapNonce: 0,
    minionLunge: null,
    minionHit: null,
    minionIncapacitate: null,
    ongoingPulse: null,
    cardActivations: [],
    stagedPolicyVanish: null,
    ongoingVanish: null,
    floatingNumbers: [],
    hitstopNonce: 0,
    hitstopDurationMs: 0,
  };
}

export interface StaggeredBeatImpact {
  /** Base offset from beat start in ms at 1x speed (scaled proportionally with beat duration / speed) */
  offsetMs: number;
  /** Executed at offsetMs (fires per-card impact VFX/audio/shake/hitstop) */
  onImpact?: (ctx: BeatRuntimeContext) => void;
  /** Incrementally patches presentedState right as this staggered sub-impact lands */
  applyToPresented?: (prev: GameState, truth: GameState) => GameState;
}

export interface ChoreographyBeat {
  id: string;
  kind: ChoreographyBeatKind;
  durationMs: number;
  impactRatio: number;
  hitstopMs?: number;
  /** Optional tight pre-beat gap in ms (used for rapid dealer wave drops, multi-sweep chains & retaliations) */
  tightBufferMs?: number;
  cameraHint?: CameraPresetId;
  /** Areas this settlement beat touches; `action_demo` beats are framed to exactly these */
  affectedZones?: SettlementZone[];
  /** Last beat of one card's settlement: the sequencer guarantees a short breath before moving on */
  settlesCard?: boolean;
  statueTargets?: StatKey[];
  /** Executed immediately when beat begins */
  onStart?: (ctx: BeatRuntimeContext) => void;
  /** Executed at impactRatio (mutates presentedState & fires impact VFX/audio) */
  onImpact?: (ctx: BeatRuntimeContext) => void;
  /** Patch presentedState at impactRatio (or defensive reconciliation when staggeredImpacts are present) */
  applyToPresented?: (prev: GameState, truth: GameState) => GameState;
  /** Optional staggered sub-impacts fired in order within one cohesive beat (e.g. enemy wave drops) */
  staggeredImpacts?: StaggeredBeatImpact[];
}

export interface BeatTimingSnapshot {
  durationMs: number;
  impactRatio: number;
  /** Authored length divided by real length: what a hand-timed part inside this beat has to be divided by */
  speed: number;
}

export interface BeatRuntimeContext {
  updateChoreography: (updater: (prev: SceneChoreographyState) => SceneChoreographyState) => void;
  emitFloatingNumber: (
    pos: [number, number, number],
    text: string,
    tone: FloatingNumberTone,
  ) => void;
  emitConduit: (
    from: [number, number, number],
    to: [number, number, number],
    colorA: string,
    colorB: string,
    durationMs: number,
    style: ConduitStyle,
  ) => void;
  triggerShake: (amp: number, durationMs: number, fovPunchDeg?: number, axis?: 'vertical') => void;
  triggerHitstop: (ms: number) => void;
  fireApCommitFlash: (tab: APChartTab, cardId?: CardId) => void;
  emitCardActivation?: (params: Omit<CardActivationTrigger, 'id' | 'nonce'>) => void;
  /** Returns the active beat's exact speed-scaled durationMs & impactRatio for 1-frame AV sync */
  getBeatTiming: () => BeatTimingSnapshot;
}
