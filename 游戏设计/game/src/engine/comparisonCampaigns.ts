import type { CountryId, StageConfig, StageNumber } from './types';
import { getCountryMapper } from './macroModels';

// The reference curve follows a scripted CT path. It never represents observed CPI.
// Cross-country cards illustrate policy choices, including counterfactual alternatives.
function scenario(
  country: CountryId,
  /** Inflation Control of the reference line after each turn; one value per turn */
  referenceCT: number[],
  config: Omit<StageConfig, 'freeDeckBase' | 'historicalInflationRef'>,
): StageConfig {
  const mapper = getCountryMapper(country, config.stage);
  const draws = config.subturns.flatMap(turn => turn.historicalHand)
    .filter(id => !id.startsWith('curse_'));
  return {
    ...config,
    freeDeckBase: [...new Set(draws)],
    historicalInflationRef: [config.initialStats.CT, ...referenceCT].map(mapper.mapInflationPct),
  };
}

export const GERMANY_STAGES: Partial<Record<StageNumber, StageConfig>> = {
  1: scenario('germany', [40, 30, 19, 61], {
    stage: 1,
    period: '1914–1923',
    title: { zh: '战争融资与纸马克', en: 'War finance and the paper mark' },
    subtitle: { zh: '从停兑黄金到地租马克', en: 'From gold suspension to the Rentenmark' },
    initialStats: { CT: 48, FS: 52, RO: 54 },
    boss: {
      id: 'de_mark_flight',
      name: { zh: '纸马克贬值', en: 'Flight from the mark' },
      subtitle: { zh: '货币扩张与抢购', en: 'Monetary expansion and panic buying' },
      targetStat: 'CT', baseFactor: 0, power: 57, targetP: 15, maxControlP: 25,
    },
    subturns: [
      {
        subturn: 1, yearLabel: '1914–1918', until: '1918',
        record: { zh: '1 美元从 4.2 涨到 7.9 马克', en: 'A dollar rose from 4.2 to 7.9 marks' },
        headline: { zh: '黄金停兑', en: 'Gold redemption stops' },
        briefing: {
          zh: '1914 年德国停止用纸币兑换黄金。政府借债支付军费，央行增加发钞。若商品供应跟不上，赤字印钞保住的产出会以通胀控制为代价。',
          en: 'In 1914 Germany suspended gold redemption. The state borrowed to finance war and the Reichsbank issued notes. Printing supports output today but puts trust at risk when goods are scarce.',
        },
        shock: { ms: 2, dlf: 1, piE: 2 },
        bossPowerIncrease: 0, spawnEnemyId: 'em_fiscal_deficit',
        spawnEnemyIds: ['em_fiscal_deficit', 'em_panic_rumor'],
        historicalHand: ['gl_deficit_print', 'gl_price_control', 'gl_tax_bureau', 'gl_debt_restructure', 'gl_rate_hike'],
        historicalEventCardIds: ['gl_deficit_print', 'gl_price_control'],
        milestoneCardIds: ['gl_tax_bureau', 'gl_deficit_print'],
      },
      {
        subturn: 2, yearLabel: '1919–1922', until: '1922',
        record: { zh: '1922 年底 1 美元兑 7,400 马克', en: '7,400 marks to the dollar in late 1922' },
        headline: { zh: '战债与赔款', en: 'Debts and reparations' },
        briefing: {
          zh: '战债、社会开支和 1921 年定下的 1,320 亿金马克赔款压在同一份预算上，央行贷款不断增加。1922 年 6 月外长拉特瑙遇刺后，公众急于脱手马克。财政紧缩能降低危机压力，代价是企业和家庭面对更少的订单。',
          en: 'War debts, social spending and the 132 billion gold marks of reparations set in 1921 weigh on one budget, and central bank lending grows. After foreign minister Rathenau is murdered in June 1922 people flee the mark. Restraint checks pressure at a cost to output.',
        },
        shock: { ms: 1, md: -1, piE: 6, dlf: 2 },
        bossPowerIncrease: 20, spawnEnemyId: 'em_wage_price_spiral',
        spawnEnemyIds: ['em_wage_price_spiral', 'em_credit_downgrade'],
        historicalHand: ['gl_price_control', 'gl_ela_window', 'gl_fiscal_austerity', 'intl_brazil_urv', 'gl_debt_restructure'],
        historicalEventCardIds: ['gl_price_control', 'gl_ela_window'],
        milestoneCardIds: ['gl_fiscal_austerity'],
      },
      {
        subturn: 3, yearLabel: '1923 (Q1–Q3)', until: '1923/9',
        record: { zh: '8 月 1 美元兑 100 万马克', en: 'A million marks to the dollar in August' },
        headline: { zh: '鲁尔危机', en: 'The Ruhr is occupied' },
        briefing: {
          zh: '1923 年 1 月 11 日，法国和比利时军队占领鲁尔。政府号召当地停工抵抗，并用新印的纸币支付工资。矿井停产，货币却成倍增加，各地还自行印发临时钞票。此时着手准备新货币，才赶得上年底的换币。',
          en: 'French and Belgian troops occupy the Ruhr on 11 January 1923. Berlin calls for passive resistance and pays idle workers in newly printed marks. Mines stand still, money multiplies and towns print notes of their own. A new currency must be prepared now to arrive in time.',
        },
        shock: { ms: 3, md: -1, piE: 8, slf: -1 },
        bossPowerIncrease: 20, spawnEnemyId: 'em_fiscal_deficit',
        spawnEnemyIds: ['em_fiscal_deficit', 'em_shadow_mint'],
        historicalHand: ['gl_deficit_print', 'intl_germany_rentenmark', 'gl_fx_intervene', 'gl_capital_control', 'gl_rate_hike'],
        historicalEventCardIds: ['gl_deficit_print', 'intl_germany_rentenmark', 'gl_fx_intervene', 'gl_capital_control'],
        milestoneCardIds: ['intl_germany_rentenmark'],
      },
      {
        subturn: 4, yearLabel: '1923 (Q4)', until: '1923/12',
        record: { zh: '11 月 1 美元兑 4.2 万亿马克', en: '4.2 trillion marks to the dollar in November' },
        headline: { zh: '地租马克', en: 'The Rentenmark' },
        briefing: {
          zh: '1923 年秋，工人一领到工资就抢购物资，纸马克失去储值功能。11 月 15 日地租马克问世，1 地租马克兑换 1 万亿纸马克。换币能否站稳，取决于财政是否还要靠发钞维持。',
          en: 'By autumn 1923 workers spend wages as soon as they are paid; the paper mark no longer stores value. On 15 November the Rentenmark appears, worth one trillion paper marks. Its credibility depends on ending the budget’s reliance on new money.',
        },
        shock: { md: -2, piE: 14, slf: -1 },
        bossPowerIncrease: 20, spawnEnemyId: 'em_speculative_attack',
        spawnEnemyIds: ['em_speculative_attack', 'em_shadow_mint', 'em_parallel_dollar'],
        historicalHand: ['curse_black_fx', 'gl_deficit_print', 'gl_fx_intervene', 'gl_debt_restructure', 'gl_rate_hike'],
        historicalEventCardIds: ['curse_black_fx', 'gl_deficit_print', 'gl_fx_intervene', 'gl_rate_hike'],
        milestoneCardIds: ['gl_fx_intervene'],
      },
    ],
  }),
  2: scenario('germany', [43, 24, 56], {
    stage: 2,
    period: '1936–1948',
    title: { zh: '限价、配给与换币', en: 'Price controls and currency reform' },
    subtitle: { zh: '从货币过剩到西部货币改革', en: 'From excess money to reform in the west' },
    initialStats: { CT: 53, FS: 54, RO: 65 },
    boss: {
      id: 'de_shortages',
      name: { zh: '配给与短缺', en: 'Rationing and scarcity' },
      subtitle: { zh: '限价掩盖购买力损失', en: 'Price ceilings hide purchasing power losses' },
      targetStat: 'RO', baseFactor: 0, power: 42, targetP: 15, maxControlP: 25,
    },
    subturns: [
      {
        subturn: 1, yearLabel: '1936–1945', until: '1945',
        record: { zh: '官价按 1936 年 10 月水平冻结', en: 'Official prices frozen at October 1936' },
        headline: { zh: '限价与配给', en: 'Prices are frozen' },
        briefing: {
          zh: '价格冻结和配给压住官价，军费融资又让货币越积越多。此阶段通胀图模拟受限的标价，真正的危险是买不到货。保住实体产出，谨慎使用价格管制。',
          en: 'Rationing and price freezes held down official prices as war finance expanded money. The chart models posted prices. Scarcity threatens real output even when those prices look stable.',
        },
        shock: { ms: 3, piE: 3 },
        bossPowerIncrease: 0, spawnEnemyId: 'em_supply_bottleneck',
        spawnEnemyIds: ['em_supply_bottleneck', 'em_shadow_mint'],
        historicalHand: ['gl_price_control', 'gl_tax_bureau', 'gl_deficit_print', 'gl_fx_intervene', 'gl_debt_restructure'],
        historicalEventCardIds: ['gl_price_control', 'gl_deficit_print'],
        milestoneCardIds: ['gl_tax_bureau'],
      },
      {
        subturn: 2, yearLabel: '1945–1947', until: '1947',
        record: { zh: '1946 年一支香烟值 2.5–10 马克', en: 'One cigarette: 2.5 to 10 marks in 1946' },
        headline: { zh: '香烟货币', en: 'Cigarettes become money' },
        briefing: {
          zh: '战后，手里有钱也买不到足够的食物。黑市上，人们以物换物，香烟也能充当货币。牌桌用「地下美元」与「滞胀螺旋」模拟短缺与替代交易，黑市汇差会继续挤压金融稳定。',
          en: 'After the war, cash could not buy enough food. People bartered or paid in cigarettes. Parallel Dollar and Stagflation model wartime shortages and substitute money while black-market spreads strain banks.',
        },
        shock: { md: -3, piE: 6, slf: -2, bad: 6 },
        bossPowerIncrease: 16, spawnEnemyId: 'em_parallel_dollar',
        spawnEnemyIds: ['em_parallel_dollar', 'em_credit_downgrade'],
        spawnEnemyRegimeIds: ['em_regime_stagflation'],
        historicalHand: ['curse_black_fx', 'intl_germany_kfw', 'gl_ela_window', 'gl_rate_hike', 'gl_fx_intervene'],
        historicalEventCardIds: ['curse_black_fx', 'intl_germany_kfw'],
        milestoneCardIds: ['intl_germany_kfw', 'curse_black_fx'],
      },
      {
        subturn: 3, yearLabel: '1948', until: '1948',
        record: { zh: '1948 年下半年生活费用上涨 17%', en: 'Living costs rose 17% in late 1948' },
        headline: { zh: '德国马克', en: 'The Deutsche Mark' },
        briefing: {
          zh: '1948 年 6 月西部占领区发行硬通货德国马克，并在同一周末果断废除十二年战时配给与限价体制。使用「马克币改」拆除停滞体制，商品重回货架并带动实体产出复苏。',
          en: 'In June 1948 the western zones introduced the Deutsche Mark and dismantled twelve years of rationing and price freezes over a single weekend. Play DM Reform to remove the stagnation regime and revive real output.',
        },
        shock: { ms: -3, md: 2, piE: -4, slf: 1 },
        bossPowerIncrease: 16, spawnEnemyId: 'em_wage_price_spiral',
        spawnEnemyIds: ['em_wage_price_spiral', 'em_vulture_fund', 'em_panic_rumor'],
        historicalHand: ['intl_germany_dm_reform', 'gl_fiscal_austerity', 'gl_fx_intervene', 'gl_rate_hike', 'gl_ela_window'],
        historicalEventCardIds: ['intl_germany_dm_reform', 'gl_fiscal_austerity', 'gl_rate_hike'],
        milestoneCardIds: ['intl_germany_dm_reform', 'gl_fiscal_austerity'],
      },
    ],
  }),
};

