import type { EventEntityRef, GameState, StatKey } from '../engine/types';

export type ManualCameraView = 'overview' | 'tabletop' | 'statues' | 'enemy_hq';

export type TutorialFocusTarget =
  | 'enemy'
  | 'statues'
  | 'hand_hq'
  | 'tabletop_ongoing';

export type CameraPresetId =
  | 'attract'
  | 'overview'
  | 'overview_ap_open'
  | 'tabletop'
  | 'tabletop_ap_open'
  | 'targeting'
  | 'action_demo'
  | 'policy_refund'
  | 'statue_ct'
  | 'statue_fs'
  | 'statue_ro'
  | 'statue_ct_fs'
  | 'statue_fs_ro'
  | 'statue_ct_ro'
  | 'statue_all'
  | 'statue_group'
  | 'boss_loom'
  | 'enemy_hq_closeup'
  | 'enemy_hq_inspect'
  | 'enemy_slot_0'
  | 'enemy_slot_1'
  | 'enemy_slot_2'
  | 'enemy_slot_3'
  | 'enemy_slot_4'
  | 'enemy_kill_0'
  | 'enemy_kill_1'
  | 'enemy_kill_2'
  | 'enemy_kill_3'
  | 'enemy_kill_4'
  | 'tutorial_enemy'
  | 'tutorial_statues'
  | 'tutorial_hand_hq'
  | 'tutorial_tabletop_ongoing';

export interface CameraPresetSpec {
  position: [number, number, number];
  lookAt: [number, number, number];
  fov: number;
  parallaxX: number;
  parallaxY: number;
}

/**
 * Canonical V3.4 Compact Inscryption War-Room Coordinates (Single Source of Truth):
 * - Diagonal ornate low-plinth left-wing statues (ZERO blocky stacked staircase, 100% mutually clear!)
 * - Colossal >=5x Shadow Enemy looming unmistakably beyond far wooden edge (Z_FAR = -3.83)
 * - Tight low Tabletop camera hugging Slot 0 on the left & Right-Wing Ongoing on the right
 * - Dedicated `statues` close-up + ALL 7 non-empty 1/2/3-statue subsets
 */
export const SLOT_COLUMNS_X = [-2.48, -1.29, -0.1, 1.09, 2.28] as const;
export const ENEMY_ROW_Z = -0.8;
export const PLAYER_ROW_Z = 1.0;

/**
 * Right Desk Wing — Slim Vertical Archival Parchment Settlement Strip (`羊皮纸公文长条`).
 * Tucked closely right of Slot 4 (`2.28 + 0.52 = 2.80`, strip left edge `3.00`, right edge `4.12`),
 * cleanly clear of right instruments (pen/watch/coins X >= 4.98), back-right banker lamp (Z <= -2.25),
 * and front stamp rest (Z >= 2.50). Seated at `y = 0.036` cleanly atop the map border (`maxY = 0.032`).
 */
export const PARCHMENT_LEDGER_BOUNDS = {
  centerX: 3.56,
  centerZ: 0.02,
  width: 1.12,
  depth: 3.84,
  y: 0.036,
} as const;

/** Unified Central Player 5-Slot Row shared by institutions (`playerMinions`) and regimes/projects (`playerOngoing`). */
export const PLAYER_ONGOING_POSITIONS: ReadonlyArray<[number, number, number]> = SLOT_COLUMNS_X.map(
  (x) => [x, 0.035, PLAYER_ROW_Z] as [number, number, number],
);

/** Compact upper-right enemy ongoing anchor (kept clear of right-wing parchment ledger). */
export const ENEMY_ONGOING_POSITIONS: ReadonlyArray<[number, number, number]> = [
  [3.72, 0.035, -2.28],
  [4.38, 0.035, -2.28],
  [5.04, 0.035, -2.28],
];

/**
 * Left Desk Wing (`X ∈ [-6.70, -3.84]`, 100% clear of map edge `-3.80` and runner mat brass borders):
 * Forward-shifted, generously spaced diagonal echelon (`斜向排列`) with low architectural
 * mahogany-bronze plinth steps (`0.56m / 0.28m / 0.00m`), keeping every pedestal & seating frame
 * strictly inside the emerald runner mat's inner brass hairline with zero border-line overlap
 * and crisp separation in Overview, Statues Close-Up, and all 7 dynamic statue subsets.
 */
export const STATUE_LAYOUT: Record<
  StatKey,
  {
    basePos: [number, number, number];
    riserHeight: number;
    anchorPos: [number, number, number];
    /** Changes are written in the free space to the right of the gauge, inside every close-up of it */
    floatPos: [number, number, number];
    rotY: number;
    colorHex: string;
    glowHex: string;
    preset: CameraPresetId;
  }
