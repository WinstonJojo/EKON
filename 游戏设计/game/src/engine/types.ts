export type StatKey = 'CT' | 'FS' | 'RO';
export type GuardStat = StatKey | 'ALL';

export interface Stats {
  CT: number;
  FS: number;
  RO: number;
}

export type LanguageMode = 'bilingual' | 'en';

export interface BilingualText {
  en: string;
  zh: string;
}

/**
 * Level-1 Entry Modes for V3:
 * - 'tutorial': 快速上手 (guided tactical cues + curated hands)
 * - 'random': 随机模拟 (seeded shuffled deck with milestone crisis events)
 * - 'historical': 史实模拟 (authentic 1946–2002 Argentina hands & Route A/B fork)
 */
export type EntryMode = 'tutorial' | 'random' | 'historical';

/**
 * Engine GameMode (keeps 'free' as a backward-compatible alias for 'random').
 */
export type GameMode = EntryMode | 'free';

export type StageNumber = 1 | 2 | 3 | 4;
export type CountryId = 'argentina' | 'germany' | 'zimbabwe';
/** A stage has one turn for every turning point in its script, so the number differs from stage to stage. */
export type SubturnNumber = number;

export type APChartTab = 'macro_dual' | 't_account' | 'fisher_lf';

export type APChartId =
  | APChartTab
  | 'money_market'
  | 'inflation_gdp'
  | 'loanable_funds'
  | 'fisher';

export type SocialImpactTone = 'danger' | 'warn' | 'calm' | 'positive';

export interface ChartSocialImpact {
  titleZh: string;
  titleEn: string;
  summaryZh: string;
  summaryEn: string;
  tone: SocialImpactTone;
}

export interface SubturnBriefing {
  /** Stable briefing key (e.g. 's1_t1', 's2_t3_b', 'random_s1_t1') */
  key: string;
  stage: StageNumber;
  subturn: SubturnNumber;
  mode?: EntryMode;
  /** Monumental white Songti headline, strictly <= 7 Chinese chars, zero adjectives */
  headlineZh: string;
  /** English event title in Times New Roman */
  headlineEn: string;
  /** History-focused Chinese briefing body */
  bodyZh: string;
  /** Matching concise English historical briefing body */
  bodyEn: string;
  /** Dynamic display duration in seconds at 7 chars/sec, strictly clamped to [6, 15] */
  durationSec: number;
}

export type TutorialSpotlightId =
  | 'enemy'
  | 'statues'
  | 'hand_hq'
  | 'tabletop_ongoing';

export interface TutorialStepDef {
  step: 1 | 2 | 3 | 4;
  focusTarget: TutorialSpotlightId;
  /** Adjective-free noun title */
  titleZh: string;
  titleEn: string;
  /** 8-year-old-friendly warm narration using everyday analogies */
  bodyZh: string;
  bodyEn: string;
  /** Short actionable tip line */
  tipZh: string;
  tipEn: string;
}

export type CardCategory =
  | 'instant'
  | 'entity_shield'
  | 'entity_auto'
  | 'ongoing_flat'
  | 'ongoing_rate'
  | 'enemy_minion'
  | 'curse';

export type CardFrameType =
  | 'policy'
  | 'unit'
  | 'regime'
  | 'enemy_unit'
  | 'enemy_crisis'
  | 'curse';

export type CardOrigin =
  | 'global'
  | 'argentina_s1'
  | 'argentina_s2'
  | 'intl_chile'
  | 'intl_sweden'
  | 'intl_brazil'
  | 'intl_germany'
  | 'intl_swiss'
  | 'enemy'
  | 'curse';

export type CardPolarity = 'positive' | 'negative';

export type TargetMode =
  | 'none'
  | 'enemy_minion'
  | 'enemy_or_boss'
  | 'player_shield'
  | 'enemy_or_boss_and_shield'
  | 'enemy_minion_and_shield';

export type GlobalCardId =
  | 'gl_deficit_print'
  | 'gl_rate_hike'
  | 'gl_fiscal_austerity'
  | 'gl_fx_intervene'
  | 'gl_price_control'
  | 'gl_reserve_pool'
  | 'gl_ela_window'
  | 'gl_tax_bureau'
  | 'gl_capital_control'
  | 'gl_debt_restructure'
  | 'gl_policy_committee'
  | 'gl_clearing_house'
  | 'gl_forward_guidance'
  | 'gl_reserve_release'
  | 'gl_emergency_decree'
  | 'gl_zero_deficit_anchor';

export type ArgentinaS1CardId =
  | 'ar1_bcra_nationalize'
  | 'ar1_rodrigazo_adjust'
  | 'ar1_austral_plan'
  | 'ar1_price_commission'
  | 'ar1_plan_bonex'
  | 'ar1_indep_charter_draft';

export type ArgentinaS2CardId =
  | 'ar2_currency_board'
  | 'ar2_imf_blindaje'
  | 'ar2_patacones'
  | 'ar2_corralito'
  | 'ar2_sovereign_default'
  | 'ar2_pesification_shock';

export type IntlCardId =
  | 'intl_chile_float'
  | 'intl_chile_copper_fund'
  | 'intl_sweden_securum'
  | 'intl_brazil_urv'
  | 'intl_germany_rentenmark'
  | 'intl_germany_kfw'
  | 'intl_germany_dm_reform'
  | 'intl_swiss_ela'
  | 'intl_swiss_swap_line';

