import { useCallback, useEffect, useRef, useState } from 'react';
import type { APChartTab, CardId, GameState, LanguageMode } from '../engine/types';
import { CARD_CATALOG } from '../engine/cards';
import { audioDirector } from '../audio/AudioDirector';
import { ANCHOR_POSITIONS, getStagedPolicyAnchor } from '../scene/spatialAnchors';
import { compileChoreographyBeats } from './beatCompiler';
import { planPacing } from './pacing';
import {
  createInitialChoreographyState,
  type BeatRuntimeContext,
  type BeatTimingSnapshot,
  type CameraPresetId,
  type CardActivationTrigger,
  type ChoreographyBeat,
  type ChoreographyBeatKind,
  type ConduitStyle,
  type FloatingNumberTone,
  type ManualCameraView,
  type SceneChoreographyState,
  type SequencerSpeed,
  type StagedPolicyVanishItem,
} from './types';

export interface UseActionSequencerOptions {
  truthState: GameState;
  /** Disable sequencer playback while on home screen / attract mode */
  enabled?: boolean;
  /** Pause all pending beat & transient FX timers cleanly when tabbed away */
  paused?: boolean;
  /** Active display language for localized 3D floating delta text */
  lang?: LanguageMode;
  reducedMotion?: boolean;
  initialSpeed?: SequencerSpeed;
  /** Fires when a card's macro shift commits (for right-side AP board highlight pulse) */
  onApCommitFlash?: (tab: APChartTab, cardId?: CardId) => void;
  /** Fires after a full End-Turn enemy/ongoing resolution finishes so camera can return to overview */
  onTurnSequenceComplete?: (recommendedView: ManualCameraView) => void;
  /** Fires when sequencer begins a player-play or turn-resolution beat chain */
  onSequenceStart?: (kind: 'play' | 'turn') => void;
}

export interface UseActionSequencerResult {
  presentedState: GameState;
  choreography: SceneChoreographyState;
  cameraOverride: CameraPresetId | null;
  isAnimating: boolean;
  activeBeatKind: ChoreographyBeatKind | null;
  speed: SequencerSpeed;
  setSpeed: (s: SequencerSpeed) => void;
  skipAll: () => void;
  dismissSpotlight: () => void;
  recordHandOrigin: (pos: [number, number, number], options?: { fallback?: boolean }) => void;
  handleStampImpact: () => void;
}

interface PausableTimerEntry {
  id: number;
  group: 'sequence' | 'transient';
  fn: () => void;
  remainingMs: number;
  startedAt: number | null;
  timerId: number | null;
}

/** Floor for the anti-soft-lock timer; a longer settlement extends it to its own planned length. */
const WATCHDOG_TIMEOUT_MS = 60000;
function getLastEventSeq(state: GameState): number {
  if (state.lastEvents.length === 0) return state.eventSeq ?? 0;
  return state.lastEvents[state.lastEvents.length - 1].seq;
}

/**
 * V3.4 Master Action Sequencer:
 * - Decouples instant engine `truthState` from step-by-step `presentedState`.
 * - Passes speed-scaled `durationMs` & `impactRatio` into every 3D beat for exact 1-frame AV sync.
 * - Eliminates duplicate stamp audio/shake triggers (handled cleanly inside beat.onImpact).
 * - Guarantees >= 250ms buffers, clean trigger teardown on settle/remount, and watchdog anti-soft-lock.
 */