> = {
  CT: {
    basePos: [-4.82, 0.62, -1.92],
    riserHeight: 0.62,
    anchorPos: [-4.82, 1.42, -1.92],
    floatPos: [-4.05, 1.62, -1.75],
    rotY: 0.12,
    colorHex: '#C79850',
    glowHex: '#E8CC95',
    preset: 'statue_ct',
  },
  FS: {
    basePos: [-5.18, 0.32, 0.0],
    riserHeight: 0.32,
    anchorPos: [-5.18, 1.12, 0.0],
    floatPos: [-4.4, 1.32, 0.1],
    rotY: 0.2,
    colorHex: '#4F84B2',
    glowHex: '#9AC3E4',
    preset: 'statue_fs',
  },
  RO: {
    basePos: [-5.2, 0.0, 1.94],
    riserHeight: 0.0,
    anchorPos: [-5.2, 0.82, 1.94],
    floatPos: [-4.45, 1.08, 2.0],
    rotY: 0.28,
    colorHex: '#BA653E',
    glowHex: '#E2A482',
    preset: 'statue_ro',
  },
};

export const ANCHOR_POSITIONS = {
  /** Elevated 1.38x Sculpted Head + 1.42x Trenchcoat Shoulders + Sleek Sculpted Matte-Leather Hands beyond far wooden edge (Z_FAR = -3.83) */
  shadowEnemyRoot: [-0.1, -1.78, -5.45] as [number, number, number],
  shadowEnemyTorso: [-0.1, 2.95, -4.75] as [number, number, number],
  /** Enemy Next-Action Preview Card hovering cleanly above & right of the giant Right Gloved Hand (clear of Right Lamp!) */
  enemyPreviewCard: [3.65, 2.38, -3.35] as [number, number, number],
  /** Enemy HQ cradled cleanly between the two giant gloved hands & well below top HUD bar */
  enemyHq: [-0.1, 0.02, -2.2] as [number, number, number],
  enemyHqBeam: [-0.1, 0.28, -2.2] as [number, number, number],
  playerHq: [-0.1, 0.0, 2.85] as [number, number, number],
  playerHqBeam: [-0.1, 0.18, 2.85] as [number, number, number],
  playerHqConduitPort: [-1.38, 0.1, 2.81] as [number, number, number],
  /** Back-right desk corner unobstructed by left statues, Ongoing cards, Preview Card & Right Hand (#84) */
  bankerLamp: [5.75, 0.0, -2.9] as [number, number, number],
  stampRest: [4.6, 0.02, -1.06] as [number, number, number],
  /** The lever that settles the turn, at the player's right hand (`console` in scripts/props_console.py) */
  settleConsole: [3.72, 0.0, 2.92] as [number, number, number],
  /** Irreversible hand-card shredder replacing the old right-wing adding machine (`shredder` in scripts/props_shredder.py) */
  shredder: [5.56, 0.0104, 0.18] as [number, number, number],
  /** This turn's telegram lies whole on the near left corner of the mat, clear of its edge and of the hand */
  telegram: [-2.92, 0.027, 2.07] as [number, number, number],
  centerPolicyCast: [-0.1, 0.42, 0.12] as [number, number, number],
  apBoardEdge: [5.5, 1.1, 0.2] as [number, number, number],
  deckDiscardCorner: [5.1, 0.14, 2.1] as [number, number, number],
  defaultHandOrigin: [0.0, 1.32, 5.75] as [number, number, number],
} as const;

export const TELEGRAM_SIZE = [1, 0.75] as const;
/** Against the mat's own lines, in radians */
export const TELEGRAM_TURN = (-6.2 * Math.PI) / 180;

/**
 * Leaning over it. Its photograph (`wire` in scripts/build_held_things.py) was taken from this very place, so one passes into
 * the other: 64 degrees down, the mat's lines turned by 4.8, and 100 of the photograph's units as high as the window. The sheet
 * is 104 of them wide.
 */
export const TELEGRAM_LEAN = (() => {
  const [x, , z] = ANCHOR_POSITIONS.telegram;
  const mat = 0.015;
  const reach = 200.539 / 104;
  const down = (64 * Math.PI) / 180;
  const turn = (-4.8 * Math.PI) / 180;
  return {
    position: [x + reach * Math.cos(down) * Math.sin(turn), mat + reach * Math.sin(down), z + reach * Math.cos(down) * Math.cos(turn)] as const,
    lookAt: [x, mat, z] as const,
    /** In a narrow window the photograph is smaller (--u in site.css) */
    fov: (aspect: number) => (Math.atan((50 / 200.539) * Math.max(1, 1 / (0.602 * aspect))) * 360) / Math.PI,
  };
})();

