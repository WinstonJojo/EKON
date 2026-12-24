import type {
  CardId,
  CatalogCardId,
  CountryId,
  GameMode,
  GameState,
  StageConfig,
  StageNumber,
  SubturnBriefing,
  SubturnNumber,
} from './types';
import { ZIMBABWE_STAGES, GERMANY_STAGES } from './comparisonCampaigns';

export const GLOBAL_DECK_CARDS: CatalogCardId[] = [
  'gl_deficit_print',
  'gl_rate_hike',
  'gl_fiscal_austerity',
  'gl_fx_intervene',
  'gl_price_control',
  'gl_reserve_pool',
  'gl_ela_window',
  'gl_tax_bureau',
  'gl_capital_control',
  'gl_debt_restructure',
  'gl_policy_committee',
  'gl_clearing_house',
  'gl_forward_guidance',
  'gl_reserve_release',
  'gl_emergency_decree',
  'gl_zero_deficit_anchor',
];

export const STAGE1_ARGENTINA_CARDS: CatalogCardId[] = [
  'ar1_bcra_nationalize',
  'ar1_rodrigazo_adjust',
  'ar1_austral_plan',
  'ar1_price_commission',
  'ar1_plan_bonex',
  'ar1_indep_charter_draft',
];

export const STAGE2_ARGENTINA_CARDS: CatalogCardId[] = [
  'ar2_currency_board',
  'ar2_imf_blindaje',
  'ar2_patacones',
  'ar2_corralito',
  'ar2_sovereign_default',
  'ar2_pesification_shock',
];

export const INTL_COMPARATOR_CARDS: CatalogCardId[] = [
  'intl_chile_float',
  'intl_chile_copper_fund',
  'intl_sweden_securum',
  'intl_brazil_urv',
  'intl_germany_rentenmark',
  'intl_germany_kfw',
  'intl_germany_dm_reform',
  'intl_swiss_ela',
  'intl_swiss_swap_line',
];

/** Complete 37-card player policy/unit/regime pool used by Ekon Land random sandbox */
export const ALL_PLAYER_DECK_CARDS: CatalogCardId[] = [
  ...GLOBAL_DECK_CARDS,
  ...STAGE1_ARGENTINA_CARDS,
  ...STAGE2_ARGENTINA_CARDS,
  ...INTL_COMPARATOR_CARDS,
];

export function isRandomMode(mode?: GameMode): boolean {
  return mode === 'random' || mode === 'free';
}

/**
 * Returns the ordered playable stages for a country & mode.
 * Argentina runs the expanded 4-stage historical campaign (6T+5T+4T+3T);
 * Germany, Zimbabwe, and Ekon Land random mode currently run 2 stages.
 */
export function getAvailableStages(country: CountryId, mode?: GameMode): StageNumber[] {
  if (isRandomMode(mode)) return [1, 2];
  if (country === 'argentina') return [1, 2, 3, 4];
  return [1, 2];
}

export function hasNextStage(
  country: CountryId,
  stage: StageNumber,
  mode?: GameMode,
): boolean {
  return getAvailableStages(country, mode).includes((stage + 1) as StageNumber);
}

const MODERN_ARGENTINA_DECK: CatalogCardId[] = [
  ...GLOBAL_DECK_CARDS,
  'ar1_rodrigazo_adjust',
  'ar1_price_commission',
  'ar1_plan_bonex',
  'ar1_indep_charter_draft',
  'ar2_imf_blindaje',
  'ar2_sovereign_default',
  'ar2_pesification_shock',
  ...INTL_COMPARATOR_CARDS,
];

