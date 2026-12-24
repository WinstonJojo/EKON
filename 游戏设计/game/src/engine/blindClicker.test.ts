import {
  ARGENTINA_STAGES,
  ALL_CATALOG_CARD_IDS,
  CARD_CATALOG,
  CORRALITO_GATE_TOKEN,
  SUBTURN_BRIEFINGS,
  createInitialState,
  gameReducer,
  getAvailableStages,
  getChartSocialImpact,
  getStageConfig,
  getSubturnBriefing,
  previewCardPlay,
} from './index';
import { GERMANY_STAGES, ZIMBABWE_STAGES } from './comparisonCampaigns';
import { CARD_ART_MAP } from '../data/artManifest';
import {
  ARGENTINA_SCENARIO,
  COUNTRY_SCENARIOS,
  getScenarioCardTooltip,
  getStageBannedCardTooltips,
  getStageSignatureCardTooltips,
} from '../data/scenarios';
import { TRAINING_CARDS } from '../data/training';
import { TRAINING_GUIDE } from '../data/trainingGuide';
import type {
  APChartId,
  CountryId,
  GameMode,
  GameState,
  PlayTargetSelection,
  StageNumber,
} from './types';

function assertOk(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(`Assertion failed: ${message}`);
  }
}

function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function getAllPersistentIds(state: GameState): string[] {
  return [
    ...state.playerOngoing.map((o) => o.instanceId),
    ...state.playerMinions.map((m) => m.instanceId),
  ];
}

/** Bot A: Purely passive — hits End Turn immediately every turn */
function runPassiveBot(
  country: CountryId,
  stage: StageNumber,
  mode: GameMode,
  seed: number,
): GameState {
  let state = createInitialState(stage, mode, seed, country);
  let safety = 0;
  while (state.outcome === 'ongoing' && safety < 10) {
    state = gameReducer(state, { type: 'END_TURN' });
    safety += 1;
  }
  return state;
}

/** Bot B: Left-to-right blind clicker — plays first playable card until none playable, then End Turn */
function runLeftToRightBlindBot(
  country: CountryId,
  stage: StageNumber,
  mode: GameMode,
  seed: number,
): GameState {
  let state = createInitialState(stage, mode, seed, country);
  let safety = 0;
  while (state.outcome === 'ongoing' && safety < 10) {
    let acted = true;
    let plays = 0;
    while (acted && plays < 6 && state.outcome === 'ongoing') {
      acted = false;
      for (const inst of state.hand) {
        const val = previewCardPlay(state, inst.uid);
        if (val.playable) {
          const targets: PlayTargetSelection = {};
          if (val.validEnemyTargetIds.length > 0) {
            targets.enemyTargetId = val.validEnemyTargetIds[0];
          }
          if (val.validShieldTargetIds.length > 0) {
            targets.shieldTargetId = val.validShieldTargetIds[0];
          }
          state = gameReducer(state, { type: 'PLAY_CARD', cardUid: inst.uid, targets });
          acted = true;
          plays += 1;
          break;
        } else if (val.needsBoardSlotReplace) {
          const ids = getAllPersistentIds(state);
          if (ids.length > 0) {
            state = gameReducer(state, {
              type: 'PLAY_CARD',
              cardUid: inst.uid,
              targets: { replacePersistentInstanceId: ids[0] },
            });
            acted = true;
            plays += 1;
            break;
          }
        }
      }
    }
    if (state.outcome === 'ongoing') {
      state = gameReducer(state, { type: 'END_TURN' });
    }
    safety += 1;
  }
  return state;
}

