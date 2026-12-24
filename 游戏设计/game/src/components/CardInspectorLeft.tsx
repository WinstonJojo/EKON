import React, { useEffect, useRef, useState } from 'react';
import {
  Lock,
  AlertTriangle,
  Shield,
  Skull,
  TrendingUp,
  Landmark,
  Scale,
  ChevronRight,
} from 'lucide-react';
import { audioDirector } from '../audio/AudioDirector';
import type {
  APChartTab,
  CardDef,
  CardFrameType,
  CardId,
  EnemyRole,
  LanguageMode,
  MinionInstance,
  OngoingInstance,
  PlayValidation,
  StatKey,
} from '../engine/types';
import { CARD_CATALOG, CORRALITO_GATE_TOKEN, ENEMY_ROLE_SHORT_LABEL } from '../engine/cards';
import { getCardArtPath } from '../data/artManifest';

/** Same-zone card-to-card crossfade; keep in step with `--ekon-card-switch-ms` in index.css. */
const CARD_SWITCH_MS = 72;

export interface CardInspectorLeftProps {
  cardId: CardId | null;
  /** Force-hide the enlarged inspector (e.g. while selecting targets or choosing a policy to undo) */
  hidden?: boolean;
  practiceFace?: CardDef;
  lang: LanguageMode;
  validation?: PlayValidation | null;
  liveHp?: number | null;
  liveIncapacitated?: boolean;
  liveMinion?: MinionInstance | null;
  liveOngoing?: OngoingInstance | null;
  upcomingBadge?: string | null;
  /** True when the inspected card is a historically authentic event in Historical Mode */
  historicalEvent?: boolean;
  /** True during automatic enemy new-card reveal close-up */
  spotlightMode?: boolean;
  /** Top archival header banner shown during enemy new-card reveal */
  spotlightHeader?: string | null;
  /** Bottom threat briefing notice shown during enemy new-card reveal */
  spotlightNotice?: string | null;
  /** True when APClipboard is currently expanded alongside this inspector */
  apOpen?: boolean;
  /** True when CardInspectorLeft should sit in the center-paired left slot */
  pairAligned?: boolean;
  /** Recommended AP chart tab driven by this card */
  recommendedChartTab?: APChartTab | null;
  /** True when live dashed-curve projection is flowing into the AP panel */
  hasActivePreview?: boolean;
  /** Pause parallax tilt rAF loop when tabbed away */
  paused?: boolean;
  /** Disable parallax tilt when user prefers reduced motion */
  reducedMotion?: boolean;
  /** Allow hovering the card inspector & clicking the right-edge AP expand tab */
  interactive?: boolean;
  /** True when inspecting a board card in manual Tabletop view (forces 100% click-through & opposite-edge docking) */
  tabletopBoardInspect?: boolean;
  /** Far screen edge to dock onto during manual Tabletop board inspection */
  tabletopDockEdge?: 'left' | 'right' | null;
  /** True when the far-right AP pull-tab is rendered so right-edge docking clears it cleanly */
  hasApPullTab?: boolean;
  /** Explicitly toggle the paired AP Economic Board from the right edge of the card */
  onToggleApClipboard?: () => void;
  onInspectorPointerEnter?: () => void;
  onInspectorPointerLeave?: () => void;
}

const TYPE_RIBBON_PALETTE: Record<
  CardFrameType,
  { fillTop: string; fillBot: string; stroke: string; text: string }
> = {
  regime: {
    fillTop: '#1A3047',
    fillBot: '#0E1C2B',
    stroke: '#C4A675',
    text: '#F5EFE2',
  },
  policy: {
    fillTop: '#7D1914',
    fillBot: '#470D0A',
    stroke: '#C8AA7A',
    text: '#F7F1E5',
  },
  unit: {
    fillTop: '#1B3E35',
    fillBot: '#140f0e',
    stroke: '#C4A675',
    text: '#F5EFE2',
  },
  enemy_unit: {
    fillTop: '#541214',
    fillBot: '#290708',
    stroke: '#B89060',
    text: '#F5E6DC',
  },
  enemy_crisis: {
    fillTop: '#611212',
    fillBot: '#2E0707',
    stroke: '#BD9460',
    text: '#F5E6DC',
  },
  curse: {
    fillTop: '#301933',
    fillBot: '#170B1A',
    stroke: '#AE8D6B',
    text: '#EFE4EF',
  },
};

const AP_MODEL_LABEL: Record<APChartTab, { zh: string; en: string }> = {
  macro_dual: { zh: '货币市场 (MS/MD)', en: 'Money Market' },
  t_account: { zh: '银行 T 型账本', en: 'Bank T-Account' },
  fisher_lf: { zh: '可贷资金 · 费雪', en: 'Loanable Funds & Fisher' },
};

const ENEMY_ROLE_INSPECTOR_LABEL: Record<EnemyRole, { zh: string; en: string }> = ENEMY_ROLE_SHORT_LABEL;

function getStatFullLabel(stat: StatKey, isEn: boolean): string {
  if (isEn) return stat;
  return stat === 'CT' ? 'CT' : stat === 'FS' ? 'FS' : 'RO';
}

function prefersReducedMotion(): boolean {
  try {
    return (
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );
  } catch {
    return false;
  }
}

function resolveArtPath(cardId: CardId): string {
  if (cardId === 'ar2_corralito_gate') return getCardArtPath(cardId);
  return CARD_CATALOG[cardId]?.artPath ?? getCardArtPath(cardId);
}

/**
 * V3.7 Same-Height Center-Paired Archival Card Inspector:
 * - Strictly `pointer-events-none` and lifted cleanly above the 3D hand-card fan (`--ekon-pair-top`)
 * - Exact same height as compact zero-scroll APClipboard (`--ekon-pair-card-h`) with clean gap
 * - Crisp 0.25s (`250ms`) card-to-card artwork crossfade + warm-bronze reveal for instant hand sweeps
 * - Stays paired side-by-side when the user moves the cursor onto the interactive APClipboard
 */
