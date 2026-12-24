import type { CardId } from '../engine/types';

export const CARD_CANVAS_SIZE = {
  width: 512,
  height: 768,
} as const;

/**
 * 64 verified offline archival oil-painting WebP paths (63 unique arts across all 62 catalog cards + 1 player token,
 * plus 1 preserved landscape archival illustration for Germany/Zimbabwe country select and subturn briefings).
 */
export const ART_ASSET_PATHS = {
  // Global (16)
  fiscal_monetization: './assets/art/art_fiscal_monetization.webp',
  rate_hike: './assets/art/art_rate_hike.webp',
  fiscal_austerity: './assets/art/art_fiscal_austerity.webp',
  fx_intervene: './assets/art/art_fx_intervene.webp',
  price_control: './assets/art/art_price_control.webp',
  reserve_vault: './assets/art/art_reserve_vault.webp',
  gl_ela_window: './assets/art/art_gl_ela_window.webp',
  gl_tax_bureau: './assets/art/art_gl_tax_bureau.webp',
  gl_capital_control: './assets/art/art_gl_capital_control.webp',
  gl_debt_restructure: './assets/art/art_gl_debt_restructure.webp',
  gl_policy_committee: './assets/art/art_gl_policy_committee.webp',
  gl_clearing_house: './assets/art/art_gl_clearing_house.webp',
  gl_forward_guidance: './assets/art/art_gl_forward_guidance.webp',
  gl_reserve_release: './assets/art/art_gl_reserve_release.webp',
  gl_emergency_decree: './assets/art/art_gl_emergency_decree.webp',
  gl_zero_deficit_anchor: './assets/art/art_gl_zero_deficit_anchor.webp',

  // Argentina Stage 1 (6)
  bcra_nationalize: './assets/art/art_bcra_nationalize.webp',
  ar1_rodrigazo_adjust: './assets/art/art_ar1_rodrigazo_adjust.webp',
  austral_plan: './assets/art/art_austral_plan.webp',
  ar1_price_commission: './assets/art/art_ar1_price_commission.webp',
  plan_bonex: './assets/art/art_plan_bonex.webp',
  ar1_indep_charter_draft: './assets/art/art_ar1_indep_charter_draft.webp',

  // Argentina Stage 2 (6 + 1 token)
  currency_board_1991: './assets/art/art_currency_board_1991.webp',
  imf_bailout: './assets/art/art_imf_bailout.webp',
  patacones: './assets/art/art_patacones.webp',
  corralito_2001: './assets/art/art_corralito_2001.webp',
  sovereign_default: './assets/art/art_sovereign_default.webp',
  pesification: './assets/art/art_pesification.webp',
  ar2_corralito_gate: './assets/art/art_ar2_corralito_gate.webp',

  // Cross-Country Comparators (9)
  intl_chile_float: './assets/art/art_intl_chile_float.webp',
  intl_chile_copper_fund: './assets/art/art_intl_chile_copper_fund.webp',
  intl_sweden_securum: './assets/art/art_intl_sweden_securum.webp',
  intl_brazil_urv: './assets/art/art_intl_brazil_urv.webp',
  intl_germany_rentenmark: './assets/art/art_intl_germany_rentenmark.webp',
  intl_germany_kfw: './assets/art/art_intl_germany_kfw.webp',
  intl_germany_dm_reform: './assets/art/art_intl_germany_dm_reform.webp',
  intl_swiss_ela: './assets/art/art_intl_swiss_ela.webp',
  intl_swiss_swap_line: './assets/art/art_intl_swiss_swap_line.webp',

  // Enemy Minions (18 main + 2 spawned tokens = 20)
  em_fiscal_deficit: './assets/art/art_em_fiscal_deficit.webp',
  em_wage_price_spiral: './assets/art/art_em_wage_price_spiral.webp',
  em_parallel_dollar: './assets/art/art_em_parallel_dollar.webp',
  em_sovereign_debt: './assets/art/art_em_sovereign_debt.webp',
  enemy_bank_run: './assets/art/art_enemy_bank_run.webp',
  em_speculative_attack: './assets/art/art_em_speculative_attack.webp',
  em_flight_wave: './assets/art/art_em_flight_wave.webp',
  em_credit_downgrade: './assets/art/art_em_credit_downgrade.webp',
  em_panic_rumor: './assets/art/art_em_panic_rumor.webp',
  em_vulture_fund: './assets/art/art_em_vulture_fund.webp',
  em_contagion_core: './assets/art/art_em_contagion_core.webp',
  em_shadow_mint: './assets/art/art_em_shadow_mint.webp',
  em_panic_selloff: './assets/art/art_em_panic_selloff.webp',
  em_rogue_scrip: './assets/art/art_em_rogue_scrip.webp',
  em_supply_bottleneck: './assets/art/art_em_supply_bottleneck.webp',
  em_capital_strike: './assets/art/art_em_capital_strike.webp',
  em_margin_call: './assets/art/art_em_margin_call.webp',
  em_policy_gridlock: './assets/art/art_em_policy_gridlock.webp',
  em_credit_crunch: './assets/art/art_em_credit_crunch.webp',
  em_debt_spiral_core: './assets/art/art_em_debt_spiral_core.webp',

  // Enemy Ongoing Regimes (2)
  em_regime_stagflation: './assets/art/art_em_regime_stagflation.webp',
  em_regime_dollar_squeeze: './assets/art/art_em_regime_dollar_squeeze.webp',

  // Preserved Landscape Archival Illustration (Germany/Zimbabwe country select & subturn briefings)
  enemy_hyperinflation: './assets/art/art_enemy_hyperinflation.webp',

  // Curses (3)
  curse_patacon: './assets/art/art_curse_patacon.webp',
  curse_black_fx: './assets/art/art_curse_black_fx.webp',
  curse_trinity: './assets/art/art_curse_trinity.webp',
} as const;