export const ARGENTINA_STAGES: Record<StageNumber, StageConfig> = {
  1: {
    stage: 1,
    period: '1946–1990',
    title: {
      en: 'Stage 1: Fiscal Dominance & Inflation',
      zh: '第一阶段：财政主导与通胀（1946–1990）',
    },
    subtitle: {
      en: 'BCRA Nationalization, 1980 Banking Crisis, Plan Austral & 1989 Peak',
      zh: '央行国有化、1980 银行倒闭潮、奥币计划与 1989 通胀峰值',
    },
    initialStats: { CT: 48, FS: 48, RO: 46 },
    boss: {
      id: 'boss_hyperinflation_spiral',
      name: {
        en: 'Runaway Inflation',
        zh: '通胀失控',
      },
      subtitle: {
        en: 'Fiscal Monetization & Expectations Crisis',
        zh: '财政货币化与预期失控',
      },
      targetStat: 'CT',
      baseFactor: 0,
      power: 64,
      targetP: 18,
      maxControlP: 28,
    },
    // Calibrated along the scripted historical route (verified in verify.ts, Run 1A)
    historicalInflationRef: [15.6, 62.3, 38.7, 130, 288.1, 328.8, 113.8],
    subturns: [
      {
        subturn: 1,
        yearLabel: '1946–1972',
        until: '1972',
        record: { en: 'First peso redenomination cut 2 zeros in 1970', zh: '1970 年首次换币削去 2 个零' },
        shock: { ms: 1, dlf: 1 },
        headline: {
          en: 'BCRA Nationalization & Deficit Printing',
          zh: '央行国有化与赤字印钞',
        },
        bossPowerIncrease: 0,
        spawnEnemyId: 'em_fiscal_deficit',
        spawnEnemyIds: ['em_fiscal_deficit', 'em_credit_downgrade'],
        historicalHand: [
          'ar1_bcra_nationalize',
          'ar1_price_commission',
          'gl_deficit_print',
          'gl_price_control',
          'intl_germany_rentenmark',
        ],
        historicalEventCardIds: [
          'ar1_bcra_nationalize',
          'ar1_price_commission',
          'gl_deficit_print',
          'gl_price_control',
        ],
        milestoneCardIds: ['ar1_bcra_nationalize'],
      },
      {
        subturn: 2,
        yearLabel: '1973–1976',
        until: '1976',
        record: { en: 'Inflation of 444% in 1976', zh: '1976 年通胀 444%' },
        shock: { piE: 8, md: -1, rp: 2 },
        headline: {
          en: 'El Rodrigazo & Supply Stagflation',
          zh: '休克调价与滞胀螺旋',
        },
        bossPowerIncrease: 15,
        spawnEnemyId: 'em_wage_price_spiral',
        spawnEnemyIds: ['em_wage_price_spiral', 'em_supply_bottleneck'],
        spawnEnemyRegimeIds: ['em_regime_stagflation'],
        historicalHand: [
          'ar1_rodrigazo_adjust',
          'gl_tax_bureau',
          'gl_price_control',
          'gl_forward_guidance',
          'intl_brazil_urv',
        ],
        historicalEventCardIds: [
          'ar1_rodrigazo_adjust',
          'gl_tax_bureau',
          'gl_price_control',
        ],
        milestoneCardIds: ['ar1_rodrigazo_adjust'],
      },
      {
        subturn: 3,
        yearLabel: '1978–1981',
        until: '1981',
        record: { en: '1980 BIR collapse hit 70+ institutions', zh: '1980 年 BIR 破产波及逾 70 家机构' },
        shock: { res: -4, dep: -4, bad: 6, rp: 2 },
        headline: {
          en: 'La Tablita & 1980 Banking Failures',
          zh: '汇率预表与银行倒闭潮',
        },
        bossPowerIncrease: 18,
        spawnEnemyId: 'em_margin_call',
        spawnEnemyIds: ['em_margin_call', 'em_credit_crunch'],
        historicalHand: [
          'gl_reserve_pool',
          'gl_ela_window',
          'gl_fx_intervene',
          'gl_clearing_house',
          'gl_reserve_release',
        ],
        historicalEventCardIds: [
          'gl_reserve_pool',
          'gl_ela_window',
          'gl_fx_intervene',
        ],
        milestoneCardIds: ['gl_ela_window'],
      },
      {
        subturn: 4,
        yearLabel: '1982–1984',
        until: '1984',
        record: { en: '1983 Peso Argentino cut 4 more zeros (6 total)', zh: '1983 年再削 4 个零（累计去 6 零）' },
        shock: { dlf: 2, slf: -1, rp: 3 },
        headline: {
          en: 'Latin American Debt Shock & Gridlock',
          zh: '拉美外债冲击与议会僵局',
        },
        bossPowerIncrease: 19,
        spawnEnemyId: 'em_debt_spiral_core',
        spawnEnemyIds: ['em_debt_spiral_core', 'em_policy_gridlock'],
        historicalHand: [
          'gl_debt_restructure',
          'gl_fiscal_austerity',
          'gl_deficit_print',
          'gl_emergency_decree',
          'intl_germany_kfw',
        ],
        historicalEventCardIds: [
          'gl_debt_restructure',
          'gl_fiscal_austerity',
          'gl_deficit_print',
        ],
        milestoneCardIds: ['gl_debt_restructure'],
      },
      {
        subturn: 5,
        yearLabel: '1985–1988',
        until: '1988',
        record: { en: 'Inflation of 672% in 1985; Austral cut 3 zeros', zh: '1985 年通胀 672%（换币去 3 零）' },
        shock: { piE: 5, res: -2, dep: -2 },
        headline: {
          en: 'Plan Austral & Industrial Freeze',
          zh: '奥币计划与产业停摆',
        },
        bossPowerIncrease: 21,
        spawnEnemyId: 'em_fiscal_deficit',
        spawnEnemyIds: ['em_fiscal_deficit', 'em_capital_strike'],
        historicalHand: [
          'ar1_austral_plan',
          'gl_price_control',
          'gl_fx_intervene',
          'gl_rate_hike',
          'ar1_indep_charter_draft',
        ],
        historicalEventCardIds: [
          'ar1_austral_plan',
          'gl_price_control',
          'gl_fx_intervene',
          'gl_rate_hike',
        ],
        milestoneCardIds: ['ar1_austral_plan'],
      },
      {
        subturn: 6,
        yearLabel: '1989–1990',
        until: '1990',
        record: { en: 'Inflation of 3,079% in 1989 (196.6% in July)', zh: '1989 年通胀约 3,079%' },
        shock: { piE: 15, md: -2, res: -3, dep: -3 },
        headline: {
          en: '1989 Inflation Peak & Plan Bonex',
          zh: '1989 通胀峰值与定存换债',
        },
        bossPowerIncrease: 25,
        spawnEnemyId: 'em_parallel_dollar',
        spawnEnemyIds: ['em_parallel_dollar', 'em_shadow_mint', 'em_vulture_fund'],
        historicalHand: [
          'curse_black_fx',
          'ar1_plan_bonex',
          'gl_deficit_print',
          'ar1_indep_charter_draft',
          'intl_germany_dm_reform',
        ],
        historicalEventCardIds: [
          'curse_black_fx',
          'ar1_plan_bonex',
          'gl_deficit_print',
        ],
        milestoneCardIds: ['ar1_plan_bonex'],
      },
    ],
    freeDeckBase: [
      ...GLOBAL_DECK_CARDS.filter((id) => id !== 'gl_zero_deficit_anchor'),
      ...STAGE1_ARGENTINA_CARDS,
      ...INTL_COMPARATOR_CARDS,
    ],
  },

  2: {
    stage: 2,
    period: '1991–2002',
    title: {
      en: 'Stage 2: Currency Board & Corralito',
      zh: '第二阶段：货币局与存款冻结（1991–2002）',
    },
    subtitle: {
      en: 'Convertibility Peg, 1995 Tequila Run, Recession & Sovereign Default',
      zh: '兑换法锚定、1995 龙舌兰挤兑、通缩衰退与外债违约',
    },
    initialStats: { CT: 46, FS: 46, RO: 46 },
    boss: {
      id: 'boss_bank_run_tsunami',
      name: {
        en: 'Bank Run & Default',
        zh: '银行挤兑与违约',
      },
      subtitle: {
        en: 'Deposit Run & Peg Collapse',
        zh: '部分准备金挤兑与汇率脱钩',
      },
      targetStat: 'FS',
      baseFactor: 0,
      power: 64,
      targetP: 16,
      maxControlP: 27,
    },
    // Calibrated along the scripted historical route (verified in verify.ts, Run 2)
    historicalInflationRef: [18, 12.5, 8.6, 23.9, 121.6, 206.9],
    subturns: [
      {
        subturn: 1,
        yearLabel: '1991–1994',
        until: '1994',
        record: { en: 'Inflation fell to 3.9% by late 1994', zh: '1994 年末通胀降至 3.9%' },
        shock: { slf: 1, dlf: 2 },
        headline: {
          en: 'Convertibility Law & Reserve Pool',
          zh: '货币局法案与外储防线',
        },
        bossPowerIncrease: 0,
        spawnEnemyId: 'em_sovereign_debt',
        spawnEnemyIds: ['em_sovereign_debt', 'em_flight_wave'],
        historicalHand: [
          'ar2_currency_board',
          'gl_reserve_pool',
          'gl_clearing_house',
          'gl_deficit_print',
          'intl_brazil_urv',
        ],
        historicalEventCardIds: [
          'ar2_currency_board',
          'gl_reserve_pool',
        ],
        milestoneCardIds: ['ar2_currency_board', 'gl_reserve_pool'],
      },
      {
        subturn: 2,
        yearLabel: '1995',
        until: '1995',
        record: { en: 'Q1 1995 bank deposits dropped ~18%', zh: '1995 年一季度银行存款骤降约 18%' },
        shock: { res: -5, dep: -5, rp: 2 },
        headline: {
          en: '1995 Tequila Shock & Deposit Drain',
          zh: '1995 龙舌兰冲击与挤兑考验',
        },
        bossPowerIncrease: 16,
        spawnEnemyId: 'em_bank_run_mob',
        spawnEnemyIds: ['em_bank_run_mob', 'em_margin_call'],
        historicalHand: [
          'gl_fx_intervene',
          'gl_fiscal_austerity',
          'gl_reserve_release',
          'gl_forward_guidance',
          'intl_swiss_swap_line',
        ],
        historicalEventCardIds: [
          'gl_fx_intervene',
          'gl_fiscal_austerity',
        ],
        milestoneCardIds: ['gl_fx_intervene'],
      },
      {
        subturn: 3,
        yearLabel: '1998–2000',
        until: '2000',
        record: { en: 'Deflation −1.2% in 1999 (−1.8% Dec-to-Dec)', zh: '1999 年通缩 −1.2%（年末 −1.8%）' },
        shock: { dlf: 2, slf: -1, rp: 2 },
        headline: {
          en: 'Brazil Devaluation, Deflation & Blindaje',
          zh: '邻国贬值、通缩衰退与金融装甲',
        },
        bossPowerIncrease: 19,
        spawnEnemyId: 'em_capital_strike',
        spawnEnemyIds: ['em_capital_strike', 'em_fiscal_deficit'],
        historicalHand: [
          'ar2_imf_blindaje',
          'gl_fiscal_austerity',
          'gl_debt_restructure',
          'intl_chile_copper_fund',
          'gl_ela_window',
        ],
        historicalEventCardIds: [
          'ar2_imf_blindaje',
          'gl_fiscal_austerity',
          'gl_debt_restructure',
        ],
        milestoneCardIds: ['ar2_imf_blindaje'],
      },
      {
        subturn: 4,
        yearLabel: '2001 (Q1–Q3)',
        until: '2001/9',
        record: { en: '~20% deposit outflow in 2001; prices −1.5%', zh: '2001 年存款流失约 20%，物价 −1.5%' },
        shock: { res: -6, dep: -6, slf: -2, rp: 3 },
        headline: {
          en: 'Bank Run & Exchange-Rate Fork',
          zh: '存款挤兑与汇率分叉',
        },
        bossPowerIncrease: 22,
        spawnEnemyId: 'em_bank_run_mob',
        spawnEnemyIds: ['em_bank_run_mob', 'em_debt_spiral_core'],
        historicalHand: [
          'ar2_patacones',
          'gl_debt_restructure',
          'gl_emergency_decree',
          'intl_chile_float',
          'intl_sweden_securum',
        ],
        historicalEventCardIds: [
          'ar2_patacones',
          'gl_debt_restructure',
          'gl_emergency_decree',
        ],
        milestoneCardIds: ['ar2_patacones'],
      },
      {
        subturn: 5,
        yearLabel: 'Dec 2001 – Feb 2002',
        until: '2002/2',
        record: { en: '2002 GDP −10.9%, CPI +41%', zh: '2002 年 GDP −10.9%，通胀 41%' },
        shock: { slf: -2, rp: 4, piE: 4 },
        headline: {
          en: 'Corralito Freeze & Sovereign Default',
          zh: '存款冻结与主权违约',
        },
        bossPowerIncrease: 25,
        spawnEnemyId: 'em_speculative_attack',
        spawnEnemyIds: ['em_speculative_attack', 'em_vulture_fund', 'em_contagion_core'],
        spawnEnemyRegimeIds: ['em_regime_dollar_squeeze'],
        spawnEnemyRegimeIdsRouteB: [],
        // Route A (intl_chile_float NOT active)
        historicalHand: [
          'curse_patacon',
          'ar2_corralito',
          'ar2_sovereign_default',
          'ar2_pesification_shock',
          'gl_reserve_pool',
        ],
        historicalEventCardIds: [
          'curse_patacon',
          'ar2_corralito',
          'ar2_sovereign_default',
          'ar2_pesification_shock',
        ],
        // Route B (intl_chile_float replaced the fixed peg)
        historicalHandRouteB: [
          'gl_debt_restructure',
          'gl_fx_intervene',
          'intl_swiss_ela',
          'gl_rate_hike',
          'gl_capital_control',
        ],
        milestoneCardIds: ['ar2_corralito'],
      },
    ],
    freeDeckBase: [
      ...GLOBAL_DECK_CARDS.filter((id) => id !== 'gl_zero_deficit_anchor'),
      ...STAGE2_ARGENTINA_CARDS,
      ...INTL_COMPARATOR_CARDS,
    ],
  },

  3: {
    stage: 3,
    period: '2007–2023',
    title: {
      en: 'Stage 3: FX Controls & Interest-Driven Inflation',
      zh: '第三阶段：外汇管制与央行付息通胀（2007–2023）',
    },
    subtitle: {
      en: 'INDEC Distortion, El Cepo, 2018 Sudden Stop & LELIQ Snowball',
      zh: '统计干预、汇控失血、2018 资本骤停与高息票据雪球',
    },
    initialStats: { CT: 46, FS: 46, RO: 46 },
    boss: {
      id: 'boss_cepo_stagflation',
      name: {
        en: 'FX Controls & Stagflation',
        zh: '汇控失血与付息滞胀',
      },
      subtitle: {
        en: 'Reserve Drain & Quasi-Fiscal Money Growth',
        zh: '净外储流失与央行票据付息发钞',
      },
      targetStat: 'CT',
      baseFactor: 0,
      power: 50,
      targetP: 16,
      maxControlP: 26,
    },
    historicalInflationRef: [25, 35.7, 54.3, 94, 211.8],
    subturns: [
      {
        subturn: 1,
        yearLabel: '2007–2010',
        until: '2010',
        record: { en: 'Official INDEC CPI ~half of private estimates', zh: '官方 CPI 长期低报，仅约民间一半' },
        shock: { ms: 1, piE: 4, rp: 2 },
        headline: {
          en: 'INDEC Intervention & Price Controls',
          zh: '统计干预与物价管制',
        },
        bossPowerIncrease: 0,
        spawnEnemyId: 'em_fiscal_deficit',
        spawnEnemyIds: ['em_fiscal_deficit', 'em_panic_rumor'],
        historicalHand: [
          'gl_price_control',
          'gl_deficit_print',
          'gl_tax_bureau',
          'gl_clearing_house',
          'intl_chile_copper_fund',
        ],
        historicalEventCardIds: [
          'gl_price_control',
          'gl_deficit_print',
          'gl_tax_bureau',
        ],
        milestoneCardIds: ['gl_tax_bureau'],
      },
      {
        subturn: 2,
        yearLabel: '2011–2015',
        until: '2015',
        record: { en: 'Feb 2013 IMF formal censure (first G20 member)', zh: '2013 年 2 月遭 IMF 正式谴责' },
        shock: { slf: -2, res: -4, rp: 3 },
        headline: {
          en: 'El Cepo FX Controls & Vulture Holdouts',
          zh: '外汇管制与主权债务诉讼',
        },
        bossPowerIncrease: 16,
        spawnEnemyId: 'em_parallel_dollar',
        spawnEnemyIds: ['em_parallel_dollar', 'em_vulture_fund'],
        spawnEnemyRegimeIds: ['em_regime_dollar_squeeze'],
        historicalHand: [
          'gl_capital_control',
          'curse_black_fx',
          'intl_swiss_swap_line',
          'gl_debt_restructure',
          'intl_germany_dm_reform',
        ],
        historicalEventCardIds: [
          'gl_capital_control',
          'curse_black_fx',
          'intl_swiss_swap_line',
          'gl_debt_restructure',
        ],
        milestoneCardIds: ['gl_capital_control'],
      },
      {
        subturn: 3,
        yearLabel: '2016–2019',
        until: '2019',
        record: { en: '2018 IMF $57B standby agreement', zh: '2018 年签署 IMF 570 亿美元协议' },
        shock: { slf: -2, res: -5, dep: -4, rp: 4 },
        headline: {
          en: '2018 Capital Sudden Stop & IMF Line',
          zh: '2018 资本骤停与 IMF 援助',
        },
        bossPowerIncrease: 18,
        spawnEnemyId: 'em_margin_call',
        spawnEnemyIds: ['em_margin_call', 'em_credit_crunch'],
        historicalHand: [
          'ar2_imf_blindaje',
          'gl_policy_committee',
          'gl_rate_hike',
          'gl_fx_intervene',
          'gl_forward_guidance',
        ],
        historicalEventCardIds: [
          'ar2_imf_blindaje',
          'gl_policy_committee',
          'gl_rate_hike',
          'gl_fx_intervene',
        ],
        milestoneCardIds: ['ar2_imf_blindaje'],
      },
      {
        subturn: 4,
        yearLabel: '2020–2023',
        until: '2023',
        record: { en: '2023 CPI 211.4%; policy rate 133%', zh: '2023 通胀 211.4%，利率 133%' },
        shock: { ms: 3, piE: 16, res: -6, dlf: 2 },
        headline: {
          en: 'LELIQ Interest Snowball & 211% CPI',
          zh: '央行票据付息雪球与高通胀',
        },
        bossPowerIncrease: 20,
        spawnEnemyId: 'em_debt_spiral_core',
        spawnEnemyIds: ['em_debt_spiral_core', 'em_wage_price_spiral', 'em_shadow_mint'],
        spawnEnemyRegimeIds: ['em_regime_stagflation'],
        historicalHand: [
          'curse_black_fx',
          'gl_debt_restructure',
          'gl_fiscal_austerity',
          'intl_swiss_swap_line',
          'intl_germany_dm_reform',
        ],
        historicalEventCardIds: [
          'curse_black_fx',
          'gl_debt_restructure',
          'gl_fiscal_austerity',
          'intl_swiss_swap_line',
        ],
        milestoneCardIds: ['gl_fiscal_austerity'],
      },
    ],
    freeDeckBase: [...MODERN_ARGENTINA_DECK],
  },

  4: {
    stage: 4,
    period: '2023.12–2026',
    title: {
      en: 'Stage 4: Zero-Deficit Shock & Disinflation',
      zh: '第四阶段：零赤字休克与去通胀重锚（2023.12–2026）',
    },
    subtitle: {
      en: 'Budget Balance Anchor, LELIQ Unwind & FX Band Release',
      zh: '硬预算平衡、央行负债清理与汇率区间松绑',
    },
    initialStats: { CT: 38, FS: 42, RO: 48 },
    boss: {
      id: 'boss_disinflation_trial',
      name: {
        en: 'Inflation Inertia & Austerity',
        zh: '通胀惯性与衰退阵痛',
      },
      subtitle: {
        en: 'Breaking Fiscal Dominance Under Negative Reserves',
        zh: '负外储残局下的财政纪律冲刺',
      },
      targetStat: 'CT',
      baseFactor: 0,
      power: 52,
      targetP: 14,
      maxControlP: 24,
    },
    historicalInflationRef: [42.3, 42.3, 76.9, 82.1],
    subturns: [
      {
        subturn: 1,
        yearLabel: '2023.12–2024.6',
        until: '2024/6',
        record: { en: 'Monthly CPI fell from 25.5% to 2.7% (2024)', zh: '单月 CPI 由 25.5% 降至 2.7%' },
        shock: { dlf: -2, piE: -4, rp: 2 },
        headline: {
          en: 'Zero-Deficit Anchor & Fiscal Shock',
          zh: '零赤字休克与议会博弈',
        },
        bossPowerIncrease: 0,
        spawnEnemyId: 'em_policy_gridlock',
        spawnEnemyIds: ['em_policy_gridlock', 'em_capital_strike'],
        spawnEnemyRegimeIds: ['em_regime_stagflation'],
        historicalHand: [
          'gl_zero_deficit_anchor',
          'gl_emergency_decree',
          'gl_fiscal_austerity',
          'intl_germany_dm_reform',
          'intl_germany_kfw',
        ],
        historicalEventCardIds: [
          'gl_zero_deficit_anchor',
          'gl_emergency_decree',
          'gl_fiscal_austerity',
        ],
        milestoneCardIds: ['gl_zero_deficit_anchor'],
      },
      {
        subturn: 2,
        yearLabel: '2024.7–2025.7',
        until: '2025/7',
        record: { en: '2024 CPI 117.8%; 2025 GDP rebound +4.4%', zh: '2024 年通胀降至 117.8%' },
        shock: { ms: -2, piE: -8, slf: 1 },
        headline: {
          en: 'BCRA Liability Cleanup & Rebound',
          zh: '央行付息负债清理与复苏',
        },
        bossPowerIncrease: 20,
        spawnEnemyId: 'em_debt_spiral_core',
        spawnEnemyIds: ['em_debt_spiral_core', 'em_supply_bottleneck'],
        spawnEnemyRegimeIds: ['em_regime_dollar_squeeze'],
        historicalHand: [
          'gl_forward_guidance',
          'gl_debt_restructure',
          'intl_swiss_swap_line',
          'gl_clearing_house',
          'intl_chile_float',
        ],
        historicalEventCardIds: [
          'gl_forward_guidance',
          'gl_debt_restructure',
          'intl_swiss_swap_line',
          'gl_clearing_house',
        ],
        milestoneCardIds: ['gl_forward_guidance'],
      },
      {
        subturn: 3,
        yearLabel: '2025.4–2026',
        until: '2026',
        record: { en: '2025 CPI 31.5% (IMF $20B EFF in Apr 2025)', zh: '2025 年通胀降至 31.5%' },
        shock: { res: 8, slf: 2, piE: -6 },
        headline: {
          en: 'FX Band Release & Disinflation Anchor',
          zh: '汇控松绑与去通胀重锚',
        },
        bossPowerIncrease: 24,
        spawnEnemyId: 'em_speculative_attack',
        spawnEnemyIds: ['em_speculative_attack', 'em_flight_wave', 'em_vulture_fund'],
        historicalHand: [
          'gl_zero_deficit_anchor',
          'ar2_imf_blindaje',
          'gl_reserve_release',
          'gl_fx_intervene',
          'gl_forward_guidance',
        ],
        historicalEventCardIds: [
          'gl_zero_deficit_anchor',
          'ar2_imf_blindaje',
          'gl_reserve_release',
          'gl_fx_intervene',
          'gl_forward_guidance',
        ],
        milestoneCardIds: ['gl_zero_deficit_anchor'],
      },
    ],
    freeDeckBase: [...MODERN_ARGENTINA_DECK],
  },
};

