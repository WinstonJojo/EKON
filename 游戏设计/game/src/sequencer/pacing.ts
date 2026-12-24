import type { ChoreographyBeat, SequencerSpeed } from './types';

/**
 * Tempo of the whole table, in one place. Beats are authored at "drama" length; here they get the time a player needs to
 * see what moved and why, and not a moment more: the next thing starts while the last one still rings.
 */
export const PACING = {
  /** Short actions keep their length, long ones are cut to roughly half */
  stretchShort: 0.95,
  stretchLong: 0.58,
  /** A card leaving the hand lands as the camera reaches the table, not before */
  stretchCast: 1.35,
  /** The opponent's hand has to get to every card and back */
  stretchDeal: 0.64,
  /** A glance at a card he has just played; it can be picked up and read any time after that */
  stretchSpotlight: 0.5,
  shortMs: 260,
  longMs: 1500,
  /** Pause between two actions */
  gapTurnMs: 140,
  gapPlayMs: 60,
  /** Actions authored as one chain stay a chain */
  chainStretch: 1,
  chainMinPlayMs: 40,
  /** The camera is nearly there when the action starts */
  cameraLeadMs: 300,
  /** Breath after a card has fully settled (the directive's floor is 250 ms) */
  cardSettleMs: 260,
  leadInPlayMs: 40,
  leadInTurnMs: 260,
  finalPlayMs: 160,
  finalTurnMs: 620,
  spotlightReturnMs: 480,
} as const;

/**
 * Authored in real time, because something in the scene runs on its own clock meanwhile: the gauges' drums
 * (computeDialRollDurationMs) and the opponent falling apart (SHATTER_SEC in BlackMistBoss).
 */
const REAL_TIME: ReadonlySet<ChoreographyBeat['kind']> = new Set([
  'STATUE_SETTLE_CONS',
  'STATUE_SETTLE_GAINS',
  'ENEMY_HQ_FLAP_SETTLE',
  'BOSS_SHATTER',
  'OUTCOME_REVEAL',
]);

export interface SequencePacing {
  /** Real length of beat `i` on screen */
  duration: (i: number) => number;
  /** Real pause before beat `i` starts */
  preDelay: (i: number) => number;
  finalHoldMs: number;
  spotlightReturnMs: number;
  totalMs: number;
}

export function stretchBeat(ms: number): number {
  const u = Math.min(1, Math.max(0, (ms - PACING.shortMs) / (PACING.longMs - PACING.shortMs)));
  const eased = u * u * (3 - 2 * u);
  return ms * (PACING.stretchShort + (PACING.stretchLong - PACING.stretchShort) * eased);
}

export function planPacing(
  beats: ReadonlyArray<ChoreographyBeat>,
  isTurnSequence: boolean,
  speed: SequencerSpeed,
): SequencePacing {
  const scaled = (ms: number) => Math.round(ms / speed);
  const isSpotlight = (b: ChoreographyBeat) => b.kind === 'ENEMY_CARD_SPOTLIGHT';
  const stretched = (b: ChoreographyBeat) => {
    if (REAL_TIME.has(b.kind)) return b.durationMs;
    if (b.kind === 'ENEMY_CARD_DROP_IN') return b.durationMs * PACING.stretchDeal;
    if (b.kind === 'PLAYER_CARD_CAST' && !isTurnSequence) return b.durationMs * PACING.stretchCast;
    return stretchBeat(b.durationMs);
  };

  // Reading time of a newly dealt enemy card is fixed: it does not follow the playback speed
  const durations = beats.map((b) =>
    isSpotlight(b) ? Math.round(b.durationMs * PACING.stretchSpotlight) : Math.max(140, scaled(stretched(b))),
  );

  let camera: string | null = null;
  const delays = beats.map((beat, i) => {
    const frame = beat.cameraHint
      ? `${beat.cameraHint}:${isTurnSequence ? [...(beat.affectedZones ?? [])].sort().join('+') : ''}`
      : camera;
    const cameraMoves = isTurnSequence && frame !== camera;
    camera = frame;
    const prev = beats[i - 1];
    if (!prev) return scaled(isTurnSequence ? PACING.leadInTurnMs : PACING.leadInPlayMs);
    if (isSpotlight(beat) && isSpotlight(prev)) return 0;
    let gap: number =
      beat.tightBufferMs === undefined
        ? isTurnSequence
          ? PACING.gapTurnMs
          : PACING.gapPlayMs
        : beat.tightBufferMs * PACING.chainStretch;
    if (!isTurnSequence && beat.tightBufferMs) gap = Math.max(gap, PACING.chainMinPlayMs);
    if (prev.settlesCard) gap = Math.max(gap, PACING.cardSettleMs);
    // A chain with no gap at all is one continuous motion: never cut it open
    if (cameraMoves && beat.tightBufferMs !== 0) gap = Math.max(gap, PACING.cameraLeadMs);
    return scaled(gap);
  });

  const finalHoldMs = scaled(isTurnSequence ? PACING.finalTurnMs : PACING.finalPlayMs);
  const spotlightReturnMs = scaled(PACING.spotlightReturnMs);
  // Upper bound for the watchdog: the spotlight return only happens when enemy cards were dealt
  const totalMs =
    durations.reduce((a, b) => a + b, 0) + delays.reduce((a, b) => a + b, 0) + Math.max(finalHoldMs, spotlightReturnMs);
  return { duration: (i) => durations[i], preDelay: (i) => delays[i], finalHoldMs, spotlightReturnMs, totalMs };
}