export type EnemyMinionCardId =
  | 'em_fiscal_deficit'
  | 'em_wage_price_spiral'
  | 'em_parallel_dollar'
  | 'em_sovereign_debt'
  | 'em_bank_run_mob'
  | 'em_speculative_attack'
  | 'em_flight_wave'
  | 'em_credit_downgrade'
  | 'em_panic_rumor'
  | 'em_vulture_fund'
  | 'em_contagion_core'
  | 'em_shadow_mint'
  | 'em_panic_selloff'
  | 'em_rogue_scrip'
  | 'em_supply_bottleneck'
  | 'em_capital_strike'
  | 'em_margin_call'
  | 'em_policy_gridlock'
  | 'em_credit_crunch'
  | 'em_debt_spiral_core';

export type EnemyRegimeCardId =
  | 'em_regime_stagflation'
  | 'em_regime_dollar_squeeze';

/**
 * 敌方定位（仅在源码中保留，作为后续卡牌的统一设计指导；玩家界面仅显示 ENEMY_ROLE_SHORT_LABEL 的两字描述）
 */
export type EnemyRole =
  | 'guard'
  | 'escalator'
  | 'striker'
  | 'infiltrator'
  | 'booster'
  | 'piercer'
  | 'spawner'
  | 'spawned';

/**
 * 玩家政策/机构设计定位（仅在源码中保留，作为后续卡牌的统一设计指导，不向玩家界面展示）
 */
export type PlayerArchetype =
  | 'recovery'
  | 'strike'
  | 'pierce'
  | 'sweep'
  | 'reclaim'
  | 'project'
  | 'ward'
  | 'offense_inst'
  | 'heal_inst'
  | 'counter_inst';

/** 5-Variant End-of-Turn Liquidation Symphony classification */
export type KillVariant =
  | 'precision'
  | 'overkill'
  | 'chain_break'
  | 'multi_sweep'
  | 'boss_shatter';

export interface ProjectSpec {
  targetSteps: number;
  payoffName: BilingualText;
  payoffSummary: BilingualText;
}

export type CurseCardId =
  | 'curse_patacon'
  | 'curse_black_fx'
  | 'curse_capital_flight';

export type TokenCardId = 'ar2_corralito_gate';

export type CatalogCardId =
  | GlobalCardId
  | ArgentinaS1CardId
  | ArgentinaS2CardId
  | IntlCardId
  | EnemyMinionCardId
  | EnemyRegimeCardId
  | CurseCardId;

export type CardId = CatalogCardId | TokenCardId;

export interface CardAPDelta {
  ms?: number;
  md?: number;
  piE?: number;
  res?: number;
  loan?: number;
  bad?: number;
  dep?: number;
  cbl?: number;
  slf?: number;
  dlf?: number;
  rp?: number;
  depositsFrozen?: boolean;
  clearBadAssets?: boolean;
  perTurn?: {
    ms?: number;
    piE?: number;
    dlf?: number;
  };
}

export interface MinionTurnEndEffect {
  statDeltas?: Partial<Stats>;
  bossPowerDelta?: number;
  selfHealOverShield?: number;
  damagePlayerStat?: Array<{ stat: StatKey; amount: number; pierceShield?: boolean }>;
  /** Permanent per-turn attack escalation (e.g. em_fiscal_deficit +4 dmg/turn) */
  escalateDamageDelta?: number;
  /** Curse card injected into player hand/deck at turn end (unless blocked by Capital Controls) */
  injectCurseId?: CurseCardId;
  /** Heals all other active enemies at turn end (e.g. em_panic_rumor +4 HP) */
  healOtherEnemies?: number;
  /** Spawns a token enemy in an open enemy slot at turn end (e.g. em_contagion_core / em_shadow_mint) */
  spawnEnemyId?: EnemyMinionCardId;
  /** Player institution auto-fires damage at lowest-HP active enemy at turn end (gl_tax_bureau) */
  autoStrikeLowestEnemy?: number;
  /** Player institution heals its own remaining shield HP at turn end (intl_germany_kfw +4) */
  healSelfShield?: number;
  /** Optional T-account / AP deltas triggered at end of turn by this minion (e.g. em_credit_crunch, em_debt_spiral_core) */
  apDelta?: CardAPDelta;
  /** Shatter attack hitting ALL allied shields at turn end (em_margin_call 10 dmg) */
  shatterAllShieldsDmg?: number;
  /** Extra Boss P pressure gained for each allied shield broken by shatter attack (em_margin_call +4) */
  shatterBrokenBossP?: number;
  /** Fallback effect when shatter attack finds ZERO allied shields (em_margin_call FS -10 & Bad Assets +10) */
  shatterFallback?: {
    statDeltas?: Partial<Stats>;
    damagePlayerStat?: Array<{ stat: StatKey; amount: number; pierceShield?: boolean }>;
    apDelta?: CardAPDelta;
  };
}

