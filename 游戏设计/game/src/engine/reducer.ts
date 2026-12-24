import {
  ALL_PLAYER_DECK_CARDS,
  getStageConfig,
  hasNextStage,
  isRandomMode,
} from './argentinaCampaign';
import {
  CARD_CATALOG,
  CORRALITO_GATE_TOKEN,
  getCardDef,
  getEnemyRoleShortLabel,
  isMinionPlayCard,
  isOngoingCard,
  isPolicyPlayCard,
} from './cards';
import {
  getCountryMapper,
  applyAPDelta,
  createInitialMacroState,
  round1,
  syncMacroWithStats,
} from './macroModels';
import type {
  APMacroModelState,
  APPreviewProjection,
  BilingualText,
  CameraCueKind,
  CardDef,
  CardId,
  CardInstance,
  CarryOverPreview,
  CatalogCardId,
  CountryId,
  CurseCardId,
  EnemyMinionCardId,
  EnemyMinionIntent,
  EnemyNextActionPreview,
  EnemyRegimeCardId,
  EnemyRole,
  EnemyWavePreviewItem,
  EventBeatPhase,
  EventEntityRef,
  GameAction,
  GameEvent,
  GameEventType,
  GameMode,
  GameState,
  GuardStat,
  HistorySnapshot,
  KillVariant,
  MinionInstance,
  OngoingInstance,
  PlayTargetSelection,
  PlayValidation,
  StageNumber,
  StagedPolicyCard,
  StatKey,
  Stats,
  SubturnNumber,
  TransitionChoice,
  TurnPlayedActionRecord,
} from './types';

export const MAX_MINION_SLOTS = 5;
export const MAX_ONGOING_SLOTS = 5;
export const MAX_PLAYER_BOARD_SLOTS = 5;
export const HAND_LIMIT = 10;
const DEAL_SIZE = 5;
const STAT_KEYS: StatKey[] = ['CT', 'FS', 'RO'];

// High-entropy bit mixer (Murmur3 finalizer) so adjacent seeds diverge completely
let randomSeedNonce = 0;

function mixSeed(seed: number): number {
  let h = seed >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

function generateFreshSeed(): number {
  randomSeedNonce = (randomSeedNonce + 1) >>> 0;
  let entropy = ((Date.now() & 0xffffffff) ^ Math.imul(randomSeedNonce, 0x9e3779b1)) >>> 0;
  const cryptoObj = globalThis.crypto;
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    const buf = new Uint32Array(1);
    cryptoObj.getRandomValues(buf);
    entropy = (entropy ^ buf[0]) >>> 0;
  } else {
    entropy = (entropy ^ ((Math.random() * 0x100000000) >>> 0)) >>> 0;
  }
  return mixSeed(entropy || 0x1a2b3c4d);
}

// Deterministic LCG RNG for Random / Free Mode deck shuffling
function nextRandom(seed: number): { value: number; nextSeed: number } {
  const nextSeed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return { value: nextSeed / 4294967296, nextSeed };
}