export const ZIMBABWE_STAGES: Partial<Record<StageNumber, StageConfig>> = {
  1: scenario('zimbabwe', [36, 24, 16, 8], {
    stage: 1,
    period: '2000–2008',
    title: { zh: '产出收缩与超级通胀', en: 'Output collapse and hyperinflation' },
    subtitle: { zh: '赤字融资与货币替代', en: 'Deficit finance and currency substitution' },
    initialStats: { CT: 48, FS: 55, RO: 56 },
    boss: {
      id: 'zw_hyperinflation',
      name: { zh: '本币失信', en: 'Flight from local money' },
      subtitle: { zh: '货币扩张与商品短缺', en: 'Money growth amid shortages' },
      targetStat: 'CT', baseFactor: 0, power: 44, targetP: 14, maxControlP: 24,
    },
    subturns: [
      {
        subturn: 1, yearLabel: '2000–2003', until: '2003',
        record: { zh: '2003 年通胀 599%', en: 'Inflation of 599% in 2003' },
        headline: { zh: '产出与税收', en: 'Output and taxes' },
        briefing: {
          zh: '2000 年起大批商业农场被征收，津巴布韦的农业与出口萎缩，税收随之吃紧。赤字印钞能暂时支撑开支，但货币增加得比商品快，价格就会上涨。要把有限的产出留给哪项政策？',
          en: 'From 2000 most commercial farms were seized; Zimbabwe’s harvests, exports and tax revenue shrank. Printing can sustain spending for a while, but prices rise if money grows faster than goods. Which policy is worth its cost in output?',
        },
        shock: { ms: 1, dlf: 2, piE: 4, slf: -1 },
        bossPowerIncrease: 0, spawnEnemyId: 'em_fiscal_deficit',
        spawnEnemyIds: ['em_fiscal_deficit', 'em_shadow_mint'],
        historicalHand: ['gl_deficit_print', 'gl_tax_bureau', 'gl_fiscal_austerity', 'gl_fx_intervene', 'gl_ela_window'],
        historicalEventCardIds: ['gl_deficit_print', 'gl_ela_window'],
        milestoneCardIds: ['gl_tax_bureau', 'gl_deficit_print'],
      },
      {
        subturn: 2, yearLabel: '2004–2006', until: '2006',
        record: { zh: '2006 年通胀 1,281%', en: 'Inflation of 1,281% in 2006' },
        headline: { zh: '央行补贴', en: 'Central bank subsidies' },
        briefing: {
          zh: '2004 年起，央行承担补贴和优惠贷款等本应列入政府预算的支出。新增货币推高通胀预期，人们转向外币。2006 年 8 月钞票去掉三个零，物价照涨。动用外储可以缓解抛售，却会消耗金融缓冲。',
          en: 'From 2004 central bank subsidies and cheap credit took on the role of budget spending. New money fed inflation expectations and demand for foreign cash. Three zeros came off the notes in August 2006; prices kept rising. Intervention slows selling but uses up reserves.',
        },
        shock: { ms: 2, piE: 9, md: -1, res: -4, dep: -4 },
        bossPowerIncrease: 17, spawnEnemyId: 'em_parallel_dollar',
        spawnEnemyIds: ['em_parallel_dollar', 'em_vulture_fund'],
        historicalHand: ['gl_capital_control', 'gl_fx_intervene', 'gl_rate_hike', 'gl_debt_restructure', 'intl_brazil_urv'],
        historicalEventCardIds: ['gl_capital_control', 'gl_rate_hike'],
        milestoneCardIds: ['intl_brazil_urv', 'gl_rate_hike'],
      },
      {
        subturn: 3, yearLabel: '2007', until: '2007',
        record: { zh: '2007 年通胀 66,212%', en: 'Inflation of 66,212% in 2007' },
        headline: { zh: '限价令', en: 'Prices cut by decree' },
        briefing: {
          zh: '2007 年 6 月 26 日，政府下令多数商品降价约一半，并逮捕不服从的店主和经理。官价低于进货成本，货架很快被抢空，厂商停止供货，交易转到黑市。管制压得住标价，压不住短缺。',
          en: 'On 26 June 2007 the government ordered most prices cut by about half and arrested shop owners and managers who refused. Official prices fell below cost, shelves emptied, suppliers stopped delivering and trade went underground. A decree can hold a label, not a shortage.',
        },
        shock: { ms: 2, md: -2, piE: 12, slf: -1 },
        bossPowerIncrease: 14, spawnEnemyId: 'em_shadow_mint',
        spawnEnemyIds: ['em_shadow_mint', 'em_panic_rumor'],
        historicalHand: ['gl_price_control', 'gl_reserve_pool', 'gl_fx_intervene', 'gl_debt_restructure', 'gl_ela_window'],
        historicalEventCardIds: ['gl_price_control'],
        milestoneCardIds: ['gl_price_control'],
      },
      {
        subturn: 4, yearLabel: '2008', until: '2008',
        record: { zh: '7 月官方年通胀 2.31 亿%', en: 'Official rate in July: 231 million %' },
        headline: { zh: '货币替代', en: 'Currency substitution' },
        briefing: {
          zh: '2008 年 7 月，官方公布的年通胀率达到 2.31 亿%。人们收到钱就急于花掉，商户转向外币报价。你能否减轻财政对发钞的依赖？本局借用德国地租马克模拟另一种稳定方案。',
          en: 'In July 2008 official annual inflation reached 231 million percent. Households rushed to spend and merchants quoted foreign prices. Can the budget rely less on new money? The Rentenmark offers a comparison.',
        },
        shock: { ms: 3, md: -3, piE: 25, slf: -2, rp: 6 },
        bossPowerIncrease: 13, spawnEnemyId: 'em_wage_price_spiral',
        spawnEnemyIds: ['em_wage_price_spiral', 'em_shadow_mint', 'em_credit_downgrade'],
        historicalHand: ['curse_black_fx', 'intl_germany_rentenmark', 'gl_price_control', 'gl_fiscal_austerity', 'intl_swiss_ela'],
        historicalEventCardIds: ['curse_black_fx', 'gl_price_control'],
        milestoneCardIds: ['intl_germany_rentenmark', 'intl_swiss_ela'],
      },
    ],
  }),
  2: scenario('zimbabwe', [75, 48, 29], {
    stage: 2,
    period: '2009–2019',
    title: { zh: '多币制与本币重启', en: 'Multiple currencies and the local dollar' },
    subtitle: { zh: '现金短缺与汇率分化', en: 'Cash shortages and exchange-rate gaps' },
    initialStats: { CT: 62, FS: 44, RO: 56 },
    boss: {
      id: 'zw_cash_shortage',
      name: { zh: '外币短缺', en: 'Foreign Cash Shortage' },
      subtitle: { zh: '存款与外币现金缺口', en: 'Deposits versus foreign cash' },
      targetStat: 'FS', baseFactor: 0, power: 42, targetP: 16, maxControlP: 26,
    },
    subturns: [
      {
        subturn: 1, yearLabel: '2009–2015', until: '2015',
        record: { zh: '2015 年物价下跌 2.4%', en: 'Prices fell 2.4% in 2015' },
        headline: { zh: '多种货币流通', en: 'A multicurrency economy' },
        briefing: {
          zh: '2009 年，津巴布韦正式允许多种货币流通。物价趋稳，央行却不能印出美元来满足提款。先建立准备金缓冲，再看银行能承受多大的现金需求。',
          en: 'Zimbabwe adopted multiple currencies in 2009. Prices stabilized, but the central bank could not print US dollars to meet withdrawals. Build reserves before testing how much cash banks can supply.',
        },
        shock: { piE: -6, slf: 1, res: -3, dep: -3, rp: -2 },
        bossPowerIncrease: 0, spawnEnemyId: 'em_bank_run_mob',
        spawnEnemyIds: ['em_bank_run_mob', 'em_flight_wave'],
        historicalHand: ['gl_price_control', 'gl_tax_bureau', 'gl_reserve_pool', 'gl_debt_restructure', 'gl_fx_intervene'],
        historicalEventCardIds: ['gl_tax_bureau'],
        milestoneCardIds: ['gl_reserve_pool'],
      },
      {
        subturn: 2, yearLabel: '2016–2018', until: '2018',
        record: { zh: '2018 年底通胀 42%', en: 'Inflation of 42% by late 2018' },
        headline: { zh: '债券钞票', en: 'Bond notes' },
        briefing: {
          zh: '2016 年，央行推出与美元名义等值的债券钞票。银行账户上的余额未必能换到等量美元，市场开始给现金标出不同价格。',
          en: 'The central bank issued bond notes at official parity with the US dollar in 2016. A bank balance did not guarantee the same amount in cash, and markets began quoting separate cash prices.',
        },
        shock: { ms: 2, piE: 6, res: -5, dep: -5, slf: -2, rp: 3 },
        bossPowerIncrease: 17, spawnEnemyId: 'em_parallel_dollar',
        spawnEnemyIds: ['em_parallel_dollar', 'em_contagion_core'],
        spawnEnemyRegimeIds: ['em_regime_dollar_squeeze'],
        historicalHand: ['curse_black_fx', 'gl_capital_control', 'gl_fiscal_austerity', 'intl_swiss_ela', 'intl_swiss_swap_line'],
        historicalEventCardIds: ['curse_black_fx', 'gl_capital_control'],
        milestoneCardIds: ['intl_swiss_ela', 'curse_black_fx'],
      },
      {
        subturn: 3, yearLabel: '2019', until: '2019',
        record: { zh: '2019 年底通胀 521%', en: 'Inflation of 521% by late 2019' },
        headline: { zh: '本币重启', en: 'The local dollar returns' },
        briefing: {
          zh: '2019 年 2 月，电子余额与债券钞票改以 RTGS 元计价。6 月，津巴布韦元成为境内唯一法偿货币。恢复发行权后，如何防止新一轮通胀侵蚀存款？',
          en: 'Zimbabwe redenominated electronic balances and bond notes in RTGS dollars in February 2019. In June the Zimbabwe dollar became sole legal tender. How can renewed issuance avoid eroding savings?',
        },
        shock: { rp: 4, slf: -1, md: -2, piE: 9 },
        bossPowerIncrease: 17, spawnEnemyId: 'em_speculative_attack',
        spawnEnemyIds: ['em_speculative_attack', 'em_vulture_fund', 'em_sovereign_debt'],
        historicalHand: ['gl_rate_hike', 'gl_fx_intervene', 'intl_brazil_urv', 'intl_sweden_securum', 'gl_debt_restructure'],
        historicalEventCardIds: ['gl_rate_hike'],
        milestoneCardIds: ['intl_brazil_urv', 'intl_sweden_securum'],
      },
    ],
  }),
};