export interface EnemyKillBonusSpec {
  /** Extra Crisis Pressure reduction on kill (beyond base kill P drain + overkill splash) */
  bossPowerDelta?: number;
  /** Stat recovery granted to the player when this enemy is liquidated/incapacitated */
  statDeltas?: Partial<Stats>;
  /** Mother-collapse token cardId immediately liquidated when this spawner falls */
  collapseTokenId?: EnemyMinionCardId;
  /** Immediate policy action refund when this enemy falls (em_policy_gridlock +1) */
  policyQuotaRefund?: number;
  /** Heal all active allied shields when this enemy falls (em_margin_call +5) */
  healAllShields?: number;
}

export interface OngoingSpec {
  side: 'player' | 'enemy';
  isRateScaling?: boolean;
  baseRate?: number;
  rateMultiplier?: number;
  rateCap?: number;
  /** Rate scaling requires zero deficit/quasi-money plays this turn (intl_chile_copper_fund) */
  requiresDeficitRestraint?: boolean;
  turnEndStatDeltas?: Partial<Stats>;
  turnEndDamagePlayerStat?: Array<{ stat: StatKey; amount: number; pierceShield?: boolean }>;
  turnEndApDelta?: CardAPDelta;
  /** Player turn quota shifts while active */
  policyQuotaDelta?: number;
  setsMinionQuotaZero?: boolean;
  /** Additional RO cost applied to every player card costing RO (em_regime_stagflation +2) */
  roCostIncrease?: number;
  /** Halves all allied shield deployments & repairs while active (em_regime_dollar_squeeze) */
  halvesShieldGains?: boolean;
  /** Direct reserve drain on bank T-account per turn end */
  reserveDrainPerTurn?: number;
  /** Regress all active allied long-term projects each turn end (min 0) */
  regressProjectsPerTurn?: number;
}

export interface MinionSpec {
  hp: number;
  guardStat?: GuardStat;
  tauntBoss?: boolean;
  pierceShield?: boolean;
  enemyRole?: EnemyRole;
  /** Aura bonus added to other active enemies' damage (e.g. em_credit_downgrade +3) */
  auraDamageBonus?: number;
  /** Enhanced aura bonus added to debt-tagged enemies' damage (e.g. em_credit_downgrade +5) */
  auraDebtDamageBonus?: number;
  /** Counter-attack damage dealt back to the attacking enemy when this shield absorbs a hit */
  retaliateDamage?: number;
  /** Counter-attack Crisis Pressure reduction when this shield absorbs a hit */
  retaliateBossDamage?: number;
  /** Advance 1 active allied project when allied shield absorbs an attack (gl_clearing_house +1, max 1/turn) */
  retaliateAdvanceProject?: number;
  /** If true, retaliation triggers whenever ANY allied shield blocks (not just this unit itself) */
  retaliateAnyAlliedShield?: boolean;
  /** Advance 1 active allied project immediately when deployed (intl_germany_kfw +1) */
  onPlayAdvanceProject?: number;
  /** Shift player per-turn Unit Deployment quota while active (em_supply_bottleneck -1) */
  minionQuotaDelta?: number;
  /** Shift player per-turn Policy Action quota while active (em_policy_gridlock -1, min 1) */
  policyQuotaDelta?: number;
  /** Stalls all allied long-term project turn-end progression while active (em_capital_strike) */
  stallsAllProjects?: boolean;
  /** Base Crisis Pressure reduced when this enemy falls (defaults to 4 if omitted) */
  baseKillBossDamage?: number;
  killBonus?: EnemyKillBonusSpec;
  dmgMultiplier?: number;
  tags?: string[];
  turnEnd?: MinionTurnEndEffect;
}

export interface CurseSpec {
  retainSummary: BilingualText;
  purgeSummary: BilingualText;
  retainStatDeltas?: Partial<Stats>;
  retainBossPowerDelta?: number;
  retainAPDelta?: CardAPDelta;
}

export interface CardSocketPreview {
  leftBadge?: string;
  rightHp?: number;
  guardStat?: GuardStat;
  tauntBoss?: boolean;
}

