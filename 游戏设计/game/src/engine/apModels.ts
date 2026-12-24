import type {
  APChartId,
  APPreviewProjection,
  ChartSocialImpact,
  GameState,
} from './types';
import { isLastTurn } from './reducer';

function analyzeMoneyMarket(
  state: GameState,
  preview?: APPreviewProjection | null,
): ChartSocialImpact {
  const m = preview ? preview.after : state.macro;
  const stats = preview ? preview.projectedStats : state.stats;
  const d = preview?.deltas;
  const prefixZh = preview ? '预计：' : '';
  const prefixEn = preview ? 'Projected: ' : '';

  if (state.mode === 'historical' && state.country === 'germany' && state.stage === 2) {
    return {
      titleZh: '官方标价与实际供应',
      titleEn: 'Posted Prices and Supply',
      summaryZh: `${prefixZh}模拟标价涨幅 ${m.inflationPct.toFixed(1)}%，实体产出为 ${stats.RO}。限价会掩盖部分通胀压力并转为商品短缺。`,
      summaryEn: `${prefixEn}Posted prices rise ${m.inflationPct.toFixed(1)}% with output at ${stats.RO}. Price controls convert inflation pressure into shortages.`,
      tone: stats.RO <= 25 ? 'danger' : 'warn',
    };
  }
  if (m.hyperinflationAlert || m.inflationPct >= 100 || stats.CT <= 15) {
    return {
      titleZh: '物价失控与货币替代',
      titleEn: 'Runaway Prices & Substitution',
      summaryZh: `${prefixZh}年通胀率升至 ${m.inflationPct.toFixed(1)}%，本币购买力迅速贬值，商户频繁调价，居民普遍转向外币保值。`,
      summaryEn: `${prefixEn}Annual CPI reaches ${m.inflationPct.toFixed(1)}%, rapidly eroding purchasing power as merchants reprice frequently and households shift to foreign currency.`,
      tone: 'danger',
    };
  }

  if (d && d.msShift >= 1.5 && m.inflationPct >= 20) {
    return {
      titleZh: '货币扩张与生活成本',
      titleEn: 'Money Expansion & Living Costs',
      summaryZh: `${prefixZh}货币供给右移推升通胀预期至 ${m.expectedInflation.toFixed(1)}%，短期流动性增加但将较快传导至日用品与房租。`,
      summaryEn: `${prefixEn}Rightward Money Supply expansion lifts expected inflation to ${m.expectedInflation.toFixed(1)}%, feeding into living costs and eroding household savings.`,
      tone: 'danger',
    };
  }

  if (m.moneyMarketRate >= 45 || (d && d.msShift <= -1.5 && stats.RO <= 30)) {
    return {
      titleZh: '利率上升与信贷收缩',
      titleEn: 'High Rates & Tight Credit',
      summaryZh: `${prefixZh}名义利率升至 ${m.moneyMarketRate.toFixed(1)}%，市场流动性明显收紧，企业周转融资与家庭借贷成本上升。`,
      summaryEn: `${prefixEn}Nominal rates climb to ${m.moneyMarketRate.toFixed(1)}%, tightening liquidity and raising borrowing costs for firms and households.`,
      tone: 'warn',
    };
  }

  if (d && (d.expectedInflation <= -5 || d.msShift <= -1) && m.inflationPct < 45) {
    return {
      titleZh: '货币紧缩与预期企稳',
      titleEn: 'Tightening & Anchored Expectations',
      summaryZh: `${prefixZh}通胀预期回落至 ${m.expectedInflation.toFixed(1)}%。信贷虽趋紧，但零售价格趋于稳定，居民消费预期改善。`,
      summaryEn: `${prefixEn}Expected inflation eases to ${m.expectedInflation.toFixed(1)}%. Despite tighter credit, retail prices stabilize and household budgets become predictable.`,
      tone: 'positive',
    };
  }

  if (m.inflationPct >= 20) {
    return {
      titleZh: '高通胀与实际工资下降',
      titleEn: 'High Inflation & Wage Erosion',
      summaryZh: `${prefixZh}年通胀率达 ${m.inflationPct.toFixed(1)}%，名义利率 ${m.moneyMarketRate.toFixed(1)}%，基本生活支出增速高于工资调整速度。`,
      summaryEn: `${prefixEn}With CPI at ${m.inflationPct.toFixed(1)}% and nominal rates at ${m.moneyMarketRate.toFixed(1)}%, living costs outpace wages and push savings into foreign currency.`,
      tone: 'warn',
    };
  }

  return {
    titleZh: '物价与利率平稳',
    titleEn: 'Stable Prices & Rates',
    summaryZh: `${prefixZh}年通胀率为 ${m.inflationPct.toFixed(1)}%，名义利率 ${m.moneyMarketRate.toFixed(1)}%，商品定价稳定，居民可正常储蓄与消费。`,
    summaryEn: `${prefixEn}CPI at ${m.inflationPct.toFixed(1)}% and nominal rates at ${m.moneyMarketRate.toFixed(1)}% keep retail prices predictable for household saving and spending.`,
    tone: m.inflationPct <= 10 ? 'positive' : 'calm',
  };
}

