import React, { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import {
  getStageConfig,
  isRandomMode,
  CARD_CATALOG,
  CORRALITO_GATE_TOKEN,
  computeCarryOverPreview,
  createInitialState,
  gameReducer,
  getSubturnBriefing,
  hasNextStage,
  previewCardPlay,
  validatePlayCard,
} from './engine';
import type {
  APChartTab,
  APPreviewProjection,
  CardId,
  CountryId,
  LanguageMode,
  PlayTargetSelection,
  PlayValidation,
  StageNumber,
  StatKey,
  TransitionChoice,
} from './engine/types';
import { isLastTurn, turnsInStage } from './engine/reducer';
import { audioDirector, installInterfaceAudio, type AudioMode } from './audio/AudioDirector';
import { EntryScreen, SceneBoundary } from './components/EntryScreen';
import { getCountryScenario } from './data/scenarios';
import { useActionSequencer, type ManualCameraView } from './sequencer';
import { ExhibitHome } from './components/ExhibitHome';
import { SiteBackdrop } from './components/SiteBackdrop';
import { CountrySelectView } from './components/CountrySelectView';
import {
  APClipboard,
  resolveAffectedChartTarget,
  type ClipboardTab,
  type LinkedCardMeta,
  type MacroDualFocus,
} from './components/APClipboard';
import {
  BattleHudOverlay,
  type LockedRejectFeedback,
  type UndoablePolicyItem,
} from './components/BattleHudOverlay';
import { RegimeReplaceModal } from './components/RegimeReplaceModal';
import { PhaseTransitionModal } from './components/PhaseTransitionModal';
import { OutcomeModal } from './components/OutcomeModal';
import { OpeningFilm } from './components/OpeningFilm';
import { PauseMenu } from './components/PauseMenu';
import { TelegramReader } from './components/TelegramReader';
import { TypedCaption } from './components/TypedCaption';
import { settlingLoses } from './components/settlingLoses';
import { CAPITAL, RANDOM_CAPITAL, getFilmScript, type FilmAct } from './data/openingFilm';
import { getHandSlotPose } from './scene/spatialAnchors';
import type { TelegramText } from './components/telegramFace';
import { SettingsModal } from './components/SettingsModal';
import { useBackgroundPause } from './hooks/useBackgroundPause';
import {
  loadGraphicsSettings,
  saveGraphicsSettings,
  type FpsCap,
  type GraphicsQuality,
  type GraphicsSettings,
} from './settings/graphicsSettings';

/** From the first move over the telegram until its photograph begins to show, in the last moment of the move (LEAN_SEC in scene/CameraRig.tsx) */
const LEAN_MS = 385;

type AppView = 'start' | 'home' | 'country_select' | 'battle' | 'training';
type ViewTransitionPhase = 'idle' | 'leaving' | 'entering';
type ViewTransitionKind =
  | 'start_to_home'
  | 'dossier_forward'
  | 'dossier_back'
  | 'to_table'
  | 'from_table'
  | 'default';
interface ViewTransitionState {
  phase: ViewTransitionPhase;
  from: AppView;
  to: AppView;
  kind: ViewTransitionKind;
}
interface ViewTransitionSpec {
  leaveClass: string;
  enterClass: string;
  leaveMs: number;
  enterMs: number;
  /** What the picture is cut on: brown card between the main menu and the case files, black before and after the table */
  veilMode: 'none' | 'card' | 'black';
}
const VIEW_TRANSITION_SPECS: Record<ViewTransitionKind, ViewTransitionSpec> = {
  start_to_home: {
    leaveClass: 'ekon-tx-start-leave',
    enterClass: 'ekon-tx-home-from-start',
    leaveMs: 90,
    enterMs: 680,
    veilMode: 'none',
  },
  dossier_forward: {
    leaveClass: 'ekon-tx-dossier-leave-forward',
    enterClass: 'ekon-tx-dossier-enter-forward',
    leaveMs: 430,
    enterMs: 640,
    veilMode: 'card',
  },
  dossier_back: {
    leaveClass: 'ekon-tx-dossier-leave-back',
    enterClass: 'ekon-tx-dossier-enter-back',
    leaveMs: 300,
    enterMs: 620,
    veilMode: 'card',
  },
  to_table: {
    leaveClass: 'ekon-tx-to-table-leave',
    enterClass: 'ekon-tx-to-table-enter',
    leaveMs: 460,
    enterMs: 280,
    veilMode: 'black',
  },
  from_table: {
    leaveClass: 'ekon-tx-from-table-leave',
    enterClass: 'ekon-tx-from-table-enter',
    leaveMs: 200,
    enterMs: 620,
    veilMode: 'black',
  },
  default: {
    leaveClass: 'ekon-page-leaving',
    enterClass: 'animate-page-enter',
    leaveMs: 200,
    enterMs: 280,
    veilMode: 'black',
  },
};
function resolveViewTransitionKind(from: AppView, to: AppView): ViewTransitionKind {
  if (from === 'start' && to === 'home') return 'start_to_home';
  if (from === 'home' && to === 'country_select') return 'dossier_forward';
  if (from === 'country_select' && to === 'home') return 'dossier_back';
  if (to === 'battle' || to === 'training') return 'to_table';
  if ((from === 'battle' || from === 'training') && (to === 'home' || to === 'country_select')) {
    return 'from_table';
  }
  return 'default';
}
type CampaignMode = 'historical' | 'random';

let appRandomSeedNonce = 0;
function nextFreshRandomSeed(): number {
  appRandomSeedNonce = (appRandomSeedNonce + 1) >>> 0;
  let entropy = ((Date.now() & 0xffffffff) ^ Math.imul(appRandomSeedNonce, 0x9e3779b1)) >>> 0;
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    entropy = (entropy ^ buf[0]) >>> 0;
  } else {
    entropy = (entropy ^ ((Math.random() * 0x100000000) >>> 0)) >>> 0;
  }
  return entropy || 0x5a17f3c9;
}
type RetainedInspectTarget =
  | { kind: 'hand'; uid: string }
  | { kind: 'board'; cardId: CardId; instanceId: string | null };
const TrainingGround = React.lazy(() => import('./components/TrainingGround').then(m => ({ default: m.TrainingGround })));
const loadDesk = () => import('./scene/BankerDeskScene');
const BankerDeskScene = React.lazy(() => loadDesk().then(m => ({ default: m.BankerDeskScene })));