export function useActionSequencer({
  truthState,
  enabled = true,
  paused = false,
  lang = 'bilingual',
  reducedMotion = false,
  initialSpeed = 1,
  onApCommitFlash,
  onTurnSequenceComplete,
  onSequenceStart,
}: UseActionSequencerOptions): UseActionSequencerResult {
  const [presentedState, setPresentedState] = useState<GameState>(truthState);
  const [isAnimating, setIsAnimating] = useState(false);
  const [activeBeatKind, setActiveBeatKind] = useState<ChoreographyBeatKind | null>(null);
  const [cameraOverride, setCameraOverride] = useState<CameraPresetId | null>(null);
  const [speed, setSpeed] = useState<SequencerSpeed>(initialSpeed);
  const [choreography, setChoreography] = useState<SceneChoreographyState>(() => ({
    ...createInitialChoreographyState(),
    enemyHqTurnStartPower: truthState.boss.power,
  }));

  const prevTruthRef = useRef<GameState>(truthState);
  const latestTruthRef = useRef<GameState>(truthState);
  const prevEnabledRef = useRef<boolean>(enabled);
  const lastConsumedSeqRef = useRef<number>(getLastEventSeq(truthState));
  const turnStartBossPowerRef = useRef<number>(truthState.boss.power);
  const activeSequenceSettlesTurnRef = useRef<boolean>(false);
  const lastHandOriginRef = useRef<[number, number, number]>(ANCHOR_POSITIONS.defaultHandOrigin);
  const lastExplicitHandOriginAtRef = useRef<number>(-Infinity);
  const speedRef = useRef<SequencerSpeed>(speed);
  speedRef.current = speed;
  const langRef = useRef<LanguageMode>(lang);
  langRef.current = lang;

  const activeBeatTimingRef = useRef<BeatTimingSnapshot>({
    durationMs: 650,
    impactRatio: 0.56,
    speed: initialSpeed,
  });

  const callbacksRef = useRef({ onApCommitFlash, onTurnSequenceComplete, onSequenceStart });
  callbacksRef.current = { onApCommitFlash, onTurnSequenceComplete, onSequenceStart };

  const pausableTimersRef = useRef<Map<number, PausableTimerEntry>>(new Map());
  const spotlightTimer = useRef<number | null>(null);
  const timerSeqRef = useRef(0);
  const pausedRef = useRef<boolean>(paused);
  const runIdRef = useRef(0);
  const uniqueIdRef = useRef(0);
  const shakeNonceRef = useRef(0);

  const armTimerEntry = useCallback((entry: PausableTimerEntry) => {
    if (entry.timerId !== null) {
      window.clearTimeout(entry.timerId);
      entry.timerId = null;
    }
    entry.startedAt = performance.now();
    entry.timerId = window.setTimeout(() => {
      entry.timerId = null;
      entry.startedAt = null;
      pausableTimersRef.current.delete(entry.id);
      entry.fn();
    }, Math.max(0, entry.remainingMs));
  }, []);

  const clearTimerGroup = useCallback((group?: 'sequence' | 'transient') => {
    if (group !== 'transient') spotlightTimer.current = null;
    for (const [id, entry] of Array.from(pausableTimersRef.current.entries())) {
      if (group && entry.group !== group) continue;
      if (entry.timerId !== null) {
        window.clearTimeout(entry.timerId);
        entry.timerId = null;
      }
      entry.startedAt = null;
      pausableTimersRef.current.delete(id);
    }
  }, []);

  const dismissSpotlight = useCallback(() => {
    const id = spotlightTimer.current;
    if (pausedRef.current || id === null) return;
    const entry = pausableTimersRef.current.get(id);
    if (!entry) return;
    if (entry.timerId !== null) window.clearTimeout(entry.timerId);
    pausableTimersRef.current.delete(id);
    entry.fn();
  }, []);

  const clearAllTimers = useCallback(() => {
    clearTimerGroup();
  }, [clearTimerGroup]);

  const clearSequenceTimers = useCallback(() => {
    clearTimerGroup('sequence');
  }, [clearTimerGroup]);

  const scheduleTimer = useCallback(
    (fn: () => void, ms: number, group: 'sequence' | 'transient' = 'sequence') => {
      const id = ++timerSeqRef.current;
      const entry: PausableTimerEntry = {
        id,
        group,
        fn,
        remainingMs: Math.max(0, ms),
        startedAt: null,
        timerId: null,
      };
      pausableTimersRef.current.set(id, entry);
      if (!pausedRef.current) {
        armTimerEntry(entry);
      }
      return id;
    },
    [armTimerEntry],
  );

  // Freeze/resume every active beat, watchdog, floating-number, and conduit cleanup timer on background pause
  useEffect(() => {
    const prevPaused = pausedRef.current;
    pausedRef.current = paused;
    if (prevPaused === paused) return;

    if (paused) {
      const now = performance.now();
      for (const entry of pausableTimersRef.current.values()) {
        if (entry.timerId !== null) {
          window.clearTimeout(entry.timerId);
          entry.timerId = null;
          const elapsed = entry.startedAt !== null ? Math.max(0, now - entry.startedAt) : 0;
          entry.remainingMs = Math.max(0, entry.remainingMs - elapsed);
          entry.startedAt = null;
        }
      }
    } else {
      for (const entry of Array.from(pausableTimersRef.current.values())) {
        if (entry.timerId === null) {
          armTimerEntry(entry);
        }
      }
    }
  }, [paused, armTimerEntry]);

  const runtimeCtxRef = useRef<BeatRuntimeContext | null>(null);
  if (!runtimeCtxRef.current) {
    runtimeCtxRef.current = {
      updateChoreography: (updater) => setChoreography(updater),
      emitFloatingNumber: (pos, text, tone: FloatingNumberTone) => {
        const id = `fn_${++uniqueIdRef.current}`;
        const createdAt = performance.now();
        setChoreography((prev) => ({
          ...prev,
          floatingNumbers: [...prev.floatingNumbers.slice(-7), { id, pos, text, tone, createdAt }],
        }));
        scheduleTimer(
          () => {
            setChoreography((prev) => ({
              ...prev,
              floatingNumbers: prev.floatingNumbers.filter((f) => f.id !== id),
            }));
          },
          1320,
          'transient',
        );
      },
      emitConduit: (from, to, colorA, colorB, durationMs, style: ConduitStyle) => {
        const id = `arc_${++uniqueIdRef.current}`;
        const nonce = uniqueIdRef.current;
        const scaledDur = Math.max(140, Math.round(durationMs / activeBeatTimingRef.current.speed));
        setChoreography((prev) => ({
          ...prev,
          conduitArcs: [
            // One card can reach every enemy, shield and statue at once
            ...prev.conduitArcs.slice(-15),
            { id, nonce, from, to, colorA, colorB, durationMs: scaledDur, style },
          ],
        }));
        scheduleTimer(
          () => {
            setChoreography((prev) => ({
              ...prev,
              conduitArcs: prev.conduitArcs.filter((a) => a.id !== id),
            }));
          },
          scaledDur + 140,
          'transient',
        );
      },
      triggerShake: (amp, durationMs, fovPunchDeg, axis) => {
        const nonce = ++shakeNonceRef.current;
        setChoreography((prev) => ({
          ...prev,
          shakeTrigger: {
            nonce,
            amp,
            durationMs,
            fovPunchDeg,
            axis,
          },
        }));
      },
      triggerHitstop: (ms) => {
        setChoreography((prev) => ({
          ...prev,
          hitstopNonce: prev.hitstopNonce + 1,
          hitstopDurationMs: ms,
        }));
      },
      fireApCommitFlash: (tab, cardId) => {
        callbacksRef.current.onApCommitFlash?.(tab, cardId);
      },
      emitCardActivation: (params: Omit<CardActivationTrigger, 'id' | 'nonce'>) => {
        const nonce = ++uniqueIdRef.current;
        const id = `act_${nonce}`;
        const scaledDur = Math.max(
          220,
          Math.round((params.durationMs ?? 620) / activeBeatTimingRef.current.speed),
        );
        setChoreography((prev) => ({
          ...prev,
          cardActivations: [
            ...prev.cardActivations.slice(-7),
            { ...params, id, nonce, durationMs: scaledDur },
          ],
        }));
        scheduleTimer(
          () => {
            setChoreography((prev) => ({
              ...prev,
              cardActivations: prev.cardActivations.filter((a) => a.id !== id),
            }));
          },
          scaledDur + 200,
          'transient',
        );
      },
      getBeatTiming: () => activeBeatTimingRef.current,
    };
  }

  const clearTransientChoreography = useCallback((bumpDialSnap = false) => {
    setChoreography((prev) => ({
      ...createInitialChoreographyState(),
      dialMode: 'silent_quick',
      dialSnapNonce: bumpDialSnap ? prev.dialSnapNonce + 1 : prev.dialSnapNonce,
      enemyHqTurnStartPower: turnStartBossPowerRef.current,
    }));
  }, []);

  const skipAll = useCallback(() => {
    runIdRef.current += 1;
    clearAllTimers();
    const truth = latestTruthRef.current;
    // P previewed at 0 is not settled yet: skipping a card play must keep the pending total alive
    if (activeSequenceSettlesTurnRef.current || truth.outcome !== 'ongoing') {
      turnStartBossPowerRef.current = truth.boss.power;
    }
    activeSequenceSettlesTurnRef.current = false;
    clearTransientChoreography(true);
    setPresentedState(truth);
    setIsAnimating(false);
    setActiveBeatKind(null);
    setCameraOverride(null);
  }, [clearAllTimers, clearTransientChoreography]);

  const recordHandOrigin = useCallback(
    (pos: [number, number, number], options?: { fallback?: boolean }) => {
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (options?.fallback && now - lastExplicitHandOriginAtRef.current < 700) {
        return;
      }
      lastHandOriginRef.current = pos;
      if (!options?.fallback) {
        lastExplicitHandOriginAtRef.current = now;
      }
    },
    [],
  );

  /**
   * V3.4 P0-1 Fix: Stamp impact audio & camera shake are now triggered EXCLUSIVELY once
   * inside beat.onImpact at the exact frame `EnactedStamp3D` lands (zero double-slam!).
   */
  const handleStampImpact = useCallback(() => {
    // Intentionally kept as backward-compatible no-op hook so audio/shake never double-fire.
  }, []);

  useEffect(() => {
    latestTruthRef.current = truthState;
    const prevTruth = prevTruthRef.current;
    const currentSeq = getLastEventSeq(truthState);

    // Immediate snap when disabled (home screen), re-entering from Home (!prevEnabled && enabled),
    // fresh stage init, mode reset, or seq rewind
    const justEnabled = !prevEnabledRef.current && enabled;
    prevEnabledRef.current = enabled;

    const isFreshInitOrJump =
      !enabled ||
      justEnabled ||
      truthState.country !== prevTruth.country ||
      truthState.mode !== prevTruth.mode ||
      truthState.stage !== prevTruth.stage ||
      currentSeq <= lastConsumedSeqRef.current ||
      (truthState.subturn === 1 &&
        truthState.lastEvents.some((e) => e.type === 'TURN_STARTED') &&
        prevTruth.subturn === 1 &&
        prevTruth.hand.length > 0 &&
        !truthState.lastEvents.some((e) => e.type === 'CARD_PLAYED'));

    if (isFreshInitOrJump) {
      runIdRef.current += 1;
      clearAllTimers();
      turnStartBossPowerRef.current = truthState.boss.power;
      activeSequenceSettlesTurnRef.current = false;
      clearTransientChoreography(true);
      audioDirector.resetComboPitch();
      prevTruthRef.current = truthState;
      lastConsumedSeqRef.current = currentSeq;
      setPresentedState(truthState);
      setIsAnimating(false);
      setActiveBeatKind(null);
      setCameraOverride(null);
      return;
    }

    const newEvents = truthState.lastEvents.filter((e) => e.seq > lastConsumedSeqRef.current);
    prevTruthRef.current = truthState;
    lastConsumedSeqRef.current = currentSeq;

    if (newEvents.length === 0 || newEvents.every((e) => e.type === 'CARD_DISCARDED')) {
      setPresentedState(truthState);
      return;
    }

    // Immediate silent-quick state glide on UNDO_PLAYED_POLICY (click SFX owned by App.tsx; no duplicate click)
    // While state snaps smoothly, spawn crisp tactile vanish/retract dissolve ghosts for any removed waiting-area policies!
    if (newEvents.some((e) => e.type === 'POLICY_UNDONE')) {
      runIdRef.current += 1;
      clearSequenceTimers();
      if (activeSequenceSettlesTurnRef.current) {
        turnStartBossPowerRef.current = prevTruth.boss.power;
        activeSequenceSettlesTurnRef.current = false;
      }
      const prevStaged = prevTruth.stagedPolicyCards ?? [];
      const nextStagedIds = new Set((truthState.stagedPolicyCards ?? []).map((s) => s.playId));
      const removedEntries = prevStaged
        .map((staged, idx) => ({ staged, idx }))
        .filter(({ staged }) => !nextStagedIds.has(staged.playId));

      let undoVanish: SceneChoreographyState['stagedPolicyVanish'] = null;
      if (removedEntries.length > 0) {
        const vanishNonce = 1_000_000 + ++uniqueIdRef.current;
        const compactStack = prevStaged.length >= 4;
        const baseScale = compactStack ? 0.66 : 0.69;
        const staggerMs = reducedMotion ? 24 : 45;
        const perCardDurMs = reducedMotion ? 190 : 340;
        // Peel back in reverse chronological order (newest cascaded card lifts first)
        const reversed = [...removedEntries].reverse();
        const items: StagedPolicyVanishItem[] = reversed.map(({ staged, idx }, orderIdx) => ({
          id: `vanish_undo_${vanishNonce}_${staged.playId}`,
          playId: staged.playId,
          cardId: staged.cardId,
          pos: getStagedPolicyAnchor(idx, prevStaged.length, { undoSelecting: true }),
          scale: baseScale,
          tiltZ: 0,
          isIntl: Boolean(CARD_CATALOG[staged.cardId]?.origin?.startsWith('intl_')),
          reason: 'undo',
          delayMs: orderIdx * staggerMs,
          durationMs: perCardDurMs,
        }));
        undoVanish = {
          nonce: vanishNonce,
          reason: 'undo',
          items,
        };
        const totalCleanupMs = (items.length - 1) * staggerMs + perCardDurMs + 140;
        scheduleTimer(
          () => {
            setChoreography((prev) =>
              prev.stagedPolicyVanish?.nonce === vanishNonce
                ? { ...prev, stagedPolicyVanish: null }
                : prev,
            );
          },
          totalCleanupMs,
          'transient',
        );
      }

      setChoreography((prev) => ({
        ...createInitialChoreographyState(),
        dialMode: 'silent_quick',
        dialSnapNonce: prev.dialSnapNonce,
        enemyHqTurnStartPower: turnStartBossPowerRef.current,
        stagedPolicyVanish: undoVanish,
      }));
      setPresentedState(truthState);
      setIsAnimating(false);
      setActiveBeatKind(null);
      setCameraOverride(null);
      return;
    }

    // If an in-flight turn sequence was superseded before finishSequence ran, lock its settled baseline first
    if (activeSequenceSettlesTurnRef.current) {
      turnStartBossPowerRef.current = prevTruth.boss.power;
      activeSequenceSettlesTurnRef.current = false;
    }

    // Compile causality beats from preState -> truthState (player actions live-update; End-Turn settles real turn-end deltas)
    const compiled = compileChoreographyBeats(
      prevTruth,
      truthState,
      newEvents,
      lastHandOriginRef.current,
      reducedMotion,
      langRef.current,
      turnStartBossPowerRef.current,
    );

    const settlesAllStatsThisRun =
      compiled.isTurnSequence ||
      compiled.hasTurnStarted ||
      truthState.outcome !== 'ongoing';

    if (compiled.beats.length === 0) {
      if (settlesAllStatsThisRun) {
        turnStartBossPowerRef.current = truthState.boss.power;
      }
      activeSequenceSettlesTurnRef.current = false;
      setChoreography((prev) => ({
        ...prev,
        dialMode: 'silent_quick',
        enemyHqTurnStartPower: turnStartBossPowerRef.current,
      }));
      setPresentedState(truthState);
      setIsAnimating(false);
      setCameraOverride(null);
      return;
    }

    // Cancel any prior in-flight sequence timers and launch new sequence
    runIdRef.current += 1;
    const myRunId = runIdRef.current;
    clearSequenceTimers();
    activeSequenceSettlesTurnRef.current = settlesAllStatsThisRun;

    // Configure dial pass mode atomically with initialPresented without rewinding dials backward:
    // - Turn settlement / outcome: arm 'ceremonial' rolling wheels for actual end-of-turn deltas
    // - Player action: keep 'silent_quick' so dials glide smoothly & silently on impact
    setChoreography((prev) => ({
      ...prev,
      dialMode: settlesAllStatsThisRun ? 'ceremonial' : 'silent_quick',
      enemyHqTurnStartPower: turnStartBossPowerRef.current,
    }));
    setPresentedState(compiled.initialPresented);
    setIsAnimating(true);
    callbacksRef.current.onSequenceStart?.(compiled.isTurnSequence ? 'turn' : 'play');

    const ctx = runtimeCtxRef.current!;
    const speedDiv = speedRef.current;

    const finishSequence = () => {
      if (runIdRef.current !== myRunId) return;
      clearSequenceTimers();
      const truth = latestTruthRef.current;
      if (
        compiled.isTurnSequence ||
        compiled.hasTurnStarted ||
        truth.outcome !== 'ongoing'
      ) {
        turnStartBossPowerRef.current = truth.boss.power;
      }
      activeSequenceSettlesTurnRef.current = false;
      setChoreography((prev) => ({
        ...prev,
        dialMode: 'silent_quick',
        enemyHqTurnStartPower: turnStartBossPowerRef.current,
        stampTrigger: null,
        cardFlight: null,
        cardExit: null,
        dustBurst: null,
        paperShatter: null,
        shieldRipple: null,
        shieldFortify: null,
        playerHqHit: null,
        enemyHqFlap: null,
        enemyHqNixie: null,
        bossHandSlam: null,
        bossHandSlamWave: null,
        enemySpotlight: null,
        bossCurseFling: null,
        refundLamp: null,
        enemyExit: null,
        curseExit: null,
        curseEntry: null,
        affectedZones: null,
        pendingHqDelta: null,
        enemyHqHologramDrop: null,
        particleBursts: [],
        minionLunge: null,
        minionHit: null,
        minionIncapacitate: null,
        ongoingPulse: null,
        stagedPolicyVanish: null,
        ongoingVanish: null,
      }));
      setPresentedState(truth);
      setIsAnimating(false);
      setActiveBeatKind(null);
      setCameraOverride(null);
      if (compiled.hasTurnStarted) {
        audioDirector.resetComboPitch();
      }
      if (compiled.hasTurnStarted && truth.outcome === 'ongoing') {
        callbacksRef.current.onTurnSequenceComplete?.('overview');
      }
    };

    const pacing = planPacing(compiled.beats, compiled.isTurnSequence, speedDiv);
    const runBeat = (idx: number) => {
      if (runIdRef.current !== myRunId) return;
      if (idx >= compiled.beats.length) {
        const lastBeat = compiled.beats[compiled.beats.length - 1];
        if (lastBeat?.kind === 'ENEMY_CARD_SPOTLIGHT') {
          // Dismiss spotlight overlay and glide camera calmly back to overview before returning control
          setChoreography((prev) =>
            prev.enemySpotlight ? { ...prev, enemySpotlight: null } : prev,
          );
          setCameraOverride(null);
          scheduleTimer(finishSequence, pacing.spotlightReturnMs);
          return;
        }
        scheduleTimer(finishSequence, pacing.finalHoldMs);
        return;
      }

      const beat: ChoreographyBeat = compiled.beats[idx];
      const scaledDuration = pacing.duration(idx);
      const preDelay = pacing.preDelay(idx);
      const beatRate = Math.max(1, beat.durationMs) / scaledDuration;
      const impactDelay = preDelay + Math.round(scaledDuration * beat.impactRatio);

      setActiveBeatKind(beat.kind);
      setChoreography((prev) => {
        const clearCurse = Boolean(prev.curseExit || prev.curseEntry);
        const zones =
          (compiled.isTurnSequence || beat.kind === 'ENEMY_DEATH') &&
          beat.cameraHint === 'action_demo'
            ? (beat.affectedZones ?? null)
            : null;
        const clearSpotlight =
          beat.kind !== 'ENEMY_CARD_SPOTLIGHT' && Boolean(prev.enemySpotlight);
        const clearWave =
          beat.kind !== 'ENEMY_CARD_DROP_IN' && Boolean(prev.bossHandSlamWave);
        const clearStagedVanish =
          beat.kind !== 'STAGED_POLICY_VANISH' &&
          beat.kind !== 'BOSS_SHATTER' &&
          beat.kind !== 'OUTCOME_REVEAL' &&
          Boolean(prev.stagedPolicyVanish);
        const clearOngoingVanish =
          beat.kind !== 'PROJECT_VANISH' && Boolean(prev.ongoingVanish);
        const clearFloatingForDeath =
          beat.kind === 'ENEMY_DEATH' && prev.floatingNumbers.length > 0;
        if (
          prev.refundLamp === null &&
          !prev.enemyExit &&
          !prev.minionIncapacitate &&
          !clearCurse &&
          !clearSpotlight &&
          !clearWave &&
          !clearStagedVanish &&
          !clearOngoingVanish &&
          !clearFloatingForDeath &&
          (prev.affectedZones ?? null) === zones
        ) {
          return prev;
        }
        return {
          ...prev,
          refundLamp: null,
          enemyExit: null,
          minionIncapacitate: null,
          curseExit: null,
          curseEntry: null,
          affectedZones: zones,
          enemySpotlight: clearSpotlight ? null : prev.enemySpotlight,
          bossHandSlamWave: clearWave ? null : prev.bossHandSlamWave,
          stagedPolicyVanish: clearStagedVanish ? null : prev.stagedPolicyVanish,
          ongoingVanish: clearOngoingVanish ? null : prev.ongoingVanish,
          floatingNumbers: clearFloatingForDeath ? [] : prev.floatingNumbers,
        };
      });
      // Sequencer overrides use dedicated choreography presets (`action_demo`, `boss_loom`, `statue_*`)
      // and release cleanly back to the user's selected manual view (`overview` / top-down `tabletop`) on settle.
      if (beat.cameraHint) {
        setCameraOverride(beat.cameraHint);
      }

      if (beat.kind === 'ENEMY_CARD_SPOTLIGHT') {
        const startSpotlight = () => {
          if (runIdRef.current !== myRunId) return;
          activeBeatTimingRef.current = {
            durationMs: scaledDuration,
            impactRatio: beat.impactRatio,
            speed: beatRate,
          };
          beat.onStart?.(ctx);
          const nextBeat = compiled.beats[idx + 1];
          const nextIsSpotlight = nextBeat?.kind === 'ENEMY_CARD_SPOTLIGHT';
          const id = scheduleTimer(() => {
            if (runIdRef.current !== myRunId || spotlightTimer.current !== id) return;
            spotlightTimer.current = null;
            if (!nextIsSpotlight) {
              setChoreography((prev) =>
                prev.enemySpotlight ? { ...prev, enemySpotlight: null } : prev,
              );
            }
            runBeat(idx + 1);
          }, scaledDuration);
          spotlightTimer.current = id;
        };
        if (preDelay === 0) {
          startSpotlight();
        } else {
          scheduleTimer(startSpotlight, preDelay);
        }
        return;
      }

      // Start action after deliberate pre-beat buffer so camera & player eye settle cleanly
      scheduleTimer(() => {
        if (runIdRef.current !== myRunId) return;
        activeBeatTimingRef.current = {
          durationMs: scaledDuration,
          impactRatio: beat.impactRatio,
          speed: beatRate,
        };
        beat.onStart?.(ctx);
      }, preDelay);

      if (beat.staggeredImpacts && beat.staggeredImpacts.length > 0) {
        const baseDur = Math.max(1, beat.durationMs);
        const timeScale = scaledDuration / baseDur;
        for (const sub of beat.staggeredImpacts) {
          const subDelay = preDelay + Math.max(0, Math.round(sub.offsetMs * timeScale));
          scheduleTimer(() => {
            if (runIdRef.current !== myRunId) return;
            if (sub.applyToPresented) {
              const patchFn = sub.applyToPresented;
              setPresentedState((prev) => patchFn(prev, latestTruthRef.current));
            }
            sub.onImpact?.(ctx);
          }, subDelay);
        }
      } else {
        scheduleTimer(() => {
          if (runIdRef.current !== myRunId) return;
          if (beat.applyToPresented) {
            const patchFn = beat.applyToPresented;
            setPresentedState((prev) => patchFn(prev, latestTruthRef.current));
          }
          beat.onImpact?.(ctx);
        }, impactDelay);
      }

      scheduleTimer(() => {
        if (runIdRef.current !== myRunId) return;
        if (beat.staggeredImpacts && beat.staggeredImpacts.length > 0 && beat.applyToPresented) {
          // Defensive reconciliation ensures no staggered card can ever be missing before next beat
          const patchFn = beat.applyToPresented;
          setPresentedState((prev) => patchFn(prev, latestTruthRef.current));
        }
        runBeat(idx + 1);
      }, preDelay + scaledDuration);
    };

    // Watchdog anti-soft-lock guarantee
    scheduleTimer(finishSequence, Math.max(WATCHDOG_TIMEOUT_MS, pacing.totalMs * 1.25 + 4000));

    runBeat(0);
  }, [
    truthState,
    enabled,
    reducedMotion,
    clearAllTimers,
    clearSequenceTimers,
    clearTransientChoreography,
    scheduleTimer,
  ]);

  // Space / Escape fast-forward shortcut while animating
  useEffect(() => {
    if (!isAnimating || paused) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === ' ' || e.key === 'Escape') {
        const target = e.target as HTMLElement | null;
        if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
        e.preventDefault();
        if (spotlightTimer.current !== null) {
          e.stopImmediatePropagation();
          if (!e.repeat) dismissSpotlight();
          return;
        }
        skipAll();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [isAnimating, paused, skipAll, dismissSpotlight]);

  useEffect(() => clearAllTimers, [clearAllTimers]);

  return {
    presentedState,
    choreography,
    cameraOverride,
    isAnimating,
    activeBeatKind,
    speed,
    setSpeed,
    skipAll,
    dismissSpotlight,
    recordHandOrigin,
    handleStampImpact,
  };
}
