import type { PracticeView } from '../data/practiceDesk';
import React, { useEffect, useRef, useState } from 'react';
import {
  Shield,
  Skull,
  AlertTriangle,
  Undo2,
  Lock,
  RefreshCw,
  ScrollText,
  ShieldAlert,
} from 'lucide-react';
import type {
  CardId,
  GameState,
  LanguageMode,
  PlayValidation,
  Stats,
} from '../engine/types';
import { CARD_CATALOG, getEnemyRoleShortLabel } from '../engine/cards';
import { isHistoricalEventCard } from '../engine/argentinaCampaign';
import { hasEnemyTaunt } from '../engine/reducer';
import { audioDirector } from '../audio/AudioDirector';

interface WebGLFallbackProps {
  practice?: PracticeView;
  state: GameState;
  lang: LanguageMode;
  reason?: string;
  isAnimating?: boolean;
  hoveredCardUid: string | null;
  selectedCardUid: string | null;
  validations: Record<string, PlayValidation>;
  undoableCount?: number;
  undoSelecting?: boolean;
  highlightedRegimeInstanceId?: string | null;
  onHoverCard: (uid: string | null) => void;
  reducedMotion?: boolean;
  discarding?: boolean;
  onClickCard: (uid: string) => void;
  onClickUndoCard?: () => void;
  onSelectUndoPolicy?: (playId: string) => void;
  onClickLockedCard?: (uid: string, validation: PlayValidation) => void;
  onTargetEnemy: (instanceId: string) => void;
  onTargetBoss: () => void;
  onTargetShield: (instanceId: string) => void;
  onInspectBoardCard?: (cardId: CardId | null, instanceId?: string | null) => void;
}

// Enemy role 2-char display labels are sourced uniformly via `getEnemyRoleShortLabel`.

