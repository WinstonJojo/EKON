import type { PracticeView } from '../data/practiceDesk';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import type {
  CardInstance,
  CatalogCardId,
  CountryId,
  GameEvent,
  GameMode,
  GameState,
  LanguageMode,
  PlayValidation,
  StageNumber,
  SubturnNumber,
} from '../engine/types';
import { isHistoricalEventCard } from '../engine/argentinaCampaign';
import { audioDirector } from '../audio/AudioDirector';
import { Card3D } from './Card3D';
import { getOrCreateUndoCardTexture } from './CardTextureCache';
import { useHandDeal } from './handDeal';
import { getShredderThroatWorldPos, SHREDDER_ROT_Y } from './Shredder3D';
import {
  getHandReadPose,
  getHandSlotPose,
  getHandSlotSpacing,
  HAND_READ_SCALE,
  HAND_REST_SCALE,
  type ManualCameraView,
} from './spatialAnchors';

export interface HandArc3DProps {
  practice?: PracticeView;
  hand: CardInstance[];
  turnDeal?: GameState['turnDeal'];
  discarded?: GameEvent;
  discarding?: boolean;
  /** Changes with every new hand, which then comes out of the dealing machine card by card */
  handKey: string;
  gameMode?: GameMode;
  country?: CountryId;
  stage?: StageNumber;
  subturn?: SubturnNumber;
  routeBranch?: 'A' | 'B' | 'custom';
  /** Keeps a new hand in the machine, e.g. while something covers the desk */
  dealHold?: boolean;
  /** Playback speed the player has chosen (1 or 2) */
  speed?: number;
  lang: LanguageMode;
  cameraMode: ManualCameraView;
  clipboardOpen?: boolean;
  isAnimating: boolean;
  hoveredUid: string | null;
  selectedUid: string | null;
  reducedMotion?: boolean;
  validations: Record<string, PlayValidation>;
  suggestedCardIds?: CatalogCardId[];
  /** Number of enacted policy cards this turn that can currently be undone */
  undoableCount?: number;
  /** True while user is choosing a tabletop policy card to undo (hides hand fan) */
  undoSelecting?: boolean;
  onHoverCard: (uid: string | null) => void;
  onClickCard: (uid: string) => void;
  /** Triggered when clicking or dragging up the permanent rightmost Undo card */
  onClickUndoCard?: () => void;
  /** Fires on clicking a locked/unplayable card alongside 3D Padlock <=180ms shudder */
  onClickLockedCard?: (uid: string, validation: PlayValidation) => void;
  onPrepareCardOrigin?: (pos: [number, number, number]) => void;
}

const UNDO_CARD_UID = '__undo_policy_card__';

// Instant card-to-card hover switching (0ms); 95% of a lift lands in ~170ms, of a put-back in ~205ms
const HOVER_FRESH_ENTER_MS = 0;
const HOVER_SWITCH_DELAY_MS = 0;
const HOVER_OUT_HYSTERESIS_MS = 40;
const HAND_SMOOTH_LAMBDA = 17.5;
const HAND_PUTBACK_LAMBDA = 14.5;
const HAND_HIDE_LAMBDA = 12.0;
const DRAG_FOLLOW_LAMBDA = 28;
const DRAG_COMMIT_DY_PX = 56;
const NOOP_RAYCAST: THREE.Object3D['raycast'] = () => {};
const DEFAULT_MESH_RAYCAST: THREE.Object3D['raycast'] = THREE.Mesh.prototype.raycast;

interface ActiveDragVisual {
  uid: string;
  dx: number;
  dy: number;
  vx: number;
  vy: number;
  ready: boolean;
}

/**
 * V3.4 Luminous Jitter-Free Interactive Bottom Hand Fan:
 * - Req #1: Every hand card renders with `isHandCard` warm self-illumination + local Hand Key Light!
 * - Hides cleanly (cards tucked below viewport + hitboxes disabled) in `tabletop`, `statues`,
 *   `enemy_hq`, and card-targeting (`selectedUid !== null`) views!
 * - P1 Padlock Reject-Lock Shake: clicking a locked/unplayable hand card triggers a <=180ms metallic
 *   shudder + dull latch sound and reports to BankerDeskScene to highlight the responsible right-wing Regime!
 */