/** Bot C: Random blind clicker — clicks random playable cards with random targets */
function runRandomBlindBot(
  country: CountryId,
  stage: StageNumber,
  mode: GameMode,
  seed: number,
): GameState {
  const rand = lcg(seed * 7919 + stage * 131 + country.length * 17);
  let state = createInitialState(stage, mode, seed, country);
  let safety = 0;
  while (state.outcome === 'ongoing' && safety < 10) {
    let plays = 0;
    while (plays < 6 && state.outcome === 'ongoing') {
      const candidates = state.hand
        .map((inst) => ({ inst, val: previewCardPlay(state, inst.uid) }))
        .filter(
          (x) =>
            x.val.playable ||
            (x.val.needsBoardSlotReplace && getAllPersistentIds(state).length > 0),
        );

      if (candidates.length === 0) break;
      const pick = candidates[Math.floor(rand() * candidates.length)];
      const targets: PlayTargetSelection = {};
      if (pick.val.needsBoardSlotReplace) {
        const ids = getAllPersistentIds(state);
        targets.replacePersistentInstanceId = ids[Math.floor(rand() * ids.length)];
      }
      if (pick.val.validEnemyTargetIds.length > 0) {
        targets.enemyTargetId =
          pick.val.validEnemyTargetIds[Math.floor(rand() * pick.val.validEnemyTargetIds.length)];
      } else if (pick.val.canTargetBoss) {
        targets.targetBoss = true;
      }
      if (pick.val.validShieldTargetIds.length > 0) {
        targets.shieldTargetId =
          pick.val.validShieldTargetIds[Math.floor(rand() * pick.val.validShieldTargetIds.length)];
      }
      const next = gameReducer(state, {
        type: 'PLAY_CARD',
        cardUid: pick.inst.uid,
        targets,
      });
      if (next === state) break;
      state = next;
      plays += 1;
    }
    if (state.outcome === 'ongoing') {
      state = gameReducer(state, { type: 'END_TURN' });
    }
    safety += 1;
  }
  return state;
}

/** Bot D: Tactical beam-search player verifying clean winnability across all 3 countries */
function scoreTacticalState(st: GameState): number {
  if (st.outcome === 'defeat') return -100000;
  if (st.outcome === 'clean_victory') {
    return (
      100000 +
      (st.victoryReason === 'CRISIS_SHATTERED' ? 20000 : 0) -
      st.boss.power * 50 +
      st.stats.CT +
      st.stats.FS +
      st.stats.RO
    );
  }
  if (st.outcome === 'pyrrhic_victory') {
    return 50000 - st.boss.power * 50 + st.stats.CT + st.stats.FS + st.stats.RO;
  }
  const endSim = gameReducer(st, { type: 'END_TURN' });
  if (endSim.outcome === 'defeat') return -50000 - endSim.boss.power * 50;
  if (endSim.outcome === 'clean_victory') {
    return 90000 + (endSim.victoryReason === 'CRISIS_SHATTERED' ? 15000 : 0) - endSim.boss.power * 50;
  }
  if (endSim.outcome === 'pyrrhic_victory') return 45000 - endSim.boss.power * 50;
  const endMin = Math.min(endSim.stats.CT, endSim.stats.FS, endSim.stats.RO);
  const alive = endSim.enemyMinions.filter((m) => !m.incapacitated && m.hp > 0);
  const threat = alive.reduce(
    (s, m) =>
      s +
      m.hp * 2.5 +
      (m.enemyRole === 'booster' ? 25 : 0) +
      (m.enemyRole === 'spawner' ? 20 : 0) +
      (m.enemyRole === 'escalator' ? 20 : 0),
    0,
  );
  const proj = endSim.playerOngoing.reduce((s, o) => s + (o.projectProgress ?? 0) * 180, 0);
  return (
    -endSim.boss.power * 18 +
    endSim.stats.CT * 2 +
    endSim.stats.FS * 2 +
    endSim.stats.RO * 2 +
    endMin * 6 -
    threat +
    proj
  );
}

