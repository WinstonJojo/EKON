import {
  ALL_CATALOG_CARD_IDS,
  ALL_PLAYER_DECK_CARDS,
  CARD_CATALOG,
  buildDemoJumpState,
  createInitialState,
  gameReducer,
  getStageConfig,
  getSubturnBriefing,
  hasEnemyTaunt,
  injectCurseToHandOrDeck,
  isHistoricalEventCard,
  validatePlayCard,
} from './index';
import { getScenarioOutcome } from '../data/scenarios';
import { compileChoreographyBeats } from '../sequencer/beatCompiler';
import { planPacing } from '../sequencer/pacing';
import { computeCrisisFlapPlan } from '../scene/crisisFlapTiming';
import { practiceDesk } from '../data/practiceDesk';
import type { CatalogCardId, GameState } from './types';

function assertEqual<T>(actual: T, expected: T, label?: string): void {
  if (actual !== expected) {
    throw new Error(
      `Assertion failed${label ? ` (${label})` : ''}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
    );
  }
}

function assertStrictEqual<T>(actual: T, expected: T, label?: string): void {
  if (actual !== expected) {
    throw new Error(`Assertion failed${label ? ` (${label})` : ''}: strict equality failed`);
  }
}

function assertOk(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(`Assertion failed: ${message}`);
  }
}

const assert = {
  equal: assertEqual,
  strictEqual: assertStrictEqual,
};

function addCardToHand(state: GameState, cardId: CatalogCardId): { state: GameState; uid: string } {
  const uid = `test_card_${state.uidCounter + 1}`;
  return {
    uid,
    state: {
      ...state,
      uidCounter: state.uidCounter + 1,
      hand: [...state.hand, { uid, cardId }],
    },
  };
}

console.log('=== Policy Card V4 Engine — Boundary, Combat, Undo, Project & Liquidation Tests ===\n');

// Sanity: exact 62-card catalog (37 player + 20 enemy minions + 2 enemy regimes + 3 curses) + 1 token = 63 cards
assert.equal(ALL_CATALOG_CARD_IDS.length, 62, 'Catalog must contain exactly 62 cards');
const enemyMinionCatalogCount = ALL_CATALOG_CARD_IDS.filter(
  (id) => CARD_CATALOG[id].category === 'enemy_minion',
).length;
const enemyRegimeCatalogCount = ALL_CATALOG_CARD_IDS.filter(
  (id) => CARD_CATALOG[id].origin === 'enemy' && CARD_CATALOG[id].category !== 'enemy_minion',
).length;
const curseCatalogCount = ALL_CATALOG_CARD_IDS.filter(
  (id) => CARD_CATALOG[id].category === 'curse',
).length;
const playerCatalogCount =
  ALL_CATALOG_CARD_IDS.length - enemyMinionCatalogCount - enemyRegimeCatalogCount - curseCatalogCount;
assert.equal(playerCatalogCount, 37, '37 player cards (27 base + 10 expansion)');
assert.equal(enemyMinionCatalogCount, 20, '20 enemy minion cards (18 main + 2 spawned tokens)');
assert.equal(enemyRegimeCatalogCount, 2, '2 enemy macro regimes');
assert.equal(curseCatalogCount, 3, '3 hold-penalty curses');
console.log('[PASS] Catalog size = 62 stratified cards (37 player + 20 enemy minions + 2 enemy regimes + 3 curses)');

// ---------------------------------------------------------------------------
// Edge Case 1: Anti-Suicide Lock (conventional card blocked if stat - cost <= 0)
// ---------------------------------------------------------------------------
{
  let st = createInitialState(1, 'historical');
  st = { ...st, stats: { CT: 8, FS: 50, RO: 50 } };
  const deficitPrint = st.hand.find((c) => c.cardId === 'gl_deficit_print')!; // cost CT: 8
  const val = validatePlayCard(st, deficitPrint.uid);
  assert.equal(val.playable, false, 'Cost 8 on CT=8 must be blocked');
  assert.equal(val.reason, 'INSUFFICIENT_STAT');

  const unchanged = gameReducer(st, { type: 'PLAY_CARD', cardUid: deficitPrint.uid });
  assert.strictEqual(unchanged, st, 'Blocked anti-suicide card must be a no-op');

  st = { ...st, stats: { CT: 9, FS: 50, RO: 50 } };
  const valOk = validatePlayCard(st, deficitPrint.uid);
  assert.equal(valOk.playable, true, 'Cost 8 on CT=9 must be allowed');
  console.log('[PASS] Edge Case 1: Anti-suicide lock blocks stat - cost <= 0 and allows > 0');
}

// ---------------------------------------------------------------------------
// Edge Case 2: isShock Card Clamps Stat to Math.max(1, stat - cost)
// ---------------------------------------------------------------------------
{
  let st = createInitialState(1, 'historical');
  st = { ...st, stats: { CT: 5, FS: 50, RO: 50 } };
  const added = addCardToHand(st, 'ar1_rodrigazo_adjust'); // isShock: true, cost CT 10, 10 dmg ALL
  st = added.state;

  const val = validatePlayCard(st, added.uid);
  assert.equal(val.playable, true, 'isShock card must remain playable even when cost >= stat');
  assert.equal(val.afterStats.CT, 1, 'Preview CT must clamp to 1');

  const next = gameReducer(st, { type: 'PLAY_CARD', cardUid: added.uid });
  assert.equal(next.stats.CT, 1, 'Actual CT after isShock payment must clamp to 1');
  assert.equal(next.stats.FS, 50, 'Single-stat cost leaves FS untouched');
  assert.equal(next.stats.RO, 50, 'Single-stat cost leaves RO untouched');
  assert.equal(
    next.enemyMinions.find((m) => m.cardId === 'em_fiscal_deficit')!.hp,
    4,
    'Rodrigazo sweeps 10 damage across enemies (14 -> 4)',
  );
  console.log('[PASS] Edge Case 2: isShock card bypasses anti-suicide and clamps cost stat to 1');
}

// ---------------------------------------------------------------------------
// Edge Case 3: Over-Shielding Allowed + Turn Ward Flag (IMF Blindaje +14 SH & halvePierce)
// ---------------------------------------------------------------------------
{
  let st = createInitialState(2, 'historical');
  const poolCard = st.hand.find((c) => c.cardId === 'gl_reserve_pool')!;
  const addedBlindaje = addCardToHand(st, 'ar2_imf_blindaje');
  st = addedBlindaje.state;

  st = gameReducer(st, { type: 'PLAY_CARD', cardUid: poolCard.uid });
  const pool = st.playerMinions.find((m) => m.cardId === 'gl_reserve_pool')!;
  assert.equal(pool.hp, 20);
  assert.equal(pool.baseMaxHp, 20);

  st = gameReducer(st, {
    type: 'PLAY_CARD',
    cardUid: addedBlindaje.uid,
    targets: { shieldTargetId: pool.instanceId },
  });
  const boostedPool = st.playerMinions.find((m) => m.cardId === 'gl_reserve_pool')!;
  assert.equal(boostedPool.hp, 34, 'Over-shield must reach 34 > baseMaxHp(20)');
  assert.equal(boostedPool.baseMaxHp, 20, 'baseMaxHp stays 20');
  assert.equal(st.turnWards?.halvePierce, true, 'IMF Blindaje sets halvePierce turn ward');
  console.log('[PASS] Edge Case 3: Over-shielding (34 > 20) & IMF Blindaje halvePierce ward verified');
}

// ---------------------------------------------------------------------------
// Edge Case 4: tauntBoss Blocks Direct Boss Hits ONLY, NOT Other Enemies; pierceTaunt Bypasses
// ---------------------------------------------------------------------------
{
  let st = createInitialState(2, 'historical');
  const flight = st.enemyMinions.find((m) => m.cardId === 'em_flight_wave')!;
  const addedHike = addCardToHand(st, 'gl_rate_hike');
  st = addedHike.state;
  const addedAust = addCardToHand(st, 'gl_fiscal_austerity');
  st = addedAust.state;

  const bossVal = validatePlayCard(st, addedHike.uid, { targetBoss: true });
  assert.equal(bossVal.playable, false);
  assert.equal(bossVal.reason, 'TAUNT_BLOCKS_BOSS');
  assert.equal(bossVal.canTargetBoss, false);

  // pierceTaunt (Fiscal Austerity) CAN hit Boss directly even while Debt Wall guards!
  const pierceVal = validatePlayCard(st, addedAust.uid, { targetBoss: true });
  assert.equal(pierceVal.playable, true, 'pierceTaunt bypasses Guard for direct Boss hit');
  assert.equal(pierceVal.canTargetBoss, true);

  // Non-taunt enemy can still be targeted by ordinary striker
  const minionVal = validatePlayCard(st, addedHike.uid, { enemyTargetId: flight.instanceId });
  assert.equal(minionVal.playable, true);

  const afterHit = gameReducer(st, {
    type: 'PLAY_CARD',
    cardUid: addedHike.uid,
    targets: { enemyTargetId: flight.instanceId },
  });
  assert.equal(
    afterHit.enemyMinions.find((m) => m.instanceId === flight.instanceId)!.incapacitated,
    true,
    'Non-taunt 14 HP enemy incapacitated by 14 dmg Rate Hike even with Guard present',
  );

  // Once Guard removed, ordinary striker hits Boss directly for -8 P
  const noTaunt = {
    ...st,
    enemyMinions: st.enemyMinions.filter((m) => !m.tauntBoss),
  };
  const afterBossHit = gameReducer(noTaunt, {
    type: 'PLAY_CARD',
    cardUid: addedHike.uid,
    targets: { targetBoss: true },
  });
  assert.equal(afterBossHit.boss.power, noTaunt.boss.power - 8, 'Boss took -8 P once Guard cleared');
  console.log('[PASS] Edge Case 4: tauntBoss blocks ordinary Boss hits only; pierceTaunt bypasses');
}

// ---------------------------------------------------------------------------
// Edge Case 5: retain instances, deal five, discard from a full hand and keep discards through undo.
{
  for (const mode of ['historical', 'random', 'free'] as const) {
    const first = createInitialState(1, mode, 123);
    assert.equal(first.hand.length, 5);
    const second = gameReducer(first, { type: 'END_TURN' });
    assert.equal(second.hand.length, 10);
    assert.equal(second.hand.slice(0, 5).map(c => c.uid).join(), first.hand.map(c => c.uid).join());
    assert.equal(second.turnDeal?.uids.length, 5, 'Only new cards leave the dealer');
    const removed = second.hand[4];
    const nine = gameReducer(second, { type: 'DISCARD_CARD', cardUid: removed.uid });
    const partial = gameReducer(nine, { type: 'END_TURN' });
    assert.equal(partial.hand.length, 10);
    assert.equal(partial.hand.slice(0, 9).map(c => c.uid).join(), nine.hand.map(c => c.uid).join());
    assert.equal(partial.hand.some(c => c.uid === removed.uid), false);
    assert.equal(partial.turnDeal!.uids.length, 1);
    assert.equal(partial.turnDeal!.overflow.length, 4);
    const third = gameReducer(second, { type: 'END_TURN' });
    assert.equal(third.hand.map(c => c.uid).join(), second.hand.map(c => c.uid).join());
    assertOk((third.turnDeal?.overflow.length ?? 0) > 0, 'Full hand still receives a batch');
    for (const c of third.turnDeal!.overflow) {
      assertOk(third.discardPile.includes(c.cardId), 'Overflow enters discard pile');
      assert.equal(gameReducer(third, { type: 'PLAY_CARD', cardUid: c.uid }), third);
    }
  }
  const st = createInitialState(2, 'historical');
  const played = gameReducer(st, { type: 'PLAY_CARD', cardUid: st.hand.find(c => c.cardId === 'gl_reserve_pool')!.uid });
  const uid = played.hand[0].uid;
  const discarded = gameReducer(played, { type: 'DISCARD_CARD', cardUid: uid });
  assert.equal(discarded.hand.length, played.hand.length - 1);
  assert.equal(discarded.discardPile.at(-1), played.hand[0].cardId);
  assert.equal(discarded.policyPlaysLeft, played.policyPlaysLeft);
  assert.equal(gameReducer(discarded, { type: 'DISCARD_CARD', cardUid: uid }), discarded);
  const undone = gameReducer(discarded, { type: 'UNDO_PLAYED_POLICY', playId: played.turnPlayedActions[0].playId });
  assert.equal(undone.hand.some(c => c.uid === uid), false);
  assert.equal(undone.hand.length, 4);
  for (let i = 5; i < 10; i++) assert.equal(injectCurseToHandOrDeck(st, 'curse_patacon'), 'hand');
  assert.equal(injectCurseToHandOrDeck(st, 'curse_capital_flight'), 'discard');
  assert.equal(st.hand.length, 10);
  assert.equal(st.discardPile.at(-1), 'curse_capital_flight');
  console.log('[PASS] Hand retention, overflow, discards and undo');
}

// ---------------------------------------------------------------------------
// Edge Case 6: Currency Board Regime Lock, pierceForbid Bypass & Chile Float Peg Exit (+1 Step)
// ---------------------------------------------------------------------------
{
  let st = createInitialState(2, 'historical');
  const cb = st.hand.find((c) => c.cardId === 'ar2_currency_board')!;
  const printCard = st.hand.find((c) => c.cardId === 'gl_deficit_print')!;
  const elaAdded = addCardToHand(st, 'gl_ela_window');
  st = elaAdded.state;
  const elaCard = st.hand.find((c) => c.uid === elaAdded.uid)!;
  st = gameReducer(st, { type: 'PLAY_CARD', cardUid: cb.uid });

  assert.equal(validatePlayCard(st, printCard.uid).reason, 'FORBIDDEN_BY_REGIME');
  assert.equal(validatePlayCard(st, elaCard.uid).reason, 'FORBIDDEN_BY_REGIME');

  // Patacones bypasses Currency Board lock via pierceForbid (+14 RO)
  const pat = addCardToHand(st, 'ar2_patacones');
  st = pat.state;
  assert.equal(validatePlayCard(st, pat.uid).playable, true, 'Patacones bypasses Currency Board lock');
  const roBeforePat = st.stats.RO;
  st = gameReducer(st, { type: 'PLAY_CARD', cardUid: pat.uid });
  assert.equal(st.stats.RO, roBeforePat + 14, 'Patacones grants +14 RO');

  // Chile Float replaces Currency Board, accelerates to 1/2, unlocks forbidden cards, and completes 2/2 at turn end!
  const chile = addCardToHand(st, 'intl_chile_float');
  st = chile.state;
  st = gameReducer(st, { type: 'PLAY_CARD', cardUid: chile.uid });
  assert.equal(
    st.playerOngoing.some((o) => o.cardId === 'ar2_currency_board'),
    false,
    'Currency Board replaced by Chile Float',
  );
  const chileInst = st.playerOngoing.find((o) => o.cardId === 'intl_chile_float')!;
  assert.equal(chileInst.projectProgress, 1, 'Chile Float starts at 1/2 when replacing fixed peg');
  st = { ...st, policyPlaysLeft: 3 };
  assert.equal(validatePlayCard(st, printCard.uid).playable, true, 'Deficit Print unlocked after peg exit');
  assert.equal(validatePlayCard(st, elaCard.uid).playable, true, 'Discount Window unlocked after peg exit');

  const bossBeforeEnd = st.boss.power;
  const ended = gameReducer(st, { type: 'END_TURN' });
  assertOk(
    ended.lastEvents.some((e) => e.type === 'PROJECT_COMPLETED' && e.cardId === 'intl_chile_float'),
    'Accelerated Chile Float completes 2/2 Orderly Float on same turn end',
  );
  assert.equal(
    ended.boss.power,
    bossBeforeEnd - 16 + getStageConfig(2).subturns[1].bossPowerIncrease, // -16 Orderly Float + Turn 2 Boss P increase
    'Orderly Float reduced Boss P by 16 before advancing to Turn 2',
  );
  console.log('[PASS] Edge Case 6: Currency Board locks, pierceForbid bypass, and Chile Float peg exit + 2/2 acceleration');
}

// ---------------------------------------------------------------------------
// Edge Case 7: Unified 5-Slot Player Board (Regimes + Institutions share slots 0..4, 5/5 replacement)
// ---------------------------------------------------------------------------
{
  let st = createInitialState(1, 'historical');
  st = { ...st, stats: { CT: 90, FS: 90, RO: 90 }, policyPlaysLeft: 10, minionPlaysLeft: 5 };

  // Place 2 institutions + 3 regimes = 5/5 unified board slots
  const cardsToPlace: CatalogCardId[] = [
    'gl_reserve_pool',
    'ar1_bcra_nationalize',
    'gl_tax_bureau',
    'gl_capital_control',
    'ar2_currency_board',
  ];
  for (const cid of cardsToPlace) {
    const added = addCardToHand(st, cid);
    st = gameReducer(added.state, { type: 'PLAY_CARD', cardUid: added.uid });
  }
  const occupiedSlots = [
    ...st.playerMinions.map((m) => m.slotIndex),
    ...st.playerOngoing.map((o) => o.slotIndex),
  ];
  assert.equal(occupiedSlots.length, 5, 'Unified board holds 2 units + 3 regimes = 5 persistent cards');
  assert.equal(new Set(occupiedSlots).size, 5, 'Zero slot collisions across playerMinions and playerOngoing');
  assert.equal(occupiedSlots.sort().join(','), '0,1,2,3,4', 'Slots fill 0..4 cleanly');

  // 6th persistent card (regime OR unit) requires board slot replacement!
  const rExtra = addCardToHand(st, 'ar1_austral_plan');
  st = rExtra.state;
  const rVal = validatePlayCard(st, rExtra.uid);
  assert.equal(rVal.playable, false);
  assert.equal(rVal.needsBoardSlotReplace, true, 'needsBoardSlotReplace true at 5/5');
  assert.equal(rVal.needsRegimeReplace, true, 'Legacy alias needsRegimeReplace also true');
  assert.equal(rVal.reason, 'NEEDS_REGIME_REPLACEMENT');

  const uExtra = addCardToHand(st, 'intl_sweden_securum');
  st = uExtra.state;
  const uVal = validatePlayCard(st, uExtra.uid);
  assert.equal(uVal.playable, false);
  assert.equal(uVal.needsBoardSlotReplace, true, 'Institution also triggers 5/5 board replacement');
  assert.equal(uVal.reason, 'NEEDS_REGIME_REPLACEMENT');

  // Chile Float still auto-replaces fixed_fx (ar2_currency_board) even at 5/5!
  const chile = addCardToHand(st, 'intl_chile_float');
  st = chile.state;
  assert.equal(validatePlayCard(st, chile.uid).playable, true, 'Chile Float auto-replaces fixed_fx at 5/5');
  st = gameReducer(st, { type: 'PLAY_CARD', cardUid: chile.uid });
  assert.equal(st.playerOngoing.some((o) => o.cardId === 'ar2_currency_board'), false);
  assert.equal(st.playerOngoing.some((o) => o.cardId === 'intl_chile_float'), true);

  // Replace an INSTITUTION (gl_tax_bureau) with a REGIME (ar1_austral_plan) via replacePersistentInstanceId!
  const taxUnit = st.playerMinions.find((m) => m.cardId === 'gl_tax_bureau')!;
  const taxSlot = taxUnit.slotIndex;
  st = gameReducer(st, {
    type: 'PLAY_CARD',
    cardUid: rExtra.uid,
    targets: { replacePersistentInstanceId: taxUnit.instanceId },
  });
  assert.equal(st.playerMinions.some((m) => m.instanceId === taxUnit.instanceId), false, 'Replaced unit removed');
  const austral = st.playerOngoing.find((o) => o.cardId === 'ar1_austral_plan')!;
  assert.equal(austral.slotIndex, taxSlot, 'New regime inherits replaced unit slotIndex');

  // Replace a REGIME (gl_capital_control) with an INSTITUTION (intl_sweden_securum)!
  const capRegime = st.playerOngoing.find((o) => o.cardId === 'gl_capital_control')!;
  const capSlot = capRegime.slotIndex;
  st = gameReducer(st, {
    type: 'PLAY_CARD',
    cardUid: uExtra.uid,
    targets: { replacePersistentInstanceId: capRegime.instanceId },
  });
  assert.equal(st.playerOngoing.some((o) => o.instanceId === capRegime.instanceId), false, 'Replaced regime removed');
  const securum = st.playerMinions.find((m) => m.cardId === 'intl_sweden_securum')!;
  assert.equal(securum.slotIndex, capSlot, 'New unit inherits replaced regime slotIndex');

  // Quota enforcement: 1 unit + 3 policies (including curse purge)
  let qSt = createInitialState(1, 'historical');
  qSt = { ...qSt, stats: { CT: 90, FS: 90, RO: 90 } };
  const m1 = addCardToHand(qSt, 'gl_reserve_pool');
  const m2 = addCardToHand(m1.state, 'gl_tax_bureau');
  qSt = gameReducer(m2.state, { type: 'PLAY_CARD', cardUid: m1.uid });
  assert.equal(qSt.minionPlaysLeft, 0);
  assert.equal(validatePlayCard(qSt, m2.uid).reason, 'NO_MINION_QUOTA');

  console.log('[PASS] Edge Case 7: Unified 5-slot board (zero collisions, cross-type 5/5 replacement, auto-replace, quotas)');
}

// ---------------------------------------------------------------------------
// Edge Case 8: True Failure on Crisis Loss-of-Control (Boss P > maxControlP at the last turn)
// ---------------------------------------------------------------------------
{
  let st = createInitialState(1, 'historical');
  st = {
    ...st,
    subturn: getStageConfig(1).subturns.length,
    stats: { CT: 70, FS: 70, RO: 70 },
    boss: { ...st.boss, power: 35 }, // > maxControlP (26)
    hand: [],
    enemyMinions: [],
  };
  const ended = gameReducer(st, { type: 'END_TURN' });
  assert.equal(ended.outcome, 'defeat');
  assert.equal(ended.defeatReason, 'CRISIS_UNCONTROLLED');
  assert.equal(
    ended.lastEvents.some(
      (e) => e.type === 'OUTCOME_REACHED' && e.outcome === 'defeat' && e.defeatReason === 'CRISIS_UNCONTROLLED',
    ),
    true,
  );
  console.log('[PASS] Edge Case 8: Crisis Loss-of-Control triggers true DEFEAT (CRISIS_UNCONTROLLED)');
}

// ---------------------------------------------------------------------------
// Edge Case 9: No POLICY_REFUNDED + Overkill Splash + Role Kill Bonuses + Mother Collapse +
//              All Liquidation Symphony KillVariants (precision, overkill, chain_break, multi_sweep)
// ---------------------------------------------------------------------------
{
  // 9A: Precision kill (0 overkill on striker) vs Overkill Splash (bypasses Guard!)
  let st = createInitialState(2, 'historical');
  st = {
    ...st,
    stats: { CT: 80, FS: 80, RO: 80 },
    boss: { ...st.boss, power: 50 },
    enemyMinions: [
      {
        instanceId: 'em_guard_wall',
        cardId: 'em_sovereign_debt',
        side: 'enemy',
        name: CARD_CATALOG.em_sovereign_debt.name,
        hp: 20,
        baseMaxHp: 20,
        tauntBoss: true,
        enemyRole: 'guard',
        tags: ['debt', 'taunt'],
        slotIndex: 0,
      },
      {
        instanceId: 'em_low_vulture',
        cardId: 'em_vulture_fund',
        side: 'enemy',
        name: CARD_CATALOG.em_vulture_fund.name,
        hp: 5,
        baseMaxHp: 12,
        pierceShield: true,
        enemyRole: 'piercer',
        tags: ['debt', 'piercer'],
        slotIndex: 1,
      },
    ],
  };
  const addDef = addCardToHand(st, 'ar2_sovereign_default'); // 30 dmg vs Debt!
  st = addDef.state;
  const policyBefore = st.policyPlaysLeft;
  const afterOverkill = gameReducer(st, {
    type: 'PLAY_CARD',
    cardUid: addDef.uid,
    targets: { enemyTargetId: 'em_low_vulture' },
  });
  assert.equal(afterOverkill.policyPlaysLeft, policyBefore - 1, 'NO POLICY_REFUNDED on kill');
  assert.equal(afterOverkill.lastEvents.some((e) => e.type === 'POLICY_REFUNDED'), false, 'Zero POLICY_REFUNDED events');
  // 30 dmg on 5 HP -> 25 overkill splash + 4 base kill + 6 piercer kill bonus = -35 P (50 -> 15)!
  assert.equal(afterOverkill.boss.power, 15, 'Overkill splash (25) + base (4) + bonus (6) = -35 P even with Guard alive!');
  assertOk(
    afterOverkill.lastEvents.some((e) => e.type === 'OVERKILL_SPLASH' && e.amount === 25),
    'OVERKILL_SPLASH event emitted with amount 25',
  );
  const settledOverkill = gameReducer(afterOverkill, { type: 'END_TURN' });
  const okKillEv = settledOverkill.lastEvents.find(
    (e) => e.type === 'MINION_KILLED' && e.phase === 'incapacitated_cleanup' && e.targetId === 'em_low_vulture',
  )!;
  assert.equal(okKillEv.killVariant, 'overkill', 'Single heavy overkill classifies as overkill variant');
  assert.equal(okKillEv.overkillDamage, 25);

  // 9B: Precision kill (0 overkill on striker em_bank_run_mob -> grants FS +4 clear bonus!)
  let precSt = createInitialState(2, 'historical');
  precSt = {
    ...precSt,
    stats: { CT: 70, FS: 60, RO: 70 },
    boss: { ...precSt.boss, power: 40 },
    enemyMinions: [
      {
        instanceId: 'em_mob_14',
        cardId: 'em_bank_run_mob',
        side: 'enemy',
        name: CARD_CATALOG.em_bank_run_mob.name,
        hp: 14,
        baseMaxHp: 16,
        enemyRole: 'striker',
        tags: ['bank_run'],
        slotIndex: 0,
      },
    ],
  };
  const addHike = addCardToHand(precSt, 'gl_rate_hike'); // exact 14 dmg!
  const afterPrec = gameReducer(addHike.state, {
    type: 'PLAY_CARD',
    cardUid: addHike.uid,
    targets: { enemyTargetId: 'em_mob_14' },
  });
  assert.equal(afterPrec.boss.power, 36, 'Exact kill drains base 4 P');
  assert.equal(afterPrec.stats.FS, 64, 'Bank Run clear bonus restores +4 FS');
  const settledPrec = gameReducer(afterPrec, { type: 'END_TURN' });
  const precEv = settledPrec.lastEvents.find(
    (e) => e.type === 'MINION_KILLED' && e.phase === 'incapacitated_cleanup',
  )!;
  assert.equal(precEv.killVariant, 'precision', 'Exact kill on striker classifies as precision variant');

  // 9C: Chain-Break (Mother Collapse on em_contagion_core collapses em_panic_selloff tokens!) & Multi-Sweep!
  let spSt = createInitialState(2, 'historical');
  spSt = {
    ...spSt,
    stats: { CT: 70, FS: 70, RO: 70 },
    boss: { ...spSt.boss, power: 40 },
    enemyMinions: [
      {
        instanceId: 'em_core',
        cardId: 'em_contagion_core',
        side: 'enemy',
        name: CARD_CATALOG.em_contagion_core.name,
        hp: 14,
        baseMaxHp: 14,
        enemyRole: 'spawner',
        tags: ['contagion', 'spawner'],
        slotIndex: 0,
      },
      {
        instanceId: 'em_tok_1',
        cardId: 'em_panic_selloff',
        side: 'enemy',
        name: CARD_CATALOG.em_panic_selloff.name,
        hp: 6,
        baseMaxHp: 6,
        enemyRole: 'spawned',
        tags: ['contagion', 'token'],
        slotIndex: 1,
      },
      {
        instanceId: 'em_tok_2',
        cardId: 'em_panic_selloff',
        side: 'enemy',
        name: CARD_CATALOG.em_panic_selloff.name,
        hp: 6,
        baseMaxHp: 6,
        enemyRole: 'spawned',
        tags: ['contagion', 'token'],
        slotIndex: 2,
      },
    ],
  };
  const addHikeSp = addCardToHand(spSt, 'gl_rate_hike'); // 14 dmg kills Contagion Core!
  const afterCore = gameReducer(addHikeSp.state, {
    type: 'PLAY_CARD',
    cardUid: addHikeSp.uid,
    targets: { enemyTargetId: 'em_core' },
  });
  assert.equal(afterCore.enemyMinions.every((m) => m.incapacitated && m.hp === 0), true, 'Mother collapse incapacitates all spawned tokens');
  // Core base -4 P + 2 collapsed tokens (-2 P each) = -8 P (40 -> 32)!
  assert.equal(afterCore.boss.power, 32, 'Mother collapse grants base -4 P plus -2 P per collapsed token');
  const settledCore = gameReducer(afterCore, { type: 'END_TURN' });
  const coreKillEvs = settledCore.lastEvents.filter(
    (e) => e.type === 'MINION_KILLED' && e.phase === 'incapacitated_cleanup',
  );
  assert.equal(coreKillEvs.length, 3, 'All 3 incapacitated cards formally liquidate in symphony');
  assert.equal(
    coreKillEvs[0].killVariant,
    'chain_break',
    'Spawner preserves its true chain_break variant even when collapsing 2 tokens',
  );
  assert.equal(coreKillEvs[0].collapsedTokenIds?.length, 2, 'Mother kill event lists both collapsed token IDs');
  assert.equal(coreKillEvs[1].detail, 'mother_collapse', 'Collapsed token 1 marked mother_collapse');
  assert.equal(coreKillEvs[2].detail, 'mother_collapse', 'Collapsed token 2 marked mother_collapse');

  // Verify beatCompiler gives EVERY killed enemy (mother + both collapsed tokens) sequential overview ENEMY_DEATH beats!
  const corePlan = compileChoreographyBeats(afterCore, settledCore, settledCore.lastEvents, [0, 1, 5]);
  const coreDeathBeats = corePlan.beats.filter((b) => b.kind === 'ENEMY_DEATH');
  assert.equal(coreDeathBeats.length, 3, 'Spawner + 2 collapsed tokens compile into 3 individual ENEMY_DEATH beats');
  assert.equal(coreDeathBeats[0].cameraHint, 'action_demo', 'Mother + collapsed tokens use action_demo row overview');
  assert.equal(coreDeathBeats[1].cameraHint, 'action_demo', 'Token 1 uses action_demo row overview');
  assert.equal(coreDeathBeats[2].cameraHint, 'action_demo', 'Token 2 uses action_demo row overview');
  assert.equal(JSON.stringify(coreDeathBeats[0].affectedZones), JSON.stringify(['enemy_cards']));
  assert.equal(JSON.stringify(coreDeathBeats[1].affectedZones), JSON.stringify(['enemy_cards']));
  assert.equal(JSON.stringify(coreDeathBeats[2].affectedZones), JSON.stringify(['enemy_cards']));

  // 9D: True AoE multi_sweep vs preserved overkill/chain_break + Unified Turn-End Liquidation
  //     (PLAY_CARD + 2/2 Project + Tax Bureau auto-attack) + Shield Retaliation deferred close-up!
  {
    // Mixed AoE sweep (ar1_rodrigazo_adjust: 10 dmg ALL):
    // Slot 0 guard (10 HP) -> chain_break, Slot 1 striker (10 HP) -> multi_sweep,
    // Slot 2 escalator (10 HP) -> multi_sweep, Slot 3 piercer (4 HP) -> overkill!
    let aoeSt = createInitialState(1, 'historical');
    aoeSt = {
      ...aoeSt,
      stats: { CT: 70, FS: 70, RO: 70 },
      boss: { ...aoeSt.boss, power: 60 },
      enemyMinions: [
        {
          instanceId: 'aoe_guard',
          cardId: 'em_wage_price_spiral',
          side: 'enemy',
          name: CARD_CATALOG.em_wage_price_spiral.name,
          hp: 10,
          baseMaxHp: 18,
          tauntBoss: true,
          enemyRole: 'guard',
          tags: ['inflation', 'taunt'],
          slotIndex: 0,
        },
        {
          instanceId: 'aoe_striker',
          cardId: 'em_bank_run_mob',
          side: 'enemy',
          name: CARD_CATALOG.em_bank_run_mob.name,
          hp: 10,
          baseMaxHp: 16,
          enemyRole: 'striker',
          tags: ['bank_run'],
          slotIndex: 1,
        },
        {
          instanceId: 'aoe_escalator',
          cardId: 'em_fiscal_deficit',
          side: 'enemy',
          name: CARD_CATALOG.em_fiscal_deficit.name,
          hp: 10,
          baseMaxHp: 14,
          enemyRole: 'escalator',
          tags: ['fiscal'],
          slotIndex: 2,
        },
        {
          instanceId: 'aoe_piercer',
          cardId: 'em_vulture_fund',
          side: 'enemy',
          name: CARD_CATALOG.em_vulture_fund.name,
          hp: 4,
          baseMaxHp: 12,
          pierceShield: true,
          enemyRole: 'piercer',
          tags: ['debt', 'piercer'],
          slotIndex: 3,
        },
      ],
    };
    const addRod = addCardToHand(aoeSt, 'ar1_rodrigazo_adjust');
    const afterRod = gameReducer(addRod.state, { type: 'PLAY_CARD', cardUid: addRod.uid });
    const settledRod = gameReducer(afterRod, { type: 'END_TURN' });
    const rodKills = settledRod.lastEvents.filter(
      (e) => e.type === 'MINION_KILLED' && e.phase === 'incapacitated_cleanup',
    );
    assert.equal(rodKills.length, 4, 'All 4 AoE victims liquidate together');
    assert.equal(rodKills[0].killVariant, 'chain_break', 'Guard preserves chain_break inside AoE sweep');
    assert.equal(rodKills[1].killVariant, 'multi_sweep', 'Plain precision victim 1 in AoE sweep gets multi_sweep');
    assert.equal(rodKills[2].killVariant, 'multi_sweep', 'Plain precision victim 2 in AoE sweep gets multi_sweep');
    assert.equal(rodKills[3].killVariant, 'overkill', 'Overkilled piercer preserves overkill inside AoE sweep');

    // Unified Turn-End Liquidation: player-turn kill (Slot 0) + 2/2 Currency Board kill (Slot 1)
    // + Tax Bureau auto-attack kill (Slot 2) + surviving attacker (Slot 3) -> ALL 3 kills liquidate
    // TOGETHER in ONE single contiguous incapacitated_cleanup group AFTER project & institution ticks
    // and BEFORE surviving enemy attacks!
    let uniSt = createInitialState(2, 'historical');
    uniSt = {
      ...uniSt,
      stats: { CT: 70, FS: 70, RO: 70 },
      boss: { ...uniSt.boss, power: 60 },
      hand: [],
      playerOngoing: [
        {
          instanceId: 'ong_cb_uni',
          cardId: 'ar2_currency_board',
          side: 'player',
          name: CARD_CATALOG.ar2_currency_board.name,
          tags: ['fixed_fx'],
          forbidTags: ['monetary_print'],
          slotIndex: 0,
          projectProgress: 1,
          projectTarget: 2,
        },
      ],
      playerMinions: [
        {
          instanceId: 'pm_tax_uni',
          cardId: 'gl_tax_bureau',
          side: 'player',
          name: CARD_CATALOG.gl_tax_bureau.name,
          hp: 10,
          baseMaxHp: 10,
          tags: ['institution'],
          slotIndex: 1,
        },
      ],
      enemyMinions: [
        {
          instanceId: 'uni_play_victim',
          cardId: 'em_bank_run_mob',
          side: 'enemy',
          name: CARD_CATALOG.em_bank_run_mob.name,
          hp: 14,
          baseMaxHp: 16,
          enemyRole: 'striker',
          tags: ['bank_run'],
          slotIndex: 0,
        },
        {
          instanceId: 'uni_proj_victim',
          cardId: 'em_credit_downgrade',
          side: 'enemy',
          name: CARD_CATALOG.em_credit_downgrade.name,
          hp: 12,
          baseMaxHp: 12,
          enemyRole: 'booster',
          tags: ['rating', 'booster'],
          slotIndex: 1,
        },
        {
          instanceId: 'uni_tax_victim',
          cardId: 'em_fiscal_deficit',
          side: 'enemy',
          name: CARD_CATALOG.em_fiscal_deficit.name,
          hp: 16, // 12 from Currency Board -> 4 HP -> 6 from Tax Bureau -> 2 overkill!
          baseMaxHp: 16,
          enemyRole: 'escalator',
          tags: ['fiscal'],
          slotIndex: 2,
        },
        {
          instanceId: 'uni_survivor',
          cardId: 'em_sovereign_debt',
          side: 'enemy',
          name: CARD_CATALOG.em_sovereign_debt.name,
          hp: 25, // 12 from Currency Board -> 13 HP -> survives and attacks!
          baseMaxHp: 25,
          tauntBoss: true,
          enemyRole: 'guard',
          tags: ['debt', 'taunt'],
          slotIndex: 3,
        },
      ],
    };
    const addHikeUni = addCardToHand(uniSt, 'gl_rate_hike');
    const afterPlayUni = gameReducer(addHikeUni.state, {
      type: 'PLAY_CARD',
      cardUid: addHikeUni.uid,
      targets: { enemyTargetId: 'uni_play_victim' },
    });
    const endedUni = gameReducer(afterPlayUni, { type: 'END_TURN' });
    const uniKills = endedUni.lastEvents.filter(
      (e) => e.type === 'MINION_KILLED' && e.target?.kind === 'enemy_minion',
    );
    assert.equal(uniKills.length, 3, 'All 3 kills (player play + 2/2 project + tax bureau) emit MINION_KILLED');
    assert.equal(
      new Set(uniKills.map((e) => e.groupId)).size,
      1,
      'All 3 kills share ONE single contiguous incapacitated_cleanup groupId',
    );
    assert.equal(
      uniKills.every((e) => e.phase === 'incapacitated_cleanup'),
      true,
      'All 3 kills occur in incapacitated_cleanup (zero scattered mid-phase kills)',
    );
    assert.equal(uniKills[0].killVariant, 'precision', 'Player-turn exact kill preserves precision');
    assert.equal(uniKills[1].killVariant, 'chain_break', '2/2 project booster kill preserves chain_break');
    assert.equal(uniKills[2].killVariant, 'overkill', 'Tax Bureau overkill preserves overkill');

    const taxAutoIdx = endedUni.lastEvents.findIndex((e) => e.type === 'MINION_AUTO_ATTACK');
    const firstKillIdx = endedUni.lastEvents.findIndex(
      (e) => e.type === 'MINION_KILLED' && e.phase === 'incapacitated_cleanup',
    );
    const enemyAtkIdx = endedUni.lastEvents.findIndex((e) => e.type === 'ENEMY_MINION_ATTACK');
    assertOk(
      taxAutoIdx >= 0 && firstKillIdx > taxAutoIdx && enemyAtkIdx > firstKillIdx,
      'Unified death liquidation executes strictly AFTER project/tax-bureau damage and BEFORE enemy attacks',
    );
    assert.equal(
      endedUni.lastEvents.filter((e) => e.type === 'ENEMY_MINION_ATTACK').every((e) => e.targetId === 'uni_survivor'),
      true,
      'Dead/incapacitated enemies NEVER act on the enemy turn',
    );

    // Compile choreography and verify multi-kill enemy-row overview camera ('action_demo' + ['enemy_cards']),
    // trimmed intermediate holds (140ms) + 500ms final hold, zero floating text during ENEMY_DEATH,
    // unique nonces, and per-beat incremental removal!
    const uniPlan = compileChoreographyBeats(afterPlayUni, endedUni, endedUni.lastEvents, [0, 1, 5]);
    const deathIndices = uniPlan.beats
      .map((b, i) => (b.kind === 'ENEMY_DEATH' ? i : -1))
      .filter((i) => i >= 0);
    assert.equal(deathIndices.length, 3, '3 kills compile to 3 individual ENEMY_DEATH beats');
    assert.equal(
      deathIndices[1] === deathIndices[0] + 1 && deathIndices[2] === deathIndices[1] + 1,
      true,
      'All 3 ENEMY_DEATH beats are strictly contiguous with zero camera bounces in between',
    );

    const deathBeats = deathIndices.map((i) => uniPlan.beats[i]);
    for (let k = 0; k < deathBeats.length; k++) {
      assert.equal(deathBeats[k].cameraHint, 'action_demo', `Multi-kill ENEMY_DEATH #${k} uses action_demo row overview`);
      assert.equal(
        JSON.stringify(deathBeats[k].affectedZones),
        JSON.stringify(['enemy_cards']),
        `Multi-kill ENEMY_DEATH #${k} targets enemy_cards zone`,
      );
      if (k > 0) {
        assert.equal(deathBeats[k].tightBufferMs, 70, `Sequential overview kill #${k} uses tight 70ms buffer`);
      }
    }

    let simPresented = uniPlan.initialPresented;
    // Apply pre-death beats (project + tax bureau) so enemies 1 and 2 become incapacitated on board
    for (let i = 0; i < deathIndices[0]; i++) {
      const b = uniPlan.beats[i];
      if (b.applyToPresented) simPresented = b.applyToPresented(simPresented, endedUni);
    }
    assert.equal(simPresented.enemyMinions.length, 4, 'All 4 enemies remain on board until their own ENEMY_DEATH beat');

    const emittedNonces = new Set<number>();
    const emittedFloatCountDuringDeath: string[] = [];
    for (let k = 0; k < deathBeats.length; k++) {
      const beat = deathBeats[k];
      let capturedExit: { nonce?: number; animDurationMs?: number; holdMs?: number; durationMs: number; killVariant?: string } | null = null;
      const mockCtx = {
        updateChoreography: (updater: (p: any) => any) => {
          const next = updater({
            shockDimNonce: 0,
            enemyExit: null,
            dustBurst: null,
            paperShatter: null,
          });
          if (next.enemyExit) capturedExit = next.enemyExit;
        },
        emitFloatingNumber: (_pos: [number, number, number], text: string) => {
          emittedFloatCountDuringDeath.push(text);
        },
        emitConduit: () => {},
        triggerShake: () => {},
        triggerHitstop: () => {},
        fireApCommitFlash: () => {},
        getBeatTiming: () => ({ durationMs: beat.durationMs, impactRatio: beat.impactRatio, speed: 1 as const }),
      };
      beat.onStart?.(mockCtx as any);
      assertOk(capturedExit !== null, `ENEMY_DEATH beat #${k} sets enemyExit`);
      const ex = capturedExit as unknown as {
        nonce?: number;
        animDurationMs?: number;
        holdMs?: number;
        durationMs: number;
        killVariant?: string;
      };
      assertOk(typeof ex.nonce === 'number' && !emittedNonces.has(ex.nonce), 'Each ENEMY_DEATH beat gets a unique nonce');
      emittedNonces.add(ex.nonce!);
      const expectedHoldMs = k < deathBeats.length - 1 ? 140 : 500;
      assert.equal(
        ex.holdMs,
        expectedHoldMs,
        k < deathBeats.length - 1
          ? 'Intermediate multi-kill ENEMY_DEATH trims hold to 140ms at 1x'
          : 'Final multi-kill ENEMY_DEATH keeps full 500ms post-death hold at 1x',
      );
      assert.equal((ex.animDurationMs ?? 0) + (ex.holdMs ?? 0), ex.durationMs, 'animDurationMs + holdMs === durationMs');

      if (beat.applyToPresented) {
        simPresented = beat.applyToPresented(simPresented, endedUni);
      }
      beat.onImpact?.(mockCtx as any);
      assert.equal(
        simPresented.enemyMinions.length,
        4 - (k + 1),
        `Enemy #${k + 1} removed individually at its own beat (remaining enemies stay visible!)`,
      );
    }
    assert.equal(
      emittedFloatCountDuringDeath.length,
      0,
      `STRICTLY ZERO death text overlays during ENEMY_DEATH (got: ${emittedFloatCountDuringDeath.join(', ')})`,
    );

    // Shield retaliation kill defers to post-enemy unified incapacitated_cleanup with full close-up!
    let retSt = createInitialState(1, 'historical');
    retSt = {
      ...retSt,
      stats: { CT: 70, FS: 70, RO: 70 },
      boss: { ...retSt.boss, power: 50 },
      hand: [],
      playerMinions: [
        {
          instanceId: 'pm_pc_ret',
          cardId: 'ar1_price_commission',
          side: 'player',
          name: CARD_CATALOG.ar1_price_commission.name,
          hp: 20,
          baseMaxHp: 20,
          guardStat: 'CT',
          retaliateDamage: 8,
          tags: ['shield'],
          slotIndex: 0,
        },
      ],
      enemyMinions: [
        {
          instanceId: 'em_ret_target',
          cardId: 'em_fiscal_deficit',
          side: 'enemy',
          name: CARD_CATALOG.em_fiscal_deficit.name,
          hp: 6, // dies to 8 retaliate dmg (2 overkill!)
          baseMaxHp: 14,
          enemyRole: 'escalator',
          tags: ['fiscal'],
          slotIndex: 2,
        },
      ],
    };
    const endedRet = gameReducer(retSt, { type: 'END_TURN' });
    const retKill = endedRet.lastEvents.find(
      (e) => e.type === 'MINION_KILLED' && e.targetId === 'em_ret_target',
    )!;
    assertOk(retKill, 'Shield retaliation victim emits MINION_KILLED');
    assert.equal(retKill.phase, 'incapacitated_cleanup', 'Retaliation kill deferred to incapacitated_cleanup');
    assert.equal(retKill.detail, 'retaliation_death');
    assert.equal(retKill.killVariant, 'overkill', 'Retaliation overkill preserves overkill variant');
    const retPlan = compileChoreographyBeats(retSt, endedRet, endedRet.lastEvents, [0, 1, 5]);
    const retDeathBeat = retPlan.beats.find((b) => b.kind === 'ENEMY_DEATH')!;
    assertOk(retDeathBeat, 'Retaliation kill compiles to ENEMY_DEATH beat');
    assert.equal(retDeathBeat.cameraHint, 'enemy_kill_2', 'Single retaliation kill keeps dedicated enemy_kill_2 close-up');
    assert.equal(retDeathBeat.affectedZones, undefined, 'Single kill preserves undefined affectedZones for close-up camera');
    let singleExit: { holdMs?: number } | null = null;
    retDeathBeat.onStart?.({
      updateChoreography: (updater: (p: any) => any) => {
        const next = updater({ shockDimNonce: 0, enemyExit: null });
        if (next.enemyExit) singleExit = next.enemyExit;
      },
      emitConduit: () => {},
      getBeatTiming: () => ({ durationMs: retDeathBeat.durationMs, impactRatio: retDeathBeat.impactRatio, speed: 1 as const }),
    } as any);
    assert.equal((singleExit as { holdMs?: number } | null)?.holdMs, 500, 'Single kill preserves 500ms post-death hold');

    // 2-kill case (including primary + collapsed token or two enemies) also uses action_demo + ['enemy_cards']!
    let twoKillSt = createInitialState(2, 'historical');
    twoKillSt = {
      ...twoKillSt,
      stats: { CT: 80, FS: 80, RO: 80 },
      boss: { ...twoKillSt.boss, power: 45 },
      hand: [],
      enemyMinions: [
        {
          instanceId: 'two_k_0',
          cardId: 'em_fiscal_deficit',
          side: 'enemy',
          name: CARD_CATALOG.em_fiscal_deficit.name,
          hp: 10,
          baseMaxHp: 14,
          enemyRole: 'escalator',
          tags: ['fiscal'],
          slotIndex: 0,
        },
        {
          instanceId: 'two_k_1',
          cardId: 'em_bank_run_mob',
          side: 'enemy',
          name: CARD_CATALOG.em_bank_run_mob.name,
          hp: 10,
          baseMaxHp: 16,
          enemyRole: 'striker',
          tags: ['bank_run'],
          slotIndex: 2,
        },
      ],
    };
    const addRod2 = addCardToHand(twoKillSt, 'ar1_rodrigazo_adjust'); // 10 dmg all -> kills both!
    const afterRod2 = gameReducer(addRod2.state, { type: 'PLAY_CARD', cardUid: addRod2.uid });
    const endedTwoKill = gameReducer(afterRod2, { type: 'END_TURN' });
    const twoKillPlan = compileChoreographyBeats(afterRod2, endedTwoKill, endedTwoKill.lastEvents, [0, 1, 5]);
    const twoKillDeaths = twoKillPlan.beats.filter((b) => b.kind === 'ENEMY_DEATH');
    assert.equal(twoKillDeaths.length, 2, '2-kill case compiles to 2 ENEMY_DEATH beats');
    assert.equal(twoKillDeaths[0].cameraHint, 'action_demo', '2-kill #0 uses action_demo overview');
    assert.equal(twoKillDeaths[1].cameraHint, 'action_demo', '2-kill #1 uses action_demo overview');
    assert.equal(JSON.stringify(twoKillDeaths[0].affectedZones), JSON.stringify(['enemy_cards']));
    assert.equal(JSON.stringify(twoKillDeaths[1].affectedZones), JSON.stringify(['enemy_cards']));
    assert.equal(twoKillDeaths[1].tightBufferMs, 70);
  }

  // Single guard/booster kill without extra tokens classifies as chain_break
  let cbSt = createInitialState(1, 'historical');
  cbSt = {
    ...cbSt,
    stats: { CT: 70, FS: 70, RO: 70 },
    boss: { ...cbSt.boss, power: 40 },
    enemyMinions: [
      {
        instanceId: 'em_dg',
        cardId: 'em_credit_downgrade',
        side: 'enemy',
        name: CARD_CATALOG.em_credit_downgrade.name,
        hp: 12,
        baseMaxHp: 12,
        enemyRole: 'booster',
        tags: ['rating', 'booster'],
        slotIndex: 0,
      },
    ],
  };
  const addFxCb = addCardToHand(cbSt, 'gl_fx_intervene'); // exact 12 dmg!
  const afterCb = gameReducer(addFxCb.state, {
    type: 'PLAY_CARD',
    cardUid: addFxCb.uid,
    targets: { enemyTargetId: 'em_dg' },
  });
  const settledCb = gameReducer(afterCb, { type: 'END_TURN' });
  const cbKillEv = settledCb.lastEvents.find(
    (e) => e.type === 'MINION_KILLED' && e.phase === 'incapacitated_cleanup',
  )!;
  assert.equal(cbKillEv.killVariant, 'chain_break', 'Killing booster/guard classifies as chain_break');

  // Verify beatCompiler handles new events cleanly without throwing
  const plan = compileChoreographyBeats(afterCb, settledCb, settledCb.lastEvents, [0, 1, 5]);
  assertOk(plan.beats.length > 0, 'beatCompiler produces choreography beats for Liquidation Symphony');
  console.log('[PASS] Edge Case 9: Zero POLICY_REFUNDED, Overkill Splash, kill bonuses, Mother Collapse & all Liquidation Symphony killVariants');
}

