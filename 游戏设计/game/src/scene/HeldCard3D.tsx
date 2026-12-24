import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { PracticeView } from '../data/practiceDesk';
import type { CardId, GameState, LanguageMode, MinionInstance } from '../engine/types';
import { Card3D } from './Card3D';
import {
  ANCHOR_POSITIONS,
  ENEMY_ONGOING_POSITIONS,
  ENEMY_ROW_Z,
  getPlayerOngoingAnchor,
  getStagedPolicyAnchor,
  PLAYER_ROW_Z,
  SLOT_COLUMNS_X,
} from './spatialAnchors';

interface Held {
  key: string;
  cardId: CardId;
  minion: MinionInstance | null;
  stamped: boolean;
  from: [number, number, number];
}

/** Resting the pointer this long picks the card up; sweeping across the table does not */
const PICK_UP_MS = 110;
/** Distance from the eye, nearer than anything else in the picture */
const REACH = 3.1;
const HEIGHT_ON_SCREEN = 0.54;
const CARD: readonly [number, number] = [1.24, 1.84];

function findCard(state: GameState, cardId: CardId, instanceId: string | null): Held | null {
  const minions = [...state.enemyMinions, ...state.playerMinions];
  const minion =
    minions.find((m) => m.instanceId === instanceId) ?? (instanceId ? null : minions.find((m) => m.cardId === cardId)) ?? null;
  if (minion) {
    const enemy = state.enemyMinions.includes(minion);
    return {
      key: minion.instanceId,
      cardId,
      minion,
      stamped: false,
      from: [SLOT_COLUMNS_X[Math.max(0, Math.min(4, minion.slotIndex))], 0.1, enemy ? ENEMY_ROW_Z : PLAYER_ROW_Z],
    };
  }
  const ongoing = state.playerOngoing.findIndex((o) => (instanceId ? o.instanceId === instanceId : o.cardId === cardId));
  if (ongoing >= 0) {
    const item = state.playerOngoing[ongoing];
    return { key: item.instanceId, cardId, minion: null, stamped: true, from: getPlayerOngoingAnchor(item.slotIndex ?? ongoing) };
  }
  const staged = state.stagedPolicyCards ?? [];
  const stagedAt = staged.findIndex((s) => s.cardId === cardId);
  if (stagedAt >= 0) {
    return { key: staged[stagedAt].playId, cardId, minion: null, stamped: true, from: getStagedPolicyAnchor(stagedAt, staged.length) };
  }
  const theirs = state.enemyOngoing.findIndex((o) => o.cardId === cardId);
  if (theirs >= 0) {
    return { key: state.enemyOngoing[theirs].instanceId, cardId, minion: null, stamped: false, from: [...ENEMY_ONGOING_POSITIONS[Math.min(theirs, 2)]] };
  }
  // Not on the table yet: one of the cards hanging beside the opponent
  return { key: `next-${cardId}`, cardId, minion: null, stamped: false, from: [...ANCHOR_POSITIONS.enemyPreviewCard] };
}

/**
 * The card under the pointer, held up beside where it lies so that it can be read. It takes the place of an
 * information panel: rules, numbers and the note on its history are all printed on the card itself.
 */