function runTacticalBot(country: CountryId, stage: StageNumber): GameState {
  let st = createInitialState(stage, 'historical', 42, country);
  const maxTurns = getStageConfig(stage, country).subturns.length;
  for (let t = 0; t < maxTurns && st.outcome === 'ongoing'; t++) {
    let beam: GameState[] = [st];
    let best = st;
    let bestSc = scoreTacticalState(st);
    for (let step = 0; step < 6; step++) {
      const nextBeam: Array<{ s: GameState; sc: number }> = [];
      for (const cur of beam) {
        if (cur.outcome !== 'ongoing') continue;
        for (const inst of cur.hand) {
          const val = previewCardPlay(cur, inst.uid);
          if (!val.playable) continue;
          const eTargets = val.validEnemyTargetIds.length > 0 ? val.validEnemyTargetIds : [undefined];
          const sTarget = val.validShieldTargetIds[0];
          const combos: PlayTargetSelection[] = eTargets.map((et) => ({
            enemyTargetId: et,
            shieldTargetId: sTarget,
          }));
          if (val.canTargetBoss) combos.push({ targetBoss: true, shieldTargetId: sTarget });
          for (const targets of combos) {
            const nxt = gameReducer(cur, { type: 'PLAY_CARD', cardUid: inst.uid, targets });
            if (nxt === cur) continue;
            const sc = scoreTacticalState(nxt);
            if (sc > bestSc) {
              bestSc = sc;
              best = nxt;
            }
            nextBeam.push({ s: nxt, sc });
          }
        }
      }
      nextBeam.sort((a, b) => b.sc - a.sc);
      beam = nextBeam.slice(0, 8).map((x) => x.s);
      if (beam.length === 0) break;
    }
    st = best;
    if (st.outcome === 'ongoing') {
      // Discard excess unplayed non-curse cards so the next 5-card historical hand never overflows HAND_LIMIT (10)
      for (const card of st.hand.slice(0, -4)) {
        if (CARD_CATALOG[card.cardId].category !== 'curse') {
          st = gameReducer(st, { type: 'DISCARD_CARD', cardUid: card.uid });
        }
      }
      st = gameReducer(st, { type: 'END_TURN' });
    }
  }
  return st;
}

console.log('=== Policy Card V4 — Multi-Country Difficulty, Blind-Clicker & Metadata Audit ===\n');

// ---------------------------------------------------------------------------
// 1. Card Metadata Strict V4 Verification (<= 7 Chinese chars, zero adjectives,
//    zero RPG/MOBA slang, causal historyNote, 45/45 unique art, multi-line effects)
// ---------------------------------------------------------------------------
const BANNED_TITLE_ADJECTIVES = [
  '恶性',
  '紧急',
  '严厉',
  '强力',
  '极高危',
  '深邃',
  '致命',
  '惨烈',
  '宏大',
  '绝望',
  '崩盘的',
  '惨胜',
  '创纪录',
  '短暂',
  '疯狂',
  '剧烈',
  '极端',
];

const BANNED_RPG_SLANG = ['德鲁伊', 'Sniper', 'Buffer', 'Debuffer', 'AOE', '肉盾', '吸血'];

function assertNoBannedAdjectives(label: string, text: string): void {
  for (const adj of BANNED_TITLE_ADJECTIVES) {
    assertOk(
      !text.includes(adj),
      `Text "${text}" (${label}) must NOT contain evaluative adjective "${adj}"`,
    );
  }
}

function assertNoRpgSlang(label: string, text: string): void {
  for (const slang of BANNED_RPG_SLANG) {
    assertOk(
      !new RegExp(slang, 'i').test(text),
      `Text "${text}" (${label}) must NOT contain RPG/MOBA slang "${slang}"`,
    );
  }
}

