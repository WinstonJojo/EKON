import type { PracticeView } from '../data/practiceDesk';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { CardId, EnemyNextActionPreview, LanguageMode, MinionInstance, OutcomeStatus } from '../engine/types';
import { ANCHOR_POSITIONS } from './spatialAnchors';
import { Card3D } from './Card3D';
import { poseBankerArm, prepareBankerArm, settleBankerArm, swingCape } from './bankerArms';
import { advanceBankerIdle, createBankerIdle } from './bankerIdle';
import type { FingerLift } from './bankerIdle';
import {
  advanceDeal,
  createBankerDeal,
  dealingLookX,
  poseDealingHand,
  poseDealtCard,
  startDeal,
  stopDeal,
} from './bankerDeal';
import type { HandPose } from './bankerDeal';
import { cardDealer } from './cardDealer';
import { houseLights } from './houseLights';
import { preloadPictures, usePictures } from './tablePictures';
import { audioDirector } from '../audio/AudioDirector';
import {
  BANKER_ARM_URLS,
  BANKER_GLOVE_LIGHT,
  BANKER_GLOVE_URLS,
  BANKER_LIGHT_URLS,
  BANKER_MIX,
  createBankerEye,
  createBankerGlove,
  createBankerHalo,
  createBankerLens,
  createBankerMaterial,
  createBankerCoat,
  createBankerSleeves,
  createBankerSmoke,
} from './bankerMaterials';
import { getOrCreateCardTexture, getOrCreateFinalReckoningTexture } from './CardTextureCache';
import type {
  BossCurseFlingTrigger,
  BossHandSlamTrigger,
  BossHandSlamWaveItem,
  BossHandSlamWaveTrigger,
} from '../sequencer/types';

const MAX_DEALT_CARDS = 5;

export interface BlackMistBossProps {
  bossPower: number;
  lang: LanguageMode;
  canTarget: boolean;
  /** True when Boss Crisis Pressure reaches 0 (triggers mask-shatter retreat animation when ongoing) */
  shattered?: boolean;
  outcome?: OutcomeStatus;
  reducedMotion?: boolean;
  /** The banker lamp's pull chain: he sinks with the room when it is off */
  lampOn?: boolean;
  practice?: PracticeView;
  enemyNextAction?: EnemyNextActionPreview;
  /** Hides floating side preview cards when Enemy HQ close-up / upcoming showcase takes over */
  hidePreviewCard?: boolean;
  attackNonce: number;
  curseNonce: number;
  damageNonce: number;
  loomNonce?: number;
  /** The cards that lie on his side of the table */
  enemyMinions?: readonly MinionInstance[];
  handSlam?: BossHandSlamTrigger | null;
  handSlamWave?: BossHandSlamWaveTrigger | null;
  curseFling?: BossCurseFlingTrigger | null;
  onTargetBoss: () => void;
  onInspectBoardCard?: (cardId: CardId | null, instanceId?: string | null) => void;
  /** A click on the cards he holds ready goes over to them */
  onInspectWave?: () => void;
}

const NOOP_RAYCAST: THREE.Object3D['raycast'] = () => {};
const DEFAULT_MESH_RAYCAST: THREE.Object3D['raycast'] = THREE.Mesh.prototype.raycast;

/**
 * The opponent: the banker in the black hat. A walnut mask, gold glasses, a coat with its collar up, and nobody inside.
 * - Face, hat and coat: `enemy_banker.glb`, sculpted and lit offline by scripts/build_banker.py.
 * - Hands: the rigged 25-joint hands in thin leather gloves (scripts/build_gloves.py).
 * - Arms: the coat's sleeves (scripts/build_arms.py), bent between his shoulders and the gloves, see bankerArms.ts.
 * - Smoke: seeps out under the hat and from the collar.
 * Everything hangs from `shadowEnemyRoot`; the scaled group keeps its V3.4 units so slams and flings land where they did.
 */
const BOSS_V34_SCALE = 4.0;
const HEAD_LOCAL_SCALE = 1.21;
const HAT_LOCAL_SCALE: readonly [number, number, number] = [0.835, 0.77, 0.835];
const HAT_LOCAL_OFFSET: readonly [number, number, number] = [0, 0.012, 0];
const COAT_MODEL_SCALE = 1.42;
const COAT_LOCAL_SCALE: [number, number, number] = [1.26, 1.70, 1.27];
const HAND_LOCAL_SCALE = 2.58;

const HEAD_REST: [number, number, number] = [0, 1.425, 0.012];
const COAT_REST: [number, number, number] = [0, 1.005, 0];

/**
 * How he sits: both forearms on the table, elbows out, his clock between his hands. His right hand (on the screen's left) lies
 * loosely closed on its edge beside the machine, the left is spread out over the cloth. Position of each hand in the scaled
 * group, then its pitch, yaw and roll (scratch solver: palm, fingertips and thumb rest on the table).
 */
const LEFT_HAND_REST: [number, number, number] = [-0.4383, 0.5693, 0.6815];
const RIGHT_HAND_REST: [number, number, number] = [0.505, 0.4659, 0.7199];
const LEFT_HAND_REST_ROT: [number, number, number, THREE.EulerOrder] = [0.0349, 0.2094, 1.0472, 'YXZ'];
const RIGHT_HAND_REST_ROT: [number, number, number, THREE.EulerOrder] = [-0.1745, -0.5585, -0.0698, 'YXZ'];

/** Exact SO(3) Euler XYZ rotations orienting WebXR hands palm-down facing player (+Z) with thumbs inward */
const SCREEN_LEFT_HAND_ORIENT: [number, number, number] = [-Math.PI, -Math.PI / 2, -Math.PI / 2];
const SCREEN_RIGHT_HAND_ORIENT: [number, number, number] = [-Math.PI, Math.PI / 2, Math.PI / 2];

/** Behind the holes of the mask, in the head's own units */
const EYES: ReadonlyArray<[number, number, number]> = [
  [-0.064, -0.007, 0.099],
  [0.064, -0.007, 0.099],
];
const EYE_RADIUS = 0.0086;
const EYE_CALM = new THREE.Color('#f5cf86');
const EYE_ANGRY = new THREE.Color('#ff3a26');

/** From the first crack to an empty hat, in seconds, and the share of it before the mask flies apart */
const SHATTER_SEC = 2.4;
const SHATTER_BREAK = 0.2;