const STATUE_ALL_SPEC: CameraPresetSpec = {
  position: [0.48, 4.02, 6.2],
  lookAt: [-5.1, 0.9, 0.12],
  fov: 35,
  parallaxX: 0.06,
  parallaxY: 0.03,
};

/**
 * Projection-Validated V3.6 Inscryption Camera Presets:
 * - Lower eye-level Overview facing the elevated dark opponent across the far wooden edge
 * - Close, near-vertical (~88.3°) pure top-down Manual Tabletop framing ONLY the parchment map,
 *   Enemy Flip Bar, Boss fingertips, Player HQ, and right-wing ongoing slots/props (zero wall/statues/hand)
 * - Dedicated angled 3D `action_demo` camera strictly for card-play & combat choreography (separate from manual `tabletop`)
 * - Dedicated `statues` view + ALL 7 non-empty 1/2/3-statue subsets
 */
export const CAMERA_PRESETS: Record<CameraPresetId, CameraPresetSpec> = {
  attract: {
    position: [0.0, 3.65, 10.1],
    lookAt: [-0.08, 1.2, -2.15],
    fov: 40,
    parallaxX: 0,
    parallaxY: 0,
  },
  overview: {
    position: [0.0, 3.58, 10.05],
    lookAt: [-0.08, 1.2, -2.15],
    fov: 40,
    parallaxX: 0.16,
    parallaxY: 0.07,
  },
  overview_ap_open: {
    position: [0.0, 3.58, 10.05],
    lookAt: [-0.08, 1.2, -2.15],
    fov: 40,
    parallaxX: 0.14,
    parallaxY: 0.06,
  },
  // Tight near-vertical (~88.2°, dz=+0.17 gimbal-safe) top-down manual tabletop framing:
  // Pulled closer & centered over central 2x5 battlefield (X∈[-3.00,+2.80]) + slim right strip (X∈[3.00,+4.12]),
  // maximizing enemy/player card legibility while excluding left statues; CameraRig applies aspect-adaptive safe FOV.
  tabletop: {
    position: [0.64, 5.45, 0.21],
    lookAt: [0.64, 0.0, 0.04],
    fov: 43,
    parallaxX: 0.015,
    parallaxY: 0.01,
  },
  tabletop_ap_open: {
    position: [0.64, 5.45, 0.21],
    lookAt: [0.64, 0.0, 0.04],
    fov: 43,
    parallaxX: 0.01,
    parallaxY: 0.008,
  },
  // Leaning in to point at something: both rows, the ledger and the whole face of the clock.
  // The field of view is the one for 16:10; CameraRig widens it on narrower screens.
  targeting: {
    position: [0.35, 6.0, 4.1],
    lookAt: [0.35, 0.0, -0.6],
    fov: 44,
    parallaxX: 0.03,
    parallaxY: 0.02,
  },
  // Angled 3D combat & card-play choreography camera (decoupled from manual top-down `tabletop`)
  policy_refund: {
    position: [-0.1, 2.18, 5.02],
    lookAt: [-0.1, 0.1, 2.92],
    fov: 33, parallaxX: 0, parallaxY: 0,
  },
  action_demo: {
    position: [1.02, 7.65, 7.75],
    lookAt: [1.02, 0.0, 0.2],
    fov: 36,
    parallaxX: 0.08,
    parallaxY: 0.04,
  },
  // 1-Statue Close-Ups
  statue_ct: {
    position: [-2.3, 3.4, 2.8],
    lookAt: [-4.8, 1.04, -1.9],
    fov: 28,
    parallaxX: 0,
    parallaxY: 0,
  },
  statue_fs: {
    position: [-2.52, 3.1, 4.55],
    lookAt: [-5.16, 0.84, 0.02],
    fov: 28,
    parallaxX: 0,
    parallaxY: 0,
  },
  statue_ro: {
    position: [-2.48, 2.78, 6.28],
    lookAt: [-5.18, 0.66, 1.94],
    fov: 28,
    parallaxX: 0,
    parallaxY: 0,
  },
  // 2-Statue Close-Ups (Req #12: dynamic multi-statue framing)
  statue_ct_fs: {
    position: [-0.88, 3.75, 4.45],
    lookAt: [-5.0, 1.0, -0.95],
    fov: 32,
    parallaxX: 0,
    parallaxY: 0,
  },
  statue_fs_ro: {
    position: [-0.88, 3.5, 6.35],
    lookAt: [-5.18, 0.78, 0.98],
    fov: 32,
    parallaxX: 0,
    parallaxY: 0,
  },
  statue_ct_ro: {
    position: [0.48, 4.02, 6.2],
    lookAt: [-5.1, 0.9, 0.12],
    fov: 35,
    parallaxX: 0,
    parallaxY: 0,
  },
  // 3-Statue Full Diagonal Inspection (`statues` mode & 3-statue effects)
  statue_all: STATUE_ALL_SPEC,
  statue_group: STATUE_ALL_SPEC,
  boss_loom: {
    position: [0.0, 3.35, 8.0],
    lookAt: [-0.08, 1.85, -4.45],
    fov: 39,
    parallaxX: 0,
    parallaxY: 0,
  },
  // Tight hero close-up directly framing the swapped V4.2 Enemy HQ instrument ONLY
  // (Left mechanical split-flap pressure clock + Right half-enclosed Nixie wave bay),
  // with room above the roof for the gold pending-P hologram to stay clear of the top HUD rows
  enemy_hq_closeup: {
    position: [-0.1, 1.66, 1.6],
    lookAt: [-0.1, 0.78, -2.18],
    fov: 30,
    parallaxX: 0,
    parallaxY: 0,
  },
  // Manual Enemy HQ inspection view: instrument anchored lower-center + upcoming enemy cards arrayed above
  // Pixel-verified across 1920x1080, 1440x900, 1280x720, and 1024x768:
  // - Archival header plaque top >= 139px @ 1280x720 (>= 174px @ 1440x900), clear of 2-row Top HUD
  // - Per-card role tags clear instrument roof crest by >= 15.8px @ 1280x720 (>= 19.7px @ 1440x900)
  // - Cards & instrument horizontally aligned (~451..989px @ 1440x900), >= 90px clear of left-docked CardInspector
  enemy_hq_inspect: {
    position: [-0.1, 1.68, 4.24],
    lookAt: [-0.1, 1.46, -2.2],
    fov: 34,
    parallaxX: 0.02,
    parallaxY: 0.01,
  },
  // Close-up framing for newly deployed enemy cards: frames the 3D card cleanly on the right
  // while leaving the left half open for the high-legibility collector card close-up portrait.
  enemy_slot_0: {
    position: [SLOT_COLUMNS_X[0] - 0.82, 2.38, 2.45],
    lookAt: [SLOT_COLUMNS_X[0] - 0.72, 0.26, ENEMY_ROW_Z],
    fov: 30,
    parallaxX: 0,
    parallaxY: 0,
  },
  enemy_slot_1: {
    position: [SLOT_COLUMNS_X[1] - 0.82, 2.38, 2.45],
    lookAt: [SLOT_COLUMNS_X[1] - 0.72, 0.26, ENEMY_ROW_Z],
    fov: 30,
    parallaxX: 0,
    parallaxY: 0,
  },
  enemy_slot_2: {
    position: [SLOT_COLUMNS_X[2] - 0.82, 2.38, 2.45],
    lookAt: [SLOT_COLUMNS_X[2] - 0.72, 0.26, ENEMY_ROW_Z],
    fov: 30,
    parallaxX: 0,
    parallaxY: 0,
  },
  enemy_slot_3: {
    position: [SLOT_COLUMNS_X[3] - 0.82, 2.38, 2.45],
    lookAt: [SLOT_COLUMNS_X[3] - 0.72, 0.26, ENEMY_ROW_Z],
    fov: 30,
    parallaxX: 0,
    parallaxY: 0,
  },
  enemy_slot_4: {
    position: [SLOT_COLUMNS_X[4] - 0.82, 2.38, 2.45],
    lookAt: [SLOT_COLUMNS_X[4] - 0.72, 0.26, ENEMY_ROW_Z],
    fov: 30,
    parallaxX: 0,
    parallaxY: 0,
  },
  // Tight centered in-place close-ups directly on each enemy card's slot for dramatic in-situ elimination
  enemy_kill_0: {
    position: [SLOT_COLUMNS_X[0] * 0.92, 2.65, ENEMY_ROW_Z + 2.25],
    lookAt: [SLOT_COLUMNS_X[0], 0.14, ENEMY_ROW_Z],
    fov: 28,
    parallaxX: 0,
    parallaxY: 0,
  },
  enemy_kill_1: {
    position: [SLOT_COLUMNS_X[1] * 0.92, 2.65, ENEMY_ROW_Z + 2.25],
    lookAt: [SLOT_COLUMNS_X[1], 0.14, ENEMY_ROW_Z],
    fov: 28,
    parallaxX: 0,
    parallaxY: 0,
  },
  enemy_kill_2: {
    position: [SLOT_COLUMNS_X[2] * 0.92, 2.65, ENEMY_ROW_Z + 2.25],
    lookAt: [SLOT_COLUMNS_X[2], 0.14, ENEMY_ROW_Z],
    fov: 28,
    parallaxX: 0,
    parallaxY: 0,
  },
  enemy_kill_3: {
    position: [SLOT_COLUMNS_X[3] * 0.92, 2.65, ENEMY_ROW_Z + 2.25],
    lookAt: [SLOT_COLUMNS_X[3], 0.14, ENEMY_ROW_Z],
    fov: 28,
    parallaxX: 0,
    parallaxY: 0,
  },
  enemy_kill_4: {
    position: [SLOT_COLUMNS_X[4] * 0.92, 2.65, ENEMY_ROW_Z + 2.25],
    lookAt: [SLOT_COLUMNS_X[4], 0.14, ENEMY_ROW_Z],
    fov: 28,
    parallaxX: 0,
    parallaxY: 0,
  },
  tutorial_enemy: {
    position: [0.35, 3.45, 7.95],
    lookAt: [0.55, 1.85, -4.05],
    fov: 40,
    parallaxX: 0,
    parallaxY: 0,
  },
  tutorial_statues: {
    position: [0.05, 4.35, 6.95],
    lookAt: [-5.1, 0.76, 0.55],
    fov: 38,
    parallaxX: 0,
    parallaxY: 0,
  },
  tutorial_hand_hq: {
    position: [0, 3.58, 10.65],
    lookAt: [0, 1.72, 5.75],
    fov: 38,
    parallaxX: 0,
    parallaxY: 0,
  },
  tutorial_tabletop_ongoing: {
    position: [0.88, 7.65, 7.75],
    lookAt: [0.88, 0.0, 0.2],
    fov: 36,
    parallaxX: 0,
    parallaxY: 0,
  },
};