for (const cardId of ALL_CATALOG_CARD_IDS) {
  const card = CARD_CATALOG[cardId];
  assertOk(
    card.name.zh.length >= 1 && card.name.zh.length <= 7,
    `Card ${cardId} Chinese title "${card.name.zh}" must be <= 7 chars (got ${card.name.zh.length})`,
  );
  assertOk(
    /^[\u4e00-\u9fff]+$/.test(card.name.zh),
    `Card ${cardId} Chinese title "${card.name.zh}" must contain clean Chinese characters only`,
  );
  assertNoBannedAdjectives(`card:${cardId}`, card.name.zh);
  assertNoBannedAdjectives(`cardSubtitle:${cardId}`, card.subtitle.zh);
  assertNoRpgSlang(`card:${cardId}.name.zh`, card.name.zh);
  assertNoRpgSlang(`card:${cardId}.name.en`, card.name.en);
  assertNoRpgSlang(`card:${cardId}.subtitle.zh`, card.subtitle.zh);
  assertNoRpgSlang(`card:${cardId}.subtitle.en`, card.subtitle.en);
  assertNoRpgSlang(`card:${cardId}.effectSummary.zh`, card.effectSummary.zh);
  assertNoRpgSlang(`card:${cardId}.effectSummary.en`, card.effectSummary.en);
  assertNoRpgSlang(`card:${cardId}.historyNote.zh`, card.historyNote.zh);
  assertNoRpgSlang(`card:${cardId}.historyNote.en`, card.historyNote.en);
  if (card.roleBadge) {
    assertNoRpgSlang(`card:${cardId}.roleBadge.zh`, card.roleBadge.zh);
    assertNoRpgSlang(`card:${cardId}.roleBadge.en`, card.roleBadge.en);
  }
  assertOk(
    card.name.en.trim().length > 0 && card.name.en.length <= 18,
    `Card ${cardId} English title "${card.name.en}" should be concise (<= 18 chars)`,
  );
  assertOk(
    card.typeLabel.zh.length >= 1 && card.typeLabel.zh.length <= 3 && card.typeLabel.en.length >= 2,
    `Card ${cardId} must have concise typeLabel`,
  );
  assertOk(
    card.effectSummary.zh.length > 0 && card.effectSummary.en.length > 0,
    `Card ${cardId} must have bilingual effectSummary`,
  );
  assertOk(
    card.effectLinesZh.length >= 2 && card.effectLinesZh.length <= 2 &&
      card.effectLinesEn.length >= 2 && card.effectLinesEn.length <= 2,
    `Card ${cardId} must have clean 2-line effectLinesZh & effectLinesEn`,
  );
  assertOk(
    card.historyNote.zh.length >= 50 && card.historyNote.en.length >= 90,
    `Card ${cardId} must have rich causal 2-3 sentence historyNote (got zh=${card.historyNote.zh.length}, en=${card.historyNote.en.length})`,
  );
  assertOk(
    card.apChartTab === 'macro_dual' ||
      card.apChartTab === 't_account' ||
      card.apChartTab === 'fisher_lf',
    `Card ${cardId} must have valid apChartTab`,
  );
  // Single-stat cost rule for all player & curse cards
  const activeCostKeys = Object.values(card.cost).filter((v) => (v ?? 0) > 0);
  assertOk(
    activeCostKeys.length <= 1,
    `Card ${cardId} must follow single-stat cost rule (got ${JSON.stringify(card.cost)})`,
  );
}
for (const tc of TRAINING_CARDS) {
  assertNoRpgSlang(`training:${tc.id}.name.en`, tc.name.en);
  assertNoRpgSlang(`training:${tc.id}.name.zh`, tc.name.zh);
  assertNoRpgSlang(`training:${tc.id}.effect.en`, tc.effect.en);
  assertNoRpgSlang(`training:${tc.id}.effect.zh`, tc.effect.zh);
}
assertOk(
  CORRALITO_GATE_TOKEN.name.zh.length >= 1 && CORRALITO_GATE_TOKEN.name.zh.length <= 7,
  `Token card "${CORRALITO_GATE_TOKEN.name.zh}" must be <= 7 chars`,
);
assertNoBannedAdjectives('token:corralito_gate', CORRALITO_GATE_TOKEN.name.zh);
assertNoRpgSlang('token:corralito_gate', CORRALITO_GATE_TOKEN.effectSummary.en);
assertOk(
  CORRALITO_GATE_TOKEN.historyNote.zh.length >= 50 && CORRALITO_GATE_TOKEN.historyNote.en.length >= 90,
  'CORRALITO_GATE_TOKEN must have rich causal historyNote',
);

// Audit stage & boss titles across ALL THREE COUNTRIES for zero banned adjectives
for (const [label, country, stages] of [
  ['AR', 'argentina', ARGENTINA_STAGES],
  ['DE', 'germany', GERMANY_STAGES],
  ['ZW', 'zimbabwe', ZIMBABWE_STAGES],
] as const) {
  for (const stg of getAvailableStages(country)) {
    const cfg = stages[stg];
    assertOk(cfg, `${label} stage ${stg} config present`);
    assertNoBannedAdjectives(`${label}.stage${stg}.title`, cfg.title.zh);
    assertNoBannedAdjectives(`${label}.stage${stg}.boss`, cfg.boss.name.zh);
    for (const st of cfg.subturns) {
      assertNoBannedAdjectives(`${label}.stage${stg}.t${st.subturn}.headline`, st.headline.zh);
      assertOk(
        (st.spawnEnemyIds?.length ?? 1) >= 2,
        `${label} S${stg}.T${st.subturn} must deal a multi-enemy wave (>= 2 enemies)`,
      );
    }
  }
}
assertNoBannedAdjectives('scenario.superEvent.title', ARGENTINA_SCENARIO.superEvent!.title.zh);
assertNoBannedAdjectives('scenario.superEvent.subtitle', ARGENTINA_SCENARIO.superEvent!.subtitle.zh);

