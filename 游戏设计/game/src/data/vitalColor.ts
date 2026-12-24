// Inclusive upper bounds shared by the desk, HUD and training field.
export const VITAL_THRESHOLDS = { red: 10, yellow: 30, green: 50 } as const;

export function vitalColor(value: number): string {
  if (value > VITAL_THRESHOLDS.green) return '#63B4FF';
  if (value > VITAL_THRESHOLDS.yellow) return '#5DD9A2';
  if (value > VITAL_THRESHOLDS.red) return '#F6C958';
  return '#FF675C';
}