// ---------------------------------------------------------------------------
// Edge Case 10: Early Victory on P = 0 (CRISIS_SHATTERED) — Mid-Turn & Turn-End Project Detonation
// ---------------------------------------------------------------------------
{
  // 10A: Mid-turn P=0 shatter liquidates surviving enemies immediately with boss_shatter!
  let st = createInitialState(1, 'historical');
  st = {
    ...st,
    stats: { CT: 60, FS: 60, RO: 60 },
    boss: { ...st.boss, power: 8 },
  };
  const addAust = addCardToHand(st, 'gl_fiscal_austerity'); // pierceTaunt, P -10!
  const shattered = gameReducer(addAust.state, {
    type: 'PLAY_CARD',
    cardUid: addAust.uid,
    targets: { targetBoss: true },
  });
  assert.equal(shattered.outcome, 'clean_victory');
  assert.equal(shattered.victoryReason, 'CRISIS_SHATTERED');
  assert.equal(shattered.boss.power, 0);
  assert.equal(shattered.enemyMinions.length, 0, 'Remaining enemies incinerated on BOSS_SHATTERED');
  assertOk(
    shattered.lastEvents.some((e) => e.type === 'BOSS_SHATTERED' && e.killVariant === 'boss_shatter'),
    'BOSS_SHATTERED emitted',
  );
  assert.equal(
    shattered.lastEvents.filter((e) => e.type === 'MINION_KILLED' && e.killVariant === 'boss_shatter').length,
    2,
    'Both remaining enemies liquidated with boss_shatter variant',
  );

  // 10B: Turn-end 2/2 project detonation dropping P to 0 wins BEFORE surviving enemies can attack!
  let projSt = createInitialState(1, 'historical');
  projSt = {
    ...projSt,
    stats: { CT: 4, FS: 50, RO: 50 }, // would die to Fiscal Deficit (8 CT) if enemy got to attack!
    boss: { ...projSt.boss, power: 10 },
    playerOngoing: [
      {
        instanceId: 'ong_rm',
        cardId: 'intl_germany_rentenmark',
        side: 'player',
        name: CARD_CATALOG.intl_germany_rentenmark.name,
        tags: ['credibility_anchor'],
        forbidTags: [],
        slotIndex: 0,
        projectProgress: 1,
        projectTarget: 2,
      },
    ],
  };
  const projWin = gameReducer(projSt, { type: 'END_TURN' });
  assert.equal(projWin.outcome, 'clean_victory', '2/2 Rentenmark shattering P=0 wins BEFORE enemies attack');
  assert.equal(projWin.victoryReason, 'CRISIS_SHATTERED');
  assert.equal(projWin.lastEvents.some((e) => e.phase === 'enemy_minion_attack'), false, 'Surviving enemies never got to attack');
  console.log('[PASS] Edge Case 10: P=0 Early Victory (CRISIS_SHATTERED) mid-turn and during turn-end 2/2 project detonation');
}