// 63/63 Unique Card Artwork Audit (62 catalog + 1 Corralito Gate token)
const seenArtPaths = new Set<string>();
const seenArtKeys = new Set<string>();
for (const cardId of ALL_CATALOG_CARD_IDS) {
  const card = CARD_CATALOG[cardId];
  assertOk(
    card.artPath === CARD_ART_MAP[cardId],
    `Card ${cardId} artPath (${card.artPath}) must match CARD_ART_MAP (${CARD_ART_MAP[cardId]})`,
  );
  assertOk(!seenArtPaths.has(card.artPath), `Duplicate card artPath for ${cardId}: ${card.artPath}`);
  assertOk(!seenArtKeys.has(card.artKey), `Duplicate card artKey for ${cardId}: ${card.artKey}`);
  seenArtPaths.add(card.artPath);
  seenArtKeys.add(card.artKey);
  assertOk(
    card.effectSummary.zh === card.effectLinesZh.join('\n') &&
      card.effectSummary.en === card.effectLinesEn.join('\n'),
    `Card ${cardId} effectSummary must equal newline-joined effectLines`,
  );
}
assertOk(
  CORRALITO_GATE_TOKEN.artPath === CARD_ART_MAP.ar2_corralito_gate &&
    !seenArtPaths.has(CORRALITO_GATE_TOKEN.artPath) &&
    !seenArtKeys.has(CORRALITO_GATE_TOKEN.artKey),
  'CORRALITO_GATE_TOKEN must have its own unique artPath & artKey',
);
seenArtPaths.add(CORRALITO_GATE_TOKEN.artPath);
assertOk(seenArtPaths.size === 63, `Expected 63 unique card artworks, got ${seenArtPaths.size}`);

// Chapter 6.2 Gate 1: Automated 4:3 (512x384) WebP aspect-ratio hard lock across all 63 card artworks
const publicArtRoot = new URL('../../public/', import.meta.url);
const ascii = new TextDecoder('ascii');
function readWebpSize(buf: Uint8Array): { width: number; height: number } {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const chunk = ascii.decode(buf.subarray(12, 16));
  if (chunk === 'VP8X' && buf.length >= 30) {
    return {
      width: 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16)),
      height: 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16)),
    };
  }
  if (chunk === 'VP8 ' && buf.length >= 30) {
    return {
      width: view.getUint16(26, true) & 0x3fff,
      height: view.getUint16(28, true) & 0x3fff,
    };
  }
  if (chunk === 'VP8L' && buf.length >= 25) {
    const bits = view.getUint32(21, true);
    return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
  }
  throw new Error(`Unsupported WebP chunk "${chunk}"`);
}
const nodeFs = (await import('node:' + 'fs')) as { readFileSync: (url: URL) => Uint8Array };
for (const relArtPath of seenArtPaths) {
  const bytes = nodeFs.readFileSync(new URL(relArtPath, publicArtRoot));
  assertOk(
    ascii.decode(bytes.subarray(0, 4)) === 'RIFF' && ascii.decode(bytes.subarray(8, 12)) === 'WEBP',
    `Invalid WebP header on ${relArtPath}`,
  );
  const { width, height } = readWebpSize(bytes);
  assertOk(
    Math.abs(width / height - 4 / 3) < 0.02 && width === 512 && height === 384,
    `Card art ${relArtPath} violates 4:3 (512x384) gate: got ${width}x${height}`,
  );
}

console.log(
  `[PASS] All ${ALL_CATALOG_CARD_IDS.length} catalog cards + 1 token satisfy <=7 Chinese chars, single-stat cost, 2-line text, zero RPG slang, zero banned adjectives & 63/63 unique 4:3 (512x384) art`,
);