function deterministicRand(seed: number): () => number {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

/** Where smoke is born and where it drifts to. `make` returns [x, y, z, driftX, driftY, driftZ, size]. */
function buildSmoke(count: number, seed: number, make: (rng: () => number) => number[]): THREE.BufferGeometry {
  const rng = deterministicRand(seed);
  const position = new Float32Array(count * 3);
  const drift = new Float32Array(count * 3);
  const seeds = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const [x, y, z, dx, dy, dz, size] = make(rng);
    position.set([x, y, z], i * 3);
    drift.set([dx, dy, dz], i * 3);
    seeds.set([rng(), 0.085 + rng() * 0.075, size, (rng() - 0.5) * 3.2], i * 4);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('aDrift', new THREE.BufferAttribute(drift, 3));
  geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
  return geometry;
}

const FINGER_CHAINS: ReadonlyArray<ReadonlyArray<string>> = [
  ['thumb-metacarpal', 'thumb-phalanx-proximal', 'thumb-phalanx-distal', 'thumb-tip'],
  [
    'index-finger-metacarpal',
    'index-finger-phalanx-proximal',
    'index-finger-phalanx-intermediate',
    'index-finger-phalanx-distal',
    'index-finger-tip',
  ],
  [
    'middle-finger-metacarpal',
    'middle-finger-phalanx-proximal',
    'middle-finger-phalanx-intermediate',
    'middle-finger-phalanx-distal',
    'middle-finger-tip',
  ],
  [
    'ring-finger-metacarpal',
    'ring-finger-phalanx-proximal',
    'ring-finger-phalanx-intermediate',
    'ring-finger-phalanx-distal',
    'ring-finger-tip',
  ],
  [
    'pinky-finger-metacarpal',
    'pinky-finger-phalanx-proximal',
    'pinky-finger-phalanx-intermediate',
    'pinky-finger-phalanx-distal',
    'pinky-finger-tip',
  ],
];

const DEG = Math.PI / 180;

/**
 * The resting hands: no two fingers bend alike, and the bend grows from the forefinger to the little finger.
 * One row per chain in FINGER_CHAINS, from the metacarpal out: [curl, splay, twist] in degrees, negative curls towards the palm.
 */
type FingerPose = ReadonlyArray<ReadonlyArray<readonly [curl: number, splay: number, twist?: number]>>;
/** Loosely closed, the thumb along the forefinger */
const RIGHT_HAND_POSE: FingerPose = [
  [[-20, -10], [-28, 0], [-36, 0]],
  [[0, 2], [-44, 1], [-72, 0], [-38, 0]],
  [[0, 0], [-53, 0], [-77, 0], [-38, 0]],
  [[-2, -1], [-58, -1], [-78, 0], [-38, 0]],
  [[-4, -2], [-61, -2], [-75, 0], [-36, 0]],
];
/** Spread out, every fingertip on the table */
const LEFT_HAND_POSE: FingerPose = [
  [[-8, -8.7], [-10, 0], [-18, 0]],
  [[0, 3], [-20.1, 5], [-26, 0], [-12, 0]],
  [[0, 0], [-14.9, 0], [-32, 0], [-15, 0]],
  [[-1, -1.5], [-4.7, -3], [-36, 0], [-17, 0]],
  [[-2, -3], [3.5, -9], [-34, 0], [-16, 0]],
];

/**
 * Either hand with a card, in the order of `Grip` (scratch solver, together with the grip in bankerDeal.ts): open above it; its
 * fingertips on the back of it, the thumb waiting at the edge; the end of it between fingers and thumb.
 */
const DEALING_POSES: readonly [FingerPose, FingerPose, FingerPose] = [
  [
    [[-22, -12, 34], [-10, 0], [-8, 0]],
    [[0, 1.5], [-4, 2], [-20, 0], [-10, 0]],
    [[0, 0], [-3, 0], [-24, 0], [-12, 0]],
    [[0, -1.5], [-4, -2], [-30, 0], [-15, 0]],
    [[0, -3], [-2, -5], [-34, 0], [-17, 0]],
  ],
  [
    [[-42.5, 6.4, 54.4], [-12, 0], [-8.3, 0]],
    [[0, 1.5], [-17.5, 2], [-29.7, 0], [-15.4, 0]],
    [[0, 0], [-14.2, 0], [-33.3, 0], [-17.2, 0]],
    [[0, -1.5], [-8.4, -2], [-38.6, 0], [-20, 0]],
    [[0, -3], [-2, -5], [-43.1, 0], [-22.3, 0]],
  ],
  [
    [[-37.5, 1.6, 51], [-13.6, 0], [-7.6, 0]],
    [[0, 1.5], [-14.2, 2], [-37.8, 0], [-19.6, 0]],
    [[0, 0], [-10.6, 0], [-42.3, 0], [-22, 0]],
    [[0, -1.5], [-5, -2], [-49.1, 0], [-25.5, 0]],
    [[0, -3], [1.2, -5], [-54.8, 0], [-28.4, 0]],
  ],
];

interface FkJointEntry {
  name: string;
  node: THREE.Object3D;
  restPos: THREE.Vector3;
  restQuat: THREE.Quaternion;
  parentLocalOffset: THREE.Vector3;
  parentRelQuat: THREE.Quaternion;
  /** Curl, splay and twist in radians: at rest, and with a card */
  resting: THREE.Vector3;
  dealing: readonly THREE.Vector3[];
  fingerIdx: number;
  segmentIdx: number;
}

interface RiggedHandHandle {
  scene: THREE.Object3D;
  chains: FkJointEntry[][];
  splaySign: number;
}

// Pre-allocated scratch math objects for zero-allocation per-frame FK posing
const NO_LIFT: FingerLift = new Float32Array(5);
const tapFinger = (finger: number) => audioDirector.playFingerTap(finger);
const _fkAxisX = new THREE.Vector3(1, 0, 0);
const _fkAxisY = new THREE.Vector3(0, 1, 0);
const _fkAxisZ = new THREE.Vector3(0, 0, 1);
const _fkTurn = new THREE.Quaternion();
const _fkAngles = new THREE.Vector3();
const _fkVec = new THREE.Vector3();
const _viewDir = new THREE.Vector3();
const _eyeColor = new THREE.Color();
const _elbow = new THREE.Vector3();
const _root = new THREE.Vector3(...ANCHOR_POSITIONS.shadowEnemyRoot);

function prepareRiggedHand(
  sourceScene: THREE.Object3D,
  isAnatomicalRight: boolean,
  glove: THREE.MeshStandardMaterial,
): RiggedHandHandle {
  const cloned = cloneSkinned(sourceScene);
  const nodeMap = new Map<string, THREE.Object3D>();

  cloned.traverse((obj) => {
    if (obj.name) nodeMap.set(obj.name, obj);
    if (obj instanceof THREE.Mesh) {
      obj.material = glove;
      obj.castShadow = true;
      obj.receiveShadow = true;
      obj.frustumCulled = false;
      obj.raycast = NOOP_RAYCAST;
    }
  });

  const chains: FkJointEntry[][] = [];
  const tmpInvParent = new THREE.Quaternion();
  const restingPose = isAnatomicalRight ? RIGHT_HAND_POSE : LEFT_HAND_POSE;
  const angles = (pose: FingerPose, finger: number, segment: number) => {
    const [curl, splay, twist = 0] = pose[finger][segment] ?? [0, 0];
    return new THREE.Vector3(curl, splay, twist).multiplyScalar(DEG);
  };

  FINGER_CHAINS.forEach((chainNames, fingerIdx) => {
    const entries: FkJointEntry[] = [];
    for (let segIdx = 0; segIdx < chainNames.length; segIdx++) {
      const name = chainNames[segIdx];
      const node = nodeMap.get(name);
      if (!node) continue;
      const restPos = node.position.clone();
      const restQuat = node.quaternion.clone();
      const parentLocalOffset = new THREE.Vector3();
      const parentRelQuat = new THREE.Quaternion();
      if (entries.length > 0) {
        const prev = entries[entries.length - 1];
        tmpInvParent.copy(prev.restQuat).invert();
        parentLocalOffset.copy(restPos).sub(prev.restPos).applyQuaternion(tmpInvParent);
        parentRelQuat.copy(tmpInvParent).multiply(restQuat);
      }
      entries.push({
        name,
        node,
        restPos,
        restQuat,
        parentLocalOffset,
        parentRelQuat,
        resting: angles(restingPose, fingerIdx, segIdx),
        dealing: DEALING_POSES.map((pose) => angles(pose, fingerIdx, segIdx)),
        fingerIdx,
        segmentIdx: segIdx,
      });
    }
    if (entries.length > 0) chains.push(entries);
  });

  const handle: RiggedHandHandle = {
    scene: cloned,
    chains,
    splaySign: isAnatomicalRight ? 1 : -1,
  };
  applyRiggedHandPose(handle, 0, NO_LIFT, null);
  return handle;
}

/**
 * Exact forward kinematics over the flat WebXR 25-joint hierarchy (zero per-frame heap allocations).
 * `openFactor` stretches the resting fingers up to 1 and clenches them below 0, `lift` raises single ones, and `dealing` says
 * how far they are busy with a card instead.
 */
function applyRiggedHandPose(handle: RiggedHandHandle, openFactor: number, lift: FingerLift, dealing: HandPose | null): void {
  const flexScale = 1 - THREE.MathUtils.clamp(openFactor, -0.4, 1) * 0.8;

  for (let c = 0; c < handle.chains.length; c++) {
    const chain = handle.chains[c];
    for (let k = 0; k < chain.length; k++) {
      const entry = chain[k];
      const node = entry.node;

      if (k === 0) {
        node.position.copy(entry.restPos);
        node.quaternion.copy(entry.restQuat);
      } else {
        const parentNode = chain[k - 1].node;
        _fkVec.copy(entry.parentLocalOffset).applyQuaternion(parentNode.quaternion);
        node.position.copy(parentNode.position).add(_fkVec);
        node.quaternion.copy(parentNode.quaternion).multiply(entry.parentRelQuat);
      }

      const { x, y, z } = entry.resting;
      _fkAngles.set(x * flexScale + (entry.segmentIdx === 1 ? lift[entry.fingerIdx] : 0), y, z);
      if (dealing) {
        const grip = entry.fingerIdx === 0 ? dealing.thumb : dealing.fingers;
        _fkAngles
          .multiplyScalar(1 - grip.x - grip.y - grip.z)
          .addScaledVector(entry.dealing[0], grip.x)
          .addScaledVector(entry.dealing[1], grip.y)
          .addScaledVector(entry.dealing[2], grip.z);
      }
      node.quaternion
        .multiply(_fkTurn.setFromAxisAngle(_fkAxisY, _fkAngles.y * handle.splaySign))
        .multiply(_fkTurn.setFromAxisAngle(_fkAxisX, _fkAngles.x))
        .multiply(_fkTurn.setFromAxisAngle(_fkAxisZ, _fkAngles.z * handle.splaySign));
    }
  }
}

function createEyeHaloTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 30);
    g.addColorStop(0, 'rgba(255, 255, 255, 1)');
    g.addColorStop(0.10, 'rgba(255, 250, 240, 0.95)');
    g.addColorStop(0.22, 'rgba(255, 236, 214, 0.30)');
    g.addColorStop(1, 'rgba(255, 226, 200, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createIntentTagTexture(
  topLine: string,
  subLine: string,
  isDanger: boolean,
  canvasWidth = 420,
): THREE.CanvasTexture {
  const W = canvasWidth;
  const H = 116;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = isDanger ? '#380E0F' : '#191410';
    ctx.fillRect(0, 0, W, H);

    ctx.strokeStyle = isDanger ? '#B8332A' : '#967A50';
    ctx.lineWidth = 5;
    ctx.strokeRect(4, 4, W - 8, H - 8);
    ctx.strokeStyle = 'rgba(198, 174, 134, 0.42)';
    ctx.lineWidth = 1.8;
    ctx.strokeRect(12, 12, W - 24, H - 24);

    const maxTextWidth = W - 40;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = isDanger ? '#F6B8AE' : '#EFE7D6';
    ctx.font = 'bold 31px "Songti SC", "STSong", "Kaiti SC", "Times New Roman", serif';
    ctx.fillText(topLine, W / 2, 42, maxTextWidth);

    ctx.fillStyle = '#D1BE9B';
    ctx.font = 'bold 25px "Times New Roman", "Kaiti SC", serif';
    ctx.fillText(subLine, W / 2, 84, maxTextWidth);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

interface PreviewWaveCard {
  cardId: CardId;
  name: { zh: string; en: string };
  hp: number;
  tauntBoss: boolean;
  roleBadge?: { zh: string; en: string };
  nextSubturn: number;
  yearLabel: string;
}

interface PreviewWingLayout {
  position: [number, number, number];
  rotation: [number, number, number];
  cardScale: number;
  cardStep: number;
  plaqueSize: [number, number];
  plaqueY: number;
}

interface PreviewWaveLayout {
  rightCount: number;
  leftCount: number;
  right: PreviewWingLayout;
  left: PreviewWingLayout | null;
}

/**
 * Computes clean, non-overlapping 3D placement for 0..N next-turn enemy preview cards:
 * - 0-1 cards: classic single hero spot on the Boss's right.
 * - 2 cards: clean horizontal pair on the Boss's right (clear of Boss shoulder X<=1.9 & Banker Lamp X>=4.94).
 * - 3+ cards: splits symmetrically across Right (ceil(n/2)) & Left (floor(n/2)) flanking the Boss,
 *   elevated cleanly above & clear of the CT statue at [-4.44, 0.44..1.8, -2.06].
 */
function computePreviewWaveLayout(totalCount: number): PreviewWaveLayout {
  if (totalCount <= 1) {
    return {
      rightCount: totalCount,
      leftCount: 0,
      right: {
        position: [
          ANCHOR_POSITIONS.enemyPreviewCard[0],
          ANCHOR_POSITIONS.enemyPreviewCard[1],
          ANCHOR_POSITIONS.enemyPreviewCard[2],
        ],
        rotation: [-0.2, -0.26, 0.03],
        cardScale: 0.92,
        cardStep: 0,
        plaqueSize: [1.46, 0.41],
        plaqueY: 1.08,
      },
      left: null,
    };
  }

  if (totalCount === 2) {
    const cardScale = 0.8;
    const plaqueH = 0.4;
    return {
      rightCount: 2,
      leftCount: 0,
      right: {
        position: [3.58, 2.42, -3.42],
        rotation: [-0.19, -0.22, 0],
        cardScale,
        cardStep: 1.1,
        plaqueSize: [1.8, plaqueH],
        plaqueY: 0.92 * cardScale + plaqueH * 0.5 + 0.055,
      },
      left: null,
    };
  }

  if (totalCount === 3) {
    const cardScale = 0.78;
    const rightPlaqueH = 0.4;
    const leftPlaqueH = 0.37;
    return {
      rightCount: 2,
      leftCount: 1,
      right: {
        position: [3.58, 2.44, -3.45],
        rotation: [-0.19, -0.22, 0],
        cardScale,
        cardStep: 1.08,
        plaqueSize: [1.78, rightPlaqueH],
        plaqueY: 0.92 * cardScale + rightPlaqueH * 0.5 + 0.055,
      },
      left: {
        position: [-3.52, 2.46, -3.45],
        rotation: [-0.19, 0.24, 0],
        cardScale,
        cardStep: 0,
        plaqueSize: [1.16, leftPlaqueH],
        plaqueY: 0.92 * cardScale + leftPlaqueH * 0.5 + 0.055,
      },
    };
  }

  const rightCount = Math.ceil(totalCount / 2);
  const leftCount = Math.floor(totalCount / 2);
  const maxSide = Math.max(rightCount, leftCount);
  const cardScale =
    maxSide <= 2 ? 0.74 : Math.max(0.56, Math.min(0.7, 2.18 / (maxSide * 1.38)));
  const cardStep = cardScale * 1.36;
  const rightPlaqueH = 0.4;
  const leftPlaqueH = 0.37;

  return {
    rightCount,
    leftCount,
    right: {
      position: [3.56, 2.46, -3.48],
      rotation: [-0.19, -0.22, 0],
      cardScale,
      cardStep,
      plaqueSize: [1.78, rightPlaqueH],
      plaqueY: 0.92 * cardScale + rightPlaqueH * 0.5 + 0.055,
    },
    left: {
      position: [-3.58, 2.54, -3.48],
      rotation: [-0.19, 0.24, 0],
      cardScale,
      cardStep,
      plaqueSize: [leftCount <= 1 ? 1.16 : 1.42, leftPlaqueH],
      plaqueY: 0.92 * cardScale + leftPlaqueH * 0.5 + 0.055,
    },
  };
}

export const BlackMistBoss: React.FC<BlackMistBossProps> = ({
  bossPower,
  lang,
  canTarget,
  shattered,
  outcome = 'ongoing',
  reducedMotion = false,
  lampOn = true,
  practice,
  enemyNextAction,
  hidePreviewCard = false,
  attackNonce,
  curseNonce,
  damageNonce,
  loomNonce = 0,
  enemyMinions,
  handSlam = null,
  handSlamWave = null,
  curseFling = null,
  onTargetBoss,
  onInspectBoardCard,
  onInspectWave,
}) => {
  const isShattered = shattered ?? bossPower <= 0;
  // Contained: he concedes with a nod. Shattered (P = 0): he comes apart instead.
  const isVictory = !isShattered && (outcome === 'clean_victory' || outcome === 'pyrrhic_victory');
  const { nodes } = useGLTF('./assets/models/enemy_banker.glb') as unknown as { nodes: Record<string, THREE.Mesh> };
  const lightMaps = usePictures(BANKER_LIGHT_URLS);
  const gloveMaps = usePictures(BANKER_GLOVE_URLS);
  const rightHandGltf = useGLTF('./assets/models/banker_hand_right.glb');
  const leftHandGltf = useGLTF('./assets/models/banker_hand_left.glb');
  const armGltf = useGLTF('./assets/models/banker_arm.glb');
  const cardModel = useGLTF('./assets/models/card_entity_3d.glb') as unknown as {
    nodes: Record<string, THREE.Mesh>;
    materials: Record<string, THREE.Material>;
  };
  const armMaps = usePictures(BANKER_ARM_URLS);

  const bankerMaterial = useMemo(() => createBankerMaterial(lightMaps), [lightMaps]);
  const gloveMaterial = useMemo(() => createBankerGlove(gloveMaps), [gloveMaps]);
  const coatMaterial = useMemo(() => createBankerCoat(bankerMaterial), [bankerMaterial]);
  const sleeveMaterials = useMemo(() => createBankerSleeves(armMaps, bankerMaterial), [armMaps, bankerMaterial]);
  const eyeAssets = useMemo(() => {
    const glow = createEyeHaloTexture();
    return {
      glow,
      geometry: new THREE.SphereGeometry(EYE_RADIUS, 14, 10),
      eye: createBankerEye(),
      halo: createBankerHalo(glow),
      lens: createBankerLens(),
    };
  }, []);
  useMemo(() => nodes.banker_lenses.geometry.computeVertexNormals(), [nodes]);
  const smoke = useMemo(() => {
    return {
      material: createBankerSmoke(),
      // Between the lapels and up past the jaw, on either side of the face
      collar: buildSmoke(22, 224737, (rng) => {
        const side = rng() * 2 - 1;
        return [side * 0.15, 0.98 + rng() * 0.20, 0.04 + rng() * 0.10, side * (0.04 + rng() * 0.11), 0.16 + rng() * 0.26, -0.05 * rng(), 0.14 + rng() * 0.14];
      }),
      // Off the crown and from under the brim
      hat: buildSmoke(12, 104729, (rng) => {
        const side = rng() > 0.5 ? 1 : -1;
        return [side * (0.13 + rng() * 0.13), 1.36 + rng() * 0.24, -0.08 - rng() * 0.11, side * (0.04 + rng() * 0.12), 0.12 + rng() * 0.22, -0.05, 0.15 + rng() * 0.15];
      }),
    };
  }, []);

  // Anatomical pairing across the table: viewer-left (`leftHandRef`) is the Boss's RIGHT hand; viewer-right is Boss's LEFT hand
  const screenLeftHandRig = useMemo(
    () => prepareRiggedHand(rightHandGltf.scene, true, gloveMaterial),
    [rightHandGltf.scene, gloveMaterial],
  );
  const screenRightHandRig = useMemo(
    () => prepareRiggedHand(leftHandGltf.scene, false, gloveMaterial),
    [leftHandGltf.scene, gloveMaterial],
  );
  const arms = useMemo(() => {
    const coat = new THREE.Object3D();
    coat.position.set(...COAT_REST);
    coat.scale.set(...COAT_LOCAL_SCALE);
    const restingHand = (at: [number, number, number], turn: typeof LEFT_HAND_REST_ROT) => {
      const hand = new THREE.Object3D();
      hand.position.set(...at);
      hand.rotation.set(...turn);
      hand.scale.setScalar(HAND_LOCAL_SCALE);
      return hand;
    };
    const right = prepareBankerArm(armGltf.scene, screenLeftHandRig.scene, true, SCREEN_LEFT_HAND_ORIENT, sleeveMaterials[0]);
    const left = prepareBankerArm(armGltf.scene, screenRightHandRig.scene, false, SCREEN_RIGHT_HAND_ORIENT, sleeveMaterials[1]);
    return [
      settleBankerArm(right, coat, COAT_MODEL_SCALE, restingHand(LEFT_HAND_REST, LEFT_HAND_REST_ROT)),
      settleBankerArm(left, coat, COAT_MODEL_SCALE, restingHand(RIGHT_HAND_REST, RIGHT_HAND_REST_ROT)),
    ];
  }, [armGltf.scene, screenLeftHandRig, screenRightHandRig, sleeveMaterials]);

  const rootRef = useRef<THREE.Group>(null);
  const dealtCardRefs = useRef<Array<THREE.Group | null>>([]);
  /** The faces of the cards he turns over: the same material as that of a card on the table, blank until one is dealt */
  const dealtFaces = useMemo(() => {
    const blank = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    blank.needsUpdate = true;
    const materials = Array.from({ length: MAX_DEALT_CARDS }, () => {
      const face = (cardModel.materials.mat_card_front_face as THREE.MeshStandardMaterial).clone();
      face.map = blank;
      face.roughness = 0.48;
      face.metalness = 0.04;
      face.envMapIntensity = 0.48;
      return face;
    });
    return { blank, materials };
  }, [cardModel]);
  const curseCardRef = useRef<THREE.Mesh>(null);
  const curseCardMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const previewGroupRef = useRef<THREE.Group>(null);
  const leftPreviewGroupRef = useRef<THREE.Group>(null);
  const previewBaseYRef = useRef({
    right: ANCHOR_POSITIONS.enemyPreviewCard[1],
    left: 2.46,
  });
  const [hoveredPreviewKey, setHoveredPreviewKey] = useState<string | null>(null);
  const hoveredPreviewKeyRef = useRef<string | null>(null);
  const ringRef = useRef<THREE.Mesh>(null);

  const [hoveredBoss, setHoveredBoss] = useState(false);
  const hoveredBossRef = useRef(false);

  useEffect(() => {
    if (!canTarget && hoveredBossRef.current) {
      hoveredBossRef.current = false;
      setHoveredBoss(false);
      document.body.style.cursor = 'auto';
    }
  }, [canTarget]);

  const headRef = useRef<THREE.Group>(null);
  const faceRef = useRef<THREE.Group>(null);
  const hatRef = useRef<THREE.Mesh>(null);
  const coatRef = useRef<THREE.Group>(null);
  const eyeRefs = useRef<Array<THREE.Mesh | null>>([]);
  const leftHandRef = useRef<THREE.Group>(null);
  const rightHandRef = useRef<THREE.Group>(null);
  const leftRestPos = useRef(new THREE.Vector3(...LEFT_HAND_REST));
  const rightRestPos = useRef(new THREE.Vector3(...RIGHT_HAND_REST));

  const attackTimer = useRef(0);
  const curseTimer = useRef(0);
  const damageTimer = useRef(0);
  const loomTimer = useRef(0);
  const shatterProgressRef = useRef(!isVictory && isShattered ? 1 : 0);
  const victoryNodTimerRef = useRef(0);
  const victoryNodTriggeredRef = useRef(isVictory);
  const defeatBlendRef = useRef(outcome === 'defeat' ? 1 : 0);
  const shatterShardsRef = useRef<THREE.InstancedMesh>(null);
  const shardDummy = useMemo(() => new THREE.Object3D(), []);
  const shardSeeds = useMemo(() => {
    const rng = deterministicRand(90731);
    return Array.from({ length: 34 }, () => {
      const x = (rng() - 0.5) * 1.5;
      const y = (rng() - 0.62) * 1.9;
      return {
        x,
        y,
        vx: x * 1.5 + (rng() - 0.5) * 1.6,
        vy: 0.5 + rng() * 2.1,
        vz: 0.9 + rng() * 2.6,
        rx: (rng() - 0.5) * 9,
        ry: (rng() - 0.5) * 9,
        rz: (rng() - 0.5) * 9,
        scale: 0.10 + rng() * rng() * 0.26,
      };
    });
  }, []);
  const shardAssets = useMemo(() => {
    // Walnut splits along the grain: long, flat and sharp
    const geo = new THREE.OctahedronGeometry(1, 0);
    geo.scale(0.34, 1.35, 0.16);
    const mat = new THREE.MeshStandardMaterial({
      color: '#6b4022',
      emissive: '#1c0d05',
      emissiveIntensity: 0.6,
      roughness: 0.7,
      metalness: 0,
      transparent: true,
      opacity: 1,
    });
    return { geo, mat };
  }, []);

  const dealRef = useRef(createBankerDeal());
  const enemyMinionsRef = useRef(enemyMinions);
  enemyMinionsRef.current = enemyMinions;
  const liesOnTable = useCallback(
    (instanceId: string) => enemyMinionsRef.current?.some((minion) => minion.instanceId === instanceId) ?? false,
    [],
  );
  const idleRef = useRef(createBankerIdle());
  const lookYawRef = useRef(0);

  const flingAnimRef = useRef({
    active: false,
    elapsed: 0,
    duration: 0.68,
    startWorldRel: new THREE.Vector3(-2.1, 2.4, 2.5),
    targetWorldRel: new THREE.Vector3(0, 7.0, 11.5),
  });

  const lampLevelRef = useRef(1);

  const cardPlaneGeom = useMemo(() => {
    const g = new THREE.PlaneGeometry(1.1, 1.65);
    const uv = g.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) {
      uv.setY(i, 1 - uv.getY(i));
    }
    uv.needsUpdate = true;
    return g;
  }, []);

  useEffect(() => {
    return () => {
      cardPlaneGeom.dispose();
      dealtFaces.blank.dispose();
      for (const face of dealtFaces.materials) face.dispose();
      gloveMaterial.dispose();
      bankerMaterial.dispose();
      coatMaterial.dispose();
      for (const material of sleeveMaterials) material.dispose();
      shardAssets.geo.dispose();
      shardAssets.mat.dispose();
      for (const part of Object.values(eyeAssets)) part.dispose();
      for (const part of Object.values(smoke)) part.dispose();
    };
  }, [cardPlaneGeom, dealtFaces, gloveMaterial, bankerMaterial, coatMaterial, sleeveMaterials, shardAssets, eyeAssets, smoke]);

  const previewWave = useMemo<PreviewWaveCard[]>(() => {
    if (!enemyNextAction) return [];
    const wave = enemyNextAction.nextEnemyWave ?? [];
    if (wave.length > 0) {
      return wave.map((item) => ({
        cardId: item.cardId,
        name: item.name,
        hp: item.hp,
        tauntBoss: item.tauntBoss,
        roleBadge: item.roleBadge,
        nextSubturn: item.nextSubturn,
        yearLabel: item.yearLabel,
      }));
    }
    const up = enemyNextAction.upcomingDropCard;
    if (up) {
      return [
        {
          cardId: up.cardId,
          name: up.name,
          hp: up.hp,
          tauntBoss: up.tauntBoss,
          nextSubturn: up.nextSubturn,
          yearLabel: up.yearLabel,
        },
      ];
    }
    return [];
  }, [enemyNextAction]);

  const previewLayout = useMemo(
    () => computePreviewWaveLayout(previewWave.length),
    [previewWave.length],
  );
  const rightPreviewItems = useMemo(
    () => previewWave.slice(0, previewLayout.rightCount),
    [previewWave, previewLayout.rightCount],
  );
  const leftPreviewItems = useMemo(
    () => previewWave.slice(previewLayout.rightCount),
    [previewWave, previewLayout.rightCount],
  );

  previewBaseYRef.current.right = previewLayout.right.position[1];
  previewBaseYRef.current.left = previewLayout.left?.position[1] ?? 2.46;

  useEffect(() => {
    if ((isShattered || hidePreviewCard) && hoveredPreviewKeyRef.current !== null) {
      hoveredPreviewKeyRef.current = null;
      setHoveredPreviewKey(null);
      onInspectBoardCard?.(null, null);
      document.body.style.cursor = 'auto';
    }
  }, [isShattered, hidePreviewCard, onInspectBoardCard]);

  const previewWaveSignature = useMemo(
    () => previewWave.map((item) => `${item.cardId}:${item.hp}`).join('|'),
    [previewWave],
  );

  useEffect(() => {
    if (hoveredPreviewKeyRef.current !== null) {
      hoveredPreviewKeyRef.current = null;
      setHoveredPreviewKey(null);
      onInspectBoardCard?.(null, null);
      document.body.style.cursor = 'auto';
    }
  }, [previewWaveSignature, onInspectBoardCard]);

  useEffect(() => {
    return () => {
      if (hoveredPreviewKeyRef.current !== null) {
        hoveredPreviewKeyRef.current = null;
        document.body.style.cursor = 'auto';
      }
    };
  }, []);

  const intentTagTex = useMemo(() => {
    if (!enemyNextAction) return null;
    if (previewWave.length > 0) {
      const lead = previewWave[0];
      const up = enemyNextAction.upcomingDropCard;
      const waveCount = previewWave.length;
      const surge = up?.bossPowerSurge ?? 0;
      const anyTaunt = previewWave.some((item) => item.tauntBoss);
      if (practice && waveCount === 1) {
        return createIntentTagTexture(
          lang === 'en' ? 'OPPONENT' : '对手将出',
          lang === 'en' ? lead.name.en : lead.name.zh,
          false,
          420,
        );
      }
      if (waveCount === 1) {
        const top =
          lang === 'en' ? `NEXT: ${lead.yearLabel}` : `下回合新增 · ${lead.yearLabel}`;
        const sub =
          lang === 'en'
            ? `${surge > 0 ? `P +${surge} · ` : ''}HP ${lead.hp}${lead.tauntBoss ? ' · GUARD' : ''}`
            : `${surge > 0 ? `压力+${surge} · ` : ''}耐久 ${lead.hp}${lead.tauntBoss ? ' · 阻挡' : ''}`;
        return createIntentTagTexture(top, sub, lead.tauntBoss, 420);
      }
      const top =
        lang === 'en'
          ? `NEXT WAVE (${waveCount}) · ${lead.yearLabel}`
          : `下回合增援（共${waveCount}张）· ${lead.yearLabel}`;
      const sub =
        lang === 'en'
          ? surge > 0
            ? `Pressure +${surge}${anyTaunt ? ' · Guard' : ''} · T${lead.nextSubturn}`
            : `Turn ${lead.nextSubturn} Reinforcements${anyTaunt ? ' · Guard' : ''}`
          : surge > 0
            ? `危机压力 +${surge}${anyTaunt ? ' · 含嘲讽' : ''}`
            : `第 ${lead.nextSubturn} 回合增援${anyTaunt ? ' · 含嘲讽' : ''}`;
      return createIntentTagTexture(top, sub, anyTaunt || waveCount >= 3, 520);
    }
    const ct = enemyNextAction.crisisThreshold;
    const top = lang === 'en' ? 'LAST TURN · RESOLUTION' : '最后一回合 · 压力判定';
    const sub =
      lang === 'en'
        ? `Pressure ${ct.currentP} / Limit ${ct.maxControlP}`
        : `当前压力 ${ct.currentP} / 红线 ${ct.maxControlP}`;
    return createIntentTagTexture(top, sub, ct.status === 'uncontrolled', 420);
  }, [enemyNextAction, previewWave, lang, practice]);

  const leftIntentTagTex = useMemo(() => {
    if (!enemyNextAction || leftPreviewItems.length === 0) return null;
    const firstLeft = leftPreviewItems[0];
    const leftHasTaunt = leftPreviewItems.some((item) => item.tauntBoss);
    const isDanger = leftHasTaunt || previewWave.length >= 3;
    if (leftPreviewItems.length === 1) {
      const top = lang === 'en' ? 'NEXT WAVE' : '下回合增援';
      const roleLabel = firstLeft.roleBadge
        ? lang === 'en'
          ? firstLeft.roleBadge.en
          : firstLeft.roleBadge.zh
        : firstLeft.tauntBoss
          ? lang === 'en'
            ? 'GUARD'
            : '嘲讽'
          : '';
      const sub =
        lang === 'en'
          ? `${roleLabel ? `${roleLabel} · ` : ''}HP ${firstLeft.hp}`
          : `${roleLabel ? `${roleLabel} · ` : ''}耐久 ${firstLeft.hp}`;
      return createIntentTagTexture(top, sub, isDanger, 360);
    }
    const top =
      lang === 'en'
        ? `NEXT WAVE · +${leftPreviewItems.length}`
        : `下回合增援 · ${leftPreviewItems.length}张`;
    const sub =
      lang === 'en'
        ? `Flank · Turn ${firstLeft.nextSubturn}${leftHasTaunt ? ' · Guard' : ''}`
        : `左侧列 · 第${firstLeft.nextSubturn}回合${leftHasTaunt ? ' · 含嘲讽' : ''}`;
    return createIntentTagTexture(top, sub, isDanger, 440);
  }, [enemyNextAction, leftPreviewItems, previewWave.length, lang]);

  useEffect(() => {
    return () => {
      intentTagTex?.dispose();
    };
  }, [intentTagTex]);

  useEffect(() => {
    return () => {
      leftIntentTagTex?.dispose();
    };
  }, [leftIntentTagTex]);

  const finalReckoningTex = useMemo(() => {
    if (!enemyNextAction || previewWave.length > 0) return null;
    return getOrCreateFinalReckoningTexture(
      enemyNextAction.crisisThreshold,
      enemyNextAction.bossAttack,
      lang,
    );
  }, [enemyNextAction, previewWave.length, lang]);

  useEffect(() => {
    if (attackNonce > 0) attackTimer.current = 0.85;
  }, [attackNonce]);

  useEffect(() => {
    if (curseNonce > 0) curseTimer.current = 0.9;
  }, [curseNonce]);

  useEffect(() => {
    if (damageNonce > 0) damageTimer.current = 0.48;
  }, [damageNonce]);

  useEffect(() => {
    if (loomNonce > 0) loomTimer.current = 0.72;
  }, [loomNonce]);

  useEffect(() => {
    const cards: readonly BossHandSlamWaveItem[] =
      handSlamWave && handSlamWave.nonce > 0
        ? handSlamWave.items
        : handSlam && handSlam.nonce > 0
          ? [{ ...handSlam, delayMs: 0, openMs: handSlam.durationMs ?? 900, turnMs: handSlam.durationMs ?? 900 }]
          : [];
    // With reduced motion the cards simply lie there when their time has come
    if (cards.length === 0 || reducedMotion) {
      stopDeal(dealRef.current);
      return;
    }
    startDeal(
      dealRef.current,
      cards.slice(0, MAX_DEALT_CARDS).map(({ cardId, instanceId, minion, slotIndex, targetPos, delayMs, openMs, turnMs }, i) => {
        // Painted now, so that it is there when he turns the card, and the card on the table uses the same picture
        dealtFaces.materials[i].map = getOrCreateCardTexture({
          cardId,
          practiceFace: practice?.faces[cardId],
          lang,
          hp: minion?.hp,
          baseMaxHp: minion?.baseMaxHp,
          minion,
        });
        return {
          slotIndex,
          instanceId,
          target: targetPos,
          thrown: delayMs / 1000,
          open: openMs / 1000,
          turnSec: turnMs / 1000,
        };
      }),
    );
    // Only a new wave starts a deal; the language may change in the middle of one
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handSlamWave, handSlam, reducedMotion]);

  useEffect(() => () => stopDeal(dealRef.current), []);

  useEffect(() => {
    if (!curseFling || curseFling.nonce === 0) {
      flingAnimRef.current.active = false;
      if (curseCardRef.current) curseCardRef.current.visible = false;
      return;
    }
    const rootPos = ANCHOR_POSITIONS.shadowEnemyRoot;
    flingAnimRef.current = {
      active: true,
      elapsed: 0,
      duration: Math.max(0.4, (curseFling.durationMs ?? 680) / 1000),
      startWorldRel: new THREE.Vector3(
        leftRestPos.current.x * BOSS_V34_SCALE + 0.14,
        leftRestPos.current.y * BOSS_V34_SCALE + 0.1,
        leftRestPos.current.z * BOSS_V34_SCALE + 0.78,
      ),
      targetWorldRel: new THREE.Vector3(
        curseFling.targetPos[0] - rootPos[0],
        curseFling.targetPos[1] - rootPos[1],
        curseFling.targetPos[2] - rootPos[2],
      ),
    };
    if (curseCardMatRef.current) {
      curseCardMatRef.current.map = getOrCreateCardTexture({
        cardId: curseFling.cardId,
        practiceFace: practice?.faces[curseFling.cardId],
        lang,
      });
      curseCardMatRef.current.needsUpdate = true;
    }
  }, [curseFling, lang, practice]);

  useFrame(({ clock, camera, gl }, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const t = clock.elapsedTime;
    const rootY = ANCHOR_POSITIONS.shadowEnemyRoot[1];

    if (attackTimer.current > 0) attackTimer.current = Math.max(0, attackTimer.current - dt);
    if (curseTimer.current > 0) curseTimer.current = Math.max(0, curseTimer.current - dt);
    if (damageTimer.current > 0) damageTimer.current = Math.max(0, damageTimer.current - dt);
    if (loomTimer.current > 0) loomTimer.current = Math.max(0, loomTimer.current - dt);

    if (isVictory) {
      if (!victoryNodTriggeredRef.current) {
        victoryNodTriggeredRef.current = true;
        victoryNodTimerRef.current = 0;
      }
      victoryNodTimerRef.current = reducedMotion
        ? 2.2
        : Math.min(2.2, victoryNodTimerRef.current + dt);
      shatterProgressRef.current = 0;
    } else {
      victoryNodTriggeredRef.current = false;
      victoryNodTimerRef.current = 0;
      if (isShattered) {
        shatterProgressRef.current = reducedMotion
          ? 1
          : Math.min(1, shatterProgressRef.current + dt / SHATTER_SEC);
      } else if (shatterProgressRef.current > 0) {
        shatterProgressRef.current = 0;
      }
    }

    defeatBlendRef.current = THREE.MathUtils.lerp(
      defeatBlendRef.current,
      outcome === 'defeat' ? 1 : 0,
      1 - Math.exp(-(reducedMotion ? 40 : 4.5) * dt),
    );
    const defeatBlend = defeatBlendRef.current;

    // Dignified double acknowledging nod when player wins
    let nodPitch = 0;
    let nodLeanZ = 0;
    let coatBow = 0;
    if (isVictory) {
      if (reducedMotion) {
        nodPitch = 0.085;
        nodLeanZ = 0.025;
        coatBow = 0.035;
      } else {
        const nt = victoryNodTimerRef.current;
        const nod1 = nt < 0.95 ? Math.sin((nt / 0.95) * Math.PI) * 0.22 : 0;
        const nod2 = nt >= 0.85 && nt < 1.85 ? Math.sin(((nt - 0.85) / 1.0) * Math.PI) * 0.14 : 0;
        const settle = THREE.MathUtils.smoothstep(nt, 0.2, 1.9) * 0.065;
        nodPitch = nod1 + nod2 + settle;
        nodLeanZ = (nod1 + nod2) * 0.12 + settle * 0.35;
        coatBow = (nod1 + nod2) * 0.28 + settle * 0.45;
      }
    }
    const shProg = shatterProgressRef.current;
    const shRetreat = shProg > SHATTER_BREAK ? Math.pow((shProg - SHATTER_BREAK) / (1 - SHATTER_BREAK), 1.6) : 0;
    const shTremor = shProg > 0 && shProg < 0.36 ? Math.sin(t * 92) * (1 - shProg / 0.36) * 0.055 : 0;

    const attackWave = attackTimer.current > 0 ? Math.sin((attackTimer.current / 0.85) * Math.PI) : 0;
    const curseWave = curseTimer.current > 0 ? Math.sin((curseTimer.current / 0.9) * Math.PI) : 0;
    const dmgWave = damageTimer.current > 0 ? Math.sin((damageTimer.current / 0.48) * Math.PI) : 0;
    const loomWave = loomTimer.current > 0 ? Math.sin((loomTimer.current / 0.72) * Math.PI) : 0;
    const deal = dealRef.current;
    // The sequencer runs on timers, so a slow frame must not hold the hands back
    advanceDeal(deal, Math.min(rawDelta, 0.25));
    const dealLean = deal.lean;
    const lookX = dealingLookX(deal);
    lookYawRef.current = THREE.MathUtils.damp(
      lookYawRef.current,
      lookX === null ? 0 : THREE.MathUtils.clamp((lookX - ANCHOR_POSITIONS.shadowEnemyRoot[0]) * 0.062, -0.22, 0.22),
      lookX === null ? 4 : 8,
      dt,
    );
    const slamLookYaw = lookYawRef.current;

    // The mask flies apart when P hits 0
    if (shatterShardsRef.current) {
      if (shProg > SHATTER_BREAK && shProg < 0.98 && !reducedMotion) {
        shatterShardsRef.current.visible = true;
        shardAssets.mat.opacity = 1 - THREE.MathUtils.smoothstep(shProg, 0.7, 0.98);
        const burstT = (shProg - SHATTER_BREAK) * SHATTER_SEC;
        const originY = HEAD_REST[1] * BOSS_V34_SCALE;
        for (let i = 0; i < shardSeeds.length; i++) {
          const s = shardSeeds[i];
          shardDummy.position.set(
            s.x + s.vx * burstT,
            originY + s.y + s.vy * burstT - 3.4 * burstT * burstT,
            0.85 + s.vz * burstT,
          );
          shardDummy.rotation.set(s.rx * burstT, s.ry * burstT, s.rz * burstT);
          shardDummy.scale.setScalar(s.scale);
          shardDummy.updateMatrix();
          shatterShardsRef.current.setMatrixAt(i, shardDummy.matrix);
        }
        shatterShardsRef.current.instanceMatrix.needsUpdate = true;
      } else {
        shatterShardsRef.current.visible = false;
      }
    }

    // Subdued colossal breathing + leaning in to turn a card + Mask-shatter retreat
    const bobLocal = Math.sin(t * 0.95) * 0.007 * (1 - shRetreat);
    const tiltZ = Math.sin(t * 0.62) * 0.013 * (1 - shRetreat);
    const leanZ =
      attackWave * 0.09 +
      loomWave * 0.065 +
      dealLean * 0.055 -
      dmgWave * 0.03 -
      shRetreat * 0.78 +
      nodLeanZ;
    const recoilX = Math.sin(t * 54) * dmgWave * 0.025 + shTremor;

    if (headRef.current) {
      headRef.current.position.set(
        HEAD_REST[0] + recoilX,
        HEAD_REST[1] + bobLocal + attackWave * 0.012 + loomWave * 0.01 - shRetreat * 0.58,
        HEAD_REST[2] + leanZ,
      );
      headRef.current.rotation.set(
        0.045 +
          attackWave * 0.11 +
          loomWave * 0.065 +
          dealLean * 0.075 -
          curseWave * 0.05 -
          shRetreat * 0.42 +
          nodPitch +
          defeatBlend * 0.15,
        Math.sin(t * 0.42) * 0.028 * (1 - shRetreat) * (1 - defeatBlend * 0.8) + slamLookYaw,
        tiltZ + curseWave * 0.045 + shRetreat * 0.22,
      );
    }
    if (faceRef.current) faceRef.current.visible = shProg <= SHATTER_BREAK;
    if (hatRef.current) {
      // Nothing left to sit on
      hatRef.current.position.set(
        HAT_LOCAL_OFFSET[0],
        HAT_LOCAL_OFFSET[1] - 0.30 * shRetreat,
        HAT_LOCAL_OFFSET[2] + 0.05 * shRetreat,
      );
      hatRef.current.rotation.set(0.95 * shRetreat, 0, -0.35 * shRetreat);
    }
    if (coatRef.current) {
      coatRef.current.position.set(
        COAT_REST[0] + recoilX * 0.5,
        COAT_REST[1] + bobLocal * 0.5 - shRetreat * 0.52,
        COAT_REST[2] + leanZ * 0.6,
      );
      coatRef.current.rotation.set(
        attackWave * 0.06 + loomWave * 0.04 + dealLean * 0.045 - shRetreat * 0.24 + coatBow,
        slamLookYaw * 0.45 + deal.turn,
        tiltZ * 0.4,
      );
      coatRef.current.scale.set(
        COAT_LOCAL_SCALE[0],
        COAT_LOCAL_SCALE[1] * (1 - 0.3 * shRetreat),
        COAT_LOCAL_SCALE[2],
      );
    }

    const leftHand = leftHandRef.current;
    const rightHand = rightHandRef.current;

    // Below zero they clench: that is what a hit does to them
    const leftOpenFactor = Math.max(attackWave * 0.35, curseWave * 0.8, shRetreat * 0.85) - dmgWave * 0.16;
    const rightOpenFactor = Math.max(attackWave * 0.35, shRetreat * 0.85) - dmgWave * 0.3;

    // The hands lie on the table: they only shift a little, and never hover
    const setHandIdle = (hand: THREE.Object3D | null, rest: THREE.Vector3, turn: typeof LEFT_HAND_REST_ROT, side: -1 | 1) => {
      if (!hand) return;
      const curse = side < 0 ? curseWave : 0;
      const shift = Math.sin(t * 0.31 + side) * (1 - shRetreat);
      hand.position.set(
        rest.x + shift * 0.0022,
        rest.y + attackWave * 0.05 + curse * 0.07 + dmgWave * 0.012 - shRetreat * 0.14,
        rest.z + attackWave * 0.08 + curse * 0.1 - shRetreat * 0.46,
      );
      hand.rotation.set(
        turn[0] - attackWave * 0.12 - curse * 0.16 - dmgWave * 0.1 + shRetreat * 0.25,
        turn[1] + shift * 0.012,
        // Turned palm down again when he throws something
        turn[2] * (1 - curse * 0.8) + shift * 0.01,
      );
    };

    setHandIdle(leftHand, leftRestPos.current, LEFT_HAND_REST_ROT, -1);
    setHandIdle(rightHand, rightRestPos.current, RIGHT_HAND_REST_ROT, 1);
    const leftDealing = leftHand && poseDealingHand(deal, true, leftHand, arms[0], BOSS_V34_SCALE, dt);
    const rightDealing = rightHand && poseDealingHand(deal, false, rightHand, arms[1], BOSS_V34_SCALE, dt);
    for (let i = 0; i < MAX_DEALT_CARDS; i++) {
      const card = dealtCardRefs.current[i];
      if (card) card.visible = poseDealtCard(deal, i, card, liesOnTable);
    }

    // Apply zero-allocation live FK finger posing & subtle tabletop poise animation to both sculpted hands
    const idle = idleRef.current;
    const calm =
      !reducedMotion && outcome === 'ongoing' && cardDealer.owner === null && deal.cards.length === 0 &&
      deal.hands.right.back >= 1 && shProg === 0 && attackWave + curseWave + dmgWave + loomWave === 0;
    advanceBankerIdle(idle, reducedMotion ? 0 : t, dt, calm, tapFinger);
    applyRiggedHandPose(screenLeftHandRig, leftOpenFactor, idle.closed, leftDealing);
    applyRiggedHandPose(screenRightHandRig, rightOpenFactor, idle.open, rightDealing);
    if (coatRef.current && leftHand && rightHand) {
      const coat = coatRef.current;
      const { uJoint, uSwing } = coatMaterial.uniforms;
      arms.forEach((arm, i) => {
        const hand = i === 0 ? leftHand : rightHand;
        const resting = i === 0 ? LEFT_HAND_REST_ROT : RIGHT_HAND_REST_ROT;
        const pose = i === 0 ? leftDealing : rightDealing;
        if (pose) _elbow.copy(pose.elbow).sub(_root).divideScalar(BOSS_V34_SCALE);
        poseBankerArm(arm, coat, COAT_MODEL_SCALE, hand, hand.rotation.z - resting[2], pose ? _elbow : undefined);
        swingCape(arm, coat, COAT_MODEL_SCALE, uJoint.value[i], uSwing.value[i]);
      });
    }

    const fling = flingAnimRef.current;
    if (curseCardRef.current) {
      if (fling.active) {
        fling.elapsed += dt;
        const u = Math.min(1, fling.elapsed / fling.duration);
        const ease = u * u * (3 - 2 * u);
        curseCardRef.current.visible = true;
        curseCardRef.current.position.lerpVectors(fling.startWorldRel, fling.targetWorldRel, ease);
        curseCardRef.current.position.y += Math.sin(u * Math.PI) * 2.1;
        curseCardRef.current.rotation.set(-0.6 + u * 2.4, u * Math.PI * 2, 0.3);
        if (u >= 1) {
          fling.active = false;
          curseCardRef.current.visible = false;
        }
      } else {
        curseCardRef.current.visible = false;
      }
    }

    const previewBob = reducedMotion ? 0 : Math.sin(t * 1.9) * 0.045;
    if (previewGroupRef.current) {
      previewGroupRef.current.position.y = previewBaseYRef.current.right + previewBob;
    }
    if (leftPreviewGroupRef.current) {
      leftPreviewGroupRef.current.position.y = previewBaseYRef.current.left + previewBob;
    }

    const uncontrolled = enemyNextAction?.crisisThreshold.status === 'uncontrolled';
    // Restless while the crisis is out of control, furious only when he strikes
    const angry = Math.max(attackWave, curseWave);
    const menace = Math.max(angry, uncontrolled ? 0.3 : 0);
    const gone = THREE.MathUtils.smoothstep(shProg, 0.45, 0.97);
    const seen = (1 - gone) * (1 - defeatBlend * 0.62);
    lampLevelRef.current = THREE.MathUtils.damp(lampLevelRef.current, lampOn ? 1 : 0.62, 5, dt);
    const flicker = reducedMotion ? 1 : 0.97 + 0.03 * Math.sin(t * 13.7) * Math.sin(t * 5.1);
    const lit = seen * houseLights.level * lampLevelRef.current * flicker * (1 - angry * 0.30 - dmgWave * 0.35);
    const light = bankerMaterial.uniforms;
    light.uMain.value = BANKER_MIX.main * lit;
    light.uRed.value = (BANKER_MIX.red + menace * 1.5 + loomWave * 0.6 + dmgWave * 0.5) * seen * THREE.MathUtils.lerp(0.45, 1, houseLights.level);
    eyeAssets.lens.uniforms.uLight.value = lit;
    const lookDown = -camera.getWorldDirection(_viewDir).y;
    gloveMaterial.color.setScalar(
      THREE.MathUtils.lerp(BANKER_GLOVE_LIGHT.across, BANKER_GLOVE_LIGHT.above, THREE.MathUtils.smoothstep(lookDown, 0.35, 0.7)) * seen,
    );
    for (const part of [headRef.current, coatRef.current, leftHand, rightHand, arms[0].scene, arms[1].scene]) {
      if (part) part.visible = shProg < 0.97;
    }

    // His eyes: they light the wood around them, blink now and then, and go out like a bad bulb
    const sinceBlink = (t + 1.7 * Math.sin(t * 0.37)) % 5.8;
    const lid = reducedMotion ? 1 : THREE.MathUtils.clamp(Math.abs(sinceBlink - 0.09) / 0.08, 0.04, 1);
    let glow = 0.92 + Math.sin(t * 2.5) * 0.07 + Math.max(menace * 0.55, loomWave * 0.4);
    if (shProg > 0) glow = Math.sin(t * 88) > 0 ? 1.7 : 0.15;
    else if (isVictory) glow *= 0.8;
    glow *= 1 - defeatBlend;
    _eyeColor.lerpColors(EYE_CALM, EYE_ANGRY, THREE.MathUtils.smoothstep(menace, 0.1, 0.8));
    eyeAssets.eye.uniforms.uGlow.value.copy(_eyeColor).multiplyScalar(glow);
    light.uEyes.value.copy(_eyeColor).multiplyScalar(glow * lid * BANKER_MIX.eyes);
    eyeAssets.halo.color.copy(_eyeColor);
    eyeAssets.halo.opacity = Math.min(1, 0.26 * glow * lid);
    eyeRefs.current.forEach((eye, i) => {
      if (!eye) return;
      eye.position.x = EYES[i][0] + THREE.MathUtils.clamp(slamLookYaw * 0.03, -0.004, 0.004);
      eye.scale.set(1, lid, 1);
    });

    const fume = smoke.material.uniforms;
    fume.uTime.value = reducedMotion ? 40 : t + 40;
    fume.uScale.value = gl.domElement.height * 0.5 * camera.projectionMatrix.elements[5] * BOSS_V34_SCALE;
    fume.uDensity.value = THREE.MathUtils.clamp(0.7 + bossPower / 40, 0.7, 1.5) * (1 - gone) * (shProg > 0 ? 1.5 : 1);
    fume.uPulse.value = Math.max(angry * 0.8, loomWave * 0.6, dmgWave * 0.5);

    if (ringRef.current) {
      ringRef.current.rotation.z = t * 0.65;
      const sc = canTarget ? 1.0 + Math.sin(t * 4.8) * 0.06 + (hoveredBoss ? 0.08 : 0) : 0.001;
      ringRef.current.scale.setScalar(sc);
    }
  });

  const previewHighlight =
    enemyNextAction?.crisisThreshold.status === 'uncontrolled' ? 'target_red' : 'target_gold';

  const renderPreviewWaveCard = (
    item: PreviewWaveCard,
    itemKey: string,
    localX: number,
    cardScale: number,
  ) => {
    const isHovered = hoveredPreviewKey === itemKey;
    return (
      <Card3D
        key={itemKey}
        cardId={item.cardId}
        practiceFace={practice?.faces[item.cardId]}
        lang={lang}
        position={[localX, isHovered ? 0.04 : 0, isHovered ? 0.08 : 0]}
        rotation={[0, 0, 0]}
        scale={isHovered ? cardScale * 1.05 : cardScale}
        hp={item.hp}
        baseMaxHp={item.hp}
        highlightMode={isHovered ? 'selected' : previewHighlight}
        onClick={
          onInspectWave &&
          ((e) => {
            e.stopPropagation();
            onInspectWave();
          })
        }
        onPointerOver={(e) => {
          e.stopPropagation();
          if (!onInspectBoardCard) return;
          hoveredPreviewKeyRef.current = itemKey;
          setHoveredPreviewKey(itemKey);
          onInspectBoardCard(item.cardId, null);
          document.body.style.cursor = 'pointer';
        }}
        onPointerOut={() => {
          if (hoveredPreviewKeyRef.current === itemKey) {
            hoveredPreviewKeyRef.current = null;
            setHoveredPreviewKey(null);
            onInspectBoardCard?.(null, null);
            document.body.style.cursor = 'auto';
          }
        }}
      />
    );
  };

  // Position targeting halo cleanly over Enemy HQ [-0.1, 0.14, -2.52] relative to shadowEnemyRoot
  const enemyHqRel: [number, number, number] = [
    ANCHOR_POSITIONS.enemyHq[0] - ANCHOR_POSITIONS.shadowEnemyRoot[0],
    0.14 - ANCHOR_POSITIONS.shadowEnemyRoot[1],
    ANCHOR_POSITIONS.enemyHq[2] - ANCHOR_POSITIONS.shadowEnemyRoot[2],
  ];

  return (
    <group>
      <group ref={rootRef} position={ANCHOR_POSITIONS.shadowEnemyRoot}>
        {/* Single lightweight invisible hitbox covering Boss & Enemy HQ ONLY when targetable */}
        <mesh
          position={[0, 4.55, 1.4]}
          visible={canTarget}
          raycast={canTarget ? DEFAULT_MESH_RAYCAST : NOOP_RAYCAST}
          onClick={(e) => {
            if (!canTarget) return;
            e.stopPropagation();
            onTargetBoss();
          }}
          onPointerOver={(e) => {
            if (!canTarget) return;
            e.stopPropagation();
            hoveredBossRef.current = true;
            setHoveredBoss(true);
            document.body.style.cursor = 'pointer';
          }}
          onPointerOut={() => {
            hoveredBossRef.current = false;
            setHoveredBoss(false);
            document.body.style.cursor = 'auto';
          }}
        >
          <boxGeometry args={[5.0, 5.0, 4.4]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
        </mesh>

        <group scale={BOSS_V34_SCALE}>
          <group ref={coatRef} position={COAT_REST} scale={COAT_LOCAL_SCALE}>
            <mesh geometry={nodes.banker_coat.geometry} material={coatMaterial} raycast={NOOP_RAYCAST} />
          </group>
          <group ref={headRef} position={HEAD_REST} scale={HEAD_LOCAL_SCALE}>
            <mesh
              ref={hatRef}
              position={HAT_LOCAL_OFFSET}
              scale={HAT_LOCAL_SCALE}
              geometry={nodes.banker_hat.geometry}
              material={bankerMaterial}
              raycast={NOOP_RAYCAST}
            />
            <group ref={faceRef}>
              <mesh geometry={nodes.banker_face.geometry} material={bankerMaterial} raycast={NOOP_RAYCAST} />
              {EYES.map((position, idx) => (
                <mesh
                  key={idx}
                  ref={(el) => {
                    eyeRefs.current[idx] = el;
                  }}
                  position={position}
                  geometry={eyeAssets.geometry}
                  material={eyeAssets.eye}
                  raycast={NOOP_RAYCAST}
                >
                  <sprite position={[0, 0, 0.022]} scale={[0.075, 0.075, 1]} material={eyeAssets.halo} raycast={NOOP_RAYCAST} renderOrder={2} />
                </mesh>
              ))}
              <mesh geometry={nodes.banker_lenses.geometry} material={eyeAssets.lens} raycast={NOOP_RAYCAST} renderOrder={1} />
            </group>
          </group>
          {[smoke.collar, smoke.hat].map((geometry, idx) => (
            <points key={idx} geometry={geometry} material={smoke.material} frustumCulled={false} raycast={NOOP_RAYCAST} renderOrder={3} />
          ))}

          {/* Screen-Left Hand (Boss's Anatomical RIGHT Hand) */}
          <group
            ref={leftHandRef}
            position={LEFT_HAND_REST}
            rotation={LEFT_HAND_REST_ROT}
            scale={HAND_LOCAL_SCALE}
          >
            <group rotation={SCREEN_LEFT_HAND_ORIENT}>
              <primitive object={screenLeftHandRig.scene} />
            </group>
          </group>

          {/* Screen-Right Hand (Boss's Anatomical LEFT Hand) */}
          <group
            ref={rightHandRef}
            position={RIGHT_HAND_REST}
            rotation={RIGHT_HAND_REST_ROT}
            scale={HAND_LOCAL_SCALE}
          >
            <group rotation={SCREEN_RIGHT_HAND_ORIENT}>
              <primitive object={screenRightHandRig.scene} />
            </group>
          </group>
          {arms.map((arm) => (
            <primitive key={arm.side} object={arm.scene} />
          ))}
        </group>

        {/* Cards on their way from the machine through his fingers to his places */}
        {dealtFaces.materials.map((face, i) => (
          <group
            key={i}
            ref={(el) => {
              dealtCardRefs.current[i] = el;
            }}
            visible={false}
          >
            {(
              [
                ['back_face', cardModel.materials.mat_card_back],
                ['front_face', face],
                ['edge_trim', cardModel.materials.mat_card_edge],
              ] as const
            ).map(([part, material]) => (
              <mesh
                key={part}
                geometry={cardModel.nodes[part].geometry}
                material={material}
                castShadow={part !== 'edge_trim'}
                receiveShadow
                raycast={NOOP_RAYCAST}
              />
            ))}
          </group>
        ))}

        {/* Active Charred Curse Card Being Flung by Gloved Shadow Hand */}
        <mesh
          ref={curseCardRef}
          geometry={cardPlaneGeom}
          visible={false}
          raycast={NOOP_RAYCAST}
          renderOrder={7}
        >
          <meshStandardMaterial
            ref={curseCardMatRef}
            color="#FFFFFF"
            emissive="#641414"
            emissiveIntensity={0.28}
            roughness={0.55}
            metalness={0.05}
            side={THREE.DoubleSide}
          />
        </mesh>

        {/* Splinters of the mask when the crisis breaks at P = 0 */}
        <instancedMesh
          ref={shatterShardsRef}
          args={[shardAssets.geo, shardAssets.mat, shardSeeds.length]}
          visible={false}
          frustumCulled={false}
          raycast={NOOP_RAYCAST}
          renderOrder={8}
        />

        {/* A chalk circle around the clock while a card may be aimed at it */}
        <mesh
          ref={ringRef}
          position={enemyHqRel}
          rotation={[-Math.PI / 2, 0, 0]}
          visible={canTarget}
          raycast={NOOP_RAYCAST}
        >
          <ringGeometry args={[1.42, 1.455, 96]} />
          <meshBasicMaterial
            color={hoveredBoss ? '#F6EFD8' : '#D9CFAE'}
            transparent
            opacity={hoveredBoss ? 0.95 : 0.6}
            side={THREE.DoubleSide}
          />
        </mesh>
      </group>

      {/* Enemy Next-Action Preview Row(s) hovering cleanly beside Boss (splits symmetrically across right & left for 3+ cards) */}
      {!isShattered && !hidePreviewCard && enemyNextAction && (
        <>
          <group
            ref={previewGroupRef}
            position={previewLayout.right.position}
            rotation={previewLayout.right.rotation}
          >
            {previewWave.length === 0 ? (
              <Card3D
                key="final-reckoning"
                cardId="em_sovereign_debt"
                lang={lang}
                position={[0, 0, 0]}
                rotation={[0, 0, 0]}
                scale={previewLayout.right.cardScale}
                textureOverride={finalReckoningTex}
                highlightMode={previewHighlight}
              />
            ) : (
              rightPreviewItems.map((item, idx) => {
                const localX =
                  rightPreviewItems.length <= 1
                    ? 0
                    : (idx - (rightPreviewItems.length - 1) / 2) * previewLayout.right.cardStep;
                return renderPreviewWaveCard(
                  item,
                  `right-${item.cardId}-${idx}`,
                  localX,
                  previewLayout.right.cardScale,
                );
              })
            )}

            {/* Dignified Archival Intent Plaque centered above Right Preview Group */}
            {intentTagTex && (
              <mesh
                position={[0, previewLayout.right.plaqueY, 0.04]}
                raycast={NOOP_RAYCAST}
                renderOrder={5}
              >
                <planeGeometry args={previewLayout.right.plaqueSize} />
                <meshBasicMaterial map={intentTagTex} transparent side={THREE.DoubleSide} />
              </mesh>
            )}
          </group>

          {previewLayout.left && leftPreviewItems.length > 0 && (
            <group
              ref={leftPreviewGroupRef}
              position={previewLayout.left.position}
              rotation={previewLayout.left.rotation}
            >
              {leftPreviewItems.map((item, idx) => {
                const localX =
                  leftPreviewItems.length <= 1
                    ? 0
                    : (idx - (leftPreviewItems.length - 1) / 2) * previewLayout.left!.cardStep;
                return renderPreviewWaveCard(
                  item,
                  `left-${item.cardId}-${idx}`,
                  localX,
                  previewLayout.left!.cardScale,
                );
              })}

              {/* Compact Matching Archival Plaque centered above Left Overflow Group */}
              {leftIntentTagTex && (
                <mesh
                  position={[0, previewLayout.left.plaqueY, 0.04]}
                  raycast={NOOP_RAYCAST}
                  renderOrder={5}
                >
                  <planeGeometry args={previewLayout.left.plaqueSize} />
                  <meshBasicMaterial map={leftIntentTagTex} transparent side={THREE.DoubleSide} />
                </mesh>
              )}
            </group>
          )}
        </>
      )}
    </group>
  );
};

useGLTF.preload('./assets/models/enemy_banker.glb');
preloadPictures(BANKER_LIGHT_URLS);
preloadPictures(BANKER_GLOVE_URLS, true);
useGLTF.preload('./assets/models/banker_hand_left.glb');
useGLTF.preload('./assets/models/banker_hand_right.glb');
preloadPictures(BANKER_ARM_URLS);
useGLTF.preload('./assets/models/banker_arm.glb');
