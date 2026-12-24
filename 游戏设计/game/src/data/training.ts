import { createInitialState, resolvePracticeCombat } from '../engine/reducer';
import { CARD_CATALOG } from '../engine/cards';
import type { BilingualText, StatKey, Stats, EnemyMinionCardId, GameEvent, GameState } from '../engine/types';

export type TrainingLesson = 1 | 2 | 3;
export type TrainingId = 'practice_guidance' | 'practice_relief' | 'practice_hike'
  | 'practice_credit' | 'practice_reserves' | 'practice_flight';

export interface TrainingCard {
  id: TrainingId;
  lesson: TrainingLesson;
  kind: 'policy' | 'unit' | 'curse';
  name: BilingualText;
  cost: Partial<Stats>;
  effect: BilingualText;
  artPath: string;
  gain?: Partial<Stats>;
  guard?: Partial<Stats>;
  pressureCut?: number;
  retain?: { FS: number; pressure: number };
}

// Only the artwork is shared with the campaign. Practice IDs cannot enter a campaign deck.
export const TRAINING_CARDS: readonly TrainingCard[] = [
  {
    id: 'practice_guidance', lesson: 1, kind: 'policy',
    name: { zh: '稳价指引', en: 'Price Guidance' },
    artPath: CARD_CATALOG.ar1_indep_charter_draft.artPath,
    cost: {}, gain: { CT: 6 },
    effect: { zh: '通胀控制（CT）+6', en: 'Inflation Control (CT) +6' },
  },
  {
    id: 'practice_relief', lesson: 1, kind: 'policy',
    name: { zh: '短期补贴', en: 'Price Relief' },
    artPath: CARD_CATALOG.gl_price_control.artPath,
    cost: { CT: 4 }, guard: { CT: 8 },
    effect: { zh: '抵挡本回合 8 点 CT 扣减', en: 'Block 8 CT loss this turn' },
  },
  {
    id: 'practice_hike', lesson: 2, kind: 'policy',
    name: { zh: '小幅加息', en: 'Rate Increase' },
    artPath: CARD_CATALOG.gl_rate_hike.artPath,
    cost: { RO: 10 }, gain: { CT: 8 }, pressureCut: 6,
    effect: { zh: '通胀控制（CT）+8（第 3 局同时使 P -6）', en: 'Inflation Control (CT) +8 (also P -6 in Game 3)' },
  },
  {
    id: 'practice_credit', lesson: 2, kind: 'policy',
    name: { zh: '定向信贷', en: 'Targeted Credit' },
    artPath: CARD_CATALOG.gl_ela_window.artPath,
    cost: { CT: 3 }, gain: { RO: 6 },
    effect: { zh: '实体产出（RO）+6', en: 'Real Output (RO) +6' },
  },
  {
    id: 'practice_reserves', lesson: 3, kind: 'unit',
    name: { zh: '应急准备金', en: 'Reserve Vault' },
    artPath: CARD_CATALOG.gl_reserve_pool.artPath,
    cost: { RO: 8 }, guard: { FS: 20 },
    effect: { zh: '部署 20 点 FS 护盾，抵挡 FS 扣减', en: 'Deploy a 20 HP shield blocking FS loss' },
  },
  {
    id: 'practice_flight', lesson: 3, kind: 'curse',
    name: { zh: '资本外逃', en: 'Capital Flight' },
    artPath: CARD_CATALOG.curse_capital_flight.artPath,
    cost: { CT: 6 }, retain: { FS: 10, pressure: 6 },
    effect: { zh: '留在手牌，回合末无视护盾 FS -10、P +6；打出即移出本局', en: 'If held: Turn End FS -10 (bypasses shields), P +6; play to remove' },
  },
];

interface Exercise {
  title: BilingualText;
  brief: BilingualText;
  attack: BilingualText;
  stats: Partial<Stats>;
  target: StatKey;
  enemy: EnemyMinionCardId;
  openingPressure: number;
  hand: TrainingId[];
}