export interface CardDef {
  id: CatalogCardId;
  /** Concise adjective-free archival noun title (<= 5 chars wherever clear, max 7 Chinese chars) */
  name: BilingualText;
  subtitle: BilingualText;
  /** 左上角基础卡类丝带（政策/POLICY, 体制/REGIME, 机构/UNIT, 敌方/ENEMY, 附属/LINKED, 负面/PENALTY） */
  typeLabel: BilingualText;
  /** 内部设计定位标签（仅在源码保留作为后续卡牌设计指导，不向玩家展示） */
  roleBadge?: BilingualText;
  /** 敌方内部定位（仅在源码保留；玩家端统一通过 ENEMY_ROLE_SHORT_LABEL 映射为两字描述） */
  enemyRole?: EnemyRole;
  /** 玩家牌内部定位（仅在源码保留，作为后续卡牌设计指导） */
  playerArchetype?: PlayerArchetype;
  /** True for spawned enemy token cards (em_panic_selloff, em_rogue_scrip) */
  isToken?: boolean;
  /** 2-step long-term countdown project metadata */
  projectSpec?: ProjectSpec;
  year?: string;
  origin: CardOrigin;
  originLabel: BilingualText;
  category: CardCategory;
  frameType: CardFrameType;
  polarity: CardPolarity;
  cost: Partial<Stats>;
  isShock?: boolean;
  isMilestone?: boolean;
  pierceTaunt?: boolean;
  pierceForbid?: boolean;
  replacesTags?: string[];
  forbidTags?: string[];
  /** 引擎结算与设计分类标签（仅在源码保留，不向玩家展示） */
  tags: string[];
  targetMode: TargetMode;
  /** Unique artwork asset key (1-to-1 per distinct card, zero reuse) */
  artKey: string;
  /** Unique verified WebP artwork path under ./assets/art/ (zero reuse) */
  artPath: string;
  /** Structured one-effect-per-line Chinese mechanical effects using strict `中文名称（缩写）` format */
  effectLinesZh: string[];
  /** Structured one-effect-per-line English mechanical effects */
  effectLinesEn: string[];
  /** Crisp single-language mechanical effect detail (newline-joined from effectLines for backward compatibility) */
  effectSummary: BilingualText;
  /** Brief historical / real-world background note (rendered muted gray below effectSummary in V3) */
  historyNote: BilingualText;
  /** Legacy alias kept in sync with `historyNote` for backward compatibility */
  historicalNote: BilingualText;
  apConceptTag: BilingualText;
  apTopicCode: string;
  /** Primary AP economic chart tab auto-opened when previewing/playing this card */
  apChartTab: APChartTab;
  socketPreview?: CardSocketPreview;
  apDelta?: CardAPDelta;
  minionSpec?: MinionSpec;
  ongoingSpec?: OngoingSpec;
  curseSpec?: CurseSpec;
}

export interface CardInstance {
  uid: string;
  cardId: CatalogCardId;
}

export interface MinionInstance {
  instanceId: string;
  cardId: CardId;
  side: 'player' | 'enemy';
  name: BilingualText;
  hp: number;
  baseMaxHp: number;
  guardStat?: GuardStat;
  tauntBoss?: boolean;
  pierceShield?: boolean;
  enemyRole?: EnemyRole;
  /** Accumulated permanent per-turn damage escalation stacks (e.g. em_fiscal_deficit) */
  escalatedBonus?: number;
  /** Live computed aura damage bonus from active friendly booster enemies (e.g. em_credit_downgrade) */
  auraBuffBonus?: number;
  /** Retaliation damage dealt to attacking enemy when absorbing a hit */
  retaliateDamage?: number;
  /** Retaliation Crisis Pressure reduction when absorbing a hit */
  retaliateBossDamage?: number;
  /** Set when this institution was deployed during the current turn (eligible for undo until turn ends) */
  playedThisTurnPlayId?: string;
  dmgMultiplier?: number;
  /** 引擎结算与设计分类标签（仅在源码保留，不向玩家展示） */
  tags: string[];
  /** Unified 0..4 slot index on player or enemy row (zero collisions between playerMinions & playerOngoing) */
  slotIndex: number;
  temporary?: boolean;
  /** Enemy minion reduced to 0 HP during PLAYER_ACTION: incapacitated until formally liquidated at turn end */
  incapacitated?: boolean;
  /** Excess lethal damage stored for End-of-Turn Liquidation Symphony overkill splash */
  overkillDamage?: number;
  /** Play ID that incapacitated this enemy (for multi-sweep grouping) */
  killedByPlayId?: string;
  /** Pre-tagged liquidation variant for End-of-Turn Liquidation Symphony */
  killVariant?: KillVariant;
  /** Mother spawner instanceId if this spawned token collapsed via mother-collapse */
  collapsedByMotherId?: string;
}

export interface OngoingInstance {
  instanceId: string;
  cardId: CatalogCardId;
  side: 'player' | 'enemy';
  name: BilingualText;
  /** 引擎结算与设计分类标签（仅在源码保留，不向玩家展示） */
  tags: string[];
  forbidTags: string[];
  grantsCurseImmunity?: CurseCardId[];
  /** Unified 0..4 slot index shared with playerMinions on the central player board */
  slotIndex: number;
  /** Set when this ongoing regime was enacted during the current turn (eligible for undo until turn ends) */
  playedThisTurnPlayId?: string;
  /** 2-step long-term project current step count (0 -> 1 -> 2) */
  projectProgress?: number;
  /** 2-step long-term project target steps (2) */
  projectTarget?: number;
  /** True once the 2-step project has already detonated its payoff */
  projectCompleted?: boolean;
  /** True when a conflicting regime stalls project progression (e.g. ar1_austral_plan under ar1_bcra_nationalize) */
  projectStalled?: boolean;
  /** Blocks ALL enemy infiltrator curse injections while active (gl_capital_control) */
  blocksCurseInjections?: boolean;
  /** Halves enemy shield-piercing damage while active (gl_capital_control) */
  halvesPierceDamage?: boolean;
  /** Flat bonus added to all player policy damage while active (ar1_bcra_nationalize +4) */
  policyDamageBonus?: number;
  /** Compound ongoing_rate scaling support (intl_chile_copper_fund / em_regime_stagflation) */
  isRateScaling?: boolean;
  rateValue?: number;
  rateMultiplier?: number;
  rateCap?: number;
  requiresDeficitRestraint?: boolean;
  /** Active regime modifiers */
  policyQuotaDelta?: number;
  setsMinionQuotaZero?: boolean;
  roCostIncrease?: number;
  halvesShieldGains?: boolean;
  reserveDrainPerTurn?: number;
  regressProjectsPerTurn?: number;
}

