// Apart from the drawing of the dials, so that whoever only wants to know how long they turn need not load three.js

/**
 * Canonical magnitude-adaptive mechanical wheel roll duration at 1x speed (ms).
 * Just long enough that the teeth can be heard one by one at both ends of the slow -> fast -> slow curve.
 */
export function computeDialRollDurationMs(absDelta: number): number {
  const mag = Math.max(1, Math.round(Math.abs(absDelta)));
  if (mag <= 3) return 420 + mag * 60;              // 1->480ms, 3->600ms
  if (mag <= 10) return 560 + mag * 38;             // 4->712ms, 8->864ms, 10->940ms
  return Math.min(1300, 720 + mag * 24);            // 12->1008ms, 16->1104ms, 24+->1300ms
}

/**
 * Snappy, silent drum glide duration during player card play / undo (240–320ms at 1x).
 */
export function computeSilentDialRollDurationMs(absDelta: number): number {
  const mag = Math.max(1, Math.round(Math.abs(absDelta)));
  return Math.min(320, Math.max(240, Math.round(240 + Math.min(mag, 20) * 4)));
}