export const HandArc3D: React.FC<HandArc3DProps> = ({
  practice,
  hand,
  turnDeal,
  discarded,
  discarding = false,
  handKey,
  gameMode,
  country = 'argentina',
  stage = 1,
  subturn = 1,
  routeBranch = 'A',
  dealHold = false,
  speed = 1,
  lang,
  cameraMode,
  isAnimating,
  hoveredUid,
  selectedUid,
  reducedMotion = false,
  validations,
  suggestedCardIds,
  undoableCount = 0,
  undoSelecting = false,
  onHoverCard,
  onClickCard,
  onClickUndoCard,
  onClickLockedCard,
  onPrepareCardOrigin,
}) => {
  const [rejectMap, setRejectMap] = useState<Record<string, number>>({});
  const [dragVisual, setDragVisual] = useState<ActiveDragVisual | null>(null);
  const [undoHovered, setUndoHovered] = useState(false);

  const previewTap = useRef<string | null>(null);
  const suppressClick = useRef(false);
  const dragRafRef = useRef<number | null>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const dragRef = useRef<{
    uid: string;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    lastTime: number;
    dx: number;
    dy: number;
    vx: number;
    vy: number;
    movedPx: number;
    ready: boolean;
    basePos: [number, number, number];
  } | null>(null);

  const hoverEnterTimerRef = useRef<number | null>(null);
  const hoverOutTimerRef = useRef<number | null>(null);
  const pendingEnterUidRef = useRef<string | null>(null);
  const activeHoverUidRef = useRef<string | null>(hoveredUid);
  activeHoverUidRef.current = hoveredUid;

  const clearHoverTimers = useCallback(() => {
    if (hoverEnterTimerRef.current !== null) {
      window.clearTimeout(hoverEnterTimerRef.current);
      hoverEnterTimerRef.current = null;
    }
    if (hoverOutTimerRef.current !== null) {
      window.clearTimeout(hoverOutTimerRef.current);
      hoverOutTimerRef.current = null;
    }
    pendingEnterUidRef.current = null;
  }, []);

  const isHandHidden =
    cameraMode === 'tabletop' ||
    cameraMode === 'statues' ||
    cameraMode === 'enemy_hq' ||
    selectedUid !== null ||
    undoSelecting;

  const showUndoCard = !practice;
  const undoTexture = useMemo(
    () => (showUndoCard ? getOrCreateUndoCardTexture(undoableCount, lang) : null),
    [showUndoCard, undoableCount, lang],
  );

  const cancelActiveDrag = useCallback(() => {
    if (dragRafRef.current !== null) {
      window.cancelAnimationFrame(dragRafRef.current);
      dragRafRef.current = null;
    }
    dragCleanupRef.current?.();
    dragCleanupRef.current = null;
    dragRef.current = null;
    setDragVisual(null);
  }, []);

  useEffect(() => {
    if (isAnimating || isHandHidden) {
      clearHoverTimers();
      cancelActiveDrag();
      setUndoHovered(false);
      previewTap.current = null;
      suppressClick.current = false;
      if (
        document.body.style.cursor === 'pointer' ||
        document.body.style.cursor === 'grabbing' ||
        document.body.style.cursor === 'not-allowed'
      ) {
        document.body.style.cursor = 'auto';
      }
    }
  }, [isAnimating, isHandHidden, clearHoverTimers, cancelActiveDrag]);

  useEffect(() => {
    return () => {
      clearHoverTimers();
      cancelActiveDrag();
    };
  }, [clearHoverTimers, cancelActiveDrag]);

  const handleEnterSlot = useCallback(
    (uid: string, isPlayable: boolean, slotNorm: number) => {
      if (isAnimating || isHandHidden || dragRef.current) return;
      if (hoverOutTimerRef.current !== null) {
        window.clearTimeout(hoverOutTimerRef.current);
        hoverOutTimerRef.current = null;
      }
      document.body.style.cursor = isPlayable ? 'pointer' : 'not-allowed';

      if (activeHoverUidRef.current === uid) {
        if (hoverEnterTimerRef.current !== null) {
          window.clearTimeout(hoverEnterTimerRef.current);
          hoverEnterTimerRef.current = null;
        }
        pendingEnterUidRef.current = null;
        return;
      }

      if (hoverEnterTimerRef.current !== null) {
        window.clearTimeout(hoverEnterTimerRef.current);
        hoverEnterTimerRef.current = null;
      }

      const delayMs =
        activeHoverUidRef.current !== null ? HOVER_SWITCH_DELAY_MS : HOVER_FRESH_ENTER_MS;
      if (delayMs <= 0) {
        pendingEnterUidRef.current = null;
        activeHoverUidRef.current = uid;
        setUndoHovered(false);
        audioDirector.playCardHover(slotNorm);
        onHoverCard(uid);
        return;
      }

      if (pendingEnterUidRef.current === uid) return;
      pendingEnterUidRef.current = uid;
      hoverEnterTimerRef.current = window.setTimeout(() => {
        hoverEnterTimerRef.current = null;
        const targetUid = pendingEnterUidRef.current;
        pendingEnterUidRef.current = null;
        if (targetUid === uid && activeHoverUidRef.current !== uid) {
          activeHoverUidRef.current = uid;
          setUndoHovered(false);
          audioDirector.playCardHover(slotNorm);
          onHoverCard(uid);
        }
      }, delayMs);
    },
    [isAnimating, isHandHidden, onHoverCard],
  );

  const handleLeaveSlot = useCallback(
    (uid: string) => {
      if (dragRef.current) return;
      if (isHandHidden) {
        clearHoverTimers();
        return;
      }
      if (pendingEnterUidRef.current === uid) {
        if (hoverEnterTimerRef.current !== null) {
          window.clearTimeout(hoverEnterTimerRef.current);
          hoverEnterTimerRef.current = null;
        }
        pendingEnterUidRef.current = null;
      }
      if (hoverOutTimerRef.current !== null) {
        window.clearTimeout(hoverOutTimerRef.current);
      }
      hoverOutTimerRef.current = window.setTimeout(() => {
        hoverOutTimerRef.current = null;
        if (pendingEnterUidRef.current === null) {
          if (activeHoverUidRef.current !== null) {
            onHoverCard(null);
          }
          document.body.style.cursor = 'auto';
        }
      }, HOVER_OUT_HYSTERESIS_MS);
    },
    [isHandHidden, clearHoverTimers, onHoverCard],
  );

  const triggerLockedReject = useCallback(
    (uid: string, val: PlayValidation) => {
      audioDirector.playFlipClick();
      setRejectMap((prev) => ({ ...prev, [uid]: (prev[uid] ?? 0) + 1 }));
      onClickLockedCard?.(uid, val);
    },
    [onClickLockedCard],
  );

  const count = hand.length;
  const totalCount = count + (showUndoCard ? 1 : 0);
  const uids = useMemo(() => hand.map((card) => card.uid), [hand]);
  const overflow = useMemo(() => turnDeal?.overflow.map((c) => c.uid) ?? [], [turnDeal]);
  const deal = useHandDeal({
    uids,
    newUids: turnDeal?.uids,
    overflow,
    slotCount: totalCount,
    handKey,
    open: !isAnimating && !isHandHidden && !dealHold,
    speed,
    reducedMotion,
  });
  if (totalCount === 0 && overflow.length === 0 && !(discarded?.cardId && !reducedMotion)) return null;

  const centerIdx = (totalCount - 1) / 2;
  const activeIdx =
    dragVisual?.uid === UNDO_CARD_UID || (!hoveredUid && undoHovered)
      ? showUndoCard
        ? count
        : -1
      : hand.findIndex((c) => c.uid === (dragVisual?.uid ?? hoveredUid ?? selectedUid));

  const spacing = getHandSlotSpacing(totalCount);

  const computeDraggedWorldPos = (
    base: [number, number, number],
    dxPx: number,
    dyPx: number,
  ): [number, number, number] => {
    const worldDx = THREE.MathUtils.clamp(dxPx * 0.0088, -3.5, 3.5);
    const upward = Math.max(0, dyPx);
    const downward = Math.min(0, dyPx);
    const liftY = THREE.MathUtils.clamp(upward * 0.0082 + downward * 0.002, -0.18, 1.55);
    const fwdZ = THREE.MathUtils.clamp(upward * 0.0115, 0, 2.35);
    return [base[0] + worldDx, base[1] + 0.48 + liftY, base[2] - 0.32 - fwdZ];
  };

  return (
    <group>
      {turnDeal?.overflow.map((card) =>
        deal.isWaiting(card.uid) ? (
          <Card3D
            key={card.uid}
            cardId={card.cardId}
            lang={lang}
            isHandCard
            disableRaycast
            position={[0, -6, 7.8]}
            rotation={[0, 0, 0]}
            scale={HAND_REST_SCALE}
            flight={deal.flightOf(card.uid)}
          />
        ) : null,
      )}
      {discarded?.cardId && !reducedMotion && (
        <DiscardDrop
          key={discarded.seq}
          event={discarded}
          slotCount={totalCount + 1}
          lang={lang}
        />
      )}
      {hand.map((card, idx) => {
        const offset = idx - centerIdx;
        const slotNorm = count > 1 ? (idx / (count - 1)) * 2 - 1 : 0;
        const isWaiting = deal.isWaiting(card.uid);
        const isDraggingThis = !isAnimating && !isHandHidden && dragVisual?.uid === card.uid;
        const isHovered = !isAnimating && !isHandHidden && !isWaiting && hoveredUid === card.uid;
        const isSelected = !isAnimating && !isHandHidden && selectedUid === card.uid;
        const active = isDraggingThis || isHovered || isSelected;

        const val = validations[card.uid];
        const isPlayable =
          discarding || !val || val.playable || val.needsRegimeReplace || Boolean(val.needsBoardSlotReplace);
        const isRegimeForbidden = Boolean(val && !val.playable && val.reason === 'FORBIDDEN_BY_REGIME');
        const isLocked = val
          ? !val.playable &&
            (val.reason === 'FORBIDDEN_BY_REGIME' ||
              val.reason === 'INSUFFICIENT_STAT' ||
              val.reason === 'NO_MINION_QUOTA' ||
              val.reason === 'NO_POLICY_QUOTA')
          : false;
        const hasDanger = Boolean(val && val.dangerStats.length > 0);
        const isTutorialSuggested = Boolean(
          isPlayable && suggestedCardIds && suggestedCardIds.includes(card.cardId),
        );

        const rest = getHandSlotPose(idx, totalCount);
        const [staticX, restY, restZ] = rest.position;

        let spreadX = 0;
        if (!isAnimating && !isHandHidden && activeIdx >= 0 && idx !== activeIdx) {
          const dist = idx - activeIdx;
          const sign = dist > 0 ? 1 : -1;
          const falloff = Math.abs(dist) === 1 ? 1.0 : 0.45;
          spreadX = sign * (dragVisual ? 0.28 : 0.22) * falloff;
        }
        const visualX = staticX + spreadX;

        let visualPos: [number, number, number];
        let visualRot: [number, number, number];
        let cardScale: number;
        let hitPos: [number, number, number];
        let hitRot: [number, number, number];

        if (isAnimating || isHandHidden || isWaiting) {
          visualPos = [visualX, -1.65, 7.8];
          visualRot = [-0.45, 0, -offset * 0.05];
          cardScale = 0.7;
          hitPos = [staticX, -6.0, 7.8];
          hitRot = [-0.36, 0, 0];
        } else {
          if (isDraggingThis && dragVisual) {
            visualPos = computeDraggedWorldPos([staticX, restY, restZ], dragVisual.dx, dragVisual.dy);
            const forwardRatio = THREE.MathUtils.clamp(Math.max(0, dragVisual.dy) / 150, 0, 1);
            const bankZ = reducedMotion
              ? 0
              : THREE.MathUtils.clamp(-dragVisual.vx * 0.015, -0.28, 0.28);
            const bankY = reducedMotion
              ? 0
              : THREE.MathUtils.clamp(dragVisual.vx * 0.008, -0.15, 0.15);
            visualRot = [-0.24 - forwardRatio * 0.66, bankY, bankZ];
            cardScale = dragVisual.ready ? 1.02 : 0.96;
          } else {
            const read = getHandReadPose(idx, totalCount);
            visualPos = active ? [visualX, read.position[1], read.position[2]] : [visualX, restY, restZ];
            visualRot = active ? read.rotation : rest.rotation;
            cardScale = active ? HAND_READ_SCALE : HAND_REST_SCALE;
          }
          // Stationary column matching GitHub EKON hit area so hover/click stays effortless
          hitPos = [staticX, restY + 0.22, restZ + 0.06];
          hitRot = [-0.28, 0, 0];
        }

        const highlightMode =
          discarding && active
            ? 'target_red'
            : isSelected || (isDraggingThis && dragVisual?.ready && isPlayable)
              ? 'selected'
              : isDraggingThis
                ? isPlayable
                  ? 'target_gold'
                  : 'target_red'
                : isHovered
                  ? isPlayable
                    ? 'target_gold'
                    : 'target_red'
                  : isTutorialSuggested && !isWaiting
                    ? 'tutorial'
                    : isPlayable && !isWaiting
                      ? 'playable'
                      : 'none';

        const handlePointerDown = (e: ThreeEvent<PointerEvent>) => {
          if (isAnimating || isHandHidden) return;
          if (e.button === 2) return;
          e.stopPropagation();
          clearHoverTimers();
          cancelActiveDrag();
          // Touch has no persistent hover. A first tap inspects the card, another signs it.
          const touch = e.pointerType === 'touch';
          suppressClick.current = touch && (previewTap.current !== card.uid || hoveredUid !== card.uid);
          previewTap.current = touch ? card.uid : null;
          if (touch) onHoverCard(card.uid);
          if (isPlayable) audioDirector.playFlipClick();

          const basePos: [number, number, number] = [staticX, restY, restZ];
          onPrepareCardOrigin?.(visualPos);

          const now = performance.now();
          dragRef.current = {
            uid: card.uid,
            startX: e.clientX,
            startY: e.clientY,
            lastX: e.clientX,
            lastY: e.clientY,
            lastTime: now,
            dx: 0,
            dy: 0,
            vx: 0,
            vy: 0,
            movedPx: 0,
            ready: false,
            basePos,
          };

          const flushDragVisual = () => {
            dragRafRef.current = null;
            const d = dragRef.current;
            if (!d || d.uid !== card.uid) return;
            setDragVisual({
              uid: d.uid,
              dx: d.dx,
              dy: d.dy,
              vx: d.vx,
              vy: d.vy,
              ready: d.ready,
            });
          };

          const onWinMove = (ev: PointerEvent) => {
            const d = dragRef.current;
            if (!d || d.uid !== card.uid) return;
            const tNow = performance.now();
            const dtMs = Math.max(8, tNow - d.lastTime);
            const stepX = ev.clientX - d.lastX;
            const stepY = d.lastY - ev.clientY;
            const instVx = (stepX / dtMs) * 16.67;
            const instVy = (stepY / dtMs) * 16.67;

            d.dx = ev.clientX - d.startX;
            d.dy = d.startY - ev.clientY;
            d.vx = d.vx * 0.58 + instVx * 0.42;
            d.vy = d.vy * 0.58 + instVy * 0.42;
            d.lastX = ev.clientX;
            d.lastY = ev.clientY;
            d.lastTime = tNow;
            d.movedPx = Math.max(d.movedPx, Math.hypot(d.dx, d.dy));

            if (d.movedPx >= 8) {
              document.body.style.cursor = isPlayable ? 'grabbing' : 'not-allowed';
            }

            const nextReady =
              d.dy > DRAG_COMMIT_DY_PX || (d.movedPx > 92 && d.dy > 34);
            if (nextReady !== d.ready && isPlayable) {
              audioDirector.playDragReady(nextReady);
            }
            d.ready = nextReady;

            if (d.movedPx >= 7 && dragRafRef.current === null) {
              dragRafRef.current = window.requestAnimationFrame(flushDragVisual);
            }
          };

          const detachListeners = () => {
            window.removeEventListener('pointermove', onWinMove);
            window.removeEventListener('pointerup', onWinUp);
            window.removeEventListener('pointercancel', onWinCancel);
            window.removeEventListener('keydown', onWinKeyDown);
            window.removeEventListener('contextmenu', onWinCancel);
          };

          const onWinCancel = () => {
            if (dragRafRef.current !== null) {
              window.cancelAnimationFrame(dragRafRef.current);
              dragRafRef.current = null;
            }
            dragRef.current = null;
            dragCleanupRef.current = null;
            setDragVisual(null);
            document.body.style.cursor = 'auto';
            detachListeners();
          };

          const onWinKeyDown = (ke: KeyboardEvent) => {
            if (ke.key === 'Escape') {
              suppressClick.current = true;
              onWinCancel();
            }
          };

          const onWinUp = () => {
            const d = dragRef.current;
            if (dragRafRef.current !== null) {
              window.cancelAnimationFrame(dragRafRef.current);
              dragRafRef.current = null;
            }
            dragRef.current = null;
            dragCleanupRef.current = null;
            setDragVisual(null);
            document.body.style.cursor = 'auto';
            detachListeners();

            if (!d || d.uid !== card.uid) return;
            if (d.ready) {
              suppressClick.current = true;
              previewTap.current = null;
              const launchPos = computeDraggedWorldPos(d.basePos, d.dx, d.dy);
              if (isPlayable) {
                onPrepareCardOrigin?.(launchPos);
                onClickCard(card.uid);
              } else if (val) {
                triggerLockedReject(card.uid, val);
              }
            } else if (d.movedPx >= 10) {
              // Released back below commit threshold: smoothly return card to hand without firing click
              suppressClick.current = true;
            }
          };

          dragCleanupRef.current = detachListeners;
          window.addEventListener('pointermove', onWinMove, { passive: true });
          window.addEventListener('pointerup', onWinUp, { passive: true });
          window.addEventListener('pointercancel', onWinCancel, { passive: true });
          window.addEventListener('keydown', onWinKeyDown);
          window.addEventListener('contextmenu', onWinCancel);
        };

        const hitWidth = Math.max(0.76, spacing * 0.96);
        const hitHeight = 1.74;
        const hitboxDisabled = isAnimating || isHandHidden || isWaiting || practice?.guiding;
        const cardSmoothLambda = isDraggingThis
          ? DRAG_FOLLOW_LAMBDA
          : isAnimating || isHandHidden
            ? HAND_HIDE_LAMBDA
            : active
              ? HAND_SMOOTH_LAMBDA
              : HAND_PUTBACK_LAMBDA;

        return (
          <group key={card.uid}>
            {/* Stationary Invisible Raycast Hitbox (explicitly restores Mesh.prototype.raycast when re-enabled!) */}
            <mesh
              position={hitPos}
              rotation={hitRot}
              visible={!hitboxDisabled}
              raycast={hitboxDisabled ? NOOP_RAYCAST : DEFAULT_MESH_RAYCAST}
              onPointerOver={(e) => {
                if (hitboxDisabled || e.pointerType === 'touch') return;
                e.stopPropagation();
                handleEnterSlot(card.uid, isPlayable, slotNorm);
              }}
              onPointerOut={(e) => {
                if (hitboxDisabled) return;
                e.stopPropagation();
                if (e.pointerType !== 'touch') handleLeaveSlot(card.uid);
              }}
              onPointerDown={handlePointerDown}
              onClick={(e) => {
                if (hitboxDisabled) return;
                e.stopPropagation();
                clearHoverTimers();
                if (suppressClick.current) {
                  suppressClick.current = false;
                  return;
                }
                previewTap.current = null;
                if (!isPlayable && val) {
                  triggerLockedReject(card.uid, val);
                  return;
                }
                onPrepareCardOrigin?.(visualPos);
                onClickCard(card.uid);
              }}
            >
              <planeGeometry args={[hitWidth, hitHeight]} />
              <meshBasicMaterial
                transparent
                opacity={0}
                depthWrite={false}
                side={THREE.DoubleSide}
              />
            </mesh>

            {/* Smoothly Animated Luminous Visual Card Mesh (disableRaycast prevents feedback loop!) */}
            <Card3D
              cardId={card.cardId}
              practiceFace={practice?.faces[card.cardId]}
              lang={lang}
              position={visualPos}
              rotation={visualRot}
              scale={cardScale}
              isHandCard
              reducedMotion={reducedMotion}
              historicalEvent={
                !practice &&
                Boolean(gameMode) &&
                isHistoricalEventCard(
                  { mode: gameMode!, country, stage, subturn, routeBranch },
                  card.cardId,
                  'hand',
                )
              }
              isLocked={!discarding && (isRegimeForbidden || isLocked)}
              rejectNonce={rejectMap[card.uid] ?? 0}
              costDanger={hasDanger}
              highlightMode={highlightMode}
              smoothLambda={cardSmoothLambda}
              disableRaycast
              flight={isWaiting ? deal.flightOf(card.uid) : undefined}
            />
          </group>
        );
      })}

      {/* Permanent Rightmost "撤回 / UNDO" Card (hidden only in practice mode) */}
      {showUndoCard && (() => {
        const idx = count;
        const offset = idx - centerIdx;
        const undoEnabled = !discarding && undoableCount > 0;
        const isDraggingUndo = !isAnimating && !isHandHidden && dragVisual?.uid === UNDO_CARD_UID;
        const isHoveredUndo = !isAnimating && !isHandHidden && undoHovered;
        const activeUndo = isDraggingUndo || isHoveredUndo;

        const extraGap = count > 0 ? 0.1 : 0;
        const rest = getHandSlotPose(idx, totalCount);
        const staticX = rest.position[0] + extraGap;
        const [, restY, restZ] = rest.position;
        let spreadX = 0;
        if (!isAnimating && !isHandHidden && activeIdx >= 0 && idx !== activeIdx) {
          const dist = idx - activeIdx;
          const falloff = Math.abs(dist) === 1 ? 1.0 : 0.45;
          spreadX = (dragVisual ? 0.28 : 0.22) * falloff;
        }
        const visualX = staticX + spreadX;

        let visualPos: [number, number, number];
        let visualRot: [number, number, number];
        let cardScale: number;
        let hitPos: [number, number, number];
        let hitRot: [number, number, number];

        if (isAnimating || isHandHidden || deal.dealing) {
          visualPos = [visualX, -1.65, 7.8];
          visualRot = [-0.45, 0, -offset * 0.05];
          cardScale = 0.7;
          hitPos = [staticX, -6.0, 7.8];
          hitRot = [-0.36, 0, 0];
        } else {
          if (isDraggingUndo && dragVisual) {
            visualPos = computeDraggedWorldPos([staticX, restY, restZ], dragVisual.dx, dragVisual.dy);
            const forwardRatio = THREE.MathUtils.clamp(Math.max(0, dragVisual.dy) / 150, 0, 1);
            const bankZ = reducedMotion
              ? 0
              : THREE.MathUtils.clamp(-dragVisual.vx * 0.015, -0.28, 0.28);
            const bankY = reducedMotion
              ? 0
              : THREE.MathUtils.clamp(dragVisual.vx * 0.008, -0.15, 0.15);
            visualRot = [-0.24 - forwardRatio * 0.66, bankY, bankZ];
            cardScale = dragVisual.ready ? 1.02 : 0.96;
          } else {
            const read = getHandReadPose(idx, totalCount);
            visualPos = activeUndo
              ? [visualX, read.position[1], read.position[2]]
              : [visualX, restY, restZ];
            visualRot = activeUndo ? read.rotation : rest.rotation;
            cardScale = activeUndo ? HAND_READ_SCALE : HAND_REST_SCALE;
          }
          hitPos = [staticX, restY + 0.22, restZ + 0.06];
          hitRot = [-0.28, 0, 0];
        }

        const undoHighlightMode =
          isDraggingUndo && dragVisual?.ready && undoEnabled
            ? 'selected'
            : isDraggingUndo || isHoveredUndo
              ? undoEnabled
                ? 'target_gold'
                : 'none'
              : undoEnabled
                ? 'tutorial'
                : 'none';

        const triggerUndoReject = () => {
          audioDirector.playForbiddenBuzz();
          setRejectMap((prev) => ({
            ...prev,
            [UNDO_CARD_UID]: (prev[UNDO_CARD_UID] ?? 0) + 1,
          }));
        };

        const handleUndoPointerDown = (e: ThreeEvent<PointerEvent>) => {
          if (isAnimating || isHandHidden) return;
          if (e.button === 2) return;
          e.stopPropagation();
          clearHoverTimers();
          cancelActiveDrag();
          // Clear any prior hand-card touch preview suppression so tapping Undo always fires on first tap
          suppressClick.current = false;
          previewTap.current = null;
          if (e.pointerType === 'touch' && activeHoverUidRef.current !== null) {
            activeHoverUidRef.current = null;
            onHoverCard(null);
          }
          if (undoEnabled) audioDirector.playFlipClick();

          const basePos: [number, number, number] = [staticX, restY, restZ];
          const now = performance.now();
          dragRef.current = {
            uid: UNDO_CARD_UID,
            startX: e.clientX,
            startY: e.clientY,
            lastX: e.clientX,
            lastY: e.clientY,
            lastTime: now,
            dx: 0,
            dy: 0,
            vx: 0,
            vy: 0,
            movedPx: 0,
            ready: false,
            basePos,
          };

          const flushDragVisual = () => {
            dragRafRef.current = null;
            const d = dragRef.current;
            if (!d || d.uid !== UNDO_CARD_UID) return;
            setDragVisual({
              uid: d.uid,
              dx: d.dx,
              dy: d.dy,
              vx: d.vx,
              vy: d.vy,
              ready: d.ready,
            });
          };

          const onWinMove = (ev: PointerEvent) => {
            const d = dragRef.current;
            if (!d || d.uid !== UNDO_CARD_UID) return;
            const tNow = performance.now();
            const dtMs = Math.max(8, tNow - d.lastTime);
            const stepX = ev.clientX - d.lastX;
            const stepY = d.lastY - ev.clientY;
            d.dx = ev.clientX - d.startX;
            d.dy = d.startY - ev.clientY;
            d.vx = d.vx * 0.58 + ((stepX / dtMs) * 16.67) * 0.42;
            d.vy = d.vy * 0.58 + ((stepY / dtMs) * 16.67) * 0.42;
            d.lastX = ev.clientX;
            d.lastY = ev.clientY;
            d.lastTime = tNow;
            d.movedPx = Math.max(d.movedPx, Math.hypot(d.dx, d.dy));

            if (d.movedPx >= 8) {
              document.body.style.cursor = undoEnabled ? 'grabbing' : 'not-allowed';
            }

            const nextReady =
              d.dy > DRAG_COMMIT_DY_PX || (d.movedPx > 92 && d.dy > 34);
            if (nextReady !== d.ready && undoEnabled) {
              audioDirector.playDragReady(nextReady);
            }
            d.ready = nextReady;

            if (undoEnabled && d.movedPx >= 7 && dragRafRef.current === null) {
              dragRafRef.current = window.requestAnimationFrame(flushDragVisual);
            }
          };

          const detachListeners = () => {
            window.removeEventListener('pointermove', onWinMove);
            window.removeEventListener('pointerup', onWinUp);
            window.removeEventListener('pointercancel', onWinCancel);
            window.removeEventListener('keydown', onWinKeyDown);
            window.removeEventListener('contextmenu', onWinCancel);
          };

          const onWinCancel = () => {
            if (dragRafRef.current !== null) {
              window.cancelAnimationFrame(dragRafRef.current);
              dragRafRef.current = null;
            }
            dragRef.current = null;
            dragCleanupRef.current = null;
            setDragVisual(null);
            document.body.style.cursor = 'auto';
            detachListeners();
          };

          const onWinKeyDown = (ke: KeyboardEvent) => {
            if (ke.key === 'Escape') {
              suppressClick.current = true;
              onWinCancel();
            }
          };

          const onWinUp = () => {
            const d = dragRef.current;
            if (dragRafRef.current !== null) {
              window.cancelAnimationFrame(dragRafRef.current);
              dragRafRef.current = null;
            }
            dragRef.current = null;
            dragCleanupRef.current = null;
            setDragVisual(null);
            if (d && d.movedPx >= 8) {
              document.body.style.cursor = 'auto';
            }
            detachListeners();

            if (!d || d.uid !== UNDO_CARD_UID) return;
            if (d.ready) {
              suppressClick.current = true;
              if (undoEnabled) {
                onClickUndoCard?.();
              } else {
                triggerUndoReject();
              }
            } else if (d.movedPx >= 10) {
              suppressClick.current = true;
              if (!undoEnabled) {
                triggerUndoReject();
              }
            }
          };

          dragCleanupRef.current = detachListeners;
          window.addEventListener('pointermove', onWinMove, { passive: true });
          window.addEventListener('pointerup', onWinUp, { passive: true });
          window.addEventListener('pointercancel', onWinCancel, { passive: true });
          window.addEventListener('keydown', onWinKeyDown);
          window.addEventListener('contextmenu', onWinCancel);
        };

        const hitWidth = Math.max(0.76, spacing * 0.96) + 0.1;
        const hitHeight = 1.74;
        const hitboxDisabled = discarding || isAnimating || isHandHidden || deal.dealing;

        return (
          <group key={UNDO_CARD_UID}>
            <mesh
              position={hitPos}
              rotation={hitRot}
              visible={!hitboxDisabled}
              raycast={hitboxDisabled ? NOOP_RAYCAST : DEFAULT_MESH_RAYCAST}
              onPointerOver={(e) => {
                if (hitboxDisabled || dragRef.current || e.pointerType === 'touch') return;
                e.stopPropagation();
                clearHoverTimers();
                if (activeHoverUidRef.current !== null) {
                  activeHoverUidRef.current = null;
                  onHoverCard(null);
                }
                if (!undoHovered) {
                  audioDirector.playCardHover(1);
                }
                setUndoHovered(true);
                document.body.style.cursor = undoEnabled ? 'pointer' : 'not-allowed';
              }}
              onPointerOut={(e) => {
                if (hitboxDisabled || dragRef.current) return;
                e.stopPropagation();
                setUndoHovered(false);
                document.body.style.cursor = 'auto';
              }}
              onPointerDown={handleUndoPointerDown}
              onClick={(e) => {
                if (hitboxDisabled) return;
                e.stopPropagation();
                clearHoverTimers();
                if (suppressClick.current) {
                  suppressClick.current = false;
                  return;
                }
                if (undoEnabled) {
                  onClickUndoCard?.();
                } else {
                  triggerUndoReject();
                }
              }}
            >
              <planeGeometry args={[hitWidth, hitHeight]} />
              <meshBasicMaterial
                transparent
                opacity={0}
                depthWrite={false}
                side={THREE.DoubleSide}
              />
            </mesh>

            <Card3D
              cardId="gl_rate_hike"
              lang={lang}
              textureOverride={undoTexture}
              position={visualPos}
              rotation={visualRot}
              scale={cardScale}
              isHandCard
              isLocked={false}
              disabled={!undoEnabled}
              rejectNonce={rejectMap[UNDO_CARD_UID] ?? 0}
              highlightMode={undoHighlightMode}
              smoothLambda={
                isDraggingUndo
                  ? DRAG_FOLLOW_LAMBDA
                  : isAnimating || isHandHidden
                    ? HAND_HIDE_LAMBDA
                    : activeUndo
                      ? HAND_SMOOTH_LAMBDA
                      : HAND_PUTBACK_LAMBDA
              }
              disableRaycast
            />
          </group>
        );
      })()}
    </group>
  );
};