export const HeldCard3D: React.FC<{
  state: GameState;
  cardId: CardId | null;
  instanceId: string | null;
  lang: LanguageMode;
  practice?: PracticeView;
  reducedMotion?: boolean;
}> = ({ state, cardId, instanceId, lang, practice, reducedMotion = false }) => {
  const [held, setHeld] = useState<Held | null>(null);
  const [up, setUp] = useState(false);
  const group = useRef<THREE.Group>(null);
  const raise = useRef(0);
  const stateRef = useRef(state);
  stateRef.current = state;

  const wanted = cardId ? `${cardId}|${instanceId ?? ''}` : null;
  const isUp = useRef(false);
  isUp.current = up;
  useEffect(() => {
    if (!wanted || !cardId) {
      setUp(false);
      return;
    }
    const lift = () => {
      const next = findCard(stateRef.current, cardId, instanceId);
      if (!next) return;
      raise.current = Math.min(raise.current, 0.45);
      setHeld(next);
      setUp(true);
    };
    // With one card already up, the next follows the pointer at once
    const timer = window.setTimeout(lift, isUp.current ? 0 : PICK_UP_MS);
    return () => window.clearTimeout(timer);
  }, [wanted, cardId, instanceId]);

  // Its strength can change while it is up
  const live = held?.minion
    ? ([...state.enemyMinions, ...state.playerMinions].find((m) => m.instanceId === held.minion!.instanceId) ?? held.minion)
    : null;

  const work = useMemo(
    () => ({
      slot: new THREE.Vector3(),
      hand: new THREE.Vector3(),
      right: new THREE.Vector3(),
      up: new THREE.Vector3(),
      forward: new THREE.Vector3(),
      flat: new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0)),
      square: new THREE.Quaternion(),
      tilt: new THREE.Quaternion(),
      euler: new THREE.Euler(),
    }),
    [],
  );

  useFrame(({ camera, size }, rawDelta) => {
    const g = group.current;
    if (!g || !held) return;
    const dt = Math.min(rawDelta, 0.05);
    raise.current = reducedMotion ? (up ? 1 : 0) : THREE.MathUtils.damp(raise.current, up ? 1 : 0, up ? 15 : 22, dt);
    if (raise.current < 0.02 && !up) {
      g.visible = false;
      return;
    }
    g.visible = true;
    const k = raise.current;
    const lens = camera as THREE.PerspectiveCamera;
    const tan = Math.tan(THREE.MathUtils.degToRad(lens.fov) / 2);
    const aspect = size.width / Math.max(1, size.height);
    const viewHeight = 2 * REACH * tan;
    const scale = (HEIGHT_ON_SCREEN * viewHeight) / CARD[1];

    // Beside the card it came from, never over it, and always whole inside the picture
    work.slot.set(...held.from).project(camera);
    const halfWidth = (scale * CARD[0]) / (viewHeight * aspect);
    const side = work.slot.x > 0.12 ? -1 : 1;
    const x = THREE.MathUtils.clamp(work.slot.x + side * (halfWidth + 0.62 / (aspect * 5.2) + 0.05), halfWidth - 0.97, 0.97 - halfWidth);
    const y = THREE.MathUtils.clamp(work.slot.y + 0.12, HEIGHT_ON_SCREEN - 0.96, 0.95 - HEIGHT_ON_SCREEN);
    camera.matrixWorld.extractBasis(work.right, work.up, work.forward);
    work.hand
      .copy(camera.position)
      .addScaledVector(work.forward, -REACH)
      .addScaledVector(work.right, x * (viewHeight / 2) * aspect)
      .addScaledVector(work.up, y * (viewHeight / 2));
    work.slot.set(...held.from);
    g.position.lerpVectors(work.slot, work.hand, k);
    work.square.copy(camera.quaternion).multiply(work.tilt.setFromEuler(work.euler.set(-0.05, side * 0.07, side * -0.012)));
    g.quaternion.slerpQuaternions(work.flat, work.square, Math.min(1, k * 1.15));
    g.scale.setScalar(THREE.MathUtils.lerp(0.86, scale, k));
  });

  if (!held) return null;
  return (
    <group ref={group} visible={false}>
      <Card3D
        key={held.key}
        cardId={held.cardId}
        practiceFace={practice?.faces[held.cardId]}
        lang={lang}
        minion={live ?? undefined}
        hp={live?.hp}
        baseMaxHp={live?.baseMaxHp}
        incapacitated={Boolean(live?.incapacitated)}
        stamped={held.stamped}
        position={[0, 0, 0]}
        isHandCard
        ownLight={0.56}
        disableRaycast
      />
    </group>
  );
};