// Thunder Briefings & Training Guide audit
for (const b of Object.values(SUBTURN_BRIEFINGS)) {
  assertOk(b.headlineZh.length >= 2 && b.headlineZh.length <= 7, `Briefing ${b.key} headline <= 7 chars`);
  assertNoBannedAdjectives(`briefing:${b.key}`, b.headlineZh);
  assertOk(b.bodyZh.length >= 40 && b.bodyEn.length >= 60, `Briefing ${b.key} has vivid body`);
  assertOk(b.durationSec >= 6 && b.durationSec <= 15, `Briefing ${b.key} duration clamped [6,15]`);
}
for (const stage of getAvailableStages('argentina')) {
  for (const { subturn } of ARGENTINA_STAGES[stage].subturns) {
    const modes: GameMode[] = stage <= 2 && subturn <= 4 ? ['historical', 'random', 'tutorial'] : ['historical', 'tutorial'];
    for (const mode of modes) {
      const b = getSubturnBriefing(stage, subturn, mode);
      assertOk(b.headlineZh.length <= 7 && b.durationSec >= 6 && b.durationSec <= 15 && b.bodyZh.length > 35, `Invalid SubturnBriefing S${stage}.${subturn}`);
    }
  }
}
assertOk(Boolean(SUBTURN_BRIEFINGS.s2_t5_b), 'Stage 2 Route B briefing present');

const trainingStepsCount =
  TRAINING_GUIDE[1].length + TRAINING_GUIDE[2].length + TRAINING_GUIDE[3].length;
assertOk(trainingStepsCount === 20, `TRAINING_GUIDE must contain 20 steps, got ${trainingStepsCount}`);
for (const lesson of [1, 2, 3] as const) {
  for (const [idx, step] of TRAINING_GUIDE[lesson].entries()) {
    assertNoBannedAdjectives(`trainingGuide.l${lesson}.s${idx + 1}`, step.titleZh);
    assertOk(step.bodyZh.length >= 25 && step.bodyEn.length >= 45 && step.tipZh.length > 5 && step.tipEn.length > 8, `Training guide L${lesson} step ${idx + 1}`);
  }
}
for (const stg of getAvailableStages('argentina')) {
  const sigs = getStageSignatureCardTooltips(stg);
  const bans = getStageBannedCardTooltips(stg);
  assertOk(sigs.length >= 4 && bans.length >= 3, `Stage ${stg} tooltips present`);
  for (const b of bans) {
    assertOk(Boolean(b.banReasonZh && b.banReasonEn), `Stage ${stg} banned card ${b.cardId} has reason`);
    const viaSingle = getScenarioCardTooltip(b.cardId, stg);
    assertOk(viaSingle.kind === 'banned' && Boolean(viaSingle.banReasonZh), 'getScenarioCardTooltip');
  }
}

const sampleState = createInitialState(1, 'historical');
const samplePreview = previewCardPlay(sampleState, sampleState.hand[0].uid).apPreview;
const chartIds: APChartId[] = [
  'macro_dual',
  'money_market',
  'inflation_gdp',
  't_account',
  'fisher_lf',
  'loanable_funds',
  'fisher',
];
for (const cid of chartIds) {
  const impNow = getChartSocialImpact(cid, sampleState, null);
  const impPrev = getChartSocialImpact(cid, sampleState, samplePreview);
  assertNoBannedAdjectives(`apImpact:${cid}`, impNow.titleZh);
  assertNoBannedAdjectives(`apImpactPrev:${cid}`, impPrev.titleZh);
  assertOk(impNow.summaryZh.length > 10 && impNow.summaryEn.length > 10 && impPrev.summaryZh.length > 10, `getChartSocialImpact ${cid}`);
}

// Enemy-Dealer preview checks (Campaign deals >=2 enemy wave; no passive flat Boss attack)
assertOk(sampleState.nextEnemyWavePreview.length >= 2, 'Campaign exposes >=2-enemy nextEnemyWavePreview');
assertOk(sampleState.enemyNextAction.activeMinionIntents.length >= 2, 'Campaign exposes >=2 active enemy intents');
assertOk(sampleState.enemyNextAction.bossAttack.rawDamage === 0, 'Campaign Enemy HQ deals cards rather than flat Boss attacks');

