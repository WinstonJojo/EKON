import * as THREE from 'three';

/**
 * What his hands do while nothing happens. The open one breathes a little and, if the player takes long, drums its fingers on
 * the table; the closed one now and then rubs its thumb along the forefinger.
 */
/** Seconds of quiet before he starts to drum, and between one time and the next */
const PATIENCE = 12;
const PAUSE = [10, 19] as const;
/** One roll from the little finger to the forefinger: when each finger starts, how fast it rises and drops, how far, in radians */
const ROLL = { every: 0.082, up: 0.105, down: 0.045, height: 0.27, length: 0.44 } as const;
const ROLLED = [4, 3, 2, 1] as const;

/** One angle per finger from the thumb on, added at the root of the finger; positive lifts it */
export type FingerLift = Float32Array;

export interface BankerIdle {
  quiet: number;
  drumsAt: number;
  rolls: number;
  open: FingerLift;
  closed: FingerLift;
}

export const createBankerIdle = (): BankerIdle => ({
  quiet: 0,
  drumsAt: PATIENCE,
  rolls: 2,
  open: new Float32Array(5),
  closed: new Float32Array(5),
});

/** Moves the fingers of both hands and calls `onTap` for every finger that comes down on the table. */
export function advanceBankerIdle(idle: BankerIdle, t: number, dt: number, calm: boolean, onTap: (finger: number) => void): void {
  const { open, closed } = idle;
  const before = idle.quiet - idle.drumsAt;
  if (calm) idle.quiet += dt;
  else if (idle.quiet > 0) {
    idle.quiet = 0;
    idle.drumsAt = PATIENCE + Math.random() * 4;
  }
  const now = idle.quiet - idle.drumsAt;

  for (let finger = 0; finger < 5; finger++) {
    open[finger] = finger === 0 ? 0 : Math.max(0, Math.sin(t * 0.72 - finger * 0.65)) * 0.016;
    closed[finger] = Math.sin(t * 0.5 + finger * 0.3) * 0.012;
  }
  const rubbing = THREE.MathUtils.smoothstep(Math.sin(t * 0.23), 0.25, 0.75);
  closed[0] += Math.sin(t * 3.1) * 0.075 * rubbing;

  if (!calm || now < 0) return;
  for (let roll = 0; roll < idle.rolls; roll++) {
    for (let k = 0; k < ROLLED.length; k++) {
      const start = roll * ROLL.length + k * ROLL.every;
      const lands = start + ROLL.up + ROLL.down;
      const u = now - start;
      if (u > 0 && now < lands) {
        const lift = u < ROLL.up ? 1 - (1 - u / ROLL.up) ** 2 : 1 - ((u - ROLL.up) / ROLL.down) ** 2;
        open[ROLLED[k]] += ROLL.height * lift;
      }
      if (before < lands && now >= lands) onTap(ROLLED[k]);
    }
  }
  if (now > idle.rolls * ROLL.length + 0.4) {
    idle.drumsAt = idle.quiet + PAUSE[0] + Math.random() * (PAUSE[1] - PAUSE[0]);
    idle.rolls = 2 + Math.floor(Math.random() * 2);
  }
}