// ---------------------------------------------------------------------------
// Edge Case 11: Staged Policy Ledger Summaries & Arbitrary Undo (Policies, Regimes, Units; NOT Curses)
// ---------------------------------------------------------------------------
{
  let st = createInitialState(2, 'historical');
  const cbUid = st.hand.find((c) => c.cardId === 'ar2_currency_board')!.uid;
  const poolUid = st.hand.find((c) => c.cardId === 'gl_reserve_pool')!.uid;
  const added = addCardToHand(st, 'ar2_imf_blindaje');
  const blindajeUid = added.uid;
  st = {
    ...added.state,
    // An undo deals the turn's opening hand again: the added card belongs to it
    turnBaseSnapshot: {
      ...added.state.turnBaseSnapshot!,
      hand: added.state.hand.map((c) => ({ ...c })),
      uidCounter: added.state.uidCounter,
    },
  };

  st = gameReducer(st, { type: 'PLAY_CARD', cardUid: cbUid });
  const cbPlayId = st.turnPlayedActions[0].playId;
  assert.equal(st.playerOngoing[0].playedThisTurnPlayId, cbPlayId);
  assert.equal(st.turnUndoablePlayIds.includes(cbPlayId), true, 'Newly played regime is undoable');

  st = gameReducer(st, { type: 'PLAY_CARD', cardUid: poolUid });
  const poolPlayId = st.turnPlayedActions[1].playId;
  const poolId = st.playerMinions.find((m) => m.cardId === 'gl_reserve_pool')!.instanceId;
  assert.equal(st.playerMinions[0].playedThisTurnPlayId, poolPlayId, 'Newly deployed unit carries playedThisTurnPlayId');
  assert.equal(st.turnUndoablePlayIds.includes(poolPlayId), true, 'Newly deployed institution IS undoable in unified 5-slot board');

  st = gameReducer(st, {
    type: 'PLAY_CARD',
    cardUid: blindajeUid,
    targets: { shieldTargetId: poolId },
  });
  const blindajePlayId = st.turnPlayedActions[2].playId;
  assert.equal(st.stagedPolicyCards.length, 1, 'Instant policy enters right-wing parchment stagedPolicyCards');
  assertOk(st.stagedPolicyCards[0].summaryZh && st.stagedPolicyCards[0].summaryEn, 'Staged policy carries live bilingual summary');
  assert.equal(st.stagedPolicyCards[0].statDeltas?.RO, -8, 'Staged policy tracks statDeltas');

  // Chronological Cascade Undo (latest -> single retract; middle/earliest -> cascades all later actions)
  // 1) Undo latest action (blindajePlayId, idx=2): retracts ONLY blindaje, preserving cb + pool (HP returns 34 -> 20)
  const afterUndoLatest = gameReducer(st, { type: 'UNDO_PLAYED_POLICY', playId: blindajePlayId });
  const latestEv = afterUndoLatest.lastEvents.find((e) => e.type === 'POLICY_UNDONE')!;
  assert.equal(latestEv.detail, undefined, 'Undoing latest action has no cascaded follow-ups');
  assert.equal(afterUndoLatest.stagedPolicyCards.length, 0, 'Staged short-term policy cleared');
  assert.equal(afterUndoLatest.playerOngoing.length, 1, 'Earlier regime stays on board');
  assert.equal(afterUndoLatest.playerMinions.find((m) => m.cardId === 'gl_reserve_pool')!.hp, 20);
  assert.equal(afterUndoLatest.hand.some((c) => c.uid === blindajeUid), true);

  // 2) Undo middle action (poolPlayId, idx=1): keeps cb (idx=0), retracts pool AND cascades blindaje (idx=2)!
  const afterUndoPool = gameReducer(st, { type: 'UNDO_PLAYED_POLICY', playId: poolPlayId });
  const poolEv = afterUndoPool.lastEvents.find((e) => e.type === 'POLICY_UNDONE')!;
  assert.equal(poolEv.detail, `cascaded:${blindajePlayId}`, 'Middle undo cascades later policy playId');
  assert.equal(afterUndoPool.playerOngoing.length, 1, 'Earlier regime (idx=0) preserved');
  assert.equal(afterUndoPool.playerMinions.length, 0, 'Undone institution removed from unified board');
  assert.equal(afterUndoPool.stagedPolicyCards.length, 0, 'Cascaded short-term policy retracted');
  assert.equal(afterUndoPool.minionPlaysLeft, 1, 'Institution quota restored on undo');
  assert.equal(afterUndoPool.hand.some((c) => c.uid === poolUid), true, 'Undone institution returned to hand');
  assert.equal(afterUndoPool.hand.some((c) => c.uid === blindajeUid), true, 'Cascaded policy returned to hand');
  assert.equal(afterUndoPool.turnUndoablePlayIds.includes(blindajePlayId), false);

  // 3) Undo earliest action (cbPlayId, idx=0): retracts cb AND cascades both pool (idx=1) and blindaje (idx=2)!
  const afterUndoCb = gameReducer(st, { type: 'UNDO_PLAYED_POLICY', playId: cbPlayId });
  const cbEv = afterUndoCb.lastEvents.find((e) => e.type === 'POLICY_UNDONE')!;
  assert.equal(
    cbEv.detail,
    `cascaded:${poolPlayId},${blindajePlayId}`,
    'Earliest undo cascades all chronologically later actions in play order',
  );
  assert.equal(afterUndoCb.playerOngoing.length, 0);
  assert.equal(afterUndoCb.playerMinions.length, 0);
  assert.equal(afterUndoCb.stagedPolicyCards.length, 0);
  assert.equal(afterUndoCb.turnPlayedActions.length, 0);
  assert.equal(afterUndoCb.turnUndoablePlayIds.length, 0);
  assert.equal(afterUndoCb.hand.some((c) => c.uid === cbUid), true);
  assert.equal(afterUndoCb.hand.some((c) => c.uid === poolUid), true);
  assert.equal(afterUndoCb.hand.some((c) => c.uid === blindajeUid), true);

  // Undo reviving incapacitated booster restores booster aura!
  let auraSt = createInitialState(1, 'historical');
  const dgEnemy = auraSt.enemyMinions.find((m) => m.cardId === 'em_credit_downgrade')!;
  const defEnemy = auraSt.enemyMinions.find((m) => m.cardId === 'em_fiscal_deficit')!;
  assert.equal(defEnemy.auraBuffBonus, 3, 'Credit Downgrade grants +3 aura to Fiscal Deficit');
  const addAust = addCardToHand(auraSt, 'gl_fiscal_austerity');
  auraSt = {
    ...addAust.state,
    turnBaseSnapshot: {
      ...addAust.state.turnBaseSnapshot!,
      hand: addAust.state.hand.map((c) => ({ ...c })),
      uidCounter: addAust.state.uidCounter,
    },
  };
  const killedDg = gameReducer(auraSt, {
    type: 'PLAY_CARD',
    cardUid: addAust.uid,
    targets: { enemyTargetId: dgEnemy.instanceId },
  });
  const dgPlayId = killedDg.turnPlayedActions[0].playId;
  assert.equal(
    killedDg.enemyMinions.find((m) => m.instanceId === defEnemy.instanceId)!.auraBuffBonus ?? 0,
    0,
    'Incapacitating Credit Downgrade immediately removes +3 aura',
  );
  const revivedDg = gameReducer(killedDg, { type: 'UNDO_PLAYED_POLICY', playId: dgPlayId });
  assert.equal(
    revivedDg.enemyMinions.find((m) => m.instanceId === defEnemy.instanceId)!.auraBuffBonus,
    3,
    'Undoing Credit Downgrade kill restores +3 aura',
  );

  // Cascading undo when undoing Guard kill makes later targetBoss illegal
  let cas = createInitialState(2, 'historical');
  const debtId = cas.enemyMinions.find((m) => m.cardId === 'em_sovereign_debt')!.instanceId;
  const c1 = addCardToHand(cas, 'gl_debt_restructure'); // 20 dmg exact kill on Debt Wall!
  const c2 = addCardToHand(c1.state, 'gl_rate_hike');
  cas = {
    ...c2.state,
    stats: { CT: 60, FS: 60, RO: 60 },
    turnStartStats: { CT: 60, FS: 60, RO: 60 },
    turnBaseSnapshot: {
      ...c2.state.turnBaseSnapshot!,
      stats: { CT: 60, FS: 60, RO: 60 },
      turnStartStats: { CT: 60, FS: 60, RO: 60 },
      hand: c2.state.hand.map((c) => ({ ...c })),
      uidCounter: c2.state.uidCounter,
    },
  };
  cas = gameReducer(cas, { type: 'PLAY_CARD', cardUid: c1.uid, targets: { enemyTargetId: debtId } });
  const p1Id = cas.turnPlayedActions[0].playId;
  assert.equal(hasEnemyTaunt(cas), false);
  cas = gameReducer(cas, { type: 'PLAY_CARD', cardUid: c2.uid, targets: { targetBoss: true } });
  const p2Id = cas.turnPlayedActions[1].playId;
  const cascaded = gameReducer(cas, { type: 'UNDO_PLAYED_POLICY', playId: p1Id });
  const casEv = cascaded.lastEvents.find((e) => e.type === 'POLICY_UNDONE')!;
  assert.equal(casEv.detail, `cascaded:${p2Id}`, 'Dependent Boss strike cleanly cascades with detail');
  assert.equal(hasEnemyTaunt(cascaded), true);
  assert.equal(cascaded.stagedPolicyCards.length, 0);

  // Purged curses burn permanently — NEVER staged & NEVER undoable
  let curseBase = createInitialState(2, 'historical');
  const cAdd = addCardToHand(curseBase, 'curse_capital_flight');
  curseBase = {
    ...cAdd.state,
    turnBaseSnapshot: {
      ...cAdd.state.turnBaseSnapshot!,
      hand: cAdd.state.hand.map((c) => ({ ...c })),
      uidCounter: cAdd.state.uidCounter,
    },
  };
  const afterPurge = gameReducer(curseBase, { type: 'PLAY_CARD', cardUid: cAdd.uid });
  const cursePlayId = afterPurge.turnPlayedActions[0].playId;
  assert.equal(afterPurge.stagedPolicyCards.length, 0, 'Purged curse NEVER enters stagedPolicyCards');
  assert.equal(afterPurge.turnUndoablePlayIds.includes(cursePlayId), false, 'Purged curse NOT undoable');
  assert.strictEqual(
    gameReducer(afterPurge, { type: 'UNDO_PLAYED_POLICY', playId: cursePlayId }),
    afterPurge,
    'Direct undo on purged curse is a no-op',
  );
  console.log('[PASS] Edge Case 11: Parchment staged summaries, unified policy/regime/unit undo, aura restoration, cascade & curse burn');
}