function shuffleDeterministic<T>(items: T[], seed: number): { items: T[]; nextSeed: number } {
  const arr = [...items];
  let currentSeed = seed >>> 0;
  for (let i = arr.length - 1; i > 0; i--) {
    const r = nextRandom(currentSeed);
    currentSeed = r.nextSeed;
    const j = Math.floor(r.value * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return { items: arr, nextSeed: currentSeed };
}

const RANDOM_ENEMY_SPAWNERS: ReadonlySet<EnemyMinionCardId> = new Set([
  'em_contagion_core',
  'em_shadow_mint',
  'em_debt_spiral_core',
]);

const RANDOM_ENEMY_CORE_BY_STAGE: Record<StageNumber, readonly EnemyMinionCardId[]> = {
  1: [
    'em_fiscal_deficit',
    'em_wage_price_spiral',
    'em_parallel_dollar',
    'em_shadow_mint',
    'em_sovereign_debt',
    'em_bank_run_mob',
  ],
  2: [
    'em_sovereign_debt',
    'em_bank_run_mob',
    'em_flight_wave',
    'em_contagion_core',
    'em_fiscal_deficit',
    'em_wage_price_spiral',
  ],
  3: [
    'em_parallel_dollar',
    'em_debt_spiral_core',
    'em_credit_crunch',
    'em_supply_bottleneck',
    'em_fiscal_deficit',
    'em_flight_wave',
  ],
  4: [
    'em_capital_strike',
    'em_debt_spiral_core',
    'em_supply_bottleneck',
    'em_speculative_attack',
    'em_vulture_fund',
    'em_flight_wave',
  ],
};

const RANDOM_ENEMY_SUPPORT_BY_STAGE: Record<StageNumber, readonly EnemyMinionCardId[]> = {
  1: [
    'em_credit_downgrade',
    'em_panic_rumor',
    'em_vulture_fund',
    'em_speculative_attack',
    'em_flight_wave',
    'em_contagion_core',
  ],
  2: [
    'em_speculative_attack',
    'em_vulture_fund',
    'em_credit_downgrade',
    'em_panic_rumor',
    'em_parallel_dollar',
    'em_shadow_mint',
  ],
  3: [
    'em_vulture_fund',
    'em_margin_call',
    'em_policy_gridlock',
    'em_panic_rumor',
    'em_credit_downgrade',
    'em_shadow_mint',
  ],
  4: [
    'em_policy_gridlock',
    'em_margin_call',
    'em_credit_crunch',
    'em_vulture_fund',
    'em_speculative_attack',
    'em_credit_downgrade',
  ],
};

const ALL_RANDOM_ENEMIES: readonly EnemyMinionCardId[] = [
  'em_sovereign_debt',
  'em_wage_price_spiral',
  'em_fiscal_deficit',
  'em_bank_run_mob',
  'em_parallel_dollar',
  'em_flight_wave',
  'em_credit_downgrade',
  'em_panic_rumor',
  'em_speculative_attack',
  'em_vulture_fund',
  'em_contagion_core',
  'em_shadow_mint',
];

function generateRandomEnemyWaves(
  stage: StageNumber,
  turnCount: number,
  seed: number,
): { waves: EnemyMinionCardId[][]; nextSeed: number } {
  let curSeed = mixSeed(seed);
  const corePool = shuffleDeterministic([...RANDOM_ENEMY_CORE_BY_STAGE[stage]], curSeed);
  curSeed = corePool.nextSeed;
  const supportPool = shuffleDeterministic([...RANDOM_ENEMY_SUPPORT_BY_STAGE[stage]], curSeed);
  curSeed = supportPool.nextSeed;

  const waves: EnemyMinionCardId[][] = [];
  let prevKey = '';

  for (let t = 0; t < turnCount; t++) {
    const isFinal = t === turnCount - 1;
    const waveSize = isFinal ? 3 : 2;
    let bestWave: EnemyMinionCardId[] = [];

    for (let attempt = 0; attempt < 6; attempt++) {
      const wave: EnemyMinionCardId[] = [];
      let spawnerCount = 0;

      const pickUnique = (candidates: readonly EnemyMinionCardId[]): EnemyMinionCardId | null => {
        const shuffled = shuffleDeterministic([...candidates], curSeed);
        curSeed = shuffled.nextSeed;
        for (const id of shuffled.items) {
          if (wave.includes(id)) continue;
          if (RANDOM_ENEMY_SPAWNERS.has(id) && spawnerCount >= 1) continue;
          return id;
        }
        return null;
      };

      // Anchor slot: core pressure threat
      const anchor = pickUnique(t === 0 ? corePool.items : ALL_RANDOM_ENEMIES);
      if (anchor) {
        wave.push(anchor);
        if (RANDOM_ENEMY_SPAWNERS.has(anchor)) spawnerCount += 1;
      }

      // Secondary slot: prefer support/disruptor on early turns for tactical variety
      while (wave.length < waveSize) {
        const pool =
          wave.length === 1 && !isFinal ? supportPool.items : ALL_RANDOM_ENEMIES;
        const nextId = pickUnique(pool) ?? pickUnique(ALL_RANDOM_ENEMIES);
        if (!nextId) break;
        wave.push(nextId);
        if (RANDOM_ENEMY_SPAWNERS.has(nextId)) spawnerCount += 1;
      }

      const key = [...wave].sort().join(',');
      bestWave = wave;
      if (key !== prevKey) {
        prevKey = key;
        break;
      }
    }

    waves.push(bestWave);
  }

  return { waves, nextSeed: curSeed };
}

function isScriptedHandMode(mode: GameMode): boolean {
  return mode === 'historical' || mode === 'tutorial';
}

type TurnBaseSnapshot = Omit<GameState, 'turnBaseSnapshot'>;

function cloneCoreState(state: TurnBaseSnapshot): TurnBaseSnapshot {
  return {
    ...state,
    stats: { ...state.stats },
    turnStartStats: { ...state.turnStartStats },
    turnPlayerStatCons: { ...state.turnPlayerStatCons },
    turnPlayerStatGains: { ...state.turnPlayerStatGains },
    stagedPolicyCards: state.stagedPolicyCards.map((s) => ({
      ...s,
      targets: s.targets ? { ...s.targets } : undefined,
      statDeltas: s.statDeltas ? { ...s.statDeltas } : undefined,
    })),
    turnPlayedActions: state.turnPlayedActions.map((a) => ({
      ...a,
      targets: a.targets ? { ...a.targets } : undefined,
    })),
    turnUndoablePlayIds: [...state.turnUndoablePlayIds],
    turnDeal: state.turnDeal
      ? { uids: [...state.turnDeal.uids], overflow: state.turnDeal.overflow.map((c) => ({ ...c })) }
      : undefined,
    turnDiscards: state.turnDiscards ? state.turnDiscards.map((d) => ({ ...d })) : undefined,
    turnWards: state.turnWards ? { ...state.turnWards } : undefined,
    boss: { ...state.boss },
    hand: state.hand.map((c) => ({ ...c })),
    drawPile: [...state.drawPile],
    discardPile: [...state.discardPile],
    exhaustPile: [...state.exhaustPile],
    playerMinions: state.playerMinions.map((m) => ({ ...m, tags: [...m.tags] })),
    enemyMinions: state.enemyMinions.map((m) => ({ ...m, tags: [...m.tags] })),
    playerOngoing: state.playerOngoing.map((o) => ({
      ...o,
      tags: [...o.tags],
      forbidTags: [...o.forbidTags],
      grantsCurseImmunity: o.grantsCurseImmunity ? [...o.grantsCurseImmunity] : undefined,
    })),
    enemyOngoing: state.enemyOngoing.map((o) => ({
      ...o,
      tags: [...o.tags],
      forbidTags: [...o.forbidTags],
    })),
    completedProjectTags: state.completedProjectTags ? [...state.completedProjectTags] : [],
    completedProjectIds: state.completedProjectIds ? [...state.completedProjectIds] : [],
    macro: {
      ...state.macro,
      tAccount: { ...state.macro.tAccount },
    },
    historyTrace: state.historyTrace.map((h) => ({ ...h, stats: { ...h.stats } })),
    lastEvents: [],
    nextEnemyWavePreview: (state.nextEnemyWavePreview ?? []).map((w) => ({ ...w })),
    enemyNextAction: state.enemyNextAction,
    randomEnemyWaves: state.randomEnemyWaves
      ? state.randomEnemyWaves.map((w) => [...w])
      : undefined,
  };
}

function makeTurnBaseSnapshot(state: GameState): TurnBaseSnapshot {
  const { turnBaseSnapshot: _ignored, ...rest } = state;
  return cloneCoreState(rest);
}

function cloneState(state: GameState): GameState {
  const { turnBaseSnapshot, ...rest } = state;
  return {
    ...cloneCoreState(rest),
    turnBaseSnapshot,
  };
}

function nextUid(state: GameState, prefix: string): string {
  state.uidCounter += 1;
  return `${prefix}_${state.uidCounter}`;
}

function nextEventGroup(state: GameState): number {
  state.eventGroupSeq += 1;
  return state.eventGroupSeq;
}

function emitEvent(
  state: GameState,
  type: GameEventType,
  payload: Omit<GameEvent, 'seq' | 'type'> = {},
): void {
  state.eventSeq += 1;
  state.lastEvents.push({
    seq: state.eventSeq,
    type,
    ...payload,
  });
}

function firstOpenSlot(occupied: number[], maxSlots: number): number {
  for (let i = 0; i < maxSlots; i++) {
    if (!occupied.includes(i)) return i;
  }
  return -1;
}

function getOccupiedPlayerSlots(state: GameState): number[] {
  return [
    ...state.playerMinions.map((m) => m.slotIndex),
    ...state.playerOngoing.map((o) => o.slotIndex),
  ];
}

function getPlayerPersistentCount(state: GameState): number {
  return state.playerMinions.length + state.playerOngoing.length;
}

export function getPlayerPolicyDamageBonus(state: GameState): number {
  return (
    state.playerOngoing.reduce((acc, o) => acc + (o.policyDamageBonus ?? 0), 0) +
    (state.turnWards?.tempPolicyDmgBonus ?? 0)
  );
}

function hasHalvedShieldGains(state: GameState): boolean {
  return state.enemyOngoing.some((o) => Boolean(o.halvesShieldGains));
}

function scaleShieldGain(state: GameState, rawAmount: number): number {
  if (rawAmount <= 0) return 0;
  return hasHalvedShieldGains(state) ? Math.floor(rawAmount / 2) : rawAmount;
}

function computeEffectiveCardCost(state: GameState, card: CardDef): Partial<Stats> {
  const effective: Partial<Stats> = {};
  const roTax = state.enemyOngoing.reduce((acc, o) => acc + (o.roCostIncrease ?? 0), 0);
  const halvePolicy =
    Boolean(state.turnWards?.nextPolicyHalfCost) &&
    isPolicyPlayCard(card) &&
    card.category !== 'curse';

  for (const k of STAT_KEYS) {
    let c = card.cost[k] ?? 0;
    if (c <= 0) continue;
    if (k === 'RO' && roTax > 0) c += roTax;
    if (halvePolicy) c = Math.ceil(c / 2);
    effective[k] = c;
  }
  return effective;
}

export function isEnemyMinionActive(m: MinionInstance): boolean {
  return !m.incapacitated && m.hp > 0;
}

export function hasEnemyTaunt(state: GameState): boolean {
  return state.enemyMinions.some((m) => isEnemyMinionActive(m) && Boolean(m.tauntBoss));
}

export function getActiveForbidMap(state: GameState): Map<string, CatalogCardId> {
  const map = new Map<string, CatalogCardId>();
  for (const o of [...state.playerOngoing, ...state.enemyOngoing]) {
    for (const tag of o.forbidTags) {
      if (!map.has(tag)) map.set(tag, o.cardId);
    }
  }
  return map;
}

export function getBossDamageMultiplier(state: GameState): number {
  return state.playerMinions.reduce((acc, m) => acc * (m.dmgMultiplier ?? 1), 1);
}

/**
 * In Enemy-Dealer campaigns (non-tutorial), Enemy HQ deploys concrete enemy cards
 * instead of dealing passive flat damage directly. In TrainingGround (tutorial),
 * simplified direct Crisis Pressure damage remains active.
 */
export function getEffectiveBossDamage(state: GameState, bossPowerOverride?: number): number {
  if (state.mode !== 'tutorial') return 0;
  const p = bossPowerOverride ?? state.boss.power;
  return Math.round(state.boss.baseFactor * p * getBossDamageMultiplier(state));
}

function isCurseCardId(cardId: CatalogCardId): cardId is CurseCardId {
  return CARD_CATALOG[cardId].category === 'curse';
}

function hasCurseImmunity(state: GameState, curseId: CurseCardId): boolean {
  return state.playerOngoing.some((o) => o.grantsCurseImmunity?.includes(curseId));
}

function isEnemyCurseBlocked(state: GameState): boolean {
  return state.playerOngoing.some((o) => Boolean(o.blocksCurseInjections));
}

function isEnemyCurseBlockedFor(state: GameState, enemyCardId: CardId): boolean {
  if (isEnemyCurseBlocked(state)) return true;
  if (
    enemyCardId === 'em_credit_crunch' &&
    state.playerMinions.some((m) => m.cardId === 'intl_sweden_securum' && m.hp > 0)
  ) {
    return true;
  }
  return false;
}

function isPierceHalved(state: GameState): boolean {
  return Boolean(
    state.turnWards?.halvePierce ||
      state.playerOngoing.some((o) => Boolean(o.halvesPierceDamage)),
  );
}

/**
 * Synchronizes derived board flags:
 * - Active `em_credit_downgrade` booster aura (+3 dmg / +5 for debt enemies) on all other active enemies
 * - `ar1_austral_plan` project stall flag while `ar1_bcra_nationalize` is active
 * - Global project stall while `em_capital_strike` (Factory Freeze) is active
 */
function syncBoardDerivedFlags(state: GameState): void {
  const activeBoosters = state.enemyMinions.filter(
    (m) =>
      isEnemyMinionActive(m) &&
      m.cardId !== 'ar2_corralito_gate' &&
      Boolean(getCardDef(m.cardId).minionSpec?.auraDamageBonus) &&
      m.tags.includes('booster'),
  );

  for (const em of state.enemyMinions) {
    if (!isEnemyMinionActive(em)) {
      em.auraBuffBonus = 0;
      continue;
    }
    let bonus = 0;
    for (const booster of activeBoosters) {
      if (booster.instanceId === em.instanceId) continue;
      if (booster.cardId === 'ar2_corralito_gate') continue;
      const spec = getCardDef(booster.cardId).minionSpec;
      if (!spec) continue;
      bonus += em.tags.includes('debt')
        ? (spec.auraDebtDamageBonus ?? spec.auraDamageBonus ?? 0)
        : (spec.auraDamageBonus ?? 0);
    }
    em.auraBuffBonus = bonus;
  }

  const hasTakeover = state.playerOngoing.some((o) => o.cardId === 'ar1_bcra_nationalize');
  const enemyStallsProjects = state.enemyMinions.some(
    (m) =>
      isEnemyMinionActive(m) &&
      m.cardId !== 'ar2_corralito_gate' &&
      Boolean(getCardDef(m.cardId).minionSpec?.stallsAllProjects),
  );
  for (const o of state.playerOngoing) {
    if (o.projectTarget && !o.projectCompleted) {
      o.projectStalled =
        enemyStallsProjects || (o.cardId === 'ar1_austral_plan' && hasTakeover);
    }
  }
}

/** A stage has one turn for each turning point of its history */
export const turnsInStage = (
  state: Pick<GameState, 'stage' | 'country'> & { mode?: GameMode },
): number => getStageConfig(state.stage, state.country, state.mode).subturns.length;

export const isLastTurn = (
  state: Pick<GameState, 'stage' | 'country' | 'subturn'> & { mode?: GameMode },
): boolean => state.subturn >= turnsInStage(state);

function getSubturnWaveIds(
  script: {
    subturn?: number;
    spawnEnemyId: EnemyMinionCardId;
    spawnEnemyIds?: EnemyMinionCardId[];
  },
  state?: Pick<GameState, 'mode' | 'randomEnemyWaves'>,
): EnemyMinionCardId[] {
  if (
    state &&
    isRandomMode(state.mode) &&
    state.randomEnemyWaves &&
    script.subturn !== undefined
  ) {
    const wave = state.randomEnemyWaves[script.subturn - 1];
    if (wave && wave.length > 0) return wave;
  }
  if (script.spawnEnemyIds && script.spawnEnemyIds.length > 0) {
    return script.spawnEnemyIds;
  }
  return [script.spawnEnemyId];
}

function buildNextEnemyWavePreview(state: GameState): EnemyWavePreviewItem[] {
  const cfg = getStageConfig(state.stage, state.country, state.mode);
  const nextScript = cfg.subturns.find((turn) => turn.subturn === state.subturn + 1);
  if (!nextScript) return [];

  return getSubturnWaveIds(nextScript, state).map((cardId) => {
    const def = getCardDef(cardId);
    const role = def.enemyRole ?? def.minionSpec?.enemyRole ?? 'striker';
    return {
      cardId,
      name: def.name,
      enemyRole: role,
      roleBadge: getEnemyRoleShortLabel(role, def.minionSpec?.tauntBoss),
      hp: def.minionSpec?.hp ?? 10,
      tauntBoss: Boolean(def.minionSpec?.tauntBoss),
      effectSummary: def.effectSummary,
      nextSubturn: nextScript.subturn,
      yearLabel: nextScript.yearLabel,
    };
  });
}

function computeEffectiveEnemyHitDamage(
  state: GameState,
  em: MinionInstance,
  baseAmount: number,
  pierceShield: boolean,
): number {
  let dmg = baseAmount + (em.escalatedBonus ?? 0) + (em.auraBuffBonus ?? 0);
  if (pierceShield && isPierceHalved(state)) {
    dmg = Math.floor(dmg / 2);
  }
  if (em.cardId === 'em_bank_run_mob' && state.turnWards?.halveBankRun) {
    dmg = Math.floor(dmg / 2);
  }
  return Math.max(0, dmg);
}

/**
 * Computes the Enemy's Next Action & End-of-Turn Attack Preview
 * for rendering on the board, HUD wave preview, and Crisis Control meter.
 */
export function computeEnemyNextAction(state: GameState): EnemyNextActionPreview {
  const cfg = getStageConfig(state.stage, state.country, state.mode);

  // Run the real combat sequence on a clone, stopping before resolution and
  // the next deal. This keeps curses, projects, guards, retaliation & enemy waves in sync.
  const projected = applyEndTurn(state, true);
  const events = projected === state ? [] : projected.lastEvents;
  const netDamage: Stats = { CT: 0, FS: 0, RO: 0 };
  for (const stat of STAT_KEYS) {
    netDamage[stat] = Math.max(0, state.stats[stat] - projected.stats[stat]);
  }
  const bossRawDmg = events.find((e) => e.type === 'BOSS_ATTACK')?.amount ?? 0;
  const bossNetDmg =
    events.find((e) => e.phase === 'boss_attack' && e.type === 'HQ_HIT')?.amount ?? 0;

  const activeMinionIntents: EnemyMinionIntent[] = [];
  const enemySorted = state.enemyMinions
    .filter(isEnemyMinionActive)
    .sort((a, b) => a.slotIndex - b.slotIndex);
  for (const em of enemySorted) {
    if (em.cardId === 'ar2_corralito_gate') continue;
    const def = getCardDef(em.cardId);
    const te = def.minionSpec?.turnEnd;
    const isPierceCard = Boolean(em.pierceShield || def.minionSpec?.pierceShield);
    const damageHits = te?.damagePlayerStat
      ? te.damagePlayerStat.map((h) => {
          const hitPierce = Boolean(h.pierceShield || isPierceCard);
          return {
            stat: h.stat,
            amount: computeEffectiveEnemyHitDamage(state, em, h.amount, hitPierce),
            pierceShield: hitPierce || undefined,
          };
        })
      : [];
    const bossPowerGain = te?.bossPowerDelta && te.bossPowerDelta > 0 ? te.bossPowerDelta : 0;

    activeMinionIntents.push({
      instanceId: em.instanceId,
      cardId: em.cardId as EnemyMinionCardId,
      slotIndex: em.slotIndex,
      name: em.name,
      hp: em.hp,
      enemyRole: em.enemyRole ?? def.enemyRole,
      roleBadge: getEnemyRoleShortLabel(em.enemyRole ?? def.enemyRole, em.tauntBoss || def.minionSpec?.tauntBoss),
      pierceShield: isPierceCard || undefined,
      escalatedBonus: em.escalatedBonus,
      auraBuffBonus: em.auraBuffBonus,
      injectCurseId: !isEnemyCurseBlockedFor(state, em.cardId) ? te?.injectCurseId : undefined,
      healOtherEnemies: te?.healOtherEnemies,
      spawnEnemyId: te?.spawnEnemyId,
      damageHits,
      bossPowerGain,
    });
  }

  // Next subturn wave preview (empty on the stage's last turn)
  const nextEnemyWave = buildNextEnemyWavePreview(state);
  let upcomingDropCard: EnemyNextActionPreview['upcomingDropCard'] = null;
  const nextScript = cfg.subturns.find((turn) => turn.subturn === state.subturn + 1);
  if (nextScript) {
    const leadId = getSubturnWaveIds(nextScript, state)[0];
    const nextDef = getCardDef(leadId);
    upcomingDropCard = {
      cardId: leadId,
      name: nextDef.name,
      subtitle: nextDef.subtitle,
      typeLabel: nextDef.typeLabel,
      effectLinesZh: nextDef.effectLinesZh,
      effectLinesEn: nextDef.effectLinesEn,
      effectSummary: nextDef.effectSummary,
      hp: nextDef.minionSpec?.hp ?? 0,
      tauntBoss: Boolean(nextDef.minionSpec?.tauntBoss),
      nextSubturn: nextScript.subturn,
      yearLabel: nextScript.yearLabel,
      bossPowerSurge: nextScript.bossPowerIncrease,
    };
  }

  const thresholdStatus =
    state.boss.power <= state.boss.targetP
      ? 'contained'
      : state.boss.power <= state.boss.maxControlP
        ? 'strained'
        : 'uncontrolled';

  return {
    bossAttack: {
      targetStat: state.boss.targetStat,
      rawDamage: bossRawDmg,
      shieldAbsorbed: bossRawDmg - bossNetDmg,
      netStatueDamage: bossNetDmg,
      bossPowerNow: state.boss.power,
      bossPowerAfterMinions: projected.boss.power,
    },
    activeMinionIntents,
    projectedTurnEndNetDamage: netDamage,
    upcomingDropCard,
    nextEnemyWave,
    crisisThreshold: {
      currentP: state.boss.power,
      projectedFinalP: projected.boss.power,
      targetP: state.boss.targetP,
      maxControlP: state.boss.maxControlP,
      status: thresholdStatus,
    },
  };
}

function refreshDerivedPreviews(state: GameState): void {
  syncBoardDerivedFlags(state);
  state.nextEnemyWavePreview = buildNextEnemyWavePreview(state);
  state.enemyNextAction = computeEnemyNextAction(state);
}

function findAutoReplacedOngoing(
  state: GameState,
  card: CardDef,
): OngoingInstance | undefined {
  if (card.id === 'intl_germany_rentenmark') {
    return state.playerOngoing.find((o) => o.cardId === 'ar1_bcra_nationalize');
  }
  if (!card.replacesTags || card.replacesTags.length === 0) return undefined;
  return state.playerOngoing.find((o) =>
    o.tags.some((t) => card.replacesTags!.includes(t)),
  );
}

function removePlayerOngoingById(
  state: GameState,
  instanceId: string,
  meta?: { groupId?: number; phase?: EventBeatPhase; source?: EventEntityRef; detail?: string },
): OngoingInstance | undefined {
  const idx = state.playerOngoing.findIndex((o) => o.instanceId === instanceId);
  if (idx === -1) return undefined;
  const [removed] = state.playerOngoing.splice(idx, 1);

  emitEvent(state, 'REGIME_REMOVED', {
    groupId: meta?.groupId,
    phase: meta?.phase,
    source: meta?.source,
    target: {
      kind: 'player_ongoing',
      instanceId: removed.instanceId,
      slotIndex: removed.slotIndex,
      cardId: removed.cardId,
    },
    cardId: removed.cardId,
    targetId: removed.instanceId,
    detail: meta?.detail,
  });

  return removed;
}

function removePlayerMinionById(
  state: GameState,
  instanceId: string,
  meta?: { groupId?: number; phase?: EventBeatPhase; source?: EventEntityRef; detail?: string },
): MinionInstance | undefined {
  const idx = state.playerMinions.findIndex((m) => m.instanceId === instanceId);
  if (idx === -1) return undefined;
  const [removed] = state.playerMinions.splice(idx, 1);

  emitEvent(state, 'MINION_KILLED', {
    groupId: meta?.groupId,
    phase: meta?.phase,
    source: meta?.source,
    target: {
      kind: 'player_minion',
      instanceId: removed.instanceId,
      slotIndex: removed.slotIndex,
      cardId: removed.cardId,
      stat: removed.guardStat,
    },
    cardId: removed.cardId,
    targetId: removed.instanceId,
    detail: meta?.detail ?? 'replaced',
  });

  return removed;
}

function removePlayerPersistentById(
  state: GameState,
  instanceId: string,
  meta?: { groupId?: number; phase?: EventBeatPhase; source?: EventEntityRef },
): number | undefined {
  const removedOngoing = removePlayerOngoingById(state, instanceId, meta);
  if (removedOngoing) return removedOngoing.slotIndex;
  const removedMinion = removePlayerMinionById(state, instanceId, {
    ...meta,
    detail: 'replaced',
  });
  if (removedMinion) return removedMinion.slotIndex;
  return undefined;
}

function removePlayerOngoingByCardId(
  state: GameState,
  cardId: CatalogCardId,
  meta?: { groupId?: number; phase?: EventBeatPhase; source?: EventEntityRef },
): boolean {
  const target = state.playerOngoing.find((o) => o.cardId === cardId);
  if (!target) return false;
  removePlayerOngoingById(state, target.instanceId, meta);
  return true;
}

export function injectCurseToHandOrDeck(
  state: GameState,
  curseId: CurseCardId,
  meta?: { groupId?: number; phase?: EventBeatPhase; source?: EventEntityRef },
): 'hand' | 'discard' | 'immune' {
  if (hasCurseImmunity(state, curseId)) {
    return 'immune';
  }
  if (state.hand.length < HAND_LIMIT) {
    state.hand.push({
      uid: nextUid(state, 'card'),
      cardId: curseId,
    });
    emitEvent(state, 'CURSE_INJECTED', {
      groupId: meta?.groupId,
      phase: meta?.phase,
      source: meta?.source ?? { kind: 'shadow_enemy' },
      target: { kind: 'hand_card', cardId: curseId },
      cardId: curseId,
      detail: 'hand',
    });
    return 'hand';
  } else {
    const overflow = { uid: nextUid(state, 'card'), cardId: curseId };
    state.discardPile.push(curseId);
    state.turnDeal = { uids: [], overflow: [...(state.turnDeal?.overflow ?? []), overflow] };
    emitEvent(state, 'CURSE_INJECTED', {
      groupId: meta?.groupId,
      phase: meta?.phase,
      source: meta?.source ?? { kind: 'shadow_enemy' },
      target: { kind: 'hand_card', cardId: curseId },
      cardId: curseId,
      detail: 'discard',
    });
    return 'discard';
  }
}

function spawnEnemyMinion(
  state: GameState,
  enemyId: EnemyMinionCardId,
  meta?: { groupId?: number; phase?: EventBeatPhase; source?: EventEntityRef },
): MinionInstance | null {
  const slot = firstOpenSlot(
    state.enemyMinions.map((m) => m.slotIndex),
    MAX_MINION_SLOTS,
  );
  if (slot === -1) return null;

  const def = getCardDef(enemyId);
  const spec = def.minionSpec!;
  const minion: MinionInstance = {
    instanceId: nextUid(state, 'em'),
    cardId: enemyId,
    side: 'enemy',
    name: def.name,
    hp: spec.hp,
    baseMaxHp: spec.hp,
    tauntBoss: spec.tauntBoss,
    pierceShield: spec.pierceShield,
    enemyRole: def.enemyRole ?? spec.enemyRole,
    escalatedBonus: 0,
    auraBuffBonus: 0,
    tags: [...(spec.tags ?? def.tags)],
    slotIndex: slot,
  };
  state.enemyMinions.push(minion);
  syncBoardDerivedFlags(state);

  const sourceRef: EventEntityRef = meta?.source ?? { kind: 'shadow_enemy', cardId: enemyId };
  const targetRef: EventEntityRef = {
    kind: 'enemy_minion',
    instanceId: minion.instanceId,
    slotIndex: slot,
    cardId: enemyId,
  };

  emitEvent(state, 'ENEMY_CARD_DROP_IN', {
    groupId: meta?.groupId,
    phase: meta?.phase ?? 'turn_start',
    source: sourceRef,
    target: targetRef,
    cameraCue: 'auto_tabletop',
    cardId: enemyId,
    targetId: minion.instanceId,
  });

  emitEvent(state, 'MINION_SUMMONED', {
    groupId: meta?.groupId,
    phase: meta?.phase ?? 'turn_start',
    source: sourceRef,
    target: targetRef,
    cardId: enemyId,
    targetId: minion.instanceId,
  });

  return minion;
}

const MAX_ENEMY_REGIME_SLOTS = 3;

function spawnEnemyRegime(
  state: GameState,
  regimeId: EnemyRegimeCardId,
  meta?: { groupId?: number; phase?: EventBeatPhase; source?: EventEntityRef },
): OngoingInstance | null {
  if (state.enemyOngoing.some((o) => o.cardId === regimeId)) return null;
  const slot = firstOpenSlot(
    state.enemyOngoing.map((o) => o.slotIndex),
    MAX_ENEMY_REGIME_SLOTS,
  );
  if (slot === -1) return null;

  const def = getCardDef(regimeId);
  const spec = def.ongoingSpec;
  const inst: OngoingInstance = {
    instanceId: nextUid(state, 'eong'),
    cardId: regimeId,
    side: 'enemy',
    name: def.name,
    tags: [...def.tags],
    forbidTags: [...(def.forbidTags ?? [])],
    slotIndex: slot,
    isRateScaling: spec?.isRateScaling,
    rateValue: spec?.baseRate,
    rateMultiplier: spec?.rateMultiplier,
    rateCap: spec?.rateCap,
    roCostIncrease: spec?.roCostIncrease,
    halvesShieldGains: spec?.halvesShieldGains,
    reserveDrainPerTurn: spec?.reserveDrainPerTurn,
    regressProjectsPerTurn: spec?.regressProjectsPerTurn,
  };
  state.enemyOngoing.push(inst);
  syncBoardDerivedFlags(state);

  emitEvent(state, 'REGIME_INSTALLED', {
    groupId: meta?.groupId,
    phase: meta?.phase ?? 'turn_start',
    source: meta?.source ?? { kind: 'shadow_enemy', cardId: regimeId },
    target: {
      kind: 'enemy_ongoing',
      instanceId: inst.instanceId,
      slotIndex: slot,
      cardId: regimeId,
    },
    cardId: regimeId,
    targetId: inst.instanceId,
  });
  return inst;
}

function pickActiveProject(
  state: GameState,
  explicitInstanceId?: string,
): OngoingInstance | undefined {
  const active = state.playerOngoing
    .filter((o) => Boolean(o.projectTarget) && !o.projectCompleted)
    .sort((a, b) => a.slotIndex - b.slotIndex);
  if (active.length === 0) return undefined;
  if (explicitInstanceId) {
    const exact = active.find((o) => o.instanceId === explicitInstanceId);
    if (exact) return exact;
  }
  return active.find((o) => !o.projectStalled) ?? active[0];
}

function advanceProjectInstance(
  state: GameState,
  o: OngoingInstance,
  steps: number,
  meta: {
    groupId?: number;
    phase: EventBeatPhase;
    source?: EventEntityRef;
  },
): boolean {
  if (!o.projectTarget || o.projectCompleted || steps <= 0) return false;
  const ongoingRef: EventEntityRef = {
    kind: 'player_ongoing',
    instanceId: o.instanceId,
    slotIndex: o.slotIndex,
    cardId: o.cardId,
  };
  const nextStep = Math.min(o.projectTarget, (o.projectProgress ?? 0) + steps);
  o.projectProgress = nextStep;
  emitEvent(state, 'PROJECT_ADVANCED', {
    groupId: meta.groupId,
    phase: meta.phase,
    source: meta.source ?? ongoingRef,
    target: ongoingRef,
    cardId: o.cardId,
    targetId: o.instanceId,
    projectProgress: nextStep,
    projectTarget: o.projectTarget,
  });
  if (nextStep < o.projectTarget) return false;

  o.projectCompleted = true;
  emitEvent(state, 'PROJECT_COMPLETED', {
    groupId: meta.groupId,
    phase: meta.phase,
    source: ongoingRef,
    target: { kind: 'enemy_hq' },
    cardId: o.cardId,
    targetId: o.instanceId,
    projectProgress: nextStep,
    projectTarget: o.projectTarget,
  });

  const emitProjStat = (stat: StatKey, amount: number): void => {
    state.stats[stat] += amount;
    if (meta.phase === 'player_play') {
      if (amount > 0) state.turnPlayerStatGains[stat] += amount;
      else state.turnPlayerStatCons[stat] += amount;
    }
    emitEvent(state, 'STAT_CHANGE', {
      groupId: meta.groupId,
      phase: meta.phase,
      source: ongoingRef,
      target: { kind: 'stat_statue', stat },
      cardId: o.cardId,
      stat,
      amount,
      detail: 'project_completed',
    });
  };

  const projectSweepEnemies = (dmg: number): void => {
    const ids = state.enemyMinions
      .filter(isEnemyMinionActive)
      .sort((a, b) => a.slotIndex - b.slotIndex)
      .map((m) => m.instanceId);
    for (const id of ids) {
      damageEnemyMinion(state, id, dmg, {
        groupId: meta.groupId,
        phase: meta.phase,
        source: ongoingRef,
        playId: `project_sweep:${o.instanceId}`,
      });
    }
  };

  switch (o.cardId) {
    case 'ar2_currency_board':
      projectSweepEnemies(12);
      damageBossPower(state, 14, {
        groupId: meta.groupId,
        phase: meta.phase,
        source: ongoingRef,
        detail: 'project_completed',
      });
      break;
    case 'intl_germany_rentenmark':
      exhaustAllCursesInHandAndDiscard(state, {
        groupId: meta.groupId,
        phase: meta.phase,
        source: ongoingRef,
      });
      projectSweepEnemies(10);
      damageBossPower(state, 14, {
        groupId: meta.groupId,
        phase: meta.phase,
        source: ongoingRef,
        detail: 'project_completed',
      });
      break;
    case 'ar1_austral_plan':
      emitProjStat('CT', 12);
      damageBossPower(state, 12, {
        groupId: meta.groupId,
        phase: meta.phase,
        source: ongoingRef,
        detail: 'project_completed',
      });
      break;
    case 'intl_chile_float':
      emitProjStat('RO', 10);
      emitProjStat('FS', 8);
      damageBossPower(state, 16, {
        groupId: meta.groupId,
        phase: meta.phase,
        source: ongoingRef,
        detail: 'project_completed',
      });
      break;
    default:
      break;
  }

  const completedTags = new Set(state.completedProjectTags ?? []);
  for (const tag of o.tags) {
    completedTags.add(tag);
  }
  state.completedProjectTags = [...completedTags];
  const completedIds = new Set(state.completedProjectIds ?? []);
  completedIds.add(o.cardId);
  state.completedProjectIds = [...completedIds];
  removePlayerOngoingById(state, o.instanceId, {
    groupId: meta.groupId,
    phase: meta.phase,
    source: ongoingRef,
    detail: 'project_completed',
  });
  return true;
}

function summonPlayerMinionFromCard(
  state: GameState,
  card: CardDef,
  replaceInstanceId?: string,
  meta?: {
    groupId?: number;
    phase?: EventBeatPhase;
    source?: EventEntityRef;
    playedThisTurnPlayId?: string;
  },
): MinionInstance | null {
  if (!card.minionSpec) return null;

  let slot: number;
  if (getPlayerPersistentCount(state) >= MAX_PLAYER_BOARD_SLOTS && replaceInstanceId) {
    const freed = removePlayerPersistentById(state, replaceInstanceId, meta);
    slot = freed ?? firstOpenSlot(getOccupiedPlayerSlots(state), MAX_PLAYER_BOARD_SLOTS);
  } else {
    slot = firstOpenSlot(getOccupiedPlayerSlots(state), MAX_PLAYER_BOARD_SLOTS);
  }
  if (slot === -1) return null;

  const deployedHp = card.minionSpec.guardStat
    ? scaleShieldGain(state, card.minionSpec.hp)
    : card.minionSpec.hp;

  const minion: MinionInstance = {
    instanceId: nextUid(state, 'pm'),
    cardId: card.id,
    side: 'player',
    name: card.name,
    hp: deployedHp,
    baseMaxHp: card.minionSpec.hp,
    guardStat: card.minionSpec.guardStat,
    retaliateDamage: card.minionSpec.retaliateDamage,
    retaliateBossDamage: card.minionSpec.retaliateBossDamage,
    playedThisTurnPlayId: meta?.playedThisTurnPlayId,
    dmgMultiplier: card.minionSpec.dmgMultiplier,
    tags: [...(card.minionSpec.tags ?? card.tags)],
    slotIndex: slot,
  };
  state.playerMinions.push(minion);
  emitEvent(state, 'MINION_SUMMONED', {
    groupId: meta?.groupId,
    phase: meta?.phase ?? 'player_play',
    source: meta?.source ?? { kind: 'hand_card', cardId: card.id },
    target: {
      kind: 'player_minion',
      instanceId: minion.instanceId,
      slotIndex: slot,
      cardId: card.id,
      stat: minion.guardStat,
    },
    cardId: card.id,
    targetId: minion.instanceId,
  });
  return minion;
}

/**
 * Checks whether Boss Crisis Pressure `P <= 0` and immediately triggers
 * `CRISIS_SHATTERED` early `clean_victory` (liquidating any remaining enemies before they act).
 */
function checkCrisisShattered(
  state: GameState,
  groupId: number,
  phase: EventBeatPhase,
  previewOnly = false,
): boolean {
  if (state.mode === 'tutorial' || state.outcome !== 'ongoing' || state.boss.power > 0) {
    return false;
  }
  state.boss.power = 0;
  for (const k of STAT_KEYS) {
    if (state.stats[k] > 100) state.stats[k] = 100;
  }
  const mapper = getCountryMapper(state.country, state.stage, state.mode);
  state.macro = syncMacroWithStats(state.macro, state.stats, mapper);
  if (previewOnly) return true;

  // Incinerate all remaining enemies together in the Boss Shatter finale
  const remaining = [...state.enemyMinions].sort((a, b) => a.slotIndex - b.slotIndex);
  state.enemyMinions = [];
  for (const em of remaining) {
    emitEvent(state, 'MINION_KILLED', {
      groupId,
      phase,
      target: {
        kind: 'enemy_minion',
        instanceId: em.instanceId,
        slotIndex: em.slotIndex,
        cardId: em.cardId,
      },
      cardId: em.cardId,
      targetId: em.instanceId,
      killVariant: 'boss_shatter',
      overkillDamage: em.overkillDamage ?? 0,
      killedRole: em.enemyRole,
      detail: 'boss_shatter',
    });
  }

  emitEvent(state, 'BOSS_SHATTERED', {
    groupId,
    phase,
    target: { kind: 'enemy_hq' },
    cameraCue: 'boss_loom',
    killVariant: 'boss_shatter',
    amount: 0,
    victoryReason: 'CRISIS_SHATTERED',
  });

  state.stagedPolicyCards = [];
  state.turnPlayedActions = [];
  state.turnUndoablePlayIds = [];
  state.turnBaseSnapshot = null;
  state.turnWards = undefined;
  for (const o of state.playerOngoing) {
    if (o.playedThisTurnPlayId !== undefined) delete o.playedThisTurnPlayId;
  }
  for (const m of state.playerMinions) {
    if (m.playedThisTurnPlayId !== undefined) delete m.playedThisTurnPlayId;
  }

  const lastSnap = state.historyTrace[state.historyTrace.length - 1];
  if (!lastSnap || lastSnap.stage !== state.stage || lastSnap.subturn !== state.subturn) {
    pushHistorySnapshot(state, state.subturn);
  }

  state.outcome = 'clean_victory';
  state.victoryReason = 'CRISIS_SHATTERED';
  state.phase = 'OUTCOME';

  emitEvent(state, 'OUTCOME_REACHED', {
    groupId,
    phase: 'resolution',
    source: { kind: 'enemy_hq' },
    cameraCue: 'boss_loom',
    outcome: 'clean_victory',
    victoryReason: 'CRISIS_SHATTERED',
    killVariant: 'boss_shatter',
    amount: 0,
    detail: 'crisis_shattered',
  });

  refreshDerivedPreviews(state);
  return true;
}

function classifySingleKillVariant(role: EnemyRole | undefined, overkill: number): KillVariant {
  if (role === 'guard' || role === 'booster' || role === 'spawner') return 'chain_break';
  if (overkill > 0) return 'overkill';
  return 'precision';
}

interface EnemyDamageResult {
  killed: boolean;
  dealt: number;
  overkill: number;
}

function damageEnemyMinion(
  state: GameState,
  instanceId: string,
  amount: number,
  meta?: {
    groupId?: number;
    phase?: EventBeatPhase;
    source?: EventEntityRef;
    playId?: string;
    immediateKill?: boolean;
  },
): EnemyDamageResult {
  const idx = state.enemyMinions.findIndex((m) => m.instanceId === instanceId);
  if (idx === -1 || amount <= 0) return { killed: false, dealt: 0, overkill: 0 };
  const enemy = state.enemyMinions[idx];
  if (!isEnemyMinionActive(enemy)) return { killed: false, dealt: 0, overkill: 0 };

  const hpBefore = enemy.hp;
  enemy.hp -= amount;

  const phase = meta?.phase ?? 'player_play';
  const deferKill = !meta?.immediateKill;
  const isPlayerPlay = phase === 'player_play';

  const enemyRef: EventEntityRef = {
    kind: 'enemy_minion',
    instanceId: enemy.instanceId,
    slotIndex: enemy.slotIndex,
    cardId: enemy.cardId,
  };

  emitEvent(state, 'MINION_DAMAGED', {
    groupId: meta?.groupId,
    phase,
    source: meta?.source,
    target: enemyRef,
    cardId: enemy.cardId,
    targetId: enemy.instanceId,
    amount,
  });

  if (enemy.hp <= 0) {
    const overkill = Math.max(0, amount - hpBefore);
    const def = enemy.cardId !== 'ar2_corralito_gate' ? getCardDef(enemy.cardId) : undefined;
    const spec = def?.minionSpec;
    const enemyRole = enemy.enemyRole ?? def?.enemyRole ?? spec?.enemyRole;
    const killBonus = spec?.killBonus;
    const killVariant = classifySingleKillVariant(enemyRole, overkill);

    // Mother-collapse: killing a spawner immediately incapacitates/liquidates all its active spawned tokens
    const collapsedTokenIds: string[] = [];
    let collapsedTokenBossDrain = 0;
    if (killBonus?.collapseTokenId) {
      const tokens = state.enemyMinions.filter(
        (m) =>
          m.instanceId !== enemy.instanceId &&
          isEnemyMinionActive(m) &&
          m.cardId === killBonus.collapseTokenId,
      );
      for (const token of tokens) {
        collapsedTokenIds.push(token.instanceId);
        const tokenSpec =
          token.cardId !== 'ar2_corralito_gate' ? getCardDef(token.cardId).minionSpec : undefined;
        collapsedTokenBossDrain += tokenSpec?.baseKillBossDamage ?? 2;
        const tokenRef: EventEntityRef = {
          kind: 'enemy_minion',
          instanceId: token.instanceId,
          slotIndex: token.slotIndex,
          cardId: token.cardId,
        };
        if (deferKill) {
          token.hp = 0;
          token.incapacitated = true;
          token.collapsedByMotherId = enemy.instanceId;
          token.killedByPlayId = meta?.playId;
          token.killVariant = 'chain_break';
          token.overkillDamage = 0;
          emitEvent(state, 'MINION_INCAPACITATED', {
            groupId: meta?.groupId,
            phase,
            source: enemyRef,
            target: tokenRef,
            cardId: token.cardId,
            targetId: token.instanceId,
            killVariant: 'chain_break',
            killedRole: token.enemyRole,
            detail: 'mother_collapse',
          });
        } else {
          const tIdx = state.enemyMinions.findIndex((m) => m.instanceId === token.instanceId);
          if (tIdx !== -1) state.enemyMinions.splice(tIdx, 1);
          emitEvent(state, 'MINION_KILLED', {
            groupId: meta?.groupId,
            phase,
            source: enemyRef,
            target: tokenRef,
            cardId: token.cardId,
            targetId: token.instanceId,
            killVariant: 'chain_break',
            killedRole: token.enemyRole,
            detail: 'mother_collapse',
          });
        }
      }
    }

    if (deferKill) {
      enemy.hp = 0;
      enemy.incapacitated = true;
      enemy.overkillDamage = overkill;
      enemy.killedByPlayId = meta?.playId;
      enemy.killVariant = killVariant;
      emitEvent(state, 'MINION_INCAPACITATED', {
        groupId: meta?.groupId,
        phase,
        source: meta?.source,
        target: enemyRef,
        cardId: enemy.cardId,
        targetId: enemy.instanceId,
        killVariant,
        overkillDamage: overkill,
        killedRole: enemyRole,
        collapsedTokenIds: collapsedTokenIds.length > 0 ? collapsedTokenIds : undefined,
      });
    } else {
      const curIdx = state.enemyMinions.findIndex((m) => m.instanceId === enemy.instanceId);
      if (curIdx !== -1) state.enemyMinions.splice(curIdx, 1);
      emitEvent(state, 'MINION_KILLED', {
        groupId: meta?.groupId,
        phase,
        source: meta?.source,
        target: enemyRef,
        cardId: enemy.cardId,
        targetId: enemy.instanceId,
        killVariant,
        overkillDamage: overkill,
        killedRole: enemyRole,
        collapsedTokenIds: collapsedTokenIds.length > 0 ? collapsedTokenIds : undefined,
      });
    }

    // Immediately turn off killed booster aura / taunt
    syncBoardDerivedFlags(state);

    // Base kill P reduction + role-specific kill P bonus + collapsed token P drain (NO POLICY_REFUNDED!)
    const baseKillP = spec?.baseKillBossDamage ?? 4;
    const roleBonusP =
      killBonus?.bossPowerDelta && killBonus.bossPowerDelta < 0
        ? -killBonus.bossPowerDelta
        : 0;
    const totalKillBonusP = baseKillP + roleBonusP + collapsedTokenBossDrain;
    if (totalKillBonusP > 0) {
      const prevP = state.boss.power;
      state.boss.power = Math.max(0, state.boss.power - totalKillBonusP);
      const actualDrop = prevP - state.boss.power;
      if (actualDrop > 0) {
        emitEvent(state, 'BOSS_DAMAGED', {
          groupId: meta?.groupId,
          phase,
          source: enemyRef,
          target: { kind: 'enemy_hq' },
          amount: actualDrop,
          killedRole: enemyRole,
          killVariant,
          detail: 'minion_kill_bonus',
        });
      }
    }

    // Overkill Splash: excess lethal damage splashes directly into Boss Crisis Pressure P!
    if (overkill > 0) {
      const prevP = state.boss.power;
      state.boss.power = Math.max(0, state.boss.power - overkill);
      const splashActual = prevP - state.boss.power;
      emitEvent(state, 'OVERKILL_SPLASH', {
        groupId: meta?.groupId,
        phase,
        source: enemyRef,
        target: { kind: 'enemy_hq' },
        cardId: enemy.cardId,
        targetId: enemy.instanceId,
        amount: splashActual,
        overkillDamage: overkill,
        killedRole: enemyRole,
        killVariant: 'overkill',
      });
      if (splashActual > 0) {
        emitEvent(state, 'BOSS_DAMAGED', {
          groupId: meta?.groupId,
          phase,
          source: enemyRef,
          target: { kind: 'enemy_hq' },
          amount: splashActual,
          overkillDamage: overkill,
          killedRole: enemyRole,
          killVariant: 'overkill',
          detail: 'overkill_splash',
        });
      }
    }

    // Role-specific stat kill bonus (e.g. Price Spiral CT +4, Bank Run FS +4, Panic Rumor CT +3)
    if (killBonus?.statDeltas) {
      for (const k of STAT_KEYS) {
        const gain = killBonus.statDeltas[k] ?? 0;
        if (gain !== 0) {
          state.stats[k] = Math.min(100, state.stats[k] + gain);
          if (isPlayerPlay) {
            if (gain > 0) state.turnPlayerStatGains[k] += gain;
            else state.turnPlayerStatCons[k] += gain;
          }
          emitEvent(state, 'STAT_CHANGE', {
            groupId: meta?.groupId,
            phase,
            source: enemyRef,
            target: { kind: 'stat_statue', stat: k },
            stat: k,
            amount: gain,
            cardId: enemy.cardId,
            detail: 'enemy_kill_bonus',
          });
        }
      }
    }

    // Track whether the player felled at least one enemy this turn (for gl_emergency_decree)
    if (isPlayerPlay) {
      state.turnWards = { ...state.turnWards, killedEnemyThisTurn: true };
    }

    // Explicit policy quota refund kill bonus (em_policy_gridlock only; normal kills never emit POLICY_REFUNDED)
    if (killBonus?.policyQuotaRefund && killBonus.policyQuotaRefund > 0) {
      state.policyPlaysLeft += killBonus.policyQuotaRefund;
      emitEvent(state, 'POLICY_REFUNDED', {
        groupId: meta?.groupId,
        phase,
        source: enemyRef,
        target: { kind: 'player_hq' },
        cardId: enemy.cardId,
        amount: killBonus.policyQuotaRefund,
        detail: 'enemy_kill_refund',
      });
    }

    // Heal all active allied shields kill bonus (em_margin_call +5 HP)
    if (killBonus?.healAllShields && killBonus.healAllShields > 0) {
      const healAmt = scaleShieldGain(state, killBonus.healAllShields);
      if (healAmt > 0) {
        for (const pm of state.playerMinions) {
          if (!pm.guardStat || pm.hp <= 0) continue;
          pm.hp += healAmt;
          emitEvent(state, 'SHIELD_FORTIFIED', {
            groupId: meta?.groupId,
            phase,
            source: enemyRef,
            target: {
              kind: 'player_minion',
              instanceId: pm.instanceId,
              slotIndex: pm.slotIndex,
              cardId: pm.cardId,
              stat: pm.guardStat,
            },
            cardId: pm.cardId,
            targetId: pm.instanceId,
            amount: healAmt,
            detail: 'enemy_kill_heal_shields',
          });
        }
      }
    }

    return { killed: true, dealt: amount, overkill };
  }

  return { killed: false, dealt: amount, overkill: 0 };
}

function damageBossPower(
  state: GameState,
  amount: number,
  meta?: { groupId?: number; phase?: EventBeatPhase; source?: EventEntityRef; detail?: string },
): void {
  if (amount <= 0) return;
  const prev = state.boss.power;
  state.boss.power = Math.max(0, state.boss.power - amount);
  emitEvent(state, 'BOSS_DAMAGED', {
    groupId: meta?.groupId,
    phase: meta?.phase,
    source: meta?.source,
    target: { kind: 'enemy_hq' },
    amount: prev - state.boss.power,
    detail: meta?.detail,
  });
}

/**
 * Resolves incoming crisis damage targeting `stat`:
 * 1. Unless `pierceShield` is true, guarding player shields absorb left-to-right (and counter-attack if `retaliateDamage > 0`).
 * 2. Remaining damage hits Player HQ -> Stat Statue.
 */
function absorbPlayerDamage(
  state: GameState,
  stat: StatKey,
  amount: number,
  meta?: {
    groupId?: number;
    phase?: EventBeatPhase;
    source?: EventEntityRef;
    pierceShield?: boolean;
    previewOnly?: boolean;
  },
): number {
  if (amount <= 0) return 0;
  let remaining = amount;

  if (!meta?.pierceShield) {
    const guards = state.playerMinions
      .filter((m) => (m.guardStat === stat || m.guardStat === 'ALL') && m.hp > 0)
      .sort(
        (a, b) =>
          (a.guardStat === 'ALL' ? 0 : 1) - (b.guardStat === 'ALL' ? 0 : 1) ||
          a.slotIndex - b.slotIndex,
      );

    for (const guard of guards) {
      if (remaining <= 0) break;
      const incomingToGuard = remaining;
      const absorbed = Math.min(guard.hp, remaining);
      guard.hp -= absorbed;
      remaining -= absorbed;

      const guardRef: EventEntityRef = {
        kind: 'player_minion',
        instanceId: guard.instanceId,
        slotIndex: guard.slotIndex,
        cardId: guard.cardId,
        stat,
      };

      emitEvent(state, 'SHIELD_BLOCK', {
        groupId: meta?.groupId,
        phase: meta?.phase,
        source: meta?.source,
        target: guardRef,
        cardId: guard.cardId,
        targetId: guard.instanceId,
        stat,
        amount: incomingToGuard,
        absorbedAmount: absorbed,
        overflowAmount: remaining,
      });

      emitEvent(state, 'MINION_DAMAGED', {
        groupId: meta?.groupId,
        phase: meta?.phase,
        source: meta?.source,
        target: guardRef,
        cardId: guard.cardId,
        targetId: guard.instanceId,
        amount: absorbed,
        stat,
      });

      // Counter-Attack Institution retaliation whenever absorbing a hit from an enemy minion!
      if (
        absorbed > 0 &&
        state.mode !== 'tutorial' &&
        meta?.source?.kind === 'enemy_minion' &&
        meta.source.instanceId
      ) {
        const attackerId = meta.source.instanceId;
        if ((guard.retaliateDamage ?? 0) > 0 || (guard.retaliateBossDamage ?? 0) > 0) {
          const attacker = state.enemyMinions.find(
            (m) => m.instanceId === attackerId && isEnemyMinionActive(m),
          );
          if (attacker && (guard.retaliateDamage ?? 0) > 0) {
            const retDmg = guard.retaliateDamage!;
            emitEvent(state, 'MINION_RETALIATE', {
              groupId: meta.groupId,
              phase: meta.phase ?? 'enemy_minion_attack',
              source: guardRef,
              target: meta.source,
              cardId: guard.cardId,
              targetId: attackerId,
              amount: retDmg,
            });
            damageEnemyMinion(state, attackerId, retDmg, {
              groupId: meta.groupId,
              phase: meta.phase ?? 'enemy_minion_attack',
              source: guardRef,
              playId: `retaliate:${guard.instanceId}`,
            });
          }
          if ((guard.retaliateBossDamage ?? 0) > 0) {
            damageBossPower(state, guard.retaliateBossDamage!, {
              groupId: meta.groupId,
              phase: meta.phase ?? 'enemy_minion_attack',
              source: guardRef,
              detail: 'shield_retaliate',
            });
          }
        }

        // Clearing House (retaliateAnyAlliedShield): any allied shield block triggers 4 retaliate dmg + 1 project step (1/turn)
        const clearingHouses = state.playerMinions.filter((m) => {
          if (m.cardId === 'ar2_corralito_gate') return false;
          if (m.instanceId !== guard.instanceId && m.hp <= 0) return false;
          return Boolean(getCardDef(m.cardId).minionSpec?.retaliateAnyAlliedShield);
        });
        for (const ch of clearingHouses) {
          if (ch.cardId === 'ar2_corralito_gate') continue;
          const chSpec = getCardDef(ch.cardId).minionSpec;
          const chRef: EventEntityRef = {
            kind: 'player_minion',
            instanceId: ch.instanceId,
            slotIndex: ch.slotIndex,
            cardId: ch.cardId,
            stat: ch.guardStat,
          };
          // If a DIFFERENT shield absorbed the hit, Clearing House adds its own 4 retaliate dmg
          if (ch.instanceId !== guard.instanceId && (chSpec?.retaliateDamage ?? 0) > 0) {
            const attacker = state.enemyMinions.find(
              (m) => m.instanceId === attackerId && isEnemyMinionActive(m),
            );
            if (attacker) {
              const retDmg = chSpec!.retaliateDamage!;
              emitEvent(state, 'MINION_RETALIATE', {
                groupId: meta.groupId,
                phase: meta.phase ?? 'enemy_minion_attack',
                source: chRef,
                target: meta.source,
                cardId: ch.cardId,
                targetId: attackerId,
                amount: retDmg,
              });
              damageEnemyMinion(state, attackerId, retDmg, {
                groupId: meta.groupId,
                phase: meta.phase ?? 'enemy_minion_attack',
                source: chRef,
                playId: `retaliate:${ch.instanceId}`,
              });
            }
          }
          // Advance 1 active project (max once per turn)
          if (
            (chSpec?.retaliateAdvanceProject ?? 0) > 0 &&
            !state.turnWards?.clearingHouseAdvancedThisTurn
          ) {
            const proj = pickActiveProject(state);
            if (proj) {
              state.turnWards = { ...state.turnWards, clearingHouseAdvancedThisTurn: true };
              advanceProjectInstance(state, proj, chSpec!.retaliateAdvanceProject!, {
                groupId: meta.groupId,
                phase: meta.phase ?? 'enemy_minion_attack',
                source: chRef,
              });
            }
          }
        }
      }

      if (guard.hp <= 0) {
        const idx = state.playerMinions.findIndex((m) => m.instanceId === guard.instanceId);
        if (idx !== -1) state.playerMinions.splice(idx, 1);
        emitEvent(state, 'MINION_KILLED', {
          groupId: meta?.groupId,
          phase: meta?.phase,
          source: meta?.source,
          target: guardRef,
          cardId: guard.cardId,
          targetId: guard.instanceId,
        });
      }
    }
  }

  if (remaining > 0) {
    const playerHqRef: EventEntityRef = { kind: 'player_hq', stat };
    const statueRef: EventEntityRef = { kind: 'stat_statue', stat };

    emitEvent(state, 'HQ_HIT', {
      groupId: meta?.groupId,
      phase: meta?.phase,
      source: meta?.source,
      target: playerHqRef,
      stat,
      amount: remaining,
      pierceShield: meta?.pierceShield || undefined,
      cameraCue: 'auto_tabletop',
    });

    emitEvent(state, 'HQ_TO_STATUE_TRANSFER', {
      groupId: meta?.groupId,
      phase: meta?.phase,
      source: playerHqRef,
      target: statueRef,
      stat,
      amount: remaining,
      cameraCue: 'statue_closeup',
    });

    state.stats[stat] -= remaining;

    emitEvent(state, 'STAT_CHANGE', {
      groupId: meta?.groupId,
      phase: meta?.phase,
      source: playerHqRef,
      target: statueRef,
      stat,
      amount: -remaining,
      cameraCue: 'statue_closeup',
      detail: 'hq_damage_transfer',
    });
  }
  return remaining;
}

function pickShieldTarget(
  state: GameState,
  guardStat: GuardStat | 'ANY',
  explicitTargetId?: string,
): MinionInstance | undefined {
  const candidates = state.playerMinions.filter((m) =>
    guardStat === 'ANY'
      ? Boolean(m.guardStat)
      : m.guardStat === guardStat || m.guardStat === 'ALL',
  );
  if (candidates.length === 0) return undefined;
  if (explicitTargetId) {
    const found = candidates.find((m) => m.instanceId === explicitTargetId);
    if (found) return found;
  }
  return [...candidates].sort((a, b) => b.hp - a.hp || b.slotIndex - a.slotIndex)[0];
}

function pullFromPilesIfPresent(
  state: GameState,
  cardId: CatalogCardId,
): boolean {
  const dIdx = state.drawPile.indexOf(cardId);
  if (dIdx !== -1) {
    state.drawPile.splice(dIdx, 1);
    return true;
  }
  const discIdx = state.discardPile.indexOf(cardId);
  if (discIdx !== -1) {
    state.discardPile.splice(discIdx, 1);
    return true;
  }
  return false;
}

function drawOneFromDeck(state: GameState, reserved: Set<CatalogCardId>): CatalogCardId | undefined {
  const eligible = (id: CatalogCardId) =>
    !reserved.has(id) &&
    !(isCurseCardId(id) && hasCurseImmunity(state, id)) &&
    !state.hand.some((inst) => inst.cardId === id) &&
    !state.playerOngoing.some((inst) => inst.cardId === id);
  let index = state.drawPile.findIndex(eligible);
  if (index < 0 && state.discardPile.length > 0) {
    const shuffled = shuffleDeterministic(state.discardPile, state.rngSeed);
    state.drawPile.push(...shuffled.items);
    state.discardPile = [];
    state.rngSeed = shuffled.nextSeed;
    index = state.drawPile.findIndex(eligible);
  }
  return index < 0 ? undefined : state.drawPile.splice(index, 1)[0];
}

function pushHistorySnapshot(state: GameState, subturnIndex: number): void {
  const cfg = getStageConfig(state.stage, state.country, state.mode);
  const label =
    subturnIndex === 0
      ? `S${state.stage}.0`
      : `S${state.stage}.${subturnIndex}`;
  const snapshot: HistorySnapshot = {
    stage: state.stage,
    subturn: subturnIndex,
    label,
    stats: { ...state.stats },
    bossPower: state.boss.power,
    inflationPct: state.macro.inflationPct,
    historicalInflationPct: cfg.historicalInflationRef[subturnIndex],
    gdpGrowthPct: state.macro.gdpGrowthPct,
    reserveRatioPct: state.macro.reserveRatioPct,
    realRate: state.macro.realRate,
    exactRealRate: state.macro.exactRealRate,
  };
  state.historyTrace.push(snapshot);
}

/**
 * Step 1: TURN_START — Enemy HQ Dealer plays its 2–3 concrete enemy wave onto open enemy slots.
 */
function runTurnStart(state: GameState): void {
  const cfg = getStageConfig(state.stage, state.country, state.mode);
  const script = cfg.subturns[state.subturn - 1];
  const nextScript = cfg.subturns.find((turn) => turn.subturn === state.subturn + 1);

  const groupId = nextEventGroup(state);

  // Reset per-subturn quotas & turn-local wards
  state.minionPlaysLeft = 1;
  state.policyPlaysLeft = 3;
  state.turnWards = undefined;
  state.turnHeadline = script.headline;
  state.turnYearLabel = script.yearLabel;
  if (script.shock) {
    state.macro = applyAPDelta(
      state.macro,
      state.stats,
      script.shock,
      undefined,
      getCountryMapper(state.country, state.stage, state.mode),
    );
  }

  // Remove temporary minions from previous turn (e.g., ar2_corralito_gate)
  state.playerMinions = state.playerMinions.filter((m) => !m.temporary);

  emitEvent(state, 'TURN_STARTED', {
    groupId,
    phase: 'turn_start',
    detail: `S${state.stage}.${state.subturn}`,
  });

  // Optional scripted Boss +P & concrete 2-3 enemy card wave drop-in
  if (script.bossPowerIncrease > 0) {
    state.boss.power += script.bossPowerIncrease;
    emitEvent(state, 'BOSS_POWER_UP', {
      groupId,
      phase: 'turn_start',
      source: { kind: 'shadow_enemy' },
      target: { kind: 'enemy_hq' },
      cameraCue: 'boss_loom',
      amount: script.bossPowerIncrease,
      detail: 'scripted_crisis_surge',
    });
  }

  const waveIds = getSubturnWaveIds(script, state);
  for (const enemyId of waveIds) {
    spawnEnemyMinion(state, enemyId, {
      groupId,
      phase: 'turn_start',
      source: { kind: 'shadow_enemy', cardId: enemyId },
    });
  }

  // Optional enemy macro regimes (e.g. Stagflation, Dollar Crunch); Route B can override
  const isRouteBRegime =
    state.routeBranch === 'B' &&
    (state.playerOngoing.some((o) => o.cardId === 'intl_chile_float') ||
      Boolean(state.completedProjectIds?.includes('intl_chile_float'))) &&
    script.spawnEnemyRegimeIdsRouteB !== undefined;
  const regimeIds = isRouteBRegime
    ? script.spawnEnemyRegimeIdsRouteB!
    : (script.spawnEnemyRegimeIds ?? []);
  for (const regimeId of regimeIds) {
    spawnEnemyRegime(state, regimeId, {
      groupId,
      phase: 'turn_start',
      source: { kind: 'shadow_enemy', cardId: regimeId },
    });
  }

  // Apply dynamic per-turn quotas from active player regimes & enemy disruptors
  let policyQuota = 3;
  let minionQuota = 1;
  let lockMinionZero = false;
  for (const o of state.playerOngoing) {
    if (o.policyQuotaDelta) policyQuota += o.policyQuotaDelta;
    if (o.setsMinionQuotaZero) lockMinionZero = true;
  }
  for (const em of state.enemyMinions) {
    if (!isEnemyMinionActive(em) || em.cardId === 'ar2_corralito_gate') continue;
    const spec = getCardDef(em.cardId).minionSpec;
    if (spec?.policyQuotaDelta) policyQuota += spec.policyQuotaDelta;
    if (spec?.minionQuotaDelta) minionQuota += spec.minionQuotaDelta;
  }
  state.policyPlaysLeft = Math.max(1, policyQuota);
  state.minionPlaysLeft = lockMinionZero ? 0 : Math.max(0, minionQuota);

  // Set preview of next subturn intent
  state.boss.nextTurnPIncrease = nextScript ? nextScript.bossPowerIncrease : 0;
  state.boss.nextTurnSpawnId = nextScript ? getSubturnWaveIds(nextScript, state)[0] : undefined;

  const retained = state.hand.length;
  const injectedOverflow = state.turnDeal?.overflow ?? [];
  state.turnDiscards = [];
  if (isScriptedHandMode(state.mode)) {
    const isRouteB =
      state.routeBranch === 'B' &&
      (state.playerOngoing.some((o) => o.cardId === 'intl_chile_float') ||
        Boolean(state.completedProjectIds?.includes('intl_chile_float'))) &&
      Boolean(script.historicalHandRouteB);

    const fixedIds = [...(isRouteB ? script.historicalHandRouteB! : script.historicalHand)];
    // Fixed hands otherwise bypass the entire draw pile, including inherited curses.
    const carried = state.drawPile.find((id) => isCurseCardId(id) && !hasCurseImmunity(state, id));
    if (carried && !fixedIds.includes(carried)) {
      const replace = fixedIds.findIndex(
        (id) => !isCurseCardId(id) && !script.milestoneCardIds.includes(id),
      );
      if (replace !== -1) fixedIds[replace] = carried;
    }
    for (const cid of fixedIds) {
      if (isCurseCardId(cid)) {
        pullFromPilesIfPresent(state, cid);
        if (hasCurseImmunity(state, cid)) {
          state.hand.push({ uid: nextUid(state, 'card'), cardId: 'gl_fx_intervene' });
          continue;
        }
      }
      state.hand.push({
        uid: nextUid(state, 'card'),
        cardId: cid,
      });
    }
  } else {
    // True random dealing across the complete 27-card Ekon Land deck (no forced milestones or reserved slots)
    const excluded = new Set<CatalogCardId>(injectedOverflow.map((c) => c.cardId));
    while (state.hand.length - retained < DEAL_SIZE) {
      const drawn = drawOneFromDeck(state, excluded);
      if (!drawn) break;
      state.hand.push({
        uid: nextUid(state, 'card'),
        cardId: drawn,
      });
    }
  }

  // Draw the entire batch before discarding, so a reshuffle cannot deal an overflow card twice.
  const overflow = state.hand.splice(HAND_LIMIT);
  state.discardPile.push(...overflow.map((c) => c.cardId));
  state.turnDeal = {
    uids: state.hand.slice(retained).map((c) => c.uid),
    overflow: [...injectedOverflow, ...overflow],
  };

  // Reset per-turn staging, undo log, stat baselines, and played-this-turn markers
  state.stagedPolicyCards = [];
  state.turnPlayedActions = [];
  state.turnUndoablePlayIds = [];
  for (const o of state.playerOngoing) {
    if (o.playedThisTurnPlayId !== undefined) delete o.playedThisTurnPlayId;
  }
  for (const m of state.playerMinions) {
    if (m.playedThisTurnPlayId !== undefined) delete m.playedThisTurnPlayId;
  }
  state.turnStartStats = { ...state.stats };
  state.turnPlayerStatCons = { CT: 0, FS: 0, RO: 0 };
  state.turnPlayerStatGains = { CT: 0, FS: 0, RO: 0 };
  state.turnBaseSnapshot = null;

  refreshDerivedPreviews(state);
  state.turnBaseSnapshot = makeTurnBaseSnapshot(state);
}

/**
 * Creates the initial GameState for Stage 1 or Stage 2 (and executes Subturn 1 TURN_START).
 */
export function createInitialState(
  stage: StageNumber = 1,
  mode: GameMode = 'historical',
  seed?: number,
  country: CountryId = 'argentina',
): GameState {
  const randomMode = isRandomMode(mode);
  const effectiveSeed =
    seed !== undefined
      ? randomMode
        ? mixSeed(seed)
        : seed
      : randomMode
        ? generateFreshSeed()
        : 20011201;

  const cfg = getStageConfig(stage, country, mode);
  const stats: Stats = { ...cfg.initialStats };
  const macro = createInitialMacroState(stage, stats, getCountryMapper(country, stage, mode));
  const deckPool = randomMode ? ALL_PLAYER_DECK_CARDS : cfg.freeDeckBase;
  const shuffledDeck = shuffleDeterministic(deckPool, effectiveSeed);
  const generatedWaves = randomMode
    ? generateRandomEnemyWaves(stage, cfg.subturns.length, mixSeed(shuffledDeck.nextSeed ^ 0x51f15e5))
    : null;
  const nextRngSeed = generatedWaves ? generatedWaves.nextSeed : shuffledDeck.nextSeed;

  const placeholderNextAction: EnemyNextActionPreview = {
    bossAttack: {
      targetStat: cfg.boss.targetStat,
      rawDamage: 0,
      shieldAbsorbed: 0,
      netStatueDamage: 0,
      bossPowerNow: cfg.boss.power,
      bossPowerAfterMinions: cfg.boss.power,
    },
    activeMinionIntents: [],
    projectedTurnEndNetDamage: { CT: 0, FS: 0, RO: 0 },
    upcomingDropCard: null,
    nextEnemyWave: [],
    crisisThreshold: {
      currentP: cfg.boss.power,
      projectedFinalP: cfg.boss.power,
      targetP: cfg.boss.targetP,
      maxControlP: cfg.boss.maxControlP,
      status: 'strained',
    },
  };

  const state: GameState = {
    country,
    stage,
    subturn: 1,
    mode,
    phase: 'PLAYER_ACTION',
    outcome: 'ongoing',
    stats,
    turnStartStats: { ...stats },
    turnPlayerStatCons: { CT: 0, FS: 0, RO: 0 },
    turnPlayerStatGains: { CT: 0, FS: 0, RO: 0 },
    stagedPolicyCards: [],
    turnPlayedActions: [],
    turnUndoablePlayIds: [],
    turnBaseSnapshot: null,
    boss: {
      ...cfg.boss,
      nextTurnPIncrease: cfg.subturns[1].bossPowerIncrease,
      nextTurnSpawnId:
        generatedWaves?.waves[1]?.[0] ?? getSubturnWaveIds(cfg.subturns[1])[0],
    },
    minionPlaysLeft: 1,
    policyPlaysLeft: 3,
    hand: [],
    drawPile: shuffledDeck.items,
    discardPile: [],
    exhaustPile: [],
    playerMinions: [],
    enemyMinions: [],
    playerOngoing: [],
    enemyOngoing: [],
    completedProjectTags: [],
    completedProjectIds: [],
    macro,
    historyTrace: [],
    lastEvents: [],
    eventSeq: 0,
    eventGroupSeq: 0,
    uidCounter: 0,
    rngSeed: nextRngSeed,
    routeBranch: 'A',
    turnHeadline: cfg.subturns[0].headline,
    turnYearLabel: cfg.subturns[0].yearLabel,
    nextEnemyWavePreview: [],
    enemyNextAction: placeholderNextAction,
    randomEnemyWaves: generatedWaves?.waves,
  };

  pushHistorySnapshot(state, 0);
  runTurnStart(state);
  return state;
}

function buildShiftSummary(
  card: CardDef,
  before: APMacroModelState,
  after: APMacroModelState,
): BilingualText {
  const enParts: string[] = [];
  const zhParts: string[] = [];

  const dMs = round1(after.msShift - before.msShift);
  const dMd = round1(after.mdShift - before.mdShift);
  const dPi = round1(after.expectedInflation - before.expectedInflation);
  const dRes = round1(after.tAccount.reserves - before.tAccount.reserves);
  const dBad = round1(after.tAccount.badAssets - before.tAccount.badAssets);
  const dSlf = round1(after.slfShift - before.slfShift);
  const dDlf = round1(after.dlfShift - before.dlfShift);
  const dRp = round1(after.riskPremium - before.riskPremium);

  if (after.tAccount.depositsFrozen && !before.tAccount.depositsFrozen) {
    enParts.push('DEPOSITS FROZEN');
    zhParts.push('存款冻结');
  }
  if (dMs !== 0) {
    enParts.push(`MS ${dMs > 0 ? '+' : ''}${dMs}`);
    zhParts.push(`货币供给 ${dMs > 0 ? '右移' : '左移'}`);
  }
  if (dMd !== 0) {
    enParts.push(`MD ${dMd > 0 ? '+' : ''}${dMd}`);
    zhParts.push(`货币需求 ${dMd > 0 ? '右移' : '左移'}`);
  }
  if (dRes !== 0) {
    enParts.push(`Res ${dRes > 0 ? '+' : ''}${dRes}`);
    zhParts.push(`准备金 ${dRes > 0 ? '+' : ''}${dRes}`);
  }
  if (dBad !== 0) {
    enParts.push(`Bad Assets ${dBad > 0 ? '+' : ''}${dBad}`);
    zhParts.push(`不良资产 ${dBad > 0 ? '+' : ''}${dBad}`);
  }
  if (dSlf !== 0) {
    enParts.push(`S_LF ${dSlf > 0 ? '+' : ''}${dSlf}`);
    zhParts.push(`可贷供给 ${dSlf > 0 ? '右移' : '左移'}`);
  }
  if (dDlf !== 0) {
    enParts.push(`D_LF ${dDlf > 0 ? '+' : ''}${dDlf}`);
    zhParts.push(`可贷需求 ${dDlf > 0 ? '右移' : '左移'}`);
  }
  if (dRp !== 0) {
    enParts.push(`Risk ${dRp > 0 ? '+' : ''}${dRp}%`);
    zhParts.push(`风险溢价 ${dRp > 0 ? '+' : ''}${dRp}%`);
  }
  if (enParts.length === 0 && dPi !== 0) {
    enParts.push(`πᵉ ${dPi > 0 ? '+' : ''}${dPi}%`);
    zhParts.push(`通胀预期 ${dPi > 0 ? '+' : ''}${dPi}%`);
  }
  if (enParts.length === 0) {
    return card.apConceptTag;
  }

  return {
    en: enParts.slice(0, 3).join(' · '),
    zh: zhParts.slice(0, 3).join(' · '),
  };
}

function buildAPPreviewProjection(
  state: GameState,
  card: CardDef,
  cardUid: string,
  playable: boolean,
  afterCostStats: Stats,
  targets?: PlayTargetSelection,
): APPreviewProjection {
  const before = state.macro;
  let after: APMacroModelState;
  let projectedStats: Stats;
  let projectedBossPower: number;

  if (playable) {
    const simulated = executePlayCardUnchecked(state, cardUid, targets, true);
    after = simulated.macro;
    projectedStats = { ...simulated.stats };
    projectedBossPower = simulated.boss.power;
  } else {
    const clamped: Stats = {
      CT: Math.max(0, Math.min(100, afterCostStats.CT)),
      FS: Math.max(0, Math.min(100, afterCostStats.FS)),
      RO: Math.max(0, Math.min(100, afterCostStats.RO)),
    };
    after = applyAPDelta(
      before,
      clamped,
      card.apDelta,
      undefined,
      getCountryMapper(state.country, state.stage, state.mode),
    );
    projectedStats = clamped;
    projectedBossPower = state.boss.power;
  }

  return {
    recommendedTab: card.apChartTab,
    before,
    after,
    projectedStats,
    projectedBossPower,
    deltas: {
      msShift: round1(after.msShift - before.msShift),
      mdShift: round1(after.mdShift - before.mdShift),
      expectedInflation: round1(after.expectedInflation - before.expectedInflation),
      moneyMarketRate: round1(after.moneyMarketRate - before.moneyMarketRate),
      realRate: round1(after.realRate - before.realRate),
      exactRealRate: round1(after.exactRealRate - before.exactRealRate),
      slfShift: round1(after.slfShift - before.slfShift),
      dlfShift: round1(after.dlfShift - before.dlfShift),
      riskPremium: round1(after.riskPremium - before.riskPremium),
      loanableFundsRealRate: round1(
        after.loanableFundsRealRate - before.loanableFundsRealRate,
      ),
      reserves: round1(after.tAccount.reserves - before.tAccount.reserves),
      loans: round1(after.tAccount.loans - before.tAccount.loans),
      badAssets: round1(after.tAccount.badAssets - before.tAccount.badAssets),
      deposits: round1(after.tAccount.deposits - before.tAccount.deposits),
      centralBankLoans: round1(
        after.tAccount.centralBankLoans - before.tAccount.centralBankLoans,
      ),
      inflationPct: round1(after.inflationPct - before.inflationPct),
      gdpGrowthPct: round1(after.gdpGrowthPct - before.gdpGrowthPct),
      reserveRatioPct: round1(after.reserveRatioPct - before.reserveRatioPct),
      depositsFrozenAfter: after.tAccount.depositsFrozen,
    },
    shiftSummary: buildShiftSummary(card, before, after),
  };
}

/**
 * Core play validation without AP preview dry-run (used internally by applyPlayCard to avoid recursion).
 */
function validatePlayCardCore(
  state: GameState,
  cardUid: string,
  targets?: PlayTargetSelection,
): Omit<PlayValidation, 'apPreview'> & { cardDef?: CardDef } {
  const cardInst = state.hand.find((c) => c.uid === cardUid);
  const emptyAfter = { ...state.stats };
  const validEnemyTargetIds = state.enemyMinions
    .filter(isEnemyMinionActive)
    .map((m) => m.instanceId);
  const validShieldTargetIds = state.playerMinions
    .filter((m) => Boolean(m.guardStat))
    .map((m) => m.instanceId);

  if (!cardInst) {
    return {
      playable: false,
      reason: 'CARD_NOT_IN_HAND',
      reasonText: { en: 'Card not in hand.', zh: '该卡牌不在手牌中。' },
      needsRegimeReplace: false,
      needsBoardSlotReplace: false,
      costPreview: {},
      afterStats: emptyAfter,
      dangerStats: [],
      validEnemyTargetIds,
      canTargetBoss: false,
      validShieldTargetIds,
      recommendedChartTab: 'macro_dual',
    };
  }

  const card = getCardDef(cardInst.cardId);
  const effectiveCost = computeEffectiveCardCost(state, card);
  const afterStats: Stats = { ...state.stats };
  let insufficientStat: StatKey | null = null;

  for (const k of STAT_KEYS) {
    const c = effectiveCost[k] ?? 0;
    if (c > 0) {
      if (card.isShock) {
        afterStats[k] = Math.max(1, state.stats[k] - c);
      } else {
        afterStats[k] = state.stats[k] - c;
        if (afterStats[k] <= 0) {
          insufficientStat = insufficientStat ?? k;
        }
      }
    }
  }

  const dangerStats = STAT_KEYS.filter((k) => afterStats[k] <= 25);
  const tauntActive = hasEnemyTaunt(state);
  const canTargetBoss =
    card.targetMode === 'enemy_or_boss' || card.targetMode === 'enemy_or_boss_and_shield'
      ? !tauntActive || Boolean(card.pierceTaunt)
      : false;

  const fsShieldIds = state.playerMinions
    .filter((m) => m.guardStat === 'FS' || m.guardStat === 'ALL')
    .map((m) => m.instanceId);
  const relevantShieldIds =
    card.id === 'gl_fx_intervene' ||
    card.id === 'ar2_imf_blindaje' ||
    card.id === 'gl_reserve_release' ||
    card.id === 'intl_swiss_swap_line'
      ? validShieldTargetIds
      : fsShieldIds;

  const baseResult: Omit<PlayValidation, 'apPreview'> & { cardDef: CardDef } = {
    playable: true,
    needsRegimeReplace: false,
    needsBoardSlotReplace: false,
    costPreview: { ...effectiveCost },
    afterStats,
    dangerStats,
    validEnemyTargetIds,
    canTargetBoss,
    validShieldTargetIds: relevantShieldIds,
    recommendedChartTab: card.apChartTab,
    cardDef: card,
  };

  if (state.phase !== 'PLAYER_ACTION' || state.outcome !== 'ongoing') {
    return {
      ...baseResult,
      playable: false,
      reason: 'NOT_IN_PHASE',
      reasonText: { en: 'Action phase is closed.', zh: '当前不在出牌阶段。' },
    };
  }

  // Quota check
  if ((isMinionPlayCard(card) || card.id === 'gl_emergency_decree') && state.minionPlaysLeft <= 0) {
    return {
      ...baseResult,
      playable: false,
      reason: 'NO_MINION_QUOTA',
      reasonText: {
        en:
          card.id === 'gl_emergency_decree'
            ? 'Emergency Decree requires 1 available Unit Deployment quota.'
            : 'Unit action exhausted (1 per turn).',
        zh:
          card.id === 'gl_emergency_decree'
            ? '「紧急行政令」需要至少 1 次可用机构部署次数。'
            : '本回合机构行动已用完（每回合限 1 次）。',
      },
    };
  }

  if (isPolicyPlayCard(card) && state.policyPlaysLeft <= 0) {
    return {
      ...baseResult,
      playable: false,
      reason: 'NO_POLICY_QUOTA',
      reasonText: {
        en: 'No policy actions left this turn.',
        zh: '本回合政策行动已用完。',
      },
    };
  }

  if (card.id === 'gl_reserve_release' && validShieldTargetIds.length === 0) {
    return {
      ...baseResult,
      playable: false,
      reason: 'INVALID_TARGET',
      reasonText: {
        en: 'Reserve Release requires at least one allied shield on board.',
        zh: '「逆周期释储」需要场上至少有 1 座我方护盾。',
      },
    };
  }

  // Forbid tags check (unless pierceForbid)
  if (!card.pierceForbid) {
    const forbidMap = getActiveForbidMap(state);
    for (const tag of card.tags) {
      const blockerId = forbidMap.get(tag);
      if (blockerId) {
        const blocker = getCardDef(blockerId);
        return {
          ...baseResult,
          playable: false,
          reason: 'FORBIDDEN_BY_REGIME',
          blockedByCardId: blockerId,
          reasonText: {
            en: `Restricted by active regime "${blocker.name.en}".`,
            zh: `受当前体制「${blocker.name.zh}」限制，无法打出。`,
          },
        };
      }
    }
  }

  // Stat-cost floor check
  if (insufficientStat) {
    return {
      ...baseResult,
      playable: false,
      reason: 'INSUFFICIENT_STAT',
      reasonText: {
        en: `Insufficient stat: paying cost would reduce ${insufficientStat} to 0 or below.`,
        zh: `费用不足：支付后 ${
          insufficientStat === 'CT'
            ? '通胀控制（CT）'
            : insufficientStat === 'FS'
              ? '金融稳定（FS）'
              : '实体产出（RO）'
        } 将降至 0 或以下。`,
      },
    };
  }

  // Unified 5-slot persistent board replacement check (shared by playerMinions & playerOngoing)
  if (isOngoingCard(card) || isMinionPlayCard(card)) {
    const autoReplaced = isOngoingCard(card) ? findAutoReplacedOngoing(state, card) : undefined;
    if (!autoReplaced && getPlayerPersistentCount(state) >= MAX_PLAYER_BOARD_SLOTS) {
      const replaceId = targets?.replacePersistentInstanceId ?? targets?.replaceOngoingInstanceId;
      const validReplace = Boolean(
        replaceId &&
          (state.playerOngoing.some((o) => o.instanceId === replaceId) ||
            state.playerMinions.some((m) => m.instanceId === replaceId)),
      );
      if (!validReplace) {
        return {
          ...baseResult,
          playable: false,
          needsRegimeReplace: true,
          needsBoardSlotReplace: true,
          reason: 'NEEDS_REGIME_REPLACEMENT',
          reasonText: {
            en: 'All 5 board slots are full — select an active institution or regime to replace.',
            zh: '5 个常驻槽位已满，请选择要替换的在场机构或体制。',
          },
        };
      }
    }
  }

  // Target validation (when targets object is explicitly passed for execution)
  if (targets) {
    if (targets.targetBoss && !canTargetBoss) {
      return {
        ...baseResult,
        playable: false,
        reason: 'TAUNT_BLOCKS_BOSS',
        reasonText: {
          en: 'Blocked: clear the blocking enemy card before reducing Crisis Pressure directly.',
          zh: '受敌方阻挡牌限制：须先清除该牌，方可直接降低危机压力。',
        },
      };
    }

    if (targets.enemyTargetId) {
      const exists = state.enemyMinions.some(
        (m) => m.instanceId === targets.enemyTargetId && isEnemyMinionActive(m),
      );
      if (!exists) {
        return {
          ...baseResult,
          playable: false,
          reason: 'INVALID_TARGET',
          reasonText: { en: 'Selected enemy card not found.', zh: '所选敌方目标不存在。' },
        };
      }
    }
  }

  return baseResult;
}

/**
 * Full validation + Hover Cost Preview + Dashed AP Economic Model Preview for any card in `state.hand`.
 */
export function validatePlayCard(
  state: GameState,
  cardUid: string,
  targets?: PlayTargetSelection,
): PlayValidation {
  const { cardDef, ...core } = validatePlayCardCore(state, cardUid, targets);
  if (!cardDef) {
    return core;
  }

  const apPreview = buildAPPreviewProjection(
    state,
    cardDef,
    cardUid,
    core.playable,
    core.afterStats,
    targets,
  );

  return {
    ...core,
    apPreview,
  };
}

export function previewCardPlay(
  state: GameState,
  cardUid: string,
  targets?: PlayTargetSelection,
): PlayValidation {
  return validatePlayCard(state, cardUid, targets);
}

function buildStagedSummary(
  statDeltas: Partial<Stats>,
  damageDealt: number,
  pDelta: number,
): { summaryZh: string; summaryEn: string } {
  const zhParts: string[] = [];
  const enParts: string[] = [];
  if (damageDealt > 0) {
    zhParts.push(`伤 ${damageDealt}`);
    enParts.push(`${damageDealt} dmg`);
  }
  if (pDelta !== 0) {
    zhParts.push(`P ${pDelta > 0 ? '+' : ''}${pDelta}`);
    enParts.push(`P ${pDelta > 0 ? '+' : ''}${pDelta}`);
  }
  for (const k of STAT_KEYS) {
    const d = statDeltas[k];
    if (d && d !== 0) {
      zhParts.push(`${k} ${d > 0 ? '+' : ''}${d}`);
      enParts.push(`${k} ${d > 0 ? '+' : ''}${d}`);
    }
  }
  return {
    summaryZh: zhParts.slice(0, 3).join(' · ') || '已签署',
    summaryEn: enParts.slice(0, 3).join(' · ') || 'Enacted',
  };
}

/**
 * Internal unchecked execution of playing a validated card (shared by live reducer & preview dry-run).
 */
function executePlayCardUnchecked(
  prevState: GameState,
  cardUid: string,
  targets?: PlayTargetSelection,
  previewOnly = false,
  replayOptions?: { playId: string; uidCounterBefore?: number },
  deferCrisisShatter = false,
): GameState {
  const state = cloneState(prevState);
  const handIdx = state.hand.findIndex((c) => c.uid === cardUid);
  if (handIdx === -1) return prevState;

  const uidCounterBefore = replayOptions?.uidCounterBefore ?? state.uidCounter;
  let playId: string;
  if (replayOptions?.playId) {
    state.uidCounter += 1;
    playId = replayOptions.playId;
  } else {
    playId = nextUid(state, 'play');
  }

  const [playedInst] = state.hand.splice(handIdx, 1);
  const card = getCardDef(playedInst.cardId);
  const groupId = nextEventGroup(state);
  const cardSource: EventEntityRef = { kind: 'hand_card', cardId: card.id };
  const statsBefore: Stats = { ...state.stats };
  const bossPBefore = state.boss.power;
  let totalEnemyDmgDealt = 0;

  // Consume quota
  if (isMinionPlayCard(card)) {
    state.minionPlaysLeft -= 1;
  } else if (isPolicyPlayCard(card)) {
    state.policyPlaysLeft -= 1;
  }

  // Pay LIFE = COST (single-stat cost; shocks clamp floor at 1; respects Stagflation RO tax & Forward Guidance 50% discount)
  const effectiveCost = computeEffectiveCardCost(state, card);
  const consumedHalfPolicyDiscount =
    Boolean(state.turnWards?.nextPolicyHalfCost) &&
    isPolicyPlayCard(card) &&
    card.category !== 'curse';

  for (const k of STAT_KEYS) {
    const costVal = effectiveCost[k] ?? 0;
    if (costVal > 0) {
      const before = state.stats[k];
      state.stats[k] = card.isShock ? Math.max(1, before - costVal) : before - costVal;
      const delta = state.stats[k] - before;
      if (delta < 0) state.turnPlayerStatCons[k] += delta;
      const costCue: CameraCueKind =
        Math.abs(delta) >= 10 || state.stats[k] <= 25 ? 'statue_closeup' : 'auto_tabletop';
      emitEvent(state, 'STAT_CHANGE', {
        groupId,
        phase: 'player_play',
        source: cardSource,
        target: { kind: 'stat_statue', stat: k },
        cameraCue: costCue,
        cardId: card.id,
        stat: k,
        amount: delta,
        detail: 'card_cost',
      });
    }
  }

  if (consumedHalfPolicyDiscount) {
    state.turnWards = { ...state.turnWards, nextPolicyHalfCost: false };
  }
  if (card.tags.includes('bcra_print') || card.tags.includes('quasi_money')) {
    state.turnWards = { ...state.turnWards, playedDeficitOrQuasi: true };
  }

  emitEvent(state, 'CARD_PLAYED', {
    groupId,
    phase: 'player_play',
    source: cardSource,
    target: { kind: 'player_hq' },
    cameraCue: 'auto_tabletop',
    cardId: card.id,
  });
  if (card.category !== 'curse') {
    emitEvent(state, 'ENACTED_STAMP', {
      groupId,
      phase: 'player_play',
      source: cardSource,
      cardId: card.id,
    });
  }

  const activeEnemyMinions = () => state.enemyMinions.filter(isEnemyMinionActive);

  const pickEnemyTarget = (): MinionInstance | undefined => {
    if (targets?.enemyTargetId) {
      return state.enemyMinions.find(
        (m) => m.instanceId === targets.enemyTargetId && isEnemyMinionActive(m),
      );
    }
    return activeEnemyMinions().sort((a, b) => a.slotIndex - b.slotIndex)[0];
  };

  const emitCardStat = (stat: StatKey, amount: number, detail = 'card_effect'): void => {
    state.stats[stat] += amount;
    if (amount < 0) state.turnPlayerStatCons[stat] += amount;
    else if (amount > 0) state.turnPlayerStatGains[stat] += amount;
    emitEvent(state, 'STAT_CHANGE', {
      groupId,
      phase: 'player_play',
      source: cardSource,
      target: { kind: 'stat_statue', stat },
      cameraCue: Math.abs(amount) >= 12 ? 'statue_closeup' : 'none',
      cardId: card.id,
      stat,
      amount,
      detail,
    });
  };

  const playMeta = {
    groupId,
    phase: 'player_play' as const,
    source: cardSource,
    playedThisTurnPlayId: playId,
    playId,
  };

  const replaceId = targets?.replacePersistentInstanceId ?? targets?.replaceOngoingInstanceId;
  const policyDmgBonus = getPlayerPolicyDamageBonus(state);

  const dealPolicyEnemyDmg = (enemyId: string, baseDmg: number): EnemyDamageResult => {
    const res = damageEnemyMinion(state, enemyId, baseDmg + policyDmgBonus, playMeta);
    totalEnemyDmgDealt += res.dealt;
    return res;
  };

  const canHitBossNow = () => !hasEnemyTaunt(state) || Boolean(card.pierceTaunt);

  const strikeEnemyOrBoss = (baseDmg: number, bossDmg: number): void => {
    if (targets?.targetBoss || (!targets?.enemyTargetId && activeEnemyMinions().length === 0)) {
      if (canHitBossNow()) {
        damageBossPower(state, bossDmg, playMeta);
      }
      return;
    }
    const enemy = pickEnemyTarget();
    if (enemy) {
      dealPolicyEnemyDmg(enemy.instanceId, baseDmg);
    } else if (canHitBossNow()) {
      damageBossPower(state, bossDmg, playMeta);
    }
  };

  // Resolve card-specific effects (27 refactored player cards + 3 curses)
  switch (card.id) {
    // --- CURSES (Active Purge -> Permanent Exhaust) ---
    case 'curse_patacon':
    case 'curse_black_fx':
    case 'curse_capital_flight': {
      state.exhaustPile.push(card.id);
      emitEvent(state, 'CURSE_PURGED', {
        groupId,
        phase: 'player_play',
        source: cardSource,
        cardId: card.id,
      });
      break;
    }

    // --- 1. TARGETED RECOVERY (3) ---
    case 'gl_ela_window': {
      emitCardStat('FS', 14);
      break;
    }

    case 'ar2_patacones': {
      emitCardStat('RO', 14);
      if (state.stage === 2) {
        state.routeBranch = 'A';
      }
      break;
    }

    case 'intl_brazil_urv': {
      emitCardStat('CT', 14);
      exhaustAllCursesInHand(state, playMeta);
      break;
    }

    // --- 2. DIRECT SINGLE-TARGET STRIKERS (4) ---
    case 'gl_rate_hike': {
      strikeEnemyOrBoss(14, 8);
      break;
    }

    case 'gl_debt_restructure': {
      if (targets?.targetBoss || (!targets?.enemyTargetId && activeEnemyMinions().length === 0)) {
        if (canHitBossNow()) damageBossPower(state, 6, playMeta);
      } else {
        const enemy = pickEnemyTarget();
        if (enemy) {
          dealPolicyEnemyDmg(enemy.instanceId, enemy.tags.includes('debt') ? 20 : 12);
        } else if (canHitBossNow()) {
          damageBossPower(state, 6, playMeta);
        }
      }
      break;
    }

    case 'ar2_sovereign_default': {
      if (targets?.targetBoss || (!targets?.enemyTargetId && activeEnemyMinions().length === 0)) {
        if (canHitBossNow()) damageBossPower(state, 10, playMeta);
      } else {
        const enemy = pickEnemyTarget();
        if (enemy) {
          dealPolicyEnemyDmg(enemy.instanceId, enemy.tags.includes('debt') ? 30 : 22);
        } else if (canHitBossNow()) {
          damageBossPower(state, 10, playMeta);
        }
      }
      break;
    }

    case 'gl_price_control': {
      strikeEnemyOrBoss(10, 6);
      injectCurseToHandOrDeck(state, 'curse_black_fx', playMeta);
      break;
    }

    // --- 3. PIERCE / BACKLINE STRIKERS (3) ---
    case 'gl_fiscal_austerity': {
      strikeEnemyOrBoss(13, 10);
      break;
    }

    case 'ar1_indep_charter_draft': {
      const dismantledTakeover = removePlayerOngoingByCardId(
        state,
        'ar1_bcra_nationalize',
        playMeta,
      );
      let stripped = dismantledTakeover;
      if (state.enemyOngoing.length > 0) {
        const [removed] = state.enemyOngoing.splice(0, 1);
        stripped = true;
        emitEvent(state, 'REGIME_REMOVED', {
          groupId,
          phase: 'player_play',
          source: cardSource,
          target: {
            kind: 'enemy_ongoing',
            instanceId: removed.instanceId,
            slotIndex: removed.slotIndex,
            cardId: removed.cardId,
          },
          cardId: removed.cardId,
          targetId: removed.instanceId,
        });
      }
      if (targets?.targetBoss || (!targets?.enemyTargetId && activeEnemyMinions().length === 0)) {
        damageBossPower(state, 8 + (stripped ? 8 : 0), playMeta);
      } else {
        const enemy = pickEnemyTarget();
        if (enemy) {
          const isBooster = enemy.enemyRole === 'booster' || enemy.tags.includes('booster');
          if (isBooster) {
            stripped = true;
            enemy.tags = enemy.tags.filter((t) => t !== 'booster');
            syncBoardDerivedFlags(state);
          }
          dealPolicyEnemyDmg(enemy.instanceId, 12);
          if (stripped) {
            damageBossPower(state, 8, { ...playMeta, detail: 'charter_aura_strip' });
          }
        } else {
          damageBossPower(state, 8 + (stripped ? 8 : 0), playMeta);
        }
      }
      break;
    }

    case 'gl_fx_intervene': {
      strikeEnemyOrBoss(12, 7);
      const shield = pickShieldTarget(state, 'ANY', targets?.shieldTargetId);
      const fortifyAmt = scaleShieldGain(state, 6);
      if (shield && fortifyAmt > 0) {
        shield.hp += fortifyAmt;
        emitEvent(state, 'SHIELD_FORTIFIED', {
          groupId,
          phase: 'player_play',
          source: cardSource,
          target: {
            kind: 'player_minion',
            instanceId: shield.instanceId,
            slotIndex: shield.slotIndex,
            cardId: shield.cardId,
            stat: shield.guardStat,
          },
          cardId: shield.cardId,
          targetId: shield.instanceId,
          amount: fortifyAmt,
        });
      }
      break;
    }

    // --- 4. ALL-ENEMY SWEEP SHOCKS (3) ---
    case 'ar1_rodrigazo_adjust': {
      const enemyIds = activeEnemyMinions()
        .sort((a, b) => a.slotIndex - b.slotIndex)
        .map((m) => m.instanceId);
      for (const id of enemyIds) {
        dealPolicyEnemyDmg(id, 10);
      }
      if (state.enemyOngoing.length > 0) {
        const targetOngoingIdx = targets?.enemyOngoingInstanceId
          ? state.enemyOngoing.findIndex((o) => o.instanceId === targets.enemyOngoingInstanceId)
          : 0;
        const idxToRemove = targetOngoingIdx >= 0 ? targetOngoingIdx : 0;
        const [removed] = state.enemyOngoing.splice(idxToRemove, 1);
        emitEvent(state, 'REGIME_REMOVED', {
          groupId,
          phase: 'player_play',
          source: cardSource,
          target: {
            kind: 'enemy_ongoing',
            instanceId: removed.instanceId,
            slotIndex: removed.slotIndex,
            cardId: removed.cardId,
          },
          cardId: removed.cardId,
          targetId: removed.instanceId,
        });
      }
      break;
    }

    case 'ar2_pesification_shock': {
      const exitedPeg = removePlayerOngoingByCardId(state, 'ar2_currency_board', playMeta);
      const exitedCompletedPeg =
        !exitedPeg &&
        Boolean(state.completedProjectIds?.includes('ar2_currency_board')) &&
        !state.playerOngoing.some((o) => o.cardId === 'intl_chile_float') &&
        !state.completedProjectIds?.includes('intl_chile_float');
      const sweepDmg = exitedPeg || exitedCompletedPeg ? 14 : 10;
      const enemyIds = activeEnemyMinions()
        .sort((a, b) => a.slotIndex - b.slotIndex)
        .map((m) => m.instanceId);
      for (const id of enemyIds) {
        dealPolicyEnemyDmg(id, sweepDmg);
      }
      break;
    }

    case 'ar1_plan_bonex': {
      const purged = exhaustAllCursesInHand(state, playMeta);
      const sweepDmg = 8 + purged * 4;
      const enemyIds = activeEnemyMinions()
        .sort((a, b) => a.slotIndex - b.slotIndex)
        .map((m) => m.instanceId);
      for (const id of enemyIds) {
        dealPolicyEnemyDmg(id, sweepDmg);
      }
      break;
    }

    // --- 5. DAMAGE-TO-RECOVERY (RECLAIM, 2) ---
    case 'gl_deficit_print': {
      const enemy = pickEnemyTarget();
      if (enemy) {
        const enemyRef: EventEntityRef = {
          kind: 'enemy_minion',
          instanceId: enemy.instanceId,
          slotIndex: enemy.slotIndex,
          cardId: enemy.cardId,
        };
        const res = dealPolicyEnemyDmg(enemy.instanceId, 10);
        const reclaimAmt = Math.round(res.dealt * 0.8);
        if (reclaimAmt > 0) {
          emitEvent(state, 'DAMAGE_RECLAIMED', {
            groupId,
            phase: 'player_play',
            source: enemyRef,
            target: { kind: 'stat_statue', stat: 'RO' },
            cardId: card.id,
            stat: 'RO',
            amount: reclaimAmt,
          });
          emitCardStat('RO', reclaimAmt, 'damage_reclaimed');
        }
      } else {
        emitCardStat('RO', 6);
      }
      break;
    }

    case 'intl_swiss_ela': {
      const enemy = pickEnemyTarget();
      if (enemy) {
        const enemyRef: EventEntityRef = {
          kind: 'enemy_minion',
          instanceId: enemy.instanceId,
          slotIndex: enemy.slotIndex,
          cardId: enemy.cardId,
        };
        const res = dealPolicyEnemyDmg(enemy.instanceId, 12);
        const reclaimAmt = res.dealt;
        if (reclaimAmt > 0) {
          emitEvent(state, 'DAMAGE_RECLAIMED', {
            groupId,
            phase: 'player_play',
            source: enemyRef,
            target: { kind: 'stat_statue', stat: 'FS' },
            cardId: card.id,
            stat: 'FS',
            amount: reclaimAmt,
          });
          emitCardStat('FS', reclaimAmt, 'damage_reclaimed');
        }
      } else {
        emitCardStat('FS', 8);
      }
      break;
    }

    // --- 6. 2-STEP LONG-TERM PROJECTS (4) ---
    case 'ar2_currency_board': {
      installPlayerOngoing(state, card, replaceId, undefined, playMeta, {
        projectProgress: 0,
        projectTarget: card.projectSpec?.targetSteps ?? 2,
      });
      break;
    }

    case 'intl_germany_rentenmark': {
      removePlayerOngoingByCardId(state, 'ar1_bcra_nationalize', playMeta);
      installPlayerOngoing(state, card, replaceId, ['curse_patacon'], playMeta, {
        projectProgress: 0,
        projectTarget: card.projectSpec?.targetSteps ?? 2,
      });
      break;
    }

    case 'ar1_austral_plan': {
      installPlayerOngoing(state, card, replaceId, undefined, playMeta, {
        projectProgress: 0,
        projectTarget: card.projectSpec?.targetSteps ?? 2,
      });
      break;
    }

    case 'intl_chile_float': {
      const fixedRegimes = state.playerOngoing.filter((o) => o.tags.includes('fixed_fx'));
      const replacedFixedPeg = fixedRegimes.length > 0;
      const followedCompletedFixedPeg =
        !replacedFixedPeg && Boolean(state.completedProjectTags?.includes('fixed_fx'));
      const accelerated = replacedFixedPeg || followedCompletedFixedPeg;
      const freedSlot = replacedFixedPeg ? fixedRegimes[0].slotIndex : undefined;
      for (const r of fixedRegimes) {
        removePlayerOngoingById(state, r.instanceId, playMeta);
      }
      installPlayerOngoing(state, card, replaceId, undefined, playMeta, {
        projectProgress: accelerated ? 1 : 0,
        projectTarget: card.projectSpec?.targetSteps ?? 2,
        preferredSlot: freedSlot,
      });
      if (state.country === 'argentina' && state.stage === 2 && accelerated) {
        state.routeBranch = 'B';
      }
      break;
    }

    // --- 7. WARD & COUNTER (3) ---
    case 'ar2_imf_blindaje': {
      state.turnWards = { ...state.turnWards, halvePierce: true };
      const shield = pickShieldTarget(state, 'ANY', targets?.shieldTargetId);
      const fortifyAmt = scaleShieldGain(state, 14);
      if (shield) {
        if (fortifyAmt > 0) {
          shield.hp += fortifyAmt;
          emitEvent(state, 'SHIELD_FORTIFIED', {
            groupId,
            phase: 'player_play',
            source: cardSource,
            target: {
              kind: 'player_minion',
              instanceId: shield.instanceId,
              slotIndex: shield.slotIndex,
              cardId: shield.cardId,
              stat: shield.guardStat,
            },
            cardId: shield.cardId,
            targetId: shield.instanceId,
            amount: fortifyAmt,
          });
        }
      } else {
        emitCardStat('FS', 8);
      }
      break;
    }

    case 'ar2_corralito': {
      state.turnWards = { ...state.turnWards, halveBankRun: true };
      const fsShield = pickShieldTarget(state, 'FS', targets?.shieldTargetId);
      const gateHp = scaleShieldGain(state, CORRALITO_GATE_TOKEN.hp);
      if (fsShield) {
        if (gateHp > 0) {
          fsShield.hp += gateHp;
          emitEvent(state, 'SHIELD_FORTIFIED', {
            groupId,
            phase: 'player_play',
            source: cardSource,
            target: {
              kind: 'player_minion',
              instanceId: fsShield.instanceId,
              slotIndex: fsShield.slotIndex,
              cardId: fsShield.cardId,
              stat: fsShield.guardStat,
            },
            cardId: fsShield.cardId,
            targetId: fsShield.instanceId,
            amount: gateHp,
          });
        }
      } else {
        const openSlot = firstOpenSlot(getOccupiedPlayerSlots(state), MAX_PLAYER_BOARD_SLOTS);
        if (openSlot !== -1) {
          const gate: MinionInstance = {
            instanceId: nextUid(state, 'pm'),
            cardId: CORRALITO_GATE_TOKEN.cardId,
            side: 'player',
            name: CORRALITO_GATE_TOKEN.name,
            hp: gateHp,
            baseMaxHp: CORRALITO_GATE_TOKEN.hp,
            guardStat: CORRALITO_GATE_TOKEN.guardStat,
            tags: [...CORRALITO_GATE_TOKEN.tags],
            slotIndex: openSlot,
            temporary: true,
            playedThisTurnPlayId: playId,
          };
          state.playerMinions.push(gate);
          emitEvent(state, 'MINION_SUMMONED', {
            groupId,
            phase: 'player_play',
            source: cardSource,
            target: {
              kind: 'player_minion',
              instanceId: gate.instanceId,
              slotIndex: openSlot,
              cardId: gate.cardId,
              stat: gate.guardStat,
            },
            cardId: gate.cardId,
            targetId: gate.instanceId,
          });
        } else {
          emitCardStat('FS', 12);
        }
      }
      break;
    }

    case 'gl_capital_control': {
      installPlayerOngoing(state, card, replaceId, undefined, playMeta, {
        blocksCurseInjections: true,
        halvesPierceDamage: true,
      });
      break;
    }

    // --- 8. ACTIVE ATTACKING INSTITUTION & OFFENSIVE SURGE REGIME (2) ---
    case 'gl_tax_bureau': {
      summonPlayerMinionFromCard(state, card, replaceId, playMeta);
      break;
    }

    case 'ar1_bcra_nationalize': {
      installPlayerOngoing(state, card, replaceId, undefined, playMeta, {
        policyDamageBonus: 4,
      });
      emitCardStat('RO', 10);
      break;
    }

    // --- 9. HEALING INSTITUTION (1) ---
    case 'intl_sweden_securum': {
      summonPlayerMinionFromCard(state, card, replaceId, playMeta);
      break;
    }

    // --- 10. COUNTER-ATTACK INSTITUTIONS (2) ---
    case 'gl_reserve_pool':
    case 'ar1_price_commission': {
      summonPlayerMinionFromCard(state, card, replaceId, playMeta);
      break;
    }

    // --- 11. EXPANSION PLAYER CARDS (10) ---
    case 'gl_policy_committee': {
      installPlayerOngoing(state, card, replaceId, undefined, playMeta, {
        policyQuotaDelta: 1,
        setsMinionQuotaZero: true,
      });
      state.policyPlaysLeft += 1;
      state.minionPlaysLeft = 0;
      break;
    }

    case 'gl_clearing_house': {
      summonPlayerMinionFromCard(state, card, replaceId, playMeta);
      break;
    }

    case 'gl_forward_guidance': {
      const hadAnchor =
        state.playerMinions.some((m) => Boolean(m.guardStat) && m.hp > 0) ||
        state.playerOngoing.length > 0;
      const proj = pickActiveProject(state, targets?.projectInstanceId);
      const shouldAdvance =
        targets?.forwardChoice === 'advance_project' ||
        (!targets?.forwardChoice && Boolean(proj));
      if (shouldAdvance && proj) {
        advanceProjectInstance(state, proj, 1, playMeta);
      } else {
        state.minionPlaysLeft += 1;
      }
      if (hadAnchor) {
        state.turnWards = { ...state.turnWards, nextPolicyHalfCost: true };
      }
      break;
    }

    case 'gl_reserve_release': {
      const shield = pickShieldTarget(state, 'ANY', targets?.shieldTargetId);
      if (shield) {
        const sacrificedHp = Math.max(0, shield.hp);
        const guarded = shield.guardStat;
        removePlayerMinionById(state, shield.instanceId, {
          ...playMeta,
          detail: 'reserve_release',
        });
        strikeEnemyOrBoss(sacrificedHp, Math.round(sacrificedHp * 0.6));
        const healAmt = Math.round(sacrificedHp * 0.5);
        if (healAmt > 0) {
          const healStat: StatKey =
            guarded === 'CT' || guarded === 'FS' || guarded === 'RO'
              ? guarded
              : [...STAT_KEYS].sort((a, b) => state.stats[a] - state.stats[b])[0];
          emitCardStat(healStat, healAmt, 'reserve_release_heal');
        }
        state.minionPlaysLeft += 1;
      }
      break;
    }

    case 'gl_emergency_decree': {
      state.minionPlaysLeft = Math.max(0, state.minionPlaysLeft - 1);
      state.policyPlaysLeft += 2;
      state.turnWards = {
        ...state.turnWards,
        tempPolicyDmgBonus: (state.turnWards?.tempPolicyDmgBonus ?? 0) + 3,
        emergencyDecreeActive: true,
      };
      break;
    }

    case 'gl_zero_deficit_anchor': {
      const activeSteps = state.playerOngoing.reduce(
        (acc, o) => acc + (o.projectTarget ? (o.projectProgress ?? 0) : 0),
        0,
      );
      const completedSteps = (state.completedProjectIds?.length ?? 0) * 2;
      const projectPoints = activeSteps + completedSteps;
      const enemyDmg = 10 + projectPoints * 5;
      const bossDmg = 6 + projectPoints * 4;

      if (targets?.targetBoss || (!targets?.enemyTargetId && activeEnemyMinions().length === 0)) {
        damageBossPower(state, bossDmg, playMeta);
      } else {
        const enemy = pickEnemyTarget();
        if (enemy) {
          const res = dealPolicyEnemyDmg(enemy.instanceId, enemyDmg);
          if (res.killed) {
            state.policyPlaysLeft += 1;
            emitEvent(state, 'POLICY_REFUNDED', {
              groupId,
              phase: 'player_play',
              source: cardSource,
              target: { kind: 'player_hq' },
              cardId: card.id,
              amount: 1,
              detail: 'zero_deficit_kill_refund',
            });
          }
        } else {
          damageBossPower(state, bossDmg, playMeta);
        }
      }
      break;
    }

    case 'intl_chile_copper_fund': {
      const spec = card.ongoingSpec;
      installPlayerOngoing(state, card, replaceId, undefined, playMeta, {
        isRateScaling: true,
        rateValue: spec?.baseRate ?? 4,
        rateMultiplier: spec?.rateMultiplier ?? 1.5,
        rateCap: spec?.rateCap ?? 12,
        requiresDeficitRestraint: spec?.requiresDeficitRestraint ?? true,
      });
      break;
    }

    case 'intl_germany_kfw': {
      summonPlayerMinionFromCard(state, card, replaceId, playMeta);
      const proj = pickActiveProject(state, targets?.projectInstanceId);
      if (proj) {
        advanceProjectInstance(state, proj, card.minionSpec?.onPlayAdvanceProject ?? 1, playMeta);
      }
      break;
    }

    case 'intl_germany_dm_reform': {
      let removedRegime = false;
      if (state.enemyOngoing.length > 0) {
        const targetIdx = targets?.enemyOngoingInstanceId
          ? state.enemyOngoing.findIndex((o) => o.instanceId === targets.enemyOngoingInstanceId)
          : 0;
        const idxToRemove = targetIdx >= 0 ? targetIdx : 0;
        const [removed] = state.enemyOngoing.splice(idxToRemove, 1);
        removedRegime = true;
        syncBoardDerivedFlags(state);
        emitEvent(state, 'REGIME_REMOVED', {
          groupId,
          phase: 'player_play',
          source: cardSource,
          target: {
            kind: 'enemy_ongoing',
            instanceId: removed.instanceId,
            slotIndex: removed.slotIndex,
            cardId: removed.cardId,
          },
          cardId: removed.cardId,
          targetId: removed.instanceId,
        });
      }
      const projectsSnapshot = state.playerOngoing
        .filter((o) => Boolean(o.projectTarget) && !o.projectCompleted)
        .sort((a, b) => a.slotIndex - b.slotIndex);
      for (const proj of projectsSnapshot) {
        advanceProjectInstance(state, proj, 1, playMeta);
      }
      if (removedRegime) {
        const enemyIds = activeEnemyMinions()
          .sort((a, b) => a.slotIndex - b.slotIndex)
          .map((m) => m.instanceId);
        for (const id of enemyIds) {
          dealPolicyEnemyDmg(id, 8);
        }
        emitCardStat('RO', 8, 'dm_reform_bonus');
      }
      break;
    }

    case 'intl_swiss_swap_line': {
      const shield = pickShieldTarget(state, 'ANY', targets?.shieldTargetId);
      if (shield) {
        let targetStat: StatKey;
        if (targets?.swapToStat) {
          targetStat = targets.swapToStat;
        } else {
          const incomingByStat: Record<StatKey, number> = { CT: 0, FS: 0, RO: 0 };
          for (const em of activeEnemyMinions()) {
            if (em.cardId === 'ar2_corralito_gate') continue;
            const te = getCardDef(em.cardId).minionSpec?.turnEnd;
            if (!te?.damagePlayerStat) continue;
            for (const h of te.damagePlayerStat) {
              const isPierce = Boolean(h.pierceShield || em.pierceShield);
              if (!isPierce) {
                incomingByStat[h.stat] += computeEffectiveEnemyHitDamage(state, em, h.amount, false);
              }
            }
          }
          const maxThreat = Math.max(incomingByStat.CT, incomingByStat.FS, incomingByStat.RO);
          targetStat =
            maxThreat > 0
              ? ([...STAT_KEYS].sort((a, b) => incomingByStat[b] - incomingByStat[a])[0])
              : ([...STAT_KEYS].sort((a, b) => state.stats[a] - state.stats[b])[0]);
        }
        shield.guardStat = targetStat;
        const fortifyAmt = scaleShieldGain(state, 8);
        if (fortifyAmt > 0) {
          shield.hp += fortifyAmt;
          emitEvent(state, 'SHIELD_FORTIFIED', {
            groupId,
            phase: 'player_play',
            source: cardSource,
            target: {
              kind: 'player_minion',
              instanceId: shield.instanceId,
              slotIndex: shield.slotIndex,
              cardId: shield.cardId,
              stat: shield.guardStat,
            },
            cardId: shield.cardId,
            targetId: shield.instanceId,
            amount: fortifyAmt,
          });
        }
      }
      const sortedByVal = [...STAT_KEYS].sort((a, b) => state.stats[a] - state.stats[b]);
      const minStat = sortedByVal[0];
      const maxStat = sortedByVal[sortedByVal.length - 1];
      if (maxStat !== minStat) {
        const deduct = Math.min(6, Math.max(0, state.stats[maxStat] - 1));
        if (deduct > 0) {
          emitCardStat(maxStat, -deduct, 'swap_line_transfer');
        }
        emitCardStat(minStat, 8, 'swap_line_transfer');
      } else {
        emitCardStat(minStat, 8, 'swap_line_transfer');
      }
      break;
    }

    default:
      break;
  }

  // Clamp upper bound at 100 during player action (never lift <= 0)
  for (const k of STAT_KEYS) {
    if (state.stats[k] > 100) state.stats[k] = 100;
  }

  // Instant cards move to discardPile & enter right-wing parchment staged ledger
  if (card.category === 'instant') {
    state.discardPile.push(card.id);
  }

  // Undo works for staged short-term policies AND persistent cards (regimes + institutions played this turn); purged curses burn permanently.
  const undoable = card.category !== 'curse';
  if (card.category === 'instant') {
    const statDeltas: Partial<Stats> = {};
    for (const k of STAT_KEYS) {
      const diff = state.stats[k] - statsBefore[k];
      if (diff !== 0) statDeltas[k] = diff;
    }
    const pDelta = state.boss.power - bossPBefore;
    const { summaryZh, summaryEn } = buildStagedSummary(statDeltas, totalEnemyDmgDealt, pDelta);
    const staged: StagedPolicyCard = {
      playId,
      cardUid: playedInst.uid,
      cardId: card.id,
      targets: targets ? { ...targets } : undefined,
      category: card.category,
      isRegime: false,
      slotIndex: state.stagedPolicyCards.length,
      statDeltas,
      damageDealt: totalEnemyDmgDealt,
      pDelta,
      summaryZh,
      summaryEn,
    };
    state.stagedPolicyCards.push(staged);
  }

  const actionRecord: TurnPlayedActionRecord = {
    playId,
    cardUid: playedInst.uid,
    cardId: card.id,
    targets: targets ? { ...targets } : undefined,
    undoable,
    uidCounterBefore,
  };
  state.turnPlayedActions.push(actionRecord);
  if (undoable) {
    state.turnUndoablePlayIds.push(playId);
  }

  // Update AP 4-model state immediately after playing card and emit dashed -> solid commit event
  state.macro = applyAPDelta(
    state.macro,
    state.stats,
    card.apDelta,
    undefined,
    getCountryMapper(state.country, state.stage, state.mode),
  );
  emitEvent(state, 'AP_MODEL_COMMITTED', {
    groupId,
    phase: 'player_play',
    source: cardSource,
    target: { kind: 'ap_board' },
    apChartTab: card.apChartTab,
    cardId: card.id,
  });

  // Early Victory check: if Boss P hit <= 0 during player turn, shatter immediately, unless the caller
  // holds the finale back until END_TURN (applyEndTurn then resolves it before anything else).
  if (!deferCrisisShatter && checkCrisisShattered(state, groupId, 'player_play', previewOnly)) {
    return state;
  }

  if (!previewOnly) refreshDerivedPreviews(state);
  else syncBoardDerivedFlags(state);
  return state;
}

/**
 * Step 2: PLAYER_ACTION — Execute playing a card from hand.
 */
function applyPlayCard(
  prevState: GameState,
  cardUid: string,
  targets?: PlayTargetSelection,
  deferCrisisShatter = false,
): GameState {
  const validation = validatePlayCardCore(prevState, cardUid, targets);
  if (!validation.playable) {
    return prevState;
  }
  return executePlayCardUnchecked(
    prevState,
    cardUid,
    targets,
    false,
    undefined,
    deferCrisisShatter,
  );
}

function discardFromHand(state: GameState, uid: string) {
  const i = state.hand.findIndex((c) => c.uid === uid);
  if (i < 0) return;
  const [card] = state.hand.splice(i, 1);
  state.discardPile.push(card.cardId);
  state.turnDiscards = [...(state.turnDiscards ?? []), { uid, afterPlays: state.turnPlayedActions.length }];
  return { card, slotIndex: i };
}

function applyDiscardCard(prev: GameState, uid: string): GameState {
  if (prev.phase !== 'PLAYER_ACTION' || prev.outcome !== 'ongoing') return prev;
  const state = cloneState(prev);
  const removed = discardFromHand(state, uid);
  if (!removed) return prev;
  emitEvent(state, 'CARD_DISCARDED', {
    cardId: removed.card.cardId,
    targetId: uid,
    source: { kind: 'hand_card', cardId: removed.card.cardId, slotIndex: removed.slotIndex },
  });
  refreshDerivedPreviews(state);
  return state;
}

/**
 * Rebuilds the turn from `turnBaseSnapshot` by deterministically replaying `records` in order.
 * `lastEvents` of each intermediate state holds exactly the events of the play that produced it.
 */
function replayActionsFromTurnBase(
  prevState: GameState,
  base: TurnBaseSnapshot,
  records: readonly TurnPlayedActionRecord[],
  onPlayed?: (record: TurnPlayedActionRecord, after: GameState) => void,
): { rebuilt: GameState; skippedPlayIds: string[] } {
  let rebuilt: GameState = {
    ...cloneCoreState(base),
    mode: prevState.mode,
    turnBaseSnapshot: base,
  };
  const skippedPlayIds: string[] = [];
  // Discards survive a policy undo. A card generated by an undone play no longer exists.
  const discards = prevState.turnDiscards ?? [];
  let cursor = 0;
  for (const [index, record] of records.entries()) {
    while (cursor < discards.length && discards[cursor].afterPlays <= index) {
      discardFromHand(rebuilt, discards[cursor++].uid);
    }
    if (record.uidCounterBefore !== undefined && record.uidCounterBefore > rebuilt.uidCounter) {
      rebuilt.uidCounter = record.uidCounterBefore;
    }
    const validation = validatePlayCardCore(rebuilt, record.cardUid, record.targets);
    if (!validation.playable) {
      skippedPlayIds.push(record.playId);
      continue;
    }
    rebuilt = executePlayCardUnchecked(
      rebuilt,
      record.cardUid,
      record.targets,
      true,
      { playId: record.playId, uidCounterBefore: record.uidCounterBefore },
      true,
    );
    onPlayed?.(record, rebuilt);
  }
  while (cursor < discards.length) discardFromHand(rebuilt, discards[cursor++].uid);
  return { rebuilt, skippedPlayIds };
}

export interface TurnPlayReplay {
  playId: string;
  cardId: CatalogCardId;
  events: GameEvent[];
}

/** What every card still standing this turn did, in play order (undone cards never appear). */
export function replayTurnPlays(state: GameState): TurnPlayReplay[] {
  if (!state.turnBaseSnapshot || state.turnPlayedActions.length === 0) return [];
  const plays: TurnPlayReplay[] = [];
  replayActionsFromTurnBase(state, state.turnBaseSnapshot, state.turnPlayedActions, (record, after) =>
    plays.push({ playId: record.playId, cardId: record.cardId, events: after.lastEvents }),
  );
  return plays;
}

/**
 * Chronological Cascade Undo: undo any undoable card played during the current turn
 * (staged short-term policy, ongoing regime/project, or newly deployed institution;
 * purged curses cannot be undone directly) AND cascade-retract all actions played
 * chronologically AFTER it (`idx, idx+1, ...`) by deterministically replaying only
 * earlier actions (`0 .. idx-1`) from `turnBaseSnapshot`.
 */
export function applyUndoPlayedPolicy(prevState: GameState, playId: string): GameState {
  if (prevState.phase !== 'PLAYER_ACTION' || prevState.outcome !== 'ongoing') {
    return prevState;
  }
  if (!prevState.turnBaseSnapshot) {
    return prevState;
  }
  const targetIdx = prevState.turnPlayedActions.findIndex((a) => a.playId === playId);
  if (targetIdx === -1) {
    return prevState;
  }
  const targetRecord = prevState.turnPlayedActions[targetIdx];
  if (!targetRecord.undoable) {
    return prevState;
  }

  const keptActions = prevState.turnPlayedActions.slice(0, targetIdx);
  const cascadedLaterPlayIds = prevState.turnPlayedActions
    .slice(targetIdx + 1)
    .map((a) => a.playId);
  const { rebuilt, skippedPlayIds } = replayActionsFromTurnBase(
    prevState,
    prevState.turnBaseSnapshot,
    keptActions,
  );

  const allCascadedPlayIds = [...skippedPlayIds, ...cascadedLaterPlayIds];

  rebuilt.uidCounter = Math.max(rebuilt.uidCounter, prevState.uidCounter);
  rebuilt.eventSeq = Math.max(rebuilt.eventSeq, prevState.eventSeq);
  rebuilt.eventGroupSeq = Math.max(rebuilt.eventGroupSeq, prevState.eventGroupSeq);
  rebuilt.lastEvents = [];
  rebuilt.turnBaseSnapshot = prevState.turnBaseSnapshot;

  const undoGroupId = nextEventGroup(rebuilt);
  emitEvent(rebuilt, 'POLICY_UNDONE', {
    groupId: undoGroupId,
    phase: 'player_play',
    source: { kind: 'hand_card', cardId: targetRecord.cardId },
    target: { kind: 'player_hq' },
    cardId: targetRecord.cardId,
    targetId: playId,
    detail: allCascadedPlayIds.length > 0 ? `cascaded:${allCascadedPlayIds.join(',')}` : undefined,
  });

  refreshDerivedPreviews(rebuilt);
  return rebuilt;
}

function installPlayerOngoing(
  state: GameState,
  card: CardDef,
  replaceInstanceId?: string,
  grantsCurseImmunity?: CurseCardId[],
  meta?: {
    groupId?: number;
    phase?: EventBeatPhase;
    source?: EventEntityRef;
    playedThisTurnPlayId?: string;
  },
  extra?: {
    projectProgress?: number;
    projectTarget?: number;
    blocksCurseInjections?: boolean;
    halvesPierceDamage?: boolean;
    policyDamageBonus?: number;
    preferredSlot?: number;
    isRateScaling?: boolean;
    rateValue?: number;
    rateMultiplier?: number;
    rateCap?: number;
    requiresDeficitRestraint?: boolean;
    policyQuotaDelta?: number;
    setsMinionQuotaZero?: boolean;
  },
): OngoingInstance {
  const autoReplaced = findAutoReplacedOngoing(state, card);
  let targetSlot: number;

  if (extra?.preferredSlot !== undefined && !getOccupiedPlayerSlots(state).includes(extra.preferredSlot)) {
    targetSlot = extra.preferredSlot;
  } else if (autoReplaced) {
    targetSlot = autoReplaced.slotIndex;
    removePlayerOngoingById(state, autoReplaced.instanceId, meta);
  } else if (getPlayerPersistentCount(state) >= MAX_PLAYER_BOARD_SLOTS && replaceInstanceId) {
    const freed = removePlayerPersistentById(state, replaceInstanceId, meta);
    targetSlot = freed ?? firstOpenSlot(getOccupiedPlayerSlots(state), MAX_PLAYER_BOARD_SLOTS);
  } else {
    targetSlot = firstOpenSlot(getOccupiedPlayerSlots(state), MAX_PLAYER_BOARD_SLOTS);
  }

  const inst: OngoingInstance = {
    instanceId: nextUid(state, 'ong'),
    cardId: card.id,
    side: 'player',
    name: card.name,
    tags: [...card.tags],
    forbidTags: [...(card.forbidTags ?? [])],
    grantsCurseImmunity,
    slotIndex: targetSlot < 0 ? 0 : targetSlot,
    playedThisTurnPlayId: meta?.playedThisTurnPlayId,
    projectProgress: extra?.projectProgress,
    projectTarget: extra?.projectTarget,
    projectCompleted: extra?.projectTarget ? false : undefined,
    blocksCurseInjections: extra?.blocksCurseInjections,
    halvesPierceDamage: extra?.halvesPierceDamage,
    policyDamageBonus: extra?.policyDamageBonus,
    isRateScaling: extra?.isRateScaling,
    rateValue: extra?.rateValue,
    rateMultiplier: extra?.rateMultiplier,
    rateCap: extra?.rateCap,
    requiresDeficitRestraint: extra?.requiresDeficitRestraint,
    policyQuotaDelta: extra?.policyQuotaDelta,
    setsMinionQuotaZero: extra?.setsMinionQuotaZero,
  };
  state.playerOngoing.push(inst);
  syncBoardDerivedFlags(state);
  emitEvent(state, 'REGIME_INSTALLED', {
    groupId: meta?.groupId,
    phase: meta?.phase ?? 'player_play',
    source: meta?.source ?? { kind: 'hand_card', cardId: card.id },
    target: {
      kind: 'player_ongoing',
      instanceId: inst.instanceId,
      slotIndex: inst.slotIndex,
      cardId: card.id,
    },
    cardId: card.id,
    targetId: inst.instanceId,
    projectProgress: inst.projectProgress,
    projectTarget: inst.projectTarget,
  });
  return inst;
}

function exhaustAllCursesInHand(
  state: GameState,
  meta?: { groupId?: number; phase?: EventBeatPhase; source?: EventEntityRef },
): number {
  const remaining: CardInstance[] = [];
  let purgedCount = 0;
  for (const c of state.hand) {
    if (isCurseCardId(c.cardId)) {
      state.exhaustPile.push(c.cardId);
      purgedCount += 1;
      emitEvent(state, 'CURSE_EXHAUSTED', {
        groupId: meta?.groupId,
        phase: meta?.phase ?? 'player_play',
        source: meta?.source,
        target: { kind: 'hand_card', cardId: c.cardId },
        cardId: c.cardId,
      });
    } else {
      remaining.push(c);
    }
  }
  state.hand = remaining;
  return purgedCount;
}

function exhaustAllCursesInHandAndDiscard(
  state: GameState,
  meta?: { groupId?: number; phase?: EventBeatPhase; source?: EventEntityRef },
): number {
  let purged = exhaustAllCursesInHand(state, meta);
  const keptDiscard: CatalogCardId[] = [];
  for (const cid of state.discardPile) {
    if (isCurseCardId(cid)) {
      state.exhaustPile.push(cid);
      purged += 1;
      emitEvent(state, 'CURSE_EXHAUSTED', {
        groupId: meta?.groupId,
        phase: meta?.phase ?? 'player_ongoing_tick',
        source: meta?.source,
        target: { kind: 'hand_card', cardId: cid },
        cardId: cid,
      });
    } else {
      keptDiscard.push(cid);
    }
  }
  state.discardPile = keptDiscard;
  return purged;
}

// A lesson stops after one clash. Use the campaign's spawn, curse cleanup, guard
// absorption and attacks, without advancing the campaign or dealing another hand.
export function resolvePracticeCombat(before: GameState, enemyId: EnemyMinionCardId): GameState {
  const opening = cloneState(before);
  spawnEnemyMinion(opening, enemyId, { groupId: nextEventGroup(opening) });
  const result = applyEndTurn(opening, true);
  result.lastEvents = [...opening.lastEvents, ...result.lastEvents];
  for (const stat of STAT_KEYS) result.stats[stat] = Math.max(0, result.stats[stat]);
  return result;
}

/**
 * Unified End-of-Turn Death Liquidation Block:
 * Removes all currently incapacitated enemy minions (and mother-collapsed tokens) together in ONE
 * contiguous `incapacitated_cleanup` group while strictly preserving each victim's true `killVariant`
 * (`overkill`, `chain_break` for guard/booster/spawner & collapsed tokens, `precision`, `boss_shatter`),
 * upgrading plain `precision` kills to `multi_sweep` only when >= 2 primary victims fell to the same AoE sweep.
 */
function liquidateIncapacitatedEnemies(
  state: GameState,
  previewOnly: boolean,
  stage: 'pre_enemy' | 'post_enemy',
): boolean {
  const incapacitatedEnemies = state.enemyMinions
    .filter((m) => !isEnemyMinionActive(m))
    .sort((a, b) => a.slotIndex - b.slotIndex);
  if (incapacitatedEnemies.length === 0) return false;

  state.enemyMinions = state.enemyMinions.filter(isEnemyMinionActive);
  syncBoardDerivedFlags(state);

  if (previewOnly) {
    return checkCrisisShattered(state, state.eventGroupSeq, 'incapacitated_cleanup', true);
  }

  const cleanupGroupId = nextEventGroup(state);
  const primaryCountByPlayId = new Map<string, number>();
  for (const em of incapacitatedEnemies) {
    if (em.collapsedByMotherId) continue;
    if (em.killedByPlayId) {
      primaryCountByPlayId.set(
        em.killedByPlayId,
        (primaryCountByPlayId.get(em.killedByPlayId) ?? 0) + 1,
      );
    }
  }

  for (const em of incapacitatedEnemies) {
    const collapsedIds = incapacitatedEnemies
      .filter((other) => other.collapsedByMotherId === em.instanceId)
      .map((other) => other.instanceId);
    const isCollapsedToken = Boolean(em.collapsedByMotherId);
    const baseVariant: KillVariant =
      em.killVariant ?? classifySingleKillVariant(em.enemyRole, em.overkillDamage ?? 0);
    const isSameAoESweep =
      !isCollapsedToken &&
      Boolean(em.killedByPlayId && (primaryCountByPlayId.get(em.killedByPlayId) ?? 0) >= 2);
    const variant: KillVariant =
      state.boss.power <= 0
        ? 'boss_shatter'
        : baseVariant === 'precision' && isSameAoESweep
          ? 'multi_sweep'
          : baseVariant;

    const mother = em.collapsedByMotherId
      ? incapacitatedEnemies.find((m) => m.instanceId === em.collapsedByMotherId)
      : undefined;
    const detail =
      stage === 'post_enemy'
        ? isCollapsedToken
          ? 'retaliation_mother_collapse'
          : 'retaliation_death'
        : isCollapsedToken
          ? 'mother_collapse'
          : 'incapacitated_death';

    emitEvent(state, 'MINION_KILLED', {
      groupId: cleanupGroupId,
      phase: 'incapacitated_cleanup',
      source: mother
        ? {
            kind: 'enemy_minion',
            instanceId: mother.instanceId,
            slotIndex: mother.slotIndex,
            cardId: mother.cardId,
          }
        : undefined,
      target: {
        kind: 'enemy_minion',
        instanceId: em.instanceId,
        slotIndex: em.slotIndex,
        cardId: em.cardId,
      },
      cardId: em.cardId,
      targetId: em.instanceId,
      killVariant: variant,
      overkillDamage: em.overkillDamage ?? 0,
      killedRole: em.enemyRole,
      collapsedTokenIds: collapsedIds.length > 0 ? collapsedIds : undefined,
      detail,
    });
  }

  return checkCrisisShattered(state, cleanupGroupId, 'incapacitated_cleanup', false);
}

/**
 * Steps 3, 4a, 4a-liquidation, 4b, 4c, 4c-liquidation, 5:
 * HAND_CLEANUP -> PLAYER TICKS & 2/2 PROJECTS & INSTITUTIONS ->
 * UNIFIED PRE-ENEMY DEATH LIQUIDATION -> SURVIVING ENEMY ATTACKS ->
 * UNIFIED POST-RETALIATION DEATH LIQUIDATION -> RESOLUTION_CHECK (-> next TURN_START)
 */
function applyEndTurn(prevState: GameState, previewOnly = false): GameState {
  if (prevState.phase !== 'PLAYER_ACTION' || prevState.outcome !== 'ongoing') {
    return prevState;
  }

  const state = cloneState(prevState);

  // Crisis Pressure already at 0 when the player signs off (finale deferred by PLAY_CARD): the win is
  // locked in before retained curses or surviving enemies get to act.
  if (state.mode !== 'tutorial' && state.boss.power <= 0) {
    if (liquidateIncapacitatedEnemies(state, previewOnly, 'pre_enemy')) return state;
    if (checkCrisisShattered(state, nextEventGroup(state), 'resolution', previewOnly)) return state;
  }

  // =========================================================================
  // STEP 3: Retained curse penalties
  state.turnDeal = undefined;
  // =========================================================================
  const mapper = getCountryMapper(state.country, state.stage, state.mode);
  for (const inst of state.hand) {
    const def = getCardDef(inst.cardId);
    if (def.category === 'curse' && def.curseSpec) {
      const groupId = nextEventGroup(state);
      const curseSource: EventEntityRef = { kind: 'hand_card', cardId: def.id };

      emitEvent(state, 'CURSE_RETAIN_PENALTY', {
        groupId,
        phase: 'hand_cleanup',
        source: curseSource,
        target: { kind: 'player_hq' },
        cameraCue: 'auto_tabletop',
        cardId: def.id,
      });

      if (def.curseSpec.retainStatDeltas) {
        for (const k of STAT_KEYS) {
          const d = def.curseSpec.retainStatDeltas[k] ?? 0;
          if (d !== 0) {
            state.stats[k] += d;
            emitEvent(state, 'STAT_CHANGE', {
              groupId,
              phase: 'hand_cleanup',
              source: curseSource,
              target: { kind: 'stat_statue', stat: k },
              cameraCue: 'statue_closeup',
              cardId: def.id,
              stat: k,
              amount: d,
              detail: 'curse_retain',
            });
          }
        }
      }
      if (def.curseSpec.retainBossPowerDelta) {
        state.boss.power += def.curseSpec.retainBossPowerDelta;
        emitEvent(state, 'BOSS_POWER_UP', {
          groupId,
          phase: 'hand_cleanup',
          source: curseSource,
          target: { kind: 'enemy_hq' },
          cardId: def.id,
          amount: def.curseSpec.retainBossPowerDelta,
          detail: 'curse_retain',
        });
      }
      if (def.curseSpec.retainAPDelta) {
        state.macro = applyAPDelta(
          state.macro,
          state.stats,
          def.curseSpec.retainAPDelta,
          def.id === 'curse_capital_flight' ? { reservePctDrain: 0.1 } : undefined,
          mapper,
        );
      }
    }
  }

  // =========================================================================
  // STEP 4a: Turn-Ward Wagers, Player Ongoing Regimes, 2-Step Projects & Active Institutions
  // =========================================================================
  if (state.turnWards?.emergencyDecreeActive) {
    const decreeGroupId = nextEventGroup(state);
    if (state.turnWards.killedEnemyThisTurn) {
      damageBossPower(state, 5, {
        groupId: decreeGroupId,
        phase: 'player_ongoing_tick',
        source: { kind: 'player_hq' },
        detail: 'emergency_decree_payoff',
      });
      if (checkCrisisShattered(state, decreeGroupId, 'player_ongoing_tick', previewOnly)) {
        return state;
      }
    } else {
      state.stats.CT -= 4;
      emitEvent(state, 'STAT_CHANGE', {
        groupId: decreeGroupId,
        phase: 'player_ongoing_tick',
        source: { kind: 'player_hq' },
        target: { kind: 'stat_statue', stat: 'CT' },
        cardId: 'gl_emergency_decree',
        stat: 'CT',
        amount: -4,
        detail: 'emergency_decree_miss',
      });
    }
  }

  syncBoardDerivedFlags(state);
  const playerOngoingSorted = [...state.playerOngoing].sort(
    (a, b) => a.slotIndex - b.slotIndex,
  );

  for (const o of playerOngoingSorted) {
    const groupId = nextEventGroup(state);
    const ongoingRef: EventEntityRef = {
      kind: 'player_ongoing',
      instanceId: o.instanceId,
      slotIndex: o.slotIndex,
      cardId: o.cardId,
    };

    const emitOngoingStat = (stat: StatKey, amount: number, detail = 'ongoing_tick'): void => {
      state.stats[stat] += amount;
      emitEvent(state, 'STAT_CHANGE', {
        groupId,
        phase: 'player_ongoing_tick',
        source: ongoingRef,
        target: { kind: 'stat_statue', stat },
        cardId: o.cardId,
        stat,
        amount,
        detail,
      });
    };

    switch (o.cardId) {
      case 'ar1_bcra_nationalize':
        emitEvent(state, 'ONGOING_TRIGGERED', {
          groupId,
          phase: 'player_ongoing_tick',
          source: ongoingRef,
          cardId: o.cardId,
          targetId: o.instanceId,
        });
        emitOngoingStat('CT', -6);
        state.macro = applyAPDelta(
          state.macro,
          state.stats,
          { ms: 1, piE: 3 },
          undefined,
          mapper,
        );
        break;

      case 'gl_capital_control':
        emitEvent(state, 'ONGOING_TRIGGERED', {
          groupId,
          phase: 'player_ongoing_tick',
          source: ongoingRef,
          cardId: o.cardId,
          targetId: o.instanceId,
        });
        emitOngoingStat('FS', 4);
        emitOngoingStat('RO', -3);
        break;

      case 'gl_policy_committee':
        emitEvent(state, 'ONGOING_TRIGGERED', {
          groupId,
          phase: 'player_ongoing_tick',
          source: ongoingRef,
          cardId: o.cardId,
          targetId: o.instanceId,
        });
        emitOngoingStat('CT', 3);
        emitOngoingStat('RO', 3);
        break;

      case 'intl_chile_copper_fund': {
        emitEvent(state, 'ONGOING_TRIGGERED', {
          groupId,
          phase: 'player_ongoing_tick',
          source: ongoingRef,
          cardId: o.cardId,
          targetId: o.instanceId,
        });
        const rate = o.rateValue ?? 4;
        emitOngoingStat('RO', rate);
        emitOngoingStat('FS', rate);
        if (!state.turnWards?.playedDeficitOrQuasi) {
          o.rateValue = Math.min(o.rateCap ?? 12, Math.ceil(rate * (o.rateMultiplier ?? 1.5)));
        }
        break;
      }

      case 'ar2_currency_board':
        emitEvent(state, 'ONGOING_TRIGGERED', {
          groupId,
          phase: 'player_ongoing_tick',
          source: ongoingRef,
          cardId: o.cardId,
          targetId: o.instanceId,
        });
        emitOngoingStat('CT', 5);
        if (!o.projectStalled) {
          advanceProjectInstance(state, o, 1, {
            groupId,
            phase: 'player_ongoing_tick',
            source: ongoingRef,
          });
        }
        break;

      case 'intl_germany_rentenmark':
        emitEvent(state, 'ONGOING_TRIGGERED', {
          groupId,
          phase: 'player_ongoing_tick',
          source: ongoingRef,
          cardId: o.cardId,
          targetId: o.instanceId,
        });
        emitOngoingStat('CT', 4);
        if (!o.projectStalled) {
          advanceProjectInstance(state, o, 1, {
            groupId,
            phase: 'player_ongoing_tick',
            source: ongoingRef,
          });
        }
        break;

      case 'ar1_austral_plan':
        emitEvent(state, 'ONGOING_TRIGGERED', {
          groupId,
          phase: 'player_ongoing_tick',
          source: ongoingRef,
          cardId: o.cardId,
          targetId: o.instanceId,
        });
        emitOngoingStat('CT', 4);
        if (!o.projectStalled) {
          advanceProjectInstance(state, o, 1, {
            groupId,
            phase: 'player_ongoing_tick',
            source: ongoingRef,
          });
        }
        break;

      case 'intl_chile_float':
        emitEvent(state, 'ONGOING_TRIGGERED', {
          groupId,
          phase: 'player_ongoing_tick',
          source: ongoingRef,
          cardId: o.cardId,
          targetId: o.instanceId,
        });
        emitOngoingStat('RO', 5);
        if (!o.projectStalled) {
          advanceProjectInstance(state, o, 1, {
            groupId,
            phase: 'player_ongoing_tick',
            source: ongoingRef,
          });
        }
        break;

      default:
        break;
    }

    if (checkCrisisShattered(state, groupId, 'player_ongoing_tick', previewOnly)) {
      return state;
    }
  }

  // Player Institutions (left-to-right: Securum healing, Tax Bureau Auto-Audit)
  const playerMinionsSorted = [...state.playerMinions].sort(
    (a, b) => a.slotIndex - b.slotIndex,
  );
  for (const pm of playerMinionsSorted) {
    if (pm.cardId === 'ar2_corralito_gate') continue;
    const def = getCardDef(pm.cardId);
    const te = def.minionSpec?.turnEnd;
    if (!te) continue;

    const groupId = nextEventGroup(state);
    const pmRef: EventEntityRef = {
      kind: 'player_minion',
      instanceId: pm.instanceId,
      slotIndex: pm.slotIndex,
      cardId: pm.cardId,
      stat: pm.guardStat,
    };

    emitEvent(state, 'MINION_TRIGGERED', {
      groupId,
      phase: 'player_minion_tick',
      source: pmRef,
      cardId: pm.cardId,
      targetId: pm.instanceId,
    });

    if (te.statDeltas) {
      for (const k of STAT_KEYS) {
        const d = te.statDeltas[k] ?? 0;
        if (d !== 0) {
          state.stats[k] += d;
          emitEvent(state, 'STAT_CHANGE', {
            groupId,
            phase: 'player_minion_tick',
            source: pmRef,
            target: { kind: 'stat_statue', stat: k },
            stat: k,
            amount: d,
            cardId: pm.cardId,
          });
        }
      }
    }
    if (te.bossPowerDelta) {
      if (te.bossPowerDelta < 0) {
        damageBossPower(state, -te.bossPowerDelta, {
          groupId,
          phase: 'player_minion_tick',
          source: pmRef,
        });
      } else {
        state.boss.power += te.bossPowerDelta;
        emitEvent(state, 'BOSS_POWER_UP', {
          groupId,
          phase: 'player_minion_tick',
          source: pmRef,
          target: { kind: 'enemy_hq' },
          amount: te.bossPowerDelta,
          cardId: pm.cardId,
        });
      }
    }
    if (te.selfHealOverShield) {
      const healAmt = scaleShieldGain(state, te.selfHealOverShield);
      if (healAmt > 0) {
        pm.hp += healAmt;
        emitEvent(state, 'SHIELD_FORTIFIED', {
          groupId,
          phase: 'player_minion_tick',
          source: pmRef,
          target: pmRef,
          cardId: pm.cardId,
          targetId: pm.instanceId,
          amount: healAmt,
        });
      }
    }
    if (te.healSelfShield) {
      const healAmt = scaleShieldGain(state, te.healSelfShield);
      if (healAmt > 0) {
        pm.hp += healAmt;
        emitEvent(state, 'SHIELD_FORTIFIED', {
          groupId,
          phase: 'player_minion_tick',
          source: pmRef,
          target: pmRef,
          cardId: pm.cardId,
          targetId: pm.instanceId,
          amount: healAmt,
        });
      }
    }
    if (te.autoStrikeLowestEnemy && te.autoStrikeLowestEnemy > 0) {
      const targetEnemy = state.enemyMinions
        .filter(isEnemyMinionActive)
        .sort((a, b) => a.hp - b.hp || a.slotIndex - b.slotIndex)[0];
      if (targetEnemy) {
        emitEvent(state, 'MINION_AUTO_ATTACK', {
          groupId,
          phase: 'player_minion_tick',
          source: pmRef,
          target: {
            kind: 'enemy_minion',
            instanceId: targetEnemy.instanceId,
            slotIndex: targetEnemy.slotIndex,
            cardId: targetEnemy.cardId,
          },
          cardId: pm.cardId,
          targetId: targetEnemy.instanceId,
          amount: te.autoStrikeLowestEnemy,
        });
        damageEnemyMinion(state, targetEnemy.instanceId, te.autoStrikeLowestEnemy, {
          groupId,
          phase: 'player_minion_tick',
          source: pmRef,
          playId: `auto_strike:${pm.instanceId}`,
        });
      }
    }
    if (def.apDelta?.perTurn) {
      state.macro = applyAPDelta(state.macro, state.stats, def.apDelta.perTurn, undefined, mapper);
    }

    if (checkCrisisShattered(state, groupId, 'player_minion_tick', previewOnly)) {
      return state;
    }
  }

  // =========================================================================
  // STEP 4a-END: UNIFIED PRE-ENEMY DEATH LIQUIDATION
  // Liquidates ALL enemies felled by player plays, 2/2 projects, institution auto-attacks,
  // and their mother-collapsed tokens together in ONE contiguous block BEFORE enemies act.
  // =========================================================================
  if (liquidateIncapacitatedEnemies(state, previewOnly, 'pre_enemy')) {
    return state;
  }

  // =========================================================================
  // STEP 4b: Surviving Enemy Cards Act (left-to-right; newly spawned tokens wait until next turn)
  // =========================================================================
  syncBoardDerivedFlags(state);
  const actingEnemies = state.enemyMinions
    .filter(isEnemyMinionActive)
    .sort((a, b) => a.slotIndex - b.slotIndex);

  for (const em of actingEnemies) {
    if (!isEnemyMinionActive(em)) continue;
    if (em.cardId === 'ar2_corralito_gate') continue;
    const def = getCardDef(em.cardId);
    const te = def.minionSpec?.turnEnd;
    if (!te) continue;

    const emRef: EventEntityRef = {
      kind: 'enemy_minion',
      instanceId: em.instanceId,
      slotIndex: em.slotIndex,
      cardId: em.cardId,
    };

    // Preserve exact TrainingGround tutorial arithmetic for lessons 1-3
    if (state.mode === 'tutorial') {
      const tutStrike =
        em.cardId === 'em_wage_price_spiral'
          ? { stat: 'CT' as const, amount: 10, surge: 4 }
          : em.cardId === 'em_bank_run_mob'
            ? { stat: 'FS' as const, amount: 13, surge: 3 }
            : null;
      if (tutStrike) {
        const atkGroup = nextEventGroup(state);
        emitEvent(state, 'ENEMY_MINION_ATTACK', {
          groupId: atkGroup,
          phase: 'enemy_minion_attack',
          source: emRef,
          target: { kind: 'player_hq', stat: tutStrike.stat },
          cameraCue: 'auto_tabletop',
          cardId: em.cardId,
          targetId: em.instanceId,
          stat: tutStrike.stat,
          amount: tutStrike.amount,
        });
        absorbPlayerDamage(state, tutStrike.stat, tutStrike.amount, {
          groupId: atkGroup,
          phase: 'enemy_minion_attack',
          source: emRef,
          previewOnly,
        });
        const surgeGroup = nextEventGroup(state);
        state.boss.power += tutStrike.surge;
        emitEvent(state, 'BOSS_POWER_UP', {
          groupId: surgeGroup,
          phase: 'enemy_minion_attack',
          source: emRef,
          target: { kind: 'enemy_hq' },
          amount: tutStrike.surge,
          cardId: em.cardId,
        });
        continue;
      }
    }

    // 1. Direct attacks (with escalation, booster aura, pierce/ward modifiers, and shield retaliation)
    if (te.damagePlayerStat) {
      for (const hit of te.damagePlayerStat) {
        if (!state.enemyMinions.some((m) => m.instanceId === em.instanceId && isEnemyMinionActive(m))) {
          break;
        }
        const hitPierce = Boolean(hit.pierceShield || em.pierceShield || def.minionSpec?.pierceShield);
        const finalDmg = computeEffectiveEnemyHitDamage(state, em, hit.amount, hitPierce);
        const groupId = nextEventGroup(state);
        emitEvent(state, 'ENEMY_MINION_ATTACK', {
          groupId,
          phase: 'enemy_minion_attack',
          source: emRef,
          target: { kind: 'player_hq', stat: hit.stat },
          cameraCue: 'auto_tabletop',
          cardId: em.cardId,
          targetId: em.instanceId,
          stat: hit.stat,
          amount: finalDmg,
          pierceShield: hitPierce || undefined,
        });
        absorbPlayerDamage(state, hit.stat, finalDmg, {
          groupId,
          phase: 'enemy_minion_attack',
          source: emRef,
          pierceShield: hitPierce,
          previewOnly,
        });
        if (checkCrisisShattered(state, groupId, 'enemy_minion_attack', previewOnly)) {
          return state;
        }
      }
    }

    // 1b. Shield-shatter attack (em_margin_call: hits all allied shields, +4 P per break, else fallback)
    if (te.shatterAllShieldsDmg && te.shatterAllShieldsDmg > 0) {
      const shields = state.playerMinions
        .filter((m) => Boolean(m.guardStat) && m.hp > 0)
        .sort((a, b) => a.slotIndex - b.slotIndex);
      if (shields.length > 0) {
        const groupId = nextEventGroup(state);
        const shatterDmg =
          te.shatterAllShieldsDmg + (em.escalatedBonus ?? 0) + (em.auraBuffBonus ?? 0);
        let brokenCount = 0;
        for (const sh of shields) {
          const shRef: EventEntityRef = {
            kind: 'player_minion',
            instanceId: sh.instanceId,
            slotIndex: sh.slotIndex,
            cardId: sh.cardId,
            stat: sh.guardStat,
          };
          const absorbed = Math.min(sh.hp, shatterDmg);
          sh.hp -= absorbed;
          emitEvent(state, 'ENEMY_MINION_ATTACK', {
            groupId,
            phase: 'enemy_minion_attack',
            source: emRef,
            target: shRef,
            cameraCue: 'auto_tabletop',
            cardId: em.cardId,
            targetId: sh.instanceId,
            amount: shatterDmg,
          });
          emitEvent(state, 'MINION_DAMAGED', {
            groupId,
            phase: 'enemy_minion_attack',
            source: emRef,
            target: shRef,
            cardId: sh.cardId,
            targetId: sh.instanceId,
            amount: absorbed,
          });
          if (sh.hp <= 0) {
            brokenCount += 1;
            const shIdx = state.playerMinions.findIndex((m) => m.instanceId === sh.instanceId);
            if (shIdx !== -1) state.playerMinions.splice(shIdx, 1);
            emitEvent(state, 'MINION_KILLED', {
              groupId,
              phase: 'enemy_minion_attack',
              source: emRef,
              target: shRef,
              cardId: sh.cardId,
              targetId: sh.instanceId,
              detail: 'shield_shattered',
            });
          }
        }
        if (brokenCount > 0 && te.shatterBrokenBossP && te.shatterBrokenBossP > 0) {
          const surge = brokenCount * te.shatterBrokenBossP;
          state.boss.power += surge;
          emitEvent(state, 'BOSS_POWER_UP', {
            groupId,
            phase: 'enemy_minion_attack',
            source: emRef,
            target: { kind: 'enemy_hq' },
            amount: surge,
            cardId: em.cardId,
            detail: 'shield_shatter_surge',
          });
        }
      } else if (te.shatterFallback) {
        if (te.shatterFallback.damagePlayerStat) {
          for (const hit of te.shatterFallback.damagePlayerStat) {
            const hitPierce = Boolean(hit.pierceShield);
            const finalDmg = computeEffectiveEnemyHitDamage(state, em, hit.amount, hitPierce);
            const groupId = nextEventGroup(state);
            emitEvent(state, 'ENEMY_MINION_ATTACK', {
              groupId,
              phase: 'enemy_minion_attack',
              source: emRef,
              target: { kind: 'player_hq', stat: hit.stat },
              cameraCue: 'auto_tabletop',
              cardId: em.cardId,
              targetId: em.instanceId,
              stat: hit.stat,
              amount: finalDmg,
              pierceShield: hitPierce || undefined,
            });
            absorbPlayerDamage(state, hit.stat, finalDmg, {
              groupId,
              phase: 'enemy_minion_attack',
              source: emRef,
              pierceShield: hitPierce,
              previewOnly,
            });
          }
        }
        if (te.shatterFallback.apDelta) {
          state.macro = applyAPDelta(
            state.macro,
            state.stats,
            te.shatterFallback.apDelta,
            undefined,
            mapper,
          );
        }
      }
    }

    // Verify attacker survived retaliation before secondary turn-end triggers
    if (!state.enemyMinions.some((m) => m.instanceId === em.instanceId && isEnemyMinionActive(m))) {
      continue;
    }

    // 2. Permanent per-turn escalation (em_fiscal_deficit +4 dmg/turn)
    if (te.escalateDamageDelta && te.escalateDamageDelta > 0) {
      const groupId = nextEventGroup(state);
      em.escalatedBonus = (em.escalatedBonus ?? 0) + te.escalateDamageDelta;
      emitEvent(state, 'ENEMY_ESCALATED', {
        groupId,
        phase: 'enemy_minion_attack',
        source: emRef,
        target: emRef,
        cardId: em.cardId,
        targetId: em.instanceId,
        amount: te.escalateDamageDelta,
      });
    }

    // 3. Infiltrator curse injection (blocked by gl_capital_control, or Securum vs em_credit_crunch)
    if (te.injectCurseId && !isEnemyCurseBlockedFor(state, em.cardId)) {
      const groupId = nextEventGroup(state);
      injectCurseToHandOrDeck(state, te.injectCurseId, {
        groupId,
        phase: 'enemy_minion_attack',
        source: emRef,
      });
    }

    // 4. Booster enemy heal (em_panic_rumor +4 HP to other active enemies)
    if (te.healOtherEnemies && te.healOtherEnemies > 0) {
      const others = state.enemyMinions.filter(
        (other) => other.instanceId !== em.instanceId && isEnemyMinionActive(other),
      );
      if (others.length > 0) {
        const groupId = nextEventGroup(state);
        for (const other of others) {
          const healAmt = Math.min(te.healOtherEnemies, Math.max(0, other.baseMaxHp - other.hp));
          if (healAmt > 0) {
            other.hp += healAmt;
            emitEvent(state, 'ENEMY_HEALED', {
              groupId,
              phase: 'enemy_minion_attack',
              source: emRef,
              target: {
                kind: 'enemy_minion',
                instanceId: other.instanceId,
                slotIndex: other.slotIndex,
                cardId: other.cardId,
              },
              cardId: other.cardId,
              targetId: other.instanceId,
              amount: healAmt,
            });
          }
        }
      }
    }

    // 5. Spawner token deployment (em_contagion_core -> em_panic_selloff, em_shadow_mint -> em_rogue_scrip)
    if (te.spawnEnemyId) {
      const groupId = nextEventGroup(state);
      spawnEnemyMinion(state, te.spawnEnemyId, {
        groupId,
        phase: 'enemy_minion_attack',
        source: emRef,
      });
    }

    // 6. Crisis Pressure surge
    if (te.bossPowerDelta && te.bossPowerDelta > 0) {
      const groupId = nextEventGroup(state);
      state.boss.power += te.bossPowerDelta;
      emitEvent(state, 'BOSS_POWER_UP', {
        groupId,
        phase: 'enemy_minion_attack',
        source: emRef,
        target: { kind: 'enemy_hq' },
        amount: te.bossPowerDelta,
        cardId: em.cardId,
      });
    }

    // 7. Enemy minion AP macro / T-account delta (e.g. em_credit_crunch, em_policy_gridlock, em_debt_spiral_core)
    if (te.apDelta) {
      state.macro = applyAPDelta(state.macro, state.stats, te.apDelta, undefined, mapper);
    }
  }

  // =========================================================================
  // STEP 4b-REGIMES: Enemy Ongoing Regimes Tick (Stagflation, Dollar Crunch)
  // =========================================================================
  const enemyOngoingSorted = [...state.enemyOngoing].sort((a, b) => a.slotIndex - b.slotIndex);
  for (const reg of enemyOngoingSorted) {
    const groupId = nextEventGroup(state);
    const regRef: EventEntityRef = {
      kind: 'enemy_ongoing',
      instanceId: reg.instanceId,
      slotIndex: reg.slotIndex,
      cardId: reg.cardId,
    };
    emitEvent(state, 'ONGOING_TRIGGERED', {
      groupId,
      phase: 'enemy_minion_attack',
      source: regRef,
      cardId: reg.cardId,
      targetId: reg.instanceId,
    });

    if (reg.cardId === 'em_regime_stagflation') {
      const rawDmg = reg.rateValue ?? 4;
      const dmg = isPierceHalved(state) ? Math.floor(rawDmg / 2) : rawDmg;
      absorbPlayerDamage(state, 'RO', dmg, {
        groupId,
        phase: 'enemy_minion_attack',
        source: regRef,
        pierceShield: true,
        previewOnly,
      });
      reg.rateValue = Math.ceil(rawDmg * (reg.rateMultiplier ?? 1.5));
    } else if (reg.cardId === 'em_regime_dollar_squeeze') {
      const dmg = isPierceHalved(state) ? 2 : 4;
      absorbPlayerDamage(state, 'FS', dmg, {
        groupId,
        phase: 'enemy_minion_attack',
        source: regRef,
        pierceShield: true,
        previewOnly,
      });
      state.macro = applyAPDelta(
        state.macro,
        state.stats,
        { res: -(reg.reserveDrainPerTurn ?? 8) },
        undefined,
        mapper,
      );
      const regressSteps = reg.regressProjectsPerTurn ?? 1;
      for (const po of state.playerOngoing) {
        if (po.projectTarget && !po.projectCompleted && (po.projectProgress ?? 0) > 0) {
          po.projectProgress = Math.max(0, (po.projectProgress ?? 0) - regressSteps);
          emitEvent(state, 'PROJECT_ADVANCED', {
            groupId,
            phase: 'enemy_minion_attack',
            source: regRef,
            target: {
              kind: 'player_ongoing',
              instanceId: po.instanceId,
              slotIndex: po.slotIndex,
              cardId: po.cardId,
            },
            cardId: po.cardId,
            targetId: po.instanceId,
            projectProgress: po.projectProgress,
            projectTarget: po.projectTarget,
            detail: 'project_regressed',
          });
        }
      }
    }
  }

  // =========================================================================
  // STEP 4c: Tutorial Boss Direct Attack ONLY (Campaign Enemy HQ is a Card-Playing Dealer!)
  // =========================================================================
  if (state.mode === 'tutorial' && state.boss.baseFactor > 0) {
    const groupId = nextEventGroup(state);
    const bossDmg = getEffectiveBossDamage(state);
    const bossRef: EventEntityRef = { kind: 'enemy_hq' };
    emitEvent(state, 'BOSS_ATTACK', {
      groupId,
      phase: 'boss_attack',
      source: bossRef,
      target: { kind: 'player_hq', stat: state.boss.targetStat },
      cameraCue: 'auto_tabletop',
      stat: state.boss.targetStat,
      amount: bossDmg,
    });
    absorbPlayerDamage(state, state.boss.targetStat, bossDmg, {
      groupId,
      phase: 'boss_attack',
      source: bossRef,
      previewOnly,
    });
  }

  // =========================================================================
  // STEP 4c-END: UNIFIED POST-RETALIATION DEATH LIQUIDATION
  // Liquidates any enemies felled by shield retaliations (and mother-collapsed tokens)
  // together in ONE contiguous block before Turn-End resolution / next wave drop-in.
  // =========================================================================
  if (liquidateIncapacitatedEnemies(state, previewOnly, 'post_enemy')) {
    return state;
  }

  // =========================================================================
  // STEP 5: RESOLUTION_CHECK (Stat Collapse / Early Shatter / Last-Turn Verdict)
  // =========================================================================
  for (const k of STAT_KEYS) {
    if (state.stats[k] > 100) state.stats[k] = 100;
  }

  if (previewOnly) return state;

  // Settlement completed: clear staged policies, undo history, wards, and played-this-turn markers
  state.stagedPolicyCards = [];
  state.turnPlayedActions = [];
  state.turnUndoablePlayIds = [];
  state.turnBaseSnapshot = null;
  state.turnWards = undefined;
  for (const o of state.playerOngoing) {
    if (o.playedThisTurnPlayId !== undefined) delete o.playedThisTurnPlayId;
  }
  for (const m of state.playerMinions) {
    if (m.playedThisTurnPlayId !== undefined) delete m.playedThisTurnPlayId;
  }

  state.macro = syncMacroWithStats(state.macro, state.stats, mapper);
  pushHistorySnapshot(state, state.subturn);

  // 5a. Defeat on any vital statue <= 0
  const deadStat = STAT_KEYS.find((k) => state.stats[k] <= 0);
  if (deadStat) {
    const groupId = nextEventGroup(state);
    state.outcome = 'defeat';
    state.defeatReason = deadStat;
    state.defeatDetail =
      deadStat === 'CT'
        ? {
            en: 'Inflation Control (CT) fell to 0 — hyperinflation undermined domestic currency stability.',
            zh: '通胀控制（CT）降至 0，通胀失控导致本币丧失基本职能。',
          }
        : deadStat === 'FS'
          ? {
              en: 'Financial Stability (FS) fell to 0 — concentrated withdrawals exhausted banking reserves.',
              zh: '金融稳定（FS）降至 0，集中提现耗尽了商业银行准备金。',
            }
          : {
              en: 'Real Output (RO) fell to 0 — severe contraction halted macroeconomic policy.',
              zh: '实体产出（RO）降至 0，经济深度衰退导致政策无法继续执行。',
            };
    state.phase = 'OUTCOME';
    emitEvent(state, 'OUTCOME_REACHED', {
      groupId,
      phase: 'resolution',
      target: { kind: 'stat_statue', stat: deadStat },
      cameraCue: 'statue_closeup',
      outcome: 'defeat',
      stat: deadStat,
      defeatReason: deadStat,
      detail: 'stat_collapse',
    });
    refreshDerivedPreviews(state);
    return state;
  }

  // 5b. Early Shatter Victory if P <= 0
  if (checkCrisisShattered(state, nextEventGroup(state), 'resolution', false)) {
    return state;
  }

  // 5c. Last turn's verdict: Clean Victory vs. Pyrrhic Victory vs. TRUE FAILURE (Crisis Uncontrolled!)
  if (isLastTurn(state)) {
    const groupId = nextEventGroup(state);
    if (state.boss.power > state.boss.maxControlP) {
      state.outcome = 'defeat';
      state.defeatReason = 'CRISIS_UNCONTROLLED';
      state.defeatDetail = {
        en: `Final Crisis Pressure (${state.boss.power}) exceeded the Collapse Threshold (${state.boss.maxControlP}). The crisis could not be contained.`,
        zh: `第 ${state.subturn} 回合结束时，危机压力（${state.boss.power}）超过失控红线（${state.boss.maxControlP}），危机未能得到控制。`,
      };
      state.phase = 'OUTCOME';
      emitEvent(state, 'OUTCOME_REACHED', {
        groupId,
        phase: 'resolution',
        source: { kind: 'enemy_hq' },
        cameraCue: 'boss_loom',
        outcome: 'defeat',
        defeatReason: 'CRISIS_UNCONTROLLED',
        amount: state.boss.power,
        detail: 'crisis_uncontrolled',
      });
      refreshDerivedPreviews(state);
      return state;
    }

    const isClean = state.boss.power <= state.boss.targetP;
    state.outcome = isClean ? 'clean_victory' : 'pyrrhic_victory';
    state.victoryReason = isClean ? 'CRISIS_CONTAINED' : 'NARROW_SURVIVAL';
    state.phase = 'OUTCOME';
    emitEvent(state, 'OUTCOME_REACHED', {
      groupId,
      phase: 'resolution',
      outcome: state.outcome,
      victoryReason: state.victoryReason,
      amount: state.boss.power,
    });
    refreshDerivedPreviews(state);
    return state;
  }

  // Otherwise advance to next subturn and execute Step 1 TURN_START (Enemy HQ deals next wave)
  state.subturn = (state.subturn + 1) as SubturnNumber;
  runTurnStart(state);
  return state;
}

/** Regimes tied to an earlier historical era that retire automatically upon entering modern stages */
const ERA_RETIRED_REGIMES_BY_NEXT_STAGE: Partial<Record<StageNumber, Set<CatalogCardId>>> = {
  3: new Set(['ar1_bcra_nationalize', 'ar1_austral_plan', 'ar2_currency_board']),
  4: new Set(['ar1_bcra_nationalize', 'ar1_austral_plan', 'ar2_currency_board']),
};

/**
 * Computes exact R8 Stage N -> Stage N+1 preview (Option 1 Historical Reset vs. Option 2 Carry-Over).
 */
export function computeCarryOverPreview(endState: GameState): CarryOverPreview {
  const nextStage: StageNumber = hasNextStage(endState.country, endState.stage, endState.mode)
    ? ((endState.stage + 1) as StageNumber)
    : endState.stage;
  const nextCfg = getStageConfig(nextStage, endState.country, endState.mode);

  const minionBonuses: Stats = {
    CT: 5 * endState.playerMinions.filter((m) => m.guardStat === 'CT').length,
    FS: 5 * endState.playerMinions.filter((m) => m.guardStat === 'FS').length,
    RO: 5 * endState.playerMinions.filter((m) => m.guardStat === 'RO').length,
  };
  const omniCount = endState.playerMinions.filter((m) => m.guardStat === 'ALL').length;
  if (omniCount > 0) {
    const lowestStat = [...STAT_KEYS].sort((a, b) => endState.stats[a] - endState.stats[b])[0];
    minionBonuses[lowestStat] += 5 * omniCount;
  }

  const carriedStats: Stats = {
    CT: Math.min(100, Math.max(15, endState.stats.CT) + minionBonuses.CT),
    FS: Math.min(100, Math.max(15, endState.stats.FS) + minionBonuses.FS),
    RO: Math.min(100, Math.max(15, endState.stats.RO) + minionBonuses.RO),
  };

  const bossCarryPenalty =
    endState.outcome === 'pyrrhic_victory'
      ? Math.min(10, Math.ceil((endState.boss.power - endState.boss.targetP) / 2))
      : 0;
  const carriedBossPower = nextCfg.boss.power + bossCarryPenalty;

  const carriedCurses: CurseCardId[] = [
    ...endState.drawPile,
    ...endState.discardPile,
    ...endState.hand.map((c) => c.cardId),
  ].filter(isCurseCardId);

  const retiredSet =
    endState.mode === 'historical' ? ERA_RETIRED_REGIMES_BY_NEXT_STAGE[nextStage] : undefined;
  const retainedRegimes = endState.playerOngoing
    .filter((o) => !retiredSet?.has(o.cardId))
    .map((o) => ({ ...o }));

  return {
    option1HistoricalReset: {
      stats: { ...nextCfg.initialStats },
      bossPower: nextCfg.boss.power,
      retainedRegimes: [],
      carriedCurses: [],
    },
    option2CarryOver: {
      stats: carriedStats,
      minionBonuses,
      bossPower: carriedBossPower,
      bossCarryPenalty,
      retainedRegimes,
      needsRegimeSelection: retainedRegimes.length >= 3,
      carriedCurses,
    },
  };
}

/**
 * Executes the R8 Stage N -> Stage N+1 transition (Historical Reset or Carry-Over).
 */
export function transitionToNextStage(
  endState: GameState,
  choice: TransitionChoice,
  modeOverride?: GameMode,
): GameState {
  const mode = modeOverride ?? endState.mode;
  const randomMode = isRandomMode(mode);
  const nextStage: StageNumber = hasNextStage(endState.country, endState.stage, mode)
    ? ((endState.stage + 1) as StageNumber)
    : endState.stage;

  if (choice.type === 'historical_reset') {
    const nextSeed = randomMode
      ? mixSeed((endState.rngSeed ^ 0x9e3779b9) >>> 0)
      : endState.rngSeed;
    return createInitialState(nextStage, mode, nextSeed, endState.country);
  }

  const preview = computeCarryOverPreview({ ...endState, mode });
  const country = endState.country;
  const nextCfg = getStageConfig(nextStage, country, mode);
  const opt2 = preview.option2CarryOver;

  let keptRegimes = opt2.retainedRegimes;
  if (keptRegimes.length >= 3) {
    if (choice.keepOngoingInstanceIds && choice.keepOngoingInstanceIds.length > 0) {
      keptRegimes = keptRegimes
        .filter((o) => choice.keepOngoingInstanceIds!.includes(o.instanceId))
        .slice(0, 2);
    } else {
      keptRegimes = keptRegimes.slice(0, 2);
    }
  }
  keptRegimes = keptRegimes.map((o, idx) => ({
    ...o,
    tags: [...o.tags],
    forbidTags: [...o.forbidTags],
    slotIndex: idx,
    playedThisTurnPlayId: undefined,
  }));

  const deckBase = randomMode ? ALL_PLAYER_DECK_CARDS : nextCfg.freeDeckBase;
  // The held copies already cross the stage boundary in the hand.
  const deckPool: CatalogCardId[] = [
    ...deckBase,
    ...endState.drawPile.filter(isCurseCardId),
    ...endState.discardPile.filter(isCurseCardId),
  ];
  const shuffleSeed = randomMode
    ? mixSeed((endState.rngSeed ^ 0x9e3779b9) >>> 0)
    : endState.rngSeed;
  const shuffled = shuffleDeterministic(deckPool, shuffleSeed);
  const generatedWaves = randomMode
    ? generateRandomEnemyWaves(nextStage, nextCfg.subturns.length, mixSeed(shuffled.nextSeed ^ 0x51f15e5))
    : null;
  const nextRngSeed = generatedWaves ? generatedWaves.nextSeed : shuffled.nextSeed;

  const stats: Stats = { ...opt2.stats };
  const macro = createInitialMacroState(nextStage, stats, getCountryMapper(country, nextStage, mode));

  const state: GameState = {
    country,
    stage: nextStage,
    subturn: 1,
    mode,
    phase: 'PLAYER_ACTION',
    outcome: 'ongoing',
    stats,
    turnStartStats: { ...stats },
    turnPlayerStatCons: { CT: 0, FS: 0, RO: 0 },
    turnPlayerStatGains: { CT: 0, FS: 0, RO: 0 },
    stagedPolicyCards: [],
    turnPlayedActions: [],
    turnUndoablePlayIds: [],
    turnBaseSnapshot: null,
    boss: {
      ...nextCfg.boss,
      power: opt2.bossPower,
      nextTurnPIncrease: nextCfg.subturns[1].bossPowerIncrease,
      nextTurnSpawnId:
        generatedWaves?.waves[1]?.[0] ?? getSubturnWaveIds(nextCfg.subturns[1])[0],
    },
    minionPlaysLeft: 1,
    policyPlaysLeft: 3,
    hand: endState.hand.map((c) => ({ ...c })),
    drawPile: shuffled.items,
    discardPile: [],
    exhaustPile: [],
    playerMinions: [],
    enemyMinions: [],
    playerOngoing: keptRegimes,
    enemyOngoing: [],
    completedProjectTags: [],
    completedProjectIds: [],
    macro,
    historyTrace: [],
    lastEvents: [],
    eventSeq: endState.eventSeq,
    eventGroupSeq: endState.eventGroupSeq,
    uidCounter: endState.uidCounter,
    rngSeed: nextRngSeed,
    routeBranch: 'A',
    turnHeadline: nextCfg.subturns[0].headline,
    turnYearLabel: nextCfg.subturns[0].yearLabel,
    nextEnemyWavePreview: [],
    enemyNextAction: endState.enemyNextAction,
    randomEnemyWaves: generatedWaves?.waves,
  };

  pushHistorySnapshot(state, 0);
  runTurnStart(state);
  return state;
}

/** Backward-compatible alias for Stage 1 -> Stage 2 transition callers */
export const transitionToStage2 = transitionToNextStage;

/**
 * Helper to jump cleanly to any available stage subturn in Historical Mode.
 */
export function buildDemoJumpState(
  stage: StageNumber,
  subturn: SubturnNumber,
  route: 'A' | 'B' = 'A',
  country: CountryId = 'argentina',
): GameState {
  let state = createInitialState(stage, 'historical', undefined, country);

  const playByCardId = (
    cardId: CatalogCardId,
    targets?: PlayTargetSelection,
  ): void => {
    if (state.outcome !== 'ongoing') return;
    const inst = state.hand.find((c) => c.cardId === cardId);
    if (!inst) return;
    state = applyPlayCard(state, inst.uid, targets);
  };

  const findEnemyId = (cardId: EnemyMinionCardId): string | undefined =>
    state.enemyMinions.find((m) => m.cardId === cardId && isEnemyMinionActive(m))?.instanceId;

  /** The turns before the last one, per stage. Argentina's second stage can also take the reform route. */
  type DemoStep = CatalogCardId | [CatalogCardId, EnemyMinionCardId | 'BOSS'];
  const scripts: Record<CountryId, Partial<Record<StageNumber, DemoStep[][]>>> = {
    argentina: {
      1: [
        ['ar1_bcra_nationalize', 'ar1_price_commission', ['gl_deficit_print', 'em_credit_downgrade']],
        ['ar1_rodrigazo_adjust', 'gl_tax_bureau', 'intl_brazil_urv'],
        ['gl_clearing_house', ['gl_fx_intervene', 'em_credit_crunch'], 'gl_ela_window'],
        [['gl_debt_restructure', 'em_debt_spiral_core'], ['gl_fiscal_austerity', 'em_policy_gridlock'], 'intl_germany_kfw'],
        ['ar1_austral_plan', ['gl_fx_intervene', 'em_capital_strike'], ['gl_price_control', 'em_fiscal_deficit']],
      ],
      2: route === 'B' ? [
        ['gl_reserve_pool', ['gl_deficit_print', 'em_sovereign_debt'], 'ar2_currency_board', 'intl_brazil_urv'],
        [['gl_fx_intervene', 'em_bank_run_mob'], ['gl_reserve_release', 'em_margin_call'], 'gl_clearing_house', ['gl_fiscal_austerity', 'em_bank_run_mob']],
        ['ar2_imf_blindaje', ['gl_fiscal_austerity', 'em_capital_strike'], ['gl_debt_restructure', 'em_capital_strike']],
        ['intl_chile_float', 'intl_sweden_securum', ['gl_debt_restructure', 'em_debt_spiral_core']],
      ] : [
        ['ar2_currency_board', 'gl_reserve_pool'],
        [['gl_fx_intervene', 'em_bank_run_mob'], ['gl_fiscal_austerity', 'em_margin_call']],
        ['ar2_imf_blindaje', ['gl_debt_restructure', 'em_fiscal_deficit'], 'intl_chile_copper_fund'],
        ['ar2_patacones', ['gl_debt_restructure', 'em_debt_spiral_core']],
      ],
      3: [
        ['gl_clearing_house', ['gl_deficit_print', 'em_fiscal_deficit'], ['gl_price_control', 'em_panic_rumor']],
        ['intl_germany_dm_reform', ['gl_debt_restructure', 'em_vulture_fund'], 'gl_capital_control'],
        ['ar2_imf_blindaje', ['gl_rate_hike', 'em_margin_call'], ['gl_fx_intervene', 'em_credit_crunch']],
      ],
      4: [
        ['gl_emergency_decree', ['gl_fiscal_austerity', 'em_policy_gridlock'], 'intl_germany_dm_reform', ['gl_zero_deficit_anchor', 'em_capital_strike']],
        ['intl_chile_float', 'gl_clearing_house', 'gl_forward_guidance', ['gl_debt_restructure', 'em_debt_spiral_core']],
      ],
    },
    germany: {
      1: [
        ['gl_tax_bureau', ['gl_rate_hike', 'em_fiscal_deficit'], ['gl_debt_restructure', 'em_panic_rumor']],
        [['gl_fiscal_austerity', 'em_credit_downgrade'], ['gl_debt_restructure', 'em_wage_price_spiral'], 'intl_brazil_urv'],
        [['gl_fx_intervene', 'em_fiscal_deficit'], 'intl_germany_rentenmark', ['gl_deficit_print', 'em_shadow_mint']],
      ],
      2: [
        [['gl_debt_restructure', 'em_supply_bottleneck'], ['gl_fx_intervene', 'em_supply_bottleneck'], ['gl_deficit_print', 'em_shadow_mint']],
        ['intl_germany_kfw', ['gl_rate_hike', 'em_shadow_mint'], ['gl_fx_intervene', 'em_credit_downgrade'], ['curse_black_fx', 'em_parallel_dollar']],
      ],
    },
    zimbabwe: {
      1: [
        [['gl_fiscal_austerity', 'em_fiscal_deficit'], 'gl_tax_bureau', ['gl_fx_intervene', 'em_shadow_mint']],
        [['gl_rate_hike', 'em_parallel_dollar'], 'gl_capital_control', ['gl_debt_restructure', 'em_vulture_fund']],
        [['gl_price_control', 'BOSS'], ['gl_fx_intervene', 'em_shadow_mint'], ['gl_debt_restructure', 'em_shadow_mint']],
      ],
      2: [
        ['gl_reserve_pool', ['gl_debt_restructure', 'em_bank_run_mob'], ['gl_fx_intervene', 'em_flight_wave']],
        [['intl_swiss_ela', 'em_contagion_core'], ['gl_fiscal_austerity', 'em_contagion_core'], 'intl_swiss_swap_line'],
      ],
    },
  };
  for (const turn of (scripts[country][stage] ?? []).slice(0, subturn - 1)) {
    for (const step of turn) {
      const [cardId, enemyCardId] = typeof step === 'string' ? [step, undefined] : step;
      playByCardId(cardId, {
        enemyTargetId: enemyCardId && enemyCardId !== 'BOSS' ? findEnemyId(enemyCardId) : undefined,
        targetBoss: enemyCardId === 'BOSS' || undefined,
        shieldTargetId: state.playerMinions[0]?.instanceId,
      });
    }
    // Leave space for the next scripted demonstration, including enemy injections.
    for (const card of state.hand.slice(0, -3)) state = applyDiscardCard(state, card.uid);
    if (state.outcome === 'ongoing') state = applyEndTurn(state);
  }

  return state;
}

/** Engine actions, plus the battle screen's option to hold the P = 0 finale back until END_TURN. */
export type GameReducerAction =
  | GameAction
  | (Extract<GameAction, { type: 'PLAY_CARD' }> & { deferCrisisShatter?: boolean });

/**
 * Pure deterministic reducer for all game actions.
 */
export function gameReducer(state: GameState, action: GameReducerAction): GameState {
  switch (action.type) {
    case 'INIT_STAGE':
      return createInitialState(
        action.stage,
        action.mode,
        action.seed,
        action.country ?? state.country,
      );

    case 'PLAY_CARD':
      return applyPlayCard(
        state,
        action.cardUid,
        action.targets,
        'deferCrisisShatter' in action && action.deferCrisisShatter,
      );

    case 'DISCARD_CARD':
      return applyDiscardCard(state, action.cardUid);

    case 'UNDO_PLAYED_POLICY':
      return applyUndoPlayedPolicy(state, action.playId);

    case 'END_TURN':
      return applyEndTurn(state);

    case 'TRANSITION_TO_STAGE_2':
    case 'TRANSITION_TO_NEXT_STAGE':
      return transitionToNextStage(state, action.choice);

    case 'SET_MODE': {
      const next = cloneState(state);
      next.mode = action.mode;
      refreshDerivedPreviews(next);
      return next;
    }

    case 'JUMP_DEMO_POINT':
      return buildDemoJumpState(
        action.stage,
        action.subturn,
        action.route ?? 'A',
        action.country ?? state.country,
      );

    default:
      return state;
  }
}