export function getManualCameraPreset(mode: ManualCameraView): CameraPresetId {
  switch (mode) {
    case 'tabletop':
      return 'tabletop';
    case 'statues':
      return 'statue_all';
    case 'enemy_hq':
      return 'enemy_hq_inspect';
    case 'overview':
    default:
      return 'overview';
  }
}

export function getTutorialCameraPreset(target: TutorialFocusTarget): CameraPresetId {
  switch (target) {
    case 'enemy':
      return 'tutorial_enemy';
    case 'statues':
      return 'tutorial_statues';
    case 'hand_hq':
      return 'tutorial_hand_hq';
    case 'tabletop_ongoing':
      return 'tutorial_tabletop_ongoing';
  }
}

export function getEnemySlotPos(slotIndex: number, y = 0.12): [number, number, number] {
  const clamped = Math.max(0, Math.min(4, slotIndex));
  return [SLOT_COLUMNS_X[clamped], y, ENEMY_ROW_Z];
}

export function getEnemySlotCameraPreset(slotIndex: number): CameraPresetId {
  const clamped = Math.max(0, Math.min(4, slotIndex));
  switch (clamped) {
    case 0:
      return 'enemy_slot_0';
    case 1:
      return 'enemy_slot_1';
    case 2:
      return 'enemy_slot_2';
    case 3:
      return 'enemy_slot_3';
    case 4:
    default:
      return 'enemy_slot_4';
  }
}

