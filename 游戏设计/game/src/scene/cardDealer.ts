import * as THREE from 'three';
import { audioDirector } from '../audio/AudioDirector';

/**
 * The automatic dealer in the far left corner. Every card of a match comes out of it: whoever deals claims the machine,
 * points it and lets it fire, and moves the card along the path planned here. CardDealer3D only shows what the machine does.
 */
export const DEALER_POS = new THREE.Vector3(-3.5, 0, -3.2);
/** Its ring has 48 teeth; the head can only stop on one of them */
export const TOOTH = (Math.PI * 2) / 48;
/** A card in the machine next to the same card on the table */
export const DECK_SCALE = 0.66;

const PARKED = { tooth: 7, pitch: -0.15 } as const;
/** Height of the axle the feeder tips on, and of the gap between its rollers above that axle (scripts/props_dealer.py) */
const AXLE_Y = 0.59;
const GAP_Y = 0.019;
/** Middle of a card that is still inside, and of one the rollers have just let go of, along the way out */
const INSIDE = -0.06;
const RELEASED = 0.68;
/** Share of a card's time that the rollers need to push it out */
export const ROLL_OUT = 0.2;
/** Seconds the head takes from one tooth to the next, unless it is in a hurry */
const STEP_SEC = 0.062;

export type DealerOwner = 'opponent' | 'player';

/** What the machine has been told to do. Read every frame, so it is not React state. */
export const cardDealer = {
  owner: null as DealerOwner | null,
  tooth: PARKED.tooth as number,
  pitch: PARKED.pitch as number,
  stepSec: STEP_SEC,
  /** Cards fired so far */
  shots: 0,
};

export function claimDealer(owner: DealerOwner): void {
  if (cardDealer.owner === owner) return;
  cardDealer.owner = owner;
  audioDirector.startDealerMotor();
}

export function releaseDealer(owner: DealerOwner): void {
  if (cardDealer.owner !== owner) return;
  cardDealer.owner = null;
  cardDealer.tooth = PARKED.tooth;
  cardDealer.pitch = PARKED.pitch;
  cardDealer.stepSec = STEP_SEC;
  audioDirector.stopDealerMotor();
}

/** Turns the machine; it has to be there in `withinSec` */
export function aimDealer(path: DealtPath, withinSec = Infinity): void {
  const teeth = Math.abs(path.tooth - cardDealer.tooth);
  cardDealer.stepSec = THREE.MathUtils.clamp(withinSec / Math.max(1, teeth + 0.5), 0.012, STEP_SEC);
  cardDealer.tooth = path.tooth;
  cardDealer.pitch = path.pitch;
}

export function fireDealer(): void {
  cardDealer.shots += 1;
  audioDirector.playDealerShot();
}

export interface DealtPath {
  tooth: number;
  pitch: number;
  inside: THREE.Vector3;
  released: THREE.Vector3;
  /** Handles of the curve from there to `to` */
  bend: [THREE.Vector3, THREE.Vector3];
  to: THREE.Vector3;
  leaving: THREE.Quaternion;
  /** As it arrives; its back is still up unless it turns over */
  landing: THREE.Quaternion;
  spin: number;
  turnsOver: boolean;
}

const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const TURNED = new THREE.Quaternion().setFromAxisAngle(Y, Math.PI);
const LYING = new THREE.Quaternion().setFromAxisAngle(X, -Math.PI / 2);
const _turn = new THREE.Quaternion();

function leaveMachine(tooth: number, pitch: number) {
  const aim = new THREE.Quaternion().setFromAxisAngle(Y, tooth * TOOTH);
  aim.multiply(_turn.setFromAxisAngle(X, -pitch));
  const at = (z: number) =>
    new THREE.Vector3(0, GAP_Y, z).applyQuaternion(aim).add(DEALER_POS).add(new THREE.Vector3(0, AXLE_Y, 0));
  return {
    tooth,
    pitch,
    inside: at(INSIDE),
    released: at(RELEASED),
    ahead: new THREE.Vector3(0, 0, 1).applyQuaternion(aim),
    // Back up, the top of the card last
    leaving: aim.clone().multiply(LYING).multiply(TURNED),
  };
}

