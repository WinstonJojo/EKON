import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Flame, ShieldAlert, Skull, X } from 'lucide-react';
import type { PracticeView } from '../data/practiceDesk';
import { getCardArtPath } from '../data/artManifest';
import { CARD_CATALOG, getEnemyRoleShortLabel } from '../engine/cards';
import { turnsInStage } from '../engine/reducer';
import type {
  CardDef,
  CardId,
  EnemyWavePreviewItem,
  GameState,
  LanguageMode,
  StatKey,
} from '../engine/types';
import type {
  CameraPresetId,
  ManualCameraView,
  TutorialFocusTarget,
} from '../scene/spatialAnchors';

export interface EnemyHqUpcomingOverlayProps {
  state: GameState;
  lang: LanguageMode;
  cameraMode: ManualCameraView;
  attractMode?: boolean;
  cameraOverride?: CameraPresetId | null;
  tutorialFocusTarget?: TutorialFocusTarget | null;
  practice?: PracticeView;
  isAnimating?: boolean;
  reducedMotion?: boolean;
  onInspectBoardCard?: (cardId: CardId | null, instanceId?: string | null) => void;
  onExit: () => void;
}

/** Architectural antique-brass inner corner L-brackets matching EKON museum-archival HUD grammar */
const TrayCornerBrackets: React.FC = () => (
  <>
    <span
      aria-hidden="true"
      className="pointer-events-none absolute top-[6px] left-[6px] w-3 h-3 border-t-[1.5px] border-l-[1.5px] border-[#DFC592]/80"
    />
    <span
      aria-hidden="true"
      className="pointer-events-none absolute top-[6px] right-[6px] w-3 h-3 border-t-[1.5px] border-r-[1.5px] border-[#DFC592]/80"
    />
    <span
      aria-hidden="true"
      className="pointer-events-none absolute bottom-[6px] left-[6px] w-3 h-3 border-b-[1.5px] border-l-[1.5px] border-[#DFC592]/80"
    />
    <span
      aria-hidden="true"
      className="pointer-events-none absolute bottom-[6px] right-[6px] w-3 h-3 border-b-[1.5px] border-r-[1.5px] border-[#DFC592]/80"
    />
  </>
);

function getStatDisplayName(stat: StatKey, isEn: boolean): string {
  if (stat === 'CT') return isEn ? 'Inflation Control (CT)' : '通胀控制（CT）';
  if (stat === 'FS') return isEn ? 'Financial Stability (FS)' : '金融稳定（FS）';
  return isEn ? 'Real Output (RO)' : '实体产出（RO）';
}

function resolveEffectLines(
  item: EnemyWavePreviewItem,
  def: CardDef | undefined,
  isEn: boolean,
): string[] {
  if (def) {
    const lines = isEn ? def.effectLinesEn : def.effectLinesZh;
    if (lines && lines.length > 0) return lines;
  }
  const raw = isEn ? item.effectSummary.en : item.effectSummary.zh;
  return raw
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
}

interface EnlargedEnemyCardProps {
  item: EnemyWavePreviewItem;
  def?: CardDef;
  isEn: boolean;
  cardCount: number;
  isActiveInspect: boolean;
  isLocked: boolean;
  reducedMotion: boolean;
  svgPrefix: string;
  onEnter: () => void;
  onLeave: () => void;
  onClick: (e: React.MouseEvent<HTMLButtonElement>) => void;
}