export function getEnemyKillCameraPreset(slotIndex: number): CameraPresetId {
  const clamped = Math.max(0, Math.min(4, slotIndex));
  switch (clamped) {
    case 0:
      return 'enemy_kill_0';
    case 1:
      return 'enemy_kill_1';
    case 2:
      return 'enemy_kill_2';
    case 3:
      return 'enemy_kill_3';
    case 4:
    default:
      return 'enemy_kill_4';
  }
}

export function getPlayerSlotPos(slotIndex: number, y = 0.12): [number, number, number] {
  const clamped = Math.max(0, Math.min(4, slotIndex));
  return [SLOT_COLUMNS_X[clamped], y, PLAYER_ROW_Z];
}

/**
 * Canonical anchor for staged short-term policy cards arranged strictly in a single vertical
 * chronological column from top (index 0) to bottom (index N-1) atop the Right-Wing Slim
 * Parchment Settlement Strip (`PARCHMENT_LEDGER_BOUNDS`, X∈[3.00, 4.12], Z∈[-1.90, +1.94]).
 * Dynamically tightens vertical step for 3+ cards while increasing Y strictly with index so
 * lower cards sit cleanly atop upper cards without Z-fighting, keeping every card's top title
 * band legible and clickable in `undoSelecting` mode.
 */