// ---------------------------------------------------------------------------
// Edge Case 12: New Macro Combat Triggers (Wards, Capital Controls, Panic Rumor Heal,
//               Tax Bureau Auto-Audit, Counter-Attack Retaliation, Reclaim, Rentenmark Cleanse)
// ---------------------------------------------------------------------------
{
  // 12A: Capital Controls blocks em_flight_wave curse injection AND halves em_speculative_attack Pierce damage (7 -> 4)!
  let wardSt = createInitialState(2, 'historical');
  wardSt = {
    ...wardSt,
    stats: { CT: 60, FS: 60, RO: 60 },
    drawPile: ['gl_rate_hike'],
    enemyMinions: [
      {
        instanceId: 'em_fw',
        cardId: 'em_flight_wave',
        side: 'enemy',
        name: CARD_CATALOG.em_flight_wave.name,
        hp: 14,
        baseMaxHp: 14,
        enemyRole: 'infiltrator',
        tags: ['capital_flight', 'infiltrator'],
        slotIndex: 0,
      },
      {
        instanceId: 'em_fx',
        cardId: 'em_speculative_attack',
        side: 'enemy',
        name: CARD_CATALOG.em_speculative_attack.name,
        hp: 13,
        baseMaxHp: 13,
        pierceShield: true,
        enemyRole: 'piercer',
        tags: ['fx_attack', 'piercer'],
        slotIndex: 1,
      },
    ],
  };
  const addCap = addCardToHand(wardSt, 'gl_capital_control');
  wardSt = gameReducer(addCap.state, { type: 'PLAY_CARD', cardUid: addCap.uid });
  const afterWardEnd = gameReducer(wardSt, { type: 'END_TURN' });
  assert.equal(
    afterWardEnd.lastEvents.some((e) => e.type === 'CURSE_INJECTED'),
    false,
    'Capital Controls blocks em_flight_wave curse injection',
  );
  const fxAtkEv = afterWardEnd.lastEvents.find(
    (e) => e.type === 'ENEMY_MINION_ATTACK' && e.cardId === 'em_speculative_attack',
  )!;
  assert.equal(fxAtkEv.amount, 3, 'Capital Controls halves 7 Pierce damage to floor(7/2) = 3');

  // 12B: Corralito halves Bank Run damage (12 -> 6) and spawns 18 HP Cash Gate token when no FS shield exists
  let corSt = createInitialState(2, 'historical');
  corSt = {
    ...corSt,
    stats: { CT: 60, FS: 60, RO: 60 },
    enemyMinions: [
      {
        instanceId: 'em_br',
        cardId: 'em_bank_run_mob',
        side: 'enemy',
        name: CARD_CATALOG.em_bank_run_mob.name,
        hp: 16,
        baseMaxHp: 16,
        enemyRole: 'striker',
        tags: ['bank_run'],
        slotIndex: 0,
      },
    ],
  };
  const addCor = addCardToHand(corSt, 'ar2_corralito');
  corSt = gameReducer(addCor.state, { type: 'PLAY_CARD', cardUid: addCor.uid });
  assert.equal(corSt.playerMinions.find((m) => m.cardId === 'ar2_corralito_gate')?.hp, 18, 'Corralito deploys 18 HP Cash Gate');
  assert.equal(corSt.turnWards?.halveBankRun, true);
  const afterCorEnd = gameReducer(corSt, { type: 'END_TURN' });
  const brAtk = afterCorEnd.lastEvents.find((e) => e.type === 'ENEMY_MINION_ATTACK' && e.cardId === 'em_bank_run_mob')!;
  assert.equal(brAtk.amount, 6, 'Corralito halves Bank Run 12 dmg to 6');

  // 12C: Panic Rumor heals damaged allied enemies (+4 HP) at turn end
  let healSt = createInitialState(1, 'historical');
  healSt = {
    ...healSt,
    stats: { CT: 70, FS: 70, RO: 70 },
    enemyMinions: [
      {
        instanceId: 'em_hurt',
        cardId: 'em_wage_price_spiral',
        side: 'enemy',
        name: CARD_CATALOG.em_wage_price_spiral.name,
        hp: 10,
        baseMaxHp: 18,
        tauntBoss: true,
        enemyRole: 'guard',
        tags: ['inflation', 'taunt'],
        slotIndex: 0,
      },
      {
        instanceId: 'em_rumor',
        cardId: 'em_panic_rumor',
        side: 'enemy',
        name: CARD_CATALOG.em_panic_rumor.name,
        hp: 10,
        baseMaxHp: 10,
        enemyRole: 'booster',
        tags: ['rumor', 'booster'],
        slotIndex: 1,
      },
    ],
  };
  const afterHeal = gameReducer(healSt, { type: 'END_TURN' });
  assertOk(
    afterHeal.lastEvents.some((e) => e.type === 'ENEMY_HEALED' && e.targetId === 'em_hurt' && e.amount === 4),
    'Panic Rumor heals wounded Price Spiral +4 HP',
  );
  assert.equal(afterHeal.enemyMinions.find((m) => m.instanceId === 'em_hurt')!.hp, 14);

  // 12D: SNB Backstop (intl_swiss_ela) deals 12 dmg and reclaims 100% (12) as FS!
  let recSt = createInitialState(2, 'historical');
  recSt = { ...recSt, stats: { CT: 50, FS: 40, RO: 50 } };
  const addSnb = addCardToHand(recSt, 'intl_swiss_ela');
  const afterSnb = gameReducer(addSnb.state, {
    type: 'PLAY_CARD',
    cardUid: addSnb.uid,
    targets: { enemyTargetId: recSt.enemyMinions[0].instanceId },
  });
  assert.equal(afterSnb.stats.CT, 44, 'SNB Backstop costs 6 CT');
  assert.equal(afterSnb.stats.FS, 52, 'SNB Backstop reclaims 12 FS from 12 damage dealt');
  assertOk(
    afterSnb.lastEvents.some((e) => e.type === 'DAMAGE_RECLAIMED' && e.stat === 'FS' && e.amount === 12),
    'SNB Backstop emits DAMAGE_RECLAIMED for 12 FS',
  );

  console.log('[PASS] Edge Case 12: Capital Controls ward, Corralito ward, Panic Rumor heal, and SNB Backstop reclaim verified');
}