function analyzeInflationGdp(
  state: GameState,
  preview?: APPreviewProjection | null,
): ChartSocialImpact {
  const m = preview ? preview.after : state.macro;
  const stats = preview ? preview.projectedStats : state.stats;
  const prefixZh = preview ? '预计：' : '';
  const prefixEn = preview ? 'Projected: ' : '';

  if (state.mode === 'historical' && state.country === 'germany' && state.stage === 2) return analyzeMoneyMarket(state, preview);
  if ((m.inflationPct >= 50 || m.hyperinflationAlert) && m.gdpGrowthPct <= -3) {
    return {
      titleZh: '滞胀与就业承压',
      titleEn: 'Stagflation & Job Losses',
      summaryZh: `${prefixZh}通胀升至 ${m.inflationPct.toFixed(1)}% 且实际 GDP 萎缩 ${m.gdpGrowthPct.toFixed(1)}%，企业减产裁员与生活成本上升并存。`,
      summaryEn: `${prefixEn}CPI reaches ${m.inflationPct.toFixed(1)}% while real GDP contracts ${m.gdpGrowthPct.toFixed(1)}%, combining layoffs with rising living costs.`,
      tone: 'danger',
    };
  }

  if (m.gdpGrowthPct <= -5 || stats.RO <= 20) {
    return {
      titleZh: '产出萎缩与失业上升',
      titleEn: 'Output Contraction & Unemployment',
      summaryZh: `${prefixZh}实际 GDP 增速降至 ${m.gdpGrowthPct.toFixed(1)}%（实体产出 ${stats.RO}），中小企业收缩经营，就业与税收同步下降。`,
      summaryEn: `${prefixEn}Real GDP falls to ${m.gdpGrowthPct.toFixed(1)}% (RO ${stats.RO}), shrinking business activity, employment, and public revenue.`,
      tone: 'danger',
    };
  }

  if (m.inflationPct >= 100 || m.hyperinflationAlert) {
    return {
      titleZh: '高通胀与计价替代',
      titleEn: 'Hyperinflation & Dollar Pricing',
      summaryZh: `${prefixZh}年通胀率升至 ${m.inflationPct.toFixed(1)}%，显著快于工资调整，部分交易转向实物储备或外币计价。`,
      summaryEn: `${prefixEn}At ${m.inflationPct.toFixed(1)}% inflation, wages lag far behind prices and commerce increasingly shifts to goods hoarding or foreign-currency pricing.`,
      tone: 'danger',
    };
  }

  if (m.gdpGrowthPct < 0) {
    return {
      titleZh: '紧缩调整与需求放缓',
      titleEn: 'Contraction & Slower Demand',
      summaryZh: `${prefixZh}实际 GDP 增速 ${m.gdpGrowthPct.toFixed(1)}%，通胀率 ${m.inflationPct.toFixed(1)}%。紧缩政策压低总需求，短期产出与工时承压。`,
      summaryEn: `${prefixEn}Real GDP stands at ${m.gdpGrowthPct.toFixed(1)}% with CPI at ${m.inflationPct.toFixed(1)}%, reflecting the short-run output cost of tightening.`,
      tone: 'warn',
    };
  }

  if (m.inflationPct <= 12 && m.gdpGrowthPct >= 0) {
    return {
      titleZh: '物价与产出企稳',
      titleEn: 'Stable Prices & Output',
      summaryZh: `${prefixZh}年通胀率回落至 ${m.inflationPct.toFixed(1)}%，实际 GDP 增长 +${m.gdpGrowthPct.toFixed(1)}%，企业生产与居民实际收入逐步恢复。`,
      summaryEn: `${prefixEn}CPI settles at ${m.inflationPct.toFixed(1)}% alongside +${m.gdpGrowthPct.toFixed(1)}% real GDP growth, supporting hiring and real wages.`,
      tone: 'positive',
    };
  }

  return {
    titleZh: '通胀与增长权衡',
    titleEn: 'Inflation & Growth Trade-Off',
    summaryZh: `${prefixZh}实际 GDP 增速 ${m.gdpGrowthPct >= 0 ? '+' : ''}${m.gdpGrowthPct.toFixed(1)}%，但 ${m.inflationPct.toFixed(1)}% 的通胀仍推高生活成本并抑制长期投资。`,
    summaryEn: `${prefixEn}Real GDP grows ${m.gdpGrowthPct >= 0 ? '+' : ''}${m.gdpGrowthPct.toFixed(1)}%, yet ${m.inflationPct.toFixed(1)}% inflation erodes real wages and deters long-term investment.`,
    tone: 'calm',
  };
}

