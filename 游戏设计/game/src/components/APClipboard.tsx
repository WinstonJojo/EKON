import './battleHud.css';
import './held.css';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  X, Link2, Activity, TrendingUp, Landmark, Scale,
  AlertTriangle,
  Lock,
  ChevronRight,
  ChevronLeft,
  Pin,
} from 'lucide-react';
import type {
  APChartId,
  APChartTab,
  APPreviewProjection,
  CardFrameType,
  CardId,
  ChartSocialImpact,
  GameState,
  LanguageMode,
} from '../engine/types';
import { getChartSocialImpact } from '../data/apSocialImpact';
import { audioDirector } from '../audio/AudioDirector';
import { OdometerNumber } from './OdometerNumber';

import { getStageConfig, isRandomMode } from '../engine/argentinaCampaign';

export type ClipboardTab = APChartTab;
export type MacroDualFocus = 'money_market' | 'inflation';

export interface LinkedCardMeta {
  cardId: CardId;
  nameZh: string;
  nameEn: string;
  typeLabelZh: string;
  typeLabelEn: string;
  frameType: CardFrameType;
  apChartTab: APChartTab;
  apConceptTagZh?: string;
  apConceptTagEn?: string;
}

/**
 * Resolves the exact affected AP tab and sub-focus chart for any hovered or played card
 * so the compact AP board always spotlights the directly impacted model on one zero-scroll page.
 */
export function resolveAffectedChartTarget(
  apPreview: APPreviewProjection | null | undefined,
  fallbackTab: APChartTab = 'macro_dual',
): { tab: APChartTab; macroFocus: MacroDualFocus } {
  if (!apPreview) {
    return { tab: fallbackTab, macroFocus: 'money_market' };
  }
  const d = apPreview.deltas;
  const hasMoneyMarketShift =
    Math.abs(d.msShift) >= 0.45 ||
    Math.abs(d.mdShift) >= 0.45 ||
    Math.abs(d.moneyMarketRate) >= 1.4;
  const hasTAccountShift =
    d.depositsFrozenAfter ||
    Math.abs(d.reserves) >= 5 ||
    Math.abs(d.badAssets) >= 5 ||
    Math.abs(d.deposits) >= 6 ||
    Math.abs(d.centralBankLoans) >= 5;
  const hasLFShift =
    Math.abs(d.slfShift) >= 0.45 ||
    Math.abs(d.dlfShift) >= 0.45 ||
    Math.abs(d.riskPremium) >= 2.5 ||
    Math.abs(d.loanableFundsRealRate) >= 1.5;
  const hasInflationShift =
    Math.abs(d.inflationPct) >= 1.5 || Math.abs(d.expectedInflation) >= 0.5;

  // Respect engine's primary recommended tab when its corresponding deltas are active
  if (apPreview.recommendedTab === 't_account' && hasTAccountShift) {
    return { tab: 't_account', macroFocus: 'money_market' };
  }
  if (apPreview.recommendedTab === 'fisher_lf' && hasLFShift) {
    return { tab: 'fisher_lf', macroFocus: 'money_market' };
  }
  if (apPreview.recommendedTab === 'macro_dual') {
    if (hasMoneyMarketShift) {
      return { tab: 'macro_dual', macroFocus: 'money_market' };
    }
    if (hasInflationShift) {
      return { tab: 'macro_dual', macroFocus: 'inflation' };
    }
  }

  // Fallback by strongest active delta
  if (hasTAccountShift) return { tab: 't_account', macroFocus: 'money_market' };
  if (hasMoneyMarketShift) return { tab: 'macro_dual', macroFocus: 'money_market' };
  if (hasLFShift) return { tab: 'fisher_lf', macroFocus: 'money_market' };
  if (hasInflationShift) return { tab: 'macro_dual', macroFocus: 'inflation' };

  return { tab: apPreview.recommendedTab ?? fallbackTab, macroFocus: 'money_market' };
}

export interface APClipboardProps {
  state: GameState;
  lang: LanguageMode;
  activeTab: ClipboardTab;
  macroFocus?: MacroDualFocus;
  collapsed?: boolean;
  /** Temporarily hides both the board and the right-edge pull tab (e.g. while targeting or undoing) */
  hidden?: boolean;
  pinnedByUser?: boolean;
  apPreview?: APPreviewProjection | null;
  linkedCard?: LinkedCardMeta | null;
  /** Unique card-instance/commit key so pen-write animation & SFX fire cleanly once per new card */
  linkedCardKey?: string | null;
  pairedWithCard?: boolean;
  commitFlashNonce?: number;
  lastCommitSummary?: string | null;
  onToggleCollapse?: () => void;
  onClose?: () => void;
  onTabChange: (tab: ClipboardTab) => void;
  onMacroFocusChange?: (focus: MacroDualFocus) => void;
  onBoardPointerEnter?: () => void;
  onBoardPointerLeave?: () => void;
  historicalRef?: number[];
}

const FRAME_BADGE_CLASS: Record<CardFrameType, string> = {
  policy: 'bg-[#7D1914] text-[#F7F1E5] border-[#B89A6D]',
  regime: 'bg-[#1A3047] text-[#F5EFE2] border-[#B4986B]',
  unit: 'bg-[#1B3E35] text-[#F5EFE2] border-[#B4986B]',
  enemy_unit: 'bg-[#541214] text-[#F5E6DC] border-[#A88255]',
  enemy_crisis: 'bg-[#611212] text-[#F5E6DC] border-[#AD8654]',
  curse: 'bg-[#301933] text-[#EFE4EF] border-[#9B7C5E]',
};

function formatSigned(n: number, suffix = '%', decimals = 1): string {
  const sign = n > 0 ? '+' : '';
  return `${sign}${n.toFixed(decimals)}${suffix}`;
}

function symlogY(val: number): number {
  const sign = val < 0 ? -1 : 1;
  return sign * Math.log10(1 + Math.abs(val) / 8);
}

/**
 * Real-World Social Impact Analysis Block rendered directly beneath EVERY ONE of the 4 AP charts.
 * Supports `density`:
 * - 'ultra': compact 2-line inline card (used in dual-block Fisher tab so zero scrolling at 720p)
 * - 'compact': crisp single-page card with title + badge + 3-line summary (used in single-focus tabs)
 * - 'full': expanded archival block
 */
export const SocialImpactBlock: React.FC<{
  chartId: APChartId;
  state: GameState;
  lang: LanguageMode;
  apPreview?: APPreviewProjection | null;
  compact?: boolean;
  ultraCompact?: boolean;
  penWriteNonce?: number;
}> = ({
  chartId,
  state,
  lang,
  apPreview = null,
  compact = false,
  ultraCompact = false,
  penWriteNonce = 0,
}) => {
  const isEn = lang === 'en';
  const impact: ChartSocialImpact = useMemo(
    () => getChartSocialImpact(chartId, state, apPreview),
    [chartId, state, apPreview],
  );

  const toneStyle =
    impact.tone === 'danger'
      ? 'border-l-[#9E1410] text-[#35110F]'
      : impact.tone === 'warn'
        ? 'border-l-[#9A6518] text-[#35230A]'
        : impact.tone === 'positive'
          ? 'border-l-[#1D5E3F] text-[#112E1F]'
          : 'border-l-[#3E4C5E] text-[#1E242D]';

  const badgeStyle =
    impact.tone === 'danger'
      ? 'text-[#9E1410]'
      : impact.tone === 'warn'
        ? 'text-[#7d4d0b]'
        : impact.tone === 'positive'
          ? 'text-[#1D5E3F]'
          : 'text-[#35404F]';

  const title = isEn ? impact.titleEn : impact.titleZh;
  const summary = isEn ? impact.summaryEn : impact.summaryZh;
  const inkAnimClass = penWriteNonce > 0 ? 'animate-ink-write' : '';

  if (ultraCompact) {
    return (
      <div
        data-testid={`social-impact-${chartId}`}
        data-tone={impact.tone}
        title={`${title}: ${summary}`}
        className={`chart-note mt-1 border-l-[4px] pl-2.5 py-0.5 ${toneStyle}`}
      >
        <p
          key={`impact-u-${penWriteNonce}`}
          className={`font-songti text-[13.5px] leading-[1.38] ${inkAnimClass}`}
        >
          <strong className="font-bold mr-1">
            {isEn ? `${title}:` : `【${title}】`}
          </strong>
          <span className="font-medium opacity-95">{summary}</span>
        </p>
      </div>
    );
  }

  return (
    <div
      data-testid={`social-impact-${chartId}`}
      data-tone={impact.tone}
      className={`chart-note border-l-[4px] ${toneStyle} ${compact ? 'mt-2 pl-3 py-0.5' : 'mt-2.5 pl-3.5 py-0.5'}`}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-1.5 mb-0.5">
        <span
          className={`font-songti font-bold leading-snug ${
            compact
              ? 'text-[15px]'
              : 'text-[15.5px]'
          }`}
        >
          {title}
        </span>
        <span
          className={`font-songti font-bold text-[12px] shrink-0 ${badgeStyle}`}
        >
          {isEn ? 'In real life' : '现实影响'}
        </span>
      </div>
      <p
        key={`impact-p-${penWriteNonce}`}
        className={`font-songti font-medium opacity-95 ${inkAnimClass} ${
          compact
            ? 'text-[13.5px] leading-[1.42]'
            : 'text-[14px] leading-[1.46]'
        }`}
      >
        {summary}
      </p>
    </div>
  );
};

/**
 * Chart ①: Money Market SVG (MS / MD) + Live Social Impact Block
 */