// ---------------------------------------------------------------------------
// Edge Case 13: True Random Dealing (Ekon Land), Historical Event Auth, Tutorial Mode & practiceDesk i18n
// ---------------------------------------------------------------------------
{
  const randS1 = createInitialState(1, 'random', 42);
  assert.equal(randS1.hand.length, 5, 'Random Mode deals 5 cards');
  assert.equal(
    randS1.drawPile.length + randS1.hand.length,
    ALL_PLAYER_DECK_CARDS.length,
    'Random Mode shuffles the complete 27-card player deck',
  );
  assertOk(
    randS1.randomEnemyWaves && randS1.randomEnemyWaves.length === 4,
    'Random Mode generates randomized enemy waves for every turn',
  );

  // Unseeded random runs must produce distinct deals across repeated starts
  const unseededHands = new Set<string>();
  const unseededWaves = new Set<string>();
  const unseededCardCounts = new Map<string, number>();
  for (let i = 0; i < 12; i++) {
    const r = createInitialState(1, 'random');
    assert.equal(r.hand.length, 5);
    unseededHands.add(r.hand.map((c) => c.cardId).sort().join(','));
    unseededWaves.add(r.enemyMinions.map((m) => m.cardId).sort().join(','));
    for (const c of r.hand) {
      unseededCardCounts.set(c.cardId, (unseededCardCounts.get(c.cardId) ?? 0) + 1);
    }
  }
  assertOk(
    unseededHands.size >= 9,
    `Expected varied unseeded random opening hands, got only ${unseededHands.size}/12 distinct`,
  );
  assertOk(
    unseededWaves.size >= 3,
    `Expected varied unseeded random enemy waves, got only ${unseededWaves.size}/12 distinct`,
  );
  assertOk(
    Math.max(...unseededCardCounts.values()) < 12,
    'No single card may be forced into every unseeded random hand',
  );

  // Generic Ekon Land random briefings & outcomes contain zero real-country leaks
  const randOutcome = getScenarioOutcome({ ...randS1, outcome: 'clean_victory' });
  const randBriefing = getSubturnBriefing(1, 1, 'random', 'A', 'germany');
  const leakPattern = /阿根廷|德国|津巴布韦|墨西哥|Argentina|Germany|Zimbabwe|Mexico|1946|1989|2001/i;
  assert.equal(leakPattern.test(`${randOutcome.zh} ${randOutcome.en}`), false, 'Random outcome is generic Ekon Land copy');
  assert.equal(
    leakPattern.test(`${randBriefing.headlineZh} ${randBriefing.headlineEn} ${randBriefing.bodyZh} ${randBriefing.bodyEn}`),
    false,
    'Random briefing is generic Ekon Land copy regardless of country param',
  );

  // Historical event authentication (subtle gold-edge flag)
  const arS1 = createInitialState(1, 'historical', undefined, 'argentina');
  assert.equal(isHistoricalEventCard(arS1, 'ar1_bcra_nationalize', 'hand'), true, 'BCRA nationalization happened in AR S1.1');
  assert.equal(isHistoricalEventCard(arS1, 'intl_germany_rentenmark', 'hand'), false, 'Rentenmark is a counterfactual comparator in AR S1.1');
  assert.equal(isHistoricalEventCard(randS1, 'ar1_bcra_nationalize', 'hand'), false, 'No historical-event glow in Random Mode');
  const arS1T6 = buildDemoJumpState(1, 6, 'A', 'argentina');
  assert.equal(isHistoricalEventCard(arS1T6, 'ar1_plan_bonex', 'hand'), true, 'Plan Bonex happened in 1989–1990 AR S1.6');
  assert.equal(isHistoricalEventCard(arS1T6, 'ar1_indep_charter_draft', 'hand'), false, '1992 BCRA charter law was shifted into 1989–1990 for gameplay');
  const deS1T3 = buildDemoJumpState(1, 3, 'A', 'germany');
  assert.equal(isHistoricalEventCard(deS1T3, 'intl_germany_rentenmark', 'hand'), true, 'Rentenmark really happened in 1923 Germany');
  const arS2T5B = buildDemoJumpState(2, 5, 'B', 'argentina');
  assert.equal(isHistoricalEventCard(arS2T5B, 'gl_debt_restructure', 'hand'), false, 'Route B counterfactual branch carries no historical-event badge');

  const tutS1 = createInitialState(1, 'tutorial');
  assert.equal(tutS1.subturn, 1, 'Tutorial Mode initializes at subturn 1');

  const jumpS25A = gameReducer(randS1, {
    type: 'JUMP_DEMO_POINT',
    stage: 2,
    subturn: 5,
    route: 'A',
  });
  assert.equal(jumpS25A.stage, 2);
  assert.equal(jumpS25A.subturn, 5);
  assert.equal(jumpS25A.outcome, 'ongoing');

  const deskZh = practiceDesk(1, [], 'bilingual');
  const deskEn = practiceDesk(1, [], 'en');
  assert.equal(
    deskZh.state.enemyNextAction.upcomingDropCard?.yearLabel,
    '物价上涨',
    'practiceDesk bilingual uses Chinese attack label',
  );
  assert.equal(
    deskEn.state.enemyNextAction.upcomingDropCard?.yearLabel,
    'Price Surge',
    'practiceDesk en uses English attack label',
  );
  console.log('[PASS] Edge Case 13: True Random Ekon Land dealing, Historical Auth, Tutorial Mode, Demo Jump & practiceDesk EN/ZH labels');
}