export const TRAINING_LESSONS: Record<TrainingLesson, Exercise> = {
  1: {
    title: { zh: '稳住物价', en: 'Stabilize Prices' },
    brief: {
      zh: '通胀控制（CT）反映稳住物价的能力。出牌直接扣减对应指标，回合末还需承受冲击。请确保结算后 CT 大于 0。',
      en: 'Inflation Control (CT) measures price stability. Card costs are deducted from your indicators before end-of-turn impacts. Keep CT above 0.',
    },
    attack: { zh: '物价上涨', en: 'Price Surge' },
    stats: { CT: 12 }, target: 'CT', enemy: 'em_wage_price_spiral', openingPressure: 6,
    hand: ['practice_guidance', 'practice_relief'],
  },
  2: {
    title: { zh: '兼顾产出', en: 'Protect Production' },
    brief: {
      zh: '实体产出（RO）反映生产与就业水平。加息有助于稳住物价，但会消耗产出。普通牌的费用不可使任一指标降至 0 或以下。',
      en: 'Real Output (RO) tracks production and jobs. Raising rates stabilizes prices at the cost of output. Ordinary card costs cannot take any indicator to 0 or below.',
    },
    attack: { zh: '通胀反弹', en: 'Inflation Rebound' },
    stats: { CT: 10, RO: 10 }, target: 'CT', enemy: 'em_wage_price_spiral', openingPressure: 0,
    hand: ['practice_relief', 'practice_credit', 'practice_hike'],
  },
  3: {
    title: { zh: '应对挤兑', en: 'Contain a Bank Run' },
    brief: {
      zh: '金融稳定（FS）反映银行兑付提款的能力。本局每 1 点危机压力（P）造成 1 点 FS 扣减。滞留负面牌先于常规冲击结算且无视护盾，打出清除需消耗 1 次政策行动。',
      en: 'Financial Stability (FS) tracks banks’ ability to meet withdrawals. Each point of Crisis Pressure (P) deducts 1 FS here. Hold-penalty cards trigger first and bypass shields; playing to remove one uses 1 Policy Action.',
    },
    attack: { zh: '银行挤兑', en: 'Bank Run' },
    stats: { CT: 8, RO: 16, FS: 12 }, target: 'FS', enemy: 'em_bank_run_mob', openingPressure: 15,
    hand: ['practice_reserves', 'practice_flight', 'practice_credit', 'practice_hike'],
  },
};

export const TRAINING_TARGET = 12;
export const TRAINING_LIMIT = 18;

export function trainingCard(id: TrainingId): TrainingCard {
  return TRAINING_CARDS.find(card => card.id === id)!;
}


const sourceCards = new Map(Object.values(CARD_CATALOG).map(card => [card.artPath, card]));
export const trainingSource = (card: TrainingCard) => sourceCards.get(card.artPath)!;

// Replay only the player's practice actions. The ordinary combat reducer owns enemy damage.
function position(lesson: TrainingLesson, played: TrainingId[]) {
  const exercise = TRAINING_LESSONS[lesson];
  const keys = Object.keys(exercise.stats) as StatKey[];
  const stats = { ...exercise.stats };
  let pressure = exercise.openingPressure;
  let policies = 3;
  let units = 1;
  const available = new Set(exercise.hand);
  const canPlay = (card: TrainingCard) =>
    available.has(card.id) && (card.kind === 'unit' ? units : policies) > 0 &&
    keys.every(key => stats[key]! > (card.cost[key] ?? 0));

  for (const id of played) {
    const card = trainingCard(id);
    if (!canPlay(card)) throw new Error('Illegal practice play: ' + id);
    available.delete(id);
    if (card.kind === 'unit') units--;
    else policies--;
    for (const key of keys) stats[key] = stats[key]! - (card.cost[key] ?? 0) + (card.gain?.[key] ?? 0);
    if (lesson === 3) pressure -= card.pressureCut ?? 0;
  }
  return {keys,stats,pressure,policies,units,available,canPlay};
}