export interface StagedPolicyCard {
  playId: string;
  cardUid: string;
  cardId: CatalogCardId;
  targets?: PlayTargetSelection;
  category: CardCategory;
  isRegime: boolean;
  slotIndex: number;
  /** Net indicator deltas directly caused by playing this short-term policy */
  statDeltas?: Partial<Stats>;
  /** Total damage dealt to enemies by this play */
  damageDealt?: number;
  /** Net Crisis Pressure delta from this play (negative = pressure reduced) */
  pDelta?: number;
  /** Concise single-line ledger summary for the right-wing parchment tally */
  summaryZh?: string;
  summaryEn?: string;
}

export interface TurnPlayedActionRecord {
  playId: string;
  cardUid: string;
  cardId: CatalogCardId;
  targets?: PlayTargetSelection;
  undoable: boolean;
  uidCounterBefore?: number;
}

export interface BossState {
  id: string;
  name: BilingualText;
  subtitle: BilingualText;
  targetStat: StatKey;
  baseFactor: number;
  power: number;
  /** Clean Victory threshold: Boss Power <= targetP at end of Subturn 3 */
  targetP: number;
  /** Crisis Control threshold: Boss Power > maxControlP at end of Subturn 3 triggers DEFEAT (Crisis Uncontrolled) */
  maxControlP: number;
  nextTurnPIncrease: number;
  nextTurnSpawnId?: EnemyMinionCardId;
}

export interface TAccountState {
  reserves: number;
  loans: number;
  badAssets: number;
  deposits: number;
  centralBankLoans: number;
  depositsFrozen: boolean;
}

export interface APMacroModelState {
  inflationPct: number;
  hyperinflationAlert: boolean;
  gdpGrowthPct: number;
  reserveRatioPct: number;
  msShift: number;
  mdShift: number;
  moneyMarketRate: number;
  expectedInflation: number;
  realRate: number;
  exactRealRate: number;
  slfShift: number;
  dlfShift: number;
  riskPremium: number;
  loanableFundsRealRate: number;
  tAccount: TAccountState;
}

export interface HistorySnapshot {
  stage: StageNumber;
  subturn: number;
  label: string;
  stats: Stats;
  bossPower: number;
  inflationPct: number;
  historicalInflationPct: number;
  gdpGrowthPct: number;
  reserveRatioPct: number;
  realRate: number;
  exactRealRate: number;
}

export type OutcomeStatus =
  | 'ongoing'
  | 'clean_victory'
  | 'pyrrhic_victory'
  | 'defeat';

export type VictoryReason = 'CRISIS_CONTAINED' | 'CRISIS_SHATTERED' | 'NARROW_SURVIVAL';

export type DefeatReason = StatKey | 'CRISIS_UNCONTROLLED';

export type EntityRefKind =
  | 'hand_card'
  | 'player_hq'
  | 'enemy_hq'
  | 'stat_statue'
  | 'player_minion'
  | 'enemy_minion'
  | 'player_ongoing'
  | 'enemy_ongoing'
  | 'shadow_enemy'
  | 'ap_board';

export interface EventEntityRef {
  kind: EntityRefKind;
  slotIndex?: number;
  instanceId?: string;
  cardId?: CardId;
  stat?: GuardStat;
}

export type EventBeatPhase =
  | 'turn_start'
  | 'player_play'
  | 'incapacitated_cleanup'
  | 'hand_cleanup'
  | 'player_ongoing_tick'
  | 'player_minion_tick'
  | 'enemy_minion_attack'
  | 'boss_attack'
  | 'resolution';

export type CameraCueKind =
  | 'none'
  | 'auto_tabletop'
  | 'statue_closeup'
  | 'boss_loom';

export type GameEventType =
  | 'TURN_STARTED'
  | 'CARD_PLAYED'
  | 'ENACTED_STAMP'
  | 'ENEMY_CARD_DROP_IN'
  | 'MINION_SUMMONED'
  | 'ONGOING_TRIGGERED'
  | 'MINION_TRIGGERED'
  | 'PROJECT_ADVANCED'
  | 'PROJECT_COMPLETED'
  | 'MINION_AUTO_ATTACK'
  | 'MINION_RETALIATE'
  | 'ENEMY_HEALED'
  | 'ENEMY_ESCALATED'
  | 'DAMAGE_RECLAIMED'
  | 'OVERKILL_SPLASH'
  | 'BOSS_SHATTERED'
  | 'ENEMY_MINION_ATTACK'
  | 'SHIELD_BLOCK'
  | 'MINION_DAMAGED'
  | 'MINION_INCAPACITATED'
  | 'MINION_KILLED'
  | 'POLICY_REFUNDED'
  | 'CARD_DISCARDED'
  | 'POLICY_UNDONE'
  | 'SHIELD_FORTIFIED'
  | 'HQ_HIT'
  | 'HQ_TO_STATUE_TRANSFER'
  | 'BOSS_DAMAGED'
  | 'BOSS_POWER_UP'
  | 'BOSS_ATTACK'
  | 'STAT_CHANGE'
  | 'AP_MODEL_COMMITTED'
  | 'REGIME_INSTALLED'
  | 'REGIME_REMOVED'
  | 'CURSE_INJECTED'
  | 'CURSE_PURGED'
  | 'CURSE_EXHAUSTED'
  | 'CURSE_RETAIN_PENALTY'
  | 'OUTCOME_REACHED';