/** Shredded hand cards arc cleanly into the right-wing shredder throat and get chewed down by the twin blades. */
function DiscardDrop({
  event,
  slotCount,
  lang,
}: {
  event: GameEvent;
  slotCount: number;
  lang: LanguageMode;
}) {
  const start = getHandReadPose(event.source?.slotIndex ?? 0, slotCount).position;
  const above = getShredderThroatWorldPos(1.36);
  const mouth = getShredderThroatWorldPos(0.76);
  const elapsed = useRef(0);
  const [done, setDone] = useState(false);

  useFrame((_, dt) => {
    if (done) return;
    elapsed.current += Math.min(0.05, dt);
    if (elapsed.current > 0.64) setDone(true);
  });

  if (done || !event.cardId) return null;

  return (
    <Card3D
      cardId={event.cardId}
      lang={lang}
      isHandCard
      disableRaycast
      position={start}
      rotation={[-0.26, 0, 0]}
      scale={HAND_READ_SCALE}
      flight={(mesh) => {
        const t = elapsed.current;
        if (t <= 0.24) {
          const u = THREE.MathUtils.smoothstep(t, 0, 0.24);
          const arcLift = 0.44 * Math.sin(u * Math.PI);
          mesh.position.set(
            THREE.MathUtils.lerp(start[0], above[0], u),
            THREE.MathUtils.lerp(start[1], above[1], u) + arcLift,
            THREE.MathUtils.lerp(start[2], above[2], u),
          );
          mesh.rotation.set(
            THREE.MathUtils.lerp(-0.26, 0.14, u),
            THREE.MathUtils.lerp(0, SHREDDER_ROT_Y, u),
            -0.22 * Math.sin(u * Math.PI),
          );
          mesh.scale.setScalar(THREE.MathUtils.lerp(HAND_READ_SCALE, 0.56, u));
        } else {
          const feed = THREE.MathUtils.clamp((t - 0.24) / 0.38, 0, 1);
          // Stepped mechanical roller-bite intake with crisp blade jitter
          const bite = THREE.MathUtils.clamp(
            feed + 0.03 * Math.sin(feed * Math.PI * 6) * (1 - feed),
            0,
            1,
          );
          const jitter = Math.sin(t * 96) * 0.012 * (1 - feed * 0.4);
          mesh.position.set(
            THREE.MathUtils.lerp(above[0], mouth[0], bite) + jitter,
            THREE.MathUtils.lerp(above[1], mouth[1], bite),
            THREE.MathUtils.lerp(above[2], mouth[2], bite),
          );
          mesh.rotation.set(0.14, SHREDDER_ROT_Y, jitter * 1.4);
          mesh.scale.set(0.56, Math.max(0.012, 0.56 * (1 - bite * 0.97)), 0.56);
        }
        return true;
      }}
    />
  );
}