export const MoneyMarketChartSVG: React.FC<{
  state: GameState;
  lang: LanguageMode;
  apPreview?: APPreviewProjection | null;
  commitFlash?: boolean;
  large?: boolean;
  penWriteNonce?: number;
}> = ({
  state,
  lang,
  apPreview = null,
  commitFlash = false,
  large = false,
  penWriteNonce = 0,
}) => {
  const isEn = lang === 'en';
  const { msShift, mdShift, moneyMarketRate } = state.macro;
  const W = large ? 500 : 420;
  const H = large ? 210 : 184;
  const padL = large ? 54 : 48;
  const padR = large ? 46 : 42;
  const padT = large ? 28 : 24;
  const padB = large ? 34 : 28;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const clampShift = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  const clampedMs = clampShift(msShift, -6, 6);
  const clampedMd = clampShift(mdShift, -4, 4);

  const msXFor = (shift: number) => padL + plotW * (0.5 + clampShift(shift, -6, 6) * 0.058);
  const baseMsX = msXFor(0);
  const curMsX = msXFor(clampedMs);

  const mdYForX = (xPx: number, shift: number) => {
    const u = Math.max(0.06, Math.min(0.96, (xPx - padL) / plotW));
    const normRate = Math.max(0.08, Math.min(0.94, 0.88 - 0.66 * Math.pow(u, 0.62) + shift * 0.05));
    return padT + plotH * (1 - normRate);
  };

  const buildMdPath = (shift: number) => {
    const pts: string[] = [];
    for (let i = 0; i <= 20; i++) {
      const u = 0.09 + (i / 20) * 0.84;
      const x = padL + plotW * u;
      const y = mdYForX(x, shift);
      pts.push(`${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`);
    }
    return pts.join(' ');
  };

  const baseMdPath = buildMdPath(0);
  const curMdPath = buildMdPath(clampedMd);
  const curEqY = mdYForX(curMsX, clampedMd);
  const hasCommittedMsShift = Math.abs(curMsX - baseMsX) > 3.5;

  const previewMsShift = apPreview ? clampShift(apPreview.after.msShift, -6, 6) : clampedMs;
  const previewMdShift = apPreview ? clampShift(apPreview.after.mdShift, -4, 4) : clampedMd;
  const previewMsX = msXFor(previewMsShift);
  const previewMdPath = buildMdPath(previewMdShift);
  const previewEqY = mdYForX(previewMsX, previewMdShift);

  const hasPreviewMsDelta = Boolean(apPreview && Math.abs(apPreview.deltas.msShift) > 0.05);
  const hasPreviewMdDelta = Boolean(apPreview && Math.abs(apPreview.deltas.mdShift) > 0.05);
  const hasPreviewRateDelta = Boolean(apPreview && Math.abs(apPreview.deltas.moneyMarketRate) > 0.05);
  const previewDir = previewMsX >= curMsX ? 1 : -1;
  const arrowY = padT + plotH * 0.25;
  const idSuffix = large ? 'lg' : 'sm';

  const msPrimeLabelX =
    Math.abs(previewMsX - curMsX) < 34 ? previewMsX + previewDir * 14 : previewMsX;
  const mdEndX = padL + plotW * 0.93;
  const curMdEndY = mdYForX(mdEndX, clampedMd);
  const previewMdEndY = mdYForX(mdEndX, previewMdShift);

  return (
    <div className="flex flex-col min-h-0">
      <div className="flex items-center justify-between gap-2 mb-1">
        <span className={`font-songti font-bold text-[#1A1612] ${large ? 'text-lg' : 'text-[15px]'}`}>
          {isEn ? '① Money Market (MS / MD)' : '图① 货币市场（MS / MD）'}
        </span>
        <div className="flex items-center gap-1.5 font-num font-bold shrink-0">
          <span className="text-[#8E1B16] inline-flex items-baseline gap-1 text-[17px]">
            <span>i*</span>
            <OdometerNumber value={`${moneyMarketRate.toFixed(1)}%`} />
          </span>
          {apPreview && hasPreviewRateDelta && (
            <span
              className="px-1.5 py-0.5 border-[1.5px] border-dashed border-[#B45309] text-[#8f2f0c] text-[15px]"
              data-testid="ap-preview-rate-delta"
            >
              → {apPreview.after.moneyMarketRate.toFixed(1)}%
            </span>
          )}
        </div>
      </div>

      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="xMidYMid meet"
        className={`w-full overflow-visible ap-svg-smooth ${
          large
            ? 'h-auto'
            : 'h-[116px] [@media(min-height:680px)]:h-[146px] [@media(min-height:760px)]:h-[173px]'
        }`}
        role="img"
        aria-label="Money Market Graph"
      >
        <defs>
          <marker
            id={`arrow-amber-${idSuffix}`}
            viewBox="0 0 10 10"
            refX="7"
            refY="5"
            markerWidth="7.5"
            markerHeight="7.5"
            orient="auto"
          >
            <path d="M 0 0.8 L 9.5 5 L 0 9.2 z" fill="#B45309" />
          </marker>
          <marker
            id={`arrow-axis-${idSuffix}`}
            viewBox="0 0 10 10"
            refX="7"
            refY="5"
            markerWidth="7"
            markerHeight="7"
            orient="auto"
          >
            <path d="M 0 0.8 L 9 5 L 0 9.2 z" fill="#231D17" />
          </marker>
        </defs>

        {[0.25, 0.5, 0.75].map((frac) => (
          <line
            key={frac}
            x1={padL}
            y1={padT + plotH * frac}
            x2={W - padR}
            y2={padT + plotH * frac}
            stroke="#B6AB95"
            strokeWidth={1.2}
            strokeDasharray="3 3"
            opacity={0.55}
          />
        ))}

        {/* Bold Axes (2.5) */}
        <line
          x1={padL}
          y1={padT + plotH}
          x2={padL}
          y2={padT - 8}
          stroke="#231D17"
          strokeWidth={2.5}
          markerEnd={`url(#arrow-axis-${idSuffix})`}
        />
        <line
          x1={padL}
          y1={padT + plotH}
          x2={W - padR + 8}
          y2={padT + plotH}
          stroke="#231D17"
          strokeWidth={2.5}
          markerEnd={`url(#arrow-axis-${idSuffix})`}
        />
        <text
          x={padL - 10}
          y={padT + 4}
          textAnchor="end"
          className="fill-[#18130E] font-times font-bold"
          fontSize={large ? 16 : 15}
        >
          i
        </text>
        <text
          x={W - padR + 8}
          y={padT + plotH + (large ? 25 : 22)}
          textAnchor="end"
          className="fill-[#18130E] font-songti font-bold"
          fontSize={large ? 15 : 14}
        >
          {isEn ? 'Q (Money)' : 'Q 货币量'}
        </text>

        {hasCommittedMsShift && (
          <line
            x1={baseMsX}
            y1={padT + 6}
            x2={baseMsX}
            y2={padT + plotH}
            stroke="#7A7369"
            strokeWidth={1.8}
            opacity={0.42}
          />
        )}
        {Math.abs(clampedMd) > 0.2 && (
          <path d={baseMdPath} fill="none" stroke="#1D3557" strokeWidth={1.8} opacity={0.3} />
        )}

        {/* Main MD Curve */}
        <path
          d={curMdPath}
          fill="none"
          stroke="#1D3557"
          strokeWidth={large ? 3.8 : 3.4}
          strokeLinecap="round"
        />
        <text
          x={mdEndX + 5}
          y={curMdEndY + 5}
          textAnchor="start"
          className="fill-[#1D3557] font-times font-bold"
          fontSize={large ? 15.5 : 14.5}
        >
          MD
        </text>

        {/* Main MS Curve */}
        <line
          x1={curMsX}
          y1={padT + 6}
          x2={curMsX}
          y2={padT + plotH}
          stroke="#8E1B16"
          strokeWidth={large ? 3.8 : 3.4}
          strokeLinecap="round"
        />
        <text
          x={curMsX}
          y={padT - 5}
          textAnchor="middle"
          className="fill-[#8E1B16] font-times font-bold"
          fontSize={large ? 15.5 : 14.5}
        >
          MS
        </text>

        {commitFlash && (
          <>
            <line
              x1={curMsX}
              y1={padT + 6}
              x2={curMsX}
              y2={padT + plotH}
              stroke="#C9A25B"
              strokeLinecap="round"
              className="animate-ap-commit-stroke"
            />
            <path
              d={curMdPath}
              fill="none"
              stroke="#C9A25B"
              strokeLinecap="round"
              className="animate-ap-commit-stroke"
            />
          </>
        )}

        {hasPreviewMdDelta && (
          <g key={`mm-md-pen-${penWriteNonce}`}>
            <path
              d={previewMdPath}
              fill="none"
              stroke="#2563EB"
              strokeWidth={large ? 3.9 : 3.5}
              strokeDasharray="8 5"
              strokeLinecap="round"
              className="animate-dash-flow"
              data-testid="ap-dashed-md"
            />
            {penWriteNonce > 0 && (
              <path
                d={previewMdPath}
                pathLength={1}
                fill="none"
                stroke="#1D4ED8"
                strokeWidth={large ? 4.4 : 4.0}
                strokeLinecap="round"
                className="animate-pen-ink-trace"
              />
            )}
            <text
              x={mdEndX + 5}
              y={
                Math.abs(previewMdEndY - curMdEndY) < 16
                  ? previewMdEndY < curMdEndY
                    ? curMdEndY - 12
                    : curMdEndY + 20
                  : previewMdEndY + 5
              }
              textAnchor="start"
              className="fill-[#1D4ED8] font-times font-bold"
              fontSize={large ? 15.5 : 14.5}
            >
              MD&apos;
            </text>
          </g>
        )}

        {hasPreviewMsDelta && (
          <g key={`mm-ms-pen-${penWriteNonce}`}>
            <line
              x1={previewMsX}
              y1={padT + 6}
              x2={previewMsX}
              y2={padT + plotH}
              stroke="#B45309"
              strokeWidth={large ? 4.0 : 3.6}
              strokeDasharray="8 5"
              strokeLinecap="round"
              className="animate-dash-flow"
              data-testid="ap-dashed-ms"
            />
            {penWriteNonce > 0 && (
              <line
                x1={previewMsX}
                y1={padT + 6}
                x2={previewMsX}
                y2={padT + plotH}
                pathLength={1}
                stroke="#92400E"
                strokeWidth={large ? 4.5 : 4.0}
                strokeLinecap="round"
                className="animate-pen-ink-trace"
              />
            )}
            <text
              x={msPrimeLabelX}
              y={padT - 5}
              textAnchor="middle"
              className="fill-[#9A3412] font-times font-bold"
              fontSize={large ? 15.5 : 14.5}
            >
              MS&apos;
            </text>
            {Math.abs(previewMsX - curMsX) > 12 && (
              <line
                x1={curMsX + previewDir * 5}
                y1={arrowY}
                x2={previewMsX - previewDir * 7}
                y2={arrowY}
                pathLength={1}
                stroke="#B45309"
                strokeWidth={3.0}
                className={penWriteNonce > 0 ? 'animate-pen-draw' : ''}
                markerEnd={`url(#arrow-amber-${idSuffix})`}
              />
            )}
          </g>
        )}

        <line
          x1={padL}
          y1={curEqY}
          x2={curMsX}
          y2={curEqY}
          stroke="#8E1B16"
          strokeWidth={1.8}
          strokeDasharray="4 3"
          opacity={0.82}
        />
        <circle
          cx={curMsX}
          cy={curEqY}
          r={large ? 6.6 : 6.0}
          fill="#8E1B16"
          stroke="#d9c9ac"
          strokeWidth={2.2}
          className={commitFlash ? 'animate-ap-eq-pulse' : ''}
        />
        <text
          x={padL - 8}
          y={curEqY + 5}
          textAnchor="end"
          className="fill-[#8E1B16] font-times font-bold"
          fontSize={large ? 15 : 14}
        >
          i*
        </text>

        {(hasPreviewMsDelta || hasPreviewMdDelta) && (
          <g key={`mm-eq-pen-${penWriteNonce}`}>
            <line
              x1={padL}
              y1={previewEqY}
              x2={previewMsX}
              y2={previewEqY}
              stroke="#B45309"
              strokeWidth={1.8}
              strokeDasharray="5 3"
            />
            {penWriteNonce > 0 && (
              <line
                x1={padL}
                y1={previewEqY}
                x2={previewMsX}
                y2={previewEqY}
                pathLength={1}
                stroke="#92400E"
                strokeWidth={2.2}
                className="animate-pen-ink-trace"
              />
            )}
            <circle
              cx={previewMsX}
              cy={previewEqY}
              r={large ? 6.8 : 6.4}
              pathLength={1}
              fill="#e6d6b8"
              stroke="#B45309"
              strokeWidth={2.4}
              strokeDasharray={penWriteNonce > 0 ? undefined : '3 2'}
              className={penWriteNonce > 0 ? 'animate-pen-circle' : ''}
            />
            {Math.abs(previewEqY - curEqY) > 16 && (
              <text
                x={padL - 8}
                y={previewEqY + 5}
                textAnchor="end"
                className="fill-[#9A3412] font-times font-bold"
                fontSize={large ? 14.5 : 13.5}
              >
                i*&apos;
              </text>
            )}
          </g>
        )}
      </svg>

      <SocialImpactBlock
        chartId="money_market"
        state={state}
        lang={lang}
        apPreview={apPreview}
        compact={!large}
        penWriteNonce={penWriteNonce}
      />
    </div>
  );
};