export type ArtAssetKey = keyof typeof ART_ASSET_PATHS;

/**
 * Exhaustive 1-to-1 bijection from every CatalogCardId (62) + TokenCardId (1)
 * to its own unique offline archival oil-painting WebP (0 duplicates).
 */
export const CARD_ART_MAP: Record<CardId, string> = {
  // Global (16)
  gl_deficit_print: ART_ASSET_PATHS.fiscal_monetization,
  gl_rate_hike: ART_ASSET_PATHS.rate_hike,
  gl_fiscal_austerity: ART_ASSET_PATHS.fiscal_austerity,
  gl_fx_intervene: ART_ASSET_PATHS.fx_intervene,
  gl_price_control: ART_ASSET_PATHS.price_control,
  gl_reserve_pool: ART_ASSET_PATHS.reserve_vault,
  gl_ela_window: ART_ASSET_PATHS.gl_ela_window,
  gl_tax_bureau: ART_ASSET_PATHS.gl_tax_bureau,
  gl_capital_control: ART_ASSET_PATHS.gl_capital_control,
  gl_debt_restructure: ART_ASSET_PATHS.gl_debt_restructure,
  gl_policy_committee: ART_ASSET_PATHS.gl_policy_committee,
  gl_clearing_house: ART_ASSET_PATHS.gl_clearing_house,
  gl_forward_guidance: ART_ASSET_PATHS.gl_forward_guidance,
  gl_reserve_release: ART_ASSET_PATHS.gl_reserve_release,
  gl_emergency_decree: ART_ASSET_PATHS.gl_emergency_decree,
  gl_zero_deficit_anchor: ART_ASSET_PATHS.gl_zero_deficit_anchor,

  // Argentina Stage 1 (6)
  ar1_bcra_nationalize: ART_ASSET_PATHS.bcra_nationalize,
  ar1_rodrigazo_adjust: ART_ASSET_PATHS.ar1_rodrigazo_adjust,
  ar1_austral_plan: ART_ASSET_PATHS.austral_plan,
  ar1_price_commission: ART_ASSET_PATHS.ar1_price_commission,
  ar1_plan_bonex: ART_ASSET_PATHS.plan_bonex,
  ar1_indep_charter_draft: ART_ASSET_PATHS.ar1_indep_charter_draft,

  // Argentina Stage 2 (6 + 1 token)
  ar2_currency_board: ART_ASSET_PATHS.currency_board_1991,
  ar2_imf_blindaje: ART_ASSET_PATHS.imf_bailout,
  ar2_patacones: ART_ASSET_PATHS.patacones,
  ar2_corralito: ART_ASSET_PATHS.corralito_2001,
  ar2_sovereign_default: ART_ASSET_PATHS.sovereign_default,
  ar2_pesification_shock: ART_ASSET_PATHS.pesification,
  ar2_corralito_gate: ART_ASSET_PATHS.ar2_corralito_gate,

  // Cross-Country Comparators (9)
  intl_chile_float: ART_ASSET_PATHS.intl_chile_float,
  intl_chile_copper_fund: ART_ASSET_PATHS.intl_chile_copper_fund,
  intl_sweden_securum: ART_ASSET_PATHS.intl_sweden_securum,
  intl_brazil_urv: ART_ASSET_PATHS.intl_brazil_urv,
  intl_germany_rentenmark: ART_ASSET_PATHS.intl_germany_rentenmark,
  intl_germany_kfw: ART_ASSET_PATHS.intl_germany_kfw,
  intl_germany_dm_reform: ART_ASSET_PATHS.intl_germany_dm_reform,
  intl_swiss_ela: ART_ASSET_PATHS.intl_swiss_ela,
  intl_swiss_swap_line: ART_ASSET_PATHS.intl_swiss_swap_line,

  // Enemy Minions (18 main + 2 spawned tokens = 20)
  em_fiscal_deficit: ART_ASSET_PATHS.em_fiscal_deficit,
  em_wage_price_spiral: ART_ASSET_PATHS.em_wage_price_spiral,
  em_parallel_dollar: ART_ASSET_PATHS.em_parallel_dollar,
  em_sovereign_debt: ART_ASSET_PATHS.em_sovereign_debt,
  em_bank_run_mob: ART_ASSET_PATHS.enemy_bank_run,
  em_speculative_attack: ART_ASSET_PATHS.em_speculative_attack,
  em_flight_wave: ART_ASSET_PATHS.em_flight_wave,
  em_credit_downgrade: ART_ASSET_PATHS.em_credit_downgrade,
  em_panic_rumor: ART_ASSET_PATHS.em_panic_rumor,
  em_vulture_fund: ART_ASSET_PATHS.em_vulture_fund,
  em_contagion_core: ART_ASSET_PATHS.em_contagion_core,
  em_shadow_mint: ART_ASSET_PATHS.em_shadow_mint,
  em_panic_selloff: ART_ASSET_PATHS.em_panic_selloff,
  em_rogue_scrip: ART_ASSET_PATHS.em_rogue_scrip,
  em_supply_bottleneck: ART_ASSET_PATHS.em_supply_bottleneck,
  em_capital_strike: ART_ASSET_PATHS.em_capital_strike,
  em_margin_call: ART_ASSET_PATHS.em_margin_call,
  em_policy_gridlock: ART_ASSET_PATHS.em_policy_gridlock,
  em_credit_crunch: ART_ASSET_PATHS.em_credit_crunch,
  em_debt_spiral_core: ART_ASSET_PATHS.em_debt_spiral_core,

  // Enemy Regimes (2)
  em_regime_stagflation: ART_ASSET_PATHS.em_regime_stagflation,
  em_regime_dollar_squeeze: ART_ASSET_PATHS.em_regime_dollar_squeeze,

  // Curses (3)
  curse_patacon: ART_ASSET_PATHS.curse_patacon,
  curse_black_fx: ART_ASSET_PATHS.curse_black_fx,
  curse_capital_flight: ART_ASSET_PATHS.curse_trinity,
};

export function getCardArtPath(cardId: CardId): string {
  return CARD_ART_MAP[cardId] ?? ART_ASSET_PATHS.currency_board_1991;
}

export const ALL_PRELOAD_ART_PATHS: readonly string[] = [
  ...Object.values(ART_ASSET_PATHS),
];