const EnlargedEnemyCard: React.FC<EnlargedEnemyCardProps> = ({
  item,
  def,
  isEn,
  cardCount,
  isActiveInspect,
  isLocked,
  reducedMotion,
  svgPrefix,
  onEnter,
  onLeave,
  onClick,
}) => {
  const artPath = def?.artPath ?? getCardArtPath(item.cardId);
  const primaryTitle = isEn ? item.name.en : item.name.zh;
  const secondaryTitle = isEn
    ? (def?.subtitle.en ?? item.name.zh)
    : item.name.en.toUpperCase();
  const typeLabel = def
    ? isEn
      ? def.typeLabel.en
      : def.typeLabel.zh
    : isEn
      ? 'ENEMY'
      : '敌方';
  const roleLabel = isEn ? item.roleBadge.en : item.roleBadge.zh;
  const isDebt = Boolean(def?.tags.includes('debt'));
  const effectLines = resolveEffectLines(item, def, isEn);

  const titleLen = primaryTitle.length;
  const titleSizeClass = isEn
    ? titleLen > 14
      ? 'font-times text-[length:clamp(13px,1.8vh,18px)] tracking-[0.02em] uppercase'
      : 'font-times text-[length:clamp(14.5px,2.05vh,20px)] tracking-[0.03em] uppercase'
    : titleLen >= 6
      ? 'font-songti text-[length:clamp(16px,2.2vh,22px)] tracking-[0.02em]'
      : titleLen === 5
        ? 'font-songti text-[length:clamp(17px,2.4vh,24px)] tracking-[0.04em]'
        : 'font-songti text-[length:clamp(18px,2.6vh,26px)] tracking-[0.05em]';

  const cardWidthStyle =
    cardCount > 4
      ? `min(calc((100% - ${(cardCount - 1) * 12}px) / ${cardCount}), clamp(176px, 26vh, 240px))`
      : cardCount === 4
        ? 'min(calc((100% - 48px) / 4), clamp(192px, 28vh, 266px))'
        : cardCount === 3
          ? 'min(calc((100% - 40px) / 3), clamp(206px, 30vh, 288px))'
          : cardCount === 2
            ? 'min(calc((100% - 24px) / 2), clamp(216px, 31vh, 298px))'
            : 'min(100%, clamp(224px, 32vh, 306px))';

  const octFillId = `${svgPrefix}-oct-fill`;
  const octRimId = `${svgPrefix}-oct-rim`;
  const vellumMistId = `${svgPrefix}-vellum-mist`;
  const vellumFadeId = `${svgPrefix}-vellum-fade`;

  return (
    <button
      type="button"
      data-testid={`enemy-hq-card-${item.cardId}`}
      data-taunt={item.tauntBoss ? 'true' : 'false'}
      data-inspecting={isActiveInspect ? 'true' : 'false'}
      onMouseEnter={onEnter}
      onMouseLeave={onLeave}
      onFocus={onEnter}
      onBlur={onLeave}
      onClick={onClick}
      style={{
        width: cardWidthStyle,
        transform:
          !reducedMotion && isActiveInspect
            ? 'translate3d(0, -5px, 0) scale(1.02)'
            : 'translate3d(0, 0, 0) scale(1)',
        transition: reducedMotion
          ? 'none'
          : 'transform 160ms cubic-bezier(0.22, 1, 0.36, 1)',
      }}
      className={`group relative h-full max-h-[432px] shrink-0 rounded-[10px] overflow-hidden vellum-card-base text-left cursor-pointer select-none will-change-transform focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#E8CB92] ${
        isActiveInspect
          ? 'border border-[#E8CB92] ring-2 ring-inset ring-[#E8CB92]/75 shadow-[0_18px_38px_rgba(0,0,0,0.85),0_0_20px_rgba(216,184,124,0.28)]'
          : item.tauntBoss
            ? 'border border-[#D16B5A]/90 ring-1 ring-inset ring-[#E59786]/35 shadow-[0_14px_30px_rgba(0,0,0,0.78)]'
            : 'border border-[#B89060]/85 ring-1 ring-inset ring-[#DFC592]/28 shadow-[0_14px_30px_rgba(0,0,0,0.78)]'
      }`}
    >
      {/* 1. Upper High-Res Chiaroscuro Oil Artwork (Top 45%) */}
      <div className="absolute inset-x-0 top-0 h-[45%] overflow-hidden bg-[#140E0B]">
        <img
          src={artPath}
          alt={primaryTitle}
          draggable={false}
          className="w-full h-full object-cover object-center scale-[1.03]"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0"
          style={{
            background:
              'linear-gradient(180deg, rgba(10,8,6,0.90) 0%, rgba(12,10,8,0.52) 32%, rgba(14,11,9,0.12) 60%, rgba(18,13,9,0.48) 100%)',
          }}
        />
        <div
          aria-hidden="true"
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse at 52% 48%, transparent 50%, rgba(10,8,6,0.62) 100%)',
          }}
        />
      </div>

      {/* 2. Top-Left Art-Deco Vertical Enemy Type Ribbon */}
      <div className="pointer-events-none absolute top-0 left-2.5 z-20 drop-shadow-[0_4px_10px_rgba(0,0,0,0.76)]">
        <svg
          width="32"
          height="56"
          viewBox="0 0 48 84"
          className="block [@media(min-height:820px)]:w-[38px] [@media(min-height:820px)]:h-[66px]"
          aria-hidden="true"
        >
          <path
            d="M2,0 L46,0 L46,65 L24,80 L2,65 Z"
            fill="#4B1012"
            stroke="#B89060"
            strokeWidth="2.8"
          />
          <path
            d="M7,2.5 L41,2.5 L41,61.5 L24,73.5 L7,61.5 Z"
            fill="none"
            stroke="#D6BA8A"
            strokeOpacity="0.62"
            strokeWidth="1.4"
          />
        </svg>
        <div className="absolute inset-0 pt-1 pb-3 flex flex-col items-center justify-center text-center text-[#F5E6DC]">
          {isEn ? (
            <span className="font-times font-bold text-[8.5px] [@media(min-height:820px)]:text-[10px] tracking-[0.12em] uppercase leading-none whitespace-nowrap -rotate-90">
              {typeLabel}
            </span>
          ) : (
            <span className="font-songti font-bold text-[13px] [@media(min-height:820px)]:text-[15.5px] leading-[1.14]">
              {typeLabel.split('').map((ch, i) => (
                <span key={i} className="block">
                  {ch}
                </span>
              ))}
            </span>
          )}
        </div>
      </div>

      {/* 3. Top-Center Enlarged Bilingual Header (sits cleanly inside dark top artwork band) */}
      <div className="pointer-events-none absolute top-1.5 [@media(min-height:820px)]:top-2 inset-x-0 pl-[44px] [@media(min-height:820px)]:pl-[50px] pr-2.5 z-20 text-center">
        <h3
          className={`${titleSizeClass} font-bold text-[#F8F2E6] leading-[1.08] truncate drop-shadow-[0_2px_8px_rgba(0,0,0,0.98)]`}
        >
          {primaryTitle}
        </h3>
        <div className="mt-0.5 flex items-center justify-center gap-1.5">
          <span className="h-[1px] flex-1 max-w-[20px] bg-gradient-to-r from-transparent to-[#C4A675]/85" />
          <span className="font-times font-bold text-[9.5px] [@media(min-height:820px)]:text-[11px] tracking-[0.09em] text-[#E6D6B5] uppercase truncate drop-shadow">
            {secondaryTitle}
          </span>
          <span className="h-[1px] flex-1 max-w-[20px] bg-gradient-to-l from-transparent to-[#C4A675]/85" />
        </div>
      </div>

      {/* 4. Feathered Sovereign-Bond Vellum Lower Half (Bottom 55%) */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[55%] z-10 flex flex-col">
        {/* Organic feathered top wave seam (zero SVG blur filter) */}
        <svg
          viewBox="0 0 320 34"
          preserveAspectRatio="none"
          className="pointer-events-none absolute inset-x-0 -top-[16px] w-full h-[22px] block"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id={vellumMistId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#EAE0C9" stopOpacity="0" />
              <stop offset="55%" stopColor="#EAE0C9" stopOpacity="0.52" />
              <stop offset="100%" stopColor="#E6DAC2" stopOpacity="0.95" />
            </linearGradient>
            <linearGradient id={vellumFadeId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#E6DAC2" stopOpacity="0.22" />
              <stop offset="55%" stopColor="#E6DAC2" stopOpacity="0.88" />
              <stop offset="100%" stopColor="#E2D4B7" stopOpacity="1" />
            </linearGradient>
          </defs>
          <path
            d="M-10,16 C32,8 66,21 106,13 C148,5 184,19 224,12 C262,6 294,18 330,10 L330,36 L-10,36 Z"
            fill={`url(#${vellumMistId})`}
          />
          <path
            d="M-10,22 C28,15 58,24 94,18 C132,12 166,22 204,16 C244,10 278,21 330,15 L330,36 L-10,36 Z"
            fill={`url(#${vellumFadeId})`}
          />
        </svg>

        {/* Core Mechanic Summary Bullets — legible at 1280×720 without hover */}
        <div className="relative flex-1 min-h-0 px-3 [@media(min-height:820px)]:px-3.5 pt-[22px] [@media(min-height:820px)]:pt-[30px] pb-1.5 flex flex-col justify-center">
          <ul className="space-y-1 [@media(min-height:820px)]:space-y-1.5 text-left">
            {effectLines.map((line, i) => (
              <li
                key={i}
                className={`flex items-start gap-1.5 font-bold text-[#140D06] ${
                  isEn
                    ? 'font-times text-[length:clamp(11px,1.52vh,13.5px)] leading-[1.24]'
                    : 'font-songti text-[length:clamp(11.5px,1.62vh,14.5px)] leading-[1.3]'
                }`}
              >
                <span
                  aria-hidden="true"
                  className="mt-[0.42em] w-[5px] h-[5px] rotate-45 bg-[#8E1B16] shrink-0"
                />
                <span className="font-num">{line}</span>
              </li>
            ))}
          </ul>
        </div>

        {/* Compact Dark-Ink Footer Strip */}
        <div className="shrink-0 h-[22px] [@media(min-height:820px)]:h-[26px] px-2.5 bg-[#0F1C1E] border-t border-[#B4986B]/85 flex items-center justify-between gap-1.5 text-[#EFE9DC]">
          <span className="font-songti font-bold text-[10px] [@media(min-height:820px)]:text-[11px] text-[#CBB792] truncate">
            {item.tauntBoss
              ? isEn
                ? 'Blocks direct P hits'
                : '嘲讽 · 阻挡降压'
              : isDebt
                ? isEn
                  ? 'Debt Threat'
                  : '债务类敌方'
                : isEn
                  ? 'Upcoming Threat'
                  : '下波敌方牌'}
          </span>
          <span
            className={`font-songti font-bold text-[10px] [@media(min-height:820px)]:text-[11px] shrink-0 ${
              isActiveInspect ? 'text-[#F3D89D]' : 'text-[#9FB2AE]'
            }`}
          >
            {isLocked
              ? isEn
                ? 'Locked'
                : '已锁定'
              : isActiveInspect
                ? isEn
                  ? 'Inspecting'
                  : '查牌中'
                : isEn
                  ? 'Inspect'
                  : '悬停详卡'}
          </span>
        </div>
      </div>

      {/* 5. Waist Left: Sculpted Crimson-Bronze Octagonal Durability HP Medallion */}
      <div className="pointer-events-none absolute left-2.5 top-[45%] -translate-y-1/2 z-20 drop-shadow-[0_6px_12px_rgba(0,0,0,0.82)]">
        <div className="relative w-[44px] h-[44px] [@media(min-height:820px)]:w-[54px] [@media(min-height:820px)]:h-[54px] flex items-center justify-center">
          <svg viewBox="0 0 92 92" className="absolute inset-0 w-full h-full" aria-hidden="true">
            <defs>
              <linearGradient id={octFillId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#641517" />
                <stop offset="100%" stopColor="#2A0708" />
              </linearGradient>
              <linearGradient id={octRimId} x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#DFC79A" />
                <stop offset="50%" stopColor="#A8895C" />
                <stop offset="100%" stopColor="#654F30" />
              </linearGradient>
            </defs>
            <polygon points="1,46 10,38 10,54" fill={`url(#${octRimId})`} />
            <polygon points="91,46 82,38 82,54" fill={`url(#${octRimId})`} />
            <polygon
              points="28,6 64,6 86,28 86,64 64,86 28,86 6,64 6,28"
              fill={`url(#${octFillId})`}
              stroke={`url(#${octRimId})`}
              strokeWidth="4.4"
            />
            <polygon
              points="31,12.5 61,12.5 79.5,31 79.5,61 61,79.5 31,79.5 12.5,61 12.5,31"
              fill="none"
              stroke="#DFC79A"
              strokeOpacity="0.62"
              strokeWidth="1.6"
            />
          </svg>
          <div className="relative z-10 flex flex-col items-center justify-center leading-none">
            <span className="font-num font-bold text-[16px] [@media(min-height:820px)]:text-[20px] text-[#F7F2E7]">
              {item.hp}
            </span>
            <span className="font-times font-bold text-[8px] [@media(min-height:820px)]:text-[9.5px] tracking-[0.12em] text-[#E6D9BE] mt-0.5">
              HP
            </span>
          </div>
        </div>
      </div>

      {/* 6. Waist Right: Role / Type Badge Pill (+ optional Debt Tag) */}
      <div className="pointer-events-none absolute right-2.5 top-[45%] -translate-y-1/2 z-20 flex flex-col items-end gap-1">
        <span
          className={`px-2 py-0.5 [@media(min-height:820px)]:px-2.5 [@media(min-height:820px)]:py-1 rounded border shadow-[0_4px_10px_rgba(0,0,0,0.75)] flex items-center gap-1 font-bold leading-none ${
            item.tauntBoss
              ? 'bg-[#5A1413] border-[#E0A782] text-[#FFF0E6]'
              : 'bg-[#2B1212] border-[#C4A06C] text-[#F5E6DC]'
          } ${
            isEn
              ? 'font-times text-[10px] [@media(min-height:820px)]:text-[11.5px] tracking-[0.06em] uppercase'
              : 'font-songti text-[11.5px] [@media(min-height:820px)]:text-[13px]'
          }`}
        >
          {item.tauntBoss && <ShieldAlert className="w-3 h-3 text-[#F2A38C] shrink-0" />}
          <span>{roleLabel}</span>
        </span>
        {isDebt && (
          <span className="px-1.5 py-0.5 rounded bg-[#1E1914] border border-[#9E8458]/80 text-[#DFC89A] font-songti font-bold text-[9.5px] [@media(min-height:820px)]:text-[10.5px] leading-none shadow">
            {isEn ? 'DEBT' : '债务'}
          </span>
        )}
      </div>
    </button>
  );
};

/**
 * T04 Dynamic-Width 2D Translucent Archival Showcase Tray for Enemy HQ Close-Up (`cameraMode === 'enemy_hq'`).
 *
 * Layering & Spatial Calibration:
 * - Mounted at `z-[18]` (between the 3D Canvas and `BattleHudOverlay`'s `z-20` stacking context, matching
 *   `APClipboard`'s `z-[19]` convention) so Top HUD controls and left-docked `CardInspectorLeft` always
 *   paint cleanly above the tray without occlusion or pointer blocking.
 * - Horizontal width dynamically hugs 1 / 2 / 3 / 4 upcoming cards, the Turn 3 endgame settlement card,
 *   or the `P = 0` defeated plaque (centered horizontally, capped at `min(94vw, 1440px)`).
 * - Top edge (`clamp(114px, 12.6vh, 120px)`) sits cleanly beneath `BattleHudOverlay`'s 2-row top bar.
 * - Bottom edge (`calc(40.3% + 10px)`) clears the 3D `CrisisFlipBar3D` roof crest (projected at exact
 *   `59.7%` from top / `40.3%` from bottom under the 34° `enemy_hq_inspect` camera across 720p/900p/1080p)
 *   with a clean 10px gap so the entire mechanical flip-clock & Nixie rig remain completely unobstructed.
 * - Zero blur filters; GPU-composited `transform`/`opacity` entrance only.
 */
export const EnemyHqUpcomingOverlay: React.FC<EnemyHqUpcomingOverlayProps> = ({
  state,
  lang,
  cameraMode,
  attractMode = false,
  cameraOverride = null,
  tutorialFocusTarget = null,
  practice,
  isAnimating = false,
  reducedMotion = false,
  onInspectBoardCard,
  onExit,
}) => {
  const isEn = lang === 'en';
  const rawUid = useId();
  const uidPrefix = rawUid.replace(/[^a-zA-Z0-9_-]/g, '');
  const isActive =
    cameraMode === 'enemy_hq' &&
    !attractMode &&
    !cameraOverride &&
    !tutorialFocusTarget &&
    !isAnimating &&
    (!practice || practice.lesson === 3);

  const shattered = state.boss.power <= 0;
  const enemyNextAction = practice?.resolving ? undefined : state.enemyNextAction;

  const effectiveWave = useMemo<EnemyWavePreviewItem[]>(() => {
    if (shattered) return [];
    const campaignWave =
      !practice && state.nextEnemyWavePreview && state.nextEnemyWavePreview.length > 0
        ? state.nextEnemyWavePreview
        : !practice && enemyNextAction?.nextEnemyWave && enemyNextAction.nextEnemyWave.length > 0
          ? enemyNextAction.nextEnemyWave
          : [];
    if (campaignWave.length > 0) return campaignWave;

    const up = enemyNextAction?.upcomingDropCard;
    if (!up) return [];
    const face = practice?.faces[up.cardId] ?? CARD_CATALOG[up.cardId];
    const resolvedRole =
      face?.enemyRole ?? face?.minionSpec?.enemyRole ?? (up.tauntBoss ? 'guard' : 'striker');
    return [
      {
        cardId: up.cardId,
        name: face?.name ?? up.name,
        enemyRole: resolvedRole,
        roleBadge: getEnemyRoleShortLabel(resolvedRole, up.tauntBoss),
        hp: up.hp,
        tauntBoss: up.tauntBoss,
        effectSummary: face?.effectSummary ?? up.effectSummary,
        nextSubturn: up.nextSubturn,
        yearLabel: up.yearLabel,
      },
    ];
  }, [shattered, practice, state.nextEnemyWavePreview, enemyNextAction]);

  const [entered, setEntered] = useState<boolean>(reducedMotion);
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [lockedKey, setLockedKey] = useState<string | null>(null);
  const backdropDownRef = useRef<{ x: number; y: number; button: number }>({
    x: 0,
    y: 0,
    button: -1,
  });
  const inspectingCardRef = useRef<boolean>(false);

  const clearInspection = useCallback(() => {
    setHoveredKey(null);
    setLockedKey(null);
    if (inspectingCardRef.current) {
      inspectingCardRef.current = false;
      onInspectBoardCard?.(null, null);
    }
  }, [onInspectBoardCard]);

  const triggerExit = useCallback(() => {
    clearInspection();
    onExit();
  }, [clearInspection, onExit]);

  // GPU transform/opacity entrance on activation (instant when reducedMotion)
  useEffect(() => {
    if (!isActive) {
      setEntered(false);
      clearInspection();
      return;
    }
    if (reducedMotion) {
      setEntered(true);
      return;
    }
    setEntered(false);
    let rafId = window.requestAnimationFrame(() => {
      setEntered(true);
    });
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [isActive, reducedMotion, clearInspection]);

  // Reset hover/lock whenever wave or shattered state changes
  useEffect(() => {
    clearInspection();
  }, [effectiveWave, shattered, clearInspection]);

  // Clear inspection if component unmounts while active
  useEffect(() => {
    return () => {
      if (inspectingCardRef.current) {
        inspectingCardRef.current = false;
        onInspectBoardCard?.(null, null);
      }
    };
  }, [onInspectBoardCard]);

  // Keyboard exit on Esc / Tab (defers cleanly to open modals & open APClipboard)
  useEffect(() => {
    if (!isActive) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }

      if (e.key === 'Escape') {
        if (document.querySelector('[data-testid="ap-clipboard"][data-collapsed="false"]')) {
          return;
        }
        triggerExit();
      } else if (e.key === 'Tab') {
        if (target?.closest('button, a, [role="tab"]')) return;
        e.preventDefault();
        triggerExit();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isActive, triggerExit]);

  if (!isActive) return null;

  const isWaveState = !shattered && effectiveWave.length > 0;
  const isEndgameState = !shattered && effectiveWave.length === 0;
  const cardCount = effectiveWave.length;

  // Dynamic card-count-driven tray width (snugly hugs 1/2/3/4 cards & edge-state cards; capped at 94vw / 1440px)
  const trayWidthStyle = shattered
    ? 'min(94vw, 760px)'
    : isEndgameState
      ? 'min(94vw, 860px)'
      : cardCount === 1
        ? 'min(94vw, max(420px, calc(clamp(224px, 32vh, 306px) + 144px)))'
        : cardCount === 2
          ? 'min(94vw, 1440px, calc(2 * clamp(216px, 31vh, 298px) + 136px))'
          : cardCount === 3
            ? 'min(94vw, 1440px, calc(3 * clamp(206px, 30vh, 288px) + 152px))'
            : cardCount === 4
              ? 'min(94vw, 1440px, calc(4 * clamp(192px, 28vh, 266px) + 160px))'
              : 'min(94vw, 1440px)';

  const isSingleCardTray = isWaveState && cardCount === 1;
  const isTwoCardTray = isWaveState && cardCount === 2;

  const lead = effectiveWave[0] ?? null;
  const surge = enemyNextAction?.upcomingDropCard?.bossPowerSurge ?? 0;
  const threshold = enemyNextAction?.crisisThreshold ?? {
    currentP: state.boss.power,
    projectedFinalP: state.boss.power,
    targetP: state.boss.targetP,
    maxControlP: state.boss.maxControlP,
    status:
      state.boss.power <= state.boss.targetP
        ? ('contained' as const)
        : state.boss.power <= state.boss.maxControlP
          ? ('strained' as const)
          : ('uncontrolled' as const),
  };
  const bossAttack = enemyNextAction?.bossAttack;

  const stampTitle = shattered
    ? isEn
      ? 'Play Zone · Crisis Defeated'
      : '出牌区 · 危机已击溃'
    : isEndgameState
      ? isEn
        ? 'Play Zone · Final Turn, No Upcoming Cards'
        : '出牌区 · 终局无后续出牌'
      : isEn
        ? 'Play Zone'
        : '出牌区';

  const totalTurns = turnsInStage(state);
  const stampMeta = shattered
    ? isEn
      ? `Wave ${state.subturn}/${totalTurns} · P = 0`
      : `第 ${state.subturn}/${totalTurns} 回合 · 压力归零`
    : isEndgameState
      ? isEn
        ? `Wave ${state.subturn}/${totalTurns}${state.turnYearLabel ? ` · ${state.turnYearLabel}` : ''} · Collapse > ${threshold.maxControlP}`
        : `第 ${state.subturn}/${totalTurns} 回合${state.turnYearLabel ? ` · ${state.turnYearLabel}` : ''} · 失控红线 > ${threshold.maxControlP}`
      : practice
        ? isEn
          ? `${lead?.yearLabel ?? ''}${surge > 0 ? ` · Pressure +${surge}` : ''}`
          : `训练场 · ${lead?.yearLabel ?? ''}${surge > 0 ? ` · 危机压力 +${surge}` : ''}`
        : isEn
          ? `Wave ${lead?.nextSubturn ?? state.subturn}/${totalTurns} · ${lead?.yearLabel ?? state.turnYearLabel}${surge > 0 ? ` · Pressure +${surge}` : ''}`
          : `第 ${lead?.nextSubturn ?? state.subturn}/${totalTurns} 回合 · ${lead?.yearLabel ?? state.turnYearLabel}${surge > 0 ? ` · 危机压力 +${surge}` : ''}`;

  const endgameStatusTone =
    threshold.status === 'contained'
      ? {
          color: '#79D29A',
          bg: 'bg-[#123225]/90 border-[#6EC58E]/75 text-[#DFF8E6]',
          label: isEn ? 'STATUS: CONTAINED' : '当前状态：已达化解阈值',
        }
      : threshold.status === 'strained'
        ? {
            color: '#E5BC6E',
            bg: 'bg-[#362710]/90 border-[#D9AE5B]/75 text-[#FDF0CE]',
            label: isEn ? 'STATUS: BELOW COLLAPSE LIMIT' : '当前状态：低于失控红线',
          }
        : {
            color: '#F27B70',
            bg: 'bg-[#4D1513]/90 border-[#E5786D]/80 text-[#FFE5E2]',
            label: isEn ? 'STATUS: EXCEEDS COLLAPSE LIMIT' : '当前状态：超过失控红线',
          };

  return (
    <div
      data-testid="enemy-hq-upcoming-overlay"
      data-mode={shattered ? 'shattered' : isEndgameState ? 'endgame' : 'wave'}
      className="pointer-events-auto fixed inset-0 z-[18] select-none bg-transparent"
      onPointerDown={(e) => {
        backdropDownRef.current = { x: e.clientX, y: e.clientY, button: e.button };
      }}
      onClick={(e) => {
        if (e.button !== 0) return;
        const down = backdropDownRef.current;
        if (down.button !== 0) return;
        if (Math.hypot(e.clientX - down.x, e.clientY - down.y) >= 6) return;
        triggerExit();
      }}
    >
      {/* Positioning Frame: tucked beneath BattleHudOverlay Row 2, stopping cleanly above 3D CrisisFlipBar3D roof crest */}
      <div
        className="pointer-events-none fixed inset-x-0 flex justify-center"
        style={{
          top: 'clamp(114px, 12.6vh, 120px)',
          bottom: 'calc(40.3% + 10px)',
        }}
      >
        {/* 2D Dynamic-Width Dark-Ink Translucent Archival Tray (GPU transform/opacity only, zero blur filter) */}
        <section
          role="region"
          aria-label={isEn ? 'Enemy HQ Play Zone' : '敌方大本营出牌区'}
          data-testid="enemy-hq-tray"
          data-card-count={cardCount}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            if (lockedKey !== null) {
              clearInspection();
            }
          }}
          style={{
            width: trayWidthStyle,
            background:
              'linear-gradient(180deg, rgba(14, 26, 28, 0.78) 0%, rgba(10, 20, 22, 0.74) 52%, rgba(8, 16, 18, 0.80) 100%)',
            opacity: entered ? 1 : 0,
            transform: entered
              ? 'translate3d(0, 0, 0) scale(1)'
              : 'translate3d(0, 10px, 0) scale(0.985)',
            transition: reducedMotion
              ? 'none'
              : 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 190ms ease-out',
          }}
          className="pointer-events-auto relative max-w-[94vw] h-full rounded-[6px] border border-[#B69866]/75 shadow-[0_18px_46px_rgba(0,0,0,0.62)] flex flex-col overflow-hidden will-change-transform"
        >
          {/* Inner Archival Hairline Rule + Corner Filigree Brackets */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-[5px] rounded-[3px] border border-[#D4BA8B]/20"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-0 left-10 right-10 h-[1.5px] bg-gradient-to-r from-transparent via-[#DFC592]/70 to-transparent"
          />
          <TrayCornerBrackets />

          {/* Discreet Top-Right Archival Exit Button */}
          <button
            type="button"
            data-testid="enemy-hq-overlay-close"
            onClick={(e) => {
              e.stopPropagation();
              triggerExit();
            }}
            title={isEn ? 'Return to Desk (Esc)' : '返回全局视角 (Esc)'}
            aria-label={isEn ? 'Return to Desk' : '返回全局视角'}
            className="ekon-btn-subtle absolute top-2 right-2.5 z-30 p-1 rounded border border-[#9A7D52]/55 bg-[#0E1A1C]/85 hover:bg-[#192D30] hover:border-[#DFC592]/85 text-[#D8C194] hover:text-[#F7EFE0] cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>

          {/* Main Card Showcase Body (>80% inner height) */}
          <div className="relative z-10 flex-1 min-h-0 w-full flex items-center justify-center px-5 sm:px-11 pt-2.5 [@media(min-height:820px)]:pt-3.5 pb-1.5 [@media(min-height:820px)]:pb-2">
            {/* STATE A: Turns 1–2 (or Training Lesson 3) — Large Enlarged Enemy Cards */}
            {isWaveState && (
              <div
                data-testid="enemy-hq-card-row"
                className={`w-full h-full flex items-center justify-center ${
                  cardCount > 4
                    ? 'gap-3'
                    : cardCount === 4
                      ? 'gap-4'
                      : cardCount === 3
                        ? 'gap-5'
                        : 'gap-6'
                }`}
              >
                {effectiveWave.map((item, idx) => {
                  const itemKey = `${item.cardId}-${idx}`;
                  const def = practice?.faces[item.cardId] ?? CARD_CATALOG[item.cardId];
                  const isLocked = lockedKey === itemKey;
                  const isActiveInspect = hoveredKey === itemKey || isLocked;

                  return (
                    <EnlargedEnemyCard
                      key={itemKey}
                      item={item}
                      def={def}
                      isEn={isEn}
                      cardCount={effectiveWave.length}
                      isActiveInspect={isActiveInspect}
                      isLocked={isLocked}
                      reducedMotion={reducedMotion}
                      svgPrefix={`${uidPrefix}-c${idx}`}
                      onEnter={() => {
                        setHoveredKey(itemKey);
                        inspectingCardRef.current = true;
                        onInspectBoardCard?.(item.cardId, null);
                      }}
                      onLeave={() => {
                        setHoveredKey((prev) => (prev === itemKey ? null : prev));
                        if (lockedKey === null) {
                          inspectingCardRef.current = false;
                          onInspectBoardCard?.(null, null);
                        } else if (lockedKey !== itemKey) {
                          const lockedItem = effectiveWave.find(
                            (w, wIdx) => `${w.cardId}-${wIdx}` === lockedKey,
                          );
                          if (lockedItem) {
                            onInspectBoardCard?.(lockedItem.cardId, null);
                          }
                        }
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (lockedKey === itemKey) {
                          setLockedKey(null);
                          setHoveredKey(itemKey);
                          inspectingCardRef.current = true;
                          onInspectBoardCard?.(item.cardId, null);
                        } else {
                          setLockedKey(itemKey);
                          setHoveredKey(itemKey);
                          inspectingCardRef.current = true;
                          onInspectBoardCard?.(item.cardId, null);
                        }
                      }}
                    />
                  );
                })}
              </div>
            )}

            {/* STATE B: Turn 3 Endgame Wave — Final Pressure Settlement Explanatory Card */}
            {isEndgameState && (
              <div
                data-testid="enemy-hq-endgame-card"
                className="relative h-full max-h-[380px] w-full max-w-[780px] rounded-[8px] border border-[#C47B68]/80 shadow-[0_16px_38px_rgba(0,0,0,0.72)] overflow-hidden flex flex-row items-center gap-5 sm:gap-7 px-5 sm:px-8 py-4"
                style={{
                  background:
                    'radial-gradient(ellipse at 24% 48%, rgba(84, 24, 22, 0.92) 0%, rgba(36, 12, 12, 0.94) 56%, rgba(18, 7, 8, 0.96) 100%)',
                }}
              >
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-[6px] rounded-[4px] border border-[#D4A47A]/28"
                />

                {/* Left Octagonal Crisis Pressure Seal */}
                <div className="relative z-10 shrink-0 flex flex-col items-center gap-2">
                  <div className="relative w-[104px] h-[104px] [@media(min-height:820px)]:w-[126px] [@media(min-height:820px)]:h-[126px] flex items-center justify-center drop-shadow-[0_10px_20px_rgba(0,0,0,0.85)]">
                    <svg viewBox="0 0 112 112" className="absolute inset-0 w-full h-full" aria-hidden="true">
                      <polygon
                        points="34,6 78,6 106,34 106,78 78,106 34,106 6,78 6,34"
                        fill="#3D0D0D"
                        stroke="#C5A46C"
                        strokeWidth="4.2"
                      />
                      <polygon
                        points="38,14 74,14 98,38 98,74 74,98 38,98 14,74 14,38"
                        fill="none"
                        stroke="#DFC492"
                        strokeOpacity="0.58"
                        strokeWidth="1.6"
                      />
                    </svg>
                    <div className="relative z-10 flex flex-col items-center justify-center leading-none">
                      <span
                        className="font-num font-bold text-[34px] [@media(min-height:820px)]:text-[42px]"
                        style={{ color: endgameStatusTone.color }}
                      >
                        {threshold.currentP}
                      </span>
                      <span className="font-songti font-bold text-[11px] [@media(min-height:820px)]:text-[12px] tracking-[0.12em] text-[#E8D8BC] mt-1">
                        {isEn ? 'PRESSURE' : '危机压力'}
                      </span>
                    </div>
                  </div>
                  {threshold.projectedFinalP !== threshold.currentP && (
                    <span className="font-num text-xs font-bold text-[#E6C598] px-2 py-0.5 rounded bg-black/45 border border-[#B89060]/45">
                      {isEn
                        ? `Turn-End P → ${threshold.projectedFinalP}`
                        : `预计回合末 P → ${threshold.projectedFinalP}`}
                    </span>
                  )}
                </div>

                {/* Right Explanatory Pressure Settlement Ledger */}
                <div className="relative z-10 flex-1 min-w-0 flex flex-col justify-center gap-2 [@media(min-height:820px)]:gap-3 text-left">
                  <div className="flex flex-wrap items-center gap-2">
                    <Flame className="w-4 h-4 text-[#E68A76] shrink-0" />
                    <h3 className="font-songti font-bold text-lg sm:text-2xl text-[#F7ECE0] tracking-[0.04em] leading-tight">
                      {isEn ? 'Turn 3 Final Pressure Reckoning' : '第 3 回合终局压力清算'}
                    </h3>
                    <span
                      className={`px-2 py-0.5 rounded-sm border text-[11px] sm:text-xs font-songti font-bold ${endgameStatusTone.bg}`}
                    >
                      {endgameStatusTone.label}
                    </span>
                  </div>

                  <p className="font-kaiti text-xs sm:text-sm [@media(min-height:820px)]:text-base text-[#E5D3BE] leading-relaxed">
                    {isEn
                      ? 'Final turn of this stage — no further enemy cards will deploy. Keep all three national pillars above 0 and bring Crisis Pressure (P) within the Collapse Limit before settling.'
                      : '本阶段终局回合已无后续敌方出牌。回合末将直接依据危机压力（P）进行阶段清算，请保持三项指标大于 0 并将危机压力压制在失控红线以内。'}
                  </p>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-0.5">
                    <div className="px-3 py-1.5 rounded bg-[#0E261D]/80 border border-[#6BB887]/55 flex items-center justify-between gap-2">
                      <span className="font-songti font-bold text-xs sm:text-sm text-[#CBEED5]">
                        {isEn ? 'Containment Goal' : '完全化解阈值'}
                      </span>
                      <span className="font-num font-bold text-sm sm:text-base text-[#85E0A5]">
                        P ≤ {threshold.targetP}
                      </span>
                    </div>
                    <div className="px-3 py-1.5 rounded bg-[#361110]/85 border border-[#D46B62]/65 flex items-center justify-between gap-2">
                      <span className="font-songti font-bold text-xs sm:text-sm text-[#F7CFCB]">
                        {isEn ? 'Collapse Threshold' : '失控崩溃红线'}
                      </span>
                      <span className="font-num font-bold text-sm sm:text-base text-[#F48A80]">
                        P &gt; {threshold.maxControlP}
                      </span>
                    </div>
                  </div>

                  {bossAttack && bossAttack.netStatueDamage > 0 && (
                    <div className="flex items-center gap-1.5 text-xs sm:text-sm font-songti font-bold text-[#E6C99E]">
                      <Skull className="w-3.5 h-3.5 text-[#E88376] shrink-0" />
                      <span>
                        {isEn
                          ? `Projected Turn-End Impact: -${bossAttack.netStatueDamage} ${getStatDisplayName(bossAttack.targetStat, true)}`
                          : `回合末大本营扣减：${getStatDisplayName(bossAttack.targetStat, false)} -${bossAttack.netStatueDamage}`}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* STATE C: Boss Shattered (P = 0) — Crisis Defeated Archival Plaque */}
            {shattered && (
              <div
                data-testid="enemy-hq-shattered-card"
                className="relative h-full max-h-[340px] w-full max-w-[700px] rounded-[8px] border border-[#89C79B]/75 shadow-[0_16px_38px_rgba(0,0,0,0.72)] overflow-hidden flex flex-row items-center gap-6 px-6 sm:px-9 py-5"
                style={{
                  background:
                    'radial-gradient(ellipse at 26% 48%, rgba(26, 62, 47, 0.92) 0%, rgba(15, 36, 28, 0.94) 58%, rgba(9, 21, 17, 0.96) 100%)',
                }}
              >
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-[6px] rounded-[4px] border border-[#A5D6B2]/28"
                />

                <div className="relative z-10 shrink-0 w-[96px] h-[96px] [@media(min-height:820px)]:w-[112px] [@media(min-height:820px)]:h-[112px] rounded-full border-2 border-[#A4D4B0]/80 bg-[#0D241B] flex flex-col items-center justify-center shadow-[0_8px_22px_rgba(0,0,0,0.68)]">
                  <CheckCircle2 className="w-6 h-6 text-[#8CE0A7] mb-0.5" />
                  <span className="font-num font-bold text-2xl sm:text-3xl leading-none text-[#EDF9F0]">
                    0
                  </span>
                  <span className="font-times font-bold text-[10px] tracking-[0.14em] text-[#A9D6B6] mt-0.5">
                    P = 0
                  </span>
                </div>

                <div className="relative z-10 flex-1 min-w-0 flex flex-col justify-center gap-2 text-left">
                  <h3 className="font-songti font-bold text-xl sm:text-2xl text-[#ECF8EE] tracking-[0.05em]">
                    {isEn ? 'Crisis Defeated · Pressure Neutralized' : '危机已击溃 · 压力归零'}
                  </h3>
                  <p className="font-kaiti text-sm sm:text-base text-[#C4DFCB] leading-relaxed">
                    {isEn
                      ? 'The Enemy HQ instrument has been neutralized (P = 0). No further enemy cards or pressure surges will deploy for the remainder of this stage.'
                      : '敌方大本营机械已彻底瘫痪（P = 0），本阶段不再部署任何后续敌方增援牌与危机压力增幅。'}
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Bottom Editorial Footer Bar — Quiet Exit Cue (Left) + Official 「出牌区」 Stamp (Bottom-Right) */}
          <div className="relative z-20 shrink-0 px-4 sm:px-5 pt-1 pb-2 border-t border-[#9A7D52]/25 flex items-center justify-between gap-3 bg-[#091315]/55">
            {!isSingleCardTray && (
              <span className="hidden sm:inline font-kaiti text-[11px] sm:text-xs text-[#9DB0AC] tracking-[0.04em] truncate min-w-0">
                {isTwoCardTray
                  ? isEn
                    ? 'Hover to inspect · ESC'
                    : '悬停查卡 · ESC 返回'
                  : isWaveState
                    ? isEn
                      ? 'Hover/click card for dossier · Click outside or ESC'
                      : '悬停或点击查牌 · 点击外部或按 ESC 返回'
                    : isEn
                      ? 'Click outside or ESC'
                      : '点击外部或按 ESC 返回'}
              </span>
            )}

            {/* Bottom-Right Editorial Corner Stamp: 「出牌区」 / Play Zone + Wave / Year / Surge */}
            <div
              data-testid="enemy-hq-play-zone-stamp"
              className="ml-auto flex items-center gap-2 sm:gap-2.5 min-w-0 max-w-full"
            >
              {stampMeta && (
                <span className="font-num font-bold text-[11px] sm:text-xs text-[#D8C39A] tracking-[0.03em] whitespace-nowrap truncate">
                  {stampMeta}
                </span>
              )}
              <span
                aria-hidden="true"
                className="h-3.5 w-px bg-[#9A7D52]/55 shrink-0"
              />
              <span
                className={`px-2.5 py-0.5 rounded-[3px] border font-songti font-bold text-xs sm:text-[13px] tracking-[0.12em] whitespace-nowrap shrink-0 shadow-sm ${
                  shattered
                    ? 'bg-[#122D22] border-[#82C296]/80 text-[#E5F7EA]'
                    : isEndgameState
                      ? 'bg-[#311312] border-[#CC7264]/85 text-[#FAE2DC]'
                      : 'bg-[#152528] border-[#C8AA7A]/80 text-[#F4EBD8]'
                }`}
              >
                {stampTitle}
              </span>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