export interface GameEvent {
  seq: number;
  type: GameEventType;
  /** Shared causality group linking sequential beats (e.g. attack -> shield block -> HQ hit -> statue transfer -> stat delta) */
  groupId?: number;
  /** Resolution beat phase for Action Sequencer ordering */
  phase?: EventBeatPhase;
  /** Spatial origin of the causality beat */
  source?: EventEntityRef;
  /** Spatial target of the causality beat */
  target?: EventEntityRef;
  /** Recommended camera cue for Dual Camera & Statue Close-Up choreography */
  cameraCue?: CameraCueKind;
  /** Matched AP chart tab when committing dashed -> solid macro shift */
  apChartTab?: APChartTab;
  cardId?: CardId;
  targetId?: string;
  stat?: StatKey;
  amount?: number;
  /** Shield block breakdown */
  absorbedAmount?: number;
  overflowAmount?: number;
  /** Liquidation Symphony metadata on MINION_INCAPACITATED / MINION_KILLED / OVERKILL_SPLASH */
  killVariant?: KillVariant;
  overkillDamage?: number;
  killedRole?: EnemyRole;
  collapsedTokenIds?: string[];
  /** Project progress metadata on PROJECT_ADVANCED / PROJECT_COMPLETED */
  projectProgress?: number;
  projectTarget?: number;
  /** True when an enemy attack pierces player shields */
  pierceShield?: boolean;
  outcome?: OutcomeStatus;
  victoryReason?: VictoryReason;
  defeatReason?: DefeatReason;
  detail?: string;
}

export interface EnemyMinionIntent {
  instanceId: string;
  cardId: EnemyMinionCardId;
  slotIndex: number;
  name: BilingualText;
  hp: number;
  enemyRole?: EnemyRole;
  roleBadge?: BilingualText;
  pierceShield?: boolean;
  escalatedBonus?: number;
  auraBuffBonus?: number;
  injectCurseId?: CurseCardId;
  healOtherEnemies?: number;
  spawnEnemyId?: EnemyMinionCardId;
  damageHits: Array<{ stat: StatKey; amount: number; pierceShield?: boolean }>;
  bossPowerGain: number;
}

export interface EnemyWavePreviewItem {
  cardId: EnemyMinionCardId;
  name: BilingualText;
  enemyRole: EnemyRole;
  roleBadge: BilingualText;
  hp: number;
  tauntBoss: boolean;
  effectSummary: BilingualText;
  nextSubturn: SubturnNumber;
  yearLabel: string;
}

export interface EnemyNextActionPreview {
  /** End of CURRENT subturn: Boss HQ direct attack preview (0 in Enemy-Dealer campaigns; active in TrainingGround) */
  bossAttack: {
    targetStat: StatKey;
    rawDamage: number;
    shieldAbsorbed: number;
    netStatueDamage: number;
    bossPowerNow: number;
    bossPowerAfterMinions: number;
  };
  /** End of CURRENT subturn: active enemy minions' attacks */
  activeMinionIntents: EnemyMinionIntent[];
  /** Net end-of-turn damage reaching Player HQ -> Stat Statues after current shields */
  projectedTurnEndNetDamage: Stats;
  /** Lead enemy card of the next subturn wave (null on subturn 3) */
  upcomingDropCard: {
    cardId: EnemyMinionCardId;
    name: BilingualText;
    subtitle: BilingualText;
    typeLabel: BilingualText;
    effectLinesZh: string[];
    effectLinesEn: string[];
    effectSummary: BilingualText;
    hp: number;
    tauntBoss: boolean;
    nextSubturn: SubturnNumber;
    yearLabel: string;
    bossPowerSurge: number;
  } | null;
  /** Concrete 2-3 enemy cards incoming on the next subturn wave (empty on subturn 3) */
  nextEnemyWave?: EnemyWavePreviewItem[];
  /** Crisis control meter comparing current Boss P against Clean & Defeat thresholds */
  crisisThreshold: {
    currentP: number;
    projectedFinalP: number;
    targetP: number;
    maxControlP: number;
    status: 'contained' | 'strained' | 'uncontrolled';
  };
}

export interface TurnWardFlags {
  /** Halves enemy shield-piercing damage this turn (ar2_imf_blindaje) */
  halvePierce?: boolean;
  /** Halves Bank Run damage this turn (ar2_corralito) */
  halveBankRun?: boolean;
  /** Halves next policy card stat cost this turn, rounded up (gl_forward_guidance) */
  nextPolicyHalfCost?: boolean;
  /** Flat bonus added to player policy damage this turn (gl_emergency_decree +3) */
  tempPolicyDmgBonus?: number;
  /** Emergency Decree wager active for turn-end P -5 (kill) vs CT -4 (no kill) */
  emergencyDecreeActive?: boolean;
  /** Whether at least 1 enemy minion was incapacitated/cleared this turn */
  killedEnemyThisTurn?: boolean;
  /** Whether a deficit/quasi-money card was played this turn (gates Chile Copper Fund scaling) */
  playedDeficitOrQuasi?: boolean;
  /** Whether Clearing House already advanced a project this turn (max 1/turn) */
  clearingHouseAdvancedThisTurn?: boolean;
}

