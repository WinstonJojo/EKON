// Pure timing & phase planner for the Enemy HQ Solari split-flap pressure clock (00..99).
// Kept free of DOM / Three.js imports so both beatCompiler.ts and CrisisFlipBar3D.tsx stay 100% synchronized.

export interface CrisisFlapPlan {
  fromPower: number;
  toPower: number;
  absDelta: number;
  direction: 'up' | 'down';
  isDecrease: boolean;
  checkPulseOnly: boolean;
  reducedMotion: boolean;
  /** Full 10-card extra revolutions added on the ones drum for larger drops */
  extraOnesCycles: number;
  /** Total cards flipped on the tens drum */
  tensCardsCount: number;
  /** Total cards flipped on the ones drum */
  onesCardsCount: number;
  /** Relative interval weights for the spool-up (acceleration) phase */
  rampUpWeights: readonly number[];
  /** Relative interval weights for the braking (deceleration) phase */
  decelWeights: readonly number[];
  /** Pre-flip mechanical windup / spool-up duration before first card releases (ms at 1x) */
  windupMs: number;
  /** Active split-flap cascade duration from first release to final latch impact (ms at 1x) */
  scheduledFlapsMs: number;
  /** Post-latch settle hold while gears coast to rest (ms at 1x) */
  settleMs: number;
  /** Exact 1x window duration: windupMs + scheduledFlapsMs + settleMs */
  windowMs: number;
}

const MAX_POWER = 99;
const DECREASE_CAP_DELTA = 40;

function clampPower(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(MAX_POWER, Math.round(value)));
}

function getDecreaseRampUpWeights(cappedDelta: number): readonly number[] {
  if (cappedDelta <= 3) return [1.3];
  if (cappedDelta <= 7) return [1.8, 1.28];
  if (cappedDelta <= 14) return [2.15, 1.58, 1.18];
  return [2.45, 1.8, 1.32, 1.0];
}

function getDecreaseDecelWeights(cappedDelta: number): readonly number[] {
  if (cappedDelta <= 3) return [1.38, 1.98];
  if (cappedDelta <= 8) return [1.25, 1.72, 2.35];
  if (cappedDelta <= 16) return [1.2, 1.62, 2.18, 2.85];
  return [1.2, 1.65, 2.25, 2.95, 3.8];
}

/**
 * Computes the proportional Solari split-flap cascade plan for a transition from `fromPower` to `toPower`.
 *
 * When enemy pressure decreases (`isDecrease`), windup, spool-up cards, extra ones-drum spin loops,
 * progressive braking cards, and final settle time all scale monotonically with `absDelta` (capped at Δ40).
 * When pressure rises (`direction === 'up'`), timing stays crisp and bounded within ~790-1500ms.
 */