function playEvents(state: GameState, lesson: TrainingLesson, played: TrainingId[]) {
  state.lastEvents = [];
  state.eventSeq = 0;
  state.eventGroupSeq = played.length;
  if (!played.length) return;
  const card = trainingCard(played[played.length - 1]);
  const cardId = trainingSource(card).id;
  const previous = position(lesson, played.slice(0,-1));
  // Reserve one sequence range per play so rewinding the lesson always resets the camera.
  state.eventSeq = (played.length - 1) * 10;
  function emit(event: Omit<GameEvent,'seq'>) {
    state.lastEvents.push({groupId:played.length, phase:'player_play', cardId, seq:++state.eventSeq, ...event});
  }
  emit({type:'CARD_PLAYED'});
  if (card.kind === 'curse') emit({type:'CURSE_PURGED'});
  const guard = state.playerMinions.find(m => m.instanceId === card.id);
  if (guard) emit({type:'MINION_SUMMONED',targetId:guard.instanceId,
    target:{kind:'player_minion',slotIndex:guard.slotIndex,instanceId:guard.instanceId,cardId}});
  for (const stat of previous.keys) {
    const amount = state.stats[stat] - previous.stats[stat]!;
    if (amount) emit({type:'STAT_CHANGE',stat,amount,cameraCue:'statue_closeup'});
  }
  if (previous.pressure > state.boss.power)
    emit({type:'BOSS_DAMAGED',amount:previous.pressure-state.boss.power});
}

export function trainingTurn(lesson: TrainingLesson, played: TrainingId[]) {
  const exercise = TRAINING_LESSONS[lesson];
  const {keys,stats,policies,units,pressure,available,canPlay} = position(lesson,played);
  const state = createInitialState(1,'tutorial');
  state.stats = { CT:60, RO:60, FS:60, ...stats };
  state.enemyMinions = [];
  state.drawPile = [];
  state.boss = {...state.boss, name:exercise.attack, power:pressure, targetStat:exercise.target,
    baseFactor:1, targetP:TRAINING_TARGET, maxControlP:TRAINING_LIMIT};
  state.minionPlaysLeft = lesson === 3 ? units : 0;
  state.policyPlaysLeft = policies;
  state.hand = Array.from(available, uid => ({uid,cardId:trainingSource(trainingCard(uid)).id}));
  for (const id of played) {
    const card = trainingCard(id);
    const hp = card.guard?.[exercise.target];
    if (hp) state.playerMinions.push({instanceId:id,cardId:trainingSource(card).id,side:'player',name:card.name,
      hp,baseMaxHp:hp,guardStat:exercise.target,slotIndex:2,tags:[],temporary:true});
  }
  playEvents(state,lesson,played);
  const resolved = resolvePracticeCombat(state,exercise.enemy);
  const events = resolved.lastEvents;
  const damage = resolved.boss.power;
  const absorbed = events.reduce((n,e) => n+(e.absorbedAmount ?? 0),0);
  const loss = events.reduce((n,e) => e.type === 'HQ_HIT' ? n+(e.amount ?? 0) : n,0);
  const incoming = loss + absorbed;
  const curse = Array.from(available,trainingCard).find(card => card.retain)?.retain;
  const final = resolved.stats;
  const won = keys.every(k => final[k] > 0) && (lesson !== 3 || damage <= TRAINING_LIMIT);
  const clean = won && (lesson !== 3 || damage <= TRAINING_TARGET);
  const previewStats = (id: TrainingId) => position(lesson,[...played,id]).stats;
  return { keys,stats,final,policies,units,pressure,damage,incoming,absorbed,loss,curse,canPlay,won,clean,
    state,resolved,previewStats };
}
