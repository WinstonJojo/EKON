/** `dark`: a film or its telegram fills the picture. `lit`: somebody has just thrown the switch. null: the game is on. */
export type Arrival = 'dark' | 'lit' | null;

/** Multiplies every lamp (CameraRig) and every baked light (BackRoom, BlackMistBoss). CameraRig alone writes it. */
export const houseLights = { level: 1 };

/** Only what glows by itself can be made out */
export const DARK = 0.045;

/** The old lamp over the table: it catches, drops out, and holds. `t` counts from the switch. */
export function strike(t: number, gentle: boolean): number {
  if (gentle) return DARK + (1 - DARK) * Math.min(1, t / 0.7);
  if (t < 0.05) return 0.75;
  if (t < 0.13) return 0.1;
  if (t < 0.19) return 0.9;
  if (t < 0.31) return 0.24;
  return Math.min(1, 0.6 + (t - 0.31) * 1.1);
}
