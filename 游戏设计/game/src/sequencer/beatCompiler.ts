import type {
  CardId,
  CatalogCardId,
  EnemyRole,
  GameEvent,
  GameState,
  KillVariant,
  LanguageMode,
  MinionInstance,
  OngoingInstance,
  StagedPolicyCard,
  StatKey,
  Stats,
} from '../engine/types';
import { CARD_CATALOG } from '../engine/cards';
import { replayTurnPlays } from '../engine/reducer';
import { audioDirector } from '../audio/AudioDirector';
import { computeCrisisFlapPlan } from '../scene/crisisFlapTiming';
import { computeDialRollDurationMs } from '../scene/dialRoll';
import {
  ANCHOR_POSITIONS,
  PARCHMENT_LEDGER_BOUNDS,
  STATUE_LAYOUT,
  getEnemyKillCameraPreset,
  getEnemySlotCameraPreset,
  getEnemySlotPos,
  getPlayerOngoingAnchor,
  getPlayerSlotPos,
  getStagedPolicyAnchor,
  getSettlementZonesAt,
  type SettlementZone,
  getStatueCameraPreset,
  resolveEntityWorldPos,
} from '../scene/spatialAnchors';
import {
  createZeroStats,
  type BeatRuntimeContext,
  type CardActivationTrigger,
  type CardFlightStyle,
  type CardLandingKind,
  type ChoreographyBeat,
  type ChoreographyBeatKind,
  type CurseExit,
  type ParticleBurst,
  type StagedPolicyVanishItem,
  type StagedPolicyVanishReason,
} from './types';

/**
 * V3.4 Three Solemn Archival Conduit Tones (P0-2: Zero neon / mobile-magic hues!)
 * - Crimson Ink: crisis damage, attacks, HQ->statue drain
 * - Matte Antique Gold: fiscal/domestic buffs, shields, Enemy HQ suppression
 * - Prussian Steel Blue: liquidity, 5 INTL comparator cards, orderly unchaining
 */
const CONDUIT_CRIMSON: readonly [string, string] = ['#8E1E1A', '#4A0D0B'];
const CONDUIT_GOLD: readonly [string, string] = ['#B59352', '#6B5329'];
const CONDUIT_PRUSSIAN: readonly [string, string] = ['#2B5878', '#19354B'];

/** Top of the split-flap clock, where the gold hologram drops in. */
const HQ_CLOCK_MOUTH: [number, number, number] = [
  ANCHOR_POSITIONS.enemyHq[0] - 0.46,
  1.02,
  ANCHOR_POSITIONS.enemyHq[2] + 0.12,
];

/** Where floating Crisis Pressure labels rise from: the clock's left shoulder, clear of the gold figure and of the two plates. */
const HQ_LABEL_POS: [number, number, number] = [
  ANCHOR_POSITIONS.enemyHq[0] - 1.24,
  1.12,
  ANCHOR_POSITIONS.enemyHq[2],
];

const SHOCK_POLICY_IDS = new Set<string>([
  'ar1_rodrigazo_adjust',
  'ar1_plan_bonex',
  'ar2_pesification_shock',
]);

/** Monotonic global nonces so cleared triggers NEVER collide back to 1 across turns or resets */
let enemyExitNonceSeq = 0;
let nextEnemyHqFlapNonce = 0;
let nextEnemyHqNixieNonce = 0;
let nextTriggerNonceSeq = 0;
const allocTriggerNonce = (): number => ++nextTriggerNonceSeq;

/** Adds particle bursts for this frame; the scene emits each id exactly once. */
function fireParticleBursts(ctx: BeatRuntimeContext, bursts: Omit<ParticleBurst, 'id'>[]): void {
  if (bursts.length === 0) return;
  const stamped = bursts.map((b) => ({ ...b, id: `burst_${allocTriggerNonce()}` }));
  ctx.updateChoreography((p) => ({
    ...p,
    particleBursts: [...(p.particleBursts ?? []).slice(-12), ...stamped],
  }));
}

function fireCardActivation(
  ctx: BeatRuntimeContext,
  params: Omit<CardActivationTrigger, 'id' | 'nonce'>,
): void {
  if (ctx.emitCardActivation) {
    ctx.emitCardActivation(params);
    return;
  }
  const nonce = allocTriggerNonce();
  ctx.updateChoreography((p) => ({
    ...p,
    cardActivations: [
      ...(p.cardActivations ?? []).slice(-7),
      { ...params, id: `act_${nonce}`, nonce },
    ],
  }));
}

function buildStagedPolicyVanishItems(
  stagedList: StagedPolicyCard[],
  reason: StagedPolicyVanishReason,
  nonce: number,
  staggerMs: number,
  durationMs: number,
): StagedPolicyVanishItem[] {
  const total = stagedList.length;
  const compactStack = total >= 4;
  const scale = compactStack ? 0.64 : 0.66;
  return stagedList.map((staged, idx) => ({
    id: `vanish_${reason}_${nonce}_${staged.playId}`,
    playId: staged.playId,
    cardId: staged.cardId,
    pos: getStagedPolicyAnchor(idx, total),
    scale,
    tiltZ: (idx % 2 === 0 ? -1 : 1) * 0.014,
    isIntl: isIntlCardId(staged.cardId),
    reason,
    delayMs: Math.round(idx * staggerMs),
    durationMs: Math.round(durationMs),
  }));
}

/** Extra close-up reaction hold after every enemy death animation finishes (0.5s at 1x) */
const DEATH_POST_HOLD_MS = 500;

/**
 * The machine throws the enemy's cards face down, one every `shotMs`, then he turns them over one by one (ms @ 1x). It needs
 * `leadMs` to wake up and turn. The first card is open `turnMs` after the last one was thrown, each of the others as soon as
 * the same hand, or his other one, can have seen to it.
 */
const ENEMY_DEAL = { leadMs: 420, shotMs: 270, turnMs: 1410, sameHandMs: 1060, otherHandMs: 620, tailMs: 310 } as const;
/** With reduced motion the cards just appear in their places */
const ENEMY_DEAL_REDUCED = { leadMs: 0, shotMs: 0, turnMs: 146, sameHandMs: 100, otherHandMs: 100, tailMs: 174 } as const;

/** Dedicated rotating spotlight reading time for each newly dropped enemy card (2s @ 1x) */
const ENEMY_SPOTLIGHT_DURATION_MS = 2000;

function isIntlCardId(cardId: CardId | undefined): boolean {
  if (!cardId || cardId === 'ar2_corralito_gate') return false;
  const def = CARD_CATALOG[cardId];
  return Boolean(def?.origin?.startsWith('intl_'));
}

function isPierceCardId(cardId: CardId | undefined): boolean {
  if (!cardId || cardId === 'ar2_corralito_gate') return false;
  return Boolean(CARD_CATALOG[cardId]?.pierceTaunt);
}

/** A gauge and the clock carry their own names: over them the figure is enough */
const signed = (amt: number): string => (amt > 0 ? `+${amt}` : `${amt}`);

function formatShieldDelta(amt: number, blocked: boolean, lang: LanguageMode): string {
  if (blocked) {
    return lang === 'en' ? `Blocked -${amt}` : `格挡 -${amt}`;
  }
  return lang === 'en' ? `Shield +${amt}` : `护盾 +${amt}`;
}

function formatHqHit(amt: number, lang: LanguageMode): string {
  return lang === 'en' ? `Indicator -${amt}` : `指标扣减 -${amt}`;
}

function formatMinionDmg(amt: number, lang: LanguageMode): string {
  return lang === 'en' ? `Damage -${amt}` : `伤害 -${amt}`;
}

function shallowCloneState(s: GameState): GameState {
  return {
    ...s,
    stats: { ...s.stats },
    turnStartStats: s.turnStartStats ? { ...s.turnStartStats } : { ...s.stats },
    turnPlayerStatCons: s.turnPlayerStatCons ? { ...s.turnPlayerStatCons } : createZeroStats(),
    turnPlayerStatGains: s.turnPlayerStatGains ? { ...s.turnPlayerStatGains } : createZeroStats(),
    stagedPolicyCards: (s.stagedPolicyCards ?? []).map((p) => ({ ...p })),
    turnPlayedActions: [...(s.turnPlayedActions ?? [])],
    turnUndoablePlayIds: [...(s.turnUndoablePlayIds ?? [])],
    boss: { ...s.boss },
    hand: [...s.hand],
    playerMinions: s.playerMinions.map((m) => ({ ...m })),
    enemyMinions: s.enemyMinions.map((m) => ({ ...m })),
    playerOngoing: s.playerOngoing.map((o) => ({ ...o })),
    enemyOngoing: s.enemyOngoing.map((o) => ({ ...o })),
  };
}

// Statue stat-change feedback is driven progressively by VitalPedestals' rolling mechanical wheel audio.

function setStatsExplicit(prev: GameState, targetValues: Partial<Stats>): GameState {
  const next = shallowCloneState(prev);
  for (const key of ['CT', 'FS', 'RO'] as const) {
    const val = targetValues[key];
    if (val !== undefined) {
      next.stats[key] = prev.mode === 'tutorial' ? Math.max(0, val) : val;
    }
  }
  return next;
}

function fireMultiStatuePulses(
  ctx: BeatRuntimeContext,
  entries: Array<{ stat: StatKey; delta: number; afterValue: number }>,
): void {
  if (entries.length === 0) return;
  const stamped = entries.map((item) => ({
    ...item,
    statNonce: allocTriggerNonce(),
    pulseNonce: allocTriggerNonce(),
  }));
  ctx.updateChoreography((p) => {
    const nextPulses = { ...p.statuePulses };
    let lastPulse = p.statuePulse;
    for (const item of stamped) {
      nextPulses[item.stat] = {
        nonce: item.statNonce,
        delta: item.delta,
        afterValue: item.afterValue,
      };
      lastPulse = {
        nonce: item.pulseNonce,
        stat: item.stat,
        delta: item.delta,
        afterValue: item.afterValue,
      };
    }
    return {
      ...p,
      statuePulse: lastPulse,
      statuePulses: nextPulses,
    };
  });
}

function patchBossPower(prev: GameState, delta: number): GameState {
  const next = shallowCloneState(prev);
  next.boss.power = Math.max(0, prev.boss.power + delta);
  return next;
}

function upsertMinionFromTruth(
  prev: GameState,
  truth: GameState,
  side: 'player' | 'enemy',
  instanceId?: string,
  cardId?: string,
): GameState {
  const next = shallowCloneState(prev);
  const srcList: MinionInstance[] =
    side === 'player' ? truth.playerMinions : truth.enemyMinions;
  const dstList: MinionInstance[] =
    side === 'player' ? next.playerMinions : next.enemyMinions;

  const found =
    (instanceId ? srcList.find((m) => m.instanceId === instanceId) : undefined) ??
    (cardId
      ? srcList.find(
          (m) => m.cardId === cardId && !dstList.some((d) => d.instanceId === m.instanceId),
        )
      : undefined);

  if (found) {
    const existingIdx = dstList.findIndex((m) => m.instanceId === found.instanceId);
    if (existingIdx >= 0) {
      dstList[existingIdx] = { ...found };
    } else {
      dstList.push({ ...found });
    }
  }
  return next;
}

/** An enemy's attack grows; its health stays as shown, since any healing later this turn has a beat of its own */
function growEnemyFromTruth(prev: GameState, truth: GameState, instanceId?: string, cardId?: CardId): GameState {
  const hp = prev.enemyMinions.find((m) => m.instanceId === instanceId)?.hp;
  const next = upsertMinionFromTruth(prev, truth, 'enemy', instanceId, cardId);
  if (hp === undefined) return next;
  return { ...next, enemyMinions: next.enemyMinions.map((m) => (m.instanceId === instanceId ? { ...m, hp } : m)) };
}

function patchMinionHp(
  prev: GameState,
  side: 'player' | 'enemy',
  instanceId: string | undefined,
  deltaHp: number,
): GameState {
  if (!instanceId) return prev;
  const next = shallowCloneState(prev);
  const list = side === 'player' ? next.playerMinions : next.enemyMinions;
  const idx = list.findIndex((m) => m.instanceId === instanceId);
  if (idx >= 0) {
    list[idx] = { ...list[idx], hp: Math.max(0, list[idx].hp + deltaHp) };
  }
  return next;
}

function incapacitateMinion(
  prev: GameState,
  instanceId: string | undefined,
): GameState {
  if (!instanceId) return prev;
  const next = shallowCloneState(prev);
  const idx = next.enemyMinions.findIndex((m) => m.instanceId === instanceId);
  if (idx >= 0) {
    next.enemyMinions[idx] = {
      ...next.enemyMinions[idx],
      hp: 0,
      incapacitated: true,
    };
  }
  return next;
}

function removeMinion(
  prev: GameState,
  side: 'player' | 'enemy',
  instanceId: string | undefined,
): GameState {
  if (!instanceId) return prev;
  const next = shallowCloneState(prev);
  if (side === 'player') {
    next.playerMinions = next.playerMinions.filter((m) => m.instanceId !== instanceId);
  } else {
    next.enemyMinions = next.enemyMinions.filter((m) => m.instanceId !== instanceId);
  }
  return next;
}

function upsertOngoingFromTruth(
  prev: GameState,
  truth: GameState,
  instanceId?: string,
  cardId?: string,
): GameState {
  const next = shallowCloneState(prev);
  const found: OngoingInstance | undefined =
    (instanceId ? truth.playerOngoing.find((o) => o.instanceId === instanceId) : undefined) ??
    (cardId ? truth.playerOngoing.find((o) => o.cardId === cardId) : undefined);

  if (found) {
    const idx = next.playerOngoing.findIndex((o) => o.instanceId === found.instanceId);
    if (idx >= 0) next.playerOngoing[idx] = { ...found };
    else next.playerOngoing.push({ ...found });
  }
  return next;
}

function removePersistent(prev: GameState, instanceId?: string): GameState {
  if (!instanceId) return prev;
  const next = shallowCloneState(prev);
  next.playerOngoing = next.playerOngoing.filter((o) => o.instanceId !== instanceId);
  next.playerMinions = next.playerMinions.filter((m) => m.instanceId !== instanceId);
  return next;
}

function syncOngoingFromTruth(prev: GameState, truth: GameState, instanceId?: string): GameState {
  if (!instanceId) return prev;
  const found = truth.playerOngoing.find((o) => o.instanceId === instanceId);
  if (!found) return prev;
  const next = shallowCloneState(prev);
  const idx = next.playerOngoing.findIndex((o) => o.instanceId === instanceId);
  if (idx >= 0) next.playerOngoing[idx] = { ...found };
  else next.playerOngoing.push({ ...found });
  return next;
}

function groupEventsByCausality(events: GameEvent[]): GameEvent[][] {
  const groups: GameEvent[][] = [];
  let currentGroup: GameEvent[] = [];
  let currentGroupId: number | undefined;

  for (const ev of events) {
    if (ev.groupId !== undefined && ev.groupId === currentGroupId && currentGroup.length > 0) {
      currentGroup.push(ev);
    } else {
      if (currentGroup.length > 0) groups.push(currentGroup);
      currentGroup = [ev];
      currentGroupId = ev.groupId;
    }
  }
  if (currentGroup.length > 0) groups.push(currentGroup);
  return groups;
}

/**
 * Fixed running order of a turn settlement. Beats are stably sorted by phase, so an enemy's attack and
 * the pressure it adds to the HQ can come from one event group and still land in their own steps.
 */
const PHASE = {
  OPENING: 0,
  PLAYED_CARDS: 5,
  CURSE_BURN: 22,
  ENEMY_UNITS: 40,
  STAGED_CLEANUP: 60,
  STATUES: 70,
  ENEMY_TO_HQ: 75,
  HQ_CLOCK: 80,
  SHATTER: 85,
  WAVE_COUNTER: 88,
  NEW_ENEMIES: 90,
  CURSE_ENTRY: 95,
  OUTCOME: 100,
} as const;

const PHASE_BY_KIND: Partial<Record<ChoreographyBeatKind, number>> = {
  CURSE_EXILE: PHASE.CURSE_BURN,
  STAGED_POLICY_SETTLE: PHASE.STAGED_CLEANUP,
  STAGED_POLICY_VANISH: PHASE.STAGED_CLEANUP,
  STATUE_SETTLE_CONS: PHASE.STATUES,
  STATUE_SETTLE_GAINS: PHASE.STATUES,
  ENEMY_SETTLE_PAUSE: PHASE.STATUES,
  ENEMY_HQ_FLAP_SETTLE: PHASE.HQ_CLOCK,
  BOSS_SHATTER: PHASE.SHATTER,
  ENEMY_HQ_NIXIE_ADVANCE: PHASE.WAVE_COUNTER,
  CURSE_DROP: PHASE.CURSE_ENTRY,
  OUTCOME_REVEAL: PHASE.OUTCOME,
};

function getTurnEndGroupPriority(
  group: GameEvent[],
  hasTurnStarted: boolean,
  hasSequenceOutcome: boolean,
): number {
  // TrainingGround opening enemy drop-in precedes combat resolution
  if (
    !hasTurnStarted &&
    !hasSequenceOutcome &&
    group.some((e) => e.type === 'ENEMY_CARD_DROP_IN' && e.phase === 'turn_start')
  ) {
    return PHASE.OPENING;
  }
  // 1. 我方政策 (player ongoing regimes / 2-step projects)
  if (group.some((e) => e.phase === 'player_ongoing_tick')) return 15;
  // 2. 我方单位 (player institutions: auto-strike, healing)
  if (group.some((e) => e.phase === 'player_minion_tick')) return 20;
  // 2.2 手牌区诅咒牌就地焚化（属于「所有牌结算」）
  if (group.some((e) => e.phase === 'hand_cleanup')) return PHASE.CURSE_BURN;
  // 2.5 统一敌方退场清算 (all player-action + project + institution kills liquidated together before enemy turn!)
  if (
    group.some(
      (e) =>
        e.phase === 'incapacitated_cleanup' &&
        e.detail !== 'retaliation_death' &&
        e.detail !== 'retaliation_mother_collapse',
    )
  ) {
    return 25;
  }
  // 3. 敌方政策 (enemy ongoing effects)
  if (
    group.some(
      (e) =>
        e.source?.kind === 'enemy_ongoing' ||
        e.target?.kind === 'enemy_ongoing',
    )
  ) {
    return 30;
  }
  // 4. 敌方单位 (surviving enemy minions & tutorial direct crisis attack)
  if (group.some((e) => e.phase === 'enemy_minion_attack')) return PHASE.ENEMY_UNITS;
  if (group.some((e) => e.phase === 'boss_attack')) return 45;
  // 4.5 反击退场清算 (shield-retaliation kills liquidated together with full close-ups after enemy attacks)
  if (group.some((e) => e.phase === 'incapacitated_cleanup')) return 47;
  // 7a. Next turn start & incoming wave drop-in (strictly after Step 5 Statues & Step 6 Enemy HQ Close-Up)
  if (group.some((e) => e.type === 'TURN_STARTED' || e.phase === 'turn_start')) return PHASE.NEW_ENEMIES;
  // 7b. Final resolution / outcome
  if (group.some((e) => e.phase === 'resolution' || e.type === 'OUTCOME_REACHED')) return PHASE.OUTCOME;
  return 50;
}

function orderTurnEndGroups(
  rawGroups: GameEvent[][],
  hasTurnStarted: boolean,
  hasSequenceOutcome: boolean,
): GameEvent[][] {
  return rawGroups
    .map((group, idx) => ({
      group,
      idx,
      priority: getTurnEndGroupPriority(group, hasTurnStarted, hasSequenceOutcome),
    }))
    .sort((a, b) => a.priority - b.priority || a.idx - b.idx)
    .map((item) => item.group);
}

/** Longest settlement (at 1x, close-ups excluded) that plays at full length. */
const SETTLEMENT_SOFT_CAP_MS = 36000;

const UNCOMPRESSED_KINDS = new Set<ChoreographyBeatKind>([
  'ENEMY_CARD_SPOTLIGHT',
  'ENEMY_CARD_DROP_IN',
  'ENEMY_DEATH',
  'STAGED_POLICY_VANISH',
  'PROJECT_VANISH',
  'ENEMY_HQ_FLAP_SETTLE',
  'ENEMY_HQ_NIXIE_ADVANCE',
  'CURSE_DROP',
]);

/** Phases in which one event group is one card doing its thing. */
const isCardPhase = (phase: number): boolean =>
  (phase > PHASE.OPENING && phase <= PHASE.CURSE_BURN) ||
  (phase >= 30 && phase <= 45) || // enemy regimes, units, tutorial attack
  phase === PHASE.ENEMY_TO_HQ;

/**
 * Puts the beats into the locked settlement order. Within a phase the engine's order is kept, and each
 * card's beats stay together: they share one camera frame and end with a guaranteed short pause.
 */