/**
 * Chart ②: Historical vs. Parallel Inflation Trajectory + Live Social Impact Block
 */
export const InflationComparisonSVG: React.FC<{
  state: GameState;
  lang: LanguageMode;
  historicalRef?: number[];
  apPreview?: APPreviewProjection | null;
  commitFlash?: boolean;
  large?: boolean;
  penWriteNonce?: number;
}> = ({
  state,
  lang,
  historicalRef,
  apPreview = null,
  commitFlash = false,
  large = false,
  penWriteNonce = 0,
}) => {
  const isEn = lang === 'en';
  const hist = historicalRef ?? getStageConfig(state.stage, state.country).historicalInflationRef;
  const W = large ? 500 : 420;
  const H = large ? 204 : 176;
  const padL = large ? 62 : 56;
  const padR = large ? 26 : 22;
  const padT = large ? 22 : 18;
  const padB = large ? 34 : 28;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const idSuffix = large ? 'lg' : 'sm';

  const playerPoints = useMemo(() => {
    const pts: Array<{ t: number; inf: number }> = [];
    for (const snap of state.historyTrace) {
      if (snap.stage === state.stage) {
        pts.push({ t: snap.subturn, inf: snap.inflationPct });
      }
    }
    const liveT = state.subturn;
    const existingIdx = pts.findIndex((p) => p.t === liveT);
    if (existingIdx >= 0) {
      pts[existingIdx] = { t: liveT, inf: state.macro.inflationPct };
    } else {
      pts.push({ t: liveT, inf: state.macro.inflationPct });
    }
    pts.sort((a, b) => a.t - b.t);
    return pts;
  }, [state.historyTrace, state.stage, state.subturn, state.outcome, state.macro.inflationPct]);

  const rawPreviewInf = apPreview?.after.inflationPct;
  const previewInf = rawPreviewInf !== undefined && Math.abs(rawPreviewInf - state.macro.inflationPct) > 0.05
    ? rawPreviewInf : undefined;
  const hasInfPreview = typeof previewInf === 'number';

  const allVals = [
    ...hist,
    ...playerPoints.map((p) => p.inf),
    ...(typeof previewInf === 'number' ? [previewInf] : []),
    0,
    20,
  ];
  const minS = Math.min(...allVals.map(symlogY), symlogY(-5));
  const maxS = Math.max(...allVals.map(symlogY)) + 0.08;
  const spanS = Math.max(0.6, maxS - minS);

  // One step for each turn, marked with the year it ends in (or generic turns in Ekon Land random mode)
  const randomMode = isRandomMode(state.mode);
  const turns = getStageConfig(state.stage, state.country, state.mode).subturns;
  const startAxisLabel = randomMode
    ? isEn
      ? 'Start'
      : '期初'
    : turns[0].yearLabel.match(/\d{4}/)?.[0] ?? turns[0].yearLabel;
  const years = [
    startAxisLabel,
    ...turns.map((turn) => (randomMode ? (isEn ? turn.until : `第${turn.subturn}期`) : turn.until)),
  ];
  const xForT = (t: number) => padL + (t / turns.length) * plotW;
  const yForV = (v: number) => padT + plotH * (1 - (symlogY(v) - minS) / spanS);

  const histPath = hist
    .map((v, i) => `${i === 0 ? 'M' : 'L'}${xForT(i).toFixed(1)},${yForV(v).toFixed(1)}`)
    .join(' ');
  const playerPath = playerPoints
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${xForT(p.t).toFixed(1)},${yForV(p.inf).toFixed(1)}`)
    .join(' ');

  const lastPlayer = playerPoints[playerPoints.length - 1];
  const peak = Math.max(...allVals);
  const ticks = peak > 500 ? [0, 10, 100, 500, 2000] : peak > 100 ? [0, 10, 50, 100, 300] : [0, 5, 15, 40, 90];

  return (
    <div className="flex flex-col min-h-0">
      <div className="flex items-center justify-between gap-2 mb-1">
        <span className={`font-songti font-bold text-[#1A1612] ${large ? 'text-lg' : 'text-[15px]'}`}>
          {randomMode
            ? isEn
              ? '② Inflation vs. reference'
              : '图② 模拟通胀与参考基线'
            : isEn
              ? '② Inflation vs. baseline'
              : '图② 模拟通胀与剧本基准'}
        </span>
        <div className="flex items-center gap-1.5 font-num font-bold shrink-0">
          <span
            className={`inline-flex items-baseline gap-1 text-[17px] ${
              state.macro.hyperinflationAlert ? 'px-1.5 bg-[#8E1B16] text-[#F5EFE2] alarm-pulse' : 'text-[#1A1612]'
            }`}
          >
            <span>π</span>
            <OdometerNumber value={`${state.macro.inflationPct.toFixed(1)}%`} />
          </span>
          {hasInfPreview && previewInf !== undefined && (
            <span className="px-1.5 py-0.5 border-[1.5px] border-dashed border-[#B45309] text-[#8f2f0c] text-[15px]">
              → {previewInf.toFixed(0)}%
            </span>
          )}
        </div>
      </div>

      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="xMidYMid meet"
        className={`w-full overflow-visible ap-svg-smooth ${
          large
            ? 'h-auto'
            : 'h-[104px] [@media(min-height:680px)]:h-[132px] [@media(min-height:760px)]:h-[166px]'
        }`}
        role="img"
        aria-label="Scenario baseline and simulated inflation"
      >
        <defs>
          <marker
            id={`inf-axis-${idSuffix}`}
            viewBox="0 0 10 10"
            refX="7"
            refY="5"
            markerWidth="6.8"
            markerHeight="6.8"
            orient="auto"
          >
            <path d="M 0 0.8 L 9 5 L 0 9.2 z" fill="#231D17" />
          </marker>
        </defs>

        {ticks.map((tv) => {
          const y = yForV(tv);
          if (y < padT - 4 || y > padT + plotH + 2) return null;
          return (
            <g key={tv}>
              <line
                x1={padL}
                y1={y}
                x2={W - padR}
                y2={y}
                stroke="#B0A590"
                strokeWidth={1.2}
                strokeDasharray="3 3"
              />
              <text
                x={padL - 8}
                y={y + 4.5}
                textAnchor="end"
                className="fill-[#3A3229] font-num font-bold"
                fontSize={large ? 14.5 : 13.5}
              >
                {tv >= 1000 ? `${(tv / 1000).toFixed(0)}k%` : `${tv}%`}
              </text>
            </g>
          );
        })}

        <line
          x1={padL}
          y1={padT + plotH}
          x2={padL}
          y2={padT - 6}
          stroke="#231D17"
          strokeWidth={2.5}
          markerEnd={`url(#inf-axis-${idSuffix})`}
        />
        <line
          x1={padL}
          y1={padT + plotH}
          x2={W - padR + 6}
          y2={padT + plotH}
          stroke="#231D17"
          strokeWidth={2.5}
          markerEnd={`url(#inf-axis-${idSuffix})`}
        />

        {years.map((year, t) => (
          <text
            key={t}
            x={xForT(t)}
            y={padT + plotH + (large ? 24 : 21)}
            textAnchor="middle"
            className="fill-[#2D261F] font-times font-bold"
            fontSize={large ? 14.5 : 13.5}
          >
            {year}
          </text>
        ))}

        <path
          d={histPath}
          fill="none"
          stroke="#45403A"
          strokeWidth={large ? 3.5 : 3.2}
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity={0.84}
        />
        {hist.map((v, i) => (
          <circle
            key={`h-${i}`}
            cx={xForT(i)}
            cy={yForV(v)}
            r={large ? 4.6 : 4.2}
            fill="#45403A"
            stroke="#d9c9ac"
            strokeWidth={1.4}
          />
        ))}

        {playerPoints.length > 1 && (
          <path
            d={playerPath}
            fill="none"
            stroke="#9E1410"
            strokeWidth={large ? 3.8 : 3.5}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}
        {commitFlash && playerPoints.length > 1 && (
          <path
            d={playerPath}
            fill="none"
            stroke="#C9A25B"
            strokeLinecap="round"
            className="animate-ap-commit-stroke"
          />
        )}
        {playerPoints.map((p) => (
          <circle
            key={`p-${p.t}`}
            cx={xForT(p.t)}
            cy={yForV(p.inf)}
            r={large ? 6.4 : 5.8}
            fill="#9E1410"
            stroke="#d9c9ac"
            strokeWidth={2.2}
          />
        ))}

        {hasInfPreview && lastPlayer && previewInf !== undefined && (
          <g key={`inf-pen-${penWriteNonce}`}>
            <line
              x1={xForT(lastPlayer.t)}
              y1={yForV(lastPlayer.inf)}
              x2={xForT(Math.min(turns.length, lastPlayer.t + 0.45))}
              y2={yForV(previewInf)}
              stroke="#B45309"
              strokeWidth={large ? 4.0 : 3.6}
              strokeDasharray="8 4"
              strokeLinecap="round"
              className="animate-dash-flow"
              data-testid="ap-dashed-inflation"
            />
            {penWriteNonce > 0 && (
              <line
                x1={xForT(lastPlayer.t)}
                y1={yForV(lastPlayer.inf)}
                x2={xForT(Math.min(turns.length, lastPlayer.t + 0.45))}
                y2={yForV(previewInf)}
                pathLength={1}
                stroke="#92400E"
                strokeWidth={large ? 4.4 : 4.0}
                strokeLinecap="round"
                className="animate-pen-ink-trace"
              />
            )}
            <circle
              cx={xForT(Math.min(turns.length, lastPlayer.t + 0.45))}
              cy={yForV(previewInf)}
              r={large ? 6.8 : 6.0}
              pathLength={1}
              fill="#e6d6b8"
              stroke="#B45309"
              strokeWidth={2.4}
              strokeDasharray={penWriteNonce > 0 ? undefined : '3 2'}
              className={penWriteNonce > 0 ? 'animate-pen-circle' : ''}
            />
          </g>
        )}
      </svg>

      <div className="flex items-center justify-between text-[#352E26] font-songti font-bold text-xs mt-0.5">
        <span className="flex items-center gap-1.5">
          <span className="inline-block w-4 h-[3px] bg-[#45403A] rounded-full" />
          {randomMode
            ? isEn
              ? 'Reference baseline'
              : '参考基线'
            : isEn
              ? 'Scenario baseline'
              : '剧本基准'}
        </span>
        <span className="flex items-center gap-1.5 text-[#8E1B16]">
          <span className="inline-block w-4 h-[3.5px] bg-[#9E1410] rounded-full" />
          {isEn ? 'Your Path' : '当前轨迹'}
        </span>
      </div>

      <SocialImpactBlock
        chartId="inflation_gdp"
        state={state}
        lang={lang}
        apPreview={apPreview}
        compact={!large}
        penWriteNonce={penWriteNonce}
      />
    </div>
  );
};

/**
 * Tab 2: Commercial Bank T-Account + Live Social Impact Block
 */
export const TAccountPanel: React.FC<{
  state: GameState;
  lang: LanguageMode;
  apPreview?: APPreviewProjection | null;
  commitFlash?: boolean;
  large?: boolean;
  penWriteNonce?: number;
}> = ({
  state,
  lang,
  apPreview = null,
  commitFlash = false,
  large = false,
  penWriteNonce = 0,
}) => {
  const isEn = lang === 'en';
  const { tAccount, reserveRatioPct } = state.macro;
  const totalAssets = tAccount.reserves + tAccount.loans + tAccount.badAssets;
  const totalLiab = tAccount.deposits + tAccount.centralBankLoans;
  const reserveRatio =
    tAccount.deposits > 0 ? Math.min(100, (tAccount.reserves / tAccount.deposits) * 100) : 0;

  const deltas = apPreview?.deltas;
  const afterT = apPreview?.after.tAccount;
  const previewFrozen = Boolean(deltas?.depositsFrozenAfter && !tAccount.depositsFrozen);
  const afterReserveRatio =
    afterT && afterT.deposits > 0
      ? Math.min(100, (afterT.reserves / afterT.deposits) * 100)
      : reserveRatio;

  const renderLedgerRow = (
    label: string,
    val: number,
    delta: number | undefined,
    valueColorClass: string,
  ) => {
    const changed = typeof delta === 'number' && Math.abs(delta) >= 0.5;
    return (
      <div
        className={`relative flex items-center justify-between gap-1 px-1.5 rounded-sm transition-colors ${
          large ? 'py-1' : 'py-0.5'
        } ${
          changed
            ? 'border-[1.5px] border-dashed border-[#B45309]'
            : commitFlash
              ? 'bg-[#8E1B16]/10'
              : ''
        }`}
      >
        <span className="font-songti font-bold text-[#2B241C] truncate">{label}</span>
        <span className="flex items-center gap-1 font-num font-bold shrink-0">
          <span className={valueColorClass}>${val.toFixed(0)}</span>
          {changed && delta !== undefined && (
            <span
              key={`ta-d-${penWriteNonce}`}
              className={`px-1 py-0.5 rounded-sm border-[1.5px] border-dashed text-[13px] leading-none ${
                penWriteNonce > 0 ? 'animate-ink-write' : ''
              } ${
                delta > 0 ? 'border-[#1E6B42] text-[#145231]' : 'border-[#9E1410] text-[#8E1B16]'
              }`}
            >
              {delta > 0 ? `+${delta.toFixed(0)}` : delta.toFixed(0)}
            </span>
          )}
        </span>
        {changed && penWriteNonce > 0 && (
          <span
            key={`ta-u-${penWriteNonce}`}
            aria-hidden="true"
            className="pointer-events-none absolute bottom-0 left-1 right-1 h-[1.5px] bg-[#B45309] animate-ink-underline"
          />
        )}
      </div>
    );
  };

  return (
    <div className={`relative flex flex-col ${large ? 'gap-2.5' : 'gap-1.5 [@media(max-height:780px)]:gap-1'}`}>
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 text-[#1A1612] font-songti font-bold">
          <span className={large ? 'text-lg' : 'text-[15px]'}>
            {isEn ? 'Commercial Bank T-Account' : '商业银行 T 型资产负债表'}
          </span>
        </div>
        <span className="font-num font-bold text-[#1E4438] inline-flex items-baseline gap-1 text-[17px]">
          <span>RR</span>
          <OdometerNumber value={`${reserveRatioPct.toFixed(1)}%`} />
        </span>
      </div>

      {/* Thicker T-Account Grid (border-[2.5px]) */}
      <div className="relative border-y-[2.5px] border-[#26201A] overflow-hidden">
        <div className="grid grid-cols-2 border-b-[2px] border-[#26201A] text-[#1A1612] font-songti font-bold text-sm">
          <div className="px-2.5 py-1 border-r-[2px] border-[#26201A]">
            {isEn ? 'ASSETS' : '资产'}
          </div>
          <div className="px-2.5 py-1">{isEn ? 'LIABILITIES' : '负债'}</div>
        </div>

        <div className={`grid grid-cols-2 text-[15px]`}>
          <div className="border-r-[2px] border-[#26201A] p-1.5 [@media(max-height:780px)]:p-1 space-y-0.5 [@media(max-height:780px)]:space-y-0">
            {renderLedgerRow(isEn ? 'Reserves' : '准备金', tAccount.reserves, deltas?.reserves, 'text-[#1E5C3A]')}
            {renderLedgerRow(isEn ? 'Loans' : '正常贷款', tAccount.loans, deltas?.loans, 'text-[#1A1612]')}
            {renderLedgerRow(
              isEn ? 'Bad Assets' : '不良资产',
              tAccount.badAssets,
              deltas?.badAssets,
              tAccount.badAssets >= 15 ? 'text-[#9E1410]' : 'text-[#544A3E]',
            )}
            <div className="pt-1 mt-1 [@media(max-height:780px)]:pt-0.5 [@media(max-height:780px)]:mt-0.5 border-t-2 border-dashed border-[#8A7B64] px-1.5 flex justify-between font-num font-bold text-[#1A1612]">
              <span className="font-songti">{isEn ? 'Total' : '合计'}</span>
              <span>${totalAssets.toFixed(0)}</span>
            </div>
          </div>

          <div className="p-1.5 [@media(max-height:780px)]:p-1 space-y-0.5 [@media(max-height:780px)]:space-y-0">
            {renderLedgerRow(isEn ? 'Deposits' : '活期存款', tAccount.deposits, deltas?.deposits, 'text-[#1D3557]')}
            {renderLedgerRow(
              isEn ? 'CB ELA' : '央行救助',
              tAccount.centralBankLoans,
              deltas?.centralBankLoans,
              tAccount.centralBankLoans > 0 ? 'text-[#8F5B12]' : 'text-[#544A3E]',
            )}
            <div className={`flex items-center justify-between px-1.5 text-[#3F362C] ${large ? 'py-1' : 'py-0.5'}`}>
              <span className="font-songti font-bold">{isEn ? 'Equity' : '净资本'}</span>
              <span
                className={`font-num font-bold ${
                  totalAssets - totalLiab < 0 ? 'text-[#9E1410]' : 'text-[#1E5C3A]'
                }`}
              >
                {formatSigned(totalAssets - totalLiab, '', 0)}
              </span>
            </div>
            <div className="pt-1 mt-1 [@media(max-height:780px)]:pt-0.5 [@media(max-height:780px)]:mt-0.5 border-t-2 border-dashed border-[#8A7B64] px-1.5 flex justify-between font-num font-bold text-[#1A1612]">
              <span className="font-songti">{isEn ? 'Total Liab.' : '负债合计'}</span>
              <span>${totalLiab.toFixed(0)}</span>
            </div>
          </div>
        </div>

        {previewFrozen && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-[#9E1410]/[0.06]">
            <div className="px-3 py-1 border-2 border-dashed border-[#9E1410] bg-[#F8F2E4]/95 text-[#9E1410] font-times font-bold text-sm tracking-widest uppercase -rotate-6 flex items-center gap-1.5">
              <Lock className="w-4 h-4" />
              <span>{isEn ? 'PREVIEW: FROZEN' : '预测 · 存款冻结'}</span>
            </div>
          </div>
        )}

        {tAccount.depositsFrozen && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-[#9E1410]/[0.08]">
            <div className="ink-stamp px-3.5 py-1 bg-[#F1EADB]/90 rounded-sm animate-stamp-in flex items-center gap-1.5">
              <Lock className="w-4 h-4" />
              <span className="text-sm">{isEn ? 'FROZEN · CORRALITO' : '存款冻结'}</span>
            </div>
          </div>
        )}
      </div>

      <div className="space-y-1 [@media(max-height:780px)]:space-y-0.5">
        <div className="flex justify-between items-center font-songti font-bold text-[14px] text-[#2E2720]">
          <span>{isEn ? 'Reserve coverage' : '准备金覆盖率'}</span>
          <span className="font-num font-bold text-[#1A1612]">
            {reserveRatio.toFixed(1)}%
            {apPreview && Math.abs(afterReserveRatio - reserveRatio) > 0.5 && (
              <span className="ml-1.5 text-[#9A3412]">→ {afterReserveRatio.toFixed(1)}%</span>
            )}
          </span>
        </div>
        <div className="relative h-3.5 [@media(max-height:780px)]:h-2.5 w-full bg-[#1A1612]/10 overflow-hidden border-[1.5px] border-[#26201A]">
          <div
            className="h-full transition-all duration-[250ms] ease-[cubic-bezier(0.22,1,0.36,1)]"
            style={{
              width: `${Math.max(4, Math.min(100, reserveRatio))}%`,
              backgroundColor:
                reserveRatio < 12 ? '#9E1410' : reserveRatio < 22 ? '#A66F1E' : '#1E5C3E',
            }}
          />
          {apPreview && Math.abs(afterReserveRatio - reserveRatio) > 0.5 && (
            <div
              className="absolute top-0 bottom-0 border-r-2 border-dashed border-[#B45309] bg-[#D97706]/35"
              style={{
                left: `${Math.min(reserveRatio, afterReserveRatio)}%`,
                width: `${Math.abs(afterReserveRatio - reserveRatio)}%`,
              }}
            />
          )}
        </div>
      </div>

      <SocialImpactBlock
        chartId="t_account"
        state={state}
        lang={lang}
        apPreview={apPreview}
        compact={!large}
        penWriteNonce={penWriteNonce}
      />
    </div>
  );
};

/** Chart 3: the market for loanable funds */
export const LoanableFundsPanel: React.FC<{
  state: GameState;
  lang: LanguageMode;
  apPreview?: APPreviewProjection | null;
  commitFlash?: boolean;
  large?: boolean;
  penWriteNonce?: number;
}> = ({
  state,
  lang,
  apPreview = null,
  commitFlash = false,
  large = false,
  penWriteNonce = 0,
}) => {
  const isEn = lang === 'en';
  const { slfShift, dlfShift, loanableFundsRealRate, riskPremium } = state.macro;

  const W = large ? 500 : 440;
  const H = large ? 190 : 124;
  const padL = large ? 52 : 44;
  const padR = large ? 48 : 44;
  const padT = large ? 24 : 16;
  const padB = large ? 32 : 22;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const idSuffix = large ? 'lg' : 'sm';

  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  const sShift = clamp(slfShift, -4, 4) * 0.065;
  const dShift = clamp(dlfShift, -4, 4) * 0.065;

  const eqQ = clamp(0.5 + (sShift + dShift) * 0.5, 0.14, 0.86);
  const eqR = clamp(0.5 + (dShift - sShift) * 0.36, 0.14, 0.86);

  const pSShift = apPreview ? clamp(apPreview.after.slfShift, -4, 4) * 0.065 : sShift;
  const pDShift = apPreview ? clamp(apPreview.after.dlfShift, -4, 4) * 0.065 : dShift;
  const pEqQ = clamp(0.5 + (pSShift + pDShift) * 0.5, 0.14, 0.86);
  const pEqR = clamp(0.5 + (pDShift - pSShift) * 0.36, 0.14, 0.86);

  const hasPreviewS = Boolean(apPreview && Math.abs(apPreview.deltas.slfShift) > 0.05);
  const hasPreviewD = Boolean(apPreview && Math.abs(apPreview.deltas.dlfShift) > 0.05);

  const pxX = (q: number) => padL + q * plotW;
  const pxY = (r: number) => padT + (1 - r) * plotH;

  return (
      <div>
        <div className={`flex items-center justify-between gap-2 ${large ? 'mb-1' : 'mb-0.5'}`}>
          <span
            className={`font-songti font-bold text-[#1A1612] ${
              large ? 'text-lg' : 'text-[14px] [@media(max-height:780px)]:text-[13px]'
            }`}
          >
            {isEn ? '③ Loanable Funds (LF)' : '图③ 可贷资金（LF）'}
          </span>
          <span
            className="font-num font-bold text-[#8E1B16] inline-flex items-baseline gap-1 text-[16px] whitespace-nowrap"
          >
            <span>r*</span>
            <OdometerNumber value={`${loanableFundsRealRate.toFixed(1)}%`} />
            <span>· RP+{riskPremium.toFixed(0)}</span>
          </span>
        </div>

        <svg
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="xMidYMid meet"
          className={`w-full overflow-visible ap-svg-smooth ${
            large
              ? 'h-auto'
              : 'h-[72px] [@media(min-height:680px)]:h-[92px] [@media(min-height:760px)]:h-[112px]'
          }`}
        >
          <defs>
            <marker
              id={`lf-axis-${idSuffix}`}
              viewBox="0 0 10 10"
              refX="7"
              refY="5"
              markerWidth="6.8"
              markerHeight="6.8"
              orient="auto"
            >
              <path d="M 0 0.8 L 9 5 L 0 9.2 z" fill="#231D17" />
            </marker>
          </defs>

          {[0.25, 0.5, 0.75].map((frac) => (
            <line
              key={frac}
              x1={padL}
              y1={padT + plotH * frac}
              x2={W - padR}
              y2={padT + plotH * frac}
              stroke="#B6AB95"
              strokeWidth={1.1}
              strokeDasharray="3 3"
              opacity={0.55}
            />
          ))}

          <line
            x1={padL}
            y1={padT + plotH}
            x2={padL}
            y2={padT - 6}
            stroke="#231D17"
            strokeWidth={large ? 2.5 : 2.4}
            markerEnd={`url(#lf-axis-${idSuffix})`}
          />
          <line
            x1={padL}
            y1={padT + plotH}
            x2={W - padR + 7}
            y2={padT + plotH}
            stroke="#231D17"
            strokeWidth={large ? 2.5 : 2.4}
            markerEnd={`url(#lf-axis-${idSuffix})`}
          />
          <text
            x={padL - 8}
            y={padT + 4}
            textAnchor="end"
            className="fill-[#18130E] font-times font-bold"
            fontSize={large ? 16 : 14.5}
          >
            r
          </text>
          <text
            x={W - padR + 7}
            y={padT + plotH + (large ? 24 : 18)}
            textAnchor="end"
            className="fill-[#18130E] font-times font-bold"
            fontSize={large ? 15 : 13.5}
          >
            Q_LF
          </text>

          <line
            x1={pxX(clamp(0.14 + sShift, 0.05, 0.92))}
            y1={pxY(0.16)}
            x2={pxX(clamp(0.84 + sShift, 0.08, 0.95))}
            y2={pxY(0.84)}
            stroke="#8E1B16"
            strokeWidth={large ? 3.6 : 3.3}
            strokeLinecap="round"
          />
          <line
            x1={pxX(clamp(0.14 + dShift, 0.05, 0.92))}
            y1={pxY(0.84)}
            x2={pxX(clamp(0.84 + dShift, 0.08, 0.95))}
            y2={pxY(0.16)}
            stroke="#1D3557"
            strokeWidth={large ? 3.6 : 3.3}
            strokeLinecap="round"
          />

          {commitFlash && (
            <>
              <line
                x1={pxX(clamp(0.14 + sShift, 0.05, 0.92))}
                y1={pxY(0.16)}
                x2={pxX(clamp(0.84 + sShift, 0.08, 0.95))}
                y2={pxY(0.84)}
                stroke="#C9A25B"
                className="animate-ap-commit-stroke"
              />
              <line
                x1={pxX(clamp(0.14 + dShift, 0.05, 0.92))}
                y1={pxY(0.84)}
                x2={pxX(clamp(0.84 + dShift, 0.08, 0.95))}
                y2={pxY(0.16)}
                stroke="#C9A25B"
                className="animate-ap-commit-stroke"
              />
            </>
          )}

          {hasPreviewS && (
            <g key={`lf-s-pen-${penWriteNonce}`}>
              <line
                x1={pxX(clamp(0.14 + pSShift, 0.05, 0.92))}
                y1={pxY(0.16)}
                x2={pxX(clamp(0.84 + pSShift, 0.08, 0.95))}
                y2={pxY(0.84)}
                stroke="#B45309"
                strokeWidth={large ? 3.8 : 3.4}
                strokeDasharray="7 4"
                strokeLinecap="round"
                className="animate-dash-flow"
              />
              {penWriteNonce > 0 && (
                <line
                  x1={pxX(clamp(0.14 + pSShift, 0.05, 0.92))}
                  y1={pxY(0.16)}
                  x2={pxX(clamp(0.84 + pSShift, 0.08, 0.95))}
                  y2={pxY(0.84)}
                  pathLength={1}
                  stroke="#92400E"
                  strokeWidth={large ? 4.2 : 3.8}
                  strokeLinecap="round"
                  className="animate-pen-ink-trace"
                />
              )}
              <text
                x={pxX(clamp(0.84 + pSShift, 0.14, 0.95)) + 4}
                y={pxY(0.9)}
                textAnchor="start"
                className="fill-[#9A3412] font-times font-bold"
                fontSize={large ? 14.5 : 13.5}
              >
                S&apos;
              </text>
            </g>
          )}
          {hasPreviewD && (
            <g key={`lf-d-pen-${penWriteNonce}`}>
              <line
                x1={pxX(clamp(0.14 + pDShift, 0.05, 0.92))}
                y1={pxY(0.84)}
                x2={pxX(clamp(0.84 + pDShift, 0.08, 0.95))}
                y2={pxY(0.16)}
                stroke="#2563EB"
                strokeWidth={large ? 3.8 : 3.4}
                strokeDasharray="7 4"
                strokeLinecap="round"
                className="animate-dash-flow"
              />
              {penWriteNonce > 0 && (
                <line
                  x1={pxX(clamp(0.14 + pDShift, 0.05, 0.92))}
                  y1={pxY(0.84)}
                  x2={pxX(clamp(0.84 + pDShift, 0.08, 0.95))}
                  y2={pxY(0.16)}
                  pathLength={1}
                  stroke="#1D4ED8"
                  strokeWidth={large ? 4.2 : 3.8}
                  strokeLinecap="round"
                  className="animate-pen-ink-trace"
                />
              )}
              <text
                x={pxX(clamp(0.84 + pDShift, 0.14, 0.95)) + 4}
                y={pxY(0.08)}
                textAnchor="start"
                className="fill-[#1D4ED8] font-times font-bold"
                fontSize={large ? 14.5 : 13.5}
              >
                D&apos;
              </text>
            </g>
          )}

          <text
            x={pxX(clamp(0.84 + sShift, 0.14, 0.94)) + 4}
            y={pxY(0.84) + 4}
            textAnchor="start"
            className="fill-[#8E1B16] font-times font-bold"
            fontSize={large ? 15 : 14}
          >
            S_LF
          </text>
          <text
            x={pxX(clamp(0.84 + dShift, 0.14, 0.94)) + 4}
            y={pxY(0.16) + 4}
            textAnchor="start"
            className="fill-[#1D3557] font-times font-bold"
            fontSize={large ? 15 : 14}
          >
            D_LF
          </text>

          <line
            x1={padL}
            y1={pxY(eqR)}
            x2={pxX(eqQ)}
            y2={pxY(eqR)}
            stroke="#8E1B16"
            strokeWidth={1.7}
            strokeDasharray="4 3"
          />
          <text
            x={padL - 7}
            y={pxY(eqR) + 4}
            textAnchor="end"
            className="fill-[#8E1B16] font-times font-bold"
            fontSize={large ? 14.5 : 13.5}
          >
            r*
          </text>
          <circle
            cx={pxX(eqQ)}
            cy={pxY(eqR)}
            r={large ? 6.4 : 5.6}
            fill="#8E1B16"
            stroke="#d9c9ac"
            strokeWidth={2}
            className={commitFlash ? 'animate-ap-eq-pulse' : ''}
          />

          {(hasPreviewS || hasPreviewD) && (
            <g key={`lf-eq-pen-${penWriteNonce}`}>
              <line
                x1={padL}
                y1={pxY(pEqR)}
                x2={pxX(pEqQ)}
                y2={pxY(pEqR)}
                stroke="#B45309"
                strokeWidth={1.7}
                strokeDasharray="4 3"
              />
              {penWriteNonce > 0 && (
                <line
                  x1={padL}
                  y1={pxY(pEqR)}
                  x2={pxX(pEqQ)}
                  y2={pxY(pEqR)}
                  pathLength={1}
                  stroke="#92400E"
                  strokeWidth={2.2}
                  className="animate-pen-ink-trace"
                />
              )}
              <circle
                cx={pxX(pEqQ)}
                cy={pxY(pEqR)}
                r={large ? 6.8 : 6.0}
                pathLength={1}
                fill="#e6d6b8"
                stroke="#B45309"
                strokeWidth={2.2}
                strokeDasharray={penWriteNonce > 0 ? undefined : '3 2'}
                className={penWriteNonce > 0 ? 'animate-pen-circle' : ''}
              />
            </g>
          )}
        </svg>

        <SocialImpactBlock
          chartId="loanable_funds"
          state={state}
          lang={lang}
          apPreview={apPreview}
          ultraCompact={!large}
          penWriteNonce={penWriteNonce}
        />
      </div>
  );
};

/** Chart 4: what a loan really costs, as the rule of thumb and exactly */
export const FisherPanel: React.FC<{
  state: GameState;
  lang: LanguageMode;
  apPreview?: APPreviewProjection | null;
  commitFlash?: boolean;
  large?: boolean;
  penWriteNonce?: number;
  /** The note under the loan market says the same */
  noteElsewhere?: boolean;
}> = ({ state, lang, apPreview = null, commitFlash = false, large = false, penWriteNonce = 0, noteElsewhere = false }) => {
  const isEn = lang === 'en';
  const { moneyMarketRate, expectedInflation, realRate, exactRealRate } = state.macro;
  return (
    <div
      className={`space-y-1.5 ${commitFlash ? 'ring-2 ring-[#8E1B16]/50' : ''}`}
    >
      <div className="flex items-center justify-between gap-2">
        <span
          className={`font-songti font-bold text-[#1A1612] flex items-center gap-1.5 ${
            large ? 'text-lg' : 'text-[14px]'
          }`}
        >
          <span>{isEn ? '④ Fisher Real Rate' : '图④ 费雪真实利率'}</span>
        </span>
        <span className="font-num font-bold text-[#3E352B] text-sm">
          i={moneyMarketRate.toFixed(1)}% · πᵉ={expectedInflation.toFixed(1)}%
        </span>
      </div>

      <div className="grid grid-cols-2 border-y-[2px] border-[#26201A]">
        <div
          className={`relative flex items-center justify-between gap-1 border-r-[2px] border-[#26201A] ${large ? 'px-3 py-1' : 'px-2 py-1'}`}
        >
          <div className="min-w-0">
            <div className="font-songti font-bold text-[#1E1914] text-sm">
              {isEn ? 'Linear' : '线性近似'}
            </div>
            <div className="font-times font-bold text-[13px] text-[#4E4337]">r ≈ i − πᵉ</div>
            {large && (
              <div className="font-times font-bold text-[13px] text-[#4E4337]">
                = {moneyMarketRate.toFixed(1)}% − {expectedInflation.toFixed(1)}%
              </div>
            )}
          </div>
          <div className="flex flex-col items-end font-num font-bold leading-tight">
            <span
              className={`${large ? 'text-lg' : 'text-base'} ${
                realRate < 0 ? 'text-[#9E1410]' : 'text-[#1E5C3A]'
              }`}
            >
              <OdometerNumber value={formatSigned(realRate)} />
            </span>
            {apPreview && Math.abs(apPreview.deltas.realRate) > 0.05 && (
              <span
                key={`f-lin-${penWriteNonce}`}
                className={`px-1 border border-dashed border-[#B45309] text-[#8f2f0c] text-[13px] ${
                  penWriteNonce > 0 ? 'animate-ink-write' : ''
                }`}
              >
                →{formatSigned(apPreview.after.realRate)}
              </span>
            )}
          </div>
          {apPreview && Math.abs(apPreview.deltas.realRate) > 0.05 && penWriteNonce > 0 && (
            <span
              key={`f-lin-u-${penWriteNonce}`}
              aria-hidden="true"
              className="pointer-events-none absolute bottom-0 left-1 right-1 h-[1.5px] bg-[#B45309] animate-ink-underline"
            />
          )}
        </div>

        <div
          className={`relative flex items-center justify-between gap-1 ${large ? 'px-3 py-1' : 'px-2 py-1'}`}
        >
          <div className="min-w-0">
            <div className="font-songti font-bold text-[#1A1612] text-sm">
              {isEn ? 'Exact Fisher' : '精确费雪'}
            </div>
            <div className="font-times font-bold text-[13px] text-[#4E4337]">r = (1+i)/(1+πᵉ)−1</div>
            {large && (
              <div className="font-times font-bold text-[13px] text-[#4E4337]">
                = {(1 + moneyMarketRate / 100).toFixed(3)} / {(1 + expectedInflation / 100).toFixed(3)} − 1
              </div>
            )}
          </div>
          <div className="flex flex-col items-end font-num font-bold leading-tight">
            <span
              className={`${large ? 'text-lg' : 'text-base'} ${
                exactRealRate < 0 ? 'text-[#9E1410]' : 'text-[#1E5C3A]'
              }`}
            >
              <OdometerNumber value={formatSigned(exactRealRate)} />
            </span>
            {apPreview && Math.abs(apPreview.deltas.exactRealRate) > 0.05 && (
              <span
                key={`f-ex-${penWriteNonce}`}
                className={`px-1 border border-dashed border-[#B45309] text-[#8f2f0c] text-[13px] ${
                  penWriteNonce > 0 ? 'animate-ink-write' : ''
                }`}
              >
                →{formatSigned(apPreview.after.exactRealRate)}
              </span>
            )}
          </div>
          {apPreview && Math.abs(apPreview.deltas.exactRealRate) > 0.05 && penWriteNonce > 0 && (
            <span
              key={`f-ex-u-${penWriteNonce}`}
              aria-hidden="true"
              className="pointer-events-none absolute bottom-0 left-1 right-1 h-[1.5px] bg-[#B45309] animate-ink-underline"
            />
          )}
        </div>
      </div>

      {!noteElsewhere && (
        <SocialImpactBlock
          chartId="fisher"
          state={state}
          lang={lang}
          apPreview={apPreview}
          ultraCompact={!large}
          penWriteNonce={penWriteNonce}
        />
      )}
    </div>
  );
};

/** Both on one sheet */
export const FisherAndLFPanel: React.FC<React.ComponentProps<typeof FisherPanel>> = (props) => (
  <div className="flex flex-col gap-2 [@media(max-height:780px)]:gap-1">
    <LoanableFundsPanel {...props} />
    <FisherPanel {...props} noteElsewhere />
  </div>
);

/** Pull out the same parchment stack from the table edge or from behind the inspected card. */
export const APClipboard: React.FC<APClipboardProps> = ({
  state,
  lang,
  activeTab,
  macroFocus = 'money_market',
  collapsed = true,
  hidden = false,
  pinnedByUser = false,
  apPreview = null,
  linkedCard = null,
  linkedCardKey = null,
  pairedWithCard = false,
  commitFlashNonce = 0,
  lastCommitSummary = null,
  onToggleCollapse,
  onClose,
  onTabChange,
  onMacroFocusChange,
  onBoardPointerEnter,
  onBoardPointerLeave,
  historicalRef,
}) => {
  const isEn = lang === 'en';
  const effectiveCollapsed = collapsed || hidden;
  const [commitFlashActive, setCommitFlashActive] = useState<boolean>(false);
  const [penWriteNonce, setPenWriteNonce] = useState<number>(0);
  const [drawPhase, setDrawPhase] = useState<'closed' | 'drawing' | 'open'>(
    effectiveCollapsed ? 'closed' : 'open',
  );
  const [drawMode, setDrawMode] = useState<'paired' | 'solo'>(pairedWithCard ? 'paired' : 'solo');
  const [sheetSwapNonce, setSheetSwapNonce] = useState<number>(0);
  const lastWrittenKeyRef = useRef<string | null>(null);
  const wasCollapsedRef = useRef<boolean>(effectiveCollapsed);
  const pairedWithCardRef = useRef<boolean>(pairedWithCard);
  pairedWithCardRef.current = pairedWithCard;
  const lastOpenPairedRef = useRef<boolean>(pairedWithCard);
  const prevTabRef = useRef<ClipboardTab>(activeTab);

  const effectiveWriteKey = linkedCardKey ?? linkedCard?.cardId ?? null;

  // Remember last open paired state so closing a paired board retracts cleanly in place
  // without sliding sideways toward the solo right slot while fading out.
  useEffect(() => {
    if (!effectiveCollapsed) {
      lastOpenPairedRef.current = pairedWithCard;
    }
  }, [effectiveCollapsed, pairedWithCard]);

  // Trigger silky draw-in animation strictly when expanding from collapsed -> open,
  // and settle into steady open state without unmounting the stage so closing transitions smoothly.
  useEffect(() => {
    if (wasCollapsedRef.current && !effectiveCollapsed) {
      const nextMode: 'paired' | 'solo' = pairedWithCardRef.current ? 'paired' : 'solo';
      setDrawMode(nextMode);
      setDrawPhase('drawing');
      wasCollapsedRef.current = false;
      const timer = window.setTimeout(
        () => setDrawPhase((curr) => (curr === 'drawing' ? 'open' : curr)),
        nextMode === 'paired' ? 490 : 410,
      );
      return () => window.clearTimeout(timer);
    }
    if (effectiveCollapsed) {
      setDrawPhase('closed');
    }
    wasCollapsedRef.current = effectiveCollapsed;
  }, [effectiveCollapsed]);

  const displayPaired = effectiveCollapsed ? lastOpenPairedRef.current : pairedWithCard;
  const effectiveDrawMode: 'paired' | 'solo' =
    drawPhase === 'closed' ? (pairedWithCard ? 'paired' : 'solo') : drawMode;
  const stageClass = effectiveCollapsed
    ? displayPaired
      ? 'parchment-stack-closed'
      : 'parchment-stack-solo-closed'
    : drawPhase === 'open'
      ? 'parchment-stack-open'
      : effectiveDrawMode === 'paired'
        ? 'parchment-stack-draw-in'
        : 'parchment-stack-draw-in-solo';

  // Trigger crisp loose-leaf sheet-pull animation whenever switching between stacked parchment sheets while open
  useEffect(() => {
    if (!effectiveCollapsed && prevTabRef.current !== activeTab) {
      setSheetSwapNonce((n) => n + 1);
    }
    prevTabRef.current = activeTab;
  }, [activeTab, effectiveCollapsed]);

  // Trigger pen-writing SVG/ink animation + fountain-pen writing SFX strictly once per new card while open
  useEffect(() => {
    if (effectiveCollapsed) {
      lastWrittenKeyRef.current = null;
      return;
    }
    if (!effectiveWriteKey) {
      lastWrittenKeyRef.current = null;
      return;
    }
    if (effectiveWriteKey !== lastWrittenKeyRef.current) {
      lastWrittenKeyRef.current = effectiveWriteKey;
      setPenWriteNonce((n) => n + 1);
      const dir = audioDirector as unknown as { playPenWrite?: () => void };
      dir.playPenWrite?.();
    }
  }, [effectiveCollapsed, effectiveWriteKey]);

  useEffect(() => {
    if (commitFlashNonce <= 0) return;
    setCommitFlashActive(true);
    const timer = window.setTimeout(() => setCommitFlashActive(false), 480);
    return () => window.clearTimeout(timer);
  }, [commitFlashNonce]);

  const tabs: Array<{
    id: ClipboardTab;
    folioNo: string;
    label: string;
    folioTitle: string;
    accentColor: string;
    inactiveBg: string;
    icon: React.ReactNode;
  }> = [
    {
      id: 'macro_dual',
      folioNo: '01',
      label: isEn ? 'MONEY' : '货币通胀',
      folioTitle: isEn ? 'MONEY & INFLATION' : '货币市场与通胀轨迹',
      accentColor: '#8E1B16',
      inactiveBg: '#E2D0AB',
      icon: <TrendingUp className="w-3.5 h-3.5 shrink-0" />,
    },
    {
      id: 't_account',
      folioNo: '02',
      label: isEn ? 'T-ACCT' : '银行账本',
      folioTitle: isEn ? 'BANK T-ACCOUNT' : '商业银行 T 型账本',
      accentColor: '#234B6E',
      inactiveBg: '#D9D1BC',
      icon: <Landmark className="w-3.5 h-3.5 shrink-0" />,
    },
    {
      id: 'fisher_lf',
      folioNo: '03',
      label: isEn ? 'FISHER' : '可贷费雪',
      folioTitle: isEn ? 'LOANABLE FUNDS & FISHER' : '可贷资金与费雪效应',
      accentColor: '#2A5745',
      inactiveBg: '#D7D2B9',
      icon: <Scale className="w-3.5 h-3.5 shrink-0" />,
    },
  ];

  const bannerText = apPreview
    ? isEn
      ? apPreview.shiftSummary.en
      : apPreview.shiftSummary.zh
    : commitFlashActive && lastCommitSummary
      ? lastCommitSummary
      : null;

  const showCorrespondenceBanner = Boolean(bannerText || linkedCard);

  const activeTabIndex = Math.max(
    0,
    tabs.findIndex((t) => t.id === activeTab),
  );
  const activeTabSpec = tabs[activeTabIndex] ?? tabs[0];

  // Backing parchment sheets shift subtly depending on which sheet is pulled to the top of the stack
  const backSheetAStyle: React.CSSProperties =
    activeTabIndex === 0
      ? { transform: 'translate(5px, 4px) rotate(1.15deg)' }
      : activeTabIndex === 1
        ? { transform: 'translate(6px, 3px) rotate(-0.85deg)' }
        : { transform: 'translate(4px, 5px) rotate(1.35deg)' };
  const backSheetBStyle: React.CSSProperties =
    activeTabIndex === 0
      ? { transform: 'translate(9px, 8px) rotate(-0.95deg)' }
      : activeTabIndex === 1
        ? { transform: 'translate(9px, 7px) rotate(1.45deg)' }
        : { transform: 'translate(8px, 8px) rotate(-1.2deg)' };

  // INTERACTIVE WHENEVER OPEN: APClipboard clears resting hand cards above the fan so all tabs are
  // immediately clickable when hovering onto the board without vanishing or blocking hand cards!
  const isInteractive = !effectiveCollapsed;

  const hasPreviewRateDelta = Boolean(apPreview && Math.abs(apPreview.deltas.moneyMarketRate) > 0.05);
  const hasPreviewInfDelta = Boolean(
    apPreview &&
      (Math.abs(apPreview.deltas.inflationPct) > 0.15 ||
        Math.abs(apPreview.deltas.expectedInflation) > 0.15),
  );

  const handleCloseClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    audioDirector.playPaperSlide(false);
    if (onClose) {
      onClose();
    } else {
      onToggleCollapse?.();
    }
  };

  const handleSelectSheet = (tabId: ClipboardTab, idx: number) => {
    if (tabId !== activeTab) {
      audioDirector.playPageFlip(idx);
    }
    onTabChange(tabId);
  };

  return (
    <>
      {/* Persistent Far-Right-Edge Patinated-Bronze `< AP` / `> AP` Pull-Tab (Manual Open/Close Only) */}
      {onToggleCollapse && (
        <button
          type="button"
          hidden={hidden}
          onClick={(e) => {
            e.stopPropagation();
            audioDirector.playPaperSlide(effectiveCollapsed);
            if (!effectiveCollapsed && onClose) {
              onClose();
            } else {
              onToggleCollapse();
            }
          }}
          data-sound="off"
          aria-expanded={!effectiveCollapsed}
          data-testid="clipboard-collapse-btn"
          style={{ zIndex: 40, ...(hidden ? { display: 'none' } : {}) }}
          title={
            effectiveCollapsed
              ? isEn
                ? 'Open economic charts'
                : '展开经济图表'
              : isEn
                ? 'Close economic charts'
                : '收起经济图表'
          }
          className="ekon-btn-subtle pointer-events-auto fixed right-0 top-1/2 -translate-y-1/2 z-40 w-10 h-32 rounded-l-lg bg-[#0F1C1E] hover:bg-[#182B2E] border-y-2 border-l-2 border-[#A88B5D] text-[#EFE9DC] shadow-[-8px_6px_22px_rgba(0,0,0,0.74)] flex flex-col items-center justify-center gap-1.5 cursor-pointer select-none"
        >
          {effectiveCollapsed ? (
            <ChevronLeft className="w-5 h-5 text-[#D4BA8B]" />
          ) : (
            <ChevronRight className="w-5 h-5 text-[#D4BA8B]" />
          )}
          <span className="font-times font-bold text-xs tracking-[0.16em] text-[#D4BA8B]">
            <span style={{ writingMode: 'vertical-rl' }}>{isEn ? 'CHARTS' : '经济图表'}</span>
          </span>
          {pinnedByUser && !effectiveCollapsed && <Pin className="w-3.5 h-3.5 text-[#D4443B]" />}
        </button>
      )}

      {/* V3.8 LOOSE-LEAF AGED PARCHMENT DOSSIER STACK:
          Draws obliquely from behind the card, smoothly straightens parallel (0deg) so charts never distort,
          houses ALL economic content directly on the top parchment sheet, with stacked pages underneath
          and 3 physical binder index tabs emerging from behind the right edge! */}
      <aside
        aria-label={isEn ? 'Economic Charts' : '经济图表'}
        hidden={hidden}
        ref={(node) => {
          if (node) node.inert = effectiveCollapsed;
        }}
        data-testid="ap-clipboard"
        data-collapsed={effectiveCollapsed ? 'true' : 'false'}
        data-hidden={hidden ? 'true' : 'false'}
        data-paired={pairedWithCard && !effectiveCollapsed ? 'true' : 'false'}
        data-interactive={isInteractive ? 'true' : 'false'}
        data-macro-focus={macroFocus}
        data-active-sheet={activeTab}
        data-switch-duration="190ms"
        data-pen-write-nonce={penWriteNonce}
        onPointerEnter={!effectiveCollapsed ? onBoardPointerEnter : undefined}
        onPointerLeave={!effectiveCollapsed ? onBoardPointerLeave : undefined}
        onMouseEnter={!effectiveCollapsed ? onBoardPointerEnter : undefined}
        onMouseLeave={!effectiveCollapsed ? onBoardPointerLeave : undefined}
        style={{
          width: 'var(--ekon-pair-ap-w)',
          height: 'var(--ekon-pair-card-h)',
          maxWidth: 'calc(100vw - 96px)',
          zIndex: 19,
          top: 'var(--ekon-pair-top)',
          left: displayPaired ? 'var(--ekon-pair-ap-left)' : 'var(--ekon-solo-ap-left)',
          transitionProperty: 'left, top',
          transitionDuration: !effectiveCollapsed && drawPhase !== 'closed' ? '280ms' : '0ms',
          transitionTimingFunction: 'cubic-bezier(0.22, 1, 0.36, 1)',
          ...(hidden ? { display: 'none' } : {}),
        }}
        className={`fixed -translate-y-1/2 z-[19] select-none overflow-visible ${
          isInteractive ? 'pointer-events-auto' : 'pointer-events-none'
        }`}
      >
        <div
          onAnimationEnd={(e) => {
            if (
              e.target === e.currentTarget &&
              (e.animationName === 'parchmentDrawAndAlign' ||
                e.animationName === 'parchmentDrawSolo')
            ) {
              setDrawPhase((curr) => (curr === 'drawing' ? 'open' : curr));
            }
          }}
          className={`parchment-stack-stage relative w-full h-full will-change-transform ${stageClass}`}
        >
          {/* Underlying Parchment Sheet #3 (Bottom-most in stack) */}
          <div
            aria-hidden="true"
            style={backSheetBStyle}
            className="parchment-back-sheet pointer-events-none absolute inset-0 z-[2] rounded-[12px] bg-[#CDB487] border border-[#61482A]/85 shadow-[0_24px_54px_rgba(0,0,0,0.72)]"
          />

          {/* Underlying Parchment Sheet #2 (Middle in stack) */}
          <div
            aria-hidden="true"
            style={backSheetAStyle}
            className="parchment-back-sheet pointer-events-none absolute inset-0 z-[5] rounded-[12px] bg-[#DFCBA3] border border-[#735632]/85 shadow-[0_14px_34px_rgba(0,0,0,0.48)]"
          />

          {/* Physical Loose-Leaf Binder Index Tabs (no z-index on wrapper so inactive tabs z=8 tuck BEHIND top sheet z=12, while active tab z=15 merges seamlessly into the top sheet!) */}
          <div
            role="tablist"
            aria-orientation="vertical"
            aria-label={isEn ? 'Economic Chart Tabs' : '经济图表标签'}
            className="pointer-events-none absolute top-[26px] left-[calc(100%-8px)] flex flex-col gap-2.5"
          >
            {tabs.map((tab, idx) => {
              const isActive = activeTab === tab.id;
              const isCardRelated = linkedCard?.apChartTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleSelectSheet(tab.id, idx);
                  }}
                  onPointerEnter={() => {
                    if (!isActive) audioDirector.playHover((idx - 1) * 0.4);
                  }}
                  data-sound="off"
                  data-testid={`clipboard-tab-${tab.id}`}
                  title={tab.folioTitle}
                  style={{
                    backgroundColor: isActive ? '#ECE0C3' : tab.inactiveBg,
                    borderRightColor: tab.accentColor,
                    zIndex: isActive ? 15 : 8,
                  }}
                  className={`parchment-binder-tab pointer-events-auto relative flex flex-col items-center justify-center gap-1.5 w-[42px] py-3 pl-2.5 pr-1.5 rounded-r-[8px] border border-l-0 border-[#725531] border-r-[4px] cursor-pointer select-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#D4B782] ${
                    isActive
                      ? 'parchment-binder-tab-active text-[#1E150B]'
                      : 'parchment-binder-tab-inactive text-[#4B3A24] hover:text-[#1E150B]'
                  }`}
                >
                  {/* Subtle stitched crease near the colored outer binding strip */}
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-y-1.5 right-[2px] w-[1px] bg-[#7A5B32]/25"
                  />
                  <span
                    className="shrink-0"
                    style={{ color: isActive ? tab.accentColor : '#5D482D' }}
                  >
                    {tab.icon}
                  </span>
                  <span
                    className={`font-songti font-bold leading-none ${
                      isEn
                        ? 'font-times text-[10.5px] tracking-[0.12em] uppercase'
                        : 'text-[12.5px] tracking-[0.16em]'
                    }`}
                    style={{ writingMode: 'vertical-rl' }}
                  >
                    {tab.label}
                  </span>
                  {isCardRelated && (
                    <span
                      aria-hidden="true"
                      className="w-1.5 h-1.5 rounded-full shrink-0"
                      style={{ backgroundColor: tab.accentColor }}
                    />
                  )}
                </button>
              );
            })}
          </div>

          {/* Active Top Aged Parchment Sheet (Parallel / Upright 0deg — zero chart distortion!) */}
          <div
            key={`sheet-${activeTab}-${sheetSwapNonce}`}
            className={`parchment-dossier-sheet relative z-[12] w-full h-full flex flex-col rounded-[12px] border-[1.8px] border-[#755834] shadow-[0_26px_62px_rgba(0,0,0,0.82),inset_0_0_26px_rgba(104,74,36,0.2)] overflow-hidden min-h-0 ${
              sheetSwapNonce > 0 ? 'animate-parchment-sheet-pull' : ''
            } ${commitFlashActive ? 'animate-ap-sheet-glow' : ''}`}
          >
            {/* Subtle Aged Parchment Edge Wear, Corner Micro-Creases & Loose-Leaf Binder Holes Overlay */}
            <svg
              viewBox="0 0 440 540"
              preserveAspectRatio="none"
              className="pointer-events-none absolute inset-0 w-full h-full z-20"
              aria-hidden="true"
            >
              {/* Delicate worn inner archival hairline frame */}
              <rect
                x="7"
                y="7"
                width="426"
                height="526"
                rx="8"
                fill="none"
                stroke="#7A5C35"
                strokeOpacity="0.22"
                strokeWidth="1"
              />
              {/* Subtle diagonal corner micro-creases (top-right & bottom-left) */}
              <path
                d="M434,24 L398,52 M435,34 L410,54"
                stroke="#6E512E"
                strokeOpacity="0.22"
                strokeWidth="1.2"
                fill="none"
              />
              <path
                d="M10,486 L46,528 M12,498 L36,527"
                stroke="#6E512E"
                strokeOpacity="0.24"
                strokeWidth="1.2"
                fill="none"
              />
            </svg>

            {/* Left Loose-Leaf Binder Punched Holes with Brass Eyelets */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute left-[6px] top-0 bottom-0 z-20 flex flex-col justify-between py-[22%]"
            >
              <span className="w-[10px] h-[10px] rounded-full bg-[#1C1712]/80 ring-[1.5px] ring-[#9E8050] shadow-[inset_0_1px_2px_rgba(0,0,0,0.85)]" />
              <span className="w-[10px] h-[10px] rounded-full bg-[#1C1712]/80 ring-[1.5px] ring-[#9E8050] shadow-[inset_0_1px_2px_rgba(0,0,0,0.85)]" />
            </div>

            {/* Printed Header directly on the Parchment Sheet (Title + Close) */}
            <div className="relative z-10 pl-6 pr-2.5 pt-2 pb-1.5 [@media(max-height:780px)]:pt-1.5 [@media(max-height:780px)]:pb-1 border-b border-[#7B5D36]/35 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  aria-hidden="true"
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: activeTabSpec.accentColor }}
                />
                <span className="font-songti font-bold text-[13.5px] text-[#241A10] truncate">
                  {activeTabSpec.folioTitle}
                </span>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {(onClose || onToggleCollapse) && (
                  <button
                    type="button"
                    onClick={handleCloseClick}
                    data-testid="clipboard-close-btn"
                    aria-label={isEn ? 'Close Economic Charts' : '关闭经济图表'}
                    title={isEn ? 'Close Economic Charts' : '收起经济图表'}
                    className="ekon-btn-subtle p-1.5 rounded bg-[#E4D5B4]/85 hover:bg-[#8E1B16] border border-[#8A6B3F]/80 hover:border-[#8E1B16] text-[#3B2A16] hover:text-[#F7EFE0] cursor-pointer shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div
              data-testid="ap-clipboard-body"
              className="relative z-10 flex-1 min-h-0 pl-6 pr-3 py-2 [@media(max-height:780px)]:py-1.5 overflow-y-auto archival-scroll text-[#1A1612] flex flex-col justify-between"
            >
              {/* Explicit 1-to-1 Card <-> Policy Correspondence & Preview Banner */}
              {showCorrespondenceBanner && (
                <div
                  data-testid={
                    apPreview
                      ? 'ap-preview-banner'
                      : commitFlashActive && lastCommitSummary
                        ? 'ap-commit-banner'
                        : 'ap-linked-banner'
                  }
                  className={`mb-2 [@media(max-height:780px)]:mb-1 px-2.5 py-1.5 [@media(max-height:780px)]:py-1 rounded-sm border-2 text-xs font-songti font-bold leading-tight flex flex-col gap-0.5 shrink-0 ${
                    apPreview
                      ? 'border-dashed border-[#B45309] bg-[#FAF0D7]/90 text-[#6B2D04]'
                      : commitFlashActive && lastCommitSummary
                        ? 'border-solid border-[#967A52] bg-[#EFE4CC]/90 text-[#35250E]'
                        : 'border-solid border-[#8A7350]/80 bg-[#F3E9D3]/85 text-[#221B13]'
                  }`}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className={`px-1.5 py-0.5 rounded-sm text-[10px] font-times font-bold uppercase tracking-wider shrink-0 ${
                        apPreview
                          ? 'bg-[#B45309] text-[#F7F1E5]'
                          : commitFlashActive && lastCommitSummary
                            ? 'bg-[#8E1B16] text-[#F7F1E5]'
                            : 'bg-[#1A2F32] text-[#E8D9B8]'
                      }`}
                    >
                      {apPreview
                        ? isEn
                          ? 'PREVIEW'
                          : '预测'
                        : commitFlashActive && lastCommitSummary
                          ? isEn
                            ? 'APPLIED'
                            : '已生效'
                          : isEn
                            ? 'LINKED'
                            : '当前关联'}
                    </span>

                    {linkedCard && (
                      <span
                        data-testid="ap-linked-card-badge"
                        className="inline-flex items-center gap-1 text-[13px] font-songti font-bold text-[#1A140E] min-w-0 truncate"
                      >
                        <Link2 className="w-3.5 h-3.5 text-[#8E6A36] shrink-0" />
                        <span className="truncate">
                          {isEn ? `"${linkedCard.nameEn}"` : `关联卡牌「${linkedCard.nameZh}」`}
                        </span>
                        <span
                          className={`px-1 py-0.5 rounded-sm border text-[10px] leading-none font-bold shrink-0 ${
                            FRAME_BADGE_CLASS[linkedCard.frameType]
                          }`}
                        >
                          {isEn ? linkedCard.typeLabelEn : linkedCard.typeLabelZh}
                        </span>
                      </span>
                    )}
                  </div>

                  {bannerText ? (
                    <div
                      key={`banner-ink-${penWriteNonce}`}
                      className={`relative pb-0.5 text-[12.5px] leading-tight truncate pl-0.5 ${
                        penWriteNonce > 0 ? 'animate-ink-write' : ''
                      }`}
                      title={bannerText}
                    >
                      <span>{bannerText}</span>
                      {penWriteNonce > 0 && (
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute bottom-0 left-0.5 right-1 h-[1.5px] bg-[#B45309]/70 animate-ink-underline"
                        />
                      )}
                    </div>
                  ) : (
                    linkedCard &&
                    (linkedCard.apConceptTagZh || linkedCard.apConceptTagEn) && (
                      <div
                        key={`concept-ink-${penWriteNonce}`}
                        className={`text-[12px] font-medium text-[#4A3D2D] truncate pl-0.5 ${
                          penWriteNonce > 0 ? 'animate-ink-write' : ''
                        }`}
                      >
                        {isEn
                          ? `AP Concept: ${linkedCard.apConceptTagEn}`
                          : `经济学机制：${linkedCard.apConceptTagZh}`}
                      </div>
                    )
                  )}
                </div>
              )}

              {/* Main Single-Focus Dynamic Affected Chart Area (Zero Scroll & Zero Vertical Collision!) */}
              <div className="flex-1 min-h-0 flex flex-col justify-start [@media(min-height:820px)]:justify-center overflow-hidden">
                {activeTab === 'macro_dual' && (
                  <div className="flex flex-col gap-1.5">
                    {/* Focused Sub-View Pill Switcher (Auto-switches to card's directly affected chart!) */}
                    <div className="grid grid-cols-2 gap-1 p-0.5 rounded-sm bg-[#DFCFAF]/85 border border-[#A48B63] shrink-0">
                      <button
                        type="button"
                        onClick={() => onMacroFocusChange?.('money_market')}
                        data-testid="macro-focus-money-market"
                        aria-pressed={macroFocus === 'money_market'}
                        className={`ekon-btn-subtle !transition-none flex items-center justify-center gap-1 py-1 px-2 rounded-sm text-xs font-songti font-bold cursor-pointer ${
                          macroFocus === 'money_market'
                            ? 'bg-[#2B1F14] text-[#F5EFE2] shadow-sm'
                            : 'bg-transparent text-[#2B241C] hover:bg-[#EDE4D2]'
                        }`}
                      >
                        <TrendingUp className="w-3.5 h-3.5 shrink-0" />
                        <span>{isEn ? 'Money Market' : '货币市场 MS/MD'}</span>
                        {hasPreviewRateDelta && (
                          <span className="w-1.5 h-1.5 rounded-full bg-[#D97706] shrink-0" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => onMacroFocusChange?.('inflation')}
                        data-testid="macro-focus-inflation"
                        aria-pressed={macroFocus === 'inflation'}
                        className={`ekon-btn-subtle !transition-none flex items-center justify-center gap-1 py-1 px-2 rounded-sm text-xs font-songti font-bold cursor-pointer ${
                          macroFocus === 'inflation'
                            ? 'bg-[#2B1F14] text-[#F5EFE2] shadow-sm'
                            : 'bg-transparent text-[#2B241C] hover:bg-[#EDE4D2]'
                        }`}
                      >
                        <Activity className="w-3.5 h-3.5 shrink-0" />
                        <span>{isEn ? 'Inflation Path' : '模拟通胀轨迹'}</span>
                        {hasPreviewInfDelta && (
                          <span className="w-1.5 h-1.5 rounded-full bg-[#D97706] shrink-0" />
                        )}
                      </button>
                    </div>

                    {macroFocus === 'money_market' ? (
                      <MoneyMarketChartSVG
                        state={state}
                        lang={lang}
                        apPreview={apPreview}
                        commitFlash={commitFlashActive}
                        penWriteNonce={penWriteNonce}
                      />
                    ) : (
                      <InflationComparisonSVG
                        state={state}
                        lang={lang}
                        historicalRef={historicalRef}
                        apPreview={apPreview}
                        commitFlash={commitFlashActive}
                        penWriteNonce={penWriteNonce}
                      />
                    )}
                  </div>
                )}
                {activeTab === 't_account' && (
                  <TAccountPanel
                    state={state}
                    lang={lang}
                    apPreview={apPreview}
                    commitFlash={commitFlashActive}
                    penWriteNonce={penWriteNonce}
                  />
                )}
                {activeTab === 'fisher_lf' && (
                  <FisherAndLFPanel
                    state={state}
                    lang={lang}
                    apPreview={apPreview}
                    commitFlash={commitFlashActive}
                    penWriteNonce={penWriteNonce}
                  />
                )}
              </div>

              {/* Bottom Country-Mapped Macro Readout Strip (Inline hyperinflation highlight so zero extra height) */}
              <div className="mt-2 pt-1.5 [@media(max-height:780px)]:mt-1 [@media(max-height:780px)]:pt-1 border-t border-[#5A4226]/35 shrink-0">
                <div className="grid grid-cols-3 gap-1.5 text-center">
                  <div
                    className={`rounded-sm py-1 [@media(max-height:780px)]:py-0.5 px-1 border ${
                      state.macro.hyperinflationAlert
                        ? 'bg-[#8E1B16] border-[#C9483E] text-[#F5EFE2] alarm-pulse'
                        : 'bg-[#3D2B14]/[0.07] border-[#6E522F]/25'
                    }`}
                  >
                    <div
                      className={`text-[11px] font-songti font-bold flex items-center justify-center gap-1 ${
                        state.macro.hyperinflationAlert ? 'text-[#FFE8D9]' : 'text-[#3E362C]'
                      }`}
                    >
                      {state.macro.hyperinflationAlert && (
                        <AlertTriangle className="w-3 h-3 shrink-0" />
                      )}
                      <span>
                        {state.macro.hyperinflationAlert
                          ? isEn
                            ? 'HYPER π'
                            : '恶性通胀 π'
                          : isEn
                            ? 'CPI π'
                            : '年通胀 π'}
                      </span>
                    </div>
                    <div
                      className={`text-sm font-num font-bold leading-tight ${
                        state.macro.hyperinflationAlert
                          ? 'text-[#FFF7E6]'
                          : state.macro.inflationPct > 50
                            ? 'text-[#8E1B16]'
                            : 'text-[#1A1612]'
                      }`}
                    >
                      <OdometerNumber value={`${state.macro.inflationPct.toFixed(1)}%`} />
                    </div>
                  </div>
                  <div className="bg-[#3D2B14]/[0.07] border border-[#6E522F]/25 rounded-sm py-1 [@media(max-height:780px)]:py-0.5 px-1">
                    <div className="text-[11px] text-[#3E362C] font-songti font-bold">
                      {isEn ? 'Real GDP' : '实际 GDP'}
                    </div>
                    <div
                      className={`text-sm font-num font-bold leading-tight ${
                        state.macro.gdpGrowthPct < 0 ? 'text-[#8E1B16]' : 'text-[#1E5C3A]'
                      }`}
                    >
                      <OdometerNumber value={formatSigned(state.macro.gdpGrowthPct)} />
                    </div>
                  </div>
                  <div className="bg-[#3D2B14]/[0.07] border border-[#6E522F]/25 rounded-sm py-1 [@media(max-height:780px)]:py-0.5 px-1">
                    <div className="text-[11px] text-[#3E362C] font-songti font-bold">
                      {isEn ? 'Reserves RR' : '准备金率'}
                    </div>
                    <div
                      className={`text-sm font-num font-bold leading-tight ${
                        state.macro.reserveRatioPct < 8 ? 'text-[#8E1B16]' : 'text-[#1D3557]'
                      }`}
                    >
                      <OdometerNumber value={`${state.macro.reserveRatioPct.toFixed(1)}%`} />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </aside>
    </>
  );
};