export function computeCrisisFlapPlan(
  fromPower: number,
  toPower: number,
  direction?: 'up' | 'down',
  reducedMotion = false,
): CrisisFlapPlan {
  const fromP = clampPower(fromPower);
  const toP = clampPower(toPower);
  const absDelta = Math.abs(toP - fromP);
  const isDecrease = direction === 'down' || (direction !== 'up' && toP < fromP);
  const resolvedDirection: 'up' | 'down' = isDecrease ? 'down' : 'up';

  if (reducedMotion) {
    return {
      fromPower: fromP,
      toPower: toP,
      absDelta,
      direction: resolvedDirection,
      isDecrease,
      checkPulseOnly: absDelta === 0,
      reducedMotion: true,
      extraOnesCycles: 0,
      tensCardsCount: 0,
      onesCardsCount: 0,
      rampUpWeights: [1],
      decelWeights: [1],
      windupMs: 0,
      scheduledFlapsMs: 120,
      settleMs: 80,
      windowMs: 200,
    };
  }

  if (absDelta === 0) {
    return {
      fromPower: fromP,
      toPower: toP,
      absDelta: 0,
      direction: resolvedDirection,
      isDecrease,
      checkPulseOnly: true,
      reducedMotion: false,
      extraOnesCycles: 0,
      tensCardsCount: 0,
      onesCardsCount: 0,
      rampUpWeights: [1],
      decelWeights: [1],
      windupMs: 80,
      scheduledFlapsMs: 180,
      settleMs: 120,
      windowMs: 380,
    };
  }

  const step = isDecrease ? -1 : 1;
  const fromT = Math.floor(fromP / 10);
  const toT = Math.floor(toP / 10);
  const fromO = fromP % 10;
  const toO = toP % 10;
  const stepsT = ((toT - fromT) * step + 10) % 10;
  const stepsO = ((toO - fromO) * step + 10) % 10;

  if (isDecrease) {
    const c = Math.min(absDelta, DECREASE_CAP_DELTA);
    const windupMs = Math.round(130 + c * 10); // 140ms at Δ1 -> 480ms at Δ35 -> 530ms at Δ40
    const settleMs = Math.round(158 + c * 12); // 170ms at Δ1 -> 578ms at Δ35 -> 638ms at Δ40

    // Extra full 10-card loops on the ones drum (capped at 2 so total ones cards <= 29)
    const extraOnesCycles = Math.min(2, Math.floor(absDelta / 10));
    const onesCardsCount = stepsO + extraOnesCycles * 10;
    const tensCardsCount = stepsT;

    const rampUpWeights = getDecreaseRampUpWeights(c);
    const decelWeights = getDecreaseDecelWeights(c);

    // Strictly monotonically increasing cascade curve:
    // Δ1: 540ms (total 850ms), Δ5: 852ms (total 1250ms), Δ10: 1242ms (total 1750ms),
    // Δ20: 1822ms (total 2550ms), Δ35: 2343ms (total 3401ms), Δ40: 2413ms (total 3581ms)
    let scheduledFlapsMs: number;
    if (c <= 10) {
      scheduledFlapsMs = 462 + c * 78;
    } else if (c <= 20) {
      scheduledFlapsMs = 1242 + (c - 10) * 58;
    } else if (c <= 35) {
      scheduledFlapsMs = 1822 + Math.round((c - 20) * 34.7);
    } else {
      scheduledFlapsMs = 2343 + (c - 35) * 14;
    }

    return {
      fromPower: fromP,
      toPower: toP,
      absDelta,
      direction: 'down',
      isDecrease: true,
      checkPulseOnly: false,
      reducedMotion: false,
      extraOnesCycles,
      tensCardsCount,
      onesCardsCount,
      rampUpWeights,
      decelWeights,
      windupMs,
      scheduledFlapsMs,
      settleMs,
      windowMs: windupMs + scheduledFlapsMs + settleMs,
    };
  }

  // Upward pressure rise: crisp, monotonically bounded (~789ms..1500ms) so enemy gains stay punchy
  const cUp = Math.min(absDelta, 20);
  const windupMs = Math.round(90 + cUp * 3.5);
  const settleMs = Math.round(110 + cUp * 3.5);
  const scheduledFlapsMs = Math.round(550 + cUp * 30.5);
  const extraOnesCycles = absDelta >= 10 ? 1 : 0;
  const onesCardsCount = stepsO + extraOnesCycles * 10;
  const tensCardsCount = stepsT;
  const rampUpWeights = absDelta <= 3 ? [1.22] : [1.45, 1.12];
  const decelWeights = absDelta <= 3 ? [1.36, 1.85] : [1.25, 1.55, 1.95];

  return {
    fromPower: fromP,
    toPower: toP,
    absDelta,
    direction: 'up',
    isDecrease: false,
    checkPulseOnly: false,
    reducedMotion: false,
    extraOnesCycles,
    tensCardsCount,
    onesCardsCount,
    rampUpWeights,
    decelWeights,
    windupMs,
    scheduledFlapsMs,
    settleMs,
    windowMs: windupMs + scheduledFlapsMs + settleMs,
  };
}