function orderSettlementBeats(
  beats: ChoreographyBeat[],
  groupMarks: ReadonlyArray<{ from: number; phase: number }>,
  phaseByBeatId: ReadonlyMap<string, number>,
): ChoreographyBeat[] {
  const runs = new Map<string, ChoreographyBeat[]>();
  let markIdx = 0;
  const ordered = beats
    .map((beat, idx) => {
      while (markIdx + 1 < groupMarks.length && groupMarks[markIdx + 1].from <= idx) markIdx += 1;
      const phase =
        phaseByBeatId.get(beat.id) ?? PHASE_BY_KIND[beat.kind] ?? groupMarks[markIdx].phase;
      // Every replayed play is a card of its own although they share one mark
      const runKey = `${beat.kind === 'PLAYED_CARD_SETTLE' ? beat.id : markIdx}:${phase}`;
      const run = runs.get(runKey);
      if (run) run.push(beat);
      else runs.set(runKey, [beat]);
      return { beat, idx, phase };
    })
    .sort((a, b) => a.phase - b.phase || a.idx - b.idx);

  for (const [key, run] of runs) {
    const phase = Number(key.slice(key.indexOf(':') + 1));
    if (!isCardPhase(phase)) continue;
    run[run.length - 1].settlesCard = true;
    const framed = run.filter((b) => b.cameraHint === 'action_demo' && b.kind !== 'ENEMY_DEATH');
    const zones = [...new Set(framed.flatMap((b) => b.affectedZones ?? []))];
    if (zones.length > 0) for (const b of framed) b.affectedZones = zones;
  }

  // While cards settle, a quick statue-only beat widens the current frame instead of whipping over to the
  // statues and back: their own close-up comes right after the last card.
  let frame: SettlementZone[] = ['player_board'];
  for (const { beat, phase } of ordered) {
    const zones = beat.affectedZones;
    if (beat.cameraHint !== 'action_demo' || !zones || zones.length === 0 || !isCardPhase(phase)) continue;
    if (zones.length === 1 && zones[0] === 'statues') {
      beat.affectedZones = frame.includes('statues') ? frame : [...frame, 'statues'];
    } else {
      frame = zones;
    }
  }
  return ordered.map(({ beat }) => beat);
}

export interface CompileSequenceResult {
  beats: ChoreographyBeat[];
  initialPresented: GameState;
  isTurnSequence: boolean;
  hasTurnStarted: boolean;
}

/**
 * V3.4 KARDS x Inscryption Causality Beat Compiler:
 * - P0-1: Passes exact sequencer timing into flight/stamp triggers (single synchronized impact!)
 * - P0-2: Matte paper/ink/brass VFX & 3 solemn conduit tones (Crimson Ink / Antique Gold / Prussian Blue)
 * - P0-3: Vertical shred/ash & wax-fracture exits + dignified Chinese/English floating deltas
 * - P1: Four distinct physical grammars (POLICY / UNIT / REGIME / ENEMY)
 * - P2: Four rule-turning high-contrast moments (Shock Slam, Regime Lock/Unchain, Curse Exile, INTL Prussian Blue)
 * - Req #12: Dynamic 1 / 2 / 3-Statue subset camera framing across all 7 non-empty subsets
 */