export const WebGLFallback: React.FC<WebGLFallbackProps> = ({
  practice,
  state,
  lang,
  reason,
  isAnimating = false,
  hoveredCardUid,
  selectedCardUid,
  validations,
  undoableCount,
  undoSelecting = false,
  highlightedRegimeInstanceId = null,
  onHoverCard,
  reducedMotion,
  discarding,
  onClickCard,
  onClickUndoCard,
  onSelectUndoPolicy,
  onClickLockedCard,
  onTargetEnemy,
  onTargetBoss,
  onTargetShield,
  onInspectBoardCard,
}) => {
  const isEn = lang === 'en';
  const activeValidation = selectedCardUid ? validations[selectedCardUid] : null;
  const selectedInst = selectedCardUid
    ? state.hand.find((c) => c.uid === selectedCardUid) ?? null
    : null;
  const selectedDef = selectedInst
    ? practice?.faces[selectedInst.cardId] ?? CARD_CATALOG[selectedInst.cardId]
    : null;

  const isBossShattered = state.boss.power <= 0 && state.outcome !== 'ongoing';
  const activeTaunt = hasEnemyTaunt(state);
  const bossBlockedByTaunt = activeTaunt && !selectedDef?.pierceTaunt;
  const canTargetBoss = Boolean(
    !isAnimating &&
      !undoSelecting &&
      !isBossShattered &&
      selectedCardUid &&
      activeValidation?.canTargetBoss &&
      !bossBlockedByTaunt,
  );

  const stagedPolicyCards = state.stagedPolicyCards ?? [];
  const effectiveUndoCount = undoableCount ?? state.turnUndoablePlayIds?.length ?? 0;
  const showUndoCard = !practice && Boolean(onClickUndoCard);
  const undoEnabled = !discarding && effectiveUndoCount > 0 && !isAnimating;
  const handLocked = isAnimating || undoSelecting || Boolean(practice?.guiding);

  const [undoShaking, setUndoShaking] = useState(false);
  const undoShakeTimerRef = useRef<number | null>(null);
  const undoShakeRafRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (undoShakeTimerRef.current !== null) window.clearTimeout(undoShakeTimerRef.current);
      if (undoShakeRafRef.current !== null) window.cancelAnimationFrame(undoShakeRafRef.current);
    };
  }, []);

  const triggerUndoRejectShake = () => {
    audioDirector.playForbiddenBuzz();
    if (undoShakeTimerRef.current !== null) {
      window.clearTimeout(undoShakeTimerRef.current);
      undoShakeTimerRef.current = null;
    }
    if (undoShakeRafRef.current !== null) {
      window.cancelAnimationFrame(undoShakeRafRef.current);
      undoShakeRafRef.current = null;
    }
    setUndoShaking(false);
    undoShakeRafRef.current = window.requestAnimationFrame(() => {
      undoShakeRafRef.current = null;
      setUndoShaking(true);
      undoShakeTimerRef.current = window.setTimeout(() => {
        undoShakeTimerRef.current = null;
        setUndoShaking(false);
      }, 210);
    });
  };

  const nextWave =
    state.nextEnemyWavePreview && state.nextEnemyWavePreview.length > 0
      ? state.nextEnemyWavePreview
      : (state.enemyNextAction.nextEnemyWave ?? []);

  const showEnemyArea = !practice || state.enemyMinions.length > 0;
  const showPlayerArea = !practice || state.playerMinions.length > 0 || state.playerOngoing.length > 0;
  const showParchmentLedger = !practice || stagedPolicyCards.length > 0;
  const showBoard = showEnemyArea || showPlayerArea || showParchmentLedger || state.enemyOngoing.length > 0;

  // Aggregate live parchment ledger tally
  let ledgerDmg = 0;
  let ledgerPDelta = 0;
  const ledgerNetStats: Stats = { CT: 0, FS: 0, RO: 0 };
  let hasStagedDeltas = false;
  for (const card of stagedPolicyCards) {
    if (typeof card.damageDealt === 'number') ledgerDmg += card.damageDealt;
    if (typeof card.pDelta === 'number') ledgerPDelta += card.pDelta;
    if (card.statDeltas) {
      hasStagedDeltas = true;
      ledgerNetStats.CT += card.statDeltas.CT ?? 0;
      ledgerNetStats.FS += card.statDeltas.FS ?? 0;
      ledgerNetStats.RO += card.statDeltas.RO ?? 0;
    }
  }
  if (!hasStagedDeltas) {
    ledgerNetStats.CT = (state.turnPlayerStatGains?.CT ?? 0) + (state.turnPlayerStatCons?.CT ?? 0);
    ledgerNetStats.FS = (state.turnPlayerStatGains?.FS ?? 0) + (state.turnPlayerStatCons?.FS ?? 0);
    ledgerNetStats.RO = (state.turnPlayerStatGains?.RO ?? 0) + (state.turnPlayerStatCons?.RO ?? 0);
  }
  const ledgerParts: string[] = [];
  (['CT', 'FS', 'RO'] as const).forEach((k) => {
    if (ledgerNetStats[k] !== 0) {
      ledgerParts.push(`${k} ${ledgerNetStats[k] > 0 ? '+' : ''}${ledgerNetStats[k]}`);
    }
  });
  if (ledgerDmg > 0) ledgerParts.push(isEn ? `DMG ${ledgerDmg}` : `打击 ${ledgerDmg}`);
  if (ledgerPDelta !== 0) ledgerParts.push(`P ${ledgerPDelta > 0 ? '+' : ''}${ledgerPDelta}`);

  return (
    <div className="relative w-full h-full walnut-surface flex flex-col justify-between p-4 pt-20 pb-16 overflow-y-auto archival-scroll select-none gap-3">
      {reason && (
        <div className="absolute top-4 left-4 z-20 px-3 py-1.5 rounded bg-[#0F1B1D] border border-[#9A7D52]/65 text-xs font-times font-bold text-[#CBB286] flex items-center gap-1.5">
          <AlertTriangle className="w-4 h-4" />
          <span>2.5D Tabletop Mode ({reason})</span>
        </div>
      )}

      {(!practice || practice.lesson === 3) && (
        <div className="flex flex-col items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={!canTargetBoss}
            onClick={() => canTargetBoss && onTargetBoss()}
            data-testid="fallback-boss-target"
            className={`px-6 py-2.5 rounded bg-[#122024] border-2 transition flex items-center gap-4 ${
              isBossShattered
                ? 'border-[#DFC17E] bg-[#102B22] cursor-default'
                : canTargetBoss
                  ? 'border-[#D4B782] ring-2 ring-[#C4A675]/80 bg-[#1A2D32] cursor-pointer'
                  : 'border-[#5A1A1E] cursor-default opacity-95'
            }`}
          >
            <Skull className="w-7 h-7 text-[#EFE9DC] shrink-0" />
            <div className="text-left">
              <div className="font-songti font-bold text-lg text-[#EFE9DC] flex items-center gap-2">
                <span>{isEn ? state.boss.name.en : state.boss.name.zh}</span>
                {isBossShattered ? (
                  <span className="px-1.5 py-0.5 rounded-sm bg-[#1D4638] border border-[#DFC17E] text-[11px] text-[#F8E7B8]">
                    {isEn ? 'SHATTERED' : '已击溃'}
                  </span>
                ) : (
                  bossBlockedByTaunt && (
                    <span className="px-1.5 py-0.5 rounded-sm bg-[#4D1613] border border-[#D46B62] text-[11px] text-[#F5DDD9] flex items-center gap-1">
                      <ShieldAlert className="w-3 h-3 text-[#E87A70]" />
                      <span>{isEn ? 'BLOCKED' : '阻挡中'}</span>
                    </span>
                  )
                )}
              </div>
              <div className="text-xs font-songti text-[#B8C4C2]">
                {isEn
                  ? `Contain ≤${state.boss.targetP} · Collapse >${state.boss.maxControlP} · P=0 Shatters`
                  : `化解 ≤${state.boss.targetP} · 失控 >${state.boss.maxControlP} · P=0 立即击溃`}
              </div>
            </div>
            <div
              className={`px-3.5 py-1.5 rounded font-num font-bold text-xl shrink-0 ${
                isBossShattered ? 'bg-[#1D4638] text-[#F8E7B8]' : 'bg-[#8E1B16] text-white'
              }`}
            >
              {isEn ? 'Pressure' : '压力'} {Math.max(0, state.boss.power)}
            </div>
          </button>

          {!practice && nextWave.length > 0 && state.phase === 'PLAYER_ACTION' && (
            <div className="flex flex-wrap items-center justify-center gap-1.5 px-3 py-1 rounded bg-[#0F1B1D] border border-[#9A7D52]/70 text-xs font-songti text-[#EFE9DC]">
              <span className="font-bold text-[#CBB286]">
                {isEn ? `Next Wave (T${nextWave[0].nextSubturn}):` : `下波增援（第${nextWave[0].nextSubturn}回合）：`}
              </span>
              {nextWave.map((item, idx) => (
                <span
                  key={`${item.cardId}-${idx}`}
                  onMouseEnter={() => onInspectBoardCard?.(item.cardId, null)}
                  onMouseLeave={() => onInspectBoardCard?.(null, null)}
                  className="px-2 py-0.5 rounded-sm bg-[#2E1211] border border-[#9E5248] text-[#F5E6DE] flex items-center gap-1 cursor-pointer"
                >
                  <span className="text-[10px] text-[#F2C7A4]">
                    {isEn ? item.roleBadge.en : item.roleBadge.zh}
                  </span>
                  <span className="font-bold">{isEn ? item.name.en : item.name.zh}</span>
                  <span className="font-num text-[#DFC17E]">{item.hp}</span>
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {showBoard && (
        <div className="mx-auto w-full max-w-6xl grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_270px] gap-3 items-stretch shrink-0">
          {/* Central Unified 2×5 Battlefield */}
          <div className="rounded parchment-panel border border-[#9A7D52] p-3.5 text-[#1A1612] space-y-3">
            {showEnemyArea && (
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <div className="text-xs font-songti font-bold uppercase tracking-wider text-[#5C4E3C]">
                    {isEn ? 'Enemy Frontline (5 Slots)' : '敌方阵线（5 槽位）'}
                  </div>
                  {state.enemyOngoing.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {state.enemyOngoing.map((reg) => {
                        const def = practice?.faces[reg.cardId] ?? CARD_CATALOG[reg.cardId];
                        return (
                          <span
                            key={reg.instanceId}
                            onMouseEnter={() => !undoSelecting && onInspectBoardCard?.(reg.cardId, null)}
                            onMouseLeave={() => onInspectBoardCard?.(null, null)}
                            className="px-2 py-0.5 rounded bg-[#3E1312] text-[#F5DDD9] border border-[#B8473E] text-[11px] font-songti font-bold"
                          >
                            {isEn ? def.name.en : def.name.zh}
                          </span>
                        );
                      })}
                    </div>
                  )}
                </div>
                <div className="grid grid-cols-5 gap-2">
                  {[0, 1, 2, 3, 4].map((slot) => {
                    const minion = state.enemyMinions.find((m) => m.slotIndex === slot);
                    const isIncapacitated = Boolean(minion && (minion.incapacitated || minion.hp <= 0));
                    const isTargetable = Boolean(
                      minion &&
                        !isIncapacitated &&
                        !isAnimating &&
                        !undoSelecting &&
                        activeValidation?.validEnemyTargetIds.includes(minion.instanceId),
                    );
                    const face = minion ? practice?.faces[minion.cardId] : undefined;
                    const catalogDef =
                      minion && minion.cardId !== 'ar2_corralito_gate'
                        ? CARD_CATALOG[minion.cardId]
                        : undefined;
                    const title = minion
                      ? isEn
                        ? face?.name.en ?? minion.name.en
                        : face?.name.zh ?? minion.name.zh
                      : '';
                    const roleKey = minion?.enemyRole ?? catalogDef?.enemyRole;
                    const shortRole = minion ? getEnemyRoleShortLabel(roleKey, minion.tauntBoss) : null;
                    const roleText = shortRole ? (isEn ? shortRole.en : shortRole.zh) : '';
                    const liveEsc = !isIncapacitated ? (minion?.escalatedBonus ?? 0) : 0;
                    const liveAura = !isIncapacitated ? (minion?.auraBuffBonus ?? 0) : 0;

                    return (
                      <div
                        key={`e-${slot}`}
                        onMouseEnter={() => {
                          if (minion && !undoSelecting) {
                            onInspectBoardCard?.(minion.cardId, minion.instanceId);
                          }
                        }}
                        onMouseLeave={() => {
                          if (minion) onInspectBoardCard?.(null, null);
                        }}
                      >
                        <button
                          type="button"
                          disabled={!minion || isIncapacitated || isAnimating || !isTargetable}
                          data-incapacitated={isIncapacitated ? 'true' : undefined}
                          onClick={() =>
                            minion && !isIncapacitated && isTargetable && onTargetEnemy(minion.instanceId)
                          }
                          className={`w-full h-24 rounded border-2 p-2 flex flex-col justify-between text-left transition ${
                            minion
                              ? isIncapacitated
                                ? 'bg-[#242527] text-[#A2A7AE] border-[#5B6066] opacity-80 cursor-not-allowed'
                                : isTargetable
                                  ? 'bg-[#6E1D15] text-[#FFF7E6] border-[#D4B782] ring-2 ring-[#C4A675] cursor-pointer'
                                  : 'bg-[#4A1916] text-[#F4ECDA] border-[#7E6240] cursor-default'
                              : 'bg-[#DFD6C5]/45 border-dashed border-[#A69982] cursor-default'
                          }`}
                        >
                          {minion ? (
                            <>
                              <div>
                                <div
                                  className={`text-sm font-songti font-bold leading-tight line-clamp-1 ${
                                    isIncapacitated ? 'line-through decoration-[#8E939A]/70' : ''
                                  }`}
                                >
                                  {title}
                                </div>
                                {(liveEsc > 0 || liveAura > 0) && (
                                  <div className="text-[10px] font-num font-bold text-[#F5C57A] mt-0.5 truncate">
                                    {[
                                      liveEsc > 0 ? (isEn ? `Grows +${liveEsc}` : `递增+${liveEsc}`) : '',
                                      liveAura > 0 ? (isEn ? `Buff +${liveAura}` : `增益+${liveAura}`) : '',
                                    ]
                                      .filter(Boolean)
                                      .join(' ')}
                                  </div>
                                )}
                              </div>
                              <div className="flex items-center justify-between gap-1 text-xs font-num font-bold">
                                {isIncapacitated ? (
                                  <span className="px-1.5 py-0.5 rounded-sm bg-[#141618] border border-[#6E747B] text-[10px] font-songti text-[#D4D8DD] truncate">
                                    {isEn ? 'INCAPACITATED' : '已失能'}
                                  </span>
                                ) : (
                                  <span className="px-1 py-0 rounded-sm bg-black/30 text-[11px] font-songti text-[#F2CFA8] truncate">
                                    {roleText}
                                  </span>
                                )}
                                <span
                                  className={`font-bold shrink-0 ${
                                    isIncapacitated ? 'text-[#A2A7AE]' : 'text-[#EFE0B8]'
                                  }`}
                                >
                                  HP {isIncapacitated ? 0 : minion.hp}
                                </span>
                              </div>
                            </>
                          ) : (
                            <span className="text-xs font-times text-[#8E816C] m-auto">
                              {isEn ? 'EMPTY' : '空槽位'}
                            </span>
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {showPlayerArea && (
              <div>
                <div className="text-xs font-songti font-bold uppercase tracking-wider text-[#5C4E3C] mb-1.5">
                  {isEn
                    ? 'Unified Permanent Board — Institutions & Regimes (5 Slots)'
                    : '我方常驻阵线 — 机构与长期体制（5 槽位共用）'}
                </div>
                <div className="grid grid-cols-5 gap-2">
                  {[0, 1, 2, 3, 4].map((slot) => {
                    const minion = state.playerMinions.find((m) => m.slotIndex === slot);
                    const regime = !minion
                      ? state.playerOngoing.find((o) => o.slotIndex === slot)
                      : undefined;

                    if (minion) {
                      const isUndoableUnit = Boolean(
                        undoSelecting && !isAnimating && minion.playedThisTurnPlayId && onSelectUndoPolicy,
                      );
                      const isTargetable = Boolean(
                        !isAnimating &&
                          !undoSelecting &&
                          activeValidation?.validShieldTargetIds.includes(minion.instanceId),
                      );
                      const face = practice?.faces[minion.cardId];
                      const title = isEn ? face?.name.en ?? minion.name.en : face?.name.zh ?? minion.name.zh;
                      const retDmg = minion.retaliateDamage ?? 0;
                      const isHist = !practice && isHistoricalEventCard(state, minion.cardId, 'board');

                      return (
                        <div
                          key={`p-${slot}`}
                          onMouseEnter={() => {
                            if (!undoSelecting) onInspectBoardCard?.(minion.cardId, minion.instanceId);
                          }}
                          onMouseLeave={() => onInspectBoardCard?.(null, null)}
                        >
                          <button
                            type="button"
                            disabled={isAnimating || (!isTargetable && !isUndoableUnit)}
                            onClick={() => {
                              if (isUndoableUnit && minion.playedThisTurnPlayId) {
                                onSelectUndoPolicy?.(minion.playedThisTurnPlayId);
                              } else if (isTargetable) {
                                onTargetShield(minion.instanceId);
                              }
                            }}
                            className={`w-full h-24 rounded border-2 p-2 flex flex-col justify-between text-left transition ${
                              isHist ? 'ekon-historical-gold-edge' : ''
                            } ${
                              isUndoableUnit || isTargetable
                                ? 'bg-[#1D466D] text-white border-[#D4B782] ring-2 ring-[#C4A675] cursor-pointer'
                                : isHist
                                  ? 'bg-[#1C3349] text-[#EFE9DC] border-[#DFBC68] cursor-default'
                                  : 'bg-[#1C3349] text-[#EFE9DC] border-[#9A7D52] cursor-default'
                            }`}
                          >
                            <div>
                              <div className="text-sm font-songti font-bold leading-tight line-clamp-1">
                                {title}
                              </div>
                              {retDmg > 0 && (
                                <div className="text-[10px] font-songti text-[#EBD095] mt-0.5">
                                  {isEn ? `Counter ${retDmg}` : `反击 ${retDmg}`}
                                </div>
                              )}
                            </div>
                            <div className="flex items-center justify-between text-xs font-num font-bold">
                              <span className="flex items-center gap-0.5">
                                <Shield className="w-3.5 h-3.5 text-[#B5986A]" />
                                {isUndoableUnit ? (isEn ? 'UNDO' : '撤回') : minion.guardStat ?? 'AUTO'}
                              </span>
                              <span className="font-bold text-[#9FE2BF]">HP {minion.hp}</span>
                            </div>
                          </button>
                        </div>
                      );
                    }

                    if (regime) {
                      const def = practice?.faces[regime.cardId] ?? CARD_CATALOG[regime.cardId];
                      const isUndoableRegime = Boolean(
                        undoSelecting &&
                          !isAnimating &&
                          regime.playedThisTurnPlayId &&
                          onSelectUndoPolicy,
                      );
                      const isLockHighlighted = highlightedRegimeInstanceId === regime.instanceId;
                      const pTarget = regime.projectTarget ?? def.projectSpec?.targetSteps ?? 0;
                      const pProg = regime.projectProgress ?? 0;
                      const isHist = !practice && isHistoricalEventCard(state, regime.cardId, 'board');

                      return (
                        <div
                          key={`p-${slot}`}
                          onMouseEnter={() => {
                            if (!undoSelecting) onInspectBoardCard?.(regime.cardId, regime.instanceId);
                          }}
                          onMouseLeave={() => onInspectBoardCard?.(null, null)}
                        >
                          <button
                            type="button"
                            disabled={!isUndoableRegime}
                            data-testid={`fallback-regime-${regime.cardId}`}
                            onClick={() =>
                              isUndoableRegime &&
                              regime.playedThisTurnPlayId &&
                              onSelectUndoPolicy?.(regime.playedThisTurnPlayId)
                            }
                            className={`w-full h-24 rounded border-2 p-2 flex flex-col justify-between text-left transition ${
                              isHist && !isLockHighlighted ? 'ekon-historical-gold-edge' : ''
                            } ${
                              isUndoableRegime
                                ? 'bg-[#1A3B57] hover:bg-[#234F73] text-[#FFF7E6] border-[#D4B782] ring-2 ring-[#C4A675] cursor-pointer'
                                : isLockHighlighted
                                  ? 'bg-[#5A1815] text-[#FFF4EA] border-[#E0685D] ring-2 ring-[#D9554A] cursor-default'
                                  : isHist
                                    ? 'bg-[#15293B] text-[#EFE9DC] border-[#DFBC68] cursor-default'
                                    : 'bg-[#15293B] text-[#EFE9DC] border-[#9A7D52] cursor-default'
                            }`}
                          >
                            <div className="text-sm font-songti font-bold leading-tight line-clamp-2">
                              {isEn ? def.name.en : def.name.zh}
                            </div>
                            <div className="flex items-center justify-between gap-1 text-[11px] font-songti font-bold">
                              <span className="px-1 py-0 rounded-sm bg-black/30 text-[#DFC592] truncate">
                                {isUndoableRegime
                                  ? isEn
                                    ? 'UNDO'
                                    : '撤回'
                                  : isEn
                                    ? 'REGIME'
                                    : '体制'}
                              </span>
                              {pTarget > 0 && (
                                <span
                                  className={`px-1 py-0 rounded-sm font-num shrink-0 ${
                                    regime.projectStalled
                                      ? 'bg-[#5A1815] text-[#F5BEB8]'
                                      : regime.projectCompleted || pProg >= pTarget - 1
                                        ? 'bg-[#6A4E1F] text-[#FFF0C2]'
                                        : 'bg-black/35 text-[#EFE0B8]'
                                  }`}
                                >
                                  {regime.projectCompleted
                                    ? isEn
                                      ? 'DONE'
                                      : '已完成'
                                    : regime.projectStalled
                                      ? isEn
                                        ? 'PAUSED'
                                        : '暂停'
                                      : `${pProg}/${pTarget}`}
                                </span>
                              )}
                            </div>
                          </button>
                        </div>
                      );
                    }

                    return (
                      <div
                        key={`p-${slot}`}
                        className="h-24 rounded border-2 border-dashed border-[#A69982] bg-[#DFD6C5]/45 flex items-center justify-center"
                      >
                        <span className="text-xs font-times text-[#8E816C]">
                          {isEn ? 'EMPTY' : '空槽位'}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Right-Wing Archival Parchment Settlement Ledger (`公文结算台 / TURN LEDGER`) */}
          {showParchmentLedger && (
            <aside
              data-testid="fallback-parchment-ledger"
              className={`rounded parchment-panel border-2 p-3 text-[#1A1612] flex flex-col justify-between gap-2 ${
                undoSelecting ? 'border-[#C89B42] ring-2 ring-[#C89B42]/70' : 'border-[#9A7D52]'
              }`}
            >
              <div>
                <div className="border-b border-[#8C7552]/55 pb-1.5 mb-2 flex items-center justify-between gap-1">
                  <div className="flex items-center gap-1.5">
                    <ScrollText className="w-4 h-4 text-[#7A5E36] shrink-0" />
                    <span className="font-songti font-bold text-sm text-[#241B12]">
                      {isEn ? 'Turn Ledger' : '公文结算台'}
                    </span>
                  </div>
                  <span className="font-num font-bold text-xs text-[#6A5334]">
                    {stagedPolicyCards.length}
                  </span>
                </div>

                {stagedPolicyCards.length === 0 ? (
                  <div className="py-6 text-center text-xs font-kaiti text-[#6E5C45] border border-dashed border-[#9A7D52]/55 rounded">
                    {isEn
                      ? 'Short-term stamped decrees appear here'
                      : '本回合打出的短期政策将盖章归档于此'}
                  </div>
                ) : (
                  <div className="space-y-1.5 max-h-48 overflow-y-auto archival-scroll">
                    {stagedPolicyCards.map((staged) => {
                      const def = practice?.faces[staged.cardId] ?? CARD_CATALOG[staged.cardId];
                      const canUndoThis = Boolean(undoSelecting && !isAnimating && onSelectUndoPolicy);
                      const summary = isEn ? staged.summaryEn : staged.summaryZh;
                      return (
                        <div
                          key={staged.playId}
                          onMouseEnter={() => {
                            if (!undoSelecting) onInspectBoardCard?.(staged.cardId, null);
                          }}
                          onMouseLeave={() => onInspectBoardCard?.(null, null)}
                        >
                          <button
                            type="button"
                            disabled={!canUndoThis}
                            data-testid={`fallback-staged-${staged.cardId}`}
                            onClick={() => canUndoThis && onSelectUndoPolicy?.(staged.playId)}
                            className={`w-full px-2.5 py-1.5 rounded border text-left transition ${
                              canUndoThis
                                ? 'bg-[#5E1A16] hover:bg-[#7A221D] text-[#FFF7E6] border-[#D4B782] ring-1 ring-[#C4A675] cursor-pointer'
                                : 'bg-[#2C201B] text-[#EFE5D2] border-[#8B7048] cursor-default'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1 text-xs font-songti font-bold">
                              <span className="truncate">{isEn ? def.name.en : def.name.zh}</span>
                              <span className="px-1 py-0 rounded-sm bg-black/30 text-[10px] text-[#DFC592] shrink-0">
                                {canUndoThis
                                  ? isEn
                                    ? 'UNDO'
                                    : '撤回'
                                  : isEn
                                    ? 'ENACTED'
                                    : '已盖章'}
                              </span>
                            </div>
                            {summary && (
                              <div className="text-[10px] font-num opacity-85 mt-0.5 truncate">
                                {summary}
                              </div>
                            )}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="pt-2 border-t border-[#8C7552]/55 text-[11px] font-songti">
                <div className="font-bold text-[#3D2E1D]">
                  {isEn
                    ? `Enacted this turn: ${stagedPolicyCards.length}`
                    : `本回合已签发：${stagedPolicyCards.length} 项`}
                </div>
                <div className="font-num font-bold text-[#7D1914] mt-0.5 truncate">
                  {ledgerParts.join(' · ') ||
                    (isEn ? 'Cleared on End Turn' : '回合末结算后统一归档')}
                </div>
              </div>
            </aside>
          )}
        </div>
      )}

      {/* CT, FS and RO stand in the lower left corner, drawn by the HUD over both tables */}
      <div className="flex items-end justify-between gap-4 shrink-0 pl-40">
        <div className="flex gap-1.5 flex-1 justify-center min-w-0 relative">
          {!isAnimating && !reducedMotion && !state.turnPlayedActions.length && state.turnDeal?.overflow.map((inst, i) => (
            <div key={inst.uid} aria-hidden="true" className="flat-overflow pointer-events-none absolute right-12 bottom-0 z-20 w-32 h-36 p-2.5 bg-[#ece3d1] text-[#281911] border-2 border-[#8e1b16] shadow-lg"
              style={{ animationDelay: (0.41 * i) + 's' }}>
              {isEn ? CARD_CATALOG[inst.cardId].name.en : CARD_CATALOG[inst.cardId].name.zh}
            </div>
          ))}
          {state.hand.map((inst, idx) => {
            const def = practice?.faces[inst.cardId] ?? CARD_CATALOG[inst.cardId];
            const val = validations[inst.uid];
            const isSelected = selectedCardUid === inst.uid;
            const isHovered = hoveredCardUid === inst.uid;
            const isNeedsReplace = Boolean(val?.needsRegimeReplace || val?.needsBoardSlotReplace);
            const isPlayable = discarding || !val || val.playable || isNeedsReplace;
            const isLocked = !discarding && Boolean(val && !val.playable && !isNeedsReplace);
            const isHist = !practice && isHistoricalEventCard(state, inst.cardId, 'hand');
            const slotNorm = state.hand.length > 1 ? (idx / (state.hand.length - 1)) * 2 - 1 : 0;
            const cardSizeCls = state.hand.length >= 9
              ? 'w-[104px] px-2 py-2 min-h-[112px]'
              : state.hand.length >= 7
                ? 'w-[128px] px-2.5 py-2.5 min-h-[124px]'
                : 'w-[168px] px-3 py-2.5 min-h-[138px]';
            const titleSizeCls = state.hand.length >= 9 ? 'text-sm' : state.hand.length >= 7 ? 'text-base' : 'text-lg';
            const summarySizeCls = state.hand.length >= 9 ? 'text-[11px]' : state.hand.length >= 7 ? 'text-xs' : 'text-[13px]';

            return (
              <button
                key={inst.uid}
                type="button"
                data-sound="off"
                data-historical-event={isHist ? 'true' : undefined}
                disabled={handLocked}
                onMouseEnter={() => {
                  if (handLocked) return;
                  if (hoveredCardUid !== inst.uid) audioDirector.playCardHover(slotNorm);
                  onHoverCard(inst.uid);
                }}
                onMouseLeave={() => onHoverCard(null)}
                onClick={() => {
                  if (handLocked) return;
                  if (isLocked && val) {
                    audioDirector.playFlipClick();
                    onClickLockedCard?.(inst.uid, val);
                    return;
                  }
                  onClickCard(inst.uid);
                }}
                onFocus={() => onHoverCard(inst.uid)}
                onBlur={() => onHoverCard(null)}
                className={`relative ${cardSizeCls} min-w-0 rounded border-2 text-left transition flex flex-col justify-between hover:z-10 hover:scale-110 focus-visible:z-10 focus-visible:scale-110 origin-bottom ${
                  isHist ? 'ekon-historical-gold-edge' : ''
                } ${
                  isSelected
                    ? 'bg-[#F8F3E8] text-[#1A1612] border-[#D4B782] ring-2 ring-[#C4A675] -translate-y-2 shadow-lg cursor-pointer'
                    : isPlayable
                      ? `bg-[#ECE3D1] text-[#1A1612] ${
                          discarding ? 'border-[#A63A2B] hover:border-[#E25D48]' : isHist ? 'border-[#D9B45D]' : 'border-[#8C7552]'
                        } hover:-translate-y-1.5 cursor-pointer ${
                          isHovered ? '-translate-y-1.5 border-[#C4A675]' : ''
                        }`
                      : 'bg-[#2C3338] text-[#9BA3AB] border-[#525B64] opacity-85 cursor-not-allowed'
                }`}
              >
                {isHovered && (
                  <span className="pointer-events-none absolute bottom-full mb-2 left-1/2 -translate-x-1/2 w-52 p-3 bg-[#efe4cc] border border-[#9a7847] text-[#261d15] text-sm shadow-lg z-30">
                    <strong className="block mb-1">{isEn ? def.name.en : def.name.zh}</strong>
                    {isEn ? def.effectSummary.en : def.effectSummary.zh}
                  </span>
                )}
                <div>
                  <div className="flex items-center justify-between gap-1 text-xs font-num font-bold">
                    <span className={isLocked ? 'text-[#D67C74]' : 'text-[#8E1B16]'}>
                      {Object.entries(def.cost)
                        .map(([k, c]) => `-${c} ${k}`)
                        .join(' ') || (isEn ? 'FREE' : '无费')}
                    </span>
                    {isLocked && <Lock className="w-3.5 h-3.5 text-[#D8746A] shrink-0" />}
                  </div>
                  <div className={`${titleSizeCls} font-songti font-bold leading-tight mt-1 line-clamp-1`}>
                    {isEn ? def.name.en : def.name.zh}
                  </div>
                  {isNeedsReplace && (
                    <div className="mt-1 px-1.5 py-0.5 rounded-sm bg-[#1A3047] border border-[#C4A675] text-[#F5EFE2] text-[10px] font-songti font-bold inline-flex items-center gap-1">
                      <RefreshCw className="w-2.5 h-2.5 text-[#DFC17E] shrink-0" />
                      <span>{isEn ? 'REPLACE SLOT' : '需替换槽位'}</span>
                    </div>
                  )}
                </div>
                <div className={`${summarySizeCls} font-songti opacity-90 mt-1.5 line-clamp-2`}>
                  {isEn
                    ? def.effectLinesEn?.[0] ?? def.effectSummary.en
                    : def.effectLinesZh?.[0] ?? def.effectSummary.zh}
                </div>
              </button>
            );
          })}

          {showUndoCard && (
            <button
              type="button"
              disabled={isAnimating}
              aria-disabled={!undoEnabled}
              data-undo-enabled={undoEnabled ? 'true' : 'false'}
              data-sound="off"
              data-testid="fallback-undo-btn"
              onMouseEnter={() => {
                if (!isAnimating && !undoSelecting) audioDirector.playCardHover(1);
              }}
              onClick={() => {
                if (isAnimating) return;
                if (undoEnabled) {
                  onClickUndoCard?.();
                } else {
                  triggerUndoRejectShake();
                }
              }}
              className={`${state.hand.length >= 9 ? 'w-24 px-2 py-2 min-h-[112px]' : 'w-32 px-2.5 py-2.5 min-h-[128px]'} min-w-0 rounded border-2 text-left transition flex flex-col justify-between ${
                undoShaking ? 'animate-padlock-shake' : ''
              } ${
                undoSelecting
                  ? 'bg-[#17362D] text-[#F7F1E2] border-[#DFC17E] ring-2 ring-[#C4A675] -translate-y-1.5 cursor-pointer'
                  : undoEnabled
                    ? 'bg-[#10241F] text-[#EFE9DC] border-[#C4A675] hover:-translate-y-1.5 hover:bg-[#17342C] cursor-pointer'
                    : 'bg-[#22302D] text-[#C9C6BD] border-[#7F755F] cursor-not-allowed'
              }`}
            >
              <div className="flex items-center justify-between gap-1 text-xs font-num font-bold">
                <span
                  className={`flex items-center gap-1 ${
                    undoEnabled || undoSelecting ? 'text-[#DFC17E]' : 'text-[#BDB08F]'
                  }`}
                >
                  <Undo2 className="w-3.5 h-3.5 shrink-0" />
                  <span>{isEn ? 'UNDO' : '撤回'}</span>
                </span>
                <span
                  className={`px-1.5 py-0.5 rounded-sm bg-black/35 border text-[11px] ${
                    undoEnabled || undoSelecting
                      ? 'border-[#9A7D52]/70 text-[#F5E6C8]'
                      : 'border-[#7F755F]/75 text-[#C9C3B4]'
                  }`}
                >
                  {effectiveUndoCount}
                </span>
              </div>
              <div className="text-sm font-songti font-bold leading-tight mt-1">
                {isEn ? 'Retract Policy' : '撤回已出政策'}
              </div>
              <div className="text-[11px] font-songti opacity-85 mt-1 line-clamp-2">
                {undoSelecting
                  ? isEn
                    ? 'Pick a stamped policy above'
                    : '请在上方选择已盖章政策'
                  : undoEnabled
                    ? isEn
                      ? 'Click to retract a played policy'
                      : '点击选择本回合已出政策退回手牌'
                    : isEn
                      ? 'No policy played this turn'
                      : '本回合尚无可撤回政策'}
              </div>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