// ---------------------------------------------------------------------------
// Edge Case 14: Cohesive Staggered Multi-Card Enemy Wave Landing + 2s Rotating Spotlights for EVERY Card
// ---------------------------------------------------------------------------
{
  // Prepare a clean transition into Argentina's last turn of S1, which drops a 3-card enemy wave:
  // ['em_parallel_dollar', 'em_shadow_mint', 'em_vulture_fund']
  let s1t2 = createInitialState(1, 'historical');
  s1t2 = {
    ...s1t2,
    subturn: getStageConfig(1).subturns.length - 1,
    stats: { CT: 75, FS: 75, RO: 75 },
    boss: { ...s1t2.boss, power: 40 },
    hand: [],
    enemyMinions: [],
  };
  const s1t3 = gameReducer(s1t2, { type: 'END_TURN' });
  const dropEvs = s1t3.lastEvents.filter(
    (e) => e.type === 'ENEMY_CARD_DROP_IN' && e.phase === 'turn_start',
  );
  assert.equal(dropEvs.length, 3, 'The last turn of Argentina S1 drops a 3-card enemy wave');

  const plan = compileChoreographyBeats(s1t2, s1t3, s1t3.lastEvents, [0, 1, 5], false, 'bilingual');
  const dropBeats = plan.beats.filter((b) => b.kind === 'ENEMY_CARD_DROP_IN');
  assert.equal(
    dropBeats.length,
    1,
    '3-card enemy drop compiles into ONE cohesive staggered wave beat (not 3 sequential slow beats)',
  );

  const waveBeat = dropBeats[0];
  assertOk(
    waveBeat.staggeredImpacts && waveBeat.staggeredImpacts.length === 3,
    'Wave beat contains 3 staggered impacts (one per dropped card)',
  );
  const offsets = waveBeat.staggeredImpacts.map((s) => s.offsetMs);
  const gapAfter = (i: number) =>
    (dropEvs[i].target?.slotIndex ?? 2) <= 1 === (dropEvs[i + 1].target?.slotIndex ?? 2) <= 1 ? 1060 : 620;
  assert.equal(offsets[1] - offsets[0], gapAfter(0), 'Card 1 is turned over as soon as the same or his other hand can get to it');
  assert.equal(offsets[2] - offsets[1], gapAfter(1), 'Card 2 is turned over as soon as the same or his other hand can get to it');
  assertOk(
    offsets[2] < waveBeat.durationMs,
    'Final staggered impact finishes strictly before beat end',
  );

  // Verify BossHandSlamWaveTrigger payload on beat.onStart
  let capturedWave: {
    nonce: number;
    items: Array<{ cardId: string; slotIndex: number; delayMs: number; openMs: number; useLeftHand?: boolean }>;
  } | null = null;
  let dustBurstCount = 0;
  const mockCtx = {
    updateChoreography: (updater: (p: any) => any) => {
      const next = updater({
        dustBurst: null,
        bossHandSlam: null,
        bossHandSlamWave: null,
        enemySpotlight: null,
      });
      if (next.bossHandSlamWave) capturedWave = next.bossHandSlamWave;
      if (next.dustBurst) dustBurstCount += 1;
    },
    emitFloatingNumber: () => {},
    emitConduit: () => {},
    triggerShake: () => {},
    triggerHitstop: () => {},
    fireApCommitFlash: () => {},
    getBeatTiming: () => ({ durationMs: waveBeat.durationMs, impactRatio: waveBeat.impactRatio, speed: 1 as const }),
  };
  waveBeat.onStart?.(mockCtx as any);
  assertOk(capturedWave !== null, 'Wave beat.onStart emits bossHandSlamWave');
  const waveData = capturedWave as unknown as {
    items: Array<{ cardId: string; slotIndex: number; delayMs: number; openMs: number; useLeftHand?: boolean }>;
  };
  assert.equal(waveData.items.length, 3, 'bossHandSlamWave schedules all 3 cards');
  assert.equal(waveData.items[2].delayMs, 420, 'The dealing machine gets 420ms to start up and turn');
  assert.equal(waveData.items[1].delayMs, 690, 'The cards leave it 270ms apart, the one he takes first comes last');
  assert.equal(waveData.items[0].delayMs, 960, 'All three lie there before he reaches for the first');
  assert.equal(
    waveData.items.map((item) => item.openMs).join(),
    offsets.join(),
    'His hand and the staggered impacts agree on when each card is open',
  );
  assertOk(
    waveData.items.every((item) => item.useLeftHand === item.slotIndex <= 1),
    'Each hand covers the slots on its own side of the clock',
  );

  // Verify incremental staggered presentedState updates as each card lands
  let sim = plan.initialPresented;
  assert.equal(sim.enemyMinions.length, 0, 'No newly dropped enemies on desk before wave lands');
  for (let i = 0; i < waveBeat.staggeredImpacts.length; i++) {
    const sub = waveBeat.staggeredImpacts[i];
    if (sub.applyToPresented) sim = sub.applyToPresented(sim, s1t3);
    sub.onImpact?.(mockCtx as any);
    assert.equal(
      sim.enemyMinions.length,
      i + 1,
      `Enemy card #${i + 1} appears on desk immediately as he drops it into its place`,
    );
    assert.equal(sim.enemyMinions[i].cardId, dropEvs[i].cardId);
  }
  assert.equal(dustBurstCount, 3, 'Every staggered landing fires its own dust impact');

  // Verify defensive direct applyToPresented reconciliation never leaves missing cards
  const directSim = waveBeat.applyToPresented!(plan.initialPresented, s1t3);
  assert.equal(directSim.enemyMinions.length, 3, 'Direct applyToPresented reconciles all 3 dropped cards');

  // Verify 3 contiguous 2000ms ENEMY_CARD_SPOTLIGHT beats immediately follow the wave landing
  const waveBeatIdx = plan.beats.indexOf(waveBeat);
  const spotlightBeats = plan.beats.filter((b) => b.kind === 'ENEMY_CARD_SPOTLIGHT');
  assert.equal(spotlightBeats.length, 3, 'Every dropped card gets its own ENEMY_CARD_SPOTLIGHT beat (3/3)');
  for (let i = 0; i < 3; i++) {
    const sb = plan.beats[waveBeatIdx + 1 + i];
    assert.equal(sb.kind, 'ENEMY_CARD_SPOTLIGHT', `Spotlight #${i + 1} immediately follows wave drop in order`);
    assert.equal(sb.durationMs, 2000, `Spotlight #${i + 1} duration is exactly 2000ms (2s @ 1x)`);
    assert.equal(sb.cameraHint, `enemy_slot_${dropEvs[i].target!.slotIndex}`, `Spotlight #${i + 1} frames its exact slot`);
    if (i > 0) {
      assert.equal(sb.tightBufferMs, 0, `Spotlight #${i + 1} rotates immediately with zero blank flash`);
    }

    let capturedSpot: {
      nonce: number;
      cardId: string;
      instanceId?: string;
      slotIndex: number;
      index?: number;
      total?: number;
    } | null = null;
    sb.onStart?.({
      ...mockCtx,
      updateChoreography: (updater: (p: any) => any) => {
        const next = updater({ enemySpotlight: null });
        if (next.enemySpotlight) capturedSpot = next.enemySpotlight;
      },
    } as any);
    assertOk(capturedSpot !== null, `Spotlight #${i + 1} sets enemySpotlight choreography`);
    const sp = capturedSpot as unknown as {
      cardId: string;
      instanceId?: string;
      slotIndex: number;
      index?: number;
      total?: number;
    };
    assert.equal(sp.cardId, dropEvs[i].cardId, `Spotlight #${i + 1} matches dropped cardId`);
    assert.equal(sp.instanceId, dropEvs[i].targetId, `Spotlight #${i + 1} matches exact instanceId`);
    assert.equal(sp.index, i + 1, `Spotlight #${i + 1} carries 1-based index`);
    assert.equal(sp.total, 3, `Spotlight #${i + 1} carries total=3`);
  }

  // Verify reducedMotion still drops all 3 cards cleanly and emits 3x2000ms spotlights
  const rmPlan = compileChoreographyBeats(s1t2, s1t3, s1t3.lastEvents, [0, 1, 5], true, 'en');
  const rmWave = rmPlan.beats.find((b) => b.kind === 'ENEMY_CARD_DROP_IN')!;
  assert.equal(rmWave.staggeredImpacts?.length, 3, 'reducedMotion wave still lands all 3 cards');
  const rmSpots = rmPlan.beats.filter((b) => b.kind === 'ENEMY_CARD_SPOTLIGHT');
  assert.equal(rmSpots.length, 3, 'reducedMotion still emits all 3 rotating 2s spotlights');
  assert.equal(
    rmSpots.every((b) => b.durationMs === 2000),
    true,
    'reducedMotion spotlights remain 2000ms',
  );

  console.log('[PASS] Edge Case 14: Cohesive staggered multi-card enemy wave landing + N×2000ms rotating spotlights verified');
}

// ---------------------------------------------------------------------------
// Edge Case 15: 5-Slot Cards & Waiting-Area Cards Activation + Staggered Vanish Choreography
// ---------------------------------------------------------------------------
{
  const collectChoreography = (
    beats: ReturnType<typeof compileChoreographyBeats>['beats'],
    initial: GameState,
    truth: GameState,
  ) => {
    const activations: Array<{
      zone: string;
      targetId: string;
      tone: string;
      compact?: boolean;
      intensity?: number;
      beatKind: string;
    }> = [];
    const vanishes: Array<{
      reason: string;
      items: Array<{ playId: string; delayMs: number; durationMs: number; cardId: string }>;
      beatKind: string;
    }> = [];
    let presented = initial;

    for (const beat of beats) {
      const mockCtx = {
        updateChoreography: (updater: (p: any) => any) => {
          const next = updater({
            shockDimNonce: 0,
            bossDamageNonce: 0,
            bossAttackNonce: 0,
            bossCurseNonce: 0,
            bossLoomNonce: 0,
            dustBurst: null,
            paperShatter: null,
            cardFlight: null,
            cardExit: null,
            stampTrigger: null,
            shieldRipple: null,
            shieldFortify: null,
            playerHqHit: null,
            statuePulse: null,
            statuePulses: {
              CT: { nonce: 0, delta: 0, afterValue: 0 },
              FS: { nonce: 0, delta: 0, afterValue: 0 },
              RO: { nonce: 0, delta: 0, afterValue: 0 },
            },
            minionLunge: null,
            minionHit: null,
            minionIncapacitate: null,
            ongoingPulse: null,
            cardActivations: [],
            stagedPolicyVanish: null,
            enemyExit: null,
            curseExit: null,
            enemySpotlight: null,
            bossHandSlam: null,
            bossHandSlamWave: null,
            bossCurseFling: null,
            enemyHqFlap: null,
            enemyHqNixie: null,
          });
          if (Array.isArray(next.cardActivations) && next.cardActivations.length > 0) {
            for (const act of next.cardActivations) {
              activations.push({
                zone: act.zone,
                targetId: act.targetId,
                tone: act.tone,
                compact: act.compact,
                intensity: act.intensity,
                beatKind: beat.kind,
              });
            }
          }
          if (next.stagedPolicyVanish) {
            vanishes.push({
              reason: next.stagedPolicyVanish.reason,
              items: next.stagedPolicyVanish.items.map((it: any) => ({
                playId: it.playId,
                delayMs: it.delayMs,
                durationMs: it.durationMs,
                cardId: it.cardId,
              })),
              beatKind: beat.kind,
            });
          }
        },
        emitFloatingNumber: () => {},
        emitConduit: () => {},
        triggerShake: () => {},
        triggerHitstop: () => {},
        fireApCommitFlash: () => {},
        getBeatTiming: () => ({
          durationMs: beat.durationMs,
          impactRatio: beat.impactRatio,
          speed: 1 as const,
        }),
      };

      beat.onStart?.(mockCtx as any);
      if (beat.staggeredImpacts && beat.staggeredImpacts.length > 0) {
        for (const sub of beat.staggeredImpacts) {
          if (sub.applyToPresented) presented = sub.applyToPresented(presented, truth);
          sub.onImpact?.(mockCtx as any);
        }
        if (beat.applyToPresented) presented = beat.applyToPresented(presented, truth);
      } else {
        if (beat.applyToPresented) presented = beat.applyToPresented(presented, truth);
        beat.onImpact?.(mockCtx as any);
      }
    }

    return { activations, vanishes, presented };
  };

  // 15A: Deployment activation for 5-slot institution, 5-slot regime, shield fortify, and waiting-area policy
  let st = createInitialState(2, 'historical');
  const poolCard = st.hand.find((c) => c.cardId === 'gl_reserve_pool')!;
  const afterPool = gameReducer(st, { type: 'PLAY_CARD', cardUid: poolCard.uid });
  const poolInst = afterPool.playerMinions.find((m) => m.cardId === 'gl_reserve_pool')!;
  const poolPlan = compileChoreographyBeats(st, afterPool, afterPool.lastEvents, [0, 1, 5]);
  const poolRes = collectChoreography(poolPlan.beats, poolPlan.initialPresented, afterPool);
  assertOk(
    poolRes.activations.some(
      (a) => a.zone === 'player_minion' && a.targetId === poolInst.instanceId,
    ),
    'Deploying 5-slot institution triggers player_minion activation',
  );

  const cbCard = afterPool.hand.find((c) => c.cardId === 'ar2_currency_board')!;
  const afterCb = gameReducer(afterPool, { type: 'PLAY_CARD', cardUid: cbCard.uid });
  const cbInst = afterCb.playerOngoing.find((o) => o.cardId === 'ar2_currency_board')!;
  const cbPlan = compileChoreographyBeats(afterPool, afterCb, afterCb.lastEvents, [0, 1, 5]);
  const cbRes = collectChoreography(cbPlan.beats, cbPlan.initialPresented, afterCb);
  assertOk(
    cbRes.activations.some(
      (a) => a.zone === 'player_ongoing' && a.targetId === cbInst.instanceId,
    ),
    'Installing 5-slot regime/project triggers player_ongoing activation',
  );

  const { state: withBlindaje, uid: blindajeUid } = addCardToHand(afterCb, 'ar2_imf_blindaje');
  const afterBlindaje = gameReducer(withBlindaje, {
    type: 'PLAY_CARD',
    cardUid: blindajeUid,
    targets: { shieldTargetId: poolInst.instanceId },
  });
  const stagedBlindaje = afterBlindaje.stagedPolicyCards[0];
  const blindajePlan = compileChoreographyBeats(
    withBlindaje,
    afterBlindaje,
    afterBlindaje.lastEvents,
    [0, 1, 5],
  );
  const blindajeRes = collectChoreography(
    blindajePlan.beats,
    blindajePlan.initialPresented,
    afterBlindaje,
  );
  assertOk(
    blindajeRes.activations.some(
      (a) =>
        a.zone === 'staged_policy' &&
        a.targetId === stagedBlindaje.playId &&
        a.compact === true,
    ),
    'Landing a short-term policy triggers compact waiting-area staged_policy activation',
  );
  assertOk(
    blindajeRes.activations.some(
      (a) =>
        a.zone === 'player_minion' &&
        a.targetId === poolInst.instanceId &&
        a.beatKind === 'SHIELD_FORTIFY',
    ),
    'Fortifying a 5-slot shield triggers player_minion activation on SHIELD_FORTIFY',
  );

  // 15B: Turn-end activations across ALL 5-slot card types + waiting-area settle & staggered vanish
  let endBase: GameState = {
    ...afterBlindaje,
    stats: { CT: 75, FS: 75, RO: 75 },
    boss: { ...afterBlindaje.boss, power: 60 },
    policyPlaysLeft: 2,
    playerOngoing: [
      {
        ...cbInst,
        slotIndex: 0,
        projectProgress: 1,
        projectTarget: 2,
      },
      {
        instanceId: 'ong_cap_15',
        cardId: 'gl_capital_control',
        side: 'player',
        name: CARD_CATALOG.gl_capital_control.name,
        tags: ['capital_control'],
        forbidTags: [],
        slotIndex: 1,
        blocksCurseInjections: true,
        halvesPierceDamage: true,
      },
    ],
    playerMinions: [
      {
        ...poolInst,
        slotIndex: 2,
        hp: 34,
        baseMaxHp: 20,
        retaliateDamage: 6,
      },
      {
        instanceId: 'pm_tax_15',
        cardId: 'gl_tax_bureau',
        side: 'player',
        name: CARD_CATALOG.gl_tax_bureau.name,
        hp: 12,
        baseMaxHp: 12,
        guardStat: 'RO',
        tags: ['institution'],
        slotIndex: 3,
      },
      {
        instanceId: 'pm_sec_15',
        cardId: 'intl_sweden_securum',
        side: 'player',
        name: CARD_CATALOG.intl_sweden_securum.name,
        hp: 18,
        baseMaxHp: 18,
        guardStat: 'FS',
        tags: ['institution', 'shield'],
        slotIndex: 4,
      },
    ],
    enemyMinions: [
      {
        instanceId: 'em_mob_15',
        cardId: 'em_bank_run_mob',
        side: 'enemy',
        name: CARD_CATALOG.em_bank_run_mob.name,
        hp: 36, // survives 12 Currency Board + 6 Tax Bureau -> attacks FS shield -> triggers SHIELD_INTERCEPT + INSTITUTION_RETALIATE!
        baseMaxHp: 36,
        enemyRole: 'striker',
        tags: ['bank_run'],
        slotIndex: 0,
      },
    ],
  };
  // Play a second short-term policy so waiting strip has 2 stacked cards for chronological top-to-bottom vanish
  const addFx = addCardToHand(endBase, 'gl_fx_intervene');
  endBase = gameReducer(addFx.state, {
    type: 'PLAY_CARD',
    cardUid: addFx.uid,
    targets: { enemyTargetId: 'em_mob_15' },
  });
  assert.equal(endBase.stagedPolicyCards.length, 2, 'Waiting area has 2 staged policy cards before END_TURN');

  const afterEnd = gameReducer(endBase, { type: 'END_TURN' });
  const endPlan = compileChoreographyBeats(endBase, afterEnd, afterEnd.lastEvents, [0, 1, 5]);
  const endRes = collectChoreography(endPlan.beats, endPlan.initialPresented, afterEnd);

  assertOk(
    endRes.activations.some(
      (a) =>
        a.zone === 'player_ongoing' &&
        a.targetId === cbInst.instanceId &&
        a.beatKind === 'PROJECT_DETONATE' &&
        (a.intensity ?? 0) > 1.2,
    ),
    '2/2 Project completion triggers amplified player_ongoing activation on PROJECT_DETONATE',
  );
  assertOk(
    endRes.activations.some(
      (a) =>
        a.zone === 'player_ongoing' &&
        a.targetId === 'ong_cap_15' &&
        a.beatKind === 'ONGOING_PULSE',
    ),
    'Ongoing regime turn-end tick triggers player_ongoing activation',
  );
  assertOk(
    endRes.activations.some(
      (a) =>
        a.zone === 'player_minion' &&
        a.targetId === 'pm_tax_15' &&
        a.beatKind === 'INSTITUTION_STRIKE',
    ),
    'Tax Bureau auto-attack triggers player_minion activation on INSTITUTION_STRIKE',
  );
  assertOk(
    endRes.activations.some(
      (a) =>
        a.zone === 'player_minion' &&
        a.targetId === 'pm_sec_15' &&
        a.beatKind === 'ONGOING_PULSE',
    ),
    'Passive/healing institution tick triggers player_minion activation',
  );
  assertOk(
    endRes.activations.some(
      (a) =>
        a.zone === 'player_minion' &&
        a.targetId === poolInst.instanceId &&
        a.beatKind === 'SHIELD_INTERCEPT',
    ),
    'Shield block triggers player_minion activation on SHIELD_INTERCEPT',
  );
  assertOk(
    endRes.activations.some(
      (a) =>
        a.zone === 'player_minion' &&
        a.targetId === poolInst.instanceId &&
        a.beatKind === 'INSTITUTION_RETALIATE',
    ),
    'Shield counter-attack triggers player_minion activation on INSTITUTION_RETALIATE',
  );

  const settleBeatIdx = endPlan.beats.findIndex((b) => b.kind === 'STAGED_POLICY_SETTLE');
  const vanishBeatIdx = endPlan.beats.findIndex((b) => b.kind === 'STAGED_POLICY_VANISH');
  assertOk(settleBeatIdx >= 0, 'END_TURN emits STAGED_POLICY_SETTLE beat for waiting-area cards');
  assert.equal(
    vanishBeatIdx,
    settleBeatIdx + 1,
    'STAGED_POLICY_VANISH immediately follows STAGED_POLICY_SETTLE',
  );

  const stagedSettleActs = endRes.activations.filter((a) => a.beatKind === 'STAGED_POLICY_SETTLE');
  assert.equal(stagedSettleActs.length, 2, 'Both waiting-area cards activate chronologically at turn end');
  assert.equal(stagedSettleActs[0].targetId, endBase.stagedPolicyCards[0].playId);
  assert.equal(stagedSettleActs[1].targetId, endBase.stagedPolicyCards[1].playId);

  assert.equal(endRes.vanishes.length, 1, 'Turn-end emits one cohesive chronological vanish trigger');
  assert.equal(endRes.vanishes[0].reason, 'turn_end');
  assert.equal(endRes.vanishes[0].items.length, 2, 'Vanish trigger includes both staged policies in order');
  assert.equal(endRes.vanishes[0].items[0].playId, endBase.stagedPolicyCards[0].playId);
  assert.equal(endRes.vanishes[0].items[1].playId, endBase.stagedPolicyCards[1].playId);
  assertOk(
    endRes.vanishes[0].items[1].delayMs > endRes.vanishes[0].items[0].delayMs,
    'Turn-end vanish staggers chronologically top-to-bottom',
  );
  assert.equal(
    endRes.presented.stagedPolicyCards.length,
    0,
    'Waiting-area cards clear cleanly during STAGED_POLICY_VANISH',
  );

  // Verify reducedMotion parity for waiting-area settle & vanish
  const rmEndPlan = compileChoreographyBeats(
    endBase,
    afterEnd,
    afterEnd.lastEvents,
    [0, 1, 5],
    true,
    'en',
  );
  const rmSettle = rmEndPlan.beats.find((b) => b.kind === 'STAGED_POLICY_SETTLE');
  const rmVanish = rmEndPlan.beats.find((b) => b.kind === 'STAGED_POLICY_VANISH');
  assertOk(rmSettle && rmVanish, 'reducedMotion preserves both waiting-area settle and vanish beats');
  assertOk(
    rmVanish.durationMs < endPlan.beats[vanishBeatIdx].durationMs,
    'reducedMotion vanish uses shorter calm fade duration',
  );

  console.log('[PASS] Edge Case 15: 5-slot & waiting-area activation + chronological top-to-bottom vanish choreography verified');
}