/**
 * Aim for each of the opponent's five places: over the table in front of him, round his hands, his clock and the cards that lie
 * there already (scratch search against his resting hands). All but the nearest spin on the way.
 */
const TO_TABLE: ReadonlyArray<{ tooth: number; pitch: number; push: number; from: readonly [number, number, number]; spin: number }> = [
  { tooth: 3, pitch: 0.09, push: 0.63, from: [-0.27, 0.25, -0.17], spin: 0 },
  { tooth: 2, pitch: 0.365, push: 0.85, from: [-0.73, 0.44, -0.04], spin: -1 },
  { tooth: 2, pitch: 0.105, push: 1.15, from: [-0.91, 0.47, 0.46], spin: -1 },
  { tooth: 2, pitch: 0.128, push: 1.81, from: [-0.65, 0.38, 0.32], spin: -1 },
  { tooth: 2, pitch: 0.273, push: 1.57, from: [-1.68, 0.66, 0.79], spin: -1 },
];

/** To one of the opponent's places: it stays face down until his hand has been on it. `askew` is how crooked it lands. */
export function planDealToTable(slot: number, to: THREE.Vector3, askew = 0): DealtPath {
  const how = TO_TABLE[THREE.MathUtils.clamp(slot, 0, TO_TABLE.length - 1)];
  const { ahead, ...start } = leaveMachine(how.tooth, how.pitch);
  return {
    ...start,
    bend: [
      start.released.clone().addScaledVector(ahead, how.push),
      to.clone().add(new THREE.Vector3(...how.from)),
    ],
    to: to.clone(),
    landing: new THREE.Quaternion().setFromAxisAngle(Y, askew).multiply(LYING).multiply(TURNED),
    spin: how.spin,
    turnsOver: false,
  };
}

/** Into the player's hand: it comes flying with its back to them and turns over as it arrives. */
export function planDealToHand(to: THREE.Vector3, rotation: THREE.Euler): DealtPath {
  const tooth = Math.round(Math.atan2(to.x - DEALER_POS.x, to.z - DEALER_POS.z) / TOOTH);
  const { ahead, ...start } = leaveMachine(tooth, 0.36);
  return {
    ...start,
    bend: [start.released.clone().addScaledVector(ahead, 2.6), to.clone().add(new THREE.Vector3(0, 1.0, -2.6))],
    to: to.clone(),
    landing: new THREE.Quaternion().setFromEuler(rotation).multiply(TURNED),
    spin: 0,
    turnsOver: true,
  };
}

/** Puts a card where it is at `u` (0…1) of its way. Returns how far it has come, 0 as long as the rollers have it. */
export function followDeal(path: DealtPath, u: number, position: THREE.Vector3, quaternion: THREE.Quaternion): number {
  if (u <= ROLL_OUT) {
    position.lerpVectors(path.inside, path.released, Math.max(0, u) / ROLL_OUT);
    quaternion.copy(path.leaving);
    return 0;
  }
  const v = Math.min(1, (u - ROLL_OUT) / (1 - ROLL_OUT));
  const s = 1 - Math.pow(1 - v, 1.7);
  const r = 1 - s;
  const [a, b] = path.bend;
  position
    .set(0, 0, 0)
    .addScaledVector(path.released, r * r * r)
    .addScaledVector(a, 3 * r * r * s)
    .addScaledVector(b, 3 * r * s * s)
    .addScaledVector(path.to, s * s * s);
  quaternion.slerpQuaternions(path.leaving, path.landing, THREE.MathUtils.smoothstep(s, 0, 1));
  if (path.spin !== 0) quaternion.premultiply(_turn.setFromAxisAngle(Y, path.spin * Math.PI * 2 * s));
  if (path.turnsOver) quaternion.multiply(_turn.setFromAxisAngle(Y, -Math.PI * THREE.MathUtils.smoothstep(v, 0.42, 0.94)));
  return s;
}
