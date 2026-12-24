import React from 'react';
import type { PracticeView } from '../data/practiceDesk';
import type {
  CardId,
  EnemyNextActionPreview,
  EnemyWavePreviewItem,
  LanguageMode,
  SubturnNumber,
} from '../engine/types';

export interface EnemyHqUpcomingCards3DProps {
  nextWave: EnemyWavePreviewItem[];
  enemyNextAction?: EnemyNextActionPreview;
  subturn: SubturnNumber;
  shattered: boolean;
  lang: LanguageMode;
  practice?: PracticeView;
  reducedMotion?: boolean;
  onInspectBoardCard?: (cardId: CardId | null, instanceId?: string | null) => void;
}

/**
 * T04: Legacy 3D scaled Enemy HQ upcoming cards, brass gallery rails, slot tags,
 * and narrow header plaque are disabled here to eliminate 3D/2D ghosting now that
 * `EnemyHqUpcomingOverlay` renders the full-width 2D translucent card tray cleanly
 * above the 3D `CrisisFlipBar3D` instrument.
 *
 * Exported component and prop signatures are preserved verbatim so callers in
 * `BankerDeskScene.tsx` compile without modification.
 */
export const EnemyHqUpcomingCards3D: React.FC<EnemyHqUpcomingCards3DProps> = () => null;
