import { isLastTurn } from '../engine/reducer';
import type { GameState } from '../engine/types';

/** Would ending the turn now cost an indicator its last point, or leave the crisis out of control on the last turn? */
export function settlingLoses(state: GameState): boolean {
  if (state.phase !== 'PLAYER_ACTION') return false;
  const { stats, boss, enemyNextAction } = state;
  const hurt = enemyNextAction?.projectedTurnEndNetDamage;
  if (hurt && (stats.CT <= hurt.CT || stats.FS <= hurt.FS || stats.RO <= hurt.RO)) return true;
  return isLastTurn(state) && (enemyNextAction?.crisisThreshold.projectedFinalP ?? 0) > boss.maxControlP;
}