export const EKON_LAND_RANDOM_STAGES: Partial<Record<StageNumber, StageConfig>> = {
  1: {
    stage: 1,
    period: 'Ekon Land · Stage I',
    title: {
      en: 'Stage 1: Inflation Shock & Policy Balance',
      zh: '第一阶段：通胀冲击与政策均衡',
    },
    subtitle: {
      en: 'Ekon Land · Shuffled Policy Sandbox',
      zh: 'Ekon Land · 全牌池随机推演',
    },
    initialStats: { CT: 46, FS: 46, RO: 44 },
    boss: {
      id: 'ekon_inflation_wave',
      name: {
        en: 'Runaway Inflation',
        zh: '通胀失控',
      },
      subtitle: {
        en: 'Fiscal Monetization & Expectations Drift',
        zh: '财政货币化与预期松动',
      },
      targetStat: 'CT',
      baseFactor: 0,
      power: 56,
      targetP: 16,
      maxControlP: 26,
    },
    historicalInflationRef: [18.0, 42.0, 68.0, 52.0, 24.0],
    subturns: [
      {
        subturn: 1,
        yearLabel: 'Cycle I · 1',
        until: 'T1',
        record: { en: 'Opening fiscal-monetary stress window', zh: '财政赤字与货币供给首轮冲击' },
        shock: { ms: 1, dlf: 1 },
        headline: { en: 'Fiscal Deficit & Money Growth', zh: '赤字与印钞' },
        bossPowerIncrease: 0,
        spawnEnemyId: 'em_fiscal_deficit',
        spawnEnemyIds: ['em_fiscal_deficit', 'em_credit_downgrade'],
        historicalHand: [...ALL_PLAYER_DECK_CARDS.slice(0, 5)],
        milestoneCardIds: [],
      },
      {
        subturn: 2,
        yearLabel: 'Cycle I · 2',
        until: 'T2',
        record: { en: 'Cost-push & expectations transmission', zh: '成本传导与物价预期扩散' },
        shock: { piE: 6, md: -1, rp: 2 },
        headline: { en: 'Price Spiral & Debt Strain', zh: '物价螺旋' },
        bossPowerIncrease: 24,
        spawnEnemyId: 'em_wage_price_spiral',
        spawnEnemyIds: ['em_wage_price_spiral', 'em_sovereign_debt'],
        historicalHand: [...ALL_PLAYER_DECK_CARDS.slice(5, 10)],
        milestoneCardIds: [],
      },
      {
        subturn: 3,
        yearLabel: 'Cycle I · 3',
        until: 'T3',
        record: { en: 'Policy anchor credibility window', zh: '制度锚定与市场信心检验' },
        shock: { piE: 4, res: -2, dep: -2 },
        headline: { en: 'Credibility & Anchor Trial', zh: '信用考验' },
        bossPowerIncrease: 25,
        spawnEnemyId: 'em_fiscal_deficit',
        spawnEnemyIds: ['em_fiscal_deficit', 'em_panic_rumor'],
        historicalHand: [...ALL_PLAYER_DECK_CARDS.slice(10, 15)],
        milestoneCardIds: [],
      },
      {
        subturn: 4,
        yearLabel: 'Cycle I · 4',
        until: 'T4',
        record: { en: 'Stage I pressure containment reckoning', zh: '第一阶段压力终局判定' },
        shock: { piE: 10, md: -2, res: -3, dep: -3 },
        headline: { en: 'Currency Confidence Reckoning', zh: '通胀决战' },
        bossPowerIncrease: 26,
        spawnEnemyId: 'em_parallel_dollar',
        spawnEnemyIds: ['em_parallel_dollar', 'em_shadow_mint', 'em_vulture_fund'],
        historicalHand: [...ALL_PLAYER_DECK_CARDS.slice(15, 20)],
        milestoneCardIds: [],
      },
    ],
    freeDeckBase: [...ALL_PLAYER_DECK_CARDS],
  },

  2: {
    stage: 2,
    period: 'Ekon Land · Stage II',
    title: {
      en: 'Stage 2: Liquidity Crisis & Credit Repair',
      zh: '第二阶段：流动性危机与信用重塑',
    },
    subtitle: {
      en: 'Ekon Land · Reserve Buffers & Capital Flows',
      zh: 'Ekon Land · 准备金防线与跨境冲击',
    },
    initialStats: { CT: 45, FS: 45, RO: 45 },
    boss: {
      id: 'ekon_liquidity_crisis',
      name: {
        en: 'Systemic Bank Run',
        zh: '系统性挤兑',
      },
      subtitle: {
        en: 'Reserve Drain & Capital Flight',
        zh: '准备金枯竭与资本外流',
      },
      targetStat: 'FS',
      baseFactor: 0,
      power: 59,
      targetP: 16,
      maxControlP: 26,
    },
    historicalInflationRef: [20.0, 16.0, 22.0, 34.0, 18.0],
    subturns: [
      {
        subturn: 1,
        yearLabel: 'Cycle II · 1',
        until: 'T1',
        record: { en: 'External debt & reserve pressure', zh: '外债滚续与储备承压' },
        shock: { slf: 1, dlf: 2 },
        headline: { en: 'Reserves & Debt Pressure', zh: '储备防线' },
        bossPowerIncrease: 0,
        spawnEnemyId: 'em_sovereign_debt',
        spawnEnemyIds: ['em_sovereign_debt', 'em_flight_wave'],
        historicalHand: [...ALL_PLAYER_DECK_CARDS.slice(0, 5)],
        milestoneCardIds: [],
      },
      {
        subturn: 2,
        yearLabel: 'Cycle II · 2',
        until: 'T2',
        record: { en: 'Cross-market contagion spillover', zh: '跨市场连锁抛售传染' },
        shock: { res: -3, dep: -3, dlf: 1, rp: 2 },
        headline: { en: 'Contagion & Credit Tightening', zh: '金融传染' },
        bossPowerIncrease: 25,
        spawnEnemyId: 'em_contagion_core',
        spawnEnemyIds: ['em_contagion_core', 'em_fiscal_deficit'],
        historicalHand: [...ALL_PLAYER_DECK_CARDS.slice(5, 10)],
        milestoneCardIds: [],
      },
      {
        subturn: 3,
        yearLabel: 'Cycle II · 3',
        until: 'T3',
        record: { en: 'Depositor runs & liquidity squeeze', zh: '储户提现与流动性收紧' },
        shock: { res: -5, dep: -5, slf: -2, rp: 3 },
        headline: { en: 'Depositor Withdrawals', zh: '存款挤兑' },
        bossPowerIncrease: 26,
        spawnEnemyId: 'em_bank_run_mob',
        spawnEnemyIds: ['em_bank_run_mob', 'em_credit_downgrade'],
        historicalHand: [...ALL_PLAYER_DECK_CARDS.slice(10, 15)],
        milestoneCardIds: [],
      },
      {
        subturn: 4,
        yearLabel: 'Cycle II · 4',
        until: 'T4',
        record: { en: 'Stage II final stability check', zh: '第二阶段终局稳锚判定' },
        shock: { slf: -2, rp: 4, piE: 4 },
        headline: { en: 'Exchange Pressure & Final Check', zh: '终局稳锚' },
        bossPowerIncrease: 26,
        spawnEnemyId: 'em_speculative_attack',
        spawnEnemyIds: ['em_speculative_attack', 'em_contagion_core', 'em_vulture_fund'],
        historicalHand: [...ALL_PLAYER_DECK_CARDS.slice(15, 20)],
        milestoneCardIds: [],
      },
    ],
    freeDeckBase: [...ALL_PLAYER_DECK_CARDS],
  },
};