export interface GameState {
  country: CountryId;
  stage: StageNumber;
  subturn: SubturnNumber;
  mode: GameMode;
  phase: 'PLAYER_ACTION' | 'OUTCOME';
  outcome: OutcomeStatus;
  victoryReason?: VictoryReason;
  defeatReason?: DefeatReason;
  defeatDetail?: BilingualText;
  stats: Stats;
  /** Stats snapshot upon entering PLAYER_ACTION this turn (baseline for settlement wheel roll) */
  turnStartStats: Stats;
  /** Cumulative negative stat deltas from player cards played this turn (auto-recomputed on undo) */
  turnPlayerStatCons: Stats;
  /** Cumulative positive stat deltas from player cards played this turn (auto-recomputed on undo) */
  turnPlayerStatGains: Stats;
  /** Short-term policy cards played this turn, staged on the right-wing parchment settlement ledger */
  stagedPolicyCards: StagedPolicyCard[];
  /** All card play actions executed this turn in chronological order (source of truth for undo replay) */
  turnPlayedActions: TurnPlayedActionRecord[];
  /** Ordered playIds of cards played this turn eligible for UNDO_PLAYED_POLICY */
  turnUndoablePlayIds: string[];
  /** Turn-local defensive wards active until next turn start (restored cleanly on undo) */
  turnWards?: TurnWardFlags;
  /** Clean deep snapshot taken at start of PLAYER_ACTION for deterministic UNDO_PLAYED_POLICY replay */
  turnBaseSnapshot?: Omit<GameState, 'turnBaseSnapshot'> | null;
  boss: BossState;
  minionPlaysLeft: number;
  policyPlaysLeft: number;
  hand: CardInstance[];
  /** Only this batch travels from the dealer. Overflow cards are never playable. */
  turnDeal?: { uids: string[]; overflow: CardInstance[] };
  turnDiscards?: { uid: string; afterPlays: number }[];
  drawPile: CatalogCardId[];
  discardPile: CatalogCardId[];
  exhaustPile: CatalogCardId[];
  playerMinions: MinionInstance[];
  enemyMinions: MinionInstance[];
  playerOngoing: OngoingInstance[];
  enemyOngoing: OngoingInstance[];
  /** Tags of 2-step long-term projects that completed and left the board this stage (e.g. 'fixed_fx' for Route B Chile Float acceleration) */
  completedProjectTags?: string[];
  /** Card IDs of 2-step long-term projects that completed and left the board this stage */
  completedProjectIds?: CatalogCardId[];
  macro: APMacroModelState;
  historyTrace: HistorySnapshot[];
  lastEvents: GameEvent[];
  eventSeq: number;
  eventGroupSeq: number;
  uidCounter: number;
  rngSeed: number;
  routeBranch: 'A' | 'B' | 'custom';
  turnHeadline: BilingualText;
  turnYearLabel: string;
  /** Concrete 2-3 enemy cards incoming on the next subturn wave (empty on subturn 3) */
  nextEnemyWavePreview: EnemyWavePreviewItem[];
  /** Seeded per-turn random enemy waves for Ekon Land random mode (1 entry per subturn) */
  randomEnemyWaves?: EnemyMinionCardId[][];
  /** Always-fresh enemy attack & next-turn wave preview */
  enemyNextAction: EnemyNextActionPreview;
}

export interface PlayTargetSelection {
  enemyTargetId?: string;
  targetBoss?: boolean;
  shieldTargetId?: string;
  /** InstanceId of an existing persistent card (OngoingInstance or MinionInstance) to replace when all 5 unified player slots are full */
  replaceOngoingInstanceId?: string;
  /** Explicit alias for replaceOngoingInstanceId on the unified 5-slot player row */
  replacePersistentInstanceId?: string;
  enemyOngoingInstanceId?: string;
  /** Forward Guidance choice when player controls an active long-term project */
  forwardChoice?: 'unit_quota' | 'advance_project';
  /** Specific active project OngoingInstance.instanceId targeted by Forward Guidance / KfW */
  projectInstanceId?: string;
  /** Chosen guarded stat when converting an allied shield (intl_swiss_swap_line) */
  swapToStat?: StatKey;
}

export type PlayBlockReason =
  | 'NOT_IN_PHASE'
  | 'CARD_NOT_IN_HAND'
  | 'NO_MINION_QUOTA'
  | 'NO_POLICY_QUOTA'
  | 'BOARD_FULL'
  | 'FORBIDDEN_BY_REGIME'
  | 'INSUFFICIENT_STAT'
  | 'TAUNT_BLOCKS_BOSS'
  | 'INVALID_TARGET'
  | 'NEEDS_REGIME_REPLACEMENT';