export function getStagedPolicyAnchor(
  slotIndex: number,
  count = 1,
  options?: { undoSelecting?: boolean },
): [number, number, number] {
  const safeIdx = Math.max(0, slotIndex);
  const total = Math.max(1, count, safeIdx + 1);
  const undoMode = Boolean(options?.undoSelecting);
  const baseY = undoMode ? 0.145 : 0.068;
  const yStep = undoMode ? 0.026 : 0.024;
  const x: number = PARCHMENT_LEDGER_BOUNDS.centerX;

  let z: number;
  if (total === 1) {
    z = -0.38;
  } else if (total === 2) {
    // Non-overlapping vertical pair cleanly clear of top header and bottom tally strip
    z = safeIdx === 0 ? -0.66 : 0.62;
  } else if (total === 3) {
    // Standard 3-policy turn: ~63% of each upper card exposed top-to-bottom
    const zTop = -0.76;
    const step = 0.76;
    z = zTop + safeIdx * step;
  } else if (total === 4) {
    const zTop = -0.78;
    const step = 1.56 / 3;
    z = zTop + safeIdx * step;
  } else {
    // 5+ cards: tighter chronological cascade keeping all top title bands exposed inside strip body
    const zTop = -0.80;
    const zBottom = 0.80;
    const step = (zBottom - zTop) / Math.max(1, total - 1);
    z = zTop + Math.min(safeIdx, total - 1) * step;
  }

  return [x, baseY + safeIdx * yStep, z];
}

/**
 * Backward-compatible alias delegating straight to `getStagedPolicyAnchor`.
 */
export function getStagedPolicySlotPos(
  idx: number,
  options?: { shiftForShieldTarget?: boolean; undoSelecting?: boolean; count?: number },
): [number, number, number] {
  return getStagedPolicyAnchor(idx, options?.count ?? Math.max(1, idx + 1), {
    undoSelecting: options?.undoSelecting,
  });
}

/**
 * Canonical anchor for persistent player regimes / long-term projects inside the
 * unified central 5-slot player row (`SLOT_COLUMNS_X[0..4]`, `PLAYER_ROW_Z`).
 */
export function getPlayerOngoingAnchor(slotIndex: number, y = 0.12): [number, number, number] {
  const clamped = Math.max(0, Math.min(4, slotIndex));
  return [SLOT_COLUMNS_X[clamped], y, PLAYER_ROW_Z];
}

/** Backward-compatible alias for `getPlayerOngoingAnchor`. */
export function getPlayerOngoingPos(slotIndex: number, y = 0.12): [number, number, number] {
  return getPlayerOngoingAnchor(slotIndex, y);
}

/**
 * Dynamic 1 / 2 / 3-Statue Close-Up Selector covering ALL 7 non-empty subsets of {CT, FS, RO} (Req #12).
 */
export function getStatueCameraPreset(stats: StatKey[]): CameraPresetId {
  const set = new Set<StatKey>(stats);
  if (set.size === 0) return 'statue_all';
  if (set.size === 3) return 'statue_all';
  if (set.size === 1) {
    const only = Array.from(set)[0];
    return STATUE_LAYOUT[only].preset;
  }
  const hasCT = set.has('CT');
  const hasFS = set.has('FS');
  const hasRO = set.has('RO');
  if (hasCT && hasFS) return 'statue_ct_fs';
  if (hasFS && hasRO) return 'statue_fs_ro';
  if (hasCT && hasRO) return 'statue_ct_ro';
  return 'statue_all';
}

/**
 * Resolves any of the 11 engine EventEntityRef kinds into exact 3D world coordinates.
 */