export function getStageConfig(
  stage: StageNumber,
  country: CountryId = 'argentina',
  mode?: GameMode,
): StageConfig {
  if (isRandomMode(mode)) return EKON_LAND_RANDOM_STAGES[stage] ?? EKON_LAND_RANDOM_STAGES[1]!;
  if (country === 'germany') return GERMANY_STAGES[stage] ?? GERMANY_STAGES[1]!;
  if (country === 'zimbabwe') return ZIMBABWE_STAGES[stage] ?? ZIMBABWE_STAGES[1]!;
  return ARGENTINA_STAGES[stage];
}

/**
 * Returns true when `cardId` represents a policy/event that actually occurred historically
 * in the active country and period of a Historical Mode campaign.
 * Returns false in Random/Tutorial modes and in counterfactual Route B branches.
 */
export function isHistoricalEventCard(
  state: Pick<GameState, 'mode' | 'country' | 'stage' | 'subturn' | 'routeBranch'>,
  cardId: CardId | null | undefined,
  scope: 'hand' | 'board' = 'hand',
): boolean {
  if (!cardId || state.mode !== 'historical') return false;
  if (cardId === 'ar2_corralito_gate') {
    return state.country === 'argentina' && state.stage === 2 && state.routeBranch !== 'B';
  }
  const cfg = getStageConfig(state.stage, state.country, 'historical');
  const currentScript = cfg.subturns[state.subturn - 1];
  if (!currentScript) return false;
  if (scope === 'hand') {
    if (state.routeBranch === 'B' && Boolean(currentScript.historicalHandRouteB)) {
      return false;
    }
    return Boolean(currentScript.historicalEventCardIds?.includes(cardId));
  }
  // Board scope: highlight cards that were authentic historical events in any turn up through the current one
  for (let i = 0; i < Math.min(state.subturn, cfg.subturns.length); i++) {
    const turn = cfg.subturns[i];
    if (state.routeBranch === 'B' && Boolean(turn.historicalHandRouteB)) continue;
    if (turn.historicalEventCardIds?.includes(cardId)) return true;
  }
  return false;
}