export function compileChoreographyBeats(
  preState: GameState,
  truthState: GameState,
  newEvents: GameEvent[],
  lastHandOrigin: [number, number, number],
  reducedMotion = false,
  lang: LanguageMode = 'bilingual',
  turnStartBossPower?: number,
): CompileSequenceResult {
  const beats: ChoreographyBeat[] = [];
  let beatCounter = 0;
  const nextId = (prefix: string) => `${prefix}_${++beatCounter}`;

  const isTurnSequence = newEvents.some(
    (e) =>
      e.phase === 'incapacitated_cleanup' ||
      e.phase === 'enemy_minion_attack' ||
      e.phase === 'boss_attack' ||
      e.phase === 'player_ongoing_tick' ||
      e.phase === 'player_minion_tick' ||
      e.phase === 'hand_cleanup' ||
      e.phase === 'turn_start' ||
      e.type === 'TURN_STARTED' ||
      // P was already 0 when the player signed off: the finale is the whole settlement
      (e.type === 'BOSS_SHATTERED' && e.phase === 'resolution'),
  );
  const hasTurnStarted = newEvents.some((e) => e.type === 'TURN_STARTED');
  const hasSequenceOutcome =
    truthState.outcome !== 'ongoing' || newEvents.some((e) => e.type === 'OUTCOME_REACHED');
  const settlesStatsThisRun = isTurnSequence || hasTurnStarted || hasSequenceOutcome;
  const hasEnemyHqVisible =
    truthState.mode !== 'tutorial' || truthState.boss.targetStat !== 'CT';
  const deferEnemyHqVisuals = isTurnSequence && hasEnemyHqVisible;
  const applyBossPowerForBeat = (prev: GameState, delta: number): GameState =>
    deferEnemyHqVisuals ? prev : patchBossPower(prev, delta);

  // Player actions already updated HUD & 3D statues live during the turn; NEVER rewind presented stats
  // back to turn-start baseline at END_TURN. Only settle actual new deltas (ongoing ticks, curses, attacks).
  const initialPresented = shallowCloneState(preState);
  initialPresented.stats = { ...preState.stats };
  const playedEv = newEvents.find((e) => e.type === 'CARD_PLAYED');
  if (playedEv?.cardId) {
    const idx = initialPresented.hand.findIndex(
      (c) => c.cardId === playedEv.cardId && !truthState.hand.some((t) => t.uid === c.uid),
    );
    if (idx >= 0) {
      initialPresented.hand.splice(idx, 1);
    }
  }
  if (isTurnSequence && !playedEv) {
    initialPresented.hand = preState.hand.filter((c) => truthState.hand.some((t) => t.uid === c.uid));
  }

  const simStateForPos = shallowCloneState(preState);
  const simStats: Stats = { ...initialPresented.stats };

  // Everything each statue loses in THIS run (costs, ongoing drains, retained curses, enemy attacks).
  // Gains are whatever is left between that low point and the engine's final value.
  const statLosses: Stats = createZeroStats();
  let statueSettlementEmitted = false;
  let enemyHqCloseUpEmitted = false;
  let hadEnemyActionThisRun = false;
  let bossShatterEmitted = false;
  let outcomeRevealEmitted = false;
  let pendingBossShatter = false;
  let pendingBossShatterOrigin: [number, number, number] | undefined;
  let pendingOutcomeEv: GameEvent | null = null;
  let ledgerSwept = false;

  // Crisis Pressure settles in two legs: enemy cards push it up, then the player's total pulls it down.
  const hqStartP = Math.round(turnStartBossPower ?? preState.boss.power);
  const hqFinalP = Math.round(truthState.boss.power);
  const hqUpTotal = Math.max(
    hqFinalP - hqStartP,
    newEvents.reduce((sum, e) => sum + (e.type === 'BOSS_POWER_UP' ? (e.amount ?? 0) : 0), 0),
  );
  const hqPeakP = hqStartP + hqUpTotal;

  /**
   * Player damage to the HQ while the clock is held: the gold hologram takes it (and shows it), the
   * clock itself only moves in the two-leg settlement.
   */
  const accrueHqDamage = (ctx: BeatRuntimeContext, amount: number): void => {
    if (amount <= 0) return;
    ctx.updateChoreography((p) => ({
      ...p,
      bossDamageNonce: p.bossDamageNonce + 1,
      pendingHqDelta: deferEnemyHqVisuals
        ? (p.pendingHqDelta ?? Math.round(preState.boss.power) - hqStartP) - amount
        : p.pendingHqDelta,
    }));
    if (!deferEnemyHqVisuals && hasEnemyHqVisible) {
      ctx.emitFloatingNumber(HQ_LABEL_POS, signed(-amount), 'boss_down');
    }
  };

  // Curses the enemy put straight into the next hand: hidden until their entry close-up has played.
  const claimedCurseUids = new Set<string>();
  const curseEntries = new Map<GameEvent, { uid: string; order: number }>();
  for (const ev of newEvents) {
    if (ev.type !== 'CURSE_INJECTED' || truthState.outcome !== 'ongoing') continue;
    const inst = truthState.hand.find(
      (c) =>
        c.cardId === ev.cardId &&
        !claimedCurseUids.has(c.uid) &&
        !preState.hand.some((h) => h.uid === c.uid),
    );
    if (!inst) continue;
    claimedCurseUids.add(inst.uid);
    curseEntries.set(ev, { uid: inst.uid, order: curseEntries.size });
  }
  const curseUidsInOrder = [...claimedCurseUids];
  /** Truth hand as the player may see it once the first `revealed` curse entries have finished. */
  const visibleTruthHand = (truth: GameState, revealed = 0): GameState['hand'] => {
    const hidden = curseUidsInOrder.slice(revealed);
    return hidden.length === 0 ? [...truth.hand] : truth.hand.filter((c) => !hidden.includes(c.uid));
  };

  // Non-numerical tabletop statue contact feedback: conduits arrive -> statue vibrates + 3D prop reacts!
  // All attack beams, impact shakes, and statue recoil animations complete strictly inside overview (`action_demo`).
  const emitStatueFeedbackBeat = (opts: {
    idPrefix: string;
    changes: Array<{ stat: StatKey; amount: number; sourcePos: [number, number, number] }>;
    positiveTone: readonly [string, string];
    isIntl: boolean;
    conduitStyleForLoss?: 'hq_conduit' | 'lightning';
    showFloating?: boolean;
  }) => {
    if (opts.changes.length === 0) return;
    const agg = new Map<StatKey, { amount: number; sourcePos: [number, number, number] }>();
    for (const item of opts.changes) {
      if (!item.amount) continue;
      const prev = agg.get(item.stat);
      if (prev) {
        prev.amount += item.amount;
      } else {
        agg.set(item.stat, { amount: item.amount, sourcePos: item.sourcePos });
      }
    }
    const entries = Array.from(agg.entries()).filter(([, v]) => v.amount !== 0);
    if (entries.length === 0) return;

    const hasLoss = entries.some(([, info]) => info.amount < 0);

    beats.push({
      id: nextId(opts.idPrefix),
      kind: 'STATUE_FEEDBACK',
      durationMs: reducedMotion ? 300 : 540,
      impactRatio: 0.42,
      cameraHint: 'action_demo',
      affectedZones: getSettlementZonesAt(entries.map(([, v]) => v.sourcePos), ['statues']),
      onStart: (ctx) => {
        for (const [s, info] of entries) {
          const isLoss = info.amount < 0;
          const tone = isLoss ? CONDUIT_CRIMSON : opts.positiveTone;
          ctx.emitConduit(
            info.sourcePos,
            STATUE_LAYOUT[s].anchorPos,
            tone[0],
            tone[1],
            340,
            isLoss ? (opts.conduitStyleForLoss ?? 'hq_conduit') : 'card_link',
          );
        }
      },
      onImpact: (ctx) => {
        if (hasLoss) {
          ctx.triggerShake(0.085, 110);
        }
        fireMultiStatuePulses(
          ctx,
          entries.map(([s, info]) => ({
            stat: s,
            delta: info.amount,
            afterValue: simStats[s],
          })),
        );
        for (const [s, info] of entries) {
          audioDirector.playStatueTouch(s, info.amount < 0);
          if (opts.showFloating !== false) {
            ctx.emitFloatingNumber(
              STATUE_LAYOUT[s].floatPos,
              signed(info.amount),
              info.amount < 0 ? 'stat_loss' : opts.isIntl ? 'intl' : 'stat_gain',
            );
          }
        }
      },
    });
  };

  // One leg of the statue settlement: every affected wheel rolls together, all down or all up.
  // Beams, hit shakes and statue recoil have already played while the cards settled.
  const emitWheelLeg = (
    kind: Extract<ChoreographyBeatKind, 'STATUE_SETTLE_CONS' | 'STATUE_SETTLE_GAINS'>,
    targetValues: Partial<Stats>,
  ): boolean => {
    const entries: Array<{ stat: StatKey; delta: number; afterValue: number }> = [];
    let maxAbsDelta = 0;
    for (const s of ['CT', 'FS', 'RO'] as const) {
      const targetVal = targetValues[s];
      if (targetVal === undefined) continue;
      const delta = targetVal - simStats[s];
      if (delta === 0) continue;
      entries.push({ stat: s, delta, afterValue: targetVal });
      maxAbsDelta = Math.max(maxAbsDelta, Math.abs(delta));
      simStats[s] = targetVal;
    }
    if (entries.length === 0) return false;

    const focusStats = entries.map((e) => e.stat);
    // Together with the pause before it the camera has 480ms to get there; these beats run in real time (see pacing.ts)
    const cameraLeadMs = reducedMotion ? 160 : 180;
    const wheelMs = reducedMotion ? 0 : computeDialRollDurationMs(Math.max(1, maxAbsDelta));
    // Losses get the longer hold so the player can absorb them before the recovery leg starts
    const postLatchHoldMs = reducedMotion ? 300 : kind === 'STATUE_SETTLE_CONS' ? 400 : 340;
    const totalMs = cameraLeadMs + wheelMs + postLatchHoldMs;
    const impactRatio = cameraLeadMs / totalMs;
    const camPreset = reducedMotion ? 'action_demo' : getStatueCameraPreset(focusStats);
    const patchMap: Partial<Stats> = {};
    for (const e of entries) patchMap[e.stat] = e.afterValue;

    beats.push({
      id: nextId(kind === 'STATUE_SETTLE_CONS' ? 'settle_statue_losses' : 'settle_statue_gains'),
      kind,
      durationMs: totalMs,
      impactRatio,
      cameraHint: camPreset,
      affectedZones: ['statues'],
      statueTargets: focusStats,
      onImpact: (ctx) => {
        for (const e of entries) {
          ctx.emitFloatingNumber(
            STATUE_LAYOUT[e.stat].floatPos,
            signed(e.delta),
            e.delta < 0 ? 'stat_loss' : 'stat_gain',
          );
        }
      },
      applyToPresented: (prev) => setStatsExplicit(prev, patchMap),
    });
    return true;
  };

  // 雕像两段式结算：先结算全部下降，再结算全部上升。
  const flushStatueSettlements = () => {
    if (statueSettlementEmitted) return;
    statueSettlementEmitted = true;

    const lows: Partial<Stats> = {};
    const finals: Partial<Stats> = {};
    for (const s of ['CT', 'FS', 'RO'] as const) {
      const start = simStats[s];
      const final = truthState.stats[s];
      let low = Math.min(start + statLosses[s], final, start);
      // A stat that survives the turn must never flash 0 between the two legs
      if (low <= 0 && final >= 1) low = 1;
      lows[s] = low;
      finals[s] = final;
    }
    const lost = emitWheelLeg('STATUE_SETTLE_CONS', lows);
    const gained = emitWheelLeg('STATUE_SETTLE_GAINS', finals);
    // Even if shields absorbed 100% of enemy damage (zero wheel change), pause briefly when no Enemy HQ close-up follows
    if (!lost && !gained && hadEnemyActionThisRun && !deferEnemyHqVisuals) {
      beats.push({
        id: nextId('enemy_settle_pause'),
        kind: 'ENEMY_SETTLE_PAUSE',
        durationMs: reducedMotion ? 220 : 420,
        impactRatio: 0.5,
        cameraHint: 'action_demo',
      });
    }
  };

  /**
   * 敌台两段式翻牌：先按敌方牌向上加翻，再由金色全息数值落入机械、向下减翻。
   * A leg with nothing to settle is skipped; if neither moves, the clock gives one light mechanical check.
   */
  const emitEnemyHqCloseUpBeats = () => {
    if (!deferEnemyHqVisuals || enemyHqCloseUpEmitted) return;
    enemyHqCloseUpEmitted = true;

    const clampP = (p: number) => Math.max(0, Math.min(99, p));
    const fromP = clampP(hqStartP);
    const peakP = clampP(hqPeakP);
    const toP = clampP(hqFinalP);
    const pulledDown = hqPeakP - hqFinalP;
    const camPreset = reducedMotion ? 'action_demo' : 'enemy_hq_closeup';

    const flapWindowFor = (a: number, b: number, direction?: 'up' | 'down'): number =>
      computeCrisisFlapPlan(a, b, direction, reducedMotion).windowMs;
    const fireFlap = (
      ctx: BeatRuntimeContext,
      from: number,
      to: number,
      windowMs: number,
      direction?: 'up' | 'down',
    ) => {
      const nonce = ++nextEnemyHqFlapNonce;
      const durationMs = Math.max(160, Math.round(windowMs / ctx.getBeatTiming().speed));
      ctx.updateChoreography((p) => ({
        ...p,
        enemyHqFlap: {
          nonce,
          fromPower: from,
          toPower: to,
          durationMs,
          checkPulseOnly: from === to,
          direction,
        },
      }));
    };
    const cameraLeadMs = reducedMotion ? 160 : 420;

    if (hqUpTotal > 0) {
      const windowMs = flapWindowFor(fromP, peakP, 'up');
      const totalMs = cameraLeadMs + windowMs + (reducedMotion ? 140 : 340);
      beats.push({
        id: nextId('enemy_hq_flap_up'),
        kind: 'ENEMY_HQ_FLAP_SETTLE',
        durationMs: totalMs,
        impactRatio: cameraLeadMs / totalMs,
        cameraHint: camPreset,
        affectedZones: ['enemy_hq'],
        onStart: (ctx) => {
          // From here on the hologram holds exactly what the second leg will take off
          ctx.updateChoreography((p) => ({ ...p, pendingHqDelta: -pulledDown }));
        },
        onImpact: (ctx) => {
          audioDirector.playDangerPulse();
          fireFlap(ctx, fromP, peakP, windowMs, 'up');
        },
        applyToPresented: (prev, truth) => {
          const next = shallowCloneState(prev);
          next.boss.power = truth.boss.power + pulledDown;
          return next;
        },
      });
    }

    if (pulledDown > 0) {
      const leadMs = hqUpTotal > 0 ? 0 : cameraLeadMs;
      const dropMs = reducedMotion ? 120 : 460;
      const windowMs = flapWindowFor(peakP, toP, 'down');
      const totalMs = leadMs + dropMs + windowMs + (reducedMotion ? 160 : 420);
      const settle = (prev: GameState, truth: GameState): GameState => {
        const next = shallowCloneState(prev);
        next.boss.power = truth.boss.power;
        return next;
      };
      beats.push({
        id: nextId('enemy_hq_flap_down'),
        kind: 'ENEMY_HQ_FLAP_SETTLE',
        durationMs: totalMs,
        impactRatio: (leadMs + dropMs) / totalMs,
        cameraHint: camPreset,
        affectedZones: ['enemy_hq'],
        onStart: (ctx) => {
          ctx.updateChoreography((p) => ({ ...p, pendingHqDelta: -pulledDown }));
        },
        staggeredImpacts: [
          {
            offsetMs: leadMs,
            onImpact: (ctx) => {
              const nonce = allocTriggerNonce();
              const durationMs = Math.max(90, Math.round(dropMs / ctx.getBeatTiming().speed));
              audioDirector.playPaperSlide(false);
              ctx.updateChoreography((p) => ({ ...p, enemyHqHologramDrop: { nonce, durationMs } }));
            },
          },
          {
            offsetMs: leadMs + dropMs,
            onImpact: (ctx) => {
              audioDirector.playComboChime('gold');
              ctx.triggerShake(0.07, 110, 0.5);
              fireParticleBursts(ctx, [{ kind: 'hologram', pos: HQ_CLOCK_MOUTH }]);
              ctx.updateChoreography((p) => ({ ...p, pendingHqDelta: 0 }));
              fireFlap(ctx, peakP, toP, windowMs, 'down');
            },
            applyToPresented: settle,
          },
        ],
        applyToPresented: settle,
      });
    }

    if (hqUpTotal <= 0 && pulledDown <= 0) {
      const checkWindowMs = flapWindowFor(toP, toP);
      const totalMs = cameraLeadMs + (reducedMotion ? 380 : 760);
      beats.push({
        id: nextId('enemy_hq_flap_check'),
        kind: 'ENEMY_HQ_FLAP_SETTLE',
        durationMs: totalMs,
        impactRatio: cameraLeadMs / totalMs,
        cameraHint: camPreset,
        affectedZones: ['enemy_hq'],
        onImpact: (ctx) => fireFlap(ctx, toP, toP, checkWindowMs),
      });
    }

    // P reached 0: the clock goes straight into the crisis-shatter finale
    if (pendingBossShatter || newEvents.some((e) => e.type === 'BOSS_SHATTERED')) return;

    // 6b. RIGHT MODULE — Burroughs IN-18 Wave Nixie Slot-Machine Sweep & HV Ignition + SFX (后辉光管动画)
    // Dramatic stillness between split-flap latch lock and Nixie relay ignition:
    // flap tail (420ms) + tightBufferMs (220ms) + nixieLeadMs (120ms)
    const fromSub = preState.subturn;
    const toSub = truthState.subturn;
    const subturnChanged = toSub !== fromSub;
    const nixieLeadMs = reducedMotion ? 80 : 120;
    const nixieWindowMs = reducedMotion ? 260 : subturnChanged ? 1560 : 1160;
    const nixiePostHoldMs = reducedMotion ? 200 : 520;
    const nixieTotalMs = nixieLeadMs + nixieWindowMs + nixiePostHoldMs;

    beats.push({
      id: nextId('enemy_hq_nixie_advance'),
      kind: 'ENEMY_HQ_NIXIE_ADVANCE',
      durationMs: nixieTotalMs,
      impactRatio: nixieLeadMs / nixieTotalMs,
      tightBufferMs: reducedMotion ? 80 : 220,
      cameraHint: camPreset,
      affectedZones: ['enemy_hq'],
      onImpact: (ctx) => {
        const timing = ctx.getBeatTiming();
        const scaledNixieMs = Math.max(
          220,
          Math.round(nixieWindowMs / timing.speed),
        );
        const nixieNonce = ++nextEnemyHqNixieNonce;
        ctx.updateChoreography((p) => ({
          ...p,
          enemyHqTurnStartPower: truthState.boss.power,
          enemyHqNixie: {
            nonce: nixieNonce,
            fromSubturn: fromSub,
            toSubturn: toSub,
            stageChanged: truthState.stage !== preState.stage,
            surgeOnly: !subturnChanged,
            durationMs: scaledNixieMs,
          },
        }));
      },
      applyToPresented: (prev, truth) => {
        const next = shallowCloneState(prev);
        next.subturn = truth.subturn;
        next.turnYearLabel = truth.turnYearLabel;
        next.turnHeadline = truth.turnHeadline;
        return next;
      },
    });
  };

  /**
   * Waiting-Area Turn-End Settlement Activation + Chronological Top-to-Bottom Staggered Vanish:
   * Runs strictly inside `action_demo` before zooming away to Statues / Enemy HQ / Next Wave so
   * every enacted short-term policy visibly activates on the right parchment strip and dissolves
   * smoothly top-to-bottom instead of abruptly blinking out in 1 frame.
   */
  const emitStagedPolicySettleAndVanishBeats = () => {
    if (ledgerSwept || !isTurnSequence) return;
    const stagedList = preState.stagedPolicyCards ?? [];
    if (stagedList.length === 0) return;
    ledgerSwept = true;

    const total = stagedList.length;
    const settleStaggerMs = reducedMotion ? 55 : 95;
    const settleTotalMs = (reducedMotion ? 180 : 270) + (total - 1) * settleStaggerMs;

    // 1. Crisp chronological top-to-bottom activation pulse across waiting-area cards
    beats.push({
      id: nextId('staged_policy_settle'),
      kind: 'STAGED_POLICY_SETTLE',
      durationMs: settleTotalMs,
      impactRatio: 0.25,
      tightBufferMs: reducedMotion ? 24 : 45,
      cameraHint: 'action_demo',
      affectedZones: ['player_board'],
      staggeredImpacts: stagedList.map((staged, idx) => {
        const anchor = getStagedPolicyAnchor(idx, total);
        const intl = isIntlCardId(staged.cardId);
        const shock = SHOCK_POLICY_IDS.has(staged.cardId);
        return {
          offsetMs: idx * settleStaggerMs,
          onImpact: (ctx) => {
            if (idx === 0) {
              audioDirector.playComboChime('tick');
            } else {
              audioDirector.playCardHover(total > 1 ? idx / (total - 1) : 0.5);
            }
            fireCardActivation(ctx, {
              zone: 'staged_policy',
              targetId: staged.playId,
              pos: [anchor[0], anchor[1] + 0.012, anchor[2]],
              tone: shock ? 'crimson' : intl ? 'prussian' : 'ivory',
              compact: true,
              intensity: 1.04,
              durationMs: reducedMotion ? 240 : 480,
            });
          },
        };
      }),
    });

    // 2. Smooth chronological top-to-bottom staggered vanish dissolve sequence
    const vanishStaggerMs = reducedMotion ? 60 : 115;
    const perCardVanishMs = reducedMotion ? 260 : 540;
    const vanishTailMs = reducedMotion ? 40 : 80;
    const vanishTotalMs = (total - 1) * vanishStaggerMs + perCardVanishMs + vanishTailMs;

    beats.push({
      id: nextId('staged_policy_vanish'),
      kind: 'STAGED_POLICY_VANISH',
      durationMs: vanishTotalMs,
      impactRatio: 0.14,
      tightBufferMs: reducedMotion ? 20 : 36,
      cameraHint: 'action_demo',
      affectedZones: ['player_board'],
      onStart: (ctx) => {
        const timing = ctx.getBeatTiming();
        const timeScale = vanishTotalMs > 0 ? timing.durationMs / vanishTotalMs : 1 / timing.speed;
        const vanishNonce = allocTriggerNonce();
        audioDirector.playPaperSlide(false);
        const items = buildStagedPolicyVanishItems(
          stagedList,
          'turn_end',
          vanishNonce,
          vanishStaggerMs * timeScale,
          Math.max(150, perCardVanishMs * timeScale),
        );
        ctx.updateChoreography((p) => ({
          ...p,
          stagedPolicyVanish: {
            nonce: vanishNonce,
            reason: 'turn_end',
            items,
          },
        }));
      },
      applyToPresented: (prev) => {
        const next = shallowCloneState(prev);
        next.stagedPolicyCards = [];
        return next;
      },
    });
  };

  /** Emits whatever part of the finale is still missing: staged cards, statues, then the enemy HQ. */
  const flushTurnEndFinale = () => {
    emitStagedPolicySettleAndVanishBeats();
    if (settlesStatsThisRun) flushStatueSettlements();
    if (deferEnemyHqVisuals) emitEnemyHqCloseUpBeats();
  };

  const deferOrEmitTerminal = (
    hasShatter: boolean,
    shatterOrigin?: [number, number, number],
    outEv?: GameEvent,
  ) => {
    if (deferEnemyHqVisuals) {
      if (hasShatter) {
        pendingBossShatter = true;
        if (shatterOrigin) pendingBossShatterOrigin = shatterOrigin;
      }
      if (outEv) {
        pendingOutcomeEv = outEv;
      }
      return;
    }
    if (hasShatter) emitBossShatterBeat(shatterOrigin);
    if (outEv) emitOutcomeRevealBeat(outEv, hasShatter);
  };

  // Dedicated close-up spotlight whenever the opponent plays/drops a new enemy card onto the table
  const emitEnemySpotlightBeat = (opts: {
    idPrefix: string;
    cardId: CardId;
    targetId?: string;
    fallbackSlotIndex?: number;
    bossPowerSurge?: number;
    yearLabel?: string;
    source: 'turn_start';
    index?: number;
    total?: number;
    tightBufferMs?: number;
  }) => {
    const spawnedMinion =
      (opts.targetId
        ? truthState.enemyMinions.find((m) => m.instanceId === opts.targetId)
        : undefined) ??
      truthState.enemyMinions.find(
        (m) =>
          m.cardId === opts.cardId &&
          (opts.fallbackSlotIndex === undefined || m.slotIndex === opts.fallbackSlotIndex),
      ) ??
      truthState.enemyMinions.find((m) => m.cardId === opts.cardId);
    const cardDef = opts.cardId !== 'ar2_corralito_gate' ? CARD_CATALOG[opts.cardId] : undefined;
    const slotIndex = spawnedMinion?.slotIndex ?? opts.fallbackSlotIndex ?? 2;
    const hp = spawnedMinion?.hp ?? cardDef?.minionSpec?.hp;
    const tauntBoss = Boolean(spawnedMinion?.tauntBoss ?? cardDef?.minionSpec?.tauntBoss);
    const camPreset = reducedMotion ? 'action_demo' : getEnemySlotCameraPreset(slotIndex);

    beats.push({
      id: nextId(opts.idPrefix),
      kind: 'ENEMY_CARD_SPOTLIGHT',
      durationMs: ENEMY_SPOTLIGHT_DURATION_MS,
      impactRatio: 0.14,
      tightBufferMs: opts.tightBufferMs,
      cameraHint: camPreset,
      affectedZones: ['enemy_cards'],
      onStart: (ctx) => {
        audioDirector.playEnemyReveal(tauntBoss);
        const spotlightNonce = allocTriggerNonce();
        ctx.updateChoreography((p) => ({
          ...p,
          enemySpotlight: {
            nonce: spotlightNonce,
            cardId: opts.cardId,
            instanceId: spawnedMinion?.instanceId ?? opts.targetId,
            slotIndex,
            hp,
            tauntBoss,
            bossPowerSurge: opts.bossPowerSurge,
            yearLabel: opts.yearLabel,
            source: opts.source,
            index: opts.index,
            total: opts.total,
          },
        }));
      },
    });
  };
  const resolvePos = (ref: GameEvent['source']): [number, number, number] => {
    if (!ref) return ANCHOR_POSITIONS.centerPolicyCast;
    if (ref.kind === 'enemy_minion' && ref.slotIndex !== undefined) {
      return getEnemySlotPos(ref.slotIndex, 0.16);
    }
    if (ref.kind === 'player_minion' && ref.slotIndex !== undefined) {
      return getPlayerSlotPos(ref.slotIndex, 0.16);
    }
    if (ref.kind === 'player_ongoing' && ref.slotIndex !== undefined) {
      return getPlayerOngoingAnchor(ref.slotIndex, 0.16);
    }
    const inSim = resolveEntityWorldPos(ref, simStateForPos, lastHandOrigin);
    if (ref.instanceId) {
      if (ref.kind === 'enemy_minion') {
        const m =
          simStateForPos.enemyMinions.find((x) => x.instanceId === ref.instanceId) ??
          truthState.enemyMinions.find((x) => x.instanceId === ref.instanceId);
        if (m) return getEnemySlotPos(m.slotIndex, 0.16);
      } else if (ref.kind === 'player_minion') {
        const m =
          simStateForPos.playerMinions.find((x) => x.instanceId === ref.instanceId) ??
          truthState.playerMinions.find((x) => x.instanceId === ref.instanceId);
        if (m) return getPlayerSlotPos(m.slotIndex, 0.16);
      } else if (ref.kind === 'player_ongoing') {
        const o =
          simStateForPos.playerOngoing.find((x) => x.instanceId === ref.instanceId) ??
          truthState.playerOngoing.find((x) => x.instanceId === ref.instanceId);
        if (o) return getPlayerOngoingAnchor(o.slotIndex, 0.16);
      }
    }
    return inSim;
  };

  /** Beats that leave their event group's place in the running order (keyed by beat id). */
  const phaseByBeatId = new Map<string, number>();

  /**
   * One card's effect on the enemy HQ, as a stream of light. During settlement, pressure an enemy card
   * adds waits for its own step (after the statues); player damage goes straight to the hologram total.
   */
  const emitHqBeamBeat = (
    idPrefix: string,
    srcPos: [number, number, number],
    delta: number,
    positiveTone: readonly [string, string] = CONDUIT_GOLD,
  ) => {
    if (delta === 0) return;
    const isUp = delta > 0;
    const tone = isUp ? CONDUIT_CRIMSON : positiveTone;
    const id = nextId(idPrefix);
    if (isUp) phaseByBeatId.set(id, PHASE.ENEMY_TO_HQ);
    beats.push({
      id,
      kind: 'CARD_TO_CARD_LINK',
      durationMs: reducedMotion ? 220 : isUp ? 460 : 300,
      impactRatio: 0.55,
      tightBufferMs: 22,
      cameraHint: 'action_demo',
      affectedZones: getSettlementZonesAt([srcPos], ['enemy_hq']),
      onStart: (ctx) => {
        ctx.emitConduit(
          srcPos,
          ANCHOR_POSITIONS.enemyHqBeam,
          tone[0],
          tone[1],
          isUp ? 290 : 210,
          isUp ? 'attack_beam' : 'golden_surge',
        );
      },
      onImpact: (ctx) => {
        if (isUp) {
          audioDirector.playFlipClick();
          fireParticleBursts(ctx, [
            { kind: 'hit', pos: ANCHOR_POSITIONS.enemyHqBeam, color: CONDUIT_CRIMSON[0], intensity: 0.8 },
          ]);
          if (hasEnemyHqVisible) {
            ctx.emitFloatingNumber(HQ_LABEL_POS, signed(delta), 'boss_up');
          }
        } else {
          audioDirector.playComboChime('gold');
          accrueHqDamage(ctx, -delta);
        }
      },
      applyToPresented: (prev) => applyBossPowerForBeat(prev, delta),
    });
  };

  /**
   * Step 4: every card still standing this turn gets its stamp, then its causes and effects play out.
   * The numbers were already previewed while the cards were played, so these beats change no state.
   */
  const emitPlayedCardSettlements = () => {
    if (!isTurnSequence) return;
    const staged = preState.stagedPolicyCards ?? [];
    for (const play of replayTurnPlays(preState)) {
      const unit = preState.playerMinions.find((m) => m.playedThisTurnPlayId === play.playId);
      const regime = preState.playerOngoing.find((o) => o.playedThisTurnPlayId === play.playId);
      const stagedIdx = staged.findIndex((c) => c.playId === play.playId);
      const cardPos = unit
        ? getPlayerSlotPos(unit.slotIndex, 0.16)
        : regime
          ? getPlayerOngoingAnchor(regime.slotIndex, 0.16)
          : stagedIdx >= 0
            ? getStagedPolicyAnchor(stagedIdx, staged.length)
            : null;
      // Purged curses burned in the hand; a regime replaced later this turn is no longer on the desk
      if (!cardPos) continue;

      const isIntl = isIntlCardId(play.cardId);
      const isShock = SHOCK_POLICY_IDS.has(play.cardId);
      const gainTone = isIntl ? CONDUIT_PRUSSIAN : CONDUIT_GOLD;
      const enemyHits = new Map<string, { pos: [number, number, number]; lethal: boolean }>();
      const shielded: Array<[number, number, number]> = [];
      const statDeltas: Stats = createZeroStats();
      let hqDelta = 0;
      for (const e of play.events) {
        if (
          (e.type === 'MINION_DAMAGED' || e.type === 'MINION_INCAPACITATED') &&
          e.target?.kind === 'enemy_minion' &&
          e.targetId
        ) {
          const lethal =
            e.type === 'MINION_INCAPACITATED' || Boolean(enemyHits.get(e.targetId)?.lethal);
          enemyHits.set(e.targetId, { pos: resolvePos(e.target), lethal });
        } else if (e.type === 'SHIELD_FORTIFIED') {
          shielded.push(resolvePos(e.target));
        } else if (e.type === 'STAT_CHANGE' && e.stat) {
          statDeltas[e.stat] += e.amount ?? 0;
        } else if (e.type === 'BOSS_DAMAGED') {
          hqDelta -= e.amount ?? 0;
        } else if (e.type === 'BOSS_POWER_UP') {
          hqDelta += e.amount ?? 0;
        }
      }
      const statEntries = (['CT', 'FS', 'RO'] as const)
        .filter((s) => statDeltas[s] !== 0)
        .map((s) => ({ stat: s, delta: statDeltas[s], afterValue: simStats[s] }));
      const hits = [...enemyHits.entries()];

      const durationMs = reducedMotion ? 420 : 740;
      const impactRatio = 0.4;
      const stampMs = Math.round(durationMs * impactRatio);
      const arriveMs = stampMs + (reducedMotion ? 110 : 230);
      const flightMs = arriveMs - stampMs + 40;

      beats.push({
        id: nextId('played_card_settle'),
        kind: 'PLAYED_CARD_SETTLE',
        durationMs,
        impactRatio,
        hitstopMs: isShock ? 75 : undefined,
        cameraHint: 'action_demo',
        affectedZones: getSettlementZonesAt(
          [cardPos, ...hits.map(([, h]) => h.pos), ...shielded],
          [
            ...(hqDelta !== 0 && hasEnemyHqVisible ? (['enemy_hq'] as const) : []),
            ...(statEntries.length > 0 ? (['statues'] as const) : []),
          ],
        ),
        onStart: (ctx) => {
          const timing = ctx.getBeatTiming();
          ctx.updateChoreography((p) => ({
            ...p,
            shockDimNonce: isShock ? p.shockDimNonce + 1 : p.shockDimNonce,
            stampTrigger: {
              nonce: allocTriggerNonce(),
              targetPos: [cardPos[0], 0.08, cardPos[2]],
              durationMs: timing.durationMs,
              impactRatio: timing.impactRatio,
              speed: timing.speed,
              isIntl,
            },
          }));
        },
        staggeredImpacts: [
          {
            offsetMs: stampMs,
            onImpact: (ctx) => {
              audioDirector.playStampSlam();
              if (isShock) ctx.triggerHitstop(75);
              ctx.triggerShake(isShock ? 0.2 : 0.06, isShock ? 210 : 95, isShock ? 1.8 : 0.3);
              ctx.updateChoreography((p) => ({
                ...p,
                dustBurst: {
                  nonce: allocTriggerNonce(),
                  pos: [cardPos[0], 0.07, cardPos[2]],
                  mode: isShock ? 'crimson_ink' : isIntl ? 'prussian_ink' : 'paper_dust',
                  inkWave: isShock,
                },
              }));
              fireCardActivation(ctx, {
                zone: unit ? 'player_minion' : regime ? 'player_ongoing' : 'staged_policy',
                targetId: unit?.instanceId ?? regime?.instanceId ?? play.playId,
                pos: [cardPos[0], unit || regime ? 0.045 : cardPos[1] + 0.012, cardPos[2]],
                tone: isShock ? 'crimson' : isIntl ? 'prussian' : unit ? 'emerald' : 'gold',
                compact: !unit && !regime,
                intensity: isShock ? 1.2 : 1.05,
                durationMs: reducedMotion ? 240 : 520,
              });
              for (const [, hit] of hits) {
                ctx.emitConduit(cardPos, hit.pos, gainTone[0], gainTone[1], flightMs, 'golden_surge');
              }
              for (const pos of shielded) {
                ctx.emitConduit(cardPos, pos, gainTone[0], gainTone[1], flightMs, 'card_link');
              }
              for (const { stat, delta } of statEntries) {
                const statue = STATUE_LAYOUT[stat].anchorPos;
                // A cost is drawn out of the statue into the card; a gain flows from the card to it
                if (delta < 0) {
                  ctx.emitConduit(statue, cardPos, CONDUIT_CRIMSON[0], CONDUIT_CRIMSON[1], flightMs, 'card_link');
                } else {
                  ctx.emitConduit(cardPos, statue, gainTone[0], gainTone[1], flightMs, 'card_link');
                }
              }
              if (hqDelta !== 0 && hasEnemyHqVisible) {
                const tone = hqDelta < 0 ? gainTone : CONDUIT_CRIMSON;
                ctx.emitConduit(
                  cardPos,
                  ANCHOR_POSITIONS.enemyHqBeam,
                  tone[0],
                  tone[1],
                  flightMs,
                  hqDelta < 0 ? 'golden_surge' : 'attack_beam',
                );
              }
            },
          },
          {
            offsetMs: arriveMs,
            onImpact: (ctx) => {
              const bursts: Omit<ParticleBurst, 'id'>[] = [
                ...hits.map(([, h]) => ({
                  kind: 'hit' as const,
                  pos: h.pos,
                  intensity: h.lethal ? 1.35 : 1,
                })),
                ...shielded.map((pos) => ({ kind: 'shield' as const, pos })),
                ...statEntries
                  .filter((e) => e.delta > 0)
                  .map((e) => ({
                    kind: 'recover' as const,
                    pos: STATUE_LAYOUT[e.stat].anchorPos,
                    color: gainTone[0],
                  })),
              ];
              if (hits.length > 0) {
                audioDirector.playHitImpact(hits[0][1].pos[0]);
                ctx.triggerShake(hits.some(([, h]) => h.lethal) ? 0.1 : 0.065, 110, 0.5);
              }
              if (shielded.length > 0) audioDirector.playShieldBlock(false, shielded[0][0]);
              for (const e of statEntries) audioDirector.playStatueTouch(e.stat, e.delta < 0);
              if (hqDelta !== 0 && hasEnemyHqVisible) {
                if (hqDelta < 0) audioDirector.playComboChime('gold');
                bursts.push({
                  kind: 'hit',
                  pos: ANCHOR_POSITIONS.enemyHqBeam,
                  color: hqDelta < 0 ? gainTone[0] : CONDUIT_CRIMSON[0],
                });
              }
              fireMultiStatuePulses(ctx, statEntries);
              ctx.updateChoreography((p) => ({
                ...p,
                bossDamageNonce: hqDelta < 0 ? p.bossDamageNonce + 1 : p.bossDamageNonce,
                minionHit:
                  hits.length > 0
                    ? { nonce: allocTriggerNonce(), instanceId: hits[0][0], damage: 0 }
                    : p.minionHit,
              }));
              fireParticleBursts(ctx, bursts);
            },
          },
        ],
      });
    }
  };

  const rawGroups = groupEventsByCausality(newEvents);
  const groups = isTurnSequence
    ? orderTurnEndGroups(rawGroups, hasTurnStarted, hasSequenceOutcome)
    : rawGroups;
  const hand: CardId[] = preState.hand.map(c => c.cardId);
  if (playedEv?.cardId && playedEv.cardId !== 'ar2_corralito_gate' && CARD_CATALOG[playedEv.cardId].category !== 'curse') {
    const i = hand.indexOf(playedEv.cardId);
    if (i >= 0) hand.splice(i,1);
  }
  function showCurse(
    cardId: CardId,
    action: CurseExit['action'],
    events: GameEvent[],
    chainIndex = 0,
  ) {
    const slot = hand.indexOf(cardId);
    const visibleHand = hand.slice();
    if (slot >= 0 && action !== 'retain') hand.splice(slot, 1);
    const changes = events.flatMap((event) => {
      if (event.type === 'STAT_CHANGE' && event.stat && event.amount)
        return [`${event.stat} −${Math.abs(event.amount)}`];
      if (event.type === 'BOSS_POWER_UP') return [`P +${event.amount}`];
      return [];
    });
    const cost = action === 'cleanse' ? '' : changes.join(' · ');
    const nonce = allocTriggerNonce();
    // Crisp Inscryption incineration / ash-strip burn (<=400ms burn window across all modes)
    const durationMs =
      action === 'retain'
        ? reducedMotion
          ? 560
          : 760
        : action === 'cleanse'
          ? reducedMotion
            ? 340
            : chainIndex === 0
              ? 500
              : 400
          : reducedMotion
            ? 360
            : 520;
    const burnStartRatio =
      action === 'retain'
        ? reducedMotion
          ? 0.34
          : 0.44
        : reducedMotion
          ? 0.16
          : 0.22;
    beats.push({
      id: nextId('curse_' + action),
      kind: 'CURSE_EXILE',
      durationMs,
      impactRatio: burnStartRatio,
      cameraHint: 'tutorial_hand_hq',
      onStart: (ctx) => {
        const { durationMs: scaledMs } = ctx.getBeatTiming();
        if (action === 'retain') audioDirector.playCardTheme(cardId);
        ctx.updateChoreography((prev) => ({
          ...prev,
          cardFlight: null,
          stampTrigger: null,
          curseExit: {
            nonce,
            cardId,
            action,
            durationMs: scaledMs,
            burnStartRatio,
            slot: Math.max(0, slot),
            hand: visibleHand,
            cost,
          },
        }));
      },
      onImpact: (ctx) => {
        audioDirector.playCurseExit(action === 'cleanse', {
          chainIndex,
          somber: action === 'retain',
        });
        ctx.triggerShake(action === 'retain' ? 0.065 : 0.042, action === 'retain' ? 95 : 72);
      },
      applyToPresented: (prev, truth) =>
        action === 'cleanse' ? { ...prev, hand: visibleTruthHand(truth) } : prev,
    });
  }

  const emitOverkillSplashBeat = (srcPos: [number, number, number], amt: number) => {
    if (amt <= 0) return;
    beats.push({
      id: nextId('overkill_splash'),
      kind: 'CARD_TO_CARD_LINK',
      durationMs: reducedMotion ? 220 : 340,
      impactRatio: 0.44,
      hitstopMs: 42,
      tightBufferMs: 22,
      cameraHint: 'action_demo',
      affectedZones: getSettlementZonesAt([srcPos], ['enemy_hq']),
      onStart: (ctx) => {
        ctx.emitConduit(
          srcPos,
          ANCHOR_POSITIONS.enemyHqBeam,
          '#C93822',
          CONDUIT_GOLD[0],
          260,
          'golden_surge',
        );
      },
      onImpact: (ctx) => {
        ctx.triggerHitstop(42);
        ctx.triggerShake(0.135, 155, 1.2);
        audioDirector.playComboChime('gold');
        accrueHqDamage(ctx, amt);
        fireParticleBursts(ctx, [
          { kind: 'hit', pos: ANCHOR_POSITIONS.enemyHqBeam, color: '#FF7A2E', intensity: 1.3 },
        ]);
      },
      applyToPresented: (prev) => applyBossPowerForBeat(prev, -amt),
    });
  };

  /**
   * The enemy hands over a curse. If it ends up in the player's hand it gets the entry close-up:
   * flies in, is held up to be read, then drops into its slot. Otherwise it is flung at the draw pile.
   */
  const emitCurseInjectBeat = (cEv: GameEvent) => {
    const cardId = cEv.cardId ?? 'curse_black_fx';
    const entry = curseEntries.get(cEv);
    if (!entry) {
      if (cEv.detail === 'discard') return; // Shown with the dealer overflow.
      const dest = (cEv.detail as 'hand' | 'draw_top' | 'discard') ?? 'hand';
      const id = nextId('curse_fling');
      // Not in the player's next hand: this stays part of the enemy card's own turn
      phaseByBeatId.set(id, PHASE.ENEMY_UNITS);
      beats.push({
        id,
        kind: 'CURSE_DROP',
        durationMs: reducedMotion ? 220 : 340,
        impactRatio: 0.56,
        tightBufferMs: 28,
        cameraHint: 'action_demo',
        affectedZones: ['enemy_hq', 'player_board'],
        onStart: (ctx) => {
          const { durationMs } = ctx.getBeatTiming();
          audioDirector.playCardTheme(cardId);
          ctx.updateChoreography((p) => ({
            ...p,
            bossCurseNonce: p.bossCurseNonce + 1,
            bossCurseFling: {
              nonce: allocTriggerNonce(),
              cardId,
              targetPos:
                dest === 'hand'
                  ? ANCHOR_POSITIONS.defaultHandOrigin
                  : ANCHOR_POSITIONS.deckDiscardCorner,
              dest,
              durationMs,
            },
          }));
        },
        onImpact: (ctx) => {
          audioDirector.playCardDeploy('curse');
          ctx.triggerShake(0.055, 80);
        },
        applyToPresented: (prev, truth) => ({ ...prev, hand: visibleTruthHand(truth) }),
      });
      return;
    }

    const flyMs = reducedMotion ? 80 : 300;
    const holdMs = reducedMotion ? 650 : 760;
    const dropMs = reducedMotion ? 80 : 260;
    const totalMs = flyMs + holdMs + dropMs;
    const handAfter = visibleTruthHand(truthState, entry.order + 1);
    beats.push({
      id: nextId('curse_entry'),
      kind: 'CURSE_DROP',
      durationMs: totalMs,
      impactRatio: (flyMs + holdMs) / totalMs,
      tightBufferMs: 90,
      cameraHint: 'tutorial_hand_hq',
      onStart: (ctx) => {
        const { durationMs } = ctx.getBeatTiming();
        audioDirector.playCardTheme(cardId);
        ctx.updateChoreography((p) => ({
          ...p,
          bossCurseNonce: p.bossCurseNonce + 1,
          bossCurseFling: null,
          curseEntry: {
            nonce: allocTriggerNonce(),
            cardId,
            hand: handAfter.map((c) => c.cardId),
            slot: Math.max(0, handAfter.findIndex((c) => c.uid === entry.uid)),
            durationMs,
            holdStartRatio: flyMs / totalMs,
            holdEndRatio: (flyMs + holdMs) / totalMs,
          },
        }));
      },
      onImpact: () => audioDirector.playCardDeploy('curse'),
      applyToPresented: (prev, truth) => ({
        ...prev,
        hand: visibleTruthHand(truth, entry.order + 1),
      }),
    });
  };

  const emitBossShatterBeat = (originPos?: [number, number, number]) => {
    if (bossShatterEmitted) return;
    bossShatterEmitted = true;
    const shatterStagedList =
      !ledgerSwept && (preState.stagedPolicyCards?.length ?? 0) > 0
        ? preState.stagedPolicyCards
        : [];
    if (shatterStagedList.length > 0) ledgerSwept = true;
    const remainingEnemyPositions = simStateForPos.enemyMinions
      .filter((m) => !m.incapacitated && m.hp > 0)
      .map((m) => getEnemySlotPos(m.slotIndex, 0.16));

    beats.push({
      id: nextId('boss_shatter'),
      kind: 'BOSS_SHATTER',
      durationMs: reducedMotion ? 520 : 1080,
      impactRatio: 0.30,
      hitstopMs: 85,
      tightBufferMs: isTurnSequence ? 0 : undefined,
      cameraHint: reducedMotion ? 'action_demo' : 'boss_loom',
      affectedZones: ['enemy_cards', 'enemy_hq'],
      onStart: (ctx) => {
        ctx.updateChoreography((p) => ({
          ...p,
          shockDimNonce: p.shockDimNonce + 1,
          bossLoomNonce: p.bossLoomNonce + 1,
        }));
        if (originPos) {
          ctx.emitConduit(
            originPos,
            ANCHOR_POSITIONS.enemyHqBeam,
            CONDUIT_GOLD[0],
            '#C93822',
            320,
            'golden_surge',
          );
        }
      },
      onImpact: (ctx) => {
        ctx.triggerHitstop(85);
        ctx.triggerShake(0.24, 280, 2.6);
        audioDirector.playBossShatter();
        for (const ePos of remainingEnemyPositions) {
          ctx.emitConduit(
            ANCHOR_POSITIONS.enemyHqBeam,
            ePos,
            CONDUIT_GOLD[0],
            CONDUIT_CRIMSON[0],
            300,
            'golden_surge',
          );
        }
        ctx.updateChoreography((p) => ({
          ...p,
          bossDamageNonce: p.bossDamageNonce + 1,
          stagedPolicyVanish:
            shatterStagedList.length > 0
              ? (() => {
                  const vanishNonce = allocTriggerNonce();
                  return {
                    nonce: vanishNonce,
                    reason: 'shatter' as const,
                    items: buildStagedPolicyVanishItems(
                      shatterStagedList,
                      'shatter',
                      vanishNonce,
                      reducedMotion ? 45 : 75,
                      reducedMotion ? 220 : 440,
                    ),
                  };
                })()
              : p.stagedPolicyVanish,
          dustBurst: {
            nonce: allocTriggerNonce(),
            pos: ANCHOR_POSITIONS.enemyHqBeam,
            mode: 'paper_dust',
            inkWave: true,
          },
          paperShatter: {
            nonce: allocTriggerNonce(),
            pos: ANCHOR_POSITIONS.enemyHqBeam,
            burning: true,
            metallic: true,
          },
        }));
        ctx.emitFloatingNumber(
          [ANCHOR_POSITIONS.enemyHq[0], 1.25, ANCHOR_POSITIONS.enemyHq[2]],
          lang === 'en' ? 'CRISIS SHATTERED' : '危机击溃',
          'boss_down',
        );
      },
      applyToPresented: (prev, truth) => {
        const next = shallowCloneState(prev);
        next.boss.power = 0;
        next.enemyMinions = [];
        next.stagedPolicyCards = [];
        next.outcome = truth.outcome;
        next.victoryReason = truth.victoryReason;
        return next;
      },
    });
    simStateForPos.enemyMinions = [];
  };

  const emitOutcomeRevealBeat = (outEv: GameEvent, groupHasBossShatter = false) => {
    if (outcomeRevealEmitted) return;
    outcomeRevealEmitted = true;
    const isCrisisShattered =
      outEv.victoryReason === 'CRISIS_SHATTERED' ||
      truthState.victoryReason === 'CRISIS_SHATTERED' ||
      groupHasBossShatter;
    emitStagedPolicySettleAndVanishBeats();
    if (settlesStatsThisRun) flushStatueSettlements();
    if (deferEnemyHqVisuals) emitEnemyHqCloseUpBeats();
    if (isCrisisShattered) {
      emitBossShatterBeat();
    }
    const isCrisisUncontrolled = outEv.defeatReason === 'CRISIS_UNCONTROLLED';
    const deadStat =
      outEv.defeatReason === 'CT' ||
      outEv.defeatReason === 'FS' ||
      outEv.defeatReason === 'RO'
        ? outEv.defeatReason
        : null;

    beats.push({
      id: nextId('outcome_reveal'),
      kind: 'OUTCOME_REVEAL',
      durationMs: reducedMotion ? 420 : 880,
      impactRatio: 0.35,
      cameraHint: reducedMotion
        ? 'action_demo'
        : isCrisisUncontrolled || isCrisisShattered
          ? 'boss_loom'
          : deadStat
            ? STATUE_LAYOUT[deadStat].preset
            : 'overview',
      onStart: (ctx) => {
        if (isCrisisUncontrolled) {
          ctx.updateChoreography((p) => ({
            ...p,
            bossLoomNonce: p.bossLoomNonce + 1,
            bossAttackNonce: p.bossAttackNonce + 1,
          }));
        }
      },
      onImpact: () => {
        if (outEv.outcome === 'defeat') {
          audioDirector.playDefeat();
        } else {
          audioDirector.playVictory();
        }
      },
      applyToPresented: (_prev, truth) => truth,
    });
  };

  /**
   * Unified Enemy Death Close-Up Liquidation Emitter:
   * - Plays ONE dedicated sequential `enemy_kill_${slotIndex}` close-up beat for EVERY killed enemy
   *   (including player-turn kills, 2/2 project kills, institution auto-attack kills, retaliation kills,
   *   and mother-collapsed domino tokens).
   * - Strictly ZERO death text overlays (`emitFloatingNumber` is never called during `ENEMY_DEATH`).
   * - Strictly preserves each enemy's true `killVariant` (`overkill`, `chain_break`, `precision`, `multi_sweep`, `boss_shatter`).
   * - Aligns `EnemyExit` `durationMs = animDurationMs + holdMs` (`500ms` post-death reaction hold at 1x,
   *   proportionally scaled for 2x / reducedMotion) with `EnemyExit3D.tsx`'s `computeTimingPhases`.
   * - Removes ONLY each beat's own enemy from `presentedState` at its `impactRatio` so remaining doomed
   *   enemies stay visibly incapacitated on the desk until their own close-up beat arrives.
   */
  const emitEnemyDeathCloseUpBeats = (
    killEvents: GameEvent[],
    opts?: {
      overkillEvents?: GameEvent[];
      hasBossShatter?: boolean;
    },
  ): [number, number, number] => {
    if (killEvents.length === 0) return ANCHOR_POSITIONS.centerPolicyCast;

    const overkillEvents = opts?.overkillEvents ?? [];
    const hasBossShatter = Boolean(opts?.hasBossShatter);

    const collapsedTokenIds = new Set<string>();
    for (const k of killEvents) {
      if (k.collapsedTokenIds) {
        for (const tid of k.collapsedTokenIds) collapsedTokenIds.add(tid);
      }
      if (
        (k.detail === 'mother_collapse' || k.detail === 'retaliation_mother_collapse') &&
        k.targetId
      ) {
        collapsedTokenIds.add(k.targetId);
      }
    }

    const slotOf = (ev: GameEvent): number => {
      if (ev.target?.slotIndex !== undefined) return ev.target.slotIndex;
      const found =
        simStateForPos.enemyMinions.find((m) => m.instanceId === ev.targetId) ??
        preState.enemyMinions.find((m) => m.instanceId === ev.targetId);
      return found?.slotIndex ?? 2;
    };

    const primaryKills = killEvents
      .filter((k) => !k.targetId || !collapsedTokenIds.has(k.targetId))
      .sort((a, b) => slotOf(a) - slotOf(b));
    const collapsedKills = killEvents
      .filter((k) => Boolean(k.targetId && collapsedTokenIds.has(k.targetId)))
      .sort((a, b) => slotOf(a) - slotOf(b));

    type PlannedDeathItem = {
      killEv: GameEvent;
      isCollapsedToken: boolean;
      motherPos?: [number, number, number];
      dominoIdx: number;
    };

    const orderedDeaths: PlannedDeathItem[] = [];
    const consumedCollapsed = new Set<string>();
    let lastPos: [number, number, number] = ANCHOR_POSITIONS.centerPolicyCast;

    for (const primary of primaryKills) {
      const pPos = resolvePos(primary.target);
      lastPos = pPos;
      orderedDeaths.push({
        killEv: primary,
        isCollapsedToken: false,
        dominoIdx: 0,
      });

      const myCollapsedIds = new Set(primary.collapsedTokenIds ?? []);
      const myTokens = collapsedKills.filter((ck) => {
        if (!ck.targetId || consumedCollapsed.has(ck.targetId)) return false;
        if (myCollapsedIds.has(ck.targetId)) return true;
        if (ck.source?.instanceId && ck.source.instanceId === primary.targetId) return true;
        const preTok = preState.enemyMinions.find((m) => m.instanceId === ck.targetId);
        return Boolean(preTok?.collapsedByMotherId && preTok.collapsedByMotherId === primary.targetId);
      });
      myTokens.forEach((tokEv, dIdx) => {
        if (tokEv.targetId) consumedCollapsed.add(tokEv.targetId);
        orderedDeaths.push({
          killEv: tokEv,
          isCollapsedToken: true,
          motherPos: pPos,
          dominoIdx: dIdx,
        });
      });
    }

    let orphanIdx = 0;
    for (const tokEv of collapsedKills) {
      if (tokEv.targetId && consumedCollapsed.has(tokEv.targetId)) continue;
      if (tokEv.targetId) consumedCollapsed.add(tokEv.targetId);
      orderedDeaths.push({
        killEv: tokEv,
        isCollapsedToken: true,
        motherPos: tokEv.source ? resolvePos(tokEv.source) : lastPos,
        dominoIdx: orphanIdx++,
      });
    }

    const allDoomedIds = new Set(
      orderedDeaths.map((d) => d.killEv.targetId).filter((id): id is string => Boolean(id)),
    );
    const useRowOverview = orderedDeaths.length >= 2;
    let multiSweepCounter = 0;

    orderedDeaths.forEach((entry, seqIdx) => {
      const { killEv, isCollapsedToken, motherPos, dominoIdx } = entry;
      const victim =
        simStateForPos.enemyMinions.find((m) => m.instanceId === killEv.targetId) ??
        preState.enemyMinions.find((m) => m.instanceId === killEv.targetId);
      const slotIndex = killEv.target?.slotIndex ?? victim?.slotIndex ?? 2;
      const targetPos = resolvePos(killEv.target);
      lastPos = targetPos;

      const deadCardId = victim?.cardId ?? killEv.cardId ?? killEv.target?.cardId;
      const cardDef =
        deadCardId && deadCardId !== 'ar2_corralito_gate' ? CARD_CATALOG[deadCardId] : undefined;
      const rawRole: EnemyRole | undefined =
        killEv.killedRole ?? victim?.enemyRole ?? cardDef?.enemyRole ?? cardDef?.minionSpec?.enemyRole;
      const matchedSplash = overkillEvents.find(
        (ov) =>
          (ov.source?.instanceId && ov.source.instanceId === killEv.targetId) ||
          (ov.targetId && ov.targetId === killEv.targetId),
      );
      const overkillDamage =
        killEv.overkillDamage ?? victim?.overkillDamage ?? matchedSplash?.amount ?? 0;

      let variant: KillVariant;
      let vfxRole: EnemyRole | undefined = rawRole;
      if (isCollapsedToken) {
        variant = 'chain_break';
        // Spawner-collapsed tokens implode via vortex collapse (`chain_spawner`) instead of Guard iron rails
        vfxRole = 'spawner';
      } else {
        const explicitVariant = killEv.killVariant ?? victim?.killVariant;
        if (explicitVariant) {
          variant = explicitVariant;
        } else if (hasBossShatter && seqIdx === orderedDeaths.length - 1) {
          variant = 'boss_shatter';
        } else if (rawRole === 'guard' || rawRole === 'booster' || rawRole === 'spawner') {
          variant = 'chain_break';
        } else if (overkillDamage > 0) {
          variant = 'overkill';
        } else {
          variant = 'precision';
        }
      }

      const sweepIdx = variant === 'multi_sweep' ? multiSweepCounter++ : seqIdx;

      // Timing strictly paired with EnemyExit3D.tsx computeTimingPhases:
      // totalDurationMs = baseAnimMs (pre-impact lead + active destruction) + 500ms post-death close-up hold!
      const baseAnimMs = reducedMotion
        ? variant === 'overkill' || variant === 'boss_shatter'
          ? 600
          : 560
        : variant === 'overkill'
          ? 900
          : variant === 'boss_shatter'
            ? 880
            : variant === 'chain_break'
              ? isCollapsedToken
                ? 720
                : 820
              : 720;
      const baseHoldMs =
        useRowOverview && seqIdx < orderedDeaths.length - 1 ? 140 : DEATH_POST_HOLD_MS;
      const baseTotalMs = baseAnimMs + baseHoldMs;
      const impactRatio = reducedMotion
        ? 0.14
        : variant === 'overkill' || variant === 'boss_shatter'
          ? 0.18
          : 0.17;
      const hitstopMs = isCollapsedToken
        ? 36
        : variant === 'overkill' || variant === 'boss_shatter'
          ? 75
          : variant === 'chain_break'
            ? 58
            : variant === 'multi_sweep'
              ? 48
              : 42;

      const survivingEnemyPositions = simStateForPos.enemyMinions
        .filter(
          (m) =>
            m.instanceId !== killEv.targetId &&
            !m.incapacitated &&
            m.hp > 0 &&
            !allDoomedIds.has(m.instanceId),
        )
        .map((m) => getEnemySlotPos(m.slotIndex, 0.16));

      beats.push({
        id: nextId(isCollapsedToken ? 'enemy_death_domino' : `enemy_death_${variant}`),
        kind: 'ENEMY_DEATH',
        durationMs: baseTotalMs,
        impactRatio,
        hitstopMs,
        tightBufferMs: seqIdx > 0 ? (useRowOverview ? 70 : 120) : undefined,
        cameraHint: useRowOverview || reducedMotion ? 'action_demo' : getEnemyKillCameraPreset(slotIndex),
        affectedZones: useRowOverview || reducedMotion ? ['enemy_cards'] : undefined,
        onStart: (ctx) => {
          const timing = ctx.getBeatTiming();
          const exitNonce = ++enemyExitNonceSeq;
          const scaledDurationMs = Math.max(360, timing.durationMs);
          const scaledAnimMs = Math.max(
            220,
            Math.min(scaledDurationMs, Math.round(scaledDurationMs * (baseAnimMs / baseTotalMs))),
          );
          const scaledHoldMs = Math.max(0, scaledDurationMs - scaledAnimMs);

          if (isCollapsedToken && motherPos) {
            ctx.emitConduit(
              motherPos,
              targetPos,
              CONDUIT_CRIMSON[0],
              CONDUIT_GOLD[0],
              Math.max(180, Math.round(scaledDurationMs * timing.impactRatio) + 90),
              'lightning',
            );
          }

          ctx.updateChoreography((p) => ({
            ...p,
            shockDimNonce:
              variant === 'overkill' || variant === 'boss_shatter'
                ? p.shockDimNonce + 1
                : p.shockDimNonce,
            enemyExit:
              deadCardId && killEv.targetId
                ? {
                    nonce: exitNonce,
                    instanceId: killEv.targetId,
                    cardId: deadCardId,
                    origin: targetPos,
                    durationMs: scaledDurationMs,
                    animDurationMs: scaledAnimMs,
                    holdMs: scaledHoldMs,
                    impactRatio: timing.impactRatio,
                    killVariant: variant,
                    killedRole: vfxRole,
                    overkillDamage,
                    sweepIndex: sweepIdx,
                  }
                : null,
          }));
        },
        onImpact: (ctx) => {
          ctx.triggerHitstop(hitstopMs);
          if (isCollapsedToken) {
            ctx.triggerShake(0.09, 130, 0.65);
            audioDirector.playChainBreak('spawned', dominoIdx, targetPos[0]);
          } else if (variant === 'overkill' || variant === 'boss_shatter') {
            ctx.triggerShake(0.165, 210, 1.65);
            audioDirector.playOverkillSlam(overkillDamage || 6, targetPos[0]);
          } else if (variant === 'chain_break') {
            ctx.triggerShake(
              rawRole === 'spawner' ? 0.135 : 0.12,
              175,
              rawRole === 'spawner' ? 1.05 : 0.9,
            );
            const breakRole =
              rawRole === 'booster'
                ? 'booster'
                : rawRole === 'spawner'
                  ? 'spawner'
                  : 'guard';
            audioDirector.playChainBreak(breakRole, seqIdx, targetPos[0]);
            if (rawRole === 'booster') {
              for (const ePos of survivingEnemyPositions) {
                ctx.emitConduit(
                  targetPos,
                  ePos,
                  CONDUIT_CRIMSON[0],
                  CONDUIT_GOLD[0],
                  260,
                  'lightning',
                );
              }
            }
          } else if (variant === 'multi_sweep') {
            ctx.triggerShake(0.105, 155, 0.78);
            audioDirector.playKillImpact(sweepIdx, targetPos[0]);
          } else {
            ctx.triggerShake(0.09, 155, 0.6);
            audioDirector.playKillImpact(undefined, targetPos[0]);
          }

          ctx.updateChoreography((p) => ({
            ...p,
            dustBurst: {
              nonce: allocTriggerNonce(),
              pos: targetPos,
              mode: variant === 'overkill' || variant === 'boss_shatter' ? 'crimson_ink' : 'ash',
              dark: true,
              inkWave: variant !== 'precision' && !isCollapsedToken,
            },
            paperShatter:
              variant === 'overkill' ||
              variant === 'boss_shatter' ||
              (variant === 'chain_break' && !isCollapsedToken && rawRole === 'guard')
                ? {
                    nonce: allocTriggerNonce(),
                    pos: targetPos,
                    burning: variant === 'overkill' || variant === 'boss_shatter',
                    metallic: true,
                  }
                : p.paperShatter,
          }));
        },
        applyToPresented: (prev) => removeMinion(prev, 'enemy', killEv.targetId),
      });

      simStateForPos.enemyMinions = simStateForPos.enemyMinions.filter(
        (m) => m.instanceId !== killEv.targetId,
      );
    });

    return lastPos;
  };

  /** Where each event group's beats start, with the group's own place in the running order. */
  const groupMarks: Array<{ from: number; phase: number }> = [];
  groupMarks.push({ from: 0, phase: PHASE.PLAYED_CARDS });
  emitPlayedCardSettlements();

  for (const group of groups) {
    groupMarks.push({
      from: beats.length,
      phase: getTurnEndGroupPriority(group, hasTurnStarted, hasSequenceOutcome),
    });
    const hasIncapacitatedCleanup = group.some(
      (e) =>
        e.type === 'MINION_KILLED' &&
        e.phase === 'incapacitated_cleanup' &&
        e.target?.kind === 'enemy_minion',
    );
    const hasCardPlayed = group.some((e) => e.type === 'CARD_PLAYED');
    const hasEnemyAttack = group.some(
      (e) => e.type === 'ENEMY_MINION_ATTACK' || e.type === 'BOSS_ATTACK',
    );
    const hasOngoingTick = group.some(
      (e) =>
        e.type === 'ONGOING_TRIGGERED' ||
        e.type === 'MINION_TRIGGERED' ||
        e.type === 'PROJECT_ADVANCED' ||
        e.type === 'PROJECT_COMPLETED' ||
        e.type === 'MINION_AUTO_ATTACK',
    );
    const hasTurnStartedInGroup = group.some((e) => e.type === 'TURN_STARTED');
    const hasEnemySupport =
      !hasEnemyAttack &&
      !hasCardPlayed &&
      !hasOngoingTick &&
      !hasTurnStartedInGroup &&
      group.some(
        (e) =>
          e.type === 'ENEMY_HEALED' ||
          e.type === 'ENEMY_ESCALATED' ||
          (e.type === 'MINION_SUMMONED' &&
            e.target?.kind === 'enemy_minion' &&
            e.phase === 'enemy_minion_attack') ||
          (e.type === 'CURSE_INJECTED' && e.phase === 'enemy_minion_attack'),
      );
    const hasEnemyDrop = group.some((e) => e.type === 'ENEMY_CARD_DROP_IN');
    const hasOutcome = group.some((e) => e.type === 'OUTCOME_REACHED');
    const standaloneBossShatter =
      !hasIncapacitatedCleanup &&
      !hasCardPlayed &&
      !hasEnemyAttack &&
      !hasOngoingTick &&
      !hasEnemySupport &&
      !hasOutcome &&
      group.some((e) => e.type === 'BOSS_SHATTERED');

    // =========================================================================
    // UNIFIED END-OF-TURN DEATH LIQUIDATION BLOCK (CONTIGUOUS INDIVIDUAL CLOSE-UPS)
    // =========================================================================
    if (hasIncapacitatedCleanup) {
      const cleanupBossShatter = group.find((e) => e.type === 'BOSS_SHATTERED');
      const cleanupKills = group.filter(
        (e) =>
          e.type === 'MINION_KILLED' &&
          e.target?.kind === 'enemy_minion' &&
          (!cleanupBossShatter || e.detail !== 'boss_shatter'),
      );
      const overkillEvents = group.filter((e) => e.type === 'OVERKILL_SPLASH');
      const cleanupBossDmgs = group.filter(
        (e) => e.type === 'BOSS_DAMAGED' && e.detail !== 'overkill_splash',
      );
      const cleanupStats = group.filter((e) => e.type === 'STAT_CHANGE' && e.stat && e.amount);

      const isMultiKillBlock = cleanupKills.length >= 2;
      const lastKillPos = emitEnemyDeathCloseUpBeats(cleanupKills, {
        overkillEvents,
        hasBossShatter: Boolean(cleanupBossShatter),
      });

      // Emit any overkill splash / bonus P / stat deltas actually emitted inside this cleanup group AFTER all death close-ups finish
      for (const ov of overkillEvents) {
        emitOverkillSplashBeat(resolvePos(ov.source), ov.amount ?? 0);
      }

      const totalBonusP = cleanupBossDmgs.reduce((acc, ev) => acc + (ev.amount ?? 0), 0);
      if (totalBonusP > 0) {
        beats.push({
          id: nextId('liquidation_pressure_slam'),
          kind: 'CARD_TO_CARD_LINK',
          durationMs: reducedMotion ? 240 : 380,
          impactRatio: 0.46,
          hitstopMs: 45,
          tightBufferMs: 28,
          cameraHint: 'action_demo',
          affectedZones: ['enemy_cards', 'enemy_hq'],
          onStart: (ctx) => {
            ctx.emitConduit(
              lastKillPos,
              ANCHOR_POSITIONS.enemyHqBeam,
              CONDUIT_GOLD[0],
              CONDUIT_GOLD[1],
              270,
              'golden_surge',
            );
          },
          onImpact: (ctx) => {
            ctx.triggerHitstop(45);
            ctx.triggerShake(isMultiKillBlock ? 0.14 : 0.10, 175, isMultiKillBlock ? 1.2 : 0.8);
            audioDirector.playComboChime('gold');
            accrueHqDamage(ctx, totalBonusP);
            fireParticleBursts(ctx, [{ kind: 'hit', pos: ANCHOR_POSITIONS.enemyHqBeam }]);
          },
          applyToPresented: (prev) => applyBossPowerForBeat(prev, -totalBonusP),
        });
      }

      if (cleanupStats.length > 0) {
        for (const sc of cleanupStats) {
          statLosses[sc.stat!] += Math.min(0, sc.amount ?? 0);
        }
        emitStatueFeedbackBeat({
          idPrefix: 'kill_bonus_stat',
          changes: cleanupStats.map((sc) => ({
            stat: sc.stat!,
            amount: sc.amount ?? 0,
            sourcePos: resolvePos(sc.source),
          })),
          positiveTone: CONDUIT_GOLD,
          isIntl: false,
          showFloating: true,
        });
      }

      const cleanupOutcome = group.find((e) => e.type === 'OUTCOME_REACHED');
      if (cleanupBossShatter || cleanupOutcome) {
        deferOrEmitTerminal(Boolean(cleanupBossShatter), lastKillPos, cleanupOutcome);
      }
      continue;
    }

    // =========================================================================
    // SEQUENCE B: PLAYER CARD PLAY — CRISP STAGED LANDING + SILENT DIAL UPDATE
    // =========================================================================
    if (hasCardPlayed) {
      const refunds = group.filter(e => e.type === 'POLICY_REFUNDED');
      const remainingAfterPlay = truthState.policyPlaysLeft - refunds.length;
      const cardEv = group.find((e) => e.type === 'CARD_PLAYED')!;
      const cardId = cardEv.cardId!;
      const cardDef = cardId !== 'ar2_corralito_gate' ? CARD_CATALOG[cardId] : undefined;
      const isIntl = isIntlCardId(cardId);
      const isShock = SHOCK_POLICY_IDS.has(cardId);
      const isPierce = isPierceCardId(cardId);
      const isCursePurgePlay = cardDef?.category === 'curse';

      const summonEv = group.find(
        (e) => e.type === 'MINION_SUMMONED' && e.target?.kind === 'player_minion',
      );
      const installEv = group.find((e) => e.type === 'REGIME_INSTALLED');
      // Whatever makes room on a full desk: a regime, or an institution that this card replaces
      const removedRegimes = group.filter(
        (e) =>
          e.type === 'REGIME_REMOVED' ||
          (e.type === 'MINION_KILLED' && e.detail === 'replaced' && e.target?.kind === 'player_minion'),
      );
      const purgedCurses = group.filter(
        (e) => e.type === 'CURSE_PURGED' || e.type === 'CURSE_EXHAUSTED',
      );
      const apCommitEv = group.find((e) => e.type === 'AP_MODEL_COMMITTED');

      const isUnit = Boolean(summonEv);
      const isRegime = Boolean(installEv);
      const stagedCountTruth = truthState.stagedPolicyCards?.length ?? 0;
      const stagedCountPre = preState.stagedPolicyCards?.length ?? 0;
      const landedInStagedZone = !isUnit && !isRegime && stagedCountTruth > stagedCountPre;
      const newlyStagedCard =
        stagedCountTruth > stagedCountPre
          ? truthState.stagedPolicyCards[stagedCountTruth - 1]
          : null;
      const summonedPlayerMinionId =
        summonEv?.targetId ??
        summonEv?.target?.instanceId ??
        (summonEv?.cardId
          ? truthState.playerMinions.find(
              (m) =>
                m.cardId === summonEv.cardId &&
                !preState.playerMinions.some((pm) => pm.instanceId === m.instanceId),
            )?.instanceId
          : undefined);
      const installedOngoingId =
        installEv?.targetId ??
        installEv?.target?.instanceId ??
        (installEv?.cardId
          ? truthState.playerOngoing.find(
              (o) =>
                o.cardId === installEv.cardId &&
                !preState.playerOngoing.some((po) => po.instanceId === o.instanceId),
            )?.instanceId
          : undefined);

      let destPos: [number, number, number] = ANCHOR_POSITIONS.centerPolicyCast;
      if (summonEv) {
        destPos = resolvePos(summonEv.target);
      } else if (installEv) {
        destPos = resolvePos(installEv.target);
      } else if (landedInStagedZone) {
        const sPos = getStagedPolicyAnchor(stagedCountTruth - 1, stagedCountTruth);
        destPos = [sPos[0], sPos[1] + 0.04, sPos[2]];
      }

      // 1) Old Regime Replacement / Unchaining (P0-3 & P2-2: Pesification violent snap vs Chile Float orderly retract)
      for (const rem of removedRegimes) {
        const remPos = resolvePos(rem.target);
        const isViolentUnchain = cardId === 'ar2_pesification_shock';
        const isOrderlyRetract = cardId === 'intl_chile_float';
        const exitMode = isViolentUnchain
          ? 'violent_unchain'
          : isOrderlyRetract
            ? 'orderly_retract'
            : 'wax_fracture';

        beats.push({
          id: nextId('regime_replace'),
          kind: 'CARD_TO_CARD_LINK',
          durationMs: isViolentUnchain ? 340 : 260,
          impactRatio: 0.5,
          cameraHint: 'action_demo',
          onImpact: (ctx) => {
            if (isOrderlyRetract) {
              audioDirector.playFlipClick();
            } else {
              audioDirector.playWaxCrack(true);
            }
            ctx.updateChoreography((p) => ({
              ...p,
              cardExit: {
                nonce: allocTriggerNonce(),
                pos: remPos,
                cardId: rem.cardId,
                mode: exitMode,
                isIntl: isOrderlyRetract,
              },
            }));
          },
          applyToPresented: (prev) => removePersistent(prev, rem.targetId),
        });
      }

      // Self-purging is a normal paid play, followed by the curse burning.
      {
        // Play phase shows weight only: how the card lands. Stamps, beams, hits and shakes wait for the
        // settlement, so a play stays quick and undo never has to take a big effect back.
        const landing: CardLandingKind = isUnit ? 'unit' : isRegime ? 'regime' : 'instant';
        const flightStyle: CardFlightStyle = isShock
          ? 'shock'
          : isUnit
            ? 'unit'
            : isRegime
              ? 'regime'
              : isPierce
                ? 'pierce'
                : 'policy';
        const baseDuration = isCursePurgePlay
          ? reducedMotion
            ? 160
            : 180
          : isUnit
            ? 440
            : isRegime
              ? 400
              : 380;
        const impactRatio = isCursePurgePlay ? 0.45 : isUnit ? 0.62 : 0.54;

        beats.push({
          id: nextId('play_card'),
          kind: 'PLAYER_CARD_CAST',
          durationMs: baseDuration,
          impactRatio,
          cameraHint: isCursePurgePlay ? 'tutorial_hand_hq' : 'action_demo',
          onStart: (ctx) => {
            const timing = ctx.getBeatTiming();
            audioDirector.playCardDeploy(isCursePurgePlay ? 'curse' : flightStyle);
            if (truthState.mode === 'tutorial') audioDirector.playPracticeCard(cardId);
            audioDirector.playCardTheme(cardId);
            ctx.updateChoreography((p) => ({
              ...p,
              cardFlight: isCursePurgePlay
                ? null
                : {
                    nonce: allocTriggerNonce(),
                    cardId,
                    fromPos: lastHandOrigin,
                    toPos: destPos,
                    durationMs: timing.durationMs,
                    impactRatio: timing.impactRatio,
                    speed: timing.speed,
                    flightStyle,
                    isIntl,
                    landing,
                  },
              stampTrigger: null,
            }));
          },
          onImpact: (ctx) => {
            if (isCursePurgePlay) {
              // The curse burns where it sits in the hand; nothing lands on the desk
              audioDirector.playCurseExit(false);
            } else {
              audioDirector.playCardLanding(landing, destPos[0]);
              if (landing === 'unit') ctx.triggerShake(0.06, 130, 0, 'vertical');
              else if (landing === 'regime') ctx.triggerShake(0.036, 105, 0, 'vertical');
              ctx.updateChoreography((p) => ({
                ...p,
                dustBurst: {
                  nonce: allocTriggerNonce(),
                  pos: [destPos[0], destPos[1] > 0.1 ? 0.07 : destPos[1], destPos[2]],
                  mode: 'paper_dust',
                  landing: landing === 'unit' ? 'heavy' : landing === 'regime' ? 'medium' : 'light',
                },
              }));
            }

            if (apCommitEv?.apChartTab) {
              ctx.fireApCommitFlash(apCommitEv.apChartTab, cardId);
            }

            // Trigger unmistakable 3D activation pulse + tabletop ripple/motes for newly landed 5-slot & waiting-area cards
            if (summonedPlayerMinionId) {
              const unitAnchor = summonEv ? resolvePos(summonEv.target) : destPos;
              fireCardActivation(ctx, {
                zone: 'player_minion',
                targetId: summonedPlayerMinionId,
                pos: [unitAnchor[0], 0.045, unitAnchor[2]],
                tone: isIntl ? 'prussian' : 'emerald',
                intensity: 1.05,
                durationMs: reducedMotion ? 280 : 620,
              });
            }
            if (installedOngoingId) {
              const regAnchor = installEv ? resolvePos(installEv.target) : destPos;
              fireCardActivation(ctx, {
                zone: 'player_ongoing',
                targetId: installedOngoingId,
                pos: [regAnchor[0], 0.045, regAnchor[2]],
                tone: isIntl ? 'prussian' : 'gold',
                intensity: cardId === 'ar2_currency_board' ? 1.22 : 1.06,
                durationMs: reducedMotion ? 280 : 640,
              });
            }
            if (newlyStagedCard) {
              const stagedAnchor = getStagedPolicyAnchor(stagedCountTruth - 1, stagedCountTruth);
              fireCardActivation(ctx, {
                zone: 'staged_policy',
                targetId: newlyStagedCard.playId,
                pos: [stagedAnchor[0], stagedAnchor[1] + 0.012, stagedAnchor[2]],
                tone: isShock ? 'crimson' : isIntl ? 'prussian' : 'ivory',
                compact: true,
                intensity: isShock ? 1.12 : 0.98,
                durationMs: reducedMotion ? 260 : 560,
              });
            }
          },
          applyToPresented: (prev, truth) => {
            let next = shallowCloneState(prev);
            next.minionPlaysLeft = truth.minionPlaysLeft;
            next.policyPlaysLeft = remainingAfterPlay;
            // Immediately update real stats (VitalPedestals glides silently in 'silent_quick' mode!)
            if (!settlesStatsThisRun) {
              next.stats = { ...truth.stats };
            }
            // Keep newly enacted short-term policy card stamped in the tabletop staged zone
            next.stagedPolicyCards = (truth.stagedPolicyCards ?? []).map((p) => ({ ...p }));
            next.turnPlayedActions = [...(truth.turnPlayedActions ?? [])];
            next.turnUndoablePlayIds = [...(truth.turnUndoablePlayIds ?? [])];
            next.turnPlayerStatCons = truth.turnPlayerStatCons
              ? { ...truth.turnPlayerStatCons }
              : next.turnPlayerStatCons;
            next.turnPlayerStatGains = truth.turnPlayerStatGains
              ? { ...truth.turnPlayerStatGains }
              : next.turnPlayerStatGains;
            if (apCommitEv) {
              next.macro = { ...truth.macro, tAccount: { ...truth.macro.tAccount } };
            }
            if (summonEv) {
              next = upsertMinionFromTruth(
                next,
                truth,
                'player',
                summonEv.targetId,
                summonEv.cardId,
              );
            }
            if (installEv) {
              next = upsertOngoingFromTruth(next, truth, installEv.targetId, installEv.cardId);
            }
            return next;
          },
        });
      }

      for (const sc of group) {
        if (sc.type === 'STAT_CHANGE' && sc.stat) statLosses[sc.stat] += Math.min(0, sc.amount ?? 0);
      }

      if (isCursePurgePlay) {
        showCurse(cardId, 'play', group, 0);
      } else {
        purgedCurses.forEach((event, idx) => {
          if (event.cardId) showCurse(event.cardId, 'cleanse', [], idx);
        });
      }

      // 敌台上数值变化：the hologram above the HQ picks up this card's whole effect on P at once
      const hqDelta = group.reduce(
        (sum, e) =>
          e.type === 'BOSS_DAMAGED'
            ? sum - (e.amount ?? 0)
            : e.type === 'BOSS_POWER_UP'
              ? sum + (e.amount ?? 0)
              : sum,
        0,
      );
      if (hqDelta !== 0) {
        beats.push({
          id: nextId('hq_pending_preview'),
          kind: 'CARD_TO_CARD_LINK',
          durationMs: 200,
          impactRatio: 0.1,
          tightBufferMs: 10,
          cameraHint: 'action_demo',
          onImpact: () => {
            if (hqDelta < 0) audioDirector.playComboChime('gold');
            else audioDirector.playFlipClick();
          },
          applyToPresented: (prev) => patchBossPower(prev, hqDelta),
        });
      }

      // 5) Shield fortifies inside card play
      const fortifies = group.filter((e) => e.type === 'SHIELD_FORTIFIED');
      for (const fEv of fortifies) {
        const shieldPos = resolvePos(fEv.target);
        const amt = fEv.amount ?? 0;
        beats.push({
          id: nextId('shield_fortify'),
          kind: 'SHIELD_FORTIFY',
          durationMs: 240,
          impactRatio: 0.3,
          tightBufferMs: 14,
          cameraHint: 'action_demo',
          onImpact: (ctx) => {
            audioDirector.playShieldBlock(false, shieldPos[0]);
            if (fEv.targetId) {
              fireCardActivation(ctx, {
                zone: 'player_minion',
                targetId: fEv.targetId,
                pos: [shieldPos[0], 0.045, shieldPos[2]],
                tone: isIntl ? 'prussian' : 'emerald',
                intensity: 1.08,
                durationMs: reducedMotion ? 260 : 560,
              });
            }
            ctx.emitFloatingNumber(
              [shieldPos[0], shieldPos[1] + 0.85, shieldPos[2]],
              formatShieldDelta(amt, false, lang),
              isIntl ? 'intl' : 'shield',
            );
          },
          applyToPresented: (prev) => patchMinionHp(prev, 'player', fEv.targetId, amt),
        });
      }

      // 6) Enemy minion damage & incapacitation (violent shudder -> ash-gray; formal liquidation happens at END_TURN)
      const damagedEnemies = group.filter(
        (e) => e.type === 'MINION_DAMAGED' && e.target?.kind === 'enemy_minion',
      );
      const incapacitatedSet = new Set(
        group.filter((e) => e.type === 'MINION_INCAPACITATED').map((e) => e.targetId ?? ''),
      );
      const lethalIncapHits = new Map(
        damagedEnemies
          .filter((e) => e.targetId && incapacitatedSet.has(e.targetId))
          .map((e) => [e.targetId, e]),
      );
      for (const dmgEv of damagedEnemies) {
        const targetPos = resolvePos(dmgEv.target);
        const amt = dmgEv.amount ?? 0;
        const isIncap = lethalIncapHits.get(dmgEv.targetId) === dmgEv;

        beats.push({
          id: nextId(isIncap ? 'incapacitate_enemy' : 'clash_enemy'),
          kind: isIncap ? 'MINION_INCAPACITATE' : 'MINION_CLASH',
          durationMs: isIncap ? 300 : 220,
          impactRatio: 0.2,
          tightBufferMs: 14,
          cameraHint: 'action_demo',
          onImpact: (ctx) => {
            if (isIncap) audioDirector.playIncapacitateImpact(targetPos[0]);
            else audioDirector.playHitImpact(targetPos[0]);
            const nonce = allocTriggerNonce();
            ctx.updateChoreography((p) => ({
              ...p,
              minionHit:
                !isIncap && dmgEv.targetId
                  ? { nonce, instanceId: dmgEv.targetId, damage: amt }
                  : null,
              minionIncapacitate:
                isIncap && dmgEv.targetId ? { nonce, instanceId: dmgEv.targetId } : null,
            }));
            ctx.emitFloatingNumber(
              [targetPos[0], targetPos[1] + 0.9, targetPos[2]],
              isIncap ? (lang === 'en' ? 'Incapacitated' : '失能') : formatMinionDmg(amt, lang),
              'damage',
            );
          },
          applyToPresented: (prev) =>
            isIncap
              ? incapacitateMinion(prev, dmgEv.targetId)
              : patchMinionHp(prev, 'enemy', dmgEv.targetId, -amt),
        });
      }

      // 6a) Mother-collapse spawned token incapacitations during player action (no MINION_DAMAGED on token)
      const damagedEnemyIdSet = new Set(damagedEnemies.map((e) => e.targetId ?? ''));
      const motherCollapseIncaps = group.filter(
        (e) =>
          e.type === 'MINION_INCAPACITATED' &&
          e.targetId &&
          !damagedEnemyIdSet.has(e.targetId),
      );
      motherCollapseIncaps.forEach((mcEv, mcIdx) => {
        const tokPos = resolvePos(mcEv.target);
        beats.push({
          id: nextId('play_mother_collapse'),
          kind: 'MINION_INCAPACITATE',
          durationMs: 220,
          impactRatio: 0.25,
          tightBufferMs: 14,
          cameraHint: 'action_demo',
          onImpact: (ctx) => {
            audioDirector.playChainBreak('spawned', mcIdx, tokPos[0]);
            ctx.updateChoreography((p) => ({
              ...p,
              minionIncapacitate: mcEv.targetId
                ? { nonce: allocTriggerNonce(), instanceId: mcEv.targetId }
                : p.minionIncapacitate,
            }));
            ctx.emitFloatingNumber(
              [tokPos[0], tokPos[1] + 0.88, tokPos[2]],
              lang === 'en' ? 'Collapsed' : '衍生失能',
              'damage',
            );
          },
          applyToPresented: (prev) => incapacitateMinion(prev, mcEv.targetId),
        });
      });

      // 6d) Project advance on play (e.g. Chile Float +1 step on peg exit)
      const playProjAdv = group.filter((e) => e.type === 'PROJECT_ADVANCED');
      for (const pa of playProjAdv) {
        const projPos = resolvePos(pa.target ?? pa.source);
        const stepLabel =
          pa.projectProgress && pa.projectTarget
            ? lang === 'en'
              ? `Project ${pa.projectProgress}/${pa.projectTarget}`
              : `进度 ${pa.projectProgress}/${pa.projectTarget}`
            : lang === 'en'
              ? 'Project +1'
              : '工程推进 +1';
        beats.push({
          id: nextId('play_project_advance'),
          kind: 'ONGOING_PULSE',
          durationMs: 260,
          impactRatio: 0.45,
          tightBufferMs: 24,
          cameraHint: 'action_demo',
          onStart: (ctx) => {
            if (pa.targetId) {
              ctx.updateChoreography((p) => ({
                ...p,
                ongoingPulse: {
                  nonce: allocTriggerNonce(),
                  instanceId: pa.targetId!,
                  isIntl,
                },
              }));
              fireCardActivation(ctx, {
                zone: 'player_ongoing',
                targetId: pa.targetId,
                pos: [projPos[0], 0.045, projPos[2]],
                tone: isIntl ? 'prussian' : 'gold',
                intensity: 1.12,
                durationMs: reducedMotion ? 260 : 580,
              });
            }
          },
          onImpact: (ctx) => {
            audioDirector.playProjectStep(projPos[0]);
            ctx.emitFloatingNumber(
              [projPos[0], projPos[1] + 0.88, projPos[2]],
              stepLabel,
              isIntl ? 'intl' : 'stat_gain',
            );
          },
          applyToPresented: (prev, truth) => syncOngoingFromTruth(prev, truth, pa.targetId),
        });
      }

      // Stay on the HQ for consecutive refunds instead of flying back and forth.
      refunds.forEach((_, i) => {
        const count = remainingAfterPlay + i + 1;
        beats.push({
          id: nextId('policy_refund'), kind: 'POLICY_REFUND',
          durationMs: i === 0 ? 540 : 380, impactRatio: i === 0 ? .38 : .2,
          cameraHint: 'policy_refund',
          onImpact: ctx => {
            audioDirector.playFlipClick();
            ctx.updateChoreography(p => ({...p, refundLamp: count}));
          },
          applyToPresented: prev => ({...prev, policyPlaysLeft: count}),
        });
      });

      // 10) Curse injected inside card play
      for (const cEv of group) {
        if (cEv.type === 'CURSE_INJECTED') emitCurseInjectBeat(cEv);
      }

      // 11) Immediate Boss Shatter (P <= 0 early victory during player turn!)
      const playBossShatter = group.some((e) => e.type === 'BOSS_SHATTERED');
      if (playBossShatter) {
        emitBossShatterBeat(destPos);
      }
      const playOutcome = group.find((e) => e.type === 'OUTCOME_REACHED');
      if (playOutcome) {
        emitOutcomeRevealBeat(playOutcome, playBossShatter);
      }

      continue;
    }

    // =========================================================================
    // SEQUENCE D + E: ENEMY / BOSS ATTACK -> SHIELD -> PLAYER HQ -> STATUE PHYSICAL FEEDBACK
    // =========================================================================
    if (hasEnemyAttack) {
      hadEnemyActionThisRun = true;
      const bossAtk = group.find((e) => e.type === 'BOSS_ATTACK');
      const minionAtk = group.find((e) => e.type === 'ENEMY_MINION_ATTACK');
      const attackerPos = bossAtk
        ? ANCHOR_POSITIONS.enemyHqBeam
        : resolvePos(minionAtk?.source);
      const shieldBlocks = group.filter((e) => e.type === 'SHIELD_BLOCK');
      const killedShieldIds = new Set(
        group
          .filter((e) => e.type === 'MINION_KILLED' && e.target?.kind === 'player_minion')
          .map((e) => e.targetId ?? ''),
      );
      const hqHit = group.find((e) => e.type === 'HQ_HIT');
      const transfers = group.filter((e) => e.type === 'HQ_TO_STATUE_TRANSFER');
      const statChanges = group.filter((e) => e.type === 'STAT_CHANGE' && e.stat && e.amount);

      const retaliations = group.filter((e) => e.type === 'MINION_RETALIATE');
      const retalBossDmgs = group.filter(
        (e) => e.type === 'BOSS_DAMAGED' && e.detail !== 'overkill_splash',
      );
      const retalShieldBossDmgs = retalBossDmgs.filter((e) => e.detail === 'shield_retaliate');
      const retalKillBonusBossDmgs = retalBossDmgs.filter((e) => e.detail !== 'shield_retaliate');
      const retalOverkills = group.filter((e) => e.type === 'OVERKILL_SPLASH');
      const retalKilledEnemies = group.filter(
        (e) =>
          e.type === 'MINION_KILLED' &&
          e.target?.kind === 'enemy_minion' &&
          e.detail !== 'boss_shatter',
      );
      const retalKilledIds = new Set(retalKilledEnemies.map((e) => e.targetId ?? ''));
      const retalIncaps = new Set(
        group.filter((e) => e.type === 'MINION_INCAPACITATED').map((e) => e.targetId ?? ''),
      );
      const enemyInjectedCurses = group.filter((e) => e.type === 'CURSE_INJECTED');
      const enemyEscalated = group.filter((e) => e.type === 'ENEMY_ESCALATED');
      const enemyHeals = group.filter((e) => e.type === 'ENEMY_HEALED');
      const enemySpawns = group.filter(
        (e) => e.type === 'MINION_SUMMONED' && e.target?.kind === 'enemy_minion',
      );
      const enemyBossUps = group.filter((e) => e.type === 'BOSS_POWER_UP');
      const handledRetalKills = new Set<string>();

      if (shieldBlocks.length > 0) {
        for (let i = 0; i < shieldBlocks.length; i++) {
          const sb = shieldBlocks[i];
          const shieldPos = resolvePos(sb.target);
          const absorbed = sb.absorbedAmount ?? sb.amount ?? 0;
          const isBroken = Boolean(sb.targetId && killedShieldIds.has(sb.targetId));

          beats.push({
            id: nextId('shield_block'),
            kind: 'SHIELD_INTERCEPT',
            durationMs: isBroken ? 540 : 440,
            impactRatio: 0.44,
            hitstopMs: isBroken ? 54 : 36,
            cameraHint: 'action_demo',
            affectedZones: getSettlementZonesAt([attackerPos, shieldPos]),
            onStart: (ctx) => {
              if (i === 0) {
                if (bossAtk) {
                  audioDirector.playDangerPulse();
                  audioDirector.playTheme('mist_whisper');
                  ctx.updateChoreography((p) => ({
                    ...p,
                    bossAttackNonce: p.bossAttackNonce + 1,
                  }));
                } else if (minionAtk?.targetId) {
                  ctx.updateChoreography((p) => ({
                    ...p,
                    minionLunge: {
                      nonce: allocTriggerNonce(),
                      instanceId: minionAtk.targetId!,
                      side: 'enemy',
                      targetPos: shieldPos,
                    },
                  }));
                }
              }
              ctx.emitConduit(
                attackerPos,
                shieldPos,
                CONDUIT_CRIMSON[0],
                CONDUIT_CRIMSON[1],
                220,
                'attack_beam',
              );
            },
            onImpact: (ctx) => {
              ctx.triggerHitstop(isBroken ? 54 : 36);
              ctx.triggerShake(isBroken ? 0.12 : 0.075, isBroken ? 120 : 90, isBroken ? 0.95 : 0.45);
              audioDirector.playShieldBlock(isBroken, shieldPos[0]);
              ctx.updateChoreography((p) => ({
                ...p,
                shieldRipple: {
                  nonce: allocTriggerNonce(),
                  pos: shieldPos,
                  broken: isBroken,
                  blockedAmount: absorbed,
                },
                paperShatter: isBroken
                  ? { nonce: allocTriggerNonce(), pos: shieldPos }
                  : p.paperShatter,
              }));
              if (sb.targetId) {
                fireCardActivation(ctx, {
                  zone: 'player_minion',
                  targetId: sb.targetId,
                  pos: [shieldPos[0], 0.045, shieldPos[2]],
                  tone: isBroken ? 'crimson' : 'emerald',
                  intensity: isBroken ? 1.15 : 1.05,
                  durationMs: reducedMotion ? 240 : 520,
                });
              }
              ctx.emitFloatingNumber(
                [shieldPos[0], shieldPos[1] + 0.9, shieldPos[2]],
                formatShieldDelta(absorbed, true, lang),
                'shield',
              );
            },
            applyToPresented: (prev) =>
              isBroken
                ? removeMinion(prev, 'player', sb.targetId)
                : patchMinionHp(prev, 'player', sb.targetId, -absorbed),
          });

          // Crisp KARDS-style shield counter-attack (`gl_reserve_pool` / `ar1_price_commission`, <=240ms)
          const myRetals = retaliations.filter(
            (r) =>
              (r.source?.instanceId && r.source.instanceId === sb.targetId) ||
              (retaliations.length === 1 && i === 0),
          );
          for (const ret of myRetals) {
            const retAmt = ret.amount ?? 0;
            const retTargetId = ret.targetId ?? ret.target?.instanceId ?? minionAtk?.targetId;
            const retTargetPos = ret.target ? resolvePos(ret.target) : attackerPos;
            const retKilled = Boolean(retTargetId && retalKilledIds.has(retTargetId));
            const retIncap = Boolean(retTargetId && retalIncaps.has(retTargetId));
            const linkedBossDmg = retalShieldBossDmgs.find(
              (bd) => !bd.source?.instanceId || bd.source.instanceId === sb.targetId,
            );
            beats.push({
              id: nextId('shield_retaliate'),
              kind: 'INSTITUTION_RETALIATE',
              durationMs: reducedMotion ? 170 : 240,
              impactRatio: 0.42,
              hitstopMs: 26,
              tightBufferMs: 22,
              cameraHint: 'action_demo',
              affectedZones: getSettlementZonesAt(
                [shieldPos, retTargetPos],
                linkedBossDmg ? ['enemy_hq'] : [],
              ),
              onStart: (ctx) => {
                if (sb.targetId && !isBroken) {
                  ctx.updateChoreography((p) => ({
                    ...p,
                    minionLunge: {
                      nonce: allocTriggerNonce(),
                      instanceId: sb.targetId!,
                      side: 'player',
                      targetPos: retTargetPos,
                    },
                  }));
                  fireCardActivation(ctx, {
                    zone: 'player_minion',
                    targetId: sb.targetId,
                    pos: [shieldPos[0], 0.045, shieldPos[2]],
                    tone: 'gold',
                    intensity: 1.15,
                    durationMs: reducedMotion ? 240 : 520,
                  });
                }
                ctx.emitConduit(
                  shieldPos,
                  retTargetPos,
                  CONDUIT_GOLD[0],
                  CONDUIT_GOLD[1],
                  180,
                  'golden_surge',
                );
                if (linkedBossDmg && (linkedBossDmg.amount ?? 0) > 0) {
                  ctx.emitConduit(
                    shieldPos,
                    ANCHOR_POSITIONS.enemyHqBeam,
                    CONDUIT_GOLD[0],
                    CONDUIT_GOLD[1],
                    200,
                    'golden_surge',
                  );
                }
              },
              onImpact: (ctx) => {
                ctx.triggerHitstop(26);
                ctx.triggerShake(0.072, 90, 0.5);
                audioDirector.playInstitutionStrike(true, retTargetPos[0]);
                if (retIncap) audioDirector.playIncapacitateImpact(retTargetPos[0]);
                ctx.updateChoreography((p) => ({
                  ...p,
                  minionHit:
                    !retIncap && retTargetId
                      ? { nonce: allocTriggerNonce(), instanceId: retTargetId, damage: retAmt }
                      : p.minionHit,
                  minionIncapacitate:
                    retIncap && retTargetId
                      ? { nonce: allocTriggerNonce(), instanceId: retTargetId }
                      : p.minionIncapacitate,
                  dustBurst: {
                    nonce: allocTriggerNonce(),
                    pos: retTargetPos,
                    mode: retIncap || retKilled ? 'ash' : 'paper_dust',
                    dark: retIncap || retKilled,
                  },
                }));
                ctx.emitFloatingNumber(
                  [retTargetPos[0], retTargetPos[1] + 0.9, retTargetPos[2]],
                  retKilled
                    ? lang === 'en'
                      ? 'Counter Kill'
                      : '反击肃清'
                    : retIncap
                      ? lang === 'en'
                        ? 'Counter KO'
                        : '反击失能'
                      : lang === 'en'
                        ? `Counter −${retAmt}`
                        : `反击 −${retAmt}`,
                  'shield',
                );
                accrueHqDamage(ctx, linkedBossDmg?.amount ?? 0);
              },
              applyToPresented: (prev) => {
                let next = retIncap
                  ? incapacitateMinion(prev, retTargetId)
                  : patchMinionHp(prev, 'enemy', retTargetId, -retAmt);
                for (const incapId of retalIncaps) {
                  if (incapId) next = incapacitateMinion(next, incapId);
                }
                if (linkedBossDmg && (linkedBossDmg.amount ?? 0) > 0) {
                  next = applyBossPowerForBeat(next, -(linkedBossDmg.amount ?? 0));
                }
                return next;
              },
            });

            if (retKilled && retTargetId && !handledRetalKills.has(retTargetId)) {
              handledRetalKills.add(retTargetId);
              const myKills = retalKilledEnemies.filter(
                (k) =>
                  k.targetId === retTargetId ||
                  k.detail === 'mother_collapse' ||
                  k.detail === 'retaliation_mother_collapse',
              );
              for (const mk of myKills) {
                if (mk.targetId) handledRetalKills.add(mk.targetId);
              }
              emitEnemyDeathCloseUpBeats(myKills);
            }
          }
        }
        // Any remaining retaliation kills (fallback if emitted directly), kill-bonus Boss P drain, and overkill splashes
        const unrenderedRetalKills = retalKilledEnemies.filter(
          (k) => !k.targetId || !handledRetalKills.has(k.targetId),
        );
        emitEnemyDeathCloseUpBeats(unrenderedRetalKills);
        for (const kb of retalKillBonusBossDmgs) {
          const amt = kb.amount ?? 0;
          if (amt <= 0) continue;
          emitHqBeamBeat(
            'retal_kill_bonus_p',
            kb.source ? resolvePos(kb.source) : attackerPos,
            -amt,
          );
        }
        for (const ov of retalOverkills) {
          emitOverkillSplashBeat(resolvePos(ov.source), ov.amount ?? 0);
        }
      }

      if (hqHit) {
        const hitStat: StatKey = hqHit.stat ?? bossAtk?.stat ?? 'FS';
        const hitAmt = hqHit.amount ?? 0;
        const beamStart =
          shieldBlocks.length > 0
            ? resolvePos(shieldBlocks[shieldBlocks.length - 1].target)
            : attackerPos;

        beats.push({
          id: nextId('hq_hit'),
          kind: 'HQ_IMPACT',
          durationMs: 480,
          impactRatio: 0.46,
          hitstopMs: 48,
          cameraHint: 'action_demo',
          affectedZones: getSettlementZonesAt([beamStart, ANCHOR_POSITIONS.playerHqBeam], ['statues']),
          onStart: (ctx) => {
            if (shieldBlocks.length === 0) {
              if (bossAtk) {
                audioDirector.playDangerPulse();
                audioDirector.playTheme('mist_whisper');
                ctx.updateChoreography((p) => ({
                  ...p,
                  bossAttackNonce: p.bossAttackNonce + 1,
                }));
              } else if (minionAtk?.targetId) {
                ctx.updateChoreography((p) => ({
                  ...p,
                  minionLunge: {
                    nonce: allocTriggerNonce(),
                    instanceId: minionAtk.targetId!,
                    side: 'enemy',
                    targetPos: ANCHOR_POSITIONS.playerHqBeam,
                  },
                }));
              }
            }
            ctx.emitConduit(
              beamStart,
              ANCHOR_POSITIONS.playerHqBeam,
              CONDUIT_CRIMSON[0],
              CONDUIT_CRIMSON[1],
              240,
              'attack_beam',
            );
          },
          onImpact: (ctx) => {
            ctx.triggerHitstop(48);
            ctx.triggerShake(0.145, 155, 1.15);
            audioDirector.playHouseHit();
            ctx.updateChoreography((p) => ({
              ...p,
              playerHqHit: {
                nonce: allocTriggerNonce(),
                amount: hitAmt,
                stat: hitStat,
              },
              dustBurst: {
                nonce: allocTriggerNonce(),
                pos: ANCHOR_POSITIONS.playerHqBeam,
                mode: 'crimson_ink',
                dark: true,
              },
            }));
            ctx.emitFloatingNumber(
              [ANCHOR_POSITIONS.playerHq[0], 0.95, ANCHOR_POSITIONS.playerHq[2]],
              formatHqHit(hitAmt, lang),
              'damage',
            );
          },
        });

        // Causality Conduit from Player HQ -> Left Statue (physical vibration & prop reaction only;
        // all enemy stat damage rolls DOWN together in Settlement ③ 敌人牌 cons!)
        const affectedStats: StatKey[] =
          transfers.length > 0 ? transfers.map((t) => t.stat ?? hitStat) : [hitStat];
        const hqDamageStats = statChanges.filter(
          (sc) => sc.detail !== 'enemy_kill_bonus' && (sc.amount ?? 0) < 0,
        );
        const hqChanges: Array<{ stat: StatKey; amount: number; sourcePos: [number, number, number] }> =
          hqDamageStats.length > 0
            ? hqDamageStats.map((sc) => ({
                stat: sc.stat!,
                amount: sc.amount!,
                sourcePos: ANCHOR_POSITIONS.playerHqConduitPort,
              }))
            : affectedStats.map((s) => ({
                stat: s,
                amount: -hitAmt,
                sourcePos: ANCHOR_POSITIONS.playerHqConduitPort,
              }));
        for (const item of hqChanges) {
          statLosses[item.stat] += Math.min(0, item.amount);
        }
        emitStatueFeedbackBeat({
          idPrefix: 'hq_to_statue_touch',
          changes: hqChanges,
          positiveTone: CONDUIT_GOLD,
          isIntl: false,
          conduitStyleForLoss: 'hq_conduit',
          showFloating: false,
        });
      }

      // Positive stat kill bonuses from shield retaliation kills (`enemy_kill_bonus`)
      const retalKillBonusStats = statChanges.filter((sc) => sc.detail === 'enemy_kill_bonus');
      if (retalKillBonusStats.length > 0) {
        emitStatueFeedbackBeat({
          idPrefix: 'retal_kill_stat_bonus',
          changes: retalKillBonusStats.map((sc) => ({
            stat: sc.stat!,
            amount: sc.amount ?? 0,
            sourcePos: resolvePos(sc.source),
          })),
          positiveTone: CONDUIT_GOLD,
          isIntl: false,
          showFloating: true,
        });
      }

      // Enemy minion bundled turn-end traits (curse infiltration, escalation, heal, token spawn, P gain)
      for (const cEv of enemyInjectedCurses) emitCurseInjectBeat(cEv);
      for (const escEv of enemyEscalated) {
        const escPos = resolvePos(escEv.target ?? escEv.source);
        const amt = escEv.amount ?? 4;
        beats.push({
          id: nextId('enemy_escalate'),
          kind: 'CARD_TO_CARD_LINK',
          durationMs: 240,
          impactRatio: 0.45,
          tightBufferMs: 22,
          cameraHint: 'action_demo',
          affectedZones: getSettlementZonesAt([escPos]),
          onImpact: (ctx) => {
            audioDirector.playFlipClick();
            ctx.emitFloatingNumber(
              [escPos[0], escPos[1] + 0.88, escPos[2]],
              lang === 'en' ? `Grows +${amt}` : `递增 +${amt}`,
              'boss_up',
            );
          },
          applyToPresented: (prev, truth) => growEnemyFromTruth(prev, truth, escEv.targetId, escEv.cardId),
        });
      }
      for (const hEv of enemyHeals) {
        const hPos = resolvePos(hEv.target);
        const amt = hEv.amount ?? 0;
        if (amt <= 0) continue;
        beats.push({
          id: nextId('enemy_heal'),
          kind: 'CARD_TO_CARD_LINK',
          durationMs: 240,
          impactRatio: 0.45,
          tightBufferMs: 20,
          cameraHint: 'action_demo',
          affectedZones: getSettlementZonesAt([attackerPos, hPos]),
          onStart: (ctx) => {
            ctx.emitConduit(attackerPos, hPos, CONDUIT_CRIMSON[0], CONDUIT_GOLD[0], 190, 'card_link');
          },
          onImpact: (ctx) => {
            audioDirector.playFlipClick();
            ctx.emitFloatingNumber(
              [hPos[0], hPos[1] + 0.85, hPos[2]],
              lang === 'en' ? `HP +${amt}` : `稳固 +${amt}`,
              'boss_up',
            );
          },
          applyToPresented: (prev) => patchMinionHp(prev, 'enemy', hEv.targetId, amt),
        });
      }
      for (const spEv of enemySpawns) {
        const spPos = resolvePos(spEv.target);
        beats.push({
          id: nextId('enemy_token_spawn'),
          kind: 'ENEMY_CARD_DROP_IN',
          durationMs: reducedMotion ? 180 : 280,
          impactRatio: 0.52,
          tightBufferMs: 24,
          cameraHint: 'action_demo',
          affectedZones: getSettlementZonesAt([attackerPos, spPos]),
          onStart: (ctx) => {
            ctx.emitConduit(attackerPos, spPos, CONDUIT_CRIMSON[0], '#2A1816', 210, 'attack_beam');
          },
          onImpact: (ctx) => {
            audioDirector.playCardDeploy('enemy');
            ctx.triggerShake(0.065, 90);
            ctx.updateChoreography((p) => ({
              ...p,
              dustBurst: {
                nonce: allocTriggerNonce(),
                pos: spPos,
                mode: 'dark_ink',
                dark: true,
              },
            }));
          },
          applyToPresented: (prev, truth) =>
            upsertMinionFromTruth(prev, truth, 'enemy', spEv.targetId, spEv.cardId),
        });
      }
      for (const buEv of enemyBossUps) {
        emitHqBeamBeat('enemy_boss_up', attackerPos, buEv.amount ?? 0);
      }
      const atkBossShatter = group.some((e) => e.type === 'BOSS_SHATTERED');
      const atkOutcome = group.find((e) => e.type === 'OUTCOME_REACHED');
      if (atkBossShatter || atkOutcome) {
        deferOrEmitTerminal(atkBossShatter, attackerPos, atkOutcome);
      }
      continue;
    }

    // =========================================================================
    // SEQUENCE G1: ONGOING / MANHATTAN PROJECT / AUTO-ATTACK INSTITUTION PULSES
    // =========================================================================
    if (hasOngoingTick) {
      const projCompleted = group.find((e) => e.type === 'PROJECT_COMPLETED');
      const projAdvanced = group.find((e) => e.type === 'PROJECT_ADVANCED');
      const autoAttack = group.find((e) => e.type === 'MINION_AUTO_ATTACK');
      const trigEv =
        group.find((e) => e.type === 'ONGOING_TRIGGERED' || e.type === 'MINION_TRIGGERED') ??
        projCompleted ??
        projAdvanced ??
        autoAttack!;
      const srcPos = resolvePos(trigEv.source ?? trigEv.target);
      const isIntl = isIntlCardId(trigEv.cardId);
      const positiveTone = isIntl ? CONDUIT_PRUSSIAN : CONDUIT_GOLD;
      const statChanges = group.filter((e) => e.type === 'STAT_CHANGE' && e.stat && e.amount);
      const sumAmount = (evs: GameEvent[]) => evs.reduce((acc, e) => acc + (e.amount ?? 0), 0);
      const hqDamage = sumAmount(
        group.filter((e) => e.type === 'BOSS_DAMAGED' && e.detail !== 'overkill_splash'),
      );
      const hqPressure = sumAmount(group.filter((e) => e.type === 'BOSS_POWER_UP'));
      const selfHeals = group.filter((e) => e.type === 'SHIELD_FORTIFIED');
      const groupDamagedEnemies = group.filter(
        (e) => e.type === 'MINION_DAMAGED' && e.target?.kind === 'enemy_minion',
      );
      const groupKilledEnemies = group.filter(
        (e) =>
          e.type === 'MINION_KILLED' &&
          e.target?.kind === 'enemy_minion' &&
          e.detail !== 'boss_shatter',
      );
      const groupKilledIds = new Set(groupKilledEnemies.map((e) => e.targetId ?? ''));
      const groupIncaps = new Set(
        group.filter((e) => e.type === 'MINION_INCAPACITATED').map((e) => e.targetId ?? ''),
      );
      const groupPurgedCurses = group.filter(
        (e) => e.type === 'CURSE_PURGED' || e.type === 'CURSE_EXHAUSTED',
      );
      const groupOverkills = group.filter((e) => e.type === 'OVERKILL_SPLASH');
      const groupBossShatter = group.some((e) => e.type === 'BOSS_SHATTERED');
      const groupOutcome = group.find((e) => e.type === 'OUTCOME_REACHED');

      for (const sc of statChanges) {
        statLosses[sc.stat!] += Math.min(0, sc.amount ?? 0);
      }

      // A) Player Institution Auto-Attack (`gl_tax_bureau`, quick KARDS lunge + brass bolt <=250ms)
      if (autoAttack) {
        const atkTargetId = autoAttack.targetId ?? autoAttack.target?.instanceId;
        const atkTargetPos = resolvePos(autoAttack.target);
        const atkAmt = autoAttack.amount ?? groupDamagedEnemies[0]?.amount ?? 6;
        const isKilled = Boolean(atkTargetId && groupKilledIds.has(atkTargetId));
        const isIncap = Boolean(atkTargetId && groupIncaps.has(atkTargetId));
        const instId = autoAttack.source?.instanceId;

        beats.push({
          id: nextId('inst_auto_strike'),
          kind: 'INSTITUTION_STRIKE',
          durationMs: reducedMotion ? 180 : 250,
          impactRatio: 0.44,
          hitstopMs: 28,
          tightBufferMs: 32,
          cameraHint: 'action_demo',
          affectedZones: getSettlementZonesAt([srcPos, atkTargetPos]),
          onStart: (ctx) => {
            if (instId) {
              ctx.updateChoreography((p) => ({
                ...p,
                minionLunge: {
                  nonce: allocTriggerNonce(),
                  instanceId: instId,
                  side: 'player',
                  targetPos: atkTargetPos,
                },
              }));
              fireCardActivation(ctx, {
                zone: 'player_minion',
                targetId: instId,
                pos: [srcPos[0], 0.045, srcPos[2]],
                tone: isIntl ? 'prussian' : 'gold',
                intensity: 1.16,
                durationMs: reducedMotion ? 260 : 560,
              });
            }
            ctx.emitConduit(
              srcPos,
              atkTargetPos,
              positiveTone[0],
              positiveTone[1],
              190,
              'attack_beam',
            );
          },
          onImpact: (ctx) => {
            ctx.triggerHitstop(28);
            ctx.triggerShake(isIncap || isKilled ? 0.10 : 0.068, 95, isIncap || isKilled ? 0.7 : 0.45);
            audioDirector.playInstitutionStrike(false, atkTargetPos[0]);
            if (isIncap) audioDirector.playIncapacitateImpact(atkTargetPos[0]);
            ctx.updateChoreography((p) => ({
              ...p,
              minionHit:
                !isIncap && atkTargetId
                  ? { nonce: allocTriggerNonce(), instanceId: atkTargetId, damage: atkAmt }
                  : p.minionHit,
              minionIncapacitate:
                isIncap && atkTargetId
                  ? { nonce: allocTriggerNonce(), instanceId: atkTargetId }
                  : p.minionIncapacitate,
              dustBurst: {
                nonce: allocTriggerNonce(),
                pos: atkTargetPos,
                mode: isIncap || isKilled ? 'ash' : 'paper_dust',
                dark: isIncap || isKilled,
              },
            }));
            ctx.emitFloatingNumber(
              [atkTargetPos[0], atkTargetPos[1] + 0.9, atkTargetPos[2]],
              isKilled
                ? lang === 'en'
                  ? 'Audit Purge'
                  : '稽查肃清'
                : isIncap
                  ? lang === 'en'
                    ? 'Incapacitated'
                    : '稽查失能'
                  : formatMinionDmg(atkAmt, lang),
              'damage',
            );
          },
          applyToPresented: (prev) => {
            let next = isIncap
              ? incapacitateMinion(prev, atkTargetId)
              : patchMinionHp(prev, 'enemy', atkTargetId, -atkAmt);
            for (const incapId of groupIncaps) {
              if (incapId) next = incapacitateMinion(next, incapId);
            }
            return next;
          },
        });
        emitEnemyDeathCloseUpBeats(groupKilledEnemies);
        if (statChanges.length > 0) {
          emitStatueFeedbackBeat({
            idPrefix: 'inst_strike_kill_stat',
            changes: statChanges.map((sc) => ({
              stat: sc.stat!,
              amount: sc.amount ?? 0,
              sourcePos: sc.source ? resolvePos(sc.source) : atkTargetPos,
            })),
            positiveTone,
            isIntl,
            showFloating: true,
          });
        }
        emitHqBeamBeat('inst_strike_boss_p', atkTargetPos, -hqDamage, positiveTone);
        emitHqBeamBeat('inst_strike_boss_up', srcPos, hqPressure);
        for (const ov of groupOverkills) {
          emitOverkillSplashBeat(atkTargetPos, ov.amount ?? 0);
        }
        if (groupBossShatter || groupOutcome) {
          deferOrEmitTerminal(groupBossShatter, atkTargetPos, groupOutcome);
        }
        continue;
      }

      // B) Manhattan Project 2/2 Ceremonial Golden-Wax Detonation (`PROJECT_COMPLETED`)
      if (projCompleted) {
        const projDef =
          projCompleted.cardId && projCompleted.cardId !== 'ar2_corralito_gate'
            ? CARD_CATALOG[projCompleted.cardId]
            : undefined;
        const payoffBanner = projDef?.projectSpec
          ? lang === 'en'
            ? projDef.projectSpec.payoffName.en
            : projDef.projectSpec.payoffName.zh
          : lang === 'en'
            ? 'Regime Complete!'
            : '体制已完成';
        const enemyTargetPositions = groupDamagedEnemies.map((ev) => resolvePos(ev.target));

        beats.push({
          id: nextId('project_detonate'),
          kind: 'PROJECT_DETONATE',
          durationMs: reducedMotion ? 460 : 760,
          impactRatio: 0.36,
          hitstopMs: 68,
          cameraHint: 'action_demo',
          affectedZones: getSettlementZonesAt(
            [srcPos, ...enemyTargetPositions],
            [
              ...(hqDamage > 0 ? (['enemy_hq'] as const) : []),
              ...(statChanges.length > 0 ? (['statues'] as const) : []),
            ],
          ),
          onStart: (ctx) => {
            ctx.updateChoreography((p) => ({
              ...p,
              shockDimNonce: p.shockDimNonce + 1,
              ongoingPulse: projCompleted.targetId
                ? {
                    nonce: allocTriggerNonce(),
                    instanceId: projCompleted.targetId,
                    isIntl,
                  }
                : p.ongoingPulse,
            }));
            if (projCompleted.targetId) {
              fireCardActivation(ctx, {
                zone: 'player_ongoing',
                targetId: projCompleted.targetId,
                pos: [srcPos[0], 0.045, srcPos[2]],
                tone: isIntl ? 'prussian' : 'gold',
                intensity: 1.38,
                durationMs: reducedMotion ? 340 : 780,
              });
            }
            for (const ePos of enemyTargetPositions) {
              ctx.emitConduit(srcPos, ePos, positiveTone[0], positiveTone[1], 320, 'golden_surge');
            }
            if (hqDamage > 0) {
              ctx.emitConduit(
                srcPos,
                ANCHOR_POSITIONS.enemyHqBeam,
                positiveTone[0],
                positiveTone[1],
                340,
                'golden_surge',
              );
            }
            for (const sc of statChanges) {
              if ((sc.amount ?? 0) > 0) {
                ctx.emitConduit(
                  srcPos,
                  STATUE_LAYOUT[sc.stat!].anchorPos,
                  positiveTone[0],
                  positiveTone[1],
                  300,
                  'card_link',
                );
              }
            }
          },
          onImpact: (ctx) => {
            ctx.triggerHitstop(68);
            ctx.triggerShake(0.16, 200, 1.55);
            audioDirector.playProjectComplete();
            ctx.updateChoreography((p) => ({
              ...p,
              dustBurst: {
                nonce: allocTriggerNonce(),
                pos: srcPos,
                mode: isIntl ? 'prussian_ink' : 'paper_dust',
                inkWave: true,
              },
            }));
            ctx.emitFloatingNumber(
              [srcPos[0], srcPos[1] + 0.96, srcPos[2]],
              payoffBanner,
              isIntl ? 'intl' : 'stat_gain',
            );
            for (const dmgEv of groupDamagedEnemies) {
              const ePos = resolvePos(dmgEv.target);
              const isIncap = Boolean(dmgEv.targetId && groupIncaps.has(dmgEv.targetId));
              const isKilled = Boolean(dmgEv.targetId && groupKilledIds.has(dmgEv.targetId));
              ctx.emitFloatingNumber(
                [ePos[0], ePos[1] + 0.85, ePos[2]],
                isKilled
                  ? lang === 'en'
                    ? 'Purged'
                    : '肃清'
                  : isIncap
                    ? lang === 'en'
                      ? 'Incapacitated'
                      : '失能'
                    : formatMinionDmg(dmgEv.amount ?? 0, lang),
                'damage',
              );
            }
            accrueHqDamage(ctx, hqDamage);
            fireParticleBursts(ctx, [
              ...enemyTargetPositions.map((pos) => ({ kind: 'hit' as const, pos, intensity: 1.2 })),
              ...(hqDamage > 0
                ? [{ kind: 'hit' as const, pos: ANCHOR_POSITIONS.enemyHqBeam, intensity: 1.4 }]
                : []),
            ]);
            if (statChanges.length > 0) {
              fireMultiStatuePulses(
                ctx,
                statChanges.map((sc) => ({
                  stat: sc.stat!,
                  delta: sc.amount ?? 0,
                  afterValue: simStats[sc.stat!],
                })),
              );
              for (const sc of statChanges) {
                ctx.emitFloatingNumber(
                  STATUE_LAYOUT[sc.stat!].floatPos,
                  signed(sc.amount ?? 0),
                  (sc.amount ?? 0) < 0 ? 'stat_loss' : isIntl ? 'intl' : 'stat_gain',
                );
              }
            }
          },
          applyToPresented: (prev, truth) => {
            let next = syncOngoingFromTruth(prev, truth, projCompleted.targetId);
            for (const dmgEv of groupDamagedEnemies) {
              next =
                dmgEv.targetId && groupIncaps.has(dmgEv.targetId)
                  ? incapacitateMinion(next, dmgEv.targetId)
                  : patchMinionHp(next, 'enemy', dmgEv.targetId, -(dmgEv.amount ?? 0));
            }
            for (const incapId of groupIncaps) {
              if (incapId) next = incapacitateMinion(next, incapId);
            }
            return applyBossPowerForBeat(next, -hqDamage);
          },
        });

        const removedProjectEv = projCompleted.targetId
          ? group.find(
              (e) =>
                e.type === 'REGIME_REMOVED' &&
                e.detail === 'project_completed' &&
                e.targetId === projCompleted.targetId,
            )
          : undefined;
        if (removedProjectEv && projCompleted.targetId) {
          const ongoingSnapshot =
            simStateForPos.playerOngoing.find((o) => o.instanceId === projCompleted.targetId) ??
            preState.playerOngoing.find((o) => o.instanceId === projCompleted.targetId);
          const vanishCardId = (removedProjectEv.cardId ??
            projCompleted.cardId ??
            ongoingSnapshot?.cardId) as CatalogCardId | undefined;
          const vanishSlotIndex =
            removedProjectEv.target?.slotIndex ??
            projCompleted.target?.slotIndex ??
            ongoingSnapshot?.slotIndex ??
            0;
          const vanishInstanceId = projCompleted.targetId;
          if (vanishCardId && vanishCardId !== ('ar2_corralito_gate' as string)) {
            beats.push({
              id: nextId('project_vanish'),
              kind: 'PROJECT_VANISH',
              durationMs: reducedMotion ? 240 : 480,
              impactRatio: 0.14,
              tightBufferMs: 70,
              cameraHint: 'action_demo',
              affectedZones: ['player_board'],
              onImpact: (ctx) => {
                const timing = ctx.getBeatTiming();
                const vanishNonce = allocTriggerNonce();
                audioDirector.playPaperSlide(false);
                ctx.updateChoreography((p) => ({
                  ...p,
                  ongoingVanish: {
                    nonce: vanishNonce,
                    instanceId: vanishInstanceId,
                    cardId: vanishCardId,
                    slotIndex: vanishSlotIndex,
                    isIntl,
                    durationMs: Math.max(
                      120,
                      Math.round(timing.durationMs * (1 - timing.impactRatio)),
                    ),
                  },
                }));
              },
              applyToPresented: (prev) => removePersistent(prev, vanishInstanceId),
            });
          }
        }

        emitEnemyDeathCloseUpBeats(groupKilledEnemies);
        emitHqBeamBeat('project_boss_up', srcPos, hqPressure);
        groupPurgedCurses.forEach((cEv, idx) => {
          if (cEv.cardId) showCurse(cEv.cardId, 'cleanse', [], idx);
        });
        for (const ov of groupOverkills) {
          emitOverkillSplashBeat(resolvePos(ov.source), ov.amount ?? 0);
        }
        if (groupBossShatter || groupOutcome) {
          deferOrEmitTerminal(groupBossShatter, srcPos, groupOutcome);
        }
        continue;
      }

      // C) Regular Ongoing / Project-Advance / Healing Institution turn-end pulse
      const onlyRaisesPressure =
        hqPressure > 0 &&
        hqDamage === 0 &&
        statChanges.length === 0 &&
        selfHeals.length === 0 &&
        !projAdvanced;
      if (!onlyRaisesPressure) beats.push({
        id: nextId('ongoing_tick'),
        kind: 'ONGOING_PULSE',
        durationMs: 460,
        impactRatio: 0.44,
        cameraHint: 'action_demo',
        affectedZones: getSettlementZonesAt(
          [srcPos],
          [
            ...(hqDamage > 0 ? (['enemy_hq'] as const) : []),
            ...(statChanges.length > 0 ? (['statues'] as const) : []),
          ],
        ),
        onStart: (ctx) => {
          const pulseId = projAdvanced?.targetId ?? trigEv.targetId ?? trigEv.source?.instanceId;
          const isMinionTick =
            trigEv.type === 'MINION_TRIGGERED' || trigEv.source?.kind === 'player_minion';
          if (pulseId) {
            if (!isMinionTick && (trigEv.type === 'ONGOING_TRIGGERED' || projAdvanced)) {
              ctx.updateChoreography((p) => ({
                ...p,
                ongoingPulse: {
                  nonce: allocTriggerNonce(),
                  instanceId: pulseId,
                  isIntl,
                },
              }));
            }
            fireCardActivation(ctx, {
              zone: isMinionTick ? 'player_minion' : 'player_ongoing',
              targetId: pulseId,
              pos: [srcPos[0], 0.045, srcPos[2]],
              tone: isIntl ? 'prussian' : isMinionTick ? 'emerald' : 'gold',
              intensity: projAdvanced ? 1.18 : 1.06,
              durationMs: reducedMotion ? 280 : 620,
            });
          }
          for (const sc of statChanges) {
            const s = sc.stat!;
            const isLoss = (sc.amount ?? 0) < 0;
            const tone = isLoss ? CONDUIT_CRIMSON : positiveTone;
            ctx.emitConduit(srcPos, STATUE_LAYOUT[s].anchorPos, tone[0], tone[1], 240, 'card_link');
          }
          if (hqDamage > 0) {
            ctx.emitConduit(
              srcPos,
              ANCHOR_POSITIONS.enemyHqBeam,
              positiveTone[0],
              positiveTone[1],
              240,
              'golden_surge',
            );
          }
        },
        onImpact: (ctx) => {
          audioDirector.playComboChime('tick');
          if (projAdvanced) {
            audioDirector.playProjectStep(srcPos[0]);
            const prog = projAdvanced.projectProgress ?? 1;
            const tgt = projAdvanced.projectTarget ?? 2;
            ctx.emitFloatingNumber(
              [srcPos[0], srcPos[1] + 0.88, srcPos[2]],
              lang === 'en' ? `Progress ${prog}/${tgt}` : `进度 ${prog}/${tgt}`,
              isIntl ? 'intl' : 'stat_gain',
            );
          }
          if (statChanges.length > 0) {
            fireMultiStatuePulses(
              ctx,
              statChanges.map((sc) => ({
                stat: sc.stat!,
                delta: sc.amount ?? 0,
                afterValue: simStats[sc.stat!],
              })),
            );
            for (const sc of statChanges) {
              audioDirector.playStatueTouch(sc.stat!, (sc.amount ?? 0) < 0);
              ctx.emitFloatingNumber(
                STATUE_LAYOUT[sc.stat!].floatPos,
                signed(sc.amount ?? 0),
                (sc.amount ?? 0) < 0 ? 'stat_loss' : isIntl ? 'intl' : 'stat_gain',
              );
            }
          }
          accrueHqDamage(ctx, hqDamage);
          if (hqDamage > 0) {
            fireParticleBursts(ctx, [
              { kind: 'hit', pos: ANCHOR_POSITIONS.enemyHqBeam, color: positiveTone[0] },
            ]);
          }
          for (const sh of selfHeals) {
            const amt = sh.amount ?? 0;
            ctx.updateChoreography((p) => ({
              ...p,
              shieldFortify: {
                nonce: allocTriggerNonce(),
                pos: srcPos,
                amount: amt,
              },
            }));
            ctx.emitFloatingNumber(
              [srcPos[0], srcPos[1] + 0.85, srcPos[2]],
              formatShieldDelta(amt, false, lang),
              'shield',
            );
          }
        },
        applyToPresented: (prev, truth) => {
          let next = projAdvanced ? syncOngoingFromTruth(prev, truth, projAdvanced.targetId) : prev;
          next = applyBossPowerForBeat(next, -hqDamage);
          for (const sh of selfHeals) {
            next = patchMinionHp(next, 'player', sh.targetId, sh.amount ?? 0);
          }
          return next;
        },
      });
      emitHqBeamBeat('ongoing_boss_up', srcPos, hqPressure);
      if (groupBossShatter || groupOutcome) {
        deferOrEmitTerminal(groupBossShatter, srcPos, groupOutcome);
      }
      continue;
    }

    // =========================================================================
    // SEQUENCE G2: NON-ATTACKING ENEMY SUPPORT / HEAL / SPAWN / ESCALATION / CURSE INFILTRATION
    // =========================================================================
    if (hasEnemySupport) {
      hadEnemyActionThisRun = true;
      const heals = group.filter((e) => e.type === 'ENEMY_HEALED');
      const spawns = group.filter((e) => e.type === 'MINION_SUMMONED' && e.target?.kind === 'enemy_minion');
      const escs = group.filter((e) => e.type === 'ENEMY_ESCALATED');
      const supCurses = group.filter((e) => e.type === 'CURSE_INJECTED');
      const bUps = group.filter((e) => e.type === 'BOSS_POWER_UP');
      const srcPos = resolvePos(group[0]?.source);

      for (const cEv of supCurses) emitCurseInjectBeat(cEv);

      for (const hEv of heals) {
        const hPos = resolvePos(hEv.target);
        const amt = hEv.amount ?? 0;
        if (amt <= 0) continue;
        beats.push({
          id: nextId('enemy_support_heal'),
          kind: 'CARD_TO_CARD_LINK',
          durationMs: 260,
          impactRatio: 0.45,
          tightBufferMs: 24,
          cameraHint: 'action_demo',
          affectedZones: getSettlementZonesAt([srcPos, hPos]),
          onStart: (ctx) => {
            ctx.emitConduit(srcPos, hPos, CONDUIT_CRIMSON[0], CONDUIT_GOLD[0], 200, 'card_link');
          },
          onImpact: (ctx) => {
            audioDirector.playFlipClick();
            ctx.emitFloatingNumber(
              [hPos[0], hPos[1] + 0.85, hPos[2]],
              lang === 'en' ? `HP +${amt}` : `稳固 +${amt}`,
              'boss_up',
            );
          },
          applyToPresented: (prev) => patchMinionHp(prev, 'enemy', hEv.targetId, amt),
        });
      }
      for (const spEv of spawns) {
        const spPos = resolvePos(spEv.target);
        beats.push({
          id: nextId('enemy_support_spawn'),
          kind: 'ENEMY_CARD_DROP_IN',
          durationMs: reducedMotion ? 180 : 280,
          impactRatio: 0.52,
          tightBufferMs: 24,
          cameraHint: 'action_demo',
          affectedZones: getSettlementZonesAt([srcPos, spPos]),
          onStart: (ctx) => {
            ctx.emitConduit(srcPos, spPos, CONDUIT_CRIMSON[0], '#2A1816', 210, 'attack_beam');
          },
          onImpact: (ctx) => {
            audioDirector.playCardDeploy('enemy');
            ctx.triggerShake(0.065, 90);
            ctx.updateChoreography((p) => ({
              ...p,
              dustBurst: { nonce: allocTriggerNonce(), pos: spPos, mode: 'dark_ink', dark: true },
            }));
          },
          applyToPresented: (prev, truth) =>
            upsertMinionFromTruth(prev, truth, 'enemy', spEv.targetId, spEv.cardId),
        });
      }
      for (const escEv of escs) {
        const escPos = resolvePos(escEv.target ?? escEv.source);
        const amt = escEv.amount ?? 4;
        beats.push({
          id: nextId('enemy_support_escalate'),
          kind: 'CARD_TO_CARD_LINK',
          durationMs: 240,
          impactRatio: 0.45,
          tightBufferMs: 22,
          cameraHint: 'action_demo',
          affectedZones: getSettlementZonesAt([escPos]),
          onImpact: (ctx) => {
            audioDirector.playFlipClick();
            ctx.emitFloatingNumber(
              [escPos[0], escPos[1] + 0.88, escPos[2]],
              lang === 'en' ? `Grows +${amt}` : `递增 +${amt}`,
              'boss_up',
            );
          },
          applyToPresented: (prev, truth) => growEnemyFromTruth(prev, truth, escEv.targetId, escEv.cardId),
        });
      }
      for (const buEv of bUps) {
        emitHqBeamBeat('enemy_support_boss_up', srcPos, buEv.amount ?? 0);
      }
      continue;
    }

    // =========================================================================
    // STANDALONE BOSS SHATTER (P <= 0)
    // =========================================================================
    if (standaloneBossShatter) {
      deferOrEmitTerminal(true);
      continue;
    }

    // =========================================================================
    // SEQUENCE A: TURN START -> STEP 5 STATUES -> STEP 6 ENEMY HQ CLOSEUP -> NEXT WAVE DROP-IN
    // =========================================================================
    if (hasEnemyDrop || group.some((e) => e.type === 'TURN_STARTED')) {
      // Flush Step 5 (我方3雕像) and Step 6 (敌方大本营特写: 先翻页钟后辉光管) strictly when transitioning into next turn!
      const isNextTurnTransition =
        group.some((e) => e.type === 'TURN_STARTED') || hadEnemyActionThisRun;
      if (isNextTurnTransition) flushTurnEndFinale();
      const bossSurge = group.find((e) => e.type === 'BOSS_POWER_UP');
      const dropEvs = group.filter((e) => e.type === 'ENEMY_CARD_DROP_IN');
      const shouldSweepLedger =
        isNextTurnTransition && !ledgerSwept && (preState.stagedPolicyCards?.length ?? 0) > 0;
      if (shouldSweepLedger) ledgerSwept = true;

      // Only play legacy boss_loom_surge when Enemy HQ close-up did NOT already showcase the score & wave transition
      if (!deferEnemyHqVisuals && bossSurge && (bossSurge.amount ?? 0) > 0) {
        const amt = bossSurge.amount ?? 0;
        beats.push({
          id: nextId('boss_loom_surge'),
          kind: 'BOSS_LOOM',
          durationMs: reducedMotion ? 340 : 540,
          impactRatio: 0.45,
          cameraHint: reducedMotion ? 'action_demo' : 'boss_loom',
          onStart: (ctx) => {
            ctx.updateChoreography((p) => ({
              ...p,
              bossLoomNonce: p.bossLoomNonce + 1,
            }));
          },
          onImpact: (ctx) => {
            audioDirector.playFlipClick();
            ctx.emitFloatingNumber(
              [ANCHOR_POSITIONS.enemyHq[0], 1.2, ANCHOR_POSITIONS.enemyHq[2]],
              signed(amt),
              'boss_up',
            );
          },
          applyToPresented: (prev, truth) => {
            const next = patchBossPower(prev, amt);
            next.subturn = truth.subturn;
            next.turnYearLabel = truth.turnYearLabel;
            next.turnHeadline = truth.turnHeadline;
            return next;
          },
        });
      }

      if (dropEvs.length > 0) {
        const isMultiWave = dropEvs.length >= 2;
        const pace = reducedMotion ? ENEMY_DEAL_REDUCED : ENEMY_DEAL;
        // His clock stands in the middle: each hand only reaches the places on its own side
        const isForLeftHand = (dropEv: GameEvent) => (dropEv.target?.slotIndex ?? 2) <= 1;
        let openMs = pace.leadMs + (dropEvs.length - 1) * pace.shotMs + pace.turnMs;

        const waveEntries = dropEvs.map((dropEv, waveIdx) => {
          const slotIndex = dropEv.target?.slotIndex ?? 2;
          const cardId = dropEv.cardId ?? 'em_fiscal_deficit';
          const targetPos = resolvePos(dropEv.target);
          const useLeftHand = isForLeftHand(dropEv);
          if (waveIdx > 0) openMs += useLeftHand === isForLeftHand(dropEvs[waveIdx - 1]) ? pace.sameHandMs : pace.otherHandMs;
          return {
            dropEv,
            waveIdx,
            isLastDrop: waveIdx === dropEvs.length - 1,
            cardId,
            slotIndex,
            targetPos,
            minion: truthState.enemyMinions.find((m) => m.instanceId === dropEv.targetId),
            // The one he takes first comes last: it may lie on the end of the next
            delayMs: pace.leadMs + (dropEvs.length - 1 - waveIdx) * pace.shotMs,
            openMs,
            useLeftHand,
          };
        });
        const waveTotalMs = openMs + pace.tailMs;

        const applyTurnStartMetadata = (base: GameState, truth: GameState): GameState => {
          base.subturn = truth.subturn;
          base.turnYearLabel = truth.turnYearLabel;
          base.turnHeadline = truth.turnHeadline;
          base.enemyNextAction = truth.enemyNextAction;
          base.nextEnemyWavePreview = truth.nextEnemyWavePreview;
          base.hand = visibleTruthHand(truth);
          base.stagedPolicyCards = [];
          base.turnPlayedActions = [];
          base.turnUndoablePlayIds = [];
          base.minionPlaysLeft = truth.minionPlaysLeft;
          base.policyPlaysLeft = truth.policyPlaysLeft;
          return base;
        };

        // One beat for the whole wave: the machine deals the cards in order, his hands follow it
        beats.push({
          id: nextId('enemy_drop_wave'),
          kind: 'ENEMY_CARD_DROP_IN',
          durationMs: waveTotalMs,
          impactRatio: Math.min(0.92, Math.max(0.1, waveEntries[0].openMs / waveTotalMs)),
          tightBufferMs: isMultiWave ? 60 : undefined,
          cameraHint: 'action_demo',
          affectedZones: reducedMotion ? ['enemy_cards'] : ['enemy_cards', 'dealer'],
          onStart: (ctx) => {
            const timing = ctx.getBeatTiming();
            const timeScale = waveTotalMs > 0 ? timing.durationMs / waveTotalMs : 1 / timing.speed;
            if (shouldSweepLedger) {
              audioDirector.playPaperSlide(false);
            }
            ctx.updateChoreography((p) => ({
              ...p,
              dustBurst: shouldSweepLedger
                ? {
                    nonce: allocTriggerNonce(),
                    pos: [PARCHMENT_LEDGER_BOUNDS.centerX, 0.1, PARCHMENT_LEDGER_BOUNDS.centerZ],
                    mode: 'paper_dust',
                  }
                : p.dustBurst,
              bossHandSlam: null,
              bossHandSlamWave: {
                nonce: allocTriggerNonce(),
                items: waveEntries.map((entry) => ({
                  cardId: entry.cardId,
                  instanceId: entry.dropEv.targetId,
                  minion: entry.minion,
                  targetPos: entry.targetPos,
                  slotIndex: entry.slotIndex,
                  delayMs: Math.round(entry.delayMs * timeScale),
                  openMs: Math.round(entry.openMs * timeScale),
                  turnMs: Math.round(pace.turnMs * timeScale),
                  useLeftHand: entry.useLeftHand,
                })),
              },
            }));
          },
          staggeredImpacts: waveEntries.map((entry) => ({
            offsetMs: entry.openMs,
            onImpact: (ctx) => {
              // A card dropped out of his fingers, nothing the table would feel
              if (reducedMotion) audioDirector.playCardDeploy('enemy');
              else audioDirector.playCardTurned(entry.targetPos[0]);
              if (entry.waveIdx === 0) audioDirector.playCardTheme(entry.cardId);
              ctx.updateChoreography((p) => ({
                ...p,
                dustBurst: {
                  nonce: allocTriggerNonce(),
                  pos: entry.targetPos,
                  mode: 'paper_dust',
                },
              }));
            },
            applyToPresented: (prev, truth) => {
              let next = upsertMinionFromTruth(
                prev,
                truth,
                'enemy',
                entry.dropEv.targetId,
                entry.dropEv.cardId,
              );
              if (entry.waveIdx === 0 && shouldSweepLedger) {
                next.stagedPolicyCards = [];
              }
              if (entry.isLastDrop) {
                for (const w of waveEntries) {
                  next = upsertMinionFromTruth(
                    next,
                    truth,
                    'enemy',
                    w.dropEv.targetId,
                    w.dropEv.cardId,
                  );
                }
                next = applyTurnStartMetadata(next, truth);
              }
              return next;
            },
          })),
          applyToPresented: (prev, truth) => {
            let next = shallowCloneState(prev);
            for (const w of waveEntries) {
              next = upsertMinionFromTruth(next, truth, 'enemy', w.dropEv.targetId, w.dropEv.cardId);
            }
            return applyTurnStartMetadata(next, truth);
          },
        });

        // Rotating 2s detailed spotlight close-up for EVERY dropped enemy card in order (1/N -> 2/N -> ... -> N/N)
        const totalDrops = waveEntries.length;
        waveEntries.forEach((entry) => {
          emitEnemySpotlightBeat({
            idPrefix: 'enemy_card_spotlight',
            cardId: entry.cardId,
            targetId: entry.dropEv.targetId,
            fallbackSlotIndex: entry.slotIndex,
            bossPowerSurge: entry.waveIdx === 0 ? bossSurge?.amount : undefined,
            yearLabel: truthState.turnYearLabel,
            source: 'turn_start',
            index: entry.waveIdx + 1,
            total: totalDrops,
            tightBufferMs: entry.waveIdx === 0 ? (reducedMotion ? 80 : 160) : 0,
          });
        });
      } else if (shouldSweepLedger) {
        // Turn started with zero new drops but staged policies need crisp archival sweep
        beats.push({
          id: nextId('ledger_sweep'),
          kind: 'CARD_TO_CARD_LINK',
          durationMs: 200,
          impactRatio: 0.45,
          tightBufferMs: 20,
          cameraHint: 'action_demo',
          onStart: () => {
            audioDirector.playPaperSlide(false);
          },
          onImpact: (ctx) => {
            ctx.updateChoreography((p) => ({
              ...p,
              dustBurst: {
                nonce: allocTriggerNonce(),
                pos: [PARCHMENT_LEDGER_BOUNDS.centerX, 0.1, PARCHMENT_LEDGER_BOUNDS.centerZ],
                mode: 'paper_dust',
              },
            }));
          },
          applyToPresented: (prev, truth) => {
            const next = shallowCloneState(prev);
            next.stagedPolicyCards = [];
            next.hand = visibleTruthHand(truth);
            next.subturn = truth.subturn;
            next.minionPlaysLeft = truth.minionPlaysLeft;
            next.policyPlaysLeft = truth.policyPlaysLeft;
            return next;
          },
        });
      }
      continue;
    }

    // =========================================================================
    // OUTCOME REVEAL
    // =========================================================================
    if (hasOutcome) {
      const outEv = group.find((e) => e.type === 'OUTCOME_REACHED')!;
      emitOutcomeRevealBeat(outEv, group.some((e) => e.type === 'BOSS_SHATTERED'));
      continue;
    }

    // =========================================================================
    // FALLBACK: CURSE RETAIN PENALTY / LOOSE BOSS POWER UP / LOOSE STAT CHANGE
    // =========================================================================
    const looseCursePen = group.find((e) => e.type === 'CURSE_RETAIN_PENALTY');
    const looseStats = group.filter((e) => e.type === 'STAT_CHANGE' && e.stat && e.amount);
    const looseBossUp = group.find((e) => e.type === 'BOSS_POWER_UP');
    const looseCurses = group.filter((e) => e.type === 'CURSE_INJECTED');

    if (looseCursePen?.cardId) {
      hadEnemyActionThisRun = true;
      showCurse(looseCursePen.cardId,'retain',group);
    }
    for (const cEv of looseCurses) {
      hadEnemyActionThisRun = true;
      emitCurseInjectBeat(cEv);
    }
    if (looseStats.length > 0) {
      for (const sc of looseStats) {
        statLosses[sc.stat!] += Math.min(0, sc.amount ?? 0);
      }
      emitStatueFeedbackBeat({
        idPrefix: 'misc_stat_touch',
        changes: looseStats.map((sc) => ({
          stat: sc.stat!,
          amount: sc.amount ?? 0,
          sourcePos: resolvePos(sc.source),
        })),
        positiveTone: CONDUIT_GOLD,
        isIntl: false,
        showFloating: false,
      });
    }
    if (looseBossUp?.amount) {
      if (looseBossUp.phase === 'enemy_minion_attack') hadEnemyActionThisRun = true;
      emitHqBeamBeat(
        'misc_boss_up',
        looseBossUp.source?.kind === 'enemy_minion'
          ? resolvePos(looseBossUp.source)
          : ANCHOR_POSITIONS.defaultHandOrigin,
        looseBossUp.amount,
      );
    }
  }

  // Statues and the enemy HQ always settle, even when no next turn follows
  groupMarks.push({ from: beats.length, phase: PHASE.OUTCOME });
  flushTurnEndFinale();
  if (pendingBossShatter) {
    emitBossShatterBeat(pendingBossShatterOrigin);
  }
  if (pendingOutcomeEv) {
    emitOutcomeRevealBeat(pendingOutcomeEv, pendingBossShatter);
  }

  const orderedBeats = isTurnSequence ? orderSettlementBeats(beats, groupMarks, phaseByBeatId) : beats;

  // Only a very long settlement gets squeezed, and never the close-ups the player has to read
  const compressible = orderedBeats.filter((b) => !UNCOMPRESSED_KINDS.has(b.kind));
  const rawTotal = compressible.reduce((acc, b) => acc + b.durationMs, 0);
  if (rawTotal > SETTLEMENT_SOFT_CAP_MS) {
    const scale = Math.max(0.84, SETTLEMENT_SOFT_CAP_MS / rawTotal);
    for (const b of compressible) {
      b.durationMs = Math.max(Math.min(b.durationMs, 150), Math.round(b.durationMs * scale));
    }
  }

  return {
    beats: orderedBeats,
    initialPresented,
    isTurnSequence,
    hasTurnStarted,
  };
}