export function resolveEntityWorldPos(
  ref: EventEntityRef | undefined,
  state: GameState,
  lastHandOrigin: [number, number, number] = ANCHOR_POSITIONS.defaultHandOrigin,
): [number, number, number] {
  if (!ref) return ANCHOR_POSITIONS.centerPolicyCast;

  switch (ref.kind) {
    case 'hand_card':
      return lastHandOrigin;
    case 'player_hq':
      return ANCHOR_POSITIONS.playerHqBeam;
    case 'enemy_hq':
      return ANCHOR_POSITIONS.enemyHqBeam;
    case 'shadow_enemy':
      return ANCHOR_POSITIONS.shadowEnemyTorso;
    case 'ap_board':
      return ANCHOR_POSITIONS.apBoardEdge;
    case 'stat_statue': {
      const s = ref.stat && ref.stat !== 'ALL' ? ref.stat : 'FS';
      return STATUE_LAYOUT[s].anchorPos;
    }
    case 'enemy_minion': {
      const idx =
        ref.slotIndex ??
        state.enemyMinions.find((m) => m.instanceId === ref.instanceId)?.slotIndex ??
        2;
      return getEnemySlotPos(idx, 0.16);
    }
    case 'player_minion': {
      const idx =
        ref.slotIndex ??
        state.playerMinions.find((m) => m.instanceId === ref.instanceId)?.slotIndex ??
        2;
      return getPlayerSlotPos(idx, 0.16);
    }
    case 'player_ongoing': {
      const idx =
        ref.slotIndex ??
        state.playerOngoing.find((o) => o.instanceId === ref.instanceId)?.slotIndex ??
        0;
      return getPlayerOngoingAnchor(idx, 0.16);
    }
    case 'enemy_ongoing': {
      const p = ENEMY_ONGOING_POSITIONS[0];
      return [p[0], 0.16, p[2]];
    }
  }
}

// =============================================================================
// HAND FAN LAYOUT (2x panel area, balanced for both 5-card and 10-card hands)
// =============================================================================

export const HAND_REST_SCALE = 0.6;
/** The fan sits low and left of the middle for <=6 slots so lever/telegram/gauges stay clear. */
export const HAND_CENTER_X = -0.35;
/** Enlarged hover card lifts cleanly above the rest fan while staying clear below the central inspector. */
export const HAND_READ_SCALE = 0.72;

export interface HandSlotPose {
  position: [number, number, number];
  rotation: [number, number, number];
}

/** `slotCount` includes the permanent undo card when it is on screen. */
export function getHandSlotSpacing(slotCount: number): number {
  return Math.min(0.62, 3.65 / Math.max(1, slotCount - 1));
}

export function getHandSlotPose(index: number, slotCount: number): HandSlotPose {
  const offset = index - (slotCount - 1) / 2;
  const arc = offset * Math.min(1, 5 / Math.max(1, slotCount - 1));
  const centerX = HAND_CENTER_X + (slotCount > 6 ? Math.min(1, (slotCount - 6) / 4) * 0.28 : 0);
  return {
    position: [
      centerX + offset * getHandSlotSpacing(slotCount),
      1.1 - arc * arc * 0.016,
      5.75 + Math.abs(arc) * 0.025,
    ],
    rotation: [-0.29, -arc * 0.028, -arc * 0.05],
  };
}

export function getHandReadPose(index: number, slotCount: number): HandSlotPose {
  const rest = getHandSlotPose(index, slotCount).position;
  return { position: [rest[0], rest[1] + 0.09, rest[2] - 0.09], rotation: [-0.26, 0, 0] };
}

// =============================================================================
// SETTLEMENT CAMERA (affected-zone framing)
// =============================================================================

/** Areas of the desk a settlement beat can touch. */
export type SettlementZone = 'enemy_cards' | 'enemy_hq' | 'player_board' | 'statues' | 'dealer';

type ZoneBox = readonly [min: readonly [number, number, number], max: readonly [number, number, number]];

/** World-space bounds of everything that has to stay readable in each zone. */
export const SETTLEMENT_ZONE_BOUNDS: Record<SettlementZone, readonly ZoneBox[]> = {
  enemy_cards: [[[-3.05, 0, ENEMY_ROW_Z - 0.78], [2.85, 0.45, ENEMY_ROW_Z + 0.78]]],
  // Tall enough for the gold hologram that floats above the clock.
  enemy_hq: [[[-1.3, 0, -2.6], [1.1, 1.72, -1.85]]],
  player_board: [
    [[-3.05, 0, PLAYER_ROW_Z - 0.78], [2.85, 0.45, PLAYER_ROW_Z + 0.78]],
    [[3.05, 0, -1.9], [4.08, 0.3, 1.94]],
  ],
  statues: [[[-5.95, 0, -2.6], [-4.25, 2.3, 2.6]]],
  dealer: [[[-4.1, 0, -3.8], [-2.9, 1.5, -2.6]]],
};

function settlementZoneAt(pos: readonly [number, number, number]): SettlementZone | null {
  const [x, , z] = pos;
  if (z > 3) return null; // the hand and draw pile sit off the settlement frame
  if (x < -4) return 'statues';
  if (z < -1.75 && x < 2.9) return 'enemy_hq';
  return x < 2.9 && z < 0.1 ? 'enemy_cards' : 'player_board';
}