function buildBriefing(input: {
  key: string;
  stage: StageNumber;
  subturn: SubturnNumber;
  mode?: 'random' | 'historical';
  headlineZh: string;
  headlineEn: string;
  bodyZh: string;
  bodyEn: string;
}): SubturnBriefing {
  const zhCharCount = (input.headlineZh + input.bodyZh).replace(/[\s\p{P}\p{S}]/gu, '').length;
  const durationSec = Math.min(15, Math.max(6, Math.ceil(zhCharCount / 7)));
  return {
    key: input.key,
    stage: input.stage,
    subturn: input.subturn,
    mode: input.mode,
    headlineZh: input.headlineZh,
    headlineEn: input.headlineEn,
    bodyZh: input.bodyZh,
    bodyEn: input.bodyEn,
    durationSec,
  };
}

export const SUBTURN_BRIEFINGS: Record<string, SubturnBriefing> = {
  // --- HISTORICAL CAMPAIGN: STAGE 1 (1946–1990 · 6 TURNS) ---
  s1_t1: buildBriefing({
    key: 's1_t1',
    stage: 1,
    subturn: 1,
    mode: 'historical',
    headlineZh: '央行国有化',
    headlineEn: '1946–1972 · Nationalization of the Central Bank',
    bodyZh:
      '1946 年，阿根廷政府将中央银行与商业银行存款收归国有，结束了 1935 年建立的独立治理架构。此后财政支出超出税收时，政府频繁直接向央行透支发钞，1970 年首次换币削去两个零。',
    bodyEn:
      'In 1946 Argentina nationalized the central bank (BCRA) and commercial bank deposits, ending its 1935 independent charter. Chronic deficit monetization steadily raised prices, prompting a 1970 currency redenomination that cut two zeros.',
  }),

  s1_t2: buildBriefing({
    key: 's1_t2',
    stage: 1,
    subturn: 2,
    mode: 'historical',
    headlineZh: '休克调价',
    headlineEn: '1973–1976 · El Rodrigazo and Cost-Push Stagflation',
    bodyZh:
      '1975 年 6 月，经济部长罗德里戈把美元官价一次上调约 160%，燃料价格最高上调 180%，次年通胀率达到 444%。价格管制破裂后供给失衡与成本滞胀并存，工资与合同普遍转向指数化调整。',
    bodyEn:
      'In June 1975 minister Celestino Rodrigo raised the official dollar rate by ~160% and fuel tariffs by up to 180%; inflation reached 444% in 1976. Broken controls left cost-push stagflation and widespread wage-price indexation.',
  }),

  s1_t3: buildBriefing({
    key: 's1_t3',
    stage: 1,
    subturn: 3,
    mode: 'historical',
    headlineZh: '银行倒闭潮',
    headlineEn: '1978–1981 · La Tablita and the 1980 Banking Crisis',
    bodyZh:
      '1978 年末起当局推行“汇率预表（La Tablita）”试图靠预设贬值路径压低通胀，高利率与金融自由化吸引套利资金。1980 年最大民营银行 BIR 破产，波及逾 70 家金融机构，银行坏账与挤兑压力骤升。',
    bodyEn:
      'From late 1978 authorities adopted a pre-announced crawling peg (La Tablita) alongside financial deregulation. In 1980 the collapse of Argentina’s largest private bank (BIR) spread to over 70 institutions, straining reserves and credit.',
  }),

  s1_t4: buildBriefing({
    key: 's1_t4',
    stage: 1,
    subturn: 4,
    mode: 'historical',
    headlineZh: '拉美债务潮',
    headlineEn: '1982–1984 · Foreign Debt Shock and Redenomination',
    bodyZh:
      '1982 年拉美外债危机爆发后，国际资本市场融资骤然收紧，央行接手大量私人外债担保。1983 年阿根廷再次换币削去四个零（累计去掉六个零），财政赤字与议会分歧迫使政府重新依赖发钞融资。',
    bodyEn:
      'The 1982 Latin American debt shock cut off external borrowing as the state absorbed private foreign debt. In 1983 a new currency removed four more zeros (six total), while deficits and legislative gridlock renewed money creation.',
  }),

  s1_t5: buildBriefing({
    key: 's1_t5',
    stage: 1,
    subturn: 5,
    mode: 'historical',
    headlineZh: '奥币计划',
    headlineEn: '1985–1988 · Plan Austral and the Price Freeze',
    bodyZh:
      '1985 年 6 月，政府以 1 奥斯特拉尔兑换 1,000 旧比索，同时冻结物价、工资与汇率，月通胀率从近 30% 降至约 2%。但财政赤字与投资停滞并未根除，守住汇率持续消耗外储，至 1988 年通胀再度抬头。',
    bodyEn:
      'In June 1985 one austral replaced 1,000 old pesos alongside a wage, price, and exchange freeze, cutting monthly inflation from nearly 30% to ~2%. Unresolved deficits and investment freezes drained reserves, and inflation accelerated again by 1988.',
  }),

  s1_t6: buildBriefing({
    key: 's1_t6',
    stage: 1,
    subturn: 6,
    mode: 'historical',
    headlineZh: '通胀峰值',
    headlineEn: '1989–1990 · 3,079% CPI Peak and Plan Bonex',
    bodyZh:
      '1989 年阿根廷年通胀率升至 3,079%，7 月单月涨幅达 196.6%。商户频繁调整标价，居民普遍将本币兑换为美元。1990 年初政府实施博内克斯计划，将银行定期存款强制置换为十年期美元债券以收缩流动性。',
    bodyEn:
      'In 1989 annual inflation reached 3,079% (196.6% in July alone). Merchants repriced goods daily and households fled into US dollars—prompting 1990’s Plan Bonex to swap bank time deposits into 10-year dollar bonds to drain liquidity.',
  }),

  // --- HISTORICAL CAMPAIGN: STAGE 2 (1991–2002 · 5 TURNS) ---
  s2_t1: buildBriefing({
    key: 's2_t1',
    stage: 2,
    subturn: 1,
    mode: 'historical',
    headlineZh: '货币局法案',
    headlineEn: '1991–1994 · The Convertibility Law and Dollar Debt',
    bodyZh:
      '1991 年阿根廷通过《可兑换法》，立法规定 1 比索等于 1 美元且须由 100% 外汇储备背书，三年内年通胀率降至 3.9%。但央行由此丧失自主发钞与最后贷款人职能，财政缺口主要依赖美元外债弥补。',
    bodyEn:
      'Argentina’s 1991 Convertibility Law fixed 1 Peso = 1 USD with 100% reserve backing, lowering annual inflation to 3.9% within three years. In exchange, the central bank surrendered Lender-of-Last-Resort issuance while dollar debt grew.',
  }),

  s2_t2: buildBriefing({
    key: 's2_t2',
    stage: 2,
    subturn: 2,
    mode: 'historical',
    headlineZh: '龙舌兰冲击',
    headlineEn: '1995 · The Tequila Shock and 18% Deposit Drain',
    bodyZh:
      '1994 年底墨西哥比索贬值引发资本外逃传染，1995 年一季度阿根廷银行体系存款骤降约 18%，多家民营与省级银行承压。由于货币局禁止央行自由印钞救助，当局只能依靠外汇准备金与紧缩措施硬扛挤兑。',
    bodyEn:
      'Mexico’s December 1994 devaluation triggered capital outflows across Latin America, draining roughly 18% of Argentine bank deposits in Q1 1995. Barred from freely printing pesos under Convertibility, authorities defended the peg with reserves and austerity.',
  }),

  s2_t3: buildBriefing({
    key: 's2_t3',
    stage: 2,
    subturn: 3,
    mode: 'historical',
    headlineZh: '通缩与装甲',
    headlineEn: '1998–2000 · Brazil Devaluation, Deflation and Blindaje',
    bodyZh:
      '1998 年起阿根廷陷入连续衰退，1999 年初主要贸易伙伴巴西雷亚尔大幅贬值后，1:1 汇率令出口与制造业持续失血，物价转为通缩（−1.2%）。2000 年 12 月 IMF 牵头提供约 400 亿美元“金融装甲”贷款。',
    bodyEn:
      'Recession began in 1998 and deepened after Brazil devalued the Real in January 1999, leaving Argentina’s 1:1 peg overvalued and tipping prices into deflation (−1.2%). In December 2000 the IMF assembled a ~$40B Blindaje rescue line.',
  }),

  s2_t4: buildBriefing({
    key: 's2_t4',
    stage: 2,
    subturn: 4,
    mode: 'historical',
    headlineZh: '存款挤兑',
    headlineEn: '2001 (Q1–Q3) · Bank Run and Provincial Patacones',
    bodyZh:
      '2001 年阿根廷进入第四年经济衰退，地方省份发行“帕塔空”等地方债券支付薪资，动摇了市场对 1:1 美元承诺的信心。一年内约两成银行存款流失；此时仍可选择效仿智利转向浮动汇率，避开年底冻结。',
    bodyEn:
      'In its fourth year of recession in 2001, provinces issued Patacones scrip to pay wages, eroding faith in 1:1 parity as roughly 20% of bank deposits fled. Policymakers face a fork: defend the peg or exit toward a managed float.',
  }),

  s2_t5: buildBriefing({
    key: 's2_t5',
    stage: 2,
    subturn: 5,
    mode: 'historical',
    headlineZh: '存款冻结令',
    headlineEn: 'Dec 2001 – Feb 2002 · Corralito and $95B Default',
    bodyZh:
      '2001 年 12 月 1 日，政府实施“围栏（Corralito）”冻结令，限制每周仅可提取 250 美元，引发全国抗议与政府更迭。12 月 23 日国会宣布停付约千亿美元外债；次年 1 月废除货币局，实际 GDP 萎缩 10.9%。',
    bodyEn:
      'On Dec 1, 2001, authorities imposed the Corralito cap of $250/week on cash withdrawals, sparking nationwide protests and turnover. On Dec 23 Congress halted ~$95B–$100B in foreign debt; in Jan 2002 Convertibility ended and GDP fell 10.9%.',
  }),

  s2_t5_b: buildBriefing({
    key: 's2_t5_b',
    stage: 2,
    subturn: 5,
    mode: 'historical',
    headlineZh: '浮动汇率退出',
    headlineEn: 'Dec 2001 · Floating Exit and Backstop Defense',
    bodyZh:
      '1999 年智利依托财政纪律平稳退出汇率区间，1992 年瑞典通过 Securum 坏账银行集中剥离违约贷款。本局已通过浮动汇率避免存款冻结与硬通货荒，但仍需应对市场对新汇率体制的抛售检验。',
    bodyEn:
      'Chile exited its exchange-rate band in 1999 on fiscal discipline, and Sweden carved out defaulted loans via Securum in 1992. Having avoided a deposit freeze and dollar crunch, you now face a final market test of the new floating regime.',
  }),

  // --- HISTORICAL CAMPAIGN: STAGE 3 (2007–2023 · 4 TURNS) ---
  s3_t1: buildBriefing({
    key: 's3_t1',
    stage: 3,
    subturn: 1,
    mode: 'historical',
    headlineZh: '统计干预',
    headlineEn: '2007–2010 · INDEC Intervention and Price Controls',
    bodyZh:
      '大宗商品出口顺差推动早期复苏后，公共支出与补贴迅速膨胀。2007 年起政府干预国家统计局（INDEC）物价统计，官方通胀数据长期仅为民间估算的一半，同时动用价格管制与出口限制压抑表观涨幅。',
    bodyEn:
      'After an initial commodity-led rebound, public spending and subsidies surged. Starting in 2007 authorities intervened in the statistics agency (INDEC), reporting official CPI near half of private estimates while relying on price controls.',
  }),

  s3_t2: buildBriefing({
    key: 's3_t2',
    stage: 3,
    subturn: 2,
    mode: 'historical',
    headlineZh: '外汇管制',
    headlineEn: '2011–2015 · El Cepo FX Controls and Holdout Dispute',
    bodyZh:
      '2011 年末起政府实施严格外汇管制（El Cepo），衍生出庞大的“蓝美元”黑市汇差。2013 年 2 月阿根廷因统计失真遭 IMF 正式谴责；2014 年又因重组遗留债券诉讼陷入技术性违约，外汇储备持续失血。',
    bodyEn:
      'In late 2011 strict FX controls (El Cepo) split official and parallel ("blue dollar") rates. In Feb 2013 Argentina became the first G20 economy formally censured by the IMF over data quality, and 2014 holdout litigation triggered a technical default.',
  }),

  s3_t3: buildBriefing({
    key: 's3_t3',
    stage: 3,
    subturn: 3,
    mode: 'historical',
    headlineZh: '资本骤停',
    headlineEn: '2016–2019 · Inflation Targeting and 2018 Sudden Stop',
    bodyZh:
      '2016 年政府解除汇控并尝试转向通胀目标制与市场融资，但财政赤字削减缓慢。2018 年美联储加息叠加严重干旱触发资本骤停，比索腰斩，政府被迫签署 570 亿美元 IMF 救援协议并在 2019 年重启汇控。',
    bodyEn:
      'Authorities lifted FX controls in 2016 and adopted inflation targeting while narrowing deficits gradually. In 2018 Fed hikes and a severe drought triggered a sudden stop that halved the peso, forcing a $57B IMF deal and renewed controls in 2019.',
  }),

  s3_t4: buildBriefing({
    key: 's3_t4',
    stage: 3,
    subturn: 4,
    mode: 'historical',
    headlineZh: '票据付息潮',
    headlineEn: '2020–2023 · LELIQ Interest Snowball and 211% CPI',
    bodyZh:
      '疫情纾困期间央行大幅直接融资财政，随后为回笼流动性被迫发行高息短期票据（LELIQ）。基准利率升至 133% 后，仅票据利息本身便构成巨额发钞源，净外储转负，2023 年底年通胀率飙升至 211.4%。',
    bodyEn:
      'Pandemic monetization forced the BCRA to sterilize liquidity with high-yield short-term notes (LELIQs). As policy rates hit 133%, interest payments on BCRA liabilities themselves drove rapid money creation, pushing net reserves negative and 2023 CPI to 211.4%.',
  }),

  // --- HISTORICAL CAMPAIGN: STAGE 4 (2023.12–2026 · 3 TURNS) ---
  s4_t1: buildBriefing({
    key: 's4_t1',
    stage: 4,
    subturn: 1,
    mode: 'historical',
    headlineZh: '零赤字休克',
    headlineEn: '2023.12–2024.6 · Zero-Deficit Anchor and Shock Disinflation',
    bodyZh:
      '2023 年 12 月新政府上任面对 211.4% 通胀与负净外储残局，立即一次性贬值并推行零赤字硬预算平衡，停止向财政直接印钞。尽管短期产出深度收缩，单月通胀仍由 25.5% 稳步回落至 2024 年末的 2.7%。',
    bodyEn:
      'Inheriting 211.4% CPI and negative net reserves in Dec 2023, authorities enacted an upfront devaluation and hard zero-deficit budget balance, halting fiscal monetization. Despite sharp short-run output pain, monthly CPI fell from 25.5% to 2.7% by Dec 2024.',
  }),

  s4_t2: buildBriefing({
    key: 's4_t2',
    stage: 4,
    subturn: 2,
    mode: 'historical',
    headlineZh: '负债清理',
    headlineEn: '2024.7–2025.7 · BCRA Liability Cleanup and Recovery',
    bodyZh:
      '为切断“高息票据发钞”的准财政循环，当局将央行付息负债有序迁移至财政部并持续实现财政盈余。2024 年全年通胀回落至 117.8%，实体经济自 2024 年下半年起触底反弹，2025 年 GDP 增速恢复至 4.4%。',
    bodyEn:
      'To end quasi-fiscal money growth from central-bank notes, authorities migrated remunerated liabilities to the Treasury while maintaining fiscal surpluses. Full-year 2024 inflation eased to 117.8%, and real output rebounded to +4.4% GDP growth in 2025.',
  }),

  s4_t3: buildBriefing({
    key: 's4_t3',
    stage: 4,
    subturn: 3,
    mode: 'historical',
    headlineZh: '汇率松绑',
    headlineEn: '2025.4–2026 · IMF $20B EFF and FX Band Release',
    bodyZh:
      '2025 年 4 月阿根廷获批 200 亿美元 IMF 中期贷款（EFF）以充实外储，同时取消个人购汇限制并转向宽幅汇率区间管理。全年通胀进一步降至 31.5%，市场正在检验零赤字纪律能否守住自由汇市下的去通胀成果。',
    bodyEn:
      'In April 2025 a $20B IMF Extended Fund Facility bolstered reserves as authorities lifted personal FX controls and shifted to a wide currency band. Annual inflation fell to 31.5% in 2025, testing whether fiscal discipline can anchor a freer FX market.',
  }),

  // --- RANDOM SIMULATION BRIEFINGS (EKON LAND · GENERIC MACRO SANDBOX) ---
  random_s1_t1: buildBriefing({
    key: 'random_s1_t1',
    stage: 1,
    subturn: 1,
    mode: 'random',
    headlineZh: '赤字与印钞',
    headlineEn: 'Ekon Land · Fiscal Deficits and Money Creation',
    bodyZh:
      'Ekon Land 的财政支出持续超出税收，货币当局面临直接发钞弥补缺口的压力，通胀预期开始抬头。本局全牌池已随机洗牌，请结合手牌工具稳住开局冲击。',
    bodyEn:
      'Across Ekon Land, public spending outruns tax revenue and monetary expansion pushes inflation expectations higher. The full policy deck has been freshly shuffled; stabilize the opening shock with the cards drawn.',
  }),

  random_s1_t2: buildBriefing({
    key: 'random_s1_t2',
    stage: 1,
    subturn: 2,
    mode: 'random',
    headlineZh: '物价螺旋',
    headlineEn: 'Ekon Land · Price Spiral and Debt Strain',
    bodyZh:
      '价格上涨与工资调整相互传导，通胀惯性逐步积累，主权债务与市场波动同步抬升。请留意场上敌方的阻挡与增益机制，合理安排出牌次序与三项指标成本。',
    bodyEn:
      'Rising prices and wage adjustments now reinforce one another while debt and market volatility mount. Watch for active blockers and amplifiers on the board as you sequence policies and protect your indicators.',
  }),

  random_s1_t3: buildBriefing({
    key: 'random_s1_t3',
    stage: 1,
    subturn: 3,
    mode: 'random',
    headlineZh: '信用考验',
    headlineEn: 'Ekon Land · Credibility and Anchor Trial',
    bodyZh:
      '市场正在检验货币与财政政策的公信力：若赤字与投机情绪得不到遏制，危机压力将不断累积。请提前部署护盾机构或推进长期体制工程，为终局留出安全余量。',
    bodyEn:
      'Markets are testing the credibility of your monetary and fiscal anchor: unchecked deficits and speculation compound Crisis Pressure each turn. Establish institutional shields or advance long-term reforms ahead of the finale.',
  }),

  random_s1_t4: buildBriefing({
    key: 'random_s1_t4',
    stage: 1,
    subturn: 4,
    mode: 'random',
    headlineZh: '通胀决战',
    headlineEn: 'Ekon Land · Currency Confidence Reckoning',
    bodyZh:
      '本币储值职能迎来最终考验，非正规换汇与做空力量集中涌现。本回合为第一阶段终局窗口，须守住三项指标均大于 0，并将危机压力控制在失控红线（26）以内。',
    bodyEn:
      'Confidence in domestic money faces its decisive reckoning as parallel markets and short sellers converge. In this final turn of Stage 1, keep all three indicators above 0 and Crisis Pressure at or below 26.',
  }),

  random_s2_t1: buildBriefing({
    key: 'random_s2_t1',
    stage: 2,
    subturn: 1,
    mode: 'random',
    headlineZh: '储备防线',
    headlineEn: 'Ekon Land · Foreign Reserves and Debt Pressure',
    bodyZh:
      '进入第二阶段后，跨境资本流动与外债滚续成为核心考验，商业银行准备金缓冲面临考验。请结合随机抽到的机构与政策牌尽早构筑防线，防止流动性缺口扩大。',
    bodyEn:
      'In Stage 2, cross-border capital flows and external debt rollovers become the main stress point as bank reserve buffers tighten. Use your shuffled institutions and policies to build defenses early.',
  }),

  random_s2_t2: buildBriefing({
    key: 'random_s2_t2',
    stage: 2,
    subturn: 2,
    mode: 'random',
    headlineZh: '金融传染',
    headlineEn: 'Ekon Land · Contagion and Credit Tightening',
    bodyZh:
      '外部冲击引发资产抛售与信贷收缩，风险在银行账本与债市之间连锁扩散。优先清除会持续滋生或递增的危机源头，同时关注准备金覆盖率与主权风险溢价变化。',
    bodyEn:
      'External shocks spark asset fire-sales and tighter credit, transmitting risk between bank balance sheets and bond markets. Neutralize spreading or escalating threats first while watching reserves and risk premia.',
  }),

  random_s2_t3: buildBriefing({
    key: 'random_s2_t3',
    stage: 2,
    subturn: 3,
    mode: 'random',
    headlineZh: '存款挤兑',
    headlineEn: 'Ekon Land · Depositor Withdrawals and Liquidity',
    bodyZh:
      '储户担忧兑付能力而加快提现，部分准备金银行体系面临反向货币乘数收缩。请权衡加固准备金护盾、启用最后贷款人工具或调整汇率体制，稳住金融稳定与产出。',
    bodyEn:
      'Rising depositor anxiety accelerates withdrawals, straining fractional-reserve banking through a reverse money multiplier. Weigh reinforcing shields, liquidity backstops, or exchange-regime flexibility to protect stability and output.',
  }),

  random_s2_t4: buildBriefing({
    key: 'random_s2_t4',
    stage: 2,
    subturn: 4,
    mode: 'random',
    headlineZh: '终局稳锚',
    headlineEn: 'Ekon Land · Exchange Pressure and Final Check',
    bodyZh:
      '资本外流、汇率投机与债务压力在最后一轮交织爆发，Ekon Land 的宏观稳锚进入收官检验。请保持三项指标均高于 0，并将终局危机压力控制在失控红线（27）以内。',
    bodyEn:
      'Capital outflows, currency speculation, and debt stress peak in the final window of Ekon Land’s macro sandbox. Keep all three indicators above 0 and bring final Crisis Pressure at or below 27.',
  }),
};

