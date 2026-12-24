import { CARD_CATALOG } from '../engine/cards';
import type { CardDef, CardId, GameState, LanguageMode, PlayValidation, StatKey, Stats } from '../engine/types';
import {
  TRAINING_LESSONS, TRAINING_LIMIT, TRAINING_TARGET, trainingCard, trainingTurn, trainingSource,
  type TrainingCard, type TrainingId, type TrainingLesson,
} from './training';

export interface PracticeView {
  lesson: TrainingLesson;
  visibleStats: StatKey[];
  faces: Partial<Record<CardId, CardDef>>;
  guiding: boolean;
  resolving: boolean;
}

// Only presentation uses the source card ID. Practice actions run against their own ID and ledger.
export function practiceFace(card: TrainingCard, lesson: TrainingLesson): CardDef {
  const source = trainingSource(card);
  const effect = card.id === 'practice_hike' ? {
    zh: '通胀控制（CT）+8' + (lesson === 3 ? '，危机压力（P）-6' : ''),
    en: 'Inflation Control (CT) +8' + (lesson === 3 ? ', Crisis Pressure (P) -6' : ''),
  } : card.effect;
  const note = card.kind === 'curse'
    ? { zh: '滞留负面牌先于常规冲击结算且无视护盾，打出清除消耗 1 次政策行动。', en: 'Hold-penalty cards trigger first and bypass shields. Playing to remove one uses 1 Policy Action.' }
    : card.kind === 'unit' ? { zh: '机构牌消耗独立的机构行动次数。', en: 'Unit cards use a separate Unit Action.' }
    : { zh: '普通牌的费用不可使任一指标降至 0 或以下。', en: 'Ordinary card costs cannot reduce any indicator to 0 or below.' };
  return {
    ...source, originLabel:{zh:"训练专用",en:"Training only"}, name:card.name, cost:card.cost, category:card.kind === 'unit' ? 'entity_shield' : card.kind === 'curse' ? 'curse' : 'instant',
    frameType:card.kind, typeLabel:card.kind === 'policy' ? {zh:'政策', en:'Policy'} : source.typeLabel,
    subtitle:{ zh:'训练专用牌',en:'Training' }, isShock:false, isMilestone:false,
    historyNote:note, historicalNote:note, effectSummary:effect, effectLinesZh:[effect.zh], effectLinesEn:[effect.en],
    socketPreview: card.kind === 'unit' ? {rightHp:20, guardStat:'FS'} : undefined,
    minionSpec: source.minionSpec && card.kind === 'unit' ? {...source.minionSpec, hp:20} : undefined,
  };
}

export function practiceDesk(lesson: TrainingLesson, played: TrainingId[], lang: LanguageMode = 'bilingual') {
  const turn = trainingTurn(lesson,played);
  const exercise = TRAINING_LESSONS[lesson];
  const faces: PracticeView['faces'] = {};
  const validations: Record<string, PlayValidation> = {};
  const {state,resolved} = turn;
  const stats = state.stats;
  const loss: Stats = {CT:0, FS:0, RO:0};
  for (const key of turn.keys) loss[key] = stats[key] - turn.final[key];
  const enemy = CARD_CATALOG[exercise.enemy];
  const spec = enemy.minionSpec!;
  if (lesson !== 3) {
    const note = { zh:'回合末：通胀控制（CT）−10', en:'Turn End: Inflation Control (CT) −10' };
    const history = {zh:'物价上涨推高工资诉求，工资上升又进一步推高生产成本与物价，形成通胀螺旋。',en:'Rising prices push wage demands higher, which raises production costs and prices in turn.'};
    faces[exercise.enemy] = {...enemy, subtitle:exercise.attack, effectSummary:note,
      effectLinesZh:[note.zh],effectLinesEn:[note.en],historyNote:history,historicalNote:history};
  }
  const shown = faces[exercise.enemy] ?? enemy;
  state.enemyNextAction = {
    activeMinionIntents:[], upcomingDropCard:{cardId:exercise.enemy,name:enemy.name,subtitle:shown.subtitle,
      typeLabel:enemy.typeLabel,effectSummary:shown.effectSummary,effectLinesZh:shown.effectLinesZh,
      effectLinesEn:shown.effectLinesEn,hp:spec.hp,tauntBoss:!!spec.tauntBoss,nextSubturn:1,
      yearLabel: lang === 'en' ? exercise.attack.en : exercise.attack.zh,bossPowerSurge:spec.turnEnd?.bossPowerDelta ?? 0},
    projectedTurnEndNetDamage:loss,
    bossAttack:{targetStat:exercise.target, rawDamage:turn.incoming, shieldAbsorbed:turn.absorbed,
      netStatueDamage:turn.loss, bossPowerNow:turn.pressure,bossPowerAfterMinions:turn.damage},
    crisisThreshold:{currentP:turn.pressure,projectedFinalP:turn.damage,targetP:TRAINING_TARGET,maxControlP:TRAINING_LIMIT,
      status:turn.damage > TRAINING_LIMIT ? 'uncontrolled' : turn.damage > TRAINING_TARGET ? 'strained' : 'contained'},
  };
  resolved.enemyNextAction = {...state.enemyNextAction, upcomingDropCard:null,
    projectedTurnEndNetDamage:{CT:0,FS:0,RO:0},
    bossAttack:{...state.enemyNextAction.bossAttack,netStatueDamage:0}};
  for (const uid of exercise.hand) {
    const card = trainingCard(uid);
    const face = practiceFace(card,lesson);
    faces[face.id] = face;
    if (played.includes(uid)) continue;
    const playable = turn.canPlay(card);
    validations[uid] = {
      playable, needsRegimeReplace:false, costPreview:card.cost,
      afterStats:playable ? {...stats,...turn.previewStats(uid)} : stats,
      dangerStats:playable ? [] : Object.keys(card.cost) as StatKey[],
      reason:playable ? undefined : 'INSUFFICIENT_STAT',
      reasonText:playable ? undefined : { zh:'费用不足',en:'Insufficient stat' },
      validEnemyTargetIds:[],canTargetBoss:false,validShieldTargetIds:[],
      recommendedChartTab:face.apChartTab,
    };
  }
  return {state,resolved,validations,turn,faces};
}