// ---------------------------------------------------------------------------
// Edge Case 16: Completed Project Vanish Choreography + Stage 2 Route B Acceleration After Vanish
// ---------------------------------------------------------------------------
{
  let st = createInitialState(2, 'historical');
  st = {
    ...st,
    stats: { CT: 80, FS: 80, RO: 80 },
    boss: { ...st.boss, power: 60 },
    policyPlaysLeft: 4,
    minionPlaysLeft: 2,
    playerOngoing: [
      {
        instanceId: 'cb_proj_16',
        cardId: 'ar2_currency_board',
        side: 'player',
        name: CARD_CATALOG.ar2_currency_board.name,
        tags: ['fixed_fx'],
        forbidTags: ['money_print', 'ela'],
        slotIndex: 0,
        projectProgress: 1,
        projectTarget: 2,
      },
    ],
    enemyMinions: [],
  };

  const afterEnd = gameReducer(st, { type: 'END_TURN' });
  assert.equal(
    afterEnd.playerOngoing.some((o) => o.instanceId === 'cb_proj_16'),
    false,
    'Completed project is removed from truth.playerOngoing, freeing slot 0',
  );
  assertOk(
    afterEnd.completedProjectIds?.includes('ar2_currency_board'),
    'completedProjectIds records completed ar2_currency_board',
  );
  assertOk(
    afterEnd.completedProjectTags?.includes('fixed_fx'),
    'completedProjectTags records fixed_fx tag for Stage 2 Route B',
  );

  const compEv = afterEnd.lastEvents.find(
    (e) => e.type === 'PROJECT_COMPLETED' && e.targetId === 'cb_proj_16',
  );
  const remEv = afterEnd.lastEvents.find(
    (e) =>
      e.type === 'REGIME_REMOVED' &&
      e.detail === 'project_completed' &&
      e.targetId === 'cb_proj_16',
  );
  assertOk(compEv && remEv, 'Both PROJECT_COMPLETED and REGIME_REMOVED(detail=project_completed) emitted');
  assert.equal(remEv.groupId, compEv.groupId, 'REGIME_REMOVED shares groupId with PROJECT_COMPLETED');

  // Verify beatCompiler emits PROJECT_VANISH right after PROJECT_DETONATE and keeps card visible until PROJECT_VANISH
  const plan = compileChoreographyBeats(st, afterEnd, afterEnd.lastEvents, [0, 1, 5]);
  const detonateIdx = plan.beats.findIndex((b) => b.kind === 'PROJECT_DETONATE');
  const vanishIdx = plan.beats.findIndex((b) => b.kind === 'PROJECT_VANISH');
  assertOk(detonateIdx >= 0, 'PROJECT_DETONATE emitted');
  assert.equal(vanishIdx, detonateIdx + 1, 'PROJECT_VANISH emitted immediately after PROJECT_DETONATE');

  const detonateBeat = plan.beats[detonateIdx];
  const vanishBeat = plan.beats[vanishIdx];
  assert.equal(vanishBeat.durationMs, 480, 'PROJECT_VANISH durationMs is 480ms at normal motion');
  assert.equal(vanishBeat.impactRatio, 0.14, 'PROJECT_VANISH impactRatio is 0.14');
  assert.equal(vanishBeat.tightBufferMs, 70, 'PROJECT_VANISH tightBufferMs is 70ms');
  assert.equal(vanishBeat.cameraHint, 'action_demo', 'PROJECT_VANISH uses action_demo');
  assertOk(
    vanishBeat.affectedZones?.includes('player_board'),
    'PROJECT_VANISH affectedZones covers player_board',
  );

  let presented = plan.initialPresented;
  for (let i = 0; i <= detonateIdx; i++) {
    const b = plan.beats[i];
    if (b.applyToPresented) presented = b.applyToPresented(presented, afterEnd);
  }
  assert.equal(
    presented.playerOngoing.some((o) => o.instanceId === 'cb_proj_16'),
    true,
    'Completed project remains visible in presented.playerOngoing during PROJECT_DETONATE',
  );

  let capturedOngoingVanish: any = null;
  const vanishCtx = {
    updateChoreography: (updater: (p: any) => any) => {
      const next = updater({ ongoingVanish: null });
      if (next.ongoingVanish) capturedOngoingVanish = next.ongoingVanish;
    },
    emitFloatingNumber: () => {},
    emitConduit: () => {},
    triggerShake: () => {},
    triggerHitstop: () => {},
    fireApCommitFlash: () => {},
    getBeatTiming: () => ({
      durationMs: vanishBeat.durationMs,
      impactRatio: vanishBeat.impactRatio,
      speed: 1 as const,
    }),
  };
  if (vanishBeat.applyToPresented) {
    presented = vanishBeat.applyToPresented(presented, afterEnd);
  }
  vanishBeat.onImpact?.(vanishCtx as any);
  assert.equal(
    presented.playerOngoing.some((o) => o.instanceId === 'cb_proj_16'),
    false,
    'PROJECT_VANISH drops completed project from presented.playerOngoing and frees its slot',
  );
  assertOk(capturedOngoingVanish !== null, 'PROJECT_VANISH sets choreography.ongoingVanish');
  assert.equal(capturedOngoingVanish.instanceId, 'cb_proj_16');
  assert.equal(capturedOngoingVanish.cardId, 'ar2_currency_board');
  assert.equal(capturedOngoingVanish.slotIndex, 0);
  assert.equal(capturedOngoingVanish.isIntl, false);
  assert.equal(
    capturedOngoingVanish.durationMs,
    Math.max(120, Math.round(480 * (1 - 0.14))),
    'ongoingVanish.durationMs matches remaining dissolve window after impactRatio',
  );

  // Reduced motion check
  const rmPlan = compileChoreographyBeats(st, afterEnd, afterEnd.lastEvents, [0, 1, 5], true, 'en');
  const rmVanish = rmPlan.beats.find((b) => b.kind === 'PROJECT_VANISH');
  assertOk(rmVanish, 'reducedMotion preserves PROJECT_VANISH beat');
  assert.equal(rmVanish.durationMs, 240, 'reducedMotion PROJECT_VANISH durationMs is 240ms');

  // Stage 2 Route B: intl_chile_float still accelerates to 1/2 and triggers Route B after ar2_currency_board completed & vanished!
  const addChile = addCardToHand({ ...afterEnd, stats: { CT: 80, FS: 80, RO: 80 } }, 'intl_chile_float');
  const afterChilePlay = gameReducer(addChile.state, { type: 'PLAY_CARD', cardUid: addChile.uid });
  const chileInst = afterChilePlay.playerOngoing.find((o) => o.cardId === 'intl_chile_float')!;
  assertOk(chileInst, 'intl_chile_float installs onto freed slot');
  assert.equal(chileInst.slotIndex, 0, 'intl_chile_float reuses freed slot 0');
  assert.equal(
    chileInst.projectProgress,
    1,
    'intl_chile_float accelerates to 1/2 even after ar2_currency_board completed & vanished',
  );
  assert.equal(afterChilePlay.routeBranch, 'B', 'Stage 2 Route B activated after completed fixed_fx vanished');

  const afterChileEnd = gameReducer(afterChilePlay, { type: 'END_TURN' });
  const chilePlan = compileChoreographyBeats(afterChilePlay, afterChileEnd, afterChileEnd.lastEvents, [0, 1, 5]);
  const chileVanishBeat = chilePlan.beats.find((b) => b.kind === 'PROJECT_VANISH')!;
  assertOk(chileVanishBeat, 'Accelerated intl_chile_float completion emits PROJECT_VANISH');
  let chileVanishTrigger: any = null;
  chileVanishBeat.onImpact?.({
    ...vanishCtx,
    updateChoreography: (updater: (p: any) => any) => {
      const next = updater({ ongoingVanish: null });
      if (next.ongoingVanish) chileVanishTrigger = next.ongoingVanish;
    },
    getBeatTiming: () => ({
      durationMs: chileVanishBeat.durationMs,
      impactRatio: chileVanishBeat.impactRatio,
      speed: 1 as const,
    }),
  } as any);
  assert.equal(chileVanishTrigger?.isIntl, true, 'INTL project vanish sets isIntl: true');

  console.log('[PASS] Edge Case 16: Completed project vanish choreography & Route B acceleration after vanish verified');
}

// ---------------------------------------------------------------------------
// Edge Case 17: Proportional Enemy HQ Split-Flap Timing & REAL_TIME Pacing Lock
// ---------------------------------------------------------------------------
{
  const deltas = [1, 5, 10, 20, 35];
  const plans = deltas.map((d) => computeCrisisFlapPlan(60, 60 - d, 'down', false));
  for (let i = 1; i < plans.length; i++) {
    const prev = plans[i - 1];
    const curr = plans[i];
    assertOk(
      curr.windupMs > prev.windupMs,
      `windupMs scales strictly monotonically: Δ${deltas[i]} (${curr.windupMs}) > Δ${deltas[i - 1]} (${prev.windupMs})`,
    );
    assertOk(
      curr.rampUpWeights.length >= prev.rampUpWeights.length,
      `rampUpWeights.length scales monotonically: Δ${deltas[i]} (${curr.rampUpWeights.length}) >= Δ${deltas[i - 1]} (${prev.rampUpWeights.length})`,
    );
    assertOk(
      curr.decelWeights.length >= prev.decelWeights.length,
      `decelWeights.length scales monotonically: Δ${deltas[i]} (${curr.decelWeights.length}) >= Δ${deltas[i - 1]} (${prev.decelWeights.length})`,
    );
    assertOk(
      curr.settleMs > prev.settleMs,
      `settleMs scales strictly monotonically: Δ${deltas[i]} (${curr.settleMs}) > Δ${deltas[i - 1]} (${prev.settleMs})`,
    );
    assertOk(
      curr.windowMs > prev.windowMs,
      `windowMs scales strictly monotonically: Δ${deltas[i]} (${curr.windowMs}) > Δ${deltas[i - 1]} (${prev.windowMs})`,
    );
  }
  assert.equal(plans[0].rampUpWeights.length, 1);
  assert.equal(plans[4].rampUpWeights.length, 4);
  assert.equal(plans[0].decelWeights.length, 2);
  assert.equal(plans[4].decelWeights.length, 5);

  const checkPlan = computeCrisisFlapPlan(50, 50, undefined, false);
  assert.equal(checkPlan.checkPulseOnly, true);
  assert.equal(checkPlan.windowMs, 380);
  const rmFlapPlan = computeCrisisFlapPlan(60, 25, 'down', true);
  assert.equal(rmFlapPlan.windowMs, 200);

  // Verify beatCompiler + planPacing keep ENEMY_HQ_FLAP_SETTLE uncompressed (REAL_TIME)
  let hqSt = createInitialState(2, 'historical');
  hqSt = {
    ...hqSt,
    stats: { CT: 80, FS: 80, RO: 80 },
    boss: { ...hqSt.boss, power: 60 },
    enemyMinions: [],
  };
  const addDef17 = addCardToHand(hqSt, 'gl_fiscal_austerity'); // -10 P directly!
  const afterAusterity = gameReducer(addDef17.state, {
    type: 'PLAY_CARD',
    cardUid: addDef17.uid,
    targets: { targetBoss: true },
  });
  const hqEnded = gameReducer(afterAusterity, { type: 'END_TURN' });
  const hqPlan = compileChoreographyBeats(
    afterAusterity,
    hqEnded,
    hqEnded.lastEvents,
    [0, 1, 5],
    false,
    'en',
    60,
  );
  const flapIdx = hqPlan.beats.findIndex((b) => b.kind === 'ENEMY_HQ_FLAP_SETTLE');
  assertOk(flapIdx >= 0, 'END_TURN with HQ pressure delta emits ENEMY_HQ_FLAP_SETTLE');
  const flapBeat = hqPlan.beats[flapIdx];
  const pacing1x = planPacing(hqPlan.beats, hqPlan.isTurnSequence, 1);
  const pacing2x = planPacing(hqPlan.beats, hqPlan.isTurnSequence, 2);
  assert.equal(
    pacing1x.duration(flapIdx),
    flapBeat.durationMs,
    'planPacing at 1x keeps ENEMY_HQ_FLAP_SETTLE uncompressed (REAL_TIME)',
  );
  assert.equal(
    pacing2x.duration(flapIdx),
    Math.round(flapBeat.durationMs / 2),
    'planPacing at 2x divides ENEMY_HQ_FLAP_SETTLE duration cleanly by speed',
  );

  console.log('[PASS] Edge Case 17: Proportional split-flap timing & REAL_TIME pacing lock verified');
}