export function getSubturnBriefing(
  stage: StageNumber,
  subturn: SubturnNumber,
  mode: GameMode = 'historical',
  routeBranch: 'A' | 'B' | 'custom' = 'A',
  country: CountryId = 'argentina',
): SubturnBriefing {
  if (isRandomMode(mode)) {
    const randKey = `random_s${stage}_t${subturn}`;
    if (SUBTURN_BRIEFINGS[randKey]) {
      return SUBTURN_BRIEFINGS[randKey];
    }
  }
  if (country !== 'argentina') {
    const script = getStageConfig(stage, country, 'historical').subturns[subturn - 1];
    const body = script.briefing!;
    return buildBriefing({
      key: `${country}_historical_s${stage}_t${subturn}`,
      stage,
      subturn,
      mode: 'historical',
      headlineZh: script.headline.zh,
      headlineEn: `${script.yearLabel} · ${script.headline.en}`,
      bodyZh: body.zh,
      bodyEn: body.en,
    });
  }
  const histKey = `s${stage}_t${subturn}`;
  if (routeBranch === 'B' && SUBTURN_BRIEFINGS[`${histKey}_b`]) {
    return SUBTURN_BRIEFINGS[`${histKey}_b`];
  }
  return SUBTURN_BRIEFINGS[histKey] ?? SUBTURN_BRIEFINGS.s1_t1;
}