assertOk(
  COUNTRY_SCENARIOS.map((s) => s.id).join(',') === 'argentina,germany,zimbabwe' &&
    COUNTRY_SCENARIOS.every(
      (s) =>
        s.status === 'playable' &&
        s.stages?.length === getAvailableStages(s.id).length &&
        Boolean(s.superEvent?.quote.zh && s.superEvent?.quote.en),
    ),
  'Three playable national campaigns with variable historical stages & bilingual quotes each',
);
console.log('[PASS] Briefings, 20-step Training Guide, Enemy-Dealer Previews & 3-Country Dossiers verified');

// ---------------------------------------------------------------------------
// 2. Passive Bot Tests — MUST LOSE 100% across ALL Countries × Available Stages (H & R)
// ---------------------------------------------------------------------------
const COUNTRIES: CountryId[] = ['argentina', 'germany', 'zimbabwe'];
let passiveBuckets = 0;
for (const country of COUNTRIES) {
  for (const stage of getAvailableStages(country)) {
    const res = runPassiveBot(country, stage, 'historical', 1001 + stage);
    passiveBuckets += 1;
    assertOk(
      res.outcome === 'defeat',
      `Passive bot in ${country} S${stage} (historical) MUST lose, got ${res.outcome} (P=${res.boss.power}/${res.boss.maxControlP})`,
    );
  }
  for (const stage of [1, 2] as const) {
    const res = runPassiveBot(country, stage, 'random', 1001 + stage);
    passiveBuckets += 1;
    assertOk(
      res.outcome === 'defeat',
      `Passive bot in ${country} S${stage} (random) MUST lose, got ${res.outcome} (P=${res.boss.power}/${res.boss.maxControlP})`,
    );
  }
}
console.log(`[PASS] Passive-pass bot loses 100% across Argentina, Germany & Zimbabwe (${passiveBuckets}/${passiveBuckets} buckets)`);

// ---------------------------------------------------------------------------
// 3. Left-to-Right Blind Clicker Tests — MUST LOSE 100% across ALL Countries Historical
// ---------------------------------------------------------------------------
let l2rStages = 0;
for (const country of COUNTRIES) {
  for (const stage of getAvailableStages(country)) {
    l2rStages += 1;
    const res = runLeftToRightBlindBot(country, stage, 'historical', 2026);
    console.log(
      `  [INFO] L2R blind clicker ${country.padEnd(9)} S${stage} -> outcome=${res.outcome}, reason=${res.defeatReason}, P=${res.boss.power}/${res.boss.maxControlP}`,
    );
    assertOk(
      res.outcome === 'defeat',
      `Left-to-right blind clicker in ${country} S${stage} historical MUST lose!`,
    );
  }
}
console.log(`[PASS] Left-to-right blind clicker loses 100% across Argentina, Germany & Zimbabwe (${l2rStages}/${l2rStages} stages)`);

// ---------------------------------------------------------------------------
// 4. Tactical Smart Play Verification — Clean Victory Across ALL Countries × Available Stages
//    (including P=0 CRISIS_SHATTERED early victories!)
// ---------------------------------------------------------------------------
let shatteredCount = 0;
let tacticalStages = 0;
for (const country of COUNTRIES) {
  for (const stage of getAvailableStages(country)) {
    tacticalStages += 1;
    const res = runTacticalBot(country, stage);
    if (res.victoryReason === 'CRISIS_SHATTERED') shatteredCount += 1;
    console.log(
      `  [SMART] Tactical play ${country.padEnd(9)} S${stage} (T${res.subturn}/${getStageConfig(stage, country).subturns.length}) -> outcome=${res.outcome}, reason=${res.victoryReason}, P=${res.boss.power}/${res.boss.targetP}, stats=${JSON.stringify(res.stats)}`,
    );
    assertOk(
      res.outcome === 'clean_victory',
      `Tactical play in ${country} S${stage} must achieve clean_victory (got ${res.outcome}, P=${res.boss.power})`,
    );
  }
}
assertOk(
  shatteredCount >= 2,
  `Expected tactical play to achieve P=0 CRISIS_SHATTERED in at least 2 stages (got ${shatteredCount})`,
);
console.log(`[PASS] Tactical smart play achieves ${tacticalStages}/${tacticalStages} clean victories (incl. ${shatteredCount} CRISIS_SHATTERED P=0)`);