function analyzeTAccount(
  state: GameState,
  preview?: APPreviewProjection | null,
): ChartSocialImpact {
  const m = preview ? preview.after : state.macro;
  const t = m.tAccount;
  const stats = preview ? preview.projectedStats : state.stats;
  const d = preview?.deltas;
  const prefixZh = preview ? '预计：' : '';
  const prefixEn = preview ? 'Projected: ' : '';

  if (state.mode === 'historical' && state.country === 'zimbabwe' && state.stage === 2 && !isLastTurn(state)) {
    return {
      titleZh: '外币现金与银行存款',
      titleEn: 'Foreign Cash & Deposits',
      summaryZh: `${prefixZh}准备金 ${t.reserves.toFixed(1)}（覆盖率 ${m.reserveRatioPct.toFixed(1)}%）。银行可记入存款余额，但无法自行印制美元应付集中提现。`,
      summaryEn: `${prefixEn}Reserves stand at ${t.reserves.toFixed(1)} (${m.reserveRatioPct.toFixed(1)}% coverage). Banks can record deposits but cannot print US dollars to meet cash runs.`,
      tone: m.reserveRatioPct < 10 ? 'danger' : 'warn',
    };
  }
  if (t.depositsFrozen) {
    return {
      titleZh: '存款冻结与支付受阻',
      titleEn: 'Deposit Freeze & Payment Friction',
      summaryZh: `${prefixZh}活期存款已实施行政冻结，储户提现受到限额约束，现金支付与日常消费活动明显受阻。`,
      summaryEn: `${prefixEn}Demand deposits are administratively frozen under withdrawal caps, severely restricting cash payments and everyday spending.`,
      tone: 'danger',
    };
  }

  if (t.reserves < 10 || m.reserveRatioPct < 6 || stats.FS <= 20) {
    return {
      titleZh: '准备金不足与挤兑风险',
      titleEn: 'Low Reserves & Bank-Run Risk',
      summaryZh: `${prefixZh}银行准备金降至 ${t.reserves.toFixed(0)}（覆盖率 ${m.reserveRatioPct.toFixed(1)}%），柜台现金承压，集中提现可能引发支付中断。`,
      summaryEn: `${prefixEn}Bank reserves fall to ${t.reserves.toFixed(0)} (${m.reserveRatioPct.toFixed(1)}% coverage), leaving vaults vulnerable to concentrated withdrawals and clearing disruptions.`,
      tone: 'danger',
    };
  }

  if (d && d.badAssets <= -6) {
    return {
      titleZh: '不良资产剥离与信用修复',
      titleEn: 'Bad-Asset Reduction & Credit Recovery',
      summaryZh: `${prefixZh}不良资产降至 ${t.badAssets.toFixed(0)}，准备金升至 ${t.reserves.toFixed(0)}，银行资产质量改善，信贷与储户信心逐步恢复。`,
      summaryEn: `${prefixEn}Bad assets drop to ${t.badAssets.toFixed(0)} while reserves rise to ${t.reserves.toFixed(0)}, improving bank solvency, depositor confidence, and lending.`,
      tone: 'positive',
    };
  }

  if (t.badAssets >= 15) {
    return {
      titleZh: '不良资产积压与惜贷',
      titleEn: 'Bad Assets & Credit Contraction',
      summaryZh: `${prefixZh}不良资产升至 ${t.badAssets.toFixed(0)}，侵蚀银行资本，机构收紧企业授信，中小厂商周转资金趋紧。`,
      summaryEn: `${prefixEn}Bad assets rising to ${t.badAssets.toFixed(0)} impair bank capital, prompting lenders to restrict credit lines for businesses.`,
      tone: 'warn',
    };
  }

  if (d && d.reserves >= 8) {
    return {
      titleZh: '准备金回补与兑付稳定',
      titleEn: 'Higher Reserves & Cash Availability',
      summaryZh: `${prefixZh}银行准备金增至 ${t.reserves.toFixed(0)}（覆盖率 ${m.reserveRatioPct.toFixed(1)}%），可满足集中提现需求，缓解挤兑预期。`,
      summaryEn: `${prefixEn}Reserves rise to ${t.reserves.toFixed(0)} (${m.reserveRatioPct.toFixed(1)}% coverage), ensuring cash availability and easing withdrawal concerns.`,
      tone: 'positive',
    };
  }

  if (t.centralBankLoans >= 16) {
    return {
      titleZh: '央行流动性支持',
      titleEn: 'Central Bank Liquidity Support',
      summaryZh: `${prefixZh}商业银行向央行借款升至 ${t.centralBankLoans.toFixed(0)}，暂时维持了兑付能力，但仍需关注信用与汇率压力。`,
      summaryEn: `${prefixEn}Central bank lending reaches ${t.centralBankLoans.toFixed(0)}, keeping withdrawals open while markets monitor solvency and exchange stability.`,
      tone: 'warn',
    };
  }

  return {
    titleZh: '银行业账面稳健',
    titleEn: 'Sound Bank Balance Sheet',
    summaryZh: `${prefixZh}准备金 ${t.reserves.toFixed(0)}、不良资产 ${t.badAssets.toFixed(0)}（覆盖率 ${m.reserveRatioPct.toFixed(1)}%），存贷款与支付清算正常运转。`,
    summaryEn: `${prefixEn}Reserves (${t.reserves.toFixed(0)}) and bad assets (${t.badAssets.toFixed(0)}) maintain a ${m.reserveRatioPct.toFixed(1)}% buffer for normal withdrawals and lending.`,
    tone: m.reserveRatioPct >= 12 ? 'positive' : 'calm',
  };
}