export const CardInspectorLeft: React.FC<CardInspectorLeftProps> = ({
  cardId,
  hidden = false,
  practiceFace,
  lang,
  validation,
  liveHp,
  liveIncapacitated = false,
  liveMinion = null,
  liveOngoing = null,
  upcomingBadge,
  historicalEvent = false,
  spotlightMode = false,
  spotlightHeader = null,
  spotlightNotice = null,
  apOpen = false,
  pairAligned = false,
  recommendedChartTab = null,
  paused = false,
  reducedMotion = false,
  interactive = false,
  tabletopBoardInspect = false,
  tabletopDockEdge = null,
  hasApPullTab = false,
  onToggleApClipboard,
  onInspectorPointerEnter,
  onInspectorPointerLeave,
}) => {
  const isEn = lang === 'en';
  const activeCardId: CardId | null = hidden ? null : cardId;
  const effectiveInteractive = interactive && !tabletopBoardInspect;
  const isTabletopEdgeDocked = Boolean(
    tabletopBoardInspect && !apOpen && !pairAligned && !spotlightMode,
  );
  const resolvedDockEdge: 'left' | 'right' = tabletopDockEdge ?? 'left';
  const prevCardIdRef = useRef<CardId | null>(null);
  const dissolveTimerRef = useRef<number | null>(null);
  const [swapSheenKey, setSwapSheenKey] = useState<number>(0);
  const [isFreshEntrance, setIsFreshEntrance] = useState<boolean>(true);
  const [dissolvingArt, setDissolvingArt] = useState<{ key: number; path: string } | null>(null);

  // Subtle Parallax Ticket cursor tilt (<= ±3.8° damped rAF, strictly matte bronze sheen).
  // Mutates DOM transform & gradient directly via refs — ZERO React re-renders per frame,
  // auto-stops when settled, and halts completely when background-paused!
  const cardRootRef = useRef<HTMLDivElement | null>(null);
  const sheenRef = useRef<HTMLDivElement | null>(null);
  const apOpenRef = useRef<boolean>(apOpen);
  apOpenRef.current = apOpen;
  const tabletopDockedRef = useRef<boolean>(isTabletopEdgeDocked);
  tabletopDockedRef.current = isTabletopEdgeDocked;
  const targetTiltRef = useRef({ rx: 0, ry: 0, sx: 50, sy: 35 });
  const currentTiltRef = useRef({ rx: 0, ry: 0, sx: 50, sy: 35 });

  useEffect(() => {
    const prev = prevCardIdRef.current;
    if (activeCardId && !prev) {
      setIsFreshEntrance(true);
      setDissolvingArt(null);
    } else if (activeCardId && prev && activeCardId !== prev) {
      setIsFreshEntrance(false);
      setSwapSheenKey((k) => {
        const nextKey = k + 1;
        setDissolvingArt({ key: nextKey, path: resolveArtPath(prev) });
        return nextKey;
      });
      if (dissolveTimerRef.current !== null) {
        window.clearTimeout(dissolveTimerRef.current);
      }
      dissolveTimerRef.current = window.setTimeout(() => {
        setDissolvingArt(null);
        dissolveTimerRef.current = null;
      }, CARD_SWITCH_MS + 10);
    } else if (!activeCardId) {
      setDissolvingArt(null);
    }
    prevCardIdRef.current = activeCardId;
    return () => {
      if (dissolveTimerRef.current !== null && !activeCardId) {
        window.clearTimeout(dissolveTimerRef.current);
        dissolveTimerRef.current = null;
      }
    };
  }, [activeCardId]);

  useEffect(() => {
    return () => {
      if (dissolveTimerRef.current !== null) {
        window.clearTimeout(dissolveTimerRef.current);
        dissolveTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const applyTiltToDom = (rx: number, ry: number, sx: number, sy: number) => {
      if (cardRootRef.current) {
        cardRootRef.current.style.transform = `perspective(1020px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg)`;
      }
      if (sheenRef.current) {
        sheenRef.current.style.background = `radial-gradient(circle at ${sx.toFixed(1)}% ${sy.toFixed(1)}%, rgba(232,211,172,0.13) 0%, rgba(180,152,107,0.04) 36%, transparent 68%)`;
      }
    };

    if (!activeCardId || reducedMotion || prefersReducedMotion()) {
      targetTiltRef.current = { rx: 0, ry: 0, sx: 50, sy: 35 };
      currentTiltRef.current = { rx: 0, ry: 0, sx: 50, sy: 35 };
      applyTiltToDom(0, 0, 50, 35);
      return;
    }

    if (paused) {
      return;
    }

    // Ensure freshly mounted card reflects current damped tilt immediately
    applyTiltToDom(
      currentTiltRef.current.rx,
      currentTiltRef.current.ry,
      currentTiltRef.current.sx,
      currentTiltRef.current.sy,
    );

    let rafId = 0;

    const step = () => {
      rafId = 0;
      const c = currentTiltRef.current;
      const t = targetTiltRef.current;
      const dx = t.rx - c.rx;
      const dy = t.ry - c.ry;
      const dsx = t.sx - c.sx;
      const dsy = t.sy - c.sy;
      if (
        Math.abs(dx) > 0.02 ||
        Math.abs(dy) > 0.02 ||
        Math.abs(dsx) > 0.05 ||
        Math.abs(dsy) > 0.05
      ) {
        c.rx += dx * 0.12;
        c.ry += dy * 0.12;
        c.sx += dsx * 0.12;
        c.sy += dsy * 0.12;
        applyTiltToDom(c.rx, c.ry, c.sx, c.sy);
        rafId = window.requestAnimationFrame(step);
      } else {
        c.rx = t.rx;
        c.ry = t.ry;
        c.sx = t.sx;
        c.sy = t.sy;
        applyTiltToDom(c.rx, c.ry, c.sx, c.sy);
      }
    };

    const scheduleStep = () => {
      if (rafId === 0) {
        rafId = window.requestAnimationFrame(step);
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const vw = Math.max(1, window.innerWidth);
      const vh = Math.max(1, window.innerHeight);
      const nx = (e.clientX / vw) * 2 - 1;
      const ny = (e.clientY / vh) * 2 - 1;
      // Gently damp tilt while paired flush against APClipboard or docked at viewport edge in Tabletop
      const pairedDamp = apOpenRef.current ? 0.42 : tabletopDockedRef.current ? 0.32 : 1;
      const maxRx = 3.6 * pairedDamp;
      const maxRy = 3.8 * pairedDamp;
      targetTiltRef.current = {
        rx: Math.max(-maxRx, Math.min(maxRx, -ny * 3.2 * pairedDamp)),
        ry: Math.max(-maxRy, Math.min(maxRy, nx * 3.6 * pairedDamp)),
        sx: Math.max(18, Math.min(82, 50 + nx * 24)),
        sy: Math.max(14, Math.min(72, 36 + ny * 18)),
      };
      scheduleStep();
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      if (rafId !== 0) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, [activeCardId, paused, reducedMotion]);

  if (!activeCardId) return null;

  const isToken = activeCardId === 'ar2_corralito_gate';
  const def = !isToken ? practiceFace ?? CARD_CATALOG[activeCardId] : null;

  const frameType: CardFrameType = def ? def.frameType : 'unit';
  const ribbonColors = TYPE_RIBBON_PALETTE[frameType] ?? TYPE_RIBBON_PALETTE.policy;
  const artPath = def?.artPath ?? getCardArtPath(activeCardId);

  const titlePrimary = def
    ? isEn
      ? def.name.en
      : def.name.zh
    : isEn
      ? CORRALITO_GATE_TOKEN.name.en
      : CORRALITO_GATE_TOKEN.name.zh;

  const titleSubtitle = def
    ? isEn
      ? def.subtitle.en
      : def.name.en.toUpperCase()
    : isEn
      ? 'WITHDRAWAL BARRIER'
      : 'CORRALITO GATE';

  const typeLabelText = def
    ? isEn
      ? def.typeLabel.en
      : def.typeLabel.zh
    : isEn
      ? 'UNIT'
      : '机构';

  const effectLines: string[] = def
    ? isEn
      ? def.effectLinesEn?.length
        ? def.effectLinesEn
        : def.effectSummary.en.split('\n').filter(Boolean)
      : def.effectLinesZh?.length
        ? def.effectLinesZh
        : def.effectSummary.zh.split('\n').filter(Boolean)
    : isEn
      ? CORRALITO_GATE_TOKEN.effectLinesEn ?? ['18 HP shield guarding Financial Stability (FS)']
      : CORRALITO_GATE_TOKEN.effectLinesZh ?? ['18 点 FS 护盾，优先抵挡 FS 伤害'];

  const historyText = def
    ? isEn
      ? def.historyNote.en
      : def.historyNote.zh
    : isEn
      ? CORRALITO_GATE_TOKEN.historyNote?.en ??
        'In December 2001, Argentina froze bank cash withdrawals at 250 pesos per week to halt the bank run.'
      : CORRALITO_GATE_TOKEN.historyNote?.zh ??
        '2001 年 12 月，阿根廷将每周银行提现上限设定为 250 比索，以行政手段阻断储户挤兑。';

  const linkedTab: APChartTab = recommendedChartTab ?? def?.apChartTab ?? 't_account';
  const linkedModelInfo = AP_MODEL_LABEL[linkedTab];
  const LinkedModelIcon =
    linkedTab === 'macro_dual' ? TrendingUp : linkedTab === 't_account' ? Landmark : Scale;

  const costEntries = def
    ? (Object.entries(def.cost).filter(([, v]) => (v ?? 0) > 0) as Array<[StatKey, number]>)
    : [];
  const isEnemyCard = frameType === 'enemy_unit' || frameType === 'enemy_crisis';
  const isIncapacitated = Boolean(isEnemyCard && (liveIncapacitated || liveMinion?.incapacitated));
  const unitHp = isIncapacitated
    ? 0
    : (liveHp ?? liveMinion?.hp ?? def?.minionSpec?.hp ?? (isToken ? CORRALITO_GATE_TOKEN.hp : null));
  const guardStat = liveMinion?.guardStat ?? def?.minionSpec?.guardStat ?? (isToken ? 'FS' : undefined);
  const hasTaunt = Boolean(liveMinion?.tauntBoss ?? def?.minionSpec?.tauntBoss) && !isIncapacitated;
  const enemyRole = liveMinion?.enemyRole ?? def?.enemyRole ?? def?.minionSpec?.enemyRole;
  const enemyRoleText =
    enemyRole
      ? isEn
        ? ENEMY_ROLE_INSPECTOR_LABEL[enemyRole].en
        : ENEMY_ROLE_INSPECTOR_LABEL[enemyRole].zh
      : null;
  const retaliateDmg = liveMinion?.retaliateDamage ?? def?.minionSpec?.retaliateDamage ?? 0;
  const autoStrikeDmg = def?.minionSpec?.turnEnd?.autoStrikeLowestEnemy ?? 0;
  const projectTarget = liveOngoing?.projectTarget ?? def?.projectSpec?.targetSteps ?? 0;
  const projectProgress = liveOngoing?.projectProgress ?? 0;
  const projectCompleted = Boolean(liveOngoing?.projectCompleted);
  const projectStalled = Boolean(liveOngoing?.projectStalled);
  const liveEscalation = !isIncapacitated ? (liveMinion?.escalatedBonus ?? 0) : 0;
  const liveAuraBuff = !isIncapacitated ? (liveMinion?.auraBuffBonus ?? 0) : 0;

  const isBlocked = Boolean(validation && !validation.playable && !validation.needsRegimeReplace && validation.reasonText);

  // Proportional typography driven by `--ekon-pair-card-h` so text scales 1:1 with the card frame.
  const hVar = 'var(--ekon-pair-card-h)';
  const titleLen = titlePrimary.length;
  const headerTitleClass = isEn
    ? titleLen > 16
      ? 'font-times tracking-[0.02em] uppercase'
      : titleLen > 12
        ? 'font-times tracking-[0.03em] uppercase'
        : 'font-times tracking-[0.04em] uppercase'
    : titleLen >= 7
      ? 'font-songti tracking-[0.02em]'
      : titleLen === 6
        ? 'font-songti tracking-[0.03em]'
        : titleLen === 5
          ? 'font-songti tracking-[0.05em]'
          : 'font-songti tracking-[0.06em]';
  const headerTitleStyle: React.CSSProperties = {
    fontSize: `calc(${hVar} * ${
      isEn
        ? titleLen > 16
          ? 0.041
          : titleLen > 12
            ? 0.046
            : 0.052
        : titleLen >= 7
          ? 0.048
          : titleLen === 6
            ? 0.054
            : titleLen === 5
              ? 0.06
              : 0.068
    })`,
  };

  const lineCount = effectLines.length;
  const totalEffectChars = effectLines.reduce((acc, s) => acc + s.length, 0);
  const isUltraDense =
    lineCount >= 5 ||
    (lineCount >= 4 &&
      (totalEffectChars > (isEn ? 148 : 76) || historyText.length > (isEn ? 320 : 134)));
  const isMediumDense = !isUltraDense && (lineCount >= 4 || historyText.length > (isEn ? 280 : 114));

  const effectSizeClass = isEn ? 'font-times' : 'font-songti';
  const effectSizeStyle: React.CSSProperties = {
    fontSize: `calc(${hVar} * ${
      isEn
        ? isUltraDense
          ? 0.031
          : isMediumDense
            ? 0.035
            : 0.039
        : isUltraDense
          ? 0.034
          : isMediumDense
            ? 0.0385
            : 0.043
    })`,
    lineHeight: isEn
      ? isUltraDense
        ? 1.22
        : isMediumDense
          ? 1.26
          : 1.3
      : isUltraDense
        ? 1.24
        : isMediumDense
          ? 1.28
          : 1.32,
  };

  const historySizeClass = isEn ? 'font-times' : 'font-kaiti';
  const historySizeStyle: React.CSSProperties = {
    fontSize: `calc(${hVar} * ${
      isEn
        ? isUltraDense
          ? 0.025
          : isMediumDense
            ? 0.027
            : 0.029
        : isUltraDense
          ? 0.027
          : isMediumDense
            ? 0.0295
            : 0.032
    })`,
    lineHeight: isEn ? 1.3 : 1.34,
  };

  const entranceAnimClass = spotlightMode
    ? 'animate-enemy-spotlight-enter'
    : isFreshEntrance
      ? isTabletopEdgeDocked && resolvedDockEdge === 'right'
        ? 'animate-inspector-enter-right'
        : 'animate-inspector-enter'
      : '';

  const hasTopUpcomingBanner = Boolean(!spotlightMode && upcomingBadge);
  const dockedTopStyle = hasTopUpcomingBanner
    ? 'calc(clamp(136px, 15.6vh, 150px) + 46px + var(--ekon-pair-card-h) / 2)'
    : 'calc(clamp(136px, 15.6vh, 150px) + var(--ekon-pair-card-h) / 2)';

  const containerStyle: React.CSSProperties = isTabletopEdgeDocked
    ? {
        top: dockedTopStyle,
        ...(resolvedDockEdge === 'right'
          ? {
              left: 'auto',
              right: hasApPullTab
                ? 'var(--ekon-tabletop-dock-right)'
                : 'var(--ekon-tabletop-dock-left)',
            }
          : {
              left: 'var(--ekon-tabletop-dock-left)',
              right: 'auto',
            }),
        transitionProperty: 'opacity',
        transitionDuration: reducedMotion ? '0ms' : `${CARD_SWITCH_MS}ms`,
        transitionTimingFunction: 'cubic-bezier(0.22, 1, 0.36, 1)',
      }
    : {
        top: 'var(--ekon-pair-top)',
        left: pairAligned ? 'var(--ekon-pair-card-left)' : 'var(--ekon-solo-card-left)',
        right: 'auto',
        transitionProperty: 'left, top, opacity',
        transitionDuration: reducedMotion ? '0ms' : '300ms',
        transitionTimingFunction: 'cubic-bezier(0.22, 1, 0.36, 1)',
      };

  return (
    <div
      className={`${effectiveInteractive ? 'pointer-events-auto' : 'pointer-events-none'} fixed -translate-y-1/2 z-30 will-change-transform ${entranceAnimClass}`}
      style={containerStyle}
      onPointerEnter={effectiveInteractive ? onInspectorPointerEnter : undefined}
      onPointerLeave={effectiveInteractive ? onInspectorPointerLeave : undefined}
      onMouseEnter={effectiveInteractive ? onInspectorPointerEnter : undefined}
      onMouseLeave={effectiveInteractive ? onInspectorPointerLeave : undefined}
      data-testid="card-inspector"
      data-paired={apOpen ? 'true' : 'false'}
      data-spotlight={spotlightMode ? 'true' : 'false'}
      data-tabletop-inspect={tabletopBoardInspect ? 'true' : 'false'}
      data-dock-edge={isTabletopEdgeDocked ? resolvedDockEdge : pairAligned ? 'paired' : 'solo'}
      data-switch-duration={`${CARD_SWITCH_MS}ms`}
    >
      {/* Pull the chart stack out from behind the card. */}
      {!tabletopBoardInspect && onToggleApClipboard && !practiceFace && !apOpen && !spotlightMode && (
        <button
          type="button"
          onPointerDown={(e) => {
            e.stopPropagation();
          }}
          onClick={(e) => {
            e.stopPropagation();
            audioDirector.playPaperSlide(true);
            onToggleApClipboard();
          }}
          onPointerEnter={() => {
            onInspectorPointerEnter?.();
            audioDirector.playHover(0.35);
          }}
          data-sound="off"
          data-testid="card-expand-ap-btn"
          aria-expanded={false}
          title={
            isEn
              ? 'Open macroeconomic charts (stays open when switching cards)'
              : '展开宏观经济图表（切换卡牌时保持打开）'
          }
          className="parchment-peek-slip pointer-events-auto group absolute top-[6px] bottom-[-6px] left-[22%] right-[-42px] z-0 rounded-[14px] cursor-pointer select-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#D4B782]"
        >
          {/* Sheet 3 (Bottom-most darkened aged parchment layer in the stack) */}
          <span
            aria-hidden="true"
            className="parchment-peek-layer-3 pointer-events-none absolute inset-0 rounded-[14px] bg-[#CDB487] border border-[#614729]/80 shadow-[6px_12px_22px_rgba(0,0,0,0.62)]"
          />

          {/* Sheet 2 (Middle aged parchment layer with subtle offset) */}
          <span
            aria-hidden="true"
            className="parchment-peek-layer-2 pointer-events-none absolute inset-0 rounded-[14px] bg-[#DFCBA3] border border-[#6E512E]/85 shadow-[4px_9px_16px_rgba(0,0,0,0.45)]"
          />

          {/* Three Mini Binder Index Tab Tips peeking out from behind the top parchment sheet */}
          <span
            aria-hidden="true"
            className="parchment-peek-tabs pointer-events-none absolute top-[26px] right-[-8px] flex flex-col gap-2"
          >
            <span className="block w-3 h-11 rounded-r-[4px] bg-[#E3D1AC] border border-l-0 border-[#735531] border-r-[3px] border-r-[#8E1B16] shadow-[2px_3px_6px_rgba(0,0,0,0.42)]" />
            <span className="block w-2.5 h-11 rounded-r-[4px] bg-[#D8CFBA] border border-l-0 border-[#6E5535] border-r-[3px] border-r-[#234B6E] shadow-[2px_3px_6px_rgba(0,0,0,0.42)]" />
            <span className="block w-2.5 h-11 rounded-r-[4px] bg-[#D6D0B8] border border-l-0 border-[#6A5434] border-r-[3px] border-r-[#2A5745] shadow-[2px_3px_6px_rgba(0,0,0,0.42)]" />
          </span>

          {/* Sheet 1 (Top peeking parchment sheet — worn deckled silhouette + micro-creases) */}
          <svg
            viewBox="0 0 240 420"
            preserveAspectRatio="none"
            className="parchment-peek-layer-1 pointer-events-none absolute inset-0 w-full h-full drop-shadow-[5px_11px_18px_rgba(0,0,0,0.6)]"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="peekParchmentFill" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#F5ECD7" />
                <stop offset="52%" stopColor="#E9DCBE" />
                <stop offset="100%" stopColor="#D7C39A" />
              </linearGradient>
              <linearGradient id="peekParchmentEdgeShade" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="#6B4F2C" stopOpacity="0.28" />
                <stop offset="72%" stopColor="#8A693C" stopOpacity="0.04" />
                <stop offset="94%" stopColor="#8A693C" stopOpacity="0.16" />
                <stop offset="100%" stopColor="#4A351D" stopOpacity="0.34" />
              </linearGradient>
            </defs>
            {/* Slightly worn archival paper edge with subtle deckled nicks on right rim */}
            <path
              d="M16,4 L220,4 Q236,4 236,20 L236,78 L234,84 L236.5,91 L236,192 L233.5,197 L236,204 L235.5,318 L233.8,324 L236,331 L236,400 Q236,416 220,416 L16,416 Q4,416 4,400 L4,20 Q4,4 16,4 Z"
              fill="url(#peekParchmentFill)"
              stroke="#6B5130"
              strokeWidth="2.4"
            />
            <path
              d="M16,4 L220,4 Q236,4 236,20 L236,400 Q236,416 220,416 L16,416 Q4,416 4,400 L4,20 Q4,4 16,4 Z"
              fill="url(#peekParchmentEdgeShade)"
            />
            {/* Delicate diagonal micro-creases & aged fold marks along the peeking margin */}
            <path
              d="M235,34 L206,58 M235,44 L216,60"
              stroke="#7A5C35"
              strokeOpacity="0.28"
              strokeWidth="1.2"
              fill="none"
            />
            <path
              d="M234,344 L202,382 M235,358 L214,386"
              stroke="#7A5C35"
              strokeOpacity="0.32"
              strokeWidth="1.3"
              fill="none"
            />
            <path
              d="M225,110 Q221,168 226,238 Q223,280 227,316"
              stroke="#8A6B40"
              strokeOpacity="0.18"
              strokeWidth="1.1"
              fill="none"
            />
          </svg>

          {/* Inked Vertical Archival Marginalia Stamp visible on the peeking right edge */}
          <span className="parchment-peek-layer-1 pointer-events-none absolute right-[7px] top-1/2 -translate-y-1/2 flex flex-col items-center gap-1.5 text-[#4A341B] group-hover:text-[#7D1D16] transition-colors">
            <ChevronRight className="w-4 h-4 transition-transform duration-150 group-hover:translate-x-0.5" />
            <span className="font-kaiti font-bold text-[12px] tracking-[0.18em] leading-none">
              {isEn ? (
                <span className="font-times text-[10.5px] uppercase tracking-[0.14em]" style={{ writingMode: 'vertical-rl' }}>
                  ECONOMIC CHARTS
                </span>
              ) : (
                <span style={{ writingMode: 'vertical-rl' }}>经济图表</span>
              )}
            </span>
          </span>
        </button>
      )}
      {/* Solemn Crimson-Brass Archival Reveal Banner for Newly Deployed Enemy Cards */}
      {spotlightMode && spotlightHeader && (
        <div
          data-testid="enemy-spotlight-banner"
          className="pointer-events-none absolute bottom-full mb-2.5 left-0 right-0 z-20 hud-ui hud-panel hud-notice px-3.5 py-2 flex items-center gap-2"
        >
          <Skull className="w-4 h-4 text-[#F07A6E] shrink-0" />
          <span className="truncate">{spotlightHeader}</span>
        </div>
      )}

      {/* Optional Enemy Next-Action Banner anchored cleanly ABOVE card without shifting vertical center */}
      {!spotlightMode && upcomingBadge && (
        <div className="pointer-events-none absolute bottom-full mb-2 left-0 right-0 z-20 hud-ui hud-panel hud-notice px-3 py-1.5 flex items-center gap-2">
          <Skull className="w-4 h-4 text-[#E8695E] shrink-0" />
          <span className="truncate">{upcomingBadge}</span>
        </div>
      )}

      {/* V3.6 SAME-HEIGHT, CENTER-PAIRED BORDERLESS 2:3 COLLECTOR CARD (above the leaves behind it) */}
      <div
        ref={cardRootRef}
        data-historical-event={historicalEvent && !spotlightMode ? 'true' : undefined}
        className={`pointer-events-none relative z-10 rounded-[5px] overflow-hidden vellum-card-base select-none will-change-transform ${
          spotlightMode
            ? 'shadow-[0_32px_82px_rgba(0,0,0,0.96),0_0_26px_rgba(164,34,26,0.48)] ring-2 ring-inset ring-[#D95C4E]/90'
            : historicalEvent
              ? 'ekon-historical-gold-edge ring-2 ring-inset ring-[#E5C16B]/90'
              : apOpen
                ? 'shadow-[8px_24px_58px_rgba(0,0,0,0.92),4px_0_16px_rgba(18,12,6,0.72)] ring-2 ring-inset ring-[#C4A675]/75'
                : 'shadow-[0_28px_68px_rgba(0,0,0,0.94),0_6px_20px_rgba(0,0,0,0.78)] ring-2 ring-inset ring-[#C4A675]/65'
        }`}
        style={{
          width: 'var(--ekon-pair-card-w)',
          height: 'var(--ekon-pair-card-h)',
          transform: 'perspective(1020px) rotateX(0.00deg) rotateY(0.00deg)',
          transformStyle: 'preserve-3d',
        }}
      >
        {/* 1. FULL-BLEED UNIQUE OIL PAINTING ARTWORK (Top 48%) with 1.5s Crossfade Dissolve */}
        <div className="absolute inset-x-0 top-0 h-[48%] overflow-hidden">
          <img
            src={artPath}
            alt={titlePrimary}
            className="w-full h-full object-cover object-center scale-[1.03]"
          />
          {dissolvingArt && (
            <img
              key={dissolvingArt.key}
              src={dissolvingArt.path}
              alt=""
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 w-full h-full object-cover object-center scale-[1.03] animate-card-art-dissolve"
            />
          )}
          <div
            className="absolute inset-0"
            style={{
              background:
                'linear-gradient(180deg, rgba(10,8,6,0.9) 0%, rgba(13,11,9,0.58) 28%, rgba(14,12,10,0.12) 56%, rgba(18,14,10,0.34) 84%, rgba(22,17,12,0.64) 100%)',
            }}
          />
          <div
            className="absolute inset-0"
            style={{
              background:
                'radial-gradient(ellipse at 52% 48%, transparent 52%, rgba(12,10,8,0.64) 100%)',
            }}
          />
        </div>

        {/* 2. ORGANIC FEATHERED TRANSITION INTO DIGNIFIED SOVEREIGN-BOND VELLUM (Bottom 58.5%, GPU-composited zero SVG blur!) */}
        <div className="absolute inset-x-0 bottom-0 h-[58.5%] pointer-events-none">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 -top-[26px] h-[34px]"
            style={{
              background:
                'linear-gradient(180deg, rgba(234,224,201,0) 0%, rgba(234,224,201,0.34) 48%, rgba(230,218,194,0.86) 86%, rgba(226,212,183,0.98) 100%)',
            }}
          />
          <svg
            viewBox="0 0 320 40"
            preserveAspectRatio="none"
            className="relative w-full h-[34px] block -mt-[19px]"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="vellumMistGradV36" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#EAE0C9" stopOpacity="0" />
                <stop offset="55%" stopColor="#EAE0C9" stopOpacity="0.48" />
                <stop offset="100%" stopColor="#E6DAC2" stopOpacity="0.92" />
              </linearGradient>
              <linearGradient id="vellumFadeGradV36" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#E6DAC2" stopOpacity="0.18" />
                <stop offset="52%" stopColor="#E6DAC2" stopOpacity="0.86" />
                <stop offset="100%" stopColor="#E2D4B7" stopOpacity="1" />
              </linearGradient>
            </defs>
            <path
              d="M-10,20 C28,11 60,25 98,16 C138,7 174,23 212,15 C250,8 286,22 330,13 L330,42 L-10,42 Z"
              fill="url(#vellumMistGradV36)"
            />
            <path
              d="M-10,26 C22,19 48,28 82,22 C116,16 148,27 184,21 C222,15 258,26 292,20 C308,17 320,22 330,19 L330,42 L-10,42 Z"
              fill="url(#vellumFadeGradV36)"
            />
          </svg>

          <div className="relative w-full h-[calc(100%-15px)] vellum-card-base overflow-hidden">
            <svg
              className="absolute inset-0 w-full h-full opacity-[0.09] mix-blend-multiply"
              viewBox="0 0 320 180"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <path
                d="M0,24 Q80,6 160,24 T320,24 M0,48 Q80,30 160,48 T320,48 M0,72 Q80,54 160,72 T320,72 M0,96 Q80,78 160,96 T320,96 M0,120 Q80,102 160,120 T320,120 M0,144 Q80,126 160,144 T320,144"
                fill="none"
                stroke="#5A4326"
                strokeWidth="1.05"
              />
            </svg>
            <div
              className="absolute inset-0"
              style={{
                background:
                  'radial-gradient(ellipse at 50% 42%, transparent 56%, rgba(76,54,28,0.28) 100%)',
              }}
            />
          </div>
        </div>

        {/* 3. TOP-LEFT ART-DECO VERTICAL TYPE RIBBON */}
        <div
          className="absolute top-0 z-20 drop-shadow-[0_6px_14px_rgba(0,0,0,0.78)]"
          style={{ left: `calc(${hVar} * 0.028)` }}
        >
          <svg
            viewBox="0 0 48 84"
            className="block"
            style={{ width: `calc(${hVar} * 0.11)`, height: `calc(${hVar} * 0.195)` }}
            aria-hidden="true"
          >
            <defs>
              <linearGradient id={`ribbon-v36-${frameType}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={ribbonColors.fillTop} />
                <stop offset="100%" stopColor={ribbonColors.fillBot} />
              </linearGradient>
            </defs>
            <path
              d="M2,0 L46,0 L46,65 L24,80 L2,65 Z"
              fill={`url(#ribbon-v36-${frameType})`}
              stroke={ribbonColors.stroke}
              strokeWidth="2.5"
            />
            <path
              d="M7,2.5 L41,2.5 L41,61.5 L24,73.5 L7,61.5 Z"
              fill="none"
              stroke={ribbonColors.stroke}
              strokeOpacity="0.65"
              strokeWidth="1.3"
            />
          </svg>
          <div
            className="absolute inset-0 pt-[10%] pb-[24%] flex flex-col items-center justify-center text-center"
            style={{ color: ribbonColors.text }}
          >
            {isEn ? (
              <span
                className="font-times font-bold tracking-[0.14em] uppercase leading-none whitespace-nowrap -rotate-90"
                style={{ fontSize: `calc(${hVar} * 0.026)` }}
              >
                {typeLabelText}
              </span>
            ) : (
              <span
                className="font-songti font-bold leading-[1.14] tracking-normal"
                style={{ fontSize: `calc(${hVar} * 0.044)` }}
              >
                {typeLabelText.split('').map((ch, i) => (
                  <span key={i} className="block">
                    {ch}
                  </span>
                ))}
              </span>
            )}
          </div>
        </div>

        {/* 4. TOP-CENTER INTEGRATED HEADER */}
        <div
          key={`hdr-${swapSheenKey}`}
          className={`absolute inset-x-0 z-20 text-center ${
            swapSheenKey > 0 ? 'animate-card-switch-reveal' : ''
          }`}
          style={{
            top: `calc(${hVar} * 0.022)`,
            paddingLeft: `calc(${hVar} * 0.148)`,
            paddingRight: `calc(${hVar} * 0.03)`,
          }}
        >
          <h3
            className={`${headerTitleClass} font-bold text-[#F7F2E7] leading-[1.08] drop-shadow-[0_3px_10px_rgba(0,0,0,0.98)]`}
            style={headerTitleStyle}
          >
            {titlePrimary}
          </h3>

          <div
            className="flex items-center justify-center gap-2"
            style={{ marginTop: `calc(${hVar} * 0.008)` }}
          >
            <span className="h-[1.5px] flex-1 max-w-[30px] bg-gradient-to-r from-transparent to-[#C4A675]/90" />
            <span
              className="font-times font-bold tracking-[0.12em] text-[#E6D9BE] uppercase truncate drop-shadow"
              style={{ fontSize: `calc(${hVar} * 0.0275)` }}
            >
              {titleSubtitle}
            </span>
            <span className="h-[1.5px] flex-1 max-w-[30px] bg-gradient-to-l from-transparent to-[#C4A675]/90" />
          </div>

          {historicalEvent && !spotlightMode && (
            <div
              data-testid="inspector-historical-badge"
              className="inline-flex items-center gap-1 rounded-sm bg-[#161008]/78 border border-[#E2BE6B]/65 text-[#F4D992] shadow-[0_2px_8px_rgba(0,0,0,0.65)]"
              style={{
                marginTop: `calc(${hVar} * 0.01)`,
                padding: `calc(${hVar} * 0.004) calc(${hVar} * 0.016)`,
              }}
            >
              <span
                aria-hidden="true"
                className="leading-none text-[#F7E1A0]"
                style={{ fontSize: `calc(${hVar} * 0.022)` }}
              >
                ✦
              </span>
              <span
                className={
                  isEn
                    ? 'font-times font-bold tracking-[0.14em] uppercase leading-none'
                    : 'font-songti font-bold tracking-[0.1em] leading-none'
                }
                style={{ fontSize: `calc(${hVar} * ${isEn ? 0.022 : 0.024})` }}
              >
                {isEn ? 'HISTORICAL EVENT' : '史实发生事件'}
              </span>
            </div>
          )}
        </div>

        {/* 5. MID-LEFT SCULPTED OCTAGONAL CRIMSON-BRONZE COST SEAL (lifted cleanly above 1st effect bullet) */}
        <div
          className="absolute top-[29.5%] z-20 drop-shadow-[0_8px_18px_rgba(0,0,0,0.82)]"
          style={{ left: `calc(${hVar} * 0.028)` }}
        >
          <div
            className="relative flex items-center justify-center"
            style={{ width: `calc(${hVar} * 0.172)`, height: `calc(${hVar} * 0.172)` }}
          >
            <svg viewBox="0 0 92 92" className="absolute inset-0 w-full h-full" aria-hidden="true">
              <defs>
                <linearGradient id="costOctagonV36" x1="0" y1="0" x2="0" y2="1">
                  <stop
                    offset="0%"
                    stopColor={
                      isEnemyCard
                        ? '#5A1214'
                        : costEntries.length === 0
                          ? '#234F3C'
                          : '#8E1D17'
                    }
                  />
                  <stop
                    offset="100%"
                    stopColor={
                      isEnemyCard
                        ? '#280708'
                        : costEntries.length === 0
                          ? '#12291F'
                          : '#480D09'
                    }
                  />
                </linearGradient>
                <linearGradient id="costBronzeRimV36" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#D8C094" />
                  <stop offset="50%" stopColor="#A6885C" />
                  <stop offset="100%" stopColor="#654F30" />
                </linearGradient>
              </defs>
              <polygon points="1,46 10,38 10,54" fill="url(#costBronzeRimV36)" />
              <polygon points="91,46 82,38 82,54" fill="url(#costBronzeRimV36)" />
              <polygon
                points="28,6 64,6 86,28 86,64 64,86 28,86 6,64 6,28"
                fill="url(#costOctagonV36)"
                stroke="url(#costBronzeRimV36)"
                strokeWidth="4.2"
              />
              <polygon
                points="31,12.5 61,12.5 79.5,31 79.5,61 61,79.5 31,79.5 12.5,61 12.5,31"
                fill="none"
                stroke="#D8C094"
                strokeOpacity="0.65"
                strokeWidth="1.5"
              />
            </svg>

            <div className="relative z-10 flex flex-col items-center justify-center text-center leading-none">
              {isEnemyCard && unitHp !== null ? (
                <>
                  <span className="font-num font-bold text-[#F7F2E7]" style={{ fontSize: `calc(${hVar} * 0.055)` }}>{unitHp}</span>
                  <span className="font-times font-bold tracking-[0.12em] text-[#E6D9BE] mt-0.5" style={{ fontSize: `calc(${hVar} * 0.026)` }}>
                    HP
                  </span>
                </>
              ) : costEntries.length === 1 ? (
                <>
                  <span className="font-num font-bold text-[#F7F2E7] tracking-tight" style={{ fontSize: `calc(${hVar} * 0.055)` }}>
                    -{costEntries[0][1]}
                  </span>
                  <span className="font-times font-bold tracking-[0.12em] text-[#E6D9BE] mt-0.5" style={{ fontSize: `calc(${hVar} * 0.026)` }}>
                    {getStatFullLabel(costEntries[0][0], isEn)}
                  </span>
                </>
              ) : costEntries.length >= 2 ? (
                <div className="flex flex-col gap-0.5">
                  {costEntries.slice(0, 2).map(([st, val]) => (
                    <span
                      key={st}
                      className="font-num font-bold text-[#F7F2E7] leading-tight"
                      style={{ fontSize: `calc(${hVar} * 0.033)` }}
                    >
                      -{val} {st}
                    </span>
                  ))}
                </div>
              ) : (
                <>
                  <span className="font-num font-bold text-[#F7F2E7]" style={{ fontSize: `calc(${hVar} * 0.052)` }}>0</span>
                  <span className="font-songti font-bold text-[#CBEAD8] mt-0.5" style={{ fontSize: `calc(${hVar} * 0.025)` }}>
                    {isEn ? 'FREE' : '无费'}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Mid-Right Unit HP / Project Progress / Enemy Role Medallion */}
        {!isEnemyCard && unitHp !== null && (
          <div className="absolute top-[33%] z-20 flex flex-col items-end gap-1" style={{ right: `calc(${hVar} * 0.028)` }}>
            <div
              className="rounded bg-[#142538] border-2 border-[#C4A675] shadow-lg flex items-center gap-1.5 text-[#F5EFE2]"
              style={{ padding: `calc(${hVar} * 0.01) calc(${hVar} * 0.022)` }}
            >
              <Shield className="text-[#84BEEA] shrink-0" style={{ width: `calc(${hVar} * 0.035)`, height: `calc(${hVar} * 0.035)` }} />
              <span className="font-num font-bold leading-none" style={{ fontSize: `calc(${hVar} * 0.038)` }}>
                {unitHp}
                {guardStat ? ` ${guardStat === 'ALL' ? (isEn ? 'ALL' : '全属') : guardStat}` : ''}
              </span>
            </div>
            {retaliateDmg > 0 && (
              <div
                className="rounded bg-[#2B1F12] border border-[#C8A45E] text-[#F5E4BC] font-songti font-bold leading-none shadow"
                style={{ fontSize: `calc(${hVar} * 0.026)`, padding: `calc(${hVar} * 0.006) calc(${hVar} * 0.016)` }}
              >
                {isEn ? `REFLECT ${retaliateDmg}` : `反伤 ${retaliateDmg}`}
              </div>
            )}
            {retaliateDmg === 0 && autoStrikeDmg > 0 && (
              <div
                className="rounded bg-[#1d1514] border border-[#C4A675] text-[#E8E2CE] font-songti font-bold leading-none shadow"
                style={{ fontSize: `calc(${hVar} * 0.026)`, padding: `calc(${hVar} * 0.006) calc(${hVar} * 0.016)` }}
              >
                {isEn ? `TURN END ${autoStrikeDmg}` : `每回伤 ${autoStrikeDmg}`}
              </div>
            )}
          </div>
        )}
        {unitHp === null && liveOngoing?.isRateScaling && typeof liveOngoing.rateValue === 'number' && (
          <div
            data-testid="inspector-rate-badge"
            className={`absolute top-[33%] z-20 rounded border-2 shadow-lg font-songti font-bold leading-none ${
              isEnemyCard
                ? 'bg-[#4A1714] border-[#D46B62] text-[#F7DCD8]'
                : 'bg-[#17382B] border-[#9AD2AC] text-[#DCF5E4]'
            }`}
            style={{
              right: `calc(${hVar} * 0.028)`,
              fontSize: `calc(${hVar} * 0.029)`,
              padding: `calc(${hVar} * 0.01) calc(${hVar} * 0.022)`,
            }}
          >
            {isEn
              ? `RATE ${isEnemyCard ? '-' : '+'}${liveOngoing.rateValue} (×1.5)`
              : `当前 ${isEnemyCard ? '-' : '+'}${liveOngoing.rateValue} · ×1.5/回`}
          </div>
        )}
        {!isEnemyCard && unitHp === null && projectTarget > 0 && (
          <div
            data-testid="inspector-project-badge"
            className={`absolute top-[33%] z-20 rounded border-2 shadow-lg font-songti font-bold leading-none ${
              projectStalled
                ? 'bg-[#4A1714] border-[#D46B62] text-[#F7DCD8]'
                : projectCompleted || projectProgress >= projectTarget - 1
                  ? 'bg-[#4A3512] border-[#DFC17E] text-[#FFF3CE]'
                  : 'bg-[#142736] border-[#C4A675] text-[#F5EFE2]'
            }`}
            style={{
              right: `calc(${hVar} * 0.028)`,
              fontSize: `calc(${hVar} * 0.03)`,
              padding: `calc(${hVar} * 0.01) calc(${hVar} * 0.022)`,
            }}
          >
            {projectCompleted
              ? isEn
                ? 'COMPLETED'
                : '已完成'
              : projectStalled
                ? isEn
                  ? 'PAUSED'
                  : '已暂停'
                : isEn
                  ? `STEP ${projectProgress}/${projectTarget}`
                  : `进度 ${projectProgress}/${projectTarget}`}
          </div>
        )}
        {isEnemyCard && isIncapacitated && (
          <div
            data-testid="inspector-incapacitated-badge"
            className={`absolute top-[33%] z-20 rounded bg-[#1E2124] border-2 border-[#9A9FA6] shadow-lg text-[#E3E6EA] font-bold leading-tight text-right ${
              isEn ? 'font-times tracking-[0.04em]' : 'font-songti'
            }`}
            style={{
              right: `calc(${hVar} * 0.028)`,
              maxWidth: `calc(100% - ${hVar} * 0.23)`,
              fontSize: `calc(${hVar} * ${isEn ? 0.025 : 0.028})`,
              padding: `calc(${hVar} * 0.01) calc(${hVar} * 0.022)`,
            }}
          >
            {isEn ? 'INCAPACITATED · CLEARED AT TURN END' : '已失能 · 回合末清算'}
          </div>
        )}
        {isEnemyCard && !isIncapacitated && (hasTaunt || enemyRoleText) && (
          <div
            className="absolute top-[33%] z-20 flex flex-col items-end gap-1"
            style={{ right: `calc(${hVar} * 0.028)`, maxWidth: `calc(100% - ${hVar} * 0.23)` }}
          >
            <div
              className={`rounded border-2 shadow-lg font-bold leading-none text-right ${
                hasTaunt
                  ? 'bg-[#521212] border-[#C4A675] text-[#F7E8E0]'
                  : 'bg-[#2C1111] border-[#B48A5A] text-[#F3E2D8]'
              } ${isEn ? 'font-times tracking-[0.04em]' : 'font-songti'}`}
              style={{
                fontSize: `calc(${hVar} * ${isEn ? 0.026 : 0.03})`,
                padding: `calc(${hVar} * 0.01) calc(${hVar} * 0.022)`,
              }}
            >
              {enemyRoleText ?? (isEn ? 'TAUNT' : '嘲讽')}
            </div>
            {(liveEscalation > 0 || liveAuraBuff > 0) && (
              <div
                className="rounded bg-[#3B1610] border border-[#D49558] text-[#FFE4BC] font-num font-bold leading-none shadow"
                style={{ fontSize: `calc(${hVar} * 0.025)`, padding: `calc(${hVar} * 0.006) calc(${hVar} * 0.016)` }}
              >
                {[
                  liveEscalation > 0 ? (isEn ? `GROWS +${liveEscalation}` : `递增 +${liveEscalation}`) : '',
                  liveAuraBuff > 0 ? (isEn ? `BUFF +${liveAuraBuff}` : `增益 +${liveAuraBuff}`) : '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </div>
            )}
          </div>
        )}

        {/* 6. BOTTOM STRUCTURED DETAILS + HISTORY NOTE + INTEGRATED POLICY MODEL FOOTER */}
        <div
          key={`body-${swapSheenKey}`}
          className={`absolute inset-x-0 bottom-0 h-[55.5%] z-20 flex flex-col justify-between ${
            swapSheenKey > 0 ? 'animate-card-switch-reveal' : ''
          }`}
        >
          <div
            className="flex-1 min-h-0 flex flex-col justify-evenly"
            style={{
              paddingLeft: `calc(${hVar} * 0.038)`,
              paddingRight: `calc(${hVar} * 0.038)`,
              paddingTop: `calc(${hVar} * 0.016)`,
              paddingBottom: `calc(${hVar} * 0.012)`,
              gap: `calc(${hVar} * 0.01)`,
            }}
          >
            <ul
              className="text-left"
              style={{ display: 'flex', flexDirection: 'column', gap: `calc(${hVar} * 0.007)` }}
              data-testid="inspector-effect-lines"
            >
              {effectLines.map((line, idx) => (
                <li
                  key={idx}
                  className={`${effectSizeClass} font-bold text-[#140D06] flex items-start`}
                  style={{ ...effectSizeStyle, gap: `calc(${hVar} * 0.016)` }}
                >
                  <span
                    aria-hidden="true"
                    className="mt-[0.42em] rotate-45 bg-[#8E1B16] shrink-0"
                    style={{ width: `calc(${hVar} * 0.014)`, height: `calc(${hVar} * 0.014)` }}
                  />
                  <span className="font-num">{line}</span>
                </li>
              ))}
            </ul>

            {/* Thicker Dignified Patinated-Bronze Divider */}
            <div className="flex items-center justify-center gap-2 shrink-0" style={{ marginBlock: `calc(${hVar} * 0.004)` }}>
              <span className="h-[2px] flex-1 bg-gradient-to-r from-transparent via-[#7A5E36] to-[#7A5E36]" />
              <span
                className="rotate-45 border-[1.5px] border-[#6B502C] bg-[#C4A675]"
                style={{ width: `calc(${hVar} * 0.016)`, height: `calc(${hVar} * 0.016)` }}
              />
              <span className="h-[2px] flex-1 bg-gradient-to-l from-transparent via-[#7A5E36] to-[#7A5E36]" />
            </div>

            {/* Fuller Causal Historical Background Note */}
            <p className={`${historySizeClass} text-[#3D2F20] font-medium text-left shrink-0`} style={historySizeStyle}>
              {historyText}
            </p>
          </div>

          {/* 7. CLEAN TEXT CARD <-> POLICY CORRESPONDENCE FOOTER (No decorative arrow) */}
          <div
            data-testid="card-linked-model-badge"
            className="shrink-0 bg-[#140f0e] border-t-2 border-[#B4986B] flex items-center justify-between gap-2 text-[#EFE9DC]"
            style={{
              padding: `calc(${hVar} * 0.013) calc(${hVar} * 0.03)`,
            }}
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <LinkedModelIcon
                className="text-[#D4B782] shrink-0"
                style={{ width: `calc(${hVar} * 0.031)`, height: `calc(${hVar} * 0.031)` }}
              />
              <span
                className="font-songti font-bold text-[#CBB792] whitespace-nowrap"
                style={{ fontSize: `calc(${hVar} * 0.027)` }}
              >
                {practiceFace ? (isEn ? 'Training' : '训练专用牌') : (isEn ? 'LINKED MODEL' : '对应模型')}
              </span>
            </div>
            <div
              className={`rounded-sm border font-songti font-bold leading-tight shrink-0 transition-colors ${
                apOpen
                  ? 'bg-[#4a3a37] border-[#D4B782] text-[#FBF4E4]'
                  : 'bg-[#2a1e1c] border-[#7E6846] text-[#E6D9BE]'
              }`}
              style={{
                fontSize: `calc(${hVar} * 0.027)`,
                padding: `calc(${hVar} * 0.005) calc(${hVar} * 0.016)`,
              }}
            >
              <span>{practiceFace ? typeLabelText : (isEn ? linkedModelInfo.en : linkedModelInfo.zh)}</span>
            </div>
          </div>
        </div>

        {/* Subtle Matte Warm-Bronze Specular Sheen coupled to Parallax Tilt */}
        <div
          ref={sheenRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-25"
          style={{
            background:
              'radial-gradient(circle at 50.0% 35.0%, rgba(232,211,172,0.13) 0%, rgba(180,152,107,0.04) 36%, transparent 68%)',
          }}
        />

        {/* Subtle inner antique-gold double hairline for verified historical events */}
        {historicalEvent && !spotlightMode && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-[3px] z-25 rounded-[3px] border border-[#EED082]/45 shadow-[inset_0_0_12px_rgba(232,196,112,0.18)]"
          />
        )}

        {/* Smooth 1.5s Card-Switch Warm-Bronze Sheen */}
        {swapSheenKey > 0 && (
          <div
            key={swapSheenKey}
            className="pointer-events-none absolute inset-0 z-30 rounded-[12px] ring-2 ring-inset ring-[#C4A675]/80 animate-card-sheen"
          />
        )}
      </div>

      {/* Enemy New-Card Threat Notice anchored cleanly BELOW Card during automatic close-up */}
      {spotlightMode && spotlightNotice && (
        <div
          data-testid="enemy-spotlight-notice"
          className="pointer-events-none absolute top-full mt-2.5 left-0 right-0 px-3.5 py-2 rounded bg-[#1A0D0C] border border-[#B88958]/80 text-[#F4E6D6] text-xs sm:text-sm font-songti font-bold shadow-[0_14px_30px_rgba(0,0,0,0.88)] flex items-center gap-2"
        >
          <AlertTriangle className="w-4 h-4 text-[#E6A366] shrink-0" />
          <span>{spotlightNotice}</span>
        </div>
      )}

      {/* Warning Plaques anchored cleanly BELOW Card without shifting vertical center */}
      {!spotlightMode && isBlocked && validation?.reasonText && (
        <div
          className="pointer-events-none absolute top-full mt-2 left-0 right-0 px-3 py-1.5 rounded bg-[#2B100E] border-2 border-[#C83B30] text-[#F7E2DE] text-xs sm:text-sm font-songti font-bold shadow-xl flex items-center gap-2"
          data-testid="inspector-block-reason"
        >
          <Lock className="w-4 h-4 text-[#F0786E] shrink-0" />
          <span>{isEn ? validation.reasonText.en : validation.reasonText.zh}</span>
        </div>
      )}
    </div>
  );
};