function detectReducedMotion(): boolean {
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

function buildLinkedCardMeta(
  cardId: CardId | null,
  overrideTab?: APChartTab | null,
): LinkedCardMeta | null {
  if (!cardId) return null;
  if (cardId === 'ar2_corralito_gate') {
    return {
      cardId,
      nameZh: CORRALITO_GATE_TOKEN.name.zh,
      nameEn: CORRALITO_GATE_TOKEN.name.en,
      typeLabelZh: CORRALITO_GATE_TOKEN.typeLabel.zh,
      typeLabelEn: CORRALITO_GATE_TOKEN.typeLabel.en,
      frameType: 'unit',
      apChartTab: overrideTab ?? 't_account',
      apConceptTagZh: '提现管制与准备金护盾',
      apConceptTagEn: 'Deposit Freeze & Reserve Buffer',
    };
  }
  const def = CARD_CATALOG[cardId];
  if (!def) return null;
  return {
    cardId,
    nameZh: def.name.zh,
    nameEn: def.name.en,
    typeLabelZh: def.typeLabel.zh,
    typeLabelEn: def.typeLabel.en,
    frameType: def.frameType,
    apChartTab: overrideTab ?? def.apChartTab,
    apConceptTagZh: def.apConceptTag.zh,
    apConceptTagEn: def.apConceptTag.en,
  };
}

export const App: React.FC = () => {
  const [view, setView] = useState<AppView>('start');
  const viewRef = useRef<AppView>('start');
  viewRef.current = view;
  const [sceneReady, setSceneReady] = useState(false);
  const [stageInitNonce, setStageInitNonce] = useState(0);
  const handleSceneReady = useCallback(() => setSceneReady(true), []);
  const [viewTransition, setViewTransition] = useState<ViewTransitionState>({
    phase: 'idle',
    from: 'start',
    to: 'start',
    kind: 'default',
  });
  const viewTransitionPhaseRef = useRef<ViewTransitionPhase>('idle');
  viewTransitionPhaseRef.current = viewTransition.phase;
  const pageLeaveTimerRef = useRef<number | null>(null);
  const pageEnterTimerRef = useRef<number | null>(null);
  const [lang, setLang] = useState<LanguageMode>('bilingual');
  const [audioMode, setAudioMode] = useState<AudioMode>(() => audioDirector.getMode());
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => detectReducedMotion());
  const [graphicsSettings, setGraphicsSettings] = useState<GraphicsSettings>(() =>
    loadGraphicsSettings(),
  );
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
  const isBackgroundPaused = useBackgroundPause();

  // 4-view manual camera state ('overview' | 'tabletop' | 'statues' | 'enemy_hq')
  const [cameraMode, setCameraMode] = useState<ManualCameraView>('overview');
  const cameraModeRef = useRef<ManualCameraView>('overview');
  cameraModeRef.current = cameraMode;
  const manualTabletopLockRef = useRef<boolean>(false);
  const prevCameraBeforeUndoRef = useRef<ManualCameraView>('overview');

  // The parchment stays closed until the player pulls it out.
  const [clipboardTab, setClipboardTab] = useState<ClipboardTab>('macro_dual');
  const [macroFocus, setMacroFocus] = useState<MacroDualFocus>('money_market');
  const [pinnedByUser, setPinnedByUser] = useState<boolean>(false);
  const pinnedByUserRef = useRef<boolean>(false);
  pinnedByUserRef.current = pinnedByUser;
  const [isHoveringPaper, setIsHoveringPaper] = useState<boolean>(false);
  const [retainedInspect, setRetainedInspect] = useState<RetainedInspectTarget | null>(null);
  const [frozenPlayPreview, setFrozenPlayPreview] = useState<APPreviewProjection | null>(null);
  const [commitFlashNonce, setCommitFlashNonce] = useState<number>(0);
  const [lastCommitSummary, setLastCommitSummary] = useState<string | null>(null);
  const [lastCommittedCardMeta, setLastCommittedCardMeta] = useState<LinkedCardMeta | null>(null);
  const isHoveringPaperRef = useRef<boolean>(false);
  isHoveringPaperRef.current = isHoveringPaper;
  const retainedInspectRef = useRef<RetainedInspectTarget | null>(null);
  retainedInspectRef.current = retainedInspect;
  const lastAutoSwitchedInspectKeyRef = useRef<string | null>(null);

  // Authoritative game engine state
  const [state, dispatch] = useReducer(gameReducer, undefined, () =>
    createInitialState(1, 'historical'),
  );

  // Interactive selection & inspection states
  const [hoveredCardUid, setHoveredCardUid] = useState<string | null>(null);
  const [selectedCardUid, setSelectedCardUid] = useState<string | null>(null);
  const [discarding, setDiscarding] = useState(false);
  const [undoSelecting, setUndoSelecting] = useState<boolean>(false);
  const [inspectedBoardCardId, setInspectedBoardCardId] = useState<CardId | null>(null);
  const [inspectedBoardInstanceId, setInspectedBoardInstanceId] = useState<string | null>(null);
  const [pendingReplace, setPendingReplace] = useState<{
    cardUid: string;
    targets?: PlayTargetSelection;
  } | null>(null);
  const [showTransitionModal, setShowTransitionModal] = useState<boolean>(false);
  const [outcomeDismissed, setOutcomeDismissed] = useState<boolean>(false);

  // Padlock Reject-Lock Shake feedback & 3D locking-regime highlight
  const [lockedRejectFeedback, setLockedRejectFeedback] = useState<LockedRejectFeedback | null>(
    null,
  );
  const [highlightedRegimeInstanceId, setHighlightedRegimeInstanceId] = useState<string | null>(
    null,
  );
  const lockedRejectNonceRef = useRef<number>(0);
  const lockedRejectTimerRef = useRef<number | null>(null);
  const regimeHighlightTimerRef = useRef<number | null>(null);
  const lastRejectAtRef = useRef<number>(0);

  // The way into a stage: the date while the table is set, a film, its last picture, a telegram, then the table itself
  const [film, setFilm] = useState<{ id: number; country: CountryId; stage: StageNumber; mode: CampaignMode; act: FilmAct } | null>(null);
  const filmCount = useRef(0);
  const act = view === 'battle' && film ? film.act : null;
  /** The table is there, but nobody has seen it yet */
  const filmRunning = act !== null && act !== 'table';
  /** Bent over the telegram on the table. A moment later its photograph takes over, and nobody sees the table any more. */
  const [leaning, setLeaning] = useState(false);
  const [leant, setLeant] = useState<'no' | 'over' | 'covered'>('no');
  /** Telegram whose date has been typed across the corner of the picture */
  const [captioned, setCaptioned] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  /** No WebGL: the flat table has neither lever nor telegram, so the briefing comes back as a sheet over it */
  const [flat, setFlat] = useState(false);
  // Before the film and after it, wait until the table has been drawn. In between it stands still.
  const waitsForTable = act === 'card' || act === 'holding';
  const tableWatch = useMemo(
    () => (film && waitsForTable ? { id: `${film.id}-${act}`, thorough: act === 'card' } : null),
    [film?.id, act, waitsForTable],
  );
  const [drawnWatch, setDrawnWatch] = useState('');
  const tableDrawn = flat ? sceneReady : tableWatch !== null && drawnWatch === tableWatch.id;
  const [manualBriefing, setManualBriefing] = useState(false);
  const [readBriefing, setReadBriefing] = useState('');
  const [trainingEntered, setTrainingEntered] = useState(false);
  /** The turn the player has ended with the lever */
  const [settleKey, setSettleKey] = useState<string | null>(null);

  const [undoCascadeNotice, setUndoCascadeNotice] = useState<{
    nonce: number;
    undoneTitleZh: string;
    undoneTitleEn: string;
    cascadedCount: number;
    cascadedNamesZh: string[];
    cascadedNamesEn: string[];
  } | null>(null);
  const undoCascadeNonceRef = useRef<number>(0);
  const undoCascadeTimerRef = useRef<number | null>(null);
  const prevEngineSnapRef = useRef({
    eventSeq: state.eventSeq,
    stage: state.stage,
    subturn: state.subturn,
    country: state.country,
    mode: state.mode,
    turnPlayedActions: state.turnPlayedActions,
  });

  // Timers for AP close grace & commit auto-retract (card hover open is instant 0ms!)
  const hoverCloseTimerRef = useRef<number | null>(null);
  const commitRetractTimerRef = useRef<number | null>(null);
  const lastPlayedShiftSummaryRef = useRef<{ en: string; zh: string } | null>(null);
  const lastPlayedCardMetaRef = useRef<LinkedCardMeta | null>(null);
  const lastPlayedMacroFocusRef = useRef<MacroDualFocus>('money_market');
  const langRef = useRef<LanguageMode>(lang);
  langRef.current = lang;

  const clearApTimers = useCallback(() => {
    if (hoverCloseTimerRef.current !== null) {
      window.clearTimeout(hoverCloseTimerRef.current);
      hoverCloseTimerRef.current = null;
    }
    if (commitRetractTimerRef.current !== null) {
      window.clearTimeout(commitRetractTimerRef.current);
      commitRetractTimerRef.current = null;
    }
    if (lockedRejectTimerRef.current !== null) {
      window.clearTimeout(lockedRejectTimerRef.current);
      lockedRejectTimerRef.current = null;
    }
    if (regimeHighlightTimerRef.current !== null) {
      window.clearTimeout(regimeHighlightTimerRef.current);
      regimeHighlightTimerRef.current = null;
    }
    if (undoCascadeTimerRef.current !== null) {
      window.clearTimeout(undoCascadeTimerRef.current);
      undoCascadeTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    const detachAudio = installInterfaceAudio();
    const unsubAudio = audioDirector.subscribe((next) => setAudioMode(next));

    let mq: MediaQueryList | null = null;
    const onMqChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    try {
      if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
        mq = window.matchMedia('(prefers-reduced-motion: reduce)');
        mq.addEventListener?.('change', onMqChange);
      }
    } catch {
      // ignore
    }

    return () => {
      detachAudio();
      unsubAudio();
      mq?.removeEventListener?.('change', onMqChange);
      clearApTimers();
      if (pageLeaveTimerRef.current !== null) {
        window.clearTimeout(pageLeaveTimerRef.current);
        pageLeaveTimerRef.current = null;
      }
      if (pageEnterTimerRef.current !== null) {
        window.clearTimeout(pageEnterTimerRef.current);
        pageEnterTimerRef.current = null;
      }
    };
  }, [clearApTimers]);

  // The case files are laid out while the player looks at the main menu, so that going to them is only a move of the camera
  const [deskLaid, setDeskLaid] = useState(false);
  useEffect(() => {
    if (view === 'country_select') setDeskLaid(true);
    else if (view !== 'home') setDeskLaid(false);
    else if (viewTransition.phase === 'idle') {
      const later = window.setTimeout(() => setDeskLaid(true), 150);
      return () => window.clearTimeout(later);
    }
  }, [view, viewTransition.phase]);

  // The table and its models are fetched while the player is still in the menus
  useEffect(() => {
    if (view !== 'home' && view !== 'country_select') return;
    const later = window.setTimeout(() => void loadDesk().catch(() => {}), view === 'home' ? 1200 : 700);
    return () => window.clearTimeout(later);
  }, [view]);

  const navigateToView = useCallback(
    (nextView: AppView, onBeforeSwap?: () => void) => {
      const fromView = viewRef.current;
      const kind = resolveViewTransitionKind(fromView, nextView);

      if (reducedMotion) {
        if (pageLeaveTimerRef.current !== null) {
          window.clearTimeout(pageLeaveTimerRef.current);
          pageLeaveTimerRef.current = null;
        }
        if (pageEnterTimerRef.current !== null) {
          window.clearTimeout(pageEnterTimerRef.current);
          pageEnterTimerRef.current = null;
        }
        viewTransitionPhaseRef.current = 'idle';
        viewRef.current = nextView;
        onBeforeSwap?.();
        setView(nextView);
        setViewTransition({ phase: 'idle', from: fromView, to: nextView, kind });
        return;
      }

      if (viewTransitionPhaseRef.current !== 'idle') {
        return;
      }

      const spec = VIEW_TRANSITION_SPECS[kind];
      viewTransitionPhaseRef.current = 'leaving';
      setViewTransition({ phase: 'leaving', from: fromView, to: nextView, kind });

      pageLeaveTimerRef.current = window.setTimeout(() => {
        pageLeaveTimerRef.current = null;
        viewTransitionPhaseRef.current = 'entering';
        viewRef.current = nextView;
        onBeforeSwap?.();
        setView(nextView);
        setViewTransition({ phase: 'entering', from: fromView, to: nextView, kind });

        pageEnterTimerRef.current = window.setTimeout(() => {
          pageEnterTimerRef.current = null;
          viewTransitionPhaseRef.current = 'idle';
          setViewTransition((prev) => ({ ...prev, phase: 'idle' }));
        }, spec.enterMs);
      }, spec.leaveMs);
    },
    [reducedMotion],
  );

  const handleApCommitFlash = useCallback((tab: APChartTab) => {
    setClipboardTab(tab);
    if (tab === 'macro_dual') {
      setMacroFocus(lastPlayedMacroFocusRef.current);
    }
    setFrozenPlayPreview(null);
    setCommitFlashNonce((n) => n + 1);

    const summary = lastPlayedShiftSummaryRef.current;
    if (summary) {
      setLastCommitSummary(langRef.current === 'en' ? summary.en : summary.zh);
    }
    if (lastPlayedCardMetaRef.current) {
      setLastCommittedCardMeta(lastPlayedCardMetaRef.current);
    }

    if (commitRetractTimerRef.current !== null) {
      window.clearTimeout(commitRetractTimerRef.current);
    }
    commitRetractTimerRef.current = window.setTimeout(() => {
      setLastCommitSummary(null);
      setLastCommittedCardMeta(null);
      commitRetractTimerRef.current = null;
    }, 1150);
  }, []);

  const handleTurnSequenceComplete = useCallback((recommendedView: ManualCameraView) => {
    if (recommendedView === 'overview' && !manualTabletopLockRef.current) {
      cameraModeRef.current = 'overview';
      setCameraMode('overview');
    } else if (recommendedView === 'tabletop') {
      cameraModeRef.current = 'tabletop';
      setCameraMode('tabletop');
    }
  }, []);

  const clearRetainedInspect = useCallback(() => {
    if (hoverCloseTimerRef.current !== null) {
      window.clearTimeout(hoverCloseTimerRef.current);
      hoverCloseTimerRef.current = null;
    }
    isHoveringPaperRef.current = false;
    setIsHoveringPaper(false);
    retainedInspectRef.current = null;
    setRetainedInspect(null);
    lastAutoSwitchedInspectKeyRef.current = null;
  }, []);

  const handleSequenceStart = useCallback(() => {
    setHoveredCardUid(null);
    setSelectedCardUid(null);
    setUndoSelecting(false);
    setInspectedBoardCardId(null);
    setInspectedBoardInstanceId(null);
    pinnedByUserRef.current = false;
    setPinnedByUser(false);
    clearRetainedInspect();
  }, [clearRetainedInspect]);

  // Full background pause for Web Audio (freezes AudioContext & BGM cleanly when tabbed away)
  useEffect(() => {
    audioDirector.setBackgroundPaused(isBackgroundPaused);
  }, [isBackgroundPaused]);

  // Sync user-controlled Reduced Motion preference to root CSS attribute
  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.reducedMotion = reducedMotion ? 'true' : 'false';
    }
  }, [reducedMotion]);
  useEffect(() => {
    document.documentElement.lang = lang === 'en' ? 'en' : 'zh-CN';
  }, [lang]);

  const handleChangeQuality = useCallback((quality: GraphicsQuality) => {
    setGraphicsSettings((prev) => {
      if (prev.quality === quality) return prev;
      const next: GraphicsSettings = { ...prev, quality };
      saveGraphicsSettings(next);
      return next;
    });
  }, []);

  const handleChangeFpsCap = useCallback((fpsCap: FpsCap) => {
    setGraphicsSettings((prev) => {
      if (prev.fpsCap === fpsCap) return prev;
      const next: GraphicsSettings = { ...prev, fpsCap };
      saveGraphicsSettings(next);
      return next;
    });
  }, []);

  const handleChangeAudioMode = useCallback((mode: AudioMode) => {
    audioDirector.setMode(mode);
  }, []);

  const handleOpenSettings = useCallback(() => {
    setSettingsOpen(true);
  }, []);

  const handleCloseSettings = useCallback(() => {
    setSettingsOpen(false);
  }, []);

  // V3.4 Causality Action Sequencer (localized floating deltas + speed-synced beats + full background pause)
  const sequencer = useActionSequencer({
    truthState: state,
    enabled: view === 'battle',
    paused: isBackgroundPaused || menuOpen || filmRunning,
    lang,
    reducedMotion,
    onApCommitFlash: handleApCommitFlash,
    onTurnSequenceComplete: handleTurnSequenceComplete,
    onSequenceStart: handleSequenceStart,
  });

  const { isAnimating } = sequencer;
  const presentedState = !sceneReady || state.stage !== sequencer.presentedState.stage
    ? state : sequencer.presentedState;
  const country = getCountryScenario(presentedState.country)!;
  const briefingKey = [presentedState.country, presentedState.mode, presentedState.stage, presentedState.subturn].join('-');
  const calm = !isAnimating && presentedState.outcome === 'ongoing';
  const readingTelegram = view === 'battle' && !flat && !filmRunning && calm && leaning;
  const sheetOpen = view === 'battle' && flat && !filmRunning && calm && (manualBriefing || readBriefing !== briefingKey);
  /** Something is held in front of the table */
  const briefingOpen = filmRunning || readingTelegram || sheetOpen;
  const dismissBriefing = useCallback(() => {
    setManualBriefing(false);
    setReadBriefing(briefingKey);
  }, [briefingKey]);
  useEffect(() => {
    if (!readingTelegram) return;
    audioDirector.playTelegramLift();
    const over = window.setTimeout(() => setLeant('over'), reducedMotion ? 0 : LEAN_MS);
    const covered = window.setTimeout(() => setLeant('covered'), LEAN_MS + 300);
    return () => {
      window.clearTimeout(over);
      window.clearTimeout(covered);
      setLeant('no');
      audioDirector.playTelegramLand(0);
    };
  }, [readingTelegram, reducedMotion]);
  const settling = settleKey !== null && (settleKey === briefingKey || isAnimating);

  // The film brings its own sound, and the training entrance is silent
  const coverSilent = waitsForTable || act === 'playing' || (view === 'training' && !trainingEntered);

  // What the score and the room know about the game.
  // Order matters: silence first when a cover goes up, scene first when it comes down.
  useEffect(() => {
    if (view !== 'training') setTrainingEntered(false);
    if (coverSilent) audioDirector.setCoverSilence(true);
    audioDirector.setSceneMode(view === 'battle' || view === 'training' ? 'battle' : 'menu');
    if (!coverSilent) audioDirector.setCoverSilence(false);
  }, [view, coverSilent]);

  useEffect(() => {
    // Also behind the film's telegram: the score opens up when it goes down
    audioDirector.setBriefingMuffled(view === 'battle' && (briefingOpen || menuOpen));
  }, [view, briefingOpen, menuOpen]);

  /** The last turn of the stage, or one bad turn away from losing: the alarm joins the score */
  const highBattleTension =
    isLastTurn(presentedState) ||
    Math.min(presentedState.stats.CT, presentedState.stats.FS, presentedState.stats.RO) <= 20;

  useEffect(() => {
    if (view === 'battle') audioDirector.setBattleTension(highBattleTension ? 'high' : 'normal');
  }, [view, highBattleTension]);

  const battlePhase = filmRunning ? 'arrive' : presentedState.outcome !== 'ongoing' ? 'over' : settling ? 'settle' : 'think';
  useEffect(() => {
    if (view === 'battle') audioDirector.setBattlePhase(battlePhase);
  }, [view, battlePhase]);

  // Current subturn's history-focused Thunder Briefing
  const activeBriefing = useMemo(() => {
    const modeKey = presentedState.mode === 'free' ? 'random' : presentedState.mode;
    return getSubturnBriefing(
      presentedState.stage,
      presentedState.subturn,
      modeKey,
      presentedState.routeBranch,
      presentedState.country,
    );
  }, [
    presentedState.stage,
    presentedState.subturn,
    presentedState.mode,
    presentedState.routeBranch,
    presentedState.country,
  ]);

  const telegramText = useMemo<TelegramText>(() => {
    const { boss, subturn, stage, turnYearLabel, mode } = presentedState;
    const en = lang === 'en';
    const randomMode = isRandomMode(mode);
    const headline = activeBriefing.headlineEn;
    const turns = turnsInStage(presentedState);
    const place = randomMode
      ? en
        ? `Ekon Land, turn ${subturn} of ${turns}`
        : `Ekon Land · 第 ${subturn}/${turns} 回合`
      : en
        ? `${country.name.en}, turn ${subturn} of ${turns}`
        : `${country.name.zh} · 第 ${subturn}/${turns} 回合`;
    const yearText = randomMode
      ? en
        ? `Stage ${stage} · Turn ${subturn}`
        : `第 ${stage} 阶段 · 第 ${subturn} 期`
      : turnYearLabel;
    return {
      key: `${stageInitNonce}-${stage}-${subturn}`,
      year: yearText,
      place,
      from: randomMode
        ? en
          ? 'Ekon Land Central Bank'
          : 'Ekon Land 央行'
        : country.name[en ? 'en' : 'zh'],
      town: randomMode ? RANDOM_CAPITAL : CAPITAL[country.id],
      turn: `${subturn}/${turns}`,
      headline: activeBriefing.headlineZh,
      headlineEn: headline.includes(' · ') ? headline.slice(headline.indexOf(' · ') + 3) : headline,
      body: activeBriefing.bodyZh,
      bodyEn: activeBriefing.bodyEn,
      threat: boss.name[en ? 'en' : 'zh'],
      marks: en ? `contain ≤${boss.targetP}, collapse >${boss.maxControlP}` : `化解 ≤${boss.targetP}　失控 >${boss.maxControlP}`,
    };
    // The numbers on it are those of the turn it came with
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeBriefing, country, lang, presentedState.mode, presentedState.stage, presentedState.subturn, presentedState.turnYearLabel, stageInitNonce]);
  const captionLines = useMemo(
    () => [{ text: telegramText.year }, { text: lang === 'en' ? telegramText.headlineEn : telegramText.headline }],
    [telegramText, lang],
  );
  const captionDue =
    view === 'battle' && sceneReady && !flat && film === null && calm && !menuOpen && captioned !== telegramText.key;

  const lethal = !isAnimating && settlingLoses(presentedState);

  const startFilm = useCallback(
    (filmCountry: CountryId, stage: StageNumber, mode: CampaignMode = 'historical') => {
      filmCount.current += 1;
      setFilm({ id: filmCount.current, country: filmCountry, stage, mode, act: 'card' });
      setLeaning(false);
    },
    [],
  );
  const handleFilmAct = useCallback((next: FilmAct) => {
    setFilm((f) => f && { ...f, act: next });
    if (next === 'table') audioDirector.playHouseLights();
  }, []);
  const handleFilmGone = useCallback(() => {
    setFilm(null);
    // The film has just told where and when this is
    setCaptioned(telegramText.key);
  }, [telegramText.key]);

  const openBriefing = useCallback(() => {
    if (!calm) return;
    if (flat) setManualBriefing(true);
    else {
      setHoveredCardUid(null);
      setInspectedBoardCardId(null);
      setInspectedBoardInstanceId(null);
      setLeaning(true);
    }
  }, [calm, flat]);
  const putTelegramDown = useCallback(() => setLeaning(false), []);
  useEffect(() => {
    if (!calm) putTelegramDown();
  }, [calm, putTelegramDown]);

  const openMenu = useCallback(() => {
    setHoveredCardUid(null);
    setMenuOpen(true);
  }, []);
  const closeMenu = useCallback(() => setMenuOpen(false), []);

  // Reset all transient battle UI state cleanly
  const clearInteraction = useCallback(
    () => {
      clearApTimers();
      sequencer.skipAll();
      setDiscarding(false);
      setHoveredCardUid(null);
      setSelectedCardUid(null);
      setUndoSelecting(false);
      setInspectedBoardCardId(null);
      setInspectedBoardInstanceId(null);
      setPendingReplace(null);
      setLockedRejectFeedback(null);
      setHighlightedRegimeInstanceId(null);
      setOutcomeDismissed(false);
      setShowTransitionModal(false);
      pinnedByUserRef.current = false;
      setPinnedByUser(false);
      clearRetainedInspect();
      setFrozenPlayPreview(null);
      setLastCommitSummary(null);
      setLastCommittedCardMeta(null);
      setUndoCascadeNotice(null);
      setSettleKey(null);
      setMenuOpen(false);
      setLeaning(false);
      setCameraMode('overview');
      manualTabletopLockRef.current = false;
      prevCameraBeforeUndoRef.current = 'overview';
      setManualBriefing(false);
      setReadBriefing('');
      setClipboardTab('macro_dual');
      setMacroFocus('money_market');
    },
    [clearApTimers, clearRetainedInspect, sequencer],
  );

  // Tell which later cards an undo took back along with the chosen one
  useEffect(() => {
    const prev = prevEngineSnapRef.current;
    const sameTurnContext =
      prev.stage === state.stage &&
      prev.subturn === state.subturn &&
      prev.country === state.country &&
      prev.mode === state.mode;
    const newEvents =
      sameTurnContext && state.eventSeq > prev.eventSeq
        ? state.lastEvents.filter((e) => e.seq > prev.eventSeq)
        : [];

    prevEngineSnapRef.current = {
      eventSeq: state.eventSeq,
      stage: state.stage,
      subturn: state.subturn,
      country: state.country,
      mode: state.mode,
      turnPlayedActions: state.turnPlayedActions,
    };

    if (view !== 'battle' || newEvents.length === 0) return;

    const undoEv = newEvents.find((e) => e.type === 'POLICY_UNDONE');
    if (undoEv?.detail?.startsWith('cascaded:')) {
      const cascadedIds = undoEv.detail
        .slice('cascaded:'.length)
        .split(',')
        .filter(Boolean);
      if (cascadedIds.length > 0) {
        const undoneDef =
          undoEv.cardId && undoEv.cardId !== 'ar2_corralito_gate'
            ? CARD_CATALOG[undoEv.cardId]
            : null;
        const cascadedNamesZh: string[] = [];
        const cascadedNamesEn: string[] = [];
        for (const pid of cascadedIds) {
          const rec = prev.turnPlayedActions.find((a) => a.playId === pid);
          const cDef = rec ? CARD_CATALOG[rec.cardId] : null;
          if (cDef) {
            cascadedNamesZh.push(cDef.name.zh);
            cascadedNamesEn.push(cDef.name.en);
          }
        }
        setUndoCascadeNotice({
          nonce: ++undoCascadeNonceRef.current,
          undoneTitleZh: undoneDef?.name.zh ?? '',
          undoneTitleEn: undoneDef?.name.en ?? '',
          cascadedCount: cascadedIds.length,
          cascadedNamesZh,
          cascadedNamesEn,
        });
        if (undoCascadeTimerRef.current !== null) {
          window.clearTimeout(undoCascadeTimerRef.current);
        }
        undoCascadeTimerRef.current = window.setTimeout(() => {
          setUndoCascadeNotice(null);
          undoCascadeTimerRef.current = null;
        }, 3400);
      }
    }
  }, [state, view]);

  // Precompute PlayValidation from authoritative engine `state` so multi-card turn locks & AP previews
  // stay 100% accurate even while 3D statue numbers hold for End-Turn unified 3-stage settlement!
  const validations = useMemo(() => {
    const map: Record<string, PlayValidation> = {};
    if (view !== 'battle') return map;
    for (const inst of state.hand) {
      map[inst.uid] = previewCardPlay(state, inst.uid);
    }
    return map;
  }, [state, view]);

  // Authoritative list of policy cards played this turn that can be selectively undone
  const undoableCards = useMemo<UndoablePolicyItem[]>(() => {
    if (view !== 'battle' || state.phase !== 'PLAYER_ACTION' || state.outcome !== 'ongoing') {
      return [];
    }
    const undoableIds = state.turnUndoablePlayIds;
    const undoableIdSet = undoableIds ? new Set(undoableIds) : null;
    return (state.turnPlayedActions ?? [])
      .filter((action) => action.undoable && (!undoableIdSet || undoableIdSet.has(action.playId)))
      .map((action) => {
        const def = CARD_CATALOG[action.cardId];
        return {
          playId: action.playId,
          cardId: action.cardId,
          isRegime: def?.category === 'ongoing_flat' || def?.category === 'ongoing_rate',
          isUnit: def?.category === 'entity_shield' || def?.category === 'entity_auto',
        };
      });
  }, [view, state.phase, state.outcome, state.turnPlayedActions, state.turnUndoablePlayIds]);

  // Auto-exit undo selection whenever animating, briefing opens, turn changes, or nothing remains undoable
  useEffect(() => {
    if (
      isAnimating ||
      briefingOpen ||
      state.phase !== 'PLAYER_ACTION' ||
      state.outcome !== 'ongoing'
    ) {
      setUndoSelecting(false);
    }
  }, [isAnimating, briefingOpen, state.phase, state.outcome]);

  useEffect(() => {
    setUndoSelecting(false);
  }, [state.stage, state.subturn, state.country, state.mode]);

  useEffect(() => {
    if (undoSelecting && undoableCards.length === 0) {
      setUndoSelecting(false);
      setCameraMode(manualTabletopLockRef.current ? 'tabletop' : prevCameraBeforeUndoRef.current);
    }
  }, [undoSelecting, undoableCards.length]);

  const isTargeting = selectedCardUid !== null;
  const suppressInspectAndAp = isTargeting || undoSelecting;

  // Economic board opens STRICTLY when explicitly expanded by user, and closes cleanly on
  // close button, right tab, Esc, card play, targeting/undo entry, or camera switch.
  const effectiveClipboardOpen =
    !isAnimating && !briefingOpen && !suppressInspectAndAp && pinnedByUser;

  // Validate retained/pinned card (hand or board) against current presented state so played/removed cards never linger.
  const validRetainedInspect = useMemo<RetainedInspectTarget | null>(() => {
    if (!retainedInspect) return null;
    if (retainedInspect.kind === 'hand') {
      return presentedState.hand.some((c) => c.uid === retainedInspect.uid)
        ? retainedInspect
        : null;
    }
    if (retainedInspect.instanceId) {
      const instId = retainedInspect.instanceId;
      const exists =
        presentedState.enemyMinions.some((m) => m.instanceId === instId) ||
        presentedState.playerMinions.some((m) => m.instanceId === instId) ||
        presentedState.playerOngoing.some((o) => o.instanceId === instId) ||
        presentedState.enemyOngoing.some((o) => o.instanceId === instId);
      return exists ? retainedInspect : null;
    }
    return retainedInspect;
  }, [
    retainedInspect,
    presentedState.hand,
    presentedState.enemyMinions,
    presentedState.playerMinions,
    presentedState.playerOngoing,
    presentedState.enemyOngoing,
  ]);

  const livePointerCardUid =
    isAnimating || briefingOpen || suppressInspectAndAp || cameraMode !== 'overview'
      ? null
      : hoveredCardUid && presentedState.hand.some((c) => c.uid === hoveredCardUid)
        ? hoveredCardUid
        : null;

  const liveBoardCardId: CardId | null =
    isAnimating || briefingOpen || suppressInspectAndAp || livePointerCardUid !== null
      ? null
      : inspectedBoardCardId;
  const liveBoardInstanceId: string | null =
    liveBoardCardId !== null ? inspectedBoardInstanceId : null;

  const retainedHandUid =
    !isAnimating &&
    !briefingOpen &&
    !suppressInspectAndAp &&
    cameraMode === 'overview' &&
    validRetainedInspect?.kind === 'hand'
      ? validRetainedInspect.uid
      : null;
  const retainedBoardCard =
    !isAnimating && !briefingOpen && !suppressInspectAndAp && validRetainedInspect?.kind === 'board'
      ? validRetainedInspect
      : null;

  // Preserve the hovered card (hand or board) while cursor travels onto CardInspectorLeft,
  // onto APClipboard, OR for as long as APClipboard stays pinned open!
  const effectiveHoveredUid =
    livePointerCardUid ?? (liveBoardCardId === null ? retainedHandUid : null);

  const effectiveBoardCardId: CardId | null =
    livePointerCardUid !== null
      ? null
      : (liveBoardCardId ?? (effectiveHoveredUid === null ? (retainedBoardCard?.cardId ?? null) : null));

  const effectiveBoardInstanceId: string | null =
    livePointerCardUid !== null
      ? null
      : liveBoardCardId !== null
        ? liveBoardInstanceId
        : effectiveHoveredUid === null
          ? (retainedBoardCard?.instanceId ?? null)
          : null;

  // Keep the 3D hand card lifted while hovered, or while pinned alongside APClipboard.
  const sceneHoveredCardUid =
    briefingOpen || suppressInspectAndAp || isAnimating
      ? null
      : (livePointerCardUid ??
          (liveBoardCardId === null && (effectiveClipboardOpen || isHoveringPaper)
            ? retainedHandUid
            : null));

  const activePreviewUid =
    isAnimating || briefingOpen || suppressInspectAndAp
      ? null
      : effectiveHoveredUid;
  const activePreviewValidation = activePreviewUid ? validations[activePreviewUid] ?? null : null;
  const activeApPreview = frozenPlayPreview ?? activePreviewValidation?.apPreview ?? null;

  const activeHandUidForInspect =
    briefingOpen || suppressInspectAndAp
      ? null
      : effectiveHoveredUid;
  const activeHandInstForInspect = activeHandUidForInspect
    ? presentedState.hand.find((c) => c.uid === activeHandUidForInspect) ?? null
    : null;
  const activeInspectedCardId: CardId | null =
    briefingOpen || suppressInspectAndAp
      ? null
      : (activeHandInstForInspect?.cardId ?? effectiveBoardCardId);

  const activeLinkedCardMeta = useMemo(
    () =>
      buildLinkedCardMeta(
        activeInspectedCardId,
        activeHandInstForInspect
          ? validations[activeHandInstForInspect.uid]?.recommendedChartTab ?? null
          : null,
      ),
    [activeInspectedCardId, activeHandInstForInspect, validations],
  );

  // Sync AP chart tab silently when hovering cards (NEVER auto-opens APClipboard!)
  // + keep paired card retained indefinitely while APClipboard is open, with clean hover-travel grace when closed.
  useEffect(() => {
    if (view !== 'battle' || isAnimating || briefingOpen || suppressInspectAndAp) {
      clearRetainedInspect();
      return;
    }

    if (livePointerCardUid) {
      if (hoverCloseTimerRef.current !== null) {
        window.clearTimeout(hoverCloseTimerRef.current);
        hoverCloseTimerRef.current = null;
      }
      const nextTarget: RetainedInspectTarget = { kind: 'hand', uid: livePointerCardUid };
      retainedInspectRef.current = nextTarget;
      setRetainedInspect((prev) =>
        prev?.kind === 'hand' && prev.uid === livePointerCardUid ? prev : nextTarget,
      );

      const inspectKey = `hand:${livePointerCardUid}`;
      const liveVal = validations[livePointerCardUid] ?? null;
      if (liveVal && lastAutoSwitchedInspectKeyRef.current !== inspectKey) {
        lastAutoSwitchedInspectKeyRef.current = inspectKey;
        const target = resolveAffectedChartTarget(liveVal.apPreview, liveVal.recommendedChartTab);
        setClipboardTab(target.tab);
        setMacroFocus(target.macroFocus);
      }
      return;
    }

    if (liveBoardCardId) {
      if (hoverCloseTimerRef.current !== null) {
        window.clearTimeout(hoverCloseTimerRef.current);
        hoverCloseTimerRef.current = null;
      }
      const nextTarget: RetainedInspectTarget = {
        kind: 'board',
        cardId: liveBoardCardId,
        instanceId: liveBoardInstanceId,
      };
      retainedInspectRef.current = nextTarget;
      setRetainedInspect((prev) =>
        prev?.kind === 'board' &&
        prev.cardId === liveBoardCardId &&
        prev.instanceId === liveBoardInstanceId
          ? prev
          : nextTarget,
      );

      const inspectKey = `board:${liveBoardCardId}:${liveBoardInstanceId ?? ''}`;
      if (lastAutoSwitchedInspectKeyRef.current !== inspectKey) {
        lastAutoSwitchedInspectKeyRef.current = inspectKey;
        const meta = buildLinkedCardMeta(liveBoardCardId);
        if (meta) {
          setClipboardTab(meta.apChartTab);
          if (meta.apChartTab === 'macro_dual') {
            setMacroFocus('money_market');
          }
        }
      }
      return;
    }

    if (effectiveClipboardOpen || isHoveringPaper) {
      if (hoverCloseTimerRef.current !== null) {
        window.clearTimeout(hoverCloseTimerRef.current);
        hoverCloseTimerRef.current = null;
      }
      return;
    }

    if (retainedInspectRef.current !== null) {
      if (hoverCloseTimerRef.current === null) {
        hoverCloseTimerRef.current = window.setTimeout(() => {
          hoverCloseTimerRef.current = null;
          if (pinnedByUserRef.current || isHoveringPaperRef.current) {
            return;
          }
          retainedInspectRef.current = null;
          setRetainedInspect(null);
          lastAutoSwitchedInspectKeyRef.current = null;
        }, 280);
      }
    }
  }, [
    view,
    isAnimating,
    briefingOpen,
    settingsOpen,
    suppressInspectAndAp,
    effectiveClipboardOpen,
    livePointerCardUid,
    liveBoardCardId,
    liveBoardInstanceId,
    isHoveringPaper,
    validations,
    clearRetainedInspect,
  ]);

  const isPairedWithCard = Boolean(activeInspectedCardId) && effectiveClipboardOpen;
  const effectiveLinkedCardMeta = activeLinkedCardMeta ?? lastCommittedCardMeta;
  const effectiveLinkedCardKey = activeHandInstForInspect
    ? `hand:${activeHandInstForInspect.uid}`
    : activeInspectedCardId
      ? `board:${activeInspectedCardId}:${effectiveBoardInstanceId ?? ''}`
      : lastCommittedCardMeta
        ? `commit:${commitFlashNonce}:${lastCommittedCardMeta.cardId}`
        : null;

  const handlePaperPointerEnter = useCallback(() => {
    if (hoverCloseTimerRef.current !== null) {
      window.clearTimeout(hoverCloseTimerRef.current);
      hoverCloseTimerRef.current = null;
    }
    isHoveringPaperRef.current = true;
    setIsHoveringPaper(true);
  }, []);

  const handlePaperPointerLeave = useCallback(() => {
    isHoveringPaperRef.current = false;
    setIsHoveringPaper(false);
  }, []);

  const handleCloseClipboard = useCallback(() => {
    clearApTimers();
    pinnedByUserRef.current = false;
    setPinnedByUser(false);
    clearRetainedInspect();
    setFrozenPlayPreview(null);
    setLastCommitSummary(null);
    setLastCommittedCardMeta(null);
  }, [clearApTimers, clearRetainedInspect]);

  const handleToggleClipboard = useCallback(() => {
    clearApTimers();
    if (pinnedByUserRef.current) {
      handleCloseClipboard();
    } else {
      if (effectiveHoveredUid) {
        const nextTarget: RetainedInspectTarget = { kind: 'hand', uid: effectiveHoveredUid };
        retainedInspectRef.current = nextTarget;
        setRetainedInspect(nextTarget);
      } else if (effectiveBoardCardId) {
        const nextTarget: RetainedInspectTarget = {
          kind: 'board',
          cardId: effectiveBoardCardId,
          instanceId: effectiveBoardInstanceId,
        };
        retainedInspectRef.current = nextTarget;
        setRetainedInspect(nextTarget);
      }
      if (activePreviewValidation) {
        const target = resolveAffectedChartTarget(
          activePreviewValidation.apPreview,
          activePreviewValidation.recommendedChartTab,
        );
        setClipboardTab(target.tab);
        setMacroFocus(target.macroFocus);
      } else if (activeLinkedCardMeta) {
        setClipboardTab(activeLinkedCardMeta.apChartTab);
        if (activeLinkedCardMeta.apChartTab === 'macro_dual') {
          setMacroFocus('money_market');
        }
      }
      pinnedByUserRef.current = true;
      setPinnedByUser(true);
    }
  }, [
    clearApTimers,
    handleCloseClipboard,
    effectiveHoveredUid,
    effectiveBoardCardId,
    effectiveBoardInstanceId,
    activePreviewValidation,
    activeLinkedCardMeta,
  ]);

  const handleClipboardTabChange = useCallback((tab: ClipboardTab) => {
    setClipboardTab(tab);
  }, []);

  const handleCameraModeChange = useCallback(
    (next: ManualCameraView) => {
      const switched = cameraModeRef.current !== next;
      cameraModeRef.current = next;
      setCameraMode(next);
      manualTabletopLockRef.current = next === 'tabletop';
      if (next !== 'tabletop') {
        setUndoSelecting(false);
      }
      if (switched) {
        pinnedByUserRef.current = false;
        setPinnedByUser(false);
        clearRetainedInspect();
        setHoveredCardUid(null);
        setInspectedBoardCardId(null);
        setInspectedBoardInstanceId(null);
      } else if (next === 'tabletop' || next === 'statues' || next === 'enemy_hq') {
        setHoveredCardUid(null);
        clearRetainedInspect();
      }
      if (next === 'statues' || next === 'enemy_hq') {
        setSelectedCardUid(null);
        setInspectedBoardCardId(null);
        setInspectedBoardInstanceId(null);
      }
    },
    [clearRetainedInspect],
  );

  // Clicking a statue enters 'statues' close-up ONLY; clicking a statue while already in 'statues' stays in 'statues'.
  // Exiting 'statues' is handled by clicking empty canvas area outside the statues (via onCameraModeChange('overview')).
  const handleClickStatue = useCallback(
    (_stat: StatKey) => {
      if (isAnimating || briefingOpen) return;
      setHoveredCardUid(null);
      setSelectedCardUid(null);
      setInspectedBoardCardId(null);
      setInspectedBoardInstanceId(null);
      setUndoSelecting(false);
      pinnedByUserRef.current = false;
      setPinnedByUser(false);
      clearRetainedInspect();
      if (cameraModeRef.current !== 'statues') {
        cameraModeRef.current = 'statues';
        manualTabletopLockRef.current = false;
        setCameraMode('statues');
      }
    },
    [isAnimating, briefingOpen, clearRetainedInspect],
  );

  // Clicking Enemy HQ enters 'enemy_hq' close-up ONLY (mirroring 'statues' parity cleanly).
  const handleClickEnemyHq = useCallback(() => {
    if (isAnimating || briefingOpen) return;
    setHoveredCardUid(null);
    setSelectedCardUid(null);
    setInspectedBoardCardId(null);
    setInspectedBoardInstanceId(null);
    setUndoSelecting(false);
    pinnedByUserRef.current = false;
    setPinnedByUser(false);
    clearRetainedInspect();
    if (cameraModeRef.current !== 'enemy_hq') {
      cameraModeRef.current = 'enemy_hq';
      manualTabletopLockRef.current = false;
      setCameraMode('enemy_hq');
    }
  }, [isAnimating, briefingOpen, clearRetainedInspect]);

  const handleCancelUndo = useCallback(() => {
    setUndoSelecting(false);
    setCameraMode(manualTabletopLockRef.current ? 'tabletop' : prevCameraBeforeUndoRef.current);
  }, []);

  const handleClickUndoCard = useCallback(() => {
    if (
      isAnimating ||
      briefingOpen ||
      state.phase !== 'PLAYER_ACTION' ||
      state.outcome !== 'ongoing'
    ) {
      return;
    }
    audioDirector.unlock();
    if (undoSelecting) {
      handleCancelUndo();
      return;
    }
    if (undoableCards.length === 0) {
      audioDirector.playForbiddenBuzz();
      return;
    }
    audioDirector.playFlipClick();
    prevCameraBeforeUndoRef.current =
      cameraMode === 'statues' || cameraMode === 'enemy_hq' ? 'overview' : cameraMode;
    setSelectedCardUid(null);
    setHoveredCardUid(null);
    setInspectedBoardCardId(null);
    setInspectedBoardInstanceId(null);
    pinnedByUserRef.current = false;
    setPinnedByUser(false);
    clearRetainedInspect();
    setUndoSelecting(true);
    setCameraMode('tabletop');
  }, [
    isAnimating,
    briefingOpen,
    state.phase,
    state.outcome,
    undoSelecting,
    handleCancelUndo,
    undoableCards.length,
    cameraMode,
    clearRetainedInspect,
  ]);

  const handleSelectUndoPolicy = useCallback(
    (playId: string) => {
      if (isAnimating || briefingOpen || state.phase !== 'PLAYER_ACTION') return;
      audioDirector.unlock();
      audioDirector.playFlipClick();
      clearApTimers();
      setUndoSelecting(false);
      setSelectedCardUid(null);
      setHoveredCardUid(null);
      setInspectedBoardCardId(null);
      setInspectedBoardInstanceId(null);
      setPendingReplace(null);
      setFrozenPlayPreview(null);
      setLastCommitSummary(null);
      setLastCommittedCardMeta(null);
      setUndoCascadeNotice(null);
      pinnedByUserRef.current = false;
      setPinnedByUser(false);
      clearRetainedInspect();
      setCameraMode(manualTabletopLockRef.current ? 'tabletop' : prevCameraBeforeUndoRef.current);
      dispatch({ type: 'UNDO_PLAYED_POLICY', playId });
    },
    [isAnimating, briefingOpen, state.phase, clearApTimers, clearRetainedInspect],
  );

  const handleInspectBoardCard = useCallback(
    (cardId: CardId | null, instanceId?: string | null) => {
      if (selectedCardUid !== null || undoSelecting) {
        setInspectedBoardCardId(null);
        setInspectedBoardInstanceId(null);
        return;
      }
      if (cardId !== null) {
        if (hoverCloseTimerRef.current !== null) {
          window.clearTimeout(hoverCloseTimerRef.current);
          hoverCloseTimerRef.current = null;
        }
        if (commitRetractTimerRef.current !== null) {
          window.clearTimeout(commitRetractTimerRef.current);
          commitRetractTimerRef.current = null;
        }
        setFrozenPlayPreview(null);
        setHoveredCardUid(null);
        const nextTarget: RetainedInspectTarget = {
          kind: 'board',
          cardId,
          instanceId: instanceId ?? null,
        };
        retainedInspectRef.current = nextTarget;
        setRetainedInspect(nextTarget);
      }
      setInspectedBoardCardId(cardId);
      setInspectedBoardInstanceId(cardId ? (instanceId ?? null) : null);
    },
    [selectedCardUid, undoSelecting],
  );

  // Trigger Padlock Reject-Lock Shake + 3D locking regime highlight
  const triggerLockedCardFeedback = useCallback(
    (cardUid: string, validation: PlayValidation, lockingRegimeInstanceId?: string | null) => {
      const now = performance.now();
      if (now - lastRejectAtRef.current < 90) return;
      lastRejectAtRef.current = now;

      audioDirector.playDangerPulse();

      const inst = state.hand.find((c) => c.uid === cardUid);
      const def = inst ? CARD_CATALOG[inst.cardId] : null;
      const isEn = langRef.current === 'en';
      const cardTitle = def ? (isEn ? def.name.en : def.name.zh) : '';
      const reason = validation.reasonText
        ? isEn
          ? validation.reasonText.en
          : validation.reasonText.zh
        : isEn
          ? 'Card cannot be played right now.'
          : '当前无法打出该政策牌。';

      setLockedRejectFeedback({
        nonce: ++lockedRejectNonceRef.current,
        cardTitle,
        reason,
      });

      if (lockedRejectTimerRef.current !== null) {
        window.clearTimeout(lockedRejectTimerRef.current);
      }
      lockedRejectTimerRef.current = window.setTimeout(() => {
        setLockedRejectFeedback(null);
        lockedRejectTimerRef.current = null;
      }, 1750);

      let resolvedRegimeId = lockingRegimeInstanceId ?? null;
      if (!resolvedRegimeId && def) {
        const lockingRegime = state.playerOngoing.find((reg) => {
          const rDef = CARD_CATALOG[reg.cardId];
          return Boolean(rDef?.forbidTags?.some((tag) => def.tags.includes(tag)));
        });
        resolvedRegimeId = lockingRegime?.instanceId ?? null;
      }

      if (resolvedRegimeId) {
        setHighlightedRegimeInstanceId(resolvedRegimeId);
        if (regimeHighlightTimerRef.current !== null) {
          window.clearTimeout(regimeHighlightTimerRef.current);
        }
        regimeHighlightTimerRef.current = window.setTimeout(() => {
          setHighlightedRegimeInstanceId(null);
          regimeHighlightTimerRef.current = null;
        }, 1400);
      }
    },
    [state.hand, state.playerOngoing],
  );

  // Execute card play cleanly — shock cards fire immediately with full tactile weight (and remain undoable if misclicked)
  const executePlayCardNow = useCallback(
    (cardUid: string, targets?: PlayTargetSelection) => {
      if (isAnimating || briefingOpen) return;
      const check = validatePlayCard(state, cardUid, targets);
      if (
        (check.needsRegimeReplace || check.needsBoardSlotReplace) &&
        !targets?.replaceOngoingInstanceId &&
        !targets?.replacePersistentInstanceId
      ) {
        setPendingReplace({ cardUid, targets });
        return;
      }
      if (!check.playable) {
        triggerLockedCardFeedback(cardUid, check);
        return;
      }

      const inst = state.hand.find((c) => c.uid === cardUid);
      const preview = previewCardPlay(state, cardUid, targets);
      const affectedTarget = resolveAffectedChartTarget(
        preview.apPreview,
        preview.recommendedChartTab,
      );
      const playedCardMeta = inst
        ? buildLinkedCardMeta(inst.cardId, affectedTarget.tab)
        : null;
      lastPlayedCardMetaRef.current = playedCardMeta;
      lastPlayedMacroFocusRef.current = affectedTarget.macroFocus;
      if (preview.apPreview) {
        lastPlayedShiftSummaryRef.current = preview.apPreview.shiftSummary;
        setLastCommittedCardMeta(playedCardMeta);
        setFrozenPlayPreview(preview.apPreview);
        if (commitRetractTimerRef.current !== null) {
          window.clearTimeout(commitRetractTimerRef.current);
        }
        commitRetractTimerRef.current = window.setTimeout(() => {
          setFrozenPlayPreview(null);
          setLastCommittedCardMeta(null);
          commitRetractTimerRef.current = null;
        }, 1600);
      }
      setClipboardTab(affectedTarget.tab);
      setMacroFocus(affectedTarget.macroFocus);

      const handIdx = state.hand.findIndex((c) => c.uid === cardUid);
      if (handIdx >= 0) {
        sequencer.recordHandOrigin(getHandSlotPose(handIdx, state.hand.length + 1).position, { fallback: true });
      }

      setUndoCascadeNotice(null);
      dispatch({ type: 'PLAY_CARD', cardUid, targets, deferCrisisShatter: true });
      setUndoSelecting(false);
      setSelectedCardUid(null);
      setHoveredCardUid(null);
      setInspectedBoardCardId(null);
      setInspectedBoardInstanceId(null);
      pinnedByUserRef.current = false;
      setPinnedByUser(false);
      clearRetainedInspect();
      setPendingReplace(null);
    },
    [isAnimating, briefingOpen, state, sequencer, triggerLockedCardFeedback, clearRetainedInspect],
  );

  const canDiscard =
    view === 'battle' &&
    sceneReady &&
    calm &&
    state.phase === 'PLAYER_ACTION' &&
    state.hand.length > 0 &&
    !briefingOpen &&
    !pendingReplace &&
    !selectedCardUid &&
    !undoSelecting &&
    !menuOpen &&
    !settingsOpen &&
    !showTransitionModal &&
    !filmRunning &&
    (flat || cameraMode === 'overview') &&
    !effectiveClipboardOpen;
  useEffect(() => {
    if (!canDiscard) setDiscarding(false);
  }, [canDiscard]);
  const toggleDiscard = useCallback(() => {
    if (!canDiscard && !discarding) return;
    audioDirector.unlock();
    audioDirector.playShredderArm(!discarding);
    setDiscarding((current) => !current);
    setHoveredCardUid(null);
    clearRetainedInspect();
  }, [canDiscard, discarding, clearRetainedInspect]);

  const handleClickHandCard = useCallback(
    (cardUid: string) => {
      if (isAnimating || briefingOpen) return;
      audioDirector.unlock();
      const inst = state.hand.find((c) => c.uid === cardUid);
      if (!inst) return;
      if (discarding) {
        if (!canDiscard) return;
        audioDirector.playCardShred();
        dispatch({ type: 'DISCARD_CARD', cardUid });
        setDiscarding(false);
        setHoveredCardUid(null);
        clearRetainedInspect();
        return;
      }
      const val = validations[cardUid];
      if (!val || (!val.playable && !val.needsRegimeReplace && !val.needsBoardSlotReplace)) {
        if (val) triggerLockedCardFeedback(cardUid, val);
        else audioDirector.playDangerPulse();
        return;
      }

      const def = CARD_CATALOG[inst.cardId];

      if (def.id === 'gl_forward_guidance') {
        const activeProjects = state.playerOngoing.filter((o) =>
          Boolean(o.projectTarget && !o.projectCompleted && !o.projectStalled),
        );
        if (activeProjects.length === 0) {
          executePlayCardNow(cardUid, { forwardChoice: 'unit_quota' });
          return;
        }
        const nextSelected = selectedCardUid === cardUid ? null : cardUid;
        if (nextSelected !== null) {
          setUndoSelecting(false);
          setHoveredCardUid(null);
          setInspectedBoardCardId(null);
          setInspectedBoardInstanceId(null);
          pinnedByUserRef.current = false;
          setPinnedByUser(false);
          clearRetainedInspect();
        }
        setSelectedCardUid(nextSelected);
        return;
      }

      if (def.id === 'intl_swiss_swap_line' && val.validShieldTargetIds.length >= 1) {
        const nextSelected = selectedCardUid === cardUid ? null : cardUid;
        if (nextSelected !== null) {
          setUndoSelecting(false);
          setHoveredCardUid(null);
          setInspectedBoardCardId(null);
          setInspectedBoardInstanceId(null);
          pinnedByUserRef.current = false;
          setPinnedByUser(false);
          clearRetainedInspect();
        }
        setSelectedCardUid(nextSelected);
        return;
      }

      if (def.targetMode === 'none') {
        executePlayCardNow(cardUid);
        return;
      }

      if (def.targetMode === 'player_shield' && val.validShieldTargetIds.length <= 1) {
        executePlayCardNow(cardUid, { shieldTargetId: val.validShieldTargetIds[0] });
        return;
      }

      if (def.targetMode === 'enemy_minion' && val.validEnemyTargetIds.length <= 1) {
        executePlayCardNow(cardUid, { enemyTargetId: val.validEnemyTargetIds[0] });
        return;
      }

      if (def.targetMode === 'enemy_or_boss') {
        const totalOpts = val.validEnemyTargetIds.length + (val.canTargetBoss ? 1 : 0);
        if (totalOpts === 1) {
          executePlayCardNow(
            cardUid,
            val.canTargetBoss
              ? { targetBoss: true }
              : { enemyTargetId: val.validEnemyTargetIds[0] },
          );
          return;
        }
      }

      if (
        def.targetMode === 'enemy_minion_and_shield' &&
        val.validEnemyTargetIds.length <= 1 &&
        val.validShieldTargetIds.length <= 1
      ) {
        executePlayCardNow(cardUid, {
          enemyTargetId: val.validEnemyTargetIds[0],
          shieldTargetId: val.validShieldTargetIds[0],
        });
        return;
      }

      if (def.targetMode === 'enemy_or_boss_and_shield') {
        const totalEnemyOpts = val.validEnemyTargetIds.length + (val.canTargetBoss ? 1 : 0);
        if (totalEnemyOpts === 1 && val.validShieldTargetIds.length <= 1) {
          executePlayCardNow(cardUid, {
            ...(val.canTargetBoss
              ? { targetBoss: true }
              : { enemyTargetId: val.validEnemyTargetIds[0] }),
            shieldTargetId: val.validShieldTargetIds[0],
          });
          return;
        }
      }

      const nextSelected = selectedCardUid === cardUid ? null : cardUid;
      if (nextSelected !== null) {
        setUndoSelecting(false);
        setHoveredCardUid(null);
        setInspectedBoardCardId(null);
        setInspectedBoardInstanceId(null);
        pinnedByUserRef.current = false;
        setPinnedByUser(false);
        clearRetainedInspect();
      }
      setSelectedCardUid(nextSelected);
    },
    [
      isAnimating,
      briefingOpen,
      state.hand,
      discarding,
      canDiscard,
      selectedCardUid,
      validations,
      triggerLockedCardFeedback,
      executePlayCardNow,
      clearRetainedInspect,
    ],
  );

  const handleTargetEnemy = useCallback(
    (enemyTargetId: string) => {
      if (!selectedCardUid || isAnimating) return;
      const val = validations[selectedCardUid];
      executePlayCardNow(selectedCardUid, {
        enemyTargetId,
        shieldTargetId: val?.validShieldTargetIds[0],
      });
    },
    [selectedCardUid, isAnimating, validations, executePlayCardNow],
  );

  const handleTargetBoss = useCallback(() => {
    if (!selectedCardUid || isAnimating) return;
    const val = validations[selectedCardUid];
    executePlayCardNow(selectedCardUid, {
      targetBoss: true,
      shieldTargetId: val?.validShieldTargetIds[0],
    });
  }, [selectedCardUid, isAnimating, validations, executePlayCardNow]);

  const handleTargetShield = useCallback(
    (shieldTargetId: string) => {
      if (!selectedCardUid || isAnimating) return;
      const val = validations[selectedCardUid];
      const def =
        CARD_CATALOG[
          state.hand.find((c) => c.uid === selectedCardUid)?.cardId ?? 'gl_ela_window'
        ];
      if (def.targetMode === 'player_shield') {
        if (def.id === 'intl_swiss_swap_line') {
          const lowestStat = (['CT', 'FS', 'RO'] as const).reduce((minK, k) =>
            state.stats[k] < state.stats[minK] ? k : minK,
          'CT');
          executePlayCardNow(selectedCardUid, { shieldTargetId, swapToStat: lowestStat });
        } else {
          executePlayCardNow(selectedCardUid, { shieldTargetId });
        }
      } else {
        executePlayCardNow(selectedCardUid, {
          shieldTargetId,
          enemyTargetId: val?.validEnemyTargetIds[0],
          targetBoss: val?.validEnemyTargetIds.length === 0 && val?.canTargetBoss,
        });
      }
    },
    [selectedCardUid, isAnimating, validations, state.hand, state.stats, executePlayCardNow],
  );

  const handleSelectForwardChoice = useCallback(
    (choice: 'unit_quota' | 'advance_project', projectInstanceId?: string) => {
      if (!selectedCardUid || isAnimating) return;
      executePlayCardNow(selectedCardUid, {
        forwardChoice: choice,
        projectInstanceId,
      });
    },
    [selectedCardUid, isAnimating, executePlayCardNow],
  );

  const handleSelectSwapTarget = useCallback(
    (shieldInstanceId: string, swapToStat: StatKey) => {
      if (!selectedCardUid || isAnimating) return;
      executePlayCardNow(selectedCardUid, {
        shieldTargetId: shieldInstanceId,
        swapToStat,
      });
    },
    [selectedCardUid, isAnimating, executePlayCardNow],
  );

  const handleHoverCard = useCallback((uid: string | null) => {
    // Hand cards are hidden outside 'overview'; ignore late R3F pointerOver events during camera transitions.
    if (uid !== null && cameraModeRef.current !== 'overview') {
      return;
    }
    if (uid !== null) {
      if (hoverCloseTimerRef.current !== null) {
        window.clearTimeout(hoverCloseTimerRef.current);
        hoverCloseTimerRef.current = null;
      }
      if (commitRetractTimerRef.current !== null) {
        window.clearTimeout(commitRetractTimerRef.current);
        commitRetractTimerRef.current = null;
      }
      setFrozenPlayPreview(null);
      setInspectedBoardCardId(null);
      setInspectedBoardInstanceId(null);
      const nextTarget: RetainedInspectTarget = { kind: 'hand', uid };
      retainedInspectRef.current = nextTarget;
      setRetainedInspect(nextTarget);
    }
    setHoveredCardUid(uid);
  }, []);

  const launchBattle = (stage: StageNumber, countryId: CountryId, mode: CampaignMode = 'historical') => {
    void loadDesk().catch(() => {});
    audioDirector.unlock();
    navigateToView('battle', () => {
      setSceneReady(false);
      setStageInitNonce((n) => n + 1);
      dispatch({
        type: 'INIT_STAGE',
        stage,
        country: countryId,
        mode,
        seed: mode === 'random' ? nextFreshRandomSeed() : undefined,
      });
      clearInteraction();
      startFilm(countryId, stage, mode);
    });
  };

  const startRandom = () => {
    launchBattle(1, 'argentina', 'random');
  };

  const handleResetStage = useCallback(() => {
    audioDirector.unlock();
    setStageInitNonce((n) => n + 1);
    dispatch({
      type: 'INIT_STAGE',
      stage: state.stage,
      mode: state.mode,
      country: state.country,
      seed: isRandomMode(state.mode) ? nextFreshRandomSeed() : undefined,
    });
    clearInteraction();
  }, [state.stage, state.mode, state.country, clearInteraction]);

  const handleEndTurn = useCallback(() => {
    if (isAnimating || briefingOpen) return;
    audioDirector.unlock();
    setUndoSelecting(false);
    setSelectedCardUid(null);
    setHoveredCardUid(null);
    setInspectedBoardCardId(null);
    setInspectedBoardInstanceId(null);
    pinnedByUserRef.current = false;
    setPinnedByUser(false);
    clearRetainedInspect();
    setUndoCascadeNotice(null);
    setSettleKey(briefingKey);
    dispatch({ type: 'END_TURN' });
  }, [isAnimating, briefingOpen, briefingKey, clearRetainedInspect]);

  const handleConfirmTransition = useCallback(
    (choice: TransitionChoice) => {
      audioDirector.unlock();
      const nextStage = Math.min(4, state.stage + 1) as StageNumber;
      setStageInitNonce((n) => n + 1);
      dispatch({ type: 'TRANSITION_TO_NEXT_STAGE', choice });
      clearInteraction();
      startFilm(state.country, nextStage, isRandomMode(state.mode) ? 'random' : 'historical');
    },
    [clearInteraction, startFilm, state.country, state.mode, state.stage],
  );

  const handleTryRouteB = useCallback(() => {
    audioDirector.unlock();
    navigateToView('battle', () => {
      setStageInitNonce((n) => n + 1);
      dispatch({ type: 'JUMP_DEMO_POINT', country: 'argentina', stage: 2, subturn: 4, route: 'B' });
      clearInteraction();
    });
  }, [clearInteraction, navigateToView]);

  const handleMacroFocusChange = useCallback((focus: MacroDualFocus) => {
    setMacroFocus(focus);
  }, []);

  /** Esc and the right mouse button take back the last thing that was opened. False when there is nothing left to close. */
  const handleStepBack = useCallback((): boolean => {
    if (discarding) setDiscarding(false);
    else if (undoSelecting) handleCancelUndo();
    else if (selectedCardUid) setSelectedCardUid(null);
    else if (effectiveClipboardOpen) handleCloseClipboard();
    else if (pendingReplace) setPendingReplace(null);
    else if (cameraMode !== 'overview' && !isAnimating) handleCameraModeChange('overview');
    else return false;
    return true;
  }, [
    discarding,
    undoSelecting,
    handleCancelUndo,
    selectedCardUid,
    effectiveClipboardOpen,
    handleCloseClipboard,
    pendingReplace,
    cameraMode,
    isAnimating,
    handleCameraModeChange,
  ]);

  // Keyboard shortcuts (1–9/0 cards, D discard, Z undo, C charts, B telegram, R reset, Esc back or menu, Space skips; E and the arrows live in the scene)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }

      if (briefingOpen || settingsOpen || menuOpen || (view === 'battle' && !sceneReady)) return;

      if (e.key === 'Escape') {
        if (e.defaultPrevented || e.repeat || view !== 'battle') return;
        const covered = showTransitionModal || (presentedState.outcome !== 'ongoing' && !isAnimating);
        if (!handleStepBack() && !covered) openMenu();
        return;
      }

      if (view !== 'battle') return;

      if (!e.repeat && !e.ctrlKey && !e.altKey && !e.metaKey && e.key.toLowerCase() === 'd' && canDiscard) {
        e.preventDefault();
        toggleDiscard();
        return;
      }
      if (discarding && !/^[0-9]$/.test(e.key)) return;

      if (e.code === 'Space' && isAnimating) {
        e.preventDefault();
        sequencer.skipAll();
        return;
      }

      if (
        (e.key === 'z' || e.key === 'Z') &&
        !e.repeat &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        !isAnimating &&
        !pendingReplace &&
        !showTransitionModal &&
        state.phase === 'PLAYER_ACTION' &&
        state.outcome === 'ongoing' &&
        (undoSelecting || undoableCards.length > 0)
      ) {
        e.preventDefault();
        handleClickUndoCard();
        return;
      }

      if ((e.key === 'r' || e.key === 'R') && !e.metaKey && !e.ctrlKey && !e.altKey) {
        handleResetStage();
        return;
      }

      if (!e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey && calm && !pendingReplace && !showTransitionModal) {
        if ((e.key === 'c' || e.key === 'C') && !undoSelecting && !selectedCardUid) {
          audioDirector.playPaperSlide(!pinnedByUserRef.current);
          handleToggleClipboard();
          return;
        }
        if (e.key === 'b' || e.key === 'B') {
          openBriefing();
          return;
        }
      }

      if (
        !isAnimating &&
        !undoSelecting &&
        !pendingReplace &&
        !showTransitionModal &&
        !e.shiftKey &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey
      ) {
        if (e.repeat) return;
        const idx = '1234567890'.indexOf(e.key);
        if (idx >= 0 && state.hand[idx]) {
          handleClickHandCard(state.hand[idx].uid);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    view,
    isAnimating,
    briefingOpen,
    settingsOpen,
    menuOpen,
    calm,
    sceneReady,
    pendingReplace,
    showTransitionModal,
    presentedState.outcome,
    state.phase,
    state.outcome,
    undoableCards.length,
    handleClickUndoCard,
    handleStepBack,
    handleToggleClipboard,
    openBriefing,
    openMenu,
    undoSelecting,
    selectedCardUid,
    state.hand,
    sequencer,
    handleResetStage,
    discarding,
    canDiscard,
    toggleDiscard,
    handleClickHandCard,
  ]);

  const carryOverPreview = useMemo(() => {
    if (
      !hasNextStage(presentedState.country, presentedState.stage, presentedState.mode) ||
      presentedState.outcome === 'ongoing' ||
      presentedState.outcome === 'defeat'
    ) {
      return null;
    }
    return computeCarryOverPreview(state);
  }, [presentedState.country, presentedState.mode, presentedState.stage, presentedState.outcome, state]);

  const pendingReplaceCardDef = useMemo(() => {
    if (!pendingReplace) return null;
    const inst = state.hand.find((c) => c.uid === pendingReplace.cardUid);
    return inst ? CARD_CATALOG[inst.cardId] : null;
  }, [pendingReplace, state.hand]);

  const stageHistoricalRef = getStageConfig(
    presentedState.stage,
    presentedState.country,
    presentedState.mode,
  ).historicalInflationRef;
  const toggleLang = useCallback(
    () => setLang((l) => (l === 'bilingual' ? 'en' : 'bilingual')),
    [],
  );
  const cycleAudio = useCallback(() => {
    audioDirector.cycleMode();
  }, []);

  const handleReturnHome = useCallback(() => {
    navigateToView('home', () => {
      setFilm(null);
      clearInteraction();
    });
  }, [navigateToView, clearInteraction]);

  const isEn = lang === 'en';
  const refundLamp = sequencer.choreography.refundLamp;
  const notice = refundLamp
    ? isEn ? `Policy action +1 (${refundLamp} / 3)` : `政策行动 +1（${refundLamp} / 3）`
    : undoCascadeNotice
      ? isEn
        ? `Took back ${undoCascadeNotice.undoneTitleEn || 'the policy'} and ${undoCascadeNotice.cascadedNamesEn.join(', ') || `${undoCascadeNotice.cascadedCount} later cards`}`
        : `已撤回「${undoCascadeNotice.undoneTitleZh || '政策'}」，连带退回${undoCascadeNotice.cascadedNamesZh.map((n) => `「${n}」`).join('') || ` ${undoCascadeNotice.cascadedCount} 张牌`}`
      : null;
  const activeTransitionSpec = VIEW_TRANSITION_SPECS[viewTransition.kind];
  const viewTransitionClass =
    reducedMotion || viewTransition.phase === 'idle'
      ? ''
      : viewTransition.phase === 'leaving'
        ? `${activeTransitionSpec.leaveClass} ekon-tx-lock`
        : `${activeTransitionSpec.enterClass} ekon-tx-lock`;
  const onSite = view === 'start' || view === 'home' || view === 'country_select';

  return (
    <div
      className="fixed inset-0 w-screen h-screen overflow-hidden bg-[#060304]"
      data-page-transition={viewTransition.phase}
      data-transition-kind={viewTransition.kind}
      data-transition-from={viewTransition.from}
      data-transition-to={viewTransition.to}
      data-background-paused={isBackgroundPaused ? 'true' : 'false'}
    >
      {/* The room of the cover and the main menu stays while its pages come and go */}
      {onSite && (
        <SiteBackdrop
          lit={view !== 'start' || viewTransition.phase === 'leaving'}
          striking={viewTransition.kind === 'start_to_home' && viewTransition.phase !== 'idle'}
          className={view === 'home' && viewTransition.kind !== 'start_to_home' ? viewTransitionClass : ''}
        />
      )}

      {view === 'start' && (
        <div key="view-start" className={`site-page fixed inset-0 ${viewTransitionClass}`}>
          <EntryScreen onEnter={() => {
            audioDirector.unlock();
            audioDirector.playHouseLights();
            navigateToView('home');
          }} />
        </div>
      )}

      {view === 'training' && (
        <div key="training" className={`fixed inset-0 ${viewTransitionClass}`}>
          <SceneBoundary lang={lang}>
          <React.Suspense fallback={<div className="ekon-cover fixed inset-0 grid place-items-center font-times text-3xl">EKON</div>}>
          <TrainingGround lang={lang} onSettings={handleOpenSettings}
            audioTier={audioMode} onToggleLang={toggleLang} onCycleAudio={cycleAudio}
            paused={isBackgroundPaused} settingsOpen={settingsOpen}
            graphicsSettings={graphicsSettings} reducedMotion={reducedMotion}
            onEntered={() => setTrainingEntered(true)}
            onExit={() => navigateToView('home')} onFinish={() => navigateToView('country_select')} />
          </React.Suspense>
          </SceneBoundary>
        </div>
      )}

      {view === 'home' && (
        <div key="view-home" className={`site-page fixed inset-0 ${viewTransitionClass}`}>
          <ExhibitHome
            lang={lang}
            audioMode={audioMode}
            onToggleLang={toggleLang}
            onCycleAudio={cycleAudio}
            onOpenSettings={handleOpenSettings}
            onStartTutorial={() => navigateToView('training')}
            onStartRandom={startRandom}
            onOpenCountrySelect={() => navigateToView('country_select')}
          />
        </div>
      )}

      {(view === 'country_select' || (view === 'home' && deskLaid)) && (
        <div
          key="view-country"
          className={`site-page fixed inset-0 ${view === 'country_select' ? viewTransitionClass : ''}`}
          {...(view === 'home' ? { inert: '', 'aria-hidden': true, 'data-under': true } : {})}
        >
          <CountrySelectView
            lang={lang}
            audioMode={audioMode}
            onToggleLang={toggleLang}
            onCycleAudio={cycleAudio}
            onOpenSettings={handleOpenSettings}
            onBack={() => navigateToView('home')}
            initialCountry={state.country}
            onLaunchScenario={launchBattle}
            paused={settingsOpen || view !== 'country_select'}
            arriving={viewTransition.phase !== 'idle'}
          />
        </div>
      )}

      {/* In-Battle Live 3D Desk + Non-Reflow HUD + Compact AP Policy Board + Briefing */}
      {view === 'battle' && (
        <div
          key="view-battle"
          data-testid="battle-view"
          className={`fixed inset-0 ${viewTransitionClass}`}
          onContextMenu={(e) => {
            e.preventDefault();
            if (sceneReady && !briefingOpen && !menuOpen && !settingsOpen) handleStepBack();
          }}
        >
          <SceneBoundary lang={lang}>
          <div ref={node => { if (node) node.inert = briefingOpen || menuOpen || !sceneReady; }} className="absolute inset-0">
          <React.Suspense fallback={null}>
          <BankerDeskScene
            onReady={handleSceneReady}
            state={presentedState}
            lang={lang}
            attractMode={false}
            silentInit={!sceneReady}
            initNonce={stageInitNonce}
            dealHold={film !== null || sheetOpen}
            arrival={film ? (film.act === 'table' ? 'lit' : 'dark') : null}
            clipboardOpen={effectiveClipboardOpen}
            cameraMode={cameraMode}
            onCameraModeChange={handleCameraModeChange}
            onClickStatue={handleClickStatue}
            onClickEnemyHq={handleClickEnemyHq}
            cameraOverride={sequencer.cameraOverride}
            isAnimating={isAnimating}
            sequencerSpeed={sequencer.speed}
            reducedMotion={reducedMotion}
            graphicsSettings={graphicsSettings}
            paused={isBackgroundPaused || act === 'playing' || act === 'telegram' || (readingTelegram && leant === 'covered')}
            watch={tableWatch}
            onDrawn={setDrawnWatch}
            hoveredCardUid={sceneHoveredCardUid}
            selectedCardUid={
              briefingOpen || undoSelecting ? null : selectedCardUid
            }
            validations={validations}
            choreography={sequencer.choreography}
            highlightedRegimeInstanceId={highlightedRegimeInstanceId}
            undoableCount={undoableCards.length}
            undoSelecting={undoSelecting}
            onClickUndoCard={handleClickUndoCard}
            onSelectUndoPolicy={handleSelectUndoPolicy}
            onHoverCard={handleHoverCard}
            onClickCard={handleClickHandCard}
            onClickLockedCard={triggerLockedCardFeedback}
            onPrepareCardOrigin={sequencer.recordHandOrigin}
            onTargetEnemy={handleTargetEnemy}
            onTargetBoss={handleTargetBoss}
            onTargetShield={handleTargetShield}
            onInspectBoardCard={handleInspectBoardCard}
            onStampImpact={sequencer.handleStampImpact}
            lethal={lethal}
            settling={settling}
            onEndTurn={handleEndTurn}
            telegram={telegramText}
            leaning={readingTelegram}
            onPickTelegram={openBriefing}
            canDiscard={canDiscard}
            onToggleDiscard={canDiscard || discarding ? toggleDiscard : undefined}
            discarding={discarding}
            onFlat={setFlat}
          />

          </React.Suspense>

          <BattleHudOverlay
            state={presentedState}
            lang={lang}
            cameraMode={cameraMode}
            isAnimating={isAnimating}
            hoveredCardUid={briefingOpen || suppressInspectAndAp ? null : effectiveHoveredUid}
            inspectedBoardCardId={effectiveBoardCardId}
            inspectedBoardInstanceId={effectiveBoardInstanceId}
            apClipboardOpen={effectiveClipboardOpen}
            paused={isBackgroundPaused || menuOpen}
            reducedMotion={reducedMotion}
            onInspectorPointerEnter={handlePaperPointerEnter}
            onInspectorPointerLeave={handlePaperPointerLeave}
            selectedCardUid={briefingOpen || undoSelecting ? null : selectedCardUid}
            validations={validations}
            lethal={lethal}
            enemySpotlight={sequencer.choreography.enemySpotlight}
            lockedRejectFeedback={lockedRejectFeedback}
            discarding={discarding}
            onToggleDiscard={canDiscard ? toggleDiscard : undefined}
            notice={discarding ? (isEn ? 'Choose a hand card to shred (irreversible) · Esc to cancel' : '选择要送入碎纸机粉碎的手牌（不可撤回）· Esc 取消') : notice}
            undoSelecting={undoSelecting}
            undoableCount={undoableCards.length}
            undoableCards={undoableCards}
            flat={flat}
            away={film !== null}
            onClickUndoCard={handleClickUndoCard}
            onSelectUndoPolicy={handleSelectUndoPolicy}
            onCancelUndo={handleCancelUndo}
            onOpenMenu={openMenu}
            onOpenBriefing={openBriefing}
            onToggleCharts={handleToggleClipboard}
            onSelectCameraMode={handleCameraModeChange}
            onSkipAnimation={sequencer.skipAll}
            onDismissSpotlight={sequencer.dismissSpotlight}
            onEndTurn={handleEndTurn}
            onCancelSelection={() => setSelectedCardUid(null)}
            onTargetEnemy={handleTargetEnemy}
            onTargetBoss={handleTargetBoss}
            onTargetShield={handleTargetShield}
            onSelectForwardChoice={handleSelectForwardChoice}
            onSelectSwapTarget={handleSelectSwapTarget}
          />

          {captionDue && (
            <TypedCaption
              key={telegramText.key}
              lines={captionLines}
              hold={2.2}
              instant={reducedMotion}
              className="hud-turn-caption"
              testId="turn-caption"
              onDone={() => setCaptioned(telegramText.key)}
            />
          )}

          <APClipboard
            state={presentedState}
            lang={lang}
            activeTab={clipboardTab}
            macroFocus={macroFocus}
            collapsed={!effectiveClipboardOpen}
            hidden={!sceneReady || briefingOpen || isAnimating || suppressInspectAndAp || discarding || Boolean(pendingReplace)}
            pinnedByUser={pinnedByUser}
            apPreview={activeApPreview}
            linkedCard={effectiveLinkedCardMeta}
            linkedCardKey={effectiveLinkedCardKey}
            pairedWithCard={isPairedWithCard}
            commitFlashNonce={commitFlashNonce}
            lastCommitSummary={lastCommitSummary}
            onToggleCollapse={handleToggleClipboard}
            onClose={handleCloseClipboard}
            onTabChange={handleClipboardTabChange}
            onMacroFocusChange={handleMacroFocusChange}
            onBoardPointerEnter={handlePaperPointerEnter}
            onBoardPointerLeave={handlePaperPointerLeave}
            historicalRef={stageHistoricalRef}
          />

          </div>
          <TelegramReader
            open={flat ? sheetOpen : readingTelegram && leant !== 'no'}
            text={telegramText}
            lang={lang}
            flat={flat}
            onPutDown={flat ? dismissBriefing : putTelegramDown}
          />

          </SceneBoundary>

          {film && (
            <OpeningFilm
              key={film.id}
              script={getFilmScript(film.country, film.stage, film.mode)}
              lang={lang}
              drawn={tableDrawn}
              paused={isBackgroundPaused || settingsOpen}
              audioMode={audioMode}
              reducedMotion={reducedMotion}
              flat={flat}
              telegram={telegramText}
              onAct={handleFilmAct}
              onGone={handleFilmGone}
            />
          )}

          <PauseMenu
            open={menuOpen}
            lang={lang}
            place={`${telegramText.place}　${telegramText.year}`}
            audioTier={audioMode}
            speed={sequencer.speed}
            inert={settingsOpen}
            onClose={closeMenu}
            onOpenBriefing={calm ? () => { closeMenu(); openBriefing(); } : undefined}
            onOpenCharts={calm ? () => { closeMenu(); if (!effectiveClipboardOpen) handleToggleClipboard(); } : undefined}
            onReset={() => { closeMenu(); handleResetStage(); }}
            onCycleAudio={cycleAudio}
            onToggleLang={toggleLang}
            onToggleSpeed={() => sequencer.setSpeed(sequencer.speed === 1 ? 2 : 1)}
            onOpenSettings={handleOpenSettings}
            onReturnHome={handleReturnHome}
          />

          {/* Unified 5/5 Persistent Board Slot Replacement Modal (Institutions + Regimes/Projects) */}
          <RegimeReplaceModal
            open={Boolean(pendingReplace)}
            incomingCard={pendingReplaceCardDef}
            existingRegimes={state.playerOngoing}
            existingMinions={state.playerMinions}
            lang={lang}
            onSelectReplace={(instanceId) => {
              if (!pendingReplace) return;
              executePlayCardNow(pendingReplace.cardUid, {
                ...pendingReplace.targets,
                replaceOngoingInstanceId: instanceId,
                replacePersistentInstanceId: instanceId,
              });
            }}
            onCancel={() => setPendingReplace(null)}
          />

          {/* Stage N -> Stage N+1 Transition Modal */}
          <PhaseTransitionModal
            open={showTransitionModal}
            country={state.country}
            currentStage={state.stage}
            mode={state.mode}
            preview={carryOverPreview}
            lang={lang}
            onConfirm={handleConfirmTransition}
          />

          {/* Outcome Verdict Modal */}
          <OutcomeModal
            open={
              presentedState.outcome !== 'ongoing' &&
              !isAnimating &&
              !outcomeDismissed &&
              !showTransitionModal
            }
            state={presentedState}
            lang={lang}
            onReplayStage={handleResetStage}
            onProceedStage2={() => setShowTransitionModal(true)}
            onTryRouteB={handleTryRouteB}
            onReturnHome={handleReturnHome}
            onReturnCountrySelect={() => {
              navigateToView('country_select', () => {
                clearInteraction();
              });
            }}
          />
        </div>
      )}

      {/* Global Vault-Emerald System Settings Modal (accessible from Home, Country Select, and Battle) */}
      <SettingsModal
        open={settingsOpen}
        lang={lang}
        audioMode={audioMode}
        reducedMotion={reducedMotion}
        graphicsSettings={graphicsSettings}
        onClose={handleCloseSettings}
        onChangeQuality={handleChangeQuality}
        onChangeFpsCap={handleChangeFpsCap}
        onChangeAudioMode={handleChangeAudioMode}
        onChangeLang={setLang}
        onChangeReducedMotion={setReducedMotion}
      />

      {/* What the pages are cut on (components/site.css) */}
      <div
        aria-hidden="true"
        data-testid="page-transition-veil"
        className="ekon-veil fixed inset-0 z-[70]"
        data-veil={reducedMotion ? 'none' : activeTransitionSpec.veilMode}
        data-active={(!reducedMotion && viewTransition.phase === 'leaving') || undefined}
      />
    </div>
  );
};

export default App;