export interface APPreviewProjection {
  recommendedTab: APChartTab;
  before: APMacroModelState;
  after: APMacroModelState;
  projectedStats: Stats;
  projectedBossPower: number;
  deltas: {
    msShift: number;
    mdShift: number;
    expectedInflation: number;
    moneyMarketRate: number;
    realRate: number;
    exactRealRate: number;
    slfShift: number;
    dlfShift: number;
    riskPremium: number;
    loanableFundsRealRate: number;
    reserves: number;
    loans: number;
    badAssets: number;
    deposits: number;
    centralBankLoans: number;
    inflationPct: number;
    gdpGrowthPct: number;
    reserveRatioPct: number;
    depositsFrozenAfter: boolean;
  };
  shiftSummary: BilingualText;
}

export interface PlayValidation {
  playable: boolean;
  reason?: PlayBlockReason;
  reasonText?: BilingualText;
  blockedByCardId?: CatalogCardId;
  /** True when all 5 unified player board slots are full and playing this persistent card requires replacing one */
  needsRegimeReplace: boolean;
  /** Alias matching needsRegimeReplace for unified 5-slot persistent board replacement */
  needsBoardSlotReplace?: boolean;
  costPreview: Partial<Stats>;
  afterStats: Stats;
  dangerStats: StatKey[];
  validEnemyTargetIds: string[];
  canTargetBoss: boolean;
  validShieldTargetIds: string[];
  /** Best matching AP economic chart tab for auto-popping the clipboard on hover/play */
  recommendedChartTab: APChartTab;
  /** Exact dashed-line AP model projection before -> after playing this card */
  apPreview?: APPreviewProjection;
}

export interface CountryMapper {
  code: string;
  name: BilingualText;
  mapInflationPct: (ct: number) => number;
  isHyperinflation: (ct: number) => boolean;
  mapGdpGrowthPct: (ro: number) => number;
  mapReserveRatioPct: (fs: number) => number;
}

export interface SubturnScript {
  /** Opening economic shock. Values are simulation units, not historical measurements. */
  shock?: CardAPDelta;
  briefing?: BilingualText;
  subturn: SubturnNumber;
  yearLabel: string;
  /** The date this turn ends on, for the axis of the inflation chart */
  until: string;
  /** What really happened to prices, as recorded at the time. Never compare it with the simulated rate. */
  record: BilingualText;
  headline: BilingualText;
  bossPowerIncrease: number;
  /** Lead enemy of this subturn wave (kept for backward compatibility) */
  spawnEnemyId: EnemyMinionCardId;
  /** Full 2-3 enemy card wave deployed by Enemy HQ Dealer at start of this subturn */
  spawnEnemyIds?: EnemyMinionCardId[];
  /** Optional enemy macro regimes deployed into enemyOngoing slots at start of this subturn */
  spawnEnemyRegimeIds?: EnemyRegimeCardId[];
  /** Optional Route-B override for enemy regimes deployed at start of this subturn */
  spawnEnemyRegimeIdsRouteB?: EnemyRegimeCardId[];
  historicalHand: CatalogCardId[];
  historicalHandRouteB?: CatalogCardId[];
  /** Cards in this turn's hand that correspond to actual historical events/policies of this country in this period */
  historicalEventCardIds?: CatalogCardId[];
  milestoneCardIds: CatalogCardId[];
}

export interface StageConfig {
  stage: StageNumber;
  period: string;
  title: BilingualText;
  subtitle: BilingualText;
  initialStats: Stats;
  boss: Omit<BossState, 'nextTurnPIncrease' | 'nextTurnSpawnId'>;
  /** Simulated inflation along the scripted route: the opening value, then one value after each turn. */
  historicalInflationRef: number[];
  /** One entry per historical turning point; the last one decides the stage. */
  subturns: SubturnScript[];
  freeDeckBase: CatalogCardId[];
}

export interface CarryOverPreview {
  option1HistoricalReset: {
    stats: Stats;
    bossPower: number;
    retainedRegimes: CatalogCardId[];
    carriedCurses: CurseCardId[];
  };
  option2CarryOver: {
    stats: Stats;
    minionBonuses: Stats;
    bossPower: number;
    bossCarryPenalty: number;
    retainedRegimes: OngoingInstance[];
    needsRegimeSelection: boolean;
    carriedCurses: CurseCardId[];
  };
}

export type TransitionChoice =
  | { type: 'historical_reset' }
  | { type: 'carry_over'; keepOngoingInstanceIds?: string[] };

export type GameAction =
  | {
      type: 'INIT_STAGE';
      country?: CountryId;
      stage: StageNumber;
      mode: GameMode;
      seed?: number;
    }
  | {
      type: 'PLAY_CARD';
      cardUid: string;
      targets?: PlayTargetSelection;
    }
  | {
      type: 'DISCARD_CARD';
      cardUid: string;
    }
  | {
      type: 'UNDO_PLAYED_POLICY';
      playId: string;
    }
  | {
      type: 'END_TURN';
    }
  | {
      type: 'TRANSITION_TO_STAGE_2';
      choice: TransitionChoice;
    }
  | {
      type: 'TRANSITION_TO_NEXT_STAGE';
      choice: TransitionChoice;
    }
  | {
      type: 'SET_MODE';
      mode: GameMode;
    }
  | {
      type: 'JUMP_DEMO_POINT';
      country?: CountryId;
      stage: StageNumber;
      subturn: SubturnNumber;
      route?: 'A' | 'B';
    };