function analyzeFisherAndLF(
  state: GameState,
  preview?: APPreviewProjection | null,
  focus: 'fisher_lf' | 'loanable_funds' | 'fisher' = 'fisher_lf',
): ChartSocialImpact {
  const m = preview ? preview.after : state.macro;
  const d = preview?.deltas;
  const divergence = Math.abs(m.realRate - m.exactRealRate);
  const prefixZh = preview ? '预计：' : '';
  const prefixEn = preview ? 'Projected: ' : '';

  if (
    focus !== 'fisher' &&
    (m.riskPremium >= 12 || m.loanableFundsRealRate >= 14 || (d && d.slfShift <= -2))
  ) {
    return {
      titleZh: '风险溢价高企与融资受限',
      titleEn: 'High Risk Premium & Credit Squeeze',
      summaryZh: `${prefixZh}风险溢价升至 ${m.riskPremium.toFixed(1)}%、实际借贷利率达 ${m.loanableFundsRealRate.toFixed(1)}%，资金外流导致企业难以获得投资贷款。`,
      summaryEn: `${prefixEn}Risk premium (${m.riskPremium.toFixed(1)}%) pushes real borrowing rates to ${m.loanableFundsRealRate.toFixed(1)}%, curbing business credit and investment.`,
      tone: 'danger',
    };
  }

  if (m.exactRealRate <= -8 || m.realRate <= -10) {
    return {
      titleZh: '负实际利率与储蓄外流',
      titleEn: 'Negative Real Rates & Savings Outflow',
      summaryZh: `${prefixZh}精确实际利率降至 ${m.exactRealRate.toFixed(1)}%（预期通胀 ${m.expectedInflation.toFixed(1)}%），本币存款持续贬值，储蓄倾向外币或实物。`,
      summaryEn: `${prefixEn}Exact real rate falls to ${m.exactRealRate.toFixed(1)}% (expected inflation ${m.expectedInflation.toFixed(1)}%), causing domestic deposits to lose value and flow into foreign currency or goods.`,
      tone: 'danger',
    };
  }

  if (divergence >= 3.0) {
    return {
      titleZh: '高通胀下的费雪偏差',
      titleEn: 'Fisher Divergence Under High Inflation',
      summaryZh: `${prefixZh}线性与精确费雪利率相差 ${divergence.toFixed(1)} 个百分点，物价剧烈波动使中长期贷款定价困难。`,
      summaryEn: `${prefixEn}A ${divergence.toFixed(1)}pp gap between linear and exact Fisher rates shows price distortion making multi-year loans difficult to price.`,
      tone: 'warn',
    };
  }

  if (d && (d.dlfShift <= -1.5 || d.riskPremium <= -2 || d.slfShift >= 1)) {
    return {
      titleZh: '财政减压与民间信贷改善',
      titleEn: 'Lower Public Borrowing & Private Credit',
      summaryZh: `${prefixZh}可贷资金实际利率降至 ${m.loanableFundsRealRate.toFixed(1)}%、风险溢价 ${m.riskPremium.toFixed(1)}%，政府借贷减少，企业融资空间扩大。`,
      summaryEn: `${prefixEn}Loanable-funds real rate eases to ${m.loanableFundsRealRate.toFixed(1)}% with risk premium at ${m.riskPremium.toFixed(1)}%, freeing savings for private investment.`,
      tone: 'positive',
    };
  }

  if (m.exactRealRate >= 0 && m.exactRealRate <= 8 && m.loanableFundsRealRate <= 9.5) {
    return {
      titleZh: '正实际利率与储蓄稳定',
      titleEn: 'Positive Real Rates & Stable Savings',
      summaryZh: `${prefixZh}精确实际利率 ${m.exactRealRate.toFixed(1)}%、可贷资金利率 ${m.loanableFundsRealRate.toFixed(1)}%，本币储蓄保值且企业融资成本可控。`,
      summaryEn: `${prefixEn}With exact real rates at ${m.exactRealRate.toFixed(1)}% and loanable-funds rates at ${m.loanableFundsRealRate.toFixed(1)}%, deposits keep real value while firms can afford loans.`,
      tone: 'positive',
    };
  }

  return {
    titleZh: '利率偏高与投资观望',
    titleEn: 'Elevated Rates & Cautious Investment',
    summaryZh: `${prefixZh}可贷资金利率 ${m.loanableFundsRealRate.toFixed(1)}%、精确实际利率 ${m.exactRealRate.toFixed(1)}%，企业倾向推迟扩张，储蓄偏向短期。`,
    summaryEn: `${prefixEn}Loanable-funds rate (${m.loanableFundsRealRate.toFixed(1)}%) and exact real rate (${m.exactRealRate.toFixed(1)}%) keep firms cautious and savers short-term.`,
    tone: m.exactRealRate < 0 || m.loanableFundsRealRate >= 10 ? 'warn' : 'calm',
  };
}

/**
 * Translates each of the 4 AP Macroeconomics Unit 4 charts' current and previewed
 * numeric shifts into concrete real-world social impact.
 */
export function getChartSocialImpact(
  tab: APChartId,
  state: GameState,
  preview?: APPreviewProjection | null,
): ChartSocialImpact {
  switch (tab) {
    case 'macro_dual':
    case 'money_market':
      return analyzeMoneyMarket(state, preview);
    case 'inflation_gdp':
      return analyzeInflationGdp(state, preview);
    case 't_account':
      return analyzeTAccount(state, preview);
    case 'fisher_lf':
      return analyzeFisherAndLF(state, preview, 'fisher_lf');
    case 'loanable_funds':
      return analyzeFisherAndLF(state, preview, 'loanable_funds');
    case 'fisher':
      return analyzeFisherAndLF(state, preview, 'fisher');
  }
}