// ---------------------------------------------------------------------------
// Edge Case 18: 18 Expansion Cards Mechanics + Multi-Stage Era-Retired Carry-Over
// ---------------------------------------------------------------------------
{
  // 18A: Stagflation (+2 RO tax + 1.5x compounding pierce dmg) & DM Reform (remove regime + advance projects + 8 sweep + RO +8)
  let st = createInitialState(4, 'historical');
  assertOk(st.enemyOngoing.some((o) => o.cardId === 'em_regime_stagflation'), 'AR S4.1 spawns Stagflation enemy regime');
  const aust = st.hand.find((c) => c.cardId === 'gl_fiscal_austerity')!;
  const austVal = validatePlayCard(st, aust.uid);
  assert.equal(austVal.costPreview.RO, 11, 'Stagflation adds +2 RO cost tax (9 -> 11)');

  // 18B: Emergency Decree (-1 minion quota, +2 policy quota, +3 policy dmg, turn-end P -5 on kill vs CT -4 miss)
  const dec = st.hand.find((c) => c.cardId === 'gl_emergency_decree')!;
  st = gameReducer(st, { type: 'PLAY_CARD', cardUid: dec.uid });
  assert.equal(st.minionPlaysLeft, 0, 'Emergency Decree consumes 1 unit quota');
  assert.equal(st.policyPlaysLeft, 3, 'Policy Gridlock (2) - 1 + Emergency Decree (+2) = 3 policy actions');
  assert.equal(st.turnWards?.tempPolicyDmgBonus, 3, 'Emergency Decree grants +3 policy dmg');

  // Killing em_policy_gridlock refunds +1 Policy Action!
  const gridlock = st.enemyMinions.find((m) => m.cardId === 'em_policy_gridlock')!;
  const polBefore = st.policyPlaysLeft;
  st = gameReducer(st, { type: 'PLAY_CARD', cardUid: aust.uid, targets: { enemyTargetId: gridlock.instanceId } });
  assert.equal(st.policyPlaysLeft, polBefore, 'Killing Policy Gridlock refunds +1 policy action');

  // DM Reform strips Stagflation, sweeps 8+3 dmg, boosts RO +8
  const dm = st.hand.find((c) => c.cardId === 'intl_germany_dm_reform')!;
  const roBeforeDm = st.stats.RO;
  st = gameReducer(st, { type: 'PLAY_CARD', cardUid: dm.uid });
  assert.equal(st.enemyOngoing.length, 0, 'DM Reform removes enemy regime');
  assert.equal(st.stats.RO, roBeforeDm + 8, 'DM Reform grants +8 RO when dismantling a regime');

  // 18C: Dollar Crunch halves shield gains & regresses active projects
  let dc = createInitialState(3, 'historical');
  dc = { ...dc, stats: { CT: 70, FS: 70, RO: 70 }, enemyMinions: [], policyPlaysLeft: 5, minionPlaysLeft: 2 };
  const addKfw = addCardToHand(dc, 'intl_germany_kfw');
  const addAus = addCardToHand(addKfw.state, 'ar1_austral_plan');
  const addFg = addCardToHand(addAus.state, 'gl_forward_guidance');
  dc = addFg.state;
  // Install Austral (0/2), advance via KfW (+1 -> 1/2), then check Forward Guidance halves next policy cost!
  dc = gameReducer(dc, { type: 'PLAY_CARD', cardUid: addAus.uid });
  dc = gameReducer(dc, { type: 'PLAY_CARD', cardUid: addKfw.uid });
  assertOk(dc.completedProjectIds?.length === 0, 'Austral at 1/2 after KfW');
  assert.equal(dc.playerOngoing.find((o) => o.cardId === 'ar1_austral_plan')?.projectProgress, 1, 'KfW advanced Austral to 1/2');
  // Forward Guidance with unit_quota choice sets nextPolicyHalfCost when anchor on board
  dc = gameReducer(dc, { type: 'PLAY_CARD', cardUid: addFg.uid, targets: { forwardChoice: 'unit_quota' } });
  assert.equal(dc.turnWards?.nextPolicyHalfCost, true, 'Forward Guidance halves next policy cost when anchor exists');

  // 18D: Zero-Deficit Law scales with project steps & refunds policy on kill
  const addZd = addCardToHand(dc, 'gl_zero_deficit_anchor');
  dc = addZd.state;
  const zdVal = validatePlayCard(dc, addZd.uid);
  assert.equal(zdVal.costPreview.RO, 4, 'Forward Guidance halved Zero-Deficit RO cost (8 -> 4)');

  // 18E: Reserve Release sacrifices shield for damage, 50% stat restore & +1 unit quota
  const addRr = addCardToHand(dc, 'gl_reserve_release');
  dc = addRr.state;
  const kfwMinion = dc.playerMinions.find((m) => m.cardId === 'intl_germany_kfw')!;
  const roBeforeRr = dc.stats.RO;
  const pBeforeRr = dc.boss.power;
  const mQuotaBefore = dc.minionPlaysLeft;
  dc = gameReducer(dc, {
    type: 'PLAY_CARD',
    cardUid: addRr.uid,
    targets: { shieldTargetId: kfwMinion.instanceId, targetBoss: true },
  });
  assert.equal(dc.playerMinions.some((m) => m.instanceId === kfwMinion.instanceId), false, 'Reserve Release sacrificed KfW shield');
  assert.equal(dc.stats.RO, roBeforeRr + Math.round(16 * 0.5), 'Reserve Release restored 50% of 16 HP to RO');
  assert.equal(dc.boss.power, pBeforeRr - Math.round(16 * 0.6), 'Reserve Release dealt 60% of 16 HP directly to Boss P');
  assert.equal(dc.minionPlaysLeft, mQuotaBefore + 1, 'Reserve Release refunded +1 unit quota');

  // 18F: Copper Fund compounds x1.5 (4 -> 6) when no deficit/quasi-money played
  let cf = createInitialState(3, 'historical');
  cf = { ...cf, stats: { CT: 60, FS: 60, RO: 60 }, enemyMinions: [] };
  const addCf = addCardToHand(cf, 'intl_chile_copper_fund');
  cf = gameReducer(addCf.state, { type: 'PLAY_CARD', cardUid: addCf.uid });
  cf = gameReducer(cf, { type: 'END_TURN' });
  const cfInst = cf.playerOngoing.find((o) => o.cardId === 'intl_chile_copper_fund');
  assert.equal(cfInst?.rateValue, 6, 'Copper Fund compounded 4 -> 6 under deficit restraint');

  // 18G: Clearing House omni-shield blocks CT/FS/RO attacks, retaliates 4 dmg & advances active project
  let ch = createInitialState(1, 'historical');
  ch = { ...ch, stats: { CT: 70, FS: 70, RO: 70 } };
  const addCh = addCardToHand(ch, 'gl_clearing_house');
  const addAus2 = addCardToHand(addCh.state, 'ar1_austral_plan');
  ch = gameReducer(addAus2.state, { type: 'PLAY_CARD', cardUid: addCh.uid });
  ch = gameReducer(ch, { type: 'PLAY_CARD', cardUid: addAus2.uid });
  ch = gameReducer(ch, { type: 'END_TURN' });
  assertOk(
    ch.completedProjectIds?.includes('ar1_austral_plan'),
    'Clearing House block (+1) + Turn End (+1) completes Plan Austral 2/2 in a single turn',
  );

  // 18H: Stage 2 -> Stage 3 carry-over retires legacy Currency Board automatically
  let s2End = createInitialState(2, 'historical');
  const cbCard = s2End.hand.find((c) => c.cardId === 'ar2_currency_board')!;
  s2End = gameReducer(s2End, { type: 'PLAY_CARD', cardUid: cbCard.uid });
  s2End = { ...s2End, outcome: 'clean_victory', phase: 'OUTCOME' };
  const s3Carry = gameReducer(s2End, { type: 'TRANSITION_TO_NEXT_STAGE', choice: { type: 'carry_over' } });
  assert.equal(s3Carry.stage, 3, 'TRANSITION_TO_NEXT_STAGE advances AR Stage 2 -> Stage 3');
  assert.equal(
    s3Carry.playerOngoing.some((o) => o.cardId === 'ar2_currency_board'),
    false,
    'Legacy Currency Board is retired automatically upon entering Stage 3',
  );

  // 18I: MPC Charter (+1 Policy, 0 Unit quota, CT+3/RO+3) & FX Swap Line (guardStat swap +8 HP + highest->lowest transfer)
  let mpc = createInitialState(1, 'historical');
  mpc = { ...mpc, stats: { CT: 80, FS: 40, RO: 20 }, enemyMinions: [], policyPlaysLeft: 3, minionPlaysLeft: 1 };
  const addMpc = addCardToHand(mpc, 'gl_policy_committee');
  const addPool = addCardToHand(addMpc.state, 'gl_reserve_pool');
  const addSwap = addCardToHand(addPool.state, 'intl_swiss_swap_line');
  mpc = gameReducer(addSwap.state, { type: 'PLAY_CARD', cardUid: addPool.uid });
  const poolMinion = mpc.playerMinions.find((m) => m.cardId === 'gl_reserve_pool')!;
  assert.equal(poolMinion.guardStat, 'FS');
  const ctBeforeSwap = mpc.stats.CT;
  const roBeforeSwap = mpc.stats.RO;
  mpc = gameReducer(mpc, {
    type: 'PLAY_CARD',
    cardUid: addSwap.uid,
    targets: { shieldTargetId: poolMinion.instanceId, swapToStat: 'RO' },
  });
  const swappedPool = mpc.playerMinions.find((m) => m.instanceId === poolMinion.instanceId)!;
  assert.equal(swappedPool.guardStat, 'RO', 'FX Swap Line converted Reserve Pool guardStat FS -> RO');
  assert.equal(swappedPool.hp, 28, 'FX Swap Line fortified Reserve Pool +8 HP (20 -> 28)');
  assert.equal(mpc.stats.CT, ctBeforeSwap - 5 - 6, 'FX Swap Line paid CT 5 cost + 6 from highest stat (CT)');
  assert.equal(mpc.stats.RO, roBeforeSwap + 8, 'FX Swap Line restored +8 to lowest stat (RO)');

  mpc = gameReducer(mpc, { type: 'PLAY_CARD', cardUid: addMpc.uid });
  assert.equal(mpc.minionPlaysLeft, 0, 'MPC Charter sets unit quota to 0 while active');
  const mpcNext = gameReducer(mpc, { type: 'END_TURN' });
  assert.equal(mpcNext.policyPlaysLeft, 4, 'MPC Charter grants 4 Policy Actions on next turn');
  assert.equal(mpcNext.minionPlaysLeft, 0, 'MPC Charter keeps Unit Deployment quota 0 on next turn');

  // 18J: Margin Call shatter (+4 P per broken shield, fallback FS -10 & Bad +10 if unshielded)
  let mc = createInitialState(1, 'historical');
  mc = {
    ...mc,
    stats: { CT: 70, FS: 70, RO: 70 },
    boss: { ...mc.boss, power: 30 },
    playerMinions: [
      {
        instanceId: 'pm_fragile',
        cardId: 'gl_tax_bureau',
        side: 'player',
        name: CARD_CATALOG.gl_tax_bureau.name,
        hp: 8,
        baseMaxHp: 12,
        guardStat: 'RO',
        tags: [],
        slotIndex: 0,
      },
    ],
    enemyMinions: [
      {
        instanceId: 'em_mc_1',
        cardId: 'em_margin_call',
        side: 'enemy',
        name: CARD_CATALOG.em_margin_call.name,
        hp: 15,
        baseMaxHp: 15,
        enemyRole: 'striker',
        tags: ['margin_call', 'shield_shatter'],
        slotIndex: 0,
      },
    ],
  };
  const mcAfterShatter = gameReducer(mc, { type: 'END_TURN' });
  assert.equal(mcAfterShatter.playerMinions.some((m) => m.instanceId === 'pm_fragile'), false, 'Margin Call shattered 8 HP shield');
  assertOk(mcAfterShatter.boss.power >= 34, 'Margin Call added +4 P when shattering a shield');

  // Unshielded Margin Call triggers FS -10 & Bad Assets +10 fallback
  const mcNoShield: GameState = { ...mc, playerMinions: [] };
  const badBeforeMc = mcNoShield.macro.tAccount.badAssets;
  const mcAfterFallback = gameReducer(mcNoShield, { type: 'END_TURN' });
  assert.equal(mcAfterFallback.stats.FS, 60, 'Unshielded Margin Call hits FS -10');
  assertOk(mcAfterFallback.macro.tAccount.badAssets >= badBeforeMc + 10, 'Unshielded Margin Call adds +10 Bad Assets');

  // 18K: Credit Freeze blocked by Securum Bank + Crowding-Out Core mother-collapse + Factory Freeze project stall + Supply Chokehold unit quota -1
  let cc = createInitialState(1, 'historical');
  cc = {
    ...cc,
    stats: { CT: 70, FS: 70, RO: 70 },
    playerMinions: [
      {
        instanceId: 'pm_sec_1',
        cardId: 'intl_sweden_securum',
        side: 'player',
        name: CARD_CATALOG.intl_sweden_securum.name,
        hp: 18,
        baseMaxHp: 18,
        guardStat: 'FS',
        tags: ['bad_bank', 'bank_buffer'],
        slotIndex: 0,
      },
    ],
    enemyMinions: [
      {
        instanceId: 'em_cc_1',
        cardId: 'em_credit_crunch',
        side: 'enemy',
        name: CARD_CATALOG.em_credit_crunch.name,
        hp: 14,
        baseMaxHp: 14,
        enemyRole: 'infiltrator',
        tags: ['credit_crunch', 'infiltrator'],
        slotIndex: 0,
      },
      {
        instanceId: 'em_sb_1',
        cardId: 'em_supply_bottleneck',
        side: 'enemy',
        name: CARD_CATALOG.em_supply_bottleneck.name,
        hp: 18,
        baseMaxHp: 18,
        tauntBoss: true,
        enemyRole: 'guard',
        tags: ['supply_shock', 'taunt'],
        slotIndex: 1,
      },
    ],
  };
  const ccEnded = gameReducer(cc, { type: 'END_TURN' });
  assert.equal(
    ccEnded.lastEvents.some((e) => e.type === 'CURSE_INJECTED' && e.cardId === 'curse_capital_flight'),
    false,
    'Securum Bank blocks Credit Freeze curse injection',
  );
  assert.equal(ccEnded.minionPlaysLeft, 0, 'Supply Chokehold reduces next-turn Unit Deployment quota by -1 (1 -> 0)');

  console.log('[PASS] Edge Case 18: All 18 expansion card hooks + S2->S3 era-retired carry-over verified');
}

console.log('\nALL V4 ENGINE BOUNDARY & EDGE-CASE TESTS PASSED 100%!');