/** Zones touched by a set of world positions, plus any the caller already knows about. */
export function getSettlementZonesAt(
  positions: ReadonlyArray<readonly [number, number, number]>,
  extra: readonly SettlementZone[] = [],
): SettlementZone[] {
  const zones = new Set<SettlementZone>(extra);
  for (const pos of positions) {
    const zone = settlementZoneAt(pos);
    if (zone) zones.add(zone);
  }
  return ZONE_ORDER.filter((z) => zones.has(z));
}

const ZONE_ORDER: readonly SettlementZone[] = ['enemy_cards', 'enemy_hq', 'player_board', 'statues', 'dealer'];

/**
 * Zones that must be on screen for a beat. Anything linking the enemy side with the three statues
 * widens to the full panorama (enemy cards + enemy HQ + statues); a one-sided beat keeps only what it touches.
 */
export function resolveFramedZones(zones: readonly SettlementZone[]): SettlementZone[] {
  const touchesEnemy = zones.includes('enemy_cards') || zones.includes('enemy_hq');
  const wanted = new Set<SettlementZone>(zones);
  if (touchesEnemy && zones.includes('statues')) {
    wanted.add('enemy_cards');
    wanted.add('enemy_hq');
  }
  return ZONE_ORDER.filter((z) => wanted.has(z));
}

export interface SettlementCameraPose {
  position: [number, number, number];
  lookAt: [number, number, number];
  fov: number;
}

const settlementPoseCache = new Map<string, SettlementCameraPose>();

/**
 * Tightest pose that keeps every corner of the affected zones inside the frame.
 * The camera only ever pitches (no yaw, no roll), so the horizon stays level.
 */
export function getSettlementCameraPose(
  zones: readonly SettlementZone[],
  aspect: number,
): SettlementCameraPose {
  const framed = resolveFramedZones(zones.length > 0 ? zones : ['enemy_cards', 'player_board']);
  const roundedAspect = Math.round(Math.min(3, Math.max(0.45, aspect)) * 50) / 50;
  const key = `${framed.join('+')}@${roundedAspect}`;
  const hit = settlementPoseCache.get(key);
  if (hit) return hit;

  const fov = framed.length >= 3 ? 38 : framed.length === 2 ? 35 : 31;
  const pitch = (framed.length === 1 && framed[0] === 'statues' ? 24 : 43) * (Math.PI / 180);
  const sin = Math.sin(pitch);
  const cos = Math.cos(pitch);
  const tanV = Math.tan((fov * Math.PI) / 360);
  // Usable part of the frame on each side; the HUD bar covers the top edge.
  const top = tanV * 0.84;
  const bottom = tanV * 0.9;
  const side = tanV * roundedAspect * 0.93;

  // Camera basis for a pure pitch: right = +X, up = (0, cos, -sin), forward = (0, -sin, -cos).
  let maxRight = -Infinity;
  let maxLeft = -Infinity;
  let maxUp = -Infinity;
  let maxDown = -Infinity;
  for (const zone of framed) {
    for (const box of SETTLEMENT_ZONE_BOUNDS[zone]) {
      for (let c = 0; c < 8; c++) {
        const x = box[c & 1][0];
        const y = box[(c >> 1) & 1][1];
        const z = box[(c >> 2) & 1][2];
        const up = y * cos - z * sin;
        const fwd = -y * sin - z * cos;
        maxRight = Math.max(maxRight, x - side * fwd);
        maxLeft = Math.max(maxLeft, -x - side * fwd);
        maxUp = Math.max(maxUp, up - top * fwd);
        maxDown = Math.max(maxDown, -up - bottom * fwd);
      }
    }
  }
  const camFwd = Math.min(-(maxRight + maxLeft) / (2 * side), -(maxUp + maxDown) / (top + bottom));
  const camX = (maxRight + side * camFwd - (maxLeft + side * camFwd)) / 2;
  const camUp = (maxUp + top * camFwd - (maxDown + bottom * camFwd)) / 2;

  const position: [number, number, number] = [
    camX,
    camUp * cos - camFwd * sin,
    -camUp * sin - camFwd * cos,
  ];
  const reach = 8;
  const pose: SettlementCameraPose = {
    position,
    lookAt: [camX, position[1] - sin * reach, position[2] - cos * reach],
    fov,
  };
  settlementPoseCache.set(key, pose);
  return pose;
}