// ---------------------------------------------------------------------------
// 5. Monte Carlo Random Blind-Clicker Tests (100 seeds × 14 buckets = 1,400 games across AR/DE/ZW!)
// ---------------------------------------------------------------------------
const SEEDS = 100;
const buckets: Array<{
  country: CountryId;
  stage: StageNumber;
  mode: GameMode;
  minDefeatPct: number;
}> = [
  { country: 'argentina', stage: 1, mode: 'historical', minDefeatPct: 70 },
  { country: 'argentina', stage: 2, mode: 'historical', minDefeatPct: 70 },
  { country: 'argentina', stage: 3, mode: 'historical', minDefeatPct: 70 },
  { country: 'argentina', stage: 4, mode: 'historical', minDefeatPct: 70 },
  { country: 'argentina', stage: 1, mode: 'random', minDefeatPct: 68 },
  { country: 'argentina', stage: 2, mode: 'random', minDefeatPct: 70 },
  { country: 'germany', stage: 1, mode: 'historical', minDefeatPct: 68 },
  { country: 'germany', stage: 2, mode: 'historical', minDefeatPct: 68 },
  { country: 'germany', stage: 1, mode: 'random', minDefeatPct: 68 },
  { country: 'germany', stage: 2, mode: 'random', minDefeatPct: 68 },
  { country: 'zimbabwe', stage: 1, mode: 'historical', minDefeatPct: 70 },
  { country: 'zimbabwe', stage: 2, mode: 'historical', minDefeatPct: 70 },
  { country: 'zimbabwe', stage: 1, mode: 'random', minDefeatPct: 70 },
  { country: 'zimbabwe', stage: 2, mode: 'random', minDefeatPct: 70 },
];

let totalDefeats = 0;
let totalCrisisUncontrolled = 0;
let totalGames = 0;

for (const b of buckets) {
  let defeats = 0;
  let crisisUncontrolledDefeats = 0;
  let statDefeats = 0;
  let pyrrhics = 0;
  let cleans = 0;

  for (let i = 0; i < SEEDS; i++) {
    const res = runRandomBlindBot(b.country, b.stage, b.mode, 5000 + i * 37);
    if (res.outcome === 'defeat') {
      defeats += 1;
      if (res.defeatReason === 'CRISIS_UNCONTROLLED') crisisUncontrolledDefeats += 1;
      else statDefeats += 1;
    } else if (res.outcome === 'pyrrhic_victory') {
      pyrrhics += 1;
    } else if (res.outcome === 'clean_victory') {
      cleans += 1;
    }
  }

  totalDefeats += defeats;
  totalCrisisUncontrolled += crisisUncontrolledDefeats;
  totalGames += SEEDS;

  const defeatPct = (defeats / SEEDS) * 100;
  console.log(
    `  [STAT] Random Blind ${b.country.padEnd(9)} S${b.stage} (${b.mode.padEnd(10)}): defeat=${defeatPct.toFixed(0)}% (stat=${statDefeats}, P>max=${crisisUncontrolledDefeats}), pyrrhic=${pyrrhics}, clean=${cleans}`,
  );
  assertOk(
    defeatPct >= b.minDefeatPct,
    `Random blind defeat rate in ${b.country} S${b.stage} (${b.mode}) was ${defeatPct.toFixed(1)}%, below required ${b.minDefeatPct}%!`,
  );
}

const overallDefeatPct = (totalDefeats / totalGames) * 100;
console.log(
  `  [SUMMARY] Overall 3-Country Random Blind Defeat Rate: ${totalDefeats}/${totalGames} (${overallDefeatPct.toFixed(1)}%), incl. ${totalCrisisUncontrolled} CRISIS_UNCONTROLLED true defeats`,
);
assertOk(
  overallDefeatPct >= 75,
  `Overall blind-clicker defeat rate across AR/DE/ZW must be >= 75% (got ${overallDefeatPct.toFixed(1)}%)`,
);
assertOk(
  totalCrisisUncontrolled >= 500,
  `CRISIS_UNCONTROLLED true failure must meaningfully catch sloppy runs across AR/DE/ZW (got ${totalCrisisUncontrolled})`,
);

console.log('\nALL V4 MULTI-COUNTRY BLIND-CLICKER, TACTICAL WIN & METADATA ASSERTIONS PASSED 100%!');
